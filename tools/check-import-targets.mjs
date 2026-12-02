// 「import した先に、そのファイル／その名前が本当に在るか」を見る検査。
//
//   node tools/check-import-targets.mjs
//
// 【なぜ要るか】続き942 で**1回の作業の中で2回**踏んだ:
//   ・`import { … } from "./cards-data-cf-list.js"` … **そんなファイルは無かった**
//   ・`import { cardDisplayName } from "./main.js"` … main.js の中には在るが **export していない**
//   どちらも `node --check` を通り、`check-missing-import.mjs` も**素通りする**
//   ——あちらは「**使っているのに import していない**」を見る道具で、**向きが逆**。
//   そして ES モジュールのこの手の失敗は**読み込みの時点でそのファイルごと落ちる**ので、
//   画面を開くまで分からない（しかも「Importing a module script failed」としか出ない）。
//
// 【見るもの】
//   ① 行き先のファイルが**本当に在る**か（静的 import も、動的 import も）
//   ② 🔴 **大文字小文字まで合っているか**——Windows は**区別しない**ので手元では通るが、
//      公開先（GitHub Pages ＝ Linux）は**区別する**。手元だけ動く形はいちばん怖い。
//   ③ 名前つきの import は、その名前を行き先が**export している**か
//      （行き先が `src/` の中にある時だけ。vendor の圧縮済みファイルは読み方が違うので見ない）
//   ④ 裸の名前（`import x from "lodash"`）を書いていないか
//      ——このアプリは**束ねる道具を使わない**ので、ブラウザは裸の名前を解決できない。
//
// 【なぜ正規表現でやるのか】この環境には JS の構文解析器が入っていない（node_modules は
//   playwright だけ）。**勝手に依存を増やさない方針**なので、`js-strip`（コメントと文字列の
//   中身を、位置と行数を保ったまま空白にする切り分け器）と組み合わせて精度を出す:
//   🔴 **探すのは「素」（文字列の中身が空白になったもの）、道を読むのは「生」。**
//      こうしないと、changelog.js の**文章の中に書かれた `import(` の話**まで拾う
//      （実測で3件の嘘が出た。全部こちらの数え違いだった）。
//
// 🔴 **母数を毎回出す**（探し方が空振りすると「0件＝合格」になるので、
//   「それらしい数が取れたか」が目で見えるようにする）。
// 🔴 **読めない書き方が出てきたら、黙って見逃さずに落ちる**（名簿を作って腐らせない）。
import fs from "node:fs";
import path from "node:path";
import { stripJs } from "./js-strip.mjs";

const SRC = "src";
const 問題 = [];

// 🔴 このリポジトリは**日本語の識別子**を使う（`補足の中身`・`レシピを連想へ` など）。
//   JS の `\w` は半角英数だけなので、素直に書くと**日本語の export を1つも見つけられず**、
//   「export していない」という嘘を並べる（最初に書いた時、実測で8件そうなった）。
//   ⇒ 名前の文字は**半角英数＋記号＋ U+0080 以上**で取る。
const 名 = "[A-Za-z_$\\u0080-\\uFFFF][\\w$\\u0080-\\uFFFF]*";
const 名だけ = new RegExp("^" + 名 + "$");

// ── その折りの中の本当のファイル名を覚える（大文字小文字の照合に使う）──────────
const 折りの中 = new Map();
function 実際の名前たち(dir) {
  if (!折りの中.has(dir)) {
    let a = [];
    try {
      a = fs.readdirSync(dir);
    } catch {
      a = [];
    }
    折りの中.set(dir, a);
  }
  return 折りの中.get(dir);
}

// ── そのファイルが export している名前 ──────────────────────────────────
const export表 = new Map();
function exportたち(file) {
  if (export表.has(file)) return export表.get(file);
  const s = new Set();
  let 素;
  try {
    素 = stripJs(fs.readFileSync(file, "utf8"));
  } catch {
    export表.set(file, s);
    return s;
  }
  // export function / export async function / export function* / export class
  for (const m of 素.matchAll(
    new RegExp("^[ \\t]*export\\s+(?:async\\s+)?(?:function\\s*\\*?|class)\\s+(" + 名 + ")", "gm")
  )) {
    s.add(m[1]);
  }
  // export const / let / var
  for (const m of 素.matchAll(/^[ \t]*export\s+(?:const|let|var)\s+([^=;\n]*)/gm)) {
    const 頭 = m[1].trim();
    // 🔴 読めない書き方は**黙って見逃さない**（分割代入や複数宣言は、いまの src には無い）
    if (/[{[,]/.test(頭)) {
      問題.push(
        `${file}  この検査が読めない export の書き方がある（分割代入か複数宣言）: export … ${頭.slice(0, 50)}` +
          "  ⇒ 検査の方を直すこと（見逃すと嘘の指摘が出る）"
      );
      continue;
    }
    if (名だけ.test(頭)) s.add(頭);
  }
  // export { a, b as c }
  for (const m of 素.matchAll(/^[ \t]*export\s*\{([^}]*)\}/gm)) {
    for (const 部 of m[1].split(",")) {
      const t = 部.trim();
      if (!t) continue;
      s.add(t.includes(" as ") ? t.split(" as ").pop().trim() : t);
    }
  }
  // export default
  if (/^[ \t]*export\s+default\b/m.test(素)) s.add("default");
  export表.set(file, s);
  return s;
}

// ── 生から、その位置の引用符の中身（＝行き先の道）を読む ────────────────────
function 道を読む(生, 引用符の位置) {
  const q = 生[引用符の位置];
  if (q !== '"' && q !== "'") return null;
  const 尻 = 生.indexOf(q, 引用符の位置 + 1);
  if (尻 < 0) return null;
  return 生.slice(引用符の位置 + 1, 尻);
}

const 行番号 = (生, i) => 生.slice(0, i).split("\n").length;

// ── 行き先を検める ──────────────────────────────────────────────────
let 見た行き先 = 0;
let 見た名前 = 0;
function 行き先を検める(元ファイル, 道, 位置, 生, 名前たち) {
  見た行き先++;
  const 場所 = `${元ファイル}:${行番号(生, 位置)}`;

  if (!道.startsWith("./") && !道.startsWith("../")) {
    問題.push(
      `${場所}  裸の名前を import している: ${道}  ⇒ このアプリは束ねる道具を使わないので、` +
        "ブラウザは解決できない（相対の道にする）"
    );
    return;
  }
  const 先 = path.posix.normalize(path.posix.join(path.dirname(元ファイル).split(path.sep).join("/"), 道));
  if (!fs.existsSync(先)) {
    問題.push(`${場所}  行き先のファイルが無い: ${道}  （探した所: ${先}）`);
    return;
  }
  // 🔴 大文字小文字（Windows は区別しない＝手元では通る。公開先の Linux は区別する）
  const 親 = path.posix.dirname(先);
  const 名 = path.posix.basename(先);
  const 実際 = 実際の名前たち(親);
  if (実際.length && !実際.includes(名)) {
    const 似 = 実際.find((x) => x.toLowerCase() === 名.toLowerCase());
    問題.push(
      `${場所}  大文字小文字が合っていない: ${道}  （本当は ${似 ?? "?"}）` +
        "  ⇒ 手元（Windows）では通るが、公開先（Linux）では読み込めない"
    );
    return;
  }
  // 名前つきの import は、その名前が本当に export されているか
  if (!名前たち || !名前たち.length) return;
  if (!先.startsWith(SRC + "/")) return; // vendor 等は読み方が違うので見ない
  const 持ち物 = exportたち(先);
  if (持ち物.size === 0) {
    問題.push(`${場所}  行き先が1つも export していないように見える: ${道}  ⇒ 検査の読み方を疑うこと`);
    return;
  }
  for (const n of 名前たち) {
    見た名前++;
    if (持ち物.has(n)) continue;
    問題.push(`${場所}  ${n} を import しているが、${先} は export していない`);
  }
}

// ── 本体 ───────────────────────────────────────────────────────────
const files = fs
  .readdirSync(SRC)
  .filter((f) => f.endsWith(".js"))
  .map((f) => path.posix.join(SRC, f));

let 静的 = 0;
let 動的 = 0;

for (const f of files) {
  const 生 = fs.readFileSync(f, "utf8");
  const 素 = stripJs(生); // 🔴 探すのは素（文の中の「import の話」に釣られない）

  // ① 副作用だけの import（import "./x.js";）
  for (const m of 素.matchAll(/^[ \t]*import\s*(["'])/gm)) {
    静的++;
    const q位置 = m.index + m[0].length - 1;
    const 道 = 道を読む(生, q位置);
    if (道 != null) 行き先を検める(f, 道, q位置, 生, null);
  }

  // ② 名前つき・既定・名前空間の import（… from "./x.js"）
  for (const m of 素.matchAll(/^[ \t]*import\s+([^;]*?)\s*from\s*(["'])/gm)) {
    静的++;
    const 節 = m[1].trim();
    const q位置 = m.index + m[0].length - 1;
    const 道 = 道を読む(生, q位置);
    if (道 == null) continue;

    const 名前たち = [];
    if (/^\*\s*as\s/.test(節)) {
      // 名前空間 … 名前の照合はできない（中身をまるごと受け取るため）
    } else {
      const 中 = 節.match(/\{([^}]*)\}/);
      if (中) {
        for (const 部 of 中[1].split(",")) {
          const t = 部.trim();
          if (!t) continue;
          // 🔴 照合するのは**別名の前**（import { a as b } なら a が向こうに在るか）
          名前たち.push(t.includes(" as ") ? t.split(" as ")[0].trim() : t);
        }
      }
      // 既定の import（import X from … / import X, { … } from …）
      const 既定 = 節.match(new RegExp("^(" + 名 + ")\\s*(?:,|$)"));
      if (既定) 名前たち.push("default");
    }
    行き先を検める(f, 道, q位置, 生, 名前たち);
  }

  // ③ 動的 import（await import("./x.js")）
  for (const m of 素.matchAll(/\bimport\s*\(\s*(["'])/g)) {
    動的++;
    const q位置 = m.index + m[0].length - 1;
    const 道 = 道を読む(生, q位置);
    if (道 == null) continue;

    // 受け方を見て、照合できる名前があれば拾う
    const 名前たち = [];
    const 頭 = Math.max(0, 素.lastIndexOf("\n", m.index - 1) + 1);
    const 手前 = 素.slice(頭, m.index);
    const 分割 = 手前.match(/(?:const|let|var)\s*\{([^}]*)\}\s*=\s*(?:await\s+)?$/);
    if (分割) {
      for (const 部 of 分割[1].split(",")) {
        const t = 部.trim();
        if (!t) continue;
        名前たち.push(t.includes(" as ") ? t.split(" as ")[0].trim() : t);
      }
    } else {
      // (await import("./x.js")).NAME の形
      const 閉じ = 素.indexOf(")", m.index);
      const 後ろ = 閉じ >= 0 ? 素.slice(閉じ, 閉じ + 60) : "";
      const 直 = 後ろ.match(new RegExp("^\\)\\s*\\)\\s*\\.\\s*(" + 名 + ")"));
      if (直) 名前たち.push(直[1]);
    }
    行き先を検める(f, 道, q位置, 生, 名前たち);
  }
}

// ── 母数の検め（探し方が空振りしていないか）────────────────────────────
const 母数 = [
  ["src のファイル", files.length, files.length >= 200],
  ["静的 import", 静的, 静的 >= 900],
  ["動的 import", 動的, 動的 >= 80],
  ["行き先を見た", 見た行き先, 見た行き先 >= 1000],
  ["名前を照合した", 見た名前, 見た名前 >= 1000],
];
let 空振り = 0;
for (const [名, 数, 可] of 母数) {
  console.log((可 ? "  ⓘ " : "  🔴 ") + 名 + ": " + 数 + (可 ? "" : " 件（少なすぎる＝探し方が合っていない）"));
  if (!可) 空振り++;
}
if (空振り) {
  console.log("❌ 検査そのものが怪しい（上の母数を見ること）");
  process.exit(2);
}

if (問題.length === 0) {
  console.log("✅ 問題なし（import した先のファイルも名前も、全部在る）");
  process.exit(0);
}
console.log(`❌ ${問題.length} 件`);
for (const p of 問題.slice(0, 40)) console.log("  - " + p);
if (問題.length > 40) console.log(`  …ほか ${問題.length - 40} 件`);
process.exit(1);
