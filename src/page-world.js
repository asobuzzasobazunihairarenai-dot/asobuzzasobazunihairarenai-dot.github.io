// 【続き1202】全画面ページを、ホームと同じ荒野の世界にそろえる共通の部品。
//
// ユーザー承認の見本の形: 荒野の景色・左上に浮くキューブと光の柱・明朝の見出し・白い枠は無し。
// 🔴 景色はホームと同じ絵（getHomeScene）。背景の種類が増えても、ここは触らなくてよい。
// 🔴 キューブの色とページに意味は付けない（7色に属性は無い）。ホームのキューブと同じ色にするだけ。
// 🔴 この世界のページは、明るいテーマでも暗い地のまま。文字の色は必ず ui-v2.css の「続き1202」で決める。
import { getHomeScene } from "./background.js";
import { t } from "./ui-text.js";

export const キューブの色 = ["#c70025", "#ee781f", "#fabe00", "#22ac38", "#1bb8ce", "#f19ec2", "#915da3"];

/**
 * @param {HTMLElement} ページ 全画面ページの一番外の要素
 * @param {{ キューブ: number, 戻る: HTMLElement, 題: HTMLElement, 添え書き?: string }} 設定
 * @returns {HTMLElement} 見出しの行（右側に物を足したい時に使う）
 */
export function dressPageWorld(ページ, { キューブ, 戻る, 題, 添え書き = "" }) {
  ページ.classList.add("is-world-page");
  ページ.style.setProperty("--c", キューブの色[キューブ]);

  const 景色 = document.createElement("div");
  景色.className = "pw-scene";
  景色.style.backgroundImage = `var(--home-scene, url("${getHomeScene().path}"))`; // 変数は background.js が決める

  const 頭 = document.createElement("div");
  頭.className = "pw-head";
  const 柱 = document.createElement("i");
  柱.className = "pw-beam";
  const 絵 = document.createElement("img");
  絵.className = "pw-cube";
  絵.src = `assets/home/cube-${キューブ}.webp`;
  絵.alt = "";
  絵.draggable = false;
  const 字 = document.createElement("div");
  字.className = "pw-title";
  字.appendChild(題);
  if (添え書き) {
    const 小 = document.createElement("div");
    小.className = "pw-sub";
    小.textContent = 添え書き;
    字.appendChild(小);
  }
  const 灯 = document.createElement("div");
  灯.className = "pw-emblem";
  灯.append(柱, 絵);
  戻る.textContent = t("common.back"); // 【続き1226・#1135】文も形も場所も、全ページここで同じにする
  頭.append(戻る, 灯, 字);
  ページ.prepend(景色, 頭);
  return 頭;
}
