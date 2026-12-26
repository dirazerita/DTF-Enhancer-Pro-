// Simpan berkas aplikasi untuk dipakai luring dan pasang tajuk isolasi agar WASM bisa memakai banyak inti.
const NAME = 'tinta-tajam-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== NAME) await caches.delete(k);
  await self.clients.claim();
})()));
const isolate = (r) => {
  if (r.status === 0) return r;
  const h = new Headers(r.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
};
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(NAME);
    const fixed = /\/(assets|models|ort)\//.test(u.pathname);
    if (fixed) { const hit = await c.match(e.request); if (hit) return isolate(hit); }
    try {
      const r = await fetch(e.request);
      if (r.ok) e.waitUntil(c.put(e.request, r.clone()).catch(() => undefined));
      return isolate(r);
    } catch (x) {
      const hit = await c.match(e.request, { ignoreSearch: true });
      if (hit) return isolate(hit);
      throw x;
    }
  })());
});
