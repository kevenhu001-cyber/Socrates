import { getLegacyActions } from '../../legacy/gateway.ts';
import { apiFetch } from '../../../util/api/index.ts';
import {
  getCachedProjects,
  hasCachedProjects,
  refreshCachedProjects,
  setCachedProjects,
  type CachedProject,
} from '../../../projects/projectCache.ts';
import { rememberConnectorReturnContext } from '../../../sidebar/nav.ts';
import {
  patchLibraryData,
  setWorkspaceLoading,
  setWorkspaceError,
  setLibraryCollections,
  setWorkspacePlugins,
  setWorkspaceProjects,
  useWorkspaceStore,
} from './workspace.store';
import type { LibraryItem, PluginItem } from './types';
import type { WorkspacePage } from '../../../sidebar/navigation.destinations';

type ApiResponse<T> = T & { error?: string };
function toast(message: string): void {
  getLegacyActions().messages.showToast?.(message);
}

function loadError(error: unknown): 'unauthorized' | 'unavailable' {
  return (error as { status?: number } | null)?.status === 401 ? 'unauthorized' : 'unavailable';
}

const workspaceRequests = new Map<WorkspacePage, symbol>();

function beginWorkspaceRequest(page: WorkspacePage): () => boolean {
  const request = Symbol();
  workspaceRequests.set(page, request);
  setWorkspaceError(page, null);
  return () => workspaceRequests.get(page) === request;
}

export async function loadLibraryData(): Promise<void> {
  const state = useWorkspaceStore.getState();
  const isCurrent = beginWorkspaceRequest('library');
  if (!state.loadedByPage.library) setWorkspaceLoading('library', true);
  try {
    const request = apiFetch;
    const [files, artifacts] = await Promise.all([
      request('/api/files?limit=100') as Promise<ApiResponse<{ files?: LibraryItem[] }>>,
      request('/api/artifacts?limit=100') as Promise<ApiResponse<{ artifacts?: LibraryItem[] }>>,
    ]);
    if (isCurrent()) setLibraryCollections(files.files || [], artifacts.artifacts || []);
  } catch (error) {
    if (!isCurrent()) return;
    const failure = loadError(error);
    if (failure === 'unauthorized') setLibraryCollections([], []);
    setWorkspaceError('library', failure);
  } finally {
    if (isCurrent()) setWorkspaceLoading('library', false);
  }
}

export async function loadProjectsData(): Promise<void> {
  const isCurrent = beginWorkspaceRequest('projects');
  if (!useWorkspaceStore.getState().loadedByPage.projects && !hasCachedProjects()) {
    setWorkspaceLoading('projects', true);
  }
  try {
    await refreshCachedProjects(() => apiFetch('/api/projects'));
    if (isCurrent()) setWorkspaceProjects(getCachedProjects());
  } catch (error) {
    if (!isCurrent()) return;
    const failure = loadError(error);
    if (failure === 'unauthorized') setWorkspaceProjects([]);
    else if (hasCachedProjects()) setWorkspaceProjects(getCachedProjects());
    setWorkspaceError('projects', failure);
  } finally {
    if (isCurrent()) setWorkspaceLoading('projects', false);
  }
}

export async function loadPluginsData(): Promise<void> {
  const isCurrent = beginWorkspaceRequest('plugins');
  if (!useWorkspaceStore.getState().loadedByPage.plugins) setWorkspaceLoading('plugins', true);
  try {
    const result = (await apiFetch('/api/project-connectors')) as ApiResponse<{
      connectors?: PluginItem[];
      configured?: boolean;
      openConnector?: { available?: boolean; cloud?: boolean };
    }>;
    if (!isCurrent()) return;
    setWorkspacePlugins(result.connectors || [], {
      projectConnectorConfigured: Boolean(result.configured),
      openConnectorAvailable: Boolean(
        result.openConnector?.available || result.openConnector?.cloud,
      ),
    });
  } catch (error) {
    if (!isCurrent()) return;
    const failure = loadError(error);
    if (failure === 'unauthorized')
      setWorkspacePlugins([], { projectConnectorConfigured: false, openConnectorAvailable: false });
    setWorkspaceError('plugins', failure);
  } finally {
    if (isCurrent()) setWorkspaceLoading('plugins', false);
  }
}

export function updateLibrarySelection(id: string, checked: boolean): void {
  const selection = { ...useWorkspaceStore.getState().libraryData.selection };
  if (checked) selection[id] = true;
  else delete selection[id];
  patchLibraryData({ selection });
}

export function toggleLibrarySelectionForCurrentTab(checked: boolean): void {
  const { libraryData } = useWorkspaceStore.getState();
  const items = libraryData[libraryData.tab];
  const selection = { ...libraryData.selection };
  items.forEach((item) => {
    if (checked) selection[item.id] = true;
    else delete selection[item.id];
  });
  patchLibraryData({ selection });
}

export function updateLibraryRename(id: string | null): void {
  patchLibraryData({ renameItem: id });
}

export function updateLibrarySearch(query: string): void {
  patchLibraryData({ query });
}

export function updateLibraryTab(tab: string): void {
  patchLibraryData({ tab: tab === 'artifacts' ? 'artifacts' : 'files' });
}

export function getWorkspaceLibraryItem(id: string, collection: string): LibraryItem | null {
  const data = useWorkspaceStore.getState().libraryData;
  const rows = collection === 'artifacts' ? data.artifacts : data.files;
  return rows.find((item) => item.id === id) || null;
}

export async function removeLibraryItems(
  ids: string[],
  collection: 'files' | 'artifacts',
): Promise<void> {
  const label = collection;
  try {
    await Promise.all(
      ids.map((id) => apiFetch(`/api/${label}/${encodeURIComponent(id)}`, { method: 'DELETE' })),
    );
    patchLibraryData({ selection: {} });
    toast(ids.length + ' ' + label + ' deleted');
    await loadLibraryData();
  } catch {
    toast('Could not delete some items');
  }
}

export async function saveLibraryItemRename(
  id: string,
  collection: 'files' | 'artifacts',
  name: string,
): Promise<void> {
  const rows = useWorkspaceStore.getState().libraryData[collection];
  const item = rows.find((entry) => entry.id === id);
  const oldName = item ? item.name || item.title || '' : '';
  const newName = name.trim();
  updateLibraryRename(null);
  if (!newName || newName === oldName) return;
  try {
    await apiFetch('/api/' + collection + '/' + encodeURIComponent(id), {
      method: 'PATCH',
      body: collection === 'files' ? { name: newName } : { title: newName },
    });
    const updated = rows.map((entry) =>
      entry.id !== id
        ? entry
        : collection === 'files'
          ? { ...entry, name: newName }
          : { ...entry, title: newName },
    );
    patchLibraryData(collection === 'files' ? { files: updated } : { artifacts: updated });
    toast('Renamed');
  } catch {
    toast('Could not rename');
  }
}

export async function uploadLibraryFiles(files: FileList | File[]): Promise<void> {
  const selected = Array.from(files);
  if (!selected.length) return;
  try {
    for (const file of selected) {
      const body = new FormData();
      body.append('file', file);
      await apiFetch('/api/files', { method: 'POST', body });
    }
    toast(
      selected.length === 1 ? 'File added to Library' : selected.length + ' files added to Library',
    );
    await loadLibraryData();
  } catch {
    toast('Some files could not be uploaded');
  }
}

export async function deleteLibraryFile(id: string): Promise<void> {
  try {
    await apiFetch('/api/files/' + encodeURIComponent(id), { method: 'DELETE' });
    await loadLibraryData();
    toast('File deleted');
  } catch {
    toast('Could not delete file');
  }
}

export async function saveProjectRecord(
  projectId: string | null,
  data: Record<string, unknown>,
): Promise<void> {
  try {
    const request = apiFetch;
    const saved = projectId
      ? await request<CachedProject | { project: CachedProject }>(
          '/api/projects/' + encodeURIComponent(projectId),
          { method: 'PATCH', body: data },
        )
      : await request<CachedProject | { project: CachedProject }>('/api/projects', {
          method: 'POST',
          body: data,
        });
    const current = [...getCachedProjects()];
    const record =
      saved && typeof saved === 'object' && 'project' in saved
        ? (saved as { project: CachedProject }).project
        : saved;
    if (projectId)
      setCachedProjects(
        current.map((project) => (project.id === projectId ? { ...project, ...record } : project)),
      );
    else if (record && typeof record.id === 'string') setCachedProjects([...current, record]);
    setWorkspaceProjects(getCachedProjects());
    toast(projectId ? 'Project updated' : 'Project created');
  } catch {
    toast('Could not save project');
    throw new Error('project-save-failed');
  }
}

export async function deleteProjectRecord(id: string): Promise<void> {
  try {
    await apiFetch('/api/projects/' + encodeURIComponent(id), { method: 'DELETE' });
    setCachedProjects(getCachedProjects().filter((project) => project.id !== id));
    setWorkspaceProjects(getCachedProjects());
    toast('Project deleted');
  } catch {
    toast('Could not delete project');
  }
}

export async function connectProjectPlugin(id: string): Promise<void> {
  try {
    const request = apiFetch;
    const result = await request<{ status?: string; authorizationUrl?: string }>(
      '/api/project-connectors/' + encodeURIComponent(id) + '/connect',
      { method: 'POST' },
    );
    if (result && result.status === 'connected') {
      await loadPluginsData();
      toast('App connected');
      return;
    }
    if (!result || !result.authorizationUrl) throw new Error('No authorization URL was returned');
    rememberConnectorReturnContext(id);
    window.location.assign(result.authorizationUrl);
  } catch (error) {
    toast(error instanceof Error ? error.message : 'Could not start authorization');
  }
}

export async function refreshProjectPlugin(id: string): Promise<void> {
  try {
    await apiFetch('/api/project-connectors/' + encodeURIComponent(id) + '/status');
    await loadPluginsData();
  } catch (error) {
    toast(error instanceof Error ? error.message : 'Could not refresh authorization status');
  }
}

export async function submitProjectPluginCredentials(
  id: string,
  body: Record<string, unknown>,
): Promise<void> {
  try {
    const request = apiFetch;
    const result = await request<{ status?: string; error?: string }>(
      '/api/project-connectors/' + encodeURIComponent(id) + '/connect',
      { method: 'POST', body },
    );
    if (!result || result.status !== 'connected')
      throw new Error(result?.error || 'Could not connect.');
    await loadPluginsData();
  } catch (error) {
    toast(error instanceof Error ? error.message : 'Could not connect this app');
    throw error;
  }
}

export async function disconnectProjectPlugin(id: string, closeDialog?: () => void): Promise<void> {
  const confirmed = await getLegacyActions().confirm.showConfirm(
    'Disconnect this app?',
    'Socrates will remove the stored connection.',
    true,
  );
  if (confirmed === false) return;
  try {
    await apiFetch('/api/project-connectors/' + encodeURIComponent(id) + '/connection', {
      method: 'DELETE',
    });
    await loadPluginsData();
    closeDialog?.();
    toast('App disconnected');
  } catch (error) {
    toast(error instanceof Error ? error.message : 'Could not disconnect app');
  }
}
