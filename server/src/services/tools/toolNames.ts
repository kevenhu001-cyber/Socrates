/**
 * The native tool vocabulary.
 *
 * This is the only place a native tool's wire name is written down. The
 * model-facing definition imports its name from here, the capability
 * registry derives its entry name from that definition, and the executor
 * table, the deferred-prompt set and the cloud-runtime gate all read the
 * same constant. Renaming or adding a tool therefore cannot leave one of
 * those surfaces pointing at the old string.
 *
 * Connector families keep their own name maps (`CONNECTOR_TOOL_NAMES`,
 * `PROJECT_CONNECTOR_TOOL_NAMES`) because they are gated per user
 * connection rather than declared as core capabilities.
 */
export const TOOL_NAMES = {
  readToolResult: 'read_tool_result',
  codeInterpreter: 'code_interpreter',
  webSearch: 'web_search',
  imageSearch: 'image_search',
  imageGeneration: 'generate_image',
  webFetch: 'web_fetch',
  readAttachment: 'read_attachment',
  saveMemory: 'save_memory',
  updateKnowledgeMap: 'update_knowledge_map',
  resolveMistake: 'resolve_mistake',
  renderIntelligentUi: 'render_intelligent_ui',
  getUiContract: 'get_ui_contract',
  patchIntelligentUi: 'patch_intelligent_ui',
  citeSources: 'cite_sources',
  createDocument: 'create_document',
  createSite: 'create_site',
  scheduleTask: 'schedule_task',
  startDeepResearch: 'start_deep_research',
  searchConnectors: 'search_connectors',
  getConnectorSpec: 'get_connector_spec',
} as const;

export type NativeToolName = (typeof TOOL_NAMES)[keyof typeof TOOL_NAMES];

/** Read `function.name` off a model-facing tool definition. */
export function toolDefinitionName(definition: unknown): string {
  if (!definition || typeof definition !== 'object') return '';
  const fn = (definition as { function?: { name?: unknown } }).function;
  return fn && typeof fn.name === 'string' ? fn.name : '';
}
