// Uygulama kabuğunu önbelleğe alır; API ve depolama (başka köken) istekleriyle ilgilenmez.
const V = 'notera-v1';
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(V).then(c => c.addAll(['./', './index.html', './manifest.webmanifest', './icon-192.png'])).catch(() => {}));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const keep = (r, res) => { if (res.ok) { const c = res.clone(); caches.open(V).then(x => x.put(r, c)); } return res; };
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.includes('/assets/')) { // dosya adları içerik özetli: önce önbellek
    e.respondWith(caches.match(r).then(h => h || fetch(r).then(res => keep(r, res))));
    return;
  }
  e.respondWith(fetch(r).then(res => keep(r, res)).catch(() => caches.match(r).then(h => h || caches.match('./index.html'))));
});
