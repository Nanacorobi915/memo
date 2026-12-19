// 付箋メモの Service Worker。ネットが先・4 秒返らない/圏外なら控え（古い画面を出し続けない）。
const cacheName = 'memo-pwa-c1ba996ce9';
const shell = ['./index.html', './manifest.json', './icon-180.png', './icon-192.png', './icon-512.png'];
const scope = self.registration.scope;
const page = new URL('./index.html', scope).href;
const assets = new Set(shell.map((file) => new URL(file, scope).href));
const waitMs = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell.map((file) => new Request(new URL(file, scope), { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('memo-pwa-') && name !== cacheName) await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const target = request.mode === 'navigate' && url.href.startsWith(scope) ? page : url.href;
  if (!assets.has(target)) return;     // 同期の通信などは触らない
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const net = await Promise.race([
        fetch(target, { cache: 'no-cache' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('遅い')), waitMs)),
      ]);
      if (net.ok) { await cache.put(target, net.clone()); return net; }
    } catch { /* 控えへ */ }
    return (await cache.match(target)) || Response.error();
  })());
});
