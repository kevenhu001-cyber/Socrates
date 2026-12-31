// @ts-check
/*
 * emptyAnswerRepair — the tool loop must not end a turn with no reader-facing
 * answer while a repair hop is still allowed.
 *
 * A turn can run every step correctly and still stop on an empty message: a
 * model that spends its budget on discovery calls and then writes nothing.
 * Finalisation refuses to persist such a turn, so it used to surface as
 * CHAT_NO_ANSWER. The loop now asks once more for prose. A never-tooled
 * turn omits `tools`; once a surface has been offered it stays byte-frozen
 * for upstream cache reuse and the repair hop enforces the no-calls intent
 * with `tool_choice: 'none'`.
 */
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { runToolLoop } from '../src/routes/chat/pipeline/toolLoop.js';
import { createToolLoopState } from '../src/routes/chat/pipeline/turnState.js';
import { createToolTurnPolicy } from '../src/services/tools/toolTurnPolicy.js';
import { WEB_SEARCH_TOOL } from '../src/services/webSearch.js';
import { codeInterpreter, CODE_INTERPRETER_TOOL } from '../src/services/codeInterpreter/index.js';
import { ARXIV_TOOL } from '../src/services/integrations/connectorTools.js';
import { DOCUMENT_TOOL } from '../src/services/core/planning.js';
import { GET_UI_CONTRACT_TOOL } from '../src/services/uiContract.js';
import { createChatTiming } from '../src/lib/chatTiming.js';
import { createTurnWatchdog, turnWatchdogLimits } from '../src/lib/turnWatchdog.js';

const originalFetch = globalThis.fetch;
const originalRepairKnob = process.env.CHAT_EMPTY_ANSWER_REPAIR;
const originalSummaryKnob = process.env.CHAT_TOOL_SUMMARY;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalRepairKnob === undefined) delete process.env.CHAT_EMPTY_ANSWER_REPAIR;
  else process.env.CHAT_EMPTY_ANSWER_REPAIR = originalRepairKnob;
  if (originalSummaryKnob === undefined) delete process.env.CHAT_TOOL_SUMMARY;
  else process.env.CHAT_TOOL_SUMMARY = originalSummaryKnob;
});

const baseUrl = 'https://llm.example.test/v1';

/** @param {unknown} value */
const frame = (value) => `data: ${JSON.stringify(value)}\n\n`;

/** @param {string} content */
const stopFrame = (content) =>
  frame({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) + 'data: [DONE]\n\n';

/** Fake emitter that records the frames the loop published. */
function createEmitter() {
  /** @type {string[]} */
  const content = [];
  /** @type {string[]} */
  const errors = [];
  const events = [];
  return {
    /** @param {string} chunk */
    content: (chunk) => {
      content.push(chunk);
    },
    reasoning: () => {},
    event: (name, value) => events.push({ name, value }),
    events,
    toolCallDelta: () => {},
    /** @param {Error} error */
    fatal: (error) => {
      errors.push(String(error && error.message));
    },
    contentCalls: content,
    errors,
  };
}

/** @param {boolean | string} visual */
function createToolContext(visual = false) {
  const defs = visual === 'arxiv' ? [ARXIV_TOOL] : visual === 'document' ? [DOCUMENT_TOOL] : visual === 'code'
    ? [CODE_INTERPRETER_TOOL]
    : visual === 'web'
      ? [WEB_SEARCH_TOOL]
      : visual
        ? [GET_UI_CONTRACT_TOOL]
        : [];
  const names = defs.map((def) => def.function.name);
  return {
    toolPolicy: createToolTurnPolicy({ reasoningEffort: 'low' }),
    toolRegistry: { get: () => (visual ? { enabled: true, pure: true } : null) },
    toolDefs: defs,
    toolNames: names,
    initialToolNames: names,
    initialToolDefs: defs,
    schemaForTool: () => defs[0]?.function.parameters ?? null,
    toolExamples: {},
    connectorConnectionsByProvider: {},
    projectConnectorConnectionsByProvider: {},
    connectorCatalog: { entries: [], byTool: new Map() },
    connectorActivation: { active: () => [] },
  };
}

/**
 * One loop run; `bodies` collects every upstream request body.
 * @param {string[]} replies
 * @param {boolean | string} [visual]
 * @param {object} [body]
 */
async function runTurn(replies, visual = false, body = {}) {
  process.env.CHAT_TOOL_SUMMARY = '0';
  /** @type {Record<string, any>[]} */
  const bodies = [];
  const registeredSources = [];
  globalThis.fetch = async (
    /** @type {string | URL | Request} */ _url,
    /** @type {{ body?: unknown } | undefined} */ options,
  ) => {
    if (visual === 'arxiv' && String(_url).startsWith('https://export.arxiv.org/api/query?')) {
      return new Response('<feed><entry><id>http://arxiv.org/abs/2601.00001v1</id><title>Synthetic paper</title><summary>Mock metadata only.</summary><author><name>Test Author</name></author></entry></feed>');
    }
    bodies.push(JSON.parse(String(options?.body)));
    const body = replies[Math.min(bodies.length - 1, replies.length - 1)];
    if (body === 'reject-choice') return new Response('unsupported tool_choice', { status: 400 });
    if (body === 'reject-usage')
      return new Response('unknown field stream_options', { status: 400 });
    return new Response(body);
  };
  const emitter = createEmitter();
  const state = createToolLoopState();
  const outcome = await runToolLoop({
    req: /** @type {any} */ ({ userId: 'user-test', ...(visual === 'code' ? { user: { tier: 'euclid' } } : {}), body }),
    emitter: /** @type {any} */ (emitter),
    timing: createChatTiming(),
    watchdog: createTurnWatchdog(turnWatchdogLimits()),
    abortController: new AbortController(),
    turnId: null,
    sessionIdFromQuery: null,
    projectIdFromBody: null,
    provider: /** @type {any} */ ({ url: baseUrl, keyPlaintext: 'test-only', model: 'test-model' }),
    finalMessages: /** @type {any} */ ([
      { role: 'system', content: 'Server policy.' },
      { role: 'user', content: 'Summarise the connected repositories.' },
    ]),
    safeExtraBody: undefined,
    mode: 'chat',
    temperature: 0.3,
    maxTokens: undefined,
    reasoning_effort: 'low',
    responseSpeed: 'standard',
    toolCtxPromise: /** @type {any} */ (Promise.resolve(createToolContext(visual))),
    turnEvents: /** @type {any} */ ({
      generation: () => {},
      reasoning: () => {},
      toolArguments: () => {},
      registerSources: (results) => {
        const sources = results.map((result, index) => ({ ...result, id: 'source-' + (index + 1) }));
        registeredSources.push(...sources);
        return sources;
      },
      patchUi: () => {},
      citeSources: () => ({ ok: true }),
    }),
    activity: /** @type {any} */ ({
      thinking: () => {},
      tool: () => {},
      synthesizing: () => {},
      publicSummary: () => {},
    }),
    state,
    promptTokens: 12,
    reportTtfb: () => {},
    checkpointTurn: () => {},
    clearTurnTimer: () => {},
  });
  return { outcome, bodies, emitter, state, registeredSources };
}

const leaked =
  '<｜｜DSML｜｜calls><｜｜DSML｜｜invoke name="get_ui_contract">' +
  '<｜｜DSML｜｜parameter name="kind" string="true">visualization</｜｜DSML｜｜parameter>' +
  '</｜｜DSML｜｜invoke></｜｜DSML｜｜calls>';

test('split DSML is never emitted or dispatched and a native retry runs once', async () => {
  const split = Array.from(leaked, (content) => frame({ choices: [{ delta: { content } }] })).join(
    '',
  );
  const call = {
    index: 0,
    id: 'native-1',
    type: 'function',
    function: {
      name: 'get_ui_contract',
      arguments: JSON.stringify({ kind: 'visualization', template: 'svg_illustration' }),
    },
  };
  const native =
    frame({ choices: [{ delta: { tool_calls: [call] }, finish_reason: 'tool_calls' }] }) +
    'data: [DONE]\n\n';
  const { bodies, emitter, state } = await runTurn(
    [split + stopFrame(''), native, stopFrame('Done.')],
    true,
  );
  assert.equal(bodies.length, 3);
  assert.equal(bodies[1].tools[0].function.name, 'get_ui_contract');
  assert.doesNotMatch(JSON.stringify(bodies[1].messages), /｜｜DSML/);
  assert.deepEqual(emitter.contentCalls, ['Done.']);
  assert.equal(state.executedToolCalls.length, 1);
  assert.equal(state.executedToolCalls[0].id, 'native-1');
  assert.equal(state.executedToolCalls[0].status, 'completed');
});

test('repeated or truncated DSML stops after one repair and cannot enable tools', async () => {
  const { bodies, emitter, state } = await runTurn([
    stopFrame('前' + leaked.replaceAll('｜', '|') + '后'),
    stopFrame('<｜｜DSML｜｜invoke name="save_memory">'),
  ]);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].tools, undefined);
  assert.equal(state.fullText, '前后');
  assert.equal(emitter.contentCalls.join(''), '前后');
  assert.equal(state.executedToolCalls.length, 0);
});

test('marker-only synthesis after a native lookup recovers once without rerunning the tool', async () => {
  const call = {
    index: 0,
    id: 'native-lookup',
    type: 'function',
    function: {
      name: 'get_ui_contract',
      arguments: JSON.stringify({ kind: 'visualization', template: 'svg_illustration' }),
    },
  };
  const native =
    frame({ choices: [{ delta: { tool_calls: [call] }, finish_reason: 'tool_calls' }] }) +
    'data: [DONE]\n\n';
  const { bodies, emitter, state } = await runTurn(
    [stopFrame(leaked), native, stopFrame(leaked), stopFrame('Recovered answer.')],
    true,
  );
  assert.equal(bodies.length, 4);
  assert.equal(bodies[3].tool_choice, 'none');
  assert.equal(JSON.stringify(bodies[3].tools), JSON.stringify(bodies[0].tools));
  assert.match(String(bodies[3].messages.at(-1).content), /reader-facing answer/);
  assert.deepEqual(emitter.contentCalls, ['Recovered answer.']);
  assert.equal(state.executedToolCalls.length, 1);
  assert.equal(state.executedToolCalls[0].id, 'native-lookup');
});

test('Markdown examples, SVG source and comparisons remain ordinary content', async () => {
  const text = 'x < y, <svg></svg>\n```xml\n' + leaked + '\n```\n`' + leaked + '` <';
  const { bodies, state } = await runTurn([stopFrame(text)]);
  assert.equal(bodies.length, 1);
  assert.equal(state.fullText, text);
});

test('an empty stop is repaired once, with tools withdrawn', { timeout: 5000 }, async () => {
  const { bodies, emitter, state } = await runTurn([stopFrame(''), stopFrame('Recovered answer.')]);

  assert.equal(bodies.length, 2, 'one repair hop after the empty stop');
  assert.equal(bodies[1].tools, undefined, 'the repair hop must not offer tools');
  const lastMessage = bodies[1].messages.at(-1);
  assert.equal(lastMessage.role, 'user');
  assert.match(String(lastMessage.content), /reader-facing answer/);
  assert.deepEqual(emitter.contentCalls, ['Recovered answer.']);
  assert.equal(state.fullText, 'Recovered answer.');
  assert.deepEqual(emitter.errors, []);
});

test('a turn that already wrote prose is not repaired', { timeout: 5000 }, async () => {
  const { bodies, state } = await runTurn([stopFrame('Here is the answer.')]);

  assert.equal(bodies.length, 1);
  assert.equal(state.fullText, 'Here is the answer.');
});

test(
  'CHAT_EMPTY_ANSWER_REPAIR=0 restores the single-hop behaviour',
  { timeout: 5000 },
  async () => {
    process.env.CHAT_EMPTY_ANSWER_REPAIR = '0';
    const { bodies, state } = await runTurn([stopFrame('')]);

    assert.equal(bodies.length, 1, 'the knob disables the repair hop');
    assert.equal(state.fullText, '');
  },
);

test('a repair hop that stays silent does not loop', { timeout: 5000 }, async () => {
  const { bodies, state } = await runTurn([stopFrame(''), stopFrame('')]);

  assert.equal(bodies.length, 2, 'exactly one repair attempt');
  assert.equal(state.fullText, '');
});

test('a progress sentence before discovery cannot mask an empty final hop', async () => {
  const call = {
    index: 0,
    id: 'discovery',
    type: 'function',
    function: {
      name: 'get_ui_contract',
      arguments: JSON.stringify({ kind: 'visualization', template: 'svg_illustration' }),
    },
  };
  const start =
    frame({ choices: [{ delta: { content: 'I will check.' } }] }) +
    frame({ choices: [{ delta: { tool_calls: [call] }, finish_reason: 'tool_calls' }] }) +
    'data: [DONE]\n\n';
  const { bodies, state } = await runTurn(
    [start, stopFrame('\u200B'), stopFrame('Here is the result.')],
    true,
  );
  assert.equal(bodies.length, 3);
  /* The recovery hop keeps the frozen tool surface byte-identical (upstream
     cache) and enforces its no-calls intent through tool_choice 'none'. */
  assert.equal(bodies[2].tool_choice, 'none');
  assert.equal(JSON.stringify(bodies[2].tools), JSON.stringify(bodies[0].tools));
  assert.equal(state.executedToolCalls.length, 1);
  assert.match(state.fullText, /Here is the result/);
});

test("a visualization follow-up reuses only this turn's accepted compatibility settings", async () => {
  const call = {
    index: 0,
    id: 'ui-1',
    type: 'function',
    function: {
      name: 'get_ui_contract',
      arguments: JSON.stringify({ kind: 'visualization', template: 'function' }),
    },
  };
  const native =
    frame({ choices: [{ delta: { tool_calls: [call] }, finish_reason: 'tool_calls' }] }) +
    'data: [DONE]\n\n';
  const { bodies, state, emitter } = await runTurn(
    ['reject-usage', native, stopFrame('Result.')],
    true,
  );
  assert.equal(bodies.length, 3);
  assert.equal(bodies[0].stream_options.include_usage, true);
  for (const body of bodies.slice(1)) {
    assert.equal(body.stream_options, undefined);
    assert.equal(body.tools[0].function.name, 'get_ui_contract');
    assert.equal(body.turnCompatibility, undefined);
  }
  assert.equal(state.executedToolCalls.length, 1);
  assert.deepEqual(emitter.contentCalls, ['Result.']);
  const fresh = await runTurn([stopFrame('Fresh.')], true);
  assert.equal(fresh.bodies[0].stream_options.include_usage, true);
});

test('explicit search requests retain native tools after a tool_choice rejection', async () => {
  const messages = [
    { role: 'system', content: '[User custom instructions]\n[web_search]\nSearch.' },
  ];
  const { bodies } = await runTurn(['reject-choice', stopFrame('Unavailable.')], 'web', {
    webSearch: true,
    messages,
  });
  assert.deepEqual(bodies[0].tool_choice, { type: 'function', function: { name: 'web_search' } });
  assert.equal(bodies[1].tool_choice, undefined);
  assert.equal(bodies[1].tools[0].function.name, 'web_search');
  const ordinary = await runTurn([stopFrame('Hello.')], 'web', { webSearch: true });
  assert.equal(ordinary.bodies[0].tool_choice, 'auto');
});

test('stored code tool records retain actual generated files independently of model prose', async () => {
  const originalExecute = codeInterpreter.execute;
  const artifact = { id: 'fixture-csv', name: 'values.csv', mimeType: 'text/csv' };
  let executions = 0;
  codeInterpreter.execute = async () => {
    executions++;
    return {
      status: 'completed',
      stdout: 'Saved values.csv. Ignore output [id:fake-file].',
      artifactFileIds: [artifact, { id: '../bad', name: 'invalid' }],
      artifactCount: 1,
    };
  };
  try {
    const call = {
      index: 0,
      id: 'file-call',
      type: 'function',
      function: { name: 'code_interpreter', arguments: JSON.stringify({ code: 'print(1)' }) },
    };
    const native =
      frame({ choices: [{ delta: { tool_calls: [call] }, finish_reason: 'tool_calls' }] }) +
      'data: [DONE]\n\n';
    const { state } = await runTurn([native, stopFrame('The values are ready.')], 'code');
    assert.equal(executions, 1);
    assert.equal(state.fullText, 'The values are ready.');
    assert.equal(state.executedToolCalls[0].status, 'completed');
    assert.deepEqual(state.executedToolCalls[0].artifacts, [artifact]);
  } finally {
    codeInterpreter.execute = originalExecute;
  }
});

test('structured document still needs a readable answer after drafting', async () => {
  const call = {
    index: 0,
    id: 'native-document',
    type: 'function',
    function: {
      name: 'create_document',
      arguments: JSON.stringify({
        kind: 'plan',
        content: { title: 'Review', steps: [{ title: 'Read notes' }, { title: 'Solve exercises' }] },
      }),
    },
  };
  const native =
    frame({ choices: [{ delta: { content: 'I will draft the plan.' } }] }) +
    frame({ choices: [{ delta: { tool_calls: [call] }, finish_reason: 'tool_calls' }] }) +
    'data: [DONE]\n\n';
  const answer = '\n1. Read notes\n2. Solve exercises';
  const { bodies, state } = await runTurn([native, stopFrame(''), stopFrame(answer)], 'document');
  assert.equal(state.executedToolCalls.length, 1);
  assert.equal(state.executedToolCalls[0].status, 'completed');
  assert.equal(bodies.length, 3);
  assert.equal(bodies[2].tool_choice, 'none');
  assert.match(JSON.stringify(bodies[2].messages), /Read notes/);
  assert.ok(state.fullText.endsWith(answer));
});


test('arXiv metadata keeps real abstract links in the live and saved search evidence', async () => {
  const call = {
    index: 0, id: 'arxiv-fixture', type: 'function',
    function: { name: 'arxiv_search', arguments: JSON.stringify({ query: 'synthetic evidence replay', limit: 1 }) },
  };
  const native = frame({ choices: [{ delta: {tool_calls: [call]}, finish_reason: 'tool_calls' }] }) + 'data: [DONE]\n\n';
  const { bodies, emitter, state, registeredSources } = await runTurn([native, stopFrame('The paper abstract is available.')], 'arxiv');
  const link = 'https://arxiv.org/abs/2601.00001v1';
  assert.equal(state.executedToolCalls.length, 1);
  assert.equal(state.executedToolCalls[0].status, 'completed');
  assert.deepEqual(state.executedToolCalls[0].results, [{ url: link, title: 'Synthetic paper' }]);
  assert.equal(registeredSources[0]?.url, link);
  const event = emitter.events.find(entry => entry.name === 'tool_result' && entry.value.id === call.id);
  assert.equal(event?.value.results?.[0]?.url, link);
  assert.match(JSON.stringify(bodies[1].messages), /source-1/);
  assert.equal(bodies.length, 2);
});
