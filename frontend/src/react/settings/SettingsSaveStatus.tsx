import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { useSettingsSaveStore, type SettingsSaveStatus as SaveStatus } from './settings.store';
import type { SettingsLabel } from './settings.types';

function saveStatusLabel(status: SaveStatus, label: SettingsLabel): string {
  switch (status) {
    case 'saving':
      return label('保存中…', 'Saving…');
    case 'saved':
      return label('已保存', 'Saved');
    default:
      return label('自动保存', 'Saved automatically');
  }
}

/**
 * SettingsSaveStatus — the pane header's account of the current save.
 *
 * A preference row changes immediately; this indicator says whether the
 * account copy followed. It replaces the permanent "saved automatically"
 * note, which could not distinguish a pending write from a failed one.
 */
export function SettingsSaveStatus({ label }: Readonly<{ label: SettingsLabel }>) {
  const { message, retry, status } = useSettingsSaveStore();

  if (status === 'error') {
    return (
      <output className="settings-save-hint" data-state="error" aria-live="polite">
        <Icon name="close" size={14} aria-hidden />
        <span>{message || label('保存失败', 'Save failed')}</span>
        {retry ? (
          <Button variant="link" size="xs" className="settings-save-retry" onClick={retry}>
            {label('重试', 'Retry')}
          </Button>
        ) : null}
      </output>
    );
  }

  return (
    <output className="settings-save-hint" data-state={status} aria-live="polite">
      {status === 'saving' ? null : <Icon name="check" size={14} aria-hidden />}
      {saveStatusLabel(status, label)}
    </output>
  );
}
