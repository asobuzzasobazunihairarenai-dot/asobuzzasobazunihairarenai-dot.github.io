// 贈り物の値段が、画面（src/gift-price.js）とサーバー（supabase_setup_so7.sql）で
// 食い違っていないか見る（続き1121）。
//
// 🔴 食い違うと「画面は 160 と言っているのに 200 引かれる」になる。しかも
//   **どちらも単体では正しく動いてしまう**ので、走らせる検査では見つからない。
//
// ⚠ ここは「同じ割合・同じ丸め方か」だけを見る。値段そのものの表（so7_shop_prices）は
//   tools/gen-shop-prices.mjs の持ち場。
import fs from "node:fs";

const 失敗 = [];
const 合格 = [];
const 見る = (条件, 文) => { (条件 ? 合格 : 失敗).push(文); };

const js = fs.readFileSync("src/gift-price.js", "utf8");
const sql = fs.readFileSync("supabase_setup_so7.sql", "utf8");

// ① 画面側の割合
const m = js.match(/export const ギフト割引 = ([0-9.]+);/);
見る(!!m, "src/gift-price.js に ギフト割引 が在る");
const 割引 = m ? Number(m[1]) : NaN;
見る(割引 > 0 && 割引 < 1, `割引が 0〜1 の間（実測 ${割引}）`);

// ② 画面側は切り上げか
見る(/Math\.ceil\(/.test(js), "画面側は切り上げ（Math.ceil）");

// ③ サーバー側の式
const s = sql.match(/create or replace function so7_gift_cost\(p_full int\)[\s\S]*?\$\$([\s\S]*?)\$\$;/);
見る(!!s, "supabase_setup_so7.sql に so7_gift_cost() が在る");
const 式 = s ? s[1] : "";
見る(/ceil\(/.test(式), "サーバー側も切り上げ（ceil）");
const sm = 式.match(/p_full \* ([0-9.]+)/);
見る(!!sm, "サーバー側の式に掛ける割合が在る");
const サーバーの倍率 = sm ? Number(sm[1]) : NaN;
見る(
  Math.abs(サーバーの倍率 - (1 - 割引)) < 1e-9,
  `掛ける割合がそろう（画面 ${1 - 割引} ／ サーバー ${サーバーの倍率}）`,
);

// ④ 実際の金額で突き合わせる（表に在る値段を全部）
const 値段 = [...sql.matchAll(/^\s*\('[^']+', (\d+)\)[,;]/gm)].map((x) => Number(x[1]));
見る(値段.length > 0, `ショップの値段を ${値段.length} 件読めた`);
const 画面の計算 = (n) => Math.ceil(n * (1 - 割引));
const サーバーの計算 = (n) => Math.ceil(n * サーバーの倍率);
const ズレ = [...new Set([...値段, 100])].filter((n) => 画面の計算(n) !== サーバーの計算(n));
見る(ズレ.length === 0, `すべての値段で一致（ズレ ${ズレ.length} 件）`);

// ⑤ 贈る関数が、値段を引数で受け取っていないこと（受け取ると 0 を渡せる）
見る(
  !/create or replace function so7_gift_item\([^)]*cost[^)]*\)/.test(sql),
  "so7_gift_item は値段を引数で受け取らない",
);
見る(
  !/create or replace function so7_gift_packs\([^)]*cost[^)]*\)/.test(sql),
  "so7_gift_packs は値段を引数で受け取らない",
);

for (const l of 合格) console.log("  ✅ " + l);
for (const l of 失敗) console.log("  ❌ " + l);
if (失敗.length) {
  console.log(`\n❌ 贈り物の値段がそろっていない（${失敗.length} 件）`);
  process.exit(1);
}
console.log(`\n✅ 問題なし（贈り物の値段が画面とサーバーでそろっている・${合格.length} 件）`);
