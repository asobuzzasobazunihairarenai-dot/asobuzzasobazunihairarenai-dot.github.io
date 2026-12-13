// 「どの色をロックしているか」の数え方だけを持つ葉（続き1083）。
//
// 🔴🔴 **ここが唯一の正。** 除外しなければならないものが3つあり、どれも実際に取り違えた:
//   ① **無色（白・黒）**: ロックエリアに「置く」ことはできてもルール上「ロック」したことには
//      ならない（docs/cards.md「『置く』は『ロック』していることにはならない」）。
//   ② **placed の印（ノワール・本気エイドス）**: 「置いている」間はまだ正式にロックしていない
//      （ユーザー要望#108）。
//   ③ **にじいろの呪いが座っている色**: 呪いの枠へは「ロックの代わりに1枚置く」ので、
//      2枚そろうまでロックにならない（続き1081・ユーザー判断）。
//
// 🔴 **この数え方を自分で書き写さない。** 実際に:
//   ・続き1059 … 候補の判定が ① を落としていた
//   ・続き1063 … 対戦結果のモーダルが写しを持っていて ② を落とし、同じ画面の中で数が食い違った
//   ・続き1083 … **CPU の値踏み（cpu-brain.js）が4か所とも写しを持っていた**
//      （`neededColors` は**スロットの位置の色**で数えていたので ①②③ の全部を落としていた）
//   ⇒ victory.js の中に在ったものをこの葉へ移し、victory.js は再 export するだけにした
//     （cpu-brain から victory.js は import できない——あちらは online.js・音・モーダル一式を
//      引くので、値踏みのためだけに持ち込むには重すぎる。続き1080 の card-color-match.js と同じ手）。
//
// ⚠ import は state / board-layout / cards-data / lock-guard-cost だけ（＝葉のまま保つ）。

import { getState } from "./state.js";
import { SEAT_TO_SIDE, COLORS } from "./board-layout.js";
import { getCardDefinition } from "./cards-data.js";
import { rainbowCurseSlotIndexes } from "./lock-guard-cost.js";

// ① 無色（白・黒）。虹（なないろの欠片, color:"rainbow"）は正式なロックなので数える。
export function isColorlessLockCard(cardId) {
  const color = getCardDefinition(cardId)?.color;
  return color === "white" || color === "black";
}

// そのプレイヤーのロックエリアで、実際にロックされている色スロットの集合（index の Set）。
export function lockedColorIndexes(player) {
  const side = SEAT_TO_SIDE[player];
  const 呪いの色 = rainbowCurseSlotIndexes(player);
  return new Set(
    getState()
      .tokens.filter((t) => 正式にロックされた札(t, side, 呪いの色))
      .map((t) => t.location.index)
  );
}

// 除外の条件は1か所だけ（色数と枚数で食い違わせない＝元からそう書いてあった約束）。
function 正式にロックされた札(t, side, 呪いの色) {
  return (
    t.kind === "card" &&
    t.location.zone === "lock" &&
    t.location.side === side &&
    !isColorlessLockCard(t.cardId) && // ①
    !t.placed && // ②
    !呪いの色.has(t.location.index) // ③
  );
}

export function getLockedCount(player) {
  return lockedColorIndexes(player).size;
}

// その色スロットが「まだ埋まっている」か（7色勝利の数え方と同じ条件・#616）。
export function isColorSlotStillFilled(player, index) {
  return lockedColorIndexes(player).has(index);
}

// 「１番多く／少なくロックしている」判定用の**枚数**（#170。同じ色に2枚重ねたら2枚と数える）。
export function getLockedCardCount(player) {
  const side = SEAT_TO_SIDE[player];
  const 呪いの色 = rainbowCurseSlotIndexes(player);
  return getState().tokens.filter((t) => 正式にロックされた札(t, side, 呪いの色)).length;
}

// 🔴【続き1083】まだロックしていない色の集合（色の値の Set）。CPU の値踏みが
//   「要る色」を見るのに使う。**ここを通さないと、呪いの枠に1枚置いただけの色を
//   「もう要らない」と見て、2枚目を集めなくなる。**
export function getNeededColors(player) {
  const locked = lockedColorIndexes(player);
  return new Set(COLORS.filter((c, i) => !locked.has(i)));
}
