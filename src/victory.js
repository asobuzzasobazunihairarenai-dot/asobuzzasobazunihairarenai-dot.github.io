// 勝利条件（docs/rulebook.md「Victory Conditions」）: 「自分のロックエリアに7色のカードを
// 全てロックした瞬間に勝利する。」main.jsのrender()の最後に毎回checkForVictory()を呼んでもらい、
// 参加中の各プレイヤーについて7色すべてのロックスロットが埋まっているかを判定、初めて達成した
// 瞬間だけ派手な勝利モーダルを出す（一度出したプレイヤーは、以後同じ対戦中は出し直さない）。

import { getState, isOnlineMode, subscribe } from "./state.js";
import { COLORS, SEAT_TO_SIDE } from "./board-layout.js";
import { logAction } from "./action-log.js";
import { getCardDefinition } from "./cards-data.js";
// 🔴【続き1081】にじいろの呪いが座っている色スロットは、まだロックされていない
//   （1枚目は「置いただけ」。2枚目でロックが成立し、その時に呪いが外れる）。
import { rainbowCurseSlotIndexes } from "./lock-guard-cost.js";
import { getPlayerName, getPlayerAvatar } from "./player-identity.js";
import { getAvatarVariant, applyAvatarContent } from "./avatar-render.js";
import { createModalCloseX, createBackdrop, showNoticeModal, showCelebration } from "./ui-helpers.js";
// 🔴【続き927】段の名前（ja は漢数字・en は算用数字）。文言の鍵を直に引かない。
import { rankLabel } from "./cpu-rank-ui.js";
import { t } from "./ui-text.js"; // UI英語化フェーズ6
import { playVictoryBgm, stopVictoryBgm } from "./sound.js";
import { showPostGamePanel, showCpuBattleEndPanel } from "./post-game-panel.js";
import { awardMatchCurrency, awardCpuWinCurrency, getSelfSeat, getCurrentGameId, reportRankedResult, getSelfRank, getRankedPreMatchRank, markRankedResultShown, ensureStatsMatchRecorded, scheduleStatsBackupRecord, clearRecordedStatsMatch } from "./online.js";
// 【続き733】デイリーチャレンジ／ウィークリーの進み（card-packs.js は葉なので循環しない）。
import { noteProgress } from "./card-packs.js";
// フェーズ3: ランク対局の結果表示（新ランク・七色ゲージ・勝敗）。
import { showRankedResultModal } from "./ranked-result-modal.js";
import {
  isCpuBattleActive,
  getEidosStoryStage,
  getEidosStoryResultHandler,
  getActiveCpuDifficulty,
  getCurrentCpuRank,
  setCurrentCpuRank,
  isSelfCpuSubstituted,
} from "./cpu-battle-state.js";
// 【続き923】CPU戦の勝敗を覚える（CPUの強さは4段階あるのに、記録がどこにも無かった）。
// 【続き925】七段位の進行もここで記録する。
import { recordCpuResult, recordCpuRankResult, markTodayChallengeDone, getClearedCpuRank } from "./cpu-record.js";
// 【続き926】今日の挑戦（段位から自動で決まる1日1つ）。
import { getTodayCpuRank } from "./cpu-rank.js";
import { refreshCurrencyDisplay } from "./currency-display.js";
import { showCurrencyAwardModal } from "./currency-award-modal.js";
import { showRankRevealModal } from "./rank-reveal-modal.js";
import { showMatchPersonalResultModal } from "./match-personal-result-modal.js";
import { playVictoryCelebration } from "./victory-celebration.js"; // 勝利演出「七色、集結」
// #231: ゲート侵攻の演出が終わるまで勝利演出を始めない（下の waitForGateInvasionToFinish）。
import { isGateInvasionQueueActive } from "./gate-invasion-modal.js";
import { isLocalGateInvasionActive } from "./gate-invasion.js";
import { isGateInvasionPending } from "./online.js";
// 【続き1014】対戦のカルテ。match-health.js は action-log.js しか読まない葉なので循環しない。
import { 対局が終わった } from "./match-health.js";

// ユーザー要望「勝利モーダルが5秒ぐらいしっかり出た後に、『戦績確認・もう一度遊ぶ』
// モーダル（勝利者へのコメント依頼を含む）が出るようにしてほしい」への対応。以前は
// 両方のモーダルを同じタイミングで同時に出しており、画面上で重なって表示が
// ごちゃついてしまっていた（ユーザー報告のスクリーンショットで確認）。勝利モーダルを
// 最低でもこの時間は表示してから、閉じた（自動 or 手動どちらでも）タイミングで
// 次のモーダルへ引き継ぐ。
const VICTORY_MODAL_MIN_DISPLAY_MS = 5000;

let announcedPlayers = new Set();
// 🔴【#807・続き823】**7色以外の決着（降参・放置敗北）を覚えておく箱。**
//   announcedPlayers は resetVictoryTracking() で作り直され、その時に戻されるのは
//   **7色そろっている人だけ**。降参で勝った対局はロックが数色しかないので、
//   作り直された瞬間に決着が消え、hasAnyoneWon() が false に戻る。すると
//   持ち時間も自動処理も**再開**し、放置敗北の見張りまで動き出して
//   **決着済みのランク対局に放置敗北を申告する**（#807 の実機ログがまさにこれ）。
//   ⚠ 覚えるのは**どの対局か**も一緒に（連戦では忘れてよい＝新しい対局はふつうに始まる）。
//   🔴🔴【#956・続き988】**gameId は「部屋の番号」で、対局ごとには変わらない。**
//     だから「もう一度対戦する」で同じ部屋で連戦すると、下の2か所が
//     **「同じ対局の決着」と取り違えて勝者を覚え直し**、hasAnyoneWon() が true のまま＝
//     **自動処理が一切動かず、フェイズが始まらない**（報告 #956「もう一度対戦するにしたら
//     フェイズが進行しなくなりました」）。⚠ 再読み込みした人だけ直るのはそのため
//     ——#956 のログでは、相手は再読み込みしていて動き、報告者だけ49秒止まっていた。
//   ⇒ **盤の駒のidも一緒に覚える**（下の 盤の駒のid）。
let 決着した = null; // { gameId, winner, 駒のid }

// その対局の指紋。**新しい対局（BOOTSTRAP_GAME）は駒のidを crypto.randomUUID で
// 作り直す**ので、同じ対局なら一致し、連戦では必ず変わる。
// ⚠ 読めない時（まだ取り込み前・盤が空）は null を返し、**呼ぶ側は「同じ対局」に倒す**
//   ——分からない時に決着を消すと #807（決着済みの対局が再開して放置敗北を申告する）へ
//   戻るので、**安全な側は「決着したまま」**。
function 盤の駒のid() {
  const ids = (getState().tokens ?? []).filter((t) => t.kind === "piece").map((t) => t.id);
  if (!ids.length) return null;
  return ids.slice().sort().join("|");
}

// 覚えてある決着は、**今 盤に出ている対局のもの**か。
function 覚えてある決着は今の対局か() {
  if (!決着した || 決着した.gameId === null) return false;
  if (決着した.gameId !== getCurrentGameId()) return false;
  const 今 = 盤の駒のid();
  // ⚠ どちらかが読めなければ「同じ対局」に倒す（上の注意書き）。
  if (!今 || !決着した.駒のid) return true;
  return 今 === 決着した.駒のid;
}

// セットアップウィザードの手順1（盤面リセット）が走った時に呼ぶ。新しい対戦の開始なので、
// 前回の対戦で誰が勝っていたかの記録をリセットし、同じプレイヤーが再度勝った時にも
// きちんとモーダルが出るようにする。
export function resetVictoryTracking() {
  announcedPlayers = new Set();
  // #210: 盤面がまだ「7色揃ったまま」の状態でこれを呼ぶと、次のrender()でその勝利が
  // もう一度検出され、勝利演出・勝利BGMが鳴り直してしまう（ホームに戻った後に勝利BGMが
  // 突然また鳴り始める、という報告の原因）。既に揃っている人は「告知済み」として数え直す。
  // 盤面を空にしてから呼ぶ通常の使い方（新しい対局の開始時）では誰も揃っていないので、
  // 従来通り完全なリセットとして働く。
  for (const player of getState().activePlayers ?? []) {
    if (hasAllSevenLocked(player)) announcedPlayers.add(player);
  }
  // 🔴【#807・続き823】**同じ対局の、7色以外の決着（降参・放置敗北）は戻す。**
  //   上の数え直しは7色そろっている人しか戻さないので、ここが無いと
  //   降参の勝ちだけが消える。⚠ 対局が変わったら戻さない（連戦のため）。
  // 🔴【#956・続き988】照合は 覚えてある決着は今の対局か() に寄せた（駒のidまで見る）。
  if (覚えてある決着は今の対局か()) {
    announcedPlayers.add(決着した.winner);
  }
  // 新しい対戦＝前の対戦の試合ID（戦績システム側）は使い回さない。同じ部屋で連戦しても
  // 試合は別物なので、必ず捨ててから次の勝敗確定で新しいIDを採番する。
  clearRecordedStatsMatch();
}

// ユーザー報告（続き86）「勝利後、まだ盤面のタイマーが止まらず自動処理が継続されて
// しまっている」への対応。checkForVictory()は勝利モーダルを出すだけで、turnPlayer・
// priorityPlayer等のゲーム進行用の状態を一切書き換えないため、ターンタイマー
// （turn-timer.js）も自動処理（phase-automation.js）も勝利後もそれまで通り動き
// 続けてしまっていた。誰かが既に勝利済みかどうかを、両モジュールから軽量に
// 確認できるようにする。
export function hasAnyoneWon() {
  return announcedPlayers.size > 0;
}

// ユーザー報告「勝利した時、勝利モーダル、勝利BGMが鳴らなくなりました」の原因調査で
// 発見した不具合への対応。announcedPlayers（座席A〜Dの単純な集合、部屋・対局をまたいで
// 同じ変数を使い回す）をクリアする経路が、以前は(a)ローカルのセットアップウィザード
// 手順1と(b)post-game-panel.jsの「もう一度遊ぶ」ボタンの2箇所だけの手動呼び出しに
// 限られていた。しかしオンライン対戦の「ゲームを開始する」（online.jsのstartGame→
// サーバー側のBOOTSTRAP_GAME）は、そのどちらの経路も経由しない（サーバー側で完結する
// ため）。そのため一度でもどこかで座席Aが勝つと、以後の（別の部屋・別の対局を含む）
// 座席Aの勝利が二度と演出されなくなっていた。turnPlayerがnull→非nullに変わった瞬間
// （online-ui.jsが部屋モーダルの自動クローズに使っているのと同じ「新しい対局が始まった」
// 検知パターン）を汎用的に拾い、どの経路で始まった対局でも確実にリセットされるようにする
// （既存の2箇所の手動呼び出しは無害な二重呼び出しとして残す）。
let wasGameStartedForVictoryTracking = false;
subscribe(() => {
  const started = Boolean(getState().turnPlayer);
  if (started && !wasGameStartedForVictoryTracking) {
    // 🔴【#807・続き823】ここは turnPlayer が null→非null になったことで
    //   「新しい対局が始まった」と**当て推量している**所。オンラインで
    //   **同じ対局（gameId が同じ）に決着が付いている**なら、それは新しい対局ではない
    //   （取り込み直しで一瞬 null になっただけ）。作り直すと決着が消えて対局が再開する。
    //   ⚠ ローカル（CPU戦・物語）は gameId を持たないので、**今までどおり必ず作り直す**
    //     （あちらの新しい対局は、セットアップと「もう一度遊ぶ」が明示的に呼ぶ）。
    // 🔴【#956・続き988】ここも駒のidまで見る（gameId だけだと連戦を取り違える）。
    const 同じ対局で決着済み = isOnlineMode() && 覚えてある決着は今の対局か();
    if (!同じ対局で決着済み) resetVictoryTracking();
  }
  wasGameStartedForVictoryTracking = started;
});

// ユーザー要望「残りロックエリアの数が3つになったらアバターを変更したい」用。
// そのプレイヤーの7色のロックスロットのうち、何色ロック済みかを返す（0〜7）。
// 無色カード（白・黒）は、ロックエリアに「置く」ことはできてもルール上「ロック」した
// ことにはならない（docs/cards.md「『置く』は『ロック』していることにはならない」、黒の
// 契約の烙印の補足）。従って勝利判定・ロック数の集計では無色カードを数えない。虹（なな
// いろの欠片, color:"rainbow"）は正式なロックなのでそのまま数える。ユーザー報告「誘惑の
// 黒の烙印でロックエリアが色の代わりになって勝ててしまう」への対応。
function isColorlessLockCard(cardId) {
  const color = getCardDefinition(cardId)?.color;
  return color === "white" || color === "black";
}
// そのプレイヤーのロックエリアで、実際にロック（＝無色以外）されている色スロットの集合。
function lockedColorIndexes(player) {
  const side = SEAT_TO_SIDE[player];
  // 🔴【続き1081】**呪いが座っている色は外す。** 呪いの枠へは「ロックの代わりに1枚置く」ので、
  //   1枚目は置いただけ＝七色の数に入らない。2枚目が置かれるとその2枚がロックされ、
  //   呪いは盤面へ動く（＝ここから自然に数に入る）。`placed` の印を付けないのは、
  //   **印を付けるにはサーバー（Edge Function）の MOVE_TOKEN も直す必要がある**ため
  //   ——同じことが「呪いが居るか」を見るだけで決まるので、状態は増やさない。
  const 呪いの色 = rainbowCurseSlotIndexes(player);
  return new Set(
    getState()
      .tokens.filter(
        (t) =>
          t.kind === "card" &&
          t.location.zone === "lock" &&
          t.location.side === side &&
          !isColorlessLockCard(t.cardId) &&
          !呪いの色.has(t.location.index) &&
          // ノワール・エイドス(first-noir)は「置いている」状態(placed)の間はまだ正式にロックして
          // いないので数えない（手札効果でロックするとplacedが外れて数えられる）。ユーザー要望#108。
          !t.placed
      )
      .map((t) => t.location.index)
  );
}

export function getLockedCount(player) {
  return lockedColorIndexes(player).size;
}

// 【#616・2026-11-13】その色スロットが「まだ埋まっている」か（7色勝利の数え方と同じ条件）。
// 報告「ゴメンナサイ！で相手の勝利を防いだのにもかかわらず負けた時の処理が進んだ」は、
// 🔴 **不具合ではなかった**——奪った紫のスロットには**なないろの欠片がもう1枚**あり、
// 7色は揃ったままだった（行動ログの attackerLocksBefore に同じ index が2つ並んでいる）。
// 画面は「7色が揃わない」と出すので、**防げたように見えてしまう**。それを直すために要る。
export function isColorSlotStillFilled(player, index) {
  return lockedColorIndexes(player).has(index);
}

// カウンターロック／プレゼントの「１番少なくロックしている」判定用の“枚数”。
// #170（ユーザー報告）: 判定に色数（getLockedCount＝スロットの集合サイズ）を使っていたため、
// なないろの欠片の手札効果（LOCK_PAIR）で2枚を同じ色スロットへ重ねてロックした場合に
// 「2枚→1」と過少カウントされ、プレゼントの対象がずれていた。docs/cards.mdの補足は
// 「１番少なくロックしている」＝「ロックしている枚数が１番少ないこと」と明記しているので、
// ここは色数ではなく枚数を数える（除外条件＝無色カード・placedプレースホルダーは
// lockedColorIndexesと完全に同じ＝正式にロックされたカードだけ）。
export function getLockedCardCount(player) {
  const side = SEAT_TO_SIDE[player];
  // 🔴【続き1081】呪いの枠に置いただけの札も「ロックしている枚数」には入らない
  //   （lockedColorIndexes とまったく同じ除外条件にする＝元からそう書いてあった約束）。
  const 呪いの色 = rainbowCurseSlotIndexes(player);
  return getState().tokens.filter(
    (t) =>
      t.kind === "card" &&
      t.location.zone === "lock" &&
      t.location.side === side &&
      !isColorlessLockCard(t.cardId) &&
      !呪いの色.has(t.location.index) &&
      !t.placed
  ).length;
}

// ランク戦のポイント反映用: 座席→順位（1-indexed）のマップを算出する。勝者=1位、以降は
// ロック色数の多い順（同数は同順位＝競技順位。1,2,2,4 のように詰める）。ロックは常に公開情報なので
// 全クライアントで同じ結果になる（サーバー側はこの順位を信頼して2〜4人のポイント表を適用する）。
function computeRankedPlacements(activePlayers, winnerSeat) {
  const placements = {};
  placements[winnerSeat] = 1;
  const losers = activePlayers.filter((s) => s !== winnerSeat);
  for (const seat of losers) {
    const myCount = getLockedCount(seat);
    // 自分より上＝勝者(1人) ＋ 自分より厳密にロック色数が多い敗者の数。競技順位はその数+1。
    const strictlyAhead = losers.filter((o) => getLockedCount(o) > myCount).length;
    placements[seat] = 2 + strictlyAhead;
  }
  return placements;
}

function hasAllSevenLocked(player) {
  const lockedIndexes = lockedColorIndexes(player);
  return COLORS.every((_color, index) => lockedIndexes.has(index));
}

// 「最後のロック承認」機能（main.js）用: あるプレイヤーのロックエリアの空きスロット
// (newIndex)にカードを1枚ロックしたと仮定した場合、それによって7色すべてが揃う
// （＝勝利になる）かどうかを判定する。既に埋まっているスロットへの判定は「今回の追加では
// 変化なし」としてfalseを返す（置き換えではなく新規ロックのみを対象にするため）。
export function wouldCompleteLockWithNewIndex(player, newIndex) {
  const lockedIndexes = lockedColorIndexes(player);
  if (lockedIndexes.has(newIndex)) return false;
  lockedIndexes.add(newIndex);
  return COLORS.every((_color, index) => lockedIndexes.has(index));
}

// 勝利モーダルを onClose（エピローグの連鎖）を発火させずに強制的に消すための参照。
// スモーク（CPU自己対戦の連続実行）では人間が✕/背景をクリックしないため勝利モーダルが
// 消えず、次のラウンドの盤面を覆って観戦できない。次イテレーションの先頭でこれを呼んで
// 前ラウンドの勝利モーダルだけ静かに片付ける（onClose＝通貨/ランク/個人結果モーダルの連鎖は
// 起こさない＝新たなモーダルを積み上げない）。
let dismissCurrentVictoryModal = null;
export function forceCloseVictoryModal() {
  dismissCurrentVictoryModal?.();
}

function showVictoryModal(player, onClose, { subtitleKey = "game.victory.sub" } = {}) {
  playVictoryBgm();
  const modal = document.createElement("div");
  modal.id = "victory-modal";
  let done = false;
  // DOMの後始末だけ（onCloseは呼ばない）。強制クローズ・通常クローズの両方から使う。
  const remove = () => {
    if (done) return;
    done = true;
    clearTimeout(autoCloseTimer);
    backdrop.remove();
    modal.remove();
    if (dismissCurrentVictoryModal === remove) dismissCurrentVictoryModal = null;
  };
  const close = () => {
    if (done) return;
    remove();
    onClose?.();
  };
  dismissCurrentVictoryModal = remove;
  const backdrop = createBackdrop(close, { dim: true, zIndex: 10500 });

  // ユーザー要望「勝利モーダルにはアバターも大きく表示させてください」。
  // 手前(front)向きの、その時点の実際のアバター（覚醒/激昂版への差し替えは含まない、
  // 勝利の瞬間の「素」の姿を見せたいため常にgetPlayerAvatarの値をそのまま使う）。
  const avatarEl = document.createElement("div");
  avatarEl.className = "victory-modal-avatar";
  applyAvatarContent(avatarEl, getAvatarVariant(getPlayerAvatar(player), "front"), { large: true });

  const trophy = document.createElement("div");
  trophy.className = "victory-modal-trophy";
  trophy.textContent = "🏆";

  const title = document.createElement("div");
  title.className = "victory-modal-title";
  title.textContent = t("game.victory.title", { name: getPlayerName(player) });

  const subtitle = document.createElement("div");
  subtitle.className = "victory-modal-subtitle";
  subtitle.textContent = t(subtitleKey);

  const closeX = createModalCloseX(close);
  closeX.classList.add("victory-modal-close");

  modal.appendChild(closeX);
  modal.appendChild(avatarEl);
  modal.appendChild(trophy);
  modal.appendChild(title);
  modal.appendChild(subtitle);

  document.body.appendChild(backdrop);
  document.body.appendChild(modal);

  // ユーザー要望（変更）「対戦終了時のモーダルは自動で切り替わらないでほしい。✕か背景を
  // クリックするまで次に行かないように」。以前は一定時間で自動クローズ→次モーダルへ進んで
  // いたが、その自動クローズは撤去し、✕/背景クリックでのみ閉じる（=次へ進む）ようにした。
  const autoCloseTimer = null;
}

// #231「エターナルで勝ったけど、ゲート侵攻演出をすっ飛ばして勝利演出になった」への対応。
// ゲート侵攻ボーナス②で受け取ったエターナルカードがそのまま7色目のロックになると、
// 侵攻の演出（5ステップ、合計50秒前後）がまだ1枚目を出したところで勝利判定が成立し、
// 勝利演出が上から覆いかぶさっていた（実機ログ: gate-invasion-enqueue の0.1秒後に
// diag-victory）。勝敗の確定・戦績システムへの登録は先に済ませたまま、**見せる順番だけ**を
// 「侵攻の演出 → 勝利演出」に直す。演出が何らかの理由で終わらない場合に備えて上限を置く
// （その場合は待たずに勝利演出へ進む＝勝利画面が出なくなる事故は起こさない）。
const GATE_INVASION_WAIT_LIMIT_MS = 90000;
async function waitForGateInvasionToFinish() {
  const busy = () => {
    try {
      return isGateInvasionPending() || isGateInvasionQueueActive() || isLocalGateInvasionActive();
    } catch {
      return false;
    }
  };
  if (!busy()) return;
  const deadline = Date.now() + GATE_INVASION_WAIT_LIMIT_MS;
  logAction("diag-victory-wait-gate-invasion", { phase: "start" });
  while (busy() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  logAction("diag-victory-wait-gate-invasion", { phase: "end", timedOut: busy() });
}

// 🔴【#807・続き823】**結果の鎖に、通信で止まる所を作らない。**
//   下の鎖の各段は try/catch に包んであるが、**解決しない await は catch では捕まらない**。
//   1つ止まると以降が全部出ないまま、プレイヤーは盤面に取り残される
//   （#807「ゲームの画面のままになってる」の、もう1つの道）。
//   ⚠ 当てるのは**通信だけ**。モーダル（人の返事を待つもの）には当てない——
//     あちらは「遅い」のではなく「待っている」ので、打ち切ると勝手に閉じてしまう。
//   ⚠ 打ち切ったら**1行残す**（黙って飛ばすと、次に同じことが起きても分からない）。
const 鎖の制限MS = 20000;
async function 通信を待つ(名, p) {
  let 時計 = null;
  try {
    return await Promise.race([
      p,
      new Promise((_, ng) => {
        時計 = setTimeout(() => {
          logAction("diag-victory-step-timeout", { step: 名, ms: 鎖の制限MS });
          ng(new Error(名 + " timeout"));
        }, 鎖の制限MS);
      }),
    ]);
  } finally {
    if (時計) clearTimeout(時計);
  }
}

export function checkForVictory() {
  for (const player of getState().activePlayers) {
    if (announcedPlayers.has(player)) continue;
    if (hasAllSevenLocked(player)) {
      concludeMatchWithWinner(player);
    }
  }
}

// 【続き456】対局の終了（勝敗の確定→戦績への登録→勝利演出→通貨→順位→結果→終了パネル）を
// 1つの関数にまとめた。以前はこの中身が checkForVictory() の for ループの中に直接書かれており、
// **「7色そろえた」以外の理由で対局を終わらせる手段が無かった**。降参（オンライン2人戦）を
// 足すにあたり、**勝ち方が違うだけで見せ方も記録も完全に同じ**にしたいので、ここを共通の
// 入口にした。中身は1行も変えていない（インデントを浅くしただけ）。
//   player: 勝った人の座席。reason: "seven"（7色そろえた）/ "resign"（相手が降参した）。
// 二重に走らないよう announcedPlayers で1回だけに絞る（hasAnyoneWon() もこれを見る）。
export function concludeMatchWithWinner(player, { reason = "seven" } = {}) {
  if (announcedPlayers.has(player)) return;
  announcedPlayers.add(player);
  // 🔴【#807・続き823】7色以外の決着（降参・放置敗北）も覚える（上の箱のコメント参照）。
  決着した = { gameId: getCurrentGameId() ?? null, winner: player, 駒のid: 盤の駒のid() };
  logAction("diag-match-concluded", { winner: player, reason });
  // 🔴【続き1014】対戦のカルテ（詰まった印の件数だけ）を送る。**ここは全員の端末で通る**
  //   ので、1人の報告を待たずに4人ぶんの様子が集まる。手札の中身は1つも入らない。
  //   ⚠ 投げたら忘れる作りなので、ここで待たない（勝利演出の鎖に割り込まない＝#807）。
  try {
    対局が終わった(player === getSelfSeat() ? "win" : "lose");
  } catch (err) {
    /* カルテのために対局の終わりを止めない */
  }
  // 不具合#36診断: 勝利判定が成立した瞬間の、勝者の7色スロットの中身を記録する
  // （ゴメンナサイでロックを奪ったのに相手が勝ってしまう報告の追跡用。どの色が実際に
  // 埋まっていたか＝奪ったはずの色が本当に空いていたかを、後から確認できるようにする）。
  {
    const side = SEAT_TO_SIDE[player];
    const slots = COLORS.map((color, index) => {
      const tok = getState().tokens.find(
        (t) => t.kind === "card" && t.location.zone === "lock" && t.location.side === side && t.location.index === index
      );
      return { color, cardId: tok?.cardId ?? null };
    });
    logAction("diag-victory", { player, lockedCount: getLockedCount(player), slots });
  }
  // ユーザー要望2026-08-28「戦績システムへの登録は勝敗が決まった瞬間に」。以前は
  // 対戦終了パネル（モーダルを全部閉じ切った後）から登録していたため、勝者がそこへ
  // たどり着けないと対戦がまるごと記録されなかった。ここで登録してしまえば、以後の
  // モーダル・コメント入力・退室のどれが起きても記録は残る。登録するのは勝者本人の
  // クライアントだけ（二重登録を避けるため）。他の参加者は、勝者が落ちていた場合の
  // 保険として、少し待ってからまだ登録されていなければ代わりに登録する。
  if (isOnlineMode()) {
    const activePlayers = [...getState().activePlayers];
    if (player === getSelfSeat()) {
      void ensureStatsMatchRecorded({ activePlayers, winnerSeat: player });
    } else {
      scheduleStatsBackupRecord({ activePlayers, winnerSeat: player });
    }
  }
  // ユーザー要望「ゲーム終了時にコメント記入→戦績確認・もう一度遊ぶボタン」＋
  // （続き87）「勝利時にお金を獲得した演出モーダルが欲しい」「勝利後、自分の順位を
  // 表示させたい」への対応。オンライン対戦の全員の画面に出す（実際に戦績システムへ
  // 書き込むのは勝者本人の画面だけ——post-game-panel.js内でgetSelfSeat()===
  // winnerSeatを見て判定する）。ローカルモードでは対象外（対戦記録・通貨・
  // ランキングいずれも意味を持つのはオンライン対戦のみのため）。
  // 勝利モーダル→通貨獲得モーダル→順位モーダル→戦績パネル、の順に必ず1つずつ
  // 閉じてから次を出す（続き48「勝利モーダルが5秒ぐらいしっかり出た後に次の
  // モーダルが出るように」の教訓通り、同時に出すと画面が重なってごちゃつくため）。
  // awardMatchCurrency()自身がサーバー側で「1ゲーム1回」に制限するため、
  // 全クライアント（勝者本人・傍観者それぞれ）がここを通っても二重付与にはならない
  // （online.jsのso7_award_match_currencyコメント参照）。playerは今まさに7色揃えた
  // 本人＝勝者の座席なので、そのままボーナス対象の座席として渡す。
  // 勝利演出「七色、集結」（victory-celebration.js）。演出の完了を待ってからリザルトへ進む。
  // **白い光は演出が終わっても消さない**（keepWhite）。その白を背景にしたまま勝利モーダルを
  // 出し、モーダルを閉じる時に白を引く＝急な画面の切り替えにしない。演出が失敗しても
  // playVictoryCelebration は必ず解決するので、リザルトへ進めなくなることはない。
  // なお勝敗の確定・戦績システムへの登録は、この上で既に済んでいる（演出とは切り離す）。
  void (async () => {
    await waitForGateInvasionToFinish(); // #231: 侵攻の演出が終わってから勝利演出へ
    // 【続き456】「七色、集結」の演出は、勝者のロックエリアの7色を集めて見せるもの。
    // **降参で勝った時は7色そろっていない**ので、そのまま出すと集まる色が足りない
    // 嘘の演出になる。降参の時は演出を飛ばし、勝利モーダルの副題も差し替える。
    const celebration = reason === "resign" ? null : await playVictoryCelebration(player);
    const 結果へ進む = async () => {
      // #189の教訓: ここから先は「途中で1つ失敗したら残り全部が出ない」直列の鎖になっている。
      // 実際に post-game-panel.js の変数名衝突で例外が出て、CPU戦の終了パネルが出ず
      // 「勝利モーダルを閉じたら盤面に戻され、その後どうすれば？」という状態になった。
      // 以降の各段は個別に try/catch で包み、1つ転んでも最後のパネルまで必ず辿り着かせる。
      try {
        celebration?.dismiss?.(); // 勝利モーダルを閉じたら白を引く（リザルトへ地続きで渡す）
      } catch (err) {
        console.error("victory celebration dismiss failed", err);
      }
    if (!isOnlineMode()) {
      // 物語オンボーディングのエイドス戦は、まず通常の勝利モーダルを出し（ユーザー要望
      // #107「エイドス戦にも通常の勝利モーダルがあっていい」）、それを閉じた時に、勝利BGMを
      // 止めて（通常BGMへ戻し）、勝敗シーン（→次の戦い/セプト獲得/ホーム）へ委譲する。
      // #104の二重表示は teardownStoryBattle 側の resetGame（勝利状態の盤面を消す）で防いで
      // いるため、コールバック内で委譲しても同じ勝者が再検出されることはない。
      const storyStage = getEidosStoryStage();
      const storyHandler = getEidosStoryResultHandler();
      if (isCpuBattleActive() && storyStage && storyHandler) {
        stopVictoryBgm(); // 勝利ジングルを止めて通常へ（ユーザー要望「閉じたらBGMが戻る」）
        storyHandler({ winnerSeat: player, stage: storyStage });
        return;
      }
      // ローカルCPU戦（1人用）: 人間が勝った時だけ毎回20コインを付与する
      // （ユーザー確定方針）。CPU(C)が勝った時は付与しない。未ログイン時は
      // awardCpuWinCurrencyが0を返すので演出も出ない（お金はアカウント紐付けのため）。
      // 順位・戦績・ポストゲームパネルはオンライン専用のためCPU戦では出さない。
      // 【続き733】デイリー／ウィークリーの「勝った」を数える（CPU戦でも数える＝
      //   チャレンジの文も『対局に1回勝つ』でCPU戦を除いていない）。
      //   ⚠ 失敗しても対局は止めない（noteProgress が握りつぶす）。
      if (player === getSelfSeat()) void noteProgress("win");
      // 🔴【続き923・ユーザー要望「そのレベルのCPUに勝利していく快感を得られる設計に」】
      //   CPU戦の勝敗を**勝ちも負けも**記録する。それまで記録は1件も無く、上級に初めて勝っても
      //   誰も何も言わなかった（快感の行き先が無かった）。
      // ⚠ 物語戦（エイドス）は**上で早返りしている**のでここには来ない（あちらは独自の進行を持つ）。
      // ⚠ AFK代行中（自席をCPUが指している）は記録しない——それは自分の勝ちではないし、
      //   その時の強さは代行用のもの（activeDifficulty が afkDifficulty を返す）になっている。
      // ⚠ お金の通信（下の awardCpuWinCurrency）より**先に**記録する。通信が詰まっても
      //   記録だけは残る（#729 の家族: 遅い通信の後ろに大事な処理を置かない）。
      let cpu戦の記録 = null;
      let 段位の記録 = null;
      if (isCpuBattleActive() && !isSelfCpuSubstituted()) {
        const 勝った = player === getSelfSeat();
        try {
          // 🔴【続き925】**いま実際に指している強さ**で記録する（段位の対局では、ユーザーの
          //   設定（getCpuDifficulty）と本当の強さが違う）。
          cpu戦の記録 = recordCpuResult(getActiveCpuDifficulty(), 勝った);
        } catch (err) {
          console.error("recordCpuResult failed", err);
        }
        try {
          const 段 = getCurrentCpuRank();
          if (段) {
            // 🔴【続き926】**今日の挑戦の判定は、段位を記録する前に**行う。
            //   記録した後だと「越えた段」が動いて、今日の段が別の段に変わってしまう。
            const 今日の段 = getTodayCpuRank(getClearedCpuRank(), null);
            段位の記録 = recordCpuRankResult(段, 勝った);
            if (勝った && 段 === 今日の段) {
              const r = markTodayChallengeDone(null);
              if (段位の記録) 段位の記録.今日 = r;
            }
          }
        } catch (err) {
          console.error("recordCpuRankResult failed", err);
        }
        // ⚠ 段位の対局はここで終わり。**次の対局に持ち越さない**（持ち越すと、ふつうの
        //   CPU戦まで段位の強さで指し、記録も段位に付いてしまう）。
        try {
          setCurrentCpuRank(null);
        } catch (err) {
          /* 進行は止めない */
        }
      }
      // 🔴🔴【続き927・ユーザーの問い「勝った時はもっと派手な方がいいかなー？」】
      //   **一生に1度のことだけ**紙吹雪を出す（初勝利／段位の初クリア）。
      // ⚠ **毎回の勝ちでは出さない。** 毎回派手にすると、いちばん効かせたい初勝利の
      //   特別さが薄まる（この分け方をユーザーへ提案して「両方おすすめの形で」を選んでもらった）。
      // ⚠ 演出そのものは 2026-08-07 からある `showCelebrationModal`（紙吹雪＋大きな英語の
      //   見出し＋音）。**呼んでいなかっただけ**なので、新しくは作っていない。
      // ⚠ **お金の通信より前**に出す（遅い通信の後ろに大事な演出を置かない＝#729 の家族）。
      // ⚠ 両方同時に起きたら**段位の方だけ**（2つ続けて出すと冗長）。
      // ⚠ 見出しは ja/en とも英語（ユーザーの好み「おめでとうはダサいので英語で」）。
      try {
        if (段位の記録?.初クリア) {
          await showCelebration(
            t("cpucelebrate.rankCleared", { n: 段位の記録.n }),
            t("cpucelebrate.rankClearedSub", { name: rankLabel(段位の記録.n) })
          );
        } else if (cpu戦の記録?.初勝利) {
          // ⚠ 強さは**記録が返した level** を使う。この時点では setCurrentCpuRank(null) を
          //   済ませているので、getActiveCpuDifficulty() は段位の強さを忘れている。
          await showCelebration(
            t("cpucelebrate.firstWin"),
            t("cpucelebrate.firstWinSub", { name: t("cpu.diff." + cpu戦の記録.level) })
          );
        }
      } catch (err) {
        console.error("showCelebration failed", err);
      }
      if (isCpuBattleActive() && player === getSelfSeat()) {
        try {
          const amount = await 通信を待つ("awardCpuWinCurrency", awardCpuWinCurrency());
          refreshCurrencyDisplay();
          if (amount > 0) await showCurrencyAwardModal(amount);
        } catch (err) {
          console.error("awardCpuWinCurrency failed", err);
        }
      }
      // ユーザー要望2026-08-12「CPU戦終了時に もう一度戦う／ホームに戻る／盤面を見る(最小化) を
      // 出す」。勝敗どちらでも（人間A勝ち・CPU C勝ちのどちらでも）CPU戦なら終了パネルを出す。
      if (isCpuBattleActive()) {
        try {
          showCpuBattleEndPanel({ winnerSeat: player, 記録: cpu戦の記録, 段位: 段位の記録 });
        } catch (err) {
          console.error("showCpuBattleEndPanel failed", err);
        }
      }
      return;
    }
    try {
      const amount = await 通信を待つ("awardMatchCurrency", awardMatchCurrency(player));
      refreshCurrencyDisplay();
      // 0は「他クライアントが先に付与済みだった」場合なので演出は出さない
      // （online.jsのawardMatchCurrencyコメント参照）。
      if (amount > 0) await showCurrencyAwardModal(amount);
    } catch (err) {
      console.error("awardMatchCurrency failed", err);
    }
    try {
      // 戦績システムと未連携・ランキング対象外（対戦数が少なすぎる等）の場合は
      // 何も表示せず即座に戻る（rank-reveal-modal.js参照）。
      await showRankRevealModal();
    } catch (err) {
      console.error("showRankRevealModal failed", err);
    }
    // ユーザー要望（続き95）「対戦終了時の個人結果を実装」。勝者/敗者を問わず
    // 全員の画面に、今回1対局限りのスタッツ・順位（3-4人戦）を見せる
    // （rank-reveal-modal.jsの戦績システム全体の通算順位とは別物）。
    try {
      await showMatchPersonalResultModal({ activePlayers: getState().activePlayers, winnerSeat: player });
    } catch (err) {
      console.error("showMatchPersonalResultModal failed", err);
    }
    // フェーズ3: ランク対局なら結果からレートを反映し、自分の新しいランク（段位・七色ゲージ）を
    // 簡易表示する。非ランク対局はサーバー側でskip（冪等）。全クライアント（勝者本人・傍観者）が
    // 呼んでもranked_result_appliedで1回だけ反映される。skipped!=='not_ranked'（適用済み含む）で
    // 「ランク対局だった」を判定し、各クライアントは自分の新ランク(getSelfRank)を表示する。
    try {
      const rankedGameId = getCurrentGameId();
      const placements = computeRankedPlacements(getState().activePlayers, player);
      const rankedRes = rankedGameId
        ? await 通信を待つ("reportRankedResult", reportRankedResult(rankedGameId, placements))
        : null;
      if (rankedRes && rankedRes.skipped !== "not_ranked") {
        // 復帰時検知（main.js）が二重に結果モーダルを出さないよう、この対局の結果表示済みを記録。
        markRankedResultShown(rankedGameId);
        const myRank = await 通信を待つ("getSelfRank", getSelfRank());
        if (myRank) {
          // 昇格演出（docs/ranked-spec.md）: 対局開始時に覚えたランク(getRankedPreMatchRank)と
          // 比べて rank が上がっていれば昇格＝結果モーダルで昇格演出を出す（シーズン中は降格
          // なしなので rank 増加＝昇格のみ見ればよい）。before が無い（reconnect等）場合は
          // promotedFrom=null で通常表示にフォールバックする。
          const before = getRankedPreMatchRank();
          const promotedFrom =
            before && typeof before.rank === "number" && before.rank < myRank.rank ? before.rank : null;
          await showRankedResultModal({
            won: player === getSelfSeat(),
            rank: myRank.rank,
            gauge: myRank.gauge,
            legendPoints: myRank.legend_points,
            promotedFrom,
            // 対局前のランク・ゲージ（ジェムを1個ずつ増える演出の開始点。無ければ演出なし）。
            fromRank: before && typeof before.rank === "number" ? before.rank : null,
            fromGauge: before && typeof before.gauge === "number" ? before.gauge : null,
          });
        }
      }
    } catch (err) {
      console.error("ranked result reflect failed", err);
    }
    const { activePlayers } = getState();
    try {
      showPostGamePanel({ activePlayers, winnerSeat: player });
    } catch (err) {
      console.error("showPostGamePanel failed", err);
    }
    };
    // 【続き456】降参で勝った時は副題を「相手が降参しました」に差し替える
    // （7色そろえて勝ったわけではないので、既定の文言だと嘘になる）。
    const subtitleKey = reason === "resign" ? "game.victory.subResign" : "game.victory.sub";
    // 🔴【#807・続き823】**勝利モーダルが出せなくても、結果まで必ず進む。**
    //   報告「ランク戦でなんで勝ったかわからない。後、ゲームの画面のままになってる」の正体は
    //   ここ——上の鎖（通貨→順位→個人結果→ランク→終了パネル）は**ぜんぶ onClose に
    //   ぶら下がっている**ので、モーダルが1つ開けないだけで onClose が一度も呼ばれず、
    //   **盤面に取り残される**（実機のログは diag-victory の直後が盤面の描画だけで、
    //   画面の記録も covered:[] ＝覆いが0個。90秒後も盤面のまま）。
    //   #189 で鎖の各段は try/catch に包んだが、**鎖の根元（モーダルそのもの）は包んでいなかった。**
    //   ⚠ 出たかどうかは**DOMに本当に入ったか**で見る（例外を投げずに失敗する道もあるため）。
    //   ⚠ 出せなかった時は、**勝った理由だけでも**伝えてから進む（黙って終わらせない＝#729 の家族）。
    let 出せた = false;
    try {
      showVictoryModal(player, 結果へ進む, { subtitleKey });
      出せた = !!document.getElementById("victory-modal");
    } catch (err) {
      console.error("showVictoryModal failed", err);
    }
    logAction("diag-victory-modal", { opened: 出せた, reason, subtitleKey });
    if (!出せた) {
      let 知らせた = false;
      try {
        showNoticeModal(t(subtitleKey), {
          見出し: t("game.victory.title", { name: getPlayerName(player) }),
          onClose: () => void 結果へ進む(),
        });
        知らせた = !!document.getElementById("so7-notice-modal");
      } catch (err) {
        console.error("victory notice failed", err);
      }
      // お知らせも出せなかったなら、待つものが無いので**そのまま**結果へ進む。
      if (!知らせた) void 結果へ進む();
    }
  })();
}
