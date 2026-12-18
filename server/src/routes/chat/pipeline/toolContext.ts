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
import {
  CHART_PROVIDER_TOOL,
  INTELLIGENT_UI_PROVIDER_TOOL,
} from '../../../services/intelligentUi.js';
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
import { visualFileExports } from './visualFileExport.js';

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
  acAnalysis?: boolean;
  /** A simple slider-driven function: compact contract + slider prompt. */
  sliderFunction?: boolean;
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
    : (contentText(message?.content).split('[Attached file:', 1)[0] ?? '');
}

const CHARTS = [
  [
    'function',
    /函数图|函数曲线|函数绘图|(?:plot|graph)\s+(?:the\s+)?(?:function|y\s*=)|\bfunction (?:plot|graph)\b/i,
  ],
  ['heatmap', /热力图|热图|\bheat\s?map\b/i],
  ['flowchart', /流程图|\bflow\s?chart\b/i],
  ['scatter', /散点图|\bscatter\s?plot\b/i],
  ['pie', /饼图|饼状图|\bpie chart\b/i],
  ['line', /折线图|趋势图|\bline (?:chart|graph)\b/i],
  ['bar', /柱状图|条形图|柱形图|\bbar (?:chart|graph)\b/i],
] as const;

// Detect the input shape independently of the request to draw. A list
// of numbers is not an instruction; conversely an explicit drawing request
// must not depend on us already knowing which chart to choose.
function chartInput(text: string, attached: boolean) {
  const runs = text.match(
    /[+-]?\d{1,16}(?:\.\d{1,12})?(?:\s*[,，、]\s*[+-]?\d{1,16}(?:\.\d{1,12})?)+/g,
  );
  const paired = (runs?.length ?? 0) >= 2;
  const matrix = paired && /\[\s*\[/.test(text);
  const namedValues = (text.match(/[\p{L}]\s*[:：=]\s*[+-]?\d/gu)?.length ?? 0) >= 3;
  const axes = /横轴|横坐标|\bx[- ]axis/i.test(text) && /纵轴|纵坐标|\by[- ]axis/i.test(text);
  const measured =
    paired ||
    axes ||
    attached ||
    /实测|测量|测得|表格|数据|\b(?:measurements?|measured|data|table|csv)\b/i.test(text);
  const response =
    /频率响应|频响|幅频特性|相频特性|扫频|频率.{0,24}扫|\bfrequency (?:response|sweep)\b/i.test(
      text,
    );
  const equation =
    /\b(?:y|[a-z]\s*\(\s*[xfω]\s*\))\s*=(?!=|\s*\[)|\b(?:sin|cos|tan|log|exp|sqrt|ln)\s*\(|\b[xt]\s*[\^²³]/i.test(
      text,
    );
  const color = /色阶|深浅|颜色|色块|\bcolou?r\b/i.test(text);
  return { paired, matrix, namedValues, axes, measured, response, equation, color };
}

// A delivery verb alone is not a drawing request: "provide a title for
// the chart" and "给出柱状图的步骤" ask for text, not the chart as an output.
function requestsChartDeliverable(text: string, shape: string) {
  const noun = CHARTS.find(([name]) => name === shape)?.[1];
  if (!noun) return false;
  const english =
    /^(?:(?:please|(?:can|could|would) you)\s+){0,2}(?:give|provide|supply|produce|output)\s+(?:(?:me|us)\s+)?(?:a|an|one)\s+(.+)/i.exec(
      text,
    );
  if (english) {
    const chart = noun.exec(english[1]);
    if (!chart || chart.index !== 0) return false;
    const remainder = english[1].slice(chart[0].length).trim();
    return /^(?:$|[,.!?;:]|\b(?:of|for|with|using|based on|to|that|which|and)\b)/i.test(remainder);
  }

  const chinese =
    /^(?:(?:请|麻烦你?|能否|可以|帮我)\s*){0,3}(?:给出|提供|输出)\s*([^。！？；\n]+)/.exec(text);
  const object = chinese?.[1]?.trim();
  if (!object || /^(?:上述|上面|现有|已有|[这那](?:张|个)|如何|怎么)/.test(object)) return false;
  const chart = noun.exec(object);
  if (!chart) return false;
  const modifier = object.slice(0, chart.index).trim();
  if (!/^(?:[一两几\d]?\s*[张幅份个]\s*)?(?:[^。！？；，\n]{1,100}的)?$/.test(modifier))
    return false;
  const remainder = object.slice(chart.index + chart[0].length).trim();
  return /^(?:$|[，,。！？?!；;：:]|(?:吗|吧)$|来|以便|用来)/.test(remainder);
}

// Evidence guides the example only. Keep full schema for mixed simulations.
const COMPLEX_VISUAL = /交互|仿真|演示|动画|模拟|滑块|interactive|simulat|animat|slider/i;

const SLIDER = /滑块|滑杆|滑条|\bsliders?\b/i;
const SIMULATION = /仿真|演示|动画|模拟|\b(?:simulat\w*|animat\w*|ode|pde|physics)\b/i;

// Negating a control does not negate the chart. Remove only the denied slider clause
// from visual intent; keep the original request and other tool intents unchanged.
function sliderIntent(text: string) {
  if (!SLIDER.test(text)) return text;
  const positive = text.replace(
    /(?:无需|不必|不要|不用|不需要|别|不想|\b(?:no|not|don['’]t|without|avoid|skip)\b)(?:(?!但|而是|\bbut\b)[^，,;；。.!?？\n]){0,42}?(?:滑块|滑杆|滑条|\bsliders?\b)/gi,
    ' ',
  );
  if (!SLIDER.test(positive)) return positive;
  if (
    DEFINITION_QUESTION.test(positive) ||
    /^(?:请\s*)?(?:如何|怎么|解释|介绍|翻译|说明|为什么|how\b|why\b|explain\b|describe\b|translate\b)/i.test(
      positive.trim(),
    )
  ) {
    const delivery =
      /(?:[，,;；。.!?？]|\b(?:and|then)\s+|并且?|同时)\s*(?:请|再|然后|并且?|and\s+)?\s*(?:画|绘制|生成|做个|添加|加个|draw\b|plot\b|make\b|create\b|add\b)/i.exec(
        positive,
      );
    return delivery ? positive.slice(delivery.index) : '';
  }
  return positive;
}

/* An interactive ask routes to the renderer even without a chart noun, but
 * a definition/how-to asks for prose. Negation scoping already happened in
 * sliderIntent on the visual text. */
function interactiveRequest(text: string) {
  const positive = text.trim();
  if (
    DEFINITION_QUESTION.test(positive) ||
    /^(?:请\s*)?(?:解释|介绍|如何|怎么|为什么|翻译|说明|explain\b|describe\b|how\b|why\b|translate\b)/i.test(
      positive,
    )
  )
    return false;
  if (
    SLIDER.test(positive) &&
    /加|添|用|带|调|控制|拖动|设置|生成|提供|创建|做|\b(?:add|put|make|create|include|give|show|use|with|build|adjust|control|vary)\b/i.test(
      positive,
    )
  )
    return true;
  return /^(?:(?:请|帮我|给我|麻烦你?)\s*){0,3}(?:交互式.{0,24}(?:仿真|模拟|动画)|(?:模拟|仿真)(?!退火).{0,24}(?:运动|单摆|摆动|自由落体|碰撞|振动|波动|电路|轨迹|抛体))|^(?:(?:please|(?:can|could|would) you)\s+){0,2}(?:simulate|animate)\b.{0,45}\b(?:pendulum|motion|orbit|collision|oscillator|projectile|wave|circuit|trajectory)\b/i.test(
    positive.trim(),
  );
}
function requestedChart(text: string, data: ReturnType<typeof chartInput>) {
  const named = CHARTS.find(([, pattern]) => pattern.test(text));
  if (named) return named[0];
  if (data.equation || (data.response && !data.measured)) return 'function';
  if (data.color && data.measured) return 'heatmap';
  // Rows of a matrix are not necessarily consecutive measurements.
  if (data.matrix && !data.axes && !data.response) return;
  if (
    data.measured &&
    (data.response || data.paired || data.axes || /趋势|走势|随时间|\btrend\b|\btime\b/i.test(text))
  )
    return 'line';
  if (data.namedValues && data.measured) return 'bar';
}

// Quoted examples are content unless the user explicitly asks to carry
// out the quoted action. Apostrophes in contractions are not delimiters.
function unquotedRequest(raw: string) {
  const outside = raw.replace(
    /“[^”\n]*”|「[^」\n]*」|‘[^’\n]*’|"[^"\n]*"|(?<![a-z0-9])'[^'\n]+'(?![a-z0-9])/gi,
    ' ',
  );
  if (outside === raw) return raw;
  const adopt = /执行|照做|\b(?:execute|follow|carry out)\b/i.test(outside);
  const deny = /不|勿|别|拒绝|\b(?:not|never|don['’]t)\b/i.test(outside);
  return adopt && !deny ? raw : outside;
}

// A legend, title, grid or axis can be omitted without omitting the chart.
// Remove only these phrases from the negated object, not from the request.
const ZH_CHART_PART =
  /(?:(?:添加|加上|显示|标注|标出|绘制|画出|画)\s*)?(?:[这那](?:张|个)?\s*)?(?:图(?:表)?的?)?(?:图例|图注|图名|标题|网格(?:线)?|(?:坐标|横|纵|[xy])\s*轴(?:标签|刻度)?)/gi;
const EN_CHART_PART =
  /\b(?:(?:draw|add|include|show|label)\s+(?:(?:a|an|the|any)\s+)?)?(?:(?:chart|plot|graph|diagram)[ -]+)?(?:legends?|titles?|captions?|grid(?:\s+lines?)?|(?:[xy][ -]?)?ax(?:is|es)(?:\s+labels?)?)(?:\s+(?:for|of|on|in)\s+(?:(?:the|a|an)\s+)?(?:chart|plot|graph|diagram))?\b/gi;

// A negation scopes to its object, not to every modality in the turn.
// No photos does not mean no charts, nor should a quoted file name
// request its own illustration. These hints do not alter provider input.
function visualExclusions(text: string) {
  let charts = /只(?:用|要|需)?文字|只(?:给|要|说)(?:操作)?步骤|\btext[- ]only\b/i.test(text);
  let images = charts;
  const negated =
    /(?:无需|不必|不要|不用|不需要|别|不(?=[画绘配改修调])|无图|\b(?:no|not|don['’]t|without|avoid|skip)\b)[^，,;；。.!?？\n]{0,42}/gi;
  for (const [scope] of text.matchAll(negated)) {
    const object = scope.split(/但|而是|换成|改用|改成|\b(?:but|instead)\b/i, 1)[0] ?? '';
    images ||= IMAGE_NOUN.test(object) || /配图/.test(object);
    const visualObject = object
      .replace(ZH_CHART_PART, ' ')
      .replace(EN_CHART_PART, ' ')
      .replace(/配图|图片|图像/g, '');
    charts ||= VISUAL_NOUN.test(visualObject) || /画|绘制|\bdraw\b/i.test(visualObject);
  }
  return { charts, images };
}

const CHART_USAGE =
  /^(?:请问)?(?:如何使用|怎么用|如何读懂|how (?:do i|to) (?:use|read) )|图的?(?:用法|用途)/i;
const AC_ANALYSIS =
  /三相|线电压|相电压|线电流|相电流|星三角|谐振|频率响应|角频率|幅频特性|\b(?:rlc|three[- ]phase|phasor|frequency response|angular frequency)\b/i;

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
  const raw = userRequest(latest).slice(0, 16000);
  // Only the visual heuristic ignores quoted examples and file names.
  // Other tool intents and the question sent upstream stay untouched.
  let text = unquotedRequest(raw);
  const attachments = Array.isArray(latest?.attachments) ? latest.attachments : [];
  const attached = attachments.length > 0;
  for (const file of attachments.slice(0, 16)) {
    if (typeof file?.name === 'string' && file.name.includes('.')) {
      text = text.replaceAll(file.name, '');
    }
  }
  text = sliderIntent(text);
  const data = chartInput(text, attached);
  const parts = text.split(/换成|改用|改成|转成|switch to|instead use/i);
  const replacement =
    parts.length > 1 ? CHARTS.find(([, re]) => re.test(parts.at(-1) ?? '')) : undefined;
  const interactive = interactiveRequest(text);
  const sliderFunction =
    SLIDER.test(text) &&
    !SIMULATION.test(text) &&
    !data.measured &&
    (data.equation || requestedChart(text, data) === 'function') &&
    !CHARTS.some(([name, re]) => name !== 'function' && re.test(text));
  const complex = !sliderFunction && (COMPLEX_VISUAL.test(text) || SLIDER.test(text));
  const chartTemplate = complex ? undefined : (replacement?.[0] ?? requestedChart(text, data));
  const omit = visualExclusions(text);
  // File and source delivery are separate from the rendered figure.
  const previewIntent = text.replace(
    /(?:不要|不用|无需|别)\s*(?:预览|渲染|展示)|\b(?:do not|don't|no need to|without)\s+(?:preview|render|show)(?: it| the result)?\b/gi,
    ' ',
  );
  const asksPreview =
    /预览|同时.{0,8}(?:绘制|画|渲染|展示)|\b(?:preview|render it|show the result|in (?:the )?(?:answer|chat))\b/i.test(
      previewIntent,
    );
  const fileExport = visualFileExports(body).size > 0;
  const visualFileOnly =
    fileExport &&
    !asksPreview &&
    /^(?:(?:请|帮我|请你|麻烦你|please)\s*){0,3}(?:导出|下载|另存为|保存为|保存成|\b(?:export|download|save)\b)/i.test(
      text.trim(),
    );
  const visualSourceOnly =
    /(?:svg|mermaid).{0,12}(?:源码|源代码|source code|markup)|(?:源码|源代码|source code|markup).{0,14}(?:svg|mermaid)/i.test(
      text,
    ) && !asksPreview;
  const skipVisual =
    visualSourceOnly ||
    visualFileOnly ||
    (omit.charts && !replacement) ||
    (chartTemplate && CHART_USAGE.test(text.trim()) && !VISUAL_VERB.test(text));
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
  const prior =
    users.length > 1 && text.length < 80 ? userRequest(users.at(-2)).slice(0, 3000) : '';
  const intent = [raw, prior, assistantContext].filter(Boolean).join('\n');
  const refersBack =
    /^(?:好的?|继续|可以|确认|生成|修改|再来|yes|ok|continue|go ahead|do it)[。！.!\s]*$/i;
  const visualIntent = refersBack.test(text.trim())
    ? [text, prior, assistantContext].filter(Boolean).join('\n')
    : text;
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
  const chartHasInputs = attached || data.paired || data.namedValues || data.equation;
  const explicitlyVisual =
    (chartTemplate && chartHasInputs && requestsChartDeliverable(text.trim(), chartTemplate)) ||
    /可视化(?:一下|讲|解释|展示|分析|说|演示|这|以下)|^(?:请|帮我|用)?可视化|^(?:please )?(?:chart|diagram|graph)\s/i.test(
      text,
    ) ||
    (chartTemplate &&
      /^(?:请|帮我)?用|对比|比较|展示|转换|转成|以.{1,12}图|给我|show|compare|using|as a/i.test(
        text,
      )) ||
    (attached && /展示.{0,16}趋势|可视化|趋势图|show (?:the )?trend/i.test(text));
  /* Tutor mode used to prewarm the whole visualization stack for every
   * turn. Most tutor turns are prose explanations; discovery still exposes
   * the visual tools when a chart is actually requested. */
  const directive =
    /(?:^|[，,。.!?？;；]\s*)(?:(?:please|can you|could you)\s+)?(?:draw|plot|graph|visuali[sz]e)\b/i.test(
      text,
    ) ||
    ((data.equation || data.measured) &&
      /画|绘制|作图|可视化|\b(?:draw|plot|graph|visuali[sz]e)\b/i.test(text));
  const presentsData =
    (data.paired && data.color) ||
    ((data.paired || data.axes || data.namedValues || chartTemplate) &&
      (VISUAL_VERB.test(text) || /做(?:一)?张|绘个|^(?:请)?用|\buse\b/i.test(text)));
  const shouldRender =
    interactive ||
    (!DEFINITION_QUESTION.test(text) && (directive || presentsData || explicitlyVisual)) ||
    (VISUAL_VERB.test(visualIntent) &&
      (VISUAL_NOUN.test(visualIntent) || (!definitional && INTERACTIVE_NOUN.test(visualIntent)))) ||
    VISUAL_STRUCTURE_TOPIC.test(visualIntent);
  if (!skipVisual && shouldRender) {
    enable(TOOL_NAMES.renderIntelligentUi, TOOL_NAMES.patchIntelligentUi);
    /* The identified simple slider-function path uses the compact chart
       contract; get_ui_contract stays deferred-discovery only here. */
    if (!sliderFunction) enable(TOOL_NAMES.getUiContract);
  }
  // Mentioning Python, CSV or numerical methods is not itself an execution
  // request. Prewarm only for clear run/process/export intent; deferred tool
  // discovery remains available for less common tasks.
  const needsCodeExecution =
    /(?:用\s*python.{0,24}(?:运行|执行|计算|分析|绘制|处理|仿真)|(?:运行|执行).{0,16}python(?:代码|脚本)?|(?:^|[，。；！？\n])\s*(?:请\s*|帮我\s*)?(?:运行|执行)\s*(?:这段|上述|以下|我的)?\s*(?:代码|脚本|程序)(?=\s*(?:$|[\n，。；！？,.!?：:]|并|然后|并且))|python.{0,24}(?:run|execute|calculate|analyze|plot|process|simulate)|(?:run|execute|perform|calculate|analyze|process|plot).{0,30}(?:python|numpy|pandas|scipy|matplotlib|dataset|csv|excel|spreadsheet|simulation|monte carlo)|(?:分析|处理|清洗|统计|绘制).{0,20}(?:这份|这些|给定|上传|提供的)?(?:数据|csv|excel|表格)|(?:运行|执行|进行|完成|帮我做|帮我进行|做一下|做一个|perform|do|run).{0,16}(?:数据分析|数据处理|数据清洗|数据统计|数值模拟|数值仿真|数值积分|蒙特卡洛|批量计算|data analysis|data processing|numerical simulation|numerical integration|monte carlo|batch calculation)|(?:导出|转换).{0,20}(?:csv|excel|数据|文件|表格)|\b(?:import\s+(?:numpy|pandas|scipy|matplotlib)|from\s+(?:numpy|pandas|scipy|matplotlib)\b|run (?:this )?(?:code|script|simulation)|execute (?:this )?(?:code|script|simulation)|export (?:this )?(?:data|file|table|csv)|convert (?:this )?file)\b)/i.test(
      intent,
    );
  const inlineVisual = !skipVisual && shouldRender;
  const alsoComputes =
    attached ||
    /计算|执行.{0,12}(?:脚本|代码|程序)|数值|仿真|拟合|清洗|统计|导出.{0,12}(?:csv|数据|表格)|\b(?:calculate|compute|numerical|fit|simulate|run|execute|preprocess|statistics|export (?:csv|data))\b/i.test(
      text,
    );
  if (fileExport || (needsCodeExecution && (!inlineVisual || alsoComputes))) {
    enable(TOOL_NAMES.codeInterpreter);
  }
  const wantsImage =
    (IMAGE_VERB.test(visualIntent) && IMAGE_NOUN.test(visualIntent)) ||
    /(?:配图|附图|插入(?:网络|网上)?图片|网上.{0,12}(?:图片|照片)|(?:include|add|embed) (?:some |web |real )?(?:images|photos))/i.test(
      visualIntent,
    );
  const functionGraph =
    chartTemplate === 'function' && /图像/.test(text) && !/图片|照片|网上/.test(text);
  if (!omit.images && !functionGraph && wantsImage) enable(TOOL_NAMES.imageSearch);
  if (DOCUMENT_VERB.test(intent) && DOCUMENT_NOUN.test(intent)) enable(TOOL_NAMES.createDocument);
  if (SITE_VERB.test(intent) && SITE_NOUN.test(intent)) enable(TOOL_NAMES.createSite);
  if (!definitional && SCHEDULE_INTENT.test(intent)) enable(TOOL_NAMES.scheduleTask);
  if (PAPER_VERB.test(intent) && PAPER_NOUN.test(intent)) enable(CONNECTOR_TOOL_NAMES.ARXIV);
  return {
    deferred,
    acAnalysis: AC_ANALYSIS.test(text) && (!DEFINITION_QUESTION.test(text) || !!chartTemplate),
    compactChart:
      !complex && (Boolean(chartTemplate) || (data.measured && (directive || presentsData))),
    chartTemplate: deferred.has(TOOL_NAMES.renderIntelligentUi) ? undefined : chartTemplate,
    sliderFunction:
      sliderFunction &&
      chartTemplate === 'function' &&
      !deferred.has(TOOL_NAMES.renderIntelligentUi),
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
  const {
    deferred: deferredCore,
    chartTemplate,
    compactChart,
    acAnalysis,
    sliderFunction,
  } = prewarmPlan(req.body);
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
  const renderTool =
    compactChart && !deferredCore.has(TOOL_NAMES.renderIntelligentUi)
      ? CHART_PROVIDER_TOOL
      : INTELLIGENT_UI_PROVIDER_TOOL;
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
    acAnalysis,
    sliderFunction,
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
