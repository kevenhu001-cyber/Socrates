import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  baselineIncreases,
  inspectCss,
  inspectImports,
  inspectInlineStyles,
  overages,
  readPriorBaseline,
} from './check-design.mjs';

test('semantic tokens pass; literal colors, radii and animation durations fail', () => {
  assert.deepEqual(
    inspectCss(
      'app/feature.module.css',
      '.x{color:var(--sc-text);border-radius:var(--sc-radius-row);transition:color var(--sc-motion-fast)}',
    ),
    {},
  );
  const actual = inspectCss(
    'app/feature.module.css',
    '.x{color:#abc;border-radius:12px;transition:all 150ms;box-shadow:0 0 4px rgb(0 0 0 / 10%)}',
  );
  const rules = overages(actual, {}).map((entry) => entry.key[0]);
  assert.deepEqual(rules.sort(), [
    'literal-color',
    'literal-color',
    'literal-motion',
    'literal-radius',
    'transition-all',
  ]);
});

test('easing curves and page layers come from theme roles', () => {
  assert.deepEqual(
    inspectCss(
      'app/feature.module.css',
      '.x{transition:opacity var(--sc-motion-fast) var(--sc-ease-out);animation:global(sc-sweep) var(--sc-motion-shimmer) linear infinite;z-index:2}.y{z-index:var(--sc-z-toast)}',
    ),
    {},
  );
  const actual = inspectCss(
    'app/feature.module.css',
    '.x{transition:opacity var(--sc-motion-fast) cubic-bezier(.2,.8,.2,1);animation-timing-function:ease-in;z-index:100}',
  );
  assert.deepEqual(overages(actual, {}).map((entry) => entry.key[0]).sort(), [
    'literal-easing',
    'literal-easing',
    'literal-z-index',
  ]);
});

test('theme owner and SVG URL fragment are not debt', () => {
  assert.deepEqual(inspectCss('app/theme.css', ':root{--sc-text:#fff}'), {});
  assert.deepEqual(
    inspectCss('app/feature.module.css', '.x{filter:url(#abc);color:currentColor}'),
    {},
  );
});

test('grandfathered occurrences are exact-count shrink-only', () => {
  const old = inspectCss('app/f.css', '.x{color:#abc}');
  assert.equal(overages(old, old).length, 0);
  assert.equal(overages({}, old).length, 0);
  assert.equal(overages(inspectCss('app/f.css', '.x{color:#abc}.y{color:#abc}'), old).length, 1);
  assert.equal(overages(inspectCss('app/f.css', '.x{color:#def}'), old).length, 1);
});

test('JSX inline styles use the same theme rules as CSS declarations', () => {
  assert.deepEqual(
    inspectInlineStyles(
      'app/feature.tsx',
      'export const X = () => <span style={{ color: "var(--sc-text)", fontSize: "var(--sc-font-size-md)", borderRadius: "var(--sc-radius-row)" }} />;',
    ),
    {},
  );
  const actual = inspectInlineStyles(
    'app/feature.tsx',
    'export const X = () => <span style={{ color: "#fff", fontSize: 16, fontWeight: 700, borderRadius: 12 }} />;',
  );
  assert.deepEqual(overages(actual, {}).map((entry) => entry.key[0]).sort(), [
    'literal-color',
    'literal-font-size',
    'literal-font-weight',
    'literal-radius',
  ]);
  assert.deepEqual(
    inspectInlineStyles(
      'app/feature.tsx',
      'export const X = () => <svg><path fill="#fff" fontSize={12} /></svg>;',
    ),
    {},
  );
});

test('icon imports are AST-based and use the common entry', () => {
  assert.deepEqual(
    inspectImports(
      'app/feature.tsx',
      'import { SearchIcon } from "../ui/icons"; // import X from "lucide-react"',
    ),
    {},
  );
  assert.equal(
    overages(inspectImports('app/feature.tsx', 'import { Search } from "lucide-react";'), {})
      .length,
    1,
  );
  assert.equal(
    overages(inspectImports('app/feature.tsx', 'import("@openai/apps-sdk-ui/components/Icon")'), {})
      .length,
    1,
  );
  assert.deepEqual(
    inspectImports('app/ui/icons.tsx', 'import { Search } from "lucide-react";'),
    {},
  );
});

test('bare font-size literals are debt; function, relative and token values are not', () => {
  const flagged = inspectCss(
    'app/f.css',
    '.x{font-size:13px}.y{font-size:.875rem}.z{font-weight:600}',
  );
  const rules = overages(flagged, {})
    .map((entry) => entry.key[0])
    .sort();
  assert.deepEqual(rules, ['literal-font-size', 'literal-font-size', 'literal-font-weight']);
  assert.deepEqual(inspectCss('app/f.css', '.x{font-size:calc(var(--x) * 24px)}'), {});
  assert.deepEqual(inspectCss('app/f.css', '.x{font-size:clamp(1rem, 4vw, 2rem)}'), {});
  assert.deepEqual(inspectCss('app/f.css', '.x{font-size:1.5em}'), {});
  assert.deepEqual(inspectCss('app/f.css', '.x{font-size:var(--sc-fs-md)}'), {});
  assert.deepEqual(inspectCss('app/f.css', '.x{font-size:inherit}'), {});
  assert.deepEqual(inspectCss('app/f.css', '.x{font-weight:var(--sc-weight-bold)}'), {});
});

test('base-ref ratchet skips rules absent from the prior baseline', () => {
  const prior = inspectCss('app/f.css', '.x{color:#abc}');
  const grown = { ...prior, ...inspectCss('app/f.css', '.x{color:#abc}.x{color:#abc}') };
  const withNewRule = { ...grown, ...inspectCss('app/f.css', '.x{font-size:13px}') };
  const skipped = baselineIncreases(withNewRule, prior);
  assert.deepEqual(skipped.newRules, ['literal-font-size']);
  assert.equal(skipped.increases.length, 1);
  assert.equal(skipped.increases[0].key[0], 'literal-color');
  const noGrowth = baselineIncreases(inspectCss('app/f.css', '.x{font-size:13px}'), prior);
  assert.equal(noGrowth.increases.length, 0);
  assert.deepEqual(noGrowth.newRules, ['literal-font-size']);
});

test('base-ref ratchet reads the prior baseline from a package subdirectory', () => {
  const repo = mkdtempSync(join(tmpdir(), 'design-ratchet-'));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  try {
    git('init', '-q');
    git('config', 'user.name', 'Design test');
    git('config', 'user.email', 'design@example.invalid');
    git('commit', '--allow-empty', '-qm', 'before baseline');
    const fresh = git('rev-parse', 'HEAD');
    const pkg = join(repo, 'frontend-next');
    const old = inspectCss('app/f.css', '.x{color:#abc}');
    mkdirSync(join(pkg, 'design'), { recursive: true });
    writeFileSync(join(pkg, 'design/design-debt.baseline.json'), JSON.stringify(old));
    git('add', 'frontend-next');
    git('commit', '-qm', 'baseline');
    const base = git('rev-parse', 'HEAD');
    assert.equal(readPriorBaseline(fresh, pkg), null);
    assert.deepEqual(readPriorBaseline(base, pkg), old);
    assert.equal(
      overages(inspectCss('app/f.css', '.x{color:#def}'), readPriorBaseline(base, pkg)).length,
      1,
    );
    assert.throws(() => readPriorBaseline('0'.repeat(40), pkg));
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
