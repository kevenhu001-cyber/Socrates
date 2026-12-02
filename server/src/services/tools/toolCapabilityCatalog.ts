import { READ_TOOL_RESULT_TOOL, toolResultBudgetEnabled } from './toolResultBudget.js';
import { CITE_SOURCES_TOOL, PATCH_INTELLIGENT_UI_TOOL } from '../turnRuntimeTools.js';
import { INTELLIGENT_UI_TOOL } from '../intelligentUi.js';
import { GET_UI_CONTRACT_TOOL } from '../uiContract.js';
import { IMAGE_SEARCH_TOOL, WEB_SEARCH_TOOL } from '../webSearch.js';
import { WEB_FETCH_TOOL } from '../util/fetchBatch.js';
import { READ_ATTACHMENT_TOOL } from '../embeddings/attachmentReader.js';
import { SAVE_MEMORY_TOOL } from '../memoryTool.js';
import { DOCUMENT_TOOL } from '../core/planning.js';
import { CREATE_SITE_TOOL } from '../siteCreation.js';
import { SCHEDULE_TASK_TOOL } from '../core/scheduledTaskCreation.js';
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
import { INITIALIZE_WORKSPACE_TOOL, WORKSPACE_AGENT_TOOL } from './agentRuntime.js';
import { PI_AGENT_ENABLED } from './piAgent.js';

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
}: {
  codeInterpreterToolDef?: unknown;
  mode?: string;
  connectorConnectionsByProvider?: Record<string, unknown>;
  projectConnectorConnectionsByProvider?: Record<string, unknown>;
  /** Offer search_connectors/get_connector_spec when at least one connector is connected. */
  connectorDiscoveryEnabled?: boolean;
}) {
  /* Scheduling surface, consumed by dispatchToolCalls:
   * - pure: side-effect-free → eligible for fuzzy name recovery; tools
   *   that run code or touch the workspace must be `false` (fail closed —
   *   a missing flag reads as not-pure).
   * - sessionSerial: `true` serializes same-named calls; a string shares
   *   a named lane across tools mutating the same state. */
  const entries = [
    {
      name: 'read_tool_result',
      modelDefinition: READ_TOOL_RESULT_TOOL,
      enabled: toolResultBudgetEnabled(),
      pure: true,
      sessionSerial: false,
    },
    {
      name: 'code_interpreter',
      modelDefinition: codeInterpreterToolDef,
      enabled: Boolean(codeInterpreterToolDef),
      pure: false,
      sessionSerial: 'code',
    },
    /* The workspace agent runs on the Pi coding-agent CLI (read / bash /
       edit / write) inside the server-owned conversation workspace. It is
       feature-flagged so Chat can fall back to native tools when Pi is not
       installed on the host. initialize_workspace shares its lane: a reset
       must not overlap an in-flight agent run. */
    {
      name: 'workspace_agent',
      modelDefinition: WORKSPACE_AGENT_TOOL,
      enabled: PI_AGENT_ENABLED,
      pure: false,
      sessionSerial: 'workspace',
    },
    {
      name: 'initialize_workspace',
      modelDefinition: INITIALIZE_WORKSPACE_TOOL,
      enabled: PI_AGENT_ENABLED,
      pure: false,
      sessionSerial: 'workspace',
    },
    /* Tutor and Chat share the same native capability surface. Pedagogical
       search restraint belongs in the Tutor system policy; hiding the schema
       here made the client prompt promise a tool the model could not call. */
    {
      name: 'web_search',
      modelDefinition: WEB_SEARCH_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: false,
    },
    {
      name: 'image_search',
      modelDefinition: IMAGE_SEARCH_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: false,
    },
    /* Reads a single page by URL through fetchBatch's SSRF-guarded path.
       Always available: it complements web_search (find a URL) by letting
       the model read the full page text a snippet cannot cover. */
    {
      name: 'web_fetch',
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
      name: 'read_attachment',
      modelDefinition: READ_ATTACHMENT_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: false,
    },
    /* Long-term memory write path — durable user facts persist to the
       memories table (deduped server-side). Side-effecting, so `pure`
       stays false and fuzzy name recovery can never reach it. */
    {
      name: 'save_memory',
      modelDefinition: SAVE_MEMORY_TOOL,
      enabled: true,
      pure: false,
      sessionSerial: false,
    },
    /* Planning artifacts — pure structuring tools (no side effects) that
       validate a strict envelope and echo it back as a plan/spec card. */
    {
      name: 'render_intelligent_ui',
      modelDefinition: INTELLIGENT_UI_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: 'intelligent-ui',
    },
    {
      name: 'get_ui_contract',
      modelDefinition: GET_UI_CONTRACT_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: false,
    },
    {
      name: 'patch_intelligent_ui',
      modelDefinition: PATCH_INTELLIGENT_UI_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: 'intelligent-ui',
    },
    {
      name: 'cite_sources',
      modelDefinition: CITE_SOURCES_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: 'citations',
    },
    {
      name: 'create_document',
      modelDefinition: DOCUMENT_TOOL,
      enabled: true,
      pure: true,
      sessionSerial: false,
    },
    /* Sites the agent builds land in the same artifacts store the Sites
       page lists; publishing mints the /s/<token> share URL. */
    {
      name: 'create_site',
      modelDefinition: CREATE_SITE_TOOL,
      enabled: true,
      pure: false,
      sessionSerial: false,
    },
    {
      name: 'schedule_task',
      modelDefinition: SCHEDULE_TASK_TOOL,
      enabled: true,
      pure: false,
      sessionSerial: 'scheduled-tasks',
    },

    /* Connected-app discovery. The model sees these two small tools instead
       of every connected connector; get_connector_spec activates one tool
       for the next hop. Pure because discovery has no external side effect;
       sessionSerial keeps two discovery calls from racing the activation
       set. */
    {
      name: 'search_connectors',
      modelDefinition: SEARCH_CONNECTORS_TOOL,
      enabled: Boolean(connectorDiscoveryEnabled),
      pure: true,
      sessionSerial: 'connector-discovery',
    },
    {
      name: 'get_connector_spec',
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
  return {
    entries,
    definitions: entries
      .filter((entry) => entry.enabled && entry.modelDefinition)
      .map((entry) => entry.modelDefinition),
    get(name: string) {
      return entries.find((entry) => entry.name === name) || null;
    },
  };
}
