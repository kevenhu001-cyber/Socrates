import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));

/*
 * Mechanical design hazards only. This guard deliberately does not police
 * colors, font sizes, radii, spacing, or third-party reference parity: those
 * are design judgments owned by DESIGN.md and review. What remains here are
 * mistakes that reliably break behavior or make composition impossible to
 * reason about.
 */

const legacyIconSource =
  /^(?:lucide-react(?:\/|$)|@openai\/apps-sdk-ui\/components\/Icon(?:\/|$)|@(?:heroicons|tabler)\/|react-icons(?:\/|$))/;
const pageLayer = /^-?\d{2,}$/;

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
  postcss.parse(source, { from: path }).walkDecls((decl) => {
    const prop = decl.prop.toLowerCase();
    const value = decl.value.trim().replace(/\s+/g, ' ');
    const detail = `${prop}: ${value}`;
    if (
      (prop === 'transition' && /(?:^|,)\s*all(?:\s|,|$)/i.test(value)) ||
      (prop === 'transition-property' && /(?:^|,)\s*all\s*(?:,|$)/i.test(value))
    )
      add(result, 'transition-all', path, detail);
    if (prop === 'z-index' && pageLayer.test(value)) add(result, 'literal-z-index', path, detail);
  });
  return result;
}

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
        if (name !== 'zIndex') continue;
        const value = ts.isStringLiteralLike(property.initializer)
          ? property.initializer.text
          : ts.isNumericLiteral(property.initializer)
            ? property.initializer.text
            : null;
        if (value !== null && pageLayer.test(value))
          add(result, 'literal-z-index', path, `style zIndex: ${value}`);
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
      detail = node.getText(ast).replace(/\s+/g, ' ');
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      specifier = node.arguments[0];
      detail = node.getText(ast).replace(/\s+/g, ' ');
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

function main() {
  const failures = Object.keys(scan()).sort();
  if (failures.length) {
    for (const key of failures) console.error(JSON.parse(key).join(' | '));
    throw new Error(
      'Design hazard check failed. Avoid transition-all, hard-coded page layers, and parallel icon systems.',
    );
  }
  console.log('design hazard check passed');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
