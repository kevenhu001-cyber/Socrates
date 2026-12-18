/**
 * Prompt assembly blocks for a chat request.
 *
 * Owns the server-owned mode prompts, assistant instructions, the native
 * tool contract, and routing hints. Context retrieval (RAG/memory) lives in
 * context.ts; the request orchestrator lives in request.ts.
 */
import {
  appendServerPolicy,
  escapePromptControlText,
  extractClientContext,
  FINAL_OUTPUT_CONSTRAINTS_MARKER,
  insertResponseTypography,
  refreshServerPrompt,
  refreshSnapshotBlock,
  type ServerPromptRefresh,
} from '../../../lib/chatPolicy.js';
import {
  appendTurnContext,
  MEMORY_CONTEXT_MARKER,
  type splitPromptContext,
} from '../../../lib/chatPromptContext.js';
import {
  getCodeInterpreterPrompt,
  getToolDiscoveryPrompt,
  getWebSearchRoutingPrompt,
  getAcAnalysisPrompt,
  getVisualizationPrompt,
  getFunctionSliderPrompt,
} from '../../../lib/prompts.js';
import {
  classifyClientSystemMessages,
  hasClientSystemPrefix,
  renderClientBlocks,
} from './clientSystem.js';
import {
  MAX_VISUALIZATION_POINTS,
  VISUALIZATION_TEMPLATE_CONTRACTS,
} from '../../../services/visualization.js';
import { getDb } from '../../../db/index.js';
import { artifacts, sessions } from '../../../db/schema/index.js';
import { and, eq } from 'drizzle-orm';
import { NotFound } from '../../../lib/errors.js';
import type { ProviderMessage } from '../../../lib/providerMessageSchema.js';

const TEACHER_MODE_MARKER = '[Server policy: teacher-mode]';

export interface PolicyBlock {
  marker: string;
  prompt: string | null;
}

export function applyPolicyBlock(
  messages: ProviderMessage[],
  block: PolicyBlock | null,
): ProviderMessage[] {
  return block ? appendServerPolicy(messages, block.marker, block.prompt) : messages;
}

const ASSISTANT_MARKER = '[User-selected assistant]';

export async function resolveAssistantInstructions(
  assistantId: string | undefined,
  sessionId: string | undefined,
  userId: string | undefined,
): Promise<string | null> {
  if (!userId) return null;
  let selectedId = assistantId;
  if (!selectedId && sessionId) {
    const [session] = await getDb()
      .select({ assistantId: sessions.assistantId })
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
      .limit(1);
    selectedId = session?.assistantId || undefined;
  }
  if (!selectedId) return null;
  const [assistant] = await getDb()
    .select({ source: artifacts.source })
    .from(artifacts)
    .where(
      and(
        eq(artifacts.id, selectedId),
        eq(artifacts.userId, userId),
        eq(artifacts.type, 'assistant'),
      ),
    )
    .limit(1);
  if (!assistant) throw new NotFound('Assistant not found');
  try {
    const config = JSON.parse(assistant.source) as { instructions?: string };
    return escapePromptControlText(String(config.instructions || '').slice(0, 12000));
  } catch {
    return null;
  }
}

/** Refresh the immutable snapshot for this turn. Keeping changing data
 * beside the user's question leaves a longer identical upstream prefix. */
export function composeChatTurnPrompt(
  storedPrompt: string,
  context: ReturnType<typeof splitPromptContext>,
  options: {
    reasoningEffort?: ServerPromptRefresh['reasoningEffort'];
    teacherPrompt: string | null;
    assistantPrompt: string | null;
    recall: Array<string | null | undefined>;
    learningTurn?: string | null;
  },
): { systemPrompt: string; conversation: ProviderMessage[] } {
  const clientBlocks = hasClientSystemPrefix(context.initialization)
    ? renderClientBlocks(classifyClientSystemMessages(context.initialization))
    : undefined;
  let prompt = refreshServerPrompt(storedPrompt, {
    clientBlocks,
    reasoningEffort: options.reasoningEffort,
  });
  let clientContext = '';
  if (context.conversation.some((message) => message.role === 'user')) {
    const extracted = extractClientContext(prompt);
    prompt = extracted.prompt;
    clientContext = extracted.context;
  }
  prompt = refreshSnapshotBlock(prompt, TEACHER_MODE_MARKER, options.teacherPrompt);
  prompt = refreshSnapshotBlock(prompt, ASSISTANT_MARKER, options.assistantPrompt);
  prompt = refreshSnapshotBlock(prompt, MEMORY_CONTEXT_MARKER, null);
  return {
    systemPrompt: insertResponseTypography(prompt),
    conversation: appendTurnContext(
      context.conversation,
      context.turnInstructions,
      [clientContext, ...options.recall].filter(Boolean).join('\n\n') || null,
      options.learningTurn,
    ),
  };
}

/* Some OpenAI-compatible providers truncate function descriptions. Keep a
 * compact server-owned routing/runtime appendix, but inject it only on a
 * request that actually contains code_interpreter in its native tool list. */
const CODE_INTERPRETER_PROMPT_MARKER = '[Server policy: code-interpreter]';
export async function prependCodeInterpreterPrompt<T extends { role: string; content?: unknown }>(
  messages: T[],
): Promise<T[]> {
  const prompt = await getCodeInterpreterPrompt();
  if (!prompt) return messages;
  return appendAppendix(
    messages,
    CODE_INTERPRETER_PROMPT_MARKER,
    `${CODE_INTERPRETER_PROMPT_MARKER}\n${prompt}`,
  );
}

/* the provider's `tools` array is the executable
 * contract.  This small server-owned appendix is generated from the exact
 * definitions attached to the request, so prompt guidance cannot drift when
 * a tool is enabled or removed.  It is inserted before the final hard rule,
 * preserving the documented prompt assembly order.
 *
 * The appendix is regenerated on every provider hop from the untouched
 * conversation, so it also carries per-hop state: the live iteration and
 * retry budget from toolTurnPolicy, one canonical example per callable tool
 * (same source as the correction text a rejected call receives), and the
 * tools that have stepped aside after repeated failures. Callers must keep
 * passing the original messages array — appendAppendix returns a clone, so
 * the running conversation is never mutated and the appendix can change
 * from hop to hop. */
const NATIVE_TOOL_CONTRACT_MARKER = '[Server policy: native-tool-contract]';

export interface NativeToolContractOptions {
  /** Live budget for this turn, from `toolTurnPolicy.snapshot()`. */
  limits?: {
    maxIterations?: number;
    iterationsUsed?: number;
    maxCallsPerIteration?: number;
    maxTotalCalls?: number;
    callsUsed?: number;
    perToolFailureLimit?: number;
  } | null;
  /** Tools withdrawn for the rest of the turn, with the reason. */
  disabledTools?: ReadonlyArray<{ name: string; reason: string }> | null;
  /** `name → one-line JSON example`, rendered under the tool list. */
  examples?: Readonly<Record<string, string>> | null;
  /** Calls dropped by the per-iteration cap on the previous hop. */
  droppedCalls?: number;
}

export function appendNativeToolContract<T extends { role: string; content?: unknown }>(
  messages: T[],
  toolNames: string[],
  options: NativeToolContractOptions = {},
): T[] {
  const names = [
    ...new Set(
      toolNames.filter((name): name is string => typeof name === 'string' && name.length > 0),
    ),
  ];
  if (names.length === 0) {
    const discarded = options.droppedCalls
      ? ` ${options.droppedCalls} calls exceeded the prior round's limit and were never executed.`
      : '';
    return appendAppendix(
      messages,
      NATIVE_TOOL_CONTRACT_MARKER,
      `${NATIVE_TOOL_CONTRACT_MARKER}\nThe native tools available for this turn are exactly: none. Complete the answer using verified results already available; do not invent tool calls or claim unverified actions succeeded. State any material remaining limitation.${discarded}`,
    );
  }
  const availability = names.map((name) => `\`${name}\``).join(', ');
  const sections = [
    NATIVE_TOOL_CONTRACT_MARKER,
    `The native tools available for this turn are exactly: ${availability}.`,
    'Invoke a tool only through the provider\'s native function-calling channel. Each call argument must be one JSON object matching that function\'s supplied `parameters` schema exactly and any per-kind shape rules in the tool-routing hints above. Never emit a legacy text marker, Markdown tool block, `{"tool":...}` object, or an extra `input`/`arguments` wrapper. If no native tool is supplied, do not invent or imitate one.',
    'Prefer the shortest correct path. Answer directly for general knowledge, definitions, short calculations, and ordinary conversation. Do not call a tool merely to confirm or restate what you already know. Batch independent reads and reassess outstanding deliverables after every result; avoid repeating successful work. Use a visual when requested or materially helpful.',
    'Treat tool errors as internal feedback: correct retryable arguments and retry within budget; do not narrate errors or ask the user to retry; never auto-repeat an uncertain side-effecting action. If recovery is exhausted, answer with verified results and state a material limitation.',
  ];

  const examples = options.examples || null;
  if (examples) {
    const lines = names
      .map((name) => (examples[name] ? `- ${name}: ${examples[name]}` : ''))
      .filter(Boolean);
    if (lines.length > 0) {
      sections.push(
        ['A minimal correct argument object for each callable tool:', ...lines].join('\n'),
      );
    }
  }

  const limits = options.limits || null;
  if (limits) {
    const budget: string[] = [];
    if (limits.maxIterations) {
      budget.push(`This turn allows up to ${limits.maxIterations} tool rounds.`);
    }
    if (limits.maxIterations != null && limits.iterationsUsed != null) {
      budget.push(
        `Tool rounds remaining including this round: ${Math.max(0, limits.maxIterations - limits.iterationsUsed + 1)}.`,
      );
    }
    if (limits.maxCallsPerIteration)
      budget.push(`Emit at most ${limits.maxCallsPerIteration} tool calls per round.`);
    if (limits.maxTotalCalls != null && limits.callsUsed != null) {
      const remaining = Math.max(0, limits.maxTotalCalls - limits.callsUsed);
      budget.push(
        `Total tool calls remaining: ${remaining}. Prioritize calls needed to complete the task.`,
      );
    }
    if (limits.perToolFailureLimit) {
      budget.push(
        `A tool that fails ${limits.perToolFailureLimit} times in a row becomes unavailable for the rest of this turn, so make each corrected call materially different.`,
      );
    }
    if (budget.length > 0) sections.push(budget.join(' '));
  }

  const disabled = (options.disabledTools || []).filter((entry) => entry && entry.name);
  if (disabled.length > 0) {
    sections.push(
      [
        'Withdrawn for the rest of this turn after repeated failures; do not call these again:',
        ...disabled.map((entry) => `- ${entry.name} (${entry.reason})`),
      ].join('\n'),
    );
  }

  if (options.droppedCalls && options.droppedCalls > 0) {
    sections.push(
      `Your previous round emitted ${options.droppedCalls} tool call(s) over the per-round limit; ` +
        'those calls were discarded and never ran. Re-issue only the calls that still matter, within the per-round limit.',
    );
  }

  return appendAppendix(messages, NATIVE_TOOL_CONTRACT_MARKER, sections.join('\n'));
}

/* Build the routing appendix for the current hop from its live tool list.
 * The shared marker prevents appending the same guidance twice. */
const TOOL_ROUTING_HINTS_MARKER = '[Server policy: tool-routing-hints]';

const GET_UI_CONTRACT_ROUTING_HINT =
  'Use get_ui_contract only for uncommon template payloads or advanced contracts: {kind:"visualization",template:"<name>"} returns any template\'s craft contract and a verified example (e.g. svg_illustration for bespoke drawings). For demonstrations start at get_ui_contract({kind:"demonstration",section:"index"}) or a known section (expressions, ode, electrical, pde, chemistry, algebra, analysis, plots, geometry3d, scenes); fetch only required sections. For OpenUI start at get_ui_contract({kind:"openui",page:1}) and read further pages as needed. Server-owned prompt craft sections live under {kind:"prompt"}; {kind:"prompt",section:"index"} lists them.';

const READ_ATTACHMENT_ROUTING_HINT = `## Reading file attachments
\`[Attached file: "name" (mime, size), fileId: <uuid>]\` pointers store files on the server; call \`read_attachment\` with the fileId to read on demand: documents return extracted text page by page (advance \`offset\` until hasMore is false; or pass \`question\` to search the document for matching passages with offsets), images a visual description (focusable via \`question\`), media/binary files metadata. When \`code_interpreter\` is available the same files are also staged as copies at \`/uploads/\`; prefer that path for data files that need real computation (pandas on CSV/XLSX, binary parsing). Use supplied attachment extracts or native images first. Fetch only missing material; partial extracts do not establish full-document coverage. Never infer contents from filenames.`;

const IMAGE_SEARCH_ROUTING_HINT = `## Image search
When \`image_search\` is supplied, use it for requested real photos or illustrative public web images; results render in the answer with source links. When possible, finish the paragraph or section it supports before calling. Do not duplicate results with Markdown, raw URLs or \`render_intelligent_ui\`; if search fails, continue in prose and never invent an image.`;

const WEB_FETCH_ROUTING_HINT = `## Web fetch
When \`web_fetch\` is supplied, call it to read specific URLs discovered via search or provided by the user. Do not fetch a page when the search result already answers; read more only to resolve uncertainty or satisfy the requested coverage. Pass \`url\` (one http/https URL) or \`urls\` (up to 4); start small and continue with the returned next_offset when needed.`;

export async function appendToolRoutingHints<T extends { role: string; content?: unknown }>(
  messages: T[],
  toolNames: string[],
  clientTimeZone?: unknown,
  chartTemplate?: keyof typeof VISUALIZATION_TEMPLATE_CONTRACTS,
  acAnalysis = false,
  sliderFunction = false,
  connectedServices: readonly string[] = [],
): Promise<T[]> {
  const nameSet = new Set(toolNames.filter((name): name is string => typeof name === 'string'));
  const blocks: string[] = [];
  if (acAnalysis) {
    const guidance = (await getAcAnalysisPrompt())?.trim();
    if (guidance) blocks.push(guidance);
  }
  if (nameSet.has('web_search')) {
    const search = (await getWebSearchRoutingPrompt())?.trim();
    if (search) blocks.push(search);
  }
  if (nameSet.has('image_search')) blocks.push(IMAGE_SEARCH_ROUTING_HINT);
  if (nameSet.has('web_fetch')) blocks.push(WEB_FETCH_ROUTING_HINT);
  if (nameSet.has('web_search') || nameSet.has('web_fetch')) {
    blocks.push(
      'Keep lookup recovery offstage: switch sources or revise the query when evidence is missing; do not narrate retries, diagnostics, or error codes. State a material unverified claim as a limitation without implying a successful lookup.',
    );
  }
  if (nameSet.has('search_connectors') && nameSet.has('get_connector_spec')) {
    const discovery = (await getToolDiscoveryPrompt())?.trim();
    if (discovery) {
      const services = connectedServices.length
        ? connectedServices.map((service) => `\`${service}\``).join(', ')
        : 'none';
      blocks.push(discovery.replace('{{CONNECTED_APPS}}', () => services));
    }
  }
  if (nameSet.has('render_intelligent_ui')) {
    const visual = (await getVisualizationPrompt())?.trim();
    if (visual) {
      const sliderExample =
        sliderFunction && chartTemplate === 'function'
          ? (await getFunctionSliderPrompt())?.trim()
          : '';
      const example =
        sliderExample ||
        (chartTemplate
          ? JSON.stringify({
              nodes: [
                {
                  type: 'visualization',
                  template: chartTemplate,
                  payload: VISUALIZATION_TEMPLATE_CONTRACTS[chartTemplate].payload,
                },
              ],
            })
          : '');
      blocks.push(
        visual
          .replace('{{MAX_VISUALIZATION_POINTS}}', String(MAX_VISUALIZATION_POINTS))
          .replace('{{VISUAL_EXAMPLE}}', () => example),
      );
    }
    if (nameSet.has('get_ui_contract')) blocks.push(GET_UI_CONTRACT_ROUTING_HINT);
  }
  if (nameSet.has('create_document')) {
    blocks.push(
      '## Structured documents\nUse create_document with {kind: \"plan\"|\"spec\", content: {...}}: plan takes title, optional goal, and 1-30 ordered steps ({title, detail?, status?: todo|in_progress|done}); spec takes title, optional summary, 1-40 requirements and optional acceptanceCriteria, constraints, outOfScope. Use the user’s language; no input/arguments wrappers; do not repeat the resulting card in prose.',
    );
  }
  if (nameSet.has('schedule_task')) {
    let zone: string | undefined;
    if (typeof clientTimeZone === 'string' && /^[a-zA-Z0-9_+\-/]{1,80}$/.test(clientTimeZone)) {
      try {
        zone = Intl.DateTimeFormat('en', { timeZone: clientTimeZone }).resolvedOptions().timeZone;
      } catch {
        // empty-catch: intentional — an unknown client time zone needs clarification in chat.
      }
    }
    blocks.push(
      `## Scheduled tasks
The current instant is ${new Date().toISOString()}. ${zone ? `The device time zone is ${zone}.` : 'The device time zone is unknown.'} Use the user's requested time zone, or the device zone for local times; ask in chat if ambiguous. Persist clear requests with schedule_task and an explicit ISO offset for the first future run; confirm the true saved time and frequency after success. Recurrence uses elapsed intervals; do not promise a fixed local hour across a daylight-saving change.`,
    );
  }
  if (nameSet.has('read_attachment')) blocks.push(READ_ATTACHMENT_ROUTING_HINT);
  if (blocks.length === 0) return messages;
  const hint = `${TOOL_ROUTING_HINTS_MARKER}\n${blocks.join('\n\n')}`;
  return appendAppendix(messages, TOOL_ROUTING_HINTS_MARKER, hint);
}

/* Internal helper shared by appendNativeToolContract and
 * appendToolRoutingHints: insert `appendix` into the first system
 * message just before the FINAL_OUTPUT_CONSTRAINTS marker (so the
 * final hard rule always remains the last block). Idempotent via
 * the supplied `marker` so repeat calls do not stack duplicates. */
function appendAppendix<T extends { role: string; content?: unknown }>(
  messages: T[],
  marker: string,
  appendix: string,
): T[] {
  const first = messages[0];
  if (!first || first.role !== 'system' || typeof first.content !== 'string') return messages;
  if (first.content.includes(marker)) return messages;
  const cloned = messages.slice();
  const finalRuleIndex = first.content.indexOf(FINAL_OUTPUT_CONSTRAINTS_MARKER);
  const insertion = `${appendix}\n\n`;
  cloned[0] = {
    ...first,
    content:
      finalRuleIndex >= 0
        ? `${first.content.slice(0, finalRuleIndex)}${insertion}${first.content.slice(finalRuleIndex)}`
        : `${first.content}\n\n${appendix}`,
  } as T;
  return cloned;
}
