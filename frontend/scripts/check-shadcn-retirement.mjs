#!/usr/bin/env node
/* The retired shadcn registry and its imports must stay absent. */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'src');
const SHADCN_DIR = join(SRC, 'react', 'ui', 'shadcn');

function walk(dir, results = []) {
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'vendor-files') walk(full, results);
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const imports = [];
const importRe = /(?:from\s+|import\s*\(\s*)['"][^'"]*(?:ui\/|\.\/)shadcn(?:\/[^'"]*)?['"]/;
for (const file of walk(SRC)) {
  if (importRe.test(readFileSync(file, 'utf8'))) imports.push(relative(ROOT, file));
}

const failures = [...imports];
if (existsSync(SHADCN_DIR)) failures.unshift(relative(ROOT, SHADCN_DIR));
if (existsSync(join(ROOT, 'components.json'))) failures.unshift('components.json');
if (failures.length) {
  console.error(`Retired shadcn sources or imports found:
${failures.join('\n')}`);
  process.exit(1);
}
console.log('shadcn retirement check passed (no registry or imports).');
