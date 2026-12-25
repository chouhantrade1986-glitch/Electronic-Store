/* ==========================================================================
   ElectroMart — Phase 112 Core Web Vitals RUM collector
   --------------------------------------------------------------------------
   • Captures real-user LCP, CLS, INP, TTFB and FCP with PerformanceObserver.
   • Keeps zero third-party scripts in the critical path and never blocks
     paint; observers are registered lazily after the storefront scripts boot.
   • Splits reporting/classification transport into `chunks/vitals-report.js`
     loaded through `bundle-split.js` on idle, so the critical bundle only
     carries the tiny observer shim.
   • Never sends query strings, tokens, emails or account identifiers — only
     the normalized route path, language code and anonymous metric values.
   ========================================================================== */
(function (global) {
  "use strict";

  var VERSION = "phase112-v1";
  var ENDPOINT = "/api/perf/vitals";
  var THRESHOLDS = {
    lcp: [2500, 4000],
    cls: [0.1, 0.25],
    inp: [200, 500],
    ttfb: [800, 1800],
    fcp: [1800, 3000]
  };
  var METRIC_NAMES = ["lcp", "cls", "inp", "ttfb", "fcp"];
  var events = { lcp: 0, cls: 0, inp: 0, ttfb: 0, fcp: 0 };
  var supported = [];
  var scheduled = false;
  var flushed = false;
  var lastSnapshot = null;

  function clampMetric(name, value) {
    var numeric = Number(value);
    if (!isFinite(numeric) || numeric < 0) return null;
    var max = name === "lcp" || name === "ttfb" || name === "fcp" || name === "inp" ? 600000 : 10;
    return Math.min(numeric, max);
  }

  function roundMetric(name, value) {
    if (name === "cls") return Math.round(value * 10000) / 10000;
    return Math.round(value * 10) / 10;
  }

  function classify(name, value) {
    var bounds = THRESHOLDS[name];
    var numeric = Number(value);
    if (!bounds || !isFinite(numeric)) return "unknown";
    if (numeric <= bounds[0]) return "good";
    if (numeric <= bounds[1]) return "needs-improvement";
    return "poor";
  }

  function currentRoute() {
    try {
      var pathname = String((global.location && global.location.pathname) || "/");
      return pathname.split("?")[0].split("#")[0].slice(0, 120) || "/";
    } catch (error) {
      return "/";
    }
  }

  function currentLanguage() {
    try {
      var raw = global.localStorage && (global.localStorage.getItem("electromart_lang_v1") || global.localStorage.getItem("electromart_lang"));
      var lang = String(raw || "en").trim().toLowerCase();
      return ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"].indexOf(lang) === -1 ? "en" : lang;
    } catch (error) {
      return "en";
    }
  }

  function record(name, value) {
    if (METRIC_NAMES.indexOf(name) === -1) return;
    var normalized = clampMetric(name, value);
    if (normalized === null) return;
    events[name] = roundMetric(name, normalized);
  }

  function observe(type, callback) {
    if (typeof global.PerformanceObserver !== "function") return false;
    try {
      var observer = new global.PerformanceObserver(function (list) {
        callback(list.getEntries ? list.getEntries() : []);
      });
      observer.observe({ type: type, buffered: true });
      return true;
    } catch (error) {
      return false;
    }
  }

  function collectFcp(entries) {
    entries.forEach(function (entry) {
      if (entry && entry.name === "first-contentful-paint") record("fcp", entry.startTime);
    });
  }

  function collectNav(entries) {
    var nav = entries && entries[0];
    if (!nav) return;
    record("ttfb", Number(nav.responseStart || nav.requestStart || 0));
  }

  function collectLcp(entries) {
    entries.forEach(function (entry) {
      if (!entry) return;
      if (entry.hadRecentInput) return;
      var start = Number(entry.startTime || 0);
      if (start > 0) record("lcp", start);
    });
  }

  function collectCls(entries) {
    var total = events.cls || 0;
    entries.forEach(function (entry) {
      if (!entry || entry.hadRecentInput) return;
      total += Number(entry.value || 0);
    });
    record("cls", total);
  }

  function collectInp(entries) {
    entries.forEach(function (entry) {
      if (!entry) return;
      var duration = Number(entry.duration || 0);
      if (duration > (events.inp || 0)) record("inp", duration);
    });
  }

  function initObservers() {
    if (scheduled) return;
    scheduled = true;
    if (typeof global.PerformanceObserver === "function") {
      if (observe("paint", collectFcp)) supported.push("fcp");
      if (observe("navigation", collectNav)) supported.push("ttfb");
      if (observe("largest-contentful-paint", collectLcp)) supported.push("lcp");
      if (observe("layout-shift", collectCls)) supported.push("cls");
      if (observe("event", collectInp)) supported.push("inp");
    }
    try {
      var navEntries = global.performance && typeof global.performance.getEntriesByType === "function"
        ? global.performance.getEntriesByType("navigation")
        : [];
      if (navEntries && navEntries.length) collectNav(navEntries);
      var paintEntries = global.performance && typeof global.performance.getEntriesByType === "function"
        ? global.performance.getEntriesByType("paint")
        : [];
      if (paintEntries && paintEntries.length) collectFcp(paintEntries);
    } catch (error) {
      // Entry timing is best-effort only.
    }
  }

  function buildSnapshot() {
    var metrics = [];
    METRIC_NAMES.forEach(function (name) {
      if (!events[name] && events[name] !== 0) return;
      if (name !== "cls" && !(events[name] > 0)) return;
      metrics.push({
        name: name,
        value: events[name],
        rating: classify(name, events[name])
      });
    });
    return {
      version: VERSION,
      route: currentRoute(),
      lang: currentLanguage(),
      visibility: (global.document && global.document.visibilityState) || "visible",
      metrics: metrics,
      collectedAt: new Date().toISOString()
    };
  }

  function sendInline(snapshot) {
    try {
      var body = JSON.stringify(snapshot);
      if (typeof global.navigator !== "undefined" && typeof global.navigator.sendBeacon === "function" && typeof global.Blob === "function") {
        var blob = new global.Blob([body], { type: "application/json" });
        if (global.navigator.sendBeacon(ENDPOINT, blob)) return true;
      }
      if (typeof global.fetch === "function") {
        global.fetch(ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: body,
          keepalive: true,
          credentials: "omit"
        }).catch(function () {});
        return true;
      }
    } catch (error) {
      // Telemetry must never affect shopping.
    }
    return false;
  }

  function flush(options) {
    if (flushed) return lastSnapshot;
    var snapshot = buildSnapshot();
    lastSnapshot = snapshot;
    flushed = true;
    if (!snapshot.metrics.length) return snapshot;
    var opts = options && typeof options === "object" ? options : {};
    var split = global.EMBundleSplit;
    if (!opts.forceInline && split && typeof split.loadChunk === "function") {
      split.loadChunk("vitals-report").then(function (reporter) {
        if (reporter && typeof reporter.send === "function") {
          reporter.send(snapshot, { endpoint: ENDPOINT });
        } else {
          sendInline(snapshot);
        }
      }).catch(function () {
        sendInline(snapshot);
      });
    } else if (!opts.reporterHandled) {
      sendInline(snapshot);
    }
    return snapshot;
  }

  function scheduleFlush() {
    if (typeof global.setTimeout !== "function") return;
    global.setTimeout(function () {
      flush();
    }, 6500);
  }

  function bindLifecycle() {
    if (global.document && typeof global.document.addEventListener === "function") {
      global.document.addEventListener("visibilitychange", function () {
        if (global.document.visibilityState === "hidden") flush();
      });
    }
    if (typeof global.addEventListener === "function") {
      global.addEventListener("pagehide", function () {
        flush();
      });
      global.addEventListener("load", function () {
        initObservers();
        scheduleFlush();
      }, { once: true });
    }
  }

  initObservers();
  if (global.document && global.document.readyState === "complete") {
    scheduleFlush();
  }
  bindLifecycle();

  global.EMWebVitals = {
    VERSION: VERSION,
    ENDPOINT: ENDPOINT,
    THRESHOLDS: THRESHOLDS,
    METRIC_NAMES: METRIC_NAMES.slice(),
    supported: supported,
    classify: classify,
    record: record,
    snapshot: buildSnapshot,
    flush: flush,
    reset: function () {
      events = { lcp: 0, cls: 0, inp: 0, ttfb: 0, fcp: 0 };
      flushed = false;
      lastSnapshot = null;
    }
  };
})(typeof window !== "undefined" ? window : this);
