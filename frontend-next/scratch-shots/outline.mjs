import { readFileSync } from 'node:fs';
import postcss from 'postcss';
const file = process.argv[2];
const root = postcss.parse(readFileSync(file, 'utf8'));
const rows = [];
root.each((n) => {
  const start = n.source.start.line, end = n.source.end.line;
  const decls = (function c(x){ let k=0; x.each?.(y => { k += y.type==='decl'?1:c(y); }); return k; })(n);
  const sel = n.selector || (n.name === 'media' ? '@media ' + n.params : '@' + n.name);
  rows.push([start, end - start + 1, decls, sel.slice(0, 110).replace(/\s+/g,' ')]);
});
for (const r of rows) console.log(String(r[0]).padStart(5), String(r[1]).padStart(4), String(r[2]).padStart(3), r[3]);
