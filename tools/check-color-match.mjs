// 🔴【#878・続き895】「色が同じか」を見る所が、**なないろの欠片を拾っているか**を見張る。
//
// 【なぜ要るか】なないろの欠片は **★これはすべての色である**（docs/cards.md）。
// ところがこの決まりは `card-effect-engine.js` の中に何度も書き写されていて、
// **書き写すたびに1つずつ欠けた**:
//
//   #584（続き837） セレナーデの追色で、欠片を数えていなかった
//   #878（続き895） 志炎者の到達で、欠片しか持っていない人が**聞かれないまま不発**
//   同上           強欲なパレット■ の「宣言色の１枚」／【志炎】の窓
//
// engine の `cardMatchesColor` のすぐ上には「**色を突き合わせる所を足したら、必ず欠片の
// 例外を書く**」と**書いてあった**。人任せの約束は3か所で破れたので、機械で見る。
//
// 【決まり】engine の中で色を `===` / `!==` で突き合わせている行は、
//   ① `cardMatchesColor(` か `colorsMatch(` を通っている（＝判定が1か所）か
//   ② 下の名簿に**理由つき**で載っている（一致の話ではない所）
// のどちらかでなければならない。
//
// ⚠ 名簿が古くなったら落ちる（データから消えた行が名簿に残っていたら止まる）
//   ——でないと、直した後も外されたままで次の取りこぼしを見逃す。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripJs } from "./js-strip.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const 道 = "src/card-effect-engine.js";
// 🔴【続き1080】**判定の持ち主を葉へ移したので、見る所も増やす。** `card-color-match.js` が
//   判定そのものを持ち、`lock-guard-cost.js`（烙印・呪いの関所）もそれを通す。
//   ⚠ 見張る所を足さないと、**engine の外に書き写された色の比較を見逃す**
//     ——それは #878（続き895）で3か所破れた、まさにその形。
const 道たち = [道, "src/card-color-match.js", "src/lock-guard-cost.js"];
const 判定の持ち主 = "src/card-color-match.js";

// 🔴 一致の話ではないので見ない所。**理由を書けない行は外さない**（それは不具合）。
//   いまは1行も無い（全部、判定を通すか欠片の例外を直に書いている）。
const 外す = [];

const 生 = fs.readFileSync(path.join(ROOT, 道), "utf8");
const 行 = 生.split(/\r?\n/);
const 素 = stripJs(生).split(/\r?\n/); // コメントと文字列を落とした版（コメントの例文に当たらないように）
// 続き1080: 葉の方も同じ目で見る（①のループが使う）
const 読む = (d) => { const g = fs.readFileSync(path.join(ROOT, d), "utf8"); return { 道: d, 行: g.split(/\r?\n/), 素: stripJs(g).split(/\r?\n/) }; };
const 束 = 道たち.map(読む);

const 問題 = [];
let 見た = 0;
let 通した = 0;
const 使った外す = new Set();

for (const 冊 of 束) 冊.素.forEach((l, i) => {
  // 色を突き合わせている形は2つ: `…color === x` と `…includes(…color)`
  if (!/\.color\s*(===|!==)/.test(l) && !/includes\(.*\.color/.test(l)) return;
  const 本物 = 冊.行[i];
  見た++;
  const 外すの = 外す.find((x) => 本物.includes(x.印));
  if (外すの) { 使った外す.add(外すの.印); return; }
  // その行の前後6行（＝1つの式のかたまり）に、判定か欠片の例外が在るか
  const 窓 = 冊.行.slice(Math.max(0, i - 6), i + 3).join(" ");
  if (/cardMatchesColor\(|colorsMatch\(/.test(窓)) { 通した++; return; }
  if (/rainbow-shard/.test(窓)) { 通した++; return; } // 直に書いてある（許すが、寄せる方が良い）
  問題.push(冊.道 + ":" + (i + 1) + "  " + 本物.trim().slice(0, 100));
});

// 判定そのものが在るか（0しか出ない検査にしない）
// 🔴 続き1080: 判定の持ち主は葉。engine からは**再 export だけ**（main.js の import を守るため）。
const 葉の中身 = fs.readFileSync(path.join(ROOT, 判定の持ち主), "utf8");
if (!/export function cardMatchesColor\(/.test(葉の中身)) 問題.push(判定の持ち主 + " に cardMatchesColor が無い（判定の持ち主が消えた）");
if (!/export function colorsMatch\(/.test(葉の中身)) 問題.push(判定の持ち主 + " に colorsMatch が無い（色の値どうしの判定が消えた）");
if (!/rainbow-shard/.test(葉の中身)) 問題.push(判定の持ち主 + " に欠片の例外が無い（★すべての色である、が消えた）");
if (!/export \{ cardMatchesColor \}/.test(生)) 問題.push(道 + " が cardMatchesColor を再 export していない（main.js の import が壊れる）");
if (見た < 3) 問題.push("色を突き合わせている行が " + 見た + " 行しか見つからない（数え方が壊れている）");

// 名簿が古くなっていないか
for (const x of 外す) {
  if (!使った外す.has(x.印)) 問題.push("名簿の行が、もうコードに無い: " + x.印 + "（" + x.訳 + "）");
}

// ───────── ② 【#893・続き921】相手の手札の「中身」で聞くのをやめた所は、印を立てているか ─────────
//
// 【なぜ要るか】不発の「間」（main.js の announceEffectFizzleForEffect）は、続き921 の
//   ユーザー裁定で「**相手の手札の非公開情報が漏れる時だけ**」に絞った。漏れるのは
//   「出せる札が無い人には聞かない」＝**相手の手札の中身を見て飛ばした**時だけで、
//   その時に印（`ctx.隠し手札で聞かなかった`）を立てないと**間が入らず、間の無さで
//   『あの人は◯色を持っていない』が分かってしまう**（#893 が戻る）。
//   ⚠ しかも**黙って戻る**（画面には何も出ない）ので、人の目では気づけない。
//
// 【見分け】相手（ループ変数 p）の手札を **中身で**絞っている行を見て、そのあと
//   **聞く前に `continue` している**なら「聞かずに飛ばした」＝印が要る。
//   `delegateToPlayer`（＝本人に聞く）が先に来るなら、**聞いている**ので印は要らない
//   （強欲なパレットがこちら。あちらは枚数0で飛ばすだけで、中身では飛ばさない）。
// 🔴 窓は**コメントを飛ばして**数える。でないと、説明を書き足しただけで `continue` が
//   窓の外へ押し出され、**検査が黙って 0 件になる**（実際にそうなった）。
const 印 = "隠し手札で聞かなかった";
const 実行行 = [];
素.forEach((l, i) => { if (l.trim()) 実行行.push({ l, i }); });
let 見た2 = 0;
let 通した2 = 0;
実行行.forEach((行目, k) => {
  if (!/cardMatchesColor\(/.test(行目.l)) return;
  // その手札は「相手の」ものか（自分＝ctx.player は、アナログ版でも同じだけ漏れるので対象外）
  const 前 = 実行行.slice(Math.max(0, k - 4), k + 1).map((x) => x.l).join("\n");
  if (!/(getHandTokens|捨てられる手札)\(\s*p\s*\)/.test(前)) return;
  const 後 = 実行行.slice(k, k + 10).map((x) => x.l);
  const 飛ぶ = 後.findIndex((x) => /\bcontinue\b/.test(x));
  const 聞く = 後.findIndex((x) => /delegateToPlayer|pickPlayer|pickLocation|pickHandCard/.test(x));
  // 聞く前に飛んでいるか（聞く所が無ければ、飛んだ時点で聞いていない）
  if (飛ぶ < 0) return;
  if (聞く >= 0 && 聞く < 飛ぶ) return; // 本人に聞いている＝漏れない
  見た2++;
  if (実行行.slice(Math.max(0, k - 2), k + 12).map((x) => x.l).join("\n").includes(印)) 通した2++;
  else 問題.push(道 + ":" + (行目.i + 1) + "  相手の手札の中身で聞くのをやめているのに、" + 印 + " を立てていない");
});
// 0しか出ない検査にしない（志炎者の到達が消えた／数え方が壊れた時に止まる）
if (見た2 === 0) 問題.push("「相手の手札の中身で聞くのをやめる」所が1つも見つからない（数え方が壊れている）");
if (!生.includes("ctx." + 印)) 問題.push("engine が " + 印 + " を1度も立てていない");

// 不発の間が、その印を見て入るようになっているか（＝裁定どおり「漏れる時だけ待つ」）
const main道 = "src/main.js";
const main生 = fs.readFileSync(path.join(ROOT, main道), "utf8");
const main素 = stripJs(main生);
if (!new RegExp("async function announceEffectFizzleForEffect\\([^)]*" + 印).test(main素))
  問題.push(main道 + "  announceEffectFizzleForEffect が " + 印 + " を受け取っていない");
if (!new RegExp("if\\s*\\(" + 印 + "\\)\\s*await new Promise").test(main素))
  問題.push(main道 + "  不発の間が印で切り替わっていない（全部の不発で待つ形に戻っている＝続き911 の形）");
// engine の呼び出し4か所が、印を渡しているか（1つでも渡し忘れると、その道だけ漏れる）
const 呼び出し = 素.filter((x) => /helpers\.announceFizzle\?\./.test(x));
if (呼び出し.length < 4) 問題.push("announceFizzle の呼び出しが " + 呼び出し.length + " 件しか見つからない（数え方が壊れている）");
for (const x of 呼び出し) {
  if (!x.includes(印)) 問題.push(道 + "  announceFizzle の呼び出しが印を渡していない: " + x.trim().slice(0, 90));
}

if (問題.length) {
  console.error("❌ 色の突き合わせに問題 " + 問題.length + " 件");
  for (const p of 問題) console.error("  🔴 " + p);
  console.error("  ⇒ なないろの欠片は★すべての色です。cardMatchesColor（カード）か colorsMatch（色の値）を使ってください。");
  process.exitCode = 1;
} else {
  console.log(
    "✅ 問題なし（色を突き合わせている " + 見た + " 行。判定を通している " + 通した + " 行・一致の話でない " + 外す.length + " 行" +
      "／相手の手札の中身で聞くのをやめる所 " + 見た2 + " 件とも印つき・不発の間は漏れる時だけ）"
  );
}
