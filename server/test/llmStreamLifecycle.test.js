// @ts-check
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { streamChatCompletion } from '../src/services/core/llm/stream.js';
import { callChatCompletion } from '../src/services/core/llm/complete.js';

const originalFetch = globalThis.fetch;
const opts = {
  apiBase: 'https://llm.example.test/v1',
  apiKey: 'test-only',
  model: 'test',
  messages: [{ role: 'user', content: 'hello' }],
};
const encode = (value) => new TextEncoder().encode(value);
const frame = (value) => `data: ${JSON.stringify(value)}\n\n`;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function openBody(text, cancel) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(encode(text));
    },
    cancel,
  });
}

async function collect(body) {
  globalThis.fetch = async () => new Response(body);
  const chunks = [],
    tools = [],
    done = [],
    errors = [];
  await streamChatCompletion(
    opts,
    (c) => chunks.push(c),
    (d) => done.push(d),
    (e) => errors.push(e),
    undefined,
    (tc) => tools.push(tc),
  );
  return { chunks, tools, done, errors };
}

test(
  'DONE completes an open provider body, preserves usage and ignores later tool calls',
  { timeout: 1000 },
  async () => {
    let cancels = 0;
    const body = openBody(
      frame({ choices: [{ delta: { content: 'answer' }, finish_reason: 'stop' }] }) +
        frame({ choices: [], usage: { prompt_tokens: 3, completion_tokens: 1 } }) +
        'data: [DONE]\r\n\r\n' +
        frame({
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: 'late', function: { name: 'unsafe', arguments: '{}' } },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        }),
      () => {
        cancels += 1;
      },
    );
    const result = await collect(body);
    assert.deepEqual(result.chunks, ['answer']);
    assert.deepEqual(result.done, [
      { finishReason: 'stop', usage: { prompt_tokens: 3, completion_tokens: 1 } },
    ]);
    assert.deepEqual(result.tools, []);
    assert.deepEqual(result.errors, []);
    assert.equal(cancels, 1);
    assert.equal(body.locked, false);
  },
);

for (const text of [
  frame({ error: { message: 'provider failure' } }),
  '{"error":{"message":"provider failure"}}\n',
  JSON.stringify({ error: { message: 'provider failure' } }, null, 2) + '\n',
]) {
  test(`upstream error releases an open body: ${text.trim()}`, async () => {
    let cancels = 0;
    const body = openBody(text, () => {
      cancels += 1;
    });
    const result = await collect(body);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].message, 'LLM API error 502');
    assert.deepEqual(result.done, []);
    assert.equal(cancels, 1);
    assert.equal(body.locked, false);
  });
}

test('EOF releases the reader without requiring a DONE marker', async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(
        encode(frame({ choices: [{ delta: { content: 'answer' }, finish_reason: 'stop' }] })),
      );
      controller.close();
    },
  });
  const result = await collect(body);
  assert.deepEqual(result.chunks, ['answer']);
  assert.equal(result.done.length, 1);
  assert.deepEqual(result.errors, []);
  assert.equal(body.locked, false);
});

test('body read failure releases the lock and preserves the original error', async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.error(new Error('read failed'));
    },
  });
  const result = await collect(body);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].message, /read failed/);
  assert.equal(body.locked, false);
});

test('cleanup rejection cannot replace a completed result', async () => {
  const body = openBody('data: [DONE]\n\n', () => {
    throw new Error('cancel failed');
  });
  const result = await collect(body);
  assert.equal(result.done.length, 1);
  assert.deepEqual(result.errors, []);
  assert.equal(body.locked, false);
});

for (const mode of ['stream-network', 'stream-429', 'sync-network', 'sync-429']) {
  test(
    `${mode}: stopping cancels backoff, removes its timer and makes no further request`,
    { timeout: 1000 },
    async () => {
      const ac = new AbortController();
      const originalSetTimeout = globalThis.setTimeout;
      const originalClearTimeout = globalThis.clearTimeout;
      const armed = [],
        cleared = [];
      let calls = 0;
      globalThis.fetch = async () => {
        calls += 1;
        if (mode.endsWith('network')) throw new TypeError('connection reset');
        return new Response('rate limited', { status: 429, headers: { 'retry-after': '1' } });
      };
      globalThis.setTimeout = (callback, delay, ...args) => {
        const timer = originalSetTimeout(callback, delay, ...args);
        armed.push(timer);
        queueMicrotask(() => ac.abort());
        return timer;
      };
      globalThis.clearTimeout = (timer) => {
        cleared.push(timer);
        return originalClearTimeout(timer);
      };
      try {
        if (mode.startsWith('stream')) {
          const done = [],
            errors = [];
          await streamChatCompletion(
            { ...opts, signal: ac.signal },
            () => {},
            (d) => done.push(d),
            (e) => errors.push(e),
          );
          assert.equal(done.length, 1);
          assert.deepEqual(errors, []);
        } else {
          await assert.rejects(callChatCompletion({ ...opts, signal: ac.signal }), {
            name: 'AbortError',
          });
        }
        assert.equal(calls, 1);
        assert.equal(armed.length, 1);
        assert.ok(cleared.includes(armed[0]), 'aborted backoff must clear its pending timer');
        assert.equal(getEventListeners(ac.signal, 'abort').length, 0);
      } finally {
        globalThis.setTimeout = originalSetTimeout;
        globalThis.clearTimeout = originalClearTimeout;
        for (const timer of armed) originalClearTimeout(timer);
      }
    },
  );
}

test('a rate limit inside the body retries the request; role-only output was not committed', async () => {
  let calls = 0,
    cancels = 0,
    cancelsBeforeSecond = null;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 2) cancelsBeforeSecond = cancels;
    if (calls === 1)
      return new Response(
        openBody(
          frame({ choices: [{ delta: { role: 'assistant' } }] }) +
            frame({ base_resp: { status_code: 1002, status_msg: 'rpm exhausted' } }),
          () => {
            cancels += 1;
          },
        ),
        { headers: { 'Retry-After': '0' } },
      );
    return new Response(
      frame({ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }) +
        'data: [DONE]\n\n',
    );
  };
  const chunks = [],
    done = [],
    errors = [];
  await streamChatCompletion(
    opts,
    (c) => chunks.push(c),
    (d) => done.push(d),
    (e) => errors.push(e),
  );
  assert.equal(calls, 2);
  assert.equal(cancels, 1, 'the first reader is cancelled before the retry');
  assert.equal(cancelsBeforeSecond, 1, 'cancel must happen before the second fetch');
  assert.deepEqual(chunks, ['ok']);
  assert.equal(done.length, 1);
  assert.deepEqual(errors, []);
});

test('an in-body error after real output is terminal and never replayed', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(
      openBody(
        frame({ choices: [{ delta: { content: 'he' } }] }) +
          frame({ error: { status: 503, message: 'late failure' } }),
      ),
    );
  };
  const chunks = [],
    done = [],
    errors = [],
    tools = [];
  await streamChatCompletion(
    opts,
    (c) => chunks.push(c),
    (d) => done.push(d),
    (e) => errors.push(e),
    undefined,
    (tc) => tools.push(tc),
  );
  assert.equal(calls, 1, 'committed output makes the failure terminal');
  assert.deepEqual(chunks, ['he']);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].status, 503);
  assert.equal(done.length, 0);
  assert.equal(tools.length, 0);
});

test('a tool preview followed by an in-body error flushes nothing', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(
      openBody(
        frame({
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'c1',
                    function: { name: 'render_intelligent_ui', arguments: '{}' },
                  },
                ],
              },
            },
          ],
        }) + frame({ error: { status: 503, message: 'late failure' } }),
      ),
    );
  };
  const done = [],
    errors = [],
    tools = [],
    deltas = [];
  await streamChatCompletion(
    opts,
    () => {},
    (d) => done.push(d),
    (e) => errors.push(e),
    undefined,
    (tc) => tools.push(tc),
    (d) => deltas.push(d),
  );
  assert.equal(calls, 1, 'committed tool output makes the failure terminal');
  assert.equal(errors.length, 1);
  assert.equal(done.length, 0);
  assert.deepEqual(tools, []);
  /* The in-flight preview reached the client, but no final delta and no
     dispatch followed it. */
  assert.equal(deltas.length, 1);
  assert.equal(deltas[0].name, 'render_intelligent_ui');
  assert.equal(deltas.filter((d) => d.final).length, 0);
});

test('a bare JSON assistant message answers with content, finish reason and usage', async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 4, completion_tokens: 2 },
      }),
    );
  const chunks = [],
    done = [],
    errors = [];
  await streamChatCompletion(
    opts,
    (c) => chunks.push(c),
    (d) => done.push(d),
    (e) => errors.push(e),
  );
  assert.deepEqual(chunks, ['ok']);
  assert.deepEqual(done, [
    { finishReason: 'stop', usage: { prompt_tokens: 4, completion_tokens: 2 } },
  ]);
  assert.deepEqual(errors, []);
});

test('a data frame carrying choices.message uses the same accumulator as deltas', async () => {
  globalThis.fetch = async () =>
    new Response(
      'data: {"choices":[{"message":{"role":"assistant","content":"hi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
    );
  const chunks = [],
    done = [],
    errors = [];
  await streamChatCompletion(
    opts,
    (c) => chunks.push(c),
    (d) => done.push(d),
    (e) => errors.push(e),
  );
  assert.deepEqual(chunks, ['hi']);
  assert.equal(done[0].finishReason, 'stop');
  assert.deepEqual(errors, []);
});

test('a final echoed message snapshot never duplicates streamed deltas', async () => {
  globalThis.fetch = async () =>
    new Response(
      frame({ choices: [{ delta: { content: 'he' } }] }) +
        frame({ choices: [{ delta: { content: 'llo' } }] }) +
        frame({
          choices: [{ message: { role: 'assistant', content: 'hello' }, finish_reason: 'stop' }],
        }) +
        'data: [DONE]\n\n',
    );
  const chunks = [],
    done = [];
  await streamChatCompletion(
    opts,
    (c) => chunks.push(c),
    (d) => done.push(d),
    () => {},
  );
  assert.deepEqual(chunks, ['he', 'llo']);
  assert.equal(done[0].finishReason, 'stop');
});

test('a bare message can carry a complete tool call', async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              role: 'assistant',
              tool_calls: [
                {
                  id: 'call_1',
                  type: 'function',
                  function: { name: 'render_intelligent_ui', arguments: '{"nodes":[]}' },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      }),
    );
  const chunks = [],
    done = [],
    tools = [];
  await streamChatCompletion(
    opts,
    (c) => chunks.push(c),
    (d) => done.push(d),
    () => {},
    undefined,
    (tc) => tools.push(tc),
  );
  assert.deepEqual(tools, [
    {
      id: 'call_1',
      type: 'function',
      function: { name: 'render_intelligent_ui', arguments: '{"nodes":[]}' },
    },
  ]);
  assert.equal(done[0].finishReason, 'tool_calls');
  assert.deepEqual(chunks, []);
});

test('a content_filter snapshot suppresses output and tools', async () => {
  globalThis.fetch = async () =>
    new Response(
      'data: {"choices":[{"message":{"role":"assistant","content":"blocked","tool_calls":[{"id":"x","function":{"name":"t","arguments":"{}"}}]},"finish_reason":"content_filter"}]}\n\ndata: [DONE]\n\n',
    );
  const chunks = [],
    done = [],
    tools = [];
  await streamChatCompletion(
    opts,
    (c) => chunks.push(c),
    (d) => done.push(d),
    () => {},
    undefined,
    (tc) => tools.push(tc),
  );
  assert.deepEqual(chunks, []);
  assert.deepEqual(tools, []);
  assert.equal(done[0].finishReason, 'content_filter');
});

test('a content_filter delta streams its text but never previews or dispatches tools', async () => {
  globalThis.fetch = async () =>
    new Response(
      frame({
        choices: [
          {
            delta: {
              content: 'I cannot make a chart.',
              tool_calls: [
                {
                  index: 0,
                  id: 'x',
                  type: 'function',
                  function: { name: 'render_intelligent_ui', arguments: '{"nodes":[]}' },
                },
              ],
            },
            finish_reason: 'content_filter',
          },
        ],
      }) + 'data: [DONE]\n\n',
    );
  const chunks = [],
    tools = [],
    toolDeltas = [],
    done = [],
    errors = [];
  await streamChatCompletion(
    opts,
    (c) => chunks.push(c),
    (d) => done.push(d),
    (e) => errors.push(e),
    undefined,
    (tc) => tools.push(tc),
    (delta) => toolDeltas.push(delta),
  );
  assert.deepEqual(chunks, ['I cannot make a chart.']);
  assert.deepEqual(tools, []);
  assert.deepEqual(toolDeltas, []);
  assert.equal(done[0].finishReason, 'content_filter');
  assert.deepEqual(errors, []);
});

test('a usage-only frame cannot suppress a later typed-block message snapshot', async () => {
  globalThis.fetch = async () =>
    new Response(
      frame({ choices: [], usage: { prompt_tokens: 4, completion_tokens: 2 } }) +
        frame({
          choices: [
            {
              message: {
                role: 'assistant',
                content: [
                  { type: 'text', text: 'ok' },
                  { type: 'text', text: 'private', thought: true },
                ],
              },
              finish_reason: 'stop',
            },
          ],
        }) +
        'data: [DONE]\n\n',
    );
  const chunks = [],
    done = [],
    errors = [];
  await streamChatCompletion(
    opts,
    (c) => chunks.push(c),
    (d) => done.push(d),
    (e) => errors.push(e),
  );
  assert.deepEqual(chunks, ['ok']);
  assert.deepEqual(done, [
    { finishReason: 'stop', usage: { prompt_tokens: 4, completion_tokens: 2 } },
  ]);
  assert.deepEqual(errors, []);
});

test('a message snapshot does not re-announce reasoning already streamed as deltas', async () => {
  globalThis.fetch = async () =>
    new Response(
      frame({ choices: [{ delta: { reasoning_content: 'r' } }] }) +
        frame({
          choices: [
            {
              message: { role: 'assistant', reasoning_content: 'r', content: 'answer' },
              finish_reason: 'stop',
            },
          ],
        }) +
        'data: [DONE]\n\n',
    );
  const chunks = [],
    reasoning = [],
    done = [];
  await streamChatCompletion(
    opts,
    (c) => chunks.push(c),
    (d) => done.push(d),
    () => {},
    (r) => reasoning.push(r),
  );
  assert.deepEqual(chunks, ['answer']);
  assert.deepEqual(reasoning, ['r']);
  assert.equal(done.length, 1);
});

test('reasoning/usage before an in-body failure is committed — the error is terminal', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(
      openBody(
        frame({ choices: [{ delta: { reasoning_content: 'r' } }] }) +
          frame({ choices: [], usage: { prompt_tokens: 1 } }) +
          frame({ error: { status: 503, message: 'late failure' } }),
      ),
    );
  };
  const done = [],
    errors = [];
  await streamChatCompletion(
    opts,
    () => {},
    (d) => done.push(d),
    (e) => errors.push(e),
    () => {},
  );
  assert.equal(calls, 1);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].status, 503);
  assert.equal(done.length, 0);
});
