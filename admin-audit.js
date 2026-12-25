/**
 * ElectroMart Seller Central — Audit Trail, Release & Observability Controller
 * (Phase 12 + Phase 113)
 *
 * Reads GET /api/admin/audit-trail with the admin bearer + 2FA session header,
 * falls back to the safe local seeded trail offline or when 2FA is locked.
 * Also shows live /api/health release tag/version metadata plus the sanitized
 * error-boundary telemetry summary from /api/admin/perf/errors.
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'electromart_audit_trail_v1';
  const AUTH_STORAGE_KEY = 'electromart_auth_v1';
  const API_BASE_URL = String(
    (window.__ELECTROMART_CONFIG__ && window.__ELECTROMART_CONFIG__.apiBaseUrl) || '/api'
  ).replace(/\/+$/, '') || '/api';
  const LANGS = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
  const CANCELED_STATUS = ['502', '503', '504'];

  const state = {
    logs: [],
    filteredLogs: [],
    source: 'local',
    loading: false,
    release: null,
    health: null,
    telemetry: null,
    telemetryStatus: 'unavailable',
    auditStatus: 'loading'
  };

  function translate(key, fallback) {
    try {
      const lang = String(
        localStorage.getItem('electromart_lang_v1') ||
        localStorage.getItem('electromart_lang') ||
        'en'
      ).toLowerCase();
      const safeLang = LANGS.includes(lang) ? lang : 'en';
      const sets = [window.EM_TRANSLATIONS, window.TRANSLATIONS];
      for (const set of sets) {
        if (set && set[safeLang] && typeof set[safeLang][key] === 'string' && set[safeLang][key]) {
          return set[safeLang][key];
        }
        if (set && set.en && typeof set.en[key] === 'string' && set.en[key]) {
          return set.en[key];
        }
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

  function readSessionToken() {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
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
    try {
      const keys = ['electromart_admin_2fa_session_v1', 'electromart_admin_2fa_session'];
      for (const key of keys) {
        const raw = localStorage.getItem(key);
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
      const rawAuth = localStorage.getItem(AUTH_STORAGE_KEY);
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

  function buildAdminHeaders() {
    const headers = { Accept: 'application/json' };
    const token = readSessionToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    const mfaHeader = readAdminMfaSessionHeader();
    if (mfaHeader) headers['X-Admin-2FA-Session'] = mfaHeader;
    return headers;
  }

  function waitForRetry(ms) {
    return new Promise((resolve) => {
      const timer = (window && typeof window.setTimeout === 'function') ? window.setTimeout : setTimeout;
      if (typeof timer === 'function') timer(resolve, ms);
      else resolve();
    });
  }

  function reportBoundaryError(error, action) {
    try {
      if (window.EMErrorBoundary && typeof window.EMErrorBoundary.captureBoundary === 'function') {
        window.EMErrorBoundary.captureBoundary('admin-audit', error, action || '');
      }
    } catch (reportError) {}
  }

  function fetchJson(path, options) {
    const requestOptions = options && typeof options === 'object' ? options : {};
    if (typeof window.fetch !== 'function') {
      return Promise.resolve({ ok: false, status: 0, payload: {} });
    }
    const makeRequest = () => window.fetch(API_BASE_URL + path, {
      method: 'GET',
      headers: requestOptions.anonymous ? { Accept: 'application/json' } : buildAdminHeaders(),
      cache: 'no-store'
    }).then((response) => response.json().catch(() => ({})).then((payload) => ({
      ok: Boolean(response && response.ok),
      status: response ? response.status : 0,
      payload: payload && typeof payload === 'object' ? payload : {}
    }))).catch((error) => {
      reportBoundaryError(error, 'fetchJson');
      return { ok: false, status: 0, payload: {} };
    });
    return makeRequest().then((result) => {
      if (result && CANCELED_STATUS.includes(String(result.status)) && !requestOptions.noRetry) {
        return waitForRetry(450).then(makeRequest);
      }
      return result;
    });
  }

  function getSeedLogs() {
    return [
      {
        id: 'aud_001',
        timestamp: new Date(Date.now() - 3600000 * 1).toISOString(),
        actor: 'Operations Admin',
        category: 'order',
        action: 'ORDER_FULFILLMENT_UPDATE',
        target: 'ORD-IN-2026-9080',
        summary: 'Marked order as shipped via Delhivery Air with AWB EM-IN-7821904'
      },
      {
        id: 'aud_002',
        timestamp: new Date(Date.now() - 3600000 * 3).toISOString(),
        actor: 'Operations Admin',
        category: 'catalog',
        action: 'PRODUCT_UPDATE',
        target: 'LAP-ASUS-ROG16',
        summary: 'Updated selling price to ₹1,19,990 and adjusted reserve stock to 2 units'
      },
      {
        id: 'aud_003',
        timestamp: new Date(Date.now() - 3600000 * 18).toISOString(),
        actor: 'Operations Admin',
        category: 'refund',
        action: 'CLAIM_RESOLUTION',
        target: 'CLM-2026-080',
        summary: 'Approved return and credited full refund ₹29,990 to customer account'
      },
      {
        id: 'aud_004',
        timestamp: new Date(Date.now() - 3600000 * 36).toISOString(),
        actor: 'Operations Admin',
        category: 'order',
        action: 'ORDER_FULFILLMENT_UPDATE',
        target: 'ORD-IN-2026-9079',
        summary: 'Marked order as delivered via Blue Dart Express'
      }
    ];
  }

  function loadLogs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (error) {}
    const seed = getSeedLogs();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    } catch (error) {}
    return seed;
  }

  function normalizeCategory(category) {
    const value = String(category || '').trim().toLowerCase();
    if (value === 'order' || value === 'orders') return 'order';
    if (value === 'catalog' || value === 'inventory' || value === 'product') return 'catalog';
    if (value === 'refund' || value === 'refunds' || value === 'after_sales' || value === 'returns') return 'refund';
    return 'general';
  }

  function mapServerEntry(entry) {
    const item = entry && typeof entry === 'object' ? entry : {};
    return {
      id: String(item.id || ''),
      timestamp: item.createdAt || item.timestamp || new Date().toISOString(),
      actor: String(item.actorName || item.actorEmail || 'Admin'),
      category: normalizeCategory(item.category),
      action: String(item.actionKey || item.actionLabel || 'ADMIN_ACTION'),
      target: String(item.entityId || item.orderId || item.paymentId || item.caseId || '—'),
      summary: String(item.summary || 'Admin action recorded.')
    };
  }

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = String(value);
  }

  function formatReleaseUnavailable() {
    return translate('p113_unavailable_offline', 'Unavailable offline');
  }

  function renderReleaseHealth() {
    const release = state.release && typeof state.release === 'object' ? state.release : null;
    const health = state.health && typeof state.health === 'object' ? state.health : null;
    const tag = release && release.releaseTag
      ? String(release.releaseTag)
      : (release && release.serviceVersion ? 'v' + String(release.serviceVersion) : formatReleaseUnavailable());
    setText('emReleaseTag', tag);
    setText('emReleaseVersion', release && release.serviceVersion ? release.serviceVersion : formatReleaseUnavailable());
    const commit = release && release.commitSha && release.commitSha !== 'unknown'
      ? String(release.commitSha).slice(0, 12)
      : formatReleaseUnavailable();
    setText('emReleaseCommit', commit);
    let healthLabel = formatReleaseUnavailable();
    if (health) {
      const status = String(health.status || (health.ok ? 'ok' : 'degraded')).toLowerCase();
      healthLabel = status === 'ok' || health.ok === true
        ? translate('p113_health_ok', 'Healthy')
        : translate('p113_health_degraded', 'Degraded');
    }
    setText('emHealthStatus', healthLabel);
    const checkedAt = health && (health.timestamp || health.generatedAt);
    setText('emHealthUpdatedAt', checkedAt ? formatDate(checkedAt) : formatReleaseUnavailable());

    let telemetryLabel = translate('p113_telemetry_unavailable', 'Telemetry unavailable');
    if (state.telemetryStatus === 'locked') {
      telemetryLabel = translate('p113_telemetry_locked', 'Sign in with 2FA to view telemetry');
    } else if (state.telemetryStatus === 'ok' && state.telemetry) {
      const summary = state.telemetry.summary && typeof state.telemetry.summary === 'object' ? state.telemetry.summary : {};
      const total = Math.max(0, Number(summary.totalReports) || 0);
      const unique = Math.max(0, Number(summary.uniqueIssues) || 0);
      telemetryLabel = total > 0
        ? `${total} ${translate('p113_reports', 'reports')} · ${unique} ${translate('p113_unique_issues', 'unique issues')}`
        : translate('p113_telemetry_empty', 'No error reports recorded');
    }
    setText('emErrorTelemetryStatus', telemetryLabel);
  }

  function formatDate(val) {
    if (window.EM_ADMIN && typeof window.EM_ADMIN.formatDate === 'function') {
      return window.EM_ADMIN.formatDate(val);
    }
    try {
      return new Date(val).toLocaleString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
      });
    } catch (error) {
      return String(val || '');
    }
  }

  function updateKpis() {
    const total = state.logs.length;
    const ordersCount = state.logs.filter((log) => log.category === 'order').length;
    const catalogCount = state.logs.filter((log) => log.category === 'catalog').length;
    const refundCount = state.logs.filter((log) => log.category === 'refund').length;

    setText('kpiTotalAudit', total);
    setText('kpiOrderAudits', ordersCount);
    setText('kpiCatalogAudits', catalogCount);
    setText('kpiRefundAudits', refundCount);
  }

  function applyFilters() {
    const searchInput = document.getElementById('auditSearchInput');
    const catFilter = document.getElementById('auditCategoryFilter');

    const q = (searchInput ? searchInput.value : '').toLowerCase().trim();
    const catVal = catFilter ? catFilter.value : 'all';

    state.filteredLogs = state.logs.filter((item) => {
      if (catVal !== 'all' && normalizeCategory(item.category) !== catVal) return false;
      if (q) {
        const actorMatch = String(item.actor || '').toLowerCase().includes(q);
        const actionMatch = String(item.action || '').toLowerCase().includes(q);
        const targetMatch = String(item.target || '').toLowerCase().includes(q);
        const summaryMatch = String(item.summary || '').toLowerCase().includes(q);
        if (!actorMatch && !actionMatch && !targetMatch && !summaryMatch) return false;
      }
      return true;
    });

    updateKpis();
    renderAuditTable();
  }

  function renderAuditTable() {
    const tbody = document.getElementById('auditTableBody');
    const meta = document.getElementById('auditCountMeta');
    const sourceStatus = document.getElementById('emAuditSourceStatus');
    if (meta) {
      meta.textContent = `Showing ${state.filteredLogs.length} of ${state.logs.length} log entries`;
    }
    if (sourceStatus) {
      if (state.auditStatus === 'loading') {
        sourceStatus.textContent = translate('p113_loading_live_data', 'Loading live data…');
      } else if (state.source === 'server') {
        sourceStatus.textContent = translate('p113_server_audit_source', 'Server audit trail synced');
      } else if (state.auditStatus === 'locked') {
        sourceStatus.textContent = translate('p113_local_audit_locked', 'Local fallback · 2FA required for server trail');
      } else {
        sourceStatus.textContent = translate('p113_local_audit_fallback', 'Local fallback · server trail unavailable');
      }
    }
    if (!tbody) return;

    if (state.filteredLogs.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align: center; padding: 36px 16px;">
            <p style="margin: 0; font-size: 1.1rem; color: var(--subtle);">${escapeHtml(translate('p113_no_audit_records', 'No audit trail records found.'))}</p>
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = state.filteredLogs.map((log) => {
      let catBadgeClass = 'delivered';
      const normalizedCategory = normalizeCategory(log.category);
      if (normalizedCategory === 'refund') catBadgeClass = 'urgent';
      if (normalizedCategory === 'order') catBadgeClass = 'highlight';
      return `
        <tr>
          <td><small style="font-family: monospace; font-size: 0.82rem;">${escapeHtml(formatDate(log.timestamp))}</small></td>
          <td><strong>${escapeHtml(log.actor || 'Admin')}</strong></td>
          <td><span class="dept-badge" style="font-size: 0.72rem; text-transform: uppercase;">${escapeHtml(normalizedCategory)}</span></td>
          <td><code style="background: #f2f4f8; padding: 2px 6px; border-radius: 4px; font-size: 0.78rem; font-weight: 600;">${escapeHtml(log.action || '')}</code></td>
          <td><span style="font-weight: 600; color: var(--link);">${escapeHtml(log.target || '—')}</span></td>
          <td style="font-size: 0.84rem; line-height: 1.35;">${escapeHtml(log.summary || '')}</td>
        </tr>
      `;
    }).join('');
  }

  function useLocalFallback(reason) {
    state.auditStatus = reason || 'offline';
    state.source = 'local';
    state.logs = loadLogs();
    applyFilters();
  }

  async function loadServerLogs() {
    state.loading = true;
    state.auditStatus = 'loading';
    renderAuditTable();
    try {
      const result = await fetchJson('/admin/audit-trail?limit=100');
      const payload = result.payload || {};
      if (result.ok && Array.isArray(payload.entries)) {
        state.source = 'server';
        state.auditStatus = 'server';
        if (payload.release) state.release = payload.release;
        state.logs = payload.entries.map(mapServerEntry);
        applyFilters();
        renderReleaseHealth();
        return payload;
      }
      if (result.status === 403 || payload.code === 'ADMIN_2FA_SESSION_REQUIRED') {
        useLocalFallback('locked');
      } else {
        useLocalFallback('offline');
      }
      renderReleaseHealth();
      return null;
    } catch (error) {
      reportBoundaryError(error, 'loadServerLogs');
      useLocalFallback('offline');
      renderReleaseHealth();
      return null;
    } finally {
      state.loading = false;
    }
  }

  async function refreshReleaseHealth() {
    const [healthRes, telemetryRes] = await Promise.all([
      fetchJson('/health', { anonymous: true }),
      fetchJson('/admin/perf/errors?limit=5')
    ]);
    if (healthRes.ok && healthRes.payload) {
      state.health = healthRes.payload;
      if (healthRes.payload.build) state.release = Object.assign({}, state.release || {}, healthRes.payload.build);
    } else {
      state.health = null;
      if (healthRes.status === 0) state.release = state.release || null;
    }
    if (telemetryRes.ok && telemetryRes.payload && telemetryRes.payload.summary) {
      state.telemetry = telemetryRes.payload;
      state.telemetryStatus = 'ok';
    } else if (telemetryRes.status === 403 || (telemetryRes.payload && telemetryRes.payload.code === 'ADMIN_2FA_SESSION_REQUIRED')) {
      state.telemetry = null;
      state.telemetryStatus = 'locked';
    } else {
      state.telemetry = null;
      state.telemetryStatus = 'unavailable';
    }
    renderReleaseHealth();
    return { health: state.health, telemetry: state.telemetry, telemetryStatus: state.telemetryStatus };
  }

  async function refreshAuditData() {
    await Promise.all([loadServerLogs(), refreshReleaseHealth()]);
    return { logs: state.logs.slice(), source: state.source, release: state.release, health: state.health };
  }

  function initAuditPage() {
    if (!window.EM_ADMIN) return;
    window.EM_ADMIN.renderTopbar('audit');

    // Render a safe local view immediately, then replace with server truth.
    state.logs = loadLogs();
    state.source = 'local';
    setupEventListeners();
    applyFilters();
    renderReleaseHealth();
    refreshAuditData();
  }

  function setupEventListeners() {
    const searchInput = document.getElementById('auditSearchInput');
    const catFilter = document.getElementById('auditCategoryFilter');
    const refreshBtn = document.getElementById('refreshAuditBtn');

    if (searchInput) searchInput.addEventListener('input', applyFilters);
    if (catFilter) catFilter.addEventListener('change', applyFilters);

    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => {
        refreshAuditData().then(() => {
          window.EM_ADMIN.showToast('Audit trail refreshed.', 'success');
        });
      });
    }
  }

  window.EMAdminAudit = {
    loadServerLogs,
    refreshReleaseHealth,
    refreshAuditData,
    getState: () => state,
    buildAdminHeaders
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAuditPage);
  } else {
    initAuditPage();
  }
})();
