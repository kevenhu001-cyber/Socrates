import { useExternalStoreRuntime, type AppendMessage } from '@assistant-ui/react';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, apiResponse } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { useAccount } from '../auth/session';
import { buildProviderHistory, createAttachmentAdapter, isVisibleMessage, messageId, textOf, toolId, toAttachment, toThreadMessage, type HistoryCursor, type SessionDetail, type StoredAttachment, type StoredMessage } from './messages';
import { type Model, useChatOptions } from './models';
import { createChatStream, interruptChatTurn, resumeChatTurn, type ChatStreamController, type ChatStreamHandlers, type ChatStreamResult } from './transport';

type Pending = { turnId: string; assistantId: string };
type QueuedPrompt = { text: string; attachments: StoredAttachment[] };

function pendingTurn(sessionId: string): Pending | null {
  try {
    const data = sessionStorage.getItem(`socrates-next-turn:${sessionId}`);
    if (!data) return null;
    const parsed: Pending = JSON.parse(data);
    return typeof parsed.turnId === 'string' && typeof parsed.assistantId === 'string' ? parsed : null;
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
    // The durable turn remains on the server when the browser blocks storage.
  }
}

function makeAssistant(id: string): StoredMessage {
  return { id, clientId: id, role: 'assistant', rawText: '', state: 'working', createdAt: new Date().toISOString() };
}

function resultPatch(result: ChatStreamResult): Partial<StoredMessage> {
  return {
    rawText: result.text,
    reasoningContent: result.reasoning,
    summary: result.summary,
    ...(result.toolCalls.length ? { toolCalls: result.toolCalls } : {}),
    state: result.status === 'completed' ? undefined : result.status,
  };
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
  session, userId, model, projectId,
}: {
  session?: SessionDetail;
  userId: string;
  model?: Model;
  projectId?: string;
}) {
  const t = useLanguage();
  const customInstructions = useAccount().data?.customInstructions;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [messages, setMessages] = useState(() => session?.messages.filter(isVisibleMessage) ?? []);
  const [cursor, setCursor] = useState(session?.messagesPage?.cursor ?? null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [queued, setQueued] = useState<QueuedPrompt | null>(null);
  const queuedRef = useRef<QueuedPrompt | null>(null);
  const [learningMode, setLearningMode] = useState<string | null>(null);
  const selectedMode = useChatOptions((store) => store.mode);
  const reasoning = useChatOptions((store) => store.reasoning);
  const mode = session?.mode ?? selectedMode;
  const active = useRef<ChatStreamController | null>(null);
  const preparing = useRef<AbortController | null>(null);
  const recovery = useRef<{ abort: AbortController; pending: Pending } | null>(null);
  const busy = useRef(false);
  const mounted = useRef(false);
  const sessionId = useRef(session?.id);
  const uploadedFiles = useRef(new Map<string, StoredAttachment>());
  const attachments = useMemo(() => createAttachmentAdapter(uploadedFiles.current, session?.id), [session?.id]);

  const publish = useCallback((id: string, change: Partial<StoredMessage>) => {
    setMessages((previous) => previous.map((message) =>
      messageId(message) === id ? { ...message, ...change } : message,
    ));
  }, []);

  const streamHandlers = useCallback((id: string): ChatStreamHandlers => {
    const tools = new Map<string, Record<string, unknown>>();
    function tool(value: unknown) {
      if (Array.isArray(value)) {
        value.forEach(tool);
        return;
      }
      if (!value || typeof value !== 'object') return;
      const key = toolId(value);
      if (!key) return;
      tools.set(key, { ...tools.get(key), ...value });
      publish(id, { toolCalls: [...tools.values()] });
    }
    return {
      onDelta: (_delta, rawText) => publish(id, { rawText }),
      onReasoning: (_delta, reasoningContent) => publish(id, { reasoningContent }),
      onTurnSummary: ({ summary }) => publish(id, { summary }),
      onToolUse: tool,
      onToolProgress: tool,
      onToolResult: tool,
    };
  }, [publish]);

  useEffect(() => {
    mounted.current = true;
    const id = session?.id;
    const pending = id ? pendingTurn(id) : null;
    if (id && pending) {
      const abort = new AbortController();
      recovery.current = { abort, pending };
      busy.current = true;
      setRunning(true);
      setMessages((previous) => previous.some((message) => messageId(message) === pending.assistantId)
        ? previous : [...previous, makeAssistant(pending.assistantId)]);
      void resumeChatTurn(pending.turnId, {
        ...streamHandlers(pending.assistantId), signal: abort.signal, fetch: apiResponse,
      }).then((result) => {
        if (abort.signal.aborted) return;
        publish(pending.assistantId, resultPatch(result));
        if (result.error) setError(result.error.message);
        savePendingTurn(id);
      }).catch((err: unknown) => {
        if (!abort.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      }).finally(() => {
        if (recovery.current?.abort !== abort) return;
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
      previousRecovery?.abort.abort();
    };
  }, [session?.id, publish, streamHandlers]);

  const loadEarlier = useCallback(async () => {
    if (!session?.id || !cursor) return;
    const query = new URLSearchParams({ before: cursor.createdAt, beforeId: cursor.id, limit: '40' });
    try {
      const page = await api<{ messages: StoredMessage[]; cursor: HistoryCursor | null }>(
        `/api/v2/sessions/${encodeURIComponent(session.id)}/messages?${query}`,
      );
      setMessages((current) => {
        const ids = new Set(current.map(messageId));
        return [...page.messages.filter((message) => isVisibleMessage(message) && !ids.has(messageId(message))), ...current];
      });
      setCursor(page.cursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [cursor, session?.id]);

  const start = useCallback(async (history: StoredMessage[], options: { fork?: boolean; assistantId?: string } = {}) => {
    if (!model || busy.current || !history.length) return;
    busy.current = true;
    setRunning(true);
    setError('');
    const assistantId = options.assistantId || crypto.randomUUID();
    const lastUser = history.at(-1);
    let id = sessionId.current;
    const newId = crypto.randomUUID();
    const opening = !id || options.fork;
    let controller: ChatStreamController | undefined;
    const preparation = new AbortController();
    preparing.current = preparation;
    try {
      if (opening) {
        // The server's session fork is durable and uses the same contract as
        // the existing app. Only persist rows explicitly included in the fork.
        const title = session?.title || textOf(lastUser!).trim().slice(0, 100) ||
          lastUser?.attachments?.[0]?.name || t({ en: 'Untitled conversation', zh: '未命名对话' });
        const saved = await api<{ id: string }>('/api/v2/sessions', {
          method: 'POST',
          signal: preparation.signal,
          body: JSON.stringify({
            id: newId, title, mode, kind: mode, phase: 'chat', projectId,
            ...(options.fork && id ? {
              branchedFrom: { sessionId: id, clientId: messageId(lastUser!) },
              messages: history.map((message) => ({
                role: message.role, clientId: messageId(message), rawText: textOf(message),
                content: textOf(message), type: message.role, reasoningContent: message.reasoningContent,
                summary: message.summary, attachments: message.attachments, toolCalls: message.toolCalls,
              })),
            } : {}),
          }),
        });
        id = saved.id;
        if (!options.fork) sessionId.current = id;
        void queryClient.invalidateQueries({ queryKey: ['sessions', userId] });
      }
      if (!id || !mounted.current || preparation.signal.aborted) return;
      const currentId = id;
      setMessages([...history, makeAssistant(assistantId)]);
      controller = createChatStream({
        messages: applyTurnInstructions(history, customInstructions),
        sessionId: currentId,
        ragSessionId: currentId,
        projectId,
        assistantId: session?.assistantId || undefined,
        providerId: model.id,
        mode,
        reasoning_effort: reasoning === 'auto' ? undefined : reasoning,
        learningMode: mode === 'tutor' ? learningMode ?? undefined : undefined,
        clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }, {
        fetch: apiResponse,
        clientTurn: {
          assistantClientId: assistantId,
          userClientId: lastUser && messageId(lastUser),
          input: { text: lastUser ? textOf(lastUser) : '' },
        },
        ...streamHandlers(assistantId),
        onTurnBound: (turnId) => savePendingTurn(currentId, { turnId, assistantId }),
      });
      active.current = controller;
      const result = await controller.result;
      if (!mounted.current || active.current !== controller) return;
      if (!result.error?.retryable) savePendingTurn(currentId);
      publish(assistantId, resultPatch(result));
      if (result.error) setError(result.error.message);
      void queryClient.invalidateQueries({ queryKey: ['sessions', userId] });
      void queryClient.invalidateQueries({ queryKey: ['conversation', userId, currentId] });
      if (opening && result.status === 'completed') void navigate(`/chat/${encodeURIComponent(currentId)}`);
    } catch (err) {
      if (mounted.current && !preparation.signal.aborted) {
        setError(err instanceof Error ? err.message : String(err));
        publish(assistantId, { state: 'failed' });
      }
    } finally {
      busy.current = false;
      if (preparing.current === preparation) preparing.current = null;
      if (active.current === controller) active.current = null;
      if (mounted.current) setRunning(false);
    }
  }, [customInstructions, learningMode, mode, model, navigate, reasoning, projectId, publish, queryClient, session?.assistantId, session?.title, streamHandlers, t, userId]);

  const append = useCallback(async (message: AppendMessage, editing: boolean) => {
    const at = message.parentId ? messages.findIndex((row) => messageId(row) === message.parentId) : -1;
    const history = editing ? messages.slice(0, at + 1) : messages;
    const text = message.content.flatMap((part) => part.type === 'text' ? [part.text] : []).join('\n');
    const files = [
      ...messages.flatMap((row) => row.attachments ?? []),
      ...uploadedFiles.current.values(),
    ];
    const attached = (message.attachments ?? []).flatMap((attachment) => {
      const file = files.find((stored) => (stored.fileId || stored.id) === attachment.id);
      return file ? [file] : [];
    });
    if (!editing && (busy.current || running)) {
      /* A follow-up while the model is streaming is queued, not dropped and
         not a stream abort: it leaves once the live turn finishes. */
      queuedRef.current = { text, attachments: attached };
      setQueued(queuedRef.current);
      return;
    }
    const id = crypto.randomUUID();
    await start([...history, { id, clientId: id, role: 'user', rawText: text, attachments: attached, createdAt: new Date().toISOString() }], {
      fork: editing && Boolean(sessionId.current),
    });
  }, [messages, running, start]);

  const cancelQueued = useCallback(() => {
    queuedRef.current = null;
    setQueued(null);
  }, []);

  /* Drain the queued prompt once the live turn settles. The effect re-reads
   * `messages`, so the follow-up is sent against the completed transcript
   * rather than the stale closure of the turn that just finished. */
  useEffect(() => {
    if (running || busy.current) return;
    const next = queuedRef.current;
    if (!next) return;
    queuedRef.current = null;
    setQueued(null);
    const id = crypto.randomUUID();
    void start([...messages, { id, clientId: id, role: 'user', rawText: next.text, attachments: next.attachments, createdAt: new Date().toISOString() }]);
  }, [running, messages, start]);

  const reload = useCallback(async (parentId: string | null) => {
    const index = messages.findIndex((row) => messageId(row) === parentId);
    if (index === -1) return;
    const next = messages[index + 1];
    const continueFailed = next?.state === 'failed' || next?.state === 'cancelled';
    await start(messages.slice(0, index + 1), {
      fork: !continueFailed && Boolean(sessionId.current),
      assistantId: continueFailed ? messageId(next) : undefined,
    });
  }, [messages, start]);

  const cancel = useCallback(async () => {
    if (active.current) active.current.stop();
    else preparing.current?.abort();
    const current = recovery.current;
    if (current && session?.id) {
      current.abort.abort();
      savePendingTurn(session.id);
      publish(current.pending.assistantId, { state: 'cancelled' });
      try {
        await interruptChatTurn(current.pending.turnId, { fetch: apiResponse });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
  }, [publish, session?.id]);

  const runtime = useExternalStoreRuntime({
    messages,
    convertMessage: toThreadMessage,
    isRunning: running,
    isSendDisabled: !model,
    hasEarlier: Boolean(cursor),
    onLoadEarlier: loadEarlier,
    onNew: (message) => append(message, false),
    onEdit: (message) => append(message, true),
    onReload: reload,
    onCancel: cancel,
    adapters: { attachments },
  });

  async function addLibraryFile(file: StoredAttachment) {
    uploadedFiles.current.set(file.fileId || file.id, file);
    try {
      await runtime.thread.composer.addAttachment(toAttachment(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return { runtime, mode, learningMode, setLearningMode, error, addLibraryFile, queued, cancelQueued };
}

function applyTurnInstructions(history: StoredMessage[], instructions?: string | null) {
  const messages = buildProviderHistory(history);
  let language: string | null = null;
  try {
    language = localStorage.getItem('socrates-reply-language');
  } catch {
    // An unavailable preference defaults to following the user's input.
  }
  const directives = [
    instructions?.trim(),
    language === 'zh' ? 'Respond in Chinese.' : language === 'en' ? 'Respond in English.' : null,
  ].filter(Boolean);
  return directives.length
    ? [{ role: 'system', content: `[User custom instructions]\n${directives.join('\n')}` }, ...messages.slice(-99)]
    : messages;
}
