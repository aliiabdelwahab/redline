const CACHE_NAME = 'redline-v38';

const LOCAL_ASSETS = [
  './',
  './index.html',
  './style.css',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/logo.png',
  './assets/textures/r8/airbag_hub.png',
  './assets/textures/r8/btn_left.png',
  './assets/textures/r8/btn_right.png',
  './assets/textures/r8/btn_start.png',
  './assets/textures/r8/btn_drive.png',
  './assets/textures/r8/btn_perf.png',
  './assets/textures/r8/btn_exhaust.png',
  './assets/textures/r8/r8_badge.png',
  './assets/textures/r8/perf_leather.png',
  './assets/textures/r8/climate_left.png',
  './assets/textures/r8/climate_center.png',
  './assets/textures/r8/climate_right.png',
  './src/config.js',
  './src/perf.js',
  './src/main.js',
  './src/multiplayer.js',
  './src/remoteCars.js',
  './src/physics.js',
  './src/highway.js',
  './src/highwayScenery.js',
  './src/scene.js',
  './src/carModels.js',
  './src/cockpitEnhancements.js',
  './src/licensePlate.js',
  './src/envMaps.js',
  './src/traffic.js',
  './src/input.js',
  './src/audio.js',
  './src/hud.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache.addAll(
          LOCAL_ASSETS.map((url) => new Request(url, { cache: 'reload' }))
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const isSameOrigin = url.origin === self.location.origin;

  if (isSameOrigin) {
    // Cache-first for static PNG icons, 3D GLB car models, and vendored Three.js / Draco offline runtime
    if (
      url.pathname.endsWith('.png') ||
      url.pathname.endsWith('.glb') ||
      url.pathname.endsWith('.wasm') ||
      url.pathname.includes('/vendor/')
    ) {
      event.respondWith(
        caches.match(request, { ignoreSearch: true }).then((cached) => {
          if (cached) return cached;
          return fetch(request).then((response) => {
            if (response && response.ok && response.type === 'basic') {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          });
        })
      );
      return;
    }

    // Network-first with cache fallback for HTML/CSS/JS/manifest so GitHub Pages updates apply immediately
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request, { ignoreSearch: true }))
    );
    return;
  }

  // Cache-first with network fallback for versioned CDN ESM modules (jsDelivr Three.js & Draco decoders)
  if (url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'www.gstatic.com') {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
  }
});
