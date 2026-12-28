// Diff home-measure.json into a readable comparison report.
import { readFileSync } from 'node:fs';
const data = JSON.parse(readFileSync(new URL('./home-measure.json', import.meta.url), 'utf8'));

const keys = [...new Set([...Object.keys(data.ref), ...Object.keys(data.next)])];
const flat = (o, p = '') => {
  const rows = {};
  if (o == null || typeof o !== 'object') return { [p]: o };
  for (const [k, v] of Object.entries(o)) Object.assign(rows, flat(v, p ? p + '.' + k : k));
  return rows;
};

for (const key of keys) {
  const a = flat(data.ref[key] ?? null, key);
  const b = flat(data.next[key] ?? null, key);
  const props = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(p => !/fontFamily/.test(p));
  const diffs = props.filter(p => String(a[p]) !== String(b[p]));
  if (!diffs.length) { console.log(`== ${key}: identical`); continue; }
  console.log(`== ${key}`);
  for (const p of diffs) console.log(`   ${p.padEnd(28)} REF: ${String(a[p]).slice(0, 60).padEnd(60)} NEXT: ${b[p]}`);
}
