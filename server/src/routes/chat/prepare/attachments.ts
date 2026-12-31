import type { PdfPageTurnSource } from '@socrates/contracts';
import { sealPdfPage } from '../../../lib/pdfCitation.js';
import { escapePromptControlText } from '../../../lib/chatPolicy.js';
import { appendTurnContext } from '../../../lib/chatPromptContext.js';
import type { ProviderMessage } from '../../../lib/providerMessageSchema.js';
import { withTimeBudget } from '../../../lib/timeBudget.js';
import { isUuid } from '../../../lib/validate.js';
import { estimateContextTokens } from '../../../services/core/usageTracker.js';
import {
  ownedAttachmentNames,
  pdfReadLimitation,
  pdfPartialPageNote,
  readAttachedTextForUser,
  requestedPdfPage,
  searchExtractedText,
} from '../../../services/embeddings/attachmentReader.js';
import { contentText, isRecord } from '../pipeline/requestBody.js';

const MAX_FILES = 4;
const MAX_TOKENS = 2400;
const MAX_SEARCH_CHARS = 500_000;
const POINTER_HINT = '. Call read_attachment with this fileId to read its contents.';
type Source = NonNullable<Awaited<ReturnType<typeof readAttachedTextForUser>>>;

function lastUserIndex(messages: readonly { role?: unknown }[]) {
  let index = messages.length - 1;
  while (index >= 0 && messages[index].role !== 'user') index--;
  return index;
}

/** Only the newest, explicit attachment. Android keeps fileId for replay
 * after a user edits/removes extracted text, but withholds its pointer.
 * A pasted pointer alone must not fetch a library file either. */
function attachedTextRequest(
  messages: readonly { role?: unknown; content?: unknown; rawText?: unknown; attachments?: unknown }[],
) {
  const last = messages[lastUserIndex(messages)];
  if (!last || !Array.isArray(last.attachments)) return null;
  const content = contentText(last.content);
  const question =
    typeof last.rawText === 'string' ? last.rawText : content.split('[Attached file:')[0];
  const pointers = content.startsWith(question) ? content.slice(question.length) : '';
  if (!pointers.includes('[Attached file:')) return null;
  const ids = new Set<string>();
  for (const item of last.attachments) {
    if (
      isRecord(item) &&
      !('text' in item) &&
      isUuid(item.fileId) &&
      pointers.includes(' — fileId: ' + item.fileId + POINTER_HINT + ']')
    ) {
      ids.add(item.fileId);
      if (ids.size === MAX_FILES) break;
    }
  }
  return ids.size ? { ids, question: question.trim().slice(0, 500) } : null;
}

type AttachmentRequest = NonNullable<ReturnType<typeof attachedTextRequest>>;
type PageSelection = { page: number; fileId?: string };

function mentionsFileName(question: string, name: string) {
  const text = question.normalize('NFC').toLowerCase();
  const filename = name.normalize('NFC').toLowerCase();
  // Do not match Alpha.pdf as the suffix of BetaAlpha.pdf or as part of
  // Alpha.pdf.bak. CJK text may surround a file name without whitespace.
  let position = text.indexOf(filename);
  while (position !== -1) {
    const before = text[position - 1] || '';
    const after = text.slice(position + filename.length);
    if (!/[a-z0-9_.-]/.test(before) && !/^(?:[a-z0-9_-]|\.[a-z0-9])/.test(after)) return true;
    position = text.indexOf(filename, position + filename.length);
  }
  return false;
}

/** A physical page is not a file selector. Resolve only a uniquely named
 * attachment; defer a multi-file request to the model's explicit fileId calls. */
async function selectAttachmentPage(request: AttachmentRequest, userId: string): Promise<PageSelection | undefined> {
  const page = requestedPdfPage(request.question);
  if (page === undefined) return;
  if (request.ids.size === 1) return { page, fileId: [...request.ids][0] };
  const candidates = await ownedAttachmentNames([...request.ids], userId);
  if (candidates.length !== request.ids.size) return { page };
  if (!candidates.some(({ mimeType }) => mimeType.toLowerCase() === 'application/pdf')) return;
  const named = candidates.filter(({ name }) => mentionsFileName(request.question, name));
  const plural = /\b(?:both|each|all|other attachment)\b|两份|两篇|两个文件|每份|各自|分别|另一个文件|另一份/i.test(request.question);
  return named.length === 1 && !plural ? { page, fileId: named[0].id } : { page };
}

/** Only inherit an explicit page for the chosen file, including a named
 * attachment among several. Never inherit another document's page number. */
export async function attachedPdfPage(messages: readonly Record<string, unknown>[], fileId: string, userId: string) {
  const request = attachedTextRequest(messages);
  if (!request?.ids.has(fileId)) return;
  const selected = await withTimeBudget(() => selectAttachmentPage(request, userId),
    { timeoutMs: 3000 }, () => undefined).catch(() => undefined);
  return selected?.fileId === fileId ? selected.page : undefined;
}

export async function resolveAttachedText(
  messages: ProviderMessage[],
  userId: string | undefined,
  signal?: AbortSignal,
) {
  if (!userId) return null;
  const request = attachedTextRequest(messages);
  if (!request) return null;
  const started = Date.now();
  const page = requestedPdfPage(request.question);
  const pageSelection = page === undefined ? undefined : await withTimeBudget<PageSelection | undefined>(
    () => selectAttachmentPage(request, userId),
    { timeoutMs: 3000, signal },
    () => ({ page }),
  ).catch(() => ({ page } as PageSelection));
  if (signal?.aborted) return null;
  if (pageSelection && !pageSelection.fileId) return { question: request.question, sources: [], pageSelection };
  const ids = pageSelection?.fileId ? [pageSelection.fileId] : [...request.ids];
  const sources = await Promise.all(
    ids.map((id) =>
      withTimeBudget(
        (s) => readAttachedTextForUser(id, userId, s, pageSelection?.page),
        { timeoutMs: Math.max(0, 3000 - (Date.now() - started)), signal },
        () => null,
      ).catch(() => null),
    ),
  );
  return { question: request.question, sources: sources.filter((s) => s != null), pageSelection };
}

// A common word in the question (e.g. "current") isn't a sheet selection.
// Only use an explicit worksheet marker to disambiguate repeated keys.
function mentionsWorksheet(question: string, name: string) {
  const i = question.indexOf(name);
  if (!name || i < 0) return false;
  const before = question.slice(0, i);
  const after = question.slice(i + name.length);
  return (
    (!/\w$/.test(before) && /^["”」]?\s*工作表/u.test(after)) ||
    (!/^\w/.test(after) && /(?:\b(?:work)?sheet\s+|工作表[：:\s]+)["“「]?$/iu.test(before))
  );
}

/** Respect a verbatim target, otherwise rank the whole question rather
 * than selecting the first page containing any one of its words. */
function passageStart(source: Source, question: string, tokens: number) {
  const { text } = source.extracted;
  const xlsxSheets = source.extracted.xlsxSheets ?? [];
  const named = xlsxSheets.filter((s) => mentionsWorksheet(question, s.name));
  const selected = named.length === 1 ? named[0] : undefined;
  const phrases = question.matchAll(/["“「]([^"”」]{2,100})["”」]/gu);
  const quoted = Array.from(phrases).find(([, key]) => key !== selected?.name)?.[1];
  const target = quoted || question;
  // Use only literal hits after the sheet title and first record. A fuzzy
  // search offset is a chunk boundary, not evidence of a matching row.
  const candidates = selected ? [selected] : xlsxSheets;
  const matches = candidates.filter(
    (s) => s.firstRowEnd > s.start && text.slice(s.firstRowEnd, s.end).includes(target),
  );
  const sheet = matches.length === 1 && named.length <= 1 ? matches[0] : undefined;
  const at = text.indexOf(target, sheet?.firstRowEnd);
  const hit =
    at >= 0
      ? at
      : (searchExtractedText(source.extracted, target, 1400, { rankWholeQuestion: !quoted })
        .hits[0]?.start ?? 0);
  const page = source.mimeType === 'application/pdf' ? text.lastIndexOf('[Page ', hit) : 0;
  const start = Math.max(0, page, hit - Math.min(160, Math.floor(tokens / 5)));
  return { start, sheet, hit };
}

/** A late CSV match has lost its column context. Preserve the exact first
 * record as evidence, not as an inferred schema. Text extraction has already
 * normalized BOM and CRLF; quoted fields can still contain newlines. */
function firstCsvRecord(source: Source, start: number) {
  if (!start) return;
  const { mimeType, name } = source;
  const generic = ['', 'text/plain', 'application/octet-stream', 'binary/octet-stream'];
  if (mimeType !== 'text/csv' && !(generic.includes(mimeType) && /\.csv$/i.test(name))) return;
  const { text } = source.extracted;

  // Sticky: never skip malformed cells. Require consistent row widths.
  const cell = /(?:"(?:[^"]|"")*"|[^",\n]*)(,|\n|$)/y;
  let columns = 0;
  let width = 0;
  let end = 0;
  while (true) {
    const match = cell.exec(text);
    if (!match) return;
    columns++;
    if (match[1] === ',') continue;
    if (!width) {
      end = cell.lastIndex - 1;
      if (!match[1] || columns < 2 || end > 512 || end >= start) return;
      width = columns;
    }
    if (columns !== width) return;
    if (!match[1]) return text.slice(0, end);
    columns = 0;
  }
}

/** Prefer the requested page, then a ranked passage, then the beginning.
 * Keep original extraction offsets so read_attachment can continue. */
function excerpt(source: Source, question: string, tokens: number) {
  const { text, meta } = source.extracted;
  const isPdf = source.mimeType === 'application/pdf';
  const requested = isPdf ? requestedPdfPage(question) : undefined;
  const unavailable = isPdf && pdfReadLimitation(source.extracted, requested);
  if (unavailable) {
    return {
      block:
        '[Attachment: ' + JSON.stringify(source.name) + ', fileId: ' + source.id + ', availability only]\n' +
        unavailable.note + ' Do not guess or cite missing text.',
      pages: [],
      keepPointer: unavailable.code !== 'pdf_page_out_of_range',
    };
  }
  let start = 0;
  let end = text.length;
  let label = '';
  let partialPageNote: string | undefined;
  if (requested !== undefined) {
    const page = source.extracted.pdfPages?.find(({ page }) => page === requested);
    if (!page) return;
    ({ start, end } = page);
    label = '[Page ' + page.page + ']';
    if (page.partial) partialPageNote = pdfPartialPageNote(page.page);
  } else if (question && text.length <= MAX_SEARCH_CHARS && estimateContextTokens(text) > tokens) {
    const passage = passageStart(source, question, tokens);
    start = passage.start;
    if (passage.sheet) {
      const sheet = passage.sheet;
      end = sheet.end;
      // Keep the matching row; drop a clipped preceding row.
      const row = text.indexOf('\n', start);
      if (start <= sheet.start) start = sheet.start;
      else if (text[start - 1] !== '\n' && row >= 0 && row < passage.hit) start = row + 1;
      const size = sheet.firstRowEnd - sheet.start;
      if (start > sheet.firstRowEnd && size > 0 && size <= 512) {
        label =
          '[XLSX sheet and first record, chars ' + sheet.start + '–' + sheet.firstRowEnd + ']\n' +
          text.slice(sheet.start, sheet.firstRowEnd);
      }
    }
    if (isPdf) {
      const next = text.indexOf('\n[Page ', start + 1);
      if (next >= 0) end = next;
      if (!text.startsWith('[Page ', start)) {
        const previous = text.lastIndexOf('[Page ', start);
        if (previous >= 0) label = /^\[Page \d+\]/.exec(text.slice(previous))?.[0] || '';
      }
    }
  }
  let chunk = text.slice(start, Math.min(end, start + tokens * 4));
  // A Chinese or mathematical passage can cost several times as many
  // tokens as the same character count of English text.
  while (estimateContextTokens(chunk) > tokens)
    chunk = chunk.slice(0, Math.floor(chunk.length * 0.85));
  chunk = chunk.replace(/[\uD800-\uDBFF]$/, '');
  if (!chunk.trim()) return;
  if (
    source.extracted.xlsxSheets && label &&
    estimateContextTokens(escapePromptControlText(label + '\n' + chunk)) > tokens
  ) {
    label = '';
  }
  const partial =
    start > 0 ||
    chunk.length < text.length ||
    source.extracted.truncated ||
    partialPageNote ||
    meta.pagesWithoutText ||
    meta.omittedPages ||
    meta.scanned;
  const scope = partial ? 'partial extract' : 'complete extract';
  const block = [
    `[Attachment: ${JSON.stringify(source.name)}, fileId: ${source.id}, ${scope}, ` +
      `${requested !== undefined && meta.requestedPage === requested ? 'page-local ' : ''}chars ${start}–${start + chunk.length} of ${text.length}]`,
    partialPageNote || source.extracted.note,
    label,
    chunk,
  ]
    .filter(Boolean)
    .join('\n');
  const pages = (source.extracted.pdfPages ?? []).filter(({ start: from, end: to, ocr, partial }) =>
    !ocr && !partial && Math.max(start, from) < Math.min(start + chunk.length, to) &&
    text.slice(Math.max(start, from), Math.min(start + chunk.length, to)).trim(),
  ).map(({ page }) => page);
  return { block, pages, keepPointer: Boolean(partialPageNote), firstRecord: firstCsvRecord(source, start) };
}

/** Budget the whole addition (including metadata) against available space.
 * Never change the request body, durable history or frozen system prompt. */
export function addAttachedText(
  messages: ProviderMessage[],
  context: Awaited<ReturnType<typeof resolveAttachedText>>,
  remaining: number,
  citations?: { owner: string; sources: PdfPageTurnSource[] },
): ProviderMessage[] {
  if (!context) return messages;
  if (context.pageSelection && !context.pageSelection.fileId) {
    if (remaining < 128) return messages;
    return appendTurnContext(messages, [], null,
      '[Attachment scope: more than one attachment; physical page ' + context.pageSelection.page +
      ' does not identify a file. Use the user\'s wording to choose the exact fileId(s) and call read_attachment for each requested page. ' +
      'If the intended file is unclear, clarify which one before answering. Do not assume that every attachment has the requested page.]');
  }
  if (!context.sources.length) return messages;
  const budget = Math.min(MAX_TOKENS, remaining) - 32;
  const perFile = Math.floor(budget / context.sources.length);
  if (perFile < 128) return messages;
  const index = lastUserIndex(messages);
  if (index < 0) return messages;
  const last = messages[index];
  let content = last.content;
  const blocks: string[] = [];
  for (const source of context.sources) {
    const bodyBudget =
      perFile -
      50 -
      (citations && source.extracted.pdfPages?.length ? 40 : 0) -
      estimateContextTokens(source.name) -
      estimateContextTokens(source.extracted.note);
    if (bodyBudget < 64) continue;
    const part = excerpt(source, context.question, bodyBudget);
    if (!part || estimateContextTokens(escapePromptControlText(part.block)) > perFile) continue;
    let { block } = part;
    if (part.firstRecord) {
      const record = part.firstRecord;
      const candidate = block + '\n[CSV first record, chars 0–' + record.length + ']\n' + record;
      if (estimateContextTokens(escapePromptControlText(candidate)) <= perFile) block = candidate;
    }
    if (citations && source.sha256) {
      for (const page of part.pages.slice(0, 8 - citations.sources.length)) {
        const id = `pdf-source-${citations.sources.length + 1}`;
        const label = `\n[Verified PDF page ${page}: ${id}]`;
        if (estimateContextTokens(escapePromptControlText(block + label)) > perFile) break;
        const reference = sealPdfPage(citations.owner, source.id, source.sha256, page);
        citations.sources.push({ id, kind: 'pdf-page', title: source.name, page, reference });
        block += label;
      }
    }
    blocks.push(block);
    if (part.keepPointer) continue;
    const suffix = ` — fileId: ${source.id}`;
    const clean = (text: string) => {
      const pointer = suffix + POINTER_HINT + ']';
      const at = text.lastIndexOf(pointer);
      return at < 0 ? text : text.slice(0, at) + suffix + ']' + text.slice(at + pointer.length);
    };
    content =
      typeof content === 'string'
        ? clean(content)
        : content.map((p) => (p.type === 'text' && p.text ? { ...p, text: clean(p.text) } : p));
  }
  if (!blocks.length) return messages;
  const updated = messages.slice();
  updated[index] = { ...last, content };
  return appendTurnContext(updated, [], blocks.join('\n\n'));
}
