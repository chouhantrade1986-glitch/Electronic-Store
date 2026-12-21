/**
 * ElectroMart Admin Logistics & KYC Console - Phase 106
 * Pan-India Logistics Zone Matrix & Seller KYC Onboarding:
 *  - Four-zone matrix (Local, Metro-to-Metro, Rest of India, North-East & J&K/Ladakh)
 *  - Configurable SLA days, base rates, free-shipping threshold, COD toggle + fee
 *  - 6-digit PIN code rate + SLA simulator
 *  - Seller KYC approval queue with GSTIN / PAN / IFSC / State validation,
 *    commission tiers and lifecycle Pending KYC -> Verified -> Active Partner
 *
 * Talks to /api/admin/logistics/* when an admin bearer token is present and
 * falls back safely to localStorage so the console works offline.
 */
(function () {
  'use strict';

  const CONFIG_KEY = 'electromart_logistics_config_v1';
  const SELLERS_KEY = 'electromart_seller_applications_v1';
  const ZONE_IDS = ['local', 'metro', 'rest', 'special'];

  const DEFAULT_CONFIG = {
    zones: [
      { id: 'local', slaDays: 1, baseRate: 49 },
      { id: 'metro', slaDays: 2, baseRate: 89 },
      { id: 'rest', slaDays: 4, baseRate: 129 },
      { id: 'special', slaDays: 7, baseRate: 199 }
    ],
    freeShippingThreshold: 999,
    codEnabled: true,
    codFee: 39,
    originPincode: '110001',
    updatedAt: null
  };

  const TIERS = [
    { id: 'standard', percent: 8 },
    { id: 'growth', percent: 6 },
    { id: 'enterprise', percent: 4 }
  ];

  const DEFAULT_SELLERS = [
    {
      id: 'EM-SELLER-DEMO-001',
      legalName: 'Sahyadri Electronics Private Limited',
      brandName: 'Sahyadri Tech',
      gstin: '27AAPFU0939F1ZV',
      pan: 'AAPFU0939F',
      state: 'Maharashtra',
      city: 'Pune',
      pincode: '411001',
      commissionTier: 'growth',
      status: 'pending_kyc',
      lifecycle: ['pending_kyc']
    },
    {
      id: 'EM-SELLER-DEMO-002',
      legalName: 'Ganga Digital Retail LLP',
      brandName: 'Ganga Digital',
      gstin: '09AAGCG1234H1Z5',
      pan: 'AAGCG1234H',
      state: 'Uttar Pradesh',
      city: 'Lucknow',
      pincode: '226001',
      commissionTier: 'standard',
      status: 'verified',
      lifecycle: ['pending_kyc', 'verified']
    },
    {
      id: 'EM-SELLER-DEMO-003',
      legalName: 'Brahmaputra Devices Pvt Ltd',
      brandName: 'Brahmaputra Devices',
      gstin: '18AABCB5678K1Z2',
      pan: 'AABCB5678K',
      state: 'Assam',
      city: 'Guwahati',
      pincode: '781001',
      commissionTier: 'enterprise',
      status: 'active_partner',
      lifecycle: ['pending_kyc', 'verified', 'active_partner']
    }
  ];

  const SPECIAL_PREFIXES = ['18', '19', '78', '79', '737'];
  const METRO_PREFIXES = ['110', '122', '201', '302', '380', '400', '411', '500', '560', '600', '700'];

  let state = {
    config: cloneConfig(DEFAULT_CONFIG),
    sellers: loadLocalSellers()
  };

  /* ------------------------------------------------------------------ */
  /* Utilities                                                           */
  /* ------------------------------------------------------------------ */

  function cloneConfig(config) {
    const source = config && typeof config === 'object' ? config : DEFAULT_CONFIG;
    return {
      zones: ZONE_IDS.map((id) => {
        const match = (Array.isArray(source.zones) ? source.zones : []).find((zone) => zone && zone.id === id) || {};
        const fallback = DEFAULT_CONFIG.zones.find((zone) => zone.id === id);
        return {
          id,
          slaDays: Number.isFinite(Number(match.slaDays)) ? Number(match.slaDays) : fallback.slaDays,
          baseRate: Number.isFinite(Number(match.baseRate)) ? Number(match.baseRate) : fallback.baseRate
        };
      }),
      freeShippingThreshold: Number.isFinite(Number(source.freeShippingThreshold))
        ? Number(source.freeShippingThreshold)
        : DEFAULT_CONFIG.freeShippingThreshold,
      codEnabled: typeof source.codEnabled === 'boolean' ? source.codEnabled : DEFAULT_CONFIG.codEnabled,
      codFee: Number.isFinite(Number(source.codFee)) ? Number(source.codFee) : DEFAULT_CONFIG.codFee,
      originPincode: /^[1-9][0-9]{5}$/.test(String(source.originPincode || ''))
        ? String(source.originPincode)
        : DEFAULT_CONFIG.originPincode,
      updatedAt: source.updatedAt || null
    };
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatInr(value) {
    const amount = Number(value) || 0;
    try {
      return '\u20B9' + amount.toLocaleString('en-IN', { maximumFractionDigits: 0 });
    } catch (e) {
      return '\u20B9' + Math.round(amount);
    }
  }

  function currentLang() {
    try {
      return String(localStorage.getItem('electromart_lang_v1') || localStorage.getItem('electromart_lang') || 'en').toLowerCase();
    } catch (e) {
      return 'en';
    }
  }

  function t(key, fallback, vars) {
    const lang = currentLang();
    let value = '';
    const sets = [window.EM_TRANSLATIONS, window.TRANSLATIONS];
    for (const set of sets) {
      if (set && set[lang] && typeof set[lang][key] === 'string' && set[lang][key]) {
        value = set[lang][key];
        break;
      }
      if (set && set.en && typeof set.en[key] === 'string' && set.en[key]) {
        value = set.en[key];
        break;
      }
    }
    if (!value) {
      value = fallback || key;
    }
    if (vars && typeof vars === 'object') {
      Object.keys(vars).forEach((name) => {
        value = value.replace(new RegExp('\\{' + name + '\\}', 'g'), String(vars[name]));
      });
    }
    return value;
  }

  function apiBaseUrl() {
    const configured = String(
      (window.__ELECTROMART_CONFIG__ && window.__ELECTROMART_CONFIG__.apiBaseUrl) || '/api'
    ).replace(/\/+$/, '');
    return configured || '/api';
  }

  function readSessionToken() {
    try {
      const raw = localStorage.getItem('electromart_auth_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.token && parsed.token !== 'demo_admin_jwt_token') {
          return 'Bearer ' + parsed.token;
        }
      }
    } catch (e) {}
    return '';
  }

  async function apiRequest(path, options) {
    const opts = options || {};
    const token = readSessionToken();
    const headers = { Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = token;
    const response = await window.fetch(apiBaseUrl() + path, {
      method: opts.method || 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.ok === false) {
      const error = new Error((body && body.message) || t('p106_action_failed', 'Action failed. Please try again.'));
      error.status = response.status;
      throw error;
    }
    return body;
  }

  function showToast(message, isError) {
    const toast = document.getElementById('p106Toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.toggle('is-error', Boolean(isError));
    toast.hidden = false;
    if (showToast._timer) clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      toast.hidden = true;
    }, 3600);
  }

  /* ------------------------------------------------------------------ */
  /* Pure client-side helpers (mirror backend logisticsMatrix.js)        */
  /* ------------------------------------------------------------------ */

  function isValidPincode(value) {
    return /^[1-9][0-9]{5}$/.test(String(value || '').replace(/\s+/g, ''));
  }

  function inferZoneFromPincode(pincode, originPincode) {
    const pin = String(pincode || '').replace(/\s+/g, '');
    if (!isValidPincode(pin)) return null;
    const origin = String(originPincode || '').replace(/\s+/g, '');
    if (isValidPincode(origin) && origin.slice(0, 3) === pin.slice(0, 3)) return 'local';
    if (SPECIAL_PREFIXES.some((prefix) => pin.startsWith(prefix))) return 'special';
    if (METRO_PREFIXES.includes(pin.slice(0, 3)) || pin.slice(0, 2) === '11') return 'metro';
    return 'rest';
  }

  function validateGstin(value) {
    const gstin = String(value || '').replace(/\s+/g, '').toUpperCase();
    return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin) && Number(gstin.slice(0, 2)) >= 1 && Number(gstin.slice(0, 2)) <= 38;
  }

  function validatePan(value) {
    const pan = String(value || '').replace(/\s+/g, '').toUpperCase();
    return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan) && /^[PCHFATBLJG]$/.test(pan[3] || '');
  }

  function validateIfsc(value) {
    const ifsc = String(value || '').replace(/\s+/g, '').toUpperCase();
    return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc);
  }

  function calculateLocalQuote(configInput, payload) {
    const config = cloneConfig(configInput || state.config);
    const pin = String((payload && payload.pincode) || '').replace(/\s+/g, '');
    if (!isValidPincode(pin)) {
      return { ok: false, error: 'invalid_pincode' };
    }
    const originPin = isValidPincode(payload && payload.originPincode)
      ? String(payload.originPincode)
      : config.originPincode;
    const zoneId = inferZoneFromPincode(pin, originPin);
    const zone = config.zones.find((item) => item.id === zoneId) || config.zones[0];
    const weightKg = Math.max(0.1, Number(payload && payload.weightKg) || 0.5);
    const billableKg = Math.ceil(weightKg);
    const orderValue = Math.max(0, Number(payload && payload.orderValue) || 0);
    const paymentMethod = String((payload && payload.paymentMethod) || 'prepaid').toLowerCase() === 'cod' ? 'cod' : 'prepaid';
    const weightSurcharge = Math.max(0, billableKg - 1) * Math.round(zone.baseRate * 0.25);
    const shippingCharge = zone.baseRate + weightSurcharge;
    const freeShippingApplied = config.freeShippingThreshold > 0 && orderValue >= config.freeShippingThreshold;
    const codAvailable = config.codEnabled === true;
    if (paymentMethod === 'cod' && !codAvailable) {
      return { ok: false, error: 'cod_unavailable', zone: zone.id };
    }
    const codFee = paymentMethod === 'cod' ? config.codFee : 0;
    return {
      ok: true,
      zone: zone.id,
      slaDays: zone.slaDays,
      baseRate: zone.baseRate,
      billableWeightKg: billableKg,
      weightSurcharge,
      shippingCharge,
      freeShippingApplied,
      codFee,
      codAvailable,
      paymentMethod,
      totalCharge: (freeShippingApplied ? 0 : shippingCharge) + codFee
    };
  }

  /* ------------------------------------------------------------------ */
  /* Local persistence                                                   */
  /* ------------------------------------------------------------------ */

  function loadLocalConfig() {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (raw) return cloneConfig(JSON.parse(raw));
    } catch (e) {}
    return cloneConfig(DEFAULT_CONFIG);
  }

  function saveLocalConfig(config) {
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    } catch (e) {}
  }

  function loadLocalSellers() {
    try {
      const raw = localStorage.getItem(SELLERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) return parsed;
      }
    } catch (e) {}
    return DEFAULT_SELLERS.map((item) => JSON.parse(JSON.stringify(item)));
  }

  function saveLocalSellers(sellers) {
    try {
      localStorage.setItem(SELLERS_KEY, JSON.stringify(sellers));
    } catch (e) {}
  }

  /* ------------------------------------------------------------------ */
  /* Rendering                                                           */
  /* ------------------------------------------------------------------ */

  function statusLabel(status) {
    const map = {
      pending_kyc: t('p106_status_pending', 'Pending KYC'),
      verified: t('p106_status_verified', 'Verified'),
      active_partner: t('p106_status_active', 'Active Partner'),
      rejected: t('p106_status_rejected', 'Rejected')
    };
    return map[status] || status;
  }

  function tierLabel(tierId) {
    const map = {
      standard: t('p106_tier_standard', 'Standard Partner'),
      growth: t('p106_tier_growth', 'Growth Partner'),
      enterprise: t('p106_tier_enterprise', 'Enterprise Partner')
    };
    return map[tierId] || tierId;
  }

  function renderKpis() {
    const zonesEl = document.getElementById('p106KpiZones');
    const slaEl = document.getElementById('p106KpiSla');
    const codEl = document.getElementById('p106KpiCod');
    const sellersEl = document.getElementById('p106KpiSellers');
    if (zonesEl) zonesEl.textContent = String(state.config.zones.length);
    if (slaEl) {
      const avg = state.config.zones.reduce((sum, zone) => sum + Number(zone.slaDays || 0), 0) / state.config.zones.length;
      slaEl.textContent = String(Math.round(avg * 10) / 10);
    }
    if (codEl) {
      codEl.textContent = state.config.codEnabled
        ? t('p106_cod_on', 'On')
        : t('p106_cod_off', 'Off');
    }
    if (sellersEl) sellersEl.textContent = String(state.sellers.length);
  }

  function renderConfigForm() {
    ZONE_IDS.forEach((id) => {
      const zone = state.config.zones.find((item) => item.id === id);
      if (!zone) return;
      const slaInput = document.getElementById('p106ZoneSla_' + id);
      const rateInput = document.getElementById('p106ZoneRate_' + id);
      if (slaInput) slaInput.value = String(zone.slaDays);
      if (rateInput) rateInput.value = String(zone.baseRate);
    });
    const threshold = document.getElementById('p106FreeThreshold');
    const origin = document.getElementById('p106OriginPin');
    const codFee = document.getElementById('p106CodFee');
    const codEnabled = document.getElementById('p106CodEnabled');
    if (threshold) threshold.value = String(state.config.freeShippingThreshold);
    if (origin) origin.value = state.config.originPincode;
    if (codFee) codFee.value = String(state.config.codFee);
    if (codEnabled) codEnabled.checked = state.config.codEnabled;

    const updated = document.getElementById('p106ConfigUpdated');
    if (updated) {
      updated.textContent = state.config.updatedAt
        ? t('p106_updated_at', 'Updated') + ': ' + String(state.config.updatedAt).slice(0, 10)
        : t('p106_defaults', 'Default matrix');
    }
  }

  function renderSellers() {
    const body = document.getElementById('p106SellersBody');
    const empty = document.getElementById('p106SellersEmpty');
    const count = document.getElementById('p106SellersCount');
    if (count) count.textContent = String(state.sellers.length);
    if (!body) return;
    if (!state.sellers.length) {
      body.innerHTML = '';
      if (empty) empty.hidden = false;
      return;
    }
    if (empty) empty.hidden = true;
    body.innerHTML = state.sellers.map((seller) => {
      const status = String(seller.status || 'pending_kyc');
      const tierOptions = TIERS.map((tier) => {
        const selected = (seller.commissionTier || 'standard') === tier.id ? ' selected' : '';
        return '<option value="' + tier.id + '"' + selected + '>' + escapeHtml(tierLabel(tier.id)) + ' (' + tier.percent + '%)</option>';
      }).join('');
      const canVerify = status === 'pending_kyc';
      const canActivate = status === 'verified';
      const canReject = status !== 'active_partner' && status !== 'rejected';
      return '<tr data-seller-id="' + escapeHtml(seller.id) + '">' +
        '<td><strong>' + escapeHtml(seller.brandName || seller.legalName || seller.id) + '</strong>' +
          '<small>' + escapeHtml(seller.legalName || '') + '</small>' +
          '<small>' + escapeHtml(seller.id) + '</small></td>' +
        '<td><span>' + escapeHtml(seller.gstin || '-') + '</span>' +
          '<small>PAN: ' + escapeHtml(seller.pan || '-') + '</small></td>' +
        '<td><span>' + escapeHtml(seller.state || '-') + ' - ' + escapeHtml(seller.pincode || '-') + '</span>' +
          '<small>' + escapeHtml(seller.city || '') + '</small></td>' +
        '<td><select class="p106-tier-select" data-tier-select="' + escapeHtml(seller.id) + '" aria-label="' + escapeHtml(t('p106_col_tier', 'Commission Tier')) + '">' +
          tierOptions + '</select></td>' +
        '<td><span class="p106-status-pill p106-status-' + escapeHtml(status) + '">' + escapeHtml(statusLabel(status)) + '</span></td>' +
        '<td><div class="p106-row-actions">' +
          '<button type="button" class="p106-mini-btn primary" data-action="verify" data-id="' + escapeHtml(seller.id) + '"' + (canVerify ? '' : ' disabled') + '>' + escapeHtml(t('p106_action_verify', 'Verify KYC')) + '</button>' +
          '<button type="button" class="p106-mini-btn primary" data-action="activate" data-id="' + escapeHtml(seller.id) + '"' + (canActivate ? '' : ' disabled') + '>' + escapeHtml(t('p106_action_activate', 'Activate Partner')) + '</button>' +
          '<button type="button" class="p106-mini-btn danger" data-action="reject" data-id="' + escapeHtml(seller.id) + '"' + (canReject ? '' : ' disabled') + '>' + escapeHtml(t('p106_action_reject', 'Reject')) + '</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');
  }

  function renderSimResult(quote) {
    const box = document.getElementById('p106SimResult');
    if (!box) return;
    if (!quote || !quote.ok) {
      const message = quote && quote.error === 'cod_unavailable'
        ? t('p106_sim_cod_unavailable', 'Cash on Delivery is currently unavailable.')
        : t('p106_sim_invalid_pin', 'Enter a valid 6-digit Indian PIN code.');
      box.className = 'p106-sim-result is-error';
      box.innerHTML = '<strong>' + escapeHtml(message) + '</strong>';
      box.hidden = false;
      return;
    }
    box.className = 'p106-sim-result';
    const zoneKey = 'p106_zone_' + quote.zone;
    const zoneLabel = t(zoneKey, quote.zone);
    const freeText = quote.freeShippingApplied
      ? t('p106_sim_yes', 'Yes')
      : t('p106_sim_no', 'No');
    box.innerHTML = '<div class="p106-result-grid">' +
      '<div class="p106-result-item"><span>' + escapeHtml(t('p106_sim_zone', 'Zone')) + '</span><strong>' + escapeHtml(zoneLabel) + '</strong></div>' +
      '<div class="p106-result-item"><span>' + escapeHtml(t('p106_sim_sla', 'SLA')) + '</span><strong>' + escapeHtml(String(quote.slaDays)) + ' ' + escapeHtml(t('p106_zone_days', 'days')) + '</strong></div>' +
      '<div class="p106-result-item"><span>' + escapeHtml(t('p106_sim_shipping', 'Shipping Charge')) + '</span><strong>' + escapeHtml(formatInr(quote.shippingCharge)) + '</strong></div>' +
      '<div class="p106-result-item"><span>' + escapeHtml(t('p106_sim_free_applied', 'Free Shipping Applied')) + '</span><strong>' + escapeHtml(freeText) + '</strong></div>' +
      '<div class="p106-result-item"><span>' + escapeHtml(t('p106_sim_cod_fee', 'COD Fee')) + '</span><strong>' + escapeHtml(formatInr(quote.codFee)) + '</strong></div>' +
      '<div class="p106-result-item"><span>' + escapeHtml(t('p106_sim_total', 'Total Logistics Charge')) + '</span><strong>' + escapeHtml(formatInr(quote.totalCharge)) + '</strong></div>' +
    '</div>';
    box.hidden = false;
  }

  /* ------------------------------------------------------------------ */
  /* Actions                                                             */
  /* ------------------------------------------------------------------ */

  function collectConfigFromForm() {
    const zones = ZONE_IDS.map((id) => {
      const slaInput = document.getElementById('p106ZoneSla_' + id);
      const rateInput = document.getElementById('p106ZoneRate_' + id);
      return {
        id,
        slaDays: Number(slaInput ? slaInput.value : 1),
        baseRate: Number(rateInput ? rateInput.value : 0)
      };
    });
    return cloneConfig({
      zones,
      freeShippingThreshold: Number((document.getElementById('p106FreeThreshold') || {}).value),
      originPincode: String((document.getElementById('p106OriginPin') || {}).value || ''),
      codFee: Number((document.getElementById('p106CodFee') || {}).value),
      codEnabled: Boolean((document.getElementById('p106CodEnabled') || {}).checked),
      updatedAt: new Date().toISOString()
    });
  }

  function validateConfig(config) {
    for (const zone of config.zones) {
      if (!Number.isInteger(zone.slaDays) || zone.slaDays < 1 || zone.slaDays > 14) {
        return t('p106_err_sla', 'SLA days must be between 1 and 14.');
      }
      if (!Number.isFinite(zone.baseRate) || zone.baseRate < 0 || zone.baseRate > 10000) {
        return t('p106_err_rate', 'Base rate must be between 0 and 10000 INR.');
      }
    }
    if (!Number.isFinite(config.freeShippingThreshold) || config.freeShippingThreshold < 0) {
      return t('p106_err_threshold', 'Free shipping threshold must be 0 or more.');
    }
    if (!isValidPincode(config.originPincode)) {
      return t('p106_err_origin_pin', 'Origin PIN code must be a valid 6-digit Indian PIN code.');
    }
    if (!Number.isFinite(config.codFee) || config.codFee < 0 || config.codFee > 500) {
      return t('p106_err_cod_fee', 'COD fee must be between 0 and 500 INR.');
    }
    return '';
  }

  async function saveConfig() {
    const candidate = collectConfigFromForm();
    const error = validateConfig(candidate);
    if (error) {
      showToast(error, true);
      return;
    }
    if (!readSessionToken()) {
      state.config = candidate;
      saveLocalConfig(candidate);
      showToast(t('p106_saved_local', 'Saved locally. Backend sync is unavailable right now.'), false);
      renderConfigForm();
      renderKpis();
      return;
    }
    try {
      const response = await apiRequest('/admin/logistics/config', {
        method: 'PUT',
        body: candidate
      });
      state.config = cloneConfig(response.config || candidate);
      showToast(t('p106_saved', 'Logistics configuration saved.'), false);
    } catch (err) {
      state.config = candidate;
      saveLocalConfig(candidate);
      showToast(t('p106_saved_local', 'Saved locally. Backend sync is unavailable right now.'), false);
    }
    renderConfigForm();
    renderKpis();
  }

  async function runSimulator() {
    const payload = {
      pincode: String((document.getElementById('p106SimPincode') || {}).value || ''),
      originPincode: String((document.getElementById('p106SimOrigin') || {}).value || state.config.originPincode),
      weightKg: Number((document.getElementById('p106SimWeight') || {}).value || 1),
      orderValue: Number((document.getElementById('p106SimOrderValue') || {}).value || 0),
      paymentMethod: String((document.getElementById('p106SimPayment') || {}).value || 'prepaid')
    };
    let quote;
    if (!readSessionToken()) {
      quote = calculateLocalQuote(state.config, payload);
      renderSimResult(quote);
      return;
    }
    try {
      quote = await apiRequest('/admin/logistics/simulate', { method: 'POST', body: payload });
    } catch (err) {
      quote = calculateLocalQuote(state.config, payload);
    }
    renderSimResult(quote);
  }

  async function advanceSeller(id, targetStatus) {
    const seller = state.sellers.find((item) => item.id === id);
    if (!seller) return;
    const select = document.querySelector('[data-tier-select="' + id + '"]');
    const commissionTier = select ? select.value : (seller.commissionTier || 'standard');
    let updated = null;
    if (readSessionToken()) {
      try {
        const response = await apiRequest('/admin/logistics/sellers/' + encodeURIComponent(id) + '/lifecycle', {
          method: 'POST',
          body: { status: targetStatus, commissionTier }
        });
        updated = response.application || null;
      } catch (err) {
        updated = null;
      }
    }
    if (!updated) {
      const next = Object.assign({}, seller, {
        status: targetStatus,
        commissionTier,
        lifecycle: (Array.isArray(seller.lifecycle) ? seller.lifecycle : [seller.status]).concat(targetStatus),
        updatedAt: new Date().toISOString()
      });
      updated = next;
      showToast(t('p106_saved_local', 'Saved locally. Backend sync is unavailable right now.'), false);
    }
    state.sellers = state.sellers.map((item) => (item.id === id ? Object.assign({}, item, updated) : item));
    saveLocalSellers(state.sellers);
    if (targetStatus === 'verified') {
      showToast(t('p106_approved_toast', 'Seller KYC verified.'), false);
    } else if (targetStatus === 'active_partner') {
      showToast(t('p106_activated_toast', 'Seller activated as Active Partner.'), false);
    } else if (targetStatus === 'rejected') {
      showToast(t('p106_rejected_toast', 'Seller application rejected.'), false);
    }
    renderSellers();
    renderKpis();
  }

  async function loadData() {
    if (!readSessionToken()) {
      state.config = loadLocalConfig();
      state.sellers = loadLocalSellers();
      renderConfigForm();
      renderKpis();
      renderSellers();
      return;
    }
    try {
      const [configResponse, sellersResponse] = await Promise.all([
        apiRequest('/admin/logistics/config', { method: 'GET' }),
        apiRequest('/admin/logistics/sellers', { method: 'GET' })
      ]);
      if (configResponse && configResponse.config) state.config = cloneConfig(configResponse.config);
      if (sellersResponse && Array.isArray(sellersResponse.sellers) && sellersResponse.sellers.length) {
        state.sellers = sellersResponse.sellers;
        saveLocalSellers(state.sellers);
      }
    } catch (err) {
      state.config = loadLocalConfig();
      state.sellers = loadLocalSellers();
    }
    renderConfigForm();
    renderKpis();
    renderSellers();
  }

  function bindEvents() {
    const refreshBtn = document.getElementById('p106RefreshBtn');
    if (refreshBtn) refreshBtn.addEventListener('click', loadData);
    const saveBtn = document.getElementById('p106SaveConfigBtn');
    if (saveBtn) saveBtn.addEventListener('click', saveConfig);
    const saveTopBtn = document.getElementById('p106SaveConfigTopBtn');
    if (saveTopBtn) saveTopBtn.addEventListener('click', saveConfig);
    const runBtn = document.getElementById('p106RunSimBtn');
    if (runBtn) runBtn.addEventListener('click', runSimulator);
    const tbody = document.getElementById('p106SellersBody');
    if (tbody) {
      tbody.addEventListener('click', (event) => {
        const button = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
        if (!button || button.disabled) return;
        const id = button.getAttribute('data-id');
        const action = button.getAttribute('data-action');
        const map = { verify: 'verified', activate: 'active_partner', reject: 'rejected' };
        if (id && map[action]) advanceSeller(id, map[action]);
      });
    }
  }

  function init() {
    if (window.EM_ADMIN && typeof window.EM_ADMIN.renderTopbar === 'function') {
      window.EM_ADMIN.renderTopbar('logistics');
    }
    state.config = loadLocalConfig();
    state.sellers = loadLocalSellers();
    bindEvents();
    renderConfigForm();
    renderKpis();
    renderSellers();
    loadData();
  }

  window.EMLogisticsAdmin = {
    DEFAULT_CONFIG,
    TIERS,
    inferZoneFromPincode,
    isValidPincode,
    validateGstin,
    validatePan,
    validateIfsc,
    calculateLocalQuote,
    statusLabel,
    tierLabel,
    saveConfig,
    runSimulator,
    advanceSeller,
    loadData,
    reloadLocal: function () {
      state.config = loadLocalConfig();
      state.sellers = loadLocalSellers();
      renderConfigForm();
      renderKpis();
      renderSellers();
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
