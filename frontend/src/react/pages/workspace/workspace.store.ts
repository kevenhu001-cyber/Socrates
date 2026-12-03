import { create } from 'zustand';
import type { WorkspacePage } from '../../../sidebar/navigation.destinations';
import type { LibraryItem, PluginItem, ProjectItem, WorkspaceSnapshot } from './types';

export type WorkspaceState = WorkspaceSnapshot;

const INITIAL: WorkspaceState = {
  libraryData: {
    files: [],
    artifacts: [],
    tab: 'files',
    query: '',
    selection: {},
    renameItem: null,
  },
  projectsData: [],
  pluginsData: [],
  projectConnectorConfigured: false,
  openConnectorAvailable: false,
  loadingByPage: { library: false, projects: false, plugins: false },
  loadedByPage: { library: false, projects: false, plugins: false },
  errorByPage: { library: null, projects: null, plugins: null },
};

export const useWorkspaceStore = create<WorkspaceState>(() => INITIAL);

export function patchLibraryData(patch: Partial<WorkspaceState['libraryData']>): void {
  useWorkspaceStore.setState((state) => ({ libraryData: { ...state.libraryData, ...patch } }));
}

export function setLibraryCollections(
  files: ReadonlyArray<LibraryItem>,
  artifacts: ReadonlyArray<LibraryItem>,
): void {
  useWorkspaceStore.setState((state) => ({
    libraryData: { ...state.libraryData, files: [...files], artifacts: [...artifacts] },
    loadedByPage: { ...state.loadedByPage, library: true },
  }));
}

export function setWorkspaceProjects(projects: ReadonlyArray<ProjectItem>): void {
  useWorkspaceStore.setState((state) => ({
    projectsData: [...projects],
    loadedByPage: { ...state.loadedByPage, projects: true },
  }));
}

export function setWorkspacePlugins(
  plugins: ReadonlyArray<PluginItem>,
  options: { projectConnectorConfigured: boolean; openConnectorAvailable: boolean },
): void {
  useWorkspaceStore.setState((state) => ({
    pluginsData: [...plugins],
    projectConnectorConfigured: options.projectConnectorConfigured,
    openConnectorAvailable: options.openConnectorAvailable,
    loadedByPage: { ...state.loadedByPage, plugins: true },
  }));
}

/** Independent loading flags prevent one page's request from blanking another. */
export function setWorkspaceLoading(page: WorkspacePage, loading: boolean): void {
  useWorkspaceStore.setState((state) => ({
    loadingByPage: { ...state.loadingByPage, [page]: loading },
  }));
}

/** Only the affected page receives its request failure. */
export function setWorkspaceError(
  page: WorkspacePage,
  error: WorkspaceState['errorByPage'][WorkspacePage],
): void {
  useWorkspaceStore.setState((state) => ({
    errorByPage: { ...state.errorByPage, [page]: error },
    loadedByPage:
      error === 'unauthorized' ? { ...state.loadedByPage, [page]: false } : state.loadedByPage,
  }));
}
