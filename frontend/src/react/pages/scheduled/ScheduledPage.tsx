import { Icon } from '../../icons/Icon';
import { shellHost } from '../../../ui/shellHosts.ts';
import { PageErrorState } from '../../ui/page/PageErrorState';
import { Button } from '../../ui/v3/button';
import { createRootSlot } from '../../lib/boot/ownedRoot';
import { useMemo, useState } from 'react';

import { useScheduledStore } from './scheduled.store';
import { openScheduledTaskForm } from '../workspace/workspace.dialogs';
import {
  deleteScheduledTask,
  loadScheduledTasks,
  runScheduledTask,
  toggleScheduledTask,
} from './scheduled.service';
import { ScheduledEmptyState } from './ScheduledEmptyState';
import { ScheduledRecommendations } from './ScheduledRecommendations';
import { ScheduledTaskList } from './ScheduledTaskList';
import { scheduledText } from './scheduled.copy';
import { WorkspaceLoadingView } from '../workspace/WorkspaceLoadingView';
import { PageSearchField } from '../../ui/page/PageSearchField';
import { PageTabs } from '../../ui/page/PageTabs';
import { PageShell } from '../../layout/PageShell';
import { getLegacyActions } from '../../legacy/gateway.ts';
import { focusComposer, setComposerMarkdown } from '../../../composer/controller.ts';
import { toggleAppMode } from '../../../app/lifecycle/mode.ts';

const PANEL_ID = 'scheduledPanel';

async function openSchedulingChat(
  prompt = scheduledText('scheduled.chatStarter', 'Help me schedule a task: '),
) {
  if (!(await getLegacyActions().navigation.startNewChat())) return;
  await toggleAppMode('chat');
  setComposerMarkdown('topic', prompt);
  focusComposer('topic');
}

export function ScheduledPage() {
  const snap = useScheduledStore();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'all' | 'active'>('all');
  const visibleTasks = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return snap.tasks.filter((task) => {
      if (scope === 'active' && task.status !== 'pending' && task.status !== 'active') return false;
      if (!needle) return true;
      return [task.title, task.prompt].filter(Boolean).join(' ').toLowerCase().includes(needle);
    });
  }, [snap.tasks, query, scope]);

  if (snap.loading && !snap.tasks.length) {
    return <WorkspaceLoadingView page="scheduled" />;
  }

  const title = scheduledText('scheduled.title', 'Scheduled');
  const description = scheduledText(
    'scheduled.subtitle',
    'Ask Socrates for reminders, recurring plans, and checklists.',
  );

  if (snap.error && snap.tasks.length === 0) {
    return (
      <PageShell
        titleId="scheduled-directory-title"
        title={title}
        description={description}
        className="scheduled-directory"
      >
        <PageErrorState
          title={scheduledText('scheduled.loadFailed', 'Tasks could not be loaded. Try again.')}
          retryLabel={scheduledText('common.retry', 'Retry')}
          onRetry={() => void loadScheduledTasks()}
        />
      </PageShell>
    );
  }

  const searching = query.trim().length > 0;
  const createTask = (prompt?: string) => void openSchedulingChat(prompt);

  const hasTasks = snap.tasks.length > 0;

  return (
    <PageShell
      titleId="scheduled-directory-title"
      title={title}
      description={hasTasks ? undefined : description}
      className="scheduled-directory"
      actions={
        <Button
          type="button"
          className="scheduled-discovery-create ui-page-primary-action"
          aria-label={scheduledText('scheduled.createInChat', 'Schedule in chat')}
          onClick={() => createTask()}
        >
          <Icon name="plus" aria-hidden="true" />
          <span>{scheduledText('scheduled.createInChat', 'Schedule in chat')}</span>
        </Button>
      }
      toolbar={
        hasTasks && (
          <>
            <PageSearchField
              label={scheduledText('scheduled.search', 'Search tasks')}
              query={query}
              onQuery={setQuery}
            />
            <div className="ui-page-toolbar-end">
              <PageTabs
                className="scheduled-filter-tabs"
                ariaLabel={scheduledText('scheduled.filter', 'Task filter')}
                value={scope}
                items={[
                  { value: 'all', label: scheduledText('scheduled.all', 'All') },
                  { value: 'active', label: scheduledText('scheduled.activeOnly', 'Active') },
                ]}
                onChange={setScope}
              />
            </div>
          </>
        )
      }
    >
      {snap.error ? (
        <PageErrorState
          compact
          title={scheduledText('scheduled.loadFailed', 'Tasks could not be loaded. Try again.')}
          retryLabel={scheduledText('common.retry', 'Retry')}
          onRetry={() => void loadScheduledTasks()}
        />
      ) : null}
      {!hasTasks ? (
        <ScheduledRecommendations onSelect={createTask} />
      ) : visibleTasks.length === 0 ? (
        <ScheduledEmptyState searching={searching} />
      ) : (
        <ScheduledTaskList
          tasks={visibleTasks}
          onEdit={(id) => openScheduledTaskForm(id)}
          onRun={(id) => {
            void runScheduledTask(id);
          }}
          onToggle={(id, active) => {
            void toggleScheduledTask(id, active);
          }}
          onRemove={(id) => {
            void deleteScheduledTask(id);
          }}
        />
      )}
      {hasTasks && !searching && scope === 'all' ? (
        <details className="scheduled-template-disclosure">
          <summary>{scheduledText('scheduled.pickOne', 'Start with a template')}</summary>
          <ScheduledRecommendations showHeading={false} onSelect={createTask} />
        </details>
      ) : null}
    </PageShell>
  );
}

const rootSlot = createRootSlot('scheduled-page');

export function mountScheduledPage(): void {
  const panel = shellHost(PANEL_ID);
  if (!panel) {
    rootSlot.destroy();
    return;
  }

  rootSlot.mount(panel, <ScheduledPage />);
}

export function unmountScheduledPage(): void {
  rootSlot.destroy();
}
