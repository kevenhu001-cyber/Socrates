import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Typography } from '@heroui/react/typography';


import { Alert } from '../../ui/Alert';
import { DirectoryEmpty, DirectoryHeader, DirectoryRowsSkeleton, DirectorySearch, DirectorySegments } from '../workspace/DirectoryFrame';
import directory from '../workspace/directory.module.css';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { Button as HeroButton } from '@heroui/react/button';
import { Modal } from '../../ui/Modal';
import { useMediaQuery } from '@mantine/hooks';
import { useNavigate, useParams } from 'react-router';
import { useLanguage } from '../../lib/language';
import { EmptyState } from '../../ui/EmptyState';
import { AlertIcon, CalendarCheckIcon, FileTextIcon, LearningIcon, PlusIcon, ProjectsIcon, ScheduledIcon, SearchIcon } from '../../ui/icons';
import { TaskFormModal } from './TaskFormModal';
import { TaskRow } from './TaskRow';
import { TASK_TEMPLATES, type TaskTemplate } from './taskTemplates';
import {
  useDeleteTaskMutation,
  useRunTaskMutation,
  useSetTaskStatusMutation,
  useTasksQuery,
} from './tasks.queries';
import { isTaskActive, readErrorMessage } from './tasks.utils';
import type { ScheduledTask } from './tasks.types';

type Scope = 'all' | 'active';

function frequencyTextZh(frequency: TaskTemplate['frequency']) {
  switch (frequency) {
    case 'hourly': return '每小时';
    case 'daily': return '每天';
    case 'weekly': return '每周';
    case 'monthly': return '每月';
    default: return '一次性';
  }
}

const templateIcons = {
  document: FileTextIcon,
  reminder: ScheduledIcon,
  study: LearningIcon,
  project: ProjectsIcon,
} as const;

interface Banner {
  color: 'teal' | 'red';
  message: string;
}

export default function TasksPage() {
  const t = useLanguage();
  const navigate = useNavigate();
  const { section } = useParams<{ section?: string }>();
  const tasks = useTasksQuery();
  const runTask = useRunTaskMutation();
  const setStatus = useSetTaskStatusMutation();
  const deleteTask = useDeleteTaskMutation();
  const scope: Scope = section === 'active' ? 'active' : 'all';
  const [query, setQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<ScheduledTask | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScheduledTask | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);

  const openCreate = useCallback((selectedTemplate: TaskTemplate | null = null, replace = false) => {
    const prompt = selectedTemplate
      ? t({
          en: `I want to create a ${selectedTemplate.frequency} scheduled task: ${t(selectedTemplate.prompt)} Ask me for any missing concrete time or details first, then create it once everything is clear.`,
          zh: `我想创建一个${frequencyTextZh(selectedTemplate.frequency)}定时任务：${t(selectedTemplate.prompt)}。请先问我缺少的具体时间和细节，确认清楚后再帮我创建。`,
        })
      : t({
          en: 'I want to create a scheduled task. Please ask me what it should do, when it should first run, and how often it should repeat; once everything is clear, create it for me.',
          zh: '我想创建一个定时任务。请问我需要它做什么、首次什么时候运行、按什么频率重复；确认清楚后再帮我创建。',
        });
    void navigate('/', { replace, state: { composePrompt: prompt, composeSend: true } });
  }, [navigate, t]);

  useEffect(() => {
    if (section === 'new') openCreate(null, true);
  }, [section, openCreate]);

  const changeScope = (next: Scope) => {
    if (next !== scope) void navigate(next === 'active' ? '/scheduled/active' : '/scheduled', { preventScrollReset: true });
  };

  const visibleTasks = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return (tasks.data?.tasks ?? []).filter((task) => {
      if (scope === 'active' && !isTaskActive(task.status)) return false;
      if (!needle) return true;
      return `${task.title} ${task.prompt}`.toLocaleLowerCase().includes(needle);
    });
  }, [tasks.data?.tasks, query, scope]);

  const allTasks = tasks.data?.tasks ?? [];
  const hasTasks = allTasks.length > 0;
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const showStarters = mobile && tasks.isSuccess && !hasTasks;
  const searching = query.trim().length > 0;

  const openEdit = (task: ScheduledTask) => {
    setEditingTask(task);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
  };

  const run = (task: ScheduledTask) => {
    setBanner(null);
    runTask.mutate(task.id, {
      onSuccess: () =>
        setBanner({
          color: 'teal',
          message: t({
            en: 'Task ran. Its result is available in your recent chats.',
            zh: '任务已运行，结果可在最近的对话中查看。',
          }),
        }),
      onError: (error) =>
        setBanner({
          color: 'red',
          message: readErrorMessage(
            error,
            t({ en: 'Could not run this task.', zh: '未能运行此任务。' }),
          ),
        }),
    });
  };

  const toggle = (task: ScheduledTask, pause: boolean) => {
    setBanner(null);
    setStatus.mutate(
      { id: task.id, status: pause ? 'paused' : 'active' },
      {
        onSuccess: () =>
          setBanner({
            color: 'teal',
            message: pause
              ? t({ en: 'Task paused.', zh: '任务已暂停。' })
              : t({ en: 'Task resumed.', zh: '任务已恢复。' }),
          }),
        onError: (error) =>
          setBanner({
            color: 'red',
            message: readErrorMessage(
              error,
              t({ en: 'Could not update this task.', zh: '未能更新此任务。' }),
            ),
          }),
      },
    );
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setBanner(null);
    try {
      await deleteTask.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
      setBanner({ color: 'teal', message: t({ en: 'Task deleted.', zh: '任务已删除。' }) });
    } catch (error) {
      setBanner({
        color: 'red',
        message: readErrorMessage(
          error,
          t({ en: 'Could not delete this task.', zh: '未能删除此任务。' }),
        ),
      });
    }
  };

  const createButton = <HeroButton size="lg" onPress={() => openCreate()}>
    <PlusIcon size={18} />
    {t({ en: 'New task', zh: '新建任务' })}
  </HeroButton>;
  return (
    <div className={directory.page} data-task-starters={showStarters || undefined}>
      <div className="flex flex-col" style={{ gap: "1.25rem" }}>
        {!showStarters && <DirectoryHeader
          title={t({ en: 'Scheduled tasks', zh: '定时任务' })}
          action={createButton}
        />}

        {banner ? (
          <Alert
            color={banner.color}
            withCloseButton
            onClose={() => setBanner(null)}
            icon={banner.color === 'red' ? <AlertIcon size={18} /> : <ScheduledIcon size={18} />}
          >
            {banner.message}
          </Alert>
        ) : null}

        {hasTasks ? (
          <div className={["flex items-center flex-wrap gap-4", directory.toolbar].filter(Boolean).join(' ')}>
            <DirectorySearch label={t({ en: 'Search tasks', zh: '搜索任务' })} value={query} onChange={setQuery} />
            <DirectorySegments value={scope} onChange={changeScope}
              aria-label={t({ en: 'Task filter', zh: '任务筛选' })}>
              <DirectorySegments.Option value="all">{t({ en: 'All', zh: '全部' })}</DirectorySegments.Option>
              <DirectorySegments.Option value="active">{t({ en: 'Active', zh: '运行中' })}</DirectorySegments.Option>
            </DirectorySegments>
          </div>
        ) : null}

        {tasks.isPending ? (
          <DirectoryRowsSkeleton label={t({ en: 'Loading tasks', zh: '正在加载任务' })} />
        ) : tasks.error ? (
          <Alert color="red" icon={<AlertIcon size={18} />}>
            <div className="flex flex-col" style={{ gap: "0.75rem", alignItems: "flex-start" }}>
              <Typography.Paragraph size="sm">
                {readErrorMessage(
                  tasks.error,
                  t({
                    en: 'Tasks could not be loaded. If you are signed out, sign in and try again.',
                    zh: '任务加载失败。如果尚未登录，请登录后重试。',
                  }),
                )}
              </Typography.Paragraph>
              <HeroButton variant="secondary" size="sm" onPress={() => void tasks.refetch()}>
                {t({ en: 'Retry', zh: '重试' })}
              </HeroButton>
            </div>
          </Alert>
        ) : !hasTasks ? (
          <div className="flex flex-col" style={{ gap: 0, maxWidth: 560, width: "100%", marginInline: "auto" }}>
            <EmptyState
              size={showStarters ? 'page' : 'panel'}
              headingLevel={showStarters ? 1 : 2}
              icon={showStarters ? <CalendarCheckIcon size={46} /> : <ScheduledIcon size={24} />}
              title={t({ en: 'Plan a recurring task', zh: showStarters ? '安排任务' : '安排周期任务' })}
              description={showStarters
                ? t({ en: 'Socrates can handle recurring tasks for you.', zh: 'Socrates 可以帮你处理持续性任务，省去重复操作。' })
                : t({
                    en: 'Choose a starter, or describe the task in conversation. Socrates will confirm the timing and create it for you.',
                    zh: '选择一个示例，或在对话中描述任务。Socrates 会确认时间并为你创建。',
                  })}
            />
            <div className={directory.starterGroup}>
              {TASK_TEMPLATES.map((preset) => {
                const TemplateIcon = templateIcons[preset.icon];
                return <HeroButton key={preset.id} variant="ghost" onPress={() => openCreate(preset)}
                  className={directory.starter}>
                  <div className="flex items-center gap-4" style={{ flexWrap: "nowrap" }}>
                    <span className={directory.starterIcon} aria-hidden="true">
                      <TemplateIcon size={19} />
                    </span>
                    <div className={["flex flex-col", directory.starterText].filter(Boolean).join(' ')} style={{ gap: 3, flex: 1 }}>
                      <Typography.Paragraph style={{ fontWeight: 600 }}>{t(preset.title)}</Typography.Paragraph>
                      <Typography.Paragraph size="sm" color="muted">{t(preset.description)}</Typography.Paragraph>
                    </div>
                  </div>
                </HeroButton>;
              })}
            </div>
            {showStarters && <div className="flex items-center flex-wrap gap-4" style={{ marginTop: "1.25rem", justifyContent: "center" }}>{createButton}</div>}
          </div>
        ) : visibleTasks.length === 0 ? (
          <DirectoryEmpty
            icon={searching ? <SearchIcon size={24} /> : <ScheduledIcon size={24} />}
            title={searching
              ? t({ en: 'No matching tasks', zh: '没有匹配的任务' })
              : t({ en: 'No active tasks', zh: '没有运行中的任务' })}
            description={searching
              ? t({ en: 'Clear the search or switch to All to see the whole list.', zh: '清除搜索或切换到“全部”查看完整列表。' })
              : t({
                  en: 'Paused and completed tasks are hidden here. Switch to All to see them.',
                  zh: '已暂停和已完成的任务不在此列出，切换到“全部”即可查看。',
                })}
            action={<HeroButton variant="secondary" size="sm"
              onPress={() => {
                setQuery('');
                changeScope('all');
              }}
            >
              {t({ en: 'Clear filters', zh: '清除筛选' })}
            </HeroButton>}
          />
        ) : (
          <div className="flex flex-col" style={{ gap: 0 }}>
            {visibleTasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                running={runTask.isPending && runTask.variables === task.id}
                toggling={setStatus.isPending && setStatus.variables?.id === task.id}
                onEdit={openEdit}
                onRun={run}
                onToggle={toggle}
                onDelete={setDeleteTarget}
              />
            ))}
          </div>
        )}
      </div>

      <TaskFormModal
        opened={formOpen}
        task={editingTask}
        onClose={closeForm}
        onSaved={() =>
          setBanner({
            color: 'teal',
            message: t({ en: 'Task saved.', zh: '任务已保存。' }),
          })
        }
      />

      <Modal
        opened={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title={t({ en: 'Delete this task?', zh: '删除此任务？' })}
        centered
      >
        <div className="flex flex-col" style={{ gap: "1rem" }}>
          <Typography.Paragraph size="sm">
            {t({
              en: 'This removes the scheduled task. Past run results stay in your chats. This cannot be undone.',
              zh: '这会删除计划任务；历史运行结果仍保留在对话中。此操作无法撤销。',
            })}
          </Typography.Paragraph>
          <div className="flex items-center flex-wrap gap-4" style={{ justifyContent: "flex-end" }}>
            <HeroButton variant="secondary" onPress={() => setDeleteTarget(null)}>
              {t({ en: 'Cancel', zh: '取消' })}
            </HeroButton>
            <HeroButton variant="danger" isPending={deleteTask.isPending} onPress={() => void confirmDelete()}>{deleteTask.isPending ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Delete task', zh: '删除任务' })}
            </HeroButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
