/**
 * Native image attachments for vision-capable models.
 *
 * The chat client attaches images by fileId: the user message carries an
 * `[Attached file: …]` pointer and the durable `files` row owns the bytes.
 * A vision-capable model should look at the image itself — not be forced
 * through the `read_attachment` tool (which on installs without the local
 * `mmx` CLI simply fails, so "读图" broke for every screenshot).
 *
 * Before the request goes upstream we inline each attached image of the
 * conversation window as an `image_url` content part. The bytes come from
 * the user's own upload (`files.storagePath`, ownership checked) and the
 * resulting data URL is bounded by the same 2,000,000-char cap the wire
 * schema enforces for client-supplied image parts. Oversized or missing
 * files leave the pointer untouched so the text-only fallback still works.
 *
 * Only multimodal providers get native images. Text-only providers keep the
 * existing `read_attachment` path unchanged.
 */
import { readFile } from 'node:fs/promises';
import { and, eq } from 'drizzle-orm';
import { getDb } from '../../../db/index.js';
import { files } from '../../../db/schema/index.js';
import type { ProviderMessage } from '../../../lib/providerMessageSchema.js';
import { isMultimodalProvider } from '../../../lib/multimodal.js';
import { isUuid } from '../../../lib/validate.js';
import type { Provider } from './types.js';

/** Must stay in sync with ProviderContentPartSchema.image_url.url max(). */
export const MAX_IMAGE_DATA_URL_CHARS = 2_000_000;
/** How many attached images of the visible window may be inlined per turn. */
export const MAX_NATIVE_IMAGES = 4;

type MessageContent = ProviderMessage['content'];
type ContentPart = Exclude<MessageContent, string>[number];

interface ImageAttachment {
  fileId: string;
  name: string;
  mime: string;
}

/** Match the client pointer's retry hint; the native call uses a neutral note. */
const POINTER_HINT = '. Call read_attachment with this fileId to read its contents.]';
const NATIVE_HINT = '. The image is attached directly; inspect the image content.]';

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
};

function imageAttachments(message: ProviderMessage): ImageAttachment[] {
  const raw = (message as { attachments?: unknown }).attachments;
  if (!Array.isArray(raw)) return [];
  const out: ImageAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    const fileId = typeof entry.fileId === 'string' ? entry.fileId : '';
    if (!isUuid(fileId)) continue;
    const mime = typeof entry.mime === 'string' ? entry.mime : '';
    const kind = typeof entry.kind === 'string' ? entry.kind : '';
    if (kind !== 'image' && !mime.startsWith('image/')) continue;
    const name = typeof entry.name === 'string' ? entry.name : '';
    out.push({ fileId, name, mime });
  }
  return out;
}

function dataUrlFor(image: { mime?: string; name?: string }, bytes: Buffer): string {
  const mime = image.mime?.startsWith('image/') ? image.mime : undefined;
  const fallback = IMAGE_MIME[(image.name ?? '').split('.').pop()?.toLowerCase() ?? ''];
  const type = mime || fallback;
  if (!type) return '';
  const url = `data:${type};base64,${bytes.toString('base64')}`;
  return url.length <= MAX_IMAGE_DATA_URL_CHARS ? url : '';
}

type ImageLoader = (userId: string, attachment: ImageAttachment) => Promise<string | null>;

/** Production loader: read the owned upload off disk and encode a data URL. */
export const loadOwnedImageDataUrl: ImageLoader = async (userId, attachment) => {
  const [file] = await getDb()
    .select({
      mimeType: files.mimeType,
      storagePath: files.storagePath,
      name: files.name,
    })
    .from(files)
    .where(and(eq(files.id, attachment.fileId), eq(files.userId, userId)))
    .limit(1);
  if (!file || !file.mimeType.startsWith('image/')) return null;
  try {
    const bytes = await readFile(file.storagePath);
    return dataUrlFor({ mime: file.mimeType, name: file.name }, bytes);
  } catch {
    return null;
  }
};

/** Replace the read_attachment hint with a neutral inline note for `fileId`. */
function rewritePointer(content: MessageContent, fileId: string): MessageContent {
  const needle = ` — fileId: ${fileId}${POINTER_HINT}`;
  const replacement = ` — fileId: ${fileId}${NATIVE_HINT}`;
  const replace = (text: string) => (text.includes(needle) ? text.split(needle).join(replacement) : text);
  if (typeof content === 'string') return replace(content);
  return content.map((part) =>
    part.type === 'text' && typeof part.text === 'string' ? { ...part, text: replace(part.text) } : part,
  );
}

function appendImages(content: MessageContent, urls: string[]): MessageContent {
  const parts: ContentPart[] = Array.isArray(content)
    ? [...content]
    : content
      ? [{ type: 'text', text: content }]
      : [];
  const existing = new Set(
    parts.flatMap((part) =>
      part.type === 'image_url' && typeof part.image_url?.url === 'string'
        ? [part.image_url.url]
        : [],
    ),
  );
  for (const url of urls) {
    if (existing.has(url)) continue;
    existing.add(url);
    parts.push({ type: 'image_url', image_url: { url } });
  }
  return parts;
}

/**
 * Inline attached images as native `image_url` parts for a multimodal model.
 * Returns the input unchanged when the provider is text-only, no user is
 * known, or nothing could be resolved.
 */
export async function addNativeImages(
  messages: ProviderMessage[],
  provider: Provider,
  userId: string | undefined,
  load: ImageLoader = loadOwnedImageDataUrl,
): Promise<ProviderMessage[]> {
  if (!userId || !isMultimodalProvider(provider)) return messages;

  /* Walk user turns newest-first so the current message's images win the
     per-turn budget; older turns only fill what is left. */
  const pending = new Map<number, { message: ProviderMessage; attachments: ImageAttachment[] }>();
  let budget = MAX_NATIVE_IMAGES;
  for (let index = messages.length - 1; index >= 0 && budget > 0; index -= 1) {
    const message = messages[index];
    if (!message || message.role !== 'user') continue;
    const attachments = imageAttachments(message);
    if (!attachments.length) continue;
    const selected = attachments.slice(0, budget);
    budget -= selected.length;
    pending.set(index, { message, attachments: selected });
  }
  if (!pending.size) return messages;

  const updated = messages.slice();
  let changed = false;
  for (const [index, { message, attachments }] of pending) {
    const resolved = await Promise.all(
      attachments.map(async (attachment) => {
        try {
          return await load(userId, attachment);
        } catch {
          return null;
        }
      }),
    );
    const usable = attachments.flatMap((attachment, i) => {
      const url = resolved[i];
      return url ? [{ attachment, url }] : [];
    });
    if (!usable.length) continue;
    let content = message.content;
    for (const { attachment } of usable) content = rewritePointer(content, attachment.fileId);
    content = appendImages(
      content,
      usable.map(({ url }) => url),
    );
    updated[index] = { ...message, content };
    changed = true;
  }
  return changed ? updated : messages;
}

export { dataUrlFor };
