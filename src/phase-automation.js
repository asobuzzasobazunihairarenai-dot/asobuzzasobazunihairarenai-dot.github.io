// フェイズ自動進行（試作）。ユーザー要望「効果自動処理がオンの時はフェイズも自動で
// 流れるようにしよう」への対応。docs/rulebook.mdの3フェイズ構造
// （ロックフェイズ→ハンドフェイズ→ムーブフェイズ→ターン終了）に沿って、
// 「今どのフェイズか」を持ち、各フェイズで実際に何かが起きた（ロックした/手札効果を
// 使い切った/移動できるものが無くなった）ことを検知して次のフェイズへ自動で進める。
//
// card-effect-engine.js（カード効果DSLの実行）と同じ立ち位置: isAutoProcessingEnabled()が
// ONの間だけ、かつ「自分の手番」の間だけ動く（他プレイヤーの画面・OFF時は完全に無関係、
// 従来の自己管理プレイを一切妨げない）。フェイズ状態自体もセッション限りで、アカウントには
// 保存しない。
//
// main.js側の状態変更関数（render・findTopCardAt等）は、他のモジュールと同じ
// 「register helper」注入パターンで main.js から渡してもらう（循環import回避）。

import { noteNormalMove } from "./normal-move-mark.js"; // 【続き788】通常の移動をしたかの印（葉）
import { isArrivalBusyNow } from "./arrival-busy-mark.js"; // 【#892・続き909】到達処理中はスキップを出さない
import { getState, isOnlineMode, drawFromPile, flipToken, nextTurn, setPriorityState, setTurnPhase } from "./state.js";
import { getSelfSeat, getCurrentGameId, fetchAndHydrate, getSyncedTimerConfig, broadcastPhaseChange, onPhaseChangeEvents, isSpectatingGame, drawFromMyDeck } from "./online.js";
import { markSelfHandled } from "./self-handled-tokens.js";
import {
  isAutoProcessingEnabled,
  getMoveCandidates,
  isMovementBoostActiveThisTurn,
  isMovementBoostAtOnceThisTurn, // 🔴【#714】「一気に」の方かどうか
  isMovementDisabledThisTurn,
  // 0th拡張（やり直しのカギ）: 「その相手はこのターンにロックできない。」
  isLockDisabledThisTurn,
  isHandEffectReactiveOnly,
  hasHandEffectData,
  canUseHandEffect,
  isHandEffectDisabledThisTurn, // 🔴【#785・続き811】封じられた公開札しか無いなら抑止しない
} from "./card-effect-engine.js";
import { t } from "./ui-text.js"; // UI英語化フェーズ11
import { onLangChange } from "./i18n.js"; // 【B-2】上端の1行を言語切替で貼り直す
import { runGateInvasionsIfNeeded } from "./gate-invasion.js";
import { onEffectDelegationChange, getWaitingOnPlayer, getInterruptHoldPlayer } from "./effect-delegation.js"; // 続き626・830・831
import { isGateInvasionQueueActive, registerOnGateInvasionQueueDrained } from "./gate-invasion-modal.js";
import { playSound } from "./sound.js";
import { announceHandPickups } from "./hand-announcer.js";
import { getPlayerName } from "./player-identity.js";
// 🔴【続き791】`SEAT_TO_SIDE` を足した。続き789 で にじいろの呪い★ の
//   `isSlotOccupiedOnlyByRainbowCurse`（🔴 続き1079 で lock-guard-cost.js へ移した）が
//   これを使っているのに **import していなかった**
//   ＝ ロックの可否を見るたびに ReferenceError（実測で1回の対局に 1174件）。
//   ⚠ 静的な検査（check-missing-import）は**ALL_CAPS の定数をまだ見ていない**ので
//     素通りした（続き788 の申し送りに書いたとおりの穴が、そのまま実害になった）。
import { SIDE_TO_SEAT, SEAT_TO_SIDE, COLORS, SEAT_ORDER } from "./board-layout.js";
import { getCardDefinition } from "./cards-data.js";
// 🔴【続き1079】烙印・呪いの関所（コスト）。**効果のロック側（card-effect-engine.js）も
//   同じこの葉を見る**ので、条件を直す時はこの葉だけを直せばよい。
import { getLockGuardBlockReason, hasContractBrandInSlot, canPayContractBrandLockCost, isSlotOccupiedOnlyByLockGuards } from "./lock-guard-cost.js";
import { hasAnyoneWon } from "./victory.js";
import { isPseudoCpuModeEnabled as isPseudoCpuModeEnabledLocal, isPseudoCpuIncludeSelf, getPseudoCpuDeadlineMs } from "./admin.js";
import { logAction } from "./action-log.js";
import { isAutoPhaseSkipEnabled, onAutoPhaseSkipChange } from "./auto-phase-skip-setting.js";
import { isCpuBattleActive } from "./cpu-battle-state.js";
// 【#266】盤面の演出・中央のお知らせが出ている間はフェイズを進めない（下記 reconcile 参照）。
import { isBoardAnimationPlaying, isNoticeQueueBusy, isPhaseAnnounceVisible, describeCenterBlocker, isCenterBusyNow, waitForNoticeSlot } from "./anim-gate.js";

// フェイズ自動進行が「今どの席を対象に動くか」。通常は自分の席（getSelfSeat）。ただしローカルの
// CPU戦では、自分(A)だけでなくCPU(C)の番も自動で流したいので、その時だけ「今のターン
// プレイヤー」を対象にする（オンラインは各クライアントが自分の席だけを動かすので対象外）。
// main.js の performPriorityTimeoutAutoAction 側にも同じ考え方の getAutoDriveSeat がある。
function getAutoDriveSeat() {
  if (isCpuBattleActive() && !isOnlineMode()) return getState().turnPlayer || getSelfSeat();
  return getSelfSeat();
}

// ユーザー報告（続き99）「疑似CPUモードの時、回復すると基本時間が15秒とかまで行って
// しまう」。turn-timer.jsのisPseudoCpuTargetと全く同じ判定だが、循環import
// （turn-timer.js→main.js→phase-automation.js）を避けるためturn-timer.js側の
// 関数は呼べず、ここに同じロジックを複製する（ensureSkipButtonの15秒回復と同じ
// 「turn-timer.js側の関数は呼べないので直接setPriorityStateする」既存パターンの延長）。
// 続き101: 「有効化」自体もturnEnabled等と同じくオンライン中は対局開始時の同期値を
// 優先するようになったため、ここもturn-timer.jsのisPseudoCpuModeActiveと同じ
// 判定に揃える。
// 疑似CPUの基本時間はオプションで可変（admin.jsのgetPseudoCpuDeadlineMs、既定1000ms）。
function isPseudoCpuModeActive() {
  const synced = isOnlineMode() && getSyncedTimerConfig();
  return synced ? !!synced.pseudoCpuModeEnabled : isPseudoCpuModeEnabledLocal();
}
function isPseudoCpuTarget(seat) {
  if (!isPseudoCpuModeActive()) return false;
  return isPseudoCpuIncludeSelf() || seat !== getSelfSeat();
}

// マイデッキ戦（マイデッキ戦.txt）: この席が「ロックする代わりにマイデッキから引く」を
// まだできるか。オンライン（マスクされた "myDeck-<seat>" パイルが枚数を公開）でも、ローカルの
// 本気エイドス戦（state.jsのSETUP_MY_DECK_MODEで実配列を持つ）でも、同じく残枚数>0で判定できる。
// main.jsのCPU（ロック不可の時にマイデッキから引く）からも使うためexportした。
// 【#286/#288】マイデッキから引くのは「ロックする代わり」なので、1回のロックフェイズに1回だけ。
// 以前はこれを「引いたら advancePhase() でフェイズが終わるから2回目は押せない」ことだけで
// 担保していた。ところが #266/#267 でフェイズの切り替えが（演出・お知らせが終わるまで）
// 待つようになったため、その数秒の窓で**連打すると山が尽きるまで引けて**しまい、
// **ロックした直後（ロック演出中）にも引けて**しまった。続き427（#272の二重ロック）と
// 同じ形なので、同じ直し方をする——「もう引いたか」という事実そのものを持って判定する。
let myDeckDrawnThisPhase = false;
export function hasDrawnMyDeckThisPhase() {
  return myDeckDrawnThisPhase;
}
// CPUの自動ドロー（main.js）からも印を付けてもらう。
export function noteMyDeckDrawThisPhase() {
  myDeckDrawnThisPhase = true;
}

// 【報告#320】「ロックする札を選んだ後も、マイデッキボタンが少しだけ残る」。
// ボタンを隠す条件は hasPlacedNewLockThisPhase（＝実際にロックエリアへ札が動いたか）だが、
// オンラインではサーバーへの往復のぶん、押してから真になるまでに数百ms〜数秒かかる。
// その窓でボタンが残って見えていた（押せてしまう窓は #288 で別途塞いである）。
// **送信している最中かどうか**という事実で隠す（main.js の performLockPhaseClick が印を付ける）。
let lockSubmitInFlight = false;
export function noteLockSubmitInFlight(v) {
  lockSubmitInFlight = !!v;
}

export function canDrawFromMyDeck(seat) {
  const s = getState();
  return !!s.myDeckMode && (s.piles?.[`myDeck-${seat}`] || []).length > 0;
}

let renderHelper = null;
let findTopCardAtHelper = null;
// ユーザー要望2026-08-16「フェイズの移行でも回復するようにしたい」。turn-timer.jsの
// notifyPlayerDecision（applyActionRecoveryを優先権保持者本人に適用）を注入してもらい、
// 実際にフェイズが開始した時に1回呼ぶ（循環import回避のため直接importせず注入）。
let notifyPlayerDecisionHelper = null;
// 【#316】「動けないので山札から隣に1枚置いた」ことを画面で知らせる関数（main.jsから注入）。
let announceMoveFallbackHelper = null;
// 🔴【#512 #513・続き751】「ターン終了時に捨てる」の予約を流す関数（main.js から注入）。
//   緑のキューブ ヴァーディアンの「２枚ドローして公開する。ターン終了時、それらを捨てる。」は
//   main.js の pendingTurnEndDiscards に予約されるが、**流しているのは2か所だけ**だった
//   （ターン終了ボタン／効果でターンを終える endTurnForEffect）。
//   ここ＝**ムーブの救済でターンが終わる道**からは流していなかったので、公開ドローの2枚が
//   手札に残った（報告「ヴァーディアンで引いたカードが捨てられずに手札に残存してます」）。
// ⚠ 直接 import はできない（phase-automation → main の循環）ので、他と同じ注入の形にする。
let flushTurnEndDiscardsHelper = null;
export function registerPhaseAutomationHelpers({ render, findTopCardAt, pickLocation, notifyPlayerDecision, announceMoveFallback, flushTurnEndDiscards }) {
  renderHelper = render;
  findTopCardAtHelper = findTopCardAt;
  pickLocationHelper = pickLocation;
  notifyPlayerDecisionHelper = notifyPlayerDecision;
  announceMoveFallbackHelper = announceMoveFallback;
  flushTurnEndDiscardsHelper = flushTurnEndDiscards;
}
// ムーブフェイズの救済（移動先も接触相手も無い時、山札から隣へ1枚置く）で、プレイヤーに
// 置き先マスを選ばせるためのピッカー（main.jsのrequestCellChoiceForEffectを注入）。
let pickLocationHelper = null;
// 救済ピック中の二重発火防止（reconcileMovePhaseは何度も呼ばれるため）。
let awaitingFallbackPick = false;
// 🔴【#1091・続き1181】いま有効な「置き先選び」の番号。時間切れの自動処理が先に置いたら進めて、
//   まだ開いていない選びを無かったことにする（残ると、押した時にもう一度ターンが終わる）。
let fallbackPickRun = 0;

// ⚠ **同じ名前の PHASES が phase-guide.js にもあるが、別物。**
//   こちら: フェイズidの**文字列**の配列（順番＝進む順）。
//   あちら: 案内板のボタンを作るための**オブジェクト**の配列（{ id, icon, labelKey, ... }）。
//   🔴 取り違えると `phase-guide-${p}-button` が `[object Object]` になって黙って外れる。
//   （2026-11-10 に実際に読み違えて、動いているコードを直しかけた。）
export const PHASES = ["lock", "hand", "move"];
const PHASE_LABEL = { lock: "LOCK", hand: "HAND", move: "MOVE" };
// UI英語化フェーズ11: 定数にすると読み込み時の言語で固定されるので、使う時に解決する。
function phaseKatakana(phase) {
  return t(phase === "lock" ? "phaseautomation.L95" : phase === "hand" ? "phaseautomation.L95_2" : "phaseautomation.L95_3");
}

// ユーザー要望「今相手が何のフェイズかをフェイズ案内板でわかるようにしたい」。
// 自分のフェイズ（currentPhase）は自分の手番の間しか動かない（reconcilePhaseAutomationの
// shouldBeActive参照）ため、他プレイヤーの手番中は案内板に何も光らない。手番プレイヤーが
// 自分のフェイズが変わるたびにonline.jsのbroadcastPhaseChangeで{player, phase}を全員へ
// 中継し、受け取った側は「その人が今の手番プレイヤーなら」案内板をそのフェイズで光らせる。
// remotePhaseは直近に受け取った他プレイヤーのフェイズ（1手番に1人しか手番は無いので
// 単一の{player, phase}で足りる。phase=nullなら消灯）。
let remotePhase = null;
function broadcastMyPhase() {
  if (isOnlineMode()) broadcastPhaseChange({ player: getSelfSeat(), phase: currentPhase });
}
// 案内板・ターン表示に実際に反映すべきフェイズ（自分の手番なら自分のcurrentPhase、相手の
// 手番なら中継で受け取ったremotePhase）。
function getDisplayedPhase() {
  const st = getState();
  const turnPlayer = st.turnPlayer;
  if (!turnPlayer) return null;
  if (turnPlayer === getSelfSeat() && !isSpectatingGame()) return currentPhase;
  if (remotePhase && remotePhase.player === turnPlayer) return remotePhase.phase;
  // 🔴🔴【#967・続き999】**中継は一度きりなので、再読み込みした後は何も残っていない。**
  //   報告「落ちて戻ってきたら右下のフェイズ進行のハイライトが出ない」。
  //   自分の手番で戻ってきた時は上の `currentPhase` が #167 の復元で埋まるが、
  //   **相手の手番で戻ってきた時は `remotePhase` が null** で、相手が次にフェイズを
  //   変えるまで（長いと1ターン丸ごと）案内板が無言になる。
  //   ⇒ 同じ内容が**共有ステートにも在る**（`state.turnPhase`＝手番の人が自分で
  //     書いている記録。#167 で入れた物）。中継が無い時だけ、そちらで補う。
  //   ⚠ 生きている中継の方を優先する（上の行）＝こちらは**戻ってきた直後の穴埋め**。
  //   ⚠ `remotePhase.phase` が null（相手のフェイズが終わった合図）の時は**補わない**
  //     ——上の行で null を返して消灯するのが正しい。
  //   ⚠ ロックフェイズは**記録されない**（persistTurnPhase の注＝再開時の既定なので
  //     書かない）。だから補えるのは hand / move だけ。**無い時に「ロックだろう」と
  //     決めつけない**——相手が古い版・記録に失敗した時に嘘の案内を出すことになる。
  //   ⚠ ターン番号が食い違う記録は使わない（前のターンの残り）。
  const rec = st.turnPhase;
  if (rec && rec.player === turnPlayer && (rec.turnNumber == null || st.turnNumber == null || rec.turnNumber === st.turnNumber)) {
    return rec.phase ?? null;
  }
  return null;
}
// 登録はモジュール評価が全て終わってから行う（queueMicrotask）。不具合2026-08-08「更新したら
// 画面真っ黒」の原因: online.js↔（admin.js→main.js経由の）循環importで、online.jsの評価が
// 終わる前にこのトップレベル呼び出しが走ると online.js の `phaseChangeEventListeners`(let)が
// TDZで「Cannot access ... before initialization」を投げ、アプリ全体が起動時にクラッシュしていた。
// マイクロタスクへ遅らせれば、同期的なモジュール評価が全て完了した後（online.js初期化済み）に
// 登録されるため、import順に依存せず安全（フェイズ中継の受信はゲーム開始後なので遅延は無害）。
queueMicrotask(() => {
  onPhaseChangeEvents((payload) => {
    if (!payload || payload.player === getSelfSeat()) return; // 自分の中継は無視（自分はcurrentPhaseで表示）
    remotePhase = payload.phase ? { player: payload.player, phase: payload.phase } : null;
    updatePhaseGuideGlow();
    // ユーザーの勘（2026-09-05）「最近直したスキップボタンの表示/非表示あたりが怪しい」。
  // 確かにここは **フェイズ自動進行の一番最初** に呼ばれるので、この中で例外が出ると
  // それ以降（フェイズの開始・移動ハイライト・自動ターン終了）が丸ごと走らず、
  // 「持ち時間が切れているのに誰も動けない」停止になる。ボタンの見せ隠しは進行とは
  // 無関係なので、失敗しても進行だけは続けるようにし、例外が出たこと自体は記録する。
  try {
    updateSkipButtonVisibility();
  } catch (err) {
    console.error("updateSkipButtonVisibility failed", err);
    logAction("diag-skip-button-error", { message: String(err?.message ?? err) });
  }
  });
});

// 【続き626】委任の始まり／終わりで右下の表示を描き直す。
// 🔴 これが無いと、委任の間に render() が走らない経路（ローカルのCPU戦など）で
// 表示が変わらない＝直したのに出ない、になる。
// ⚠ import 順に依存しないよう、anim-gate の登録と同じく queueMicrotask で遅らせる
// （続き573 の TDZ と同じ事故を避ける）。
queueMicrotask(() => {
  onEffectDelegationChange(() => {
    try {
      updateSkipButtonVisibility();
    } catch (err) {
      console.error("delegation status update failed", err);
    }
  });
});

let currentPhase = null; // null | "lock" | "hand" | "move"
// 🔴【続き1097】このフェイズが**どのターンのもの**か。下の「前のターンの残骸を片付ける」で使う。
let phaseTurnNumber = null;

// --- #167: フェイズを共有ステートに残し、再読み込みしても続きから再開する --------------
// オンラインで対局中にブラウザを更新すると、currentPhase はただのモジュール変数なので
// null に戻り、必ずロックフェイズから再開していた＝そのターン2枚目のロックができてしまう
// （ムーブフェイズで更新すれば、もう一度移動もできてしまう）。端末保存(localStorage)では
// 「同じアカウントで別の端末から入り直す」と結局リセットできるため、共有ステート
// （state.turnPhase、SET_TURN_PHASE）に持たせて端末に依存しない形にする。
//
// 書き込みはサーバーへのアクション1回なので、必要な時だけに絞る:
//  - ロックフェイズは「再開時の既定」なので記録しない
//  - hand / move に入った時と、ムーブフェイズで行動した時（もう動けない、を残す）だけ
// 記録するのは自分の席のフェイズだけ（ローカルCPU戦は他席も駆動するので対象外）。
function shouldPersistPhase(player) {
  return isOnlineMode() && player === getSelfSeat() && getState().turnPlayer === player;
}
function persistTurnPhase(player, phase, moveActionTakenFlag = false) {
  if (!shouldPersistPhase(player)) return;
  const st = getState();
  const prev = st.turnPhase;
  // 同じ内容なら書かない（render毎に呼ばれても無駄なアクションを飛ばさない）。
  if (
    prev &&
    prev.player === player &&
    prev.phase === phase &&
    prev.turnNumber === st.turnNumber &&
    !!prev.moveActionTaken === !!moveActionTakenFlag
  ) {
    return;
  }
  // 記録に失敗しても対局は続けられる（再読み込みした時に復元できないだけ）ので、
  // 送信の成否は待たず、失敗しても握りつぶす（fire-and-forget）。
  try {
    Promise.resolve(setTurnPhase(player, phase, st.turnNumber ?? null, moveActionTakenFlag)).catch((e) =>
      console.warn("[so7] SET_TURN_PHASE failed", e)
    );
  } catch (e) {
    console.warn("[so7] SET_TURN_PHASE failed", e);
  }
}
// 再読み込み後などで currentPhase が null の時、共有ステートに自分の今のターンの記録が
// あれば、そのフェイズから再開する。無ければ従来通り null を返す（＝ロックから開始）。
function restorableTurnPhase(player) {
  const st = getState();
  const rec = st.turnPhase;
  if (!rec || rec.player !== player || rec === 起こした記録) return null;
  if (st.turnPlayer !== player) return null;
  if (rec.turnNumber != null && st.turnNumber != null && rec.turnNumber !== st.turnNumber) return null;
  if (rec.phase !== "hand" && rec.phase !== "move") return null;
  return rec;
}

// 【続き1231】フェイズが始まった瞬間を知らせる先（match-save.js が、途中の対戦の控えを取る）。
let onPhaseStart = null;
export function registerPhaseStartHook(fn) {
  onPhaseStart = fn;
}
let 起こした記録 = null; // 控えから戻ったCPU戦で、一度使った記録（同じ番の終わりに、もう一度そのフェイズへ戻さない）

// currentPhaseが「どの席のフェイズか」。通常プレイでは常に自分の席だが、ローカルCPU戦では
// A/C両方の席を順に駆動するため、ターンが変わったのに前のターンのcurrentPhaseが残って
// しまうと即ターン終了ループになる（不具合#19）。ターン境界でこれを見てリセットする。
let phaseOwner = null;
// ロックフェイズ開始時点で自分がロック済みのカードid集合。以前は「ロック枚数」だけを
// 覚えて『枚数が増えたら次のフェイズへ』としていたが、ゴメンナサイで最後のロックを
// 妨害されたケース（相手が7色目をロック＝1枚増、と同時に既存ロック1枚を奪われ＝1枚減で
// 差し引きゼロ）で枚数が変わらず、攻撃側がロックフェイズから進めなくなっていた
// （ユーザー報告「相手はロックフェイズからハンドフェイズに移行しませんでした」）。
// 「開始時に無かった新しいロックidが1枚でも増えたか」で判定すれば、同時に別の1枚が
// 奪われても新しくロックした事実を取りこぼさない。
let lockedIdsAtPhaseStart = new Set();
// 黒の契約の烙印の★(a)「ロックしないなら1枚ドローしてもよい」用（ユーザー要望2026-08-09）。
// lock→hand遷移で「このロックフェイズに新規ロックが無かった」時に呼ぶ、main.js側の任意ドロー
// モーダル。循環参照を避けるためmain.jsから注入する（他のregisterXHelpersと同じ方式）。
let contractBrandOnLockPhaseEnded = null;
export function registerContractBrandHandler(onLockPhaseEndedWithoutLock) {
  contractBrandOnLockPhaseEnded = onLockPhaseEndedWithoutLock;
}
// マイデッキから引いた時のお知らせ（行動ログ＋中央モーダル）をmain.jsから注入してもらう
// （ユーザー要望2026-08-15。main.jsのannounceMyDeckDrawを直接importすると循環になるため）。
let myDeckDrawAnnouncer = null;
export function registerMyDeckDrawAnnouncer(fn) {
  myDeckDrawAnnouncer = fn;
}
function getLockedTokenIds(player) {
  return new Set(
    getState()
      .tokens.filter((t) => t.kind === "card" && t.location.zone === "lock" && SIDE_TO_SEAT[t.location.side] === player)
      .map((t) => t.id)
  );
}
let performingFallback = false; // ムーブフェイズの自動処理（カード設置＋ターン終了）の二重発火防止
let handEffectBusy = false; // 手札効果の解決中（コスト選択待ち等）はフェイズを進めない
// ユーザー報告「ムーブフェイズでの移動後、移動したにもかかわらずまた隣のマスに
// ハイライトが表示される」。「移動」か「接触」のどちらか一方を必ず1回だけ行う
// ルールのため、このフェイズで既に行動したら（クリック実行時にmarkPhaseMoveActionTaken
// を呼んでもらう）、以後は再計算・再ハイライトも救済フォールバックも一切行わない
// （手動で「ターン終了」ボタンを押すのを待つだけの状態になる）。
let moveActionTaken = false;
// 🔴【#722・2026-11-19】「一気に」でない移動は**1マスずつ**。ユーザー裁定
//   「貧民の行進の手札効果は一気に移動ではないので1マスずつ移動します」。
//   ⇒ ムーブフェイズで **2回に分けて** 1マスずつ動く（途中のマスに止まるので、
//     そこが表向きなら到達効果が起きる）。「一気に」（紫のキューブ ディメンション等）は今までどおり1回。
//   ⚠ 「移動先のカードはオープンしない」はどちらの一歩にも掛かる（既存の仕組みがそのまま効く）。
let moveStepsUsed = 0; // このムーブフェイズで何歩動いたか
// このターン、ムーブフェイズで歩ける歩数。
// ⚠ 手札効果はムーブフェイズより前（ハンドフェイズ）で使うので、ここで読めば立っている。
//   それでも**毎回読む**（フェイズの頭で控えると、後から掛かった時に取りこぼす）。
function 歩ける歩数(player) {
  if (!player) return 1;
  if (!isMovementBoostActiveThisTurn(player)) return 1;
  return isMovementBoostAtOnceThisTurn(player) ? 1 : 2; // 一気に＝1回で2マス先へ／歩き＝2回
}
// 残りの歩数（0 なら、この移動はもう終わり）。
export function getRemainingMoveSteps(player) {
  return Math.max(0, 歩ける歩数(player) - moveStepsUsed);
}

export function getCurrentPhase() {
  return currentPhase;
}
// 🔴【#1117・続き1220】次のフェイズが予約されていたら、もうハンドフェイズではない。
//   「このフェイズを終了する」の後、お知らせを待つ約2秒の間に次のカードを使えてしまい、使った効果
//   （ファーストカード）が効かないままムーブフェイズへ移っていた。CPU は #284 で同じ形を直してある。
export function isHandPhaseActive() {
  return currentPhase === "hand" && !isHandPhaseEnding();
}
export function isHandPhaseEnding() {
  return currentPhase === "hand" && !!pendingEnterPhase && pendingEnterPhase.phase !== "hand";
}
// 停止の調査用（2026-09-05）。「持ち時間が切れているのに誰も動かない」時、フェイズ側の
// どの内部状態が原因なのかを推測せずに読めるようにする（ユーザー提案「怪しいものについて
// ログ出力を足す方がよくないでしょうか」）。値を読むだけで副作用は無い。
export function getPhaseDebugInfo() {
  return {
    currentPhase,
    phaseOwner,
    phaseTurnNumber,
    moveActionTaken,
    handEffectBusy,
    awaitingFallbackPick,
    performingFallback,
  };
}

// 【#272/#273】このロックフェイズで、もう1枚ロックし終えているか。
// ユーザー報告「なぜCPUはT3で二回ロックした？？？」。ロックは1フェイズに1枚だけだが、その
// 「1枚だけ」は今まで**ロックした直後にフェイズがハンドへ進むこと**だけで担保されていた。
// #266/#267 でフェイズの切り替えを「演出とお知らせが終わるまで待つ」ようにしたため、ロックして
// から次のフェイズへ進むまでに3〜4秒の窓ができ、その間に疑似CPUの自動ロックがもう一度走って
// 2枚目をロックしていた（人間がその窓で2回タップしても同じことが起きる）。フェイズが進んだか
// どうかに頼らず、**このフェイズで新しくロックしたか**そのもので判定する。
export function hasPlacedNewLockThisPhase(player) {
  if (currentPhase !== "lock" || phaseOwner !== player) return false;
  for (const id of getLockedTokenIds(player)) {
    if (!lockedIdsAtPhaseStart.has(id)) return true;
  }
  return false;
}

export function isMovePhaseActive() {
  return currentPhase === "move" && !moveActionTaken;
}
// 【#292 の調査用・2026-09-06】「ムーブフェイズが飛ばされた」＝ムーブフェイズに入った瞬間に
// 既に『もう動いた』印が立っていた、という形の報告が出ている。印を立てる経路は6つあり
// （タップ移動・ドラッグ移動・接触の成立・持ち時間切れの自動移動・救済のターン終了・
// 再読み込みからの復元）、ログからはどれが立てたのか分からなかった。どの経路が・どの
// フェイズで立てたのかを残して、次の報告で推測せずに切り分けられるようにする。
export function markPhaseMoveActionTaken(reason = "unknown") {
  logAction("diag-move-action-taken", { reason, phase: currentPhase, owner: phaseOwner, already: moveActionTaken });
  // 🔴【#722】**1マスずつ動く移動の途中なら、ここでは終わらせない。**
  //   印を立てる所は4つ（タップ・ドラッグ・自動・接触）あるので、呼び出し側ではなく
  //   ここで数える（1つずつ直すと必ず漏れる＝#477 の家族）。
  //   ⚠ 接触は「移動」ではないので歩数を使わない＝その場で終わり。
  //   ⚠ 救済・復元（fallback-* / restore / movement-disabled / already-acted）も終わり。
  const 移動だ = reason === "tap-move" || reason === "drag-move" || reason === "auto-move";
  // 🔴【続き788】旧0th の**ダッシュの手札効果**「このターン、**通常の移動をしたなら**、１マス移動する。」
  //   のために、「通常の移動をしたターン」を覚える。
  //   ⚠ `moveActionTaken` では足りない——**接触でも立つ**ので、接触したターンに使えてしまう。
  //   ⚠ ここは印を立てる所が1つにまとまっている唯一の場所（#722 と同じ理由）。
  if (移動だ) noteNormalMove(getState().turnNumber);
  if (移動だ && currentPhase === "move" && !moveActionTaken) {
    moveStepsUsed++;
    if (moveStepsUsed < 歩ける歩数(phaseOwner)) {
      logAction("diag-move-step", { reason, owner: phaseOwner, used: moveStepsUsed, total: 歩ける歩数(phaseOwner) });
      clearMovableHighlights(); // 次の一歩の候補は reconcileMovePhase が貼り直す
      return;
    }
  }
  moveActionTaken = true;
  clearMovableHighlights();
  // #167: 「このターンはもう動いた」ことも残す（更新して戻ってきても再度動けないように）。
  if (phaseOwner) persistTurnPhase(phaseOwner, "move", true);
}
// 【#407・2026-10-12】立てた印を**戻す**。オンラインの移動がサーバーに適用されていなかった
// と分かった時だけ使う（main.js の confirmPieceLandedOnline）。印を立てる markPhaseMoveActionTaken
// と対になる処理をそのまま裏返す——印を下ろし、保存してある「このターンはもう動いた」も
// 下ろし、移動先のハイライトを貼り直す（reconcileMovePhase は印が立っている間は何もしないので、
// 先に印を下ろしてから呼ぶ）。
export function clearPhaseMoveActionTaken(reason = "unknown") {
  if (!moveActionTaken) return;
  logAction("diag-move-action-cleared", { reason, phase: currentPhase, owner: phaseOwner });
  moveActionTaken = false;
  if (moveStepsUsed > 0) moveStepsUsed--; // 【#722】歩数も1つ戻す（印と対で裏返す）
  if (phaseOwner) {
    persistTurnPhase(phaseOwner, "move", false);
    reconcileMovePhase(phaseOwner);
  }
}
// main.jsの手札効果トリガー（Task 5）が、コスト選択等で待っている間はフェイズの
// 自動進行を一時止める（選んでいる最中にハンドフェイズが終わってしまうのを防ぐ）。
// #93: handEffectBusy が「取り残し」で恒久的に true のまま詰まる稀ケース（ジャンプ台→選べる罠
// の連鎖など）に備え、false→true になった時刻を控えておく。main.js のウォッチドッグが
// 「ピッカーも到達処理もモーダルも無いのに長時間 busy のまま」を検知して安全に解除するのに使う。
let handEffectBusySince = 0;
export function setHandEffectBusy(v) {
  const next = !!v;
  if (next && !handEffectBusy) handEffectBusySince = Date.now();
  else if (!next) handEffectBusySince = 0;
  handEffectBusy = next;
}
// #214（ユーザー報告2026-09-03）の真因対策。ウォッチドッグは「busy になってからの経過時間」を
// 見ていたため、**人がじっくり選んでいるだけ**の効果（サフランのように1枚ずつめくる等）を
// 「固まっている」と誤判定して処理中フラグを解除し、その隙に盤面のタップが通ってしまっていた。
// 「最後に何か（＝状態変更）が起きてからの経過時間」に変えることで、選ぶのに何分かけても
// 誤解除されず、本当に何も起きなくなった時だけ救済が働く。main.js の状態変更購読から呼ぶ。
export function noteHandEffectProgress() {
  if (handEffectBusy) handEffectBusySince = Date.now();
}
// ユーザー報告「『いつでも使える』が効果の処理中にも使えてしまう」への対応で
// main.js側が判定に使う（docs/rulebook.md「いつでも使える」の定義参照）。
export function isHandEffectBusy() {
  return handEffectBusy;
}
// busy のまま「何も起きずに」経過したミリ秒（busy でなければ 0）。#93ウォッチドッグ用。
export function getHandEffectBusyStuckMs() {
  return handEffectBusy && handEffectBusySince ? Date.now() - handEffectBusySince : 0;
}

// #174（ユーザー報告）: 緑のキューブ ヴァーディアン（first-green）の手札効果で公開ドローした直後、
// ハンドフェイズが自動的に終了してしまい、引いたカードを見る/使う間が無かった。
// 公開ドローは「引いたカードをこのターン使うため」にわざわざコストを払って行う行為なので、
// 引いた直後に「今すぐ使える手札効果が無い」という自動判定でフェイズを閉じてしまうのは
// プレイヤーの意図に反する（引いた札の内容を確認する時間も無くなる）。公開ドローが起きた席は
// そのターンの間だけハンドフェイズの自動スキップ対象から外し、本人の手動スキップ（または
// ターン終了）を待つ。ターンが変わったら自動的に解除される（turnNumberで判定）。
let publicDrawNoAutoSkip = { player: null, turnNumber: null };
export function notePublicDrawForHandPhase(player) {
  publicDrawNoAutoSkip = { player, turnNumber: getState().turnNumber ?? null };
}
function isHandAutoSkipSuppressedByPublicDraw(player) {
  if (publicDrawNoAutoSkip.player !== player || publicDrawNoAutoSkip.turnNumber !== (getState().turnNumber ?? null)) {
    return false;
  }
  // 【#347】抑止の理由は「引いた札を見る/使う間を残す」こと。引いた札が公開エリアに1枚も
  // 残っていない（マルメゴで橙が出て、引いた札ごと手札をすべて捨てた等）なら、見るものも
  // 使うものも無い。それでも抑止し続けると、することの無いハンドフェイズで止まったままになる。
  //
  // 🔴【#785・続き811】**封じられた札は数えない。** 情報開示■・禁断の果実は引いた札の
  //   手札効果を**そのターン封じる**ので、待っても使える札は増えない
  //   （報告「このターン使えないカードしか持ってないのに自動でスキップされない」）。
  //   ⚠ 「見る間を残す」目的は損なわない——公開エリアはムーブフェイズでもそのまま見える。
  return getState().tokens.some(
    (t) => t.kind === "card" && t.location.zone === "publicDraw" && t.location.player === player &&
      !isHandEffectDisabledThisTurn(t.id)
  );
}

// ユーザー報告「『○○のターン』の表示がちゃんと消えてからフェイズのモーダル表示に
// 移ってほしい」。ターン切替時、announceTurnChange()（turn-announce.js）のトーストと
// このモジュールのannouncePhase("lock")トーストが同じrender()タイミングで同時に
// 出てしまい重なっていた。main.js側がannounceTurnChange()の表示中はtrueにし、
// トーストが完全に消え終わったコールバックでfalseに戻す（その際reconcileし直し、
// 待たされていたフェイズ開始をそこで行う）。
let turnAnnounceActive = false;
export function setTurnAnnounceActive(v) {
  turnAnnounceActive = !!v;
  if (!turnAnnounceActive) reconcilePhaseAutomation();
}

// ユーザー要望「セットアップが完全に終わってからフェイズのモーダルを表示するように
// してください」への対応。turnAnnounceActiveと同じ考え方だが、こちらは対局最初の
// ターン開始時が対象。game-setup.jsのrunStep3()はsetTurnPlayer()（turnPlayerが
// null→非null）した直後に「３：スタートプレイヤー決定」モーダル
// （showStartPlayerModal、8秒で自動的に消える）を出すが、turnPlayerの変化自体は
// その前の同期的なnotifyChange()で既に発火済みのため、上のturnAnnounceActiveが
// 対象にしていない「対局開始1回目」のケースでは、このモーダルとフェイズ告知
// （announcePhase("lock")等）が同時に表示され重なってしまっていた。
// game-setup.js側がshowStartPlayerModal表示中はtrueにし、モーダルが消えた
// コールバックでfalseに戻す（その際reconcileし直す）。
let setupRevealActive = false;
export function setSetupRevealActive(v) {
  setupRevealActive = !!v;
  if (!setupRevealActive) reconcilePhaseAutomation();
}
// ターンタイマー(turn-timer.js)がセットアップ中はカウントを始めないために参照する
// （ユーザー要望2026-08-11「セットアップが完全に完了してからタイマースタート」）。
// turn-timer.js→phase-automation.jsの依存は既にある（reconcilePhaseAutomationをimport済み）。
export function isSetupRevealActive() {
  return setupRevealActive;
}

const DIRECTIONS = [
  { dr: -1, dc: 0 },
  { dr: 1, dc: 0 },
  { dr: 0, dc: -1 },
  { dr: 0, dc: 1 },
];
function inBounds(row, col) {
  return row >= 0 && row <= 6 && col >= 0 && col <= 6;
}
function hasCardAt(row, col) {
  return getState().tokens.some((t) => t.kind === "card" && t.location.zone === "cell" && t.location.row === row && t.location.col === col);
}
function hasPieceAt(row, col) {
  return getState().tokens.some((t) => t.kind === "piece" && t.location.zone === "cell" && t.location.row === row && t.location.col === col);
}

function getSelfPiece(player) {
  return getState().tokens.find((t) => t.kind === "piece" && t.player === player);
}

// ユーザー要望「手札がないロックフェイズを自動でスキップしてください」「手札があるのに
// ハンドフェイズが飛ばされました」。以前のハンドフェイズは構造化データ(DSL)を持つ
// カードだけを見るhasUsableHandEffect()で自動スキップしていたが、まだDSL化されていない
// 効果カードの手札を見落として飛ばしてしまうバグがあった。ロック・ハンドとも
// 「手札が本当に空かどうか」だけを見るシンプルな判定に統一する。
// 「手札」とみなすカード。公開ドロー（publicDraw ゾーン）の札も手札として数える
// （不具合#81: ヴァーディアン等で公開ドローした札しか持っていない時に、手札ゾーンだけ見て
// 「手札が空」と誤判定し、ハンドフェイズをムーブへ自動スキップしてしまっていた。公開ドロー
// した札も手札。card-effect-engine.jsのgetHandTokensが手札効果の対象に publicDraw を含めるのと
// 定義を揃える）。
function handZoneCards(player) {
  return getState().tokens.filter(
    (t) => t.kind === "card" && (t.location.zone === "hand" || t.location.zone === "publicDraw") && t.location.player === player
  );
}
function handIsEmpty(player) {
  return handZoneCards(player).length === 0;
}

// ユーザー報告「手札にカウンターロックのみ持っていて使えるカードがないのにムーブ
// フェイズへ自動で移行しなかった」への対応。ゴメンナサイッ！・カウンターロックは
// 反応時専用（あなたへのロック/接触の宣言時にしか使えない）で、Hand Phase中は
// 絶対に使えない（card-effect-engine.jsのisHandEffectReactiveOnly参照、続き57で
// 新設）。手札が「文字通り空」ではなくても、中身が全てこの手のカードだけなら
// 実質「ハンドフェイズでは何もできない」ことに変わりないため、handIsEmptyと同じ
// 扱いにする。手札に構造化データが無いカード（プレゼント等、まだ自動処理未対応の
// 手札効果を持つ可能性があるカード）は安全側で「使えるかもしれない」扱いのまま
// 残し、この判定の対象には含めない。
function handHasOnlyReactiveOnlyCards(player) {
  const hand = handZoneCards(player); // 公開ドロー札も手札として数える(#81)
  return hand.length > 0 && hand.every((t) => isHandEffectReactiveOnly(t.cardId));
}

// ユーザー報告「手札にマスチェンジ1枚しかないのにハンドフェイズがスキップされない
// （追色が必要で1枚では使えない）。ザ・ギャンブル1枚の時も同様」。手札が空でなくても、
// 全ての手札カードが『今このハンドフェイズでは使えない』と確定できるなら自動スキップする。
// handHasOnlyReactiveOnlyCardsの拡張版で、以下を「使えない」とみなす:
//   ・反応時専用カード（ハンドフェイズでは絶対に使えない）
//   ・構造化データ(DSL)を持つカードで、canUseHandEffectがfalse（追色コスト不足・使用回数
//     超過・ザ・ギャンブルで捨てる手札が無い等、善処の原則で発動宣言できない）
// 逆に、DSL未対応のカード（プレゼント等、まだ使えるか判定できない手札効果）は
// 「使えるかもしれない」として残し、スキップしない（＝取りこぼして飛ばさない。以前
// hasUsableHandEffectで飛ばしていたバグ、reconcilePhaseAutomationのhandコメント参照）。
function handHasNoUsableCards(player) {
  const hand = handZoneCards(player); // 公開ドロー札も手札として数える(#81)
  if (hand.length === 0) return false; // 空はhandIsEmptyが担当
  return hand.every((t) => {
    if (isHandEffectReactiveOnly(t.cardId)) return true;
    if (!hasHandEffectData(t.cardId)) return false; // DSL未対応 → 使えるかもしれないので残す
    return !canUseHandEffect(t.cardId, t.id, player);
  });
}

// ファースト/エターナルカードは「原則ロックしたカードの手札効果は使えない」の例外で、
// ロックエリアに置いたままでもハンドフェイズで使える（buildFlatCardのis-usable-while-locked
// 参照）。上のhandIsEmpty/handHasNoUsableCardsは手札ゾーンしか見ないため、手札が空/全部
// 使えなくても、ロック済みのファースト/エターナルが今使えるならハンドフェイズを自動
// スキップしてはいけない（ユーザー指摘）。使用可否は手札のときと同じcanUseHandEffectで
// 判定する（追色コスト等。ゾーンに依存しない）。
function hasUsableLockedFirstOrEternal(player) {
  return getState().tokens.some(
    (t) =>
      t.kind === "card" &&
      t.location.zone === "lock" &&
      SIDE_TO_SEAT[t.location.side] === player &&
      (t.cardId.startsWith("first-") || t.cardId.startsWith("eternal-")) &&
      hasHandEffectData(t.cardId) &&
      canUseHandEffect(t.cardId, t.id, player)
  );
}

// ユーザー指摘: ロックフェイズのスキップ判定は「手札が空かどうか」だけでは不十分。
// docs/rulebook.mdの「ロック」FAQ確認: 原則1色のロックエリアには1枚しかロックできない
// （既に埋まっている色は対象外）。「なないろの欠片」は手札に2枚揃っていてもロック
// フェイズでは常にロックできない（手札効果やカウンターロック等、ハンドフェイズの
// 効果でのみロックできる特殊カードのため）。無色（白/黒）カードはロックエリアへ
// 「置いて」もルール上「ロックした」扱いにならない（docs/cards.md）ため対象外にする。
function isLockSlotOccupied(player, color) {
  const colorIndex = COLORS.indexOf(color);
  if (colorIndex === -1) return false;
  return getState().tokens.some(
    (t) =>
      t.kind === "card" &&
      t.location.zone === "lock" &&
      SIDE_TO_SEAT[t.location.side] === player &&
      t.location.index === colorIndex &&
      // 「置いている」だけのカード（ノワール／誘惑の黒の烙印）は正式なロックではないので、その色は
      // ロックフェイズでロック可能として扱う（ユーザー訂正2026-08-15「ノワールのロックエリアへの
      // ロックフェイズでのロックは可能。ロック不可とはどこにも書いていない」）。
      //
      // 重要: これは烙印の★(b)コストをバイパスしない。烙印スロットにロックすると、
      // maybeAnnounceLock 側の runContractBrandCurseOnLock が isLockSlotOccupied とは独立に
      // 発火し、手札2枚捨て＋烙印移動を必ず行う（トリガーは findContractBrandInLockAreaOf ＋
      // dropTarget.index 一致で判定、placed には依存しない）。ここで placed を「空き」扱いに
      // しても、ノワール（★を持たない純粋な置物）がコスト無しでロックできるようになるだけで、
      // 烙印のコストは温存される。
      !t.placed
  );
}
// 🔴🔴【#958・続き989】**ハンドフェイズを自動で飛ばす理由**を1か所に。
//   返り値は "empty" / "reactive" / "unusable"（飛ばす理由）か null（飛ばさない）。
//
// ⚠ **これを作った理由**: 同じ判断が**3か所に書き写されて**いて、
//   **ボタンを隠す側（willAutoSkip）だけ下の2つの門が落ちていた**。
//   ⇒ ロック済みのファースト/エターナルが使える時、「自動で飛ぶから」とボタンを隠すのに
//     **実際には飛ばない**＝**フェイズを終える手段が無くなる**（報告 #958・#951）。
//   #865・続き892 のコメント自身が「自動スキップが実際に使っているのと同じ関数に聞く
//   （条件を写すと必ずズレる）」と書いていたのに、写していた。
// 🔴 **ここを増やす時は、呼ぶ側を1つも直さなくて済む形か確かめること。**
function ハンドの自動スキップの理由(player) {
  // ロック済みのファースト/エターナルはハンドフェイズで使えるので、手札が空でも飛ばさない
  // （ユーザー指摘、hasUsableLockedFirstOrEternal 参照）。
  if (hasUsableLockedFirstOrEternal(player)) return null;
  // #174: 公開ドローした直後は自動で閉じない。
  if (isHandAutoSkipSuppressedByPublicDraw(player)) return null;
  if (handIsEmpty(player)) return "empty";
  if (handHasOnlyReactiveOnlyCards(player)) return "reactive";
  if (handHasNoUsableCards(player)) return "unusable";
  return null;
}

// 1枚のカードがロックフェイズで実際にロックできるか（hasLockableCard/ハイライトの両方が
// 使う共通の判定）。ユーザー要望「ロックフェイズでロックできるカードが光りますが、
// クリックで自動でロックされるようにもしてください」への対応で、main.jsのクリック
// ハンドラからも判定できるようexportした。
export function isCardLockable(token, player) {
  // 0th拡張（やり直しのカギ）: 「その相手はこのターンにロックできない。」
  // 🔴 ここで止めるのは、ロックの入口が複数ある（ドラッグ・ハイライトのタップ・
  //   最後のロックの宣言）のに、どれも最後はこの判定を通るから。入口ごとに足すと
  //   必ずどれかを忘れる（続き653 の「オープンの経路が3つあった」と同じ形）。
  if (isLockDisabledThisTurn(player)) return false;
  if (token.cardId === "rainbow-shard") return false; // ロックフェイズでは常にロック不可
  const color = getCardDefinition(token.cardId)?.color;
  if (!color || color === "white" || color === "black") return false; // 無色は「ロックした」扱いにならない
  // 🔴【#434・続き789・続き1079】烙印・呪いが置かれた色へロックするための関所（コスト）。
  //   中身は lock-guard-cost.js（葉）に在り、**効果のロックも同じ関所を通る**。
  if (getLockGuardBlockReason(player, color, token.id)) return false;
  if (!isLockSlotOccupied(player, color)) return true;
  // 黒の契約の烙印がその色スロットを塞いでいるだけなら、その色はロックできる（ロックすると烙印が
  // 外れる＝★(b)。ユーザー訂正2026-08-09「その色をロックしなければ烙印は外れない」）。これが無いと
  // 塞がれた色を永久にロックできず、烙印が外せない詰みになる。
  // 🔴【続き789】呪いが塞いでいる場合も同じ（塞がれたままだと**永久にロックできない詰み**になる）。
  return isSlotOccupiedOnlyByLockGuards(player, color); // 🔴【続き1079】葉へ（効果のロックも同じものを見る）
}
// 🔴🔴【続き1079】**烙印・呪いの関所は `lock-guard-cost.js`（葉）に移した。**
//   ここに在った6つ（hasContractBrandInSlot / hasRainbowCurseInSlot / hasAnotherCardOfColor /
//   canPayContractBrandLockCost / isSlotOccupiedOnlyByContractBrand / isSlotOccupiedOnlyByRainbowCurse）
//   は、**ロックフェイズの道だけ**が通る場所に居たので、効果のロック（カウンターロック・
//   セレナーデ・貴族の特権・桃のジュエル＝card-effect-engine.js）には関所が無く、続き1058 では
//   そのスロットを**候補から丸ごと外して**抜け道を塞いでいた。⇒ 葉へ移して**両方の道が同じ
//   ものを通る**形にした。関所の中身（#434 の裁定・続き789 の呪いの条件）はその葉の冒頭に在る。
//   ⚠ 条件を直す時は**葉だけ**を直す。ここに写すと必ず食い違う（続き1058 がまさにそれ）。
// isCardLockable が偽になった理由のうち、**プレイヤーに伝えるべきもの**だけを返す。
// 「その色は既に埋まっている」等は盤面を見れば分かるので伝えない（黙って光らせないだけ）。
export function getLockBlockReason(token, player) {
  if (!token || isCardLockable(token, player)) return null;
  // 0th拡張（やり直しのカギ）。理由を返さないと「押せないのに何も出ない」になる。
  if (isLockDisabledThisTurn(player)) return "lock-disabled";
  const color = getCardDefinition(token.cardId)?.color;
  if (!color) return null;
  // 🔴【続き1079】関所の理由は葉に聞く（contract-brand-cost / rainbow-curse-need-two）。
  //   ⚠ 出さないと「押せないのに何も出ない」になるので、理由はそのまま呼ぶ側へ渡す。
  return getLockGuardBlockReason(player, color, token.id);
}
// 【#434】ドラッグでロックスロットへ落とす経路（main.js）からも同じ判定をするための入口。
// 🔴【続き1079】中身は葉へ移したが、**入口の名前と返り値は変えない**（main.js が2か所で使っている）。
export function isContractBrandLockCostUnpayable(player, color, excludeTokenId) {
  if (!color) return false;
  return hasContractBrandInSlot(player, color) && !canPayContractBrandLockCost(player, excludeTokenId);
}
function hasLockableCard(player) {
  const hand = getState().tokens.filter((t) => t.kind === "card" && t.location.zone === "hand" && t.location.player === player);
  return hand.some((t) => isCardLockable(t, player));
}

// ユーザー要望「ロックフェイズではロックできるカードのみ手札内でハイライトし、それ以外は
// トーンオフしてほしい」。ムーブフェイズのマスハイライト（reconcileMovePhase）と同じ
// 「render()のたびに呼び直す」パターンを、盤面マスの代わり自分の手札カードに適用する。
let highlightedLockCardEls = [];
function clearLockHandHighlight() {
  for (const el of highlightedLockCardEls) el.classList.remove("phase-lock-highlight");
  highlightedLockCardEls = [];
  document.body.classList.remove("phase-lock-picking");
}
function updateLockPhaseHandHighlight(player) {
  clearLockHandHighlight();
  const handArea = document.querySelector(`.hand-area[data-player="${player}"]`);
  if (!handArea) return;
  const hand = getState().tokens.filter((t) => t.kind === "card" && t.location.zone === "hand" && t.location.player === player);
  const lockableIds = new Set(hand.filter((t) => isCardLockable(t, player)).map((t) => t.id));
  document.body.classList.toggle("phase-lock-picking", lockableIds.size > 0);
  for (const el of handArea.querySelectorAll(".hand-card")) {
    if (lockableIds.has(el.dataset.tokenId)) {
      el.classList.add("phase-lock-highlight");
      highlightedLockCardEls.push(el);
    }
  }
}

// ユーザー要望「その旨をモーダルで伝えてください」。confirm-modal（main.js）と似た
// 見た目だが、OKを待たせず数秒で自動的に消える（フェイズ自動スキップは1ターンに
// 複数回起こり得るため、毎回クリックを要求すると煩雑になる。クリックでも即消せる）。
// ユーザー報告「ロックもハンドも連続でスキップされる時、ハンドのスキップ表示が
// 出なかったりする」の対応: 前回分がまだ残っていたら（連続スキップで2回目が
// 呼ばれた場合等）先に消してから出し直す。showCardArrivalModal等、既存の
// 「前のモーダルを消してから最新を出す」パターンと同じ考え方。
let currentSkipModal = null;
let currentSkipModalTimer = null;
// ユーザー報告「『ロックできないのでスキップ』的なモーダルが次のハンドフェイズの
// モーダルにかぶったりする。ハンドフェイズのスキップモーダルもムーブフェイズの
// モーダルにかかる」の原因: このモーダル自身の自動消滅は2800ms後だが、
// advancePhaseAfterSkip()は1500ms後には次のフェイズへ進めてしまう（PHASE_SKIP_
// ADVANCE_DELAY_MS参照）。次のフェイズが「またスキップ」ならshowPhaseSkipModal()
// 自身が古いモーダルを消してから出し直すので問題にならないが、次のフェイズが
// スキップされず通常のannouncePhase()（別要素・別クラスのトースト）が出る場合、
// announcePhase()側はこのスキップモーダルの存在を知らず消さないため、最大で
// 2800-1500=1300ms程度、両方が同時に画面に残ってしまっていた。enterPhase()の
// 先頭で必ずこの関数を呼び、前のフェイズのスキップモーダルが残っていれば
// （スキップだろうと通常告知だろうと）新しいフェイズに入る前に必ず消すようにした。
function dismissSkipModal() {
  if (!currentSkipModal) return;
  clearTimeout(currentSkipModalTimer);
  currentSkipModal.backdrop.remove();
  currentSkipModal.modal.remove();
  currentSkipModal = null;
}
function showPhaseSkipModal(message) {
  dismissSkipModal();
  const backdrop = document.createElement("div");
  backdrop.className = "phase-skip-modal-backdrop";
  const modal = document.createElement("div");
  modal.className = "phase-skip-modal";
  modal.textContent = message;
  const dismiss = () => {
    backdrop.remove();
    modal.remove();
    if (currentSkipModal?.modal === modal) currentSkipModal = null;
  };
  backdrop.addEventListener("click", dismiss);
  modal.addEventListener("click", dismiss);
  document.body.appendChild(backdrop);
  document.body.appendChild(modal);
  currentSkipModal = { backdrop, modal };
  currentSkipModalTimer = setTimeout(dismiss, 2800);
}

// ユーザー報告「フェイズが自動スキップされる時、次のフェイズタイトルモーダルが出るまで
// もう少し間があった方が良い。ロックもハンドもスキップの場合、ハンドのフェイズタイトルが
// 表示されなかったりする」。以前はshowPhaseSkipModal()の直後に同期的にadvancePhase()を
// 呼んでいたため、ロック→ハンドと連続でスキップされる場合、ロックのスキップ表示・
// ハンドのスキップ表示・（両方スキップなら）ムーブの告知トーストが同じ一瞬に折り重なって
// 出ていた。スキップからの遷移だけ、次のフェイズの判定に移るまで一呼吸置く
// （実際に手札効果を使った・ロックした等の「本物の進行」によるadvancePhase()呼び出し
// （reconcilePhaseAutomation参照）は従来通り即時のまま）。
const PHASE_SKIP_ADVANCE_DELAY_MS = 1500;
// ユーザー報告「ロックフェイズでロックはできて、ハンドフェイズに手札が無い時、
// ハンドフェイズの自動スキップモーダルが出ていない」の原因: ロック→ハンドの
// 自動遷移はstate.jsの汎用render()購読（moveToken等の状態変更のたびに同期的に
// 発火する）経由でreconcilePhaseAutomation()が呼ばれてenterPhase("hand",...)に
// 到達し、そこでこのadvancePhaseAfterSkip()（1500ms後に実際の遷移）が予約される。
// ところがperformLockPhaseClick等の呼び出し元は、その直後に自分でも明示的に
// render()を呼んでおり、その2回目のreconcilePhaseAutomation()が「currentPhase===
// "hand" && handIsEmpty」を見てそのまま即座に（1500ms待たず）advancePhase()して
// しまい、enterPhase("move",...)の先頭のdismissSkipModal()で、表示された直後の
// スキップモーダルを一瞬で消してしまっていた（ユーザーからは「出ていない」ように
// 見える）。予約中はこのフラグで「もう次への遷移は予約済み」と示し、reconcile側の
// 別経路からの即時advancePhase()を抑止する。
let skipTransitionPending = false;
function advancePhaseAfterSkip() {
  skipTransitionPending = true;
  setTimeout(() => {
    skipTransitionPending = false;
    advancePhase();
  }, PHASE_SKIP_ADVANCE_DELAY_MS);
}

function countLockedCards(player) {
  return getState().tokens.filter((t) => t.kind === "card" && t.location.zone === "lock" && SIDE_TO_SEAT[t.location.side] === player).length;
}

// ムーブフェイズ用: 隣接4マスのうち「相手の駒がいるマス」（接触可能）。
function getContactableCells(pieceLocation, player) {
  const results = [];
  for (const { dr, dc } of DIRECTIONS) {
    const row = pieceLocation.row + dr;
    const col = pieceLocation.col + dc;
    if (!inBounds(row, col)) continue;
    const piece = getState().tokens.find(
      (t) => t.kind === "piece" && t.location.zone === "cell" && t.location.row === row && t.location.col === col
    );
    if (piece && piece.player && piece.player !== player) results.push({ zone: "cell", row, col });
  }
  return results;
}

// ルール補足「隣に『カード』も『相手の駒』も無い場合：隣の任意の1マスへ山札から1枚
// 表向きに置いてターンを終了します」用の「本当に何も無い」隣接空マス。
function getAdjacentEmptyCells(pieceLocation) {
  const results = [];
  for (const { dr, dc } of DIRECTIONS) {
    const row = pieceLocation.row + dr;
    const col = pieceLocation.col + dc;
    if (!inBounds(row, col)) continue;
    if (hasCardAt(row, col) || hasPieceAt(row, col)) continue;
    results.push({ zone: "cell", row, col });
  }
  return results;
}

// --- UI: 中央の一時的なフェイズ案内トースト（turn-announce.jsと同じ「一瞬待って表示→
// 数秒後にフェードアウト」パターン） --------------------------------------------------
// #187: 定数にすると「読み込んだ時の言語」で固定される。アカウントの言語設定は
// ログイン後（＝モジュール評価より後）に適用されるため、英語のプレイヤーにここだけ
// 日本語が残っていた。使う瞬間に解決する。
function phaseDescription(phase) {
  return t(phase === "lock" ? "phaseautomation.L544" : phase === "hand" ? "phaseautomation.L545" : "phaseautomation.L546");
}
// 🔴🔴【#1050・続き1143】**中央がふさがっている間は、フェイズの案内を出さない。**
//   報告「ゲート侵攻した時に次のロックフェイズの案内が出た」。ゲート侵攻の見せ場は
//   画面の中央で進むのに、この案内は**何も見ずにその場で出していた**ので上に重なっていた。
//   ⇒ ①ゲート侵攻のキューが動いている間は待つ ②ほかの見せ場・お知らせも待つ
//     （waitForNoticeSlot＝ターンの告知が使っているのと同じ順番待ち。上限つきなので止まらない）。
//   ⚠ 音も一緒に遅らせる（音だけ先に鳴ると、何の音か分からない）。
//   ⚠ 待っている間にフェイズが変わっていたら**出さない**（古い案内を出さない）。
function announcePhase(phase) {
  const いまの合図 = () => getDisplayedPhase();
  const 出す = () => {
    if (いまの合図() !== phase) return;
    if (hasAnyoneWon() || isFinalLockApprovalPending()) return; // 【続き1178】勝利と最後のロックの上に重ねない
    announcePhaseNow(phase);
  };
  if (!isGateInvasionQueueActive() && !isCenterBusyNow()) {
    出す();
    return;
  }
  // 🔴🔴【#1050・続き1152】**続き1143 の直しは足りていなかった。**
  //   「ゲート侵攻のキューが動いているか」で**待つかどうか**は決めていたのに、
  //   待つ相手が waitForNoticeSlot だけだった——あちらが見ているのは演出・返事待ちの窓・
  //   中央を名乗る物で、**ゲート侵攻の幕はそのどれでもない**（class を持たない素の div）。
  //   実測: 侵攻の列が動いている最中の **463ms** で案内が出ていた（＝報告のまま）。
  //   ⇒ **列が空になるのを待ってから**、今までどおり順番待ちをする。上限つき。
  ゲート侵攻が終わるのを待つ()
    .then(() => waitForNoticeSlot())
    .then(出す)
    .catch(() => 出す());
}
// ゲート侵攻の列が空になるのを待つ（上限つき＝来なくても必ず先へ進む）。
// 🔴 **上限は実測から決めた**: 侵攻1件で、門が割れる演出に 2.4 秒・そのあと幕が 14 秒
//   ＝**空になるまで 16.5 秒**かかる（4人なら更に伸びる）。12 秒では足りず、
//   **幕がまだ出ている最中に案内が出ていた**（実測 14.2 秒）。
// ⚠ 長く待っても困らない: 出す時に「**今もそのフェイズか**」を見ているので、
//   待っている間にフェイズが変わっていれば**古い案内は出さない**。
const GATE_INVASION_WAIT_CAP_MS = 30000;
function ゲート侵攻が終わるのを待つ() {
  if (!isGateInvasionQueueActive()) return Promise.resolve();
  return new Promise((resolve) => {
    let 済んだ = false;
    let やめる = null;
    const 終わり = () => {
      if (済んだ) return;
      済んだ = true;
      try { やめる?.(); } catch (err) { /* 外し損ねても進む */ }
      clearTimeout(見張り);
      resolve();
    };
    const 見張り = setTimeout(終わり, GATE_INVASION_WAIT_CAP_MS);
    やめる = registerOnGateInvasionQueueDrained(終わり);
  });
}
// 🔴【#1050・続き1152】**フェイズの案内が中央の見せ場を待つか**を実測するための覗き穴。
//   ⚠ アプリ側からは呼ばない（main.js の debugShikijaBeats と同じ棚）。
// ⓘ 使っていない: 実測の台から**本物の道**を動かすための覗き穴なので、
//   アプリ側に呼ぶ所が無いのが正しい。export しているのは台が import するため。
export function debugAnnouncePhase(phase) {
  announcePhase(phase);
}

function announcePhaseNow(phase) {
  // 🔴【続き1178】フェイズの案内は一度に1つ。前の案内が残っていれば消してから出す
  //   （すぐ次へ進むと「HAND」と「MOVE」が同じ場所に重なって、文字が読めなかった）。
  document.querySelectorAll(".phase-announce-toast").forEach((old) => old.remove());
  playSound("turnSwitch");
  const el = document.createElement("div");
  // is-announcing は作った瞬間から付ける。show が付くのは数コマ後なので、重い端末では
  // その間に「案内は出ていない」と見なされて次へ進んでいた（anim-gate.js の isPhaseAnnounceVisible）。
  el.className = "phase-announce-toast is-announcing";
  const titleEl = document.createElement("div");
  titleEl.className = "phase-announce-title";
  titleEl.innerHTML = t("pa.phaseAnnounce", { label: PHASE_LABEL[phase], ruby: phaseKatakana(phase) });
  const descEl = document.createElement("div");
  descEl.className = "phase-announce-desc";
  descEl.textContent = phaseDescription(phase);
  el.appendChild(titleEl);
  el.appendChild(descEl);
  document.body.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("show")));
  setTimeout(() => {
    el.classList.remove("show", "is-announcing");
    setTimeout(() => el.remove(), 500);
  }, 2600);
}

// --- UI: フェイズ案内板（phase-guide.js）のボタンを、今のフェイズだけ光らせる ---------
function updatePhaseGuideGlow() {
  updateTurnHint(); // 【B-2】上端の1行も同じ合図で出し直す
  const shown = getDisplayedPhase();
  for (const p of PHASES) {
    const btn = document.getElementById(`phase-guide-${p}-button`);
    if (btn) btn.classList.toggle("is-current-phase", p === shown);
  }
}

// --- UI: 常設のスキップボタン（フェイズ案内板の近くに表示） ---------------------------
let skipButtonEl = null;
// ユーザー要望（続き76）「スキップボタンを表示させていない時は『自分のターンです』
// 『相手のターンです』とそこに表示させておきたい」。スキップボタンと同じ「フェイズ
// 案内板の右端」の枠を共有し、どちらか一方だけを表示する。
let turnStatusEl = null;
// ハマりどころ（続き76、実機確認で発見）: 以前は「#phase-guide-barが無ければbody直下へ
// フォールバックする」だけで、一度フォールバックしてしまうと（ensureXxx()自体は
// 「既に生成済みならそのまま返す」ため）二度とbarへ移設されなかった。この続き76で
// reconcilePhaseAutomation()の先頭からshouldBeActiveの判定に関係なく毎回呼ぶように
// 変更した結果、main.js側でまだ#phase-guide-barが構築される前の最初のrender()で
// このフォールバック経路に入ってしまい、bottom:calc(100% + 0.6rem)がbody全体を基準に
// 計算されて画面の全く違う場所に表示される不具合が発生した。生成済みでも、現在の親が
// バーと違う（＝フォールバック中）かつバーが今は存在するなら、そのタイミングで
// バーの子へ付け替える（毎回呼ばれても親が既に一致していればappendChildは無害な
// no-opのため、判定を省略して常に実行してよい）。
function attachToPhaseGuideBar(el) {
  const bar = document.getElementById("phase-guide-bar");
  if (bar) {
    // ユーザー報告#12「ハンドフェイズのスキップがワンクリックで反応せず、ダブルクリックで
    // 効いた」。この関数はrender()だけでなくタイマーtick(200ms毎、#8)からも呼ばれる。
    // 以前は「既に子でもappendChildは無害なno-op」と考えて毎回appendChildしていたが、実際は
    // 既存要素のappendChildは“いったんDOMから外して末尾へ入れ直す”移動になり、ちょうど
    // クリックのmousedown〜mouseup/clickの間に起きるとそのクリックがキャンセルされる（＝
    // 1回目が無反応になり2回目で効く）。既に正しい親(bar)にいる時は本当に何もしない。
    if (el.parentElement !== bar) bar.appendChild(el);
  } else if (!el.parentElement) {
    document.body.appendChild(el);
  }
}
// #181: 最後のロックの承認待ち（pendingFinalLock）は「全員が承認/ゴメンナサイの判断を
// 終えるまでゲーム全体が止まる」性質の共有状態。ところが宣言した本人のロックフェイズは
// そのまま生きていて、スキップ／マイデッキ（＝ロックの代わりに引く）ボタンが押せてしまい、
// 承認待ちのまま自分のフェイズを終えて次へ進める＝「ゴメンナサイ処理中に勝手にターンが
// 進む」状態になっていた（実機報告: 承認待ちのままマイデッキを引いたら、後からロックも
// 成立して両方処理された）。承認が片付くまではフェイズ自動進行も手動操作も止める。
function isFinalLockApprovalPending() {
  return !!getState().pendingFinalLock;
}
function ensureSkipButton() {
  if (skipButtonEl) {
    attachToPhaseGuideBar(skipButtonEl);
    return skipButtonEl;
  }
  skipButtonEl = document.createElement("button");
  skipButtonEl.type = "button";
  skipButtonEl.id = "phase-automation-skip-button";
  skipButtonEl.textContent = t("phaseautomation.L624");
  skipButtonEl.addEventListener("click", () => {
    if (getInterruptHoldPlayer()) return; // 【#1098】相手が割り込んでいる間
    // 【総点検2026-09-06】次のフェイズの開始が（演出・お知らせ待ちで）予約されている間は、
    // currentPhase が前のフェイズのまま残るのでこのボタンも押せてしまう。advancePhase() は
    // currentPhase から次を計算するので二重に進みはしないが、「もう終わったフェイズを
    // もう一度スキップする」操作自体を受け付けないようにする（持ち時間の再付与も走るため）。
    if (isPhaseTransitionPending()) return;
    if (handEffectBusy) return;
    if (isFinalLockApprovalPending()) return; // #181

    // ユーザー要望「スキップボタンを押しても時間を15秒回復させてください」。
    // turn-timer.jsは時間切れによる自動スキップの時だけ、盤面操作を伴わないことの
    // 埋め合わせとして優先権保持者に15秒の基本時間を明示的に付与している
    // （performPriorityTimeoutAutoAction()が"skip"を返した時のsetPriorityState呼び出し
    // 参照）。この常設スキップボタンを手動で押した時も、同じく盤面操作を一切伴わない
    // （＝onStateChange側の「本人の本物の操作」判定では自然にリセットされない）ため、
    // 同じ埋め合わせが必要。turn-timer.js側の関数は循環import（turn-timer.js→main.js→
    // phase-automation.js）になるため呼べず、ここではstate.jsのsetPriorityStateを
    // 直接呼んで同じパッチを適用する。
    const priorityPlayer = getState().priorityPlayer;
    if (priorityPlayer) {
      const target = isPseudoCpuTarget(priorityPlayer);
      // ユーザー要望（続き102）「疑似CPUモードが適用されない原因をアクションログで
      // 確認できるようにしてほしい」。
      logAction("diag-pseudo-cpu", { phase: "ensureSkipButton", priorityPlayer, isPseudoCpuModeActive: isPseudoCpuModeActive(), isPseudoCpuTarget: target });
      const recoveryMs = target ? getPseudoCpuDeadlineMs() : 15000;
      setPriorityState({ player: priorityPlayer, deadline: Date.now() + recoveryMs, phase: "base" });
    }
    advancePhase();
  });
  attachToPhaseGuideBar(skipButtonEl);
  return skipButtonEl;
}
function ensureTurnStatus() {
  if (turnStatusEl) {
    attachToPhaseGuideBar(turnStatusEl);
    return turnStatusEl;
  }
  turnStatusEl = document.createElement("div");
  turnStatusEl.id = "phase-automation-turn-status";
  // 🔴【続き831】**2行にする。** 上＝「◯◯ が選んでいます…」（待っている時だけ）、
  //   下＝今までのターン表示。ユーザー提案で、上端の1行からここへ移した。
  //   ⚠ 子を持たせたので、以後 textContent で丸ごと書き換えないこと（子が消える）。
  const 待ち行 = document.createElement("div");
  待ち行.className = "pa-turn-waiting";
  const 本行 = document.createElement("div");
  本行.className = "pa-turn-main";
  turnStatusEl.append(待ち行, 本行);
  attachToPhaseGuideBar(turnStatusEl);
  return turnStatusEl;
}
// マイデッキ戦（マイデッキ.txt）: ロックフェイズで「ロックする代わりにマイデッキから1枚引く」
// ボタン。スキップボタンと同じフェイズ案内板の枠に並べる。押すと自分のマイデッキの一番上を
// 手札へ加え（drawFromMyDeck）、ロックフェイズを終える（advancePhase）＝ロックの代替。
let myDeckButtonEl = null;
function ensureMyDeckButton() {
  if (myDeckButtonEl) {
    attachToPhaseGuideBar(myDeckButtonEl);
    return myDeckButtonEl;
  }
  myDeckButtonEl = document.createElement("button");
  myDeckButtonEl.type = "button";
  myDeckButtonEl.id = "phase-automation-mydeck-button";
  myDeckButtonEl.addEventListener("click", () => {
    if (handEffectBusy) return;
    if (isFinalLockApprovalPending()) return; // #181

    const seat = getSelfSeat();
    // 【#286/#288】このロックフェイズで既に引いた／既にロックした後は受け付けない。
    // 印は**送信より前**に付ける（送信の応答を待つ間の連打を止めるため）。
    if (myDeckDrawnThisPhase || hasPlacedNewLockThisPhase(seat)) return;
    myDeckDrawnThisPhase = true;
    const pile = getState().piles?.[`myDeck-${seat}`];
    if (!pile || pile.length === 0) return;
    myDeckButtonEl.disabled = true;
    drawFromMyDeck(seat)
      .then(() => {
        myDeckDrawAnnouncer?.(seat); // 行動ログ＋中央モーダルで全プレイヤーに知らせる（ユーザー要望2026-08-15）
        advancePhase(); // ロックの代わりに引いたので、ロックフェイズを終える
      })
      .catch((err) => console.error("drawFromMyDeck failed", err))
      .finally(() => {
        if (myDeckButtonEl) myDeckButtonEl.disabled = false;
      });
  });
  attachToPhaseGuideBar(myDeckButtonEl);
  return myDeckButtonEl;
}
export function updateSkipButtonVisibility() {
  const btn = ensureSkipButton();
  btn.textContent = t("phaseautomation.L624"); // #187: 言語が後から変わっても追随させる
  const statusEl = ensureTurnStatus();
  // ムーブフェイズは「移動」か「接触」のどちらかを必ず行う必要があり、任意にスキップできる
  // 性質のものではない（docs/rulebook.md）。スキップボタンはロック・ハンドフェイズだけに出す。
  // 不具合#60: ローカルCPU戦は1クライアントが両席のフェイズを進めるため、CPU(C)のロック/ハンド
  // フェイズ中も currentPhase が "lock"/"hand" になり、人間の画面にスキップボタンが出てしまっていた。
  // そのフェイズの持ち主(phaseOwner)が疑似CPU対象（＝CPUが自動で進める席）の時は出さない。
  // 通常のオンライン/ホットシート（疑似CPU非対象）では isPseudoCpuTarget が常にfalseなので従来通り。
  // #181: 承認待ちの間はスキップもマイデッキも押せないよう、そもそも隠す。
  const approvalPending = isFinalLockApprovalPending();
  // #227（ユーザー報告2026-09-03「コノハナサクヤで相手を隣の罠に到達させている時に、自分の側に
  // スキップが表示されていた」）: カード効果の解決中（自分の手札効果の処理中／どこかで選択待ちの
  // 案内が出ている／返事待ちのモーダルが開いている）は、フェイズを進めるボタンを出さない。
  // 押せてしまうと、効果の途中でハンド/ロックフェイズが終わって次へ進み得る（#212 と同じ形の事故）。
  // 判定は phase-automation から見える範囲で完結させる（main.js を import すると循環するため、
  // 選択待ち・モーダルは「画面にその要素が出ているか」で見る。案内バーは #card-effect-picker-hint、
  // 返事待ちモーダルの背景は .so7-modal-backdrop＝#225 で付けた目印）。
  const busyResolving = (() => {
    if (handEffectBusy) return true;
    // 🔴【#892・続き909】**到達効果の処理中も出さない。** 報告「スキンティラの到達効果を
    //   処理してる最中に右下のスキップが出ていて押せてしまった」。#227 の3つ（手札効果・
    //   案内バー・返事待ちの覆い）は、**相手が CPU で委任が走っている間**はどれも立たない
    //   ——スキンティラの到達は「相手全員に、黄のカードを捨ててもよいか聞く」ので、
    //   数秒のあいだ画面には何も出ないまま押せてしまっていた。
    if (isArrivalBusyNow()) return true;
    try {
      // #234（2026-09-04・#227の対応で私が入れた回帰）: 案内バナー(#card-effect-picker-hint)は
      // **一度作られたらDOMに残り続け、.show の付け外しだけで見せ隠しする**要素。
      // display は block のままなので getClientRects() は常に矩形を返してしまい、
      // 「その対局で一度でも案内が出たら、以後スキップ/マイデッキのボタンが二度と
      // 出てこない」状態になっていた。実際の表示は .show が付いているかで判定する。
      const hint = document.getElementById("card-effect-picker-hint");
      if (hint?.classList.contains("show")) return true;
      // 返事待ちのモーダル（暗い背景つき）が出ている間も出さない。こちらは閉じる時に
      // DOMから取り除かれるが、念のため実際に見えているものだけを数える。
      for (const el of document.querySelectorAll(".so7-modal-backdrop")) {
        if (el.getClientRects().length) return true;
      }
    } catch {
      /* DOMが無い環境（テスト等）では判定しない */
    }
    return false;
  })();
  // 【総点検2026-09-06】次のフェイズの開始が予約されている間（＝このフェイズはもう終わって
  // いる）はボタンを出さない。マイデッキ側は下で myDeckDrawnThisPhase により同じ扱いになる。
  // 【#342・2026-09-09】ロックする札を選んだ後（＝ロックの演出が流れている間）は、この
  // フェイズでやることがもう済んでいるのにスキップボタンだけ残っていた。押しても何も
  // 得しないうえ「まだ何かできるのか」と迷わせるので隠す。判定はマイデッキボタン側
  // （#320）と同じ3つ——送信中／既にロック済み／ロックの代わりにマイデッキから引いた。
  const lockPhaseDone =
    currentPhase === "lock" &&
    (lockSubmitInFlight || myDeckDrawnThisPhase || hasPlacedNewLockThisPhase(phaseOwner ?? getSelfSeat()));
  // 🔴【#865・続き892】ユーザー要望「自動送りの時、ロックできるカードがないと自動で
  //   スキップされるけど、そういう時、右下のスキップボタンは非表示にできる？
  //   ハンドフェイズも同様です！」。押しても**自動で飛ぶのと同じ結果**にしかならないので、
  //   出す理由が無い（押せない約束を残さない＝#729 の家族）。
  //   🔴🔴 ⚠ **自動送りが OFF の時は今までどおり出す。** あの設定は
  //     「自分でスキップを押すまでフェイズを送りません。**ロックできる手札が無いこと等を
  //     相手に悟られません**」というもの——ここで隠すと、**隠したいことが見た目から分かって
  //     しまう**（設定の狙いを壊す）。
  //   ⚠ 判定はこのファイルの中の、**自動スキップが実際に使っているのと同じ関数**に聞く
  //     （条件を写すと必ずズレる）。
  const willAutoSkip = (() => {
    if (!isAutoPhaseSkipEnabled()) return false;
    const p = phaseOwner ?? getSelfSeat();
    if (!p) return false;
    if (currentPhase === "lock") return !hasLockableCard(p) && !canDrawFromMyDeck(p);
    // 🔴【#958・続き989】**自動スキップが実際に使っているのと同じ関数に聞く。**
    //   ここに条件を写していたせいで、門が2つ落ちて「隠すのに飛ばない」が起きていた。
    if (currentPhase === "hand") return ハンドの自動スキップの理由(p) !== null;
    return false;
  })();
  // 🔴【#951・続き985】**処理中は、消さずに『処理中』で出して押せなくする。**
  //   続き951 で「到達の行列に居る間も隠す」ようにしたら、ハンドフェイズで到達が
  //   3〜4件待たされている間（実測で10秒あまり）**ボタンが丸ごと消えた**
  //   ——報告「スキップボタンが出てこなくなりました」。
  //   ⚠ 押せなくするのは今までどおり（#926 のユーザー要望＝到達が終わるまで進ませない）。
  //     悪いのは**黙って消えること**なので、**理由が見える形**に変えるだけ。
  const 処理中を除けば出せる =
    (currentPhase === "lock" || currentPhase === "hand") &&
    !willAutoSkip &&
    !isPseudoCpuTarget(phaseOwner) &&
    !approvalPending &&
    !lockPhaseDone &&
    !isPhaseTransitionPending();
  const showSkip = 処理中を除けば出せる && !busyResolving;
  const 処理中で待たせる = 処理中を除けば出せる && busyResolving;
  btn.style.display = showSkip || 処理中で待たせる ? "block" : "none";
  btn.disabled = 処理中で待たせる;
  btn.classList.toggle("is-waiting", 処理中で待たせる);
  if (処理中で待たせる) btn.textContent = t("pa.skipWaiting");
  const state = getState();
  // マイデッキ戦: 自分のロックフェイズで、マイデッキに残りがあれば「マイデッキ (残枚数)」
  // ボタンを出す（ロックする代わりに1枚引ける）。オンライン専用。残枚数はサーバーの
  // "myDeck-<seat>" パイル（so7_game_piles_visibleが枚数だけ公開）から取る。
  const myDeckBtn = ensureMyDeckButton();
  const selfSeat = getSelfSeat();
  const myDeckCount = (state.piles?.[`myDeck-${selfSeat}`] || []).length;
  // オンラインだけでなく、ローカルの本気エイドス戦（マイデッキ戦）でも自分(A)のロックフェイズに
  // 出す（state.myDeckModeはオンライン or この本気エイドス戦でのみtrueなので、モードの緩和だけでよい）。
  const showMyDeck =
    (isOnlineMode() || isCpuBattleActive()) &&
    state.myDeckMode &&
    currentPhase === "lock" &&
    state.turnPlayer === selfSeat &&
    !isPseudoCpuTarget(phaseOwner) &&
    !approvalPending &&
    !busyResolving &&
    // 【#286/#288】このロックフェイズで既に引いた／既にロックした後は出さない
    // （フェイズの切り替えが待たされている間、ボタンだけ残って連打できてしまっていた）。
    !myDeckDrawnThisPhase &&
    !lockSubmitInFlight && // #320: 送信中はもう隠す（往復を待たない）
    !hasPlacedNewLockThisPhase(selfSeat) &&
    myDeckCount > 0;
  myDeckBtn.style.display = showMyDeck ? "block" : "none";
  if (showMyDeck) myDeckBtn.textContent = t("pa.myDeck", { n: myDeckCount });
  if (showSkip || !state.turnPlayer) {
    statusEl.style.display = "none";
  } else {
    statusEl.style.display = "block";
    // 【#?・2026-10-12】ユーザー要望「『相手のターンです』ではなく『○○のターンです』と
    // **名指し**にしてほしい」。4人対戦では「相手」が3人いるので、誰の番かが分からなかった。
    // 名前が取れない時（座席はあるのに名前が空＝参加直後など）だけ、従来の「相手のターンです」に
    // 落とす——名前のつもりで空文字が出ると「のターンです」になってしまうため。
    const myTurn = state.turnPlayer === getSelfSeat() && !isSpectatingGame(); // 観戦中は「見ている席」であって自分ではない（続き1230）
    const turnName = myTurn ? null : (getPlayerName(state.turnPlayer) || "").trim();
    let text =
      myTurn
        ? t("phaseautomation.L731")
        : turnName
          ? t("pa.turnOfNamed", { name: turnName })
          : t("phaseautomation.L731_2");
    // ユーザー要望「今相手が何のフェイズかをフェイズ案内板でわかるようにしたい」。案内板の
    // ボタン発光（updatePhaseGuideGlow）に加え、相手の手番中はこのターン表示にも相手の
    // 現在フェイズ名を添える（中継で受け取ったremotePhaseベース。まだ届いていなければ何も
    // 添えない）。
    if (!myTurn) {
      const shown = getDisplayedPhase();
      if (shown) text += t("pa.phaseParen", { name: phaseKatakana(shown) });
    }
    // ユーザー要望（続き92）「優先権譲渡アイコンの表示は自動処理モードでは非表示でいいと
    // 思います。その代わり優先権が相手にある間はその旨を右下の『自分のターン相手の
    // ターン』表示のところに表示した方が良い気がします」。優先権譲渡アイコン
    // （#priority-transfer-buttons、turn-timer.js）を自動処理モード中は隠す代わりに、
    // 優先権がturnPlayerと一時的に食い違っている間（接触の強制移動解決中・
    // スリカエ等の割り込み処理中等）だけ、ここに一言添える。一致している間（通常の
    // ほとんどの時間）は「自分のターンです」だけで十分なため表示しない。
    // 🔴【続き831】**待ちの行が同じ人を指しているなら、この添え書きは出さない**
    //   （「CPU が選んでいます…／自分のターンです（優先権はCPUにあります）」と2回言わない）。
    const 待つ相手 = state.turnPlayer ? getWaitingOnPlayer() : null;
    const 待ちを出す = !!待つ相手 && 待つ相手 !== getSelfSeat();
    if (
      isAutoProcessingEnabled() && state.priorityPlayer && state.priorityPlayer !== state.turnPlayer &&
      !(待ちを出す && state.priorityPlayer === 待つ相手)
    ) {
      // 同じ一文の中なので、こちらも名指しにする（片方だけ「相手」だと誰のことか分からない）。
      const prioName = state.priorityPlayer === getSelfSeat() ? null : (getPlayerName(state.priorityPlayer) || "").trim();
      text +=
        state.priorityPlayer === getSelfSeat()
          ? t("phaseautomation.L748")
          : prioName
            ? t("pa.priorityNamed", { name: prioName })
            : t("phaseautomation.L748_2");
    }
    // 🔴【続き831】**「◯◯ が選んでいます…」を、ターン表示の上の行に出す。**
    //   続き626 ではここに「（優先権は◯◯にあります）」と**添え書き**していたが、
    //   ユーザー報告「え？今何の時間？？」のとおり、かっこ書きでは弱かった。
    //   ⇒ **独立した1行**にして、言い方も「優先権」ではなく「選んでいます」にする
    //     （待っている人が知りたいのは、権利の所在ではなく**何待ちか**）。
    //   ⚠ 自分が選ぶ番の時は出さない（選ぶ画面がもう出ているので重ねて言わない）。
    //   ⚠ 自分の番かどうかに関わらず出す（カードを使った本人も「待っている側」になる）。
    // 🔴🔴【続き1000】**誰も選んでいないのに処理が続いている間も、理由を1行出す。**
    //   続き990 の実測で、白塔1枚の処理に **2分20秒**かかり、その間**画面には何も出て
    //   いなかった**（行列に最大11件が積まれ、5秒ごとに流されては積み直されていた）。
    //   「○○ が選んでいます…」は**誰かに委任している時だけ**出るので、
    //   **入れ子の到達が黙々と進んでいる時間**は無言のままだった＝「え？今何の時間？」
    //   （続き831 でこの行を作った時と同じ訴え）。
    //   ⚠ **新しい仕組みは作らない。** 出す所（この行）・文（続き985 のスキップボタンと
    //     同じ「カードの効果を処理中…」）・判定（`isArrivalBusyNow()`＝行列も数える）・
    //     貼り直す合図（到達の深さが0⇄0でないで変わった時に main.js が
    //     updateSkipButtonVisibility を呼ぶ＝続き910）は**全部もう在る**。
    //   ⚠ **自分の番でも相手の番でも出る**（この箱は turnPlayer が居れば出る。
    //     自分のロック/ハンドで押せる時はこの箱ごと隠れ、代わりにスキップボタンが
    //     同じ文を出す＝二重に言わない）。
    //   ⚠ **委任中は委任の方を優先**（「○○ が選んでいます…」の方が具体的）。
    const 効果の処理中 = !待ちを出す && isArrivalBusyNow();
    const 待ち行 = statusEl.querySelector(".pa-turn-waiting");
    const 本行 = statusEl.querySelector(".pa-turn-main");
    if (待ち行) {
      const 名 = 待ちを出す ? (getPlayerName(待つ相手) || "").trim() : "";
      待ち行.textContent = 待ちを出す
        ? (名 ? t("game.turnHint.waitingFor", { name: 名 }) : t("game.turnHint.waitingForOther"))
        : 効果の処理中
          ? t("pa.skipWaiting")
          : "";
      待ち行.style.display = 待ちを出す || 効果の処理中 ? "block" : "none";
    }
    if (本行) 本行.textContent = text;
    else statusEl.textContent = text; // 念のため（古い形の箱が残っていた時）
  }
  updateTurnHint();
}

// 🔴【B-2・2026-11-10】**「いま何をすればいいか」の1行**（画面の上端）。
//   ユーザー要望「フェイズ・優先権・割り込みと状態が多く、慣れるまで迷子になる。
//   画面のどこかに常に1行あるだけで、質問の多くが消えると思います」。
//
//   🔴 **出すのは自分の番の時だけ。** 相手の番は右下のターン表示が既に
//     「○○のターンです（ムーブ）」と名指しで出している——上にも出すと同じことを2回言う。
//   ⚠ 置き場所は**画面のちょうど中央ではない。** 実測（4人戦 1280x800）では、上端の
//     x777〜1267 に常駐のボタン列（オンライン状態・通貨・不具合報告・全画面・2D・
//     Discord・ヘルプ・ランキング・マイページ・行動ログ・⚙）が並び、x13〜210 に題字がある。
//     **空いているのは x210〜777** なので、その帯の中で中央寄せにする（CSS変数で動かせる）。
//     真ん中に置くと、4人戦では**奥の席の名前**（実測 x693〜759）とも重なる。
let turnHintEl = null;
function ensureTurnHintEl() {
  if (turnHintEl && turnHintEl.isConnected) return turnHintEl;
  turnHintEl = document.createElement("div");
  turnHintEl.id = "turn-hint-bar";
  document.body.appendChild(turnHintEl);
  return turnHintEl;
}
function updateTurnHint() {
  let el;
  try { el = ensureTurnHintEl(); } catch (err) { return; }
  const state = getState();
  let 文 = "";
  // ⚠【続き831】待ちの一言は**右下のターン表示の上の行**へ移した（ユーザー提案）。
  //   ここ（上端）は元どおり**自分の番の時だけ**にする——冒頭の決まりどおり、
  //   「今は誰の時間か」の答えを2か所で言わない。
  if (state.turnPlayer && state.turnPlayer === getSelfSeat()) {
    const shown = getDisplayedPhase();
    文 = shown ? t("game.turnHint." + shown) : t("game.turnHint.myTurn");
  }
  el.textContent = 文;
  el.style.display = 文 ? "block" : "none";
}

// フェイズ自動送りのON/OFFは葉モジュール（auto-phase-skip-setting.js）が持つ。ここでは
// その値を読み、変更時の副作用（ONに戻した瞬間に「することが無いフェイズ」を即スキップ
// させるための再評価）だけを購読して行う。値の所有をこのモジュールから外したのは、ボタン側
// （phase-guide.js）がphase-automation.jsをimportするとモジュール評価順が壊れて起動不能に
// なったため（auto-phase-skip-setting.js冒頭コメント参照）。
// 【B-2】言語を切り替えたら上端の1行も貼り直す（購読していないと前の言語のまま残る）。
try { onLangChange(() => { try { updateTurnHint(); } catch (err) {} }); } catch (err) {}

onAutoPhaseSkipChange((on) => {
  // ONに切り替えた瞬間、今いるフェイズが「することが無い」なら即スキップに入れるよう、
  // 自分の手番のロック/ハンドフェイズなら入り直して自動スキップ判定をやり直す（まだ
  // ロック/使用していなければ再入場は無害。詳細はenterPhaseの各自動スキップ分岐参照）。
  if (on && getState().turnPlayer === getSelfSeat() && (currentPhase === "lock" || currentPhase === "hand")) {
    enterPhase(currentPhase, getSelfSeat());
  }
  updateSkipButtonVisibility();
});

// --- フェイズの開始・進行 ---------------------------------------------------------------
// 【#266】フェイズの開始は reconcilePhaseAutomation 以外からも呼ばれる——自動スキップの
// 1.5秒タイマー（advancePhaseAfterSkip）・スキップボタン・マイデッキで引いた時・カード効果の
// 「このフェイズを終了する」。そのため reconcile 側だけを止めても、演出の最中にフェイズ告知が
// 出る経路が残る（実測でも残っていた）。**入口である enterPhase 自体**で待たせる。
// 待つ間の予約は1件だけ持ち、演出とお知らせが終わり次第そのフェイズを開始する。
let pendingEnterPhase = null;
let enterPhaseRetryTimer = null;
let enterPhaseDeferStartedAt = 0;
// 万一ゲートが下りない時の上限。演出は15秒で自力解除、お知らせも上限付きなので通常は届かないが、
// **フェイズが永久に始まらない方が実害が大きい**ので必ず抜ける（続き421と同じ考え方）。
const ENTER_PHASE_DEFER_MAX_MS = 8000;
// 【#276】手札効果の解決を待つ時の上限は長めに取る。効果は人が選ぶ時間も含むので8秒では
// 足りず（試練の儀式で実測14秒）、途中でフェイズが切り替わってしまう。handEffectBusy 自身が
// main.js のウォッチドッグ（#93/#214）で必ず解除されるので、ここが永久に待つことはない。
const ENTER_PHASE_DEFER_MAX_HAND_EFFECT_MS = 30000;
function enterPhaseDeferMaxMs() {
  return handEffectBusy ? ENTER_PHASE_DEFER_MAX_HAND_EFFECT_MS : ENTER_PHASE_DEFER_MAX_MS;
}

function phaseDisplayBusy() {
  // 【#270】フェイズ告知が出ている間は次のフェイズへ進まない。ユーザー報告「CPUがハンドフェイズを
  // スキップするとき、まだハンドフェイズモーダルが出ているのにムーブフェイズモーダルがラップして
  // くる」＝告知は 2.6 秒表示なのに自動スキップは 1.5 秒で次へ行くため、同じ場所に2枚重なっていた。
  // 上限（ENTER_PHASE_DEFER_MAX_MS）があるので、告知が消えなくても対局は止まらない。
  // 【#276】カード効果（手札効果）の解決中もフェイズを進めない。ユーザー報告「CPUがドムス・
  // ネロの効果を使って、その後ムーブフェイズをせずにターンを終わった」。ロック/ハンドの自動
  // スキップは1.5秒後に advancePhase() を予約する作りなので、**予約した後に効果が始まる**と、
  // 効果の最中にムーブフェイズが開始されてしまっていた（実測: 効果の開始1秒後にムーブ開始、
  // 効果が終わるのはその6秒後）。reconcilePhaseAutomation 側は前から handEffectBusy を見て
  // 止まっていたが、**入口である enterPhase の予約経路だけが素通り**していた（続き427と同じ
  // 「別の処理が直後に走ることを前提にした担保」の形）。
  return isBoardAnimationPlaying() || isNoticeQueueBusy() || isPhaseAnnounceVisible() || handEffectBusy;
}

function scheduleEnterPhaseRetry() {
  if (enterPhaseRetryTimer) return;
  enterPhaseRetryTimer = setTimeout(() => {
    enterPhaseRetryTimer = null;
    const next = pendingEnterPhase;
    if (!next) return;
    if (setupRevealActive || (phaseDisplayBusy() && Date.now() - enterPhaseDeferStartedAt < enterPhaseDeferMaxMs())) {
      scheduleEnterPhaseRetry();
      return;
    }
    pendingEnterPhase = null;
    enterPhase(next.phase, next.player);
  }, 150);
}

function enterPhase(phase, player) {
  // 【続き1225・#1127】説明を読んでいる間（setupRevealActive）は、上限なしで待つ。外すのは必ず説明の側。
  if (setupRevealActive || (phaseDisplayBusy() && (!enterPhaseDeferStartedAt || Date.now() - enterPhaseDeferStartedAt < enterPhaseDeferMaxMs()))) {
    if (!enterPhaseDeferStartedAt) enterPhaseDeferStartedAt = Date.now();
    pendingEnterPhase = { phase, player };
    scheduleEnterPhaseRetry();
    return;
  }
  if (enterPhaseDeferStartedAt) {
    logAction("diag-phase-deferred", { waited: Date.now() - enterPhaseDeferStartedAt, phase, player, via: "enter" });
    enterPhaseDeferStartedAt = 0;
  }
  pendingEnterPhase = null;
  enterPhase__inner(phase, player);
}

// 【#284】「このフェイズを終了する」（役人・なないろの巨光・ザ・ギャンブル）等でフェイズは
// もう終わっているのに、中央が塞がっていて次のフェイズの開始が待たされている間、
// currentPhase は前のフェイズのまま残る。その窓でCPUがロック/手札効果を続けてしまっていた
// （ユーザー報告「CPUが役人を使った後フェイズは終了するはずなのにドムスネロを使っていた」）。
// 「フェイズが実際に切り替わること」に頼らず、**切り替えの予約が入っているか**そのもので
// 判定できるようにする（続き427・#272 で学んだ形＝『1回だけ』の制約を、別の処理が直後に
// 走ることを前提にして担保しない）。
export function isPhaseTransitionPending() {
  return !!pendingEnterPhase;
}

function enterPhase__inner(phase, player) {
  lockAdvanceGraceUntil = 0; // 【#267】次のフェイズへ進んだら猶予は用済み
  // 前のフェイズのスキップモーダルがまだ残っていれば、新しいフェイズの表示
  // （スキップモーダルであれ通常のannouncePhase()トーストであれ）とかぶらないよう
  // ここで必ず消す（詳しい経緯はdismissSkipModal()のコメント参照）。
  dismissSkipModal();
  const prevPhase = currentPhase;
  currentPhase = phase;
  phaseOwner = player; // このフェイズがどの席のものか（ターン境界のリセット判定に使う。#19）
  phaseTurnNumber = getState().turnNumber ?? null; // 【続き1097】どのターンのものか
  onPhaseStart?.(phase, player);
  // 🔴【B-2・2026-11-10】**案内板の発光は currentPhase と同じ所で更新する。**
  //   それまでは下の announcePhase() の後にしか無く、**自動でスキップされるフェイズ**
  //   （ロックできる札が無い／使える手札が無い）は早期 return でそこへ辿り着かなかった。
  //   実測（iPhone相当・自分の手番・CPU戦）: getCurrentPhase() が lock→hand→move と進むのに、
  //   光っていたのは **move だけ**。lock と hand の間は**どこにも印が出ていなかった**
  //   ＝「いま何をすればいいか」がいちばん分かりにくい瞬間に、案内板が無言だった。
  //   ⚠ 下の updatePhaseGuideGlow() はそのまま残す（二度呼んでも同じ結果＝無害）。
  updatePhaseGuideGlow();
  if (phase === "lock") lockedIdsAtPhaseStart = getLockedTokenIds(player);
  if (phase === "lock") myDeckDrawnThisPhase = false; // 【#286/#288】ロックフェイズごとに1回だけ
  if (phase === "move") {
    moveActionTaken = false;
    moveStepsUsed = 0; // 【#722】歩数も戻す
  }
  // 黒の契約の烙印の★(a): lock→hand へ移る時、このロックフェイズに新規ロックが1枚も無ければ
  // （＝ロックしなかった）、烙印所持者は1枚ドローしてよい（main.js側で任意モーダル、fire-and-forget）。
  // 新規ロックの有無は開始時スナップショット(lockedIdsAtPhaseStart)との差分で見る（枚数ではなくid集合。
  // reconcilePhaseAutomationのplacedNewLock判定と同じ理由）。ロックして進んだ場合はここは通らない
  // （その場合★(b)が発動する）ので二重発動しない。
  if (prevPhase === "lock" && phase === "hand") {
    const nowLocked = getLockedTokenIds(player);
    let placedNewLock = false;
    for (const id of nowLocked) {
      if (!lockedIdsAtPhaseStart.has(id)) {
        placedNewLock = true;
        break;
      }
    }
    if (!placedNewLock) contractBrandOnLockPhaseEnded?.(player);
  }

  // ユーザー要望「手札がないロックフェイズを自動でスキップしてください。その際その旨を
  // モーダルで伝えてください」。ハンドフェイズは「手札に何もない」時、ロックフェイズは
  // 「ロックできるカードが1枚も無い」時（手札はあっても、なないろの欠片だけ・
  // 既に埋まっている色しか無い等の場合を含む——ユーザー指摘、hasLockableCard参照）に、
  // 通常のフェイズ告知は出さずスキップの旨だけモーダルで伝えて次へ進む。
  // 自動スキップがOFFのときは、することが無いフェイズでも自動では飛ばさず、通常通り
  // フェイズを開始してプレイヤーの手動スキップを待つ（ユーザー要望の情報秘匿目的）。
  if (isAutoPhaseSkipEnabled()) {
    // 【情報秘匿】スキップの理由モーダル（「ロックできるカードが無いため…」等）は、その席の
    // 手札事情を明かす。CPU戦では自分(A)だけでなくCPU(C)の番も駆動するため、CPUの番でこの
    // モーダルを出すと「CPUがロックカードを持っていない」ことが相手（＝あなた）にバレてしまう
    // （ユーザー報告）。よってモーダルは自分(getSelfSeat)の席のフェイズの時だけ出し、他席
    // （CPU/相手）は無言でスキップする（フェイズを飛ばす動作自体は同じ）。
    const isMine = player === getSelfSeat();
    // #68: マイデッキ戦では「ロックする代わりにマイデッキから1枚引く」選択があるため、
    // ロックできるカードが無くてもマイデッキに残りがあればロックフェイズを飛ばさない
    // （引く機会を奪わない）。マイデッキも空なら従来通りスキップ。
    if (phase === "lock" && !hasLockableCard(player) && !canDrawFromMyDeck(player)) {
      if (isMine) showPhaseSkipModal(t("phaseautomation.L815"));
      advancePhaseAfterSkip();
      return;
    }
    // ハンドフェイズの自動スキップは、ロック済みのファースト/エターナルが使える場合は
    // 行わない（手札が空/使えなくてもロック済みのF/Eをハンドフェイズで使えるため。
    // ユーザー指摘、hasUsableLockedFirstOrEternal参照）。
    // 🔴【#958・続き989】判断は ハンドの自動スキップの理由() の1か所だけ。
    const 自動スキップの理由 = phase === "hand" ? ハンドの自動スキップの理由(player) : null;
    if (自動スキップの理由) {
      if (自動スキップの理由 === "empty") {
        // 【2026-09-07】文字のモーダルが出るだけで、**手札エリア自体には何も起きて
        // いなかった**。空になった自分の手札エリアを一度だけ淡く光らせて、「ここが
        // 空だから飛ばされた」を目で分かるようにする（0.9秒で消える見た目だけの印）。
        if (isMine) {
          try {
            const el = document.querySelector(`.hand-area[data-player="${player}"]`);
            if (el) {
              el.classList.remove("is-hand-empty-flash");
              void el.offsetWidth; // 連続で起きた時も必ず再生し直す
              el.classList.add("is-hand-empty-flash");
              setTimeout(() => el.classList.remove("is-hand-empty-flash"), 1000);
            }
          } catch (err) {
            /* 見た目だけなので失敗しても進行には影響しない */
          }
        }
      }
      // 理由ごとの文言（反応時専用だけの時は専用文言、それ以外の「使えない」は一般的な文言）。
      if (isMine) {
        showPhaseSkipModal(
          t(
            自動スキップの理由 === "empty"
              ? "phaseautomation.L824"
              : 自動スキップの理由 === "reactive"
                ? "phaseautomation.L829"
                : "phaseautomation.L837",
          ),
        );
      }
      advancePhaseAfterSkip();
      return;
    }
  }

  // 🔴【続き1178】動き終わって、あとはターンが移るのを待つだけの復元では、案内を出さない。
  //   オンラインではサーバーの返事を待つ間に復元が走り、終わったはずの人の「MOVE フェイズ」が
  //   次の人のターン表示に重なって出ていた。
  const alreadyMoved = phase === "move" && restorableTurnPhase(player)?.moveActionTaken;
  if (!alreadyMoved) announcePhase(phase);
  // フェイズ移行も「行動」として扱いタイマー回復（ユーザー要望2026-08-16）。自動スキップで
  // 飛ばされたフェイズは上のearly-returnでここに来ないため、実際に開始したフェイズでのみ発火。
  // 優先権保持者本人＝このフェイズの持ち主の時だけ（委譲中に誤って相手の時間を回復しない）。
  if (getState().priorityPlayer === player) notifyPlayerDecisionHelper?.();
  updatePhaseGuideGlow();
  broadcastMyPhase(); // 相手の案内板にも自分のフェイズを反映（オンライン時のみ）
  updateSkipButtonVisibility();
  if (phase === "lock") updateLockPhaseHandHighlight(player);
  else clearLockHandHighlight();
  // #167: hand / move に入ったことを共有ステートに残す（reconcileMovePhaseより先に記録して、
  // 移動の自動処理が走る前でも「ロックは済んでいる」ことが確実に残るようにする）。
  if (phase === "hand" || phase === "move") persistTurnPhase(player, phase, false);
  if (phase === "move") reconcileMovePhase(player);
}

function advancePhase() {
  const idx = PHASES.indexOf(currentPhase);
  if (idx === -1 || idx === PHASES.length - 1) return;
  // ローカルCPU戦ではCPU(C)のフェイズも進めるため、自分の席固定ではなく駆動対象席へ進める
  // （通常プレイでは getAutoDriveSeat() は自分の席を返すので従来通り）。
  enterPhase(PHASES[idx + 1], getAutoDriveSeat());
}

// なないろの巨光・スラム上がりの役人・ザ・ギャンブルの手札効果「このフェイズを
// 終了する。」用。カード効果側から強制的に次のフェイズへ進める（通常の
// reconcilePhaseAutomation()による「手札が空になったら」等の自然な進行を待たず、
// 即座に終了する）。
export function forceEndCurrentPhase() {
  advancePhase();
}

// 🔴【続き964】オプションの「🚨 動かなくなった時」用。**ふだんの門を全部迂回して**次のフェイズへ進める。
//   ⚠ すぐ上の forceEndCurrentPhase（カード効果の「このフェイズを終了する。」）とは**別物**。
//     あちらは enterPhase を通るので、演出・お知らせ・手札効果の最中は**待たされる**
//     （phaseDisplayBusy）。緊急用は**その待ちそのものが原因で止まっている時**に押されるので、
//     待たずに即座に切り替える＝ enterPhase__inner を直に呼ぶ。
//   ⚠ 進めるのは**自分（駆動対象席）のフェイズだけ**。スキップボタンを押したのと同じ範囲で、
//     相手の進行には触らない。
//   戻り値（呼ぶ側が文言を選ぶのに使う。**何も起きなかった時に黙らない**ため）:
//     "advanced" 進めた ／ "flushed" 予約されたまま待たされていた切り替えを即座に流した
//     "last" ムーブ＝最後のフェイズなので、ここから先はターン終了 ／ "none" フェイズが始まっていない
export function emergencyAdvancePhase() {
  // ① 次のフェイズの開始が**予約されたまま**待たされている（#926 の形）なら、それを流す。
  //    この時に advancePhase() を呼んでも、currentPhase は前のフェイズのままなので
  //    同じ予約をもう一度入れるだけ＝また待たされる。だから予約の方を先に片付ける。
  if (pendingEnterPhase) {
    const next = pendingEnterPhase;
    pendingEnterPhase = null;
    enterPhaseDeferStartedAt = 0;
    if (enterPhaseRetryTimer) {
      clearTimeout(enterPhaseRetryTimer);
      enterPhaseRetryTimer = null;
    }
    logAction("diag-emergency-phase", { kind: "flush", phase: next.phase, player: next.player, blocker: describeCenterBlocker?.() ?? null });
    enterPhase__inner(next.phase, next.player);
    return "flushed";
  }
  const idx = PHASES.indexOf(currentPhase);
  if (idx === -1) {
    logAction("diag-emergency-phase", { kind: "none", currentPhase });
    return "none";
  }
  if (idx === PHASES.length - 1) {
    logAction("diag-emergency-phase", { kind: "last", currentPhase });
    return "last";
  }
  logAction("diag-emergency-phase", { kind: "advance", from: currentPhase, to: PHASES[idx + 1], blocker: describeCenterBlocker?.() ?? null });
  enterPhase__inner(PHASES[idx + 1], getAutoDriveSeat());
  return "advanced";
}

function clearPhase() {
  lockAdvanceGraceUntil = 0;
  if (currentPhase === null) return;
  currentPhase = null;
  phaseOwner = null;
  phaseTurnNumber = null;
  broadcastMyPhase(); // 自分のフェイズが終わった（＝手番が移る）ことを相手の案内板へも反映
  updatePhaseGuideGlow();
  updateSkipButtonVisibility();
  clearMovableHighlights();
  clearLockHandHighlight();
}

// render()のたびに呼ばれ、今のフェイズで「もう次へ進めるか」を判定する。
// カード効果自動処理と同じ「呼び出し元(main.js)がrender()の末尾で毎回呼ぶ」設計
// （remote-move-animator.jsのreapplyActiveHighlights等と同じ考え方）。
// 【#266】演出・お知らせで待たされた時に、終わり次第もう一度 reconcile を呼ぶための小さな見張り。
// reconcilePhaseAutomation() は render()（＝状態の変化）をきっかけに呼ばれる作りなので、待って
// いる間に何も起きないと**そのまま止まってしまう**（続き407で踏んだのと同じ形）。二重に走らない
// よう1本だけ動かす。
let reconcileRetryTimer = null;
// 【#267】ロックを検知してから次のフェイズへ進むまでの、ごく短い猶予（ロック演出が
// 立ち上がるのを待つだけ。詳しくは下の placedNewLock の分岐のコメント）。
const LOCK_ADVANCE_GRACE_MS = 400;
let lockAdvanceGraceUntil = 0;
// 待たされた時間を1回だけ記録する（ユーザー要望「表示タイミングをログに出るように」）。
// 【続き454・重要】この待ちの上限。オンラインの自動対戦を決着まで回したところ、turn 9 で
// `diag-phase-deferred {waited:86828, via:"reconcile"}` ＝**86.8秒**フェイズが進まない停止を
// 掴まえた。理由は毎回 reason:"modal"（＝返事待ちのモーダルの背景が閉じずに残っていた）で、
// お知らせは1件ずつ10秒待って諦める作りなので、溜まった件数ぶん直列に待ち続けていた。
// 下の待ちには**上限が無かった**（「演出もお知らせも上限付きなので止まらない」と書いていたが、
// お知らせが次々に積まれる限り isNoticeQueueBusy() は真のままで、その前提が崩れていた）。
// この待ちは**見せる順番を整えるためだけ**のもので、破っても起きるのは「フェイズ告知が
// お知らせと重なる」という見た目の乱れだけ。**対局が止まる方が実害が桁違いに大きい**ので、
// 必ず上限で先へ進める（enterPhase 側は前から同じ考え方で上限付きにしてある）。
// 16秒にしてあるのは、演出の自動解除（anim-gate の STUCK_MS = 15秒）より後に効かせるため
// ——本当に演出が固まっている場合は、まずあちらの解除を待ってから進みたい。
const RECONCILE_DEFER_MAX_MS = 16000;
let reconcileDeferStartedAt = 0;
function scheduleReconcileRetry() {
  if (!reconcileDeferStartedAt) reconcileDeferStartedAt = Date.now();
  if (reconcileRetryTimer) return;
  reconcileRetryTimer = setTimeout(() => {
    reconcileRetryTimer = null;
    reconcilePhaseAutomation();
  }, 200);
}

// 🔴🔴【#942/#954・続き988】**中央の見せ場（色者など）が出ている間は、自動で先へ進めない。**
//   報告「色者演出途中にCPUのターンになっちゃってます」（#954＝#942 の2回目）。
//   #954 のログ: 見せ場が出た **1.9秒後**に CPU がロックを始めていた。
//   待ちが解けたのは時間切れではなく、盤の演出もお知らせの行列も空になったから
//   ——**色者の見せ場はそのどちらでもない。**
// ⚠ 印は続き950 の「占めている物が自分から名乗る」仕組みをそのまま使う
//   （新しい見せ場を足しても、印を付けるだけでここにも効く＝#477 の家族を作らない）。
// 🔴 ⚠ **上限つき。** 見せ場が閉じないと止まったまま戻らなくなる（#926・続き981 の家族）
//   ので、超えたら諦めて進み、**何がふさいでいたのかを名前で残す。**
const 中央で待つ上限ms = 12000;
let 中央が塞がり始めた = 0;
function 中央の見せ場で待つか() {
  if (!isCenterBusyNow()) {
    中央が塞がり始めた = 0;
    return false;
  }
  const 今 = Date.now();
  if (!中央が塞がり始めた) 中央が塞がり始めた = 今;
  const 待った = 今 - 中央が塞がり始めた;
  if (待った > 中央で待つ上限ms) {
    中央が塞がり始めた = 0;
    logAction("diag-center-wait-timeout", { waited: 待った, blocker: describeCenterBlocker() });
    return false;
  }
  return true;
}

// 🔴🔴【#971・#964・続き996】ゲート侵攻の列を待つ上限（上の門の説明参照）。
const ゲート侵攻で待つ上限ms = 150000;
let ゲート侵攻が塞がり始めた = 0;
function ゲート侵攻で待つか() {
  if (!isGateInvasionQueueActive()) {
    ゲート侵攻が塞がり始めた = 0;
    return false;
  }
  const 今 = Date.now();
  if (!ゲート侵攻が塞がり始めた) ゲート侵攻が塞がり始めた = 今;
  const 待った = 今 - ゲート侵攻が塞がり始めた;
  if (待った > ゲート侵攻で待つ上限ms) {
    ゲート侵攻が塞がり始めた = 0;
    logAction("diag-gate-invasion-wait-timeout", { waited: 待った });
    return false;
  }
  return true;
}

// 🔴【#956・続き988】同じ理由を何度も書かないための覚え（下の diag-automation-idle）。
let 前に残した自動処理の止まり理由 = null;

// 🔴🔴【#1111・続き1220】**前のターンのフェイズは、どの待ちよりも先に片づける。**
//   CPU戦では1つの画面が両方の席を動かすので、番が移っても currentPhase="move"・「もう動いた」の印が残る。
//   下の片づけは「中央の見せ場を待つ」などの後ろに在り、見せ場が出たまま番が移ると届かなかった。
//   その間に main.js が「もう動いたのにターンが終わっていない」と見て、**CPUの番を丸ごと終わらせていた**。
function 片づける_前のターンの残り() {
  if (currentPhase === null) return;
  const s = getState();
  const 番が違う = phaseTurnNumber !== null && (s.turnNumber ?? null) !== phaseTurnNumber;
  if (!番が違う) return;
  logAction("diag-phase-stale-cleared", { phase: currentPhase, owner: phaseOwner, from: phaseTurnNumber, turn: s.turnNumber ?? null });
  pendingEnterPhase = null; // 前のターンで予約したフェイズも、もう始めない
  enterPhaseDeferStartedAt = 0;
  clearPhase();
}

export function reconcilePhaseAutomation() {
  // 続き76の修正: 以前はupdateSkipButtonVisibility()（スキップボタン/「自分の
  // ターンです」表示の更新）がclearPhase()の中、それも「currentPhaseが既に
  // nullでない時だけ」という早期returnの内側からしか呼ばれていなかったため、
  // 一度も自動処理が有効化されないまま（＝shouldBeActiveが最初からずっとfalseの
  // まま）の対局では、この2つのDOM要素自体が一度も生成されず、「自分のターンです/
  // 相手のターンです」がどのプレイヤーの画面にも一切表示されないままになっていた。
  // render()のたびに呼ばれるこの関数の先頭で、shouldBeActiveの判定に関係なく
  // 毎回呼び直すようにする（軽量なDOM表示切り替えのみのため負荷は無視できる）。
  updateSkipButtonVisibility();
  // 🔴🔴【#967・続き999】**案内板の発光も、ここで毎回貼り直す。**
  //   これまで `updatePhaseGuideGlow()` を呼ぶ道は3つだけだった——①自分がフェイズに
  //   入った時 ②自分のフェイズが終わった時 ③相手のフェイズ変更の中継を受け取った時。
  //   どれも「**変わった瞬間**」なので、**再読み込みして戻ってきた直後には1つも起きない**
  //   ＝①の記録から読めるようになっても（上の getDisplayedPhase）、貼り直す合図が無い。
  //   ⇒ すぐ上の updateSkipButtonVisibility と**まったく同じ理由・同じ形**で、
  //     shouldBeActive の判定に関係なく毎回呼ぶ（続き76 の判断をそのまま踏襲）。
  //   ⚠ 中身は class の付け外しと1行の文字だけ（updateTurnHint も textContent と
  //     display だけ）＝何度呼んでも同じ結果になるので、render 毎でも負荷は無視できる。
  //   ⚠ 例外で進行を止めない（上の注 190〜200 と同じ理由。見せ隠しは進行と無関係）。
  try {
    updatePhaseGuideGlow();
  } catch (err) {
    console.error("updatePhaseGuideGlow failed", err);
  }
  // ユーザー報告#9「エターナル演出が始まると同時くらいに次のターンへ移ってしまう。演出を
  // 最後まで見てから移行すべき」。ゲート侵攻の一連の演出（手札奪取→エターナル獲得→帰還）は
  // gate-invasion-modal.jsのキューで再生され、その間 isGateInvasionQueueActive() が true になる。
  // ターンはサーバー側で侵攻とまとめて進むため、演出中に既に turnPlayer が次の人になっている
  // ことがあり、その状態でフェイズ自動進行を回すと、演出が終わる前に次のターンのロック/移動
  // 自動処理（＝実質的な「ターンが移った」挙動）が始まってしまう。演出キューが空になるまでは
  // フェイズ自動進行を進めない（clearPhase()はせず、そのまま待つだけにして表示のちらつきを避ける）。
  // 🔴🔴【#971・#964・続き996】**上限つきにした。**
  //   報告「ムーブフェイズで動けなくなった」「画面が更新されない」。この門は**上限が無く**、
  //   ゲート侵攻の列が何かの理由で片付かないと、**自分の手番なのに何も起きないまま戻らない**。
  //   #971 では奪われる側が「儀式が終わるまで」の目隠しの待ちで2分止まり、その間ここで
  //   丸ごと止まっていた（原因そのものは main.js 側で直したが、**未知の詰まりに対する網**が
  //   要る——RECONCILE_DEFER_MAX_MS の注と同じ考え方で、**対局が止まる方が実害が桁違い**）。
  // ⚠ 上限は**長め（150秒）**にする。奪取の儀式は人が1枚ずつめくるもので、攻撃側の放置も
  //   90秒まで待つ作りなので、短い上限は**正しい儀式を途中で切る**＝新しい不具合になる。
  // ⚠ 超えたら**何がふさいでいたかを残して**先へ進む。
  片づける_前のターンの残り(); // 🔴 どの「待ち」よりも前（下の待ちで帰る前に必ず片づける）
  if (ゲート侵攻で待つか()) return;
  // #181: 最後のロックの承認待ちの間は、どのクライアントでもフェイズ自動進行を進めない
  // （承認が終われば pendingFinalLock が消えて自然に再開する）。
  if (isFinalLockApprovalPending() || hasAnyoneWon()) {
    // 【続き1178】出ている途中のフェイズの案内も片づける（最後のロックの窓と勝利の演出に重なっていた）
    document.querySelectorAll(".phase-announce-toast").forEach((el) => el.remove());
  }
  if (isFinalLockApprovalPending()) return;
  // 🔴🔴【#908・続き930】**到達効果の処理中はフェイズを自動で進めない。**
  //   報告「ジャンプ台を足元に置いた後、**到達効果が発動する前に自動でムーブフェイズに
  //   いっちゃった**」。#898（続き910）で直したのは**スキップのボタンを出さない**方だけで、
  //   **自動送り**にはこの門が無かった——押さなくても勝手に進んでいた。
  // ⚠ `clearPhase()` はせず**待つだけ**（上の2つと同じ形。表示のちらつきを避ける）。
  // ⚠ 到達が終われば main.js が深さの変わり目でこの関数を呼び直す（続き910 で
  //   updateSkipButtonVisibility を呼んでいる所と同じ4か所）。render のたびにも走るので、
  //   **待ち続けることはない**。
  if (isArrivalBusyNow()) return;
  // 🔴🔴【#942/#954・続き988】色者などの見せ場が中央に出ている間は進めない（上の箱）。
  // ⚠ clearPhase() はせず**待つだけ**（上の3つと同じ形。表示のちらつきを避ける）。
  // 【#1098】相手が割り込みを考えている／使っている間も進めない（途切れれば自然に解ける）。
  if (中央の見せ場で待つか() || getInterruptHoldPlayer()) {
    scheduleReconcileRetry();
    return;
  }
  // ローカルCPU戦ではCPU(C)の番も駆動対象にする（それ以外は自分の席）。
  const player = getAutoDriveSeat();
  // ユーザー報告（続き86）「勝利後、まだ盤面のタイマーが止まらず自動処理が継続
  // されてしまっている」。誰かが既に勝利していれば、以後のフェイズ自動進行
  // （ロック/移動の自動ハイライト・自動ドロー・自動ターン終了等）は一切不要
  // なため、以降は完全に停止する。
  // 観戦者は読み取り専用（座席を持たず操作もしない）ため、フェイズ自動処理は一切走らせない。
  const shouldBeActive = !hasAnyoneWon() && !isSpectatingGame() && isAutoProcessingEnabled() && getState().turnPlayer === player;
  if (!shouldBeActive) {
    // 🔴【#956・続き988】**止まった理由を残す。** ここが false になる道は4つあり、
    //   **どれも画面には何も出ない**。#956 は「決着済み」が連戦に持ち越されて
    //   **49秒フェイズが始まらなかった**のに、ログに手がかりが1行も無かった。
    // ⚠ **自分の手番なのに動かない時だけ**書く（相手の手番で止まっているのは当たり前）。
    // ⚠ 理由が変わった時だけ書く（この関数は render のたびに呼ばれる）。
    if (getState().turnPlayer === player) {
      const 理由 = hasAnyoneWon()
        ? "決着済み"
        : isSpectatingGame()
          ? "観戦"
          : !isAutoProcessingEnabled()
            ? "自動処理オフ"
            : "不明";
      if (理由 !== 前に残した自動処理の止まり理由) {
        前に残した自動処理の止まり理由 = 理由;
        logAction("diag-automation-idle", { 理由, turn: getState().turnNumber, player });
      }
    } else {
      前に残した自動処理の止まり理由 = null;
    }
    // 🔴【続き996】**待ち時間の計りをここで戻す。** この道は「相手の手番の間」ずっと通るので、
    //   戻さないと reconcileDeferStartedAt が**何分も前のまま**残り、次に自分の手番が来た時
    //   の diag-phase-deferred / diag-phase-defer-timeout が**他人の手番まで含んだ嘘の秒数**を
    //   報告する（#971 の調査で 131秒・165秒という値が出て、実際の停止と取り違えかけた）。
    //   しかも16秒の猶予を使い切った扱いになり、**待つべき場面で待たなくなる**。
    reconcileDeferStartedAt = 0;
    clearPhase();
    return;
  }
  前に残した自動処理の止まり理由 = null;
  // 不具合#19: ローカルCPU戦ではA/C両方の席を駆動するため shouldBeActive が常にtrueになり、
  // 「相手の番の間にshouldBeActive=falseでclearPhaseされる」という通常のターン境界リセットが
  // 起きない。その結果、前のターンのcurrentPhase（例:"move"＋moveActionTaken）が残ったまま
  // 次のターンに入り、computeShouldEmphasizeが即trueになって延々とターンが自動終了し続けて
  // いた。フェイズの持ち主(phaseOwner)が今の駆動対象(player)と食い違っていたら、新しいターンの
  // 先頭としてリセットする（通常プレイではplayerは常に自分なので発火せず無害）。
  if (currentPhase !== null && phaseOwner !== null && phaseOwner !== player) {
    clearPhase();
  }
  // 🔴🔴【続き1097】**席が1つしかない対局（詰め7シェイズ＝一人用）では、上の片付けが
  //   一度も走らない。** phaseOwner はいつも自分なので `phaseOwner !== player` が
  //   永遠に偽になり、前のターンの currentPhase="move" ＋ moveActionTaken が残ったまま
  //   次のターンに入る ⇒ computeShouldEmphasize() が即 true になって、**何も起きない
  //   ターンが猛スピードで流れ続ける**（実測: ターン1 → 18 → 27。不具合#19 とまったく
  //   同じ形で、**席が変わらない場合だけ網から漏れていた**）。
  //   ⇒ **ターン番号が変わっていたら**、席が同じでも新しいターンの先頭として片付ける。
  //   ⚠ 複数人の対局では、ターンが変われば席も変わるので上の行が先に片付ける
  //     ＝この行は**何も変えない**（clearPhase は冪等）。
  if (currentPhase !== null && phaseTurnNumber !== null && (getState().turnNumber ?? null) !== phaseTurnNumber) {
    clearPhase();
  }
  // 【#266/#267】ユーザー報告「フェイズの切り替えが演出中（ロック演出とか）に起きます。ミニモーダルが
  // 中央に出ているときにもフェイズが切り替わります」。盤面の演出（ロックの刻印・到達のオーラ・
  // 接触のタックル・駒の移動）が再生中、または中央のお知らせがまだ出ている間は、フェイズを
  // 進めない。上のゲート侵攻の待ちと**まったく同じ形**（clearPhase はせず、ただ待つ）。
  // 演出もお知らせも上限付きで必ず終わる（anim-gate.js の STUCK_MS / 各お知らせの hold）ので、
  // ここで対局が止まることはない。終わったら scheduleReconcileRetry が呼び直す。
  //
  // 【#267・重要】この待ちは**上の「前のターンの残骸を片付ける」処理より後**に置くこと。
  // #266 で最初これを関数の先頭付近（ゲート侵攻の待ちの直後）に置いたところ、待っている間は
  // 上の不具合#19の後始末（phaseOwner が変わったら clearPhase）まで飛ばしてしまい、**前のターンの
  // currentPhase="move"＋moveActionTaken が残ったまま**次のターンに入っていた。すると
  // computeShouldEmphasize() が即 true になって自動ターン終了が1.5秒ごとに走り続け、
  // 何も起きないターンが猛スピードで流れる（ユーザー報告「プレゼントに到達した後とか、
  // CPUの処理をゆっくりに設定しているのにすごく早く感じる」＝プレゼントは全員がドローするので
  // お知らせが並び、その間ずっとこの早期returnに入っていた）。
  if (setupRevealActive) return; // 【続き1225】説明の間はフェイズを進めない。解けた時に、ここへ呼び直される
  if (isBoardAnimationPlaying() || isNoticeQueueBusy()) {
    const waitedSoFar = reconcileDeferStartedAt ? Date.now() - reconcileDeferStartedAt : 0;
    if (waitedSoFar < RECONCILE_DEFER_MAX_MS) {
      scheduleReconcileRetry();
      return;
    }
    // 上限に達した＝何かが閉じずに残っている。諦めて先へ進みつつ、**何がふさいでいたのか**を
    // 名前で残す（次に同じ停止が報告された時、推測せずに原因のモーダルを特定できるように）。
    logAction("diag-phase-defer-timeout", {
      waited: waitedSoFar,
      anim: isBoardAnimationPlaying(),
      notice: isNoticeQueueBusy(),
      blocker: describeCenterBlocker(),
    });
  }
  if (reconcileDeferStartedAt) {
    const waited = Date.now() - reconcileDeferStartedAt;
    reconcileDeferStartedAt = 0;
    if (waited >= 300) logAction("diag-phase-deferred", { waited, phase: currentPhase, via: "reconcile" });
  }
  if (currentPhase === null) {
    // 「○○のターン」トースト・「スタートプレイヤー決定」モーダル表示中はフェイズ開始
    // （LOCKフェイズ告知）を待たせる。setTurnAnnounceActive(false)/
    // setSetupRevealActive(false)で改めてreconcilePhaseAutomation()が呼ばれるので、
    // 表示が消え次第ここに戻ってくる。
    if (turnAnnounceActive || setupRevealActive) return;
    if (isWaitingForTurnEnd()) return; // 【続き1178】ターンを終えて返事待ち。ムーブフェイズへ戻さない
    // #167: 再読み込みで戻ってきた時は、共有ステートに残っているフェイズから再開する
    // （記録が無い＝まだロックフェイズの人、または前のターンの記録なら従来通りロックから）。
    const restored = restorableTurnPhase(player);
    if (restored) {
      if (!isOnlineMode()) 起こした記録 = restored;
      enterPhase(restored.phase, player);
      if (restored.phase === "move" && restored.moveActionTaken) markPhaseMoveActionTaken("restore");
      return;
    }
    enterPhase("lock", player);
    return;
  }
  if (currentPhase === "lock") {
    // 開始時に無かった新しいロックidが1枚でも増えていれば（＝このフェイズで新規にロック
    // した）次へ進む。枚数比較ではなくid集合の差分で見るのは、ゴメンナサイで別の1枚を
    // 同時に奪われても「新しくロックした」事実を取りこぼさないため（上のlockedIdsAtPhaseStart
    // コメント参照）。
    const nowLocked = getLockedTokenIds(player);
    let placedNewLock = false;
    for (const id of nowLocked) {
      if (!lockedIdsAtPhaseStart.has(id)) {
        placedNewLock = true;
        break;
      }
    }
    if (placedNewLock) {
      // 【#267】ユーザー報告「ロックしている最中に、ハンドフェイズのモーダルが出ました」。
      // ロックは「トークンを動かす → その dispatch で render() → ここで次のフェイズへ →
      // 呼び出し側に戻ってからロック演出（maybeAnnounceLock → triggerLockEffect）を始める」
      // という順番なので、**演出が始まる前のほんの一瞬**だけ演出ゲートが下りたままになり、
      // その隙にハンドフェイズの告知が出ていた（実測: ロックの dispatch と告知が同じ一瞬、
      // その 27ms 後にロック演出が開始）。ロックを検知したら、演出が立ち上がるだけの
      // ごく短い間を置いてから次へ進む——その頃には上の「中央がふさがっている間は進めない」
      // が効くので、あとはそちらに任せられる。演出が無いカード（白黒）でも、この間の分
      // 遅れるだけで止まりはしない。
      if (!lockAdvanceGraceUntil) lockAdvanceGraceUntil = Date.now() + LOCK_ADVANCE_GRACE_MS;
      if (Date.now() < lockAdvanceGraceUntil) {
        scheduleReconcileRetry();
        return;
      }
      lockAdvanceGraceUntil = 0;
      advancePhase();
      return;
    }
    // render()のたびにハンドエリアのDOMが作り直されるため、ハイライトも毎回再適用する
    // （reconcileMovePhaseがマスハイライトを毎回再適用しているのと同じ考え方）。
    updateLockPhaseHandHighlight(player);
    return;
  }
  if (currentPhase === "hand") {
    // ユーザー報告「手札があるのにハンドフェイズが飛ばされました」の修正。以前は
    // hasUsableHandEffect()（DSL構造化データを持つカードだけ）を見て自動スキップ
    // していたが、まだDSL化されていない手札効果カードを見落として飛ばしてしまう
    // バグだった。手札が空になった（コスト等で使い切った）場合だけ自動で進み、
    // それ以外はスキップボタン（手動）を待つ。ユーザー報告「手札にカウンターロック
    // のみ持っていて使えるカードがないのにムーブフェイズへ自動で移行しなかった」への
    // 対応で、反応時専用カードだけが残った場合（handHasOnlyReactiveOnlyCards）も
    // 同様に自動で進める。
    // 🔴【#958・続き989】ここも同じ関数に聞く。⚠ 以前はここだけ
    //   handHasOnlyReactiveOnlyCards が落ちていて、上のコメントの意図と食い違っていた。
    if (isAutoPhaseSkipEnabled() && !handEffectBusy && !skipTransitionPending && ハンドの自動スキップの理由(player)) {
      advancePhase();
    }
    return;
  }
  if (currentPhase === "move") {
    reconcileMovePhase(player);
  }
}

// --- ムーブフェイズ: 移動・接触できるマスをハイライトし、両方無ければ自動でルール上の
// 救済（隣の空マスへ山札から1枚表向きに置いてターン終了）を行う。 -----------------------
let highlightedMoveCellEls = [];

// 🔴【続き1105】移動先・接触先のマスから「光が立ち上る」見せ方（CSSは style.css の
// .so7-move-glow-flame / .so7-move-glow-ring）。ユーザー要望「枠をもっと目立たせて。
// 炎のような光が直上方向にランダムな高さで少し立ち上っているとか」「四辺が連なるように」。
// ⚠ 擬似要素（::before/::after）では足りない——::after はもう「候補以外を暗くする」幕で
//   使っており、そもそも**壁4枚＋輪2つ＝6個**は擬似要素2つでは入らない。
// ⚠ 壁は pointer-events: none なので、当たり判定（main.js の elementsFromPoint 方式）には
//   1つも入らない。ゲートマスの台座（buildGatePedestal）と同じ作法。
const MOVE_GLOW_SIDES = ["n", "s", "w", "e"];
function addMovableGlow(el) {
  removeMovableGlow(el);
  for (const side of MOVE_GLOW_SIDES) {
    const wall = document.createElement("div");
    wall.className = `so7-move-glow-flame so7-move-glow-flame-${side}`;
    el.appendChild(wall);
  }
  for (const n of [1, 2]) {
    const ring = document.createElement("div");
    ring.className = `so7-move-glow-ring so7-move-glow-ring-${n}`;
    el.appendChild(ring);
  }
}
function removeMovableGlow(el) {
  for (const g of el.querySelectorAll(":scope > .so7-move-glow-flame, :scope > .so7-move-glow-ring")) g.remove();
}

// 🔴【続き1106】カード効果でマスを選ばせる時（ジャンプ台・ゴメンナサイッ！の移動先など）も、
// ムーブフェイズと同じ光を出す。ユーザー指示「はい！揃えよう！」。
// ⚠ 付け外しの場所が main.js に散っている（候補を貼る所・render() のたびに貼り直す所・
//   選び終わった所）ので、**どこで呼んでも同じ結果になる「見比べて直す」形**にした
//   ＝付け忘れ・消し忘れが起きない。何度呼んでも無害。
// ⚠ 当て先は **.cell だけ**（同じ class は手札・ロックスロットにも付くが、あちらは
//   盤面のマスではない）。
// ⚠ ムーブフェイズのハイライトが同時に付いているマスからは**剥がさない**
//   （あちらが自分で面倒を見ている）。
export function syncEffectTargetGlow() {
  const table = document.getElementById("game-table");
  if (!table) return;
  for (const el of table.querySelectorAll(".cell.card-effect-target-cell")) {
    if (!el.querySelector(":scope > .so7-move-glow-flame")) addMovableGlow(el);
  }
  const 要らない = ".cell:not(.card-effect-target-cell):not(.phase-move-highlight):not(.phase-contact-highlight) > .so7-move-glow-flame";
  // 🔴 **先にマスを集めてから剥がす。** 1枚目を剥がした時点でそのマスの壁4枚が全部消えるので、
  //   querySelectorAll が返した残りの3枚は **parentElement が null** になる
  //   （実測で TypeError が出て、効果の後片付けがそこで止まり**駒が動かなかった**）。
  const 片付ける = new Set();
  for (const g of table.querySelectorAll(要らない)) if (g.parentElement) 片付ける.add(g.parentElement);
  for (const el of 片付ける) removeMovableGlow(el);
}

function clearMovableHighlights() {
  for (const el of highlightedMoveCellEls) {
    el.classList.remove("phase-move-highlight", "phase-contact-highlight");
    removeMovableGlow(el);
  }
  highlightedMoveCellEls = [];
  document.body.classList.remove("phase-move-picking");
}

// 【#276】今のムーブフェイズで「移動できるマス」「接触できる相手」を、**状態から**数え直す。
// ユーザー報告「CPUがドムス・ネロの効果を使ってその後ムーブフェイズをせずにターンを終わった」。
// 持ち時間切れの自動処理（main.js）は移動先の候補を**画面のハイライト(.phase-move-highlight)**
// から集めていたが、ハイライトは render() のたびに作り直され、その再適用は reconcile が
// 演出・お知らせ・効果処理で止められている間は行われない。つまり「候補が無い」のではなく
// 「まだハイライトが貼られていないだけ」の瞬間に当たると、**動けると判定できずにターンを
// 終わらせて**いた。画面ではなく事実（盤面の状態）で数えるようにする。
// 戻り値 null ＝「今このプレイヤーのムーブフェイズではない／判定できない」。
export function computePhaseMoveCandidates(player) {
  if (currentPhase !== "move" || phaseOwner !== player) return null;
  if (performingFallback || moveActionTaken || awaitingFallbackPick) return null;
  const piece = getSelfPiece(player);
  if (!piece || piece.location.zone !== "cell") return null;
  const boosted = isMovementBoostActiveThisTurn(player);
  const move = isMovementDisabledThisTurn(player)
    ? []
    // 🔴【#722】**歩きの時は常に1マス先**（2回に分けて動く）。一気にの時だけ2マス先。
    : getMoveCandidates(
        piece.location,
        boosted && isMovementBoostAtOnceThisTurn(player) ? 2 : 1,
        isMovementBoostAtOnceThisTurn(player)
      );
  const contact = getContactableCells(piece.location, player);
  return { move, contact };
}

function reconcileMovePhase(player) {
  if (performingFallback || moveActionTaken || awaitingFallbackPick) return;
  const piece = getSelfPiece(player);
  if (!piece || piece.location.zone !== "cell") return;
  // ユーザー指摘「紫のキューブ ディメンションの効果文『通常の移動』とはムーブ
  // フェイズで通常行う移動のこと。ジャンプ台みたいに２マス先がハイライトされて
  // いなければならない」。isMovementBoostActiveThisTurn（card-effect-engine.js、
  // ANNOUNCE_MOVEMENT_BOOST_THIS_TURN）が立っている間だけ、通常の1マス隣接
  // （count:1・atOnce:false）ではなくジャンプ台と同じ2マス先・一気に（count:2・
  // atOnce:true）で候補を計算する。接触の対象範囲（隣接のみ）はこの効果の対象外
  // （効果文はあくまで「移動」についてであり「接触」ではないため）。
  const boosted = isMovementBoostActiveThisTurn(player);
  // マルメゴで橙が出た時の「このターン移動できない」を強制する（不具合#57）。移動候補を空にして
  // ハイライトを出さず（＝タップ移動も発火しない）、下の手動ドラッグ移動もmain.js側で弾く。
  // 接触は禁止しない（効果文は移動のみ）ので contactCandidates はそのまま計算する。
  // 🔴 【#429】ここに元は「移動候補も接触相手も無い場合は既存のフォールバック（隣へ山札から
  // 1枚裏向きに置く＝『移動先が無い』時と同じ扱い、ルール上も妥当）が働く」と書いてあったが、
  // **これが誤りだった**（下の分岐で正しい扱いにしてある）。
  // 🔴【#714】3つ目の引数は「一気に」かどうか。貧民の行進・ジョイナールは印字が
  //   「２マス移動する」なので一気にではない（途中のマスを普通に通る）。
  const moveCandidates = isMovementDisabledThisTurn(player)
    ? []
    // 🔴【#722】**歩きの時は常に1マス先**（2回に分けて動く）。一気にの時だけ2マス先。
    : getMoveCandidates(
        piece.location,
        boosted && isMovementBoostAtOnceThisTurn(player) ? 2 : 1,
        isMovementBoostAtOnceThisTurn(player)
      );
  // 🔴【#722】1歩目が済んでいる間は**接触を出さない**。移動と接触はどちらか一方で、
  //   移動の途中に接触を挟むことはできない。
  const contactCandidates = moveStepsUsed > 0 ? [] : getContactableCells(piece.location, player);
  clearMovableHighlights();
  // ユーザー要望「移動先ハイライト時、範囲外のトーンを落としてほしい。ジャンプ台の時と
  // 同じように」。card-effect-picking-cellsと同じ「候補以外を暗くする」bodyクラスを流用する。
  document.body.classList.toggle("phase-move-picking", moveCandidates.length > 0 || contactCandidates.length > 0);
  const table = document.getElementById("game-table");
  if (table) {
    for (const loc of moveCandidates) {
      const el = table.querySelector(`.cell[data-row="${loc.row}"][data-col="${loc.col}"]`);
      if (el) {
        el.classList.add("phase-move-highlight");
        addMovableGlow(el);
        highlightedMoveCellEls.push(el);
      }
    }
    for (const loc of contactCandidates) {
      const el = table.querySelector(`.cell[data-row="${loc.row}"][data-col="${loc.col}"]`);
      if (el) {
        el.classList.add("phase-contact-highlight");
        addMovableGlow(el);
        highlightedMoveCellEls.push(el);
      }
    }
  }
  // 🔴【#722】**もう1歩でも動いていたら、救済には落とさない。**
  //   あの救済は「盤面の都合で1マスも動けない」時のもの。1歩目が済んでいるのに
  //   隣へ山札から1枚置くと、**動いたうえに盤面が1枚増える**＝得をしてしまう。
  //   ⇒ 2歩目が無いなら、その移動はそこで終わり。
  if (moveStepsUsed > 0 && moveCandidates.length === 0) {
    logAction("diag-move-step-end", { owner: player, used: moveStepsUsed, reason: "no-second-step" });
    markPhaseMoveActionTaken("walk-step-exhausted");
    return;
  }
  if (moveCandidates.length === 0 && contactCandidates.length === 0) {
    // 🔴 【#429】「このターン移動できない」（マルメゴで橙が出た等）の時は、隣へ山札から1枚
    // 置く救済を**行わない**。ユーザー裁定（debug #429「マルメゴで失敗した時隣に自動的に
    // カードが置かれたが、それは移動先が１つもない時なので今回は置かないが正解」）。
    //
    // あの救済は「**盤面の都合で**移動先が1つもない」時のもの（移動は『カードの置かれた別の
    // マス』へ行くことなので、隣が全部空マスだと動けなくなる＝そのための救済）。効果で移動を
    // 封じられた時は**ただ移動できないだけ**で、カードを置くと盤面が1枚増えて**得をしてしまう**。
    if (isMovementDisabledThisTurn(player)) {
      markPhaseMoveActionTaken("movement-disabled");
      announceMoveFallbackHelper?.(player, "cant-move");
      performMoveFallbackAndEndTurn(player, null); // location が null ＝置かずにターンだけ終える
      return;
    }
    const emptyCells = getAdjacentEmptyCells(piece.location);
    if (emptyCells.length > 0) {
      // ユーザー要望（ルール修正）: 移動先も接触相手も無い場合は「隣の任意の1マスへ山札から
      // 1枚“裏向き”に置く」。従来は先頭マスへ自動配置＋表向き公開だったが、正しくは
      // プレイヤー自身が置き先マスを選び、中身は誰にも分からない裏向きにする。候補が1つ
      // だけなら選ばせる必要はないのでそのまま置く。reconcileMovePhaseは繰り返し呼ばれるため
      // awaitingFallbackPickでピック中の再入を防ぐ（fire-and-forget）。
      if (emptyCells.length === 1 || !pickLocationHelper) {
        performMoveFallbackAndEndTurn(player, emptyCells[0]);
      } else {
        awaitingFallbackPick = true;
        const run = ++fallbackPickRun;
        const stillNeeded = () => run === fallbackPickRun && getState().turnPlayer === player;
        Promise.resolve()
          .then(async () => {
            const dest = await pickLocationHelper(
              emptyCells,
              t("phaseautomation.L1050"),
              { owner: player, stillNeeded }
            );
            if (dest && stillNeeded()) await performMoveFallbackAndEndTurn(player, dest);
          })
          .catch((err) => console.error("move fallback pick failed", err))
          .finally(() => {
            if (run === fallbackPickRun) awaitingFallbackPick = false;
          });
      }
    }
  }
}

// --- 停止からの脱出（2026-09-05、オンラインの自動対戦で実測）--------------------------
// 持ち時間が切れているのに誰も動けず対局が止まることがあったため、タイムアウトの自動処理
// （main.js）から確実に前へ進めるための入口を2つ用意する。**ルールは変えない**。

// (a) 移動先も接触相手も無い時の、**ルール通りの救済**——「隣の空きマスへ山札から1枚置いて
// ターン終了」。通常は reconcileMovePhase が同じことをするが、そこへ辿り着けない状況でも
// 確実に実行できるようにする。
// ※ユーザー指摘（2026-09-05）「置けるマスが無いなんてありえない」。実際、移動できない＝隣の
// マスにカードが無い、ということなので空きマスは必ずあるはず。それでも0件だった時は、こちらの
// 想定が誤っているか別の不具合なので、**握りつぶさず記録**して調べられるようにする。
export async function runMoveFallbackNow(player) {
  fallbackPickRun++;
  awaitingFallbackPick = false;
  const piece = getSelfPiece(player);
  const emptyCells = piece && piece.location.zone === "cell" ? getAdjacentEmptyCells(piece.location) : [];
  if (emptyCells.length > 0) {
    await performMoveFallbackAndEndTurn(player, emptyCells[0]);
    return "placed";
  }
  logAction("diag-move-fallback-no-empty-cell", {
    player,
    location: piece?.location ?? null,
  });
  // ありえないはずの状態。対局が完全に止まるのが一番まずいので、ここだけは
  // カードを置かずにターンを終える（ルールではなく、詰み回避の最後の手段）。
  markPhaseMoveActionTaken("fallback-no-empty-cell");
  await performMoveFallbackAndEndTurn(player, null);
  return "no-empty-cell";
}

// (b) 「もう移動/接触は済んでいるのに、ターンだけ終わっていない」時にターンを終える。
// これはルールの追加ではなく、本来この後すぐ起きるはずのターン終了を、取りこぼした時に
// 代わりに行うもの。
export function endTurnAlreadyActed(player) {
  markPhaseMoveActionTaken("already-acted");
  return performMoveFallbackAndEndTurn(player, null);
}

// location が null の時は「山札から1枚置く」を飛ばし、ターンを終えるところだけ行う。
// 🔴🔴【続き1178】オンラインでは、送ってからサーバーの返事が届くまでの間に、下の clearPhase() と
//   フェイズの復元（restorableTurnPhase）で「まだムーブフェイズ」に戻り、**同じ終わり方をもう一度**
//   していた（山札から置く札が増え、次の人の番が飛ばされる）。⇒ 済ませたターンを覚えておく。
const FALLBACK_RESEND_MS = 20000; // 返事が来ないままなら、これを過ぎてからやり直す
let endedOnlineTurn = null; // { game, turn, at }
function isWaitingForTurnEnd() {
  if (!endedOnlineTurn || !isOnlineMode()) return false;
  if (endedOnlineTurn.game !== getCurrentGameId()) return false;
  return endedOnlineTurn.turn === (getState().turnNumber ?? null) && Date.now() - endedOnlineTurn.at < FALLBACK_RESEND_MS;
}
function forgetTurnEnd() {
  endedOnlineTurn = null;
  scheduleReconcileRetry();
}

async function performMoveFallbackAndEndTurn(player, location) {
  if (isWaitingForTurnEnd()) return;
  // 🔴【#1091・続き1181】**もう自分の番でなければ何もしない。** NEXT_TURN は「今の手番の次へ」なので、
  //   遅れて届いた終わり方をそのまま通すと、次の人の番が丸ごと飛ぶ（報告の記録で実際に飛んでいた）。
  if (getState().turnPlayer !== player) {
    logAction("diag-move-fallback-late", { player, turnPlayer: getState().turnPlayer });
    return;
  }
  if (isOnlineMode()) {
    endedOnlineTurn = { game: getCurrentGameId(), turn: getState().turnNumber ?? null, at: Date.now() };
    setTimeout(scheduleReconcileRetry, FALLBACK_RESEND_MS + 500); // 何も届かなかった時に、止まったままにしない
  }
  performingFallback = true;
  try {
    // ルール修正（ユーザー要望）: マスに置いたカードは“裏向き”のまま＝中身は誰にも
    // 分からない。マスへの配置はstate.jsのfaceUpForLocationにより既定で裏向きになるため、
    // 以前あったflipToken（表向きにする）とannounceHandPickups（中身を全員へ公開）は行わない。
    if (location) {
      if (isOnlineMode()) {
        try {
          await drawFromPile("deck", location);
          await fetchAndHydrate(getCurrentGameId());
        } catch (err) {
          console.error("performMoveFallbackAndEndTurn failed", err);
          forgetTurnEnd();
          renderHelper?.();
          return;
        }
      } else {
        drawFromPile("deck", location);
      }
      playSound("cardPlace");
      renderHelper?.();
      // 【#316】ユーザー要望2026-09-06「ムーブフェイズで動けなくて山札から隣に置いた時、
      // その旨を知らしめるモーダルあった方がいいな！」。ルール上の救済（移動先も接触相手も
      // 無い＝隣に山札から1枚裏向きで置いてターン終了）は、今までカードが1枚増えるだけで
      // 何も説明が無く、何が起きたのか分からなかった。
      announceMoveFallbackHelper?.(player);
    }
    // ユーザー報告（続き95）「優先権が相手から自分に戻らない」の原因調査で判明:
    // nextTurn()はturnPlayerを次のプレイヤーへ進めるだけで、priorityPlayerには一切
    // 触れない（state.jsのNEXT_TURNリデューサー参照）。priorityPlayerを新しい
    // turnPlayerへ合わせる処理は本来turn-timer.js側のhandleTurnTransition
    // （state.turnPlayerの変化を検知して実行）に委ねられているが、オンライン中は
    // 「次の手番になる本人のクライアントだけが送信する」設計（複数クライアントの
    // 二重送信を避けるため）になっている。そのため、本人のブラウザがバックグラウンド
    // タブになっていて処理が一時的に遅れている・届いていない間は、priorityPlayerが
    // 古いプレイヤーのまま取り残されてしまう窓ができていた（このムーブフェイズの
    // 「移動/接触候補が無い→山札から1枚置いてターン終了」というルール上の救済
    // フォールバックは、これを実行した「元のturnPlayer」自身のクライアント上でしか
    // 走らないため、次のturnPlayer本人のクライアントの状態に一切依存せずここで
    // 完結させておきたい）。次のturnPlayerをNEXT_TURNリデューサーと同じSEAT_ORDER
    // 基準で自前に計算し、このフォールバックを実行した（＝確実に動いている）
    // クライアント自身から直接setPriorityStateを送っておくことで、その窓を埋める
    // （下のensureSkipButtonの15秒回復と同じ「turn-timer.js側の関数は循環import
    // （turn-timer.js→main.js→phase-automation.js）になるため呼べず、state.jsの
    // setPriorityStateを直接呼ぶ」パターン）。
    const priorityPlayerBeforeEnd = getState().priorityPlayer;
    if (priorityPlayerBeforeEnd) {
      const activePlayers = getState().activePlayers;
      const order = SEAT_ORDER.filter((p) => activePlayers.includes(p));
      const idx = order.indexOf(player);
      const nextPlayer = idx === -1 ? null : order[(idx + 1) % order.length];
      if (nextPlayer) {
        const target = isPseudoCpuTarget(nextPlayer);
        logAction("diag-pseudo-cpu", { phase: "performMoveFallbackAndEndTurn", nextPlayer, isPseudoCpuModeActive: isPseudoCpuModeActive(), isPseudoCpuTarget: target });
        const recoveryMs = target ? getPseudoCpuDeadlineMs() : 15000;
        setPriorityState({ player: nextPlayer, deadline: Date.now() + recoveryMs, phase: "base" });
      }
    }
    // 🔴【#512 #513・続き751】ターンを進める**前に**、「ターン終了時に捨てる」の予約を流す。
    //   ターン終了ボタンの道（main.js）と同じ順番（publicDraw が手札へ合流する前に捨てる）。
    //   ⚠ 失敗してもターンは必ず進める——ここで止まると手番が誰にも渡らない。
    try {
      await flushTurnEndDiscardsHelper?.(player);
    } catch (err) {
      console.error("performMoveFallbackAndEndTurn (flushTurnEndDiscards) failed", err);
    }
    if (isOnlineMode()) {
      Promise.resolve(nextTurn()).catch((err) => {
        console.warn("performMoveFallbackAndEndTurn (nextTurn) failed", err);
        forgetTurnEnd();
      });
    } else {
      runGateInvasionsIfNeeded(() => {
        nextTurn();
        renderHelper?.();
      });
    }
  } finally {
    performingFallback = false;
    clearPhase();
  }
}
