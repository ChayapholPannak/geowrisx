/* GeoWrisX navigation — grouped dropdowns, mobile drawer, current-page mark */
(function () {
  var MENU = [
    {
      th: "ผลิตภัณฑ์", en: "Product",
      items: [
        ["index.html#top", "ภาพรวมสินค้า", "Product overview"],
        ["index.html#feat", "จุดเด่น", "Highlights"],
        ["index.html#how", "วิธีใช้ 4 ขั้นตอน", "How it works"],
        ["index.html#spec", "สเปกเครื่อง", "Specs"],
        ["index.html#gallery", "แกลเลอรี", "Gallery"]
      ]
    },
    {
      th: "เทคโนโลยี", en: "Technology",
      items: [
        ["learn.html", "สถาปัตยกรรมระบบ", "System architecture"],
        ["learn.html#safety", "ความปลอดภัย", "Safety"],
        ["learn.html#assistant", "ผู้ช่วยเสียง AI", "AI voice assistant"],
        ["app.html", "แอปผู้ดูแล (เดโม)", "Caregiver app (demo)"]
      ]
    },
    {
      th: "โครงงาน", en: "Project",
      items: [
        ["trials.html", "แผนทดสอบและผล", "Test plan & results"],
        ["market.html", "ตลาดและราคา", "Market & pricing"],
        ["business.html", "โมเดลธุรกิจ", "Business model"],
        ["judges.html", "สรุปสำหรับกรรมการ", "Judge brief"]
      ]
    }
  ];

  var CSS = [
    ".links.sn{display:flex;gap:2px;margin-left:auto;align-items:center}",
    ".sn .grp{position:relative}",
    ".sn .grp>button{border:0;background:none;font:inherit;font-size:15px;color:var(--muted);padding:8px 12px;border-radius:999px;cursor:pointer;white-space:nowrap}",
    ".sn .grp.open>button{background:var(--panel2);color:var(--text)}",
    ".sn .grp>button::after{content:'\\25BE';font-size:10px;margin-left:5px;opacity:.7}",
    ".sn .menu{display:none;position:absolute;left:0;top:calc(100% + 6px);min-width:232px;background:var(--panel);border-radius:16px;box-shadow:0 18px 40px rgba(9,52,63,.18);padding:6px;z-index:50}",
    ".sn .grp.open .menu{display:block}",
    ".sn .menu a{display:block;padding:9px 12px;border-radius:10px;color:var(--text);font-size:15px;white-space:nowrap}",
    ".sn .menu a.cur{background:var(--panel2)}",
    "@media (hover:hover){.sn .grp>button:hover{background:var(--panel2);color:var(--text)}.sn .menu a:hover{background:var(--panel2)}}",
    "@media (max-width:920px){.links.sn{display:none!important}.links.sn.open{display:flex!important;position:fixed;left:0;right:0;top:69px;max-height:calc(100dvh - 69px);overflow:auto;overscroll-behavior:contain;background:var(--bg);border-bottom:1px solid var(--line);padding:8px 16px 18px;z-index:40;flex-direction:column;align-items:stretch}",
    ".links.sn.open .grp>button{display:block;width:100%;text-align:left;font-weight:700;color:var(--text);padding:10px 4px}",
    ".links.sn.open .grp>button::after{content:''}",
    ".links.sn.open .menu{display:block;position:static;box-shadow:none;background:none;padding:0 0 6px 8px;min-width:0}}"
  ].join("\n");

  function build(links, isEn) {
    links.innerHTML = "";
    var here = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    MENU.forEach(function (group, gi) {
      var box = document.createElement("div");
      box.className = "grp";
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = isEn ? group.en : group.th;
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-haspopup", "true");
      var menu = document.createElement("div");
      menu.className = "menu";
      menu.id = "sn-menu-" + gi;
      btn.setAttribute("aria-controls", menu.id);
      group.items.forEach(function (it) {
        var a = document.createElement("a");
        a.href = it[0];
        a.textContent = isEn ? it[2] : it[1];
        var page = it[0].split("#")[0];
        if (page === here && it[0].indexOf("#") === -1) {
          a.className = "cur";
          a.setAttribute("aria-current", "page");
        }
        a.addEventListener("click", function () {
          links.classList.remove("open");
          box.classList.remove("open");
          btn.setAttribute("aria-expanded", "false");
        });
        menu.appendChild(a);
      });
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        var wasOpen = box.classList.contains("open");
        links.querySelectorAll(".grp").forEach(function (g) {
          g.classList.remove("open");
          var b = g.querySelector("button");
          if (b) b.setAttribute("aria-expanded", "false");
        });
        if (!wasOpen) {
          box.classList.add("open");
          btn.setAttribute("aria-expanded", "true");
        }
      });
      box.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && box.classList.contains("open")) {
          e.stopPropagation();
          box.classList.remove("open");
          btn.setAttribute("aria-expanded", "false");
          btn.focus();
        }
      });
      box.appendChild(btn);
      box.appendChild(menu);
      links.appendChild(box);
    });
  }

  function mount() {
    var links = document.querySelector("nav .links");
    if (!links) return;
    var style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);
    links.classList.add("sn");
    links.id = "siteLinks";

    // Skip link: first focusable element, so keyboard users can pass the nav.
    var main = document.querySelector("main");
    if (main && !main.id) main.id = "main";
    if (main && !document.querySelector(".skip")) {
      var skip = document.createElement("a");
      skip.className = "skip";
      skip.href = "#main";
      skip.textContent = document.documentElement.lang === "en" ? "Skip to content" : "ข้ามไปที่เนื้อหา";
      var navEl = document.querySelector("nav");
      navEl.parentNode.insertBefore(skip, navEl);
    }

    build(links, document.documentElement.lang === "en");

    var burger = document.querySelector("[data-burger]");
    var setDrawer = function (open) {
      links.classList.toggle("open", open);
      if (burger) burger.setAttribute("aria-expanded", open ? "true" : "false");
      document.body.style.overflow = open ? "hidden" : "";
    };
    if (burger) {
      burger.setAttribute("aria-controls", "siteLinks");
      burger.setAttribute("aria-expanded", "false");
      burger.addEventListener("click", function (e) {
        e.stopPropagation();
        setDrawer(!links.classList.contains("open"));
      });
    }
    document.addEventListener("click", function () {
      links.querySelectorAll(".grp").forEach(function (g) {
        g.classList.remove("open");
        var b = g.querySelector("button");
        if (b) b.setAttribute("aria-expanded", "false");
      });
      if (links.classList.contains("open")) setDrawer(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      var grp = links.querySelector(".grp.open");
      if (grp) {
        grp.classList.remove("open");
        var b = grp.querySelector("button");
        if (b) { b.setAttribute("aria-expanded", "false"); b.focus(); }
        return;
      }
      if (links.classList.contains("open")) {
        setDrawer(false);
        if (burger) burger.focus();
      }
    });
    links.addEventListener("click", function (e) { e.stopPropagation(); });
    document.addEventListener("gwxlang", function (e) {
      build(links, e.detail.lang === "en");
      var sk = document.querySelector(".skip");
      if (sk) sk.textContent = e.detail.lang === "en" ? "Skip to content" : "ข้ามไปที่เนื้อหา";
    });

    var nav = document.querySelector("nav");
    if (nav) {
      var onScroll = function () { nav.classList.toggle("scrolled", window.scrollY > 10); };
      window.addEventListener("scroll", onScroll, { passive: true });
      onScroll();
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
