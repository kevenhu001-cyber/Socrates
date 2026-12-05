import { clip } from '../../chat/toolPresentation/toolPresentationModel';
import type { SourceItem } from './toolRunModel.types.ts';
import { reportSwallow as reportEmptyCatch } from '../../util/reportSwallow.ts';

const DETAIL_HEAD_LINES = 5;
const DETAIL_TAIL_LINES = 5;
/**
 * Line-aware head/tail truncation. Mirrors the tool-call detail truncation
 * (TOOL_CALL_MAX_LINES) without the WASM hop: the mechanism library path is
 * exercised in test/wasmParity.test.mjs against the ui implementation, and
 * this keeps the model importable in plain Node.
 */
export function truncateLines(
  text: string,
  head: number = DETAIL_HEAD_LINES,
  tail: number = DETAIL_TAIL_LINES,
): { lines: string[]; omittedLines: number } {
  if (!text) return { lines: [], omittedLines: 0 };
  const lines = text.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
  if (lines[lines.length - 1] === '') lines.pop();
  const headEnd = Math.min(lines.length, head);
  const tailLen = Math.min(lines.length - headEnd, tail);
  const omittedLines = lines.length - headEnd - tailLen;
  const kept = lines.slice(0, headEnd);
  if (tailLen > 0) kept.push(...lines.slice(lines.length - tailLen));
  return { lines: kept, omittedLines };
}

interface SourceCandidate {
  key: string;
  title: string;
  url: string;
  date: string;
  source: string;
  snippet: string;
}

function sourceCandidateOf(value: unknown): SourceCandidate | null {
  const item = value as {
    title?: unknown;
    url?: unknown;
    sourceUrl?: unknown;
    date?: unknown;
    source?: unknown;
    snippet?: unknown;
  } | null;
  if (!item) return null;
  // Image results carry both the delivery URL (often our own media proxy)
  // and the original page. Use the actual result site for links and branding.
  const sourcePage = typeof item.sourceUrl === 'string' ? item.sourceUrl.trim() : '';
  const url = /^https?:\/\//i.test(sourcePage) ? sourcePage : String(item.url || '').trim();
  const title = String(item.title || url || '').trim();
  if (!title) return null;
  return {
    key: url || title,
    title,
    url,
    date: typeof item.date === 'string' ? item.date.trim() : '',
    source: typeof item.source === 'string' ? item.source.trim() : '',
    snippet: typeof item.snippet === 'string' ? item.snippet.trim() : '',
  };
}

function sourceHost(url: string): string {
  try {
    if (/^https?:\/\//i.test(url)) return new URL(url).hostname.replace(/^www\./i, '');
  } catch (_) {
    reportEmptyCatch(_, 'empty catch: react/tool-run/toolRunDetails.ts');
    /* unparseable url keeps an empty host */
  }
  return '';
}

export function normalizeSources(
  results: ReadonlyArray<unknown> | null | undefined,
  limit = 8,
): SourceItem[] {
  const list = Array.isArray(results) ? results : [];
  const out: SourceItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < list.length && out.length < limit; i++) {
    const candidate = sourceCandidateOf(list[i]);
    if (!candidate || seen.has(candidate.key)) continue;
    seen.add(candidate.key);
    const host = sourceHost(candidate.url);
    out.push({
      title: clip(candidate.title, 280),
      url: host ? candidate.url : '',
      host,
      ...(candidate.date ? { date: clip(candidate.date, 30) } : {}),
      ...(candidate.source ? { source: clip(candidate.source, 32) } : {}),
      ...(candidate.snippet ? { snippet: clip(candidate.snippet, 480) } : {}),
    });
  }
  return out;
}

/** One source per actual origin, in returned order. Dedupe before limiting
 * the visible chips so many pages from one site cannot hide other sites. */
export function publicSourceSites(
  results: ReadonlyArray<unknown> | null | undefined,
): SourceItem[] {
  const sites = new Map<string, SourceItem>();
  for (const source of normalizeSources(results, Infinity)) {
    if (source.host && !sites.has(source.host)) sites.set(source.host, source);
  }
  return [...sites.values()];
}
