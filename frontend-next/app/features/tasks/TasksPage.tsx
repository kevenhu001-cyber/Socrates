import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Center,
  Container,
  Group,
  Loader,
  Modal,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { ArrowUpRight, BookOpen, CalendarClock, CircleAlert, Plus, Search } from 'lucide-react';
import { useParams } from 'react-router';
import { useLanguage } from '../../lib/language';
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

interface Banner {
  color: 'teal' | 'red';
  message: string;
}

export default function TasksPage() {
  const t = useLanguage();
  const { section } = useParams<{ section?: string }>();
  const tasks = useTasksQuery();
  const runTask = useRunTaskMutation();
  const setStatus = useSetTaskStatusMutation();
  const deleteTask = useDeleteTaskMutation();
  const [scope, setScope] = useState<Scope>(() => (section === 'active' ? 'active' : 'all'));
  const [query, setQuery] = useState('');
  const [formOpen, setFormOpen] = useState(() => section === 'new');
  const [editingTask, setEditingTask] = useState<ScheduledTask | null>(null);
  const [template, setTemplate] = useState<TaskTemplate | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScheduledTask | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);

  useEffect(() => {
    if (section === 'active') setScope('active');
    if (section === 'new') setFormOpen(true);
  }, [section]);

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
  const searching = query.trim().length > 0;

  const openCreate = (selectedTemplate: TaskTemplate | null = null) => {
    setEditingTask(null);
    setTemplate(selectedTemplate);
    setFormOpen(true);
  };

  const openEdit = (task: ScheduledTask) => {
    setEditingTask(task);
    setTemplate(null);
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

  return (
    <Container size="lg" py="xl">
      <Stack gap="lg">
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div>
            <Title order={1}>{t({ en: 'Scheduled', zh: '计划任务' })}</Title>
            <Text size="sm" c="dimmed" mt={4}>
              {t({
                en: 'Reminders, recurring plans, and checklists that run on your account.',
                zh: '在账户中运行的提醒、周期计划和清单。',
              })}
            </Text>
          </div>
          <Button leftSection={<Plus size={16} />} onClick={() => openCreate()}>
            {t({ en: 'New task', zh: '新建任务' })}
          </Button>
        </Group>

        {banner ? (
          <Alert
            color={banner.color}
            variant="light"
            withCloseButton
            onClose={() => setBanner(null)}
            icon={banner.color === 'red' ? <CircleAlert size={18} /> : <CalendarClock size={18} />}
          >
            {banner.message}
          </Alert>
        ) : null}

        {hasTasks ? (
          <Group justify="space-between" align="center" wrap="wrap">
            <TextInput
              aria-label={t({ en: 'Search tasks', zh: '搜索任务' })}
              placeholder={t({ en: 'Search tasks', zh: '搜索任务' })}
              leftSection={<Search size={16} />}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              style={{ flex: 1, minWidth: 220 }}
            />
            <Group gap="sm">
              <Badge color="gray" variant="light">
                {t({ en: `${visibleTasks.length} shown`, zh: `显示 ${visibleTasks.length} 个` })}
              </Badge>
              <SegmentedControl
                value={scope}
                data={[
                  { value: 'all', label: t({ en: 'All', zh: '全部' }) },
                  { value: 'active', label: t({ en: 'Active', zh: '运行中' }) },
                ]}
                onChange={(value) => setScope(value === 'active' ? 'active' : 'all')}
              />
            </Group>
          </Group>
        ) : null}

        {tasks.isPending ? (
          <Center py="xl">
            <Stack align="center" gap="xs">
              <Loader size="sm" />
              <Text size="sm" c="dimmed">
                {t({ en: 'Loading tasks', zh: '正在加载任务' })}
              </Text>
            </Stack>
          </Center>
        ) : tasks.error ? (
          <Alert color="red" variant="light" icon={<CircleAlert size={18} />}>
            <Stack gap="sm" align="flex-start">
              <Text size="sm">
                {readErrorMessage(
                  tasks.error,
                  t({
                    en: 'Tasks could not be loaded. If you are signed out, sign in and try again.',
                    zh: '任务加载失败。如果尚未登录，请登录后重试。',
                  }),
                )}
              </Text>
              <Button size="xs" variant="light" onClick={() => void tasks.refetch()}>
                {t({ en: 'Retry', zh: '重试' })}
              </Button>
            </Stack>
          </Alert>
        ) : !hasTasks ? (
          <Stack gap="md" maw={620} w="100%" mx="auto">
            <Stack align="center" gap="xs" py="lg">
              <CalendarClock size={36} strokeWidth={1.6} />
              <Title order={2} size="h3">{t({ en: 'Plan a recurring task', zh: '安排周期任务' })}</Title>
              <Text size="sm" c="dimmed" ta="center">
                {t({ en: 'Choose a starter or write a task of your own.', zh: '从以下示例开始，或编写自己的任务。' })}
              </Text>
            </Stack>
            {TASK_TEMPLATES.map((preset) => (
              <Paper key={preset.id} component="button" type="button" onClick={() => openCreate(preset)}
                withBorder bg="var(--sc-panel)" p="md" radius="lg" ta="left" style={{ cursor: 'pointer' }}>
                <Group wrap="nowrap">
                  <BookOpen size={20} strokeWidth={1.7} />
                  <Stack gap={3} flex={1}>
                    <Text fw={600}>{t(preset.title)}</Text>
                    <Text size="sm" c="dimmed">{t(preset.description)}</Text>
                  </Stack>
                  <ArrowUpRight size={17} />
                </Group>
              </Paper>
            ))}
          </Stack>
        ) : visibleTasks.length === 0 ? (
          <Paper withBorder radius="md" p="lg">
            <Stack align="center" gap="sm">
              <Text size="sm" c="dimmed">
                {searching
                  ? t({ en: 'No tasks match this search.', zh: '没有匹配此搜索的任务。' })
                  : t({
                      en: 'No active tasks. Switch to All to see paused and completed tasks.',
                      zh: '没有运行中的任务。切换到“全部”查看已暂停和已完成的任务。',
                    })}
              </Text>
              <Button
                variant="light"
                size="xs"
                onClick={() => {
                  setQuery('');
                  setScope('all');
                }}
              >
                {t({ en: 'Clear filters', zh: '清除筛选' })}
              </Button>
            </Stack>
          </Paper>
        ) : (
          <Stack gap="sm">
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
          </Stack>
        )}
      </Stack>

      <TaskFormModal
        opened={formOpen}
        task={editingTask}
        template={template}
        onClose={closeForm}
        onSaved={() =>
          setBanner({
            color: 'teal',
            message: editingTask
              ? t({ en: 'Task saved.', zh: '任务已保存。' })
              : t({ en: 'Task created.', zh: '任务已创建。' }),
          })
        }
      />

      <Modal
        opened={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title={t({ en: 'Delete this task?', zh: '删除此任务？' })}
        centered
      >
        <Stack gap="md">
          <Text size="sm">
            {t({
              en: 'This removes the scheduled task. Past run results stay in your chats. This cannot be undone.',
              zh: '这会删除计划任务；历史运行结果仍保留在对话中。此操作无法撤销。',
            })}
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setDeleteTarget(null)}>
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button color="red" loading={deleteTask.isPending} onClick={() => void confirmDelete()}>
              {t({ en: 'Delete task', zh: '删除任务' })}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Container>
  );
}
