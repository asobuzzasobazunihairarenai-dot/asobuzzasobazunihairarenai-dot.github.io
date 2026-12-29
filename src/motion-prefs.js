// パフォーマンス改善用の「アニメーションを減らす」設定。統合グラフィックスのPC等で
// 動作が重い場合に、プレイヤー自身の判断で個別にオン/オフできるようにする。純粋に
// クライアントローカルな描画設定のため（サーバーへは一切送らない）、1人がオンにしても
// 相手プレイヤーの画面には影響しない。src/lock-color.jsと同じ「モジュール変数＋
// getter/setter」パターン。ページ再読み込みでデフォルト（全てオフ＝今まで通り）に戻る、
// 他の基本設定トグルと同じ扱い（永続化しない）。← これは昔の話（下の【続き1231】を見る）

// 【続き1231】3つとも**この端末**に覚える。端末の速さの話なので、アカウントの値（online.js）は、この端末で
//   一度も選んでいない時だけ使う（スマホで軽くすると PC まで軽くなっていた）。

import { isDeviceLight, onDeviceLightChange } from "./device-light.js"; // 何も import しない葉

const HERE_KEY = "so7-motion-here";
let flightDisabled = false;
let arrivalEffectDisabled = false;
let continuousGlowDisabled = false;
let here = false;
try {
  const v = JSON.parse(localStorage.getItem(HERE_KEY) || "null");
  if (v) {
    here = true;
    [flightDisabled, arrivalEffectDisabled, continuousGlowDisabled] = [!!v.flight, !!v.arrival, !!v.glow];
  }
} catch {
  /* 読めなければ既定のまま */
}
/** この端末で、演出の重さを選んだことがあるか。 */
export const hasMotionChoiceHere = () => here;
/** いまの3つを、この端末で選んだ値として覚える（オプションで変えた時に呼ぶ）。 */
export function rememberMotionHere() {
  here = true;
  try {
    localStorage.setItem(HERE_KEY, JSON.stringify({ flight: flightDisabled, arrival: arrivalEffectDisabled, glow: continuousGlowDisabled }));
  } catch {
    /* 覚えられなくても、いまは効く */
  }
}
/** 光り続ける CSS の演出を止める印。設定か「重い演出だけ減らす」のどちらかが入っていれば付く。 */
export function applyReduceGlow() {
  document.body?.classList.toggle("reduce-glow", isContinuousGlowDisabled());
}
onDeviceLightChange(applyReduceGlow);
applyReduceGlow();

// 移動アニメーション（駒・カードの飛翔、ghost-flight.jsのflyGhost経由の全て）。
export function isFlightAnimationDisabled() {
  return flightDisabled;
}
export function setFlightAnimationDisabled(v) {
  flightDisabled = v;
}

// 到達・ロック演出（光の柱・光の輪・ロック画像の拡大フェードアウトなど、一時的な演出）。
export function isArrivalEffectDisabled() {
  return arrivalEffectDisabled;
}
export function setArrivalEffectDisabled(v) {
  arrivalEffectDisabled = v;
}

// 常時光る演出（手番の駒/ロックエリア/名前ラベル/アバターのパルス、ロック中カードの
// 周回演出など、ゲーム中ずっと動き続けるCSSアニメーション）。
// 【続き1231】「重い演出だけ減らす」（device-light.js）の間も止める。オプションのチェックに出すのは下の方。
export function isContinuousGlowDisabled() {
  return continuousGlowDisabled || isDeviceLight();
}
export function getContinuousGlowSetting() {
  return continuousGlowDisabled;
}
export function setContinuousGlowDisabled(v) {
  continuousGlowDisabled = v;
}

// ユーザー要望「相手の基本時間のカウントダウンを表示/非表示できるようにしてほしい。
// デフォルトは非表示で」（src/turn-timer.jsのupdateBaseClock参照）。自分自身の
// カウントダウンは常に表示するので対象外——これは「相手の分」だけを見るかどうかの
// 設定。画面中央の砂時計ロープ（延長時間、turn-timer.jsのupdateRope）は元々誰の分でも
// 常時表示のままで、この設定の対象外。
// 🔴【#806・続き825】**既定を「出す」に変えた**（ユーザー判断 2026-11-23。
//   報告「相手のタイマーの進みが見えない」）。上の「デフォルトは非表示で」は
//   2026-09 の指示で、**今回それが更新された**——消さずに残してあるのは、
//   次に読む人が「昔はこうだった」と分かるようにするため。
//   ⚠ 出し分けの設定（⚙オプション「相手の持ち時間も表示する」）はそのまま残る。
//   ⚠ 色だけで見分けさせない。誰の分かは turn-timer.js が**名前**でも出す。
let opponentBaseTimerVisible = true;
export function isOpponentBaseTimerVisible() {
  return opponentBaseTimerVisible;
}
export function setOpponentBaseTimerVisible(v) {
  opponentBaseTimerVisible = v;
}
