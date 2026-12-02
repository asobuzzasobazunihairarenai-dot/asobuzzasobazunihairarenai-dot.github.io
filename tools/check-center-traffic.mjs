// 「画面の中央で演出どうしがぶつからないか」を見る検査。
//
//   node tools/check-center-traffic.mjs
//
// 【なぜ要るか】**最近の演出の報告は、ほぼ全部この種類だった**:
//   ・#901 … 色者の見せ場に**お知らせが重なった**（見せ場が交通整理の名簿に無かった）
//   ・#882 … 見せ場が終わる前に次のターンへ進んだ（待っていなかった）
//   ・#903 … カードの詳細が拡大カードの**下**に出た（重なり順が逆）
//   ・#270 … フェイズ告知が2枚重なった
//   共通しているのは「**同じ瞬間に、同じ場所を、2つが取り合った**」こと。
//
// 【交通整理の仕組み】`src/anim-gate.js` が「中央が空くまで待つ」を持っている
//   （`waitForNoticeSlot`）。ただし**何がふさいでいるかの見分けが決め打ち**だったので、
//   新しい見せ場を作るたびに名簿へ足すのを覚えていないといけなかった（#901 はその取りこぼし）。
//   ⇒ 続き950 で「**占めている物が自分から名乗る**」形にした（`markCenterBusy`）。
//
// 【見るもの】
//   ① 交通整理が、その印を**本当に見ているか**（見る所が消えたら、名乗っても無意味になる）
//   ② 中央を占める見せ場が、その印を**付けているか**
//   ③ 画面の真ん中・全画面に出る層（z-index 1万以上）に**同じ値のかぶりが増えていないか**
//      ⚠ 同じ値そのものは**悪ではない**——同時に出ない同格のモーダル群は、わざと同じ値に
//        してある（10002 のふつうの確認、10621/10631 の上の段…）。**いまの数より増やさない**
//        ことだけを見る（増えたら、本当に同時に出ないのかを人が考える合図）。
// 🔴 母数を毎回出す（探し方が空振りすると「0件＝合格」になるため）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripJs } from "./js-strip.mjs";

// ⚠ `new URL(import.meta.url).pathname` は**percent-encode されたまま**なので、
//   日本語やスペースを含むこのフォルダでは開けない（実際にそれで落ちた）。
//   他の道具と同じく `fileURLToPath` を使う。
const 根 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const 読む = (p) => fs.readFileSync(path.join(根, p), "utf8");
const 問題 = [];

// ══ ① 交通整理が印を見ているか ═════════════════════════════
const gate生 = 読む("src/anim-gate.js");
const gate = stripJs(gate生);
{
  const 印の名 = gate生.match(/CENTER_BUSY_ATTR\s*=\s*"([^"]+)"/)?.[1] ?? null;
  const ある = (名, 可) => {
    console.log((可 ? "  ✅ " : "  🔴 ") + 名);
    if (!可) 問題.push("交通整理（anim-gate.js）: " + 名 + " … が満たされていない");
  };
  ある("中央を占める印の名前がある（CENTER_BUSY_ATTR）: " + 印の名, !!印の名);
  ある("名乗るための関数がある（markCenterBusy）", /export function markCenterBusy/.test(gate));
  // 🔴 「お知らせを出してよいか」を決める所が、本当にその印を見ているか。
  const 判定 = gate.slice(gate.indexOf("function isBlockingModalVisible"), gate.indexOf("function isBlockingModalVisible") + 1400);
  ある("🔴 中央がふさがっているかの判定が、その印を見ている", 判定.includes("CENTER_BUSY_ATTR"));
  const 名指し = gate.slice(gate.indexOf("export function describeCenterBlocker"), gate.indexOf("export function describeCenterBlocker") + 1800);
  ある("待たされた理由の名指しも、その印を見ている（報告で分かるように）", 名指し.includes("CENTER_BUSY_ATTR"));
}

// ══ ② 中央の見せ場が名乗っているか ═════════════════════════
// ⚠ 名簿は**ここにしか置かない**。中央を占める物を新しく作ったら、ここへ1行足す
//   （足し忘れても、その見せ場の上にお知らせが重なるだけで静かに壊れるので、機械で見張る）。
const 名乗るべき = [
  ["src/shikija-show.js", "色者の見せ場（#901 でお知らせが上に座った）"],
  ["src/turn-announce.js", "ターン告知のトースト（main.js が別の仕組みを後付けしていた）"],
];
console.log("── ② 中央を占める見せ場が、自分から名乗っているか ──");
for (const [f, なに] of 名乗るべき) {
  const s = stripJs(読む(f));
  const 可 = /markCenterBusy\s*\(/.test(s);
  console.log((可 ? "  ✅ " : "  🔴 ") + f + " … " + なに);
  if (!可) 問題.push(f + " が markCenterBusy で名乗っていない（" + なに + "）⇒ お知らせがこの上に重なる");
}

// ══ ③ 中央・全画面の層の、同じ値のかぶり ════════════════════
// 🔴 いまの数。**増やさない**ことだけを見る（同じ値そのものは悪ではない＝上の説明）。
// ⚠ 減らしたら、この数も下げること（緩いままにすると、増えても気づけない）。
// 🔴 数えるのは「組の数」ではなく「**同じ値を使っている規則の数**」。
//   最初は組の数で見ていたが、A/B で**素通りした**——`#connection-notice` を
//   既に3つが使っている値へ移しても、**組の数は変わらない**ので気づけなかった。
//   続き950 の時点で **53件**（`#connection-notice` を空いている 10760 へ逃がした後）。
const いまのかぶり = 53;
{
  const css = 読む("src/style.css").replace(/\/\*[\s\S]*?\*\//g, ""); // 🔴 コメントを落としてから（続き941）
  const 層 = [];
  for (const r of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const z = r[2].match(/z-index:\s*(\d+)/);
    if (!z || !/position:\s*fixed/.test(r[2])) continue;
    const c = r[2];
    const 全画面 = /inset:\s*0/.test(c) || (/top:\s*0/.test(c) && /left:\s*0/.test(c));
    const 中央 = /left:\s*50%/.test(c) || /top:\s*50%/.test(c) || /translate\(-50%/.test(c) || /margin-inline:\s*auto/.test(c);
    if (!全画面 && !中央) continue;
    if (Number(z[1]) < 10000) continue;
    層.push({ 選: r[1].trim().split("\n").pop().trim().slice(0, 46), z: Number(z[1]) });
  }
  const m = new Map();
  for (const x of 層) {
    if (!m.has(x.z)) m.set(x.z, []);
    m.get(x.z).push(x.選);
  }
  const かぶりの組 = [...m].filter(([, a]) => a.length > 1);
  // 🔴 数えるのは**組の数ではなく、かぶっている規則の数**。
  //   組の数で見ていたら、**既にある組に1つ増えても気づけなかった**（A/B で素通りして分かった
  //   ——`#connection-notice` を既に3つが使う値に移しても、組の数は変わらない）。
  const かぶり = { length: かぶりの組.reduce((s, [, a]) => s + a.length, 0) };
  console.log("── ③ 画面の中央・全画面に出る層（z-index 1万以上）──");
  console.log("  ⓘ 層: " + 層.length + " 件 ／ 同じ値を使っている規則: " + かぶり.length + " 件（" + かぶりの組.length + " 組・いまの上限 " + いまのかぶり + "）");
  if (層.length < 50) {
    console.log("❌ 検査そのものが怪しい: 層が " + 層.length + " 件しか読めない");
    process.exit(2);
  }
  if (かぶり.length > いまのかぶり) {
    問題.push(
      "中央・全画面の層で、同じ z-index を使っている規則が " + かぶり.length + " 件に増えた（前は " + いまのかぶり + " 件）" +
        " ⇒ 本当に同時に出ないかを確かめること。同時に出るなら、どちらが前かが DOM の順で決まってしまう"
    );
    for (const [z, a] of かぶりの組.slice(0, 6)) console.log("     " + z + ": " + a.join(" / "));
  }
  if (かぶり.length < いまのかぶり) {
    console.log("  ⓘ かぶりが " + かぶり.length + " 件に減った。この検査の『いまのかぶり』も下げてよい。");
  }
}

console.log("");
if (問題.length === 0) {
  console.log("✅ 問題なし（中央の交通整理は繋がっていて、重なりも増えていない）");
  process.exit(0);
}
console.log("❌ " + 問題.length + " 件");
for (const p of 問題) console.log("  - " + p);
process.exit(1);
