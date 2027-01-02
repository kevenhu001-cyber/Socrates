import { describe, expect, it, vi } from 'vitest';

import {
  createChatStream,
  interruptChatTurn,
  resumeChatTurn,
  streamChat,
  type ChatFetch,
  type ChatStreamRequest,
} from './transport.ts';

const BASE_REQUEST: ChatStreamRequest = {
  messages: [{ role: 'user', content: 'Explain derivatives.' }],
  temperature: 0.7,
  max_tokens: 2048,
  mode: 'chat',
  response_speed: 'standard',
  providerId: '00000000-0000-4000-8000-000000000010',
  sessionId: '00000000-0000-4000-8000-000000000001',
  projectId: '00000000-0000-4000-8000-000000000002',
  ragSessionId: '00000000-0000-4000-8000-000000000001',
  assistantId: '00000000-0000-4000-8000-000000000003',
  reasoning_effort: 'medium',
  extra_body: { reasoning_split: true },
  learningMode: 'think',
  learningFocus: 'derivatives',
  clientTimeZone: 'Asia/Shanghai',
};

function sseData(value: unknown): string {
  return `data: ${JSON.stringify(value)}\n\n`;
}

function sseEvent(name: string, value: unknown): string {
  return `event: ${name}\ndata: ${JSON.stringify(value)}\n\n`;
}

function sseResponse(chunks: string[], init: ResponseInit = {}): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, {
    ...init,
    status: init.status ?? 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8', ...init.headers },
  });
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function readBody(init: RequestInit | undefined): Record<string, unknown> {
  return JSON.parse(String(init?.body)) as Record<string, unknown>;
}

describe('chat transport', () => {
  it('retains a public activity without a turn_summary, including replayed snapshots', async () => {
    const result = await streamChat(BASE_REQUEST, {
      fetch: async () =>
        sseResponse([
          sseEvent('turn_activity', {
            type: 'public_reasoning_summary',
            text: 'Verified the units.',
          }),
          sseData({ delta: 'Answer' }),
          'data: [DONE]\n\n',
        ]),
    });
    expect(result.summary).toBe('Verified the units.');
    const restored = await resumeChatTurn('saved', {
      fetch: async () =>
        jsonResponse({
          turn: {
            status: 'completed',
            fullText: 'Answer',
            turnRuntime: {
              version: 1,
              turnId: 'saved',
              seq: 2,
              lifecycle: 'done',
              generation: 'done',
              activities: [
                {
                  id: 'public',
                  kind: 'reasoning_summary',
                  text: 'Used consistent units.',
                  phase: 'done',
                  startedAt: 1,
                  endedAt: 2,
                  summarySource: 'answer',
                },
              ],
              uiSurfaces: [],
            },
          },
        }),
    });
    expect(restored.summary).toBe('Used consistent units.');
    expect(restored.turnRuntime?.activities[0]?.summarySource).toBe('answer');
  });

  it('rejects a recovered empty completion while preserving real artifacts and interrupts', async () => {
    const resume = (turn: object) =>
      resumeChatTurn('saved', {
        fetch: async () => jsonResponse({ turn: { status: 'completed', ...turn } }),
      });
    const lookup = { id: 's', name: 'web_search', status: 'completed' };
    expect(await resume({ fullText: '\u200B', toolCalls: [lookup] })).toMatchObject({
      status: 'failed',
      error: { code: 'NO_ANSWER' },
    });
    const chart = { id: 'v', name: 'render_intelligent_ui' };
    expect((await resume({ toolCalls: [{ ...chart, ok: false }] })).status).toBe('failed');
    expect((await resume({ toolCalls: [{ ...chart, status: 'completed' }] })).status).toBe(
      'completed',
    );
    expect((await resume({ status: 'interrupted' })).status).toBe('cancelled');
  });

  it('does not accept a blank modern surface as completion from replay or SSE', async () => {
    const chart = { id: 'v', name: 'render_intelligent_ui', status: 'completed' };
    const nodes = [{ id: 'empty', type: 'panel' }];
    const turnRuntime = {
      version: 1, turnId: 'saved', seq: 2, lifecycle: 'done', generation: 'done', activities: [],
      uiSurfaces: [{ id: 'v', toolCallId: 'v', textOffset: 0, phase: 'committed', nodes }],
    };
    const resume = (runtime: object) => resumeChatTurn('saved', {
      fetch: async () => jsonResponse({ turn: { status: 'completed', fullText: '', toolCalls: [chart], turnRuntime: runtime } }),
    });
    expect(await resume(turnRuntime)).toMatchObject({ status: 'failed', error: { code: 'NO_ANSWER' } });
    expect((await resume({
      ...turnRuntime,
      uiSurfaces: [{ ...turnRuntime.uiSurfaces[0], nodes: [{ id: 'title', type: 'panel', title: 'Result' }] }],
    })).status).toBe('completed');
    const event = (payload: object, seq: number) => sseEvent('turn_event', {version:1,turnId:'saved',seq,at:1,...payload});
    const live = await streamChat(BASE_REQUEST, {fetch:async()=>sseResponse([
      sseEvent('tool_use',[chart]),
      event({type:'ui.begin',surfaceId:'v',toolCallId:'v',textOffset:0},1),
      event({type:'ui.commit',surfaceId:'v',nodes},2),
      sseEvent('tool_result',{id:'v',name:chart.name,ok:true,status:'completed'}),
      'data: [DONE]\n\n',
    ])});
    expect(live).toMatchObject({status:'failed',error:{code:'NO_ANSWER'}});
  });

  it('counts committed inline contents rather than the hidden fence source on SSE and replay', async () => {
    const raw = '```sui\n<panel/>\n```\n';
    const nodes = [{ id: 'empty', type: 'panel' }];
    const surface = { id: 'inline-1', toolCallId: 'inline-1', origin: 'inline', textOffset: 0, phase: 'committed', nodes };
    const runtime = { version: 1, turnId: 'saved', seq: 2, lifecycle: 'done', generation: 'done', activities: [], uiSurfaces: [surface] };
    const resume = (fullText: string, turnRuntime: object = runtime) => resumeChatTurn('saved', {
      fetch: async () => jsonResponse({ turn: { status: 'completed', fullText, turnRuntime } }),
    });
    expect(await resume(raw)).toMatchObject({ status: 'failed', error: { code: 'NO_ANSWER' } });
    expect((await resume(raw + 'Real answer.')).status).toBe('completed');
    const aborted = { ...runtime, uiSurfaces: [{ ...surface, phase: 'aborted', nodes: [] }] };
    expect(await resume(raw, aborted)).toMatchObject({ status: 'failed', error: { code: 'NO_ANSWER' } });
    expect((await resume(raw + 'Real answer.', aborted)).status).toBe('completed');
    const open = '```sui\n<panel><slider bind={missing} min={1} max={10}/></panel>';
    expect(await resume(open, aborted)).toMatchObject({ status: 'failed', error: { code: 'NO_ANSWER' } });
    expect((await resume('```sui\n{"id":"legacy","type":"text","text":"Result"}', aborted)).status).toBe('completed');

    expect((await resume('```sui\n{"id":"legacy","type":"text","text":"Result"}\n```\n', aborted)).status).toBe('completed');
    const event = (payload: object, seq: number) => sseEvent('turn_event', { version: 1, turnId: 'saved', seq, at: 1, ...payload });
    const live = (tail: string, document: Array<Record<string, unknown>> = nodes) => streamChat(BASE_REQUEST, { fetch: async () => sseResponse([
      'data: ' + JSON.stringify({ delta: raw }) + '\n\n',
      event({ type: 'ui.begin', surfaceId: 'inline-1', toolCallId: 'inline-1', textOffset: 0, origin: 'inline' }, 1),
      event({ type: 'ui.commit', surfaceId: 'inline-1', nodes: document }, 2),
      'data: ' + JSON.stringify({ delta: tail }) + '\n\n',
      'data: [DONE]\n\n',
    ]) });
    expect(await live('')).toMatchObject({ status: 'failed', error: { code: 'NO_ANSWER' } });
    expect((await live('Real answer.')).status).toBe('completed');
    expect((await live('', [{ id: 'title', type: 'panel', title: 'RLC' }])).status).toBe('completed');
    const failedLive = (tail: string, source = raw) => streamChat(BASE_REQUEST, { fetch: async () => sseResponse([
      'data: ' + JSON.stringify({ delta: source }) + '\n\n',
      event({ type: 'ui.begin', surfaceId: 'inline-1', toolCallId: 'inline-1', textOffset: 0, origin: 'inline' }, 1),
      event({ type: 'ui.abort', surfaceId: 'inline-1' }, 2),
      'data: ' + JSON.stringify({ delta: tail }) + '\n\n',
      'data: [DONE]\n\n',
    ]) });
    expect(await failedLive('')).toMatchObject({ status: 'failed', error: { code: 'NO_ANSWER' } });
    expect(await failedLive('', open)).toMatchObject({ status: 'failed', error: { code: 'NO_ANSWER' } });
    expect((await failedLive('Real answer.')).status).toBe('completed');
    expect((await resume(raw, { ...runtime, uiSurfaces: [] })).status).toBe('completed');

  });

  it('reassembles interleaved tool suffixes and recovers from a missing offset at final', async () => {
    const snapshots: string[] = [];
    const frame = (data: object) => sseEvent('tool_call_delta', data);
    await streamChat(BASE_REQUEST, {
      fetch: async (_, init) => {
        expect(init?.headers).toMatchObject({ 'X-Socrates-Tool-Arguments': 'append-v1' });
        return sseResponse([
          frame({ id: 'a', arguments: '图' }),
          frame({ id: 'b', arguments: 'xy' }),
          frame({ id: 'a', offset: 1, argumentsDelta: '形' }),
          frame({ id: 'b', offset: 3, argumentsDelta: 'lost' }),
          frame({ id: 'b', arguments: 'xyz', final: true }),
          'data: {"delta":"done"}\n\n',
          'data: [DONE]\n\n',
        ]);
      },
      onToolCallDelta: (value) => snapshots.push((value as { arguments: string }).arguments),
    });
    expect(snapshots).toEqual(['图', 'xy', '图形', 'xyz']);
  });

  it('preserves the server wire body and routes split SSE frames', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const onToolUse = vi.fn();
    const onToolResult = vi.fn();
    const onReasoning = vi.fn();
    const onTurnSummary = vi.fn();

    const fetchMock: ChatFetch = async (url, init) => {
      calls.push({ url, init });
      return sseResponse([
        ': open\n\n',
        'event: turn_bound\ndata: {"turnId":"turn-1"}\n\n',
        sseEvent('tool_use', [{ id: 'call-1', name: 'web_search', input: { query: 'x' } }]),
        'data: {"choices":[{"delta":{"reasoning_content":"let me think "}}]}\n\n',
        // Deliberately split one JSON data frame across two reads.
        'data: {"choices":[{"delta":{"content":"Hel',
        'lo"}}]}\n\n',
        sseEvent('tool_result', {
          id: 'call-1',
          name: 'web_search',
          ok: true,
          status: 'completed',
          output: 'ok',
        }),
        sseEvent('turn_summary', { summary: 'A short answer' }),
        'data: [DONE]\n\n',
      ]);
    };

    const result = await streamChat(BASE_REQUEST, {
      fetch: fetchMock,
      clientTurnId: 'client-turn-1',
      maxRetries: 0,
      onToolUse,
      onToolResult,
      onReasoning,
      onTurnSummary,
    });

    expect(result.status).toBe('completed');
    expect(result.text).toBe('Hello');
    expect(result.reasoning).toBe('let me think ');
    expect(result.turnId).toBe('turn-1');
    expect(result.summary).toBe('A short answer');
    expect(result.hasToolOutput).toBe(true);
    expect(result.toolCalls).toEqual([
      {
        id: 'call-1',
        name: 'web_search',
        input: { query: 'x' },
        ok: true,
        status: 'completed',
        output: 'ok',
        // The call arrives before any answer text, so its inline anchor is 0.
        textOffset: 0,
      },
    ]);

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('/api/v2/chat/stream');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(calls[0]!.init?.credentials).toBe('include');
    expect(calls[0]!.init?.headers).toMatchObject({ 'Content-Type': 'application/json' });
    expect(readBody(calls[0]!.init)).toEqual({
      ...BASE_REQUEST,
      clientTurn: { id: 'client-turn-1' },
    });

    expect(onToolUse).toHaveBeenCalledTimes(1);
    expect(onToolResult).toHaveBeenCalledTimes(1);
    expect(onToolUse).toHaveBeenCalledWith([
      { id: 'call-1', name: 'web_search', input: { query: 'x' }, textOffset: 0 },
    ]);
    expect(onToolResult).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'call-1', ok: true, output: 'ok' }),
    );
    expect(onReasoning).toHaveBeenCalledWith('let me think ', 'let me think ');
    expect(onTurnSummary).toHaveBeenCalledWith({ summary: 'A short answer' });
  });

  it('merges a tool_summary patch into the matching call without touching its result', async () => {
    const onToolResult = vi.fn();
    const result = await streamChat(BASE_REQUEST, {
      fetch: async () =>
        sseResponse([
          sseEvent('tool_use', [
            { id: 'call-1', name: 'read_attachment', input: { fileId: 'f-1' } },
          ]),
          sseEvent('tool_result', {
            id: 'call-1',
            name: 'read_attachment',
            ok: true,
            status: 'completed',
            output: 'page text',
          }),
          /* The generated caption lands after the result — the row patches
             in place instead of appearing as a second call. */
          sseEvent('tool_summary', {
            id: 'call-1',
            name: 'read_attachment',
            summary: '读取了合同第 3 页',
          }),
          'data: [DONE]\n\n',
        ]),
      onToolResult,
    });
    expect(result.toolCalls).toEqual([
      {
        id: 'call-1',
        name: 'read_attachment',
        input: { fileId: 'f-1' },
        ok: true,
        status: 'completed',
        output: 'page text',
        textOffset: 0,
        summary: '读取了合同第 3 页',
      },
    ]);
    /* The result callback sees the patch too, so the live tools map merges it. */
    expect(onToolResult).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'call-1', summary: '读取了合同第 3 页' }),
    );
  });

  it('omits the durable client-turn binding for ephemeral streams', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock: ChatFetch = async (url, init) => {
      calls.push({ url, init });
      return sseResponse([
        sseData({ choices: [{ delta: { content: 'private answer' } }] }),
        'data: [DONE]\n\n',
      ]);
    };

    const result = await streamChat(
      {
        messages: [{ role: 'user', content: 'do not retain this' }],
        ephemeral: true,
        clientTurn: { id: 'client-turn-must-not-send', input: { text: 'do not retain this' } },
      },
      { fetch: fetchMock, clientTurnId: 'client-turn-must-not-send', maxRetries: 0 },
    );

    expect(result.status).toBe('completed');
    const body = readBody(calls[0]!.init);
    expect(body.ephemeral).toBe(true);
    expect(body.clientTurn).toBeUndefined();
    expect(body.turnId).toBeUndefined();
  });

  it('fills the legacy wire defaults when the caller omits preferences', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock: ChatFetch = async (url, init) => {
      calls.push({ url, init });
      return sseResponse([
        sseData({ choices: [{ delta: { content: 'ok' } }] }),
        'data: [DONE]\n\n',
      ]);
    };

    await streamChat(
      { messages: [{ role: 'user', content: 'hi' }] },
      { fetch: fetchMock, clientTurnId: 'defaults-turn', maxRetries: 0 },
    );

    const body = readBody(calls[0]!.init);
    expect(body.temperature).toBe(0.7);
    expect(body.mode).toBe('chat');
    expect(body.response_speed).toBe('standard');
    expect(body.clientTurn).toEqual({ id: 'defaults-turn' });
  });

  it('does not retry a terminal structured SSE error', async () => {
    const calls: string[] = [];
    const onError = vi.fn();
    const fetchMock: ChatFetch = async (url) => {
      calls.push(url);
      return sseResponse([
        sseEvent('error', {
          status: 400,
          code: 'CONTENT_POLICY',
          retryable: false,
          message: 'blocked by policy',
        }),
        'data: [DONE]\n\n',
      ]);
    };

    const result = await streamChat(BASE_REQUEST, {
      fetch: fetchMock,
      maxRetries: 1,
      sleep: async () => {},
      onError,
    });

    expect(calls).toHaveLength(1);
    expect(result.status).toBe('failed');
    expect(result.error?.status).toBe(400);
    expect(result.error?.code).toBe('CONTENT_POLICY');
    expect(onError).toHaveBeenCalledWith(
      'blocked by policy',
      expect.objectContaining({ status: 400, code: 'CONTENT_POLICY', retryable: false }),
    );
  });

  it('retries a transient pre-output transport failure and mints a new client turn', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const onRetry = vi.fn();
    const sleep = vi.fn(async () => {});
    let calls = 0;

    const fetchMock: ChatFetch = async (_url, init) => {
      calls += 1;
      bodies.push(readBody(init));
      if (calls === 1) throw new TypeError('socket closed');
      return sseResponse([
        sseData({ choices: [{ delta: { content: 'recovered' } }] }),
        'data: [DONE]\n\n',
      ]);
    };

    const result = await streamChat(BASE_REQUEST, {
      fetch: fetchMock,
      clientTurnId: 'client-turn-retry',
      maxRetries: 1,
      retryDelayMs: 7,
      sleep,
      onRetry,
    });

    expect(calls).toBe(2);
    expect(sleep).toHaveBeenCalledWith(7, expect.anything());
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry.mock.calls[0]![0]).toMatchObject({
      attempt: 1,
      maxAttempts: 2,
      delayMs: 7,
    });
    expect(result.status).toBe('completed');
    expect(result.text).toBe('recovered');

    expect((bodies[0]!.clientTurn as { id: string }).id).toBe('client-turn-retry');
    expect((bodies[1]!.clientTurn as { id: string }).id).not.toBe('client-turn-retry');
  });

  it('returns a cancelled partial result without issuing a request after abort', async () => {
    const controller = new AbortController();
    controller.abort('user-stop');
    const calls: string[] = [];
    const fetchMock: ChatFetch = async (url) => {
      calls.push(url);
      return sseResponse([]);
    };

    const result = await streamChat(BASE_REQUEST, {
      fetch: fetchMock,
      signal: controller.signal,
      maxRetries: 1,
      sleep: async () => {},
    });

    expect(calls).toHaveLength(0);
    expect(result.status).toBe('cancelled');
    expect(result.error).toBeNull();
  });

  it('re-attaches to a dropped stream through the durable turn log', async () => {
    const calls: string[] = [];
    const fetchMock: ChatFetch = async (url) => {
      calls.push(url);

      if (url === '/api/v2/chat/stream') {
        return sseResponse([
          sseEvent('turn_bound', { turnId: 'turn-1' }),
          sseData({ choices: [{ delta: { content: 'Hel' } }] }),
          // Socket closes without [DONE].
        ]);
      }
      if (url === '/api/v2/chat-turns/turn-1') {
        return jsonResponse({
          turn: {
            id: 'turn-1',
            status: 'running',
            fullText: 'Hel',
            fullReasoning: 'why',
            toolCalls: [],
          },
          events: [{ turnId: 'turn-1', sequence: 1, event: 'content', data: { delta: 'Hel' } }],
        });
      }
      if (url.startsWith('/api/v2/chat-turns/turn-1/events?after=')) {
        return sseResponse([
          sseEvent('turn_event', {
            turnId: 'turn-1',
            sequence: 2,
            event: 'content',
            data: { delta: 'lo' },
          }),
          sseEvent('turn_event', {
            turnId: 'turn-1',
            sequence: 3,
            event: 'turn_done',
            data: {},
          }),
        ]);
      }
      throw new Error(`unexpected request: ${url}`);
    };

    const result = await streamChat(BASE_REQUEST, {
      fetch: fetchMock,
      maxRetries: 0,
      maxResumePolls: 2,
      sleep: async () => {},
    });

    expect(result.status).toBe('completed');
    expect(result.text).toBe('Hello');
    expect(result.reasoning).toBe('why');
    expect(result.turnId).toBe('turn-1');
    expect(result.lastSequence).toBe(3);
    expect(calls).toEqual([
      '/api/v2/chat/stream',
      '/api/v2/chat-turns/turn-1',
      '/api/v2/chat-turns/turn-1/events?after=1',
    ]);
  });

  it('marks only exhausted local recovery as pending and does not restart a bound turn', async () => {
    const fetch = vi.fn<ChatFetch>(async (url) => url.endsWith('/chat/stream')
      ? sseResponse([sseEvent('turn_bound', { turnId: 'saved' }), sseData({ delta: 'Partial' })])
      : jsonResponse({ retryable: true, message: 'Network unavailable' }, 503));
    const result = await streamChat(BASE_REQUEST, {
      fetch, maxResumePolls: 1, sleep: async () => {},
    });
    expect(result).toMatchObject({
      status: 'failed', recoveryPending: true, text: 'Partial', turnId: 'saved',
      error: { code: 'RESUME_TIMEOUT', retryable: true },
    });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/v2/chat/stream', '/api/v2/chat-turns/saved', '/api/v2/chat-turns/saved/events?after=0',
    ]);

    const resume = (response: () => Response) => resumeChatTurn('saved', {
      fetch: async () => response(), maxPolls: 1, sleep: async () => {},
    });
    expect(await resume(() => jsonResponse({ turn: { status: 'running' } }))).toMatchObject({
      status: 'failed', recoveryPending: true,
    });
    for (const status of [401, 404]) {
      const unavailable = await resume(() => jsonResponse({ message: 'Unavailable', retryable: true }, status));
      expect(unavailable.status).toBe('failed');
      expect(unavailable.recoveryPending).toBeUndefined();
    }
    const failed = await resume(() => jsonResponse({ turn: { status: 'failed', fullText: 'Partial' },
      events: [{ sequence: 1, event: 'turn_failed', data: { error: 'Model failed', retryable: true } }],
    }));
    expect(failed).toMatchObject({ status: 'failed', text: 'Partial', error: { retryable: true } });
    expect(failed.recoveryPending).toBeUndefined();
    expect(await resume(() => jsonResponse({ turn: { status: 'interrupted' } }))).toMatchObject({ status: 'cancelled' });
  });

  it('keeps saved runtime evidence when durable replay is older, and accepts a newer snapshot', async () => {
    const base = {
      version: 1, turnId: 'saved', seq: 1, lifecycle: 'live', generation: 'streaming',
      activities: [], uiSurfaces: [],
    };
    const saved = {
      ...base, seq: 5,
      sources: [{ id: 's', url: 'https://example.test/', title: 'Evidence' }],
      uiSurfaces: [{ id: 'panel', toolCallId: 'panel', textOffset: 0, phase: 'committed',
        revision: 0, nodes: [{ id: 'label', type: 'text', text: 'Existing result' }] }],
    };
    const callbacks: unknown[] = [];
    const pending = await resumeChatTurn('saved', {
      currentRuntime: saved, maxPolls: 1, sleep: async () => {},
      fetch: async (url) => url.includes('/events?')
        ? jsonResponse({ message: 'Offline' }, 503)
        : jsonResponse({ turn: { status: 'running', turnRuntime: base } }),
      onTurnRuntime: (runtime) => callbacks.push(runtime),
    });
    expect(pending).toMatchObject({ recoveryPending: true, turnRuntime: {
      seq: 5, sources: saved.sources, uiSurfaces: saved.uiSurfaces,
    } });
    expect(callbacks).toEqual([]);

    const newer = { ...saved, seq: 6, lifecycle: 'done', generation: 'done',
      uiSurfaces: [{ ...saved.uiSurfaces[0], revision: 1,
        nodes: [{ id: 'label', type: 'text', text: 'Updated result' }] }],
    };
    const completed = await resumeChatTurn('saved', {
      currentRuntime: saved,
      fetch: async () => jsonResponse({ turn: {
        status: 'completed', fullText: 'Complete.', turnRuntime: newer,
      } }),
      onTurnRuntime: (runtime) => callbacks.push(runtime),
    });
    expect(completed).toMatchObject({ status: 'completed', turnRuntime: {
      seq: 6, uiSurfaces: newer.uiSurfaces,
    } });
    expect(callbacks).toHaveLength(1);

    // An unrelated or invalid saved runtime cannot suppress the real turn.
    for (const currentRuntime of [{ ...saved, turnId: 'other' }, { ...saved, version: 0 }]) {
      const result = await resumeChatTurn('saved', {
        currentRuntime, maxPolls: 1, sleep: async () => {},
        fetch: async (url) => url.includes('/events?')
          ? jsonResponse({ message: 'Offline' }, 503)
          : jsonResponse({ turn: { status: 'running', turnRuntime: base } }),
      });
      expect(result.turnRuntime).toMatchObject({ turnId: 'saved', seq: 1, uiSurfaces: [] });
    }
  });

  it('stops locally and requests the bound interruption once', async () => {
    const calls: string[] = [];
    let release!: () => void;
    const confirmation = new Promise<void>((resolve) => { release = resolve; });
    const interruptRequested = vi.fn();
    const fetchMock: ChatFetch = async (url, init) => {
      calls.push(url);

      if (url === '/api/v2/chat/stream') {
        const encoder = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(sseEvent('turn_bound', { turnId: 'turn-9' })));
            init?.signal?.addEventListener(
              'abort',
              () => controller.error(new DOMException('Aborted', 'AbortError')),
              { once: true },
            );
          },
        });
        return new Response(body, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }

      if (url === '/api/v2/chat-turns/turn-9/interrupt') {
        interruptRequested();
        expect(init?.signal?.aborted).toBe(false);
        await confirmation;
        return jsonResponse({ turn: { id: 'turn-9' }, idempotent: false });
      }
      throw new Error(`unexpected request: ${url}`);
    };

    let boundTurnId = '';
    const controller = createChatStream(BASE_REQUEST, {
      fetch: fetchMock,
      maxRetries: 0,
      onTurnBound: (turnId) => {
        boundTurnId = turnId;
        controller.stop();
        controller.stop();
      },
    });

    const settled = vi.fn();
    void controller.result.then(settled);
    await vi.waitFor(() => expect(interruptRequested).toHaveBeenCalledTimes(1));
    expect(settled).not.toHaveBeenCalled();
    release();
    const result = await controller.result;
    expect(boundTurnId).toBe('turn-9');
    expect(result.status).toBe('cancelled');
    expect(result.stopConfirmed).toBe(true);
    expect(calls).toEqual(['/api/v2/chat/stream', '/api/v2/chat-turns/turn-9/interrupt']);
  });

  it('does not claim the server stopped when interruption fails', async () => {
    const fetchMock: ChatFetch = async (url, init) => {
      if (url.endsWith('/interrupt')) return new Response(null, { status: 503 });
      return new Response(new ReadableStream<Uint8Array>({
        start(stream) {
          stream.enqueue(new TextEncoder().encode(sseEvent('turn_bound', { turnId: 'uncertain' })));
          init?.signal?.addEventListener('abort', () => stream.error(init.signal?.reason), { once: true });
        },
      }), { headers: { 'content-type': 'text/event-stream' } });
    };
    const controller = createChatStream(BASE_REQUEST, {
      fetch: fetchMock,
      maxRetries: 0,
      onTurnBound: () => controller.stop(),
    });
    await expect(controller.result).resolves.toMatchObject({ status: 'cancelled', stopConfirmed: false });
  });

  it('honours the server retry-after delay over the local backoff', async () => {
    const sleep = vi.fn(async () => {});
    const onRetry = vi.fn();
    let calls = 0;
    const fetchMock: ChatFetch = async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(
          JSON.stringify({
            message: 'busy',
            code: 'RATE_LIMITED',
            retryable: true,
            retryAfterMs: 1234,
          }),
          { status: 503, headers: { 'content-type': 'application/json' } },
        );
      }
      return sseResponse([
        sseData({ choices: [{ delta: { content: 'ok' } }] }),
        'data: [DONE]\n\n',
      ]);
    };

    const result = await streamChat(BASE_REQUEST, {
      fetch: fetchMock,
      clientTurnId: 'client-turn-retry-after',
      maxRetries: 1,
      retryDelayMs: 7,
      sleep,
      onRetry,
    });

    expect(result.status).toBe('completed');
    expect(sleep).toHaveBeenCalledWith(1234, expect.anything());
    expect(onRetry.mock.calls[0]![0]).toMatchObject({ attempt: 1, delayMs: 1234 });
  });

  it('preserves a formatted-html answer payload on the result', async () => {
    const fetchMock: ChatFetch = async () =>
      sseResponse([sseData({ html: '<p>Rendered answer</p>' }), 'data: [DONE]\n\n']);

    const result = await streamChat(BASE_REQUEST, {
      fetch: fetchMock,
      clientTurnId: 'client-turn-html',
      maxRetries: 0,
    });

    expect(result.status).toBe('completed');
    expect(result.html).toBe('<p>Rendered answer</p>');
  });

  it('interrupts a turn through the durable-turn endpoint', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock: ChatFetch = async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ turn: { id: 'turn-1' }, idempotent: false });
    };

    await interruptChatTurn('turn-1', { fetch: fetchMock });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('/api/v2/chat-turns/turn-1/interrupt');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(calls[0]!.init?.body).toBe('{}');
    expect(calls[0]!.init?.headers).toMatchObject({ 'Content-Type': 'application/json' });
  });
});
