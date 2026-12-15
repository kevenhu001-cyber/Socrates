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
