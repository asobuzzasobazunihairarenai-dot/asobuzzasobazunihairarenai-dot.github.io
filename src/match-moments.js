// 【続き1215】対局の名場面（ユーザー承認の見本6）の「記録」と「選び方」。画面は出さない（出すのは match-film.js）。
//
// 🔴 **数えたことだけを場面にする。** 「流れを変えた1枚」のような、記録から決められない言い方はしない。
// 🔴 対局中にすることは、ターンの終わりに1回だけロックの札の番号を控えるのと、門が破れた時の1行だけ。
//   絵は一切持たない（端末のメモリを増やさないため）。
// ⚠ 途中で読み直した端末では、それより前の記録が無い。場面が足りない時は「見る」ボタンごと出さない。
import { getState, subscribe } from "./state.js";
import { SEAT_TO_SIDE, COLORS } from "./board-layout.js";
import { lockedColorIndexes } from "./locked-colors.js";

let 回 = []; // { turn, locks: { 席: { 色の番号: カードの番号 } } } … そのターンが終わった時の姿
let 門 = []; // { turn, attacker, defender }

export function resetMoments() {
  回 = [];
  門 = [];
  動き = [];
  覚え = null;
}

// --- 【続き1239】再演のための記録 ---------------------------------------------------
// 盤の札と駒が変わるたびに、変わった分だけを控える（絵は持たない）。始まりの盤に順に当てれば、どの時点の盤も作れる。
// ⚠ 途中で読み直した対局では、それより前が無い。その場面は今までの絵の名場面になる。
let 動き = []; // { at, turn, 変: [[id, 札か駒 | null]] } / { at, turn, 門: { attacker, defender } }
let 覚え = null; // { 始まり: [...], 今: Map(id → 鍵) }
const 控えの上限 = 6000;
const 鍵 = ({ location: l, faceUp, cardId, placed }) => [l?.zone, l?.player, l?.row, l?.col, l?.side, l?.index, faceUp, cardId, placed].join("|");
const 写し = (t) => ({ ...t, location: { ...t.location } });
subscribe((state) => {
  if (!state.turnPlayer || 動き.length > 控えの上限) return;
  if (!覚え) {
    覚え = { 始まり: state.tokens.map(写し), 今: new Map(state.tokens.map((t) => [t.id, 鍵(t)])) };
    return;
  }
  const 変 = [], 居る = new Set();
  for (const t of state.tokens) {
    居る.add(t.id);
    const k = 鍵(t);
    if (覚え.今.get(t.id) === k) continue;
    覚え.今.set(t.id, k);
    変.push([t.id, 写し(t)]);
  }
  for (const id of 覚え.今.keys()) if (!居る.has(id)) { 覚え.今.delete(id); 変.push([id, null]); }
  if (!変.length) return;
  const at = performance.now(), 直前 = 動き.at(-1);
  if (直前?.変 && 直前.turn === state.turnNumber && at - 直前.at < 60) 直前.変.push(...変);
  else 動き.push({ at, turn: state.turnNumber, 変 });
});

/** 盤に変化を当てる。動いた物は列の後ろへ（重なりは列の順で決まる） */
export function applyChanges(tokens, 変) {
  const 表 = new Map(tokens.map((t) => [t.id, t]));
  for (const [id, t] of 変) {
    表.delete(id);
    if (t) 表.set(id, t);
  }
  return [...表.values()];
}

// その場面で見せる手順。最大9手。それより前は、始まりの盤に当てておく。
function 再演の手順(場面) {
  if (!覚え || !場面.turn) return null;
  const 番の = 動き.map((x, i) => ({ x, i })).filter(({ x }) => x.turn === 場面.turn);
  const 錠 = ({ x }) => x.変?.some(([, t]) => t?.kind === "card" && t.location.zone === "lock" && t.location.side === SEAT_TO_SIDE[場面.seat]);
  let 頭, 尾;
  if (場面.kind === "gate") {
    const g = 番の.findIndex(({ x }) => x.門?.attacker === 場面.attacker && x.門.defender === 場面.defender);
    if (g < 0) return null;
    [頭, 尾] = [g - 4, g + 4];
  } else {
    尾 = 番の.findLastIndex(錠);
    if (尾 < 0) return null;
    頭 = Math.max(尾 - 8, 番の.findIndex(錠) - 2);
  }
  const 列 = 番の.slice(Math.max(0, 頭), 尾 + 1);
  let tokens = 覚え.始まり;
  for (let i = 0; i < 列[0].i; i++) if (動き[i].変) tokens = applyChanges(tokens, 動き[i].変);
  return { tokens, 手順: 列.map(({ x }) => x), 山場: 場面.kind === "last" };
}

// 盤の上で演じる部品（main.js が渡す）
let 舞台 = null;
export const registerReplayStage = (s) => { 舞台 = s; };
export const getReplayStage = () => 舞台;

export const exportMoments = () => ({ 回, 門 });
export function importMoments(r) {
  回 = r?.回 ?? [];
  門 = r?.門 ?? [];
}

// いまロックしている札（色の番号 → カードの番号）。数え方は locked-colors.js が唯一の正
function いまのロック() {
  const { tokens, activePlayers } = getState();
  const 出 = {};
  for (const 席 of activePlayers ?? []) {
    const 色 = lockedColorIndexes(席);
    const 札 = (出[席] = {});
    for (const t of tokens) {
      if (t.kind !== "card" || t.location?.zone !== "lock" || t.location.side !== SEAT_TO_SIDE[席]) continue;
      if (色.has(t.location.index)) 札[t.location.index] = t.cardId;
    }
  }
  return 出;
}

/** turn: 終わったターンの番号 */
export function noteTurnLocks(turn) {
  if (!(turn > 0)) return;
  const 前 = 回.findIndex((x) => x.turn === turn);
  if (前 >= 0) 回.splice(前, 1);
  回.push({ turn, locks: いまのロック() });
}

export function noteGateBreak(attacker, defender) {
  const turn = getState().turnNumber ?? null;
  門.push({ turn, attacker, defender });
  動き.push({ at: performance.now(), turn, 門: { attacker, defender } });
}

/**
 * 対局が決まった後に呼ぶ。出す順（時間の順）に並べた場面を返す。最後は必ず勝った人。場面が1つも無ければ空。
 * 場面: { kind: "gate", turn, attacker, defender } / { kind: "gain", turn, seat, cards } / { kind: "last", turn, seat, cards } / { kind: "finale", seat, sevenColors }
 */
export function buildMoments(勝者) {
  if (!勝者) return [];
  const 終わり = いまのロック();
  const 最後の番 = getState().turnNumber ?? null;
  const 姿 = [...回.filter((x) => x.turn !== 最後の番), { turn: 最後の番, locks: 終わり }];
  const 増えた = [];
  for (let i = 1; i < 姿.length; i++) {
    const 前 = 姿[i - 1].locks[勝者] ?? {};
    const 後 = 姿[i].locks[勝者] ?? {};
    const 札 = Object.keys(後).filter((c) => !(c in 前)).map((c) => ({ color: COLORS[c], cardId: 後[c] }));
    if (札.length) 増えた.push({ turn: 姿[i].turn, cards: 札 });
  }
  const 七色 = Object.keys(終わり[勝者] ?? {}).length === COLORS.length;
  const 場面 = [];
  // 門を破った場面。勝った人の物を優先し、その中でいちばん後の1つ
  const 破った = 門.filter((x) => x.attacker === 勝者).at(-1) ?? 門.at(-1);
  if (破った) 場面.push({ kind: "gate", ...破った });
  // 最後の1色（7色で勝った時だけ）
  const 最後 = 七色 && 増えた.at(-1)?.turn === 最後の番 ? 増えた.pop() : null;
  // 1ターンで2色以上増やした場面。いちばん多く増えた、いちばん後の1つ
  const 最多 = 増えた.reduce((a, b) => (b.cards.length >= Math.max(2, a?.cards.length ?? 0) ? b : a), null);
  if (最多) 場面.push({ kind: "gain", seat: 勝者, ...最多 });
  場面.sort((a, b) => (a.turn ?? 0) - (b.turn ?? 0));
  if (最後) 場面.push({ kind: "last", seat: 勝者, ...最後 });
  if (!場面.length) return [];
  for (const s of 場面) s.replay = 再演の手順(s);
  場面.push({ kind: "finale", seat: 勝者, sevenColors: 七色 });
  return 場面;
}
