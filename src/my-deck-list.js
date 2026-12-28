// マイデッキ一覧（複数デッキ、MTGAのデッキ箱一覧風。ユーザー要望2026-08-11）。
// ホームの「🃏 マイデッキ編成」から開く入口。デッキ箱が並び、クリックで編集、「＋」で新規作成、
// 各箱の複製/削除ができる。編集は my-deck-builder.js（1デッキを編集）を開く。

import { syncFullScreenPageActive } from "./option-area.js";
import { setIconLabel } from "./ui-icons.js";
import { isUiV2 } from "./ui-v2.js";
import { buildCube } from "./hex-cube.js"; // 【続き1226・#1134】駒は立体のキューブで見せる
import { dressPageWorld } from "./page-world.js"; // 【続き1210】荒野のページ
import { t } from "./ui-text.js"; // UI英語化フェーズ10
import { getCardImagePath, getCardIllustPath } from "./cards-data.js";
import { getAllDecks, createDeck, deleteDeck, duplicateDeck, validateDeck, deckTotal, maxDeckSlots, getSelectedDeckId, setSelectedDeckId, saveDeck } from "./my-deck.js";
import { openMyDeckBuilder } from "./my-deck-builder.js";
import { isItemUnlocked, openShop } from "./online.js";

// 作成できるマイデッキ数の上限（基本2、ショップで「マイデッキ枠 ＋2」を購入で4）。未ログイン/
// オフラインでは isItemUnlocked が常にtrueを返す＝上限4（ローカルプレイを制限しない既存方針）。
function currentDeckSlotLimit() {
  return maxDeckSlots(isItemUnlocked("mydeck-extra-slots"));
}

// デッキ箱のアクセント色（ファーストカードの色）。
const MDL_COLOR_HEX = {
  red: "#c70025",
  orange: "#ee781f",
  yellow: "#fabe00",
  green: "#22ac38",
  blue: "#1bb8ce",
  pink: "#f19ec2",
  purple: "#915da3",
};

let overlayEl = null;
let gridEl = null;
let onCloseCb = null;
// ペットのサムネ用に pet-skins を遅延ロード（静的importの循環TDZ回避。ピッカーと同じ方針）。
let petMod = null;

// 駒画像パス（色＋スキンindex）。裏面画像パス（card-back-skins backImagePath 同等をインライン化）。
// ⚠ 黒（ノワール）には番号違いの絵が無い（`assets/pieces/noir.webp` の1枚だけ）。
//   正は piece-skins.js の COLORS_WITHOUT_SKIN_VARIANTS だが、あれを静的 import すると
//   循環する（このファイル上部の注を参照）ので、**条件だけ**を写してある。
function pieceThumbSrc(color, idx) {
  if (color === "noir") return "assets/pieces/noir.webp";
  const c = color || "red";
  return idx ? `assets/pieces/${c}-${idx}.webp` : `assets/pieces/${c}.webp`;
}
// 駒の絵を、立体のキューブに。標準の駒はホームと同じ宝石のキューブ、ほかは駒の絵を3面に貼る。
//   作るまでは（作れない時も）平らな絵のまま。
const 宝石の順 = ["red", "orange", "yellow", "green", "blue", "pink", "purple"];
const 作ったキューブ = new Map(); // 絵の場所 → data URL
function キューブにする(img, color, idx) {
  const 宝石 = 宝石の順.indexOf(color || "red");
  if (!idx && 宝石 >= 0) {
    img.src = `assets/home/cube-${宝石}.webp`;
    return;
  }
  const src = pieceThumbSrc(color, idx);
  img.src = 作ったキューブ.get(src) ?? src;
  if (作ったキューブ.has(src)) return;
  const 元 = new Image();
  元.onload = () => {
    try {
      作ったキューブ.set(src, buildCube(元, 256).toDataURL("image/webp", 0.92));
      img.src = 作ったキューブ.get(src);
    } catch (err) {
      console.error("[mdl cube]", err);
    }
  };
  元.src = src;
}
function backPathFor(idx) {
  const suffix = idx === 0 ? "" : `-${idx}`;
  const ext = idx === 0 || idx === 10 || idx === 11 ? "webp" : "png";
  return `assets/cards/back-normal${suffix}.${ext}`;
}

// 立体ケースの表面に貼るカード。編集で選んだメインカード(deck.mainCardId)があり、実際に
// デッキに入っていればそれ。無ければ代表カード（枚数最多、同数なら並び順が先）。空なら null。
// profile-page.js（マイページのメインデッキビジュアル）からも使うためexport。
export function representativeCardId(deck) {
  if (deck.mainCardId && (deck.cards?.[deck.mainCardId] ?? 0) > 0) return deck.mainCardId;
  let best = null;
  let bestCount = 0;
  for (const [cardId, count] of Object.entries(deck.cards || {})) {
    if (count > bestCount) {
      best = cardId;
      bestCount = count;
    }
  }
  return best;
}

// デッキの3D立体ケース（MTGAデッキボックス風。斜め・厚み・少し開いた蓋・上から覗くカードの束）を
// 返す共通部品。マイデッキ一覧の各箱と、マイページのメインデッキビジュアル（profile-page.js）の
// 両方で使う。--mdl-accent を自身に設定するので、.mdl-deck の外（マイページ等）でもファースト色の
// アクセントが効く。前面(.mdl-deck-front)にメインカードのイラストを貼る。層: peek → lid → front。
export function buildDeckCaseArt(deck) {
  const art = document.createElement("div");
  art.className = "mdl-deck-art";
  art.style.setProperty("--mdl-accent", deck.firstColor ? MDL_COLOR_HEX[deck.firstColor] : "#64748b");
  const rep = representativeCardId(deck);
  const caseEl = document.createElement("div");
  caseEl.className = "mdl-deck-case";
  const peek = document.createElement("div");
  peek.className = "mdl-deck-peek";
  caseEl.appendChild(peek);
  const lid = document.createElement("div");
  lid.className = "mdl-deck-lid";
  caseEl.appendChild(lid);
  const front = document.createElement("div");
  front.className = "mdl-deck-front";
  if (rep) {
    const img = document.createElement("img");
    // 箱の表面は「イラストのみ」版（テキスト無しで綺麗）。無いカードはgetCardIllustPath内で通常画像へ。
    img.src = getCardIllustPath(rep);
    img.addEventListener("error", () => { img.remove(); }, { once: true }); // 読めない時は箱の表を無地に（効果文の空欄を見せない）
    img.alt = "";
    img.loading = "lazy";
    front.appendChild(img);
  }
  caseEl.appendChild(front);
  art.appendChild(caseEl);
  return art;
}

function buildDeckBox(deck) {
  const box = document.createElement("div");
  box.className = "mdl-deck";
  if (deck.firstColor) box.dataset.color = deck.firstColor;

  // メインデッキ（getSelectedDeckId）はCPU戦・ランク戦で実際に使うデッキ。バッジで明示。
  const isMain = deck.id === getSelectedDeckId();
  if (isMain) {
    box.classList.add("is-main");
    const badge = document.createElement("div");
    badge.className = "mdl-deck-main-badge";
    badge.textContent = t("mydecklist.L105");
    box.appendChild(badge);
  }

  const art = buildDeckCaseArt(deck);
  const accent = deck.firstColor ? MDL_COLOR_HEX[deck.firstColor] : "#64748b";
  box.style.setProperty("--mdl-accent", accent); // タイル全体で使う（背景を下まで伸ばすため）
  box.appendChild(art);

  const nameRow = document.createElement("div");
  nameRow.className = "mdl-deck-name";
  nameRow.textContent = deck.name || t("mydecklist.L116");
  box.appendChild(nameRow);

  const meta = document.createElement("div");
  meta.className = "mdl-deck-meta";
  const total = deckTotal(deck.cards);
  const valid = validateDeck(deck.cards).ok;
  const colorChip = deck.firstColor
    ? `<span class="mdl-deck-chip" style="background:${MDL_COLOR_HEX[deck.firstColor]}"></span>`
    : "";
  meta.innerHTML =
    `${colorChip}<span class="mdl-deck-count">${t("mdl.deckCount", { n: total })}</span>` +
    `<span class="mdl-deck-valid ${valid ? "is-ok" : "is-ng"}">${valid ? "✓" : t("mdl.incomplete")}</span>`;
  box.appendChild(meta);

  // 選択中のスキン（駒・ペット・裏面）を画像で並べる（ユーザー要望2026-08-11）。
  // 🔴【#637・#638・2026-11-14（続き716）】ユーザー要望2つ:
  //   #637「下のキューブ紋様やペットカード裏面も**下に小さく表示ではなくデッキと一緒に
  //        かっこよく立体的に**？デッキの周りに並んでいるとかっこいいと思います。」
  //   #638「駒スキンやペットなど**設定できることにユーザーが気づきにくい**かも！」
  //   ⇒ ①平らな列をやめ、**デッキの箱の手前に並んで立っている**見た目にする
  //      （両端は少し外を向き、影を敷く。箱に少し重ねる）
  //     ②**「装い」と書いて、押せる所だと分かるようにする**
  //     ③持っていない／既定のままの枠は**破線の ＋**にして「ここは空いている」と見せる
  //   ⚠ 位置は transform だけで作る（レイアウトに影響しない＝教訓11）。
  //     絶対配置にすると箱の大きさが変わって一覧の並びが崩れる。
  const cos = document.createElement("div");
  cos.className = "mdl-deck-cosmetics";
  const pieceCos = document.createElement("div");
  pieceCos.className = "mdl-cos";
  pieceCos.title = t("mydecklist.L136");
  const pieceImg = document.createElement("img");
  if (isUiV2()) {
    pieceCos.classList.add("is-cube");
    キューブにする(pieceImg, deck.firstColor, deck.pieceSkinIndex ?? 0);
  } else pieceImg.src = pieceThumbSrc(deck.firstColor, deck.pieceSkinIndex ?? 0);
  pieceImg.alt = "";
  pieceImg.loading = "lazy";
  pieceCos.appendChild(pieceImg);
  const petCos = document.createElement("div");
  petCos.className = "mdl-cos mdl-cos-pet";
  petCos.title = t("mydecklist.L144");
  const petIdx = deck.petIndex ?? 0;
  if (petMod) {
    const opt = petMod.PET_OPTIONS[petIdx] || petMod.PET_OPTIONS[0];
    if (opt?.sprite) {
      const im = document.createElement("img");
      im.src = petMod.petSpriteSrc(opt.sprite, "front", "static");
      im.alt = "";
      petCos.appendChild(im);
    } else {
      // 【#638】「なし」は黙った枠ではなく**破線の ＋**にする（空き枠だと分かる）。
      petCos.classList.add("is-empty");
      petCos.textContent = "＋";
    }
  } else {
    petCos.classList.add("is-empty");
    petCos.textContent = "＋";
  }
  const backCos = document.createElement("div");
  backCos.className = "mdl-cos";
  backCos.title = t("mydecklist.L161");
  const backImg = document.createElement("img");
  backImg.src = backPathFor(deck.cardBackSetIndex ?? 0);
  backImg.alt = "";
  backImg.loading = "lazy";
  backCos.appendChild(backImg);
  // 🔴【#638・2026-11-14（続き717）】ユーザーの問い「**装いってどうやって変更する？？**」
  //   ⇒ **その問い自体が答え**だった。見本を押しても編集画面が開くだけで、そこから
  //     さらに「駒」「ペット」「カード裏」のボタンを探す必要があった（＝#638 そのもの）。
  //   ⇒ **見本そのものを押したら、その場でその装いを選べる**ようにする。
  //   ⚠ 箱のクリック（編集画面へ）に伝播させない（stopPropagation）。
  //   ⚠ ピッカーは**動的 import**（my-deck-builder.js と同じ作法。静的にすると循環で起動が死ぬ）。
  const 装いを選ぶ = (el, 開く) => {
    el.classList.add("is-pickable");
    el.addEventListener("click", async (e) => {
      e.stopPropagation();
      try {
        await 開く();
      } catch (err) {
        console.error("cosmetic picker failed", err);
      }
    });
  };
  装いを選ぶ(pieceCos, async () => {
    const { openPieceSkinPicker } = await import("./piece-skins.js");
    openPieceSkinPicker({
      previewColor: deck.firstColor || undefined,
      selectedIndex: deck.pieceSkinIndex ?? 0,
      onSelect: (idx) => {
        deck.pieceSkinIndex = idx;
        saveDeck(deck);
        renderGrid();
      },
    });
  });
  装いを選ぶ(petCos, async () => {
    const { openPetPicker } = await import("./pet-skins.js");
    openPetPicker({
      selectedIndex: deck.petIndex ?? 0,
      onSelect: (idx) => {
        deck.petIndex = idx;
        saveDeck(deck);
        renderGrid();
      },
    });
  });
  装いを選ぶ(backCos, async () => {
    const { openCardBackSkinPicker } = await import("./card-back-skins.js");
    openCardBackSkinPicker({
      selectedIndex: deck.cardBackSetIndex ?? 0,
      onSelect: (idx) => {
        deck.cardBackSetIndex = idx;
        saveDeck(deck);
        renderGrid();
      },
    });
  });
  cos.append(pieceCos, petCos, backCos);
  box.appendChild(cos);
  // 🔴【続き720・ユーザー判断】「**装い 押して変える のテキストはいらないかも**」。
  //   ⇒ 外した。見本そのものが押せて、触ると持ち上がる（.is-pickable）ので、
  //     文が無くても押せると分かる。**説明は各見本の title に残っている**ので、
  //     しばらく置けば「駒のすがた」等が出る。
  //   ⚠ 文言 mdl.cosmetics.hint は**消していない**（戻したくなった時のため）。

  // 箱クリックで編集。
  box.addEventListener("click", () => editDeck(deck.id));

  // メイン設定・複製・削除（箱の隅の小ボタン。クリックは箱の編集へ伝播させない）。
  const actions = document.createElement("div");
  actions.className = "mdl-deck-actions";
  // メインデッキにする（★＝メイン中／☆＝メインにする）。ユーザー要望「メインデッキを設定できるように」。
  const mainBtn = document.createElement("button");
  mainBtn.type = "button";
  mainBtn.className = "mdl-deck-action mdl-deck-action-main" + (isMain ? " is-main" : "");
  mainBtn.title = isMain ? t("mydecklist.L180") : t("mydecklist.L180_2");
  mainBtn.textContent = isMain ? "★" : "☆";
  mainBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (isMain) return; // 既にメイン
    setSelectedDeckId(deck.id);
    renderGrid();
  });
  const dupBtn = document.createElement("button");
  dupBtn.type = "button";
  dupBtn.className = "mdl-deck-action";
  dupBtn.title = t("mydecklist.L191");
  dupBtn.textContent = "⧉";
  dupBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const dup = duplicateDeck(deck.id, currentDeckSlotLimit());
    if (!dup) {
      alert(t("mydecklist.L197"));
      return;
    }
    renderGrid();
  });
  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "mdl-deck-action mdl-deck-action-del";
  delBtn.title = t("mydecklist.L205");
  delBtn.textContent = "✕";
  delBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (confirm(t("mdl.deleteConfirm", { name: deck.name || t("mydecklist.L116") }))) {
      deleteDeck(deck.id);
      renderGrid();
    }
  });
  actions.append(mainBtn, dupBtn, delBtn);
  box.appendChild(actions);

  return box;
}

function buildNewBox() {
  const box = document.createElement("button");
  box.type = "button";
  box.className = "mdl-deck mdl-deck-new";
  box.setAttribute("aria-label", t("mydecklist.L224"));
  const plus = document.createElement("div");
  plus.className = "mdl-deck-new-plus";
  plus.textContent = "＋";
  box.appendChild(plus);
  const label = document.createElement("div");
  label.className = "mdl-deck-new-label";
  label.textContent = t("mydecklist.L231");
  box.appendChild(label);
  box.addEventListener("click", () => {
    const deck = createDeck(t("mydecklist.L231"), currentDeckSlotLimit());
    if (!deck) {
      // renderGridが上限時はこの箱を出さない想定だが、念のための保険。
      alert(t("mydecklist.L197"));
      return;
    }
    editDeck(deck.id);
  });
  return box;
}

// 作成上限に達した時に「＋新規作成」の代わりに出す案内箱（ショップで増やせる旨）。
// 🔴【#762・続き808】**押せるようにした。**「ショップで枠を増やせます」と書いてあるのに
//   `<div>` だったので押せなかった＝**押せない約束が画面に出ている**状態（#729 の家族）。
//   ⚠ 飛ぶ先は**商品の一覧**（`openShop("mydeck")`）。押しただけでは買えないので、
//     途中に確認は挟まない（ユーザー判断「おすすめで」＝確認なしのA案）。
//   ⚠ マイデッキ一覧は全画面のページなので、**先に閉じてから**ショップを開く
//     （重ねると戻り先が分からなくなる）。
function buildLimitReachedBox(limit) {
  const box = document.createElement("button");
  box.type = "button";
  box.className = "mdl-deck mdl-deck-new mdl-deck-limit";
  box.addEventListener("click", () => {
    closeMyDeckList();
    openShop("mydeck");
  });
  const icon = document.createElement("div");
  icon.className = "mdl-deck-new-plus";
  setIconLabel(icon, "lock", "");
  box.appendChild(icon);
  const label = document.createElement("div");
  label.className = "mdl-deck-new-label";
  label.textContent = t("mdl.limit", { n: limit });
  box.appendChild(label);
  return box;
}

function renderGrid() {
  if (!gridEl) return;
  gridEl.innerHTML = "";
  const decks = getAllDecks();
  const limit = currentDeckSlotLimit();
  // 上限未満のときだけ「＋新規作成」を出す。上限到達時はロック案内箱に差し替える。
  // 新しい見た目では自分のデッキが先、足す箱は最後（デッキ選びの画面と同じ順）。
  const 足す箱 = decks.length < limit ? buildNewBox() : buildLimitReachedBox(limit);
  if (!isUiV2()) gridEl.appendChild(足す箱);
  for (const deck of decks) gridEl.appendChild(buildDeckBox(deck));
  if (isUiV2()) gridEl.appendChild(足す箱);
  // ペットのサムネ用に pet-skins を遅延ロード（読み込めたら一覧を描き直して差し替え）。
  if (!petMod) {
    import("./pet-skins.js")
      .then((m) => {
        petMod = m;
        renderGrid();
      })
      .catch(() => {});
  }
}

// 編集画面へ（一覧を閉じ、戻る時に一覧を開き直す）。
function editDeck(deckId) {
  const cb = onCloseCb;
  closeMyDeckList();
  openMyDeckBuilder(deckId, () => openMyDeckList(cb));
}

export function openMyDeckList(onClose) {
  if (overlayEl) return;
  onCloseCb = onClose;

  overlayEl = document.createElement("div");
  overlayEl.id = "my-deck-list-page";

  const header = document.createElement("div");
  header.id = "mdl-header";
  const backBtn = document.createElement("button");
  backBtn.type = "button";
  backBtn.id = "mdl-back";
  backBtn.textContent = t("mydecklist.L298");
  backBtn.addEventListener("click", () => {
    closeMyDeckList();
    onClose?.();
  });
  header.appendChild(backBtn);
  const title = document.createElement("div");
  title.id = "mdl-title";
  title.textContent = t("mydecklist.L306");
  header.appendChild(title);
  if (isUiV2()) dressPageWorld(overlayEl, { キューブ: 5, 戻る: backBtn, 題: title, 添え書き: t("mdl.sub") });
  else overlayEl.appendChild(header);

  gridEl = document.createElement("div");
  gridEl.id = "mdl-grid";
  overlayEl.appendChild(gridEl);

  document.body.appendChild(overlayEl);
  syncFullScreenPageActive();
  renderGrid();
}

export function closeMyDeckList() {
  overlayEl?.remove();
  overlayEl = null;
  gridEl = null;
  syncFullScreenPageActive(); // 閉じたらオプションエリアの前面化も解除（続き303）
}
