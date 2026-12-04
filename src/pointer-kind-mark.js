// 🔴【続き962】**「直前に触れたのが指か、マウスか」を1か所で覚える。**
//
// なぜ要るか（#889・続き909 と同じ話の続き）:
//   指でタップすると、ブラウザは pointerup のあとに `mouseenter` / `mousemove` を
//   **合成して**投げる。ところが指はもう離れているので **`mouseleave` が永久に来ない**
//   ⇒ CSS の `:hover` が**立ちっぱなし**になる。
//   オプションの ⚙ を指で押すと、説明の札（.phase-guide-tooltip）が
//   **画面に貼り付いたまま残った**（続き962 の報告の写真そのもの）。
//
// ⚠ **端末ではなく「直前の入力」で見る**——マウスも指も使える端末があるため
//   （`is-touch-device` で切ると、2in1 の PC でマウスを使っている人の説明まで消える）。
// ⚠ 既定は "mouse"。**分からないうちは今までどおり出す**（消す側に倒さない）。
//
// 🔴 ここが唯一の出どころ。card-hover-preview.js も自前で持たずにここを見る
//   （同じ事実を2か所に置くと、片方だけ直して食い違う）。
// ⓘ 何も import しない葉なので、どこからでも読める。

const 粗い入力 = new Set(["touch", "pen"]);
let 直前のポインタ = "mouse";

/** 直前に触れたのが指／ペンなら true（マウス・不明なら false）。 */
export function 直前は指か() {
  return 粗い入力.has(直前のポインタ);
}

/** 直前のポインタの種類（"mouse" / "touch" / "pen"）。 */
export function 直前のポインタの種類() {
  return 直前のポインタ;
}

if (typeof document !== "undefined") {
  document.addEventListener(
    "pointerdown",
    (e) => {
      直前のポインタ = e.pointerType || "mouse";
      // 🔴 CSS からも見えるようにする（説明の札は CSS だけで出している＝JS の出番が無い）。
      document.body?.classList.toggle("is-coarse-pointer", 直前は指か());
    },
    true
  );
}
