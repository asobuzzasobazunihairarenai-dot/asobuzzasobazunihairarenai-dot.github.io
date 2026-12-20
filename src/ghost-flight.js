// カードや駒を、開始位置(fromRect)から終了位置(toRect)へ飛ばして見せる、CSSトランジション
// ベースのゴースト飛翔。document.body直下に3D空間の外から浮かべる方式（ドラッグ中の
// ゴースト=main.jsのcreateGhostや、セットアップ配布演出と同じ考え方。盤面の3D変形を
// 気にしなくてよい）。元々はsetup-animation.js専用だったが、オンライン対戦で他プレイヤーの
// 操作を再現するremote-move-animator.jsでも同じ技法が必要になったため、共有モジュールとして
// 独立させた。

export function rectCenter(rect) {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

import { isFlightAnimationDisabled } from "./motion-prefs.js";
import { stageDelta, stageClientToLocal } from "./main.js";
import { showCardFace } from "./card-face-display.js"; // 【#884・続き902】文字を焼いていない札を飛ばす時
import { hasNoPrintedFace } from "./cards-data.js";

// fromRect/toRectは常にgetBoundingClientRect()由来の実画面座標。ゴースト自身は
// document.body直下（ステージのtransformの影響下）に浮かべるため、位置(translate)も
// サイズ(width/height)もステージのローカル単位に変換してから使う必要がある
// （main.jsのstageClientToLocal/stageDelta参照）。
function localRectCenter(rect) {
  const c = rectCenter(rect);
  return stageClientToLocal(c.x, c.y);
}

// imagePath: 飛んでいる間に表示する画像（表向き/裏向き/駒スキン等、呼び出し側が決める）。
// className: ゴースト要素に付けるCSSクラス（見た目の基本形はこちら任せ。カード用の
// setup-fly-card等、呼び出し側で用意する）。
// 【#195】「画面左上から駒に向かって半透明なカードのようなものが飛んでいく」の正体。
// 呼び出し側は要素の有無（存在するか）だけを見て getBoundingClientRect() を渡してくるが、
// **display:none や画面外の要素は矩形が全部0**（left/top/width/height = 0）で返る。
// その0を開始点として使うと、ゴーストが画面の左上隅(0,0)から飛び始める＝報告の見え方になる。
// スマホでは相手の手札エリア等が隠れていることがあるので、実機でだけ起きていた。
// 潰れた矩形を渡された時は、飛翔をあきらめて「着地点にすぐ現れる」形にする
// （呼び出し側は {ghost, done} の形と done の解決を前提にしているので、形は保つ）。
let flyGhostDegenerateLogged = false;
function isDegenerateRect(r) {
  return !r || !Number.isFinite(r.width) || !Number.isFinite(r.left) || (r.width <= 0 && r.height <= 0);
}

// 🔴【#884・続き902】`cardId`（省略可）を渡すと、**文字が焼かれていない札**
//   （0th拡張・1st・旧0th・志炎者・新しい無色＝文字はアプリが描く）を
//   **手札とまったく同じ描き方**（showCardFace）で飛ばす。
//   それまでは**生の絵のURL**を敷いていたので、報告「**場から手札にカードが飛翔する時、
//   そのカードに効果文が描画されてない**」のとおり**効果欄が真っ白**になっていた。
//   ⚠ #660（山札・捨て場）→ #810（掴んだ札）→ ここ、で**同じ穴を3つ目**。
//     生のURLを敷く所を見つけたら、まずこの形を疑う。
//   ⚠ 裏向き（`is-facedown`）は今までどおり絵のまま（裏面は文字を持たない）。
//   ⚠ 渡されなければ今までと1ミリも変わらない（駒の飛翔などはそのまま）。
export function flyGhost(fromRect, toRect, imagePath, className, durationMs, { cardId = null } = {}) {
  const ghost = document.createElement("div");
  ghost.className = className;
  const 文字を描く = !!cardId && hasNoPrintedFace(cardId) && !/\bis-facedown\b/.test(className || "");
  if (文字を描く) showCardFace(ghost, cardId, imagePath);
  else ghost.style.backgroundImage = `url("${imagePath}")`;
  // 🔴🔴【続き1118・不具合報告 #1044】**文字を描く時は、箱を正方形にする。**
  //   報告「**カードを手札に加える時、カードの両端が見切れています**」。

  //   ゴーストの大きさは**飛び元の要素**に合わせている（マス・ロックスロット・手札エリア等で、
  //   どれも正方形とは限らない）。絵を敷く道は `background-size: contain`（style.css の
  //   `.setup-fly-card`）で letterbox されるので無事だが、**文字を描く道はそれが効かない**
  //   ——`.card-face-mount` は `inset:0` で箱いっぱいに広がり、`.card-face` の
  //   `background-size: cover` が**カードの絵（正方形）の長い方をはみ出させて切る**。
  //   実測: 120x200 の箱から飛ばすと面も 120x200（＝絵の左右が切れる）。
  //   ⇒ contain と同じ結果になるよう **min(幅, 高さ) の正方形**にする。
  //   ⚠ 絵を敷く道は今までどおり（contain が効いているので見た目は変わらない）。
  const 幅 = 文字を描く ? Math.min(fromRect.width, fromRect.height) : fromRect.width;
  const 高さ = 文字を描く ? Math.min(fromRect.width, fromRect.height) : fromRect.height;
  ghost.style.width = `${stageDelta(幅)}px`;
  ghost.style.height = `${stageDelta(高さ)}px`;

  if (isDegenerateRect(fromRect) || isDegenerateRect(toRect)) {
    // 測れなかった側があるので飛ばさない（左上から飛ぶ誤演出を防ぐ）。診断用に1回だけ残す。
    if (!flyGhostDegenerateLogged) {
      flyGhostDegenerateLogged = true;
      console.warn("[so7] flyGhost: 矩形が測れないので飛翔を省略", {
        from: fromRect && [fromRect.left, fromRect.top, fromRect.width, fromRect.height],
        to: toRect && [toRect.left, toRect.top, toRect.width, toRect.height],
        className,
      });
    }
    ghost.remove();
    return { ghost, done: Promise.resolve() };
  }

  if (isFlightAnimationDisabled()) {
    // 「移動アニメーション」設定がオフの間は飛翔（CSSトランジション）自体を省略する。
    // ただし呼び出し元は{ghost, done}の形を前提に後始末（ghost.remove()等）をしている
    // ため、互換性のため要素自体は作り、最終位置に置いてすぐ消す形にする。
    const to = localRectCenter(toRect);
    ghost.style.transform = `translate(${to.x}px, ${to.y}px) translate(-50%, -50%)`;
    document.body.appendChild(ghost);
    const done = new Promise((resolve) => {
      requestAnimationFrame(() => {
        ghost.remove();
        resolve();
      });
    });
    return { ghost, done };
  }

  const from = localRectCenter(fromRect);
  ghost.style.transform = `translate(${from.x}px, ${from.y}px) translate(-50%, -50%)`;
  document.body.appendChild(ghost);

  const done = new Promise((resolve) => {
    // 1フレーム後にトランジション先を設定する（開始状態が描画されてから動かさないと
    // トランジション自体が発火しないため）。
    requestAnimationFrame(() => {
      const to = localRectCenter(toRect);
      // 拡大率は実画面座標同士の比率（スケール不変）なので変換不要。
      // 🔴 箱を正方形にした時は、行き先も正方形として比べる（でないと着地の大きさがずれる）。
      const scale = 文字を描く
        ? Math.min(toRect.width, toRect.height) / Math.min(fromRect.width, fromRect.height)
        : toRect.width / fromRect.width;
      ghost.style.transition = `transform ${durationMs}ms ease-in-out`;
      ghost.style.transform = `translate(${to.x}px, ${to.y}px) translate(-50%, -50%) scale(${scale})`;
    });
    setTimeout(() => {
      // ユーザー報告「カードが手札まで来て一瞬消える」。以前はここでゴーストを即消去して
      // からresolve()していたため、消去→呼び出し側の着地後render()で実カードが現れる、の
      // 間に1フレームの空白ができ、そこでカードが一瞬消えて見えていた。先にresolve()して
      // 呼び出し側にrender()させ、実カードが描かれてからゴーストを消す（同じ絵柄が数フレーム
      // だけ重なるが、空白＝ちらつきは生じない）。呼び出し側がresolve直後に同期でrender()する
      // 前提（drawCardsForEffect等）で、2フレーム後に消せば実カードの描画は済んでいる。
      resolve();
      requestAnimationFrame(() => requestAnimationFrame(() => ghost.remove()));
    }, durationMs + 20);
  });
  return { ghost, done };
}
