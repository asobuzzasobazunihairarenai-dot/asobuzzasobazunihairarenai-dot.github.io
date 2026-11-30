// 【続き928】クラファン限定の印（焚き火＋CROWDFUNDING）。
//
// ■ なぜ自作か（ユーザー判断 2026-11-30）
//   ユーザー案「キャンプファイヤーのロゴに模したデザインでクラウドファンディングの英語の
//   ロゴを作って載せるのはどう？」に対して、**他社（CAMPFIRE）の商標を模すのは避ける**
//   ——形や色を寄せたものをアプリに載せると、その会社が公式に関わっているように見える。
//   ⇒ ユーザーが選んだのは「**焚き火の意匠で自作**」。焚き火（campfire）は一般名詞なので
//   自由に使えるうえ、**このゲームのクラファン限定カードは志炎者＝「火の一生」**
//   （火花→炎→火→燃え木→燭→残り火→灰＝続き776）なので、焚き火はこのゲーム自身の
//   文脈から出てくる意匠になる。
//
// ⚠ **絵ではなく SVG**。どの大きさでもにじまず、メモリを1バイトも食わない
//   （画像は幅×高さ×4バイトで効く＝#223）。
// 🔴 **インラインの SVG にする**（`<img src="...svg">` では外部のフォントが効かず、
//   CROWDFUNDING の字形が端末ごとに変わる＝#453・#569 の家族）。字は index.html が
//   全員に読ませている Noto Sans JP で組む（続き769 の ONLY の印と同じ判断）。
// ⚠ 色は7色の表（style.css の --color-*）から写した火の3色。あちらを変えた時はここも見る。

let 連番 = 0;

// 焚き火＋CROWDFUNDING の印を1つ作って返す（SVG 要素）。
// opts.幅 … px（既定は親に合わせる）。opts.文字 … 下に出す語（既定 CROWDFUNDING）。
export function buildCrowdfundingLogo(opts = {}) {
  const 語 = opts.文字 || "CROWDFUNDING";
  // 🔴 グラデーションの id は**呼ぶたびに別の名前**にする。同じ id が2つ在ると後が勝ち、
  //   先に作った方の色が消える（続き853 で輪の帯について踏んだ所）。
  const n = ++連番;
  const 炎id = "cf-logo-flame-" + n;
  const 薪id = "cf-logo-log-" + n;

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 240 112");
  svg.setAttribute("class", "crowdfunding-logo");
  // ⚠ 名前は別に出ているので、読み上げには出さない。指も食べない（箱を回す操作＝教訓4）。
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (opts.幅) svg.style.width = opts.幅 + "px";

  svg.innerHTML = [
    "<defs>",
    // 🔴【続き929】ユーザー案「**あえて7色の炎みたいな感じにしませんか？**」。
    //   このゲームの7色（style.css の --color-*）を**下から上へ**並べる。
    //   ⚠ 並びは**色者の円盤と同じ順**ではなく、**火が立ち上る順**（赤→橙→黄＝熱い色を下に、
    //     冷たい色を上に）。火に見えなくなるのを避けつつ、7色を全部見せる。
    //   ⚠ 芯（内側）は白〜黄のまま残す——全部を7色にすると炎に見えなくなる。
    '<linearGradient id="' + 炎id + '" x1="0" y1="1" x2="0" y2="0">',
    '<stop offset="0" stop-color="#d32549"/>',
    '<stop offset="0.17" stop-color="#ed910e"/>',
    '<stop offset="0.34" stop-color="#f8d221"/>',
    '<stop offset="0.5" stop-color="#18ab67"/>',
    '<stop offset="0.67" stop-color="#18b6c9"/>',
    '<stop offset="0.84" stop-color="#f19ec2"/>',
    '<stop offset="1" stop-color="#a0549a"/>',
    "</linearGradient>",
    '<linearGradient id="' + 薪id + '" x1="0" y1="0" x2="1" y2="0">',
    '<stop offset="0" stop-color="#8a6a33"/>',
    '<stop offset="0.5" stop-color="#c8a45e"/>',
    '<stop offset="1" stop-color="#8a6a33"/>',
    "</linearGradient>",
    "</defs>",
    // --- 薪（先に描く＝炎の後ろ） ---
    '<g fill="url(#' + 薪id + ')">',
    '<rect x="78" y="62" width="84" height="9" rx="4.5" transform="rotate(-11 120 66.5)"/>',
    '<rect x="78" y="62" width="84" height="9" rx="4.5" transform="rotate(11 120 66.5)"/>',
    "</g>",
    // --- 炎（外） ---
    '<path fill="url(#' + 炎id + ')" d="M120 6 C127 23 140 31 140 47 C140 61 131 70 120 70 ' +
      "C109 70 100 61 100 47 C100 37 106 31 109 24 C111 33 116 35 118 31 C120 27 118 16 120 6 Z\"/>",
    // --- 炎（内・明るい芯） ---
    '<path fill="#fdf1b8" opacity="0.92" d="M120 34 C124 43 129 47 129 54 C129 62 125 67 120 67 ' +
      'C115 67 111 62 111 54 C111 47 116 43 120 34 Z"/>',
    // --- 文字 ---
    // 🔴 letter-spacing は**最後の字の後ろにも空きを入れる**ので、中央そろえのままだと
    //   墨の中心が空きの半分だけ左へずれる（続き769 で実測した所）⇒ その半分だけ右へ戻す。
    '<text x="121.7" y="103" text-anchor="middle" letter-spacing="3.4" fill="#e8c877" ' +
      'font-family="Noto Sans JP, sans-serif" font-weight="900" font-size="17">' +
      語 +
      "</text>",
  ].join("");
  return svg;
}
