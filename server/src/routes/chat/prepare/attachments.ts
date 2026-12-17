import type { PdfPageTurnSource } from '@socrates/contracts';
import { sealPdfPage } from '../../../lib/pdfCitation.js';
import { escapePromptControlText } from '../../../lib/chatPolicy.js';
import { appendTurnContext } from '../../../lib/chatPromptContext.js';
import type { ProviderMessage } from '../../../lib/providerMessageSchema.js';
import { withTimeBudget } from '../../../lib/timeBudget.js';
import { isUuid } from '../../../lib/validate.js';
import { estimateContextTokens } from '../../../services/core/usageTracker.js';
import {
  pdfTextUnavailableNote,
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

/** Inherit the user's page only for a single explicit attachment in the latest turn. */
export function attachedPdfPage(messages: readonly Record<string, unknown>[], fileId: string) {
  const request = attachedTextRequest(messages);
  if (request?.ids.size === 1 && request.ids.has(fileId)) return requestedPdfPage(request.question);
}

export async function resolveAttachedText(
  messages: ProviderMessage[],
  userId: string | undefined,
  signal?: AbortSignal,
) {
  if (!userId) return null;
  const request = attachedTextRequest(messages);
  if (!request) return null;
  const sources = await Promise.all(
    [...request.ids].map((id) =>
      withTimeBudget(
        (s) => readAttachedTextForUser(id, userId, s),
        { timeoutMs: 3000, signal },
        () => null,
      ).catch(() => null),
    ),
  );
  return { question: request.question, sources: sources.filter((s) => s != null) };
}

/** Respect a verbatim target, otherwise rank the whole question rather
 * than selecting the first page containing any one of its words. */
function passageStart(source: Source, question: string, tokens: number) {
  const { text } = source.extracted;
  const quoted = /["“「]([^"”」]{2,100})["”」]/u.exec(question)?.[1];
  const target = quoted || question;
  const at = text.indexOf(target);
  const hit =
    at >= 0
      ? at
      : (searchExtractedText(source.extracted, target, 1400, { rankWholeQuestion: !quoted })
        .hits[0]?.start ?? 0);
  const page = source.mimeType === 'application/pdf' ? text.lastIndexOf('[Page ', hit) : 0;
  return Math.max(0, page, hit - Math.min(160, Math.floor(tokens / 5)));
}

/** Prefer the requested page, then a ranked passage, then the beginning.
 * Keep original extraction offsets so read_attachment can continue. */
function excerpt(source: Source, question: string, tokens: number) {
  const { text, meta } = source.extracted;
  const isPdf = source.mimeType === 'application/pdf';
  const requested = isPdf ? requestedPdfPage(question) : undefined;
  const unavailable = isPdf && pdfTextUnavailableNote(source.extracted, requested);
  if (unavailable) {
    return {
      block:
        '[Attachment: ' + JSON.stringify(source.name) + ', fileId: ' + source.id + ', availability only]\n' +
        unavailable +
        ' Do not guess or cite missing text. If OCR is unavailable, ask for a searchable PDF or an image of the relevant page with a vision-capable model.',
      pages: [],
      availabilityOnly: true,
    };
  }
  let start = 0;
  let end = text.length;
  let label = '';
  if (requested !== undefined) {
    const page = source.extracted.pdfPages?.find(({ page }) => page === requested);
    if (!page) return;
    ({ start, end } = page);
    label = '[Page ' + page.page + ']';
  } else if (question && text.length <= MAX_SEARCH_CHARS && estimateContextTokens(text) > tokens) {
    start = passageStart(source, question, tokens);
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
  const partial =
    start > 0 ||
    chunk.length < text.length ||
    source.extracted.truncated ||
    meta.pagesWithoutText ||
    meta.omittedPages ||
    meta.scanned;
  const scope = partial ? 'partial extract' : 'complete extract';
  const block = [
    `[Attachment: ${JSON.stringify(source.name)}, fileId: ${source.id}, ${scope}, ` +
      `chars ${start}–${start + chunk.length} of ${text.length}]`,
    source.extracted.note,
    label,
    chunk,
  ]
    .filter(Boolean)
    .join('\n');
  const pages = (source.extracted.pdfPages ?? []).filter(({ start: from, end: to, ocr }) =>
    !ocr && Math.max(start, from) < Math.min(start + chunk.length, to) &&
    text.slice(Math.max(start, from), Math.min(start + chunk.length, to)).trim(),
  ).map(({ page }) => page);
  return { block, pages };
}

/** Budget the whole addition (including metadata) against available space.
 * Never change the request body, durable history or frozen system prompt. */
export function addAttachedText(
  messages: ProviderMessage[],
  context: Awaited<ReturnType<typeof resolveAttachedText>>,
  remaining: number,
  citations?: { owner: string; sources: PdfPageTurnSource[] },
): ProviderMessage[] {
  if (!context?.sources.length) return messages;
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
    if (part.availabilityOnly) continue;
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
