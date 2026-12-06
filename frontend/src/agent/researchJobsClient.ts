import { consumeResearchStream } from './researchStream.ts';
import type {
  Message,
  ResearchJob,
  ResearchJobRefineResult,
  ResearchJobRequest,
} from '@socrates/contracts';
import { apiFetch, apiFetchRaw } from '../util/api/index.ts';
import { linkAbortSignal } from '../util/api/request.ts';
import { dispatchSession, sessionStore } from '../store/index.ts';
import { subscribeLegacyState } from '../store/legacyListeners.ts';
import { isIncognitoOn } from '../app/lifecycle/incognitoState.ts';
import { getCurrentUser } from '../auth/sessionIdentity.ts';
import { saveCurrentSession } from '../session/persistence.ts';
import { restoreSessionMessage } from '../session/historyRestore.ts';
import { publishReactChatRuntime } from '../ui/chatRuntimePublisher';
import { createResearchController, type ResearchScope } from './researchController.ts';

function pending(scope: ResearchScope, value: ResearchJobRequest | null | undefined) {
  const key = `socrates-research-pending:${scope.userId}:${scope.sessionId}`;
  try {
    if (value === null) localStorage.removeItem(key);
    else if (value !== undefined) localStorage.setItem(key, JSON.stringify(value));
    const raw = localStorage.getItem(key);
    if (!raw || raw.length > 5000) return null;
    const saved = JSON.parse(raw) as ResearchJobRequest;
    return saved.sessionId === scope.sessionId &&
      saved.projectId === scope.projectId &&
      typeof saved.query === 'string' &&
      saved.query.length <= 1200 &&
      typeof saved.idempotencyKey === 'string'
      ? saved
      : null;
  } catch {
    /* empty-catch: intentional — unavailable browser storage cannot block research. */ return null;
  }
}

export const researchClient = createResearchController({
  list: async (scope, signal) =>
    (
      await apiFetch<{ jobs: ResearchJob[] }>(
        `/api/research-jobs?sessionId=${encodeURIComponent(scope.sessionId)}`,
        { signal },
      )
    ).jobs,
  create: async (body, signal) => {
    if (body.sessionId === sessionStore.getState().currentSessionId) await saveCurrentSession();
    signal.throwIfAborted();
    return (
      await apiFetch<{ job: ResearchJob }>('/api/research-jobs', {
        method: 'POST',
        body: { ...body },
        signal,
      })
    ).job;
  },
  get: async (id, signal) => {
    const { controller, detach } = linkAbortSignal(signal, 'researchJobsClient.get');
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const { job } = await apiFetch<{ job: ResearchJob }>(
        `/api/research-jobs/${encodeURIComponent(id)}`,
        { signal: controller.signal },
      );
      return job;
    } finally {
      clearTimeout(timeout);
      detach();
    }
  },
  control: async (id, action, signal) =>
    (
      await apiFetch<{ job: ResearchJob }>(
        `/api/research-jobs/${encodeURIComponent(id)}/${action}`,
        { method: 'POST', signal },
      )
    ).job,
  refine: async (id, instruction, signal) =>
    await apiFetch<ResearchJobRefineResult>(`/api/research-jobs/${encodeURIComponent(id)}/refine`, {
      method: 'POST',
      body: { instruction },
      signal,
    }),
  watch: async (id, after, signal, onEvent) => {
    // A separate stream controller releases apiFetchRaw's linked abort
    // listener on every reconnect, including a clean server EOF.
    const { controller: stream, detach } = linkAbortSignal(signal, 'researchJobsClient.watch');
    let timeout: ReturnType<typeof setTimeout> | undefined;
    // The server sends a heartbeat every 15 seconds even if the job is idle.
    const armIdleTimeout = () => {
      clearTimeout(timeout);
      timeout = setTimeout(() => stream.abort(), 45_000);
    };
    armIdleTimeout();
    try {
      const response = await apiFetchRaw(`/api/research-jobs/${encodeURIComponent(id)}/events`, {
        signal: stream.signal,
        headers: { 'Last-Event-ID': String(after) },
      });
      await consumeResearchStream(response, onEvent, stream.signal, armIdleTimeout);
    } finally {
      clearTimeout(timeout);
      stream.abort();
      detach();
    }
  },
  hasReport: (job) =>
    sessionStore.getState().messages.some((message) => message.clientId === `research-${job.id}`),
  report: async (job, signal) =>
    (
      await apiFetch<{ message: Message | null }>(
        `/api/research-jobs/${encodeURIComponent(job.id)}/result`,
        { signal },
      )
    ).message,
  deliver: (job, message) => {
    if (sessionStore.getState().currentSessionId !== job.sessionId) return;
    const messages = sessionStore.getState().messages;
    if (messages.some((entry) => entry.clientId === message.clientId || entry.id === message.id))
      return;
    const restored = restoreSessionMessage({
      id: message.id,
      clientId: message.clientId,
      role: message.role,
      rawText: message.rawText,
      content: message.content,
      type: message.type,
      createdAt: message.createdAt,
    });
    dispatchSession({ type: 'session/append-message', payload: { ...restored } });
    publishReactChatRuntime({ type: 'message-added', messageId: restored.clientId });
  },
  pending,
  key: () => crypto.randomUUID(),
  delay: (ms, signal) =>
    new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', abort);
        resolve();
      }, ms);
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    }),
});

function visibleScope(): ResearchScope | null {
  const sessionId = sessionStore.getState().currentSessionId as string | null;
  const userId = getCurrentUser()?.id;
  if (!userId || !sessionId || isIncognitoOn() || sessionStore.getState().phase !== 'chat')
    return null;
  return {
    userId,
    sessionId,
    projectId: (sessionStore.getState().currentProjectId as string | null) || null,
  };
}

export function installResearchTracking() {
  const sync = () => researchClient.open(visibleScope());
  const unsubscribe = subscribeLegacyState(sync);
  sync();
  return () => {
    unsubscribe();
    researchClient.open(null);
  };
}

export async function submitResearch(query: string) {
  const scope = visibleScope();
  if (!scope) throw new Error('research_session_required');
  if (!query.trim() || query.trim().length > 1200) throw new Error('research_invalid_query');
  researchClient.open(scope);
  return researchClient.submit(query);
}

/** Fetch the durable report on demand for the full-screen report workspace. */
export async function fetchResearchReport(
  jobId: string,
  signal?: AbortSignal,
): Promise<Message | null> {
  return (
    await apiFetch<{ message: Message | null }>(
      `/api/research-jobs/${encodeURIComponent(jobId)}/result`,
      { signal },
    )
  ).message;
}
