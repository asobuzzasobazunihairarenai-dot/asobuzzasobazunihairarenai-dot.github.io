// カードの詳細（大きい札＋名前＋補足）を出す小さなモーダル。
//
// 🔴【#743・続き808】なぜ切り出したか:
//   要望「このページのコレクションですがカードをタップするとカードの詳細がわかるといいかも！」
//   に答えるには、パックの画面（card-pack-ui.js）にも同じ札が要る。ところが同じものは
//   **既に2か所**に書かれていた（main.js の showCardNoteModal と my-deck-builder.js の写し）。
//   3つ目を書けば必ずズレる（続き762 の教訓）ので、**my-deck-builder の方をここへ移して
//   2か所から呼ぶ**形にした。
//   ⚠ main.js の方は**別物として残してある**——あちらは用語のリンク（linkifyGlossary）と
//     下線の印（card-text-markup）まで通す richer な版で、対局中の盤面から出す。
//     こちらは一覧の画面から出す簡素な版。**統合するなら main.js 側に寄せる**こと。
//
// 🔴 このモジュールは**葉**にする（`cards-data` / `card-text` / `card-face-display` /
//   `ui-text` だけ）。画面の側（my-deck-builder / card-pack-ui）を import しない
//   ——どちらからも呼ばれるので、輪になる（続き573 の TDZ）。
import { getCardDefinition, getCardImagePath } from "./cards-data.js";
import { getCardNote, getCardName } from "./card-text.js";
// 🔴【#918 / #919・続き940】補足の見せ方（空の補足・段分け・畳む）は葉が1か所で決める。
import { 補足の中身, 補足を段に分ける, 長い補足か } from "./card-note-format.js";
import { showCardFace } from "./card-face-display.js";
import { notifyBlockingBackdropOpen } from "./ui-helpers.js"; // 【#889・続き909】開いたことを知らせる
import { t } from "./ui-text.js";

// cardId の詳細を出す。
//   opts.持っている / opts.上限 … 入っていれば「N / M 枚持っています」の1行を足す
//     （コレクションから開いた時用。マイデッキ編集から開いた時は出さない）。
//   opts.名前 … 表示名を差し替えたい時（英語名など）。既定は定義の name。
// ⚠ 既に出ている時は二重に出さない（連打で札が積み上がる＝#729 の家族）。
export function openCardNoteModal(cardId, opts = {}) {
  const def = getCardDefinition(cardId);
  if (!def) return false;
  if (document.getElementById("card-note-modal")) return false;
  // 🔴【#889・続き909】**自前の背景なので、開いたことを自分で知らせる。**
  //   報告「コレクションのカードをタップするとこうなっちゃいます」の写真は、
  //   **長押しの拡大が詳細の上に残ったまま**（画面の外まではみ出していた）。
  //   createBackdrop を通る覆いは続き812 から自動で片付くが、ここは通っていなかった。
  notifyBlockingBackdropOpen();

  const backdrop = document.createElement("div");
  backdrop.id = "card-note-modal-backdrop";
  const modal = document.createElement("div");
  modal.id = "card-note-modal";
  const content = document.createElement("div");
  content.className = "card-note-content";

  const img = document.createElement("div");
  img.className = "card-note-image";
  showCardFace(img, cardId, getCardImagePath(cardId));
  img.setAttribute("aria-label", opts.名前 || getCardName(def.id) || def.name);

  const textCol = document.createElement("div");
  textCol.className = "card-note-text-col";
  const title = document.createElement("div");
  title.className = "card-note-title";
  // 🔴【#1068・続き1141】英語表示では英語名を出す（main.js 側は続き1125 で直してある）。
  title.textContent = opts.名前 || getCardName(def.id) || def.name;
  textCol.append(title);
  // 🔴🔴【#918 / #919・続き940】補足の見せ方は card-note-format.js が1か所で決める。
  //   ①「特になし」だけなら**何も出さない**（見出しの下に「特になし」は何の説明にもならない）
  //   ②「◯◯補足:」の前で段を分ける（#919）
  //   ③長い補足は畳んで、押したら開く（#918。コレクションで 515字の補足が一気に出ていた）
  const 補足 = 補足の中身(getCardNote(def.id) || def.note || "");
  if (補足) {
    const 段 = 補足を段に分ける(補足);
    const 入れ物 = document.createElement("div");
    入れ物.className = "card-note-body";
    for (const p of 段) {
      const 行 = document.createElement("p");
      行.className = "card-note-para";
      行.textContent = p;
      入れ物.appendChild(行);
    }
    textCol.appendChild(入れ物);
    if (長い補足か(補足)) {
      入れ物.classList.add("is-clamped");
      const もっと = document.createElement("button");
      もっと.type = "button";
      もっと.className = "card-note-more-btn"; // ⚠ 既にある規則を使う（2つ持たない）
      もっと.textContent = t("cardNote.more");
      もっと.addEventListener("click", () => {
        const 畳んでいる = 入れ物.classList.toggle("is-clamped");
        もっと.textContent = t(畳んでいる ? "cardNote.more" : "cardNote.less");
      });
      textCol.appendChild(もっと);
    }
  }

  // 持っている枚数（コレクションから開いた時だけ）。
  if (Number.isFinite(opts.持っている) && Number.isFinite(opts.上限)) {
    const owned = document.createElement("div");
    owned.className = "card-note-owned";
    owned.textContent = t("cardNote.owned", { n: opts.持っている, max: opts.上限 });
    textCol.appendChild(owned);
  }

  content.append(img, textCol);

  const closeBtn = document.createElement("button");
  closeBtn.className = "card-note-close";
  closeBtn.type = "button";
  closeBtn.textContent = t("mydeckbuilder.L211");
  const close = () => {
    backdrop.remove();
    modal.remove();
    window.removeEventListener("keydown", onKey, true);
  };
  const onKey = (e) => {
    if (e.key === "Escape") close();
  };
  closeBtn.addEventListener("click", close);
  backdrop.addEventListener("click", close);
  window.addEventListener("keydown", onKey, true);

  modal.append(content, closeBtn);
  document.body.append(backdrop, modal);
  return true;
}
