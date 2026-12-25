/* ==========================================================================
   ElectroMart — Phase 112 bundle / asset split loader
   --------------------------------------------------------------------------
   Critical storefront bundles stay tiny; optional chunks are fetched on idle
   or first interaction through a deterministic manifest with versioned URLs.
   No third-party CDN, no eval and no cache-busting randomness.
   ========================================================================== */
(function (global) {
  "use strict";

  var VERSION = "20261226a";
  var CHUNKS = {
    "vitals-report": {
      src: "chunks/vitals-report.js",
      version: VERSION,
      css: []
    },
    "route-prefetch": {
      src: "chunks/route-prefetch.js",
      version: VERSION,
      css: []
    }
  };
  var pending = {};
  var loaded = {};
  var failed = {};

  function withVersion(path, version) {
    var clean = String(path || "");
    if (!clean) return clean;
    return clean + (clean.indexOf("?") === -1 ? "?" : "&") + "v=" + encodeURIComponent(version || VERSION);
  }

  function defineChunk(name, entry) {
    if (!name || !entry || !entry.src) return;
    CHUNKS[name] = {
      src: String(entry.src),
      version: String(entry.version || VERSION),
      css: Array.isArray(entry.css) ? entry.css.map(String) : []
    };
  }

  function loadStyle(name, entry) {
    if (!entry || !entry.css || !entry.css.length || !global.document) return Promise.resolve();
    return Promise.all(entry.css.map(function (href) {
      return new Promise(function (resolve) {
        var selector = 'link[data-em-chunk-css="' + name + '"]';
        if (global.document.querySelector && global.document.querySelector(selector)) return resolve();
        var link = global.document.createElement("link");
        link.rel = "stylesheet";
        link.href = withVersion(href, entry.version);
        link.setAttribute("data-em-chunk-css", name);
        link.onload = function () { resolve(); };
        link.onerror = function () { resolve(); };
        (global.document.head || global.document.documentElement).appendChild(link);
      });
    })).then(function () {});
  }

  function loadChunk(name) {
    var key = String(name || "");
    if (!key || !CHUNKS[key]) return Promise.reject(new Error("Unknown ElectroMart chunk: " + key));
    if (loaded[key]) return Promise.resolve(loaded[key]);
    if (pending[key]) return pending[key];
    if (failed[key]) {
      failed[key] = false;
    }
    var entry = CHUNKS[key];
    pending[key] = new Promise(function (resolve, reject) {
      if (!global.document || typeof global.document.createElement !== "function") {
        reject(new Error("Chunk loading unavailable"));
        return;
      }
      var script = global.document.createElement("script");
      script.src = withVersion(entry.src, entry.version);
      script.async = true;
      script.defer = true;
      script.setAttribute("data-em-chunk", key);
      script.onload = function () {
        delete pending[key];
        loaded[key] = true;
        loadStyle(key, entry).then(function () { resolve(true); });
      };
      script.onerror = function () {
        delete pending[key];
        failed[key] = true;
        reject(new Error("Failed to load ElectroMart chunk: " + key));
      };
      (global.document.head || global.document.body || global.document.documentElement).appendChild(script);
    });
    return pending[key];
  }

  function whenIdle(callback) {
    if (typeof global.requestIdleCallback === "function") {
      global.requestIdleCallback(callback, { timeout: 2500 });
      return;
    }
    if (typeof global.setTimeout === "function") {
      global.setTimeout(callback, 1200);
    }
  }

  function bootOptionalChunks() {
    whenIdle(function () {
      loadChunk("route-prefetch").catch(function () {});
    });
  }

  if (global.document && typeof global.document.addEventListener === "function") {
    if (global.document.readyState === "complete") {
      bootOptionalChunks();
    } else {
      global.document.addEventListener("DOMContentLoaded", bootOptionalChunks, { once: true });
    }
  }

  global.EMBundleSplit = {
    VERSION: VERSION,
    CHUNKS: CHUNKS,
    withVersion: withVersion,
    defineChunk: defineChunk,
    loadChunk: loadChunk,
    whenIdle: whenIdle,
    isLoaded: function (name) { return loaded[name] === true; }
  };
})(typeof window !== "undefined" ? window : this);
