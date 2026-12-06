import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { requireAuth } from '../../middleware/auth.js';
import { executions, files } from '../../db/schema/index.js';
import { isUuid } from '../../lib/validate.js';
import { NotFound } from '../../lib/errors.js';
import { openSseStream } from '../../lib/sse.js';
import {
  subscribeExecution,
  subscribeExecutionResult,
  unsubscribeExecution,
  unsubscribeExecutionResult,
  type ProgressEvent,
} from '../../services/codeInterpreter/index.js';

const router = Router();

/**
 * SSE endpoint for real-time code execution progress.
 *
 * Mounted at /api/executions/:id/stream so the frontend can open an
 * EventSource without exposing the entire chat router. The handler
 * is extracted from chat.js to avoid the duplicate route-mount in
 * app.js that previously exposed all chat routes under /api/executions/.
 *
 * SSE event types:
 *   event: progress — { phase, stream, chunk, elapsedMs, executionId }
 *   event: result   — { status, executionId, stdout, stderr, durationMs, artifactFileIds }
 *   event: error    — error description
 */
router.get('/:id/stream', requireAuth, async (req, res, next) => {
  try {
    const executionId = req.params.id;
    if (!isUuid(executionId)) {
      return res.status(400).json({ code: 'BAD_REQUEST', message: 'Invalid execution ID format' });
    }
    const db = getDb();
    const [exec] = await db
      .select()
      .from(executions)
      .where(and(eq(executions.id, executionId), eq(executions.userId, req.userId!)))
      .limit(1);
    if (!exec) throw new NotFound('Execution not found');

    /* One opener owns the header block, the active-connection counter and the
       keepalive. No prime: this stream is driven by the caller's own progress
       events, and the client is already waiting on a known execution id. */
    openSseStream(res, { app: req.app, prime: false });

    if (
      exec.status === 'completed' ||
      exec.status === 'failed' ||
      exec.status === 'timeout' ||
      exec.status === 'cancelled'
    ) {
      let artifactFileIds: Array<{ id: string; name: string; mimeType: string }> = [];
      try {
        const artifactRows = await db
          .select({ id: files.id, name: files.name, mimeType: files.mimeType })
          .from(files)
          .where(eq(files.executionId, executionId));
        artifactFileIds = artifactRows;
      } catch (err) {
        console.warn('[execution] artifact fetch failed:', (err as Error).message);
      }

      res.write(
        `event: result\ndata: ${JSON.stringify({
          status: exec.status,
          executionId: exec.id,
          stdout: exec.stdout || '',
          stderr: exec.stderr || '',
          durationMs: exec.durationMs || 0,
          exitCode: exec.exitCode,
          errorMessage: (exec as { errorMessage?: string | null }).errorMessage || null,
          artifactFileIds,
        })}\n\n`,
      );
      (res as { flush?: () => void }).flush?.();
      res.end();
      return;
    }

    const onProgress = (event: ProgressEvent) => {
      try {
        res.write(
          `event: progress\ndata: ${JSON.stringify({
            phase: event.phase,
            stream: event.stream,
            chunk: event.chunk || '',
            executionId: event.executionId,
            elapsedMs: event.elapsedMs || 0,
          })}\n\n`,
        );
        (res as { flush?: () => void }).flush?.();
      } catch {
        /* empty-catch: intentional — client closed the progress stream */
      }
    };
    const onResult = (event: ProgressEvent) => {
      try {
        res.write(`event: result\ndata: ${JSON.stringify(event)}\n\n`);
        (res as { flush?: () => void }).flush?.();
      } catch {
        /* empty-catch: intentional — client closed the result stream */
      }
      /* A result is terminal. Leaving this EventSource open kept its
       * subscriber and keepalive timer alive until the mobile/web client
       * happened to close it, which accumulated idle sockets during a busy
       * code session. Finish it here; the close handler below performs the
       * common unsubscribe and metric cleanup. */
      if (!res.writableEnded && !res.destroyed) res.end();
    };

    const unsubProgress = await subscribeExecution(executionId, onProgress);
    const unsubResult = await subscribeExecutionResult(executionId, onResult);

    req.on('close', () => {
      if (unsubProgress) {
        try {
          unsubProgress();
        } catch {
          /* empty-catch: intentional — subscriber teardown on a closed SSE request */
        }
      }
      if (unsubResult) {
        try {
          unsubResult();
        } catch {
          /* empty-catch: intentional — subscriber teardown on a closed SSE request */
        }
      }
      try {
        unsubscribeExecution(executionId, onProgress);
      } catch {
        /* empty-catch: intentional — best-effort unsubscribe; the request is already gone */
      }
      try {
        unsubscribeExecutionResult(executionId, onResult);
      } catch {
        /* empty-catch: intentional — best-effort unsubscribe; the request is already gone */
      }
    });
  } catch (err) {
    next(err);
  }
});

export default router;
