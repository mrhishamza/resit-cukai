// Keeps the app working offline. App files and tax rules: newest copy first. The large reading engine: saved copy first.
const CACHE = 'resit-cukai-1';
const SHELL = ['./', 'index.html', 'app.css', 'about.html', 'privacy.html', 'pages.css', 'config.js', 'manifest.webmanifest', 'js/app.js', 'js/tax.js', 'js/parse.js', 'js/rules.js', 'js/store.js', 'js/image.js', 'js/zip.js', 'js/drive.js', 'fonts/figtree.woff2', 'icons/icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('resit-cukai-') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const heavy = /\/(vendor|fonts|icons)\//.test(u.pathname);
  e.respondWith((async () => {
    const c = await caches.open(CACHE), saved = () => c.match(e.request, { ignoreSearch: !u.pathname.includes('/rules/') });
    if (heavy) { const hit = await saved(); if (hit) return hit; }
    try {
      const r = await fetch(e.request);
      if (r.ok) e.waitUntil(c.put(e.request, r.clone()));
      return r;
    } catch (err) {
      const hit = await saved() || (e.request.mode === 'navigate' && await c.match('index.html'));
      if (!hit) throw err;
      const h = new Headers(hit.headers); h.set('x-from-cache', '1');
      return new Response(hit.body, { status: hit.status, headers: h });
    }
  })());
});
