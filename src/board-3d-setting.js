// 「盤面をWebGLで描く」かどうかの設定だけを持つ、依存の無い極小モジュール
// （auto-phase-skip-setting.js / board-card-display.js と同じ作法）。
//
// なぜ board-3d.js から分けるのか: board-3d.js は three.js（700KB弱）を静的importしている。
// 設定を読むだけのために options-menu.js からそれをimportすると、オプションを開くだけで
// three.js まで読み込むことになる。設定値だけをここに置き、実際の描画モジュールは
// 「使う時に動的import」する形にしておく。
//
// この設定は**アカウントに同期しない**（端末の性能に依る設定なので、端末ごとに決まるのが
// 自然。2D表示と同じ考え方）。

import { isDeviceLight, onDeviceLightChange } from "./device-light.js"; // 何も import しない葉

const KEY = "so7-board-3d-enabled";

// 2026-09-05から既定ON。iPhone/iPadのチカチカ・強制終了がこの描画で解消したことを実機で
// 確認できたため（それ以前は管理者モードの試験機能だった）。
export function isBoard3dEnabled() {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch (err) {
    return true;
  }
}

export function setBoard3dEnabledSetting(on) {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch (err) {
    /* 保存できなくてもそのセッションでは効く */
  }
}

// --- 【試作 2026-09-29】盤面に光を当てる（材質を光の当たるものに変える） -----------------
// ユーザー要望: 別プロジェクト「∞:EVEN」の3D卓の質感がPVに近い、こちらもああしたい。
// 調べたところ**技術はまったく同じ**（どちらもブラウザの three.js）で、違いは2つだけだった:
//   ・∞:EVEN … MeshStandardMaterial / MeshPhysicalMaterial（光を受ける）＋ 光源3つ
//   ・こちら … MeshBasicMaterial（光を受けない）＋ 光源なし
// こちらが光を計算しないのは #348「iPhoneの画面が熱い」への対策。だから**既定はOFFのまま**、
// 管理者モードで切り替えて見比べられる試作として入れる（見た目はユーザーが目で、重さは実測で
// 判断する）。板はCSSの matrix3d をそのまま積んだ**本物の3D行列**で置かれているので
// （駒の5面がちゃんと立方体になっている）、光を当てれば上面と側面で陰影が分かれる。
// アカウントに同期しない（端末の性能に依る設定なので、WebGL描画のON/OFFと同じ扱い）。
const LIT_KEY = "so7-board-3d-lit";
// 【2026-10-08・ユーザー判断「派手な魅せ方はONにします」】**既定をONにした。**
// それまでは「保存が無ければOFF」だったので、10/17 のクラウドファンディング公開で
// 初めて触る人は光の無い素の盤面を見ることになっていた。
//
// **未設定（null）だけをONにする**のが肝——`=== "1"` のままだと既定を変えられないが、
// 単に反転させると**自分でOFFにした人のOFFまで無視してしまう**。明示的な "0" は尊重する。
//
// ⚠ 光の計算をやめていた理由は #348「iPhoneの画面が熱い」。ユーザーが実機で見て判断した
// うえでONにしているが、**熱が気になるようなら管理者モードのスイッチで戻せる**
// （この関数の既定を false に戻すのは1行）。明るさの既定は 4（続き546 でユーザーが決めた値）。
/** 盤面を実際に光らせるか（「重い演出だけ減らす」の間は光らせない）。 */
export const isBoard3dLitNow = () => isBoard3dLit() && !isDeviceLight();
onDeviceLightChange(() => {
  litChangeHandler?.();
  invalidateBoard3d();
});
export function isBoard3dLit() {
  try {
    const v = localStorage.getItem(LIT_KEY);
    if (v === null) return true; // まだ一度も触っていない端末＝既定ON
    return v === "1";
  } catch (err) {
    return true; // localStorage が使えない端末でも既定どおり光らせる
  }
}
export function setBoard3dLit(on) {
  try {
    localStorage.setItem(LIT_KEY, on ? "1" : "0");
  } catch (err) {
    /* 保存できなくてもそのセッションでは効く */
  }
  try {
    litChangeHandler?.();
  } catch (err) {
    /* 切り替えの反映に失敗しても設定自体は変わっている */
  }
}
// board-3d.js 側が「材質を作り直す」ために登録する。描画が止まっている時は空のまま。
let litChangeHandler = null;
export function setBoard3dLitChangeHandler(fn) {
  litChangeHandler = typeof fn === "function" ? fn : null;
}

// --- 光の強さ・向き（管理者モードのつまみ 2026-09-29） -----------------------------------
// ユーザーが実機で見ながら回せるようにする。私が数字を当てずっぽうで決めるより確実で、
// このプロジェクトの既存の運用（管理者モードで調整→良い値をコードの既定へ反映）と同じ形。
// **材質の作り直しは要らない**（光の強さ・向きを変えるだけ）ので、`litChangeHandler` とは
// 別の軽い合図を持つ。
const LIGHT_KEY = "so7-board-3d-light";
export const BOARD3D_LIGHT_DEFAULT = {
  hemi: 4, // 全体の明るさ（空と地面からの柔らかい下地）。2026-09-29、ユーザーが実機で見て決めた値
  key: 1.55, // 主光源の強さ
  fill: 0.55, // 反対側からの補助光
  dirX: -0.45, // 主光源の左右の向き（−で左から、＋で右から）
  dirY: -1, // 主光源の高さ（CSSに合わせてY軸が反転しているので −が「上から」）
};
export function getBoard3dLight() {
  try {
    const raw = JSON.parse(localStorage.getItem(LIGHT_KEY) || "{}");
    const out = { ...BOARD3D_LIGHT_DEFAULT };
    for (const k of Object.keys(BOARD3D_LIGHT_DEFAULT)) {
      if (Number.isFinite(raw?.[k])) out[k] = raw[k];
    }
    return out;
  } catch (err) {
    return { ...BOARD3D_LIGHT_DEFAULT };
  }
}
export function setBoard3dLight(patch) {
  try {
    localStorage.setItem(LIGHT_KEY, JSON.stringify({ ...getBoard3dLight(), ...patch }));
  } catch (err) {
    /* 保存できなくてもそのセッションでは効く */
  }
  try {
    lightChangeHandler?.();
  } catch (err) {
    /* 反映に失敗しても値自体は変わっている */
  }
}
let lightChangeHandler = null;
export function setBoard3dLightChangeHandler(fn) {
  lightChangeHandler = typeof fn === "function" ? fn : null;
}

// --- 「盤面のDOMを描き直したので、WebGL側も作り直して」の合図 ---------------------------
// 【#297「移動で移動先に着地するとき一瞬駒が消えます」】盤面のWebGL描画は
// ①ゲーム状態が変わった時 ②500msごとの保険 の2つでしか作り直していなかった。ところが
// 駒の着地では「隠していた駒を戻すためだけの render()」が走る——状態は何も変わらないので
// ①では拾われず、②までの最大0.5秒、実物の駒は**箱はあるが絵が無い**状態になる。
// ゴーストは着地の2フレーム後に消えるので、その差が「一瞬消える」に見えていた。
// render() から毎回この合図を送れば、次のフレームで必ず描き直される。
// ここに置くのは board-3d.js が three.js を静的importしているため（main.js から直接
// importすると起動時に700KB弱を読み込むことになる）。実際の描画モジュールが動いている時だけ
// 中身が入り、止まっている時は何もしない空関数のまま。
let invalidator = null;
export function setBoard3dInvalidator(fn) {
  invalidator = typeof fn === "function" ? fn : null;
}
export function invalidateBoard3d() {
  try {
    invalidator?.();
  } catch (err) {
    /* 描画の作り直しの合図なので、失敗しても描画以外に影響はさせない */
  }
}

// --- 「今すぐ描き直して」（同じフレームのうちに） -----------------------------------------
// 【#301/#302】飛翔演出は、実物のカード・駒を `style.visibility` で直接隠したり見せたりする
// （ゴーストと二重に見えないようにするため）。これは **render() を通らない DOM の変化**なので、
// 上の invalidateBoard3d（render() から送る合図）では拾えない。しかも仮に拾えても、実際に
// 描き直されるのは**次のフレーム**——実機のログでは1フレームが 60〜200ms あるので、その間
// 「箱はあるが絵が無い」状態が見えてしまう（＝「駒が一瞬フレームだけになる」「ロックカードが
// 一瞬消える」）。
// そこで「その場で（同期的に）作り直して描く」口を用意する。実物を見せた直後・ゴーストを
// 消す直前に呼べば、DOMの変化とWebGLの絵が**同じ描画のタイミング**で入れ替わる。
//
// ★演出を書く時のルール: 盤面の実物を `visibility` で隠す／見せたら、その直後に
//   flushBoard3d() を呼ぶこと。render() を呼んでいる場合も、ゴーストを消す前に呼ぶ。
let flusher = null;
// 【2026-10-18】盤面の変形（#game-table の transform）を**書いた瞬間**を board-3d へ伝える。
// ユーザー報告「カメラがズームするとき、マットだけ動いて少し後に駒がジャンプする」を
// 実機で確かめるためのもの。DOM（マット・枠）は style を書いた時点で動くので、
// 「書いた時刻」と「WebGLがその変形で描き終えた時刻」の差が、そのままズレの長さになる。
// ⚠ board-3d.js の中だけで測ると**必ず0になる**（同じ関数の中で読んで描くので食い違わない）。
//   書く側から伝えてもらわないと、本当のズレは測れない。
let board3dTransformNoter = null;
export function setBoard3dTransformNoter(fn) {
  board3dTransformNoter = fn;
}
export function noteBoard3dTransform(key) {
  try {
    board3dTransformNoter?.(key);
  } catch (_) {
    /* 記録のためだけの処理なので、失敗しても描画は止めない */
  }
}
// --- 「このDOM要素を毎コマ追いかけて」-------------------------------------------------
// 【続き677・ユーザー要望「接触と助走もそのままで行きたい！方法はない？」】
// CSSのtransitionで動いている要素（接触の助走・突進の駒）は、作り直し（実機 56〜280ms）では
// 追いつけない。そこで board-3d.js に「この要素だけ毎コマ置き直す」口を用意し、こちらから
// 呼ぶ。作り直しも走査もしないので費用は板1枚ぶん。
// ⚠ 動かし終わったら必ず false で解除する（解除時に1回だけ作り直して重なり順を戻す）。
// 🔴 WebGL描画が止まっている時は null のまま＝何もしない。その時はDOMが駒を描いているので、
//    そもそも追いかける必要が無い（CSSがそのまま滑らかに動かす）。
let animTracker = null;
export function setBoard3dAnimTracker(fn) {
  animTracker = typeof fn === "function" ? fn : null;
}
/** WebGL描画が動いているか（＝追いかける口が在るか）。main.js が渡し方を決めるのに使う。 */
export function isBoard3dPainting() {
  return !!animTracker;
}
export function trackBoard3dAnim(el, on) {
  try {
    animTracker?.(el, on);
  } catch (err) {
    /* 追いかけに失敗しても演出そのものは止めない */
  }
}
// 【続き1238】盤のカードを効果に応えて動かす口（board-3d.js の waveBoardCards）。平面表示の時は無い＝何もしない。
let waver = null;
export function setBoard3dWaver(fn) {
  waver = typeof fn === "function" ? fn : null;
}
export function waveBoard3dCards(cards, form, ms) {
  try {
    return waver?.(cards, form, ms) ?? false;
  } catch (err) {
    return false; // 飾りなので、演出そのものは止めない
  }
}
export function setBoard3dFlusher(fn) {
  flusher = typeof fn === "function" ? fn : null;
}
export function flushBoard3d() {
  try {
    flusher?.();
  } catch (err) {
    /* 描き直しの失敗で演出そのものを止めない */
  }
}
