/* ==========================================================================
   ElectroMart — Phase 83 Seller Central "Sales & Security Insights" panel
   --------------------------------------------------------------------------
   Reads `GET /api/admin/analytics/summary` with the signed-in admin bearer
   token. The endpoint is 2FA gated, so a seller who has not completed the
   step-up OTP sees a clear locked state instead of an empty panel.

   The panel renders revenue, active orders, lean-launch low-stock alerts with
   a quick restock control (`PATCH /api/admin/products/:id/stock`) and the
   security/anomaly flags produced by backend/src/lib/sellerAnalytics.js.

   No inline script or inline style is used, keeping the CSP hash list stable.
   ========================================================================== */
(function (global) {
  "use strict";

  var PANEL_SELECTOR = "#emInsightsPanel";
  var AUTH_STORAGE_KEY = "electromart_auth_v1";
  var DEMO_TOKEN = "demo_admin_jwt_token";
  var state = {
    loaded: false,
    locked: false,
    fallback: false,
    lastSummary: null
  };
  var ANOMALY_LABEL_KEYS = {
    cancellation_spike: "p83_anomaly_cancellation_spike",
    refund_spike: "p83_anomaly_refund_spike",
    high_value_order_burst: "p83_anomaly_high_value_order_burst",
    security_attempt_spike: "p83_anomaly_security_attempt_spike"
  };

  function apiBaseUrl() {
    var configured = String(
      (global.__ELECTROMART_CONFIG__ && global.__ELECTROMART_CONFIG__.apiBaseUrl) || ""
    ).trim();
    return (configured || "/api").replace(/\/+$/, "");
  }

  function currentLanguage() {
    try {
      return String(
        global.localStorage.getItem("electromart_lang_v1")
        || global.localStorage.getItem("electromart_lang")
        || "en"
      ).toLowerCase();
    } catch (error) {
      return "en";
    }
  }

  function translate(key, fallback) {
    var dictionaries = global.EM_TRANSLATIONS || {};
    var dictionary = dictionaries[currentLanguage()] || dictionaries.en || {};
    var value = dictionary[key];
    return typeof value === "string" && value ? value : fallback;
  }

  function readSessionToken() {
    try {
      var raw = global.localStorage.getItem(AUTH_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && parsed.token) {
          var token = String(parsed.token).trim();
          if (token && token !== DEMO_TOKEN) return token;
        }
      }
    } catch (error) {}
    return "";
  }

  function money(value) {
    var amount = Number(value) || 0;
    if (global.EMCurrency && typeof global.EMCurrency.format === "function") {
      return global.EMCurrency.format(amount, { maximumFractionDigits: 0 });
    }
    try {
      return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 0
      }).format(amount);
    } catch (error) {
      return "₹" + String(Math.round(amount));
    }
  }

  function create(tag, className, text) {
    var node = global.document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function notify(message, type) {
    if (global.EM_ADMIN && typeof global.EM_ADMIN.showToast === "function") {
      global.EM_ADMIN.showToast(message, type || "info");
    }
  }

  function setMeta(panel, text) {
    var meta = panel.querySelector("#emInsightsUpdated");
    if (meta) meta.textContent = text;
  }

  function setLocked(panel, locked) {
    var notice = panel.querySelector("#emInsightsLocked");
    if (!notice) return;
    notice.hidden = !locked;
  }

  function renderRisk(panel, riskLevel) {
    var badge = panel.querySelector("#emInsightsRisk");
    if (!badge) return;
    var level = String(riskLevel || "normal").toLowerCase();
    var key = level === "high" ? "p83_risk_high" : level === "medium" ? "p83_risk_medium" : "p83_risk_normal";
    var fallback = level === "high" ? "High risk" : level === "medium" ? "Medium risk" : "Normal";
    badge.textContent = translate(key, fallback);
    badge.className = "em-insights-risk risk-" + (level === "high" ? "high" : level === "medium" ? "medium" : "normal");
    badge.hidden = false;
  }

  function renderCards(panel, summary) {
    var revenue = summary && summary.revenue ? summary.revenue : {};
    var orders = summary && summary.orders ? summary.orders : {};
    var gross = panel.querySelector("#emInsightsGross");
    var net = panel.querySelector("#emInsightsNet");
    var active = panel.querySelector("#emInsightsActive");
    var average = panel.querySelector("#emInsightsAverage");
    if (gross) gross.textContent = money(revenue.grossRevenue);
    if (net) net.textContent = money(revenue.netRevenue);
    if (active) active.textContent = String(Number(orders.active || 0));
    if (average) average.textContent = money(summary.averageOrderValue || revenue.averageOrderValue || 0);
  }

  function buildStockRow(panel, row) {
    var item = create("li");
    var copy = create("div", "em-insights-item-copy");
    copy.appendChild(create("strong", "", row.name || row.id));
    copy.appendChild(create("small", "", "#" + String(row.id || "") + " · " + String(row.stock || 0)));
    item.appendChild(copy);

    var lastUnit = row.status === "last_unit";
    var badge = create(
      "span",
      "em-insights-badge " + (lastUnit ? "badge-last-unit" : "badge-out"),
      lastUnit
        ? translate("p83_last_unit_badge", "Last Unit Remaining")
        : translate("p83_out_of_stock_badge", "Out of Stock")
    );
    item.appendChild(badge);

    var controls = create("div", "em-insights-restock");
    var input = create("input");
    input.type = "number";
    input.min = "0";
    input.step = "1";
    input.value = String(Number(row.restockTarget || 5));
    input.setAttribute("aria-label", translate("p83_restock_placeholder", "New stock"));
    input.setAttribute("data-product-id", String(row.id || ""));
    var button = create("button", "", translate("p83_restock", "Restock"));
    button.type = "button";
    button.addEventListener("click", function () {
      restock(panel, row, input, button);
    });
    controls.appendChild(input);
    controls.appendChild(button);
    item.appendChild(controls);
    return item;
  }

  function renderInventory(panel, inventory) {
    var list = panel.querySelector("#emInsightsStockList");
    if (!list) return;
    list.textContent = "";
    var rows = []
      .concat(Array.isArray(inventory && inventory.lastUnit) ? inventory.lastUnit : [])
      .concat(Array.isArray(inventory && inventory.outOfStock) ? inventory.outOfStock : []);

    if (!rows.length) {
      var healthy = inventory && inventory.counts ? Number(inventory.counts.healthy || 0) : 0;
      list.appendChild(create("li", "em-insights-empty", translate("p83_healthy_stock", "Healthy stock") + " · " + healthy));
      return;
    }
    rows.forEach(function (row) {
      list.appendChild(buildStockRow(panel, row));
    });
  }

  function renderAnomalies(panel, anomalies) {
    var list = panel.querySelector("#emInsightsAnomalyList");
    if (!list) return;
    list.textContent = "";
    var flags = anomalies && Array.isArray(anomalies.flags) ? anomalies.flags : [];
    if (!flags.length) {
      list.appendChild(create("li", "em-insights-empty", translate("p83_no_anomalies", "No anomalies detected.")));
      return;
    }

    flags.forEach(function (flag) {
      var item = create("li");
      var copy = create("div", "em-insights-item-copy");
      var key = ANOMALY_LABEL_KEYS[flag.code] || "";
      copy.appendChild(create("strong", "", key ? translate(key, flag.code) : String(flag.code || "Anomaly")));
      copy.appendChild(create("small", "", "× " + String(Number(flag.count || 0))));
      item.appendChild(copy);
      var badge = create("span", "em-insights-badge badge-anomaly", translate(
        flag.severity === "high" ? "p83_risk_high" : "p83_risk_medium",
        flag.severity === "high" ? "High risk" : "Medium risk"
      ));
      if (flag.severity === "high") badge.className += " high";
      item.appendChild(badge);
      list.appendChild(item);
    });
  }

  function renderSummary(panel, summary) {
    state.loaded = true;
    state.locked = false;
    state.fallback = false;
    state.lastSummary = summary || null;
    setLocked(panel, false);
    renderCards(panel, summary);
    renderRisk(panel, summary.riskLevel);
    renderInventory(panel, summary.inventory);
    renderAnomalies(panel, summary.anomalies);
    setMeta(
      panel,
      translate("p83_updated_at", "Last updated") + ": " + new Date(summary.generatedAt || Date.now()).toLocaleString("en-IN")
    );
  }

  function showLocked(panel) {
    state.loaded = false;
    state.locked = true;
    state.fallback = false;
    setLocked(panel, true);
    setMeta(panel, translate("p83_locked_2fa", "Sign in with your 6-digit code to unlock live insights."));
    renderInventory(panel, null);
    renderAnomalies(panel, null);
  }

  function showLoadFailed(panel) {
    state.loaded = false;
    state.locked = false;
    setLocked(panel, false);
    setMeta(panel, translate("p83_load_failed", "Live insights could not be loaded. Please try again."));
  }

  function applyFallbackKpis(snapshot) {
    var panel = global.document ? global.document.querySelector(PANEL_SELECTOR) : null;
    if (!panel || !snapshot || state.loaded) return false;
    var gross = panel.querySelector("#emInsightsGross");
    var net = panel.querySelector("#emInsightsNet");
    var active = panel.querySelector("#emInsightsActive");
    var average = panel.querySelector("#emInsightsAverage");
    if (gross && snapshot.gross !== undefined && snapshot.gross !== null) gross.textContent = money(snapshot.gross);
    if (net && snapshot.net !== undefined && snapshot.net !== null) net.textContent = money(snapshot.net);
    if (active && snapshot.active !== undefined && snapshot.active !== null) active.textContent = String(Number(snapshot.active || 0));
    if (average && snapshot.average !== undefined && snapshot.average !== null) average.textContent = money(snapshot.average);
    state.fallback = true;
    state.locked = false;
    setLocked(panel, false);
    setMeta(
      panel,
      translate("p83_updated_at", "Last updated") + ": " + new Date(snapshot.generatedAt || Date.now()).toLocaleString("en-IN")
    );
    return true;
  }

  async function load(panel) {
    var target = panel || global.document.querySelector(PANEL_SELECTOR);
    if (!target) return null;
    var token = readSessionToken();
    if (!token) {
      showLocked(target);
      return null;
    }
    setMeta(target, translate("p83_loading", "Loading insights…"));

    var response;
    try {
      response = await global.fetch(apiBaseUrl() + "/admin/analytics/summary", {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: "Bearer " + token
        }
      });
    } catch (error) {
      if (!state.fallback) showLoadFailed(target);
      return null;
    }

    var data = null;
    try {
      data = await response.json();
    } catch (error) {
      data = null;
    }

    if (!response.ok) {
      if (state.fallback) return null;
      if (data && data.code === "ADMIN_2FA_SESSION_REQUIRED") {
        showLocked(target);
      } else if (response.status === 401) {
        showLocked(target);
      } else {
        showLoadFailed(target);
      }
      return null;
    }

    renderSummary(target, data || {});
    return data;
  }

  async function restock(panel, row, input, button) {
    var raw = input ? input.value : "";
    var nextStock = Number(raw);
    if (!Number.isFinite(nextStock) || nextStock < 0 || Math.floor(nextStock) !== nextStock) {
      notify(translate("p83_restock_failed", "Stock could not be updated."), "error");
      return;
    }

    var token = readSessionToken();
    if (button) button.disabled = true;
    try {
      var response = await global.fetch(
        apiBaseUrl() + "/admin/products/" + encodeURIComponent(String(row.id || "")) + "/stock",
        {
          method: "PATCH",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            ...(token ? { Authorization: "Bearer " + token } : {})
          },
          body: JSON.stringify({
            stock: nextStock,
            lowStockThreshold: Number(row.lowStockThreshold)
          })
        }
      );
      if (!response.ok) {
        var failure = null;
        try {
          failure = await response.json();
        } catch (error) {
          failure = null;
        }
        notify(
          failure && failure.message
            ? failure.message
            : translate("p83_restock_failed", "Stock could not be updated."),
          "error"
        );
        return;
      }
      notify(translate("p83_restock_success", "Stock updated successfully."), "success");
      await load(panel);
    } catch (error) {
      notify(translate("p83_restock_failed", "Stock could not be updated."), "error");
    } finally {
      if (button) button.disabled = false;
    }
  }

  function init() {
    if (!global.document) return;
    var panel = global.document.querySelector(PANEL_SELECTOR);
    if (!panel) return;
    var refresh = panel.querySelector("#emInsightsRefresh");
    if (refresh) {
      refresh.addEventListener("click", function () {
        load(panel);
      });
    }
    load(panel);
  }

  if (global.document) {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
      init();
    }
  }

  global.EMAdminInsights = {
    init: init,
    load: function () {
      return load(global.document ? global.document.querySelector(PANEL_SELECTOR) : null);
    },
    applyFallbackKpis: applyFallbackKpis,
    getState: function () {
      return {
        loaded: state.loaded,
        locked: state.locked,
        fallback: state.fallback,
        lastSummary: state.lastSummary
      };
    },
    restockPath: "/admin/products/:id/stock"
  };
})(window);
