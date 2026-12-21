// 【続き1094／1095】四隅のかぎ飾りの当て先を見張る。
//
// 装丁の四隅のかぎは**3通りの描き方**を使い分けている:
//   ① 流れない窓（中身が溢れない窓）… `::after`（絶対配置）
//   ② 流れる窓（overflow-y: auto）  … `background-image`（流しても留まる）
//   ③ 流れる窓のうち自前の地の絵を持つもの … かぎ8層の**下に**その絵を重ねる
// 🔴 **絶対配置の飾りは、中身を流すと一緒に動いて外れる**（実測: 400px 流すと 320px ずれた。
//    position: fixed も、箱が transform を持つと同じようにずれる）。
//    なので「どの窓が流れるか」の名簿がズレると、**その窓で飾りが外れる**。
//
// この検査は、名簿を**実物から数え直して** ui-v2.css の一覧と突き合わせる。
//   ① CSS（style.css / ui-v2.css。@media の中の規則も見る）の overflow(-y): auto|scroll
//   ② JS のインライン指定（例: deck-viewer.js の style.cssText）
//
// 【窓を足した人へ】新しい窓が流れるようになったら、ここが名指しで落ちる。
//   ui-v2.css の続き1094 のブロックで、`:not(#その窓)` を①の鎖へ、`#その窓` を②の一覧へ足す。
//   ただし**その窓が自前の background-image を持っているなら②には足さない**
//   （地の絵が消える）。その時は③の形（絵を変数に出して、かぎの下に重ねる）にして、
//   下の 別描き へ1行足す。

import fs from "node:fs";
import path from "node:path";

const CSS = ["src/style.css", "src/ui-v2.css"];
const 窓か = (n) => /-modal$/.test(n);

// ── ④ そもそも装丁を当てない窓（紙そのものが無い窓）───────────────
// 🔴【続き1108】かぎも罫も**当てない**窓。ここに名を書いた窓は、①の鎖（:not）に在って
//    ②の一覧に無いのが正しい。「うっかり外した」のと「わざと外した」のを見分けるための枠。
//    ⚠ 足す時は必ず 訳 を書くこと（理由の無い除外は、いずれ誰かが戻してしまう）。
const 飾らない = [
  { 名: "card-note-modal", 訳: "カードの詳細は暗幕に浮かぶカードそのもの＝囲う紙が無い（続き1108・ユーザー要望）" },
];

// ── ③で描くもの（自前の地の絵を持つ窓）──────────────────────
const 別描き = [
  { 名: "friends-modal", 変数: "--friends-modal-bg", 訳: "暗いテーマで自前のグラデーションを持っている（実測）" },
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

// ② ui-v2.css に書いてある一覧を読む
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
const 正しい正 = 名簿.filter((n) => !別描き.some((o) => o.名 === n) && !飾らない.some((o) => o.名 === n));
const d2 = 差(正しい正, 書いた正);
if (d2.足りない.length || d2.余分.length) {
  問題.push("②（background で描く一覧）が名簿とズレている。"
    + (d2.足りない.length ? "\n      足りない（この窓にかぎが付かない）: " + d2.足りない.join(" ") : "")
    + (d2.余分.length ? "\n      余分: " + d2.余分.join(" ") : ""));
}
// ④ 背景は必ずロングハンドで（短縮で書くと地の色が消える）
// 🔴【続き1145】**終わりの印までで切る。** それまでは「② 以降はファイルの最後まで
//   全部 飾りの話」と読んでいたので、**後から足した別の画面の規則**（続き1136 の札）に
//   `background:` が在るだけで落ちていた（CI が2回ぶん赤だった）。
const 飾りの終わり = "── 窓の飾り（四隅のかぎ）の話はここまで";
const 背景の塊 = (() => {
  const 始 = 塊.indexOf("/* ② 流れる窓");
  const 終 = 塊.indexOf(飾りの終わり);
  return 終 > 始 ? 塊.slice(始, 終) : 塊.slice(始);
})();
if (/(?:^|[\s;{])background\s*:/.test(背景の塊.replace(/\/\*[\s\S]*?\*\//g, ""))) {
  問題.push("②／③で `background:`（短縮）を使っている。**地の色が消える**のでロングハンドで書く。");
}
// ⑤ かぎ8本の層は **1か所にだけ** 書く（続き1095。写しが増えると片方だけ直してズレる）
{
  const 素 = v2.replace(/\/\*[\s\S]*?\*\//g, "");
  const 定義 = (素.match(/--so7-dress-corner-image\s*:/g) || []).length;
  const 使用 = (素.match(/var\(--so7-dress-corner-image\)/g) || []).length;
  if (定義 !== 1) 問題.push("かぎ8層の定義（--so7-dress-corner-image）が " + 定義 + " か所ある。1か所にする。");
  if (使用 < 3) 問題.push("かぎ8層を var で引いていない所がある（引いているのは " + 使用 + " か所）。"
    + "①②③のどれかが 8層を書き写している＝片方だけ直すとズレる。");
  for (const 名 of ["--so7-dress-corner-position", "--so7-dress-corner-size"]) {
    if ((素.match(new RegExp(名 + "\\s*:", "g")) || []).length !== 1) {
      問題.push("かぎの位置／大きさの定義（" + 名 + "）が1か所でない。");
    }
  }
}
// ⑦【続き1108】飾らない窓は、①の鎖に在り（かぎが付かない）、内側の罫の当て先からも外れていること。
for (const o of 飾らない) {
  if (!書いた鎖.includes(o.名)) {
    問題.push("飾らないはずの #" + o.名 + " が①（::after）の :not() の鎖に無い＝かぎが付いてしまう。");
  }
  const 素 = v2.replace(/\/\*[\s\S]*?\*\//g, "");
  // ⚠ 当て先はカンマで何行も続くので、`)`の直後に `{` が来るとは限らない（最初こう書いて A/B で素通りした）。
  const 罫 = /body\.ui-v2 :is\(\[id\$="-modal"[^{]*\{[^}]*outline-offset\s*:\s*-0\.34rem/.exec(素);
  const 罫の選択子 = 罫 ? 罫[0] : "";
  if (罫の選択子 && !罫の選択子.includes(":not(#" + o.名 + ")")) {
    問題.push("飾らないはずの #" + o.名 + " が内側の金の罫の当て先に残っている（" + o.訳 + "）。");
  }
}

// ⑥ ③で描く窓 ── 絵が変数に出ていること・かぎの下に重ねていること・9層ぶん書いていること
for (const o of 別描き) {
  const 全CSS = CSS.map((f) => fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")).join("\n");
  const 絵 = new RegExp(o.変数 + "\\s*:\\s*[^;]*(gradient|url)").test(全CSS);
  if (!絵) {
    問題.push("③で描いている #" + o.名 + " は、もう自前の背景の絵（" + o.変数 + "）を持っていない（"
      + o.訳 + "）。②の一覧へ戻してよい。");
    continue;
  }
  const 規則 = new RegExp("body\\.ui-v2 #" + o.名 + "\\s*\\{([^}]*)\\}").exec(v2.replace(/\/\*[\s\S]*?\*\//g, ""));
  if (!規則) { 問題.push("③の規則（body.ui-v2 #" + o.名 + "）が ui-v2.css に無い＝この窓にかぎが付かない。"); continue; }
  const 中 = 規則[1];
  if (!new RegExp("background-image\\s*:\\s*var\\(--so7-dress-corner-image\\)\\s*,\\s*var\\(" + o.変数 + "\\)").test(中)) {
    問題.push("③（#" + o.名 + "）が「かぎ8層 ＋ var(" + o.変数 + ")」の順になっていない。"
      + "順番が逆だと地の絵がかぎを覆い隠し、絵を書き写すと style.css と食い違う。");
  }
  for (const [属, 名] of [["background-position", "位置"], ["background-size", "大きさ"]]) {
    const v = new RegExp(属 + "\\s*:\\s*([^;]*);").exec(中);
    if (!v || !/var\(--so7-dress-corner-(position|size)\)\s*,/.test(v[1])) {
      問題.push("③（#" + o.名 + "）の" + 名 + "が9層ぶんになっていない（かぎ8層＋地の絵1層）。"
        + "足りないと周期的に使い回されて、地の絵が小さな帯になる。");
    }
  }
  if (書いた正.includes(o.名)) {
    問題.push("#" + o.名 + " が②の一覧にも入っている。②が background-image ごと置き換えるので地の絵が消える。");
  }
}

console.log("  ⓘ 流れる窓: " + 名簿.length + "枚 ／ 背景で描く: " + 正しい正.length
  + "枚 ／ 地の絵と重ねて描く: " + 別描き.length + "枚 ／ 飾らない: " + 飾らない.length + "枚");
if (問題.length) {
  console.log("❌ 四隅のかぎの当て先に問題 " + 問題.length + " 件");
  for (const p of 問題) console.log("  ・" + p);
  console.log("\n  いまの正しい名簿:");
  console.log("    :not() の鎖 ← " + 名簿.map((n) => ":not(#" + n + ")").join(""));
  console.log("    background の一覧 ← " + 正しい正.map((n) => "#" + n).join(", "));
  process.exit(1);
}
console.log("✅ 問題なし（四隅のかぎは、流れる窓・流れない窓のどちらにも正しく当たっている）");
