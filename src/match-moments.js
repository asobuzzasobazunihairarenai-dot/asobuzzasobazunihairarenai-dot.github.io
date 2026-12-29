// 【続き1215】対局の名場面（ユーザー承認の見本6）の「記録」と「選び方」。画面は出さない（出すのは match-film.js）。
//
// 🔴 **数えたことだけを場面にする。** 「流れを変えた1枚」のような、記録から決められない言い方はしない。
// 🔴 対局中にすることは、ターンの終わりに1回だけロックの札の番号を控えるのと、門が破れた時の1行だけ。
//   絵は一切持たない（端末のメモリを増やさないため）。
// ⚠ 途中で読み直した端末では、それより前の記録が無い。場面が足りない時は「見る」ボタンごと出さない。
import { getState } from "./state.js";
import { SEAT_TO_SIDE, COLORS } from "./board-layout.js";
import { lockedColorIndexes } from "./locked-colors.js";

let 回 = []; // { turn, locks: { 席: { 色の番号: カードの番号 } } } … そのターンが終わった時の姿
let 門 = []; // { turn, attacker, defender }

export function resetMoments() {
  回 = [];
  門 = [];
}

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
  門.push({ turn: getState().turnNumber ?? null, attacker, defender });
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
  場面.push({ kind: "finale", seat: 勝者, sevenColors: 七色 });
  return 場面;
}
