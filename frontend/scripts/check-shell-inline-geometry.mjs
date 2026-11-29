#!/usr/bin/env node
/**
 * Shell inline geometry cannot carry breakpoint-dependent sizes.
 *
 * `packages/ui` writes some chrome geometry as inline style objects. An inline
 * `width`/`height`/`padding` wins over every `@media` rule in
 * `frontend/src/styles`, which is how the sidebar's 44px phone action and the
 * 36px brand became dead CSS. New chrome geometry belongs in the surface
 * stylesheet; when a shared component must expose a knob, expose a
 * `var(--…, fallback)` string, not a number.
 *
 * Scope: the two files where inline geometry currently blocks the phone
 * media queries. Expand the list as more of `packages/ui` is audited.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILES = [
  'packages/ui/src/shell/Sidebar.tsx',
  'packages/ui/src/composer/ComposerControls.tsx',
];

const PROPERTY =
  /^(?:width|height|minWidth|minHeight|padding(?:Top|Bottom|Left|Right|Inline|InlineStart|InlineEnd|Block|Horizontal|Vertical)?|borderRadius|gap|rowGap|columnGap)$/;
const DECLARATION = /^\s*([A-Za-z][A-Za-z0-9]*):\s*(.+?),?\s*$/;

const violations = [];
for (const file of FILES) {
  const text = readFileSync(resolve(ROOT, file), 'utf8').split('\n');
  for (const [index, line] of text.entries()) {
    const match = DECLARATION.exec(line);
    if (!match) continue;
    const [, property, rawValue] = match;
    if (!PROPERTY.test(property)) continue;
    const value = rawValue.replace(/,$/, '').trim();
    if (value === '0') continue;
    if (/^-?\d+(?:\.\d+)?$/.test(value)) {
      violations.push(`${file}:${index + 1}  ${property}: ${value}`);
    }
  }
}

if (violations.length) {
  console.error(
    'shell geometry: inline numeric width/height/padding/radius/gap is not allowed.\n' +
      'Move the value to the surface stylesheet, or pass a var(--…, fallback) string.\n',
  );
  for (const violation of violations) console.error(violation);
  process.exit(1);
}

console.log(`shell geometry passed (${FILES.length} files, no inline numeric geometry).`);
