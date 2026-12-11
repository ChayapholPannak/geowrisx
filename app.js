/* GeoWrisX caregiver demo — schedule, doses, alerts and the 3D box. Local only. */
(function () {
  "use strict";

  var KEY = "gwx_demo_v1";
  var T = function (th, en) { return window.GWX_I18N ? window.GWX_I18N.t(th, en) : th; };

  var DEFAULTS = {
    slots: [
      { n: 1, label: "หลังอาหารเช้า", labelEn: "After breakfast", med: "ยาเม็ดสีขาว 1 เม็ด", medEn: "1 white tablet", time: "07:30" },
      { n: 2, label: "ยาสาย", labelEn: "Mid-morning", med: "ยาเม็ดสีฟ้า 1 เม็ด", medEn: "1 blue tablet", time: "10:00" },
      { n: 3, label: "หลังอาหารกลางวัน", labelEn: "After lunch", med: "ยาแคปซูล 1 แคปซูล", medEn: "1 capsule", time: "12:30" },
      { n: 4, label: "ยาบ่าย", labelEn: "Afternoon", med: "ยาเม็ดสีส้ม 1 เม็ด", medEn: "1 orange tablet", time: "15:00" },
      { n: 5, label: "หลังอาหารเย็น", labelEn: "After dinner", med: "ยาเม็ดสีเขียว 1 เม็ด", medEn: "1 green tablet", time: "18:30" },
      { n: 6, label: "ก่อนนอน", labelEn: "Before bed", med: "ยานอนหลับ 1 เม็ด", medEn: "1 sleep tablet", time: "21:00" }
    ],
    taken: {},
    settings: { vol: 70, bright: 85, snooze: 5, quiet: "21:30–06:00" },
    seeded: [6, 6, 5, 6, 4, 6]
  };

  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || "null");
      if (raw && raw.slots && raw.slots.length === 6) return Object.assign({}, DEFAULTS, raw);
    } catch (e) {}
    return JSON.parse(JSON.stringify(DEFAULTS));
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }
  var state = load();

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function nowHM() {
    var d = new Date();
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  function minutes(hm) {
    var p = String(hm).split(":");
    return (+p[0] || 0) * 60 + (+p[1] || 0);
  }
  function takenFor(n) {
    var day = state.taken[todayKey()];
    return day ? day[n] : null;
  }
  function markTaken(n, when) {
    var day = todayKey();
    state.taken[day] = state.taken[day] || {};
    if (state.taken[day][n]) delete state.taken[day][n];
    else state.taken[day][n] = when || nowHM();
    save();
    render();
  }

  /* ---------------------------------------------------------------- render */
  var $ = function (id) { return document.getElementById(id); };

  function render() {
    var en = window.GWX_I18N && window.GWX_I18N.lang === "en";
    var now = minutes(nowHM());
    var done = 0;

    // dose row
    $("doseRow").innerHTML = "";
    state.slots.forEach(function (s) {
      var t = takenFor(s.n);
      var due = !t && now >= minutes(s.time);
      var b = document.createElement("button");
      b.type = "button";
      b.className = (t ? "taken " : "") + (due ? "due" : "");
      b.dataset.n = s.n;
      b.setAttribute("aria-pressed", t ? "true" : "false");
      b.innerHTML = '<span class="n">0' + s.n + '</span><b>' + (en ? s.labelEn : s.label) + '</b>' +
        '<small>' + s.time + '</small><span class="st">' +
        (t ? T("✓ กินแล้ว ", "✓ Taken ") + t : (due ? T("● ถึงเวลา", "● Due now") : T("รอเวลา", "Scheduled"))) + "</span>";
      b.addEventListener("click", function () {
        markTaken(s.n);
        if (box) { box.openCompartment(s.n); box.highlight(s.n); }
        // render() rebuilds the row, so put focus back on the same dose.
        var nb = $("doseRow").querySelector('[data-n="' + s.n + '"]');
        if (nb) nb.focus({ preventScroll: true });
      });
      $("doseRow").appendChild(b);
      if (t) done++;
    });

    $("progressBadge").textContent = T("กินแล้ว " + done + "/6", done + " of 6 taken");
    $("todayDate").textContent = new Date().toLocaleDateString(en ? "en-GB" : "th-TH", { weekday: "long", day: "numeric", month: "short" });

    // schedule editor (built once, values kept)
    if (!$("schedRows").children.length) {
      state.slots.forEach(function (s) {
        var row = document.createElement("div");
        row.className = "setrow";
        row.innerHTML = '<span class="num">' + s.n + '</span>' +
          '<input class="input" type="time" value="' + s.time + '" data-k="time" data-n="' + s.n + '" aria-label="เวลา / time">' +
          '<input class="input" value="' + s.label + '" data-k="label" data-n="' + s.n + '" aria-label="label">' +
          '<input class="input med" value="' + s.med + '" data-k="med" data-n="' + s.n + '" aria-label="medicine">';
        $("schedRows").appendChild(row);
      });
    }

    // adherence
    var seed = state.seeded || DEFAULTS.seeded;
    var vals = seed.concat([done]).slice(-7);
    var pct = Math.round(vals.reduce(function (a, b) { return a + b; }, 0) / (vals.length * 6) * 100);
    $("adhBig").textContent = pct + "%";
    var dayNames = en ? ["M", "T", "W", "T", "F", "S", "S"] : ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"];
    var bars = $("bars");
    bars.innerHTML = "";
    vals.forEach(function (v, i) {
      var d = document.createElement("div");
      d.className = "b";
      d.innerHTML = '<i style="height:' + Math.max(4, Math.round(v / 6 * 100)) + '%;opacity:' + (i === vals.length - 1 ? 1 : 0.55) + '"></i><span>' + dayNames[i] + "</span>";
      bars.appendChild(d);
    });

    // alerts
    var feed = $("feed");
    feed.innerHTML = "";
    function add(icon, title, sub) {
      var f = document.createElement("div");
      f.className = "f";
      f.innerHTML = '<span class="fi">' + icon + '</span><div><b>' + title + '</b><small>' + sub + '</small></div>';
      feed.appendChild(f);
    }
    var overdue = state.slots.filter(function (s) { return !takenFor(s.n) && now >= minutes(s.time); });
    overdue.forEach(function (s) {
      add("⚠️", T("ลืมมื้อ " + s.label, "Missed: " + s.labelEn), s.time + " · " + T("ยังไม่เปิดฝาช่อง 0" + s.n, "compartment 0" + s.n + " still closed"));
    });
    var justTaken = state.slots.filter(function (s) { return takenFor(s.n); });
    justTaken.slice(-2).reverse().forEach(function (s) {
      add("✅", T("กินยาแล้ว ช่อง 0" + s.n, "Dose taken · compartment 0" + s.n), takenFor(s.n) + " · " + T("บันทึกอัตโนมัติจากเซนเซอร์ฝา", "logged by the lid sensor"));
    });
    add("🔋", T("แบตเตอรี่เหลือ 68%", "Battery at 68%"), T("ชาร์จอีกครั้งได้ในอีก ~13 วัน", "about 13 days left"));
    add("📶", T("ซิงก์ล่าสุด " + nowHM(), "Last sync " + nowHM()), T("Wi-Fi บ้าน · สัญญาณดี", "Home Wi-Fi · good signal"));
    $("alertCount").textContent = overdue.length ? T(overdue.length + " ต้องดูแล", overdue.length + " to check") : T("ไม่มีเรื่องด่วน", "All clear");

    $("kvLid").textContent = lidOpen ? T("เปิดอยู่", "Open") : T("ปิด", "Closed");
    $("kvSync").textContent = nowHM();
    save();
  }

  /* ---------------------------------------------------------------- 3D */
  var box = null;
  var lidOpen = false;
  function init3d() {
    var host = $("box3d");
    import("./box3d.js").then(function (mod) {
      return mod.mount(host, {
        autoRotate: true,
        onSelect: function (n) {
          var slot = state.slots[n - 1];
          if (slot) markTaken(n);
        }
      });
    }).then(function (api) {
      box = api;
      document.querySelectorAll("[data-act]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var act = btn.dataset.act;
          if (act === "lid") {
            lidOpen = !lidOpen;
            box.setLid(lidOpen);
            btn.classList.toggle("on", lidOpen);
            btn.textContent = lidOpen ? T("ปิดฝา", "Close cover") : T("เปิดฝา", "Open cover");
          } else if (act === "led") {
            var on = !btn.classList.contains("on");
            btn.classList.toggle("on", on);
            box.setLED(on);
          } else if (act === "xray") {
            var x = !btn.classList.contains("on");
            btn.classList.toggle("on", x);
            box.setXray(x);
          } else if (act === "view") {
            document.querySelectorAll('[data-act="view"]').forEach(function (b) { b.classList.remove("on"); });
            btn.classList.add("on");
            box.view(btn.dataset.view);
          }
        });
      });
      var hint = host.querySelector(".hint");
      if (hint) hint.textContent = T("ลากหมุน · แตะช่องเพื่อเปิด", "Drag to rotate · tap a compartment");
      render();
    }).catch(function () {
      host.innerHTML = '<p class="note" style="padding:18px">' + T("เบราว์เซอร์นี้แสดงโมเดล 3 มิติไม่ได้", "This browser cannot show the 3D model") + "</p>";
    });
  }

  /* ---------------------------------------------------------------- theme + boot */
  var themeBtn = $("themeBtn");
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("theme", t); } catch (e) {}
  }
  var saved = null;
  try { saved = localStorage.getItem("theme"); } catch (e) {}
  setTheme(saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  themeBtn.addEventListener("click", function () {
    setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });

  // schedule edits (delegated once)
  $("schedRows").addEventListener("change", function (e) {
    var el = e.target;
    if (!el.dataset || !el.dataset.n) return;
    var slot = state.slots[+el.dataset.n - 1];
    slot[el.dataset.k] = el.value;
    if (el.dataset.k === "label") slot.labelEn = el.value;
    if (el.dataset.k === "med") slot.medEn = el.value;
    save();
    render();
  });

  $("saveSched").addEventListener("click", function () {
    save();
    this.textContent = T("บันทึกแล้ว ✓", "Saved ✓");
    var b = this;
    setTimeout(function () { b.textContent = T("บันทึก", "Save"); }, 1600);
  });
  $("resetDemo").addEventListener("click", function () {
    state = JSON.parse(JSON.stringify(DEFAULTS));
    state.taken = {};
    save();
    $("schedRows").innerHTML = "";
    $("sVol").value = state.settings.vol;
    $("sBright").value = state.settings.bright;
    $("sSnooze").value = state.settings.snooze;
    $("sQuiet").value = state.settings.quiet;
    render();
  });

  ["sVol", "sBright", "sSnooze", "sQuiet"].forEach(function (id) {
    var el = $(id);
    el.value = state.settings[{ sVol: "vol", sBright: "bright", sSnooze: "snooze", sQuiet: "quiet" }[id]];
    el.addEventListener("change", function () {
      state.settings[{ sVol: "vol", sBright: "bright", sSnooze: "snooze", sQuiet: "quiet" }[id]] = el.value;
      save();
    });
  });

  document.addEventListener("gwxlang", function () {
    render();
    document.querySelectorAll("[data-act='lid']").forEach(function (b) {
      b.textContent = lidOpen ? T("ปิดฝา", "Close cover") : T("เปิดฝา", "Open cover");
    });
  });

  // sidebar active link
  document.querySelectorAll(".dash .side a").forEach(function (a) {
    a.addEventListener("click", function () {
      document.querySelectorAll(".dash .side a").forEach(function (x) { x.classList.remove("on"); });
      a.classList.add("on");
    });
  });

  render();
  init3d();
})();
