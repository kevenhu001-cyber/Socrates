#!/usr/bin/env node
/**
 * check-dual-stack.mjs — the static-shell / React dual-stack ratchet.
 *
 * Why this guard exists: every architecture guard in this repository measured a
 * *slice* of the migration (root creation, window globals, raw buttons, state
 * dispatch), so all of them could sit at zero while `src/legacy/` still held 80+
 * modules imported hundreds of times. Two sessions could therefore both be
 * right: one reported "cleanup complete" from the guard baselines, the other
 * reported "debt remains" from a tree scan. This guard makes the dual stack
 * itself the measured quantity.
 *
 * What it counts:
 *   - legacyFiles         modules under src/legacy/
 *   - legacyImporters     distinct first-party files importing from src/legacy/
 *   - legacyImports       import edges into src/legacy/
 *   - domLookups          document.getElementById(...) calls outside src/legacy/
 *   - domHtmlWrites       innerHTML assignments and insertAdjacentHTML(...) calls
 *                         outside src/legacy/
 *
 * DOM writes inside src/legacy/ are not counted: that directory is the thing
 * being deleted, and every file removed there already lowers legacyFiles.
 * Counting them again would let a legacy file's deletion show up as progress
 * three times over and drown out new violations in React code.
 *
 * Every count may only go DOWN. `--update` refuses to raise a number, so
 * "cleanup" is a subtraction, never a re-baseline.
 *
 * Usage:
 *   node scripts/check-dual-stack.mjs            # gate
 *   node scripts/check-dual-stack.mjs --report   # markdown table for the ledger
 *   node scripts/check-dual-stack.mjs --update   # lower the baseline
 */
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(FRONTEND, 'src');
const LEGACY = path.join(SRC, 'legacy');
const BASELINE = path.join(FRONTEND, 'scripts', 'dual-stack.baseline.json');
const UPDATE = process.argv.includes('--update');
const REPORT = process.argv.includes('--report');

const requireFrontend = createRequire(path.join(FRONTEND, 'package.json'));
const ts = requireFrontend('typescript');

const IGNORED_DIRS = new Set(['node_modules', 'dist', 'vendor-files', 'coverage']);
const METRICS = ['legacyFiles', 'legacyImporters', 'legacyImports', 'domLookups', 'domHtmlWrites'];
const LABELS = {
  legacyFiles: 'src/legacy/ 下的模块数',
  legacyImporters: 'import src/legacy/ 的第一方文件数',
  legacyImports: '指向 src/legacy/ 的 import 边数',
  domLookups: 'src/legacy/ 之外的 getElementById 调用',
  domHtmlWrites: 'src/legacy/ 之外的 innerHTML / insertAdjacentHTML 写入',
};

function walk(directory, out = []) {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
      return out;
    throw error;
  }
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) walk(full, out);
      continue;
    }
    if (!/\.(?:ts|tsx)$/.test(entry.name)) continue;
    if (entry.name.endsWith('.d.ts')) continue;
    out.push(full);
  }
  return out;
}

const files = walk(SRC);
const fileSet = new Set(files);

/** Resolve a relative or `@/` specifier to a file under `src/`. */
function resolveSpecifier(fromFile, specifier) {
  let base;
  if (specifier.startsWith('@/')) base = path.join(SRC, specifier.slice(2));
  else if (specifier.startsWith('.')) base = path.resolve(path.dirname(fromFile), specifier);
  else return null;
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    base.replace(/\.js$/, '.ts'),
    base.replace(/\.js$/, '.tsx'),
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (fileSet.has(candidate)) return candidate;
  }
  return null;
}

function isLegacyFile(file) {
  return file === LEGACY || file.startsWith(LEGACY + path.sep);
}

/** Import specifiers plus the DOM writes this guard owns. */
function analyse(file, text) {
  const scriptKind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind);
  const specifiers = [];
  const dom = { lookups: 0, htmlWrites: 0, boundaries: {}, lookupBoundaries: 0 };
  const lines = text.split('\n');
  const marker = /dom-html:\s*(vendor|parse|contenteditable|renderer)\s*[—–-]\s*\S/;
  const lookupMarker = /dom-lookup:\s*host-owner\s*[—–-]\s*\S/;
  const usedMarkerLines = new Set();
  const usedLookupMarkerLines = new Set();

  /* Some writes are not debt and can never reach zero:
       vendor          the value is HTML from a third-party renderer
       parse           the value is parsed into a detached <template>, never
                       rendered into a live surface
       contenteditable React cannot own a contentEditable subtree
       renderer        an imperative drawing engine emits a document string
                       (SVG, or a table whose cells already hold KaTeX markup)
     Each needs a reason next to it, is counted separately, and stays out of
     the baseline — otherwise the ledger's target is unreachable and every
     session can pick whichever number suits its conclusion. */
  const boundaryKind = (node) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line;
    for (const index of [line, line - 1]) {
      if (index < 0) continue;
      const match = marker.exec(lines[index] || '');
      if (!match) continue;
      usedMarkerLines.add(index);
      return match[1];
    }
    return null;
  };
  const countWrite = (node) => {
    const kind = boundaryKind(node);
    if (kind) dom.boundaries[kind] = (dom.boundaries[kind] || 0) + 1;
    else dom.htmlWrites += 1;
  };
  /* One host resolver must exist for a DOM app: React receives most hosts,
     but the static shell still needs a single place that turns an id into an
     element. Markers keep that owner explicit and reviewable without letting
     scattered lookups hide behind the same exemption. */
  const isHostOwnerLookup = (node) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line;
    for (const index of [line, line - 1]) {
      if (index < 0) continue;
      if (!lookupMarker.test(lines[index] || '')) continue;
      usedLookupMarkerLines.add(index);
      return true;
    }
    return false;
  };

  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }

    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text;
      if (name === 'getElementById') {
        if (isHostOwnerLookup(node)) dom.lookupBoundaries += 1;
        else dom.lookups += 1;
      } else if (name === 'insertAdjacentHTML') countWrite(node);
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === 'innerHTML'
    ) {
      countWrite(node);
    }

    ts.forEachChild(node, visit);
  };
  visit(source);

  const problems = [];
  lines.forEach((line, index) => {
    if (!line.includes('dom-html:')) return;
    if (usedMarkerLines.has(index)) return;
    problems.push(
      marker.test(line)
        ? `${rel(file)}:${index + 1}: dom-html marker is not attached to an innerHTML / insertAdjacentHTML write`
        : `${rel(file)}:${index + 1}: dom-html marker needs a reason — "// dom-html: vendor — why this cannot be markup"`,
    );
  });
  lines.forEach((line, index) => {
    if (!line.includes('dom-lookup:')) return;
    if (usedLookupMarkerLines.has(index)) return;
    problems.push(
      lookupMarker.test(line)
        ? `${rel(file)}:${index + 1}: dom-lookup marker is not attached to a getElementById call`
        : `${rel(file)}:${index + 1}: dom-lookup marker needs a reason — "// dom-lookup: host-owner — why this is the one resolver"`,
    );
  });
  return { specifiers, dom, problems };
}

const importers = new Set();
let legacyImports = 0;
let domLookups = 0;
let domHtmlWrites = 0;
const lookupFiles = new Map();
const writeFiles = new Map();
const boundarySites = [];
const markerProblems = [];

for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const { specifiers, dom, problems } = analyse(file, text);
  const fromLegacy = isLegacyFile(file);
  markerProblems.push(...problems);

  if (!fromLegacy) {
    for (const specifier of specifiers) {
      const target = resolveSpecifier(file, specifier);
      if (!target || !isLegacyFile(target)) continue;
      legacyImports += 1;
      importers.add(file);
    }
    domLookups += dom.lookups;
    domHtmlWrites += dom.htmlWrites;
    if (dom.lookups) lookupFiles.set(file, dom.lookups);
    if (dom.htmlWrites) writeFiles.set(file, dom.htmlWrites);
    for (const [kind, count] of Object.entries(dom.boundaries)) {
      boundarySites.push(`${kind}  ${rel(file)} ×${count}`);
    }
    if (dom.lookupBoundaries) boundarySites.push(`lookup  ${rel(file)} ×${dom.lookupBoundaries}`);
  }
}

const current = {
  legacyFiles: files.filter(isLegacyFile).length,
  legacyImporters: importers.size,
  legacyImports,
  domLookups,
  domHtmlWrites,
};

const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : null;

function rel(file) {
  return path.relative(FRONTEND, file).split(path.sep).join('/');
}

if (REPORT) {
  console.log('| 指标 | 当前 | 基线 | 归零还差 |');
  console.log('|---|---:|---:|---:|');
  for (const key of METRICS) {
    const base = baseline && typeof baseline[key] === 'number' ? baseline[key] : current[key];
    console.log(`| ${LABELS[key]} | ${current[key]} | ${base} | ${current[key]} |`);
  }
  const worstWrites = [...writeFiles.entries()].sort((a, b) => b[1] - a[1]);
  const worstLookups = [...lookupFiles.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (worstWrites.length) {
    console.log('\ninnerHTML / insertAdjacentHTML 写入最集中的文件：');
    for (const [file, count] of worstWrites) console.log(`- ${rel(file)}: ${count}`);
  }
  if (worstLookups.length) {
    console.log('\ngetElementById 最集中的文件：');
    for (const [file, count] of worstLookups) console.log(`- ${rel(file)}: ${count}`);
  }
  if (boundarySites.length) {
    console.log('\n已标记的边界（不参与基线，必须有理由）：');
    for (const site of boundarySites) console.log(`- ${site}`);
  }
  process.exit(0);
}

if (markerProblems.length) {
  console.error('dual-stack check FAILED: dom-html marker problems');
  for (const problem of markerProblems) console.error(`  - ${problem}`);
  process.exit(1);
}

if (UPDATE) {
  const raised = METRICS.filter((key) => baseline && current[key] > baseline[key]);
  if (raised.length) {
    console.error('Refusing to raise the dual-stack baseline:');
    for (const key of raised) {
      console.error(`  - ${LABELS[key]}: ${baseline[key]} → ${current[key]}`);
    }
    console.error('Delete legacy code or move DOM writes into React first; --update only lowers.');
    process.exit(1);
  }
  const next = { ...current };
  next.note = 'Static-shell/React dual-stack debt. Every count may only go down.';
  next.generatedBy = 'check-dual-stack.mjs --update';
  writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`);
  const changed = METRICS.filter((key) => baseline && current[key] < baseline[key]);
  if (changed.length) {
    for (const key of changed) console.log(`  ${LABELS[key]}: ${baseline[key]} → ${current[key]}`);
  }
  console.log(
    `dual-stack baseline written (${METRICS.map((k) => `${k}=${current[k]}`).join(', ')}).`,
  );
  process.exit(0);
}

if (!baseline) {
  console.error(
    'dual-stack check FAILED: no baseline. Run with --update once to freeze the counts.',
  );
  process.exit(1);
}

const regressions = METRICS.filter((key) => current[key] > baseline[key]);

if (regressions.length) {
  console.error('dual-stack check FAILED:');
  for (const key of regressions) {
    console.error(
      `  - ${LABELS[key]}: ${current[key]} > baseline ${baseline[key]} (+${current[key] - baseline[key]}).`,
    );
  }
  const worst = [...lookupFiles.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (worst.length && regressions.some((key) => key.startsWith('dom'))) {
    console.error('  Heaviest DOM-writing files:');
    for (const [file, count] of worst) console.error(`    - ${rel(file)}: ${count}`);
  }
  console.error('  Mount through ownedRoot/pageLoader and read state from store/ instead.');
  process.exit(1);
}

const summary = METRICS.map((key) => `${key}=${current[key]}/${baseline[key]}`).join(', ');
console.log(`dual-stack check passed (${summary}).`);
