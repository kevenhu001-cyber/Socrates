import { isCloudRuntime } from '../../lib/cookieEnv.js';
import { READ_TOOL_RESULT_TOOL, toolResultBudgetEnabled } from './toolResultBudget.js';
import { CITE_SOURCES_TOOL, PATCH_INTELLIGENT_UI_TOOL } from '../turnRuntimeTools.js';
import { INTELLIGENT_UI_TOOL } from '../intelligentUi.js';
import { GET_UI_CONTRACT_TOOL } from '../uiContract.js';
import { IMAGE_SEARCH_TOOL, WEB_SEARCH_TOOL } from '../webSearch.js';
import { GENERATE_IMAGE_TOOL } from '../core/imageGeneration.js';
import { WEB_FETCH_TOOL } from '../util/fetchBatch.js';
import { READ_ATTACHMENT_TOOL } from '../embeddings/attachmentReader.js';
import { SAVE_MEMORY_TOOL } from '../memoryTool.js';
import { UPDATE_KNOWLEDGE_MAP_TOOL } from '../knowledgeMapTool.js';
import { RESOLVE_MISTAKE_TOOL } from '../mistakeResolutionTool.js';
import { DOCUMENT_TOOL } from '../core/planning.js';
import { CREATE_SITE_TOOL } from '../siteCreation.js';
import { SCHEDULE_TASK_TOOL } from '../core/scheduledTaskCreation.js';
import { START_DEEP_RESEARCH_TOOL } from '../core/researchCreation.js';
import {
  ARXIV_TOOL,
  CONNECTOR_TOOL_NAMES,
  GITEE_TOOL,
  GITHUB_TOOL,
  NOTION_TOOL,
  ZOTERO_TOOL,
} from '../integrations/connectorTools.js';
import {
  PROJECT_CONNECTOR_TOOL_NAMES,
  PROJECT_CONNECTOR_TOOLS,
} from '../integrations/projectConnectorTools.js';
import { OPEN_CONNECTOR_CHAT_TOOLS } from '../integrations/openConnectorChatToolCatalog.js';
import {
  GET_CONNECTOR_SPEC_TOOL,
  SEARCH_CONNECTORS_TOOL,
} from '../integrations/connectorDiscovery.js';
import { TOOL_NAMES, toolDefinitionName } from './toolNames.js';

/** The model-facing capability registry. Route-specific executors retain
 * their streaming/session semantics while availability is defined once.
 *
 * @param {object} opts
 * @param {Function} opts.codeInterpreterToolDef
 * @param {string} opts.mode
 * @param {object} [opts.connectorConnectionsByProvider]  Map-like: {"github": row, "notion": row, …}
 *   Pass the user's connected connector_connections rows keyed by provider.
 *   Only providers with a live row get their tool enabled.  arXiv is always
 *   enabled (public, no auth needed).
 */
export function createToolRegistry({
  codeInterpreterToolDef,
  mode,
  connectorConnectionsByProvider,
  projectConnectorConnectionsByProvider,
  connectorDiscoveryEnabled,
  unavailableTools,
  imageGenerationEnabled,
}: {
  codeInterpreterToolDef?: unknown;
  mode?: string;
  imageGenerationEnabled?: boolean;
  connectorConnectionsByProvider?: Record<string, unknown>;
  projectConnectorConnectionsByProvider?: Record<string, unknown>;
  /** Offer search_connectors/get_connector_spec when at least one connected app has actions. */
  connectorDiscoveryEnabled?: boolean;
  /** Tools that failed too often for this user in the last few minutes
   *  (`services/tools/toolHealth.ts`). Hidden here rather than in the turn
   *  policy so connector activation cannot resurrect them. */
  unavailableTools?: ReadonlySet<string>;
}) {
  /* Scheduling surface, consumed by dispatchToolCalls:
   * - pure: side-effect-free → eligible for fuzzy name recovery; tools
   *   that run code or touch the workspace must be `false` (fail closed —
   *   a missing flag reads as not-pure).
   * - sessionSerial: `true` serializes same-named calls; a string shares
   *   a named lane across tools mutating the same state. */
  const declared = [
    {
      modelDefinition: READ_TOOL_RESULT_TOOL,
      enabled: toolResultBudgetEnabled(),
      pure: true,
      sessionSerial: false,
    },
    {
      modelDefinition: codeInterpreterToolDef,
      enabled: Boolean(codeInterpreterToolDef),
      pure: false,
      sessionSerial: 'code',
    },
    /* Tutor and Chat share the same native capability surface. Pedagogical
       search restraint belongs in the Tutor system policy; hiding the schema
       here made the client prompt promise a tool the model could not call. */
    {
      modelDefinition: WEB_SEARCH_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: false,
    },
    {
      modelDefinition: IMAGE_SEARCH_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: false,
    },
    {
      modelDefinition: GENERATE_IMAGE_TOOL,
      /* Writes a library file and bills the provider, so it is offered only
         when an image model is actually configured for the user. */
      enabled: Boolean(imageGenerationEnabled),
      pure: false,
      sessionSerial: false,
    },
    /* Reads a single page by URL through fetchBatch's SSRF-guarded path.
       Always available: it complements web_search (find a URL) by letting
       the model read the full page text a snippet cannot cover. */
    {
      modelDefinition: WEB_FETCH_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: false,
    },
    /* Reads a user-uploaded file attachment by fileId (ownership enforced
       server-side). Always available so uploaded attachments stay readable
       in every mode; the model only calls it when a message carries an
       [Attached file: …] pointer. */
    {
      modelDefinition: READ_ATTACHMENT_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: false,
    },
    /* Long-term memory write path — durable user facts persist to the
       memories table (deduped server-side). Side-effecting, so `pure`
       stays false and fuzzy name recovery can never reach it. */
    {
      modelDefinition: SAVE_MEMORY_TOOL,
      enabled: true,
      pure: false,
      sessionSerial: 'durable-writes',
    },
    {
      modelDefinition: UPDATE_KNOWLEDGE_MAP_TOOL,
      enabled: mode === 'tutor',
      pure: false,
      sessionSerial: 'durable-writes',
    },
    /* Closes the mistake-redo loop: only meaningful where the per-turn
       retry context can inject mistake ids, which is Tutor mode only. */
    {
      modelDefinition: RESOLVE_MISTAKE_TOOL,
      enabled: mode === 'tutor',
      pure: false,
      sessionSerial: 'durable-writes',
    },
    /* Planning artifacts — pure structuring tools (no side effects) that
       validate a strict envelope and echo it back as a plan/spec card. */
    {
      modelDefinition: INTELLIGENT_UI_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: 'intelligent-ui',
    },
    {
      modelDefinition: GET_UI_CONTRACT_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: false,
    },
    {
      modelDefinition: PATCH_INTELLIGENT_UI_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: 'intelligent-ui',
    },
    {
      modelDefinition: CITE_SOURCES_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: 'citations',
    },
    {
      modelDefinition: DOCUMENT_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: false,
    },
    /* Sites the agent builds land in the same artifacts store the Sites
       page lists; publishing mints the /s/<token> share URL. */
    {
      modelDefinition: CREATE_SITE_TOOL,
      enabled: true,
      pure: false,
      sessionSerial: 'durable-writes',
    },
    {
      modelDefinition: SCHEDULE_TASK_TOOL,
      enabled: true,
      pure: false,
      sessionSerial: 'durable-writes',
    },
    {
      modelDefinition: START_DEEP_RESEARCH_TOOL,
      enabled: true,
      pure: false,
      sessionSerial: 'durable-writes',
    },

    /* Connected-app discovery. Core native tools are always attached, while
       connected-app actions stay behind these two small tools; searching or
       reading a spec activates matches for the next hop. Pure because
       discovery has no external side effect; sessionSerial keeps two
       discovery calls from racing the activation set. */
    {
      modelDefinition: SEARCH_CONNECTORS_TOOL,
      enabled: Boolean(connectorDiscoveryEnabled),
      pure: true,
      sessionSerial: 'connector-discovery',
    },
    {
      modelDefinition: GET_CONNECTOR_SPEC_TOOL,
      enabled: Boolean(connectorDiscoveryEnabled),
      pure: true,
      sessionSerial: 'connector-discovery',
    },

    // ── Connector tools (gated on per-user connection) ──────
    {
      name: CONNECTOR_TOOL_NAMES.ARXIV,
      modelDefinition: ARXIV_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: false,
    },
    {
      name: CONNECTOR_TOOL_NAMES.ZOTERO,
      modelDefinition: ZOTERO_TOOL,
      enabled: Boolean(connectorConnectionsByProvider?.zotero),
      pure: true,
      sessionSerial: false,
    },
    {
      name: CONNECTOR_TOOL_NAMES.NOTION,
      modelDefinition: NOTION_TOOL,
      enabled: Boolean(connectorConnectionsByProvider?.notion),
      pure: true,
      sessionSerial: false,
    },
    {
      name: CONNECTOR_TOOL_NAMES.GITHUB,
      modelDefinition: GITHUB_TOOL,
      enabled: Boolean(connectorConnectionsByProvider?.github),
      pure: true,
      sessionSerial: false,
    },
    {
      name: CONNECTOR_TOOL_NAMES.GITEE,
      modelDefinition: GITEE_TOOL,
      enabled: Boolean(connectorConnectionsByProvider?.gitee),
      pure: true,
      sessionSerial: false,
    },
    {
      name: PROJECT_CONNECTOR_TOOL_NAMES.GITHUB_IDENTITY,
      modelDefinition: PROJECT_CONNECTOR_TOOLS[0],
      enabled: Boolean(projectConnectorConnectionsByProvider?.github),
      pure: true,
      sessionSerial: false,
    },
    {
      name: PROJECT_CONNECTOR_TOOL_NAMES.GMAIL_SEARCH,
      modelDefinition: PROJECT_CONNECTOR_TOOLS[1],
      enabled: Boolean(projectConnectorConnectionsByProvider?.gmail),
      pure: true,
      sessionSerial: false,
    },
    {
      name: PROJECT_CONNECTOR_TOOL_NAMES.GOOGLE_CALENDAR_LIST_EVENTS,
      modelDefinition: PROJECT_CONNECTOR_TOOLS[2],
      enabled: Boolean(projectConnectorConnectionsByProvider?.googlecalendar),
      pure: true,
      sessionSerial: false,
    },
    {
      name: PROJECT_CONNECTOR_TOOL_NAMES.TODOIST_LIST_TASKS,
      modelDefinition: PROJECT_CONNECTOR_TOOLS[3],
      enabled: Boolean(projectConnectorConnectionsByProvider?.todoist),
      pure: true,
      sessionSerial: false,
    },
    {
      name: PROJECT_CONNECTOR_TOOL_NAMES.GITLAB_IDENTITY,
      modelDefinition: PROJECT_CONNECTOR_TOOLS[4],
      enabled: Boolean(projectConnectorConnectionsByProvider?.gitlab),
      pure: true,
      sessionSerial: false,
    },
    {
      name: PROJECT_CONNECTOR_TOOL_NAMES.QQ_MAIL_SEARCH,
      modelDefinition: PROJECT_CONNECTOR_TOOLS[5],
      enabled: Boolean(projectConnectorConnectionsByProvider?.qq_mail),
      pure: true,
      sessionSerial: false,
    },
    /* OpenConnector chat tools (curated read-only allow-list). Each entry is
       offered only when the user connected that oc_<service> app. */
    ...OPEN_CONNECTOR_CHAT_TOOLS.map((tool) => ({
      name: tool.tool,
      modelDefinition: {
        type: 'function',
        function: { name: tool.tool, description: tool.description, parameters: tool.parameters },
      },
      enabled: Boolean(projectConnectorConnectionsByProvider?.[`oc_${tool.service}`]),
      pure: true,
      sessionSerial: false,
    })),
  ];
  /* A capability's wire name comes from its own model-facing definition, so
     the registry cannot advertise one name and execute another. Entries with
     no definition (an injected tool the runtime did not provide) stay
     unnamed and are therefore unreachable. */
  const entries = declared.map((entry) => ({
    ...entry,
    name: toolDefinitionName(entry.modelDefinition),
  }));
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry.name) continue;
    if (seen.has(entry.name)) throw new Error(`Duplicate tool capability: ${entry.name}`);
    seen.add(entry.name);
  }

  const cloudDisabled = new Set<string>([
    TOOL_NAMES.codeInterpreter,
    TOOL_NAMES.readAttachment,
    TOOL_NAMES.createDocument,
    TOOL_NAMES.createSite,
    TOOL_NAMES.scheduleTask,
  ]);
  const available = isCloudRuntime()
    ? entries.filter((entry) => !cloudDisabled.has(entry.name))
    : entries;
  const suppressed = (name: string) => unavailableTools?.has(name) === true;
  return {
    entries: available,
    definitions: available
      .filter((entry) => entry.enabled && entry.modelDefinition && !suppressed(entry.name))
      .map((entry) => entry.modelDefinition),
    get(name: string) {
      const entry = available.find((candidate) => candidate.name === name) || null;
      if (!entry) return null;
      /* Reported as disabled rather than unknown: the capability exists for this
         user, it just cannot run right now, and `tool_not_available` says that
         where `unknown_tool` would send the model looking for a different name. */
      return suppressed(name) ? { ...entry, enabled: false } : entry;
    },
  };
}
