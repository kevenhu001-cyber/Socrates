#!/usr/bin/env node
/*
 * scripts/check-design-tokens.mjs — design-token ratchet (DESIGN.md §7).
 *
 * The design system has one source: packages/theme/src/ui.ts → the generated
 * foundations/tokens.generated.css, the product roles in styles/tokens.css and
 * the palette in styles/themes.css. Everything else should *reference* those
 * roles. This guard counts the raw design values that still bypass them:
 *
 *   CSS (src/styles/**, token owners excluded)
 *     rawColor        hex / rgb() / rgba() / hsl() / hsla() / oklch() literals
 *                     outside a var() fallback
 *     literalSpacing  px literals in margin / padding / gap / inset offsets
 *     literalRadius   px literals in border-radius (excluding 0 / 50% / 999px)
 *     literalFontSize px literals in font-size or the font shorthand
 *     literalLineHeight px literals in line-height
 *     literalShadow   box-shadow values with a px literal and no var()
 *     literalDuration ms / s literals in transition / animation declarations
 *     literalEasing   cubic-bezier() literals in transition / animation
 *     transitionAll   `transition: all` / `transition-property: all`
 *     important       `!important`
 *
 *   TS / TSX (src/**, packages/ui/src/**; tests and vendor files excluded)
 *     tsRawColor      '#rrggbb' / 'rgb(…)' string literals
 *     inlineStyle     JSX `style={{ … }}` objects
 *
 * Every counter is shrink-only: a total above its baseline fails with the
 * offending file:line list; `--update` writes the lower numbers and refuses to
 * raise one. `--report` prints a per-file table (used by the design audit).
 *
 * Usage:  node scripts/check-design-tokens.mjs [--update | --report [--json] | --list <counter>]
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

const FRONTEND = fileURLToPath(new URL('..', import.meta.url));
const ROOT = join(FRONTEND, '..');
const STYLES = join(FRONTEND, 'src', 'styles');
const BASELINE = join(FRONTEND, 'scripts', 'design-tokens.baseline.json');
const UPDATE = process.argv.includes('--update');
const REPORT = process.argv.includes('--report');
const JSON_OUT = process.argv.includes('--json');

/* Token owners: their literals ARE the tokens. Font sheets carry @font-face
 * metrics, not design decisions. */
const TOKEN_OWNERS = new Set([
  'themes.css',
  'tokens.css',
  'foundations/tokens.generated.css',
  'foundations/fonts.css',
  'foundations/fonts-cjk.css',
]);

const posix = (p) => p.split(sep).join('/');

function walk(dir, filter, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'vendor-files', 'dist', '__tests__'].includes(entry.name)) continue;
      walk(p, filter, out);
    } else if (filter(entry.name)) out.push(p);
  }
  return out;
}

/* Remove var(...) fallbacks so `var(--ui-x, #fff)` does not count: the
 * fallback is a safety net for an undefined token, not an authored colour. */
function stripVars(value) {
  let out = '';
  let i = 0;
  while (i < value.length) {
    if (value.startsWith('var(', i)) {
      let depth = 0;
      let j = i;
      for (; j < value.length; j++) {
        if (value[j] === '(') depth++;
        else if (value[j] === ')') {
          depth--;
          if (depth === 0) break;
        }
      }
      out += 'var()';
      i = j + 1;
    } else {
      out += value[i++];
    }
  }
  return out;
}

const COLOR_RE = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/gi;
const PX_RE = /(?<![\w.-])-?\d*\.?\d+px\b/g;
const SPACING_PROPS =
  /^(?:margin|padding|gap|row-gap|column-gap|inset|top|right|bottom|left|margin-(?:top|right|bottom|left|inline|block|inline-start|inline-end|block-start|block-end)|padding-(?:top|right|bottom|left|inline|block|inline-start|inline-end|block-start|block-end)|inset-(?:inline|block|inline-start|inline-end|block-start|block-end))$/;
const RADIUS_PROPS = /^border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius$/;
const MOTION_PROPS = /^(?:transition|animation)(?:-duration|-delay|-timing-function)?$/;

/* 1px / 0.5px and 0 are hairline / reset geometry, not spacing choices. */
const isHairline = (px) => /^-?(?:0?\.5|1|0)px$/.test(px);

const counters = [
  'rawColor',
  'literalSpacing',
  'literalRadius',
  'literalFontSize',
  'literalLineHeight',
  'literalShadow',
  'literalDuration',
  'literalEasing',
  'transitionAll',
  'important',
  'tsRawColor',
  'inlineStyle',
];
const hits = Object.fromEntries(counters.map((c) => [c, []]));
const add = (key, file, line, text) => hits[key].push({ file, line, text: text.slice(0, 120) });

/* ---------------------------------------------------------------- CSS */
const cssFiles = walk(STYLES, (n) => n.endsWith('.css'));
for (const abs of cssFiles) {
  const rel = posix(relative(STYLES, abs));
  if (TOKEN_OWNERS.has(rel)) continue;
  const file = `src/styles/${rel}`;
  const root = postcss.parse(readFileSync(abs, 'utf8'), { from: abs });
  root.walkDecls((decl) => {
    const prop = decl.prop.toLowerCase();
    const line = decl.source?.start?.line ?? 0;
    const text = `${decl.prop}: ${decl.value}${decl.important ? ' !important' : ''}`;
    if (decl.important) add('important', file, line, text);
    if (prop.startsWith('--'))
      return; /* local custom properties are aliases; their literals are reviewed in place */
    const bare = stripVars(decl.value);
    /* A colour function fed only by tokens (`hsl(var(--always-white) / 0.5)`)
     * is a token read, not a raw colour. */
    const colors = bare.replace(/\b(?:rgba?|hsla?)\(\s*var\(\)[^)]*\)/gi, 'var()').match(COLOR_RE);
    if (colors) for (let k = 0; k < colors.length; k++) add('rawColor', file, line, text);
    const pxs = (bare.match(PX_RE) ?? []).filter((v) => !isHairline(v));
    if (SPACING_PROPS.test(prop) && pxs.length) add('literalSpacing', file, line, text);
    if (RADIUS_PROPS.test(prop) && pxs.filter((v) => v !== '999px' && v !== '9999px').length)
      add('literalRadius', file, line, text);
    /* em steps inside prose are relative by design; `max(16px, …)` is the
     * iOS no-zoom floor on inputs; a pptx-scale multiplier renders a slide. */
    const sized = bare
      .replace(/max\(\s*(?:16px|1rem)\s*,/g, 'max(')
      .replace(/calc\(var\(\) \* \d+px\)/g, '');
    if ((prop === 'font-size' || prop === 'font') && /\dpx\b/.test(sized))
      add('literalFontSize', file, line, text);
    if (prop === 'line-height' && /\dpx\b/.test(bare)) add('literalLineHeight', file, line, text);
    if (prop === 'box-shadow' && /\dpx\b/.test(bare) && !/var\(\)/.test(bare))
      add('literalShadow', file, line, text);
    if (MOTION_PROPS.test(prop)) {
      /* `0s` / `0.01ms` are reduced-motion resets, not timing choices. */
      const times = bare.match(/(?<![\w-])\d*\.?\d+m?s\b/g) ?? [];
      if (times.some((t) => parseFloat(t) * (t.endsWith('ms') ? 1 : 1000) > 0.01))
        add('literalDuration', file, line, text);
      if (/cubic-bezier\(/.test(bare)) add('literalEasing', file, line, text);
    }
    if ((prop === 'transition' || prop === 'transition-property') && /(^|[\s,])all\b/.test(bare))
      add('transitionAll', file, line, text);
  });
}

/* ------------------------------------------------------------- TS / TSX */
const tsRoots = [join(FRONTEND, 'src'), join(ROOT, 'packages', 'ui', 'src')];
const tsFiles = tsRoots.flatMap((d) =>
  walk(
    d,
    (n) => /\.(?:ts|tsx)$/.test(n) && !/\.(?:test|spec)\.tsx?$/.test(n) && !n.endsWith('.d.ts'),
  ),
);
const TS_COLOR_RE = /(['"`])(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([^'"`]*\))\1/g;
for (const abs of tsFiles) {
  const file = posix(relative(join(FRONTEND, '..'), abs)).replace(/^frontend\//, '');
  const lines = readFileSync(abs, 'utf8').split('\n');
  lines.forEach((ln, i) => {
    const code = ln.replace(/\/\/.*$/, '');
    if (/^\s*\*/.test(code)) return;
    const c = code.match(TS_COLOR_RE);
    if (c) for (let k = 0; k < c.length; k++) add('tsRawColor', file, i + 1, ln.trim());
    if (/\bstyle=\{\{/.test(code)) add('inlineStyle', file, i + 1, ln.trim());
  });
}

/* -------------------------------------------------------------- output */
const totals = Object.fromEntries(counters.map((c) => [c, hits[c].length]));

const LIST = process.argv.indexOf('--list');
if (LIST > 0) {
  for (const h of hits[process.argv[LIST + 1]] ?? [])
    console.log(`${h.file}:${h.line}  ${h.text.replace(/\s+/g, ' ')}`);
  process.exit(0);
}

if (REPORT) {
  const byFile = {};
  for (const c of counters)
    for (const h of hits[c])
      (byFile[h.file] ??= Object.fromEntries(counters.map((k) => [k, 0])))[c] += 1;
  if (JSON_OUT) {
    console.log(JSON.stringify({ totals, byFile }, null, 2));
  } else {
    console.log('| counter | total |\n| --- | ---: |');
    for (const c of counters) console.log(`| ${c} | ${totals[c]} |`);
    for (const c of counters) {
      const top = Object.entries(byFile)
        .filter(([, v]) => v[c] > 0)
        .sort((a, b) => b[1][c] - a[1][c])
        .slice(0, 8);
      if (!top.length) continue;
      console.log(`\n${c}: ${top.map(([f, v]) => `${f} (${v[c]})`).join(', ')}`);
    }
  }
  process.exit(0);
}

const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')).totals : null;

if (UPDATE) {
  if (baseline) {
    const raised = counters.filter((c) => totals[c] > (baseline[c] ?? Infinity));
    if (raised.length) {
      console.error(
        `design-tokens: refusing to raise ${raised.map((c) => `${c} ${baseline[c]}→${totals[c]}`).join(', ')}`,
      );
      process.exit(1);
    }
    for (const c of counters)
      if (totals[c] < baseline[c]) console.log(`design-tokens: ${c} ${baseline[c]} → ${totals[c]}`);
  }
  writeFileSync(
    BASELINE,
    `${JSON.stringify({ totals, generatedBy: 'check-design-tokens.mjs --update' }, null, 2)}\n`,
  );
  console.log('design-tokens: baseline written');
  process.exit(0);
}

if (!baseline) {
  console.error('design-tokens: no baseline; run with --update once');
  process.exit(1);
}

let failed = false;
for (const c of counters) {
  if (totals[c] > baseline[c]) {
    failed = true;
    console.error(
      `design-tokens: ${c} ${totals[c]} > baseline ${baseline[c]} — use a token from DESIGN.md instead:`,
    );
    for (const h of hits[c].slice(-Math.min(20, totals[c] - baseline[c] + 5)))
      console.error(`  ${h.file}:${h.line}  ${h.text}`);
  }
}
if (failed) process.exit(1);
const shrunk = counters.filter((c) => totals[c] < baseline[c]);
console.log(
  `design-tokens: ok (${counters.map((c) => `${c} ${totals[c]}`).join(', ')})${shrunk.length ? ` — ${shrunk.join(', ')} below baseline; run --update to ratchet` : ''}`,
);
