// 付箋メモの Service Worker。ネットが先・4 秒返らない/圏外なら控え（古い画面を出し続けない）。
const cacheName = 'memo-pwa-ae4463ce78';
const shell = ['./index.html', './manifest.json', './icon-180.png', './icon-192.png', './icon-512.png'];
const font = './fonts/CorporateLogoB.woff2';
const scope = self.registration.scope;
const page = new URL('./index.html', scope).href;
const assets = new Map([...shell, font].map((file) => [new URL(file, scope).href, { saved: 0, writing: Promise.resolve() }]));
const waitMs = 4000;
const putWaitMs = 1000;
const fontWaitMs = 8000;
let requestOrder = 0;

async function fetchWithTimeout(target, cache) {
  const controller = new AbortController();
  let settled = false;
  // 控えの無い端末では切らない（遅い回線でも、届けば開ける）
  const timer = setTimeout(async () => {
    const kept = await cache?.match(target).catch(() => undefined);
    if (kept && !settled) controller.abort();
  }, waitMs);
  try {
    const net = await fetch(target, { cache: 'no-cache', signal: controller.signal });
    // 見出しだけ届いて本文が止まる回線でも控えへ移れるよう、本文が届き切るまで期限を外さない
    if (net.ok) await net.clone().arrayBuffer();
    return net;
  } finally {
    settled = true;
    clearTimeout(timer);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(shell.map((file) => new Request(new URL(file, scope), { cache: 'reload' })));
    await self.skipWaiting();
    // 書体は大きい。控えられなくても、返事が無いままでも、画面の控えと新しい版への切り替えは止めない（書体は次に画面を開いた時にも控える）
    const fontSaved = cache.add(new Request(new URL(font, scope), { cache: 'no-cache' })).catch(() => {});
    let timer;
    await Promise.race([fontSaved, new Promise((done) => { timer = setTimeout(done, fontWaitMs); })]);
    clearTimeout(timer);
  })());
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
  const asset = assets.get(target);
  if (!asset) return;     // 同期の通信などは触らない
  const order = ++requestOrder;
  event.respondWith((async () => {
    // 控えの棚が開けない・書けない（端末の空きが無い）ときも、届いた新しい画面はそのまま出す
    const cache = await caches.open(cacheName).catch(() => null);
    try {
      const net = await fetchWithTimeout(target, cache);
      if (net.ok) {
        if (cache) {
          // 同じ控えへの書き込みを一つずつ行い、保存済みの要求順と比べる。
          const copy = net.clone();
          const write = asset.writing.then(async () => {
            if (order <= asset.saved) return;
            await cache.put(target, copy);
            asset.saved = order;
          });
          asset.writing = write.catch(() => {});
          // 書き込みが終わらない端末でも、届いた画面は 1 秒で返す（書き込みは裏で続ける）
          event.waitUntil?.(asset.writing);
          let timer;
          await Promise.race([asset.writing, new Promise((done) => { timer = setTimeout(done, putWaitMs); })]);
          clearTimeout(timer);
        }
        return net;
      }
    } catch { /* 控えへ */ }
    return (await cache?.match(target).catch(() => undefined)) || Response.error();
  })());
});
