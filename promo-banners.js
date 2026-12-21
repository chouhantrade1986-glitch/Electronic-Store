/**
 * ElectroMart Storefront Promo Banners & Homepage Hero Carousel (Phase 95)
 * --------------------------------------------------------------------------
 * Replaces the static hero carousel script with one external controller that
 * always boots the shipped static fallback slides, then asks the public
 * endpoint `GET /api/banners` for active campaigns created in Seller Central.
 * When active managed banners exist they are rendered with DOM APIs only
 * (validated https:// / relative CTA links, textContent copy) and the static
 * markup remains the fallback whenever the API is offline or empty.
 */
(function () {
  'use strict';

  var VARIANTS = ['night', 'sunrise', 'ocean'];
  var AUTOPLAY_MS = 4000;

  var state = {
    slides: [],
    current: 0,
    timer: null,
    initialized: false,
    managed: false,
    destroyed: false,
    visibilityHandler: null,
    mediaQuery: null,
    mediaHandler: null,
    pageHideHandler: null
  };

  function translate(key, fallback) {
    try {
      var lang = String(
        window.localStorage.getItem('electromart_lang_v1') ||
        window.localStorage.getItem('electromart_lang') ||
        'en'
      ).toLowerCase();
      var sets = [window.EM_TRANSLATIONS, window.TRANSLATIONS];
      for (var s = 0; s < sets.length; s += 1) {
        var set = sets[s];
        if (set && set[lang] && typeof set[lang][key] === 'string' && set[lang][key]) return set[lang][key];
        if (set && set.en && typeof set.en[key] === 'string' && set.en[key]) return set.en[key];
      }
    } catch (error) {}
    return fallback || key;
  }

  function resolveApiBase() {
    var configured = window.__ELECTROMART_CONFIG__ && window.__ELECTROMART_CONFIG__.apiBaseUrl;
    if (configured) return String(configured).replace(/\/+$/, '');
    try {
      if (window.location && window.location.protocol && window.location.protocol !== 'file:') {
        return String(window.location.origin || (window.location.protocol + '//' + window.location.host)).replace(/\/+$/, '') + '/api';
      }
    } catch (error) {}
    return '/api';
  }

  function carouselElement() {
    return document.getElementById('heroCarousel');
  }

  function querySlides() {
    var carousel = carouselElement();
    if (!carousel) return [];
    return Array.prototype.slice.call(carousel.querySelectorAll('.hero-slide'));
  }

  function isSafeBannerLink(value) {
    var raw = String(value || '').replace(/[\u0000-\u001f\u007f]+/g, '').trim();
    if (!raw) return true;
    if (raw.length > 500) return false;
    if (/[\s"'<>`\\]/.test(raw)) return false;
    if (raw.startsWith('//')) return false;
    var schemeMatch = raw.match(/^([a-z][a-z0-9+.-]*):/i);
    if (schemeMatch) {
      var scheme = schemeMatch[1].toLowerCase();
      return scheme === 'http' || scheme === 'https';
    }
    return /^(?:\.{0,2}\/|\?|#|[a-z0-9][a-z0-9._~!$&'()*+,;=:@%-]*\.html(?:[?#].*)?$)/i.test(raw);
  }

  function isExternalLink(link) {
    return /^https?:\/\//i.test(String(link || '').trim());
  }

  function normalizeBanner(input) {
    var src = input && typeof input === 'object' ? input : {};
    var link = String(src.ctaLink || '').trim();
    if (!link || !isSafeBannerLink(link)) link = 'products.html';
    return {
      id: String(src.id || ''),
      title: String(src.title || '').trim().slice(0, 120),
      subtitle: String(src.subtitle || '').trim().slice(0, 240),
      badge: String(src.badge || '').trim().slice(0, 48),
      ctaLabel: String(src.ctaLabel || '').trim().slice(0, 60) || translate('p95_banner_default_cta', 'Shop Now'),
      ctaLink: link,
      active: src.active !== false
    };
  }

  function prefersReducedMotion() {
    try {
      return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (error) {
      return false;
    }
  }

  function stopAuto() {
    if (state.timer !== null) {
      clearInterval(state.timer);
      state.timer = null;
    }
  }

  function startAuto() {
    if (state.destroyed) return;
    if (prefersReducedMotion()) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!Array.isArray(state.slides) || state.slides.length <= 1) return;
    stopAuto();
    state.timer = setInterval(function () {
      showSlide((state.current + 1) % state.slides.length);
    }, AUTOPLAY_MS);
  }

  function showSlide(index) {
    if (!Array.isArray(state.slides) || !state.slides.length) return;
    var total = state.slides.length;
    var next = ((Number(index) || 0) % total + total) % total;
    state.slides.forEach(function (slide, i) {
      slide.classList.toggle('active', i === next);
      slide.classList.toggle('fade-in', i === next);
      slide.setAttribute('aria-hidden', i === next ? 'false' : 'true');
    });
    state.current = next;
    renderIndicators();
  }

  function renderIndicators() {
    var indicators = document.getElementById('heroIndicators');
    if (!indicators) return;
    indicators.textContent = '';
    state.slides.forEach(function (_, i) {
      var dot = document.createElement('span');
      dot.className = 'dot' + (i === state.current ? ' active' : '');
      dot.setAttribute('role', 'button');
      dot.setAttribute('tabindex', '0');
      dot.setAttribute('aria-label', translate('p95_banner_slide_label', 'Slide') + ' ' + (i + 1));
      dot.addEventListener('click', function () {
        showSlide(i);
        stopAuto();
        startAuto();
      });
      dot.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          showSlide(i);
          stopAuto();
          startAuto();
        }
      });
      indicators.appendChild(dot);
    });
  }

  function handlePrev() {
    showSlide((state.current - 1 + state.slides.length) % state.slides.length);
    stopAuto();
    startAuto();
  }

  function handleNext() {
    showSlide((state.current + 1) % state.slides.length);
    stopAuto();
    startAuto();
  }

  function destroy() {
    state.destroyed = true;
    stopAuto();
    if (state.visibilityHandler) {
      document.removeEventListener('visibilitychange', state.visibilityHandler);
      state.visibilityHandler = null;
    }
    if (state.mediaQuery && state.mediaHandler) {
      try { state.mediaQuery.removeEventListener('change', state.mediaHandler); } catch (error) {}
      state.mediaHandler = null;
    }
    if (state.pageHideHandler) {
      window.removeEventListener('pagehide', state.pageHideHandler);
      state.pageHideHandler = null;
    }
  }

  function initCarousel() {
    var carousel = carouselElement();
    if (!carousel) return;
    state.destroyed = false;
    state.slides = querySlides();
    if (!state.slides.length) return;

    var prevBtn = carousel.querySelector('.hero-prev');
    var nextBtn = carousel.querySelector('.hero-next');
    if (state.initialized) {
      showSlide(state.current);
      startAuto();
      return;
    }
    state.initialized = true;

    if (prevBtn) prevBtn.addEventListener('click', handlePrev);
    if (nextBtn) nextBtn.addEventListener('click', handleNext);

    state.visibilityHandler = function () {
      if (document.hidden) stopAuto();
      else startAuto();
    };
    document.addEventListener('visibilitychange', state.visibilityHandler);

    try {
      if (window.matchMedia) {
        state.mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
        state.mediaHandler = function () {
          stopAuto();
          startAuto();
        };
        if (typeof state.mediaQuery.addEventListener === 'function') {
          state.mediaQuery.addEventListener('change', state.mediaHandler);
        }
      }
    } catch (error) {}

    state.pageHideHandler = function () {
      stopAuto();
    };
    window.addEventListener('pagehide', state.pageHideHandler);

    showSlide(0);
    startAuto();
  }

  function buildManagedSlide(banner, index, templateImages) {
    var slide = document.createElement('div');
    slide.className = 'hero-slide em-promo-slide index-inline-style-001' +
      (index === 0 ? ' active fade-in' : '');
    slide.setAttribute('data-hero-variant', VARIANTS[index % VARIANTS.length]);
    slide.setAttribute('data-promo-banner', 'true');
    if (banner.id) slide.setAttribute('data-banner-id', banner.id);
    slide.setAttribute('aria-hidden', index === 0 ? 'false' : 'true');

    var content = document.createElement('div');
    content.className = 'hero-content';

    if (banner.badge) {
      var badge = document.createElement('span');
      badge.className = 'em-hero-badge';
      badge.textContent = banner.badge;
      content.appendChild(badge);
    }

    var heading = document.createElement('h1');
    heading.className = 'index-inline-style-002';
    heading.textContent = banner.title;
    content.appendChild(heading);

    var copy = document.createElement('p');
    copy.className = 'index-inline-style-003';
    copy.textContent = banner.subtitle || '';
    content.appendChild(copy);

    var cta = document.createElement('a');
    cta.className = 'em-promo-cta';
    cta.setAttribute('href', banner.ctaLink || 'products.html');
    cta.textContent = banner.ctaLabel || translate('p95_banner_default_cta', 'Shop Now');
    if (isExternalLink(banner.ctaLink)) {
      cta.setAttribute('target', '_blank');
      cta.setAttribute('rel', 'noopener noreferrer');
    }
    content.appendChild(cta);
    slide.appendChild(content);

    if (templateImages.length) {
      var template = templateImages[index % templateImages.length];
      var visual = template.cloneNode(true);
      visual.setAttribute('alt', banner.title || 'ElectroMart offer');
      visual.setAttribute('decoding', 'async');
      visual.setAttribute('loading', index === 0 ? 'eager' : 'lazy');
      if (index === 0) visual.setAttribute('fetchpriority', 'high');
      else visual.removeAttribute('fetchpriority');
      visual.setAttribute('width', visual.getAttribute('width') || '1600');
      visual.setAttribute('height', visual.getAttribute('height') || '1200');
      slide.appendChild(visual);
    }

    return slide;
  }

  function applyManagedBanners(rawBanners) {
    var carousel = carouselElement();
    if (!carousel) return false;
    var banners = (Array.isArray(rawBanners) ? rawBanners : [])
      .map(normalizeBanner)
      .filter(function (banner) { return banner.active === true && banner.title; });
    if (!banners.length) return false;

    var existingSlides = querySlides();
    if (!existingSlides.length) return false;
    var templateImages = [];
    existingSlides.forEach(function (slide) {
      var img = slide.querySelector('img');
      if (img) templateImages.push(img);
    });

    stopAuto();
    var prevBtn = carousel.querySelector('.hero-prev');
    var indicators = document.getElementById('heroIndicators');
    var fragment = document.createDocumentFragment();
    banners.forEach(function (banner, index) {
      fragment.appendChild(buildManagedSlide(banner, index, templateImages));
    });

    existingSlides.forEach(function (slide) {
      if (slide.parentNode) slide.parentNode.removeChild(slide);
    });

    var anchor = prevBtn || indicators || null;
    if (anchor && anchor.parentNode === carousel) carousel.insertBefore(fragment, anchor);
    else carousel.appendChild(fragment);

    state.managed = true;
    state.slides = querySlides();
    state.current = 0;
    showSlide(0);
    startAuto();
    return true;
  }

  async function loadManagedBanners() {
    if (typeof window.fetch !== 'function') return false;
    try {
      var response = await window.fetch(resolveApiBase() + '/banners', {
        method: 'GET',
        headers: { Accept: 'application/json' }
      });
      if (!response || !response.ok) return false;
      var payload = await response.json();
      var banners = payload && Array.isArray(payload.banners) ? payload.banners : [];
      if (!banners.length) return false;
      return applyManagedBanners(banners);
    } catch (error) {
      // Keep the shipped static hero slides on any network failure.
      return false;
    }
  }

  function boot() {
    initCarousel();
    if (typeof window.fetch === 'function') {
      loadManagedBanners();
    }
  }

  window.EMPromoBanners = {
    init: initCarousel,
    loadManagedBanners: loadManagedBanners,
    applyManagedBanners: applyManagedBanners,
    isSafeBannerLink: isSafeBannerLink,
    normalizeBanner: normalizeBanner,
    showSlide: showSlide,
    getState: function () {
      return {
        current: state.current,
        managed: state.managed,
        slides: state.slides.length,
        initialized: state.initialized
      };
    },
    destroy: destroy
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
