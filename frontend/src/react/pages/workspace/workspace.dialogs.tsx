import { PageIconLink } from '../../ui/page/PageIconAction';
import { shellHost } from '../../../ui/shellHosts.ts';
import type { ReactElement, ReactNode } from 'react';
import { Download } from '@openai/apps-sdk-ui/components/Icon';
import { DocumentPreviewView } from '../../docPreview/DocumentPreviewView';
import { previewKindFor } from '../../docPreview/kinds';
import { formatFileSize, getFileExtension } from '../../attachments/FileCard';
import { getLegacyActions } from '../../legacy/gateway.ts';
import { apiFetch } from '../../../util/api/index.ts';
import { i18n } from '../../../ui/legacyI18n.ts';
import { getCachedProjects } from '../../../projects/projectCache.ts';
import { dispatchSession, sessionStore } from '../../../store/index.ts';
import { openDetailSurface } from '../../detailSurface/controller.ts';
import { mountDialogCard, unmountDialogCard } from './workspace.dialogHost';
import {
  ArxivSearchView,
  ConnectorCredentialsView,
  LibraryFilePreview,
  LibraryMediaPreview,
  ManageConnectorView,
  ProjectFormView,
  ProjectWorkspaceView,
  ScheduledTaskFormView,
  ZoteroSearchView,
  timeLabel,
} from './workspace.dialogViews';
import { useWorkspaceStore } from './workspace.store';
import {
  deleteProjectRecord,
  disconnectProjectPlugin,
  getWorkspaceLibraryItem,
  saveProjectRecord,
  submitProjectPluginCredentials,
} from './workspace.service';
import { deleteScheduledTask, saveScheduledTask } from '../scheduled/scheduled.service';
import { useScheduledStore } from '../scheduled/scheduled.store';
import { reportSwallow as reportEmptyCatch } from '../../../util/reportSwallow.ts';

function openLibraryDetail(
  title: string,
  meta: string,
  content: ReactNode,
  closeLabel: string,
  actions?: ReactNode,
): Promise<boolean> {
  return openDetailSurface({
    owner: 'library',
    title,
    meta,
    closeLabel,
    actions,
    content: <div className="artifact-preview-body library-detail-content">{content}</div>,
  });
}

function byId<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return shellHost(id) as T | null;
}

function toast(message: string): void {
  getLegacyActions().messages.showToast?.(message);
}

async function confirmAction(title: string, message: string): Promise<boolean> {
  return getLegacyActions().confirm.showConfirm(title, message, true);
}

function dialogHost(): HTMLDivElement {
  let dialog = byId<HTMLDivElement>('workspaceDialog');
  if (dialog) return dialog;
  dialog = document.createElement('div');
  dialog.id = 'workspaceDialog';
  dialog.className = 'workspace-dialog hidden';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeWorkspaceDialog();
  });
  document.body.appendChild(dialog);
  return dialog;
}

/** Mount a React view into the same card shell and run the shared wiring. */
export function showWorkspaceDialogView(element: ReactElement, cardClass = ''): HTMLDivElement {
  const dialog = dialogHost();
  const extraClass = cardClass === 'library-file-preview-card' ? cardClass : '';
  unmountDialogCard();
  dialog.replaceChildren();
  mountDialogCard(dialog, element, extraClass);
  dialog.classList.remove('hidden');
  dialog
    .querySelectorAll<HTMLElement>('[data-dialog-close]')
    .forEach((button) => button.addEventListener('click', closeWorkspaceDialog));
  const focus = dialog.querySelector<HTMLElement>('input, textarea, select');
  if (focus) setTimeout(() => focus.focus(), 0);
  return dialog;
}

export function closeWorkspaceDialog(): void {
  const dialog = byId('workspaceDialog');
  if (!dialog) return;
  dialog.classList.add('hidden');
  unmountDialogCard();
  dialog.replaceChildren();
}

type CachedProject = ReturnType<typeof getCachedProjects>[number];

async function deleteProjectFromForm(project: CachedProject): Promise<void> {
  const accepted = await confirmAction(
    i18n('confirm.deleteProject.title', 'Delete this project?'),
    i18n(
      'confirm.deleteProject.msg',
      "This permanently deletes the project's chats, files, artifacts, and memories. This cannot be undone.",
    ),
  );
  if (!accepted) return;
  await deleteProjectRecord(project.id);
  closeWorkspaceDialog();
  void getLegacyActions().sessions.flushRecentsReconcile();
}

function bindProjectForm(dialog: HTMLDivElement, project: CachedProject | null): void {
  const form = dialog.querySelector<HTMLFormElement>('#projectForm');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    try {
      await saveProjectRecord(project?.id || null, data);
      closeWorkspaceDialog();
    } catch (error) {
      reportEmptyCatch(error, 'empty catch: react/pages/workspace/workspace.dialogs.tsx');
      /* service already reports the save failure */
    }
  });
  if (!project) return;
  dialog.querySelector('[data-action="delete-project"]')?.addEventListener('click', async () => {
    await deleteProjectFromForm(project);
  });
}

function libraryFilePreviewBody(
  mime: string,
  name: string,
  rawUrl: string,
  fileId: string,
): ReactNode {
  const type = mime.split('/')[0];
  const genericMime = !mime || mime === 'application/octet-stream';
  const kind =
    type === 'image' || type === 'video' || type === 'audio'
      ? type
      : genericMime && /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(name)
        ? 'image'
        : null;
  return kind ? (
    <LibraryMediaPreview key={fileId} kind={kind} url={rawUrl} name={name} />
  ) : (
    <LibraryFilePreview key={fileId} fileId={fileId} />
  );
}

function openLibraryArtifact(
  artifact: NonNullable<ReturnType<typeof getWorkspaceLibraryItem>>,
): void {
  openLibraryDetail(
    artifact.title || artifact.name || i18n('library.untitled', 'Untitled'),
    i18n('library.preview.artifactSource', 'Created item source'),
    <pre className="library-file-preview-text library-artifact-source">
      {artifact.source || ''}
    </pre>,
    i18n('dialog.close', 'Close'),
  );
}

export function openProjectForm(projectId: string | null = null): void {
  const project = projectId
    ? getCachedProjects().find((entry) => entry.id === projectId) || null
    : null;
  const editing = Boolean(project);
  const title = i18n(
    editing ? 'dialog.project.editTitle' : 'dialog.project.newTitle',
    editing ? 'Edit project' : 'New project',
  );
  const dialog = showWorkspaceDialogView(<ProjectFormView project={project} title={title} />);
  bindProjectForm(dialog, project);
}

export function openLibraryItem(id: string, _kind: string, collection?: string): void {
  const file = getWorkspaceLibraryItem(id, 'files');
  const artifact = getWorkspaceLibraryItem(id, 'artifacts');
  if (collection === 'artifacts' || (!collection && !file && artifact)) {
    if (!artifact) return;
    openLibraryArtifact(artifact);
    return;
  }
  if (!file) {
    toast(i18n('toast.fileOpenFailed', 'Could not open this file.'));
    return;
  }

  const name = file.name || i18n('library.untitled', 'Untitled');
  const mime = String(file.mimeType || '').toLowerCase();
  const rawUrl = '/api/v2/files/' + encodeURIComponent(file.id) + '/raw?inline=1';
  // Direct download for the original bytes: documents force-download via
  // Content-Disposition server-side; the `download` attribute covers the
  // inline-served kinds (images/PDF/media) so every preview can be saved.
  const downloadUrl = '/api/v2/files/' + encodeURIComponent(file.id) + '/raw';
  const source = { fileId: String(file.id), name, mime, size: file.size, docKind: file.kind };
  const kind = previewKindFor(name, mime, file.kind);
  const preview =
    kind !== 'unsupported' ? (
      <DocumentPreviewView key={file.id} source={source} kind={kind} showDownload={false} />
    ) : (
      libraryFilePreviewBody(mime, name, rawUrl, String(file.id))
    );
  const meta = [
    getFileExtension(name) || mime || i18n('library.preview.file', 'File'),
    formatFileSize(file.size),
  ]
    .filter(Boolean)
    .join(' · ');
  const downloadLabel = i18n('library.download', 'Download original');

  void openLibraryDetail(
    name,
    meta,
    preview,
    i18n('dialog.close', 'Close'),
    <PageIconLink
      className="detail-download"
      href={downloadUrl}
      download={name}
      aria-label={downloadLabel}
      title={downloadLabel}
    >
      <Download width={20} height={20} aria-hidden="true" focusable="false" />
    </PageIconLink>,
  );
}

export async function openProjectWorkspace(projectId: string): Promise<void> {
  const project = getCachedProjects().find((entry) => entry.id === projectId);
  if (!project) return;
  const dialog = showWorkspaceDialogView(
    <ProjectWorkspaceView
      name={String(project.name)}
      description={String(
        project.description ||
          i18n('dialog.project.defaultDesc', 'A focused place for related work.'),
      )}
    />,
  );
  dialog.querySelector('[data-action="new-chat"]')?.addEventListener('click', async () => {
    closeWorkspaceDialog();
    await getLegacyActions().navigation.resetApp({ projectId });
  });
  dialog.querySelector('[data-action="move-chat"]')?.addEventListener('click', async () => {
    dispatchSession({ type: 'session/set', key: 'currentProjectId', value: projectId });
    const sessionId = sessionStore.getState().currentSessionId;
    try {
      if (sessionId)
        await apiFetch('/api/sessions/' + encodeURIComponent(sessionId), {
          method: 'PATCH',
          body: { projectId },
        });
      closeWorkspaceDialog();
      toast(i18n('toast.chatMoved', 'Current chat moved to project'));
      void getLegacyActions().sessions.flushRecentsReconcile();
    } catch {
      toast(i18n('toast.chatMoveFailed', 'Could not move the current chat'));
    }
  });
}

type ScheduledTask = ReturnType<typeof useScheduledStore.getState>['tasks'][number];

function bindScheduledTaskForm(
  dialog: HTMLDivElement,
  task: ScheduledTask,
  activeProjectId: string,
): void {
  const form = dialog.querySelector<HTMLFormElement>('#taskForm');
  if (!form) return;
  (form.elements.namedItem('projectId') as HTMLSelectElement).value = String(activeProjectId);
  dialog.querySelector('[data-action="delete-task"]')?.addEventListener('click', () => {
    void deleteScheduledTask(task.id, closeWorkspaceDialog);
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    const body: Record<string, unknown> = Object.fromEntries(formData.entries());
    const nextRunAt = String(body.nextRunAt || '');
    if (nextRunAt) {
      const date = new Date(nextRunAt);
      body.nextRunAt = Number.isNaN(date.getTime()) ? null : date.toISOString();
    } else body.nextRunAt = null;
    if (!body.projectId) body.projectId = null;
    try {
      await saveScheduledTask(task.id, body);
      closeWorkspaceDialog();
    } catch (error) {
      reportEmptyCatch(error, 'empty catch: react/pages/workspace/workspace.dialogs.tsx');
      /* service already reports the save failure */
    }
  });
}

export function openScheduledTaskForm(taskId: string): void {
  const task = useScheduledStore.getState().tasks.find((item) => item.id === taskId);
  if (!task) return;
  const projectOptions = getCachedProjects().map((project) => ({
    id: String(project.id),
    name: String(project.name),
  }));
  const activeProjectId = task.projectId || '';
  const dialog = showWorkspaceDialogView(
    <ScheduledTaskFormView task={task} projectOptions={projectOptions} />,
  );
  bindScheduledTaskForm(dialog, task, String(activeProjectId));
}

function credentialDialog(
  connector: NonNullable<ReturnType<typeof useWorkspaceStore.getState>['pluginsData'][number]>,
): void {
  const fields = connector.credentialInput?.fields || [];
  const dialog = showWorkspaceDialogView(
    <ConnectorCredentialsView
      name={connector.name}
      description={connector.description || ''}
      fields={fields.map((field) => ({
        key: String(field.key),
        label: String(field.label),
        type: field.type ? String(field.type) : undefined,
        required: Boolean(field.required),
        help: field.help ? String(field.help) : undefined,
      }))}
    />,
  );
  dialog
    .querySelector<HTMLFormElement>('#projectConnectorForm')
    ?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget as HTMLFormElement;
      const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
      if (submit) {
        submit.disabled = true;
        submit.textContent = 'Connecting…';
      }
      const body: Record<string, unknown> =
        connector.authType === 'api_key'
          ? { apiKey: String(new FormData(form).get(fields[0]?.key || '') || '') }
          : { values: Object.fromEntries(new FormData(form).entries()) };
      try {
        await submitProjectPluginCredentials(connector.id, body);
        closeWorkspaceDialog();
      } catch {
        if (submit) {
          submit.disabled = false;
          submit.textContent = 'Connect';
        }
      }
    });
}

function manageConnectorDialog(
  connector: NonNullable<ReturnType<typeof useWorkspaceStore.getState>['pluginsData'][number]>,
): void {
  const connection = connector.connection;
  if (!connection) return;
  const status = connection.status || '';
  const account = connection.displayName || connection.connectionName || '';
  const updated = connection.updatedAt ? timeLabel(connection.updatedAt) : '';
  const error = connection.lastError ? String(connection.lastError) : '';
  const dialog = showWorkspaceDialogView(
    <ManageConnectorView
      name={connector.name}
      description={connector.description || ''}
      status={status}
      account={account}
      updated={updated}
      error={error}
    />,
  );
  dialog.querySelector('[data-action="refresh"]')?.addEventListener('click', async () => {
    closeWorkspaceDialog();
    try {
      await (await import('./workspace.service')).refreshProjectPlugin(connector.id);
    } finally {
      openProjectConnectorForm(connector.id);
    }
  });
  dialog.querySelector('[data-action="disconnect"]')?.addEventListener('click', () => {
    void disconnectProjectPlugin(connector.id, closeWorkspaceDialog);
  });
}

export function openProjectConnectorForm(id: string): void {
  const connector = useWorkspaceStore.getState().pluginsData.find((entry) => entry.id === id);
  if (!connector) {
    toast(i18n('toast.connectorNoForm', 'This connector is missing a credential form.'));
    return;
  }
  const connected =
    connector.connection?.status === 'connected' || connector.connection?.status === 'initiated';
  if (connector.credentialInput?.fields) {
    credentialDialog(connector);
    return;
  }
  if (connected) {
    manageConnectorDialog(connector);
    return;
  }
  toast(i18n('toast.connectorNoForm', 'This connector is missing a credential form.'));
}

export function openArxivSearch(): void {
  showWorkspaceDialogView(<ArxivSearchView />);
}

export function openZoteroLibrary(): void {
  showWorkspaceDialogView(<ZoteroSearchView />);
}
