import { shellHost } from '../../../ui/shellHosts.ts';
import { CalendarCheck, Plus } from 'lucide-react';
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
import { PhoneSidebarToggle } from '../../ui/page/PageHeader';
import { PageFrame } from '../../ui/page/PageFrame';
import { PageShell } from '../../layout/PageShell';
import { useMobileViewport } from '../../sidebar-chrome/useMobileViewport.ts';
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

function ScheduledDiscoveryView({
  phone,
  title,
  description,
  onSelectTemplate,
  onCreate,
}: Readonly<{
  phone: boolean;
  title: string;
  description: string;
  onSelectTemplate: (prompt: string) => void;
  onCreate: () => void;
}>) {
  const create = (
    <Button type="button" className="scheduled-discovery-create" onClick={onCreate}>
      <Plus aria-hidden="true" />
      {scheduledText('scheduled.createInChat', 'Schedule in chat')}
    </Button>
  );
  return (
    <PageFrame
      aria-labelledby="scheduled-directory-title"
      data-page-width="reading"
      className="scheduled-directory scheduled-discovery"
    >
      {phone ? (
        <div className="scheduled-discovery-toolbar">
          <PhoneSidebarToggle />
          {create}
        </div>
      ) : null}
      <div className="scheduled-hero">
        <CalendarCheck className="scheduled-hero-icon" size={40} strokeWidth={1.75} aria-hidden />
        {phone ? null : (
          <p className="ui-page-eyebrow">{scheduledText('sidebar.group.workspace', 'Workspace')}</p>
        )}
        <h1 id="scheduled-directory-title" data-page-title="">
          {title}
        </h1>
        <p className="scheduled-hero-subtitle">{description}</p>
        {phone ? null : create}
      </div>
      <ScheduledRecommendations showHeading={false} onSelect={onSelectTemplate} />
    </PageFrame>
  );
}

export function ScheduledPage() {
  const snap = useScheduledStore();
  const phone = useMobileViewport();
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

  if (snap.loading) {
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
        eyebrow={scheduledText('sidebar.group.workspace', 'Workspace')}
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

  if (snap.tasks.length === 0) {
    return (
      <ScheduledDiscoveryView
        phone={phone}
        title={title}
        description={description}
        onSelectTemplate={createTask}
        onCreate={() => createTask()}
      />
    );
  }

  return (
    <PageShell
      titleId="scheduled-directory-title"
      title={title}
      description={description}
      eyebrow={scheduledText('sidebar.group.workspace', 'Workspace')}
      className="scheduled-directory"
      actions={
        <Button
          type="button"
          className="ui-page-primary-action"
          aria-label={scheduledText('scheduled.createInChat', 'Schedule in chat')}
          onClick={() => createTask()}
        >
          <Plus aria-hidden="true" />
          <span>{scheduledText('scheduled.createInChat', 'Schedule in chat')}</span>
        </Button>
      }
      toolbar={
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
      {!searching && scope === 'all' ? <ScheduledRecommendations onSelect={createTask} /> : null}

      {visibleTasks.length === 0 ? (
        <ScheduledEmptyState searching={searching} scope={scope} onCreate={() => createTask()} />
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
