import { normalizeTurnCitation, normalizeTurnClaim, normalizeTurnSource } from '@socrates/core/turnEvidence';
import type { TurnRuntime } from '@socrates/contracts';
import type { Root, RootContent } from 'mdast';
import type { Plugin } from 'unified';

export type TurnEvidenceView = Pick<TurnRuntime, 'claims' | 'citations' | 'sources'>;
export type CitationPart = {
  text: string;
  ranges: Array<{ start: number; end: number; quote: string; links: Array<{ url: string; title: string; host: string }> }>;
};

export function verifiedCitationRanges(evidence: TurnEvidenceView | null | undefined): CitationPart['ranges'] {
  if (!evidence?.claims?.length) return [];
  const sources = new Map(evidence.sources?.flatMap((source) => {
    const valid = normalizeTurnSource(source);
    return valid ? [[valid.id, valid] as const] : [];
  }));
  const citations = new Map(evidence.citations?.flatMap((citation) => {
    const valid = normalizeTurnCitation(citation);
    return valid ? [[valid.id, valid.sourceId] as const] : [];
  }));
  return evidence.claims.flatMap((input) => {
    const claim = normalizeTurnClaim(input);
    if (!claim) return [];
    const links = claim.citationIds.flatMap((id) => {
      const source = sources.get(citations.get(id) ?? '');
      return source ? [{ url: source.url, title: source.title, host: new URL(source.url).hostname.replace(/^www\./, '') }] : [];
    });
    return links.length ? [{ start: claim.start, end: claim.end, quote: claim.quote, links }] : [];
  });
}

/** Add links after the containing paragraph, not by splicing Markdown inside
 * a link, list, expression or code block. Only server-confirmed quote ranges
 * can create these links; numerical model markers never choose a URL. */
export const remarkVerifiedCitations: Plugin<[CitationPart['ranges'], string], Root> = (ranges, className) => (tree, file) => {
  const text = String(file.value);
  const visit = (node: Root | RootContent) => {
    if (node.type === 'link' || node.type === 'linkReference') return;
    if (node.type === 'text') node.value = stripCitationMarkers(node.value);
    if ('children' in node) for (const child of node.children) visit(child as RootContent);
    if (node.type !== 'paragraph') return;
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) return;
    const links = new Map(ranges.filter((range) => range.start >= start && range.end <= end
      && text.slice(range.start, range.end) === range.quote)
      .flatMap((range) => range.links.map((link) => [link.url, link] as const)));
    if (!links.size) return;
    node.children.push({ type: 'break' });
    for (const source of links.values()) {
      const url = new URL(source.url);
      const title = source.title.replace(/\s+/g, ' ').trim();
      const hasTitle = title && title.toLowerCase() !== url.hostname && title.toLowerCase() !== source.host
        && !/^https?:\/\//i.test(title);
      // Search often supplies only a hostname. Use its path in that case
      // so two untitled articles on the same site are still distinguishable.
      const label = hasTitle ? `${title} · ${source.host}`
        : `${source.host}${url.pathname === '/' ? '' : url.pathname}`;
      node.children.push({
        type: 'link', url: source.url,
        children: [{ type: 'text', value: label }],
        data: { hProperties: { className: [className], target: '_blank', rel: ['noopener', 'noreferrer'] } },
      });
    }
  };
  visit(tree);
};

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
