import { useRef } from 'react';
import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { useSettingsSaveStore } from './settings.store';
import type { SettingsLabel } from './settings.types';

/** Keep the live region mounted, but don't announce a successful account save
 * until there actually was one. Local preference controls update independently. */
export function SettingsSaveStatus({ label }: Readonly<{ label: SettingsLabel }>) {
  const { message, retry, status } = useSettingsSaveStore();
  const region = useRef<HTMLOutputElement>(null);

  return (
    <output
      ref={region}
      className="settings-save-hint"
      data-state={status}
      tabIndex={-1}
      aria-live="polite"
      aria-atomic="true"
    >
      {status === 'saving' && label('正在同步…', 'Syncing…')}
      {status === 'saved' && (
        <>
          <Icon name="check" size={14} aria-hidden />
          {label('已同步到账号', 'Synced to account')}
        </>
      )}
      {status === 'error' && (
        <>
          <span>{message || label('未能同步到账号。', 'Couldn’t sync to your account.')}</span>
          {retry && (
            <Button
              variant="link"
              size="xs"
              className="settings-save-retry"
              onClick={() => {
                // The trigger disappears while retrying; keep keyboard focus in this context.
                region.current?.focus({ preventScroll: true });
                retry();
              }}
            >
              {label('重试', 'Retry')}
            </Button>
          )}
        </>
      )}
    </output>
  );
}
