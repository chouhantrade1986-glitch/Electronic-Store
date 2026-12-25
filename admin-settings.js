/**
 * ElectroMart Seller Central - Store Settings Controller
 * (Phase 12 shipping/PIN tools + Phase 95 promo coupon & banner managers)
 *
 * Coupon and storefront banner management is wired to the 2FA-gated admin
 * endpoints:
 *   GET/POST/PATCH/DELETE  /api/admin/coupons[/:code]
 *   GET/POST/PATCH/DELETE  /api/admin/banners[/:id]
 * with localStorage persistence as an offline fallback. An
 * ADMIN_2FA_SESSION_REQUIRED response shows the locked notice and never
 * mutates data silently.
 */

(function () {
  'use strict';

  const SETTINGS_KEY = 'electromart_store_settings_v1';
  const COUPONS_KEY = 'electromart_promo_coupons_v1';
  const BANNERS_KEY = 'electromart_promo_banners_v1';
  const AUTH_KEY = 'electromart_auth_v1';
  const COUPON_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,23}$/;

  const DEFAULT_SETTINGS = {
    freeShippingThreshold: 499,
    standardShippingFee: 40,
    expressShippingFee: 99,
    returnWindowDays: 7,
    codEnabled: true,
    codMaxAmount: 50000,
    autoApplyEnabled: false,
    autoApplyCoupon: '',
    stackingEnabled: true,
    campaigns: {
      ELECTRO10: { enabled: true },
      FESTIVE500: { enabled: true },
      FREESHIP: { enabled: true }
    }
  };

  let settings = Object.assign({}, DEFAULT_SETTINGS);
  let coupons = [];
  let banners = [];
  let listenersBound = false;
  const locked = { coupons: false, banners: false };

  function translate(key, fallback) {
    try {
      const lang = String(
        localStorage.getItem('electromart_lang_v1') ||
        localStorage.getItem('electromart_lang') ||
        'en'
      ).toLowerCase();
      const sets = [window.EM_TRANSLATIONS, window.TRANSLATIONS];
      for (const set of sets) {
        if (set && set[lang] && typeof set[lang][key] === 'string' && set[lang][key]) return set[lang][key];
        if (set && set.en && typeof set.en[key] === 'string' && set.en[key]) return set.en[key];
      }
    } catch (error) {}
    return fallback || key;
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function roundCurrency(value) {
    return Number((Number(value) + Number.EPSILON).toFixed(2));
  }

  function apiBaseUrl() {
    const configured = String(
      (window.EM_ADMIN && window.EM_ADMIN.API_BASE_URL) ||
      (window.__ELECTROMART_CONFIG__ && window.__ELECTROMART_CONFIG__.apiBaseUrl) ||
      '/api'
    ).replace(/\/+$/, '');
    return configured || '/api';
  }

  function readSessionToken() {
    try {
      const raw = localStorage.getItem(AUTH_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.token) return String(parsed.token);
      }
    } catch (error) {}
    if (window.EM_ADMIN && typeof window.EM_ADMIN.getSession === 'function') {
      try {
        const session = window.EM_ADMIN.getSession();
        if (session && session.token) return String(session.token);
      } catch (error) {}
    }
    return '';
  }

  function formatMoney(value) {
    if (window.EMCurrency && typeof window.EMCurrency.format === 'function') {
      return window.EMCurrency.format(Number(value) || 0, { maximumFractionDigits: 0 });
    }
    if (window.EM_ADMIN && typeof window.EM_ADMIN.formatCurrency === 'function') {
      return window.EM_ADMIN.formatCurrency(value);
    }
    const amount = Number(value) || 0;
    try {
      return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);
    } catch (error) {
      return '₹' + Math.round(amount);
    }
  }

  function notify(message, type) {
    if (window.EM_ADMIN && typeof window.EM_ADMIN.showToast === 'function') {
      window.EM_ADMIN.showToast(message, type || 'info');
    }
  }

  function audit(action, target, summary) {
    if (window.EM_ADMIN && typeof window.EM_ADMIN.recordAudit === 'function') {
      window.EM_ADMIN.recordAudit(action, 'general', target, summary);
    }
  }

  function setMeta(id, text) {
    const el = document.getElementById(id);
    if (!el) return;
    el.removeAttribute('data-i18n');
    el.textContent = text;
  }

  function setLocked(scope, isLocked) {
    locked[scope] = Boolean(isLocked);
    const el = document.getElementById(scope === 'coupons' ? 'couponManagerLocked' : 'bannerManagerLocked');
    if (el) el.hidden = !isLocked;
  }

  function isTwoFactorLocked(responseStatus, payload) {
    return responseStatus === 403 && (
      !payload || payload.code === 'ADMIN_2FA_SESSION_REQUIRED' || payload.code === 'ADMIN_2FA_REQUIRED'
    );
  }

  /* ------------------------------------------------------------------------
     Local persistence & normalization
     ------------------------------------------------------------------------ */
  function normalizeCampaignMap(rawCampaigns) {
    const defaults = DEFAULT_SETTINGS.campaigns;
    const result = {};
    Object.keys(defaults).forEach((code) => {
      let entry = null;
      if (Array.isArray(rawCampaigns)) {
        entry = rawCampaigns.find((item) => item && String(item.code || '').toUpperCase() === code);
      } else if (rawCampaigns && typeof rawCampaigns === 'object') {
        entry = rawCampaigns[code];
      }
      const enabled = typeof entry === 'boolean'
        ? entry
        : entry && typeof entry === 'object' && entry.enabled !== undefined
          ? entry.enabled !== false
          : true;
      result[code] = { enabled };
    });
    return result;
  }

  function normalizeStorePolicySettings(input) {
    const src = input && typeof input === 'object' ? input : {};
    const merged = Object.assign({}, DEFAULT_SETTINGS, src);
    const boolOr = (value, fallback) => {
      if (value === true || value === 'true') return true;
      if (value === false || value === 'false') return false;
      return fallback;
    };
    const numOr = (value, fallback) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : fallback;
    };
    return {
      freeShippingThreshold: Math.max(0, numOr(merged.freeShippingThreshold, DEFAULT_SETTINGS.freeShippingThreshold)),
      standardShippingFee: Math.max(0, numOr(merged.standardShippingFee, DEFAULT_SETTINGS.standardShippingFee)),
      expressShippingFee: Math.max(0, numOr(merged.expressShippingFee, DEFAULT_SETTINGS.expressShippingFee)),
      returnWindowDays: Math.max(1, Math.floor(numOr(merged.returnWindowDays, DEFAULT_SETTINGS.returnWindowDays))),
      codEnabled: boolOr(merged.codEnabled, DEFAULT_SETTINGS.codEnabled),
      codMaxAmount: Math.max(0, numOr(merged.codMaxAmount, DEFAULT_SETTINGS.codMaxAmount)),
      autoApplyEnabled: boolOr(merged.autoApplyEnabled, DEFAULT_SETTINGS.autoApplyEnabled),
      autoApplyCoupon: String(merged.autoApplyCoupon || '').trim().toUpperCase(),
      stackingEnabled: boolOr(merged.stackingEnabled, DEFAULT_SETTINGS.stackingEnabled),
      campaigns: normalizeCampaignMap(merged.campaigns)
    };
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          settings = normalizeStorePolicySettings(parsed);
          return;
        }
      }
    } catch (error) {}
    settings = normalizeStorePolicySettings(DEFAULT_SETTINGS);
  }

  function persistSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (error) {}
  }

  function buildLegacyCoupons() {
    return [
      normalizeCoupon({ code: 'ELECTRO10', discountType: 'percent', discountValue: 10, minOrderAmount: 999, maxDiscountCap: 500, label: '10% off up to ₹500' }),
      normalizeCoupon({ code: 'FESTIVE500', discountType: 'flat', discountValue: 500, minOrderAmount: 4999, label: '₹500 flat off' }),
      normalizeCoupon({ code: 'FREESHIP', discountType: 'shipping', discountValue: 0, minOrderAmount: 0, label: 'Free Delivery' })
    ];
  }

  function loadLocalCoupons() {
    try {
      const raw = localStorage.getItem(COUPONS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) return parsed.map(normalizeCoupon).filter((item) => item.code);
        if (Array.isArray(parsed) && parsed.length === 0) return [];
      }
    } catch (error) {}
    return buildLegacyCoupons();
  }

  function persistCoupons() {
    try {
      localStorage.setItem(COUPONS_KEY, JSON.stringify(coupons));
    } catch (error) {}
  }

  function loadLocalBanners() {
    try {
      const raw = localStorage.getItem(BANNERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.map(normalizeBanner).filter((item) => item.title);
      }
    } catch (error) {}
    return [];
  }

  function persistBanners() {
    try {
      localStorage.setItem(BANNERS_KEY, JSON.stringify(banners));
    } catch (error) {}
  }

  function parseLegacyDiscount(rawDiscount, rawType, rawValue) {
    let discountType = String(rawType || '').trim().toLowerCase();
    let discountValue = Number(rawValue);
    const text = String(rawDiscount || '').trim();
    if (!discountType) {
      if (/free\s*(delivery|shipping)/i.test(text)) {
        discountType = 'shipping';
        discountValue = 0;
      } else if (/%/.test(text)) {
        discountType = 'percent';
        const m = text.match(/([\d.]+)/);
        discountValue = m ? Number(m[1]) : 0;
      } else {
        discountType = 'flat';
        const m = text.match(/([\d.]+)/);
        discountValue = m ? Number(m[1]) : (Number.isFinite(discountValue) ? discountValue : 0);
      }
    }
    if (!['percent', 'flat', 'shipping'].includes(discountType)) discountType = 'flat';
    if (!Number.isFinite(discountValue) || discountValue < 0) discountValue = 0;
    return { discountType, discountValue };
  }

  function normalizeCoupon(input) {
    const src = input && typeof input === 'object' ? input : {};
    const code = String(src.code || src.couponCode || '').trim().toUpperCase().replace(/\s+/g, '');
    const parsed = parseLegacyDiscount(src.discount, src.discountType || src.type, src.discountValue !== undefined ? src.discountValue : src.value);
    const discountType = parsed.discountType;
    const discountValue = roundCurrency(parsed.discountValue);

    let minOrderAmount = Number(
      src.minOrderAmount !== undefined ? src.minOrderAmount :
      (src.minOrder !== undefined ? src.minOrder : src.minSubtotal)
    );
    if (!Number.isFinite(minOrderAmount) || minOrderAmount < 0) minOrderAmount = 0;

    let maxDiscountCap = src.maxDiscountCap !== undefined ? src.maxDiscountCap : src.maxDiscount;
    if (maxDiscountCap === null || maxDiscountCap === undefined || maxDiscountCap === '') {
      maxDiscountCap = null;
    } else {
      const cap = Number(maxDiscountCap);
      maxDiscountCap = Number.isFinite(cap) && cap > 0 ? roundCurrency(cap) : null;
    }

    const expiresAt = src.expiresAt ? String(src.expiresAt) : null;
    const usageLimit = src.usageLimit === null || src.usageLimit === undefined || src.usageLimit === ''
      ? null
      : Math.max(1, Math.floor(Number(src.usageLimit) || 1));

    const fallbackLabel = discountType === 'percent'
      ? `${discountValue}% off${maxDiscountCap ? ' up to ' + formatMoney(maxDiscountCap) : ''}`
      : discountType === 'shipping'
        ? translate('p95_free_delivery', 'Free Delivery')
        : `${formatMoney(discountValue)} off`;

    const normalizeList = (value) => {
      if (Array.isArray(value)) {
        return value.map((item) => String(item || '').trim()).filter(Boolean);
      }
      return String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
    };
    const rawTargeting = src.targeting && typeof src.targeting === 'object' && !Array.isArray(src.targeting)
      ? src.targeting
      : {};
    const rawPriority = Number(src.priority);
    const stackGroup = String(src.stackGroup || 'general').trim().toLowerCase() || 'general';

    return {
      id: String(src.id || code),
      code,
      discountType,
      discountValue,
      minOrderAmount: roundCurrency(minOrderAmount),
      maxDiscountCap,
      expiresAt,
      usageLimit,
      usedCount: Math.max(0, Math.floor(Number(src.usedCount) || 0)),
      active: src.active !== false,
      label: String(src.label || src.discount || fallbackLabel).trim(),
      source: String(src.source || 'seller-central'),
      stackable: src.stackable !== false,
      stackGroup,
      exclusive: src.exclusive === true,
      autoApply: src.autoApply === true,
      priority: Number.isFinite(rawPriority) ? rawPriority : 0,
      targeting: {
        categories: normalizeList(rawTargeting.categories),
        brands: normalizeList(rawTargeting.brands),
        productIds: normalizeList(rawTargeting.productIds),
        paymentMethods: normalizeList(rawTargeting.paymentMethods).map((item) => item.toLowerCase()),
        firstOrderOnly: rawTargeting.firstOrderOnly === true
      }
    };
  }

  function normalizeBanner(input) {
    const src = input && typeof input === 'object' ? input : {};
    return {
      id: String(src.id || ''),
      title: String(src.title || '').trim(),
      subtitle: String(src.subtitle || '').trim(),
      badge: String(src.badge || '').trim(),
      ctaLabel: String(src.ctaLabel || '').trim(),
      ctaLink: String(src.ctaLink || 'products.html').trim() || 'products.html',
      active: src.active !== false,
      createdAt: src.createdAt || null,
      updatedAt: src.updatedAt || null
    };
  }

  function isSafeBannerLink(value) {
    const raw = String(value || '').replace(/[\u0000-\u001f\u007f]+/g, '').trim();
    if (!raw) return true;
    if (raw.length > 500) return false;
    if (/[\s"'<>`\\]/.test(raw)) return false;
    if (raw.startsWith('//')) return false;
    const schemeMatch = raw.match(/^([a-z][a-z0-9+.-]*):/i);
    if (schemeMatch) {
      const scheme = schemeMatch[1].toLowerCase();
      return scheme === 'http' || scheme === 'https';
    }
    return /^(?:\.{0,2}\/|\?|#|[a-z0-9][a-z0-9._~!$&'()*+,;=:@%-]*\.html(?:[?#].*)?$)/i.test(raw);
  }

  /* ------------------------------------------------------------------------
     API helpers
     ------------------------------------------------------------------------ */
  async function apiRequest(path, options) {
    const token = readSessionToken();
    const opts = options || {};
    const response = await window.fetch(apiBaseUrl() + path, {
      method: opts.method || 'GET',
      headers: {
        Accept: 'application/json',
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {})
      },
      ...(opts.body ? { body: JSON.stringify(opts.body) } : {})
    });
    let payload = null;
    try { payload = await response.json(); } catch (error) { payload = null; }
    return { response, payload };
  }

  /* ------------------------------------------------------------------------
     Coupon manager
     ------------------------------------------------------------------------ */
  function couponDiscountLabel(coupon) {
    if (coupon.discountType === 'percent') {
      const cap = coupon.maxDiscountCap ? ` (max ${formatMoney(coupon.maxDiscountCap)})` : '';
      return `${coupon.discountValue}% OFF${cap}`;
    }
    if (coupon.discountType === 'shipping') return translate('p95_free_delivery', 'Free Delivery');
    return `${formatMoney(coupon.discountValue)} OFF`;
  }

  function formatExpiry(value) {
    if (!value) return translate('p95_no_expiry', 'No expiry');
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return translate('p95_no_expiry', 'No expiry');
    return parsed.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function renderCoupons() {
    const tbody = document.getElementById('couponsTableBody');
    if (!tbody) return;

    if (!coupons.length) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 24px;">${escapeHtml(translate('p95_coupons_empty', 'No promotional vouchers yet. Create your first coupon.'))}</td></tr>`;
      return;
    }

    tbody.innerHTML = coupons.map((coupon) => {
      const code = escapeHtml(coupon.code);
      const active = coupon.active === true;
      return `
        <tr data-coupon-code="${code}">
          <td><strong style="font-family: monospace; font-size: 0.95rem; color: #b12704;">${code}</strong></td>
          <td><span style="font-weight: 700; color: #067d62;">${escapeHtml(couponDiscountLabel(coupon))}</span></td>
          <td>${escapeHtml(formatMoney(coupon.minOrderAmount))}</td>
          <td>${coupon.maxDiscountCap ? escapeHtml(formatMoney(coupon.maxDiscountCap)) : '—'}</td>
          <td>${escapeHtml(formatExpiry(coupon.expiresAt))}</td>
          <td><span class="status-pill ${active ? 'delivered' : 'cancelled'}">${escapeHtml(active ? translate('p95_active', 'Active') : translate('p95_inactive', 'Inactive'))}</span></td>
          <td>
            <div class="em-coupon-actions">
              <button type="button" class="amz-btn-secondary edit-coupon-btn" data-code="${code}">${escapeHtml(translate('p95_edit', 'Edit'))}</button>
              <button type="button" class="amz-btn-secondary toggle-coupon-btn" data-code="${code}">${escapeHtml(active ? translate('p95_deactivate', 'Deactivate') : translate('p95_activate', 'Activate'))}</button>
              <button type="button" class="amz-btn-danger delete-coupon-btn" data-code="${code}">${escapeHtml(translate('p95_delete', 'Delete'))}</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('.edit-coupon-btn').forEach((btn) => {
      btn.addEventListener('click', () => openCouponModal(btn.dataset.code));
    });
    tbody.querySelectorAll('.toggle-coupon-btn').forEach((btn) => {
      btn.addEventListener('click', () => toggleCoupon(btn.dataset.code));
    });
    tbody.querySelectorAll('.delete-coupon-btn').forEach((btn) => {
      btn.addEventListener('click', () => deleteCoupon(btn.dataset.code));
    });
  }

  function resetCouponForm() {
    const setVal = (id, value) => { const el = document.getElementById(id); if (el) el.value = value; };
    const editCode = document.getElementById('editCouponCode');
    if (editCode) editCode.value = '';
    setVal('newCouponCode', '');
    const codeInput = document.getElementById('newCouponCode');
    if (codeInput) codeInput.disabled = false;
    setVal('newCouponDiscountType', 'percent');
    setVal('newCouponDiscount', '');
    setVal('newCouponMinOrder', '');
    setVal('newCouponMaxCap', '');
    setVal('newCouponExpiresAt', '');
    setVal('newCouponUsageLimit', '');
    const active = document.getElementById('newCouponActive');
    if (active) active.checked = true;
    const setChecked = (id, value) => { const el = document.getElementById(id); if (el && el.tagName === 'INPUT') el.checked = Boolean(value); };
    setChecked('newCouponStackable', false);
    setVal('newCouponStackGroup', 'general');
    setVal('newCouponPriority', '0');
    setChecked('newCouponExclusive', false);
    setChecked('newCouponAutoApply', false);
    setVal('newCouponCategories', '');
    setVal('newCouponBrands', '');
    setVal('newCouponProductIds', '');
    setVal('newCouponPaymentMethods', '');
    setChecked('newCouponFirstOrderOnly', false);
    const title = document.getElementById('couponModalTitle');
    if (title) title.textContent = translate('p95_coupon_modal_title', 'Create Promotional Voucher');
    const saveBtn = document.getElementById('saveCouponBtn');
    if (saveBtn) saveBtn.textContent = translate('p95_coupon_save', 'Create Coupon');
  }

  function openCouponModal(code) {
    const modal = document.getElementById('addCouponModal');
    resetCouponForm();
    if (code) {
      const coupon = coupons.find((item) => item.code === String(code).toUpperCase());
      if (coupon) {
        const setVal = (id, value) => { const el = document.getElementById(id); if (el) el.value = value; };
        const editCode = document.getElementById('editCouponCode');
        if (editCode) editCode.value = coupon.code;
        setVal('newCouponCode', coupon.code);
        const codeInput = document.getElementById('newCouponCode');
        if (codeInput) codeInput.disabled = true;
        setVal('newCouponDiscountType', coupon.discountType === 'shipping' ? 'flat' : coupon.discountType);
        setVal('newCouponDiscount', coupon.discountValue);
        setVal('newCouponMinOrder', coupon.minOrderAmount);
        setVal('newCouponMaxCap', coupon.maxDiscountCap !== null && coupon.maxDiscountCap !== undefined ? coupon.maxDiscountCap : '');
        if (coupon.expiresAt) {
          const d = new Date(coupon.expiresAt);
          if (!Number.isNaN(d.getTime())) setVal('newCouponExpiresAt', d.toISOString().slice(0, 10));
        }
        setVal('newCouponUsageLimit', coupon.usageLimit !== null && coupon.usageLimit !== undefined ? coupon.usageLimit : '');
        const active = document.getElementById('newCouponActive');
        if (active) active.checked = coupon.active === true;
        const setChecked = (id, value) => { const el = document.getElementById(id); if (el && el.tagName === 'INPUT') el.checked = Boolean(value); };
        setChecked('newCouponStackable', coupon.stackable !== false);
        setVal('newCouponStackGroup', coupon.stackGroup || 'general');
        setVal('newCouponPriority', coupon.priority !== undefined && coupon.priority !== null ? coupon.priority : 0);
        setChecked('newCouponExclusive', coupon.exclusive === true);
        setChecked('newCouponAutoApply', coupon.autoApply === true);
        const targeting = coupon.targeting && typeof coupon.targeting === 'object' ? coupon.targeting : {};
        setVal('newCouponCategories', Array.isArray(targeting.categories) ? targeting.categories.join(',') : '');
        setVal('newCouponBrands', Array.isArray(targeting.brands) ? targeting.brands.join(',') : '');
        setVal('newCouponProductIds', Array.isArray(targeting.productIds) ? targeting.productIds.join(',') : '');
        setVal('newCouponPaymentMethods', Array.isArray(targeting.paymentMethods) ? targeting.paymentMethods.join(',') : '');
        setChecked('newCouponFirstOrderOnly', targeting.firstOrderOnly === true);
        const title = document.getElementById('couponModalTitle');
        if (title) title.textContent = translate('p95_coupon_edit_title', 'Edit Promotional Voucher');
        const saveBtn = document.getElementById('saveCouponBtn');
        if (saveBtn) saveBtn.textContent = translate('p95_save_changes', 'Save Changes');
      }
    }
    if (modal) modal.hidden = false;
  }

  function closeCouponModal() {
    const modal = document.getElementById('addCouponModal');
    if (modal) modal.hidden = true;
  }

  function readCouponForm() {
    const val = (id) => {
      const el = document.getElementById(id);
      return el ? String(el.value || '').trim() : '';
    };
    const editCode = val('editCouponCode');
    const code = val('newCouponCode').toUpperCase();
    const discountType = val('newCouponDiscountType') || 'percent';
    const discountRaw = val('newCouponDiscount');
    const minRaw = val('newCouponMinOrder');
    const capRaw = val('newCouponMaxCap');
    const expiryRaw = val('newCouponExpiresAt');
    const limitRaw = val('newCouponUsageLimit');
    const activeEl = document.getElementById('newCouponActive');
    const active = activeEl ? activeEl.checked === true : true;

    const errors = [];
    if (!code || !COUPON_CODE_PATTERN.test(code)) {
      errors.push(translate('p95_coupon_invalid_code', 'Coupon code must be 3-24 characters using A-Z, 0-9, _ or -.'));
    }
    if (!['percent', 'flat'].includes(discountType)) {
      errors.push(translate('p95_coupon_invalid_value', 'Discount value must be a positive number.'));
    }
    const discountValue = Number(discountRaw);
    if (discountRaw === '' || !Number.isFinite(discountValue) || discountValue <= 0) {
      errors.push(translate('p95_coupon_invalid_value', 'Discount value must be a positive number.'));
    } else if (discountType === 'percent' && discountValue > 100) {
      errors.push(translate('p95_coupon_invalid_percent', 'Percentage discount cannot exceed 100%.'));
    }
    const minOrderAmount = minRaw === '' ? 0 : Number(minRaw);
    if (!Number.isFinite(minOrderAmount) || minOrderAmount < 0) {
      errors.push(translate('p95_coupon_invalid_min_order', 'Minimum order amount must be zero or more.'));
    }
    let maxDiscountCap = null;
    if (capRaw !== '') {
      const cap = Number(capRaw);
      if (!Number.isFinite(cap) || cap <= 0) {
        errors.push(translate('p95_coupon_invalid_cap', 'Maximum discount cap must be a positive amount.'));
      } else {
        maxDiscountCap = roundCurrency(cap);
      }
    }
    let expiresAt = null;
    if (expiryRaw !== '') {
      const datePart = /^\d{4}-\d{2}-\d{2}$/.test(expiryRaw) ? expiryRaw + 'T23:59:59.000Z' : expiryRaw;
      const parsed = new Date(datePart);
      if (Number.isNaN(parsed.getTime())) {
        errors.push(translate('p95_coupon_invalid_expiry', 'Expiry must be a valid date.'));
      } else {
        expiresAt = parsed.toISOString();
      }
    }
    let usageLimit = null;
    if (limitRaw !== '') {
      const limit = Number(limitRaw);
      if (!Number.isFinite(limit) || limit < 1 || Math.floor(limit) !== limit) {
        errors.push(translate('p95_coupon_invalid_limit', 'Usage limit must be a positive whole number.'));
      } else {
        usageLimit = limit;
      }
    }

    const payload = {
      code,
      discountType,
      discountValue: roundCurrency(discountValue),
      minOrderAmount: roundCurrency(minOrderAmount),
      maxDiscountCap,
      expiresAt,
      usageLimit,
      active,
      label: discountType === 'percent'
        ? `${roundCurrency(discountValue)}% off${maxDiscountCap ? ' up to ' + formatMoney(maxDiscountCap) : ''}`
        : `${formatMoney(discountValue)} off`
    };

    /* Phase 109: advanced stacking/targeting controls are attached only when
       the real form controls exist, so legacy servers/tests keep the exact
       9-key voucher payload. */
    const isRealControl = (id) => {
      const el = document.getElementById(id);
      return Boolean(el && typeof el.tagName === 'string' && ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName));
    };
    const splitList = (raw) => String(raw || '').split(',').map((item) => item.trim()).filter(Boolean);
    if (isRealControl('newCouponStackable')) {
      const stackableEl = document.getElementById('newCouponStackable');
      payload.stackable = Boolean(stackableEl && stackableEl.checked === true);
    }
    if (isRealControl('newCouponStackGroup')) {
      payload.stackGroup = val('newCouponStackGroup').toLowerCase() || 'general';
    }
    if (isRealControl('newCouponPriority')) {
      const priorityRaw = val('newCouponPriority');
      const priority = priorityRaw === '' ? 0 : Number(priorityRaw);
      if (!Number.isFinite(priority)) {
        errors.push(translate('p109_coupon_priority_invalid', 'Priority must be a number.'));
      } else {
        payload.priority = priority;
      }
    }
    if (isRealControl('newCouponExclusive')) {
      const exclusiveEl = document.getElementById('newCouponExclusive');
      payload.exclusive = Boolean(exclusiveEl && exclusiveEl.checked === true);
    }
    if (isRealControl('newCouponAutoApply')) {
      const autoApplyEl = document.getElementById('newCouponAutoApply');
      payload.autoApply = Boolean(autoApplyEl && autoApplyEl.checked === true);
    }
    if (isRealControl('newCouponCategories') || isRealControl('newCouponBrands')
      || isRealControl('newCouponProductIds') || isRealControl('newCouponPaymentMethods')
      || isRealControl('newCouponFirstOrderOnly')) {
      const firstOrderEl = document.getElementById('newCouponFirstOrderOnly');
      payload.targeting = {
        categories: splitList(val('newCouponCategories')),
        brands: splitList(val('newCouponBrands')),
        productIds: splitList(val('newCouponProductIds')),
        paymentMethods: splitList(val('newCouponPaymentMethods')).map((item) => item.toLowerCase()),
        firstOrderOnly: Boolean(firstOrderEl && firstOrderEl.checked === true)
      };
    }
    return { ok: errors.length === 0, errors, editCode, payload };
  }

  async function saveCoupon() {
    const form = readCouponForm();
    if (!form.ok) {
      notify(form.errors[0], 'error');
      return { ok: false, errors: form.errors };
    }
    const saveBtn = document.getElementById('saveCouponBtn');
    if (saveBtn) saveBtn.disabled = true;
    const editing = Boolean(form.editCode);
    const payload = form.payload;
    const extraCouponFields = {};
    ['stackable', 'stackGroup', 'exclusive', 'autoApply', 'priority', 'targeting'].forEach((field) => {
      if (payload[field] !== undefined) extraCouponFields[field] = payload[field];
    });
    try {
      const { response, payload: body } = editing
        ? await apiRequest('/admin/coupons/' + encodeURIComponent(form.editCode), {
            method: 'PATCH',
            body: {
              discountType: payload.discountType,
              discountValue: payload.discountValue,
              minOrderAmount: payload.minOrderAmount,
              maxDiscountCap: payload.maxDiscountCap,
              expiresAt: payload.expiresAt,
              usageLimit: payload.usageLimit,
              active: payload.active,
              label: payload.label,
              ...extraCouponFields
            }
          })
        : await apiRequest('/admin/coupons', { method: 'POST', body: payload });

      if (!response.ok) {
        if (isTwoFactorLocked(response.status, body)) {
          setLocked('coupons', true);
          notify(translate('p95_locked_2fa', 'Sign in with your 6-digit code to unlock this management action.'), 'error');
          return { ok: false, locked: true };
        }
        const message = (body && (body.message || (Array.isArray(body.errors) && body.errors[0]))) ||
          translate('p95_coupon_save_failed', 'Unable to save this coupon.');
        notify(message, 'error');
        return { ok: false, message };
      }

      const saved = normalizeCoupon((body && body.coupon) || payload);
      const idx = coupons.findIndex((item) => item.code === saved.code);
      if (idx >= 0) coupons[idx] = saved;
      else coupons.unshift(saved);
      persistCoupons();
      setLocked('coupons', false);
      audit(
        editing ? 'COUPON_UPDATE' : 'COUPON_CREATE',
        saved.code,
        `${editing ? 'Updated' : 'Created'} coupon ${saved.code} (${couponDiscountLabel(saved)}).`
      );
      notify(
        editing
          ? translate('p95_coupon_updated', 'Coupon updated successfully.')
          : translate('p95_coupon_created', 'Coupon created successfully.'),
        'success'
      );
      closeCouponModal();
      renderCoupons();
      setMeta('couponManagerMeta', `${coupons.length} ${translate('p95_coupons_count', 'coupons configured')}`);
      return { ok: true, coupon: saved };
    } catch (error) {
      // Offline fallback keeps the local admin/coupon mirror usable.
      if (editing) {
        const idx = coupons.findIndex((item) => item.code === form.editCode);
        if (idx >= 0) {
          coupons[idx] = normalizeCoupon({
            ...coupons[idx],
            discountType: payload.discountType,
            discountValue: payload.discountValue,
            minOrderAmount: payload.minOrderAmount,
            maxDiscountCap: payload.maxDiscountCap,
            expiresAt: payload.expiresAt,
            usageLimit: payload.usageLimit,
            active: payload.active,
            label: payload.label,
            ...extraCouponFields
          });
        }
      } else {
        coupons = [normalizeCoupon(payload), ...coupons.filter((item) => item.code !== payload.code)];
      }
      persistCoupons();
      audit(
        editing ? 'COUPON_UPDATE' : 'COUPON_CREATE',
        payload.code,
        `${editing ? 'Updated' : 'Created'} coupon ${payload.code} locally (offline).`
      );
      notify(translate('p95_coupon_created', 'Coupon created successfully.'), 'success');
      closeCouponModal();
      renderCoupons();
      setMeta('couponManagerMeta', `${coupons.length} ${translate('p95_coupons_count', 'coupons configured')} (${translate('p95_offline_mode', 'offline mode')})`);
      return { ok: true, coupon: normalizeCoupon(payload), offline: true };
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async function toggleCoupon(code) {
    const target = String(code || '').toUpperCase();
    const coupon = coupons.find((item) => item.code === target);
    if (!coupon) return { ok: false };
    const nextActive = !coupon.active;
    try {
      const { response, payload: body } = await apiRequest('/admin/coupons/' + encodeURIComponent(target), {
        method: 'PATCH',
        body: { active: nextActive }
      });
      if (!response.ok) {
        if (isTwoFactorLocked(response.status, body)) {
          setLocked('coupons', true);
          notify(translate('p95_locked_2fa', 'Sign in with your 6-digit code to unlock this management action.'), 'error');
          return { ok: false, locked: true };
        }
        notify((body && body.message) || translate('p95_coupon_save_failed', 'Unable to update this coupon.'), 'error');
        return { ok: false };
      }
      const saved = normalizeCoupon((body && body.coupon) || { ...coupon, active: nextActive });
      const idx = coupons.findIndex((item) => item.code === target);
      if (idx >= 0) coupons[idx] = saved;
      persistCoupons();
      audit('COUPON_UPDATE', target, `Set coupon ${target} active=${saved.active}.`);
      notify(saved.active
        ? translate('p95_coupon_activated', 'Coupon activated successfully.')
        : translate('p95_coupon_deactivated', 'Coupon deactivated successfully.'), 'success');
      renderCoupons();
      return { ok: true, coupon: saved };
    } catch (error) {
      coupon.active = nextActive;
      persistCoupons();
      audit('COUPON_UPDATE', target, `Set coupon ${target} active=${nextActive} locally (offline).`);
      renderCoupons();
      return { ok: true, coupon, offline: true };
    }
  }

  async function deleteCoupon(code) {
    const target = String(code || '').toUpperCase();
    if (!target) return { ok: false };
    try {
      const { response, payload: body } = await apiRequest('/admin/coupons/' + encodeURIComponent(target), { method: 'DELETE' });
      if (!response.ok && response.status !== 404) {
        if (isTwoFactorLocked(response.status, body)) {
          setLocked('coupons', true);
          notify(translate('p95_locked_2fa', 'Sign in with your 6-digit code to unlock this management action.'), 'error');
          return { ok: false, locked: true };
        }
        notify((body && body.message) || translate('p95_coupon_delete_failed', 'Unable to delete this coupon.'), 'error');
        return { ok: false };
      }
      coupons = coupons.filter((item) => item.code !== target);
      persistCoupons();
      audit('COUPON_DELETE', target, `Deleted coupon ${target}.`);
      notify(translate('p95_coupon_deleted', 'Coupon deleted successfully.'), 'info');
      renderCoupons();
      setMeta('couponManagerMeta', `${coupons.length} ${translate('p95_coupons_count', 'coupons configured')}`);
      return { ok: true };
    } catch (error) {
      coupons = coupons.filter((item) => item.code !== target);
      persistCoupons();
      audit('COUPON_DELETE', target, `Deleted coupon ${target} locally (offline).`);
      notify(translate('p95_coupon_deleted', 'Coupon deleted successfully.'), 'info');
      renderCoupons();
      return { ok: true, offline: true };
    }
  }

  async function loadCoupons() {
    setMeta('couponManagerMeta', translate('p95_loading', 'Loading promo coupons.'));
    try {
      const { response, payload } = await apiRequest('/admin/coupons', { method: 'GET' });
      if (!response.ok) {
        if (isTwoFactorLocked(response.status, payload)) setLocked('coupons', true);
        else setLocked('coupons', false);
        coupons = loadLocalCoupons();
        renderCoupons();
        setMeta('couponManagerMeta', `${coupons.length} ${translate('p95_coupons_count', 'coupons configured')} (${translate('p95_offline_mode', 'offline mode')})`);
        return coupons;
      }
      setLocked('coupons', false);
      const list = payload && Array.isArray(payload.coupons) ? payload.coupons : [];
      coupons = list.map(normalizeCoupon).filter((item) => item.code);
      persistCoupons();
      renderCoupons();
      setMeta('couponManagerMeta', `${coupons.length} ${translate('p95_coupons_count', 'coupons configured')}`);
      return coupons;
    } catch (error) {
      setLocked('coupons', false);
      coupons = loadLocalCoupons();
      renderCoupons();
      setMeta('couponManagerMeta', `${coupons.length} ${translate('p95_coupons_count', 'coupons configured')} (${translate('p95_offline_mode', 'offline mode')})`);
      return coupons;
    }
  }

  /* ------------------------------------------------------------------------
     Banner manager
     ------------------------------------------------------------------------ */
  function renderBanners() {
    const tbody = document.getElementById('bannersTableBody');
    if (!tbody) return;

    if (!banners.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 24px;">${escapeHtml(translate('p95_banners_empty', 'No storefront banners yet. Create your first campaign banner.'))}</td></tr>`;
      return;
    }

    tbody.innerHTML = banners.map((banner) => {
      const id = escapeHtml(banner.id);
      const active = banner.active === true;
      const link = banner.ctaLink || 'products.html';
      const safeLink = isSafeBannerLink(link);
      const displayedLink = safeLink
        ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" style="font-size: 0.78rem; word-break: break-all;">${escapeHtml(link)}</a>`
        : `<span style="color: var(--warn); font-size: 0.78rem;">${escapeHtml(link)}</span>`;
      return `
        <tr data-banner-id="${id}">
          <td><strong style="display: block; font-size: 0.9rem;">${escapeHtml(banner.title)}</strong><small style="color: var(--subtle); font-family: monospace;">#${id}</small></td>
          <td><span style="font-size: 0.84rem; color: var(--subtle);">${escapeHtml(banner.subtitle || '—')}</span></td>
          <td>${banner.badge ? `<span class="em-banner-badge">${escapeHtml(banner.badge)}</span>` : '—'}</td>
          <td><strong style="display: block; font-size: 0.84rem;">${escapeHtml(banner.ctaLabel || translate('p95_banner_default_cta', 'Shop Now'))}</strong>${displayedLink}</td>
          <td><span class="status-pill ${active ? 'delivered' : 'cancelled'}">${escapeHtml(active ? translate('p95_active', 'Active') : translate('p95_inactive', 'Inactive'))}</span></td>
          <td>
            <div class="em-banner-actions">
              <button type="button" class="amz-btn-secondary edit-banner-btn" data-id="${id}">${escapeHtml(translate('p95_edit', 'Edit'))}</button>
              <button type="button" class="amz-btn-secondary toggle-banner-btn" data-id="${id}">${escapeHtml(active ? translate('p95_deactivate', 'Deactivate') : translate('p95_activate', 'Activate'))}</button>
              <button type="button" class="amz-btn-danger delete-banner-btn" data-id="${id}">${escapeHtml(translate('p95_delete', 'Delete'))}</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('.edit-banner-btn').forEach((btn) => {
      btn.addEventListener('click', () => openBannerModal(btn.dataset.id));
    });
    tbody.querySelectorAll('.toggle-banner-btn').forEach((btn) => {
      btn.addEventListener('click', () => toggleBanner(btn.dataset.id));
    });
    tbody.querySelectorAll('.delete-banner-btn').forEach((btn) => {
      btn.addEventListener('click', () => deleteBanner(btn.dataset.id));
    });
  }

  function resetBannerForm() {
    const setVal = (id, value) => { const el = document.getElementById(id); if (el) el.value = value; };
    const editId = document.getElementById('editBannerId');
    if (editId) editId.value = '';
    setVal('newBannerTitle', '');
    setVal('newBannerSubtitle', '');
    setVal('newBannerBadge', '');
    setVal('newBannerCtaLabel', 'Shop Now');
    setVal('newBannerCtaLink', 'products.html');
    const active = document.getElementById('newBannerActive');
    if (active) active.checked = true;
    const title = document.getElementById('bannerModalTitle');
    if (title) title.textContent = translate('p95_banner_modal_title', 'Create Storefront Banner');
    const saveBtn = document.getElementById('saveBannerBtn');
    if (saveBtn) saveBtn.textContent = translate('p95_banner_save', 'Save Banner');
  }

  function openBannerModal(id) {
    const modal = document.getElementById('bannerModal');
    resetBannerForm();
    if (id) {
      const banner = banners.find((item) => String(item.id) === String(id));
      if (banner) {
        const setVal = (key, value) => { const el = document.getElementById(key); if (el) el.value = value; };
        const editId = document.getElementById('editBannerId');
        if (editId) editId.value = banner.id;
        setVal('newBannerTitle', banner.title);
        setVal('newBannerSubtitle', banner.subtitle);
        setVal('newBannerBadge', banner.badge);
        setVal('newBannerCtaLabel', banner.ctaLabel);
        setVal('newBannerCtaLink', banner.ctaLink);
        const active = document.getElementById('newBannerActive');
        if (active) active.checked = banner.active === true;
        const title = document.getElementById('bannerModalTitle');
        if (title) title.textContent = translate('p95_banner_edit_title', 'Edit Storefront Banner');
        const saveBtn = document.getElementById('saveBannerBtn');
        if (saveBtn) saveBtn.textContent = translate('p95_save_changes', 'Save Changes');
      }
    }
    if (modal) modal.hidden = false;
  }

  function closeBannerModal() {
    const modal = document.getElementById('bannerModal');
    if (modal) modal.hidden = true;
  }

  function readBannerForm() {
    const val = (id) => {
      const el = document.getElementById(id);
      return el ? String(el.value || '').trim() : '';
    };
    const editId = val('editBannerId');
    const title = val('newBannerTitle');
    const subtitle = val('newBannerSubtitle');
    const badge = val('newBannerBadge');
    const ctaLabel = val('newBannerCtaLabel') || translate('p95_banner_default_cta', 'Shop Now');
    const ctaLink = val('newBannerCtaLink') || 'products.html';
    const activeEl = document.getElementById('newBannerActive');
    const active = activeEl ? activeEl.checked === true : true;
    const errors = [];

    if (!title) {
      errors.push(translate('p95_banner_invalid_title', 'Banner title is required.'));
    } else if (title.length > 120) {
      errors.push(translate('p95_banner_invalid_title', 'Banner title is required.'));
    }
    if (subtitle.length > 240) {
      errors.push(translate('p95_banner_invalid_subtitle', 'Banner subtitle must be 240 characters or fewer.'));
    }
    if (badge.length > 48) {
      errors.push(translate('p95_banner_invalid_badge', 'Banner badge must be 48 characters or fewer.'));
    }
    if (ctaLabel.length > 60) {
      errors.push(translate('p95_banner_invalid_cta', 'CTA label must be 60 characters or fewer.'));
    }
    if (!isSafeBannerLink(ctaLink)) {
      errors.push(translate('p95_banner_invalid_link', 'CTA link must be an http(s) URL or a relative ElectroMart page.'));
    }

    return {
      ok: errors.length === 0,
      errors,
      editId,
      payload: { title, subtitle, badge, ctaLabel, ctaLink, active }
    };
  }

  async function saveBanner() {
    const form = readBannerForm();
    if (!form.ok) {
      notify(form.errors[0], 'error');
      return { ok: false, errors: form.errors };
    }
    const saveBtn = document.getElementById('saveBannerBtn');
    if (saveBtn) saveBtn.disabled = true;
    const editing = Boolean(form.editId);
    try {
      const { response, payload: body } = editing
        ? await apiRequest('/admin/banners/' + encodeURIComponent(form.editId), { method: 'PATCH', body: form.payload })
        : await apiRequest('/admin/banners', { method: 'POST', body: form.payload });

      if (!response.ok) {
        if (isTwoFactorLocked(response.status, body)) {
          setLocked('banners', true);
          notify(translate('p95_locked_2fa', 'Sign in with your 6-digit code to unlock this management action.'), 'error');
          return { ok: false, locked: true };
        }
        const message = (body && (body.message || (Array.isArray(body.errors) && body.errors[0]))) ||
          translate('p95_banner_save_failed', 'Unable to save this banner.');
        notify(message, 'error');
        return { ok: false, message };
      }

      const saved = normalizeBanner((body && body.banner) || form.payload);
      if (editing) {
        const idx = banners.findIndex((item) => String(item.id) === String(form.editId));
        if (idx >= 0) banners[idx] = saved;
        else banners.unshift(saved);
      } else {
        banners.unshift(saved);
      }
      persistBanners();
      setLocked('banners', false);
      audit(
        editing ? 'BANNER_UPDATE' : 'BANNER_CREATE',
        saved.id || saved.title,
        `${editing ? 'Updated' : 'Created'} storefront banner "${saved.title}" (active=${saved.active}).`
      );
      notify(
        editing
          ? translate('p95_banner_updated', 'Banner updated successfully.')
          : translate('p95_banner_created', 'Banner created successfully.'),
        'success'
      );
      closeBannerModal();
      renderBanners();
      setMeta('bannerManagerMeta', `${banners.length} ${translate('p95_banners_count', 'banners configured')}`);
      return { ok: true, banner: saved };
    } catch (error) {
      const offlineBanner = normalizeBanner({
        ...form.payload,
        id: editing ? form.editId : 'bnr_local_' + Date.now(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      if (editing) {
        const idx = banners.findIndex((item) => String(item.id) === String(form.editId));
        if (idx >= 0) banners[idx] = offlineBanner;
        else banners.unshift(offlineBanner);
      } else {
        banners.unshift(offlineBanner);
      }
      persistBanners();
      audit(
        editing ? 'BANNER_UPDATE' : 'BANNER_CREATE',
        offlineBanner.id,
        `${editing ? 'Updated' : 'Created'} storefront banner "${offlineBanner.title}" locally (offline).`
      );
      notify(translate('p95_banner_created', 'Banner created successfully.'), 'success');
      closeBannerModal();
      renderBanners();
      setMeta('bannerManagerMeta', `${banners.length} ${translate('p95_banners_count', 'banners configured')} (${translate('p95_offline_mode', 'offline mode')})`);
      return { ok: true, banner: offlineBanner, offline: true };
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async function toggleBanner(id) {
    const banner = banners.find((item) => String(item.id) === String(id));
    if (!banner) return { ok: false };
    const nextActive = !banner.active;
    try {
      const { response, payload: body } = await apiRequest('/admin/banners/' + encodeURIComponent(banner.id), {
        method: 'PATCH',
        body: { active: nextActive }
      });
      if (!response.ok) {
        if (isTwoFactorLocked(response.status, body)) {
          setLocked('banners', true);
          notify(translate('p95_locked_2fa', 'Sign in with your 6-digit code to unlock this management action.'), 'error');
          return { ok: false, locked: true };
        }
        notify((body && body.message) || translate('p95_banner_save_failed', 'Unable to update this banner.'), 'error');
        return { ok: false };
      }
      const saved = normalizeBanner((body && body.banner) || { ...banner, active: nextActive });
      const idx = banners.findIndex((item) => String(item.id) === String(banner.id));
      if (idx >= 0) banners[idx] = saved;
      persistBanners();
      audit('BANNER_UPDATE', saved.id, `Set banner "${saved.title}" active=${saved.active}.`);
      notify(saved.active
        ? translate('p95_banner_activated', 'Banner activated successfully.')
        : translate('p95_banner_deactivated', 'Banner deactivated successfully.'), 'success');
      renderBanners();
      return { ok: true, banner: saved };
    } catch (error) {
      banner.active = nextActive;
      persistBanners();
      audit('BANNER_UPDATE', banner.id, `Set banner "${banner.title}" active=${nextActive} locally (offline).`);
      renderBanners();
      return { ok: true, banner, offline: true };
    }
  }

  async function deleteBanner(id) {
    const banner = banners.find((item) => String(item.id) === String(id));
    if (!banner) return { ok: false };
    try {
      const { response, payload: body } = await apiRequest('/admin/banners/' + encodeURIComponent(banner.id), { method: 'DELETE' });
      if (!response.ok && response.status !== 404) {
        if (isTwoFactorLocked(response.status, body)) {
          setLocked('banners', true);
          notify(translate('p95_locked_2fa', 'Sign in with your 6-digit code to unlock this management action.'), 'error');
          return { ok: false, locked: true };
        }
        notify((body && body.message) || translate('p95_banner_delete_failed', 'Unable to delete this banner.'), 'error');
        return { ok: false };
      }
      banners = banners.filter((item) => String(item.id) !== String(banner.id));
      persistBanners();
      audit('BANNER_DELETE', banner.id, `Deleted storefront banner "${banner.title}".`);
      notify(translate('p95_banner_deleted', 'Banner deleted successfully.'), 'info');
      renderBanners();
      setMeta('bannerManagerMeta', `${banners.length} ${translate('p95_banners_count', 'banners configured')}`);
      return { ok: true };
    } catch (error) {
      banners = banners.filter((item) => String(item.id) !== String(banner.id));
      persistBanners();
      audit('BANNER_DELETE', banner.id, `Deleted storefront banner "${banner.title}" locally (offline).`);
      notify(translate('p95_banner_deleted', 'Banner deleted successfully.'), 'info');
      renderBanners();
      return { ok: true, offline: true };
    }
  }

  async function loadBanners() {
    setMeta('bannerManagerMeta', translate('p95_loading', 'Loading promo banners.'));
    try {
      const { response, payload } = await apiRequest('/admin/banners', { method: 'GET' });
      if (!response.ok) {
        if (isTwoFactorLocked(response.status, payload)) setLocked('banners', true);
        else setLocked('banners', false);
        banners = loadLocalBanners();
        renderBanners();
        setMeta('bannerManagerMeta', `${banners.length} ${translate('p95_banners_count', 'banners configured')} (${translate('p95_offline_mode', 'offline mode')})`);
        return banners;
      }
      setLocked('banners', false);
      const list = payload && Array.isArray(payload.banners) ? payload.banners : [];
      banners = list.map(normalizeBanner).filter((item) => item.id && item.title);
      persistBanners();
      renderBanners();
      setMeta('bannerManagerMeta', `${banners.length} ${translate('p95_banners_count', 'banners configured')}`);
      return banners;
    } catch (error) {
      setLocked('banners', false);
      banners = loadLocalBanners();
      renderBanners();
      setMeta('bannerManagerMeta', `${banners.length} ${translate('p95_banners_count', 'banners configured')} (${translate('p95_offline_mode', 'offline mode')})`);
      return banners;
    }
  }

  /* ------------------------------------------------------------------------
     Settings page initialization, shipping/PIN tools and listeners
     ------------------------------------------------------------------------ */
  function populateSettingsFields() {
    const fThreshold = document.getElementById('freeShippingThreshold');
    const fStandard = document.getElementById('standardShippingFee');
    const fExpress = document.getElementById('expressShippingFee');
    const fReturn = document.getElementById('returnWindowDays');
    if (fThreshold) fThreshold.value = settings.freeShippingThreshold;
    if (fStandard) fStandard.value = settings.standardShippingFee;
    if (fExpress) fExpress.value = settings.expressShippingFee;
    if (fReturn) fReturn.value = settings.returnWindowDays;
    populateStorePolicyFields();
  }

  /* ------------------------------------------------------------------------
     Phase 109: server-backed store policy (COD, auto-apply, stacking, campaigns)
     ------------------------------------------------------------------------ */
  function populateStorePolicyFields() {
    const setChecked = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.checked = value === true;
    };
    const setVal = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.value = value === null || value === undefined ? '' : String(value);
    };
    setChecked('codEnabled', settings.codEnabled !== false);
    setVal('codMaxAmount', settings.codMaxAmount);
    setChecked('autoApplyEnabled', settings.autoApplyEnabled === true);
    setVal('autoApplyCoupon', settings.autoApplyCoupon || '');
    setChecked('stackingEnabled', settings.stackingEnabled !== false);
    const campaigns = settings.campaigns || DEFAULT_SETTINGS.campaigns;
    setChecked('campaignToggleELECTRO10', !campaigns.ELECTRO10 || campaigns.ELECTRO10.enabled !== false);
    setChecked('campaignToggleFESTIVE500', !campaigns.FESTIVE500 || campaigns.FESTIVE500.enabled !== false);
    setChecked('campaignToggleFREESHIP', !campaigns.FREESHIP || campaigns.FREESHIP.enabled !== false);
  }

  function readStorePolicyForm() {
    const val = (id) => {
      const el = document.getElementById(id);
      return el ? String(el.value || '').trim() : '';
    };
    const checked = (id, fallback) => {
      const el = document.getElementById(id);
      if (!el || typeof el.checked !== 'boolean') return fallback;
      return el.checked === true;
    };
    const thresholdRaw = val('freeShippingThreshold');
    const standardRaw = val('standardShippingFee');
    const expressRaw = val('expressShippingFee');
    const returnRaw = val('returnWindowDays');
    const codMaxRaw = val('codMaxAmount');
    const numeric = (raw, fallback) => {
      if (raw === '') return fallback;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : NaN;
    };
    const payload = {
      freeShippingThreshold: numeric(thresholdRaw, settings.freeShippingThreshold),
      standardShippingFee: numeric(standardRaw, settings.standardShippingFee),
      expressShippingFee: numeric(expressRaw, settings.expressShippingFee),
      returnWindowDays: numeric(returnRaw, settings.returnWindowDays),
      codEnabled: checked('codEnabled', settings.codEnabled !== false),
      codMaxAmount: numeric(codMaxRaw, settings.codMaxAmount),
      autoApplyEnabled: checked('autoApplyEnabled', settings.autoApplyEnabled === true),
      autoApplyCoupon: val('autoApplyCoupon').toUpperCase(),
      stackingEnabled: checked('stackingEnabled', settings.stackingEnabled !== false),
      campaigns: {
        ELECTRO10: { enabled: checked('campaignToggleELECTRO10', true) },
        FESTIVE500: { enabled: checked('campaignToggleFESTIVE500', true) },
        FREESHIP: { enabled: checked('campaignToggleFREESHIP', true) }
      }
    };
    const errors = [];
    ['freeShippingThreshold', 'standardShippingFee', 'expressShippingFee', 'returnWindowDays', 'codMaxAmount'].forEach((field) => {
      if (!Number.isFinite(payload[field]) || payload[field] < 0) {
        errors.push(translate('p109_policy_invalid_number', 'Enter valid non-negative store policy values.'));
      }
    });
    if (payload.autoApplyCoupon && !COUPON_CODE_PATTERN.test(payload.autoApplyCoupon)) {
      errors.push(translate('p109_policy_invalid_coupon', 'Auto-apply coupon must be a valid promo code or left blank.'));
    }
    return { ok: errors.length === 0, errors, payload };
  }

  function applyServerStoreSettings(storeSettings) {
    settings = normalizeStorePolicySettings(Object.assign({}, settings, storeSettings || {}));
    persistSettings();
    populateSettingsFields();
    return settings;
  }

  async function loadServerStoreSettings() {
    try {
      const { response, payload: body } = await apiRequest('/settings', { method: 'GET' });
      if (response && response.ok && body && body.ok && body.storeSettings) {
        applyServerStoreSettings(body.storeSettings);
        return { ok: true, storeSettings: settings };
      }
    } catch (error) {
      // Offline fallback: cached/local policy values remain in force.
    }
    return { ok: false, storeSettings: settings, offline: true };
  }

  async function saveStorePolicy() {
    const form = readStorePolicyForm();
    if (!form.ok) {
      notify(form.errors[0], 'error');
      return { ok: false, errors: form.errors };
    }
    const saveBtn = document.getElementById('saveStorePolicyBtn');
    if (saveBtn) saveBtn.disabled = true;
    try {
      const { response, payload: body } = await apiRequest('/admin/store-settings', {
        method: 'PATCH',
        body: form.payload
      });
      if (!response || !response.ok) {
        if (isTwoFactorLocked(response ? response.status : 0, body)) {
          setLocked('coupons', true);
          notify(translate('p109_policy_locked', 'Sign in with your 6-digit code to update store policy.'), 'error');
          return { ok: false, locked: true };
        }
        const message = (body && (body.message || (Array.isArray(body.errors) && body.errors[0])))
          || translate('p109_policy_save_failed', 'Unable to save store policy.');
        notify(message, 'error');
        return { ok: false, message };
      }
      applyServerStoreSettings((body && body.storeSettings) || form.payload);
      setLocked('coupons', false);
      audit('STORE_SETTINGS_UPDATE', 'store-policy', `COD ${settings.codEnabled ? 'enabled' : 'disabled'}, stacking ${settings.stackingEnabled ? 'enabled' : 'disabled'}, auto-apply ${settings.autoApplyEnabled ? 'enabled' : 'disabled'}.`);
      notify(translate('p109_policy_saved', 'Store policy saved successfully.'), 'success');
      return { ok: true, storeSettings: settings };
    } catch (error) {
      // Local fallback keeps the admin mirror usable offline.
      applyServerStoreSettings(form.payload);
      audit('STORE_SETTINGS_UPDATE', 'store-policy', 'Store policy saved locally (offline).');
      notify(translate('p109_policy_saved', 'Store policy saved successfully.'), 'success');
      return { ok: true, storeSettings: settings, offline: true };
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  function renderPincodeResult(pin) {
    const box = document.getElementById('pincodeResultBox');
    const resText = document.getElementById('pincodeResultText');
    if (!box || !resText) return;
    box.hidden = false;
    resText.textContent = '';
    const heading = document.createElement('strong');
    heading.style.color = '#067d62';
    heading.textContent = 'PIN ' + pin + ' is Fully Serviceable';
    resText.appendChild(heading);
    const details = document.createElement('div');
    details.style.cssText = 'margin-top: 6px; font-size: 0.84rem; color: #333; line-height: 1.5;';
    [
      'Easy Ship Priority Delivery: Guaranteed 1-Day Delivery available',
      'Standard Shipping: 2 - 3 business days via Delhivery / Blue Dart',
      'Cash on Delivery (COD): Enabled up to ₹50,000',
      'Reverse Return Pickup: Available within 24 hours'
    ].forEach((line) => {
      const row = document.createElement('div');
      row.textContent = line;
      details.appendChild(row);
    });
    resText.appendChild(details);
  }

  function setupEventListeners() {
    if (listenersBound) return;
    listenersBound = true;

    const form = document.getElementById('shippingSettingsForm');
    if (form) {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const fThreshold = document.getElementById('freeShippingThreshold');
        const fStandard = document.getElementById('standardShippingFee');
        const fExpress = document.getElementById('expressShippingFee');
        const fReturn = document.getElementById('returnWindowDays');
        settings.freeShippingThreshold = Number(fThreshold ? fThreshold.value : 499);
        settings.standardShippingFee = Number(fStandard ? fStandard.value : 40);
        settings.expressShippingFee = Number(fExpress ? fExpress.value : 99);
        settings.returnWindowDays = Number(fReturn ? fReturn.value : 7);
        settings = normalizeStorePolicySettings(settings);
        persistSettings();
        audit('STORE_SETTINGS_UPDATE', 'shipping_policies', `Free delivery threshold set to ₹${settings.freeShippingThreshold}. Standard fee: ₹${settings.standardShippingFee}`);
        notify('Shipping policies updated successfully!', 'success');
      });
    }

    const policyForm = document.getElementById('storePolicyForm');
    if (policyForm) {
      policyForm.addEventListener('submit', (event) => {
        event.preventDefault();
        void saveStorePolicy();
      });
    }

    const checkBtn = document.getElementById('checkPincodeBtn');
    const pinInput = document.getElementById('testPincodeInput');
    if (checkBtn && pinInput) {
      checkBtn.addEventListener('click', () => {
        const pin = pinInput.value.trim();
        if (!/^\d{6}$/.test(pin)) {
          notify('Please enter a valid 6-digit Indian PIN code.', 'error');
          return;
        }
        renderPincodeResult(pin);
      });
    }

    const couponModal = document.getElementById('addCouponModal');
    const openCouponBtn = document.getElementById('openAddCouponBtn');
    const closeCouponBtn = document.getElementById('closeCouponModalBtn');
    const cancelCouponBtn = document.getElementById('cancelCouponModalBtn');
    const saveCouponBtn = document.getElementById('saveCouponBtn');
    if (openCouponBtn) openCouponBtn.addEventListener('click', () => openCouponModal(''));
    if (closeCouponBtn) closeCouponBtn.addEventListener('click', closeCouponModal);
    if (cancelCouponBtn) cancelCouponBtn.addEventListener('click', closeCouponModal);
    if (saveCouponBtn) saveCouponBtn.addEventListener('click', saveCoupon);
    if (couponModal) {
      couponModal.addEventListener('click', (event) => {
        if (event.target === couponModal) closeCouponModal();
      });
    }

    const bannerModal = document.getElementById('bannerModal');
    const openBannerBtn = document.getElementById('openAddBannerBtn');
    const closeBannerBtn = document.getElementById('closeBannerModalBtn');
    const cancelBannerBtn = document.getElementById('cancelBannerModalBtn');
    const saveBannerBtn = document.getElementById('saveBannerBtn');
    if (openBannerBtn) openBannerBtn.addEventListener('click', () => openBannerModal(''));
    if (closeBannerBtn) closeBannerBtn.addEventListener('click', closeBannerModal);
    if (cancelBannerBtn) cancelBannerBtn.addEventListener('click', closeBannerModal);
    if (saveBannerBtn) saveBannerBtn.addEventListener('click', saveBanner);
    if (bannerModal) {
      bannerModal.addEventListener('click', (event) => {
        if (event.target === bannerModal) closeBannerModal();
      });
    }
  }

  function initSettingsPage() {
    if (!window.EM_ADMIN) return;
    window.EM_ADMIN.renderTopbar('settings');
    loadSettings();
    populateSettingsFields();
    coupons = loadLocalCoupons();
    banners = loadLocalBanners();
    renderCoupons();
    renderBanners();
    setupEventListeners();
    loadCoupons();
    loadBanners();
    void loadServerStoreSettings();
  }

  window.EMAdminPromoManager = {
    init: initSettingsPage,
    loadCoupons,
    loadBanners,
    normalizeCoupon,
    normalizeBanner,
    isSafeBannerLink,
    readCouponForm,
    readBannerForm,
    readStorePolicyForm,
    saveStorePolicy,
    loadServerStoreSettings,
    saveCoupon,
    toggleCoupon,
    deleteCoupon,
    saveBanner,
    toggleBanner,
    deleteBanner,
    getState: () => ({ coupons, banners, locked: { ...locked }, settings: normalizeStorePolicySettings(settings) })
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSettingsPage);
  } else {
    initSettingsPage();
  }
})();
