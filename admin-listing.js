/**
 * ElectroMart Seller Central - Inventory & Catalog Controller
 * (Phase 12 + Phase 95 bulk editor, live preview and inline restock +
 *  live 751-product API listing, full Add/Edit modals and offline image uploads)
 */

(function () {
  'use strict';

  let catalog = [];
  let filteredCatalog = [];
  let currentPage = 1;
  const PAGE_SIZE = 40;
  const selectedProductIds = new Set();
  const MAX_IMAGES = 15;
  const PLACEHOLDER_IMAGE = 'product-placeholder.svg';
  let addImageUploader = null;
  let editImageUploader = null;
  let catalogRefreshSequence = 0;

  function currentLang() {
    try {
      return String(
        localStorage.getItem('electromart_lang_v1') ||
        localStorage.getItem('electromart_lang') ||
        'en'
      ).toLowerCase();
    } catch (error) {
      return 'en';
    }
  }

  function translate(key, fallback) {
    try {
      const lang = currentLang();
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

  function safeNumber(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : (Number.isFinite(Number(fallback)) ? Number(fallback) : 0);
  }

  function roundCurrency(value) {
    return Number((Number(value) + Number.EPSILON).toFixed(2));
  }

  function apiBaseUrl() {
    const configured = String(
      window.EM_ADMIN && window.EM_ADMIN.API_BASE_URL ||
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

  function authHeaders(includeJson) {
    const headers = { Accept: 'application/json' };
    if (includeJson) headers['Content-Type'] = 'application/json';
    const token = readSessionToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    return headers;
  }

  function friendlyApiError(payload, fallback) {
    const raw = payload && payload.message ? String(payload.message).trim() : '';
    if (/seeded demo account is disabled/i.test(raw)) {
      return translate('admin_login_required', 'Please sign in with an active admin account to save catalog changes.');
    }
    if (payload && payload.code === 'ADMIN_2FA_SESSION_REQUIRED') {
      return translate('p95_locked_2fa', 'Sign in with your 6-digit code to unlock this management action.');
    }
    return raw || fallback;
  }

  function persistCatalog() {
    try {
      localStorage.setItem('electromart_catalog_v1', JSON.stringify(catalog));
    } catch (error) {}
  }

  function notify(message, type) {
    if (window.EM_ADMIN && typeof window.EM_ADMIN.showToast === 'function') {
      window.EM_ADMIN.showToast(message, type || 'info');
    }
  }

  function productName(product) {
    const item = product && typeof product === 'object' ? product : {};
    return extractText(item.name) || extractText(item.title) || 'Product';
  }

  function productBrand(product) {
    const item = product && typeof product === 'object' ? product : {};
    return extractText(item.brand) || 'ElectroMart';
  }

  function productCategory(product) {
    const item = product && typeof product === 'object' ? product : {};
    return extractText(item.category) || 'General';
  }

  function productIdOf(product) {
    const item = product && typeof product === 'object' ? product : {};
    return extractText(item.id) || extractText(item.sku) || '';
  }

  function productImages(product) {
    const item = product && typeof product === 'object' ? product : {};
    const list = [];
    const push = (value) => {
      if (Array.isArray(value)) {
        value.forEach(push);
        return;
      }
      const src = extractText(value);
      if (src && !list.includes(src) && list.length < MAX_IMAGES) list.push(src);
    };
    push(item.images);
    push(item.galleryImages);
    push(item.image);
    push(item.imageUrl);
    return list;
  }

  function productPrimaryImage(product) {
    const item = product && typeof product === 'object' ? product : {};
    return extractText(item.image) || extractText(item.imageUrl) || productImages(item)[0] || PLACEHOLDER_IMAGE;
  }

  function normalizeProduct(product) {
    const item = product && typeof product === 'object' ? product : {};
    const id = productIdOf(item);
    const images = productImages(item);
    const primary = extractText(item.image) || images[0] || PLACEHOLDER_IMAGE;
    return Object.assign({}, item, {
      id: id,
      sku: extractText(item.sku) || id,
      name: productName(item),
      brand: productBrand(item),
      category: productCategory(item),
      price: roundCurrency(safeNumber(item.price, 0)),
      listPrice: roundCurrency(safeNumber(item.listPrice, safeNumber(item.originalPrice, safeNumber(item.price, 0)))),
      stock: Math.max(0, Math.floor(safeNumber(item.stock, 0))),
      image: primary,
      images: images.length ? images : [primary]
    });
  }

  function isImageFile(file) {
    if (!file) return false;
    const type = String(file.type || '').toLowerCase();
    if (/^image\/(jpeg|jpg|png|webp)$/.test(type)) return true;
    const name = String(file.name || '').toLowerCase();
    return /\.(jpe?g|png|webp)$/.test(name);
  }

  /* ------------------------------------------------------------------------
     Offline multi-image uploader (max 15, drag/drop, previews, primary picker)
     ------------------------------------------------------------------------ */
  function createImageUploader(options) {
    const opts = options || {};
    const maxImages = opts.max || MAX_IMAGES;
    const radioName = 'emPrimaryImage_' + (opts.key || 'product');
    const state = {
      images: [],
      primary: '',
      onChange: typeof opts.onChange === 'function' ? opts.onChange : null
    };
    const fileInput = opts.fileInputId ? document.getElementById(opts.fileInputId) : null;
    const chooseBtn = opts.chooseBtnId ? document.getElementById(opts.chooseBtnId) : null;
    const dropZone = opts.dropZoneId ? document.getElementById(opts.dropZoneId) : null;
    const previewContainer = opts.previewId ? document.getElementById(opts.previewId) : null;

    function getResult() {
      const images = state.images.slice(0, maxImages);
      const primary = images.includes(state.primary) ? state.primary : (images[0] || '');
      const ordered = primary ? [primary].concat(images.filter((src) => src !== primary)) : images;
      return {
        images: ordered,
        all: images,
        primary: ordered[0] || '',
        count: images.length
      };
    }

    function emitChange() {
      if (!state.onChange) return;
      try {
        state.onChange(getResult());
      } catch (error) {}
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
          ? translate('admin_primary_badge', 'Primary')
          : translate('admin_set_primary', 'Set as primary');
        return `
          <div class="em-image-card${isPrimary ? ' is-primary' : ''}" data-image-index="${index}">
            <img src="${escapeHtml(src)}" alt="${escapeHtml(label)}" loading="lazy" decoding="async" width="160" height="96" />
            <div class="em-image-card-actions">
              <label class="em-image-primary-label">
                <input type="radio" class="em-image-primary-radio" name="${escapeHtml(radioName)}" data-index="${index}" ${isPrimary ? 'checked' : ''} />
                <span>${escapeHtml(label)}</span>
              </label>
              <button type="button" class="amz-btn-secondary em-image-remove-btn" data-index="${index}">${escapeHtml(translate('p102_remove', 'Remove'))}</button>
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
        notify(translate('p102_save_failed', 'Save failed.'), 'error');
        return Promise.resolve([]);
      }
      const valid = incoming.filter(isImageFile);
      if (valid.length < incoming.length) {
        notify(translate('admin_image_type_error', 'Only JPG, PNG and WebP images are allowed.'), 'error');
      }
      const remaining = Math.max(0, maxImages - state.images.length);
      if (valid.length > remaining) {
        notify(translate('admin_image_limit', 'You can upload up to 15 images.'), 'error');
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
        if (event && event.target === dropZone && typeof fileInput.click === 'function') {
          fileInput.click();
        }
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
    return {
      setImages,
      addFiles,
      clear,
      render,
      getResult,
      getState: () => state
    };
  }

  function parseSpecsText(text) {
    return String(text || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const idx = line.search(/[:：]/);
        if (idx === -1) return { key: 'Specification', value: line };
        return {
          key: line.slice(0, idx).trim() || 'Specification',
          value: line.slice(idx + 1).trim()
        };
      })
      .filter((item) => item.key || item.value);
  }

  function specsToText(specs) {
    if (!specs) return '';
    if (Array.isArray(specs)) {
      return specs.map((item) => {
        if (item && typeof item === 'object') {
          const key = extractText(item.key) || extractText(item.name);
          const value = extractText(item.value);
          if (key || value) return `${key || 'Specification'}: ${value}`;
          return '';
        }
        return extractText(item);
      }).filter(Boolean).join('\n');
    }
    if (typeof specs === 'object') {
      return Object.keys(specs).map((key) => `${key}: ${extractText(specs[key])}`).join('\n');
    }
    return extractText(specs);
  }

  function collectImagePayload(uploader, primaryUrlValue, galleryValue) {
    const result = uploader ? uploader.getResult() : { images: [], primary: '' };
    const primaryUrl = extractText(primaryUrlValue);
    const galleryUrls = String(galleryValue || '')
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    const list = [];
    const push = (src) => {
      const value = extractText(src);
      if (value && !list.includes(value) && list.length < MAX_IMAGES) list.push(value);
    };
    if (result.primary) push(result.primary);
    if (primaryUrl) push(primaryUrl);
    galleryUrls.forEach(push);
    (result.images || []).forEach(push);
    return {
      images: list,
      image: list[0] || '',
      primary: list[0] || ''
    };
  }

  function fieldValue(id) {
    const el = document.getElementById(id);
    if (!el || el.value === undefined || el.value === null) return '';
    return String(el.value).trim();
  }

  function readProductForm(prefix) {
    const isEdit = prefix === 'edit';
    return {
      title: fieldValue(isEdit ? 'editProductTitle' : 'newProductTitle'),
      brand: fieldValue(isEdit ? 'editProductBrand' : 'newProductBrand'),
      category: fieldValue(isEdit ? 'editProductCategory' : 'newProductCategory'),
      hsn: fieldValue(isEdit ? 'editProductHsn' : 'newProductHsn'),
      price: fieldValue(isEdit ? 'editProductPrice' : 'newProductPrice'),
      listPrice: fieldValue(isEdit ? 'editProductListPrice' : 'newProductListPrice'),
      stock: fieldValue(isEdit ? 'editProductStock' : 'newProductStock'),
      description: fieldValue(isEdit ? 'editProductDescription' : 'newProductDescription'),
      specs: fieldValue(isEdit ? 'editProductSpecs' : 'newProductSpecs'),
      primaryUrl: fieldValue(isEdit ? 'editProductImage' : 'newProductImage'),
      galleryUrls: fieldValue(isEdit ? 'editProductGallery' : 'newProductGallery')
    };
  }

  function validateProductForm(fields) {
    if (!fields.title) {
      return { ok: false, message: translate('p102_err_name', 'Product title is required.') };
    }
    if (!fields.brand) {
      return { ok: false, message: translate('p102_err_brand', 'Brand is required.') };
    }
    if (!fields.category) {
      return { ok: false, message: translate('p102_err_category', 'Category is required.') };
    }
    const price = Number(fields.price);
    if (fields.price === '' || !Number.isFinite(price) || price <= 0) {
      return { ok: false, message: translate('p102_err_price', 'Deal price must be greater than zero.') };
    }
    const listPrice = fields.listPrice === '' ? price : Number(fields.listPrice);
    if (!Number.isFinite(listPrice) || listPrice < price) {
      return { ok: false, message: translate('p102_err_list_price', 'M.R.P. must be greater than the deal price.') };
    }
    const stock = fields.stock === '' ? 0 : Number(fields.stock);
    if (!Number.isFinite(stock) || stock < 0 || Math.floor(stock) !== stock) {
      return { ok: false, message: translate('p102_err_stock', 'Stock must be a whole number of zero or more.') };
    }
    if (fields.hsn && !/^\d{8}$/.test(fields.hsn)) {
      return { ok: false, message: translate('p102_err_hsn', 'HSN code must be 8 digits.') };
    }
    return {
      ok: true,
      price: roundCurrency(price),
      listPrice: roundCurrency(listPrice),
      stock: Math.floor(stock)
    };
  }

  function buildProductPayload(fields, imagePayload, existing, isNew, sku) {
    const validation = validateProductForm(fields);
    const existingImages = existing ? productImages(existing) : [];
    const images = imagePayload && imagePayload.images && imagePayload.images.length
      ? imagePayload.images
      : existingImages;
    const image = (imagePayload && imagePayload.image) ||
      (existing ? productPrimaryImage(existing) : '') ||
      PLACEHOLDER_IMAGE;
    const payload = {
      name: fields.title,
      brand: fields.brand,
      category: fields.category,
      description: fields.description || '',
      price: validation.price,
      listPrice: validation.listPrice,
      stock: validation.stock,
      hsnCode: fields.hsn || '',
      specs: parseSpecsText(fields.specs),
      image: image,
      images: images.length ? images : [image],
      galleryImages: images.length ? images : [image],
      gstRate: existing && Number.isFinite(Number(existing.gstRate)) ? Number(existing.gstRate) : 0.18,
      status: existing ? (extractText(existing.status) || 'active') : 'active'
    };
    if (isNew) {
      payload.sku = sku;
      payload.segment = 'b2c';
      payload.fulfillment = 'fbm';
    }
    return payload;
  }

  function initCatalogPage() {
    if (!window.EM_ADMIN) return;
    window.EM_ADMIN.renderTopbar('listing');

    catalog = window.EM_ADMIN.getCatalog();
    if (!Array.isArray(catalog) || catalog.length === 0) {
      if (Array.isArray(window.EM_CATALOG)) catalog = window.EM_CATALOG;
    }
    if (!Array.isArray(catalog)) catalog = [];

    addImageUploader = createImageUploader({
      key: 'new',
      fileInputId: 'newProductImagesInput',
      chooseBtnId: 'newProductChooseImagesBtn',
      dropZoneId: 'newProductDropZone',
      previewId: 'newProductImagePreview',
      onChange: () => {}
    });
    editImageUploader = createImageUploader({
      key: 'edit',
      fileInputId: 'editProductImagesInput',
      chooseBtnId: 'editProductChooseImagesBtn',
      dropZoneId: 'editProductDropZone',
      previewId: 'editProductImagePreview',
      onChange: () => {}
    });

    setupEventListeners();
    applyFilters();
    refreshCatalogFromApi();
  }

  async function refreshCatalogFromApi() {
    if (typeof window.fetch !== 'function') return;
    const requestSequence = ++catalogRefreshSequence;
    try {
      const response = await window.fetch(apiBaseUrl() + '/products?status=all', {
        method: 'GET',
        headers: authHeaders(false),
        cache: 'no-store'
      });
      if (!response || !response.ok) return;
      let payload = null;
      try { payload = await response.json(); } catch (error) { payload = null; }
      if (requestSequence !== catalogRefreshSequence) return;
      const list = payload && Array.isArray(payload.products) ? payload.products : null;
      if (!list || list.length === 0) return;
      const normalized = list.map(normalizeProduct).filter((item) => item.id);
      if (!normalized.length) return;
      catalog = normalized;
      const validIds = new Set(catalog.map((item) => String(item.id)));
      Array.from(selectedProductIds).forEach((id) => {
        if (!validIds.has(id)) selectedProductIds.delete(id);
      });
      populateCategoryFilter();
      applyFilters();
      const loadedMessage = translate('admin_catalog_live', 'Live catalog loaded: {count} products.')
        .replace('{count}', String(catalog.length));
      notify(loadedMessage, 'success');
    } catch (error) {
      // Offline fallback keeps the local catalog rendered.
    }
  }

  function populateCategoryFilter() {
    const categoryFilter = document.getElementById('catalogCategoryFilter');
    const datalist = document.getElementById('emCategorySuggestions');
    const categories = Array.from(new Set(catalog.map((product) => productCategory(product)).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b));
    if (datalist) {
      datalist.innerHTML = categories.map((category) =>
        `<option value="${escapeHtml(category)}"></option>`
      ).join('');
    }
    if (!categoryFilter) return;
    const previous = categoryFilter.value || 'all';
    const options = ['<option value="all">' + escapeHtml(translate('search_all', 'All Categories')) + '</option>']
      .concat(categories.map((category) =>
        `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`
      ));
    categoryFilter.innerHTML = options.join('');
    categoryFilter.value = previous !== 'all' && categories.includes(previous) ? previous : 'all';
  }

  function updateKpis() {
    const total = catalog.length;
    const inStock = catalog.filter((product) => (Number(product.stock) || 0) >= 5).length;
    const lowStock = catalog.filter((product) => (Number(product.stock) || 0) > 0 && (Number(product.stock) || 0) < 5).length;
    const outOfStock = catalog.filter((product) => (Number(product.stock) || 0) === 0).length;

    const elTotal = document.getElementById('kpiTotalSkus');
    const elInStock = document.getElementById('kpiInStock');
    const elLowStock = document.getElementById('kpiLowStockCount');
    const elOutOfStock = document.getElementById('kpiOutOfStock');

    if (elTotal) elTotal.textContent = String(total);
    if (elInStock) elInStock.textContent = String(inStock);
    if (elLowStock) elLowStock.textContent = String(lowStock);
    if (elOutOfStock) elOutOfStock.textContent = String(outOfStock);
  }

  function applyFilters() {
    const searchInput = document.getElementById('catalogSearchInput');
    const categoryFilter = document.getElementById('catalogCategoryFilter');
    const stockFilter = document.getElementById('catalogStockFilter');

    const q = (searchInput ? searchInput.value : '').toLowerCase().trim();
    const catVal = categoryFilter ? categoryFilter.value : 'all';
    const stockVal = stockFilter ? stockFilter.value : 'all';

    filteredCatalog = catalog.filter((product) => {
      const category = productCategory(product);
      if (catVal !== 'all' && !category.toLowerCase().includes(String(catVal).toLowerCase())) {
        return false;
      }
      const stock = Number(product.stock) || 0;
      if (stockVal === 'in_stock' && stock < 5) return false;
      if (stockVal === 'low_stock' && (stock <= 0 || stock >= 5)) return false;
      if (stockVal === 'out_of_stock' && stock > 0) return false;

      if (q) {
        const titleMatch = productName(product).toLowerCase().includes(q);
        const brandMatch = productBrand(product).toLowerCase().includes(q);
        const skuMatch = String(productIdOf(product) || product.sku || '').toLowerCase().includes(q);
        if (!titleMatch && !brandMatch && !skuMatch) return false;
      }
      return true;
    });

    currentPage = 1;
    updateKpis();
    renderCatalogTable();
  }

  function getCurrentPageItems() {
    const startIdx = (currentPage - 1) * PAGE_SIZE;
    return filteredCatalog.slice(startIdx, startIdx + PAGE_SIZE);
  }

  function renderCatalogTable() {
    const tbody = document.getElementById('catalogTableBody');
    const countMeta = document.getElementById('catalogCountMeta');
    const pageMeta = document.getElementById('paginationMeta');
    const prevBtn = document.getElementById('prevPageBtn');
    const nextBtn = document.getElementById('nextPageBtn');

    if (!tbody) return;

    const totalFiltered = filteredCatalog.length;
    const totalPages = Math.ceil(totalFiltered / PAGE_SIZE) || 1;

    if (countMeta) countMeta.textContent = `Showing ${totalFiltered} of ${catalog.length} products`;
    if (pageMeta) pageMeta.textContent = `Page ${currentPage} of ${totalPages} (${totalFiltered} items)`;
    if (prevBtn) prevBtn.disabled = currentPage <= 1;
    if (nextBtn) nextBtn.disabled = currentPage >= totalPages;

    if (totalFiltered === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="9" style="text-align: center; padding: 40px;">
            <p style="font-size: 1.1rem; color: var(--subtle); margin: 0;">No products match your filter criteria.</p>
          </td>
        </tr>
      `;
      syncBulkState();
      return;
    }

    const pagedItems = getCurrentPageItems();
    tbody.innerHTML = pagedItems.map((product) => {
      const stock = Number(product.stock !== undefined ? product.stock : 0) || 0;
      let statusClass = 'delivered';
      let statusLabel = 'In Stock';
      if (stock === 0) {
        statusClass = 'cancelled';
        statusLabel = 'Out of Stock';
      } else if (stock < 5) {
        statusClass = 'pending';
        statusLabel = `Low Stock (${stock})`;
      }

      const productId = productIdOf(product);
      const img = productPrimaryImage(product);
      const title = productName(product);
      const brand = productBrand(product);
      const category = productCategory(product);
      const price = safeNumber(product.price, 0);
      const listPrice = safeNumber(product.listPrice || product.originalPrice, price * 1.15);
      const selected = selectedProductIds.has(productId);
      const restockDefault = stock < 5 ? 10 : stock;

      return `
        <tr data-product-id="${escapeHtml(productId)}">
          <td class="em-bulk-select-cell">
            <input type="checkbox" class="em-row-checkbox catalog-row-checkbox" data-pid="${escapeHtml(productId)}" aria-label="${escapeHtml(translate('p95_select_product', 'Select product'))} ${escapeHtml(title)}" ${selected ? 'checked' : ''} />
          </td>
          <td>
            <div style="display: flex; align-items: center; gap: 12px;">
              <img src="${escapeHtml(img)}" alt="${escapeHtml(title)}" class="em-catalog-thumb" style="width: 44px; height: 44px; object-fit: contain; background: #fff; border: 1px solid var(--line); border-radius: 4px; padding: 2px;" loading="lazy" decoding="async" width="44" height="44">
              <div>
                <strong style="display: block; font-size: 0.88rem; max-width: 320px; line-height: 1.3;">${escapeHtml(title)}</strong>
                <small style="color: var(--subtle);">${escapeHtml(brand)}</small>
              </div>
            </div>
          </td>
          <td><code style="background: #f2f4f8; padding: 2px 6px; border-radius: 4px; font-size: 0.78rem;">${escapeHtml(productId || 'SKU')}</code></td>
          <td><span style="font-size: 0.82rem;">${escapeHtml(category)}</span></td>
          <td><strong>${window.EM_ADMIN.formatCurrency(price)}</strong></td>
          <td><span style="color: var(--subtle); text-decoration: line-through; font-size: 0.82rem;">${window.EM_ADMIN.formatCurrency(listPrice)}</span></td>
          <td>
            <strong style="font-size: 0.95rem; color: ${stock < 5 ? 'var(--warn)' : 'var(--ink)'};">${stock} units</strong>
          </td>
          <td><span class="status-pill ${statusClass}">${escapeHtml(statusLabel)}</span></td>
          <td>
            <button type="button" class="amz-btn-secondary edit-product-btn" data-pid="${escapeHtml(productId)}" style="padding: 4px 10px; font-size: 0.78rem;">
              <span>${escapeHtml(translate('admin_edit_product_title', 'Edit Product'))}</span>
            </button>
            <div class="em-row-restock">
              <input type="number" class="em-row-restock-input" data-pid="${escapeHtml(productId)}" min="0" step="1" value="${restockDefault}" aria-label="${escapeHtml(translate('p95_restock_placeholder', 'Units'))}" />
              <button type="button" class="amz-btn-secondary em-row-restock-btn" data-pid="${escapeHtml(productId)}">${escapeHtml(translate('p95_restock', 'Restock'))}</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('.edit-product-btn').forEach((btn) => {
      btn.addEventListener('click', () => openEditProductModal(btn.dataset.pid));
    });
    tbody.querySelectorAll('.catalog-row-checkbox').forEach((checkbox) => {
      checkbox.addEventListener('change', () => {
        const id = String(checkbox.dataset.pid || '');
        if (!id) return;
        if (checkbox.checked) selectedProductIds.add(id);
        else selectedProductIds.delete(id);
        syncBulkState();
      });
    });
    tbody.querySelectorAll('.em-row-restock-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const row = btn.closest('.em-row-restock');
        const input = row ? row.querySelector('.em-row-restock-input') : null;
        restockSingleProduct(btn.dataset.pid, input, btn);
      });
    });
    tbody.querySelectorAll('.em-catalog-thumb').forEach((img) => {
      img.addEventListener('error', () => {
        if (img.dataset.fallbackApplied) return;
        img.dataset.fallbackApplied = '1';
        img.src = PLACEHOLDER_IMAGE;
      }, { once: true });
    });

    syncBulkState();
  }

  function setInputValue(id, value) {
    const el = document.getElementById(id);
    if (el) el.value = value === null || value === undefined ? '' : String(value);
  }

  function openEditProductModal(productId) {
    const product = catalog.find((item) => String(item.id) === String(productId));
    if (!product) return;

    const modal = document.getElementById('editProductModal');
    setInputValue('editProductId', productId);
    setInputValue('editProductTitle', productName(product));
    setInputValue('editProductBrand', productBrand(product));
    setInputValue('editProductCategory', productCategory(product));
    setInputValue('editProductHsn', extractText(product.hsnCode));
    setInputValue('editProductPrice', safeNumber(product.price, 0));
    setInputValue('editProductListPrice', safeNumber(product.listPrice || product.originalPrice, safeNumber(product.price, 0)));
    setInputValue('editProductStock', Math.max(0, Math.floor(safeNumber(product.stock, 0))));
    setInputValue('editProductDescription', extractText(product.description));
    setInputValue('editProductSpecs', specsToText(product.specs));
    setInputValue('editProductImage', '');
    setInputValue('editProductGallery', '');
    if (editImageUploader) {
      editImageUploader.setImages(productImages(product), productPrimaryImage(product));
    }
    if (modal) modal.hidden = false;
  }

  async function saveEditProduct() {
    const pid = fieldValue('editProductId');
    if (!pid) return;

    const idx = catalog.findIndex((item) => String(item.id) === String(pid));
    if (idx === -1) return;
    const existing = catalog[idx];
    const fields = readProductForm('edit');
    const validation = validateProductForm(fields);
    if (!validation.ok) {
      notify(validation.message, 'error');
      return;
    }
    const imagePayload = collectImagePayload(editImageUploader, fields.primaryUrl, fields.galleryUrls);
    const payload = buildProductPayload(fields, imagePayload, existing, false);
    const saveBtn = document.getElementById('saveEditProductBtn');
    if (saveBtn) saveBtn.disabled = true;

    try {
      const response = await window.fetch(apiBaseUrl() + '/products/' + encodeURIComponent(pid), {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify(payload)
      });
      let body = null;
      try { body = await response.json(); } catch (error) { body = null; }
      if (!response.ok) {
        notify(friendlyApiError(body, translate('p102_save_failed', 'Save failed.')), 'error');
        return;
      }
      const saved = body && typeof body === 'object'
        ? (body.product && typeof body.product === 'object' ? body.product : body)
        : {};
      const merged = normalizeProduct(Object.assign({}, existing, payload, saved, { id: existing.id || pid }));
      catalog[idx] = merged;
      persistCatalog();
      if (window.EM_ADMIN.recordAudit) {
        window.EM_ADMIN.recordAudit('PRODUCT_UPDATE', 'catalog', pid,
          `Updated ${merged.name} (${merged.category}) with price ${window.EM_ADMIN.formatCurrency(merged.price)} and stock ${merged.stock} units.`);
      }
      notify(translate('p102_saved', 'Product saved.'), 'success');
      closeEditProductModal();
      populateCategoryFilter();
      applyFilters();
    } catch (error) {
      // Offline fallback keeps the local admin catalog in sync.
      const merged = normalizeProduct(Object.assign({}, existing, payload, { id: existing.id || pid }));
      catalog[idx] = merged;
      persistCatalog();
      if (window.EM_ADMIN.recordAudit) {
        window.EM_ADMIN.recordAudit('PRODUCT_UPDATE', 'catalog', pid, `Updated ${merged.name} locally (offline).`);
      }
      notify(translate('p102_saved_locally', 'Saved locally (offline). Will sync on next save.'), 'info');
      closeEditProductModal();
      populateCategoryFilter();
      applyFilters();
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  function closeEditProductModal() {
    const modal = document.getElementById('editProductModal');
    if (modal) modal.hidden = true;
    if (editImageUploader) editImageUploader.clear();
  }

  function resetAddProductForm() {
    [
      ['newProductTitle', ''],
      ['newProductBrand', ''],
      ['newProductCategory', ''],
      ['newProductHsn', ''],
      ['newProductPrice', ''],
      ['newProductListPrice', ''],
      ['newProductStock', ''],
      ['newProductDescription', ''],
      ['newProductSpecs', ''],
      ['newProductImage', ''],
      ['newProductGallery', '']
    ].forEach(([id, value]) => setInputValue(id, value));
    if (addImageUploader) addImageUploader.clear();
  }

  function openAddProductModal() {
    resetAddProductForm();
    const modal = document.getElementById('addProductModal');
    if (modal) modal.hidden = false;
  }

  function closeAddProductModal() {
    const modal = document.getElementById('addProductModal');
    if (modal) modal.hidden = true;
    if (addImageUploader) addImageUploader.clear();
  }

  async function saveAddProduct() {
    const fields = readProductForm('new');
    const validation = validateProductForm(fields);
    if (!validation.ok) {
      notify(validation.message, 'error');
      return;
    }
    const imagePayload = collectImagePayload(addImageUploader, fields.primaryUrl, fields.galleryUrls);
    const newSku = `SKU-EM-${Date.now().toString().slice(-6)}`;
    const payload = buildProductPayload(fields, imagePayload, null, true, newSku);
    const saveBtn = document.getElementById('saveAddProductBtn');
    if (saveBtn) saveBtn.disabled = true;

    try {
      const response = await window.fetch(apiBaseUrl() + '/products', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(payload)
      });
      let body = null;
      try { body = await response.json(); } catch (error) { body = null; }
      if (!response.ok) {
        notify(friendlyApiError(body, translate('p102_save_failed', 'Save failed.')), 'error');
        return;
      }
      const saved = body && typeof body === 'object'
        ? (body.product && typeof body.product === 'object' ? body.product : body)
        : {};
      const merged = normalizeProduct(Object.assign({}, payload, saved, {
        id: saved.id || saved.sku || newSku,
        sku: saved.sku || newSku
      }));
      catalog.unshift(merged);
      persistCatalog();
      if (window.EM_ADMIN.recordAudit) {
        window.EM_ADMIN.recordAudit('PRODUCT_CREATE', 'catalog', merged.id,
          `Created new product ${merged.name} in ${merged.category} with ${window.EM_ADMIN.formatCurrency(merged.price)}.`);
      }
      notify(translate('p102_created', 'Product created.'), 'success');
      closeAddProductModal();
      populateCategoryFilter();
      applyFilters();
    } catch (error) {
      // Offline fallback keeps the new product in the local catalog.
      const merged = normalizeProduct(Object.assign({}, payload, {
        id: newSku,
        sku: newSku
      }));
      catalog.unshift(merged);
      persistCatalog();
      if (window.EM_ADMIN.recordAudit) {
        window.EM_ADMIN.recordAudit('PRODUCT_CREATE', 'catalog', newSku,
          `Created new product ${merged.name} locally (offline).`);
      }
      notify(translate('p102_saved_locally', 'Saved locally (offline). Will sync on next save.'), 'info');
      closeAddProductModal();
      populateCategoryFilter();
      applyFilters();
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  /* ------------------------------------------------------------------------
     Phase 95 - Bulk editor validation, live preview and submission
     ------------------------------------------------------------------------ */
  function readBulkForm() {
    const priceModeEl = document.getElementById('bulkPriceMode');
    const priceValueEl = document.getElementById('bulkPriceValue');
    const discountEl = document.getElementById('bulkDiscountPercent');
    const stockModeEl = document.getElementById('bulkStockMode');
    const stockValueEl = document.getElementById('bulkStockValue');
    return {
      priceMode: priceModeEl ? priceModeEl.value : 'none',
      priceValueRaw: priceValueEl ? String(priceValueEl.value || '').trim() : '',
      discountRaw: discountEl ? String(discountEl.value || '').trim() : '',
      stockMode: stockModeEl ? stockModeEl.value : 'none',
      stockValueRaw: stockValueEl ? String(stockValueEl.value || '').trim() : ''
    };
  }

  function buildBulkPayload(form) {
    const source = form || readBulkForm();
    const errors = [];
    const ids = [...selectedProductIds].filter((id) => catalog.some((product) => String(product.id) === id));
    const payload = { ids };
    let operationCount = 0;

    if (!ids.length) {
      errors.push(translate('p95_bulk_invalid_selection', 'Select at least one product and one change.'));
    }

    if (source.priceMode !== 'none') {
      const value = Number(source.priceValueRaw);
      if (source.priceValueRaw === '' || !Number.isFinite(value) || value === 0) {
        errors.push(translate('p95_bulk_invalid_price', 'Resulting price must be greater than zero.'));
      } else if (source.priceMode === 'percent' && value <= -100) {
        errors.push(translate('p95_bulk_invalid_price', 'Resulting price must be greater than zero.'));
      } else if (source.priceMode !== 'percent' && source.priceMode !== 'flat') {
        errors.push(translate('p95_bulk_invalid_price', 'Resulting price must be greater than zero.'));
      } else {
        payload.price = { mode: source.priceMode, value: roundCurrency(value) };
        operationCount += 1;
      }
    }

    if (source.discountRaw !== '') {
      const discount = Number(source.discountRaw);
      if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
        errors.push(translate('p95_bulk_invalid_discount', 'Discount must be between 0 and 100.'));
      } else {
        payload.discountPercent = Number(discount.toFixed(2));
        operationCount += 1;
      }
    }

    if (source.stockMode !== 'none') {
      const stockValue = Number(source.stockValueRaw);
      if (
        source.stockValueRaw === '' ||
        !Number.isFinite(stockValue) ||
        Math.floor(stockValue) !== stockValue ||
        stockValue < 0 ||
        (source.stockMode !== 'set' && source.stockMode !== 'increment')
      ) {
        errors.push(translate('p95_bulk_invalid_stock', 'Stock must be a whole number.'));
      } else {
        payload.stock = { mode: source.stockMode, value: stockValue };
        operationCount += 1;
      }
    }

    if (operationCount === 0 && errors.length === 0) {
      errors.push(translate('p95_bulk_invalid_selection', 'Select at least one product and one change.'));
    }

    const preview = {
      count: ids.length,
      changedCount: 0,
      minPrice: null,
      maxPrice: null,
      invalidPriceIds: []
    };

    if (ids.length && payload.price) {
      const selected = catalog.filter((product) => selectedProductIds.has(String(product.id)));
      let minPrice = Infinity;
      let maxPrice = -Infinity;
      selected.forEach((product) => {
        const currentPrice = roundCurrency(product.price);
        const nextPrice = payload.price.mode === 'percent'
          ? roundCurrency(currentPrice * (1 + payload.price.value / 100))
          : roundCurrency(currentPrice + payload.price.value);
        if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
          preview.invalidPriceIds.push(String(product.id));
          errors.push(translate('p95_bulk_invalid_price', 'Resulting price must be greater than zero.'));
        } else {
          minPrice = Math.min(minPrice, nextPrice);
          maxPrice = Math.max(maxPrice, nextPrice);
          if (nextPrice !== currentPrice) preview.changedCount += 1;
        }
      });
      if (preview.invalidPriceIds.length === 0 && Number.isFinite(minPrice)) {
        preview.minPrice = minPrice;
        preview.maxPrice = maxPrice;
      }
    } else {
      preview.changedCount = ids.length;
    }

    if (payload.discountPercent !== undefined || payload.stock) {
      preview.changedCount = Math.max(preview.changedCount, ids.length);
    }

    return {
      ok: errors.length === 0,
      errors: [...new Set(errors)],
      payload,
      preview
    };
  }

  function updateBulkPreview() {
    const previewEl = document.getElementById('bulkPreview');
    const applyBtn = document.getElementById('bulkApplyBtn');
    const selectedCountEl = document.getElementById('bulkSelectedCount');
    if (selectedCountEl) selectedCountEl.textContent = String(selectedProductIds.size);

    if (!previewEl) return;
    if (!selectedProductIds.size) {
      previewEl.className = 'em-bulk-preview';
      previewEl.textContent = translate('p95_bulk_preview', 'Live preview');
      if (applyBtn) applyBtn.disabled = true;
      return;
    }

    const result = buildBulkPayload();
    if (result.ok) {
      const count = result.preview.count;
      let text = `${count} ${translate('p95_bulk_preview_count', 'products affected')}`;
      if (result.payload.price && result.preview.minPrice !== null && result.preview.maxPrice !== null) {
        const minLabel = window.EM_ADMIN.formatCurrency(result.preview.minPrice);
        const maxLabel = window.EM_ADMIN.formatCurrency(result.preview.maxPrice);
        text += ` · ${minLabel}${minLabel === maxLabel ? '' : ' – ' + maxLabel}`;
      }
      previewEl.className = 'em-bulk-preview valid';
      previewEl.textContent = text;
      if (applyBtn) applyBtn.disabled = false;
    } else {
      previewEl.className = 'em-bulk-preview invalid';
      previewEl.textContent = result.errors[0] || translate('p95_bulk_invalid_selection', 'Select at least one product and one change.');
      if (applyBtn) applyBtn.disabled = true;
    }
  }

  function syncBulkState() {
    const bar = document.getElementById('bulkActionBar');
    const selectAll = document.getElementById('selectAllCatalogRows');
    const pageItems = getCurrentPageItems();
    const pageIds = pageItems.map((product) => String(product.id));
    const selectedOnPage = pageIds.filter((id) => selectedProductIds.has(id)).length;

    if (selectAll) {
      selectAll.checked = pageIds.length > 0 && selectedOnPage === pageIds.length;
      selectAll.indeterminate = selectedOnPage > 0 && selectedOnPage < pageIds.length;
    }
    if (bar) bar.hidden = selectedProductIds.size === 0;
    updateBulkPreview();
  }

  function clearSelection() {
    selectedProductIds.clear();
    document.querySelectorAll('.catalog-row-checkbox').forEach((checkbox) => {
      checkbox.checked = false;
    });
    syncBulkState();
  }

  function applyBulkLocally(payload) {
    let updatedCount = 0;
    const ids = new Set((payload.ids || []).map((id) => String(id)));
    catalog.forEach((product) => {
      if (!ids.has(String(product.id))) return;
      const previousPrice = roundCurrency(product.price);
      if (payload.price) {
        const nextPrice = payload.price.mode === 'percent'
          ? roundCurrency(previousPrice * (1 + payload.price.value / 100))
          : roundCurrency(previousPrice + payload.price.value);
        if (nextPrice <= 0) return;
        product.price = nextPrice;
      }
      if (payload.discountPercent !== undefined) {
        product.discountPercent = payload.discountPercent;
      }
      if (payload.stock) {
        const currentStock = Math.max(0, Math.floor(Number(product.stock) || 0));
        product.stock = payload.stock.mode === 'set'
          ? payload.stock.value
          : currentStock + payload.stock.value;
      }
      updatedCount += 1;
    });
    persistCatalog();
    return updatedCount;
  }

  async function applyBulkUpdate() {
    const result = buildBulkPayload();
    if (!result.ok) {
      notify(result.errors[0] || translate('p95_bulk_invalid_selection', 'Select at least one product and one change.'), 'error');
      return;
    }
    const applyBtn = document.getElementById('bulkApplyBtn');
    if (applyBtn) applyBtn.disabled = true;
    const token = readSessionToken();
    try {
      const response = await window.fetch(apiBaseUrl() + '/admin/products/bulk-update', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {})
        },
        body: JSON.stringify(result.payload)
      });
      let payload = null;
      try { payload = await response.json(); } catch (error) { payload = null; }
      if (!response.ok) {
        if (response.status === 403 || (payload && payload.code === 'ADMIN_2FA_SESSION_REQUIRED')) {
          notify(translate('p95_locked_2fa', 'Sign in with your 6-digit code to unlock this management action.'), 'error');
          return;
        }
        const message = (payload && (payload.message || (Array.isArray(payload.errors) && payload.errors[0]))) ||
          translate('p95_bulk_failed', 'Bulk update failed.');
        notify(message, 'error');
        return;
      }
      applyBulkLocally(result.payload);
      notify(translate('p95_bulk_success', 'Bulk update applied successfully.'), 'success');
      clearSelection();
      applyFilters();
    } catch (error) {
      // Offline fallback keeps the local admin catalog in sync.
      applyBulkLocally(result.payload);
      if (window.EM_ADMIN && typeof window.EM_ADMIN.recordAudit === 'function') {
        window.EM_ADMIN.recordAudit('PRODUCT_BULK_UPDATE', 'catalog', result.payload.ids.join(','), `Bulk updated ${result.payload.ids.length} products locally.`);
      }
      notify(translate('p95_bulk_success', 'Bulk update applied successfully.'), 'success');
      clearSelection();
      applyFilters();
    } finally {
      updateBulkPreview();
    }
  }

  async function restockSingleProduct(productId, input, button) {
    const id = String(productId || '');
    const product = catalog.find((item) => String(item.id) === id);
    if (!product) return;
    const raw = input ? String(input.value || '').trim() : '';
    const nextStock = Number(raw);
    if (raw === '' || !Number.isFinite(nextStock) || nextStock < 0 || Math.floor(nextStock) !== nextStock) {
      notify(translate('p95_restock_failed', 'Stock could not be updated.'), 'error');
      return;
    }
    if (button) button.disabled = true;
    const token = readSessionToken();
    try {
      const response = await window.fetch(apiBaseUrl() + '/admin/products/' + encodeURIComponent(id) + '/stock', {
        method: 'PATCH',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {})
        },
        body: JSON.stringify({ stock: nextStock })
      });
      let payload = null;
      try { payload = await response.json(); } catch (error) { payload = null; }
      if (!response.ok) {
        if (response.status === 403 || (payload && payload.code === 'ADMIN_2FA_SESSION_REQUIRED')) {
          notify(translate('p95_locked_2fa', 'Sign in with your 6-digit code to unlock this management action.'), 'error');
          return;
        }
        notify((payload && payload.message) || translate('p95_restock_failed', 'Stock could not be updated.'), 'error');
        return;
      }
      product.stock = nextStock;
      persistCatalog();
      notify(translate('p95_restock_success', 'Stock updated successfully.'), 'success');
      applyFilters();
    } catch (error) {
      product.stock = nextStock;
      persistCatalog();
      notify(translate('p95_restock_success', 'Stock updated successfully.'), 'success');
      applyFilters();
    } finally {
      if (button) button.disabled = false;
    }
  }

  function setupEventListeners() {
    const searchInput = document.getElementById('catalogSearchInput');
    const categoryFilter = document.getElementById('catalogCategoryFilter');
    const stockFilter = document.getElementById('catalogStockFilter');
    const prevBtn = document.getElementById('prevPageBtn');
    const nextBtn = document.getElementById('nextPageBtn');

    if (searchInput) searchInput.addEventListener('input', applyFilters);
    if (categoryFilter) categoryFilter.addEventListener('change', applyFilters);
    if (stockFilter) stockFilter.addEventListener('change', applyFilters);

    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        if (currentPage > 1) {
          currentPage--;
          renderCatalogTable();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        const totalPages = Math.ceil(filteredCatalog.length / PAGE_SIZE) || 1;
        if (currentPage < totalPages) {
          currentPage++;
          renderCatalogTable();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    }

    const selectAll = document.getElementById('selectAllCatalogRows');
    if (selectAll) {
      selectAll.addEventListener('change', () => {
        getCurrentPageItems().forEach((product) => {
          const id = String(product.id);
          if (selectAll.checked) selectedProductIds.add(id);
          else selectedProductIds.delete(id);
        });
        document.querySelectorAll('.catalog-row-checkbox').forEach((checkbox) => {
          checkbox.checked = selectAll.checked;
        });
        syncBulkState();
      });
    }

    const bulkClear = document.getElementById('bulkClearSelectionBtn');
    if (bulkClear) bulkClear.addEventListener('click', clearSelection);

    const bulkApply = document.getElementById('bulkApplyBtn');
    if (bulkApply) bulkApply.addEventListener('click', applyBulkUpdate);

    ['bulkPriceMode', 'bulkPriceValue', 'bulkDiscountPercent', 'bulkStockMode', 'bulkStockValue'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', updateBulkPreview);
      el.addEventListener('change', updateBulkPreview);
    });

    const openAddBtn = document.getElementById('openAddProductModalBtn');
    const closeAddBtn = document.getElementById('closeAddProductModalBtn');
    const cancelAddBtn = document.getElementById('cancelAddProductBtn');
    const saveAddBtn = document.getElementById('saveAddProductBtn');

    if (openAddBtn) openAddBtn.addEventListener('click', openAddProductModal);
    if (closeAddBtn) closeAddBtn.addEventListener('click', closeAddProductModal);
    if (cancelAddBtn) cancelAddBtn.addEventListener('click', closeAddProductModal);
    if (saveAddBtn) saveAddBtn.addEventListener('click', saveAddProduct);

    const closeEditBtn = document.getElementById('closeEditProductModalBtn');
    const cancelEditBtn = document.getElementById('cancelEditProductBtn');
    const saveEditBtn = document.getElementById('saveEditProductBtn');

    if (closeEditBtn) closeEditBtn.addEventListener('click', closeEditProductModal);
    if (cancelEditBtn) cancelEditBtn.addEventListener('click', closeEditProductModal);
    if (saveEditBtn) saveEditBtn.addEventListener('click', saveEditProduct);

    try {
      const params = new URLSearchParams(window.location.search || '');
      if (params.get('action') === 'add') {
        openAddProductModal();
      }
    } catch (error) {}
  }

  window.EMAdminBulkEditor = {
    buildBulkPayload,
    validateBulkPayload: buildBulkPayload,
    applyBulkUpdate,
    applyBulkLocally,
    clearSelection,
    getSelectedIds: () => [...selectedProductIds]
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCatalogPage);
  } else {
    initCatalogPage();
  }
})();
