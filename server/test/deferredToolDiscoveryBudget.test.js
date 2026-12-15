// @ts-check
/*
 * Deferred-tool discovery is a three-step contract: search, read the spec,
 * then call the activated tool. Instant mode must still leave that third
 * step callable; otherwise the model does exactly what the discovery prompt
 * says and the turn closes before the activated schema is ever supplied.
 */
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';

import { runToolLoop } from '../src/routes/chat/pipeline/toolLoop.js';
import { createToolLoopState } from '../src/routes/chat/pipeline/turnState.js';
import { createToolTurnPolicy } from '../src/services/tools/toolTurnPolicy.js';
import {
  addDeferredCoreTools,
  buildConnectorCatalog,
  createConnectorActivation,
  splitInitialToolNames,
} from '../src/services/integrations/connectorCatalog.js';
import {
  GET_CONNECTOR_SPEC_TOOL,
  SEARCH_CONNECTORS_TOOL,
} from '../src/services/integrations/connectorDiscovery.js';
import { INTELLIGENT_UI_PROVIDER_TOOL } from '../src/services/intelligentUi.js';
import { TOOL_NAMES } from '../src/services/tools/toolNames.js';
import { createChatTiming } from '../src/lib/chatTiming.js';
import { createTurnWatchdog, turnWatchdogLimits } from '../src/lib/turnWatchdog.js';

const originalFetch = globalThis.fetch;
const originalSummaryKnob = process.env.CHAT_TOOL_SUMMARY;

afterEach(() => {
  globalThis.fetch = originalFetch;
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

function createDeferredToolContext() {
  const toolDefs = [SEARCH_CONNECTORS_TOOL, GET_CONNECTOR_SPEC_TOOL, INTELLIGENT_UI_PROVIDER_TOOL];
  const toolNames = toolDefs.map((definition) => definition.function.name);
  const connectorCatalog = addDeferredCoreTools(
    buildConnectorCatalog({}),
    toolDefs,
    new Set([TOOL_NAMES.renderIntelligentUi]),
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
    connectorConnectionsByProvider: {},
    projectConnectorConnectionsByProvider: {},
    connectorCatalog,
    connectorActivation: createConnectorActivation(),
  };
}

test(
  'instant mode offers a deferred tool after search and spec discovery',
  { timeout: 5000 },
  async () => {
    process.env.CHAT_TOOL_SUMMARY = '0';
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
      toolFrame('search-1', TOOL_NAMES.searchConnectors, { query: 'visualization chart' }),
      toolFrame('spec-1', TOOL_NAMES.getConnectorSpec, { tool: TOOL_NAMES.renderIntelligentUi }),
      toolFrame('render-1', TOOL_NAMES.renderIntelligentUi, visualArgs),
      stopFrame('Done.'),
    ];
    /** @type {Record<string, any>[]} */
    const bodies = [];
    globalThis.fetch = async (
      /** @type {string | URL | Request} */ _url,
      /** @type {{ body?: unknown } | undefined} */ options,
    ) => {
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
      toolCtxPromise: /** @type {any} */ (Promise.resolve(createDeferredToolContext())),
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

    const hasRenderTool = (/** @type {Record<string, any> | undefined} */ body) =>
      Boolean(
        body?.tools?.some(
          (/** @type {any} */ tool) => tool.function?.name === TOOL_NAMES.renderIntelligentUi,
        ),
      );
    assert.equal(outcome, undefined);
    assert.equal(bodies.length, 4, 'search, spec, activated render call, then the prose hop');
    assert.equal(hasRenderTool(bodies[0]), false, 'the render schema starts deferred');
    assert.equal(hasRenderTool(bodies[1]), false, 'the spec has not activated it yet');
    assert.equal(
      hasRenderTool(bodies[2]),
      true,
      'the activated schema is supplied on the next hop',
    );
    assert.deepEqual(
      state.executedToolCalls.map((call) => call.name),
      [TOOL_NAMES.searchConnectors, TOOL_NAMES.getConnectorSpec, TOOL_NAMES.renderIntelligentUi],
    );
    assert.equal(state.executedToolCalls.at(-1)?.status, 'completed');
    assert.equal(state.fullText, 'Done.');
    assert.equal(content.join(''), 'Done.');
  },
);
