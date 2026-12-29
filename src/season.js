// 【続き1236】季節の催し。いまは「お正月」（1月1日〜7日）だけ。何も import しない葉。
//
// ・ホームの景色が初日の出になり、右の空に「謹賀新年」と出る（home-cubes.js / background.js）
// ・対戦の1〜2周目の「朝」が、初日の出の光になる（background.js）
// 日付は遊ぶ人の端末の日付で決める。毎年そのまま出る。押すものも、待たせるものも無い。
//
// 見え方を前もって確かめる時は、URL に ?season=newyear を付けて開く（閉じれば元に戻る）。
const 試す = (() => {
  try {
    return new URLSearchParams(location.search).get("season");
  } catch (err) {
    return null;
  }
})();

export function isNewYear(now = new Date()) {
  if (試す) return 試す === "newyear";
  return now.getMonth() === 0 && now.getDate() <= 7;
}
