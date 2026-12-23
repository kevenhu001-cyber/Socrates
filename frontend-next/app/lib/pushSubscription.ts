import { api } from './api';

/* Shared with the settings section, which owns the user-facing controls. */
const PUSH_ENDPOINT_KEY = 'socrates-push-endpoint';

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(normalized);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window;
}

function storedEndpoint(): string | null {
  try {
    return localStorage.getItem(PUSH_ENDPOINT_KEY);
  } catch {
    return null;
  }
}

/* The endpoint marker is owned here so every unsubscribe path clears the
   same key the subscribe path writes. */
export function forgetPushEndpoint(): void {
  try {
    localStorage.removeItem(PUSH_ENDPOINT_KEY);
  } catch {
    /* empty-catch: intentional — endpoint cleanup is best-effort */
  }
}

/* The browser half of a subscription: service worker, push manager and the
   server-side endpoint row. The server treats re-registration of the same
   token as a no-op, so this is safe to run as a self-heal on every boot. */
export async function subscribeBrowserPush(pushKey: string): Promise<string | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.register('/sw.js');
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(pushKey) as BufferSource,
    }));
  const endpoint = subscription.endpoint;
  if (storedEndpoint() !== endpoint) {
    await api('/api/v2/notifications/register', {
      method: 'POST',
      body: JSON.stringify({ token: JSON.stringify(subscription.toJSON()), platform: 'web' }),
    });
    try {
      localStorage.setItem(PUSH_ENDPOINT_KEY, endpoint);
    } catch {
      /* empty-catch: intentional — endpoint persistence is best-effort */
    }
  }
  return endpoint;
}

/* Boot-time self-heal. A sign-out detaches this browser's subscription for
   shared-device hygiene, so a later sign-in on the same browser must not
   depend on the user reopening notification settings to get pushes back.
   Runs only when the browser permission is already granted and delivery is
   configured; never prompts, never throws. */
export async function ensureBrowserPush(): Promise<void> {
  try {
    if (!pushSupported() || typeof Notification === 'undefined') return;
    if (Notification.permission !== 'granted') return;
    const { publicKey } = await api<{ publicKey: string | null }>(
      '/api/v2/notifications/public-key',
    );
    if (!publicKey) return;
    await subscribeBrowserPush(publicKey);
  } catch {
    /* empty-catch: intentional — a failed self-heal leaves the settings toggle as the manual path */
  }
}

/* Sign-out hygiene for shared browsers: detach only this browser's push
   subscription (server row and browser-side) so the account's private
   task/research pushes stop arriving here, while the user's other devices
   keep their subscriptions. Best-effort by contract — a sign-out must never
   fail or hang because a push service is unreachable. */
export async function detachPushSubscription(): Promise<void> {
  const detach = async () => {
    if (!pushSupported()) return;
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;
    const token = JSON.stringify(subscription.toJSON());
    await Promise.all([
      api('/api/v2/notifications/unregister', {
        method: 'DELETE',
        body: JSON.stringify({ token }),
      }).catch(() => undefined),
      subscription.unsubscribe().catch(() => false),
    ]);
    forgetPushEndpoint();
  };
  /* Browser push APIs and the network can both stall; a sign-out is a user
     intent that must not wait on either. The cleanup continues in the
     background after the timeout — the page simply does not block on it. */
  await Promise.race([
    detach().catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 3000)),
  ]);
}
