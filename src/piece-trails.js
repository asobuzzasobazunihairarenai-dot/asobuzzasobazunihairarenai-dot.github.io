// 【続き1241】駒の軌跡（駒が動いた跡に短く残る絵）。どれを選んでいるか・誰の駒に何を出すか。描くのは piece-trail.js。
// 覚え方と相手への伝え方は、駒装飾（piece-decos.js）と同じ。
import { createModalCloseX, createBackdrop } from "./ui-helpers.js";
import { setIconLabel } from "./ui-icons.js";
import { getSelfSeat, getSyncedIdentity, isItemUnlocked, isSpectatingGame, openShop, updateMyIdentity } from "./online.js";
import { t } from "./ui-text.js";
import { getSeatLoadout } from "./cpu-battle-state.js";
import { PIECE_TRAILS, trailImage, findTrail as 品 } from "./piece-trail-data.js";

const 印 = "so7-piece-trail";
let 選んだ物 = null;
try {
  選んだ物 = 品(localStorage.getItem(印))?.key ?? null;
} catch (err) {
  /* 覚えられない端末では、開くたびに「なし」から */
}
let helpers = null;
export function registerPieceTrailHelpers(h) {
  helpers = h;
}

/** いま付けている物。持っていない物は「なし」として扱う。 */
export function getSelectedTrail() {
  const d = 品(選んだ物);
  return d && isItemUnlocked(d.itemKey) ? d.key : null;
}
function 端末に覚える(key) {
  選んだ物 = 品(key)?.key ?? null;
  try {
    if (選んだ物) localStorage.setItem(印, 選んだ物);
    else localStorage.removeItem(印);
  } catch (err) {
    /* 覚えられなくても、この間は付いている */
  }
}
export function setSelectedTrail(key) {
  端末に覚える(key);
  updateMyIdentity({ pieceTrail: 選んだ物 }).catch((err) => console.error("updateMyIdentity(trail) failed", err));
  window.dispatchEvent(new CustomEvent("admin:change"));
  helpers?.render?.();
}
/** ログインした時に、プロフィールに在る物をこの端末へ写す（別の端末で付けた物も出る）。 */
export function applyTrailFromProfile(key) {
  if (key === undefined) return; // 列がまだ無い
  端末に覚える(key);
  helpers?.render?.();
}

export function getTrailForSeat(seat) {
  if (!seat) return null;
  // マイデッキ戦では、そのデッキで選んだ物が先（""＝なし・null＝いつもの物）
  const デッキ = getSeatLoadout(seat)?.pieceTrail;
  if (typeof デッキ === "string") {
    const d = 品(デッキ);
    return d && (seat !== getSelfSeat() || isItemUnlocked(d.itemKey)) ? d.key : null;
  }
  if (!isSpectatingGame() && seat === getSelfSeat()) return getSelectedTrail();
  return 品(getSyncedIdentity(seat)?.pieceTrail)?.key ?? null;
}

/** onSelect を渡すと、マイデッキの物を選ぶ画面になる（先頭に「いつもの物」が付き、自分の設定は変えない）。 */
export function openPieceTrailPicker({ selectedKey, onSelect = null } = {}) {
  const modal = document.createElement("div");
  modal.id = "piece-trail-modal";
  modal.className = "piece-skin-modal";
  const close = () => {
    backdrop.remove();
    modal.remove();
  };
  const backdrop = createBackdrop(close, { zIndex: 10001 });
  const title = document.createElement("div");
  title.className = "piece-skin-modal-title";
  title.textContent = t("trail.title");
  const grid = document.createElement("div");
  grid.className = "piece-skin-modal-grid pet-picker-grid";
  const いま = onSelect ? selectedKey ?? null : getSelectedTrail() ?? "";
  if (onSelect) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "piece-skin-swatch pet-picker-swatch";
    b.classList.toggle("is-selected", いま === null);
    const face = document.createElement("span");
    face.className = "pet-picker-emoji";
    setIconLabel(face, "people", "");
    const label = document.createElement("span");
    label.className = "pet-picker-label";
    label.textContent = t("deck.look.usual");
    b.append(face, label);
    b.addEventListener("click", () => {
      close();
      onSelect(null);
    });
    grid.appendChild(b);
  }
  for (const d of [null, ...PIECE_TRAILS]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "piece-skin-swatch pet-picker-swatch";
    b.classList.toggle("is-selected", (d?.key ?? "") === いま);
    const locked = !!d && !isItemUnlocked(d.itemKey);
    b.classList.toggle("is-locked", locked);
    let face;
    if (d) {
      face = document.createElement("img");
      face.className = "pet-picker-sprite";
      face.src = trailImage(d.key);
      face.alt = "";
    } else {
      face = document.createElement("span");
      face.className = "pet-picker-emoji";
      setIconLabel(face, "ban", "");
    }
    const label = document.createElement("span");
    label.className = "pet-picker-label";
    label.textContent = !d ? t("trail.none") : locked ? t("pet.locked", { name: t(d.labelKey), cost: d.cost }) : t(d.labelKey);
    b.append(face, label);
    b.addEventListener("click", () => {
      close();
      if (locked) openShop?.("piece-trail");
      else if (onSelect) onSelect(d?.key ?? "");
      else setSelectedTrail(d?.key ?? null);
    });
    grid.appendChild(b);
  }
  modal.append(createModalCloseX(close), title, grid);
  document.body.append(backdrop, modal);
}
