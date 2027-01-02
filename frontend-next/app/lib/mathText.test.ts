import { describe, expect, it } from 'vitest';
import katex from 'katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { mathText, repairMathEnvironments } from './mathText';

type MdNode = { type: string; value?: string; children?: MdNode[] };

function parseMarkdown(source: string) {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .parse(mathText(source)) as unknown as MdNode;
}

function collect(tree: MdNode, type: string): MdNode[] {
  const found: MdNode[] = [];
  const visit = (node: MdNode) => {
    if (node.type === type) found.push(node);
    for (const child of node.children ?? []) visit(child);
  };
  visit(tree);
  return found;
}

describe('smart LaTeX normalization', () => {
  it('maps common AMS environments and removes renderer-breaking labels', () => {
    const source = '$$\\begin{align*} a &= b \\\\ c &= d \\end{align*}\\label{eq:1}\\tag{3}$$';
    const repaired = repairMathEnvironments(source);
    expect(repaired).toContain('\\begin{aligned}');
    expect(repaired).toContain('\\end{aligned}');
    expect(repaired).not.toContain('\\label');
    expect(repaired).toContain('\\qquad(3)');
  });

  it('wraps a bare, complete aligned block in display delimiters', () => {
    const source = '\\begin{aligned}\na &= b \\\\\n\\end{aligned}';
    expect(mathText(source)).toBe('$$\n' + source + '\n$$');
  });

  it('waits for the display closer and fences a bracketed derivation only once', () => {
    const body = '\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}';
    const partial = '解：\n\\[\n' + body;
    expect(mathText(partial, true)).toBe('解：\n$$');
    for (const streaming of [true, false]) {
      expect(mathText(partial + '\n\\]', streaming)).toBe('解：\n$$\n' + body + '\n$$');
    }
  });

  it('keeps text and prices after an attached display closer out of the equation', () => {
    const source = '$$x = 2\n+ 3$$。Costs $5 and $10. Then \\(y\\).';
    expect(mathText(source)).toBe('$$\nx = 2\n+ 3\n$$\n。Costs \\$5 and \\$10. Then $y$.');
  });

  it('renders a compact display even when followed immediately by Chinese prose', () => {
    const sentence = '。因此 $x$ 为正。';
    for (const streaming of [false, true]) {
      expect(mathText('$$x = 2$$' + sentence, streaming)).toBe(
        '$$\nx = 2\n$$\n' + sentence,
      );
      expect(mathText('1. $$x = 2$$' + sentence, streaming)).toBe(
        '1. $$\n   x = 2\n   $$\n   ' + sentence,
      );
    }
  });

  it('keeps CRLF formulas and their trailing prose on the right lines', () => {
    for (const streaming of [false, true]) {
      expect(mathText('$$x = 2$$。结论\r\n下一段', streaming)).toBe(
        '$$\nx = 2\n$$\n。结论\r\n下一段',
      );
      expect(mathText('$$x\r\n+ y$$。结论\r\nNext prose', streaming)).toBe(
        '$$\nx\r\n+ y\n$$\n。结论\r\nNext prose',
      );
    }
  });

  it('keeps a compact formula inline inside a GFM table row', () => {
    const tree = parseMarkdown('Formula | Meaning\n--- | ---\n$$x^2$$ | Squared\nplain | row');
    const tables = collect(tree, 'table');
    expect(tables).toHaveLength(1);
    expect(tables[0]!.children).toHaveLength(3);
    expect(collect(tree, 'inlineMath').length).toBeGreaterThan(0);
    expect(collect(tree, 'math')).toHaveLength(0);
  });

  it('keeps literal formulas inside fences in list items and code spans', () => {
    const fenced = parseMarkdown('- ```latex\n  $$x$$。\n  ```\n\n$$y$$。done');
    const codes = collect(fenced, 'code');
    expect(codes).toHaveLength(1);
    expect(codes[0]!.value).toBe('$$x$$。');
    expect(collect(fenced, 'math')).toHaveLength(1);

    const spanned = parseMarkdown('Use `code\n$$x$$。still code` then\n\n$$y$$。done');
    const spans = collect(spanned, 'inlineCode');
    expect(spans).toHaveLength(1);
    expect(spans[0]!.value).toContain('$$x$$。');
    expect(collect(spanned, 'math')).toHaveLength(1);
  });

  it('formats an equation that precedes a multiline code span', () => {
    const tree = parseMarkdown('$$x^2$$。See `pow\n(x, 2)` end');
    expect(collect(tree, 'math')).toHaveLength(1);
    expect(collect(tree, 'inlineCode')[0]!.value).toContain('pow');
  });

  it('handles spaced thematic breaks without stalling', () => {
    const divider = Array.from({ length: 28 }, () => '-').join('  ');
    expect(mathText(divider + '\n\n$$x$$。done')).toContain('$$\nx\n$$');
    expect(mathText('* * * * * * * * * * * * * * * *')).toBe('* * * * * * * * * * * * * * * *');
  });

  it('keeps currency separate from an incoming explicit formula', () => {
    const before = '预算 \\$5 与 $10；';
    const formula = 'f_0=\\omega_0/(2\\pi)';
    expect(mathText(before + '\\(f_0=', true)).toBe('预算 \\$5 与 \\$10；⋯');
    for (const streaming of [true, false]) {
      expect(mathText('预算 $10；\\(x\\)，$y$。', streaming)).toBe('预算 \\$10；$x$，$y$。');
      expect(mathText(before + '\\(' + formula + '\\)。', streaming)).toBe(
        '预算 \\$5 与 \\$10；$' + formula + '$。',
      );
    }
    for (const mark of '，。；：！？．') {
      expect(mathText('$1,200.50' + mark + '$x$')).toBe('\\$1,200.50' + mark + '$x$');
    }
    for (const source of [
      '$10；x$',
      '$10；$后文',
      '$10，$以及$y$。',
      '$10$，$2\\pi f$',
      '`$10；$x$`',
    ]) {
      expect(mathText(source)).toBe(source);
    }
    expect(mathText('\\(10，\\)以及$y$。')).toBe('$10，$以及$y$。');
    expect(mathText('$10；$x$$5')).toBe('\\$10；$x$\\$5');
    expect(mathText('$10；  \\(x\\)')).toBe('\\$10；  $x$');
    expect(mathText('`$10；\\(x\\)`')).toBe('`$10；\\(x\\)`');
  });

  it('preserves a completed list display while the next answer chunk is pending', () => {
    const source = '1. \\[\nx=1\n\\]\n\n[/inline]y[/inline]';
    expect(mathText(source, true)).toBe('1. $$\n   x=1\n   $$\n\n$y$');
  });

  it('preserves literal LaTeX source in inline code without skipping neighboring math', () => {
    const example = String.raw`$\begin{align}x&=1\end{align}\label{eq:x}\tag{1}$`;
    const formula = String.raw`$y\label{eq:y}\tag{2}$`;
    for (const code of [example, '$unclosed', example.replace('x&=1', 'x&=1\n+2')]) {
      const source = '示例 `' + code + '`，结果 ' + formula;
      for (const streaming of [true, false]) {
        const expected = '示例 `' + code + '`，结果 ' + String.raw`$y\qquad(2)$`;
        expect(mathText(source, streaming)).toBe(expected);
      }
      const tree = parseMarkdown(source);
      expect(collect(tree, 'inlineCode')[0]!.value).toBe(code);
      const math = collect(tree, 'inlineMath');
      expect(math).toHaveLength(1);
      expect(math[0]!.value).toBe(String.raw`y\qquad(2)`);
      expect(() => katex.renderToString(math[0]!.value!, { throwOnError: true })).not.toThrow();
    }
    expect(mathText('\\`not code ' + formula)).toBe('\\`not code ' + String.raw`$y\qquad(2)$`);
  });

  it('keeps fenced examples byte-for-byte intact', () => {
    const source = '```tex\n$\\begin{align} a &= b \\end{align}\\label{x}$\n```';
    expect(repairMathEnvironments(source)).toBe(source);
    expect(mathText(source)).toBe(source);
  });

  it('keeps completed math and inline code while holding back only unfinished TeX', () => {
    expect(mathText('已知 $x$，代入 \\[f(x) =\nx^2', true)).toBe('已知 $x$，代入 ⋯');
    expect(mathText('`$abc` 和 $z+', true)).toBe('`$abc` 和 ⋯');
    expect(mathText('看 `$abc` 和 $z+', true)).toBe('看 `$abc` 和 ⋯');
    expect(mathText('解法\n\\begin{aligned}\nx &= 1', true)).toBe('解法\n$$');
    expect(mathText('给定 $x$，计算 $$a^2', true)).toBe('给定 $x$，计算 ⋯');
    expect(mathText('例子 `\\[x`', true)).toBe('例子 `\\[x`');
  });

  it('holds the display slot and list marker until the closing delimiter arrives', () => {
    for (const tail of ['$$', '$$x', '$$x$', '\\[', '\\[x', '\\[x\\']) {
      expect(mathText('1. ' + tail, true)).toBe('1. $$');
    }
    expect(mathText('1. $$x$$', true)).toBe('1. $$\n   x\n   $$');
  });

  it('distinguishes numeric TeX tails from currency and literal examples', () => {
    for (const tail of ['$2x+', '$2\\pi', '$3.6 =', '$2^']) {
      expect(mathText('代入 $x$，得 ' + tail, true)).toBe('代入 $x$，得 ⋯');
    }
    expect(mathText('价格 $10 and $20', true)).toBe('价格 \\$10 and \\$20');
    expect(mathText('\\$2x', true)).toBe('\\$2x');
    expect(mathText('示例 `$2x`', true)).toBe('示例 `$2x`');
    expect(mathText('$$x$$\n```tex\n$2x', true)).toBe('$$\nx\n$$\n```tex\n$2x');
    expect(mathText('$2x+1$', true)).toBe('$2x+1$');
  });

  it('does not typeset a half-streamed formula', () => {
    expect(mathText('答案是 $x +', true)).not.toContain('$');
    expect(mathText('答案是 $x +', true)).toContain('⋯');
  });

  it('keeps conditional probability and absolute values inside their table cells', () => {
    const text = String.raw`| Formula | Meaning |
| --- | --- |
| $P(A|B)$ | conditional probability |
| $\left|x\right|$ | absolute value |
| $\{x|x>0\}$ | set builder |
| $x^2$ | ordinary equation |`;
    const tree = parseMarkdown(text);
    const table = collect(tree, 'table')[0]!;
    expect(table.children).toHaveLength(5);
    for (const row of table.children!) expect(row.children).toHaveLength(2);
    const formulas = collect(table, 'inlineMath');
    expect(formulas).toHaveLength(4);
    for (const formula of formulas) expect(() => katex.renderToString(formula.value!, { throwOnError: true })).not.toThrow();
    expect(formulas[0].value).toMatch(/P\(A(?:\||\\vert\s*|\\mid\s*)B\)/);
    expect(formulas[1].value).toMatch(/\\left(?:\||\\vert\s*)x\\right(?:\||\\vert\s*)/);
    expect(formulas[2].value).toMatch(/x(?:\||\\vert\s*|\\mid\s*)x>0/);
    expect(formulas[3].value).toBe('x^2');
    expect(collect(table, 'text').some(node => node.value === 'conditional probability')).toBe(true);
  });

  it('preserves text-mode pipes, nested font groups, and subsequent math bars in tables', () => {
    const source = String.raw`| Formula | Meaning |
| --- | --- |
| $\text{a| b}$ | literal text |
| $\text{a {b|c} \textbf{d|e}} + P(A|B)$ | mixed modes |
| $\textrm{a|b}\,\texttt{x|y}\,\left|z\right|$ | fonts |
| $\text{escaped \{a|b\}}+\|v\|$ | escaped braces |`;
    const table = collect(parseMarkdown(source), 'table')[0]!;
    for (const row of table.children!) expect(row.children).toHaveLength(2);
    const formulas = collect(table, 'inlineMath');
    const original = [...source.matchAll(/\$([^$]+)\$/g)].map(match => match[1]!);
    expect(formulas).toHaveLength(original.length);
    for (const [index, formula] of formulas.entries()) {
      const render = (tex: string) => katex.renderToString(tex, { throwOnError: true, output: 'mathml' });
      // Compare actual visible character content rather than the equivalent TeX spelling.
      const content = (html: string) => html.replace(/<annotation[\s\S]*?<\/annotation>/g, '').replace(/<[^>]+>/g, '');
      expect(content(render(formula.value!))).toBe(content(render(original[index]!)));
    }
    expect(formulas[1]!.value).toContain(String.raw`P(A\vert B)`);
    expect(mathText(String.raw`$\text{a|b}$ outside a table`)).toBe(String.raw`$\text{a|b}$ outside a table`);
  });

  it('preserves deliberate double bars, code samples and prose outside tables', () => {
    const content = String.raw`| $\left|x\right|$ | notation |
| --- | --- |
| $\|v\|$ | vector norm |
| $\left\{x\middle|x>0\right\}$ | set builder |
| ` + '`$a\\|b$`' + String.raw` | code example |

$P(A|B)$ outside the table`;
    const normalized = mathText(content);
    expect(normalized).toContain(String.raw`$\|v\|$`);
    expect(normalized).toContain('`$a\\|b$`');
    expect(normalized).toContain('$P(A|B)$ outside the table');
    const table = collect(parseMarkdown(content), 'table')[0]!;
    for (const row of table.children!) expect(row.children).toHaveLength(2);
    for (const formula of collect(table, 'inlineMath')) {
      expect(() => katex.renderToString(formula.value!, { throwOnError: true })).not.toThrow();
    }
  });
  it('preserves formulas in quoted tables without changing adjacent prose or quoted code', () => {
    const table = String.raw`| Formula | Meaning |
| --- | --- |
| $P(A|B)$ | conditional probability |
| $\left|x\right|$ | absolute value |`;
    for (const prefix of ['> ', '> > ']) {
      const quoted = table.split('\n').map(line => prefix + line).join('\n');
      const code = prefix + '```md\n' + quoted + '\n' + prefix + '```';
      const source = quoted + '\n\n' + code + '\n\n$P(A|B)$ outside the table';
      const normalized = mathText(source);
      expect(normalized).toContain(code);
      expect(normalized).toContain('$P(A|B)$ outside the table');
      const parsed = collect(parseMarkdown(source), 'table')[0]!;
      expect(parsed.children).toHaveLength(3);
      for (const row of parsed.children!) expect(row.children).toHaveLength(2);
      const formulas = collect(parsed, 'inlineMath');
      expect(formulas).toHaveLength(2);
      for (const formula of formulas) {
        expect(() => katex.renderToString(formula.value!, { throwOnError: true })).not.toThrow();
      }
    }
  });

  it('keeps deeply nested list tables intact without treating indented code as a table', () => {
    const rows = [
      '| Formula | Meaning |',
      '| --- | --- |',
      String.raw`| $P(A|B)$ | conditional probability |`,
      String.raw`| $\left|x\right|$ | absolute value |`,
      '| `$x\\tag{7}$` | literal code |',
    ];
    for (const [intro, prefix] of [
      ['1. Topic\n   - Details\n\n', '     '],
      ['123. Topic\n\n', '     '],
      ['> 1. Topic\n>    - Details\n>\n', '>      '],
    ]) {
      const source = intro + rows.map(row => prefix + row).join('\n');
      const table = collect(parseMarkdown(source), 'table')[0]!;
      expect(table.children).toHaveLength(4);
      for (const row of table.children!) expect(row.children).toHaveLength(2);
      const formulas = collect(table, 'inlineMath');
      expect(formulas).toHaveLength(2);
      for (const formula of formulas) {
        expect(() => katex.renderToString(formula.value!, { throwOnError: true })).not.toThrow();
      }
      expect(collect(table, 'inlineCode')[0]!.value).toBe(String.raw`$x\tag{7}$`);
    }
    const headerMath = '123. Topic\n\n' +
      [String.raw`| $P(A|B)$ | Meaning |`, ...rows.slice(1, 3)].map(row => '     ' + row).join('\n');
    const headerTable = collect(parseMarkdown(headerMath), 'table')[0]!;
    expect(headerTable.children).toHaveLength(2);
    expect(collect(headerTable, 'inlineMath')).toHaveLength(2);
    // The exact same table-like text in an indented code block is not prose.
    const literal = rows.slice(0, 4).map(row => '    ' + row).join('\n');
    expect(mathText(literal)).toBe(literal);
    expect(collect(parseMarkdown(literal), 'code')).toHaveLength(1);
    const nestedCode = '1. Topic\n   - Code\n\n' +
      rows.slice(0, 4).map(row => '         ' + row).join('\n');
    expect(mathText(nestedCode)).toBe(nestedCode);
    expect(collect(parseMarkdown(nestedCode), 'code')).toHaveLength(1);
  });

});
