import { describe, expect, it } from 'vitest';
import { mathText, repairMathEnvironments } from './mathText';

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
    expect(mathText(partial, true)).toBe('解：\n⋯');
    for (const streaming of [true, false]) {
      expect(mathText(partial + '\n\\]', streaming)).toBe('解：\n$$\n' + body + '\n$$');
    }
  });

  it('keeps text and prices after an attached display closer out of the equation', () => {
    const source = '$$x = 2\n+ 3$$。Costs $5 and $10. Then \\(y\\).';
    expect(mathText(source)).toBe('$$\nx = 2\n+ 3\n$$\n。Costs \\$5 and \\$10. Then $y$.');
  });

  it('preserves a completed list display while the next answer chunk is pending', () => {
    const source = '1. \\[\nx=1\n\\]\n\n[/inline]y[/inline]';
    expect(mathText(source, true)).toBe('1. $$\n   x=1\n   $$\n\n$y$');
  });

  it('keeps fenced examples byte-for-byte intact', () => {
    const source = '```tex\n$\\begin{align} a &= b \\end{align}\\label{x}$\n```';
    expect(repairMathEnvironments(source)).toBe(source);
    expect(mathText(source)).toBe(source);
  });

  it('does not typeset a half-streamed formula', () => {
    expect(mathText('答案是 $x +', true)).not.toContain('$');
    expect(mathText('答案是 $x +', true)).toContain('⋯');
  });
});
