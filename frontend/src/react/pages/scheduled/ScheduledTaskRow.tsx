import { Button as UiButton } from '../../ui/Button';
import { Icon } from '../../icons/Icon';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import type { ScheduledTask } from './types';
import { formatScheduledTime, scheduledStatusLabel, scheduledText } from './scheduled.copy';

interface ScheduledTaskRowProps {
  task: ScheduledTask;
  onEdit: (id: string) => void;
  onRun: (id: string) => void;
  onToggle: (id: string, pause: boolean) => void;
  onRemove: (id: string) => void;
}

export function ScheduledTaskRow({
  task,
  onEdit,
  onRun,
  onToggle,
  onRemove,
}: ScheduledTaskRowProps) {
  const active = task.status === 'pending' || task.status === 'active';
  const detailParts = [
    task.agentKind === 'codex' ? 'Agent' : null,
    scheduledStatusLabel(task.status, active) +
      ' · ' +
      scheduledText('scheduled.freq.' + (task.frequency || 'once'), task.frequency || 'once'),
    active ? formatScheduledTime(task.nextRunAt) : null,
    task.lastRunAt
      ? scheduledText('scheduled.lastRun', 'Last run') + ' ' + formatScheduledTime(task.lastRunAt)
      : null,
  ].filter(Boolean);

  return (
    <div className="workspace-row task-row">
      <span className="workspace-row-icon">
        <Icon name="calendar" size={20} />
      </span>
      <UiButton type="button" className="task-main" onClick={() => onEdit(task.id)}>
        <span className="workspace-row-copy">
          <strong>{task.title}</strong>
          <span>
            <i
              className={
                'task-status' + (active ? ' on' : '') + (task.status === 'failed' ? ' failed' : '')
              }
            />
            {detailParts.join(' · ')}
          </span>
        </span>
      </UiButton>
      <UiButton
        type="button"
        className="workspace-row-action task-inline-action"
        onClick={() => onRun(task.id)}
        aria-label={scheduledText('scheduled.runNowAria', 'Run task now')}
      >
        {scheduledText('scheduled.runNow', 'Run now')}
      </UiButton>
      <UiButton
        type="button"
        className="workspace-row-action task-inline-action"
        onClick={() => onToggle(task.id, active)}
        aria-label={
          active
            ? scheduledText('scheduled.pause', 'Pause task')
            : scheduledText('scheduled.resume', 'Resume task')
        }
      >
        {active
          ? scheduledText('scheduled.pause', 'Pause')
          : scheduledText('scheduled.resume', 'Resume')}
      </UiButton>
      <UiButton
        type="button"
        className="workspace-row-action task-inline-action"
        onClick={() => onRemove(task.id)}
        aria-label={scheduledText('scheduled.deleteAria', 'Delete task')}
      >
        {scheduledText('scheduled.delete', 'Delete')}
      </UiButton>
      <div className="task-mobile-actions">
        <Menu modal={false}>
          <Menu.Trigger>
            <UiButton
              type="button"
              className="task-more-btn"
              aria-label={task.title + ' · ' + scheduledText('sidebar.nav.more', 'More')}
            >
              <Icon name="more" size={20} />
            </UiButton>
          </Menu.Trigger>
          <Menu.Content align="end" minWidth={176}>
            <Menu.Item className="flex items-center gap-2" onSelect={() => onRun(task.id)}>
              <Icon name="play" size={16} />
              {scheduledText('scheduled.runNow', 'Run now')}
            </Menu.Item>
            <Menu.Item
              className="flex items-center gap-2"
              onSelect={() => onToggle(task.id, active)}
            >
              {active ? <Icon name="pause" size={16} /> : <Icon name="play" size={16} />}
              {active
                ? scheduledText('scheduled.pause', 'Pause')
                : scheduledText('scheduled.resume', 'Resume')}
            </Menu.Item>
            <Menu.Item
              className="flex items-center gap-2 text-destructive"
              onSelect={() => onRemove(task.id)}
            >
              <Icon name="trash" size={16} />
              {scheduledText('scheduled.delete', 'Delete')}
            </Menu.Item>
          </Menu.Content>
        </Menu>
      </div>
    </div>
  );
}
