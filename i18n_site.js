/* GeoWrisX bilingual layer — data-en attributes, TH/EN toggle, persisted choice */
(function () {
  var KEY = "gwx_lang";
  var lang = "th";
  try { lang = new URLSearchParams(location.search).get("lang") || localStorage.getItem(KEY) || "th"; } catch (e) {}
  lang = lang === "en" ? "en" : "th";

  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }

  function apply(next) {
    lang = next === "en" ? "en" : "th";
    document.documentElement.lang = lang;

    each("[data-en]", function (el) {
      if (el.dataset.th === undefined) el.dataset.th = el.innerHTML;
      el.innerHTML = lang === "en" ? el.dataset.en : el.dataset.th;
    });
    each("[data-en-ph]", function (el) {
      if (el.dataset.thPh === undefined) el.dataset.thPh = el.getAttribute("placeholder") || "";
      el.setAttribute("placeholder", lang === "en" ? el.dataset.enPh : el.dataset.thPh);
    });
    each("[data-en-alt]", function (el) {
      if (el.dataset.thAlt === undefined) el.dataset.thAlt = el.getAttribute("alt") || "";
      el.setAttribute("alt", lang === "en" ? el.dataset.enAlt : el.dataset.thAlt);
    });
    each("[data-en-aria]", function (el) {
      if (el.dataset.thAria === undefined) el.dataset.thAria = el.getAttribute("aria-label") || "";
      el.setAttribute("aria-label", lang === "en" ? el.dataset.enAria : el.dataset.thAria);
    });
    each("[data-en-title]", function (el) {
      if (el.dataset.thTitle === undefined) el.dataset.thTitle = el.getAttribute("title") || "";
      el.setAttribute("title", lang === "en" ? el.dataset.enTitle : el.dataset.thTitle);
    });

    var title = document.querySelector("title[data-en]");
    if (title) {
      if (title.dataset.th === undefined) title.dataset.th = title.textContent;
      title.textContent = lang === "en" ? title.dataset.en : title.dataset.th;
    }
    each('meta[name="description"][data-en]', function (m) {
      if (m.dataset.th === undefined) m.dataset.th = m.content;
      m.content = lang === "en" ? m.dataset.en : m.dataset.th;
    });

    each("[data-lang-label]", function (el) {
      el.textContent = lang === "en" ? "TH" : "EN";
      // Accessible name must contain the visible label, or screen readers
      // announce something the sighted user cannot see.
      el.setAttribute("aria-label", lang === "en" ? "TH · switch to Thai" : "EN · เปลี่ยนภาษา");
    });
    each("[data-lang-value]", function (el) { el.textContent = lang === "en" ? "English" : "ไทย"; });

    try { localStorage.setItem(KEY, lang); } catch (e) {}
    document.dispatchEvent(new CustomEvent("gwxlang", { detail: { lang: lang } }));
  }

  window.GWX_I18N = {
    get lang() { return lang; },
    t: function (th, en) { return lang === "en" ? en : th; },
    set: apply
  };

  function boot() {
    each("[data-lang-toggle]", function (b) {
      b.addEventListener("click", function () { apply(lang === "en" ? "th" : "en"); });
    });
    apply(lang);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
