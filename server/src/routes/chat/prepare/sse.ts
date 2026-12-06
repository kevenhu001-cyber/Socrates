import { buildSseErrorFrame } from '../../../lib/sseErrorFrame.js';
import type { ErrorLocale } from '../../../lib/errorMessages.js';
import { openSseStream } from '../../../lib/sse.js';

/* SSE prime
   ─────────────────────────────────────────────────────────────────
   The route shell writes the status line, headers and 32 KB prime comment
   BEFORE awaiting the session-ownership check, so the browser sees a 200 /
   text-event-stream response the instant the request lands instead of
   waiting for ownership + prep + turn binding to settle. `openSseStream`
   owns that sequence for every SSE route; it bails on an already-committed
   response, so `runChatStreamPipeline` stays safe to call from tests that
   drive it directly. */
export function writeSsePrime(res: import('express').Response): boolean {
  return openSseStream(res);
}

/* short-circuit the SSE response once the route
   has already primed it but a later step (ownership, prep, turn
   binding) threw. The client sees a single `event: error` frame
   followed by [DONE] and the socket closes; status stays 200 because
   the response already committed. Errors BEFORE writeSsePrime should
   still use the legacy `res.status(...).json(...)` path — this helper
   assumes headers are out. */
export function endSseWithError(
  res: import('express').Response,
  err: unknown,
  locale?: ErrorLocale,
): void {
  /* the error frame carries the same machine-readable
     fields as the JSON error path (status / code / retryable), so the browser
     can tell a deterministic failure (quota, bad key, unsupported mode) from
     a transient one and does not replay a whole turn for a request that
     cannot succeed. buildSseErrorFrame also guarantees that a raw upstream
     provider body is never forwarded to the client. */
  const details = buildSseErrorFrame(err, locale ? { locale } : {});
  const safe = (() => {
    try {
      return JSON.stringify(details);
    } catch {
      return '{}';
    }
  })();
  try {
    if (!res.headersSent) {
      res.status(details.status ?? 500).json({
        code: details.code,
        message: details.message,
        ...(typeof details.retryable === 'boolean' ? { retryable: details.retryable } : {}),
      });
      return;
    }
    res.write(`event: error\ndata: ${safe}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  } catch {
    /* empty-catch: intentional — the error frame was written to an already-closed socket */
  }
}

/* ─────────────────────────────────────────────────────────────────
   Shared request prep — both / and /stream call this.
   ───────────────────────────────────────────────────────────────── */

/* Run the canonical prelude that every chat endpoint shares:
 *   1. Zod-validate the request body.
 *   2. Initialize the server-owned session prompt once, or load its snapshot.
 *   3. Attach changing lesson/recall context outside that stable prefix.
 *   4. Sanitise extra_body (whitelist-only keys).
 *   5. Resolve the user's active LLM provider + decrypted key.
 *   6. Enforce the per-tier monthly Beagle quota for built-in keys.
 *   7. Reject image content when the active provider is not marked as
 *      multimodal, then apply the legacy transform for any non-image parts.
 *
 * Returns { ok: true, payload } on success and REJECTS with a typed ApiError
 * on every failure. The rejection is deliberate: the SSE route commits a
 * 200 + text/event-stream before the prelude runs, so a failure that wrote
 * `res.status(...).json(...)` here would land a JSON body on an SSE stream
 * and then degrade into an opaque "Request preparation failed" 500 — which
 * the browser then replays as a whole turn. A typed rejection lets the SSE
 * path emit a structured `event: error` frame with the real status/code and
 * the JSON path return the same status through the error middleware. */
/** RN-6 — the server-owned learning-mode block for one tutor turn, with the
 * learner's focus (a concept, a mistake) attached as untrusted data. */
