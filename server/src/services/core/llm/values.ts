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

/** Read only explicitly public summary fields. Never infer a summary from
 * reasoning_content, thinking, untyped text or opaque reasoning details. */
export function publicSummaryText(delta: Record<string, unknown>): string {
  const read = (value: unknown): string => {
    if (typeof value === 'string') return value;
    return (Array.isArray(value) ? value : [value])
      .filter(isRecord)
      .map((block) => {
        if (block.thought === true) return '';
        if (block.type === 'summary_text' && typeof block.text === 'string') return block.text;
        if (block.type === 'reasoning.summary' && typeof block.summary === 'string')
          return block.summary;
        return '';
      })
      .join('');
  };
  const reasoning = isRecord(delta.reasoning) ? delta.reasoning : undefined;
  return (
    (Array.isArray(delta.reasoning_details) && read(delta.reasoning_details)) ||
    read(delta.reasoning_summary) ||
    (reasoning &&
      reasoning.thought !== true &&
      (!reasoning.type || reasoning.type === 'reasoning') &&
      read(reasoning.summary)) ||
    (Array.isArray(delta.content) && read(delta.content)) ||
    ''
  );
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
