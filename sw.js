const CACHE_NAME = 'elahi-order-cache-v38aa';
const ASSETS = [
    './',
    './index.html',
    './script.js',
    './manifest.json',
    './icon-192.png',
    './icon-512.png'
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(ASSETS))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(keys => {
            return Promise.all(
                keys.map(key => {
                    if (key !== CACHE_NAME) {
                        return caches.delete(key);
                    }
                })
            );
        }).then(() => self.clients.claim())
    );
});

self.addEventListener('message', event => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;

    const url = new URL(event.request.url);

    // Always bypass cache for live APIs, raw GitHub, or cache-busted (?t=) requests
    if (
        url.hostname.includes('supabase.co') ||
        url.hostname.includes('raw.githubusercontent.com') ||
        url.searchParams.has('t')
    ) {
        event.respondWith(
            fetch(event.request, { cache: 'no-store' }).catch(() => caches.match(event.request))
        );
        return;
    }

    const isSameOriginAppShell =
        url.origin === self.location.origin && (
            event.request.mode === 'navigate' ||
            url.pathname === '/' ||
            url.pathname.endsWith('/index.html') ||
            url.pathname.endsWith('/script.js') ||
            url.pathname.endsWith('/manifest.json')
        );

    // Core app shell files (HTML, script.js, manifest.json): Network-First (with 2.5s timeout fallback to cache) so users always get latest fixes immediately when online
    if (isSameOriginAppShell || (event.request.headers.get('accept') && event.request.headers.get('accept').includes('text/html'))) {
        event.respondWith(
            Promise.race([
                fetch(event.request, { cache: 'no-store' }).then(response => {
                    if (response && response.status === 200) {
                        const copy = response.clone();
                        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
                    }
                    return response;
                }),
                new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500))
            ]).catch(() => caches.match(event.request).then(c => c || caches.match('./index.html')))
        );
        return;
    }

    // Other static assets (icons, fonts) - Stale While Revalidate
    event.respondWith(
        caches.match(event.request).then(cachedResponse => {
            if (cachedResponse) {
                fetch(event.request)
                    .then(response => {
                        if (response && response.status === 200) {
                            const copy = response.clone();
                            caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
                        }
                    })
                    .catch(() => {});
                return cachedResponse;
            }
            return fetch(event.request).then(response => {
                if (!response || response.status !== 200) return response;
                const isBasic = response.type === 'basic';
                const isGoogleFonts = url.hostname.includes('fonts.gstatic.com') || url.hostname.includes('fonts.googleapis.com');
                if (isBasic || isGoogleFonts) {
                    const copy = response.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
                }
                return response;
            }).catch(() => null);
        })
    );
});
