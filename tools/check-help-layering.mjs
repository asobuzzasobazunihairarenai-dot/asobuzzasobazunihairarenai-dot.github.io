// 【検査50本目・続き1111】ヘルプの窓が、全画面ページの後ろに埋まらないかを見張る。
//
// 🔴 なぜ要るか: #119（ショップでヘルプが背面）・#139（マイページで背面）・#443（マイページで
//   ランキングの2択が背面）・#1035（マイページでヘルプが背面）＝**同じ家族が4度**起きている。
//
// 🔴 既にある見張り（src/nav-layering-check.js）はこれを**捕まえられなかった**。実測した理由:
//   あちらは `openHelpPanel()` を**直に呼ぶ**が、その道ではマイページが DOM から**消える**ので
//   「後ろに残っている」条件に当たらない。遊ぶ人が押す**本物のヘルプボタン**の道では
//   マイページは消えず、ヘルプだけが後ろに回る。⇒ 開き方に依らない**静的な検査**で守る。
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8")
  // 🔴 注釈の中の波カッコ（例: createBackdrop(…, {zIndex})）が規則の切れ目に見えるので先に落とす。
  .replace(/\/\*[\s\S]*?\*\//g, "");
const helpJs = readFileSync(new URL("../src/help.js", import.meta.url), "utf8");

const 失敗 = [];
const zを読む = (選択子) => {
  // `#id {` … `z-index: N;` を、その規則の中だけで探す（@media の中も拾う）。
  const re = new RegExp(選択子 + "(?![-\\w])[^{};]*\\{([^{}]*)\\}", "g");
  const 値 = [];
  let m;
  while ((m = re.exec(css))) {
    const z = /z-index:\s*(-?\d+)/.exec(m[1]);
    if (z) 値.push(Number(z[1]));
  }
  return 値;
};

const ページ = ["#shop-panel", "#profile-page", "#ranking-page", "#codex-page", "#my-deck-page"];
const 最大 = {};
for (const sel of [...ページ, "#help-panel", "#help-item-modal", "#ranking-choice-menu"]) {
  const v = zを読む(sel);
  if (!v.length) { 失敗.push("z-index が見つからない: " + sel); continue; }
  最大[sel] = Math.max(...v);
}
if (失敗.length === 0) {
  for (const sel of ページ) {
    if (最大["#help-panel"] <= 最大[sel]) {
      失敗.push(`ヘルプ(${最大["#help-panel"]}) が ${sel}(${最大[sel]}) より手前でない＝背面に埋まる（#1035 の再発）`);
    }
  }
  if (最大["#help-panel"] <= 最大["#ranking-choice-menu"]) {
    失敗.push(`ヘルプ(${最大["#help-panel"]}) がランキングの2択(${最大["#ranking-choice-menu"]}) より手前でない`);
  }
  if (最大["#help-item-modal"] <= 最大["#help-panel"]) {
    失敗.push(`ヘルプの中の用語の窓(${最大["#help-item-modal"]}) がヘルプ(${最大["#help-panel"]}) より手前でない＝中身が見えない`);
  }
}

// 🔴 覆いの重なり順は **CSS ではなく help.js の createBackdrop(…, {zIndex})** が決める
//   （#443 で覆いだけ取り残した実害がある）。窓のすぐ下に居ることを見る。
const 覆い = [...helpJs.matchAll(/createBackdrop\([^)]*zIndex:\s*(\d+)/g)].map((m) => Number(m[1]));
if (覆い.length !== 2) {
  失敗.push("help.js の createBackdrop の zIndex が 2 件見つからない（実際: " + 覆い.length + " 件）");
} else {
  const 並び = [...覆い].sort((a, b) => a - b);
  const 窓 = [最大["#help-panel"], 最大["#help-item-modal"]].sort((a, b) => a - b);
  for (let i = 0; i < 2; i++) {
    if (並び[i] !== 窓[i] - 1) {
      失敗.push(`覆い ${並び[i]} が窓 ${窓[i]} のすぐ下に居ない（CSS だけ上げて覆いを置き去りにした＝#443 の形）`);
    }
  }
}

if (失敗.length) {
  console.log("❌ ヘルプの重なり順に問題 " + 失敗.length + " 件");
  for (const t of 失敗) console.log("  ・" + t);
  process.exit(1);
}
console.log("✅ 問題なし（ヘルプ " + 最大["#help-panel"] + " ／ 用語の窓 " + 最大["#help-item-modal"] + " ／ 覆い " + 覆い.join("・") + "）");
