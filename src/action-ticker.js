// 【続き1085】カード以外の行動の実況（いまは駒の移動だけ）。
//
// ユーザー要望（続き1065 の案②への答え・2026-12-13 に見せ方を選んでもらった）:
//   「短い一行を控えめに」——カードを使った時の大きな表示（.card-arrival-modal）とは
//   別物にする。駒の移動は**毎ターン必ず起きる**ので、同じ大きさで出すと画面の右上が
//   ほぼ常に埋まってしまう。
//
// 🔴 **import を1つも持たない葉**（文字を受け取って出すだけ。何を出すかは呼ぶ側が決める）。
// ⚠ 連続して来たら**積まずに置き換える**（最新だけ）。移動は複数歩に分かれて届くので、
//   積むと同じ人の一行が何本も並ぶ。
// ⚠ `pointer-events: none`（CSS）なので、下の盤面の操作を1ミリも邪魔しない。

const HOLD_MS = 1800;
let el = null;
let timer = null;

function ensureEl() {
  if (el && el.isConnected) return el;
  el = document.createElement("div");
  el.className = "action-ticker";
  el.id = "action-ticker";
  // 読み上げにも流す（目で追えない人にも届く）。polite ＝ 他の読み上げを割り込まない。
  el.setAttribute("aria-live", "polite");
  document.body.appendChild(el);
  return el;
}

// 【続き1087】`holdMs` で出している長さを変えられる（既定は移動の 1.8秒）。
//   リーチの知らせは移動より重い情報なので、少しだけ長く出す。
export function showActionTicker(text, holdMs) {
  const s = String(text || "").trim();
  if (!s) return;
  const node = ensureEl();
  node.textContent = s;
  node.classList.add("is-in");
  clearTimeout(timer);
  const 長さ = Number.isFinite(holdMs) && holdMs > 0 ? holdMs : HOLD_MS;
  timer = setTimeout(() => {
    node.classList.remove("is-in");
  }, 長さ);
}

// 勝利演出やモーダルの前に、出ているものを畳む。
export function hideActionTicker() {
  clearTimeout(timer);
  timer = null;
  el?.classList.remove("is-in");
}
