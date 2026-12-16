import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const baselinePath = 'design/design-debt.baseline.json';
const repoBaselinePath = 'frontend-next/' + baselinePath;
const normalize = (value) =>
  value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/(?<![\d.])0+(\.\d+)/g, '$1');
const color = /#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\s*\(|\b(?:oklch|oklab|lch|lab|hwb)\s*\(/i;
const literalLength = /(?:^|[\s/,])(?:\d*\.)?\d+(?:px|rem|em|%)(?=$|[\s/,)])/i;
// A bare literal rung off the type ladder. Function-based values (calc/clamp/var)
// and relative units are fluid or scaled geometry, not ladder rungs.
const bareFontSize = /^(?:\d*\.)?\d+(?:px|rem)$/i;
const bareFontWeight = /^\d{3}$/;
const time = /(?:^|[\s,])(?:\d*\.)?\d+(?:ms|s)\b/i;
// Curves live in the theme's easing roles; `linear` stays legal for loop cadences.
const easing = /cubic-bezier\(|steps\(|\bease(?:-in|-out|-in-out)?\b/i;
// Local stacking inside a component stays 0-9; page layers use --sc-z-* roles.
const pageLayer = /^-?\d{2,}$/;
const legacyIconSource =
  /^(?:lucide-react(?:\/|$)|@openai\/apps-sdk-ui\/components\/Icon(?:\/|$)|@(?:heroicons|tabler)\/|react-icons(?:\/|$))/;
const owners = new Set(['app/theme.css', 'app/sdk-ui.css']);

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) =>
      entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
    );
}
function add(result, rule, path, detail) {
  const key = JSON.stringify([rule, path, detail]);
  result[key] = (result[key] ?? 0) + 1;
}

export function inspectCss(path, source, result = {}) {
  if (owners.has(path)) return result;
  postcss.parse(source, { from: path }).walkDecls((decl) => {
    const prop = decl.prop.toLowerCase();
    const value = normalize(decl.value);
    // CSS url(#fragment) is not a color; strings and comments are not declarations.
    const withoutUrls = value.replace(/url\([^)]*\)/gi, '');
    const detail = prop + ': ' + value;
    if (color.test(withoutUrls) && prop !== 'mask-image' && prop !== '-webkit-mask-image') add(result, 'literal-color', path, detail);
    if (prop === 'font-size' && bareFontSize.test(withoutUrls))
      add(result, 'literal-font-size', path, detail);
    if (prop === 'font-weight' && bareFontWeight.test(withoutUrls))
      add(result, 'literal-font-weight', path, detail);
    if (/^border(?:-[a-z]+){0,3}-radius$/.test(prop) && literalLength.test(withoutUrls))
      add(result, 'literal-radius', path, detail);
    if (/^(?:transition|animation)(?:-duration|-delay)?$/.test(prop) && time.test(withoutUrls))
      add(result, 'literal-motion', path, detail);
    if (
      /^(?:transition|animation)(?:-timing-function)?$/.test(prop) &&
      easing.test(withoutUrls.replace(/var\([^)]*\)/gi, ''))
    )
      add(result, 'literal-easing', path, detail);
    if (prop === 'z-index' && pageLayer.test(withoutUrls))
      add(result, 'literal-z-index', path, detail);
    if (
      (prop === 'transition' && /(?:^|,)\s*all(?:\s|,|$)/i.test(value)) ||
      (prop === 'transition-property' && /(?:^|,)\s*all\s*(?:,|$)/i.test(value))
    )
      add(result, 'transition-all', path, detail);
  });
  return result;
}

const inlineColorProps = new Set([
  'color',
  'background',
  'backgroundColor',
  'borderColor',
  'borderTopColor',
  'borderRightColor',
  'borderBottomColor',
  'borderLeftColor',
  'borderBlockColor',
  'borderInlineColor',
  'outlineColor',
  'fill',
  'stroke',
]);

// The CSS scanner above cannot see a JSX `style={{ ... }}` object, which is the
// easiest way to bypass the theme ladder. Inspect literal properties in those
// objects with the same rule names and thresholds as CSS declarations. SVG
// presentation attributes (provider marks, data artwork) are intentionally not
// scanned here.
export function inspectInlineStyles(path, source, result = {}) {
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind);
  const visit = (node) => {
    if (
      ts.isJsxAttribute(node) &&
      node.name.getText(ast) === 'style' &&
      node.initializer &&
      ts.isJsxExpression(node.initializer) &&
      node.initializer.expression &&
      ts.isObjectLiteralExpression(node.initializer.expression)
    ) {
      for (const property of node.initializer.expression.properties) {
        if (!ts.isPropertyAssignment(property)) continue;
        const name = property.name.getText(ast).replace(/^['"]|['"]$/g, '');
        const value = ts.isStringLiteralLike(property.initializer)
          ? normalize(property.initializer.text)
          : ts.isNumericLiteral(property.initializer)
            ? property.initializer.text
            : null;
        if (value === null) continue;
        const detail = 'style ' + name + ': ' + value;
        if (inlineColorProps.has(name) && color.test(value.replace(/url\([^)]*\)/gi, '')))
          add(result, 'literal-color', path, detail);
        if (name === 'fontSize' && (bareFontSize.test(value) || /^\d+(?:\.\d+)?$/.test(value)))
          add(result, 'literal-font-size', path, detail);
        if (name === 'fontWeight' && (bareFontWeight.test(value) || /^\d+$/.test(value)))
          add(result, 'literal-font-weight', path, detail);
        if (
          /^border(?:[A-Z][a-z]+)*Radius$/.test(name) &&
          (/^\d+(?:\.\d+)?$/.test(value) || literalLength.test(value))
        )
          add(result, 'literal-radius', path, detail);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return result;
}

export function inspectImports(path, source, result = {}) {
  if (path === 'app/ui/icons.tsx') return result;
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (node) => {
    let specifier;
    let detail;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      specifier = node.moduleSpecifier;
      detail = normalize(node.getText(ast));
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      specifier = node.arguments[0];
      detail = normalize(node.getText(ast));
    }
    if (specifier && ts.isStringLiteralLike(specifier) && legacyIconSource.test(specifier.text))
      add(result, 'icon-provenance', path, detail);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return result;
}

export function overages(actual, ceiling) {
  return Object.entries(actual)
    .filter(([key, count]) => count > (ceiling[key] ?? 0))
    .map(([key, count]) => ({ key: JSON.parse(key), count, ceiling: ceiling[key] ?? 0 }));
}

// Baseline-increase comparison against a prior ref. A rule absent from the
// prior baseline is newly introduced; its keys are reported, not failures.
export function baselineIncreases(baseline, prior) {
  const priorRules = new Set(Object.keys(prior).map((key) => JSON.parse(key)[0]));
  const newRules = new Set();
  const increases = overages(baseline, prior).filter((failure) => {
    if (priorRules.has(failure.key[0])) return true;
    newRules.add(failure.key[0]);
    return false;
  });
  return { increases, newRules: [...newRules].sort() };
}

function scan() {
  const result = {};
  for (const file of walk(join(root, 'app'))) {
    const path = relative(root, file).replaceAll('\\', '/');
    if (path.endsWith('.css')) inspectCss(path, readFileSync(file, 'utf8'), result);
    else if (/\.[jt]sx?$/.test(path)) {
      const source = readFileSync(file, 'utf8');
      inspectImports(path, source, result);
      if (path.endsWith('.tsx')) inspectInlineStyles(path, source, result);
    }
  }
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}

function readBaseline(text) {
  const result = JSON.parse(text);
  if (
    !result ||
    Array.isArray(result) ||
    typeof result !== 'object' ||
    Object.entries(result).some(([key, count]) => {
      try {
        return JSON.parse(key).length !== 3 || !Number.isSafeInteger(count) || count <= 0;
      } catch {
        return true;
      }
    })
  )
    throw new Error('Invalid design-debt baseline');
  return Object.fromEntries(
    Object.entries(result).map(([key, count]) => {
      const parts = JSON.parse(key);
      parts[2] = normalize(parts[2]);
      return [JSON.stringify(parts), count];
    }),
  );
}

// Git pathspecs are relative to cwd unless --full-tree is supplied. CI runs
// from frontend-next, but the baseline path is repository-relative.
export function readPriorBaseline(ref, cwd = root) {
  if (!/^[a-f0-9]{40}$/i.test(ref ?? '')) throw new Error('--base-ref must be a full Git SHA');
  execFileSync('git', ['cat-file', '-e', ref + '^{commit}'], { cwd, stdio: 'ignore' });
  const existing = execFileSync('git', ['ls-tree', '--full-tree', ref, '--', repoBaselinePath], {
    cwd,
    encoding: 'utf8',
  });
  return existing.trim()
    ? readBaseline(
        execFileSync('git', ['show', ref + ':' + repoBaselinePath], { cwd, encoding: 'utf8' }),
      )
    : null;
}

function main() {
  const actual = scan();
  // Snapshot is printed, never silently written. CI forbids additions to a prior baseline.
  if (process.argv.includes('--print-baseline')) {
    console.log(JSON.stringify(actual, null, 2));
    return;
  }
  const baseline = readBaseline(readFileSync(resolve(root, baselinePath), 'utf8'));
  const failures = overages(actual, baseline);
  const index = process.argv.indexOf('--base-ref');
  if (index !== -1) {
    const prior = readPriorBaseline(process.argv[index + 1]);
    if (prior !== null) {
      const { increases, newRules } = baselineIncreases(baseline, prior);
      for (const failure of increases)
        failures.push({ ...failure, key: ['baseline-increase', ...failure.key] });
      for (const rule of newRules)
        console.log('Design ratchet: initial baseline for rule ' + rule + '.');
    } else {
      console.log('Design ratchet: initial baseline (no previous file at base commit).');
    }
  }
  if (failures.length) {
    for (const { key, count, ceiling } of failures)
      console.error(key.join(' | ') + ' (' + count + ' > ' + ceiling + ')');
    throw new Error(
      'Design contract violated. Reuse theme tokens and shared icons; never grow the grandfathered baseline.',
    );
  }
  const totals = {};
  for (const [key, count] of Object.entries(actual)) {
    const [rule] = JSON.parse(key);
    totals[rule] = (totals[rule] ?? 0) + count;
  }
  console.log('Design contract passed; remaining grandfathered declarations:', totals);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
