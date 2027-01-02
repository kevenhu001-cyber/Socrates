// @ts-check
/**
 * Unit tests for src/services/core/llm/{stream,toolArgs}.ts — the SSE chat-completion
 * proxy. This module is a security boundary (user-supplied API
 * keys, model output, tool-call dispatch) and the streaming
 * pipeline has multiple subtle branches: caller aborts, tool_call
 * delta throttling, and finish_reason dispatch.
 *
 * We stub globalThis.fetch with an in-memory SSE stream so the
 * tests don't require network. Node 20+ provides Response /
 * ReadableStream globally, which makes this a few dozen lines.
 *
 * Run with: npm test
 */
import { test, describe, mock, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { runChatStreamPipeline } from '../src/routes/chat/pipeline/runChatStreamPipeline.js';
import { shutdownPubsub } from '../src/lib/pubsub.js';

import { streamChatCompletion } from '../src/services/core/llm/stream.js';
import { callChatCompletion } from '../src/services/core/llm/complete.js';
import { getLlmDispatcher } from '../src/services/core/llm/dispatcher.js';
import { isToolFinishReason } from '../src/services/core/llm/protocol.js';
import {
  appendToolArgumentDelta,
  createToolArgumentStream,
  mergeToolArgumentDelta,
  mergeToolNameDelta,
} from '../src/services/core/llm/toolArgs.js';

const ORIG_FETCH = globalThis.fetch;

/* ── SSE fixture helpers ──────────────────────────────────────── */

function sseChunk(json) {
  return `data: ${JSON.stringify(json)}\n\n`;
}

function sseDone() {
  return 'data: [DONE]\n\n';
}

/**
 * Build a Response whose body is an SSE stream of the supplied events.
 * Pass an array of (string|object) — strings are emitted verbatim
 * (use this to inject malformed frames), objects are JSON-encoded
 * with the `data: ` prefix.
 */
function makeSseResponse(events) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const ev of events) {
        if (typeof ev === 'string') {
          controller.enqueue(encoder.encode(ev));
        } else {
          controller.enqueue(encoder.encode(sseChunk(ev)));
        }
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function makeJsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeEmptyResponse(status = 200) {
  return new Response(null, { status });
}

afterEach(() => {
  globalThis.fetch = ORIG_FETCH;
});

after(async () => {
  await shutdownPubsub();
});

/* ── Shared opts ──────────────────────────────────────────────── */

const BASE_OPTS = Object.freeze({
  apiBase: 'https://llm.example.com/v1',
  apiKey: 'sk-test',
  model: 'gpt-test',
  messages: [{ role: 'user', content: 'hi' }],
});

test('completion and streaming share the configured proxy only for OpenRouter chat', async (t) => {
  const previous = process.env.OPENROUTER_PROXY;
  process.env.OPENROUTER_PROXY = 'http://127.0.0.1:7890';
  const apiBase = 'https://openrouter.ai/api/v1';
  const proxy = getLlmDispatcher(apiBase + '/chat/completions');
  const standard = getLlmDispatcher();
  t.after(async () => {
    if (previous === undefined) delete process.env.OPENROUTER_PROXY;
    else process.env.OPENROUTER_PROXY = previous;
    await proxy.close();
  });
  assert.notEqual(proxy, standard);
  assert.equal(getLlmDispatcher('https://openrouter.ai/api/v1/embeddings'), standard);
  assert.equal(getLlmDispatcher('https://openrouter.ai.example/v1/chat/completions'), standard);

  const fetchMock = mock.fn(async (_url, init) =>
    JSON.parse(init.body).stream
      ? makeSseResponse([{ choices: [{ delta: { content: 'ok' } }] }, sseDone()])
      : makeJsonResponse({ choices: [{ message: { content: 'ok' } }] }),
  );
  globalThis.fetch = fetchMock;
  const opts = { ...BASE_OPTS, apiBase };
  await callChatCompletion(opts);
  await streamChatCompletion(
    opts,
    () => {},
    () => {},
    (error) => {
      throw error;
    },
  );
  assert.deepEqual(
    fetchMock.mock.calls.map((call) => call.arguments[1].dispatcher),
    [proxy, proxy],
  );
});

test('both chat transports accept base URLs and complete endpoint URLs', async () => {
  const endpoint = 'https://llm.example.com/compat/v1/chat/completions?api-version=2026-01';
  for (const apiBase of [
    'https://llm.example.com/compat/v1/?api-version=2026-01',
    'https://llm.example.com/compat/v1/chat/completions/?api-version=2026-01',
  ]) {
    const fetchMock = mock.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      return body.stream
        ? makeSseResponse([{ choices: [{ delta: { content: 'ok' } }] }, sseDone()])
        : makeJsonResponse({ choices: [{ message: { content: 'ok' } }] });
    });
    globalThis.fetch = fetchMock;
    const opts = { ...BASE_OPTS, apiBase };
    assert.equal((await callChatCompletion(opts)).content, 'ok');
    let text = '';
    await streamChatCompletion(
      opts,
      (chunk) => {
        text += chunk;
      },
      () => {},
      (error) => {
        throw error;
      },
    );
    assert.equal(text, 'ok');
    assert.deepEqual(
      fetchMock.mock.calls.map((call) => call.arguments[0]),
      [endpoint, endpoint],
    );
  }
});

test('both chat transports report a rejected model group without replaying the request', async () => {
  const fetchMock = mock.fn(async () =>
    makeJsonResponse(
      { error: { message: 'matched user group has no available model instance' } },
      400,
    ),
  );
  globalThis.fetch = fetchMock;
  const expectedError = {
    status: 400,
    code: 'LLM_UPSTREAM_ERROR',
    reason: 'model_unavailable',
    retryable: false,
  };
  await assert.rejects(() => callChatCompletion(BASE_OPTS), expectedError);
  await assert.rejects(
    () =>
      new Promise((resolve, reject) =>
        streamChatCompletion(BASE_OPTS, () => {}, resolve, reject).catch(reject),
      ),
    expectedError,
  );
  assert.equal(fetchMock.mock.callCount(), 2);
});

/* ── streamChatCompletion ─────────────────────────────────────── */

describe('streamChatCompletion: happy path', () => {
  test('emits text deltas via onChunk and calls onDone with finishReason', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        { choices: [{ delta: { content: 'Hello' } }] },
        { choices: [{ delta: { content: ' world' } }] },
        { choices: [{ delta: {}, finish_reason: 'stop' }] },
        sseDone(),
      ]),
    );

    const chunks = [];
    let donePayload = null;
    let error = null;
    await streamChatCompletion(
      { ...BASE_OPTS },
      (c) => chunks.push(c),
      (d) => {
        donePayload = d;
      },
      (e) => {
        error = e;
      },
    );

    assert.equal(error, null, 'no error expected');
    assert.deepEqual(chunks, ['Hello', ' world']);
    /* onDone widened to { finishReason, usage } when provider token
       accounting landed. `usage` is null here because this fixture sends no
       stream_options.include_usage frame — see test/usageAccounting.test.js
       for the frames that populate it. */
    assert.deepEqual(donePayload, { finishReason: 'stop', usage: null });

    const call = globalThis.fetch.mock.calls[0];
    assert.equal(call.arguments[0], `${BASE_OPTS.apiBase}/chat/completions`);
    const sentBody = JSON.parse(call.arguments[1].body);
    assert.equal(sentBody.stream, true);
    assert.equal(sentBody.model, BASE_OPTS.model);
  });

  test('uses a provider-compatible max_tokens default when not provided', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        { choices: [{ delta: { content: 'x' }, finish_reason: 'stop' }] },
        sseDone(),
      ]),
    );
    await streamChatCompletion(
      { ...BASE_OPTS },
      () => {},
      () => {},
      () => {},
    );
    const sentBody = JSON.parse(globalThis.fetch.mock.calls[0].arguments[1].body);
    assert.equal(sentBody.max_tokens, 8192);
  });

  test('uses caller-provided maxTokens instead of default', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        { choices: [{ delta: { content: 'x' }, finish_reason: 'stop' }] },
        sseDone(),
      ]),
    );
    await streamChatCompletion(
      { ...BASE_OPTS, maxTokens: 512 },
      () => {},
      () => {},
      () => {},
    );
    const sentBody = JSON.parse(globalThis.fetch.mock.calls[0].arguments[1].body);
    assert.equal(sentBody.max_tokens, 512);
  });

  test('forwards reasoning_effort and extra_body when provided', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        { choices: [{ delta: { content: 'x' }, finish_reason: 'stop' }] },
        sseDone(),
      ]),
    );
    await streamChatCompletion(
      {
        ...BASE_OPTS,
        model: 'deepseek-chat',
        reasoning_effort: 'high',
        extra_body: { thinking: { type: 'enabled' } },
      },
      () => {},
      () => {},
      () => {},
    );
    const sentBody = JSON.parse(globalThis.fetch.mock.calls[0].arguments[1].body);
    assert.equal(sentBody.reasoning_effort, 'high');
    assert.deepEqual(sentBody.thinking, { type: 'enabled' });
  });

  test('an undeclared model is never sent a reasoning effort it may reject', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        { choices: [{ delta: { content: 'x' }, finish_reason: 'stop' }] },
        sseDone(),
      ]),
    );
    await streamChatCompletion(
      { ...BASE_OPTS, reasoning_effort: 'high' },
      () => {},
      () => {},
      () => {},
    );
    const sentBody = JSON.parse(globalThis.fetch.mock.calls[0].arguments[1].body);
    /* The capability registry does not know this model, so it does not
       assume the model accepts the OpenAI reasoning extensions. Sending the
       field would cost a rejected round trip on every request. */
    assert.equal(sentBody.reasoning_effort, undefined);
  });

  test('fast response speed requests priority service tier', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        { choices: [{ delta: { content: 'fast' }, finish_reason: 'stop' }] },
        sseDone(),
      ]),
    );
    await streamChatCompletion(
      { ...BASE_OPTS, response_speed: 'fast' },
      () => {},
      () => {},
      () => {},
    );
    const sentBody = JSON.parse(globalThis.fetch.mock.calls[0].arguments[1].body);
    assert.equal(sentBody.service_tier, 'priority');
  });

  test('priority rejection falls back without dropping tools or reasoning fields', async () => {
    globalThis.fetch = mock.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.service_tier) return makeJsonResponse({ error: 'service_tier unsupported' }, 400);
      return makeSseResponse([
        { choices: [{ delta: { content: 'standard' }, finish_reason: 'stop' }] },
        sseDone(),
      ]);
    });
    const fallbacks = [];
    await streamChatCompletion(
      {
        ...BASE_OPTS,
        model: 'deepseek-chat',
        response_speed: 'fast',
        reasoning_effort: 'high',
        extra_body: { reasoning_split: true },
        tools: [{ type: 'function', function: { name: 'web_search' } }],
        onPreferenceFallback: (detail) => fallbacks.push(detail),
      },
      () => {},
      () => {},
      () => {},
    );
    assert.equal(globalThis.fetch.mock.calls.length, 2);
    const fallbackBody = JSON.parse(globalThis.fetch.mock.calls[1].arguments[1].body);
    assert.equal(fallbackBody.service_tier, undefined);
    assert.equal(fallbackBody.reasoning_effort, 'high');
    assert.equal(fallbackBody.reasoning_split, true);
    assert.equal(fallbackBody.tools[0].function.name, 'web_search');
    assert.deepEqual(fallbacks, [
      { preference: 'response_speed', requested: 'fast', applied: 'standard' },
    ]);
  });

  test('falls back once without tools when a provider rejects native tools with 400', async () => {
    globalThis.fetch = mock.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.tools) return makeJsonResponse({ error: 'tools unsupported' }, 400);
      return makeSseResponse([
        { choices: [{ delta: { content: 'fallback' }, finish_reason: 'stop' }] },
        sseDone(),
      ]);
    });
    const chunks = [];
    let error = null;
    await streamChatCompletion(
      { ...BASE_OPTS, tools: [{ type: 'function', function: { name: 'web_search' } }] },
      (c) => chunks.push(c),
      () => {},
      (e) => {
        error = e;
      },
    );
    assert.equal(error, null);
    assert.deepEqual(chunks, ['fallback']);
    assert.equal(globalThis.fetch.mock.calls.length, 2);
    const fallbackBody = JSON.parse(globalThis.fetch.mock.calls[1].arguments[1].body);
    assert.equal(fallbackBody.tools, undefined);
    assert.equal(fallbackBody.tool_choice, undefined);
  });

  test('normalizes null assistant tool content for compatibility gateways', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        { choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] },
        sseDone(),
      ]),
    );
    await streamChatCompletion(
      {
        ...BASE_OPTS,
        messages: [
          {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'c1', type: 'function', function: { name: 'x', arguments: '{}' } }],
          },
          { role: 'tool', content: '{}', tool_call_id: 'c1' },
        ],
      },
      () => {},
      () => {},
      () => {},
    );
    const sentBody = JSON.parse(globalThis.fetch.mock.calls[0].arguments[1].body);
    assert.equal(sentBody.messages[0].content, '');
  });
});

describe('streamChatCompletion: reasoning_content', () => {
  test('accepts public summary aliases and late snapshots without echoing private text', async () => {
    const publicText = 'Compared both cases.';
    const delta = (value) => ({ choices: [{ delta: value }] });
    const message = (value) => ({ choices: [{ message: { role: 'assistant', ...value } }] });
    for (const frames of [
      [delta({ reasoning_summary: 'Compared ' }), delta({ reasoning_summary: publicText })],
      [delta({ reasoning: { summary: [{ type: 'summary_text', text: publicText }] } })],
      [delta({ content: [{ type: 'summary_text', text: publicText }] })],
      [
        { type: 'response.reasoning_summary_text.delta', delta: 'Compared ' },
        { type: 'response.reasoning_summary_text.done', text: publicText },
      ],
      [
        delta({ content: 'Answer' }),
        message({
          content: 'Answer',
          reasoning_details: [{ type: 'reasoning.summary', summary: publicText }],
        }),
      ],
    ]) {
      globalThis.fetch = mock.fn(async () =>
        makeSseResponse([
          delta({
            reasoning_content: 'private',
            reasoning_details: [
              { type: 'reasoning.text', text: 'private', summary: 'private' },
              { type: 'summary_text', thought: true, text: 'private' },
              { type: 'reasoning.encrypted', data: 'private' },
            ],
          }),
          ...frames,
          delta({ content: '!' }),
          sseDone(),
        ]),
      );
      const summaries = [];
      await streamChatCompletion(
        { ...BASE_OPTS },
        () => {},
        () => {},
        (err) => {
          throw err;
        },
        undefined,
        undefined,
        undefined,
        (summary) => summaries.push(summary),
      );
      assert.deepEqual(summaries, [publicText]);
    }
  });

  test('sends buffered public summary before the first answer chunk', async () => {
    const delta = (value) => ({ choices: [{ delta: value }] });
    const detail = (type, value) => delta({ reasoning_details: [{ type, ...value }] });
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        delta({ reasoning_content: 'private trace' }),
        detail('reasoning.text', { text: 'another trace', summary: 'not a public type' }),
        detail('reasoning.encrypted', { data: 'opaque payload' }),
        detail('reasoning.summary', { summary: 'Compared ' }),
        detail('reasoning.summary', { summary: 'the sources.' }),
        delta({ content: 'The final answer.' }),
        sseDone(),
      ]),
    );
    const events = [];
    await streamChatCompletion(
      { ...BASE_OPTS },
      (text) => events.push(['answer', text]),
      () => events.push(['done']),
      (error) => {
        throw error;
      },
      undefined,
      undefined,
      undefined,
      (text) => events.push(['summary', text]),
    );
    assert.deepEqual(events, [
      ['summary', 'Compared the sources.'],
      ['answer', 'The final answer.'],
      ['done'],
    ]);
  });

  test('routes DeepSeek-style reasoning_content to onReasoning', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        { choices: [{ delta: { reasoning_content: 'thinking... ' } }] },
        { choices: [{ delta: { reasoning_content: 'more thinking' } }] },
        { choices: [{ delta: { content: 'final' }, finish_reason: 'stop' }] },
        sseDone(),
      ]),
    );
    const reasoning = [];
    const text = [];
    await streamChatCompletion(
      { ...BASE_OPTS },
      (c) => text.push(c),
      () => {},
      () => {},
      (r) => reasoning.push(r),
    );
    assert.deepEqual(reasoning, ['thinking... ', 'more thinking']);
    assert.deepEqual(text, ['final']);
  });
});

describe('streamChatCompletion: tool_calls', () => {
  /* Two SSE frames whose `function.arguments` strings concatenate
     to '{"location":"SF"}'. The fixture below is built with
     template literals so we don't have to escape inner double quotes
     — easier to read and impossible to mis-balance. */
  const ARG_PART_A = `{"loc`;
  const ARG_PART_B = `ation":"SF"}`;

  test('accumulates indexed tool_call deltas and dispatches onToolUse when finish_reason=tool_calls', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_1',
                    function: { name: 'get_weather', arguments: ARG_PART_A },
                  },
                ],
              },
            },
          ],
        },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    function: { arguments: ARG_PART_B },
                  },
                ],
              },
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
        sseDone(),
      ]),
    );
    const tools = [];
    const deltas = [];
    await streamChatCompletion(
      { ...BASE_OPTS, tools: [{ type: 'function', function: { name: 'get_weather' } }] },
      () => {},
      () => {},
      () => {},
      () => {},
      (tc) => tools.push(tc),
      (tc) => deltas.push(tc),
    );
    assert.equal(tools.length, 1);
    assert.equal(tools[0].id, 'call_1');
    assert.equal(tools[0].function.name, 'get_weather');
    assert.equal(tools[0].function.arguments, `${ARG_PART_A}${ARG_PART_B}`);
    /* onToolCallDelta must have been emitted at least once; the
       final frame carries the full reconstructed string. */
    assert.ok(deltas.length >= 1, 'at least one tool_call_delta frame expected');
    const last = deltas[deltas.length - 1];
    assert.equal(last.arguments, `${ARG_PART_A}${ARG_PART_B}`);
    assert.equal(last.final, true);
  });

  test('dispatches object arguments and split names for compatible providers', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_obj',
                    function: { name: 'web_', arguments: { query: 'latest' } },
                  },
                ],
              },
            },
          ],
        },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    function: { name: 'search', arguments: { query: 'latest' } },
                  },
                ],
              },
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: 'function_call' }] },
        sseDone(),
      ]),
    );
    const tools = [];
    await streamChatCompletion(
      { ...BASE_OPTS, tools: [{ type: 'function', function: { name: 'web_search' } }] },
      () => {},
      () => {},
      () => {},
      () => {},
      (tc) => tools.push(tc),
    );
    assert.equal(tools.length, 1);
    assert.equal(tools[0].function.name, 'web_search');
    assert.equal(tools[0].function.arguments, '{"query":"latest"}');
  });

  test('normalizes legacy delta.function_call streams into one tool call', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        { choices: [{ delta: { function_call: { name: 'web_', arguments: '{"q"' } } }] },
        { choices: [{ delta: { function_call: { name: 'search', arguments: ':"docs"}' } } }] },
        { choices: [{ delta: {}, finish_reason: 'function_call' }] },
        sseDone(),
      ]),
    );
    const tools = [];
    await streamChatCompletion(
      { ...BASE_OPTS, tools: [{ type: 'function', function: { name: 'web_search' } }] },
      () => {},
      () => {},
      () => {},
      () => {},
      (tc) => tools.push(tc),
    );
    assert.equal(tools.length, 1);
    assert.equal(tools[0].function.name, 'web_search');
    assert.equal(tools[0].function.arguments, '{"q":"docs"}');
  });

  test('assigns a stable id to a legacy function_call that omits tool ids', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        {
          choices: [
            {
              delta: {
                function_call: { name: 'render_visualization', arguments: '{"version":1}' },
              },
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: 'function_call' }] },
        sseDone(),
      ]),
    );
    const tools = [];
    const deltas = [];
    await streamChatCompletion(
      { ...BASE_OPTS, tools: [{ type: 'function', function: { name: 'render_visualization' } }] },
      () => {},
      () => {},
      () => {},
      () => {},
      (tc) => tools.push(tc),
      (delta) => deltas.push(delta),
    );

    assert.equal(tools.length, 1);
    assert.ok(tools[0].id, 'tool_use needs a server-generated id when the provider omits one');
    const finalDelta = deltas.at(-1);
    assert.equal(finalDelta.final, true);
    assert.equal(
      finalDelta.id,
      tools[0].id,
      'the final arguments delta must correlate with tool_use',
    );
    assert.equal(finalDelta.arguments, tools[0].function.arguments);
  });

  test('gives each id its own slot when the provider omits `index`', async () => {
    /* Regression: without `index` every entry fell into slot 0, so the
       second call overwrote the first and one of the two vanished. */
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    id: 'call_a',
                    function: { name: 'web_search', arguments: '{"query":"a"}' },
                  },
                ],
              },
            },
          ],
        },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    id: 'call_b',
                    function: { name: 'web_fetch', arguments: '{"url":"https://example.com"}' },
                  },
                ],
              },
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
        sseDone(),
      ]),
    );
    const tools = [];
    await streamChatCompletion(
      { ...BASE_OPTS, tools: [{ type: 'function', function: { name: 'web_search' } }] },
      () => {},
      () => {},
      () => {},
      () => {},
      (tc) => tools.push(tc),
    );
    assert.equal(tools.length, 2);
    assert.deepEqual(
      tools.map((tc) => tc.id),
      ['call_a', 'call_b'],
    );
    assert.equal(tools[0].function.arguments, '{"query":"a"}');
    assert.equal(tools[1].function.arguments, '{"url":"https://example.com"}');
    /* Only the protocol shape is handed out — no accumulator internals. */
    assert.deepEqual(Object.keys(tools[0]).sort(), ['function', 'id', 'type']);
  });

  test('continues an id-only call across deltas that carry neither id nor index', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    id: 'call_a',
                    function: { name: 'web_search', arguments: '{"query":' },
                  },
                ],
              },
            },
          ],
        },
        { choices: [{ delta: { tool_calls: [{ function: { arguments: '"deep' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ function: { arguments: ' work"}' } }] } }] },
        { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
        sseDone(),
      ]),
    );
    const tools = [];
    await streamChatCompletion(
      { ...BASE_OPTS, tools: [{ type: 'function', function: { name: 'web_search' } }] },
      () => {},
      () => {},
      () => {},
      () => {},
      (tc) => tools.push(tc),
    );
    assert.equal(tools.length, 1);
    assert.equal(tools[0].id, 'call_a');
    assert.equal(tools[0].function.arguments, '{"query":"deep work"}');
  });

  test('dispatches onToolUse when finish_reason is "stop" but the call is complete (gateway compatibility)', async () => {
    /* Third-party OpenAI-compatible gateways stream a tool call and then
       close the turn with finish_reason "stop" instead of "tool_calls".
       The call is complete — it carries a name and its arguments — so it
       is dispatched rather than dropped. */
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_x',
                    function: { name: 'noop', arguments: '{}' },
                  },
                ],
              },
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: 'stop' }] },
        sseDone(),
      ]),
    );
    const tools = [];
    await streamChatCompletion(
      { ...BASE_OPTS, tools: [{ type: 'function', function: { name: 'noop' } }] },
      () => {},
      () => {},
      () => {},
      () => {},
      (tc) => tools.push(tc),
    );
    assert.equal(tools.length, 1, 'a complete tool call survives a "stop" finish');
    assert.equal(tools[0].id, 'call_x');
    assert.equal(tools[0].function.name, 'noop');
  });

  test('does NOT dispatch onToolUse when finish_reason is "stop" and the call has no name', async () => {
    /* A "stop" finish with an incomplete (nameless) call is a model that
       closed in prose — the speculative call is dropped. */
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_y',
                    function: { arguments: '{"query":"half' },
                  },
                ],
              },
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: 'stop' }] },
        sseDone(),
      ]),
    );
    const tools = [];
    await streamChatCompletion(
      { ...BASE_OPTS, tools: [{ type: 'function', function: { name: 'noop' } }] },
      () => {},
      () => {},
      () => {},
      () => {},
      (tc) => tools.push(tc),
    );
    assert.equal(tools.length, 0, 'no onToolUse for an incomplete call on a "stop" finish');
  });

  test('dispatches onToolUse when finish_reason is "length" — truncated calls still reach the correction path', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_len',
                    function: { name: 'web_search', arguments: '{"q":"trunc' },
                  },
                ],
              },
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: 'length' }] },
        sseDone(),
      ]),
    );
    const tools = [];
    await streamChatCompletion(
      { ...BASE_OPTS, tools: [{ type: 'function', function: { name: 'web_search' } }] },
      () => {},
      () => {},
      () => {},
      () => {},
      (tc) => tools.push(tc),
    );
    /* Before the fix these calls were silently dropped and the turn
       ended with no answer; now they are emitted so the truncated JSON
       fails parsing downstream and the model gets a correction. */
    assert.equal(tools.length, 1);
    assert.equal(tools[0].id, 'call_len');
  });

  test('dispatches onToolUse when the stream ends without any finish_reason', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_nofin',
                    function: { name: 'web_search', arguments: '{"q":"x"}' },
                  },
                ],
              },
            },
          ],
        },
        sseDone(),
      ]),
    );
    const tools = [];
    await streamChatCompletion(
      { ...BASE_OPTS, tools: [{ type: 'function', function: { name: 'web_search' } }] },
      () => {},
      () => {},
      () => {},
      () => {},
      (tc) => tools.push(tc),
    );
    assert.equal(tools.length, 1);
    assert.equal(tools[0].function.arguments, '{"q":"x"}');
  });

  test('keeps parallel tool_calls separate when the provider omits `index`', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { id: 'call_a', function: { name: 'web_search', arguments: '{"q":"a"}' } },
                  { id: 'call_b', function: { name: 'web_fetch', arguments: '{"url":"u"}' } },
                ],
              },
            },
          ],
        },
        { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
        sseDone(),
      ]),
    );
    const tools = [];
    await streamChatCompletion(
      { ...BASE_OPTS, tools: [{ type: 'function', function: { name: 'web_search' } }] },
      () => {},
      () => {},
      () => {},
      () => {},
      (tc) => tools.push(tc),
    );
    /* Without the array-position fallback both entries used to merge
       into accumulator slot 0 and the second call was lost. */
    assert.equal(tools.length, 2);
    assert.deepEqual(
      tools.map((t) => t.id),
      ['call_a', 'call_b'],
    );
  });
});

describe('streamChatCompletion: long reasoning waits', () => {
  test('does not add a deadline while waiting for reasoning or response bytes', async () => {
    const originalSetTimeout = globalThis.setTimeout;
    const scheduledTimers = [];
    const callerSignal = new AbortController().signal;
    let requestSignal;
    globalThis.setTimeout = (callback, delay, ...args) => {
      scheduledTimers.push(delay);
      return originalSetTimeout(callback, delay, ...args);
    };
    globalThis.fetch = mock.fn(async (_url, init) => {
      requestSignal = init.signal;
      return makeSseResponse([
        { choices: [{ delta: { reasoning_content: 'private reasoning' } }] },
        { choices: [{ delta: { content: 'answer' }, finish_reason: 'stop' }] },
        sseDone(),
      ]);
    });

    try {
      const reasoning = [];
      const chunks = [];
      let error = null;
      await streamChatCompletion(
        { ...BASE_OPTS, signal: callerSignal },
        (chunk) => chunks.push(chunk),
        () => {},
        (err) => {
          error = err;
        },
        (delta) => reasoning.push(delta),
      );
      assert.equal(error, null);
      assert.deepEqual(reasoning, ['private reasoning']);
      assert.deepEqual(chunks, ['answer']);
      assert.strictEqual(
        requestSignal,
        callerSignal,
        'only caller cancellation should reach fetch',
      );
      assert.deepEqual(scheduledTimers, [], 'the LLM stream must not arm an autonomous timeout');
    } finally {
      globalThis.setTimeout = originalSetTimeout;
    }
  });
});

describe('tool-call compatibility helpers', () => {
  test('accepts common OpenAI-compatible tool finish reasons', () => {
    assert.equal(isToolFinishReason('tool_calls'), true);
    assert.equal(isToolFinishReason('tool_call'), true);
    assert.equal(isToolFinishReason('function_call'), true);
    assert.equal(isToolFinishReason('stop'), false);
  });

  test('merges fragmented, repeated, and object tool arguments safely', () => {
    assert.equal(mergeToolArgumentDelta('{"loc', 'ation":"SF"}'), '{"location":"SF"}');
    assert.equal(mergeToolArgumentDelta('{"q":"x"}', '{"q":"x"}'), '{"q":"x"}');
    assert.equal(mergeToolArgumentDelta('{"q":"x"}', '{"q":"x","count":2}'), '{"q":"x","count":2}');
    assert.equal(mergeToolArgumentDelta('', { q: 'x' }), '{"q":"x"}');
  });

  test('never concatenates a fragment onto an already-complete arguments object', () => {
    /* Stray text behind a complete object is no longer dropped at the
       merge boundary — dropping "a suffix we have already seen" also ate
       the legitimate final `}` of every nested object (see the fragment
       test below). The junk is carried through and parseToolArguments
       recovers the real object from it instead. */
    assert.equal(mergeToolArgumentDelta('{"q":"x"}', '"junk'), '{"q":"x"}"junk');
    /* A `{}` placeholder followed by the real snapshot still resolves to
       the latest complete object. */
    assert.equal(mergeToolArgumentDelta('{}', '{"q":"x"}'), '{"q":"x"}');
    /* Two complete objects in sequence: newest snapshot wins. */
    assert.equal(mergeToolArgumentDelta('{"q":"x"}', '{"q":"y"}'), '{"q":"y"}');
    /* An incomplete prev still concatenates fragments normally. */
    assert.equal(mergeToolArgumentDelta('{"q":"x', '"}'), '{"q":"x"}');
  });

  test('keeps a fragment that repeats the accumulated tail', () => {
    const fold = (fragments) =>
      fragments.reduce((acc, part) => mergeToolArgumentDelta(acc, part), '');
    /* Regression: the closing braces of a nested object arrive as separate
       deltas, and the old "prev.endsWith(next)" rule dropped the second one,
       truncating the JSON of every call with a nested payload. */
    assert.equal(fold(['{"a":{"b":1', '}', '}']), '{"a":{"b":1}}');
    assert.equal(
      fold(['{"version":1,"payload":{"series":[{"data":[1,2]}]}', '}']),
      '{"version":1,"payload":{"series":[{"data":[1,2]}]}}',
    );
    /* Same rule corrupted repeated characters inside a string value. */
    assert.equal(fold(['{"q":"aa', 'a', '"}']), '{"q":"aaa"}');
  });

  test('drops a `{}` placeholder instead of locking the accumulator', () => {
    const fold = (fragments) =>
      fragments.reduce((acc, part) => mergeToolArgumentDelta(acc, part), '');
    /* A gateway that sends `{}` before the real fragments used to freeze
       the accumulator: `{}` parses, so every later fragment was discarded
       and the call ran with empty arguments. */
    assert.equal(fold(['{}', '{"query":', '"x"}']), '{"query":"x"}');
  });

  test('locks the stream mode once per call', () => {
    const snapshot = ['{"q":"x"}', '{"q":"xy"}', '{"q":"xy","n":1}'].reduce(
      (stream, delta) => appendToolArgumentDelta(stream, delta),
      createToolArgumentStream(),
    );
    assert.equal(snapshot.mode, 'snapshot');
    assert.equal(snapshot.text, '{"q":"xy","n":1}');

    const fragment = ['{"q":', '"xy"', '}'].reduce(
      (stream, delta) => appendToolArgumentDelta(stream, delta),
      createToolArgumentStream(),
    );
    assert.equal(fragment.mode, 'fragment');
    assert.equal(fragment.text, '{"q":"xy"}');

    /* A `{}` placeholder must not decide the mode: the provider that sent
       it may go on to stream either snapshots or fragments. */
    const afterPlaceholderSnapshot = ['{}', '{"a":1}', '{"a":1,"b":2}'].reduce(
      (stream, delta) => appendToolArgumentDelta(stream, delta),
      createToolArgumentStream(),
    );
    assert.equal(afterPlaceholderSnapshot.text, '{"a":1,"b":2}');
    const afterPlaceholderFragment = ['{}', '{"a":', '1}'].reduce(
      (stream, delta) => appendToolArgumentDelta(stream, delta),
      createToolArgumentStream(),
    );
    assert.equal(afterPlaceholderFragment.text, '{"a":1}');
  });

  test('merges split function names without duplicating snapshots', () => {
    assert.equal(mergeToolNameDelta('web_', 'search'), 'web_search');
    assert.equal(mergeToolNameDelta('web_search', 'web_search'), 'web_search');
    const offered = ['search_connectors', 'code_interpreter'];
    assert.equal(mergeToolNameDelta('search_connector', 's', offered), 'search_connectors');
    assert.equal(mergeToolNameDelta('search_connectors', 's', offered), 'search_connectors');
    assert.equal(mergeToolNameDelta('search_connector', 's', []), 'search_connector');
  });
});

describe('streamChatCompletion: error & edge cases', () => {
  test('forwards upstream 4xx as onError', async () => {
    /* Retry-After keeps this fast: it is the only delay input the backoff
       trusts verbatim, so the retries still all run, just without sleeping
       through a real rate-limit window. */
    globalThis.fetch = mock.fn(
      async () =>
        new Response(JSON.stringify({ error: 'rate_limited' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '0.001' },
        }),
    );
    let error = null;
    let done = null;
    await streamChatCompletion(
      { ...BASE_OPTS },
      () => {},
      (d) => {
        done = d;
      },
      (e) => {
        error = e;
      },
    );
    assert.ok(error instanceof Error);
    assert.match(error.message, /LLM API error 429/);
    assert.equal(done, null);
  });

  test('forwards upstream 5xx as onError', async () => {
    globalThis.fetch = mock.fn(
      async () =>
        new Response('upstream dead', { status: 502, headers: { 'Retry-After': '0.001' } }),
    );
    let error = null;
    await streamChatCompletion(
      { ...BASE_OPTS },
      () => {},
      () => {},
      (e) => {
        error = e;
      },
    );
    assert.match(error.message, /LLM API error 502/);
  });

  test('calls onError when upstream returns an empty body', async () => {
    globalThis.fetch = mock.fn(async () => makeEmptyResponse(200));
    let error = null;
    await streamChatCompletion(
      { ...BASE_OPTS },
      () => {},
      () => {},
      (e) => {
        error = e;
      },
    );
    assert.match(error.message, /empty body/);
  });

  /* P_rpm-backoff — a multi-step turn spends one provider request per tool
     hop, so it is the flow most likely to meet an exhausted RPM window. The
     budget has to outlast that window rather than race it. */
  test('a 429 clears and the turn completes', async () => {
    let calls = 0;
    globalThis.fetch = mock.fn(async () => {
      calls += 1;
      if (calls <= 2) {
        return new Response(JSON.stringify({ error: 'rate_limited' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '0.001' },
        });
      }
      return makeSseResponse([
        sseChunk({ choices: [{ delta: { content: 'recovered' }, finish_reason: 'stop' }] }),
        sseDone(),
      ]);
    });
    const chunks = [];
    let error = null;
    await streamChatCompletion(
      { ...BASE_OPTS },
      (c) => chunks.push(c),
      () => {},
      (e) => {
        error = e;
      },
    );
    assert.equal(error, null, 'a transient 429 must not end the turn');
    assert.equal(chunks.join(''), 'recovered');
    assert.equal(calls, 3);
  });

  test('a 429 gets a longer attempt budget than a transient 5xx', async () => {
    const countFor = async (status) => {
      globalThis.fetch = mock.fn(
        async () => new Response('nope', { status, headers: { 'Retry-After': '0.001' } }),
      );
      await streamChatCompletion(
        { ...BASE_OPTS },
        () => {},
        () => {},
        () => {},
      );
      return globalThis.fetch.mock.callCount();
    };
    const rateLimited = await countFor(429);
    const transient = await countFor(503);
    assert.ok(
      rateLimited > transient,
      `429 (${rateLimited}) must outlast 503 (${transient}) — otherwise the retry ` +
        'dies inside the same RPM window it was meant to outlast',
    );
    assert.equal(rateLimited, 5);
    assert.equal(transient, 3);
  });

  test('a non-retryable status is attempted exactly once', async () => {
    globalThis.fetch = mock.fn(async () => makeJsonResponse({ error: 'bad key' }, 401));
    await streamChatCompletion(
      { ...BASE_OPTS },
      () => {},
      () => {},
      () => {},
    );
    assert.equal(
      globalThis.fetch.mock.callCount(),
      1,
      'retrying a 401 only burns the budget and delays the real error',
    );
  });

  test('skips malformed JSON frames without throwing', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeSseResponse([
        // Newline-terminated so the streaming parser doesn't glue this
        // broken frame onto the next valid one in the buffer.
        'data: {not json}\n\n',
        sseChunk({ choices: [{ delta: { content: 'still works' }, finish_reason: 'stop' }] }),
        sseDone(),
      ]),
    );
    const chunks = [];
    let error = null;
    await streamChatCompletion(
      { ...BASE_OPTS },
      (c) => chunks.push(c),
      () => {},
      (e) => {
        error = e;
      },
    );
    assert.equal(error, null);
    assert.deepEqual(chunks, ['still works']);
  });

  test('honours caller AbortSignal — clean onDone on client disconnect', async () => {
    const encoder = new TextEncoder();
    globalThis.fetch = mock.fn(async (_url, init) => {
      const stream = new ReadableStream({
        async start(controller) {
          controller.enqueue(
            encoder.encode(sseChunk({ choices: [{ delta: { content: 'partial' } }] })),
          );
          await new Promise((resolve) => {
            const sig = init && init.signal;
            if (!sig) {
              resolve();
              return;
            }
            if (sig.aborted) {
              resolve();
              return;
            }
            sig.addEventListener('abort', resolve, { once: true });
          });
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    });

    const ac = new AbortController();
    const chunks = [];
    let done = null;
    let error = null;
    const p = streamChatCompletion(
      { ...BASE_OPTS, signal: ac.signal },
      (c) => chunks.push(c),
      (d) => {
        done = d;
      },
      (e) => {
        error = e;
      },
    );
    await new Promise((r) => setTimeout(r, 5));
    ac.abort();
    await p;

    assert.equal(error, null, 'client abort should not surface as error');
    /* A client abort never reaches the upstream's final usage frame, so
       usage is null and the caller falls back to the chars/4 estimate. */
    assert.deepEqual(done, { finishReason: null, usage: null });
  });
});

/* ── callChatCompletion (non-streaming) ───────────────────────── */

describe('callChatCompletion', () => {
  test('returns parsed content from upstream', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeJsonResponse({
        choices: [{ message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }],
      }),
    );
    const result = await callChatCompletion({ ...BASE_OPTS });
    assert.equal(result.content, 'pong');
    assert.equal(result.finish_reason, 'stop');
    assert.equal(result.reasoning_content, undefined);
  });

  /* P_rpm-backoff — this path had no retry, so a transient 429 failed the
     retrieval / compression / summary call outright. */
  test('retries a transient 429 instead of throwing', async () => {
    let calls = 0;
    globalThis.fetch = mock.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: 'rate_limited' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '0.001' },
        });
      }
      return makeJsonResponse({ choices: [{ message: { content: 'ok' } }] });
    });
    const result = await callChatCompletion({ ...BASE_OPTS });
    assert.equal(result.content, 'ok');
    assert.equal(calls, 2);
  });

  test('surfaces a 429 once the budget is spent', async () => {
    globalThis.fetch = mock.fn(
      async () =>
        new Response(JSON.stringify({ error: 'rate_limited' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '0.001' },
        }),
    );
    await assert.rejects(() => callChatCompletion({ ...BASE_OPTS }), /LLM API error 429/);
    assert.equal(globalThis.fetch.mock.callCount(), 5);
  });

  test('returns reasoning_content when present (DeepSeek-style)', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeJsonResponse({
        choices: [{ message: { content: 'answer', reasoning_content: 'because' } }],
      }),
    );
    const result = await callChatCompletion({ ...BASE_OPTS });
    assert.equal(result.content, 'answer');
    assert.equal(result.reasoning_content, 'because');
  });

  test('returns tool_calls when present', async () => {
    globalThis.fetch = mock.fn(async () =>
      makeJsonResponse({
        choices: [
          {
            message: {
              content: '',
              tool_calls: [
                { id: 'c1', type: 'function', function: { name: 'foo', arguments: '{}' } },
              ],
            },
          },
        ],
      }),
    );
    const result = await callChatCompletion({ ...BASE_OPTS });
    assert.equal(result.tool_calls.length, 1);
    assert.equal(result.tool_calls[0].function.name, 'foo');
  });

  test('throws a structured provider error carrying the upstream status on 4xx/5xx', async () => {
    globalThis.fetch = mock.fn(
      async () =>
        /* Retry-After collapses the backoff so the test exercises the real
         retry path without sleeping out a production rate-limit window. */
        new Response('{"error":"quota exceeded"}', {
          status: 429,
          headers: { 'Retry-After': '0.001' },
        }),
    );
    let err = null;
    try {
      await callChatCompletion({ ...BASE_OPTS });
    } catch (e) {
      err = e;
    }
    assert.ok(err, 'expected throw');
    assert.equal(err.status, 429);
    assert.equal(err.code, 'LLM_UPSTREAM_ERROR');
    assert.equal(err.retryable, false);
  });
});

async function runLengthPipeline(
  reasons,
  { privateDeltas = true, synthesis = '权衡了各方案' } = {},
) {
  const originalLimit = process.env.CHAT_LENGTH_CONTINUE_MAX;
  process.env.CHAT_LENGTH_CONTINUE_MAX = '2';
  const requests = [];
  const frames = [];
  const req = new EventEmitter();
  req.app = { locals: {} };
  const res = new EventEmitter();
  res.writeHead = () => res;
  res.flushHeaders = () => {};
  res.write = (frame) => {
    frames.push(frame);
    return true;
  };
  res.end = () => {
    res.writableEnded = true;
    res.emit('finish');
  };
  globalThis.fetch = mock.fn(async (_url, opts) => {
    const body = JSON.parse(opts.body);
    requests.push(body);
    /* The reasoning-summary synthesis call is non-streaming — answer JSON,
       not an SSE feed. */
    if (!body.stream) {
      return new Response(JSON.stringify({ choices: [{ message: { content: synthesis } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    const index = requests.length - 1;
    const content = `part-${index + 1}`;
    return makeSseResponse([
      ...(privateDeltas
        ? [{ choices: [{ delta: { reasoning_content: `reason-${index + 1}` } }] }]
        : []),
      { choices: [{ delta: { content } }] },
      { choices: [{ delta: {}, finish_reason: reasons[index] ?? 'length' }] },
      sseDone(),
    ]);
  });
  try {
    await runChatStreamPipeline({
      req,
      res,
      prep: {
        payload: {
          messages: [
            { role: 'system', content: 'Base' },
            { role: 'user', content: 'Question' },
          ],
          provider: {
            url: BASE_OPTS.apiBase,
            keyPlaintext: BASE_OPTS.apiKey,
            model: BASE_OPTS.model,
          },
          mode: 'chat',
          maxTokens: 256,
        },
      },
      sessionIdFromQuery: null,
      projectIdFromBody: null,
      turnId: null,
    });
    return { requests, frames };
  } finally {
    if (originalLimit === undefined) delete process.env.CHAT_LENGTH_CONTINUE_MAX;
    else process.env.CHAT_LENGTH_CONTINUE_MAX = originalLimit;
  }
}

describe('runChatStreamPipeline: length continuation', () => {
  test('text-only and incompatible summary endpoints keep a public outline on the wire', async () => {
    for (const privateDeltas of [false, true]) {
      const { requests, frames } = await runLengthPipeline(['stop'], {
        privateDeltas,
        synthesis: '<think>not public</think>',
      });
      assert.equal(requests.length, privateDeltas ? 2 : 1);
      if (privateDeltas) assert.doesNotMatch(JSON.stringify(requests.at(-1).messages), /reason-1/);
      const events = frames
        .filter((frame) => frame.startsWith('event: turn_event'))
        .map((frame) => JSON.parse(frame.split('data: ')[1]));
      const steps = events.filter((event) => event.activity?.kind === 'reasoning_summary');
      assert.equal(steps.length, 1);
      assert.equal(steps[0].activity.text, 'part-1');
      assert.equal(steps[0].activity.summarySource, 'answer');
      assert.ok(steps[0].seq < events.at(-1).seq);
      assert.ok(
        frames.some((frame) => frame.startsWith('event: turn_summary') && frame.includes('part-1')),
      );
    }
  });

  test('replays partial content and reasoning, then streams a completed continuation', async () => {
    const { requests, frames } = await runLengthPipeline(['length', 'stop']);
    /* +1: the reasoning-summary synthesis call that follows a turn which
       produced reasoning but no provider-native summary. */
    assert.equal(requests.length, 3);
    assert.equal(requests[1].messages.at(-2).content, 'part-1');
    assert.equal(requests[1].messages.at(-2).reasoning_content, 'reason-1');
    assert.equal(
      requests[1].messages.at(-2).reasoning_details,
      undefined,
      'do not invent a second reasoning representation',
    );
    assert.match(requests[1].messages.at(-1).content, /Continue exactly where you stopped/);
    const streamed = frames.filter((frame) => frame.includes('"content":"part-')).join('');
    assert.match(streamed, /part-1/);
    assert.match(streamed, /part-2/);
    assert.equal(frames.filter((frame) => frame === 'data: [DONE]\n\n').length, 1);
  });

  test('stops after the configured two continuations even if the provider keeps returning length', async () => {
    const { requests, frames } = await runLengthPipeline(['length', 'length', 'length', 'stop']);
    /* +1: reasoning-summary synthesis after the final hop. */
    assert.equal(requests.length, 4);
    assert.equal(requests[2].messages.at(-2).content, 'part-2');
    assert.equal(frames.filter((frame) => frame === 'data: [DONE]\n\n').length, 1);
  });
});

describe('Instant mode survives compatibility retries', () => {
  for (const control of [
    { reasoning_effort: 'none' },
    { extra_body: { thinking: { type: 'disabled' }, reasoning_split: true } },
    { extra_body: { enable_thinking: false } },
    { extra_body: { chat_template_kwargs: { enable_thinking: false } } },
  ]) {
    test(JSON.stringify(control), async () => {
      const attempts = [];
      const errors = [];
      globalThis.fetch = async (_url, init) => {
        attempts.push(JSON.parse(init.body));
        return makeJsonResponse(
          {
            error:
              attempts.length === 1 ? 'service_tier unsupported' : 'optional field unsupported',
          },
          400,
        );
      };
      await streamChatCompletion(
        { ...BASE_OPTS, ...control, response_speed: 'fast' },
        () => {},
        () => {},
        (error) => errors.push(error),
      );
      assert.ok(errors.length > 0, 'unsupported Instant must remain an error');
      assert.ok(attempts.length >= 2, 'exercise compatibility fallback');
      for (const body of attempts) {
        if (control.reasoning_effort) assert.equal(body.reasoning_effort, 'none');
        if (control.extra_body?.thinking) assert.deepEqual(body.thinking, { type: 'disabled' });
        if (control.extra_body?.enable_thinking === false)
          assert.equal(body.enable_thinking, false);
        if (control.extra_body?.chat_template_kwargs)
          assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false });
      }
    });
  }
});

describe('Instant translates the real upstream model', () => {
  for (const [model, apiBase, controls] of [
    ['MiniMax-M3', BASE_OPTS.apiBase, { thinking: { type: 'disabled' } }],
    ['deepseek-chat', BASE_OPTS.apiBase, { thinking: { type: 'disabled' } }],
    ['glm-4.7', BASE_OPTS.apiBase, { thinking: { type: 'disabled' } }],
    ['Qwen3-32B', 'https://dashscope.aliyuncs.com/compatible-mode/v1', { enable_thinking: false }],
    ['Qwen/Qwen3-8B', BASE_OPTS.apiBase, { chat_template_kwargs: { enable_thinking: false } }],
    ['gpt-5.2', BASE_OPTS.apiBase, { reasoning_effort: 'none' }],
    ['custom-model', BASE_OPTS.apiBase, { reasoning_effort: 'none' }],
  ]) {
    test(model, async () => {
      const attempts = [];
      globalThis.fetch = async (_url, init) => {
        attempts.push(JSON.parse(init.body));
        return attempts.length === 1
          ? makeJsonResponse({ error: 'priority unsupported' }, 400)
          : makeSseResponse([
              { choices: [{ delta: { content: 'Direct answer' }, finish_reason: 'stop' }] },
              sseDone(),
            ]);
      };
      await streamChatCompletion(
        { ...BASE_OPTS, apiBase, model, reasoning_effort: 'none', response_speed: 'fast' },
        () => {},
        () => {},
        (error) => {
          throw error;
        },
      );
      for (const body of attempts) {
        for (const [key, value] of Object.entries(controls)) assert.deepEqual(body[key], value);
        if (!controls.reasoning_effort) assert.equal(body.reasoning_effort, undefined);
      }
    });
  }
});

test('Instant wins conflicting thinking options on every MiniMax fallback', async () => {
  const bodies = [];
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return makeJsonResponse({ error: 'thinking disabled is not supported' }, 400);
  };
  await streamChatCompletion(
    {
      ...BASE_OPTS,
      model: 'MiniMax-M3',
      reasoning_effort: 'none',
      extra_body: { thinking: { type: 'enabled' } },
    },
    () => {},
    () => {},
    () => {},
  );
  assert.equal(
    bodies.length,
    1,
    'a deterministic thinking rejection must not cause compatibility replays',
  );
  for (const body of bodies) assert.deepEqual(body.thinking, { type: 'disabled' });
});

test('repeated opening snapshot does not discard subsequent JSON fragments', () => {
  const stream = [
    '{',
    '{',
    '"nodes":',
    '[{"payload":{"functions":[{"expression":"x^2"}]}}]',
    '}',
  ].reduce((state, delta) => appendToolArgumentDelta(state, delta), createToolArgumentStream());
  assert.deepEqual(JSON.parse(stream.text), {
    nodes: [{ payload: { functions: [{ expression: 'x^2' }] } }],
  });
});
