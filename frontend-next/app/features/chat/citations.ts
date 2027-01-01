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
    links: Array<
      | { url: string; title: string; host: string; snippet?: string; kind?: undefined }
      | PdfPageTurnSource
    >;
  }>;
};

function clipEvidenceSnippet(text: string, limit = 180) {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit + 1);
  const phraseEnd = Math.max(
    cut.lastIndexOf('。'),
    cut.lastIndexOf('！'),
    cut.lastIndexOf('？'),
    cut.lastIndexOf('. '),
    cut.lastIndexOf('! '),
    cut.lastIndexOf('? '),
  );
  if (phraseEnd > limit * 0.45) return cut.slice(0, phraseEnd + 1).trimEnd();
  const wordEnd = cut.lastIndexOf(' ');
  return cut.slice(0, wordEnd > limit * 0.55 ? wordEnd : limit).trimEnd() + '…';
}

function evidenceSnippet(value: unknown) {
  if (typeof value !== 'string') return undefined;
  if ((value.match(/\|/g)?.length ?? 0) >= 3) return undefined;
  const flat = value
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, '')
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/\s*\|\s*/g, ' · ')
    .replace(/(\s*·\s*){2,}/g, ' · ')
    .replace(/\s+/g, ' ')
    .replace(/^[·\s]+|[·\s]+$/g, '')
    .trim();
  if (!flat) return undefined;
  return clipEvidenceSnippet(flat);
}


export function webSourceKey(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    url.hash = '';
    url.hostname = url.hostname.replace(/^www\./, '');
    return url.href;
  } catch {
    return '';
  }
}

/** A bare autolinked URL should expose its provenance, not dominate the
 * reading measure with a scheme and a multi-segment path. Keep the host and
 * final path segment; the anchor target remains exact. */
export function compactBareUrlLabel(text: string, href: string | undefined) {
  const visible = text.trim();
  if (!/^https?:\/\//i.test(visible) || !href) return '';
  try {
    const written = new URL(visible);
    const target = new URL(href);
    if (
      (written.protocol !== 'https:' && written.protocol !== 'http:') ||
      written.href !== target.href
    )
      return '';
    const host = `${target.hostname.replace(/^www\./, '')}${target.port ? `:${target.port}` : ''}`;
    const decode = (value: string) => {
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    };
    const segments = target.pathname.split('/').filter(Boolean).map(decode);
    if (!segments.length) return host;
    const last = segments.at(-1)!;
    const compact = segments.length === 1 ? `${host}/${last}` : `${host}/…/${last}`;
    return compact.length > 56 ? `${compact.slice(0, 27)}…${compact.slice(-26)}` : compact;
  } catch {
    return '';
  }
}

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
      if (source?.kind === 'pdf-page') return [source];
      if (!source) return [];
      const link = {
        url: source.url,
        title: source.title,
        host: new URL(source.url).hostname.replace(/^www\./, ''),
      };
      const snippet = evidenceSnippet(source.snippet);
      return [snippet ? { ...link, snippet } : link];
    });
    return links.length ? [{ start: claim.start, end: claim.end, quote: claim.quote, links }] : [];
  });
}


/** Search-result order describes retrieval, not trust. Pages the answer
 * actually cites come first while stable ordering preserves the original
 * retrieval order inside the cited and uncited groups. */
export function prioritizeCitedSources<T extends { url: string }>(
  pages: readonly T[],
  custom: unknown,
) {
  const parts = (custom as { citationParts?: CitationPart[] } | undefined)?.citationParts;
  if (!Array.isArray(parts)) return [...pages];
  const evidence = new Map<string, { rank: number; snippet?: string }>();
  for (const part of parts) {
    for (const range of part.ranges ?? []) {
      for (const link of range.links ?? []) {
        if (link.kind === 'pdf-page' || typeof link.url !== 'string') continue;
        const key = webSourceKey(link.url);
        if (!key) continue;
        const existing = evidence.get(key);
        if (!existing) evidence.set(key, { rank: evidence.size, snippet: link.snippet });
        else if (!existing.snippet && link.snippet) existing.snippet = link.snippet;
      }
    }
  }
  const uncited = Number.MAX_SAFE_INTEGER;
  return pages
    .map((page) => ({ page, match: evidence.get(webSourceKey(page.url)) }))
    .sort((a, b) => (a.match?.rank ?? uncited) - (b.match?.rank ?? uncited))
    .map(({ page, match }): T & { cited?: true; snippet?: string } =>
      match ? { ...page, cited: true, ...(match.snippet ? { snippet: match.snippet } : {}) } : page,
    );
}

type SourceLink = CitationPart['ranges'][number]['links'][number];

const citationPunctuation = new Set([
  '.',
  '!',
  '?',
  '…',
  ',',
  ';',
  ':',
  '。',
  '！',
  '？',
  '，',
  '；',
  '：',
]);
const citationClosingMarks = new Set(['"', "'", '’', '”', ')', ']', '}', '）', '】', '」', '』']);
const citationMarkerRun =
  /^(?:\[\d{1,3}(?:\s*[,，\-–~]\s*\d{1,3}){0,3}\]|【\d{1,3}(?:\s*[,，\-–~]\s*\d{1,3}){0,3}】)+/;

/* Evidence reads most cleanly after the punctuation that closes its clause:
   otherwise a compact inline mark leaves a comma, period or closing quote
   floating after the control. Stay exact for ambiguous abbreviations and
   decimals, but cross punctuation when it plainly ends the claim's clause.
   Legacy numeric markers are stripped later, so they must not pin the safe
   boundary before the punctuation. */
function citationInsertionOffset(text: string, end: number) {
  let offset = end;
  let eastern = false;
  while (citationPunctuation.has(text[offset] ?? '')) {
    eastern ||= !['.', '!', '?', ',', ';', ':'].includes(text[offset]);
    offset += 1;
  }
  if (offset === end) return end;
  while (citationClosingMarks.has(text[offset] ?? '')) offset += 1;
  const insertion = offset;
  const marker = citationMarkerRun.exec(text.slice(offset));
  if (marker) offset += marker[0].length;
  const boundary = text[offset] === undefined || /\s/.test(text[offset]);
  return eastern || boundary ? insertion : end;
}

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
    const insertionOffset = citationInsertionOffset(text, range.end);
    const child = node.children.find((item) => {
      const from = item.position?.start.offset;
      const to = item.position?.end.offset;
      return (
        from !== undefined && to !== undefined && insertionOffset > from && insertionOffset <= to
      );
    });
    if (!child) continue;
    // Never split a link, code span or formatted node. Text can be split only
    // when its raw Markdown offsets match the displayed characters.
    if (
      child.position?.end.offset !== insertionOffset &&
      (child.type !== 'text' ||
        text.slice(child.position?.start.offset, child.position?.end.offset) !== child.value)
    )
      continue;
    const links = insertions.get(insertionOffset) ?? new Map();
    for (const link of range.links) links.set(link.kind === 'pdf-page' ? link.id : link.url, link);
    insertions.set(insertionOffset, links);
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
      // One trigger per claim boundary. PDF pages keep their own viewer controls.
      const web = [...links.values()].filter((link) => link.kind !== 'pdf-page');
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
        if (source !== web[0]) continue;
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
              ...(web.length > 1
                ? {
                    citationUrls: web.map((link) => link.url),
                    citationTitles: web.map((link) => link.title || link.host),
                    citationSnippets: web.map((link) => link.snippet ?? ''),
                  }
                : {}),
              ...(source.snippet ? { citationSnippet: source.snippet } : {}),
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

function phrasingText(children: readonly PhrasingContent[]): string {
  return children
    .map((node) => {
      if (node.type === 'text' || node.type === 'inlineCode') return node.value;
      if ('children' in node) return phrasingText(node.children as PhrasingContent[]);
      return '';
    })
    .join('');
}

/* A single bibliography line: every link must resolve to a retrieved page and
   the remaining text must stay title-or-number sized (a prose sentence with a
   link is not a citation line). Accepts both the old `Title — URL` shape and
   Markdown link lists (`1. [Title](url)`), which is how models often answer
   "cite your sources". */
function redundantSourceLine(children: readonly PhrasingContent[], sourceUrls: ReadonlySet<string>) {
  let links = 0;
  let text = '';
  for (const node of children) {
    if (node.type === 'break') continue;
    if (node.type === 'link') {
      const key = webSourceKey(node.url);
      if (!key || !sourceUrls.has(key)) return false;
      const label = phrasingText(node.children).trim();
      if (!label || label.length > 160) return false;
      links += 1;
      continue;
    }
    if (node.type === 'text') {
      text += node.value;
      continue;
    }
    if (node.type === 'inlineCode') {
      text += node.value;
      continue;
    }
    return false;
  }
  if (!links) return false;
  const stripped = text
    .replace(/^\s*(?:\d{1,2}[.)、]|\[?\d{1,2}\]|[•*-])\s*/, '')
    .trim();
  if (/[.!?。！？]\s*$/.test(stripped)) return false;
  return stripped.length <= 160;
}

function meaningfulLines(children: readonly PhrasingContent[]): PhrasingContent[][] {
  const lines: PhrasingContent[][] = [[]];
  for (const child of children) {
    if (child.type === 'break') lines.push([]);
    else lines.at(-1)!.push(child);
  }
  return lines.filter((line) => line.some((node) => phrasingText([node]).trim()));
}

const SOURCE_LABEL_RE =
  /^(?:sources?|references?|citations?|bibliography|works\s+cited|引用来源|参考来源|来源|参考文献|参考资料|引用)\s*[:：]?$/i;

function sourceListLabelText(text: string): boolean {
  return SOURCE_LABEL_RE.test(text.replace(/[*_`]/g, '').trim());
}

function redundantSourceParagraph(
  node: Paragraph,
  sourceUrls: ReadonlySet<string>,
  minimumLines = 2,
) {
  let lines = meaningfulLines(node.children as PhrasingContent[]);
  if (lines.length && sourceListLabelText(phrasingText(lines[0]!))) {
    lines = lines.slice(1);
    minimumLines = Math.min(minimumLines, 1);
  }
  return (
    lines.length >= minimumLines &&
    lines.every((line) => redundantSourceLine(line, sourceUrls))
  );
}

function redundantSourceBlock(
  node: RootContent,
  sourceUrls: ReadonlySet<string>,
  labelled = false,
) {
  if (node.type === 'paragraph') return redundantSourceParagraph(node, sourceUrls, labelled ? 1 : 2);
  if (node.type !== 'list' || node.children.length < 1) return false;
  // A one-item list is only a bibliography when a source label precedes it.
  if (node.children.length < 2 && !labelled) return false;
  return node.children.every((item) => {
    const paragraph = item.children.length === 1 ? item.children[0] : undefined;
    return (
      paragraph?.type === 'paragraph' &&
      redundantSourceParagraph(paragraph, sourceUrls, 1)
    );
  });
}

function sourceListLabel(node: RootContent | undefined) {
  if (!node || (node.type !== 'paragraph' && node.type !== 'heading')) return false;
  return sourceListLabelText(phrasingText(node.children as PhrasingContent[]));
}

/* Some models answer citation instructions by appending a hand-written
   bibliography even after `cite_sources` has already attached the same pages
   to the transcript. Keep the verified inline/source browser and remove only
   a trailing list whose every link is already one of those retrieved pages;
   a single unlabelled link, prose bibliography or unknown URL stays
   untouched. Covers `Title — URL` lines, Markdown link lists, numbered
   `[1]` entries, and a trailing `Citations:` / `Sources:` / `参考来源：`
   heading. */
export const remarkRedundantSourceList: Plugin<[ReadonlySet<string>], Root> =
  (inputUrls) => (tree) => {
    if (!inputUrls.size) return;
    const sourceUrls = new Set(
      [...inputUrls].flatMap((url) => {
        const key = webSourceKey(url);
        return key ? [key] : [];
      }),
    );
    if (!sourceUrls.size) return;
    const last = tree.children.at(-1);
    if (!last) return;
    const label = sourceListLabel(tree.children.at(-2));
    if (!redundantSourceBlock(last, sourceUrls, label)) return;
    tree.children.splice(tree.children.length - 1 - (label ? 1 : 0), 1 + (label ? 1 : 0));
  };

/** Render only server-confirmed claims at their exact safe inline boundary.
 * Unknown or unsafe placements leave the separate Sources list unchanged. */
export const remarkVerifiedCitations: Plugin<[CitationPart['ranges'], string], Root> =
  (ranges, className) => (tree, file) => {
    const text = String(file.value);
    const visit = (node: Root | RootContent) => {
      if (node.type === 'link' || node.type === 'linkReference') return;
      if (ranges.length && node.type === 'paragraph') insertCitations(node, text, ranges, className);
      if (node.type === 'text') node.value = stripCitationMarkers(node.value);
      if ('children' in node) for (const child of node.children) visit(child as RootContent);
    };
    visit(tree);
    tree.children = tree.children.filter(
      (node) =>
        node.type !== 'paragraph' ||
        node.children.some((child) => child.type !== 'text' || child.value.trim()),
    );
  };

/**
 * Remove `[1]` / `[2,3]` / `【1】` web-search citation markers from assistant
 * prose. The prompt forbids them, but models add them anyway and the reader
 * sees raw bracket noise; the sources themselves stay in the search tool row.
 *
 * Run on prose nodes after insertion so Markdown offsets stay exact. The
 * tree visitor skips links, code and math. Keep raw math protected as well
 * when typesetting is disabled.
 */
function stripCitationMarkers(value: string): string {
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
  // Remove the envelope first, including nested [1], [2] and empty slots.
  // A real page title or URL is reader content and must survive.
  text = text.replace(
    /[ \t]?\[referenced[ \t]+pages?[ \t]*[:：](?:[ \t,，;；\d–~-]|\[[\d ,，–~-]+\]|【[\d ,，–~-]+】)*\](?!\s*[(：:])/gi,
    '',
  );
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
