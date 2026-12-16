/**
 * boot/lifecycle — graceful shutdown + process safety nets.
 *
 * Extracted from `index.runtime.ts` so the drain sequence is testable and
 * the entry file only wires signals.
 */

import { closeDb } from '../db/index.js';
import { stopExpiredCleanup } from '../services/util/cleanupDb.js';
import type { Server } from 'node:http';
import net from 'node:net';

let shutdownInitiated = false;

/** Graceful shutdown — stop accepting connections, drain, close handles.
 * Active SSE streams and in-flight LLM calls get a 30s grace period to
 * finish before the process force-exits. */
export function installShutdown(server: Server): void {
  const shutdown = (signal: string): void => {
    if (shutdownInitiated) return;
    shutdownInitiated = true;
    console.log(`[server] Received ${signal}, shutting down…`);

    setTimeout(() => {
      console.error('[server] Graceful shutdown timeout — force exiting');
      process.exit(1);
    }, 30000);

    void (async () => {
      const { stopResearchWorker } = await import('../services/core/researchWorker.js');
      stopResearchWorker();
      server.close(async () => {
        console.log('[server] HTTP server closed — draining connections');
        stopExpiredCleanup();
        try {
          const { stopChatTurnRecovery } = await import('../services/core/chatTurns.js');
          stopChatTurnRecovery();
        } catch {
          /* empty-catch: intentional — recovery may never have started; shutdown continues */
        }
        try {
          const { stopScheduler } = await import('../services/core/scheduler.js');
          stopScheduler();
        } catch {
          /* empty-catch: intentional — scheduler may never have started; shutdown continues */
        }
        try {
          const { stopStatusMonitor } = await import('../services/util/statusMonitor.js');
          stopStatusMonitor();
        } catch {
          /* empty-catch: intentional — status monitor may never have started; shutdown continues */
        }
        /* Pi agent runs are per-turn child processes; nothing to stop here. */
        const { stopRagChunkWorker } = await import('../services/embeddings/chunkWorkerClient.js');
        await stopRagChunkWorker().catch((error: unknown) => {
          console.warn('[rag] chunk worker shutdown failed:', error);
        });
        // Pubsub holds its own long-lived LISTEN connection (not from the
        // pool), so closeDb() below does not reach it. Without this the
        // process can linger after every other handle is closed.
        try {
          const { shutdownPubsub } = await import('../lib/pubsub.js');
          await shutdownPubsub();
        } catch {
          /* empty-catch: intentional — pubsub may be down already; the process is exiting */
        }
        await closeDb().catch(() => {});
        console.log('[db] Pool closed');
        process.exit(0);
      });
    })().catch((error: unknown) => {
      console.error('[server] Graceful shutdown failed — force exiting:', error);
      process.exit(1);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

type ListenerWatchdogOptions = {
  intervalMs?: number;
  probeTimeoutMs?: number;
  failureThreshold?: number;
  exit?: (code: number) => void;
};

function probeTcpListener(port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const finish = (ok: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.unref();
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(timeoutMs, () => finish(false));
  });
}

export function installHttpListenerWatchdog(
  server: Server,
  port: number,
  options: ListenerWatchdogOptions = {},
): () => void {
  const intervalMs = options.intervalMs ?? 5000;
  const probeTimeoutMs = options.probeTimeoutMs ?? 1000;
  const failureThreshold = options.failureThreshold ?? 3;
  const exit = options.exit ?? ((code: number) => process.exit(code));
  let stopped = false;
  let probing = false;
  let consecutiveFailures = 0;

  const check = () => {
    if (stopped || shutdownInitiated || probing) return;
    probing = true;
    const probe = server.listening
      ? probeTcpListener(port, probeTimeoutMs)
      : Promise.resolve(false);
    void probe.then((ok) => {
      probing = false;
      if (stopped || shutdownInitiated) return;
      if (ok) {
        consecutiveFailures = 0;
        return;
      }
      consecutiveFailures += 1;
      if (consecutiveFailures >= failureThreshold) {
        console.error(
          `[fatal] HTTP listener on port ${port} failed ${consecutiveFailures} consecutive local probes — terminating for supervisor restart`,
        );
        exit(1);
      }
    });
  };

  const timer = setInterval(check, intervalMs);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

/** P6.x — last-resort safety nets so a stray async exception doesn't
 * crash the process and drop every active SSE chat stream. */
export function installProcessSafetyNets(): void {
  process.on('uncaughtException', (err) => {
    console.error('[fatal] uncaughtException:', (err && err.stack) || err);
    // V8 heap may be inconsistent — exit so the process supervisor
    // (systemd/pm2) starts a clean process.
    process.exit(1);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('[fatal] unhandledRejection:', (reason && (reason as Error).stack) || reason);
    // Promise rejections are not always fatal — route-level error
    // handlers may have already caught and logged the rejection.
    // Only crash if the rejection is truly fatal:
    //   - ERR_SOCKET_BAD_PORT or ERR_INVALID_ARG_TYPE → bad config
    //   - ERR_MEMORY_ALLOCATION_FAILED → OOM
    // Otherwise log, let the process continue, and rely on the
    // uncaughtException handler for truly terminal states.
    const errMsg = reason ? (reason as Error).message || String(reason) : '';
    if (
      errMsg &&
      (errMsg.includes('ERR_SOCKET_BAD_PORT') ||
        errMsg.includes('ERR_INVALID_ARG_TYPE') ||
        errMsg.includes('ERR_MEMORY_ALLOCATION_FAILED'))
    ) {
      console.error('[fatal] Non-recoverable unhandled rejection — terminating');
      process.exit(1);
    }
  });
}
