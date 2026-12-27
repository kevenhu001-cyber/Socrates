import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';
import { useId, useState } from 'react';
import directory from '../workspace/directory.module.css';

import { Card } from '@heroui/react/card';
import { Badge } from '../../ui/Status';
import { Menu } from '../../ui/Menu';
import { IconButton } from '../../ui/IconButton';
import {
  ChevronDownIcon,
  EllipsisIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  TrashIcon,
} from '../../ui/icons';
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
}: Readonly<{
  task: ScheduledTask;
  running: boolean;
  toggling: boolean;
  onEdit: (task: ScheduledTask) => void;
  onRun: (task: ScheduledTask) => void;
  onToggle: (task: ScheduledTask, pause: boolean) => void;
  onDelete: (task: ScheduledTask) => void;
}>) {
  const t = useLanguage();
  const active = isTaskActive(task.status);
  const [promptExpanded, setPromptExpanded] = useState(false);
  const promptId = useId();
  const longPrompt = task.prompt.length > 160;
  const details = [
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
    <Card className={directory.row}>
      <div
        className="flex gap-4"
        style={{ alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'nowrap' }}
      >
        <div className="flex flex-col" style={{ gap: 4, flex: 1, minWidth: 0 }}>
          <div className="flex items-center flex-wrap" style={{ gap: '0.5rem' }}>
            <Typography.Paragraph size="sm" style={{ fontWeight: 600 }}>
              {task.title}
            </Typography.Paragraph>
            <Badge size="xs" color={taskStatusColor(task.status)} variant="light">
              {statusText(task.status, t)}
            </Badge>
            {task.notificationConfig?.enabled === false ? (
              <Badge size="xs" color="gray" variant="secondary">
                {t({ en: 'Notifications off', zh: '通知已关' })}
              </Badge>
            ) : null}
          </div>
          {task.prompt ? (
            <div>
              <Typography.Paragraph
                size="sm"
                color="muted"
                style={{
                  display: '-webkit-box',
                  overflow: 'hidden',
                  WebkitBoxOrient: 'vertical',
                  WebkitLineClamp: promptExpanded ? undefined : 2,
                }}
                id={promptId}
              >
                {task.prompt}
              </Typography.Paragraph>
              {longPrompt ? (
                <HeroButton
                  variant="ghost"
                  type="button"
                  className={directory.inlineDisclosure}
                  aria-expanded={promptExpanded}
                  aria-controls={promptId}
                  onPress={() => setPromptExpanded((expanded) => !expanded)}
                >
                  {promptExpanded
                    ? t({ en: 'Show less', zh: '收起' })
                    : t({ en: 'Show more', zh: '展开全文' })}
                  <ChevronDownIcon size={13} aria-hidden />
                </HeroButton>
              ) : null}
            </div>
          ) : null}
          <Typography.Paragraph size="xs" color="muted">
            {details.join(' · ')}
          </Typography.Paragraph>
        </div>
        <div className="flex items-center" style={{ gap: 4, flexWrap: 'nowrap' }}>
          <IconButton
            tooltip={t({ en: 'Run now', zh: '立即运行' })}
            label={t({ en: 'Run now', zh: '立即运行' })}
            isPending={running}
            onClick={() => onRun(task)}
          >
            <PlayIcon size={16} />
          </IconButton>
          <Menu position="bottom-end">
            <Menu.Target>
              <IconButton
                label={t({ en: `More actions for ${task.title}`, zh: `${task.title}的更多操作` })}
              >
                <EllipsisIcon size={18} />
              </IconButton>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<PencilIcon size={16} />} onClick={() => onEdit(task)}>
                {t({ en: 'Edit task', zh: '编辑任务' })}
              </Menu.Item>
              <Menu.Item
                leftSection={active ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
                disabled={toggling}
                onClick={() => onToggle(task, active)}
              >
                {active
                  ? t({ en: 'Pause task', zh: '暂停任务' })
                  : t({ en: 'Resume task', zh: '恢复任务' })}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                color="red"
                leftSection={<TrashIcon size={16} />}
                onClick={() => onDelete(task)}
              >
                {t({ en: 'Delete task', zh: '删除任务' })}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </div>
      </div>
    </Card>
  );
}
