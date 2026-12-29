// 【続き1231】途中の対戦の控え（ユーザー要望「落ちた時の場面に戻れるように」）。
//
// - CPU戦: フェイズが始まるたびに、盤と「盤の外で覚えている物」を端末へ1件だけ控える。戻る先は、そのフェイズの頭。
//   🔴 効果の途中では控えない。フェイズの頭は、演出・お知らせ・効果が全部片づいた後にだけ来る（phase-automation.js）
//      ので、そこなら盤だけで続きを始められる。
// - オンライン: 盤はサーバーに在るので、どの対戦に居たか（番号）だけを控える。
// - 決着した時・自分で抜けた時は消す。戻すのは match-resume.js（聞く窓）と cpu-battle.js（盤を起こす）。
// ⚠ 盤の外で覚える物を増やしたら、下の「集める」と「戻す」の両方に足す（忘れると、戻った後だけ決まりが緩む）。
import { getState, isOnlineMode, subscribe } from "./state.js";
import {
  getActiveCpuDifficulty,
  getCurrentCpuRank,
  getEidosStoryStage,
  getSeatLoadout,
  isCpuBattleActive,
  isEidosStoryPractice,
} from "./cpu-battle-state.js";
import { getPlayerName, getRawPlayerAvatar } from "./player-identity.js";
import { exportEffectMemory, importEffectMemory } from "./card-effect-engine.js";
import { exportMatchStats, importMatchStats } from "./match-stats-tracker.js";
import { exportDeckList, importDeckList } from "./cards-data.js";
import { getCardSet } from "./card-set.js";
import { getCurrentGameId, isSpectatingGame } from "./online.js";
import { hasAnyoneWon } from "./victory.js";
import { isPseudoCpuIncludeSelf } from "./admin.js";
import { isTutorialBattleActive } from "./tutorial-battle.js";

const KEY = "so7-match-save-v1";
const 使える期間 = 24 * 60 * 60 * 1000;
const 席 = ["A", "B", "C", "D"];

let 捨てる札 = null; // { export, import } … ターンの終わりに捨てる札の覚え書き（main.js が渡す）
export function registerTurnEndDiscardMemory(h) {
  捨てる札 = h;
}

let この対戦を控えた = false; // 起動した直後の空の盤で、前の控えを消さないため
let 起こしている最中 = false;
export const isResumingMatch = () => 起こしている最中;
export function setResumingMatch(v) {
  起こしている最中 = v;
}

function 書く(rec) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, t: Date.now(), ...rec }));
    この対戦を控えた = true;
  } catch {
    /* 控えが取れなくても、対戦は続ける */
  }
}
export function clearSavedMatch() {
  この対戦を控えた = false;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 消せなくても、古くなれば使わない */
  }
}
export function readSavedMatch() {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || "null");
    if (r?.v !== 1 || !(Date.now() - r.t < 使える期間)) return null;
    if (r.kind === "online") return r.gameId ? r : null;
    return r.state?.turnPlayer && r.state.tokens?.length ? r : null;
  } catch {
    return null;
  }
}

/** フェイズが始まった時に呼ばれる（main.js が phase-automation へつなぐ）。 */
export function saveCpuMatch(phase, player) {
  if (!isCpuBattleActive() || isOnlineMode() || isTutorialBattleActive() || isPseudoCpuIncludeSelf() || hasAnyoneWon()) return;
  const s = getState();
  if (!s.turnPlayer) return;
  書く({
    kind: "cpu",
    state: {
      ...s,
      // 時計は、戻った時に新しく測り直す（控えた時刻のままだと、戻った瞬間に時間切れになる）
      priorityPlayer: null,
      priorityDeadline: null,
      priorityPhase: null,
      // ロックフェイズは「再開した時の既定」なので書かない（phase-automation.js の決まり）
      turnPhase: phase === "lock" ? null : { player, phase, turnNumber: s.turnNumber, moveActionTaken: false },
    },
    人: Object.fromEntries(席.slice(1).map((x) => [x, { name: getPlayerName(x), avatar: getRawPlayerAvatar(x) }])),
    装い: Object.fromEntries(席.map((x) => [x, getSeatLoadout(x)]).filter(([, v]) => v)),
    段: getCurrentCpuRank(),
    強さ: getActiveCpuDifficulty(),
    物語: getEidosStoryStage() ? { stage: getEidosStoryStage(), practice: isEidosStoryPractice() } : null,
    版: getCardSet(),
    山札: exportDeckList(),
    効果: exportEffectMemory(),
    捨てる札: 捨てる札?.export() ?? [],
    記録: exportMatchStats(),
  });
}
/** 盤の外で覚えていた物を戻す（盤を起こす直前に呼ぶ）。 */
export function restoreMatchMemory(rec) {
  importDeckList(rec.山札);
  importEffectMemory(rec.効果);
  捨てる札?.import(rec.捨てる札);
  importMatchStats(rec.記録);
}

let 控えた番 = null;
subscribe((s) => {
  if (!s.turnPlayer) {
    if (この対戦を控えた && !起こしている最中) clearSavedMatch(); // 自分で抜けた・片づけた
    控えた番 = null;
    return;
  }
  if (isOnlineMode() && !isSpectatingGame() && getCurrentGameId()) {
    const 番 = getCurrentGameId() + ":" + s.turnNumber;
    if (番 !== 控えた番) {
      控えた番 = 番;
      書く({ kind: "online", gameId: getCurrentGameId(), turn: s.turnNumber });
    }
  }
  // 決着は、ほかの見張りがこの状態を見終わってから分かる
  if (この対戦を控えた) queueMicrotask(() => { if (hasAnyoneWon()) clearSavedMatch(); });
});
