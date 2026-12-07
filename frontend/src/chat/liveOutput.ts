/** Bounded head/tail preview for completed tool-output lines. */
export interface LivePreview {
  head: string[];
  tail: string[];
  /** Line still being assembled (no trailing newline yet). */
  pending: string;
  /** Complete lines dropped from the middle. */
  omittedLines: number;
  /** Bytes dropped from the middle. */
  omittedBytes: number;
  totalBytes: number;
  totalLines: number;
}

export interface LiveOutputBufferHandle {
  push(chunk: string): void;
  preview(): LivePreview;
}

/* Codex LiveCommandOutput defaults: 50 preview lines, 1 MiB cap. */
export const DEFAULT_MAX_LINES = 50;
export const DEFAULT_MAX_BYTES = 1024 * 1024;

const encoder = new TextEncoder();

function byteLength(text: string): number {
  return encoder.encode(text).length;
}

export function createLiveOutputBuffer(
  maxLines: number = DEFAULT_MAX_LINES,
  maxBytes: number = DEFAULT_MAX_BYTES,
): LiveOutputBufferHandle {
  const head: string[] = [];
  const tail: string[] = [];
  let pending = '';
  let omittedLines = 0;
  let omittedBytes = 0;
  let storedBytes = 0;
  let totalBytes = 0;
  let totalLines = 0;
  const linesCap = Math.max(1, maxLines);
  const bytesCap = Math.max(1, maxBytes);

  function completeLine(line: string): void {
    totalLines++;
    const len = byteLength(line);
    if (storedBytes + len > bytesCap) {
      omittedLines++;
      omittedBytes += len;
      return;
    }
    if (head.length < linesCap) {
      storedBytes += len;
      head.push(line);
      return;
    }
    if (tail.length < linesCap) {
      storedBytes += len;
      tail.push(line);
      return;
    }
    const evicted = tail.shift() as string;
    tail.push(line);
    omittedLines++;
    omittedBytes += byteLength(evicted);
  }

  return {
    push(chunk: string): void {
      totalBytes += byteLength(chunk);
      // Pending cannot contain a newline. Search only the newly received
      // chunk, so a long partial line does not get rescanned on every push.
      let start = 0;
      let newline = chunk.indexOf('\n');
      while (newline !== -1) {
        let line = pending + chunk.slice(start, newline);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        completeLine(line);
        pending = '';
        start = newline + 1;
        newline = chunk.indexOf('\n', start);
      }
      pending += chunk.slice(start);
    },
    preview(): LivePreview {
      return {
        head: [...head],
        tail: [...tail],
        pending,
        omittedLines,
        omittedBytes,
        totalBytes,
        totalLines,
      };
    },
  };
}

/**
 * Renders a preview into display text: head, an omission marker when lines
 * were dropped, tail, then the pending partial line.
 */
export function renderLivePreview(preview: LivePreview): string {
  const parts = [...preview.head];
  if (preview.omittedLines > 0) {
    const bytes = preview.omittedBytes > 0 ? ` (${preview.omittedBytes} B)` : '';
    parts.push(`… +${preview.omittedLines} lines${bytes} omitted`);
  }
  parts.push(...preview.tail);
  if (preview.pending !== '') parts.push(preview.pending);
  return parts.join('\n');
}
