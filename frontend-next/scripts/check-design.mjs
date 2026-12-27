import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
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
  const ast = postcss.parse(source, { from: path });
  const keyframes = new Set();
  ast.walkAtRules('keyframes', (rule) => {
    if (keyframes.has(rule.params)) add(result, 'duplicate-keyframes', path, rule.params);
    keyframes.add(rule.params);
  });
  ast.walkDecls((decl) => {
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

const retiredScTokenRead = /(?:var\(\s*|getPropertyValue\(\s*['"]|setProperty\(\s*['"])--sc-([\w-]+)/g;
const retiredScTokenNames = new Set([
  'canvas',
  'panel',
  'line',
  'dimmed',
  'text',
  'action',
  'user-bubble',
  'user-bubble-ink',
  'composer-ring',
  'composer-lift',
  'code',
  'find-ink',
]);

/* Retired pre-HeroUI roles must not come back through runtime fallbacks or
   dynamic template strings; mechanical denial is safer than relying on audit
   memory. Exacting product roles such as --sc-action-menu-height remain free. */
export function inspectRetiredTokens(path, source, result = {}) {
  for (const match of source.matchAll(retiredScTokenRead)) {
    const name = match[1];
    const retired =
      retiredScTokenNames.has(name) || name.startsWith('note-') || name.startsWith('tone-');
    if (!retired) continue;
    add(result, 'retired-sc-token', path, match[0].replace(/\s+/g, ' '));
  }
  return result;
}

function localClassNames(cssPath, cache = new Map()) {
  if (cache.has(cssPath)) return cache.get(cssPath);
  const names = new Set();
  cache.set(cssPath, names);
  let source;
  try {
    source = readFileSync(cssPath, 'utf8');
  } catch {
    return names;
  }
  const ast = postcss.parse(source, { from: cssPath });
  ast.walkRules((rule) => {
    /* :global(...) selectors are intentionally not CSS-module exports. */
    const selector = rule.selector.replace(/:global\([^)]*\)/g, '');
    for (const match of selector.matchAll(/\.([_a-zA-Z]\w*)/g)) {
      names.add(match[1]);
    }
  });
  ast.walkAtRules('import', (rule) => {
    const specifier = /['"]([^'"]+)['"]/.exec(rule.params)?.[1];
    if (!specifier?.startsWith('.')) return;
    for (const name of localClassNames(resolve(dirname(cssPath), specifier), cache)) {
      names.add(name);
    }
  });
  return names;
}

/* CSS-module property references are mechanical composition: an undefined
   export contributes nothing (or the string "undefined" in a template), and
   stale references are how deleted visual systems survive unnoticed. */
export function inspectCssModuleReferences(path, source, resolveClasses, result = {}) {
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind);
  const imports = new Map();
  for (const statement of ast.statements) {
    if (
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteralLike(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text.endsWith('.module.css') &&
      statement.importClause?.name
    ) {
      imports.set(
        statement.importClause.name.text,
        resolveClasses(statement.moduleSpecifier.text),
      );
    }
  }
  if (!imports.size) return result;

  const check = (alias, name, node) => {
    const classes = imports.get(alias);
    if (classes && !classes.has(name)) {
      const { line, character } = ast.getLineAndCharacterOfPosition(node.getStart(ast));
      add(result, 'undefined-css-class', path, `${alias}.${name} at ${line + 1}:${character + 1}`);
    }
  };
  const visit = (node) => {
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      check(node.expression.text, node.name.text, node);
    } else if (
      ts.isElementAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      ts.isStringLiteralLike(node.argumentExpression)
    ) {
      check(node.expression.text, node.argumentExpression.text, node);
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return result;
}

function styleExpression(node, ast) {
  if (!ts.isJsxAttribute(node) || node.name.getText(ast) !== 'style') return null;
  if (!node.initializer || !ts.isJsxExpression(node.initializer)) return null;
  const expression = node.initializer.expression;
  if (!expression || !ts.isObjectLiteralExpression(expression)) return null;
  return expression;
}

function literalZIndex(property, ast) {
  const name = property.name.getText(ast).replace(/^['"]|['"]$/g, '');
  if (name !== 'zIndex') return null;
  const initializer = property.initializer;
  if (ts.isStringLiteralLike(initializer) || ts.isNumericLiteral(initializer)) {
    return initializer.text;
  }
  return null;
}

export function inspectInlineStyles(path, source, result = {}) {
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind);
  const visit = (node) => {
    const expression = styleExpression(node, ast);
    if (expression) {
      for (const property of expression.properties) {
        if (!ts.isPropertyAssignment(property)) continue;
        const value = literalZIndex(property, ast);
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
  const cssCache = new Map();
  for (const file of walk(join(root, 'app'))) {
    const path = relative(root, file).replaceAll('\\', '/');
    if (path.endsWith('.css')) {
      const source = readFileSync(file, 'utf8');
      inspectCss(path, source, result);
      inspectRetiredTokens(path, source, result);
    } else if (/\.[jt]sx?$/.test(path)) {
      const source = readFileSync(file, 'utf8');
      inspectImports(path, source, result);
      inspectRetiredTokens(path, source, result);
      inspectCssModuleReferences(
        path,
        source,
        (specifier) =>
          localClassNames(resolve(dirname(file), specifier), cssCache),
        result,
      );
      if (path.endsWith('.tsx')) inspectInlineStyles(path, source, result);
    }
  }
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}

function main() {
  const failures = Object.keys(scan()).sort((a, b) => a.localeCompare(b));
  if (failures.length) {
    for (const key of failures) console.error(JSON.parse(key).join(' | '));
    throw new Error(
      'Design hazard check failed. Avoid transition-all, hard-coded page layers, and parallel icon systems.',
    );
  }
  console.log('design hazard check passed');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
