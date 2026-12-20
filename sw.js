/* Chantis Podcast – Service Worker
   App-Gerüst wird lokal gespeichert (App startet auch ohne Netz),
   Podcast-Daten und Audio kommen immer frisch aus dem Netz. */
const CACHE = 'chantis-podcast-v2';
const BILDER_CACHE = 'chantis-podcast-bilder-v1';
const GERUEST = [
  './',
  './index.html',
  './app.js',
  './style.css',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (ereignis) => {
  ereignis.waitUntil(
    caches.open(CACHE).then(c => c.addAll(GERUEST)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (ereignis) => {
  ereignis.waitUntil(
    caches.keys().then(namen => Promise.all(
      namen.filter(n => n !== CACHE && n !== BILDER_CACHE).map(n => caches.delete(n))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (ereignis) => {
  const url = new URL(ereignis.request.url);

  /* Audio niemals abfangen – Streaming direkt vom Anbieter */
  if (ereignis.request.destination === 'audio' || /\.(mp3|m4a|aac|ogg|opus)(\?|$)/i.test(url.pathname)) return;

  /* Eigene Dateien: erst Cache, dann Netz (und Cache auffrischen) */
  if (url.origin === self.location.origin) {
    ereignis.respondWith(
      caches.match(ereignis.request).then(treffer => {
        const netz = fetch(ereignis.request).then(antwort => {
          if (antwort && antwort.ok) {
            const kopie = antwort.clone();
            caches.open(CACHE).then(c => c.put(ereignis.request, kopie));
          }
          return antwort;
        }).catch(() => treffer);
        return treffer || netz;
      })
    );
    return;
  }

  /* Cover-Bilder fremder Herkunft: Cache zuerst, sonst Netz */
  if (ereignis.request.destination === 'image') {
    ereignis.respondWith(
      caches.open(BILDER_CACHE).then(cache =>
        cache.match(ereignis.request).then(treffer => {
          if (treffer) return treffer;
          return fetch(ereignis.request).then(antwort => {
            if (antwort && (antwort.ok || antwort.type === 'opaque')) cache.put(ereignis.request, antwort.clone());
            return antwort;
          });
        })
      )
    );
    return;
  }

  /* Alles andere (Feeds, Apple-API): nur Netz, kein Cache –
     Podcast-Daten müssen aktuell sein. */
});
