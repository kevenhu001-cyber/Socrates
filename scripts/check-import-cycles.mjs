#!/usr/bin/env node
/**
 * scripts/check-import-cycles.mjs — no module may (transitively) import itself.
 *
 * WHY
 * ---
 * A cycle is not a style preference, it is an initialisation-order bug waiting
 * for a consumer: whichever module the bundler evaluates first sees the other
 * one's `const` as `undefined`, and the failure moves when an unrelated import
 * is added. It also defeats `check-orphans` and the layer guards, which reason
 * about a directed graph that a cycle turns into a tangle.
 *
 * On 2026-12-05 the tree had exactly one cycle — `ui/icons/interfaceIcons.ts`
 * imported the OpenAI mark table, which imported the shape type back out of
 * `interfaceIcons.ts`. It was invisible because both files are type-only on one
 * side. The fix was to move the shape vocabulary into `ui/icons/iconShape.ts`.
 * This guard keeps the count there, so the next one has to be argued for.
 *
 * SCOPE
 * -----
 * `frontend/src` and `packages/*\/src`. Relative specifiers and the path
 * aliases the repo actually uses (`@/`, `@socrates/*`) are resolved to files;
 * anything else (npm packages, `node:` builtins) is ignored by design. Specifiers
 * are read from the TypeScript AST, so a cycle mentioned in a comment is not an
 * edge.
 *
 * Fails on any strongly connected component that the baseline does not already
 * record, on a baseline cycle that gained a module, and on a self-import. A
 * recorded cycle splitting into smaller cycles is accepted and counts as a
 * shrink: every module was already inside one accepted SCC, so the change adds
 * no module and caps the blast radius. The baseline is a shrink-only ratchet:
 * `--update` may drop or split a cycle, never add a module.
 *
 * Usage:
 *   node scripts/check-import-cycles.mjs            # gate
 *   node scripts/check-import-cycles.mjs --report   # print every cycle
 *   node scripts/check-import-cycles.mjs --update    # record the current cycles
 */
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const requireFromFrontend = createRequire(join(ROOT, 'frontend', 'package.json'));
const ts = requireFromFrontend('typescript');

const BASELINE = join(ROOT, 'scripts', 'import-cycles.baseline.json');
const REPORT = process.argv.includes('--report');
const UPDATE = process.argv.includes('--update');
const SOURCE_EXT = /\.(?:ts|tsx|js|jsx|mjs)$/;
const SKIP_DIRS = new Set(['node_modules', 'vendor-files', 'dist', 'coverage', 'assets']);

/** Package alias → source directory. Mirrors tsconfig `paths` plus the packages. */
const ALIASES = [
  ['@socrates/contracts', join(ROOT, 'packages', 'contracts', 'src')],
  ['@socrates/core', join(ROOT, 'packages', 'core', 'src')],
  ['@socrates/theme', join(ROOT, 'packages', 'theme', 'src')],
  ['@socrates/ui', join(ROOT, 'packages', 'ui', 'src')],
];

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(full, out);
    } else if (SOURCE_EXT.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/** Candidate files for a specifier: the repo mixes `./x.js`, `./x.ts` and `./x`. */
function resolveFile(base) {
  const candidates = [base];
  const withoutExtension = base.replace(/\.(?:js|jsx|mjs)$/, '');
  if (withoutExtension !== base) {
    candidates.push(`${withoutExtension}.ts`, `${withoutExtension}.tsx`, withoutExtension);
  }
  for (const extension of ['.ts', '.tsx', '.js', '.jsx', '.mjs'])
    candidates.push(`${base}${extension}`);
  for (const extension of ['.ts', '.tsx', '.js', '.jsx', '.mjs']) {
    candidates.push(join(base, `index${extension}`));
  }
  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      /* not a file — try the next candidate */
    }
  }
  return null;
}

function resolveSpecifier(fromFile, specifier) {
  if (specifier.startsWith('.')) {
    return resolveFile(resolve(dirname(fromFile), specifier));
  }
  if (specifier.startsWith('@/')) {
    return resolveFile(join(ROOT, 'frontend', 'src', specifier.slice(2)));
  }
  for (const [alias, directory] of ALIASES) {
    if (specifier === alias) return resolveFile(join(directory, 'index'));
    if (specifier.startsWith(`${alias}/`)) {
      return resolveFile(join(directory, specifier.slice(alias.length + 1)));
    }
  }
  return null;
}

/** Specifiers a module actually loads: static imports, re-exports, dynamic import(). */
function specifiersOf(file) {
  const source = readFileSync(file, 'utf8');
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const specifier = node.moduleSpecifier;
      if (specifier && ts.isStringLiteral(specifier)) found.push(specifier.text);
    } else if (ts.isCallExpression(node)) {
      const [first] = node.arguments;
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
      if ((isDynamicImport || isRequire) && first && ts.isStringLiteralLike(first)) {
        found.push(first.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return found;
}

const files = [
  ...walk(join(ROOT, 'frontend', 'src')),
  ...walk(join(ROOT, 'packages', 'core', 'src')),
  ...walk(join(ROOT, 'packages', 'contracts', 'src')),
  ...walk(join(ROOT, 'packages', 'theme', 'src')),
  ...walk(join(ROOT, 'packages', 'ui', 'src')),
];
const owned = new Set(files);
const graph = new Map();
for (const file of files) {
  const edges = [];
  for (const specifier of specifiersOf(file)) {
    const target = resolveSpecifier(file, specifier);
    if (target && owned.has(target)) edges.push(target);
  }
  graph.set(file, edges);
}

/* Tarjan's algorithm — iterative so a deep chain cannot blow the stack. */
const index = new Map();
const low = new Map();
const onStack = new Set();
const stack = [];
let counter = 0;
const components = [];

for (const start of files) {
  if (index.has(start)) continue;
  const work = [{ node: start, edge: 0 }];
  index.set(start, counter);
  low.set(start, counter);
  counter += 1;
  stack.push(start);
  onStack.add(start);

  while (work.length) {
    const frame = work[work.length - 1];
    const edges = graph.get(frame.node) || [];
    if (frame.edge < edges.length) {
      const next = edges[frame.edge];
      frame.edge += 1;
      if (!index.has(next)) {
        index.set(next, counter);
        low.set(next, counter);
        counter += 1;
        stack.push(next);
        onStack.add(next);
        work.push({ node: next, edge: 0 });
      } else if (onStack.has(next)) {
        low.set(frame.node, Math.min(low.get(frame.node), index.get(next)));
      }
      continue;
    }
    work.pop();
    if (work.length) {
      const parent = work[work.length - 1].node;
      low.set(parent, Math.min(low.get(parent), low.get(frame.node)));
    }
    if (low.get(frame.node) === index.get(frame.node)) {
      const component = [];
      let member;
      do {
        member = stack.pop();
        onStack.delete(member);
        component.push(member);
      } while (member !== frame.node);
      components.push(component);
    }
  }
}

/** Walk the cycle once so the message reads as a path, not a set. */
function describeCycle(component) {
  const inside = new Set(component);
  const path = [component[0]];
  const seen = new Set(path);
  let current = component[0];
  while (path.length <= component.length) {
    const next = (graph.get(current) || []).find((candidate) => inside.has(candidate));
    if (!next) break;
    if (next === component[0]) return [...path, next];
    if (seen.has(next)) break;
    path.push(next);
    seen.add(next);
    current = next;
  }
  return path;
}

const cycles = components.filter((component) => component.length > 1);
const selfImports = [...graph.entries()]
  .filter(([file, edges]) => edges.includes(file))
  .map(([file]) => [file]);

const label = (file) => posix.normalize(relative(ROOT, file).split('\\').join('/'));
const signature = (component) => component.map(label).sort();

if (REPORT) {
  console.log(`modules scanned: ${files.length}`);
  console.log(`import edges: ${[...graph.values()].reduce((sum, edges) => sum + edges.length, 0)}`);
  console.log(`cycles: ${cycles.length}`);
  for (const component of cycles) {
    console.log(`--- ${component.length} modules`);
    for (const file of describeCycle(component)) console.log(`    ${label(file)}`);
  }
  process.exit(0);
}

const ACCEPTED_NOTE =
  'Accepted at introduction. Shrink-only: breaking this cycle is a win, adding a module to it is a regression.';

const current = cycles.map((component) => signature(component)).sort((a, b) => b.length - a.length);

const baseline = existsSync(BASELINE)
  ? JSON.parse(readFileSync(BASELINE, 'utf8'))
  : { accepted: [] };
const acceptedEntries = (baseline.accepted || []).map((entry) => ({
  modules: entry.modules,
  members: new Set(entry.modules),
}));
const acceptedBySignature = new Map(
  acceptedEntries.map((entry) => [entry.modules.join('\n'), entry]),
);

/* A current cycle is a shrink when every one of its modules already belonged
 * to one accepted cycle. An SCC can legitimately split into smaller SCCs after
 * an extraction; that caps the blast radius, adds no module, and is exactly the
 * direction the ratchet wants. Treating the smaller pieces as "grown" because
 * they no longer match the old signature would punish the fix. */
const coveringAccepted = (modules) =>
  acceptedEntries.find((entry) => modules.every((file) => entry.members.has(file)));

if (UPDATE) {
  const ungrounded = current.filter(
    (modules) => !acceptedBySignature.has(modules.join('\n')) && !coveringAccepted(modules),
  );
  if (baseline.accepted && ungrounded.length) {
    console.error('Refusing to raise the import-cycle baseline:\n');
    for (const modules of ungrounded) {
      const grown = acceptedEntries.find((entry) =>
        modules.some((file) => entry.members.has(file)),
      );
      console.error(`  ${grown ? 'cycle gained modules' : 'new cycle'}:`);
      for (const file of modules) {
        console.error(`    ${grown?.members.has(file) ? ' ' : '+'} ${file}`);
      }
      console.error('');
    }
    console.error('Break the cycle instead — --update may only drop or split an accepted one.');
    process.exit(1);
  }
  const next = {
    accepted: current.map((modules) => ({ modules, note: ACCEPTED_NOTE })),
    note: 'Cycles accepted when the guard was introduced on 2026-12-05. Shrink-only: --update may drop or split one, never add a module.',
    generatedBy: 'check-import-cycles.mjs --update',
  };
  writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(
    `import-cycle baseline written: ${current.length} cycle(s), largest ${current[0]?.length ?? 0} modules.`,
  );
  process.exit(0);
}

const violations = [];
const matched = new Set();

for (const modules of current) {
  const signatureText = modules.join('\n');
  if (acceptedBySignature.has(signatureText)) {
    matched.add(signatureText);
    continue;
  }
  if (coveringAccepted(modules)) continue;
  /* A recorded cycle that gained a module is a new cycle, not the old one:
     print the module(s) the baseline does not know about. */
  const grown = acceptedEntries.find((entry) => modules.some((file) => entry.members.has(file)));
  violations.push({ kind: grown ? 'grown' : 'new', modules, grown });
}

for (const [file] of selfImports) violations.push({ kind: 'self', modules: [label(file)] });

if (violations.length) {
  console.error('Import cycles outside the accepted baseline:\n');
  for (const violation of violations) {
    const prefix =
      violation.kind === 'self'
        ? 'self-import'
        : violation.kind === 'grown'
          ? 'accepted cycle gained a module'
          : 'new cycle';
    console.error(`  ${prefix}:`);
    for (const file of violation.modules) {
      const known = violation.grown?.members.has(file);
      console.error(`    ${known ? ' ' : '+'} ${file}`);
    }
    console.error('');
  }
  console.error(
    'Break the cycle by moving the shared value or type into its own module — that is what\n' +
      '`frontend/src/ui/icons/iconShape.ts` exists for. Do not widen the baseline.',
  );
  process.exit(1);
}

const dropped = acceptedEntries.filter((entry) => !matched.has(entry.modules.join('\n')));
console.log(
  `import-cycle check passed (${files.length} modules; ${current.length} accepted cycle(s)` +
    `${dropped.length ? `, ${dropped.length} ready to drop — run --update` : ''}).`,
);
