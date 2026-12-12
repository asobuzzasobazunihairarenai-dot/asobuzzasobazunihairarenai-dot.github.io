// 🔴【続き1074】初回だけ出す「利用規約・プライバシーポリシーへの同意」。
//
// 規約そのものは terms.html / privacy.html（**アプリ本体から独立した素のHTML**）。
// アプリが壊れていても読めるようにしてある＝理由は legal.css の冒頭に書いた。
//
// ⚠ **版（VERSION）を持たせてある。** 規約を実質的に変えた時はここを上げると、
//   次に開いた人へもう一度だけ出る。上げなければ、一度同意した人には二度と出ない。
//   ⓘ 「版を上げる＝全員にもう一度聞く」なので、字の直しでは上げないこと。
// ⚠ 装丁は α版のお知らせ（#alpha-notice-modal）の規則に**相乗り**している。
//   独自の地色を持たせると「このモーダルだけ浮いている」を作ることになる
//   （続き1020・1064 で2回直した所）。暗い／明るい／スマホの3つとも向こうに付いている。
// ⚠ 依存は ui-text と ui-helpers だけ（葉に近い＝読み込みの輪にならない）。
// ⚠ 閉じる道は「同意」だけ。背景を押しても閉じない——同意を取る箱なので、
//   うっかり触って消えると「同意した」のか「消しただけ」なのか分からなくなる。
import { t } from "./ui-text.js";
import { createBackdrop } from "./ui-helpers.js";

const KEY = "so7-legal-agreed";
const VERSION = "2026-12-12";

// ⚠ 開いている最中にもう一度呼ばれることがある（ホーム画面を描き直した時など）。
//   箱を2つ出すわけにはいかないが、**2人目の約束を宙に浮かせてもいけない**
//   ——浮かせると、その呼び出しの続き（α版のお知らせ・運営からのお知らせ）が
//   二度と走らない。だから待っている人を全員ここに控えて、閉じる時にまとめて返す。
let 待っている人 = [];

export function hasAgreedToLegal() {
  try {
    return localStorage.getItem(KEY) === VERSION;
  } catch (err) {
    // 保存が使えない端末（プライベートモード等）では毎回出る。
    // 出し続ける方が、黙って同意済みにするより正しい。
    return false;
  }
}

// ホーム画面を開いた時に呼ぶ。まだ同意していなければ出し、押されるまで解決しない。
// 既に同意していれば、何も出さずにすぐ解決する。
export function ensureLegalConsent() {
  if (hasAgreedToLegal()) return Promise.resolve();
  return new Promise((resolve) => {
    待っている人.push(resolve);
    showLegalConsent();
  });
}

function buildLink(labelKey, href) {
  const a = document.createElement("a");
  a.className = "legal-consent-link";
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = t(labelKey);
  return a;
}

function showLegalConsent() {
  if (document.getElementById("legal-consent-modal")) return;

  // 背景を押しても閉じない（同意を取る箱なので）。
  const backdrop = createBackdrop(() => {}, { dim: true, blocksGame: false, zIndex: 2700 });
  const modal = document.createElement("div");
  modal.id = "legal-consent-modal";

  const title = document.createElement("div");
  title.className = "alpha-notice-title";
  title.textContent = t("legal.title");
  modal.appendChild(title);

  const lead = document.createElement("div");
  lead.className = "alpha-notice-lead";
  lead.textContent = t("legal.lead");
  modal.appendChild(lead);

  const links = document.createElement("div");
  links.className = "legal-consent-links";
  links.appendChild(buildLink("opt.link.terms", "terms.html"));
  links.appendChild(buildLink("opt.link.privacy", "privacy.html"));
  modal.appendChild(links);

  const note = document.createElement("div");
  note.className = "alpha-notice-item-body";
  note.textContent = t("legal.note");
  modal.appendChild(note);

  const okBtn = document.createElement("button");
  okBtn.type = "button";
  okBtn.className = "alpha-notice-ok";
  okBtn.textContent = t("legal.ok");
  okBtn.addEventListener("click", () => {
    try {
      localStorage.setItem(KEY, VERSION);
    } catch (err) {
      // 保存できなくても先へ進める（遊べなくなる方が悪い）。次回また出るだけ。
    }
    backdrop.remove();
    modal.remove();
    // 控えを先に空にしてから呼ぶ（1人が例外を投げても、残りは呼ばれる）。
    const 返す相手 = 待っている人;
    待っている人 = [];
    for (const resolve of 返す相手) {
      try {
        resolve();
      } catch (err) {
        console.error("同意後の続きで例外", err);
      }
    }
  });
  modal.appendChild(okBtn);

  document.body.appendChild(backdrop);
  document.body.appendChild(modal);
}
