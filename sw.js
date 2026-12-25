// Guarda el juego entero para jugar sin conexión. Al cambiar cualquier archivo, sube el número de CACHE.
const CACHE = 'trasvase-4', ARCHIVOS = ['./', 'index.html', 'juego.css', 'motor.js', 'juego.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS.map(u => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const viejas = (await caches.keys()).filter(n => n.startsWith('trasvase-') && n !== CACHE);
  await Promise.all(viejas.map(n => caches.delete(n))); await self.clients.claim();
  // Si había una versión anterior abierta, se recarga sola con la nueva. No se espera: la recarga necesita que esto termine.
  if (viejas.length) self.clients.matchAll({ type: 'window' }).then(v => v.forEach(c => c.navigate(c.url).catch(() => { })));
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
