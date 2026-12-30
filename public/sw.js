// Service worker. Caches only the app itself (page shell and built files) so teachers can open the app with no network.
// It never caches Supabase data, fees, results or other people's records: those come from the network only.
const SHELL = 'gradeva-shell-v4';
const OFFLINE = '/offline.html';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll([OFFLINE, '/']).catch(() => c.add(OFFLINE)))); self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // Supabase and Paystack are other origins: never touched
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/assets/')) { // built files have hashed names and never change, so any stored copy is right: ignoreVary stops the server's Vary: Origin hiding it from a different kind of request
    e.respondWith(caches.open(SHELL).then(async (c) => { const hit = await c.match(req, { ignoreVary: true }); if (hit) return hit; const res = await fetch(req); if (res.ok) c.put(req, res.clone()); return res; }));
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put('/', copy)); } return res; })
      .catch(async () => (await caches.match('/')) || (await caches.match(OFFLINE))));
  }
});
