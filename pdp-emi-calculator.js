/* ==========================================================================
   ElectroMart — Phase 97 Interactive PDP EMI & Savings Calculator
   --------------------------------------------------------------------------
   Compact responsive calculator for product detail pages.
   - Tenures: 3, 6, 9, 12, 18, 24 months
   - No-Cost EMI preview (zero interest) vs Standard EMI preview
   - Monthly instalment (₹/mo), total payable, interest payable
   - Instant M.R.P. savings
   Reuses the existing PDP EMI engine/rate when available so every surface
   shows the same rupee-accurate reducing-balance instalment.
   ========================================================================== */
(function (global) {
  "use strict";

  var TENURES = [3, 6, 9, 12, 18, 24];
  var DEFAULT_TENURE = 9;
  var ILLUSTRATIVE_RATE = 13.5;
  var MIN_PRINCIPAL = 10000;
  var MAX_PRINCIPAL = 10000000;

  var state = {
    product: null,
    tenure: DEFAULT_TENURE,
    bound: false
  };

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function readLanguage() {
    try {
      if (global.localStorage) {
        return String(
          global.localStorage.getItem("electromart_lang_v1") ||
          global.localStorage.getItem("electromart_lang") ||
          "en"
        ).toLowerCase();
      }
    } catch (error) {}
    return "en";
  }

  function t(key, fallback) {
    var sets = global.EM_TRANSLATIONS || global.TRANSLATIONS || {};
    var lang = readLanguage();
    var dict = sets[lang] || sets.en || {};
    var value = dict[key];
    return typeof value === "string" && value.trim() ? value : fallback;
  }

  function formatTemplate(template, values) {
    var output = String(template == null ? "" : template);
    Object.keys(values || {}).forEach(function (key) {
      output = output.split("{" + key + "}").join(String(values[key]));
    });
    return output;
  }

  function formatMoney(value) {
    var amount = Math.max(0, Math.round(Number(value) || 0));
    try {
      return "₹" + amount.toLocaleString("en-IN");
    } catch (error) {
      return "₹" + String(amount);
    }
  }

  function calculateStandardEmi(principal, annualRate, tenureMonths) {
    var amount = Math.max(0, Number(principal) || 0);
    var rate = Math.max(0, annualRate == null ? ILLUSTRATIVE_RATE : Number(annualRate) || 0);
    var months = Math.max(1, Math.round(Number(tenureMonths) || DEFAULT_TENURE));

    // Prefer the shared PDP engine when it has already loaded so the callout
    // and the interactive calculator always agree to the rupee.
    if (typeof global.calculatePdpEmi === "function") {
      try {
        var legacy = global.calculatePdpEmi(amount, rate, months);
        if (legacy && isFinite(Number(legacy.monthlyInstallment))) {
          var legacyTotal = Math.max(0, Number(legacy.totalAmount) || 0);
          return {
            principal: amount,
            annualRate: rate,
            tenureMonths: months,
            monthlyInstallment: Number(legacy.monthlyInstallment),
            installmentRounded: Number(legacy.installmentRounded) || Math.floor(Number(legacy.monthlyInstallment) + 0.5),
            totalAmount: legacyTotal,
            totalPayable: Math.round(legacyTotal),
            totalInterest: Math.max(0, Number(legacy.totalInterest) || (legacyTotal - amount))
          };
        }
      } catch (error) {}
    }

    var monthlyRate = rate / 12 / 100;
    var installment;
    if (monthlyRate === 0) {
      installment = amount / months;
    } else {
      var growth = Math.pow(1 + monthlyRate, months);
      installment = (amount * monthlyRate * growth) / (growth - 1);
    }
    var totalAmount = installment * months;
    return {
      principal: amount,
      annualRate: rate,
      tenureMonths: months,
      monthlyInstallment: installment,
      installmentRounded: Math.floor(installment + 0.5),
      totalAmount: totalAmount,
      totalPayable: Math.round(totalAmount),
      totalInterest: Math.max(0, totalAmount - amount)
    };
  }

  function buildPlan(price, mrp, tenureMonths, annualRate) {
    var principal = Math.max(0, Number(price) || 0);
    var listPrice = Math.max(principal, Math.max(0, Number(mrp) || 0));
    var months = Math.max(1, Math.round(Number(tenureMonths) || DEFAULT_TENURE));
    var rate = Math.max(0, annualRate == null ? ILLUSTRATIVE_RATE : Number(annualRate) || 0);
    var standard = calculateStandardEmi(principal, rate, months);
    var noCostMonthly = principal / months;
    var mrpSavings = Math.max(0, listPrice - principal);
    var mrpSavingsPercent = listPrice > 0 ? Math.round((mrpSavings / listPrice) * 100) : 0;

    return {
      price: principal,
      mrp: listPrice,
      tenureMonths: months,
      annualRate: rate,
      eligible: principal >= MIN_PRINCIPAL && principal <= MAX_PRINCIPAL,
      noCostMonthly: noCostMonthly,
      noCostMonthlyRounded: Math.floor(noCostMonthly + 0.5),
      noCostTotal: principal,
      noCostInterest: 0,
      standardMonthly: standard.monthlyInstallment,
      standardMonthlyRounded: standard.installmentRounded,
      standardTotal: standard.totalPayable,
      standardTotalExact: standard.totalAmount,
      standardInterest: standard.totalInterest,
      monthlyInstallment: standard.installmentRounded,
      totalPayable: standard.totalPayable,
      mrpSavings: mrpSavings,
      mrpSavingsPercent: mrpSavingsPercent,
      totalSavings: mrpSavings
    };
  }

  function setText(id, value) {
    if (typeof document === "undefined") return;
    var node = document.getElementById(id);
    if (node) node.textContent = value;
  }

  function monthLabel(count) {
    return formatTemplate(t("p97_emi_months", "{count} months"), { count: count });
  }

  function renderPdpEmiCalculator(product) {
    if (typeof document === "undefined") return null;
    var section = document.getElementById("pdpEmiCalculator");
    if (!section) return null;
    var source = product || state.product || global.currentLoadedProduct;
    if (!source || !(Number(source.price) > 0)) {
      state.product = null;
      section.hidden = true;
      return null;
    }
    state.product = source;
    if (TENURES.indexOf(Number(state.tenure)) < 0) state.tenure = DEFAULT_TENURE;

    var price = Number(source.price) || 0;
    var mrpSource = source.mrp != null ? source.mrp : (source.listPrice != null ? source.listPrice : source.originalPrice);
    var mrp = Number(mrpSource) || 0;
    var plan = buildPlan(price, mrp, state.tenure, ILLUSTRATIVE_RATE);

    section.hidden = false;
    section.setAttribute("data-tenure", String(plan.tenureMonths));
    section.setAttribute("data-no-cost-monthly", String(plan.noCostMonthlyRounded));
    section.setAttribute("data-standard-monthly", String(plan.standardMonthlyRounded));
    section.setAttribute("data-mrp-savings", String(plan.mrpSavings));

    if (typeof section.querySelectorAll === "function") {
      Array.prototype.forEach.call(section.querySelectorAll("[data-emi-tenure]"), function (button) {
        var value = Number(button.getAttribute("data-emi-tenure"));
        var active = value === plan.tenureMonths;
        button.setAttribute("aria-pressed", active ? "true" : "false");
        button.classList.toggle("is-active", active);
        button.textContent = monthLabel(value);
        button.setAttribute("aria-label", formatTemplate(t("p97_emi_tenure_aria", "Select {count} month EMI tenure"), { count: value }));
      });
    }

    var results = document.getElementById("pdpEmiResults");
    if (results) results.hidden = !plan.eligible;
    var eligibilityNote = document.getElementById("pdpEmiEligibilityNote");
    if (eligibilityNote) eligibilityNote.hidden = plan.eligible;
    var rateNote = document.getElementById("pdpEmiRateNote");
    if (rateNote) {
      rateNote.textContent = formatTemplate(
        t("p97_emi_rate_note", "Standard EMI is illustrative at {rate}% p.a. on reducing balance. No-Cost EMI assumes a participating bank offer and may include a processing fee."),
        { rate: ILLUSTRATIVE_RATE }
      );
    }

    var perMonth = " " + t("p97_emi_per_month", "/mo");
    setText("pdpEmiNoCostMonthly", formatMoney(plan.noCostMonthlyRounded) + perMonth);
    setText("pdpEmiNoCostTotal", formatMoney(plan.noCostTotal));
    setText("pdpEmiStandardMonthly", formatMoney(plan.standardMonthlyRounded) + perMonth);
    setText("pdpEmiStandardTotal", formatMoney(plan.standardTotal));
    setText("pdpEmiInterest", formatMoney(plan.standardInterest));
    setText("pdpEmiMrpSavings", formatMoney(plan.mrpSavings));
    setText(
      "pdpEmiSavingsPercent",
      plan.mrpSavingsPercent > 0
        ? formatTemplate(t("p97_emi_savings_badge", "You save {percent}% vs M.R.P."), { percent: plan.mrpSavingsPercent })
        : ""
    );
    setText(
      "pdpEmiSelectedTenure",
      formatTemplate(t("p97_emi_selected_tenure", "{months} months at {rate}% p.a. illustrative"), {
        months: plan.tenureMonths,
        rate: ILLUSTRATIVE_RATE
      })
    );
    setText("pdpEmiResultStatus", t("p97_emi_updated", "EMI calculation updated"));
    return plan;
  }

  function closestTenureButton(target) {
    var node = target;
    while (node && node.nodeType === 1) {
      if (node.hasAttribute && node.hasAttribute("data-emi-tenure")) return node;
      node = node.parentNode;
    }
    return null;
  }

  function init() {
    if (state.bound || typeof document === "undefined" || !document.addEventListener) return;
    state.bound = true;
    document.addEventListener("click", function (event) {
      var button = closestTenureButton(event && event.target);
      if (!button) return;
      var section = document.getElementById("pdpEmiCalculator");
      if (section && typeof section.contains === "function" && !section.contains(button)) return;
      var next = Number(button.getAttribute("data-emi-tenure"));
      if (TENURES.indexOf(next) < 0) return;
      if (event.preventDefault) event.preventDefault();
      state.tenure = next;
      renderPdpEmiCalculator(state.product || global.currentLoadedProduct);
    });
    document.addEventListener("languageChanged", function () {
      renderPdpEmiCalculator(state.product || global.currentLoadedProduct);
    });
    if (global.currentLoadedProduct) {
      renderPdpEmiCalculator(global.currentLoadedProduct);
    }
  }

  var api = {
    TENURES: TENURES.slice(),
    DEFAULT_TENURE: DEFAULT_TENURE,
    ILLUSTRATIVE_RATE: ILLUSTRATIVE_RATE,
    MIN_PRINCIPAL: MIN_PRINCIPAL,
    MAX_PRINCIPAL: MAX_PRINCIPAL,
    calculateStandardEmi: calculateStandardEmi,
    buildPlan: buildPlan,
    calculatePlan: buildPlan,
    calculateEmi: function (input) {
      var options = input && typeof input === "object" ? input : {};
      return buildPlan(options.price, options.mrp != null ? options.mrp : options.listPrice, options.tenureMonths || options.tenure, options.annualRate);
    },
    renderPdpEmiCalculator: renderPdpEmiCalculator,
    formatMoney: formatMoney,
    monthLabel: monthLabel,
    selectTenure: function (months) {
      var next = Number(months);
      if (TENURES.indexOf(next) > -1) {
        state.tenure = next;
        return renderPdpEmiCalculator(state.product || global.currentLoadedProduct);
      }
      return null;
    },
    getSelectedTenure: function () { return state.tenure; }
  };

  global.ElectroMartPdpEmi = api;
  global.ElectroMart = global.ElectroMart || {};
  global.ElectroMart.PdpEmiCalculator = api;
  global.renderPdpEmiCalculator = renderPdpEmiCalculator;
  global.calculatePdpEmiPlan = buildPlan;

  if (typeof document !== "undefined" && document && typeof document.addEventListener === "function") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
