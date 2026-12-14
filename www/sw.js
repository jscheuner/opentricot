/* Service worker : OpenTricot doit fonctionner hors ligne, y compris la
   première fois qu'on ouvre un modèle dans le train. */

const CACHE = 'opentricot-v8';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './icons/icone.svg',
  './icons/marque.svg',
  './fonts/figtree-latin-wght-normal.woff2',
  './fonts/figtree-latin-ext-wght-normal.woff2',
  './js/app/main.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    // `reload` : jamais une copie périmée du cache HTTP dans la nouvelle version.
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;

  // Réseau d'abord : en ligne, toujours la version publiée (page, styles et
  // scripts de la même version) ; hors ligne, la dernière copie enregistrée.
  event.respondWith(
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request).then((cached) => cached ?? (request.mode === 'navigate' ? caches.match('./index.html') : Response.error())),
      ),
  );
});
