// 🔴【2026-11-15・続き737】カードにホバーすると拡大を出す、**どの画面でも使える**部品。
//
// ユーザー要望「**カードにホバーすると拡大が出るようにした方が良いかも。これはいろんな
//   シーンでそうなってた方が良いと思うので総点検した方が良いかも。**」
//
// 【なぜ1つにまとめるか】
//   同じことをする実装が既に**2つ**あった:
//     ・対局画面（main.js の `#card-preview`。盤面の自前の当たり判定から出す）
//     ・マイデッキ編集（my-deck-builder.js の `#mdb-preview`）
//   このまま画面ごとに3つ目・4つ目を書くと、**大きさの設定（--card-preview-size）や
//   touch 端末の扱いが画面ごとに食い違う**。⇒ 一覧系の画面はここに寄せる。
//   ⚠ 対局画面は**そのまま**（あちらは `elementsFromPoint` の自前判定から出していて、
//     盤面の3D・ドラッグ・演出の抑制と密に絡んでいる。触ると #189 の家族を起こす）。
//
// 【見た目】既にある `#mdb-preview` の規則をそのまま使う（新しいCSSを足さない）。
//   大きさは `--card-preview-size`＝**基本設定の「カード拡大の大きさ」と同じ変数**なので、
//   プレイヤーが大きくしたらここも一緒に大きくなる。
//
// 【触る端末】ホバーが無いので**長押し**で出す（押している間だけ）。
//   ⚠ タップでは出さない——一覧のカードはタップに別の意味（選ぶ・増やす）があるため。
//   ⚠ 長押しで出したら、その後の click は**飲み込む**（押し間違いを防ぐ）。
//
// 依存は葉だけ（card-face-display → card-renderer / cards-data）。循環しない。

import { showCardFace } from "./card-face-display.js";
import { getCardImagePath } from "./cards-data.js";
import { onBlockingBackdropOpen, openCardDetail, canOpenCardDetail } from "./ui-helpers.js"; // 【#889・続き909】覆いが開いたら片付ける／【続き1109】長押しで詳細
import { 直前は指か } from "./pointer-kind-mark.js"; // 【続き962】直前が指かどうかの唯一の出どころ

const LONG_PRESS_MS = 380;
// 🔴【続き1109】マウスは**わざと長く**する。指には長押し以外の道が無いが、マウスは
//   ホバーで拡大がもう出ているので、押しっぱなし＝「意図して押している」と言える長さにする。
const LONG_PRESS_MOUSE_MS = 620;
// 指が動いたら長押しを取り消す（ドラッグや画面送りを長押しと取り違えない）。
const LONG_PRESS_SLOP_PX = 10;

// 🔴【#889・続き909】**触る端末の「にせホバー」を無視する。**
//   指でタップすると、ブラウザは pointerup のあとに `mouseenter` / `mousemove` / `click` を
//   **合成して**投げる。ところが指は離れているので `mouseleave` は**永久に来ない**
//   ⇒ 拡大が出たまま貼り付き、その上に詳細モーダルが開く（報告の写真そのもの）。
//   ⇒ **直前に触れたのが指／ペンなら、ホバーでは出さない**（長押しの道だけ残す）。
//   ⚠ 端末ではなく**直前の入力**で見る——マウスも指も使える端末があるため。
// 🔴【続き962】ここに自前で持っていた覚えは **pointer-kind-mark.js へ移した**——
//   同じ事実（直前が指か）をオプションの説明の札でも使うことになったため。
//   2か所に置くと片方だけ直して食い違う。

// 🔴【続き1109・実測で見つけた】**指を離すと、開いたばかりの詳細が閉じてしまう。**
//   ブラウザは pointerup のあとに click を**合成して**投げる。その時すでに詳細の覆いが
//   画面を覆っているので、click は**覆いに当たり**、覆いは「どこを押しても閉じる」作り
//   ⇒ 開いた瞬間に閉じる。押した札に付けてある飲み込みは、**札がもう覆いの下にいる**ので効かない。
//   ⚠ guardMs（開いてから数百ミリ秒は閉じない）だけでは足りない——**長く押していた人ほど
//     離すのが遅い**ので、その頃には守りが切れている（実測でそうなった）。
//   ⇒ 長押しが成立した時点から、**指を離した直後まで** click を文書の入口で飲み込む。
let 次のクリックを飲む = false;
let 飲む解除タイマー = null;
function クリックを飲む(e) {
  if (!次のクリックを飲む) return;
  次のクリックを飲む = false;
  e.preventDefault();
  e.stopPropagation();
}
function 飲み始める() {
  次のクリックを飲む = true;
  clearTimeout(飲む解除タイマー);
  飲む解除タイマー = null;
  document.addEventListener("click", クリックを飲む, true);
}
// 指を離した「直後」までは守る（合成された click はそのすぐ後に来る）。
function 飲むのをやめる() {
  if (!次のクリックを飲む && !飲む解除タイマー) return;
  clearTimeout(飲む解除タイマー);
  飲む解除タイマー = setTimeout(() => {
    次のクリックを飲む = false;
    飲む解除タイマー = null;
    document.removeEventListener("click", クリックを飲む, true);
  }, 350);
}

let previewEl = null;
let 長押しタイマー = null;
let 長押しで出した = false;

function 入れ物() {
  if (previewEl) return previewEl;
  previewEl = document.createElement("div");
  previewEl.id = "mdb-preview"; // ⚠ 見た目は既にある規則を使う（新しいCSSを足さない）
  const face = document.createElement("div");
  face.className = "mdb-preview-face";
  previewEl.appendChild(face);
  document.body.appendChild(previewEl);
  return previewEl;
}

function 動かす(x, y) {
  if (!previewEl) return;
  const w = previewEl.offsetWidth || 240;
  const h = previewEl.offsetHeight || 240;
  const pad = 18;
  let left = x + pad;
  let top = y - h / 2;
  // 右に入らなければ左へ回す（画面の外へ出さない）。
  if (left + w > window.innerWidth - 6) left = x - w - pad;
  if (left < 6) left = 6;
  if (top < 6) top = 6;
  if (top + h > window.innerHeight - 6) top = window.innerHeight - h - 6;
  previewEl.style.left = left + "px";
  previewEl.style.top = top + "px";
}

export function showCardHoverPreview(cardId, x, y) {
  if (!cardId) return;
  const p = 入れ物();
  showCardFace(p.querySelector(".mdb-preview-face"), cardId, getCardImagePath(cardId));
  p.classList.add("is-visible");
  動かす(x, y);
}

export function hideCardHoverPreview() {
  clearTimeout(長押しタイマー);
  長押しタイマー = null;
  previewEl?.classList.remove("is-visible");
}

// el … カード1枚の要素。cardId は文字列か、呼ばれた時に引く関数（一覧が描き直される画面用）。
export function attachCardHoverPreview(el, cardId) {
  if (!el) return;
  const 札 = () => (typeof cardId === "function" ? cardId() : cardId);

  // ── マウス ──
  el.addEventListener("mouseenter", (e) => {
    if (直前は指か()) return; // 【#889】タップが合成した「にせホバー」では出さない
    showCardHoverPreview(札(), e.clientX, e.clientY);
  });
  el.addEventListener("mousemove", (e) => {
    if (previewEl?.classList.contains("is-visible")) 動かす(e.clientX, e.clientY);
  });
  el.addEventListener("mouseleave", hideCardHoverPreview);

  // ── 長押し ────────────────────────────────────────────────
  // 🔴【続き1109】ユーザー要望 2026-12-19「**カードを長タップするとカード詳細がでます！**」。
  //   これまでの長押しは「押している間だけ拡大した絵を出す」だった。詳細の方が**絵も大きく
  //   （366px）、効果文も補足も読める**ので、長押しの行き先を詳細へ移す。
  //   ⚠ **マウスのホバー拡大はそのまま**（軽く見たいだけの人の道を奪わない）。
  //   ⚠ 詳細が開けない画面（登録が無い）では**今までどおり拡大を出す**＝何も失わない。
  //   ⚠ guardMs を付ける——指を離すとブラウザが click を合成して投げ、詳細の覆いは
  //     「どこを押しても閉じる」作りなので、**開いた瞬間に閉じてしまう**（B-1 と同じ形）。
  let 押し始め = null;
  el.addEventListener(
    "pointerdown",
    (e) => {
      長押しで出した = false;
      押し始め = { x: e.clientX, y: e.clientY };
      clearTimeout(長押しタイマー);
      const 待つ = e.pointerType === "mouse" ? LONG_PRESS_MOUSE_MS : LONG_PRESS_MS;
      長押しタイマー = setTimeout(() => {
        長押しで出した = true;
        if (canOpenCardDetail()) {
          hideCardHoverPreview();            // ホバーで出ていた拡大を先に片付ける
          飲み始める();                      // 🔴 離した時の「合成クリック」で閉じさせない
          openCardDetail(札(), { guardMs: 450 });
        } else {
          showCardHoverPreview(札(), e.clientX, e.clientY);
        }
      }, 待つ);
    },
    { passive: true }
  );
  // 指やマウスが動いたら長押しを取り消す（ドラッグ・画面送りと取り違えない）。
  el.addEventListener(
    "pointermove",
    (e) => {
      if (!押し始め || !長押しタイマー) return;
      if (Math.abs(e.clientX - 押し始め.x) > LONG_PRESS_SLOP_PX || Math.abs(e.clientY - 押し始め.y) > LONG_PRESS_SLOP_PX) {
        clearTimeout(長押しタイマー);
        長押しタイマー = null;
      }
    },
    { passive: true }
  );
  const やめる = () => {
    clearTimeout(長押しタイマー);
    長押しタイマー = null;
    押し始め = null;
    // ⚠ 詳細は**自分で閉じる窓**なので、指を離しても消さない。消すのは拡大だけ。
    if (長押しで出した && !canOpenCardDetail()) hideCardHoverPreview();
    飲むのをやめる();
  };
  el.addEventListener("pointerup", やめる);
  el.addEventListener("pointercancel", やめる);
  el.addEventListener("pointerleave", やめる);
  // 長押しで出した直後の click は飲み込む（押し間違いを防ぐ）。
  el.addEventListener(
    "click",
    (e) => {
      if (!長押しで出した) return;
      長押しで出した = false;
      e.preventDefault();
      e.stopPropagation();
    },
    true
  );
}

// 🔴【#889・続き909】**画面を覆うモーダルが開いたら、拡大を必ず片付ける。**
//   1か所ずつ消して回る形にすると、画面が増えるたびに取りこぼす（続き812 と同じ考え方）。
onBlockingBackdropOpen(hideCardHoverPreview);
