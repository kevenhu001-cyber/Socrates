/**
 * Non-streaming chat completion.
 */
import { providerPayloadFailure } from '../llmProtocol.js';
import { observePromptCacheUsage } from '../../../lib/promptCacheUsage.js';
import { type ChatCompletionRequestOptions } from './types.js';
import { requestProvider } from './request.js';
import { isRecord, visibleTypedText } from './values.js';

type CompletionJson = {
  choices?: Array<{
    message?: { content?: unknown; reasoning_content?: unknown; tool_calls?: unknown };
    finish_reason?: string | null;
  }>;
  /* Non-streaming responses carry `usage` unconditionally on every
     OpenAI-compatible provider. It used to be parsed and thrown away,
     which is why even the non-streaming path billed from a chars/4
     estimate. Surfaced below so callers can prefer measured numbers. */
  usage?: unknown;
};

export async function callChatCompletion(opts: ChatCompletionRequestOptions) {
  const { value, speedApplied } = await requestProvider<{
    json: CompletionJson;
    content: string;
  }>(opts, false, async (response) => {
    const parsed = (await response.json()) as CompletionJson;
    const failure = providerPayloadFailure(parsed);
    if (failure) return { failure };
    const choice = parsed.choices?.[0];
    const message = choice?.message;
    const raw = message?.content;
    const content = typeof raw === 'string' ? raw : visibleTypedText(raw);
    const hasTool =
      Array.isArray(message?.tool_calls) &&
      message.tool_calls.some(
        (call) => isRecord(call) && isRecord(call.function) && Boolean(call.function.name),
      );
    const filtered = choice?.finish_reason === 'content_filter';
    return {
      value: { json: parsed, content: filtered ? '' : content },
      reply: filtered ? 'filtered' : content.trim() || hasTool ? 'output' : 'empty',
    };
  });
  const { json, content } = value;
  observePromptCacheUsage(json.usage);
  /* Preserve reasoning_content for the next tool/history request. */
  const message = json.choices?.[0]?.message || {};
  const finishReason = json.choices?.[0]?.finish_reason || null;
  /* A filtered finish suppresses its snapshot output and tool calls;
     reasoning stays a separate channel. */
  const filtered = finishReason === 'content_filter';
  return {
    content,
    reasoning_content:
      typeof message.reasoning_content === 'string' ? message.reasoning_content : undefined,
    tool_calls: !filtered && Array.isArray(message.tool_calls) ? message.tool_calls : undefined,
    finish_reason: finishReason,
    /* Raw upstream usage object, or undefined when the provider omitted it.
       Normalisation lives in services/core/usageTracker.ts (resolveUsage). */
    usage: json.usage,
    meta: {
      response_speed_applied: speedApplied,
    },
  };
}
