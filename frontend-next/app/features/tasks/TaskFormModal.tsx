import { useState } from 'react';
import {
  Alert,
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { CircleAlert } from 'lucide-react';
import { useLanguage } from '../../lib/language';
import { useCreateTaskMutation, useProjectsQuery, useUpdateTaskMutation } from './tasks.queries';
import { defaultNextRun, isoFromDateTimeLocal, readErrorMessage, toDateTimeLocal } from './tasks.utils';
import type { TaskTemplate } from './taskTemplates';
import type { ScheduledTask, TaskCreateInput, TaskUpdateInput } from './tasks.types';

const FREQUENCY_VALUES = ['once', 'hourly', 'daily', 'weekly', 'monthly'] as const;

function normalizeFrequency(value: string | undefined): string {
  return value && FREQUENCY_VALUES.includes(value as (typeof FREQUENCY_VALUES)[number])
    ? value
    : 'once';
}

function TaskForm({
  task,
  template,
  onClose,
  onSaved,
}: {
  task: ScheduledTask | null;
  template: TaskTemplate | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useLanguage();
  const projects = useProjectsQuery(true);
  const createTask = useCreateTaskMutation();
  const updateTask = useUpdateTaskMutation();
  const [title, setTitle] = useState(() =>
    task?.title ?? (template ? t(template.title) : ''),
  );
  const [prompt, setPrompt] = useState(() =>
    task?.prompt ?? (template ? t(template.prompt) : ''),
  );
  const [projectId, setProjectId] = useState(() => task?.projectId ?? '');
  const [frequency, setFrequency] = useState(() =>
    normalizeFrequency(task?.frequency ?? template?.frequency),
  );
  const [nextRunAt, setNextRunAt] = useState(() =>
    task ? toDateTimeLocal(task.nextRunAt) : defaultNextRun(),
  );
  const [notificationEnabled, setNotificationEnabled] = useState(
    () => task?.notificationConfig?.enabled !== false,
  );
  const [formError, setFormError] = useState<string | null>(null);

  const pending = task ? updateTask.isPending : createTask.isPending;

  const frequencyOptions = [
    { value: 'once', label: t({ en: 'Once', zh: '一次' }) },
    { value: 'hourly', label: t({ en: 'Hourly', zh: '每小时' }) },
    { value: 'daily', label: t({ en: 'Daily', zh: '每天' }) },
    { value: 'weekly', label: t({ en: 'Weekly', zh: '每周' }) },
    { value: 'monthly', label: t({ en: 'Monthly', zh: '每月' }) },
  ];

  const submit = async () => {
    setFormError(null);
    if (!title.trim()) {
      setFormError(t({ en: 'Enter a task title.', zh: '请输入任务标题。' }));
      return;
    }
    const nextRunIso = isoFromDateTimeLocal(nextRunAt);
    if (!nextRunIso) {
      setFormError(t({ en: 'Choose a valid first run time.', zh: '请选择有效的首次运行时间。' }));
      return;
    }

    const notificationConfig = {
      ...(task?.notificationConfig ?? {}),
      enabled: notificationEnabled,
      channels: task?.notificationConfig?.channels ?? [],
    };

    const payload: TaskCreateInput = {
      title: title.trim(),
      prompt: prompt.trim(),
      projectId: projectId || null,
      frequency,
      /* The scheduler executes only once/hourly/daily/weekly/monthly; it does
       * not evaluate cron expressions, so this client never offers one. */
      cronExpression: null,
      nextRunAt: nextRunIso,
      notificationConfig,
    };

    try {
      if (task) {
        const update: TaskUpdateInput = { ...payload };
        await updateTask.mutateAsync({ id: task.id, input: update });
      } else {
        await createTask.mutateAsync(payload);
      }
      onSaved();
      onClose();
    } catch (error) {
      setFormError(
        readErrorMessage(
          error,
          task
            ? t({ en: 'Could not save the task.', zh: '未能保存任务。' })
            : t({ en: 'Could not create the task.', zh: '未能创建任务。' }),
        ),
      );
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Stack gap="md">
        <TextInput
          label={t({ en: 'Task', zh: '任务' })}
          description={t({
            en: 'A short name so you can recognise it in the list.',
            zh: '用于在列表中识别任务的简短名称。',
          })}
          placeholder={t({ en: 'Send me a weekly study plan', zh: '每周发送学习计划' })}
          value={title}
          maxLength={120}
          required
          onChange={(event) => setTitle(event.currentTarget.value)}
        />

        <Textarea
          label={t({ en: 'Prompt', zh: '提示词' })}
          description={t({
            en: 'What should Socrates do when this task runs?',
            zh: '任务运行时希望 Socrates 做什么？',
          })}
          placeholder={t({
            en: 'Review what I studied this week and suggest three practice problems.',
            zh: '回顾我本周学习的内容，并给出三道练习题。',
          })}
          value={prompt}
          minRows={3}
          maxRows={8}
          onChange={(event) => setPrompt(event.currentTarget.value)}
        />

        <Select
          label={t({ en: 'Project', zh: '项目' })}
          description={
            projects.isError
              ? t({
                  en: 'Projects could not be loaded. The task can still be saved without one.',
                  zh: '项目加载失败；任务仍可在不关联项目的情况下保存。',
                })
              : t({
                  en: 'Optional. The task runs with the project chosen here.',
                  zh: '可选。任务会在所选项目的上下文中运行。',
                })
          }
          data={[
            { value: '', label: t({ en: 'No project', zh: '不关联项目' }) },
            ...(projects.data?.projects ?? []).map((project) => ({
              value: project.id,
              label: project.name,
            })),
          ]}
          value={projectId}
          searchable
          allowDeselect={false}
          disabled={projects.isPending}
          onChange={(value) => setProjectId(value ?? '')}
        />

        <Select
          label={t({ en: 'Repeat', zh: '重复' })}
          data={frequencyOptions}
          value={frequency}
          allowDeselect={false}
          onChange={(value) => setFrequency(normalizeFrequency(value ?? 'once'))}
        />

        <TextInput
          label={t({ en: 'First run', zh: '首次运行' })}
          description={t({
            en: 'The first time the scheduler should run this task. Later runs follow the repeat setting.',
            zh: '调度器首次运行此任务的时间；之后按重复设置运行。',
          })}
          type="datetime-local"
          value={nextRunAt}
          required
          onChange={(event) => setNextRunAt(event.currentTarget.value)}
        />

        <Switch
          label={t({ en: 'Notify me', zh: '通知我' })}
          description={t({
            en: 'Keep the existing notification channels and enable or disable notifications for this task.',
            zh: '保留现有通知渠道，并启用或停用此任务的通知。',
          })}
          checked={notificationEnabled}
          onChange={(event) => setNotificationEnabled(event.currentTarget.checked)}
        />

        <Text size="xs" c="dimmed">
          {t({
            en: 'Scheduled runs execute server-side with server-enforced limits. Provider API keys are never included in task payloads.',
            zh: '计划任务在服务器端执行，并受服务器限制；任务内容不会包含服务商 API 密钥。',
          })}
        </Text>

        {formError ? (
          <Alert color="red" variant="light" icon={<CircleAlert size={18} />}>
            {formError}
          </Alert>
        ) : null}

        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={pending}>
            {t({ en: 'Cancel', zh: '取消' })}
          </Button>
          <Button type="submit" loading={pending} disabled={!title.trim()}>
            {task
              ? t({ en: 'Save task', zh: '保存任务' })
              : t({ en: 'Create task', zh: '创建任务' })}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

export function TaskFormModal({
  opened,
  task,
  template,
  onClose,
  onSaved,
}: {
  opened: boolean;
  task: ScheduledTask | null;
  template: TaskTemplate | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useLanguage();
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={task ? t({ en: 'Edit task', zh: '编辑任务' }) : t({ en: 'New task', zh: '新建任务' })}
      size="lg"
      centered
    >
      {opened ? (
        <TaskForm
          key={`${task?.id ?? 'new'}:${template?.id ?? 'none'}`}
          task={task}
          template={template}
          onClose={onClose}
          onSaved={onSaved}
        />
      ) : null}
    </Modal>
  );
}
