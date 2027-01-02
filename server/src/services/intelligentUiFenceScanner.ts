/** Scan the exact answer stream (UTF-16 offsets, including CRLF). Ordinary
 * Markdown fences shield examples from compilation, even when a longer
 * delimiter encloses a triple-backtick example. Only canonical, top-level
 * sui/socrates-ui blocks are programs. */
export type InlineUiFenceEvents = {
  onOpen: (textOffset: number) => void;
  onBody: (text: string) => void;
  onClose: (explicit: boolean) => void;
};

const UI_OPEN = /^```(sui|socrates-ui)[ \t]*\r?$/;
const CODE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)\r?$/;
const CODE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*\r?$/;
const POSSIBLE_CLOSE = /^ {0,3}(?:`{0,2}|`{3,}[ \t]*\r?)$/;

export function createInlineUiFenceScanner(events: InlineUiFenceEvents) {
  let delimiter = '';
  let inside = false;
  let sawUiFence = false;
  let lineStart = 0;
  let buffered = '';
  let bodyLine = false;

  function consume(part: string, terminated: boolean) {
    // Never wait for a newline to show a control or start a photo. Only a
    // possible closing delimiter must be withheld across chunk boundaries.
    if (!bodyLine) buffered += part;
    if (inside && (bodyLine || !POSSIBLE_CLOSE.test(buffered))) {
      const text = bodyLine ? part : buffered;
      if (text || terminated) events.onBody(terminated ? text + '\n' : text);
      buffered = '';
      bodyLine = !terminated;
      lineStart += text.length + Number(terminated);
      return;
    }
    if (!terminated) return;
    endLine(true);
  }

  function endLine(terminated: boolean) {
    const line = buffered;
    buffered = '';
    if (delimiter) {
      if (CODE_CLOSE.exec(line)?.[1].startsWith(delimiter)) {
        delimiter = '';
        if (inside) events.onClose(true);
        inside = false;
      } else if (inside) {
        events.onBody(terminated ? line + '\n' : line);
      }
    } else if (UI_OPEN.test(line)) {
      delimiter = '```';
      inside = true;
      sawUiFence = true;
      events.onOpen(lineStart);
    } else {
      const match = CODE_OPEN.exec(line);
      if (match && (match[1][0] === '~' || !match[2].includes('`'))) delimiter = match[1];
    }
    lineStart += line.length + Number(terminated);
  }

  return {
    push(chunk: string) {
      let start = 0;
      while (start < chunk.length) {
        const end = chunk.indexOf('\n', start);
        if (end < 0) {
          consume(chunk.slice(start), false);
          break;
        }
        consume(chunk.slice(start, end), true);
        start = end + 1;
      }
    },
    flush() {
      if (buffered) endLine(false);
      if (inside) events.onClose(false);
      inside = false;
      bodyLine = false;
      delimiter = '';
    },
    get insideUiFence() {
      return inside;
    },
    get sawUiFence() {
      return sawUiFence;
    },
  };
}
