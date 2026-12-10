/* GeoWrisX Admin — control panel logic.
   Static-host friendly: edits live in localStorage and are applied by
   site_content.js. When server.py is running, "Publish" writes the same JSON
   to data/content.json after a server-side Basic-auth check. */
(function () {
  'use strict';

  var ADMIN_USER = 'GeoWrisX';
  var DEFAULT_HASH = '172f7e385617c6f6ae74b7136fd2f08662ecc5963b6ae6f723666a6467e4d7d4'; // sha256('CCLP001')
  var K = {
    session: 'gwx_admin_session',
    hash: 'gwx_admin_hash',
    content: 'gwx_content',
    shops: 'gwx_shops',
    batches: 'gwx_batches',
    theme: 'gwx_admin_theme',
    tries: 'gwx_admin_tries',
    gh: 'gwx_gh'
  };
  var SESSION_MS = 8 * 60 * 60 * 1000;
  var LOCK_MS = 60 * 1000;
  var MAX_TRIES = 5;

  var DEFAULTS = {
    version: 2,
    site: { name: 'GeoWrisX', tagline: '', accent: '#125e71', announce: '', announceHref: '', footer: '', contactEmail: '', contactPhone: '', contactLine: '' },
    home: { heroLead: '', stats: [], features: [] }
  };

  var state = { content: null, creds: null, panel: 'overview' };
  var $ = function (id) { return document.getElementById(id); };

  /* ---------------- helpers ---------------- */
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
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function readJSON(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }

  function hashPass(s) {
    if (window.crypto && crypto.subtle && window.isSecureContext) {
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) {
          return ('0' + b.toString(16)).slice(-2);
        }).join('');
      });
    }
    // file:// fallback — not cryptographic, only keeps the literal password out of source
    var h1 = 0x811c9dc5, h2 = 0x1000193;
    for (var i = 0; i < s.length; i++) {
      h1 = ((h1 ^ s.charCodeAt(i)) * 0x01000193) >>> 0;
      h2 = ((h2 + s.charCodeAt(i) * (i + 7)) * 0x85ebca6b) >>> 0;
    }
    return Promise.resolve('fb' + ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8));
  }

  var toastTimer;
  function toast(msg, kind) {
    var el = $('toast');
    el.textContent = msg;
    el.className = 'toast on' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, 3400);
  }

  function setSaveChip(kind, text) {
    var el = $('saveState');
    el.className = 'chip ' + kind;
    el.textContent = text;
  }

  /* ---------------- auth ---------------- */
  function lockState() {
    var l = readJSON(K.tries, { n: 0, until: 0 });
    return l && l.until > Date.now() ? l : null;
  }
  function bumpTries() {
    var l = readJSON(K.tries, { n: 0, until: 0 });
    l.n = (l.n || 0) + 1;
    if (l.n >= MAX_TRIES) { l.until = Date.now() + LOCK_MS; l.n = 0; }
    localStorage.setItem(K.tries, JSON.stringify(l));
    return l;
  }

  function sessionValid() {
    var exp = Number(sessionStorage.getItem(K.session) || 0);
    return exp > Date.now();
  }

  function signIn(user, pass) {
    var lock = lockState();
    if (lock) {
      var secs = Math.ceil((lock.until - Date.now()) / 1000);
      $('loginErr').textContent = 'ลองผิดหลายครั้งเกินไป กรุณารอ ' + secs + ' วินาที';
      return;
    }
    var expected = localStorage.getItem(K.hash) || DEFAULT_HASH;
    hashPass(pass).then(function (h) {
      if (user.trim().toLowerCase() !== ADMIN_USER.toLowerCase() || h !== expected) {
        bumpTries();
        $('loginErr').textContent = 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง';
        $('loginPass').value = '';
        $('loginPass').focus();
        return;
      }
      localStorage.removeItem(K.tries);
      sessionStorage.setItem(K.session, String(Date.now() + SESSION_MS));
      state.creds = { user: user.trim(), pass: pass };
      $('loginErr').textContent = '';
      openPanel();
    });
  }

  function signOut() {
    sessionStorage.removeItem(K.session);
    state.creds = null;
    $('shellView').hidden = true;
    $('loginView').hidden = false;
    $('loginPass').value = '';
  }

  function openPanel() {
    $('loginView').hidden = true;
    $('shellView').hidden = false;
    loadContent().then(function () {
      go(state.panel);
      refreshOverview();
      tickSession();
    });
  }

  /* ---------------- content ---------------- */
  function loadContent() {
    var local = readJSON(K.content, null);
    return fetch('data/content.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .catch(function () { return {}; })
      .then(function (file) {
        state.content = merge(merge(DEFAULTS, file || {}), local || {});
        fillForms();
      });
  }

  function fillForms() {
    var c = state.content, s = c.site || {}, h = c.home || {};
    $('fName').value = s.name || '';
    $('fTagline').value = s.tagline || '';
    $('fAccent').value = /^#[0-9a-f]{6}$/i.test(s.accent || '') ? s.accent : '#125e71';
    $('fAccentHex').value = $('fAccent').value;
    $('fFooter').value = s.footer || '';
    $('fAnn').value = s.announce || '';
    $('fAnnHref').value = s.announceHref || '';
    $('fEmail').value = s.contactEmail || '';
    $('fPhone').value = s.contactPhone || '';
    $('fLine').value = s.contactLine || '';
    $('fLead').value = h.heroLead || '';
    renderStats(h.stats || []);
    renderFeatures(h.features || []);
    loadShopText();
    setSaveChip('saved', 'บันทึกแล้ว');
  }

  function renderStats(list) {
    var box = $('statsEditor');
    box.innerHTML = '';
    list.forEach(function (s, i) { box.appendChild(statRow(s, i)); });
    renumber(box);
  }

  function statRow(s, i) {
    var d = document.createElement('div');
    d.className = 'rep-item';
    d.innerHTML = '<span class="pill idx">' + (i + 1) + '</span>' +
      '<input class="s-value" type="text" maxlength="24" placeholder="ค่า เช่น 500 mL" value="' + esc(s.value) + '">' +
      '<input class="s-label" type="text" maxlength="60" placeholder="คำอธิบาย" value="' + esc(s.label) + '">' +
      '<button class="rm" type="button" title="ลบช่องนี้">×</button>';
    d.querySelector('.rm').onclick = function () { d.remove(); renumber($('statsEditor')); markDirty(); };
    return d;
  }

  function renderFeatures(list) {
    var box = $('featuresEditor');
    box.innerHTML = '';
    list.forEach(function (f) { box.appendChild(featureRow(f)); });
  }

  function featureRow(f) {
    var d = document.createElement('div');
    d.className = 'rep-item feature';
    d.innerHTML = '<input class="f-icon" type="text" maxlength="4" title="ไอคอน (emoji)" value="' + esc(f.icon || '') + '">' +
      '<div class="f-body">' +
      '<div class="row f-head"><input class="f-title" type="text" maxlength="70" placeholder="หัวข้อ" value="' + esc(f.title) + '">' +
      '<input class="f-tint" type="color" title="สีพื้นไอคอน" value="' + esc(/^#[0-9a-f]{6}$/i.test(f.tint || '') ? f.tint : '#eef4f2') + '"></div>' +
      '<textarea class="f-text" rows="2" maxlength="420" placeholder="รายละเอียด">' + esc(f.text) + '</textarea></div>' +
      '<button class="rm" type="button" title="ลบการ์ดนี้">×</button>';
    d.querySelector('.rm').onclick = function () { d.remove(); markDirty(); };
    return d;
  }

  function renumber(box) {
    [].forEach.call(box.querySelectorAll('.idx'), function (el, i) { el.textContent = i + 1; });
  }

  function keepEn(out, prev, keys) {
    if (!prev) return out;
    keys.forEach(function (k) { if (prev[k]) out[k] = prev[k]; });
    return out;
  }

  function collect() {
    var prevHome = (state.content && state.content.home) || {};
    var prevStats = Array.isArray(prevHome.stats) ? prevHome.stats : [];
    var prevFeatures = Array.isArray(prevHome.features) ? prevHome.features : [];

    var stats = [].map.call($('statsEditor').querySelectorAll('.rep-item'), function (r, i) {
      return keepEn({
        value: r.querySelector('.s-value').value.trim(),
        label: r.querySelector('.s-label').value.trim()
      }, prevStats[i], ['value_en', 'label_en']);
    }).filter(function (s) { return s.value || s.label; });

    var features = [].map.call($('featuresEditor').querySelectorAll('.rep-item'), function (r, i) {
      return keepEn({
        icon: r.querySelector('.f-icon').value.trim(),
        tint: r.querySelector('.f-tint').value,
        title: r.querySelector('.f-title').value.trim(),
        text: r.querySelector('.f-text').value.trim()
      }, prevFeatures[i], ['title_en', 'text_en']);
    }).filter(function (f) { return f.title || f.text; });

    var c = merge(state.content || DEFAULTS, {
      version: 2,
      updated: new Date().toISOString().slice(0, 10),
      site: {
        name: $('fName').value.trim() || 'GeoWrisX',
        tagline: $('fTagline').value.trim(),
        accent: $('fAccent').value,
        footer: $('fFooter').value.trim(),
        announce: $('fAnn').value.trim(),
        announceHref: $('fAnnHref').value.trim(),
        contactEmail: $('fEmail').value.trim(),
        contactPhone: $('fPhone').value.trim(),
        contactLine: $('fLine').value.trim()
      },
      home: { heroLead: $('fLead').value.trim(), stats: stats, features: features }
    });
    state.content = c;
    return c;
  }

  function saveContent(silent) {
    var c = collect();
    localStorage.setItem(K.content, JSON.stringify(c));
    setSaveChip('saved', 'บันทึกแล้ว');
    if (!silent) toast('บันทึกการแก้ไขในเบราว์เซอร์นี้แล้ว', 'ok');
  }

  function markDirty() { setSaveChip('dirty', 'ยังไม่บันทึก'); }

  /* ---------------- shops ---------------- */
  function shopsData() {
    return readJSON(K.shops, null);
  }

  function loadShopText() {
    var txt = null;
    var local = shopsData();
    if (local) txt = Promise.resolve(local);
    else txt = fetch('shops.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).catch(function () { return { shops: [] }; });
    txt.then(function (j) {
      $('fShops').value = JSON.stringify(j, null, 2);
      $('shopMsg').textContent = '';
      updateShopHint(j);
    });
  }

  var shopCount = { shops: 0, items: 0 };
  function updateShopHint(j) {
    if (!j) return;
    var ch = Array.isArray(j.channels) ? j.channels : (Array.isArray(j.shops) ? j.shops : []);
    shopCount.shops = ch.length;
    shopCount.items = ch.reduce(function (n, s) { return n + ((s.items || s.incl_th || []).length); }, 0);
    $('mItems').textContent = ch.length;
    $('mShopsTag').textContent = ch.length ? ch.length + ' ช่องทาง' : 'ยังไม่มี';
  }

  /* ---------------- batches ---------------- */
  function batches() {
    var b = readJSON(K.batches, []);
    return Array.isArray(b) ? b : [];
  }

  function renderBatches() {
    var list = batches().slice().sort(function (a, b) { return (b.id || 0) - (a.id || 0); });
    var body = $('batchBody');
    body.innerHTML = list.map(function (b) {
      return '<tr data-id="' + esc(b.id) + '">' +
        '<td class="num">' + esc(b.id) + '</td>' +
        '<td>' + esc((b.time || '').replace('T', ' ').slice(0, 16)) + '</td>' +
        '<td class="num">' + (b.units != null ? esc(b.units) : '—') + '</td>' +
        '<td class="num">' + (b.passed != null ? esc(b.passed) : '—') + '</td>' +
        '<td>' + esc(b.note || '') + '</td>' +
        '<td><button class="rm btn sm ghost" type="button" title="ลบล็อตนี้">×</button></td></tr>';
    }).join('');

    [].forEach.call(body.querySelectorAll('tr'), function (tr) {
      tr.querySelector('.rm').onclick = function () {
        var id = tr.getAttribute('data-id');
        var next = batches().filter(function (b) { return String(b.id) !== String(id); });
        localStorage.setItem(K.batches, JSON.stringify(next));
        renderBatches();
        toast('ลบล็อต #' + id + ' แล้ว', 'ok');
      };
    });

    $('batchEmpty').hidden = list.length > 0;
    $('mBatches').textContent = list.length;
    $('mBatchesTag').textContent = list.length ? 'ล่าสุด #' + list[0].id : 'ยังไม่มีข้อมูล';
    var units = list.reduce(function (n, b) { return n + (Number(b.units) || 0); }, 0);
    $('mBeads').textContent = units.toLocaleString('th-TH');
  }

  function download(name, text, type) {
    var blob = new Blob([text], { type: type || 'application/json;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  function csvCell(v) {
    var s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /* ---------------- overview ---------------- */
  var probe = null;
  function probeBackend() {
    if (probe) return probe;
    // GitHub Pages can never answer /api/*; skip the probe so the console stays clean.
    if (/\.github\.io$/i.test(location.hostname)) {
      probe = Promise.reject(new Error('static host'));
      return probe;
    }
    probe = fetch('api/health', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
    return probe;
  }

  function refreshOverview() {
    renderBatches();
    var local = shopsData();
    if (local) updateShopHint(local);

    $('sysHost').textContent = location.host || 'ไฟล์ในเครื่อง';
    $('sysBase').textContent = location.pathname.replace(/[^/]*$/, '') || '/';
    $('sysEdited').textContent = localStorage.getItem(K.content)
      ? 'มีการแก้ไขที่บันทึกไว้ในเบราว์เซอร์นี้'
      : 'ค่าเริ่มต้นจาก data/content.json';
    $('mMode').textContent = 'static';
    $('mModeTag').textContent = /github\.io$/.test(location.hostname) ? 'GitHub Pages' : location.hostname || 'โฟลเดอร์ในเครื่อง';

    probeBackend()
      .then(function () {
        $('mMode').textContent = 'backend';
        $('mModeTag').textContent = 'server.py';
        $('sysApi').textContent = 'เชื่อมต่อ server.py ได้ — เผยแพร่จะเขียนลงเซิร์ฟเวอร์';
        $('sysApi').className = 'ok';
      })
      .catch(function () {
        $('sysApi').textContent = 'ไม่พบ server.py — ใช้โหมด static (localStorage)';
        $('sysApi').className = '';
      });
  }

  function tickSession() {
    var exp = Number(sessionStorage.getItem(K.session) || 0);
    var left = exp - Date.now();
    if (left <= 0) { signOut(); return; }
    var m = Math.floor(left / 60000);
    $('sessLeft').textContent = m >= 60
      ? Math.floor(m / 60) + ' ชม. ' + (m % 60) + ' นาที'
      : m + ' นาที';
  }

  /* ---------------- publish ---------------- */
  /* Static hosting has no /api/content — hand the file back instead of firing a
     request that can only 404. */
  function exportPublish(payload) {
    download('content.json', JSON.stringify(payload, null, 2) + '\n');
    toast('โฮสต์ static: ดาวน์โหลด content.json แล้ว — อัปโหลดทับไฟล์ที่ data/content.json', 'bad');
  }

  /* ---------------- GitHub contents API ---------------- */
  function ghCfg() { return readJSON(K.gh, null); }
  function ghMsg(text, kind) {
    var el = $('ghMsg');
    el.textContent = text;
    el.className = 'err ' + (kind || '');
  }
  function b64(str) {
    return btoa(unescape(encodeURIComponent(str)));
  }
  function ghHeaders(cfg) {
    return {
      'Authorization': 'Bearer ' + cfg.token,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
  }
  function ghUrl(cfg, path) {
    return 'https://api.github.com/repos/' + cfg.repo + '/contents/' + path;
  }

  function ghLoad() {
    var cfg = ghCfg() || {};
    $('ghRepo').value = cfg.repo || '';
    $('ghBranch').value = cfg.branch || 'main';
    $('ghToken').value = cfg.token || '';
    if (cfg.repo && /^[^/]+\/[^/]+$/.test(cfg.repo)) {
      var p = cfg.repo.split('/');
      $('ghLink').href = 'https://' + p[0].toLowerCase() + '.github.io/' + p[1] + '/';
    }
    ghMsg(cfg.token ? 'บันทึกโทเคนไว้ในเบราว์เซอร์นี้แล้ว' : 'ยังไม่ได้ตั้งค่า — เผยแพร่จะดาวน์โหลดไฟล์แทน', cfg.token ? 'ok' : '');
  }

  function ghSaveCfg() {
    var cfg = {
      repo: ($('ghRepo').value || '').trim(),
      branch: ($('ghBranch').value || '').trim() || 'main',
      token: ($('ghToken').value || '').trim()
    };
    if (!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo)) {
      ghMsg('Repository ต้องอยู่ในรูป owner/name เช่น ChayapholPannak/geowrisx', 'bad');
      return null;
    }
    if (!cfg.token) {
      ghMsg('ยังไม่ได้ใส่โทเคน GitHub', 'bad');
      return null;
    }
    localStorage.setItem(K.gh, JSON.stringify(cfg));
    ghMsg('บันทึกการตั้งค่าในเบราว์เซอร์นี้แล้ว — กด “ทดสอบการเชื่อมต่อ” เพื่อยืนยัน', 'ok');
    return cfg;
  }

  function ghTest() {
    var cfg = ghCfg();
    if (!cfg || !cfg.token) { ghMsg('ยังไม่ได้บันทึกโทเคน', 'bad'); return; }
    ghMsg('กำลังตรวจสิทธิ์…');
    fetch('https://api.github.com/repos/' + cfg.repo, { headers: ghHeaders(cfg) })
      .then(function (r) {
        if (r.status === 401) throw new Error('โทเคนไม่ถูกต้องหรือหมดอายุ (401)');
        if (r.status === 404) throw new Error('ไม่พบ repo หรือโทเคนไม่มีสิทธิ์อ่าน (404)');
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (j) {
        var canWrite = j.permissions && j.permissions.push;
        ghMsg('เชื่อมต่อได้ · ' + j.full_name + ' · branch ' + (j.default_branch || cfg.branch) +
          (canWrite ? ' · มีสิทธิ์เขียน' : ' · โทเคนนี้อ่านได้แต่เขียนไม่ได้'), canWrite ? 'ok' : 'bad');
      })
      .catch(function (e) { ghMsg(e.message, 'bad'); });
  }

  function ghPut(cfg, path, obj, message) {
    var body = JSON.stringify(obj, null, 2) + '\n';
    return fetch(ghUrl(cfg, path) + '?ref=' + encodeURIComponent(cfg.branch), { headers: ghHeaders(cfg) })
      .then(function (r) {
        if (r.status === 404) return null;
        if (!r.ok) throw new Error(path + ': HTTP ' + r.status);
        return r.json();
      })
      .then(function (cur) {
        var payload = {
          message: message,
          content: b64(body),
          branch: cfg.branch
        };
        if (cur && cur.sha) payload.sha = cur.sha;
        return fetch(ghUrl(cfg, path), {
          method: 'PUT',
          headers: ghHeaders(cfg),
          body: JSON.stringify(payload)
        });
      })
      .then(function (r) {
        if (!r.ok) {
          return r.json().catch(function () { return {}; }).then(function (j) {
            throw new Error(path + ': ' + (j.message || ('HTTP ' + r.status)));
          });
        }
        return r.json();
      });
  }

  function ghPublish(payload, cfg) {
    var jobs = [ghPut(cfg, 'data/content.json', payload, 'content: update from admin panel')];
    var local = readJSON(K.shops, null);
    if (local) jobs.push(ghPut(cfg, 'shops.json', local, 'shops: update from admin panel'));
    return Promise.all(jobs);
  }

  function publish() {
    var payload = collect();
    localStorage.setItem(K.content, JSON.stringify(payload));
    setSaveChip('saved', 'บันทึกแล้ว');

    var btn = $('publishBtn');
    btn.disabled = true;
    var label = btn.textContent;
    btn.textContent = 'กำลังเผยแพร่…';

    var cfg = ghCfg();
    var step;
    if (cfg && cfg.token) {
      step = ghPublish(payload, cfg).then(function () {
        toast('คอมมิตขึ้น GitHub แล้ว · Pages จะอัปเดตในราว 1 นาที', 'ok');
        ghMsg('เผยแพร่ล่าสุด: ' + new Date().toLocaleTimeString('th-TH') + ' · ' + cfg.repo + ' @ ' + cfg.branch, 'ok');
      });
    } else {
      step = probeBackend().then(function () {
        var cred = state.creds;
        if (!cred) {
          var u = prompt('ชื่อผู้ใช้สำหรับเผยแพร่', ADMIN_USER);
          var p = u ? prompt('รหัสผ่าน') : null;
          if (!u || !p) throw new Error('cancelled');
          cred = { user: u, pass: p };
        }
        return fetch('api/content', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Basic ' + btoa(unescape(encodeURIComponent(cred.user + ':' + cred.pass)))
          },
          body: JSON.stringify(payload)
        }).then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          state.creds = cred;
          toast('เผยแพร่ขึ้นเซิร์ฟเวอร์แล้ว · ทุกคนเห็นเนื้อหาใหม่', 'ok');
        });
      }).catch(function (e) {
        if (e && e.message === 'cancelled') return;
        if (cfg && cfg.token) throw e;
        exportPublish(payload);
      });
    }

    step.catch(function (e) {
      toast('เผยแพร่ไม่สำเร็จ: ' + e.message, 'bad');
      ghMsg('เผยแพร่ไม่สำเร็จ: ' + e.message, 'bad');
    }).then(function () {
      btn.disabled = false;
      btn.textContent = label;
    });
  }

  /* ---------------- panels ---------------- */
  var META = {
    overview: ['ภาพรวม', 'สรุปสถานะเว็บและข้อมูลในเครื่องนี้'],
    site: ['ตั้งค่าเว็บไซต์', 'ชื่อแบรนด์ สี ประกาศ และช่องทางติดต่อ'],
    home: ['เนื้อหาหน้าแรก', 'ข้อความนำ ตัวเลขเด่น และการ์ดจุดเด่น'],
    shops: ['ตลาด / สินค้า', 'รายการร้านและสินค้าที่แสดงในหน้า market.html'],
    batches: ['ล็อตการผลิต', 'จำนวนเครื่องที่ประกอบและผ่านทดสอบในแต่ละล็อต'],
    online: ['เผยแพร่เว็บ', 'คอมมิตเนื้อหาขึ้น GitHub Pages ด้วยโทเคนในเครื่องนี้'],
    backup: ['สำรองข้อมูล', 'ส่งออก นำเข้า หรือล้างข้อมูลในเบราว์เซอร์นี้'],
    security: ['ความปลอดภัย', 'บัญชีผู้ดูแลและรหัสผ่าน']
  };

  function go(name) {
    state.panel = name;
    [].forEach.call(document.querySelectorAll('#nav button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-p') === name);
    });
    [].forEach.call(document.querySelectorAll('.panel'), function (p) {
      p.classList.toggle('on', p.getAttribute('data-panel') === name);
    });
    $('pTitle').textContent = META[name][0];
    $('pSub').textContent = META[name][1];
    if (name === 'overview') refreshOverview();
    if (name === 'batches') renderBatches();
    if (name === 'online') ghLoad();
    if (name === 'security') tickSession();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------------- wire up ---------------- */
  $('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    signIn($('loginUser').value || '', $('loginPass').value || '');
  });

  $('logoutBtn').onclick = function () { signOut(); toast('ออกจากระบบแล้ว'); };
  $('saveBtn').onclick = function () { saveContent(false); };
  $('publishBtn').onclick = publish;

  $('ghSave').onclick = function () { ghSaveCfg(); };
  $('ghTest').onclick = ghTest;
  $('ghClear').onclick = function () {
    localStorage.removeItem(K.gh);
    $('ghRepo').value = '';
    $('ghBranch').value = 'main';
    $('ghToken').value = '';
    ghMsg('ลบโทเคนออกจากเบราว์เซอร์นี้แล้ว', 'ok');
  };

  $('resetBtn').onclick = function () {
    if (!confirm('ลบการแก้ไขที่บันทึกไว้ และกลับไปใช้ค่าเริ่มต้นจาก data/content.json?')) return;
    localStorage.removeItem(K.content);
    localStorage.removeItem(K.shops);
    loadContent();
    toast('คืนค่าเริ่มต้นแล้ว', 'ok');
  };

  [].forEach.call(document.querySelectorAll('#nav button'), function (b) {
    b.onclick = function () { go(b.getAttribute('data-p')); };
  });
  [].forEach.call(document.querySelectorAll('[data-goto]'), function (b) {
    b.onclick = function () { go(b.getAttribute('data-goto')); };
  });

  // dirty tracking on every editor field
  [].forEach.call(document.querySelectorAll('.content input, .content textarea'), function (el) {
    if (el.id === 'fShops' || el.closest('#statsEditor') || el.closest('#featuresEditor')) return;
    el.addEventListener('input', markDirty);
  });

  $('fAccent').addEventListener('input', function () { $('fAccentHex').value = this.value; markDirty(); });
  $('fAccentHex').addEventListener('input', function () {
    if (/^#[0-9a-f]{6}$/i.test(this.value)) { $('fAccent').value = this.value; markDirty(); }
  });

  $('addStat').onclick = function () {
    $('statsEditor').appendChild(statRow({ value: '', label: '' }, $('statsEditor').children.length));
    renumber($('statsEditor'));
    markDirty();
  };
  $('addFeat').onclick = function () {
    $('featuresEditor').appendChild(featureRow({ icon: '🌱', tint: '#eef4f2', title: '', text: '' }));
    markDirty();
  };

  $('shopSave').onclick = function () {
    var raw = $('fShops').value;
    try {
      var j = JSON.parse(raw);
      if (!j || !Array.isArray(j.shops)) throw new Error('ต้องมีคีย์ "shops" เป็น array');
      localStorage.setItem(K.shops, JSON.stringify(j));
      $('shopMsg').textContent = 'บันทึกตลาดแล้ว · ' + j.shops.length + ' ร้าน';
      $('shopMsg').className = 'err ok';
      updateShopHint(j);
      toast('บันทึกข้อมูลตลาดแล้ว', 'ok');
    } catch (e) {
      $('shopMsg').textContent = 'JSON ไม่ถูกต้อง: ' + e.message;
      $('shopMsg').className = 'err';
    }
  };
  $('shopLoad').onclick = loadShopText;
  $('shopDownload').onclick = function () {
    try {
      var j = JSON.parse($('fShops').value);
      download('shops.json', JSON.stringify(j, null, 2) + '\n');
      toast('ดาวน์โหลด shops.json แล้ว — อัปโหลดทับไฟล์ที่รากเว็บ', 'ok');
    } catch (e) {
      $('shopMsg').textContent = 'JSON ไม่ถูกต้อง: ' + e.message;
      $('shopMsg').className = 'err';
    }
  };
  $('shopFormat').onclick = function () {
    try {
      $('fShops').value = JSON.stringify(JSON.parse($('fShops').value), null, 2);
      $('shopMsg').textContent = '';
    } catch (e) {
      $('shopMsg').textContent = 'JSON ไม่ถูกต้อง: ' + e.message;
      $('shopMsg').className = 'err';
    }
  };
  $('shopReset').onclick = function () {
    localStorage.removeItem(K.shops);
    loadShopText();
    toast('กลับไปใช้ shops.json', 'ok');
  };

  $('batchCsv').onclick = function () {
    var cols = ['id', 'time', 'units', 'passed', 'note'];
    var rows = [cols.join(',')].concat(batches().map(function (b) {
      return cols.map(function (c) { return csvCell(b[c]); }).join(',');
    }));
    download('geowrisx-batches.csv', '\ufeff' + rows.join('\r\n'), 'text/csv;charset=utf-8');
    toast('ดาวน์โหลด CSV แล้ว', 'ok');
  };
  $('batchClear').onclick = function () {
    if (!confirm('ลบล็อตการผลิตทั้งหมดในเบราว์เซอร์นี้?')) return;
    localStorage.setItem(K.batches, '[]');
    renderBatches();
    toast('ล้างข้อมูลล็อตการผลิตแล้ว', 'ok');
  };

  $('exportBtn').onclick = function () {
    var bundle = { app: 'GeoWrisX', version: 2, exported: new Date().toISOString(), data: {} };
    Object.keys(localStorage).forEach(function (k) {
      if (k.indexOf('gwx_') === 0 && k !== K.session && k !== K.hash) bundle.data[k] = readJSON(k, null);
    });
    bundle.data.gwx_content = collect();
    download('geowrisx-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(bundle, null, 2) + '\n');
    toast('ดาวน์โหลดข้อมูลทั้งหมดแล้ว', 'ok');
  };

  $('importFile').onchange = function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var j = JSON.parse(fr.result);
        var data = j.data || j;
        if (!isObj(data)) throw new Error('รูปแบบไฟล์ไม่ถูกต้อง');
        Object.keys(data).forEach(function (k) {
          if (k.indexOf('gwx_') === 0 && k !== K.session && k !== K.hash) {
            localStorage.setItem(k, JSON.stringify(data[k]));
          }
        });
        $('importMsg').textContent = 'นำเข้าข้อมูลแล้ว';
        $('importMsg').className = 'err ok';
        loadContent();
        renderBatches();
        toast('นำเข้าข้อมูลสำเร็จ', 'ok');
      } catch (err) {
        $('importMsg').textContent = 'อ่านไฟล์ไม่ได้: ' + err.message;
        $('importMsg').className = 'err';
      }
      e.target.value = '';
    };
    fr.readAsText(f);
  };

  $('purgeBtn').onclick = function () {
    if (!confirm('ล้างการแก้ไขเนื้อหาและตลาดทั้งหมด?')) return;
    localStorage.removeItem(K.content);
    localStorage.removeItem(K.shops);
    loadContent();
    toast('ล้างข้อมูลที่แก้ไขแล้ว', 'ok');
  };

  $('passBtn').onclick = function () {
    var cur = $('pCur').value, n1 = $('pNew').value, n2 = $('pNew2').value;
    var msg = $('passMsg');
    var expected = localStorage.getItem(K.hash) || DEFAULT_HASH;
    if (n1.length < 6) { msg.textContent = 'รหัสผ่านใหม่ต้องอย่างน้อย 6 ตัวอักษร'; msg.className = 'err'; return; }
    if (n1 !== n2) { msg.textContent = 'รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน'; msg.className = 'err'; return; }
    hashPass(cur).then(function (h) {
      if (h !== expected) { msg.textContent = 'รหัสผ่านปัจจุบันไม่ถูกต้อง'; msg.className = 'err'; return; }
      return hashPass(n1).then(function (nh) {
        localStorage.setItem(K.hash, nh);
        state.creds = { user: ADMIN_USER, pass: n1 };
        msg.textContent = 'เปลี่ยนรหัสผ่านแล้ว (เก็บในเบราว์เซอร์นี้)';
        msg.className = 'err ok';
        $('pCur').value = $('pNew').value = $('pNew2').value = '';
        toast('เปลี่ยนรหัสผ่านแล้ว', 'ok');
      });
    });
  };

  $('themeBtn').onclick = function () {
    var cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', cur);
    localStorage.setItem(K.theme, cur);
  };

  // restore theme
  (function () {
    var t = localStorage.getItem(K.theme);
    if (!t) t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
  })();

  // boot
  if (sessionValid()) openPanel();
  else {
    $('loginUser').value = ADMIN_USER;
    setTimeout(function () { $('loginPass').focus(); }, 300);
  }
  setInterval(function () { if (!$('shellView').hidden) tickSession(); }, 30000);
})();
