import { shellHost } from '../../../ui/shellHosts.ts';
import { t } from '../../../i18n/index';
import { reportSwallow } from '../../../util/reportSwallow';
import { ImportDeadlineError, isImportLoadError, retryImport } from '../../../util/retryImport';
import { i18n } from '../../../ui/legacyI18n.ts';
import { hasOwnedRoot } from './ownedRoot';

type PageMount = (host: HTMLElement) => void;
interface PageState {
  loaded: boolean;
  pending?: Promise<boolean>;
}
const pages = new WeakMap<HTMLElement, PageState>();

/** Import once per in-flight host. Resolve against the captured DOM node so
 * a late import cannot mount into a replacement panel or overwrite its UI. */
export function loadPage(
  hostId: string,
  load: () => Promise<PageMount>,
  afterMount?: () => void | Promise<void>,
): Promise<boolean> {
  const host = shellHost(hostId);
  if (!host) return Promise.resolve(false);
  let state = pages.get(host);
  if (!state) {
    state = { loaded: hasOwnedRoot(host) };
    pages.set(host, state);
  }
  const current = state;
  const isCurrentHost = () => shellHost(hostId) === host;
  if (!current.pending) {
    if (!current.loaded) {
      host.classList.remove('visually-hidden');
      const skeleton = document.createElement('div');
      skeleton.className = 'workspace-chunk-loading';
      skeleton.setAttribute('role', 'status');
      const label = document.createElement('span');
      label.className = 'workspace-chunk-loading-label shimmer-text';
      label.textContent = t('common.loading');
      const line = document.createElement('span');
      line.className = 'workspace-chunk-loading-line workspace-skeleton-shimmer';
      const shortLine = document.createElement('span');
      shortLine.className =
        'workspace-chunk-loading-line workspace-skeleton-shimmer workspace-chunk-loading-line-short';
      skeleton.append(label, line, shortLine);
      host.replaceChildren(skeleton);
      host.setAttribute('aria-busy', 'true');
    }
    current.pending = Promise.resolve()
      .then(() => retryImport(load))
      .then((mount) => {
        if (!isCurrentHost()) return false;
        mount(host);
        current.loaded = true;
        return true;
      })
      .catch((error) => {
        reportSwallow(error, `react:page:${hostId}`);
        // Never replace an already-mounted React tree with an error string.
        if (isCurrentHost() && !current.loaded && !hasOwnedRoot(host)) {
          const panel = document.createElement('div');
          panel.className = 'workspace-chunk-loading ui-page-status';
          panel.dataset.pageStatus = 'error';
          const message = document.createElement('span');
          message.className = 'ui-page-status-message';
          message.setAttribute('role', 'alert');
          message.textContent = t('page.loadFailed');
          const retry = document.createElement('button');
          retry.type = 'button';
          retry.className = 'btn btn-ghost btn-touch ui-page-status-retry';
          retry.textContent = t('common.retry');
          retry.addEventListener('click', () => void loadPage(hostId, load, afterMount));
          panel.append(message);
          if (isImportLoadError(error) || error instanceof ImportDeadlineError) {
            const hint = document.createElement('span');
            hint.className = 'ui-page-status-description';
            hint.textContent = i18n(
              'page.chunkRecoveryHint',
              'If retry fails, save any unsaved work and reload the page.',
            );
            panel.appendChild(hint);
          }
          panel.appendChild(retry);
          host.replaceChildren(panel);
        }
        return false;
      })
      .finally(() => {
        host.removeAttribute('aria-busy');
        current.pending = undefined;
      });
  }
  const pending = current.pending;
  if (!afterMount) return pending;
  return pending
    .then(async (loaded) => {
      if (loaded && isCurrentHost()) await afterMount();
      return loaded;
    })
    .catch((error) => {
      reportSwallow(error, `react:page:${hostId}:after-mount`);
      return false;
    });
}
