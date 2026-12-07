import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { useSettingsSaveStore } from './settings.store';
import type { SettingsLabel } from './settings.types';

/**
 * SettingsSaveStatus — the pane header's account of the current save.
 *
 * A preference row changes immediately; this indicator says whether the
 * account copy followed. It replaces the permanent "saved automatically"
 * note, which could not distinguish a pending write from a failed one.
 */
export function SettingsSaveStatus({ label }: { label: SettingsLabel }) {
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
      {status === 'saving'
        ? label('保存中…', 'Saving…')
        : status === 'saved'
          ? label('已保存', 'Saved')
          : label('自动保存', 'Saved automatically')}
    </output>
  );
}
