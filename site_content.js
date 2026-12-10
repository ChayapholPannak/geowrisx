/* GeoWrisX — site content layer.
   Reads data/content.json (the published defaults) and merges any edits the
   admin panel saved into localStorage (gwx_content). Every element that
   carries a data-gwx hook is then updated in place, so the static HTML stays
   usable on its own (no JS = original copy, JS = edited copy). */
(function () {
  'use strict';

  var KEY = 'gwx_content';
  var DEFAULTS = {
    version: 2,
    site: { name: 'GeoWrisX', tagline: '', accent: '#125e71', announce: '', announceHref: '', footer: '', contactEmail: '', contactPhone: '', contactLine: '' },
    home: { heroLead: '', stats: [], features: [] }
  };

  function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

  function merge(base, patch) {
    var out = Array.isArray(base) ? base.slice() : (isObj(base) ? JSON.parse(JSON.stringify(base)) : base);
    if (!isObj(patch)) return patch === undefined ? out : patch;
    Object.keys(patch).forEach(function (k) {
      var v = patch[k];
      if (v === undefined || v === null) return;
      out[k] = (isObj(v) && isObj(out[k])) ? merge(out[k], v) : v;
    });
    return out;
  }

  function readLocal() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; }
  }

  function readFile() {
    return fetch('data/content.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .catch(function () { return {}; });
  }

  function shade(hex, pct) {
    var m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
    if (!m) return hex;
    var n = [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)].map(function (c) {
      var d = pct < 0 ? 0 : 255, p = Math.abs(pct) / 100;
      return Math.round((d - c) * p + c);
    });
    return '#' + n.map(function (c) { return ('0' + c.toString(16)).slice(-2); }).join('');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var annStyleAdded = false;
  function ensureAnnStyle() {
    if (annStyleAdded) return;
    annStyleAdded = true;
    var s = document.createElement('style');
    s.textContent =
      '.gwx-ann{position:relative;z-index:30;display:flex;gap:10px;align-items:center;justify-content:center;' +
      'padding:9px 18px;font-size:14px;font-weight:600;line-height:1.4;text-align:center;' +
      'color:#fff;background:linear-gradient(135deg,var(--accent,#125e71),var(--accent2,#1b7d8f));}' +
      '.gwx-ann[hidden]{display:none}' +
      '.gwx-ann a{color:#fff;text-decoration:underline;text-underline-offset:2px}' +
      '.gwx-ann .x{position:absolute;right:10px;top:50%;transform:translateY(-50%);border:0;background:transparent;' +
      'color:#fff;font-size:18px;line-height:1;cursor:pointer;opacity:.8;padding:4px 8px}' +
      '.gwx-ann .x:hover{opacity:1}' +
      '@media print{.gwx-ann{display:none}}';
    document.head.appendChild(s);
  }

  var lastContent = null;

  function isEn() {
    return (window.GWX_I18N && window.GWX_I18N.lang === 'en') || document.documentElement.lang === 'en';
  }

  function pick(obj, thKey, enKey) {
    if (!obj) return '';
    if (isEn() && obj[enKey]) return obj[enKey];
    return obj[thKey] || '';
  }

  function renderLists(c) {
    var home = (c && c.home) || {};
    var statBox = document.querySelector('[data-gwx-list="home.stats"]');
    if (statBox && Array.isArray(home.stats) && home.stats.length) {
      statBox.innerHTML = home.stats.map(function (s) {
        return '<div class="stat"><b>' + esc(pick(s, 'value', 'value_en') || s.value) + '</b><small>' +
          esc(pick(s, 'label', 'label_en') || s.label) + '</small></div>';
      }).join('');
    }
    var featBox = document.querySelector('[data-gwx-list="home.features"]');
    if (featBox && Array.isArray(home.features) && home.features.length) {
      featBox.innerHTML = home.features.map(function (f) {
        return '<div class="feat"><div class="ic" style="background:' + esc(f.tint || '#eef4f2') + '">' +
          esc(f.icon || '•') + '</div><b>' + esc(pick(f, 'title', 'title_en') || f.title) + '</b><p>' +
          esc(pick(f, 'text', 'text_en') || f.text) + '</p></div>';
      }).join('');
    }
  }

  document.addEventListener('gwxlang', function () { if (lastContent) renderLists(lastContent); });

  function apply(c) {
    lastContent = c;
    var site = c.site || {};
    var home = c.home || {};

    /* brand name everywhere it is tagged */
    var name = site.name || 'GeoWrisX';
    [].forEach.call(document.querySelectorAll('[data-gwx="site.name"]'), function (el) { el.textContent = name; });
    var t = document.title || '';
    if (t.indexOf('GeoWrisX') === 0) document.title = t.replace(/^GeoWrisX/, name);

    [].forEach.call(document.querySelectorAll('[data-gwx="site.tagline"]'), function (el) {
      el.textContent = pick(site, 'tagline', 'tagline_en');
    });
    [].forEach.call(document.querySelectorAll('[data-gwx="site.footer"]'), function (el) {
      el.textContent = pick(site, 'footer', 'footer_en');
    });
    [].forEach.call(document.querySelectorAll('[data-gwx="home.heroLead"]'), function (el) {
      var lead = pick(home, 'heroLead', 'heroLead_en');
      if (lead) el.textContent = lead;
    });

    /* keep the SEO description in step with the tagline */
    var activeTagline = pick(site, 'tagline', 'tagline_en');
    if (activeTagline) {
      var desc = document.querySelector('meta[name="description"]');
      if (desc) desc.setAttribute('content', name + ' — ' + activeTagline);
      var ogd = document.querySelector('meta[property="og:description"]');
      if (ogd) ogd.setAttribute('content', name + ' — ' + activeTagline);
    }

    /* brand colour */
    if (site.accent && /^#[0-9a-f]{6}$/i.test(site.accent)) {
      var r = document.documentElement.style;
      r.setProperty('--accent', site.accent);
      r.setProperty('--accent2', shade(site.accent, 18));
      /* derive the soft tint from the current theme surface so dark mode stays readable */
      r.setProperty('--accent-soft', 'color-mix(in srgb, ' + site.accent + ' 18%, var(--panel, #fff))');
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', site.accent);
    }

    /* stats + features (language-aware) */
    renderLists(c);

    /* contact links */
    [].forEach.call(document.querySelectorAll('[data-gwx-href]'), function (el) {
      var path = el.getAttribute('data-gwx-href').split('.'), v = c;
      path.forEach(function (p) { v = v && v[p]; });
      if (!v) { el.hidden = true; return; }
      el.hidden = false;
      var kind = el.getAttribute('data-gwx-kind') || 'href';
      if (kind === 'email') el.setAttribute('href', 'mailto:' + v);
      else if (kind === 'tel') el.setAttribute('href', 'tel:' + String(v).replace(/[^\d+]/g, ''));
      else el.setAttribute('href', v);
      if (!el.textContent.trim()) el.textContent = v;
    });

    /* announcement bar */
    ensureAnnStyle();
    var ann = document.getElementById('gwxAnn');
    if (!ann) {
      ann = document.createElement('div');
      ann.id = 'gwxAnn';
      ann.className = 'gwx-ann';
      var host = document.getElementById('appmain') || document.body;
      host.insertBefore(ann, host.firstChild);
    }
    var msg = (site.announce || '').trim();
    var seen = '';
    try { seen = sessionStorage.getItem('gwx_ann_seen') || ''; } catch (e) {}
    if (msg && seen !== msg) {
      ann.innerHTML = '';
      var span = document.createElement('span');
      span.textContent = msg;
      if (site.announceHref) {
        var a = document.createElement('a');
        a.href = site.announceHref;
        a.textContent = msg;
        a.style.marginLeft = '6px';
        span.textContent = '';
        ann.appendChild(a);
      } else {
        ann.appendChild(span);
      }
      var x = document.createElement('button');
      x.className = 'x';
      x.type = 'button';
      x.setAttribute('aria-label', 'ปิดประกาศ');
      x.textContent = '×';
      x.onclick = function () {
        ann.hidden = true;
        try { sessionStorage.setItem('gwx_ann_seen', msg); } catch (e) {}
      };
      ann.appendChild(x);
      ann.hidden = false;
      document.documentElement.style.setProperty('--gwx-ann-h', ann.offsetHeight + 'px');
    } else {
      ann.hidden = true;
      ann.textContent = '';
    }

    window.GWX_CONTENT = c;
  }

  function boot() {
    readFile().then(function (file) {
      var merged = merge(merge(DEFAULTS, file || {}), readLocal() || {});
      apply(merged);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* editing in another tab updates this one */
  window.addEventListener('storage', function (e) { if (e.key === KEY) boot(); });
  document.addEventListener('gwx:refresh', boot);
})();
