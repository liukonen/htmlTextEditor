const CACHE_NAME = 'html-text-editor-v3';
const APP_FILES = [
  './',
  './index.html',
  './manifest.json',
  './css/editor.css',
  './js/editor-app.min.js',
  './js/vkbeautify.min.js',
  './js/app.min.js',
  './js/legacy.min.js',
  './favicon.ico',
  './img/android-chrome-192x192.png',
  './img/android-chrome-512x512.png',
  './img/apple-touch-icon.png',
  './img/favicon-16x16.png',
  './img/favicon-32x32.png',
  './img/text128.png',
  './img/text144.png',
  './img/text152.png',
  './img/text192.png',
  './img/text384.png',
  './img/text512.png',
  './img/text72.png',
  './img/text96.png',
  './img/clear.svg', './img/chevron.svg', './img/copy.svg',
  './img/cache.svg', './img/doc-origin-cache.svg', './img/document.svg',
  './img/info.svg', './img/inspector.svg', './img/moon.svg', './img/plus.svg',
  './img/speak.svg', './img/sun.svg', './img/upload.svg', './img/vscode-extension.svg',
  './img/word-wrap.svg', './img/wrap.svg', './img/zoom.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(APP_FILES.map(async (path) => {
      try {
        const response = await fetch(path);
        if (response.ok) await cache.put(path, response);
      } catch (error) {
        console.warn(`Could not precache ${path}`, error);
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name === 'my-cache' || (name.startsWith('html-text-editor-') && name !== CACHE_NAME))
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone());
      return response;
    } catch (_) {
      const cached = await cache.match(event.request);
      if (cached) return cached;
      if (event.request.mode === 'navigate') {
        const appShell = await cache.match('./index.html');
        if (appShell) return appShell;
      }
      return Response.error();
    }
  })());
});
