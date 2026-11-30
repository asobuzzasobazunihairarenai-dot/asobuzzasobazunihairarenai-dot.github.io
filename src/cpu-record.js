// CPU戦の記録（続き923・ユーザー要望「レベルをつけて、そのレベルのCPUに勝利していく快感を
// 得られ、継続してCPU戦を楽しんでもらえる設計にしたい」）。
//
// 🔴🔴 **調べたら、足りないのは「レベル」ではなく「記録」だった。** CPUの強さは 2026-08-07 から
//   4段階（新人・中級・上級・最強）あるのに、**勝った記録はどこにも1件も無かった**
//   （コード全体を探して0件）。勝った時に起きていたのは「セヴル20・デイリーの1進み・
//   終了パネル（勝ちました＋ボタン3つ）」だけで、**上級に初めて勝っても誰も何も言わない**。
//   ⇒ 快感の行き先を作る。まず覚えること、そして**初勝利だけは言祝ぐ**こと。
//
// 保存の形は**物語チュートリアルの進行とそろえた**（localStorage ＋ アカウント同期）。
// 🔴 ただし**上書きではなく「大きい方を採る」合わせ方**にしてある。記録は積み上がる物なので、
//   ログインした瞬間にアカウント側の値で上書きすると、**ログアウト中に積んだ分が消える**
//   （物語の進行が「端末間でマージする」ことにしたのと同じ理由＝2026-08-17 の報告）。
//
// ⚠ **新しいデータベースの表は要らない。** `registerSyncedPref` に乗るので `extra_prefs` の
//   1つの欄として運ばれる（ランク戦の事前投票＝続き861 と同じ作法）。
// ⚠ このファイルは**葉**（pref-registry だけを読む）。victory.js / home-screen.js /
//   post-game-panel.js から読まれる側なので、ここから盤面やUIを読んではいけない。
import { registerSyncedPref } from "./pref-registry.js";

// CPUの強さ（cpu-battle-state.js の DIFFICULTIES と同じ順・同じ値）。
// ⚠ あちらは export していないので値を写している。**増やす時は両方**直すこと
//   （`tools/check-cpu-record.mjs` が食い違いを毎回見張る）。
export const CPU_LEVELS = ["rookie", "intermediate", "advanced", "master"];

const KEY = "so7-cpu-record-v1";

const 空の段 = () => ({ w: 0, l: 0, firstWinAt: null });
const 空の記録 = () => ({
  v: 1,
  d: Object.fromEntries(CPU_LEVELS.map((k) => [k, 空の段()])),
  streak: 0,
  bestStreak: 0,
});

// 読んだものを必ず「形のそろった記録」に整える（古い形・壊れた値でも落ちない）。
function 整える(生) {
  const out = 空の記録();
  if (!生 || typeof 生 !== "object") return out;
  const 数 = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  for (const k of CPU_LEVELS) {
    const s = 生.d && typeof 生.d === "object" ? 生.d[k] : null;
    if (!s || typeof s !== "object") continue;
    out.d[k].w = 数(s.w);
    out.d[k].l = 数(s.l);
    out.d[k].firstWinAt = typeof s.firstWinAt === "string" ? s.firstWinAt : null;
  }
  out.streak = 数(生.streak);
  out.bestStreak = 数(生.bestStreak);
  return out;
}

let 覚えている = null;

export function readCpuRecord() {
  if (覚えている) return 覚えている;
  let 生 = null;
  try {
    生 = JSON.parse(localStorage.getItem(KEY) || "null");
  } catch (e) {
    生 = null;
  }
  覚えている = 整える(生);
  return 覚えている;
}

function 書く(r) {
  覚えている = 整える(r);
  try {
    localStorage.setItem(KEY, JSON.stringify(覚えている));
  } catch (e) {
    /* 保存できなくてもそのセッションでは効く */
  }
  return 覚えている;
}

// 🔴 アカウントから来た記録を**合わせる**（上書きしない）。各数は大きい方・初勝利の日は早い方。
//   ⇒ 端末を替えても、どちらで積んだ分も失われない。
function 合わせる(来た) {
  const 今 = readCpuRecord();
  const 他 = 整える(来た);
  const out = 空の記録();
  for (const k of CPU_LEVELS) {
    out.d[k].w = Math.max(今.d[k].w, 他.d[k].w);
    out.d[k].l = Math.max(今.d[k].l, 他.d[k].l);
    const a = 今.d[k].firstWinAt;
    const b = 他.d[k].firstWinAt;
    out.d[k].firstWinAt = a && b ? (a < b ? a : b) : a || b || null;
  }
  out.streak = Math.max(今.streak, 他.streak);
  out.bestStreak = Math.max(今.bestStreak, 他.bestStreak);
  書く(out);
}

registerSyncedPref("cpuRecord", readCpuRecord, 合わせる);

// --- 読む口 -----------------------------------------------------------------------------
export function getCpuLevelStat(level) {
  const r = readCpuRecord();
  return r.d[level] ? { ...r.d[level] } : 空の段();
}
export function getCpuStreak() {
  const r = readCpuRecord();
  return { streak: r.streak, bestStreak: r.bestStreak };
}
export function getCpuTotals() {
  const r = readCpuRecord();
  let w = 0;
  let l = 0;
  for (const k of CPU_LEVELS) {
    w += r.d[k].w;
    l += r.d[k].l;
  }
  return { w, l };
}
// まだ一度も勝っていない、いちばん易しい強さ（「次の目標」に使う）。全部勝っていれば null。
export function getNextCpuTarget() {
  const r = readCpuRecord();
  for (const k of CPU_LEVELS) if (r.d[k].w === 0) return k;
  return null;
}

// --- 書く口 -----------------------------------------------------------------------------
// 1戦の結果を記録して、「この1戦で何が起きたか」を返す（終了パネルがそれを見せる）。
// 🔴 **初勝利は1回しか起きない**ので、判定はここで（記録を書く前に）1か所だけで行う。
//   呼ぶ側で数えると、パネルを開き直した時にまた「初勝利」が出る。
export function recordCpuResult(level, won) {
  if (!CPU_LEVELS.includes(level)) return null;
  const r = readCpuRecord();
  const 次 = 整える(r);
  const 段 = 次.d[level];
  const 初勝利 = !!won && 段.w === 0;
  if (won) {
    段.w += 1;
    if (!段.firstWinAt) 段.firstWinAt = 今日();
    次.streak += 1;
    if (次.streak > 次.bestStreak) 次.bestStreak = 次.streak;
  } else {
    段.l += 1;
    次.streak = 0; // 負けたら連勝は切れる
  }
  書く(次);
  return { level, won: !!won, 初勝利, w: 段.w, l: 段.l, streak: 次.streak, bestStreak: 次.bestStreak };
}

function 今日() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}
