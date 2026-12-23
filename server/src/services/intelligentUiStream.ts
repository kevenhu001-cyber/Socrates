import { createUiCompiler, compileUiSource } from './intelligentUiJsx.js';
type Row = Record<string, unknown>;
type Patch = { nodeId: string; props: Record<string, unknown> };
/** Extract complete native nodes or progressively compiled lines of a type-first
 * JSX source. Scans each new character once, including quoted/escaped braces and
 * nested arrays. Incomplete leaf lines and scripts are auto-closed for preview. */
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
  let previewNode: Row | undefined;
  let previousVisible: Row[] = [];
  let lastLinePreview = -1;
  let lastScriptPreview = -1;
  let closed = false;
  let failed = false;
  const nodes: unknown[] = [];
  return {
    push(text: string): { nodes: unknown[]; patches: Patch[]; failed: boolean } {
      if (failed) return { nodes: [], patches: [], failed: true };
      if (text.length > 64000 || !text.startsWith(previous)) {
        failed = true;
        return { nodes: [], patches: [], failed };
      }
      const added: unknown[] = [];
      const patches: Patch[] = [];
      const syncVisible = (current: Row[]) => {
        const before = new Map(previousVisible.map((node) => [String(node.id), node]));
        for (const node of current) {
          const id = String(node.id);
          const previousNode = before.get(id);
          if (!previousNode) {
            added.push(node);
            continue;
          }
          if (JSON.stringify(previousNode) === JSON.stringify(node)) continue;
          const props: Record<string, unknown> = {};
          for (const key of Object.keys(node)) {
            if (key === 'id' || key === 'type' || key === 'parent' || key === 'state') continue;
            if (JSON.stringify(previousNode[key]) !== JSON.stringify(node[key]))
              props[key] = node[key];
          }
          if (Object.keys(props).length) patches.push({ nodeId: id, props });
        }
        previousVisible = current;
      };
      const syncCompiler = () => {
        if (!compiler) return;
        syncVisible([...compiler.nodes, ...(previewNode ? [previewNode] : [])]);
      };
      const maybePreview = (raw: string) => {
        if (!compiler) return;
        let pending: string;
        try {
          pending = JSON.parse('"' + raw.slice(lineStart) + '"');
        } catch {
          return;
        }
        if (compiler.inScript) {
          if (pending.trim() === '</script>') return;
          if (
            lastScriptPreview >= 0 &&
            pending.length < lastScriptPreview + 24 &&
            !/[;})\]>]\s*$/.test(pending)
          )
            return;
          lastScriptPreview = pending.length;
          const next = compiler.preview(pending);
          if (next) previewNode = next;
          return;
        }
        if (!pending.trim()) return;
        if (
          lastLinePreview >= 0 &&
          pending.length < lastLinePreview + 12 &&
          !/[>})\];]\s*$/.test(pending)
        )
          return;
        lastLinePreview = pending.length;
        const next = compiler.preview(pending);
        if (next) previewNode = next;
      };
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
                previewNode = undefined;
                lastLinePreview = -1;
                syncCompiler();
              }
            } catch {
              failed = true;
              break;
            }
          }
          if (escaped) {
            if (compiler && c === 'n') {
              try {
                const line = JSON.parse('"' + text.slice(lineStart, i - 1) + '"');
                compiler.line(line);
                lineStart = i + 1;
                if (!compiler.inScript || line.trim() === '</script>') {
                  previewNode = undefined;
                  lastLinePreview = -1;
                  lastScriptPreview = -1;
                } else {
                  lastScriptPreview = -1;
                }
                syncCompiler();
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
            previewNode = undefined;
            previousVisible = [];
            lastLinePreview = -1;
            lastScriptPreview = -1;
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
                const finalNodes = compileUiSource(node.source) as Row[];
                previewNode = undefined;
                compiler = undefined;
                syncVisible(finalNodes);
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
      if (!failed && compiler && inString) {
        maybePreview(text);
        syncCompiler();
      }
      previous = text;
      return { nodes: failed ? [] : added, patches: failed ? [] : patches, failed };
    },
  };
}
