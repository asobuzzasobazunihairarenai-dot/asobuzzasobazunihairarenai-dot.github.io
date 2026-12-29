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
import { setupTutorialScenario, setTurnPlayer, subscribe, getState, resetGame, isOnlineMode } from "./state.js";
import { getLockedCount } from "./locked-colors.js";
import { COLORS, SEAT_TO_SIDE, GATE_POSITIONS } from "./board-layout.js";
import { setAutoProcessingEnabled } from "./card-effect-engine.js";
import { setTurnTimerEnabled, setPseudoCpuModeEnabled } from "./admin.js";
import { t } from "./ui-text.js";
import { createBackdrop, showCelebration, showConfirmModal } from "./ui-helpers.js";
// 🔴【続き1107・不具合報告 #1033】正解した時の見せ場に使う部品。**どれも葉**
//   （cinematic-camera は import を1つも持たない。motion-prefs / tablet-2d-mode / sound も同じ側）。
//   ⚠ 見せ場を**新しく作らない**——紙吹雪＋大きな見出し＋音は 2026-08-07 からもう在る
//     （main.js の showCelebrationModal。ui-helpers の showCelebration がその入口）＝続き927 と同じ作法。
import { cameraTo, cameraHome, cinematicAllows } from "./cinematic-camera.js";
import { isArrivalEffectDisabled } from "./motion-prefs.js";
import { isFlatten2dMode } from "./tablet-2d-mode.js";
import { playSound } from "./sound.js";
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
    // 🔴【続き1107・不具合報告 #1031】**山札を置く。** 続き1103 までは空にしていたが、
    //   正解の道筋にある桃（プレゼント）の到達効果が「１枚ドロー」なので、
    //   **毎回「引けません」になっていた**。山に入れてよい札の条件は daily-puzzle-data.js に書いてある。
    piles: { deck: [...(問題.deck ?? [])], eternal: [], first: [], discard: [] },
  };
}

// 🔴🔴【続き1107・不具合報告 #1032】**本物のターン番号で数える。**
//   報告「**残り1手とかではなく残り◯ターンとかの表記しては？**」。
//
//   🔴 続き1097 はここに「一人用では turnNumber が人の操作なしに勝手に進むので使えない」と
//     書いて、代わりに**駒が動いた回数**で数えていた。**これは、続き1097 が直す前の挙動**
//     （フェイズの後片付けが一人用で一度も走らず、ターンが 1 → 18 → 27 と跳ねていた）を
//     指した注で、**同じ回で直した後は当てはまらなくなっていた**。
//     ⇒ 実測し直した（scratchpad/_p1107probe.mjs）: **人が何もしない20秒間、
//       turnNumber は 1 のまま1つも進まない。** だからそのまま数えてよい。
//
//   🔴 動いた回数で数えてはいけない理由（ユーザーのルール指摘 2026-12-19）:
//     ①この問題の肝であるゴメンナサイッ！は**移動の宣言1回で駒が2マス進む**ので、
//       1回押しただけで残りが2つ減って見える。
//     ②**このゲームは1ターンの中でロック→ハンド→ムーブが全部できる**うえ、
//       **ハンドフェイズのカード効果でも駒は動く**。だから「動いた回数」は
//       プレイヤーの感じる「ターン」と一致しない。
//     ⇒ ターンそのものを数えれば、どちらの穴も開かない。
//
//   数え方: **使ったターン = いまのターン番号 − 始めたターン番号 + 1**（＝「いま何ターン目か」）。
//   画面の「のこり」は **上限 − 使った + 1**（始めた瞬間が「のこり 上限」になる）。
let 使ったターン = 1;
let 始めたターン = null;

// ⚠ 既定値を2か所に書かない（#477 の家族）。問題が maxTurns を持たない事はあり得ないが、
//   持たない時に黙って別の数で動くと気づけないので、ここ1か所だけに書く。
function 上限ターン() {
  return いまの問題?.maxTurns ?? 2;
}

export function startDailyPuzzle({ openHome = null, puzzle = null } = {}) {
  const 問題 = puzzle ?? todaysPuzzle();
  if (!問題) return false;
  openHomeFn = openHome;
  いまの問題 = 問題;
  終わった = false;
  使ったターン = 1;
  始めたターン = null;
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

// 【続き1232・#1138】始まる時の説明。「次から出さない」を選んだ人にも、ターン表示の「？」からはいつでも出る。
const 説明しない印 = "so7-puzzle-intro-never";
export async function showPuzzleIntro({ always = false } = {}) {
  try {
    if (!always && localStorage.getItem(説明しない印)) return;
  } catch (err) { /* 覚えられない端末では毎回出す */ }
  if (!いまの問題) return;
  const 中 = document.createElement("div");
  中.className = "dp-intro";
  const 列 = document.createElement("div");
  列.className = "dp-intro-colors";
  for (const 色 of COLORS) {
    const 玉 = document.createElement("i");
    玉.dataset.color = 色;
    玉.classList.toggle("is-done", いまの問題.lockedColors.includes(色));
    列.appendChild(玉);
  }
  const 表 = document.createElement("ul");
  for (const n of [1, 2, 3]) {
    const 行 = document.createElement("li");
    行.textContent = t("dp.intro" + n, { n: COLORS.length - いまの問題.lockedColors.length });
    表.appendChild(行);
  }
  中.append(列, 表);
  let 印 = null;
  if (!always) {
    const 札 = document.createElement("label");
    札.className = "so7-confirm-modal-check";
    印 = document.createElement("input");
    印.type = "checkbox";
    札.append(印, document.createTextNode(t("dp.introNever")));
    中.appendChild(札);
  }
  const はじめる = await showConfirmModal(t("dp.introGoal", { n: 上限ターン() }), {
    見出し: t("home.tile.puzzle"), はい: t(always ? "dp.introBack" : "dp.introStart"), いいえ: t("dp.toHome"), 主役: true, 添え物: 中, 覆いで閉じない: true, 閉じる印: false,
  });
  try {
    if (印?.checked) localStorage.setItem(説明しない印, "1");
  } catch (err) { /* 覚えられなくても始める */ }
  if (!はじめる && isDailyPuzzleActive()) finishDailyPuzzle();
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
// 【続き1187】詰め7を開いたままオンライン対戦へ入った時は、黙って終える（対戦の途中で「失敗」の窓が出てしまうため）。
function 黙って終える() {
  setDailyPuzzleActive(false);
  if (解除) { 解除(); 解除 = null; }
  ターン表示を消す();
  結果を消す();
  いまの問題 = null;
  openHomeFn = null;
}

function 見張る() {
  if (!isDailyPuzzleActive() || !いまの問題) return;
  if (isOnlineMode()) return 黙って終える();
  // いま何ターン目か。⚠ 並べた直後は turnNumber が null のことがあるので、数になってから掴む。
  const ターン番号 = getState().turnNumber;
  if (typeof ターン番号 === "number") {
    if (始めたターン === null) 始めたターン = ターン番号;
    使ったターン = ターン番号 - 始めたターン + 1;
  }
  ターン表示を直す();
  if (終わった) return;
  const 色数 = getLockedCount(自席);
  if (色数 >= 7) {
    終わった = true;
    // 🔴 見せ場を先に出し、終わってから結果の窓を出す（窓が先に出ると祝いが隠れる）。
    //   ⚠ 転んでも結果は必ず出す（見せ場は飾りで、結果は中身）。
    const 勝ったターン = 使ったターン;
    祝う(勝ったターン).catch(() => {}).finally(() => 結果を出す(true, 勝ったターン));
    return;
  }
  // ターンを使い切ったら失敗（＝これ以上カードを拾えない）。
  if (使ったターン > 上限ターン()) {
    終わった = true;
    結果を出す(false, 上限ターン());
  }
}

// --- 画面（ターン表示）--------------------------------------------------------
function ターン表示を出す() {
  if (document.getElementById("daily-puzzle-hud")) return;
  const el = document.createElement("div");
  el.id = "daily-puzzle-hud";
  // ⚠ ターンが残っていても詰むこと（要る色の札に届かない）はあるので、いつでもやり直せる口を置く。
  el.innerHTML = `<span class="daily-puzzle-hud-turn"></span><span class="daily-puzzle-hud-colors"></span>` +
    `<button type="button" class="daily-puzzle-hud-retry">${t("dp.retry")}</button>` +
    `<button type="button" class="daily-puzzle-hud-retry daily-puzzle-hud-help" aria-label="${t("dp.introHelp")}">?</button>`;
  el.querySelector(".daily-puzzle-hud-help").addEventListener("click", () => showPuzzleIntro({ always: true }));
  el.querySelector(".daily-puzzle-hud-retry").addEventListener("click", () => restartDailyPuzzle());
  document.body.appendChild(el);
  ターン表示を直す();
}

function ターン表示を直す() {
  const el = document.getElementById("daily-puzzle-hud");
  if (!el || !いまの問題) return;
  // 「のこり」は**いまのターンを含める**（始めた瞬間が「のこり 上限」になる）。
  const 残り = Math.max(0, 上限ターン() - 使ったターン + 1);
  const 色数 = getLockedCount(自席);
  el.querySelector(".daily-puzzle-hud-turn").textContent = t("dp.movesLeft").replace("{n}", String(残り));
  el.querySelector(".daily-puzzle-hud-colors").textContent = t("dp.colors").replace("{n}", String(色数));
  el.classList.toggle("is-last", 残り <= 1);
}

function ターン表示を消す() {
  document.getElementById("daily-puzzle-hud")?.remove();
}

// --- 正解の見せ場 --------------------------------------------------------------
//
// 🔴【続き1107・不具合報告 #1033】「**正解した時の演出が寂しすぎます、もっとド派手に
//   しませんか？**」。続き1097 では**窓が1枚出るだけ**だった。
//   ⇒ ①盤面へ寄りながら一周回す ②白い光 ③紙吹雪＋大きな見出し＋音 の順に出してから、
//     いままでの結果の窓を出す。
// ⚠ **出せない場面では何もせず即座に返る**（演出オフ／動きを控える設定／平面表示）。
//   合言葉は **"highlight"（単数形）**＝既定のレベルでも出る（続き1101 の実害）。
const 祝いの拍 = { 回る: 1500, 光: 220, 戻る: 420 };

function 見せ場を出してよいか() {
  if (isArrivalEffectDisabled()) return false; // 「動きを控える」設定
  if (isFlatten2dMode()) return false; // 平面表示では3Dの回転を当てていない
  return cinematicAllows("highlight");
}

function 白く飛ばす(ms) {
  const el = document.createElement("div");
  el.className = "daily-puzzle-flash";
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));
  return new Promise((r) => setTimeout(() => { el.remove(); r(); }, ms));
}

async function 祝う(ターン) {
  // 🔴 音は見せ場の有無にかかわらず鳴らす（音だけを頼りにしている人が居るため）。
  try { playSound("victoryFan"); } catch { /* noop */ }
  if (見せ場を出してよいか()) {
    try {
      // 寄りながら一周（spin は rotateZ ＝盤面を回す軸。続き1099 で足した）。
      cameraTo({ zoom: 1.28, spin: -360, tilt: 10 }, 祝いの拍.回る);
      await new Promise((r) => setTimeout(r, 祝いの拍.回る));
      await 白く飛ばす(祝いの拍.光);
      cameraHome(祝いの拍.戻る);
    } catch { /* 見せ場で転んでも結果は出す */ }
  }
  // 紙吹雪＋大きな見出し＋音（main.js の showCelebrationModal。登録が無ければ即座に返る）。
  // ⚠ 見出しは**英語**（ユーザー判断 2026-08-07「おめでとうはダサいので英語で」）。
  await showCelebration(t("dp.clearFanfare"), t("dp.clearSub").replace("{n}", String(ターン)), "success");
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
