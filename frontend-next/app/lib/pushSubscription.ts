import { api } from './api';

/* Shared with the settings section, which owns the subscribe side. */
const PUSH_ENDPOINT_KEY = 'socrates-push-endpoint';

/* Sign-out hygiene for shared browsers: detach only this browser's push
   subscription (server row and browser-side) so the account's private
   task/research pushes stop arriving here, while the user's other devices
   keep their subscriptions. Best-effort by contract — a sign-out must never
   fail or hang because a push service is unreachable. */
export async function detachPushSubscription(): Promise<void> {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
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
    try {
      localStorage.removeItem(PUSH_ENDPOINT_KEY);
    } catch {
      /* empty-catch: intentional — endpoint cleanup is best-effort */
    }
  } catch {
    /* empty-catch: intentional — sign-out proceeds regardless of push state */
  }
}
