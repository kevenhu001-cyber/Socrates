import test, { after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { runChatStreamPipeline } from '../src/routes/chat/pipeline/runChatStreamPipeline.js';
import { shutdownPubsub } from '../src/lib/pubsub.js';
/* Count every model request: the default pipeline must not spend an
   additional completion on a caption for each successful tool. */
delete process.env.CHAT_TOOL_SUMMARY;
const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});
after(async () => {
  await shutdownPubsub();
  const { stopContentExtractorPool } =
    await import('../src/services/embeddings/contentExtractor.js');
  await stopContentExtractorPool();
});
const frame = (value) => `data: ${JSON.stringify(value)}\n\n`;

test(
  'pipeline publishes the first validated node before upstream arguments finish, then commits and resumes prose',
  { timeout: 15000 },
  async () => {
    const details = [
      { type: 'reasoning.summary', summary: 'Checked the inputs.', index: 0 },
      { type: 'reasoning.encrypted', data: 'opaque-token', index: 1 },
    ];
    const encoder = new TextEncoder();
    const root = { id: 'root', type: 'panel', title: 'Progressive result' };
    const child = { id: 'value', parent: 'root', type: 'metric', label: 'Count', value: 42 };
    const prefix = '{"version":1,"nodes":[' + JSON.stringify(root) + ',';
    const frames = [];
    let requests = 0,
      previewBeforeComplete = false,
      beganBeforeArguments = false,
      sentPrefix = false,
      released = false,
      providerStream,
      hopOneTools,
      hopOneSystem;
    const sendPrefix = () => {
      if (sentPrefix || !providerStream) return;
      sentPrefix = true;
      providerStream.enqueue(
        encoder.encode(
          frame({
            choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: prefix } }] } }],
          }),
        ),
      );
    };
    const release = () => {
      if (released || !providerStream) return;
      sendPrefix();
      released = true;
      providerStream.enqueue(
        encoder.encode(
          frame({
            choices: [
              {
                delta: {
                  tool_calls: [{ index: 0, function: { arguments: JSON.stringify(child) + ']}' } }],
                },
              },
            ],
          }),
        ),
      );
      providerStream.enqueue(
        encoder.encode(
          frame({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }) + 'data: [DONE]\n\n',
        ),
      );
      providerStream.close();
    };
    const req = new EventEmitter();
    req.app = { locals: {} };
    const messages = [
      { role: 'system', content: 'Base' },
      { role: 'user', content: 'Build an estimate with an interactive chart.' },
    ];
    req.body = { messages };
    const res = new EventEmitter();
    res.writeHead = () => res;
    res.setHeader = () => res;
    res.getHeader = () => undefined;
    res.flushHeaders = () => {};
    res.write = (text) => {
      frames.push(text);
      if (
        text.startsWith('event: turn_event') &&
        text.includes('"type":"ui.begin"') &&
        !sentPrefix
      ) {
        beganBeforeArguments = true;
        sendPrefix();
      }
      if (text.startsWith('event: turn_event') && text.includes('"type":"ui.add"') && !released) {
        previewBeforeComplete = !frames.some((entry) => entry.startsWith('event: tool_use'));
        release();
      }
      return true;
    };
    res.end = () => {
      res.writableEnded = true;
      res.emit('finish');
    };
    globalThis.fetch = async (_url, init) => {
      requests++;
      const body = JSON.parse(init.body);
      if (requests === 1) {
        assert.ok(body.tools.some((tool) => tool.function.name === 'render_intelligent_ui'));
        hopOneTools = body.tools;
        hopOneSystem = body.messages[0].content;
      }
      if (requests > 1) {
        /* There is no call budget any more: a post-tool synthesis hop keeps
           the full surface offered and simply answers. The frozen tools array
           and byte-identical system prompt are still the cache contract across
           hops, so they are asserted here. */
        assert.equal(body.tool_choice, 'auto', 'the synthesis hop still offers the tool surface');
        assert.equal(
          JSON.stringify(body.tools),
          JSON.stringify(hopOneTools),
          'the tools array stays byte-identical across the synthesis boundary',
        );
        assert.equal(
          body.messages[0].content,
          hopOneSystem,
          'the system prompt stays byte-identical across the synthesis boundary',
        );
        const lastMessage = body.messages[body.messages.length - 1];
        assert.equal(lastMessage.role, 'tool');
        assert.deepEqual(body.messages.find((m) => m.tool_calls)?.reasoning_details, details);
        return new Response(
          frame({ choices: [{ delta: { content: 'The completed result.' } }] }) +
            frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }) +
            'data: [DONE]\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      return new Response(
        new ReadableStream({
          start(controller) {
            providerStream = controller;
            controller.enqueue(
              encoder.encode(
                frame({
                  choices: [
                    {
                      delta: {
                        reasoning_details: details,
                        tool_calls: [
                          {
                            index: 0,
                            id: 'ui-test',
                            type: 'function',
                            function: { name: 'render_', arguments: '' },
                          },
                        ],
                      },
                    },
                  ],
                }) +
                  frame({
                    choices: [
                      {
                        delta: { tool_calls: [{ index: 0, function: { name: 'intelligent_ui' } }] },
                      },
                    ],
                  }),
              ),
            );
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      );
    };
    // Let a regression terminate cleanly so the assertion explains the missing preview.
    const fallback = setTimeout(release, 2000);
    try {
      await runChatStreamPipeline({
        req,
        res,
        prep: {
          payload: {
            messages,
            provider: {
              url: 'https://provider.example/v1',
              keyPlaintext: 'test',
              model: 'test-model',
            },
            mode: 'chat',
            maxTokens: 256,
          },
        },
        sessionIdFromQuery: null,
        projectIdFromBody: null,
        turnId: null,
      });
    } finally {
      clearTimeout(fallback);
    }
    assert.equal(beganBeforeArguments, true);
    assert.equal(previewBeforeComplete, true);
    const events = frames
      .filter((text) => text.startsWith('event: turn_event'))
      .map((text) => JSON.parse(text.split('data: ')[1]));
    assert.deepEqual(
      events.filter((event) => event.type === 'ui.add').map((event) => event.node.id),
      ['root', 'value'],
    );
    const commit = events.find((event) => event.type === 'ui.commit');
    assert.ok(commit, 'validated UI must commit after the tool result');
    assert.deepEqual(commit.nodes, [root, child]);
    assert.equal(events.at(-1).type, 'turn.done');
    const publicSummary = events.findIndex(
      (event) => event.activity?.text === 'Checked the inputs.',
    );
    assert.notEqual(publicSummary, -1);
    assert.ok(publicSummary < events.findIndex((event) => event.type === 'ui.begin'));
    assert.ok(
      !frames.some((text) => text.includes('opaque-token') || text.startsWith('event: error')),
    );
    assert.ok(frames.some((text) => text.includes('The completed result.')));
    assert.equal(requests, 2);
  },
);

test(
  'native fetch → prose → citation and UI patch tools publish ordered runtime events',
  { timeout: 15000 },
  async () => {
    const dns = await import('node:dns/promises');
    const lookup = dns.default.lookup;
    const frames = [];
    const req = new EventEmitter();
    req.app = { locals: {} };
    const messages = [
      { role: 'system', content: 'Base' },
      { role: 'user', content: 'Check the official result and update a visual.' },
    ];
    req.body = { messages };
    const res = new EventEmitter();
    res.writeHead = () => res;
    res.setHeader = () => res;
    res.getHeader = () => undefined;
    res.flushHeaders = () => {};
    res.write = (text) => {
      frames.push(text);
      return true;
    };
    res.end = () => {
      res.writableEnded = true;
      res.emit('finish');
    };
    const node = { id: 'panel', type: 'panel', title: 'Initial result', state: { count: 1 } };
    let providerRequests = 0;
    const call = (index, id, name, args) => ({
      index,
      id,
      type: 'function',
      function: { name, arguments: JSON.stringify(args) },
    });
    const response = (delta, reason = 'tool_calls') =>
      new Response(
        frame({ choices: [{ delta }] }) +
          frame({ choices: [{ delta: {}, finish_reason: reason }] }) +
          'data: [DONE]\n\n',
        { headers: { 'Content-Type': 'text/event-stream' } },
      );
    dns.default.lookup = async () => [{ address: '8.8.8.8', family: 4 }];
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('evidence.test'))
        return new Response('The official result is 42.', {
          headers: { 'Content-Type': 'text/plain' },
        });
      providerRequests++;
      const body = JSON.parse(init.body);
      if (providerRequests === 1) {
        assert.ok(body.tools.some((tool) => tool.function.name === 'render_intelligent_ui'));
        /* The wire surface is frozen for the whole turn, so patch_intelligent_ui
           is visible from the first hop even though execution rejects it until
           a surface is committed — availability is server-gated, not hidden. */
        assert.ok(body.tools.some((tool) => tool.function.name === 'patch_intelligent_ui'));
        const fetchTool = body.tools.find((tool) => tool.function.name === 'web_fetch');
        assert.match(fetchTool.function.parameters.properties.activitySummary.description, /caption/);
        return response({
          tool_calls: [
            call(0, 'fetch', 'web_fetch', {
              url: 'https://evidence.test/guide',
              activitySummary: 'Check the official result in the guide',
            }),
            call(1, 'ui', 'render_intelligent_ui', { version: 1, nodes: [node] }),
          ],
        });
      }
      if (providerRequests === 2) {
        assert.ok(body.tools.some((tool) => tool.function.name === 'patch_intelligent_ui'));
        const fetched = body.messages.find(
          (message) => message.role === 'tool' && message.tool_call_id === 'fetch',
        );
        assert.match(fetched.content, /Source ID: source-1/);
        return response({
          content: 'The official result is 42.\n\n',
          tool_calls: [
            call(0, 'cite', 'cite_sources', {
              claims: [{ quote: 'The official result is 42.', sourceIds: ['source-1'] }],
            }),
            call(1, 'patch', 'patch_intelligent_ui', {
              surfaceId: 'ui',
              revision: 0,
              operations: [{ op: 'patch', nodeId: 'panel', props: { title: 'Confirmed result' } }],
            }),
          ],
        });
      }
      const patched = body.messages.find(
        (message) => message.role === 'tool' && message.tool_call_id === 'patch',
      );
      assert.match(patched.content, /revision 1/);
      return response({ content: 'The source supports the result.' }, 'stop');
    };
    try {
      await runChatStreamPipeline({
        req,
        res,
        prep: {
          payload: {
            messages,
            provider: {
              url: 'https://provider.example/v1',
              keyPlaintext: 'test',
              model: 'test-model',
            },
            mode: 'chat',
            maxTokens: 512,
          },
        },
        sessionIdFromQuery: null,
        projectIdFromBody: null,
        turnId: null,
      });
    } finally {
      dns.default.lookup = lookup;
    }
    const { reduceTurnEvent } = await import('../../packages/core/src/turnRuntime.js');
    const events = frames
      .filter((text) => text.startsWith('event: turn_event'))
      .map((text) => JSON.parse(text.split('data: ')[1]));
    const runtime = events.reduce(reduceTurnEvent, null);
    assert.equal(providerRequests, 3);
    const use = frames.find((text) => text.startsWith('event: tool_use'));
    const [fetchCall] = JSON.parse(use.split('data: ')[1]);
    assert.equal(fetchCall.summary, 'Check the official result in the guide');
    assert.equal(fetchCall.input.activitySummary, undefined);
    assert.equal(runtime.lifecycle, 'done');
    assert.equal(runtime.sources[0].url, 'https://evidence.test/guide');
    assert.equal(runtime.claims[0].quote, 'The official result is 42.');
    assert.equal(runtime.citations[0].sourceId, runtime.sources[0].id);
    assert.equal(runtime.uiSurfaces[0].revision, 1);
    assert.equal(runtime.uiSurfaces[0].nodes[0].title, 'Confirmed result');
    assert.ok(frames.some((text) => text.includes('The source supports the result.')));
    assert.equal(
      frames.some((frame) => frame.includes('"status":"failed"')),
      false,
    );
    assert.deepEqual(
      events.map((event) => event.seq),
      events.map((_, index) => index + 1),
    );
  },
);

test(
  'citation retry drops only an exact duplicate paragraph and preserves new prose and claim offsets',
  { timeout: 15000 },
  async () => {
    const dns = await import('node:dns/promises');
    const lookup = dns.default.lookup;
    const frames = [];
    const req = new EventEmitter();
    req.app = { locals: {} };
    const messages = [
      { role: 'system', content: 'Base' },
      { role: 'user', content: 'Check the official result.' },
    ];
    req.body = { messages };
    const res = new EventEmitter();
    res.writeHead = () => res;
    res.setHeader = () => res;
    res.getHeader = () => undefined;
    res.flushHeaders = () => {};
    res.write = (text) => {
      frames.push(text);
      return true;
    };
    res.end = () => {
      res.writableEnded = true;
      res.emit('finish');
    };
    const originalAnswer = 'The official result is 42.\n\n';
    const continuation = 'That is the result measured in the official trial.\n\n';
    const postCitationAnswer = 'A post-citation rewrite that must never reach the user.\n\n';
    let providerRequests = 0;
    const call = (index, id, name, args) => ({
      index,
      id,
      type: 'function',
      function: { name, arguments: JSON.stringify(args) },
    });
    const response = (delta, reason = 'tool_calls') =>
      new Response(
        frame({ choices: [{ delta }] }) +
          frame({ choices: [{ delta: {}, finish_reason: reason }] }) +
          'data: [DONE]\n\n',
        { headers: { 'Content-Type': 'text/event-stream' } },
      );
    dns.default.lookup = async () => [{ address: '8.8.8.8', family: 4 }];
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('evidence.test'))
        return new Response('The official evidence page says 42.', {
          headers: { 'Content-Type': 'text/plain' },
        });
      providerRequests++;
      const body = JSON.parse(init.body);
      if (providerRequests === 1) {
        return response({
          tool_calls: [call(0, 'fetch', 'web_fetch', { url: 'https://evidence.test/guide' })],
        });
      }
      if (providerRequests === 2) {
        return response({
          content: originalAnswer,
          tool_calls: [
            call(0, 'cite-bad', 'cite_sources', {
              claims: [
                {
                  quote: 'The official evidence page says 42.',
                  sourceIds: ['source-1'],
                },
              ],
            }),
          ],
        });
      }
      if (providerRequests === 3) {
        const correction = body.messages.find(
          (message) => message.role === 'tool' && message.tool_call_id === 'cite-bad',
        );
        assert.match(correction.content, /\[retryable: yes\]/);
        assert.match(correction.content, /The quote must come from your own answer prose/);
        assert.match(correction.content, /never text copied from a source page or search snippet/);
        return new Response(
          frame({ choices: [{ delta: { content: originalAnswer.slice(0, 14) } }] }) +
            frame({
              choices: [
                {
                  delta: {
                    content: originalAnswer.slice(14) + continuation,
                    tool_calls: [
                      call(0, 'cite-good', 'cite_sources', {
                        claims: [{ quote: 'The official result is 42.', sourceIds: ['source-1'] }],
                      }),
                    ],
                  },
                  finish_reason: 'tool_calls',
                },
              ],
            }) +
            'data: [DONE]\n\n',
        );
      }
      const retriedAssistant = body.messages.find((message) =>
        message.tool_calls?.some((toolCall) => toolCall.id === 'cite-good'),
      );
      assert.equal(retriedAssistant.content, continuation);
      const completedCitation = body.messages.find(
        (message) => message.role === 'tool' && message.tool_call_id === 'cite-good',
      );
      assert.match(completedCitation.content, /If no work remains, finish without more prose/);
      return response({ content: postCitationAnswer }, 'stop');
    };
    try {
      await runChatStreamPipeline({
        req,
        res,
        prep: {
          payload: {
            messages,
            provider: {
              url: 'https://provider.example/v1',
              keyPlaintext: 'test',
              model: 'test-model',
            },
            mode: 'chat',
            maxTokens: 512,
          },
        },
        sessionIdFromQuery: null,
        projectIdFromBody: null,
        turnId: null,
      });
    } finally {
      dns.default.lookup = lookup;
    }
    const content = frames
      .filter((text) => text.startsWith('data: {"choices"'))
      .map((text) => JSON.parse(text.slice(5).trim()).choices?.[0]?.delta?.content || '')
      .join('');
    assert.equal(providerRequests, 4);
    assert.equal(content, originalAnswer + continuation);
    assert.equal(content.includes(postCitationAnswer), false);
    const { reduceTurnEvent } = await import('../../packages/core/src/turnRuntime.js');
    const events = frames
      .filter((text) => text.startsWith('event: turn_event'))
      .map((text) => JSON.parse(text.split('data: ')[1]));
    const runtime = events.reduce(reduceTurnEvent, null);
    assert.equal(runtime.lifecycle, 'done');
    assert.equal(runtime.claims[0].quote, 'The official result is 42.');
    assert.equal(runtime.claims[0].start, 0);
    assert.equal(runtime.citations[0].sourceId, runtime.sources[0].id);
  },
);

for (const [draft, stopBeforeRecovery] of [
  ['', false],
  ['One moment.\n\n', false],
  ['The measured result is 4\n\n', false],
  ['', true],
]) {
  test(
    `an unbound citation never hides the answer (draft characters: ${draft.trim().length}, needs repair: ${stopBeforeRecovery})`,
    { timeout: 15000 },
    async () => {
      const dns = await import('node:dns/promises');
      const lookup = dns.default.lookup;
      const frames = [];
      const requests = [];
      let fetches = 0;
      const req = new EventEmitter();
      req.app = { locals: {} };
      const messages = [{ role: 'user', content: 'Check the official result.' }];
      req.body = { messages };
      const res = new EventEmitter();
      res.writeHead = res.setHeader = () => res;
      res.getHeader = () => undefined;
      res.flushHeaders = () => {};
      res.write = (text) => frames.push(text);
      res.end = () => {
        res.writableEnded = true;
        res.emit('finish');
      };
      const call = (id, name, args) => ({
        index: 0,
        id,
        type: 'function',
        function: { name, arguments: JSON.stringify(args) },
      });
      const progress = 'I will check.\n\n';
      const answer = 'The measured result is 42.';
      dns.default.lookup = async () => [{ address: '8.8.8.8', family: 4 }];
      globalThis.fetch = async (url, init) => {
        if (String(url) === 'https://evidence.test/guide') {
          fetches++;
          return new Response('The official evidence page says 42.', {
            headers: { 'Content-Type': 'text/plain' },
          });
        }
        assert.equal(String(url), 'https://provider.example/v1/chat/completions');
        requests.push(JSON.parse(init.body));
        const hop = requests.length;
        const delta =
          hop === 1
            ? {
                content: progress,
                tool_calls: [call('fetch', 'web_fetch', { url: 'https://evidence.test/guide' })],
              }
            : hop === 2
              ? {
                  content: draft,
                  tool_calls: [
                    call('cite-bad', 'cite_sources', {
                      claims: [{ quote: answer, sourceIds: ['source-1'] }],
                    }),
                  ],
                }
              : { content: hop === 3 && stopBeforeRecovery ? '' : answer };
        return new Response(
          frame({ choices: [{ delta, finish_reason: hop < 3 ? 'tool_calls' : 'stop' }] }) +
            'data: [DONE]\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } },
        );
      };
      try {
        await runChatStreamPipeline({
          req,
          res,
          prep: {
            payload: {
              messages,
              provider: { url: 'https://provider.example/v1', keyPlaintext: 'test', model: 'test' },
              mode: 'chat',
              maxTokens: 512,
            },
          },
          sessionIdFromQuery: null,
          projectIdFromBody: null,
          turnId: null,
        });
      } finally {
        dns.default.lookup = lookup;
      }
      const content = frames
        .filter((text) => text.startsWith('data: {"choices"'))
        .map((text) => JSON.parse(text.slice(5).trim()).choices?.[0]?.delta?.content || '')
        .join('');
      assert.equal(content, progress + draft + answer);
      assert.equal(fetches, 1);
      assert.equal(requests.length, stopBeforeRecovery ? 4 : 3);
      if (stopBeforeRecovery) {
        assert.equal(requests[3].tool_choice, 'none');
        assert.equal(JSON.stringify(requests[3].tools), JSON.stringify(requests[0].tools));
      }
      assert.equal(frames.filter((text) => text.includes('data: [DONE]')).length, 1);
      assert.ok(frames.some((text) => text.includes('"type":"turn.done","phase":"done"')));
      assert.ok(
        frames.some((text) => text.includes('"id":"cite-bad"') && text.includes('"ok":false')),
      );
    },
  );
}

test(
  'an upstream completion with reasoning but no answer ends as one explicit failure',
  { timeout: 5000 },
  async () => {
    const req = new EventEmitter();
    req.app = { locals: {} };
    const messages = [{ role: 'user', content: 'What is 2 + 2?' }];
    req.body = { messages };
    req.headers = { 'accept-language': 'zh-CN' };
    const res = new EventEmitter();
    const frames = [];
    res.writeHead = () => res;
    res.setHeader = () => res;
    res.getHeader = () => undefined;
    res.flushHeaders = () => {};
    res.write = (data) => frames.push(data);
    res.end = () => {
      res.writableEnded = true;
      res.emit('finish');
      res.emit('close');
    };
    globalThis.fetch = async () => {
      req.emit('close'); // Request input ended, but the response is still open.
      return new Response(
        frame({
          choices: [{ delta: { reasoning_content: 'Thinking' }, finish_reason: 'length' }],
        }) + 'data: [DONE]\n\n',
      );
    };
    await runChatStreamPipeline({
      req,
      res,
      prep: {
        payload: {
          messages,
          provider: {
            url: 'https://provider.example/v1',
            keyPlaintext: 'test',
            model: 'test-model',
          },
          mode: 'chat',
        },
      },
      sessionIdFromQuery: null,
      projectIdFromBody: null,
      turnId: null,
    });
    assert.ok(frames.some((data) => data.includes('reasoning_content')));
    assert.equal(frames.filter((data) => data.startsWith('event: error')).length, 1);
    assert.equal(frames.filter((data) => data.startsWith('data: [DONE]')).length, 1);
    assert.ok(frames.some((data) => data.includes('CHAT_NO_ANSWER') && data.includes('请重试')));
    assert.equal(req.app.locals.sseCount, 0);
  },
);

test('a rejected tool after progress prose still requires a real answer', async () => {
  const req = new EventEmitter();
  req.app = { locals: {} };
  const messages = [{ role: 'user', content: 'What is 2 + 2?' }];
  req.body = { messages };
  const res = new EventEmitter();
  const frames = [];
  res.writeHead = () => res;
  res.setHeader = () => res;
  res.getHeader = () => undefined;
  res.flushHeaders = () => {};
  res.write = (data) => frames.push(data);
  res.end = () => {
    res.writableEnded = true;
    res.emit('finish');
    res.emit('close');
  };
  const requests = [];
  globalThis.fetch = async (_url, init) => {
    requests.push(JSON.parse(init.body));
    const hop = requests.length;
    const delta = hop === 1
      ? {
          content: 'I will check that.',
          tool_calls: [{ index: 0, id: 'unknown-call', type: 'function', function: {
            name: 'unregistered_operation', arguments: '{}',
          } }],
        }
      : hop === 2 ? {} : { content: 'The answer is 4.' };
    return new Response(frame({ choices: [{ delta, finish_reason: hop === 1 ? 'tool_calls' : 'stop' }] }) +
      'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
  };
  await runChatStreamPipeline({
    req, res,
    prep: { payload: {
      messages,
      provider: { url: 'https://provider.example/v1', keyPlaintext: 'test', model: 'test-model' },
      mode: 'chat', maxTokens: 512,
    } },
    sessionIdFromQuery: null, projectIdFromBody: null, turnId: null,
  });
  assert.ok(frames.some((data) => data.includes('unknown-call') && data.includes('unknown_tool')));
  assert.equal(requests.length, 3);
  assert.equal(requests[2].tool_choice, 'none');
  assert.ok(frames.some((data) => data.includes('The answer is 4.')));
  assert.ok(frames.some((data) => data.includes('"type":"turn.done","phase":"done"')));
  assert.equal(frames.filter((data) => data.startsWith('event: error')).length, 0);
  assert.equal(frames.filter((data) => data.startsWith('data: [DONE]')).length, 1);
});

test(
  'a watchdog abort reports timeout and closes a still-connected stream',
  { timeout: 5000 },
  async () => {
    const req = new EventEmitter();
    req.app = { locals: {} };
    const messages = [{ role: 'user', content: 'What is 2 + 2?' }];
    req.body = { messages };
    const res = new EventEmitter();
    const frames = [];
    res.writeHead = () => res;
    res.setHeader = () => res;
    res.getHeader = () => undefined;
    res.flushHeaders = () => {};
    res.write = (data) => frames.push(data);
    res.end = () => {
      res.writableEnded = true;
      res.emit('finish');
      res.emit('close');
    };
    const execution = new AbortController();
    globalThis.fetch = async (_url, { signal }) => {
      execution.abort('turn_idle_timeout');
      signal.throwIfAborted();
    };
    await runChatStreamPipeline({
      req,
      res,
      prep: {
        payload: {
          messages,
          provider: {
            url: 'https://provider.example/v1',
            keyPlaintext: 'test',
            model: 'test-model',
          },
          mode: 'chat',
        },
      },
      sessionIdFromQuery: null,
      projectIdFromBody: null,
      turnId: null,
      executionSignal: execution.signal,
    });
    assert.ok(
      frames.some((data) => data.startsWith('event: error') && data.includes('TURN_IDLE_TIMEOUT')),
    );
    assert.equal(res.writableEnded, true);
  },
);

for (const scenario of ['same ID', 'distinct IDs', 'refusal']) {
  test(`visual validation retry: ${scenario}`, { timeout: 10000 }, async () => {
    const frames = [];
    const req = new EventEmitter();
    req.app = { locals: {} };
    const messages = [{ role: 'user', content: 'Plot a line chart for x=[0,1,3], y=[1,3,7].' }];
    req.body = { messages };
    const res = new EventEmitter();
    res.writeHead = () => res;
    res.setHeader = () => res;
    res.getHeader = () => undefined;
    res.flushHeaders = () => {};
    res.write = (value) => frames.push(value);
    res.end = () => {
      res.writableEnded = true;
      res.emit('finish');
    };

    const data = { name: 'measurements', data: [1, 3, 7] };
    const valid = (invalid) => ({
      nodes: [{
        id: 'curve', type: 'visualization', template: 'line',
        title: 'Synthetic measurements', accessibilitySummary: 'The measured values rise.',
        payload: {
          categories: ['0', '1', '3'], series: [invalid ? { ...data, data: [null, null, null] } : data],
        },
      }],
    });
    const reply = (id, invalid, reason = 'tool_calls', content) => new Response(
      frame({ choices: [{
        delta: { ...(content && { content }), tool_calls: [{
          index: 0, id, type: 'function',
          function: { name: 'render_intelligent_ui', arguments: JSON.stringify(valid(invalid)) },
        }] },
        finish_reason: reason,
      }] }) + 'data: [DONE]\n\n',
    );
    const requests = [];
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), 'https://provider.example/v1/chat/completions');
      const body = JSON.parse(init.body);
      requests.push(body);
      if (requests.length === 1) {
        return scenario === 'refusal'
          ? reply('slot-0', false, 'content_filter', 'I cannot make a chart.')
          : reply('slot-0', true);
      }
      if (requests.length === 2) return reply(scenario === 'distinct IDs' ? 'slot-1' : 'slot-0', false);
      assert.equal(requests.length, 3, 'recovery adds no further provider requests');
      return new Response(frame({
        choices: [{ delta: { content: 'The third value is 7.' }, finish_reason: 'stop' }],
      }) + 'data: [DONE]\n\n');
    };
    await runChatStreamPipeline({
      req, res,
      prep: { payload: {
        messages, provider: { url: 'https://provider.example/v1', keyPlaintext: 'fixture', model: 'test' },
        mode: 'chat',
      } },
      sessionIdFromQuery: null, projectIdFromBody: null, turnId: null,
    });
    const events = frames
      .filter((text) => text.startsWith('event: turn_event'))
      .map((text) => JSON.parse(text.split('data: ')[1]));
    const commits = events.filter((event) => event.type === 'ui.commit');
    const { reduceTurnEvent } = await import('../../packages/core/src/turnRuntime.js');
    const runtime = events.reduce(reduceTurnEvent, null);
    assert.equal(runtime.lifecycle, 'done');
    assert.ok(requests[0].tools.some((tool) => tool.function.name === 'render_intelligent_ui'));
    assert.equal(frames.some((text) => text.startsWith('event: error')), false);
    if (scenario === 'refusal') {
      assert.equal(requests.length, 1);
      assert.equal(commits.length, 0);
      assert.equal(runtime.uiSurfaces.filter((surface) => surface.phase === 'committed').length, 0);
      assert.ok(frames.some((text) => text.includes('I cannot make a chart.')));
      return;
    }
    assert.equal(requests.length, 3);
    assert.match(requests[1].messages.find((message) => message.role === 'tool').content, /retryable: yes/);
    const rejected = events.find((event) => event.type === 'ui.abort');
    assert.equal(rejected.surfaceId, 'slot-0');
    assert.equal(commits.length, 1, 'the valid retry must actually produce a committed chart');
    assert.notEqual(commits[0].surfaceId, rejected.surfaceId);
    assert.deepEqual(commits[0].nodes[0].payload.series[0].data, [1, 3, 7]);
    const results = requests[2].messages.filter((message) => message.role === 'tool');
    const historyIds = requests[2].messages.flatMap((message) =>
      message.tool_calls?.map((call) => call.id) || [],
    );
    assert.deepEqual(results.map((message) => message.tool_call_id), historyIds);
    assert.deepEqual(historyIds, [rejected.surfaceId, commits[0].surfaceId]);
    assert.deepEqual(
      runtime.uiSurfaces.filter((surface) => surface.phase === 'committed').map((surface) => surface.id),
      [commits[0].surfaceId],
    );
  });
}

test(
  'the system prompt and tools array are byte-identical across hops and no note rides the tail when nothing changed',
  { timeout: 15000 },
  async () => {
    const requests = [];
    const frames = [];
    const encoder = new TextEncoder();
    const stream = (text) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(text));
            controller.close();
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      );
    const req = new EventEmitter();
    req.app = { locals: {} };
    const messages = [
      { role: 'system', content: 'Base' },
      { role: 'user', content: 'Look up the ode demonstration contract.' },
    ];
    req.body = { messages };
    const res = new EventEmitter();
    res.writeHead = () => res;
    res.setHeader = () => res;
    res.getHeader = () => undefined;
    res.flushHeaders = () => {};
    res.write = (text) => {
      frames.push(text);
      return true;
    };
    res.end = () => {
      res.writableEnded = true;
      res.emit('finish');
    };
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      if (requests.length === 1) {
        return stream(
          frame({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'contract-lookup',
                      type: 'function',
                      function: {
                        name: 'get_ui_contract',
                        arguments: '{"kind":"demonstration","section":"index"}',
                      },
                    },
                  ],
                },
              },
            ],
          }) +
            frame({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }) +
            'data: [DONE]\n\n',
        );
      }
      return stream(
        frame({ choices: [{ delta: { content: 'The contract covers these sections.' } }] }) +
          frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }) +
          'data: [DONE]\n\n',
      );
    };
    await runChatStreamPipeline({
      req,
      res,
      prep: {
        payload: {
          messages,
          provider: {
            url: 'https://provider.example/v1',
            keyPlaintext: 'test',
            model: 'test-model',
          },
          mode: 'chat',
          maxTokens: 256,
        },
      },
      sessionIdFromQuery: null,
      projectIdFromBody: null,
      turnId: null,
    });

    assert.equal(requests.length, 2);
    const [hopOne, hopTwo] = requests;
    /* The cache contract at integration level: byte-identical system prompts
       and byte-identical tools arrays across hops, so the upstream cache
       divergence point never moves ahead of the conversation. The wire
       surface is frozen at the first tools-on hop — mid-turn unlocks
       (patch_intelligent_ui) and withdrawals must not disturb it. */
    assert.equal(hopTwo.messages[0].content, hopOne.messages[0].content);
    assert.equal(JSON.stringify(hopTwo.tools), JSON.stringify(hopOne.tools));
    assert.doesNotMatch(hopOne.messages[0].content, /Server turn note/);
    assert.doesNotMatch(hopTwo.messages[0].content, /Server turn note/);

    /* Hop one ends on the user question — no note. Nothing is withdrawn and
       no calls were dropped on hop two either, so the mutable tail note does
       not render at all: per-hop state is only attached when it exists. */
    const hopOneLast = hopOne.messages[hopOne.messages.length - 1];
    assert.equal(hopOneLast.role, 'user');
    const hopTwoLast = hopTwo.messages[hopTwo.messages.length - 1];
    assert.equal(hopTwoLast.role, 'tool');
    assert.doesNotMatch(hopTwoLast.content, /Server turn note/);
    assert.equal(frames.some((text) => text.startsWith('event: error')), false);
  },
);
