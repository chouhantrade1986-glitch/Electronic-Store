/**
 * ElectroMart Seller Central - Inventory & Catalog Controller
 * (Phase 12 + Phase 95 bulk editor, live preview and inline restock)
 */

(function () {
  'use strict';

  let catalog = [];
  let filteredCatalog = [];
  let currentPage = 1;
  const PAGE_SIZE = 40;
  const selectedProductIds = new Set();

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

  function initCatalogPage() {
    if (!window.EM_ADMIN) return;
    window.EM_ADMIN.renderTopbar('listing');

    catalog = window.EM_ADMIN.getCatalog();
    if (!Array.isArray(catalog) || catalog.length === 0) {
      if (Array.isArray(window.EM_CATALOG)) catalog = window.EM_CATALOG;
    }
    if (!Array.isArray(catalog)) catalog = [];

    setupEventListeners();
    applyFilters();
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
      if (catVal !== 'all' && !String(product.category || '').toLowerCase().includes(catVal.toLowerCase())) {
        return false;
      }
      const stock = Number(product.stock) || 0;
      if (stockVal === 'in_stock' && stock < 5) return false;
      if (stockVal === 'low_stock' && (stock <= 0 || stock >= 5)) return false;
      if (stockVal === 'out_of_stock' && stock > 0) return false;

      if (q) {
        const titleMatch = String(product.name || product.title || '').toLowerCase().includes(q);
        const brandMatch = String(product.brand || '').toLowerCase().includes(q);
        const skuMatch = String(product.id || product.sku || '').toLowerCase().includes(q);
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
      const stock = Number(product.stock !== undefined ? product.stock : 15);
      let statusClass = 'delivered';
      let statusLabel = 'In Stock';
      if (stock === 0) {
        statusClass = 'cancelled';
        statusLabel = 'Out of Stock';
      } else if (stock < 5) {
        statusClass = 'pending';
        statusLabel = `Low Stock (${stock})`;
      }

      const productId = String(product.id || '');
      const img = product.image || product.imageUrl || 'assets/placeholder-product.svg';
      const title = product.name || product.title || 'Product Item';
      const brand = product.brand || 'ElectroMart';
      const category = product.category || 'General';
      const price = Number(product.price) || 0;
      const listPrice = Number(product.listPrice || product.originalPrice || price * 1.15);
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
              <span>Edit Price/Stock</span>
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
        img.src = 'assets/placeholder-product.svg';
      }, { once: true });
    });

    syncBulkState();
  }

  function openEditProductModal(productId) {
    const product = catalog.find((item) => String(item.id) === String(productId));
    if (!product) return;

    const modal = document.getElementById('editProductModal');
    const idInput = document.getElementById('editProductId');
    const titleInput = document.getElementById('editProductTitle');
    const priceInput = document.getElementById('editProductPrice');
    const stockInput = document.getElementById('editProductStock');

    if (idInput) idInput.value = product.id;
    if (titleInput) titleInput.value = product.name || product.title;
    if (priceInput) priceInput.value = product.price;
    if (stockInput) stockInput.value = product.stock !== undefined ? product.stock : 15;
    if (modal) modal.hidden = false;
  }

  function saveEditProduct() {
    const idInput = document.getElementById('editProductId');
    const priceInput = document.getElementById('editProductPrice');
    const stockInput = document.getElementById('editProductStock');

    const pid = idInput ? idInput.value : null;
    if (!pid) return;

    const idx = catalog.findIndex((item) => String(item.id) === String(pid));
    if (idx === -1) return;

    const newPrice = Number(priceInput ? priceInput.value : catalog[idx].price);
    const newStock = Number(stockInput ? stockInput.value : catalog[idx].stock);
    if (!Number.isFinite(newPrice) || newPrice <= 0) {
      notify(translate('p95_bulk_invalid_price', 'Resulting price must be greater than zero.'), 'error');
      return;
    }
    if (!Number.isFinite(newStock) || newStock < 0 || Math.floor(newStock) !== newStock) {
      notify(translate('p95_bulk_invalid_stock', 'Stock must be a whole number.'), 'error');
      return;
    }

    catalog[idx].price = roundCurrency(newPrice);
    catalog[idx].stock = newStock;
    persistCatalog();

    window.EM_ADMIN.recordAudit('PRODUCT_UPDATE', 'catalog', pid, `Updated price to ${window.EM_ADMIN.formatCurrency(catalog[idx].price)} and stock to ${newStock} units.`);
    window.EM_ADMIN.showToast(`Updated SKU ${pid} successfully.`, 'success');

    closeEditProductModal();
    applyFilters();
  }

  function closeEditProductModal() {
    const modal = document.getElementById('editProductModal');
    if (modal) modal.hidden = true;
  }

  function openAddProductModal() {
    const modal = document.getElementById('addProductModal');
    if (modal) modal.hidden = false;
  }

  function closeAddProductModal() {
    const modal = document.getElementById('addProductModal');
    if (modal) modal.hidden = true;
  }

  function saveAddProduct() {
    const titleInput = document.getElementById('newProductTitle');
    const brandInput = document.getElementById('newProductBrand');
    const catInput = document.getElementById('newProductCategory');
    const priceInput = document.getElementById('newProductPrice');
    const listPriceInput = document.getElementById('newProductListPrice');
    const stockInput = document.getElementById('newProductStock');
    const imgInput = document.getElementById('newProductImage');

    const title = titleInput ? titleInput.value.trim() : '';
    const brand = brandInput ? brandInput.value.trim() : '';
    const category = catInput ? catInput.value : 'General';
    const price = Number(priceInput ? priceInput.value : 0);
    const listPrice = Number(listPriceInput ? listPriceInput.value : price * 1.15);
    const stock = Number(stockInput ? stockInput.value : 10);
    const image = imgInput && imgInput.value.trim() ? imgInput.value.trim() : 'assets/placeholder-product.svg';

    if (!title || !brand || !Number.isFinite(price) || price <= 0) {
      window.EM_ADMIN.showToast('Please fill in title, brand, and valid selling price.', 'error');
      return;
    }
    if (!Number.isFinite(stock) || stock < 0 || Math.floor(stock) !== stock) {
      notify(translate('p95_bulk_invalid_stock', 'Stock must be a whole number.'), 'error');
      return;
    }

    const newSku = `SKU-EM-${Date.now().toString().slice(-6)}`;
    const newProduct = {
      id: newSku,
      name: title,
      title: title,
      brand: brand,
      category: category,
      price: roundCurrency(price),
      listPrice: listPrice,
      stock: stock,
      image: image,
      rating: 4.8,
      reviewsCount: 1
    };

    catalog.unshift(newProduct);
    persistCatalog();

    window.EM_ADMIN.recordAudit('PRODUCT_CREATE', 'catalog', newSku, `Created new product ${title} in ${category} with ${window.EM_ADMIN.formatCurrency(price)}.`);
    window.EM_ADMIN.showToast(`Product ${newSku} added to catalog!`, 'success');

    closeAddProductModal();
    applyFilters();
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
