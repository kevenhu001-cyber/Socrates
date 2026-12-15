import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { requireAuth } from '../../middleware/auth.js';
import { ApiError, BadRequest } from '../../lib/errors.js';

/* Font proxy for the office editors' on-demand font catalog.
 *
 * `@docx-editor.dev/fonts/google` resolves document font families against a
 * commit-pinned jsDelivr catalog and verifies every download by sha256
 * client-side, so the bytes' integrity does not depend on this proxy. The
 * proxy exists because jsDelivr is unreliable from some client networks
 * (notably mainland China): the server fetches each face once, caches it on
 * disk, and browsers then share that copy with immutable caching.
 *
 * Safety contract: the upstream URL must be an https jsDelivr URL inside the
 * pinned google/fonts tree with a font extension — a closed namespace, so
 * this is not a general open proxy. Responses carry no user data.
 *
 * If the server itself cannot reach jsDelivr, an operator can pre-seed the
 * cache directory (`FONT_CACHE_DIR`, default ~/.socrates/font-cache) using
 * the fonts package CLI; filenames are sha256 hex of the upstream URL. */

const FONT_CACHE_DIR =
  process.env.FONT_CACHE_DIR ||
  (process.env.NODE_ENV === 'production'
    ? '/var/lib/socrates/font-cache'
    : path.join(os.homedir(), '.socrates', 'font-cache'));

const MAX_FONT_BYTES = 32 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 30_000;

const ALLOWED_HOST = 'cdn.jsdelivr.net';
const ALLOWED_PATH_PREFIX = '/gh/google/fonts@';
const ALLOWED_EXT = new Set(['.ttf', '.otf']);

function validateUpstream(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BadRequest('Invalid font URL');
  }
  if (url.protocol !== 'https:') throw new BadRequest('Invalid font URL');
  if (url.host !== ALLOWED_HOST) throw new BadRequest('Font host not allowed');
  if (!url.pathname.startsWith(ALLOWED_PATH_PREFIX)) throw new BadRequest('Font path not allowed');
  if (!ALLOWED_EXT.has(path.extname(url.pathname).toLowerCase()))
    throw new BadRequest('Not a font file');
  return url;
}

function cacheKeyFor(url: URL): string {
  return (
    crypto.createHash('sha256').update(url.toString()).digest('hex') +
    path.extname(url.pathname).toLowerCase()
  );
}

let dirReady: Promise<void> | null = null;
function ensureDir(): Promise<void> {
  if (!dirReady) {
    dirReady = (async () => {
      await fs.mkdir(FONT_CACHE_DIR, { recursive: true, mode: 0o700 });
    })();
  }
  return dirReady;
}

const inflight = new Map<string, Promise<void>>();

async function downloadIntoCache(url: URL, file: string): Promise<void> {
  const existing = inflight.get(file);
  if (existing) return existing;
  const job = (async () => {
    await ensureDir();
    const target = path.join(FONT_CACHE_DIR, file);
    try {
      await fs.stat(target);
      return; // another process seeded it meanwhile
    } catch {
      /* empty-catch: intentional — the font is not cached yet */
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const upstream = await fetch(url, { signal: controller.signal });
      if (!upstream.ok) throw new Error(`upstream ${upstream.status}`);
      const length = Number(upstream.headers.get('content-length') || 0);
      if (length > MAX_FONT_BYTES) throw new Error('font too large');
      const bytes = Buffer.from(await upstream.arrayBuffer());
      if (bytes.byteLength > MAX_FONT_BYTES) throw new Error('font too large');
      const tmp = target + '.tmp-' + crypto.randomBytes(6).toString('hex');
      await fs.writeFile(tmp, bytes, { mode: 0o600 });
      await fs.rename(tmp, target);
    } finally {
      clearTimeout(timeout);
    }
  })().finally(() => {
    inflight.delete(file);
  });
  inflight.set(file, job);
  return job;
}

const FONT_TYPES: Record<string, string> = {
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

const router = Router();
router.use(requireAuth);

/* GET /api/fonts/proxy?url=<pinned-jsdelivr-url> */
router.get('/proxy', async (req, res, next) => {
  try {
    const url = validateUpstream(String(req.query.url || ''));
    const file = cacheKeyFor(url);
    try {
      await downloadIntoCache(url, file);
    } catch {
      throw new ApiError(502, 'FONT_UPSTREAM_FAILED', 'Font download failed');
    }
    const target = path.join(FONT_CACHE_DIR, file);
    res.set({
      'Content-Type': FONT_TYPES[path.extname(file)] || 'application/octet-stream',
      /* Content-pinned upstream bytes: the client re-verifies sha256, so
         caching hard is safe even though the route is authenticated. */
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.sendFile(target);
  } catch (err) {
    next(err);
  }
});

export default router;
