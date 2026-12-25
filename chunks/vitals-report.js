/* ==========================================================================
   ElectroMart — Phase 112 split chunk: Web Vitals reporter
   --------------------------------------------------------------------------
   Loaded lazily by `bundle-split.js` only when a flush is due, keeping the
   critical bootstrap minimal. Sends anonymous metric samples to the
   same-origin `/api/perf/vitals` endpoint and retries once after reconnect
   when the browser is offline.
   ========================================================================== */
(function (global) {
  "use strict";

  var STORAGE_KEY = "electromart_vitals_retry_v1";
  var MAX_RETRY = 5;

  function readQueue() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(0, MAX_RETRY) : [];
    } catch (error) {
      return [];
    }
  }

  function writeQueue(queue) {
    try {
      if (global.localStorage) global.localStorage.setItem(STORAGE_KEY, JSON.stringify(queue.slice(0, MAX_RETRY)));
    } catch (error) {
      // Private mode or blocked storage must be ignored.
    }
  }

  function enqueue(snapshot) {
    var queue = readQueue();
    queue.push(snapshot);
    writeQueue(queue);
  }

  function sanitize(snapshot) {
    if (!snapshot || typeof snapshot !== "object") return null;
    var metrics = Array.isArray(snapshot.metrics) ? snapshot.metrics.slice(0, 10).map(function (metric) {
      return {
        name: String(metric && metric.name || "").toLowerCase(),
        value: Number(metric && metric.value)
      };
    }).filter(function (metric) {
      return /^(lcp|cls|inp|ttfb|fcp)$/.test(metric.name) && isFinite(metric.value) && metric.value >= 0;
    }) : [];
    if (!metrics.length) return null;
    return {
      version: "phase112-v1",
      route: String(snapshot.route || "/").split("?")[0].split("#")[0].slice(0, 120),
      lang: String(snapshot.lang || "en").slice(0, 8),
      metrics: metrics
    };
  }

  function transmit(payload, endpoint) {
    var body = JSON.stringify(payload);
    try {
      if (typeof global.fetch === "function") {
        return global.fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: body,
          keepalive: true,
          credentials: "omit"
        }).then(function (response) {
          return !!(response && response.ok);
        }).catch(function () { return false; });
      }
    } catch (error) {
      return Promise.resolve(false);
    }
    return Promise.resolve(false);
  }

  function send(snapshot, options) {
    var opts = options && typeof options === "object" ? options : {};
    var endpoint = String(opts.endpoint || "/api/perf/vitals");
    var payload = sanitize(snapshot);
    if (!payload) return Promise.resolve(false);
    return transmit(payload, endpoint).then(function (ok) {
      if (!ok) enqueue(payload);
      return ok;
    });
  }

  function flushQueue(endpoint) {
    var queue = readQueue();
    if (!queue.length) return Promise.resolve(0);
    writeQueue([]);
    var sent = 0;
    return queue.reduce(function (chain, payload) {
      return chain.then(function () {
        return transmit(payload, endpoint || "/api/perf/vitals").then(function (ok) {
          if (ok) sent += 1;
          else enqueue(payload);
        });
      });
    }, Promise.resolve()).then(function () { return sent; });
  }

  if (typeof global.addEventListener === "function") {
    global.addEventListener("online", function () { flushQueue(); });
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    sanitize: sanitize,
    send: send,
    flushQueue: flushQueue,
    readQueue: readQueue
  };

  global.EMVitalsReporter = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : this);
