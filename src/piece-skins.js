// 駒スキン選択: 使うスキンのバリエーション（0=標準、1〜7=追加1〜7、8=大航海時代風、
// 9=遊びの王様風。以前は「駒スキン」「駒スキン追加」の2フォルダに分かれていたが、
// ユーザーが1つの画像素材/駒スキンフォルダに統合した）を1つだけ保持し、いつでも
// 自由に変更できるようにする。
// 駒の色自体はファーストカードで固定なので、選べるのは「自分の駒と同じ色の中のスキン
// バリエーション」だけ（色が変わるわけではない）。
// 以前は色ごとに別々のバリエーション番号を覚える設計（skinIndexByColor）だったが、
// ユーザー要望により「バリエーション番号（例:『追加1』）はユーザー1人につき1つの好みで、
// ゲームをまたいで駒の色が変わってもそのフォルダ内の該当色スキンを引き継ぐ」という
// 仕様に変更した（例: 赤の駒で「追加1」を選んでいれば、別のゲームで橙の駒になっても
// 「追加1」フォルダの橙が使われる）。
// トリガーとなるUI（駒の立体サムネイル）は左下の自分専用ステータスエリア側（main.js）に
// あるため、このモジュールはデータ管理とピッカーのモーダルだけを持つ。
//
// オンライン対戦では、他プレイヤーの駒スキンは自分のブラウザのローカル推測値ではなく、
// online.jsが同期取得した座席ロスター（getSyncedIdentity）を優先する。自分自身の座席に
// ついては、ローカルで実際に選び直した（またはログイン時にso7_user_profilesから復元
// された）好みのバリエーション番号を優先し、それが無ければ同期ロスターにフォールバックする
// （リロード直後、まだローカルの好みが復元される前の一瞬もsyncedへ正しくフォールバック
// できるようにするため）。

import { getState } from "./state.js";
import { setIconLabel } from "./ui-icons.js";
import { t } from "./ui-text.js"; // UI英語化フェーズ10
import { createModalCloseX, createBackdrop } from "./ui-helpers.js";
import { getSelfSeat, isOnlineMode, getSyncedIdentity, updateMyIdentity, isItemUnlocked, openShop, isSpectatingGame } from "./online.js";
import { COLORS, SEAT_TO_SIDE } from "./board-layout.js";
import { noirLockColorForSeat } from "./noir-lock-color.js"; // 【続き899】ノワールの駒を7色に塗り分ける
import { getSeatLoadout } from "./cpu-battle-state.js";

// セットアップ前（自分の駒の色がまだファーストカードで決まっていない間）でも、左下の
// ステータスエリアからスキンだけ先に選べるようにするための仮のプレビュー色。実際の色が
// 決まればgetMyPieceColor()が優先されるため、ここはあくまで見た目を確認するためだけの
// 値（バリエーション番号の選択自体は色に依存しないため、どの色で見せても選択結果は同じ）。
const PREVIEW_FALLBACK_COLOR = COLORS[0];

// 10〜14はユーザーが新規追加した駒スキン（2026-08-12適用）。10=0thオリジナル/11=0thリメイク
// （静止webp）、12〜14はアニメーションwebp（動く駒。<img>/background-imageのままGIF同様に動く）。
// ユーザー指示2026-08-29: 11（0thリメイク）は「標準」(0)と同じ絵柄なので一覧から外した。
// 既にこれを選んでいた人は標準へ読み替える（normalizeSkinIndex）。画像自体は残してあるので、
// 戻したくなったらこの配列に 11 を足すだけで復活する。
const RETIRED_SKIN_VARIANTS = [11];
const SKIN_VARIANTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]; // 15〜22＝続き1233（素材の質感つき。piece-solid.js の 仕上げ）。0=標準（assets/pieces/${color}.webp）
// 一覧から外したバリエーションが保存値として残っていたら標準(0)として扱う。
function normalizeSkinIndex(idx) {
  return typeof idx === "number" && RETIRED_SKIN_VARIANTS.includes(idx) ? 0 : idx;
}

// ユーザー要望「商品の名前が『追加1』とかでは寂しいのでフォルダで名前を付けました」への
// 対応。画像素材/駒スキン/配下の各サブフォルダ名（基本=1、キュート=2、黒線=3、白面=4、
// 漆黒=5、チェック=6、色文字=7、8=大航海時代風、9=遊びの王様風）をそのままラベルに
// 採用した。card-back-skins.jsのSET_LABELSと同じ考え方。
// UI英語化フェーズ10: 名前は ui-text.js のキーで持ち、表示のたびに t() で解決する
// （定数に文言を埋めると読み込み時の言語で固定されるため）。
function skinLabel(variant) {
  return variant === 0 ? t("skin.0") : t("skin." + variant) !== "skin." + variant ? t("skin." + variant) : t("skin.extra", { n: variant });
}

// ユーザー要望「駒スキンを購入できるようにする」への対応。標準(0)は無料、大航海時代風/
// 遊びの王様風(8,9)は特別セットのため少し高め、それ以外(1〜7)は均一価格。まだ具体的な
// 金額指定が無いプレースホルダー（対局終了ごとの通貨獲得額50、supabase_setup_so7.sqlの
// so7_award_match_currency参照、が基準）。実際の値は後で調整すること。
function getSkinCost(idx) {
  if (idx === 0) return 0;
  if (idx >= 15) return 150; // 続き1233（ユーザー判断）
  // 大航海時代風/遊びの王様風(8,9)と動くスキン(12〜14)は特別扱いで少し高め。
  // 0thオリジナル/リメイク(10,11)は静止画のため通常価格。
  const animated = idx === 12 || idx === 13 || idx === 14;
  if (idx === 8 || idx === 9 || animated) return 120;
  return 80;
}

// 🔴🔴 **番号違いの絵を持たない色**（続き886・報告#868）。
//   黒（ノワール）の駒は `assets/pieces/noir.webp` の**1枚しか無い**。ところが駒スキンの
//   番号は「自分の席」なら必ず当たるので、**スキンを選んでいる人がノワールになると**
//   `noir-5.webp` のような**存在しない絵**を取りに行き、**駒が丸ごと透明**になる
//   （報告「ノワール時の駒が透明です。アバターもなくなってます」）。
//   ⚠ 物語のエイドス戦では相手（C席）だけがノワールで、あちらは番号が 0 のままなので
//     **一度も表に出なかった**。続き883 の「ノワールのお試し」で**自分の席**が初めて
//     ノワールになり、出た。
//   🔴 ここが**唯一の持ち主**。my-deck-builder / my-deck-list のサムネも同じ決まりで守る
//     （あちらは piece-skins を静的 import すると循環するので、条件だけを写してある）。
export const COLORS_WITHOUT_SKIN_VARIANTS = new Set(["noir"]);

// getSkinImagePath()と同じパス組み立てロジックを、任意の色・バリエーション番号に
// ついて呼べる形で切り出したもの（続き84、ショップの色スウォッチ切り替え用）。
function skinImagePathFor(color, variant) {
  if (COLORS_WITHOUT_SKIN_VARIANTS.has(color)) return `assets/pieces/${color}.webp`;
  return variant === 0 ? `assets/pieces/${color}.webp` : `assets/pieces/${color}-${variant}.webp`;
}
export function getSkinImagePathForVariant(color, variant) {
  return skinImagePathFor(color, variant);
}

// shop-content.js（ショップのカタログ）がこのまま使えるよう、このモジュール自身の
// SKIN_VARIANTS/NAMED_SKIN_LABELSを唯一の正としてitem一覧を組み立てて返す（二重管理を
// 避けるため、ラベル・変化数はここだけが持つ）。
export function getSkinShopItems() {
  return SKIN_VARIANTS.map((variant) => ({
    itemKey: `piece-skin:${variant}`,
    label: skinLabel(variant),
    cost: getSkinCost(variant),
    // ショップの一覧は特定プレイヤーの実際の色に依存させず、常に同じ代表色
    // （PREVIEW_FALLBACK_COLOR、ピッカーの「まだ色が決まっていない間」と同じ考え方）で
    // プレビューする。
    imagePath: skinImagePathFor(PREVIEW_FALLBACK_COLOR, variant),
    // ユーザー要望（続き84）「駒スキンは1種類につき7色あるが、今は赤しか見えていない。
    // 7色見られるようにしたい」。variant・7色分の候補をshop.js側へ渡し、サムネイル下の
    // 色スウォッチをクリックした時にプレビュー画像だけをその場で差し替えられるようにする
    // （実際に使う色はファーストカードで決まるゲーム内の色そのものなので、ここでの色選択は
    // あくまで見た目の確認用）。
    variant,
    previewColors: COLORS,
  }));
}

let preferredSkinIndex = 0;
let hasLocalPreference = false;

// online.jsのloadMyPreferences()（ログイン直後）から、so7_user_profiles.piece_skin_indexを
// 復元するために呼ばれる。updateMyIdentity()による書き戻しは行わない（読み込みなので）。
export function setLocalPreferredSkinIndex(idx) {
  if (typeof idx !== "number") return;
  preferredSkinIndex = normalizeSkinIndex(idx);
  hasLocalPreference = true;
}

// setup-animation.js/remote-move-animator.jsと同じ「main.jsから自分の関数を注入してもらう」
// 循環import回避パターン。スキン変更直後、自分の画面にも即座に反映させるためだけに使う
// （main.js自体はexportを持たない静的サイトのため、直接importできない）。
let helpers = null; // { render }
export function registerPieceSkinHelpers(h) {
  helpers = h;
}

// seat: 分かる場合（盤面上の駒を描画する時等）は渡すと、オンライン中はその座席の同期済み
// スキン選択を優先する。
// 自分の座席（seat省略時、またはseat===getSelfSeat()）については、ローカルに好みの
// バリエーション番号があればそれを最優先する（クリック直後の即時反映・ログイン時の
// so7_user_profiles復元、どちらもhasLocalPreferenceをtrueにする）。それが無ければ
// （リロード直後でまだ復元が終わっていない一瞬など）同期ロスターへフォールバックする。
// 他の座席は常に同期ロスターのみを見る（自分の好みのバリエーション番号を他人に押し付け
// ないため）。
// 1st EDITION のファーストカードは「◯のジュエル ○○○」という宝石そのものなので、
// その席の駒は七色の宝石（assets/pieces/<色>-jewel.webp）にする
// （ユーザー要望「1stのファーストカードの場合は駒をジュエルにすることはできる？」→
//  「①でしっかりジュエルの立体を作ろう！」）。
//
// 🔴 **選んだスキンより優先する。** ファーストカードがジュエルそのものなので、
//    駒がジュエルで在ることがこのエディションの見た目の決まりごと——黒(noir)の駒を
//    applySeatNoir が差し替えるのと同じ考え方。
// 🔴 **色ではなくカードで決める。** 1st の7色はリメイクと同じ色名なので、色を見ても
//    どちらのエディションか分からない。ロックエリアに置かれたファーストカードの id
//    （first-1st-*）だけが正しい手がかり。
// ⚠ ショップの一覧・スキンのピッカーは今までどおり普通のスキンを見せる（買ったものが
//    消えるわけではなく、この対局の間だけ宝石になる）。
function seatUsesJewelPiece(seat) {
  try {
    const side = SEAT_TO_SIDE[seat || getSelfSeat()];
    if (!side) return false;
    return getState().tokens.some(
      (tok) =>
        tok.kind === "card" &&
        tok.location?.zone === "lock" &&
        tok.location.side === side &&
        typeof tok.cardId === "string" &&
        tok.cardId.startsWith("first-1st-")
    );
  } catch (e) {
    return false;
  }
}
export function isJewelPieceSeat(seat) {
  return seatUsesJewelPiece(seat);
}

export function getSkinImagePath(color, seat) {
  // 🔴【続き899】ユーザー要望「**全員がノワールにすると、どれが誰の駒かわからなくなります。
  //   ノワールの駒のスキンの白い部分を、ノワールが置かれているロックエリアの色にできる？**」
  //   ⇒ 白い所だけをその色に塗った絵（tools/make-noir-tint.mjs が焼く）へ振り替える。
  //   ⚠ **色が分からない時は今までどおり noir.webp**（ショップのプレビュー・配る前など）。
  //   ⚠ ノワールは番号違いの絵を持たないので、スキンの番号より**先**に決めてよい。
  if (color === "noir") {
    const c = noirLockColorForSeat(seat);
    return c ? `assets/pieces/noir-${c}.webp` : "assets/pieces/noir.webp";
  }
  // 1st EDITION のファーストカードを持っている席は宝石の駒（上の seatUsesJewelPiece 参照）。
  // 黒(noir)は 1st にファーストカードが無いのでここには来ない。
  if (COLORS.includes(color) && seatUsesJewelPiece(seat)) return `assets/pieces/${color}-jewel.webp`;
  // 本気エイドス戦（マイデッキ）: 選んだデッキの駒スキンを座席ごとに一時上書き（グローバル設定を
  // 汚さない）。自分/同期ロスターより優先（cpu-battle.jsがsetSeatLoadoutで設定、teardownで消す）。
  const loadout = seat ? getSeatLoadout(seat) : null;
  if (loadout && typeof loadout.pieceSkinIndex === "number") {
    // 🔴【続き899】ここも **skinImagePathFor を通す**。直に組み立てていたので、
    //   番号違いの絵を持たない色（ノワール）が来ると存在しない絵を取りに行く
    //   ＝#868（駒が透明）と同じ形が**この道だけ残っていた**。
    return skinImagePathFor(color, loadout.pieceSkinIndex);
  }
  // 🔴【#652・2026-11-14】観戦中は「自分の席」を持たない。getSelfSeat() は観戦中でも
  //   spectateViewSeat（実在するプレイヤーの席）を返す——盤面をどの向きで描くかに
  //   使っているため——ので、そのまま信じるとその席の駒に**観戦者のスキン**が当たる。
  //   報告「観戦時にプレイヤーの駒のデザインが私の駒のデザインになってしまっている」。
  const 観戦中 = (() => { try { return !!isSpectatingGame(); } catch (e) { return false; } })();
  const isSelf = !観戦中 && (!seat || seat === getSelfSeat());
  let idx = 0;
  if (isSelf && hasLocalPreference) {
    idx = preferredSkinIndex;
  } else if (isOnlineMode() && seat) {
    const synced = getSyncedIdentity(seat)?.pieceSkinIndex;
    if (typeof synced === "number") idx = synced;
  }
  // 🔴 番号違いの絵が無い色（黒＝ノワール）は、番号を無視して1枚だけの絵を返す。
  //   ここを通さないと存在しない絵を取りに行って**駒が透明になる**（#868）。
  return skinImagePathFor(color, idx);
}

export function getMyPieceColor() {
  const piece = getState().tokens.find((t) => t.kind === "piece" && t.player === getSelfSeat());
  return piece ? piece.color : null;
}

function notifyChange() {
  window.dispatchEvent(new CustomEvent("admin:change"));
}

// options（マイデッキ編集から使う。ユーザー要望2026-08-11「デッキごとに駒スキンを設定」）:
//   onSelect(idx): 指定するとグローバル設定を変えず、選んだindexをコールバックで返して閉じる。
//   selectedIndex: 現在の選択（ハイライト用）。previewColor: プレビューに使う色（デッキのファースト色）。
export function openPieceSkinPicker(options = {}) {
  const realColor = options.previewColor || getMyPieceColor();
  const color = realColor || PREVIEW_FALLBACK_COLOR;
  const selectedIdx = typeof options.selectedIndex === "number" ? options.selectedIndex : hasLocalPreference ? preferredSkinIndex : 0;

  const modal = document.createElement("div");
  modal.id = "piece-skin-modal";
  const close = () => {
    backdrop.remove();
    modal.remove();
  };
  const backdrop = createBackdrop(close, { zIndex: 10001 });

  const title = document.createElement("div");
  title.className = "piece-skin-modal-title";
  title.textContent = t("skin.pickerTitle");
  let note = null;
  if (!realColor) {
    note = document.createElement("div");
    note.style.cssText = "font-size: 0.75rem; color: #94a3b8; margin: -0.4rem 0 0.8rem;";
    note.textContent = t("skin.pickerNote");
  } else if (!options.onSelect && seatUsesJewelPiece(null)) {
    // 1st EDITION の対局中は選んだスキンではなく宝石の駒になる。黙って効かないと
    // 「選んだのに変わらない」という報告になるので、その場で理由を出す。
    note = document.createElement("div");
    note.style.cssText = "font-size: 0.75rem; color: #94a3b8; margin: -0.4rem 0 0.8rem;";
    note.textContent = t("skin.pickerJewelNote");
  }

  const grid = document.createElement("div");
  grid.className = "piece-skin-modal-grid";
  for (const idx of SKIN_VARIANTS) {
    const swatch = document.createElement("button");
    swatch.className = "piece-skin-swatch";
    if (selectedIdx === idx) swatch.classList.add("is-selected");
    const img = document.createElement("img");
    img.src = idx === 0 ? `assets/pieces/${color}.webp` : `assets/pieces/${color}-${idx}.webp`;
    img.alt = skinLabel(idx);
    swatch.appendChild(img);
    // ユーザー要望「駒スキンを購入できるようにする」への対応。未所持の有料スキンは
    // 選べないようにし、代わりにショップを開く（online.jsのisItemUnlocked/openShop）。
    const itemKey = `piece-skin:${idx}`;
    const cost = getSkinCost(idx);
    const locked = cost > 0 && !isItemUnlocked(itemKey);
    if (locked) {
      swatch.classList.add("is-locked");
      const lockBadge = document.createElement("span");
      lockBadge.className = "piece-skin-swatch-lock";
      setIconLabel(lockBadge, "lock", String(cost));
      swatch.appendChild(lockBadge);
    }
    swatch.addEventListener("click", () => {
      if (locked) {
        close();
        openShop("piece-skin");
        return;
      }
      // マイデッキ編集: グローバル設定は変えず、選んだindexをデッキへ返す。
      if (options.onSelect) {
        options.onSelect(idx);
        close();
        return;
      }
      setLocalPreferredSkinIndex(idx);
      notifyChange();
      updateMyIdentity({ pieceSkinIndex: idx }).catch((err) => console.error("updateMyIdentity failed", err));
      // 名前・アバターの編集(main.js)は変更直後に直接render()を呼んでいるが、ここは
      // それが漏れていたため、駒スキンを変えても選んだ本人の画面にすら反映されない
      // バグになっていた（駒スキンだけ相手にも自分にも反映されない、という報告の原因）。
      helpers?.render();
      close();
    });
    grid.appendChild(swatch);
  }

  modal.appendChild(createModalCloseX(close));
  modal.appendChild(title);
  if (note) modal.appendChild(note);
  modal.appendChild(grid);
  document.body.appendChild(backdrop);
  document.body.appendChild(modal);
}
