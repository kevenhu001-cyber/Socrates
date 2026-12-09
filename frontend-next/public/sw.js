/* Socrates push service worker.
   Deliberately minimal: no offline caching (the SPA is online-first),
   only durable push display + click-through to the originating chat. */

self.addEventListener('push', (event) => {
  let payload = { title: 'Socrates', body: '', url: '/' };
  try {
    payload = { ...payload, ...(event.data ? event.data.json() : {}) };
  } catch {
    // A non-JSON push still shows the generic title.
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body || '',
      icon: '/logo-256.png',
      badge: '/logo-256.png',
      data: { url: payload.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client) client.navigate(target).catch(() => undefined);
          return;
        }
      }
      return clients.openWindow(target);
    }),
  );
});
