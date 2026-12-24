import test, { after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { runChatStreamPipeline } from '../src/routes/chat/pipeline/runChatStreamPipeline.js';
import { shutdownPubsub } from '../src/lib/pubsub.js';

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
  'inline sui fence in the answer stream becomes progressive surface events and commits',
  { timeout: 15000 },
  async () => {
    const jsx =
      'const [q, setQ] = useState(10)\n' +
      '<panel title="RLC">\n' +
      '<slider bind={q} label="Q" min={1} max={20}/>\n' +
      '<metric label="Q" value="{q}"/>\n' +
      '</panel>';
    const answer =
      'Let me show the resonance circuit.\n\n```sui\n' + jsx + '\n```\n\nThe slider above sets Q.';
    const frames = [];
    const req = new EventEmitter();
    req.app = { locals: {} };
    const messages = [
      { role: 'system', content: 'Base' },
      { role: 'user', content: 'Explain the resonance circuit interactively.' },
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
    globalThis.fetch = async () =>
      new Response(
        // Chunked small deltas mimic a real provider stream.
        Array.from({ length: Math.ceil(answer.length / 12) }, (_, i) =>
          frame({ choices: [{ delta: { content: answer.slice(i * 12, i * 12 + 12) } }] }),
        ).join('') +
          frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }) +
          'data: [DONE]\n\n',
        { headers: { 'Content-Type': 'text/event-stream' } },
      );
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
          maxTokens: 2048,
        },
      },
      sessionIdFromQuery: null,
      projectIdFromBody: null,
      turnId: null,
    });
    const events = frames
      .filter((text) => text.startsWith('event: turn_event'))
      .map((text) => JSON.parse(text.split('data: ')[1]));

    const begin = events.find((event) => event.type === 'ui.begin');
    assert.ok(begin, 'the fence must raise a ui.begin event');
    assert.equal(begin.origin, 'inline');
    assert.equal(begin.textOffset, answer.indexOf('```sui'));

    const addedTypes = events.filter((event) => event.type === 'ui.add').map((e) => e.node.type);
    assert.ok(addedTypes.includes('panel'), 'the panel streams progressively');
    assert.ok(addedTypes.includes('slider'), 'the slider streams progressively');

    const commit = events.find((event) => event.type === 'ui.commit');
    assert.ok(commit, 'a validated inline program must commit');
    assert.ok(commit.nodes.some((node) => node.type === 'metric'));
    assert.equal(events.at(-1).type, 'turn.done');

    // The raw fence stays in the answer text for replay fidelity.
    const streamedText = frames
      .filter((text) => text.startsWith('data:') && text.includes('"content"'))
      .map((text) => {
        try {
          return JSON.parse(text.slice(5).trim()).content ?? JSON.parse(text.slice(5).trim()).delta;
        } catch {
          return '';
        }
      })
      .join('');
    assert.ok(
      frames.some((text) => text.includes('```sui') || text.includes('\\n```sui')),
      'the fence source remains in the streamed text',
    );
  },
);

test(
  'INTELLIGENT_UI_INLINE=0 disables the inline scanner',
  { timeout: 15000 },
  async () => {
    process.env.INTELLIGENT_UI_INLINE = '0';
    try {
      const answer = 'Prose.\n\n```sui\n<panel title="A">\n</panel>\n```\n';
      const frames = [];
      const req = new EventEmitter();
      req.app = { locals: {} };
      req.body = { messages: [{ role: 'user', content: 'hi' }] };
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
      globalThis.fetch = async () =>
        new Response(
          frame({ choices: [{ delta: { content: answer } }] }) +
            frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }) +
            'data: [DONE]\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } },
        );
      await runChatStreamPipeline({
        req,
        res,
        prep: {
          payload: {
            messages: [{ role: 'user', content: 'hi' }],
            provider: {
              url: 'https://provider.example/v1',
              keyPlaintext: 'test',
              model: 'test-model',
            },
            mode: 'chat',
            maxTokens: 2048,
          },
        },
        sessionIdFromQuery: null,
        projectIdFromBody: null,
        turnId: null,
      });
      const events = frames
        .filter((text) => text.startsWith('event: turn_event'))
        .map((text) => JSON.parse(text.split('data: ')[1]));
      assert.equal(
        events.filter((event) => event.type === 'ui.begin').length,
        0,
        'no surface events when disabled',
      );
    } finally {
      delete process.env.INTELLIGENT_UI_INLINE;
    }
  },
);
