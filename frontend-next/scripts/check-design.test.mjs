import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectCss, inspectImports, overages } from './check-design.mjs';

test('semantic tokens pass; literal colors, radii and animation durations fail', () => {
  assert.deepEqual(inspectCss('app/feature.module.css', '.x{color:var(--sc-text);border-radius:var(--sc-radius-row);transition:color var(--sc-motion-fast)}'), {});
  const actual = inspectCss('app/feature.module.css', '.x{color:#abc;border-radius:12px;transition:all 150ms;box-shadow:0 0 4px rgb(0 0 0 / 10%)}');
  const rules = overages(actual, {}).map((entry) => entry.key[0]);
  assert.deepEqual(rules.sort(), ['literal-color', 'literal-color', 'literal-motion', 'literal-radius', 'transition-all']);
});

test('theme owner and SVG URL fragment are not debt', () => {
  assert.deepEqual(inspectCss('app/theme.css', ':root{--sc-text:#fff}'), {});
  assert.deepEqual(inspectCss('app/feature.module.css', '.x{filter:url(#abc);color:currentColor}'), {});
});

test('grandfathered occurrences are exact-count shrink-only', () => {
  const old = inspectCss('app/f.css', '.x{color:#abc}');
  assert.equal(overages(old, old).length, 0);
  assert.equal(overages({}, old).length, 0);
  assert.equal(overages(inspectCss('app/f.css', '.x{color:#abc}.y{color:#abc}'), old).length, 1);
  assert.equal(overages(inspectCss('app/f.css', '.x{color:#def}'), old).length, 1);
});

test('icon imports are AST-based and use the common entry', () => {
  assert.deepEqual(inspectImports('app/feature.tsx', 'import { SearchIcon } from "../ui/icons"; // import X from "lucide-react"'), {});
  assert.equal(overages(inspectImports('app/feature.tsx', 'import { Search } from "lucide-react";'), {}).length, 1);
  assert.equal(overages(inspectImports('app/feature.tsx', 'import("@openai/apps-sdk-ui/components/Icon")'), {}).length, 1);
  assert.deepEqual(inspectImports('app/ui/icons.tsx', 'import { Search } from "lucide-react";'), {});
});
