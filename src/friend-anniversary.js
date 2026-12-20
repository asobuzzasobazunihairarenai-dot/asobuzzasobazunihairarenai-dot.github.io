// ============================================================================
// 記念日の計算（続き1120）
//
// ユーザー要望（2026-12-20）:
//   「**フレンドにセブン登録記念日を告知するようにしたい。もうすぐで◯◯さんが
//     セブンをやり始めた記念日です。的な！あともうすぐであなたとフレンドになって
//     ◯ヶ月ですとか！**」→「**記念日のお知らせは両方いこう！**」
//
// 🔴 **この file は画面に1ミリも触らない。** 日付の計算だけを持つ。
//   そうすると、台（tools/check-anniversary.mjs）が**ブラウザ無しで全部の境目を試せる**。
//   画面に出す所は friends-ui.js、文面は ui-text.js。
//
// 決まりごと（ユーザー判断待ちではなく、ここで決めてコメントに残す）:
//   ・**先に知らせる**（「もうすぐ」なので）。当日まで出し、**過ぎたら出さない**。
//     過ぎた記念日を「おめでとう」と出すと、見逃した側に気まずさが残る。
//   ・フレンド記念日は **1〜11ヶ月は月ごと**、**1年からは年ごと**。
//     ずっと月で数えると「37ヶ月」のような読みにくい数になる。
//   ・登録記念日は **年ごとだけ**（毎月「始めて5ヶ月」と出るのはうるさい）。
//   ・**0ヶ月・0年は出さない**（k は 1 から）。
//   ⚠ 月末の繰り上がりは**丸める**（1/31 の1ヶ月後は 2/28 or 2/29）。
//     丸めないと 3/3 になり、2月に記念日が1日も無い人が出る。
// ============================================================================

/** 何日前から知らせるか。 */
export const 知らせる日数 = 7;

const 一日 = 86400000;

/** 時刻を落として「その日」にする（記念日は時刻ではなく日付の話なので）。 */
function 日付だけ(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * k ヶ月後。月末は丸める（1/31 + 1ヶ月 = 2/28）。
 */
export function 月を足す(d, k) {
  const 頭 = new Date(d.getFullYear(), d.getMonth() + k, 1);
  const 末 = new Date(頭.getFullYear(), 頭.getMonth() + 1, 0).getDate();
  return new Date(頭.getFullYear(), 頭.getMonth(), Math.min(d.getDate(), 末));
}

/**
 * いちばん近い「これから来る」記念日を探す。
 * @returns {{数:number, あと:number}|null}  あと=0 はその日。窓の外なら null。
 */
function 探す(始まり, いま, 候補, 上限) {
  const s = new Date(始まり);
  if (!Number.isFinite(s.getTime())) return null;
  const 起点 = 日付だけ(s);
  const 今日 = 日付だけ(new Date(いま));
  for (let k = 1; k <= 上限; k++) {
    const c = 候補(起点, k);
    const あと = Math.round((c.getTime() - 今日.getTime()) / 一日);
    if (あと < 0) continue; // もう過ぎている
    if (あと > 知らせる日数) return null; // いちばん近いものがまだ先＝今は知らせない
    return { 数: k, あと };
  }
  return null;
}

/**
 * セヴンを始めた記念日（年ごと）。
 * @param {string|number|Date} 登録日
 * @param {number|Date} いま
 */
export function 登録記念日(登録日, いま) {
  if (!登録日) return null;
  const r = 探す(登録日, いま, (s, k) => 月を足す(s, k * 12), 50);
  return r ? { 種類: "joined", 単位: "year", ...r } : null;
}

/**
 * フレンドになった記念日（1〜11ヶ月は月ごと・1年からは年ごと）。
 */
export function フレンド記念日(なった日, いま) {
  if (!なった日) return null;
  const m = 探す(なった日, いま, (s, k) => 月を足す(s, k), 11);
  if (m) return { 種類: "friends", 単位: "month", ...m };
  const y = 探す(なった日, いま, (s, k) => 月を足す(s, k * 12), 50);
  return y ? { 種類: "friends", 単位: "year", ...y } : null;
}

/**
 * 相手1人ぶんの、いま知らせるべき記念日。
 * 両方が窓に入っていたら**近い方**を1つだけ返す（2行出すとうるさい）。
 * 同じ日なら**登録記念日**を優先する（そちらの方が珍しい）。
 * @param {{joinedAt?:string|null, createdAt?:string|null}} 相手
 */
export function 近い記念日(相手, いま = Date.now()) {
  if (!相手) return null;
  const a = 登録記念日(相手.joinedAt, いま);
  const b = フレンド記念日(相手.createdAt, いま);
  if (a && b) return b.あと < a.あと ? b : a;
  return a || b;
}
