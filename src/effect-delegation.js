// 「いまこの効果の処理を、誰に委ねているか」を、どのモジュールからも参照できるようにするだけの
// 葉モジュール（import を一切持たないので循環importの心配が無い。anim-gate.js /
// celebration-state.js と同じ作り）。
//
// ユーザー報告（2026-10-25）「スラム上がりの役人の到達効果で相手に捨てさせてる時に、右下の
// 『自分のターンです』が優先権は○○です的な表示になってなかった」。
//
// 🔴 **なぜ「優先権」では足りなかったか**: main.js の `delegateToPlayerForEffect` は、委任中だけ
// 優先権をその席へ移している（ユーザー要望で入れたもの）。ところが `transferPriorityTo()` は
// **その対局でまだ一度も優先権が初期化されていない（＝ターンタイマーがOFF）と何もしない**。
// タイマーは既定でOFFなので、**普通の対局では優先権が終始 null ＝ この移譲が丸ごと無効**で、
// 右下の表示も「自分のターンです」のままだった（報告時もタイマーOFFだったとユーザー確認済み）。
//
// ⚠ **優先権の方を初期化する手（`initializeIfUnset: true`）は採らなかった。** 接触の解決では
// #61 でそれをやっているが、あれを全員効果にも広げると**その対局の以後ずっと優先権が存在する**
// ことになり、`nextTurn()` を呼ぶ経路のどれか1つでも同期を忘れていると**右下が嘘をつき続ける**
// （`NEXT_TURN` は priorityPlayer を触らないので、`transferPriorityToNextTurnPlayer` の呼び忘れが
// そのまま表に出る）。**見せたいのは表示だけ**なので、ゲームの状態には一切触らない形にした。
//
// 【安全側の作り】`release()` の呼び忘れで表示が永久に残らないよう、**古くなった記録は自動で
// 無視する**（下記 STALE_MS。タイマーを持たず、見る時に判定するだけ）。委任の返事待ちは
// main.js 側で90秒まで待つので、それより十分長くとる。

const STALE_MS = 150000; // 2分半。90秒の返事待ちより長く、かつ「永久に残る」ことはない長さ

// 入れ子になり得る（効果の解決中にさらに別の委任が起きる）ので、積んで持つ。
let stack = [];
let changeHandlers = new Set();

function notifyChange() {
  for (const fn of changeHandlers) {
    try {
      fn();
    } catch (err) {
      // 表示の更新に失敗しても、効果の解決は止めない。
      console.error("effect delegation change handler failed", err);
    }
  }
}

// 表示を持っている側（phase-automation.js）が登録する。委任の始まり／終わりで呼ばれる。
// 🔴 これが無いと、委任の間に render() が走らない経路（ローカルのCPU戦など）で
// 右下の表示が更新されない＝直したのに出ない、になる。
export function onEffectDelegationChange(fn) {
  if (typeof fn !== "function") return () => {};
  changeHandlers.add(fn);
  return () => changeHandlers.delete(fn);
}

// 委任の始まり。返ってきた関数を**必ず finally で呼ぶ**。
export function beginEffectDelegation(player, taskType) {
  const entry = { player, taskType, at: Date.now() };
  stack.push(entry);
  notifyChange();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const i = stack.indexOf(entry);
    if (i >= 0) stack.splice(i, 1);
    notifyChange();
  };
}

// いま委任している相手（入れ子なら一番内側）。古い記録は無視する。
export function getEffectDelegationTarget() {
  const now = Date.now();
  for (let i = stack.length - 1; i >= 0; i--) {
    if (now - stack[i].at <= STALE_MS) return stack[i].player;
  }
  return null;
}

// 🔴【続き830】**ここから下は表示専用。** ユーザー要望「『全員』を対象にした効果
//   （合同建設など）で、今誰が優先権を持って選んだりプレイしているかを全員にわかるように
//   したいです。じゃないと『え？今何の時間？？』って感じになります」。
//
//   ⚠ 上の `getEffectDelegationTarget()` には**足さない**。あれは
//     「いま委任の最中か」で**処理の流れを変えている**所（続き811 の到達の門・
//     続き806 の掃除役）が見ているので、**他人の端末の話を混ぜてはいけない**。
//   ⚠ オンラインでは、効果を回している本人の端末にしか委任の記録が無い。
//     第三者の画面にも出すために、合図（arrival_delegate_request）を受けた時に
//     main.js がここへ書き込む。**古くなったら自動で消える**のは上と同じ考え方。
let 遠くの委任 = null; // { player, requestId, at }
export function noteRemoteDelegation(player, requestId) {
  遠くの委任 = { player, requestId, at: Date.now() };
  notifyChange();
}
export function clearRemoteDelegation(requestId) {
  if (!遠くの委任) return;
  // 別の委任の返事なら触らない（入れ子・連続した委任で、出たばかりの表示を消さない）。
  if (requestId != null && 遠くの委任.requestId !== requestId) return;
  遠くの委任 = null;
  notifyChange();
}
// 【#1098・続き1192】相手が割り込みを考えている／使っている間の「待ち」。
//   オンラインでは割り込みの窓は本人の画面にしか出ないので、番の人は知らずに先へ進めていた。
//   ⚠ 本人が数秒おきに送り直す。途切れたら待ちは自然に解ける（通信が切れても止まり続けない）。
const HOLD_STALE_MS = 13000;
let 割り込みの待ち = null; // { player, at }
export function noteInterruptHold(player) {
  const 新しい = getInterruptHoldPlayer() !== player;
  割り込みの待ち = { player, at: Date.now() };
  if (新しい) notifyChange();
}
export function clearInterruptHold(player) {
  if (割り込みの待ち?.player !== player) return;
  割り込みの待ち = null;
  notifyChange();
}
export function getInterruptHoldPlayer() {
  return 割り込みの待ち && Date.now() - 割り込みの待ち.at <= HOLD_STALE_MS ? 割り込みの待ち.player : null;
}

// いま「誰かの選択を待っている」なら、その人の席。表示だけに使う。
export function getWaitingOnPlayer() {
  const 手元 = getEffectDelegationTarget();
  if (手元) return 手元;
  if (遠くの委任 && Date.now() - 遠くの委任.at <= STALE_MS) return 遠くの委任.player;
  return getInterruptHoldPlayer();
}

// 何の処理を委ねているか（記録・診断用）。表示には使っていない。
export function getEffectDelegationTaskType() {
  const now = Date.now();
  for (let i = stack.length - 1; i >= 0; i--) {
    if (now - stack[i].at <= STALE_MS) return stack[i].taskType;
  }
  return null;
}
