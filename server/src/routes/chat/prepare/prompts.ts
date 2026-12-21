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
    /* Client-reported IANA time zone, validated inside renderTurnTimeContext. */
    clientTimeZone?: unknown;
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
      renderTurnTimeContext(new Date(), options.clientTimeZone),
    ),
  };
}

/* The live clock is TURN-VARYING data, so it cannot live in the system
   prompt: any byte that differs between turns invalidates the upstream
   cache for the entire conversation that follows it. It rides at the tail
   of the current user message instead — the same position memory recall
   and client turn instructions use — where it is frozen for the whole
   turn, closest to generation, and never persisted into history. This is
   also the ONLY fresh clock the model sees: the frozen snapshot carries
   the session-initialization time, honestly labeled as such. Rendered
   unconditionally because date awareness matters in plain chat too ("is
   this still true in 2026?"), not just when schedule_task is callable. */
export function renderTurnTimeContext(instant: Date, clientTimeZone?: unknown): string {
  let zone: string | undefined;
  if (typeof clientTimeZone === 'string' && /^[a-zA-Z0-9_+\-/]{1,80}$/.test(clientTimeZone)) {
    try {
      zone = Intl.DateTimeFormat('en', { timeZone: clientTimeZone }).resolvedOptions().timeZone;
    } catch {
      // empty-catch: intentional — an unknown client time zone needs clarification in chat.
    }
  }
  /* Second precision: a millisecond clock is noise for a language model and
     adds entropy to the wire bytes for zero scheduling value. */
  const iso = instant.toISOString().replace(/\.\d{3}Z$/, 'Z');
  return `[Server turn context]\nThe current instant is ${iso}. The device time zone is ${zone ?? 'unknown'}.`;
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
 * conversation. It carries only byte-stable content — the availability line,
 * protocol rules, static budget caps and one canonical example per callable
 * tool — so upstream prompt caching keeps its hit across hops. The per-hop
 * mutable state (live counters, withdrawals, dropped calls) travels in the
 * ephemeral tail note instead; see renderTurnBudgetNote. Callers must keep
 * passing the original messages array — appendAppendix returns a clone, so
 * the running conversation is never mutated. */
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
  /* Protocol and brevity rules are owned by the core Server Policy, which is
     always present in the same system prompt; this per-hop appendix repeats
     only the anti-patterns this loop actually repairs and the operational
     rules that are specific to a multi-hop turn. */
  const sections = [
    NATIVE_TOOL_CONTRACT_MARKER,
    `The native tools available for this turn are exactly: ${availability}.`,
    'Invoke a tool only through the provider\'s native function-calling channel, one argument object matching the supplied schema exactly. Never emit a legacy text marker, Markdown tool block or `{"tool":...}` object; if no native tool is supplied, do not invent or imitate one.',
    'Reassess outstanding deliverables after every tool result; do not repeat successful work. Treat tool errors as internal feedback: correct retryable arguments within budget; do not narrate errors or ask the user to retry, and never auto-repeat an uncertain side-effecting action. If recovery is exhausted, answer with verified results and state a material limitation.',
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

  /* Only byte-stable facts belong in this system-prompt appendix: the live
     counters, withdrawals and dropped-call notices change on every hop and
     would move the upstream cache divergence point ahead of the whole
     conversation. They are rendered by renderTurnBudgetNote into the
     ephemeral tail of the request instead. */
  const limits = options.limits || null;
  if (limits) {
    const budget: string[] = [];
    if (limits.maxIterations) {
      budget.push(`This turn allows up to ${limits.maxIterations} tool rounds.`);
    }
    if (limits.maxCallsPerIteration)
      budget.push(`Emit at most ${limits.maxCallsPerIteration} tool calls per round.`);
    if (limits.perToolFailureLimit) {
      budget.push(
        `A tool that fails ${limits.perToolFailureLimit} times in a row becomes unavailable for the rest of this turn, so make each corrected call materially different.`,
      );
    }
    if (budget.length > 0) sections.push(budget.join(' '));
  }

  return appendAppendix(messages, NATIVE_TOOL_CONTRACT_MARKER, sections.join('\n'));
}

/* Render the per-hop mutable budget state as a note for the tail of the
   request. Everything in it — the remaining counters, the withdrawn-tool
   list, the dropped-call notice — can change on every hop, so it must live
   behind the conversation (appended ephemerally to the last tool message),
   never inside the system prompt: a divergence there would invalidate the
   upstream prompt cache for the entire conversation on every hop. Returns
   null when nothing has been spent or withdrawn yet. */
export function renderTurnBudgetNote(options: {
  limits?: {
    maxIterations?: number;
    iterationsUsed?: number;
    maxTotalCalls?: number;
    callsUsed?: number;
  } | null;
  disabledTools?: Array<{ name?: string; reason?: string }>;
  droppedCalls?: number;
  /* Set on the budget-exhausted synthesis hop: the tool surface stays in
     the request for cache stability, so the hop's no-calls intent must be
     explicit here. */
  finalAnswer?: boolean;
}): string | null {
  const parts: string[] = [];
  if (options.finalAnswer) {
    parts.push(
      'The tool budget for this turn is exhausted. Complete the answer now using verified results already available; do not invent tool calls or claim unverified actions succeeded. State any material remaining limitation.',
    );
  }
  const limits = options.limits || null;
  let counters = '';
  if (limits) {
    if (limits.maxIterations != null && limits.iterationsUsed != null && limits.iterationsUsed > 0) {
      counters += `Tool rounds remaining including this round: ${Math.max(0, limits.maxIterations - limits.iterationsUsed + 1)}.`;
    }
    if (limits.maxTotalCalls != null && limits.callsUsed != null && limits.callsUsed > 0) {
      counters += `${counters ? ' ' : ''}Total tool calls remaining: ${Math.max(0, limits.maxTotalCalls - limits.callsUsed)}.`;
    }
  }
  if (counters) parts.push(`${counters} Prioritize calls needed to complete the task.`);

  const disabled = (options.disabledTools || []).filter((entry) => entry && entry.name);
  if (disabled.length > 0) {
    parts.push(
      [
        'Withdrawn for the rest of this turn after repeated failures; do not call these again:',
        ...disabled.map((entry) => `- ${entry.name} (${entry.reason})`),
      ].join('\n'),
    );
  }

  if (options.droppedCalls && options.droppedCalls > 0) {
    parts.push(
      `Your previous round emitted ${options.droppedCalls} tool call(s) over the per-round limit; ` +
        'those calls were discarded and never ran. Re-issue only the calls that still matter, within the per-round limit.',
    );
  }

  if (parts.length === 0) return null;
  return `[Server turn budget]\n${parts.join('\n')}`;
}

/* Append a server note ephemerally to the last message of a request when
   that message is a string-content tool result — the natural position for
   per-hop mutable state: protocol-valid, adjacent to the activity it
   describes, and behind the cacheable conversation prefix. The input is
   never mutated and the note never persists into the conversation. */
export function appendEphemeralTailNote<T extends { role: string; content?: unknown }>(
  messages: T[],
  note: string,
): T[] {
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'tool' || typeof last.content !== 'string') return messages;
  const cloned = messages.slice();
  cloned[cloned.length - 1] = { ...last, content: `${last.content}\n\n${note}` };
  return cloned;
}

/* Build the routing appendix for the current hop from its live tool list.
 * The shared marker prevents appending the same guidance twice. */
const TOOL_ROUTING_HINTS_MARKER = '[Server policy: tool-routing-hints]';

/* The tool description already enumerates kinds, sections and pagination;
   this appendix carries only the retrieval-economy rule. */
const GET_UI_CONTRACT_ROUTING_HINT =
  'When the compact render_intelligent_ui schema is insufficient, get_ui_contract returns exact craft contracts with verified examples; fetch only the minimal section or page that covers the work.';

/* The tool description covers paging, the question search and the
   never-infer rule; this keeps only the staging path and the
   coverage-discipline rules the description does not carry. */
const READ_ATTACHMENT_ROUTING_HINT = `## Reading file attachments
When \`code_interpreter\` is available, attached files are also staged as copies at \`/uploads/\`; prefer that path for data files that need real computation (pandas on CSV/XLSX, binary parsing). Use supplied attachment extracts or native images first and fetch only missing material: a partial extract does not establish full-document coverage.`;

/* Usage timing and the no-duplication rule live in the tool description;
   the failure rule does not. */
const IMAGE_SEARCH_ROUTING_HINT = `## Image search
If \`image_search\` fails or finds nothing suitable, continue in prose and never invent an image.`;

/* Batching and paging mechanics live in the tool description. */
const WEB_FETCH_ROUTING_HINT = `## Web fetch
When \`web_fetch\` is supplied, call it to read specific URLs discovered via search or provided by the user. Do not fetch a page when the search result already answers; read more only to resolve uncertainty or satisfy the requested coverage.`;

export async function appendToolRoutingHints<T extends { role: string; content?: unknown }>(
  messages: T[],
  toolNames: string[],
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
  if (nameSet.has('schedule_task')) {
    blocks.push(
      `## Scheduled tasks
The current instant and device time zone are in the server turn context beside the user's message. Resolve local times in the user's requested zone or the device zone, and write the first future run as an explicit ISO offset. Recurrence uses elapsed intervals; do not promise a fixed local hour across a daylight-saving change.`,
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
