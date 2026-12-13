// 烙印・呪いが塞いでいる色スロットへ「ロックしてよいか」の関所（コストの判定）だけを持つ葉。
//
// 🔴🔴【続き1079】**なぜ葉に切り出したか**: この判定は元々 phase-automation.js の中にしか無く、
//   **ロックフェイズの道だけ**が通っていた。効果のロック（カウンターロック・セレナーデ・
//   貴族の特権・桃のジュエル＝card-effect-engine.js）には関所が無かったので、続き1058 では
//   烙印・呪いのスロットを**候補から丸ごと外して**抜け道を塞いだ＝「**ロックフェイズなら
//   ロックできるのに、効果では一生ロックできない色**」が残っていた（続き1058 の宿題）。
//   ⇒ 関所をここへ移し、**ロックフェイズと効果のロックが同じものを通る**形にした。
//   ⚠ card-effect-engine.js から phase-automation.js は import できない
//     （phase-automation → card-effect-engine の向きが既に在る＝**循環する**）。
//     だから「判断だけを持つ葉」にする（graphics-preset.js / play-time.js と同じ流儀）。
//   ⚠ この葉は state.js / board-layout.js / card-color-match.js しか import しない
//     （続き1080 で、色の突き合わせを card-color-match.js へ任せた）。
//
// 関所の中身（カードの印字そのもの）:
//   **誘惑の黒の烙印** ★「これの置かれた色のロックエリアにロックしたなら、あなたの手札を
//     ２枚捨て、これを任意のマスに裏向きで置く。」
//     ⇒ #434 のユーザー裁定＝**2枚払えないなら、その色へはロックできない**
//       （総合ルール 607.4。善処の原則 114.4 は**コストの支払いには適用しない**）。
//   **にじいろの呪い** ★「これの置かれたロックエリアへのロックには、同色のカードが
//     ２枚以上必要になる（ロックフェイズに置けるのは１ターンに１枚のみ）。」
//     ⇒ ロックする札の**ほかに**同じ色が手札に1枚以上（続き789）。
//       ⚠ 印字は「必要になる」＝**条件**。捨てないので2枚目は手札に残る。
import { getState } from "./state.js";
import { COLORS, SEAT_TO_SIDE } from "./board-layout.js";
import { cardMatchesColor } from "./card-color-match.js";

// 関所を持つ札。🔴 ここに足す時は、関所の中身（下の2つの条件）も必ず対にして足すこと。
export const LOCK_GUARD_CARD_IDS = ["black-contract-brand", "0th-black-rainbow-curse"];
export function isLockGuardCard(cardId) {
  return LOCK_GUARD_CARD_IDS.includes(cardId);
}

// その色スロットに並んでいる札（自分のロックエリア）。
function slotOccupants(player, color) {
  const colorIndex = COLORS.indexOf(color);
  if (colorIndex === -1) return [];
  const side = SEAT_TO_SIDE[player];
  return getState().tokens.filter(
    (t) => t.kind === "card" && t.location.zone === "lock" && t.location.side === side && t.location.index === colorIndex
  );
}

export function hasContractBrandInSlot(player, color) {
  return slotOccupants(player, color).some((t) => t.cardId === "black-contract-brand");
}
export function hasRainbowCurseInSlot(player, color) {
  return slotOccupants(player, color).some((t) => t.cardId === "0th-black-rainbow-curse");
}

// 🔴【続き1079】`ignoreTokenIds`: 「この札たちはもう手札に無いもの」として数える。
//   **効果のロックには、ロックそのものより先に払う追色コストがある**（セレナーデ＝追色1）。
//   コストで手札が減ると烙印の「余分に2枚」が払えなくなるので、**発動を宣言してよいか**を
//   見る時は、コストで捨てる札を外して数える必要がある（＝#584 と同じ家族の事故を防ぐ）。
//   ⚠ 既定は空＝ロックフェイズ（コスト無し）の道は今までとまったく同じ。
const 外す = (ids) => (ids && typeof ids.has === "function" ? ids : null);

// 烙印のコスト: ロックする札そのもの（excludeTokenId）は数えない＝「**余分に**2枚」。
export function canPayContractBrandLockCost(player, excludeTokenId, ignoreTokenIds) {
  const 無視 = 外す(ignoreTokenIds);
  const spare = getState().tokens.filter(
    (t) =>
      t.kind === "card" &&
      t.location.zone === "hand" &&
      t.location.player === player &&
      t.id !== excludeTokenId &&
      !(無視 && 無視.has(t.id))
  ).length;
  return spare >= 2;
}

// 🔴🔴【続き1081・ユーザー判断 2026-12-13】**呪いは「コスト」ではなく「2枚置く」だった。**
//   ユーザーの説明:「ロックフェイズの1枚ロックの代わりに呪いの上にカードを1枚**置く**
//   イメージで、別のターンで2枚目を**置く**と今まで置いたその2枚はロックされる」。
//   ⇒ **手札に同色をもう1枚持っている必要は無い**（続き1079/1080 はその読み方だった）。
//     下の `hasAnotherCardOfColor` は**もう関所からは呼ばない**。消さずに残すのは、
//     「同色がもう1枚あるか」を見たい所が後で出た時にまた書き写されないため。
// （以下、続き1080 の覚え書き）なないろの欠片は同色として数える。判定は
//   `card-color-match.js` の `cardMatchesColor` に任せる（書き写すと欠片の例外が
//   片方だけ欠ける＝#878・続き895 で3か所破れた形）。
export function hasAnotherCardOfColor(player, color, excludeTokenId, ignoreTokenIds) {
  const 無視 = 外す(ignoreTokenIds);
  return getState().tokens.some(
    (t) =>
      t.kind === "card" &&
      t.location.zone === "hand" &&
      t.location.player === player &&
      t.id !== excludeTokenId &&
      !(無視 && 無視.has(t.id)) &&
      cardMatchesColor(t.cardId, color)
  );
}

// 🔴🔴【続き1081】**呪いの枠は「2枚置かれるまで開いている」。**
//   1枚目は「置いただけ」（七色勝利の数に入らない＝victory.js が呪いの居る色を外す）。
//   2枚目が置かれた時にその2枚がロックされ、呪いは盤面へ裏向きで動く（main.js）。
//   ⚠ **数えるのは関所札でない札**（呪い自身・万一混ざっている烙印は数に入れない）。
export const RAINBOW_CURSE_NEEDED = 2;
// 🔴 七色勝利の数え方（victory.js）が使う: 呪いが座っている色は、何枚置いてあっても
//   **まだロックされていない**（2枚目が置かれた瞬間に呪いが外れ、そこで初めて数に入る）。
export function rainbowCurseSlotIndexes(player) {
  const side = SEAT_TO_SIDE[player];
  return new Set(
    getState()
      .tokens.filter(
        (t) => t.kind === "card" && t.cardId === "0th-black-rainbow-curse" && t.location.zone === "lock" && t.location.side === side
      )
      .map((t) => t.location.index)
  );
}
export function countPlacedOnRainbowCurse(player, color) {
  return slotOccupants(player, color).filter((t) => !isLockGuardCard(t.cardId)).length;
}
export function isRainbowCurseSlotOpen(player, color) {
  if (!hasRainbowCurseInSlot(player, color)) return false;
  return countPlacedOnRainbowCurse(player, color) < RAINBOW_CURSE_NEEDED;
}

// 烙印だけ／呪いだけがその色を塞いでいるか。塞がれたままだと**永久にロックできない詰み**に
// なるので、関所を払えるならそこへロックできる（続き789 の但し書きと同じ）。
export function isSlotOccupiedOnlyByContractBrand(player, color) {
  const 並ぶ = slotOccupants(player, color);
  return 並ぶ.length > 0 && 並ぶ.every((t) => t.cardId === "black-contract-brand");
}
export function isSlotOccupiedOnlyByRainbowCurse(player, color) {
  const 並ぶ = slotOccupants(player, color);
  return 並ぶ.length > 0 && 並ぶ.every((t) => t.cardId === "0th-black-rainbow-curse");
}
// 🔴 ロックフェイズは「烙印だけ」か「呪いだけ」を別々に見ている（＝**混ざっていたら不可**）。
//   その形をそのまま残す——混在（本気エイドスの烙印2枚＋呪い等）で何が正しいかはルールの話で、
//   いま決める話ではない。両方の道がこの1つを通るので、食い違いは起きない。
// 🔴【続き1081】呪いの側は `isSlotOccupiedOnlyByRainbowCurse`（＝呪いしか無い）ではなく
//   `isRainbowCurseSlotOpen`（＝まだ2枚置かれていない）を見る。1枚置いた後もそこへ
//   置けなければ、2枚目を置く道が無くなるため。
export function isSlotOccupiedOnlyByLockGuards(player, color) {
  return isSlotOccupiedOnlyByContractBrand(player, color) || isRainbowCurseSlotOpen(player, color);
}

// 🔴 関所の入口。その色へ excludeTokenId の札をロックするのに**払えないコスト**があるなら、
//   その理由（文言キーを選ぶのに使う印）を返す。払えるなら null。
//   ⚠ 「その色は既に本当のロックで埋まっている」はここでは見ない（呼ぶ側の仕事）。
export function getLockGuardBlockReason(player, color, excludeTokenId, ignoreTokenIds) {
  if (!color) return null;
  if (hasContractBrandInSlot(player, color) && !canPayContractBrandLockCost(player, excludeTokenId, ignoreTokenIds))
    return "contract-brand-cost";
  // 🔴【続き1081】**呪いには払うものが無い**（1枚置くだけ。2枚目でロックが成立する）ので、
  //   ここで止めない。止めていたのは続き1079/1080 の読み方（手札に同色がもう1枚要る）。
  //   ⚠ 文言 "rainbow-curse-need-two" は**もう返さない**（main.js の受け口は残してある）。
  return null;
}
