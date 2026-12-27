import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const LIT = '(?:[0-9.]+(?:rem|px|ms|s|%|em)|400|500|600|700|999px|50%)';
const files = execSync('git ls-files app e2e design scripts', { encoding: 'utf8' }).split('\n').filter((f) => /\.(css|ts|tsx|mjs)$/.test(f));
let total = 0;
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  let out = src.replace(new RegExp(String.raw`var\(\s*(` + LIT + String.raw`)\s*,\s*(?:[^()]|\([^()]*\))*\)`, 'g'), '$1');
  out = out.replace(new RegExp(String.raw`var\(\s*(` + LIT + String.raw`)\s*\)`, 'g'), '$1');
  if (out !== src) { writeFileSync(f, out); total++; console.log(f); }
}
console.log(total);
