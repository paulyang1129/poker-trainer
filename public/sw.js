// Poker Trainer's service worker: lets the app install and open offline.
// Pages: from the network first (so a new version shows at once), the cached
// copy when offline. Built files under /assets/ (their names change with each
// build): from the cache first. Only same-origin GET requests; Supabase and
// everything else go straight to the network.
const CACHE = 'poker-trainer-v1';
const SHELL = ['/', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== 'poker-trainer-meta').map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/_vercel/')) return;
  if (req.mode === 'navigate') {
    // Every path is the app (vercel.json): fall back to the cached shell.
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone();
      if (res.ok) caches.open(CACHE).then(c => c.put('/', copy));
      return res;
    }).catch(() => caches.match('/').then(r => r || caches.match(req))));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    })));
  }
});

// Due-spot reminders (src/platform/reminders.js): an installed app with periodic
// background sync gets one notice a day when review spots are due. The app
// leaves the next due day in the cache 'poker-trainer-meta'.
const META = 'poker-trainer-meta';
self.addEventListener('periodicsync', (e) => {
  if (e.tag !== 'due-spots') return;
  e.waitUntil((async () => {
    const c = await caches.open(META);
    const hit = await c.match('/__due-spots');
    if (!hit) return;
    const m = await hit.json().catch(() => null);
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (!m || !m.on || !m.nextDue || Date.now() < m.nextDue || m.lastDay === today) return;
    if (now.getHours() < 9 || now.getHours() >= 22) return;
    await self.registration.showNotification('Review spots are due', {
      body: 'Your review queue has spots you missed before. A few minutes keeps them fresh.',
      icon: '/icon-192.png', badge: '/icon-192.png', tag: 'due-spots', data: { url: '/' },
    });
    await c.put('/__due-spots', new Response(JSON.stringify({ ...m, lastDay: today }), { headers: { 'content-type': 'application/json' } }));
  })());
});

// A tap on a reminder opens the app (or brings an open one forward).
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = all.find(w => new URL(w.url).origin === self.location.origin);
    if (open) return open.focus();
    return self.clients.openWindow(e.notification.data?.url || '/');
  })());
});
