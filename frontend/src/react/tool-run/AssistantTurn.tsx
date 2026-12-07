/**
 * One assistant answer, composed from public prose, tool runs, and turn status.
 * Parsing, prose caching, and streaming-tail decoration live in focused modules.
 */
import { TurnEvidence } from '../citations/TurnEvidence';
import { SummaryStep, TurnActivitySurface } from './TurnActivitySurface';
import { publicInlineSummaryPlacements } from './publicInlineSummaryPlacements';
import { ToolRunRow } from './ToolRunRow';
import { useMobileViewport } from '../sidebar-chrome/useMobileViewport';
import { deriveTurnPresentationState } from '../../chat/toolPresentation/turnActivityModel';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildTurnLayout,
  groupOutputCalls,
  runStartedAt,
  stripLegacyToolHtml,
  toolRunStateOf,
  type ToolCallRecord,
  type TurnSegment,
} from './toolRunModel.js';
import { ToolRunDisclosureProvider } from './ToolRunDisclosure';
import { TurnStatus } from './TurnStatus.js';
import { StreamCursor } from './StreamCursor';
import { TurnSegmentContent } from './TurnSegmentContent';
import { ToolRunAttachments } from './ToolRunAttachments';
import { preloadIntelligentUiBlock } from '../intelligent-ui/LazyIntelligentUiBlock';
import { useProseRenderer, useScaffoldTurnProse } from './proseRenderer';
import { useLocaleRefresh } from '../rn/WebUiTheme';
import { stripLegacyTerminalHtml } from './toolRunLegacyHtml';
import type { ChatMessage } from '../types/domain';

export interface AssistantTurnProps {
  message: ChatMessage;
  /** Stored HTML is only a compatibility source for old snapshots that do not
   * carry rawText. It is rendered inside the same turn surface, never as a
   * second message-body renderer. */
  html?: string;
  /** Share / replay: no Retry affordance. */
  readOnly?: boolean;
  /** Paint public prose with the streaming renderer and split the live tail. */
  live?: boolean;
}

function lastTextIndex(segments: TurnSegment[]): number {
  for (let index = segments.length - 1; index >= 0; index--) {
    if (segments[index].kind === 'text') return index;
  }
  return -1;
}

function segmentKey(segment: Exclude<TurnSegment, { kind: 'tool' | 'group' }>): string {
  // Text ranges never overlap, so the source offset alone names a prose run.
  // Folding in the array index re-keyed (and remounted, dropping the streamed
  // block DOM) every later prose run whenever a row or group was inserted
  // ahead of it, e.g. a deferred tool row mounting when the turn settles.
  if (segment.kind === 'text') return 'text-' + segment.start;
  /* Think ranges never overlap, so their source offset is stable too. */
  return 'think-' + segment.start;
}

function callsForMessage(
  stored: ChatMessage['toolCalls'],
  surfaces: NonNullable<ChatMessage['turnRuntime']>['uiSurfaces'] | undefined,
  rawTextLength: number,
  live: boolean,
): ToolCallRecord[] {
  const storedCalls = Array.isArray(stored) ? (stored as ToolCallRecord[]) : [];
  if (!surfaces?.length) return storedCalls;
  const calls = storedCalls.map((call) => {
    const uiSurface = surfaces.find((surface) => surface.toolCallId === call.id);
    return uiSurface
      ? {
          ...call,
          textOffset: live ? Math.min(uiSurface.textOffset, rawTextLength) : uiSurface.textOffset,
          _run: call._run,
          uiSurface,
        }
      : call;
  });
  for (const surface of surfaces) {
    if (surface.phase === 'aborted' || calls.some((call) => call.id === surface.toolCallId))
      continue;
    calls.push({
      id: surface.toolCallId,
      name: 'render_intelligent_ui',
      // The event's offset counts upstream text, which can be ahead of playback.
      textOffset: live ? Math.min(surface.textOffset, rawTextLength) : surface.textOffset,
      status: surface.phase === 'committed' ? 'completed' : 'running',
      uiSurface: surface,
    });
  }
  return calls;
}

function useTurnCalls(
  message: ChatMessage,
  rawTextLength: number,
  isLive: boolean,
): ToolCallRecord[] {
  const storedCalls = message.toolCalls;
  const surfaces = message.turnRuntime?.uiSurfaces;
  // Only surface offsets depend on playback; normal completed tool records
  // should not be recreated every time the assistant types another word.
  const surfaceOffset =
    isLive && surfaces?.length
      ? Math.min(
          rawTextLength,
          surfaces.reduce((max, surface) => Math.max(max, surface.textOffset), 0),
        )
      : 0;
  return useMemo(
    () => callsForMessage(storedCalls, surfaces, surfaceOffset, isLive),
    [storedCalls, surfaces, surfaceOffset, isLive],
  );
}

function storedProseFor(rawText: string, html: string, segments: TurnSegment[]): string {
  if (rawText.trim() || !html.trim()) return '';
  return segments.some((segment) => segment.kind === 'tool' || segment.kind === 'group')
    ? stripLegacyToolHtml(html)
    : html;
}

function hasRunningToolRow(segments: TurnSegment[]): boolean {
  return segments.some((segment) =>
    segment.kind === 'group'
      ? segment.running.length > 0
      : segment.kind === 'tool' && ['running', 'awaiting'].includes(toolRunStateOf(segment.call)),
  );
}

function hasAnswerText(segments: TurnSegment[], storedProse: string): boolean {
  return (
    segments.some((segment) => segment.kind === 'text' && segment.text.trim().length > 0) ||
    Boolean(storedProse.trim())
  );
}

function TurnSegmentsView({
  segments,
  message,
  growingIndex,
  calls,
  readOnly,
  prose,
  inlineProgress,
  live,
  onSourceReadingChange,
  activeToolId,
  summaryPlacements,
}: {
  segments: TurnSegment[];
  message: ChatMessage;
  growingIndex: number;
  calls: ToolCallRecord[];
  readOnly?: boolean;
  prose: ReturnType<typeof useProseRenderer>;
  inlineProgress: boolean;
  live: boolean;
  onSourceReadingChange: (reading: boolean) => void;
  activeToolId?: string;
  summaryPlacements: ReturnType<typeof publicInlineSummaryPlacements>;
}): React.ReactElement {
  // A single most recent execution may show its sources while the reader
  // waits. Fresh prose or a newer call takes the space back.
  let sourcePreviewId: string | undefined;
  if (inlineProgress && summaryPlacements.tail.length === 0) {
    for (let index = segments.length - 1; index >= 0; index--) {
      const segment = segments[index];
      if (segment.kind === 'think' || (segment.kind === 'text' && !segment.text.trim())) continue;
      if (segment.kind === 'tool') sourcePreviewId = segment.call.id;
      if (segment.kind === 'group') {
        const members = groupOutputCalls(segment);
        sourcePreviewId = members[members.length - 1]?.id;
      }
      break;
    }
    if (activeToolId && activeToolId !== sourcePreviewId) sourcePreviewId = undefined;
  }
  return (
    <>
      {segments.flatMap((segment, index) => {
        if (segment.kind === 'group' || segment.kind === 'tool') {
          const members = segment.kind === 'group' ? groupOutputCalls(segment) : [segment.call];
          // Parallel tools can join a group after its first output has mounted.
          // Keep attachments keyed by call at the transcript level across regrouping.
          return members.flatMap((call) => [
            ...(inlineProgress
              ? [
                  ...(summaryPlacements.beforeTool.get(call.id) || []).map((step) => (
                    <SummaryStep key={`summary-${step.id}`} step={step} inline />
                  )),
                  <ToolRunRow
                    key={`live-tool-${call.id}`}
                    call={call}
                    live={live}
                    inlineActive={live && call.id === activeToolId}
                    onSourceReadingChange={onSourceReadingChange}
                    allowSourcePreview={call.id === sourcePreviewId}
                  />,
                ]
              : []),
            <ToolRunAttachments
              key={`output-${call.id}`}
              call={call}
              tools={call.name === 'render_intelligent_ui' ? calls : undefined}
              answerText={call.name === 'image_search' ? message.rawText : undefined}
              readOnly={readOnly}
            />,
          ]);
        }
        return (
          <TurnSegmentContent
            key={segmentKey(segment)}
            segment={segment}
            turnRuntime={message.turnRuntime}
            index={index}
            growingIndex={growingIndex}
            tools={calls}
            readOnly={readOnly}
            prose={prose}
          />
        );
      })}
      {inlineProgress
        ? summaryPlacements.tail.map((step) => (
            <SummaryStep key={`summary-${step.id}`} step={step} inline />
          ))
        : []}
    </>
  );
}

function TurnIndicators({
  presentation,
  status,
  messageId,
  readOnly,
  isLive,
  hasRunningRow,
  playbackState,
}: {
  presentation: ReturnType<typeof deriveTurnPresentationState>;
  status: ReturnType<typeof deriveTurnPresentationState>['status'];
  messageId: string;
  readOnly?: boolean;
  isLive: boolean;
  hasRunningRow: boolean;
  playbackState?: string;
}): React.ReactElement {
  const showStatus = Boolean(status && ['error', 'stopped'].includes(status.phase));
  return (
    <>
      {showStatus && status ? (
        <TurnStatus status={status} messageId={messageId} readOnly={readOnly} />
      ) : null}
      <StreamCursor
        state={playbackState}
        mode={
          presentation.showCursor
            ? 'visible'
            : !isLive && !status && !hasRunningRow
              ? 'exit'
              : 'hidden'
        }
      />
    </>
  );
}

function settledProseFor(
  status: ReturnType<typeof deriveTurnPresentationState>['status'],
  prose: string,
): string {
  return status && ['error', 'stopped'].includes(status.phase)
    ? stripLegacyTerminalHtml(prose)
    : prose;
}

export function AssistantTurn({ message, html, readOnly, live }: AssistantTurnProps) {
  /* Tool rows, group labels and the activity caption are localized at render
     time; a language switch must repaint the already-rendered answer too. */
  useLocaleRefresh();
  const phone = useMobileViewport();
  const rawText = typeof message.rawText === 'string' ? message.rawText : '';
  const isLive = Boolean(live);
  const calls = useTurnCalls(message, rawText.length, isLive);
  const preparingRichOutput =
    isLive &&
    !readOnly &&
    calls.some(
      (call) => call.name === 'render_intelligent_ui' && toolRunStateOf(call) === 'running',
    );
  useEffect(() => {
    if (preparingRichOutput) preloadIntelligentUiBlock();
  }, [preparingRichOutput]);
  const storedHtml = typeof html === 'string' ? html : '';

  /* Tool-call states ride on the message snapshot (see above); the layout is
     pure, so it only needs recomputing when the row or its liveness flips. */
  const segments = useMemo(
    () =>
      buildTurnLayout(rawText, calls, {
        inlineThink: false,
        deferOpenParagraph: isLive,
        restoredFromHistory: Boolean(message.restoredFromHistory),
      }),
    [rawText, calls, isLive, message.restoredFromHistory],
  );
  const storedProse = storedProseFor(rawText, storedHtml, segments);
  // Keep the renderer and its block cache for the lifetime of a streamed turn.
  // Finishing only changes chrome; it must not repaint prose with another parser.
  const streamedRef = useRef(isLive);
  if (isLive) streamedRef.current = true;
  const turnProse = useProseRenderer(streamedRef.current);
  const prose = useScaffoldTurnProse(turnProse, rawText);
  const textIdx = lastTextIndex(segments);
  const growingIndex = isLive
    ? textIdx !== -1
      ? textIdx
      : segments.findIndex((s) => s.kind === 'think')
    : -1;
  const hasRunningRow = hasRunningToolRow(segments);
  const hasAnswerProse = hasAnswerText(segments, storedProse);
  const hasSettledTool = calls.some((c) => toolRunStateOf(c) === 'done');
  // The collapsed activity header represents the most recently started
  // active call, not whichever running call happened to appear first.
  const activeTool = calls.reduce<ToolCallRecord | undefined>((latest, call) => {
    const state = toolRunStateOf(call);
    if (state !== 'awaiting' && state !== 'running') return latest;
    if (!latest || runStartedAt(call) >= runStartedAt(latest)) return call;
    return latest;
  }, undefined);
  const presentation = deriveTurnPresentationState(message, {
    live: isLive,
    answerStarted: hasAnswerProse,
    hasRunningRow,
    hasSettledTool,
    activeTool,
  });
  // An explicitly inspected timeline belongs to the reader. Do not move
  // that disclosure out of the header when the first prose arrives on a
  // phone, or regroup its focused rows when playback finishes.
  const [inspectedLiveActivity, setInspectedLiveActivity] = useState(false);
  // If playback ends while a reader is on a source, archiving would remove
  // their focused link. Fold when they leave that row, not on a timer.
  const [readingInlineSource, setReadingInlineSource] = useState(false);
  const inlineProgress =
    phone && (isLive || readingInlineSource) && hasAnswerProse && !inspectedLiveActivity;
  const summaryPlacements = useMemo(
    () =>
      publicInlineSummaryPlacements(presentation.activities, presentation.publicSummary, segments),
    [presentation.activities, presentation.publicSummary, segments],
  );
  const activeToolPlaced =
    inlineProgress &&
    activeTool !== undefined &&
    segments.some((segment) =>
      segment.kind === 'group'
        ? groupOutputCalls(segment).some((call) => call.id === activeTool.id)
        : segment.kind === 'tool' && segment.call.id === activeTool.id,
    );
  const renderTailStatus =
    inlineProgress &&
    !activeToolPlaced &&
    presentation.activityLive &&
    presentation.activityStatus?.phase !== 'answering';
  const activity = (
    <TurnActivitySurface
      activities={presentation.activities}
      publicSummary={presentation.publicSummary}
      isLive={presentation.activityLive}
      status={presentation.activityStatus}
      activityStartedAt={presentation.activityStartedAt}
      reasoningDurationSec={presentation.reasoningDurationSec}
      statusLabel={presentation.activityLabel}
      answerStarted={hasAnswerProse}
      activeTool={activeTool}
      calls={calls}
      statusOnly={inlineProgress}
      groupSettledTools={!isLive && !inspectedLiveActivity}
      onInspect={isLive ? () => setInspectedLiveActivity(true) : undefined}
      compactArchive={phone && !isLive}
    />
  );
  const liveStatus = presentation.status;
  const legacyHtml = settledProseFor(liveStatus, storedProse);
  const messageId = String(message.clientId || message.id || '');

  return (
    <ToolRunDisclosureProvider>
      <TurnEvidence runtime={message.turnRuntime} text={rawText} entryId={messageId}>
        {!inlineProgress ? activity : null}
        {legacyHtml ? (
          <div
            className="tool-run-prose is-settled"
            data-prose-last="true"
            dangerouslySetInnerHTML={{ __html: legacyHtml }}
          />
        ) : null}
        <TurnSegmentsView
          segments={segments}
          message={message}
          growingIndex={growingIndex}
          calls={calls}
          readOnly={readOnly}
          prose={prose}
          inlineProgress={inlineProgress}
          live={isLive}
          onSourceReadingChange={setReadingInlineSource}
          activeToolId={activeTool?.id}
          summaryPlacements={summaryPlacements}
        />
        {renderTailStatus ? activity : null}
        <TurnIndicators
          presentation={presentation}
          status={liveStatus}
          messageId={messageId}
          readOnly={readOnly}
          isLive={isLive}
          hasRunningRow={hasRunningRow}
          playbackState={message._playbackState}
        />
      </TurnEvidence>
    </ToolRunDisclosureProvider>
  );
}

export default AssistantTurn;
