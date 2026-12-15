/**
 * toolRunSummary — the one-line caption a finished tool row settles on.
 *
 * The caption is generated, not templated: a small non-streaming call to the
 * user's own provider reads the call's arguments and its result JSON and
 * writes a single past-tense clause in the conversation's language
 * ("查到硅基流动有免费的 DeepSeek-OCR"), which is what no static name map
 * can say. It runs off the critical path: `tool_result` is emitted first,
 * the row settles on its deterministic title, and a `tool_summary` patch
 * frame lands whenever this resolves. Every failure is null — a missing
 * caption is cosmetic degradation, never an error.
 *
 * Cost guard: one ~500-token call per successful tool execution, same
 * provider and model the turn itself uses. `CHAT_TOOL_SUMMARY=0` disables;
 * `CHAT_TOOL_SUMMARY_MODEL` pins a cheaper model when the conversation model
 * is a heavyweight reasoner.
 */

import { callChatCompletion } from '../core/llm/complete.js';
import { normalizeSummary } from '../turnSummary.js';

/** Structural subset of the decrypted provider (kept local so this module
 *  needs no route-layer imports — same seam pdfOcr uses). */
export interface ToolSummaryProvider {
  url?: string | null;
  model?: string | null;
  keyPlaintext?: string | null;
}

/** Structural subset of the pipeline ToolResult. */
export interface ToolRunResult {
  status?: string;
  output?: string;
  error?: string | null;
  errorCode?: string | null;
  [key: string]: unknown;
}

export interface ToolRunSummaryInput {
  toolName: string;
  /** Parsed call arguments. */
  args: unknown;
  result: ToolRunResult;
  /** The user's message — only the language is read from it. */
  userPrompt: string;
}

export interface ToolRunSummaryDeps {
  provider: ToolSummaryProvider | null | undefined;
  signal?: AbortSignal;
  /** test seam — bypasses the provider request. */
  complete?: (prompt: string) => Promise<string>;
}

const PROMPT = [
  'You write the one-line caption for a finished tool call inside a chat transcript.',
  'Rules:',
  '- One clause, plain text, past tense. No markdown, no bullets, no quotes, no trailing period.',
  '- 10 words maximum. Use the same language as the user message.',
  '- Say what was DONE or FOUND and name the concrete subject when present:',
  '  the file or page title, the search query, the row count, the scheduled time.',
  '- Good: "Searched SiliconFlow for free OCR models", "读取了 report.pdf 并命中 3 处",',
  '  "Ran pandas analysis on sales.csv"',
  '- Never address the user, never name the tool itself.',
].join('\n');

function clip(value: string, max: number) {
  return value.length <= max ? value : `${value.slice(0, max)}…`;
}

function argsJson(args: unknown): string {
  try {
    const json = typeof args === 'string' ? args : JSON.stringify(args ?? {});
    return clip(json, 700);
  } catch {
    return '{}';
  }
}

/** The result body the caption should read — prefer the output text, fall
 *  back to a JSON snapshot minus the fields already shown elsewhere. */
function resultBody(result: ToolRunResult): string {
  const output = typeof result.output === 'string' ? result.output.trim() : '';
  if (output) return clip(output, 1000);
  const { output: _o, ...rest } = result;
  try {
    return clip(JSON.stringify(rest), 800);
  } catch {
    return String(result.status ?? '');
  }
}

function buildPrompt(input: ToolRunSummaryInput): string {
  return [
    `User message: ${clip(input.userPrompt.trim(), 200)}`,
    `Tool: ${input.toolName}`,
    `Input: ${argsJson(input.args)}`,
    `Status: ${input.result.status ?? 'unknown'}${input.result.errorCode ? ` (${input.result.errorCode})` : ''}`,
    `Result: ${resultBody(input.result)}`,
    'Write the caption line now.',
  ].join('\n');
}

export async function summarizeToolRun(
  input: ToolRunSummaryInput,
  deps: ToolRunSummaryDeps,
): Promise<string | null> {
  if (process.env.CHAT_TOOL_SUMMARY === '0') return null;
  const prompt = buildPrompt(input);
  const signal = deps.signal
    ? AbortSignal.any([deps.signal, AbortSignal.timeout(8_000)])
    : AbortSignal.timeout(8_000);
  try {
    const raw = deps.complete
      ? await deps.complete(prompt)
      : await (async () => {
          const provider = deps.provider;
          if (!provider?.url || !provider.keyPlaintext || !provider.model) return '';
          const { content } = await callChatCompletion({
            apiBase: provider.url,
            apiKey: provider.keyPlaintext,
            model: process.env.CHAT_TOOL_SUMMARY_MODEL || provider.model,
            messages: [
              { role: 'system', content: PROMPT },
              { role: 'user', content: prompt },
            ],
            maxTokens: 48,
            temperature: 0,
            /* A caption must not wake the reasoner. */
            reasoning_effort: 'none',
            signal,
          });
          return content ?? '';
        })();
    if (typeof raw !== 'string') return null;
    /* 80 chars — the row clips harder, but a model that overshoots a little
       still produces something readable. */
    return normalizeSummary(raw, 80);
  } catch (err) {
    if ((err as Error).name !== 'AbortError') {
      console.warn('[tool-summary] generation failed:', (err as Error).message);
    }
    return null;
  }
}
