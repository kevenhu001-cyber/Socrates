type Localize = (copy: Readonly<{ en: string; zh: string }>) => string;

function stateValueText(value: unknown) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '[unserializable value]';
  }
}

/** Render submitted widget state as a readable draft without silently dropping answers. */
export function promptState(formState: unknown, t: Localize) {
  if (!formState || typeof formState !== 'object' || Array.isArray(formState)) return '';
  const entries = Object.entries(formState as Record<string, unknown>);
  if (!entries.length) return '';
  const valueLimit = 2000;
  const stateLimit = 6000;
  const omittedCharacters = (count: number) =>
    t({ en: `… [${count} characters omitted]`, zh: `……（另省略 ${count} 个字符）` });
  const lines: string[] = [];
  let used = 0;
  let omittedFields = 0;
  for (const [index, [key, value]] of entries.entries()) {
    const normalized = key.replace(/\s+/g, ' ').trim();
    const label = normalized.length > 80 ? `${normalized.slice(0, 77)}…` : normalized;
    const text = stateValueText(value);
    const clipped = text.length > valueLimit ? text.slice(0, valueLimit) : text;
    const omitted = text.length - clipped.length;
    const blockLines = clipped.includes('\n')
      ? [`- ${label}:`, ...clipped.split('\n').map((line) => `  ${line}`)]
      : [`- ${label}: ${clipped}`];
    if (omitted) blockLines.push(`  ${omittedCharacters(omitted)}`);
    const block = blockLines.join('\n');
    const size = used + block.length + (lines.length ? 1 : 0);
    if (size > stateLimit) {
      omittedFields = entries.length - index;
      break;
    }
    lines.push(block);
    used = size;
  }
  if (omittedFields)
    lines.push(
      t({
        en: `- … [${omittedFields} fields omitted to keep this handoff editable]`,
        zh: `- ……（为保持草稿可编辑，另省略 ${omittedFields} 个字段）`,
      }),
    );
  return `\n\n${t({ en: 'Current interactive state:', zh: '当前交互状态：' })}\n${lines.join('\n')}`;
}
