// 【続き1097】詰め7シェイズ（一人用の問題）を遊ぶ仕掛け。
//
// ユーザー判断 2026-12-16:「325人が来て7人しか残らなかった」の数字を見て、**2回目に開く理由**を
// 作る方向として『日替わりパズル』を選び、その中身として『詰め7シェイズ』（盤面が全部見えて
// 「◯ターン以内に7色」を解く形）を選んだ。
//
// 作り:
//   ・盤面は `daily-puzzle-data.js` の宣言から組む。組む所は state.js の
//     `setupTutorialScenario`（TUTORIAL_SCENARIO_SETUP）を**そのまま使い回す**
//     ——あれは盤面・手札・ロック・山を丸ごと宣言で作れるので、問題の形とぴったり同じ。
//   ・遊ぶ操作は**ふつうの対局と同じ**（自分で足す画面はターン表示と結果だけ）。
//   ・勝ったかどうかは state を見て決める（入口が複数ある操作に印を付けて回らない＝続き1085）。
//
// ⚠ import は**葉だけ**にする（main.js を引かない＝循環 import を作らない）。
import { setupTutorialScenario, setTurnPlayer, subscribe, getState, resetGame } from "./state.js";
import { getLockedCount } from "./locked-colors.js";
import { SEAT_TO_SIDE, GATE_POSITIONS } from "./board-layout.js";
import { setAutoProcessingEnabled } from "./card-effect-engine.js";
import { setTurnTimerEnabled, setPseudoCpuModeEnabled } from "./admin.js";
import { t } from "./ui-text.js";
import { createBackdrop } from "./ui-helpers.js";
import { PUZZLES, LEGEND, LOCK_CARD_FOR_COLOR } from "./daily-puzzle-data.js";
// 🔴 「解いている最中か」の印は**別の葉**に置いてある。main.js が勝利判定を止めるために
//   それを見るが、main.js からこのファイルを引くと循環になるため（上の注を見よ）。
import { setDailyPuzzleActive, isDailyPuzzleActive } from "./daily-puzzle-state.js";

const 自席 = "A";

let いまの問題 = null;
let 解除 = null;
let 終わった = false;
let openHomeFn = null;

// 日付から今日の問題を選ぶ（同じ日なら誰が開いても同じ問題）。
// ⚠ 端末の日付を使う（時差で1日ズレても、問題そのものは同じものが並ぶだけ）。
export function todaysPuzzle(today = new Date()) {
  if (PUZZLES.length === 0) return null;
  const 通日 = Math.floor(
    Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 86400000
  );
  return PUZZLES[((通日 % PUZZLES.length) + PUZZLES.length) % PUZZLES.length];
}

export { isDailyPuzzleActive };

// 問題の宣言から、state.js が受け取れる形の盤面を組む。
function 盤面を組む(問題) {
  const 辺 = SEAT_TO_SIDE[自席];
  const board = [];
  // 🔴 鍵になるマス（正解の道と罠）は board の文字ではなく keyCells で決める。
  //   文字の表を目で数えると取り違える（続き1097 で実際に1回取り違えた）。
  const 鍵 = new Map((問題.keyCells ?? []).map((k) => [k.row + "," + k.col, k.cardId]));
  for (let row = 0; row < 7; row++) {
    const 行 = 問題.board[row] ?? "";
    for (let col = 0; col < 7; col++) {
      const 記号 = 行[col];
      const cardId = 鍵.get(row + "," + col) ?? LEGEND[記号];
      // 🔴 知らない記号は**黙って埋めない**。問題のデータが壊れていることに気づけなくなる。
      if (!cardId) throw new Error(`daily-puzzle: 知らない記号 "${記号}" (row ${row}, col ${col})`);
      board.push({ row, col, cardId, faceUp: true }); // 問題なので全部表向き
    }
  }
  const 駒の位置 = 問題.piece ?? GATE_POSITIONS[辺];
  return {
    activePlayers: [自席],
    pieces: [{ color: "red", player: 自席, location: { zone: "cell", ...駒の位置 } }],
    hands: { [自席]: [...(問題.hand ?? [])] },
    locks: (問題.lockedColors ?? []).map((color) => ({
      side: 辺,
      color,
      cardId: LOCK_CARD_FOR_COLOR[color],
    })),
    board,
    // 山は空（問題の中で引く札が出ないよう、読み切れる札だけで組んである）。
    piles: { deck: [], eternal: [], first: [], discard: [] },
  };
}

// 🔴🔴 **ターン番号では数えない。**（続き1097 の実測）
//   一人用では自動進行が「もう何もできない」と見るたびにターンを終わらせるので、
//   state.turnNumber は人が何もしていなくても進む（台では 1 → 11 → 21 と跳ねた）。
//   ⇒ **その人が駒を動かした回数（手数）**で数える。移動は必ず人の操作なので荒らされない。
//   ⚠ ロックは「1ターンに1枚」を本体が守っているので、手数を縛れば置ける枚数も縛られる
//     （手札は、動いて拾った分しか増えない）。
let 手数 = 0;
let 前の居場所 = null;

function 駒の居場所() {
  const t = getState().tokens.find((x) => x.kind === "piece" && x.player === 自席);
  const l = t?.location;
  return l && l.zone === "cell" ? l.row + "," + l.col : null;
}

export function startDailyPuzzle({ openHome = null, puzzle = null } = {}) {
  const 問題 = puzzle ?? todaysPuzzle();
  if (!問題) return false;
  openHomeFn = openHome;
  いまの問題 = 問題;
  終わった = false;
  手数 = 0;
  前の居場所 = null;
  setDailyPuzzleActive(true);

  // 一人用なので、CPUの自動運転とタイマーは切る。効果の自動処理は要る（到達効果が走る）。
  setPseudoCpuModeEnabled(false);
  setTurnTimerEnabled(false);
  setAutoProcessingEnabled(true);

  setupTutorialScenario(盤面を組む(問題));
  setTurnPlayer(自席);

  結果を消す();
  ターン表示を出す();
  if (!解除) 解除 = subscribe(見張る);
  見張る();
  return true;
}

export function restartDailyPuzzle() {
  if (!いまの問題) return;
  startDailyPuzzle({ openHome: openHomeFn, puzzle: いまの問題 });
}

export function finishDailyPuzzle() {
  setDailyPuzzleActive(false);
  終わった = false;
  if (解除) { 解除(); 解除 = null; }
  ターン表示を消す();
  結果を消す();
  resetGame();
  const home = openHomeFn;
  openHomeFn = null;
  いまの問題 = null;
  if (home) home();
}

// --- 見張り（state を見て、成功／失敗を決める）--------------------------------
function 見張る() {
  if (!isDailyPuzzleActive() || !いまの問題) return;
  // 駒が別のマスへ動いたら1手。⚠ 最初の観測は数えない（並べた瞬間を1手にしない＝続き1087）。
  const いま = 駒の居場所();
  if (前の居場所 === null) 前の居場所 = いま;
  else if (いま && いま !== 前の居場所) { 前の居場所 = いま; 手数++; }
  ターン表示を直す();
  if (終わった) return;
  const 色数 = getLockedCount(自席);
  if (色数 >= 7) {
    終わった = true;
    結果を出す(true, 手数);
    return;
  }
  // 手数を使い切ったら失敗（＝これ以上カードを拾えない）。
  if (手数 > (いまの問題.maxMoves ?? 2)) {
    終わった = true;
    結果を出す(false, いまの問題.maxMoves ?? 2);
  }
}

// --- 画面（ターン表示）--------------------------------------------------------
function ターン表示を出す() {
  if (document.getElementById("daily-puzzle-hud")) return;
  const el = document.createElement("div");
  el.id = "daily-puzzle-hud";
  // ⚠ 手数が残っていても詰むこと（要る色の札に届かない）はあるので、いつでもやり直せる口を置く。
  el.innerHTML = `<span class="daily-puzzle-hud-turn"></span><span class="daily-puzzle-hud-colors"></span>` +
    `<button type="button" class="daily-puzzle-hud-retry">${t("dp.retry")}</button>`;
  el.querySelector(".daily-puzzle-hud-retry").addEventListener("click", () => restartDailyPuzzle());
  document.body.appendChild(el);
  ターン表示を直す();
}

function ターン表示を直す() {
  const el = document.getElementById("daily-puzzle-hud");
  if (!el || !いまの問題) return;
  const 残り = Math.max(0, (いまの問題.maxMoves ?? 2) - 手数);
  const 色数 = getLockedCount(自席);
  el.querySelector(".daily-puzzle-hud-turn").textContent = t("dp.movesLeft").replace("{n}", String(残り));
  el.querySelector(".daily-puzzle-hud-colors").textContent = t("dp.colors").replace("{n}", String(色数));
  el.classList.toggle("is-last", 残り <= 1);
}

function ターン表示を消す() {
  document.getElementById("daily-puzzle-hud")?.remove();
}

// --- 画面（結果）--------------------------------------------------------------
let 結果の背景 = null;

function 結果を消す() {
  document.getElementById("daily-puzzle-result-modal")?.remove();
  if (結果の背景) { 結果の背景.remove(); 結果の背景 = null; }
}

function 結果を出す(成功, ターン) {
  結果を消す();
  // ⚠ 背景は押しても閉じない（結果はボタンで決める）。
  結果の背景 = createBackdrop(() => {}, { dim: true, zIndex: 10740 });
  const el = document.createElement("div");
  el.id = "daily-puzzle-result-modal";
  el.style.zIndex = "10741";
  const 見出し = 成功 ? t("dp.clearTitle") : t("dp.failTitle");
  const 本文 = 成功
    ? t("dp.clearBody").replace("{n}", String(ターン))
    : t("dp.failBody").replace("{n}", String(ターン));
  el.innerHTML = `
    <h3 class="daily-puzzle-result-title">${見出し}</h3>
    <p class="daily-puzzle-result-body">${本文}</p>
    <div class="daily-puzzle-result-actions">
      <button type="button" class="friend-btn is-primary" data-act="retry">${t("dp.retry")}</button>
      <button type="button" class="friend-btn" data-act="home">${t("dp.toHome")}</button>
    </div>`;
  el.querySelector('[data-act="retry"]').addEventListener("click", () => restartDailyPuzzle());
  el.querySelector('[data-act="home"]').addEventListener("click", () => finishDailyPuzzle());
  document.body.appendChild(el);
}
