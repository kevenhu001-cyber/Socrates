/* Inline <think> scanner.
 *
 * Extracted from transport.ts: separates model reasoning that arrives
 * inline in the content stream (`<think>…</think>`, possibly split
 * across chunks) from visible text, buffering a partial open tag at
 * chunk boundaries so a split tag is neither shown nor lost. */

export interface InlineThinkScanner {
  push(delta: unknown): void;
  flushVisibleTail(): void;
  finish(): boolean;
  readonly isOpen: boolean;
  readonly hasPendingThought: boolean;
}

const OPEN_TAG = ' thinking';
const CLOSE_TAG = '</think>';

function pendingOpenTagLength(text: string): number {
  for (let length = Math.min(text.length, OPEN_TAG.length - 1); length > 0; length -= 1) {
    if (text.slice(-length) === OPEN_TAG.slice(0, length)) return length;
  }
  return 0;
}

export function createInlineThinkScanner({
  onVisibleText,
  onThinking,
}: {
  onVisibleText(text: string): void;
  onThinking?(text: string): void;
}): InlineThinkScanner {
  let thinkOpen = false;
  let thinkTail = '';
  let thinkBuffer = '';

  function emitVisible(text: string): void {
    if (!text) return;
    try {
      onVisibleText(text);
    } catch {
      /* empty-catch: intentional — a consumer callback must not break the transport */
    }
  }

  function emitThinking(text: string): void {
    if (!text || typeof onThinking !== 'function') return;
    try {
      onThinking(text);
    } catch {
      /* empty-catch: intentional — a consumer callback must not break the transport */
    }
  }

  function flushVisibleTail(): void {
    if (thinkOpen || !thinkTail.length) return;
    const keepLength = pendingOpenTagLength(thinkTail);
    const visibleLength = thinkTail.length - keepLength;
    if (visibleLength <= 0) return;
    emitVisible(thinkTail.slice(0, visibleLength));
    thinkTail = thinkTail.slice(visibleLength);
  }

  function push(delta: unknown): void {
    if (typeof delta !== 'string' || !delta.length) return;
    let pending = delta;
    while (true) {
      const probe = thinkTail + pending;
      if (!thinkOpen) {
        const openIndex = probe.indexOf(OPEN_TAG);
        if (openIndex === -1) {
          const visibleLength = probe.length - pendingOpenTagLength(probe);
          emitVisible(probe.slice(0, visibleLength));
          thinkTail = probe.slice(visibleLength);
          return;
        }

        emitVisible(probe.slice(0, openIndex));
        thinkTail = '';
        thinkOpen = true;
        thinkBuffer = '';
        pending = probe.slice(openIndex + OPEN_TAG.length);
        continue;
      }

      const closeIndex = probe.indexOf(CLOSE_TAG);
      if (closeIndex === -1) {
        const flushIndex = Math.max(0, probe.length - 7);
        thinkBuffer += probe.slice(0, flushIndex);
        thinkTail = probe.slice(flushIndex);
        if (typeof onThinking === 'function' && thinkBuffer.length > 0) {
          emitThinking(thinkBuffer);
          thinkBuffer = '';
        }
        return;
      }

      thinkBuffer += probe.slice(0, closeIndex);
      emitThinking(thinkBuffer);
      thinkBuffer = '';
      thinkOpen = false;
      thinkTail = '';
      pending = probe.slice(closeIndex + CLOSE_TAG.length);
    }
  }

  function finish(): boolean {
    if (thinkOpen && typeof onThinking === 'function') {
      const remaining = thinkBuffer + thinkTail;
      emitThinking(remaining);
      thinkBuffer = '';
      thinkTail = '';
      thinkOpen = false;
      return remaining.length > 0;
    }
    if (!thinkOpen && thinkTail.length > 0) {
      flushVisibleTail();
      thinkTail = '';
    }
    return false;
  }

  return {
    push,
    flushVisibleTail,
    finish,
    get isOpen() {
      return thinkOpen;
    },
    get hasPendingThought() {
      return thinkBuffer.length > 0;
    },
  };
}
