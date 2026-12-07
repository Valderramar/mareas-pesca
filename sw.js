/* Modo sin conexión: guarda la app en caché. Las mareas se calculan en el teléfono,
 * así que funcionan en la playa sin señal; el clima necesita internet. */
var CACHE = 'mareas-pesca-v3';
var ARCHIVOS = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/vendor/suncalc.js', 'js/time.js', 'js/tide.js', 'js/modelo.js', 'js/astro.js', 'js/weather.js', 'js/obs.js', 'js/bite.js', 'js/canales.js', 'js/app.js'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ARCHIVOS); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // clima: siempre a la red
  // primero la red (para recibir actualizaciones), si no hay señal usa la caché
  e.respondWith(fetch(e.request).then(function (r) {
    var copy = r.clone();
    caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
    return r;
  }).catch(function () { return caches.match(e.request, { ignoreSearch: true }); }));
});
