/**
 * OpenAI-compatible request variants and compatibility fallbacks.
 */
import { applyProviderControls, permitsCompatibilityFallback } from '../llmProtocol.js';
import { promptCacheFields } from './cachePolicy.js';
import { DEFAULT_MAX_TOKENS, type ChatCompletionRequestOptions } from './types.js';

function normalizeProviderMessages(messages: ChatCompletionRequestOptions['messages']) {
  /* OpenAI permits null assistant content alongside tool_calls. Several
   * compatibility layers do not, and reject the entire second tool hop with
   * a provider-side 400. Empty string is semantically equivalent here and is
   * accepted by both strict and permissive gateways. */
  return messages.map((message) => {
    let normalized = message;
    if (
      (message.role === 'assistant' && Array.isArray(message.tool_calls)) ||
      message.role === 'tool'
    ) {
      normalized = { ...message, content: message.content ?? '' };
    }
    // Preserve provider-returned reasoning verbatim. Current MiniMax and
    // DeepSeek document reasoning_content; synthesizing a second details
    // representation for every provider duplicates context tokens.
    return normalized;
  });
}

export function requestBodyVariants(opts: ChatCompletionRequestOptions, stream: boolean) {
  const {
    model,
    messages,
    maxTokens,
    temperature = stream ? 0.7 : 0.3,
    reasoning_effort,
    response_speed,
    extra_body,
    tools,
    tool_choice,
  } = opts;
  const base: Record<string, unknown> = {
    model,
    messages: normalizeProviderMessages(messages),
    max_tokens: maxTokens || DEFAULT_MAX_TOKENS,
    temperature,
    stream,
    /* Ask the upstream to report what it actually billed. Without this a
       streaming response carries no `usage` object at all, which is why
       services/core/usageTracker.ts had nothing but a chars/4 estimate to work
       with. Non-streaming responses include `usage` unconditionally, so this
       only needs to be set for streams.

       Generic OpenAI-compatible gateways sometimes reject unknown top-level
       fields with a 400, so `stream_options` is stripped by the first
       compatibility variant below rather than being sent unconditionally. */
    ...(stream ? { stream_options: { include_usage: true } } : {}),
    ...(response_speed === 'fast' ? { service_tier: 'priority' } : {}),
    ...(extra_body ? { ...extra_body } : {}),
  } as Record<string, unknown>;
  /* every provider-specific decision below is
     read from the declared capabilities of THIS model (lib/modelCapabilities.ts),
     not from a brand substring. A model the registry does not know gets the
     OpenAI-standard body and nothing vendor-specific. */
  const { capability, protectedKeys } = applyProviderControls(base, {
    model,
    apiBase: opts.apiBase,
    userId: opts.userId,
    reasoning_effort,
    extra_body,
    instantEncoding: opts.instantEncoding,
  });
  const protectedKeySet = new Set(protectedKeys);
  const cacheFields = promptCacheFields(opts);
  Object.assign(base, cacheFields);
  const hasTools = Array.isArray(tools) && tools.length > 0;
  const withTools: Record<string, unknown> = {
    ...base,
    ...(hasTools ? { tools, ...(tool_choice ? { tool_choice } : {}) } : {}),
  };

  /* A field rejected once earlier in this turn is omitted from the fresh
     body instead of paying another failed round trip. Never touches
     input/extra_body, tools or an explicit (non-'auto') tool choice — the
     caller's intent is preserved. */
  const remembered = opts.turnCompatibility;
  if (remembered?.has('service_tier') && withTools.service_tier === 'priority')
    delete withTools.service_tier;
  if (remembered?.has('temperature')) delete withTools.temperature;
  if (remembered?.has('stream_options')) delete withTools.stream_options;
  if (remembered?.has('auto_choice') && withTools.tool_choice === 'auto')
    delete withTools.tool_choice;
  if (remembered?.has('reasoning')) delete withTools.reasoning;
  const speedApplied =
    response_speed === 'fast' && withTools.service_tier === 'priority' ? 'fast' : 'standard';

  /* Some gateways advertise chat completions but reject the native tools
   * field. A single no-tools retry recovers a normal answer and avoids
   * presenting a raw provider 400 to the user. This is deliberately a
   * request-local fallback, so a temporary incompatibility cannot disable
   * tools for every later conversation. Every compatibility variant
   * derives from the current body and drops exactly the diagnosed field,
   * so a chained fallback can never resurrect a field already stripped
   * by an earlier rejection. */
  const variants: Array<{
    body: Record<string, unknown>;
    reason: string;
    speedApplied: 'standard' | 'fast';
  }> = [
    {
      body: withTools,
      reason: 'initial',
      speedApplied,
    },
  ];
  // Only drop cache hints on a diagnosed cache-field rejection. This keeps
  // the requested reasoning mode, tools, temperature and stream usage.
  if (Object.keys(cacheFields).length) {
    const withoutCache = { ...withTools };
    for (const key of Object.keys(cacheFields)) delete withoutCache[key];
    variants.push({
      body: withoutCache,
      reason: 'provider-400-with-cache-options',
      speedApplied,
    });
  }

  // Each fallback preserves unrelated options and accounting hints.
  if (speedApplied === 'fast') {
    const { service_tier: _serviceTier, ...withoutPriority } = withTools;
    variants.push({
      body: withoutPriority,
      reason: 'provider-400-without-priority',
      speedApplied: 'standard',
    });
  }
  if (stream && 'stream_options' in withTools) {
    const { stream_options: _streamOptions, ...withoutStreamOptions } = withTools;
    variants.push({
      body: withoutStreamOptions,
      reason: 'provider-400-with-stream-options',
      speedApplied,
    });
  }
  // Temperature is a sampling hint, not a user-selected reasoning mode.
  // A compatibility endpoint may reject it even when the model registry allows it.
  if ('temperature' in withTools) {
    const { temperature: _temperature, ...withoutTemperature } = withTools;
    variants.push({
      body: withoutTemperature,
      reason: 'provider-400-with-temperature',
      speedApplied,
    });
  }
  if (hasTools) {
    // Some gateways support tools but reject an explicit tool_choice.
    if (withTools.tool_choice) {
      const { tool_choice: _choice, ...automatic } = withTools;
      variants.push({
        body: automatic,
        reason: 'provider-400-with-tool-choice',
        speedApplied,
      });
    }
    // A tools-specific fallback must not contaminate reasoning/usage fallbacks.
    const { tools: _tools, tool_choice: _toolChoice, ...withoutTools } = withTools;
    variants.push({
      body: withoutTools,
      reason: 'provider-400-with-tools',
      speedApplied,
    });
  }
  /* Optional reasoning fields are another common source of 400s on generic
   * gateways. Only try this stricter form after the previous compatibility
   * variant, never on a successful request. */
  if (reasoning_effort || extra_body || 'reasoning' in withTools) {
    const withoutOptional: Record<string, unknown> = { ...withTools };
    /* The summary request is decoration, never the caller's intent. */
    delete withoutOptional.reasoning;
    if (base.reasoning_effort !== 'none' && !capability.defaultEffort)
      delete withoutOptional.reasoning_effort;
    for (const key of Object.keys(extra_body || {})) {
      /* Instant is an explicit output mode, not an optional hint. A provider
         that rejects it must fail rather than silently resume thinking. The
         same holds for the keys the server itself set from the capability
         registry. */
      if (protectedKeySet.has(key)) continue;
      if (
        key === 'reasoning_effort' &&
        (base.reasoning_effort === 'none' || capability.defaultEffort)
      )
        continue;
      if (
        key === 'chat_template_kwargs' &&
        (withoutOptional.chat_template_kwargs as { enable_thinking?: boolean } | undefined)
          ?.enable_thinking === false
      )
        continue;
      if (key === 'enable_thinking' && withoutOptional.enable_thinking === false) continue;
      if (
        key === 'thinking' &&
        (withoutOptional.thinking as { type?: string } | undefined)?.type === 'disabled'
      )
        continue;
      delete withoutOptional[key];
    }
    variants.push({
      body: withoutOptional,
      reason: 'provider-400-with-optional-fields',
      speedApplied,
    });
  }
  return variants;
}

/** Select a diagnosed fallback, not the next speculative body. Never
 * reintroduce previously rejected fields. Each step strictly loses a field. */
export function nextCompatibilityVariant(
  variants: ReturnType<typeof requestBodyVariants>,
  currentIndex: number,
  errorBody: string,
): number {
  const current = variants[currentIndex].body;
  for (let index = 1; index < variants.length; index++) {
    if (!permitsCompatibilityFallback(errorBody, variants[index].reason)) continue;
    const candidate = Object.fromEntries(
      Object.entries(variants[index].body).filter(([key]) => key in current),
    );
    if (!Object.keys(current).some((key) => !(key in candidate))) continue;
    variants[index] = {
      ...variants[index],
      body: candidate,
      /* A chained fallback keeps 'fast' only while the merged body still
         carries the priority field — it can never reinstate it. */
      speedApplied:
        candidate.service_tier === 'priority' ? variants[currentIndex].speedApplied : 'standard',
    };
    return index;
  }
  return -1;
}

export function isToolFinishReason(reason: unknown): boolean {
  return reason === 'tool_calls' || reason === 'tool_call' || reason === 'function_call';
}
