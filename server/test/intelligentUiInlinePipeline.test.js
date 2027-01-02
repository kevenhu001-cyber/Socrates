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

for (const [name, answer] of [
  ['JSON', '```sui\n' + JSON.stringify({
    version: 1, nodes: [{ id: 'power', type: 'chart', kind: 'line', title: 'Bus power measurements (MW)',
      points: [
        {label:'08:00',value:12},{label:'09:00',value:null},{label:'10:00',value:0},
        {label:'11:00',value:''},{label:'12:00',value:18},
      ],
    }],
  }) + '\n```\n'],
  ['JSX', '```sui\n<chart title="Bus power measurements (MW)" kind="line" points={[["08:00",12],["09:00",null],["10:00",0],["11:00",null],["12:00",18]]}/>\n```\n'],
]) {
  test(`inline ${name} chart commits gaps rather than false zeroes`, { timeout: 15000 }, async () => {
    let requests = 0;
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
    globalThis.fetch = async () => {
      requests++;
      return new Response(
        // Chunked small deltas mimic a real provider stream.
        Array.from({ length: Math.ceil(answer.length / 12) }, (_, i) =>
          frame({ choices: [{ delta: { content: answer.slice(i * 12, i * 12 + 12) } }] }),
        ).join('') +
          frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }) +
          'data: [DONE]\n\n',
        { headers: { 'Content-Type': 'text/event-stream' } },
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


    const commit = events.find(event => event.type === 'ui.commit');
    assert.ok(commit);
    assert.equal(requests, 1);
    assert.ok(!events.some(event => event.type === 'ui.abort'));
    const chart = commit.nodes.find(node => node.type === 'chart');
    assert.deepEqual(chart.points.map(point => point.value), [12,null,0,null,18]);
    assert.deepEqual(chart.points.map(point => point.label), ['08:00','09:00','10:00','11:00','12:00']);
    assert.equal(events.at(-1).phase, 'done');
  });
}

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


for (const { name, answer, rescue, expectedRequests, shouldFail, photo, webSearch, aborted, continued } of [
  {
    name: 'empty inline fence needs a readable rescue',
    answer: '```sui\n<panel/>\n```\n',
    rescue: 'A resonance circuit stores and exchanges energy.',
    expectedRequests: 2,
    shouldFail: false,
  },
  {
    name: 'silent rescue after empty inline fence stays failed',
    answer: '```sui\n<panel/>\n```\n',
    rescue: '',
    expectedRequests: 2,
    shouldFail: true,
  },
  {
    name: 'invalid closed inline program needs a readable alternative',
    answer: '```sui\n<panel><slider bind={missing} min={1} max={10}/></panel>\n```\n',
    rescue: 'A resonance circuit stores and exchanges energy.',
    expectedRequests: 2,
    shouldFail: false,
    aborted: true,
  },
  {
    name: 'silent recovery after invalid closed program stays failed',
    answer: '```sui\n<panel><slider bind={missing} min={1} max={10}/></panel>\n```\n',
    rescue: '',
    expectedRequests: 2,
    shouldFail: true,
    aborted: true,
  },
  {
    name: 'legacy JSONL fallback remains readable after an aborted inline attempt',
    answer: '```sui\n{"id":"legacy","type":"text","text":"Resonance exchanges energy."}\n{"id":"second","type":"text","text":"Energy is conserved."}\n```\n',
    rescue: '',
    expectedRequests: 1,
    shouldFail: false,
    aborted: true,
  },
  {
    name: 'title-only inline result needs no extra hop',
    answer: '```sui\n<panel title="RLC"/>\n```\n',
    rescue: '',
    expectedRequests: 1,
    shouldFail: false,
  },
  {
    name: 'unavailable inline photo needs a readable alternative',
    answer: '```sui\n<image query="resonance circuit"/>\n```\n',
    rescue: 'No matching image was available. A resonance circuit stores and exchanges energy.',
    expectedRequests: 2,
    shouldFail: false,
    photo: 'empty',
  },
  {
    name: 'a disabled photo query cannot be reported as a successful answer',
    answer: '```sui\n<image query="disabled circuit"/>\n```\n',
    rescue: '',
    expectedRequests: 2,
    shouldFail: true,
    photo: 'disabled',
    webSearch: false,
  },
  {
    name: 'a delayed successful inline photo finishes without unnecessary recovery',
    answer: '```sui\n<image query="RLC diagram"/>\n```\n',
    rescue: '',
    expectedRequests: 1,
    shouldFail: false,
    photo: 'found',
  },
  {
    name: 'a failed image does not discard useful sibling content',
    answer:
      '```sui\n<panel><text>Resonance exchanges energy.</text><image query="mixed circuit"/></panel>\n```\n',
    rescue: '',
    expectedRequests: 1,
    shouldFail: false,
    photo: 'empty',
  },
  {
    name: 'unclosed meaningful inline result keeps salvage',
    answer: '```sui\n<panel title="RLC"/>',
    rescue: '',
    expectedRequests: 1,
    shouldFail: false,
  },
  {
    name: 'a truncated inline header alone is not a completed answer',
    answer: '```sui',
    rescue: '',
    expectedRequests: 1,
    shouldFail: true,
    aborted: true,
  },
  {
    name: 'unclosed rejected inline program cannot finish as a blank success',
    answer: '```sui\n<panel><slider bind={missing} min={1} max={10}/></panel>',
    rescue: '',
    expectedRequests: 1,
    shouldFail: true,
    aborted: true,
  },
  {
    name: 'unclosed rejected program keeps preceding useful prose',
    answer: 'Resonance exchanges energy.\n\n```sui\n<panel><slider bind={missing} min={1} max={10}/></panel>',
    rescue: '',
    expectedRequests: 1,
    shouldFail: false,
    aborted: true,
  },
  {
    name: 'unclosed legacy JSONL fallback stays readable',
    answer: '```sui\n{"id":"legacy","type":"text","text":"Resonance exchanges energy."}\n{"id":"second","type":"text","text":"Energy is conserved."}',
    rescue: '',
    expectedRequests: 1,
    shouldFail: false,
    aborted: true,
  },
  {
    name: 'length continuation can complete an open inline program',
    answer: '```sui\n<panel title="RLC">',
    rescue: '<text>Resonance exchanges energy.</text></panel>\n```\n',
    expectedRequests: 2,
    shouldFail: false,
    continued: true,
  },
  {
    name: 'unclosed empty layout cannot finish as a blank success',
    answer: '```sui\n<panel/>',
    rescue: '',
    expectedRequests: 1,
    shouldFail: true,
  },
]) {
  test(
    name,
    { timeout: 15000 },
    async () => {
      let providerRequests = 0;
      let imageRequests = 0;
      const frames = [];
      const req = new EventEmitter();
      req.app = { locals: {} };
      const messages = [
        { role: 'system', content: 'Base' },
        { role: 'user', content: 'Explain the resonance circuit interactively.' },
      ];
      req.body = { messages, webSearch };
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
      globalThis.fetch = async (url) => {
        if (!String(url).includes('provider.example')) {
          imageRequests++;
          if (photo === 'found' && String(url).includes('commons.wikimedia.org')) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            return Response.json({
              query: {
                pages: [
                  {
                    title: 'File:RLC diagram.png',
                    imageinfo: [
                      {
                        mime: 'image/png',
                        thumburl:
                          'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/RLC.png/960px-RLC.png',
                        descriptionurl: 'https://commons.wikimedia.org/wiki/File:RLC.png',
                      },
                    ],
                  },
                ],
              },
            });
          }
          return Response.json([]);
        }
        providerRequests++;
        const reply = providerRequests === 1 ? answer : rescue;
        return new Response(
          // Chunked small deltas mimic a real provider stream.
          Array.from({ length: Math.ceil(reply.length / 12) }, (_, i) =>
            frame({ choices: [{ delta: { content: reply.slice(i * 12, i * 12 + 12) } }] }),
          ).join('') +
            frame({ choices: [{ delta: {}, finish_reason: continued && providerRequests === 1 ? 'length' : 'stop' }] }) +
            'data: [DONE]\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } },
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

      assert.ok(events.some((event) => event.type === (aborted ? 'ui.abort' : 'ui.commit')));
      assert.equal(providerRequests, expectedRequests);
      if (photo) {
        const gallery = events
          .find((event) => event.type === 'ui.commit')
          ?.nodes.find((node) => node.type === 'image-gallery');
        assert.equal(gallery?.photoDone, true);
        assert.equal(gallery?.images.length, photo === 'found' ? 1 : 0);
        if (photo === 'disabled') assert.equal(imageRequests, 0);
        if (photo === 'found') assert.ok(imageRequests > 0);
      }
      if (shouldFail) {
        assert.ok(frames.some((text) => text.includes('CHAT_NO_ANSWER')));
        assert.equal(events.at(-1).phase, 'failed');
      } else {
        assert.equal(events.at(-1).phase, 'done');
        if (expectedRequests === 2) {
          const prose = frames
            .filter((text) => text.startsWith('data: {'))
            .map((text) => JSON.parse(text.slice(5)).choices?.[0]?.delta?.content ?? '')
            .join('');
          assert.ok(prose.includes(rescue));
        }
      }
    },
  );
}
