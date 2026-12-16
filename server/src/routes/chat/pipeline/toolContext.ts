/**
 * toolContext — stage 2 of the chat stream pipeline.
 *
 * Assembles everything the tool-calling loop needs before the first hop:
 * the turn policy (iteration/call budgets), the user's connector
 * connection snapshots, the tool registry, the canonical name list, the
 * per-tool JSON schema accessor, and the canonical example bag. Extracted
 * verbatim from the route handler.
 */

import { eq, and } from 'drizzle-orm';
import { getDb } from '../../../db/index.js';
import { connectorConnections, projectConnectorConnections } from '../../../db/schema/index.js';
import { codeInterpreter } from '../../../services/codeInterpreter/index.js';
import { CHART_PROVIDER_TOOL, INTELLIGENT_UI_PROVIDER_TOOL } from '../../../services/intelligentUi.js';
import { createToolRegistry } from '../../../services/tools/toolCapabilityCatalog.js';
import { noteToolOutcome, recentlyUnavailableTools } from '../../../services/tools/toolHealth.js';
import { canonicalToolExampleJson } from '../../../services/tools/toolCorrectionMessage.js';
import { createToolTurnPolicy } from '../../../services/tools/toolTurnPolicy.js';
import {
  buildConnectorCatalog,
  addDeferredCoreTools,
  createConnectorActivation,
  splitInitialToolNames,
  type ConnectorActivation,
  type ConnectorCatalog,
} from '../../../services/integrations/connectorCatalog.js';
import { TOOL_NAMES } from '../../../services/tools/toolNames.js';
import { CONNECTOR_TOOL_NAMES } from '../../../services/integrations/connectorTools.js';
import type { JsonSchemaNode } from '../../../services/tools/toolCallSafety.js';
import type { Request } from 'express';
import { contentText, requestMessages } from './requestBody.js';

type PersonalConnectorSnapshot = typeof connectorConnections.$inferSelect;
type ProjectConnectorSnapshot = typeof projectConnectorConnections.$inferSelect;

interface RuntimeToolDefinition {
  function?: {
    name?: string;
    description?: string;
    parameters?: JsonSchemaNode;
  };
}

export interface StreamToolContext {
  chartTemplate?: ReturnType<typeof requestedChart>;
  toolPolicy: ReturnType<typeof createToolTurnPolicy>;
  toolRegistry: ReturnType<typeof createToolRegistry>;
  toolDefs: RuntimeToolDefinition[];
  toolNames: string[];
  /** Tools offered on the first hop: core tools plus the discovery tools.
   * Connected connector tools are activated by get_connector_spec. */
  initialToolNames: string[];
  initialToolDefs: RuntimeToolDefinition[];
  schemaForTool: (name: string) => JsonSchemaNode | null;
  toolExamples: Record<string, string>;
  connectorConnectionsByProvider: Record<string, PersonalConnectorSnapshot>;
  projectConnectorConnectionsByProvider: Record<string, ProjectConnectorSnapshot>;
  connectorCatalog: ConnectorCatalog;
  connectorActivation: ConnectorActivation;
}

/**
 * Load the user's connector connections so the tool registry can gate
 * connector tools on whether the user has actually connected each
 * provider. arXiv is always enabled (public API).
 */
async function loadConnectorSnapshots(userId?: string): Promise<{
  connectorConnectionsByProvider: Record<string, PersonalConnectorSnapshot>;
  projectConnectorConnectionsByProvider: Record<string, ProjectConnectorSnapshot>;
}> {
  const connectorConnectionsByProvider: Record<string, PersonalConnectorSnapshot> = {};
  const projectConnectorConnectionsByProvider: Record<string, ProjectConnectorSnapshot> = {};
  if (!userId) return { connectorConnectionsByProvider, projectConnectorConnectionsByProvider };
  try {
    const db = getDb();
    /* two independent reads on the path to the first
       upstream token; issue them together. A failure in one still leaves the
       other's connectors available, as before. */
    const [personal, project] = await Promise.allSettled([
      db
        .select()
        .from(connectorConnections)
        .where(
          and(
            eq(connectorConnections.userId, userId),
            eq(connectorConnections.status, 'connected'),
          ),
        ),
      db
        .select()
        .from(projectConnectorConnections)
        .where(
          and(
            eq(projectConnectorConnections.userId, userId),
            eq(projectConnectorConnections.status, 'connected'),
          ),
        ),
    ]);
    if (personal.status === 'fulfilled') {
      for (const row of personal.value) connectorConnectionsByProvider[row.provider] = row;
    } else {
      console.error(
        '[chat/stream] failed to load connector connections:',
        (personal.reason as Error)?.message,
      );
    }
    if (project.status === 'fulfilled') {
      for (const row of project.value) projectConnectorConnectionsByProvider[row.provider] = row;
    } else {
      console.error(
        '[chat/stream] failed to load project connector connections:',
        (project.reason as Error)?.message,
      );
    }
  } catch (err) {
    console.error('[chat/stream] failed to load connector connections:', (err as Error).message);
    // Non-blocking — connector tools simply won't be available.
  }
  return { connectorConnectionsByProvider, projectConnectorConnectionsByProvider };
}

/* Intent prewarm is an optimization, not an authorization gate: a tool that
 * is not prewarmed remains discoverable through search_connectors. Artifact
 * verbs still require an object, while a narrow structural-STEM topic list
 * prewarms the visual-first renderer for circuit/geometry/science explanations.
 * Generic prose such as "解释这个图表" or "项目为什么慢" must not load the
 * visualization or workspace toolset. */
const DEFINITION_QUESTION = /(?:什么是|是什么意思|是什么|what\s+is|what\s+does|meaning\s+of)/i;

const VISUAL_VERB =
  /(?:画|绘制|画出|生成|制作|创建|做个|做一个|做成|制成|呈现|展示|更新|修改|(?:上图|这张图|图中|曲线).{0,16}改成|调整|渲染|render|draw|plot|visuali[sz]e|create|make|build|show|update|edit|patch|refresh)/i;
const VISUAL_NOUN =
  /(?:图|图表|示意图|曲线|函数图像|流程图|关系图|对比图|可视化|交互演示|演示|仿真|动画|\bsvg\b|chart|diagram|graph|plot|visual|simulation|animation)/i;

const INTERACTIVE_NOUN =
  /(?:计算器|小组件|交互(?:式)?(?:组件|界面|页面|仪表盘)|\b(?:calculator|widget|openui|interactive\s+(?:component|page|dashboard|form))\b)/i;

/* Visual-first topics are deliberately concrete structures, not generic
 * verbs such as "explain" or nouns such as "chart". They make the native
 * schematic/chart tool available on the first hop; the prompt still decides
 * whether a visual materially helps. */
const VISUAL_STRUCTURE_TOPIC =
  /(?:电路|电阻|电容|电感|电抗|阻抗|谐振|线圈|变压器|电压|电流|受力分析|力矩|运动学|几何关系|三角形|平行四边形|切线|分子结构|反应机理|化学键|细胞结构|circuit|resistor|capacitor|inductor|impedance|reactance|resonance|voltage|(?:electric(?:al)?|alternating|direct) current|current (?:source|flow|divider|through)|force diagram|free[- ]body|kinematics|geometry|triangle|tangent line|molecular structure|reaction mechanism|chemical bond|cell structure)/i;

// Route on the user's request, not filenames, server-authored pointers or
// attachment text. Older clients send only content, possibly multimodal.
function userRequest(message: Record<string, unknown> | undefined) {
  return typeof message?.rawText === 'string'
    ? message.rawText
    : contentText(message?.content).split('[Attached file:', 1)[0] ?? '';
}

const CHARTS = [
  ['function', /函数图|函数曲线|函数绘图|(?:plot|graph)\s+(?:the\s+)?(?:function|y\s*=)|\bfunction (?:plot|graph)\b/i],
  ['heatmap', /热力图|热图|\bheat\s?map\b/i],
  ['flowchart', /流程图|\bflow\s?chart\b/i],
  ['scatter', /散点图|\bscatter\s?plot\b/i],
  ['pie', /饼图|饼状图|\bpie chart\b/i],
  ['line', /折线图|趋势图|\bline (?:chart|graph)\b/i],
  ['bar', /柱状图|条形图|柱形图|\bbar (?:chart|graph)\b/i],
] as const;

// Offer a short, executable example for explicit chart requests. Do not
// reduce the simulation schema for compound or interactive jobs.
function requestedChart(text: string) {
  if (/交互|仿真|演示|动画|模拟|滑块|interactive|simulat|animat|slider/i.test(text)) return;
  return CHARTS.find(([, pattern]) => pattern.test(text))?.[0];
}

const DOCUMENT_VERB =
  /(?:写|生成|创建|制定|整理|输出|起草|做|列|给我|make|create|write|draft|generate|build|give)/i;
const DOCUMENT_NOUN = /(?:计划|方案|需求文档|文档|规格|spec|plan|document|proposal)/i;

const SITE_VERB = /(?:创建|制作|搭建|生成|建|做|写|build|create|make|generate|code)/i;
const SITE_NOUN = /(?:站点|网站|网页|website|web\s*page|html|site)/i;
const SCHEDULE_INTENT =
  /(?:定时任务|安排.{0,12}任务|提醒我|到时提醒|每(?:天|日|周|星期|月|小时)|\bschedul(?:e|ed|ing)\b|\bremind me\b|\b(?:daily|weekly|monthly|hourly)\b)/i;

const PAPER_VERB = /(?:找|搜索|查找|检索|查|阅读|读|推荐|search|find|look\s+up|read|recommend)/i;
const PAPER_NOUN = /(?:论文|文献|paper|literature|arxiv)/i;

const IMAGE_VERB = /(?:找|搜索|查找|搜|来|给我|展示|show|find|search|look\s+for)/i;
const IMAGE_NOUN = /(?:图片|照片|图像|image|photo|picture)/i;

/**
 * No classifier model call: prewarm clearly relevant capabilities, defer
 * the rest to the existing schema discovery path. Unknown intents retain
 * access to every enabled tool through discovery. Environment opt-out.
 */
export function selectDeferredCoreTools(body: unknown, _mode: string): Set<string> {
  return prewarmPlan(body).deferred;
}

function prewarmPlan(body: unknown) {
  if (process.env.CHAT_DEFER_CORE_TOOLS === '0') {
    return { deferred: new Set<string>(), chartTemplate: undefined };
  }
  const messages = requestMessages(body);
  const users = messages.filter((m) => m.role === 'user');
  const latest = users.at(-1);
  const text = userRequest(latest).slice(0, 16000);
  const chartTemplate = requestedChart(text);
  const attached = Array.isArray(latest?.attachments) && latest.attachments.length > 0;
  // A short follow-up may refer to the preceding task.
  let latestUserIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === 'user') {
      latestUserIndex = index;
      break;
    }
  }
  let assistantContext = '';
  if (text.length < 80) {
    for (let index = latestUserIndex - 1; index >= 0; index -= 1) {
      if (messages[index]?.role === 'assistant') {
        assistantContext = contentText(messages[index]?.content).slice(-3000);
        break;
      }
    }
  }
  const prior = users.length > 1 && text.length < 80 ? userRequest(users.at(-2)).slice(0, 3000) : '';
  const intent = [text, prior, assistantContext].filter(Boolean).join('\n');
  const deferred = new Set([
    TOOL_NAMES.codeInterpreter,
    TOOL_NAMES.renderIntelligentUi,
    TOOL_NAMES.getUiContract,
    TOOL_NAMES.patchIntelligentUi,
    TOOL_NAMES.imageSearch,
    TOOL_NAMES.createDocument,
    TOOL_NAMES.createSite,
    TOOL_NAMES.scheduleTask,
    CONNECTOR_TOOL_NAMES.ARXIV,
  ]);
  const enable = (...names: string[]) => names.forEach((name) => deferred.delete(name));
  /* A short follow-up inherits the prior topic for intent matching, but a
     definitional prior ("what is …") must not turn "continue" into a
     workspace request. */
  const definitional =
    DEFINITION_QUESTION.test(text) || (text.length < 80 && DEFINITION_QUESTION.test(prior));
  const explicitlyVisual =
    /可视化(?:一下|讲|解释|展示|分析|说|演示|这|以下)|^(?:请|帮我|用)?可视化|^(?:please )?(?:chart|diagram|graph)\s/i.test(text) ||
    (chartTemplate && /^(?:请|帮我)?用|对比|比较|展示|转换|转成|以.{1,12}图|给我|show|compare|using|as a/i.test(text)) ||
    (attached && /展示.{0,16}趋势|可视化|趋势图|show (?:the )?trend/i.test(text));
  /* Tutor mode used to prewarm the whole visualization stack for every
   * turn. Most tutor turns are prose explanations; discovery still exposes
   * the visual tools when a chart is actually requested. */
  if (
    (VISUAL_VERB.test(intent) &&
      (VISUAL_NOUN.test(intent) || (!definitional && INTERACTIVE_NOUN.test(intent)))) ||
    VISUAL_STRUCTURE_TOPIC.test(intent) ||
    (!DEFINITION_QUESTION.test(text) && explicitlyVisual)
  ) {
    enable(TOOL_NAMES.renderIntelligentUi, TOOL_NAMES.getUiContract, TOOL_NAMES.patchIntelligentUi);
  }
  // Mentioning Python, CSV or numerical methods is not itself an execution
  // request. Prewarm only for clear run/process/export intent; deferred tool
  // discovery remains available for less common tasks.
  const needsCodeExecution =
    /(?:用\s*python.{0,24}(?:运行|执行|计算|分析|绘制|处理|仿真)|(?:运行|执行).{0,16}python(?:代码|脚本)?|(?:^|[，。；！？\n])\s*(?:请\s*|帮我\s*)?(?:运行|执行)\s*(?:这段|上述|以下|我的)?\s*(?:代码|脚本|程序)(?=\s*(?:$|[\n，。；！？,.!?：:]|并|然后|并且))|python.{0,24}(?:run|execute|calculate|analyze|plot|process|simulate)|(?:run|execute|perform|calculate|analyze|process|plot).{0,30}(?:python|numpy|pandas|scipy|matplotlib|dataset|csv|excel|spreadsheet|simulation|monte carlo)|(?:分析|处理|清洗|统计|绘制).{0,20}(?:这份|这些|给定|上传|提供的)?(?:数据|csv|excel|表格)|(?:运行|执行|进行|完成|帮我做|帮我进行|做一下|做一个|perform|do|run).{0,16}(?:数据分析|数据处理|数据清洗|数据统计|数值模拟|数值仿真|数值积分|蒙特卡洛|批量计算|data analysis|data processing|numerical simulation|numerical integration|monte carlo|batch calculation)|(?:导出|转换).{0,20}(?:csv|excel|数据|文件|表格)|\b(?:import\s+(?:numpy|pandas|scipy|matplotlib)|from\s+(?:numpy|pandas|scipy|matplotlib)\b|run (?:this )?(?:code|script|simulation)|execute (?:this )?(?:code|script|simulation)|export (?:this )?(?:data|file|table|csv)|convert (?:this )?file)\b)/i.test(
      intent,
    );
  if (needsCodeExecution) enable(TOOL_NAMES.codeInterpreter);
  if (
    (IMAGE_VERB.test(intent) && IMAGE_NOUN.test(intent)) ||
    /(?:配图|附图|插入(?:网络|网上)?图片|网上.{0,12}(?:图片|照片)|(?:include|add|embed) (?:some |web |real )?(?:images|photos))/i.test(
      intent,
    )
  )
    enable(TOOL_NAMES.imageSearch);
  if (DOCUMENT_VERB.test(intent) && DOCUMENT_NOUN.test(intent)) enable(TOOL_NAMES.createDocument);
  if (SITE_VERB.test(intent) && SITE_NOUN.test(intent)) enable(TOOL_NAMES.createSite);
  if (!definitional && SCHEDULE_INTENT.test(intent)) enable(TOOL_NAMES.scheduleTask);
  if (PAPER_VERB.test(intent) && PAPER_NOUN.test(intent)) enable(CONNECTOR_TOOL_NAMES.ARXIV);
  return {
    deferred,
    chartTemplate: deferred.has(TOOL_NAMES.renderIntelligentUi) ? undefined : chartTemplate,
  };
}

export async function createStreamToolContext(
  req: Request & { userId?: string },
  mode: string,
  reasoningEffort?: string,
): Promise<StreamToolContext> {
  /* Tools that failed too often for this user in the last few minutes are not
     offered at all. Every recorded outcome keeps that memory current: a success
     clears a sub-threshold streak, while a suppressed tool only returns once its
     window expires, because it cannot be called to prove it recovered. */
  const unavailableTools = new Set(recentlyUnavailableTools(req.userId));
  if (req.body?.ephemeral === true) {
    unavailableTools.add(TOOL_NAMES.saveMemory);
    unavailableTools.add(TOOL_NAMES.updateKnowledgeMap);
    unavailableTools.add(TOOL_NAMES.createSite);
    unavailableTools.add(TOOL_NAMES.scheduleTask);
    unavailableTools.add(TOOL_NAMES.startDeepResearch);
    unavailableTools.add(TOOL_NAMES.codeInterpreter);
  }
  if (req.body?.webSearch === false) {
    // Suppress them in both model tool definitions and execution lookup. The
    // connector catalog below uses the same set, so discovery cannot re-enable them.
    unavailableTools.add(TOOL_NAMES.webSearch);
    unavailableTools.add(TOOL_NAMES.webFetch);
    unavailableTools.add(TOOL_NAMES.imageSearch);
    unavailableTools.add(TOOL_NAMES.startDeepResearch);
    unavailableTools.add(CONNECTOR_TOOL_NAMES.ARXIV);
  }
  const toolPolicy = createToolTurnPolicy({
    reasoningEffort,
    onToolOutcome: (tool, ok, reason) => noteToolOutcome(req.userId, tool, ok, reason),
  });
  const codeInterpreterToolDef = codeInterpreter.getToolDefinition();

  const { connectorConnectionsByProvider, projectConnectorConnectionsByProvider } =
    await loadConnectorSnapshots(req.userId);

  /* The catalog and the registry are derived from the same connection
     snapshots. The registry still knows every connected tool so an activated
     tool can execute; the first hop only offers the core tools plus the two
     discovery tools. */
  const { deferred: deferredCore, chartTemplate } = prewarmPlan(req.body);
  let connectorCatalog = buildConnectorCatalog({
    connectorConnectionsByProvider,
    projectConnectorConnectionsByProvider,
  });
  const connectorActivation = createConnectorActivation();

  /* The discovery catalog must agree with the registry: a tool that cannot run
     must not be advertised as retrievable, or the model reads a spec for a tool
     it will never be offered and retries discovery instead of answering. */
  if (unavailableTools.size > 0) {
    const kept = connectorCatalog.entries.filter((entry) => !unavailableTools.has(entry.tool));
    if (kept.length !== connectorCatalog.entries.length) {
      connectorCatalog = {
        entries: kept,
        byTool: new Map(kept.map((entry) => [entry.tool, entry])),
        services: [...new Set(kept.map((entry) => entry.service))].sort(),
      };
    }
  }

  const toolRegistry = createToolRegistry({
    codeInterpreterToolDef,
    mode,
    connectorConnectionsByProvider,
    projectConnectorConnectionsByProvider,
    connectorDiscoveryEnabled: connectorCatalog.entries.length > 0 || deferredCore.size > 0,
    unavailableTools,
  });
  const renderTool = chartTemplate ? CHART_PROVIDER_TOOL : INTELLIGENT_UI_PROVIDER_TOOL;
  const validationDefs = toolRegistry.definitions as RuntimeToolDefinition[];
  const toolDefs: RuntimeToolDefinition[] = validationDefs.map((definition) =>
    definition.function?.name === TOOL_NAMES.renderIntelligentUi ? renderTool : definition,
  );
  connectorCatalog = addDeferredCoreTools(connectorCatalog, toolDefs, deferredCore);

  /* derive the prompt appendix from the same
   * definitions sent in the request. This keeps the injected system
   * guidance aligned with the current tool registry after additions or
   * connector changes. */
  const toolNames = toolDefs.map((tool) => tool.function?.name || '');

  /** The `parameters` schema for a tool, used for repair and feedback. */
  const schemas = new Map(
    validationDefs.map((definition) => [
      definition.function?.name,
      definition.function?.parameters,
    ]),
  );
  const schemaForTool = (name: string): JsonSchemaNode | null => schemas.get(name) ?? null;

  /* Keep examples only for nontrivial structured calls. Simple calls have
   * their native schemas, and generated placeholder examples for connector
   * arguments are not necessarily semantically valid. On-error correction
   * still has access to the canonical example for every tool. */
  const exampleTools = new Set<string>([
    TOOL_NAMES.codeInterpreter,
    TOOL_NAMES.patchIntelligentUi,
    TOOL_NAMES.citeSources,
    TOOL_NAMES.createDocument,
    TOOL_NAMES.startDeepResearch,
  ]);
  const toolExamples: Record<string, string> = {};
  for (const name of toolNames) {
    if (!exampleTools.has(name)) continue;
    const example = canonicalToolExampleJson(name, schemaForTool(name));
    if (example) toolExamples[name] = example;
  }

  const initialToolNames = splitInitialToolNames(toolNames, connectorCatalog).sort();
  const initialToolDefs = toolDefs.filter((tool) =>
    initialToolNames.includes(tool.function?.name || ''),
  );
  return {
    chartTemplate,
    toolPolicy,
    toolRegistry,
    toolDefs,
    toolNames,
    initialToolNames,
    initialToolDefs,
    schemaForTool,
    toolExamples,
    connectorConnectionsByProvider,
    projectConnectorConnectionsByProvider,
    connectorCatalog,
    connectorActivation,
  };
}
