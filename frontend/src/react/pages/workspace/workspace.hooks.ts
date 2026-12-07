import { exitPluginsView } from '../../../sidebar/navigation.service';
import { getLegacyActions } from '../../legacy/gateway.ts';
import { useShallow } from 'zustand/react/shallow';
import { patchLibraryData, useWorkspaceStore } from './workspace.store';
import { i18n } from '../../../ui/legacyI18n';
import type { LibrarySelectionTarget } from './librarySelection';
import type { WorkspacePage } from '../../../sidebar/navigation.destinations';
import {
  openArxivSearch,
  openLibraryItem,
  openProjectConnectorForm,
  openProjectForm,
  openProjectWorkspace,
  openZoteroLibrary,
} from './workspace.dialogs';
import {
  deleteLibraryFile,
  connectProjectPlugin,
  refreshProjectPlugin,
  removeLibraryItems,
  saveLibraryItemRename,
  updateLibrarySelections,
  updateLibraryRename,
  updateLibrarySearch,
  updateLibraryTab,
} from './workspace.service';

export function useWorkspaceSnapshot(page: WorkspacePage) {
  return useWorkspaceStore(
    useShallow((state) => {
      const loading = state.loadingByPage[page];
      const error = state.errorByPage[page];
      switch (page) {
        case 'library':
          return { page, loading, error, data: state.libraryData };
        case 'projects':
          return { page, loading, error, data: state.projectsData };
        case 'plugins':
          return {
            page,
            loading,
            error,
            data: state.pluginsData,
            configured: state.projectConnectorConfigured,
            openConnectorAvailable: state.openConnectorAvailable,
          };
      }
    }),
  );
}

const workspaceActions = {
  switchTab: (tab: string) => updateLibraryTab(tab),
  filter: (query: string) => updateLibrarySearch(query),
  openItem: openLibraryItem,
  toggleSelect: (item: LibrarySelectionTarget, checked: boolean) =>
    updateLibrarySelections([item], checked),
  toggleVisibleSelection: (items: ReadonlyArray<LibrarySelectionTarget>, checked: boolean) =>
    updateLibrarySelections(items, checked),
  clearSelection: () => patchLibraryData({ selection: {} }),
  deleteSelected: async (selected: ReadonlyArray<LibrarySelectionTarget>) => {
    // Capture the visible selection before prompting. Library can show files
    // and artifacts together, so don't use a global tab or a later selection.
    const fileIds = new Set<string>();
    const artifactIds = new Set<string>();
    for (const item of selected) {
      (item.itemType === 'files' ? fileIds : artifactIds).add(item.id);
    }
    const count = fileIds.size + artifactIds.size;
    if (!count) return;
    const confirmed = await getLegacyActions().confirm.showConfirm(
      i18n('library.confirmDeleteSelection', 'Delete {n} selected items?').replace(
        '{n}',
        String(count),
      ),
      i18n('library.confirmDeleteSelectionDesc', 'This cannot be undone.'),
      true,
    );
    if (confirmed !== true) return;
    if (fileIds.size) await removeLibraryItems([...fileIds], 'files');
    if (artifactIds.size) await removeLibraryItems([...artifactIds], 'artifacts');
  },
  startRename: (id: string, _key: string) => updateLibraryRename(id),
  cancelRename: () => updateLibraryRename(null),
  saveRename: (input: HTMLInputElement) =>
    saveLibraryItemRename(
      input.dataset.renameId || '',
      input.dataset.renameKey === 'artifacts' ? 'artifacts' : 'files',
      input.value,
    ),
  deleteFile: async (id: string) => {
    const confirmed = await getLegacyActions().confirm.showConfirm(
      'Delete this file?',
      'It will be removed from your library.',
      true,
    );
    if (confirmed === false) return;
    await deleteLibraryFile(id);
  },
  renameArtifact: (id: string) => updateLibraryRename(id),
  createProject: () => openProjectForm(),
  editProject: (id: string) => openProjectForm(id),
  openProject: openProjectWorkspace,
  connectPlugin: connectProjectPlugin,
  refreshPlugin: refreshProjectPlugin,
  openPluginForm: openProjectConnectorForm,
  exitPlugins: exitPluginsView,
  openArxiv: openArxivSearch,
  openZotero: openZoteroLibrary,
};

export function useWorkspaceDispatch() {
  return workspaceActions;
}

export function setWorkspaceLibraryTab(tab: string): void {
  patchLibraryData({ tab: tab === 'artifacts' ? 'artifacts' : 'files' });
}
