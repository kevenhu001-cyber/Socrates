import assert from 'node:assert/strict';
import { test } from 'node:test';
import { providerTallySnapshot } from '../src/lib/telemetry.js';
import { callChatCompletion } from '../src/services/core/llm/complete.js';
import { streamChatCompletion } from '../src/services/core/llm/stream.js';

const opts = { apiBase: 'https://example.invalid/v1', apiKey: 'test', model: 'test', messages: [] };
const message = (content, finish_reason = 'stop') =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason }] }));

test('provider attempts do not inflate call outcomes, even with mixed recovery', async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const responses = [
    new Response('unknown field stream_options', { status: 400 }),
    new Response('busy', { status: 503, headers: { 'Retry-After': '0' } }),
    new Response(
      'data: {"choices":[{"delta":{"tool_calls":[{"id":"v","function":{"name":"render_intelligent_ui","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n',
    ),
    message('  '),
    message('hidden', 'content_filter'),
    new Response('insufficient_quota', { status: 429 }),
    new Response('invalid JSON'),
  ];
  globalThis.fetch = async () => {
    assert.ok(responses.length);
    return responses.shift();
  };
  await streamChatCompletion(
    opts,
    () => {},
    () => {},
    assert.fail,
  );
  await callChatCompletion(opts);
  await callChatCompletion(opts);
  await assert.rejects(callChatCompletion(opts), { status: 429 });
  await assert.rejects(callChatCompletion(opts), SyntaxError);
  await assert.rejects(callChatCompletion({ ...opts, signal: AbortSignal.abort() }), {
    name: 'AbortError',
  });
  assert.equal(responses.length, 0);
  assert.deepEqual(providerTallySnapshot(), {
    attempts: {
      'stream|initial': 1,
      'stream|compatibility': 1,
      'stream|retry': 1,
      'buffered|initial': 4,
    },
    calls: {
      'stream|output|mixed': 1,
      'buffered|empty|initial': 1,
      'buffered|filtered|initial': 1,
      'buffered|quota|initial': 1,
      'buffered|response|initial': 1,
      'buffered|cancelled|initial': 1,
    },
  });
});
