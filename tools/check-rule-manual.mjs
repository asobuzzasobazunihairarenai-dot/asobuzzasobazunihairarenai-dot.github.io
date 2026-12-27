// 【続き1218】くわしい説明書: 日本語と英語の形がそろっているか・図や文の鍵が在るかを見る。
//   英語だけ章が足りない・図の名前の打ち間違い（黙って何も出ない）を、画面を開かずに見つける。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const R = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const 読む = async (f) => (await import("data:text/javascript," + encodeURIComponent(fs.readFileSync(path.join(R, f), "utf8")))).RULE_MANUAL;
const ja = await 読む("rule-manual-text.ja.js"), en = await 読む("rule-manual-text.en.js");
const 画面 = fs.readFileSync(path.join(R, "rule-manual.js"), "utf8"), 言葉 = fs.readFileSync(path.join(R, "ui-text.js"), "utf8");
const 悪 = [];
const 種 = (b) => Object.keys(b)[0];
if (ja.map((c) => c.id).join() !== en.map((c) => c.id).join()) 悪.push("章の並びが違う");
let 塊 = 0, 図 = 0;
ja.forEach((c, i) => {
  const d = en[i]?.blocks ?? [];
  if (c.blocks.length !== d.length) 悪.push(`${c.id}: 塊の数 ja ${c.blocks.length} / en ${d.length}`);
  c.blocks.forEach((b, k) => {
    塊++;
    const n = 種(b), e = d[k] ?? {};
    if (n !== 種(e) || (Array.isArray(b[n]) && b[n].length !== e[n].length) || (n === "fig" && b.fig !== e.fig)) 悪.push(`${c.id} の ${k + 1} 番目の塊（${n}）が英語とそろっていない`);
    if (n === "fig" && ++図 && !new RegExp(`^  ${b.fig}(\\(|:)`, "m").test(画面)) 悪.push(`図 ${b.fig} を描く所が無い`);
    for (const 文 of [b, e].flatMap((x) => Object.values(x).flat())) if ((文.split("**").length - 1) % 2) 悪.push(`${c.id}: 「**」が閉じていない: ${文.slice(0, 30)}`);
  });
});
const 鍵 = new Set([...画面.matchAll(/"((?:rm|help|cdx)\.[\w.]+)"/g)].map((m) => m[1]));
for (const k of ["flavor", "symbol", "color", "name", "arrive", "hand"]) 鍵.add(`rm.card.${k}`);
for (const k of ["field", "gate", "lock", "others"]) 鍵.add(`rm.board.${k}`);
for (const k of ["lock", "hand", "move"]) 鍵.add(`rm.flow.${k}`);
for (const k of 鍵) {
  const n = 言葉.split(`"${k}":`).length - 1;
  if (n !== 2) 悪.push(`文 ${k} が ${n} 個（日本語と英語で2個のはず）`);
}
if (塊 < 50 || 図 < 8 || 鍵.size < 25) 悪.push(`見た数が少なすぎる（塊 ${塊}・図 ${図}・鍵 ${鍵.size}）＝読めていない`);
if (悪.length) {
  console.log("❌ くわしい説明書:\n  " + 悪.join("\n  "));
  process.exit(1);
}
console.log(`✅ 問題なし（章 ${ja.length}・塊 ${塊}・図 ${図}・文の鍵 ${鍵.size}）`);
