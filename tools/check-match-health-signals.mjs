// 【続き1014】対戦のカルテが見る印の表が、黙って古くならないように見張る。
//
// ■ なぜ要るか
//   カルテは「困った印が何回立ったか」を数えるだけの仕組みなので、
//   **新しく足した印が表に載っていなければ、その不具合は永久に数えられない**
//   （しかも画面には何も出ないので、誰も気づけない）。
//   ⇒ 「困った形の名前なのに、見る／見ない のどちらの表にも載っていない印」を落とす。
//
// ■ 見ているもの
//   ① 困った形の名前（timeout / stuck / failed / error / rescued …）が未分類で残っていないか
//   ② 表に載っているのに、src のどこにも無くなった印（＝表の方が古い）
//
// ⚠ 「見ない」側に入れる時は**理由を書く決まり**にしてあるので、空の理由も落とす。
import fs from "node:fs";
import path from "node:path";

const 根 = process.cwd();
const src = path.join(根, "src");
const 道 = path.join(src, "match-health.js");
const 本文 = fs.readFileSync(道, "utf8");

function 表を読む(名) {
  const 頭 = 本文.indexOf("export const " + 名);
  if (頭 < 0) throw new Error(名 + " が match-health.js に無い");
  const 始 = 本文.indexOf("{", 頭);
  const 終 = 本文.indexOf("\n};", 始);
  if (始 < 0 || 終 < 0) throw new Error(名 + " の中身が読めない");
  const 中 = 本文.slice(始, 終);
  const 表 = new Map();
  for (const m of 中.matchAll(/"(diag-[a-z0-9-]+)"\s*:\s*"([^"]*)"/g)) 表.set(m[1], m[2]);
  return 表;
}

const 見る = 表を読む("MATCH_HEALTH_見る");
const 見ない = 表を読む("MATCH_HEALTH_見ない");

// src に実際に在る印を集める
const 在る = new Set();
for (const f of fs.readdirSync(src)) {
  if (!f.endsWith(".js")) continue;
  const s = fs.readFileSync(path.join(src, f), "utf8");
  for (const m of s.matchAll(/"(diag-[a-z0-9-]+)"/g)) 在る.add(m[1]);
}

// 「困った形」の名前（ここに当たるものは必ずどちらかの表に載っていること）
const 困った形 = /(timeout|stuck|stall|fail|error|rescued|retry|lost|dropped|blank|abort|watchdog|ignored|leak|desync|mismatch)/;

const 未分類 = [];
for (const 印 of [...在る].sort()) {
  if (!困った形.test(印)) continue;
  if (見る.has(印) || 見ない.has(印)) continue;
  未分類.push(印);
}

const 古い = [];
for (const 印 of [...見る.keys(), ...見ない.keys()]) if (!在る.has(印)) 古い.push(印);

const 理由なし = [];
for (const [印, 理由] of 見ない) if (!String(理由).trim()) 理由なし.push(印);
for (const [印, 理由] of 見る) if (!String(理由).trim()) 理由なし.push(印);

console.log("── 対戦のカルテが見る印 ──");
console.log("  ⓘ src に在る印: " + 在る.size + " 件 ／ 見る: " + 見る.size + " 件 ／ 見ない: " + 見ない.size + " 件");

let 落ちた = false;
if (未分類.length) {
  落ちた = true;
  console.log("❌ 困った形の名前なのに、どちらの表にも載っていない印があります（" + 未分類.length + " 件）:");
  for (const 印 of 未分類) console.log("    ・" + 印);
  console.log("  ⇒ src/match-health.js の MATCH_HEALTH_見る か MATCH_HEALTH_見ない に、");
  console.log("     **理由を1行書いて**足してください（載せないと、その不具合は永久に数えられません）。");
}
if (古い.length) {
  落ちた = true;
  console.log("❌ 表に載っているのに src のどこにも無い印があります（表の方が古い。" + 古い.length + " 件）:");
  for (const 印 of 古い) console.log("    ・" + 印);
}
if (理由なし.length) {
  落ちた = true;
  console.log("❌ 理由が空の印があります（" + 理由なし.length + " 件）: " + 理由なし.join(", "));
}
if (!落ちた) console.log("✅ 問題なし（困った形の印は全部分類済み、表に古い行も無い）");
process.exit(落ちた ? 1 : 0);
