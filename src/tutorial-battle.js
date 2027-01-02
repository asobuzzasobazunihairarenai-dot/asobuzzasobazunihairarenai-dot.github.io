// チュートリアルCPU戦（ホーム画面「🎓 チュートリアルCPU戦」タイル）。
//
// 初心者が1人でCPU(=C)を相手に、決められた展開を必ずなぞりながらルールを体で覚える
// 「台本化された練習試合（フルヤラセ）」。設計方針・段階は
// C:\Users\user\.claude\plans\abundant-churning-whisper.md 参照。
//
// 重要な設計判断（調査で判明）: フェイズ自動処理（phase-automation.js
// reconcilePhaseAutomation）は turnPlayer===getSelfSeat() の時だけ有効で、ローカルでは
// getSelfSeat()が常に "A" のため、疑似CPUエンジンは非自席(C)の手番を進められない。
// そこで本モジュールを「唯一の振付師」とし、CPU(=C)の手番は既存のアクション
// （moveToken/nextTurn 等）を直接呼んで台本通りに実行する（Phase D/E）。タイマー・
// 疑似CPUフラグには依存しない。カード効果/到達効果の自動処理（card-effect-engine.js、
// 既定ON）はそのまま活かす。
//
// 完全ローカル機能（サーバー/オンライン非関与）。

import { t } from "./ui-text.js"; // UI英語化フェーズ9
import { setupTutorialScenario, setTurnPlayer, subscribe, getState, moveToken, tutorialLockCard, hydrateState, flipToken, nextTurn, drawFromPile, resetGame } from "./state.js";
import { resetVictoryTracking } from "./victory.js";
import { resetMatchStats } from "./match-stats-tracker.js";
import { resetHandEffectUsage, isAutoProcessingEnabled, setAutoProcessingEnabled } from "./card-effect-engine.js";
import { SEAT_TO_SIDE, GATE_POSITIONS, COLORS } from "./board-layout.js";
import { setPlayerName, setPlayerAvatar } from "./player-identity.js";
import { showConfirmModal } from "./ui-helpers.js";

// チュートリアルCPU戦の相手（案内人エイドス）の表示名とアバター（ユーザー要望2026-08-08）。
// 正式名は「謎めいた案内人 エイドス・ノワール」、通称「案内人エイドス」。アバターは既存の
// 有料アバター eidos-noir（front/left/right・盤面の向きは自動で切替）を流用する。
// 表示名は使う時に解決する（定数にすると読み込み時の言語で固定される。UI英語化フェーズ9）。
function eidosName() {
  return t("tb.L28");
}
const EIDOS_AVATAR = "assets/avatars/eidos-noir-front.webp";
import {
  showBlockingHint,
  hideBlockingHint,
  showTip,
  hideTip,
  setHighlights,
  clearHighlights,
  setBubbles,
  clearBubbles,
  flashWarning,
  showRestartButton,
  showSkipButton,
  teardownTutorialBattleUi,
  prepareTutorialVoice,
} from "./tutorial-battle-ui.js";
import { isBoardAnimationPlaying, isCenterBusyNow } from "./anim-gate.js";
import { isVoiceBusy } from "./sound.js";

// 5枚ロック演出で使うロック効果アニメ（main.jsのtriggerLockEffect）を注入してもらう
// （setup-animation.js等と同じ「main.jsから実装を渡してもらう」パターン。循環import回避）。
let triggerLockEffectHelper = null;
let playArrivalEffectHelper = null;
let playScriptedContactHelper = null;
let flyBoardCardToHandHelper = null;
let flyDrawnCardToHandHelper = null;
let flyHandCardBetweenSeatsHelper = null;
let playEternalAcquisitionAnimHelper = null;
let focusCameraHelper = null;
let cameraHomeHelper = null;
export function registerTutorialBattleHelpers({ triggerLockEffect, playArrivalEffect, playScriptedContact, flyBoardCardToHand, flyDrawnCardToHand, flyHandCardBetweenSeats, playEternalAcquisitionAnim, focusCamera, cameraHome } = {}) {
  triggerLockEffectHelper = triggerLockEffect ?? null;
  playArrivalEffectHelper = playArrivalEffect ?? null;
  playScriptedContactHelper = playScriptedContact ?? null;
  flyBoardCardToHandHelper = flyBoardCardToHand ?? null;
  flyDrawnCardToHandHelper = flyDrawnCardToHand ?? null;
  flyHandCardBetweenSeatsHelper = flyHandCardBetweenSeats ?? null;
  playEternalAcquisitionAnimHelper = playEternalAcquisitionAnim ?? null;
  focusCameraHelper = focusCamera ?? null;
  cameraHomeHelper = cameraHome ?? null;
}

// チュートリアル終了時にホーム画面へ戻すための注入（home-screen.jsがtutorial-battle.jsを
// importしているため、逆向きに直接importすると循環参照になる。home-screen.js側から
// openHomeScreenを渡してもらう）。ユーザー要望「チュートリアルが終了したらホーム画面へ」。
let openHomeFn = null;
export function registerTutorialHomeOpener(fn) {
  openHomeFn = fn ?? null;
}

// 操作チュートリアルを「最後まで完了」した時に呼ぶハンドラ（eidos-story.jsが注入）。中断
// （左上の「終了する」ボタン等）ではなく、最終ステップ「とじる」まで到達した時だけ呼ばれる。
// 物語オンボーディング(eidos-story.js)は、これを受けて完了シーン→エイドス戦へ繋ぐ。未注入なら
// 従来どおりホームへ戻る。
let onCompleteFn = null;
export function registerTutorialCompleteHandler(fn) {
  onCompleteFn = fn ?? null;
}

// 【続き1200】演出の途中で「はじめから」「とばす」を押されると、古い演出の続きが新しい盤の上で
// 駒を動かしてしまう。始める・やめるたびに番号を進め、番号が変わっていたら続きを流さない。
let battleRun = 0;
const 中断 = Symbol("tutorial-aborted");
const 続けてよい = (run) => {
  if (run !== battleRun) throw 中断;
};
const delay = (ms) => {
  const run = battleRun;
  return new Promise((r, j) => setTimeout(() => (run === battleRun ? r() : j(中断)), ms));
};
// 🔴【続き1212】演出が本当に終わるまで待つ。以前は「0.5秒待つ」と決め打ちだったので、ロックの鎖（約2.2秒）が
//   終わる前に次のセリフが出ていた（ユーザー報告）。演出の長さを変えてもズレないよう、画面に出ている物を見る。
//   余韻: 続けて始まる見せ場（覚醒の顔・あと1色の光）が動き出すまでの間。静かなままこの時間が過ぎたら進む。
//   上限: 演出が終わりを知らせない事故でも、台本は必ず先へ進む。
const 演出中 = () => isBoardAnimationPlaying() || isCenterBusyNow() || !!document.querySelector(".card-impact-canvas, .arrival-effect-burst");
async function 演出が終わるまで(余韻 = 0, 上限 = 9000) {
  const 始め = Date.now();
  let 静かになった = 演出中() ? null : 始め;
  while (Date.now() - 始め < 上限) {
    if (演出中()) 静かになった = null;
    else 静かになった ??= Date.now();
    if (静かになった !== null && Date.now() - 静かになった >= 余韻) return;
    await delay(60);
  }
}
const ロックの余韻 = 500;
// 台本の演出を流す入口。最後まで流れたら true、途中でやり直し・終了になっていたら false。
// どの場面も、演出が終わってから次へ進む（ここ1か所で待つ）。
// 【続き1254】押さなくても先へ進む所だけ、エイドスが話し終わるのを待つ（声が途中で切れないように。長くても6秒）。
async function 話し終わるまで(台本の中 = false) {
  const run = battleRun;
  const 締切 = performance.now() + 6000;
  while (run === battleRun && isVoiceBusy() && performance.now() < 締切) await new Promise((r) => setTimeout(r, 80));
  if (台本の中) 続けてよい(run);
  return run === battleRun;
}
async function runScript(fn) {
  const run = battleRun;
  scriptRunning = true;
  try {
    if (fn) await fn();
    await 演出が終わるまで();
  } catch (e) {
    if (e !== 中断) console.error("[tutorial]", e); // 演出が失敗しても、台本は必ず先へ進む
  } finally {
    if (run === battleRun) scriptRunning = false;
  }
  return run === battleRun;
}
// 「○○のターン」トーストが完全に消えるまでの時間（turn-announce.js: 2200ms表示＋500ms
// フェード）＋余白。CPUの駒移動がトーストと被らないよう、これだけ待ってから動かす。
const TURN_ANNOUNCE_MS = 2900;

// --- 台本の色・カード割り当て ---------------------------------------------------------
// あなた(A)=赤、CPU(C)=青。ロックエリアは「残り2色（緑・紫）」の状態から始める。
// アーク（ユーザー確認済み）:
//  ターン1: 目の前の「ゴメンナサイ」に到達して到達効果（さらに1マス移動）を実際に体験
//           →紫カードを入手／手札効果を体験／接触を体験。
//  ターン2: 紫をロック（6色目）→相手ゲートへ侵攻→ゲート侵攻ボーナスでエターナル（緑）を
//           獲得・ロック（7色目）→勝利。
const SELF_SEAT = "A";
const CPU_SEAT = "C";
const SELF_COLOR = "red";
const CPU_COLOR = "blue";

// ターン1で入手・ロックする色（ゴメンナサイ＝紫）と、ターン2の最後にロックして勝つ色
// （ゲート侵攻ボーナスのエターナル＝緑）。この2色のスロットだけ空けて始める。
const FIRST_TARGET_COLOR = "purple";
export const WINNING_COLOR = "green";

// 開始時にロックされているのは、あなた(A)のファーストカード（赤）だけ。ここから始め、
// 導入の演出で残り4色（橙・黄・青・桃）が順にロックされ、緑と紫を残した「あと2色」になる。
const INITIAL_LOCK = { color: SELF_COLOR, cardId: "first-red" };
// 導入演出で、あとから順にロックされる4色（緑・紫以外の残り）。実際のゲームで集めてきた
// 体で通常カードを使う。
const REVEAL_LOCKS = [
  { color: "orange", cardId: "orange-mass-change" },
  { color: "yellow", cardId: "yellow-gamble" },
  { color: "blue", cardId: "blue-slum-official" },
  { color: "pink", cardId: "pink-party" },
];

// あなたの駒({6,3})の1マス前(={5,3})に、表向きの「ゴメンナサイ」(紫)を置く。ここへ移動して
// 到達効果（さらに1マス移動）を体験し、紫カードを手札に加える。row0=奥(C側),row6=手前(A側)
// なので「前へ進む」=rowを1減らす。
const ARRIVAL_CELL = { row: 5, col: 3, cardId: "purple-sorry" };
// ゴメンナサイの到達効果「さらに1マス移動できる」を台本で見せる時の、追加で進むマス(={4,3})。
const ARRIVAL_BONUS_CELL = { row: 4, col: 3 };
// CPUターンで、CPUの駒がジャンプ台等で近づいてくる先。あなたの駒(={4,3})の隣(={3,3})に
// 来させ、ターン2で「接触」を体験できるようにする。
const CPU_APPROACH_MID = { row: 2, col: 3 }; // 一気に接近する途中（ジャンプ台の見せ場）
const CPU_ADJ_CELL = { row: 3, col: 3 }; // あなたの隣

// ターン2ハンドフェイズ: 「プレゼント」の手札効果で、相手(CPU={3,3})の隣の空きマス{2,3}へ
// 裏向きで置く。{2,3}は盤面セットアップで空マスにしておく（buildScenario参照）。
const HAND_EFFECT_CARD = "pink-present";
const PRESENT_CELL = { row: 2, col: 3 };
// プレゼントの手札効果で「相手の隣に置く」候補＝CPU({3,3})の上下左右4マス。プレイヤーに
// 選ばせる（ユーザー要望「相手の周り4マスをハイライト→マス選択」）。
const PRESENT_TARGET_CELLS = [
  { row: CPU_ADJ_CELL.row - 1, col: CPU_ADJ_CELL.col }, // {2,3}
  { row: CPU_ADJ_CELL.row + 1, col: CPU_ADJ_CELL.col }, // {4,3}
  { row: CPU_ADJ_CELL.row, col: CPU_ADJ_CELL.col - 1 }, // {3,2}
  { row: CPU_ADJ_CELL.row, col: CPU_ADJ_CELL.col + 1 }, // {3,4}
];
// ターン2ムーブフェイズの接触で、CPU(defender)が強制移動する自分のゲート（上辺中央）。
const CPU_GATE = GATE_POSITIONS[SEAT_TO_SIDE[CPU_SEAT]]; // {row:0,col:3}
// 接触後のCPUターンで、CPUがゲートから1マス出る先（ターン3で相手ゲートを空けるため）。
const CPU_LEAVE_CELL = { row: 1, col: 3 };

// あなたの初期手札は「空」で始める（物理ルール通り＝1ターン目はまだ手札が無いので
// ムーブフェイズから始まる、という説明をチュートリアルで見せるため）。ターン2ハンド
// フェイズの「プレゼント」、ターン3の「ジャンプ台」は、必要になったタイミングで山札から
// 引く形（＝練習用に配る）にする。山札の並びはDECK_ORDER参照。
const SELF_HAND = [];
// CPUの初期手札（接触で1枚奪う体験のため数枚持たせる。中身は裏向きで見えない）。
const CPU_HAND = ["blue-choosable-trap", "pink-present", "orange-harvest-sow"];

// 盤面49マスの裏向きフィラー（表向きの特別マス以外を埋める）。中身は裏向きで見えないため
// 決定的な循環リストで十分。
const FILLER_CARDS = [
  "red-counter-lock",
  "orange-harvest-sow",
  "yellow-sleight-of-hand",
  "green-joint-construction",
  "blue-choosable-trap",
  "pink-present",
  "purple-trial-ritual",
];

// 山札（残り）・エターナルの決定的な並び。末尾＝一番上＝最初に引かれる、という既存の約束。
// 開始手札を空にしたので、練習で使うカードはこの山札の上から順に「配る（引く）」:
//  ①ターン2ハンドフェイズ開始で pink-present を配る（一番上）
//  ②その pink-present の手札効果『1枚ドロー』で orange-harvest-sow（中立の橙）を引く
//  ③ターン3のムーブ前に red-jump-pad を配る
// 従って上から: pink-present, orange-harvest-sow, red-jump-pad の順（＝配列の末尾から）。
const DECK_ORDER = ["yellow-gamble", "orange-mass-change", "blue-slum-official", "pink-party", "purple-sorry", "red-jump-pad", "orange-harvest-sow", "pink-present"];
// 末尾＝一番上＝最初に引かれる。ターン2の相手ゲート侵攻ボーナスで「緑」のエターナルを
// 獲得させたいので、eternal-green を一番上に置く。
const ETERNAL_ORDER = ["eternal-red", "eternal-purple", "eternal-pink", "eternal-blue", "eternal-yellow", "eternal-orange", "eternal-green"];

// 決定的なシナリオ盤面（state.jsのTUTORIAL_SCENARIO_SETUPが解釈する形）を組み立てる。
function buildScenario() {
  const selfSide = SEAT_TO_SIDE[SELF_SEAT]; // "bottom"
  const cpuSide = SEAT_TO_SIDE[CPU_SEAT]; // "top"

  const pieces = [
    { color: SELF_COLOR, player: SELF_SEAT, location: { zone: "cell", ...GATE_POSITIONS[selfSide] } },
    { color: CPU_COLOR, player: CPU_SEAT, location: { zone: "cell", ...GATE_POSITIONS[cpuSide] } },
  ];

  // 開始時は赤のファーストカード1枚だけロック済み（残り5色は導入演出で順にロックする）。
  const locks = [{ side: selfSide, color: INITIAL_LOCK.color, cardId: INITIAL_LOCK.cardId }];

  // 49マスを裏向きフィラーで埋め、特別マスだけ決め打ちで上書きする。
  //  {5,3}=ゴメンナサイ(表向き、最初の到達先)。
  //  {4,3}=ゴメンナサイの「さらに1マス移動」で開く移動先。緑・紫（=このアークの入手対象色）は
  //        避け、赤（既ロック色）のカウンターロックにしておく（連鎖で開いても手札の勝敗計画に
  //        影響しない。到達効果は「1番少なくロックしているなら1ドロー」で、このプレイヤーは
  //        不発になり“不発”の実例にもなる）。
  const board = [];
  let fillerIndex = 0;
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 7; col++) {
      if (row === ARRIVAL_CELL.row && col === ARRIVAL_CELL.col) {
        board.push({ row, col, cardId: ARRIVAL_CELL.cardId, faceUp: true });
      } else if (row === ARRIVAL_BONUS_CELL.row && col === ARRIVAL_BONUS_CELL.col) {
        board.push({ row, col, cardId: "red-counter-lock", faceUp: false });
      } else if (row === PRESENT_CELL.row && col === PRESENT_CELL.col) {
        // ターン2の「プレゼント」手札効果でここへ裏向きに置くため、空マスにしておく。
        continue;
      } else {
        board.push({ row, col, cardId: FILLER_CARDS[fillerIndex % FILLER_CARDS.length], faceUp: false });
        fillerIndex++;
      }
    }
  }

  return {
    activePlayers: [SELF_SEAT, CPU_SEAT],
    pieces,
    hands: { [SELF_SEAT]: SELF_HAND, [CPU_SEAT]: CPU_HAND },
    locks,
    board,
    piles: { deck: [...DECK_ORDER], eternal: [...ETERNAL_ORDER], first: [], discard: [] },
  };
}

// --- チュートリアル対戦がアクティブかどうか（既存のtutorial.js初回オーバーレイの二重
// 発火を抑制するために公開する。tutorial.jsのinitTutorialAutoStartが参照する） ----------
let battleActive = false;
export function isTutorialBattleActive() {
  return battleActive;
}

// --- 盤面上のセル・DOMセレクタ（台本のハイライト/吹き出し/前方誘導に使う） --------------
const GATE_CELL = GATE_POSITIONS[SEAT_TO_SIDE[SELF_SEAT]]; // {row:6,col:3}
const FRONT_CELL = { row: ARRIVAL_CELL.row, col: ARRIVAL_CELL.col }; // {5,3}（目の前のゴメンナサイ）
const LEFT_CELL = { row: GATE_CELL.row, col: GATE_CELL.col - 1 }; // {6,2}
const RIGHT_CELL = { row: GATE_CELL.row, col: GATE_CELL.col + 1 }; // {6,4}
// ゴメンナサイ到達後の「さらに1マス移動」ボーナス移動：{5,3}から前方{4,3}（カウンターロック）を
// 選ばせる（左右{5,2}{5,4}は警告のみ）。
const BONUS_FRONT = { row: ARRIVAL_BONUS_CELL.row, col: ARRIVAL_BONUS_CELL.col }; // {4,3}
const BONUS_LEFT = { row: FRONT_CELL.row, col: FRONT_CELL.col - 1 }; // {5,2}
const BONUS_RIGHT = { row: FRONT_CELL.row, col: FRONT_CELL.col + 1 }; // {5,4}
// T1で入手・手札化するカード（到達順）。ゴメンナサイ(紫)→カウンターロック(赤)。
const ARRIVAL_BONUS_CARD = "red-counter-lock"; // {4,3}に伏せてあり、ボーナス移動でオープン
const cellSel = (c) => `.cell[data-row="${c.row}"][data-col="${c.col}"]`;
const LOCK_AREA_SEL = ".lock-bottom";
const PHASE_GUIDE_SEL = "#phase-guide-bar button[data-phase]"; // 右下のロック・ハンド・ムーブの3つだけ（隣の設定ボタンは囲わない）
const slotSel = (color) => `.lock-slot[data-side="${SEAT_TO_SIDE[SELF_SEAT]}"][data-index="${COLORS.indexOf(color)}"]`;
const GREEN_SLOT_SEL = slotSel(WINNING_COLOR); // 緑（ターン2の最終ロック）
const PURPLE_SLOT_SEL = slotSel(FIRST_TARGET_COLOR); // 紫（ターン1で入手）
const SELF_PIECE_SEL = `${cellSel(GATE_CELL)} .piece`; // 導入時点では駒はゲートにいる
const CPU_PIECE_SEL = `${cellSel(GATE_POSITIONS[SEAT_TO_SIDE[CPU_SEAT]])} .piece`;
const ARRIVAL_ICON = "assets/icons/arrival-effect.png";
const HAND_EFFECT_ICON = "assets/icons/hand-effect.png";

// --- シナリオ・ドライバ ----------------------------------------------------------------
// 台本を線形のステップ配列として持ち、state.jsのsubscribe()で状態変化を監視して進める。
// ステップ種類:
//  - narrate:      ブロッキング説明（暗幕＋右端/中央コールアウト＋「次へ」ボタンで手動進行）。
//  - reveal:       演出だけを実行して自動で次へ（5枚ロック演出など）。
//  - playerAction: ノンブロッキング小ヒント＋盤面ハイライトで操作を促し、想定操作を検知して
//                  自動で次へ。moveGateを持つステップは「前方以外へ動いたら差し戻して警告」する。
// visuals（highlights/bubbles）は盤面がrender()で作り直されるため、状態変化のたびに再適用する。
let steps = [];
let stepIndex = -1;
let unsubscribe = null;
let scriptRunning = false; // 台本が自分でmoveToken等を呼んでいる間の再入防止
let savedAutoProcessing = null; // チュートリアル前の自動処理設定（終了時に戻す）
let tapHandlerAttached = false; // タップ操作用のdocumentクリックリスナーを付けているか

function selfPiece(state) {
  return state.tokens.find((t) => t.kind === "piece" && t.player === SELF_SEAT);
}
function selfPieceAt(state, cell) {
  const p = selfPiece(state);
  return p && p.location.zone === "cell" && p.location.row === cell.row && p.location.col === cell.col;
}
function selfHasCardInHand(state, cardId) {
  return state.tokens.some(
    (t) => t.kind === "card" && t.location.zone === "hand" && t.location.player === SELF_SEAT && t.cardId === cardId
  );
}
// あなた(A)のロックエリアに、指定色のカードがロックされているか。
function selfHasLockedColor(state, color) {
  const side = SEAT_TO_SIDE[SELF_SEAT];
  const idx = COLORS.indexOf(color);
  return state.tokens.some(
    (t) => t.kind === "card" && t.location.zone === "lock" && t.location.side === side && t.location.index === idx
  );
}
// あなた(A)の手札にあるカードのうち、指定cardIdの手札カードのDOMセレクタ（動的ハイライト用）。
function selfHandCardSelector(state, cardId) {
  const t = state.tokens.find(
    (x) => x.kind === "card" && x.location.zone === "hand" && x.location.player === SELF_SEAT && x.cardId === cardId
  );
  return t ? `.hand-card[data-token-id="${t.id}"]` : null;
}
// あなた(A)の駒を「今いるマス」で常にスポットライトするためのハイライト指定（動的）。
// ユーザー要望「（T1の到達演出の間）駒はずっとスポットライト」。駒が移動しても追従する。
function selfPieceHl(state, { strong = true } = {}) {
  const p = selfPiece(state);
  if (!p || p.location.zone !== "cell") return [];
  return [{ selector: `${cellSel({ row: p.location.row, col: p.location.col })} .piece`, strong }];
}
// 相手（CPU=エイドス）の駒＋アバターを照らす（ユーザー要望2026-08-14: 相手のターンの案内で
// 画面フォーカスを相手のアバターと駒に当てる）。駒は現在地のマス、アバターは data-player 指定。
function cpuPieceAndAvatarHl(state, { strong = true } = {}) {
  const hls = [{ selector: `.player-avatar[data-player="${CPU_SEAT}"]`, strong }];
  const p = state.tokens.find((t) => t.kind === "piece" && t.player === CPU_SEAT);
  if (p && p.location.zone === "cell") {
    hls.push({ selector: `${cellSel({ row: p.location.row, col: p.location.col })} .piece`, strong });
  }
  return hls;
}

// 台本（続き1200で作り直し。ユーザー承認の形）。
//  - lesson: いま習っていること＝それまでに灯ったキューブの数
//      0 動く / 1 到達 / 2 ロック / 3 手札 / 4 接触 / 5 侵攻 / 6 勝利 / 7 全部
//  - 🔴 **最初の1手からすぐ触れる。** 説明は、その場面が来た時にだけ・1回2行まで。
//  - エイドスの口調は物語の決定稿に合わせる（「君」「私」「〜だ」。行末に「。」を付けない）。
//  - camera: { cell | selector, zoom } の所へ寄る。書いていなければ元の位置へ戻る。
//  - 手札・ロックエリアを触る場面は pos: "high"（下に置くと、触る物に文字が重なる）。
function buildSteps() {
  const slots = [{ selector: GREEN_SLOT_SEL, strong: true }, { selector: PURPLE_SLOT_SEL, strong: true }];
  const lockCamera = { selector: LOCK_AREA_SEL, zoom: 1.15 };
  const handCardHl = (cardId) => (state) => {
    const sel = selfHandCardSelector(state, cardId);
    return sel ? [{ selector: sel, strong: true }] : [];
  };
  return [
    // === 動く ===
    {
      kind: "playerAction",
      lesson: 0,
      onEnter: () => setTurnPlayer(SELF_SEAT),
      text: t("tb.move"),
      voice: "move",
      note: { text: t("tb.moveNote") },
      do: t("tb.doCell"),
      camera: { cell: FRONT_CELL, zoom: 1.35 },
      highlights: [{ selector: cellSel(FRONT_CELL), strong: true }],
      bubbles: [{ selector: SELF_PIECE_SEL, text: t("tb.you"), beside: true }],
      moveGate: true,
      gateFrom: GATE_CELL, // 誤って動いた時の差し戻し先
      gateFront: FRONT_CELL, // 受理する移動先（ゴメンナサイ{5,3}）
      gateSides: [LEFT_CELL, RIGHT_CELL],
      advanceWhen: (state) => selfPieceAt(state, FRONT_CELL),
      onAccept: () => playArrivalBurst(FRONT_CELL, ARRIVAL_CELL.cardId),
    },
    // === 到達 ===
    // 読むだけにせず、起きる方の文を本人に押してもらう（ユーザー要望・続き1217「カードのどこの文が到達効果か」）
    {
      kind: "narrate",
      lesson: 1,
      text: t("tb.arrive"),
      voice: "arrive",
      note: { icon: ARRIVAL_ICON, text: t("tb.arriveIcon") },
      do: t("tb.doRead"),
      read: { answer: "arrival", wrong: t("tb.arriveWrong"), right: t("tb.arriveRight"), rightVoice: "arriveRight" },
      card: ARRIVAL_CELL.cardId,
      eidos: "battle_calm",
      camera: { cell: FRONT_CELL, zoom: 1.35 },
      highlights: (state) => selfPieceHl(state),
    },
    {
      kind: "playerAction",
      lesson: 1,
      text: t("tb.bonus"),
      voice: "bonus",
      do: t("tb.doCell"),
      camera: { cell: BONUS_FRONT, zoom: 1.35 },
      highlights: [{ selector: cellSel(BONUS_FRONT), strong: true }],
      moveGate: true,
      gateFrom: FRONT_CELL,
      gateFront: BONUS_FRONT, // カウンターロック{4,3}
      gateSides: [BONUS_LEFT, BONUS_RIGHT],
      advanceWhen: (state) => selfPieceAt(state, BONUS_FRONT),
      // 移動先のカードをオープンし、そこでも到達の演出を出す。
      onAccept: async () => {
        const dest = getState().tokens.find(
          (t) => t.kind === "card" && t.location.zone === "cell" && t.location.row === BONUS_FRONT.row && t.location.col === BONUS_FRONT.col
        );
        if (dest && !dest.faceUp) flipToken(dest.id);
        await playArrivalBurst(BONUS_FRONT, ARRIVAL_BONUS_CARD);
      },
    },
    // 条件が合わず何も起きない例。効果の処理が全部終わってから、乗ったカードが順に手札へ入る。
    {
      kind: "narrate",
      lesson: 1,
      text: t("tb.fizzle"),
      voice: "fizzle",
      note: { text: t("tb.flipNote") },
      card: ARRIVAL_BONUS_CARD,
      camera: { cell: BONUS_FRONT, zoom: 1.35 },
      highlights: (state) => selfPieceHl(state),
      afterNext: async () => {
        await moveCamera(null);
        await suctionCardToHand(ARRIVAL_CELL.cardId, FRONT_CELL);
        await suctionCardToHand(ARRIVAL_BONUS_CARD, BONUS_FRONT);
      },
    },
    // === ロック ===
    {
      kind: "narrate",
      lesson: 2,
      text: t("tb.goal"),
      voice: "goal",
      small: true,
      camera: lockCamera,
      highlights: [{ selector: LOCK_AREA_SEL, strong: true }],
    },
    { kind: "reveal", lesson: 2, tip: t("tb.five"), voice: "five", camera: lockCamera, runReveal: revealFiveLocks },
    {
      kind: "narrate",
      lesson: 2,
      text: t("tb.two"),
      voice: "two",
      small: true,
      camera: lockCamera,
      highlights: slots,
    },
    {
      kind: "narrate",
      lesson: 2,
      text: t("tb.pass"),
      voice: "pass",
      note: { text: t("tb.passNote") },
      buttonLabel: t("tb.endTurn"),
      // 相手の番なので、エイドスの駒とアバターへ目を向ける（ユーザー要望2026-08-14）
      highlights: (state) => cpuPieceAndAvatarHl(state, { strong: true }),
      afterNext: scriptCpuApproach,
    },
    {
      kind: "narrate",
      lesson: 2,
      text: t("tb.order"),
      voice: "order",
      note: { text: t("tb.orderNote") },
      side: "left", // 右下の案内板を隠さない
      highlights: [{ selector: PHASE_GUIDE_SEL, strong: true, together: true }],
      raise: "tb-raise-phases", // 暗い幕より手前へ
    },
    {
      kind: "playerAction",
      lesson: 2,
      text: t("tb.lock"),
      voice: "lock",
      note: { text: t("tb.lockNote") },
      do: t("tb.doPurple"),
      pos: "high",
      handEffectCard: ARRIVAL_CELL.cardId, // 紫(purple-sorry)
      onHandEffect: scriptLockPurple,
      // 【不具合報告#354】やり方が違っても、**結果（紫がロックされた）が同じなら先へ進める**。
      advanceWhen: (state) => selfHasLockedColor(state, FIRST_TARGET_COLOR),
      highlights: (state) => [...handCardHl(ARRIVAL_CELL.cardId)(state), { selector: PURPLE_SLOT_SEL, strong: true }],
    },
    // === 手札 ===
    {
      kind: "narrate",
      lesson: 3,
      text: t("tb.hand"),
      voice: "hand",
      buttonLabel: t("tb.take"),
      eidos: "battle_calm",
      afterNext: deliverTopDeckCard, // 山札の一番上（pink-present）を手札へ
    },
    {
      kind: "narrate",
      lesson: 3,
      text: t("tb.handRead"),
      voice: "handRead",
      note: { icon: HAND_EFFECT_ICON, text: t("tb.useIcon") },
      do: t("tb.doRead"),
      card: HAND_EFFECT_CARD,
      eidos: "battle_calm",
      read: { answer: "hand", wrong: t("tb.handWrong") },
    },
    {
      kind: "playerAction",
      lesson: 3,
      text: t("tb.use"),
      voice: "use",
      do: t("tb.doPresent"),
      card: HAND_EFFECT_CARD,
      pos: "high",
      handEffectCard: HAND_EFFECT_CARD,
      onHandEffect: async () => {}, // 置き場所は次のステップで選ぶ
      highlights: handCardHl(HAND_EFFECT_CARD),
    },
    {
      kind: "playerAction",
      lesson: 3,
      text: t("tb.place"),
      voice: "place",
      note: { text: t("tb.placeNote") },
      do: t("tb.doPlace"),
      camera: { cell: CPU_ADJ_CELL, zoom: 1.35 },
      placeCells: PRESENT_TARGET_CELLS,
      needsHandCard: HAND_EFFECT_CARD,
      onPlace: placePresentAt,
      highlights: PRESENT_TARGET_CELLS.map((c) => ({ selector: cellSel(c), strong: true })),
    },
    // === 接触 ===
    {
      kind: "playerAction",
      lesson: 4,
      text: t("tb.contact"),
      voice: "contact",
      note: { text: t("tb.contactNote") },
      do: t("tb.doContact"),
      camera: { cell: CPU_ADJ_CELL, zoom: 1.35 },
      contactCell: CPU_ADJ_CELL,
      onContact: scriptContact,
      highlights: [{ selector: cellSel(CPU_ADJ_CELL), strong: true }],
      bubbles: [{ selector: `${cellSel(CPU_ADJ_CELL)} .piece`, text: t("tb.eidosPiece") }],
    },
    // === 侵攻 ===
    {
      kind: "narrate",
      lesson: 5,
      text: t("tb.pushed"),
      voice: "pushed",
      eidos: "battle_calm",
      buttonLabel: t("tb.endTurn"),
      highlights: (state) => cpuPieceAndAvatarHl(state, { strong: true }),
    },
    { kind: "reveal", lesson: 5, tip: t("tb.leave"), voice: "leave", runReveal: scriptCpuLeaveGate },
    {
      kind: "playerAction",
      lesson: 5,
      text: t("tb.gate"),
      voice: "gate",
      note: { text: t("tb.gateNote") },
      do: t("tb.doGate"),
      moveGate: true,
      gateFrom: ARRIVAL_BONUS_CELL, // 現在地（{4,3}）＝差し戻し先
      gateFront: CPU_GATE,
      gateSides: [],
      advanceWhen: (state) => selfPieceAt(state, CPU_GATE),
      highlights: [{ selector: cellSel(CPU_GATE), strong: true }],
    },
    {
      kind: "narrate",
      lesson: 5,
      text: t("tb.invade"),
      voice: "invade",
      note: { text: t("tb.invadeNote") },
      small: true,
      buttonLabel: t("tb.endTurn"),
      camera: { cell: CPU_GATE, zoom: 1.35 },
      highlights: (state) => selfPieceHl(state),
      afterNext: () => moveCamera(null),
    },
    // === 勝利 ===
    { kind: "reveal", lesson: 6, runReveal: scriptGateInvasionWin },
    // 7色そろった後の「これで勝利」（ユーザー要望#103続き2026-08-15）。ゲームの勝利の窓ではなく台本の
    // セリフ。この間 battleActive は true のままなので checkForVictory は抑止される。押すと
    // finishTutorialBattle("completed") ＝物語の続き（SCENE2→エイドス戦）へ進む。
    {
      kind: "narrate",
      lesson: 7,
      text: t("tb.win"),
      voice: "win",
      eidos: "battle_calm",
      small: true,
      camera: lockCamera, // そろった7色を見せる
      buttonLabel: t("tb.go"),
      highlights: [{ selector: LOCK_AREA_SEL, strong: true }],
      isLast: true,
    },
  ];
}

// 現在のステップのハイライト/吹き出しを（再）適用する。render()で盤面DOMが作り直される
// たびに呼ぶ必要があるため、onDriverStateからも呼ぶ。
function applyStepVisuals(step) {
  // highlights/bubbles は配列、または「現在の状態から配列を返す関数」（動的セレクタ用）。
  const hl = typeof step.highlights === "function" ? step.highlights(getState()) : (step.highlights ?? []);
  const bb = typeof step.bubbles === "function" ? step.bubbles(getState()) : (step.bubbles ?? []);
  setHighlights(hl, step.raise);
  setBubbles(bb);
}

// 各ステップに入った時点の盤面状態のスナップショット（「戻る」で盤面ごと巻き戻すため）。
let restStateFor = [];
const cloneState = () => structuredClone(getState());

// index番目のステップから「戻る」時の戻り先（revealステップは瞬間的なので飛ばす）。
function prevBackTarget(index) {
  for (let i = index - 1; i >= 0; i--) {
    if (steps[i] && steps[i].kind !== "reveal" && restStateFor[i] !== undefined) return i;
  }
  return null;
}

// ステップのUI（モーダル/ヒント/ハイライト/タップ）を表示する。状態の副作用(onEnter)は
// 含まない（「戻る」で復帰する時はスナップショットから状態を戻すため、UIだけ出し直す）。
function showStepUi(step, index) {
  void moveCamera(step.camera ?? null);
  const look = {
    lesson: step.lesson, note: step.note, card: step.card, eidos: step.eidos, side: step.side, small: step.small, pos: step.pos, voice: step.voice, nextVoice: step.read?.rightVoice ?? steps[index + 1]?.voice, afterVoice: steps[index + 1]?.voice,
  };
  if (step.kind === "narrate") {
    showBlockingHint({
      ...look,
      text: step.text,
      buttonLabel: step.buttonLabel,
      showBack: prevBackTarget(index) !== null,
      onBack: () => goBack(index),
      do: step.do,
      read: step.read,
      onNext: async () => {
        if (step.isLast) {
          finishTutorialBattle("completed");
          return;
        }
        // afterNext（例: カードを手札へゆっくり吸い込むアニメ）があれば、セリフを引っ込めて
        // 実行してから次へ。実行中はドライバの再入を止める。
        if (step.afterNext) {
          hideBlockingHint();
          clearHighlights();
          if (!(await runScript(step.afterNext))) return;
        }
        goToStep(index + 1);
      },
    });
    applyStepVisuals(step);
  } else if (step.kind === "playerAction") {
    showTip(step.text, { ...look, do: step.do });
    applyStepVisuals(step);
    if (step.moveGate || step.handEffectCard || step.contactCell || step.placeCells) attachTapHandler();
  }
}

// カメラ。target: { cell | selector, zoom } / null ＝元の位置。動きを切っている人には何もしない（main.js 側の判断）。
async function moveCamera(target) {
  try {
    if (target) await focusCameraHelper?.(target.selector ?? cellSel(target.cell), target.zoom);
    else await cameraHomeHelper?.();
  } catch (e) {
    /* 寄れなくても、台本は必ず先へ進む */
  }
}

// 【#1093・続き1187】次の操作に要るカードが手札に無ければ、手札へ戻す（押す物が無いまま止まらないための保険）。
//   ⚠ 相手（CPU）の手札にも同じ名前のカードが在るので、盤面とロックだけを探す。
function bringBackNeededCard(step) {
  const need = step.handEffectCard ?? step.needsHandCard;
  if (!need || selfHasCardInHand(getState(), need)) return;
  if (step.advanceWhen && step.advanceWhen(getState())) return; // もう済んでいる
  const lost = getState().tokens.find((x) => x.kind === "card" && x.cardId === need && (x.location.zone === "cell" || x.location.zone === "lock"));
  if (!lost) return;
  scriptRunning = true;
  moveToken(lost.id, { zone: "hand", player: SELF_SEAT });
  scriptRunning = false;
}

async function goToStep(index) {
  const prev = steps[stepIndex];
  if (prev && prev.onLeave) prev.onLeave();
  detachTapHandler(); // 前のplayerActionステップのタップリスナーを確実に外す
  clearHighlights();
  clearBubbles();

  stepIndex = index;
  const step = steps[index];
  if (!step) {
    // 末尾を超えた＝最終ステップまで到達し切った＝完了。中断（「終了する」ボタン）とは区別し、
    // 完了ハンドラ（物語の完了シーン→エイドス戦）へ遷移する。最終ステップの演出(reveal)の後は
    // isLast の「とじる」ボタンを廃したため、この経路が正規の完了経路になる。
    finishTutorialBattle("completed");
    return;
  }
  if (step.onEnter) step.onEnter();
  bringBackNeededCard(step);
  // このステップに入った時点の状態を記録（「戻る」で復帰できるように）。
  restStateFor[index] = cloneState();

  if (step.kind === "reveal") {
    void moveCamera(step.camera ?? null);
    hideBlockingHint();
    if (step.tip) showTip(step.tip, { lesson: step.lesson, voice: step.voice, nextVoice: steps[index + 1]?.voice });
    if (!(await runScript(step.runReveal)) || !(await 話し終わるまで())) return;
    hideTip();
    goToStep(index + 1);
    return;
  }
  // 【#354】このステップに入った時点で、もう目標が満たされていることがある（前の案内を読んで
  // いる間に、プレイヤーが自分で先にやってしまった場合）。onDriverState は**状態が変わった時**
  // にしか呼ばれないので、それだけに任せると誰も先へ進めない。入り口でも一度だけ見る。
  if (step.kind === "playerAction" && step.advanceWhen && step.advanceWhen(getState())) {
    if (await runScript(step.onAccept)) goToStep(index + 1);
    return;
  }
  showStepUi(step, index);
}

// 「戻る」: 1つ前の（revealでない）ステップへ戻り、盤面もその時点のスナップショットへ復元する。
function goBack(fromIndex) {
  const target = prevBackTarget(fromIndex);
  if (target === null) return;
  const prev = steps[fromIndex];
  if (prev && prev.onLeave) prev.onLeave();
  detachTapHandler();
  clearHighlights();
  clearBubbles();
  hideTip();
  // スナップショットの復元中はドライバの再入（onDriverState）を止める。
  scriptRunning = true;
  stepIndex = target;
  const snap = restStateFor[target];
  if (snap) hydrateState(structuredClone(snap));
  scriptRunning = false;
  showStepUi(steps[target], target);
}

function onDriverState(state) {
  const step = steps[stepIndex];
  if (!step || scriptRunning) return;

  // 盤面が作り直されているのでハイライト/吹き出しを再適用（narrate/playerActionとも）。
  if (step.kind === "narrate" || step.kind === "playerAction") applyStepVisuals(step);

  if (step.kind !== "playerAction") return;
  bringBackNeededCard(step);

  // 前方誘導ステップ: 駒が前方(gateFront)へ来たら受理、それ以外のマスへ動いたら差し戻して警告。
  // 受理する移動先(gateFront)・差し戻し先(gateFrom)はステップごとに指定する（初回移動と
  // ボーナス移動で位置が違うため）。
  if (step.moveGate) {
    const front = step.gateFront ?? FRONT_CELL;
    const from = step.gateFrom ?? GATE_CELL;
    const p = selfPiece(state);
    if (p && p.location.zone === "cell") {
      const atFront = p.location.row === front.row && p.location.col === front.col;
      const atFrom = p.location.row === from.row && p.location.col === from.col;
      if (!atFront && !atFrom) {
        // 前方以外へ動いた → 差し戻して警告（誤操作を物理的に無かったことにする）。
        scriptRunning = true;
        moveToken(p.id, { zone: "cell", ...from });
        scriptRunning = false;
        flashWarning(t("tb.warn"));
        return;
      }
    }
  }

  if (step.advanceWhen && step.advanceWhen(state)) {
    hideTip();
    clearHighlights();
    clearBubbles();
    void runScript(step.onAccept).then((続く) => 続く && goToStep(stepIndex + 1));
  }
}

// --- 台本の演出 ------------------------------------------------------------------------

// 導入演出: ファーストカード以外の5色を順にロックする（1枚ずつ、ロック効果アニメ付き）。
async function revealFiveLocks() {
  const side = SEAT_TO_SIDE[SELF_SEAT];
  for (const lock of REVEAL_LOCKS) {
    tutorialLockCard(side, lock.color, lock.cardId);
    if (triggerLockEffectHelper) {
      triggerLockEffectHelper(lock.cardId, { zone: "lock", side, index: COLORS.indexOf(lock.color) });
    }
    await delay(520);
  }
  await 演出が終わるまで(ロックの余韻); // 4色目の覚醒のカットインも見終わってから、次のセリフへ
}

// 到達演出（柱状バースト＋効果音）だけを出す。指定マスの指定カードの色で光らせる。
// T1は「到達→拡大→説明→ボーナス移動→手札化」を1手ずつステップに分けたため、演出と
// 状態変化（移動・手札化）を別々の小関数に分解している（旧acquireArrivalCardを分割）。
async function playArrivalBurst(cell, cardId) {
  const card = getState().tokens.find(
    (t) => t.kind === "card" && t.location.zone === "cell" && t.location.row === cell.row && t.location.col === cell.col && t.cardId === cardId
  );
  // 本番と同じ到達の光と音。🔴 ロックの演出を流用しない（到達なのに鎖と錠前が出ていた・続き1212）
  if (card) playArrivalEffectHelper?.(card.cardId, card.location);
  await 演出が終わるまで();
}

// 盤面のマスにある指定カードを、ドロー演出のようにゆっくり手札へ吸い込む（flyBoardCardToHand
// ＝main.jsから注入）。演出が終わってから実際に手札へ移す（MOVE_TOKENが手札(A)への移動で
// 自動的に表向きにする）。
async function suctionCardToHand(cardId, cell) {
  const token = getState().tokens.find(
    (t) => t.kind === "card" && t.location.zone === "cell" && t.location.row === cell.row && t.location.col === cell.col && t.cardId === cardId
  );
  if (!token) return;
  const run = battleRun;
  if (flyBoardCardToHandHelper) await flyBoardCardToHandHelper(token.id, SELF_SEAT);
  続けてよい(run);
  moveToken(token.id, { zone: "hand", player: SELF_SEAT });
}

// 山札の一番上を、山札→手札の飛翔アニメ付きで1枚引く（flyDrawnCardToHand＝main.jsから注入。
// 「1枚ドロー」ボタンや手札効果のドローと同じ演出）。ユーザー要望「ドローはちゃんと山札から
// 持ってくるアニメを使って」。
async function drawTopDeckAnimated() {
  const deck = getState().piles?.deck ?? [];
  const topCardId = deck[deck.length - 1]; // 末尾＝一番上＝次に引かれる
  if (!topCardId) return;
  const run = battleRun;
  if (flyDrawnCardToHandHelper) await flyDrawnCardToHandHelper(SELF_SEAT, topCardId);
  続けてよい(run);
  drawFromPile("deck", { zone: "hand", player: SELF_SEAT });
  await delay(200);
}

// 練習用に山札の一番上のカードを手札へ配る（開始手札を空にした代わり。DECK_ORDERの
// 一番上に、配りたいカードを順に積んである）。
async function deliverTopDeckCard() {
  await drawTopDeckAnimated();
  await delay(150);
}

// CPU（相手）の台本ターン。ジャンプ台等で一気に近づき、あなたの駒の隣({3,3})へ来る。
// ターン管理はnextTurn()で A→C→A と進める（自動処理OFFなのでフェイズ待ち等は起きない）。
// CPUが移動した先のマスのカードをオープンして手札に加える台本演出（ユーザー要望）。実際の
// 「移動＝移動先が裏向きならオープンし到達、そのカードは原則手札に加わる」を一応見せる。
// オープン（表向き）を一瞬見せてから、CPUの手札へ移す（CPUの手札は裏向き＝中身は見えない）。
async function cpuPickupCardAt(cell) {
  const card = getState().tokens.find(
    (t) => t.kind === "card" && t.location.zone === "cell" && t.location.row === cell.row && t.location.col === cell.col
  );
  if (!card) return;
  if (!card.faceUp) {
    flipToken(card.id);
    await delay(700); // オープンを見せる
  }
  moveToken(card.id, { zone: "hand", player: CPU_SEAT }); // 手札へ（CPUの手札なので裏向きになる）
  await delay(400);
}

async function scriptCpuApproach() {
  nextTurn(); // あなた(A) → CPU(C)：相手のターン
  // 「CPU先生のターン」トースト（turn-announce.js＝2200ms表示＋500msフェード）が完全に
  // 消えてから駒を動かす（ユーザー要望「表示が被って移動が見えない」）。
  await delay(TURN_ANNOUNCE_MS);
  const cpu = getState().tokens.find((t) => t.kind === "piece" && t.player === CPU_SEAT);
  if (cpu) {
    moveToken(cpu.id, { zone: "cell", ...CPU_APPROACH_MID }); // 一気に接近（ジャンプ台の見せ場）
    await delay(800);
    moveToken(cpu.id, { zone: "cell", ...CPU_ADJ_CELL }); // あなたの隣へ
    await delay(800);
    await cpuPickupCardAt(CPU_ADJ_CELL); // 移動先のカードをオープンして手札に加える演出
  }
  nextTurn(); // CPU(C) → あなた(A)：ターン2
  await delay(500);
}

// ターン2ロックフェイズ: 手札の「紫（ゴメンナサイ）」をタップで自動ロックする。手札から
// ロックエリアの紫スロットへ移す（MOVE_TOKENがロックへの移動で自動的に表向きにする）。
async function scriptLockPurple() {
  const side = SEAT_TO_SIDE[SELF_SEAT];
  const idx = COLORS.indexOf(FIRST_TARGET_COLOR); // 紫
  const purple = getState().tokens.find(
    (t) => t.kind === "card" && t.location.zone === "hand" && t.location.player === SELF_SEAT && t.cardId === ARRIVAL_CELL.cardId
  );
  if (purple) {
    moveToken(purple.id, { zone: "lock", side, index: idx });
    if (triggerLockEffectHelper) triggerLockEffectHelper(purple.cardId, { zone: "lock", side, index: idx });
  }
  await 演出が終わるまで(ロックの余韻); // 鎖と錠前、続く「あと1色」の光まで見終わってから
}

// ターン2ハンドフェイズ: 「プレゼント」の手札効果を台本再現する。プレイヤーが選んだ相手の
// 隣のマス(cell)へ、手札のプレゼントを置き（MOVE_TOKENが場への移動で自動的に裏向きにする）、
// 山札から1枚ドローする。
async function placePresentAt(cell) {
  const present = getState().tokens.find(
    (t) => t.kind === "card" && t.location.zone === "hand" && t.location.player === SELF_SEAT && t.cardId === HAND_EFFECT_CARD
  );
  if (present) moveToken(present.id, { zone: "cell", ...cell });
  await delay(500);
  await drawTopDeckAnimated(); // プレゼントの「1枚ドロー」（山札→手札の飛翔アニメ付き）
  await delay(200);
}

// ターン2ムーブフェイズ: 隣のCPUへの「接触」を台本再現する。承認フロー（pendingContact）
// には乗らず、タックル演出＋結果モーダル（main.jsのplayScriptedContact）を流用し、状態
// 変化＝CPUの手札を1枚奪う＋CPUを自分のゲートへ強制移動、はapplyStateChangeで行う。
async function scriptContact() {
  await moveCamera(null); // 駒が自分のゲートまで飛ぶので、盤の全体が見える所から見せる
  const state = getState();
  const attacker = state.tokens.find((t) => t.kind === "piece" && t.player === SELF_SEAT);
  const defender = state.tokens.find((t) => t.kind === "piece" && t.player === CPU_SEAT);
  const cpuHand = state.tokens.filter(
    (t) => t.kind === "card" && t.location.zone === "hand" && t.location.player === CPU_SEAT
  );
  const stolen = cpuHand[0] ?? null;

  const run = battleRun;
  const applyStateChange = () => {
    if (run !== battleRun) return;
    // 相手の手札を1枚あなたの手札へ（MOVE_TOKENが手札(A)への移動で自動的に表向きにする）。
    if (stolen) moveToken(stolen.id, { zone: "hand", player: SELF_SEAT });
    // 相手を自分のゲートへ強制移動する（ゲートのカードへの到達＝オープン＆手札入りは、タックル
    // 演出が終わった後に下の cpuPickupCardAt で行う）。
    if (defender) moveToken(defender.id, { zone: "cell", ...CPU_GATE });
  };

  if (playScriptedContactHelper) {
    await playScriptedContactHelper({
      attackerPieceId: attacker?.id,
      defenderPieceId: defender?.id,
      attacker: SELF_SEAT,
      defender: CPU_SEAT,
      stolenCardId: stolen?.cardId ?? null,
      role: "attacker", // 1人プレイなので「あなたが奪った」側の文面だけ出す
      applyStateChange,
    });
  } else {
    applyStateChange();
  }
  // #6（ユーザー報告2026-08-14）: 強制移動は「移動」なので、移動先＝エイドスのゲートのカードに
  // 到達する。以前は表向きにするだけで場に残っていたので、オープンしてエイドスの手札に加える
  // （到達後の既定処理＝カードを手札へ。CPUの移動先ピックアップと同じ cpuPickupCardAt を流用）。
  続けてよい(run);
  if (defender) await cpuPickupCardAt(CPU_GATE);
  await delay(300);
}

// 接触後のCPUターン: CPUがゲート({0,3})から1マス出る({1,3})。ターン3で相手ゲートを
// 空けておくため（自動で次へ）。
async function scriptCpuLeaveGate() {
  nextTurn(); // あなた(A) → CPU(C)
  await delay(TURN_ANNOUNCE_MS); // 「CPU先生のターン」トーストが消えてから動かす
  const cpu = getState().tokens.find((t) => t.kind === "piece" && t.player === CPU_SEAT);
  if (cpu) {
    moveToken(cpu.id, { zone: "cell", ...CPU_LEAVE_CELL });
    await delay(800);
    await cpuPickupCardAt(CPU_LEAVE_CELL); // 移動先のカードをオープンして手札に加える演出
  }
  nextTurn(); // CPU(C) → あなた(A)：ターン3
  await delay(400);
}

// ターン3の相手ゲート侵攻ボーナスを台本再現する。auto-processingはOFF（実ゲート侵攻フローは
// 走らない）なので、盤外のエターナルの山の一番上（＝eternal-green）を緑のロックスロットへ直接
// 引き出してロックする＝「エターナル獲得＆ロック」の見せ場。これで緑（7色目）が埋まり7色そろう。
// 勝利演出はmain.jsのcheckForVictoryをチュートリアル中はスキップしているため、次の台本ステップ
// （勝利ナレーション）で締める。
async function scriptGateInvasionWin() {
  const side = SEAT_TO_SIDE[SELF_SEAT];
  const greenIdx = COLORS.indexOf(WINNING_COLOR); // 緑
  await delay(500);

  // 演出①: 相手ゲート侵攻ボーナス＝相手の手札を半分（切り上げ）奪う。CPUの手札から1枚ずつ、
  // 自分の手札へ飛翔アニメ（ドロー演出を流用＝裏向きゴースト）で移す。CPUの手札は裏向きなので、
  // 奪った瞬間に自分の手札で表向きになる。ユーザー要望「実際に半分手札を奪う演出が欲しい」。
  const cpuHand = getState().tokens.filter(
    (t) => t.kind === "card" && t.location.zone === "hand" && t.location.player === CPU_SEAT
  );
  // 本番のゲート侵攻と同じ「半分（端数切り捨て）」に合わせる（gate-invasion.js の
  // Math.floor(defenderHand.length / 2)）。以前は Math.ceil で、5枚のとき3枚奪ってしまっていた
  // （ユーザー報告2026-08-15。正しくは2枚）。
  const stealCount = Math.floor(cpuHand.length / 2);
  if (stealCount > 0) {
    showTip(t("tb.steal", { n: stealCount }), { lesson: 6, eidos: null, voice: "steal", nextVoice: "eternal" });
    await delay(500);
    for (let i = 0; i < stealCount; i++) {
      const card = cpuHand[i];
      if (!card) break;
      // 相手（CPU）の手札エリアから自分の手札エリアへ「奪う」軌道で飛ばす（オンラインの
      // playGateInvasionStealAnimと同じ、相手の手札からの飛翔）。飛んでいる間は裏向き、着地で
      // moveTokenが自分の手札へ移す＝表向きになる（奪ってみて中身が分かる、という見せ方）。
      const run = battleRun;
      if (flyHandCardBetweenSeatsHelper) await flyHandCardBetweenSeatsHelper(CPU_SEAT, SELF_SEAT, card.cardId, false);
      続けてよい(run);
      moveToken(card.id, { zone: "hand", player: SELF_SEAT });
      await delay(320);
    }
    await delay(500);
  }

  // 演出②: 盤外の「エターナルカード（緑）」を獲得し、7色目としてロックする。本番のゲート侵攻と
  // 同じ3Dフリップ＋色バースト演出(playEternalAcquisitionAnim)を再生してから、実際にロックする
  // （ユーザー要望#103「チュートリアルでもエターナルのフリップ演出を入れてほしい」）。演出が
  // 無効／ヘルパー未注入なら、そのまま即ロックにフォールバックする。
  await 話し終わるまで(true);
  showTip(t("tb.eternal"), { lesson: 6, eidos: null, voice: "eternal" });
  await delay(1700);
  await 話し終わるまで(true);
  hideTip(); // 獲得の見せ場に文字を重ねない
  // 本番同様「先に7色目をロック」→ 演出がそのカードを着地まで隠す(suppressedEternalLockRender)、
  // の順にする（逆にすると着地前にロックスロットへ先に見えてしまう）。チュートリアル中は
  // isTutorialBattleActive()==true なので、このロックで checkForVictory は発火しない。
  drawFromPile("eternal", { zone: "lock", side, index: greenIdx });
  if (playEternalAcquisitionAnimHelper) {
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      try {
        playEternalAcquisitionAnimHelper(SELF_SEAT, `eternal-${WINNING_COLOR}`, { color: WINNING_COLOR }, finish);
      } catch (e) {
        finish();
      }
      setTimeout(finish, 8000); // 保険（演出が完了コールバックを呼ばない事故でも先へ進む）
    });
  }
  if (triggerLockEffectHelper) triggerLockEffectHelper(`eternal-${WINNING_COLOR}`, { zone: "lock", side, index: greenIdx });
  await 演出が終わるまで(ロックの余韻);
}

// --- タップ操作（前方移動・手札効果・接触） --------------------------------------------
// ドラッグ移動は既存のonDragEnd(main.js)がそのまま担うが、タップでも操作できるように、
// 該当ステップの間だけdocumentにクリックリスナーを付ける（手札カードは#game-tableの
// 外にあるためdocumentに付ける）。想定操作だけを受け付け、想定外は無視/警告する。
function attachTapHandler() {
  if (tapHandlerAttached) return;
  // captureフェーズで登録する。ゲーム本体の手札カード/盤面のハンドラより先に（トップダウンで）
  // このハンドラが動くようにするため。
  // clickは盤面のマス（移動・接触）用。手札カードは「掴む(ドラッグ)」挙動がpointerdownで
  // 先に走り、clickが発火しない/カードが動いてしまう（ユーザー報告「プレゼントをクリック
  // してもカードを掴むだけで手札効果が発動しない」）ため、手札効果ステップはpointerdownを
  // 先取りして、掴む前に効果を起動する。
  document.addEventListener("click", onTutorialTap, true);
  document.addEventListener("pointerdown", onTutorialPointerDown, true);
  tapHandlerAttached = true;
}
function detachTapHandler() {
  if (!tapHandlerAttached) return;
  document.removeEventListener("click", onTutorialTap, true);
  document.removeEventListener("pointerdown", onTutorialPointerDown, true);
  tapHandlerAttached = false;
}
// 手札カード・相手駒・配置候補マスへのpointerdownを「掴む」前に横取りして、想定の操作
// （手札効果／接触／カード配置）を起動する。draggableに奪われてclickが発火しない対策。
function onTutorialPointerDown(e) {
  const step = steps[stepIndex];
  if (!step || scriptRunning) return;
  const elements = document.elementsFromPoint(e.clientX, e.clientY);

  // 手札効果ステップ: 対象の手札カードを掴む前に効果を起動。
  if (step.handEffectCard) {
    const sel = selfHandCardSelector(getState(), step.handEffectCard);
    if (!sel) return;
    const handCards = [];
    for (const el of elements) {
      const hc = el.closest?.(".hand-card");
      if (hc && !handCards.includes(hc)) handCards.push(hc);
    }
    const target = closestHandCardByCenter(handCards, e.clientX, e.clientY);
    if (target && target.matches(sel)) {
      e.stopPropagation();
      e.preventDefault();
      runTappedAction(step.onHandEffect);
    }
    return;
  }

  // 接触ステップ／配置ステップ: 目的のマス（相手駒のマス／配置候補マス）への操作を先取り。
  if (step.contactCell || step.placeCells) {
    const cells = [];
    for (const el of elements) {
      const c = el.closest?.(".cell");
      if (c && !cells.includes(c)) cells.push(c);
    }
    const hit = (cell) => cells.some((c) => Number(c.dataset.row) === cell.row && Number(c.dataset.col) === cell.col);
    if (step.contactCell && hit(step.contactCell)) {
      e.stopPropagation();
      e.preventDefault();
      runTappedAction(step.onContact);
      return;
    }
    if (step.placeCells) {
      const target = step.placeCells.find((c) => hit(c));
      if (target) {
        e.stopPropagation();
        e.preventDefault();
        runTappedAction(() => step.onPlace(target));
      }
    }
  }
}
async function onTutorialTap(e) {
  const step = steps[stepIndex];
  if (!step || scriptRunning) return;

  // 3D盤面ではネイティブclickのe.targetが（preserve-3dの階層のせいで）実際に見えている
  // 要素と食い違うため、コードベース共通の方式（main.jsのfindDraggableAt等）と同じく
  // document.elementsFromPoint()で座標直下の要素を上から調べる。
  const elements = document.elementsFromPoint(e.clientX, e.clientY);

  // 手札効果ステップ: 指定の手札カードをタップしたら効果を実行して次へ。
  if (step.handEffectCard) {
    const sel = selfHandCardSelector(getState(), step.handEffectCard);
    const handCards = [];
    for (const el of elements) {
      const hc = el.closest?.(".hand-card");
      if (hc && !handCards.includes(hc)) handCards.push(hc);
    }
    const target = closestHandCardByCenter(handCards, e.clientX, e.clientY);
    if (target && sel && target.matches(sel)) {
      e.stopPropagation();
      e.preventDefault();
      await runTappedAction(step.onHandEffect);
    }
    return;
  }

  // 座標直下の全ての.cellを集める。3Dで手前の駒（今いるマスの駒）が奥の移動先マスを
  // 視覚的に隠すため、「最前面の.cell 1つ」だと自駒のいるマスばかり拾ってしまい、目的の
  // マスが取れない（ユーザー報告「ボーナス移動の移動先クリックが効かない。掴んでDropは
  // できる」＝ドラッグ中は駒が浮くので隠れないが、クリック時は駒が居座って隠す、が原因）。
  // 候補全部を集めて「目的のマスが含まれるか」で判定する。
  const cells = [];
  for (const el of elements) {
    const c = el.closest?.(".cell");
    if (c && !cells.includes(c)) cells.push(c);
  }
  const hitCell = (cell) => cells.some((c) => Number(c.dataset.row) === cell.row && Number(c.dataset.col) === cell.col);

  // 接触ステップ: 隣のCPUの駒のマスをタップしたら接触を実行して次へ。
  if (step.contactCell) {
    if (hitCell(step.contactCell)) {
      e.stopPropagation();
      e.preventDefault();
      await runTappedAction(step.onContact);
    }
    return;
  }

  // 配置ステップ: 候補マスをタップしたらそこへカードを置いて次へ。
  if (step.placeCells) {
    const target = step.placeCells.find((c) => hitCell(c));
    if (target) {
      e.stopPropagation();
      e.preventDefault();
      await runTappedAction(() => step.onPlace(target));
    }
    return;
  }

  // 前方移動ステップ: 受理する移動先(gateFront)へ移動。左右(gateSides)は警告のみ。
  if (step.moveGate) {
    const front = step.gateFront ?? FRONT_CELL;
    const sides = step.gateSides ?? [LEFT_CELL, RIGHT_CELL];
    if (hitCell(front)) {
      e.stopPropagation();
      e.preventDefault();
      const p = selfPiece(getState());
      if (p) {
        scriptRunning = true;
        moveToken(p.id, { zone: "cell", ...front });
        scriptRunning = false;
        // moveToken後の状態でadvanceWhenを評価させるため、明示的にドライバへ通知する。
        onDriverState(getState());
      }
    } else if (sides.some((s) => hitCell(s))) {
      flashWarning(t("tb.warn"));
    }
  }
}

// 重なり合う手札カード候補の中から、クリック座標に一番近い中心のものを選ぶ
// （main.jsのclosestByCenterと同じ考え方。扇形レイアウトの重なり対策）。
function closestHandCardByCenter(candidates, clientX, clientY) {
  let best = null;
  let bestDist = Infinity;
  for (const el of candidates) {
    const r = el.getBoundingClientRect();
    const dx = clientX - (r.left + r.width / 2);
    const dy = clientY - (r.top + r.height / 2);
    const dist = dx * dx + dy * dy;
    if (dist < bestDist) {
      bestDist = dist;
      best = el;
    }
  }
  return best;
}

// タップで起動する台本アクション（手札効果・接触）を実行し、終わったら次のステップへ。
async function runTappedAction(action) {
  hideTip();
  clearHighlights();
  clearBubbles();
  if (await runScript(action)) goToStep(stepIndex + 1);
}

// --- 開始/終了 -------------------------------------------------------------------------

// チュートリアルCPU戦を開始する。決定的な台本盤面を構築し、導入解説→（各ステップの
// 振付）へ進む。自動処理（フェイズ自動進行・実カード効果）はチュートリアル中はOFFにし、
// 進行は全て台本(このモジュール)が制御する（フルヤラセ）。
export function startTutorialBattle() {
  resetVictoryTracking();
  resetMatchStats();
  resetHandEffectUsage();

  // 自動処理をOFFにして台本駆動にする（終了時に元へ戻す）。
  savedAutoProcessing = isAutoProcessingEnabled();
  setAutoProcessingEnabled(false);

  prepareTutorialVoice("move"); // 始まった直後は端末が忙しいので、最初の声は先に作り始める
  battleActive = true;
  battleRun++;
  scriptRunning = false;
  setupTutorialScenario(buildScenario());
  setPlayerName(CPU_SEAT, eidosName()); // 相手(C)の表示名＝案内人エイドス（終了時にリセット）
  setPlayerAvatar(CPU_SEAT, EIDOS_AVATAR);
  // 手番をあなた(A)にしておく。フェイズ案内板（#phase-guide-bar）はturnPlayerがnullの間は
  // 非表示のため、導入のフェイズ説明でスポットライトを当てられるよう最初から表示させる。
  setTurnPlayer(SELF_SEAT);

  steps = buildSteps();
  restStateFor = [];
  if (!unsubscribe) unsubscribe = subscribe(onDriverState);
  showRestartButton(restartTutorialBattle);
  // 「遊び方を知っているのでスキップ」ボタン（ユーザー要望2026-08-15: 従来の「終了する」＝
  // ホームへ戻るを廃止し、操作チュートリアルを飛ばして先の物語（SCENE2→エイドス戦）へ進める
  // スキップに置き換え）。startTutorialBattleの間ずっと表示される（＝常に表示）。押すと確認の
  // うえ finishTutorialBattle("completed") を呼び、通常クリアと同じ完了ハンドラ（onCompleteFn）
  // へ委譲する（ホームには戻らない）。
  showSkipButton(() => {
    const run = battleRun;
    showConfirmModal(t("tb.L1369")).then((はい) => {
      if (はい && run === battleRun) finishTutorialBattle("completed");
    });
  });
  goToStep(0);
}

// 「↻ チュートリアルをはじめから」。今の進行を畳んで最初からやり直す。
export function restartTutorialBattle() {
  // いったん後始末してから、盤面ごと作り直して0ステップ目へ。
  const prev = steps[stepIndex];
  if (prev && prev.onLeave) prev.onLeave();
  clearHighlights();
  clearBubbles();
  hideBlockingHint();
  hideTip();
  resetVictoryTracking();
  resetMatchStats();
  resetHandEffectUsage();
  prepareTutorialVoice("move"); // 始まった直後は端末が忙しいので、最初の声は先に作り始める
  battleActive = true;
  battleRun++;
  scriptRunning = false;
  setupTutorialScenario(buildScenario());
  setPlayerName(CPU_SEAT, eidosName());
  setPlayerAvatar(CPU_SEAT, EIDOS_AVATAR);
  setTurnPlayer(SELF_SEAT); // フェイズ案内板を最初から表示（startTutorialBattle参照）
  steps = buildSteps();
  restStateFor = [];
  goToStep(0);
}

// チュートリアル対戦を終了/中断する（UIを片付け、監視を解除し、設定を元へ戻す）。
// reason: "completed"（最終ステップまで到達）/ "aborted"（途中で「終了する」等）。completedかつ
// 物語ハンドラ(onCompleteFn)が注入されていれば、ホームへは戻さずそのハンドラ（完了シーン→
// エイドス戦）へ委譲する。それ以外は従来どおりホームへ戻る。
export function finishTutorialBattle(reason = "aborted") {
  // #103: 完了時は、チュートリアルの「7色ロック済み」の勝利状態を、まだ battleActive=true の
  // うちにリセットしておく（このリセット中の再描画は isTutorialBattleActive()==true なので
  // main.jsの checkForVictory 呼び出しが抑止される）。これをやらないと、battleActive を false に
  // した直後に続く会話(SCENE2)の描画で checkForVictory が発火し、勝利モーダルが出てしまう
  // （さらにそのモーダルの閉じるコールバックがエイドス戦開始後に走ると、対戦後の会話が誤って
  // 始まり二重セットアップになる）。勝利記録(announcedPlayers)も消して、続くエイドス戦の勝利
  // 判定が正しく最初から動くようにする。
  if (reason === "completed") {
    resetGame();
    resetVictoryTracking();
  }
  battleActive = false;
  battleRun++;
  scriptRunning = false;
  void moveCamera(null);
  detachTapHandler();
  setPlayerName(CPU_SEAT, ""); // 案内人エイドスの表示名をリセット（通常対戦に持ち越さない）
  setPlayerAvatar(CPU_SEAT, null); // アバターも既定へ戻す
  teardownTutorialBattleUi();
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  if (savedAutoProcessing !== null) {
    setAutoProcessingEnabled(savedAutoProcessing);
    savedAutoProcessing = null;
  }
  stepIndex = -1;
  // 完了時は物語ハンドラへ、中断時（またはハンドラ未注入）はホームへ。
  if (reason === "completed" && onCompleteFn) {
    onCompleteFn();
  } else if (openHomeFn) {
    openHomeFn();
  }
}
