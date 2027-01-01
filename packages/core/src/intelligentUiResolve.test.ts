import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { displayIntelligentUiValue, resolveIntelligentUiValue } from './intelligentUi.js';
import { bindingKey, bindFunctionExpression } from './visualizationNormalize.js';

const context = { state: { a: 2, x0: 1.5 } };

describe('whole-string state placeholders', () => {
  it('resolves exact {key} and {state:key} strings against state', () => {
    /* The contract shorthands the object reference as {state:key}, so the
       model writes the string form in metric/badge values. Before this
       resolution the literal braces reached the reader. */
    assert.equal(resolveIntelligentUiValue('{a}', context), 2);
    assert.equal(resolveIntelligentUiValue('{state:a}', context), 2);
    assert.equal(resolveIntelligentUiValue('{x0}', context), 1.5);
  });

  it('keeps literal braces for unknown keys, prose and LaTeX', () => {
    assert.equal(resolveIntelligentUiValue('{unknown}', context), '{unknown}');
    assert.equal(resolveIntelligentUiValue('{state:unknown}', context), '{state:unknown}');
    /* Partial strings are prose, not references — x^{2} and \\frac{a}{b}
       must survive untouched. */
    assert.equal(resolveIntelligentUiValue('值: {a}', context), '值: {a}');
    assert.equal(resolveIntelligentUiValue('x^{2}', context), 'x^{2}');
    assert.equal(resolveIntelligentUiValue('\\frac{a}{b}', context), '\\frac{a}{b}');
  });

  it('still resolves the object reference form as before', () => {
    assert.equal(resolveIntelligentUiValue({ state: 'a' }, context), 2);
    assert.equal(resolveIntelligentUiValue('plain text', context), 'plain text');
    assert.equal(resolveIntelligentUiValue(42, context), 42);
  });
});

describe('bindingKey prefix handling', () => {
  it('strips the state: prefix only when the bare key exists', () => {
    assert.equal(bindingKey({ a: 1 }, 'state:a'), 'a');
    assert.equal(bindingKey({ a: 1 }, 'a'), 'a');
    /* A literal state:a key wins over the stripped form. */
    assert.equal(bindingKey({ 'state:a': 1, a: 2 }, 'state:a'), 'state:a');
    /* No exact state: key means the prefix always strips — the downstream
       lookup then decides, and a missing bare key keeps its braces there. */
    assert.equal(bindingKey({}, 'state:missing'), 'missing');
  });

  it('binds both placeholder forms in function expressions', () => {
    assert.equal(bindFunctionExpression('sin(x*{a})', { a: 2 }), 'sin(x*(2))');
    assert.equal(bindFunctionExpression('sin(x*{state:a})', { a: 2 }), 'sin(x*(2))');
  });
});

describe('numeric expressions preserve unavailable measurements', () => {
  const calc = (op: string, ...args: unknown[]) => ({ op, args });
  const read = (value: unknown, state = {}) => resolveIntelligentUiValue(value, { state });
  it('propagates a domain error through nested arithmetic and recovers when the variable changes', () => {
    const quotient = calc('div', 12, { state: 'q' });
    const expression = calc('add', quotient, 3);
    assert.equal(read(expression, { q: 0 }), undefined);
    assert.equal(read(expression, { q: 1 }), 15);
    assert.equal(read(expression, { q: 2 }), 9);
    assert.equal(read(expression, { q: 0 }), undefined);
    for (const op of ['add', 'sub', 'mul', 'div', 'min', 'max', 'pow']) {
      assert.equal(read(calc(op, quotient, 3), { q: 0 }), undefined, op);
    }
  });

  it('distinguishes real zero from absent, nonnumeric or nonfinite operands', () => {
    for (const value of [null, undefined, '', ' ', false, true, [], {}, NaN, Infinity]) {
      assert.equal(read(calc('add', value, 3)), undefined);
      assert.equal(read(calc('mul', value, 3)), undefined);
    }
    assert.equal(read(calc('mul', 0, 3)), 0);
    assert.equal(read(calc('add', '2.5', 3)), 5.5);
    assert.equal(read(calc('max', 0, -3)), 0);
    assert.equal(read(calc('sqrt', -1)), undefined);
    assert.equal(read(calc('pow', -2, 0.5)), undefined);
    assert.equal(read(calc('mul', 1e308, 1e308)), undefined);
    assert.equal(read(calc('round', 12.5)), 13);
    assert.equal(read(calc('if', true, 5, calc('div', 1, 0))), 5);
    assert.equal(read(calc('concat', 'value: ', null, 0)), 'value: 0');
  });

  it('keeps constructive peaks, true zeros and undefined quotients distinct', () => {
    // Three equal sources: I/Imax = ((1 + 2 cos(delta)) / 3)^2.
    // Supply the analytically known cosine values without enlarging the
    // compact renderer's expression grammar.
    const intensity = calc('pow', calc('div', calc('add', 1, calc('mul', 2, { state: 'c' })), 3), 2);
    assert.equal(read(intensity, { c: 1 }), 1);
    assert.equal(read(intensity, { c: -0.5 }), 0);
    assert.equal(read(intensity, { c: -1 }), 1 / 9);
    assert.equal(read(calc('pow', calc('div', 0, 0), 2)), undefined);
  });
});

describe('display values retain scientific magnitudes', () => {
  it('keeps compact readouts without replacing tiny measurements with zero', () => {
    assert.equal(displayIntelligentUiValue(1.23456), '1.23');
    assert.equal(displayIntelligentUiValue(6.62607015e-34), '6.62607015e-34');
    assert.equal(displayIntelligentUiValue(-1.602176634e-19), '-1.602176634e-19');
    assert.equal(displayIntelligentUiValue(0), '0');
    assert.equal(displayIntelligentUiValue(Infinity), '');
    assert.equal(displayIntelligentUiValue(NaN), '');
  });

  it('uses the full represented value in data tables and preserves authored text', () => {
    for (const value of [6.62607015e-34, 1.602176634e-19, 1.234567890123, -1e20, 1e308, 0]) {
      assert.equal(displayIntelligentUiValue(value, 'exact'), String(value));
    }
    assert.equal(displayIntelligentUiValue('1.2300', 'exact'), '1.2300');
    assert.equal(displayIntelligentUiValue('工况 A', 'exact'), '工况 A');
    assert.equal(displayIntelligentUiValue(null, 'exact'), '');
    assert.equal(displayIntelligentUiValue(Infinity, 'exact'), '');
  });
});
