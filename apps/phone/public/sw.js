/* Keeps the page itself on the phone, so it opens with no connection. Nothing from the computer is kept here: what
 * the computer says comes over the sealed link, and the page's small copy of it is in src/keep.ts. */
const KEPT = 'mobius-page';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const kept = await caches.open(KEPT);
    try {
      const fresh = await fetch(request);
      if (fresh.ok) await kept.put(request, fresh.clone());
      return fresh;
    } catch (error) {
      const was = await kept.match(request, { ignoreSearch: true });
      if (was) return was;
      throw error;
    }
  })());
});

/* Something waits. The message is empty, so there is nothing to show but this. */
self.addEventListener('push', (e) => e.waitUntil(self.registration.showNotification('Mobius', { body: 'Something is waiting for you', tag: 'waiting', icon: 'icon-192.png' })));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    return page ? page.focus() : self.clients.openWindow('./');
  })());
});
