// @ts-check
/*
 * Native core tools are always attached to the model; connected-app actions
 * stay in a searchable catalog. `search_connectors` activates its matches so
 * the next hop supplies their schemas, and a direct core call never needs a
 * discovery hop first.
 */
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import { runToolLoop } from '../src/routes/chat/pipeline/toolLoop.js';
import { createToolLoopState } from '../src/routes/chat/pipeline/turnState.js';
import { createToolTurnPolicy } from '../src/services/tools/toolTurnPolicy.js';
import {
  buildConnectorCatalog,
  createConnectorActivation,
  splitInitialToolNames,
} from '../src/services/integrations/connectorCatalog.js';
import {
  GET_CONNECTOR_SPEC_TOOL,
  SEARCH_CONNECTORS_TOOL,
} from '../src/services/integrations/connectorDiscovery.js';
import { GITHUB_TOOL, GITEE_TOOL } from '../src/services/integrations/connectorTools.js';
import { INTELLIGENT_UI_PROVIDER_TOOL } from '../src/services/intelligentUi.js';
import { TOOL_NAMES } from '../src/services/tools/toolNames.js';
import { encrypt, deriveEncryptionKey, sessionSecret } from '../src/lib/crypto.js';
import { createChatTiming } from '../src/lib/chatTiming.js';
import { createTurnWatchdog, turnWatchdogLimits } from '../src/lib/turnWatchdog.js';

const originalFetch = globalThis.fetch;
const originalSummaryKnob = process.env.CHAT_TOOL_SUMMARY;
const originalSessionSecret = process.env.SESSION_SECRET;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalSessionSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = originalSessionSecret;
  if (originalSummaryKnob === undefined) delete process.env.CHAT_TOOL_SUMMARY;
  else process.env.CHAT_TOOL_SUMMARY = originalSummaryKnob;
});

/** @param {unknown} value */
const frame = (value) => `data: ${JSON.stringify(value)}\n\n`;

/** @param {string} content */
const stopFrame = (content) =>
  frame({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) + 'data: [DONE]\n\n';

/**
 * @param {string} id
 * @param {string} name
 * @param {unknown} args
 */
const toolFrame = (id, name, args) =>
  frame({
    choices: [
      {
        delta: {
          tool_calls: [
            {
              index: 0,
              id,
              type: 'function',
              function: { name, arguments: JSON.stringify(args) },
            },
          ],
        },
        finish_reason: 'tool_calls',
      },
    ],
  }) + 'data: [DONE]\n\n';

function createToolContext(withGithub = false, withGitee = false) {
  const connections = withGitee ? { gitee: {
    accessTokenCiphertext: encrypt('synthetic-test-token', deriveEncryptionKey(sessionSecret())),
  } } : {};
  const toolDefs = [
    SEARCH_CONNECTORS_TOOL,
    GET_CONNECTOR_SPEC_TOOL,
    INTELLIGENT_UI_PROVIDER_TOOL,
    ...(withGithub ? [GITHUB_TOOL] : []),
    ...(withGitee ? [GITEE_TOOL] : []),
  ];
  const toolNames = toolDefs.map((definition) => definition.function.name);
  const connectorCatalog = buildConnectorCatalog(
    { connectorConnectionsByProvider: { ...(withGithub ? { github: {} } : {}), ...connections } },
  );
  const schemas = new Map(
    toolDefs.map((definition) => [definition.function.name, definition.function.parameters]),
  );
  const registryEntries = new Map(
    toolNames.map((name) => [
      name,
      {
        enabled: true,
        pure: true,
        sessionSerial:
          name === TOOL_NAMES.renderIntelligentUi
            ? 'intelligent-ui'
            : name === TOOL_NAMES.searchConnectors || name === TOOL_NAMES.getConnectorSpec
              ? 'connector-discovery'
              : false,
      },
    ]),
  );
  const initialToolNames = splitInitialToolNames(toolNames, connectorCatalog).sort();
  return {
    toolPolicy: createToolTurnPolicy({ reasoningEffort: 'none' }),
    toolRegistry: { get: (/** @type {string} */ name) => registryEntries.get(name) || null },
    toolDefs,
    toolNames,
    initialToolNames,
    initialToolDefs: toolDefs.filter((definition) =>
      initialToolNames.includes(definition.function.name),
    ),
    schemaForTool: (/** @type {string} */ name) => schemas.get(name) || null,
    toolExamples: {},
    connectorConnectionsByProvider: connections,
    projectConnectorConnectionsByProvider: {},
    connectorCatalog,
    connectorActivation: createConnectorActivation(),
  };
}

/**
 * @param {string[]} replies
 * @param {ReturnType<typeof createToolContext>} context
 */
async function runTurn(replies, context) {
  process.env.CHAT_TOOL_SUMMARY = '0';
  /** @type {Record<string, any>[]} */
  const bodies = [];
  let connectorRequests = 0;
  globalThis.fetch = async (
    /** @type {string | URL | Request} */ _url,
    /** @type {{ body?: unknown } | undefined} */ options,
  ) => {
    if (String(_url).startsWith('https://gitee.com/api/v5/user/repos?')) {
      assert.equal(new URL(String(_url)).searchParams.get('access_token'), 'synthetic-test-token');
      connectorRequests++;
      return Response.json([{ id: 1, full_name: 'demo/heat-solver', private: false,
        html_url: 'https://gitee.com/demo/heat-solver' }]);
    }
    assert.ok(String(_url).startsWith('https://llm.example.test/'), 'only fixture endpoints');
    bodies.push(JSON.parse(String(options?.body)));
    return new Response(replies[Math.min(bodies.length - 1, replies.length - 1)]);
  };
  const state = createToolLoopState();
  const content = [];
  const outcome = await runToolLoop({
    req: /** @type {any} */ ({ userId: 'user-test', body: {} }),
    emitter: /** @type {any} */ ({
      content: (/** @type {string} */ chunk) => content.push(chunk),
      reasoning: () => {},
      event: () => {},
      toolCallDelta: () => {},
      fatal: () => {},
    }),
    timing: createChatTiming(),
    watchdog: createTurnWatchdog(turnWatchdogLimits()),
    abortController: new AbortController(),
    turnId: null,
    sessionIdFromQuery: null,
    projectIdFromBody: null,
    provider: /** @type {any} */ ({
      url: 'https://llm.example.test/v1',
      keyPlaintext: 'test-only',
      model: 'test-model',
    }),
    finalMessages: /** @type {any} */ ([{ role: 'user', content: '生成' }]),
    safeExtraBody: undefined,
    mode: 'chat',
    temperature: 0.3,
    maxTokens: undefined,
    reasoning_effort: 'none',
    responseSpeed: 'standard',
    toolCtxPromise: /** @type {any} */ (Promise.resolve(context)),
    turnEvents: /** @type {any} */ ({
      generation: () => {},
      reasoning: () => {},
      toolArguments: () => {},
      registerSources: () => {},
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
    promptTokens: 4,
    reportTtfb: () => {},
    checkpointTurn: () => {},
    clearTurnTimer: () => {},
  });
  return { outcome, bodies, state, content, connectorRequests };
}

test(
  'core tools are attached on the first hop and run without discovery',
  { timeout: 5000 },
  async () => {
    const visualArgs = {
      nodes: [
        {
          type: 'visualization',
          template: 'bar',
          payload: { categories: ['A'], series: [{ data: [1] }] },
        },
      ],
    };
    const replies = [
      toolFrame('render-1', TOOL_NAMES.renderIntelligentUi, visualArgs),
      stopFrame('Done.'),
    ];
    const { outcome, bodies, state, content } = await runTurn(replies, createToolContext());
    const hasTool = (
      /** @type {Record<string, any> | undefined} */ body,
      /** @type {string} */ name,
    ) => Boolean(body?.tools?.some((/** @type {any} */ tool) => tool.function?.name === name));
    assert.equal(outcome, undefined);
    assert.equal(bodies.length, 2, 'render call then prose hop');
    assert.equal(hasTool(bodies[0], TOOL_NAMES.renderIntelligentUi), true);
    assert.deepEqual(
      state.executedToolCalls.map((call) => call.name),
      [TOOL_NAMES.renderIntelligentUi],
    );
    assert.equal(state.executedToolCalls.at(-1)?.status, 'completed');
    assert.equal(state.fullText, 'Done.');
    assert.equal(content.join(''), 'Done.');
  },
);

test(
  'search_connectors activates a connected-app tool for the next hop',
  { timeout: 5000 },
  async () => {
    const context = createToolContext(true);
    const replies = [
      toolFrame('search-1', TOOL_NAMES.searchConnectors, { query: 'github repositories' }),
      stopFrame('Found the repositories.'),
    ];
    const { outcome, bodies, state } = await runTurn(replies, context);
    const hasTool = (
      /** @type {Record<string, any> | undefined} */ body,
      /** @type {string} */ name,
    ) => Boolean(body?.tools?.some((/** @type {any} */ tool) => tool.function?.name === name));
    assert.equal(outcome, undefined);
    assert.equal(hasTool(bodies[0], 'github_list_repos'), false, 'connected action starts hidden');
    assert.equal(
      hasTool(bodies[1], 'github_list_repos'),
      true,
      'search activates the match for the next hop',
    );
    assert.equal(context.connectorActivation.has('github_list_repos'), true);
    assert.deepEqual(
      state.executedToolCalls.map((call) => call.name),
      [TOOL_NAMES.searchConnectors],
    );
    assert.equal(state.fullText, 'Found the repositories.');
  },
);

test('a successful connected-repository lookup followed by silence is synthesized without repeating the lookup', async () => {
  process.env.SESSION_SECRET = randomBytes(32).toString('hex');
  const context = createToolContext(false, true);
  const lookup = frame({ choices: [{ delta: { content: 'I will check the repositories.' } }] }) +
    toolFrame('repo-1', 'gitee_list_repos', { query: 'heat' });
  const replies = [
    toolFrame('discover-1', TOOL_NAMES.searchConnectors, { query: 'gitee repositories' }),
    lookup,
    stopFrame(''),
    stopFrame('I found demo/heat-solver.'),
  ];
  const { bodies, state, connectorRequests } = await runTurn(replies, context);
  assert.equal(connectorRequests, 1);
  assert.equal(state.executedToolCalls.at(-1)?.status, 'completed');
  assert.match(JSON.stringify(bodies[2].messages.at(-1)), /demo\/heat-solver/);
  assert.equal(bodies.length, 4, 'a real answer is still needed after successful lookup');
  assert.equal(bodies[3].tool_choice, 'none');
  assert.equal(JSON.stringify(bodies[3].tools), JSON.stringify(bodies[2].tools));
  assert.match(state.fullText, /I found demo\/heat-solver/);
});
