// 【続き1231】この端末だけの「重い演出だけ減らす」。
//
// 減らすのは、描き続ける物・画面いっぱいの物だけ: ずっと光り続ける演出／まわりの景色の立体（同じ絵を敷く）／
// 盤面を描く細かさと光の計算／立体のペット（絵のペットになる）／勝利の長い場面（短い版になる）。
// カードが飛ぶ・到達やロックの短い演出は、そのまま残す。
// 🔴 端末の速さの話なので、アカウントには同期しない（スマホで軽くして PC まで軽くならないように）。
// ⚠ 葉。何も import しない（描く側がどこからでも読めるように）。
const KEY = "so7-device-light";
let on = false;
try {
  on = localStorage.getItem(KEY) === "1";
} catch {
  /* 読めなければ、ふつうに描く */
}
const 知らせる先 = new Set();

export function isDeviceLight() {
  return on;
}
export function setDeviceLight(v) {
  if (on === !!v) return;
  on = !!v;
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* 覚えられなくても、いまの対戦には効く */
  }
  for (const fn of 知らせる先) {
    try {
      fn(on);
    } catch (err) {
      console.error("device-light の反映に失敗", err);
    }
  }
}
export function onDeviceLightChange(fn) {
  知らせる先.add(fn);
}
