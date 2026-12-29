// マイデッキ編成の画面全体ページ（モーダルではないフルスクリーンページ）。
// ユーザー要望2026-08-11: MTGAのデッキ編集画面風に刷新。上＝所持カードのコレクション
// （アート表示＋所持◇ピップ、クリックで1枚追加／右クリックで1枚削除）、下＝現在のデッキ
// （色順に並ぶ ×N のミニカード、クリックで1枚削除）、上部バーに合計・有効判定・「完了」。
// 検証（7枚以上・同名7まで・所持超過・スペシャルの3:1税）と保存は my-deck.js のまま活かす。

import { isUiV2 } from "./ui-v2.js";
import { dressPageWorld } from "./page-world.js"; // 【続き1211】荒野のページ
import { getCardImagePath, getCardDefinition } from "./cards-data.js";
import { setIconLabel } from "./ui-icons.js";
import { decoImage } from "./piece-deco-data.js";
import { trailImage } from "./piece-trail-data.js";
import { getCardName, getCardNote } from "./card-text.js"; // UI英語化フェーズ10: 表示用のカード名

// 表示用のカード名（英語のカードテキストがあればそれ、無ければ日本語の原名）。
function cardDisplayName(cardId) {
  return getCardName(cardId) || getCardDefinition(cardId)?.name || "";
}
import { t } from "./ui-text.js"; // UI英語化フェーズ9
import { buildCardBox, paintCardFace, showCardFace } from "./card-face-display.js";
import { openCardNoteModal } from "./card-note-modal.js"; // 🔴【#743・続き808】写しをここへ移した
import { syncFullScreenPageActive } from "./option-area.js";
import { startDeckBuilderTutorial, maybeAutoStartDeckBuilderTutorial, closeDeckBuilderTutorial } from "./deck-builder-tutorial.js";
import {
  getDeckableCards,
  getOwnedCount,
  maxCopiesFor,
  isSpecialDeckCard,
  validateDeck,
  getDeckById,
  saveDeck,
  FIRST_COLORS,
  NOIR_FIRST_COLOR,
  MIN_DECK_SIZE,
  SPECIAL_TAX_RATIO,
} from "./my-deck.js";
import { CARD_COLOR_ORDER } from "./card-sort.js";
// 🔴【#761】パックで手に入れた札も候補に出すようになったので、**持ち物がサーバーから
//   届いた時に並べ直す**。届く前に開くと（通信は非同期）リメイクの19種だけが並ぶ。
import { onCardPacksChange } from "./card-packs.js";
// デッキごとの駒スキン・ペット・裏面の選択に使うピッカー（onSelectでグローバルを変えず値だけ
// 受け取る）は、クリック時に動的importする。静的importにすると piece-skins→shop-content→
// piece-skins の循環でモジュール評価順が崩れ、SKIN_VARIANTS のTDZ→起動時ブラックスクリーンに
// なるため（[[circular-import-tdz-and-no-cache-bust]]。実際にハーネスで発生を確認）。
// サムネイル用の値も同様に、必要な軽い分だけインライン化／pet-skinsは遅延ロードする。

// カード裏面画像のパス（card-back-skins.js backImagePath と同じロジックをインライン化して
// 静的importを避ける）。
function backPathFor(idx) {
  const suffix = idx === 0 ? "" : `-${idx}`;
  const ext = idx === 0 || idx === 10 ? "webp" : "png";
  return `assets/cards/back-normal${suffix}.${ext}`;
}
// ペットのサムネ用に pet-skins を遅延ロードして保持（{ PET_OPTIONS, petSpriteSrc }）。
let petMod = null;

// ファースト色のチップ表示色。
const MDB_COLOR_HEX = {
  red: "#c70025",
  orange: "#ee781f",
  yellow: "#fabe00",
  green: "#22ac38",
  blue: "#1bb8ce",
  pink: "#f19ec2",
  purple: "#915da3",
};

// デッキ一覧の並び順（色→スペシャル）。MTGAのように種類ごとにまとめて見せる。
// 🔴【続き740】色の順は src/card-sort.js に1つだけ置いた（同じ表が3か所にあった）。
const COLOR_ORDER = CARD_COLOR_ORDER;

let overlayEl = null;
let collectionEl = null;
let deckListEl = null;
let deckCaseEl = null; // デッキの箱（立体ケース）。カードをドロップすると箱絵になる
let summaryEl = null;
let saveBtn = null;
let nameInput = null;
let settingsEl = null;
let toastTimer = null;
// 編集中のデッキ（メタ情報。cardsはworkingDeckで別管理し、保存時に合流）。
let currentDeck = null;
// 編集中のデッキ（{ [cardId]: count }）。開いた時点でのgetMyDeck()のコピーを編集し、保存で確定。
let workingDeck = {};
// cardId → コレクションカードのDOM（変更時に状態だけ更新するため保持）。
const collectionTiles = new Map();
let 購読をやめる = null; // 持ち物の変化の購読（#761）

function countOf(cardId) {
  return Number(workingDeck[cardId]) || 0;
}

function setCount(cardId, next) {
  const clamped = Math.max(0, Math.min(next, maxCopiesFor(cardId)));
  if (clamped <= 0) delete workingDeck[cardId];
  else workingDeck[cardId] = clamped;
}

function addCard(card) {
  const before = countOf(card.id);
  setCount(card.id, before + 1);
  if (countOf(card.id) === before) {
    showToast(t("mdb.tooMany", { card: cardDisplayName(card.id), max: maxCopiesFor(card.id) }));
    return;
  }
  onDeckChanged();
}

function removeCard(card) {
  if (countOf(card.id) <= 0) return;
  setCount(card.id, countOf(card.id) - 1);
  onDeckChanged();
}

function showToast(msg) {
  if (!overlayEl) return;
  let toast = overlayEl.querySelector("#my-deck-page-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "my-deck-page-toast";
    overlayEl.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast?.classList.remove("is-visible"), 2200);
}

// ── ホバー拡大プレビュー・右クリックのカード補足（ゲーム画面と同等。ユーザー要望2026-08-11）──
let previewEl = null;
function getPreviewEl() {
  if (!previewEl) {
    previewEl = document.createElement("div");
    previewEl.id = "mdb-preview";
    const face = document.createElement("div");
    face.className = "mdb-preview-face";
    previewEl.appendChild(face);
    document.body.appendChild(previewEl);
  }
  return previewEl;
}
function showPreview(cardId, x, y) {
  const p = getPreviewEl();
  showCardFace(p.querySelector(".mdb-preview-face"), cardId, getCardImagePath(cardId));
  p.classList.add("is-visible");
  movePreview(x, y);
}
function movePreview(x, y) {
  if (!previewEl) return;
  const w = previewEl.offsetWidth || 240;
  const h = previewEl.offsetHeight || 240;
  const pad = 18;
  let left = x + pad;
  let top = y - h / 2;
  if (left + w > window.innerWidth - 6) left = x - w - pad;
  if (left < 6) left = 6;
  if (top < 6) top = 6;
  if (top + h > window.innerHeight - 6) top = window.innerHeight - h - 6;
  previewEl.style.left = `${left}px`;
  previewEl.style.top = `${top}px`;
}
function hidePreview() {
  previewEl?.classList.remove("is-visible");
}
// カード要素にホバー拡大を付ける共通処理。
function attachHoverPreview(el, cardId) {
  el.addEventListener("mouseenter", (e) => showPreview(cardId, e.clientX, e.clientY));
  el.addEventListener("mousemove", (e) => movePreview(e.clientX, e.clientY));
  el.addEventListener("mouseleave", hidePreview);
}

let noteMenuEl = null;
function hideNoteMenu() {
  noteMenuEl?.remove();
  noteMenuEl = null;
}
function showNoteMenu(cardId, x, y) {
  hideNoteMenu();
  hidePreview();
  noteMenuEl = document.createElement("div");
  noteMenuEl.id = "mdb-note-menu";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "mdb-note-menu-btn";
  btn.textContent = t("mydeckbuilder.L166");
  btn.addEventListener("click", () => {
    hideNoteMenu();
    showCardNoteModal(cardId);
  });
  noteMenuEl.appendChild(btn);
  document.body.appendChild(noteMenuEl);
  const w = noteMenuEl.offsetWidth || 170;
  const h = noteMenuEl.offsetHeight || 44;
  noteMenuEl.style.left = `${Math.min(x, window.innerWidth - w - 6)}px`;
  noteMenuEl.style.top = `${Math.min(y, window.innerHeight - h - 6)}px`;
  // メニュー外クリック／右クリックで閉じる（次のイベントで）。
  setTimeout(() => {
    document.addEventListener("click", hideNoteMenu, { once: true });
    document.addEventListener("contextmenu", hideNoteMenu, { once: true });
  }, 0);
}
// 右クリックで補足メニュー→カード補足モーダル（ゲーム画面の showCardNoteModal と同じ見た目。
// #card-note-modal* のCSSを流用）。
// 🔴【#743・続き808】**中身は src/card-note-modal.js へ移した**——パックの画面からも
//   同じ札を出すことになったので、3つ目の写しを作らないため（2か所に書くとズレる）。
function showCardNoteModal(cardId) {
  openCardNoteModal(cardId);
}

// ── コレクション（上段） ─────────────────────────────────────────────────
function buildCollectionCard(card) {
  const tile = document.createElement("button");
  tile.type = "button";
  tile.className = "mdb-col-card";
  tile.dataset.cardId = card.id;
  if (isSpecialDeckCard(card.id)) tile.classList.add("is-special");
    tile.title = t("mdb.addCard", { card: cardDisplayName(card.id) });

  const art = document.createElement("div");
  art.className = "mdb-col-card-art";
  art.appendChild(buildCardBox(card.id, getCardImagePath(card.id)));

  if (isSpecialDeckCard(card.id)) {
    const sp = document.createElement("span");
    sp.className = "mdb-col-card-sp";
    sp.textContent = "SP";
    sp.title = t("mydeckbuilder.L243");
    art.appendChild(sp);
  }
  const countBadge = document.createElement("span");
  countBadge.className = "mdb-col-card-count";
  art.appendChild(countBadge);
  tile.appendChild(art);

  // 所持枚数ぶんの◇ピップ（MTGA風）。デッキに入っている枚数ぶんを点灯させる。
  const pips = document.createElement("div");
  pips.className = "mdb-col-card-pips";
  const owned = getOwnedCount(card.id);
  for (let i = 0; i < owned; i++) {
    const pip = document.createElement("span");
    pip.className = "mdb-col-card-pip";
    pips.appendChild(pip);
  }
  tile.appendChild(pips);

  const name = document.createElement("div");
  name.className = "mdb-col-card-name";
  // ⚠ `card.name` ではなく表示用の名前（英語のときに def.name だと日本語のまま出る）。
  name.textContent = cardDisplayName(card.id);
  tile.appendChild(name);

  // 左クリックで追加。右クリックはカード補足メニュー。ホバーで拡大プレビュー（ゲーム画面と同等）。
  tile.addEventListener("click", () => addCard(card));
  tile.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    showNoteMenu(card.id, e.clientX, e.clientY);
  });
  makeCardDraggable(tile, card.id); // 箱へドラッグすると箱絵になる（デッキに入っている必要あり）
  attachHoverPreview(tile, card.id);

  collectionTiles.set(card.id, tile);
  refreshCollectionCard(card);
  return tile;
}

function refreshCollectionCard(card) {
  const tile = collectionTiles.get(card.id);
  if (!tile) return;
  const n = countOf(card.id);
  const max = maxCopiesFor(card.id);
  tile.classList.toggle("is-in-deck", n > 0);
  tile.classList.toggle("is-maxed", n >= max);
  const badge = tile.querySelector(".mdb-col-card-count");
  if (badge) {
    badge.textContent = n > 0 ? `×${n}` : "";
    badge.classList.toggle("is-visible", n > 0);
  }
  const pipEls = tile.querySelectorAll(".mdb-col-card-pip");
  pipEls.forEach((pip, i) => pip.classList.toggle("is-lit", i < n));
}

// ── コレクション（上段） ─────────────────────────────────────────────────
// 🔴【#761】**持ち物が届いたら建て直す。** 顔ぶれそのものが変わる（持っている札だけを
//   並べる）ので、1枚ずつ直す refreshCollectionCard では足りない。
function rebuildCollection() {
  if (!collectionEl) return;
  hidePreview(); // 作り直すので、古い拡大プレビューは消しておく
  collectionEl.innerHTML = "";
  collectionTiles.clear();
  for (const card of getDeckableCards()) collectionEl.appendChild(buildCollectionCard(card));
}

// ── 現在のデッキ（下段） ─────────────────────────────────────────────────
function rebuildDeckList() {
  if (!deckListEl) return;
  deckListEl.innerHTML = "";
  const cards = getDeckableCards()
    .filter((c) => countOf(c.id) > 0)
    .sort((a, b) => COLOR_ORDER.indexOf(a.color) - COLOR_ORDER.indexOf(b.color));
  if (cards.length === 0) {
    const empty = document.createElement("div");
    empty.className = "mdb-deck-empty";
    empty.textContent = t("mydeckbuilder.L307");
    deckListEl.appendChild(empty);
    return;
  }
  for (const card of cards) {
    const n = countOf(card.id);
    const entry = document.createElement("button");
    entry.type = "button";
    entry.className = "mdb-deck-entry";
    if (isSpecialDeckCard(card.id)) entry.classList.add("is-special");
    entry.setAttribute("aria-label", t("mdb.removeCard", { card: cardDisplayName(card.id) }));

    const art = document.createElement("div");
    art.className = "mdb-deck-entry-art";
    art.appendChild(buildCardBox(card.id, getCardImagePath(card.id)));
    const cnt = document.createElement("span");
    cnt.className = "mdb-deck-entry-count";
    cnt.textContent = `×${n}`;
    art.appendChild(cnt);
    // 立体ケースの表紙（メインカード）を選ぶ★トグル（ユーザー要望2026-08-12）。クリックで設定/解除。
    const star = document.createElement("span");
    star.className = "mdb-deck-entry-main";
    const isMain = !!currentDeck && currentDeck.mainCardId === card.id;
    star.classList.toggle("is-main", isMain);
    star.textContent = isMain ? "★" : "☆";
    star.title = t("mydeckbuilder.L336");
    star.addEventListener("click", (e) => {
      e.stopPropagation(); // カード除去（entryのclick）を発火させない
      if (!currentDeck) return;
      currentDeck.mainCardId = currentDeck.mainCardId === card.id ? null : card.id;
      rebuildDeckList();
      refreshDeckCase(); // 箱絵にも即反映（★での設定/解除とドラッグの結果を揃える）
    });
    art.appendChild(star);
    entry.appendChild(art);

    const nm = document.createElement("div");
    nm.className = "mdb-deck-entry-name";
    nm.textContent = getCardName(card.id) || card.name; // 🔴【#1068】英語表示では英語名
    entry.appendChild(nm);

    entry.addEventListener("click", () => removeCard(card));
    entry.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      showNoteMenu(card.id, e.clientX, e.clientY);
    });
    makeCardDraggable(entry, card.id); // 箱へドラッグすると箱絵になる
    attachHoverPreview(entry, card.id);
    deckListEl.appendChild(entry);
  }
}

// ── サマリー（上部バー）＋保存 ───────────────────────────────────────────
function refreshSummary() {
  if (!summaryEl) return;
  const result = validateDeck(workingDeck);
  summaryEl.innerHTML = "";

  const counts = document.createElement("div");
  counts.className = "mdb-summary-counts";
  counts.innerHTML =
    `<span class="mdb-summary-total"><b>${result.total}</b><small>${t("mdb.cards")}</small></span>` +
    `<span class="mdb-summary-sub">${t("mdb.summarySub", { normal: result.nonSpecialCount, special: result.specialCount })}</span>`;
  summaryEl.appendChild(counts);

  const status = document.createElement("div");
  status.className = "mdb-summary-status " + (result.ok ? "is-ok" : "is-ng");
  if (result.ok) {
    status.textContent = t("mydeckbuilder.L379");
  } else {
    const ul = document.createElement("ul");
    ul.className = "mdb-summary-errors";
    for (const e of result.errors) {
      const li = document.createElement("li");
      li.textContent = e;
      ul.appendChild(li);
    }
    status.appendChild(ul);
  }
  summaryEl.appendChild(status);

  if (saveBtn) saveBtn.disabled = !result.ok;
}

// 追加/削除のたびに、変わったカードのコレクション表示・デッキ一覧・サマリーを更新する。
function onDeckChanged() {
  hidePreview(); // クリックで要素が作り直されるので、古い拡大プレビューは消しておく
  for (const card of getDeckableCards()) refreshCollectionCard(card);
  rebuildDeckList();
  refreshSummary();
  refreshDeckCase(); // 箱絵（最多枚数のカードに自動追従するため、枚数が変わるたびに描き直す）
}

// ── デッキの箱（立体ケース）の表示と、箱絵カードのドラッグ設定 ──────────────────
// ユーザー要望2026-08-28「マイデッキ編集画面に、マイデッキの箱絵を追加したいです。箱にカードを
// ドラックすると箱絵がそのカードになるようにしたい」。箱の見た目はマイデッキ一覧・マイページと
// 同じ部品（my-deck-list.js の buildDeckCaseArt）を使い回す。
// ハマりどころ: my-deck-list.js はこのファイル(openMyDeckBuilder)をimportしているため、静的に
// importし返すと循環importになる（このプロジェクトで実際にTDZ→起動時ブラックスクリーンを
// 起こした構図。冒頭のコメント参照）。必要になった時に動的importで取りに行く。
let buildDeckCaseArtFn = null;
async function ensureDeckCaseArtFn() {
  if (!buildDeckCaseArtFn) {
    const mod = await import("./my-deck-list.js");
    buildDeckCaseArtFn = mod.buildDeckCaseArt;
  }
  return buildDeckCaseArtFn;
}

function refreshDeckCase() {
  if (!deckCaseEl) return;
  if (!buildDeckCaseArtFn) {
    // 初回だけ非同期。取得できたらこの関数を呼び直す（その時にはもう同期で描ける）。
    ensureDeckCaseArtFn().then(() => refreshDeckCase()).catch((err) => console.error("buildDeckCaseArt import failed", err));
    return;
  }
  deckCaseEl.querySelector(".mdl-deck-art")?.remove();
  // 編集中の枚数(workingDeck)を反映した仮のデッキで描く（保存前でも見た目が追従するように）。
  const deckForArt = {
    ...currentDeck,
    cards: workingDeck,
    mainCardId: currentDeck?.mainCardId ?? null,
    firstColor: currentDeck?.firstColor ?? null,
  };
  deckCaseEl.insertBefore(buildDeckCaseArtFn(deckForArt), deckCaseEl.firstChild);
}

// 箱絵にするカードを決める（ドラッグ＆ドロップ／★トグルの共通処理）。
function setDeckCoverCard(cardId) {
  if (!cardId || !currentDeck) return;
  // deck.mainCardId は「実際にデッキに入っているカード」だけが有効（my-deck.js の normalizeDeck が
  // 入っていないカードを保存時に捨てる）。所持カード一覧から未投入のカードを落とされた時は、
  // 黙って無視せず理由を伝える。
  if ((workingDeck[cardId] ?? 0) <= 0) {
    showToast(t("mydeckbuilder.L445"));
    return;
  }
  currentDeck.mainCardId = cardId;
  showToast(t("mdb.boxArtSet", { card: cardDisplayName(cardId) || t("mdb.card") }));
  rebuildDeckList(); // ★/☆の表示を更新
  refreshDeckCase();
}

// カードのタイルをドラッグ可能にする（箱へのドロップ用）。タッチ端末ではHTML5のドラッグが
// 効かないため、従来どおり★トグルからも設定できるようにしてある。
function makeCardDraggable(el, cardId) {
  el.draggable = true;
  el.addEventListener("dragstart", (e) => {
    e.dataTransfer?.setData("text/plain", cardId);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
  });
}

// ── デッキ設定（ファースト色・駒スキン・ペット・裏面。ユーザー要望2026-08-11）────────
// ⚠ 黒（ノワール）には番号違いの絵が無い（`assets/pieces/noir.webp` の1枚だけ）。
//   正は piece-skins.js の COLORS_WITHOUT_SKIN_VARIANTS だが、あれを静的 import すると
//   循環する（このファイル上部の注を参照）ので、**条件だけ**を写してある。
function pieceThumbSrc(color, idx) {
  if (color === "noir") return "assets/pieces/noir.webp";
  const c = color || "red"; // 色未定（ランダム）は赤で仮表示
  return idx ? `assets/pieces/${c}-${idx}.webp` : `assets/pieces/${c}.webp`;
}
function refreshSettingsRow() {
  if (!settingsEl || !currentDeck) return;
  settingsEl.querySelectorAll(".mdb-first-pick").forEach((chip) => {
    chip.classList.toggle("is-selected", (chip.dataset.color || "") === (currentDeck.firstColor || ""));
  });
  const pieceImg = settingsEl.querySelector(".mdb-setting-piece img");
  if (pieceImg) pieceImg.src = pieceThumbSrc(currentDeck.firstColor, currentDeck.pieceSkinIndex ?? 0);
  const backImg = settingsEl.querySelector(".mdb-setting-back img");
  if (backImg) backImg.src = backPathFor(currentDeck.cardBackSetIndex ?? 0);
  const petFace = settingsEl.querySelector(".mdb-setting-pet .mdb-setting-face");
  if (petFace) {
    petFace.innerHTML = "";
    const idx = currentDeck.petIndex ?? 0;
    if (petMod) {
      const opt = petMod.PET_OPTIONS[idx] || petMod.PET_OPTIONS[0];
      if (opt?.sprite) {
        const im = document.createElement("img");
        im.src = petMod.petSpriteSrc(opt.sprite, "front", "static");
        im.alt = "";
        petFace.appendChild(im);
      } else {
        if (opt?.emoji) petFace.textContent = opt.emoji;
        else setIconLabel(petFace, "ban", "");
      }
    } else {
      // pet-skins 読み込み前は仮アイコン（読み込み後にrefreshで差し替わる）。
      setIconLabel(petFace, "paw", "");
    }
  }
  for (const [kind, key, 絵] of [
    ["deco", currentDeck.pieceDeco, decoImage],
    ["trail", currentDeck.pieceTrail, trailImage],
  ]) {
    const face = settingsEl.querySelector(`.mdb-setting-${kind} .mdb-setting-face`);
    if (!face) continue;
    face.innerHTML = "";
    if (key) {
      const im = document.createElement("img");
      im.src = 絵(key);
      im.alt = "";
      face.appendChild(im);
    } else setIconLabel(face, key === "" ? "ban" : "people", "");
  }
}
function buildSettingsRow() {
  const wrap = document.createElement("div");
  wrap.id = "mdb-settings";

  // ファースト色（ランダム＋7色）。マイデッキ戦ではこの色のファースト＆駒で戦う。
  const colorSetting = document.createElement("div");
  colorSetting.className = "mdb-setting mdb-setting-color";
  const colorLabel = document.createElement("span");
  colorLabel.className = "mdb-setting-label";
  colorLabel.textContent = t("mydeckbuilder.L507");
  colorSetting.appendChild(colorLabel);
  // ユーザー要望2026-08-11: 色チップではなく、実際のファーストカードを小さく並べる。ホバーで拡大。
  const chips = document.createElement("div");
  chips.className = "mdb-first-picks";
  const rnd = document.createElement("button");
  rnd.type = "button";
  rnd.className = "mdb-first-pick mdb-first-pick-random";
  rnd.dataset.color = "";
  rnd.title = t("mydeckbuilder.L516");
  rnd.textContent = t("mydeckbuilder.L517");
  rnd.addEventListener("click", () => {
    currentDeck.firstColor = null;
    refreshSettingsRow();
  });
  chips.appendChild(rnd);
  const makeFirstChip = (color) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "mdb-first-pick mdb-first-card";
    chip.dataset.color = color;
    chip.setAttribute("aria-label", cardDisplayName(`first-${color}`));
    const 絵 = document.createElement("span");
    絵.className = "mdb-first-art";
    paintCardFace(絵, `first-${color}`, { illustOnly: true }); // 字の読めない大きさなので、絵だけ
    chip.appendChild(絵);
    chip.addEventListener("click", () => {
      currentDeck.firstColor = color;
      // 黒の駒はスキンの番号違いが無いので0に固定（noir-1.webp 等は存在せず404になる）。
      if (color === NOIR_FIRST_COLOR) currentDeck.pieceSkinIndex = 0;
      refreshSettingsRow();
    });
    attachHoverPreview(chip, `first-${color}`); // ホバーで拡大プレビュー
    return chip;
  };
  for (const color of FIRST_COLORS) chips.appendChild(makeFirstChip(color));
  // 🔴 【2026-11-03・ユーザー要望】**管理者だけ**「黒のキューブ ノワール＋黒の駒」も選べる。
  //   ⚠ online.js を**静的 import しない**——このファイルの冒頭のコメントのとおり、
  //     循環 import で TDZ（起動時ブラックスクリーン）になった前例があるため。
  //     起動時には既に読み込み済みなので、動的 import でも実際の待ちはほぼ無い。
  //   ⚠ 管理者でなければ**チップそのものを出さない**（押せないボタンを見せない）。
  import("./online.js")
    .then(({ isAdminUser }) => {
      if (!isAdminUser()) return;
      if (!chips.isConnected) return; // 画面が閉じた後に届いたら何もしない
      chips.appendChild(makeFirstChip(NOIR_FIRST_COLOR));
      refreshSettingsRow(); // 既に黒が選ばれているデッキなら、その選択を反映する
    })
    .catch(() => {});
  colorSetting.appendChild(chips);
  wrap.appendChild(colorSetting);

  const pieceBtn = document.createElement("button");
  pieceBtn.type = "button";
  pieceBtn.className = "mdb-setting-btn mdb-setting-piece";
  pieceBtn.innerHTML =
    `<span class="mdb-setting-thumb"><img alt=""></span><span class="mdb-setting-label">${t("mdb.setting.pieceSkin")}</span>`;
  pieceBtn.addEventListener("click", async () => {
    const { openPieceSkinPicker } = await import("./piece-skins.js");
    openPieceSkinPicker({
      // 🔴 黒（ノワール）には**スキンの番号違いが無い**（assets/pieces/noir.webp の1枚だけ）。
      //   previewColor に noir を渡すと見本が noir-1.webp 等を探して404になるので、
      //   見本だけは赤（既定）にしておく。選んだ番号は下で0に握り潰す。
      previewColor: currentDeck.firstColor === NOIR_FIRST_COLOR ? undefined : currentDeck.firstColor || undefined,
      selectedIndex: currentDeck.firstColor === NOIR_FIRST_COLOR ? 0 : currentDeck.pieceSkinIndex ?? 0,
      onSelect: (idx) => {
        currentDeck.pieceSkinIndex = currentDeck.firstColor === NOIR_FIRST_COLOR ? 0 : idx;
        refreshSettingsRow();
      },
    });
  });
  wrap.appendChild(pieceBtn);

  const petBtn = document.createElement("button");
  petBtn.type = "button";
  petBtn.className = "mdb-setting-btn mdb-setting-pet";
  petBtn.innerHTML =
    `<span class="mdb-setting-face"></span><span class="mdb-setting-label">${t("mdb.setting.pet")}</span>`;
  petBtn.addEventListener("click", async () => {
    const { openPetPicker } = await import("./pet-skins.js");
    openPetPicker({
      selectedIndex: currentDeck.petIndex ?? 0,
      onSelect: (idx) => {
        currentDeck.petIndex = idx;
        refreshSettingsRow();
      },
    });
  });
  wrap.appendChild(petBtn);

  const backBtn = document.createElement("button");
  backBtn.type = "button";
  backBtn.className = "mdb-setting-btn mdb-setting-back";
  backBtn.innerHTML =
    `<span class="mdb-setting-thumb"><img alt=""></span><span class="mdb-setting-label">${t("mdb.setting.cardBack")}</span>`;
  backBtn.addEventListener("click", async () => {
    const { openCardBackSkinPicker } = await import("./card-back-skins.js");
    openCardBackSkinPicker({
      selectedIndex: currentDeck.cardBackSetIndex ?? 0,
      onSelect: (idx) => {
        currentDeck.cardBackSetIndex = idx;
        refreshSettingsRow();
      },
    });
  });
  wrap.appendChild(backBtn);

  // 【続き1242】駒装飾と軌跡。選ばなければ、いつも付けている物のまま
  for (const [kind, 鍵, 開く] of [
    ["deco", "pieceDeco", async (o) => (await import("./piece-decos.js")).openPieceDecoPicker(o)],
    ["trail", "pieceTrail", async (o) => (await import("./piece-trails.js")).openPieceTrailPicker(o)],
  ]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `mdb-setting-btn mdb-setting-${kind}`;
    b.innerHTML = `<span class="mdb-setting-face"></span><span class="mdb-setting-label">${t(`mdb.setting.${kind}`)}</span>`;
    b.addEventListener("click", () => {
      void 開く({
        selectedKey: currentDeck[鍵] ?? null,
        onSelect: (key) => {
          currentDeck[鍵] = key;
          refreshSettingsRow();
        },
      });
    });
    wrap.appendChild(b);
  }

  settingsEl = wrap;
  refreshSettingsRow();
  // ペットのサムネ用に pet-skins を遅延ロード（静的importを避けるため。読み込めたら差し替え）。
  if (!petMod) {
    import("./pet-skins.js")
      .then((m) => {
        petMod = m;
        refreshSettingsRow();
      })
      .catch(() => {});
  }
  return wrap;
}

export function openMyDeckBuilder(deckId, onClose) {
  if (overlayEl) return;
  currentDeck = getDeckById(deckId);
  if (!currentDeck) {
    // 万一デッキが見つからない場合は一覧へ戻す。
    onClose?.();
    return;
  }
  workingDeck = { ...currentDeck.cards };
  collectionTiles.clear();
  // 🔴 持ち物が届いたら顔ぶれを建て直す（開いている間だけ）。
  購読をやめる?.();
  購読をやめる = onCardPacksChange(() => {
    if (!overlayEl) return;
    rebuildCollection();
    rebuildDeckList();
    refreshSummary();
  });

  overlayEl = document.createElement("div");
  overlayEl.id = "my-deck-page";
  overlayEl.classList.add("mdb-mtga");

  // 上部バー: 戻る／デッキ名入力／サマリー／完了。
  const header = document.createElement("div");
  header.id = "mdb-header";

  const backBtn = document.createElement("button");
  backBtn.type = "button";
  backBtn.id = "my-deck-page-back";
  backBtn.textContent = t("mydeckbuilder.L628");
  backBtn.addEventListener("click", () => {
    closeMyDeckBuilder();
    onClose?.();
  });
  header.appendChild(backBtn);

  nameInput = document.createElement("input");
  nameInput.id = "mdb-name-input";
  nameInput.type = "text";
  nameInput.maxLength = 24;
  nameInput.value = currentDeck.name || "";
  nameInput.placeholder = t("mydeckbuilder.L640");
  nameInput.setAttribute("aria-label", t("mydeckbuilder.L640"));
  header.appendChild(nameInput);

  summaryEl = document.createElement("div");
  summaryEl.id = "mdb-summary";
  header.appendChild(summaryEl);

  // ユーザー要望2026-08-28（続き320）「マイデッキ編集画面にチュートリアルを表示させたい」。
  // 初回は自動で出し（maybeAutoStartDeckBuilderTutorial）、以降はこのボタンから見返せる。
  const helpBtn = document.createElement("button");
  helpBtn.type = "button";
  helpBtn.id = "mdb-help";
  helpBtn.textContent = t("mdbtut.help");
  helpBtn.title = t("mydeckbuilder.L654");
  helpBtn.addEventListener("click", () => startDeckBuilderTutorial());
  header.appendChild(helpBtn);

  saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.id = "mdb-save";
  saveBtn.textContent = t("mydeckbuilder.L661");
  saveBtn.addEventListener("click", () => {
    const result = validateDeck(workingDeck);
    if (!result.ok) {
      showToast(t("mydeckbuilder.L665"));
      return;
    }
    const name = (nameInput?.value || "").trim() || t("mydeckbuilder.L668");
    saveDeck({ ...currentDeck, name, cards: workingDeck });
    currentDeck.name = name;
    showToast(t("mydeckbuilder.L671"));
  });
  header.appendChild(saveBtn);
  overlayEl.appendChild(header);

  // 使い方の一言（MTGAより控えめに）。
  const hint = document.createElement("div");
  hint.id = "mdb-hint";
  hint.textContent =
  hint.textContent = t("mdb.hint", { min: MIN_DECK_SIZE, tax: SPECIAL_TAX_RATIO });
  overlayEl.appendChild(hint);

  // デッキ設定（ファースト色・駒スキン・ペット・裏面）。
  overlayEl.appendChild(buildSettingsRow());

  // 上段: コレクション。
  collectionEl = document.createElement("div");
  collectionEl.id = "mdb-collection";
  rebuildCollection();
  overlayEl.appendChild(collectionEl);

  // 下段: 現在のデッキ。
  const deckPanel = document.createElement("div");
  deckPanel.id = "mdb-deck-panel";
  const deckPanelTitle = document.createElement("div");
  deckPanelTitle.id = "mdb-deck-panel-title";
  deckPanelTitle.textContent = t("mydeckbuilder.L697");
  deckPanel.appendChild(deckPanelTitle);

  // 左に「デッキの箱」、右に現在のデッキ一覧を並べる（ユーザー要望2026-08-28）。
  const deckBody = document.createElement("div");
  deckBody.id = "mdb-deck-body";

  deckCaseEl = document.createElement("div");
  deckCaseEl.id = "mdb-deck-case";
  const caseHint = document.createElement("div");
  caseHint.id = "mdb-deck-case-hint";
  caseHint.textContent = t("mydeckbuilder.L708");
  deckCaseEl.appendChild(caseHint);
  deckCaseEl.addEventListener("dragover", (e) => {
    e.preventDefault(); // これを呼ばないとdropが発火しない
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    deckCaseEl.classList.add("is-drop-target");
  });
  deckCaseEl.addEventListener("dragleave", () => deckCaseEl.classList.remove("is-drop-target"));
  deckCaseEl.addEventListener("drop", (e) => {
    e.preventDefault();
    deckCaseEl.classList.remove("is-drop-target");
    setDeckCoverCard(e.dataTransfer?.getData("text/plain"));
  });
  deckBody.appendChild(deckCaseEl);

  deckListEl = document.createElement("div");
  deckListEl.id = "mdb-deck-list";
  deckBody.appendChild(deckListEl);
  deckPanel.appendChild(deckBody);
  overlayEl.appendChild(deckPanel);

  // 名前の欄がそのまま題になる。残りの見出し（枚数・使い方・保存）は右上へ。
  if (isUiV2()) dressPageWorld(overlayEl, { キューブ: 6, 戻る: backBtn, 題: nameInput });

  document.body.appendChild(overlayEl);
  syncFullScreenPageActive();
  onDeckChanged();
  maybeAutoStartDeckBuilderTutorial(); // 初回だけ自動で使い方を案内する
}

export function closeMyDeckBuilder() {
  clearTimeout(toastTimer);
  購読をやめる?.();
  購読をやめる = null;
  collectionTiles.clear();
  hideNoteMenu();
  previewEl?.remove();
  previewEl = null;
  overlayEl?.remove();
  overlayEl = null;
  collectionEl = null;
  deckListEl = null;
  deckCaseEl = null;
  summaryEl = null;
  saveBtn = null;
  nameInput = null;
  settingsEl = null;
  currentDeck = null;
  closeDeckBuilderTutorial(); // ページを離れたら案内も畳む
  syncFullScreenPageActive(); // 閉じたらオプションエリアの前面化も解除（続き303）
}
