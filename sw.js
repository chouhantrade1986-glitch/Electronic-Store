/* ==========================================================================
   ElectroMart — Phase 112 Safe Offline PWA Service Worker
   --------------------------------------------------------------------------
   Strategy:
     • Versioned caches with automatic cleanup on activate, so the Phase 96
       cache (which could hold stale account/admin navigations) is purged once
       the new worker takes control.
     • Precache only the offline fallback shell + app manifest/icons.
     • Stale-while-revalidate for same-origin static assets (JS/CSS/fonts/img).
     • Network-first for public `/api/` requests with graceful offline JSON;
       only the explicit public catalog whitelist is cached.
     • Network-first navigation for public storefront pages with cached page
       fallback -> `/offline.html`.
     • Auth / admin freshness guard: admin + auth + account + checkout
       navigation, sensitive APIs, Authorization-bearing requests and
       `Cache-Control: no-store` responses are ALWAYS network-only and never
       read from or written to any cache.
   ========================================================================== */
"use strict";

const PWA_VERSION = "phase112-v2";
const UPDATE_MESSAGE_TYPE = "UPDATE_AVAILABLE";
const VERSION_MESSAGE_TYPE = "SW_VERSION";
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
const SENSITIVE_API_PREFIXES = [
  "/api/auth",
  "/api/admin",
  "/api/orders",
  "/api/payments",
  "/api/invoices",
  "/api/support",
  "/api/alerts",
  "/api/after-sales",
  "/api/exchange",
  "/api/corporate",
  "/api/loyalty",
  "/api/coins",
  "/api/gift-cards",
  "/api/b2b",
  "/api/settings",
  "/api/perf",
  "/api/coupons",
  "/api/flash-deals",
  "/api/emi"
];
const SENSITIVE_NAVIGATION_PATTERN = /^\/(admin[\w-]*\.html|auth\.html|login\.html|register\.html|forgot-password\.html|checkout\.html|account\.html|orders\.html|tracking\.html|returns\.html|seller-onboarding\.html)$/i;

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

function notifyClientsUpdateAvailable() {
  try {
    if (!self.clients || typeof self.clients.matchAll !== "function") {
      return Promise.resolve();
    }
    return self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        (clients || []).forEach((client) => {
          if (client && typeof client.postMessage === "function") {
            client.postMessage({ type: UPDATE_MESSAGE_TYPE, version: PWA_VERSION });
          }
        });
      })
      .catch(() => null);
  } catch (error) {
    return Promise.resolve();
  }
}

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
      .then(() => notifyClientsUpdateAvailable())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (event.data && event.data.type === "CHECK_VERSION") {
    try {
      if (event.source && typeof event.source.postMessage === "function") {
        event.source.postMessage({ type: VERSION_MESSAGE_TYPE, version: PWA_VERSION });
      }
    } catch (error) {
      /* ignore */
    }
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

function hasAuthorizationHeader(request) {
  try {
    return !!(request && request.headers && typeof request.headers.get === "function" && request.headers.get("authorization"));
  } catch (error) {
    return false;
  }
}

function isSensitiveApiPath(pathname) {
  const path = String(pathname || "").toLowerCase();
  return SENSITIVE_API_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`));
}

function isSensitiveNavigation(pathname) {
  return SENSITIVE_NAVIGATION_PATTERN.test(String(pathname || ""));
}

function isCacheableApi(pathname) {
  return CACHEABLE_API_PATHS.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`) || pathname.startsWith(`${prefix}?`)
  );
}

function isResponseCacheable(response) {
  if (!response || !response.ok || response.status !== 200 || response.type === "opaque") return false;
  try {
    const cacheControl = String((response.headers && response.headers.get("cache-control")) || "");
    if (/no-store/i.test(cacheControl)) return false;
  } catch (error) {
    return false;
  }
  return true;
}

function mustStayNetworkOnly(request, url) {
  if (hasAuthorizationHeader(request)) return true;
  try {
    if (request.cache === "no-store" || request.cache === "reload") return true;
  } catch (error) {
    /* ignore */
  }
  if (url && isSensitiveApiPath(url.pathname)) return true;
  return false;
}

async function networkOnly(request, isNavigation) {
  try {
    return await fetch(request);
  } catch (error) {
    return isNavigation ? offlineNavigation() : offlineJsonResponse();
  }
}

async function networkFirstApi(request, url) {
  if (mustStayNetworkOnly(request, url)) {
    return networkOnly(request, false);
  }
  const cacheable = isCacheableApi(url.pathname);
  try {
    const response = await fetch(request);
    if (cacheable && isResponseCacheable(response)) {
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

async function networkFirstNavigation(event, request, url) {
  if (hasAuthorizationHeader(request) || (url && isSensitiveNavigation(url.pathname))) {
    return networkOnly(request, true);
  }
  try {
    const response = await fetch(request);
    if (isResponseCacheable(response)) {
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
        if (isResponseCacheable(response) && isSameOrigin(request.url)) {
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

  if (request.mode === "navigate" || request.destination === "document") {
    event.respondWith(networkFirstNavigation(event, request, url));
    return;
  }
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(networkFirstApi(request, url));
    return;
  }
  if (hasAuthorizationHeader(request)) {
    event.respondWith(networkOnly(request, false));
    return;
  }
  if (mustStayNetworkOnly(request, url)) {
    event.respondWith(networkOnly(request, false));
    return;
  }
  if (
    STATIC_EXTENSIONS.test(url.pathname) ||
    ["style", "script", "image", "font", "manifest"].includes(request.destination)
  ) {
    event.respondWith(staleWhileRevalidate(event, request));
  }
});
