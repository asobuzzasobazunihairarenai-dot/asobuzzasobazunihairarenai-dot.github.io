// 🔴【続き898】**日本語に効果文があるカードは、英語にもあること。**
//
// 【なぜ要るか】card-text.js は「英語の欄が空なら日本語で出す」作りなので、
// 英語を書き忘れても**何も壊れない**——ただ英語で遊ぶ人の画面に**日本語が出るだけ**。
// 誰も気づかないまま残り、実際に **0th拡張33種・旧0th19種・1st 33種・志炎者7種**が
// 名前だけの状態で公開されていた（報告 #880 で初めて分かった）。
// ⇒ **セットを足した日に分かる**ようにする。
//
// 【決まり】日本語に arrival / hand / basic のどれかがあるなら、英語にも同じ欄があること。
// ⚠ ブーストの白紙カードは**日本語も空**なので対象外（自動で外れる＝名簿を持たない）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 🔴🔴【続き908】**名簿を手書きするのをやめた。** 続き904 で、続き882 に足したセットを
//   この名簿へ入れ忘れ、3枚とも英語が空のまま素通りした（名簿は必ず古くなる）。
//   ⇒ **src に在る card-text*.ja.js を全部拾う**。新しいセットは置いた日から見られる。
const 取る = (m) => {
  // 文の表は「id → 文」の object。export の名前はファイルごとに違うので、形で選ぶ。
  for (const v of Object.values(m)) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const 先 = Object.values(v)[0];
      if (先 && typeof 先 === "object" && !Array.isArray(先)) return v;
    }
  }
  return null;
};
// ⚠ 重ねる順番は card-text.js と同じ（土台の card-text.en.js が先・セットの表が後）。
//   名前順だと "." が "-" より後なので**土台が最後に来て上書きしてしまう**。
const 並べる = (列) => 列.sort((a, b) => (/^card-text\.(ja|en)\.js$/.test(a) ? -1 : /^card-text\.(ja|en)\.js$/.test(b) ? 1 : a.localeCompare(b)));
const 拾う = (印) => 並べる(fs.readdirSync(path.join(ROOT, "src")).filter((f) => 印.test(f)));
const ja一覧 = 拾う(/^card-text[\w.-]*\.ja\.js$/);
const en一覧 = 拾う(/^card-text[\w.-]*\.en\.js$/);

const 問題 = [];
let 見た = 0, 空でよい = 0;
const 行 = [];
if (ja一覧.length < 5) 問題.push("日本語の文の表が " + ja一覧.length + " 個しか見つからない（拾い方が壊れている）");

// 英語は**全部重ねてから**引く（ブーストのように、別のセットの札が土台の表に載っていることがある）。
const EN全 = {};
for (const f of en一覧) {
  const t = 取る(await import("file://" + path.join(ROOT, "src", f).replace(/\\/g, "/")));
  if (t) Object.assign(EN全, t);
}

for (const jaF of ja一覧) {
  const 名 = jaF.replace(/^card-text-?/, "").replace(/\.ja\.js$/, "") || "リメイク";
  const ja = 取る(await import("file://" + path.join(ROOT, "src", jaF).replace(/\\/g, "/")));
  const en = EN全;
  if (!ja) { 問題.push(名 + ": 中身を読めない（文の表の形ではない？）"); continue; }
  let 足りない = 0, 対象 = 0;
  for (const [id, t] of Object.entries(ja)) {
    const 中身がある = ["arrival", "hand", "basic"].some((k) => (t[k] || "").trim().length > 0);
    if (!中身がある) { 空でよい++; continue; } // 白紙カード等（英語も空でよい）
    対象++; 見た++;
    const e = en[id];
    if (!e) { 問題.push(名 + ": 英語に無い札 " + id); 足りない++; continue; }
    for (const k of ["arrival", "hand", "basic"]) {
      if ((t[k] || "").trim().length > 0 && !(e[k] || "").trim().length) {
        問題.push(名 + ": " + id + " の " + k + " が英語で空（英語で遊ぶ人には日本語のまま出る）");
        足りない++;
      }
    }
  }
  行.push("   " + 名.padEnd(8) + " " + (対象 - 足りない) + " / " + 対象 + (足りない ? "  🔴 " + 足りない + " 件" : ""));
}

// 0しか出ない検査にしない（母数が崩れたら分かる）
if (見た < 100) 問題.push("見た札が " + 見た + " 枚しかない（数え方が壊れている）");

if (問題.length) {
  console.error("❌ カード文の英語に問題 " + 問題.length + " 件");
  for (const p of 問題.slice(0, 20)) console.error("  🔴 " + p);
  if (問題.length > 20) console.error("  … ほか " + (問題.length - 20) + " 件");
  console.error("  ⇒ 英語の出どころ（tools/*-text-en.json）に足して、生成ツールを走らせ直してください。");
  process.exitCode = 1;
} else {
  console.log("✅ 問題なし（日本語に効果文がある " + 見た + " 枚は英語もそろっている。白紙など " + 空でよい + " 枚は対象外）");
  for (const l of 行) console.log(l);
}
