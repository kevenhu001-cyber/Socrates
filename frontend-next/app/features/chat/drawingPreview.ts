// Only inert illustrations can use the scriptless inline drawing frame.
// Sanitization and resource checks still belong to the renderer.
export function isStaticDrawing(source: unknown): source is string {
  return (
    typeof source === 'string' &&
    /<svg\b/i.test(source) &&
    !/<(?:foreignObject|animate\w*|set|a|script)\b/i.test(source)
  );
}

// The server emits cumulative argument snapshots, often in the middle of a
// JSON escape. Only extract a string, never interpret a partial program.
export function drawingPreview(args: string) {
  if (!args.includes('svg_illustration') || args.length > 160_000) return '';
  const field = /"source"\s*:\s*"((?:[^"\\]|\\.)*)/g;
  for (const match of args.matchAll(field)) {
    try {
      const value = JSON.parse('"' + match[1].replace(/\\u[\da-f]{0,3}$/i, '') + '"') as string;
      if (/^\s*(?:<\?xml[^>]*>\s*)?<svg\b/i.test(value)) return value;
    } catch {
      // empty-catch: intentional — a new snapshot will complete the escape.
    }
  }
  return '';
}
