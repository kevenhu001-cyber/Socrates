import { Label as ShadcnLabel } from '../../ui/v3/form';
import { Checkbox } from '../../ui/v3/checkbox';
import { Button as UiButton } from '../../ui/Button';
import type { useWorkspaceDispatch } from './workspace.hooks';
import type { LibraryDisplayItem } from './library.types';
import { librarySelectionKey } from './librarySelection';
import { i18n } from './workspaceUi';

interface LibrarySelectionBarProps {
  items: ReadonlyArray<LibraryDisplayItem>;
  selection: Record<string, boolean>;
  dispatch: ReturnType<typeof useWorkspaceDispatch>;
}

export function LibrarySelectionBar({ items, selection, dispatch }: LibrarySelectionBarProps) {
  const selected = items.filter((item) => !!selection[librarySelectionKey(item)]);
  const selectedCount = selected.length;
  const allSelected = items.length > 0 && selectedCount === items.length;

  return (
    <div className="library-selection-bar visible">
      <ShadcnLabel className="library-select-all">
        <Checkbox
          className="library-checkbox"
          checked={allSelected}
          indeterminate={selectedCount > 0 && !allSelected}
          onCheckedChange={(checked) => dispatch.toggleVisibleSelection(items, checked)}
          aria-label={i18n('library.selectAll', 'Select all')}
        />
        <span>
          {i18n('library.selectedCount', '{n} selected').replace('{n}', String(selectedCount))}
        </span>
      </ShadcnLabel>
      <UiButton
        type="submit"
        className="workspace-row-action library-bulk-delete"
        onClick={() => dispatch.deleteSelected(selected)}
        disabled={selectedCount === 0}
      >
        {i18n('library.deleteSelected', 'Delete selected')}
      </UiButton>
    </div>
  );
}
