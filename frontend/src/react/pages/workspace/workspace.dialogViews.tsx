import { Fragment, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { i18n } from '../../../ui/legacyI18n.ts';
import { getCachedProjects } from '../../../projects/projectCache.ts';
import { apiFetch } from '../../../util/api/index.ts';
import { connectorIconWithFallback } from '../../../sidebar/connectorIconLoader.ts';
import { Button } from '../../ui/v3/button';
import { Input } from '../../ui/v3/input';
import { Label } from '../../ui/v3/form';
import { NativeSelect, NativeSelectOption } from '../../ui/v3/native-select';
import { Textarea } from '../../ui/v3/textarea';
import { Icon } from '../../../legacy/Icon';

/**
 * The workspace dialogs' form surface. The binders in `workspace.dialogs.ts`
 * read `#projectForm` / `#taskForm` and submit real `FormData`, so these views
 * keep the ids, names and native form semantics; only the controls are React
 * and shadcn. Geometry still comes from the `.workspace-*` rules so the phone
 * overrides keep working.
 */

type CachedProject = ReturnType<typeof getCachedProjects>[number];

function DialogHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="workspace-dialog-title">
      <div>
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        data-dialog-close
        aria-label={i18n('dialog.close', 'Close')}
      >
        <Icon name="close" size={16} />
      </Button>
    </div>
  );
}

function Field({
  label,
  hint,
  wide = false,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <Label
      className={`workspace-field flex flex-col items-stretch gap-1.5 text-sm font-medium${wide ? ' [&_[data-slot=native-select-wrapper]]:w-full' : ''}`}
    >
      <span>
        {label}
        {hint ? <em> {hint}</em> : null}
      </span>
      {children}
    </Label>
  );
}

function DialogActions({ children }: { children: ReactNode }) {
  return <div className="workspace-dialog-actions">{children}</div>;
}

export function ProjectFormView({
  project,
  title,
}: {
  project: CachedProject | null;
  title: string;
}) {
  const editing = Boolean(project);
  return (
    <>
      <DialogHeader
        title={title}
        subtitle={i18n('dialog.project.subtitle', 'Give this work a home and a clear instruction.')}
      />
      <form id="projectForm" className="workspace-form">
        <Field label={i18n('dialog.field.name', 'Name')}>
          <Input
            name="name"
            maxLength={80}
            required
            defaultValue={String(project?.name ?? '')}
            placeholder={i18n('dialog.project.namePh', 'Research, writing, a course…')}
          />
        </Field>
        <Field
          label={i18n('dialog.field.description', 'Description')}
          hint={i18n('dialog.optional', 'Optional')}
        >
          <Input
            name="description"
            maxLength={180}
            defaultValue={String(project?.description ?? '')}
            placeholder={i18n('dialog.project.descPh', 'What are you working toward?')}
          />
        </Field>
        <Field
          label={i18n('dialog.field.instructions', 'Instructions')}
          hint={i18n('dialog.optional', 'Optional')}
        >
          <Textarea
            name="systemPrompt"
            rows={3}
            defaultValue={String(project?.systemPrompt ?? '')}
            placeholder={i18n(
              'dialog.project.instrPh',
              'How should Socrates approach work in this project?',
            )}
          />
        </Field>
        <Field
          label={i18n('dialog.project.memoryMode', 'Memory scope')}
          hint={i18n('dialog.project.memoryModeHint', 'Applies to new conversations.')}
          wide
        >
          <NativeSelect name="memoryMode" defaultValue={String(project?.memoryMode || 'default')}>
            <NativeSelectOption value="default">
              {i18n('dialog.project.memoryModeDefault', 'Personal and project memories')}
            </NativeSelectOption>
            <NativeSelectOption value="project-only">
              {i18n('dialog.project.memoryModeProjectOnly', 'Only this project’s memories')}
            </NativeSelectOption>
          </NativeSelect>
        </Field>
        <Field label={i18n('dialog.field.color', 'Color')}>
          <Input name="color" type="color" defaultValue={String(project?.color || '#c69a2d')} />
        </Field>
        <DialogActions>
          {editing ? (
            <Button
              type="button"
              variant="destructive"
              className="workspace-danger"
              data-action="delete-project"
            >
              {i18n('common.delete', 'Delete')}
            </Button>
          ) : (
            <span />
          )}
          <span />
          <Button type="button" variant="outline" className="workspace-secondary" data-dialog-close>
            {i18n('common.cancel', 'Cancel')}
          </Button>
          <Button type="submit" className="workspace-primary">
            {i18n(
              editing ? 'dialog.project.save' : 'projects.create',
              editing ? 'Save changes' : 'Create project',
            )}
          </Button>
        </DialogActions>
      </form>
    </>
  );
}

function TaskFormActions({ editing }: { editing: boolean }) {
  return (
    <DialogActions>
      {editing ? (
        <Button
          type="button"
          variant="destructive"
          className="workspace-danger"
          data-action="delete-task"
        >
          {i18n('common.delete', 'Delete')}
        </Button>
      ) : (
        <span />
      )}
      <span />
      <Button type="button" variant="outline" className="workspace-secondary" data-dialog-close>
        {i18n('common.cancel', 'Cancel')}
      </Button>
      <Button type="submit" className="workspace-primary">
        {i18n(
          editing ? 'dialog.task.save' : 'scheduled.createTask',
          editing ? 'Save task' : 'Create task',
        )}
      </Button>
    </DialogActions>
  );
}

export function ScheduledTaskFormView({
  task,
  editing,
  projectOptions,
}: {
  task: {
    title?: string | null;
    prompt?: string | null;
    agentKind?: string | null;
    projectId?: string | null;
    frequency?: string | null;
    nextRunAt?: string | number | null;
  } | null;
  editing: boolean;
  projectOptions: Array<{ id: string; name: string }>;
}) {
  return (
    <>
      <DialogHeader
        title={i18n(
          editing ? 'dialog.task.editTitle' : 'dialog.task.newTitle',
          editing ? 'Edit task' : 'Schedule a task',
        )}
        subtitle={i18n('dialog.task.subtitle', 'Choose what should run and when to check back.')}
      />
      <form id="taskForm" className="workspace-form">
        <Field label={i18n('dialog.task.field', 'Task')}>
          <Input
            name="title"
            maxLength={120}
            required
            defaultValue={task?.title ?? ''}
            placeholder={i18n('dialog.task.titlePh', 'Send me a weekly study plan')}
          />
        </Field>
        <Field label={i18n('dialog.task.prompt', 'Prompt')}>
          <Textarea
            name="prompt"
            rows={3}
            defaultValue={task?.prompt ?? ''}
            placeholder={i18n(
              'dialog.task.promptPh',
              'What should Socrates do when this task runs?',
            )}
          />
        </Field>
        <div className="workspace-form-grid">
          <Field label={i18n('dialog.task.agent', 'Agent')} wide>
            <NativeSelect name="agentKind" defaultValue={task?.agentKind || 'native'}>
              <NativeSelectOption value="native">
                {i18n('dialog.task.nativeAgent', 'Socrates · native tools')}
              </NativeSelectOption>
              <NativeSelectOption value="codex">
                {i18n('dialog.task.codexAgent', 'Pi Agent · project workspace')}
              </NativeSelectOption>
            </NativeSelect>
          </Field>
          <Field label={i18n('dialog.task.project', 'Project')} wide>
            <NativeSelect name="projectId" defaultValue={task?.projectId || ''}>
              <NativeSelectOption value="">
                {i18n('dialog.task.noProject', 'No project')}
              </NativeSelectOption>
              {projectOptions.map((project) => (
                <NativeSelectOption key={project.id} value={project.id}>
                  {project.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="workspace-form-grid">
          <Field label={i18n('dialog.task.repeat', 'Repeat')} wide>
            <NativeSelect name="frequency" defaultValue={task?.frequency || 'once'}>
              <NativeSelectOption value="once">
                {i18n('scheduled.freq.once', 'Once')}
              </NativeSelectOption>
              <NativeSelectOption value="daily">
                {i18n('scheduled.freq.daily', 'Daily')}
              </NativeSelectOption>
              <NativeSelectOption value="weekly">
                {i18n('scheduled.freq.weekly', 'Weekly')}
              </NativeSelectOption>
              <NativeSelectOption value="monthly">
                {i18n('scheduled.freq.monthly', 'Monthly')}
              </NativeSelectOption>
            </NativeSelect>
          </Field>
          <Field label={i18n('dialog.task.firstRun', 'First run')}>
            <Input
              name="nextRunAt"
              type="datetime-local"
              defaultValue={dateTimeLocalValue(task?.nextRunAt || null)}
            />
          </Field>
        </div>
        <p className="workspace-note">
          {i18n(
            'dialog.task.codexNote',
            'Pi Agent scheduled runs work inside the selected project workspace with server-enforced disk limits.',
          )}
        </p>
        <TaskFormActions editing={editing} />
      </form>
    </>
  );
}

function dateTimeLocalValue(value: string | number | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const part = (number: number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T${part(date.getHours())}:${part(date.getMinutes())}`;
}

type SearchState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; items: T[] }
  | { status: 'error'; message: string };

interface PaperSummary {
  title?: string;
  authors?: string[];
  publishedAt?: string;
  categories?: string[];
  abstractUrl?: string;
  pdfUrl?: string;
  summary?: string;
}

interface ReferenceSummary {
  title?: string;
  itemType?: string;
  creators?: string[];
  date?: string;
}

interface ProjectRunSummary {
  id: string;
  task?: string;
  status?: string;
  startedAt?: string | number;
  summary?: string;
  error?: string;
}

/** The connector marks come from a lazily loaded brand-icon module, so the
 * markup is trusted local HTML rather than user input. */
function ConnectorMark({ provider }: { provider: string }) {
  return (
    <span
      className={`workspace-row-icon connector-icon connector-${provider}`}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: connectorIconWithFallback(provider) }}
    />
  );
}

export function timeLabel(value: unknown): string {
  if (!value) return '';
  const date = new Date(String(value));
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
}

export function runStatusLabel(status: unknown): string {
  const labels: Record<string, string> = {
    completed: 'Completed',
    running: 'Running',
    starting: 'Starting',
    planning: 'Planning',
    awaiting_approval: 'Needs approval',
    disconnected: 'Ready to resume',
    failed: 'Failed',
    interrupted: 'Stopped',
  };
  return labels[String(status || '')] || String(status || 'Unknown');
}

function ProjectRunHistory({
  projectId,
  onOpenRun,
}: {
  projectId: string;
  onOpenRun: (runId: string) => void;
}) {
  const [runs, setRuns] = useState<ProjectRunSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setRuns(null);
    setFailed(false);
    apiFetch<{ runs?: ProjectRunSummary[] }>(
      '/api/agent-runs?projectId=' + encodeURIComponent(projectId) + '&limit=8',
    )
      .then((result) => {
        if (cancelled) return;
        setRuns(Array.isArray(result?.runs) ? result.runs : []);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  return (
    <div className="project-run-history">
      <div className="project-runtime-heading">
        {i18n('dialog.project.runsTitle', 'Workspace agent runs')}
      </div>
      {failed ? (
        <p className="workspace-note">
          {i18n('dialog.project.runsFailed', 'Run history is unavailable right now.')}
        </p>
      ) : null}
      {!failed && runs === null ? (
        <div className="workspace-loading">
          {i18n('dialog.project.runsLoading', 'Loading agent runs…')}
        </div>
      ) : null}
      {!failed && runs !== null && runs.length === 0 ? (
        <p className="workspace-note">
          {i18n(
            'dialog.project.runsEmpty',
            'Runs, approvals, and generated artifacts will appear here.',
          )}
        </p>
      ) : null}
      {runs?.map((run) => (
        <div className="project-run-row" key={run.id}>
          <div className="project-run-copy">
            <strong>{run.task || i18n('dialog.project.untitledRun', 'Untitled agent task')}</strong>
            <span>
              {runStatusLabel(run.status) +
                (timeLabel(run.startedAt) ? ' · ' + timeLabel(run.startedAt) : '')}
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="workspace-row-action project-run-open"
            onClick={() => onOpenRun(String(run.id))}
          >
            {i18n('dialog.project.viewRun', 'View run')}
          </Button>
        </div>
      ))}
    </div>
  );
}

type FileContentState =
  | { status: 'loading' }
  | { status: 'ready'; text: string; truncated: boolean }
  | { status: 'error'; message: string };

/** Text previews fetch their own body; media previews are plain elements, so
 * only the text kinds mount this component. */
export function LibraryFilePreview({ fileId }: { fileId: string }) {
  const [state, setState] = useState<FileContentState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    apiFetch<{ ok?: boolean; error?: string; text?: string; truncated?: boolean }>(
      '/api/files/' + encodeURIComponent(fileId) + '/content',
    )
      .then((result) => {
        if (cancelled) return;
        if (!result || result.ok === false)
          throw new Error(
            result?.error || i18n('library.preview.failed', 'Could not load this file.'),
          );
        setState({
          status: 'ready',
          text: result.text || '',
          truncated: Boolean(result.truncated),
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : '',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [fileId]);

  if (state.status === 'loading')
    return (
      <div className="library-file-preview-loading">
        {i18n('library.preview.loading', 'Loading file content…')}
      </div>
    );
  if (state.status === 'error')
    return (
      <div className="workspace-empty library-file-preview-error">
        <strong>{i18n('library.preview.failed', 'Could not load this file.')}</strong>
        <span>{state.message}</span>
      </div>
    );
  return (
    <>
      <pre className="library-file-preview-text">{state.text}</pre>
      {state.truncated ? (
        <p className="workspace-note library-file-preview-note">
          {i18n('library.preview.truncated', 'Only the first part of this file is shown.')}
        </p>
      ) : null}
    </>
  );
}

export function ProjectWorkspaceView({
  projectId,
  name,
  description,
  onOpenRun,
}: {
  projectId: string;
  name: string;
  description: string;
  onOpenRun: (runId: string) => void;
}) {
  return (
    <>
      <DialogHeader title={name} subtitle={description} />
      <div className="project-workspace-actions">
        <Button type="button" className="workspace-primary" data-action="new-chat">
          {i18n('dialog.project.newChat', 'New chat in project')}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="workspace-secondary"
          data-action="move-chat"
        >
          {i18n('dialog.project.moveCurrent', 'Move current chat here')}
        </Button>
      </div>
      <p className="workspace-note">
        {i18n(
          'dialog.project.note',
          'Project instructions are saved with this project. Files and chats remain available as shared context for future work.',
        )}
      </p>
      <ProjectRunHistory projectId={projectId} onOpenRun={onOpenRun} />
    </>
  );
}

export function AgentRunView({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <>
      <DialogHeader title={title} subtitle={subtitle} />
      <div id="agentRunDetails" className="agent-run-details">
        <div className="workspace-loading">
          {i18n('dialog.project.runsLoading', 'Loading agent runs…')}
        </div>
      </div>
    </>
  );
}

export function ConnectorCredentialsView({
  name,
  description,
  fields,
}: {
  name: string;
  description: string;
  fields: Array<{ key: string; label: string; type?: string; required?: boolean; help?: string }>;
}) {
  return (
    <>
      <DialogHeader title={`Connect ${name}`} subtitle={description} />
      <form id="projectConnectorForm" className="workspace-form">
        {fields.map((field) => (
          <Fragment key={field.key}>
            <Field label={field.label}>
              <Input
                name={field.key}
                type={field.type || 'text'}
                required={field.required}
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
            {field.help ? <p className="workspace-note">{field.help}</p> : null}
          </Fragment>
        ))}
        <DialogActions>
          <span />
          <Button type="button" variant="outline" className="workspace-secondary" data-dialog-close>
            {i18n('common.cancel', 'Cancel')}
          </Button>
          <Button type="submit" className="workspace-primary">
            Connect
          </Button>
        </DialogActions>
      </form>
    </>
  );
}

export function ManageConnectorView({
  name,
  description,
  status,
  account,
  updated,
  error,
}: {
  name: string;
  description: string;
  status: string;
  account: string;
  updated: string;
  error: string;
}) {
  return (
    <>
      <DialogHeader title={`${i18n('plugins.manage', 'Manage')} ${name}`} subtitle={description} />
      <div className="workspace-form">
        <Field label={i18n('plugins.manageDialog.status', 'Status')}>
          <Input readOnly defaultValue={status + (account ? ' · ' + account : '')} />
        </Field>
        <Field label={i18n('plugins.manageDialog.account', 'Account')}>
          <Input readOnly defaultValue={account || '—'} />
        </Field>
        {updated ? (
          <Field label={i18n('plugins.manageDialog.updated', 'Updated')}>
            <Input readOnly defaultValue={updated} />
          </Field>
        ) : null}
        {error ? (
          <p className="workspace-note">{`${i18n('plugins.manageDialog.error', 'Last error')}: ${error}`}</p>
        ) : null}
        <DialogActions>
          <span />
          <Button
            type="button"
            variant="outline"
            className="workspace-secondary"
            data-action="refresh"
          >
            {i18n('plugins.manageDialog.refresh', 'Refresh')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="workspace-danger"
            data-action="disconnect"
          >
            {i18n('plugins.manageDialog.disconnect', 'Disconnect')}
          </Button>
          <Button type="button" variant="outline" className="workspace-secondary" data-dialog-close>
            {i18n('common.cancel', 'Cancel')}
          </Button>
        </DialogActions>
      </div>
    </>
  );
}

export function ArxivSearchView() {
  const [state, setState] = useState<SearchState<PaperSummary>>({ status: 'idle' });
  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get('query') || '');
    setState({ status: 'loading' });
    apiFetch<{ papers?: PaperSummary[] }>(
      '/api/connectors/arxiv/papers?query=' + encodeURIComponent(query),
    )
      .then((result) =>
        setState({
          status: 'ready',
          items: Array.isArray(result?.papers) ? result.papers : [],
        }),
      )
      .catch((error: unknown) =>
        setState({
          status: 'error',
          message:
            error instanceof Error
              ? error.message
              : i18n('connectors.tryAgain', 'Try again shortly.'),
        }),
      );
  };

  return (
    <>
      <DialogHeader
        title={i18n('connectors.arxivTitle', 'Search arXiv')}
        subtitle={i18n(
          'connectors.arxivSubtitle',
          'Explore public research preprints. No account connection is needed.',
        )}
      />
      <form id="arxivSearchForm" className="workspace-form" onSubmit={search}>
        <div className="workspace-form-grid">
          <Field label={i18n('connectors.researchTopic', 'Research topic')}>
            <Input
              name="query"
              maxLength={200}
              minLength={2}
              autoComplete="off"
              required
              placeholder="e.g. retrieval augmented generation"
            />
          </Field>
          <div className="workspace-field">
            <span>&nbsp;</span>
            <Button type="submit" className="workspace-primary">
              {i18n('connectors.search', 'Search')}
            </Button>
          </div>
        </div>
      </form>
      <div className="marketplace-list">
        {state.status === 'idle' ? (
          <div className="workspace-empty">
            <strong>{i18n('connectors.arxivEmptyTitle', 'Find a paper')}</strong>
            <span>
              {i18n('connectors.arxivEmptyHint', 'Search by topic, method, author, or year.')}
            </span>
          </div>
        ) : null}
        {state.status === 'loading' ? (
          <div className="workspace-loading">
            {i18n('connectors.arxivSearching', 'Searching arXiv…')}
          </div>
        ) : null}
        {state.status === 'error' ? (
          <div className="workspace-empty">
            <strong>{i18n('connectors.arxivError', 'arXiv could not be searched')}</strong>
            <span>{state.message}</span>
          </div>
        ) : null}
        {state.status === 'ready' && state.items.length === 0 ? (
          <div className="workspace-empty">
            <strong>{i18n('connectors.arxivNone', 'No matching papers')}</strong>
            <span>{i18n('connectors.arxivNoneHint', 'Try another research topic or author.')}</span>
          </div>
        ) : null}
        {state.status === 'ready'
          ? state.items.map((paper, index) => (
              <PaperRow key={paper.abstractUrl || paper.title || index} paper={paper} />
            ))
          : null}
      </div>
    </>
  );
}

function PaperRow({ paper }: { paper: PaperSummary }) {
  const meta = [
    paper.authors?.join(', '),
    paper.publishedAt ? new Date(paper.publishedAt).getFullYear() : '',
    paper.categories?.slice(0, 2).join(', '),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="workspace-row arxiv-paper">
      <ConnectorMark provider="arxiv" />
      <div className="workspace-row-copy">
        <strong>{paper.title || 'Untitled paper'}</strong>
        <span>{meta || 'arXiv preprint'}</span>
        {paper.summary ? <p className="arxiv-summary">{paper.summary}</p> : null}
      </div>
      <span className="connector-actions">
        {paper.abstractUrl ? (
          <a
            className="workspace-row-action"
            href={paper.abstractUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Abstract
          </a>
        ) : null}
        {paper.pdfUrl ? (
          <a
            className="workspace-row-action"
            href={paper.pdfUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            PDF
          </a>
        ) : null}
      </span>
    </div>
  );
}

export function ZoteroSearchView() {
  const [state, setState] = useState<SearchState<ReferenceSummary>>({ status: 'loading' });
  const [query, setQuery] = useState('');

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    apiFetch<{ items?: ReferenceSummary[] }>(
      '/api/connectors/zotero/items?query=' + encodeURIComponent(query),
    )
      .then((result) => {
        if (cancelled) return;
        setState({ status: 'ready', items: Array.isArray(result?.items) ? result.items : [] });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          status: 'error',
          message:
            error instanceof Error
              ? error.message
              : i18n('connectors.zoteroRetryHint', 'Try reconnecting Zotero.'),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  return (
    <>
      <DialogHeader
        title={i18n('connectors.zoteroTitle', 'Zotero library')}
        subtitle={i18n(
          'connectors.zoteroSubtitle',
          'Search the references connected to this account.',
        )}
      />
      <form
        id="zoteroSearchForm"
        className="workspace-form"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(String(new FormData(event.currentTarget).get('query') || ''));
        }}
      >
        <div className="workspace-form-grid">
          <Field label={i18n('connectors.search', 'Search')}>
            <Input
              name="query"
              maxLength={200}
              autoComplete="off"
              placeholder={i18n('connectors.zoteroSearchPh', 'Title, author, or year')}
            />
          </Field>
          <div className="workspace-field">
            <span>&nbsp;</span>
            <Button type="submit" className="workspace-primary">
              {i18n('connectors.search', 'Search')}
            </Button>
          </div>
        </div>
      </form>
      <div className="marketplace-list">
        {state.status === 'loading' ? (
          <div className="workspace-loading">
            {i18n('connectors.zoteroLoading', 'Loading references…')}
          </div>
        ) : null}
        {state.status === 'error' ? (
          <div className="workspace-empty">
            <strong>{i18n('connectors.zoteroError', 'References could not be loaded')}</strong>
            <span>{state.message}</span>
          </div>
        ) : null}
        {state.status === 'ready' && state.items.length === 0 ? (
          <div className="workspace-empty">
            <strong>{i18n('connectors.zoteroNone', 'No matching references')}</strong>
            <span>{i18n('connectors.zoteroNoneHint', 'Try a title, author, or year.')}</span>
          </div>
        ) : null}
        {state.status === 'ready'
          ? state.items.map((item, index) => (
              <div className="workspace-row zotero-item" key={item.title || index}>
                <ConnectorMark provider="zotero" />
                <div className="workspace-row-copy">
                  <strong>{item.title || 'Untitled item'}</strong>
                  <span>
                    {[item.itemType, item.creators?.join(', '), item.date]
                      .filter(Boolean)
                      .join(' · ') || 'Zotero item'}
                  </span>
                </div>
              </div>
            ))
          : null}
      </div>
    </>
  );
}
