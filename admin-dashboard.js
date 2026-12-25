/**
 * ElectroMart Seller Central - Dashboard Overview & Inventory Alert Center
 * (Phase 12 + Phase 95)
 *
 * Keeps the original KPI tiles, priority action queue and recent orders
 * preview, and adds the Phase 95 Inventory Health summary + Alert Center.
 * The Alert Center reads GET /api/admin/inventory/alerts with the admin bearer
 * token, supports All / Low Stock / Out of Stock filters, inline one-click
 * restock through PATCH /api/admin/products/:id/stock and falls back to a
 * local catalog calculation when the API is offline.
 */

(function () {
  'use strict';

  const ALERTS_FILTERS = ['all', 'low', 'out'];
  const REVENUE_EXCLUDED_ORDER_STATUSES = ['cancelled', 'canceled', 'returned', 'refunded', 'failed'];

  function normalizeOrderToken(value) {
    return String(value || '').trim().toLowerCase();
  }

  function isRevenueExcludedOrder(order) {
    if (!order || typeof order !== 'object') return true;
    const status = normalizeOrderToken(order.status || order.orderStatus);
    if (REVENUE_EXCLUDED_ORDER_STATUSES.includes(status)) return true;
    if (order.refunded === true) return true;
    const refundStatus = normalizeOrderToken(order.refundStatus);
    if (refundStatus === 'refunded' || refundStatus === 'partial_refund') return true;
    return false;
  }

  function isRevenueEligibleOrder(order) {
    if (!order || typeof order !== 'object') return false;
    if (isRevenueExcludedOrder(order)) return false;
    const paymentStatus = normalizeOrderToken(order.paymentStatus);
    return paymentStatus === 'paid' || paymentStatus === 'authorized';
  }

  const inventoryState = {
    data: null,
    filter: 'all',
    locked: false,
    loading: false
  };
  const liveState = {
    loaded: false,
    productCount: null,
    totalRevenue: null,
    netRevenue: null,
    activeOrders: null,
    pendingClaims: null,
    lowStock: null,
    orders: null,
    salesCount: null,
    averageOrderValue: null,
    releaseTag: null,
    healthStatus: null,
    source: 'local'
  };

  function translate(key, fallback) {
    try {
      const lang = String(
        window.localStorage.getItem('electromart_lang_v1') ||
        window.localStorage.getItem('electromart_lang') ||
        'en'
      ).toLowerCase();
      const sets = [window.EM_TRANSLATIONS, window.TRANSLATIONS];
      for (const set of sets) {
        if (set && set[lang] && typeof set[lang][key] === 'string' && set[lang][key]) {
          return set[lang][key];
        }
        if (set && set.en && typeof set.en[key] === 'string' && set.en[key]) {
          return set.en[key];
        }
      }
    } catch (error) {}
    return fallback || key;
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
      const raw = window.localStorage.getItem('electromart_auth_v1');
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

  function readAdminMfaSessionHeader() {
    const storageKeys = ['electromart_admin_2fa_session_v1', 'electromart_admin_2fa_session'];
    try {
      for (const key of storageKeys) {
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'string' && parsed.trim()) return parsed.trim();
        if (parsed && typeof parsed === 'object') {
          const value = String(
            parsed.sessionId || parsed.session || parsed.token || parsed.id || parsed.mfaSessionId || ''
          ).trim();
          if (value) return value;
        }
      }
    } catch (error) {}
    try {
      const rawAuth = window.localStorage.getItem('electromart_auth_v1');
      if (rawAuth) {
        const auth = JSON.parse(rawAuth);
        if (auth && typeof auth === 'object') {
          const value = String(
            auth.adminMfaSession || auth.adminMfaSessionId || auth.twoFactorSession ||
            auth.twoFactorSessionId || auth.mfaSessionId || ''
          ).trim();
          if (value) return value;
        }
      }
    } catch (error) {}
    return '';
  }

  function buildAdminHeaders(extraHeaders) {
    const token = readSessionToken();
    const headers = Object.assign({ Accept: 'application/json' }, extraHeaders || {});
    if (token) headers.Authorization = 'Bearer ' + token;
    const mfaHeader = readAdminMfaSessionHeader();
    if (mfaHeader) headers['X-Admin-2FA-Session'] = mfaHeader;
    return headers;
  }

  function reportBoundaryError(error, action) {
    try {
      if (window.EMErrorBoundary && typeof window.EMErrorBoundary.captureBoundary === 'function') {
        window.EMErrorBoundary.captureBoundary('admin-dashboard', error, action || '');
      }
    } catch (reportError) {}
  }

  function isRealAdminToken(token) {
    const value = String(token || '').trim();
    return Boolean(value) && value !== 'demo_admin_jwt_token';
  }

  function safeText(value, fallback) {
    if (value === null || value === undefined) return fallback || '';
    if (typeof value === 'string') return value.trim() || (fallback || '');
    if (typeof value === 'number') return String(value);
    if (typeof value === 'object' && !Array.isArray(value)) {
      let lang = 'en';
      try {
        lang = String(window.localStorage.getItem('electromart_lang_v1') || window.localStorage.getItem('electromart_lang') || 'en').toLowerCase();
      } catch (error) {}
      const candidates = [value[lang], value.en, ...Object.values(value)];
      for (const candidate of candidates) {
        if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
      }
    }
    return fallback || '';
  }

  function notify(message, type) {
    if (window.EM_ADMIN && typeof window.EM_ADMIN.showToast === 'function') {
      window.EM_ADMIN.showToast(message, type || 'info');
    }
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

  function readLocalInventorySettings() {
    try {
      const raw = window.localStorage.getItem('electromart_inventory_settings_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (error) {}
    return {};
  }

  function normalizeThresholdValue(value, fallback) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(0, Math.floor(parsed));
  }

  function computeLocalAlerts(catalog, settings) {
    const sourceSettings = settings && typeof settings === 'object' ? settings : readLocalInventorySettings();
    const threshold = normalizeThresholdValue(sourceSettings.defaultLowStockThreshold, 5);
    const restockTarget = Math.max(1, normalizeThresholdValue(sourceSettings.restockTarget, 10));
    const categoryThresholds = sourceSettings.categoryThresholds && typeof sourceSettings.categoryThresholds === 'object'
      ? sourceSettings.categoryThresholds
      : {};
    const rows = (Array.isArray(catalog) ? catalog : []).map((product) => {
      const item = product && typeof product === 'object' ? product : {};
      const stock = Math.max(0, Math.floor(Number(item.stock) || 0));
      const categoryKey = String(item.category || '').trim().toLowerCase().replace(/[\s_]+/g, '-');
      const limit = Object.prototype.hasOwnProperty.call(categoryThresholds, categoryKey)
        ? normalizeThresholdValue(categoryThresholds[categoryKey], threshold)
        : threshold;
      let status = 'healthy';
      if (stock <= 0) status = 'out';
      else if (stock <= limit) status = 'low';
      return {
        id: String(item.id || ''),
        name: safeText(item.name, '') || safeText(item.title, 'Product'),
        sku: String(item.sku || ''),
        category: String(item.category || ''),
        price: Number(item.price) || 0,
        stock,
        lowStockThreshold: limit,
        restockTarget: Math.max(restockTarget, limit + 1),
        suggestedRestock: Math.max(0, Math.max(restockTarget, limit + 1) - stock),
        status
      };
    });
    const severity = { out: 0, low: 1, healthy: 2 };
    const sorter = (left, right) => (
      severity[left.status] - severity[right.status] ||
      left.stock - right.stock ||
      left.name.localeCompare(right.name)
    );
    const outOfStock = rows.filter((row) => row.status === 'out').sort(sorter);
    const lowStock = rows.filter((row) => row.status === 'low').sort(sorter);
    const healthy = rows.filter((row) => row.status === 'healthy');
    return {
      ok: true,
      generatedAt: new Date().toISOString(),
      threshold,
      restockTarget,
      categoryThresholds,
      counts: {
        total: rows.length,
        healthy: healthy.length,
        low: lowStock.length,
        out: outOfStock.length
      },
      alerts: [...outOfStock, ...lowStock],
      lowStock,
      outOfStock,
      healthy: healthy.map((row) => row.id)
    };
  }

  function normalizeAlertsPayload(data) {
    const payload = data && typeof data === 'object' ? data : {};
    let alerts = Array.isArray(payload.alerts) ? payload.alerts.slice() : [];
    if (!alerts.length) {
      const outOfStock = Array.isArray(payload.outOfStock) ? payload.outOfStock : [];
      const lowStock = Array.isArray(payload.lowStock) ? payload.lowStock : [];
      alerts = [...outOfStock, ...lowStock];
    }
    const normalizedAlerts = alerts.map((row) => {
      const item = row && typeof row === 'object' ? row : {};
      const stock = Math.max(0, Math.floor(Number(item.stock) || 0));
      const status = item.status === 'out' || stock <= 0 ? 'out' : 'low';
      const threshold = normalizeThresholdValue(item.lowStockThreshold, normalizeThresholdValue(payload.threshold, 5));
      const restockTarget = Math.max(1, normalizeThresholdValue(item.restockTarget, normalizeThresholdValue(payload.restockTarget, 10)));
      return {
        id: String(item.id || ''),
        name: safeText(item.name, '') || safeText(item.title, 'Product'),
        sku: String(item.sku || ''),
        category: String(item.category || ''),
        price: Number(item.price) || 0,
        stock,
        lowStockThreshold: threshold,
        restockTarget,
        suggestedRestock: Math.max(0, Number(item.suggestedRestock) || (restockTarget - stock)),
        status
      };
    });
    const lowCount = normalizedAlerts.filter((row) => row.status === 'low').length;
    const outCount = normalizedAlerts.filter((row) => row.status === 'out').length;
    const counts = payload.counts && typeof payload.counts === 'object' ? payload.counts : {};
    const total = Number.isFinite(Number(counts.total)) ? Number(counts.total) : normalizedAlerts.length;
    const low = Number.isFinite(Number(counts.low)) ? Number(counts.low) : lowCount;
    const out = Number.isFinite(Number(counts.out)) ? Number(counts.out) : outCount;
    const healthy = Number.isFinite(Number(counts.healthy)) ? Number(counts.healthy) : Math.max(0, total - low - out);
    return {
      ok: true,
      generatedAt: payload.generatedAt || new Date().toISOString(),
      threshold: normalizeThresholdValue(payload.threshold, 5),
      restockTarget: Math.max(1, normalizeThresholdValue(payload.restockTarget, 10)),
      counts: { total, healthy, low, out },
      alerts: normalizedAlerts,
      lowStock: normalizedAlerts.filter((row) => row.status === 'low'),
      outOfStock: normalizedAlerts.filter((row) => row.status === 'out')
    };
  }

  function createElement(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function renderInventoryHealth(data) {
    const counts = data && data.counts ? data.counts : { total: 0, healthy: 0, low: 0, out: 0 };
    const total = Math.max(0, Number(counts.total) || 0);
    const healthy = Math.max(0, Number(counts.healthy) || 0);
    const low = Math.max(0, Number(counts.low) || 0);
    const out = Math.max(0, Number(counts.out) || 0);

    const setText = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(value);
    };
    setText('emInventoryHealthyCount', healthy);
    setText('emInventoryLowCount', low);
    setText('emInventoryOutCount', out);
    setText('emInventoryTotalCount', total);
    setText('emInventoryThresholdValue', data && data.threshold !== undefined ? data.threshold : 5);

    const pct = (count) => (total > 0 ? Math.round((count / total) * 100) : 0);
    const healthyBar = document.getElementById('emInventoryHealthyBar');
    const lowBar = document.getElementById('emInventoryLowBar');
    const outBar = document.getElementById('emInventoryOutBar');
    if (healthyBar) healthyBar.style.width = pct(healthy) + '%';
    if (lowBar) lowBar.style.width = pct(low) + '%';
    if (outBar) outBar.style.width = pct(out) + '%';
  }

  function filterAlerts(data, filter) {
    const alerts = data && Array.isArray(data.alerts) ? data.alerts : [];
    if (filter === 'low') return alerts.filter((row) => row.status === 'low');
    if (filter === 'out') return alerts.filter((row) => row.status === 'out');
    return alerts.slice();
  }

  function setFilterButtons(data) {
    const alerts = data && Array.isArray(data.alerts) ? data.alerts : [];
    const counts = data && data.counts ? data.counts : {};
    const countByFilter = {
      all: alerts.length,
      low: Number(counts.low) || alerts.filter((row) => row.status === 'low').length,
      out: Number(counts.out) || alerts.filter((row) => row.status === 'out').length
    };
    const buttons = [
      { id: 'emAlertFilterAll', filter: 'all', key: 'p95_filter_all', fallback: 'All' },
      { id: 'emAlertFilterLow', filter: 'low', key: 'p95_filter_low', fallback: 'Low Stock' },
      { id: 'emAlertFilterOut', filter: 'out', key: 'p95_filter_out', fallback: 'Out of Stock' }
    ];
    buttons.forEach((item) => {
      const btn = document.getElementById(item.id);
      if (!btn) return;
      const active = inventoryState.filter === item.filter;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.textContent = `${translate(item.key, item.fallback)} (${countByFilter[item.filter]})`;
    });
  }

  function buildAlertRow(row) {
    const item = createElement('li', `em-alert-item status-${row.status}`);
    item.setAttribute('data-product-id', row.id);
    item.setAttribute('data-status', row.status);

    const copy = createElement('div', 'em-alert-copy');
    copy.appendChild(createElement('strong', '', row.name || row.id));
    copy.appendChild(createElement(
      'small',
      '',
      '#' + row.id + ' | ' + row.stock + ' ' + translate('p95_restock_placeholder', 'Units') + ' | ' +
      translate('p95_threshold', 'Low-stock threshold') + ': ' + row.lowStockThreshold + ' | ' + formatMoney(row.price)
    ));
    item.appendChild(copy);

    const badge = createElement(
      'span',
      `em-alert-badge ${row.status}`,
      row.status === 'out'
        ? translate('p95_out_of_stock', 'Out of stock')
        : translate('p95_low_stock', 'Low stock')
    );
    item.appendChild(badge);

    const controls = createElement('div', 'em-alert-restock');
    const input = createElement('input', 'em-alert-restock-input');
    input.type = 'number';
    input.min = '0';
    input.step = '1';
    input.value = String(row.restockTarget || 10);
    input.setAttribute('aria-label', translate('p95_restock_placeholder', 'Units'));
    input.setAttribute('data-product-id', row.id);
    const button = createElement('button', 'amz-btn-primary em-alert-restock-btn', translate('p95_restock', 'Restock'));
    button.type = 'button';
    button.addEventListener('click', () => restockAlert(row, input, button));
    controls.appendChild(input);
    controls.appendChild(button);
    item.appendChild(controls);
    return item;
  }

  function renderAlertCenter(data) {
    const normalized = normalizeAlertsPayload(data || computeLocalAlerts(window.EM_ADMIN && window.EM_ADMIN.getCatalog ? window.EM_ADMIN.getCatalog() : []));
    inventoryState.data = normalized;
    renderInventoryHealth(normalized);
    setFilterButtons(normalized);

    const list = document.getElementById('emAlertList');
    const empty = document.getElementById('emAlertEmpty');
    if (!list) return;
    list.textContent = '';

    const visible = filterAlerts(normalized, inventoryState.filter);
    if (!visible.length) {
      if (empty) {
        empty.hidden = false;
        empty.textContent = translate('p95_alerts_empty', 'All products are healthy.');
      }
      return;
    }
    if (empty) empty.hidden = true;
    visible.forEach((row) => list.appendChild(buildAlertRow(row)));
  }

  function setAlertMeta(text) {
    const meta = document.getElementById('emAlertMeta');
    if (meta) meta.textContent = text;
  }

  function setLockedNotice(visible) {
    const notice = document.getElementById('emAlertLocked');
    if (notice) notice.hidden = !visible;
  }

  function persistCatalog(catalog) {
    try {
      window.localStorage.setItem('electromart_catalog_v1', JSON.stringify(catalog));
    } catch (error) {}
  }

  function updateLocalStock(productId, nextStock) {
    let catalog = [];
    try {
      catalog = window.EM_ADMIN && typeof window.EM_ADMIN.getCatalog === 'function'
        ? window.EM_ADMIN.getCatalog()
        : (Array.isArray(window.EM_CATALOG) ? window.EM_CATALOG : []);
    } catch (error) {
      catalog = Array.isArray(window.EM_CATALOG) ? window.EM_CATALOG : [];
    }
    if (!Array.isArray(catalog)) catalog = [];
    let updated = false;
    catalog.forEach((product) => {
      if (product && String(product.id) === String(productId)) {
        product.stock = nextStock;
        updated = true;
      }
    });
    if (Array.isArray(window.EM_CATALOG)) {
      window.EM_CATALOG.forEach((product) => {
        if (product && String(product.id) === String(productId)) product.stock = nextStock;
      });
    }
    if (updated) persistCatalog(catalog);
    return updated;
  }

  async function restockAlert(row, input, button) {
    const raw = input ? input.value : '';
    const nextStock = Number(raw);
    if (!Number.isFinite(nextStock) || nextStock < 0 || Math.floor(nextStock) !== nextStock) {
      notify(translate('p95_restock_failed', 'Stock could not be updated.'), 'error');
      return;
    }
    if (button) button.disabled = true;
    try {
      const response = await window.fetch(
        apiBaseUrl() + '/admin/products/' + encodeURIComponent(String(row.id || '')) + '/stock',
        {
          method: 'PATCH',
          headers: buildAdminHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            stock: nextStock,
            ...(Number.isFinite(Number(row.lowStockThreshold)) ? { lowStockThreshold: Number(row.lowStockThreshold) } : {})
          })
        }
      );
      let payload = null;
      try { payload = await response.json(); } catch (error) { payload = null; }
      if (!response.ok) {
        if (response.status === 403 || (payload && payload.code === 'ADMIN_2FA_SESSION_REQUIRED')) {
          setLockedNotice(true);
          inventoryState.locked = true;
          notify(translate('p95_locked_2fa', 'Sign in with your 6-digit code to unlock this management action.'), 'error');
          return;
        }
        notify((payload && payload.message) || translate('p95_restock_failed', 'Stock could not be updated.'), 'error');
        return;
      }
      setLockedNotice(false);
      inventoryState.locked = false;
      notify(translate('p95_restock_success', 'Stock updated successfully.'), 'success');
      updateLocalStock(row.id, nextStock);
      await loadAlerts();
    } catch (error) {
      reportBoundaryError(error, 'restockAlert');
      // Offline fallback: keep local catalog consistent when the API is unreachable.
      updateLocalStock(row.id, nextStock);
      const local = computeLocalAlerts(window.EM_ADMIN && window.EM_ADMIN.getCatalog ? window.EM_ADMIN.getCatalog() : []);
      renderAlertCenter(local);
      setAlertMeta(translate('p113_local_fallback', 'Local fallback') + ': ' + translate('p95_updated_at', 'Updated') + ': ' + new Date().toLocaleString('en-IN'));
      notify(translate('p95_restock_success', 'Stock updated successfully.'), 'success');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function loadAlerts() {
    if (inventoryState.loading) return inventoryState.data;
    inventoryState.loading = true;
    setAlertMeta(translate('p95_loading', 'Loading inventory alerts.'));
    try {
      const result = await fetchAdminJson('/admin/inventory/alerts');
      if (!result.ok) {
        const payload = result.payload || {};
        if (result.status === 403 || payload.code === 'ADMIN_2FA_SESSION_REQUIRED') {
          setLockedNotice(true);
          inventoryState.locked = true;
        } else {
          setLockedNotice(false);
          inventoryState.locked = false;
        }
        const local = computeLocalAlerts(window.EM_ADMIN && window.EM_ADMIN.getCatalog ? window.EM_ADMIN.getCatalog() : []);
        renderAlertCenter(local);
        const sourceLabel = result.status === 403
          ? translate('p95_locked_2fa', 'Sign in with your 6-digit code to unlock this management action.')
          : translate('p113_local_fallback', 'Local fallback');
        setAlertMeta(sourceLabel + ' · ' + translate('p95_updated_at', 'Updated') + ': ' + new Date().toLocaleString('en-IN'));
        return local;
      }
      setLockedNotice(false);
      inventoryState.locked = false;
      const payload = result.payload || {};
      renderAlertCenter(payload);
      setAlertMeta(translate('p113_server_synced', 'Server synced') + ' · ' + translate('p95_updated_at', 'Updated') + ': ' + new Date(payload.generatedAt || Date.now()).toLocaleString('en-IN'));
      return inventoryState.data;
    } catch (error) {
      reportBoundaryError(error, 'loadAlerts');
      const local = computeLocalAlerts(window.EM_ADMIN && window.EM_ADMIN.getCatalog ? window.EM_ADMIN.getCatalog() : []);
      renderAlertCenter(local);
      setAlertMeta(translate('p113_local_fallback', 'Local fallback') + ' · ' + translate('p95_updated_at', 'Updated') + ': ' + new Date().toLocaleString('en-IN'));
      return local;
    } finally {
      inventoryState.loading = false;
    }
  }

  function renderActionQueue(activeOrders, lowStockCount, pendingClaimsCount) {
    const queueContainer = document.getElementById('dashboardActionList');
    const queueBadge = document.getElementById('queueCountBadge');
    const ordersCount = Math.max(0, Number(activeOrders) || 0);
    const stockCount = Math.max(0, Number(lowStockCount) || 0);
    const claimsCount = Math.max(0, Number(pendingClaimsCount) || 0);
    const actions = [];
    if (ordersCount > 0) {
      actions.push({
        urgent: true,
        title: `${ordersCount} ${translate('p113_active_orders_awaiting_dispatch', 'active orders awaiting dispatch')}`,
        desc: translate('p113_orders_action_desc', 'Print labels, pack items and hand over to the courier.'),
        actionText: translate('p113_fulfill_orders', 'Fulfill Orders'),
        actionUrl: 'admin-orders.html'
      });
    }
    if (stockCount > 0) {
      actions.push({
        warning: true,
        title: `${stockCount} ${translate('p113_products_need_restock', 'catalog products need restock attention')}`,
        desc: translate('p113_restock_action_desc', 'Use the Inventory Alert Center below to restock low and out-of-stock products.'),
        actionText: translate('p113_restock_inventory', 'Restock Inventory'),
        actionUrl: 'admin-listing.html'
      });
    }
    if (claimsCount > 0) {
      actions.push({
        warning: false,
        title: `${claimsCount} ${translate('p113_claims_pending_review', 'customer return claims pending review')}`,
        desc: translate('p113_claims_action_desc', 'Review open after-sales cases, RMA timelines and refund destinations.'),
        actionText: translate('p113_review_returns', 'Review Returns'),
        actionUrl: 'admin-after-sales.html'
      });
    }
    if (queueBadge) {
      queueBadge.textContent = actions.length > 0
        ? `${actions.length} ${translate('p113_tasks_requiring_action', 'tasks requiring action')}`
        : translate('p113_no_pending_actions', 'No pending actions');
    }
    if (!queueContainer) return;
    if (!actions.length) {
      queueContainer.innerHTML = `
        <div class="amz-action-item">
          <div class="action-info">
            <strong>${translate('p113_no_urgent_actions_title', 'No urgent actions right now')}</strong>
            <span>${translate('p113_no_urgent_actions_desc', 'Live orders, inventory and return queues are clear.')}</span>
          </div>
        </div>
      `;
      return;
    }
    queueContainer.innerHTML = actions.map((act) => `
      <div class="amz-action-item ${act.urgent ? 'urgent' : act.warning ? 'warning' : ''}">
        <div class="action-info">
          <strong>${act.title}</strong>
          <span>${act.desc}</span>
        </div>
        <a href="${act.actionUrl}" class="amz-btn-secondary">${act.actionText} &rarr;</a>
      </div>
    `).join('');
  }

  function renderRecentOrders(orders) {
    const recentTableBody = document.getElementById('recentOrdersTableBody');
    if (!recentTableBody) return;
    const list = Array.isArray(orders) ? orders.slice(0, 5) : [];
    if (list.length === 0) {
      recentTableBody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding: 24px;">No recent orders.</td></tr>';
      return;
    }
    recentTableBody.innerHTML = list.map((order) => {
      const source = order && typeof order === 'object' ? order : {};
      const customerName = safeText(source.customer && source.customer.name, '') ||
        safeText(source.customerName, '') ||
        safeText(source.customerEmail, 'Customer');
      const items = Array.isArray(source.items) ? source.items : [];
      const itemsSummary = items.length
        ? items.map((item) => `${safeText(item && (item.name || item.title), 'Product')} (x${Number(item && item.quantity) || 1})`).join(', ')
        : '1 Item';
      const status = String(source.status || 'pending').toLowerCase();
      const orderId = String(source.id || source.orderId || '');
      const paymentMethod = safeText(source.paymentMethod || source.paymentMode, 'UPI');
      const createdAt = source.createdAt || '';
      const total = Number(source.total) || 0;
      return `
        <tr>
          <td style="white-space: nowrap !important;"><strong><a href="admin-orders.html?search=${encodeURIComponent(orderId)}" style="color: var(--link); text-decoration: none; white-space: nowrap !important;">${orderId}</a></strong></td>
          <td style="white-space: nowrap !important;">${window.EM_ADMIN.formatDate(createdAt)}</td>
          <td style="white-space: nowrap !important;">${customerName}</td>
          <td class="items-cell" style="max-width: 260px; white-space: nowrap !important; overflow: hidden; text-overflow: ellipsis;" title="${itemsSummary}">${itemsSummary}</td>
          <td style="white-space: nowrap !important;"><strong>${window.EM_ADMIN.formatCurrency(total)}</strong></td>
          <td style="white-space: nowrap !important;"><span style="font-size: 0.8rem; white-space: nowrap !important;">${paymentMethod}</span></td>
          <td style="white-space: nowrap !important;"><span class="status-pill ${status}" style="white-space: nowrap !important;">${status}</span></td>
          <td style="white-space: nowrap !important;">
            <a href="admin-orders.html?search=${encodeURIComponent(orderId)}" class="amz-btn-secondary" style="padding: 4px 10px; font-size: 0.8rem; white-space: nowrap !important;">View Order</a>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderDashboard() {
    if (!window.EM_ADMIN) return;
    const localOrders = (() => {
      try {
        const value = window.EM_ADMIN.getOrders();
        return Array.isArray(value) ? value : [];
      } catch (error) {
        return [];
      }
    })();
    const localCatalog = (() => {
      try {
        const value = window.EM_ADMIN.getCatalog();
        return Array.isArray(value) ? value : [];
      } catch (error) {
        return [];
      }
    })();
    const localAlerts = computeLocalAlerts(localCatalog);
    const localPendingOrders = localOrders.filter((order) => String(order && order.status || '').toLowerCase() === 'pending');
    const localSales = localOrders.reduce((sum, order) => (
      isRevenueExcludedOrder(order) ? sum : sum + (Number(order && order.total) || 0)
    ), 0);

    const orders = liveState.loaded && Array.isArray(liveState.orders) ? liveState.orders : localOrders;
    const productCount = liveState.loaded && Number.isFinite(Number(liveState.productCount))
      ? Number(liveState.productCount)
      : localCatalog.length;
    const totalRevenue = liveState.loaded && Number.isFinite(Number(liveState.totalRevenue))
      ? Number(liveState.totalRevenue)
      : localSales;
    const activeOrders = liveState.loaded && Number.isFinite(Number(liveState.activeOrders))
      ? Number(liveState.activeOrders)
      : localPendingOrders.length;
    const lowStockCount = liveState.loaded && Number.isFinite(Number(liveState.lowStock))
      ? Number(liveState.lowStock)
      : localAlerts.lowStock.length;
    const pendingClaims = liveState.loaded && Number.isFinite(Number(liveState.pendingClaims))
      ? Number(liveState.pendingClaims)
      : 0;

    const localInventoryCounts = inventoryState.data && inventoryState.data.counts
      ? inventoryState.data.counts
      : localAlerts.counts;
    const inventoryTotalCount = Math.max(0, Number(localInventoryCounts.total) || productCount || 0);
    const inventoryHealthyCount = Math.max(0, Number(localInventoryCounts.healthy) || 0);
    const inventoryOutCount = Math.max(0, Number(localInventoryCounts.out) || 0);
    const inventoryThreshold = inventoryState.data && inventoryState.data.threshold !== undefined
      ? inventoryState.data.threshold
      : localAlerts.threshold;
    const accountHealthPct = inventoryTotalCount > 0
      ? Math.max(0, Math.round((inventoryHealthyCount / inventoryTotalCount) * 100))
      : null;

    const elSales = document.getElementById('kpiTodaysSales');
    const elSalesSub = document.getElementById('kpiSalesGrowth');
    const elPending = document.getElementById('kpiPendingOrders');
    const elPendingSub = document.getElementById('kpiPendingOrdersSubtext');
    const elLowStock = document.getElementById('kpiLowStock');
    const elLowStockSub = document.getElementById('kpiLowStockSubtext');
    const elClaims = document.getElementById('kpiPendingClaims');
    const elClaimsSub = document.getElementById('kpiPendingClaimsSubtext');
    const elAccountHealth = document.getElementById('kpiAccountHealth');
    const elAccountHealthSub = document.getElementById('kpiAccountHealthSubtext');
    const elCardOrders = document.getElementById('cardOrdersBadge');
    const elCardInventoryDesc = document.getElementById('cardInventoryDesc');
    const elCardInventoryCount = document.getElementById('cardInventoryCount');
    const elCardReturns = document.getElementById('cardReturnsBadge');
    const elCardAnalyticsBadge = document.getElementById('cardAnalyticsBadge');

    if (elSales) elSales.textContent = window.EM_ADMIN.formatCurrency(totalRevenue);
    if (elSalesSub) elSalesSub.textContent = translate('p113_live_gross_revenue', 'Live gross revenue (excludes cancelled, returned and refunded orders)');
    if (elPending) elPending.textContent = String(activeOrders);
    if (elPendingSub) {
      elPendingSub.textContent = activeOrders > 0
        ? `${activeOrders} ${translate('p113_orders_awaiting_dispatch', 'orders awaiting dispatch')}`
        : translate('p113_no_orders_awaiting_dispatch', 'No orders awaiting dispatch');
    }
    if (elLowStock) elLowStock.textContent = String(lowStockCount);
    if (elLowStockSub) {
      elLowStockSub.textContent = `${translate('p113_low_stock_threshold', 'Low-stock threshold')}: ${inventoryThreshold} · ${inventoryOutCount} ${translate('p113_out_of_stock_short', 'out of stock')}`;
    }
    if (elClaims) elClaims.textContent = String(pendingClaims);
    if (elClaimsSub) {
      elClaimsSub.textContent = pendingClaims > 0
        ? `${pendingClaims} ${translate('p113_open_return_claims', 'open return claims')}`
        : translate('p113_no_open_return_claims', 'No open return claims');
    }
    if (elAccountHealth) elAccountHealth.textContent = accountHealthPct === null ? '—' : `${accountHealthPct}%`;
    if (elAccountHealthSub) {
      elAccountHealthSub.textContent = liveState.loaded
        ? translate('p113_health_live_catalog', 'Live catalog health')
        : translate('p113_local_fallback', 'Local fallback');
    }
    if (elCardOrders) elCardOrders.textContent = `${activeOrders} ${translate('p113_active', 'Active')}`;
    if (elCardInventoryDesc) elCardInventoryDesc.textContent = `${productCount} ${translate('p113_active_products_desc', 'active products with live stock levels, pricing and listings.')}`;
    if (elCardInventoryCount) elCardInventoryCount.textContent = `${productCount} ${translate('p113_skus', 'SKUs')}`;
    if (elCardReturns) elCardReturns.textContent = pendingClaims > 0
      ? `${pendingClaims} ${translate('p113_pending', 'Pending')}`
      : translate('p113_clear', 'Clear');
    if (elCardAnalyticsBadge) {
      elCardAnalyticsBadge.textContent = liveState.loaded
        ? translate('p113_server_synced', 'Server synced')
        : translate('p113_local_fallback', 'Local fallback');
    }

    if (liveState.loaded) {
      const insightsGross = document.getElementById('emInsightsGross');
      const insightsNet = document.getElementById('emInsightsNet');
      const insightsActive = document.getElementById('emInsightsActive');
      const insightsAverage = document.getElementById('emInsightsAverage');
      const insightsLocked = document.getElementById('emInsightsLocked');
      const fallbackAverage = Number.isFinite(Number(liveState.averageOrderValue))
        ? Number(liveState.averageOrderValue)
        : (Number(liveState.salesCount) > 0 ? totalRevenue / Number(liveState.salesCount) : 0);
      const fallbackPayload = {
        gross: totalRevenue,
        net: Number.isFinite(Number(liveState.netRevenue)) ? Number(liveState.netRevenue) : totalRevenue,
        active: activeOrders,
        average: fallbackAverage,
        generatedAt: new Date().toISOString()
      };
      const insightsModule = window.EMAdminInsights;
      const applied = insightsModule && typeof insightsModule.applyFallbackKpis === 'function'
        ? insightsModule.applyFallbackKpis(fallbackPayload)
        : false;
      if (!insightsModule || applied) {
        if (!insightsModule) {
          if (insightsGross) insightsGross.textContent = formatMoney(fallbackPayload.gross);
          if (insightsNet) insightsNet.textContent = formatMoney(fallbackPayload.net);
          if (insightsActive) insightsActive.textContent = String(fallbackPayload.active);
          if (insightsAverage) insightsAverage.textContent = formatMoney(fallbackPayload.average);
        }
        if (insightsLocked) insightsLocked.hidden = true;
      }
    }

    renderActionQueue(activeOrders, lowStockCount, pendingClaims);
    renderRecentOrders(orders);
  }

  function waitForRetry(ms) {
    return new Promise((resolve) => {
      const timer = (window && typeof window.setTimeout === 'function') ? window.setTimeout : setTimeout;
      if (typeof timer === 'function') timer(resolve, ms);
      else resolve();
    });
  }

  function fetchAdminJson(path, options) {
    const requestOptions = options && typeof options === 'object' ? options : {};
    const url = apiBaseUrl() + path;
    const makeRequest = () => window.fetch(url, {
      method: 'GET',
      headers: buildAdminHeaders(),
      cache: 'no-store'
    }).then((response) => response.json().catch(() => ({})).then((payload) => ({
      ok: Boolean(response && response.ok),
      status: response ? response.status : 0,
      payload: payload && typeof payload === 'object' ? payload : {}
    }))).catch((error) => {
      reportBoundaryError(error, 'fetchAdminJson');
      return { ok: false, status: 0, payload: {} };
    });
    const retries = Number.isFinite(Number(requestOptions.retries)) ? Math.max(0, Number(requestOptions.retries)) : 1;
    return makeRequest().then((result) => {
      if (result && [502, 503, 504].includes(result.status) && retries > 0) {
        return waitForRetry(450).then(makeRequest);
      }
      return result;
    });
  }

  function applyReleaseHealth(release, healthStatus) {
    if (release && typeof release === 'object') {
      if (release.releaseTag) liveState.releaseTag = String(release.releaseTag);
      else if (release.serviceVersion) liveState.releaseTag = 'v' + String(release.serviceVersion);
    }
    if (healthStatus) liveState.healthStatus = String(healthStatus);
    const tagEl = document.getElementById('emDashboardReleaseTag');
    const healthEl = document.getElementById('emDashboardHealthStatus');
    if (tagEl) tagEl.textContent = liveState.releaseTag || translate('p113_unavailable_offline', 'Unavailable offline');
    if (healthEl) {
      healthEl.textContent = liveState.healthStatus === 'ok'
        ? translate('p113_health_ok', 'Healthy')
        : (liveState.healthStatus === 'degraded'
          ? translate('p113_health_degraded', 'Degraded')
          : translate('p113_unavailable_offline', 'Unavailable offline'));
    }
  }

  async function syncReleaseHealth() {
    if (window.EM_ADMIN && typeof window.fetch !== 'function') return null;
    try {
      let response = await window.fetch(apiBaseUrl() + '/health', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store'
      });
      if ([502, 503, 504].includes(Number(response && response.status))) {
        await waitForRetry(450);
        response = await window.fetch(apiBaseUrl() + '/health', {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store'
        });
      }
      let payload = {};
      try { payload = await response.json(); } catch (error) { payload = {}; }
      if (!response.ok || !payload || typeof payload !== 'object') {
        applyReleaseHealth(null, 'unavailable');
        return null;
      }
      applyReleaseHealth(payload.build || payload.release || null, String(payload.status || (payload.ok ? 'ok' : 'degraded')));
      return payload;
    } catch (error) {
      reportBoundaryError(error, 'syncReleaseHealth');
      applyReleaseHealth(null, 'unavailable');
      return null;
    }
  }

  async function syncLiveDashboard() {
    if (!window.EM_ADMIN || typeof window.fetch !== 'function') return null;
    const token = readSessionToken();
    if (!isRealAdminToken(token)) return null;

    const [dashboardRes, ordersRes, salesRes, afterSalesRes, productsRes] = await Promise.all([
      fetchAdminJson('/admin/dashboard'),
      fetchAdminJson('/admin/orders'),
      fetchAdminJson('/admin/sales'),
      fetchAdminJson('/admin/after-sales'),
      fetchAdminJson('/products?status=all')
    ]);

    const snapshot = {
      productCount: null,
      totalRevenue: null,
      activeOrders: null,
      pendingClaims: null,
      lowStock: null,
      orders: null,
      salesCount: null,
      averageOrderValue: null,
      salesRevenue: null,
      ordersRevenue: null,
      ordersSalesCount: null
    };
    let hasData = false;

    if (dashboardRes.ok) {
      const dashboard = dashboardRes.payload || {};
      if (dashboard.release) applyReleaseHealth(dashboard.release, null);
      if (Number.isFinite(Number(dashboard.products)) && Number(dashboard.products) >= 0) {
        snapshot.productCount = Number(dashboard.products);
        hasData = true;
      }
      if (Number.isFinite(Number(dashboard.totalRevenue))) {
        snapshot.totalRevenue = Number(dashboard.totalRevenue);
        hasData = true;
      }
      if (Number.isFinite(Number(dashboard.averageOrderValue))) {
        snapshot.averageOrderValue = Number(dashboard.averageOrderValue);
      }
      if (Number.isFinite(Number(dashboard.revenueEligibleOrders))) {
        snapshot.salesCount = Number(dashboard.revenueEligibleOrders);
      }
    }
    if (salesRes.ok && salesRes.payload) {
      if (Number.isFinite(Number(salesRes.payload.totalRevenue))) {
        snapshot.totalRevenue = Number(salesRes.payload.totalRevenue);
        hasData = true;
      }
      if (Array.isArray(salesRes.payload.sales)) {
        const eligibleSales = salesRes.payload.sales.filter((sale) => !isRevenueExcludedOrder(sale));
        snapshot.salesCount = eligibleSales.length;
        snapshot.salesRevenue = eligibleSales.reduce((sum, sale) => sum + (Number(sale && sale.total) || 0), 0);
        hasData = true;
      } else if (Number.isFinite(Number(salesRes.payload.count))) {
        snapshot.salesCount = Number(salesRes.payload.count);
      }
      if (Number.isFinite(Number(salesRes.payload.averageOrderValue))) {
        snapshot.averageOrderValue = Number(salesRes.payload.averageOrderValue);
      }
    }

    if (productsRes.ok && productsRes.payload && Array.isArray(productsRes.payload.products)) {
      const liveProducts = productsRes.payload.products;
      snapshot.productCount = snapshot.productCount === null ? liveProducts.length : snapshot.productCount;
      const liveAlerts = computeLocalAlerts(liveProducts);
      snapshot.lowStock = liveAlerts.lowStock.length;
      hasData = true;
    }

    if (ordersRes.ok && ordersRes.payload && Array.isArray(ordersRes.payload.orders)) {
      const liveOrders = ordersRes.payload.orders;
      snapshot.orders = liveOrders;
      snapshot.activeOrders = liveOrders.filter((order) => {
        const status = normalizeOrderToken(order && order.status);
        return !['delivered', 'cancelled', 'canceled', 'returned', 'refunded', 'failed', 'closed'].includes(status);
      }).length;
      const paidOrders = liveOrders.filter((order) => isRevenueEligibleOrder(order));
      snapshot.ordersSalesCount = paidOrders.length;
      snapshot.ordersRevenue = paidOrders.reduce((sum, order) => sum + (Number(order && order.total) || 0), 0);
      hasData = true;
    } else if (Number.isFinite(Number(dashboardRes.payload && dashboardRes.payload.orders))) {
      snapshot.activeOrders = Number(dashboardRes.payload.orders);
      hasData = true;
    }

    if (afterSalesRes.ok && afterSalesRes.payload) {
      const afterSales = afterSalesRes.payload;
      const summary = afterSales.summary && typeof afterSales.summary === 'object' ? afterSales.summary : {};
      const casesList = Array.isArray(afterSales.cases) ? afterSales.cases : [];
      const pendingFromCases = casesList.filter((item) => ['requested', 'pending'].includes(String(item && item.status || '').toLowerCase())).length;
      if (Number.isFinite(Number(summary.open))) {
        snapshot.pendingClaims = Number(summary.open);
        hasData = true;
      } else if (Number.isFinite(Number(summary.requested)) || casesList.length) {
        snapshot.pendingClaims = Number(summary.requested) || pendingFromCases;
        hasData = true;
      }
    }

    if (snapshot.salesRevenue !== null) {
      snapshot.totalRevenue = snapshot.salesRevenue;
      snapshot.salesCount = Number(snapshot.salesCount) || 0;
    } else if (snapshot.ordersRevenue !== null) {
      snapshot.totalRevenue = snapshot.ordersRevenue;
      snapshot.salesCount = snapshot.ordersSalesCount;
    }
    if (snapshot.totalRevenue !== null && snapshot.averageOrderValue === null) {
      const count = Number(snapshot.salesCount) || 0;
      snapshot.averageOrderValue = count > 0 ? snapshot.totalRevenue / count : 0;
    }

    if (!hasData) {
      liveState.source = 'local';
      return null;
    }
    liveState.loaded = true;
    liveState.source = 'server';
    liveState.productCount = snapshot.productCount !== null ? snapshot.productCount : liveState.productCount;
    liveState.totalRevenue = snapshot.totalRevenue !== null ? snapshot.totalRevenue : liveState.totalRevenue;
    liveState.netRevenue = snapshot.totalRevenue !== null ? snapshot.totalRevenue : liveState.netRevenue;
    liveState.activeOrders = snapshot.activeOrders !== null ? snapshot.activeOrders : liveState.activeOrders;
    liveState.pendingClaims = snapshot.pendingClaims !== null ? snapshot.pendingClaims : liveState.pendingClaims;
    liveState.lowStock = snapshot.lowStock !== null ? snapshot.lowStock : liveState.lowStock;
    liveState.orders = snapshot.orders !== null ? snapshot.orders : liveState.orders;
    liveState.salesCount = snapshot.salesCount !== null ? snapshot.salesCount : liveState.salesCount;
    liveState.averageOrderValue = snapshot.averageOrderValue !== null ? snapshot.averageOrderValue : liveState.averageOrderValue;
    renderDashboard();
    return snapshot;
  }

  function setActiveFilter(filter) {
    if (!ALERTS_FILTERS.includes(filter)) return;
    inventoryState.filter = filter;
    renderAlertCenter(inventoryState.data);
  }

  function initDashboard() {
    if (!window.EM_ADMIN) {
      console.error('EM_ADMIN shared module not loaded.');
      return;
    }
    window.EM_ADMIN.renderTopbar('dashboard');
    renderDashboard();

    const refreshBtn = document.getElementById('refreshDashboardBtn');
    if (refreshBtn) {
      refreshBtn.onclick = () => {
        renderDashboard();
        loadAlerts().then(() => renderDashboard());
        syncReleaseHealth();
        Promise.resolve(syncLiveDashboard()).then(() => {
          window.EM_ADMIN.showToast('Dashboard data updated successfully.', 'success');
        });
      };
    }

    const alertRefresh = document.getElementById('emAlertRefresh');
    if (alertRefresh) {
      alertRefresh.onclick = () => { loadAlerts().then(() => renderDashboard()); };
    }

    const chips = document.querySelectorAll('[data-alert-filter]');
    Array.prototype.forEach.call(chips, (chip) => {
      chip.addEventListener('click', () => setActiveFilter(chip.getAttribute('data-alert-filter')));
    });

    renderAlertCenter(computeLocalAlerts(window.EM_ADMIN.getCatalog()));
    renderDashboard();
    loadAlerts().then(() => renderDashboard());
    syncReleaseHealth();
    syncLiveDashboard();
  }

  window.EMAdminInventoryAlerts = {
    init: initDashboard,
    load: loadAlerts,
    computeLocalAlerts,
    normalizePayload: normalizeAlertsPayload,
    render: renderAlertCenter,
    setFilter: setActiveFilter,
    getState: () => inventoryState,
    getLiveState: () => liveState,
    isRevenueExcludedOrder,
    isRevenueEligibleOrder,
    buildAdminHeaders,
    refreshReleaseHealth: syncReleaseHealth
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDashboard);
  } else {
    initDashboard();
  }
})();
