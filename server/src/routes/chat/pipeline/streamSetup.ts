/**
 * SSE response lifecycle for one chat turn.
 *
 * The route shell primes the stream early so the browser sees a 200 /
 * text-event-stream response before ownership + prep + turn binding settle.
 * `openSseStream` owns the header block, the prime, the active-connection
 * counter and the keepalive for every SSE route, so this module only decides
 * whether there is anything left to open.
 */
import type { Request, Response } from 'express';
import { openSseStream } from '../../../lib/sse.js';

export function startSseStream({
  res,
  app,
  ssePrimed,
}: {
  res: Response;
  app: Request['app'];
  ssePrimed?: boolean;
}): void {
  /* A primed response keeps its committed headers; the connection counter and
     keepalive are idempotent per response, so both paths converge here. */
  openSseStream(res, { app, headersAlreadyWritten: Boolean(ssePrimed) });
}
