const CACHE = 'steps-v14';
const ASSETS = ['./', 'index.html', 'styles.css', 'app.js', 'scoring.js', 'config.js', 'store-local.js', 'store-supabase.js'];
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(ASSETS.map(a => fetch(a, { cache: 'no-cache', credentials: 'same-origin' }).then(r => r.ok ? c.put(a, r) : null))))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
// Network first with HTTP revalidation so iOS Safari picks up deploys immediately; cache as offline fallback.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); } return r; })
      .catch(() => caches.match(e.request))
  );
});
