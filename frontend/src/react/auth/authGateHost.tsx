import { shellHost } from '../../ui/shellHosts.ts';
import { lazy, Suspense } from 'react';
import { clerkPublishableKey } from '../../auth/clerkSession.ts';
import { flushSync } from 'react-dom';
import { mountOwnedRoot, type OwnedRootHandle } from '../lib/boot/ownedRoot';
import { applyLegacyI18n } from '../../ui/legacyI18n.ts';
import { AuthGate } from './AuthGate';

const ClerkGate = lazy(() => import('./ClerkGate'));

let gateRoot: OwnedRootHandle | null = null;
let gateHost: HTMLElement | null = null;

/**
 * Mounts the auth gate once. `flushSync` keeps the complete React surface
 * available as soon as the on-demand chunk resolves. URL-route handlers
 * write to the auth UI store even before the first mount.
 *
 * The initial translation pass still uses the app's legacy i18n adapter, so
 * replay it after React has mounted the elements that carry translation keys.
 */
export function mountAuthGate(): OwnedRootHandle | null {
  const host = shellHost('authGate');
  if (!host) return null;
  if (gateHost !== host) unmountAuthGate();
  if (!gateRoot) {
    flushSync(() => {
      gateRoot = mountOwnedRoot(
        host,
        'auth-gate',
        clerkPublishableKey &&
          !(window as Window & { ReactNativeWebView?: unknown }).ReactNativeWebView ? (
          <Suspense fallback={<div role="status">Loading…</div>}>
            <ClerkGate />
          </Suspense>
        ) : (
          <AuthGate />
        ),
      );
    });
  }
  gateHost = host;
  host.dataset.authGateReady = 'true';
  applyLegacyI18n();
  return gateRoot;
}

export function unmountAuthGate(): void {
  const root = gateRoot;
  gateRoot = null;
  if (gateHost) delete gateHost.dataset.authGateReady;
  gateHost = null;
  if (root) root.destroy();
}
