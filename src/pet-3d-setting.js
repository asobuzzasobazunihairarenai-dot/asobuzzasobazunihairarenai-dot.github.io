// 「盤面のペットを立体で描く」かどうかの設定だけを持つ、依存の無い極小モジュール
// （board-3d-setting.js とまったく同じ作法）。
//
// 🔴 なぜ pet-3d.js から分けるのか: pet-3d.js は three.js（700KB弱）を静的 import して
//   いる。設定を読むだけのために options-menu.js からそれを import すると、**オプションを
//   開いただけで three.js まで読み込む**ことになる。設定値だけをここに置き、実際の描画は
//   切り替えた時に動的 import する。
//
// この設定は**アカウントに同期しない**（端末の性能に依る設定なので、WebGL描画のON/OFFや
// 2D表示と同じ扱い）。
//
// 【続き1114】既定はOFF。立体ペットはまだ試作で、重さを実機で確かめていないため。

const KEY = "so7-pet-3d";

export function isPet3dEnabledSetting() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch (err) {
    return false;
  }
}

export function setPet3dEnabledSetting(on) {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch (err) {
    /* 保存できなくてもそのセッションでは効く */
  }
}
