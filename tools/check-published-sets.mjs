// 「公開したカードセットが、本当に遊べる形になっているか」を見る検査。
//
// 【なぜ要るか】続き934 で「0thリメイク ＋ クラファン限定」を公開しようとして、
//   **山札一覧（図鑑のカード一覧）にクラファン限定の無色3種の節が無い**のを見つけた。
//   あの関数自身が「**一覧に無い札が対局で出てくる**のが、いちばん困る形」と書いているのに、
//   続き882 で3枚を山札へ混ぜた時に節を足し忘れていた（管理者だけだったので誰も気づかない）。
//   ⇒ 公開する時に毎回ここで止める。
//
// 【何を見るか】`card-set.js` の `公開` に入っているセットについて、3つ:
//   ① **山札が組める**（src/cards-data.js に枝が在る。REMAKE は既定なので枝が無くてよい）
//   ② 🔴 **サーバーにも同じ枝が在る**（supabase/functions/so7-apply-action.ts）。
//      片方だけだと CPU戦とオンラインで山札が食い違う（続き840 の実害）。
//   ③ 🔴 **その山が使う札の表が、ぜんぶ山札一覧に節として出る**（src/deck-viewer.js）。
//      ⇒ これが続き934 で抜けていた所。
//
// ⚠ 「枝が使う札の表」は `*_NORMAL_CARDS` という名前で数える。**名前の付け方を変えたら
//   この検査は黙って0件になる**ので、母数（見た表の数）を毎回出す。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripJs } from "./js-strip.mjs";

const 根 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const 読む = (p) => fs.readFileSync(path.join(根, p), "utf8");
// 🔴 `stripJs` は**コメントだけでなく文字列の中身も**落とす（続き921 で踏んだ罠）。
//   ⇒ 構造（`CARD_SETS.X` という名前）を探す所は strip した文、
//     **値（"remake+cf"）を読む所は生の文**で見る。混ぜると黙って0件になる
//     （この検査を書いた直後に自分で踏んだ——嘘の合格が出た）。

const 問題 = [];

// ── ① 公開しているセットの値を card-set.js から読む ─────────────
const cardSetの生 = 読む("src/card-set.js");
const cardSet = stripJs(cardSetの生);
const 公開の塊 = (cardSet.split("const 公開 = new Set([")[1] || "").split("]);")[0] || "";
if (!公開の塊.trim()) {
  console.error("❌ card-set.js の `公開` を読めない（名前か形が変わった）");
  process.exit(2);
}
// CARD_SETS.REMAKE のような書き方から、実際の値（"remake"）へ直す。
const 値の表 = {};
{
  const 塊 = (cardSetの生.split("export const CARD_SETS = {")[1] || "").split("\n};")[0] || "";
  for (const m of 塊.matchAll(/(\w+)\s*:\s*"([^"]+)"/g)) 値の表[m[1]] = m[2];
}
const 公開 = [...公開の塊.matchAll(/CARD_SETS\.(\w+)/g)].map((m) => {
  const v = 値の表[m[1]];
  if (!v) 問題.push("  🔴 card-set.js: CARD_SETS." + m[1] + " の値を読めない");
  return { 名: m[1], 値: v };
});
if (公開.length === 0) 問題.push("  🔴 公開しているセットが0件。数え方が壊れている");

// ── 下ごしらえ ───────────────────────────────────────────────
const データ = stripJs(読む("src/cards-data.js"));
const サーバー = 読む("supabase/functions/so7-apply-action.ts"); // 🔴 生（文字列の値を見るので）
const 一覧 = stripJs(読む("src/deck-viewer.js"));

// 🔴 名前を探す時は**末尾を縛る**。`CARD_SETS.REMAKE` は **`CARD_SETS.REMAKE_CF` にも
//   前方一致する**ので、縛らないと別の枝を読む（実測で「見た札の表 6件」と倍に出た）。
//   続き876 で踏んだのと同じ形（あちらは先読みの後戻り）。
function 名前の位置(文, 鍵, から = 0) {
  const re = new RegExp("CARD_SETS\\." + 鍵 + "(?![\\w$])", "g");
  re.lastIndex = から;
  const m = re.exec(文);
  return m ? m.index : -1;
}

// cards-data.js の「この set の枝」の中身を切り出す。
function 枝の中身(値) {
  const 鍵 = Object.entries(値の表).find(([, v]) => v === 値)?.[0];
  if (!鍵) return null;
  const i = 名前の位置(データ, 鍵);
  if (i < 0) return null;
  // `if (…) { … }` の塊を、波かっこの釣り合いで取る。
  const j = データ.indexOf("{", i);
  if (j < 0) return null;
  let 深さ = 0;
  for (let k = j; k < データ.length; k++) {
    if (データ[k] === "{") 深さ++;
    else if (データ[k] === "}") {
      深さ--;
      if (深さ === 0) return データ.slice(j, k + 1);
    }
  }
  return null;
}

// deck-viewer.js の「この set を条件に含む if ブロック」をぜんぶ繋げたもの。
function 一覧の枝(値) {
  const 鍵 = Object.entries(値の表).find(([, v]) => v === 値)?.[0];
  if (!鍵) return "";
  let 出 = "";
  let から = 0;
  for (;;) {
    const i = 名前の位置(一覧, 鍵, から);
    if (i < 0) break;
    から = i + ("CARD_SETS." + 鍵).length;
    const j = 一覧.indexOf("{", i);
    if (j < 0) continue;
    let 深さ = 0;
    for (let k = j; k < 一覧.length; k++) {
      if (一覧[k] === "{") 深さ++;
      else if (一覧[k] === "}") {
        深さ--;
        if (深さ === 0) {
          出 += 一覧.slice(j, k + 1) + "\n";
          break;
        }
      }
    }
  }
  return 出;
}

let 見た表 = 0;

for (const { 名, 値 } of 公開) {
  if (!値) continue;
  const 枝 = 枝の中身(値);

  // ① 山札が組めるか（REMAKE は既定なので枝が無くてよい）
  if (!枝 && 値 !== 値の表.REMAKE) {
    問題.push("  🔴 " + 値 + " … src/cards-data.js に山札の枝が無い（公開したのに山札が組めない）");
  }

  // ② サーバーにも同じ枝が在るか
  if (値 !== 値の表.REMAKE && !サーバー.includes('cardSet === "' + 値 + '"')) {
    問題.push(
      "  🔴 " + 値 + ' … サーバー（so7-apply-action.ts）に `cardSet === "' + 値 + '"` の枝が無い' +
        " ⇒ オンラインでは**既定の山札に落ちる**（CPU戦と食い違う。続き840 の実害）"
    );
  }

  // ③ その山が使う札の表が、ぜんぶ山札一覧に出るか
  if (枝) {
    const 表たち = [...new Set([...枝.matchAll(/\b([A-Z0-9_]*NORMAL_CARDS)\b/g)].map((m) => m[1]))];
    if (表たち.length === 0) {
      問題.push("  🔴 " + 値 + " … 枝の中に札の表（*_NORMAL_CARDS）が1つも無い。数え方が壊れている");
    }
    const 一覧側 = 一覧の枝(値);
    if (!一覧側) 問題.push("  🔴 " + 値 + " … src/deck-viewer.js に、このセットを見る枝が無い");
    for (const 表 of 表たち) {
      見た表++;
      // NORMAL_CARDS（リメイクの通常札）は、どのセットでも土台なので一覧の方でも
      // 別の条件（REMAKE || REMAKE_CF || …）に入っている。名前で在るかだけ見る。
      if (!一覧側.includes(表)) {
        問題.push(
          "  🔴 " + 値 + " … 山札は " + 表 + " を使っているのに、山札一覧（deck-viewer.js）の" +
            "このセットの枝に節が無い ⇒ **一覧に無い札が対局で出てくる**"
        );
      }
    }
  }
}

console.log(
  "ⓘ 公開しているセット: " + 公開.map((x) => x.値).join(" / ") + "（" + 公開.length + " 件）／見た札の表: " + 見た表 + " 件"
);

if (問題.length > 0) {
  console.error("❌ 公開したセットに問題 " + 問題.length + " 件");
  for (const x of 問題) console.error(x);
  console.error("  ⇒ 公開する前に、card-set.js の `公開` の注に書いた3つを満たすこと。");
  process.exit(1);
}
console.log("✅ 問題なし（山札が組めて・サーバーにも枝が在り・一覧にも札が全部並ぶ）");
