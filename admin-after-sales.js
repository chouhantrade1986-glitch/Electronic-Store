/**
 * ElectroMart Seller Central — Returns & Support Controller
 * Phase 12 + Phase 108: backend-authoritative after-sales cases, RMA numbers,
 * timeline updates, 2FA-gated admin mutations and idempotent refund settlement.
 * 100% Brand Safe: Pure ElectroMart Branding Only.
 */

(function () {
  'use strict';

  const AUTH_STORAGE_KEY = 'electromart_auth_v1';
  const ADMIN_2FA_STORAGE_KEY = 'electromart_admin_2fa_session_v1';
  const FALLBACK_STATUSES = [
    'requested',
    'approved',
    'rejected',
    'pickup_scheduled',
    'in_transit',
    'received',
    'refund_pending',
    'refunded',
    'exchange_processing',
    'exchange_shipped',
    'exchange_completed',
    'closed'
  ];
  const STATUS_LABELS = {
    requested: 'Requested',
    approved: 'Approved',
    rejected: 'Rejected',
    pickup_scheduled: 'Pickup scheduled',
    in_transit: 'In transit',
    received: 'Received',
    refund_pending: 'Refund pending',
    refunded: 'Refunded',
    exchange_processing: 'Exchange processing',
    exchange_shipped: 'Exchange shipped',
    exchange_completed: 'Exchange completed',
    closed: 'Closed'
  };
  const TYPE_LABELS = {
    return: 'Return',
    refund: 'Refund',
    exchange: 'Replacement',
    warranty: 'Warranty'
  };

  let cases = [];
  let filteredCases = [];
  let lockedNoticeShown = false;

  function formatCurrency(value) {
    if (window.EMCurrency && typeof window.EMCurrency.format === "function") {
      return window.EMCurrency.format(Number(value) || 0, { maximumFractionDigits: 0 });
    }
    if (window.EM_ADMIN && typeof window.EM_ADMIN.formatCurrency === "function") {
      return window.EM_ADMIN.formatCurrency(value);
    }
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0
    }).format(Number(value) || 0);
  }

  function apiBaseUrl() {
    if (window.EM_ADMIN && window.EM_ADMIN.API_BASE_URL) {
      return String(window.EM_ADMIN.API_BASE_URL).replace(/\/+$/, '');
    }
    return '/api';
  }

  function readSessionToken() {
    const isRealToken = (value) => {
      const token = String(value || '').trim();
      return Boolean(token) && token !== 'demo_admin_jwt_token';
    };
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && isRealToken(parsed.token)) {
          return String(parsed.token);
        }
      }
    } catch (error) {}
    if (window.EM_ADMIN && typeof window.EM_ADMIN.getSession === 'function') {
      try {
        const session = window.EM_ADMIN.getSession();
        if (session && isRealToken(session.token)) return String(session.token);
      } catch (error) {}
    }
    return '';
  }

  function readAdminMfaSessionHeader() {
    try {
      const raw = localStorage.getItem(ADMIN_2FA_STORAGE_KEY);
      if (!raw) return '';
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'string') return parsed;
      if (parsed && typeof parsed === 'object') {
        return String(parsed.sessionId || parsed.token || parsed.id || '');
      }
    } catch (error) {}
    return '';
  }

  function translate(key, fallback) {
    if (window.EM_ADMIN && typeof window.EM_ADMIN.t === 'function') {
      const value = window.EM_ADMIN.t(key, fallback);
      if (value) return value;
    }
    return fallback || key;
  }

  function notify(message, tone) {
    if (window.EM_ADMIN && typeof window.EM_ADMIN.showToast === 'function') {
      window.EM_ADMIN.showToast(message, tone || 'info');
      return;
    }
    if (tone === 'error') {
      console.error(message);
    } else {
      console.log(message);
    }
  }

  function audit(actionKey, category, entityId, summary) {
    if (window.EM_ADMIN && typeof window.EM_ADMIN.recordAudit === 'function') {
      window.EM_ADMIN.recordAudit(actionKey, category, entityId, summary);
    }
  }

  function formatDate(value) {
    if (window.EM_ADMIN && typeof window.EM_ADMIN.formatDate === 'function') {
      return window.EM_ADMIN.formatDate(value);
    }
    if (!value) return '-';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  }

  function escapeHtml(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function normalizeTypeValue(value) {
    const raw = String(value || '').trim().toLowerCase();
    if (raw === 'replacement' || raw === 'exchange') return 'exchange';
    if (raw === 'refund') return 'refund';
    if (raw === 'return') return 'return';
    if (raw === 'warranty') return 'warranty';
    return raw || 'return';
  }

  function typeMatchesFilter(caseType, filterValue) {
    const rawFilter = String(filterValue || 'all').trim();
    if (!rawFilter || rawFilter.toLowerCase() === 'all') return true;
    return normalizeTypeValue(caseType) === normalizeTypeValue(rawFilter);
  }

  function statusLabel(value) {
    const raw = String(value || '').trim().toLowerCase();
    return STATUS_LABELS[raw] || raw || 'Requested';
  }

  function typeLabel(value) {
    const raw = normalizeTypeValue(value);
    return TYPE_LABELS[raw] || raw;
  }

  function normalizeCase(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const items = Array.isArray(source.items) ? source.items : [];
    const firstItem = items[0] || {};
    const itemTitle = source.item ||
      source.productTitle ||
      firstItem.title ||
      firstItem.name ||
      source.productName ||
      'Order item';
    const rawStatus = String(source.status || 'requested').trim().toLowerCase();
    const rawType = normalizeTypeValue(source.type);
    return {
      id: String(source.id || '').trim(),
      rmaNumber: String(source.rmaNumber || source.rma || '').trim(),
      orderId: String(source.orderId || '').trim(),
      customer: String(source.customerName || source.customer || source.customerEmail || 'Customer').trim(),
      customerEmail: String(source.customerEmail || '').trim(),
      item: String(itemTitle).trim(),
      reason: String(source.reasonLabel || source.reason || '').trim(),
      reasonCode: String(source.reason || '').trim().toLowerCase(),
      type: rawType,
      typeLabel: String(source.typeLabel || typeLabel(rawType)).trim(),
      resolution: String(source.resolution || '').trim().toLowerCase(),
      resolutionLabel: String(source.resolutionLabel || '').trim(),
      refundDestination: String(source.refundDestination || '').trim().toLowerCase(),
      refundDestinationLabel: String(source.refundDestinationLabel || '').trim(),
      amount: Number(
        source.refundAmount !== undefined && source.refundAmount !== null
          ? source.refundAmount
          : (source.amount !== undefined ? source.amount : 0)
      ) || 0,
      status: rawStatus,
      statusLabel: String(source.statusLabel || statusLabel(rawStatus)).trim(),
      statusOptions: Array.isArray(source.statusOptions) && source.statusOptions.length
        ? source.statusOptions.map((entry) => String(entry || '').trim().toLowerCase()).filter(Boolean)
        : FALLBACK_STATUSES.slice(),
      timeline: Array.isArray(source.timeline) ? source.timeline : [],
      final: source.final === true,
      createdAt: source.createdAt || '',
      updatedAt: source.updatedAt || '',
      pickupSlot: source.pickupSlot || '',
      pickupAddress: source.pickupAddress || null
    };
  }

  function isSeededDemoAccountMessage(message) {
    return /seeded demo account is disabled/i.test(String(message || ''));
  }

  function showLockedNotice(message) {
    const raw = String(message || '').trim();
    if (isSeededDemoAccountMessage(raw)) {
      // Legacy seeded demo identities are rejected by the backend, but an
      // active admin session must never see that internal diagnostic as a red
      // warning banner on the After-Sales desk.
      lockedNoticeShown = false;
      return;
    }
    const text = raw || translate('p108_admin_2fa_required', 'Seller Central two-factor verification is required. Sign in again with your 6-digit code.');
    notify(text, 'error');
    lockedNoticeShown = true;
  }

  async function apiRequest(path, options) {
    const opts = options || {};
    const token = readSessionToken();
    const headers = { Accept: 'application/json' };
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const mfaHeader = readAdminMfaSessionHeader();
    if (mfaHeader) {
      headers['X-Admin-2FA-Session'] = mfaHeader;
    }
    const response = await window.fetch(`${apiBaseUrl()}${path}`, {
      method: opts.method || 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store'
    });
    let payload = null;
    try {
      payload = await response.json();
    } catch (error) {
      payload = null;
    }
    return { ok: response.ok, status: response.status, payload: payload || {} };
  }

  function isAuthLocked(result) {
    const code = result && result.payload ? result.payload.code : '';
    return result && (result.status === 401 ||
      result.status === 403 ||
      code === 'ADMIN_2FA_SESSION_REQUIRED' ||
      code === 'ADMIN_ACCESS_REQUIRED');
  }

  async function loadCases() {
    if (!readSessionToken()) {
      showLockedNotice();
      return cases;
    }
    const result = await apiRequest('/admin/after-sales', { method: 'GET' });
    if (!result.ok) {
      if (isAuthLocked(result)) {
        showLockedNotice(result.payload && result.payload.message);
        return cases;
      }
      throw new Error((result.payload && result.payload.message) || 'Unable to load after-sales cases.');
    }
    lockedNoticeShown = false;
    const list = Array.isArray(result.payload.cases) ? result.payload.cases : [];
    cases = list.map(normalizeCase);
    return cases;
  }

  async function refreshCases(options) {
    const opts = options || {};
    try {
      await loadCases();
      applyFilters();
      if (opts.toast) {
        notify(translate('p108_admin_refreshed', 'Claims refreshed.'), 'success');
      }
    } catch (error) {
      notify(error && error.message ? error.message : 'Unable to load after-sales cases.', 'error');
      applyFilters();
    }
  }

  function initClaimsPage() {
    if (!window.EM_ADMIN) return;
    window.EM_ADMIN.renderTopbar('after-sales');
    setupEventListeners();
    refreshCases();
    loadSupportTickets();
    loadAdminAlerts();
  }

  function updateKpis() {
    const total = cases.length;
    const pending = cases.filter((item) => item.status === 'requested' || item.status === 'pending').length;
    const approved = cases.filter((item) => [
      'approved',
      'pickup_scheduled',
      'in_transit',
      'received',
      'exchange_processing',
      'exchange_shipped'
    ].includes(item.status)).length;
    const refundedSum = cases
      .filter((item) => item.status === 'refunded')
      .reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

    const elTotal = document.getElementById('kpiTotalClaims');
    const elPending = document.getElementById('kpiPendingClaimsCount');
    const elApproved = document.getElementById('kpiApprovedClaims');
    const elRefunds = document.getElementById('kpiTotalRefunds');

    if (elTotal) elTotal.textContent = String(total);
    if (elPending) elPending.textContent = String(pending);
    if (elApproved) elApproved.textContent = String(approved);
    if (elRefunds) elRefunds.textContent = formatCurrency(refundedSum);
  }

  function applyFilters() {
    const searchInput = document.getElementById('claimsSearchInput');
    const typeFilter = document.getElementById('claimTypeFilter');
    const statusFilter = document.getElementById('claimStatusFilter');

    const q = (searchInput ? searchInput.value : '').toLowerCase().trim();
    const typeVal = typeFilter ? typeFilter.value : 'all';
    const statusVal = statusFilter ? String(statusFilter.value || 'all').toLowerCase() : 'all';

    filteredCases = cases.filter((item) => {
      if (!typeMatchesFilter(item.type, typeVal)) return false;
      if (statusVal !== 'all' && item.status !== statusVal) return false;
      if (q) {
        const haystack = [
          item.id,
          item.rmaNumber,
          item.orderId,
          item.customer,
          item.customerEmail,
          item.item,
          item.reason
        ].join(' ').toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    updateKpis();
    renderClaimsTable();
  }

  function renderClaimsTable() {
    const tbody = document.getElementById('claimsTableBody');
    const countMeta = document.getElementById('claimsCountMeta');
    if (!tbody) return;

    if (countMeta) {
      countMeta.textContent = `Showing ${filteredCases.length} of ${cases.length} claims`;
    }

    if (filteredCases.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align: center; padding: 36px 16px;">
            <p style="margin: 0; font-size: 1.1rem; color: var(--subtle);">No after-sales claims match your filter criteria.</p>
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = filteredCases.map((item) => {
      const status = String(item.status || 'requested').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'requested';
      const rma = item.rmaNumber ? `<br /><small style="color: var(--subtle);">${escapeHtml(item.rmaNumber)}</small>` : '';
      const resolutionMeta = item.refundDestinationLabel
        ? `<br /><small style="color: var(--subtle);">${escapeHtml(item.resolutionLabel || item.resolution || '')} · ${escapeHtml(item.refundDestinationLabel)}</small>`
        : '';
      return `
        <tr>
          <td><strong>${escapeHtml(item.id)}</strong>${rma}</td>
          <td><a href="admin-orders.html?search=${encodeURIComponent(item.orderId)}" style="color: var(--link); text-decoration: none; font-weight: 600;">${escapeHtml(item.orderId)}</a></td>
          <td><strong>${escapeHtml(item.customer)}</strong></td>
          <td>
            <strong>${escapeHtml(item.item)}</strong><br />
            <small style="color: var(--subtle);">${escapeHtml(item.reason)}</small>
          </td>
          <td><span style="font-weight: 600;">${escapeHtml(item.typeLabel || item.type)}</span>${resolutionMeta}</td>
          <td><strong>${formatCurrency(item.amount)}</strong></td>
          <td><span class="status-pill ${escapeHtml(status)}">${escapeHtml(item.statusLabel || item.status)}</span></td>
          <td>
            <button type="button" class="amz-btn-secondary resolve-btn" data-cid="${escapeHtml(item.id)}" style="padding: 4px 10px; font-size: 0.78rem;">
              <span>⚖️ Resolve</span>
            </button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('.resolve-btn').forEach((btn) => {
      btn.addEventListener('click', () => openResolveModal(btn.dataset.cid));
    });
  }

  function populateStatusOptions(selectEl, item) {
    if (!selectEl) return;
    const options = (item && item.statusOptions && item.statusOptions.length
      ? item.statusOptions
      : FALLBACK_STATUSES).slice();
    if (item && item.status && !options.includes(item.status)) {
      options.unshift(item.status);
    }
    selectEl.innerHTML = '';
    options.forEach((statusValue) => {
      const option = document.createElement('option');
      option.value = statusValue;
      option.textContent = statusLabel(statusValue);
      selectEl.appendChild(option);
    });
    if (item && item.status) {
      selectEl.value = item.status;
    }
  }

  function openResolveModal(claimId) {
    const item = cases.find((entry) => entry.id === claimId);
    if (!item) return;

    const modal = document.getElementById('processClaimModal');
    const hiddenId = document.getElementById('modalClaimId');
    const display = document.getElementById('modalClaimDisplay');
    const refundAmount = document.getElementById('modalClaimRefundAmount');
    const actionSelect = document.getElementById('modalClaimAction');
    const destinationSelect = document.getElementById('modalClaimRefundDestination');
    const notes = document.getElementById('modalClaimNotes');
    const meta = document.getElementById('modalClaimMeta');

    if (hiddenId) hiddenId.value = item.id;
    if (display) {
      display.value = `${item.rmaNumber || item.id} (${item.orderId}) — ${item.customer} — ${item.item}`;
    }
    if (refundAmount) refundAmount.value = item.amount;
    if (destinationSelect) {
      destinationSelect.value = item.refundDestination || 'wallet';
    }
    if (notes) {
      notes.value = '';
    }
    populateStatusOptions(actionSelect, item);
    if (meta) {
      const timeline = Array.isArray(item.timeline) ? item.timeline : [];
      const latest = timeline.length ? timeline[timeline.length - 1] : null;
      const parts = [
        `${translate('p108_rma_label', 'RMA Number')}: ${item.rmaNumber || '-'}`,
        `${translate('p108_timeline_label', 'Case Timeline')}: ${timeline.length}`,
        latest ? `${latest.label || latest.status || 'Update'}${latest.createdAt ? ` (${formatDate(latest.createdAt)})` : ''}` : ''
      ].filter(Boolean);
      meta.textContent = parts.join(' · ');
    }

    if (modal) modal.hidden = false;
  }

  async function saveResolution() {
    const hiddenId = document.getElementById('modalClaimId');
    const actionSelect = document.getElementById('modalClaimAction');
    const destinationSelect = document.getElementById('modalClaimRefundDestination');
    const refundAmount = document.getElementById('modalClaimRefundAmount');
    const notes = document.getElementById('modalClaimNotes');
    const saveBtn = document.getElementById('saveClaimModalBtn');

    const cid = hiddenId ? hiddenId.value : '';
    if (!cid) return;

    const current = cases.find((entry) => entry.id === cid);
    const newStatus = actionSelect ? String(actionSelect.value || '').trim() : 'approved';
    const amount = Number(refundAmount ? refundAmount.value : (current ? current.amount : 0));
    const destination = destinationSelect ? destinationSelect.value : (current ? current.refundDestination : 'wallet');
    const noteText = notes ? notes.value.trim() : '';

    if (saveBtn) saveBtn.disabled = true;
    try {
      const result = await apiRequest(`/admin/after-sales/${encodeURIComponent(cid)}`, {
        method: 'PATCH',
        body: {
          status: newStatus,
          refundDestination: destination,
          refundAmount: Number.isFinite(amount) ? amount : undefined,
          adminNote: noteText,
          resolutionNote: noteText,
          note: noteText
        }
      });

      if (!result.ok) {
        if (isAuthLocked(result)) {
          showLockedNotice(result.payload && result.payload.message);
          return;
        }
        notify((result.payload && result.payload.message) || 'Unable to update after-sales case.', 'error');
        return;
      }

      const updated = result.payload && result.payload.caseItem
        ? normalizeCase(result.payload.caseItem)
        : null;
      const appliedStatus = updated ? updated.statusLabel : statusLabel(newStatus);
      const settlement = result.payload && result.payload.refundSettlement;
      const settlementNote = settlement && settlement.duplicate
        ? ' (already settled — idempotent retry)'
        : '';
      audit(
        'CLAIM_RESOLUTION',
        'refund',
        cid,
        `Case updated to ${newStatus}. Amount: ₹${Number.isFinite(amount) ? amount : 0}. Destination: ${destination}. Note: ${noteText}`
      );
      notify(`Claim ${cid} resolved as ${String(appliedStatus || newStatus).toUpperCase()}${settlementNote}`, 'success');

      closeResolveModal();
      await refreshCases();
    } catch (error) {
      notify(error && error.message ? error.message : 'Unable to update after-sales case.', 'error');
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async function createCase() {
    const orderInput = document.getElementById('newClaimOrderId');
    const typeSelect = document.getElementById('newClaimType');
    const reasonSelect = document.getElementById('newClaimReason');
    const destinationSelect = document.getElementById('newClaimRefundDestination');
    const amountInput = document.getElementById('newClaimRefundAmount');
    const noteInput = document.getElementById('newClaimNotes');
    const saveBtn = document.getElementById('saveCreateClaimModalBtn');

    const orderId = orderInput ? String(orderInput.value || '').trim() : '';
    if (!orderId) {
      notify('Order ID is required to open an after-sales case.', 'error');
      return;
    }
    const type = typeSelect ? typeSelect.value : 'return';
    const resolution = type === 'exchange' ? 'replacement' : (type === 'refund' ? 'refund' : 'return');
    const reason = reasonSelect ? reasonSelect.value : 'other';
    const refundDestination = destinationSelect ? destinationSelect.value : 'wallet';
    const amount = Number(amountInput ? amountInput.value : 0);
    const note = noteInput ? String(noteInput.value || '').trim() : '';

    if (saveBtn) saveBtn.disabled = true;
    try {
      const result = await apiRequest('/admin/after-sales', {
        method: 'POST',
        body: {
          orderId,
          type,
          resolution,
          refundDestination,
          reason,
          refundAmount: Number.isFinite(amount) && amount > 0 ? amount : undefined,
          note,
          adminNote: note
        }
      });
      if (!result.ok) {
        if (isAuthLocked(result)) {
          showLockedNotice(result.payload && result.payload.message);
          return;
        }
        notify((result.payload && result.payload.message) || 'Unable to create after-sales case.', 'error');
        return;
      }
      const created = result.payload && result.payload.caseItem ? result.payload.caseItem : {};
      audit(
        'CLAIM_CREATED',
        'after_sales',
        created.id || orderId,
        `Created ${type} case for order ${orderId}. RMA: ${created.rmaNumber || ''}`
      );
      notify(`Case created successfully${created.rmaNumber ? ` (${created.rmaNumber})` : ''}.`, 'success');
      closeCreateModal();
      await refreshCases();
    } catch (error) {
      notify(error && error.message ? error.message : 'Unable to create after-sales case.', 'error');
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  function closeResolveModal() {
    const modal = document.getElementById('processClaimModal');
    if (modal) modal.hidden = true;
  }

  function closeCreateModal() {
    const modal = document.getElementById('createClaimModal');
    if (modal) modal.hidden = true;
  }

  /* ------------------------------------------------------------------
     Phase 111 — Support Helpdesk Triage / SLA + Alert Management
     ------------------------------------------------------------------ */
  let supportTickets = [];
  let adminAlertState = { summary: {}, priceAlerts: [], backInStock: [], history: [] };

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function supportSlaLabel(sla) {
    const state = sla && sla.state ? String(sla.state) : 'on_track';
    if (state === 'breached') return translate('p111_sla_breached', 'SLA breached');
    if (state === 'due_soon') return translate('p111_sla_due_soon', 'SLA due soon');
    if (state === 'met') return translate('p111_sla_met', 'SLA met');
    return translate('p111_sla_on_track', 'On track');
  }

  function supportStatusText(status) {
    const value = String(status || 'open');
    return translate('p111_status_' + value, value.replace(/_/g, ' '));
  }

  async function loadSupportTickets() {
    const body = document.getElementById('supportTicketsTableBody');
    if (!readSessionToken()) {
      showLockedNotice();
      return;
    }
    const params = [];
    const status = document.getElementById('supportStatusFilter');
    const priority = document.getElementById('supportPriorityFilter');
    const search = document.getElementById('supportSearchInput');
    if (status && status.value && status.value !== 'all') params.push('status=' + encodeURIComponent(status.value));
    if (priority && priority.value && priority.value !== 'all') params.push('priority=' + encodeURIComponent(priority.value));
    if (search && search.value.trim()) params.push('search=' + encodeURIComponent(search.value.trim()));
    const query = params.length ? '?' + params.join('&') : '';
    try {
      const result = await apiRequest('/admin/support/tickets' + query, { method: 'GET' });
      if (!result.ok) {
        if (isAuthLocked(result)) {
          showLockedNotice(result.payload && result.payload.message);
          return;
        }
        notify((result.payload && result.payload.message) || 'Unable to load support tickets.', 'error');
        return;
      }
      supportTickets = Array.isArray(result.payload.tickets) ? result.payload.tickets : [];
      const summary = result.payload.summary || {};
      setText(
        'supportAdminSummary',
        `${translate('p111_helpdesk_summary_total', 'Total')}: ${Number(summary.total || supportTickets.length)} · ` +
        `${translate('p111_helpdesk_summary_open', 'Open cases')}: ${Number(summary.open || 0)} · ` +
        `${translate('p111_helpdesk_summary_sla', 'SLA breached')}: ${Number(summary.slaBreached || 0)}`
      );
      renderSupportTable();
    } catch (error) {
      notify(error && error.message ? error.message : 'Unable to load support tickets.', 'error');
    }
  }

  function renderSupportTable() {
    const tbody = document.getElementById('supportTicketsTableBody');
    if (!tbody) return;
    if (!supportTickets.length) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--subtle);">${escapeHtml(translate('p111_helpdesk_empty_admin', 'No support tickets match the current filters.'))}</td></tr>`;
      return;
    }
    tbody.innerHTML = supportTickets.map((ticket) => {
      const customer = [ticket.customerName || ticket.userName || 'Customer', ticket.customerEmail || ticket.email || ''].filter(Boolean).join(' · ');
      const orderLine = ticket.orderId ? `<div style="font-size:0.78rem;color:var(--subtle);">#${escapeHtml(ticket.orderId)}</div>` : '';
      const priority = String(ticket.priority || 'normal');
      return `<tr data-ticket-row="${escapeHtml(ticket.id)}">
        <td><strong>#${escapeHtml(ticket.ticketNumber || ticket.id)}</strong><div style="font-size:0.78rem;color:var(--subtle);">${escapeHtml(formatDate(ticket.createdAt))}</div></td>
        <td>${escapeHtml(customer)}${orderLine}</td>
        <td>${escapeHtml(ticket.subject || '')}<div style="font-size:0.78rem;color:var(--subtle);">${escapeHtml(ticket.categoryLabel || ticket.category || '')}</div></td>
        <td><span class="amz-badge amz-badge-${priority === 'urgent' || priority === 'high' ? 'danger' : 'info'}">${escapeHtml(ticket.priorityLabel || priority)}</span></td>
        <td>${escapeHtml(supportSlaLabel(ticket.sla))}<div style="font-size:0.78rem;color:var(--subtle);">${escapeHtml(formatDate(ticket.sla && ticket.sla.resolutionDueAt))}</div></td>
        <td>${escapeHtml(ticket.statusLabel || supportStatusText(ticket.status))}</td>
        <td><button type="button" class="amz-btn-secondary" data-triage-ticket="${escapeHtml(ticket.id)}">${escapeHtml(translate('p111_triage_action', 'Triage'))}</button></td>
      </tr>`;
    }).join('');
  }

  function openSupportTriageModal(ticketId) {
    const ticket = supportTickets.find((item) => String(item.id) === String(ticketId));
    const modal = document.getElementById('supportTriageModal');
    if (!ticket || !modal) return;
    const setValue = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.value = value === undefined || value === null ? '' : String(value);
    };
    setValue('supportTriageTicketId', ticket.id);
    setValue('supportTriageTicketDisplay', `#${ticket.ticketNumber || ticket.id} · ${ticket.subject || ''}`);
    setText('supportTriageTicketSla', `${supportSlaLabel(ticket.sla)} · ${formatDate(ticket.sla && ticket.sla.resolutionDueAt)}`);
    setValue('supportTriageStatus', ticket.status || 'open');
    setValue('supportTriagePriority', ticket.priority || 'normal');
    setValue('supportTriageAssignInput', ticket.assignedTo || '');
    setValue('supportTriageNoteInput', '');
    setValue('supportTriageReplyInput', '');
    modal.hidden = false;
  }

  function closeSupportTriageModal() {
    const modal = document.getElementById('supportTriageModal');
    if (modal) modal.hidden = true;
  }

  async function saveSupportTriage() {
    const id = (document.getElementById('supportTriageTicketId') || {}).value || '';
    if (!id) return;
    const body = {
      status: (document.getElementById('supportTriageStatus') || {}).value || 'open',
      priority: (document.getElementById('supportTriagePriority') || {}).value || 'normal',
      assignedTo: ((document.getElementById('supportTriageAssignInput') || {}).value || '').trim()
    };
    const note = ((document.getElementById('supportTriageNoteInput') || {}).value || '').trim();
    if (note) body.note = note;
    const result = await apiRequest(`/admin/support/tickets/${encodeURIComponent(id)}`, { method: 'PATCH', body });
    if (!result.ok) {
      notify((result.payload && result.payload.message) || 'Unable to update support ticket.', 'error');
      return;
    }
    notify(translate('p111_triage_saved', 'Support ticket updated.'), 'success');
    closeSupportTriageModal();
    await loadSupportTickets();
  }

  async function sendSupportReply() {
    const id = (document.getElementById('supportTriageTicketId') || {}).value || '';
    if (!id) return;
    const message = ((document.getElementById('supportTriageReplyInput') || {}).value || '').trim();
    if (!message) {
      notify(translate('p111_reply_required', 'Please write a reply before sending.'), 'error');
      return;
    }
    const body = {
      message,
      status: (document.getElementById('supportTriageStatus') || {}).value || 'in_progress',
      priority: (document.getElementById('supportTriagePriority') || {}).value || 'normal'
    };
    const result = await apiRequest(`/admin/support/tickets/${encodeURIComponent(id)}/reply`, { method: 'POST', body });
    if (!result.ok) {
      notify((result.payload && result.payload.message) || 'Unable to send reply.', 'error');
      return;
    }
    notify(translate('p111_reply_sent', 'Support reply sent.'), 'success');
    closeSupportTriageModal();
    await loadSupportTickets();
  }

  async function loadAdminAlerts() {
    const priceBody = document.getElementById('adminPriceAlertsTableBody');
    const stockBody = document.getElementById('adminBackInStockTableBody');
    const historyBody = document.getElementById('adminAlertHistoryTableBody');
    if (!priceBody && !stockBody && !historyBody) return;
    if (!readSessionToken()) {
      showLockedNotice();
      return;
    }
    const result = await apiRequest('/admin/alerts', { method: 'GET' });
    if (!result.ok) {
      if (isAuthLocked(result)) {
        showLockedNotice(result.payload && result.payload.message);
        return;
      }
      notify((result.payload && result.payload.message) || 'Unable to load alerts.', 'error');
      return;
    }
    adminAlertState = {
      summary: result.payload.summary || {},
      priceAlerts: Array.isArray(result.payload.priceAlerts) ? result.payload.priceAlerts : [],
      backInStock: Array.isArray(result.payload.backInStock) ? result.payload.backInStock : [],
      history: Array.isArray(result.payload.history) ? result.payload.history : []
    };
    const summary = adminAlertState.summary;
    setText(
      'adminAlertsSummary',
      `${translate('p111_alerts_active_price', 'Active price alerts')}: ${Number(summary.activePriceAlerts || 0)} · ` +
      `${translate('p111_alerts_back_in_stock', 'Back-in-stock')}: ${Number(summary.backInStock || 0)} · ` +
      `${translate('p111_alerts_unread', 'Unread notifications')}: ${Number(summary.unreadNotifications || 0)}`
    );
    renderAdminAlerts();
  }

  function renderAdminAlerts() {
    const priceBody = document.getElementById('adminPriceAlertsTableBody');
    if (priceBody) {
      if (!adminAlertState.priceAlerts.length) {
        priceBody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:18px;color:var(--subtle);">${escapeHtml(translate('p111_no_price_alerts', 'No price-drop subscriptions yet.'))}</td></tr>`;
      } else {
        priceBody.innerHTML = adminAlertState.priceAlerts.map((alert) => {
          const product = alert.product || {};
          const subscriber = [alert.email || 'Subscriber', alert.userId || ''].filter(Boolean).join(' · ');
          const target = alert.targetPrice ? formatCurrency(alert.targetPrice) : translate('p111_any_price_drop', 'Any price drop');
          const active = alert.status === 'active';
          return `<tr>
            <td>${escapeHtml(product.name || alert.productId)}</td>
            <td>${escapeHtml(formatCurrency(product.price || alert.currentPriceAtSubscribe || 0))}</td>
            <td>${escapeHtml(target)}</td>
            <td>${escapeHtml(subscriber)}</td>
            <td>${escapeHtml(translate('p111_alert_status_' + (alert.status || 'active'), alert.status || 'active'))}</td>
            <td>
              <button type="button" class="amz-btn-secondary" data-price-alert-toggle="${escapeHtml(alert.id)}" data-next-status="${active ? 'paused' : 'active'}">${escapeHtml(active ? translate('p111_pause', 'Pause') : translate('p111_resume', 'Resume'))}</button>
              <button type="button" class="amz-btn-secondary" data-price-alert-cancel="${escapeHtml(alert.id)}">${escapeHtml(translate('p111_cancel', 'Cancel'))}</button>
            </td>
          </tr>`;
        }).join('');
      }
    }
    const stockBody = document.getElementById('adminBackInStockTableBody');
    if (stockBody) {
      if (!adminAlertState.backInStock.length) {
        stockBody.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:18px;color:var(--subtle);">${escapeHtml(translate('p111_no_back_in_stock', 'No back-in-stock subscriptions yet.'))}</td></tr>`;
      } else {
        stockBody.innerHTML = adminAlertState.backInStock.map((request) => {
          const product = request.product || {};
          const subscriber = [request.email || 'Subscriber', request.userId || ''].filter(Boolean).join(' · ');
          const canNotify = Number(request.currentStock || product.stock || 0) > 0 && request.status !== 'closed' && request.status !== 'unsubscribed';
          const canClose = request.status !== 'closed' && request.status !== 'unsubscribed';
          return `<tr>
            <td>${escapeHtml(product.name || request.productId)}</td>
            <td>${escapeHtml(subscriber)}</td>
            <td>${escapeHtml(request.status || 'open')}</td>
            <td>
              <button type="button" class="amz-btn-secondary" data-back-in-stock-notify="${escapeHtml(request.productId)}" ${canNotify ? '' : 'disabled'}>${escapeHtml(translate('p111_notify_shoppers', 'Notify Shoppers'))}</button>
              <button type="button" class="amz-btn-secondary" data-back-in-stock-close="${escapeHtml(request.id)}" ${canClose ? '' : 'disabled'}>${escapeHtml(translate('p111_mark_closed', 'Mark Closed'))}</button>
            </td>
          </tr>`;
        }).join('');
      }
    }
    const historyBody = document.getElementById('adminAlertHistoryTableBody');
    if (historyBody) {
      if (!adminAlertState.history.length) {
        historyBody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:18px;color:var(--subtle);">${escapeHtml(translate('p111_no_notification_history', 'No alert notifications sent yet.'))}</td></tr>`;
      } else {
        historyBody.innerHTML = adminAlertState.history.map((item) => `<tr>
          <td>${escapeHtml(item.alertType === 'back_in_stock' ? translate('p111_alert_type_back_in_stock', 'Back in stock') : translate('p111_alert_type_price_drop', 'Price drop'))}</td>
          <td>${escapeHtml(item.productName || (item.product && item.product.name) || item.productId || '')}</td>
          <td>${escapeHtml(item.message || item.note || '')}</td>
          <td>${escapeHtml(formatDate(item.sentAt || item.createdAt))}</td>
          <td>${item.read === true ? escapeHtml(translate('p111_read', 'Read')) : escapeHtml(translate('p111_unread', 'Unread'))}</td>
        </tr>`).join('');
      }
    }
  }

  async function runPriceDropAlertCheck() {
    const result = await apiRequest('/admin/alerts/price-drop/run', { method: 'POST', body: {} });
    if (!result.ok) {
      notify((result.payload && result.payload.message) || 'Unable to run price-drop check.', 'error');
      return;
    }
    notify((result.payload && result.payload.message) || translate('p111_price_check_done', 'Price-drop check complete.'), 'success');
    await loadAdminAlerts();
  }

  async function updatePriceAlertStatus(alertId, status) {
    const result = await apiRequest(`/admin/alerts/price-drop/${encodeURIComponent(alertId)}`, { method: 'PATCH', body: { status } });
    if (!result.ok) {
      notify((result.payload && result.payload.message) || 'Unable to update price alert.', 'error');
      return;
    }
    notify(translate('p111_price_alert_updated', 'Price alert updated.'), 'success');
    await loadAdminAlerts();
  }

  async function cancelPriceAlert(alertId) {
    const result = await apiRequest(`/admin/alerts/price-drop/${encodeURIComponent(alertId)}`, { method: 'DELETE' });
    if (!result.ok) {
      notify((result.payload && result.payload.message) || 'Unable to cancel price alert.', 'error');
      return;
    }
    notify(translate('p111_price_alert_cancelled', 'Price alert cancelled.'), 'success');
    await loadAdminAlerts();
  }

  async function closeBackInStockRequest(requestId) {
    const result = await apiRequest(`/admin/alerts/back-in-stock/${encodeURIComponent(requestId)}/status`, { method: 'PATCH', body: { status: 'closed' } });
    if (!result.ok) {
      notify((result.payload && result.payload.message) || 'Unable to update back-in-stock subscription.', 'error');
      return;
    }
    notify(translate('p111_back_in_stock_closed', 'Back-in-stock subscription closed.'), 'success');
    await loadAdminAlerts();
  }

  async function notifyBackInStock(productId) {
    const result = await apiRequest(`/admin/alerts/back-in-stock/${encodeURIComponent(productId)}/notify`, { method: 'POST', body: {} });
    if (!result.ok) {
      notify((result.payload && result.payload.message) || 'Unable to notify shoppers.', 'error');
      return;
    }
    notify((result.payload && result.payload.message) || translate('p111_notify_sent', 'Back-in-stock notifications dispatched.'), 'success');
    await loadAdminAlerts();
  }

  function setupPhase111Listeners() {
    const refreshSupportBtn = document.getElementById('refreshSupportBtn');
    const supportSearchInput = document.getElementById('supportSearchInput');
    const supportStatusFilter = document.getElementById('supportStatusFilter');
    const supportPriorityFilter = document.getElementById('supportPriorityFilter');
    if (refreshSupportBtn) refreshSupportBtn.addEventListener('click', loadSupportTickets);
    if (supportSearchInput) supportSearchInput.addEventListener('input', loadSupportTickets);
    if (supportStatusFilter) supportStatusFilter.addEventListener('change', loadSupportTickets);
    if (supportPriorityFilter) supportPriorityFilter.addEventListener('change', loadSupportTickets);

    const ticketsBody = document.getElementById('supportTicketsTableBody');
    if (ticketsBody) {
      ticketsBody.addEventListener('click', (event) => {
        const button = event.target && event.target.closest ? event.target.closest('[data-triage-ticket]') : null;
        if (button) openSupportTriageModal(button.getAttribute('data-triage-ticket'));
      });
    }
    const closeTriageBtn = document.getElementById('closeSupportTriageBtn');
    const cancelTriageBtn = document.getElementById('cancelSupportTriageBtn');
    const saveTriageBtn = document.getElementById('saveSupportTriageBtn');
    const sendReplyBtn = document.getElementById('sendSupportReplyBtn');
    if (closeTriageBtn) closeTriageBtn.addEventListener('click', closeSupportTriageModal);
    if (cancelTriageBtn) cancelTriageBtn.addEventListener('click', closeSupportTriageModal);
    if (saveTriageBtn) saveTriageBtn.addEventListener('click', saveSupportTriage);
    if (sendReplyBtn) sendReplyBtn.addEventListener('click', sendSupportReply);

    const refreshAlertsBtn = document.getElementById('refreshAlertsBtn');
    const runPriceDropBtn = document.getElementById('runPriceDropCheckBtn');
    if (refreshAlertsBtn) refreshAlertsBtn.addEventListener('click', loadAdminAlerts);
    if (runPriceDropBtn) runPriceDropBtn.addEventListener('click', runPriceDropAlertCheck);

    const priceBody = document.getElementById('adminPriceAlertsTableBody');
    if (priceBody) {
      priceBody.addEventListener('click', (event) => {
        const toggle = event.target && event.target.closest ? event.target.closest('[data-price-alert-toggle]') : null;
        const cancel = event.target && event.target.closest ? event.target.closest('[data-price-alert-cancel]') : null;
        if (toggle) updatePriceAlertStatus(toggle.getAttribute('data-price-alert-toggle'), toggle.getAttribute('data-next-status'));
        if (cancel) cancelPriceAlert(cancel.getAttribute('data-price-alert-cancel'));
      });
    }
    const stockBody = document.getElementById('adminBackInStockTableBody');
    if (stockBody) {
      stockBody.addEventListener('click', (event) => {
        const notifyBtn = event.target && event.target.closest ? event.target.closest('[data-back-in-stock-notify]') : null;
        const closeBtn = event.target && event.target.closest ? event.target.closest('[data-back-in-stock-close]') : null;
        if (notifyBtn && !notifyBtn.disabled) notifyBackInStock(notifyBtn.getAttribute('data-back-in-stock-notify'));
        if (closeBtn && !closeBtn.disabled) closeBackInStockRequest(closeBtn.getAttribute('data-back-in-stock-close'));
      });
    }
  }

  function setupEventListeners() {
    const searchInput = document.getElementById('claimsSearchInput');
    const typeFilter = document.getElementById('claimTypeFilter');
    const statusFilter = document.getElementById('claimStatusFilter');
    const refreshBtn = document.getElementById('refreshClaimsBtn');

    if (searchInput) searchInput.addEventListener('input', applyFilters);
    if (typeFilter) typeFilter.addEventListener('change', applyFilters);
    if (statusFilter) statusFilter.addEventListener('change', applyFilters);

    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => refreshCases({ toast: true }));
    }

    const closeBtn = document.getElementById('closeClaimModalBtn');
    const cancelBtn = document.getElementById('cancelClaimModalBtn');
    const saveBtn = document.getElementById('saveClaimModalBtn');

    if (closeBtn) closeBtn.addEventListener('click', closeResolveModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeResolveModal);
    if (saveBtn) saveBtn.addEventListener('click', saveResolution);

    const openCreateBtn = document.getElementById('openCreateClaimModalBtn');
    const closeCreateBtn = document.getElementById('closeCreateClaimModalBtn');
    const cancelCreateBtn = document.getElementById('cancelCreateClaimModalBtn');
    const saveCreateBtn = document.getElementById('saveCreateClaimModalBtn');

    if (openCreateBtn) {
      openCreateBtn.addEventListener('click', () => {
        const modal = document.getElementById('createClaimModal');
        if (modal) modal.hidden = false;
      });
    }
    if (closeCreateBtn) closeCreateBtn.addEventListener('click', closeCreateModal);
    if (cancelCreateBtn) cancelCreateBtn.addEventListener('click', closeCreateModal);
    if (saveCreateBtn) saveCreateBtn.addEventListener('click', createCase);
    setupPhase111Listeners();
  }

  if (typeof window !== 'undefined') {
    window.EMAfterSales = {
      loadCases,
      refreshCases,
      createCase,
      saveResolution,
      openResolveModal,
      normalizeCase,
      typeMatchesFilter,
      get state() {
        return {
          cases,
          filteredCases,
          lockedNoticeShown
        };
      }
    };
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initClaimsPage);
    } else {
      initClaimsPage();
    }
  }
})();
