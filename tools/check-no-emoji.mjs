// 【続き1092】プレイヤーに見える所へ絵文字が戻ってこないようにする見張り。
//
// ユーザー要望（2026-12-14）「**全体的に絵文字を廃止していきたい！ 絵文字をただ無くすと
// わかりやすさが失われるなら、独自のアイコンを用意して！**」。
// 続き1092 で 画面の文言（ui-text.js）から 466 行ぶん外し、意味を担っていた所は
// `src/ui-icons.js` の線画アイコンへ付け替えた。**また足されると元に戻る**ので、ここで見張る。
//
// 🔴 見るのは「**文字列の中**」だけ。コメントの ⚠ 🔴 は開発者向けの印なので対象外
//    （続き1092 で一度コメントまで書き換えてしまい、戻した）。
// ⚠ コメントを正規表現で剥がす道は選ばない（board-3d.js で破れて嘘の件数を出した）。
//    行まるごとコメントを飛ばし、行の途中の `//` を落とすだけの素朴な形にしてある。
//
// 【絵文字を足したくなったら】足さずに `src/ui-icons.js` へ線画を1つ足して、
//    `setIconLabel(要素, "名前", 字)` で置く。どうしても字として要るなら、下の「わざと残す」へ
//    **理由つきで**1行足す。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const 絵文字 = /(?:\p{Extended_Pictographic}|\p{Emoji_Presentation})️?/gu;

// ── 見ないファイル ───────────────────────────────────────────
//  ・開発用の道具（遊ぶ人には出ない）
//  ・記録（お知らせの過去分・不具合報告のお礼）＝「その時そう書いた」ものなので直さない
//  ・ui-icons.js 自身（コメントに絵文字の対応を書いてある）
const 見ない = [
  /^src\/smoke-test-runner\.js$/,
  /^src\/admin\.js$/,
  /^src\/admin-dashboard\.js$/,
  /^src\/card-dev-mode\.js$/,
  /^src\/card-layout-config\.js$/,      // カード面の座標エディタ（管理者用）
  /^src\/card-render-preview\.js$/,     // カード面エディタ（管理者用）
  /^src\/dissolve-preview\.js$/,        // 霧散演出のプレビュー（管理者用）
  /^src\/victory-preview\.js$/,         // 勝利演出シミュレーター（管理者用）
  /^src\/rank-showcase\.js$/,           // ランクバッジの調整モード（管理者用）
  /^src\/device-check\.js$/,            // 実機の動作確認（管理者用）
  /^src\/changelog\.js$/,
  /^src\/handled-bug-reports\.js$/,
  /^src\/bug-report-thanks\.js$/,
  /^src\/ui-icons\.js$/,
];

// ── わざと残しているもの（理由つき）─────────────────────────
// 「絵文字」として色付きで出るものではなく、**字**として組まれる記号。
// 明朝＋金の中でも浮かないので残す。
const 字として残す = new Set([
  "★", // ★ メインデッキの印・カード文の印。字として組まれる
  "☆", // ☆ ★の対
  "◀", // ◀ 前へ（送りの矢印）
  "▶", // ▶ 次へ（送りの矢印）
  "↗", // ↗ 外部リンク
  "→", // → 案内
  "✓", // ✓ 越えた印
  "✎", // ✎
  "※", // ※
]);

// ── 名指しで残すもの（場所つき）─────────────────────────────
const 名指しで残す = [
  // 遊ぶ人が自分で選ぶアバターは絵文字でよい（絵文字を選べること自体が機能）。
  { file: "src/ranked-match.js", 絵: "\u{1F3AE}", 訳: "相手のアバターが読めない時の控え" },
  // ホームのタイルは**絵（webp）か線画**が出る。絵文字は「絵が読めなかった時」の最後の控え。
  { file: "src/home-screen.js", 訳: "タイルの絵が読めなかった時の最後の控え" },
  // スモークテストの入口（管理者だけに出る）。
  { file: "src/main.js", 絵: "\u{1F9EA}", 訳: "スモークテストの入口（管理者用）" },
  // 🔴【続き1093 で数え直した】**ペットは絵文字ではない。** 選べるペットは全部
  //    水彩の追従スプライト（キィ／モヤ／モリラ／ポヨン＝assets/pets/）で、
  //    絵文字はスプライトが使えない時に出る**最後の控え1つだけ**。
  //    ⚠ 続き1092 でここに「ペットは絵文字を選ぶ機能」と書いたのは**取り違え**で、
  //      pet-skins.js と my-deck-builder.js は**文字列に絵文字を1つも持っていない**
  //      （数えた）。その2行は消した。
  { file: "src/piece-pet.js", 絵: "\u{1F425}", 訳: "スプライトが使えない時の最後の控え" },
];

const 見る = [];
const 歩く = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!/node_modules|\.git|assets/.test(e.name)) 歩く(p); }
    else if (/\.(js|html|css)$/.test(e.name)) 見る.push(p);
  }
};
歩く(path.join(ROOT, "src"));
見る.push(path.join(ROOT, "index.html"));

function 文字列たち(l) {
  const out = [];
  const re = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g;
  let m;
  while ((m = re.exec(l))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

const 困った = [];
let 見た = 0;
for (const f of 見る) {
  const rel = path.relative(ROOT, f).replace(/\\/g, "/");
  if (見ない.some((r) => r.test(rel))) continue;
  見た++;
  const 行 = fs.readFileSync(f, "utf8").split(/\r?\n/);
  行.forEach((l, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(l)) return;
    for (const s of 文字列たち(l.replace(/\/\/.*$/, ""))) {
      絵文字.lastIndex = 0;
      const m = s.match(絵文字);
      if (!m) continue;
      for (const x of m) {
        const 素 = x.replace(/️/g, "");
        if (字として残す.has(素)) continue;
        if (名指しで残す.some((r) => r.file === rel && (!r.絵 || r.絵 === 素))) continue;
        困った.push(`${rel}:${i + 1}  ${x}  「${s.trim().slice(0, 70)}」`);
      }
    }
  });
}

// ── 画面の文言表は1つも許さない（ここが絵文字の入口だった）──────
const UT = path.join(ROOT, "src/ui-text.js");
let 文言の数 = 0;
fs.readFileSync(UT, "utf8").split(/\r?\n/).forEach((l, i) => {
  const m = l.match(/^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,?\s*$/);
  if (!m) return;
  文言の数++;
  絵文字.lastIndex = 0;
  const e = m[2].match(絵文字);
  if (!e) return;
  for (const x of e) {
    if (字として残す.has(x.replace(/️/g, ""))) continue;
    困った.push(`src/ui-text.js:${i + 1}  ${x}  「${m[1]}」`);
  }
});

console.log(`  ⓘ 見たファイル: ${見た} ／ 画面の文言: ${文言の数} 行`);
if (困った.length) {
  console.error(`❌ プレイヤーに見える所に絵文字が ${困った.length} 件あります。`);
  console.error("   絵文字は足さず、src/ui-icons.js へ線画を1つ足して setIconLabel(…) で置いてください。");
  困った.slice(0, 40).forEach((s) => console.error("   " + s));
  if (困った.length > 40) console.error(`   …ほか ${困った.length - 40} 件`);
  process.exit(1);
}
console.log("✅ 問題なし（プレイヤーに見える所に絵文字は無い）");
