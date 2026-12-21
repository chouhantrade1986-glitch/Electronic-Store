/**
 * ElectroMart Seller Onboarding & KYC Portal - Phase 106
 * Public seller registration page:
 *  - Validates GSTIN (15), PAN (10), IFSC (11), PIN (6), Indian State/UT,
 *    bank account and contact details in the browser.
 *  - Submits to POST /api/seller/onboarding and falls back to localStorage
 *    so the portal stays usable offline.
 *  - Shows the application lifecycle: Pending KYC -> Verified -> Active Partner.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'electromart_seller_applications_v1';
  const API_BASE = String(
    (window.__ELECTROMART_CONFIG__ && window.__ELECTROMART_CONFIG__.apiBaseUrl) || '/api'
  ).replace(/\/+$/, '') || '/api';

  const INDIAN_STATES_AND_UTS = [
    'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa',
    'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala',
    'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland',
    'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
    'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands',
    'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
    'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'
  ];

  const GST_STATE_CODES = [
    '01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13',
    '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24', '25', '26',
    '27', '28', '29', '30', '31', '32', '33', '34', '35', '36', '37', '38'
  ];

  const FIELD_ERROR_KEYS = {
    legalName: 'p106_err_required',
    brandName: 'p106_err_required',
    email: 'p106_err_email',
    phone: 'p106_err_phone',
    category: 'p106_err_required',
    gstin: 'p106_err_gstin',
    pan: 'p106_err_pan',
    ifsc: 'p106_err_ifsc',
    bankAccountName: 'p106_err_required',
    bankAccountNumber: 'p106_err_bank_account',
    state: 'p106_err_state',
    city: 'p106_err_required',
    pincode: 'p106_err_pincode',
    termsAccepted: 'p106_err_terms'
  };

  function currentLang() {
    try {
      return String(localStorage.getItem('electromart_lang_v1') || localStorage.getItem('electromart_lang') || 'en').toLowerCase();
    } catch (e) {
      return 'en';
    }
  }

  function t(key, fallback) {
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
    return value || fallback || key;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ------------------------------------------------------------------ */
  /* Validators                                                          */
  /* ------------------------------------------------------------------ */

  function normalizeUpper(value) {
    return String(value == null ? '' : value).replace(/\s+/g, '').trim().toUpperCase();
  }

  function validateGstin(value) {
    const gstin = normalizeUpper(value);
    if (gstin.length !== 15) return false;
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) return false;
    return GST_STATE_CODES.includes(gstin.slice(0, 2));
  }

  function validatePan(value) {
    const pan = normalizeUpper(value);
    return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan) && /^[PCHFATBLJG]$/.test(pan[3] || '');
  }

  function validateIfsc(value) {
    const ifsc = normalizeUpper(value);
    return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc);
  }

  function validatePincode(value) {
    return /^[1-9][0-9]{5}$/.test(String(value || '').replace(/\s+/g, '').trim());
  }

  function validateIndianState(value) {
    return INDIAN_STATES_AND_UTS.includes(String(value || '').trim());
  }

  function validateEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim());
  }

  function validatePhone(value) {
    const digits = String(value || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    return /^[6-9]\d{9}$/.test(digits);
  }

  function readFormValues() {
    const val = (id) => {
      const el = document.getElementById(id);
      return el ? String(el.value || '') : '';
    };
    const terms = document.getElementById('p106Terms');
    return {
      legalName: val('p106LegalName').trim(),
      brandName: val('p106BrandName').trim(),
      email: val('p106Email').trim().toLowerCase(),
      phone: val('p106Phone').trim(),
      category: val('p106Category').trim().toLowerCase(),
      gstin: normalizeUpper(val('p106Gstin')),
      pan: normalizeUpper(val('p106Pan')),
      ifsc: normalizeUpper(val('p106Ifsc')),
      bankAccountName: val('p106BankName').trim(),
      bankAccountNumber: val('p106BankAccount').replace(/\s+/g, ''),
      state: val('p106State').trim(),
      city: val('p106City').trim(),
      pincode: val('p106Pincode').replace(/\s+/g, '').trim(),
      termsAccepted: Boolean(terms && terms.checked)
    };
  }

  function validateSellerForm(values) {
    const errors = [];
    const source = values || {};
    if (!source.legalName || source.legalName.length < 3 || source.legalName.length > 120) {
      errors.push({ field: 'legalName' });
    }
    if (!source.brandName || source.brandName.length < 2 || source.brandName.length > 80) {
      errors.push({ field: 'brandName' });
    }
    if (!validateEmail(source.email)) errors.push({ field: 'email' });
    if (!validatePhone(source.phone)) errors.push({ field: 'phone' });
    if (!['electronics', 'accessories', 'appliances', 'printers'].includes(String(source.category || '').toLowerCase())) {
      errors.push({ field: 'category' });
    }
    if (!validateGstin(source.gstin)) errors.push({ field: 'gstin' });
    if (!validatePan(source.pan)) errors.push({ field: 'pan' });
    if (!validateIfsc(source.ifsc)) errors.push({ field: 'ifsc' });
    if (!source.bankAccountName || source.bankAccountName.length < 3) errors.push({ field: 'bankAccountName' });
    if (!/^[0-9]{9,18}$/.test(String(source.bankAccountNumber || ''))) errors.push({ field: 'bankAccountNumber' });
    if (!validateIndianState(source.state)) errors.push({ field: 'state' });
    if (!source.city || source.city.length < 2 || source.city.length > 80) errors.push({ field: 'city' });
    if (!validatePincode(source.pincode)) errors.push({ field: 'pincode' });
    if (source.termsAccepted !== true) errors.push({ field: 'termsAccepted' });
    return { ok: errors.length === 0, errors };
  }

  /* ------------------------------------------------------------------ */
  /* Rendering + storage                                                 */
  /* ------------------------------------------------------------------ */

  function renderStateOptions() {
    const select = document.getElementById('p106State');
    if (!select || select.getAttribute('data-states-ready') === 'true') return;
    const fragment = document.createDocumentFragment();
    INDIAN_STATES_AND_UTS.forEach((state) => {
      const option = document.createElement('option');
      option.value = state;
      option.textContent = state;
      fragment.appendChild(option);
    });
    select.appendChild(fragment);
    select.setAttribute('data-states-ready', 'true');
  }

  function readLocalApplications() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function writeLocalApplications(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (e) {}
  }

  function clearErrors() {
    document.querySelectorAll('.so-error').forEach((el) => {
      el.textContent = '';
    });
    document.querySelectorAll('.so-field input, .so-field select').forEach((el) => {
      el.classList.remove('is-invalid');
    });
  }

  function showErrors(errors) {
    clearErrors();
    errors.forEach((item) => {
      const key = FIELD_ERROR_KEYS[item.field] || 'p106_err_required';
      const target = document.querySelector('[data-error-for="' + item.field + '"]');
      if (target) target.textContent = t(key, 'Please check this field.');
      const fieldId = {
        legalName: 'p106LegalName', brandName: 'p106BrandName', email: 'p106Email',
        phone: 'p106Phone', category: 'p106Category', gstin: 'p106Gstin', pan: 'p106Pan',
        ifsc: 'p106Ifsc', bankAccountName: 'p106BankName', bankAccountNumber: 'p106BankAccount',
        state: 'p106State', city: 'p106City', pincode: 'p106Pincode'
      }[item.field];
      const input = fieldId ? document.getElementById(fieldId) : null;
      if (input) input.classList.add('is-invalid');
    });
  }

  function statusLabel(status) {
    const map = {
      pending_kyc: t('p106_status_pending', 'Pending KYC'),
      verified: t('p106_status_verified', 'Verified'),
      active_partner: t('p106_status_active', 'Active Partner'),
      rejected: t('p106_status_rejected', 'Rejected')
    };
    return map[status] || status;
  }

  function showSuccess(application, offline) {
    const box = document.getElementById('p106SuccessBox');
    if (!box) return;
    const id = application && application.id ? application.id : '';
    const status = application && application.status ? application.status : 'pending_kyc';
    box.innerHTML =
      '<h3>' + escapeHtml(t('p106_success_title', 'Application submitted successfully')) + '</h3>' +
      '<p>' + escapeHtml(t('p106_success_desc', 'Your seller KYC application is now in Pending KYC status. Our team will verify your documents next.')) + '</p>' +
      '<p><strong>' + escapeHtml(t('p106_app_id', 'Application ID')) + ':</strong> <strong>' + escapeHtml(id) + '</strong></p>' +
      '<p><strong>' + escapeHtml(t('p106_track_status', 'Status')) + ':</strong> ' + escapeHtml(statusLabel(status)) + '</p>' +
      (offline ? '<p>' + escapeHtml(t('p106_offline_saved', 'Saved on this device. The portal will sync when the backend is reachable.')) + '</p>' : '');
    box.hidden = false;
  }

  async function submitApplication(event) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    const values = readFormValues();
    const validation = validateSellerForm(values);
    if (!validation.ok) {
      showErrors(validation.errors);
      return { ok: false, errors: validation.errors };
    }
    clearErrors();

    const submitBtn = document.getElementById('p106SubmitBtn');
    if (submitBtn) submitBtn.disabled = true;

    let application = null;
    let offline = false;
    try {
      const response = await window.fetch(API_BASE + '/seller/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(values)
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok && body && body.ok && body.application) {
        application = body.application;
      } else if (body && Array.isArray(body.errors)) {
        showErrors(body.errors);
        if (submitBtn) submitBtn.disabled = false;
        return { ok: false, errors: body.errors };
      }
    } catch (e) {
      offline = true;
    }

    if (!application) {
      offline = true;
      const localId = 'EM-SELLER-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
      application = Object.assign({}, values, {
        id: localId,
        status: 'pending_kyc',
        lifecycle: ['pending_kyc'],
        commissionTier: 'standard',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      const list = readLocalApplications();
      list.unshift(application);
      writeLocalApplications(list);
    }

    showSuccess(application, offline);
    if (submitBtn) submitBtn.disabled = false;
    return { ok: true, application, offline };
  }

  async function trackApplication() {
    const input = document.getElementById('p106TrackInput');
    const box = document.getElementById('p106TrackResult');
    if (!input || !box) return null;
    const id = String(input.value || '').trim();
    if (!id) {
      box.textContent = t('p106_track_not_found', 'Application not found. Check the Application ID and try again.');
      box.hidden = false;
      return null;
    }

    let application = null;
    try {
      const response = await window.fetch(API_BASE + '/seller/onboarding/' + encodeURIComponent(id), {
        headers: { Accept: 'application/json' }
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok && body && body.application) {
        application = body.application;
      }
    } catch (e) {}

    if (!application) {
      application = readLocalApplications().find((item) => item && item.id === id) || null;
    }

    if (!application) {
      box.textContent = t('p106_track_not_found', 'Application not found. Check the Application ID and try again.');
      box.hidden = false;
      return null;
    }
    box.innerHTML = '<strong>' + escapeHtml(application.id) + '</strong> - ' +
      escapeHtml(t('p106_track_status', 'Status')) + ': ' +
      '<strong>' + escapeHtml(statusLabel(application.status || 'pending_kyc')) + '</strong>';
    box.hidden = false;
    return application;
  }

  function init() {
    renderStateOptions();
    const form = document.getElementById('p106SellerForm');
    if (form) form.addEventListener('submit', submitApplication);
    const resetBtn = document.getElementById('p106ResetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        clearErrors();
        const box = document.getElementById('p106SuccessBox');
        if (box) box.hidden = true;
      });
    }
    const trackBtn = document.getElementById('p106TrackBtn');
    if (trackBtn) trackBtn.addEventListener('click', trackApplication);
    const trackInput = document.getElementById('p106TrackInput');
    if (trackInput) {
      trackInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          trackApplication();
        }
      });
    }
  }

  window.EMSellerOnboarding = {
    INDIAN_STATES_AND_UTS,
    validateGstin,
    validatePan,
    validateIfsc,
    validatePincode,
    validateIndianState,
    validateEmail,
    validatePhone,
    validateSellerForm,
    submitApplication,
    trackApplication,
    renderStateOptions
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
