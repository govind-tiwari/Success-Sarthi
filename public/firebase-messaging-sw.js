/* eslint-disable no-restricted-globals */
/**
 * Success Sarthi Web Push Service Worker (FCM HTTP v1 compatible).
 * - Contains zero hardcoded secrets or API keys.
 * - Handles background webpush notifications, tag deduplication,
 *   foreground client messaging, and click deep-linking.
 */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { notification: { title: 'Success Sarthi', body: event.data ? event.data.text() : '' } };
  }

  const notif = payload.notification || {};
  const data = payload.data || {};
  const title = notif.title || data.title || 'Success Sarthi';
  const body = notif.body || data.body || 'You have a new school notification.';
  const notificationId = data.notificationId || notif.tag || '';
  const actionRoute = data.actionRoute || 'overview';
  const tag = notificationId || `sarthi-${actionRoute}`;

  const targetUrl =
    (payload.fcmOptions && payload.fcmOptions.link) ||
    `/?module=${encodeURIComponent(actionRoute)}${
      notificationId ? `&notif=${encodeURIComponent(notificationId)}` : ''
    }`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      const hasFocusedClient = windowClients.some((client) => client.focused && client.visibilityState === 'visible');

      // Notify open tabs immediately so their bell badge & history update live
      for (const client of windowClients) {
        client.postMessage({
          type: 'SARTHI_PUSH_RECEIVED',
          notificationId,
          actionRoute,
          title,
          body,
        });
      }

      // Prevent duplicate OS banner if user is already actively looking at the app
      if (hasFocusedClient) {
        return undefined;
      }

      return self.registration.showNotification(title, {
        body,
        icon: notif.icon || '/pwa-192x192.png',
        badge: notif.badge || '/pwa-192x192.png',
        tag,
        renotify: Boolean(notificationId),
        data: {
          url: targetUrl,
          actionRoute,
          notificationId,
          eventType: data.eventType || '',
        },
      });
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const actionRoute = data.actionRoute || 'overview';
  const notificationId = data.notificationId || '';
  const targetUrl = data.url || `/?module=${encodeURIComponent(actionRoute)}`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({
            type: 'SARTHI_NOTIFICATION_CLICK',
            actionRoute,
            notificationId,
          });
          return undefined;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
