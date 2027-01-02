// 【続き1219】易しいエイドス戦で、初めて出会ったことをエイドスがその場で教える。
//
// ユーザー要望「易しいエイドス戦では逐一可能な限り説明を入れよう。今後表示しないボタンを毎回付けよう」。
//  - 出すのは、盤が静かな時だけ（演出・お知らせ・選ぶ窓・効果の処理が全部終わってから）。続き1212 の決まり。
//  - 読んでいる間は、相手の番も持ち時間も止まる（setSetupRevealActive。番の進行と時計が見ている既存の門）。
//  - 「わかった」＝閉じるだけ（次の対戦ではまた出る。続き 2026-08-13 の「操作の説明」と同じ決まり）。
//    「今後表示しない」＝その説明だけ、もう出さない。チュートリアルを「はじめから」やり直すと、また出る。
//  - 同じ対戦では、1つの説明は1回だけ。同じフェイズの間に出すのは1つまで（出来事の説明は別）。
//  - 【続き1224・#1120 #1121】**起きた事は、起きた直後に教える。** 相手の番は切れ目なく進むので、静かになるのを
//    待つだけだと自分の番の頭にまとめて出てしまう。⇒ 効果が片づいたら、次へ進むのを少し待たせて（待たせる）すぐ出す。
//    自分がマスや手札を選ぶ所で止まっている時（ジャンプ台に乗った直後など）は、選ぶ前に出す。
//    一度に出すのは1つだけ。残りは、次に同じ事が起きた時に教える。
// 文は eidos-coach-text.js。条件（下の 説明たち）と文の鍵は1対1。tools/check-eidos-coach.mjs が見張る。
// 押された時に読む（動的 import）。
import { getState, setPriorityState } from "./state.js";
import { getSelfSeat } from "./online.js";
import { getLang } from "./i18n.js";
import { t } from "./ui-text.js";
import { getActionLogEntries } from "./action-log.js";
import { getCardDefinition, getCardImagePath } from "./cards-data.js";
import { getCardTextJa } from "./card-text.js";
import { showCardFace } from "./card-face-display.js";
import { resolveEidosPortrait } from "./eidos-portraits.js";
import { GATE_POSITIONS, SEAT_TO_SIDE } from "./board-layout.js";
import { getLockedCardCount, getLockedCount, getNeededColors } from "./locked-colors.js";
import { getEidosStoryStage, isCpuBattleActive } from "./cpu-battle-state.js";
import { isBoardAnimationPlaying, isCenterBusyNow, isNoticeQueueBusy, isNoticeShowing, isPhaseAnnounceVisible, markCenterBusy } from "./anim-gate.js";
import { registerAfterInvasion } from "./gate-invasion.js";
import { getCurrentPhase, isCardLockable, isMovePhaseActive, isSetupRevealActive, setSetupRevealActive } from "./phase-automation.js";
import { canUseHandEffect } from "./card-effect-engine.js";
import { isAnyEffectProcessingBusy, stageClientToLocal, stageDelta } from "./main.js";
import { attachCardHoverPreview } from "./card-hover-preview.js";
import { isArrivalBusyNow } from "./arrival-busy-mark.js";
import { hasAnyoneWon } from "./victory.js";
import { COACH_TEXT, GATE_LABEL } from "./eidos-coach-text.js";
import { playVoice, stopVoice } from "./sound.js";
import { isRivalVoiceOn } from "./rival-words.js";

const 相手 = "C";
const 鍵 = "so7-coach-never";
const 全員のカード = ["green-joint-construction", "blue-slum-official", "pink-party", "pink-present"];
const 盤に置くカード = ["red-jump-pad", "blue-choosable-trap", "pink-party", "pink-present"];

/* ── 覚えておくこと ─────────────────── */
function 出さない一覧() {
  try {
    return new Set(JSON.parse(localStorage.getItem(鍵) || "[]"));
  } catch {
    return new Set();
  }
}
function もう出さない(k) {
  try {
    localStorage.setItem(鍵, JSON.stringify([...出さない一覧().add(k)]));
  } catch {
    /* 覚えられなくても対戦は続ける */
  }
}
/** 「今後表示しない」を全部戻す（チュートリアルを「はじめから」やり直す時）。 */
export function forgetCoachChoices() {
  try {
    localStorage.removeItem(鍵);
  } catch {
    /* noop */
  }
}

/* ── いまの盤を読む ─────────────────── */
const 離れ = (a, b) => Math.abs(a.row - b.row) + Math.abs(a.col - b.col);
function 盤を読む() {
  const s = getState();
  const 私 = getSelfSeat();
  const 札 = s.tokens.filter((x) => x.kind === "card");
  const 駒の所 = (p) => s.tokens.find((x) => x.kind === "piece" && x.player === p && x.location.zone === "cell")?.location ?? null;
  const 手札 = (p) => 札.filter((x) => x.location.zone === "hand" && x.location.player === p);
  const ロック = (p) => 札.filter((x) => x.location.zone === "lock" && x.location.side === SEAT_TO_SIDE[p]);
  const 一番上 = (row, col) => 札.filter((x) => x.location.zone === "cell" && x.location.row === row && x.location.col === col).at(-1) ?? null;
  const 自駒 = 駒の所(私), 敵駒 = 駒の所(相手);
  const となり = !自駒 ? [] : [[-1, 0], [1, 0], [0, -1], [0, 1]]
    .map(([r, c]) => ({ row: 自駒.row + r, col: 自駒.col + c }))
    .filter((c) => c.row >= 0 && c.row <= 6 && c.col >= 0 && c.col <= 6)
    .map((c) => ({ ...c, 札: 一番上(c.row, c.col), 敵: !!敵駒 && 離れ(c, 敵駒) === 0 }));
  const 自番 = s.turnPlayer === 私;
  const 段 = 自番 ? getCurrentPhase() : null;
  return {
    s, 私, 自番, 自駒, 敵駒, となり,
    段: 段 === "move" && !isMovePhaseActive() ? null : 段,
    番号: s.turnNumber ?? 0,
    手札: 手札(私), 敵の手札: 手札(相手), ロック: ロック(私), 敵のロック: ロック(相手),
    自門: GATE_POSITIONS[SEAT_TO_SIDE[私]] ?? GATE_POSITIONS[私], 敵門: GATE_POSITIONS[SEAT_TO_SIDE[相手]] ?? GATE_POSITIONS[相手],
  };
}
const 色 = (x) => getCardDefinition(x.cardId)?.color;
const 手札の文 = (x) => getCardTextJa(x.cardId)?.hand ?? "";
const 通常 = (x) => !/^(first|eternal)-/.test(x.cardId);
const 裏 = (x) => x.faceUp === false || x.faceDown === true;

/* ── 出来事（記録の新しい行と、盤の差から拾う） ── */
let 出来事 = new Map(); // 名前 → 添える物（カードの番号など）
let 前の行 = null;
let 前 = null;
let この番の到達 = { 番: -1, 数: 0 };
let 話した番 = -1; // 起きた事を最後に説明した番
const しおり = ".card-arrival-modal .card-arrival-modal-keep";
function 出来事を拾う(c) {
  const 行 = getActionLogEntries();
  const at = 前の行 ? 行.lastIndexOf(前の行) : 行.length - 1;
  for (const e of 行.slice(at + 1)) {
    const d = e.detail ?? {};
    if (e.category === "arrival") {
      if (全員のカード.includes(d.cardId)) 出来事.set("everyone", d.cardId);
      if (d.player === c.私) {
        if (d.cardId === "red-jump-pad") 出来事.set("notToHand", d.cardId);
        if (この番の到達.番 !== c.番号) この番の到達 = { 番: c.番号, 数: 0 };
        if (++この番の到達.数 === 2) 出来事.set("chain", null);
      }
    }
    if (e.category === "hand-effect" && d.player === 相手) 出来事.set(通常({ cardId: d.cardId ?? "" }) ? "oppHand" : "oppLocked", d.cardId); // ロックエリアから使うカードは、捨て場へ行かない
    if (e.category === "contact") 出来事.set(d.attacker === c.私 ? "iContacted" : "contacted", null);
    if (e.category === "gate-invasion" && d.step === "steal-hand" && d.attacker === 相手) 出来事.set(d.count ? "invaded" : "invadedNone", null);
  }
  前の行 = 行.at(-1) ?? null;
  // 右に出たカードの残し方。ほかの説明をした番では続けて出さない
  if (話した番 !== c.番号 && 見える(しおり) && 片づいた()) 出来事.set("keep", null);
  else 出来事.delete("keep");
  const 今 = { ロック数: getLockedCardCount(c.私), 山: c.s.piles?.deck?.length ?? 0, 捨: c.s.piles?.discard?.length ?? 0 };
  const 新しい永遠 = c.ロック.find((x) => x.cardId.startsWith("eternal-"));
  if (新しい永遠) 出来事.set("eternal", 新しい永遠.cardId);
  if (前) {
    if (今.ロック数 < 前.ロック数 && !新しい永遠) 出来事.set("lostLock", null);
    if (前.捨 > 3 && 今.捨 === 0 && 今.山 >= 前.捨 - 6 && 今.山 > 前.山) 出来事.set("refill", null);
  }
  前 = 今;
}

/* ── 説明たち（上にある物ほど先に出す） ──
   出来事: 起きた事の後。いつ: 盤を見て決める。どちらも、当てはまれば { card, 光 } か true を返す。 */
const マス = (c) => `.cell[data-row="${c.row}"][data-col="${c.col}"]`;
const 手の札 = (x) => ({ card: x.cardId, 光: [`.hand-card[data-token-id="${x.id}"]`] });
const 自分の帯 = (c) => ({ 光: [`.lock-slot[data-side="${SEAT_TO_SIDE[c.私]}"]`] });
const 起きた事の印 = {
  eternal: 自分の帯, lostLock: 自分の帯, keep: () => ({ 光: [しおり] }),
  contacted: () => ({ 門: "自" }), invaded: () => ({ 門: "自" }), invadedNone: () => ({ 門: "自" }), iContacted: () => ({ 門: "敵" }),
};
const 起きた = (k) => (c) => (出来事.has(k) ? { card: 出来事.get(k), 出来事: true, ...起きた事の印[k]?.(c) } : null);
const 説明たち = [
  { k: "goal", いつ: (c) => c.番号 <= 2 && 自分の帯(c) },
  ...["contacted", "iContacted", "invaded", "invadedNone", "eternal", "notToHand", "everyone", "chain", "oppLocked", "oppHand", "lostLock", "refill", "keep"].map((k) => ({ k, いつ: 起きた(k) })),
  { k: "myLast", いつ: (c) => c.自番 && getLockedCount(c.私) === 6 && 自分の帯(c) },
  { k: "oppLast", いつ: (c) => c.自番 && getLockedCount(相手) >= 5 },
  // ムーブ
  { k: "turn", いつ: (c) => c.段 === "move" && !c.手札.length && { 光: c.となり.filter((x) => x.札 && !x.敵).map(マス) } },
  { k: "contact", いつ: (c) => { const m = c.段 === "move" && c.となり.find((x) => x.敵); return m && { 光: [マス(m)], 門: "敵" }; } },
  { k: "gateNear", いつ: (c) => c.段 === "move" && c.自駒 && 離れ(c.自駒, c.敵門) <= 2 && { 門: "敵" } },
  { k: "gateDanger", いつ: (c) => c.段 === "move" && c.敵駒 && c.手札.length >= 2 && 離れ(c.敵駒, c.自門) <= 2 && { 門: "自" } },
  { k: "faceUp", いつ: (c) => { const m = c.段 === "move" && c.となり.find((x) => x.札 && !裏(x.札) && !x.敵); return m && { card: m.札.cardId, 光: [マス(m)] }; } },
  { k: "faceDown", いつ: (c) => c.段 === "move" && c.となり.some((x) => x.札 && 裏(x.札)) && { 光: c.となり.filter((x) => x.札 && 裏(x.札) && !x.敵).map(マス) } },
  { k: "hole", いつ: (c) => { const m = c.段 === "move" && c.となり.filter((x) => !x.札 && !x.敵); return m?.length ? { 光: m.map(マス) } : null; } },
  // ロック
  { k: "lock", いつ: (c) => { const x = c.段 === "lock" && c.手札.find((y) => isCardLockable(y, c.私)); return x && 手の札(x); } },
  { k: "lockOrUse", いつ: (c) => { const x = c.段 === "lock" && c.手札.find((y) => isCardLockable(y, c.私)); return x && 手の札(x); } },
  // 手札
  { k: "rainbow", いつ: (c) => { const x = (c.段 === "lock" || c.段 === "hand") && c.手札.find((y) => y.cardId === "rainbow-shard"); return x && 手の札(x); } },
  { k: "hand", いつ: (c) => { const x = c.段 === "hand" && c.手札.find((y) => canUseHandEffect(y.cardId, y.id, c.私)); return x && 手の札(x); } },
  { k: "cost", いつ: (c) => { const x = c.段 === "hand" && c.手札.find((y) => /^【追色/.test(手札の文(y))); return x && 手の札(x); } },
  { k: "first", いつ: (c) => { const f = c.段 === "hand" && c.ロック.find((y) => y.cardId.startsWith("first-") && canUseHandEffect(y.cardId, y.id, c.私)); return f && { card: f.cardId }; } },
  { k: "above", いつ: (c) => { const x = c.段 === "hand" && c.手札.find((y) => /^上記の到達効果/.test(手札の文(y))); return x && 手の札(x); } },
  { k: "place", いつ: (c) => { const x = c.段 === "hand" && c.手札.find((y) => 盤に置くカード.includes(y.cardId)); return x && 手の札(x); } },
  { k: "reaction", いつ: (c) => { const x = c.段 === "hand" && c.手札.find((y) => /時に使える/.test(手札の文(y)) && y.cardId !== "rainbow-shard"); return x && 手の札(x); } },
  { k: "sameColor", いつ: (c) => { const 要る = getNeededColors(c.私); const x = (c.段 === "lock" || c.段 === "hand") && c.手札.find((y) => 通常(y) && y.cardId !== "rainbow-shard" && !要る.has(色(y))); return x && 手の札(x); } },
  { k: "noir", いつ: (c) => c.自番 && c.番号 >= 3 && c.敵のロック.some((y) => y.cardId === "first-noir") && { card: "first-noir" } },
];
export const COACH_KEYS = 説明たち.map((x) => x.k);

/* ── 見た目 ─────────────────────────── */
const STYLE = `
#eidos-coach { position: fixed; inset: 0; z-index: 10650; overflow: hidden; color: #fff; font-family: "Shippori Mincho B1", "Hiragino Mincho ProN", "Yu Mincho", serif; }
#eidos-coach::before { content: ""; position: absolute; inset: 0; background: radial-gradient(ellipse 66rem 27rem at 34rem 54rem, rgba(4,5,10,0.95) 40%, rgba(4,5,10,0.74) 62%, transparent 100%); }
#eidos-coach.is-high::before { background: radial-gradient(ellipse 70rem 28rem at 34rem 14rem, rgba(4,5,10,0.95) 40%, rgba(4,5,10,0.74) 62%, transparent 100%); }
.ec-eidos { position: absolute; right: -2rem; bottom: -3.8rem; height: 33rem; -webkit-mask-image: linear-gradient(#000 68%, transparent 95%); mask-image: linear-gradient(#000 68%, transparent 95%); animation: ec-side 0.5s both cubic-bezier(.2,.8,.3,1); }
.ec-line { position: absolute; left: 6rem; bottom: 2.4rem; width: 64rem; }
.is-high .ec-line { bottom: auto; top: 7rem; }
.has-card .ec-line { left: 24rem; width: 58rem; }
.ec-card { position: absolute; left: 4rem; bottom: 3rem; width: 18rem; aspect-ratio: 1; overflow: hidden; border-radius: var(--card-corner); background-size: cover; background-position: center; box-shadow: 0 0 3rem rgba(255, 214, 120, 0.4), 0 1rem 2.4rem rgba(0,0,0,0.7); animation: ec-up 0.5s both cubic-bezier(.2,.8,.3,1); }
.is-high .ec-card { bottom: auto; top: 7rem; }
.ec-name { margin-bottom: 0.3rem; color: #e9cf8f; font-size: 1.6rem; letter-spacing: 0.18em; }
.ec-say span { display: block; font-size: 2.5rem; line-height: 1.5; letter-spacing: 0.02em; text-shadow: 0 2px 12px #000, 0 0 4px #000; animation: ec-up 0.5s both cubic-bezier(.2,.8,.3,1); }
.ec-say span + span { animation-delay: 0.2s; }
.ec-note { margin-top: 0.6rem; color: #d8d3c6; font-size: 1.5rem; line-height: 1.5; text-shadow: 0 1px 6px #000; }
.ec-buttons { display: flex; align-items: center; gap: 2rem; margin-top: 1rem; }
#eidos-coach button { margin: 0; border: none; border-radius: 0; font-family: inherit; cursor: pointer; }
#eidos-coach .ec-ok { padding: 0.5rem 2.6rem; color: #1c1505; background: linear-gradient(#ffe9ad, #e2b455); box-shadow: 0 0 1.6rem rgba(255, 201, 76, 0.45); font-size: 1.8rem; font-weight: 700; letter-spacing: 0.1em; }
#eidos-coach .ec-never { padding: 0.6rem 0.4rem; color: #d8d3c6; background: none; font-size: 1.5rem; text-decoration: underline; text-underline-offset: 0.3em; }
html[lang="en"] .ec-say span { font-size: 2.15rem; line-height: 1.4; letter-spacing: 0; }
/* 【#1130】カードの詳細を開いている間は、説明を引っ込める（詳細の方が下に在るため） */
body:has(#card-note-modal) #eidos-coach { visibility: hidden; }
/* 【#1128】ゲートの名札。文字がゲートの話をする時に、盤のどこかを示す */
.ec-gate { position: absolute; border: 0.32rem solid #ffe08a; box-shadow: 0 0 1.8rem 0.5rem rgba(255, 214, 80, 0.85), inset 0 0 1rem rgba(255, 214, 80, 0.7); animation: ec-gate 1.1s ease-in-out infinite; }
.ec-gate::before { content: ""; position: absolute; left: 0; right: 0; bottom: 100%; height: 5rem; background: linear-gradient(transparent, rgba(255, 224, 138, 0.75)); }
.ec-gate span { position: absolute; left: 50%; bottom: calc(100% + 2.6rem); transform: translateX(-50%); padding: 0.15rem 1.1rem 0.25rem; white-space: nowrap; color: #1c1505; background: linear-gradient(#ffe9ad, #e2b455); box-shadow: 0 0.3rem 1.2rem rgba(0, 0, 0, 0.7); font-size: 1.7rem; font-weight: 700; letter-spacing: 0.06em; }
body.is-phone-device .ec-gate span { font-size: 2.2rem; }
@keyframes ec-gate { 50% { box-shadow: 0 0 2.8rem 1rem rgba(255, 214, 80, 1), inset 0 0 1rem rgba(255, 214, 80, 0.7); } }
.ec-hl { outline: 0.28rem solid #ffe08a; outline-offset: -0.1rem; animation: ec-hl 1.1s ease-in-out infinite; }
@keyframes ec-hl { 50% { outline-color: rgba(255, 224, 138, 0.35); } }
@keyframes ec-up { from { opacity: 0; transform: translateY(0.8rem); } }
@keyframes ec-side { from { opacity: 0; transform: translateX(3rem); } }
body.is-phone-device .ec-name { font-size: 2rem; }
body.is-phone-device .ec-line { width: 70rem; }
body.is-phone-device .has-card .ec-line { left: 23rem; width: 58rem; }
body.is-phone-device .ec-say span { font-size: 2.6rem; letter-spacing: 0; }
html[lang="en"] body.is-phone-device .ec-say span { font-size: 2.3rem; }
body.is-phone-device .ec-note { font-size: 1.9rem; }
body.is-phone-device .ec-eidos { height: 26rem; }
/* しおりの説明の時は、右のカードの下のボタンに頭が重ならない高さに */
.is-keep .ec-eidos { height: 27rem; }
body.is-phone-device .is-keep .ec-eidos { height: 22rem; }
body.is-phone-device #eidos-coach .ec-ok { padding: 0.7rem 3rem; font-size: 2.3rem; }
body.is-phone-device #eidos-coach .ec-never { padding: 0.9rem 0.6rem; font-size: 2.1rem; }
@media (prefers-reduced-motion: reduce) { #eidos-coach *, #eidos-coach .ec-gate, .ec-hl { animation: none !important; } }
`;
const 作る = (名, 親, 文 = null, 種 = "div") => {
  const e = document.createElement(種);
  if (名) e.className = 名;
  if (文 !== null) e.textContent = 文;
  親?.appendChild(e);
  return e;
};

let 画面 = null;
let 開いた時刻 = 0;
function 閉じる() {
  if (!画面) return;
  画面.remove();
  画面 = null;
  stopVoice();
  閉じた時刻 = Date.now();
  document.querySelectorAll(".ec-hl").forEach((e) => e.classList.remove("ec-hl"));
  // CPU戦で「自分にも持ち時間」を付けている人の時計は、読んでいた分だけ延ばす
  const 期限 = getState().priorityDeadline;
  if (typeof 期限 === "number") setPriorityState({ deadline: 期限 + (Date.now() - 開いた時刻) });
  待たせ始め = 0;
  setSetupRevealActive(false); // 止めていた進行と時計を動かす
}
function 話す(k, { card = null, 光 = [], 門 = null } = {}, 上に = false, c = null) {
  if (!document.getElementById("eidos-coach-styles")) {
    const s = 作る(null, document.head, STYLE, "style");
    s.id = "eidos-coach-styles";
  }
  const 言葉 = getLang() === "ja" ? "ja" : "en";
  const [say, note] = COACH_TEXT[言葉][k];
  開いた時刻 = 待たせ始め || Date.now(); // 待たせていた分も、時計を延ばす
  setSetupRevealActive(true);
  // 光らせた所（自分のロックエリア・手札・近くのマス）が画面の下の方なら、文字で隠さないよう上に出す
  const 光る = 光.flatMap((s) => [...document.querySelectorAll(s)]);
  光る.forEach((e) => e.classList.add("ec-hl"));
  const 門の所 = 門 && document.querySelector(マス(門 === "自" ? c.自門 : c.敵門));
  const 見せる所 = 門の所 ? [...光る, 門の所] : 光る;
  const 高く = 見せる所.length ? 見せる所.some((e) => e.getBoundingClientRect().bottom > innerHeight * 0.6) : 上に;
  画面 = 作る([高く && "is-high", card && "has-card", k === "keep" && "is-keep"].filter(Boolean).join(" "), null);
  画面.id = "eidos-coach";
  画面.setAttribute("role", "dialog");
  画面.setAttribute("aria-label", t("coach.label"));
  const 絵 = 作る("ec-eidos", 画面, null, "img");
  絵.src = resolveEidosPortrait("battle_calm");
  絵.alt = "";
  if (card) {
    const 札 = 作る("ec-card", 画面);
    showCardFace(札, card, getCardImagePath(card));
    attachCardHoverPreview(札, card); // 【#1130】長押しで詳細（マウスは重ねると拡大）
  }
  const 行 = 作る("ec-line", 画面);
  作る("ec-name", 行, t("coach.label"));
  const 言 = 作る("ec-say", 行);
  for (const x of say.split("\n")) 作る(null, 言, x, "span");
  if (note) 作る("ec-note", 行, note);
  const 並び = 作る("ec-buttons", 行);
  const 押す = (名, 文, fn) => {
    const b = 作る(名, 並び, 文, "button");
    b.type = "button";
    b.addEventListener("click", () => {
      fn?.();
      閉じる();
      if (k === "keep") 猶予 = Date.now() + 4000; // しおりを押す間、番を終わらせない
    });
  };
  押す("ec-ok", t("intro.ok"));
  押す("ec-never", t("coach.never"), () => もう出さない(k));
  document.body.appendChild(画面);
  markCenterBusy(画面); // 読んでいる間、ほかのお知らせを重ねない
  if (isRivalVoiceOn()) void playVoice(`eidos-${言葉}-coach-${k}`, 6000); // 【続き1254】セリフだけ声で（補足は文字だけ）。閉じると止まる
  if (!門の所) return;
  const r = 門の所.getBoundingClientRect();
  const l = 行.getBoundingClientRect();
  const 上 = 高く && r.top < innerHeight / 2; // 文字を上に出していて、ゲートも上に在る＝文字と重なる
  if (上 && r.right > l.left && r.left < l.right) return;
  const p = stageClientToLocal(r.left, r.top);
  const 印 = 作る("ec-gate", 画面);
  Object.assign(印.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${stageDelta(r.width)}px`, height: `${stageDelta(r.height)}px` });
  作る(null, 印, GATE_LABEL[言葉][門], "span");
}

/* ── いつ出すか ─────────────────────── */
const 見える = (q) => [...document.querySelectorAll(q)].some((e) => e.getClientRects().length > 0);
const 覆い = ".so7-modal-backdrop, #home-screen, #rule-manual, #eidos-dialogue-root";
// 効果や窓の途中ではない（次のフェイズや行動へ進むのを、待たせてもよい）
function 片づいた() {
  const s = getState();
  return (
    !!s.turnPlayer && !s.pendingContact && !s.pendingFinalLock && !hasAnyoneWon() &&
    (待たせ始め > 0 || !isSetupRevealActive()) && (侵攻の後 || !isAnyEffectProcessingBusy()) && !isArrivalBusyNow() && !見える(覆い)
  );
}
// 自分がマスや手札を選ぶ所で止まっている（この印は、人が選ぶ時だけ付く）
const 選ぶ所 = () => ["card-effect-picking-cells", "card-effect-picking-hand"].some((c) => document.body.classList.contains(c)) && !hasAnyoneWon() && !isSetupRevealActive() && !見える(覆い);
function 静か(選ぶ前 = false) {
  // 選ぶ案内が出ている間、次のお知らせはその後ろで待っている。それを待つと、選び終わるまで説明が出ない（#1132）
  const 知らせ = 選ぶ前 && 選ぶ所() ? isNoticeShowing() : isNoticeQueueBusy();
  return (
    (片づいた() || (選ぶ前 && 選ぶ所())) &&
    !isBoardAnimationPlaying() && !isCenterBusyNow() && !知らせ && !isPhaseAnnounceVisible() &&
    !見える(".card-impact-canvas, .arrival-effect-burst, #turn-announce-toast.show, .drag-ghost, .card-draw-ghost, .card-flip-ghost")
  );
}
let 見張り = 0;
let 静かになった = 0;
let 待たせ始め = 0; // 起きた事を教えるために、次へ進むのを待たせ始めた時刻（0＝待たせていない）
const 待つ上限 = 6000; // 演出もお知らせも無いのに静かにならない時の上限（何か流れている間は数えない）
const 待つ上限の全部 = 20000;
let 空き = 0;
let 侵攻の後 = false; // ゲート侵攻が終わり、番が変わる前（gate-invasion.js が待っている）
let 持ち越し = new Set(); // 一度に教えるのは1つ。残りは、少し置いてから同じ番のうちに
let 話した数 = 0;
let 持ち越しの番 = -1;
let 閉じた時刻 = 0;
let 猶予 = 0; // この時刻までは、説明が無くても待たせる
function 待たせる(する) {
  if (する === 待たせ始め > 0) return;
  待たせ始め = する ? Date.now() : 0;
  空き = 0;
  setSetupRevealActive(する);
}
let 出した = new Set();
let 段の数 = { 段: "", 数: 0 };
let 指 = false;
const 触った = () => { 指 = true; };
const 離した = () => { 指 = false; 静かになった = 0; };

function 見る() {
  if (getEidosStoryStage() !== "intermediate" || !isCpuBattleActive()) return stopEidosCoach();
  if (画面) return;
  const c = 盤を読む();
  if (!c.s.turnPlayer) return;
  if (持ち越しの番 !== c.番号) {
    for (const k of 持ち越し) 出来事.delete(k); // 前の番の残りは、もう出さない
    持ち越し.clear();
    話した数 = 0;
    持ち越しの番 = c.番号;
  }
  出来事を拾う(c);
  const 無し = 出さない一覧();
  for (const k of [...出来事.keys()]) if (出した.has(k) || 無し.has(k)) 出来事.delete(k);
  // 起きた事があれば、次へ進むのを待たせる。待っても静かにならない時は、あきらめて先へ進める。
  if (待たせ始め && !isBoardAnimationPlaying() && !isCenterBusyNow() && !isNoticeQueueBusy() && !isPhaseAnnounceVisible()) 空き += 200;
  if (待たせ始め && (空き > 待つ上限 || Date.now() - 待たせ始め > 待つ上限の全部)) {
    出来事.clear();
    話した番 = c.番号; // この番は、もう待たせない
  }
  待たせる((出来事.size > 0 && 片づいた()) || Date.now() < 猶予);
  const 新しい = [...出来事.keys()].some((k) => !持ち越し.has(k));
  if (指 || !静か(新しい) || (出来事.size && !新しい && Date.now() - 閉じた時刻 < 2500)) {
    静かになった = 0;
    return;
  }
  静かになった ||= Date.now();
  if (Date.now() - 静かになった < (出来事.size ? 200 : 600)) return; // 続けて始まる演出の合間に割り込まない
  const 段 = `${c.番号}/${c.段}`;
  if (段の数.段 !== 段) 段の数 = { 段, 数: 0 };
  for (const { k, いつ } of 説明たち) {
    if (出した.has(k) || 無し.has(k)) continue;
    const 当 = いつ(c);
    if (!当 || (!当.出来事 && (段の数.数 >= 1 || 出来事.size))) continue;
    出した.add(k);
    if (!当.出来事 && k !== "goal") 段の数.数++;
    if (当.出来事) 話した番 = c.番号;
    出来事.delete(k);
    if (当.出来事 && ++話した数 >= 2) 出来事.clear(); // 1つの番で教えるのは2つまで。残りは、次に起きた時に
    持ち越し = new Set(出来事.keys());
    静かになった = 0;
    話す(k, 当 === true ? {} : 当, c.段 === "lock" || c.段 === "hand", c);
    return;
  }
}

// ゲート侵攻が終わったその場で教える。説明が無ければ、すぐ帰る。
async function 侵攻を教える() {
  if (!見張り) return;
  侵攻の後 = true;
  try {
    見る();
    // 何かの窓が残っていて出せない時も、番を止めたままにしない
    let 空振り = Date.now();
    while (見張り && (画面 || (出来事.size > 0 && Date.now() - 空振り < 待つ上限の全部))) {
      if (画面) 空振り = Date.now();
      await new Promise((r) => setTimeout(r, 150));
    }
  } finally {
    侵攻の後 = false;
  }
}

/** 易しいエイドス戦が始まる時に呼ぶ。 */
export function startEidosCoach() {
  stopEidosCoach();
  出した = new Set();
  出来事 = new Map();
  前 = null;
  前の行 = getActionLogEntries().at(-1) ?? null;
  この番の到達 = { 番: -1, 数: 0 };
  話した番 = -1;
  猶予 = 0;
  侵攻の後 = false;
  持ち越し = new Set();
  registerAfterInvasion(侵攻を教える);
  window.addEventListener("pointerdown", 触った, true);
  window.addEventListener("pointerup", 離した, true);
  window.addEventListener("pointercancel", 離した, true);
  見張り = setInterval(() => {
    try {
      見る();
    } catch (e) {
      console.error("[coach]", e); // 説明が出せなくても、対戦は続ける
    }
  }, 200);
}
export function stopEidosCoach() {
  clearInterval(見張り);
  見張り = 0;
  registerAfterInvasion(null);
  指 = false;
  window.removeEventListener("pointerdown", 触った, true);
  window.removeEventListener("pointerup", 離した, true);
  window.removeEventListener("pointercancel", 離した, true);
  待たせる(false);
  閉じる();
}
// ⓘ 使っていない: 窓の点検（tools/check-hidden-windows.mjs）が、対戦を進めずに1つ開くための口。
export const openCoachPreview = (k) => 話す(k, { card: "orange-mass-change" }, true);
