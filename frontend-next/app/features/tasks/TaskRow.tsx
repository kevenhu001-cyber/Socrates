import {
  ActionIcon,
  Badge,
  Group,
  Paper,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import { Pause, Pencil, Play, Trash2 } from 'lucide-react';
import { useLanguage } from '../../lib/language';
import { formatDateTime, isTaskActive, taskStatusColor } from './tasks.utils';
import type { ScheduledTask } from './tasks.types';

function statusText(status: string, t: (text: { en: string; zh: string }) => string): string {
  switch (status) {
    case 'active':
      return t({ en: 'Active', zh: '运行中' });
    case 'pending':
      return t({ en: 'Pending', zh: '待运行' });
    case 'paused':
      return t({ en: 'Paused', zh: '已暂停' });
    case 'completed':
      return t({ en: 'Completed', zh: '已完成' });
    case 'failed':
      return t({ en: 'Failed', zh: '失败' });
    default:
      return status;
  }
}

function frequencyText(frequency: string, t: (text: { en: string; zh: string }) => string): string {
  switch (frequency) {
    case 'once':
      return t({ en: 'Once', zh: '一次' });
    case 'hourly':
      return t({ en: 'Hourly', zh: '每小时' });
    case 'daily':
      return t({ en: 'Daily', zh: '每天' });
    case 'weekly':
      return t({ en: 'Weekly', zh: '每周' });
    case 'monthly':
      return t({ en: 'Monthly', zh: '每月' });
    case 'custom':
      return t({ en: 'Custom', zh: '自定义' });
    default:
      return frequency || t({ en: 'Once', zh: '一次' });
  }
}

export function TaskRow({
  task,
  running,
  toggling,
  onEdit,
  onRun,
  onToggle,
  onDelete,
}: {
  task: ScheduledTask;
  running: boolean;
  toggling: boolean;
  onEdit: (task: ScheduledTask) => void;
  onRun: (task: ScheduledTask) => void;
  onToggle: (task: ScheduledTask, pause: boolean) => void;
  onDelete: (task: ScheduledTask) => void;
}) {
  const t = useLanguage();
  const active = isTaskActive(task.status);
  const details = [
    statusText(task.status, t),
    frequencyText(task.frequency, t),
    active && task.nextRunAt
      ? `${t({ en: 'Next', zh: '下次' })} ${formatDateTime(task.nextRunAt)}`
      : null,
    task.lastRunAt
      ? `${t({ en: 'Last run', zh: '上次运行' })} ${formatDateTime(task.lastRunAt)}`
      : null,
    `${t({ en: 'Runs', zh: '运行次数' })} ${task.runCount}`,
  ].filter(Boolean);

  return (
    <Paper withBorder radius="md" p="md">
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
          <Group gap="xs">
            <Text fw={600} size="sm">
              {task.title}
            </Text>
            <Badge size="xs" color={taskStatusColor(task.status)} variant="light">
              {statusText(task.status, t)}
            </Badge>
            {task.notificationConfig?.enabled === false ? (
              <Badge size="xs" color="gray" variant="outline">
                {t({ en: 'Notifications off', zh: '通知已关' })}
              </Badge>
            ) : null}
          </Group>
          {task.prompt ? (
            <Text size="sm" c="dimmed" lineClamp={2}>
              {task.prompt}
            </Text>
          ) : null}
          <Text size="xs" c="dimmed">
            {details.join(' · ')}
          </Text>
        </Stack>
        <Group gap={4} wrap="nowrap">
          <Tooltip label={t({ en: 'Run now', zh: '立即运行' })}>
            <ActionIcon
              variant="subtle"
              aria-label={t({ en: 'Run now', zh: '立即运行' })}
              loading={running}
              onClick={() => onRun(task)}
            >
              <Play size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip
            label={
              active
                ? t({ en: 'Pause task', zh: '暂停任务' })
                : t({ en: 'Resume task', zh: '恢复任务' })
            }
          >
            <ActionIcon
              variant="subtle"
              aria-label={
                active
                  ? t({ en: 'Pause task', zh: '暂停任务' })
                  : t({ en: 'Resume task', zh: '恢复任务' })
              }
              loading={toggling}
              onClick={() => onToggle(task, active)}
            >
              {active ? <Pause size={16} /> : <Play size={16} />}
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t({ en: 'Edit task', zh: '编辑任务' })}>
            <ActionIcon
              variant="subtle"
              aria-label={t({ en: 'Edit task', zh: '编辑任务' })}
              onClick={() => onEdit(task)}
            >
              <Pencil size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t({ en: 'Delete task', zh: '删除任务' })}>
            <ActionIcon
              variant="subtle"
              color="red"
              aria-label={t({ en: 'Delete task', zh: '删除任务' })}
              onClick={() => onDelete(task)}
            >
              <Trash2 size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Group>
    </Paper>
  );
}
