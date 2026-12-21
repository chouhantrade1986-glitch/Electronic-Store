/**
 * ElectroMart Admin Catalog Studio — Phase 102
 * Pan-India Product Portal: create, edit, validate and export catalogue
 * products with HSN/GST compliance, M.R.P. discount math, structured specs,
 * variants and A+ brand highlights.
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
  function asNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  function roundCurrency(value) {
    return Number((asNumber(value) + Number.EPSILON).toFixed(2));
  }
  function formatCurrency(amount) {
    const num = asNumber(amount);
    return new Intl.NumberFormat('en-IN', {
      style: 'currency', currency: 'INR', maximumFractionDigits: 0
    }).format(num);
  }
  function currentLang() {
    return String(
      localStorage.getItem('electromart_lang_v1') ||
      localStorage.getItem('electromart_lang') ||
      'en'
    ).toLowerCase();
  }
  function t(key, fallback) {
    const lang = currentLang();
    const sets = [window.EM_TRANSLATIONS, window.TRANSLATIONS];
    for (const set of sets) {
      if (set && set[lang] && typeof set[lang][key] === 'string' && set[lang][key]) return set[lang][key];
      if (set && set.en && typeof set.en[key] === 'string' && set.en[key]) return set.en[key];
    }
    return window.EM_ADMIN && typeof window.EM_ADMIN.t === 'function'
      ? window.EM_ADMIN.t(key, fallback || key)
      : (fallback || key);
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

  // ------------------------------------------------------------------
  // Draft product state
  // ------------------------------------------------------------------
  const draft = {
    id: '', name: '', brand: '', category: '', price: 0, listPrice: 0,
    gstRate: 18, hsnCode: '', stock: 0, image: '', gallery: '',
    aboutThisItem: '', specs: [], aPlusHighlights: '', variants: '',
    isEditing: false, editingId: null
  };

  function resetDraft() {
    draft.id = ''; draft.name = ''; draft.brand = ''; draft.category = '';
    draft.price = 0; draft.listPrice = 0; draft.gstRate = 18; draft.hsnCode = '';
    draft.stock = 0; draft.image = ''; draft.gallery = '';
    draft.aboutThisItem = ''; draft.specs = []; draft.aPlusHighlights = ''; draft.variants = '';
    draft.isEditing = false; draft.editingId = null;
  }

  function computeDiscountPercent(price, listPrice) {
    const p = asNumber(price); const lp = asNumber(listPrice);
    if (!Number.isFinite(lp) || lp <= 0 || !Number.isFinite(p) || p <= 0 || lp <= p) return 0;
    return Number(((lp - p) / lp * 100).toFixed(1));
  }

  // ------------------------------------------------------------------
  // DOM refs
  // ------------------------------------------------------------------
  const refs = {
    productId: $('p102ProductId'),
    title: $('p102ProductTitle'),
    brand: $('p102ProductBrand'),
    category: $('p102ProductCategory'),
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
    gallery: $('p102ProductGallery'),
    aboutThisItem: $('p102AboutThisItem'),
    specsBuilder: $('p102SpecsBuilder'),
    addSpecRow: $('addSpecRowBtn'),
    aPlusHighlights: $('p102APlusHighlights'),
    variants: $('p102Variants'),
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
    const name = refs.title.value.trim() || '—';
    const brand = refs.brand.value.trim() || '—';
    const category = refs.category.value.trim() || '—';
    const price = asNumber(refs.price.value);
    const listPrice = asNumber(refs.listPrice.value);
    const gst = asNumber(refs.gst.value);
    const hsn = refs.hsn.value.trim();
    const stock = asNumber(refs.stock.value);
    const image = refs.image.value.trim() || PLACEHOLDER_IMAGE;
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

    // Specs preview
    if (refs.pdpSpecs) {
      const specRows = refs.specsBuilder.querySelectorAll('.amz-spec-row');
      let html = '';
      specRows.forEach((row) => {
        const key = row.querySelector('.amz-spec-key').value.trim();
        const val = row.querySelector('.amz-spec-value').value.trim();
        if (key || val) {
          html += '<div style="margin:4px 0;"><strong>' + esc(key) + ':</strong> ' + esc(val) + '</div>';
        }
      });
      refs.pdpSpecs.innerHTML = html || '<em>' + t('p102_no_specs', 'No specifications added.') + '</em>';
    }

    // About this item preview
    if (refs.pdpAbout) {
      const aboutText = refs.aboutThisItem.value.trim();
      if (aboutText) {
        const bullets = aboutText.split(/\n/).filter((line) => line.trim().length > 0);
        html = bullets.map((b) => '<div style="margin:3px 0;">• ' + esc(b) + '</div>').join('');
        refs.pdpAbout.innerHTML = '<strong>' + t('p102_about_preview_title', 'About this item') + ':</strong>' + html;
      } else {
        refs.pdpAbout.innerHTML = '<em>' + t('p102_no_about', 'No highlights added.') + '</em>';
      }
    }

    // A+ highlights preview
    if (refs.pdpAPlus) {
      const aPlusText = refs.aPlusHighlights.value.trim();
      if (aPlusText) {
        const highlights = aPlusText.split(/\n/).filter((line) => line.trim().length > 0);
        html = highlights.map((h) => '<div style="margin:3px 0;">✦ ' + esc(h) + '</div>').join('');
        refs.pdpAPlus.innerHTML = '<strong>' + t('p102_a_plus_preview_title', 'A+ Brand Highlights') + ':</strong>' + html;
      } else {
        refs.pdpAPlus.innerHTML = '<em>' + t('p102_no_a_plus', 'No A+ highlights added.') + '</em>';
      }
    }
  }

  function bindPreviewInputs() {
    const inputs = [
      refs.title, refs.brand, refs.category, refs.price, refs.listPrice,
      refs.gst, refs.hsn, refs.stock, refs.image, refs.gallery,
      refs.aboutThisItem, refs.aPlusHighlights, refs.variants
    ];
    inputs.forEach((input) => {
      if (!input) return;
      input.addEventListener('input', updatePdpPreview);
      input.addEventListener('change', updatePdpPreview);
    });
    refs.addSpecRow.addEventListener('click', () => {
      const row = document.createElement('div');
      row.className = 'amz-spec-row';
      row.innerHTML = [
        '<input type="text" placeholder="Key (e.g. Processor)" class="amz-spec-key" />',
        '<input type="text" placeholder="Value (e.g. Intel Core i7)" class="amz-spec-value" />',
        '<button type="button" class="amz-btn-danger amz-btn-sm amz-remove-spec" data-i18n="p102_remove">✕</button>'
      ].join('');
      refs.specsBuilder.appendChild(row);
      row.querySelector('.amz-remove-spec').addEventListener('click', () => {
        row.remove();
        updatePdpPreview();
      });
      row.querySelectorAll('.amz-spec-key, .amz-spec-value').forEach((el) => {
        el.addEventListener('input', updatePdpPreview);
        el.addEventListener('change', updatePdpPreview);
      });
      updatePdpPreview();
    });
    refs.specsBuilder.addEventListener('click', (e) => {
      if (e.target.classList.contains('amz-remove-spec')) {
        e.target.closest('.amz-spec-row').remove();
        updatePdpPreview();
      }
    });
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
  // Creator modal open/close
  // ------------------------------------------------------------------
  function openCreator(editingProduct) {
    resetDraft();
    if (refs.creatorPanel) refs.creatorPanel.hidden = false;
    if (refs.creatorTitle) {
      refs.creatorTitle.textContent = editingProduct
        ? t('p102_edit_product', 'Edit Product')
        : t('p102_create_product', 'Create New Product');
    }
    if (editingProduct) {
      draft.isEditing = true;
      draft.editingId = editingProduct.id;
      refs.productId.value = editingProduct.id || '';
      refs.title.value = editingProduct.name || '';
      refs.brand.value = editingProduct.brand || '';
      refs.category.value = editingProduct.category || '';
      refs.price.value = editingProduct.price || '';
      refs.listPrice.value = editingProduct.listPrice || '';
      refs.gst.value = String(asNumber(editingProduct.gstRate * 100, 18));
      refs.hsn.value = editingProduct.hsnCode || '';
      refs.stock.value = editingProduct.stock || '';
      refs.image.value = editingProduct.image || '';
      refs.gallery.value = Array.isArray(editingProduct.galleryImages) ? editingProduct.galleryImages.join(', ') : '';
      refs.aboutThisItem.value = Array.isArray(editingProduct.aboutThisItem) ? editingProduct.aboutThisItem.join('\n') : '';
      refs.aPlusHighlights.value = Array.isArray(editingProduct.aPlusHighlights) ? editingProduct.aPlusHighlights.join('\n') : '';
      refs.variants.value = editingProduct.variants ? JSON.stringify(editingProduct.variants, null, 2) : '';
      // Rebuild spec rows
      refs.specsBuilder.innerHTML = '';
      (editingProduct.specs || []).forEach((spec) => {
        const row = document.createElement('div');
        row.className = 'amz-spec-row';
        row.innerHTML = [
          '<input type="text" placeholder="Key" class="amz-spec-key" value="' + esc(spec.key || '') + '" />',
          '<input type="text" placeholder="Value" class="amz-spec-value" value="' + esc(spec.value || '') + '" />',
          '<button type="button" class="amz-btn-danger amz-btn-sm amz-remove-spec" data-i18n="p102_remove">✕</button>'
        ].join('');
        refs.specsBuilder.appendChild(row);
      });
      // Trigger discount badge
      const discount = computeDiscountPercent(editingProduct.price, editingProduct.listPrice);
      if (refs.discountBadge) {
        refs.discountBadge.textContent = discount > 0 ? discount + '% off' : '';
        refs.discountBadge.style.display = discount > 0 ? 'inline-block' : 'none';
      }
    } else {
      refs.productId.value = '';
      refs.title.value = '';
      refs.brand.value = '';
      refs.category.value = '';
      refs.price.value = '';
      refs.listPrice.value = '';
      refs.gst.value = '18';
      refs.hsn.value = '';
      refs.stock.value = '';
      refs.image.value = '';
      refs.gallery.value = '';
      refs.aboutThisItem.value = '';
      refs.aPlusHighlights.value = '';
      refs.variants.value = '';
      refs.specsBuilder.innerHTML = '';
      if (refs.discountBadge) { refs.discountBadge.textContent = ''; refs.discountBadge.style.display = 'none'; }
      if (refs.imagePreview) refs.imagePreview.hidden = true;
    }
    updatePdpPreview();
  }

  function closeCreator() {
    if (refs.creatorPanel) refs.creatorPanel.hidden = true;
    resetDraft();
  }

  if (refs.openCreator) refs.openCreator.addEventListener('click', () => openCreator(null));
  if (refs.closeCreator) refs.closeCreator.addEventListener('click', closeCreator);
  if (refs.cancelCreator) refs.cancelCreator.addEventListener('click', closeCreator);

  // ------------------------------------------------------------------
  // Save product (draft → API)
  // ------------------------------------------------------------------
  function validateDraft() {
    const errors = [];
    const name = refs.title.value.trim();
    const brand = refs.brand.value.trim();
    const category = refs.category.value.trim();
    const price = asNumber(refs.price.value);
    const listPrice = asNumber(refs.listPrice.value);
    const hsn = refs.hsn.value.trim();
    const gst = asNumber(refs.gst.value);
    const stock = asNumber(refs.stock.value);

    if (!name) errors.push(t('p102_err_name', 'Product title is required.'));
    if (!brand) errors.push(t('p102_err_brand', 'Brand is required.'));
    if (!category) errors.push(t('p102_err_category', 'Category is required.'));
    if (!Number.isFinite(price) || price <= 0) errors.push(t('p102_err_price', 'Deal price must be greater than zero.'));
    if (!Number.isFinite(listPrice) || listPrice <= price) errors.push(t('p102_err_list_price', 'M.R.P. must be greater than the deal price.'));
    if (!/^\d{8}$/.test(hsn)) errors.push(t('p102_err_hsn', 'HSN code must be 8 digits.'));
    if (!VALID_GST_SLABS.includes(gst)) errors.push(t('p102_err_gst', 'GST slab must be 0, 5, 12, 18 or 28 percent.'));
    if (!Number.isFinite(stock) || stock < 0 || Math.floor(stock) !== stock) errors.push(t('p102_err_stock', 'Stock must be a whole number of zero or more.'));
    return errors;
  }

  function buildDraftPayload() {
    const specs = [];
    refs.specsBuilder.querySelectorAll('.amz-spec-row').forEach((row) => {
      const key = row.querySelector('.amz-spec-key').value.trim();
      const val = row.querySelector('.amz-spec-value').value.trim();
      if (key || val) specs.push({ key, value: val });
    });

    let variants = {};
    try {
      const raw = refs.variants.value.trim();
      if (raw) variants = JSON.parse(raw);
      if (!variants || typeof variants !== 'object' || Array.isArray(variants)) variants = {};
    } catch (e) {
      variants = {};
    }

    return {
      id: refs.productId.value.trim() || null,
      name: refs.title.value.trim(),
      brand: refs.brand.value.trim(),
      category: refs.category.value.trim(),
      segment: 'b2c',
      price: roundCurrency(asNumber(refs.price.value)),
      listPrice: roundCurrency(asNumber(refs.listPrice.value) || asNumber(refs.price.value) * 1.15),
      gstRate: asNumber(refs.gst.value) / 100,
      hsnCode: refs.hsn.value.trim(),
      stock: Math.max(0, Math.floor(asNumber(refs.stock.value, 0))),
      image: refs.image.value.trim(),
      galleryImages: refs.gallery.value.split(',').map((u) => u.trim()).filter(Boolean),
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
        const token = (localStorage.getItem('electromart_auth_v1'))
          ? ('Bearer ' + JSON.parse(localStorage.getItem('electromart_auth_v1')).token)
          : '';
        const url = draft.isEditing && draft.editingId
          ? apiBaseUrl() + '/api/products/' + encodeURIComponent(String(draft.editingId))
          : apiBaseUrl() + '/api/products';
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
          notify((body && body.message) || t('p102_save_failed', 'Save failed.'), 'error');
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
  // Catalogue health validator
  // ------------------------------------------------------------------
  function loadCatalogueHealth() {
    const products = (window.EM_ADMIN && typeof window.EM_ADMIN.getCatalog === 'function')
      ? window.EM_ADMIN.getCatalog()
      : [];
    renderCatalogueHealth(products);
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
      const gst = asNumber(product.gstRate * 100);
      const image = String(product.image || '').trim();

      if (!id) issues.push({ index, productId: id, code: 'MISSING_ID', severity: 'error', message: t('p102_issue_missing_id', 'Product is missing an ID.') });
      if (!sku && !id) issues.push({ index, productId: id, code: 'MISSING_SKU', severity: 'error', message: t('p102_issue_missing_sku', 'Product has no SKU or ID.') });
      if (sku) {
        if (seenSkus.has(sku)) {
          issues.push({ index, productId: id, code: 'DUPLICATE_SKU', severity: 'error', message: t('p102_issue_duplicate_sku', 'Duplicate SKU') + ' "' + esc(sku) + '".' });
        } else {
          seenSkus.set(sku, index);
        }
      }
      if (!Number.isFinite(price) || price <= 0) issues.push({ index, productId: id, code: 'INVALID_PRICE', severity: 'error', message: t('p102_issue_invalid_price', 'Selling price must be greater than zero.') });
      if (!Number.isFinite(listPrice) || listPrice < price) issues.push({ index, productId: id, code: 'INVALID_LIST_PRICE', severity: 'warn', message: t('p102_issue_invalid_list_price', 'M.R.P. must be greater than selling price.') });
      if (!Number.isInteger(stock) || stock < 0) issues.push({ index, productId: id, code: 'INVALID_STOCK', severity: 'error', message: t('p102_issue_invalid_stock', 'Stock must be a non-negative whole number.') });
      if (!/^\d{8}$/.test(hsn)) issues.push({ index, productId: id, code: 'INVALID_HSN', severity: 'error', message: t('p102_issue_invalid_hsn', 'HSN code must be 8 digits.') });
      if (!VALID_GST_SLABS.includes(gst)) issues.push({ index, productId: id, code: 'INVALID_GST', severity: 'warn', message: t('p102_issue_invalid_gst', 'GST slab must be 0/5/12/18/28 percent.') });
      if (!image) issues.push({ index, productId: id, code: 'MISSING_IMAGE', severity: 'error', message: t('p102_issue_missing_image', 'Product has no primary image URL.') });
    });

    const errorCount = issues.filter((i) => i.severity === 'error').length;
    const warnCount = issues.filter((i) => i.severity === 'warn').length;

    if (refs.healthTotal) refs.healthTotal.textContent = String(list.length);
    if (refs.healthErrors) refs.healthErrors.textContent = String(errorCount);
    if (refs.healthWarnings) refs.healthWarnings.textContent = String(warnCount);

    // Average completeness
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
          return [
            '<tr>',
            '<td>' + (i + 1) + '</td>',
            '<td><strong>' + esc(String(list[issue.index].name || list[issue.index].title || 'Product')) + '</strong></td>',
            '<td><code>' + esc(issue.productId || '—') + '</code></td>',
            '<td>' + esc(issue.message) + '</td>',
            '<td><span class="status-pill ' + sevClass + '">' + esc(issue.severity) + '</span></td>',
            '<td><button type="button" class="amz-btn-secondary amz-btn-sm" data-pid="' + esc(issue.productId) + '" data-i18n="p102_edit">Edit</button></td>',
            '</tr>'
          ].join('');
        }).join('');
        refs.healthIssuesBody.querySelectorAll('button').forEach((btn) => {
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
      Boolean(product.name && product.name.trim()),
      Boolean(product.brand && product.brand.trim()),
      Boolean(product.category && product.category.trim()),
      Boolean(Number.isFinite(product.price) && product.price > 0),
      Boolean(Number.isFinite(product.listPrice) && product.listPrice > product.price),
      Boolean(/^\d{8}$/.test(String(product.hsnCode || '').trim())),
      Boolean(VALID_GST_SLABS.includes(asNumber(product.gstRate * 100))),
      Boolean(product.sku && product.sku.trim()),
      Boolean(product.image && product.image.trim()),
      Boolean(product.description && product.description.trim()),
      Boolean(Array.isArray(product.keywords) && product.keywords.length > 0),
      Boolean(Array.isArray(product.specs) && product.specs.length > 0),
      Boolean(Array.isArray(product.aboutThisItem) && product.aboutThisItem.length > 0),
      Boolean(Number.isFinite(product.stock) && product.stock >= 0)
    ];
    return Math.round((checks.filter(Boolean).length / checks.length) * 100);
  }

  if ($('refreshHealthBtn')) $('refreshHealthBtn').addEventListener('click', loadCatalogueHealth);

  // ------------------------------------------------------------------
  // Bulk import / export
  // ------------------------------------------------------------------
  if ($('exportCatalogCsvBtn')) {
    $('exportCatalogCsvBtn').addEventListener('click', async () => {
      try {
        const response = await window.fetch(apiBaseUrl() + '/admin/catalog/export', {
          headers: { Accept: 'text/csv', ...(readSessionToken() ? { Authorization: readSessionToken() } : {}) }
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
      const example = 'EM-LAPTOP-001,ASUS ROG Strix G16,ASUS,Laptops > Gaming,79920,99771,18,84713010,EM-LAPTOP-001,16,https://images.unsplash.com/photo-1603302576837-37561b2e2302,16-inch gaming laptop with RTX graphics\n';
      const blob = new Blob([header + example], { type: 'text/csv; charset=utf-8' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'electromart_catalog_template.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    });
  }

  if ($('clearImportBtn')) {
    $('clearImportBtn').addEventListener('click', () => {
      if (refs.importCsv) refs.importCsv.value = '';
      if (refs.importResult) { refs.importResult.hidden = true; refs.importResult.innerHTML = ''; }
    });
  }

  if ($('importCsvBtn')) {
    $('importCsvBtn').addEventListener('click', async () => {
      const csv = refs.importCsv.value.trim();
      if (!csv) {
        notify(t('p102_err_empty_csv', 'Please paste CSV content to import.'), 'error');
        return;
      }
      const btn = $('importCsvBtn');
      btn.disabled = true;
      try {
        const response = await window.fetch(apiBaseUrl() + '/admin/catalog/import', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(readSessionToken() ? { Authorization: readSessionToken() } : {})
          },
          body: JSON.stringify({ csv })
        });
        const body = await response.json().catch(() => ({}));
        if (refs.importResult) {
          refs.importResult.hidden = false;
          if (response.ok && body.ok) {
            refs.importResult.className = 'amz-import-result success';
            refs.importResult.textContent = t('p102_imported', 'Imported {count} product(s).', { count: body.importedCount || 0 }).replace('{count}', String(body.importedCount || 0));
            notify(t('p102_imported', 'Imported {count} product(s).', { count: body.importedCount || 0 }).replace('{count}', String(body.importedCount || 0)), 'success');
            loadCatalogueHealth();
          } else {
            refs.importResult.className = 'amz-import-result error';
            refs.importResult.textContent = (body && body.message) || t('p102_import_failed', 'Import failed.');
            notify(t('p102_import_failed', 'Import failed.'), 'error');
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
            rows.push([
              i + 1,
              esc(cells[1].textContent),
              esc(cells[2].textContent),
              esc(cells[3].textContent),
              esc(cells[4].textContent)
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
  // Session token helper
  // ------------------------------------------------------------------
  function readSessionToken() {
    try {
      const raw = localStorage.getItem('electromart_auth_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.token) return 'Bearer ' + parsed.token;
      }
    } catch (e) {}
    return '';
  }

  // ------------------------------------------------------------------
  // Init
  // ------------------------------------------------------------------
  function init() {
    if (!window.EM_ADMIN) return;
    window.EM_ADMIN.renderTopbar('catalog');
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
    formatCurrency,
    productCompletenessPercent,
    buildDraftPayload,
    validateDraft,
    resetDraft
  };
})();
