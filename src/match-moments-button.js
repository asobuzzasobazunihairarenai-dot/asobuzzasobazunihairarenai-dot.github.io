// 【続き1215】「名場面を見る」ボタン。対局の終わりの画面が2つ（1人用・CPU戦の終了パネル／オンラインの個人結果）在るので、
// ここ1つを両方から使う。見せる場面が無い時は null ＝ ボタンごと出さない。
// 画面（match-film.js）は押された時に初めて読む。押さない人には何も増えない。
import { buildMoments } from "./match-moments.js";
import { t } from "./ui-text.js";

export function buildMomentsButton(勝者, className) {
  let 場面 = [];
  try {
    場面 = buildMoments(勝者); // 盤が片づく前に、いまの姿で決めておく
  } catch (err) {
    console.warn("名場面を選べなかった", err); // 飾りなので、対局の終わりを止めない
  }
  if (場面.length < 2) return null;
  const b = document.createElement("button");
  b.type = "button";
  b.className = `${className} mf-open`;
  b.textContent = `▶ ${t("mf.button")}`;
  b.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (b.disabled) return;
    b.disabled = true;
    try {
      (await import("./match-film.js")).playMatchFilm(場面);
    } catch (err) {
      console.error("名場面を出せなかった", err);
    } finally {
      b.disabled = false;
    }
  });
  return b;
}
