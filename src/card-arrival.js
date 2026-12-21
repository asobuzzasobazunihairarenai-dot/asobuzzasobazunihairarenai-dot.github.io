// 駒がカードの上に乗った（到達した）ことを知らせる、画面右上に固定表示される一時的な
// モーダル。カードが裏向きだった場合は先に自動でオープンしてから呼ばれる
// （main.jsのmaybeTriggerCardArrival/onDragEnd、および手動でのダブルクリックオープン時も参照）。
// 数秒で自動的に消える。サイズ・表示時間は管理者モードの「カード到達モーダル」グループで
// 調整できる（--card-arrival-modal-size・--card-arrival-modal-duration）。
// 中央ではなく右上に固定表示しているのは、モーダル表示中も盤面上の「駒がそのカードに
// 乗っている姿」を隠さずに見えるようにするため。

import { getCardName } from "./card-text.js";
import { getCardDefinition, getCardImagePath } from "./cards-data.js";
import { buildCardBox } from "./card-face-display.js";
import { createCardDetailButton, createModalCloseX } from "./ui-helpers.js";
// 🔴【#912・続き938】絵文字をやめて線画のアイコンにする（何も import しない葉）。
import { setIcon } from "./ui-icons.js";
import { isCardArrivalModalPersistent } from "./admin.js";
import { t } from "./ui-text.js"; // UI英語化フェーズ13
// 🔴【#928・続き972】キープの並びは**共有の葉**で数える（手札効果の拡大カードも
//   まったく同じ場所に出るので、別々に数えると重なって読めなくなる）。
import { keepModal, releaseKeptModal } from "./kept-modals.js";

function getDurationMs() {
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--card-arrival-modal-duration").trim();
  const seconds = parseFloat(raw);
  return (Number.isNaN(seconds) ? 3 : seconds) * 1000;
}

let currentModal = null;
let currentTimer = null;
// 【#411】フェードで消えつつあるもの。次の到達が来たら、重なって見えないよう即座に片付ける
// （このモーダルは右上の同じ場所に出るので、消えかけと新しいものが並ぶと紛らわしい）。
const FADE_OUT_MS = 300; // style.css の .card-arrival-modal の transition と合わせる
const fadingModals = new Set();
function removeFadingModals() {
  for (const m of fadingModals) m.remove();
  fadingModals.clear();
}

// ユーザー要望2026-08-08「到達カードモーダルはターン終了で消えるが、まだ読みたい人もいる。
// 『キープ』ボタンを新設し、押したらそのカードはターンを跨いでも消えないように」。キープした
// モーダルはcurrentModal管理から外し（自動消滅・ターン終了の一括クローズ・次の到達での置き換えの
// 対象外にし）、✕で手動で閉じるまで残す。複数キープした時に重ならないよう縦に少しずつずらす。
// 🔴【#928・続き972】並びの管理は src/kept-modals.js へ移した（手札効果の拡大カードと共有）。

// ユーザー要望「ターンを終了したら、出っ放しの到達拡大モーダルがあれば全員閉じるように
// してください」への対応。デフォルトでは消えない設定（isCardArrivalModalPersistent）の
// ため、効果処理中に見ながら操作している間はよいが、ターンが終わっても開いたままだと
// 次のプレイヤーの邪魔になる。main.js側がturnPlayerの変化（＝全クライアントに同期される
// タイミング）を検知して呼ぶ。
// 【#411・2026-10-24】`fade: true` を渡すと、ぱっと消さずに**出てきた時と同じ動きで**
// 引っ込める（ユーザー要望「ターン切り替え時、右の拡大カードをフェードアウトで片付けたい」）。
// 仕組みは新しく作っていない——このモーダル自身が持っている `dismiss()` と同じ
// 「`show` を外して 300ms 後に取り除く」をそのまま使う（CSSの transition も同じ 0.3s）。
// ⚠ **対局を畳んでホームへ戻る時は fade を渡さない**（`dismissAllInGameTransientUi`）。
// あちらは「残るとホーム画面に被る」ための後始末なので、消えるまで待つ意味が無い。
export function hideCardArrivalModalImmediately({ fade = false } = {}) {
  if (!currentModal) return;
  clearTimeout(currentTimer);
  const modal = currentModal;
  currentModal = null; // 先に手放す（次の到達がこれを掴まないように）
  if (!fade) {
    modal.remove();
    return;
  }
  modal.classList.remove("show");
  fadingModals.add(modal);
  setTimeout(() => {
    modal.remove();
    fadingModals.delete(modal);
  }, FADE_OUT_MS);
}

// options.showAddToHand: 到達した駒の持ち主が自分自身の時だけtrue（main.jsのtriggerCardArrival
// 側で判定済み、ここでは受け取った真偽値をそのまま反映するだけ）。
// options.onAddToHand: ボタンを押した時に呼ぶコールバック（実際の状態変更・同期はmain.js側の
// 責務、このモジュールはUIの表示に徹する）。
export function showCardArrivalModal(cardId, options = {}) {
  removeFadingModals(); // 【#411】消えかけが残っていたら先に片付ける
  // 短時間で連続して別のカードに到達した場合、前のモーダルを消して最新のものだけ表示する。
  if (currentModal) {
    clearTimeout(currentTimer);
    currentModal.remove();
    currentModal = null;
  }
  const def = getCardDefinition(cardId);
  const modal = document.createElement("div");
  modal.className = "card-arrival-modal";

  let kept = false; // 「キープ」で残す指定にしたか
  function dismiss() {
    modal.classList.remove("show");
    setTimeout(() => {
      modal.remove();
      if (currentModal === modal) currentModal = null;
      releaseKeptModal(modal);
    }, 300);
  }

  const label = document.createElement("div");
  label.className = "card-arrival-modal-label";
  label.textContent = t("ca.label");
  modal.appendChild(label);

  const box = buildCardBox(cardId, getCardImagePath(cardId));
  box.setAttribute("role", "img");
  box.setAttribute("aria-label", getCardName(def.id) || def.name);
  modal.appendChild(box);

  // 🔴【続き908・案E】アイコンのボタンは**1列に並べる**。モーダルは縦並びなので、
  //   そのまま足すと小さな丸薬が段違いに積まれて「ばらばらに置いた」ように見える。
  //   ⚠ 字のままの「このカードを手札に加える」はこの列に**入れない**（右下のまま）。
  const iconRow = document.createElement("div");
  iconRow.className = "card-arrival-modal-icons";
  modal.appendChild(iconRow);

  const persistent = isCardArrivalModalPersistent();
  if (!persistent) {
    // 自動で消えるのを止めて、手動で✕を押すまで表示し続けられるようにするボタン
    // （デフォルトの「消えない」設定の間は最初から消えないため、このボタン自体が不要）。
    const pinBtn = document.createElement("button");
    pinBtn.className = "card-arrival-modal-pin";
    // 🔴【続き908・案E】**アイコンだけ**にした（ユーザー判断「今の状態のボタンをアイコンに
    //   変える感じ」「カードの絵にアイコンがかぶるのは微妙」＝場所は今のまま・字だけ落とす）。
    //   ⚠ 言葉は消さずに title と読み上げへ移す。絵文字だけでは何のボタンか分からないので、
    //     **触れば名前が出る**ようにしておく。
    setIcon(pinBtn, "pause", t("ca.pin"));
    pinBtn.title = t("ca.pinAria");
    pinBtn.setAttribute("aria-label", t("ca.pinAria"));
    pinBtn.addEventListener("click", (e) => {
      e.stopPropagation(); // モーダル本体のクリックで即座に消えてしまわないように
      clearTimeout(currentTimer);
      pinBtn.remove(); // 止めた後はこのボタン自体は不要（触る/✕でいつでも閉じられる）
    });
    iconRow.appendChild(pinBtn);
  }

  // 🔴【#1028・続き1098】**✕は置かない。** ユーザー指摘「今は数秒で右側に畳まれる仕様だと思います！
  //   あと画面の適当な場所をタップで消えます。なのでバツを押す暇がない？」⇒ 数えたら、勝手に消える
  //   帯4種（手札に加わった知らせ・効果の説明・到達パネル・捨て場めくり）は**どれも**
  //   ①時間で自動的に消える ②帯そのものを押しても消える——つまり **✕でしか閉じられない場面は0件**。
  //   ⚠ **自分で閉じる窓（オプション・ショップ・フレンド等）の✕は残す。** あちらは唯一の出口。
  //   ⓘ #1023「✕が文字にかぶる」の根っこもこれで消えた（続き1089 の padding の手当ても外した）。

  // 🔴【続き903】虫眼鏡＝カードの詳細（効果文・補足・固有効果の印まで読める）。
  // ⚠ 押したら**自動で消えるのを止める**（詳細を読んでいる間に下の札が消えると、
  //   閉じた時に「手札に加える」が無くなる）。
  const detailBtn = createCardDetailButton(cardId, { 前: () => clearTimeout(currentTimer) });
  if (detailBtn) iconRow.appendChild(detailBtn);

  // 「キープ」ボタン（ユーザー要望2026-08-08）。押すと自動消滅タイマーを止め、currentModal管理
  // から外して、ターン終了の一括クローズや次の到達での置き換えの対象外にする（＝ターンを跨いでも
  // ✕で閉じるまで残る）。押した後はボタン自体を消す。
  const keepBtn = document.createElement("button");
  keepBtn.className = "card-arrival-modal-keep";
  // 続き908・案E: アイコンだけ（言葉は title と読み上げへ）。
  // 🔴【#912・続き938】キープ＝**栞**（実寸29pxで画鋲より読みやすい＝ユーザー判断）。
  setIcon(keepBtn, "keep", t("ca.keep"));
  keepBtn.title = t("ca.keepAria");
  keepBtn.setAttribute("aria-label", t("ca.keepAria"));
  keepBtn.addEventListener("click", (e) => {
    e.stopPropagation(); // モーダル本体クリックでの即クローズを防ぐ
    kept = true;
    clearTimeout(currentTimer);
    if (currentModal === modal) currentModal = null; // 管理スロットから外す
    keepModal(modal);
    keepBtn.remove();
    const pin = modal.querySelector(".card-arrival-modal-pin");
    if (pin) pin.remove(); // 「消えないように」はキープに包含されるので不要
    // 🔴🔴【#1039・続き1113】**キープした時だけ✕を出す。**
    //   続き1098（#1028）で「✕でしか閉じられない場面は0件」と数えて✕を外したが、
    //   **ここを数え落としていた**——キープ中は下の本体クリックが `if (!kept)` で
    //   止まるので、時間でも消えず・本体を押しても消えず・✕も無い＝**閉じる道が1つも無い**
    //   （ユーザー報告「キープで左側に移動した到達拡大モーダルがバツボタンがなく消せません」）。
    //   ⚠ **キープしていない間は今までどおり✕を出さない**（#1028 はそのまま守る）。
    //   ⓘ 手札効果の拡大（hand-effect-ui.js）は本体クリックに `kept` の門が無いので、
    //     キープ中でも押せば閉じる＝あちらは直さなくてよい（数えて確かめた）。
    modal.appendChild(createModalCloseX(dismiss));
  });
  iconRow.appendChild(keepBtn);

  // 到達した駒の持ち主が自分自身の時だけ表示する（main.jsのtriggerCardArrivalで判定済み）。
  // 右下に配置（ユーザー指定）。
  if (options.showAddToHand) {
    const addBtn = document.createElement("button");
    addBtn.className = "card-arrival-modal-add-to-hand";
    addBtn.textContent = t("ca.addToHand");
    addBtn.addEventListener("click", (e) => {
      e.stopPropagation(); // モーダル本体のクリックによる即座のdismissを防ぐ
      options.onAddToHand?.();
      dismiss();
    });
    modal.appendChild(addBtn);
  }

  // カードを見ながら到達効果を処理し終えたら、モーダルに触れるだけで閉じられるようにする
  // （「デフォルトは消えない」設定と対になる操作）。ただしキープ中は、誤って本体クリックで
  // 閉じてしまわないよう✕でのみ閉じる。
  modal.addEventListener("click", () => {
    if (!kept) dismiss();
  });

  document.body.appendChild(modal);
  currentModal = modal;
  requestAnimationFrame(() => modal.classList.add("show"));
  if (!persistent) {
    currentTimer = setTimeout(dismiss, getDurationMs());
  }
}
