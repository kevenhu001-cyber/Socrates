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

import { hasVisibleAnswer } from '../src/routes/chat/pipeline/finalizeTurn.js';

const surface = (phase) => ({ id: 's1', nodes: [], phase });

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
