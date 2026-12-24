/** Incremental scanner for inline Intelligent UI fences in the answer text stream.
 *
 * The model writes ```` ```sui ```` or ```` ```socrates-ui ```` blocks directly in its
 * prose (single-pass mixed generation, ADR 0031). This scanner consumes the same
 * chunks that are appended to the turn's fullText, in order, and reports:
 *
 * - onOpen(textOffset): a UI fence opened at this absolute offset in fullText
 *   (the position of the opening fence line's first character);
 * - onBody(text): fence body content, exactly as written, excluding the
 *   opening/closing fence lines themselves;
 * - onClose(explicit): the fence closed (or the stream ended inside the fence — the
 *   caller then commits whatever the partial body compiled to).
 *
 * Fences inside other code blocks (```plain blocks) are not treated as UI.
 * Tilde fences and four-backtick nesting are out of scope: the model is taught
 * the canonical form, and anything else degrades to plain client-side rendering.
 *
 * The scanner is chunk-boundary agnostic and allocation-light: it processes one
 * line at a time and only buffers the current partial line.
 */
export type InlineUiFenceEvents = {
  onOpen: (textOffset: number) => void;
  onBody: (text: string) => void;
  onClose: (explicit: boolean) => void;
};

const UI_OPEN = /^```(sui|socrates-ui)[ \t]*\r?$/;
const PLAIN_OPEN = /^```[^`\s].*\r?$/;
const BARE_CLOSE = /^```[ \t]*\r?$/;

export function createInlineUiFenceScanner(events: InlineUiFenceEvents) {
  let state: 'prose' | 'plain' | 'ui' = 'prose';
  let line = '';
  let lineStart = 0;
  let pos = 0;
  let open = false;

  const lineEnd = (terminated: boolean) => {
    const text = line + (terminated ? '\n' : '');
    if (state === 'ui') {
      if (BARE_CLOSE.test(line)) {
        state = 'prose';
        events.onClose(true);
      } else {
        events.onBody(text);
      }
    } else if (state === 'plain') {
      if (BARE_CLOSE.test(line)) state = 'prose';
    } else if (UI_OPEN.test(line)) {
      state = 'ui';
      open = true;
      events.onOpen(lineStart);
    } else if (PLAIN_OPEN.test(line) || BARE_CLOSE.test(line)) {
      state = 'plain';
    }
    pos += line.length + (terminated ? 1 : 0);
    lineStart = pos;
    line = '';
  };

  return {
    push(chunk: string) {
      for (let i = 0; i < chunk.length; i++) {
        const c = chunk[i];
        if (c === '\n') {
          lineEnd(true);
        } else {
          line += c;
        }
      }
    },
    /** End of the answer stream. An unterminated partial line is still content;
     * an unclosed UI fence auto-closes so its partial program can be committed. */
    flush() {
      if (line) lineEnd(false);
      if (state === 'ui') {
        state = 'prose';
        events.onClose(false);
      }
    },
    get insideUiFence() {
      return state === 'ui';
    },
    get sawUiFence() {
      return open;
    },
  };
}
