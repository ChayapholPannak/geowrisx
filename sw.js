// Offline cache for GeoWrisX (v2).
// Strategy: navigation + code = network-first (always fresh online, cached offline).
//           media/assets = cache-first, filled at runtime.
// API and SSE are never cached.
const V = 'gwx-v7';
const CORE = [
  './', './index.html', './app.html', './offline.html', './404.html',
  './style.css', './crops.css', './site.css', './admin.css',
  './app.js', './app_extra.js', './static_mode.js', './model3d.js', './screen.js',
  './crops.js', './trial.js', './i18n.js', './landing3d.js', './diag.js', './pwa.js',
  './site_nav.js', './trial_sim.js', './viewer.js', './site_content.js',
  './admin.html', './admin.js', './data/content.json', './shops.json',
  './vendor/three.module.js', './vendor/GLTFLoader.js', './vendor/OrbitControls.js',
  './vendor/RoomEnvironment.js', './vendor/BufferGeometryUtils.js', './vendor/meshopt_decoder.module.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
  './icons/favicon-32.png', './icons/mark.svg',
  './img/hero.jpg', './manifest.webmanifest'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(V)
      .then((c) => Promise.allSettled(CORE.map((u) => c.add(new Request(u, { cache: 'reload' })))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

const isCode = (p) => /\.(html|js|css|json|webmanifest)$/.test(p) || p.endsWith('/');

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== location.origin) return;                 // fonts/CDN: let the network handle it
  if (u.pathname.endsWith('.mp4')) return;                  // never buffer video
  if (u.pathname.startsWith('/api/') || u.pathname === '/events') return;
  if (req.headers.has('range')) return;                     // PDF/video range requests bypass cache

  const nav = req.mode === 'navigate';
  const code = nav || isCode(u.pathname);

  if (code) {
    e.respondWith(
      fetch(req)
        .then((r) => {
          if (r.ok) { const c = r.clone(); caches.open(V).then((x) => x.put(req, c)); }
          return r;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true }).then((hit) =>
            hit || (nav ? caches.match('./offline.html') : undefined) || Response.error()
          )
        )
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((hit) =>
      hit || fetch(req).then((r) => {
        if (r.ok && r.type === 'basic') { const c = r.clone(); caches.open(V).then((x) => x.put(req, c)); }
        return r;
      })
    )
  );
});
