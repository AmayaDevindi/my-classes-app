// Keeps the app itself on the device, so it opens without internet. Notes are kept by the app.
const V = 'study-5';
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'lib.js', 'store.js', 'degrees.js', 'connect.js', 'sign.js', 'ui.js', 'md.js', 'calendar.js', 'reader.js', 'reader.html', 'reader-frame.js', 'vendor/embedpdf/browser-BKLM0ThC-BCLQGPD6.js', 'vendor/embedpdf/direct-engine-DVLMOJWp.js', 'vendor/embedpdf/embedpdf-cl9qiF45.js', 'vendor/embedpdf/embedpdf.js', 'vendor/embedpdf/pdfium.wasm', 'vendor/embedpdf/worker-engine-BCCrxWYm.js', 'icon.svg', 'manifest.webmanifest', 'vendor/markdown-it.min.js', 'vendor/katex.min.js', 'vendor/katex.min.css', 'vendor/mermaid.min.js', 'vendor/fonts/atkinson-hyperlegible-latin-400-normal.woff2', 'vendor/fonts/atkinson-hyperlegible-latin-700-normal.woff2', ...['AMS-Regular', 'Main-Regular', 'Main-Bold', 'Main-Italic', 'Math-Italic', 'Size1-Regular', 'Size2-Regular', 'Size3-Regular', 'Size4-Regular'].map((f) => 'vendor/fonts/KaTeX_' + f + '.woff2')];
self.addEventListener('install', (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== V).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(V);
    try { const r = await Promise.race([fetch(e.request), new Promise((_, no) => setTimeout(no, 3500))]); if (r.ok) c.put(e.request, r.clone()); return r; }
    catch { return (await c.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' ? c.match('./') : fetch(e.request)); }
  })());
});
