import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveIntelligentUiValue } from './intelligentUi.js';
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
