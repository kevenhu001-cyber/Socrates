import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';

import { Select } from '../../ui/Select';
import { Alert } from '../../ui/Alert';

import { Textarea, TextInput } from '../../ui/Fields';
import { Spinner } from '../../ui/Spinner';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { CONNECTORS_QUERY_KEY, fetchConnectors } from '../plugins/api';
import { dedupeConnectors, hasChatActions, isConnected } from '../plugins/utils';
import { ConnectorIcon, type ComposeConnector } from './ComposerConnectors';
import styles from './chat.module.css';
import menuStyles from './composerMenus.module.css';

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

export function builtinTemplates(
  t: (text: { en: string; zh: string }) => string,
): PromptTemplate[] {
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
    queryFn: ({ signal }) =>
      api<{ templates: PromptTemplate[] }>('/api/v2/prompts?scope=all&limit=100', { signal }),
    enabled,
    staleTime: 60_000,
  });
}

export function useSlashTemplates(
  query: string | null,
  {
    onPick,
    onPickConnector,
    onManage,
  }: {
    onPick: (template: PromptTemplate) => void;
    onPickConnector?: (connector: ComposeConnector) => void;
    onManage: () => void;
  },
) {
  const t = useLanguage();
  const menuId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [selection, setSelection] = useState<{ query: string; index: number }>();
  const open = query != null && query !== dismissed;
  const templates = usePromptTemplates(open);
  /* Connected apps join the same listbox: picking one attaches it as context
     for the next message instead of inserting a template body. */
  const connectors = useQuery({
    queryKey: CONNECTORS_QUERY_KEY,
    queryFn: fetchConnectors,
    enabled: open,
  });
  const builtins = builtinTemplates(t);
  const mine = (templates.data?.templates ?? []).filter((entry) => !entry.isBuiltin);
  const needle = query?.toLowerCase() ?? '';
  const matches = (entry: PromptTemplate) =>
    !needle ||
    entry.title.toLowerCase().includes(needle) ||
    entry.body.toLowerCase().includes(needle) ||
    (entry.shortcut ?? '').toLowerCase().includes(needle);
  const shown = [...builtins, ...mine].filter(matches).slice(0, 8);
  const apps = dedupeConnectors(
    Array.isArray(connectors.data?.connectors) ? connectors.data.connectors : [],
  )
    .filter(isConnected)
    .filter(hasChatActions)
    .filter((entry) => !needle || entry.name.toLowerCase().includes(needle))
    .slice(0, 6)
    .map(({ id, name }) => ({ id, name }));
  const manageIndex = shown.length + apps.length;
  const index =
    selection && selection.query === query ? Math.min(selection.index, manageIndex + 1) : 0;
  useEffect(() => {
    if (!open || !scrollRef.current) return;
    const scroll = scrollRef.current;
    const item = document.getElementById(`${menuId}-${index}`)?.getBoundingClientRect();
    const bounds = scroll.getBoundingClientRect();
    if (item && item.top < bounds.top) scroll.scrollTop += item.top - bounds.top;
    else if (item && item.bottom > bounds.bottom) scroll.scrollTop += item.bottom - bounds.bottom;
  }, [open, index, menuId]);
  const pick = (entry: PromptTemplate) => {
    setSelection(undefined);
    onPick(entry);
  };
  const pickApp = (entry: ComposeConnector) => {
    setSelection(undefined);
    onPickConnector?.(entry);
  };
  const manage = () => {
    setDismissed(query);
    onManage();
  };
  const menu = open && (
    <div ref={scrollRef} className={menuStyles.slashMenu}>
      <div id={menuId} role="listbox" aria-label={t({ en: 'Prompt templates', zh: '提示词模板' })}>
        {shown.map((entry, i) => (
          <button
            type="button"
            key={entry.id}
            id={`${menuId}-${i}`}
            className={styles.slashItem}
            role="option"
            aria-selected={i === index}
            tabIndex={-1}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(entry)}
          >
            <span className={styles.slashTitle}>{entry.title}</span>
            {entry.description && (
              <span className={styles.slashDescription}>{entry.description}</span>
            )}
          </button>
        ))}
        {apps.length > 0 && (
          <>
            <div className={styles.slashGroup} aria-hidden>
              {t({ en: 'Connected apps', zh: '已连接的应用' })}
            </div>
            {apps.map((entry, j) => {
              const i = shown.length + j;
              return (
                <button
                  type="button"
                  key={entry.id}
                  id={`${menuId}-${i}`}
                  className={styles.slashItem}
                  role="option"
                  aria-selected={i === index}
                  tabIndex={-1}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pickApp(entry)}
                >
                  <span className={styles.slashTitle}>
                    <ConnectorIcon id={entry.id} /> {entry.name}
                  </span>
                </button>
              );
            })}
          </>
        )}
        <button
          type="button"
          id={`${menuId}-${manageIndex}`}
          className={styles.slashItem}
          role="option"
          aria-selected={manageIndex === index}
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          onClick={manage}
        >
          {t({ en: 'Manage templates', zh: '管理模板' })}
        </button>
      </div>
      {templates.isError && (
        <Typography.Paragraph
          size="xs"
          color="muted"
          style={{ paddingInline: '0.75rem', paddingBlock: 6 }}
        >
          {t({
            en: 'Your templates could not load; built-ins are shown.',
            zh: '你的模板加载失败，已显示内置模板。',
          })}
        </Typography.Paragraph>
      )}
    </div>
  );
  return {
    menu,
    inputProps: {
      'aria-controls': open ? menuId : undefined,
      'aria-haspopup': open ? ('listbox' as const) : undefined,
      'aria-activedescendant': open ? `${menuId}-${index}` : undefined,
      onChange: () => setDismissed(null),
      onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (
          !open ||
          query == null ||
          event.nativeEvent.isComposing ||
          event.keyCode === 229 ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey
        )
          return;
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          const count = manageIndex + 1;
          setSelection({
            query,
            index: (index + (event.key === 'ArrowDown' ? 1 : -1) + count) % count,
          });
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
    setTitle('');
    setShortcut('');
    setCategory('other');
    setDescription('');
    setBody('');
    setSystemPrompt('');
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
        ? api<PromptTemplate>(`/api/v2/prompts/${encodeURIComponent(editing.id)}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          })
        : api<PromptTemplate>('/api/v2/prompts', { method: 'POST', body: JSON.stringify(payload) });
    },
    onSuccess: () => {
      reset();
      invalidate();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      api(`/api/v2/prompts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
  const mine = (templates.data?.templates ?? []).filter(
    (entry) =>
      !entry.isBuiltin && (!currentUserId || !entry.userId || entry.userId === currentUserId),
  );
  const categoryOptions = [
    ...TEMPLATE_CATEGORIES,
    ...(category && !TEMPLATE_CATEGORIES.includes(category as (typeof TEMPLATE_CATEGORIES)[number])
      ? [category]
      : []),
  ].map((value) => ({ value, label: t(categoryLabels[value] ?? { en: value, zh: value }) }));
  return (
    <div className="flex flex-col" style={{ gap: '1rem' }}>
      <div className="flex flex-col" style={{ gap: '0.75rem' }}>
        <div
          className="flex gap-4 [&>*]:flex-1 [&>*]:min-w-0"
          style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}
        >
          <TextInput
            label={t({ en: 'Title', zh: '标题' })}
            placeholder="/summarize"
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.currentTarget.value)}
          />
          <TextInput
            label={t({ en: 'Shortcut', zh: '快捷命令' })}
            placeholder={t({ en: 'Optional, e.g. summarize', zh: '可选，例如 summarize' })}
            value={shortcut}
            maxLength={60}
            onChange={(e) => setShortcut(e.currentTarget.value.replace(/^\/+/, ''))}
          />
        </div>
        <div
          className="flex gap-4 [&>*]:flex-1 [&>*]:min-w-0"
          style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}
        >
          <Select
            label={t({ en: 'Category', zh: '分类' })}
            data={categoryOptions}
            value={category}
            onChange={(value) => setCategory(value ?? 'other')}
            allowDeselect={false}
          />
          <TextInput
            label={t({ en: 'Description', zh: '描述' })}
            placeholder={t({ en: 'Shown in the / menu', zh: '显示在 / 菜单中' })}
            value={description}
            maxLength={200}
            onChange={(e) => setDescription(e.currentTarget.value)}
          />
        </div>
        <Textarea
          label={t({ en: 'Prompt body', zh: '提示词正文' })}
          autosize
          minRows={3}
          maxRows={8}
          value={body}
          maxLength={8000}
          onChange={(e) => setBody(e.currentTarget.value)}
        />
        <Textarea
          label={t({ en: 'System prompt', zh: '系统提示词' })}
          description={t({
            en: 'Optional instructions applied with this template',
            zh: '可选，随模板一起生效的指令',
          })}
          autosize
          minRows={2}
          maxRows={6}
          value={systemPrompt}
          maxLength={8000}
          onChange={(e) => setSystemPrompt(e.currentTarget.value)}
        />
        {save.error && <Alert color="red">{save.error.message}</Alert>}
        <div className="flex items-center flex-wrap gap-4" style={{ justifyContent: 'flex-end' }}>
          {editing && (
            <HeroButton variant="ghost" size="sm" onPress={reset}>
              {t({ en: 'Cancel edit', zh: '取消编辑' })}
            </HeroButton>
          )}
          <HeroButton
            size="sm"
            isDisabled={!title.trim() || !body.trim()}
            isPending={save.isPending}
            onPress={() => save.mutate()}
          >
            {save.isPending ? <HeroSpinner size="sm" color="current" /> : null}
            {editing
              ? t({ en: 'Save changes', zh: '保存修改' })
              : t({ en: 'Add template', zh: '添加模板' })}
          </HeroButton>
        </div>
      </div>
      <div className="flex flex-col" style={{ gap: 4 }}>
        <Typography.Paragraph size="sm" style={{ fontWeight: 600 }}>
          {t({ en: 'Your templates', zh: '我的模板' })}
        </Typography.Paragraph>
        {templates.isPending && (
          <Spinner label={t({ en: 'Loading templates', zh: '正在加载模板' })} />
        )}
        {!!mine.length &&
          mine.map((entry) => (
            <div
              className="flex items-center"
              style={{ gap: '0.75rem', justifyContent: 'space-between', flexWrap: 'nowrap' }}
              key={entry.id}
            >
              <div className="flex flex-col" style={{ gap: 0, ...{ minWidth: 0 } }}>
                <Typography.Paragraph size="sm" truncate>
                  {entry.title}
                  {entry.shortcut ? ` · /${entry.shortcut}` : ''}
                </Typography.Paragraph>
                <Typography.Paragraph size="xs" color="muted" truncate>
                  {entry.description || entry.body}
                </Typography.Paragraph>
              </div>
              <div className="flex items-center" style={{ gap: 4, flexWrap: 'nowrap' }}>
                <HeroButton variant="ghost" size="sm" onPress={() => startEdit(entry)}>
                  {t({ en: 'Edit', zh: '编辑' })}
                </HeroButton>
                <HeroButton
                  variant="danger-soft"
                  size="sm"
                  isPending={remove.isPending}
                  onPress={() => remove.mutate(entry.id)}
                >
                  {remove.isPending ? <HeroSpinner size="sm" color="current" /> : null}
                  {t({ en: 'Delete', zh: '删除' })}
                </HeroButton>
              </div>
            </div>
          ))}
        {templates.data && !mine.length && (
          <Typography.Paragraph size="sm" color="muted">
            {t({
              en: 'No templates yet. Create one above; it will appear in the / menu.',
              zh: '暂无模板，在上方新建后会出现在 / 菜单中。',
            })}
          </Typography.Paragraph>
        )}
      </div>
    </div>
  );
}
