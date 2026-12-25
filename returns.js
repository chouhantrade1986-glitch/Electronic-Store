/**
 * ElectroMart - Returns & Replacements Center (returns.js)
 * Phase 25 + Phase 108: 4-Stage Return Wizard, State Validation,
 * Replacement vs Refund Logic, Server-Verified OTP / Serial / Tamper Seal,
 * RMA Timeline, Cross-Page Sync (orders.html & tracking.html) and
 * Digital Return Slip with SVG Barcode.
 * 100% Brand Safe: Pure ElectroMart Branding Only.
 */

(function () {
  'use strict';

  const RETURNS_STORAGE_KEY = 'electromart_returns_v1';
  const OFFLINE_ORDERS_KEY = 'electromart_offline_orders_v1';
  const WALLET_BALANCE_KEY = 'electromart_pay_balance_v1';
  const WALLET_TRANSACTIONS_KEY = 'electromart_pay_transactions_v1';
  const AUTH_STORAGE_KEY = 'electromart_auth_v1';

  const API_BASE_URL = (() => {
    if (typeof window === 'undefined') return 'http://localhost:4000/api';
    const { protocol, hostname, port } = window.location;
    if (protocol === 'file:' || hostname === 'localhost' || hostname === '127.0.0.1') {
      return 'http://localhost:4000/api';
    }
    const origin = `${protocol}//${hostname}${port ? `:${port}` : ''}`;
    return `${origin}/api`;
  })();

  const inrFormatter = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2
  });

  function money(val) {
    if (typeof window !== 'undefined' && window.EMCurrency && typeof window.EMCurrency.format === 'function') {
      return window.EMCurrency.format(Number(val) || 0, { maximumFractionDigits: 2 });
    }
    return inrFormatter.format(Number(val) || 0);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function getI18nText(key, fallback) {
    if (typeof window !== 'undefined') {
      if (window.EM_I18N && typeof window.EM_I18N.t === 'function') {
        const translated = window.EM_I18N.t(key);
        if (translated && translated !== key) return translated;
      }
      const lang = localStorage.getItem('electromart_lang_v1') || 'en';
      if (window.TRANSLATIONS && window.TRANSLATIONS[lang] && window.TRANSLATIONS[lang][key]) {
        return window.TRANSLATIONS[lang][key];
      }
      if (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[lang] && window.EM_TRANSLATIONS[lang][key]) {
        return window.EM_TRANSLATIONS[lang][key];
      }
      if (window.TRANSLATIONS && window.TRANSLATIONS.en && window.TRANSLATIONS.en[key]) {
        return window.TRANSLATIONS.en[key];
      }
      if (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS.en && window.EM_TRANSLATIONS.en[key]) {
        return window.EM_TRANSLATIONS.en[key];
      }
    }
    return fallback || key;
  }

  // --- STORAGE HELPERS ---
  function loadReturns() {
    try {
      const raw = localStorage.getItem(RETURNS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveReturns(list) {
    try {
      localStorage.setItem(RETURNS_STORAGE_KEY, JSON.stringify(list));
    } catch (e) {
      console.error('Failed to save returns:', e);
    }
  }

  function loadOfflineOrders() {
    try {
      const raw = localStorage.getItem(OFFLINE_ORDERS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveOfflineOrders(orders) {
    try {
      localStorage.setItem(OFFLINE_ORDERS_KEY, JSON.stringify(orders));
    } catch (e) {
      console.error('Failed to save offline orders:', e);
    }
  }

  function loadWalletBalance() {
    try {
      const raw = localStorage.getItem(WALLET_BALANCE_KEY);
      return raw ? Number(raw) || 0 : 2500;
    } catch (e) {
      return 2500;
    }
  }

  function saveWalletBalance(amount) {
    try {
      localStorage.setItem(WALLET_BALANCE_KEY, String(amount));
    } catch (e) {
      console.error('Failed to save wallet balance:', e);
    }
  }

  function readSession() {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function getAuthToken() {
    const session = readSession();
    return session && session.token ? String(session.token) : '';
  }

  async function apiRequest(path, options = {}) {
    const token = getAuthToken();
    const headers = { Accept: 'application/json' };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: 'no-store'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.message || `Request failed (${response.status})`);
      error.status = response.status;
      error.code = data.code || '';
      error.payload = data;
      throw error;
    }
    return data;
  }

  function formatDateLabel(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  }

  // --- STATE ---
  let currentOrder = null;
  let currentItem = null;
  let currentStep = 1;
  let selectedReason = null;
  let selectedResolution = 'replacement';
  let selectedDate = null;
  let selectedSlot = 'morning';
  let pickupAddress = {
    fullName: 'Customer',
    addressLine: 'Flat 402, Royal Palms, Connaught Place',
    city: 'New Delhi',
    state: 'Delhi',
    pincode: '110001',
    phone: '+91 98765 43210'
  };
  let uploadedPhotos = [];
  let otpChallengeId = '';
  let otpPreview = '';
  let otpDestinationMasked = '';
  let otpSerialNumbers = [];
  let existingCases = [];
  let isSubmitting = false;
  let listenersAttached = false;

  // --- TOAST NOTIFICATION ---
  function showToast(message, type = 'success') {
    const container = document.getElementById('returnsToastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `returns-toast ${type}`;
    toast.innerHTML = `
      <span>${type === 'success' ? '✓' : 'ℹ'}</span>
      <span>${escapeHtml(message)}</span>
    `;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }

  // --- RESOLVE ORDER ---
  function getOrderIdFromUrl() {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('orderId') || params.get('id');
  }

  async function resolveOrder() {
    const orderId = getOrderIdFromUrl();
    const offlineList = loadOfflineOrders();

    if (orderId) {
      // 1. Fetch authoritative order from the backend API if authenticated
      const session = readSession();
      if (session && session.token) {
        try {
          const res = await fetch(`${API_BASE_URL}/orders/${encodeURIComponent(orderId)}`, {
            headers: { Authorization: `Bearer ${session.token}` },
            cache: 'no-store'
          });
          if (res.ok) {
            const data = await res.json();
            if (data && data.id) return data;
          }
        } catch (e) {
          // ignore network failure and fall back to local cache
        }
      }

      // 2. Check offline orders
      const matched = offlineList.find((o) => String(o.id) === String(orderId));
      if (matched) return matched;
    }

    // 3. Fallback: Find most recent delivered offline order
    if (offlineList.length > 0) {
      const deliveredOrders = offlineList.filter((o) => String(o.status || '').toLowerCase() === 'delivered');
      if (deliveredOrders.length > 0) {
        return deliveredOrders[0];
      }
      return offlineList[0];
    }

    return null;
  }

  // --- SVG BARCODE GENERATOR ---
  function renderSvgBarcode(svgEl, text) {
    if (!svgEl) return;
    const cleanText = String(text || 'EM-RET-000000').toUpperCase();
    const bars = [];
    const width = 280;
    const height = 50;
    let x = 10;

    // Standard start pattern
    bars.push({ x: x, w: 2 }); x += 4;
    bars.push({ x: x, w: 1 }); x += 3;

    for (let i = 0; i < cleanText.length; i++) {
      const charCode = cleanText.charCodeAt(i);
      const w1 = (charCode % 3) + 1;
      const w2 = ((charCode >> 1) % 3) + 1;
      const w3 = ((charCode >> 2) % 3) + 1;

      bars.push({ x: x, w: w1 }); x += w1 + 2;
      bars.push({ x: x, w: w2 }); x += w2 + 2;
      bars.push({ x: x, w: w3 }); x += w3 + 3;

      if (x > width - 20) break;
    }

    // Standard stop pattern
    bars.push({ x: x, w: 2 }); x += 4;
    bars.push({ x: x, w: 1 });

    const rects = bars.map(b => `<rect x="${b.x}" y="0" width="${b.w}" height="${height}" fill="#111111" />`).join('');
    svgEl.innerHTML = rects;
  }

  // --- WIZARD STEP NAVIGATION ---
  function goToStep(stepNumber) {
    currentStep = stepNumber;

    const step1El = document.getElementById('returnsStep1');
    const step2El = document.getElementById('returnsStep2');
    const step3El = document.getElementById('returnsStep3');
    const step4El = document.getElementById('returnsStep4');
    const steps = [step1El, step2El, step3El, step4El];

    steps.forEach((el, idx) => {
      if (el) {
        el.style.display = (idx + 1 === stepNumber) ? 'block' : 'none';
      }
    });

    // Update Stepper Visuals
    const progressEl = document.getElementById('returnsStepperProgress');
    const node1 = document.getElementById('stepNode1');
    const node2 = document.getElementById('stepNode2');
    const node3 = document.getElementById('stepNode3');
    const node4 = document.getElementById('stepNode4');
    const nodes = [node1, node2, node3, node4];

    const bubble1 = document.getElementById('stepBubble1');
    const bubble2 = document.getElementById('stepBubble2');
    const bubble3 = document.getElementById('stepBubble3');
    const bubble4 = document.getElementById('stepBubble4');
    const bubbles = [bubble1, bubble2, bubble3, bubble4];

    const progressPercents = [0, 33, 66, 100];
    if (progressEl) {
      progressEl.style.width = `${progressPercents[stepNumber - 1]}%`;
    }

    nodes.forEach((node, idx) => {
      if (!node) return;
      node.classList.remove('active', 'completed');
      const stepIdx = idx + 1;
      if (stepIdx < stepNumber) {
        node.classList.add('completed');
        if (bubbles[idx]) bubbles[idx].textContent = '✓';
      } else if (stepIdx === stepNumber) {
        node.classList.add('active');
        if (bubbles[idx]) bubbles[idx].textContent = String(stepIdx);
      } else {
        if (bubbles[idx]) bubbles[idx].textContent = String(stepIdx);
      }
    });

    // Refresh translations on UI
    if (typeof window !== 'undefined' && window.EM_I18N && typeof window.EM_I18N.updateAllTranslations === 'function') {
      window.EM_I18N.updateAllTranslations();
    }

    // Scroll to top of main container for smooth wizard flow
    const container = document.getElementById('returnsMainContainer');
    if (container && typeof container.scrollIntoView === 'function') {
      container.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  // --- REASON LABEL LOOKUP ---
  function getReasonLabel(reasonCode) {
    const reasonsMap = {
      defective: getI18nText('reason_defective', 'Performance or quality not adequate'),
      damaged: getI18nText('reason_damaged', 'Item arrived damaged / broken packaging'),
      missing_parts: getI18nText('reason_missing_parts', 'Missing parts or accessories'),
      wrong_item: getI18nText('reason_wrong_item', 'Different item was received'),
      performance_issue: getI18nText('reason_performance_issue', 'Technical malfunction or hardware defect'),
      no_longer_needed: getI18nText('reason_no_longer_needed', 'No longer needed / bought by mistake')
    };
    return reasonsMap[reasonCode] || reasonCode || 'General return';
  }

  // --- RESOLUTION LABEL LOOKUP ---
  function getResolutionLabel(resCode) {
    if (resCode === 'replacement') {
      return getI18nText('res_replacement_title', 'Replacement (Free of charge - ₹0)');
    }
    if (resCode === 'refund_wallet') {
      return getI18nText('res_refund_wallet', 'Refund: ElectroMart Pay Wallet (Instant)');
    }
    return getI18nText('res_refund_original', 'Refund: Original Payment Method (3-5 business days)');
  }

  // --- POPULATE ORDER DETAILS ---
  function populateOrderDetails(order) {
    currentOrder = order;
    otpChallengeId = '';
    otpPreview = '';
    otpDestinationMasked = '';
    otpSerialNumbers = [];

    // Pick first item or order info
    const items = Array.isArray(order.items) && order.items.length > 0 ? order.items : [];
    currentItem = items[0] || {
      id: order.productId || 'item-1',
      title: order.product || 'ElectroMart Item',
      image: order.image || 'https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=300&q=80',
      price: order.total || 0,
      quantity: 1
    };

    // DOM bindings
    const thumbEl = document.getElementById('step1ItemThumb');
    const titleEl = document.getElementById('step1ItemTitle');
    const orderIdEl = document.getElementById('step1OrderId');
    const orderDateEl = document.getElementById('step1OrderDate');
    const priceEl = document.getElementById('step1ItemPrice');

    if (thumbEl) {
      thumbEl.src = currentItem.image || currentItem.thumb || order.image || 'https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=300&q=80';
      thumbEl.alt = currentItem.title || currentItem.name || order.product || 'Item';
    }
    if (titleEl) {
      titleEl.textContent = currentItem.title || currentItem.name || order.product || 'ElectroMart Item';
    }
    if (orderIdEl) {
      orderIdEl.textContent = order.idLabel || order.id || 'EM-ORD-000000';
    }
    if (orderDateEl) {
      orderDateEl.textContent = `Ordered: ${order.date || formatDateLabel(order.createdAt) || 'Recent'}`;
    }
    if (priceEl) {
      priceEl.textContent = money(currentItem.price || order.total || 0);
    }

    // Set initial address from order if available
    if (order.shippingAddress) {
      if (typeof order.shippingAddress === 'string') {
        pickupAddress.addressLine = order.shippingAddress;
      } else if (typeof order.shippingAddress === 'object') {
        pickupAddress.fullName = order.shippingAddress.fullName || order.shippingAddress.name || pickupAddress.fullName;
        pickupAddress.addressLine = order.shippingAddress.addressLine || order.shippingAddress.address || pickupAddress.addressLine;
        pickupAddress.city = order.shippingAddress.city || pickupAddress.city;
        pickupAddress.state = order.shippingAddress.state || pickupAddress.state;
        pickupAddress.pincode = order.shippingAddress.pincode || order.shippingAddress.pinCode || pickupAddress.pincode;
        pickupAddress.phone = order.shippingAddress.phone || order.phone || pickupAddress.phone;
      }
    }
    updatePickupAddressDisplay();

    // Populate pickup date options (next 3 business days)
    populatePickupDates();
  }

  // --- POPULATE PICKUP DATES ---
  function populatePickupDates() {
    const selectEl = document.getElementById('pickupDateSelect');
    if (!selectEl) return;

    selectEl.innerHTML = '';
    const now = new Date();

    for (let i = 1; i <= 3; i++) {
      const d = new Date(now.getTime() + i * 86400000);
      const dayName = d.toLocaleDateString('en-IN', { weekday: 'long' });
      const dateStr = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
      const opt = document.createElement('option');
      opt.value = d.toISOString().split('T')[0];
      opt.textContent = `${dayName}, ${dateStr} (Doorstep pickup)`;
      selectEl.appendChild(opt);
    }

    selectedDate = selectEl.value;
    selectEl.onchange = (e) => {
      selectedDate = e.target.value;
    };
  }

  // --- UPDATE PICKUP ADDRESS DISPLAY ---
  function updatePickupAddressDisplay() {
    const displayEl = document.getElementById('pickupAddressDisplay');
    if (!displayEl) return;
    displayEl.innerHTML = `
      <strong>${escapeHtml(pickupAddress.fullName)}</strong>
      <span>${escapeHtml(pickupAddress.addressLine)}, ${escapeHtml(pickupAddress.city)}, ${escapeHtml(pickupAddress.state)} ${escapeHtml(pickupAddress.pincode)}</span>
      <br><small style="color:#565959;">${getI18nText('phone_label', 'Phone')}: ${escapeHtml(pickupAddress.phone)}</small>
    `;
  }

  // --- PHASE 108: SERVER-VERIFIED RETURN OTP ---
  async function requestReturnOtp() {
    if (!currentOrder) {
      showToast(getI18nText('p108_submit_failed', 'Unable to submit your return request.'), 'error');
      return;
    }
    const token = getAuthToken();
    if (!token) {
      showToast(getI18nText('p108_login_required', 'Please sign in to verify and submit your return.'), 'error');
      return;
    }

    const button = document.getElementById('sendReturnOtpBtn');
    const statusEl = document.getElementById('returnOtpStatus');
    const originalLabel = getI18nText('p108_send_otp', 'Send Return OTP');
    if (button) {
      button.disabled = true;
      button.textContent = getI18nText('p108_otp_sending', 'Sending OTP...');
    }
    if (statusEl) {
      statusEl.textContent = getI18nText('p108_otp_sending', 'Sending OTP...');
    }

    try {
      const data = await apiRequest(`/orders/${encodeURIComponent(currentOrder.id)}/return/otp`, {
        method: 'POST',
        body: { channel: 'whatsapp' }
      });
      otpChallengeId = String(data.challengeId || '');
      otpPreview = String(data.otpPreview || '');
      otpDestinationMasked = String(data.destinationMasked || '');
      otpSerialNumbers = Array.isArray(data.serialNumbers)
        ? data.serialNumbers
          .map((entry) => {
            if (typeof entry === 'string') return entry;
            if (entry && typeof entry === 'object') return String(entry.serialNumber || entry.imei || '');
            return '';
          })
          .filter(Boolean)
        : [];

      const serialInput = document.getElementById('returnSerialInput');
      if (serialInput && !serialInput.value.trim() && otpSerialNumbers.length === 1) {
        serialInput.value = otpSerialNumbers[0];
      }

      const parts = [];
      parts.push(`${getI18nText('p108_otp_sent', 'OTP sent to')} ${otpDestinationMasked || '...'}`);
      if (otpPreview) {
        parts.push(`${getI18nText('p108_demo_code', 'Demo code')}: ${otpPreview}`);
      }
      if (otpSerialNumbers.length) {
        parts.push(`${getI18nText('p108_serial_hint', 'Serial')}: ${otpSerialNumbers.join(', ')}`);
      }
      if (statusEl) {
        statusEl.textContent = parts.join(' | ');
      }
      showToast(getI18nText('p108_otp_sent_toast', 'Return OTP sent successfully.'), 'success');
    } catch (error) {
      otpChallengeId = '';
      otpPreview = '';
      otpSerialNumbers = [];
      if (statusEl) {
        statusEl.textContent = error.message || getI18nText('p108_submit_failed', 'Unable to submit your return request.');
      }
      showToast(error.message || getI18nText('p108_submit_failed', 'Unable to submit your return request.'), 'error');
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = originalLabel;
      }
    }
  }

  function mapResolutionPayload() {
    if (selectedResolution === 'replacement') {
      return { type: 'exchange', resolution: 'replacement', refundDestination: 'wallet' };
    }
    if (selectedResolution === 'refund_wallet') {
      return { type: 'refund', resolution: 'refund', refundDestination: 'wallet' };
    }
    return { type: 'refund', resolution: 'refund', refundDestination: 'original' };
  }

  function buildRecordFromCase(caseItem, order) {
    const sourceCase = caseItem && typeof caseItem === 'object' ? caseItem : {};
    const sourceOrder = order && typeof order === 'object' ? order : (currentOrder || {});
    const orderItems = Array.isArray(sourceOrder.items) && sourceOrder.items.length ? sourceOrder.items : [];
    const caseItems = Array.isArray(sourceCase.items) ? sourceCase.items : [];
    const firstCaseItem = caseItems[0] || orderItems[0] || {};
    const productTitle = firstCaseItem.title || firstCaseItem.name || sourceOrder.product || 'ElectroMart Item';
    const productPrice = Number(
      sourceCase.refundAmount !== undefined
        ? sourceCase.refundAmount
        : (firstCaseItem.price || sourceOrder.total || 0)
    ) || 0;
    const pickupSlot = sourceCase.pickupSlot && typeof sourceCase.pickupSlot === 'object'
      ? sourceCase.pickupSlot
      : { date: '', slot: '', label: String(sourceCase.pickupSlot || '') };
    const serverAddress = sourceCase.pickupAddress && typeof sourceCase.pickupAddress === 'object'
      ? sourceCase.pickupAddress
      : pickupAddress;
    const resolutionBase = sourceCase.resolutionLabel || getResolutionLabel(
      sourceCase.resolution === 'replacement'
        ? 'replacement'
        : (sourceCase.refundDestination === 'original' ? 'refund_original' : 'refund_wallet')
    );
    const resolutionLabel = sourceCase.refundDestinationLabel
      ? `${resolutionBase} · ${sourceCase.refundDestinationLabel}`
      : resolutionBase;

    return {
      id: String(sourceCase.rmaNumber || sourceCase.id || '').trim(),
      caseId: String(sourceCase.id || '').trim(),
      rmaNumber: String(sourceCase.rmaNumber || '').trim(),
      orderId: String(sourceCase.orderId || sourceOrder.id || '').trim(),
      productTitle,
      productPrice,
      reasonLabel: sourceCase.reasonLabel || getReasonLabel(sourceCase.reason),
      resolutionLabel,
      pickupDate: pickupSlot.date || '',
      pickupSlotLabel: pickupSlot.label || pickupSlot.slot || '',
      pickupAddress: {
        fullName: serverAddress.fullName || serverAddress.name || pickupAddress.fullName,
        addressLine: serverAddress.addressLine || serverAddress.address || pickupAddress.addressLine,
        city: serverAddress.city || pickupAddress.city,
        state: serverAddress.state || pickupAddress.state,
        pincode: serverAddress.pincode || serverAddress.pinCode || pickupAddress.pincode,
        phone: serverAddress.phone || serverAddress.mobile || pickupAddress.phone
      },
      status: sourceCase.status || 'requested',
      statusLabel: sourceCase.statusLabel || '',
      timeline: Array.isArray(sourceCase.timeline) ? sourceCase.timeline : [],
      createdAt: sourceCase.createdAt || ''
    };
  }

  // --- SUBMIT RETURN REQUEST ---
  async function submitReturnRequest() {
    if (isSubmitting) return;
    if (!currentOrder || !selectedReason) {
      showToast('Please select a return reason first.', 'error');
      return;
    }
    if (!getAuthToken()) {
      showToast(getI18nText('p108_login_required', 'Please sign in to verify and submit your return.'), 'error');
      return;
    }

    const otpInput = document.getElementById('returnOtpInput');
    const serialInput = document.getElementById('returnSerialInput');
    const sealIntactInput = document.getElementById('returnSealIntact');
    const tamperInput = document.getElementById('returnTamperSealAccepted');
    const otpCode = String(otpInput ? otpInput.value : '').trim();
    const serialNumber = String(serialInput ? serialInput.value : '').trim();
    const sealIntact = Boolean(sealIntactInput && sealIntactInput.checked);
    const tamperSealAccepted = Boolean(tamperInput && tamperInput.checked);
    const statusEl = document.getElementById('returnOtpStatus');

    if (!otpChallengeId) {
      const message = getI18nText('p108_otp_required', 'Tap Send Return OTP and enter the 6-digit code first.');
      if (statusEl) statusEl.textContent = message;
      showToast(message, 'error');
      return;
    }
    if (!/^\d{6}$/.test(otpCode)) {
      const message = getI18nText('p108_otp_invalid', 'Enter the 6-digit return OTP.');
      if (statusEl) statusEl.textContent = message;
      showToast(message, 'error');
      return;
    }
    if (!serialNumber) {
      const message = getI18nText('p108_serial_required', 'Enter the Open-Box serial number or IMEI.');
      if (statusEl) statusEl.textContent = message;
      showToast(message, 'error');
      return;
    }
    if (!tamperSealAccepted) {
      const message = getI18nText('p108_tamper_required', 'Confirm the tamper seal declaration to continue.');
      if (statusEl) statusEl.textContent = message;
      showToast(message, 'error');
      return;
    }

    const submitBtn = document.getElementById('step3SubmitBtn');
    const originalSubmitLabel = submitBtn ? submitBtn.textContent : '';
    isSubmitting = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = getI18nText('p108_submitting', 'Submitting return request...');
    }

    try {
      const mapping = mapResolutionPayload();
      const comments = document.getElementById('step1Comments')?.value || '';
      const slotLabel = selectedSlot === 'morning'
        ? 'Morning (9:00 AM - 1:00 PM)'
        : 'Afternoon (2:00 PM - 6:00 PM)';
      const payload = {
        type: mapping.type,
        resolution: mapping.resolution,
        refundDestination: mapping.refundDestination,
        reason: selectedReason,
        note: comments,
        serialNumber,
        sealIntact,
        opened: !sealIntact,
        tamperSealAccepted,
        pickupSlot: {
          date: selectedDate || '',
          slot: selectedSlot,
          label: `${selectedDate || ''}${selectedDate ? ' ' : ''}${slotLabel}`.trim()
        },
        pickupAddress: { ...pickupAddress },
        returnOtpChallengeId: otpChallengeId,
        returnOtpCode: otpCode,
        otpChannel: 'whatsapp',
        refundAmount: Number(currentItem?.price || currentOrder.total || 0)
      };

      const result = await apiRequest(`/orders/${encodeURIComponent(currentOrder.id)}/after-sales`, {
        method: 'POST',
        body: payload
      });

      const caseItem = result && result.caseItem && typeof result.caseItem === 'object'
        ? result.caseItem
        : {};
      if (result && result.rmaNumber && !caseItem.rmaNumber) {
        caseItem.rmaNumber = result.rmaNumber;
      }
      const returnRecord = buildRecordFromCase(caseItem, currentOrder);
      if (!returnRecord.statusLabel) {
        returnRecord.statusLabel = caseItem.statusLabel || 'Requested';
      }
      if (!returnRecord.pickupDate) {
        returnRecord.pickupDate = selectedDate || '';
      }
      if (!returnRecord.pickupSlotLabel) {
        returnRecord.pickupSlotLabel = slotLabel;
      }

      // Keep a local cache for offline/cross-page display, but never fabricate refunds.
      const allReturns = loadReturns().filter((entry) => String(entry.id) !== String(returnRecord.id));
      allReturns.unshift(returnRecord);
      saveReturns(allReturns);

      // Cross-page sync: update local offline order cache if present.
      const offlineList = loadOfflineOrders();
      const orderIdx = offlineList.findIndex((o) => String(o.id) === String(currentOrder.id));
      if (orderIdx !== -1) {
        offlineList[orderIdx].status = 'return_initiated';
        offlineList[orderIdx].returnInitiated = true;
        offlineList[orderIdx].returnId = returnRecord.id;
        if (!Array.isArray(offlineList[orderIdx].afterSalesCases)) {
          offlineList[orderIdx].afterSalesCases = [];
        }
        offlineList[orderIdx].afterSalesCases = offlineList[orderIdx].afterSalesCases
          .filter((entry) => String(entry && entry.id) !== String(caseItem.id));
        offlineList[orderIdx].afterSalesCases.unshift(caseItem);
        saveOfflineOrders(offlineList);
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('electromart_return_updated', {
          detail: {
            returnId: returnRecord.id,
            rmaNumber: returnRecord.rmaNumber,
            caseId: caseItem.id || '',
            orderId: currentOrder.id,
            resolution: selectedResolution,
            refundDestination: mapping.refundDestination,
            caseItem
          }
        }));
      }

      populateReturnSlip(returnRecord);
      goToStep(4);

      const successBase = getI18nText('p108_submit_success', 'Return request submitted. Your RMA number is');
      const rmaLabel = returnRecord.rmaNumber || returnRecord.id;
      showToast(`${successBase} ${rmaLabel}`, 'success');

      // Refresh RMA history from the backend without blocking the slip.
      loadExistingCases().catch(() => {});
    } catch (error) {
      const message = error && error.message
        ? error.message
        : getI18nText('p108_submit_failed', 'Unable to submit your return request.');
      if (statusEl) statusEl.textContent = message;
      showToast(message, 'error');
    } finally {
      isSubmitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalSubmitLabel || getI18nText('btn_submit_return', 'Confirm & Submit Return Request');
      }
    }
  }

  // --- POPULATE RETURN SLIP ---
  function populateReturnSlip(record) {
    const confIdEl = document.getElementById('confirmationReturnId');
    const slipReturnIdEl = document.getElementById('slipReturnId');
    const slipOrderIdEl = document.getElementById('slipOrderId');
    const slipItemTitleEl = document.getElementById('slipItemTitle');
    const slipReturnReasonEl = document.getElementById('slipReturnReason');
    const slipResolutionEl = document.getElementById('slipResolution');
    const slipPickupSlotEl = document.getElementById('slipPickupSlot');
    const slipPickupAddressEl = document.getElementById('slipPickupAddress');
    const barcodeTextEl = document.getElementById('returnBarcodeText');
    const barcodeSvgEl = document.getElementById('returnBarcodeSvg');
    const trackReturnBtn = document.getElementById('trackReturnOrderBtn');
    const badgeStatusEl = document.getElementById('slipBadgeStatus');
    const timelineEl = document.getElementById('slipRmaTimeline');

    const displayId = record.rmaNumber || record.id || '';
    if (confIdEl) confIdEl.textContent = displayId;
    if (slipReturnIdEl) slipReturnIdEl.textContent = displayId;
    if (slipOrderIdEl) slipOrderIdEl.textContent = record.orderId || '';
    if (slipItemTitleEl) slipItemTitleEl.textContent = `${record.productTitle || 'ElectroMart Item'} (${money(record.productPrice || 0)})`;
    if (slipReturnReasonEl) slipReturnReasonEl.textContent = record.reasonLabel || '';
    if (slipResolutionEl) slipResolutionEl.textContent = record.resolutionLabel || '';
    if (slipPickupSlotEl) {
      slipPickupSlotEl.textContent = [record.pickupDate, record.pickupSlotLabel].filter(Boolean).join(' ') || '-';
    }
    if (slipPickupAddressEl) {
      const a = record.pickupAddress || {};
      slipPickupAddressEl.textContent = [a.fullName, a.addressLine, a.city, a.state, a.pincode]
        .filter(Boolean)
        .join(', ') + (a.phone ? ` (Ph: ${a.phone})` : '');
    }
    if (barcodeTextEl) barcodeTextEl.textContent = displayId;
    if (barcodeSvgEl) renderSvgBarcode(barcodeSvgEl, displayId);
    if (badgeStatusEl && record.statusLabel) badgeStatusEl.textContent = record.statusLabel;
    if (trackReturnBtn) {
      trackReturnBtn.href = `tracking.html?orderId=${encodeURIComponent(record.orderId || '')}`;
    }
    if (timelineEl) {
      const timeline = Array.isArray(record.timeline) ? record.timeline : [];
      if (!timeline.length) {
        timelineEl.innerHTML = '';
      } else {
        timelineEl.innerHTML = `
          <div style="font-size: 12px; font-weight: 700; color: #0f172a; margin-bottom: 6px;">${escapeHtml(getI18nText('p108_timeline_label', 'Case Timeline'))}</div>
          <ol style="margin: 0; padding-left: 18px; font-size: 12px; color: #565959; display: grid; gap: 4px;">
            ${timeline.map((entry) => `
              <li>
                <strong style="color: #0f172a;">${escapeHtml(entry && entry.label ? entry.label : (entry && entry.status) || 'Update')}</strong>
                ${entry && entry.createdAt ? ` · ${escapeHtml(formatDateLabel(entry.createdAt))}` : ''}
                ${entry && entry.note ? ` — ${escapeHtml(entry.note)}` : ''}
              </li>
            `).join('')}
          </ol>
        `;
      }
    }
  }

  // --- PHASE 108: RMA HISTORY ---
  function renderExistingCases(cases) {
    const section = document.getElementById('returnsHistorySection');
    const list = document.getElementById('returnsHistoryList');
    if (!section || !list) return;
    if (!Array.isArray(cases) || cases.length === 0) {
      section.style.display = 'none';
      list.innerHTML = '';
      return;
    }

    section.style.display = 'block';
    list.innerHTML = cases.map((item) => {
      const timeline = Array.isArray(item.timeline) ? item.timeline : [];
      const timelineMarkup = timeline.length
        ? timeline.map((entry) => `
            <li>
              <strong style="color: #0f172a;">${escapeHtml(entry && entry.label ? entry.label : (entry && entry.status) || 'Update')}</strong>
              ${entry && entry.createdAt ? ` · ${escapeHtml(formatDateLabel(entry.createdAt))}` : ''}
              ${entry && entry.note ? ` — ${escapeHtml(entry.note)}` : ''}
            </li>
          `).join('')
        : `<li>${escapeHtml(getI18nText('p108_no_timeline', 'No timeline updates yet.'))}</li>`;
      const resolution = item.resolutionLabel || item.resolution || '';
      const destination = item.refundDestinationLabel || item.refundDestination || '';
      return `
        <article class="returns-history-case" data-case-id="${escapeHtml(item.id || '')}" style="border: 1px solid #d5d9d9; border-radius: 10px; padding: 14px; margin-bottom: 12px; background: #ffffff; overflow-wrap: anywhere;">
          <div style="display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; align-items: center;">
            <div>
              <div style="font-size: 12px; color: #565959; font-weight: 700;">${escapeHtml(getI18nText('p108_rma_label', 'RMA Number'))}</div>
              <strong style="font-size: 15px; color: #0f172a;">${escapeHtml(item.rmaNumber || item.id || '')}</strong>
            </div>
            <span class="returns-slip-badge" style="margin: 0;">${escapeHtml(item.statusLabel || item.status || '')}</span>
          </div>
          <div style="display: grid; gap: 4px; margin-top: 10px; font-size: 13px; color: #565959;">
            <div><strong style="color: #0f172a;">${escapeHtml(item.typeLabel || item.type || '')}</strong> · ${escapeHtml(resolution)}${destination ? ` · ${escapeHtml(destination)}` : ''}</div>
            <div>${escapeHtml(getI18nText('p108_reason_label', 'Reason'))}: ${escapeHtml(item.reasonLabel || item.reason || '')}</div>
            <div>${escapeHtml(getI18nText('p108_refund_label', 'Refund'))}: ${escapeHtml(money(item.refundAmount || 0))}</div>
          </div>
          <div style="margin-top: 10px;">
            <div style="font-size: 12px; font-weight: 700; color: #0f172a; margin-bottom: 4px;">${escapeHtml(getI18nText('p108_timeline_label', 'Case Timeline'))}</div>
            <ol style="margin: 0; padding-left: 18px; font-size: 12px; color: #565959; display: grid; gap: 4px;">${timelineMarkup}</ol>
          </div>
        </article>
      `;
    }).join('');
  }

  async function loadExistingCases() {
    const token = getAuthToken();
    if (!token) {
      renderExistingCases([]);
      return [];
    }
    try {
      const orderId = getOrderIdFromUrl();
      const query = orderId ? `?orderId=${encodeURIComponent(orderId)}` : '';
      const data = await apiRequest(`/after-sales/my${query}`, { method: 'GET' });
      existingCases = Array.isArray(data.cases) ? data.cases : [];
      renderExistingCases(existingCases);
      return existingCases;
    } catch (error) {
      existingCases = [];
      return [];
    }
  }

  // --- ATTACH EVENT LISTENERS ---
  function setupEventListeners() {
    if (listenersAttached) return;
    listenersAttached = true;

    // Step 1: Return Reason selection validation
    const reasonCards = document.querySelectorAll('#step1ReasonsList .returns-option-card');
    const continueBtn1 = document.getElementById('step1ContinueBtn');

    reasonCards.forEach((card) => {
      const radio = card.querySelector('input[name="returnReason"]');
      if (!radio) return;

      const handleSelect = () => {
        radio.checked = true;
        selectedReason = radio.value;

        // Update selected visual state
        reasonCards.forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');

        // VALIDATION: Activate Continue button immediately upon selection!
        if (continueBtn1) {
          continueBtn1.disabled = false;
        }
      };

      card.addEventListener('click', handleSelect);
      radio.addEventListener('change', handleSelect);
    });

    if (continueBtn1) {
      continueBtn1.addEventListener('click', () => {
        if (!selectedReason) {
          showToast('Please select a return reason first.', 'error');
          return;
        }
        goToStep(2);
      });
    }

    // Step 2: Resolution selection
    const resCards = document.querySelectorAll('#step2ResolutionList .returns-option-card');
    const continueBtn2 = document.getElementById('step2ContinueBtn');
    const backBtn2 = document.getElementById('step2BackBtn');

    resCards.forEach((card) => {
      const radio = card.querySelector('input[name="returnResolution"]');
      if (!radio) return;

      const handleSelect = () => {
        radio.checked = true;
        selectedResolution = radio.value;
        resCards.forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');
      };

      card.addEventListener('click', handleSelect);
      radio.addEventListener('change', handleSelect);
    });

    if (backBtn2) {
      backBtn2.addEventListener('click', () => goToStep(1));
    }
    if (continueBtn2) {
      continueBtn2.addEventListener('click', () => goToStep(3));
    }

    // Step 3: Pickup schedule & Address
    const slotCards = document.querySelectorAll('input[name="pickupSlot"]');
    slotCards.forEach((radio) => {
      const card = radio.closest('.returns-option-card');
      const handleSlot = () => {
        radio.checked = true;
        selectedSlot = radio.value;
        document.querySelectorAll('input[name="pickupSlot"]').forEach(r => {
          r.closest('.returns-option-card')?.classList.remove('selected');
        });
        card?.classList.add('selected');
      };
      card?.addEventListener('click', handleSlot);
      radio.addEventListener('change', handleSlot);
    });

    const backBtn3 = document.getElementById('step3BackBtn');
    const submitBtn3 = document.getElementById('step3SubmitBtn');
    const sendOtpBtn = document.getElementById('sendReturnOtpBtn');
    const otpInput = document.getElementById('returnOtpInput');

    if (backBtn3) {
      backBtn3.addEventListener('click', () => goToStep(2));
    }
    if (submitBtn3) {
      submitBtn3.addEventListener('click', submitReturnRequest);
    }
    if (sendOtpBtn) {
      sendOtpBtn.addEventListener('click', requestReturnOtp);
    }
    if (otpInput) {
      otpInput.addEventListener('input', () => {
        otpInput.value = String(otpInput.value || '').replace(/\D/g, '').slice(0, 6);
      });
    }

    // Address Change Modal
    const changeAddressBtn = document.getElementById('changeAddressBtn');
    const addressModal = document.getElementById('addressEditModal');
    const modalCancelBtn = document.getElementById('modalCancelAddressBtn');
    const modalSaveBtn = document.getElementById('modalSaveAddressBtn');

    if (changeAddressBtn && addressModal) {
      changeAddressBtn.addEventListener('click', () => {
        // Pre-fill modal
        document.getElementById('modalNameInput').value = pickupAddress.fullName;
        document.getElementById('modalAddressLineInput').value = pickupAddress.addressLine;
        document.getElementById('modalCityInput').value = pickupAddress.city;
        document.getElementById('modalStateInput').value = pickupAddress.state;
        document.getElementById('modalPincodeInput').value = pickupAddress.pincode;
        document.getElementById('modalPhoneInput').value = pickupAddress.phone;
        addressModal.style.display = 'flex';
      });
    }

    if (modalCancelBtn && addressModal) {
      modalCancelBtn.addEventListener('click', () => {
        addressModal.style.display = 'none';
      });
    }

    if (modalSaveBtn && addressModal) {
      modalSaveBtn.addEventListener('click', () => {
        pickupAddress.fullName = document.getElementById('modalNameInput')?.value || pickupAddress.fullName;
        pickupAddress.addressLine = document.getElementById('modalAddressLineInput')?.value || pickupAddress.addressLine;
        pickupAddress.city = document.getElementById('modalCityInput')?.value || pickupAddress.city;
        pickupAddress.state = document.getElementById('modalStateInput')?.value || pickupAddress.state;
        pickupAddress.pincode = document.getElementById('modalPincodeInput')?.value || pickupAddress.pincode;
        pickupAddress.phone = document.getElementById('modalPhoneInput')?.value || pickupAddress.phone;

        updatePickupAddressDisplay();
        addressModal.style.display = 'none';
        showToast('Pickup address updated successfully!', 'success');
      });
    }

    // Photo Upload Simulator
    const uploadBox = document.getElementById('step1UploadBox');
    const fileInput = document.getElementById('step1FileInput');
    const photoPreviews = document.getElementById('step1PhotoPreviews');

    if (uploadBox && fileInput) {
      uploadBox.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        files.forEach((file) => {
          const reader = new FileReader();
          reader.onload = (re) => {
            const dataUrl = re.target.result;
            uploadedPhotos.push(dataUrl);

            if (photoPreviews) {
              const wrap = document.createElement('div');
              wrap.className = 'returns-photo-thumb-wrap';
              wrap.innerHTML = `
                <img src="${dataUrl}" alt="Issue Photo" loading="lazy" decoding="async" width="300" height="300">
                <button type="button" class="returns-photo-remove" title="Remove photo">&times;</button>
              `;
              wrap.querySelector('.returns-photo-remove').addEventListener('click', (ev) => {
                ev.stopPropagation();
                wrap.remove();
                uploadedPhotos = uploadedPhotos.filter(p => p !== dataUrl);
              });
              photoPreviews.appendChild(wrap);
            }
          };
          reader.readAsDataURL(file);
        });
      });
    }

    // Step 4: Print Slip
    const printBtn = document.getElementById('printSlipBtn');
    if (printBtn) {
      printBtn.addEventListener('click', () => {
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
          window.print();
        }
      });
    }
  }

  // --- INITIALIZATION ---
  async function init() {
    const order = await resolveOrder();
    const emptyStateEl = document.getElementById('returnsEmptyState');
    const wizardContainerEl = document.getElementById('returnsWizardContainer');

    const cases = await loadExistingCases();

    if (!order) {
      if (emptyStateEl) emptyStateEl.style.display = 'block';
      if (wizardContainerEl) wizardContainerEl.style.display = 'none';
      return;
    }

    if (emptyStateEl) emptyStateEl.style.display = 'none';
    if (wizardContainerEl) wizardContainerEl.style.display = 'block';

    populateOrderDetails(order);
    setupEventListeners();

    const orderId = String(order.id || '').trim();
    const existingForOrder = orderId
      ? cases.find((item) => String(item && item.orderId || '').trim() === orderId)
      : null;

    if (existingForOrder) {
      const record = buildRecordFromCase(existingForOrder, order);
      populateReturnSlip(record);
      goToStep(4);
      return;
    }

    goToStep(1);
  }

  // Expose public API for testing and programmatic use
  if (typeof window !== 'undefined') {
    window.ElectroMartReturns = {
      init,
      goToStep,
      resolveOrder,
      requestReturnOtp,
      submitReturnRequest,
      loadExistingCases,
      getReasonLabel,
      getResolutionLabel,
      renderSvgBarcode,
      get state() {
        return {
          currentOrder,
          currentItem,
          currentStep,
          selectedReason,
          selectedResolution,
          selectedDate,
          selectedSlot,
          pickupAddress,
          uploadedPhotos,
          otpChallengeId,
          otpPreview,
          otpSerialNumbers,
          existingCases
        };
      }
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  // CommonJS export for headless node unit tests
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      loadReturns,
      saveReturns,
      loadOfflineOrders,
      saveOfflineOrders,
      loadWalletBalance,
      saveWalletBalance,
      getReasonLabel,
      getResolutionLabel,
      renderSvgBarcode
    };
  }
})();
