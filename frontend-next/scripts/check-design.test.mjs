import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  inspectCss,
  inspectCssModuleReferences,
  inspectRetiredTokens,
  inspectImports,
  inspectInlineStyles,
  overages,
} from './check-design.mjs';

test('ordinary design values are not mechanical debt', () => {
  assert.deepEqual(
    inspectCss(
      'app/feature.module.css',
      '.x{color:#abc;border-radius:12px;font-size:13px;transition:color 150ms ease-out;box-shadow:0 0 4px rgb(0 0 0 / 10%)}',
    ),
    {},
  );
});

test('transition-all is flagged', () => {
  const actual = inspectCss(
    'app/feature.module.css',
    '.x{transition:all 150ms}.y{transition-property:all}',
  );
  assert.deepEqual(
    overages(actual, {}).map((entry) => entry.key[0]),
    ['transition-all', 'transition-all'],
  );
  assert.deepEqual(inspectCss('app/feature.module.css', '.x{transition:color 150ms}'), {});
});

test('hard-coded page layers are flagged; local stacking stays free', () => {
  assert.deepEqual(
    inspectCss('app/feature.module.css', '.x{z-index:2}.y{z-index:var(--sc-z-toast)}'),
    {},
  );
  const actual = inspectCss('app/feature.module.css', '.x{z-index:100}');
  assert.deepEqual(
    overages(actual, {}).map((entry) => entry.key[0]),
    ['literal-z-index'],
  );
});

test('inline zIndex uses the same page-layer rule', () => {
  assert.deepEqual(
    inspectInlineStyles(
      'app/feature.tsx',
      'export const X = () => <span style={{ zIndex: 3 }} />;',
    ),
    {},
  );
  const actual = inspectInlineStyles(
    'app/feature.tsx',
    'export const X = () => <span style={{ zIndex: 100 }} />;',
  );
  assert.deepEqual(
    overages(actual, {}).map((entry) => entry.key[0]),
    ['literal-z-index'],
  );
});

test('duplicate keyframes and retired token reads are flagged', () => {
  const duplicate = inspectCss(
    'app/feature.module.css',
    '@keyframes enter{from{opacity:0}}@keyframes enter{to{opacity:1}}',
  );
  assert.deepEqual(
    overages(duplicate, {}).map((entry) => entry.key[0]),
    ['duplicate-keyframes'],
  );
  assert.deepEqual(
    inspectRetiredTokens(
      'app/feature.ts',
      'theme.getPropertyValue("--sc-action-menu-height");',
    ),
    {},
  );
  const retired = inspectRetiredTokens(
    'app/feature.ts',
    'theme.getPropertyValue("--sc-canvas"); color: var(--sc-action); background: `var(--sc-note-${color})`; fill: var(--sc-code);',
  );
  assert.deepEqual(overages(retired, {}).length, 4);
});

test('undefined CSS module class references are flagged', () => {
  const classes = new Set(['present']);
  const resolveClasses = () => classes;
  assert.deepEqual(
    inspectCssModuleReferences(
      'app/feature.tsx',
      'import styles from "./feature.module.css"; export const X = () => <div className={styles.present} />;',
      resolveClasses,
    ),
    {},
  );
  const missing = inspectCssModuleReferences(
    'app/feature.tsx',
    'import styles from "./feature.module.css"; export const X = () => <div className={`${styles.missing} ${styles["alsoMissing"]}`} />;',
    resolveClasses,
  );
  assert.deepEqual(
    overages(missing, {}).map((entry) => entry.key[0]),
    ['undefined-css-class', 'undefined-css-class'],
  );
});

test('icon imports use the common entry', () => {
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
