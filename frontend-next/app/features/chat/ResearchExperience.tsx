import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button, Button as HeroButton } from '@heroui/react/button';
import { Link as HeroLink } from '@heroui/react/link';
import { useAui } from '@assistant-ui/react';

import { Alert } from '../../ui/Alert';
import { Textarea } from '../../ui/Fields';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ResearchJob as Job, ResearchJobEvent, ResearchSourceLink } from '@socrates/contracts';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { api } from '../../lib/api';
import { useLanguage, type Localized } from '../../lib/language';
import { ResearchIcon } from '../../ui/icons';
import { Skeleton, SkeletonGroup } from '../../ui/Skeleton';
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '../../ui/ai/Trace';
import { MarkdownDownload } from './Outcome';
import outcome from './outcome.module.css';
import styles from './researchExperience.module.css';

const RichText = lazy(() => import('./RichText').then((mod) => ({ default: mod.RichText })));

type Jobs = { jobs: Job[] };
type JobResponse = { job: Job; previous?: Job };
type SessionScope = { userId: string; sessionId: string };
const path = '/api/v2/research-jobs';
const active = (job: Pick<Job, 'status'>) => job.status === 'queued' || job.status === 'running';
const jobsKey = ({ userId, sessionId }: SessionScope) =>
  ['research-jobs', userId, sessionId] as const;
const jobPath = (id: string) => path + '/' + encodeURIComponent(id);
const reportMessage = (id: string) => 'research-' + id;

function updateJobs(current: Jobs | undefined, data: JobResponse): Jobs {
  const remaining =
    current?.jobs.filter((job) => job.id !== data.job.id && job.id !== data.previous?.id) ?? [];
  return { jobs: [data.job, ...(data.previous ? [data.previous] : []), ...remaining] };
}

export function ResearchReportActions({ text }: Readonly<{ text: string }>) {
  const t = useLanguage();
  const { composer } = useAui();
  const ask = () => {
    const existing = composer.getState().text;
    const excerpt = text.slice(0, 3500).trimEnd();
    const prompt =
      t({ en: 'Follow up on this research excerpt:', zh: '基于下面的调研节选继续追问：' }) +
      '\n\n' +
      excerpt +
      (text.length > 3500 ? '\n…' : '') +
      '\n\n';
    composer.setText(existing.trim() ? existing + '\n\n' + prompt : prompt);
    window.requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('[data-composer-root] textarea')?.focus(),
    );
  };
  return (
    <div className={`${outcome.actions} ${styles.reportActions}`}>
      <HeroButton variant="secondary" onPress={ask}>
        {t({ en: 'Ask with excerpt', zh: '带节选追问' })}
      </HeroButton>
      <MarkdownDownload title="Socrates-research" body={text} />
    </div>
  );
}

function ReportLoading() {
  const t = useLanguage();
  return (
    <SkeletonGroup
      className={styles.loading}
      role="status"
      aria-label={t({ en: 'Loading report', zh: '正在加载报告' })}
    >
      <Skeleton />
      <Skeleton />
      <Skeleton />
    </SkeletonGroup>
  );
}

function Report({ job, userId }: Readonly<{ job: Job; userId: string }>) {
  const t = useLanguage();
  const result = useQuery({
    queryKey: ['research-result', userId, job.id],
    queryFn: ({ signal }) =>
      api<{ message: { rawText?: string; content?: string } | null }>(jobPath(job.id) + '/result', {
        signal,
      }),
    staleTime: Infinity,
  });
  if (result.isPending) return <ReportLoading />;
  if (result.isError)
    return (
      <div className={`${styles.hint} ${outcome.actions}`} role="alert">
        {t({ en: 'Could not load the report.', zh: '报告加载失败。' })}
        <HeroButton variant="ghost" onPress={() => void result.refetch()}>
          {t({ en: 'Retry', zh: '重试' })}
        </HeroButton>
      </div>
    );
  const text = result.data.message?.rawText ?? result.data.message?.content;
  if (!text)
    return (
      <p className={styles.hint}>
        {t({
          en: 'The chat copy of this report is unavailable.',
          zh: '对话中的这份报告已不可用。',
        })}{' '}
        {job.resultArtifactId &&
          t({ en: 'Check Library for the saved report.', zh: '可在资料空间查找保存的报告。' })}
      </p>
    );
  return (
    <div className={styles.report}>
      <Suspense fallback={<ReportLoading />}>
        <RichText text={text} />
      </Suspense>
      <ResearchReportActions text={text} />
    </div>
  );
}

const jobLabels = {
  queued: { en: 'Queued', zh: '排队中' },
  running: { en: 'Researching', zh: '调研中' },
  succeeded: { en: 'Report ready', zh: '报告已完成' },
  failed: { en: 'Failed', zh: '调研失败' },
  cancelled: { en: 'Stopped', zh: '已停止' },
} satisfies Record<Job['status'], Localized>;

const stageLabels = {
  queued: jobLabels.queued,
  planning: { en: 'Planning', zh: '拟定计划' },
  searching: { en: 'Searching', zh: '检索来源' },
  reading: { en: 'Read sources', zh: '已读取来源' },
  synthesizing: { en: 'Writing report', zh: '撰写报告' },
  recovering: { en: 'Resuming research', zh: '恢复调研' },
  completed: jobLabels.succeeded,
  failed: jobLabels.failed,
  cancelled: jobLabels.cancelled,
} satisfies Record<ResearchJobEvent['stage'], Localized>;

function useResearchEvents(job: Job, { userId, sessionId }: SessionScope, watch: boolean) {
  const { id } = job;
  const client = useQueryClient();
  const [events, setEvents] = useState<ResearchJobEvent[]>([]);
  const cursor = useRef(0);
  const terminalSequence = active(job) ? null : job.eventSequence;
  useEffect(() => {
    if (!watch || (terminalSequence !== null && cursor.current >= terminalSequence)) return;
    const key = jobsKey({ userId, sessionId });
    const source = new EventSource(jobPath(id) + '/events?after=' + cursor.current);
    source.addEventListener('research_event', ({ data }: MessageEvent<string>) => {
      let event: ResearchJobEvent;
      try {
        event = JSON.parse(data) as ResearchJobEvent;
      } catch {
        return;
      }
      if (
        event?.jobId !== id ||
        !Number.isSafeInteger(event.sequence) ||
        event.sequence <= cursor.current ||
        !Object.hasOwn(stageLabels, event.stage) ||
        !Object.hasOwn(jobLabels, event.status)
      )
        return;
      cursor.current = event.sequence;
      // The worker checkpoints each search; only changes of stage get a row.
      setEvents((previous) => [
        ...(previous.at(-1)?.stage === event.stage ? previous.slice(0, -1) : previous),
        event,
      ]);
      const snapshot = client.getQueryData<Jobs>(key)?.jobs.find((item) => item.id === id);
      // A replay can contain an earlier failure before a manually retried run.
      if (!active(event) && event.sequence >= (snapshot?.eventSequence ?? 0)) {
        source.close();
        if (snapshot && event.sequence > snapshot.eventSequence) {
          void client.invalidateQueries({ queryKey: key });
        }
      }
    });
    return () => source.close();
  }, [client, id, userId, sessionId, terminalSequence, watch]);
  return events;
}

function InterruptedSources({ job, userId }: Readonly<{ job: Job; userId: string }>) {
  const t = useLanguage();
  const [open, setOpen] = useState(false);
  const links = useQuery({
    queryKey: ['research-sources', userId, job.id, job.eventSequence],
    queryFn: ({ signal }) =>
      api<{ sources: ResearchSourceLink[] }>(jobPath(job.id) + '/sources', { signal }),
    enabled: open,
    retry: false,
  });
  let content: ReactNode = null;
  if (open) {
    if (links.isPending) {
      content = (
        <output className={styles.hint}>
          {t({ en: 'Loading sources…', zh: '正在加载来源…' })}
        </output>
      );
    } else if (links.isError) {
      content = (
        <div className={outcome.actions}>
          <p className={styles.hint} role="alert">
            {t({ en: 'Could not load sources.', zh: '无法加载来源。' })}
          </p>
          <HeroButton variant="ghost" size="sm" onPress={() => void links.refetch()}>
            {t({ en: 'Retry loading sources', zh: '重新加载来源' })}
          </HeroButton>
        </div>
      );
    } else if (links.data.sources.length) {
      content = (
        <ul className={styles.sourceLinks}>
          {links.data.sources.map((source) => (
            <li key={source.url}>
              <HeroLink href={source.url} target="_blank" rel="noopener noreferrer">
                {source.title}
              </HeroLink>
              <span className={styles.hint}>
                {source.status === 'read'
                  ? t({ en: 'Page read', zh: '已读取页面' })
                  : t({ en: 'Found', zh: '已找到' })}
              </span>
            </li>
          ))}
        </ul>
      );
    } else {
      content = (
        <p className={styles.hint}>
          {t({ en: 'No source links were saved.', zh: '没有保存来源链接。' })}
        </p>
      );
    }
  }
  return (
    <div className={styles.sources}>
      <HeroButton variant="ghost" size="sm" aria-expanded={open} onPress={() => setOpen(!open)}>
        {t({ en: 'Sources collected', zh: '已收集的来源' })}
      </HeroButton>
      {content}
    </div>
  );
}

function stageLabel(current: ResearchJobEvent | undefined, job: Job, t: ReturnType<typeof useLanguage>) {
  if (current?.stage === 'planning' && job.plan.length) {
    return t({ en: 'Plan ready', zh: '计划已拟定' });
  }
  if (current) return t(stageLabels[current.stage]);
  return t(jobLabels[job.status]);
}

function jobTraceStatus(job: Job) {
  if (job.status === 'failed') return 'error';
  return active(job) ? 'running' : undefined;
}

function progressText(job: Job, t: ReturnType<typeof useLanguage>) {
  const parts: string[] = [];
  if (job.searched > 0) {
    parts.push(
      t({
        en: `${job.searched} ${job.searched === 1 ? 'search' : 'searches'}`,
        zh: `${job.searched} 次检索`,
      }),
    );
  }
  if (job.sourceCount > 0) {
    parts.push(
      t({
        en: `${job.sourceCount} ${job.sourceCount === 1 ? 'source' : 'sources'}`,
        zh: `${job.sourceCount} 个来源`,
      }),
    );
  }
  return parts.join(' · ');
}

function showSources(job: Job, latest: boolean, open: boolean, retryable: boolean) {
  return (latest || open) && retryable && (job.searched > 0 || job.sourceCount > 0);
}

function showResult(
  job: Job,
  latest: boolean,
  open: boolean,
  retryable: boolean,
  hasActionError: boolean,
) {
  return (
    (latest || open) && (job.error || hasActionError || retryable || job.status === 'succeeded')
  );
}

function ResearchStopButton({
  pending,
  cancelling,
  onCancel,
  buttonRef,
}: Readonly<{
  pending: boolean;
  cancelling: boolean;
  onCancel: () => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
}>) {
  const t = useLanguage();
  return (
    <Button
      ref={buttonRef}
      className={styles.stop}
      size="md"
      variant="ghost"
      aria-label={t({ en: 'Stop research', zh: '停止调研' })}
      aria-disabled={pending}
      isPending={cancelling}
      onClick={() => {
        if (!pending) onCancel();
      }}
      render={(attributes) => <button {...attributes} inert={false} />}
    >
      {cancelling ? <HeroSpinner size="sm" color="current" /> : null}
      {t({ en: 'Stop', zh: '停止' })}
    </Button>
  );
}

function ResearchPlan({ steps }: Readonly<{ steps: string[] }>) {
  const t = useLanguage();
  return (
    <Trace>
      <strong className={styles.label}>{t({ en: 'Research plan', zh: '调研计划' })}</strong>
      <ol className={styles.steps}>
        {steps.map((step) => (
          <li key={step}>
            <TraceLine>{step}</TraceLine>
          </li>
        ))}
      </ol>
    </Trace>
  );
}

function EarlierActivity({ events }: Readonly<{ events: ResearchJobEvent[] }>) {
  const t = useLanguage();
  return (
    <Trace>
      <strong className={styles.label}>{t({ en: 'Earlier activity', zh: '此前活动' })}</strong>
      <ul className={styles.events}>
        {events.map((event) => (
          <li key={event.sequence}>
            <TraceLine>{t(stageLabels[event.stage] ?? jobLabels[event.status])}</TraceLine>
          </li>
        ))}
      </ul>
    </Trace>
  );
}

function FocusForm({
  focus,
  onFocusChange,
  pending,
  refining,
  onRefine,
}: Readonly<{
  focus: string;
  onFocusChange: (focus: string) => void;
  pending: boolean;
  refining: boolean;
  onRefine: () => void;
}>) {
  const t = useLanguage();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (focus.trim() && !pending) onRefine();
      }}
    >
      <Textarea
        autoFocus
        disabled={pending}
        label={t({ en: 'New research focus', zh: '新的调研重点' })}
        value={focus}
        onChange={(event) => onFocusChange(event.currentTarget.value)}
        minRows={2}
        autosize
        maxLength={600}
      />
      <p className={styles.hint}>
        {t({
          en: 'This stops the current job and starts a new one with your instructions.',
          zh: '应用会停止当前任务，按这个重点重新调研。',
        })}
      </p>
      <HeroButton type="submit" isDisabled={!focus.trim() || pending} isPending={refining}>
        {refining ? <HeroSpinner size="sm" color="current" /> : null}
        {t({ en: 'Apply and restart', zh: '应用并重启调研' })}
      </HeroButton>
    </form>
  );
}

function ResearchResult({
  job,
  actionError,
  retryable,
  pending,
  onRetry,
  userId,
}: Readonly<{
  job: Job;
  actionError?: Error | null;
  retryable: boolean;
  pending: boolean;
  onRetry: () => void;
  userId: string;
}>) {
  const t = useLanguage();
  return (
    <div className={styles.result}>
      {job.error && (
        <Alert color="red" role="alert">
          {job.error}
        </Alert>
      )}
      {actionError && (
        <Alert color="red" role="alert">
          {actionError.message}
        </Alert>
      )}
      {retryable && (
        <HeroButton variant="secondary" isPending={pending} onPress={onRetry}>
          {pending ? <HeroSpinner size="sm" color="current" /> : null}
          {t({ en: 'Retry research', zh: '重试调研' })}
        </HeroButton>
      )}
      {job.status === 'succeeded' && <Report job={job} userId={userId} />}
    </div>
  );
}

function ResearchCard({
  job,
  scope,
  latest = false,
}: Readonly<{
  job: Job;
  scope: SessionScope;
  latest?: boolean;
}>) {
  const t = useLanguage();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState('');
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const stop = useRef<HTMLButtonElement>(null);
  const live = active(job);
  const events = useResearchEvents(job, scope, open || (latest && live));
  const action = useMutation({
    mutationFn: (mode: 'cancel' | 'retry' | 'refine') =>
      api<JobResponse>(jobPath(job.id) + '/' + mode, {
        method: 'POST',
        ...(mode === 'refine' && { body: JSON.stringify({ instruction: focus.trim() }) }),
      }),
    onSuccess: (data, mode) => {
      if (mode === 'cancel' && document.activeElement === stop.current) trigger.current?.focus();
      const key = jobsKey(scope);
      client.setQueryData<Jobs>(key, (current) => updateJobs(current, data));
      void client.invalidateQueries({ queryKey: key });
      setFocus('');
      setEditing(false);
    },
  });
  const lastEvent = events.at(-1);
  const current = lastEvent && lastEvent.sequence >= job.eventSequence ? lastEvent : undefined;
  const stage = stageLabel(current, job, t);
  let earlier: ResearchJobEvent[] = [];
  if (open) {
    earlier = current ? events.slice(0, -1) : [...events];
    earlier.reverse();
  }
  const progress = progressText(job, t);
  const retryable = job.status === 'failed' || job.status === 'cancelled';
  return (
    <Trace className={styles.job}>
      <TraceCollapsible open={open} onOpenChange={setOpen}>
        <div className={styles.header}>
          <TraceCollapsibleTrigger className={styles.toggle} ref={trigger}>
            <TraceLine status={jobTraceStatus(job)}>
              <TraceIcon>
                <ResearchIcon size={16} />
              </TraceIcon>
              <TraceTitle className={styles.jobTitle}>{job.query.split('\n')[0]}</TraceTitle>
              <TraceDescription role="status">{stage}</TraceDescription>
            </TraceLine>
          </TraceCollapsibleTrigger>
          {live && (latest || open) && (
            <ResearchStopButton
              pending={action.isPending}
              cancelling={action.isPending && action.variables === 'cancel'}
              onCancel={() => action.mutate('cancel')}
              buttonRef={stop}
            />
          )}
        </div>
        <TraceCollapsibleContent className={styles.detail}>
          <div className={styles.body}>
            {job.focus && (
              <p className={styles.hint}>
                {t({ en: 'Focus: ', zh: '调整重点：' })}
                {job.focus}
              </p>
            )}
            {/* Plan is the proposed sequence; Task is the recorded activity. */}
            {job.plan.length > 0 && <ResearchPlan steps={job.plan} />}
            {earlier.length > 0 && <EarlierActivity events={earlier} />}
            {progress && <p className={styles.hint}>{progress}</p>}
            {live && (
              <div className={outcome.actions}>
                <HeroButton
                  variant="secondary"
                  aria-expanded={editing}
                  onPress={() => setEditing(!editing)}
                  isDisabled={action.isPending}
                >
                  {t({ en: 'Adjust focus', zh: '调整重点' })}
                </HeroButton>
              </div>
            )}
            {live && editing && (
              <FocusForm
                focus={focus}
                onFocusChange={setFocus}
                pending={action.isPending}
                refining={action.isPending && action.variables === 'refine'}
                onRefine={() => action.mutate('refine')}
              />
            )}
          </div>
        </TraceCollapsibleContent>
      </TraceCollapsible>
      {showSources(job, latest, open, retryable) && (
        <InterruptedSources job={job} userId={scope.userId} />
      )}
      {showResult(job, latest, open, retryable, Boolean(action.error)) && (
        <ResearchResult
          job={job}
          actionError={action.error}
          retryable={retryable}
          pending={action.isPending}
          onRetry={() => action.mutate('retry')}
          userId={scope.userId}
        />
      )}
    </Trace>
  );
}

export function ResearchTimeline({
  sessionId,
  userId,
  shownMessages,
}: SessionScope & { shownMessages: Set<string> }) {
  const t = useLanguage();
  const scope = { userId, sessionId };
  const list = useQuery({
    queryKey: jobsKey(scope),
    queryFn: ({ signal }) =>
      api<Jobs>(path + '?sessionId=' + encodeURIComponent(sessionId), { signal }),
    refetchInterval: (query) => (query.state.data?.jobs.some(active) ? 3000 : false),
  });
  const jobs = (list.data?.jobs ?? []).filter((job) => !shownMessages.has(reportMessage(job.id)));
  const latest = jobs.find(active) ?? jobs[0];
  if (!latest) return null;
  const older = jobs.filter((job) => job.id !== latest.id);
  return (
    <div className={styles.timeline} data-research-timeline>
      <ResearchCard key={latest.id} job={latest} scope={scope} latest />
      {older.length > 0 && (
        <Trace className={styles.older}>
          <TraceCollapsible>
            <TraceCollapsibleTrigger className={styles.toggle}>
              <TraceLine>
                <TraceTitle>
                  {t({
                    en: `Earlier research (${older.length})`,
                    zh: `之前的调研（${older.length}）`,
                  })}
                </TraceTitle>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent className={styles.olderList}>
              {older.map((job) => (
                <ResearchCard key={job.id} job={job} scope={scope} />
              ))}
            </TraceCollapsibleContent>
          </TraceCollapsible>
        </Trace>
      )}
    </div>
  );
}
