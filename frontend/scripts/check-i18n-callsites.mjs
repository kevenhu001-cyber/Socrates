#!/usr/bin/env node
/**
 * scripts/check-i18n-callsites.mjs — every `t('…')` key must exist in en.ts.
 *
 * WHY
 * ---
 * `check-i18n-locales.mjs` proves en and zh carry the same key set. Nothing
 * proves that the keys the code *asks for* exist in either table: `t()` takes a
 * plain string, falls back to the key itself, so a typo renders
 * `chat.stopGeneratingg` in the UI instead of failing a build. That is a
 * one-character defect that no test and no type checks.
 *
 * SCOPE
 * -----
 * Literal keys only, from `frontend/src/**` and `frontend/index.html`:
 *
 *   t('chat.stop')                  static call
 *   t(`chat.stop`)                  template literal with no interpolation
 *   data-i18n-key="chat.stop"       the static-shell translation hook
 *
 * A key computed at runtime (`t(someVariable)`, or a template literal with
 * `${…}`) is skipped by design — the table cannot be proven to contain it, and
 * guessing would make the guard lie.
 *
 * Usage: node scripts/check-i18n-callsites.mjs
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(FRONTEND, 'src');
const EN_PATH = join(SRC, 'i18n', 'en.ts');
const INDEX_HTML = join(FRONTEND, 'index.html');

/* A locale key is a dotted identifier in quotes followed by a colon. Keeping
 * the dot requirement stops this matching unrelated quoted object keys. */
const KEY_RE = /(['"])([A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+)\1\s*:/g;
const enSource = readFileSync(EN_PATH, 'utf8');
const enKeys = new Set([...enSource.matchAll(KEY_RE)].map((match) => match[2]));
if (enKeys.size === 0) {
  console.error(
    `parsed 0 keys from ${relative(FRONTEND, EN_PATH)} — refusing to gate on an empty parse`,
  );
  process.exit(1);
}

const CALL_RE = /(?:^|[^\w$.])t\(\s*(['"`])([^'"`$\\]+)\1\s*[,)]/g;
const ATTR_RE = /data-i18n-key\s*=\s*(?:"([^"]+)"|'([^']+)')/g;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'vendor-files') walk(full, out);
    } else if (/\.(ts|tsx|html)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const lineOf = (source, offset) => source.slice(0, offset).split('\n').length;
const missing = [];
let checked = 0;

for (const file of [...walk(SRC), INDEX_HTML]) {
  if (!existsSync(file)) continue;
  const source = readFileSync(file, 'utf8');
  const where = relative(FRONTEND, file).split('\\').join('/');
  for (const [pattern, group] of [
    [CALL_RE, 2],
    [ATTR_RE, 1],
  ]) {
    for (const match of source.matchAll(pattern)) {
      const key = match[group] || match[group + 1];
      if (!key || !key.includes('.')) continue;
      checked += 1;
      if (!enKeys.has(key)) missing.push(`${where}:${lineOf(source, match.index)}: ${key}`);
    }
  }
}

if (missing.length) {
  console.error(`i18n key check FAILED — ${missing.length} key(s) not in src/i18n/en.ts:\n`);
  for (const entry of missing) console.error(`  ${entry}`);
  console.error(
    '\nAdd the key to src/i18n/en.ts and src/i18n/zh.ts (both, in the same change), ' +
      'or fix the spelling at the call site.',
  );
  process.exit(1);
}

console.log(`i18n call-site check passed (${checked} static key(s), all present in en.ts).`);
