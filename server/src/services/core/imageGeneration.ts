/* Shared image-generation pipeline: the chat tool, the creations endpoint
   and future surfaces all generate through here so provider resolution,
   model preference and file storage stay identical.

   Model resolution order: the operator's IMAGE_MODEL env pins the
   deployment-wide model when set; otherwise the user's own image-model
   preference from settings. Neither the chat model nor the text provider's
   default is a valid fallback — image generation needs an image model. */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { files, users } from '../../db/schema/index.js';
import { BadRequest } from '../../lib/errors.js';
import { ensureUploadDirectory, UPLOAD_DIR } from '../../lib/uploadStorage.js';
import { TOOL_NAMES } from '../tools/toolNames.js';

/* Routing lives in the description: generation creates a new image that
   does not exist yet, image_search finds real-world photos that already
   do. The markdown contract mirrors the image composer mode's system
   prompt, so both surfaces agree on how results reach the user. */
export const GENERATE_IMAGE_TOOL = {
  type: 'function',
  function: {
    name: TOOL_NAMES.imageGeneration,
    description:
      'Generate a brand-new image from a text description and display it inline. ' +
      'Use when the user asks to create, draw, generate or design an image, illustration, poster, or picture that does not exist yet. ' +
      'Do NOT use it for real-world photos or existing images — search those with image_search instead. ' +
      'The result is stored in the user\'s library; embed it in the reply exactly as the returned Markdown.',
    parameters: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description:
            'Detailed visual description of the image to generate: subject, style, composition, colors, mood. Write it in English unless the user asked otherwise.',
          minLength: 1,
          maxLength: 2000,
        },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  },
};

const imageSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const maxUserBytes = Number(process.env.FILES_USER_QUOTA_BYTES) || 250 * 1024 * 1024;

export interface ImageProvider {
  url: string;
  keyPlaintext: string;
}

export async function imageGenerationConfigured(userId: string | undefined): Promise<boolean> {
  if (!userId) return false;
  try {
    return Boolean(await resolveImageModel(userId));
  } catch {
    return false;
  }
}

export async function resolveImageModel(userId: string): Promise<string | null> {
  if (process.env.IMAGE_MODEL) return process.env.IMAGE_MODEL;
  const [row] = await getDb()
    .select({ preferences: users.preferences })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const preferences = (row?.preferences ?? {}) as { imageModel?: unknown };
  const model = typeof preferences.imageModel === 'string' ? preferences.imageModel.trim() : '';
  return model || null;
}

const IMAGE_SIZES = new Set(['1024x1024', '1536x1024', '1024x1536']);

export async function resolveImageSize(userId: string): Promise<string> {
  const [row] = await getDb()
    .select({ preferences: users.preferences })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const preferences = (row?.preferences ?? {}) as { imageSize?: unknown };
  return typeof preferences.imageSize === 'string' && IMAGE_SIZES.has(preferences.imageSize)
    ? preferences.imageSize
    : '1024x1024';
}

export function imageGenerationEndpoint(apiBase: string, suffix: string): string {
  return apiBase.replace(/\/(chat\/completions|responses)\/?$/, '').replace(/\/$/, '') + suffix;
}

export async function storeGeneratedImage(userId: string, prompt: string, encoded: string) {
  const bytes = Buffer.from(encoded, 'base64');
  if (
    bytes.length < 8 ||
    bytes.length > 25 * 1024 * 1024 ||
    !bytes.subarray(0, 8).equals(imageSignature)
  )
    throw new BadRequest('Invalid PNG image response');
  await ensureUploadDirectory();
  /* The filename is server-generated (randomUUID) and never derived from
     request input; `wx` refuses to follow a pre-planted symlink and 0600
     keeps the bytes readable only by this process. */
  const storagePath = path.join(UPLOAD_DIR, `${crypto.randomUUID()}.png`);
  // lgtm[js/http-to-file-access] -- Provider output is signature-checked, size-bounded, and written under the private upload root with a server-generated filename.
  await fs.writeFile(storagePath, bytes, { flag: 'wx', mode: 0o600 });
  try {
    const row = await getDb().transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${userId}))`);
      const [used] = await tx
        .select({ total: sql<number>`coalesce(sum(${files.size}), 0)` })
        .from(files)
        .where(eq(files.userId, userId));
      if (Number(used?.total || 0) + bytes.length > maxUserBytes)
        throw new BadRequest('Storage quota exceeded');
      const [created] = await tx
        .insert(files)
        .values({
          userId,
          name: `${prompt.slice(0, 60)}.png`,
          mimeType: 'image/png',
          size: bytes.length,
          kind: 'image',
          sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
          storagePath,
        })
        .returning();
      return created;
    });
    return { id: row.id, name: row.name, url: `/api/files/${row.id}/raw` };
  } catch (error) {
    await fs.unlink(storagePath).catch(() => {});
    throw error;
  }
}

/* One text-to-image call against an OpenAI-compatible /images/generations
   endpoint. Throws ImageProviderError with the upstream status/message so
   callers can tell a configuration problem from a transient failure. */
export class ImageProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function requestImageGeneration(
  provider: ImageProvider,
  model: string,
  prompt: string,
  callerSignal?: AbortSignal,
  size = '1024x1024',
): Promise<string> {
  const response = await fetch(imageGenerationEndpoint(provider.url, '/images/generations'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${provider.keyPlaintext}`,
      'Content-Type': 'application/json',
      'Accept-Encoding': 'identity',
    },
    body: JSON.stringify({ model, prompt, size, response_format: 'b64_json' }),
    signal: callerSignal
      ? AbortSignal.any([callerSignal, AbortSignal.timeout(120_000)])
      : AbortSignal.timeout(120_000),
  });
  const data = (await response.json()) as {
    data?: { b64_json?: string }[];
    error?: { message?: string };
  };
  if (!response.ok)
    throw new ImageProviderError(
      data.error?.message || `Image provider returned ${response.status}`,
      response.status,
    );
  const encoded = data.data?.[0]?.b64_json;
  if (!encoded) throw new ImageProviderError('Image provider must return b64_json.', 502);
  return encoded;
}

export async function generateImageToFile(
  userId: string,
  provider: ImageProvider,
  model: string,
  prompt: string,
  callerSignal?: AbortSignal,
) {
  const encoded = await requestImageGeneration(
    provider,
    model,
    prompt,
    callerSignal,
    await resolveImageSize(userId),
  );
  /* A stop landing in the narrow window after the upstream answer must not
     still write the file: the user cancelled the turn, so the bytes are
     dropped rather than surfacing in the library unattributed. */
  if (callerSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
  return storeGeneratedImage(userId, prompt, encoded);
}
