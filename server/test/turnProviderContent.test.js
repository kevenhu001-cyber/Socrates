import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { runChatStreamPipeline } from '../src/routes/chat/pipeline/runChatStreamPipeline.js';
import { shutdownPubsub } from '../src/lib/pubsub.js';
import { listen } from './_http.js';

after(async () => {
  await shutdownPubsub();
  const { stopContentExtractorPool } =
    await import('../src/services/embeddings/contentExtractor.js');
  await stopContentExtractorPool();
});

const evidenceUrl = 'https://evidence.test/measurement';
const frame = (value) => 'data: ' + JSON.stringify(value) + '\n\n';
const wire = (res, chunks, finish) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (const delta of chunks) res.write(frame({ choices: [{ delta }] }));
  res.end(frame({ choices: [{ delta: {}, finish_reason: finish }] }) + 'data: [DONE]\n\n');
};
const fetchTool = {
  index: 0,
  id: 'read-probe',
  type: 'function',
  function: { name: 'web_fetch', arguments: JSON.stringify({ url: evidenceUrl }) },
};

async function run(t, finalChunks, finish = 'stop', continuation = []) {
  const messages = [{ role: 'user', content: 'Check the measurement from this reading.' }];
  const requests = [];
  let reads = 0;
  let pipelineError;
  const provider = await listen(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
      res.writeHead(404).end();
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    if (requests.length === 1) wire(res, [{ tool_calls: [fetchTool] }], 'tool_calls');
    else if (requests.length === 2) wire(res, finalChunks, finish);
    else if (requests.length === 3 && continuation.length) wire(res, continuation, 'stop');
    else wire(res, [], 'length');
  });
  t.after(() => provider.close());
  const app = await listen((req, res) => {
    req.app = { locals: {} };
    req.body = { messages };
    void runChatStreamPipeline({
      req,
      res,
      prep: {
        payload: {
          messages,
          provider: {
            url: provider.url + '/v1',
            keyPlaintext: 'fixture-only',
            model: 'test-model',
          },
          mode: 'chat',
          maxTokens: 128,
        },
      },
      sessionIdFromQuery: null,
      projectIdFromBody: null,
      turnId: null,
    }).catch((err) => {
      pipelineError = err;
      res.end();
    });
  });
  t.after(() => app.close());
  const fetch = globalThis.fetch;
  t.mock.method(dns, 'lookup', async () => [{ address: '8.8.8.8', family: 4 }]);
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url) === evidenceUrl) {
      reads += 1;
      return new Response('The measurement is 42 ohms.', {
        headers: { 'Content-Type': 'text/plain' },
      });
    }
    // Both SSE legs use real HTTP sockets; no address outside loopback is dialled.
    assert.ok(
      [provider.url + '/v1/chat/completions', app.url + '/api/v2/chat/stream'].includes(
        String(url),
      ),
    );
    return fetch(url, init);
  });
  const response = await globalThis.fetch(app.url + '/api/v2/chat/stream', { method: 'POST' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'text/event-stream; charset=utf-8');
  const raw = await response.text();
  assert.ifError(pipelineError);
  assert.doesNotMatch(raw, /PRIVATE_NOT_ANSWER|THOUGHT_NOT_ANSWER|NOT_TYPED_REPLY_TEXT|data:image/);
  const frames = raw.split('\n\n');
  assert.equal(reads, 1, 'only the requested tool runs, never replayed');
  assert.match(
    requests[1].messages.find((message) => message.tool_call_id === 'read-probe').content,
    /The measurement is 42 ohms/,
    'the provider already has the successful tool output',
  );
  const toolResults = frames
    .filter((chunk) => chunk.startsWith('event: tool_result'))
    .map((chunk) => JSON.parse(chunk.split('data: ')[1]));
  assert.equal(toolResults.length, 1);
  assert.equal(toolResults[0].status, 'completed');
  const answer = frames
    .filter((chunk) => chunk.startsWith('data: {"choices"'))
    .map((chunk) => JSON.parse(chunk.slice(5).trim()).choices[0]?.delta?.content || '')
    .join('');
  const errors = frames.filter((chunk) => chunk.startsWith('event: error'));
  assert.equal(frames.filter((chunk) => chunk.startsWith('data: [DONE]')).length, 1);
  return { answer, errors, requests };
}

const reasoning = { type: 'reasoning', summary: ['PRIVATE_NOT_ANSWER'] };
const thought = { type: 'text', text: 'THOUGHT_NOT_ANSWER', thought: true };
const image = { type: 'image_url', image_url: { url: 'data:image/png;base64,FAKE' } };
const refusal = { type: 'refusal', refusal: 'NOT_TYPED_REPLY_TEXT' };
const text = (value) => ({ type: 'text', text: value });

test('the typed final reply after web_fetch is surfaced without another call', async (t) => {
  const { answer, errors, requests } = await run(t, [
    { content: [reasoning, thought, text('测得电阻为 '), image] },
    { content: [null, text('42 Ω'), refusal, text('。')] },
  ]);
  assert.equal(answer, '测得电阻为 42 Ω。');
  assert.deepEqual(errors, []);
  assert.equal(requests.length, 2);
});

test('typed and ordinary compatibility deltas maintain their original order', async (t) => {
  const { answer, errors, requests } = await run(t, [
    { content: 'Measurement:\n\n' },
    { content: [text('42'), reasoning, text(' ohms')] },
    { content: '.\n' },
  ]);
  assert.equal(answer, 'Measurement:\n\n42 ohms.\n');
  assert.deepEqual(errors, []);
  assert.equal(requests.length, 2);
});

test('non-answer blocks at the output limit stay hidden and do not change bounded recovery', async (t) => {
  const { answer, errors, requests } = await run(
    t,
    [{ content: [reasoning, thought, image, refusal] }],
    'length',
  );
  assert.equal(answer, '');
  assert.equal(errors.length, 1);
  assert.match(errors[0], /CHAT_NO_ANSWER/);
  assert.equal(requests.length, 3);
  assert.equal(requests[2].tool_choice, 'none');
  assert.equal(JSON.stringify(requests[2].tools), JSON.stringify(requests[0].tools));
});

test('output-length continuation includes typed partial prose without replaying the tool', async (t) => {
  const partial = 'The observed resistance ';
  const { answer, errors, requests } = await run(t, [{ content: [text(partial)] }], 'length', [
    { content: [text('is 42 Ω.')] },
  ]);
  assert.equal(answer, partial + 'is 42 Ω.');
  assert.deepEqual(errors, []);
  assert.equal(requests.length, 3);
  assert.equal(requests[2].tool_choice, 'none');
  assert.equal(JSON.stringify(requests[2].tools), JSON.stringify(requests[0].tools));
  assert.deepEqual(requests[2].messages.at(-2), { role: 'assistant', content: partial });
  assert.match(requests[2].messages.at(-1).content, /cut off at the output token limit/);
});
