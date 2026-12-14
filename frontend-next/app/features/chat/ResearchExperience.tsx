import { useAui } from '@assistant-ui/react';
import { Alert, Anchor, Group, Textarea } from '@mantine/core';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ResearchJob as Job, ResearchJobEvent, ResearchSourceLink } from '@socrates/contracts';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../../lib/api';
import { useLanguage, type Localized } from '../../lib/language';
import { ResearchIcon } from '../../ui/icons';
import { Skeleton, SkeletonGroup } from '../../ui/Skeleton';
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription,
  TraceIcon, TraceLine, TraceTitle } from '../../ui/ai/Trace';
import { MarkdownDownload } from './Outcome';
import outcome from './outcome.module.css';
import styles from './researchExperience.module.css';

const RichText = lazy(() => import('./Markdown').then((mod) => ({ default: mod.RichText })));

type Jobs = { jobs: Job[] };
type JobResponse = { job: Job; previous?: Job };
type SessionScope = { userId: string; sessionId: string };
const path = '/api/v2/research-jobs';
const active = (job: Pick<Job, 'status'>) => job.status === 'queued' || job.status === 'running';
const jobsKey = ({ userId, sessionId }: SessionScope) => ['research-jobs', userId, sessionId] as const;
const jobPath = (id: string) => path + '/' + encodeURIComponent(id);
const reportMessage = (id: string) => 'research-' + id;

function updateJobs(current: Jobs | undefined, data: JobResponse): Jobs {
  const remaining = current?.jobs.filter((job) => job.id !== data.job.id && job.id !== data.previous?.id) ?? [];
  return { jobs: [data.job, ...(data.previous ? [data.previous] : []), ...remaining] };
}

export function ResearchSetup({ sessionId, projectId, userId, initialQuery, close }: {
  sessionId?: string; projectId?: string; userId: string; initialQuery: string; close: () => void;
}) {
  const t = useLanguage();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [goal, setGoal] = useState(initialQuery.slice(0, 1200));
  const [scope, setScope] = useState('');
  const [deliverable, setDeliverable] = useState<'report' | 'comparison' | 'brief'>('report');
  const sessionRef = useRef<string | undefined>(sessionId);
  const attempt = useRef<{ text: string; key: string }>(null);
  const formats = [
    { id: 'report', label: t({ en: 'Report', zh: '完整报告' }), instruction: '' },
    { id: 'comparison', label: t({ en: 'Compare', zh: '方案对比' }),
      instruction: t({ en: 'Compare the options against the same criteria; include a compact comparison table.', zh: '用同一组标准比较各个方案，附一张简洁的对照表。' }) },
    { id: 'brief', label: t({ en: 'Brief', zh: '证据简报' }),
      instruction: t({ en: 'Start with a brief summary, then separate the strongest evidence from open questions.', zh: '先给简短摘要，再区分最有力的证据与仍待回答的问题。' }) },
  ] as const;
  const format = formats.find((item) => item.id === deliverable);
  const text = [goal.trim(), scope.trim() && t({ en: 'Scope: ', zh: '范围与重点：' }) + scope.trim(), format?.instruction]
    .filter(Boolean).join('\n\n');
  const tooLong = text.length > 1200;
  const start = useMutation({
    mutationFn: async () => {
      if (!sessionRef.current) {
        const title = Array.from(goal.trim().split('\n')[0]!).slice(0, 64).join('');
        const created = await api<{ id: string }>('/api/v2/sessions', {
          method: 'POST', body: JSON.stringify({ id: crypto.randomUUID(), title, kind: 'chat', mode: 'chat', phase: 'chat', projectId: projectId ?? null }),
        });
        sessionRef.current = created.id;
        void client.invalidateQueries({ queryKey: ['sessions', userId] });
      }
      if (!attempt.current || attempt.current.text !== text) attempt.current = { text, key: crypto.randomUUID() };
      const id = sessionRef.current;
      const data = await api<JobResponse>(path, {
        method: 'POST', body: JSON.stringify({ query: text, sessionId: id, projectId: projectId ?? null, idempotencyKey: attempt.current.key }),
      });
      const key = jobsKey({ userId, sessionId: id });
      client.setQueryData<Jobs>(key, (current) => updateJobs(current, data));
      void client.invalidateQueries({ queryKey: key });
      return id;
    },
  });
  return <form className={styles.setup} onSubmit={(event) => {
    event.preventDefault();
    if (!goal.trim() || tooLong || start.isPending) return;
    start.mutate(undefined, { onSuccess: (id) => {
      close();
      if (!sessionId) void navigate('/chat/' + encodeURIComponent(id));
    } });
  }}>
    <p className={styles.hint}>{t({
      en: 'The plan, sources and report will appear in this chat.',
      zh: '调研计划、来源和报告都会显示在当前对话中。',
    })}</p>
    <Textarea data-autofocus label={t({ en: 'Research goal', zh: '调研目标' })}
      placeholder={t({ en: 'What question should the report answer?', zh: '这份报告要回答什么问题？' })}
      value={goal} onChange={(event) => setGoal(event.currentTarget.value)} required autosize minRows={2} maxRows={5} maxLength={1200} />
    <Textarea label={t({ en: 'Scope and priorities (optional)', zh: '范围与重点（选填）' })}
      placeholder={t({ en: 'Time range, audience, region, or evidence to prioritize', zh: '例如时间范围、适用地区、优先参考的证据' })}
      value={scope} onChange={(event) => setScope(event.currentTarget.value)} autosize minRows={2} maxRows={4} maxLength={600} />
    <fieldset className={styles.formats}>
      <legend>{t({ en: 'Deliverable', zh: '成果形式' })}</legend>
      <SegmentedControl className={styles.selector} pill block size="lg" gutterSize="2xs"
        aria-label={t({ en: 'Deliverable', zh: '成果形式' })} value={deliverable} onChange={setDeliverable}>
        {formats.map(({ id, label }) => <SegmentedControl.Option key={id} value={id}>{label}</SegmentedControl.Option>)}
      </SegmentedControl>
    </fieldset>
    {tooLong && <Alert color="red" role="alert">{t({ en: 'Keep the combined brief under 1,200 characters.', zh: '请把调研目标和范围合计缩短到 1200 字以内。' })}</Alert>}
    {start.error && <Alert color="red" role="alert">{start.error.message}</Alert>}
    <Group justify="flex-end"><Button type="submit" color="primary" pill loading={start.isPending} disabled={!goal.trim() || tooLong}>
      {t({ en: 'Start research', zh: '开始调研' })}
    </Button></Group>
  </form>;
}

export function ResearchReportActions({ text }: { text: string }) {
  const t = useLanguage();
  const { composer } = useAui();
  const ask = () => {
    const existing = composer.getState().text;
    const excerpt = text.slice(0, 3500).trimEnd();
    const prompt = t({ en: 'Follow up on this research excerpt:', zh: '基于下面的调研节选继续追问：' }) +
      '\n\n' + excerpt + (text.length > 3500 ? '\n…' : '') + '\n\n';
    composer.setText(existing.trim() ? existing + '\n\n' + prompt : prompt);
    window.requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer-root] textarea')?.focus());
  };
  return <div className={`${outcome.actions} ${styles.reportActions}`}>
    <Button size="md" color="secondary" variant="soft" pill onClick={ask}>
      {t({ en: 'Ask with excerpt', zh: '带节选追问' })}
    </Button>
    <MarkdownDownload title="Socrates-research" body={text} />
  </div>;
}

function ReportLoading() {
  const t = useLanguage();
  return <SkeletonGroup className={styles.loading} role="status"
    aria-label={t({ en: 'Loading report', zh: '正在加载报告' })}>
    <Skeleton />
    <Skeleton />
    <Skeleton />
  </SkeletonGroup>;
}

function Report({ job, userId }: { job: Job; userId: string }) {
  const t = useLanguage();
  const result = useQuery({
    queryKey: ['research-result', userId, job.id],
    queryFn: ({ signal }) => api<{ message: { rawText?: string; content?: string } | null }>(jobPath(job.id) + '/result', { signal }),
    staleTime: Infinity,
  });
  if (result.isPending) return <ReportLoading />;
  if (result.isError) return <div className={`${styles.hint} ${outcome.actions}`} role="alert">
    {t({ en: 'Could not load the report.', zh: '报告加载失败。' })}
    <Button size="md" color="secondary" variant="ghost" pill onClick={() => void result.refetch()}>{t({ en: 'Retry', zh: '重试' })}</Button>
  </div>;
  const text = result.data.message?.rawText ?? result.data.message?.content;
  if (!text) return <p className={styles.hint}>{t({
    en: 'The chat copy of this report is unavailable.', zh: '对话中的这份报告已不可用。',
  })} {job.resultArtifactId && t({ en: 'Check Library for the saved report.', zh: '可在资料空间查找保存的报告。' })}</p>;
  return <div className={styles.report}>
    <Suspense fallback={<ReportLoading />}>
      <RichText text={text} />
    </Suspense>
    <ResearchReportActions text={text} />
  </div>;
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
      try { event = JSON.parse(data) as ResearchJobEvent; }
      catch { return; }
      if (event?.jobId !== id || !Number.isSafeInteger(event.sequence) ||
        event.sequence <= cursor.current || !Object.hasOwn(stageLabels, event.stage) ||
        !Object.hasOwn(jobLabels, event.status)) return;
      cursor.current = event.sequence;
      // The worker checkpoints each search; only changes of stage get a row.
      setEvents((previous) => [...(
        previous.at(-1)?.stage === event.stage ? previous.slice(0, -1) : previous
      ), event]);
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

function InterruptedSources({ job, userId }: { job: Job; userId: string }) {
  const t = useLanguage();
  const [open, setOpen] = useState(false);
  const links = useQuery({
    queryKey: ['research-sources', userId, job.id, job.eventSequence],
    queryFn: ({ signal }) => api<{ sources: ResearchSourceLink[] }>(jobPath(job.id) + '/sources', { signal }),
    enabled: open,
    retry: false,
  });
  return <div className={styles.sources}>
    <Button size="sm" color="secondary" variant="ghost" pill aria-expanded={open}
      onClick={() => setOpen(!open)}>{t({ en: 'Sources collected', zh: '已收集的来源' })}</Button>
    {open && (links.isPending
      ? <p className={styles.hint} role="status">{t({ en: 'Loading sources…', zh: '正在加载来源…' })}</p>
      : links.isError
        ? <div className={outcome.actions}>
          <p className={styles.hint} role="alert">{t({ en: 'Could not load sources.', zh: '无法加载来源。' })}</p>
          <Button size="sm" color="secondary" variant="ghost" pill onClick={() => void links.refetch()}>
            {t({ en: 'Retry loading sources', zh: '重新加载来源' })}
          </Button>
        </div>
        : links.data.sources.length
          ? <ul className={styles.sourceLinks}>
            {links.data.sources.map((source) => <li key={source.url}>
              <Anchor href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</Anchor>
              <span className={styles.hint}>{source.status === 'read'
                ? t({ en: 'Page read', zh: '已读取页面' })
                : t({ en: 'Found', zh: '已找到' })}</span>
            </li>)}
          </ul>
          : <p className={styles.hint}>{t({ en: 'No source links were saved.', zh: '没有保存来源链接。' })}</p>)}
  </div>;
}

function ResearchCard({ job, scope, latest = false }: { job: Job; scope: SessionScope; latest?: boolean }) {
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
    mutationFn: (mode: 'cancel' | 'retry' | 'refine') => api<JobResponse>(jobPath(job.id) + '/' + mode, {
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
  const stage = current?.stage === 'planning' && job.plan.length
    ? t({ en: 'Plan ready', zh: '计划已拟定' })
    : t((current && stageLabels[current.stage]) || jobLabels[job.status]);
  const earlier = open ? events.slice(0, current ? -1 : undefined).reverse() : [];
  const progress = [
    job.searched > 0 && t({ en: `${job.searched} ${job.searched === 1 ? 'search' : 'searches'}`, zh: `${job.searched} 次检索` }),
    job.sourceCount > 0 && t({ en: `${job.sourceCount} ${job.sourceCount === 1 ? 'source' : 'sources'}`, zh: `${job.sourceCount} 个来源` }),
  ].filter(Boolean).join(' · ');
  const retryable = job.status === 'failed' || job.status === 'cancelled';
  return <Trace className={styles.job}>
    <TraceCollapsible open={open} onOpenChange={setOpen}>
      <div className={styles.header}>
        <TraceCollapsibleTrigger className={styles.toggle} ref={trigger}>
          <TraceLine status={job.status === 'failed' ? 'error' : active(job) ? 'running' : undefined}>
            <TraceIcon><ResearchIcon size={16} /></TraceIcon>
            <TraceTitle className={styles.jobTitle}>{job.query.split('\n')[0]}</TraceTitle>
            <TraceDescription role="status">{stage}</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        {live && (latest || open) && <Button ref={stop} className={styles.stop} size="md"
          color="secondary" variant="ghost" pill aria-label={t({ en: 'Stop research', zh: '停止调研' })}
          aria-disabled={action.isPending} inert={false} loading={action.isPending && action.variables === 'cancel'}
          onClick={() => { if (!action.isPending) action.mutate('cancel'); }}>
          {t({ en: 'Stop', zh: '停止' })}
        </Button>}
      </div>
      <TraceCollapsibleContent className={styles.detail}>
        <div className={styles.body}>
          {job.focus && <p className={styles.hint}>{t({ en: 'Focus: ', zh: '调整重点：' })}{job.focus}</p>}
          {/* Plan is the proposed sequence; Task is the recorded activity. */}
          {job.plan.length > 0 && <Trace>
            <strong className={styles.label}>{t({ en: 'Research plan', zh: '调研计划' })}</strong>
            <ol className={styles.steps}>
              {job.plan.map((step, index) => <li key={index}><TraceLine>{step}</TraceLine></li>)}
            </ol>
          </Trace>}
          {earlier.length > 0 && <Trace>
            <strong className={styles.label}>{t({ en: 'Earlier activity', zh: '此前活动' })}</strong>
            <ul className={styles.events}>
              {earlier.map((event) => <li key={event.sequence}>
                <TraceLine>{t(stageLabels[event.stage] ?? jobLabels[event.status])}</TraceLine>
              </li>)}
            </ul>
          </Trace>}
          {progress && <p className={styles.hint}>{progress}</p>}
          {live && <div className={outcome.actions}>
            <Button size="md" color="secondary" variant="soft" pill aria-expanded={editing}
              onClick={() => setEditing(!editing)} disabled={action.isPending}>
              {t({ en: 'Adjust focus', zh: '调整重点' })}
            </Button>
          </div>}
          {live && editing && <form className={styles.setup} onSubmit={(event) => {
            event.preventDefault();
            if (focus.trim() && !action.isPending) action.mutate('refine');
          }}>
            <Textarea autoFocus disabled={action.isPending} label={t({ en: 'New research focus', zh: '新的调研重点' })} value={focus}
              onChange={(event) => setFocus(event.currentTarget.value)} minRows={2} autosize maxLength={600} />
            <p className={styles.hint}>{t({ en: 'This stops the current job and starts a new one with your instructions.', zh: '应用会停止当前任务，按这个重点重新调研。' })}</p>
            <Button type="submit" size="md" color="primary" pill disabled={!focus.trim() || action.isPending}
              loading={action.isPending && action.variables === 'refine'}>
              {t({ en: 'Apply and restart', zh: '应用并重启调研' })}
            </Button>
          </form>}
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
    {(latest || open) && retryable && (job.searched > 0 || job.sourceCount > 0) &&
      <InterruptedSources job={job} userId={scope.userId} />}
    {(latest || open) && (job.error || action.error || retryable || job.status === 'succeeded') && <div className={styles.result}>
      {job.error && <Alert color="red" role="alert">{job.error}</Alert>}
      {action.error && <Alert color="red" role="alert">{action.error.message}</Alert>}
      {retryable && <Button size="md" color="secondary" variant="soft" pill
        loading={action.isPending} onClick={() => action.mutate('retry')}>{t({ en: 'Retry research', zh: '重试调研' })}</Button>}
      {job.status === 'succeeded' && <Report job={job} userId={scope.userId} />}
    </div>}
  </Trace>;
}

export function ResearchTimeline({ sessionId, userId, shownMessages }: SessionScope & { shownMessages: Set<string> }) {
  const t = useLanguage();
  const scope = { userId, sessionId };
  const list = useQuery({
    queryKey: jobsKey(scope),
    queryFn: ({ signal }) => api<Jobs>(path + '?sessionId=' + encodeURIComponent(sessionId), { signal }),
    refetchInterval: (query) => query.state.data?.jobs.some(active) ? 3000 : false,
  });
  const jobs = (list.data?.jobs ?? []).filter((job) => !shownMessages.has(reportMessage(job.id)));
  const latest = jobs.find(active) ?? jobs[0];
  if (!latest) return null;
  const older = jobs.filter((job) => job.id !== latest.id);
  return <div className={styles.timeline} data-research-timeline>
    <ResearchCard key={latest.id} job={latest} scope={scope} latest />
    {older.length > 0 && <Trace className={styles.older}>
      <TraceCollapsible>
        <TraceCollapsibleTrigger className={styles.toggle}>
          <TraceLine>
            <TraceTitle>{t({ en: `Earlier research (${older.length})`, zh: `之前的调研（${older.length}）` })}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className={styles.olderList}>
          {older.map((job) => <ResearchCard key={job.id} job={job} scope={scope} />)}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>}
  </div>;
}
