// 【続き1017】「複数マスを選ぶ時は、選び終えてから1回だけ確認する」が
// **新しいカードでも守られているか**を見張る。
//
// ■ なぜ要るか（ユーザー要望 2026-12-06）
//   「今後出てくる新カードの時も同様に適用するのを忘れないようにする仕組みをお願いね」。
//   このルールは #481（ジェイク）→ #514（大地創造）→ #833 と決まってきたのに、
//   **行き渡っていなかった**（#978 増殖する木々の手札効果・#979 イグニス）。
//   同じ札の「到達」だけ直して「手札効果」が残っていた＝**人が覚えているだけでは漏れる**。
//
// ■ 何を見ているか
//   ① `pickCellsWithDeselect(...)` を使う所（＝複数マスをまとめて選ぶ共通関数）は、
//      **`skipConfirm`（1マスずつの確認を出さない）**と
//      **`confirmPickedCells`（最後に1回だけ聞く）**の両方が近くに在ること。
//   ② `helpers.pickLocation(...)` を直に呼ぶ所のうち、**案内文に `{ i:` が入っている**もの
//      （「{i}枚目／全{n}枚」のように**何マス目かを数えている**＝複数マスを選んでいる印）は、
//      **`skipConfirm` が付いている**か、**下の例外表に理由つきで載っている**こと。
//   ③ 例外表に、**src から消えた行が残っていない**こと（黙って古くならないように）。
//
// ■ 例外表の書き方
//   🔴 載せる時は**なぜ1マスずつの方がよいのか**を書く。書けないなら①の形に直す。
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "src", "card-effect-engine.js");

// ── 例外（わざと1マスずつ確認している所）────────────────────────────
// 鍵は「囲っている動詞」＋「案内文の鍵」。
const 例外 = [
  [
    "PLACE_DECK_CARDS_IN_CHOSEN_CELLS",
    "ce.placeNth",
    "🔴【#528・ユーザー判断 2026-11-07】建設バブルは**マスごとに「山札から／手札から」を選ぶ**ので、" +
      "「置いてから次のマスを選ぶ」方が**どのマスの話か常にはっきりする**（先に全部選んでから" +
      "出どころを聞くと、どちらのマスの質問か分からない）。山札だけから置く札は①の形。",
  ],
  [
    "PLACE_DECK_CARDS_ON_ADJACENT",
    "ce.placeNth",
    "🔴【#528 の家族】大盤振舞は**手札から1枚ずつ**置く（マスごとにどの札を置くか選ぶ）ので、" +
      "上と同じ理由で1マスずつ。⚠ 同じ動詞のピーターフッド（山札から）は①の形にしてある。",
  ],
  [
    "FLIP_AT_FIXED_CELLS_ONE_BY_ONE",
    "ce.0thPickDisclosureCell",
    "🔴 元祖0th「情報開示」は**開けた結果を見て次のマスを選ぶ**のが効果そのもの。" +
      "先に全部選ばせると遊びが変わる（ユーザー判断 2026-12-06 でもこのまま）。",
  ],
];

const src = fs.readFileSync(SRC, "utf8");
const lines = src.split(/\r?\n/);

// その行を囲っている `case VERBS.X:` を返す。
function 囲む動詞(行番号) {
  for (let i = 行番号; i >= 0; i--) {
    const m = /^\s*case VERBS\.([A-Z0-9_]+):/.exec(lines[i]);
    if (m) return m[1];
  }
  return "(不明)";
}
// その呼び出しの括弧の中（＋少し後ろ）をひとかたまりで返す。
function かたまり(行番号, 行数) {
  return lines.slice(行番号, 行番号 + 行数).join(" ");
}

const 問題 = [];
const 使った例外 = new Set();
let まとめ件数 = 0;
let 複数件数 = 0;

// ── ① まとめて選ぶ共通関数を使う所 ──
lines.forEach((line, i) => {
  if (!line.includes("pickCellsWithDeselect(")) return;
  if (line.includes("async function pickCellsWithDeselect")) return;
  まとめ件数++;
  const 塊 = かたまり(i, 32);
  const 動詞 = 囲む動詞(i);
  if (!/skipConfirm/.test(塊)) {
    問題.push(`${SRC}:${i + 1}（${動詞}）… pickCellsWithDeselect に skipConfirm が無い（1マスずつの確認が出てしまう）`);
  }
  if (!/confirmPickedCells/.test(塊)) {
    問題.push(`${SRC}:${i + 1}（${動詞}）… 選んだ後の confirmPickedCells（まとめて1回の確認）が無い`);
  }
});

// ── ② 直に pickLocation を呼ぶ複数マスの所 ──
lines.forEach((line, i) => {
  if (!line.includes("helpers.pickLocation(")) return;
  const 塊 = かたまり(i, 10);
  if (!塊.includes("{ i:")) return; // 「{i}枚目」と数えていない＝1マスの選択
  複数件数++;
  const 動詞 = 囲む動詞(i);
  const 鍵 = (/t\("([a-zA-Z0-9._]+)"/.exec(塊) || [])[1] ?? "(鍵不明)";
  if (/skipConfirm/.test(塊)) return; // ①と同じ形（最後に1回だけ）
  const 当たり = 例外.find(([v, k]) => v === 動詞 && k === 鍵);
  if (当たり) {
    使った例外.add(当たり[0] + "|" + 当たり[1]);
    return;
  }
  問題.push(
    `${SRC}:${i + 1}（${動詞} / ${鍵}）… **複数マスを選んでいるのに1マスずつ確認している。**` +
      ` 「選び終えてから1回だけ」（#481・#514・#833）にそろえるか、tools/check-multi-cell-confirm.mjs の例外表へ理由つきで登録すること。`
  );
});

// ── ③ 例外表に古い行が残っていないか ──
for (const [動詞, 鍵, 理由] of 例外) {
  if (!理由 || 理由.length < 20) {
    問題.push(`例外表（${動詞} / ${鍵}）… 理由が書かれていない（なぜ1マスずつがよいのかを書く）`);
  }
  if (!使った例外.has(動詞 + "|" + 鍵)) {
    問題.push(`例外表（${動詞} / ${鍵}）… src にもう無い（直したか消えたなら、この行も消す）`);
  }
}

console.log("── 複数マスの確認（選び終えてから1回だけ）──");
console.log(`  ⓘ まとめて選ぶ所: ${まとめ件数} 件 ／ 直に選ぶ複数マスの所: ${複数件数} 件 ／ 例外: ${例外.length} 件`);
for (const [動詞, 鍵] of 例外) console.log(`    ⓘ 例外: ${動詞} / ${鍵}`);
if (問題.length === 0) {
  console.log("✅ 問題なし（複数マスは全部「選び終えてから1回だけ」。例外は理由つきで登録済み）");
  process.exit(0);
}
console.log(`❌ ${問題.length} 件`);
for (const p of 問題) console.log("  ・" + p);
process.exit(1);
