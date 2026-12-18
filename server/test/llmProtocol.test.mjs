import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { streamChatCompletion } from '../src/services/core/llm/stream.js';
import { callChatCompletion } from '../src/services/core/llm/complete.js';
import { upstreamRetryDelayMs } from '../src/services/core/llm/retry.js';
import { LlmProviderError } from '../src/services/core/llm/types.js';
import {
  permitsCompatibilityFallback,
  isPermanentQuotaError,
} from '../src/services/core/llmProtocol.js';
import { SseEmitter } from '../src/routes/chat/pipeline/sseEmitter.js';
// Cross-tier contract assertion: the frame the server emits must classify the
// same way in the production client. The shared module stays dependency-free, so this job
// does not need a browser bundle or a frontend install.
import { errorFromPayload, isRetryable } from '@socrates/core/chatTransportErrors';

const fetchBefore = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchBefore;
});
const opts = {
  apiBase: 'https://api.minimax.io/v1',
  apiKey: 'test-secret',
  model: 'MiniMax-M3.1-Flash',
  messages: [{ role: 'user', content: 'hello' }],
};
const ok = () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));

test('M3.1 uses documented adaptive/effort/token fields, without unsupported priority', async () => {
  let body, headers;
  globalThis.fetch = async (_url, init) => {
    body = JSON.parse(init.body);
    headers = init.headers;
    return ok();
  };
  const response = await callChatCompletion({ ...opts, maxTokens: 1234, response_speed: 'fast' });
  assert.equal(body.thinking.type, 'adaptive');
  assert.equal(body.reasoning_effort, 'medium');
  assert.equal(body.reasoning_split, true);
  assert.equal(body.max_completion_tokens, 1234);
  assert.equal(body.max_tokens, undefined);
  assert.equal(body.service_tier, undefined);
  assert.equal(headers.Authorization, 'Bearer test-secret');
  assert.equal(headers['Content-Type'], 'application/json');
  assert.equal(headers.Accept, 'application/json');
  assert.equal(response.meta.response_speed_applied, 'standard');
});

test('unsupported Instant is rejected locally, without even one upstream call', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return ok();
  };
  await assert.rejects(() => callChatCompletion({ ...opts, reasoning_effort: 'none' }), {
    status: 400,
    code: 'MODEL_MODE_UNSUPPORTED',
  });
  let error;
  await streamChatCompletion(
    { ...opts, extra_body: { thinking: { type: 'disabled' } } },
    () => {},
    () => {},
    (e) => {
      error = e;
    },
  );
  assert.equal(error.code, 'MODEL_MODE_UNSUPPORTED');
  assert.equal(calls, 0);
});

test('DeepSeek sends stable opaque user_id only to its official host and preserves reasoning', async () => {
  const bodies = [];
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return ok();
  };
  const messages = [
    { role: 'assistant', content: 'answer', reasoning_content: 'reasoning' },
    { role: 'user', content: 'next' },
  ];
  const input = {
    ...opts,
    model: 'deepseek-flash',
    apiBase: 'https://api.deepseek.com/v1',
    userId: 'private-account@example.test',
    messages,
  };
  await callChatCompletion(input);
  await callChatCompletion(input);
  await callChatCompletion({ ...input, userId: 'another-user' });
  await callChatCompletion({ ...input, apiBase: 'https://gateway.example.test/v1' });
  assert.match(bodies[0].user_id, /^socrates_[a-f0-9]{32}$/);
  assert.equal(bodies[0].user_id, bodies[1].user_id);
  assert.notEqual(bodies[0].user_id, bodies[2].user_id);
  assert.equal(bodies[3].user_id, undefined);
  assert.equal(bodies[0].messages[0].reasoning_content, 'reasoning');
  assert.equal(bodies[0].messages[0].reasoning_details, undefined);
});

test('deterministic 400s do not strip tools or retry', async () => {
  for (const message of [
    'model requires adaptive thinking',
    'context length exceeded',
    'reasoning_content required',
    'invalid messages',
  ]) {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return new Response(JSON.stringify({ error: { message } }), { status: 400 });
    };
    let error;
    await streamChatCompletion(
      {
        ...opts,
        response_speed: 'fast',
        tools: [{ type: 'function', function: { name: 'test' } }],
      },
      () => {},
      () => {},
      (e) => {
        error = e;
      },
    );
    assert.equal(error.status, 400);
    assert.equal(calls, 1);
  }
  assert.equal(permitsCompatibilityFallback('tools unsupported', 'provider-400-with-tools'), true);
  assert.equal(
    permitsCompatibilityFallback('context length exceeded', 'provider-400-with-tools'),
    false,
  );
  assert.equal(
    permitsCompatibilityFallback('unknown field model', 'provider-400-with-optional-fields'),
    false,
  );
});

test('diagnosed fallback order preserves tools and never reintroduces rejected fields', async () => {
  const bodies = [];
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    const field = ['stream_options', 'service_tier', 'reasoning_effort'][bodies.length - 1];
    return field
      ? new Response(`unknown field ${field}`, { status: 400 })
      : new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n');
  };
  let text = '';
  /* A declared family that supports effort forwards it, so the
     optional-fields fallback still has a field to drop. */
  await streamChatCompletion(
    {
      ...opts,
      model: 'deepseek-chat',
      response_speed: 'fast',
      reasoning_effort: 'high',
      tools: [{ type: 'function', function: { name: 'test', parameters: {} } }],
    },
    (chunk) => {
      text += chunk;
    },
    () => {},
    (e) => {
      throw e;
    },
  );
  assert.equal(text, 'ok');
  assert.equal(bodies.length, 4);
  for (const body of bodies) assert.equal(body.tools.length, 1);
  for (const body of bodies.slice(1)) assert.equal(body.stream_options, undefined);
  for (const body of bodies.slice(2)) assert.equal(body.service_tier, undefined);
  assert.equal(bodies[3].reasoning_effort, undefined);
});

test('a declared non-reasoning model is never sent a reasoning effort at all', async () => {
  const bodies = [];
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n');
  };
  await streamChatCompletion(
    { ...opts, model: 'gpt-4o', reasoning_effort: 'high' },
    () => {},
    () => {},
    (e) => {
      throw e;
    },
  );
  assert.equal(bodies.length, 1);
  /* gpt-4o rejects `reasoning_effort`. Sending it costs a failed round trip
     on every turn; the capability registry keeps the field off the wire. */
  assert.equal(bodies[0].reasoning_effort, undefined);
});

test('Retry-After supports delta seconds and HTTP dates; never retries before a long window', async () => {
  assert.equal(upstreamRetryDelayMs(429, 0, '120'), 120000);
  const date = new Date(Date.now() + 90000).toUTCString();
  assert.ok(upstreamRetryDelayMs(429, 0, date) > 88000);
  for (const streaming of [false, true]) {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return new Response('rpm exhausted', { status: 429, headers: { 'Retry-After': '120' } });
    };
    if (streaming)
      await streamChatCompletion(
        opts,
        () => {},
        () => {},
        () => {},
      );
    else await assert.rejects(() => callChatCompletion(opts), { status: 429 });
    assert.equal(calls, 1);
  }
});

test('permanent quota is terminal; temporary RPM quota is not mistaken for spent balance', async () => {
  assert.equal(
    isPermanentQuotaError('{"type":"quota_exceeded_error","message":"rpm exhausted"}'),
    false,
  );
  assert.equal(isPermanentQuotaError('{"type":"insufficient_quota"}'), true);
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response('{"error":"insufficient_quota"}', { status: 429 });
  };
  await assert.rejects(() => callChatCompletion(opts), { status: 429, retryable: false });
  assert.equal(calls, 1);
});

test('provider errors inside HTTP 200, including an EOF frame, are not empty successes', async () => {
  for (const code of [1002, 1004, 1008, 2013]) {
    const payload = { base_resp: { status_code: code, status_msg: 'provider error' } };
    const expected = { 1002: 429, 1004: 401, 1008: 402, 2013: 400 }[code];
    /* Retry-After 0 keeps the (now retried) transient payloads instant. */
    globalThis.fetch = async () =>
      new Response(JSON.stringify(payload), { headers: { 'Retry-After': '0' } });
    await assert.rejects(() => callChatCompletion(opts), { status: expected, retryable: false });
    for (const frame of [
      JSON.stringify(payload) + '\n',
      'data:' + JSON.stringify(payload),
      'data: ' + JSON.stringify(payload) + '\n\n',
    ]) {
      globalThis.fetch = async () => new Response(frame, { headers: { 'Retry-After': '0' } });
      let error,
        done = false;
      await streamChatCompletion(
        opts,
        () => {},
        () => {
          done = true;
        },
        (e) => {
          error = e;
        },
      );
      assert.equal(error?.status, expected);
      assert.equal(done, false);
    }
  }
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        base_resp: { status_code: 0, status_msg: '' },
        choices: [{ message: { content: 'success' } }],
      }),
    );
  assert.equal((await callChatCompletion(opts)).content, 'success');
});

test('valid SSE data does not require a space after the colon', async () => {
  globalThis.fetch = async () =>
    new Response(
      'data:{"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata:[DONE]\n\n',
    );
  let text = '';
  await streamChatCompletion(
    opts,
    (chunk) => {
      text += chunk;
    },
    () => {},
    (e) => {
      throw e;
    },
  );
  assert.equal(text, 'ok');
});

test('real server emitter -> frontend error contract never replays exhausted 400/429/503', () => {
  for (const status of [400, 401, 429, 503]) {
    let frames = '';
    const res = {
      write: (s) => {
        frames += s;
      },
      end() {},
    };
    new SseEmitter(res, () => false).fatal(
      new LlmProviderError(status, 'secret upstream response'),
    );
    const body = JSON.parse(frames.match(/data: (\{[^\n]+\})/)[1]);
    const error = errorFromPayload(body);
    assert.equal(error.status, status);
    assert.equal(body.retryable, false);
    assert.equal(isRetryable(error, false), false);
    assert.equal(frames.includes('secret upstream response'), false);
    assert.match(frames, /data: \[DONE\]/);
  }
});

test('explicit temperature rejection can recover without stripping tools or reasoning', async () => {
  const { requestBodyVariants, nextCompatibilityVariant } =
    await import('../src/services/core/llm/protocol.js');
  const variants = requestBodyVariants(
    {
      ...opts,
      model: 'deepseek-chat',
      reasoning_effort: 'high',
      tools: [{ type: 'function', function: { name: 'test', parameters: {} } }],
    },
    true,
  );
  const next = nextCompatibilityVariant(variants, 0, 'temperature is not supported');
  assert.ok(next > 0);
  assert.equal('temperature' in variants[next].body, false);
  assert.deepEqual(variants[next].body.tools, variants[0].body.tools);
  assert.equal(variants[next].body.reasoning_effort, variants[0].body.reasoning_effort);
  assert.equal(nextCompatibilityVariant(variants, 0, 'invalid messages'), -1);
});

test('tool argument append protocol preserves legacy snapshots and resets on corrections', () => {
  for (const enabled of [false, true]) {
    const frames = [];
    const emitter = new SseEmitter(
      { write: (frame) => frames.push(JSON.parse(frame.split('data: ')[1])) },
      () => false,
      'en',
      enabled,
    );
    for (const args of ['abc', 'abcd', 'xy', 'xyz']) {
      emitter.toolCallDelta({ index: 0, id: 'a', arguments: args, final: args === 'xyz' });
    }
    assert.equal(frames[0].arguments, 'abc');
    assert.equal(frames[1].arguments, enabled ? undefined : 'abcd');
    assert.equal(frames[1].offset, enabled ? 3 : undefined);
    assert.equal(frames[1].argumentsDelta, enabled ? 'd' : undefined);
    assert.equal(frames[2].arguments, 'xy');
    assert.equal(frames[3].arguments, 'xyz');
  }
});

test('a rate limit hidden in an HTTP-200 body retries once, on both paths', async () => {
  const limited = JSON.stringify({
    base_resp: { status_code: 1002, status_msg: 'rpm exhausted' },
  });
  for (const streaming of [false, true]) {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      if (calls === 1) return new Response(limited, { headers: { 'Retry-After': '0' } });
      return streaming
        ? new Response(
            'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
          )
        : ok();
    };
    if (streaming) {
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
      assert.equal(done.length, 1);
      assert.deepEqual(errors, []);
    } else {
      assert.equal((await callChatCompletion(opts)).content, 'ok');
    }
    assert.equal(calls, 2);
  }
});

test('an explicit transient status nested in an error payload is retried', async () => {
  for (const streaming of [false, true]) {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      if (calls === 1)
        return new Response(JSON.stringify({ error: { status: 503, message: 'busy' } }), {
          headers: { 'Retry-After': '0' },
        });
      return streaming
        ? new Response(
            'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
          )
        : ok();
    };
    if (streaming) {
      const errors = [];
      await streamChatCompletion(
        opts,
        () => {},
        () => {},
        (e) => errors.push(e),
      );
      assert.deepEqual(errors, []);
    } else {
      assert.equal((await callChatCompletion(opts)).content, 'ok');
    }
    assert.equal(calls, 2);
  }
});

test('wrapped transient errors share the three-attempt budget', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    /* Real HTTP 503 first, then the same failure wrapped in a 200 body —
       both forms count against the same attempt budget. */
    if (calls === 1) return new Response('busy', { status: 503, headers: { 'Retry-After': '0' } });
    return new Response(JSON.stringify({ error: { status: 503, message: 'busy' } }), {
      headers: { 'Retry-After': '0' },
    });
  };
  await assert.rejects(() => callChatCompletion(opts), { status: 503, retryable: false });
  assert.equal(calls, 3);
});

test('a long wrapped rate-limit cooldown is surfaced once with its real window', async () => {
  for (const streaming of [false, true]) {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return new Response(
        JSON.stringify({ base_resp: { status_code: 1002, status_msg: 'rpm exhausted' } }),
        { headers: { 'Retry-After': '60' } },
      );
    };
    if (streaming) {
      const errors = [];
      await streamChatCompletion(
        opts,
        () => {},
        () => {},
        (e) => errors.push(e),
      );
      assert.equal(errors.length, 1);
      assert.equal(errors[0].status, 429);
      assert.equal(errors[0].retryAfterMs, 60000);
    } else {
      const error = await callChatCompletion(opts).catch((e) => e);
      assert.equal(error.status, 429);
      assert.equal(error.retryAfterMs, 60000);
    }
    assert.equal(calls, 1);
  }
});

test('terminal in-body errors are classified and never replayed', async () => {
  for (const [payload, expected, reason] of [
    [{ error: { type: 'insufficient_quota', message: 'low' } }, 429, 'quota_exhausted'],
    /* A rate_limit wrapper must not hide the permanent insufficient_quota
       code underneath, even when the message mentions balances. */
    [
      {
        error: {
          type: 'rate_limit_error',
          code: 'insufficient_quota',
          message: 'balance unavailable',
        },
      },
      429,
      'quota_exhausted',
    ],
    [{ error: { message: 'provider failure' } }, 502, undefined],
    [{ error: { type: 'authentication_error', message: 'bad key' } }, 401, undefined],
    /* An explicit deterministic HTTP status beats a rate-limit type tag —
       none of these may be replayed. */
    [{ error: { status: 401, type: 'rate_limit_error', message: 'x' } }, 401, undefined],
    [{ error: { status: 402, type: 'rate_limit_error', message: 'x' } }, 402, undefined],
    [{ error: { status: 403, type: 'rate_limit_error', message: 'x' } }, 403, undefined],
    [{ error: { status: 524, type: 'rate_limit_error', message: 'x' } }, 524, undefined],
    [{ usage: { prompt_tokens: 1 }, error: { status: 503, message: 'late' } }, 503, undefined],
  ]) {
    for (const streaming of [false, true]) {
      let calls = 0;
      globalThis.fetch = async () => {
        calls++;
        return streaming
          ? new Response(`data: ${JSON.stringify(payload)}\n\n`)
          : new Response(JSON.stringify(payload));
      };
      if (streaming) {
        const errors = [],
          done = [];
        await streamChatCompletion(
          opts,
          () => {},
          (d) => done.push(d),
          (e) => errors.push(e),
        );
        assert.equal(errors.length, 1);
        assert.equal(errors[0].status, expected);
        if (reason) assert.equal(errors[0].reason, reason);
        assert.equal(done.length, 0);
      } else {
        const error = await callChatCompletion(opts).catch((e) => e);
        assert.equal(error.status, expected);
        if (reason) assert.equal(error.reason, reason);
      }
      assert.equal(calls, 1, JSON.stringify(payload));
    }
  }
});

test('a wrapped 400 rejection reaches the compatibility variant, not a blind retry', async () => {
  const bodies = [];
  let calls = 0;
  globalThis.fetch = async (_url, init) => {
    calls++;
    bodies.push(JSON.parse(init.body));
    if (calls === 1)
      return new Response(
        'data: {"error":{"type":"invalid_request_error","message":"unsupported stream_options"}}\n\n',
      );
    return new Response(
      'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
    );
  };
  const chunks = [],
    errors = [];
  await streamChatCompletion(
    { ...opts, tools: [{ type: 'function', function: { name: 'test', parameters: {} } }] },
    (c) => chunks.push(c),
    () => {},
    (e) => errors.push(e),
  );
  assert.deepEqual(chunks, ['ok']);
  assert.deepEqual(errors, []);
  assert.equal(calls, 2);
  /* The diagnosed variant drops only stream_options; tools and every other
     field survive. */
  assert.ok('stream_options' in bodies[0]);
  assert.equal(bodies[1].stream_options, undefined);
  assert.equal(bodies[0].tools.length, 1);
  assert.equal(bodies[1].tools.length, 1);
});

test('a wrapped 400 after committed output is terminal — no compatibility replay', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(
      'data: {"choices":[{"delta":{"content":"he"}}]}\n\n' +
        'data: {"error":{"type":"invalid_request_error","message":"unsupported stream_options"}}\n\n',
    );
  };
  const chunks = [],
    errors = [];
  await streamChatCompletion(
    { ...opts, tools: [{ type: 'function', function: { name: 'test', parameters: {} } }] },
    (c) => chunks.push(c),
    () => {},
    (e) => errors.push(e),
  );
  assert.equal(calls, 1);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].status, 400);
  assert.deepEqual(chunks, ['he']);
});

test('typed content blocks surface visible text on the buffered path; content_filter suppresses it', async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: [
                { type: 'text', text: 'ok' },
                { type: 'text', text: 'private', thought: true },
              ],
            },
            finish_reason: 'stop',
          },
        ],
      }),
    );
  const visible = await callChatCompletion(opts);
  assert.equal(visible.content, 'ok');
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: 'blocked',
              tool_calls: [
                { id: 'c1', type: 'function', function: { name: 't', arguments: '{}' } },
              ],
            },
            finish_reason: 'content_filter',
          },
        ],
      }),
    );
  const filtered = await callChatCompletion(opts);
  assert.equal(filtered.content, '');
  assert.equal(filtered.tool_calls, undefined);
  assert.equal(filtered.finish_reason, 'content_filter');
});

test('native fetch cancellation keeps its read-only AbortError', async () => {
  const abort = new DOMException('aborted', 'AbortError');
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw abort;
  };
  await assert.rejects(callChatCompletion(opts), (error) => error === abort);
  assert.equal(calls, 1);
});

test('HTTP 429 with explicit spent balance overrides a temporary type', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(
      JSON.stringify({ error: { type: 'rate_limit_error', code: 'insufficient_quota' } }),
      { status: 429, headers: { 'Retry-After': '0' } },
    );
  };
  await assert.rejects(callChatCompletion(opts), { status: 429, reason: 'quota_exhausted' });
  assert.equal(calls, 1);
});

test('a turn shares confirmed compatibility drops across successive model calls', async () => {
  const bodies = [];
  const sse =
    'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
  globalThis.fetch = async (_url, init) => {
    const parsed = JSON.parse(init.body);
    bodies.push(parsed);
    if ('service_tier' in parsed) return new Response('unsupported service_tier', { status: 400 });
    if ('temperature' in parsed) return new Response('unsupported temperature', { status: 400 });
    return new Response(sse);
  };
  const turnCompatibility = new Set();
  const fallbacks = [];
  const base = {
    apiBase: 'https://api.openai.com/v1',
    apiKey: 'test-secret',
    model: 'gpt-4o',
    temperature: 0.5,
    response_speed: 'fast',
    turnCompatibility,
    tools: [{ type: 'function', function: { name: 'render_intelligent_ui', parameters: {} } }],
    tool_choice: 'auto',
    onPreferenceFallback: (d) => fallbacks.push(d),
    messages: [{ role: 'user', content: 'first' }],
  };
  for (let i = 0; i < 3; i++) {
    const errors = [];
    await streamChatCompletion(
      { ...base, messages: [{ role: 'user', content: `hop-${i}` }] },
      () => {},
      () => {},
      (e) => errors.push(e),
    );
    assert.deepEqual(errors, []);
  }
  /* 3 POSTs for the first hop (priority, then temperature rejected),
     then one each for the remembered drops. */
  assert.equal(bodies.length, 5);
  for (const body of bodies) {
    assert.equal(body.stream_options.include_usage, true);
    assert.equal(body.tools[0].function.name, 'render_intelligent_ui');
  }
  assert.equal(bodies[0].service_tier, 'priority');
  assert.equal(bodies[1].service_tier, undefined);
  assert.equal(bodies[2].temperature, undefined);
  for (const body of bodies.slice(3)) {
    assert.equal(body.service_tier, undefined);
    assert.equal(body.temperature, undefined);
  }
  assert.equal(bodies[3].messages[0].content, 'hop-1');
  assert.equal(bodies[4].messages[0].content, 'hop-2');
  assert.equal(fallbacks.length, 3);
  assert.deepEqual([...turnCompatibility].sort(), ['service_tier', 'temperature']);
});

test('a remembered auto tool_choice keeps a later forced choice; repeats stop immediately', async () => {
  const bodies = [];
  let reject = 'field';
  globalThis.fetch = async (_url, init) => {
    const parsed = JSON.parse(init.body);
    bodies.push(parsed);
    if (reject === 'always' || (reject === 'field' && 'tool_choice' in parsed))
      return new Response('unsupported tool_choice', { status: 400 });
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
  };
  const turnCompatibility = new Set();
  const tools = [{ type: 'function', function: { name: 'lookup', parameters: {} } }];
  const base = { ...opts, turnCompatibility, tools, tool_choice: 'auto' };
  /* First call pays one fallback; every later 'auto' call sends none. */
  await assert.doesNotReject(callChatCompletion(base));
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].tool_choice, undefined);
  assert.equal(bodies[1].tools.length, 1);
  await assert.doesNotReject(callChatCompletion(base));
  assert.equal(bodies[2].tool_choice, undefined);
  assert.equal(bodies[2].tools.length, 1);
  /* A forced choice is the caller's intent — memory never removes it. */
  const forced = { type: 'function', function: { name: 'lookup' } };
  await assert.doesNotReject(callChatCompletion({ ...base, tool_choice: forced }));
  assert.deepEqual(bodies[3].tool_choice, forced);
  /* Repeating the same diagnostic once the field is already gone cannot
     select another fallback: the call stops after the original POST plus
     the one stripped retry — tools are never dropped and the error
     surfaces instead of looping. */
  reject = 'always';
  const before = bodies.length;
  await assert.rejects(callChatCompletion({ ...base, turnCompatibility: new Set() }), {
    status: 400,
  });
  const sent = bodies.slice(before);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].tool_choice, 'auto');
  assert.equal(sent[1].tool_choice, undefined);
  assert.equal(sent[1].tools.length, 1);
});

test('a nested tool-schema field named like a top-level toggle never downgrades', async () => {
  const bodies = [];
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response('unsupported tools[0].function.parameters.temperature', { status: 400 });
  };
  const turnCompatibility = new Set();
  await assert.rejects(
    callChatCompletion({
      ...opts,
      apiBase: 'https://api.openai.com/v1',
      model: 'gpt-4o',
      turnCompatibility,
      tools: [{ type: 'function', function: { name: 'lookup', parameters: {} } }],
    }),
    { status: 400 },
  );
  assert.equal(bodies.length, 1);
  assert.ok('temperature' in bodies[0]);
  assert.equal(bodies[0].tools.length, 1);
  assert.equal(turnCompatibility.size, 0);
});

test('a fallback that ends in an error, empty or filtered reply learns nothing', async () => {
  for (const ending of ['terminal', 'empty', 'filtered']) {
    const turnCompatibility = new Set();
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      if (calls === 1) return new Response('unknown field stream_options', { status: 400 });
      if (ending === 'terminal')
        return new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 });
      if (ending === 'empty') return new Response('data: {"choices":[]}\n\ndata: [DONE]\n\n');
      return new Response(
        'data: {"choices":[{"delta":{"content":"cut"},"finish_reason":"content_filter"}]}\n\ndata: [DONE]\n\n',
      );
    };
    const errors = [];
    await streamChatCompletion(
      { ...opts, turnCompatibility },
      () => {},
      () => {},
      (e) => errors.push(e),
    );
    if (ending === 'terminal') assert.equal(errors.length, 1);
    else assert.deepEqual(errors, []);
    assert.equal(turnCompatibility.size, 0, `${ending} must not commit drops`);
  }
});

test('an explicit rejection of Instant cannot silently switch reasoning on', async () => {
  const bodies = [];
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response('unsupported reasoning_effort', { status: 400 });
  };
  await assert.rejects(
    callChatCompletion({ ...opts, model: 'gpt-5.2', reasoning_effort: 'none' }),
    { status: 400 },
  );
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].reasoning_effort, 'none');
});
