/**
 * sse.js — helpers for SSE (text/event-stream) responses.
 *
 * Provides:
 *   - writeSseHeaders(res): set the SSE status line + headers + flush
 *   - SSE_PRIME: 32 KB comment-padding frame that overflows intermediary
 *     first-chunk buffers (see the comment on the constant)
 *   - openSseStream(res, opts): the single way a route opens an SSE
 *     response — headers, optional prime, connection accounting and the
 *     keepalive, in one call
 *   - writeSseEvent(res, event, data): single named-event frame
 *   - writeSseData(res, data): default-event data frame
 *   - writeSseComment(res, text): SSE comment line (`: text\n\n`).
 *     The browser's EventSource ignores these; they exist to keep the
 *     TCP socket warm and to defeat reverse-proxy idle timeouts.
 *   - startSseKeepalive(res, opts): periodic `:keepalive` pings with
 *     automatic teardown on response close.
 *   - trackSseConnection(app, delta): internal counter primitive behind
 *     `openSseStream`'s active-connection accounting.
 *
 * Why a single helper:
 *   - The chat SSE stream (reasoning models) can idle for 60-90 s
 *     between tokens. nginx (and EdgeOne / Cloudflare) commonly kill
 *     idle upstream connections after 60 s. A periodic comment frame
 *     keeps the socket warm and lets the proxy see forward progress.
 *   - Every streaming route used to repeat the same writeHead block,
 *     and three of them had already drifted apart (`no-transform` vs
 *     `no-store, must-revalidate`, with or without `Pragma`). One opener
 *     means a header fix lands everywhere at once.
 */

import type { Response, Application } from 'express';

/* Every SSE route in this server wants the same cadence: one comment
   immediately, then one every 10 s. That is comfortably below nginx's
   60 s upstream-idle default and short enough that a wedged proxy shows
   up within one interval rather than one minute. */
const DEFAULT_KEEPALIVE_MS = 10_000;
const COMMENT_PREFIX = ':';
const activeKeepalives = new WeakSet<Response>();
const accountedStreams = new WeakSet<Response>();

/**
 * Options for {@link startSseKeepalive}. The declared fields are the
 * ones actually read by the implementation; the index signature keeps
 * the door open for forward-compatible extra options without forcing
 * every caller to know about them.
 */
interface SseKeepaliveOpts {
  intervalMs?: number;
  text?: string;
  [key: string]: unknown;
}

/**
 * Write the standard SSE response headers and flush them immediately.
 * Returns true if headers flushed, false if the socket was already
 * closed (caller should bail out).
 */
export function writeSseHeaders(res: Response) {
  res.statusCode = 200;
  const headers: Record<string, string> = {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // disable nginx buffering
  };
  /* Commit the headers in one call where the response supports it. Both shapes
     exist in this repo: a real ServerResponse and the pipeline test doubles
     implement `writeHead`, while a headers-only stub implements `setHeader`.
     Neither is required to implement the other. */
  if (typeof res.writeHead === 'function') res.writeHead(200, headers);
  else for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.flushHeaders?.();
  return !res.writableEnded && !res.destroyed;
}

/**
 * 32 KB of comment-padding frames, written immediately after the headers.
 *
 * Two intermediaries buffer the START of an SSE body and release it only
 * once enough bytes accumulate: EdgeOne CDN (~8 KB) and Safari's
 * `fetch` ReadableStream (~1 KB). A short answer finishes inside that
 * buffer, so the client receives the whole reply in one shot at the end
 * — no progressive streaming, no Thinking pill. Padding past 32 KB
 * overflows both, after which even one-byte deltas flow through
 * immediately. Comment lines are valid per the SSE spec and ignored by
 * every parser, ours included.
 *
 * Split into 33 short lines so no single line exceeds ~1 KB, staying
 * under any intermediary line-length limit. Precomputed once at module
 * load — zero per-request cost.
 */
export const SSE_PRIME =
  ': open\n' + Array.from({ length: 32 }, () => ':' + 'o'.repeat(1022)).join('\n') + '\n\n';

export interface OpenSseStreamOptions {
  /** Response application; when present the active-stream counter is maintained. */
  app?: Application;
  /** Write {@link SSE_PRIME} after the headers. Default true. */
  prime?: boolean;
  /** The caller already committed headers (and primed). Skips both. */
  headersAlreadyWritten?: boolean;
  /** Keepalive cadence. Defaults to {@link DEFAULT_KEEPALIVE_MS}. */
  keepaliveMs?: number;
}

/**
 * Open an SSE response: commit headers, optionally prime intermediaries,
 * account the connection and start the keepalive.
 *
 * This is the only place a route should open `text/event-stream`. Returns
 * false when the response is already committed or the socket is gone, so
 * callers can bail out before doing expensive work.
 *
 * When `app` is passed the counter is owned here: one increment on open and
 * exactly one decrement on `close`, whatever ended the stream. Routes must
 * not pair their own deltas, or a terminal path that forgets one leaks the
 * health metric.
 */
export function openSseStream(res: Response, opts: OpenSseStreamOptions = {}): boolean {
  if (!opts.headersAlreadyWritten) {
    if (res.headersSent) return false;
    if (!writeSseHeaders(res)) return false;
    if (opts.prime !== false) {
      try {
        res.write(SSE_PRIME);
        try {
          (res as { flush?: () => void }).flush?.();
        } catch {
          /* empty-catch: intentional — res.flush is absent on some compression stacks */
        }
      } catch {
        /* empty-catch: intentional — socket closed before the prime was written */
      }
    }
  }
  if (res.writableEnded || res.destroyed) return false;
  const app = opts.app;
  if (app && !accountedStreams.has(res)) {
    accountedStreams.add(res);
    trackSseConnection(app, +1);
    res.once('close', () => trackSseConnection(app, -1));
  }
  startSseKeepalive(res, { intervalMs: opts.keepaliveMs ?? DEFAULT_KEEPALIVE_MS });
  return true;
}

/**
 * Write a single SSE event frame.
 *
 *   event: <name>\n
 *   data: <data>\n
 *   \n
 *
 * `data` may be a string (written verbatim) or any JSON-serialisable
 * value (will be JSON.stringify'd). Returns false if the socket is
 * no longer writable so callers can abort cleanly.
 */
export function writeSseEvent(res: Response, event: string, data: unknown) {
  if (res.writableEnded || res.destroyed) return false;
  const payload = typeof data === 'string' ? data : JSON.stringify(data);
  return res.write(`event: ${event}\ndata: ${payload}\n\n`);
}

/**
 * Write a default-event data frame.
 * Equivalent to `writeSseEvent(res, null, data)` but omits the
 * `event:` line. Convention for chat-style deltas.
 */
export function writeSseData(res: Response, data: unknown) {
  if (res.writableEnded || res.destroyed) return false;
  const payload = typeof data === 'string' ? data : JSON.stringify(data);
  return res.write(`data: ${payload}\n\n`);
}

/**
 * Write a single SSE comment frame. The browser's EventSource ignores
 * these. Used to keep the TCP socket warm across long reasoning-model
 * silences (which can exceed reverse-proxy idle timeouts).
 */
export function writeSseComment(res: Response, text: string) {
  if (res.writableEnded || res.destroyed) return false;
  return res.write(`${COMMENT_PREFIX} ${text}\n\n`);
}

/**
 * Start a periodic SSE keepalive. The first comment is emitted
 * immediately so even a very fast client disconnect after the headers
 * still observes a healthy stream. Subsequent comments fire every
 * `intervalMs` (default 10 s) — comfortably below nginx's 60 s default
 * upstream-idle timeout, and short enough that a wedged proxy is
 * detected within one interval rather than one minute.
 *
 * The interval is cleared automatically when the response closes
 * (`close` / `finish` / `error`), so callers do not need to track the
 * timer themselves.
 *
 * @param {ServerResponse} res
 * @param {object} [opts]
 * @param {number} [opts.intervalMs=10000]
 * @param {string} [opts.text='keepalive']
 * @returns {{ stop: () => void, intervalMs: number }}
 */
export function startSseKeepalive(res: Response, opts: SseKeepaliveOpts = {}) {
  /* Floor: 250 ms. Anything shorter risks a tight write loop if a
     buggy caller passes `intervalMs: 0` and the comment write ever
     becomes non-trivial. 250 ms is still ≪ nginx's 60 s default
     upstream-idle timeout, so the keepalive keeps the socket warm
     with plenty of margin. The floor also keeps integration tests
     fast — a 1 s floor would force every test to wait >1 s to catch
     a single periodic tick. */
  const intervalMs = Math.max(250, opts.intervalMs || DEFAULT_KEEPALIVE_MS);
  if (activeKeepalives.has(res)) {
    return { stop: () => {}, intervalMs };
  }
  activeKeepalives.add(res);
  const text = opts.text || 'keepalive';
  let stopped = false;

  // Emit one immediately so a slow first chunk from upstream doesn't
  // look like a hang to the reverse proxy.
  try {
    writeSseComment(res, text);
  } catch {
    /* empty-catch: intentional — the socket may already be closed; the timers detect it */
  }

  const timer = setInterval(() => {
    if (stopped) return;
    if (res.writableEnded || res.destroyed) {
      stop();
      return;
    }
    try {
      const ok = writeSseComment(res, text);
      if (!ok) stop();
    } catch {
      stop();
    }
  }, intervalMs);
  // Don't keep the event loop alive solely for keepalive timers.
  if (typeof timer.unref === 'function') timer.unref();

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
  };

  res.on('close', stop);
  res.on('finish', stop);
  res.on('error', stop);

  return { stop, intervalMs };
}

/**
 * Maintain an active-SSE-connection counter on `app.locals.sseCount`.
 * The metrics endpoint (see app.js) reads this counter to surface
 * "active streams" in its /api/_internal/metrics payload.
 *
 * `openSseStream` is the only production caller: it adds one on open and
 * removes one on response `close`. Exported for the primitive's own tests;
 * a route that calls it directly must pair both deltas on every exit path.
 */
export function trackSseConnection(app: Application, delta: unknown) {
  if (!app?.locals) return;
  const cur = Number.isFinite(app.locals.sseCount) ? app.locals.sseCount : 0;
  app.locals.sseCount = Math.max(0, cur + (delta as number));
}
