import net from 'node:net';
import { getDomain } from 'tldts';
import { ApiError, BadRequest } from '../lib/errors.js';
import { createPinnedAgent, resolveAndPin } from '../lib/publicHttp.js';
import { declaredIconUrls, safeSvgIcon } from './faviconMarkup.js';
import { createRemoteCache } from './intelligentUiRemote.js';

const MAX_BYTES = 256 * 1024;
const MAX_REDIRECTS = 2;
const TIMEOUT_MS = 4_000;
const DISCOVERY_TIMEOUT_MS = 5_000;
const ATTEMPT_TIMEOUT_MS = 1_700;
const HTML_BYTES = 128 * 1024;
const USER_AGENT = 'Socrates/1.0 (+https://topodrive.top; favicon)';
const ACCEPT =
  'image/avif,image/webp,image/png,image/svg+xml,image/x-icon,image/vnd.microsoft.icon,image/*;q=0.8';

export interface Favicon {
  bytes: Buffer;
  type: string;
}

export interface FaviconDeps {
  fetchImpl?: typeof fetch;
  resolve?: typeof resolveAndPin;
}

const rejected = () => new BadRequest('Only public http(s) site URLs are allowed');
const unavailable = () =>
  new ApiError(502, 'FAVICON_UNAVAILABLE', 'The site icon could not be loaded');
const notFound = () => new ApiError(404, 'FAVICON_NOT_FOUND', 'The site has no usable icon');

/**
 * Validate a URL that the proxy will contact. Hosts are resolved and pinned
 * later; this rejects everything that must never reach the resolver: other
 * schemes, embedded credentials, non-standard ports and literal IPs.
 */
function validateRemoteUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw rejected();
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw rejected();
  if (url.username || url.password) throw rejected();
  if (
    url.port &&
    !(
      (url.protocol === 'http:' && url.port === '80') ||
      (url.protocol === 'https:' && url.port === '443')
    )
  )
    throw rejected();
  // URL.hostname keeps IPv6 brackets; strip them before testing for a literal.
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (!hostname || net.isIP(hostname)) throw rejected();
  url.hash = '';
  return url;
}

/** The page URL may carry a path; the icon always comes from the site root. */
export function faviconTarget(value: unknown): URL {
  if (typeof value !== 'string' || value.length > 2048) throw rejected();
  const site = validateRemoteUrl(value);
  return new URL('/favicon.ico', site.origin);
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/** Trust the bytes, not the upstream label: many icon servers mislabel .ico. */
export function sniffImage(bytes: Buffer): string | null {
  if (
    bytes.length >= 6 &&
    bytes[0] === 0 &&
    bytes[1] === 0 &&
    bytes[2] === 1 &&
    bytes[3] === 0 &&
    bytes.readUInt16LE(4) > 0
  )
    return 'image/x-icon';
  if (
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'image/jpeg';
  if (bytes.length >= 6 && bytes.subarray(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  )
    return 'image/webp';
  if (
    bytes.length >= 12 &&
    bytes.subarray(4, 8).toString('ascii') === 'ftyp' &&
    /^avi[fs]$/.test(bytes.subarray(8, 12).toString('ascii'))
  )
    return 'image/avif';
  return null;
}

async function readCapped(
  body: ReadableStream<Uint8Array>,
  max = MAX_BYTES,
  prefix = false,
): Promise<Buffer> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.byteLength >= max && prefix) {
        chunks.push(value.subarray(0, max - size));
        await reader.cancel().catch(() => {});
        break;
      }
      size += value.byteLength;
      if (size > max) {
        await reader.cancel().catch(() => {});
        throw notFound();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

/**
 * Fetch one icon, re-validating and re-pinning every redirect hop. The
 * destination must be public at DNS level (checked by resolveAndPin) and the
 * connection is pinned to the validated address, so a rebinding DNS answer
 * cannot move the request to an internal host between check and connect.
 */
async function readRemote(
  target: URL,
  deps: FaviconDeps,
  signal: AbortSignal,
  kind: 'image' | 'html',
): Promise<{ bytes: Buffer; url: URL }> {
  const fetchImpl = deps.fetchImpl || fetch;
  const resolve = deps.resolve || resolveAndPin;
  let current = validateRemoteUrl(target.href);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let agent: ReturnType<typeof createPinnedAgent> | null = null;
    let response: Response | undefined;
    try {
      signal.throwIfAborted();
      const addresses = await resolve(current.hostname);
      signal.throwIfAborted();
      agent = createPinnedAgent(addresses);
      response = await fetchImpl(current.href, {
        redirect: 'manual',
        signal,
        headers: {
          accept: kind === 'html' ? 'text/html,application/xhtml+xml' : ACCEPT,
          'user-agent': USER_AGENT,
        },
        dispatcher: agent,
      } as RequestInit & { dispatcher: unknown });
      if (isRedirect(response.status)) {
        const location = response.headers.get('location');
        if (!location) throw unavailable();
        current = validateRemoteUrl(new URL(location, current).href);
        continue;
      }
      // Treat temporary overload/blocks as retryable rather than recording a permanent miss.
      if (response.status === 429 || response.status >= 500) throw unavailable();
      if (!response.ok || !response.body) throw notFound();
      if (
        kind === 'html' &&
        !/^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(
          response.headers.get('content-type') || '',
        )
      )
        throw notFound();
      if (kind === 'image' && Number(response.headers.get('content-length')) > MAX_BYTES)
        throw notFound();
      return {
        bytes: await readCapped(
          response.body,
          kind === 'html' ? HTML_BYTES : MAX_BYTES,
          kind === 'html',
        ),
        url: current,
      };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (/^Blocked:/i.test(String((error as Error)?.message || ''))) throw rejected();
      throw unavailable();
    } finally {
      await response?.body?.cancel().catch(() => {});
      await agent?.close().catch(() => {});
    }
  }
  throw unavailable();
}

export async function readFavicon(
  target: URL,
  deps: FaviconDeps = {},
  signal = AbortSignal.timeout(TIMEOUT_MS),
): Promise<Favicon> {
  const { bytes } = await readRemote(target, deps, signal, 'image');
  const type = sniffImage(bytes);
  if (type) return { bytes, type };
  const svg = safeSvgIcon(bytes);
  if (svg) return { bytes: svg, type: 'image/svg+xml' };
  throw notFound();
}

async function discoverSiteFavicon(target: URL, deps: FaviconDeps): Promise<Favicon> {
  const budget = AbortSignal.timeout(DISCOVERY_TIMEOUT_MS);
  const addresses = new Map<string, ReturnType<typeof resolveAndPin>>();
  const resolve = deps.resolve ?? resolveAndPin;
  const pinned = {
    ...deps,
    resolve(host: string) {
      let records = addresses.get(host);
      if (!records) {
        records = resolve(host);
        addresses.set(host, records);
      }
      return records;
    },
  };
  const attempt = () => AbortSignal.any([budget, AbortSignal.timeout(ATTEMPT_TIMEOUT_MS)]);
  let transient: unknown;
  async function lookup(url: URL): Promise<Favicon | null> {
    try {
      return await readFavicon(url, pinned, attempt());
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) transient = error;
      return null;
    }
  }

  const first = await lookup(target);
  if (first) return first;
  if (transient instanceof BadRequest) throw transient;
  const home = new URL('/', target);
  const seen = new Set([target.href]);
  let declared: string[] = [];
  try {
    const page = await readRemote(home, pinned, attempt(), 'html');
    declared = declaredIconUrls(page.bytes.toString('utf8'), page.url);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) transient = error;
  }
  let count = 0;
  for (const url of [
    ...declared,
    new URL('/favicon.svg', home).href,
    new URL('/favicon.png', home).href,
  ]) {
    if (budget.aborted || count === 3) break;
    let candidate: URL;
    try {
      candidate = validateRemoteUrl(url);
    } catch {
      // Ignore unsuitable declarations and continue to the next public candidate.
      continue;
    }
    if (seen.has(candidate.href)) continue;
    seen.add(candidate.href);
    count++;
    const found = await lookup(candidate);
    if (found) return found;
  }
  throw transient ?? (budget.aborted ? unavailable() : notFound());
}

/* Documentation and region subdomains often serve pages without publishing an
   icon on that exact host, while the registrable site carries the brand mark
   (dev.mysql.com is a real example). Use the registrable origin only as a
   fallback after the host's own conventional and declared candidates fail;
   private suffixes such as github.io remain site-scoped so one tenant never
   borrows the platform icon. */
function registrableFallbackTarget(target: URL): URL | null {
  const domain = getDomain(target.hostname, { allowPrivateDomains: true });
  if (!domain || domain === target.hostname) return null;
  return new URL('/favicon.ico', `${target.protocol}//${domain}`);
}

async function discoverFavicon(target: URL, deps: FaviconDeps): Promise<Favicon> {
  try {
    return await discoverSiteFavicon(target, deps);
  } catch (error) {
    const fallback = registrableFallbackTarget(target);
    const retryable =
      error instanceof ApiError && (error.status === 404 || error.status === 502);
    if (!fallback || !retryable) throw error;
    try {
      return await discoverSiteFavicon(fallback, deps);
    } catch {
      throw error;
    }
  }
}

const iconCache = createRemoteCache<Favicon>(
  24 * 3600_000,
  512,
  (value) => value.bytes.length,
  16 * 1024 * 1024,
);

const misses = new Map<string, number>();
const MISS_TTL_MS = 5 * 60_000;
export function getFavicon(value: unknown, deps: FaviconDeps = {}): Promise<Favicon> {
  const target = faviconTarget(value);
  const missUntil = misses.get(target.href);
  if (missUntil && missUntil > Date.now()) return Promise.reject(notFound());
  misses.delete(target.href);
  return iconCache(target.href, async () => {
    try {
      return await discoverFavicon(target, deps);
    } catch (error) {
      // Cache definitive misses briefly so reopening source panels does not probe repeatedly.
      if (error instanceof ApiError && error.status === 404) {
        if (misses.size >= 512) {
          const oldest = misses.keys().next().value;
          if (oldest) misses.delete(oldest);
        }
        misses.set(target.href, Date.now() + MISS_TTL_MS);
      }
      throw error;
    }
  });
}
