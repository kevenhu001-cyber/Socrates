import test from 'node:test';
import assert from 'node:assert/strict';
import { createToolRegistry } from '../src/services/tools/toolCapabilityCatalog.js';
import { toolArgumentPolicy } from '../src/services/tools/toolArgumentPolicy.js';
import { toolResultBudgetEnabled } from '../src/services/tools/toolResultBudget.js';
import { PI_AGENT_ENABLED } from '../src/services/tools/piAgent.js';

test('the argument policy declares which validator owns each tool', () => {
  assert.equal(toolArgumentPolicy('render_intelligent_ui').validation, 'none');
  assert.equal(toolArgumentPolicy('create_document').validation, 'tool');
  assert.equal(toolArgumentPolicy('web_search').validation, 'schema');
  assert.equal(toolArgumentPolicy('render_intelligent_ui').dropUnknown, false);
  assert.equal(toolArgumentPolicy('create_document').dropUnknown, false);
  for (const name of ['constructor', 'toString', '__proto__', null]) {
    assert.equal(toolArgumentPolicy(name).validation, 'schema');
    assert.equal(toolArgumentPolicy(name).dropUnknown, true);
  }
});

test('connector discovery tools are offered only when a connector is connected', () => {
  const without = createToolRegistry({ codeInterpreterToolDef: null, mode: 'chat' });
  assert.equal(without.get('search_connectors').enabled, false);
  assert.equal(without.get('get_connector_spec').enabled, false);

  const withConnectors = createToolRegistry({
    codeInterpreterToolDef: null,
    mode: 'chat',
    connectorDiscoveryEnabled: true,
  });
  assert.equal(withConnectors.get('search_connectors').enabled, true);
  assert.equal(withConnectors.get('get_connector_spec').enabled, true);
  assert.ok(withConnectors.definitions.some((tool) => tool.function.name === 'search_connectors'));
  assert.ok(withConnectors.definitions.some((tool) => tool.function.name === 'get_connector_spec'));
});

test('tool registry exposes the same native search and visual tools in tutor mode', () => {
  const chat = createToolRegistry({
    codeInterpreterToolDef: { function: { name: 'code_interpreter' } },
    mode: 'chat',
  });
  const workspaceTools = PI_AGENT_ENABLED ? ['workspace_agent', 'initialize_workspace'] : [];
  assert.deepEqual(
    chat.definitions.map((tool) => tool.function.name),
    [
      ...(toolResultBudgetEnabled() ? ['read_tool_result'] : []),
      'code_interpreter',
      ...workspaceTools,
      'web_search',
      'image_search',
      'web_fetch',
      'read_attachment',
      'save_memory',
      'render_intelligent_ui',
      'get_ui_contract',
      'patch_intelligent_ui',
      'cite_sources',
      'create_document',
      'create_site',
      'schedule_task',
      'arxiv_search',
    ],
  );
  const tutor = createToolRegistry({ codeInterpreterToolDef: null, mode: 'tutor' });
  assert.deepEqual(
    tutor.definitions.map((tool) => tool.function.name),
    [
      ...(toolResultBudgetEnabled() ? ['read_tool_result'] : []),
      ...workspaceTools,
      'web_search',
      'image_search',
      'web_fetch',
      'read_attachment',
      'save_memory',
      'render_intelligent_ui',
      'get_ui_contract',
      'patch_intelligent_ui',
      'cite_sources',
      'create_document',
      'create_site',
      'schedule_task',
      'arxiv_search',
    ],
  );
  /* sessionSerial carries the lane name: workspace tools share 'workspace'
     (a reset must not overlap an agent run); code_interpreter's scratch
     dir is an independent 'code' lane. */
  assert.equal(chat.get('code_interpreter').sessionSerial, 'code');
  assert.equal(chat.get('workspace_agent').sessionSerial, 'workspace');
  assert.equal(chat.get('initialize_workspace').sessionSerial, 'workspace');
  assert.equal(chat.get('initialize_workspace').pure, false);
  assert.equal(chat.get('schedule_task').pure, false);
  assert.equal(tutor.get('workspace_agent').pure, false);
  assert.equal(chat.get('render_visualization'), null);
  assert.equal(chat.get('render_intelligent_ui').enabled, true);
  assert.equal(
    chat.get('patch_intelligent_ui').sessionSerial,
    chat.get('render_intelligent_ui').sessionSerial,
  );
  assert.equal(chat.get('cite_sources').enabled, true);
  /* read_attachment is pure (no side effects) and unserialized — the
     model may page several files in parallel within one turn. */
  assert.equal(chat.get('read_attachment').pure, true);
  assert.equal(chat.get('read_attachment').sessionSerial, false);
  assert.equal(tutor.get('read_attachment').enabled, true);
  /* save_memory writes to the memories table — side-effecting, so it
     must stay non-pure (fuzzy recovery cannot reach it). */
  assert.equal(chat.get('save_memory').enabled, true);
  assert.equal(chat.get('save_memory').pure, false);
});
