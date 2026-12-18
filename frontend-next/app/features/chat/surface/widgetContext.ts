type Entry = {
  title: string;
  details: string;
  sequence: number;
};

const entries = new Map<string, Entry>();
let sequence = 0;

function clean(value: string, length: number) {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

/** Publish the user-visible state of one live widget. Empty details unpublish it:
 * the model already knows the generated defaults from the conversation itself. */
export function publishWidgetContext(id: string, title: string | undefined, details: string) {
  const text = clean(details, 420);
  if (!text) entries.delete(id);
  else entries.set(id, { title: clean(title || '', 80), details: text, sequence: ++sequence });
}

export function unpublishWidgetContext(id: string) {
  entries.delete(id);
}

/** Hidden just-in-time context for the next provider turn, mirroring ChatGPT's
 * widget-state contract without putting implementation noise into the user's draft. */
export function widgetContextInstruction(): string {
  if (!entries.size) return '';
  const latest = [...entries.values()]
    .sort((a, b) => b.sequence - a.sequence)
    .slice(0, 4)
    .reverse();
  const lines = latest.map((entry) => `- ${entry.title || 'Interactive result'}: ${entry.details}`);
  return [
    '[Live interactive UI state]',
    'The user may refer to visible interactive controls with words like "this", "current", or "after I changed it". Use these values as the current widget state; do not repeat this context unless it helps answer.',
    ...lines,
  ].join('\n');
}
