/**
 * Remove `[1]` / `[2,3]` / `【1】` web-search citation markers from assistant
 * prose. The prompt forbids them, but models add them anyway and the reader
 * sees raw bracket noise; the sources themselves stay in the search tool row.
 *
 * Protected content is stashed first: fenced and inline code, `\(…\)`, `\[…\]`
 * and `$…$` math (a[1] indexing must survive), markdown links `[1](url)` and
 * reference definitions `[1]: url` (a following `(`/`:` cancels the strip).
 *
 * Ported from `frontend/src/render/text.ts`; idempotent, so the streaming
 * preprocessor can call it every frame.
 */
export function stripCitationMarkers(value: string): string {
  let text = String(value ?? '');
  if (text.indexOf('[') === -1 && text.indexOf('【') === -1) return text;
  const stash: string[] = [];
  const keep = (kept: string): string => {
    stash.push(kept);
    return `\uE000SOCRATES_CITE_${stash.length - 1}\uE001`;
  };
  text = text.replace(/```[\w-]*\n?[\s\S]*?```/g, keep);
  text = text.replace(/`[^`\n]+`/g, keep);
  text = text.replace(/\\\[[\s\S]+?\\\]/g, keep);
  text = text.replace(/\\\([\s\S]+?\\\)/g, keep);
  text = text.replace(/\$[^$\n]+\$/g, keep);
  text = text.replace(
    /[ \t]?((?:[[【]\d{1,3}(?:\s*[,，\-–~]\s*\d{1,3}){0,3}[\]】])+)(?!\s*[(（:[])/g,
    (match, run: string) => {
      // Every group must pair the same bracket style; a stray "[1】" stays.
      const ok =
        /^(?:\[\d{1,3}(?:\s*[,，\-–~]\s*\d{1,3}){0,3}\]|【\d{1,3}(?:\s*[,，\-–~]\s*\d{1,3}){0,3}】)+$/.test(
          String(run),
        );
      return ok ? '' : match;
    },
  );
  return text.replace(/\uE000SOCRATES_CITE_(\d+)\uE001/g, (_match, id: string) => stash[Number(id)] ?? '');
}
