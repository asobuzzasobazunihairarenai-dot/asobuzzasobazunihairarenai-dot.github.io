// 「作ったのに、どこからも出していない演出」を見つける検査。
//
//   node tools/check-effects-wired.mjs
//
// 【なぜ要るか】**このリポジトリで何度も起きている失敗がこれ**。演出が足りないのではなく、
//   **在るのに画面へ届いていない**:
//     ・続き941 … 「〇〇のターンです」が、新しい見た目では**一度も出ていなかった**
//     ・続き927 … 紙吹雪（`showCelebrationModal`）が **CPU戦から一度も呼ばれていなかった**
//     ・続き930 … **3件とも**「仕掛けは在るのに通っていない」（ロックの鎖・自動送り・まとめ表示）
//     ・続き892 … セヴルが**1枚も飛んでいなかった**
//     ・続き947 … **`jump.mp3`（112KB の本物の音）が一度も鳴っていなかった**
//   どれも `node --check` も `npm test` もスモークも通る。**遊んで気づくまで誰も分からない。**
//
// 【見るもの】
//   ① **音**: `SOUND_DEFS` に在る音が、どこかで鳴らされているか（続き947 の jump がこれ）
//   ② **演出の関数**: 作ったのに**どこからも名前が出てこない**ものが無いか（続き927 の紙吹雪）
//
// 🔴【いちばん大事な作法】**探すのは「素」、名前を読むのは「生」。**
//   `js-strip` でコメントと文字列の中身を（位置を保ったまま）空白にしてから探し、
//   見つかった位置の**生の文**から名前を読む。そうしないと:
//     ・**コメントの中の `playSound("jump")`** を「鳴らしている」と数える
//       （実際にこれで最初の数え方が嘘をついた——その1件は**この検査を書いた日に
//         自分で書いた説明文**だった）
//     ・changelog.js の**お知らせの文章**まで拾う
//   続き762・811・941 と同じ家族で、**4回目**。
//
// 【意図して使っていないものの書き方】
//   消さずに残したい演出（作り直して古い方を置いてある等）は、**その場に理由を書く**:
//       // ⓘ 使っていない: #219 で Canvas の霧散演出に作り直した。CSS も残してある。
//   🔴 **名簿は作らない**（名簿は必ず古くなる＝続き943 の教訓）。理由はコードのその場に置く。
//   🔴 **印を付けたのに使われ出したら落ちる**——そうしないと、印の方が古くなっても気づけない。
import fs from "node:fs";
import path from "node:path";
import { stripJs } from "./js-strip.mjs";

const SRC = "src";
const 問題 = [];
const files = fs
  .readdirSync(SRC)
  .filter((f) => f.endsWith(".js"))
  .map((f) => path.posix.join(SRC, f));

const 生たち = new Map();
const 素たち = new Map();
for (const f of files) {
  const 生 = fs.readFileSync(f, "utf8");
  生たち.set(f, 生);
  素たち.set(f, stripJs(生));
}

// 🔴 このリポジトリは**日本語の識別子**を使う（続き946 で8件の嘘を出した）。
const 名 = "[A-Za-z_$\\u0080-\\uFFFF][\\w$\\u0080-\\uFFFF]*";
const 行番号 = (生, i) => 生.slice(0, i).split("\n").length;

// 素で見つけた引用符の位置から、生の文字列を読む。
function 文字列を読む(生, 引用符の位置) {
  const q = 生[引用符の位置];
  if (q !== '"' && q !== "'") return null;
  const 尻 = 生.indexOf(q, 引用符の位置 + 1);
  if (尻 < 0) return null;
  return 生.slice(引用符の位置 + 1, 尻);
}

// ══ ① 音 ═══════════════════════════════════════════════════
console.log("── ① 音（SOUND_DEFS に在る音が、本当に鳴らされているか）──");
{
  const 生 = 生たち.get("src/sound.js") ?? "";
  const i = 生.indexOf("SOUND_DEFS = {");
  const j = 生.indexOf("\n};", i);
  if (i < 0 || j < 0) {
    console.log("❌ sound.js の SOUND_DEFS が読めない（検査の読み方が合っていない）");
    process.exit(2);
  }
  const 鍵 = [...生.slice(i, j).matchAll(/^\s{2}([a-zA-Z][\w]*):\s*\{\s*path:/gm)].map((m) => m[1]);

  const 鳴らす = new Map(); // 音の名前 -> 場所
  for (const f of files) {
    const 生f = 生たち.get(f);
    const 素f = 素たち.get(f);
    // (a) playSound("x") … 直接名指し
    for (const m of 素f.matchAll(/\bplaySound\s*\(\s*["']/g)) {
      const q = m.index + m[0].length - 1;
      const n = 文字列を読む(生f, q);
      if (n && !鳴らす.has(n)) 鳴らす.set(n, f + ":" + 行番号(生f, q));
    }
    // (b) sound: "x" … 表に書いて、そこから鳴らす形（移動の段階・ゲート侵攻の見せ場）
    for (const m of 素f.matchAll(/\bsound:\s*["']/g)) {
      const q = m.index + m[0].length - 1;
      const n = 文字列を読む(生f, q);
      if (n && !鳴らす.has(n)) 鳴らす.set(n, f + ":" + 行番号(生f, q));
    }
  }

  // (c) 場面の表 SCENE_SOUNDS（続き1188）… 表に在るだけでは数えない。その場面を playSceneSound("場面") が呼んでいる時だけ
  {
    const a = 生.indexOf("const SCENE_SOUNDS = {");
    const b = 生.indexOf("\n};", a);
    const 表 = a < 0 || b < 0 ? [] : [...生.slice(a, b).matchAll(/^\s{2}(\w+):\s*\{\s*name:\s*"(\w+)"/gm)];
    if (表.length < 5) {
      console.log("❌ sound.js の SCENE_SOUNDS が読めない（検査の読み方が合っていない）");
      process.exit(2);
    }
    const 呼ぶ場面 = new Set();
    for (const [f, 素f] of 素たち) {
      for (const m of 素f.matchAll(/\bplaySceneSound\s*\(\s*["']/g)) 呼ぶ場面.add(文字列を読む(生たち.get(f), m.index + m[0].length - 1));
    }
    for (const [, 場面, n] of 表) {
      if (!呼ぶ場面.has(場面)) 問題.push("場面の音 " + 場面 + " は表に在るのに、どこからも鳴らしていない");
      else if (!鍵.includes(n)) 問題.push("場面の音 " + 場面 + " が SOUND_DEFS に無い名前を指している: " + n);
      else if (!鳴らす.has(n)) 鳴らす.set(n, "src/sound.js:1");
    }
  }
  console.log("  ⓘ SOUND_DEFS の音: " + 鍵.length + " 種 ／ 鳴らす所が在る: " + 鍵.filter((k) => 鳴らす.has(k)).length + " 種");
  if (鍵.length < 15) {
    console.log("❌ 検査そのものが怪しい: 音が " + 鍵.length + " 種しか読めない");
    process.exit(2);
  }
  for (const k of 鍵) {
    if (鳴らす.has(k)) continue;
    問題.push(
      "音 " + k + " は SOUND_DEFS に在るのに、どこからも鳴らしていない" +
        "（繋ぎ忘れなら呼ぶ所を足す。わざと置いてあるなら SOUND_DEFS のその行に理由を書いて、この検査にも足す）"
    );
  }
  // 知らない名前で鳴らそうとしていないか（打ち間違いは**黙って無音**になる）
  for (const [n, どこ] of 鳴らす) {
    if (鍵.includes(n)) continue;
    // ⚠ `sound:` は音以外の持ち物にも使われ得るので、playSound の方だけ咎める。
    if (!/playSound/.test(生たち.get(どこ.split(":")[0]) ?? "")) continue;
    const 生f = 生たち.get(どこ.split(":")[0]) ?? "";
    const 行 = (生f.split("\n")[Number(どこ.split(":")[1]) - 1] ?? "").trim();
    if (!/playSound/.test(行)) continue;
    問題.push("playSound に SOUND_DEFS に無い名前を渡している: " + n + "（" + どこ + "）⇒ 黙って無音になる");
  }
}

// ══ ② 演出の関数 ═══════════════════════════════════════════
console.log("── ② 演出の関数（作ったのに、どこからも名前が出てこないもの）──");
{
  // 演出らしい名前。⚠ `has…` `is…` `get…` などの**問い合わせ**は演出ではないので外す
  //   （最初それを含めて数えたら `hasUsableHandEffect` を演出として拾った）。
  const 演出らしい = (n) => {
    if (/^(has|is|get|can|should|use|find|make|build|create|register|set|to)[A-Z\u0080-￿]/.test(n)) return false;
    if (/^(play|fly|burst|celebrate|sparkle|shake|flash|glow|pulse|animate|spawn|trigger)/.test(n)) return true;
    return /(Effect|Animation|Beats|Burst|Confetti|Celebration|Anim|Ritual|Impact)$/.test(n);
  };

  const 定義 = new Map(); // 名前 -> {file, 行}
  for (const f of files) {
    const 素f = 素たち.get(f);
    const 行たち = 素f.split("\n");
    行たち.forEach((l, k) => {
      let m = l.match(new RegExp("^[ \\t]*(?:export\\s+)?(?:async\\s+)?function\\s+(" + 名 + ")"));
      if (!m) m = l.match(new RegExp("^[ \\t]*(?:export\\s+)?const\\s+(" + 名 + ")\\s*=\\s*(?:async\\s*)?\\("));
      if (!m || !演出らしい(m[1])) return;
      if (!定義.has(m[1])) 定義.set(m[1], { file: f, 行: k + 1 });
    });
  }

  // 名前が出てくる所を数える（定義のその行は数えない）
  const 出どころ = new Map();
  for (const n of 定義.keys()) 出どころ.set(n, 0);
  for (const f of files) {
    const 素f = 素たち.get(f);
    const 行たち = 素f.split("\n");
    行たち.forEach((l, k) => {
      for (const [n, どこ] of 定義) {
        if (どこ.file === f && どこ.行 === k + 1) continue;
        if (!l.includes(n)) continue;
        if (!new RegExp("(^|[^\\w$\\u0080-\\uFFFF])" + n + "(?![\\w$\\u0080-\\uFFFF])").test(l)) continue;
        出どころ.set(n, 出どころ.get(n) + 1);
      }
    });
  }

  // 「ⓘ 使っていない:」の印（定義の手前6行以内・生の文から読む＝コメントなので素では消えている）
  const 印あり = new Map();
  for (const [n, どこ] of 定義) {
    const 行たち = (生たち.get(どこ.file) ?? "").split("\n");
    for (let k = Math.max(0, どこ.行 - 7); k < どこ.行 - 1; k++) {
      // 🔴 **`$` を書かない。** JS の `$`（`m` 無し）は**文字列の末尾でしか当たらず**、
      //   `.` は `\r` に当たらない。このリポジトリは `core.autocrlf` で**ファイルごとに
      //   CRLF と LF が混ざる**（続き944）ので、`(.+)$` と書くと **CRLF のファイルだけ
      //   黙って外れる**。実際この検査を書いた時に踏んだ——main.js（LF）では印が効き、
      //   board-3d-overlay.js と rank-reveal-modal.js（CRLF）だけ効かなかった。
      //   js-strip.mjs の冒頭にも「`//.*$` は CRLF では効かない」と書いてある。**4回目。**
      const m = (行たち[k] ?? "").match(/使っていない\s*[:：]\s*(.+)/);
      if (m) { 印あり.set(n, m[1].trim()); break; }
    }
  }

  const 迷子 = [...定義.keys()].filter((n) => 出どころ.get(n) === 0 && !印あり.has(n));
  const 意図 = [...印あり.keys()].filter((n) => 出どころ.get(n) === 0);
  const 印が古い = [...印あり.keys()].filter((n) => 出どころ.get(n) > 0);

  console.log("  ⓘ 演出らしい関数: " + 定義.size + " 件 ／ 繋がっている: " + [...定義.keys()].filter((n) => 出どころ.get(n) > 0).length + " 件 ／ 意図して置いてある: " + 意図.length + " 件");
  if (定義.size < 100) {
    console.log("❌ 検査そのものが怪しい: 演出らしい関数が " + 定義.size + " 件しか読めない");
    process.exit(2);
  }
  for (const n of 迷子) {
    const d = 定義.get(n);
    問題.push(
      n + " は作ってあるのに、どこからも名前が出てこない（" + d.file + ":" + d.行 + "）" +
        " ⇒ 繋ぎ忘れなら呼ぶ所を足す。わざと置いてあるなら、その手前の行に「ⓘ 使っていない: 理由」と書く"
    );
  }
  for (const n of 印が古い) {
    const d = 定義.get(n);
    問題.push(
      n + " に「使っていない」と書いてあるのに、" + 出どころ.get(n) + " か所から使われている（" + d.file + ":" + d.行 + "）" +
        " ⇒ その印を消すこと（印の方が古い）"
    );
  }
  for (const n of 意図) console.log("    ⓘ 意図して置いてある: " + n + " … " + 印あり.get(n));
}

// ══ まとめ ═════════════════════════════════════════════════
console.log("");
if (問題.length === 0) {
  console.log("✅ 問題なし（作った演出は、音も関数も、ちゃんと出す所が在る）");
  process.exit(0);
}
console.log("❌ " + 問題.length + " 件");
for (const p of 問題.slice(0, 30)) console.log("  - " + p);
if (問題.length > 30) console.log("  …ほか " + (問題.length - 30) + " 件");
process.exit(1);
