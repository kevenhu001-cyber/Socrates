/**
 * sseEmitter — the write side of the chat stream pipeline.
 *
 * One place that knows how to turn a pipeline event into an SSE frame on
 * the response socket, with the abort guard and the `flush` compatibility
 * shim that used to be scattered through the route handler.
 */

import type { Response } from 'express';
import type { ToolCallDelta } from './types.js';
import { buildSseErrorFrame } from '../../../lib/sseErrorFrame.js';
import type { ErrorLocale } from '../../../lib/errorMessages.js';

function flush(response: Response): void {
  try {
    (response as { flush?: () => void }).flush?.();
  } catch {
    /* empty-catch: intentional — res.flush is absent on some compression stacks */
  }
}

export class SseEmitter {
  private readonly response: Response;
  private readonly aborted: () => boolean;
  /** The locale the error frame is rendered in. */
  private readonly locale: ErrorLocale;

  private readonly argumentBases = new Map<string, string>();

  constructor(
    response: Response,
    isAborted: () => boolean,
    locale: ErrorLocale = 'en',
    private readonly appendArguments = false,
  ) {
    this.response = response;
    this.aborted = isAborted;
    this.locale = locale;
  }

  /** Raw frame write — escapes the abort guard only for lifecycle frames. */
  writeRaw(payload: string): void {
    try {
      this.response.write(payload);
      flush(this.response);
    } catch {
      /* empty-catch: intentional — socket closed; abortController handles cleanup */
    }
  }

  /** Guarded write: silently drops frames once the client is gone. */
  write(payload: string): void {
    if (this.aborted()) return;
    this.writeRaw(payload);
  }

  /** `event: <name>\ndata: {...}` frame from a JSON-serialisable bag. */
  event(name: string, data: unknown): void {
    this.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  /** Plain `data:` JSON frame (OpenAI-compatible chat delta). */
  data(value: unknown): void {
    this.write(`data: ${JSON.stringify(value)}\n\n`);
  }

  /** Assistant content delta. */
  content(chunk: string): void {
    this.data({ choices: [{ delta: { content: chunk } }] });
  }

  /** Reasoning delta (thinking pill). */
  reasoning(chunk: string): void {
    this.data({ choices: [{ delta: { reasoning_content: chunk } }] });
  }

  /** Only opted-in live clients receive suffixes. A correction, a new call
   * or the final frame always carries a self-contained snapshot. */
  toolCallDelta(delta: ToolCallDelta): void {
    const { index, id, name, final } = delta;
    const args = delta.arguments || '';
    const frame = { index, id: id || null, name: name || null, final: !!final };
    if (this.appendArguments && id) {
      const base = this.argumentBases.get(id);
      if (final || args.length > 256_000) this.argumentBases.delete(id);
      else {
        if (!base && this.argumentBases.size >= 16) this.argumentBases.clear();
        this.argumentBases.set(id, args);
        if (base && args.startsWith(base)) {
          this.event('tool_call_delta', {
            ...frame,
            offset: base.length,
            argumentsDelta: args.slice(base.length),
          });
          return;
        }
      }
    }
    this.event('tool_call_delta', { ...frame, arguments: args });
  }

  /** Terminal `data: [DONE]` + socket end (unguarded: best effort). */
  finish(): void {
    try {
      this.response.write('data: [DONE]\n\n');
      this.response.end();
    } catch {
      /* empty-catch: intentional — terminal frame on an already-closed socket */
    }
  }

  /** Error frame + terminal DONE + end (upstream error path). */
  fatal(error: Error): void {
    console.error('[chat/stream] LLM error:', error.message);
    // Never forward raw upstream bodies to the client — they may contain
    // provider-specific details. buildSseErrorFrame keeps the machine-readable
    // status/code/retryable contract so the browser does not replay a 400 or an
    // exhausted 429.
    const details = buildSseErrorFrame(error, {
      fallbackCode: 'LLM_UPSTREAM_ERROR',
      locale: this.locale,
    });
    try {
      this.writeRaw(`event: error\ndata: ${JSON.stringify(details)}\n\n`);
      this.response.write('data: [DONE]\n\n');
      this.response.end();
    } catch {
      /* empty-catch: intentional — error and terminal frames on an already-closed socket */
    }
  }
}
