import { Select, Alert, Button, Group, Loader, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { CONNECTORS_QUERY_KEY, fetchConnectors } from '../plugins/api';
import { dedupeConnectors, hasChatActions, isConnected } from '../plugins/utils';
import { ConnectorIcon, type ComposeConnector } from './ComposerConnectors';
import styles from './chat.module.css';

const RichText = lazy(() => import('./Markdown').then(({ RichText }) => ({ default: RichText })));

/* ── Prompt templates (GET/POST/DELETE /api/v2/prompts) ──────────────────
   The slash menu is the composer-native surface: typing `/name` at the
   start of a fresh line offers matching templates; picking one replaces
   the line with the template body. Management (create/delete own
   templates) lives in the same module instead of a separate page. */

export interface PromptTemplate {
  id: string;
  title: string;
  description?: string | null;
  body: string;
  shortcut?: string | null;
  category?: string | null;
  icon?: string | null;
  systemPrompt?: string | null;
  isBuiltin?: boolean;
  userId?: string | null;
}

export function builtinTemplates(t: (text: { en: string; zh: string }) => string): PromptTemplate[] {
  return [
    {
      id: 'builtin-summarize',
      title: t({ en: 'Summarize', zh: '总结' }),
      description: t({ en: 'Condense the pasted text', zh: '提炼粘贴文本要点' }),
      body: t({
        en: 'Summarize the following text in a structured outline. Keep the key claims and evidence; drop repetition.',
        zh: '请以结构化提纲总结以下文本，保留关键论点与依据，删去重复表述。',
      }),
      isBuiltin: true,
    },
    {
      id: 'builtin-explain',
      title: t({ en: 'Explain simply', zh: '通俗讲解' }),
      description: t({ en: 'Explain like I just started', zh: '从零讲起' }),
      body: t({
        en: 'Explain this from first principles in plain language, with one concrete example and a quick self-check question at the end.',
        zh: '请从基本原理出发，用通俗语言讲解，并给一个具体例子，最后出一个小问题检验我是否理解。',
      }),
      isBuiltin: true,
    },
    {
      id: 'builtin-quiz',
      title: t({ en: 'Quiz me', zh: '考考我' }),
      description: t({ en: 'One question at a time', zh: '逐题提问' }),
      body: t({
        en: 'Quiz me on this topic one question at a time. Wait for my answer before revealing anything, then grade briefly and continue.',
        zh: '逐题考我这个主题，每次只问一题并等我作答，不要提前透露答案；判定后简要讲解再继续。',
      }),
      isBuiltin: true,
    },
  ];
}

function usePromptTemplates(enabled = true) {
  return useQuery({
    queryKey: ['prompt-templates'],
    queryFn: ({ signal }) => api<{ templates: PromptTemplate[] }>('/api/v2/prompts?scope=all&limit=100', { signal }),
    enabled,
    staleTime: 60_000,
  });
}

export function useSlashTemplates(query: string | null, { onPick, onPickConnector, onManage }: {
  onPick: (template: PromptTemplate) => void;
  onPickConnector?: (connector: ComposeConnector) => void;
  onManage: () => void;
}) {
  const t = useLanguage();
  const menuId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [selection, setSelection] = useState<{ query: string; index: number }>();
  const open = query != null && query !== dismissed;
  const templates = usePromptTemplates(open);
  /* Connected apps join the same listbox: picking one attaches it as context
     for the next message instead of inserting a template body. */
  const connectors = useQuery({ queryKey: CONNECTORS_QUERY_KEY, queryFn: fetchConnectors, enabled: open });
  const builtins = builtinTemplates(t);
  const mine = (templates.data?.templates ?? []).filter((entry) => !entry.isBuiltin);
  const needle = query?.toLowerCase() ?? '';
  const matches = (entry: PromptTemplate) =>
    !needle || entry.title.toLowerCase().includes(needle) || entry.body.toLowerCase().includes(needle)
      || (entry.shortcut ?? '').toLowerCase().includes(needle);
  const shown = [...builtins, ...mine].filter(matches).slice(0, 8);
  const apps = dedupeConnectors(Array.isArray(connectors.data?.connectors) ? connectors.data.connectors : [])
    .filter(isConnected).filter(hasChatActions)
    .filter((entry) => !needle || entry.name.toLowerCase().includes(needle))
    .slice(0, 6)
    .map(({ id, name }) => ({ id, name }));
  const manageIndex = shown.length + apps.length;
  const index = selection && selection.query === query ? Math.min(selection.index, manageIndex + 1) : 0;
  useEffect(() => {
    if (!open || !scrollRef.current) return;
    const scroll = scrollRef.current;
    const item = document.getElementById(`${menuId}-${index}`)?.getBoundingClientRect();
    const bounds = scroll.getBoundingClientRect();
    if (item && item.top < bounds.top) scroll.scrollTop += item.top - bounds.top;
    else if (item && item.bottom > bounds.bottom) scroll.scrollTop += item.bottom - bounds.bottom;
  }, [open, index, menuId]);
  const pick = (entry: PromptTemplate) => { setSelection(undefined); onPick(entry); };
  const pickApp = (entry: ComposeConnector) => { setSelection(undefined); onPickConnector?.(entry); };
  const manage = () => { setDismissed(query); onManage(); };
  const menu = open && <div ref={scrollRef} className={styles.slashMenu}>
    <div id={menuId} role="listbox" aria-label={t({ en: 'Prompt templates', zh: '提示词模板' })}>
      {shown.map((entry, i) => (
        <button type="button" key={entry.id} id={`${menuId}-${i}`} className={styles.slashItem} role="option"
          aria-selected={i === index} tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onClick={() => pick(entry)}>
          <span className={styles.slashTitle}>{entry.title}</span>
          {entry.description && <span className={styles.slashDescription}>{entry.description}</span>}
        </button>
      ))}
      {apps.length > 0 && <>
        <div className={styles.slashGroup} aria-hidden>{t({ en: 'Connected apps', zh: '已连接的应用' })}</div>
        {apps.map((entry, j) => {
          const i = shown.length + j;
          return <button type="button" key={entry.id} id={`${menuId}-${i}`} className={styles.slashItem} role="option"
            aria-selected={i === index} tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onClick={() => pickApp(entry)}>
            <span className={styles.slashTitle}><ConnectorIcon id={entry.id} /> {entry.name}</span>
          </button>;
        })}
      </>}
      <button type="button" id={`${menuId}-${manageIndex}`} className={styles.slashItem} role="option"
        aria-selected={manageIndex === index} tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onClick={manage}>
        {t({ en: 'Manage templates', zh: '管理模板' })}
      </button>
    </div>
    {templates.isError && (
      <Text size="xs" c="dimmed" px="sm" py={6}>
        {t({ en: 'Your templates could not load; built-ins are shown.', zh: '你的模板加载失败，已显示内置模板。' })}
      </Text>
    )}
  </div>;
  return {
    menu,
    inputProps: {
      'aria-controls': open ? menuId : undefined,
      'aria-haspopup': open ? 'listbox' as const : undefined,
      'aria-activedescendant': open ? `${menuId}-${index}` : undefined,
      onChange: () => setDismissed(null),
      onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (!open || query == null || event.nativeEvent.isComposing || event.keyCode === 229
          || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          const count = manageIndex + 1;
          setSelection({ query, index: (index + (event.key === 'ArrowDown' ? 1 : -1) + count) % count });
        } else if (event.key === 'Enter') {
          event.preventDefault();
          const entry = shown[index];
          if (entry) pick(entry);
          else if (index < manageIndex) pickApp(apps[index - shown.length]!);
          else manage();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          setDismissed(query);
          setSelection(undefined);
        }
      },
    },
  };
}

const TEMPLATE_CATEGORIES = ['other', 'writing', 'learning', 'code'] as const;

const categoryLabels: Record<string, { en: string; zh: string }> = {
  other: { en: 'Other', zh: '其他' },
  writing: { en: 'Writing', zh: '写作' },
  learning: { en: 'Learning', zh: '学习' },
  code: { en: 'Code', zh: '代码' },
};

export function TemplatesManager({ currentUserId }: { currentUserId?: string | null }) {
  const t = useLanguage();
  const client = useQueryClient();
  const templates = usePromptTemplates();
  const [editing, setEditing] = useState<PromptTemplate | null>(null);
  const [title, setTitle] = useState('');
  const [shortcut, setShortcut] = useState('');
  const [category, setCategory] = useState<string>('other');
  const [description, setDescription] = useState('');
  const [body, setBody] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const invalidate = () => void client.invalidateQueries({ queryKey: ['prompt-templates'] });
  const reset = () => {
    setEditing(null);
    setTitle(''); setShortcut(''); setCategory('other');
    setDescription(''); setBody(''); setSystemPrompt('');
  };
  const startEdit = (entry: PromptTemplate) => {
    setEditing(entry);
    setTitle(entry.title);
    setShortcut(entry.shortcut ?? '');
    setCategory(entry.category || 'other');
    setDescription(entry.description ?? '');
    setBody(entry.body);
    setSystemPrompt(entry.systemPrompt ?? '');
  };
  const save = useMutation({
    mutationFn: () => {
      const payload = {
        title: title.trim(),
        body: body.trim(),
        shortcut: shortcut.trim() || null,
        description: description.trim() || null,
        systemPrompt: systemPrompt.trim() || null,
        category,
      };
      return editing
        ? api<PromptTemplate>(`/api/v2/prompts/${encodeURIComponent(editing.id)}`, { method: 'PATCH', body: JSON.stringify(payload) })
        : api<PromptTemplate>('/api/v2/prompts', { method: 'POST', body: JSON.stringify(payload) });
    },
    onSuccess: () => { reset(); invalidate(); },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/v2/prompts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
  const mine = (templates.data?.templates ?? []).filter((entry) =>
    !entry.isBuiltin && (!currentUserId || !entry.userId || entry.userId === currentUserId));
  const categoryOptions = [...TEMPLATE_CATEGORIES,
    ...(category && !TEMPLATE_CATEGORIES.includes(category as typeof TEMPLATE_CATEGORIES[number]) ? [category] : [])]
    .map((value) => ({ value, label: t(categoryLabels[value] ?? { en: value, zh: value }) }));
  return <Stack gap="md">
    <Stack gap="sm">
      <Group grow wrap="nowrap" align="flex-start">
        <TextInput label={t({ en: 'Title', zh: '标题' })} placeholder="/summarize" value={title} maxLength={120}
          onChange={(e) => setTitle(e.currentTarget.value)} />
        <TextInput label={t({ en: 'Shortcut', zh: '快捷命令' })} placeholder={t({ en: 'Optional, e.g. summarize', zh: '可选，例如 summarize' })}
          value={shortcut} maxLength={60}
          onChange={(e) => setShortcut(e.currentTarget.value.replace(/^\/+/, ''))} />
      </Group>
      <Group grow wrap="nowrap" align="flex-start">
        <Select label={t({ en: 'Category', zh: '分类' })} data={categoryOptions} value={category}
          onChange={(value) => setCategory(value ?? 'other')} allowDeselect={false} />
        <TextInput label={t({ en: 'Description', zh: '描述' })} placeholder={t({ en: 'Shown in the / menu', zh: '显示在 / 菜单中' })}
          value={description} maxLength={200}
          onChange={(e) => setDescription(e.currentTarget.value)} />
      </Group>
      <Textarea label={t({ en: 'Prompt body', zh: '提示词正文' })} autosize minRows={3} maxRows={8}
        value={body} maxLength={8000} onChange={(e) => setBody(e.currentTarget.value)} />
      <Textarea label={t({ en: 'System prompt', zh: '系统提示词' })}
        description={t({ en: 'Optional instructions applied with this template', zh: '可选，随模板一起生效的指令' })}
        autosize minRows={2} maxRows={6} value={systemPrompt} maxLength={8000}
        onChange={(e) => setSystemPrompt(e.currentTarget.value)} />
      {save.error && <Alert color="red">{save.error.message}</Alert>}
      <Group justify="flex-end">
        {editing && <Button variant="subtle" size="compact-sm" onClick={reset}>
          {t({ en: 'Cancel edit', zh: '取消编辑' })}
        </Button>}
        <Button size="compact-sm" disabled={!title.trim() || !body.trim()} loading={save.isPending}
          onClick={() => save.mutate()}>
          {editing ? t({ en: 'Save changes', zh: '保存修改' }) : t({ en: 'Add template', zh: '添加模板' })}
        </Button>
      </Group>
    </Stack>
    <Stack gap={4}>
      <Text size="sm" fw={600}>{t({ en: 'Your templates', zh: '我的模板' })}</Text>
      {templates.isPending && <Loader size="sm" />}
      {!!mine.length && mine.map((entry) => (
        <Group key={entry.id} justify="space-between" gap="sm" wrap="nowrap">
          <Stack gap={0} style={{ minWidth: 0 }}>
            <Text size="sm" truncate>{entry.title}{entry.shortcut ? ` · /${entry.shortcut}` : ''}</Text>
            <Text size="xs" c="dimmed" truncate>{entry.description || entry.body}</Text>
          </Stack>
          <Group gap={4} wrap="nowrap">
            <Button variant="subtle" size="compact-sm" onClick={() => startEdit(entry)}>
              {t({ en: 'Edit', zh: '编辑' })}
            </Button>
            <Button variant="subtle" color="red" size="compact-sm" loading={remove.isPending}
              onClick={() => remove.mutate(entry.id)}>
              {t({ en: 'Delete', zh: '删除' })}
            </Button>
          </Group>
        </Group>
      ))}
      {templates.data && !mine.length && (
        <Text size="sm" c="dimmed">{t({ en: 'No templates yet. Create one above; it will appear in the / menu.', zh: '暂无模板，在上方新建后会出现在 / 菜单中。' })}</Text>
      )}
    </Stack>
  </Stack>;
}

/* ── Deep research ───────────────────────────────────────────────────────
   A durable server job, not a composer mode flag: submitting creates the
   job (idempotent key per attempt), the panel polls its public snapshot,
   and the finished report renders from GET /:id/result. Polling over SSE
   keeps this component free of the stream lifecycle; the job continues
   server-side even if the panel closes (it reappears under the session's
   job list query when reopened with the same session). */

export interface ResearchJob {
  id: string;
  query: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  plan: string[];
  searched: number;
  sourceCount: number;
  resultArtifactId: string | null;
  error: string | null;
  focus: string | null;
}

const RESEARCH_ACTIVE = new Set(['queued', 'running']);

export function ResearchPanel({ sessionId, projectId, initialQuery }: {
  sessionId?: string | null;
  projectId?: string | null;
  initialQuery?: string;
}) {
  const t = useLanguage();
  const [queryText, setQueryText] = useState(initialQuery ?? '');
  const [selectedJobId, setJobId] = useState<string | null>(null);
  const client = useQueryClient();
  const [refineText, setRefineText] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const jobsKey = ['research-jobs', sessionId];
  const jobs = useQuery({
    queryKey: jobsKey,
    queryFn: ({ signal }) => api<{ jobs: ResearchJob[] }>(
      `/api/v2/research-jobs?sessionId=${encodeURIComponent(sessionId ?? '')}`, { signal }),
    enabled: Boolean(sessionId),
    staleTime: 0,
  });
  const items = Array.isArray(jobs.data?.jobs) ? jobs.data.jobs : [];
  const jobId = selectedJobId ?? items.find((entry) => RESEARCH_ACTIVE.has(entry.status))?.id ?? items[0]?.id;
  const job = useQuery({
    queryKey: ['research-job', jobId],
    queryFn: ({ signal }) => api<{ job: ResearchJob }>(`/api/v2/research-jobs/${encodeURIComponent(jobId!)}`, { signal }),
    enabled: Boolean(jobId),
    refetchInterval: (state) => {
      const current = state.state.data?.job;
      return current && RESEARCH_ACTIVE.has(current.status) ? 3000 : false;
    },
  });
  const current = job.data?.job;

  const result = useQuery({
    queryKey: ['research-result', jobId],
    queryFn: ({ signal }) => api<{ message: string }>(`/api/v2/research-jobs/${encodeURIComponent(jobId!)}/result`, { signal }),
    enabled: Boolean(jobId) && current?.status === 'succeeded',
    staleTime: Infinity,
  });

  const start = useMutation({
    mutationFn: () => api<{ job: ResearchJob }>('/api/v2/research-jobs', {
      method: 'POST',
      body: JSON.stringify({
        query: queryText.trim(),
        sessionId: sessionId ?? null,
        projectId: projectId ?? null,
        idempotencyKey,
      }),
    }),
    onSuccess: (data) => {
      setJobId(data.job.id);
      setIdempotencyKey(crypto.randomUUID());
      void client.invalidateQueries({ queryKey: jobsKey });
    },
  });
  const control = useMutation({
    mutationFn: (action: 'cancel' | 'retry') =>
      api<{ job: ResearchJob }>(`/api/v2/research-jobs/${encodeURIComponent(jobId!)}/${action}`, { method: 'POST' }),
    onSuccess: (data) => setJobId(data.job.id),
  });
  const refine = useMutation({
    mutationFn: () => api<{ job: ResearchJob }>(`/api/v2/research-jobs/${encodeURIComponent(jobId!)}/refine`, {
      method: 'POST',
      body: JSON.stringify({ instruction: refineText.trim() }),
    }),
    onSuccess: (data) => {
      setRefineText('');
      setJobId(data.job.id);
    },
  });

  useEffect(() => {
    if (initialQuery) setQueryText(initialQuery);
  }, [initialQuery]);

  const statusLabel = current ? {
    queued: t({ en: 'Queued', zh: '排队中' }),
    running: t({ en: 'Researching', zh: '调研中' }),
    succeeded: t({ en: 'Done', zh: '已完成' }),
    failed: t({ en: 'Failed', zh: '失败' }),
    cancelled: t({ en: 'Cancelled', zh: '已取消' }),
  }[current.status] : '';

  return <Stack gap="md">
    <Textarea label={t({ en: 'Research question', zh: '调研问题' })} autosize minRows={2} maxRows={5}
      value={queryText} maxLength={1200}
      placeholder={t({ en: 'What should be investigated in depth?', zh: '需要深入调研的问题是什么？' })}
      onChange={(e) => setQueryText(e.currentTarget.value)} />
    {start.error && <Alert color="red">{start.error.message}</Alert>}
    <Group justify="flex-end">
      <Button loading={start.isPending} disabled={!queryText.trim()}
        onClick={() => start.mutate()}>
        {t({ en: 'Start research', zh: '开始调研' })}
      </Button>
    </Group>

    {jobs.error && <Alert color="red">{jobs.error.message}</Alert>}
    {items.length > 1 && <Select label={t({ en: 'Research jobs in this conversation', zh: '此对话中的调研任务' })}
      data={items.map((entry) => ({ value: entry.id, label: entry.query }))}
      value={items.some((entry) => entry.id === jobId) ? jobId : null}
      onChange={setJobId} allowDeselect={false} />}
    {job.isPending && jobId && <Loader size="sm" aria-label={t({ en: 'Loading research job', zh: '正在加载调研任务' })} />}
    {job.error && <Alert color="red">{job.error.message}</Alert>}
    {current && (
      <Stack gap="sm">
        <Group gap="xs" wrap="wrap">
          <Text size="sm" fw={600}>{current.query}</Text>
          <Text size="sm" c="dimmed" role="status">{statusLabel}</Text>
          {current.sourceCount > 0 && (
            <Text size="sm" c="dimmed">
              {t({ en: `${current.sourceCount} source${current.sourceCount === 1 ? '' : 's'}`, zh: `${current.sourceCount} 个来源` })}
            </Text>
          )}
        </Group>
        {current.focus && <Text size="sm"><Text span fw={600}>{t({ en: 'Focus: ', zh: '焦点：' })}</Text>{current.focus}</Text>}
        {current.plan.length > 0 && (
          <Stack gap={2}>
            <Text size="sm" fw={600}>{t({ en: 'Plan', zh: '调研计划' })}</Text>
            {current.plan.map((step, index) => (
              <Text key={index} size="sm" c="dimmed">{index + 1}. {step}</Text>
            ))}
          </Stack>
        )}
        {current.error && <Alert color="red">{current.error}</Alert>}
        <Group gap="sm">
          {RESEARCH_ACTIVE.has(current.status) && (
            <Button variant="light" color="red" size="compact-sm" loading={control.isPending}
              onClick={() => control.mutate('cancel')}>
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
          )}
          {(current.status === 'failed' || current.status === 'cancelled') && (
            <Button variant="light" size="compact-sm" loading={control.isPending}
              onClick={() => control.mutate('retry')}>
              {t({ en: 'Retry', zh: '重试' })}
            </Button>
          )}
        </Group>
        {current.status === 'succeeded' && (
          <Stack gap="sm">
            <Group align="flex-end" grow>
              <TextInput label={t({ en: 'Refine with a follow-up instruction', zh: '用补充指令继续细化' })}
                value={refineText} maxLength={600}
                onChange={(e) => setRefineText(e.currentTarget.value)} />
              <Button variant="light" disabled={!refineText.trim()} loading={refine.isPending}
                onClick={() => refine.mutate()} style={{ flex: 'none' }}>
                {t({ en: 'Refine', zh: '细化' })}
              </Button>
            </Group>
            {refine.error && <Alert color="red">{refine.error.message}</Alert>}
            {result.isPending && <Loader size="sm" />}
            {result.error && <Alert color="red">{result.error.message}</Alert>}
            {result.data?.message && (
              <Suspense fallback={<Loader size="sm" />}>
                <div className={styles.researchReport}>
                  <RichText text={result.data.message} />
                </div>
              </Suspense>
            )}
          </Stack>
        )}
      </Stack>
    )}
  </Stack>;
}
