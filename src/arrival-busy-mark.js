// 🔴【#892・続き909】**いま到達効果を処理している最中か**を、phase-automation へ伝えるための葉。
//
// 【なぜ要るか】報告「スキンティラの到達効果を処理してる最中に右下のスキップが出ていて
//   押せてしまった」。#227 で「カード効果の解決中はフェイズを進めるボタンを出さない」
//   という手当てを入れてあるが、あれが見ているのは
//     ・手札効果の処理中（handEffectBusy）
//     ・案内バー（#card-effect-picker-hint）が出ている
//     ・返事待ちの覆い（.so7-modal-backdrop）が出ている
//   の3つだけ。**到達効果の処理中そのもの**は入っていなかった。
//   スキンティラの到達は「相手全員に、黄のカードを捨ててもよいか聞く」ので、
//   相手が CPU だと案内バーも覆いも出ないまま数秒かかる——その間、押せてしまう。
//
// 【なぜ葉にするか】深さを数えているのは main.js（`arrivalEffectProcessingDepth`）だが、
//   phase-automation は main.js を import できない（輪になる）。
//   ⇒ **main.js が起動時に1回ここへ渡し、phase-automation はここに聞く。**
//   （`hand-phase-mark.js` / `setOnlineTransport` と同じ作法。値を写して同期させるのでは
//   なく聞きに行くので、古くならない。）
//
// ⚠ 渡されていない間は **false**（＝分からない）。分からない時に**隠さない**
//   ——テストの土台や起動しきっていない一瞬で、スキップが二度と出なくなるのを避ける。
// ⚠ import は1つも持たない（葉のまま保つ）。

let 聞く先 = null;

/** main.js が起動時に1回だけ渡す。 */
export function registerArrivalBusyProvider(fn) {
  聞く先 = typeof fn === "function" ? fn : null;
}

/**
 * いま到達効果の処理中か。
 * @returns {boolean} 分からない時は false（呼ぶ側は「隠さない」側に倒すこと）
 */
export function isArrivalBusyNow() {
  if (!聞く先) return false;
  try {
    return !!聞く先();
  } catch (e) {
    return false;
  }
}
