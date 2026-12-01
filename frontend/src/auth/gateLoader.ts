import { shellHost } from '../ui/shellHosts.ts';
import { retryImport } from '../util/retryImport.ts';
import { showMountRecovery } from '../react/ui/mountRecovery';
import { i18n } from '../ui/legacyI18n.ts';
import { reportSwallow } from '../util/reportSwallow.ts';

const pending = new WeakSet<HTMLElement>();
const recoveries = new WeakMap<HTMLElement, () => void>();

/** The gate's state lives outside React. Only visitors who need account
 * access download its view; retain a usable native retry surface if loading fails. */
export function requestAuthGateMount(): void {
  const host = shellHost('authGate');
  if (!host || host.dataset.authGateReady === 'true' || pending.has(host)) return;
  recoveries.get(host)?.();
  recoveries.delete(host);
  pending.add(host);
  host.setAttribute('aria-busy', 'true');
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  status.textContent = i18n('common.loading', 'Loading…');
  host.replaceChildren(status);

  void retryImport(() => import('../react/auth/authGateHost.tsx'))
    .then(({ mountAuthGate }) => {
      if (host.isConnected && shellHost('authGate') === host) mountAuthGate();
    })
    .catch((error: unknown) => {
      reportSwallow(error, 'auth/gate.load');
      if (!host.isConnected || host.dataset.authGateReady === 'true') return;
      status.remove();
      recoveries.set(
        host,
        showMountRecovery(
          {
            host,
            spec: { hostId: 'authGate', label: 'auth-gate', mount: requestAuthGateMount },
            error,
            retry: () => {
              requestAuthGateMount();
              return undefined;
            },
          },
          i18n('error.generic', 'Something went wrong.'),
          i18n('error.retry', 'Try again'),
          'error.generic',
        ),
      );
    })
    .finally(() => {
      pending.delete(host);
      host.removeAttribute('aria-busy');
    });
}
