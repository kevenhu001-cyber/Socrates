import { createUiCompiler, compileUiSource } from './intelligentUiJsx.js';

type Row = Record<string, unknown>;
type Patch = { nodeId: string; props: Record<string, unknown> };
type Changes = { nodes: unknown[]; patches: Patch[]; failed: boolean };

function sameValue(a: unknown, b: unknown) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Both transports feed decoded JSX deltas here. Complete lines are immutable.
 * Only the current leaf/script can change, so a new token never needs a diff
 * against the entire document. Coalesce all changes in one provider chunk. */
export function createUiSourceStream() {
  const compiler = createUiCompiler();
  let length = 0;
  let pending = '';
  let lastPreview = -1;
  let published = 0;
  let provisional: Row | undefined;
  let failed = false;

  function changes(rows: Row[], preview?: Row): Changes {
    const nodes = rows.slice(published);
    const patches: Patch[] = [];
    if (preview) nodes.push(preview);
    const first = nodes[0];
    if (first && provisional) {
      if (first.id !== provisional.id || first.type !== provisional.type) throw new Error();
      nodes.shift();
      const props: Row = {};
      for (const key of Object.keys(first)) {
        if (['id', 'type', 'parent', 'state'].includes(key)) continue;
        if (!sameValue(provisional[key], first[key])) props[key] = first[key];
      }
      if (Object.keys(props).length) patches.push({ nodeId: String(first.id), props });
    }
    published = rows.length;
    // An unfinished expression can temporarily fail to parse. Keep its last
    // valid frame as the patch target until the line is complete.
    if (first) provisional = preview;
    return { nodes, patches, failed: false };
  }

  return {
    push(chunk: string): Changes {
      length += chunk.length;
      if (failed || length > 16000) return { nodes: [], patches: [], failed: true };
      try {
        let start = 0;
        for (let end = chunk.indexOf('\n'); end >= 0; end = chunk.indexOf('\n', start)) {
          compiler.line(pending + chunk.slice(start, end));
          pending = '';
          lastPreview = -1;
          start = end + 1;
        }
        pending += chunk.slice(start);
        const script = compiler.inScript;
        const threshold = script ? 24 : 12;
        const trigger = /[;})\]>]\s*$/.test(pending);
        if (
          (script || pending.trimStart().startsWith('<')) &&
          (lastPreview < 0 || pending.length >= lastPreview + threshold || trigger) &&
          (!script || pending.trim() !== '</script>')
        ) {
          lastPreview = pending.length;
          return changes(compiler.nodes, compiler.preview(pending));
        }
        return changes(compiler.nodes);
      } catch {
        failed = true;
        return { nodes: [], patches: [], failed };
      }
    },
    complete(source: string) {
      return changes(compileUiSource(source));
    },
  };
}

/** Extract complete native nodes or progressively compiled lines of a type-first
 * JSX source. Scans each new character once, including quoted/escaped braces and
 * nested arrays. Incomplete leaf lines and scripts are auto-closed for preview. */
export function createIntelligentUiNodeStream() {
  let previous = '';
  let depth = 0;
  let inString = false;
  let escaped = false;
  let stringStart = 0;
  let stringRole: '' | 'key' | 'node' = '';
  let topKey = '';
  let keyExpected = true;
  let nodesDepth = 0;
  let nodeStart = -1;
  let nodeKeyExpected = true;
  let nodeKey = '';
  let nodeIsJsx = false;
  let jsx: ReturnType<typeof createUiSourceStream> | undefined;
  let encodedStart = -1;
  let closed = false;
  let failed = false;
  const nodes: unknown[] = [];
  return {
    push(text: string): Changes {
      if (failed) return { nodes: [], patches: [], failed: true };
      if (text.length > 64000 || !text.startsWith(previous)) {
        failed = true;
        return { nodes: [], patches: [], failed };
      }
      if (text.length === previous.length) return { nodes: [], patches: [], failed: false };
      const added: unknown[] = [];
      const patches: Patch[] = [];
      const append = (result: Changes) => {
        added.push(...result.nodes);
        patches.push(...result.patches);
        if (result.failed) failed = true;
      };
      const decodeSource = (end: number, complete: boolean) => {
        if (!jsx || encodedStart < 0 || end === encodedStart) return;
        try {
          const chunk: string = JSON.parse('"' + text.slice(encodedStart, end) + '"');
          encodedStart = end;
          append(jsx.push(chunk));
        } catch {
          // A chunk can end inside an escape. Retry only its undecoded suffix.
          if (complete) failed = true;
        }
      };
      for (let i = previous.length; i < text.length; i++) {
        const c = text[i];
        if (inString) {
          if (escaped) {
            escaped = false;
            continue;
          }
          if (c === '\\') {
            escaped = true;
            continue;
          }
          if (c === '"') {
            inString = false;
            if (stringRole) {
              try {
                if (stringRole === 'key') {
                  nodeKey = JSON.parse(text.slice(stringStart, i + 1));
                  nodeKeyExpected = false;
                } else if (nodeKey === 'type') {
                  nodeIsJsx = JSON.parse(text.slice(stringStart, i + 1)) === 'jsx';
                }
              } catch {
                failed = true;
                break;
              }
              stringRole = '';
            }
            decodeSource(i, true);
            encodedStart = -1;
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
          if (nodeStart >= 0 && depth === nodesDepth + 1) {
            if (nodeKeyExpected) stringRole = 'key';
            else if (!nodes.length && nodeKey === 'source' && nodeIsJsx) {
              stringRole = 'node';
              // The compact type-first form can publish complete lines even
              // before the enclosing JSON string or layout has closed.
              jsx = createUiSourceStream();
              encodedStart = i + 1;
            } else if (nodeKey === 'type' || nodeKey === 'source') {
              stringRole = 'node';
            }
          }
          continue;
        }
        if (c === ',' && depth === 1) {
          keyExpected = true;
          topKey = '';
        }
        if (c === ',' && nodeStart >= 0 && depth === nodesDepth + 1) {
          nodeKeyExpected = true;
          nodeKey = '';
        }
        if (c === ':' && nodeStart >= 0 && depth === nodesDepth + 1) {
          nodeKeyExpected = false;
        }
        if (c === '{' || c === '[') {
          if (!closed && c === '[' && depth === 1 && topKey === 'nodes') nodesDepth = depth + 1;
          if (nodesDepth && depth === nodesDepth) {
            if (c !== '{') {
              failed = true;
              break;
            }
            nodeStart = i;
            nodeKeyExpected = true;
            nodeKey = '';
            nodeIsJsx = false;
            stringRole = '';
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
                append((jsx ?? createUiSourceStream()).complete(node.source));
                jsx = undefined;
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
            nodeKeyExpected = true;
            nodeKey = '';
            nodeIsJsx = false;
            stringRole = '';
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
      if (!failed && inString) decodeSource(text.length, false);
      previous = text;
      return { nodes: failed ? [] : added, patches: failed ? [] : patches, failed };
    },
  };
}
