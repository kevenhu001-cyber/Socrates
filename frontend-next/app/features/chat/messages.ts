import type { ExamData } from '@socrates/contracts';
import { publicAnswerOutline } from '@socrates/core/thinkingModel';
import { createToolMarkupFilter } from '@socrates/core/turnRuntimeText';
import type { AttachmentAdapter, CompleteAttachment, ThreadMessageLike } from '@assistant-ui/react';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { api, ApiError } from '../../lib/api';
import type { Localized } from '../../lib/language';
import { executionResultOf, isCodeExecutionTool } from './executionResult';
import type { ChatRequestMessage } from './transport';
import { verifiedCitationRanges, type CitationPart, type TurnEvidenceView } from './citations';

export interface StoredAttachment {
  id: string;
  fileId?: string;
  name: string;
  kind: string;
  mime: string;
  size: number;
  dataUrl?: string;
}

/** One `render_intelligent_ui` surface, as the server persists it in
 *  `turn_runtime.uiSurfaces`. `nodes` is the raw document; the shared core
 *  parser validates and normalizes it. */
export interface UiSurface {
  id: string;
  toolCallId: string;
  phase: 'pending' | 'committed' | 'aborted' | string;
  textOffset?: number;
  origin?: 'inline' | 'tool' | string;
  nodes: unknown[];
}

export interface TurnActivityView {
  id?: string;
  toolCallId?: string;
  toolName?: string;
  kind?: string;
  phase?: string;
  startedAt?: number;
  endedAt?: number;
  text?: string;
  summarySource?: 'answer' | 'activity';
}

export interface TurnRuntimeView extends TurnEvidenceView {
  turnId?: string;
  lifecycle?: string;
  durationMs?: number;
  activities?: TurnActivityView[];
  uiSurfaces?: UiSurface[];
}

export interface StoredMessage {
  id: string;
  clientId?: string | null;
  role: string;
  parentId?: string | null;
  rawText?: string | null;
  content?: string | null;
  /** Formatted-HTML answer payload (`entry.html` on the wire). Carried
   *  separately from text so an HTML-only answer renders as a sandboxed
   *  document instead of an empty bubble. */
  html?: string | null;
  reasoningContent?: string | null;
  reasoningActive?: boolean;
  summary?: string | null;
  attachments?: StoredAttachment[] | null;
  toolCalls?: unknown[] | null;
  turnRuntime?: TurnRuntimeView | null;
  createdAt?: string;
  state?: 'working' | 'failed' | 'cancelled';
  failure?: string;
  feedback?: 'up' | 'down' | null;
}

export interface HistoryCursor {
  id: string;
  createdAt: string;
}

export interface SessionDetail {
  id: string;
  title?: string;
  topic?: string;
  kind?: string;
  examData?: ExamData;
  mode?: 'chat' | 'tutor';
  projectId?: string;
  assistantId?: string;
  branchedFrom?: { sessionId?: string };
  messages: StoredMessage[];
  messagesPage?: { cursor?: HistoryCursor | null; total?: number };
}

export function textOf(message: StoredMessage) {
  const text = message.rawText ?? message.content ?? '';
  if (message.role !== 'assistant' || !/dsml/i.test(text)) return text;
  const filter = createToolMarkupFilter();
  return filter.push(text) + filter.finish();
}

export function messageId(message: StoredMessage) {
  return message.clientId || message.id;
}

// Provider tool IDs need only be unique within a turn (e.g. call_0).
export const stepKey = (id: string, toolCallId: string) => JSON.stringify([id, toolCallId]);

/** Live status wins while replacing a previous reply. Saved messages use the
 * same turn runtime lifecycle as the streaming transport. */
export function messageState(message: StoredMessage): StoredMessage['state'] {
  if (message.state) return message.state;
  if (message.turnRuntime?.lifecycle === 'failed') return 'failed';
  if (message.turnRuntime?.lifecycle === 'stopped') return 'cancelled';
  return undefined;
}

// Narrow on purpose: retries start a new generation. Unknown or potentially
// mutating tools must not normalize an uncertain outcome into a blind replay.
const retrySafeTools = new Set([
  'web_search',
  'web_fetch',
  'arxiv_search',
  'image_search',
  'read_attachment',
  'read_tool_result',
  'search_connectors',
  'get_connector_spec',
  'get_ui_contract',
  'render_intelligent_ui',
  'patch_intelligent_ui',
  'cite_sources',
]);

export function canRetryIncompleteTurn(message: StoredMessage) {
  return (
    (message.toolCalls ?? []).every((call) => {
      const { name, tool, toolName } = record(call);
      const key = name ?? tool ?? toolName;
      return typeof key === 'string' && retrySafeTools.has(key);
    }) &&
    (message.turnRuntime?.activities ?? []).every(
      (entry) => entry.kind !== 'tool' || retrySafeTools.has(entry.toolName ?? ''),
    )
  );
}

export function isVisibleMessage(message: StoredMessage) {
  return message.role === 'assistant' || message.role === 'user';
}

export function fileUrl(fileId: string) {
  return `/api/v2/files/${encodeURIComponent(fileId)}/raw`;
}

export function toAttachment(file: StoredAttachment): CompleteAttachment {
  const image = file.kind === 'image' && file.dataUrl?.startsWith('data:image/');
  const contents =
    image && file.dataUrl
      ? [{ type: 'image' as const, image: file.dataUrl, filename: file.name }]
      : file.fileId
        ? [
            {
              type: 'file' as const,
              data: fileUrl(file.fileId),
              filename: file.name,
              mimeType: file.mime,
            },
          ]
        : [];
  return {
    id: file.fileId || file.id,
    type: file.kind,
    name: file.name,
    contentType: file.mime,
    content: contents,
    status: { type: 'complete' },
  };
}

export type UploadProgress =
  | { state: 'uploading' }
  | { state: 'uploaded' }
  | { state: 'failed'; error: string; retryable: boolean };

export function createAttachmentAdapter(
  files: Map<string, StoredAttachment>,
  sessionId: string | undefined,
  ephemeral: boolean,
  t: (text: Localized) => string,
  report: (id: string, result?: UploadProgress) => void,
): AttachmentAdapter {
  /* Picked files upload immediately, matching the chat-demo reference: the
     card shows a live uploading state from selection instead of going quiet
     until send. send() reuses the in-flight upload rather than posting twice. */
  const pendingUploads = new Map<
    string,
    {
      controller: AbortController;
      state: 'running' | 'failed' | 'done';
      upload: Promise<CompleteAttachment>;
    }
  >();
  const upload = (pending: { id: string; file: File }, signal?: AbortSignal) => {
    const form = new FormData();
    form.append('file', pending.file);
    if (sessionId) form.append('sessionId', sessionId);
    return api<{ id: string; name: string; kind: string; mimeType: string; size: number }>(
      '/api/v2/files',
      { method: 'POST', body: form, signal },
    ).then(
      (result) => {
        const file = {
          id: result.id,
          fileId: result.id,
          name: result.name,
          kind: result.kind,
          mime: result.mimeType,
          size: result.size,
        };
        files.set(file.id, file);
        report(pending.id, { state: 'uploaded' });
        return toAttachment(file);
      },
      (cause: unknown) => {
        if (signal?.aborted) throw cause;
        const status = cause instanceof ApiError ? cause.status : 0;
        let error = t({ en: 'Upload failed', zh: '上传失败' });
        if (status === 413) error = t({ en: 'Upload limit exceeded', zh: '超出上传限制' });
        else if (status === 400 || status === 415 || status === 422)
          error = t({ en: 'File not accepted', zh: '不支持此文件' });
        else if (status === 429) error = t({ en: 'Try again later', zh: '操作频繁，请稍后重试' });
        else if (status === 401 || status === 403)
          error = t({ en: 'Sign in again to upload', zh: '请重新登录后上传' });
        else if (status >= 500) error = t({ en: 'Server unavailable', zh: '服务器暂时不可用' });
        else if (cause instanceof TypeError) error = t({ en: 'Network error', zh: '网络连接失败' });
        report(pending.id, {
          state: 'failed',
          error,
          retryable: ![400, 413, 415, 422].includes(status),
        });
        throw new Error(error);
      },
    );
  };
  return {
    // assistant-ui uses a single star for all MIME types, including library attachments.
    accept: '*',
    add: async ({ file }) => {
      if (ephemeral)
        throw new Error(
          t({ en: 'Attachments are off in incognito.', zh: '隐秘聊天中不可用附件。' }),
        );
      if (file.size > 25 * 1024 * 1024)
        throw new Error(
          t({
            en: file.name + ' exceeds the 25 MB limit.',
            zh: file.name + ' 超过 25 MB 上限。',
          }),
        );
      if (['text/html', 'application/xhtml+xml', 'image/svg+xml'].includes(file.type)) {
        throw new Error(
          t({ en: 'Unsupported file type: ' + file.name, zh: '不支持此文件格式：' + file.name }),
        );
      }
      const pending = { id: crypto.randomUUID(), file };
      const controller = new AbortController();
      const entry: {
        controller: AbortController;
        state: 'running' | 'failed' | 'done';
        upload: Promise<CompleteAttachment>;
      } = {
        controller,
        state: 'running',
        upload: upload(pending, controller.signal),
      };
      entry.upload.then(
        () => {
          entry.state = 'done';
        },
        () => {
          entry.state = 'failed';
        },
      );
      pendingUploads.set(pending.id, entry);
      report(pending.id, { state: 'uploading' });
      return {
        id: pending.id,
        file,
        type: file.type.startsWith('image/') ? 'image' : 'file',
        name: file.name,
        status: { type: 'requires-action', reason: 'composer-send' },
      };
    },
    send: async (pending, options) => {
      const running = pendingUploads.get(pending.id);
      if (running) {
        if (running.state === 'running' || running.state === 'done') return running.upload;
        pendingUploads.delete(pending.id); // earlier pick-time upload failed: send retries it
      }
      const controller = new AbortController();
      options?.signal?.addEventListener('abort', () => controller.abort());
      return upload(pending, controller.signal);
    },
    // A completed upload also belongs to the Library. Removing its composer chip
    // must not delete that durable resource, but an in-flight upload can stop.
    remove: async (pending) => {
      const running = pendingUploads.get(pending.id);
      if (running?.state === 'running') running.controller.abort();
      pendingUploads.delete(pending.id);
      report(pending.id);
    },
  };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function toolId(value: unknown) {
  const tool = record(value);
  return String(
    tool.id ??
      tool.toolCallId ??
      tool.callId ??
      tool.tool_use_id ??
      tool.executionId ??
      tool.name ??
      '',
  );
}

export function isSearchTool(name: unknown) {
  return name === 'web_search' || name === 'arxiv_search';
}

const markdownBlocks = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

/** A tool belongs after the Markdown block the model was writing. Splitting
 * at the raw character offset can break a code fence, list, table or equation. */
function toolPlacement(text: string, calls: unknown[]) {
  const offsets = calls.map((item) => {
    const { textOffset } = record(item);
    return typeof textOffset === 'number' &&
      Number.isInteger(textOffset) &&
      textOffset > 0 &&
      textOffset <= text.length
      ? textOffset
      : 0;
  });
  if (offsets.every((offset) => offset === 0 || offset === text.length)) return offsets;

  // A common turn has a plain progress sentence, then tools, then a long
  // Markdown answer. Once a blank line separates the sentence, the growing
  // answer cannot change its boundary. Keep the parser for structured
  // prefixes, ambiguous offsets and possible link/footnote definitions.
  const last = offsets.reduce((end, offset) => Math.max(end, offset), 0);
  if (
    offsets.every(
      (offset) =>
        !offset || (/[。！？.!?]/.test(text[offset - 1]!) && text.startsWith('\n\n', offset)),
    ) &&
    !text.includes('[') &&
    /^[\p{L}\p{N}][\p{L}\p{N} \n，。：！？、,.!?]*$/u.test(text.slice(0, last)) &&
    !text.slice(0, last).includes('\n    ')
  )
    return offsets;

  const blocks = markdownBlocks.parse(text).children;
  // Separate Markdown parts can't share link or footnote definitions.
  if (blocks.some((block) => block.type === 'definition' || block.type === 'footnoteDefinition')) {
    return offsets.map(() => 0);
  }
  const boundaries = blocks.map((block) => block.position?.start.offset ?? 0);
  return offsets.map((offset) => {
    if (!offset) return 0;
    // Providers often resume directly after a progress sentence. Preserve
    // that boundary even if Markdown sees one paragraph across both hops.
    if (/[。！？.!?]\s*$/.test(text.slice(0, offset))) {
      const paragraph = blocks.find(
        (block) =>
          block.type === 'paragraph' &&
          (block.position?.start.offset ?? 0) < offset &&
          (block.position?.end.offset ?? 0) >= offset,
      );
      if (
        paragraph?.type === 'paragraph' &&
        paragraph.children.some(
          (child) =>
            child.type === 'text' &&
            (child.position?.start.offset ?? 0) < offset &&
            (child.position?.end.offset ?? 0) >= offset,
        )
      )
        return offset;
    }
    return boundaries.find((start) => start >= offset) ?? text.length;
  });
}

export type TurnObservationPart = {
  type: 'data';
  name: 'turn-activity';
  id: string;
  data: {
    kind: 'reasoning' | 'synthesis';
    phase: string;
    summary?: string;
    summarySource?: 'answer' | 'activity';
    durationMs?: number;
  };
};

/** Place each public observation before the next tool we can actually render.
 * A trailing observation remains in the turn when generation finishes.
 * Provider scratch work is only a presence signal for older streams. */
function turnObservations(message: StoredMessage, visibleTools: Set<string>) {
  const beforeTool = new Map<string, TurnObservationPart[]>();
  const activities = message.turnRuntime?.activities ?? [];
  const initial: TurnObservationPart[] = [];
  let pending: TurnObservationPart[] = [];
  const messageStatus = messageState(message);
  const settled =
    messageStatus === 'working'
      ? 'running'
      : messageStatus === 'cancelled'
        ? 'stopped'
        : messageStatus === 'failed'
          ? 'failed'
          : 'done';
  const activityId = (entry: TurnActivityView, index: number) => 'activity:' + (entry.id || index);
  const knownReasoning = activities.some(
    (entry) =>
      entry.kind === 'reasoning' || (entry.kind === 'reasoning_summary' && entry.text?.trim()),
  );

  // The terminal retrospective can repeat, shorten or replace a richer
  // activity with a generic count. Use it only on older, activity-less turns.
  const hasSummary = activities.some(
    (entry) => entry.kind === 'reasoning_summary' && entry.text?.trim(),
  );
  const retrospective = !hasSummary ? message.summary?.trim() : undefined;
  const generic =
    /^(?:Analysis complete|已完成分析|Ran \d+ tool actions?.*|执行了 \d+ 项工具操作.*)$/i;
  const answered =
    settled === 'done' && !hasSummary && (!retrospective || generic.test(retrospective));
  const prose = answered ? textOf(message).trim() : '';
  const outline =
    prose &&
    (message.reasoningContent?.trim() ||
      knownReasoning ||
      (!visibleTools.size && prose.length > 80))
      ? publicAnswerOutline(prose)
      : '';
  // Don't manufacture a trailing step that only repeats a short tool reply.
  const derived =
    outline && (outline !== prose || (!retrospective && !visibleTools.size)) ? outline : '';
  const completionSummary = derived || retrospective;
  if (
    completionSummary ||
    (!knownReasoning &&
      !visibleTools.size &&
      (message.reasoningActive || message.reasoningContent?.trim()))
  ) {
    initial.push({
      type: 'data',
      name: 'turn-activity',
      id: 'activity:reasoning',
      data: {
        kind: 'reasoning',
        phase:
          settled === 'running' && (visibleTools.size || textOf(message).trim()) ? 'done' : settled,
        summary: completionSummary,
        ...(derived && { summarySource: 'answer' as const }),
      },
    });
  }

  /* Consecutive thought intervals are one stage of work. Without this a turn
     that thinks between tools, or after its prose, prints a column of
     near-identical rows that each say nothing on their own. */
  const pushObservation = (observation: TurnObservationPart) => {
    const last = pending[pending.length - 1];
    if (
      last &&
      !last.data.summary?.trim() &&
      !observation.data.summary?.trim() &&
      last.data.kind === 'reasoning' &&
      observation.data.kind === 'reasoning' &&
      last.data.phase === 'done' &&
      observation.data.phase === 'done'
    ) {
      const total = (last.data.durationMs ?? 0) + (observation.data.durationMs ?? 0);
      pending[pending.length - 1] = {
        ...last,
        data: { ...last.data, durationMs: total > 0 ? total : undefined },
      };
      return;
    }
    pending.push(observation);
  };

  activities.forEach((entry, index) => {
    if (entry.kind === 'tool' && entry.toolCallId && visibleTools.has(entry.toolCallId)) {
      if (pending.length) beforeTool.set(entry.toolCallId, pending);
      pending = [];
      return;
    }
    const summary = entry.kind === 'reasoning_summary' ? entry.text?.trim() : undefined;
    if (entry.kind !== 'reasoning' && entry.kind !== 'synthesis' && !summary) return;
    const next = activities[index + 1];
    if (entry.kind === 'reasoning' && next?.kind === 'reasoning_summary' && next.text?.trim())
      return;
    const previous = activities[index - 1];
    const timed = summary && previous?.kind === 'reasoning' ? previous : entry;
    const duration = (timed.endedAt ?? 0) - (timed.startedAt ?? 0);
    const phase = entry.phase === 'running' ? settled : (entry.phase ?? 'done');
    // Brief internal hand-offs convey nothing the answer or its tools don't show.
    // Keep meaningful public summaries and explicit failed/stopped observations.
    if (phase === 'done' && !summary && (entry.kind === 'synthesis' || duration < 1000)) return;
    // A synthesis marker between tools is not a separate live stage worth flashing.
    if (phase === 'running' && entry.kind === 'synthesis') return;
    const observation: TurnObservationPart = {
      type: 'data',
      name: 'turn-activity',
      id: activityId(timed, timed === entry ? index : index - 1),
      data: {
        kind: entry.kind === 'synthesis' ? 'synthesis' : 'reasoning',
        phase,
        summary,
        ...(summary && entry.summarySource ? { summarySource: entry.summarySource } : {}),
        durationMs: timed.startedAt != null && duration > 0 ? duration : undefined,
      },
    };
    // Keep public summaries together, including those delivered after the
    // last tool. A user can inspect them without reopening a tool group.
    if (summary) initial.push(observation);
    else pushObservation(observation);
  });

  if (!visibleTools.size) {
    initial.push(...pending);
    pending = [];
  }
  return { initial, beforeTool, trailing: pending };
}

export function toThreadMessage(message: StoredMessage): ThreadMessageLike {
  const id = messageId(message);
  const messageStatus = messageState(message);
  // Stored tool and citation offsets refer to the original text. Filter
  // after slicing, sharing state across tool boundaries.
  const text = message.rawText ?? message.content ?? '';
  const createdAt = message.createdAt ? new Date(message.createdAt) : undefined;
  if (message.role === 'user') {
    return {
      id,
      createdAt,
      role: 'user',
      content: text,
      attachments: message.attachments?.map(toAttachment),
    };
  }
  const content: Array<Exclude<ThreadMessageLike['content'], string>[number]> = [];
  const verified = verifiedCitationRanges(message.turnRuntime);
  const citationParts: CitationPart[] = [];
  const filter = /dsml/i.test(text) ? createToolMarkupFilter() : undefined;
  /* Inline single-pass surfaces (ADR 0031): the server parsed a ```sui fence
     in the prose into a live surface anchored at the fence's text offset. The
     fence source must not render again as a code block — strip its span from
     the visible prose. Aborted surfaces keep the source visible as fallback. */
  const inlineStripSpans: Array<[number, number]> = [];
  for (const surface of message.turnRuntime?.uiSurfaces ?? []) {
    if (surface.phase === 'aborted') continue;
    const start = surface.textOffset;
    if (!start || start >= text.length) continue;
    if (!/^```(?:sui|socrates-ui)[ \t]*\r?\n/.test(text.slice(start, start + 48))) continue;
    const bodyStart = start + text.slice(start).indexOf('\n') + 1;
    const closeRe = /^```[ \t]*\r?$/gm;
    closeRe.lastIndex = bodyStart;
    const closeMatch = closeRe.exec(text);
    const end = closeMatch ? closeRe.lastIndex + (text[closeRe.lastIndex] === '\n' ? 1 : 0) : text.length;
    inlineStripSpans.push([start, end]);
  }
  inlineStripSpans.sort((a, b) => a[0] - b[0]);
  const stripInlineFences = (start: number, end: number) => {
    if (!inlineStripSpans.length) return { value: text.slice(start, end), stripped: false };
    let value = '';
    let cursor = start;
    let stripped = false;
    for (const [spanStart, spanEnd] of inlineStripSpans) {
      if (spanEnd <= start || spanStart >= end) continue;
      if (spanStart > cursor) value += text.slice(cursor, Math.min(spanStart, end));
      cursor = Math.max(cursor, Math.min(spanEnd, end));
      stripped = true;
    }
    if (cursor < end) value += text.slice(cursor, end);
    return { value, stripped };
  };
  const appendText = (start: number, end: number) => {
    const slice = stripInlineFences(start, end);
    const raw = slice.value;
    const part = filter ? filter.push(raw) + (end === text.length ? filter.finish() : '') : raw;
    if (!part.trim()) return;
    content.push({ type: 'text', text: part });
    // Stripped spans shift every later offset; dropping the citation for a
    // segment that lost a fence beats anchoring it to the wrong words.
    if (verified.length && raw === part && !slice.stripped) {
      const ranges = verified
        .filter((claim) => claim.start >= start && claim.end <= end)
        .map((claim) => ({ ...claim, start: claim.start - start, end: claim.end - start }));
      if (ranges.length) citationParts.push({ text: part, ranges });
    }
  };
  // This tool annotates the prose itself. Do not print its arguments or
  // duplicate its output as an execution row.
  const calls = (message.toolCalls ?? []).filter((item) => {
    const tool = record(item);
    return (tool.name ?? tool.tool ?? tool.toolName) !== 'cite_sources';
  });
  // A reconnect may supply a validated surface without the original tool_use.
  // Keep a slot through commit and replay, but never restore an abandoned draft.
  if (message.turnRuntime?.uiSurfaces?.length) {
    const known = new Set(calls.map(toolId));
    for (const surface of message.turnRuntime.uiSurfaces) {
      const committed = surface.phase === 'committed';
      const preview = messageStatus === 'working' && surface.phase === 'streaming';
      if (
        (!committed && !preview) ||
        !surface.toolCallId ||
        !Array.isArray(surface.nodes) ||
        !surface.nodes.length ||
        known.has(surface.toolCallId)
      )
        continue;
      known.add(surface.toolCallId);
      calls.push({
        id: surface.toolCallId,
        name: 'render_intelligent_ui',
        textOffset: surface.textOffset,
        draft: preview,
        status: committed ? 'completed' : 'running',
      });
    }
  }
  const callIds = calls.map((item, index) => toolId(item) || `${id}-tool-${index}`);
  const observations = turnObservations(message, new Set(callIds));
  content.push(...observations.initial);
  const placements = toolPlacement(text, calls);
  const order = placements
    .map((offset, index) => ({ offset, index }))
    .sort((a, b) => a.offset - b.offset);
  let cursor = 0;
  for (const { offset, index } of order) {
    appendText(cursor, offset);
    cursor = offset;
    const item = calls[index];
    const tool = record(item);
    const callId = callIds[index]!;
    content.push(...(observations.beforeTool.get(callId) ?? []));
    let input = tool.draft
      ? { drawing: tool.drawing, exercise: tool.exercise }
      : (tool.input ?? tool.args);
    if (typeof input === 'string') {
      try {
        input = JSON.parse(input);
      } catch {
        input = { input };
      }
    }
    const name = tool.name ?? tool.tool ?? tool.toolName;
    if (
      messageStatus === 'working' &&
      (name === 'render_intelligent_ui' || name === 'render_visualization') &&
      tool.drawing &&
      !tool.ok &&
      tool.status !== 'completed'
    ) {
      input = { drawing: tool.drawing };
    }
    const stopped = tool.status === 'cancelled' || tool.status === 'stopped';
    const isError =
      !stopped && (tool.isError === true || tool.ok === false || tool.status === 'failed');
    let result = tool.output ?? tool.result;
    if (isCodeExecutionTool(name)) result = executionResultOf(tool, result, isError);
    // Both the server's SSE and saved sessions put public page data in
    // results, alongside the long provider-facing output string.
    if (isSearchTool(name) && (Array.isArray(tool.results) || isError)) {
      if (Array.isArray(tool.results) && tool.results.length) result = { results: tool.results };
      else if (isError)
        result = tool.userMessage || tool.errorText || tool.detail || tool.error || result;
      else if (result == null && (tool.ok === true || tool.status === 'completed')) result = [];
    }
    if (result === undefined && (tool.ok === true || tool.status === 'completed')) result = null;
    content.push({
      type: 'tool-call',
      toolCallId: callId,
      toolName: typeof name === 'string' ? name : 'Tool',
      argsText: JSON.stringify(input ?? {}),
      result,
      isError,
    });
  }
  if (cursor < text.length) appendText(cursor, text.length);
  /* Thought intervals that trail the finished prose report work the reader
     can no longer act on — the answer is already final. A public summary, a
     failure or a user-requested stop still belongs to the turn. */
  const answered = !messageStatus && text.trim().length > 0;
  content.push(
    ...(answered
      ? observations.trailing.filter(
          (part) =>
            Boolean(part.data.summary?.trim()) ||
            part.data.phase === 'failed' ||
            part.data.phase === 'stopped',
        )
      : observations.trailing),
  );
  const status =
    messageStatus === 'working'
      ? { type: 'running' as const }
      : messageStatus === 'failed'
        ? { type: 'incomplete' as const, reason: 'error' as const }
        : messageStatus === 'cancelled'
          ? { type: 'incomplete' as const, reason: 'cancelled' as const }
          : { type: 'complete' as const, reason: 'stop' as const };
  const custom: Record<string, unknown> = {};
  // assistant-ui supplies a synthetic Date for records missing one.
  if (createdAt && Number.isFinite(createdAt.getTime())) custom.authoredAt = createdAt.getTime();
  const unambiguous = citationParts.filter(
    ({ text: part }) =>
      content.filter((entry) => entry.type === 'text' && entry.text === part).length === 1,
  );
  if (unambiguous.length) custom.citationParts = unambiguous;
  if (message.feedback === 'up' || message.feedback === 'down') custom.feedback = message.feedback;
  /* reasoningContent stays server-side: private chain-of-thought is never
     rendered — the UI shows public reasoning summaries only. */
  if (messageStatus === 'failed' && message.failure) custom.failure = message.failure;
  if (
    (messageStatus === 'failed' || messageStatus === 'cancelled') &&
    !canRetryIncompleteTurn(message)
  )
    custom.retryUnsafe = true;
  if (filter?.detected) {
    custom.filteredToolMarkup = !content.some(
      (entry) => entry.type === 'text' && entry.text.trim(),
    );
  } else if (typeof message.html === 'string' && isFormattedHtmlAnswer(message.html, text))
    custom.html = message.html;
  return {
    id,
    role: 'assistant',
    createdAt,
    content,
    status,
    ...(Object.keys(custom).length ? { metadata: { custom } } : {}),
  };
}

/** The `html` column stores sanitized plain text for ordinary turns, so a
 *  non-empty value is not proof of a formatted-HTML answer — treating it as
 *  one rendered every markdown reply inside a sandboxed frame. A real HTML
 *  answer is a serialized document: after dropping code fences/spans (an
 *  ```html example inside prose is still prose), it opens with a block-level
 *  tag rather than text. */
const FORMATTED_HTML_OPEN =
  /^<(?:!doctype|html|head|body|header|footer|main|nav|section|article|aside|div|p|h[1-6]|ul|ol|li|dl|dt|dd|table|thead|tbody|tfoot|tr|td|th|caption|colgroup|col|blockquote|pre|figure|figcaption|details|summary|form|fieldset|legend|label|input|button|select|textarea|option|svg|canvas|video|audio|source|track|picture|template|dialog|menu)\b/i;

/** Scaffolded tutor documents keep dead `<div class="…-slot">` placeholders
 *  that the legacy widget runtime hydrated; sandboxed they render as an
 *  empty panel. They are scaffold markup, not a formatted document — the
 *  raw_text path re-renders them as native learning cards. */
const SCAFFOLD_SLOT =
  /class="(?:quiz|example|practice|definition|step|flashcard|derivation|proof|theorem|key-point)-slot"/i;

function isFormattedHtmlAnswer(html: string, plainText: string) {
  if (SCAFFOLD_SLOT.test(html)) return false;
  const head = html
    .replace(/(```|~~~)[\s\S]*?(?:\1|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .trimStart();
  if (!FORMATTED_HTML_OPEN.test(head)) return false;
  /* Some producers wrap an ordinary reply in a single <p>. When the tag-
     stripped payload is byte-identical to the text part, the markdown
     already shows the same words — a card would only duplicate it. Real
     formatted answers always differ (KaTeX, quiz slots, rendered markup). */
  const visible = htmlToText(html)
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
  return !visible || visible !== plainText.replace(/\s+/g, ' ').trim();
}

/** Plain-text stand-in for an HTML-only row when history is replayed to the
 *  provider: tags stripped, entities left raw (the model reads intent, and
 *  the original row still renders as HTML for the user). */
function htmlToText(html: string) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildProviderHistory(messages: StoredMessage[]): ChatRequestMessage[] {
  return messages
    .filter(isVisibleMessage)
    .slice(-100)
    .map((message) => {
      const rawText =
        textOf(message) ||
        (!message.rawText && !message.content && typeof message.html === 'string'
          ? htmlToText(message.html)
          : '');
      const pointers = (message.attachments ?? []).flatMap((file) =>
        file.fileId
          ? [
              `[Attached file: "${file.name.replace(/[\r\n"]/g, ' ')}" (${file.mime}, ${file.size} bytes) — fileId: ${file.fileId}. Call read_attachment with this fileId to read its contents.]`,
            ]
          : [],
      );
      return {
        role: message.role,
        clientId: messageId(message),
        rawText,
        content: [rawText, ...pointers].filter(Boolean).join('\n\n'),
        attachments: message.attachments,
      };
    })
    .filter(
      (entry) => entry.role !== 'assistant' || entry.content.trim() || entry.attachments?.length,
    );
}
