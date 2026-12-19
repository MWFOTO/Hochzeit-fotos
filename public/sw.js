/* FinalSnap Service Worker (Claude, 19.12.2026)
 * Nur für Foto-Erinnerungen per Push und damit das Album als App auf den Home-Bildschirm passt.
 * Kein Zwischenspeichern von Seiten oder Fotos: Alles kommt weiter direkt vom Server. */
'use strict';

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (event) { event.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  var title = data.title || '📸 Zeit für ein Foto!';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || 'Teile einen Moment im Album.',
    icon: '/app-icon-192.png',
    badge: '/app-icon-192.png',
    tag: data.tag || 'finalsnap',
    renotify: true,
    data: { url: data.url || '/' }
  }));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var client = list[i];
      var url = new URL(client.url);
      if (url.pathname === target.pathname && 'focus' in client) {
        return client.focus().then(function (c) { return c && 'navigate' in c ? c.navigate(target.href) : c; });
      }
    }
    return self.clients.openWindow(target.href);
  }));
});
