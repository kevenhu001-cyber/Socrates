import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  ThinkingSurface,
  activityTimeline,
  publicSummariesOf,
  stepsWithFallback,
  type ThinkingStep,
} from '@socrates/ui/turn';
import type { TurnActivityEntry } from '@socrates/contracts';
import type { TurnActivityStatus } from '../../chat/toolPresentation/turnActivityModel';
import { i18n } from '../../ui/legacyI18n.ts';
import {
  clip,
  liveToolParts,
  tf,
  toolRunLabel,
} from '../../chat/toolPresentation/toolPresentationModel';
import {
  retainDisclosureLeadingSpace,
  stabilizeDisclosure,
} from '../message-list/disclosureScroll';
import { useLocaleRefresh, WebUiTheme } from '../rn/WebUiTheme';
import { MathText } from '../rn/useInlineMath';
import { Icon } from '../icons/Icon';
import { ActivitySpinner } from './ActivitySpinner';
import { useLoadingFeedbackDelay } from '../ui/page/useLoadingFeedbackDelay';
import { ThinkingSpark } from './ThinkingSpark';
import { ToolActivityIcon, toolActivitySites } from './ToolActivityIcon';
import { publicSearchLabel, ToolRunRow } from './ToolRunRow';
import { publicToolDetailOf } from './publicToolDetail';
import { ToolRunGroupRow } from './ToolRunGroupRow';
import { ToolRunDetail } from './ToolRunDetail';
import { ToolRunDisclosureBody } from './ToolRunDisclosure';
import { useElapsed } from './useElapsed';
import { runStartedAt, toolRunStateOf, type ToolCallRecord } from './toolRunModel';

export interface TurnActivitySurfaceProps {
  /** Only provider-approved public summaries, never raw reasoning. */
  publicSummary?: string;
  activities?: ReadonlyArray<TurnActivityEntry>;
  isLive?: boolean;
  reasoningDurationSec?: number;
  activityStartedAt?: number;
  statusLabel?: string;
  status?: TurnActivityStatus;
  answerStarted?: boolean;
  activeTool?: ToolCallRecord;
  calls: ReadonlyArray<ToolCallRecord>;
  /** A paragraph-safe live row is not ready yet. Show only its current status. */
  statusOnly?: boolean;
  compactArchive?: boolean;
  /** Only group a timeline that has not been inspected during playback. */
  groupSettledTools: boolean;
  onInspect?: () => void;
}

export function SummaryStep({ step, inline = false }: { step: ThinkingStep; inline?: boolean }) {
  // Keep math delimiters in the same MathText instance even if a formula
  // spans a blank line. Ordinary public prose gets compact paragraph rows.
  const summary = step.summary || '';
  const paragraphs =
    summary.includes('$') || summary.includes('\\(') || summary.includes('\\[')
      ? [summary]
      : summary.split(/\n[ \t]*\n+/).filter((paragraph) => paragraph.trim());
  return (
    <div
      className={`activity-summary-step${inline ? ' inline-public-summary' : ''}`}
      data-testid="thinking-step"
    >
      <Icon name="personalization" size={16} className="activity-step-glyph" />
      <div className="activity-summary-copy">
        {step.title ? (
          <div data-testid="thinking-step-title" className="activity-summary-title">
            <MathText text={step.title} />
          </div>
        ) : null}
        {paragraphs.map((paragraph, index) => (
          <div className="activity-summary-detail" key={index}>
            <span className="activity-step-bullet" aria-hidden="true" />
            <p className="thinking-step-summary">
              <MathText text={paragraph} />
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function activityLabel(
  props: TurnActivitySurfaceProps,
  settledSeconds: number,
  hasSummary: boolean,
  latestStep?: ThinkingStep,
  latestTool?: ToolCallRecord,
) {
  if (props.isLive) {
    if (
      !props.statusOnly &&
      props.status?.phase === 'thinking' &&
      hasSummary &&
      latestStep?.title?.trim()
    ) {
      return clip(latestStep.title.trim(), 72);
    }
    return props.statusOnly && props.status?.phase === 'thinking'
      ? i18n('think.thinking', 'Thinking…')
      : props.statusLabel || props.status?.label || i18n('think.thinking', 'Thinking…');
  }
  if (settledSeconds) {
    return tf('think.thoughtDuration', 'Thought for {sec}s', {
      sec: Math.max(1, Math.round(settledSeconds)),
    });
  }
  // A failed background tool can coexist with a useful answer. Don't label
  // the whole turn as failed; its exact error stays in the activity details.
  if (props.answerStarted && latestTool && toolRunStateOf(latestTool) === 'error') {
    return i18n('think.viewActivity', 'View activity');
  }
  if (latestTool) return toolRunLabel(latestTool, toolRunStateOf(latestTool)).text;
  if (hasSummary) {
    return i18n('think.reasoningSummary', 'Thinking summary');
  }
  if (latestStep) return i18n('think.complete', 'Finished thinking');
  if (props.calls.length)
    return tf(
      props.calls.length === 1 ? 'think.summaryToolTitle' : 'think.summaryToolsTitle',
      props.calls.length === 1 ? 'Used {n} tool' : 'Used {n} tools',
      { n: props.calls.length },
    );
  return i18n('think.complete', 'Finished thinking');
}

/** Render short bursts as individual rows and fold only large, settled runs.
 * Failed and active entries stay independently visible. */
function toolActivityRows(
  calls: ReadonlyArray<ToolCallRecord>,
  live: boolean,
  groupSettledTools: boolean,
  activeToolId?: string,
): ReactElement[] {
  const rows: ReactElement[] = [];
  let completedBurst: ToolCallRecord[] = [];

  const flushBurst = () => {
    if (!completedBurst.length) return;
    if (groupSettledTools && completedBurst.length >= 4) {
      rows.push(
        <ToolRunGroupRow
          key={`tool-group-${completedBurst[0].id}`}
          calls={completedBurst}
          live={live}
        />,
      );
    } else {
      for (const call of completedBurst) {
        rows.push(
          <ToolRunRow
            key={`tool-${call.id}`}
            call={call}
            live={live}
            active={call.id === activeToolId}
          />,
        );
      }
    }
    completedBurst = [];
  };

  for (const call of calls) {
    const canGroup = toolRunStateOf(call) === 'done';
    if (canGroup) {
      completedBurst.push(call);
      continue;
    }
    flushBurst();
    rows.push(
      <ToolRunRow
        key={`tool-${call.id}`}
        call={call}
        live={live}
        active={call.id === activeToolId}
      />,
    );
  }
  flushBurst();
  return rows;
}

function useActivityTimeline(
  activities: TurnActivitySurfaceProps['activities'],
  calls: TurnActivitySurfaceProps['calls'],
  publicSummary: TurnActivitySurfaceProps['publicSummary'],
) {
  const steps = useMemo(
    () => stepsWithFallback(publicSummariesOf(activities), publicSummary),
    [activities, publicSummary],
  );
  const reasoningLabel = i18n('think.observedReasoning', 'Model reasoning');
  const reasoningDone = i18n('think.observedReasoningDone', 'Reasoning finished');
  const timeline = useMemo(() => {
    const toolStarts = new Map<string, number>();
    for (const entry of activities || []) {
      if (entry.kind === 'tool' && entry.toolCallId && Number.isFinite(entry.startedAt)) {
        toolStarts.set(entry.toolCallId, entry.startedAt);
      }
    }
    const reasoningSteps = (activities || [])
      .filter((entry) => entry.kind === 'reasoning')
      .map((entry) => ({
        id: entry.id,
        title: entry.phase === 'done' ? reasoningDone : reasoningLabel,
        summary: '',
        phase: entry.phase,
        startedAt: entry.startedAt,
      }));
    return activityTimeline(
      steps.length ? steps : reasoningSteps,
      calls
        .filter((call) => call.id && call.name)
        .map((call) => ({
          id: call.id,
          startedAt: toolStarts.get(call.id) ?? (runStartedAt(call) || undefined),
          item: call,
        })),
    );
  }, [calls, activities, steps, reasoningLabel, reasoningDone]);
  return { steps, timeline };
}

function buildSurfaceCaption(
  props: TurnActivitySurfaceProps,
  settledSeconds: number,
  working: boolean,
  headerTool: ToolCallRecord | undefined,
  hasSummary: boolean,
  latestStep?: ThinkingStep,
  latestTool?: ToolCallRecord,
) {
  const searchLabel =
    headerTool && working
      ? publicSearchLabel(headerTool, toolRunStateOf(headerTool), publicToolDetailOf(headerTool))
      : '';
  if (searchLabel) return { label: searchLabel, labelContent: undefined };
  const liveParts = working ? liveToolParts(headerTool) : null;
  if (!liveParts) {
    return {
      label: activityLabel(props, settledSeconds, hasSummary, latestStep, latestTool),
      labelContent: undefined,
    };
  }
  const label = liveParts.target
    ? `${liveParts.verb} ${clip(liveParts.target, 72)}`
    : liveParts.verb;
  const labelContent = (
    <>
      <span className="activity-caption-verb">{liveParts.verb}</span>
      {liveParts.target ? (
        <>
          {' '}
          <span className="activity-caption-target">{liveParts.target}</span>
        </>
      ) : null}
    </>
  );
  return { label, labelContent };
}

function activityPhaseKind(
  live: boolean,
  status: TurnActivityStatus | undefined,
  latestTool: ToolCallRecord | undefined,
  latestStep: ThinkingStep | undefined,
): string {
  if (live) return status?.phase || 'working';
  if (latestTool) return 'tool';
  return latestStep ? 'thinking' : 'complete';
}

/** Status and details are part of their own transcript turn. There is no overlay. */
export function TurnActivitySurface(props: TurnActivitySurfaceProps) {
  const { activities, calls, activeTool, status } = props;
  const bodyId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [disclosure, setDisclosure] = useState(false);
  useLocaleRefresh();
  const { steps, timeline } = useActivityTimeline(activities, calls, props.publicSummary);
  const hasSummary = steps.length > 0;
  const expandable = !props.statusOnly && timeline.length > 0;
  const open = expandable && disclosure;
  const releaseLeadingSpace = useRef<(() => void) | null>(null);
  const cancelDisclosureMotion = useRef<(() => void) | null>(null);
  useEffect(() => {
    return () => {
      cancelDisclosureMotion.current?.();
      cancelDisclosureMotion.current = null;
      releaseLeadingSpace.current?.();
      releaseLeadingSpace.current = null;
    };
  }, [expandable]);

  const toggleDisclosure = (next: boolean) => {
    const region = root.current;
    const trigger = region?.querySelector<HTMLButtonElement>('button[aria-controls]');
    cancelDisclosureMotion.current?.();
    if (region && trigger) {
      if (next && !releaseLeadingSpace.current) {
        releaseLeadingSpace.current = retainDisclosureLeadingSpace(trigger);
      }
      cancelDisclosureMotion.current = stabilizeDisclosure(
        region,
        trigger,
        next
          ? undefined
          : () => {
              releaseLeadingSpace.current?.();
              releaseLeadingSpace.current = null;
            },
      );
    }
    setDisclosure(next);
  };
  const latestEntry = timeline[timeline.length - 1];
  const latestStep = latestEntry?.kind === 'step' ? latestEntry.step : undefined;
  const latestTool =
    latestEntry?.kind === 'tools' ? latestEntry.tools[latestEntry.tools.length - 1] : undefined;
  const live = Boolean(props.isLive);
  const reasoningSeconds = props.reasoningDurationSec ?? 0;
  const settledSeconds =
    !live && Number.isFinite(reasoningSeconds) ? Math.max(0, reasoningSeconds) : 0;
  const liveToolPhase =
    live && (status?.phase === 'tool-running' || status?.phase === 'tool-awaiting');
  const headerTool = live ? (liveToolPhase ? activeTool : undefined) : latestTool;
  // A single settled search doesn't need its own nested toggle. Public
  // summary steps retain their timeline positions, as do multi-tool runs.
  const singleSearch = calls.length === 1 ? calls[0] : undefined;
  const singleSearchDetail = useMemo(() => {
    if (live || !singleSearch || toolRunStateOf(singleSearch) !== 'done') return null;
    const detail = publicToolDetailOf(singleSearch);
    return publicSearchLabel(singleSearch, 'done', detail) ? detail : null;
  }, [live, singleSearch]);
  const working = live && status?.phase !== 'answering' && status?.phase !== 'tool-awaiting';
  const waiting = working && status?.phase === 'waiting' && !expandable;
  const showLoadingFeedback = useLoadingFeedbackDelay(live);
  const quiet = working && !expandable && !liveToolPhase && !showLoadingFeedback;
  const startedAt =
    status?.phase === 'tool-running' ? runStartedAt(activeTool) : props.activityStartedAt || 0;
  const elapsedMs = useElapsed(startedAt, working);
  const elapsedSec = elapsedMs > 0 ? elapsedMs / 1000 : status?.elapsedSec;
  // Keep the same compact site-count caption and marks when a search moves
  // from live prose into history. A measured thinking duration still wins.
  const settledSearchTool = singleSearchDetail && !settledSeconds ? singleSearch : undefined;
  const { label, labelContent } =
    settledSearchTool && singleSearchDetail
      ? {
          label: publicSearchLabel(settledSearchTool, 'done', singleSearchDetail),
          labelContent: undefined,
        }
      : buildSurfaceCaption(
          props,
          settledSeconds,
          working,
          headerTool,
          hasSummary,
          latestStep,
          latestTool,
        );
  const iconTool = liveToolPhase ? activeTool : settledSearchTool;
  const headerSites = toolActivitySites(iconTool, 2, singleSearchDetail?.sources);
  const headerIcon =
    iconTool ? (
      <ToolActivityIcon name={iconTool.name} sites={headerSites} />
    ) : working || props.compactArchive ? undefined : (
      <Icon name="personalization" size={16} className="activity-leading-glyph" />
    );
  const currentActivity = activityPhaseKind(live, status, latestTool, latestStep);
  const durationLabel =
    working && elapsedSec
      ? tf('think.rn.elapsed', '{sec}s', { sec: Math.max(1, Math.round(elapsedSec)) })
      : undefined;
  const history = useMemo(
    () =>
      timeline.flatMap((entry) => {
        if (entry.kind === 'step')
          return [<SummaryStep key={`summary-${entry.step.id}`} step={entry.step} />];
        if (singleSearchDetail) {
          return [
            <ToolRunDetail
              key={`sources-${entry.tools[0]?.id}`}
              detail={singleSearchDetail}
              inlineSources
              showSourceTitles
            />,
          ];
        }
        return toolActivityRows(entry.tools, live, props.groupSettledTools, activeTool?.id);
      }),
    [timeline, live, props.groupSettledTools, activeTool?.id, singleSearchDetail],
  );
  const timelineContent = useMemo(
    () => (
      <>
        {history}
        {working && !liveToolPhase ? (
          <div className="activity-current-step" data-testid="activity-current-step">
            <ActivitySpinner />
            <span>{label}</span>
          </div>
        ) : null}
      </>
    ),
    [history, working, liveToolPhase, label],
  );

  if (!live && !expandable && !settledSeconds) return null;

  return (
    <div
      ref={root}
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        toggleDisclosure(false);
        root.current
          ?.querySelector<HTMLButtonElement>('button[aria-controls]')
          ?.focus({ preventScroll: true });
      }}
      className={`rn-turn-activity${live ? ' is-live' : ''}${quiet ? ' turn-activity-quiet' : ''}`}
      data-turn-surface-part="activity"
      data-live={working ? 'true' : undefined}
      data-phase={live ? status?.phase : undefined}
      data-current-activity={currentActivity}
      data-activity-timeline={expandable ? 'true' : undefined}
      data-answer-started={props.answerStarted ? 'true' : undefined}
      data-open={open ? 'true' : 'false'}
    >
      <WebUiTheme>
        <ThinkingSurface
          label={label}
          labelContent={labelContent}
          labelClassName="activity-caption"
          durationLabel={durationLabel}
          durationClassName="activity-duration"
          live={working}
          indicator={
            quiet ? undefined : waiting ? (
              <span className="activity-waiting-dot" />
            ) : working ? (
              <ThinkingSpark size={16} animate={!open} />
            ) : undefined
          }
          icon={headerIcon}
          iconWidth={
            headerSites.length > 1 ? headerSites.length * 16 + (headerSites.length - 1) * 2 : 16
          }
          fullWidth={false}
          disclosureIcon={
            <Icon
              name={props.compactArchive ? 'chevronRight' : 'chevronDown'}
              size={14}
              className={props.compactArchive ? 'activity-archive-chevron' : 'activity-chevron'}
            />
          }
          expandable={expandable}
          open={open}
          inlineBody={false}
          onToggle={() => {
            if (!open) props.onInspect?.();
            toggleDisclosure(!open);
          }}
          bodyId={bodyId}
        />
        {expandable ? (
          <ToolRunDisclosureBody
            id={bodyId}
            open={open}
            className="activity-inline-body"
            testId="turn-activity-body"
          >
            <div className="activity-inline-timeline" data-testid="thinking-timeline">
              {timelineContent}
            </div>
          </ToolRunDisclosureBody>
        ) : null}
      </WebUiTheme>
    </div>
  );
}

export default TurnActivitySurface;
