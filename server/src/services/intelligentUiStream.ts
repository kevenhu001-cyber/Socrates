import { createUiCompiler, compileUiSource } from './intelligentUiJsx.js';
/** Extract complete native nodes or complete lines of a type-first JSX source.
 * Scans each new character once, including quoted/escaped braces and nested
 * arrays. No speculative JSON repair or execution of incomplete nodes. */
export function createIntelligentUiNodeStream() {
  let previous = '';
  let depth = 0;
  let inString = false;
  let escaped = false;
  let stringStart = 0;
  let topKey = '';
  let keyExpected = true;
  let nodesDepth = 0;
  let nodeStart = -1;
  let compiler: ReturnType<typeof createUiCompiler> | undefined;
  let lineStart = 0;
  let emitted = 0;
  let closed = false;
  let failed = false;
  const nodes: unknown[] = [];
  return {
    push(text: string): { nodes: unknown[]; failed: boolean } {
      if (failed) return { nodes: [], failed: true };
      if (text.length > 64000 || !text.startsWith(previous)) {
        failed = true;
        return { nodes: [], failed };
      }
      const added: unknown[] = [];
      for (let i = previous.length; i < text.length; i++) {
        const c = text[i];
        if (inString) {
          // Begin image work at the closing tag, even if the next token is delayed.
          if (
            !escaped &&
            compiler &&
            !compiler.inScript &&
            c === '>' &&
            text[i - 1] === '/' &&
            i - lineStart <= 1300 &&
            /^\s*<image\s/.test(text.slice(lineStart, i))
          ) {
            try {
              const line = JSON.parse('"' + text.slice(lineStart, i + 1) + '"');
              if (/^\s*<image\s+query\s*=\s*(?:"[^"]*"|'[^']*')\s*\/>$/.test(line)) {
                compiler.line(line);
                lineStart = i + 1;
                added.push(...compiler.nodes.slice(emitted));
                emitted = compiler.nodes.length;
              }
            } catch {
              failed = true;
              break;
            }
          }
          if (escaped) {
            if (compiler && c === 'n') {
              try {
                compiler.line(JSON.parse('"' + text.slice(lineStart, i - 1) + '"'));
                lineStart = i + 1;
                added.push(...compiler.nodes.slice(emitted));
                emitted = compiler.nodes.length;
              } catch {
                failed = true;
                break;
              }
            }
            escaped = false;
            continue;
          }
          if (c === '\\') {
            escaped = true;
            continue;
          }
          if (c === '"') {
            inString = false;
            compiler = undefined;
            if (depth === 1 && keyExpected) {
              try {
                topKey = JSON.parse(text.slice(stringStart, i + 1));
              } catch {
                failed = true;
                break;
              }
              keyExpected = false;
            }
          }
          continue;
        }
        if (c === '"') {
          inString = true;
          stringStart = i;
          // The compact, type-first form can publish complete lines even
          // before the enclosing JSON string or layout has closed.
          if (
            nodeStart >= 0 &&
            !nodes.length &&
            i - nodeStart < 128 &&
            /^\{\s*"type"\s*:\s*"jsx"\s*,\s*"source"\s*:\s*$/.test(text.slice(nodeStart, i))
          ) {
            compiler = createUiCompiler();
            lineStart = i + 1;
          }
          continue;
        }
        if (c === ',' && depth === 1) {
          keyExpected = true;
          topKey = '';
        }
        if (c === '{' || c === '[') {
          if (!closed && c === '[' && depth === 1 && topKey === 'nodes') nodesDepth = depth + 1;
          if (nodesDepth && depth === nodesDepth) {
            if (c !== '{') {
              failed = true;
              break;
            }
            nodeStart = i;
          }
          depth++;
        } else if (c === '}' || c === ']') {
          if (nodeStart >= 0 && c === '}' && depth === nodesDepth + 1) {
            try {
              const node: unknown = JSON.parse(text.slice(nodeStart, i + 1));
              nodes.push(node);
              if (node && typeof node === 'object' && 'type' in node && node.type === 'jsx') {
                if (nodes.length !== 1 || !('source' in node) || typeof node.source !== 'string')
                  throw new Error();
                added.push(...compileUiSource(node.source).slice(emitted));
              } else added.push(node);
              if (nodes.length > 80) {
                failed = true;
                break;
              }
            } catch {
              failed = true;
              break;
            }
            nodeStart = -1;
          }
          if (c === ']' && depth === nodesDepth) {
            closed = true;
            nodesDepth = 0;
          }
          depth--;
          if (depth < 0) {
            failed = true;
            break;
          }
        } else if (nodesDepth && depth === nodesDepth && !/[\s,]/.test(c)) {
          failed = true;
          break;
        }
      }
      previous = text;
      return { nodes: failed ? [] : added, failed };
    },
  };
}
