// 【続き1094】四隅のかぎ飾りの当て先を見張る。
//
// 装丁の四隅のかぎは**2通りの描き方**を使い分けている:
//   ・流れない窓（中身が溢れない窓）… `::after`（絶対配置）
//   ・流れる窓（overflow-y: auto）  … `background-image`（流しても留まる）
// 🔴 **絶対配置の飾りは、中身を流すと一緒に動いて外れる**（実測: 400px 流すと 320px ずれた。
//    position: fixed も、箱が transform を持つと同じようにずれる）。
//    なので「どの窓が流れるか」の名簿がズレると、**その窓で飾りが外れる**。
//
// この検査は、名簿を**実物から数え直して** ui-v2.css の2つの一覧と突き合わせる。
//   ① CSS（style.css / ui-v2.css。@media の中の規則も見る）の overflow(-y): auto|scroll
//   ② JS のインライン指定（例: deck-viewer.js の style.cssText）
//
// 【窓を足した人へ】新しい窓が流れるようになったら、ここが名指しで落ちる。
//   ui-v2.css の続き1094 のブロックで、`:not(#その窓)` を①の鎖へ、`#その窓` を②の一覧へ足す。
//   ただし**その窓が自前の background-image を持っているなら②には足さない**
//   （地の絵が消える）。その時は「かぎ無し」で、下の 外す に理由つきで足す。

import fs from "node:fs";
import path from "node:path";

const CSS = ["src/style.css", "src/ui-v2.css"];
const 窓か = (n) => /-modal$/.test(n);

// ── 外すもの（理由つき）──────────────────────────────
// 自前の background-image を持つ窓は、背景でかぎを描くとその地が消える。
const 外す = [
  { 名: "friends-modal", 訳: "暗いテーマで自前のグラデーションを持っている（実測）" },
];

// ① 流れる窓を数える
const 流れる = new Set();
const 出どころ = new Map();
for (const f of CSS) {
  const 素 = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(素))) {
    const sel = m[1].trim(), body = m[2];
    if (/^@/.test(sel)) continue;
    if (!/(?:^|;|\s)overflow(-y)?\s*:\s*(auto|scroll)/.test(body)) continue;
    for (const one of sel.split(",")) {
      const s = one.trim();
      if (/::?(before|after)/.test(s)) continue;
      const 末 = s.split(/[\s>+~]+/).filter(Boolean).pop() || "";
      for (const p of (末.match(/[#.][A-Za-z0-9_-]+/g) || [])) {
        const n = p.slice(1);
        if (窓か(n)) { 流れる.add(n); if (!出どころ.has(n)) 出どころ.set(n, f); }
      }
    }
  }
}
for (const f of fs.readdirSync("src")) {
  if (!/\.js$/.test(f) || /^changelog\.js$|^handled-bug/.test(f)) continue;
  const ls = fs.readFileSync(path.join("src", f), "utf8").split(/\r?\n/);
  ls.forEach((l, i) => {
    if (!/overflow(-y)?\s*[:=]\s*["']?\s*(auto|scroll)/.test(l)) return;
    const 窓 = ls.slice(Math.max(0, i - 14), i + 4).join("\n");
    const mm = /\.id\s*=\s*"([A-Za-z0-9_-]*-modal)"/.exec(窓);
    if (mm) { 流れる.add(mm[1]); if (!出どころ.has(mm[1])) 出どころ.set(mm[1], "src/" + f + "（インライン）"); }
  });
}
const 名簿 = [...流れる].sort();

// ② ui-v2.css に書いてある2つの一覧を読む
const v2 = fs.readFileSync("src/ui-v2.css", "utf8");
const 塊 = v2.slice(v2.indexOf("【2026-12-14・続き1094】"));
if (!塊) { console.log("❌ ui-v2.css に続き1094 のブロックが無い"); process.exit(1); }

// 🔴 **擬似要素は選択子の最後**でなければ、規則ごと無効になる（実測で 0/35 枚になった）。
//    なので :not() の鎖は `::after` の**前**に並ぶ。
const 鎖部 = /:not\(\.is-peeking\)((?::not\(#[A-Za-z0-9_-]+\))+)::after/.exec(塊);
if (!鎖部) { console.log("❌ ①（::after）の :not() の鎖が読めない"); process.exit(1); }
const 書いた鎖 = [...鎖部[1].matchAll(/:not\(#([A-Za-z0-9_-]+)\)/g)].map((m) => m[1]).sort();

const 正部 = /body\.ui-v2 :is\(\s*([^)]*?)\)\s*\{/.exec(塊.slice(塊.indexOf("/* ② 流れる窓")));
if (!正部) { console.log("❌ ②（background）の一覧が読めない"); process.exit(1); }
const 書いた正 = [...正部[1].matchAll(/#([A-Za-z0-9_-]+)/g)].map((m) => m[1]).sort();

// ③ 突き合わせ
const 問題 = [];
const 差 = (a, b) => ({ 足りない: a.filter((x) => !b.includes(x)), 余分: b.filter((x) => !a.includes(x)) });

const d1 = 差(名簿, 書いた鎖);
if (d1.足りない.length || d1.余分.length) {
  問題.push("①（::after の :not() の鎖）が名簿とズレている。"
    + (d1.足りない.length ? "\n      足りない（この窓で飾りが外れる）: " + d1.足りない.join(" ") : "")
    + (d1.余分.length ? "\n      余分（流れないのに外している）: " + d1.余分.join(" ") : ""));
}
const 正しい正 = 名簿.filter((n) => !外す.some((o) => o.名 === n));
const d2 = 差(正しい正, 書いた正);
if (d2.足りない.length || d2.余分.length) {
  問題.push("②（background で描く一覧）が名簿とズレている。"
    + (d2.足りない.length ? "\n      足りない（この窓にかぎが付かない）: " + d2.足りない.join(" ") : "")
    + (d2.余分.length ? "\n      余分: " + d2.余分.join(" ") : ""));
}
// ④ 背景は必ずロングハンドで（短縮で書くと地の色が消える）
const 背景の塊 = 塊.slice(塊.indexOf("/* ② 流れる窓"));
if (/(?:^|[\s;{])background\s*:/.test(背景の塊.slice(0, 背景の塊.indexOf("}") + 1))) {
  問題.push("②で `background:`（短縮）を使っている。**地の色が消える**のでロングハンドで書く。");
}
// ⑤ 外した窓が、本当に自前の背景の絵を持っているか（理由が古くなっていないか）
for (const o of 外す) {
  const 持つ = CSS.some((f) => {
    const 素 = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const re = new RegExp("#" + o.名 + "[^{}]*\\{([^{}]*)\\}", "g");
    let m;
    while ((m = re.exec(素))) if (/background(-image)?\s*:\s*[^;]*(gradient|url)/.test(m[1])) return true;
    return false;
  });
  if (!持つ) 問題.push("外してある #" + o.名 + " は、もう自前の背景の絵を持っていない（"
    + o.訳 + "）。②の一覧へ戻してよい。");
}

console.log("  ⓘ 流れる窓: " + 名簿.length + "枚 ／ 背景で描く: " + 正しい正.length + "枚 ／ 外す: " + 外す.length + "枚");
if (問題.length) {
  console.log("❌ 四隅のかぎの当て先に問題 " + 問題.length + " 件");
  for (const p of 問題) console.log("  ・" + p);
  console.log("\n  いまの正しい名簿:");
  console.log("    :not() の鎖 ← " + 名簿.map((n) => ":not(#" + n + ")").join(""));
  console.log("    background の一覧 ← " + 正しい正.map((n) => "#" + n).join(", "));
  process.exit(1);
}
console.log("✅ 問題なし（四隅のかぎは、流れる窓・流れない窓のどちらにも正しく当たっている）");
