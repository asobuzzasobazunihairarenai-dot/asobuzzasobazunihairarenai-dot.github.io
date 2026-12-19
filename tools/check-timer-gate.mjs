// 【続き1112】CPU戦で「持ち時間の表示を隠すかどうか」の門番が、2か所に増えていないか見張る。
//
// 🔴🔴 **実害が2度あった。**
//   ・#586（2026-11-12）… 基本時間を書き直す式が2か所にあり、片方だけ直して
//     「CPU戦の詳細設定のタイマーが効いていない」。
//   ・#612（2026-11-13）… まったく同じ条件
//     `isCpuBattleActive() && !isCpuSelfTimerEnabled()` が updateBaseClock と updateRope の
//     **2か所**に書いてあり、#598 で片方だけ直したので「タイマーの数字やロープが
//     表示されていない」が再発した。
//   ・#1030（2026-12-19）… 同じ家族。時間切れが何も起こさない間も時計だけが進んでいた。
//
// ⇒ 続き1112 で、表示の門番を `isCpuBattleClockHidden()` **1つ**に括り出した。
//   この検査は「また2つに増えていないか」を見る。
//   ⚠ `isCpuSelfTimerEnabled()` を turn-timer.js の中で呼んでよいのは
//     ①時間切れの免除（isSelfTimeLimitExempt）②表示の門番（isCpuBattleClockHidden）の2つだけ。
import fs from "node:fs";

const P = "src/turn-timer.js";
const src = fs.readFileSync(P, "utf8");
const 行 = src.split(/\r?\n/);

// コメント行（// で始まる行）は数えない——経緯の説明に関数名がたくさん出てくる。
const 呼び出し = [];
行.forEach((line, i) => {
  if (/^\s*\/\//.test(line)) return;
  if (/isCpuSelfTimerEnabled\s*\(/.test(line)) 呼び出し.push({ 行番号: i + 1, 文: line.trim() });
});

// どの関数の中に居るかを、直前の「function 名(」から拾う（入れ子は無い作り）
function 居る関数(行番号) {
  for (let i = 行番号 - 1; i >= 0; i--) {
    const m = /^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/.exec(行[i] || "");
    if (m) return m[1];
  }
  return "(不明)";
}

const 許す = new Set(["isSelfTimeLimitExempt", "isCpuBattleClockHidden"]);
const 問題 = [];
for (const c of 呼び出し) {
  const fn = 居る関数(c.行番号);
  if (!許す.has(fn)) {
    問題.push(`${P}:${c.行番号}  ${fn}() の中で isCpuSelfTimerEnabled() を呼んでいる ← 表示の門番は isCpuBattleClockHidden() 1か所にまとめる決まり（#612 の再発防止）`);
  }
}
// 1か所にまとめた印（この関数が消えていたら、また散らばっている）
if (!/function\s+isCpuBattleClockHidden\s*\(/.test(src)) {
  問題.push(`${P}  isCpuBattleClockHidden() が無い ← 表示の門番をまとめる関数。消すなら、この検査の理由（#586/#612/#1030）を読んでから`);
}
// 表示を隠す所が、その関数を通っているか（素の条件を直接書いていないか）
const 素の門番 = 行.filter((l) => !/^\s*\/\//.test(l) && /isCpuBattleActive\s*\(\s*\)\s*&&\s*!isCpuSelfTimerEnabled/.test(l));
if (素の門番.length > 0) {
  問題.push(`${P}  「isCpuBattleActive() && !isCpuSelfTimerEnabled()」を直に書いている行が ${素の門番.length} 件 ← isCpuBattleClockHidden() を呼ぶこと`);
}

if (問題.length > 0) {
  console.log(`❌ CPU戦の持ち時間の門番に問題 ${問題.length} 件`);
  for (const q of 問題) console.log("  ・" + q);
  process.exit(1);
}
console.log(`✅ 問題なし（isCpuSelfTimerEnabled の呼び出し ${呼び出し.length} 件、いずれも ${[...許す].join(" / ")} の中）`);
