import { createPortal } from 'react-dom';
import { shellHost } from '../../ui/shellHosts';
import { useSessionLoadFeedback } from '../../session/sessionLoadFeedback';
import { i18n } from '../../ui/legacyI18n';

/** The status is outside the scroll list and survives main-view changes.
 * Keep one painted node through a quick abort/reopen; only the live-region
 * content changes when the current navigation becomes visible. */
export function SessionLoadIndicator() {
  const visible = useSessionLoadFeedback((state) => state.visible);
  const host = shellHost('mainContent');
  if (!host) return null;
  const label = i18n('chat.history.loadingSession', 'Loading conversation…');
  return createPortal(
    <>
      <div
        className="session-load-indicator"
        data-visible={visible ? 'true' : 'false'}
        aria-hidden="true"
      >
        {label}
      </div>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {visible ? label : ''}
      </span>
    </>,
    host,
  );
}
