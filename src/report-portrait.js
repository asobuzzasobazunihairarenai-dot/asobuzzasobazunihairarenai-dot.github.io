// 🔄 不具合報告を書いている間だけ、**縦向きでも使えるようにする**（続き967）。
//
// ユーザー要望（2026-12-04）:
//   「不具合報告のテキスト入力する時だけ縦向きも可能ってできる？文章を打ちにくくって！」
//
// 🔴 **覆い（「端末を横向きにしてください」）を消すだけでは、かえって小さくなる。**
//    ステージの倍率は `min(幅/1600, 高/900)` なので、横（932x430）の 0.478 に対して
//    縦（430x932）では **0.269** まで落ちる。実測:
//      いまの横向き … 入力欄 424x69px ／ 字 12.2px
//      縦で覆いだけ消す … 入力欄 239x39px ／ 字 **6.9px**（＝打てない）
//    ⇒ 縦の時は、モーダルの大きさを**実画面の px 基準**で指定し直す必要がある
//      （`calc(ほしい大きさ / var(--stage-scale))`＝このリポジトリで何度も使っている形）。
//    ⇒ さらに **body の切り取り（overflow: clip）を外す**。body は 1600x900 の固定の箱なので、
//      縦ではそれが画面の**真ん中の細い帯**（430x242）になり、そこから出た分が消える。
//      ⓘ html 側も `overflow: clip` なので、外しても画面の外へは広がらない（巻きも出ない）。
//
// ⚠ **判断はここ1つだけ。** 呼ぶ所が2つある（0.5秒ごとの自己修復と、報告モーダルの開閉）ので、
//    呼ぶ側に式を書くと必ず片方が古くなる（#477 の家族）。
//
// ⚠ **指で押す端末だけ。** 条件は「横向きにしてください」の覆いとまったく同じメディアクエリに
//    そろえてある——PC で窓を縦長にしただけの時に作りが変わると、誰も望んでいない。
import { logAction } from "./action-log.js";

export function 報告の縦向きを見直す() {
  if (報告を打っている間は据え置く()) return; // キーボードで縦が縮んだのを「横向きになった」と読まない
  try {
    const 縦 = window.innerHeight > window.innerWidth;
    const 指の端末 = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
    // 🔴 開いているかは **DOM を見る**（bug-report.js を import すると輪になりかねない）。
    const 報告中 = !!document.getElementById("bug-report-modal");
    document.body.classList.toggle("so7-report-portrait", 縦 && 指の端末 && 報告中);
  } catch (err) {
    /* 読めなくても対局は止めない */
  }
}

// ⌨️【#1088・続き1180】報告の文を打っている間の「打つ画面」。
//   報告「スマホでの不具合報告時の画面の使い勝手が悪い」。添付の絵では、キーボードが出たぶん
//   **盤面も報告の窓も一緒に縮み**、しかも押し上げられて、**入力欄が画面の外**に出ていた。
//   ⇒ 打っている間は ①盤面の大きさを変えない ②窓を**見えている所ぴったり**に置き、
//     入力欄とボタンだけにする。打ち終えたら元の窓に戻る。
// ⚠ 見えている所は visualViewport。窓は body（倍率つき）の子なので、body の座標へ直してから置く。
// 🔴【#1090・続き1181】実機（iPhone・横）では、窓が画面の下半分に落ちてキーボードの裏に入った。
//   iOS は入力欄を見せようとページを押し上げるが、その量が **visualViewport.offsetTop と
//   getBoundingClientRect の両方に入る**ことがあり、足すと2回ぶん下がる（添付の絵のずれ 144px と一致）。
//   ⇒ ①押した瞬間に窓を上へ置き、そもそも押し上げさせない ②押し上げ量は、同じ値が両方に出ていれば1回だけ数える
//     ③キーボードの上に浮く「∧ ∨ ✓」の帯の下には何も置かない。
let 打ち始めの幅 = 0;
export function 報告を打っている間は据え置く() {
  return 打ち始めの幅 > 0 && window.innerWidth === 打ち始めの幅; // 幅が変わった＝端末を回した。その時は合わせ直す
}
export function 打つ画面を付ける(modal, textarea) {
  const vv = window.visualViewport;
  if (!vv || !window.matchMedia("(hover: none) and (pointer: coarse)").matches) return () => {};
  const 置いた値 = ["left", "top", "width", "height", "maxHeight", "transform"];
  const 帯 = /iPhone|iPad|Macintosh/.test(navigator.userAgent); // iOS だけ、キーボードの上に帯が浮く
  let 見張り = 0;
  let 戻す予約 = 0;
  let 始めた時 = 0;
  let 元の上 = 0; // 押し上げられる前の body の上端
  let 記録した = false;
  const 戻す = () => {
    clearInterval(見張り);
    見張り = 0;
    if (!modal.classList.contains("is-typing") && !打ち始めの幅) return;
    打ち始めの幅 = 0;
    modal.classList.remove("is-typing");
    document.body.classList.remove("so7-report-typing");
    for (const k of 置いた値) modal.style[k] = "";
    window.scrollTo(0, 0); // iOS は押し上げたまま戻さないことがある
    window.dispatchEvent(new Event("resize"));
  };
  const 置く = () => {
    // screen の縦横は、iOS では端末を回しても入れ替わらない。⇒ 幅が短い辺より広ければ横向き。
    const 短辺 = Math.min(screen.width, screen.height);
    const 横長 = window.innerWidth > 短辺 * 1.05;
    const 高さ = 横長 ? 短辺 : Math.max(screen.width, screen.height);
    // 🔴【#1126・続き1225】iPhone は、最初にキーボードを出した時だけ「見えている高さ＝0」と答える（報告の記録で確認）。
    //   そのまま使うと入力欄の高さが0になり、打った字が見えない。⇒ 小さすぎる値は信じず、端末の大きさから見積もる。
    const 高さが分かる = vv.height > 100;
    const 縮んだ = !高さが分かる || vv.height < 高さ * 0.7; // キーボードが出た
    const 出ている = 縮んだ || Date.now() - 始めた時 < 1200; // 出てくる前から、上へ置いておく
    modal.classList.toggle("is-typing", 出ている);
    document.body.classList.toggle("so7-report-typing", 出ている);
    if (!出ている) {
      for (const k of 置いた値) modal.style[k] = "";
      return;
    }
    const b = document.body.getBoundingClientRect();
    const 倍 = b.width / document.body.offsetWidth || 1;
    const 余白 = 6;
    const 動いた = Math.max(0, 元の上 - b.top);
    const 押し上げ = Math.abs(動いた - vv.offsetTop) < 4 ? vv.offsetTop : 動いた + vv.offsetTop;
    // 横向きは、帯まで含めると画面の約43%しか残らない（添付の絵を測った）。縦は帯のぶんだけ空ける。
    let 使える = 縮んだ && 高さが分かる ? vv.height : 高さ * 0.5;
    if (帯) 使える = 横長 ? Math.min(使える, 高さ * 0.43) : 使える - 52;
    if (縮んだ && !記録した && Date.now() - 始めた時 > 1200) {
      記録した = true; // 台では iPhone のキーボードを出せない。次の報告に実物の値を残す
      logAction("diag-typing-viewport", { vvH: Math.round(vv.height), vvTop: Math.round(vv.offsetTop), bodyTop: Math.round(b.top), bodyTop0: Math.round(元の上), scrollY: Math.round(window.scrollY), innerH: window.innerHeight, screenH: 高さ });
    }
    modal.style.left = (vv.offsetLeft + 余白 - b.left) / 倍 + "px";
    modal.style.top = (押し上げ + 余白 - 元の上) / 倍 + "px";
    modal.style.width = ((vv.width > 100 ? vv.width : window.innerWidth) - 余白 * 2) / 倍 + "px";
    modal.style.height = modal.style.maxHeight = (使える - 余白 * 2) / 倍 + "px";
    modal.style.transform = "none";
  };
  const 始める = () => {
    clearTimeout(戻す予約);
    if (!見張り) {
      始めた時 = Date.now();
      元の上 = document.body.getBoundingClientRect().top;
    }
    打ち始めの幅 = window.innerWidth;
    置く();
    if (!見張り) 見張り = setInterval(置く, 200); // iOS は大きさの変化を知らせないことがある（#204 の家族）
  };
  // 少し待ってから戻す: 先に戻すと、押したボタンが指の下から動いて押せない
  const 終える = () => { 戻す予約 = setTimeout(戻す, 250); };
  textarea.addEventListener("focus", 始める);
  textarea.addEventListener("blur", 終える);
  vv.addEventListener("resize", 見直す);
  vv.addEventListener("scroll", 見直す);
  function 見直す() { if (見張り) 置く(); }
  return () => {
    clearTimeout(戻す予約);
    textarea.removeEventListener("focus", 始める);
    textarea.removeEventListener("blur", 終える);
    vv.removeEventListener("resize", 見直す);
    vv.removeEventListener("scroll", 見直す);
    戻す();
  };
}
