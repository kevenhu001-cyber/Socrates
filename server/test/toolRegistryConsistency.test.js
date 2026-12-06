/**
 * The capability registry, the executor table and the shared tool vocabulary
 * must describe the same set of native tools.
 *
 * A capability is declared once: its model-facing definition owns the wire
 * name, and the registry derives the entry name from it. These assertions
 * catch the two failures that used to be silent — a tool added to one surface
 * only, and a constant that no capability declares.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { createToolRegistry } from '../src/services/tools/toolCapabilityCatalog.js';
import { createToolExecutorRegistry } from '../src/routes/chat/pipeline/executors/executorLookup.js';
import { TOOL_NAMES } from '../src/services/tools/toolNames.js';
import { CODE_INTERPRETER_TOOL } from '../src/services/codeInterpreter/tool.js';

const CORE_TOOL_NAMES = Object.values(TOOL_NAMES);

function buildRegistry() {
  return createToolRegistry({
    codeInterpreterToolDef: CODE_INTERPRETER_TOOL,
    mode: 'chat',
    connectorConnectionsByProvider: {},
    projectConnectorConnectionsByProvider: {},
    connectorDiscoveryEnabled: true,
  });
}

test('every core tool name is declared by exactly one capability', () => {
  const names = buildRegistry()
    .entries.map((entry) => entry.name)
    .filter(Boolean);
  assert.equal(new Set(names).size, names.length, 'capability names are unique');
  for (const name of CORE_TOOL_NAMES) {
    assert.equal(
      names.filter((entryName) => entryName === name).length,
      1,
      `capability for ${name}`,
    );
  }
});

test('a capability name is its own definition name, never a second literal', () => {
  for (const entry of buildRegistry().entries) {
    if (!entry.modelDefinition) {
      assert.equal(entry.name, '', 'an entry without a definition stays unreachable');
      continue;
    }
    assert.equal(entry.name, entry.modelDefinition.function?.name, `entry ${entry.name}`);
  }
});

test('every offered definition belongs to a capability', () => {
  const built = buildRegistry();
  const entryNames = new Set(built.entries.map((entry) => entry.name));
  for (const definition of built.definitions) {
    assert.ok(entryNames.has(definition.function?.name), `definition ${definition.function?.name}`);
  }
});

test('every enabled capability has an executor', () => {
  const built = buildRegistry();
  const executors = createToolExecutorRegistry();
  for (const entry of built.entries) {
    if (!entry.enabled) continue;
    assert.ok(executors.get(entry.name), `executor for ${entry.name}`);
  }
});
