/**
 * Small shape readers shared by the LLM transport.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function reasoningText(delta: unknown): string {
  if (!isRecord(delta)) return '';
  const raw = delta.reasoning_content ?? delta.reasoning ?? delta.thinking;
  if (typeof raw === 'string') return raw;
  return isRecord(raw) && typeof raw.text === 'string' ? raw.text : '';
}

/** Some Chat Completions gateways return an array of typed output blocks.
 * Accept only the documented visible text part, never a thinking block,
 * refusal, attachment, or opaque metadata. */
export function visibleTypedText(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content
    .map((part) =>
      isRecord(part) &&
      part.type === 'text' &&
      part.thought !== true &&
      typeof part.text === 'string'
        ? part.text
        : '',
    )
    .join('');
}
