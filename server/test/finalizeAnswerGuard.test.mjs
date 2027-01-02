/**
 * CHAT_NO_ANSWER must mean "the user got nothing", not "no prose but a tool ran".
 *
 * The models can spend a whole turn on discovery calls (search_connectors,
 * get_ui_contract) and end with zero prose; the old guard counted any successful
 * tool as an answer, so those turns closed as completed with an empty bubble and
 * no Retry affordance. A rendered artifact is the one non-prose answer.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { hasVisibleAnswer } from '../src/routes/chat/pipeline/turnState.js';

const surface = (phase, nodes = [{ id: 'text', type: 'text', text: 'Result' }]) => ({ id: 's1', nodes, phase });

test('prose is an answer', () => {
  assert.equal(
    hasVisibleAnswer({ fullText: 'Here is the answer.', turnRuntime: null, executedToolCalls: [] }),
    true,
  );
});

test('whitespace alone is not an answer', () => {
  assert.equal(
    hasVisibleAnswer({ fullText: '  \n\t ', turnRuntime: null, executedToolCalls: [] }),
    false,
  );
});

test('discovery and search calls are steps, not answers', () => {
  const calls = [
    { name: 'search_connectors' },
    { name: 'get_connector_spec' },
    { name: 'get_ui_contract' },
    { name: 'web_search' },
    { name: 'web_fetch' },
  ];
  assert.equal(
    hasVisibleAnswer({ fullText: '', turnRuntime: null, executedToolCalls: calls }),
    false,
  );
});

test('a committed inline surface answers the turn', () => {
  assert.equal(
    hasVisibleAnswer({
      fullText: '',
      turnRuntime: { uiSurfaces: [surface('committed')] },
      executedToolCalls: [],
    }),
    true,
  );
  assert.equal(
    hasVisibleAnswer({
      fullText: '',
      turnRuntime: { uiSurfaces: [surface('draft')] },
      executedToolCalls: [],
    }),
    false,
    'an uncommitted surface never reached the transcript',
  );
});

test('only a successful artifact tool answers without prose', () => {
  assert.equal(
    hasVisibleAnswer({
      fullText: '',
      turnRuntime: null,
      executedToolCalls: [{ name: 'render_intelligent_ui' }],
    }),
    true,
  );
  assert.equal(
    hasVisibleAnswer({
      fullText: '',
      turnRuntime: null,
      executedToolCalls: [{ name: 'render_intelligent_ui', isError: true }],
    }),
    false,
  );
});


test('a successful native render or patch cannot hide a blank committed surface', () => {
  for (const nodes of [
    [],
    [{ id: 'panel', type: 'panel' }],
    [{ id: 'stack', type: 'stack' }, { id: 'line', type: 'divider', parent: 'stack' }],
    [{ id: 'panel', type: 'panel', when: false }, { id: 'text', type: 'text', text: 'Hidden', parent: 'panel' }],
  ]) {
    for (const name of ['render_intelligent_ui', 'patch_intelligent_ui']) {
      assert.equal(hasVisibleAnswer({
        fullText: '',
        turnRuntime: { uiSurfaces: [surface('committed', nodes)] },
        executedToolCalls: [{ name, status: 'completed' }],
      }), false);
    }
  }
  assert.equal(hasVisibleAnswer({
    fullText: '',
    turnRuntime: { uiSurfaces: [] },
    executedToolCalls: [{ name: 'render_intelligent_ui', status: 'completed' }],
  }), false);
  assert.equal(hasVisibleAnswer({
    fullText: '',
    turnRuntime: { uiSurfaces: [surface('aborted')] },
    executedToolCalls: [{ name: 'render_intelligent_ui', status: 'completed' }],
  }), false);
});

test('a meaningful committed surface still counts without prose', () => {
  for (const nodes of [
    [{ id: 'panel', type: 'panel', title: 'Result' }],
    [{ id: 'grid', type: 'grid' }, { id: 'text', type: 'text', text: 'Result', parent: 'grid' }],
    [{ id: 'card', type: 'learning', kind: 'flashcard', front: 'Question', back: 'Answer' }],
  ]) {
    assert.equal(hasVisibleAnswer({
      fullText: '', turnRuntime: { uiSurfaces: [surface('committed', nodes)] }, executedToolCalls: [],
    }), true);
  }
});

test('committed and rejected canonical inline source is excluded while preserving evidence offsets', () => {
  const fence = '```sui\r\n<panel/>\r\n```\r\n';
  const prefix = 'Checking.\n';
  const empty = { ...surface('committed', [{ id: 'panel', type: 'panel' }]), origin: 'inline', textOffset: prefix.length };
  const check = (fullText, current = empty, offset = prefix.length) => hasVisibleAnswer({
    fullText,
    turnRuntime: { uiSurfaces: [current] },
    executedToolCalls: [{ name: 'web_search', textOffset: offset }],
  });
  assert.equal(check(prefix + fence), false);
  assert.equal(check(prefix + fence, empty, prefix.length + 10), false);
  assert.equal(check(prefix + fence + 'Real answer.'), true);
  assert.equal(check(prefix + fence, { ...empty, phase: 'aborted' }), false);
  const jsonl = '```sui\n{"id":"t","type":"text","text":"Result"}\n```\n';
  assert.equal(check(prefix + jsonl, { ...empty, phase: 'aborted' }), true, 'legacy JSONL still has a renderer');
  assert.equal(check(prefix + fence, { ...empty, origin: 'tool' }), true);
  assert.equal(check(prefix + fence, { ...empty, nodes: [{ id: 'panel', type: 'panel', title: 'RLC' }] }), true);
  const example = prefix + '````markdown\n' + fence + '````\n';
  assert.equal(check(example), true, 'an unrelated code example has no matching committed offset');
});
