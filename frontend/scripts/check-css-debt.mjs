#!/usr/bin/env node
/*
 * scripts/check-css-debt.mjs — CSS design-debt ratchet + cascade guard.
 *
 * Three machine-checked rules keep the canonical CSS contract stable:
 *
 * 1. Cascade order: styles/index.css must import structural tokens first,
 *    and themes.css exactly
 *    once at the end. Order-sensitive nested manifests are locked too, because
 *    reordering their slices silently flips ownership or visual winners.
 *
 * 2. Theme ownership: live component styles cannot declare palette families;
 *    themes.css is the sole owner and is always the final import.
 *
 * 3. Debt ratchet: for every stylesheet under src/styles we count
 *    `!important`, literal hex colors, literal px border-radius values,
 *    selectors that repeat one id three or more times (`#appShell#appShell…`),
 *    every id selector occurrence, and `@keyframes` blocks. The id and
 *    keyframe counters are the migration ratchets: surfaces move from `#id`
 *    selectors to classes, and motion moves to the shared tokens, so both
 *    totals may only shrink. Counts may only go down. If a metric grows past
 *    its baseline, the check fails. Shrink the baseline with --update after
 *    an intentional reduction. A keyframe block with no `animation` consumer
 *    is dead motion and fails outright.
 *
 * Usage:  node scripts/check-css-debt.mjs [--update]
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

const FRONTEND = fileURLToPath(new URL('..', import.meta.url));
const STYLES = join(FRONTEND, 'src', 'styles');
const BASELINE = join(FRONTEND, 'scripts', 'css-debt.baseline.json');
const UPDATE = process.argv.includes('--update');

/* Token projections written by scripts/gen-ui-tokens.mjs from packages/theme.
 * Their literals are the shared source's values, not hand-authored debt, and
 * gen-ui-tokens --check keeps them byte-identical to that source. */
const GENERATED_TOKEN_FILES = new Set(['foundations/tokens.generated.css']);

/* These aggregate files document their ordering contract inline. Keep the
 * machine check in sync with that contract so a routine import shuffle cannot
 * change the cascade unnoticed. Adding or intentionally moving a slice should
 * update both the owning manifest and this reviewed list. */
const ORDERED_MANIFESTS = {
  'parity/index.css': [
    './sidebar.css',
    './topbar.css',
    './composer-unified.css',
    './transcript.css',
  ],
  'polish/index.css': [
    './sidebar.css',
    './composer.css',
    './overlays.css',
    './workspace.css',
    './auth.css',
    './home.css',
    './press.css',
    './buttons.css',
    './mobile-controls.css',
    './mobile-shell.css',
    './mobile-sidebar.css',
    './mobile-directories.css',
    '../features/settings-page.css',
    './app-pages.css',
  ],
};

/* Stylesheets that are imported by another stylesheet rather than listed in
 * an aggregate manifest.
 *
 * These are pinned for the same reason ORDERED_MANIFESTS is: an @import is
 * legal only before any style rule in its file, so a nested import always
 * lands immediately BEFORE the file that imports it. That position is fixed
 * by the CSS, not by a manifest — but the file's existence, its contents and
 * its place in the cascade still have to be tracked, or a 97 KB font sheet
 * can be renamed, reordered or dropped without anything noticing.
 *
 * The relative spec is resolved against the importing file's directory, so
 * './motion.css' under polish/buttons.css is polish/motion.css. */
const NESTED_MANIFESTS = {
  'foundations/fonts.css': ['./fonts-cjk.css'],
  'foundations/ui.css': [
    'tailwindcss/theme.css',
    'tailwindcss/utilities.css',
    '@openai/apps-sdk-ui/css',
  ],
  'polish/buttons.css': ['./motion.css'],
};

// These build-time imports are expanded by Tailwind, not loaded over the
// network. Keep the list explicit so the split-load proof includes them.
const PACKAGE_CSS = new Set([
  'tailwindcss/theme.css',
  'tailwindcss/utilities.css',
  '@openai/apps-sdk-ui/css',
]);

/* The pinned children of a stylesheet: the aggregate manifest if it has one,
 * the nested manifest if it has one, nothing if it is a leaf. */
function pinnedChildren(key) {
  if (ORDERED_MANIFESTS[key]) return ORDERED_MANIFESTS[key];
  if (NESTED_MANIFESTS[key]) return NESTED_MANIFESTS[key];
  return [];
}

/* Resolve an import spec against the importing file's directory. */
function resolveSpec(parentKey, spec) {
  if (PACKAGE_CSS.has(spec)) return spec;
  const dir = parentKey.includes('/') ? parentKey.slice(0, parentKey.lastIndexOf('/') + 1) : '';
  return relative(STYLES, join(STYLES, dir, spec))
    .split(sep)
    .join('/');
}

/* Flatten a stylesheet's import graph into the files the browser loads, in
 * cascade order.
 *
 * An @import is only legal before any style rule in its file, so an
 * imported stylesheet's rules always precede its importer's own rules: the
 * nested file comes first, then the file that imported it.
 *
 * A file that carries style rules of its own therefore contributes those
 * rules AFTER the stylesheets it imports; a pure manifest — a file that
 * only holds @imports — contributes its imports and nothing else, because
 * the browser replaces it with them. That distinction is a property of the
 * file, not of the side that is reading it, so both sides classify it the
 * same way.
 *
 * `childrenOf` decides where the children come from — the pinned manifests
 * for the expected order, the files themselves for the actual order. */
function flattenImports(key, childrenOf, out = [], seen = new Set()) {
  if (PACKAGE_CSS.has(key)) {
    out.push(key);
    return out;
  }
  const children = childrenOf(key);
  if (children.length === 0) {
    out.push(key);
    return out;
  }
  for (const spec of children) {
    const child = resolveSpec(key, spec);
    if (seen.has(child)) continue;
    seen.add(child);
    flattenImports(child, childrenOf, out, seen);
  }
  if (hasStyleRules(key)) out.push(key);
  return out;
}

/* Whether a stylesheet carries style rules of its own, as opposed to being
 * a pure manifest of @imports. */
function hasStyleRules(key) {
  const file = join(STYLES, key);
  if (!existsSync(file)) return false;
  try {
    const ast = postcss.parse(readFileSync(file, 'utf8'), { from: file });
    let found = false;
    ast.walkRules(() => {
      found = true;
    });
    return found;
  } catch {
    return false;
  }
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
}

function walkCss(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkCss(p));
    else if (entry.name.endsWith('.css')) out.push(p);
  }
  return out;
}

/* Palette families that belong to themes.css alone. The families are listed
 * as data and joined into a RegExp so the rule stays reviewable: every entry
 * here is a prefix that may end in any token segment. */
const PALETTE_FAMILIES = [
  'ui-bg',
  'ui-text',
  'ui-border',
  'ui-shadow',
  'ui-composer',
  'ui-sidebar',
  'ui-accent',
  'ui-danger',
  'ui-success',
  'ui-link',
  'ui-backdrop',
  'ui-on-accent',
  'cg-',
  'cgv-',
  'chatgpt-',
  'conversation-',
  'bg-',
  'text-',
  'border-',
];
const paletteDeclaration = new RegExp(
  String.raw`--(?:${PALETTE_FAMILIES.join('|')})[\w-]*\s*:`,
  'g',
);

/* shadcn semantic families, including the sidebar sub-family. Longest-first
 * so the alternation is easy to read; the trailing `:` anchors the match. */
const SEMANTIC_FAMILIES = [
  'card-foreground',
  'card',
  'popover-foreground',
  'popover',
  'primary-foreground',
  'primary',
  'secondary-foreground',
  'secondary',
  'muted-foreground',
  'muted',
  'accent-foreground',
  'accent',
  'destructive-foreground',
  'destructive',
  'background',
  'foreground',
  'border',
  'input',
  'ring',
  'sidebar-foreground',
  'sidebar-primary-foreground',
  'sidebar-primary',
  'sidebar-accent-foreground',
  'sidebar-accent',
  'sidebar-border',
  'sidebar-ring',
  'sidebar',
  'chart-[1-5]',
];
const semanticDeclaration = new RegExp(String.raw`--(?:${SEMANTIC_FAMILIES.join('|')})\s*:`, 'g');

function themeOwnershipProblems() {
  const problems = [];
  for (const file of walkCss(STYLES)) {
    const rel = relative(STYLES, file).split(sep).join('/');
    if (rel === 'themes.css' || rel === 'tokens.css') continue;
    const text = stripComments(readFileSync(file, 'utf8'));
    for (const match of [
      ...text.matchAll(paletteDeclaration),
      ...text.matchAll(semanticDeclaration),
    ]) {
      // Tailwind's --text-* names are type sizes, not legacy text colors.
      // Only aliases onto the existing font-size scale qualify; literal
      // values and any other text-family declaration remain forbidden.
      const declaration = text.slice(match.index, text.indexOf(';', match.index) + 1).trim();
      if (
        rel === 'foundations/ui.css' &&
        /^--text-(?:xs|sm|base|lg|xl|2xl)\s*:\s*var\(--ui-font-size-[\w-]+\);$/.test(declaration)
      )
        continue;
      const line = text.slice(0, match.index).split('\n').length;
      problems.push(
        `${rel}:${line} palette declaration outside themes.css: ${match[0].slice(0, -1)}`,
      );
    }
  }
  return problems;
}

function countMetric(re, text) {
  let n = 0;
  while (re.exec(text) !== null) n += 1;
  return n;
}

/* ---------- 3. stacked-id specificity ---------- */
/* A selector that repeats the same id (`#appShell#appShell#appShell …`) is
 * not styling, it is winning a cascade fight by brute force. Each new one
 * makes the next legitimate rule harder to place, which is how
 * The retired restore/ layer accumulated 21 of them. The count is ratcheted exactly
 * like the other metrics so it can only shrink.
 *
 * Each comma-separated selector is judged on its own: `#topicSetup` once in
 * three different selectors is not a stack, and `#` inside an attribute
 * selector value (`[href^='#citation-']`) is not an id selector at all. */
function stripAttributeSelectors(selector) {
  return selector.replace(/\[[^\]]*\]/g, '');
}

function countStackedIdSelectors(text) {
  let n = 0;
  try {
    postcss.parse(text).walkRules((rule) => {
      for (const selector of rule.selectors) {
        const counts = new Map();
        for (const match of stripAttributeSelectors(selector).matchAll(/#[A-Za-z][\w-]*/g)) {
          counts.set(match[0], (counts.get(match[0]) || 0) + 1);
        }
        if ([...counts.values()].some((count) => count >= 3)) {
          n += 1;
          break;
        }
      }
    });
  } catch {
    return 0;
  }
  return n;
}

/* Every `#id` occurrence in a selector, not just repeated ones. IDs are valid
 * DOM hooks (tests, JS mounts) but styling through them makes every later
 * rule fight specificity. The migration direction is a stable class or data
 * attribute on the same host; this counter makes that movement visible.
 * Attribute-selector values such as `[href^='#citation-']` are not ids. */
function countIdSelectors(text) {
  try {
    let n = 0;
    postcss.parse(text).walkRules((rule) => {
      for (const selector of rule.selectors) {
        n += (stripAttributeSelectors(selector).match(/#[A-Za-z][A-Za-z0-9_-]*/g) || []).length;
      }
    });
    return n;
  } catch {
    return 0;
  }
}

function importsIn(file) {
  const text = stripComments(readFileSync(file, 'utf8'));
  return [...text.matchAll(/@import\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);
}

const METRICS = {
  important: /!important/g,
  hexColor: /#[0-9a-fA-F]{3,8}\b/g,
  literalRadius: /border-radius:\s*(?:[0-9.]+px|var\([^)]*\)\s+[0-9.]+px)/g,
  stackedId: countStackedIdSelectors,
  idSelector: countIdSelectors,
  keyframes: /@(?:-webkit-)?keyframes\b/g,
  /*
   * Literal px font-size.
   *
   * This was the largest unguarded surface: ~190 live declarations spread over
   * 19 distinct sizes, including 11.5/12.5/13.5/14.5px half-steps that no
   * scale explains. tokens.css publishes a type scale (xxs→xxl, plus the
   * parity steps --ui-text-ui/body/hero), so a literal means that surface is
   * not on the scale and will not track the user's font-size preference.
   *
   * Counting is per-declaration, so `font-size: 12px` and `font-size:
   * calc(11px * var(--app-font-scale))` are both hits — the calc form is
   * still a literal step, just one that scales. Deliberate, documented
   * exceptions (a hero, a one-off) should be deleted rather than baselined.
   */
  literalFontSize: /font-size:\s*(?:\d+(?:\.\d+)?px|calc\(\s*\d+(?:\.\d+)?px)/g,
  /*
   * Reads of the shadcn semantic palette (--foreground, --muted-foreground,
   * --accent, …) in live stylesheets.
   *
   * Two token vocabularies are read side by side today: the --ui-* roles and
   * the shadcn semantic families. They agree value-for-value only because
   * themes.css aliases both onto the same Geist projection, so either read
   * renders the chosen colour — but every shadcn read is a second spelling
   * of a role that already exists, and a future projection change would have
   * to be mirrored in two vocabularies to stay consistent. The migration
   * direction is the --ui-* role (e.g. --foreground → --ui-text-primary);
   * themes.css keeps its reads permanently: it is the sanctioned bridge that
   * publishes one family in terms of the other. Baseline records the 2026-11-04
   * starting count (see docs/plans/2026-11-04-sidebar-ui-consistency.md, Pass 3).
   */
  shadcnVarReads:
    /var\(--(?:card-foreground|card|popover-foreground|popover|primary-foreground|secondary-foreground|muted-foreground|accent-foreground|destructive-foreground|background|foreground|primary|secondary|muted|accent|destructive|border|input|ring)(?![\w-])/g,
};

/* ---------- 1. cascade order ---------- */
/* One import tier per cascade layer; index.css must import them in
 * non-decreasing order. */
function tierOf(spec) {
  if (spec === './tokens.css') return 1;
  if (
    spec.startsWith('./foundations/') ||
    spec.startsWith('./layout/') ||
    spec.startsWith('./components/') ||
    spec.startsWith('./features/')
  )
    return 3;
  if (spec.startsWith('./parity/')) return 4;
  if (spec.startsWith('./polish/')) return 5;
  if (spec === './themes.css') return 6;
  return 3;
}

function compareManifest(manifest, expected, actual, label, problems) {
  if (actual.length !== expected.length) {
    problems.push(
      `${manifest} ${label} count changed (expected ${expected.length}, found ${actual.length})`,
    );
  }
  const length = Math.max(actual.length, expected.length);
  for (let i = 0; i < length; i += 1) {
    if (actual[i] !== expected[i]) {
      problems.push(
        `${manifest} ${label} #${i + 1} must be '${expected[i] ?? '(none)'}' (found '${actual[i] ?? '(none)'}')`,
      );
    }
  }
}

function checkCascadeOrder() {
  const imports = importsIn(join(STYLES, 'index.css'));
  const problems = [];
  const tiers = imports.map(tierOf);
  for (let i = 1; i < tiers.length; i += 1) {
    // Tiers must be non-decreasing EXCEPT that index.css imports aggregate manifests, which is already handled because the
    // nested order lives inside those index files. Here we only check the
    // top-level manifest.
    if (tiers[i] < tiers[i - 1]) {
      problems.push(
        `tier regression: '${imports[i]}' (tier ${tiers[i]}) imported after '${imports[i - 1]}' (tier ${tiers[i - 1]})`,
      );
    }
  }
  const themeImports = imports.filter((spec) => spec === './themes.css');
  if (themeImports.length !== 1)
    problems.push(`themes.css must be imported exactly once (found ${themeImports.length})`);
  if (imports.at(-1) !== './themes.css') problems.push('themes.css must be the final import');
  if (!imports.includes('./polish/index.css'))
    problems.push('polish/index.css missing from styles/index.css');

  for (const [manifest, expected] of Object.entries(ORDERED_MANIFESTS)) {
    compareManifest(manifest, expected, importsIn(join(STYLES, manifest)), 'import', problems);
  }

  /* The nested manifests are pinned the same way: a stylesheet that is
   * imported by another stylesheet has a fixed place in the cascade (the
   * @import has to sit before any rule, so the imported file lands
   * immediately before its importer), and that place is only reviewable if
   * it is written down. */
  for (const [manifest, expected] of Object.entries(NESTED_MANIFESTS)) {
    compareManifest(
      manifest,
      expected,
      importsIn(join(STYLES, manifest)),
      'nested import',
      problems,
    );
  }
  return problems;
}

/* ---------- 1b. split-load order ---------- */
/* P_perf-css-split — the single render-blocking stylesheet is delivered as
 * ordered slices (critical-* blocking, deferred-* via media=print swap).
 * The <link> order in frontend/index.html must reproduce the flattened
 * styles/index.css file-for-file: any shuffle silently flips cascade
 * winners. styles/index.css stays the canonical manifest (still checked
 * above); this check pins the HTML to it. */
function flattenLinkedStylesheet(manifest, attrs, linkIndex, problems) {
  /* A link is either a slice manifest (critical-*.css, expanded below)
   * or a self-contained leaf (no @import — the below-fold files). Both
   * contribute their files in document order. */
  const isManifest = manifest !== 'themes.css' && importsIn(join(STYLES, manifest)).length > 0;
  const isDeferred = (!isManifest && manifest !== 'themes.css') || manifest.startsWith('deferred-');
  if (isDeferred) {
    if (!/media="print"/.test(attrs) || !/onload="this\.media='all'"/.test(attrs)) {
      problems.push(
        `<link> #${linkIndex} (${manifest}) must load non-blocking via media="print" onload="this.media='all'"`,
      );
    }
  } else if (/media=/.test(attrs)) {
    problems.push(
      `<link> #${linkIndex} (${manifest}) is a critical slice and must stay render-blocking (no media=)`,
    );
  }
  if (manifest === 'themes.css') return { files: ['themes.css'], deferred: false };
  const nested = importsIn(join(STYLES, manifest));
  if (nested.length === 0) {
    /* Self-contained leaf linked directly. A leaf must stay @import-free:
     * Vite asset-handles non-entry stylesheet links instead of resolving
     * their imports, which would ship raw @import text to the browser. */
    const leafText = stripComments(readFileSync(join(STYLES, manifest), 'utf8'));
    if (/@import\s+['"]/.test(leafText)) {
      problems.push(
        `${manifest} is linked directly but contains @import — only slice manifests may carry imports`,
      );
      return { files: [], deferred: isDeferred };
    }
    return { files: [manifest], deferred: isDeferred };
  }
  return {
    files: flattenImports(manifest, (key) => importsIn(join(STYLES, key))),
    deferred: isDeferred,
  };
}

function checkHtmlLoadOrder() {
  const problems = [];
  /* The expected side comes from the pinned manifests; the actual side from
   * the files themselves. Both are flattened recursively, so a nested import
   * is tracked in the cascade instead of dropping out of the proof. */
  const flatExpected = flattenImports('index.css', (key) =>
    key === 'index.css' ? importsIn(join(STYLES, key)) : pinnedChildren(key),
  );
  const html = readFileSync(join(FRONTEND, 'index.html'), 'utf8');
  const linkRe = /<link\s+rel="stylesheet"\s+href="\/src\/styles\/([^"]+)"([^>]*)>/g;
  const flatActual = [];
  let m;
  let linkIndex = 0;
  let deferredCount = 0;
  while ((m = linkRe.exec(html)) !== null) {
    linkIndex += 1;
    const linked = flattenLinkedStylesheet(m[1], m[2] || '', linkIndex, problems);
    if (linked.deferred) deferredCount += 1;
    flatActual.push(...linked.files);
  }
  if (deferredCount === 0)
    problems.push(
      'no below-fold stylesheet links found in index.html — the css split regressed to a single blocking bundle',
    );
  if (flatActual.filter((f) => f === 'themes.css').length !== 1) {
    problems.push('themes.css must close the cascade exactly once as the final <link>');
  } else if (flatActual.at(-1) !== 'themes.css') {
    problems.push('themes.css must be the final stylesheet <link>');
  }
  if (flatActual.length !== flatExpected.length) {
    problems.push(
      `split-bundle file count changed (expected ${flatExpected.length}, found ${flatActual.length}) — styles/index.css and the index.html slices drifted`,
    );
  }
  const length = Math.max(flatActual.length, flatExpected.length);
  for (let i = 0; i < length; i += 1) {
    if (flatActual[i] !== flatExpected[i]) {
      problems.push(
        `cascade position #${i + 1} must be '${flatExpected[i] ?? '(none)'}' (found '${flatActual[i] ?? '(none)'}')`,
      );
    }
  }
  return problems;
}

/* ---------- 1d. unused keyframes ---------- */
/* A keyframe block with no `animation`/`animation-name` consumer is dead
 * motion. It still ships bytes and makes the motion audit look bigger than it
 * is, so keep the count at zero rather than ratcheting it. */
function checkUnusedKeyframes() {
  const defined = [];
  const used = new Set();
  for (const file of walkCss(STYLES)) {
    const rel = relative(STYLES, file).split(sep).join('/');
    const ast = postcss.parse(readFileSync(file, 'utf8'), { from: file });
    ast.walkAtRules('keyframes', (rule) => {
      defined.push({ name: rule.params.trim(), file: rel, line: rule.source?.start?.line ?? '?' });
    });
    ast.walkDecls(/^animation(?:-name)?$/, (decl) => {
      for (const match of decl.value.matchAll(/[A-Za-z_][A-Za-z0-9_-]*/g)) {
        used.add(match[0]);
      }
    });
  }
  return defined
    .filter(({ name }) => !used.has(name))
    .map(({ name, file, line }) => `${file}:${line} — unused @keyframes ${name}`);
}

/* ---------- 2. debt ratchet ---------- */
function collectCounts() {
  const totals = Object.fromEntries(Object.keys(METRICS).map((key) => [key, 0]));
  for (const file of walkCss(STYLES)) {
    const rel = relative(STYLES, file).split(sep).join('/');
    if (GENERATED_TOKEN_FILES.has(rel)) continue;
    const css = stripComments(readFileSync(file, 'utf8'));
    for (const [metric, matcher] of Object.entries(METRICS)) {
      /* themes.css is the sole palette owner and the sanctioned shadcn
         bridge: its literal colours and shadcn reads are the source of
         truth every other sheet projects from, not debt to migrate. */
      if ((metric === 'hexColor' || metric === 'shadcnVarReads') && rel === 'themes.css') continue;
      totals[metric] += typeof matcher === 'function' ? matcher(css) : countMetric(matcher, css);
    }
  }
  return totals;
}

/* ---------- 1c. nested @import legality ---------- */
/* An @import is only valid BEFORE any style rule in its file. A browser
 * drops an @import that appears after a rule — silently, with no error and
 * no console message — so the imported stylesheet simply never lands and
 * the cascade quietly loses whatever it was supposed to contribute.
 *
 * The cascade order proof cannot see this: the file is listed in the
 * manifest either way. Only the CSS grammar knows the import is dead, so
 * it has to be checked directly. */
function checkImportLegality() {
  const problems = [];
  for (const file of walkCss(STYLES)) {
    const rel = relative(STYLES, file).split(sep).join('/');
    let ast;
    try {
      ast = postcss.parse(readFileSync(file, 'utf8'), { from: file });
    } catch (error) {
      problems.push(`${rel}: could not be parsed — ${error.message}`);
      continue;
    }
    let sawRule = false;
    /* The root's own children are in document order, so a single pass can
     * tell whether a rule came before an import. */
    for (const node of ast.nodes) {
      if (node.type === 'rule') {
        sawRule = true;
        continue;
      }
      if (node.type === 'atrule' && node.name === 'import' && sawRule) {
        const line = node.source?.start?.line ?? '?';
        problems.push(
          `${rel}:${line} — @import appears after a style rule, so the browser drops it and the imported stylesheet never loads`,
        );
      }
    }
  }
  return problems;
}

function writeInitialBaseline(totals) {
  writeFileSync(
    BASELINE,
    JSON.stringify({ totals, generatedBy: 'check-css-debt.mjs --update' }, null, 2) + '\n',
  );
  console.log(
    'css-debt: no baseline found — wrote scripts/css-debt.baseline.json from current counts.',
  );
  console.log(
    'Review the numbers, commit the baseline, and re-run. Growth beyond it will now fail.',
  );
}

function writeShrunkBaseline(totals, baseline) {
  const shrunk = {};
  for (const [metric, count] of Object.entries(totals)) {
    shrunk[metric] = Math.min(count, baseline.totals[metric] ?? count);
  }
  writeFileSync(
    BASELINE,
    JSON.stringify({ totals: shrunk, generatedBy: 'check-css-debt.mjs --update' }, null, 2) + '\n',
  );
  console.log('css-debt: baseline updated (counts only ever shrink).');
}

function compareTotals(totals, baseline, failures) {
  for (const [metric, count] of Object.entries(totals)) {
    const limit = baseline?.totals?.[metric];
    if (limit == null) {
      failures.push(`baseline missing ${metric}`);
    } else if (count > limit) {
      failures.push(
        `${metric}: ${count} > baseline ${limit} (+${count - limit}). Design debt may only shrink.`,
      );
    }
  }
}

function main() {
  const failures = [
    ...checkCascadeOrder().map((problem) => `cascade: ${problem}`),
    ...checkHtmlLoadOrder().map((problem) => `load order: ${problem}`),
    ...checkImportLegality().map((problem) => `import legality: ${problem}`),
    ...checkUnusedKeyframes().map((problem) => `unused motion: ${problem}`),
    ...themeOwnershipProblems().map((problem) => `theme ownership: ${problem}`),
  ];
  const totals = collectCounts();
  const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : null;

  if (!baseline) {
    writeInitialBaseline(totals);
  } else if (UPDATE) {
    writeShrunkBaseline(totals, baseline);
  } else {
    compareTotals(totals, baseline, failures);
  }

  if (failures.length) {
    console.error('css-debt check FAILED:');
    for (const failure of failures) console.error('  - ' + failure);
    process.exitCode = 1;
  } else if (!baseline || UPDATE) {
    // informational paths above already printed; exit 0
  } else {
    console.log('css-debt check passed.', JSON.stringify(totals));
  }
}

main();
