/* Handball Spielzeit – hält die App offline verfügbar und holt neue Versionen sofort. */
const CACHE = 'spielzeit-v6';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];
const NET_TIMEOUT = 3000; // so lange wartet die App beim Start auf das Netz, dann nimmt sie die gespeicherte Version

self.addEventListener('install', (e) => {
  // cache: 'reload' umgeht den Zwischenspeicher des Browsers: gespeichert wird wirklich die neue Version
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((u) => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function within(promise, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    promise.then((r) => { clearTimeout(t); resolve(r); }, () => { clearTimeout(t); resolve(null); });
  });
}

// Safari lehnt umgeleitete Antworten für Seitenaufrufe ab: dann eine saubere Kopie liefern
async function clean(res) {
  if (!res.redirected) return res;
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const isPage = req.mode === 'navigate' || /\/(index\.html)?$/.test(url.pathname);

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);

    if (isPage) {
      // Die Seite selbst: zuerst aus dem Netz (immer die neueste Version), ohne Netz die gespeicherte.
      const net = fetch(req, { cache: 'no-store' }).then(async (res) => {
        if (!res || !res.ok) return null;
        const page = await clean(res);
        if (page.type === 'basic' || page.type === 'default') await cache.put('./index.html', page.clone());
        return page;
      }).catch(() => null);
      const fresh = await within(net, NET_TIMEOUT);
      if (fresh) return fresh;
      e.waitUntil(net);
      return (await cache.match('./index.html')) || (await cache.match(req, { ignoreSearch: true })) || (await net) || Response.error();
    }

    // Symbole und Manifest: aus dem Speicher, im Hintergrund auffrischen
    const hit = await cache.match(req, { ignoreSearch: true });
    const net = fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || Response.error();
  })());
});
