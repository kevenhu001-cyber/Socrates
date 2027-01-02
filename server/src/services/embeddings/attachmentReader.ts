/**
 * attachmentReader — server-side reader for user-uploaded chat attachments.
 *
 * Attachment contract ():
 *   - The client uploads every attached file to POST /api/files, which
 *     persists a `files` row (storage path, mime, size, owner).
 *   - The message's attachments[] jsonb stores {kind, name, mime, size,
 *     fileId} — a durable reference, never a pre-parsed text dump.
 *   - The user message carries a `[Attached file: "name" (mime, size) —
 *     fileId: <uuid>]` pointer per attachment so the model knows the file
 *     exists. New uploads include a bounded excerpt when available; the
 *     model can call `read_attachment` to fetch additional content.
 *
 * Extraction strategy by stored mime/kind:
 *   - text/* and textual application types → encoding-detected read
 *     (UTF-8 ± BOM, UTF-16, GB18030/GBK, Big5), paged
 *   - application/pdf, Office/EPUB/RTF/ODF → services/fileParsers dispatch
 *     (structured markdown, page/slide/sheet markers, scanned-PDF and
 *     encrypted-file detection)
 *   - image/* → MiniMax vision describe (describeImageFile) — this is how
 *     a text-only model "sees" an attached image without pre-baking a
 *     description into the prompt
 *   - audio/video/other binary → metadata only (readable:false note)
 *
 * Paging: callers pass offset/limit; the full extraction is LRU-cached so
 * walking a 25 MB workbook in slices does not re-parse it per hop.
 */

import path from 'node:path';
import { eq, and, inArray } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { files } from '../../db/schema/index.js';
import {
  extractText as extractDocumentText,
  SUPPORTED_MIMES,
  type ExtractResult,
} from '../fileParsers/index.js';
import { TOOL_NAMES } from '../tools/toolNames.js';
import { cleanExtractedText, readTextFile } from '../fileParsers/text.js';
import { displayFileName } from '../../lib/fileName.js';
import { describeImageFile } from './vision.js';
import { applyOcrOutcome, ocrPdfPages } from './pdfOcr.js';
import { buildRagIndex, chunkText, searchRagIndex, tokenize, type RagChunk } from './rag.js';

/* ─── Tool definition (sent to upstream on every chat turn) ─── */

export const READ_ATTACHMENT_TOOL = {
  type: 'function',
  function: {
    name: TOOL_NAMES.readAttachment,
    description:
      '## What this tool does\n' +
      'Reads a file the user attached to the conversation. A user message may contain ' +
      '`[Attached file: "name" (mime, size) — fileId: <uuid>]` pointers; call this tool with ' +
      "that fileId to fetch the file's extracted text page by page, a visual description " +
      'for image attachments, or metadata for media/binary files.\n\n' +
      '## When to call\n' +
      "- The user asks about an attached file's contents: summarize, analyze, quote, extract data, answer questions, review code.\n" +
      '- Use a supplied attachment extract first. Read missing content when needed; never infer it from a filename.\n' +
      '- For long documents, page through with `offset` until `hasMore` is false.\n' +
      '- To locate content inside a long document, pass a short `question` first — the tool returns the most relevant passages with their char offsets, then read around a hit with `offset`.\n\n' +
      '## When NOT to call\n' +
      '- The user message or an earlier call already supplied sufficient file content — reuse it.\n' +
      '- The user mentions a file by name but no `[Attached file: …]` pointer with a fileId exists — there is nothing to read.\n\n' +
      '## Paging\n' +
      'Each call returns at most `limit` characters starting at `offset`. The result header reports ' +
      'totalChars and hasMore; continue with offset = offset + returned characters until hasMore is false. ' +
      'Default limit is 8000, maximum 30000.\n\n' +
      '## Images\n' +
      'For image attachments the tool returns a vision-model description instead of text. Pass a short ' +
      '`question` to focus the description (e.g. "what text appears in the screenshot?"). ' +
      'PDF pages without a text layer (scanned or image-only pages) are transcribed with OCR when a ' +
      'vision-capable provider is configured; OCR text may contain errors.\n\n' +
      '## Search\n' +
      'For text-extractable files (documents, code, data) `question` runs a relevance search over the ' +
      'full extraction or stays within an explicit PDF page. Search returns the best-matching passages, each labelled with its char offset in ' +
      'the document. Read the surrounding context of a hit by calling again with `offset` (no `question`).',
    parameters: {
      type: 'object',
      properties: {
        fileId: {
          type: 'string',
          description:
            'The fileId uuid exactly as it appears in the [Attached file: …] pointer of the user message.',
        },
        offset: {
          type: 'number',
          default: 0,
          minimum: 0,
          description:
            "Character offset into the extracted text. Use the previous response's offset + returned character count to page forward.",
        },
        limit: {
          type: 'number',
          default: 8000,
          minimum: 1,
          maximum: 30000,
          description: 'Maximum characters to return in this page.',
        },
        question: {
          type: 'string',
          maxLength: 500,
          description:
            'Two uses: focuses the vision description for image attachments; for text-extractable ' +
            'files it runs a relevance search over the full extraction and returns matching passages ' +
            'with char offsets to read around.',
        },
      },
      required: ['fileId'],
      additionalProperties: false,
    },
  },
};

/* ─── Shared file-type sets ───
 * Used here for the read dispatch and re-used by routes/content/files.ts for the
 * upload allow-list so the two never disagree about what "a text file" is. */

export const TEXT_FILE_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.tsv',
  '.log',
  '.json',
  '.jsonl',
  '.ndjson',
  '.xml',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.cfg',
  '.conf',
  '.env',
  '.tex',
  '.bib',
  '.py',
  '.pyw',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.java',
  '.c',
  '.h',
  '.cpp',
  '.cc',
  '.cxx',
  '.hpp',
  '.hh',
  '.cs',
  '.go',
  '.rs',
  '.rb',
  '.php',
  '.swift',
  '.kt',
  '.kts',
  '.m',
  '.mm',
  '.scala',
  '.sh',
  '.bash',
  '.zsh',
  '.fish',
  '.pl',
  '.pm',
  '.lua',
  '.r',
  '.jl',
  '.sql',
  '.css',
  '.scss',
  '.less',
  '.vue',
  '.svelte',
  '.dart',
  '.ex',
  '.exs',
  '.erl',
  '.hrl',
  '.clj',
  '.cljs',
  '.hs',
  '.ml',
  '.fs',
  '.vb',
  '.ps1',
  '.bat',
  '.cmd',
  '.ipynb',
  '.diff',
  '.patch',
  '.gitignore',
  '.dockerignore',
  '.proto',
]);
export const DOCUMENT_FILE_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.xlsx',
  '.pptx',
  '.epub',
  '.rtf',
  '.odt',
  '.ods',
  '.odp',
]);
export const LEGACY_OFFICE_EXTENSIONS = new Set(['.doc', '.xls', '.ppt']);
export const MEDIA_FILE_EXTENSIONS = new Set([
  '.mp4',
  '.webm',
  '.mov',
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
  '.flac',
  '.aac',
]);
export const IMAGE_FILE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.avif',
  '.heic',
  '.ico',
]);

/* application/* types that are really plain text inside. Office XML
   containers are NOT here — they are zip files handled by the parsers. */
export const TEXTUAL_APPLICATION_MIMES = new Set([
  'application/json',
  'application/xml',
  'application/javascript',
  'application/x-javascript',
  'application/typescript',
  'application/x-typescript',
  'application/yaml',
  'application/x-yaml',
  'application/x-sh',
  'application/sql',
  'application/graphql',
  'application/x-httpd-php',
  'application/toml',
  'application/ld+json',
  'application/x-ndjson',
  'application/jsonl',
]);

const PARSER_MIMES = new Set(SUPPORTED_MIMES);

export const READ_PAGE_DEFAULT = 8_000;
export const READ_PAGE_MAX = 30_000;
const EXTRACT_CACHE_MAX = 16;
/* Skip caching extractions above ~8 M chars; a huge plain-text file is
   re-read from disk per page instead of pinning RAM. */
const EXTRACT_CACHE_TEXT_CAP = 8_000_000;

export class AttachmentReadError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = 'AttachmentReadError';
    this.code = code;
    this.retryable = retryable;
  }
}

type FileRow = typeof files.$inferSelect;

export interface AttachmentSearchHit {
  /** Char range of the matching chunk inside the extracted text. */
  start: number;
  end: number;
  score: number;
  excerpt: string;
}

export interface AttachmentSearch {
  query: string;
  /** Matching passages found before the char budget clipped the list. */
  hitCount: number;
  hits: AttachmentSearchHit[];
}

export interface AttachmentPage {
  fileId: string;
  name: string;
  kind: string;
  mimeType: string;
  size: number;
  readable: boolean;
  /** A physical page scope, not a search across other pages. */
  pdfPage?: number;
  /** Server-only revision for native body text actually returned from this physical page. */
  verifiedPdfRevision?: string;
  pdfReadFailure?: PdfReadFailure;
  totalChars: number;
  offset: number;
  returnedChars: number;
  hasMore: boolean;
  truncated: boolean;
  meta: Record<string, unknown>;
  text: string;
  note?: string;
  /** Present when the call carried a `question` over a text-extractable file. */
  search?: AttachmentSearch;
}

interface Extracted {
  pdfPages?: Array<{ page: number; start: number; end: number; ocr?: true; partial?: true }>;
  pdfMissingPages?: number[];
  readable: boolean;
  text: string;
  meta: Record<string, unknown>;
  truncated: boolean;
  note?: string;
  xlsxSheets?: ExtractResult['xlsxSheets'];
}

function extOf(name: string): string {
  return path.extname(String(name || '')).toLowerCase();
}

function normalizeText(raw: unknown): string {
  return String(raw || '').replace(/\r\n/g, '\n');
}

export function formatBytes(n: number): string {
  const size = Number(n) || 0;
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  if (size >= 1024) return `${Math.round(size / 1024)} KB`;
  return `${size} B`;
}

/** True when the file can be read as UTF-8 text without a parser. */
export function isTextReadable(mime: string, name: string, kind?: string | null): boolean {
  const m = String(mime || '').toLowerCase();
  if (m.startsWith('text/')) {
    /* HTML/XHTML are rejected at upload; RTF goes through the parser
       (its markup is not useful raw text). */
    return m !== 'text/html' && m !== 'text/xhtml' && m !== 'text/rtf' && m !== 'image/svg+xml';
  }
  if (TEXTUAL_APPLICATION_MIMES.has(m)) return true;
  if (kind === 'text') return true;
  if ((m === 'application/octet-stream' || !m) && TEXT_FILE_EXTENSIONS.has(extOf(name)))
    return true;
  return false;
}

const EXTRACT_CACHE = new Map<string, Extracted>();

/* ── Question-driven search over an extracted document ──
   Chunks are indexed lazily and cached on the Extracted object itself so the
   index can never go stale against a different text, and it GCs with the
   LRU entry. Literal and BM25 search are both local and deterministic. */
const SEARCH_CHUNK_MAX_CHARS = 1400;
const SEARCH_HIT_MAX = 8;
/* Inside one document, query terms often appear in many chunks, which pins
   document frequency high and drives every IDF toward zero — a 0.5 floor
   would return nothing even when half the file mentions the topic. Score
   zero only happens when no term matches at all, so ranking does the
   filtering and the threshold stays at zero. */
const SEARCH_MIN_SCORE = 0;

const SEARCH_INDEXES = new WeakMap<Extracted, ReturnType<typeof buildRagIndex<RagChunk>>>();
const MULTILINGUAL_SEARCH_INDEXES = new WeakMap<Extracted, ReturnType<typeof buildRagIndex<RagChunk>>>();

// Search unspaced Chinese text with overlapping pairs, independent of
// word boundaries in the source (e.g. "通频带宽" vs "带宽"). Keep the
// original string for excerpts and offsets; English identifiers keep BM25
// word tokens. The same splitter is used to index and query the attachment.
const HAN_RUN = /[\p{Script=Han}]+/gu;
function attachmentTokens(text: string): string[] {
  const pairs: string[] = [];
  const words = text.replace(HAN_RUN, (run) => {
    const chars = [...run];
    for (let i = 1; i < chars.length; i++) pairs.push(chars[i - 1] + chars[i]);
    return ' ';
  });
  return [...tokenize(words), ...pairs];
}

function searchIndexFor(extracted: Extracted, rankWholeQuestion: boolean) {
  const cache = rankWholeQuestion ? MULTILINGUAL_SEARCH_INDEXES : SEARCH_INDEXES;
  let index = cache.get(extracted);
  if (!index) {
    index = buildRagIndex(
      chunkText(extracted.text, { maxChars: SEARCH_CHUNK_MAX_CHARS }),
      (c) => c.text,
      rankWholeQuestion ? { tokenize: attachmentTokens } : {},
    );
    cache.set(extracted, index);
  }
  return index;
}

/**
 * Rank passages of an extracted document against a question. Returns hits
 * labelled with their char offsets in the extracted text so the model can
 * page into the surrounding context with a plain `offset` read.
 */
export function searchExtractedText(
  extracted: Extracted,
  query: string,
  charBudget: number,
  options: { rankWholeQuestion?: boolean } = {},
): AttachmentSearch {
  const index = searchIndexFor(
    extracted,
    Boolean(options.rankWholeQuestion) && /\p{Script=Han}/u.test(query),
  );
  // BM25 treats an entire unspaced sentence as one token. For CJK
  // phrases prefer literal passages, keeping the original source offsets.
  // Overlapping chunk windows may contain the very same occurrence.
  let ranked: Array<{ record: RagChunk; score: number; match?: number }> = [];
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(query)) {
    let next = 0;
    for (const { chunk } of index.documents) {
      const at = chunk.text.indexOf(query, Math.max(0, next - chunk.start));
      if (at < 0) continue;
      ranked.push({ record: chunk, score: 1, match: chunk.start + at });
      next = chunk.end - query.length + 1;
      if (ranked.length === SEARCH_HIT_MAX) break;
    }
  }
  if (!ranked.length) {
    ranked = searchRagIndex(index, query, { limit: SEARCH_HIT_MAX, minScore: SEARCH_MIN_SCORE });
  }
  const hits: AttachmentSearchHit[] = [];
  let used = 0;
  for (const hit of ranked) {
    const remaining = charBudget - used;
    if (remaining <= 0) break;
    const { end } = hit.record;
    let { start } = hit.record;
    // A tight budget should clip the context, not the requested phrase.
    if (hit.match !== undefined && end - start > remaining) {
      const context = Math.max(0, Math.floor((remaining - query.length) / 2));
      start = Math.max(start, Math.min(end - remaining, hit.match - context));
    }
    const excerpt = extracted.text.slice(start, Math.min(end, start + remaining));
    hits.push({ start, end, score: hit.score, excerpt });
    used += excerpt.length;
  }
  return { query, hitCount: ranked.length, hits };
}

// Construct spans from parser-owned page bodies, not from markers that
// PDF content can imitate. If cleanup produced a different representation,
// still provide the excerpt, but do not claim page authority.
export function pdfPageBodyRanges(
  pages: string[],
  missing: number[],
  text: string,
  ocrPages?: ReadonlyMap<number, string>,
  firstPage = 1,
) {
  const spans: NonNullable<Extracted['pdfPages']> = [];
  const unavailable = new Set(missing);
  let cursor = 0;
  for (const [index, body] of pages.entries()) {
    const page = index + firstPage;
    const header = `[Page ${page}]\n`;
    const chunk = cleanExtractedText(header + (body || '(no extractable text on this page)'));
    if (!text.startsWith(chunk, cursor)) return [];
    if (body)
      spans.push({
        page,
        start: cursor + header.length,
        end: cursor + chunk.length,
        ...(ocrPages?.has(page) && { ocr: true }),
        ...(unavailable.has(page) && { partial: true }),
      });
    cursor += chunk.length;
    if (index < pages.length - 1) {
      if (!text.startsWith('\n\n', cursor)) return [];
      cursor += 2;
    }
  }
  return cursor === text.length ? spans : [];
}

// PDF page numbers in Chinese questions are often written as ordinals, not
// Arabic digits. Accept conventional numerals (up to thousands) rather than
// guessing page numbers from arbitrary words or quantities.
const chinesePageDigits = '零一二三四五六七八九';
function parsePageNumber(value: string) {
  const normalized = value.replace(/两/g, '二').replace(/〇/g, '零');
  if (/^\d+$/.test(normalized)) return Number(normalized);
  const digit = (c?: string) => c ? chinesePageDigits.indexOf(c) : 0;
  if (/^[零一二三四五六七八九]+$/.test(normalized)) {
    return Number(Array.from(normalized, (c) => digit(c)).join(''));
  }
  const match = normalized.match(
    /^(?:([一二三四五六七八九])千)?(?:零?([一二三四五六七八九])百)?(?:零?([一二三四五六七八九])?(十))?(?:零?([一二三四五六七八九]))?$/,
  );
  if (!match) return NaN;
  const page = digit(match[1]) * 1000 + digit(match[2]) * 100 +
    (match[4] ? (match[3] ? digit(match[3]) : 1) * 10 : 0) + digit(match[5]);
  const places = String(page);
  const conventional = Array.from(places, (c, i) => c === '0' ? '零' :
    chinesePageDigits[Number(c)] + ['', '十', '百', '千'][places.length - i - 1])
    .join('').replace(/零+/g, '零').replace(/零$/, '');
  // A shortened number such as 一百二 can mean 120; do not assume 102.
  return normalized === conventional || normalized === conventional.replace(/^一十/, '十')
    ? page : NaN;
}

/** Only ask for a physical page when there is one unambiguous numeric target. */
export function requestedPdfPage(question: string) {
  question = question.replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10));
  // Reject shared-prefix ranges/lists in both numeral systems, including a
  // missing first 页 (第二至第三页). Ordinary quantities are not page lists.
  const range = /\bp(?:age)?\.?\s*\d+\b\s*(?:[-–—~、]|and\b|to\b|和|与|到|至)\s*第?\s*\d+/i;
  const list = /\bp(?:age)?\.?\s*\d+\s*[,，]\s*\d+\s*(?:$|[,，;；?!]|and\b)/i;
  const cnNumber = '[0-9零〇一二两三四五六七八九十百千万亿]+';
  const cnRange = new RegExp(
    `第\\s*${cnNumber}\\s*页\\s*(?:[-–—~～、]|和|与|到|至)\\s*第?\\s*${cnNumber}|第\\s*${cnNumber}\\s*(?:[-–—~～、]|和|与|到|至|[,，])\\s*第?\\s*${cnNumber}\\s*页`,
  );
  const cnList = new RegExp(`第\\s*${cnNumber}\\s*页\\s*[,，]\\s*第?\\s*${cnNumber}\\s*页`);
  if (range.test(question) || list.test(question) || cnRange.test(question) || cnList.test(question)) return;
  const pages = new Set<number>();
  for (const [, zh, en, ordinal] of question.matchAll(
    new RegExp(`第\\s*(${cnNumber})\\s*页|\\bp(?:age)?\\.?\\s*(\\d+)\\b|\\b(\\d+)(?:st|nd|rd|th)\\s+page\\b`, 'gi'),
  )) {
    const page = zh ? parsePageNumber(zh) : Number(en || ordinal);
    if (!Number.isSafeInteger(page) || page <= 0) return;
    pages.add(page);
  }
  if (pages.size === 1) return pages.values().next().value;
}

type PdfReadFailure = 'pdf_text_unavailable' | 'pdf_page_out_of_range' | 'pdf_page_not_parsed';

/** Distinguish physical absence, parser limits, and unavailable text.
 * Use only counts measured by the PDF parser, never document text. */
export function pdfReadLimitation(extracted: Extracted, page?: number):
  { code: PdfReadFailure; note: string } | undefined {
  const { pageCount, pagesParsed } = extracted.meta;
  if (page !== undefined && typeof pageCount === 'number' && Number.isSafeInteger(pageCount) &&
      pageCount > 0 && page > pageCount) {
    return {
      code: 'pdf_page_out_of_range',
      note: `PDF has ${pageCount} pages; page ${page} does not exist. Confirm the page number or ask for the correct PDF. Do not substitute another page.`,
    };
  }
  if (page !== undefined && typeof pagesParsed === 'number' && Number.isSafeInteger(pagesParsed) &&
      pagesParsed > 0 && page > pagesParsed && extracted.truncated &&
      typeof pageCount === 'number' && Number.isSafeInteger(pageCount) && page <= pageCount) {
    return {
      code: 'pdf_page_not_parsed',
      note: `PDF page ${page} exists but is beyond the first ${pagesParsed} parsed pages. Use read_attachment with question="page ${page}" to read it directly. Do not substitute another page.`,
    };
  }
  let reason: string | undefined;
  if (extracted.meta.scanned) {
    reason = extracted.meta.requestedPage === page && page !== undefined
      ? 'PDF page ' + page + ' has no extractable body text. Do not substitute another page.'
      : 'This PDF has no text layer; its contents are unavailable as text.';
  } else if (page !== undefined && extracted.pdfMissingPages?.includes(page) &&
      !extracted.pdfPages?.some((span) => span.page === page)) {
    reason = 'PDF page ' + page + ' has no extractable body text. Do not substitute another page.';
  } else if (page !== undefined && !extracted.pdfPages?.some((span) => span.page === page)) {
    reason = 'No verified text is available for PDF page ' + page + '. Do not substitute another page.';
  }
  if (reason) return {
    code: 'pdf_text_unavailable',
    note: reason + ' Ask for a searchable PDF or, with a vision-capable model, an image of the page.',
  };
}

/** Native captions and headers can be read, but say nothing about a raster body. */
export function pdfPartialPageNote(page: number) {
  return 'PDF page ' + page + ' contains partial embedded text only; image content has not been read. ' +
    'Do not infer missing content or substitute another page. OCR or a page image is needed for the raster content.';
}

async function extractFile(
  file: FileRow,
  question?: string,
  localOnly = false,
  targetPdfPage?: number,
): Promise<Extracted> {
  const mime = String(file.mimeType || '').toLowerCase();
  const displayName = displayFileName(file.name);
  try {
    /* PDF and Office/EPUB/RTF/ODF all go through the parser dispatcher:
       PDF gets [Page N] markers and scanned-PDF detection, spreadsheets
       markdown tables, DOCX markdown headings/lists/tables, PPTX slide
       titles/bullets/tables/notes. */
    if (PARSER_MIMES.has(mime)) {
      const result = await extractDocumentText(mime, file.storagePath, targetPdfPage);
      const meta = (result && result.meta) || {};
      let note: string | undefined;
      let ocrPages: ReadonlyMap<number, string> | undefined;
      /* Scanned/image-only PDF pages get an OCR pass through the user's
         own vision-capable provider — without it these documents were a
         dead end that could only ask the user to re-upload images. */
      const missingPages = result?.pagesMissingText ?? [];
      const ocrTargets = targetPdfPage === undefined
        ? missingPages
        : missingPages.filter((page) => page === targetPdfPage);
      if (
        !localOnly &&
        mime === 'application/pdf' &&
        result?.pages?.length &&
        ocrTargets.length &&
        file.userId
      ) {
        const ocr = await ocrPdfPages({
          pdfPath: file.storagePath,
          pages: ocrTargets,
          userId: file.userId,
        }).catch(() => null);
        if (ocr && ocr.pageTexts.size) {
          const { stillMissing } = applyOcrOutcome(result, ocr);
          ocrPages = ocr.pageTexts;
          /* the splice rebuilt text from raw page bodies — re-apply the
             same control-char cleanup the worker applies to parser output */
          result.text = cleanExtractedText(result.text);
          note = stillMissing.length
            ? `Pages ${String(meta.pagesWithoutText)} still lack readable body text (not transcribed in this read); ` +
              `other scanned pages were transcribed with OCR (${ocr.engine}), verify critical values.`
            : `Pages without readable body text were transcribed with OCR (${ocr.engine}). ` +
              'OCR output may contain errors; verify figures and critical values against the source.';
        }
      }
      if (!note) {
        if (meta.scanned) {
          note =
            (meta.requestedPage !== undefined
              ? 'The requested PDF page has no text layer. '
              : 'This PDF has no text layer — it looks scanned or image-only, so only page markers could be extracted. ') +
            'Its content cannot be read from this tool. Tell the user, and ask them to upload the pages as images ' +
            '(photos or screenshots, which are read with vision) or a text-based PDF.';
        } else if (meta.pagesWithoutText) {
          note = `Pages ${String(meta.pagesWithoutText)} lack readable body text; their full content is not available.`;
        }
      }
      const text = normalizeText(result?.text);
      return {
        ...(result.xlsxSheets && { xlsxSheets: result.xlsxSheets }),
        readable: true,
        text,
        ...(mime === 'application/pdf' && result?.pages?.length && {
          pdfPages: pdfPageBodyRanges(result.pages, result.pagesMissingText || [], text, ocrPages, result.pdfFirstPage),
          pdfMissingPages: result.pagesMissingText,
        }),
        meta,
        truncated: !!(result && result.truncated),
        note,
      };
    }
    if (mime.startsWith('image/')) {
      const described = await describeImageFile({ path: file.storagePath, prompt: question });
      return {
        readable: true,
        text: normalizeText(described && described.description),
        meta: {
          via: 'vision',
          model: described && described.model,
          latencyMs: described && described.latencyMs,
        },
        truncated: false,
      };
    }
    if (isTextReadable(mime, file.name, file.kind)) {
      /* Detect the encoding instead of assuming UTF-8: Chinese .txt/.csv
         files saved by Windows Notepad/Excel are often GBK/GB18030 (or
         Big5), and a BOM must not leak into the first header cell. */
      const decoded = await readTextFile(file.storagePath);
      const text = cleanExtractedText(decoded.text);
      return {
        readable: true,
        text,
        meta: { encoding: decoded.encoding, lines: text ? text.split('\n').length : 0 },
        truncated: false,
      };
    }
    return {
      readable: false,
      text: '',
      meta: {},
      truncated: false,
      note:
        `This file type (${mime || 'unknown'}) has no readable text representation. ` +
        `Only metadata is available: name "${displayName}", ${formatBytes(file.size)}. ` +
        'If the user needs its contents analyzed, ask them to convert it to a supported ' +
        'document format (PDF, DOCX, XLSX, PPTX, DOC, XLS, ODT, ODS, ODP, EPUB, RTF, plain text, or an image).',
    };
  } catch (err) {
    if (err instanceof AttachmentReadError) throw err;
    const code = (err as NodeJS.ErrnoException)?.code;
    const message = (err as Error)?.message || String(err);
    if (code === 'ENOENT') {
      throw new AttachmentReadError(
        'file_missing',
        'The uploaded file is missing from storage.',
        false,
      );
    }
    if (code === 'ENCRYPTED') {
      throw new AttachmentReadError(
        'encrypted',
        `"${displayName}" is password-protected or encrypted, so its contents cannot be read. ${message}`,
        false,
      );
    }
    if (code === 'EMPTY_DOCUMENT') {
      throw new AttachmentReadError(
        'empty_document',
        `"${displayName}" contains no readable content. ${message}`,
        false,
      );
    }
    if (mime.startsWith('image/')) {
      const status = (err as { status?: number })?.status;
      throw new AttachmentReadError(
        status === 413 ? 'image_too_large' : 'vision_failed',
        `Could not describe the image: ${message}`,
        status !== 413,
      );
    }
    if (code === 'UNSUPPORTED_MIME') {
      throw new AttachmentReadError(
        'unsupported_type',
        `"${displayName}" (${mime || 'unknown type'}) is not a supported document format.`,
        false,
      );
    }
    throw new AttachmentReadError(
      'parse_failed',
      `Could not extract text from "${displayName}" (the file may be corrupt): ${message}`,
      false,
    );
  }
}

function revisionKey(file: FileRow) {
  return `${file.id}:${file.sha256}`;
}

async function extractCached(
  file: FileRow,
  question?: string,
  localOnly = false,
  targetPdfPage?: number,
): Promise<Extracted> {
  // The library replaces bytes under the same file ID. Key both prewarm
  // and reads by revision so a slow previous parse cannot win a later save.
  const baseKey = revisionKey(file) + (question ? `|q:${question}` : '');
  // A broad extraction may have exhausted its OCR budget before reaching
  // this page. Keep targeted reads independent so they neither inherit that
  // miss nor replace the general extraction used for document-wide offsets.
  const key = targetPdfPage === undefined ? baseKey : `${baseKey}|page:${targetPdfPage}`;
  const general = targetPdfPage === undefined ? undefined : EXTRACT_CACHE.get(baseKey);
  const generalPage = general?.pdfPages?.find((span) => span.page === targetPdfPage && !span.partial);
  const hitKey = EXTRACT_CACHE.has(key) || !generalPage ? key : baseKey;
  const hit = EXTRACT_CACHE.get(hitKey);
  if (hit) {
    EXTRACT_CACHE.delete(hitKey);
    EXTRACT_CACHE.set(hitKey, hit);
    // A targeted continuation has page-local offsets, whether the page
    // was parsed on demand or came from the whole-document cache. Do not
    // expose unrelated scan warnings or the whole-document parse cap.
    if (hitKey === baseKey && generalPage && targetPdfPage !== undefined) {
      const start = generalPage.start - ('[Page ' + targetPdfPage + ']\n').length;
      const text = hit.text.slice(start, generalPage.end);
      const { pageCount, title, ocrEngine } = hit.meta;
      return {
        readable: true,
        text,
        truncated: false,
        meta: { pageCount, ...(typeof title === 'string' && { title }), requestedPage: targetPdfPage,
          ...(generalPage.ocr && { ocrPages: String(targetPdfPage), ocrEngine, textLayer: 'ocr' }) },
        pdfPages: [{ ...generalPage, start: generalPage.start - start, end: text.length }],
        ...(generalPage.ocr && { note: 'This page was transcribed with OCR. Verify figures and critical values against the source.' }),
      };
    }
    return hit;
  }
  const extracted = await extractFile(file, question, localOnly, targetPdfPage);
  // A partial local read must not prevent OCR on a later explicit tool call.
  if (localOnly && (extracted.meta.scanned || extracted.meta.pagesWithoutText)) return extracted;
  if (targetPdfPage !== undefined && extracted.pdfMissingPages?.includes(targetPdfPage)) return extracted;
  if (extracted.text.length <= EXTRACT_CACHE_TEXT_CAP) {
    EXTRACT_CACHE.set(key, extracted);
    if (EXTRACT_CACHE.size > EXTRACT_CACHE_MAX) {
      const oldest = EXTRACT_CACHE.keys().next().value;
      if (oldest !== undefined) EXTRACT_CACHE.delete(oldest);
    }
  }
  return extracted;
}

async function ownedFile(fileId: string, userId: string) {
  const db = getDb();
  const [file] = await db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.userId, userId)))
    .limit(1);
  if (!file) {
    throw new AttachmentReadError(
      'file_not_found',
      'Attachment not found — the file may have been deleted or does not belong to this user.',
      false,
    );
  }
  return file;
}

/** Resolve attachment names against stored owner-scoped metadata, not the
 * client pointer's display label. No document extraction or OCR here. */
export async function ownedAttachmentNames(fileIds: readonly string[], userId: string) {
  const rows = await getDb()
    .select({ id: files.id, name: files.name, mimeType: files.mimeType })
    .from(files)
    .where(and(eq(files.userId, userId), inArray(files.id, [...fileIds])));
  return rows.map((file) => ({ ...file, name: displayFileName(file.name) }));
}

// Sending immediately after upload may race the background parse. Join the
// same local work without starting any vision/OCR provider call.
const preparing = new Map<string, Promise<Extracted>>();
function localText(file: FileRow): Promise<Extracted> {
  const key = revisionKey(file);
  const pending = preparing.get(key);
  if (pending) return pending;
  const job = extractCached(file, undefined, true).finally(() => preparing.delete(key));
  preparing.set(key, job);
  return job;
}

export async function readAttachedTextForUser(fileId: string, userId: string, signal: AbortSignal, targetPdfPage?: number) {
  const file = await ownedFile(fileId, userId);
  const mime = file.mimeType.toLowerCase();
  if (
    signal.aborted ||
    mime.startsWith('image/') ||
    !(PARSER_MIMES.has(mime) || isTextReadable(mime, file.name, file.kind))
  )
    return null;
  const extracted = mime === 'application/pdf' && targetPdfPage !== undefined
    ? await extractCached(file, undefined, true, targetPdfPage)
    : await localText(file);
  if (signal.aborted || (!extracted.text.trim() && !extracted.meta.pageCount)) return null;
  return { id: file.id, sha256: file.sha256, name: displayFileName(file.name), mimeType: mime, extracted };
}

/**
 * Parse a just-uploaded document in the background so the model's first
 * read_attachment call does not pay the extraction cost. The router only
 * awaits the insert, so the upload response stays as fast as before; a
 * parse failure is intentionally silent (read_attachment reports it with
 * the same error the user would have seen later).
 */
export function prewarmAttachmentExtract(file: FileRow): void {
  const mime = String(file.mimeType || '').toLowerCase();
  if (!PARSER_MIMES.has(mime)) return;
  setTimeout(() => {
    void localText(file).catch(() => {
      /* reported by the tool call */
    });
  }, 120);
}

/**
 * Read one page of a user-owned uploaded file. Ownership is enforced here
 * (fileId + userId) — a model- or client-supplied id can never reach
 * another user's file.
 */
export async function readAttachmentForUser(input: {
  fileId: string;
  userId: string;
  offset?: number;
  limit?: number;
  question?: string;
  targetPdfPage?: number;
}): Promise<AttachmentPage> {
  const { fileId, userId } = input;
  const offset = Math.max(0, Math.floor(Number(input.offset) || 0));
  const limit = Math.min(
    READ_PAGE_MAX,
    Math.max(1, Math.floor(Number(input.limit) || READ_PAGE_DEFAULT)),
  );
  const question =
    typeof input.question === 'string' && input.question.trim()
      ? input.question.trim().slice(0, 500)
      : undefined;

  const file = await ownedFile(fileId, userId);

  /* Only image questions shape the vision prompt. Explicit PDF page targets
     narrow OCR; other text-file questions search the existing extraction. */
  const isImage = String(file.mimeType || '')
    .toLowerCase()
    .startsWith('image/');
  const pdfPage = file.mimeType.toLowerCase() === 'application/pdf'
    ? input.targetPdfPage ?? requestedPdfPage(question ?? '')
    : undefined;
  const extracted = await extractCached(file, isImage ? question : undefined, false, pdfPage);
  const base = {
    fileId: file.id,
    name: displayFileName(file.name),
    kind: file.kind || 'file',
    mimeType: file.mimeType,
    size: file.size,
    truncated: extracted.truncated,
    meta: extracted.meta,
  };
  if (file.mimeType.toLowerCase() === 'application/pdf') {
    const unavailable = pdfReadLimitation(extracted, pdfPage);
    if (unavailable) {
      return {
        ...base,
        readable: false,
        pdfReadFailure: unavailable.code,
        totalChars: 0,
        offset: 0,
        returnedChars: 0,
        hasMore: false,
        text: '',
        note: unavailable.note,
      };
    }
    const span = extracted.pdfPages?.find(({ page }) => page === pdfPage);
    if (span) {
      const headerStart = span.start - ('[Page ' + span.page + ']\n').length;
      const start = Math.min(Math.max(offset, headerStart), span.end);
      const end = Math.min(start + limit, span.end);
      return {
        ...base,
        readable: true,
        pdfPage: span.page,
        ...(!span.ocr && !span.partial && file.sha256 &&
          extracted.text.slice(Math.max(start, span.start), end).trim() && end > span.start
          ? { verifiedPdfRevision: file.sha256 } : {}),
        totalChars: extracted.text.length,
        offset: start,
        returnedChars: end - start,
        hasMore: end < span.end,
        text: extracted.text.slice(start, end),
        note: span.partial ? pdfPartialPageNote(span.page) : extracted.note,
      };
    }
  }
  const total = extracted.text.length;

  if (question && !isImage && extracted.readable) {
    if (total > EXTRACT_CACHE_TEXT_CAP) {
      return {
        ...base,
        readable: true,
        totalChars: total,
        offset: 0,
        returnedChars: 0,
        hasMore: false,
        text: '',
        note: extracted.note,
        search: { query: question, hitCount: 0, hits: [] },
      };
    }
    const search = searchExtractedText(extracted, question, limit);
    return {
      ...base,
      readable: true,
      totalChars: total,
      offset: 0,
      returnedChars: search.hits.reduce((sum, h) => sum + h.excerpt.length, 0),
      hasMore: false,
      text: search.hits.map((h) => h.excerpt).join('\n\n'),
      note: extracted.note,
      search,
    };
  }

  const start = Math.min(offset, total);
  const slice = extracted.text.slice(start, start + limit);
  return {
    ...base,
    readable: extracted.readable,
    totalChars: total,
    offset: start,
    returnedChars: slice.length,
    hasMore: start + slice.length < total,
    text: extracted.readable ? slice : '',
    note: extracted.note,
  };
}

/** Render the model-facing tool output for one page. */
export function formatAttachmentReadOutput(page: AttachmentPage): string {
  const header = `[file: "${page.name}" — ${page.mimeType} — ${formatBytes(page.size)}]`;
  const noteLine = page.note ? `[note: ${page.note}]\n` : '';
  const metaEntries = Object.entries(page.meta || {}).filter(([, v]) => v != null && v !== '');
  const metaLine = metaEntries.length
    ? `[meta: ${metaEntries.map(([k, v]) => `${k}=${String(v)}`).join(', ')}]\n`
    : '';
  if (!page.readable) {
    const note = page.note || 'This file has no readable text representation.';
    return header + '\n' + (page.pdfReadFailure ? metaLine : '') + note;
  }
  if (page.search) {
    const query = page.search.query.replace(/\s+/g, ' ').slice(0, 120);
    if (!page.search.hitCount) {
      const why =
        page.totalChars > EXTRACT_CACHE_TEXT_CAP
          ? 'the file is too large for in-file search'
          : 'no passages matched';
      return (
        `${header}\n${metaLine}${noteLine}[search: ${why} for "${query}" — the document is still readable ` +
        `linearly; call read_attachment again without \`question\` to page with offset (totalChars=${page.totalChars})]`
      );
    }
    const count = page.search.hitCount;
    const blocks = page.search.hits.map(
      (hit, i) =>
        `[match ${i + 1}/${count} — chars ${hit.start}–${hit.end}, score ${hit.score.toFixed(2)}]\n${hit.excerpt}`,
    );
    return (
      `${header}\n${metaLine}${noteLine}[search: "${query}" — ${count} matching passage(s); ` +
      `read the surrounding context with offset=<match start>]\n${blocks.join('\n\n')}`
    );
  }
  /* On the first page, say how the extracted text is laid out so the
     model can cite pages/slides/sheets instead of guessing. */
  const structure = page.offset === 0 ? structureHint(page) : '';
  const end = page.offset + page.returnedChars;
  const omitted = typeof page.meta?.omitted === 'string' ? ` (omitted: ${page.meta.omitted})` : '';
  const pageQuery = page.pdfPage !== undefined ? ', keeping question="page ' + page.pdfPage + '"' : '';
  const endLabel =
    page.pdfPage === undefined ? 'file' : 'requested page ' + page.pdfPage;
  const range =
    `[extract: chars ${page.offset}–${end} of ${page.totalChars}` +
    (page.hasMore
      ? ` — more available; call read_attachment again with offset=${end}${pageQuery}`
      : ' — end of ' + endLabel) +
    (page.truncated ? `; note: the source extraction itself was capped${omitted}` : '') +
    ']';
  return `${header}\n${metaLine}${structure}${noteLine}${range}\n${page.text}`;
}

function structureHint(page: AttachmentPage): string {
  const mime = String(page.mimeType || '').toLowerCase();
  const kind = String(page.kind || '').toLowerCase();
  if (mime === 'application/pdf') {
    return page.pdfPage !== undefined
      ? '[layout: requested physical page; offsets are relative to this page, including its [Page N] marker]\n'
      : '[layout: each page starts with a "[Page N]" marker line]\n';
  }
  if (
    ['xlsx', 'xls', 'ods'].includes(kind) ||
    mime.includes('spreadsheet') ||
    mime === 'application/vnd.ms-excel'
  ) {
    return '[layout: one markdown table per sheet under "## Sheet: <name>" headings; the first row of each table is the sheet\'s first non-empty row]\n';
  }
  if (['pptx', 'odp'].includes(kind) || mime.includes('presentation')) {
    return '[layout: each slide starts with "## Slide N", its title as "### …", speaker notes as "Notes:"]\n';
  }
  if (
    kind === 'docx' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return '[layout: markdown — "#" headings, "-"/"1." lists, "|" tables, "[image]" where a picture was]\n';
  }
  return '';
}
