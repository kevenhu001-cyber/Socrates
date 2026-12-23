import { executeCiteSources, executePatchIntelligentUi } from './turnRuntime.js';
import { executeIntelligentUi } from './intelligentUi.js';
import { executeGetUiContract } from './uiContract.js';
/**
 * Tool executor registry (LobeHub-alignment: self-registering tools).
 *
 * Maps a canonical tool name to its executor module. The pipeline
 * dispatcher looks tools up here instead of branching on names, so
 * adding a tool = one executor module + one entry below.
 *
 * `match` receives the requested (already canonicalized) name and may
 * claim a family of names (e.g. all project-connector tools) without the
 * dispatcher knowing about them.
 */

import type { ToolExecutor } from './types.js';
import { executeCodeInterpreter } from './codeInterpreter.js';
import { executeWebSearch } from './webSearch.js';
import { executeImageSearch } from './imageSearch.js';
import { executeGenerateImage } from './generateImage.js';
import { executeWebFetch } from './webFetch.js';
import { executeReadToolResult } from './readToolResult.js';
import { executeReadAttachment } from './readAttachment.js';
import { executeSaveMemory } from './saveMemory.js';
import { executeUpdateKnowledgeMap } from './updateKnowledgeMap.js';
import { executeResolveMistake } from './resolveMistake.js';
import { executeDocumentTool } from './document.js';
import { executeCreateSite } from './createSite.js';
import { executeScheduleTask } from './scheduleTask.js';
import { executeStartDeepResearch } from './startDeepResearch.js';
import { executePersonalConnector, executeProjectConnector } from './connectors.js';
import { executeOpenConnector } from './openConnector.js';
import { executeGetConnectorSpec, executeSearchConnectors } from './connectorDiscovery.js';
import { CONNECTOR_TOOL_NAMES } from '../../../../services/integrations/connectorTools.js';
import { PROJECT_CONNECTOR_TOOL_NAMES } from '../../../../services/integrations/projectConnectorTools.js';
import { getOpenConnectorChatTool } from '../../../../services/integrations/openConnectorChatToolCatalog.js';
import { TOOL_NAMES } from '../../../../services/tools/toolNames.js';

export interface ToolExecutorRegistry {
  /** Exact-name executor map. */
  get(name: string): ToolExecutor | null;
}

export function createToolExecutorRegistry(): ToolExecutorRegistry {
  const exact = new Map<string, ToolExecutor>([
    [TOOL_NAMES.codeInterpreter, executeCodeInterpreter],
    [TOOL_NAMES.webSearch, executeWebSearch],
    [TOOL_NAMES.imageSearch, executeImageSearch],
    [TOOL_NAMES.imageGeneration, executeGenerateImage],
    [TOOL_NAMES.webFetch, executeWebFetch],
    [TOOL_NAMES.readAttachment, executeReadAttachment],
    [TOOL_NAMES.readToolResult, executeReadToolResult],
    [TOOL_NAMES.saveMemory, executeSaveMemory],
    [TOOL_NAMES.updateKnowledgeMap, executeUpdateKnowledgeMap],
    [TOOL_NAMES.resolveMistake, executeResolveMistake],
    [TOOL_NAMES.renderIntelligentUi, executeIntelligentUi],
    [TOOL_NAMES.getUiContract, executeGetUiContract],
    [TOOL_NAMES.patchIntelligentUi, executePatchIntelligentUi],
    [TOOL_NAMES.citeSources, executeCiteSources],
    [TOOL_NAMES.createDocument, executeDocumentTool],
    [TOOL_NAMES.createSite, executeCreateSite],
    [TOOL_NAMES.scheduleTask, executeScheduleTask],
    [TOOL_NAMES.startDeepResearch, executeStartDeepResearch],
    [TOOL_NAMES.searchConnectors, executeSearchConnectors],
    [TOOL_NAMES.getConnectorSpec, executeGetConnectorSpec],
  ]);

  const families: Array<{ includes: (name: string) => boolean; executor: ToolExecutor }> = [
    {
      includes: (name) => name.startsWith('oc_') && getOpenConnectorChatTool(name) !== null,
      executor: executeOpenConnector,
    },
    {
      includes: (name) => Object.values(PROJECT_CONNECTOR_TOOL_NAMES).includes(name as never),
      executor: executeProjectConnector,
    },
    {
      includes: (name) =>
        Object.values(CONNECTOR_TOOL_NAMES).includes(
          name as (typeof CONNECTOR_TOOL_NAMES)[keyof typeof CONNECTOR_TOOL_NAMES],
        ),
      executor: executePersonalConnector,
    },
  ];

  return {
    get(name: string): ToolExecutor | null {
      if (!name) return null;
      const direct = exact.get(name);
      if (direct) return direct;
      for (const family of families) {
        if (family.includes(name)) return family.executor;
      }
      return null;
    },
  };
}
