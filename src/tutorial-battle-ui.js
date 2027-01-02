// 物語チュートリアル（src/tutorial-battle.js の台本）の見た目だけを受け持つ。
// 【続き1200で作り直し】ユーザー承認の形:「習うことを7つに分け、1つ覚えるたびにキューブが灯る」
//   「エイドスが盤のそばで話す（大きな字で1回2行まで）」「最初の1手からすぐ触れる」
//   「暗い幕の代わりに、光で場所を示す」。
//  - 話す（showBlockingHint）: どこを押しても次へ進む。盤には触れない。
//  - やってみる（showTip）: 盤に触れる。金色の1行が「何をするか」。
//  - 読んで答える（showBlockingHint の read）: カードを大きく出し、起きる方の文を本人に押してもらう（続き1217）。
//  - 光（setHighlights）: 触る所だけが光る。盤全体を暗くする幕は無い。
//  - 7つのキューブ（lesson）: 左上。覚えた数だけ色が灯る。🔴 色と内容に意味は無い（順番だけ）。
// 🔴 **書き出している名前は変えない。** 端末に古い tutorial-battle.js が残っていても、
//   読み込みに失敗しないようにするため（続き423 の家族）。新しい物は引数の側に足す。
//
// 盤面の要素に合わせて置く物は、bodyに掛かるステージの transform（1600x900 の仮想の画面）を
// 考える必要があるため、main.js から stageClientToLocal / stageDelta をもらう。
import { getCardImagePath } from "./cards-data.js";
import { showCardFace } from "./card-face-display.js";
import { buildCardFace } from "./card-renderer.js";
import { resolveEidosPortrait } from "./eidos-portraits.js";
import { playSound, playVoice, prepareVoice, stopVoice } from "./sound.js";
import { isRivalVoiceOn } from "./rival-words.js";
import { getLang } from "./i18n.js";
import { t } from "./ui-text.js";
import { isShownOnScreen } from "./ui-helpers.js";

let stageClientToLocalFn = null;
let stageDeltaFn = null;
export function registerTutorialBattleUiHelpers({ stageClientToLocal, stageDelta }) {
  stageClientToLocalFn = stageClientToLocal;
  stageDeltaFn = stageDelta;
}

const LESSONS = ["move", "arrive", "lock", "hand", "contact", "invade", "win"];
const CUBE_COLORS = ["#ff4b4b", "#ff9a3c", "#ffd94a", "#48d06a", "#45cfe6", "#ff9ccb", "#b57be0"];
// 続けて押した2回目で次のセリフまで飛ばさないための間
const DOUBLE_TAP_MS = 400;

const STYLE = `
/* 盤のほかの物は引っ込める（番の終了や案内板を押すと台本とずれるので、触れないようにもする） */
body.is-tutorial-battle :is(#game-title, #turn-hint-bar, #turn-round-counter, #game-setup-toggle-button, #quick-start-bar,
  #end-turn-button, #self-hand-status, #self-status-online, #self-status-action-log, #my-page-button, #help-button,
  #ranking-page-button, #discord-link-button, #board-view-toggle-button) { visibility: hidden !important; pointer-events: none !important; }
body.is-tutorial-battle #self-hand-status * { visibility: hidden !important; }
body.is-tutorial-battle #phase-guide-bar, body.is-tutorial-battle #phase-guide-bar * { pointer-events: none !important; }
body.is-tutorial-battle:not(.is-tb-phases) #phase-guide-bar, body.is-tutorial-battle:not(.is-tb-phases) #phase-guide-bar * { visibility: hidden !important; }
/* 手札を押した後もカーソルが手札の上に残るので、次に選ぶマスを大きなカードが隠す */
body.is-tutorial-battle:not(.is-tb-hand) #card-preview { display: none !important; }
#tb-stage { position: fixed; inset: 0; z-index: 40002; pointer-events: none; overflow: hidden; color: #fff;
  font-family: "Shippori Mincho B1", "Hiragino Mincho ProN", "Yu Mincho", serif; }
#tb-scrim { position: absolute; inset: 0; display: none; pointer-events: auto; cursor: pointer; }
#tb-stage.is-talk #tb-scrim { display: block; }
/* 文字の後ろだけを暗くする（盤は明るいまま） */
#tb-shade { position: absolute; inset: 0; opacity: 0; transition: opacity 0.4s; }
#tb-stage.is-on #tb-shade { opacity: 1; }
#tb-stage.is-low #tb-shade { background: radial-gradient(ellipse 66rem 26rem at 34rem 54rem, rgba(4,5,10,0.94) 38%, rgba(4,5,10,0.72) 62%, transparent 100%); }
#tb-stage.is-high #tb-shade { background: radial-gradient(ellipse 58rem 21rem at 26rem 18rem, rgba(4,5,10,0.94) 36%, rgba(4,5,10,0.7) 62%, transparent 100%); }
#tb-stage.is-low.is-left #tb-shade { background: radial-gradient(ellipse 58rem 25rem at 38rem 53rem, rgba(4,5,10,0.94) 40%, rgba(4,5,10,0.7) 62%, transparent 100%); }
/* エイドス */
#tb-eidos { position: absolute; right: -2rem; bottom: -3.8rem; height: 45rem; opacity: 0; transform: translateX(3rem);
  transition: opacity 0.5s, transform 0.6s cubic-bezier(.2,.8,.3,1), height 0.5s;
  -webkit-mask-image: linear-gradient(#000 68%, transparent 95%); mask-image: linear-gradient(#000 68%, transparent 95%); }
#tb-eidos.is-shown { opacity: 1; transform: none; }
#tb-stage.is-small #tb-eidos { height: 33rem; }
#tb-stage.is-left #tb-eidos { right: auto; left: -3rem; height: 38rem; }
/* セリフ */
#tb-line { position: absolute; left: 6rem; bottom: 3rem; width: 62rem; opacity: 0; }
#tb-stage.is-on #tb-line { opacity: 1; }
#tb-stage.is-high #tb-line { bottom: auto; top: 10.5rem; left: 4rem; }
#tb-stage.is-high.has-card #tb-line { left: 27rem; width: 44rem; }
#tb-stage.is-left #tb-line { left: 30rem; width: 46rem; }
.tb-name { font-size: 1.6rem; letter-spacing: 0.18em; color: #e9cf8f; margin-bottom: 0.4rem; }
.tb-say { margin: 0; font-size: 2.7rem; line-height: 1.5; letter-spacing: 0.03em; text-shadow: 0 2px 12px #000, 0 0 4px #000; }
.tb-say b { color: #ffe08a; font-weight: 700; }
html[lang="en"] .tb-say { font-size: 2.3rem; line-height: 1.35; letter-spacing: 0; }
.tb-say span { display: block; animation: tb-say-in 0.55s both cubic-bezier(.2,.8,.3,1); }
.tb-say span + span { animation-delay: 0.22s; }
@keyframes tb-say-in { from { opacity: 0; transform: translateY(0.7rem); } }
.tb-note { display: flex; align-items: center; gap: 0.7rem; margin-top: 0.7rem; font-size: 1.5rem; line-height: 1.5; color: #d8d3c6; text-shadow: 0 1px 6px #000; }
.tb-note img { width: 2.8rem; height: 2.8rem; flex: none; }
.tb-do { display: inline-flex; align-items: center; gap: 0.7rem; margin-top: 0.9rem; font-size: 2rem; font-weight: 700; color: #ffe08a; text-shadow: 0 2px 10px #000; }
.tb-do::before { content: ""; width: 1.1rem; height: 1.1rem; border-radius: 50%; background: #ffe08a; box-shadow: 0 0 1rem #ffc94c; animation: tb-do-dot 1.1s ease-in-out infinite; }
@keyframes tb-do-dot { 50% { transform: scale(0.55); opacity: 0.55; } }
.tb-buttons { display: flex; align-items: center; gap: 1.6rem; margin-top: 0.9rem; }
#tb-stage button { font-family: inherit; color: inherit; background: none; border: none; cursor: pointer; pointer-events: auto; }
#tb-stage .tb-next { font-size: 1.8rem; letter-spacing: 0.1em; color: #1c1505; padding: 0.5rem 2.2rem; background: linear-gradient(#ffe9ad, #e2b455); box-shadow: 0 0 1.6rem rgba(255, 201, 76, 0.45); }
#tb-stage .tb-next:hover { filter: brightness(1.1); }
#tb-stage .tb-back { font-size: 1.5rem; color: #cfcabd; padding: 0.5rem 0.6rem; }
/* カード */
#tb-card { position: absolute; left: 8rem; top: 11rem; width: 20rem; aspect-ratio: 1; display: none; overflow: hidden; pointer-events: auto; cursor: zoom-in;
  background-size: cover; background-position: center; border-radius: var(--card-corner); transform: rotate(-3deg); box-shadow: 0 0 3.5rem rgba(255, 214, 120, 0.4), 0 1rem 2.4rem rgba(0,0,0,0.7); }
#tb-stage.has-card #tb-card { display: block; animation: tb-card-in 0.6s both cubic-bezier(.2,.8,.3,1); }
#tb-stage.is-high #tb-card { left: 4rem; top: 10rem; }
/* 読んで答える: カードを大きく、文は右。押せるのは効果の文だけ */
#tb-stage.is-read #tb-shade { background: rgba(4,5,10,0.86); }
#tb-stage.is-read #tb-card { left: 6rem; top: 8.6rem; width: 45rem; transform: none; cursor: default; overflow: visible; animation: tb-read-in 0.6s both cubic-bezier(.2,.8,.3,1); }
#tb-stage.is-read #tb-line { left: 54rem; width: 45rem; top: 14rem; bottom: auto; }
#tb-stage.is-read #tb-eidos { height: 26rem; }
@keyframes tb-read-in { from { opacity: 0; transform: scale(0.6) translateY(5rem); } }
.tb-read-row { cursor: pointer; pointer-events: auto; transition: opacity 0.35s; }
.tb-read-row::after { content: ""; position: absolute; inset: -0.5rem -0.7rem; border: 0.34rem solid #d98e00; background: rgba(255, 205, 70, 0.22); box-shadow: 0 0 1.2rem rgba(150, 80, 0, 0.6); animation: tb-read-ask 1.3s ease-in-out infinite; }
@keyframes tb-read-ask { 50% { opacity: 0.35; } }
.tb-read-row:hover::after { opacity: 1; animation: none; background: rgba(255, 211, 92, 0.26); }
.tb-read-row.is-right::after { animation: none; border-color: #ffd35c; background: rgba(255, 211, 92, 0.14); box-shadow: 0 0 2rem 0.3rem #ffc84a, 0 0 0 60rem rgba(4, 5, 10, 0.62); }
.tb-read-row.is-off { opacity: 0.4; pointer-events: none; }
.tb-read-row.is-off::after { display: none; }
.tb-read-row.is-wrong { animation: tb-read-no 0.4s; }
@keyframes tb-read-no { 25% { translate: -0.5rem 0; } 75% { translate: 0.5rem 0; } }
@keyframes tb-card-in { from { opacity: 0; transform: rotate(-12deg) scale(0.5) translateY(6rem); } }
.tb-body-card-zoom { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); height: min(80vh, 46rem); aspect-ratio: 1; overflow: hidden;
  background-size: cover; background-position: center; border-radius: var(--card-corner); box-shadow: 0 1rem 3rem rgba(0,0,0,0.7); z-index: 100300; pointer-events: none; }
/* 7つのキューブ */
#tb-lessons { position: absolute; left: 1.4rem; top: 0.8rem; display: flex; }
#tb-lessons::before { content: ""; position: absolute; inset: -0.8rem -5rem -0.6rem -1.4rem; background: linear-gradient(90deg, rgba(6,7,12,0.82) 78%, transparent); }
.tb-lesson { position: relative; width: 4.9rem; text-align: center; font-size: 1.15rem; line-height: 1.2; color: #a5a5ac; }
.tb-lesson img { display: block; width: 3.1rem; margin: 0 auto 0.15rem; filter: grayscale(1) brightness(0.5); }
.tb-lesson.is-now { color: #ffe08a; }
.tb-lesson.is-now img { filter: grayscale(1) brightness(1.05); animation: tb-now 1.6s ease-in-out infinite; }
@keyframes tb-now { 50% { transform: scale(1.14); } }
.tb-lesson.is-lit { color: #f3efe4; }
.tb-lesson.is-lit img { filter: none; }
.tb-lesson.is-lit::before { content: ""; position: absolute; left: 50%; top: 1.6rem; width: 5rem; height: 5rem; transform: translate(-50%, -50%); background: radial-gradient(circle, var(--c) 0%, transparent 66%); opacity: 0.55; }
.tb-lesson > * { position: relative; }
/* 覚えた瞬間: 盤の上に大きく灯って、自分の場所へ飛ぶ */
.tb-lit-fly { position: absolute; left: 0; top: 0; width: 13rem; will-change: transform, opacity; }
.tb-lit-fly::before { content: ""; position: absolute; inset: -60%; background: radial-gradient(circle, var(--c) 0%, transparent 62%); opacity: 0.75; }
.tb-lit-fly img { position: relative; display: block; width: 100%; }
/* とばす・はじめから */
#tb-tools { position: absolute; right: 1.2rem; top: 3.6rem; display: flex; gap: 0.8rem; }
#tb-stage #tb-tools button { font-size: 1.25rem; color: #e4dfd2; padding: 0.4rem 1rem; background: rgba(6,7,12,0.72); border: 1px solid rgba(255,255,255,0.3); }
#tb-stage #tb-tools button:hover { border-color: #ffe08a; color: #ffe08a; }
/* 触る所の光 */
.tb-hl, .tb-hl-strong { outline: 0.2rem solid rgba(255, 236, 184, 0.75); outline-offset: -0.1rem; }
.tb-hl-strong { outline: 0.28rem solid #ffe08a; animation: tb-hl 1.1s ease-in-out infinite; }
@keyframes tb-hl { 50% { outline-color: rgba(255, 224, 138, 0.35); } }
#tb-lights { position: fixed; inset: 0; z-index: 40001; pointer-events: none; overflow: hidden; }
.tb-light { position: absolute; left: 0; top: 0; }
.tb-light::before { content: ""; position: absolute; inset: -22%; background: radial-gradient(closest-side, rgba(255, 216, 120, 0.6), rgba(255, 205, 90, 0.25) 60%, transparent); animation: tb-breathe 1.5s ease-in-out infinite; }
.tb-light.is-beam::after { content: ""; position: absolute; left: 22%; right: 22%; bottom: 45%; height: 9rem; background: linear-gradient(transparent, rgba(255, 232, 170, 0.6)); -webkit-mask-image: linear-gradient(90deg, transparent, #000 35% 65%, transparent); mask-image: linear-gradient(90deg, transparent, #000 35% 65%, transparent); animation: tb-breathe 1.5s ease-in-out infinite; }
/* 並んだ物をまとめて囲う枠（右下の3つのフェイズ）。暗い幕より手前へ出し、隣の設定ボタンは引っ込める */
.tb-light.is-frame::before { inset: -0.7rem; background: none; border: 0.28rem solid #ffe08a; box-shadow: 0 0 1.8rem rgba(255, 216, 120, 0.75), inset 0 0 1.4rem rgba(255, 216, 120, 0.3); }
body.tb-raise-phases #tb-lights { z-index: 40004; }
body.tb-raise-phases #phase-guide-bar { z-index: 40003; }
body.tb-raise-phases #phase-guide-bar > :not([data-phase]) { visibility: hidden; }
@keyframes tb-breathe { 50% { opacity: 0.45; } }
.tb-bubble { position: absolute; transform: translate(-50%, -100%); font-size: 1.5rem; font-weight: 700; color: #ffe08a; white-space: nowrap; text-shadow: 0 0 6px #000, 0 2px 8px #000, 0 0 2px #000; }
.tb-bubble.is-beside { transform: translate(-100%, -50%); }
#tb-warning { position: absolute; left: 50%; top: 30%; transform: translateX(-50%); padding: 0.6rem 3rem; font-size: 1.9rem; white-space: nowrap; color: #ffd9cf;
  background: linear-gradient(90deg, transparent, rgba(60, 8, 8, 0.92) 14% 86%, transparent); opacity: 0; transition: opacity 0.25s; }
#tb-warning.is-shown { opacity: 1; }
/* スマホ（1600x900 を縮めて見せるので、字は大きめに。実画面で 11px を下回らないこと） */
body.is-phone-device .tb-name { font-size: 2rem; }
body.is-phone-device .tb-say { font-size: 3.1rem; line-height: 1.4; }
html[lang="en"] body.is-phone-device .tb-say { font-size: 2.6rem; }
body.is-phone-device .tb-note { font-size: 1.9rem; }
body.is-phone-device .tb-do { font-size: 2.5rem; }
body.is-phone-device #tb-stage .tb-next { font-size: 2.3rem; padding: 0.7rem 2.6rem; }
body.is-phone-device #tb-stage .tb-back { font-size: 2.1rem; padding: 0.7rem 1rem; }
body.is-phone-device .tb-bubble { font-size: 2rem; }
body.is-phone-device #tb-line { bottom: 1.6rem; }
body.is-phone-device #tb-stage.is-read #tb-line { bottom: auto; top: 11rem; }
body.is-phone-device #tb-stage.is-read .tb-say { letter-spacing: 0; }
body.is-phone-device #tb-warning { font-size: 2.4rem; }
body.is-phone-device .tb-lesson { width: 5rem; }
body.is-phone-device .tb-lesson img { width: 3.8rem; }
body.is-phone-device .tb-lesson span { display: none; }
body.is-phone-device .tb-lesson.is-now span { display: block; position: absolute; left: 50%; top: 3.9rem; transform: translateX(-50%); font-size: 1.9rem; white-space: nowrap; text-shadow: 0 0 6px #000, 0 0 3px #000; }
body.is-phone-device #tb-tools { top: 5.4rem; right: 1.6rem; }
body.is-phone-device #tb-stage #tb-tools button { font-size: 1.8rem; padding: 0.7rem 1.4rem; }
@media (prefers-reduced-motion: reduce) {
  #tb-stage *, #tb-lights *, .tb-hl-strong { animation: none !important; transition: none !important; }
}
`;

let root = null; // #tb-stage
let el = {}; // 中の部品
let lightsEl = null;
let onNextFn = null;
let shownAt = 0;
let lit = 0; // 灯っているキューブの数
let lights = []; // { target, node }
let bubbles = [];
let trackUntil = 0;
let trackRaf = 0;
let trackTimer = null;
let warningTimer = null;

const 静か = () => {
  try {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};
const 作る = (tag, id, parent, cls) => {
  const e = document.createElement(tag);
  if (id) e.id = id;
  if (cls) e.className = cls;
  parent.appendChild(e);
  return e;
};

function ensureUi() {
  if (!document.getElementById("tutorial-battle-styles")) {
    const style = 作る("style", "tutorial-battle-styles", document.head);
    style.textContent = STYLE;
  }
  if (root) return;
  document.body.classList.add("is-tutorial-battle");
  lightsEl = 作る("div", "tb-lights", document.body);
  root = 作る("div", "tb-stage", document.body);
  el = {};
  el.shade = 作る("div", "tb-shade", root);
  el.scrim = 作る("div", "tb-scrim", root);
  el.eidos = 作る("img", "tb-eidos", root);
  el.eidos.alt = "";
  el.card = 作る("div", "tb-card", root);
  el.line = 作る("div", "tb-line", root);
  el.lessons = 作る("div", "tb-lessons", root);
  el.tools = 作る("div", "tb-tools", root);
  el.warning = 作る("div", "tb-warning", root);
  LESSONS.forEach((key, i) => {
    const d = 作る("div", null, el.lessons, "tb-lesson");
    d.style.setProperty("--c", CUBE_COLORS[i]);
    const img = 作る("img", null, d);
    img.src = `assets/home/cube-${i}.webp`;
    img.alt = "";
    作る("span", null, d).textContent = t(`tb.lesson.${key}`);
  });
  el.scrim.addEventListener("click", 進む);
  document.addEventListener("keydown", onKey, true);
  // カードは、のせる（PC）・押し続ける（スマホ）で大きく見られる
  el.card.addEventListener("mouseenter", showZoom);
  el.card.addEventListener("mouseleave", hideZoom);
  el.card.addEventListener("touchstart", (e) => { if (root.classList.contains("is-read")) return; e.preventDefault(); showZoom(); }, { passive: false });
  el.card.addEventListener("touchend", hideZoom);
  el.card.addEventListener("touchcancel", hideZoom);
  // 立ち絵は先に読んでおく（最初のセリフで絵だけ遅れて出ないように）
  for (const id of ["guiding", "battle_calm", "normal_right"]) new Image().src = resolveEidosPortrait(id);
}

function 進む() {
  if (!onNextFn || performance.now() - shownAt < DOUBLE_TAP_MS) return;
  const f = onNextFn;
  onNextFn = null;
  stopVoice();
  f();
}
function onKey(e) {
  if ((e.key !== "Enter" && e.key !== " ") || !onNextFn || e.repeat) return;
  if (isShownOnScreen(".so7-modal-backdrop")) return; // 確認の窓が開いている間は、そちらのキー
  e.preventDefault();
  e.stopPropagation();
  進む();
}
function showZoom() {
  hideZoom();
  if (root.classList.contains("is-read")) return; // もう大きく出ている
  if (!el.card?.dataset.cardId) return;
  const z = 作る("div", null, document.body, "tb-body-card-zoom");
  showCardFace(z, el.card.dataset.cardId, getCardImagePath(el.card.dataset.cardId));
}
function hideZoom() {
  document.querySelectorAll(".tb-body-card-zoom").forEach((z) => z.remove());
}

// 「**強調**」と改行だけを読む
function 文を入れる(p, text) {
  for (const row of String(text ?? "").split("\n")) {
    const span = 作る("span", null, p);
    row.split("**").forEach((s, i) => {
      if (i % 2) 作る("b", null, span).textContent = s;
      else span.appendChild(document.createTextNode(s));
    });
  }
}

// 【続き1254】セリフの声。文字は待たせない（次のセリフが出るか、次へ進むと止まる）。補足と金色の1行は文字だけ。
// 🔴 セリフ（ui-text.js の tb.*）を変えたら、声（assets/sounds/voice/eidos-<ja|en>-tb-<名>.mp3）も作り直す。
const 声の名 = (v) => `eidos-${getLang() === "en" ? "en" : "ja"}-tb-${v}`;
/** 次のセリフの声を、先に作っておく。 */
export const prepareTutorialVoice = (v) => isRivalVoiceOn() && v && prepareVoice(声の名(v));

// セリフの土台。pos: "low"（下）| "high"（上・手札やロックエリアを触る時）
//   eidos: 立ち絵の名前（null なら出さない）/ side: "right" | "left" / small: 小さく立つ
//   card: 見せるカード / note: 補足 { text, icon } / do: 何をするか（金色の1行）
function 見せる({ text, note = null, do: act = null, card = null, eidos = "guiding", side = "right", small = false, pos = "low", lesson = null, read = null, voice = null, nextVoice = null } = {}) {
  ensureUi();
  if (lesson !== null) setLesson(lesson);
  const この回 = (shownAt = performance.now());
  // 同じ文が出たままの場面なので、少し遅れても鳴らす。次の声は、この声が出てから作る（同時に作ると両方遅れる）。
  const 鳴らす = voice && isRivalVoiceOn() ? playVoice(声の名(voice), 6000) : Promise.resolve(stopVoice());
  void 鳴らす.then(() => この回 === shownAt && prepareTutorialVoice(nextVoice));
  root.className = ["is-on", pos === "high" ? "is-high" : "is-low", side === "left" && "is-left", small && "is-small", card && "has-card", read && "is-read"].filter(Boolean).join(" ");
  if (eidos) {
    const src = resolveEidosPortrait(side === "left" ? "normal_right" : eidos);
    if (el.eidos.getAttribute("src") !== src) el.eidos.src = src;
  }
  el.eidos.classList.toggle("is-shown", !!eidos);
  document.body.classList.toggle("is-tb-phases", side === "left");
  document.body.classList.toggle("is-tb-hand", pos === "high");
  hideZoom();
  el.card.replaceChildren();
  el.card.dataset.cardId = card ?? "";
  if (card && !read) showCardFace(el.card, card, getCardImagePath(card));
  el.line.replaceChildren();
  作る("div", null, el.line, "tb-name").textContent = t("tb.L28");
  文を入れる(作る("p", null, el.line, "tb-say"), text);
  if (note) {
    const n = 作る("div", null, el.line, "tb-note");
    if (note.icon) {
      const img = 作る("img", null, n);
      img.src = note.icon;
      img.alt = "";
    }
    作る("span", null, n).textContent = note.text ?? note;
  }
  if (act) 作る("div", null, el.line, "tb-do").textContent = act;
}

// 話す（押すと次へ）
//   read: { answer: "arrival" | "hand", wrong, right } … 正しい方の文を押すまで先へ進まない。
//     right があれば、それを見せてから「次へ」。無ければ、光るのを見せてそのまま進む。
//   ⓘ 古い版のこのファイルが端末に残っていても、read を知らないだけで「次へ」が出る＝止まらない。
export function showBlockingHint({ onNext, buttonLabel = null, showBack = false, onBack = null, ...opts } = {}) {
  見せる(opts);
  root.classList.add("is-talk");
  if (opts.read && 読ませる(opts, onNext, () => showBlockingHint({ ...opts, read: { ...opts.read, done: true }, text: opts.read.right, voice: opts.read.rightVoice, nextVoice: opts.afterVoice, note: opts.read.rightNote ?? null, do: null, onNext, showBack, onBack }))) {
    if (showBack) 戻るを置く(作る("div", null, el.line, "tb-buttons"), onBack);
    return;
  }
  onNextFn = onNext ?? null;
  const row = 作る("div", null, el.line, "tb-buttons");
  const next = 作る("button", null, row, "tb-next");
  next.type = "button";
  next.textContent = buttonLabel ?? t("tbu.next");
  next.addEventListener("click", 進む);
  if (showBack) 戻るを置く(row, onBack);
}
function 戻るを置く(row, onBack) {
  const back = 作る("button", null, row, "tb-back");
  back.type = "button";
  back.textContent = t("tbu.back");
  back.addEventListener("click", () => onBack?.());
}

// カードの文を押してもらう。true ＝ 答えを待っている（「次へ」は出さない）。
//   🔴 カードの表示が「絵」の設定でも、ここは必ず文を組んだ面を出す（押す所が要るため）。
function 読ませる({ card, read }, onNext, 答え合わせ) {
  const face = buildCardFace(card);
  face.classList.add("card-face-mount");
  el.card.style.backgroundImage = "none";
  el.card.appendChild(face);
  const rows = [...face.querySelectorAll(".card-face-effect")].filter((r) => r.matches(".is-arrival, .is-hand"));
  const 正解 = rows.find((r) => r.classList.contains(`is-${read.answer}`));
  if (!正解) return false; // 文が見つからなければ、ふつうの「次へ」で進める
  for (const r of rows) {
    r.classList.add("tb-read-row");
    if (getComputedStyle(r).position === "static") r.style.position = "relative";
  }
  const 当たり = () => {
    正解.classList.add("is-right");
    rows.forEach((r) => r !== 正解 && r.classList.add("is-off"));
  };
  if (read.done) {
    当たり();
    return false;
  }
  let 済み = false;
  const 答える = (r) => {
    if (済み) return;
    if (r !== 正解) {
      r.classList.add("is-wrong", "is-off");
      const n = el.line.querySelector(".tb-note span");
      if (n && read.wrong) n.textContent = read.wrong;
      return;
    }
    済み = true;
    当たり();
    playSound("arrivalEffect", { gain: 0.6 });
    const 今 = face;
    setTimeout(() => {
      if (!今.isConnected) return; // 途中で「はじめから」「とばす」「戻る」
      if (read.right) 答え合わせ();
      else onNext?.();
    }, read.right ? 350 : 1000);
  };
  for (const r of rows) {
    r.tabIndex = 0;
    r.setAttribute("role", "button");
    r.addEventListener("click", () => 答える(r));
    r.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      答える(r);
    });
  }
  return true;
}
export function hideBlockingHint() {
  onNextFn = null;
  root?.classList.remove("is-on", "is-talk", "has-card", "is-read");
  el.eidos?.classList.remove("is-shown");
  hideZoom();
}

// やってみる（盤に触れる）／演出の間のひとこと
export function showTip(text, opts = {}) {
  onNextFn = null;
  見せる({ ...opts, small: opts.small ?? true, text });
}
export function hideTip() {
  hideBlockingHint();
}

// 覚えた数だけキューブを灯す。増えた時だけ、盤の上に大きく灯って自分の場所へ飛ぶ。
function setLesson(n) {
  const before = lit;
  lit = n;
  [...el.lessons.children].forEach((d, i) => {
    d.classList.toggle("is-lit", i < n);
    d.classList.toggle("is-now", i === n);
  });
  if (n <= before) return;
  playSound("arrivalEffect", { gain: 0.6 });
  if (静か()) return;
  const slot = el.lessons.children[n - 1];
  const to = stageRectOf(slot.querySelector("img"));
  if (!to) return;
  const fly = 作る("div", null, root, "tb-lit-fly");
  fly.style.setProperty("--c", CUBE_COLORS[n - 1]);
  const img = 作る("img", null, fly);
  img.src = `assets/home/cube-${n - 1}.webp`;
  img.alt = "";
  const w = 208; // 13rem
  const at = (x, y, s) => `translate(${x - w / 2}px, ${y - w / 2}px) scale(${s})`;
  const cx = to.x + to.w / 2;
  const cy = to.y + to.h / 2;
  slot.classList.remove("is-lit"); // 飛んで来るまでは灰色のまま
  const 着いた = () => {
    if (!fly.isConnected) return;
    fly.remove();
    if (lit >= n) slot.classList.add("is-lit");
  };
  fly.animate(
    [
      { transform: at(800, 330, 0.3), opacity: 0 },
      { transform: at(800, 330, 1.12), opacity: 1, offset: 0.24, easing: "ease-out" },
      { transform: at(800, 330, 1), opacity: 1, offset: 0.5, easing: "cubic-bezier(.6,0,.3,1)" },
      { transform: at(cx, cy, to.w / w), opacity: 1 },
    ],
    { duration: 1250, fill: "forwards" }
  );
  setTimeout(着いた, 1250); // 裏に回っていても必ず片づく
}

// 対象要素の実画面矩形を、ステージのローカル座標へ変換して返す（無ければnull）。
function stageRectOf(el) {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  if (stageClientToLocalFn && stageDeltaFn) {
    const tl = stageClientToLocalFn(rect.left, rect.top);
    return { x: tl.x, y: tl.y, w: stageDeltaFn(rect.width), h: stageDeltaFn(rect.height) };
  }
  return { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
}

function まとめた四角(皆) {
  const 四 = 皆.filter((e) => e.isConnected).map(stageRectOf).filter(Boolean);
  if (!四.length) return null;
  const x = Math.min(...四.map((r) => r.x)), y = Math.min(...四.map((r) => r.y));
  return { x, y, w: Math.max(...四.map((r) => r.x + r.w)) - x, h: Math.max(...四.map((r) => r.y + r.h)) - y };
}

// --- 触る所の光 ------------------------------------------------------------------------
// カメラが寄っている間も付いて行くよう、しばらくは毎コマ・その後はゆっくり位置を合わせ直す。
function 置き直す() {
  for (const { target, group, node } of lights) {
    const r = target.isConnected ? (group ? まとめた四角(group) : stageRectOf(target)) : null;
    node.style.display = r ? "" : "none";
    if (!r) continue;
    node.style.width = `${r.w}px`;
    node.style.height = `${r.h}px`;
    node.style.transform = `translate(${r.x}px, ${r.y}px)`;
  }
  for (const { target, node, beside } of bubbles) {
    const r = target.isConnected ? stageRectOf(target) : null;
    node.style.display = r ? "" : "none";
    if (!r) continue;
    node.style.left = `${beside ? r.x - 14 : r.x + r.w / 2}px`;
    node.style.top = `${beside ? r.y + r.h * 0.75 : r.y - 8}px`;
    node.classList.toggle("is-beside", !!beside);
  }
}
function 追いかける() {
  trackUntil = performance.now() + 1400;
  置き直す();
  const step = () => {
    trackRaf = 0;
    if (!root || (!lights.length && !bubbles.length)) return;
    置き直す();
    if (performance.now() < trackUntil) trackRaf = requestAnimationFrame(step);
  };
  if (!trackRaf) trackRaf = requestAnimationFrame(step);
  if (!trackTimer) trackTimer = setInterval(() => (lights.length || bubbles.length) && 置き直す(), 250);
}

// targets: [{ selector, strong, together }]。盤面は render() で作り直されるので、変わるたびに呼び直される。
// together: 一致した物をまとめて1つの枠で囲う。raise: その間だけ body に付ける印（暗い幕より手前へ出す物の指定）
export function setHighlights(targets = [], raise = "") {
  ensureUi();
  document.body.classList.toggle("tb-raise-phases", raise === "tb-raise-phases");
  const next = [];
  document.querySelectorAll(".tb-hl, .tb-hl-strong").forEach((e) => e.classList.remove("tb-hl", "tb-hl-strong"));
  for (const { selector, strong, together } of targets) {
    if (together) {
      const 皆 = [...document.querySelectorAll(selector)];
      if (皆.length) next.push({ target: 皆[0], group: 皆, beam: false });
      continue;
    }
    for (const e of document.querySelectorAll(selector)) {
      const piece = e.classList.contains("piece");
      if (!piece) e.classList.add(strong ? "tb-hl-strong" : "tb-hl"); // 駒は立体なので、枠を付けず光だけ
      if (strong) next.push({ target: e, beam: e.classList.contains("cell") });
    }
  }
  // 同じ数なら光は使い回す（作り直すと明滅が毎回はじめに戻る）
  while (lights.length > next.length) lights.pop().node.remove();
  next.forEach((n, i) => {
    if (!lights[i]) lights[i] = { node: 作る("div", null, lightsEl, "tb-light") };
    lights[i].target = n.target;
    lights[i].group = n.group ?? null;
    lights[i].node.classList.toggle("is-beam", n.beam);
    lights[i].node.classList.toggle("is-frame", !!n.group);
  });
  追いかける();
}
export function clearHighlights() {
  document.body.classList.remove("tb-raise-phases");
  document.querySelectorAll(".tb-hl, .tb-hl-strong").forEach((e) => e.classList.remove("tb-hl", "tb-hl-strong"));
  for (const l of lights) l.node.remove();
  lights = [];
}

// 駒の上などに出す短い名札。targets: [{ selector, text, beside }]（beside: 左横に出す）
export function setBubbles(targets = []) {
  ensureUi();
  clearBubbles();
  for (const { selector, text, beside } of targets) {
    const target = document.querySelector(selector);
    if (!target) continue;
    const node = 作る("div", null, lightsEl, "tb-bubble");
    node.textContent = text;
    bubbles.push({ target, node, beside });
  }
  if (bubbles.length) 追いかける();
}
export function clearBubbles() {
  for (const b of bubbles) b.node.remove();
  bubbles = [];
}

export function flashWarning(text, ms = 1800) {
  ensureUi();
  el.warning.textContent = text;
  el.warning.classList.add("is-shown");
  clearTimeout(warningTimer);
  warningTimer = setTimeout(() => el.warning?.classList.remove("is-shown"), ms);
}

function 道具(key, label, fn) {
  ensureUi();
  let b = el[key];
  if (!b) {
    b = el[key] = 作る("button", null, el.tools);
    b.type = "button";
  }
  b.textContent = label;
  b.onclick = () => fn?.();
}
// 「はじめから」を押した時は、灯ったキューブも消す
export function showRestartButton(onRestart) {
  道具("restart", t("tbu.restart"), () => {
    lit = 0;
    onRestart?.();
  });
}
export function showSkipButton(onSkip) {
  道具("skip", t("tbu.skip"), onSkip);
}

export function teardownTutorialBattleUi() {
  clearHighlights();
  clearBubbles();
  hideZoom();
  stopVoice();
  clearTimeout(warningTimer);
  clearInterval(trackTimer);
  trackTimer = null;
  document.removeEventListener("keydown", onKey, true);
  document.body.classList.remove("is-tutorial-battle", "is-tb-phases", "is-tb-hand");
  root?.remove();
  lightsEl?.remove();
  root = lightsEl = onNextFn = null;
  el = {};
  lit = 0;
}
// ⓘ 使っていない: 端末に残っている古い tutorial-battle.js が読み込みの時に名前を探すので、置いたままにする（続き423）。
export function hideRestartButton() {
  el.restart?.remove();
  delete el.restart;
}
