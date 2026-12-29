// 【続き1231】対戦が重い端末に、「重い演出だけ減らす」を1回だけ勧める（ユーザー承認の5つの形）。
//
//  1. 対戦中に画面の滑らかさを少しずつ測り、カクつきが続いた時だけ重いと見なす（読み込み中の一瞬は数えない）。
//  2. 聞くのは、CPU戦なら自分の番の静かな時、オンラインなら対戦が終わってホームへ戻った時。
//  3. 勝手には切り替えない。答えはこの端末だけに覚える（device-light.js）。
//  4. 減らすのは重い物だけ。短い演出は残る。
//  5. 重かった時に動いていた演出の名前を、不具合報告の記録に残す（diag-heavy）。
// 🔴 測るのは5秒に1.2秒だけ。測るために描き続けて、端末を熱くしない。
import { logAction } from "./action-log.js";
import { isPseudoCpuIncludeSelf } from "./admin.js";
import { isBoardAnimationPlaying, isCenterBusyNow, isNoticeQueueBusy, registerBoardAnimationStart } from "./anim-gate.js";
import { isCpuBattleActive } from "./cpu-battle-state.js";
import { isDeviceLight, setDeviceLight } from "./device-light.js";
import { isAnyEffectProcessingBusy } from "./main.js";
import { isArrivalEffectDisabled, isContinuousGlowDisabled } from "./motion-prefs.js";
import { getSelfSeat, isSpectatingGame } from "./online.js";
import { getCurrentPhase, isSetupRevealActive, setSetupRevealActive } from "./phase-automation.js";
import { getState, isOnlineMode, setPriorityState } from "./state.js";
import { showConfirmModal, showNoticeModal } from "./ui-helpers.js";
import { t } from "./ui-text.js";
import { hasAnyoneWon } from "./victory.js";

const 鍵 = "so7-heavy-ask"; // "never" か、最後に「このまま」と答えた時刻
const また聞くまで = 14 * 24 * 60 * 60 * 1000;
const 測る長さ = 1200;
const 重い間隔 = 45; // 1コマの平均。省電力のスマホは30コマ/秒（33ms）で動くので、それより遅い時だけ
const 覚える回数 = 8;
const 重いと見なす回数 = 5;
const 慣らし = 20000; // 対戦が始まってすぐは、絵の読み込みで誰でも重い

let 始まり = 0;
let 測っている = false;
let 結果 = []; // { 重い, 番 }
let 聞きたい = false;
let 記録した数 = 0;
let 最後の記録 = 0;

const 対戦中 = () => !!getState().turnPlayer && !hasAnyoneWon() && !isSpectatingGame() && (isOnlineMode() || isCpuBattleActive()) && !isPseudoCpuIncludeSelf();
function 聞いてよいか() {
  if (isDeviceLight() || (isArrivalEffectDisabled() && isContinuousGlowDisabled())) return false; // もう軽くしてある
  try {
    const v = localStorage.getItem(鍵);
    return v !== "never" && !(Date.now() - Number(v || 0) < また聞くまで);
  } catch {
    return false; // 答えを覚えられない端末では、何度も聞くことになるので聞かない
  }
}

// いま動いている演出の名前（多い順）と、描いている面
function 動いている物() {
  const 数 = new Map();
  try {
    for (const a of document.getAnimations()) {
      if (a.playState !== "running") continue;
      const e = a.effect?.target;
      const 名 = (a.animationName || "動き") + "@" + (e?.id ? "#" + e.id : String(e?.className?.baseVal ?? e?.className ?? "").split(" ")[0]);
      数.set(名, (数.get(名) || 0) + 1);
    }
  } catch {
    /* 名前が取れなくても、重かったことは残す */
  }
  return {
    anims: [...数].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, c]) => n + "x" + c),
    canvas: [...document.querySelectorAll("canvas")].map((c) => (c.id || c.className || "canvas") + ":" + c.width + "x" + c.height).slice(0, 8),
  };
}

function 測る() {
  if (測っている || document.hidden || !対戦中()) return;
  if (Date.now() - 始まり < 慣らし) return;
  測っている = true;
  const 頭 = performance.now();
  let 前 = 頭;
  let 最悪 = 0;
  let コマ = -1; // 1コマ目は間隔が測れない
  const 終える = () => {
    測っている = false;
    if (document.hidden || !対戦中() || コマ < 1) return;
    const 平均 = (前 - 頭) / コマ;
    const 重い = 平均 >= 重い間隔;
    const 番 = getState().turnNumber;
    結果 = [...結果, { 重い, 番 }].slice(-覚える回数);
    if (!重い) return;
    if (記録した数 < 12 && Date.now() - 最後の記録 > 10000) {
      記録した数++;
      最後の記録 = Date.now();
      logAction("diag-heavy", { avgMs: Math.round(平均), worstMs: Math.round(最悪), turn: 番, phase: getCurrentPhase(), light: isDeviceLight(), ...動いている物() });
    }
    const 重かった = 結果.filter((r) => r.重い);
    if (重かった.length >= 重いと見なす回数 && new Set(重かった.map((r) => r.番)).size >= 2) 聞きたい = true;
  };
  const 刻む = (今) => {
    if (document.hidden) return 終える();
    if (コマ >= 0) 最悪 = Math.max(最悪, 今 - 前);
    前 = 今;
    コマ++;
    if (今 - 頭 < 測る長さ) requestAnimationFrame(刻む);
    else 終える();
  };
  requestAnimationFrame(刻む);
}

async function 聞く(止める) {
  聞きたい = false;
  結果 = [];
  const 開いた = Date.now();
  if (止める) setSetupRevealActive(true); // 読んでいる間は、番の進行と時計を止める
  let 二度と = false;
  let 軽く = false;
  try {
    軽く = await showConfirmModal(t("heavy.body"), {
      見出し: t("heavy.title"),
      はい: t("heavy.yes"),
      いいえ: t("heavy.no"),
      主役: true,
      覆いで閉じない: true,
      もう1つ: { 文: t("heavy.never"), 押した: () => { 二度と = true; } },
    });
  } finally {
    if (止める) {
      const 期限 = getState().priorityDeadline;
      if (typeof 期限 === "number") setPriorityState({ deadline: 期限 + (Date.now() - 開いた) });
      setSetupRevealActive(false);
    }
  }
  try {
    localStorage.setItem(鍵, 二度と ? "never" : String(Date.now()));
  } catch {
    /* 覚えられなくても、いまの答えは効く */
  }
  logAction("diag-heavy-answer", { light: 軽く, never: 二度と });
  if (軽く) {
    setDeviceLight(true);
    if (!止める) showNoticeModal(t("heavy.done"));
  }
}

const 静か = () => !isBoardAnimationPlaying() && !isNoticeQueueBusy() && !isCenterBusyNow() && !isAnyEffectProcessingBusy() && !isSetupRevealActive();
const 窓が出ている = () => [...document.querySelectorAll(".so7-modal-backdrop, #eidos-coach")].some((e) => e.getClientRects().length > 0);

function 見る() {
  const 今 = 対戦中();
  if (!今) 始まり = 0;
  else if (!始まり) {
    始まり = Date.now();
    結果 = [];
    記録した数 = 0;
  }
  if (!聞きたい || document.hidden || 窓が出ている()) return;
  if (!聞いてよいか()) {
    聞きたい = false;
    return;
  }
  if (今) {
    // CPU戦だけ、自分の番の静かな時に聞く（ロックの段は、札が無いと一瞬で飛ぶので待たない）。オンラインは相手を待たせるので、終わってから
    if (isOnlineMode() || getState().turnPlayer !== getSelfSeat() || !getCurrentPhase() || !静か()) return;
    void 聞く(true);
  } else {
    const ホーム = document.getElementById("home-screen");
    if (ホーム && ホーム.getClientRects().length > 0) void 聞く(false);
  }
}

export function initHeavyWatch() {
  setInterval(測る, 5000);
  setInterval(見る, 700);
  registerBoardAnimationStart(測る); // 演出の始まりは、いちばん重くなりやすい
}
/** 点検の道具（check-hidden-windows）が窓を開くための口。 */
export function openHeavyPreview() {
  void 聞く(false);
}
