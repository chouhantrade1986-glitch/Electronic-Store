/**
 * ElectroMart Seller Central & Store Admin — Shared Infrastructure (Phase 12)
 * Provides universal Seller Central header, department navigation, authentication,
 * state persistence, and helper utilities.
 */

(function (global) {
  'use strict';

  const AUTH_STORAGE_KEY = 'electromart_auth_v1';
  const LOCAL_USERS_KEY = 'electromart_local_users_v1';
  const OFFLINE_ORDERS_KEY = 'electromart_offline_orders_v1';
  const CATALOG_STORAGE_KEY = 'electromart_catalog_v1';
  const AUDIT_STORAGE_KEY = 'electromart_audit_trail_v1';
  const SETTINGS_STORAGE_KEY = 'electromart_store_settings_v1';

  const API_BASE_URL = String(
    global.__ELECTROMART_CONFIG__ && global.__ELECTROMART_CONFIG__.apiBaseUrl || '/api'
  ).replace(/\/+$/, '');

  const DEPARTMENTS = [
    { id: 'dashboard', file: 'admin-dashboard.html', icon: '🏠', key: 'dept_dashboard', label: 'Dashboard', group: 'operations' },
    { id: 'orders', file: 'admin-orders.html', icon: '📦', key: 'dept_orders', label: 'Orders & Fulfillment', group: 'operations' },
    { id: 'dispatch', file: 'admin-dispatch.html', icon: '🚚', key: 'p104_dispatch_desk', label: 'Dispatch Desk', group: 'operations' },
    { id: 'logistics', file: 'admin-logistics.html', icon: '🗺️', key: 'p106_logistics_desk', label: 'Logistics & KYC', group: 'operations' },
    { id: 'listing', file: 'admin-listing.html', icon: '🏷️', key: 'dept_inventory', label: 'Inventory & Catalog', group: 'catalog' },
    { id: 'catalog-studio', file: 'admin-catalog.html', icon: '🛠️', key: 'p102_catalog_studio', label: 'Catalog Studio', group: 'catalog' },
    { id: 'analytics', file: 'admin-analytics.html', icon: '📊', key: 'dept_analytics', label: 'Sales & Analytics', group: 'insights' },
    { id: 'after-sales', file: 'admin-after-sales.html', icon: '🔄', key: 'dept_returns', label: 'Returns & Support', group: 'insights' },
    { id: 'users', file: 'admin-users.html', icon: '👥', key: 'dept_customers', label: 'Customer Accounts', group: 'insights' },
    { id: 'audit', file: 'admin-audit.html', icon: '🛡️', key: 'dept_audit', label: 'Audit Trail', group: 'governance' },
    { id: 'settings', file: 'admin-settings.html', icon: '⚙️', key: 'dept_settings', label: 'Store Settings', group: 'governance' }
  ];

  const DEPARTMENT_GROUPS = [
    { id: 'operations', key: 'admin_dept_group_operations', label: 'Operations' },
    { id: 'catalog', key: 'admin_dept_group_catalog', label: 'Catalog' },
    { id: 'insights', key: 'admin_dept_group_insights', label: 'Insights & Support' },
    { id: 'governance', key: 'admin_dept_group_governance', label: 'Governance' }
  ];

  const QUICK_ACTIONS = [
    { id: 'orders', file: 'admin-orders.html', icon: '📦', key: 'nav_orders', label: 'Orders', deptIds: ['orders'] },
    { id: 'catalog-studio', file: 'admin-catalog.html', icon: '🛠️', key: 'p102_catalog_studio', label: 'Catalog Studio', deptIds: ['catalog-studio'] },
    { id: 'add-product', file: 'admin-listing.html?action=add', icon: '➕', key: 'add_product', label: 'Add Product', deptIds: [] },
    { id: 'storefront', file: 'index.html', icon: '🛒', key: 'nav_storefront', label: 'Storefront', deptIds: [], external: true }
  ];

  function getSession() {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (e) {
      console.warn('Failed to parse auth session:', e);
    }
    // Default demo admin session for frictionless local operations
    return {
      id: 'usr_admin_default',
      name: 'Operations Admin',
      email: 'admin@electromart.in',
      role: 'admin',
      token: 'demo_admin_jwt_token'
    };
  }

  function formatCurrency(amount) {
    const num = Number(amount) || 0;
    if (global.EMCurrency && typeof global.EMCurrency.format === 'function') {
      return global.EMCurrency.format(num, { maximumFractionDigits: 0 });
    }
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(num);
  }

  function formatDate(val) {
    if (!val) return '—';
    try {
      const d = new Date(val);
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (e) {
      return String(val);
    }
  }

  function currentLanguage() {
    try {
      const raw = localStorage.getItem('electromart_lang_v1') || localStorage.getItem('electromart_lang') || 'en';
      const lang = String(raw).toLowerCase();
      return ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'].indexOf(lang) !== -1 ? lang : 'en';
    } catch (e) {
      return 'en';
    }
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function t(key, fallback) {
    try {
      const lang = currentLanguage();
      const dictionaries = [global.EM_TRANSLATIONS, global.TRANSLATIONS];
      for (let i = 0; i < dictionaries.length; i++) {
        const set = dictionaries[i];
        if (!set) continue;
        const dict = set[lang] || set.en;
        if (dict && typeof dict[key] === 'string' && dict[key].trim()) return dict[key];
      }
    } catch (e) {
      /* fall back to the English label */
    }
    if (window.EM_I18N && typeof window.EM_I18N.t === 'function') {
      const val = window.EM_I18N.t(key);
      if (val && val !== key) return val;
    }
    return fallback || key;
  }

  function renderTopbar(activeDeptId) {
    const container = document.getElementById('sellerHeaderContainer');
    if (!container) return;

    const session = getSession();
    const currentLang = currentLanguage();
    const allDepartmentsLabel = t('admin_all_departments', 'All Departments');
    const closeMenuLabel = t('admin_close_menu', 'Close menu');
    const navMenuLabel = t('admin_nav_menu_label', 'Seller Central navigation');

    const languages = [
      { code: 'en', label: 'English - EN' },
      { code: 'hi', label: 'हिन्दी - HI' },
      { code: 'ta', label: 'தமிழ் - TA' },
      { code: 'te', label: 'తెలుగు - TE' },
      { code: 'mr', label: 'मराठी - MR' },
      { code: 'bn', label: 'বাংলা - BN' },
      { code: 'kn', label: 'ಕನ್ನಡ - KN' },
      { code: 'ml', label: 'മലയാളം - ML' },
      { code: 'ur', label: 'اردو - UR' },
      { code: 'pa', label: 'ਪੰਜਾਬੀ - PA' },
      { code: 'gu', label: 'ગુજરાતી - GU' }
    ];

    const activeDept = DEPARTMENTS.find(dept => dept.id === activeDeptId) || DEPARTMENTS[0];
    const activeDeptLabel = t(activeDept.key, activeDept.label);
    const quickActionsLabel = t('quick_actions', 'Quick Actions');

    const quickActionsHtml = QUICK_ACTIONS.map(action => {
      const isActive = action.deptIds.indexOf(activeDeptId) !== -1;
      const label = t(action.key, action.label);
      const targetAttrs = action.external ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `
        <a href="${action.file}" class="dept-quick-action ${isActive ? 'active' : ''}" data-quick-action="${action.id}" title="${escapeHtml(label)}"${targetAttrs}>
          <span class="dept-icon" aria-hidden="true">${action.icon}</span>
          <span class="dept-label" data-i18n="${action.key}">${escapeHtml(label)}</span>
        </a>
      `;
    }).join('');

    const drawerGroupsHtml = DEPARTMENT_GROUPS.map(group => {
      const groupDepartments = DEPARTMENTS.filter(dept => dept.group === group.id);
      return `
        <section class="admin-dept-group" aria-labelledby="adminDeptGroup_${group.id}">
          <h3 class="admin-dept-group-title" id="adminDeptGroup_${group.id}">${escapeHtml(t(group.key, group.label))}</h3>
          <ul class="admin-dept-group-list">
            ${groupDepartments.map(dept => {
              const isActive = dept.id === activeDeptId;
              const label = t(dept.key, dept.label);
              return `
                <li>
                  <a href="${dept.file}" class="admin-dept-link ${isActive ? 'active' : ''}" data-dept="${dept.id}" ${isActive ? 'aria-current="page"' : ''}>
                    <span class="dept-icon" aria-hidden="true">${dept.icon}</span>
                    <span class="dept-label">${escapeHtml(label)}</span>
                  </a>
                </li>
              `;
            }).join('')}
          </ul>
        </section>
      `;
    }).join('');

    container.innerHTML = `
      <header class="amz-seller-topbar" role="banner">
        <div class="amz-seller-topbar-left">
          <a href="admin-dashboard.html" class="amz-seller-brand" title="ElectroMart Seller Central">
            <span class="brand-text">ElectroMart</span>
            <span class="seller-tag" data-i18n="seller_central">${escapeHtml(t('seller_central', 'Seller Central'))}</span>
          </a>
          <div class="amz-seller-marketplace" title="Marketplace: India">
            <span class="mp-flag">🇮🇳</span>
            <span class="mp-name">India</span>
          </div>
        </div>

        <div class="amz-seller-topbar-search">
          <div class="amz-search-box">
            <span class="search-icon" aria-hidden="true">🔍</span>
            <input type="search" id="amzGlobalSearchInput" placeholder="Search orders, catalog, ASIN/SKU, customers..." aria-label="Global Seller Search" />
          </div>
        </div>

        <div class="amz-seller-topbar-right">
          <!-- Language Selector -->
          <div class="amz-seller-lang-wrap">
            <span class="globe-icon" aria-hidden="true">🌐</span>
            <select id="amzSellerLangSelect" aria-label="Change Language">
              ${languages.map(l => `<option value="${l.code}" ${l.code === currentLang ? 'selected' : ''}>${l.label}</option>`).join('')}
            </select>
          </div>

          <!-- Storefront Quick Link -->
          <a href="index.html" class="amz-seller-link" target="_blank" rel="noopener noreferrer" title="Open Customer Storefront">
            <span>🛒</span>
            <span class="link-label">Storefront</span>
          </a>

          <!-- Staff Profile Dropdown -->
          <div class="amz-seller-profile" id="sellerProfileMenu">
            <button type="button" class="profile-btn" id="sellerProfileBtn" aria-expanded="false" aria-haspopup="true">
              <span class="avatar">👤</span>
              <span class="staff-name">${escapeHtml(session.name || 'Admin')}</span>
              <span class="chevron">▾</span>
            </button>
            <div class="profile-dropdown" id="sellerProfileDropdown" hidden>
              <div class="dropdown-header">
                <strong>${escapeHtml(session.name || 'Operations Staff')}</strong>
                <small>${escapeHtml(session.email || 'admin@electromart.in')}</small>
                <span class="role-badge">Admin</span>
              </div>
              <ul class="dropdown-links">
                <li><a href="account.html">My Store Account</a></li>
                <li><a href="admin-settings.html">Store Settings</a></li>
                <li><hr /></li>
                <li><a href="javascript:void(0)" id="sellerSignOutBtn" class="danger-link">Sign Out</a></li>
              </ul>
            </div>
          </div>
        </div>
      </header>

      <!-- Seller Central Department Bar: All Departments trigger + breadcrumb + full-text quick actions -->
      <nav class="amz-seller-dept-nav" aria-label="${escapeHtml(navMenuLabel)}">
        <div class="dept-nav-bar">
          <button type="button" class="dept-drawer-trigger" id="adminDeptDrawerTrigger" aria-controls="adminDeptDrawer" aria-expanded="false" aria-haspopup="dialog">
            <span class="dept-trigger-icon" aria-hidden="true">☰</span>
            <span class="dept-trigger-label">${escapeHtml(allDepartmentsLabel)}</span>
          </button>
          <div class="dept-nav-breadcrumb" aria-label="${escapeHtml(t('seller_central', 'Seller Central'))}">
            <span class="dept-breadcrumb-root" data-i18n="seller_central">${escapeHtml(t('seller_central', 'Seller Central'))}</span>
            <span class="dept-breadcrumb-sep" aria-hidden="true">›</span>
            <span class="dept-breadcrumb-current" data-i18n="${activeDept.key}" aria-current="page">${escapeHtml(activeDeptLabel)}</span>
          </div>
          <div class="dept-nav-actions" role="group" aria-label="${escapeHtml(quickActionsLabel)}">
            ${quickActionsHtml}
          </div>
        </div>
      </nav>

      <!-- Shared All Departments Slide-Out Drawer -->
      <div class="admin-dept-drawer-backdrop" id="adminDeptDrawerBackdrop" hidden></div>
      <aside class="admin-dept-drawer" id="adminDeptDrawer" role="dialog" aria-modal="true" aria-labelledby="adminDeptDrawerTitle" hidden>
        <div class="admin-dept-drawer-head">
          <div>
            <span class="admin-dept-drawer-eyebrow">ElectroMart Seller Central</span>
            <h2 id="adminDeptDrawerTitle">${escapeHtml(allDepartmentsLabel)}</h2>
          </div>
          <button type="button" class="admin-dept-drawer-close" id="adminDeptDrawerClose" aria-label="${escapeHtml(closeMenuLabel)}">✕</button>
        </div>
        <div class="admin-dept-drawer-body">
          ${drawerGroupsHtml}
        </div>
      </aside>
    `;

    // Hook events
    const langSelect = document.getElementById('amzSellerLangSelect');
    if (langSelect) {
      langSelect.addEventListener('change', (e) => {
        const lang = e.target.value;
        localStorage.setItem('electromart_lang', lang);
        localStorage.setItem('electromart_lang_v1', lang);
        if (window.EM_I18N && typeof window.EM_I18N.setLanguage === 'function') {
          window.EM_I18N.setLanguage(lang);
        }
        window.location.reload();
      });
    }

    const profileBtn = document.getElementById('sellerProfileBtn');
    const profileDropdown = document.getElementById('sellerProfileDropdown');
    if (profileBtn && profileDropdown) {
      profileBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = !profileDropdown.hidden;
        profileDropdown.hidden = isOpen;
        profileBtn.setAttribute('aria-expanded', String(!isOpen));
      });
      document.addEventListener('click', () => {
        if (!profileDropdown.hidden) {
          profileDropdown.hidden = true;
          profileBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }

    const drawerTrigger = document.getElementById('adminDeptDrawerTrigger');
    const drawer = document.getElementById('adminDeptDrawer');
    const drawerBackdrop = document.getElementById('adminDeptDrawerBackdrop');
    const drawerClose = document.getElementById('adminDeptDrawerClose');
    if (drawerTrigger && drawer && drawerBackdrop) {
      const setDrawerOpen = (open) => {
        drawer.hidden = !open;
        drawerBackdrop.hidden = !open;
        document.body.classList.toggle('admin-dept-drawer-open', open);
        drawerTrigger.setAttribute('aria-expanded', String(open));
        if (open) {
          const focusTarget = drawer.querySelector('.admin-dept-link.active') || drawer.querySelector('.admin-dept-link') || drawerClose;
          if (focusTarget && typeof focusTarget.focus === 'function') {
            setTimeout(() => focusTarget.focus(), 0);
          }
        } else if (drawer.contains(document.activeElement) && typeof drawerTrigger.focus === 'function') {
          drawerTrigger.focus();
        }
      };
      drawerTrigger.addEventListener('click', () => setDrawerOpen(drawer.hidden));
      if (drawerClose) drawerClose.addEventListener('click', () => setDrawerOpen(false));
      drawerBackdrop.addEventListener('click', () => setDrawerOpen(false));
      drawer.querySelectorAll('.admin-dept-link').forEach((link) => {
        link.addEventListener('click', () => setDrawerOpen(false));
      });
      if (!global.__emAdminDeptDrawerKeydownBound) {
        global.__emAdminDeptDrawerKeydownBound = true;
        document.addEventListener('keydown', (e) => {
          if (e.key !== 'Escape') return;
          const openDrawer = document.getElementById('adminDeptDrawer');
          const openBackdrop = document.getElementById('adminDeptDrawerBackdrop');
          const trigger = document.getElementById('adminDeptDrawerTrigger');
          if (!openDrawer || openDrawer.hidden) return;
          openDrawer.hidden = true;
          if (openBackdrop) openBackdrop.hidden = true;
          document.body.classList.remove('admin-dept-drawer-open');
          if (trigger) {
            trigger.setAttribute('aria-expanded', 'false');
            if (typeof trigger.focus === 'function') trigger.focus();
          }
        });
      }
    }

    const signOutBtn = document.getElementById('sellerSignOutBtn');
    if (signOutBtn) {
      signOutBtn.addEventListener('click', () => {
        localStorage.removeItem(AUTH_STORAGE_KEY);
        window.location.href = 'auth.html?mode=admin&redirect=admin-dashboard.html';
      });
    }

    // Global search handler
    const globalSearchInput = document.getElementById('amzGlobalSearchInput');
    if (globalSearchInput) {
      globalSearchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const q = globalSearchInput.value.trim();
          if (q) {
            window.location.href = `admin-orders.html?search=${encodeURIComponent(q)}`;
          }
        }
      });
    }
  }

  function showToast(message, type = 'info') {
    let stack = document.getElementById('amzSellerToastStack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'amzSellerToastStack';
      stack.className = 'amz-seller-toast-stack';
      document.body.appendChild(stack);
    }
    const toast = document.createElement('div');
    toast.className = `amz-seller-toast toast-${type}`;
    toast.innerHTML = `
      <span class="toast-icon">${type === 'success' ? '✓' : type === 'error' ? '⚠️' : 'ℹ️'}</span>
      <span class="toast-text">${message}</span>
    `;
    stack.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('fade-out');
      setTimeout(() => toast.remove(), 400);
    }, 3500);
  }

  // Record Admin Audit Trail
  function recordAudit(action, category, target, summary) {
    const session = getSession();
    const entry = {
      id: `aud_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      timestamp: new Date().toISOString(),
      actor: session.name || session.email || 'Admin Staff',
      category: category || 'general',
      action: action || 'MUTATION',
      target: target || 'system',
      summary: summary || ''
    };

    try {
      const raw = localStorage.getItem(AUDIT_STORAGE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      list.unshift(entry);
      if (list.length > 200) list.pop();
      localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(list));
    } catch (e) {
      console.warn('Failed to persist audit log:', e);
    }
    return entry;
  }

  // Load Seed Orders if none exist
  function getSeedOrders() {
    return [
      {
        id: 'ORD-IN-2026-9081',
        createdAt: new Date(Date.now() - 3600000 * 2).toISOString(),
        customer: { name: 'Rahul Sharma', email: 'rahul.s@example.com', phone: '+91 98765 43210', city: 'New Delhi', pincode: '110001' },
        items: [{ id: 'LAP-ASUS-ROG16', name: 'ASUS ROG Strix G16 Gaming Laptop', price: 119990, quantity: 1 }],
        total: 119990,
        paymentMethod: 'UPI',
        paymentStatus: 'paid',
        status: 'pending',
        trackingNumber: '',
        courier: 'Easy Ship Standard'
      },
      {
        id: 'ORD-IN-2026-9080',
        createdAt: new Date(Date.now() - 3600000 * 5).toISOString(),
        customer: { name: 'Priya Patel', email: 'priya.p@example.com', phone: '+91 98111 22233', city: 'Ahmedabad', pincode: '380015' },
        items: [{ id: 'MOB-SAM-S24U', name: 'Samsung Galaxy S24 Ultra 5G (Titanium Gray)', price: 129999, quantity: 1 }],
        total: 129999,
        paymentMethod: 'Credit Card',
        paymentStatus: 'paid',
        status: 'shipped',
        trackingNumber: 'EM-IN-7821904',
        courier: 'Delhivery Air'
      },
      {
        id: 'ORD-IN-2026-9079',
        createdAt: new Date(Date.now() - 3600000 * 12).toISOString(),
        customer: { name: 'Vikram Mehta', email: 'vikram.m@example.com', phone: '+91 97234 56789', city: 'Mumbai', pincode: '400001' },
        items: [{ id: 'ACC-LOGI-MXM3S', name: 'Logitech MX Master 3S Wireless Mouse', price: 8995, quantity: 1 }],
        total: 8995,
        paymentMethod: 'Net Banking',
        paymentStatus: 'paid',
        status: 'delivered',
        trackingNumber: 'EM-IN-7821855',
        courier: 'Blue Dart Express'
      },
      {
        id: 'ORD-IN-2026-9078',
        createdAt: new Date(Date.now() - 3600000 * 26).toISOString(),
        customer: { name: 'Ananya Roy', email: 'ananya.roy@example.com', phone: '+91 99001 23456', city: 'Kolkata', pincode: '700001' },
        items: [{ id: 'AUD-SONY-WH1000XM5', name: 'Sony WH-1000XM5 Noise Canceling Headphones', price: 29990, quantity: 1 }],
        total: 29990,
        paymentMethod: 'UPI',
        paymentStatus: 'paid',
        status: 'delivered',
        trackingNumber: 'EM-IN-7821720',
        courier: 'Easy Ship Express'
      },
      {
        id: 'ORD-IN-2026-9077',
        createdAt: new Date(Date.now() - 3600000 * 48).toISOString(),
        customer: { name: 'Siddharth Iyer', email: 'siddharth.i@example.com', phone: '+91 98450 12345', city: 'Bengaluru', pincode: '560001' },
        items: [{ id: 'KEY-COR-K70', name: 'Corsair K70 RGB Mechanical Keyboard', price: 12499, quantity: 1 }],
        total: 12499,
        paymentMethod: 'Cash on Delivery',
        paymentStatus: 'pending',
        status: 'pending',
        trackingNumber: '',
        courier: 'Easy Ship Standard'
      }
    ];
  }

  function getOrders() {
    try {
      const raw = localStorage.getItem(OFFLINE_ORDERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.warn('Failed reading offline orders:', e);
    }
    const seed = getSeedOrders();
    localStorage.setItem(OFFLINE_ORDERS_KEY, JSON.stringify(seed));
    return seed;
  }

  function saveOrders(orders) {
    try {
      localStorage.setItem(OFFLINE_ORDERS_KEY, JSON.stringify(orders));
    } catch (e) {
      console.warn('Failed saving offline orders:', e);
    }
  }

  // Load Seed Catalog
  function getCatalog() {
    try {
      const raw = localStorage.getItem(CATALOG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}

    if (Array.isArray(window.EM_CATALOG) && window.EM_CATALOG.length > 0) {
      return window.EM_CATALOG;
    }
    return [];
  }

  // Public API
  global.EM_ADMIN = {
    API_BASE_URL,
    DEPARTMENTS,
    getSession,
    renderTopbar,
    formatCurrency,
    formatDate,
    showToast,
    recordAudit,
    getOrders,
    saveOrders,
    getCatalog,
    t
  };

})(window);
