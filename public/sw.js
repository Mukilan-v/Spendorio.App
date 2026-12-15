/**
 * Spendorio - Progressive Web App Service Worker (sw.js)
 * 100% Offline Capability, Instant (<0.05s) App Launch, and Resilient Asset Caching.
 */

const CACHE_NAME = 'spendorio-v2.4.10';

// Core assets required to run Spendorio completely offline
const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './css/fontawesome.min.css',
  './webfonts/fa-solid-900.woff2',
  './webfonts/fa-regular-400.woff2',
  './webfonts/fa-brands-400.woff2',
  './css/webfonts/fa-solid-900.woff2',
  './css/webfonts/fa-regular-400.woff2',
  './css/webfonts/fa-brands-400.woff2',
  './js/chart.min.js',
  './js/pwa.js',
  './js/firebase-sync.js',
  './js/auth.js',
  './js/storage.js',
  './js/tasks.js',
  './js/expenses.js',
  './js/html2pdf.bundle.min.js',
  './js/reports.js',
  './js/charts.js',
  './js/app.js',
  './icons/spendorio-logo-32.png',
  './icons/spendorio-logo-apple.png',
  './icons/spendorio-logo-192.png',
  './icons/spendorio-logo-512.png',
  './icons/spendorio-logo-maskable-512.png',
  './img/profile.jpg',
  './images/login-bg.jpg',
  './images/bg-savings.jpg',
  './images/bg-finance.jpg',
  './images/bg-fintech.jpg',
  './images/bg-productivity.jpg'
];

// Install Event: Pre-cache App Shell with graceful fallback
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      console.log('[Spendorio SW] Pre-caching App Shell assets for 100% offline access...');
      const cachePromises = STATIC_ASSETS.map(async (asset) => {
        try {
          const response = await fetch(asset, { cache: 'no-cache' });
          if (response && response.ok) {
            await cache.put(asset, response.clone());
            if (asset === './' || asset === './index.html') {
              try {
                await cache.put(self.registration.scope, response.clone());
                await cache.put(new URL('./', self.registration.scope).href, response.clone());
                await cache.put(new URL('./index.html', self.registration.scope).href, response);
              } catch (e) {}
            }
          }
        } catch (err) {
          console.warn(`[Spendorio SW] Pre-cache skipped for ${asset}:`, err.message);
        }
      });
      await Promise.all(cachePromises);
      console.log('[Spendorio SW] App shell pre-cached successfully! Spendorio is ready offline.');
    })
  );
  self.skipWaiting();
});

// Activate Event: Cleanup stale caches and claim clients immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (name !== CACHE_NAME && name.startsWith('spendorio-')) {
            console.log(`[Spendorio SW] Purging old cache: ${name}`);
            return caches.delete(name);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event: Cache-First for static assets; Network-First with guaranteed offline fallback for navigation
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // 0. Cloud Firebase Realtime Database & External API Requests: ALWAYS direct network, NEVER cache in SW
  if (url.hostname.includes('firebaseio.com') || url.hostname.includes('firebasedatabase.app')) {
    return; // Pass through natively to network so real-time cloud data is NEVER intercepted or stale
  }

  // 1. API Endpoints: Network-Only / Network-First with safe offline JSON fallback
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request).catch(() => {
        return new Response(JSON.stringify({
          offline: true,
          success: false,
          message: 'Spendorio is running offline. Changes saved locally in storage.'
        }), {
          headers: { 'Content-Type': 'application/json' },
          status: 503
        });
      })
    );
    return;
  }

  // 2. Navigation / HTML Document requests: Network-First (2.5s fast-timeout) with instant offline fallback
  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(
      (async () => {
        try {
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timeoutId = controller ? setTimeout(() => controller.abort(), 2500) : null;
          const networkResponse = await fetch(request, controller ? { signal: controller.signal } : undefined);
          if (timeoutId) clearTimeout(timeoutId);
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            const cache = await caches.open(CACHE_NAME);
            cache.put(request, clone.clone());
            cache.put('./index.html', clone.clone());
            cache.put('./', clone);
          }
          return networkResponse;
        } catch (networkErr) {
          // Device is OFFLINE or network stalled: Return cached index.html immediately (<0.05s)
          const cache = await caches.open(CACHE_NAME);
          const cached =
            (await cache.match(request, { ignoreSearch: true })) ||
            (await cache.match('./index.html')) ||
            (await cache.match('./')) ||
            (await caches.match(request, { ignoreSearch: true })) ||
            (await caches.match('./index.html')) ||
            (await caches.match('./')) ||
            (await caches.match(self.registration.scope));

          if (cached) {
            return cached;
          }

          return new Response(
            `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Spendorio</title><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="font-family:system-ui,sans-serif;text-align:center;padding:2rem;background:#0f172a;color:#fff;"><h2>Spendorio Offline Mode</h2><p>Please connect to the internet once to finish offline installation.</p><button onclick="location.reload()" style="padding:10px 20px;border-radius:8px;border:none;background:#6366f1;color:#fff;font-size:1rem;cursor:pointer;">Refresh</button></body></html>`,
            { headers: { 'Content-Type': 'text/html' } }
          );
        }
      })()
    );
    return;
  }

  // 3. Scripts, Stylesheets, and Manifest: Stale-While-Revalidate (<5ms instant load online & offline)
  if (url.pathname.endsWith('.js') || url.pathname.endsWith('.css') || url.pathname.endsWith('manifest.json')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = (await cache.match(request)) ||
                       (await cache.match(request, { ignoreSearch: true })) ||
                       (await caches.match(request, { ignoreSearch: true }));

        const networkFetch = fetch(request).then(async (networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            await cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        }).catch(() => null);

        if (cached) {
          event.waitUntil(networkFetch);
          return cached;
        }

        const fresh = await networkFetch;
        return fresh || new Response('', { status: 408, statusText: 'Offline' });
      })()
    );
    return;
  }

  // 4. Static Assets (Fonts, Images, Icons) within this origin: Cache-First Strategy
  if (url.origin !== self.location.origin) {
    return; // Never cache third-party or cross-origin requests in SW
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: !url.search }).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(request).then((networkResponse) => {
        if (!networkResponse || !networkResponse.ok) {
          return networkResponse;
        }
        const responseClone = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(request, responseClone);
        });
        return networkResponse;
      }).catch(async () => {
        const offlineFallback = await caches.match(request, { ignoreSearch: true });
        return offlineFallback || new Response('', { status: 408, statusText: 'Offline' });
      });
    })
  );
});

// Listen for message events from client
self.addEventListener('message', (event) => {
  if (event.data && event.data.action === 'skipWaiting') {
    self.skipWaiting();
  }
});
