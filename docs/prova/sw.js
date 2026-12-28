// Guarda a página para abrir sem internet. As músicas ficam no IndexedDB, não aqui.
const CACHE = 'prova-1';
const ARQUIVOS = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => Promise.all(ARQUIVOS.map(async url => {
    const r = await fetch(url, { cache: 'reload' });
    if (!r.ok) throw new Error(url + ' ' + r.status);
    // cópia "limpa": o navegador recusa abrir uma página guardada que veio de redirecionamento
    await c.put(url, new Response(await r.blob(), { headers: r.headers }));
  }))).then(() => self.skipWaiting())
));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.url.includes('ping.txt')) return; // sempre pela rede: serve para saber se há internet
  const chave = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(fetch(e.request).catch(async () => (await caches.match(chave)) || Response.error()));
});
