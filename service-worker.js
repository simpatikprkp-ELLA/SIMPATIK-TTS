// SIMPATIK Service Worker
// Versi cache — naikkan angka ini setiap kali ada update agar cache lama dihapus
const CACHE_NAME = 'simpatik-v1';

// File-file yang di-cache saat install (app shell)
const APP_SHELL = [
  './index.html',
  './manifest.json'
];

// CDN resources yang di-cache saat pertama kali dimuat
const CDN_CACHE_NAME = 'simpatik-cdn-v1';
const CDN_URLS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css'
];

// ===================== INSTALL =====================
self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      // Cache app shell
      caches.open(CACHE_NAME).then((cache) => {
        console.log('[SW] Caching app shell');
        return cache.addAll(APP_SHELL);
      }),
      // Cache CDN resources (best-effort, tidak gagalkan install jika CDN error)
      caches.open(CDN_CACHE_NAME).then((cache) => {
        return Promise.allSettled(
          CDN_URLS.map(url => cache.add(url).catch(e => console.warn('[SW] CDN cache miss:', url)))
        );
      })
    ]).then(() => self.skipWaiting())
  );
});

// ===================== ACTIVATE =====================
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter(name => name !== CACHE_NAME && name !== CDN_CACHE_NAME)
          .map(name => {
            console.log('[SW] Menghapus cache lama:', name);
            return caches.delete(name);
          })
      );
    }).then(() => self.clients.claim())
  );
});

// ===================== FETCH =====================
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Jangan intercept: Google Apps Script, Google Sheets, request POST
  if (
    event.request.method !== 'GET' ||
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('docs.google.com') ||
    url.hostname.includes('sheets.googleapis.com')
  ) {
    return; // biarkan browser handle langsung
  }

  // Strategi: Cache First untuk app shell & CDN
  // Network First untuk tile peta (OpenStreetMap, Google Maps, CARTO, Esri)
  const isMapTile =
    url.hostname.includes('tile.openstreetmap.org') ||
    url.hostname.includes('google.com/vt') ||
    url.hostname.includes('basemaps.cartocdn.com') ||
    url.hostname.includes('arcgisonline.com') ||
    url.hostname.includes('opentopomap.org');

  if (isMapTile) {
    // Network First dengan fallback cache untuk tile peta
    event.respondWith(
      fetch(event.request)
        .then(response => {
          if (response && response.status === 200) {
            const cloned = response.clone();
            caches.open('simpatik-tiles-v1').then(cache => {
              cache.put(event.request, cloned);
            });
          }
          return response;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // Cache First untuk semua resource lain (app shell, CDN, font, dll)
  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;

      return fetch(event.request).then(response => {
        // Hanya cache response yang valid
        if (!response || response.status !== 200 || response.type === 'opaque') {
          return response;
        }
        const cloned = response.clone();
        caches.open(CACHE_NAME).then(cache => {
          cache.put(event.request, cloned);
        });
        return response;
      }).catch(() => {
        // Fallback ke index.html jika offline dan resource tidak ditemukan
        if (event.request.destination === 'document') {
          return caches.match('./index.html');
        }
      });
    })
  );
});

// ===================== BACKGROUND SYNC (opsional) =====================
// Akan mencoba kirim ulang data survey yang gagal saat kembali online
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-survey') {
    console.log('[SW] Background sync: survey');
    // Logika sync ditangani di halaman utama via visibilitychange
  }
});

console.log('[SW] SIMPATIK Service Worker loaded - v1');
