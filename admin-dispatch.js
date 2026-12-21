/**
 * ElectroMart Admin Dispatch Desk - Phase 104
 * National Order Operations & Dispatch Desk:
 *  - Pan-India courier assignment (Delhivery, BlueDart, Shiprocket, DTDC, Ecom Express)
 *  - AWB generation/validation and manifest batching
 *  - Live dispatch lifecycle: Confirmed -> Packed -> Manifested -> In Transit ->
 *    Out for Delivery -> Delivered
 *  - IGST vs CGST + SGST GST tax invoice preview, print and HTML download
 *  - WhatsApp / SMS / Email dispatch alert previews in 11 Indian languages
 *
 * Reads from /api/admin/dispatch/* when an admin bearer token is present and
 * falls back safely to the local Seller Central order seed so the desk remains
 * usable offline and during unauthenticated smoke checks.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'electromart_dispatch_local_v1';
  const STAGES = ['confirmed', 'packed', 'manifested', 'in_transit', 'out_for_delivery', 'delivered'];
  const STAGE_LABELS = {
    confirmed: 'Confirmed',
    packed: 'Packed',
    manifested: 'Manifested',
    in_transit: 'In Transit',
    out_for_delivery: 'Out for Delivery',
    delivered: 'Delivered',
    cancelled: 'Cancelled'
  };
  const ORDER_STATUS_TO_STAGE = {
    pending: 'confirmed',
    processing: 'confirmed',
    confirmed: 'confirmed',
    packed: 'packed',
    manifested: 'manifested',
    shipped: 'in_transit',
    in_transit: 'in_transit',
    out_for_delivery: 'out_for_delivery',
    delivered: 'delivered',
    cancelled: 'cancelled'
  };
  const STAGE_TO_ORDER_STATUS = {
    confirmed: 'processing',
    packed: 'packed',
    manifested: 'packed',
    in_transit: 'shipped',
    out_for_delivery: 'out_for_delivery',
    delivered: 'delivered'
  };
  const COURIERS = [
    { id: 'delhivery', name: 'Delhivery', code: 'DLV', awbPrefix: 'DLV', serviceLevels: ['Surface', 'Express', 'Air'] },
    { id: 'bluedart', name: 'BlueDart', code: 'BDT', awbPrefix: 'BD', serviceLevels: ['Air', 'Express', 'Surface'] },
    { id: 'shiprocket', name: 'Shiprocket', code: 'SRK', awbPrefix: 'SR', serviceLevels: ['Surface', 'Express', 'Air'] },
    { id: 'dtdc', name: 'DTDC', code: 'DTD', awbPrefix: 'DTDC', serviceLevels: ['Surface', 'Express'] },
    { id: 'ecom-express', name: 'Ecom Express', code: 'ECM', awbPrefix: 'EE', serviceLevels: ['Surface', 'Express'] }
  ];
  const PIN_PREFIX_STATE = {
    11: 'Delhi', 12: 'Haryana', 13: 'Haryana', 14: 'Punjab', 15: 'Punjab', 16: 'Punjab',
    17: 'Himachal Pradesh', 18: 'Jammu and Kashmir', 19: 'Jammu and Kashmir',
    20: 'Uttar Pradesh', 21: 'Uttar Pradesh', 22: 'Uttar Pradesh', 23: 'Uttar Pradesh',
    24: 'Uttar Pradesh', 25: 'Uttar Pradesh', 26: 'Uttar Pradesh', 27: 'Uttar Pradesh', 28: 'Uttar Pradesh',
    30: 'Rajasthan', 31: 'Rajasthan', 32: 'Rajasthan', 33: 'Rajasthan', 34: 'Rajasthan',
    36: 'Gujarat', 37: 'Gujarat', 38: 'Gujarat', 39: 'Gujarat',
    40: 'Maharashtra', 41: 'Maharashtra', 42: 'Maharashtra', 43: 'Maharashtra', 44: 'Maharashtra',
    45: 'Madhya Pradesh', 46: 'Madhya Pradesh', 47: 'Madhya Pradesh', 48: 'Madhya Pradesh',
    49: 'Chhattisgarh', 50: 'Telangana', 51: 'Andhra Pradesh', 52: 'Andhra Pradesh', 53: 'Andhra Pradesh',
    56: 'Karnataka', 57: 'Karnataka', 58: 'Karnataka', 59: 'Karnataka',
    60: 'Tamil Nadu', 61: 'Tamil Nadu', 62: 'Tamil Nadu', 63: 'Tamil Nadu', 64: 'Tamil Nadu',
    67: 'Kerala', 68: 'Kerala', 69: 'Kerala',
    70: 'West Bengal', 71: 'West Bengal', 72: 'West Bengal', 73: 'West Bengal', 74: 'West Bengal',
    75: 'Odisha', 76: 'Odisha', 77: 'Odisha', 78: 'Assam', 79: 'Assam',
    80: 'Bihar', 81: 'Bihar', 82: 'Bihar', 83: 'Bihar', 84: 'Bihar', 85: 'Bihar',
    90: 'Uttar Pradesh', 91: 'Uttar Pradesh', 92: 'Uttar Pradesh', 93: 'Uttar Pradesh',
    94: 'Uttar Pradesh', 95: 'Uttar Pradesh', 96: 'Uttar Pradesh', 97: 'Uttar Pradesh',
    98: 'Uttar Pradesh', 99: 'Uttar Pradesh'
  };
  const NE_PIN_STATE = {
    790: 'Arunachal Pradesh', 791: 'Arunachal Pradesh', 792: 'Arunachal Pradesh',
    793: 'Meghalaya', 794: 'Meghalaya', 795: 'Manipur', 796: 'Mizoram',
    797: 'Nagaland', 798: 'Tripura'
  };
  const STATE_CODES = {
    delhi: '07', haryana: '06', punjab: '03', 'himachal pradesh': '02', 'jammu and kashmir': '01',
    'uttar pradesh': '09', rajasthan: '08', gujarat: '24', maharashtra: '27',
    'madhya pradesh': '23', chhattisgarh: '22', telangana: '36', 'andhra pradesh': '37',
    karnataka: '29', 'tamil nadu': '33', kerala: '32', 'west bengal': '19', odisha: '21',
    assam: '18', bihar: '10', 'arunachal pradesh': '12', meghalaya: '17', manipur: '14',
    mizoram: '15', nagaland: '13', tripura: '16'
  };
  const SELLER_WAREHOUSE_STATE = 'Delhi';

  const state = {
    orders: [],
    manifests: [],
    selected: new Set(),
    search: '',
    stageFilter: 'all',
    courierFilter: 'all',
    apiAvailable: false,
    couriers: COURIERS,
    activeOrderId: '',
    alertTemplates: null,
    alertOrderId: '',
    invoiceOrderId: '',
    invoiceHtml: '',
    lastManifest: null
  };

  function $(id) { return document.getElementById(id); }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function asNumber(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : (fallback || 0);
  }

  function round2(value) {
    return Math.round((asNumber(value) + Number.EPSILON) * 100) / 100;
  }

  function formatInr(value) {
    const amount = asNumber(value);
    try {
      return '\u20B9' + amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    } catch (e) {
      return '\u20B9' + amount.toFixed(2);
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
      value = window.EM_ADMIN && typeof window.EM_ADMIN.t === 'function'
        ? window.EM_ADMIN.t(key, fallback || key)
        : (fallback || key);
    }
    if (vars && typeof vars === 'object') {
      Object.keys(vars).forEach((name) => {
        value = value.replace(new RegExp('\\{' + name + '\\}', 'g'), String(vars[name]));
      });
    }
    return value;
  }

  function notify(message, type) {
    if (window.EM_ADMIN && typeof window.EM_ADMIN.showToast === 'function') {
      window.EM_ADMIN.showToast(message, type || 'info');
    }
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
    const isDemoToken = (token) => String(token || '') === 'demo_admin_jwt_token';
    try {
      if (window.EM_ADMIN && typeof window.EM_ADMIN.getSession === 'function') {
        const session = window.EM_ADMIN.getSession();
        if (session && session.token && !isDemoToken(session.token)) return 'Bearer ' + session.token;
      }
    } catch (e) {}
    try {
      const raw = localStorage.getItem('electromart_auth_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.token && !isDemoToken(parsed.token)) return 'Bearer ' + parsed.token;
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
      const error = new Error((body && body.message) || t('p104_request_failed', 'Request failed. Please try again.'));
      error.status = response.status;
      error.code = body && body.code;
      throw error;
    }
    return body;
  }

  /* ------------------------------------------------------------------
     Client-side dispatch helpers (mirror backend dispatchDesk.js)
     ------------------------------------------------------------------ */
  function inferStateFromPincode(pincode) {
    const pin = String(pincode || '').trim();
    if (!/^[1-9][0-9]{5}$/.test(pin)) return '';
    const firstThree = pin.slice(0, 3);
    if (NE_PIN_STATE[firstThree]) return NE_PIN_STATE[firstThree];
    return PIN_PREFIX_STATE[Number(pin.slice(0, 2))] || '';
  }

  function stateCodeFor(stateName) {
    return STATE_CODES[String(stateName || '').trim().toLowerCase()] || '';
  }

  function findCourier(value) {
    const raw = String(value || '').trim().toLowerCase();
    if (!raw) return null;
    const normalized = raw.replace(/[\s_]+/g, '-');
    return COURIERS.find((c) => c.id === normalized || c.id === raw
      || c.name.toLowerCase() === raw || c.code.toLowerCase() === raw
      || c.name.toLowerCase().replace(/[\s-]+/g, '') === raw.replace(/[\s-]+/g, '')) || null;
  }

  function extractPincode(order) {
    const o = order || {};
    const candidates = [
      o.shippingAddress && typeof o.shippingAddress === 'object' ? (o.shippingAddress.pincode || o.shippingAddress.pinCode || o.shippingAddress.zip) : '',
      o.customer && o.customer.pincode,
      o.pincode,
      typeof o.shippingAddress === 'string' ? o.shippingAddress : '',
      o.customer && typeof o.customer.address === 'string' ? o.customer.address : ''
    ];
    for (const candidate of candidates) {
      const match = String(candidate || '').match(/\b([1-9][0-9]{5})\b/);
      if (match) return match[1];
    }
    return '';
  }

  function resolveStage(order) {
    const o = order || {};
    const explicit = String(o.dispatchStage || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (STAGES.includes(explicit) || explicit === 'cancelled') return explicit;
    const mapped = ORDER_STATUS_TO_STAGE[String(o.status || '').trim().toLowerCase()];
    return mapped || 'confirmed';
  }

  function buildLocalView(order) {
    const o = order || {};
    const stage = resolveStage(o);
    const customer = o.customer && typeof o.customer === 'object' ? o.customer : {};
    const pincode = extractPincode(o);
    const warehouseState = o.warehouseState || (o.dispatch && o.dispatch.warehouseState) || SELLER_WAREHOUSE_STATE;
    const address = o.shippingAddress;
    const explicitState = (address && typeof address === 'object' && (address.state || address.stateName))
      || customer.state || o.placeOfSupply || '';
    const placeOfSupply = String(explicitState || inferStateFromPincode(pincode) || warehouseState).trim();
    const intra = placeOfSupply.toLowerCase() === String(warehouseState).toLowerCase();
    const courierName = String(o.courierName || o.courier || (o.dispatch && o.dispatch.courierName) || '').trim();
    const partner = findCourier(o.courierId || (o.dispatch && o.dispatch.courierId) || courierName);
    const awb = String(o.trackingNumber || o.awb || (o.dispatch && o.dispatch.awb) || '').trim();
    const items = Array.isArray(o.items) ? o.items : [];
    return {
      id: String(o.id || ''),
      createdAt: String(o.createdAt || ''),
      status: String(o.status || ''),
      dispatchStage: stage,
      dispatchStageLabel: STAGE_LABELS[stage] || stage,
      customer: {
        name: String(o.customerName || customer.name || 'Customer'),
        email: String(o.customerEmail || customer.email || ''),
        phone: String(o.customerPhone || customer.phone || ''),
        city: String(o.city || customer.city || ''),
        pincode
      },
      shippingAddress: o.shippingAddress || '',
      items,
      itemCount: items.reduce((sum, item) => sum + (asNumber(item && item.quantity, 1) || 1), 0),
      total: asNumber(o.total),
      paymentMethod: String(o.paymentMethod || ''),
      paymentStatus: String(o.paymentStatus || ''),
      courierId: partner ? partner.id : String(o.courierId || ''),
      courierName,
      trackingNumber: awb,
      awb,
      estimatedDelivery: String(o.estimatedDelivery || (o.dispatch && o.dispatch.estimatedDelivery) || ''),
      serviceLevel: String(o.serviceLevel || (o.dispatch && o.dispatch.serviceLevel) || 'Surface'),
      manifestId: String(o.manifestId || (o.dispatch && o.dispatch.manifestId) || ''),
      warehouseState,
      warehouseStateCode: stateCodeFor(warehouseState),
      placeOfSupply,
      placeOfSupplyCode: stateCodeFor(placeOfSupply),
      pincode,
      taxType: intra ? 'CGST_SGST' : 'IGST',
      taxTypeLabel: intra ? 'CGST + SGST' : 'IGST',
      isInterState: !intra
    };
  }

  function generateLocalAwb(courierId) {
    const partner = findCourier(courierId) || COURIERS[0];
    const now = new Date();
    const datePart = String(now.getUTCFullYear()).slice(-2)
      + String(now.getUTCMonth() + 1).padStart(2, '0')
      + String(now.getUTCDate()).padStart(2, '0');
    const randomPart = String(Math.floor(100000 + Math.random() * 900000));
    return partner.awbPrefix + datePart + randomPart;
  }

  function generateManifestNumber() {
    const now = new Date();
    const stamp = String(now.getUTCFullYear())
      + String(now.getUTCMonth() + 1).padStart(2, '0')
      + String(now.getUTCDate()).padStart(2, '0');
    return 'MAN-' + stamp + '-' + String(Math.floor(1000 + Math.random() * 9000));
  }

  function validateAwb(value) {
    const awb = String(value || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!awb) return { ok: false, awb, message: t('p104_awb_required', 'AWB tracking number is required.') };
    if (awb.length < 8 || awb.length > 32) {
      return { ok: false, awb, message: t('p104_awb_length', 'AWB tracking number must be 8 to 32 characters long.') };
    }
    if (!/^[A-Z0-9][A-Z0-9-]*[A-Z0-9]$/.test(awb)) {
      return { ok: false, awb, message: t('p104_awb_chars', 'AWB tracking number may contain only letters, digits and hyphens.') };
    }
    return { ok: true, awb, message: '' };
  }

  function numberToWords(value) {
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
      'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    function belowHundred(n) {
      if (n < 20) return ones[n];
      return (tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '')).trim();
    }
    function belowThousand(n) {
      if (n < 100) return belowHundred(n);
      return (ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + belowHundred(n % 100) : '')).trim();
    }
    let n = Math.floor(Math.abs(asNumber(value)));
    if (n === 0) return 'Rupees Zero Only';
    const parts = [];
    const crore = Math.floor(n / 10000000); n %= 10000000;
    const lakh = Math.floor(n / 100000); n %= 100000;
    const thousand = Math.floor(n / 1000); n %= 1000;
    if (crore) parts.push(belowThousand(crore) + ' Crore');
    if (lakh) parts.push(belowThousand(lakh) + ' Lakh');
    if (thousand) parts.push(belowThousand(thousand) + ' Thousand');
    if (n) parts.push(belowThousand(n));
    return 'Rupees ' + parts.join(' ').trim() + ' Only';
  }

  function resolveLocalHsn(item) {
    const direct = String(item.hsnCode || item.hsnSac || '').trim();
    if (direct) return direct;
    try {
      const map = window.EM_CATALOG_MAP || {};
      const catalog = window.EM_CATALOG || [];
      const keys = [item.productId, item.id, item.name].filter(Boolean);
      for (const key of keys) {
        const hit = map[key] || map[String(key).toLowerCase()];
        if (hit && hit.hsnCode) return String(hit.hsnCode);
      }
      if (item.name) {
        const lower = String(item.name).toLowerCase();
        const byName = catalog.find((p) => String(p && p.name || '').toLowerCase() === lower);
        if (byName && byName.hsnCode) return String(byName.hsnCode);
      }
    } catch (e) {}
    const blob = [item.name, item.title, item.category].filter(Boolean).join(' ').toLowerCase();
    if (/laptop|notebook|macbook|computer|desktop|tablet|monitor/.test(blob)) return '84713010';
    if (/mobile|smartphone|phone|galaxy|iphone|redmi|oneplus|pixel/.test(blob)) return '85171300';
    if (/headphone|earphone|speaker|soundbar|audio|buds|earbuds|headset/.test(blob)) return '85183000';
    if (/battery|charger|power bank|adapter/.test(blob)) return '85076000';
    if (/keyboard|mouse|printer|scanner/.test(blob)) return '84716060';
    return '85171300';
  }

  function buildLocalInvoice(view, rawOrder) {
    const o = rawOrder || {};
    const isIntra = view.taxType === 'CGST_SGST';
    const rawItems = Array.isArray(view.items) ? view.items : [];
    const lines = rawItems.map((item, index) => {
      const qty = asNumber(item.quantity || item.qty, 1) || 1;
      const unitPrice = asNumber(item.price !== undefined ? item.price : item.unitPrice);
      const lineTotal = asNumber(item.lineTotal !== undefined ? item.lineTotal : item.total, unitPrice * qty);
      const rawRate = asNumber(item.gstRate, 0.18);
      const gstRate = rawRate > 0 ? (rawRate <= 1 ? round2(rawRate * 100) : round2(rawRate)) : 18;
      return {
        sl: index + 1,
        productId: String(item.productId || item.id || ''),
        name: String(item.name || item.title || 'Item'),
        quantity: qty,
        unitPrice,
        lineTotal,
        taxableValue: lineTotal,
        hsnCode: resolveLocalHsn(item),
        gstRate,
        cgstAmount: 0, sgstAmount: 0, igstAmount: 0,
        total: lineTotal
      };
    });
    const taxableValue = round2(lines.reduce((sum, l) => sum + l.taxableValue, 0));
    const computedTax = round2(lines.reduce((sum, l) => sum + (l.taxableValue * l.gstRate) / 100, 0));
    const declaredTax = asNumber(o.tax);
    const taxTotal = declaredTax > 0 ? declaredTax : computedTax;
    const weights = lines.map((l) => l.taxableValue * (l.gstRate / 100));
    const weightSum = weights.reduce((a, b) => a + b, 0);
    let remainingTax = taxTotal;
    lines.forEach((line, index) => {
      const isLast = index === lines.length - 1;
      let lineTax;
      if (isLast) lineTax = round2(Math.max(0, remainingTax));
      else if (weightSum > 0) lineTax = round2((taxTotal * weights[index]) / weightSum);
      else if (lines.length) lineTax = round2(taxTotal / lines.length);
      else lineTax = 0;
      lineTax = round2(Math.min(lineTax, Math.max(0, remainingTax)));
      remainingTax = round2(Math.max(0, remainingTax - lineTax));
      if (isIntra) {
        const cgst = round2(lineTax / 2);
        line.cgstAmount = cgst;
        line.sgstAmount = round2(lineTax - cgst);
      } else {
        line.igstAmount = lineTax;
      }
      line.total = round2(line.taxableValue + lineTax);
    });
    const cgstTotal = round2(lines.reduce((s, l) => s + l.cgstAmount, 0));
    const sgstTotal = round2(lines.reduce((s, l) => s + l.sgstAmount, 0));
    const igstTotal = round2(lines.reduce((s, l) => s + l.igstAmount, 0));
    const shipping = asNumber(o.shipping);
    const grandTotal = asNumber(o.total) > 0 ? asNumber(o.total) : round2(taxableValue + shipping + cgstTotal + sgstTotal + igstTotal);
    const hsnMap = new Map();
    lines.forEach((line) => {
      const key = line.hsnCode + '|' + line.gstRate;
      const row = hsnMap.get(key) || { hsnCode: line.hsnCode, gstRate: line.gstRate, taxableValue: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, total: 0 };
      row.taxableValue = round2(row.taxableValue + line.taxableValue);
      row.cgstAmount = round2(row.cgstAmount + line.cgstAmount);
      row.sgstAmount = round2(row.sgstAmount + line.sgstAmount);
      row.igstAmount = round2(row.igstAmount + line.igstAmount);
      row.total = round2(row.total + line.total);
      hsnMap.set(key, row);
    });
    const address = typeof view.shippingAddress === 'object' && view.shippingAddress
      ? [view.shippingAddress.addressLine || view.shippingAddress.street, view.shippingAddress.city, view.shippingAddress.state, view.shippingAddress.pincode].filter(Boolean).join(', ')
      : String(view.shippingAddress || [view.customer.city, view.placeOfSupply, view.pincode].filter(Boolean).join(', '));
    const issuedAt = view.createdAt || new Date().toISOString();
    return {
      invoiceNumber: 'EM-INV-' + String(view.id || '').replace(/[^A-Za-z0-9]/g, '').slice(-10) + '-' + issuedAt.slice(0, 10).replace(/-/g, ''),
      orderId: view.id,
      issuedAt,
      invoiceDate: issuedAt.slice(0, 10),
      seller: {
        legalName: 'ElectroMart Retail Private Limited',
        tradeName: 'ElectroMart',
        address: 'ElectroMart Fulfilment Centre, Okhla Industrial Estate, New Delhi 110020',
        state: view.warehouseState,
        stateCode: view.warehouseStateCode || '07',
        gstin: '07AAECE1234F1Z5',
        pan: 'AAECE1234F',
        email: 'billing@electromart.in',
        phone: '+91 1800 123 4567'
      },
      warehouse: {
        name: 'ElectroMart ' + view.warehouseState + ' Fulfilment Centre',
        state: view.warehouseState,
        stateCode: view.warehouseStateCode || '07',
        gstin: '07AAECE1234F1Z5'
      },
      warehouseState: view.warehouseState,
      warehouseStateCode: view.warehouseStateCode || '07',
      placeOfSupply: view.placeOfSupply,
      placeOfSupplyCode: view.placeOfSupplyCode,
      sellerGstin: '07AAECE1234F1Z5',
      buyerGstin: 'URP',
      buyer: {
        name: view.customer.name,
        email: view.customer.email,
        mobile: view.customer.phone,
        address,
        gstin: 'URP',
        gstinStatus: 'unregistered',
        state: view.placeOfSupply
      },
      customerName: view.customer.name,
      shippingAddress: address,
      paymentMethod: view.paymentMethod || 'Prepaid',
      paymentStatus: view.paymentStatus || 'paid',
      items: lines,
      hsnSummary: Array.from(hsnMap.values()),
      taxableValue,
      discount: 0,
      shipping,
      cgstTotal,
      sgstTotal,
      igstTotal,
      gstTotal: round2(cgstTotal + sgstTotal + igstTotal),
      grandTotal,
      total: grandTotal,
      taxType: view.taxType,
      taxTypeLabel: view.taxTypeLabel,
      isInterState: !isIntra,
      invoiceType: 'B2C',
      amountInWords: numberToWords(grandTotal),
      dispatch: {
        courierName: view.courierName,
        trackingNumber: view.awb,
        estimatedDelivery: view.estimatedDelivery,
        stage: view.dispatchStage,
        manifestId: view.manifestId
      },
      declaration: 'We declare that this invoice shows the actual price of the goods/services described and that all particulars are true and correct as per GST requirements.',
      printedAt: new Date().toISOString(),
      _local: true
    };
  }

  function buildLocalInvoiceHtml(inv) {
    const isIntra = inv.taxType === 'CGST_SGST';
    const itemRows = (inv.items || []).map((item, index) => `
      <tr>
        <td>${index + 1}</td>
        <td><strong>${esc(item.name)}</strong><br><span class="muted">SKU: ${esc(item.productId || 'N/A')}</span></td>
        <td>${esc(item.hsnCode)}</td>
        <td>${esc(item.quantity)}</td>
        <td class="num">${esc(formatInr(item.unitPrice))}</td>
        <td class="num">${esc(formatInr(item.taxableValue))}</td>
        <td class="num">${esc(item.gstRate)}%</td>
        <td class="num">${esc(formatInr(item.cgstAmount))}</td>
        <td class="num">${esc(formatInr(item.sgstAmount))}</td>
        <td class="num">${esc(formatInr(item.igstAmount))}</td>
        <td class="num"><strong>${esc(formatInr(item.total))}</strong></td>
      </tr>`).join('');
    const hsnRows = (inv.hsnSummary || []).map((row) => `
      <tr>
        <td>${esc(row.hsnCode)}</td>
        <td class="num">${esc(row.gstRate)}%</td>
        <td class="num">${esc(formatInr(row.taxableValue))}</td>
        <td class="num">${esc(formatInr(row.cgstAmount))}</td>
        <td class="num">${esc(formatInr(row.sgstAmount))}</td>
        <td class="num">${esc(formatInr(row.igstAmount))}</td>
        <td class="num"><strong>${esc(formatInr(row.total))}</strong></td>
      </tr>`).join('');
    const taxRows = isIntra
      ? `<tr><td>CGST Total</td><td class="num">${esc(formatInr(inv.cgstTotal))}</td></tr>
         <tr><td>SGST Total</td><td class="num">${esc(formatInr(inv.sgstTotal))}</td></tr>`
      : `<tr><td>IGST Total</td><td class="num">${esc(formatInr(inv.igstTotal))}</td></tr>`;
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ElectroMart GST Tax Invoice ${esc(inv.invoiceNumber)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px; font-family: Arial, Helvetica, sans-serif; color: #0f172a; background: #f8fafc; }
    .sheet { max-width: 1080px; margin: 0 auto; background: #fff; border: 1px solid #dbe3ec; border-radius: 12px; padding: 28px; }
    .top { display: flex; justify-content: space-between; gap: 20px; border-bottom: 2px solid #0f172a; padding-bottom: 16px; }
    .brand { font-size: 1.6rem; font-weight: 800; margin: 0; }
    .tag { font-size: 0.78rem; color: #475569; margin-top: 4px; }
    .title { text-align: right; }
    .title h1 { margin: 0; font-size: 1.25rem; }
    .badge { display: inline-block; margin-top: 6px; padding: 4px 10px; border-radius: 999px; background: #eef2ff; color: #1e3a8a; font-size: 0.75rem; font-weight: 700; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin-top: 18px; }
    .box { border: 1px solid #dbe3ec; border-radius: 10px; padding: 12px 14px; font-size: 0.84rem; line-height: 1.55; background: #fbfdff; }
    .box h2 { margin: 0 0 6px; font-size: 0.78rem; text-transform: uppercase; color: #475569; }
    .meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-top: 14px; font-size: 0.8rem; }
    .meta div { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; }
    .meta span { display: block; color: #64748b; font-size: 0.7rem; text-transform: uppercase; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 0.78rem; }
    th, td { border: 1px solid #dbe3ec; padding: 7px 8px; vertical-align: top; text-align: left; }
    th { background: #0f172a; color: #fff; }
    td.num, th.num { text-align: right; white-space: nowrap; }
    .muted { color: #64748b; font-size: 0.72rem; }
    .summary { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(260px, 0.8fr); gap: 16px; margin-top: 16px; }
    .totals td { border: none; padding: 4px 0; }
    .totals .grand td { border-top: 2px solid #0f172a; padding-top: 8px; font-size: 1rem; font-weight: 800; }
    .words { margin-top: 12px; padding: 10px 12px; border-radius: 8px; background: #f0fdf4; border: 1px solid #bbf7d0; font-size: 0.84rem; font-weight: 700; color: #166534; }
    .declaration { margin-top: 16px; font-size: 0.75rem; color: #475569; }
    .actions { max-width: 1080px; margin: 0 auto 14px; display: flex; justify-content: flex-end; }
    .btn { border: none; border-radius: 8px; padding: 10px 16px; font-weight: 700; cursor: pointer; background: #0f172a; color: #fff; }
    @media (max-width: 760px) { body { padding: 10px; } .sheet { padding: 16px; } .top, .summary { display: block; } .title { text-align: left; margin-top: 12px; } .grid, .meta { grid-template-columns: 1fr; } table { display: block; overflow-x: auto; } }
    @media print { body { padding: 0; background: #fff; } .actions { display: none !important; } .sheet { border: none; padding: 0; max-width: none; } }
  </style>
</head>
<body>
  <div class="actions"><button type="button" class="btn" onclick="window.print()">Print / Save as PDF</button></div>
  <main class="sheet">
    <div class="top">
      <div>
        <h1 class="brand">ElectroMart</h1>
        <div class="tag">${esc(inv.seller.legalName)}</div>
        <div class="tag">${esc(inv.seller.address)}</div>
        <div class="tag">GSTIN: ${esc(inv.seller.gstin)} | PAN: ${esc(inv.seller.pan)}</div>
      </div>
      <div class="title">
        <h1>TAX INVOICE</h1>
        <div class="tag">Invoice No: ${esc(inv.invoiceNumber)}</div>
        <div class="tag">Order ID: ${esc(inv.orderId)}</div>
        <div class="tag">Date: ${esc(String(inv.issuedAt).slice(0, 10))}</div>
        <span class="badge">${esc(inv.taxTypeLabel)}</span>
      </div>
    </div>
    <div class="grid">
      <section class="box">
        <h2>Seller / Warehouse</h2>
        <strong>${esc(inv.seller.legalName)}</strong><br>
        Warehouse: ${esc(inv.warehouse.name)}<br>
        Warehouse State: ${esc(inv.warehouseState)} (${esc(inv.warehouseStateCode)})<br>
        Seller GSTIN: ${esc(inv.sellerGstin)}<br>
        Place of Supply: ${esc(inv.placeOfSupply)} (${esc(inv.placeOfSupplyCode)})
      </section>
      <section class="box">
        <h2>Buyer / Shipping Address</h2>
        <strong>${esc(inv.buyer.name)}</strong><br>
        ${esc(inv.shippingAddress)}<br>
        ${inv.buyer.mobile ? 'Phone: ' + esc(inv.buyer.mobile) + '<br>' : ''}
        ${inv.buyer.email ? 'Email: ' + esc(inv.buyer.email) + '<br>' : ''}
        Buyer GSTIN: ${esc(inv.buyerGstin)} (B2C / URP)<br>
        Invoice Type: ${esc(inv.invoiceType)}
      </section>
    </div>
    <div class="meta">
      <div><span>Payment Method</span>${esc(String(inv.paymentMethod).toUpperCase())}</div>
      <div><span>Payment Status</span>${esc(inv.paymentStatus)}</div>
      <div><span>Courier Partner</span>${esc(inv.dispatch.courierName || 'Pending')}</div>
      <div><span>AWB Tracking</span>${esc(inv.dispatch.trackingNumber || 'Pending')}</div>
    </div>
    <table>
      <thead><tr><th class="num">#</th><th>Item Description</th><th class="num">HSN/SAC</th><th class="num">Qty</th><th class="num">Unit Price</th><th class="num">Taxable Value</th><th class="num">GST Rate</th><th class="num">CGST Amt</th><th class="num">SGST Amt</th><th class="num">IGST Amt</th><th class="num">Total</th></tr></thead>
      <tbody>${itemRows}</tbody>
    </table>
    <div class="summary">
      <section>
        <table>
          <thead><tr><th>HSN/SAC</th><th class="num">GST Rate</th><th class="num">Taxable Value</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th><th class="num">Total</th></tr></thead>
          <tbody>${hsnRows}</tbody>
        </table>
      </section>
      <section class="box">
        <h2>Tax Summary</h2>
        <table class="totals"><tbody>
          <tr><td>Taxable Value</td><td class="num">${esc(formatInr(inv.taxableValue))}</td></tr>
          <tr><td>Discount</td><td class="num">${esc(formatInr(inv.discount))}</td></tr>
          <tr><td>Shipping</td><td class="num">${esc(formatInr(inv.shipping))}</td></tr>
          ${taxRows}
          <tr class="grand"><td>Grand Total (INR)</td><td class="num">${esc(formatInr(inv.grandTotal))}</td></tr>
        </tbody></table>
      </section>
    </div>
    <div class="words">Amount in Words: ${esc(inv.amountInWords)}</div>
    <p class="declaration">${esc(inv.declaration)}</p>
  </main>
</body>
</html>`;
  }

  function buildLocalAlerts(view, language, courierName, awb) {
    const lang = String(language || currentLang() || 'en').toLowerCase();
    const name = view.customer.name || 'Customer';
    const courier = courierName || view.courierName || 'ElectroMart Logistics';
    const tracking = awb || view.awb || 'Pending';
    const eta = view.estimatedDelivery ? String(view.estimatedDelivery).slice(0, 10) : '3-5 business days';
    const url = 'https://electromart.in/tracking.html?orderId=' + encodeURIComponent(view.id) + (tracking !== 'Pending' ? '&awb=' + encodeURIComponent(tracking) : '');
    const templates = {
      en: { subject: 'Your ElectroMart order {orderId} has been dispatched', message: 'Hello {name}, your ElectroMart order {orderId} has been dispatched via {courier}. AWB: {awb}. Expected delivery: {eta}. Track: {trackingUrl}' },
      hi: { subject: 'आपका ElectroMart ऑर्डर {orderId} डिस्पैच हो गया है', message: 'नमस्ते {name}, आपका ElectroMart ऑर्डर {orderId} {courier} के माध्यम से डिस्पैच हो गया है। AWB: {awb}। संभावित डिलीवरी: {eta}। ट्रैक करें: {trackingUrl}' },
      ta: { subject: 'உங்கள் ElectroMart ஆர்டர் {orderId} அனுப்பப்பட்டது', message: 'வணக்கம் {name}, உங்கள் ElectroMart ஆர்டர் {orderId} {courier} மூலம் அனுப்பப்பட்டது. AWB: {awb}. எதிர்பார்க்கப்படும் டெலிவரி: {eta}. கண்காணிக்க: {trackingUrl}' },
      te: { subject: 'మీ ElectroMart ఆర్డర్ {orderId} డిస్పాచ్ అయింది', message: 'నమస్తే {name}, మీ ElectroMart ఆర్డర్ {orderId} {courier} ద్వారా డిస్పాచ్ అయింది. AWB: {awb}. అంచనా డెలివరీ: {eta}. ట్రాక్ చేయండి: {trackingUrl}' },
      kn: { subject: 'ನಿಮ್ಮ ElectroMart ಆರ್ಡರ್ {orderId} ಡಿಸ್ಪ್ಯಾಚ್ ಆಗಿದೆ', message: 'ನಮಸ್ಕಾರ {name}, ನಿಮ್ಮ ElectroMart ಆರ್ಡರ್ {orderId} {courier} ಮೂಲಕ ಡಿಸ್ಪ್ಯಾಚ್ ಆಗಿದೆ. AWB: {awb}. ನಿರೀಕ್ಷಿತ ಡೆಲಿವರಿ: {eta}. ಟ್ರ್ಯಾಕ್ ಮಾಡಿ: {trackingUrl}' },
      ml: { subject: 'നിങ്ങളുടെ ElectroMart ഓർഡർ {orderId} ഡിസ്പാച്ച് ചെയ്തു', message: 'നമസ്കാരം {name}, നിങ്ങളുടെ ElectroMart ഓർഡർ {orderId} {courier} വഴി ഡിസ്പാച്ച് ചെയ്തു. AWB: {awb}. പ്രതീക്ഷിത ഡെലിവറി: {eta}. ട്രാക്ക് ചെയ്യുക: {trackingUrl}' },
      bn: { subject: 'আপনার ElectroMart অর্ডার {orderId} ডিসপ্যাচ হয়েছে', message: 'নমস্কার {name}, আপনার ElectroMart অর্ডার {orderId} {courier}-এর মাধ্যমে ডিসপ্যাচ হয়েছে। AWB: {awb}। প্রত্যাশিত ডেলিভারি: {eta}। ট্র্যাক করুন: {trackingUrl}' },
      mr: { subject: 'तुमचा ElectroMart ऑर्डर {orderId} डिस्पॅच झाला आहे', message: 'नमस्कार {name}, तुमचा ElectroMart ऑर्डर {orderId} {courier} मार्फत डिस्पॅच झाला आहे. AWB: {awb}. अपेक्षित डिलिव्हरी: {eta}. ट्रॅक करा: {trackingUrl}' },
      ur: { subject: 'آپ کا ElectroMart آرڈر {orderId} ڈسپیچ ہو گیا ہے', message: 'السلام علیکم {name}، آپ کا ElectroMart آرڈر {orderId} {courier} کے ذریعے ڈسپیچ ہو گیا ہے۔ AWB: {awb}۔ متوقع ڈیلیوری: {eta}۔ ٹریک کریں: {trackingUrl}' },
      pa: { subject: 'ਤੁਹਾਡਾ ElectroMart ਆਰਡਰ {orderId} ਡਿਸਪੈਚ ਹੋ ਗਿਆ ਹੈ', message: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ {name}, ਤੁਹਾਡਾ ElectroMart ਆਰਡਰ {orderId} {courier} ਰਾਹੀਂ ਡਿਸਪੈਚ ਹੋ ਗਿਆ ਹੈ। AWB: {awb}। ਅਨੁਮਾਨਿਤ ਡਿਲੀਵਰੀ: {eta}। ਟਰੈਕ ਕਰੋ: {trackingUrl}' },
      gu: { subject: 'તમારો ElectroMart ઓર્ડર {orderId} ડિસ્પેચ થઈ ગયો છે', message: 'નમસ્તે {name}, તમારો ElectroMart ઓર્ડર {orderId} {courier} દ્વારા ડિસ્પેચ થઈ ગયો છે. AWB: {awb}. અપેક્ષિત ડિલિવરી: {eta}. ટ્રેક કરો: {trackingUrl}' }
    };
    const pack = templates[lang] || templates.en;
    const vars = { name, orderId: view.id, courier, awb: tracking, eta, trackingUrl: url };
    function fill(tpl) {
      let out = String(tpl || '');
      Object.keys(vars).forEach((k) => {
        out = out.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k] == null ? '' : vars[k]));
      });
      return out;
    }
    const subject = fill(pack.subject);
    const message = fill(pack.message);
    return {
      language: templates[lang] ? lang : 'en',
      languageLabel: (templates[lang] ? lang : 'en').toUpperCase(),
      orderId: view.id,
      recipient: { name, phone: view.customer.phone, email: view.customer.email },
      channels: {
        whatsapp: { channel: 'whatsapp', subject, text: message, destination: view.customer.phone },
        sms: { channel: 'sms', subject, text: message.slice(0, 480), destination: view.customer.phone },
        email: { channel: 'email', subject, text: message, destination: view.customer.email }
      }
    };
  }

  /* ------------------------------------------------------------------
     Local persistence fallback
     ------------------------------------------------------------------ */
  function readLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (e) {}
    return { overrides: {}, manifests: [], alerts: [] };
  }

  function writeLocalState(next) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (e) {}
  }

  function loadLocalOrders() {
    const base = window.EM_ADMIN && typeof window.EM_ADMIN.getOrders === 'function'
      ? window.EM_ADMIN.getOrders()
      : [];
    const local = readLocalState();
    const overrides = local.overrides || {};
    const merged = (Array.isArray(base) ? base : []).map((order) => {
      const patch = overrides[String(order.id)] || {};
      return Object.assign({}, order, patch, {
        dispatch: Object.assign({}, order.dispatch || {}, patch.dispatch || {}),
        customer: Object.assign({}, order.customer || {}, patch.customer || {})
      });
    });
    state.manifests = Array.isArray(local.manifests) ? local.manifests : [];
    return merged.map(buildLocalView);
  }

  function persistLocalOrder(view) {
    const local = readLocalState();
    local.overrides = local.overrides || {};
    local.overrides[view.id] = {
      courierId: view.courierId,
      courierName: view.courierName,
      courier: view.courierName,
      trackingNumber: view.awb,
      awb: view.awb,
      dispatchStage: view.dispatchStage,
      status: STAGE_TO_ORDER_STATUS[view.dispatchStage] || 'processing',
      estimatedDelivery: view.estimatedDelivery,
      manifestId: view.manifestId,
      warehouseState: view.warehouseState,
      dispatch: {
        courierId: view.courierId,
        courierName: view.courierName,
        awb: view.awb,
        serviceLevel: view.serviceLevel,
        warehouseState: view.warehouseState,
        manifestId: view.manifestId
      }
    };
    writeLocalState(local);
  }

  /* ------------------------------------------------------------------
     Data loading
     ------------------------------------------------------------------ */
  async function loadData(options) {
    const opts = options || {};
    const token = readSessionToken();
    if (token) {
      try {
        const [courierBody, orderBody] = await Promise.all([
          apiRequest('/admin/dispatch/couriers'),
          apiRequest('/admin/dispatch/orders')
        ]);
        if (Array.isArray(courierBody.couriers) && courierBody.couriers.length) {
          state.couriers = courierBody.couriers;
        }
        state.orders = Array.isArray(orderBody.orders) ? orderBody.orders : [];
        state.manifests = Array.isArray(orderBody.manifests) ? orderBody.manifests : [];
        state.apiAvailable = true;
        renderAll();
        return;
      } catch (error) {
        // Fall through to local seed data when the API rejects or is unreachable.
        if (opts.silent !== true && error && error.status && error.status !== 401 && error.status !== 403) {
          notify(error.message || t('p104_load_failed', 'Could not load dispatch orders.'), 'error');
        }
      }
    }
    state.apiAvailable = false;
    state.orders = loadLocalOrders();
    renderAll();
  }

  /* ------------------------------------------------------------------
     Filtering + KPIs
     ------------------------------------------------------------------ */
  function getFilteredOrders() {
    const query = state.search.trim().toLowerCase();
    return state.orders.filter((order) => {
      if (state.stageFilter !== 'all' && order.dispatchStage !== state.stageFilter) return false;
      if (state.courierFilter !== 'all' && order.courierId !== state.courierFilter) return false;
      if (!query) return true;
      const haystack = [
        order.id, order.customer && order.customer.name, order.customer && order.customer.city,
        order.pincode, order.awb, order.courierName, order.placeOfSupply, order.manifestId
      ].join(' ').toLowerCase();
      return haystack.includes(query);
    });
  }

  function renderKpis() {
    const counts = {
      total: state.orders.length,
      awaiting: 0,
      manifested: 0,
      transit: 0,
      delivered: 0
    };
    state.orders.forEach((order) => {
      const stage = order.dispatchStage;
      if (stage === 'confirmed' || stage === 'packed') counts.awaiting += 1;
      else if (stage === 'manifested') counts.manifested += 1;
      else if (stage === 'in_transit' || stage === 'out_for_delivery') counts.transit += 1;
      else if (stage === 'delivered') counts.delivered += 1;
    });
    const map = {
      p104KpiTotal: counts.total,
      p104KpiAwaiting: counts.awaiting,
      p104KpiManifested: counts.manifested,
      p104KpiTransit: counts.transit,
      p104KpiDelivered: counts.delivered
    };
    Object.keys(map).forEach((id) => {
      const el = $(id);
      if (el) el.textContent = String(map[id]);
    });
  }

  function stageLabel(stage) {
    const key = 'p104_stage_' + stage;
    return t(key, STAGE_LABELS[stage] || stage);
  }

  function courierOptionsHtml(selectedId) {
    return state.couriers.map((courier) => {
      return `<option value="${esc(courier.id)}"${courier.id === selectedId ? ' selected' : ''}>${esc(courier.name)}</option>`;
    }).join('');
  }

  function stageOptionsHtml(currentStage) {
    const currentIndex = STAGES.indexOf(currentStage);
    const options = [];
    if (currentStage === 'cancelled') {
      return `<option value="cancelled" selected>${esc(stageLabel('cancelled'))}</option>`;
    }
    STAGES.forEach((stage, index) => {
      if (index < currentIndex) return;
      options.push(`<option value="${stage}"${stage === currentStage ? ' selected' : ''}>${esc(stageLabel(stage))}</option>`);
    });
    return options.join('');
  }

  function renderOrdersTable() {
    const tbody = $('p104OrdersBody');
    const empty = $('p104OrdersEmpty');
    const count = $('p104OrdersCount');
    if (!tbody) return;
    const filtered = getFilteredOrders();
    if (count) count.textContent = t('p104_orders_shown', '{shown} of {total} order(s)', { shown: filtered.length, total: state.orders.length });
    if (empty) empty.hidden = filtered.length > 0;
    if (!filtered.length) {
      tbody.innerHTML = '';
      return;
    }
    tbody.innerHTML = filtered.map((order) => {
      const stage = order.dispatchStage;
      const isCancelled = stage === 'cancelled';
      const checked = state.selected.has(order.id) ? ' checked' : '';
      const taxClass = order.taxType === 'CGST_SGST' ? 'cgst' : 'igst';
      const awb = order.awb || '';
      return `
        <tr data-order-id="${esc(order.id)}">
          <td class="p104-check-col">
            <input type="checkbox" class="p104-row-check" data-order-id="${esc(order.id)}"${checked}${isCancelled ? ' disabled' : ''} aria-label="${esc(t('p104_select_order', 'Select order'))} ${esc(order.id)}" />
          </td>
          <td>
            <span class="p104-order-id">${esc(order.id)}</span>
            <span class="p104-order-customer">${esc(order.customer.name)}${order.customer.city ? ' &middot; ' + esc(order.customer.city) : ''}</span>
            <span class="p104-order-meta">${esc(formatInr(order.total))} &middot; ${esc(t('p104_items_count', '{count} item(s)', { count: order.itemCount }))}</span>
          </td>
          <td>
            <div class="p104-route">
              <strong>${esc(order.warehouseState)} &rarr; ${esc(order.placeOfSupply)}</strong>
              <span>${order.pincode ? esc(t('p104_pin_label', 'PIN')) + ' ' + esc(order.pincode) : esc(t('p104_pin_missing', 'PIN unavailable'))}</span>
            </div>
          </td>
          <td>
            <div class="p104-cell-controls">
              <select class="p104-courier-select" data-order-id="${esc(order.id)}"${isCancelled ? ' disabled' : ''} aria-label="${esc(t('p104_col_courier', 'Courier Partner'))}">
                ${courierOptionsHtml(order.courierId || 'delhivery')}
              </select>
            </div>
          </td>
          <td>
            <div class="p104-cell-controls">
              <div class="p104-awb-row">
                <input type="text" class="p104-awb-input" data-order-id="${esc(order.id)}" value="${esc(awb)}" maxlength="32" placeholder="${esc(t('p104_awb_placeholder', 'AWB number'))}"${isCancelled ? ' disabled' : ''} aria-label="${esc(t('p104_col_awb', 'AWB Tracking Number'))}" />
                <button type="button" class="p104-mini-btn p104-gen-awb" data-order-id="${esc(order.id)}"${isCancelled ? ' disabled' : ''}>${esc(t('p104_auto_awb', 'Auto'))}</button>
              </div>
              ${order.manifestId ? `<span class="p104-order-meta">${esc(t('p104_manifest_ref', 'Manifest'))}: ${esc(order.manifestId)}</span>` : ''}
            </div>
          </td>
          <td>
            <div class="p104-cell-controls">
              <span class="p104-stage-badge ${esc(stage)}">${esc(stageLabel(stage))}</span>
              <select class="p104-stage-select" data-order-id="${esc(order.id)}"${isCancelled ? ' disabled' : ''} aria-label="${esc(t('p104_col_stage', 'Dispatch Stage'))}">
                ${stageOptionsHtml(stage)}
              </select>
            </div>
          </td>
          <td>
            <span class="p104-tax-badge ${taxClass}">${esc(order.taxTypeLabel)}</span>
            <span class="p104-order-meta">${esc(order.warehouseState)} (${esc(order.warehouseStateCode || '--')}) &rarr; ${esc(order.placeOfSupply)} (${esc(order.placeOfSupplyCode || '--')})</span>
          </td>
          <td>
            <div class="p104-actions">
              <button type="button" class="p104-action-btn primary p104-save-assign" data-order-id="${esc(order.id)}"${isCancelled ? ' disabled' : ''}>${esc(t('p104_save_courier', 'Save Courier'))}</button>
              <button type="button" class="p104-action-btn p104-save-stage" data-order-id="${esc(order.id)}"${isCancelled ? ' disabled' : ''}>${esc(t('p104_update_stage', 'Update Stage'))}</button>
              <div class="p104-action-row">
                <button type="button" class="p104-action-btn invoice p104-open-invoice" data-order-id="${esc(order.id)}">${esc(t('p104_invoice_btn', 'Invoice'))}</button>
                <button type="button" class="p104-action-btn alerts p104-open-alert" data-order-id="${esc(order.id)}">${esc(t('p104_alert_btn', 'Alerts'))}</button>
              </div>
            </div>
          </td>
        </tr>`;
    }).join('');

    const selectAll = $('p104SelectAll');
    if (selectAll) {
      const selectable = filtered.filter((o) => o.dispatchStage !== 'cancelled');
      selectAll.checked = selectable.length > 0 && selectable.every((o) => state.selected.has(o.id));
    }
  }

  function renderAll() {
    renderKpis();
    renderOrdersTable();
  }

  function findOrder(id) {
    return state.orders.find((order) => order.id === id) || null;
  }

  function findRowControl(className, orderId) {
    const nodes = document.querySelectorAll('.' + className);
    for (let i = 0; i < nodes.length; i += 1) {
      if (nodes[i].getAttribute('data-order-id') === orderId) return nodes[i];
    }
    return null;
  }

  function replaceOrder(updatedView) {
    const index = state.orders.findIndex((order) => order.id === updatedView.id);
    if (index >= 0) state.orders[index] = updatedView;
    else state.orders.unshift(updatedView);
  }

  /* ------------------------------------------------------------------
     Row actions: assign courier + AWB, lifecycle stage
     ------------------------------------------------------------------ */
  async function handleAssign(orderId) {
    const order = findOrder(orderId);
    if (!order) return;
    const courierSelect = findRowControl('p104-courier-select', orderId);
    const awbInput = findRowControl('p104-awb-input', orderId);
    const courierId = courierSelect ? courierSelect.value : (order.courierId || 'delhivery');
    const rawAwb = awbInput ? awbInput.value.trim() : '';
    if (rawAwb) {
      const validation = validateAwb(rawAwb);
      if (!validation.ok) {
        notify(validation.message, 'error');
        return;
      }
    }
    const payload = {
      courierId,
      awb: rawAwb ? rawAwb.toUpperCase() : '',
      warehouseState: order.warehouseState || SELLER_WAREHOUSE_STATE
    };
    try {
      if (state.apiAvailable) {
        const body = await apiRequest('/admin/dispatch/orders/' + encodeURIComponent(orderId) + '/assign', { method: 'POST', body: payload });
        if (body.order) replaceOrder(body.order);
        notify(t('p104_courier_saved', 'Courier and AWB saved for {orderId}.', { orderId }), 'success');
      } else {
        const partner = findCourier(courierId) || COURIERS[0];
        const awb = payload.awb || generateLocalAwb(partner.id);
        const updated = Object.assign({}, order, {
          courierId: partner.id,
          courierName: partner.name,
          awb,
          trackingNumber: awb
        });
        const local = readLocalState();
        local.overrides = local.overrides || {};
        const rawBase = (window.EM_ADMIN && window.EM_ADMIN.getOrders()) || [];
        const raw = rawBase.find((o) => String(o.id) === orderId) || {};
        persistLocalOrder(Object.assign({}, order, updated));
        replaceOrder(updated);
        notify(t('p104_courier_saved', 'Courier and AWB saved for {orderId}.', { orderId }), 'success');
        void raw;
      }
      renderAll();
    } catch (error) {
      notify(error.message || t('p104_courier_failed', 'Could not save courier assignment.'), 'error');
    }
  }

  async function handleStageUpdate(orderId) {
    const order = findOrder(orderId);
    if (!order) return;
    const stageSelect = findRowControl('p104-stage-select', orderId);
    const nextStage = stageSelect ? stageSelect.value : order.dispatchStage;
    if (nextStage === order.dispatchStage) {
      notify(t('p104_stage_unchanged', 'Choose a later dispatch stage to update this order.'), 'info');
      return;
    }
    try {
      if (state.apiAvailable) {
        const body = await apiRequest('/admin/dispatch/orders/' + encodeURIComponent(orderId) + '/status', { method: 'POST', body: { stage: nextStage } });
        if (body.order) replaceOrder(body.order);
        notify(t('p104_stage_saved', 'Dispatch stage updated to {stage}.', { stage: stageLabel(nextStage) }), 'success');
      } else {
        if (['manifested', 'in_transit', 'out_for_delivery', 'delivered'].includes(nextStage) && !order.awb) {
          notify(t('p104_awb_required', 'AWB tracking number is required.'), 'error');
          return;
        }
        const updated = Object.assign({}, order, {
          dispatchStage: nextStage,
          dispatchStageLabel: STAGE_LABELS[nextStage] || nextStage,
          status: STAGE_TO_ORDER_STATUS[nextStage] || 'processing'
        });
        persistLocalOrder(updated);
        replaceOrder(updated);
        notify(t('p104_stage_saved', 'Dispatch stage updated to {stage}.', { stage: stageLabel(nextStage) }), 'success');
      }
      renderAll();
    } catch (error) {
      notify(error.message || t('p104_stage_failed', 'Could not update dispatch stage.'), 'error');
    }
  }

  function handleAutoAwb(orderId) {
    const order = findOrder(orderId);
    const courierSelect = findRowControl('p104-courier-select', orderId);
    const awbInput = findRowControl('p104-awb-input', orderId);
    if (!order || !awbInput) return;
    const courierId = courierSelect ? courierSelect.value : (order.courierId || 'delhivery');
    const existing = new Set(state.orders.map((o) => String(o.awb || '').toUpperCase()).filter(Boolean));
    let candidate = generateLocalAwb(courierId);
    let guard = 0;
    while (existing.has(candidate) && guard < 10) {
      candidate = generateLocalAwb(courierId);
      guard += 1;
    }
    awbInput.value = candidate;
    notify(t('p104_awb_generated', 'AWB generated: {awb}', { awb: candidate }), 'info');
  }

  /* ------------------------------------------------------------------
     Manifest modal
     ------------------------------------------------------------------ */
  function openManifestModal() {
    const modal = $('p104ManifestModal');
    if (!modal) return;
    const list = $('p104ManifestOrderList');
    const selectedOrders = state.orders.filter((o) => state.selected.has(o.id));
    if (list) {
      if (!selectedOrders.length) {
        list.innerHTML = `<li>${esc(t('p104_manifest_select_hint', 'Select one or more orders from the table first.'))}</li>`;
      } else {
        list.innerHTML = selectedOrders.map((o) => `<li><span><strong>${esc(o.id)}</strong> &middot; ${esc(o.customer.name)}</span><span>${esc(o.courierName || '--')} &middot; ${esc(o.awb || 'AWB pending')}</span></li>`).join('');
      }
    }
    const result = $('p104ManifestResult');
    if (result) {
      result.hidden = true;
      result.textContent = '';
      result.classList.remove('error');
    }
    const download = $('p104DownloadManifestBtn');
    if (download) download.hidden = true;
    state.lastManifest = null;
    modal.hidden = false;
    const pickup = $('p104ManifestPickup');
    if (pickup && !pickup.value) pickup.value = new Date().toISOString().slice(0, 10);
  }

  function closeManifestModal() {
    const modal = $('p104ManifestModal');
    if (modal) modal.hidden = true;
  }

  async function confirmManifest() {
    const orderIds = state.orders.filter((o) => state.selected.has(o.id)).map((o) => o.id);
    const result = $('p104ManifestResult');
    if (!orderIds.length) {
      if (result) {
        result.hidden = false;
        result.classList.add('error');
        result.textContent = t('p104_manifest_empty', 'Select at least one order to manifest.');
      }
      return;
    }
    const courierId = ($('p104ManifestCourier') && $('p104ManifestCourier').value) || 'delhivery';
    const pickupDate = ($('p104ManifestPickup') && $('p104ManifestPickup').value) || '';
    const notes = ($('p104ManifestNotes') && $('p104ManifestNotes').value) || '';
    try {
      if (state.apiAvailable) {
        const body = await apiRequest('/admin/dispatch/manifests', {
          method: 'POST',
          body: { orderIds, courierId, pickupDate: pickupDate || undefined, notes }
        });
        const manifest = body.manifest;
        state.lastManifest = manifest;
        if (Array.isArray(body.orders)) body.orders.forEach(replaceOrder);
        if (result) {
          result.hidden = false;
          result.classList.remove('error');
          result.textContent = t('p104_manifest_created', 'Manifest {number} created with {count} shipment(s) via {courier}.', {
            number: manifest.manifestNumber, count: manifest.totalShipments, courier: manifest.courierName
          });
        }
        notify(t('p104_manifest_created_short', 'Manifest created successfully.'), 'success');
      } else {
        const partner = findCourier(courierId) || COURIERS[0];
        const selected = state.orders.filter((o) => state.selected.has(o.id));
        const manifest = {
          id: 'manifest_local_' + Date.now(),
          manifestNumber: generateManifestNumber(),
          courierId: partner.id,
          courierName: partner.name,
          pickupDate: pickupDate || new Date().toISOString(),
          notes,
          status: 'manifested',
          totalShipments: selected.length,
          totalValue: round2(selected.reduce((sum, o) => sum + asNumber(o.total), 0)),
          orders: selected.map((o) => ({ orderId: o.id, awb: o.awb, customerName: o.customer.name, pincode: o.pincode, placeOfSupply: o.placeOfSupply, total: o.total })),
          createdAt: new Date().toISOString()
        };
        selected.forEach((o) => {
          const updated = Object.assign({}, o, {
            courierId: partner.id,
            courierName: partner.name,
            manifestId: manifest.manifestNumber,
            dispatchStage: ['confirmed', 'packed'].includes(o.dispatchStage) ? 'manifested' : o.dispatchStage
          });
          updated.dispatchStageLabel = STAGE_LABELS[updated.dispatchStage] || updated.dispatchStage;
          updated.status = STAGE_TO_ORDER_STATUS[updated.dispatchStage] || updated.status;
          persistLocalOrder(updated);
          replaceOrder(updated);
        });
        const local = readLocalState();
        local.manifests = Array.isArray(local.manifests) ? local.manifests : [];
        local.manifests.unshift(manifest);
        local.manifests = local.manifests.slice(0, 100);
        writeLocalState(local);
        state.manifests = local.manifests;
        state.lastManifest = manifest;
        if (result) {
          result.hidden = false;
          result.classList.remove('error');
          result.textContent = t('p104_manifest_created', 'Manifest {number} created with {count} shipment(s) via {courier}.', {
            number: manifest.manifestNumber, count: manifest.totalShipments, courier: manifest.courierName
          });
        }
        notify(t('p104_manifest_created_short', 'Manifest created successfully.'), 'success');
      }
      state.selected.clear();
      const download = $('p104DownloadManifestBtn');
      if (download) download.hidden = false;
      renderAll();
    } catch (error) {
      if (result) {
        result.hidden = false;
        result.classList.add('error');
        result.textContent = error.message || t('p104_manifest_failed', 'Could not create manifest.');
      }
      notify(error.message || t('p104_manifest_failed', 'Could not create manifest.'), 'error');
    }
  }

  function downloadManifestCsv() {
    const manifest = state.lastManifest;
    if (!manifest) return;
    const rows = [['Manifest Number', 'Courier', 'Order ID', 'AWB', 'Customer', 'PIN', 'Place of Supply', 'Total (INR)']];
    (manifest.orders || []).forEach((o) => {
      rows.push([manifest.manifestNumber, manifest.courierName, o.orderId, o.awb || '', o.customerName || '', o.pincode || '', o.placeOfSupply || '', asNumber(o.total).toFixed(2)]);
    });
    const csv = rows.map((row) => row.map((cell) => '"' + String(cell == null ? '' : cell).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    downloadBlob(csv, 'text/csv;charset=utf-8', 'ElectroMart-Manifest-' + manifest.manifestNumber + '.csv');
    notify(t('p104_manifest_downloaded', 'Manifest CSV downloaded.'), 'success');
  }

  function downloadBlob(content, mime, filename) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ------------------------------------------------------------------
     Invoice modal
     ------------------------------------------------------------------ */
  function invoicePreviewHtml(inv) {
    const isIntra = inv.taxType === 'CGST_SGST';
    const items = Array.isArray(inv.items) ? inv.items : [];
    const itemRows = items.map((item, index) => `
      <tr>
        <td class="num">${index + 1}</td>
        <td><strong>${esc(item.name)}</strong><br><span class="p104-invoice-muted">SKU: ${esc(item.productId || 'N/A')}</span></td>
        <td class="num">${esc(item.hsnCode || '8517')}</td>
        <td class="num">${esc(item.quantity)}</td>
        <td class="num">${esc(formatInr(item.unitPrice))}</td>
        <td class="num">${esc(formatInr(item.taxableValue))}</td>
        <td class="num">${esc(item.gstRate)}%</td>
        <td class="num">${esc(formatInr(item.cgstAmount))}</td>
        <td class="num">${esc(formatInr(item.sgstAmount))}</td>
        <td class="num">${esc(formatInr(item.igstAmount))}</td>
        <td class="num"><strong>${esc(formatInr(item.total))}</strong></td>
      </tr>`).join('');
    const hsnRows = (Array.isArray(inv.hsnSummary) ? inv.hsnSummary : []).map((row) => `
      <tr>
        <td>${esc(row.hsnCode)}</td>
        <td class="num">${esc(row.gstRate)}%</td>
        <td class="num">${esc(formatInr(row.taxableValue))}</td>
        <td class="num">${esc(formatInr(row.cgstAmount))}</td>
        <td class="num">${esc(formatInr(row.sgstAmount))}</td>
        <td class="num">${esc(formatInr(row.igstAmount))}</td>
        <td class="num"><strong>${esc(formatInr(row.total))}</strong></td>
      </tr>`).join('');
    const taxRows = isIntra
      ? `<div class="p104-invoice-summary-row"><span>CGST Total</span><span>${esc(formatInr(inv.cgstTotal))}</span></div>
         <div class="p104-invoice-summary-row"><span>SGST Total</span><span>${esc(formatInr(inv.sgstTotal))}</span></div>`
      : `<div class="p104-invoice-summary-row"><span>IGST Total</span><span>${esc(formatInr(inv.igstTotal))}</span></div>`;
    const seller = inv.seller || {};
    const buyer = inv.buyer || {};
    const warehouse = inv.warehouse || {};
    const dispatch = inv.dispatch || {};
    return `
      <div class="p104-invoice-preview">
        <div class="p104-invoice-top">
          <div>
            <div class="p104-invoice-brand">ElectroMart</div>
            <div class="p104-invoice-muted">${esc(seller.legalName || 'ElectroMart Retail Private Limited')}</div>
            <div class="p104-invoice-muted">${esc(seller.address || '')}</div>
            <div class="p104-invoice-muted">GSTIN: ${esc(seller.gstin || '')} | PAN: ${esc(seller.pan || '')}</div>
          </div>
          <div>
            <strong>${esc(t('p104_invoice_heading', 'TAX INVOICE'))}</strong>
            <div class="p104-invoice-muted">${esc(t('p104_invoice_number', 'Invoice No'))}: ${esc(inv.invoiceNumber || '')}</div>
            <div class="p104-invoice-muted">${esc(t('p104_order_id', 'Order ID'))}: ${esc(inv.orderId || '')}</div>
            <div class="p104-invoice-muted">${esc(t('p104_invoice_date', 'Date'))}: ${esc(String(inv.issuedAt || '').slice(0, 10))}</div>
            <span class="p104-invoice-badge${isIntra ? ' intra' : ''}">${esc(inv.taxTypeLabel || (isIntra ? 'CGST + SGST' : 'IGST'))}</span>
          </div>
        </div>
        <div class="p104-invoice-grid">
          <div class="p104-invoice-box">
            <strong>${esc(t('p104_invoice_seller_warehouse', 'Seller / Warehouse'))}</strong>
            ${esc(seller.legalName || 'ElectroMart Retail Private Limited')}<br>
            ${esc(t('p104_invoice_warehouse', 'Warehouse'))}: ${esc(warehouse.name || 'ElectroMart Fulfilment Centre')}<br>
            ${esc(t('p104_invoice_warehouse_state', 'Warehouse State'))}: ${esc(inv.warehouseState || seller.state || 'Delhi')} (${esc(inv.warehouseStateCode || seller.stateCode || '07')})<br>
            ${esc(t('p104_invoice_seller_gstin', 'Seller GSTIN'))}: ${esc(inv.sellerGstin || seller.gstin || '')}<br>
            ${esc(t('p104_invoice_place_of_supply', 'Place of Supply'))}: ${esc(inv.placeOfSupply || '')} (${esc(inv.placeOfSupplyCode || '')})
          </div>
          <div class="p104-invoice-box">
            <strong>${esc(t('p104_invoice_buyer', 'Buyer / Shipping Address'))}</strong>
            ${esc(buyer.name || inv.customerName || 'Customer')}<br>
            ${esc(inv.shippingAddress || buyer.address || '')}<br>
            ${buyer.mobile ? esc(t('p104_phone', 'Phone')) + ': ' + esc(buyer.mobile) + '<br>' : ''}
            ${buyer.email ? 'Email: ' + esc(buyer.email) + '<br>' : ''}
            ${esc(t('p104_invoice_buyer_gstin', 'Buyer GSTIN'))}: ${esc(buyer.gstin || inv.buyerGstin || 'URP')} (${esc(inv.invoiceType || 'B2C')})<br>
            ${esc(t('p104_invoice_courier', 'Courier Partner'))}: ${esc(dispatch.courierName || '--')} &middot; AWB: ${esc(dispatch.trackingNumber || '--')}
          </div>
        </div>
        <div class="p104-invoice-table-wrap">
          <table class="p104-invoice-table">
            <thead>
              <tr>
                <th class="num">#</th>
                <th>${esc(t('p104_col_item', 'Item Description'))}</th>
                <th class="num">HSN/SAC</th>
                <th class="num">${esc(t('p104_col_qty', 'Qty'))}</th>
                <th class="num">${esc(t('p104_col_unit_price', 'Unit Price'))}</th>
                <th class="num">${esc(t('p104_col_taxable', 'Taxable Value'))}</th>
                <th class="num">GST</th>
                <th class="num">CGST</th>
                <th class="num">SGST</th>
                <th class="num">IGST</th>
                <th class="num">${esc(t('p104_col_total', 'Total'))}</th>
              </tr>
            </thead>
            <tbody>${itemRows}</tbody>
          </table>
        </div>
        <div class="p104-invoice-table-wrap">
          <table class="p104-invoice-table">
            <thead>
              <tr>
                <th>HSN/SAC</th>
                <th class="num">GST</th>
                <th class="num">${esc(t('p104_col_taxable', 'Taxable Value'))}</th>
                <th class="num">CGST</th>
                <th class="num">SGST</th>
                <th class="num">IGST</th>
                <th class="num">${esc(t('p104_col_total', 'Total'))}</th>
              </tr>
            </thead>
            <tbody>${hsnRows}</tbody>
          </table>
        </div>
        <div class="p104-invoice-totals">
          <div></div>
          <div>
            <div class="p104-invoice-summary-row"><span>${esc(t('p104_col_taxable', 'Taxable Value'))}</span><span>${esc(formatInr(inv.taxableValue))}</span></div>
            <div class="p104-invoice-summary-row"><span>${esc(t('p104_discount', 'Discount'))}</span><span>${esc(formatInr(inv.discount))}</span></div>
            <div class="p104-invoice-summary-row"><span>${esc(t('p104_shipping', 'Shipping'))}</span><span>${esc(formatInr(inv.shipping))}</span></div>
            ${taxRows}
            <div class="p104-invoice-summary-row grand"><span>${esc(t('p104_grand_total', 'Grand Total (INR)'))}</span><span>${esc(formatInr(inv.grandTotal || inv.total))}</span></div>
          </div>
        </div>
        <div class="p104-invoice-words">${esc(t('p104_amount_in_words', 'Amount in Words'))}: ${esc(inv.amountInWords || numberToWords(inv.grandTotal || inv.total))}</div>
      </div>`;
  }

  async function openInvoiceModal(orderId) {
    const modal = $('p104InvoiceModal');
    const content = $('p104InvoiceContent');
    if (!modal || !content) return;
    const order = findOrder(orderId);
    if (!order) return;
    state.invoiceOrderId = orderId;
    state.invoiceHtml = '';
    content.innerHTML = `<p class="amz-dispatch-hint">${esc(t('p104_invoice_loading', 'Loading GST tax invoice...'))}</p>`;
    modal.hidden = false;
    let invoice = null;
    if (state.apiAvailable) {
      try {
        const body = await apiRequest('/admin/dispatch/orders/' + encodeURIComponent(orderId) + '/invoice');
        invoice = body.invoice || null;
      } catch (error) {
        invoice = null;
      }
    }
    if (!invoice) {
      const localOrders = window.EM_ADMIN && typeof window.EM_ADMIN.getOrders === 'function' ? window.EM_ADMIN.getOrders() : [];
      const raw = localOrders.find((o) => String(o.id) === orderId) || {};
      invoice = buildLocalInvoice(order, raw);
    }
    content.innerHTML = invoicePreviewHtml(invoice);
  }

  function closeInvoiceModal() {
    const modal = $('p104InvoiceModal');
    if (modal) modal.hidden = true;
  }

  async function fetchInvoiceHtmlForOrder(orderId) {
    if (state.apiAvailable) {
      try {
        const token = readSessionToken();
        const headers = { Accept: 'text/html' };
        if (token) headers.Authorization = token;
        const response = await window.fetch(apiBaseUrl() + '/admin/dispatch/orders/' + encodeURIComponent(orderId) + '/invoice/html', { headers });
        if (response.ok) {
          return await response.text();
        }
      } catch (error) {
        // Fall back to local HTML below.
      }
    }
    const order = findOrder(orderId);
    if (!order) return '';
    const localOrders = window.EM_ADMIN && typeof window.EM_ADMIN.getOrders === 'function' ? window.EM_ADMIN.getOrders() : [];
    const raw = localOrders.find((o) => String(o.id) === orderId) || {};
    const invoice = buildLocalInvoice(order, raw);
    return buildLocalInvoiceHtml(invoice);
  }

  async function printInvoice() {
    if (!state.invoiceOrderId) return;
    const html = await fetchInvoiceHtmlForOrder(state.invoiceOrderId);
    if (!html) return;
    const win = window.open('', '_blank');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      setTimeout(() => { try { win.focus(); win.print(); } catch (e) {} }, 350);
    } else {
      notify(t('p104_popup_blocked', 'Allow pop-ups to print the invoice.'), 'warning');
    }
  }

  async function downloadInvoice() {
    if (!state.invoiceOrderId) return;
    const html = await fetchInvoiceHtmlForOrder(state.invoiceOrderId);
    if (!html) return;
    const safeId = String(state.invoiceOrderId).replace(/[^A-Za-z0-9_-]/g, '_');
    downloadBlob(html, 'text/html;charset=utf-8', 'ElectroMart-GST-Invoice-' + safeId + '.html');
    notify(t('p104_invoice_downloaded', 'Invoice HTML downloaded.'), 'success');
  }

  /* ------------------------------------------------------------------
     Alert preview modal
     ------------------------------------------------------------------ */
  async function openAlertModal(orderId) {
    const modal = $('p104AlertModal');
    if (!modal) return;
    const order = findOrder(orderId);
    if (!order) return;
    state.alertOrderId = orderId;
    const result = $('p104AlertResult');
    if (result) {
      result.hidden = true;
      result.textContent = '';
      result.classList.remove('error');
    }
    const langSelect = $('p104AlertLanguage');
    if (langSelect) {
      const preferred = String(order.language || currentLang() || 'en').toLowerCase();
      langSelect.value = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'].includes(preferred) ? preferred : 'en';
    }
    modal.hidden = false;
    await refreshAlertPreview();
  }

  function closeAlertModal() {
    const modal = $('p104AlertModal');
    if (modal) modal.hidden = true;
  }

  async function refreshAlertPreview() {
    const order = findOrder(state.alertOrderId);
    if (!order) return;
    const language = ($('p104AlertLanguage') && $('p104AlertLanguage').value) || 'en';
    const channel = ($('p104AlertChannel') && $('p104AlertChannel').value) || 'whatsapp';
    let templates = null;
    if (state.apiAvailable) {
      try {
        const query = '?language=' + encodeURIComponent(language)
          + '&courierName=' + encodeURIComponent(order.courierName || '')
          + '&awb=' + encodeURIComponent(order.awb || '');
        const body = await apiRequest('/admin/dispatch/orders/' + encodeURIComponent(order.id) + '/alerts' + query);
        templates = body && body.channels ? body : null;
      } catch (error) {
        templates = null;
      }
    }
    if (!templates) {
      templates = buildLocalAlerts(order, language, order.courierName, order.awb);
    }
    state.alertTemplates = templates;
    const payload = templates.channels && templates.channels[channel] ? templates.channels[channel] : null;
    const subject = $('p104AlertSubject');
    const text = $('p104AlertText');
    const meta = $('p104AlertMeta');
    if (subject) subject.textContent = payload ? payload.subject : '';
    if (text) text.textContent = payload ? payload.text : '';
    if (meta) {
      meta.innerHTML = `${esc(t('p104_alert_recipient', 'Recipient'))}: <strong>${esc(templates.recipient.name)}</strong> &middot; ${esc(payload && payload.destination ? payload.destination : t('p104_alert_no_destination', 'No contact on file'))} &middot; ${esc(t('p104_alert_language', 'Customer Language'))}: ${esc(templates.languageLabel || language.toUpperCase())}`;
    }
    const previewBox = document.querySelector('.amz-dispatch-alert-preview');
    if (previewBox) previewBox.dir = language === 'ur' ? 'rtl' : 'ltr';
  }

  async function triggerAlert() {
    const order = findOrder(state.alertOrderId);
    if (!order) return;
    const language = ($('p104AlertLanguage') && $('p104AlertLanguage').value) || 'en';
    const channel = ($('p104AlertChannel') && $('p104AlertChannel').value) || 'whatsapp';
    const result = $('p104AlertResult');
    try {
      let record = null;
      if (state.apiAvailable) {
        const body = await apiRequest('/admin/dispatch/orders/' + encodeURIComponent(order.id) + '/alerts/trigger', {
          method: 'POST',
          body: { channel, language, courierName: order.courierName || '', awb: order.awb || '' }
        });
        record = body.alert;
      } else {
        const templates = state.alertTemplates || buildLocalAlerts(order, language, order.courierName, order.awb);
        const payload = templates.channels[channel];
        record = {
          orderId: order.id,
          channel,
          language,
          destination: payload ? payload.destination : '',
          status: 'queued'
        };
        const local = readLocalState();
        local.alerts = Array.isArray(local.alerts) ? local.alerts : [];
        local.alerts.unshift(Object.assign({ createdAt: new Date().toISOString() }, record));
        local.alerts = local.alerts.slice(0, 100);
        writeLocalState(local);
      }
      if (result) {
        result.hidden = false;
        result.classList.remove('error');
        result.textContent = t('p104_alert_queued', '{channel} dispatch alert queued for {orderId} in {language}.', {
          channel: channel.toUpperCase(),
          orderId: order.id,
          language: String(language).toUpperCase()
        });
      }
      notify(t('p104_alert_sent', 'Dispatch alert queued.'), 'success');
      void record;
    } catch (error) {
      if (result) {
        result.hidden = false;
        result.classList.add('error');
        result.textContent = error.message || t('p104_alert_failed', 'Could not queue dispatch alert.');
      }
      notify(error.message || t('p104_alert_failed', 'Could not queue dispatch alert.'), 'error');
    }
  }

  /* ------------------------------------------------------------------
     Event binding + init
     ------------------------------------------------------------------ */
  function bindEvents() {
    const refreshBtn = $('p104RefreshBtn');
    if (refreshBtn) refreshBtn.addEventListener('click', () => loadData());

    const openManifest = $('p104OpenManifestBtn');
    if (openManifest) openManifest.addEventListener('click', openManifestModal);
    const closeManifest = $('p104CloseManifestBtn');
    if (closeManifest) closeManifest.addEventListener('click', closeManifestModal);
    const cancelManifest = $('p104CancelManifestBtn');
    if (cancelManifest) cancelManifest.addEventListener('click', closeManifestModal);
    const confirmManifestBtn = $('p104ConfirmManifestBtn');
    if (confirmManifestBtn) confirmManifestBtn.addEventListener('click', confirmManifest);
    const downloadManifest = $('p104DownloadManifestBtn');
    if (downloadManifest) downloadManifest.addEventListener('click', downloadManifestCsv);

    const closeInvoice = $('p104CloseInvoiceBtn');
    if (closeInvoice) closeInvoice.addEventListener('click', closeInvoiceModal);
    const closeInvoiceFoot = $('p104CloseInvoiceFootBtn');
    if (closeInvoiceFoot) closeInvoiceFoot.addEventListener('click', closeInvoiceModal);
    const printInvoiceBtn = $('p104PrintInvoiceBtn');
    if (printInvoiceBtn) printInvoiceBtn.addEventListener('click', printInvoice);
    const downloadInvoiceBtn = $('p104DownloadInvoiceBtn');
    if (downloadInvoiceBtn) downloadInvoiceBtn.addEventListener('click', downloadInvoice);

    const closeAlert = $('p104CloseAlertBtn');
    if (closeAlert) closeAlert.addEventListener('click', closeAlertModal);
    const closeAlertFoot = $('p104CloseAlertFootBtn');
    if (closeAlertFoot) closeAlertFoot.addEventListener('click', closeAlertModal);
    const triggerAlertBtn = $('p104TriggerAlertBtn');
    if (triggerAlertBtn) triggerAlertBtn.addEventListener('click', triggerAlert);
    const alertLanguage = $('p104AlertLanguage');
    if (alertLanguage) alertLanguage.addEventListener('change', refreshAlertPreview);
    const alertChannel = $('p104AlertChannel');
    if (alertChannel) alertChannel.addEventListener('change', refreshAlertPreview);

    const searchInput = $('p104SearchInput');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        state.search = e.target.value || '';
        renderOrdersTable();
      });
    }
    const stageFilter = $('p104StageFilter');
    if (stageFilter) {
      stageFilter.addEventListener('change', (e) => {
        state.stageFilter = e.target.value || 'all';
        renderOrdersTable();
      });
    }
    const courierFilter = $('p104CourierFilter');
    if (courierFilter) {
      courierFilter.addEventListener('change', (e) => {
        state.courierFilter = e.target.value || 'all';
        renderOrdersTable();
      });
    }
    const selectAll = $('p104SelectAll');
    if (selectAll) {
      selectAll.addEventListener('change', (e) => {
        const checked = Boolean(e.target.checked);
        getFilteredOrders().forEach((order) => {
          if (order.dispatchStage === 'cancelled') return;
          if (checked) state.selected.add(order.id);
          else state.selected.delete(order.id);
        });
        renderOrdersTable();
      });
    }

    const tbody = $('p104OrdersBody');
    if (tbody) {
      tbody.addEventListener('change', (e) => {
        const target = e.target;
        if (target && target.classList && target.classList.contains('p104-row-check')) {
          const id = target.getAttribute('data-order-id');
          if (id) {
            if (target.checked) state.selected.add(id);
            else state.selected.delete(id);
          }
        }
      });
      tbody.addEventListener('click', (e) => {
        const target = e.target;
        if (!target || !target.classList) return;
        const id = target.getAttribute('data-order-id');
        if (!id) return;
        if (target.classList.contains('p104-gen-awb')) handleAutoAwb(id);
        else if (target.classList.contains('p104-save-assign')) handleAssign(id);
        else if (target.classList.contains('p104-save-stage')) handleStageUpdate(id);
        else if (target.classList.contains('p104-open-invoice')) openInvoiceModal(id);
        else if (target.classList.contains('p104-open-alert')) openAlertModal(id);
      });
    }

    ['p104ManifestModal', 'p104InvoiceModal', 'p104AlertModal'].forEach((modalId) => {
      const modal = $(modalId);
      if (!modal) return;
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.hidden = true;
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      ['p104ManifestModal', 'p104InvoiceModal', 'p104AlertModal'].forEach((modalId) => {
        const modal = $(modalId);
        if (modal && !modal.hidden) modal.hidden = true;
      });
    });
  }

  function init() {
    if (!window.EM_ADMIN) return;
    window.EM_ADMIN.renderTopbar('dispatch');
    bindEvents();
    renderAll();
    loadData({ silent: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Expose for testing and diagnostics
  window.EMDispatchDesk = {
    STAGES,
    COURIERS,
    inferStateFromPincode,
    findCourier,
    generateLocalAwb,
    validateAwb,
    numberToWords,
    buildLocalView,
    buildLocalInvoice,
    buildLocalInvoiceHtml,
    buildLocalAlerts,
    getState: () => ({
      orderCount: state.orders.length,
      manifestCount: state.manifests.length,
      apiAvailable: state.apiAvailable,
      selected: Array.from(state.selected)
    }),
    reload: loadData
  };
})();
