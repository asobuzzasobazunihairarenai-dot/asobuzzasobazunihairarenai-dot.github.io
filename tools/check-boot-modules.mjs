// 起動の進み具合（index.html の読み込み画面）の**分母**が、実物とずれていないかを見る。
//
// 🔴 なぜ要るか（続き1078）: 読み込み画面に「123 / 235」と出すために、
//   「起動の時に読まれるファイルの数」を index.html の中に数字で持っている。
//   ファイルを1つ足した／減らした時にここがずれると、**進み具合が嘘になる**
//   （永遠に最後まで行かない／途中で止まって見える）。
//   ⇒ main.js から**静的な import だけ**をたどって数え、index.html の数字と突き合わせる。
//
// ⚠ `import(...)` （動的）は**数えない**。あれは後から読まれるので、起動の分母ではない。
// ⚠ 数えるのは `src/*.js` だけ（vendor/three.module.min.js は数に入れない＝画面側の
//   勘定も src だけを見ているため）。

import fs from "fs";
import path from "path";

const 済 = new Set();
const 待ち = ["src/main.js"];
while (待ち.length) {
  const f = 待ち.pop();
  if (済.has(f)) continue;
  済.add(f);
  let s;
  try { s = fs.readFileSync(f, "utf8"); } catch (e) { continue; }
  const re = /(?:^|\n)\s*import\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(s))) {
    const 先 = m[1];
    if (!先.startsWith(".")) continue;
    待ち.push(path.posix.normalize(path.posix.join(path.posix.dirname(f.replace(/\\/g, "/")), 先)));
  }
}
const 実際 = [...済].filter((f) => f.startsWith("src/") && f.endsWith(".js")).length;

const html = fs.readFileSync("index.html", "utf8");
const m = /var\s+BOOT_MODULE_TOTAL\s*=\s*(\d+)\s*;/.exec(html);
if (!m) {
  console.log("❌ index.html に BOOT_MODULE_TOTAL が見つからない（読み込み画面の分母）");
  process.exit(1);
}
const 書いてある = Number(m[1]);

if (書いてある !== 実際) {
  console.log("❌ 読み込み画面の分母が古い。");
  console.log('      いま: ' + 書いてある);
  console.log('      正解: ' + 実際 + "   ← index.html の BOOT_MODULE_TOTAL をこれに書き換える");
  process.exit(1);
}
console.log("✅ 問題なし（起動時に静的に読まれる src/*.js は " + 実際 + " 個で、読み込み画面の分母と一致）");
