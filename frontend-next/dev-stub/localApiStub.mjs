/**
 * Local-only API stub for `react-router dev` (the frontend-next mirror of
 * frontend/dev-stub/localApiStub.mjs in the legacy tree).
 *
 * When the real server on API_PORT is not listening, answer the SPA's API
 * calls with canned auth/session/chat responses so the shell, composer and
 * settings remain exercisable without a backend. Sessions and turns live in
 * an in-memory store for the dev-server process only. This module is
 * imported only by vite.config.ts; it never ships to production.
 *
 * Opt out with LOCAL_AUTH_BYPASS=0; force it on even with a backend running
 * with FORCE_LOCAL_AUTH_BYPASS=1.
 */

import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { PHYSICS_EXAMPLES } from '../../packages/core/src/physicsExamples.js';

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', () => resolve(Buffer.concat(chunks)));
  });
}

async function readJson(req) {
  const raw = (await readBody(req)).toString('utf8');
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* Probe the real backend once per dev-server boot; the promise is cached
   so every /api/* request pays zero extra latency after the first call. */
function probeBackend() {
  const port = process.env.API_PORT || 3037;
  return fetch(`http://127.0.0.1:${port}/api/v2/config`, { signal: AbortSignal.timeout(800) })
    .then((r) => r.ok)
    .catch(() => false);
}

const LOCAL_USER = {
  id: 'local-dev',
  email: 'local@dev.local',
  displayName: 'Local Dev',
  tier: 'pro',
  plan: 'pro',
  isGuest: false,
  verifiedAt: '2026-01-01T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
  customInstructions: null,
  preferences: {},
  defaultModel: 'beagle-built-in',
  timeZone: null,
};

const STUB_CONNECTORS = [
  {
    id: 'github',
    name: 'GitHub',
    description: 'Read repositories and issues from the connected account.',
    authType: 'oauth',
    chatActions: [
      { name: 'github.get_current_user', description: 'Get the connected GitHub account.' },
    ],
    connection: { status: 'connected', displayName: 'Preview account' },
  },
  {
    id: 'gmail',
    name: 'Gmail',
    description: 'Search and read mail from the connected account.',
    authType: 'oauth',
    chatActions: [
      { name: 'gmail.search_threads', description: 'Search the connected Gmail account.' },
    ],
    connection: { status: 'connected', displayName: 'Preview account' },
  },
  {
    id: 'googlecalendar',
    name: 'Google Calendar',
    description: 'List calendar events by date.',
    authType: 'oauth',
    chatActions: [
      { name: 'google_calendar.list_events', description: 'List calendar events by date.' },
    ],
    connection: null,
  },
  {
    id: 'todoist',
    name: 'Todoist',
    description: 'List tasks using a filter.',
    authType: 'oauth',
    chatActions: [{ name: 'todoist.list_tasks', description: 'List tasks using a filter.' }],
    connection: null,
  },
  {
    id: 'notion',
    name: 'Notion',
    description: 'Search pages and databases.',
    authType: 'oauth',
    available: false,
    chatActions: [],
    connection: null,
  },
];

const STUB_PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/* Canned sessions so the chat surface is previewable without sending. */
function seedSessions() {
  const now = new Date().toISOString();
  const richAnswer = [
    'A **derivative** measures how quickly a function changes. For $f(x)=x^2$, the slope at any point is $f′(x)=2x$.',
    '',
    '## Example',
    '',
    'At $x=3$, the slope is **6**.',
    '',
    '> Think of the derivative as the slope of a tangent line.',
    '',
    '```python',
    'def slope(x):',
    '    return 2 * x',
    '```',
    '',
    '| x | slope |',
    '|---|---|',
    '| 2 | 4 |',
    '| 3 | 6 |',
  ].join('\n');
  return new Map([
    [
      'local-stub-rlc',
      {
        id: 'local-stub-rlc',
        title: '品质因数与带宽',
        kind: 'chat',
        mode: 'chat',
        createdAt: now,
        updatedAt: now,
        messages: [
          {
            id: 'rlc-question',
            role: 'user',
            rawText: '串联 RLC 电路里，为什么 Q 越小，带宽越大？',
            createdAt: now,
          },
          {
            id: 'rlc-answer',
            role: 'assistant',
            rawText:
              '固定电感 10 mH 和电容 100 μF，只增大电阻。谐振频率不变，但电流偏离峰值后下降得更慢。把 Q 从 10 调到 5，看看两个半功率点之间的距离。',
            createdAt: now,
            toolCalls: [{ id: 'rlc-call', name: 'render_intelligent_ui', input: {} }],
            turnRuntime: {
              uiSurfaces: [
                {
                  id: 'rlc-surface',
                  toolCallId: 'rlc-call',
                  phase: 'committed',
                  nodes: [
                    {
                      id: 'rlc-plot',
                      type: 'demonstration',
                      title: '串联 RLC · 半功率带宽',
                      program: {
                        ...PHYSICS_EXAMPLES.seriesRlc,
                        caption: '降低品质因数会加宽半功率频带。',
                      },
                    },
                  ],
                },
              ],
            },
          },
        ],
      },
    ],
    [
      'local-stub-derivative',
      {
        id: 'local-stub-derivative',
        title: 'Understanding derivatives',
        kind: 'chat',
        mode: 'chat',
        createdAt: now,
        updatedAt: now,
        messages: [
          { id: 'local-msg-u1', role: 'user', rawText: 'What is a derivative?', createdAt: now },
          {
            id: 'local-msg-a1',
            role: 'assistant',
            rawText: richAnswer,
            summary: 'Applied the power rule.',
            createdAt: now,
          },
        ],
      },
    ],
    [
      'local-stub-work',
      {
        id: 'local-stub-work',
        title: 'Run Python code to calculate a sum',
        kind: 'chat',
        mode: 'chat',
        createdAt: now,
        updatedAt: now,
        messages: [
          {
            id: 'work-question',
            role: 'user',
            rawText: 'Run Python code to calculate a sum.',
            createdAt: now,
          },
          {
            id: 'work-answer',
            role: 'assistant',
            rawText:
              'Executed a local mock Python calculation. The assistant invocation, tool output, and final response path are connected; connect a code execution service to replace the fixture output.',
            createdAt: now,
            toolCalls: [
              {
                id: 'work-search',
                name: 'web_search',
                input: { query: 'local demo data' },
                textOffset: 0,
                status: 'completed',
                ok: true,
                results: [
                  { title: 'Local demo data', url: 'https://example.com/demo' },
                  { title: 'Python execution fixture', url: 'https://example.com/python' },
                ],
              },
              {
                id: 'work-command',
                name: 'github_list_repos',
                input: { query: 'helper checks' },
                textOffset: 0,
                status: 'completed',
                ok: true,
                output: 'socrates/helpers',
              },
              {
                id: 'work-python',
                name: 'Bash',
                input: {
                  language: 'python',
                  code: 'values = [1, 1, 2, 3, 5, 8]\nprint(sum(values))',
                },
                textOffset: 0,
                status: 'completed',
                ok: true,
                output: '20',
                outputItems: [{ kind: 'result', text: '20' }],
              },
            ],
            turnRuntime: {
              durationMs: 0,
              activities: [
                { id: 'think', kind: 'reasoning', phase: 'done', startedAt: 0, endedAt: 400 },
                {
                  id: 'think-summary',
                  kind: 'reasoning_summary',
                  phase: 'done',
                  text: 'Reviewed the request, ran helper checks, and prepared the response',
                },
                {
                  id: 'search',
                  kind: 'tool',
                  toolCallId: 'work-search',
                  toolName: 'web_search',
                  phase: 'done',
                  startedAt: 400,
                  endedAt: 400,
                },
                {
                  id: 'command',
                  kind: 'tool',
                  toolCallId: 'work-command',
                  toolName: 'github_list_repos',
                  phase: 'done',
                  startedAt: 400,
                  endedAt: 400,
                },
                {
                  id: 'python',
                  kind: 'tool',
                  toolCallId: 'work-python',
                  toolName: 'Bash',
                  phase: 'done',
                  startedAt: 400,
                  endedAt: 400,
                },
              ],
            },
          },
        ],
      },
    ],
    [
      'local-stub-work-error',
      {
        id: 'local-stub-work-error',
        title: 'Inspect a failed connector call',
        kind: 'chat',
        mode: 'chat',
        createdAt: now,
        updatedAt: now,
        messages: [
          {
            id: 'work-error-question',
            role: 'user',
            rawText: 'Inspect a failed connector call.',
            createdAt: now,
          },
          {
            id: 'work-error-answer',
            role: 'assistant',
            rawText:
              'The connector call failed locally so the expanded work row can expose the error and its raw output.',
            createdAt: now,
            toolCalls: [
              {
                id: 'work-error-command',
                name: 'github_list_repos',
                input: { query: 'helper checks' },
                textOffset: 0,
                status: 'failed',
                ok: false,
                output: 'GitHub API rate limit exceeded while listing repositories. Try again after the connector cooldown.',
                userMessage:
                  'GitHub API rate limit exceeded while listing repositories. Try again after the connector cooldown.',
              },
            ],
            turnRuntime: {
              durationMs: 0,
              activities: [
                {
                  id: 'error-command',
                  kind: 'tool',
                  toolCallId: 'work-error-command',
                  toolName: 'github_list_repos',
                  phase: 'failed',
                  startedAt: 0,
                  endedAt: 0,
                },
              ],
            },
          },
        ],
      },
    ],
    [
      'local-stub-limits',
      {
        id: 'local-stub-limits',
        title: 'Higher-order thinking about limits',
        kind: 'chat',
        mode: 'tutor',
        createdAt: now,
        updatedAt: now,
        messages: [
          { id: 'local-msg-u2', role: 'user', rawText: 'Why do limits matter?', createdAt: now },
          {
            id: 'local-msg-a2',
            role: 'assistant',
            rawText:
              'A limit names where a function is heading even when it never arrives — that gap is exactly where calculus starts.',
            createdAt: now,
          },
        ],
      },
    ],
  ]);
}

function lastUserText(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role !== 'user') continue;
    const content = messages[i].content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      const text = content
        .map((part) => (typeof part?.text === 'string' ? part.text : ''))
        .join(' ');
      if (text.trim()) return text.trim();
    }
  }
  return '';
}

// Opt-in example for inspecting the real SSE reader and SVG renderer locally.
const isDrawingDemo = (text) => /^svg\s*(演示|demo)$/i.test(text.trim());
const demoTitle = '用切线理解导数';
const demoIntro = '这个本地示例用 **曲线和切线** 说明导数的含义。搜索和插件记录是演示数据。\n\n';
const demoBody =
  '在 $x=2$ 处，曲线 $y=x^2$ 的斜率是 **4**。蓝线是函数图像，橙线是经过 $(2,4)$ 的切线。\n\n';

async function streamDrawingDemo(emit, closed, append) {
  emit('', { delta: demoIntro });
  const { init } = await import('echarts');
  const chart = init(null, null, { renderer: 'svg', ssr: true, width: 520, height: 320 });
  let source;
  try {
    const axis = {
      type: 'value',
      axisLabel: { color: '#919191', fontSize: 15 },
      splitLine: { lineStyle: { color: '#80808045' } },
    };
    chart.setOption({
      animation: false,
      grid: { left: 42, right: 22, bottom: 36, top: 22 },
      xAxis: { ...axis, min: 0, max: 4 },
      yAxis: { ...axis, min: -4, max: 16 },
      series: [
        {
          type: 'line',
          showSymbol: false,
          lineStyle: { color: '#269cff', width: 4 },
          data: Array.from({ length: 81 }, (_, i) => [i / 20, (i / 20) ** 2]),
        },
        {
          type: 'line',
          showSymbol: false,
          lineStyle: { color: '#f59642', width: 3 },
          data: [
            [0, -4],
            [4, 12],
          ],
        },
        { type: 'scatter', symbolSize: 12, itemStyle: { color: '#f59642' }, data: [[2, 4]] },
      ],
    });
    source = chart.renderToSVGString();
  } finally {
    chart.dispose();
  }
  const search = {
    id: 'demo-search',
    name: 'web_search',
    input: { query: '导数与切线' },
    textOffset: demoIntro.length,
  };
  const plugin = {
    id: 'demo-github',
    name: 'github_list_repos',
    input: { query: 'echarts' },
    textOffset: demoIntro.length,
  };
  const figure = {
    id: 'demo-figure',
    name: 'render_visualization',
    textOffset: demoIntro.length + demoBody.length,
    input: { template: 'svg_illustration', title: demoTitle, payload: { source } },
  };
  const calls = [];
  for (const call of [search, plugin, figure]) {
    if (closed()) break;
    if (call === figure) {
      emit('', { delta: demoBody });
      const args = JSON.stringify(call.input);
      for (let i = 0; i < args.length && !closed(); i += 360) {
        const final = i + 360 >= args.length;
        emit('tool_call_delta', {
          id: call.id,
          name: call.name,
          index: 0,
          final,
          ...(i && append && !final
            ? { offset: i, argumentsDelta: args.slice(i, i + 360) }
            : { arguments: args.slice(0, i + 360) }),
        });
        await sleep(100);
      }
    }
    if (closed()) break;
    emit('tool_use', [call]);
    await sleep(550);
    if (closed()) break;
    const result = {
      id: call.id,
      name: call.name,
      status: 'completed',
      ok: true,
      ...(call === search
        ? {
            results: [
              { title: 'Derivative', url: 'https://en.wikipedia.org/wiki/Derivative' },
              { title: 'Calculus', url: 'https://openstax.org/details/books/calculus-volume-1' },
            ],
          }
        : { output: call === plugin ? 'apache/echarts' : demoTitle }),
    };
    emit('tool_result', result);
    calls.push({ ...call, ...result });
  }
  return calls;
}

/* Echo which wire markers reached the request so composer tools (web
   search, tutor mode, attachments) visibly change the canned reply. */
function stubReplyFor(body) {
  const markers = [];
  if (body.webSearch) markers.push('web search on');
  if (body.mode === 'tutor') markers.push('tutor mode');
  if (body.directive) markers.push(`directive "${String(body.directive).slice(0, 40)}"`);
  const raw = JSON.stringify(body);
  if (/\bimage_url\b|data:image\//.test(raw)) markers.push('attachment content');
  const question = lastUserText(body).replace(/\s+/g, ' ').slice(0, 120);
  const head = question
    ? `Local stub reply to “${question}” — no server/ on :3037, so frontend-next/dev-stub answered.`
    : 'Local stub reply — no server/ on :3037, so frontend-next/dev-stub answered.';
  return markers.length
    ? `${head} This request reached the model wire with ${markers.join(' + ')} active; the real model takes over the same wire once server/ is running.`
    : `${head} Enable web search or tutor mode from the composer and this reply will name it.`;
}

export function createLocalApiStubPlugin({ localAuthBypass = true, forceAuthBypass = false } = {}) {
  const sessions = seedSessions();
  /* Sample learning data so the local learning-center dashboard shows its
     topics, mind map and AI exercises without a real backend. */
  const localKnowledgeNodes = [
    {
      nodeName: '品质因数 Q',
      status: 'fuzzy',
      sessionId: 'local-stub-rlc',
      sessionTitle: '品质因数与带宽',
      evidenceMessageId: null,
      nodeIndex: 0,
      questions: 3,
      verifiedCount: 1,
      confidenceScore: 3,
      definition: '谐振时储能与每周期耗能之比，衡量谐振电路的选频能力。',
      lastEvidence: 'Q 越大，电流曲线越尖锐。',
      lastAssessedAt: '2026-12-20T09:30:00.000Z',
      lastReviewedAt: '2026-12-20T09:35:00.000Z',
      links: [
        {
          target: '带宽',
          relation: '决定',
          why: '带宽等于谐振频率除以 Q，Q 越大带宽越窄。',
        },
      ],
      systemNote: null,
      userNote: null,
    },
    {
      nodeName: '带宽',
      status: 'fuzzy',
      sessionId: 'local-stub-rlc',
      sessionTitle: '品质因数与带宽',
      evidenceMessageId: null,
      nodeIndex: 1,
      questions: 2,
      verifiedCount: 0,
      confidenceScore: 2,
      definition: '两个半功率点之间的频率差，表示电路能通过的频率范围。',
      lastEvidence: '把 Q 从 10 调到 5，半功率点距离变大。',
      lastAssessedAt: '2026-12-19T14:10:00.000Z',
      lastReviewedAt: null,
      links: [
        {
          target: '谐振频率',
          relation: '围绕',
          why: '带宽以谐振频率为中心向两侧展开。',
        },
      ],
      systemNote: null,
      userNote: null,
    },
    {
      nodeName: '谐振频率',
      status: 'internalized',
      sessionId: 'local-stub-rlc',
      sessionTitle: '品质因数与带宽',
      evidenceMessageId: null,
      nodeIndex: 2,
      questions: 4,
      verifiedCount: 3,
      confidenceScore: 5,
      definition: '电感与电容电抗相互抵消、阻抗呈纯阻性的频率。',
      lastEvidence: '固定 L 和 C 时，增大 R 不改变谐振频率。',
      lastAssessedAt: '2026-12-18T10:00:00.000Z',
      lastReviewedAt: '2026-12-20T09:40:00.000Z',
      links: [],
      systemNote: null,
      userNote: null,
    },
    {
      nodeName: '导数',
      status: 'fuzzy',
      sessionId: 'local-stub-derivative',
      sessionTitle: 'Understanding derivatives',
      evidenceMessageId: null,
      nodeIndex: 0,
      questions: 3,
      verifiedCount: 1,
      confidenceScore: 2,
      definition: '函数在一点的瞬时变化率，等于切线斜率。',
      lastEvidence: '对 $f(x)=x^2$，在任意点的斜率是 $2x$。',
      lastAssessedAt: '2026-12-21T08:00:00.000Z',
      lastReviewedAt: null,
      links: [
        {
          target: '链式法则',
          relation: '结合使用',
          why: '复合函数求导时，用链式法则把外层与内层导数相乘。',
        },
      ],
      systemNote: null,
      userNote: null,
    },
    {
      nodeName: '链式法则',
      status: 'fuzzy',
      sessionId: 'local-stub-derivative',
      sessionTitle: 'Understanding derivatives',
      evidenceMessageId: null,
      nodeIndex: 1,
      questions: 2,
      verifiedCount: 0,
      confidenceScore: 3,
      definition: '复合函数求导：先对外层求导，再乘以内层的导数。',
      lastEvidence: '对 $\sin(x^2)$ 求导需要先用链式法则。',
      lastAssessedAt: '2026-12-20T16:20:00.000Z',
      lastReviewedAt: null,
      links: [],
      systemNote: null,
      userNote: null,
    },
    {
      nodeName: '切线',
      status: 'internalized',
      sessionId: 'local-stub-derivative',
      sessionTitle: 'Understanding derivatives',
      evidenceMessageId: null,
      nodeIndex: 2,
      questions: 2,
      verifiedCount: 2,
      confidenceScore: 4,
      definition: '在曲线某点处与曲线局部最接近的直线。',
      lastEvidence: '导数就是切线的斜率。',
      lastAssessedAt: '2026-12-17T11:00:00.000Z',
      lastReviewedAt: '2026-12-19T11:00:00.000Z',
      links: [],
      systemNote: null,
      userNote: null,
    },
  ];
  const localMistakes = [
    {
      id: 'local-mistake-sin2x',
      sessionId: 'local-stub-derivative',
      nodeName: '链式法则',
      questionContent: '求 $f(x) = \sin(x^2)$ 的导数。',
      userAnswer: '$\cos(x^2)$',
      correctAnswer: '$f′(x) = 2x\cos(x^2)$',
      source: 'quiz',
      isResolved: false,
      isFavorite: false,
      collectedAt: '2026-12-20T16:25:00.000Z',
    },
    {
      id: 'local-mistake-bandwidth',
      sessionId: 'local-stub-rlc',
      nodeName: '带宽',
      questionContent: '串联 RLC 电路中，谐振频率不变、电阻增大时，带宽如何变化？',
      userAnswer: '带宽变小',
      correctAnswer: '带宽变大。Q 随电阻增大而减小，而带宽 $= f_0 / Q$。',
      source: 'practice',
      isResolved: false,
      isFavorite: true,
      collectedAt: '2026-12-19T14:30:00.000Z',
    },
    {
      id: 'local-mistake-tangent',
      sessionId: 'local-stub-derivative',
      nodeName: '切线',
      questionContent: '导数 $f′(2)=4$ 在几何上表示什么？',
      userAnswer: '曲线在 $x=2$ 处的切线斜率',
      correctAnswer: '正确：曲线在 $x=2$ 处切线的斜率是 4。',
      source: 'quiz',
      isResolved: true,
      isFavorite: false,
      collectedAt: '2026-12-18T09:10:00.000Z',
    },
  ];
  const learningSummary = () => {
    const summary = { total: 0, fuzzy: 0, internalized: 0, blank: 0 };
    for (const node of localKnowledgeNodes) {
      summary.total += 1;
      if (summary[node.status] !== undefined) summary[node.status] += 1;
    }
    return summary;
  };
  const turns = new Map();
  const files = [];
  const studioArtifacts = new Map();
  const researchJobs = new Map();

  const sessionRow = (s) => ({
    id: s.id,
    title: s.title ?? null,
    topic: s.title ?? null,
    kind: s.kind ?? 'chat',
    mode: s.mode ?? 'chat',
    pinned: Boolean(s.pinned),
    projectId: s.projectId ?? null,
    tags: s.tags ?? [],
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  });
  const sessionDetail = (s) => ({
    id: s.id,
    title: s.title,
    topic: s.title,
    kind: s.kind ?? 'chat',
    mode: s.mode ?? 'chat',
    projectId: s.projectId ?? null,
    messages: s.messages,
    messagesPage: { cursor: null, total: s.messages.length },
  });
  const ensureSession = (id) => {
    let s = sessions.get(id);
    if (!s) {
      const now = new Date().toISOString();
      s = {
        id,
        title: null,
        kind: 'chat',
        mode: 'chat',
        createdAt: now,
        updatedAt: now,
        messages: [],
      };
      sessions.set(id, s);
    }
    return s;
  };

  // The isolated preview follows the real status and result shape.
  const researchJob = (input) => {
    const requested = typeof input.query === 'string' ? input.query : '';
    const now = new Date().toISOString();
    const job = {
      id: crypto.randomUUID(),
      query: requested,
      sessionId: input.sessionId ?? null,
      projectId: input.projectId ?? null,
      status: 'queued',
      plan: [],
      searched: 0,
      sourceCount: 0,
      resultArtifactId: null,
      error: null,
      focus: input.focus ?? null,
      createdAt: now,
      updatedAt: now,
      idempotencyKey: input.idempotencyKey ?? null,
    };
    researchJobs.set(job.id, job);
    return job;
  };
  const researchSnapshot = (job) => {
    const age = Date.now() - Date.parse(job.createdAt);
    if (job.status === 'cancelled' || job.status === 'succeeded' || age < 1200) return job;
    job.status = 'running';
    job.plan = /[\u3400-\u9fff]/.test(job.query)
      ? ['明确问题和证据标准', '比较独立来源', '撰写报告并注明来源']
      : [
          'Define the question and evidence criteria',
          'Compare independent references',
          'Write the report and cite sources',
        ];
    job.searched = age > 4500 ? 2 : 1;
    job.sourceCount = age > 4500 ? 2 : 0;
    if (age >= 9500) {
      job.status = 'succeeded';
      const source =
        '# Preview research report\n\n' +
        job.query.split('\n')[0] +
        '\n\nThis is sample data. No external searches ran in this preview.';
      const now = new Date().toISOString();
      job.resultArtifactId = crypto.randomUUID();
      studioArtifacts.set(job.resultArtifactId, {
        id: job.resultArtifactId,
        title: job.query.split('\n')[0],
        type: 'markdown',
        language: 'markdown',
        visibility: 'private',
        source,
        createdAt: now,
        updatedAt: now,
      });
      if (job.sessionId)
        ensureSession(job.sessionId).messages.push({
          id: job.id,
          clientId: 'research-' + job.id,
          role: 'assistant',
          rawText: source,
          createdAt: now,
        });
    }
    return job;
  };

  /* Emit a canned SSE answer in the frontend-next transport's wire format:
     turn_bound, plain {delta} frames, turn_summary, then [DONE]. Chunks are
     recorded as durable events so the chat-turns recovery endpoints agree. */
  async function sendChatStreamStub(req, res) {
    const body = await readJson(req);
    const demo = isDrawingDemo(lastUserText(body));
    const question = lastUserText(body);
    const conversationWire = JSON.stringify(body.messages ?? []);
    const researchMode =
      conversationWire.includes('Deep research mode') || conversationWire.includes('深度调研模式');
    const wantsResearch =
      researchMode || /深度调研|deep research|调研报告|research report/i.test(question);
    const researchZh = /[\u3400-\u9fff]/.test(question + conversationWire);
    const researchSubject = question
      .replace(
        /深度调研|deep\s+research|research\s+report|调研报告|请|帮我|给我|我要|做一个|做一下|做个|进行|启动|开始|调研/gi,
        '',
      )
      .replace(/[，。.!！?？、,:：\s]/g, '');
    const missingResearchSubject = wantsResearch && researchSubject.length < 4;
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId : null;
    const research =
      wantsResearch && !missingResearchSubject && sessionId
        ? researchJob({
            query: question,
            sessionId,
            projectId: body.projectId ?? null,
            idempotencyKey: `local-research-${Date.now()}`,
          })
        : null;
    const reply = demo
      ? '切线方程为 $y=4x-4$。改变切点，切线的斜率也会随之变化。'
      : research
        ? researchZh
          ? '已启动深度调研。我会在这里展示计划、来源和最终报告。'
          : 'Deep research has started. I will show the plan, sources and final report here.'
        : missingResearchSubject
          ? researchZh
            ? '你想让我具体研究哪个问题？'
            : 'What question would you like me to research?'
          : stubReplyFor(body);
    const turnId =
      typeof body.turnId === 'string' && body.turnId
        ? body.turnId
        : `local-turn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const words = reply.split(/(?<= )/);
    const chunks = [];
    for (let i = 0; i < words.length; i += 4) chunks.push(words.slice(i, i + 4).join(''));

    const turn = {
      id: turnId,
      status: 'running',
      fullText: '',
      events: chunks.map((delta, i) => ({ sequence: i + 1, event: 'content', data: { delta } })),
    };
    turns.set(turnId, turn);

    const session = sessionId ? ensureSession(sessionId) : null;
    if (session && question) {
      const userClientId = body.clientTurn?.userClientId || `local-msg-${Date.now()}`;
      if (!session.messages.some((row) => (row.clientId || row.id) === userClientId)) {
        session.messages.push({
          id: userClientId,
          role: 'user',
          rawText: question,
          createdAt: new Date().toISOString(),
        });
      }
      if (!session.title) session.title = question.replace(/\s+/g, ' ').slice(0, 100);
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    let closed = false;
    res.on('close', () => {
      closed = true;
    });

    res.write(`event: turn_bound\ndata: ${JSON.stringify({ turnId })}\n\n`);
    const toolCalls = demo
      ? await streamDrawingDemo(
          (event, data) => {
            if (!event) turn.fullText += data.delta;
            res.write(
              (event ? 'event: ' + event + '\n' : '') + 'data: ' + JSON.stringify(data) + '\n\n',
            );
          },
          () => closed,
          req.headers['x-socrates-tool-arguments'] === 'append-v1',
        )
      : [];
    if (research) {
      const tool = {
        id: `local-research-tool-${research.id}`,
        name: 'start_deep_research',
        input: { query: question, format: 'report' },
      };
      const result = {
        id: tool.id,
        name: tool.name,
        ok: true,
        status: 'completed',
        output: JSON.stringify({ id: research.id, status: research.status, query: question }),
      };
      for (const [event, data] of [
        ['tool_use', [tool]],
        ['tool_result', result],
      ]) {
        res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
      }
      toolCalls.push({ ...tool, ...result });
      await sleep(120);
    }
    for (const chunk of chunks) {
      if (closed) break;
      turn.fullText += chunk;
      res.write(`data: ${JSON.stringify({ delta: chunk })}\n\n`);
      await sleep(24);
    }
    if (closed) {
      turn.status = 'interrupted';
      res.end();
      return;
    }
    turn.status = 'completed';
    res.write(
      `event: turn_summary\ndata: ${JSON.stringify({ summary: 'Local stub reply — served by frontend-next/dev-stub.' })}\n\n`,
    );
    res.write('data: [DONE]\n\n');
    res.end();

    if (session) {
      const assistantClientId = body.clientTurn?.assistantClientId || `local-msg-${Date.now()}-a`;
      const index = session.messages.findIndex(
        (row) => (row.clientId || row.id) === assistantClientId,
      );
      const replyMessage = {
        id: assistantClientId,
        role: 'assistant',
        rawText: turn.fullText,
        toolCalls,
        summary: 'Local stub reply — served by frontend-next/dev-stub.',
        createdAt: new Date().toISOString(),
      };
      if (index < 0) session.messages.push(replyMessage);
      else session.messages[index] = { ...session.messages[index], ...replyMessage };
      session.updatedAt = new Date().toISOString();
    }
  }

  function handleStubbedApi(req, res, pathOnly) {
    const method = req.method || 'GET';
    const seg = pathOnly.split('/').filter(Boolean); // ['api','v2',...]

    if (pathOnly === '/api/v2/browser') {
      const host = req.headers.host ?? '';
      if (
        method !== 'POST' ||
        !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
        !/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host) ||
        req.headers.origin !== 'http://' + host ||
        req.headers['sec-fetch-site'] !== 'same-origin' ||
        !req.headers['content-type']?.startsWith('application/json')
      ) return send(res, 403, { code: 'FORBIDDEN' });
      const entry = pathToFileURL(resolve('../server/scripts/local-browser.mjs')).href;
      return void Promise.all([import(/* @vite-ignore */ entry), readJson(req)])
        .then(([module, body]) => module.localBrowser(body, res))
        .catch(() => {
          if (!res.headersSent) send(res, 503, { code: 'BROWSER_OFFLINE' });
          else res.end();
        });
    }
    if (pathOnly === '/api/v2/auth/csrf-token') {
      res.setHeader('Set-Cookie', 'csrf=local-csrf; Path=/; SameSite=Lax');
      return send(res, 200, { csrfToken: 'local-csrf', ok: true });
    }
    if (pathOnly === '/api/v2/auth/me' && method === 'GET') {
      return send(res, 200, { user: LOCAL_USER });
    }
    if (pathOnly.startsWith('/api/v2/auth/')) {
      if (pathOnly === '/api/v2/auth/logout') return send(res, 200, { ok: true });
      const route = pathOnly.slice('/api/v2/auth/'.length);
      if (route === 'reset-password' || route === 'forgot-password') {
        return send(res, 200, { ok: true });
      }
      return send(res, 200, { ok: true, user: LOCAL_USER });
    }
    if (pathOnly === '/api/v2/stt') {
      if (method === 'GET') return send(res, 200, { available: true });
      if (method === 'POST')
        return send(res, 200, { text: 'This is a stub transcription from the dev server.' });
    }
    if (pathOnly === '/api/v2/config' && method === 'GET') {
      return send(res, 200, { hasBeagleKey: true });
    }
    if (pathOnly === '/api/v2/api-keys') {
      if (method === 'GET') {
        return send(res, 200, {
          providers: [],
          presets: [
            { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com' },
            { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1' },
          ],
          builtInCapabilities: { isReasoning: true, supportsInstant: true, supportsEffort: true },
        });
      }
      if (method === 'POST') {
        return void readJson(req).then((body) =>
          send(res, 200, {
            id: `local-provider-${Date.now()}`,
            label: body.label || 'Provider',
            url: body.baseUrl || body.url || '',
            model: body.model || '',
            keyHint: 'local',
            isActive: true,
            isBuiltIn: false,
            isMultimodal: Boolean(body.isMultimodal),
            instantEncoding: body.instantEncoding ?? null,
            hasKey: true,
            createdAt: new Date().toISOString(),
            providerId: body.providerId || 'custom',
            capabilities: { isReasoning: true, supportsInstant: true, supportsEffort: true },
          }),
        );
      }
      return send(res, 200, { ok: true });
    }
    if (/^\/api\/v2\/api-keys\/[^/]+$/.test(pathOnly)) {
      if (method === 'DELETE') return send(res, 200, { ok: true });
      return void readJson(req).then((body) => send(res, 200, { ok: true, id: seg[3], ...body }));
    }

    if (pathOnly === '/api/v2/chat' && method === 'POST') {
      return void readJson(req).then((body) => {
        const text = lastUserText(body);
        send(res, 200, {
          content: isDrawingDemo(text)
            ? demoTitle
            : Array.from(text.split(/[，。！？!?\n]/)[0])
                .slice(0, 18)
                .join(''),
        });
      });
    }
    if (pathOnly === '/api/v2/chat/stream' && method === 'POST') {
      return void sendChatStreamStub(req, res);
    }
    const turnMatch = pathOnly.match(/^\/api\/v2\/chat-turns\/([^/]+)(\/events|\/interrupt)?$/);
    if (turnMatch) {
      const turn = turns.get(decodeURIComponent(turnMatch[1]));
      if (turnMatch[2] === '/interrupt') {
        if (turn && turn.status === 'running') turn.status = 'interrupted';
        return send(res, 200, { ok: true });
      }
      if (turnMatch[2] === '/events') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        const after = Number(new URL(req.url || '', 'http://local').searchParams.get('after') || 0);
        for (const frame of turn?.events ?? []) {
          if (frame.sequence > after) {
            res.write(
              `event: turn_event\ndata: ${JSON.stringify({ turnId: turn.id, ...frame })}\n\n`,
            );
          }
        }
        res.write('data: [DONE]\n\n');
        return res.end();
      }
      return send(res, 200, {
        turn: {
          id: turn?.id ?? turnMatch[1],
          status: turn?.status ?? 'completed',
          fullText: turn?.fullText ?? '',
          fullReasoning: '',
          toolCalls: [],
          usage: null,
        },
        events: turn?.events ?? [],
      });
    }

    if (pathOnly === '/api/v2/sessions') {
      if (method === 'GET') {
        const archived =
          new URL(req.url || '', 'http://local').searchParams.get('archivedOnly') === 'true';
        return send(res, 200, {
          sessions: archived ? [] : [...sessions.values()].map(sessionRow),
          nextCursor: null,
        });
      }
      if (method === 'POST') {
        return void readJson(req).then((body) => {
          const now = new Date().toISOString();
          const id =
            typeof body.id === 'string' && body.id ? body.id : `local-session-${Date.now()}`;
          const existing = sessions.get(id);
          sessions.set(id, {
            id,
            title: body.title || existing?.title || null,
            kind: body.kind || existing?.kind || 'chat',
            mode: body.mode || existing?.mode || 'chat',
            projectId: body.projectId ?? existing?.projectId ?? null,
            createdAt: existing?.createdAt || now,
            updatedAt: now,
            messages:
              Array.isArray(body.messages) && body.messages.length
                ? body.messages
                : existing?.messages || [],
          });
          send(res, 200, { id });
        });
      }
      return send(res, 200, { ok: true });
    }
    const sessionMatch = pathOnly.match(/^\/api\/v2\/sessions\/([^/]+)(\/.*)?$/);
    if (sessionMatch) {
      const id = decodeURIComponent(sessionMatch[1]);
      const rest = sessionMatch[2] || '';
      const session = ensureSession(id);
      if (rest === '/messages' && method === 'GET') {
        return send(res, 200, { messages: [], cursor: null });
      }
      if (rest === '/share') {
        return void readJson(req).then((body) =>
          send(res, 200, { token: 'local-stub-share', visibility: body.visibility ?? null }),
        );
      }
      if (rest === '/archive') return send(res, 200, { ok: true });
      if (rest === '/tags') {
        return void readJson(req).then((body) => {
          if (Array.isArray(body.tags)) session.tags = body.tags;
          send(res, 200, { ok: true, tags: session.tags ?? [] });
        });
      }
      if (method === 'GET') return send(res, 200, sessionDetail(session));
      if (method === 'DELETE') {
        sessions.delete(id);
        return send(res, 200, { ok: true });
      }
      return void readJson(req).then((body) => {
        if (body.expectedTitle !== undefined && body.expectedTitle !== session.title)
          return send(res, 200, sessionRow(session));
        if (typeof body.title === 'string') session.title = body.title;
        if (typeof body.pinned === 'boolean') session.pinned = body.pinned;
        if ('projectId' in body) session.projectId = body.projectId;
        session.updatedAt = new Date().toISOString();
        send(res, 200, { ok: true, ...sessionRow(session) });
      });
    }
    if (pathOnly.startsWith('/api/v2/shares/')) {
      const seed = sessions.get('local-stub-derivative');
      return send(res, 200, seed ? { ...sessionDetail(seed), kind: 'chat' } : { messages: [] });
    }
    if (
      pathOnly === '/api/v2/messages' ||
      /^\/api\/v2\/messages\/[^/]+\/feedback$/.test(pathOnly)
    ) {
      return send(res, 200, { ok: true });
    }

    if (pathOnly === '/api/v2/files') {
      if (method === 'GET') {
        const query =
          new URL(req.url || '', 'http://local').searchParams.get('q')?.toLowerCase() ?? '';
        return send(res, 200, {
          files: files.filter((row) => row.name.toLowerCase().includes(query)),
          nextCursor: null,
        });
      }
      if (method === 'POST') {
        return void readBody(req).then((buf) => {
          const head = buf.toString('latin1', 0, Math.min(buf.length, 8192));
          const name = /filename="([^"]+)"/.exec(head)?.[1] || 'upload';
          const mimeType =
            /Content-Type:\s*([^\r\n;]+)/i.exec(head)?.[1]?.trim() || 'application/octet-stream';
          const row = {
            id: `local-file-${Date.now()}`,
            name,
            mimeType,
            size: buf.length,
            kind: mimeType.startsWith('image/') ? 'image' : 'file',
            uploadedAt: new Date().toISOString(),
          };
          files.push(row);
          send(res, 200, row);
        });
      }
      return send(res, 200, { ok: true });
    }
    if (/^\/api\/v2\/files\/[^/]+\/raw$/.test(pathOnly)) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'no-store');
      return res.end(STUB_PNG_1PX);
    }
    if (/^\/api\/v2\/files\/[^/]+$/.test(pathOnly)) {
      const id = seg[3];
      if (method === 'DELETE') return send(res, 200, { ok: true });
      return send(res, 200, {
        ok: true,
        id,
        name: 'stub.txt',
        mimeType: 'text/plain',
        kind: 'file',
        text: 'Local stub file content — the real extractor runs in server/.',
        truncated: false,
      });
    }
    if (pathOnly === '/api/v2/artifacts') {
      if (method === 'GET') {
        const query =
          new URL(req.url || '', 'http://local').searchParams.get('q')?.toLowerCase() ?? '';
        const artifacts = [...studioArtifacts.values()]
          .filter((row) => row.title.toLowerCase().includes(query))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        return send(res, 200, { artifacts, nextCursor: null });
      }
      if (method === 'POST')
        return void readJson(req).then(({ type, title, source, language }) => {
          if (
            !['studio-checklist', 'studio-slides', 'studio-writing'].includes(type) ||
            typeof source !== 'string'
          )
            return send(res, 400, { error: 'Invalid studio document' });
          const id = crypto.randomUUID();
          const now = new Date().toISOString();
          const row = {
            id,
            type,
            title,
            source,
            language,
            visibility: 'private',
            version: 1,
            createdAt: now,
            updatedAt: now,
          };
          studioArtifacts.set(id, row);
          return send(res, 201, row);
        });
    }
    if (/^\/api\/v2\/artifacts\/[^/]+$/.test(pathOnly)) {
      const id = seg[3];
      const row = studioArtifacts.get(id);
      if (!row) return send(res, 404, { error: 'Project not found' });
      if (method === 'GET') return send(res, 200, row);
      if (method === 'PATCH')
        return void readJson(req).then(({ title, source }) => {
          if (typeof title === 'string') row.title = title;
          if (typeof source === 'string') {
            row.source = source;
            row.version += 1;
          }
          row.updatedAt = new Date().toISOString();
          return send(res, 200, row);
        });
      if (method === 'DELETE') {
        studioArtifacts.delete(id);
        return send(res, 200, { ok: true });
      }
    }

    if (pathOnly === '/api/v2/projects') {
      if (method === 'GET') return send(res, 200, { projects: [] });
      if (method === 'POST') {
        return void readJson(req).then((body) =>
          send(res, 200, {
            id: `local-project-${Date.now()}`,
            name: body.name || 'Untitled project',
            ...body,
          }),
        );
      }
      return send(res, 200, { ok: true });
    }
    if (pathOnly.startsWith('/api/v2/projects/')) {
      return void readJson(req).then((body) => send(res, 200, { ok: true, id: seg[3], ...body }));
    }

    if (pathOnly === '/api/v2/scheduled-tasks') {
      if (method === 'GET') return send(res, 200, { tasks: [] });
      if (method === 'POST') {
        return void readJson(req).then((body) =>
          send(res, 200, { id: `local-task-${Date.now()}`, status: 'idle', ...body }),
        );
      }
      return send(res, 200, { ok: true });
    }
    if (pathOnly.startsWith('/api/v2/scheduled-tasks/')) {
      if (method === 'DELETE') return send(res, 200, { ok: true });
      return void readJson(req).then((body) =>
        send(res, 200, { id: seg[3], status: 'idle', ...body }),
      );
    }

    if (pathOnly === '/api/v2/project-connectors') {
      return send(res, 200, {
        configured: true,
        connectors: STUB_CONNECTORS,
        openConnector: { available: true, cloud: false },
      });
    }
    if (pathOnly.startsWith('/api/v2/project-connectors/')) {
      const action = seg[4];
      if (action === 'connect') {
        return void readBody(req).then(() =>
          send(res, 200, { status: 'connected', displayName: 'Preview account' }),
        );
      }
      if (action === 'disconnect') {
        return void readBody(req).then(() => send(res, 200, { status: 'disconnected' }));
      }
      return send(res, 200, {
        connection: action === 'status' ? { status: 'connected' } : null,
        ...STUB_CONNECTORS.find((c) => c.id === seg[3]),
      });
    }

    if (pathOnly === '/api/v2/prompts') {
      if (method === 'GET') return send(res, 200, { templates: [] });
      if (method === 'POST') {
        return void readJson(req).then((body) =>
          send(res, 200, { id: `local-template-${Date.now()}`, ...body }),
        );
      }
      return send(res, 200, { ok: true });
    }
    if (pathOnly.startsWith('/api/v2/prompts/')) {
      return send(res, 200, { ok: true });
    }

    if (pathOnly === '/api/v2/research-jobs') {
      if (method === 'GET') {
        const sessionId = new URL(req.url || '', 'http://local').searchParams.get('sessionId');
        return send(res, 200, {
          jobs: [...researchJobs.values()]
            .reverse()
            .filter((job) => !sessionId || job.sessionId === sessionId)
            .map(researchSnapshot),
        });
      }
      if (method === 'POST')
        return void readJson(req).then((body) => {
          const existing = [...researchJobs.values()].find(
            (job) => body.idempotencyKey && job.idempotencyKey === body.idempotencyKey,
          );
          send(res, 202, { job: existing ?? researchJob(body) });
        });
      return send(res, 405, { error: 'Method not allowed' });
    }
    const jobMatch = pathOnly.match(
      /^\/api\/v2\/research-jobs\/([^/]+)(?:\/(result|cancel|retry|refine))?$/,
    );
    if (jobMatch) {
      const job = researchJobs.get(decodeURIComponent(jobMatch[1]));
      if (!job) return send(res, 404, { error: 'Research job not found' });
      const action = jobMatch[2];
      researchSnapshot(job);
      if (method === 'GET' && action === 'result') {
        const message =
          job.sessionId && job.status === 'succeeded'
            ? ensureSession(job.sessionId).messages.find(
                (item) => item.clientId === 'research-' + job.id,
              )
            : null;
        return send(res, 200, { message: message ?? null });
      }
      if (method === 'POST' && action === 'cancel') {
        job.status = 'cancelled';
        return send(res, 200, { job });
      }
      if (method === 'POST' && action === 'retry') {
        job.status = 'queued';
        job.createdAt = new Date().toISOString();
        return send(res, 202, { job });
      }
      if (method === 'POST' && action === 'refine')
        return void readJson(req).then(({ instruction }) => {
          job.status = 'cancelled';
          send(res, 202, {
            previous: job,
            job: researchJob({ ...job, idempotencyKey: null, focus: instruction }),
          });
        });
      return send(res, 200, { job });
    }

    if (pathOnly === '/api/v2/fetch-batch' && method === 'POST') {
      return void readJson(req).then((body) => {
        const urls = (Array.isArray(body.urls) ? body.urls : []).slice(0, 10);
        send(res, 200, {
          results: urls.map((url) => ({
            url,
            ok: true,
            title: url,
            content:
              'Canned fetch-batch body from the frontend-next local stub. The real extractor runs in server/.',
          })),
        });
      });
    }
    if (pathOnly === '/api/v2/search') {
      return send(res, 200, { hits: [] });
    }
    if (pathOnly === '/api/v2/notifications/public-key') {
      return send(res, 200, { publicKey: null });
    }
    if (pathOnly.startsWith('/api/v2/notifications/')) {
      return send(res, 200, { ok: true });
    }
    if (pathOnly === '/api/v2/account/usage') {
      return send(res, 200, {
        user: LOCAL_USER,
        plan: { name: 'Pro', price: 0, rank: 2, maxSessions: 0, maxKeys: 0 },
        usage: {
          sessionCount: sessions.size,
          providerCount: 0,
          graphNodes: 0,
          beagleUsed: 0,
          beagleLimit: 0,
        },
      });
    }
    if (pathOnly === '/api/v2/account/agent-keys') {
      if (method === 'GET') return send(res, 200, { keys: [] });
      if (method === 'POST') {
        return void readJson(req).then((body) =>
          send(res, 200, {
            ok: true,
            id: `local-agent-key-${Date.now()}`,
            keyId: 'local-key',
            label: body.label || 'Local key',
            scopes: body.scopes || [],
            createdAt: new Date().toISOString(),
            lastUsedAt: null,
            expiresAt: body.expiresAt ?? null,
            revokedAt: null,
            credential: 'local-stub-credential',
          }),
        );
      }
      return send(res, 200, { ok: true });
    }
    if (pathOnly.startsWith('/api/v2/account/agent-keys/')) {
      return send(res, 200, { ok: true });
    }
    if (pathOnly === '/api/v2/account/export') {
      return send(res, 200, { exportedAt: new Date().toISOString(), stub: true });
    }
    if (pathOnly === '/api/v2/users/me/preferences') {
      return void readJson(req).then((body) =>
        send(res, 200, { preferences: body.preferences ?? body }),
      );
    }
    if (pathOnly === '/api/v2/users/me') {
      return void readJson(req).then((body) => send(res, 200, { ...LOCAL_USER, ...body }));
    }
    if (pathOnly === '/api/v2/memory') {
      if (method === 'GET') return send(res, 200, { memories: [], nextCursor: null });
      if (method === 'POST') {
        return void readJson(req).then((body) =>
          send(res, 200, { id: `local-memory-${Date.now()}`, enabled: true, ...body }),
        );
      }
      return send(res, 200, { ok: true });
    }
    if (pathOnly.startsWith('/api/v2/memory/')) {
      return void readBody(req).then(() => send(res, 200, { ok: true }));
    }
    if (pathOnly === '/api/mistakes' && method === 'GET') {
      return send(res, 200, { items: localMistakes, total: localMistakes.length });
    }
    const mistakeMatch = pathOnly.match(/^\/api\/mistakes\/([^/]+)$/);
    if (mistakeMatch) {
      const id = decodeURIComponent(mistakeMatch[1]);
      const index = localMistakes.findIndex((item) => item.id === id);
      if (method === 'PATCH') {
        return void readJson(req).then((body) => {
          if (index < 0) return send(res, 404, { message: 'Not found' });
          localMistakes[index] = { ...localMistakes[index], ...body };
          return send(res, 200, localMistakes[index]);
        });
      }
      if (method === 'DELETE') {
        if (index >= 0) localMistakes.splice(index, 1);
        return send(res, 200, { deleted: index >= 0 ? 1 : 0 });
      }
    }
    if (pathOnly === '/api/knowledge-boundary' && method === 'GET') {
      return send(res, 200, {
        items: localKnowledgeNodes,
        summary: learningSummary(),
      });
    }

    /* Catch-all: keep hydration reads quiet when the real API is absent,
       mirroring the legacy stub. One superset body satisfies the list
       readers across directory surfaces; mutations acknowledge. */
    if (method === 'GET' || method === 'HEAD') {
      return send(res, 200, {
        ok: true,
        stub: true,
        items: [],
        list: [],
        sessions: [],
        files: [],
        artifacts: [],
        tasks: [],
        projects: [],
        templates: [],
        jobs: [],
        hits: [],
        results: [],
        messages: [],
        memories: [],
        keys: [],
        connectors: [],
        mistakes: [],
        concepts: [],
        nodes: [],
        edges: [],
        cursor: null,
        nextCursor: null,
        count: 0,
        total: 0,
        summary: { total: 0, fuzzy: 0, internalized: 0, blank: 0 },
      });
    }
    return void readBody(req).then(() => send(res, 200, { ok: true, stub: true }));
  }

  return {
    name: 'local-api-stub',
    enforce: 'pre',
    configureServer(server) {
      let cachedUp = false;
      let lastProbeAt = 0;
      let pendingProbe = null;
      const isBackendUp = () => {
        if (cachedUp) return Promise.resolve(true);
        const now = Date.now();
        if (pendingProbe) return pendingProbe;
        if (now - lastProbeAt < 3000) return Promise.resolve(false);
        pendingProbe = probeBackend().then((up) => {
          lastProbeAt = Date.now();
          cachedUp = up;
          pendingProbe = null;
          return up;
        });
        return pendingProbe;
      };

      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url || '';
        const [pathOnly] = rawUrl.split('?');
        if (!pathOnly.startsWith('/api/')) return next();
        if (!localAuthBypass) return next();
        if (forceAuthBypass) return handleStubbedApi(req, res, pathOnly);
        return void isBackendUp().then((up) => {
          if (up) return next();
          handleStubbedApi(req, res, pathOnly);
        });
      });
    },
  };
}
