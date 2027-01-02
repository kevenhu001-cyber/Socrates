import { isRecord } from '@socrates/core/chatTransportErrors';
import { openingSubject, refineTitle } from './sessionTitle';
import { isWritingDirective, isWritingReply, writingInstruction } from './writing';
import { drawingPreview } from './drawingPreview';
import {
  MessageNotSentError,
  useExternalStoreRuntime,
  type AppendMessage,
} from '@assistant-ui/react';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, apiResponse } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { readReplyLanguage } from '../../lib/replyLanguage';
import { useAccount } from '../auth/session';
import type { ComposeConnector } from './ComposerConnectors';
import {
  buildProviderHistory,
  canRegenerateReply,
  createAttachmentAdapter,
  isVisibleMessage,
  messageId,
  messageState,
  textOf,
  toAttachment,
  toThreadMessage,
  type HistoryCursor,
  type SessionDetail,
  type StoredAttachment,
  type StoredMessage,
  type UploadProgress,
} from './messages';
import { useIncognito } from './incognito';
import { createStreamPaint } from './streamPaint';
import { widgetContextInstruction } from './surface/widgetContext';
import { type Model, useChatOptions } from './models';
import {
  createChatStream,
  interruptChatTurn,
  resumeChatTurn,
  type ChatStreamController,
  type ChatStreamHandlers,
  type ChatStreamResult,
} from './transport';
import {
  conversationQuery,
  insertRow,
  rekeyRow,
  removeRow,
  type SessionsInfiniteData,
} from './sessionQueries';

type Pending = { turnId: string; assistantId: string };

export interface VariantInfo {
  index: number;
  total: number;
  parentKey: string;
}
export type QueuedPrompt = {
  id: string;
  text: string;
  directive: string | null;
  attachments: StoredAttachment[];
  connectors: readonly ComposeConnector[];
};

function pendingTurn(sessionId: string): Pending | null {
  try {
    const data = sessionStorage.getItem(`socrates-next-turn:${sessionId}`);
    if (!data) return null;
    const parsed: Pending = JSON.parse(data);
    return typeof parsed.turnId === 'string' && typeof parsed.assistantId === 'string'
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function savePendingTurn(sessionId: string, value?: Pending) {
  const key = `socrates-next-turn:${sessionId}`;
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch {
    // empty-catch: intentional — the durable turn remains on the server when the browser blocks storage.
  }
}

function hasScheduleTaskResult(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasScheduleTaskResult);
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return record.name === 'schedule_task' && (record.ok === true || record.status === 'completed');
}

/* The session-fork payload persists exactly the rows the new session should
   contain; both the turn-starting fork and the branch-only fork share it. */
function forkMessageRows(history: StoredMessage[]) {
  return history.map((message) => ({
    role: message.role,
    clientId: messageId(message),
    rawText: textOf(message),
    content: textOf(message),
    type: message.role,
    reasoningContent: message.reasoningContent,
    summary: message.summary,
    attachments: message.attachments,
    toolCalls: message.toolCalls,
    turnRuntime: message.turnRuntime,
    ...(message.html ? { html: message.html } : {}),
  }));
}

const REEXPLAIN_PROMPT =
  'Please re-explain that from a different angle. Use a different approach, analogy, or teaching method to help me understand better.';

function makeAssistant(id: string): StoredMessage {
  return {
    id,
    clientId: id,
    role: 'assistant',
    rawText: '',
    state: 'working',
    createdAt: new Date().toISOString(),
  };
}

function patchMessages(rows: StoredMessage[], id: string, change: Partial<StoredMessage>) {
  return rows.map((message) => (messageId(message) === id ? { ...message, ...change } : message));
}

function keepRecoveredPrefix(text: string, previous: string) {
  return previous.startsWith(text) ? previous : text;
}

/** A recovery poll can replay only part of the tool log. Keep the stored
 * records by stable call ID, not by tool name. */
function mergeRecoveredCalls(previous: unknown[], replay: unknown[]): unknown[] {
  const calls = [...previous];
  for (const call of replay) {
    const id = isRecord(call) && typeof call.id === 'string' ? call.id : null;
    const at = id ? calls.findIndex((old) => isRecord(old) && old.id === id) : -1;
    if (at < 0) calls.push(call);
    else calls[at] = { ...calls[at] as Record<string, unknown>, ...call as Record<string, unknown> };
  }
  return calls;
}

function resultPatch(
  result: ChatStreamResult,
  t: ReturnType<typeof useLanguage>,
  prior?: StoredMessage,
): Partial<StoredMessage> {
  // Replay starts at sequence zero. If it stops before reaching the stored
  // prefix, keep that prefix rather than replacing it with truncated data.
  const pending = result.recoveryPending === true;
  return {
    rawText: pending && prior ? keepRecoveredPrefix(result.text, textOf(prior)) : result.text,
    reasoningActive: false,
    reasoningContent: pending && prior
      ? keepRecoveredPrefix(result.reasoning, prior.reasoningContent ?? '') : result.reasoning,
    summary: result.summary ?? (pending ? prior?.summary : undefined),
    /* An HTML-only answer must survive the round trip: the transport counts
       it as an answer, so dropping it here rendered a blank bubble. */
    ...(result.html ? { html: result.html } : {}),
    toolCalls: pending && prior?.toolCalls
      ? mergeRecoveredCalls(prior.toolCalls, result.toolCalls) : result.toolCalls,
    recoveryPending: pending,
    ...(result.turnRuntime ? { turnRuntime: result.turnRuntime } : {}),
    state: result.status === 'completed' ? undefined : result.status,
    failure: result.status === 'failed' && result.error ? humanError(result.error, t) : undefined,
  };
}

/** Localized copy for transport failure codes; unknown codes keep the
 *  server message so a new backend failure stays diagnosable. */
function humanError(
  error: { message: string; code?: string | null },
  t: (text: { en: string; zh: string }) => string,
) {
  switch (error.code) {
    case 'NO_STREAM_BODY':
    case 'EMPTY_STREAM':
      return t({
        en: 'The model returned an empty response. Please try again.',
        zh: '模型返回了空响应，请重试。',
      });
    case 'STREAM_INTERRUPTED':
      return t({
        en: 'The connection was interrupted. Please send again.',
        zh: '连接中断，请重新发送。',
      });
    case 'RESUME_TIMEOUT':
      return t({
        en: 'Connection interrupted. Reconnect to continue this response.',
        zh: '连接中断，重新连接后继续此回复。',
      });
    case 'TURN_CONFLICT':
      return t({
        en: 'This conversation is already generating a response.',
        zh: '该对话已有进行中的回复。',
      });
    case 'CHAT_NO_ANSWER':
    case 'NO_ANSWER':
      return t({
        en: 'The model finished without an answer. Please try again.',
        zh: '模型未给出回复，请重试。',
      });
    default:
      return error.message;
  }
}

export const learningModes = [
  { value: 'think', label: { en: 'Think it through', zh: '启发思考' } },
  { value: 'recall', label: { en: 'Active recall', zh: '主动回忆' } },
  { value: 'connect', label: { en: 'Connect ideas', zh: '关联概念' } },
  { value: 'diagnose', label: { en: 'Diagnose gaps', zh: '诊断盲点' } },
  { value: 'mistakes', label: { en: 'Review mistakes', zh: '复盘错题' } },
  { value: 'practice', label: { en: 'Practice', zh: '巩固练习' } },
];

export function useConversation({
  session,
  userId,
  model,
  projectId,
  conversationKey,
  redoMistakeId,
}: {
  session?: SessionDetail;
  userId: string;
  model?: Model;
  projectId?: string;
  conversationKey: string;
  /* The mistake this conversation is reworking (mistake-book redo entry).
     Captured once on mount — the router state that carried it is cleared
     after the draft consumes it, while the server keeps the linkage for
     later turns and reloads. */
  redoMistakeId?: string;
}) {
  const t = useLanguage();
  const account = useAccount();
  const customInstructions = account.data?.customInstructions;
  const temperaturePreference = account.data?.preferences?.chatTemperature;
  const maxTokensPreference = account.data?.preferences?.maxOutputTokens;
  const temperature =
    typeof temperaturePreference === 'number' &&
    Number.isFinite(temperaturePreference) &&
    temperaturePreference >= 0 &&
    temperaturePreference <= 2
      ? temperaturePreference
      : undefined;
  const maxTokens =
    typeof maxTokensPreference === 'number' &&
    Number.isInteger(maxTokensPreference) &&
    maxTokensPreference > 0 &&
    maxTokensPreference <= 32000
      ? maxTokensPreference
      : undefined;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [messages, setMessages] = useState(() => session?.messages.filter(isVisibleMessage) ?? []);
  const messagesRef = useRef(messages);
  const [cursor, setCursor] = useState(session?.messagesPage?.cursor ?? null);
  const cursorRef = useRef(cursor);
  const earlierPageRequest = useRef<Promise<boolean> | null>(null);
  const [activeSessionId, setActiveSessionId] = useState(session?.id);
  const [running, setRunning] = useState(false);
  const [recoveryPending, setRecoveryPending] = useState(false);
  const [recoveryAttempt, setRecoveryAttempt] = useState(0);
  const [stopping, setStopping] = useState(false);
  const [stopUnconfirmed, setStopUnconfirmed] = useState(false);
  const [error, setError] = useState('');
  const [queued, setQueued] = useState<QueuedPrompt[]>([]);
  const queuedRef = useRef<QueuedPrompt[]>([]);
  const [queuePaused, setQueuePaused] = useState(false);
  const [learningMode, setLearningMode] = useState<string | null>(null);
  const [selectedConnectors, setSelectedConnectors] = useState<readonly ComposeConnector[]>([]);
  const toggleConnector = (connector: ComposeConnector) =>
    setSelectedConnectors((items) =>
      items.some((item) => item.id === connector.id)
        ? items.filter((item) => item.id !== connector.id)
        : [...items, connector],
    );
  const replaceConnector = (previous: ComposeConnector, next: ComposeConnector) =>
    setSelectedConnectors((items) =>
      items.some((item) => item.id === next.id)
        ? items
        : items.map((item) => item.id === previous.id ? next : item),
    );
  const removeConnector = (connector: ComposeConnector) =>
    setSelectedConnectors((items) => items.filter((item) => item.id !== connector.id));
  const [retryNotice, setRetryNotice] = useState<{ attempt: number; maxAttempts: number } | null>(
    null,
  );
  const [variantSelection, setVariantSelection] = useState<Record<string, string>>({});
  const [speedFallback, setSpeedFallback] = useState(false);
  const [offline, setOffline] = useState(
    () => typeof navigator !== 'undefined' && !navigator.onLine,
  );
  const selectedMode = useChatOptions((store) => store.mode);
  const incognito = useIncognito((store) => store.on);
  const reasoning = useChatOptions((store) => store.reasoning);
  const speed = useChatOptions((store) => store.speed);
  const directive = useChatOptions((store) => store.directive);
  const mode = session?.mode ?? selectedMode;
  const active = useRef<ChatStreamController | null>(null);
  const preparing = useRef<AbortController | null>(null);
  const recovery = useRef<{
    abort: AbortController;
    pending: Pending;
    paint: ReturnType<typeof createStreamPaint>;
    stopping?: Promise<boolean>;
  } | null>(null);
  const busy = useRef(false);
  const mounted = useRef(false);
  const sessionId = useRef(session?.id);
  const redoMistakeIdRef = useRef(redoMistakeId);
  const uploadedFiles = useRef(new Map<string, StoredAttachment>());
  // assistant-ui owns the submission and caches successful siblings on retry.
  // Only track results while a batch is pending, keyed by the local file ID.
  const [progress, setProgress] = useState<ReadonlyMap<string, UploadProgress>>(() => new Map());
  const reportUpload = useCallback((id: string, result?: UploadProgress) => {
    setProgress((previous) => {
      if (!result && !previous.has(id)) return previous;
      const next = new Map(previous);
      if (result) next.set(id, result);
      else next.delete(id);
      return next;
    });
  }, []);
  const attachments = useMemo(
    () => createAttachmentAdapter(uploadedFiles.current, session?.id, incognito, t, reportUpload),
    [incognito, session?.id, t, reportUpload],
  );

  const publish = useCallback((id: string, change: Partial<StoredMessage>) => {
    setMessages((previous) => patchMessages(previous, id, change));
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  const streamHandlers = useCallback(
    (id: string, prior?: StoredMessage) => {
      let offset = 0;
      let reasoningActive = false;
      const tools = new Map<string, Record<string, unknown>>();
      for (const call of prior?.toolCalls ?? []) {
        if (isRecord(call) && typeof call.id === 'string') tools.set(call.id, call);
      }
      /* Calls without any stable id used to merge by tool name, collapsing
       two same-name calls into one row. Mint one ordinal per unnamed
       tool_use and reuse it for that name's progress/result events. */
      const anonymousOrdinal = new Map<string, number>();
      const lastAnonymous = new Map<string, string>();
      function keyFor(value: Record<string, unknown>, fresh: boolean) {
        /* toolId() falls back to the tool name; only its id fields count as a
         stable call identity here. */
        const explicit =
          value.id ?? value.toolCallId ?? value.callId ?? value.tool_use_id ?? value.executionId;
        if (typeof explicit === 'string' && explicit) return explicit;
        const name = String(value.name ?? value.tool ?? value.toolName ?? 'tool');
        if (fresh || !lastAnonymous.has(name)) {
          const ordinal = (anonymousOrdinal.get(name) ?? 0) + 1;
          anonymousOrdinal.set(name, ordinal);
          const key = `${name}~anon-${ordinal}`;
          lastAnonymous.set(name, key);
          return key;
        }
        return lastAnonymous.get(name)!;
      }
      function finishReasoning() {
        if (!reasoningActive) return;
        reasoningActive = false;
        publish(id, { reasoningActive });
      }
      function tool(fresh: boolean) {
        return (value: unknown) => {
          paint.flush();
          if (fresh) finishReasoning();
          for (const item of Array.isArray(value) ? value : [value]) {
            if (!item || typeof item !== 'object') continue;
            const record = item as Record<string, unknown>;
            const key = keyFor(record, fresh);
            const previous = tools.get(key);
            // Promote a streamed draft in tool_use order,
            // or the final snapshot reverses siblings and remounts the card.
            if (fresh && previous?.draft) tools.delete(key);
            tools.set(key, {
              textOffset: offset,
              ...previous,
              ...record,
              draft: false,
              id: previous?.id ?? key,
            });
          }
          publish(id, { toolCalls: [...tools.values()] });
        };
      }
      const paint = createStreamPaint((change) => {
        if (!mounted.current) return;
        if (change.rawText !== undefined) setRetryNotice(null);
        publish(id, change);
      });
      const handlers: ChatStreamHandlers = {
        onDelta: (_delta, rawText) => {
          offset = rawText.length;
          if (rawText.trim()) finishReasoning();
          paint.queue('rawText', prior ? keepRecoveredPrefix(rawText, textOf(prior)) : rawText);
        },
        // The reasoning text streams into the thinking panel through the same
        // smoothed paint channel as the answer; the transport accumulates it.
        onReasoning: (delta, fullReasoning) => {
          if (!reasoningActive && delta.trim()) {
            reasoningActive = true;
            publish(id, { reasoningActive });
          }
          if (fullReasoning) paint.queue('reasoningContent', prior
            ? keepRecoveredPrefix(fullReasoning, prior.reasoningContent ?? '') : fullReasoning);
        },
        onTurnSummary: ({ summary }) => publish(id, { summary }),
        onTurnRuntime: (turnRuntime) => publish(id, { turnRuntime }),
        onToolCallDelta: (value) => {
          if (!value || typeof value !== 'object') return;
          const { id: key, name, arguments: args } = value as Record<string, unknown>;
          if (
            typeof key !== 'string' ||
            !key ||
            typeof args !== 'string' ||
            typeof name !== 'string' ||
            !name ||
            name === 'cite_sources'
          )
            return;
          const last = tools.get(key);
          if (last && !last.draft) return;
          finishReasoning();
          // Announce the action as soon as its name arrives. Only drawings
          // need partial input; never publish raw arguments or console chunks.
          if (name !== 'render_intelligent_ui' && name !== 'render_visualization') {
            if (last?.name === name) return;
            paint.flush();
            tools.set(key, { id: key, name, textOffset: last?.textOffset ?? offset, draft: true });
            publish(id, { toolCalls: [...tools.values()] });
            return;
          }
          const source = drawingPreview(args);
          // Incomplete tags cannot paint yet. Reuse the last frame until a
          // complete element is available, even across split JSON escapes.
          const drawing = source.slice(0, source.lastIndexOf('>') + 1) || last?.drawing || '';
          const exercise = /"type"\s*:\s*"learning"/.test(args);
          if (last && last.drawing === drawing && last.exercise === exercise) return;
          paint.flush();
          tools.set(key, {
            id: key,
            name,
            textOffset: last?.textOffset ?? offset,
            draft: true,
            drawing,
            exercise,
          });
          publish(id, { toolCalls: [...tools.values()] });
        },
        onToolUse: tool(true),
        onToolProgress: (value) => {
          if (!value || typeof value !== 'object') return;
          const { id: key, phase } = value as { id?: unknown; phase?: unknown };
          if (typeof key !== 'string' || typeof phase !== 'string' || !phase) return;
          const previous = tools.get(key);
          if (!previous || previous.ok !== undefined || previous.phase === phase) return;
          if (previous.status && !['queued', 'running', 'pending'].includes(String(previous.status))) return;
          // Publish stages, not stdout/stderr chunks or timer ticks. Progress
          // must never reopen a settled call or force a prose paint.
          tools.set(key, { ...previous, phase });
          publish(id, { toolCalls: [...tools.values()] });
        },
        onToolResult: (value) => {
          if (hasScheduleTaskResult(value))
            void queryClient.invalidateQueries({ queryKey: ['tasks'] });
          tool(false)(value);
        },
        onRetry: (notice) => {
          paint.flush();
          setRetryNotice({ attempt: notice.attempt, maxAttempts: notice.maxAttempts });
        },
        onPreferenceFallback: (payload) => {
          if (!payload || typeof payload !== 'object') return;
          const detail = payload as {
            preference?: unknown;
            requested?: unknown;
            applied?: unknown;
          };
          if (
            detail.preference === 'response_speed' &&
            detail.requested === 'fast' &&
            detail.applied === 'standard'
          ) {
            setSpeedFallback(true);
          }
        },
      };
      return { handlers, paint };
    },
    [publish, queryClient],
  );

  useEffect(() => {
    mounted.current = true;
    const id = session?.id ?? sessionId.current;
    if (id) {
      sessionId.current = id;
      setActiveSessionId(id);
    }
    const pending = id ? pendingTurn(id) : null;
    if (id && pending) {
      const abort = new AbortController();
      const prior = messagesRef.current.find((message) => messageId(message) === pending.assistantId);
      const { handlers, paint } = streamHandlers(pending.assistantId, prior);
      recovery.current = { abort, pending, paint };
      busy.current = true;
      setRunning(true);
      setMessages((previous) =>
        previous.some((message) => messageId(message) === pending.assistantId)
          ? patchMessages(previous, pending.assistantId, { state: 'working', recoveryPending: false })
          : [...previous, makeAssistant(pending.assistantId)],
      );
      void resumeChatTurn(pending.turnId, {
        ...handlers,
        currentRuntime: prior?.turnRuntime,
        signal: abort.signal,
        fetch: apiResponse,
      })
        .then((result) => {
          paint.dispose();
          if (abort.signal.aborted) return;
          publish(pending.assistantId, resultPatch(result, t, prior));
          setRecoveryPending(result.recoveryPending === true);
          if (!result.recoveryPending) savePendingTurn(id);
        })
        .catch((err: unknown) => {
          if (!abort.signal.aborted) {
            paint.flush();
            publish(pending.assistantId, {
              state: 'failed',
              failure: humanError({ code: 'RESUME_TIMEOUT', message: String(err) }, t),
              recoveryPending: true,
            });
            setRecoveryPending(true);
          }
        })
        .finally(async () => {
          paint.dispose();
          if (recovery.current?.abort !== abort) return;
          const confirmation = recovery.current.stopping;
          if (confirmation) {
            const confirmed = await confirmation;
            if (recovery.current?.abort !== abort) return;
            if (confirmed) savePendingTurn(id);
            setRecoveryPending(false);
            publish(pending.assistantId, { state: 'cancelled', recoveryPending: false });
            setStopUnconfirmed(!confirmed);
            setStopping(false);
          }
          recovery.current = null;
          busy.current = false;
          setRunning(false);
        });
    }

    return () => {
      mounted.current = false;
      active.current?.abort('conversation closed');
      preparing.current?.abort();
      const previousRecovery = recovery.current;
      recovery.current = null;
      previousRecovery?.paint.dispose();
      previousRecovery?.abort.abort();
    };
  }, [session?.id, publish, streamHandlers, t, recoveryAttempt]);

  const fetchEarlierPage = useCallback(async () => {
    const pageCursor = cursorRef.current;
    if (!session?.id || !pageCursor) return false;
    if (earlierPageRequest.current) return earlierPageRequest.current;

    const request = (async () => {
      const query = new URLSearchParams({
        before: pageCursor.createdAt,
        beforeId: pageCursor.id,
        limit: '40',
      });
      const page = await api<{ messages: StoredMessage[]; cursor: HistoryCursor | null }>(
        `/api/v2/sessions/${encodeURIComponent(session.id)}/messages?${query}`,
      );
      cursorRef.current = page.cursor;
      setCursor(page.cursor);
      setMessages((current) => {
        const ids = new Set(current.map(messageId));
        return [
          ...page.messages.filter(
            (message) => isVisibleMessage(message) && !ids.has(messageId(message)),
          ),
          ...current,
        ];
      });
      return (
        !page.cursor ||
        page.cursor.id !== pageCursor.id ||
        page.cursor.createdAt !== pageCursor.createdAt
      );
    })();
    earlierPageRequest.current = request;
    try {
      return await request;
    } finally {
      if (earlierPageRequest.current === request) earlierPageRequest.current = null;
    }
  }, [session?.id]);

  const loadEarlier = useCallback(async () => {
    try {
      await fetchEarlierPage();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [fetchEarlierPage]);

  const loadAllEarlier = useCallback(async () => {
    while (cursorRef.current) {
      const previous = cursorRef.current;
      const advanced = await fetchEarlierPage();
      const next = cursorRef.current;
      if (!advanced || (next?.id === previous.id && next.createdAt === previous.createdAt)) break;
    }
  }, [fetchEarlierPage]);

  const start = useCallback(
    async (
      history: StoredMessage[],
      options: {
        fork?: boolean;
        assistantId?: string;
        restoreDraft?: boolean;
        branchClientId?: string;
        keepTranscript?: boolean;
        selectVariantFor?: string;
        directive?: string | null;
        connectors?: readonly ComposeConnector[];
        onAccepted?: () => void;
      } = {},
    ) => {
      if (!model || busy.current || recoveryPending || !history.length) return;
      busy.current = true;
      setRunning(true);
      if (!queuedRef.current.length) setQueuePaused(false);
      setStopUnconfirmed(false);
      setError('');
      setRetryNotice(null);
      setSpeedFallback(false);
      const turnDirective = options.directive === undefined ? directive : options.directive;
      const assistantId =
        options.assistantId ||
        (isWritingDirective(turnDirective) ? 'writing-' : '') + crypto.randomUUID();
      const lastUser = history.at(-1);
      let id = sessionId.current;
      const newId = crypto.randomUUID();
      const opening = !id || options.fork;
      const optimisticTranscript = Boolean(opening && !incognito);
      const previousMessages = messagesRef.current;
      const sessionsKey = ['sessions', userId] as const;
      let openingTitle = session?.title;
      let optimisticList = false;
      let controller: ChatStreamController | undefined;
      let stream: ReturnType<typeof streamHandlers> | undefined;
      let hasAssistant = false;
      let accepted = false;
      const preparation = new AbortController();
      preparing.current = preparation;
      const showAssistant = () => {
        const assistant = makeAssistant(assistantId);
        let next = [...history, assistant];
        if (!opening && options.keepTranscript) {
          // The visible history is the model's input, not a replacement for
          // the stored transcript. Keep hidden reply variants when sending.
          const previousIds = new Set(previousMessages.map(messageId));
          next = previousIds.has(assistantId)
            ? previousMessages.map((row) =>
                messageId(row) === assistantId
                  ? { ...assistant, parentId: row.parentId, createdAt: row.createdAt }
                  : row,
              )
            : [
                ...previousMessages,
                ...history.filter((row) => !previousIds.has(messageId(row))),
                assistant,
              ];
        }
        const variantParent = options.selectVariantFor;
        if (variantParent) {
          setVariantSelection((current) => ({ ...current, [variantParent]: assistantId }));
        }
        messagesRef.current = next;
        setMessages(next);
        hasAssistant = true;
      };
      const rollbackOpening = () => {
        if (!optimisticTranscript) return;
        messagesRef.current = previousMessages;
        setMessages(previousMessages);
        if (optimisticList) {
          queryClient.setQueryData<SessionsInfiniteData | undefined>(sessionsKey, (old) =>
            removeRow(old, newId),
          );
        }
      };
      try {
        if (opening) {
          if (optimisticTranscript) showAssistant();
          if (incognito) {
            /* No session or durable-turn row: the live transcript is not written
             to chat/session persistence. Attachments are disabled for the same
             reason; explicit external tool side effects can still exist. */
            id = newId;
          } else {
            // The server's session fork is durable and uses the same contract as
            // the existing app. Only persist rows explicitly included in the fork.
            const title =
              session?.title ||
              openingSubject(textOf(lastUser!)) ||
              lastUser?.attachments?.[0]?.name ||
              t({ en: 'Untitled conversation', zh: '未命名对话' });
            openingTitle = title;
            const now = new Date().toISOString();
            await queryClient.cancelQueries({ queryKey: sessionsKey });
            queryClient.setQueryData<SessionsInfiniteData | undefined>(sessionsKey, (old) =>
              insertRow(old, {
                id: newId,
                title,
                mode,
                kind: mode,
                projectId,
                createdAt: now,
                updatedAt: now,
              }),
            );
            optimisticList = true;
            const saved = await api<{ id: string }>('/api/v2/sessions', {
              method: 'POST',
              signal: preparation.signal,
              body: JSON.stringify({
                id: newId,
                title,
                mode,
                kind: mode,
                phase: 'chat',
                projectId,
                ...(options.fork && id
                  ? {
                      branchedFrom: {
                        sessionId: id,
                        clientId: options.branchClientId ?? messageId(lastUser!),
                      },
                      messages: forkMessageRows(history),
                    }
                  : {}),
              }),
            });
            id = saved.id;
            if (saved.id !== newId) {
              queryClient.setQueryData<SessionsInfiniteData | undefined>(sessionsKey, (old) =>
                rekeyRow(old, newId, saved.id),
              );
            }
          }
          sessionId.current = id;
          setActiveSessionId(id);
          if (!incognito) void queryClient.invalidateQueries({ queryKey: ['sessions', userId] });
        }
        if (!mounted.current) return;
        if (!id || preparation.signal.aborted) {
          rollbackOpening();
          if (preparation.signal.aborted && options.restoreDraft) throw new MessageNotSentError();
          return;
        }
        const currentId = id;
        if (!hasAssistant) showAssistant();
        accepted = true;
        options.onAccepted?.();
        stream = streamHandlers(assistantId);
        controller = createChatStream(
          {
            messages: applyTurnInstructions(
              history,
              customInstructions,
              turnDirective,
              options.connectors,
            ),
            webSearch: true,
            pdfPageCitations: true,
            ...(incognito ? { ephemeral: true } : {}),
            ...(temperature !== undefined ? { temperature } : {}),
            ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
            response_speed: speed,
            sessionId: incognito ? undefined : currentId,
            ragSessionId: incognito ? undefined : currentId,
            projectId: incognito ? undefined : projectId,
            assistantId: session?.assistantId || undefined,
            providerId: model.id,
            mode,
            reasoning_effort: reasoning === 'auto' ? undefined : reasoning,
            learningMode: mode === 'tutor' ? (learningMode ?? undefined) : undefined,
            redoMistakeId:
              mode === 'tutor' && !incognito ? redoMistakeIdRef.current : undefined,
            clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            replyLanguage: readReplyLanguage(),
          },
          {
            fetch: apiResponse,
            clientTurn: {
              assistantClientId: assistantId,
              userClientId: lastUser && messageId(lastUser),
              input: { text: lastUser ? textOf(lastUser) : '' },
            },
            ...stream.handlers,
            onTurnBound: (turnId) => savePendingTurn(currentId, { turnId, assistantId }),
          },
        );
        active.current = controller;
        const result = await controller.result;
        /* The settled result already carries the full text, including for an
         error or a cancel; a queued frame must not paint over it. */
        stream.paint.dispose();
        if (!mounted.current || active.current !== controller) return;
        if (result.recoveryPending && result.turnId) {
          savePendingTurn(currentId, { turnId: result.turnId, assistantId });
          setRecoveryPending(true);
        } else if (result.stopConfirmed !== false) savePendingTurn(currentId);
        setStopUnconfirmed(result.stopConfirmed === false);
        const completionPatch = resultPatch(result, t);
        publish(assistantId, completionPatch);
        setRetryNotice(null);
        const adoptsRoute =
          !incognito &&
          (opening || !session?.id) &&
          result.status === 'completed' &&
          queuedRef.current.length === 0;
        if (!incognito) {
          if (adoptsRoute) {
            const detail: SessionDetail = {
              id: currentId,
              title: openingTitle,
              mode,
              kind: mode,
              ...(projectId ? { projectId } : {}),
              ...(options.fork && session?.id ? { branchedFrom: { sessionId: session.id } } : {}),
              messages: patchMessages(
                [...history, makeAssistant(assistantId)],
                assistantId,
                completionPatch,
              ),
            };
            queryClient.setQueryData(['conversation', userId, currentId], detail);
          }
          void queryClient.invalidateQueries({ queryKey: ['sessions', userId] });
          void queryClient.invalidateQueries({ queryKey: ['conversation', userId, currentId] });
          if (mode === 'tutor')
            void queryClient.invalidateQueries({ queryKey: ['learning', 'knowledge'] });
        }
        if (
          opening &&
          !incognito &&
          !options.fork &&
          result.status === 'completed' &&
          openingTitle &&
          lastUser
        ) {
          void refineTitle(
            queryClient,
            userId,
            currentId,
            model.id,
            textOf(lastUser),
            openingTitle,
          );
        }
        if (adoptsRoute) {
          void navigate(`/chat/${encodeURIComponent(currentId)}`, {
            state: { adoptedFrom: conversationKey },
          });
        }
      } catch (err) {
        if (!mounted.current) return;
        if (preparation.signal.aborted) {
          if (!accepted) rollbackOpening();
          if (options.restoreDraft && !accepted) throw new MessageNotSentError();
          return;
        }
        stream?.paint.flush();
        const failure = err instanceof Error ? err.message : String(err);
        if (!accepted) {
          rollbackOpening();
          setError(failure);
          if (options.restoreDraft) throw new MessageNotSentError(failure);
        } else if (hasAssistant) publish(assistantId, { state: 'failed', failure });
        else {
          setError(failure);
          if (options.restoreDraft) throw new MessageNotSentError(failure);
        }
      } finally {
        stream?.paint.dispose();
        busy.current = false;
        if (preparing.current === preparation) preparing.current = null;
        if (active.current === controller) active.current = null;
        if (mounted.current) {
          setRunning(false);
          setStopping(false);
        }
      }
    },
    [
      customInstructions,
      recoveryPending,
      directive,
      incognito,
      learningMode,
      maxTokens,
      mode,
      model,
      navigate,
      reasoning,
      speed,
      temperature,
      projectId,
      publish,
      queryClient,
      session?.assistantId,
      session?.id,
      session?.title,
      streamHandlers,
      t,
      userId,
      conversationKey,
    ],
  );

  // Group alternatives under the same user turn, including older records
  // that store the parent's database ID rather than its client ID.
  const variantGroups = useMemo(() => {
    const groups = new Map<string, string[]>();
    const parentKeys = new Map<string, string>();
    let lastUserKey: string | undefined;
    for (const row of messages) {
      if (row.role === 'user') {
        lastUserKey = messageId(row);
        parentKeys.set(row.id, lastUserKey);
        parentKeys.set(lastUserKey, lastUserKey);
        continue;
      }
      if (row.role !== 'assistant') continue;
      const key =
        (row.parentId && (parentKeys.get(row.parentId) || row.parentId)) || lastUserKey || 'root';
      const list = groups.get(key) ?? [];
      list.push(messageId(row));
      groups.set(key, list);
    }
    return groups;
  }, [messages]);
  const visibleMessages = useMemo(() => {
    const hidden = new Set<string>();
    for (const [key, ids] of variantGroups) {
      if (ids.length <= 1) continue;
      const chosen =
        variantSelection[key] && ids.includes(variantSelection[key])
          ? variantSelection[key]
          : ids[ids.length - 1]!;
      for (const id of ids) if (id !== chosen) hidden.add(id);
    }
    return hidden.size ? messages.filter((row) => !hidden.has(messageId(row))) : messages;
  }, [messages, variantGroups, variantSelection]);
  const variantInfo = useMemo(() => {
    const info = new Map<string, VariantInfo>();
    for (const [key, ids] of variantGroups) {
      if (ids.length <= 1) continue;
      ids.forEach((id, index) =>
        info.set(id, { index: index + 1, total: ids.length, parentKey: key }),
      );
    }
    return info;
  }, [variantGroups]);
  const switchVariant = useCallback(
    (parentKey: string, direction: 1 | -1) => {
      const ids = variantGroups.get(parentKey);
      if (!ids?.length) return;
      const current =
        variantSelection[parentKey] && ids.includes(variantSelection[parentKey])
          ? variantSelection[parentKey]
          : ids[ids.length - 1]!;
      const next = ids[(ids.indexOf(current) + direction + ids.length) % ids.length]!;
      setVariantSelection((state) => ({ ...state, [parentKey]: next }));
    },
    [variantGroups, variantSelection],
  );

  const append = useCallback(
    async (message: AppendMessage, editing: boolean) => {
      const at = message.parentId
        ? visibleMessages.findIndex((row) => messageId(row) === message.parentId)
        : -1;
      const history = editing ? visibleMessages.slice(0, at + 1) : visibleMessages;
      const text = message.content
        .flatMap((part) => (part.type === 'text' ? [part.text] : []))
        .join('\n');
      const files = [
        ...visibleMessages.flatMap((row) => row.attachments ?? []),
        ...uploadedFiles.current.values(),
      ];
      const attached = (message.attachments ?? []).flatMap((attachment) => {
        const file = files.find((stored) => (stored.fileId || stored.id) === attachment.id);
        return file ? [file] : [];
      });
      if (!editing && attached.length) setProgress(new Map());
      const connectors = editing ? [] : selectedConnectors;
      const clearSelection = () => {
        if (connectors.length)
          setSelectedConnectors((items) => (items === connectors ? [] : items));
      };
      if (!editing && (busy.current || running)) {
        /* Follow-ups while the model is streaming queue in order rather than
         dropping the stream or each other: the head leaves once the live
         turn finishes. */
        const item: QueuedPrompt = {
          id: crypto.randomUUID(),
          text,
          directive,
          attachments: attached,
          connectors,
        };
        queuedRef.current = [...queuedRef.current, item];
        setQueued(queuedRef.current);
        clearSelection();
        return;
      }
      const id = crypto.randomUUID();
      await start(
        [
          ...history,
          {
            id,
            clientId: id,
            role: 'user',
            rawText: text,
            attachments: attached,
            createdAt: new Date().toISOString(),
          },
        ],
        {
          fork: editing && Boolean(sessionId.current),
          keepTranscript: !editing,
          restoreDraft: true,
          connectors,
          onAccepted: clearSelection,
        },
      );
    },
    [visibleMessages, running, start, selectedConnectors, directive],
  );

  const removeQueued = useCallback((id: string) => {
    queuedRef.current = queuedRef.current.filter((item) => item.id !== id);
    setQueued(queuedRef.current);
  }, []);

  const clearQueued = useCallback(() => {
    if (!queuedRef.current.length) return;
    queuedRef.current = [];
    setQueued([]);
  }, []);

  const mergeConnectors = useCallback((items: readonly ComposeConnector[]) => {
    setSelectedConnectors((current) => {
      const known = new Set(current.map((item) => item.id));
      const additions = items.filter((item) => !known.has(item.id));
      return additions.length ? [...current, ...additions] : current;
    });
  }, []);

  /* Drain the queued prompts once the live turn settles. The effect re-reads
   * `messages`, so each follow-up is sent against the completed transcript
   * rather than the stale closure of the turn that just finished. */
  useEffect(() => {
    if (running || busy.current || queuePaused || recoveryPending) return;
    const next = queuedRef.current[0];
    if (!next) return;
    queuedRef.current = queuedRef.current.slice(1);
    setQueued(queuedRef.current);
    const id = crypto.randomUUID();
    void start(
      [
        ...visibleMessages,
        {
          id,
          clientId: id,
          role: 'user',
          rawText: next.text,
          attachments: next.attachments,
          createdAt: new Date().toISOString(),
        },
      ],
      { connectors: next.connectors, directive: next.directive, keepTranscript: true },
    );
  }, [running, visibleMessages, start, queuePaused, recoveryPending]);

  const reload = useCallback(
    async (parentId: string | null) => {
      const index = visibleMessages.findIndex((row) => messageId(row) === parentId);
      if (index === -1) return;
      const next = visibleMessages[index + 1];
      // Only the last reply can be regenerated without changing the context
      // of later messages. Historical regeneration explicitly opens a fork.
      const latestReply = next?.role === 'assistant' && next === visibleMessages.at(-1);
      const state = next && messageState(next);
      const incomplete = state === 'failed' || state === 'cancelled';
      if (next?.role === 'assistant' && !canRegenerateReply(next)) return;
      // Keep an existing partial answer as a version instead of clearing it
      // just because another attempt was started.
      const continueFailed = latestReply && incomplete && next && !textOf(next).trim();
      await start(visibleMessages.slice(0, index + 1), {
        fork: !latestReply && Boolean(sessionId.current),
        keepTranscript: latestReply,
        selectVariantFor: latestReply ? messageId(visibleMessages[index]!) : undefined,
        assistantId: continueFailed ? messageId(next) : undefined,
        directive:
          next && isWritingReply(messageId(next))
            ? t(writingInstruction)
            : isWritingDirective(directive)
              ? null
              : directive,
      });
    },
    [visibleMessages, start, directive, t],
  );

  /* Branch from a message forks the conversation at that row into a new
     session — the legacy client's branchFromMessage contract. Re-explain
     additionally sends the pedagogical follow-up as the branch's first turn;
     a plain branch lands on the new session so the user can continue freely. */
  const branchAt = useCallback(
    async (targetId: string, opts: { reExplain?: boolean } = {}) => {
      if (incognito || !sessionId.current || busy.current) return;
      const index = visibleMessages.findIndex((row) => messageId(row) === targetId);
      if (index === -1) return;
      const history = visibleMessages.slice(0, index + 1);
      const branchPoint = messageId(history.at(-1)!);
      if (opts.reExplain) {
        const prompt: StoredMessage = {
          id: crypto.randomUUID(),
          clientId: crypto.randomUUID(),
          role: 'user',
          rawText: REEXPLAIN_PROMPT,
          createdAt: new Date().toISOString(),
        };
        await start([...history, prompt], { fork: true, branchClientId: branchPoint });
        return;
      }
      const last = history.at(-1)!;
      const newId = crypto.randomUUID();
      const title = `${
        session?.title ||
        openingSubject(textOf(last)) ||
        last.attachments?.[0]?.name ||
        t({ en: 'Untitled conversation', zh: '未命名对话' })
      } (branch)`;
      const saved = await api<{ id: string }>('/api/v2/sessions', {
        method: 'POST',
        body: JSON.stringify({
          id: newId,
          title,
          mode,
          kind: mode,
          phase: 'chat',
          projectId,
          branchedFrom: { sessionId: sessionId.current, clientId: branchPoint },
          messages: forkMessageRows(history),
        }),
      });
      void queryClient.invalidateQueries({ queryKey: ['sessions', userId] });
      void navigate(`/chat/${encodeURIComponent(saved.id)}`);
    },
    [
      incognito,
      visibleMessages,
      start,
      session?.title,
      mode,
      projectId,
      queryClient,
      userId,
      navigate,
      t,
    ],
  );

  /* Delete removes the row locally first, then mirrors it on the server. A
     failed call restores the snapshot so a reload cannot resurrect it. */
  const deleteMessage = useCallback(
    async (targetId: string) => {
      const previous = messagesRef.current;
      const row = previous.find((message) => messageId(message) === targetId);
      if (!row) return;
      const next = previous.filter((message) => messageId(message) !== targetId);
      messagesRef.current = next;
      setMessages(next);
      const sid = sessionId.current;
      if (incognito || !sid) return;
      try {
        await api(
          `/api/v2/messages/${encodeURIComponent(messageId(row))}?sessionId=${encodeURIComponent(sid)}`,
          { method: 'DELETE' },
        );
      } catch (err) {
        messagesRef.current = previous;
        setMessages(previous);
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [incognito],
  );

  const cancel = useCallback(async () => {
    const controller = active.current;
    const current = recovery.current;
    if (controller || current) {
      setQueuePaused(true);
      setStopping(true);
      setRetryNotice(null);
    }
    if (controller) {
      controller.stop();
      await controller.result;
    } else if (current && !current.stopping) {
      current.paint.flush();
      current.paint.dispose();
      current.stopping = interruptChatTurn(current.pending.turnId, { fetch: apiResponse })
        .then(() => true, () => false);
      current.abort.abort();
      await current.stopping;
    } else if (!current) {
      preparing.current?.abort();
    }
  }, []);

  const reconnect = useCallback((assistantId: string) => {
    const id = sessionId.current;
    if (!id || busy.current || pendingTurn(id)?.assistantId !== assistantId) return;
    setRecoveryAttempt((attempt) => attempt + 1);
  }, []);

  const runtime = useExternalStoreRuntime({
    messages: visibleMessages,
    convertMessage: toThreadMessage,
    isRunning: running,
    isSendDisabled: !model || offline || recoveryPending,
    hasEarlier: Boolean(cursor),
    onLoadEarlier: loadEarlier,
    onNew: (message) => append(message, false),
    onEdit: (message) => append(message, true),
    onReload: reload,
    onCancel: cancel,
    adapters: { attachments },
  });

  const saveFeedback = useCallback(
    async (id: string, rating: 'up' | 'down' | 'none') => {
      const conversationId = sessionId.current;
      if (!conversationId || incognito) throw new Error('No saved conversation');
      await api(
        `/api/v2/messages/${encodeURIComponent(id)}/feedback?sessionId=${encodeURIComponent(conversationId)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ rating }),
        },
      );
      const change = { feedback: rating === 'none' ? null : rating };
      setMessages((rows) => patchMessages(rows, id, change));
      queryClient.setQueryData<SessionDetail>(
        conversationQuery(userId, conversationId).queryKey,
        (detail) => detail && { ...detail, messages: patchMessages(detail.messages, id, change) },
      );
    },
    [incognito, queryClient, userId],
  );

  async function addLibraryFile(file: StoredAttachment) {
    const id = file.fileId || file.id;
    if (incognito) return false;
    const composer = runtime.thread.composer.getState();
    if (
      composer.attachments.some((item) => item.id === id) ||
      composer.submission?.attachments.some((item) => item.id === id)
    )
      return true;
    uploadedFiles.current.set(id, file);
    try {
      await runtime.thread.composer.addAttachment(toAttachment(file));
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  return {
    uploads: { progress, files: uploadedFiles.current },
    runtime,
    visibleMessages,
    running,
    stopping,
    stopUnconfirmed,
    reconnect,
    mode,
    learningMode,
    setLearningMode,
    error,
    addLibraryFile,
    queued,
    queuePaused,
    resumeQueued: () => setQueuePaused(false),
    removeQueued,
    clearQueued,
    mergeConnectors,
    messages,
    hasEarlier: Boolean(cursor),
    loadAllEarlier,
    activeSessionId,
    retryNotice,
    speedFallback,
    offline,
    variantInfo,
    switchVariant,
    selectedConnectors,
    toggleConnector,
    replaceConnector,
    removeConnector,
    branchAt,
    deleteMessage,
    saveFeedback,
  };
}

/* Register-only voice snippets for the non-default tone presets. The
   settings surface persists the choice under `socrates-tone`; these texts
   are the consumer. "default" adds nothing so the server voice stands. */
const TONE_VOICE: Record<string, string> = {
  friendly:
    'Speak warmly and approachably, like a knowledgeable friend. Use plain language and analogies where they help; never condescend.',
  efficient:
    'Be direct and efficient: answer the question at hand with minimal preamble and no filler.',
  professional:
    'Write in a formal, precise register with exact terminology. Separate verified facts from inference and state material uncertainty.',
  candid:
    'Be candid and straightforward with no flattery or unnecessary pleasantries. Say plainly when the user is wrong or the answer is unknown.',
};

function applyTurnInstructions(
  history: StoredMessage[],
  instructions?: string | null,
  modeDirective?: string | null,
  connectors?: readonly ComposeConnector[],
) {
  const messages = buildProviderHistory(history);
  let language: string | null = null;
  let tone: string | null = null;
  try {
    language = localStorage.getItem('socrates-reply-language');
    tone = localStorage.getItem('socrates-tone');
  } catch {
    // empty-catch: intentional — an unavailable preference defaults to following the user's input.
  }
  const directives = [
    modeDirective?.trim() || undefined,
    instructions?.trim(),
    tone ? TONE_VOICE[tone] : undefined,
    language === 'zh' ? 'Respond in Chinese.' : language === 'en' ? 'Respond in English.' : null,
  ].filter(Boolean);
  const widgetContext = widgetContextInstruction();
  return [
    ...(directives.length
      ? [{ role: 'system', content: `[User custom instructions]\n${directives.join('\n')}` }]
      : []),
    // The server freezes initialization for an existing conversation. Put the
    // app preference in the supported ephemeral turn suffix so switching or
    // removing an app affects exactly one request, including queued turns.
    ...(connectors?.length
      ? [{ role: 'system', content: `[Current turn instructions]\nUse my connected app context when relevant to this request: ${connectors.map(({ name }) => name).join(', ')}.` }]
      : []),
    ...(widgetContext ? [{ role: 'system', content: widgetContext }] : []),
    ...messages.slice(-99),
  ];
}
