import { escapePromptControlText } from '../../../lib/chatPolicy.js';
import { appendTurnContext } from '../../../lib/chatPromptContext.js';
import type { ProviderMessage } from '../../../lib/providerMessageSchema.js';
import { withTimeBudget } from '../../../lib/timeBudget.js';
import { isUuid } from '../../../lib/validate.js';
import { estimateContextTokens } from '../../../services/core/usageTracker.js';
import {
  readAttachedTextForUser,
  searchExtractedText,
} from '../../../services/embeddings/attachmentReader.js';

const MAX_FILES = 4;
const MAX_TOKENS = 2400;
const MAX_SEARCH_CHARS = 500_000;
const POINTER_HINT = '. Call read_attachment with this fileId to read its contents.';
type Source = NonNullable<Awaited<ReturnType<typeof readAttachedTextForUser>>>;

function lastUserIndex(messages: ProviderMessage[]) {
  let index = messages.length - 1;
  while (index >= 0 && messages[index].role !== 'user') index--;
  return index;
}

/** Only the newest, explicit attachment. Android keeps fileId for replay
 * after a user edits/removes extracted text, but withholds its pointer.
 * A pasted pointer alone must not fetch a library file either. */
export async function resolveAttachedText(
  messages: ProviderMessage[],
  userId: string | undefined,
  signal?: AbortSignal,
) {
  const last = messages[lastUserIndex(messages)];
  if (!userId || !last || !Array.isArray(last.attachments)) return null;
  const content =
    typeof last.content === 'string'
      ? last.content
      : last.content.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
  const question =
    typeof last.rawText === 'string' ? last.rawText : content.split('[Attached file:')[0];
  const pointers = content.startsWith(question) ? content.slice(question.length) : '';
  if (!pointers.includes('[Attached file:')) return null;
  const ids = new Set<string>();
  for (const item of last.attachments) {
    if (
      typeof item === 'object' &&
      item &&
      !('text' in item) &&
      isUuid(item.fileId) &&
      pointers.includes(' — fileId: ' + item.fileId + POINTER_HINT + ']')
    ) {
      ids.add(item.fileId);
      if (ids.size === MAX_FILES) break;
    }
  }
  if (!ids.size) return null;

  const sources = await Promise.all(
    [...ids].map((id) =>
      withTimeBudget(
        (s) => readAttachedTextForUser(id, userId, s),
        { timeoutMs: 3000, signal },
        () => null,
      ).catch(() => null),
    ),
  );
  return { question: question.trim().slice(0, 500), sources: sources.filter((s) => s != null) };
}

/** Chinese sentences have no space-delimited terms. Try a quoted phrase,
 * then the longest matching keyword; keep the same offsets as the source. */
function passageStart(source: Source, question: string, tokens: number) {
  const { text } = source.extracted;
  const quoted = /["“「]([^"”」]{2,100})["”」]/u.exec(question)?.[1];
  let at = text.indexOf(quoted || question);
  if (at < 0 && /\p{Script=Han}/u.test(question)) {
    const words = [...new Intl.Segmenter('zh', { granularity: 'word' }).segment(question)]
      .map(({ segment }) => segment)
      .filter((word) => word.length >= 2 && /\p{Script=Han}/u.test(word))
      .sort((a, b) => b.length - a.length);
    for (const word of words.slice(0, 12)) {
      at = text.indexOf(word);
      if (at >= 0) break;
    }
  }
  if (at >= 0) {
    const page = source.mimeType === 'application/pdf' ? text.lastIndexOf('[Page ', at) : 0;
    return Math.max(0, page, at - Math.min(160, Math.floor(tokens / 5)));
  }
  return searchExtractedText(source.extracted, quoted || question, 1400).hits[0]?.start ?? 0;
}

/** Prefer the requested page, then a ranked passage, then the beginning.
 * Keep original extraction offsets so read_attachment can continue. */
function excerpt(source: Source, question: string, tokens: number) {
  const { text, meta } = source.extracted;
  const isPdf = source.mimeType === 'application/pdf';
  const requested = isPdf && /(?:第\s*(\d+)\s*页|\bp(?:age)?\.?\s*(\d+)\b)/i.exec(question);
  let start = 0;
  let end = text.length;
  let label = '';
  if (requested) {
    const page = Number(requested[1] || requested[2]);
    start = text.indexOf('[Page ' + page + ']\n');
    if (start < 0) return '';
    const next = text.indexOf('\n[Page ', start + 1);
    if (next >= 0) end = next;
  } else if (question && text.length <= MAX_SEARCH_CHARS && estimateContextTokens(text) > tokens) {
    start = passageStart(source, question, tokens);
    if (isPdf && !text.startsWith('[Page ', start)) {
      const previous = text.lastIndexOf('[Page ', start);
      if (previous >= 0) label = /^\[Page \d+\]/.exec(text.slice(previous))?.[0] || '';
    }
  }
  let chunk = text.slice(start, Math.min(end, start + tokens * 4));
  // A Chinese or mathematical passage can cost several times as many
  // tokens as the same character count of English text.
  while (estimateContextTokens(chunk) > tokens)
    chunk = chunk.slice(0, Math.floor(chunk.length * 0.85));
  chunk = chunk.replace(/[\uD800-\uDBFF]$/, '');
  if (!chunk.trim()) return '';
  const partial =
    start > 0 ||
    chunk.length < text.length ||
    source.extracted.truncated ||
    meta.pagesWithoutText ||
    meta.omittedPages ||
    meta.scanned;
  const scope = partial ? 'partial extract' : 'complete extract';
  return [
    `[Attachment: ${JSON.stringify(source.name)}, fileId: ${source.id}, ${scope}, ` +
      `chars ${start}–${start + chunk.length} of ${text.length}]`,
    source.extracted.note,
    label,
    chunk,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Budget the whole addition (including metadata) against available space.
 * Never change the request body, durable history or frozen system prompt. */
export function addAttachedText(
  messages: ProviderMessage[],
  context: Awaited<ReturnType<typeof resolveAttachedText>>,
  remaining: number,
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
      estimateContextTokens(source.name) -
      estimateContextTokens(source.extracted.note);
    if (bodyBudget < 64) continue;
    const block = excerpt(source, context.question, bodyBudget);
    if (!block || estimateContextTokens(escapePromptControlText(block)) > perFile) continue;
    blocks.push(block);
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
