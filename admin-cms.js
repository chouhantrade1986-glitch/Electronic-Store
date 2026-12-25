/* ==========================================================================
   ElectroMart Seller Central - Phase 110 Storefront CMS / Website Editor
   --------------------------------------------------------------------------
   Server-backed Website Editor hosted inside admin-settings.html. Admins can
   edit hero banners, announcements, departments, featured blocks and footer
   content with per-language overrides for all 11 Indian languages, then:

     - save draft   PUT  /api/admin/cms/draft
     - preview      GET  /api/admin/cms/preview
     - publish      POST /api/admin/cms/publish
     - roll back    POST /api/admin/cms/rollback
     - history      GET  /api/admin/cms/history

   A 2FA step-up failure (ADMIN_2FA_SESSION_REQUIRED) locks the editor with a
   clear notice and never silently publishes. An offline localStorage draft is
   available when no verified admin session exists.
   ========================================================================== */
(function (global) {
  'use strict';

  var SECTION_ID = 'p110CmsEditorSection';
  var AUTH_STORAGE_KEY = 'electromart_auth_v1';
  var DEMO_TOKEN = 'demo_admin_jwt_token';
  var OFFLINE_DRAFT_KEY = 'electromart_admin_cms_draft_v1';
  var LANGUAGES = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
  var LANGUAGE_LABELS = {
    en: 'English',
    hi: 'हिन्दी',
    ta: 'தமிழ்',
    te: 'తెలుగు',
    kn: 'ಕನ್ನಡ',
    ml: 'മലയാളം',
    bn: 'বাংলা',
    mr: 'मराठी',
    ur: 'اردو',
    pa: 'ਪੰਜਾਬੀ',
    gu: 'ગુજરાતી'
  };
  var LIMITS = {
    heroBanners: 8,
    announcements: 10,
    departments: 18,
    featuredBlocks: 12,
    footerColumns: 6,
    footerLinks: 12
  };
  var TABS = ['hero', 'announcements', 'departments', 'featured', 'footer', 'history'];

  var state = {
    initialized: false,
    loaded: false,
    locked: false,
    offline: false,
    draftVersion: 0,
    publishedVersion: 0,
    draftUpdatedAt: null,
    draftUpdatedByName: '',
    publishedAt: null,
    publishedByName: '',
    hasUnpublishedChanges: false,
    content: null,
    activeLang: 'en',
    activeTab: 'hero',
    dirty: false,
    history: [],
    historyTotal: 0,
    historyLoaded: false,
    historyMessage: '',
    previewOpen: false,
    previewSource: 'local',
    previewContent: null,
    previewVersion: 0
  };

  /* ------------------------------------------------------------------------
     Basic helpers
     ------------------------------------------------------------------------ */
  function byId(id) {
    return global.document ? global.document.getElementById(id) : null;
  }

  function currentLanguage() {
    try {
      return String(
        global.localStorage.getItem('electromart_lang_v1') ||
        global.localStorage.getItem('electromart_lang') ||
        'en'
      ).toLowerCase();
    } catch (error) {
      return 'en';
    }
  }

  function translate(key, fallback) {
    try {
      var dictionaries = [global.EM_TRANSLATIONS, global.TRANSLATIONS];
      var lang = currentLanguage();
      for (var i = 0; i < dictionaries.length; i++) {
        var set = dictionaries[i];
        if (!set) continue;
        if (set[lang] && typeof set[lang][key] === 'string' && set[lang][key]) return set[lang][key];
        if (set.en && typeof set.en[key] === 'string' && set.en[key]) return set.en[key];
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

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function languageLabel(code) {
    return LANGUAGE_LABELS[code] || LANGUAGE_LABELS.en;
  }

  function formatDateTime(value) {
    if (!value) return '-';
    var parsed = new Date(value);
    if (isNaN(parsed.getTime())) return String(value);
    try {
      return parsed.toLocaleString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
      });
    } catch (error) {
      return parsed.toISOString();
    }
  }

  function formatCurrency(value) {
    if (global.EMCurrency && typeof global.EMCurrency.format === 'function') {
      return global.EMCurrency.format(Number(value) || 0, { maximumFractionDigits: 0 });
    }
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(Number(value) || 0);
  }

  function apiBaseUrl() {
    var configured = String(
      (global.__ELECTROMART_CONFIG__ && global.__ELECTROMART_CONFIG__.apiBaseUrl) || '/api'
    ).trim().replace(/\/+$/, '');
    return configured || '/api';
  }

  function readSessionToken() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(AUTH_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.token) {
          var token = String(parsed.token).trim();
          if (token && token !== DEMO_TOKEN && token.indexOf('em_token_') !== 0) return token;
        }
      }
    } catch (error) {}
    try {
      if (global.EM_ADMIN && typeof global.EM_ADMIN.getSession === 'function') {
        var session = global.EM_ADMIN.getSession();
        if (session && session.token) {
          var fallback = String(session.token).trim();
          if (fallback && fallback !== DEMO_TOKEN && fallback.indexOf('em_token_') !== 0) return fallback;
        }
      }
    } catch (error) {}
    return '';
  }

  function isTwoFactorLocked(status, payload) {
    var code = payload && payload.code ? String(payload.code) : '';
    if (code === 'ADMIN_2FA_SESSION_REQUIRED' || code === 'ADMIN_2FA_REQUIRED') return true;
    return status === 403 && !code;
  }

  function notify(message, type) {
    if (global.EM_ADMIN && typeof global.EM_ADMIN.showToast === 'function') {
      global.EM_ADMIN.showToast(message, type || 'info');
    }
  }

  function audit(action, target, summary) {
    if (global.EM_ADMIN && typeof global.EM_ADMIN.recordAudit === 'function') {
      global.EM_ADMIN.recordAudit(action, 'settings', target, summary);
    }
  }

  function apiRequest(path, options) {
    var token = readSessionToken();
    var opts = options || {};
    var headers = { Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    return global.fetch(apiBaseUrl() + path, {
      method: opts.method || 'GET',
      headers: headers,
      cache: 'no-store',
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {})
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (payload) {
        return { response: response, payload: payload && typeof payload === 'object' ? payload : {} };
      });
    });
  }

  /* ------------------------------------------------------------------------
     Content schema defaults + normalization
     ------------------------------------------------------------------------ */
  function makeTranslations(fields) {
    var result = {};
    LANGUAGES.forEach(function (lang) {
      var entry = {};
      fields.forEach(function (field) { entry[field] = ''; });
      result[lang] = entry;
    });
    return result;
  }

  function sameTranslations(fields) {
    var result = {};
    LANGUAGES.forEach(function (lang) {
      result[lang] = Object.assign({}, fields);
    });
    return result;
  }

  function normalizeTranslations(raw, fields) {
    var source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    var fallback = {};
    fields.forEach(function (field) {
      var value = source.en && typeof source.en[field] === 'string' ? source.en[field].trim() : '';
      if (!value) {
        for (var i = 0; i < LANGUAGES.length; i++) {
          var candidate = source[LANGUAGES[i]] && typeof source[LANGUAGES[i]][field] === 'string'
            ? source[LANGUAGES[i]][field].trim()
            : '';
          if (candidate) { value = candidate; break; }
        }
      }
      fallback[field] = value;
    });
    var result = {};
    LANGUAGES.forEach(function (lang) {
      var langSource = source[lang] && typeof source[lang] === 'object' ? source[lang] : {};
      var entry = {};
      fields.forEach(function (field) {
        var value = typeof langSource[field] === 'string' && langSource[field].trim()
          ? langSource[field]
          : fallback[field];
        entry[field] = String(value || '').slice(0, field === 'subtitle' || field === 'text' ? 600 : 180);
      });
      result[lang] = entry;
    });
    return result;
  }

  function normalizeId(value, fallback) {
    var raw = String(value || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
    if (raw && /^[a-z0-9][a-z0-9_-]{0,59}$/.test(raw)) return raw;
    return fallback;
  }

  function normalizeHref(value) {
    var raw = String(value || '').trim();
    if (!raw) return '#';
    if (/^(?:javascript|data|vbscript):/i.test(raw)) return '#';
    return raw.slice(0, 500);
  }

  function normalizeImage(value) {
    var raw = String(value || '').trim();
    if (!raw) return '';
    if (/^https?:\/\//i.test(raw) || /^\/[^\s<>]*$/.test(raw) || /^\.\/[^\s<>]*$/.test(raw)) {
      return raw.slice(0, 1000);
    }
    return '';
  }

  function defaultContent() {
    return {
      heroBanners: [
        {
          id: 'hero-electromart-savings',
          enabled: true,
          image: '',
          href: 'deals.html',
          translations: sameTranslations({
            title: 'ElectroMart Mega Electronics Savings',
            subtitle: 'Verified Pan-India electronics with GST invoices and fast delivery.',
            cta: 'Shop Deals'
          })
        },
        {
          id: 'hero-electromart-business',
          enabled: true,
          image: '',
          href: 'business.html',
          translations: sameTranslations({
            title: 'ElectroMart for Business',
            subtitle: 'Bulk procurement, GST input tax credit and formal quotes in 4 hours.',
            cta: 'Explore Business'
          })
        }
      ],
      announcements: [
        {
          id: 'announcement-free-delivery',
          enabled: true,
          href: 'shipping-policy.html',
          translations: sameTranslations({
            text: 'Free Pan-India delivery on eligible ElectroMart orders with GST invoice.'
          })
        }
      ],
      departments: [
        { id: 'dept-mobiles', enabled: true, icon: '📱', href: 'products.html?category=mobile', translations: sameTranslations({ label: 'Mobiles' }) },
        { id: 'dept-laptops', enabled: true, icon: '💻', href: 'laptops.html', translations: sameTranslations({ label: 'Laptops' }) },
        { id: 'dept-audio', enabled: true, icon: '🎧', href: 'products.html?category=audio', translations: sameTranslations({ label: 'Audio' }) },
        { id: 'dept-computers', enabled: true, icon: '🖥️', href: 'computers.html', translations: sameTranslations({ label: 'Computers' }) },
        { id: 'dept-deals', enabled: true, icon: '🏷️', href: 'deals.html', translations: sameTranslations({ label: 'Deals' }) }
      ],
      featuredBlocks: [
        {
          id: 'featured-trending',
          enabled: true,
          position: 1,
          href: 'deals.html',
          productIds: [],
          translations: sameTranslations({
            title: 'Trending ElectroMart Picks',
            subtitle: 'Curated flagships with transparent INR pricing.'
          })
        }
      ],
      footer: {
        notice: {
          id: 'footer-notice',
          translations: sameTranslations({
            text: 'ElectroMart - genuine electronics, GST invoices and Pan-India support.'
          })
        },
        columns: [
          {
            id: 'footer-shop',
            translations: sameTranslations({ title: 'Shop' }),
            links: [
              { id: 'footer-link-deals', href: 'deals.html', translations: sameTranslations({ label: 'Deals' }) },
              { id: 'footer-link-business', href: 'business.html', translations: sameTranslations({ label: 'ElectroMart for Business' }) }
            ]
          },
          {
            id: 'footer-support',
            translations: sameTranslations({ title: 'Support' }),
            links: [
              { id: 'footer-link-faq', href: 'faq.html', translations: sameTranslations({ label: 'Help' }) },
              { id: 'footer-link-shipping', href: 'shipping-policy.html', translations: sameTranslations({ label: 'Shipping Policy' }) }
            ]
          }
        ]
      }
    };
  }

  function normalizeContent(raw) {
    var source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    var defaults = defaultContent();

    function uniqueId(base, seen, index) {
      var id = base;
      if (seen[id]) id = (id + '-' + (index + 1)).slice(0, 60);
      seen[id] = true;
      return id;
    }

    function normalizeNodes(list, kind, limit, fallbackList) {
      var targetList = Array.isArray(list) ? list : (Array.isArray(fallbackList) ? fallbackList : []);
      var seen = {};
      return targetList.slice(0, limit).map(function (rawNode, index) {
        var src = rawNode && typeof rawNode === 'object' ? rawNode : {};
        var node = {
          id: uniqueId(normalizeId(src.id, kind + '-' + (index + 1)), seen, index),
          enabled: src.enabled !== false,
          href: normalizeHref(src.href)
        };
        if (kind === 'hero') {
          node.image = normalizeImage(src.image);
          node.translations = normalizeTranslations(src.translations, ['title', 'subtitle', 'cta']);
        } else if (kind === 'announcement') {
          node.translations = normalizeTranslations(src.translations, ['text']);
        } else if (kind === 'department') {
          node.icon = String(src.icon || '').trim().slice(0, 12) || '🛍️';
          node.translations = normalizeTranslations(src.translations, ['label']);
        } else if (kind === 'featured') {
          var position = Number(src.position);
          node.position = Number.isFinite(position) && position > 0 ? Math.floor(position) : index + 1;
          node.productIds = Array.isArray(src.productIds)
            ? src.productIds.map(function (item) { return String(item || '').trim(); }).filter(Boolean).slice(0, 60)
            : [];
          node.translations = normalizeTranslations(src.translations, ['title', 'subtitle']);
        }
        return node;
      });
    }

    var footerSource = source.footer && typeof source.footer === 'object' && !Array.isArray(source.footer)
      ? source.footer
      : defaults.footer;
    var footerDefaults = defaults.footer;
    var noticeSource = footerSource.notice && typeof footerSource.notice === 'object'
      ? footerSource.notice
      : footerDefaults.notice;
    var columnsRaw = Array.isArray(footerSource.columns) ? footerSource.columns : footerDefaults.columns;
    var seenColumns = {};
    var columns = columnsRaw.slice(0, LIMITS.footerColumns).map(function (rawColumn, colIndex) {
      var colSrc = rawColumn && typeof rawColumn === 'object' ? rawColumn : {};
      var linksRaw = Array.isArray(colSrc.links) ? colSrc.links : [];
      var seenLinks = {};
      var links = linksRaw.slice(0, LIMITS.footerLinks).map(function (rawLink, linkIndex) {
        var linkSrc = rawLink && typeof rawLink === 'object' ? rawLink : {};
        return {
          id: uniqueId(normalizeId(linkSrc.id, 'footer-link-' + (linkIndex + 1)), seenLinks, linkIndex),
          href: normalizeHref(linkSrc.href),
          translations: normalizeTranslations(linkSrc.translations, ['label'])
        };
      });
      return {
        id: uniqueId(normalizeId(colSrc.id, 'footer-column-' + (colIndex + 1)), seenColumns, colIndex),
        translations: normalizeTranslations(colSrc.translations, ['title']),
        links: links
      };
    });

    return {
      heroBanners: normalizeNodes(source.heroBanners, 'hero', LIMITS.heroBanners, defaults.heroBanners),
      announcements: normalizeNodes(source.announcements, 'announcement', LIMITS.announcements, defaults.announcements),
      departments: normalizeNodes(source.departments, 'department', LIMITS.departments, defaults.departments),
      featuredBlocks: normalizeNodes(source.featuredBlocks, 'featured', LIMITS.featuredBlocks, defaults.featuredBlocks),
      footer: {
        notice: {
          id: normalizeId(noticeSource.id, 'footer-notice'),
          translations: normalizeTranslations(noticeSource.translations, ['text'])
        },
        columns: columns
      }
    };
  }

  /* ------------------------------------------------------------------------
     State + persistence helpers
     ------------------------------------------------------------------------ */
  function updateDirtyBadge() {
    var badge = byId('p110CmsDirtyBadge');
    if (badge) badge.hidden = !state.dirty;
  }

  function setLocked(locked) {
    state.locked = Boolean(locked);
    var notice = byId('p110CmsLocked');
    if (notice) notice.hidden = !state.locked;
  }

  function updateStatus() {
    var el = byId('p110CmsStatus');
    if (!el) return;
    var text;
    if (state.offline) {
      text = translate('p110_cms_offline_mode', 'Offline draft mode') +
        ' · ' + translate('p110_cms_draft_version', 'Draft') + ' v' + state.draftVersion;
    } else {
      text = translate('p110_cms_draft_version', 'Draft') + ' v' + state.draftVersion +
        ' · ' + translate('p110_cms_published_version', 'Published') + ' v' + state.publishedVersion +
        (state.hasUnpublishedChanges
          ? ' · ' + translate('p110_cms_unpublished_changes', 'Unpublished changes')
          : '');
    }
    if (state.draftUpdatedAt) {
      text += ' · ' + formatDateTime(state.draftUpdatedAt);
      if (state.draftUpdatedByName) text += ' (' + state.draftUpdatedByName + ')';
    }
    el.textContent = text;
  }

  function applyDraftView(payload) {
    var view = payload && typeof payload === 'object' ? payload : {};
    var draft = view.draft && typeof view.draft === 'object' ? view.draft : {};
    var published = view.published && typeof view.published === 'object' ? view.published : {};
    state.loaded = true;
    state.draftVersion = Number(draft.version) || 0;
    state.draftUpdatedAt = draft.updatedAt || null;
    state.draftUpdatedByName = draft.updatedByName || '';
    state.publishedVersion = Number(published.version) || 0;
    state.publishedAt = published.publishedAt || null;
    state.publishedByName = published.publishedByName || '';
    state.hasUnpublishedChanges = Boolean(view.hasUnpublishedChanges);
    state.content = normalizeContent(view.content || draft.content || defaultContent());
    state.dirty = false;
    updateDirtyBadge();
  }

  function loadOfflineDraft() {
    var stored = null;
    try {
      stored = JSON.parse(global.localStorage.getItem(OFFLINE_DRAFT_KEY) || 'null');
    } catch (error) {
      stored = null;
    }
    if (stored && typeof stored === 'object' && stored.content) {
      state.content = normalizeContent(stored.content);
      state.draftVersion = Number(stored.draftVersion) || 0;
      state.publishedVersion = Number(stored.publishedVersion) || 0;
      state.draftUpdatedAt = stored.updatedAt || null;
      state.draftUpdatedByName = '';
    } else {
      state.content = defaultContent();
      state.draftVersion = 0;
      state.publishedVersion = 0;
      state.draftUpdatedAt = null;
      state.draftUpdatedByName = '';
    }
    state.dirty = false;
    state.hasUnpublishedChanges = true;
    updateDirtyBadge();
  }

  function markDirty() {
    state.dirty = true;
    state.hasUnpublishedChanges = true;
    updateDirtyBadge();
    updateStatus();
  }

  function setPath(target, path, value) {
    if (!target || !path) return false;
    var parts = String(path).split('.');
    var cursor = target;
    for (var i = 0; i < parts.length - 1; i++) {
      var key = parts[i];
      if (cursor[key] === undefined || cursor[key] === null || typeof cursor[key] !== 'object') {
        cursor[key] = /^\d+$/.test(parts[i + 1]) ? [] : {};
      }
      cursor = cursor[key];
    }
    cursor[parts[parts.length - 1]] = value;
    return true;
  }

  function createId(prefix) {
    return prefix + '-' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
  }

  /* ------------------------------------------------------------------------
     Server operations
     ------------------------------------------------------------------------ */
  async function loadCms() {
    applyStaticTranslations();
    var token = readSessionToken();
    if (!token) {
      loadOfflineDraft();
      state.offline = true;
      state.loaded = true;
      setLocked(false);
      updateStatus();
      renderEditor();
      return { ok: true, offline: true };
    }
    try {
      var result = await apiRequest('/admin/cms/draft', { method: 'GET' });
      if (isTwoFactorLocked(result.response.status, result.payload)) {
        setLocked(true);
        loadOfflineDraft();
        state.offline = true;
        updateStatus();
        renderEditor();
        return { ok: false, locked: true };
      }
      if (!result.response.ok || !result.payload.ok) {
        throw new Error((result.payload && result.payload.message) || 'CMS draft unavailable');
      }
      setLocked(false);
      state.offline = false;
      applyDraftView(result.payload);
      updateStatus();
      renderEditor();
      return { ok: true, payload: result.payload };
    } catch (error) {
      loadOfflineDraft();
      state.offline = true;
      updateStatus();
      renderEditor();
      return { ok: false, offline: true };
    }
  }

  function saveOfflineDraft(note) {
    state.offline = true;
    state.draftVersion = (Number(state.draftVersion) || 0) + 1;
    state.draftUpdatedAt = new Date().toISOString();
    state.draftUpdatedByName = '';
    state.hasUnpublishedChanges = true;
    state.dirty = false;
    state.content = normalizeContent(state.content);
    try {
      global.localStorage.setItem(OFFLINE_DRAFT_KEY, JSON.stringify({
        content: state.content,
        draftVersion: state.draftVersion,
        publishedVersion: state.publishedVersion,
        updatedAt: state.draftUpdatedAt,
        note: note || ''
      }));
    } catch (error) {}
    audit('CMS_DRAFT_SAVED', 'draft', 'Storefront CMS draft saved locally (offline).');
    updateDirtyBadge();
    updateStatus();
    renderEditor();
    notify(translate('p110_cms_draft_saved_local', 'Draft saved locally in offline mode.'), 'success');
    return { ok: true, offline: true };
  }

  async function saveDraft() {
    if (state.locked) {
      notify(translate('p110_cms_locked_action', 'Complete the 6-digit admin verification to save or publish storefront content.'), 'error');
      return { ok: false, locked: true };
    }
    var noteInput = byId('p110CmsChangeNote');
    var note = noteInput ? String(noteInput.value || '').trim() : '';
    var token = readSessionToken();
    if (token) {
      try {
        var result = await apiRequest('/admin/cms/draft', {
          method: 'PUT',
          body: {
            content: state.content,
            ...(note ? { changeNote: note } : {})
          }
        });
        if (isTwoFactorLocked(result.response.status, result.payload)) {
          setLocked(true);
          updateStatus();
          notify(translate('p110_cms_locked_action', 'Complete the 6-digit admin verification to save or publish storefront content.'), 'error');
          return { ok: false, locked: true };
        }
        if (!result.response.ok || !result.payload.ok) {
          notify(
            (result.payload && result.payload.message) || translate('p110_cms_save_failed', 'Could not save the draft.'),
            'error'
          );
          return { ok: false };
        }
        setLocked(false);
        state.offline = false;
        applyDraftView(result.payload);
        updateStatus();
        renderEditor();
        notify(translate('p110_cms_draft_saved', 'Storefront draft saved.'), 'success');
        return { ok: true, view: result.payload };
      } catch (error) {
        return saveOfflineDraft(note);
      }
    }
    return saveOfflineDraft(note);
  }

  async function publishCms() {
    if (state.locked) {
      notify(translate('p110_cms_locked_action', 'Complete the 6-digit admin verification to save or publish storefront content.'), 'error');
      return { ok: false, locked: true };
    }
    var token = readSessionToken();
    if (!token) {
      notify(translate('p110_cms_publish_requires_auth', 'Sign in with a verified admin session to publish the storefront.'), 'error');
      return { ok: false, requiresAuth: true };
    }
    if (state.dirty) {
      var saved = await saveDraft();
      if (!saved.ok) return saved;
      if (saved.offline) {
        notify(translate('p110_cms_publish_requires_auth', 'Sign in with a verified admin session to publish the storefront.'), 'error');
        return { ok: false, requiresAuth: true };
      }
    }
    var noteInput = byId('p110CmsChangeNote');
    var note = noteInput ? String(noteInput.value || '').trim() : '';
    try {
      var result = await apiRequest('/admin/cms/publish', {
        method: 'POST',
        body: note ? { note: note } : {}
      });
      if (isTwoFactorLocked(result.response.status, result.payload)) {
        setLocked(true);
        updateStatus();
        notify(translate('p110_cms_locked_action', 'Complete the 6-digit admin verification to save or publish storefront content.'), 'error');
        return { ok: false, locked: true };
      }
      if (!result.response.ok || !result.payload.ok) {
        notify(
          (result.payload && result.payload.message) || translate('p110_cms_publish_failed', 'Could not publish the storefront content.'),
          'error'
        );
        return { ok: false };
      }
      setLocked(false);
      state.offline = false;
      applyDraftView(result.payload);
      updateStatus();
      notify(translate('p110_cms_publish_success', 'Storefront content published live.'), 'success');
      await loadHistory();
      renderEditor();
      return { ok: true, view: result.payload };
    } catch (error) {
      notify(translate('p110_cms_publish_failed', 'Could not publish the storefront content.'), 'error');
      return { ok: false };
    }
  }

  async function rollbackCms(version) {
    if (state.locked) {
      notify(translate('p110_cms_locked_action', 'Complete the 6-digit admin verification to save or publish storefront content.'), 'error');
      return { ok: false, locked: true };
    }
    var token = readSessionToken();
    if (!token) {
      notify(translate('p110_cms_publish_requires_auth', 'Sign in with a verified admin session to publish the storefront.'), 'error');
      return { ok: false, requiresAuth: true };
    }
    var numeric = Number(version);
    if (!Number.isInteger(numeric) || numeric < 1) {
      notify(translate('p110_cms_rollback_failed', 'Could not roll back the storefront content.'), 'error');
      return { ok: false };
    }
    var noteInput = byId('p110CmsChangeNote');
    var note = noteInput ? String(noteInput.value || '').trim() : '';
    try {
      var result = await apiRequest('/admin/cms/rollback', {
        method: 'POST',
        body: {
          version: numeric,
          ...(note ? { note: note } : {})
        }
      });
      if (isTwoFactorLocked(result.response.status, result.payload)) {
        setLocked(true);
        updateStatus();
        notify(translate('p110_cms_locked_action', 'Complete the 6-digit admin verification to save or publish storefront content.'), 'error');
        return { ok: false, locked: true };
      }
      if (!result.response.ok || !result.payload.ok) {
        notify(
          (result.payload && result.payload.message) || translate('p110_cms_rollback_failed', 'Could not roll back the storefront content.'),
          'error'
        );
        return { ok: false };
      }
      setLocked(false);
      state.offline = false;
      applyDraftView(result.payload);
      updateStatus();
      notify(translate('p110_cms_rollback_success', 'Storefront rolled back successfully.'), 'success');
      await loadHistory();
      renderEditor();
      return { ok: true, view: result.payload, rolledBackTo: result.payload.rolledBackTo || numeric };
    } catch (error) {
      notify(translate('p110_cms_rollback_failed', 'Could not roll back the storefront content.'), 'error');
      return { ok: false };
    }
  }

  async function loadHistory() {
    var token = readSessionToken();
    if (!token) {
      state.history = [];
      state.historyLoaded = false;
      state.historyMessage = 'auth';
      if (state.activeTab === 'history') renderHistory();
      return { ok: false, requiresAuth: true };
    }
    state.historyMessage = 'loading';
    if (state.activeTab === 'history') renderHistory();
    try {
      var result = await apiRequest('/admin/cms/history?limit=50', { method: 'GET' });
      if (isTwoFactorLocked(result.response.status, result.payload)) {
        setLocked(true);
        state.history = [];
        state.historyLoaded = false;
        state.historyMessage = 'locked';
        if (state.activeTab === 'history') renderHistory();
        return { ok: false, locked: true };
      }
      if (!result.response.ok || !result.payload.ok) throw new Error('History unavailable');
      state.history = Array.isArray(result.payload.entries) ? result.payload.entries : [];
      state.historyTotal = Number(result.payload.totalCount) || state.history.length;
      state.historyLoaded = true;
      state.historyMessage = '';
      setLocked(false);
      if (state.activeTab === 'history') renderHistory();
      return { ok: true, entries: state.history };
    } catch (error) {
      state.historyLoaded = false;
      state.historyMessage = 'error';
      if (state.activeTab === 'history') renderHistory();
      return { ok: false };
    }
  }

  async function previewCms() {
    state.previewOpen = true;
    state.previewSource = 'local';
    state.previewContent = null;
    state.previewVersion = 0;
    var token = readSessionToken();
    if (token && !state.dirty) {
      try {
        var result = await apiRequest('/admin/cms/preview', { method: 'GET' });
        if (isTwoFactorLocked(result.response.status, result.payload)) {
          setLocked(true);
        } else if (result.response.ok && result.payload.ok && result.payload.content) {
          state.previewContent = normalizeContent(result.payload.content);
          state.previewSource = 'server';
          state.previewVersion = Number(result.payload.draftVersion) || state.draftVersion;
        }
      } catch (error) {}
    }
    renderEditor();
    return { ok: true, source: state.previewSource };
  }

  /* ------------------------------------------------------------------------
     Editor rendering
     ------------------------------------------------------------------------ */
  var TRANSLATION_FIELDS = {
    title: { key: 'p110_cms_field_title', fallback: 'Title', max: 180, multiline: false },
    subtitle: { key: 'p110_cms_field_subtitle', fallback: 'Subtitle', max: 600, multiline: true },
    cta: { key: 'p110_cms_field_cta', fallback: 'Call to Action', max: 180, multiline: false },
    text: { key: 'p110_cms_field_text', fallback: 'Text', max: 600, multiline: true },
    label: { key: 'p110_cms_field_label', fallback: 'Label', max: 180, multiline: false }
  };

  function fieldHtml(label, control) {
    return `<div class="em-cms-field"><label>${escapeHtml(label)}</label>${control}</div>`;
  }

  function textInputHtml(path, value, label, maxlength, placeholder, kind) {
    return `<input type="text" data-cms-path="${escapeHtml(path)}"${kind ? ` data-cms-kind="${escapeHtml(kind)}"` : ''} value="${escapeHtml(value || '')}" maxlength="${Number(maxlength) || 180}" placeholder="${escapeHtml(placeholder || '')}" aria-label="${escapeHtml(label)}" />`;
  }

  function textareaHtml(path, value, label, maxlength, placeholder) {
    return `<textarea data-cms-path="${escapeHtml(path)}" maxlength="${Number(maxlength) || 600}" placeholder="${escapeHtml(placeholder || '')}" aria-label="${escapeHtml(label)}">${escapeHtml(value || '')}</textarea>`;
  }

  function checkboxHtml(path, checked, label) {
    return `<label class="em-cms-check"><input type="checkbox" data-cms-path="${escapeHtml(path)}" data-cms-kind="bool"${checked ? ' checked' : ''} aria-label="${escapeHtml(label)}" /><span>${escapeHtml(label)}</span></label>`;
  }

  function numberInputHtml(path, value, label) {
    return `<input type="number" data-cms-path="${escapeHtml(path)}" data-cms-kind="number" value="${escapeHtml(value)}" min="1" step="1" aria-label="${escapeHtml(label)}" />`;
  }

  function translationFieldsHtml(base, item, fields) {
    var lang = state.activeLang;
    var tr = item && item.translations && item.translations[lang] ? item.translations[lang] : {};
    var html = '<div class="em-cms-grid">';
    fields.forEach(function (field) {
      var meta = TRANSLATION_FIELDS[field] || TRANSLATION_FIELDS.text;
      var label = translate(meta.key, meta.fallback) + ' (' + languageLabel(lang) + ')';
      var path = base + '.translations.' + lang + '.' + field;
      var control = meta.multiline
        ? textareaHtml(path, tr[field] || '', label, meta.max, label)
        : textInputHtml(path, tr[field] || '', label, meta.max, label);
      html += fieldHtml(label, control);
    });
    html += '</div>';
    return html;
  }

  function sectionHead(opts) {
    var count = opts.count;
    var limit = opts.limit;
    var meta = translate('p110_cms_editing_language', 'Editing language') + ': ' + languageLabel(state.activeLang) +
      ' · ' + count + ' / ' + limit;
    var addButton = opts.addKey
      ? `<button type="button" class="em-cms-add-btn" data-cms-action="add" data-cms-section="${escapeHtml(opts.addSection)}"${count >= limit ? ' disabled' : ''}>+ ${escapeHtml(translate(opts.addKey, opts.addFallback))}</button>`
      : '';
    return `<div class="em-cms-section-head">
      <div>
        <h3>${escapeHtml(translate(opts.titleKey, opts.titleFallback))}</h3>
        <p>${escapeHtml(translate(opts.descKey, opts.descFallback))}</p>
        <p class="em-cms-meta-line">${escapeHtml(meta)}</p>
      </div>
      ${addButton}
    </div>`;
  }

  function emptyBadgeHtml(key, fallback) {
    return `<p class="em-cms-empty-badge">${escapeHtml(translate(key, fallback))}</p>`;
  }

  function renderHeroPanel() {
    var list = state.content.heroBanners;
    var html = sectionHead({
      titleKey: 'p110_cms_hero_title', titleFallback: 'Hero Banners',
      descKey: 'p110_cms_hero_desc', descFallback: 'Rotating homepage hero banners with localized titles, subtitles and call-to-action buttons.',
      count: list.length, limit: LIMITS.heroBanners,
      addKey: 'p110_cms_add_banner', addFallback: 'Add Hero Banner', addSection: 'hero'
    });
    if (!list.length) html += emptyBadgeHtml('p110_cms_empty_section', 'No items yet. Add your first storefront item.');
    list.forEach(function (item, index) {
      var base = 'heroBanners.' + index;
      var enabledLabel = translate('p110_cms_field_enabled', 'Enabled');
      html += `<article class="em-cms-item-card" data-cms-item="hero" data-cms-index="${index}">
        <div class="em-cms-item-head">
          <strong>${escapeHtml(translate('p110_cms_banner_heading', 'Hero Banner') + ' #' + (index + 1))}</strong>
          <div class="em-cms-item-actions">
            <button type="button" class="em-cms-remove-btn" data-cms-action="remove" data-cms-section="hero" data-cms-index="${index}">${escapeHtml(translate('p110_cms_remove_banner', 'Remove Banner'))}</button>
          </div>
        </div>
        <div class="em-cms-grid">
          ${fieldHtml(translate('p110_cms_field_id', 'Item ID'), textInputHtml(base + '.id', item.id, translate('p110_cms_field_id', 'Item ID'), 60, 'hero-electromart'))}
          ${fieldHtml(translate('p110_cms_field_href', 'Link URL'), textInputHtml(base + '.href', item.href, translate('p110_cms_field_href', 'Link URL'), 500, 'deals.html'))}
          ${fieldHtml(translate('p110_cms_field_image', 'Image URL'), textInputHtml(base + '.image', item.image, translate('p110_cms_field_image', 'Image URL'), 1000, 'https://'))}
          ${fieldHtml(enabledLabel, checkboxHtml(base + '.enabled', item.enabled !== false, enabledLabel))}
        </div>
        ${translationFieldsHtml(base, item, ['title', 'subtitle', 'cta'])}
      </article>`;
    });
    return html;
  }

  function renderAnnouncementsPanel() {
    var list = state.content.announcements;
    var html = sectionHead({
      titleKey: 'p110_cms_announcement_title', titleFallback: 'Storefront Announcements',
      descKey: 'p110_cms_announcement_desc', descFallback: 'Short utility strips shown across the storefront header and homepage.',
      count: list.length, limit: LIMITS.announcements,
      addKey: 'p110_cms_add_announcement', addFallback: 'Add Announcement', addSection: 'announcements'
    });
    if (!list.length) html += emptyBadgeHtml('p110_cms_empty_section', 'No items yet. Add your first storefront item.');
    list.forEach(function (item, index) {
      var base = 'announcements.' + index;
      var enabledLabel = translate('p110_cms_field_enabled', 'Enabled');
      html += `<article class="em-cms-item-card" data-cms-item="announcement" data-cms-index="${index}">
        <div class="em-cms-item-head">
          <strong>${escapeHtml(translate('p110_cms_announcement_heading', 'Announcement') + ' #' + (index + 1))}</strong>
          <div class="em-cms-item-actions">
            <button type="button" class="em-cms-remove-btn" data-cms-action="remove" data-cms-section="announcements" data-cms-index="${index}">${escapeHtml(translate('p110_cms_remove_announcement', 'Remove Announcement'))}</button>
          </div>
        </div>
        <div class="em-cms-grid">
          ${fieldHtml(translate('p110_cms_field_id', 'Item ID'), textInputHtml(base + '.id', item.id, translate('p110_cms_field_id', 'Item ID'), 60, 'announcement-free-delivery'))}
          ${fieldHtml(translate('p110_cms_field_href', 'Link URL'), textInputHtml(base + '.href', item.href, translate('p110_cms_field_href', 'Link URL'), 500, 'shipping-policy.html'))}
          ${fieldHtml(enabledLabel, checkboxHtml(base + '.enabled', item.enabled !== false, enabledLabel))}
        </div>
        ${translationFieldsHtml(base, item, ['text'])}
      </article>`;
    });
    return html;
  }

  function renderDepartmentsPanel() {
    var list = state.content.departments;
    var html = sectionHead({
      titleKey: 'p110_cms_department_title', titleFallback: 'Department Shortcuts',
      descKey: 'p110_cms_department_desc', descFallback: 'Icons and localized labels for the All Departments navigation shortcuts.',
      count: list.length, limit: LIMITS.departments,
      addKey: 'p110_cms_add_department', addFallback: 'Add Department', addSection: 'departments'
    });
    if (!list.length) html += emptyBadgeHtml('p110_cms_empty_section', 'No items yet. Add your first storefront item.');
    list.forEach(function (item, index) {
      var base = 'departments.' + index;
      var enabledLabel = translate('p110_cms_field_enabled', 'Enabled');
      var iconLabel = translate('p110_cms_field_icon', 'Icon');
      html += `<article class="em-cms-item-card" data-cms-item="department" data-cms-index="${index}">
        <div class="em-cms-item-head">
          <strong>${escapeHtml(translate('p110_cms_department_heading', 'Department') + ' #' + (index + 1))}</strong>
          <div class="em-cms-item-actions">
            <button type="button" class="em-cms-remove-btn" data-cms-action="remove" data-cms-section="departments" data-cms-index="${index}">${escapeHtml(translate('p110_cms_remove_department', 'Remove Department'))}</button>
          </div>
        </div>
        <div class="em-cms-grid">
          ${fieldHtml(iconLabel, textInputHtml(base + '.icon', item.icon, iconLabel, 12, '📱'))}
          ${fieldHtml(translate('p110_cms_field_id', 'Item ID'), textInputHtml(base + '.id', item.id, translate('p110_cms_field_id', 'Item ID'), 60, 'dept-mobiles'))}
          ${fieldHtml(translate('p110_cms_field_href', 'Link URL'), textInputHtml(base + '.href', item.href, translate('p110_cms_field_href', 'Link URL'), 500, 'products.html?category=mobile'))}
          ${fieldHtml(enabledLabel, checkboxHtml(base + '.enabled', item.enabled !== false, enabledLabel))}
        </div>
        ${translationFieldsHtml(base, item, ['label'])}
      </article>`;
    });
    return html;
  }

  function renderFeaturedPanel() {
    var list = state.content.featuredBlocks;
    var html = sectionHead({
      titleKey: 'p110_cms_featured_title', titleFallback: 'Featured Blocks',
      descKey: 'p110_cms_featured_desc', descFallback: 'Curated merchandising blocks with optional product SKU pinning and display order.',
      count: list.length, limit: LIMITS.featuredBlocks,
      addKey: 'p110_cms_add_featured', addFallback: 'Add Featured Block', addSection: 'featured'
    });
    if (!list.length) html += emptyBadgeHtml('p110_cms_empty_section', 'No items yet. Add your first storefront item.');
    list.forEach(function (item, index) {
      var base = 'featuredBlocks.' + index;
      var enabledLabel = translate('p110_cms_field_enabled', 'Enabled');
      var posLabel = translate('p110_cms_field_position', 'Display Position');
      var skuLabel = translate('p110_cms_field_product_ids', 'Pinned Product IDs');
      html += `<article class="em-cms-item-card" data-cms-item="featured" data-cms-index="${index}">
        <div class="em-cms-item-head">
          <strong>${escapeHtml(translate('p110_cms_featured_heading', 'Featured Block') + ' #' + (index + 1))}</strong>
          <div class="em-cms-item-actions">
            <button type="button" class="em-cms-remove-btn" data-cms-action="remove" data-cms-section="featured" data-cms-index="${index}">${escapeHtml(translate('p110_cms_remove_featured', 'Remove Featured Block'))}</button>
          </div>
        </div>
        <div class="em-cms-grid">
          ${fieldHtml(translate('p110_cms_field_id', 'Item ID'), textInputHtml(base + '.id', item.id, translate('p110_cms_field_id', 'Item ID'), 60, 'featured-trending'))}
          ${fieldHtml(translate('p110_cms_field_href', 'Link URL'), textInputHtml(base + '.href', item.href, translate('p110_cms_field_href', 'Link URL'), 500, 'deals.html'))}
          ${fieldHtml(posLabel, numberInputHtml(base + '.position', item.position, posLabel))}
          ${fieldHtml(enabledLabel, checkboxHtml(base + '.enabled', item.enabled !== false, enabledLabel))}
          ${fieldHtml(skuLabel, textInputHtml(base + '.productIds', (item.productIds || []).join(', '), skuLabel, 60, 'p-1001, p-1002', 'csv'))}
        </div>
        ${translationFieldsHtml(base, item, ['title', 'subtitle'])}
      </article>`;
    });
    return html;
  }

  function renderFooterPanel() {
    var footer = state.content.footer;
    var columns = footer.columns;
    var enabledLabel = translate('p110_cms_field_enabled', 'Enabled');
    var html = sectionHead({
      titleKey: 'p110_cms_footer_title', titleFallback: 'Footer Content',
      descKey: 'p110_cms_footer_desc', descFallback: 'Localized footer notice and navigation columns with up to six columns and twelve links each.',
      count: columns.length, limit: LIMITS.footerColumns,
      addKey: 'p110_cms_add_footer_column', addFallback: 'Add Footer Column', addSection: 'footerColumn'
    });

    html += `<article class="em-cms-item-card" data-cms-item="footer-notice">
      <div class="em-cms-item-head">
        <strong>${escapeHtml(translate('p110_cms_footer_notice_heading', 'Footer Notice'))}</strong>
      </div>
      <div class="em-cms-grid">
        ${fieldHtml(translate('p110_cms_field_id', 'Item ID'), textInputHtml('footer.notice.id', footer.notice.id, translate('p110_cms_field_id', 'Item ID'), 60, 'footer-notice'))}
      </div>
      ${translationFieldsHtml('footer.notice', footer.notice, ['text'])}
    </article>`;

    if (!columns.length) html += emptyBadgeHtml('p110_cms_empty_section', 'No items yet. Add your first storefront item.');
    columns.forEach(function (column, colIndex) {
      var colBase = 'footer.columns.' + colIndex;
      var links = Array.isArray(column.links) ? column.links : [];
      html += `<article class="em-cms-item-card" data-cms-item="footer-column" data-cms-index="${colIndex}">
        <div class="em-cms-item-head">
          <strong>${escapeHtml(translate('p110_cms_footer_column_heading', 'Footer Column') + ' #' + (colIndex + 1))}</strong>
          <div class="em-cms-item-actions">
            <button type="button" class="em-cms-remove-btn" data-cms-action="remove" data-cms-section="footerColumn" data-cms-index="${colIndex}">${escapeHtml(translate('p110_cms_remove_footer_column', 'Remove Column'))}</button>
          </div>
        </div>
        <div class="em-cms-grid">
          ${fieldHtml(translate('p110_cms_field_id', 'Item ID'), textInputHtml(colBase + '.id', column.id, translate('p110_cms_field_id', 'Item ID'), 60, 'footer-shop'))}
        </div>
        ${translationFieldsHtml(colBase, column, ['title'])}
        <div class="em-cms-section-head">
          <strong>${escapeHtml(translate('p110_cms_footer_links_heading', 'Column Links') + ' · ' + links.length + ' / ' + LIMITS.footerLinks)}</strong>
          <button type="button" class="em-cms-add-btn" data-cms-action="add" data-cms-section="footerLink" data-cms-column="${colIndex}"${links.length >= LIMITS.footerLinks ? ' disabled' : ''}>+ ${escapeHtml(translate('p110_cms_add_footer_link', 'Add Link'))}</button>
        </div>`;
      if (!links.length) html += emptyBadgeHtml('p110_cms_footer_links_empty', 'No footer links in this column yet.');
      links.forEach(function (link, linkIndex) {
        var linkBase = colBase + '.links.' + linkIndex;
        var linkLabel = translate('p110_cms_field_link_label', 'Link Label') + ' (' + languageLabel(state.activeLang) + ')';
        var linkValue = link.translations && link.translations[state.activeLang] ? link.translations[state.activeLang].label : '';
        html += `<div class="em-cms-footer-link" data-cms-item="footer-link">
          ${fieldHtml(translate('p110_cms_field_id', 'Item ID'), textInputHtml(linkBase + '.id', link.id, translate('p110_cms_field_id', 'Item ID'), 60, 'footer-link-deals'))}
          ${fieldHtml(translate('p110_cms_field_href', 'Link URL'), textInputHtml(linkBase + '.href', link.href, translate('p110_cms_field_href', 'Link URL'), 500, 'deals.html'))}
          ${fieldHtml(linkLabel, textInputHtml(linkBase + '.translations.' + state.activeLang + '.label', linkValue, linkLabel, 180, linkLabel))}
          <button type="button" class="em-cms-remove-btn" data-cms-action="remove" data-cms-section="footerLink" data-cms-column="${colIndex}" data-cms-index="${linkIndex}">${escapeHtml(translate('p110_cms_remove_footer_link', 'Remove Link'))}</button>
        </div>`;
      });
      html += '</article>';
    });
    return html;
  }

  function renderActivePanelHtml() {
    if (state.activeTab === 'hero') return renderHeroPanel();
    if (state.activeTab === 'announcements') return renderAnnouncementsPanel();
    if (state.activeTab === 'departments') return renderDepartmentsPanel();
    if (state.activeTab === 'featured') return renderFeaturedPanel();
    return renderFooterPanel();
  }

  function renderEditor() {
    var panels = byId('p110CmsPanels');
    if (!panels) return;
    var isHistory = state.activeTab === 'history';
    if (!isHistory) {
      panels.innerHTML = renderActivePanelHtml();
    }
    panels.hidden = isHistory;
    var historyPanel = byId('p110CmsHistoryPanel');
    if (historyPanel) historyPanel.hidden = !isHistory;
    if (isHistory) renderHistory();
    var previewPanel = byId('p110CmsPreviewPanel');
    if (previewPanel) previewPanel.hidden = !state.previewOpen;
    if (state.previewOpen) renderPreview();
  }

  /* ------------------------------------------------------------------------
     Live preview
     ------------------------------------------------------------------------ */
  function renderPreview() {
    var panel = byId('p110CmsPreviewPanel');
    if (!panel) return;
    var content = state.previewSource === 'server' && state.previewContent ? state.previewContent : state.content;
    var lang = state.activeLang;
    function tr(owner, field) {
      if (!owner || !owner.translations || !owner.translations[lang]) return '';
      var value = owner.translations[lang][field];
      return typeof value === 'string' ? value : '';
    }
    var hero = (content.heroBanners || []).filter(function (item) { return item && item.enabled !== false; });
    var announcements = (content.announcements || []).filter(function (item) {
      return item && item.enabled !== false && tr(item, 'text');
    });
    var departments = (content.departments || []).filter(function (item) { return item && item.enabled !== false; });
    var featured = (content.featuredBlocks || []).filter(function (item) { return item && item.enabled !== false; });
    var footer = content.footer && typeof content.footer === 'object' ? content.footer : { notice: {}, columns: [] };
    var sourceLabel = state.previewSource === 'server'
      ? translate('p110_cms_preview_server', 'Server draft preview') + (state.previewVersion ? ' · v' + state.previewVersion : '')
      : translate('p110_cms_preview_local', 'Local preview of current editor');
    var untitled = translate('p110_cms_preview_untitled', 'Untitled');

    var html = `<div class="em-cms-preview-head">
      <strong>${escapeHtml(translate('p110_cms_preview', 'Preview'))} — ${escapeHtml(languageLabel(lang))}</strong>
      <span class="em-cms-preview-badge">${escapeHtml(sourceLabel)}</span>
      <button type="button" class="em-cms-add-btn" data-cms-close-preview="1">${escapeHtml(translate('p110_cms_preview_close', 'Close Preview'))}</button>
    </div>`;

    if (hero.length) {
      html += hero.map(function (item) {
        var title = tr(item, 'title') || untitled;
        var subtitle = tr(item, 'subtitle');
        var cta = tr(item, 'cta');
        return `<div class="em-cms-preview-hero">
          <h4>${escapeHtml(title)}</h4>
          ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
          ${cta ? `<span>${escapeHtml(cta)}</span>` : ''}
        </div>`;
      }).join('');
    } else {
      html += emptyBadgeHtml('p110_cms_preview_empty', 'Nothing enabled to preview yet.');
    }

    announcements.forEach(function (item) {
      html += `<div class="em-cms-preview-strip">${escapeHtml(tr(item, 'text'))}</div>`;
    });

    if (departments.length) {
      html += `<div class="em-cms-preview-departments">` + departments.map(function (item) {
        return `<span class="em-cms-preview-dept">${escapeHtml(item.icon || '🛍️')} ${escapeHtml(tr(item, 'label') || untitled)}</span>`;
      }).join('') + `</div>`;
    }

    featured.forEach(function (item) {
      var title = tr(item, 'title') || untitled;
      var subtitle = tr(item, 'subtitle');
      var pinned = Array.isArray(item.productIds) && item.productIds.length
        ? translate('p110_cms_field_product_ids', 'Pinned Product IDs') + ': ' + item.productIds.join(', ')
        : '';
      html += `<div class="em-cms-preview-block">
        <h4>${escapeHtml(title)}</h4>
        ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
        ${pinned ? `<p class="em-cms-meta-line">${escapeHtml(pinned)}</p>` : ''}
      </div>`;
    });

    var noticeText = tr(footer.notice, 'text');
    var columns = Array.isArray(footer.columns) ? footer.columns : [];
    if (noticeText || columns.length) {
      html += `<div class="em-cms-preview-footer">
        ${noticeText ? `<div>${escapeHtml(noticeText)}</div>` : ''}
        ${columns.map(function (column) {
          var links = Array.isArray(column.links) ? column.links : [];
          var linkLabels = links.map(function (link) { return tr(link, 'label'); }).filter(Boolean);
          return `<div><strong>${escapeHtml(tr(column, 'title') || untitled)}</strong>${linkLabels.length ? ' · ' + escapeHtml(linkLabels.join(' · ')) : ''}</div>`;
        }).join('')}
      </div>`;
    }

    panel.innerHTML = html;
  }

  /* ------------------------------------------------------------------------
     History rendering
     ------------------------------------------------------------------------ */
  function renderHistory() {
    var panel = byId('p110CmsHistoryPanel');
    if (!panel) return;
    var head = `<div class="em-cms-section-head">
      <div>
        <h3>${escapeHtml(translate('p110_cms_tab_history', 'History'))}</h3>
        <p>${escapeHtml(translate('p110_cms_history_desc', 'Every draft save, publish and rollback is recorded with the acting admin and a content snapshot.'))}</p>
        ${state.historyLoaded ? `<p class="em-cms-meta-line">${escapeHtml(String(state.history.length) + ' / ' + String(state.historyTotal || state.history.length))}</p>` : ''}
      </div>
      <button type="button" class="em-cms-add-btn" data-cms-history-refresh="1">${escapeHtml(translate('p110_cms_history_refresh', 'Refresh History'))}</button>
    </div>`;

    var body = '';
    if (state.locked) {
      body = `<p class="em-cms-empty-badge">${escapeHtml(translate('p110_cms_locked', 'Sign in with your 6-digit code to edit and publish the storefront.'))}</p>`;
    } else if (state.historyMessage === 'loading') {
      body = `<p class="em-cms-meta-line">${escapeHtml(translate('p110_cms_history_loading', 'Loading publish history...'))}</p>`;
    } else if (state.historyMessage === 'auth' || (!state.historyLoaded && !readSessionToken())) {
      body = emptyBadgeHtml('p110_cms_history_requires_auth', 'Sign in with a verified admin session to load publish history.');
    } else if (state.historyMessage === 'error') {
      body = `<div class="em-cms-error-badge">${escapeHtml(translate('p110_cms_server_sync_failed', 'Could not reach the ElectroMart admin service. Please try again.'))}</div>`;
    } else if (state.offline) {
      body = emptyBadgeHtml('p110_cms_history_offline_mode', 'Publish history is available after the admin session connects to the server.');
    } else if (!state.historyLoaded) {
      body = emptyBadgeHtml('p110_cms_history_empty', 'No publish history recorded yet.');
    } else if (!state.history.length) {
      body = emptyBadgeHtml('p110_cms_history_empty', 'No publish history recorded yet.');
    } else {
      var rows = state.history.map(function (entry) {
        var action = String(entry && entry.action || 'draft_saved');
        var actionLabel = action === 'published'
          ? translate('p110_cms_action_published', 'Published')
          : action === 'rolled_back'
            ? translate('p110_cms_action_rolled_back', 'Rolled back')
            : translate('p110_cms_action_draft_saved', 'Draft saved');
        var actor = entry.actorName || entry.actorEmail || '-';
        var versionLabel = entry.version ? 'v' + entry.version : '-';
        var targetLabel = entry.targetVersion ? 'v' + entry.targetVersion : '-';
        var canRollback = action === 'published' && entry.snapshot && Number(entry.version) > 0;
        var rollbackCell = canRollback
          ? `<button type="button" class="em-cms-remove-btn" data-cms-rollback="${Number(entry.version)}">${escapeHtml(translate('p110_cms_history_rollback_btn', 'Rollback'))} v${Number(entry.version)}</button>`
          : '-';
        return `<tr>
          <td><span class="em-cms-action-pill action-${escapeHtml(action)}">${escapeHtml(actionLabel)}</span></td>
          <td>${escapeHtml(versionLabel)}</td>
          <td>${escapeHtml(targetLabel)}</td>
          <td>${escapeHtml(actor)}</td>
          <td>${escapeHtml(formatDateTime(entry.at))}</td>
          <td>${escapeHtml(entry.note || '')}</td>
          <td>${rollbackCell}</td>
        </tr>`;
      }).join('');
      body = `<div style="overflow-x: auto;">
        <table class="em-cms-history-table">
          <thead>
            <tr>
              <th>${escapeHtml(translate('p110_cms_history_action', 'Action'))}</th>
              <th>${escapeHtml(translate('p110_cms_history_version', 'Version'))}</th>
              <th>${escapeHtml(translate('p110_cms_history_target', 'Target'))}</th>
              <th>${escapeHtml(translate('p110_cms_history_actor', 'Admin'))}</th>
              <th>${escapeHtml(translate('p110_cms_history_when', 'When'))}</th>
              <th>${escapeHtml(translate('p110_cms_history_note', 'Note'))}</th>
              <th>${escapeHtml(translate('p110_cms_history_actions', 'Rollback'))}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
    }
    panel.innerHTML = head + body;
  }

  /* ------------------------------------------------------------------------
     Event handlers
     ------------------------------------------------------------------------ */
  function findActionTarget(node, attr) {
    var current = node;
    while (current && current !== global.document) {
      if (typeof current.getAttribute === 'function' && current.getAttribute(attr)) return current;
      current = current.parentNode;
    }
    return null;
  }

  function handleFieldEvent(event) {
    var target = event && event.target;
    if (!target || typeof target.getAttribute !== 'function') return;
    var path = target.getAttribute('data-cms-path');
    if (!path) return;
    var kind = target.getAttribute('data-cms-kind') || 'text';
    var value;
    if (kind === 'bool') {
      value = Boolean(target.checked);
    } else if (kind === 'number') {
      var parsed = Number(target.value);
      value = Number.isFinite(parsed) ? parsed : 0;
    } else if (kind === 'csv') {
      value = String(target.value === null || target.value === undefined ? '' : target.value)
        .split(',')
        .map(function (part) { return part.trim(); })
        .filter(Boolean);
    } else {
      value = String(target.value === null || target.value === undefined ? '' : target.value);
    }
    setPath(state.content, path, value);
    state.previewSource = 'local';
    state.previewContent = null;
    markDirty();
    if (state.previewOpen) renderPreview();
  }

  var SIMPLE_SECTIONS = {
    hero: {
      listKey: 'heroBanners',
      limit: LIMITS.heroBanners,
      factory: function () {
        return {
          id: createId('hero'),
          enabled: true,
          image: '',
          href: '#',
          translations: makeTranslations(['title', 'subtitle', 'cta'])
        };
      }
    },
    announcements: {
      listKey: 'announcements',
      limit: LIMITS.announcements,
      factory: function () {
        return {
          id: createId('announcement'),
          enabled: true,
          href: '#',
          translations: makeTranslations(['text'])
        };
      }
    },
    departments: {
      listKey: 'departments',
      limit: LIMITS.departments,
      factory: function () {
        return {
          id: createId('dept'),
          enabled: true,
          href: '#',
          icon: '🛍️',
          translations: makeTranslations(['label'])
        };
      }
    },
    featured: {
      listKey: 'featuredBlocks',
      limit: LIMITS.featuredBlocks,
      factory: function () {
        return {
          id: createId('featured'),
          enabled: true,
          href: '#',
          position: state.content.featuredBlocks.length + 1,
          productIds: [],
          translations: makeTranslations(['title', 'subtitle'])
        };
      }
    }
  };

  function afterContentMutation() {
    state.previewSource = 'local';
    state.previewContent = null;
    markDirty();
    renderEditor();
  }

  function addItem(section, columnIndex) {
    if (SIMPLE_SECTIONS[section]) {
      var meta = SIMPLE_SECTIONS[section];
      var list = state.content[meta.listKey];
      if (!Array.isArray(list) || list.length >= meta.limit) return false;
      list.push(meta.factory());
    } else if (section === 'footerColumn') {
      var columns = state.content.footer.columns;
      if (columns.length >= LIMITS.footerColumns) return false;
      columns.push({
        id: createId('footer-col'),
        translations: makeTranslations(['title']),
        links: []
      });
    } else if (section === 'footerLink') {
      var column = state.content.footer.columns[columnIndex];
      if (!column || !Array.isArray(column.links) || column.links.length >= LIMITS.footerLinks) return false;
      column.links.push({
        id: createId('footer-link'),
        href: '#',
        translations: makeTranslations(['label'])
      });
    } else {
      return false;
    }
    afterContentMutation();
    return true;
  }

  function removeItem(section, index, columnIndex) {
    if (SIMPLE_SECTIONS[section]) {
      var list = state.content[SIMPLE_SECTIONS[section].listKey];
      if (!Array.isArray(list) || !Number.isInteger(index) || index < 0 || index >= list.length) return false;
      list.splice(index, 1);
    } else if (section === 'footerColumn') {
      var columns = state.content.footer.columns;
      if (!Array.isArray(columns) || !Number.isInteger(index) || index < 0 || index >= columns.length) return false;
      columns.splice(index, 1);
    } else if (section === 'footerLink') {
      var column = state.content.footer.columns[columnIndex];
      if (!column || !Array.isArray(column.links) || !Number.isInteger(index) || index < 0 || index >= column.links.length) return false;
      column.links.splice(index, 1);
    } else {
      return false;
    }
    afterContentMutation();
    return true;
  }

  function handlePanelClick(event) {
    var button = findActionTarget(event && event.target, 'data-cms-action');
    if (!button) return;
    var action = button.getAttribute('data-cms-action');
    var section = button.getAttribute('data-cms-section') || '';
    var index = Number(button.getAttribute('data-cms-index'));
    var column = Number(button.getAttribute('data-cms-column'));
    if (action === 'add') {
      addItem(section, Number.isInteger(column) ? column : 0);
    } else if (action === 'remove') {
      removeItem(section, index, Number.isInteger(column) ? column : 0);
    }
  }

  function handleHistoryClick(event) {
    var refresh = findActionTarget(event && event.target, 'data-cms-history-refresh');
    if (refresh) {
      loadHistory();
      return;
    }
    var rollback = findActionTarget(event && event.target, 'data-cms-rollback');
    if (rollback) {
      rollbackCms(Number(rollback.getAttribute('data-cms-rollback')));
    }
  }

  function setActiveTab(tab) {
    if (TABS.indexOf(tab) === -1) return false;
    state.activeTab = tab;
    state.previewOpen = false;
    var buttons = global.document ? global.document.querySelectorAll('#p110CmsTabs [data-cms-tab]') : [];
    Array.prototype.forEach.call(buttons, function (btn) {
      var active = btn.getAttribute('data-cms-tab') === tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    if (tab === 'history') {
      state.historyMessage = '';
      renderEditor();
      loadHistory();
    } else {
      renderEditor();
    }
    return true;
  }

  function applyStaticTranslations() {
    var root = byId(SECTION_ID);
    if (!root || typeof root.querySelectorAll !== 'function') return;
    var nodes = root.querySelectorAll('[data-i18n]');
    Array.prototype.forEach.call(nodes, function (node) {
      var key = node.getAttribute('data-i18n');
      if (!key) return;
      var current = node.textContent || '';
      var value = translate(key, current);
      if (value) node.textContent = value;
    });
  }

  function bindEvents(section) {
    var tabs = section.querySelectorAll('#p110CmsTabs [data-cms-tab]');
    Array.prototype.forEach.call(tabs, function (btn) {
      btn.addEventListener('click', function () {
        setActiveTab(btn.getAttribute('data-cms-tab'));
      });
    });

    var langSelect = byId('p110CmsLanguageSelect');
    if (langSelect) {
      langSelect.value = state.activeLang;
      langSelect.addEventListener('change', function () {
        state.activeLang = LANGUAGES.indexOf(langSelect.value) !== -1 ? langSelect.value : 'en';
        renderEditor();
      });
    }

    var panels = byId('p110CmsPanels');
    if (panels) {
      panels.addEventListener('input', handleFieldEvent);
      panels.addEventListener('change', handleFieldEvent);
      panels.addEventListener('click', handlePanelClick);
    }

    var historyPanel = byId('p110CmsHistoryPanel');
    if (historyPanel) historyPanel.addEventListener('click', handleHistoryClick);

    var previewPanel = byId('p110CmsPreviewPanel');
    if (previewPanel) {
      previewPanel.addEventListener('click', function (event) {
        var close = findActionTarget(event && event.target, 'data-cms-close-preview');
        if (close) {
          state.previewOpen = false;
          previewPanel.hidden = true;
        }
      });
    }

    var reloadBtn = byId('p110CmsReloadBtn');
    if (reloadBtn) reloadBtn.addEventListener('click', function () { loadCms(); });
    var previewBtn = byId('p110CmsPreviewBtn');
    if (previewBtn) previewBtn.addEventListener('click', function () { previewCms(); });
    var saveBtn = byId('p110CmsSaveDraftBtn');
    if (saveBtn) saveBtn.addEventListener('click', function () { saveDraft(); });
    var publishBtn = byId('p110CmsPublishBtn');
    if (publishBtn) publishBtn.addEventListener('click', function () { publishCms(); });
  }

  function init() {
    var section = byId(SECTION_ID);
    if (!section) return false;
    applyStaticTranslations();
    if (!state.initialized) {
      state.initialized = true;
      bindEvents(section);
    }
    loadCms();
    return true;
  }

  global.EMAdminCms = {
    init: init,
    load: loadCms,
    saveDraft: saveDraft,
    publish: publishCms,
    preview: previewCms,
    rollback: rollbackCms,
    loadHistory: loadHistory,
    setActiveTab: setActiveTab,
    renderEditor: renderEditor,
    getState: function () { return state; },
    defaultContent: defaultContent,
    normalizeContent: normalizeContent,
    normalizeTranslations: normalizeTranslations,
    apiRequest: apiRequest,
    formatCurrency: formatCurrency,
    LIMITS: LIMITS,
    LANGUAGES: LANGUAGES
  };

  if (global.document) {
    if (global.document.readyState === 'loading') {
      global.document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})(window);
