import {
  normalizeTurnCitation,
  normalizeTurnClaim,
  normalizeTurnSource,
} from '@socrates/core/turnEvidence';
import type { PdfPageTurnSource, TurnRuntime } from '@socrates/contracts';
import type { Paragraph, PhrasingContent, Root, RootContent } from 'mdast';
import type { Plugin } from 'unified';

export type TurnEvidenceView = Pick<TurnRuntime, 'claims' | 'citations' | 'sources'>;
export type CitationPart = {
  text: string;
  ranges: Array<{
    start: number;
    end: number;
    quote: string;
    links: Array<{ url: string; title: string; host: string; kind?: undefined } | PdfPageTurnSource>;
  }>;
};

export function verifiedCitationRanges(
  evidence: TurnEvidenceView | null | undefined,
): CitationPart['ranges'] {
  if (!evidence?.claims?.length) return [];
  const sources = new Map(
    evidence.sources?.flatMap((source) => {
      const valid = normalizeTurnSource(source);
      return valid ? [[valid.id, valid] as const] : [];
    }),
  );
  const citations = new Map(
    evidence.citations?.flatMap((citation) => {
      const valid = normalizeTurnCitation(citation);
      return valid ? [[valid.id, valid.sourceId] as const] : [];
    }),
  );
  return evidence.claims.flatMap((input) => {
    const claim = normalizeTurnClaim(input);
    if (!claim) return [];
    const links = claim.citationIds.flatMap<SourceLink>((id) => {
      const source = sources.get(citations.get(id) ?? '');
      return source?.kind === 'pdf-page' ? [source] : source
        ? [
            {
              url: source.url,
              title: source.title,
              host: new URL(source.url).hostname.replace(/^www\./, ''),
            },
          ]
        : [];
    });
    return links.length ? [{ start: claim.start, end: claim.end, quote: claim.quote, links }] : [];
  });
}

type SourceLink = CitationPart['ranges'][number]['links'][number];

function insertCitations(
  node: Paragraph,
  text: string,
  ranges: CitationPart['ranges'],
  className: string,
) {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) return;
  const insertions = new Map<number, Map<string, SourceLink>>();
  for (const range of ranges) {
    if (
      range.start < start ||
      range.end > end ||
      text.slice(range.start, range.end) !== range.quote
    )
      continue;
    const child = node.children.find((item) => {
      const from = item.position?.start.offset;
      const to = item.position?.end.offset;
      return from !== undefined && to !== undefined && range.end > from && range.end <= to;
    });
    if (!child) continue;
    // Never split a link, code span or formatted node. Text can be split only
    // when its raw Markdown offsets match the displayed characters.
    if (
      child.position?.end.offset !== range.end &&
      (child.type !== 'text' ||
        text.slice(child.position?.start.offset, child.position?.end.offset) !== child.value)
    )
      continue;
    const links = insertions.get(range.end) ?? new Map();
    for (const link of range.links) links.set(link.kind === 'pdf-page' ? link.id : link.url, link);
    insertions.set(range.end, links);
  }
  if (!insertions.size) return;

  const ordered = [...insertions].sort(([a], [b]) => a - b);
  node.children = node.children.flatMap((child): PhrasingContent[] => {
    const from = child.position?.start.offset;
    const to = child.position?.end.offset;
    if (from === undefined || to === undefined) return [child];
    const points = ordered.filter(([offset]) => offset > from && offset <= to);
    if (!points.length) return [child];
    const result: PhrasingContent[] = [];
    let cursor = from;
    for (const [offset, links] of points) {
      if (child.type === 'text' && offset < to) {
        if (offset > cursor)
          result.push({ type: 'text', value: child.value.slice(cursor - from, offset - from) });
      } else if (child.type !== 'text' || cursor === from) result.push(child);
      else result.push({ type: 'text', value: child.value.slice(cursor - from) });
      for (const source of links.values()) {
        if (source.kind === 'pdf-page') {
          result.push({
            type: 'link',
            url: '',
            children: [{ type: 'text', value: source.title }],
            data: {
              hProperties: { pdfCitation: [source.title, source.page, source.reference] },
            },
          });
          continue;
        }
        const title = source.title.replace(/\s+/g, ' ').trim() || source.host;
        result.push({
          type: 'link',
          url: source.url,
          title,
          children: [{ type: 'text', value: source.host }],
          data: {
            hProperties: {
              className: [className],
              target: '_blank',
              rel: ['noopener', 'noreferrer'],
              ariaLabel: title === source.host ? source.host : `${title} · ${source.host}`,
            },
          },
        });
      }
      cursor = offset;
    }
    if (child.type === 'text' && cursor < to)
      result.push({ type: 'text', value: child.value.slice(cursor - from) });
    return result;
  });
}

/** Render only server-confirmed claims at their exact safe inline boundary.
 * Unknown or unsafe placements leave the separate Sources list unchanged. */
export const remarkVerifiedCitations: Plugin<[CitationPart['ranges'], string], Root> =
  (ranges, className) => (tree, file) => {
    const text = String(file.value);
    const visit = (node: Root | RootContent) => {
      if (node.type === 'link' || node.type === 'linkReference') return;
      if (node.type === 'paragraph') insertCitations(node, text, ranges, className);
      if (node.type === 'text') node.value = stripCitationMarkers(node.value);
      if ('children' in node) for (const child of node.children) visit(child as RootContent);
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
  return text.replace(
    /\uE000SOCRATES_CITE_(\d+)\uE001/g,
    (_match, id: string) => stash[Number(id)] ?? '',
  );
}
