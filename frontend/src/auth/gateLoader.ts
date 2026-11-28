import { retryImport } from '../react/lib/boot/retryImport';
import { i18n } from '../ui/legacyI18n.ts';
import { reportSwallow } from '../util/reportSwallow.ts';

const pending = new WeakSet<HTMLElement>();

/** The gate's state lives outside React. Only visitors who need account
 * access download its view; retain a usable native retry surface if loading fails. */
export function requestAuthGateMount(): void {
  const host = document.getElementById('authGate');
  if (!host || host.dataset.authGateReady === 'true' || pending.has(host)) return;
  pending.add(host);
  host.setAttribute('aria-busy', 'true');
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  status.textContent = i18n('common.loading', 'Loading…');
  host.replaceChildren(status);

  void retryImport(() => import('../react/auth/authGateHost.tsx'))
    .then(({ mountAuthGate }) => {
      if (host.isConnected && document.getElementById('authGate') === host) mountAuthGate();
    })
    .catch((error: unknown) => {
      reportSwallow(error, 'auth/gate.load');
      if (!host.isConnected || host.dataset.authGateReady === 'true') return;
      status.textContent = i18n('error.generic', 'Something went wrong.');
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn btn-ghost btn-touch';
      retry.dataset.slot = 'button';
      retry.textContent = i18n('error.retry', 'Try again');
      retry.addEventListener('click', requestAuthGateMount, { once: true });
      status.append(' ', retry);
    })
    .finally(() => {
      pending.delete(host);
      host.removeAttribute('aria-busy');
    });
}
