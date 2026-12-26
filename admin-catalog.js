/**
 * ElectroMart Admin Catalog Studio — Phase 102 + Phase 103
 * Pan-India Product Portal: no-code product creator/editor drawer, catalogue
 * health validator, bulk CSV import/export with row-by-row validation preview
 * and an inline quick stock & price bulk editor with Indian GST tax math.
 *
 * Safe by default: the product creator works in local draft state and only
 * persists to the backend API when the administrator explicitly saves. Test
 * harnesses mock /api/* so db.json is never touched during local runs.
 */
(function () {
  'use strict';

  const LANGUAGES = [
    { code: 'en', label: 'English - EN' },
    { code: 'hi', label: 'हिन्दी - HI' },
    { code: 'ta', label: 'தமிழ் - TA' },
    { code: 'te', label: 'తెలుగు - TE' },
    { code: 'kn', label: 'ಕನ್ನಡ - KN' },
    { code: 'ml', label: 'മലയാളം - ML' },
    { code: 'bn', label: 'বাংলা - BN' },
    { code: 'mr', label: 'मराठी - MR' },
    { code: 'ur', label: 'اردو - UR' },
    { code: 'pa', label: 'ਪੰਜਾਬੀ - PA' },
    { code: 'gu', label: 'ગુજરાતી - GU' }
  ];

  const VALID_GST_SLABS = [0, 5, 12, 18, 28];
  const PLACEHOLDER_IMAGE = 'product-placeholder.svg';
  const QUICK_PAGE_SIZE = 25;
  const CATALOG_STORAGE_KEY = 'electromart_catalog_v1';
  const MAX_PRODUCT_IMAGES = 15;
  const SEARCH_LANGUAGES = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
  const CATEGORY_ALIASES = {
    accessories: 'accessory',
    computers: 'computer',
    mobiles: 'mobile',
    laptops: 'laptop',
    printers: 'printer'
  };

  // ------------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------------
  function $ (id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function extractText(value, fallback) {
    if (value === null || value === undefined) return fallback || '';
    if (typeof value === 'string') return value.trim() || (fallback || '');
    if (typeof value === 'number') return String(value);
    if (typeof value === 'object' && !Array.isArray(value)) {
      const lang = currentLang();
      const candidates = [value[lang], value.en, value.hi, ...Object.values(value)];
      for (const candidate of candidates) {
        if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
      }
    }
    return fallback || '';
  }
  function productNameOf(product) {
    const item = product && typeof product === 'object' ? product : {};
    return extractText(item.name) || extractText(item.title) || 'Product';
  }
  function normalizeCategorySlug(value) {
    const raw = String(value == null ? '' : value).trim().toLowerCase();
    if (!raw) return '';
    const collapsed = raw
      .replace(/&/g, ' and ')
      .replace(/[|]+/g, '-')
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '');
    return CATEGORY_ALIASES[collapsed] || collapsed;
  }
  function isMalformedCategorySlug(value) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return true;
    if (/[|&]/.test(raw) || /[\s_]/.test(raw)) return true;
    return raw !== raw.toLowerCase();
  }
  function collectLocalizedProductText(product) {
    const item = product && typeof product === 'object' ? product : {};
    const values = [];
    const push = (value) => {
      if (typeof value === 'string' && value.trim()) values.push(value);
    };
    push(item.name);
    push(item.brand);
    push(item.category);
    push(normalizeCategorySlug(item.category));
    push(item.sku);
    push(item.id);
    if (typeof item.title === 'string') {
      push(item.title);
    } else if (item.title && typeof item.title === 'object') {
      SEARCH_LANGUAGES.forEach((lang) => push(item.title[lang]));
      Object.values(item.title).forEach(push);
    }
    if (item.nameI18n && typeof item.nameI18n === 'object') {
      Object.values(item.nameI18n).forEach(push);
    }
    return values.join(' ').toLowerCase();
  }
  function productImagesOf(product) {
    const item = product && typeof product === 'object' ? product : {};
    const list = [];
    const push = (value) => {
      if (Array.isArray(value)) {
        value.forEach(push);
        return;
      }
      const src = extractText(value);
      if (src && !list.includes(src) && list.length < MAX_PRODUCT_IMAGES) list.push(src);
    };
    push(item.images);
    push(item.galleryImages);
    push(item.image);
    push(item.imageUrl);
    return list;
  }
  function productPrimaryImageOf(product) {
    const item = product && typeof product === 'object' ? product : {};
    return extractText(item.image) || extractText(item.imageUrl) || productImagesOf(item)[0] || PLACEHOLDER_IMAGE;
  }
  function normalizeStudioProduct(product) {
    const item = product && typeof product === 'object' ? product : {};
    const id = extractText(item.id) || extractText(item.sku) || '';
    const images = productImagesOf(item);
    const primary = extractText(item.image) || images[0] || '';
    return Object.assign({}, item, {
      id: id,
      sku: extractText(item.sku) || id,
      name: productNameOf(item),
      brand: extractText(item.brand),
      category: extractText(item.category),
      description: extractText(item.description),
      hsnCode: extractText(item.hsnCode),
      image: primary,
      images: images.length ? images : (primary ? [primary] : [])
    });
  }
  function isImageFile(file) {
    if (!file) return false;
    const type = String(file.type || '').toLowerCase();
    if (/^image\/(jpeg|jpg|png|webp)$/.test(type)) return true;
    const name = String(file.name || '').toLowerCase();
    return /\.(jpe?g|png|webp)$/.test(name);
  }
  function friendlyApiError(payload, fallback) {
    const raw = payload && payload.message ? String(payload.message).trim() : '';
    if (/seeded demo account is disabled/i.test(raw)) {
      return t('admin_login_required', 'Please sign in with an active admin account to save catalog changes.');
    }
    if (payload && payload.code === 'ADMIN_2FA_SESSION_REQUIRED') {
      return t('p95_locked_2fa', 'Sign in with your 6-digit code to unlock this management action.');
    }
    return raw || fallback;
  }

  /* ------------------------------------------------------------------------
     Offline multi-image uploader (max 15, drag/drop, previews, primary picker)
     ------------------------------------------------------------------------ */
  function createImageUploader(options) {
    const opts = options || {};
    const maxImages = opts.max || MAX_PRODUCT_IMAGES;
    const radioName = 'emStudioPrimaryImage';
    const state = {
      images: [],
      primary: '',
      onChange: typeof opts.onChange === 'function' ? opts.onChange : null
    };
    const fileInput = opts.fileInputId ? $(opts.fileInputId) : null;
    const chooseBtn = opts.chooseBtnId ? $(opts.chooseBtnId) : null;
    const dropZone = opts.dropZoneId ? $(opts.dropZoneId) : null;
    const previewContainer = opts.previewId ? $(opts.previewId) : null;

    function getResult() {
      const images = state.images.slice(0, maxImages);
      const primary = images.includes(state.primary) ? state.primary : (images[0] || '');
      const ordered = primary ? [primary].concat(images.filter((src) => src !== primary)) : images;
      return { images: ordered, all: images, primary: ordered[0] || '', count: images.length };
    }
    function emitChange() {
      if (!state.onChange) return;
      try { state.onChange(getResult()); } catch (error) {}
    }
    function render() {
      if (!previewContainer) return;
      if (!state.images.length) {
        previewContainer.innerHTML = '';
        return;
      }
      previewContainer.innerHTML = state.images.map((src, index) => {
        const isPrimary = src === state.primary;
        const label = isPrimary
          ? t('admin_primary_badge', 'Primary')
          : t('admin_set_primary', 'Set as primary');
        return `
          <div class="em-image-card${isPrimary ? ' is-primary' : ''}" data-image-index="${index}">
            <img src="${esc(src)}" alt="${esc(label)}" loading="lazy" decoding="async" width="160" height="96" />
            <div class="em-image-card-actions">
              <label class="em-image-primary-label">
                <input type="radio" class="em-image-primary-radio" name="${radioName}" data-index="${index}" ${isPrimary ? 'checked' : ''} />
                <span>${esc(label)}</span>
              </label>
              <button type="button" class="amz-btn-secondary em-image-remove-btn" data-index="${index}">${esc(t('p102_remove', 'Remove'))}</button>
            </div>
          </div>
        `;
      }).join('');
    }
    function setImages(images, primary) {
      const list = [];
      const push = (value) => {
        const src = extractText(value);
        if (src && !list.includes(src) && list.length < maxImages) list.push(src);
      };
      const primarySrc = extractText(primary);
      if (primarySrc) push(primarySrc);
      (Array.isArray(images) ? images : []).forEach(push);
      state.images = list;
      state.primary = primarySrc && list.includes(primarySrc) ? primarySrc : (list[0] || '');
      render();
    }
    function clear() {
      state.images = [];
      state.primary = '';
      if (fileInput) {
        try { fileInput.value = ''; } catch (error) {}
      }
      render();
    }
    function addFiles(fileList) {
      const FileReaderCtor = (typeof window !== 'undefined' && window.FileReader) ||
        (typeof FileReader !== 'undefined' ? FileReader : null);
      const incoming = Array.prototype.slice.call(fileList || []);
      if (!incoming.length) return Promise.resolve([]);
      if (!FileReaderCtor) {
        notify(t('p102_save_failed', 'Save failed.'), 'error');
        return Promise.resolve([]);
      }
      const valid = incoming.filter(isImageFile);
      if (valid.length < incoming.length) {
        notify(t('admin_image_type_error', 'Only JPG, PNG and WebP images are allowed.'), 'error');
      }
      const remaining = Math.max(0, maxImages - state.images.length);
      if (valid.length > remaining) {
        notify(t('admin_image_limit', 'You can upload up to 15 images.'), 'error');
      }
      const chosen = valid.slice(0, remaining);
      if (!chosen.length) return Promise.resolve([]);
      const reads = chosen.map((file) => new Promise((resolve) => {
        try {
          const reader = new FileReaderCtor();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => resolve('');
          reader.readAsDataURL(file);
        } catch (error) {
          resolve('');
        }
      }));
      return Promise.all(reads).then((results) => {
        results.forEach((src) => {
          if (src && state.images.length < maxImages && !state.images.includes(src)) {
            state.images.push(src);
            if (!state.primary) state.primary = src;
          }
        });
        render();
        emitChange();
        return results;
      });
    }
    if (chooseBtn && fileInput && chooseBtn.addEventListener) {
      chooseBtn.addEventListener('click', (event) => {
        if (event && event.preventDefault) event.preventDefault();
        if (typeof fileInput.click === 'function') fileInput.click();
      });
    }
    if (dropZone && fileInput && dropZone.addEventListener) {
      dropZone.addEventListener('click', (event) => {
        if (event && event.target === dropZone && typeof fileInput.click === 'function') fileInput.click();
      });
      dropZone.addEventListener('dragover', (event) => {
        if (event && event.preventDefault) event.preventDefault();
        if (dropZone.classList) dropZone.classList.add('is-dragover');
      });
      dropZone.addEventListener('dragleave', () => {
        if (dropZone.classList) dropZone.classList.remove('is-dragover');
      });
      dropZone.addEventListener('drop', (event) => {
        if (event && event.preventDefault) event.preventDefault();
        if (dropZone.classList) dropZone.classList.remove('is-dragover');
        const files = event && event.dataTransfer ? event.dataTransfer.files : null;
        addFiles(files);
      });
    }
    if (fileInput && fileInput.addEventListener) {
      fileInput.addEventListener('change', () => {
        addFiles(fileInput.files).then(() => {
          try { fileInput.value = ''; } catch (error) {}
        });
      });
    }
    if (previewContainer && previewContainer.addEventListener) {
      previewContainer.addEventListener('click', (event) => {
        const target = event && event.target;
        const button = target && typeof target.closest === 'function' ? target.closest('.em-image-remove-btn') : null;
        if (!button) return;
        const index = Number(button.getAttribute('data-index'));
        if (!Number.isFinite(index) || index < 0 || index >= state.images.length) return;
        const removed = state.images[index];
        state.images.splice(index, 1);
        if (state.primary === removed) state.primary = state.images[0] || '';
        render();
        emitChange();
      });
      previewContainer.addEventListener('change', (event) => {
        const target = event && event.target;
        if (!target || !target.classList || !target.classList.contains('em-image-primary-radio')) return;
        const index = Number(target.getAttribute('data-index'));
        if (!Number.isFinite(index) || !state.images[index]) return;
        state.primary = state.images[index];
        render();
        emitChange();
      });
    }
    render();
    return { setImages, addFiles, clear, render, getResult, getState: () => state };
  }
  function asNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  function roundCurrency(value) {
    return Number((asNumber(value) + Number.EPSILON).toFixed(2));
  }
  function formatCurrency(amount, fractionDigits) {
    const num = asNumber(amount);
    const digits = fractionDigits === undefined ? 0 : fractionDigits;
    if (typeof window !== 'undefined' && window.EMCurrency && typeof window.EMCurrency.format === 'function') {
      return window.EMCurrency.format(num, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    }).format(num);
  }
  function gstPercentOf(product) {
    const raw = asNumber(product && product.gstRate, 18);
    const percent = raw > 1 ? raw : raw * 100;
    const rounded = Math.round(percent * 100) / 100;
    return VALID_GST_SLABS.includes(rounded) ? rounded : 18;
  }
  function currentLang() {
    return String(
      localStorage.getItem('electromart_lang_v1') ||
      localStorage.getItem('electromart_lang') ||
      'en'
    ).toLowerCase();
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
    try {
      const raw = localStorage.getItem('electromart_auth_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.token) return 'Bearer ' + parsed.token;
      }
    } catch (e) {}
    try {
      if (window.EM_ADMIN && typeof window.EM_ADMIN.getSession === 'function') {
        const session = window.EM_ADMIN.getSession();
        if (session && session.token) return 'Bearer ' + session.token;
      }
    } catch (e) {}
    return '';
  }

  // ------------------------------------------------------------------
  // GST & pricing helpers (Pan-India INR)
  // ------------------------------------------------------------------
  function computeDiscountPercent(price, listPrice) {
    const p = asNumber(price);
    const lp = asNumber(listPrice);
    if (!Number.isFinite(lp) || lp <= 0 || !Number.isFinite(p) || p <= 0 || lp <= p) return 0;
    return Number(((lp - p) / lp * 100).toFixed(1));
  }

  function computeTaxBreakdown(amount, gstPercent, taxMode) {
    const value = Math.max(0, asNumber(amount));
    const gst = Math.max(0, asNumber(gstPercent));
    const mode = String(taxMode || 'inclusive').toLowerCase() === 'exclusive' ? 'exclusive' : 'inclusive';
    let base;
    let tax;
    let total;
    if (mode === 'exclusive') {
      base = value;
      tax = value * gst / 100;
      total = base + tax;
    } else {
      total = value;
      base = value / (1 + gst / 100);
      tax = total - base;
    }
    return {
      mode,
      gstPercent: gst,
      base: roundCurrency(base),
      tax: roundCurrency(tax),
      total: roundCurrency(total)
    };
  }

  // ------------------------------------------------------------------
  // CSV parsing & row validation (mirrors backend import rules)
  // ------------------------------------------------------------------
  function parseCsvRows(csvText) {
    const text = String(csvText || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 1; } else { inQuotes = false; }
        } else {
          field += ch;
        }
        continue;
      }
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        field = '';
        rows.push(row);
        row = [];
      } else if (ch === '\r') {
        if (text[i + 1] !== '\n') {
          row.push(field);
          field = '';
          rows.push(row);
          row = [];
        }
      } else {
        field += ch;
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows.filter((cells) => cells.some((cell) => String(cell).trim().length > 0));
  }

  function validateCsvRows(csvText, existingSkus) {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
      return { headerOk: false, rows: [], validCount: 0, invalidCount: 0, message: t('p102_err_empty_csv', 'Please paste CSV content to import.') };
    }
    const header = rows[0].map((cell) => String(cell || '').trim());
    const indexOf = (name) => header.indexOf(name);
    const requiredHeaders = ['name', 'brand', 'category', 'price', 'hsnCode', 'sku'];
    const missingHeaders = requiredHeaders.filter((name) => indexOf(name) === -1);
    if (missingHeaders.length) {
      return {
        headerOk: false,
        rows: [],
        validCount: 0,
        invalidCount: rows.length - 1,
        message: t('p103_csv_missing_headers', 'Missing required CSV columns: {columns}', { columns: missingHeaders.join(', ') })
      };
    }

    const knownSkus = new Set();
    (Array.isArray(existingSkus) ? existingSkus : []).forEach((sku) => {
      const token = String(sku || '').trim().toUpperCase();
      if (token) knownSkus.add(token);
    });

    const results = [];
    let validCount = 0;
    let invalidCount = 0;
    for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
      const values = rows[rowIndex];
      const get = (name) => {
        const idx = indexOf(name);
        return idx === -1 ? '' : String(values[idx] == null ? '' : values[idx]).trim();
      };
      const name = get('name');
      const brand = get('brand');
      const category = normalizeCategorySlug(get('category'));
      const price = Number(get('price'));
      const listPriceRaw = get('listPrice');
      const listPrice = listPriceRaw === '' ? price * 1.15 : Number(listPriceRaw);
      const stockRaw = get('stock');
      const stock = stockRaw === '' ? 0 : Number(stockRaw);
      const hsnCode = get('hsnCode');
      const gstRaw = get('gstRate');
      const gstSlab = gstRaw === '' ? 18 : Number(gstRaw);
      const sku = get('sku');
      const errors = [];

      if (!name) errors.push(t('p103_missing_name', 'Missing product title'));
      if (!brand) errors.push(t('p103_missing_brand', 'Missing brand'));
      if (!category) errors.push(t('p103_missing_category', 'Missing category'));
      if (!sku) errors.push(t('p103_missing_sku', 'Missing SKU'));
      if (!Number.isFinite(price) || price <= 0) errors.push(t('p103_invalid_price', 'Invalid selling price'));
      if (!Number.isFinite(listPrice) || listPrice < price) errors.push(t('p103_mrp_invalid', 'M.R.P. must be greater than or equal to selling price.'));
      if (!Number.isFinite(stock) || !Number.isInteger(stock) || stock < 0) errors.push(t('p103_stock_invalid', 'Stock must be a whole number of zero or more.'));
      if (!/^\d{8}$/.test(hsnCode)) errors.push(t('p103_invalid_hsn', 'Invalid 8-digit HSN code'));
      if (!VALID_GST_SLABS.includes(gstSlab)) errors.push(t('p103_invalid_gst', 'Invalid GST slab'));
      if (sku && knownSkus.has(sku.toUpperCase())) errors.push(t('p103_duplicate_sku', 'SKU already exists in the preview.'));
      if (sku) knownSkus.add(sku.toUpperCase());

      if (errors.length) invalidCount += 1; else validCount += 1;
      results.push({
        row: rowIndex + 1,
        sku: sku || '(none)',
        name: name || '(missing)',
        gstSlab: Number.isFinite(gstSlab) ? gstSlab : gstRaw,
        hsnCode: hsnCode || '—',
        price: Number.isFinite(price) ? price : 0,
        valid: errors.length === 0,
        errors
      });
    }
    return { headerOk: true, rows: results, validCount, invalidCount, message: '' };
  }

  // ------------------------------------------------------------------
  // Draft product state
  // ------------------------------------------------------------------
  const draft = {
    id: '', sku: '', name: '', brand: '', category: '', description: '',
    price: 0, listPrice: 0, gstRate: 18, hsnCode: '', stock: 0, image: '',
    gallery: '', aboutThisItem: '', specs: [], aPlusHighlights: '', variants: '',
    isEditing: false, editingId: null
  };
  let imageUploader = null;

  function resetDraft() {
    draft.id = ''; draft.sku = ''; draft.name = ''; draft.brand = ''; draft.category = '';
    draft.description = '';
    draft.price = 0; draft.listPrice = 0; draft.gstRate = 18; draft.hsnCode = '';
    draft.stock = 0; draft.image = ''; draft.gallery = '';
    draft.aboutThisItem = ''; draft.specs = []; draft.aPlusHighlights = ''; draft.variants = '';
    draft.isEditing = false; draft.editingId = null;
  }

  // ------------------------------------------------------------------
  // DOM refs
  // ------------------------------------------------------------------
  const refs = {
    productId: $('p102ProductId'),
    sku: $('p103ProductSku'),
    title: $('p102ProductTitle'),
    brand: $('p102ProductBrand'),
    category: $('p102ProductCategory'),
    description: $('p103ProductDescription'),
    price: $('p102ProductPrice'),
    listPrice: $('p102ProductListPrice'),
    discountBadge: $('p102DiscountBadge'),
    gst: $('p102ProductGst'),
    hsn: $('p102ProductHsn'),
    stock: $('p102ProductStock'),
    image: $('p102ProductImage'),
    previewImageBtn: $('p102PreviewImageBtn'),
    imagePreview: $('p102PrimaryImagePreview'),
    imageThumb: $('p102PrimaryImageThumb'),
    imageDropZone: $('p102ImageDropZone'),
    imageFileInput: $('p102ImageFileInput'),
    imageChooseBtn: $('p102ChooseImagesBtn'),
    imagePreviews: $('p102ImagePreviews'),
    gallery: $('p102ProductGallery'),
    aboutThisItem: $('p102AboutThisItem'),
    specsBuilder: $('p102SpecsBuilder'),
    addSpecRow: $('addSpecRowBtn'),
    aPlusHighlights: $('p102APlusHighlights'),
    variants: $('p102Variants'),
    creatorBackdrop: $('productCreatorBackdrop'),
    creatorPanel: $('productCreatorPanel'),
    creatorTitle: $('productCreatorTitle'),
    closeCreator: $('closeProductCreatorBtn'),
    cancelCreator: $('cancelProductCreatorBtn'),
    saveCreator: $('saveProductCreatorBtn'),
    openCreator: $('openProductCreatorBtn'),
    pdpImage: $('p102PdpPreviewImage'),
    pdpBadge: $('p102PdpPreviewBadge'),
    pdpTitle: $('p102PdpPreviewTitle'),
    pdpBrand: $('p102PdpPreviewBrand'),
    pdpCategory: $('p102PdpPreviewCategory'),
    pdpPrice: $('p102PdpPreviewPrice'),
    pdpListPrice: $('p102PdpPreviewListPrice'),
    pdpDiscount: $('p102PdpPreviewDiscount'),
    pdpGst: $('p102PdpPreviewGst'),
    pdpHsn: $('p102PdpPreviewHsn'),
    pdpStock: $('p102PdpPreviewStock'),
    pdpSpecs: $('p102PdpPreviewSpecs'),
    pdpAbout: $('p102PdpPreviewAbout'),
    pdpAPlus: $('p102PdpPreviewAPlus'),
    importCsv: $('p102ImportCsv'),
    importResult: $('p102ImportResult'),
    csvFileInput: $('p103CsvFileInput'),
    validateCsvBtn: $('p103ValidateCsvBtn'),
    csvPreviewSummary: $('p103CsvPreviewSummary'),
    csvPreviewWrap: $('p103CsvPreviewWrap'),
    csvPreviewBody: $('p103CsvPreviewBody'),
    quickSearch: $('p103QuickSearch'),
    taxMode: $('p103TaxMode'),
    quickSummary: $('p103QuickSummary'),
    pendingChanges: $('p103PendingChanges'),
    quickEditorBody: $('p103QuickEditorBody'),
    quickEmpty: $('p103QuickEmpty'),
    quickPrev: $('p103QuickPrevBtn'),
    quickNext: $('p103QuickNextBtn'),
    quickPageInfo: $('p103QuickPageInfo'),
    quickApply: $('p103QuickApplyBtn'),
    quickReset: $('p103QuickResetBtn'),
    healthIssuesBody: $('healthIssuesBody'),
    healthIssuesWrap: $('healthIssuesWrap'),
    healthEmpty: $('healthEmpty'),
    healthTotal: $('healthTotal'),
    healthErrors: $('healthErrors'),
    healthWarnings: $('healthWarnings'),
    healthCompleteness: $('healthCompleteness')
  };

  // ------------------------------------------------------------------
  // Live PDP preview
  // ------------------------------------------------------------------
  function updatePdpPreview() {
    if (!refs.title) return;
    const name = refs.title.value.trim() || '—';
    const brand = refs.brand.value.trim() || '—';
    const category = refs.category.value.trim() || '—';
    const price = asNumber(refs.price.value);
    const listPrice = asNumber(refs.listPrice.value);
    const gst = asNumber(refs.gst.value);
    const hsn = refs.hsn.value.trim();
    const stock = asNumber(refs.stock.value);
    const uploaderResult = imageUploader ? imageUploader.getResult() : { primary: '', images: [] };
    const image = uploaderResult.primary || refs.image.value.trim() || PLACEHOLDER_IMAGE;
    const discount = computeDiscountPercent(price, listPrice);

    if (refs.pdpImage) refs.pdpImage.src = image;
    if (refs.pdpImage) refs.pdpImage.onerror = function () { this.src = PLACEHOLDER_IMAGE; };
    if (refs.pdpBadge) {
      refs.pdpBadge.textContent = t('p102_preview_label', 'Preview');
      refs.pdpBadge.style.display = image ? 'inline-block' : 'none';
    }
    if (refs.pdpTitle) refs.pdpTitle.textContent = name;
    if (refs.pdpBrand) refs.pdpBrand.textContent = t('p102_brand_label', 'Brand') + ': ' + brand;
    if (refs.pdpCategory) refs.pdpCategory.textContent = t('p102_category_label', 'Category') + ': ' + category;
    if (refs.pdpPrice) refs.pdpPrice.textContent = formatCurrency(price);
    if (refs.pdpListPrice) {
      refs.pdpListPrice.textContent = listPrice > 0 ? formatCurrency(listPrice) : '—';
      refs.pdpListPrice.style.display = listPrice > 0 ? 'inline' : 'none';
    }
    if (refs.pdpDiscount) {
      refs.pdpDiscount.textContent = discount > 0 ? discount + '% off' : '';
      refs.pdpDiscount.style.display = discount > 0 ? 'inline-block' : 'none';
    }
    if (refs.pdpGst) refs.pdpGst.textContent = t('p102_gst_label', 'GST') + ': ' + gst + '%';
    if (refs.pdpHsn) refs.pdpHsn.textContent = t('p102_hsn_label', 'HSN') + ': ' + (hsn || '—');
    if (refs.pdpStock) refs.pdpStock.textContent = t('p102_stock_label', 'Stock') + ': ' + stock + ' ' + t('p102_units_label', 'units');

    if (refs.pdpSpecs) {
      const specRows = refs.specsBuilder ? refs.specsBuilder.querySelectorAll('.amz-spec-row') : [];
      let html = '';
      specRows.forEach((row) => {
        const key = row.querySelector('.amz-spec-key').value.trim();
        const val = row.querySelector('.amz-spec-value').value.trim();
        if (key || val) {
          html += '<div style="margin:4px 0;"><strong>' + esc(key) + ':</strong> ' + esc(val) + '</div>';
        }
      });
      refs.pdpSpecs.innerHTML = html || '<em>' + esc(t('p102_no_specs', 'No specifications added.')) + '</em>';
    }

    if (refs.pdpAbout) {
      const aboutText = refs.aboutThisItem ? refs.aboutThisItem.value.trim() : '';
      if (aboutText) {
        const bullets = aboutText.split(/\n/).filter((line) => line.trim().length > 0);
        const html = bullets.map((b) => '<div style="margin:3px 0;">• ' + esc(b) + '</div>').join('');
        refs.pdpAbout.innerHTML = '<strong>' + esc(t('p102_about_preview_title', 'About this item')) + ':</strong>' + html;
      } else {
        refs.pdpAbout.innerHTML = '<em>' + esc(t('p102_no_about', 'No highlights added.')) + '</em>';
      }
    }

    if (refs.pdpAPlus) {
      const aPlusText = refs.aPlusHighlights ? refs.aPlusHighlights.value.trim() : '';
      if (aPlusText) {
        const highlights = aPlusText.split(/\n/).filter((line) => line.trim().length > 0);
        const html = highlights.map((h) => '<div style="margin:3px 0;">✦ ' + esc(h) + '</div>').join('');
        refs.pdpAPlus.innerHTML = '<strong>' + esc(t('p102_a_plus_preview_title', 'A+ Brand Highlights')) + ':</strong>' + html;
      } else {
        refs.pdpAPlus.innerHTML = '<em>' + esc(t('p102_no_a_plus', 'No A+ highlights added.')) + '</em>';
      }
    }
  }

  imageUploader = createImageUploader({
    fileInputId: 'p102ImageFileInput',
    chooseBtnId: 'p102ChooseImagesBtn',
    dropZoneId: 'p102ImageDropZone',
    previewId: 'p102ImagePreviews',
    onChange: function () { updatePdpPreview(); }
  });

  function createSpecRow(spec) {
    const row = document.createElement('div');
    row.className = 'amz-spec-row';
    const keyInput = document.createElement('input');
    keyInput.type = 'text';
    keyInput.placeholder = 'Key (e.g. Processor)';
    keyInput.className = 'amz-spec-key';
    keyInput.value = (spec && spec.key) || '';
    const valueInput = document.createElement('input');
    valueInput.type = 'text';
    valueInput.placeholder = 'Value (e.g. Intel Core i7)';
    valueInput.className = 'amz-spec-value';
    valueInput.value = (spec && spec.value) || '';
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'amz-btn-danger amz-btn-sm amz-remove-spec';
    removeBtn.textContent = '✕';
    removeBtn.setAttribute('aria-label', t('p102_remove', 'Remove'));
    row.appendChild(keyInput);
    row.appendChild(valueInput);
    row.appendChild(removeBtn);
    return row;
  }

  function bindPreviewInputs() {
    const inputs = [
      refs.sku, refs.title, refs.brand, refs.category, refs.description, refs.price,
      refs.listPrice, refs.gst, refs.hsn, refs.stock, refs.image, refs.gallery,
      refs.aboutThisItem, refs.aPlusHighlights, refs.variants
    ];
    inputs.forEach((input) => {
      if (!input) return;
      input.addEventListener('input', updatePdpPreview);
      input.addEventListener('change', updatePdpPreview);
    });
    if (refs.addSpecRow && refs.specsBuilder) {
      refs.addSpecRow.addEventListener('click', () => {
        refs.specsBuilder.appendChild(createSpecRow(null));
        updatePdpPreview();
      });
      refs.specsBuilder.addEventListener('input', updatePdpPreview);
      refs.specsBuilder.addEventListener('click', (e) => {
        if (e.target.classList.contains('amz-remove-spec')) {
          const row = e.target.closest('.amz-spec-row');
          if (row) row.remove();
          updatePdpPreview();
        }
      });
    }
  }

  // ------------------------------------------------------------------
  // Image preview with fallback check
  // ------------------------------------------------------------------
  if (refs.previewImageBtn && refs.image && refs.imagePreview && refs.imageThumb) {
    refs.previewImageBtn.addEventListener('click', () => {
      const url = refs.image.value.trim();
      if (!url) {
        refs.imagePreview.hidden = true;
        return;
      }
      refs.imageThumb.src = url;
      refs.imageThumb.onerror = function () {
        this.src = PLACEHOLDER_IMAGE;
        notify(t('p102_image_fallback', 'Image failed to load — showing placeholder fallback.'), 'warn');
      };
      refs.imagePreview.hidden = false;
      updatePdpPreview();
    });
  }

  // Auto-discount badge as the user types
  if (refs.price && refs.listPrice && refs.discountBadge) {
    [refs.price, refs.listPrice].forEach((el) => {
      el.addEventListener('input', () => {
        const discount = computeDiscountPercent(refs.price.value, refs.listPrice.value);
        refs.discountBadge.textContent = discount > 0 ? discount + '% off' : '';
        refs.discountBadge.style.display = discount > 0 ? 'inline-block' : 'none';
        updatePdpPreview();
      });
    });
  }

  // ------------------------------------------------------------------
  // Creator modal drawer open/close
  // ------------------------------------------------------------------
  let lastFocusedBeforeDrawer = null;

  function openCreator(editingProduct) {
    resetDraft();
    lastFocusedBeforeDrawer = document.activeElement;
    if (refs.creatorBackdrop) refs.creatorBackdrop.hidden = false;
    if (refs.creatorPanel) refs.creatorPanel.hidden = false;
    if (refs.creatorTitle) {
      refs.creatorTitle.textContent = editingProduct
        ? t('p102_edit_product', 'Edit Product')
        : t('p102_create_product', 'Create New Product');
    }
    if (editingProduct) {
      const editingName = productNameOf(editingProduct);
      const editingImages = productImagesOf(editingProduct);
      const editingPrimary = productPrimaryImageOf(editingProduct);
      draft.isEditing = true;
      draft.editingId = editingProduct.id;
      refs.productId.value = editingProduct.id || '';
      refs.sku.value = extractText(editingProduct.sku) || extractText(editingProduct.id) || '';
      refs.title.value = editingName;
      refs.brand.value = extractText(editingProduct.brand);
      refs.category.value = extractText(editingProduct.category);
      refs.description.value = extractText(editingProduct.description);
      refs.price.value = editingProduct.price || '';
      refs.listPrice.value = editingProduct.listPrice || '';
      refs.gst.value = String(gstPercentOf(editingProduct));
      refs.hsn.value = extractText(editingProduct.hsnCode);
      refs.stock.value = editingProduct.stock || '';
      refs.image.value = editingPrimary && !/^data:/i.test(editingPrimary) ? editingPrimary : '';
      refs.gallery.value = editingImages
        .filter((src) => !/^data:/i.test(src) && src !== editingPrimary)
        .join(', ');
      if (refs.aboutThisItem) {
        refs.aboutThisItem.value = Array.isArray(editingProduct.aboutThisItem) ? editingProduct.aboutThisItem.join('\n') : '';
      }
      if (refs.aPlusHighlights) {
        refs.aPlusHighlights.value = Array.isArray(editingProduct.aPlusHighlights) ? editingProduct.aPlusHighlights.join('\n') : '';
      }
      if (refs.variants) {
        refs.variants.value = editingProduct.variants ? JSON.stringify(editingProduct.variants, null, 2) : '';
      }
      if (refs.specsBuilder) {
        refs.specsBuilder.innerHTML = '';
        (editingProduct.specs || []).forEach((spec) => {
          refs.specsBuilder.appendChild(createSpecRow(spec));
        });
      }
      if (imageUploader) imageUploader.setImages(editingImages, editingPrimary);
      const discount = computeDiscountPercent(editingProduct.price, editingProduct.listPrice);
      if (refs.discountBadge) {
        refs.discountBadge.textContent = discount > 0 ? discount + '% off' : '';
        refs.discountBadge.style.display = discount > 0 ? 'inline-block' : 'none';
      }
      if (refs.imagePreview) refs.imagePreview.hidden = !editingPrimary;
      if (refs.imageThumb && editingPrimary) refs.imageThumb.src = editingPrimary;
    } else {
      refs.productId.value = '';
      refs.sku.value = '';
      refs.title.value = '';
      refs.brand.value = '';
      refs.category.value = '';
      refs.description.value = '';
      refs.price.value = '';
      refs.listPrice.value = '';
      refs.gst.value = '18';
      refs.hsn.value = '';
      refs.stock.value = '';
      refs.image.value = '';
      refs.gallery.value = '';
      if (refs.aboutThisItem) refs.aboutThisItem.value = '';
      if (refs.aPlusHighlights) refs.aPlusHighlights.value = '';
      if (refs.variants) refs.variants.value = '';
      if (refs.specsBuilder) refs.specsBuilder.innerHTML = '';
      if (imageUploader) imageUploader.clear();
      if (refs.discountBadge) { refs.discountBadge.textContent = ''; refs.discountBadge.style.display = 'none'; }
      if (refs.imagePreview) refs.imagePreview.hidden = true;
    }
    updatePdpPreview();
    if (refs.title) {
      try { refs.title.focus(); } catch (e) {}
    }
  }

  function closeCreator() {
    if (refs.creatorPanel) refs.creatorPanel.hidden = true;
    if (refs.creatorBackdrop) refs.creatorBackdrop.hidden = true;
    resetDraft();
    if (lastFocusedBeforeDrawer && typeof lastFocusedBeforeDrawer.focus === 'function') {
      try { lastFocusedBeforeDrawer.focus(); } catch (e) {}
    }
  }

  if (refs.openCreator) refs.openCreator.addEventListener('click', () => openCreator(null));
  if (refs.closeCreator) refs.closeCreator.addEventListener('click', closeCreator);
  if (refs.cancelCreator) refs.cancelCreator.addEventListener('click', closeCreator);
  if (refs.creatorBackdrop) refs.creatorBackdrop.addEventListener('click', closeCreator);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && refs.creatorPanel && !refs.creatorPanel.hidden) {
      closeCreator();
    }
  });

  // ------------------------------------------------------------------
  // Save product (draft → API)
  // ------------------------------------------------------------------
  function validateDraft() {
    const errors = [];
    const name = refs.title.value.trim();
    const brand = refs.brand.value.trim();
    const category = refs.category.value.trim();
    const sku = (refs.sku.value || refs.productId.value || '').trim();
    const price = Number(refs.price.value);
    const listPrice = Number(refs.listPrice.value);
    const hsn = refs.hsn.value.trim();
    const gst = Number(refs.gst.value);
    const stock = Number(refs.stock.value);

    if (!name) errors.push(t('p102_err_name', 'Product title is required.'));
    if (!brand) errors.push(t('p102_err_brand', 'Brand is required.'));
    if (!category) errors.push(t('p102_err_category', 'Category is required.'));
    if (category && /[|&]/.test(category)) errors.push(t('p102_category_hint', 'Avoid malformed slugs containing "|" or "&".'));
    if (!sku) errors.push(t('p103_sku_required', 'SKU is required.'));
    if (!Number.isFinite(price) || price <= 0) errors.push(t('p102_err_price', 'Deal price must be greater than zero.'));
    if (!Number.isFinite(listPrice) || listPrice <= price) errors.push(t('p102_err_list_price', 'M.R.P. must be greater than the deal price.'));
    if (!/^\d{8}$/.test(hsn)) errors.push(t('p102_err_hsn', 'HSN code must be 8 digits.'));
    if (!VALID_GST_SLABS.includes(gst)) errors.push(t('p102_err_gst', 'GST slab must be 0, 5, 12, 18 or 28 percent.'));
    if (!Number.isFinite(stock) || stock < 0 || Math.floor(stock) !== stock) errors.push(t('p102_err_stock', 'Stock must be a whole number of zero or more.'));
    return errors;
  }

  function buildDraftPayload() {
    const specs = [];
    if (refs.specsBuilder) {
      refs.specsBuilder.querySelectorAll('.amz-spec-row').forEach((row) => {
        const key = row.querySelector('.amz-spec-key').value.trim();
        const val = row.querySelector('.amz-spec-value').value.trim();
        if (key || val) specs.push({ key, value: val });
      });
    }

    let variants = {};
    try {
      const raw = refs.variants ? refs.variants.value.trim() : '';
      if (raw) variants = JSON.parse(raw);
      if (!variants || typeof variants !== 'object' || Array.isArray(variants)) variants = {};
    } catch (e) {
      variants = {};
    }

    const sku = (refs.sku.value || refs.productId.value || '').trim();
    const uploaderResult = imageUploader ? imageUploader.getResult() : { primary: '', images: [] };
    const urlPrimary = refs.image ? refs.image.value.trim() : '';
    const galleryUrls = refs.gallery
      ? refs.gallery.value.split(/[\n,]+/).map((u) => u.trim()).filter(Boolean)
      : [];
    const mergedImages = [];
    const pushImage = (src) => {
      const value = extractText(src);
      if (value && !mergedImages.includes(value) && mergedImages.length < MAX_PRODUCT_IMAGES) mergedImages.push(value);
    };
    if (uploaderResult.primary) pushImage(uploaderResult.primary);
    if (urlPrimary) pushImage(urlPrimary);
    galleryUrls.forEach(pushImage);
    (uploaderResult.images || []).forEach(pushImage);

    return {
      id: refs.productId.value.trim() || null,
      sku,
      name: refs.title.value.trim(),
      brand: refs.brand.value.trim(),
      category: normalizeCategorySlug(refs.category.value.trim()) || refs.category.value.trim(),
      description: refs.description ? refs.description.value.trim() : '',
      segment: 'b2c',
      price: roundCurrency(asNumber(refs.price.value)),
      listPrice: roundCurrency(asNumber(refs.listPrice.value) || asNumber(refs.price.value) * 1.15),
      gstRate: asNumber(refs.gst.value) / 100,
      hsnCode: refs.hsn.value.trim(),
      stock: Math.max(0, Math.floor(asNumber(refs.stock.value, 0))),
      image: mergedImages[0] || '',
      images: mergedImages,
      galleryImages: mergedImages,
      aboutThisItem: refs.aboutThisItem.value.split(/\n/).map((l) => l.trim()).filter(Boolean),
      specs,
      aPlusHighlights: refs.aPlusHighlights.value.split(/\n/).map((l) => l.trim()).filter(Boolean),
      variants,
      status: 'active',
      fulfillment: 'fbm',
      featured: false,
      keywords: [],
      moq: 0,
      updatedAt: new Date().toISOString()
    };
  }

  if (refs.saveCreator) {
    refs.saveCreator.addEventListener('click', async () => {
      const errors = validateDraft();
      if (errors.length) {
        notify(errors.join(' '), 'error');
        return;
      }
      const payload = buildDraftPayload();
      const btn = refs.saveCreator;
      btn.disabled = true;
      try {
        const token = readSessionToken();
        const url = draft.isEditing && draft.editingId
          ? apiBaseUrl() + '/products/' + encodeURIComponent(String(draft.editingId))
          : apiBaseUrl() + '/products';
        const method = draft.isEditing && draft.editingId ? 'PUT' : 'POST';
        const response = await window.fetch(url, {
          method,
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(token ? { Authorization: token } : {})
          },
          body: JSON.stringify(payload)
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          notify(friendlyApiError(body, t('p102_save_failed', 'Save failed.')), 'error');
          return;
        }
        notify(draft.isEditing ? t('p102_saved', 'Product saved.') : t('p102_created', 'Product created.'), 'success');
        closeCreator();
        loadCatalogueHealth();
      } catch (err) {
        // Offline fallback: keep draft in localStorage so nothing is lost.
        try {
          const pending = JSON.parse(localStorage.getItem('electromart_catalog_drafts_v1') || '[]');
          pending.push({ ...payload, createdAt: new Date().toISOString() });
          localStorage.setItem('electromart_catalog_drafts_v1', JSON.stringify(pending));
        } catch (e) {}
        notify(t('p102_saved_locally', 'Saved locally (offline). Will sync on next save.'), 'info');
        closeCreator();
      } finally {
        btn.disabled = false;
      }
    });
  }

  // ------------------------------------------------------------------
  // Catalogue loading, health validator & quick editor state
  // ------------------------------------------------------------------
  let studioCatalog = [];

  async function fetchStudioCatalog() {
    try {
      const token = readSessionToken();
      const response = await window.fetch(apiBaseUrl() + '/products?status=all', {
        headers: {
          Accept: 'application/json',
          ...(token ? { Authorization: token } : {})
        }
      });
      if (response && response.ok) {
        const body = await response.json();
        if (body && Array.isArray(body.products) && body.products.length) {
          return body.products.map(normalizeStudioProduct);
        }
      }
    } catch (e) {}
    const fallback = (window.EM_ADMIN && typeof window.EM_ADMIN.getCatalog === 'function')
      ? window.EM_ADMIN.getCatalog()
      : [];
    return (Array.isArray(fallback) ? fallback : []).map(normalizeStudioProduct);
  }

  function persistLocalCatalogIfPresent(list) {
    try {
      if (localStorage.getItem(CATALOG_STORAGE_KEY)) {
        localStorage.setItem(CATALOG_STORAGE_KEY, JSON.stringify(list));
      }
    } catch (e) {}
  }

  async function loadCatalogueHealth() {
    studioCatalog = await fetchStudioCatalog();
    renderCatalogueHealth(studioCatalog);
    renderQuickEditor();
  }

  function renderCatalogueHealth(products) {
    const list = Array.isArray(products) ? products : [];
    const issues = [];
    const seenSkus = new Map();

    list.forEach((product, index) => {
      const id = String(product.id || '');
      const sku = String(product.sku || '').toUpperCase().trim();
      const price = asNumber(product.price);
      const listPrice = asNumber(product.listPrice);
      const stock = asNumber(product.stock);
      const hsn = String(product.hsnCode || '').trim();
      const gst = gstPercentOf(product);
      const image = String(product.image || '').trim();
      const category = String(product.category || '').trim();

      if (!id) issues.push({ index, productId: id, code: 'MISSING_ID', severity: 'error', message: t('p102_issue_missing_id', 'Product is missing an ID.') });
      if (!sku && !id) issues.push({ index, productId: id, code: 'MISSING_SKU', severity: 'error', message: t('p102_issue_missing_sku', 'Product has no SKU or ID.') });
      if (sku) {
        if (seenSkus.has(sku)) {
          issues.push({ index, productId: id, code: 'DUPLICATE_SKU', severity: 'error', message: t('p102_issue_duplicate_sku', 'Duplicate SKU') + ' "' + sku + '".' });
        } else {
          seenSkus.set(sku, index);
        }
      }
      if (!Number.isFinite(price) || price <= 0) issues.push({ index, productId: id, code: 'INVALID_PRICE', severity: 'error', message: t('p102_issue_invalid_price', 'Selling price must be greater than zero.') });
      if (!Number.isFinite(listPrice) || listPrice < price) issues.push({ index, productId: id, code: 'INVALID_LIST_PRICE', severity: 'warn', message: t('p102_issue_invalid_list_price', 'M.R.P. must be greater than selling price.') });
      if (!Number.isInteger(stock) || stock < 0) issues.push({ index, productId: id, code: 'INVALID_STOCK', severity: 'error', message: t('p102_issue_invalid_stock', 'Stock must be a non-negative whole number.') });
      if (!/^\d{8}$/.test(hsn)) issues.push({ index, productId: id, code: 'INVALID_HSN', severity: 'error', message: t('p102_issue_invalid_hsn', 'HSN code must be 8 digits.') });
      if (!VALID_GST_SLABS.includes(gst)) issues.push({ index, productId: id, code: 'INVALID_GST', severity: 'warn', message: t('p102_issue_invalid_gst', 'GST slab must be 0/5/12/18/28 percent.') });
      if (!category) issues.push({ index, productId: id, code: 'MISSING_CATEGORY', severity: 'error', message: t('p102_err_category', 'Category is required.') });
      else if (isMalformedCategorySlug(category)) issues.push({ index, productId: id, code: 'MALFORMED_CATEGORY', severity: 'warn', message: t('p102_category_hint', 'Avoid malformed slugs containing "|" or "&".') });
      if (!image) issues.push({ index, productId: id, code: 'MISSING_IMAGE', severity: 'error', message: t('p102_issue_missing_image', 'Product has no primary image URL.') });
    });

    const errorCount = issues.filter((i) => i.severity === 'error').length;
    const warnCount = issues.filter((i) => i.severity === 'warn').length;

    if (refs.healthTotal) refs.healthTotal.textContent = String(list.length);
    if (refs.healthErrors) refs.healthErrors.textContent = String(errorCount);
    if (refs.healthWarnings) refs.healthWarnings.textContent = String(warnCount);

    let totalScore = 0;
    list.forEach((product) => {
      totalScore += productCompletenessPercent(product);
    });
    const avg = list.length ? Math.round(totalScore / list.length) : 0;
    if (refs.healthCompleteness) refs.healthCompleteness.textContent = avg + '%';

    if (refs.healthIssuesWrap && refs.healthEmpty && refs.healthIssuesBody) {
      if (issues.length) {
        refs.healthIssuesWrap.hidden = false;
        refs.healthEmpty.hidden = true;
        refs.healthIssuesBody.innerHTML = issues.map((issue, i) => {
          const sevClass = issue.severity === 'error' ? 'urgent' : 'warn';
          const product = list[issue.index] || {};
          return [
            '<tr>',
            '<td>' + (i + 1) + '</td>',
            '<td><strong>' + esc(String(product.name || product.title || 'Product')) + '</strong></td>',
            '<td><code>' + esc(issue.productId || '—') + '</code></td>',
            '<td>' + esc(issue.message) + '</td>',
            '<td><span class="status-pill ' + sevClass + '">' + esc(issue.severity) + '</span></td>',
            '<td><button type="button" class="amz-btn-secondary amz-btn-sm p102-edit-product-btn" data-pid="' + esc(issue.productId) + '">' + esc(t('p102_edit', 'Edit')) + '</button></td>',
            '</tr>'
          ].join('');
        }).join('');
        refs.healthIssuesBody.querySelectorAll('.p102-edit-product-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const pid = btn.dataset.pid;
            const product = list.find((p) => String(p.id) === pid);
            if (product) openCreator(product);
          });
        });
      } else {
        refs.healthIssuesWrap.hidden = true;
        refs.healthEmpty.hidden = false;
      }
    }
  }

  function productCompletenessPercent(product) {
    const checks = [
      Boolean(product.name && String(product.name).trim()),
      Boolean(product.brand && String(product.brand).trim()),
      Boolean(product.category && String(product.category).trim()),
      Boolean(Number.isFinite(asNumber(product.price, NaN)) && asNumber(product.price) > 0),
      Boolean(Number.isFinite(asNumber(product.listPrice, NaN)) && asNumber(product.listPrice) > asNumber(product.price)),
      Boolean(/^\d{8}$/.test(String(product.hsnCode || '').trim())),
      Boolean(VALID_GST_SLABS.includes(gstPercentOf(product))),
      Boolean(product.sku && String(product.sku).trim()),
      Boolean(product.image && String(product.image).trim()),
      Boolean(product.description && String(product.description).trim()),
      Boolean(Array.isArray(product.keywords) && product.keywords.length > 0),
      Boolean(Array.isArray(product.specs) && product.specs.length > 0),
      Boolean(Array.isArray(product.aboutThisItem) && product.aboutThisItem.length > 0),
      Boolean(Number.isFinite(asNumber(product.stock, NaN)) && asNumber(product.stock) >= 0)
    ];
    return Math.round((checks.filter(Boolean).length / checks.length) * 100);
  }

  if ($('refreshHealthBtn')) $('refreshHealthBtn').addEventListener('click', loadCatalogueHealth);

  // ------------------------------------------------------------------
  // Bulk CSV import / export + validation preview
  // ------------------------------------------------------------------
  let lastValidatedCsv = '';
  let lastPreviewResult = null;

  function renderCsvPreview(result) {
    if (!refs.csvPreviewSummary || !refs.csvPreviewWrap || !refs.csvPreviewBody) return;
    if (!result || !result.headerOk) {
      refs.csvPreviewSummary.textContent = (result && result.message) || t('p103_csv_preview_empty', 'Paste CSV rows or choose a CSV file, then run Validate & Preview.');
      refs.csvPreviewWrap.hidden = true;
      refs.csvPreviewBody.innerHTML = '';
      return;
    }
    refs.csvPreviewSummary.textContent = t('p103_csv_summary', '{valid} valid row(s), {invalid} invalid row(s).', {
      valid: result.validCount,
      invalid: result.invalidCount
    });
    refs.csvPreviewWrap.hidden = false;
    refs.csvPreviewBody.innerHTML = result.rows.map((row) => {
      const rowClass = row.valid ? 'csv-row-valid' : 'csv-row-invalid';
      const statusHtml = row.valid
        ? '<span class="amz-status-pill valid">' + esc(t('p103_csv_valid', 'Valid')) + '</span>'
        : '<span class="amz-status-pill invalid">' + esc(t('p103_csv_invalid', 'Invalid')) + '</span>';
      const errorText = row.errors.length ? row.errors.map((item) => esc(item)).join('; ') : '—';
      return [
        '<tr class="' + rowClass + '">',
        '<td>' + row.row + '</td>',
        '<td><code>' + esc(row.sku) + '</code></td>',
        '<td>' + esc(row.name) + '</td>',
        '<td>' + esc(row.gstSlab) + '%</td>',
        '<td><code>' + esc(row.hsnCode) + '</code></td>',
        '<td>' + esc(formatCurrency(row.price)) + '</td>',
        '<td>' + statusHtml + '</td>',
        '<td>' + errorText + '</td>',
        '</tr>'
      ].join('');
    }).join('');
  }

  function runCsvValidation() {
    const csv = refs.importCsv ? refs.importCsv.value.trim() : '';
    const existingSkus = studioCatalog.map((product) => product.sku).filter(Boolean);
    const result = validateCsvRows(csv, existingSkus);
    lastValidatedCsv = csv;
    lastPreviewResult = result;
    renderCsvPreview(result);
    if ($('importCsvBtn')) $('importCsvBtn').disabled = !result.headerOk || result.validCount === 0;
    return result;
  }

  if (refs.csvFileInput) {
    refs.csvFileInput.addEventListener('change', () => {
      const file = refs.csvFileInput.files && refs.csvFileInput.files[0];
      if (!file || !refs.importCsv) return;
      const reader = new FileReader();
      reader.onload = () => {
        refs.importCsv.value = String(reader.result || '');
        runCsvValidation();
      };
      reader.readAsText(file);
    });
  }

  if (refs.validateCsvBtn) {
    refs.validateCsvBtn.addEventListener('click', () => {
      const result = runCsvValidation();
      if (!result.headerOk && result.message) notify(result.message, 'error');
    });
  }

  if (refs.importCsv) {
    refs.importCsv.addEventListener('input', () => {
      if (lastValidatedCsv !== refs.importCsv.value.trim()) {
        lastPreviewResult = null;
        if ($('importCsvBtn')) $('importCsvBtn').disabled = false;
      }
    });
  }

  if ($('exportCatalogCsvBtn')) {
    $('exportCatalogCsvBtn').addEventListener('click', async () => {
      try {
        const token = readSessionToken();
        const response = await window.fetch(apiBaseUrl() + '/admin/catalog/export', {
          headers: { Accept: 'text/csv', ...(token ? { Authorization: token } : {}) }
        });
        if (!response.ok) {
          notify(t('p102_export_failed', 'Export failed.'), 'error');
          return;
        }
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'electromart_catalog_export.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        notify(t('p102_exported', 'Catalogue exported.'), 'success');
      } catch (err) {
        notify(t('p102_export_failed', 'Export failed.'), 'error');
      }
    });
  }

  if ($('downloadTemplateBtn')) {
    $('downloadTemplateBtn').addEventListener('click', () => {
      const header = 'id,name,brand,category,price,listPrice,gstRate,hsnCode,sku,stock,image,description\n';
      const example = 'EM-LAPTOP-001,ASUS ROG Strix G16,ASUS,laptops,79920,99771,18,84713010,EM-LAPTOP-001,16,https://images.unsplash.com/photo-1603302576837-37561b2e2302,16-inch gaming laptop with RTX graphics\n';
      const blob = new Blob([header + example], { type: 'text/csv; charset=utf-8' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'electromart_catalog_template.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      notify(t('p103_csv_template_downloaded', 'Sample CSV template downloaded.'), 'success');
    });
  }

  if ($('clearImportBtn')) {
    $('clearImportBtn').addEventListener('click', () => {
      if (refs.importCsv) refs.importCsv.value = '';
      if (refs.csvFileInput) refs.csvFileInput.value = '';
      if (refs.importResult) { refs.importResult.hidden = true; refs.importResult.innerHTML = ''; }
      lastValidatedCsv = '';
      lastPreviewResult = null;
      renderCsvPreview(null);
      if ($('importCsvBtn')) $('importCsvBtn').disabled = false;
    });
  }

  if ($('importCsvBtn')) {
    $('importCsvBtn').addEventListener('click', async () => {
      const csv = refs.importCsv.value.trim();
      if (!csv) {
        notify(t('p102_err_empty_csv', 'Please paste CSV content to import.'), 'error');
        return;
      }
      if (lastValidatedCsv !== csv || !lastPreviewResult) {
        const preview = runCsvValidation();
        if (!preview.headerOk) {
          notify(preview.message || t('p102_import_failed', 'Import failed.'), 'error');
          return;
        }
        if (preview.validCount === 0) {
          notify(t('p103_csv_requires_valid', 'Fix invalid rows or remove them before importing.'), 'error');
          return;
        }
      }
      const btn = $('importCsvBtn');
      btn.disabled = true;
      try {
        const token = readSessionToken();
        const response = await window.fetch(apiBaseUrl() + '/admin/catalog/import', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(token ? { Authorization: token } : {})
          },
          body: JSON.stringify({ csv })
        });
        const body = await response.json().catch(() => ({}));
        if (refs.importResult) {
          refs.importResult.hidden = false;
          if (response.ok && body.ok) {
            const imported = Number(body.importedCount || 0);
            const skipped = Number(body.skippedCount || (Array.isArray(body.errors) ? body.errors.length : 0));
            const message = t('p103_csv_imported_skipped', 'Imported {imported} product(s); skipped {skipped} invalid row(s).', {
              imported,
              skipped
            });
            refs.importResult.className = 'amz-import-result success';
            refs.importResult.textContent = message;
            notify(message, 'success');
            if (Array.isArray(body.errors) && body.errors.length) {
              lastPreviewResult = validateCsvRows(csv, []);
              renderCsvPreview(lastPreviewResult);
            }
            loadCatalogueHealth();
          } else {
            refs.importResult.className = 'amz-import-result error';
            refs.importResult.textContent = (body && body.message) || t('p102_import_failed', 'Import failed.');
            notify((body && body.message) || t('p102_import_failed', 'Import failed.'), 'error');
          }
        }
      } catch (err) {
        if (refs.importResult) {
          refs.importResult.hidden = false;
          refs.importResult.className = 'amz-import-result error';
          refs.importResult.textContent = t('p102_import_failed', 'Import failed.');
        }
        notify(t('p102_import_failed', 'Import failed.'), 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  // ------------------------------------------------------------------
  // Health issue export (CSV)
  // ------------------------------------------------------------------
  if ($('exportHealthCsvBtn')) {
    $('exportHealthCsvBtn').addEventListener('click', () => {
      const rows = [];
      rows.push('#,Product,SKU/ID,Issue,Severity');
      const body = refs.healthIssuesBody;
      if (body) {
        body.querySelectorAll('tr').forEach((tr, i) => {
          const cells = tr.querySelectorAll('td');
          if (cells.length >= 5) {
            const escapeCsvCell = (value) => '"' + String(value == null ? '' : value).replace(/"/g, '""') + '"';
            rows.push([
              i + 1,
              escapeCsvCell(cells[1].textContent),
              escapeCsvCell(cells[2].textContent),
              escapeCsvCell(cells[3].textContent),
              escapeCsvCell(cells[4].textContent)
            ].join(','));
          }
        });
      }
      const blob = new Blob([rows.join('\n')], { type: 'text/csv; charset=utf-8' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'electromart_catalog_health_issues.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    });
  }

  // ------------------------------------------------------------------
  // Phase 103: Inline Quick Stock & Price Bulk Editor
  // ------------------------------------------------------------------
  const quickState = {
    page: 1,
    search: '',
    taxMode: 'inclusive',
    dirty: new Map()
  };

  function getEffectiveProductValues(product) {
    const id = String(product.id || '');
    const dirty = quickState.dirty.get(id);
    const price = dirty ? dirty.price : asNumber(product.price);
    const listPrice = dirty ? dirty.listPrice : asNumber(product.listPrice || product.price);
    const stock = dirty ? dirty.stock : Math.max(0, Math.floor(asNumber(product.stock, 0)));
    const gstPercent = dirty ? dirty.gstPercent : gstPercentOf(product);
    return { price, listPrice, stock, gstPercent };
  }

  function filteredQuickProducts() {
    const query = quickState.search.trim().toLowerCase();
    if (!query) return studioCatalog;
    return studioCatalog.filter((product) => collectLocalizedProductText(product).includes(query));
  }

  function updatePendingBadge() {
    if (!refs.pendingChanges) return;
    const count = quickState.dirty.size;
    if (count > 0) {
      refs.pendingChanges.hidden = false;
      refs.pendingChanges.textContent = t('p103_pending_changes', '{count} pending change(s)', { count });
    } else {
      refs.pendingChanges.hidden = true;
      refs.pendingChanges.textContent = '';
    }
  }

  function quickRowHtml(product) {
    const id = String(product.id || '');
    const values = getEffectiveProductValues(product);
    const breakdown = computeTaxBreakdown(values.price, values.gstPercent, quickState.taxMode);
    const isDirty = quickState.dirty.has(id);
    const gstOptions = VALID_GST_SLABS.map((slab) =>
      '<option value="' + slab + '"' + (slab === values.gstPercent ? ' selected' : '') + '>' + slab + '%</option>'
    ).join('');
    return [
      '<tr data-id="' + esc(id) + '" class="' + (isDirty ? 'row-dirty' : '') + '">',
      '<td><span class="amz-quick-product-name" title="' + esc(product.name || '') + '">' + esc(product.name || 'Product') + '</span>',
      '<span class="amz-quick-product-meta">' + esc(product.brand || '—') + ' · ' + esc(product.category || '—') + '</span></td>',
      '<td><code>' + esc(product.sku || id) + '</code></td>',
      '<td><select class="p103-quick-gst" aria-label="GST slab">' + gstOptions + '</select></td>',
      '<td><input type="number" class="p103-quick-price" min="1" step="1" value="' + esc(values.price) + '" aria-label="Selling price" /></td>',
      '<td><input type="number" class="p103-quick-listprice" min="1" step="1" value="' + esc(values.listPrice) + '" aria-label="M.R.P." /></td>',
      '<td><span class="amz-quick-base">' + esc(formatCurrency(breakdown.base, 2)) + '</span></td>',
      '<td><span class="amz-quick-tax">' + esc(formatCurrency(breakdown.tax, 2)) + '</span></td>',
      '<td><input type="number" class="p103-quick-stock" min="0" step="1" value="' + esc(values.stock) + '" aria-label="Stock quantity" /></td>',
      '</tr>'
    ].join('');
  }

  function renderQuickEditor() {
    if (!refs.quickEditorBody) return;
    const filtered = filteredQuickProducts();
    const totalPages = Math.max(1, Math.ceil(filtered.length / QUICK_PAGE_SIZE));
    if (quickState.page > totalPages) quickState.page = totalPages;
    if (quickState.page < 1) quickState.page = 1;
    const start = (quickState.page - 1) * QUICK_PAGE_SIZE;
    const pageItems = filtered.slice(start, start + QUICK_PAGE_SIZE);

    if (refs.quickSummary) {
      refs.quickSummary.textContent = t('p103_products_shown', '{count} product(s)', { count: filtered.length });
    }
    if (refs.quickEmpty) refs.quickEmpty.hidden = filtered.length > 0;
    refs.quickEditorBody.innerHTML = pageItems.map(quickRowHtml).join('');
    if (refs.quickPageInfo) {
      refs.quickPageInfo.textContent = t('p103_page_info', 'Page {page} of {total}', {
        page: quickState.page,
        total: totalPages
      });
    }
    if (refs.quickPrev) refs.quickPrev.disabled = quickState.page <= 1;
    if (refs.quickNext) refs.quickNext.disabled = quickState.page >= totalPages;
    updatePendingBadge();
  }

  function recordQuickChange(row) {
    if (!row) return;
    const id = row.dataset.id;
    const product = studioCatalog.find((item) => String(item.id) === id);
    if (!product) return;
    const priceInput = row.querySelector('.p103-quick-price');
    const listInput = row.querySelector('.p103-quick-listprice');
    const stockInput = row.querySelector('.p103-quick-stock');
    const gstSelect = row.querySelector('.p103-quick-gst');
    const price = Number(priceInput.value);
    const listPrice = Number(listInput.value);
    const stock = Number(stockInput.value);
    const gstPercent = Number(gstSelect.value);

    const original = {
      price: asNumber(product.price),
      listPrice: asNumber(product.listPrice || product.price),
      stock: Math.max(0, Math.floor(asNumber(product.stock, 0))),
      gstPercent: gstPercentOf(product)
    };
    const changed = price !== original.price || listPrice !== original.listPrice || stock !== original.stock || gstPercent !== original.gstPercent;

    if (changed) {
      quickState.dirty.set(id, { id, price, listPrice, stock, gstPercent });
      row.classList.add('row-dirty');
    } else {
      quickState.dirty.delete(id);
      row.classList.remove('row-dirty');
    }

    const breakdown = computeTaxBreakdown(price, gstPercent, quickState.taxMode);
    const baseCell = row.querySelector('.amz-quick-base');
    const taxCell = row.querySelector('.amz-quick-tax');
    if (baseCell) baseCell.textContent = formatCurrency(breakdown.base, 2);
    if (taxCell) taxCell.textContent = formatCurrency(breakdown.tax, 2);
    updatePendingBadge();
  }

  if (refs.quickEditorBody) {
    refs.quickEditorBody.addEventListener('input', (e) => {
      if (e.target && e.target.closest && e.target.closest('tr[data-id]')) {
        recordQuickChange(e.target.closest('tr[data-id]'));
      }
    });
    refs.quickEditorBody.addEventListener('change', (e) => {
      if (e.target && e.target.closest && e.target.closest('tr[data-id]')) {
        recordQuickChange(e.target.closest('tr[data-id]'));
      }
    });
  }

  if (refs.quickSearch) {
    refs.quickSearch.addEventListener('input', () => {
      quickState.search = refs.quickSearch.value;
      quickState.page = 1;
      renderQuickEditor();
    });
  }

  if (refs.taxMode) {
    refs.taxMode.addEventListener('change', () => {
      quickState.taxMode = refs.taxMode.value === 'exclusive' ? 'exclusive' : 'inclusive';
      renderQuickEditor();
    });
  }

  if (refs.quickPrev) {
    refs.quickPrev.addEventListener('click', () => {
      if (quickState.page > 1) {
        quickState.page -= 1;
        renderQuickEditor();
      }
    });
  }

  if (refs.quickNext) {
    refs.quickNext.addEventListener('click', () => {
      const totalPages = Math.max(1, Math.ceil(filteredQuickProducts().length / QUICK_PAGE_SIZE));
      if (quickState.page < totalPages) {
        quickState.page += 1;
        renderQuickEditor();
      }
    });
  }

  if (refs.quickReset) {
    refs.quickReset.addEventListener('click', () => {
      quickState.dirty.clear();
      renderQuickEditor();
    });
  }

  function validateQuickItems(items) {
    const errors = [];
    items.forEach((item) => {
      if (!Number.isFinite(item.price) || item.price <= 0) errors.push('price');
      if (!Number.isFinite(item.listPrice) || item.listPrice < item.price) errors.push('listPrice');
      if (!Number.isInteger(item.stock) || item.stock < 0) errors.push('stock');
      if (!VALID_GST_SLABS.includes(item.gstPercent)) errors.push('gstPercent');
    });
    return errors;
  }

  if (refs.quickApply) {
    refs.quickApply.addEventListener('click', async () => {
      const items = Array.from(quickState.dirty.values());
      if (!items.length) {
        notify(t('p103_no_changes', 'No pending changes.'), 'info');
        return;
      }
      const errors = validateQuickItems(items);
      if (errors.length) {
        notify(t('p103_quick_invalid', 'Check price, M.R.P. and stock values.'), 'error');
        return;
      }
      const btn = refs.quickApply;
      btn.disabled = true;
      try {
        const token = readSessionToken();
        const response = await window.fetch(apiBaseUrl() + '/admin/catalog/bulk-update', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(token ? { Authorization: token } : {})
          },
          body: JSON.stringify({ items, taxMode: quickState.taxMode })
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body.ok) {
          notify((body && body.message) || t('p103_quick_failed', 'Bulk update failed.'), 'error');
          return;
        }
        applyLocalQuickChanges(items);
        quickState.dirty.clear();
        notify(t('p103_quick_saved', 'Updated {count} product(s) successfully.', { count: items.length }), 'success');
        renderQuickEditor();
        loadCatalogueHealth();
      } catch (err) {
        applyLocalQuickChanges(items);
        quickState.dirty.clear();
        notify(t('p103_quick_saved_locally', 'Saved locally (offline).'), 'info');
        renderQuickEditor();
      } finally {
        btn.disabled = false;
      }
    });
  }

  function applyLocalQuickChanges(items) {
    const byId = new Map(items.map((item) => [String(item.id), item]));
    studioCatalog = studioCatalog.map((product) => {
      const change = byId.get(String(product.id));
      if (!change) return product;
      return {
        ...product,
        price: roundCurrency(change.price),
        listPrice: roundCurrency(change.listPrice),
        stock: Math.max(0, Math.floor(change.stock)),
        gstRate: change.gstPercent / 100
      };
    });
    persistLocalCatalogIfPresent(studioCatalog);
  }

  // ------------------------------------------------------------------
  // Init
  // ------------------------------------------------------------------
  function init() {
    if (!window.EM_ADMIN) return;
    window.EM_ADMIN.renderTopbar('catalog-studio');
    bindPreviewInputs();
    loadCatalogueHealth();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Expose for testing
  window.EMCatalogStudio = {
    computeDiscountPercent,
    computeTaxBreakdown,
    formatCurrency,
    parseCsvRows,
    validateCsvRows,
    validateQuickItems,
    productCompletenessPercent,
    buildDraftPayload,
    validateDraft,
    resetDraft,
    gstPercentOf,
    normalizeCategorySlug,
    isMalformedCategorySlug,
    collectLocalizedProductText,
    getState: () => ({
      catalogCount: studioCatalog.length,
      quickPage: quickState.page,
      quickTaxMode: quickState.taxMode,
      pendingChanges: quickState.dirty.size
    })
  };
})();
