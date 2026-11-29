// 🔴【#897・続き911】**「表向きで置く」のに、裏向きで飛ばしていないか**を見る検査。
//
// 【何が起きたか】報告「白塔の効果で手札から表向きで白塔の下に置くとき、見た目上手札から
//   **裏向きで飛翔**して、その後マスでオープンされる。**オープンという効果ではないので**、
//   手札から飛翔する時点で表向きでなければおかしい」。
//
// 手札→マスの移動は state の既定が**裏向き**（`faceUpForLocation`）なので、
//   ①札を動かす → ②そのあと表に返す
// と書くと、**裏の面で飛んでいって、着いてからめくれる**。正しくは、動かす時に
// `animOpts.landFaceUp` を渡す（#468 で用意されている印。めくる演出も出ない）。
//
// 【この検査が見るもの】**同じトークンを「動かして、すぐ表に返している」のに
//   `landFaceUp` を渡していない所**。新しいカードを足す人が同じ書き方をしたら、
//   その場で名前を挙げて止まる。
//
// ⚠ 「盤面に元から在る裏向きの札をめくる」（ふつうのオープン）は対象外——あれは移動していない。
//   見るのは**動かした直後に、その同じトークンを**返している所だけ。
// ⚠ 判定は素朴（同じ行の近く）。見落とすことはあっても、**嘘の指摘は出さない**向きに倒してある。
import fs from "node:fs";
import path from "node:path";
import { stripJs } from "./js-strip.mjs";

const 根 = process.cwd(); // 他の検査と同じ（npm run check はリポジトリの根から走る）
const 見るファイル = ["src/card-effect-engine.js", "src/main.js"];

// 近さ（行）。動かしてから表に返すまでに挟まるのは、ふつう state の読み直し1〜3行。
const 近さ = 6;

let 指摘 = 0;
let 見た = 0;
let 動かす数 = 0;

// 「動かす」呼び出しから、第1引数（トークンの式）と landFaceUp の有無を取り出す。
const 動かす正規 = /(?:helpers\.)?moveAndSync(?:ForEffect)?\s*\(/g;

function 引数を切る(s, 開き) {
  let 深さ = 0;
  for (let i = 開き; i < s.length; i++) {
    const c = s[i];
    if (c === "(") 深さ++;
    else if (c === ")") {
      深さ--;
      if (深さ === 0) return s.slice(開き + 1, i);
    }
  }
  return null;
}

for (const rel of 見るファイル) {
  const 道 = path.join(根, rel);
  if (!fs.existsSync(道)) {
    console.error("🔴 " + rel + " が無い（検査の前提が崩れている）");
    process.exitCode = 2;
    continue;
  }
  const 素 = fs.readFileSync(道, "utf8");
  const s = stripJs(素); // 文字列とコメントを消す（位置と行数はそのまま）
  const 行頭 = [0];
  for (let i = 0; i < s.length; i++) if (s[i] === "\n") 行頭.push(i + 1);
  const 行番号 = (pos) => {
    let lo = 0, hi = 行頭.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (行頭[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const 行 = s.split("\n");

  動かす正規.lastIndex = 0;
  let m;
  while ((m = 動かす正規.exec(s))) {
    const 開き = m.index + m[0].length - 1;
    const 中身 = 引数を切る(s, 開き);
    if (中身 == null) continue;
    動かす数++;
    if (/landFaceUp/.test(中身)) continue; // 既に渡している
    // 第1引数（トークンの式）。カンマで素朴に切る——第1引数に括弧付きの式は来ない書き方になっている。
    const 第1 = 中身.split(",")[0].trim();
    if (!第1) continue;
    // 駒を動かしている所は対象外（カードの話なので）。
    if (/piece/i.test(第1)) continue;
    const ln = 行番号(m.index);
    見た++;
    // すぐ後ろで「同じトークンを表に返して」いないか。
    for (let i = ln; i < Math.min(行.length, ln + 近さ); i++) {
      const t = 行[i];
      if (!/flipCard|flipToFaceUpForEffect/.test(t)) continue;
      // 同じトークンか（第1引数の式がそのまま出てくるか、`.id` を付けた形）。
      const 芯 = 第1.replace(/\.id$/, "");
      if (!t.includes(芯)) continue;
      // 「裏向きにする」方向（faceUp が true の時に返す）は対象外。
      if (/\.faceUp\s*\)/.test(t) && !/!\s*[^\s]*\.faceUp/.test(t)) continue;
      指摘++;
      console.log(
        "  🔴 " + rel + ":" + (i + 1) + "  動かした直後に表へ返している（landFaceUp を渡すこと）\n" +
          "     動かす: " + rel + ":" + ln + "  " + 第1
      );
      break;
    }
  }
}

console.log(
  (指摘 === 0 ? "✅ 問題なし" : "❌ " + 指摘 + " 件") +
    "（カードを動かす所 " + 動かす数 + " 件のうち、landFaceUp を渡していない " + 見た + " 件を見た）"
);
if (動かす数 < 10) {
  console.error("🔴 動かす所が " + 動かす数 + " 件しか見つからない＝数え方が壊れている");
  process.exitCode = 2;
} else if (指摘 > 0) {
  process.exitCode = 1;
}
