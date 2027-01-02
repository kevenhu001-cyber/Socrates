import { outsideCodeFences } from '../../lib/mathText';

/** Complete only the in-progress line for display. Never invent a URL,
 * close a block fence (which may start a widget), or edit the stored reply. */
export function closeMarkdownTail(source: string) {
  const start = source.lastIndexOf('\n') + 1;
  const line = source.slice(start);
  if (!/[*_~`[]/.test(line) || /^(?: {4}|\t)/.test(line)) return source;
  const close = (prose: string, tail: boolean) => {
    if (!tail) return prose;
    const stack: string[] = [];
    let code = '';
    let math = '';
    let linkStart = -1;
    for (const token of line.matchAll(/\\.|\x60+|\$+|\*+|_+|~~|\[|\]\(/g)) {
      const mark = token[0];
      const pos = token.index;
      if (code) {
        if (mark === code) code = '';
        continue;
      }
      if (math) {
        if (mark === math) math = '';
        continue;
      }
      if (mark.startsWith('\\')) continue;
      if (mark.startsWith('`')) {
        code = mark;
        continue;
      }
      if (mark.startsWith('$')) {
        math = mark;
        continue;
      }
      if (mark === '[') {
        linkStart = pos;
        continue;
      }
      if (mark === '](') {
        // Keep the label readable until the destination arrives.
        if (linkStart >= 0 && !line.includes(')', pos) && line[linkStart - 1] !== '!') {
          return (
            prose.slice(0, prose.length - line.length + linkStart) + line.slice(linkStart + 1, pos)
          );
        }
        linkStart = -1;
        continue;
      }
      const before = line[pos - 1] ?? '';
      const after = line[pos + mark.length] ?? '';
      if (mark.startsWith('_') && /[\p{L}\p{N}]/u.test(before) && /[\p{L}\p{N}]/u.test(after))
        continue;
      if (stack.at(-1) === mark && /\S/.test(before)) stack.pop();
      else if (mark.length <= 2 && /\S/.test(after) && !(/\w/.test(before) && mark === '*')) {
        stack.push(mark);
      }
    }
    if (code.length > 2 || math || !line.trimEnd()) return prose;
    const suffix = code + stack.reverse().join('');
    if (!suffix) return prose;
    const trimmed = prose.trimEnd();
    if (trimmed.endsWith(code || suffix)) return prose;
    if (!code && suffix === '**' && trimmed.endsWith('*') && !trimmed.endsWith('\\*')) {
      return trimmed + '*' + prose.slice(trimmed.length);
    }
    return trimmed + suffix + prose.slice(trimmed.length);
  };
  return /`{3}|~{3}/.test(source) ? outsideCodeFences(source, close) : close(source, true);
}
