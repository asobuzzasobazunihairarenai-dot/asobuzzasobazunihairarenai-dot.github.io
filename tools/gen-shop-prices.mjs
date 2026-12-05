// 【続き924】ショップの値段を、サーバー側の表（so7_shop_prices）へ写す／突き合わせる。
//
// 🔴 なぜ要るか: `so7_purchase_item` は**値段を引数で受け取っていた**ので、
//   公開されている鍵だけで `p_cost: 0` を渡せば**何でもただで買えた**。
//   ⇒ 値段はサーバーが持つことにした。ただし**値段の正はアプリ側**
//   （piece-skins.js / card-back-skins.js / playmat.js / background.js / pet-skins.js /
//    player-identity.js と shop-content.js が「唯一の正」として持っている）なので、
//   SQL の方は**その写し**になる。写しは必ず古くなるので、機械で突き合わせる。
//
// 使い方:
//   node tools/gen-shop-prices.mjs            … **何も書かない。** 食い違いを出すだけ（検査）
//   node tools/gen-shop-prices.mjs --write    … SQL の種を書き直す
//
// ⚠ ブラウザで実物のアプリを読み込んで値段を集める（各モジュールは DOM や画像を触るので
//   node から直接 import できない）。`check-cpu-value.mjs` と同じ作りで、CI のブラウザの
//   ジョブに置いてある。
import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const 書く = process.argv.includes("--write");
const SQL = "supabase_setup_so7.sql";
const 始まり = "-- BEGIN so7_shop_prices seed (tools/gen-shop-prices.mjs が書く。手で直さない)";
const 終わり = "-- END so7_shop_prices seed";

const 根 = process.cwd();
const 型 = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const srv = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split("?")[0]);
  if (p === "/") p = "/index.html";
  const f = path.join(根, p);
  if (!f.startsWith(根) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end("x"); return; }
  r.writeHead(200, { "content-type": 型[path.extname(f).toLowerCase()] || "application/octet-stream", "cache-control": "no-store" });
  r.end(fs.readFileSync(f));
});
await new Promise((ok) => srv.listen(0, ok));
const 港 = srv.address().port;

let 商品 = null;
let 転んだ = null;
try {
  const br = await chromium.launch();
  const page = await br.newPage();
  await page.goto("http://127.0.0.1:" + 港 + "/index.html", { waitUntil: "load" });
  await page.waitForTimeout(1500);
  const 集めた = await page.evaluate(async () => {
    const m = await import("/src/shop-content.js");
    const out = [];
    const 近日 = [];
    for (const c of m.SHOP_CATEGORIES)
      for (const it of c.items) {
        // 🔴【続き995】**「準備中」の品は値段を持たない**（続き977 で足した箱＝`cost: null`）。
        //   買うボタン自体を作らない（shop.js）ので、サーバーの表に行が無いのが**正しい**
        //   ——行が無ければ `so7_purchase_item` は買わせない。
        //   ⚠ 売り出す時は `comingSoon` を外して値段を入れる ⇒ **その瞬間からここが見張る**。
        if (it.comingSoon) {
          近日.push(it.itemKey);
          continue;
        }
        out.push({ key: it.itemKey, cost: it.cost });
      }
    return { out, 近日 };
  });
  商品 = 集めた.out;
  if (集めた.近日.length > 0) {
    // ⚠ **黙って外さない**（外した物が見えないと、値段を入れ忘れた品がここに隠れる）。
    console.log("ⓘ 準備中（値段を持たない）ので外した品: " + 集めた.近日.join(", "));
  }
  await br.close();
} catch (e) {
  転んだ = e && e.message ? e.message : String(e);
}
srv.close();

if (転んだ) {
  console.error("❌ 検査そのものが転んだ: " + 転んだ);
  process.exit(2);
}
// 🔴 0しか出ない検査にしない。商品が取れていないのに「食い違い0」で合格にしない。
if (!Array.isArray(商品) || 商品.length < 20) {
  console.error("❌ 検査そのものが怪しい: ショップの商品が " + (商品 ? 商品.length : 0) + " 件しか取れなかった");
  process.exit(2);
}
const 鍵が重複 = 商品.length !== new Set(商品.map((x) => x.key)).size;
if (鍵が重複) {
  console.error("❌ ショップの item_key が重複している（サーバーの表は主キーなので入らない）");
  process.exit(2);
}

商品.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
const 行 = 商品.map((x) => "  ('" + String(x.key).replace(/'/g, "''") + "', " + Math.max(0, Math.floor(x.cost || 0)) + ")");
const 種 = [
  始まり,
  "insert into so7_shop_prices (item_key, cost) values",
  行.join(",\n") + "",
  "on conflict (item_key) do update set cost = excluded.cost;",
  終わり,
].join("\n");

const 生 = fs.readFileSync(SQL, "utf8");
const crlf = (生.match(/\r\n/g) || []).length > 0;
const s = 生.replace(/\r\n/g, "\n");
const i = s.indexOf(始まり);
const j = s.indexOf(終わり);
if (i < 0 || j < 0 || j < i) {
  console.error("❌ 検査そのものが怪しい: " + SQL + " に種の目印が無い");
  process.exit(2);
}
const いまの種 = s.slice(i, j + 終わり.length);

if (いまの種 === 種) {
  console.log("✅ 問題なし（ショップの商品 " + 商品.length + " 件の値段が、サーバーの表とそろっている）");
  process.exit(0);
}

// 食い違いを**中身で**並べる（行の差分だけだと読みにくい）。
const 読む = (塊) => {
  const m = {};
  for (const l of 塊.split("\n")) {
    const x = /^\s*\('([^']*)',\s*(\d+)\)/.exec(l);
    if (x) m[x[1]] = Number(x[2]);
  }
  return m;
};
const 旧 = 読む(いまの種);
const 新 = Object.fromEntries(商品.map((x) => [x.key, Math.max(0, Math.floor(x.cost || 0))]));
const 足す = Object.keys(新).filter((k) => !(k in 旧));
const 消す = Object.keys(旧).filter((k) => !(k in 新));
const 変わる = Object.keys(新).filter((k) => k in 旧 && 旧[k] !== 新[k]);

if (書く) {
  fs.writeFileSync(SQL, crlf ? (s.slice(0, i) + 種 + s.slice(j + 終わり.length)).replace(/\n/g, "\r\n") : s.slice(0, i) + 種 + s.slice(j + 終わり.length));
  console.log(
    "✅ 書いた（" + 商品.length + " 件。足した " + 足す.length + " / 消した " + 消す.length + " / 値段が変わった " + 変わる.length + "）"
  );
  console.log("🔴 ユーザーが Supabase の SQL Editor で手で流すまで、サーバーの値段は古いままです。");
  process.exit(0);
}

console.error("❌ ショップの値段が、サーバーの表と食い違っている（node tools/gen-shop-prices.mjs --write で直す）");
for (const k of 足す) console.error("  ・アプリに在ってサーバーに無い: " + k + " (" + 新[k] + ")");
for (const k of 消す) console.error("  ・サーバーに在ってアプリに無い: " + k + " (" + 旧[k] + ")");
for (const k of 変わる) console.error("  ・値段が違う: " + k + "  サーバー " + 旧[k] + " → アプリ " + 新[k]);
process.exitCode = 1;
