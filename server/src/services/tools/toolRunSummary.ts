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
 * Use the client's deterministic title by default. Opting in with
 * `CHAT_TOOL_SUMMARY=1` adds a provider request per successful tool;
 * `CHAT_TOOL_SUMMARY_MODEL` only selects the model for those requests.
 */

import { callChatCompletion } from '../core/llm/complete.js';
import { getToolResultCaptionPrompt } from '../../lib/prompts.js';
import { normalizeToolCaption } from './toolActivityCaption.js';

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
  if (process.env.CHAT_TOOL_SUMMARY !== '1' || input.result.status !== 'completed') return null;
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
          const systemPrompt = await getToolResultCaptionPrompt();
          if (!systemPrompt || signal.aborted) return '';
          const { content } = await callChatCompletion({
            apiBase: provider.url,
            apiKey: provider.keyPlaintext,
            model: process.env.CHAT_TOOL_SUMMARY_MODEL || provider.model,
            messages: [
              { role: 'system', content: systemPrompt },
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
    return normalizeToolCaption(raw);
  } catch {
    // Provider errors can include request text. This optional caption needs no diagnostic in chat logs.
    return null;
  }
}
