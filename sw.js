/* ==========================================================================
   ElectroMart — Phase 96 PWA Service Worker
   --------------------------------------------------------------------------
   Strategy:
     • Versioned caches with automatic cleanup on activate.
     • Precache the offline fallback shell + app manifest/icons on install.
     • Stale-while-revalidate for same-origin static assets (JS/CSS/fonts/img).
     • Network-first for `/api/` requests with a graceful offline JSON reply.
     • Network-first navigation with cached page fallback -> `/offline.html`.
   ========================================================================== */
"use strict";

const PWA_VERSION = "phase96-v1";
const STATIC_CACHE = `electromart-static-${PWA_VERSION}`;
const RUNTIME_CACHE = `electromart-runtime-${PWA_VERSION}`;
const API_CACHE = `electromart-api-${PWA_VERSION}`;
const OFFLINE_URL = "/offline.html";
const PRECACHE_URLS = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/logo.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-512.png"
];
const VALID_CACHES = new Set([STATIC_CACHE, RUNTIME_CACHE, API_CACHE]);
const STATIC_EXTENSIONS = /\.(?:css|js|mjs|woff2?|ttf|otf|eot|svg|png|jpe?g|webp|gif|avif|ico|webmanifest)$/i;
const CACHEABLE_API_PATHS = ["/api/products", "/api/config.js", "/api/categories"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) =>
        Promise.all(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: "reload" })).catch(() => null)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !VALID_CACHES.has(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function offlineJsonResponse() {
  return new Response(
    JSON.stringify({
      success: false,
      offline: true,
      error: "OFFLINE",
      message: "You are offline. Please reconnect to load the latest ElectroMart data."
    }),
    {
      status: 503,
      statusText: "Offline",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      }
    }
  );
}

function offlineNavigation() {
  return caches
    .match(OFFLINE_URL)
    .then(
      (cached) =>
        cached ||
        new Response(
          "<!doctype html><html lang=\"en\" dir=\"ltr\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Offline — ElectroMart</title></head><body><main><h1>You are offline</h1><p>Please reconnect to continue shopping on ElectroMart.</p><p><a href=\"/index.html\">Back to ElectroMart</a></p></main></body></html>",
          {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" }
          }
        )
    );
}

function isSameOrigin(url) {
  try {
    return new URL(url).origin === self.location.origin;
  } catch (error) {
    return false;
  }
}

function isCacheableApi(pathname) {
  return CACHEABLE_API_PATHS.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`) || pathname.startsWith(`${prefix}?`)
  );
}

async function networkFirstApi(request, url) {
  const cacheable = isCacheableApi(url.pathname);
  try {
    const response = await fetch(request);
    if (cacheable && response && response.ok) {
      const cache = await caches.open(API_CACHE);
      try {
        await cache.put(request, response.clone());
      } catch (error) {
        /* Storage quota or opaque response: ignore cache write. */
      }
    }
    return response;
  } catch (error) {
    if (cacheable) {
      const cache = await caches.open(API_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
    }
    return offlineJsonResponse();
  }
}

async function networkFirstNavigation(event, request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(RUNTIME_CACHE);
      try {
        await cache.put(request, response.clone());
      } catch (error) {
        /* Ignore cache write failures. */
      }
    }
    return response;
  } catch (error) {
    const cached =
      (await caches.match(request)) ||
      (await caches.match(request, { ignoreSearch: true })) ||
      (await caches.open(RUNTIME_CACHE).then((cache) => cache.match(request)));
    if (cached) return cached;
    return offlineNavigation();
  }
}

function staleWhileRevalidate(event, request) {
  return caches.open(RUNTIME_CACHE).then(async (cache) => {
    const cached = await cache.match(request);
    const networkPromise = fetch(request)
      .then(async (response) => {
        if (response && response.ok && isSameOrigin(request.url)) {
          try {
            await cache.put(request, response.clone());
          } catch (error) {
            /* Ignore cache write failures. */
          }
        }
        return response;
      })
      .catch(() => null);
    if (cached) {
      event.waitUntil(networkPromise);
      return cached;
    }
    const fresh = await networkPromise;
    if (fresh) return fresh;
    return new Response("", {
      status: 503,
      statusText: "Offline",
      headers: { "Cache-Control": "no-store" }
    });
  });
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (!request || request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(networkFirstApi(request, url));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(event, request));
    return;
  }
  if (request.destination === "document") {
    event.respondWith(networkFirstNavigation(event, request));
    return;
  }
  if (
    STATIC_EXTENSIONS.test(url.pathname) ||
    ["style", "script", "image", "font", "manifest"].includes(request.destination)
  ) {
    event.respondWith(staleWhileRevalidate(event, request));
  }
});
