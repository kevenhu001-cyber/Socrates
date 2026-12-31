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

import { OPEN_CONNECTOR_CHAT_TOOLS } from '../src/services/integrations/openConnectorChatToolCatalog.js';
import { hasVisibleAnswer, backgroundActionReceipt } from '../src/routes/chat/pipeline/turnState.js';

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

test('tool evidence and durable actions cannot make earlier progress prose count as a synthesis', () => {
  const progress = 'Looking up your request.';
  for (const name of ['gitee_list_repos', 'oomol_gmail_search_threads', OPEN_CONNECTOR_CHAT_TOOLS[0].tool, 'create_document', 'schedule_task', 'start_deep_research']) {
    const executedToolCalls = [{ name, status: 'completed', textOffset: progress.length }];
    assert.equal(hasVisibleAnswer({ fullText: progress, turnRuntime: null, executedToolCalls }), false);
    assert.equal(hasVisibleAnswer({ fullText: progress + ' Found a match.', turnRuntime: null, executedToolCalls }), true);
    assert.equal(hasVisibleAnswer({ fullText: progress, turnRuntime: { uiSurfaces: [surface('committed')] }, executedToolCalls }), true);
  }
  assert.equal(hasVisibleAnswer({
    fullText: 'The answer is 4.',
    turnRuntime: null,
    executedToolCalls: [{ name: 'cite_sources', status: 'completed', textOffset: 16 }],
  }), true);
});

test('photo-only replies count only when they carry an actual renderable result', () => {
  const progress = 'I will find the photos.';
  const reply = (name, result, isError = false) => hasVisibleAnswer({
    fullText: progress, turnRuntime: null,
    executedToolCalls: [{ name, status: isError ? 'failed' : 'completed', isError, textOffset: progress.length, ...result }],
  });
  const gallery = [{ url: '/api/v2/intelligent-ui/image?url=fixture', title: 'Photo' }];
  const generated = [{ id: 'fixture-image', name: 'photo.png', mimeType: 'image/png' }];
  assert.equal(reply('image_search', { results: gallery }), true);
  assert.equal(reply('image_search', { results: [] }), false);
  assert.equal(reply('image_search', { results: [{ url: 'https://example.org/unproxied', title: 'Photo' }] }), false);
  assert.equal(reply('image_search', { results: gallery }, true), false);
  assert.equal(reply('generate_image', { artifacts: generated }), true);
  assert.equal(reply('generate_image', { artifacts: [] }), false);
  assert.equal(reply('generate_image', { artifacts: [{ ...generated[0], id: '../bad' }] }), false);
  assert.equal(reply('generate_image', { artifacts: generated }, true), false);
  assert.equal(reply('code_interpreter', { artifacts: generated }), false);
});


test('a silent turn can acknowledge only one confirmed durable background action', () => {
  const id = '92ce2b16-e5ef-4bac-8821-3920ad741df5';
  const schedule = {
    name: 'schedule_task', status: 'completed',
    output: JSON.stringify({ id, status: 'active', frequency: 'daily', nextRunAt: '2027-01-02T08:00:00+08:00' }),
  };
  const research = {
    name: 'start_deep_research', status: 'completed',
    output: JSON.stringify({ id, status: 'queued' }),
  };
  assert.equal(backgroundActionReceipt([schedule], 'zh'), '定时任务已保存。频率：每天；下次运行：2027-01-02 00:00 UTC。');
  assert.equal(backgroundActionReceipt([research], 'en'), 'Research request submitted. The report is not ready yet.');
  for (const calls of [
    [schedule, research], [schedule, { name: 'web_search', status: 'completed' }],
    [{ ...schedule, status: 'failed' }], [{ ...schedule, isError: true }],
    [{ ...schedule, output: '{}' }], [{ ...research, output: 'untrusted model text' }],
    [{ ...research, output: JSON.stringify({ id, status: 'failed' }) }],
  ]) assert.equal(backgroundActionReceipt(calls, 'en'), null);
});
