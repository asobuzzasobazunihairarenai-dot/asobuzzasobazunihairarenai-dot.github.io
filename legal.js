/* 利用規約・プライバシーポリシーのページの言語切り替え。terms.html / privacy.html が共有する。
 *
 * ⚠ アプリの言語設定（localStorage の "so7-lang"）は **読むだけ**。ここから書き換えない
 *   ——規約を英語で読んだだけでゲームの表示言語まで変わるのは、頼んでいない変化なので。
 *   読む順番はアプリ本体（src/i18n.js）と同じ: ?lang= → 保存値 → 既定(ja)。
 * ⚠ JS が動かない端末では **両方の言語が並んで出る**（hidden を外せないだけ）。
 *   規約は読めなければ意味が無いので、そちらの方がましと判断した。
 * ⚠ ES5 で書いてある（古い端末でも規約は読めるようにするため）。本体の src/*.js とは別物。
 */
(function () {
  "use strict";

  var LANGS = ["ja", "en"];

  function pick() {
    try {
      var p = new URLSearchParams(location.search).get("lang");
      if (p && LANGS.indexOf(p) >= 0) return p;
    } catch (e) {}
    try {
      var saved = localStorage.getItem("so7-lang");
      if (saved && LANGS.indexOf(saved) >= 0) return saved;
    } catch (e) {}
    return "ja";
  }

  var titles = {
    ja: document.title,
    en: (document.body && document.body.getAttribute("data-legal-title-en")) || document.title,
  };

  function apply(lang) {
    var blocks = document.querySelectorAll("[data-legal-lang]");
    for (var i = 0; i < blocks.length; i++) {
      blocks[i].hidden = blocks[i].getAttribute("data-legal-lang") !== lang;
    }
    var btns = document.querySelectorAll("[data-legal-set]");
    for (var j = 0; j < btns.length; j++) {
      btns[j].setAttribute(
        "aria-pressed",
        btns[j].getAttribute("data-legal-set") === lang ? "true" : "false"
      );
    }
    try { document.documentElement.setAttribute("lang", lang); } catch (e) {}
    document.title = titles[lang] || titles.ja;
  }

  var buttons = document.querySelectorAll("[data-legal-set]");
  for (var k = 0; k < buttons.length; k++) {
    buttons[k].addEventListener("click", function () {
      apply(this.getAttribute("data-legal-set"));
      try { window.scrollTo(0, 0); } catch (e) {}
    });
  }

  apply(pick());
})();
