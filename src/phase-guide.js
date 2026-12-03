// フェイズ案内板: 「ロック」「ハンド」「ムーブ」フェイズを画面右下（他のアイコンボタン
// 群の近く）に、ユーザー提供のアイコン画像で常設表示する。以前はテキストラベルの3項目を
// 画面最下部中央に表示していたが、ユーザーが専用のアイコン画像（ロック/ハンド/ムーブ
// フェイズ.webp）を用意したのに合わせ、他のアイコンボタン（手札シャッフル等）と同じ
// 「アイコン+キャプション、ホバーで簡易説明・キャプションクリックで詳細説明」の見た目・
// 操作感に統一し、位置も右下へ引っ越した（icon-action-button.jsの共通部品をそのまま流用）。
// 現時点ではstate.jsに「今どのフェイズか」という状態が無いため、あくまで静的な案内として
// 実装する（強制力なし、自己申告のPhase1方針のまま）。将来、効果処理の全自動化にあわせて
// フェイズ状態を持たせた時、この案内板の該当ボタンを発光させる形で「今のフェイズ」を
// 示せるようにする想定（そのための土台として、ボタンをフェイズidで識別できるようにしてある）。

import { buildIconButtonContent, wireIconButtonClick, openIconDetailModal } from "./icon-action-button.js";
import { isAutoPhaseSkipEnabled, setAutoPhaseSkipEnabled } from "./auto-phase-skip-setting.js";
import { t } from "./ui-text.js";
import { onLangChange } from "./i18n.js";
import { openSummarySheet } from "./summary-sheet.js";
import {
  isAnytimeInterruptOptedOut,
  setAnytimeInterruptOptedOut,
  onAnytimeInterruptOptedOutChange,
} from "./anytime-interrupt-setting.js";

// tutorial.jsのチュートリアル手順・help.jsの静的ヘルプからも共有される（説明文の二重管理を
// 避ける）。多言語化のため、表示文は ui-text.js のキーで持ち、下の phaseLabel/phaseShort/
// phaseDetail/phaseTitle を通して現在の言語で解決する（tutorial.js/help.js もこの関数を使う）。
// ムーブフェイズの detail は行動ごとに絵文字見出し（🚶移動/🤝接触/📥その他）を付けて短文に
// 分割してある（読みやすさのため）。
// ⚠ **同じ名前の PHASES が phase-automation.js にもあるが、別物。**
//   こちら: 案内板のボタンを作るための**オブジェクト**の配列。
//   あちら: フェイズidの**文字列**の配列（進む順）。取り違えに注意。
// 🔴【#925・続き954】ユーザー指示「ロックハンドムーブのアイコンを作り直して」。
// 元の3枚（*-phase.webp）は **白い菱形の額縁が絵の約8割**を占めていて、違いを作る中身
// （鍵／カード／立方体）が2割しかなかった。実際に出る大きさ（スマホ47px・PC28px）では
// 3つとも「白い菱形」にしか見えない＝一目で見分けられない、というのが報告の中身だった。
// ⇒ 額縁をやめ、**輪郭そのものを変えた**（南京錠／扇に広げた手札／マスを飛び越える弧）。
//   他の操作アイコン（draw.svg・end-turn.svg 等）と同じ作法でそろえてある
//   ＝ viewBox 256・白の線＋金のアクセント・線は丸端。
// ⚠ **古い *-phase.webp は消さない。** 利用者の端末のキャッシュに古いコードが残っていると
//   404 になる（公開済みのものは消さない＝作業ルールと同じ考え方）。
export const PHASES = [
  { id: "lock", icon: "assets/icons/lock-phase.svg", labelKey: "phase.lock.label", shortKey: "phase.lock.short", detailKeys: ["phase.lock.d1", "phase.lock.d2"] },
  { id: "hand", icon: "assets/icons/hand-phase.svg", labelKey: "phase.hand.label", shortKey: "phase.hand.short", detailKeys: ["phase.hand.d1", "phase.hand.d2"] },
  { id: "move", icon: "assets/icons/move-phase.svg", labelKey: "phase.move.label", shortKey: "phase.move.short", detailKeys: ["phase.move.d1", "phase.move.d2", "phase.move.d3", "phase.move.d4", "phase.move.d5", "phase.move.d6", "phase.move.d7"] },
];

// フェイズの表示文を現在の言語で解決する（phase-guide.js/tutorial.js/help.js 共用）。
export function phaseLabel(phase) { return t(phase.labelKey); }
export function phaseShort(phase) { return t(phase.shortKey); }
export function phaseDetail(phase) { return phase.detailKeys.map((k) => t(k)); }
export function phaseTitle(phase) { return t("phase.titleSuffix", { label: t(phase.labelKey) }); }

// 言語切替時にキャプション・ツールチップを差し替えられるよう参照を持っておく
// （フェイズ案内板のボタン群は一度だけ生成され、通常のrender()では作り直されないため）。
const phaseButtonRefs = [];
let autoSkipSyncFn = null;

function buildPhaseButton(phase) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = `phase-guide-${phase.id}-button`;
  btn.dataset.phase = phase.id;
  const { captionEl, tooltipEl } = buildIconButtonContent(btn, { icon: phase.icon, tooltip: phaseShort(phase) });
  captionEl.textContent = phaseLabel(phase);
  wireIconButtonClick(btn, {
    // detailTitle/detailParagraphs を関数で渡す＝開く瞬間に現在の言語で解決される。
    detailTitle: () => phaseTitle(phase),
    detailParagraphs: () => phaseDetail(phase),
    // ユーザー要望「フェイズ案内板の詳細説明についてアイコンをクリックでも表示される
    // ようにしてほしい」。icon-action-button.jsの共通部品は本来「アイコン=実際の操作、
    // キャプション文字=詳細説明」という役割分担だが、このボタン群には実行すべき操作が
    // 元々無い（案内専用）。他のボタン（1枚ドロー等）と違ってicon-action-button.js側の
    // 共通挙動を変える必要は無く、このボタンだけonAction（アイコンクリック時）でも
    // キャプションクリックと同じ詳細モーダルを開けばよい。
    onAction: () => openIconDetailModal(phaseTitle(phase), phaseDetail(phase)),
  });
  phaseButtonRefs.push({ phase, captionEl, tooltipEl });
  return btn;
}

// ユーザー要望「自動フェイズスキップのオン/オフボタンを、フェイズ案内板のロックアイコンの
// 左隣に新設したい。ONなら今まで通り自動でフェイズを送る、OFFなら自分でスキップを押すまで
// 送らない（ロックできる手札が無いこと等を相手に悟られないため）」。スキップボタンは
// バー末尾（右側）にappendされるため、この常設トグルはバー先頭（左側）に置いて干渉を避ける。
function buildAutoSkipToggleButton() {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "phase-auto-skip-toggle";
  btn.classList.add("icon-action-button", "phase-auto-skip-toggle");

  const iconWrap = document.createElement("span");
  iconWrap.className = "icon-action-button-icon-wrap";
  // 🔴【続き961】ユーザー要望「自動送りオンオフもデザインを変えようか！」。元は**絵文字の ⏭**で、
  //   石と金の彫りでそろったバーの中で**ここだけスマホの絵文字**だった（続き958 のサマリーと同じ形）。
  // 🔴 **ON と OFF で絵そのものを変える。** それまで状態を伝えていたのは**緑枠／赤枠**と
  //   10px の ON/OFF の印だけ——**緑と赤は色の見分けが付きにくい人にはいちばん分かりにくい**
  //   組み合わせなので、「斜線が掛かっているか」という**形の違い**を足した（見た目だけの話ではない）。
  const glyph = document.createElement("img");
  glyph.className = "icon-action-button-icon-img phase-auto-skip-toggle-glyph";
  glyph.alt = "";
  const stateBadge = document.createElement("span");
  stateBadge.className = "phase-auto-skip-toggle-state";
  iconWrap.appendChild(glyph);
  iconWrap.appendChild(stateBadge);

  const caption = document.createElement("span");
  caption.className = "icon-action-button-caption";
  caption.textContent = t("phase.autoSkip.caption");

  btn.appendChild(iconWrap);
  btn.appendChild(caption);

  const sync = () => {
    const on = isAutoPhaseSkipEnabled();
    glyph.src = on ? "assets/icons/auto-skip.svg" : "assets/icons/auto-skip-off.svg";
    btn.classList.toggle("is-on", on);
    btn.classList.toggle("is-off", !on);
    stateBadge.textContent = on ? "ON" : "OFF";
    caption.textContent = t("phase.autoSkip.caption");
    btn.title = on ? t("phase.autoSkip.titleOn") : t("phase.autoSkip.titleOff");
  };
  btn.addEventListener("click", () => {
    setAutoPhaseSkipEnabled(!isAutoPhaseSkipEnabled());
    sync();
  });
  autoSkipSyncFn = sync;
  sync();
  return btn;
}

// 言語切替時に、生成済みのフェイズ案内ボタンのキャプション・ツールチップを差し替える。
function refreshPhaseGuideLabels() {
  for (const ref of phaseButtonRefs) {
    ref.captionEl.textContent = phaseLabel(ref.phase);
    ref.tooltipEl.textContent = phaseShort(ref.phase);
  }
  if (autoSkipSyncFn) autoSkipSyncFn();
  if (summaryLabelSyncFn) summaryLabelSyncFn();
  if (interruptToggleSyncFn) interruptToggleSyncFn();
}

// 【続き583・ユーザー要望】「サマリーを見るボタンを右下の自動送りボタンの左隣に新設する
// のはどう？」。実物に入っている早見表（表＝自分のターンの流れ／裏＝原則とゲート侵攻）を
// 遊びながら確かめられるようにする。見た目は他のアイコンボタンと揃える。
function buildSummaryButton() {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "phase-summary-button";
  btn.classList.add("icon-action-button", "phase-summary-button");
  const iconWrap = document.createElement("span");
  iconWrap.className = "icon-action-button-icon-wrap";
  // 🔴【続き958】ユーザー指摘「サマリーアイコンも変えたい」。元は**絵文字の 📋**で、
  //   石と金の彫りで揃ったバーの中で**ここだけスマホの絵文字**が混ざっていた。
  //   ⇒ 他の3つ（ロック／ハンド／ムーブ）と同じ作法の絵に差し替える。
  //   ⚠ 構造も同じにする（img.icon-action-button-icon-img）＝大きさの決まりを共有できる。
  const glyph = document.createElement("img");
  glyph.className = "icon-action-button-icon-img";
  glyph.src = "assets/icons/summary.svg";
  glyph.alt = "";
  iconWrap.appendChild(glyph);
  const caption = document.createElement("span");
  caption.className = "icon-action-button-caption";
  caption.textContent = t("summary.caption");
  btn.appendChild(iconWrap);
  btn.appendChild(caption);
  btn.title = t("summary.title");
  btn.addEventListener("click", () => openSummarySheet());
  summaryLabelSyncFn = () => {
    caption.textContent = t("summary.caption");
    btn.title = t("summary.title");
  };
  return btn;
}
let summaryLabelSyncFn = null;

// 🔴【#593・2026-11-12】ユーザー要望「割り込みのオフを、モーダルが出る前からオフに
//   できた方が良い。**割り込みカードを手に入れたときから**サマリーボタンの隣にオンオフ
//   ボタン出現させるのはどう？」。
//   ⚠ **持っていない間は出さない**（押しても何も変わらないボタンを常に見せない）。
//     出す／隠すは main.js の render() から setAnytimeInterruptToggleAvailable で切り替える。
//   ⚠ 表示は反転している（ボタンの ON ＝ 割り込みを出す ＝ optedOut が false）。
let interruptToggleBtn = null;
let interruptToggleSyncFn = null;
let interruptToggleAvailable = false;
function applyInterruptToggleVisibility() {
  if (!interruptToggleBtn) return;
  // 切っている間は、持っていなくても出し続ける（戻す道が消えてしまわないように）。
  const 出す = interruptToggleAvailable || isAnytimeInterruptOptedOut();
  interruptToggleBtn.style.display = 出す ? "" : "none";
}
export function setAnytimeInterruptToggleAvailable(on) {
  const next = !!on;
  if (next === interruptToggleAvailable) return;
  interruptToggleAvailable = next;
  applyInterruptToggleVisibility();
}
function buildAnytimeInterruptToggleButton() {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "anytime-interrupt-toggle";
  btn.classList.add("icon-action-button", "phase-auto-skip-toggle", "anytime-interrupt-toggle");
  const iconWrap = document.createElement("span");
  iconWrap.className = "icon-action-button-icon-wrap";
  // 🔴【続き961】こちらも同じ作法へ（①参照）。**バーに絵文字を1つだけ残さない**
  //   ——6つ並ぶうち1つだけ絵文字だと、そこだけ貼り付けたように見える。
  const glyph = document.createElement("img");
  glyph.className = "icon-action-button-icon-img phase-auto-skip-toggle-glyph";
  glyph.alt = "";
  const stateBadge = document.createElement("span");
  stateBadge.className = "phase-auto-skip-toggle-state";
  iconWrap.appendChild(glyph);
  iconWrap.appendChild(stateBadge);
  const caption = document.createElement("span");
  caption.className = "icon-action-button-caption";
  btn.appendChild(iconWrap);
  btn.appendChild(caption);
  const sync = () => {
    const on = !isAnytimeInterruptOptedOut();
    glyph.src = on ? "assets/icons/interrupt-bell.svg" : "assets/icons/interrupt-bell-off.svg";
    btn.classList.toggle("is-on", on);
    btn.classList.toggle("is-off", !on);
    stateBadge.textContent = on ? "ON" : "OFF";
    caption.textContent = t("game.anytime.toggleCaption");
    btn.title = on ? t("game.anytime.toggleTitleOn") : t("game.anytime.toggleTitleOff");
    applyInterruptToggleVisibility();
  };
  btn.addEventListener("click", () => {
    setAnytimeInterruptOptedOut(!isAnytimeInterruptOptedOut());
  });
  // モーダルの中の「今後このモーダルを出さない」で切られた時も追いつく（同じ1つの状態）。
  onAnytimeInterruptOptedOutChange(sync);
  interruptToggleBtn = btn;
  interruptToggleSyncFn = sync;
  sync();
  return btn;
}

export function initPhaseGuide() {
  const bar = document.createElement("div");
  bar.id = "phase-guide-bar";
  bar.appendChild(buildSummaryButton()); // 自動送りのさらに左隣（バー先頭）
  bar.appendChild(buildAnytimeInterruptToggleButton()); // 【#593】サマリーの隣
  bar.appendChild(buildAutoSkipToggleButton()); // ロックアイコンの左隣
  for (const phase of PHASES) {
    bar.appendChild(buildPhaseButton(phase));
  }
  document.body.appendChild(bar);
  onLangChange(refreshPhaseGuideLabels);
}
