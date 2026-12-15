/**
 * sessionUploads — stage a conversation's attached files into the code
 * interpreter's session scratch so model-written Python can open them with
 * ordinary file I/O (the worker mounts this dir at /uploads).
 *
 * Source of truth for "which files belong to this conversation" has two
 * legs, because uploads can precede session creation:
 *   1. files.sessionId — set when the upload endpoint already knew the chat.
 *   2. messages.attachments[] fileId pointers — the durable reference the
 *      model itself sees; covers files attached before the session row
 *      existed and files attached from the Library.
 * Both legs are filtered by files.userId — the same ownership gate as
 * read_attachment, so the sandbox can never stage another user's file.
 *
 * Files are COPIED, never hard-linked: a link would share the inode with
 * the stored upload, so `open(name, 'w')` from Python would corrupt the
 * user's original. Copies isolate the sandbox; they die with the session
 * scratch (delete + TTL reaper own that lifecycle).
 *
 * A .manifest.json beside the staged copies records name → {fileId, size}
 * so each run copies only what's new and removes only copies it staged —
 * a file the model wrote into /uploads itself is never in the manifest
 * and is left alone.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { files, messages } from '../../db/schema/index.js';
import { isUuid } from '../../lib/validate.js';
import { UPLOADS_DIR_NAME } from './config.js';

const MANIFEST_NAME = '.manifest.json';
const NAME_MAX_CHARS = 120;

type UploadRow = Pick<
  typeof files.$inferSelect,
  'id' | 'name' | 'mimeType' | 'size' | 'storagePath'
>;

interface StagedEntry {
  fileId: string;
  size: number;
}

/** Basename, stripped of path separators and control characters, length-capped. */
export function safeUploadName(raw: unknown): string {
  const base = path
    .basename(String(raw || ''))
    .replace(/[\0-\x1f"*:<>?\\|]/g, '_')
    .trim();
  return (base || 'file').slice(0, NAME_MAX_CHARS);
}

async function sessionUploadFiles(userId: string, sessionId: string): Promise<UploadRow[]> {
  const db = getDb();
  const columns = {
    id: files.id,
    name: files.name,
    mimeType: files.mimeType,
    size: files.size,
    storagePath: files.storagePath,
  };
  const linked = await db
    .select(columns)
    .from(files)
    .where(and(eq(files.userId, userId), eq(files.sessionId, sessionId)))
    .orderBy(files.uploadedAt, files.id);

  const rows = await db
    .select({ attachments: messages.attachments })
    .from(messages)
    .where(eq(messages.sessionId, sessionId));
  const have = new Set(linked.map((row) => row.id));
  const refIds: string[] = [];
  for (const row of rows) {
    const list = Array.isArray(row.attachments) ? row.attachments : [];
    for (const item of list) {
      const id =
        item && typeof item === 'object' ? (item as Record<string, unknown>).fileId : undefined;
      if (typeof id === 'string' && isUuid(id) && !have.has(id) && !refIds.includes(id)) {
        refIds.push(id);
      }
    }
  }
  const referenced = refIds.length
    ? await db
        .select(columns)
        .from(files)
        .where(and(eq(files.userId, userId), inArray(files.id, refIds)))
        .orderBy(files.uploadedAt, files.id)
    : [];
  return [...linked, ...referenced];
}

/**
 * Sync the uploads directory under `scratchDir` with the session's current
 * attachment set. Best-effort: callers wrap this in try/catch — a staging
 * failure must never block an execution.
 */
export async function stageSessionUploads(
  userId: string,
  sessionId: string,
  scratchDir: string,
): Promise<void> {
  const dir = path.join(scratchDir, UPLOADS_DIR_NAME);
  await fs.mkdir(dir, { recursive: true });

  let manifest: Record<string, StagedEntry> = {};
  try {
    const parsed = JSON.parse(await fs.readFile(path.join(dir, MANIFEST_NAME), 'utf8'));
    if (parsed && typeof parsed === 'object') manifest = parsed as Record<string, StagedEntry>;
  } catch {
    /* empty-catch: intentional — no manifest yet; treat every staged name as fresh */
  }

  const wanted = await sessionUploadFiles(userId, sessionId);
  const desired = new Map<string, UploadRow>();
  const usedNames = new Set<string>();
  for (const row of wanted) {
    let name = safeUploadName(row.name);
    if (usedNames.has(name)) {
      const dot = name.lastIndexOf('.');
      const stem = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : '';
      let i = 2;
      while (usedNames.has(`${stem}-${i}${ext}`)) i += 1;
      name = `${stem}-${i}${ext}`;
    }
    usedNames.add(name);
    desired.set(name, row);
  }

  /* Remove staged copies whose attachment left the conversation or whose
     slot now belongs to a different fileId — but only entries we staged. */
  for (const [name, meta] of Object.entries(manifest)) {
    const wantedRow = desired.get(name);
    if (!wantedRow || wantedRow.id !== meta.fileId) {
      await fs.unlink(path.join(dir, name)).catch(() => {});
      delete manifest[name];
    }
  }

  for (const [name, row] of desired) {
    const prev = manifest[name];
    if (prev && prev.fileId === row.id && prev.size === row.size) continue;
    try {
      await fs.copyFile(row.storagePath, path.join(dir, name));
      manifest[name] = { fileId: row.id, size: row.size };
    } catch {
      /* empty-catch: intentional — the source vanished between listing and copy; skip this file */
    }
  }

  await fs.writeFile(path.join(dir, MANIFEST_NAME), JSON.stringify(manifest)).catch(() => {});
}
