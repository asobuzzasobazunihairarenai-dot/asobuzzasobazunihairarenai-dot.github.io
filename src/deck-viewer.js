// 「山札一覧」: テキストデータ(cards-data.js)と実際のカード画像(assets/cards/)がちゃんと
// 紐づいているかを目視確認するためのデバッグ用ビューア。通常カード・エターナルカード・
// ファーストカードそれぞれのタイトル・画像・枚数をグリッドで一覧表示し、タイルをクリックすると
// カードの拡大画像とルール補足テキストをまとめたモーダルが開く。管理者モードと同様、
// ゲーム本編のUIではなく開発用ツール。

import {
  NORMAL_CARDS,
  FIRST_CARDS,
  getEternalCards,
  // 【続き722】対局中の山札一覧は「実際にこの対局で使う山の中身」を出す。
  getDeckNormalCards,
  getCardImagePath,
  getCardDefinition,
  // 【#660】「文字を焼き込んだ絵を持たない」札（0th拡張・1st EDITION）の判定。
  hasNoPrintedFace,
} from "./cards-data.js";
// 0th拡張（管理者だけのテストモード）。どちらも import を持たない葉なので循環しない。
import { EX0_NORMAL_CARDS } from "./cards-data-ex0.js";
import { FIRST_ED_NORMAL_CARDS, FIRST_ED_FIRST_CARDS } from "./cards-data-1st.js";
import { OLD0TH_NORMAL_CARDS } from "./cards-data-0th.js";
import { CF_NORMAL_CARDS } from "./cards-data-cf.js"; // 0thリメイクの限定カード（志炎者7枚・続き782）
// 🔴【続き934】クラファン限定の無色3種（惑う白龍の幼体・弱者に懐く箱猫・志炎を募る白塔）。
//   **「0thリメイク ＋ クラファン限定」の山札に入っている**のに、ここに節が無かった
//   ＝「一覧に無い札が対局で出てくる」（この関数がいちばん困る形）。公開する前に足した。
import { NEW_NORMAL_CARDS } from "./cards-data-new.js";
import { getCardSet, CARD_SETS } from "./card-set.js";
// 🔴【#738・続き793】限定報酬の札を**持っていない間は伏せる**ために持ち物を見る。
import { getCollection } from "./card-packs.js";
// 🔴【#739・続き802】図鑑で全部出す時に、**旧0th（管理者だけのセット）**を足すかの判定に使う。
//   ⚠ online.js は card-packs.js が既に取り込んでいる（上の import）ので、輪は増えない。
import { isAdminUser } from "./online.js";
import { showCardFace } from "./card-face-display.js";
import { createModalCloseX, createBackdrop } from "./ui-helpers.js";
import { isUiV2 } from "./ui-v2.js";
import { dressPageWorld } from "./page-world.js"; // 【続き1211】荒野のページ
import { getCardName, getCardNote } from "./card-text.js"; // UI英語化フェーズ12: 表示用のカード名・補足
import { t } from "./ui-text.js"; // UI英語化フェーズ12
// 【続き722】対局中かどうか（席が決まっていれば対局中）。state.js は葉なので循環しない。
import { getState } from "./state.js";
import { sortCardDefsByColor } from "./card-sort.js";

// 表示用カード名（英語なら英語名、日本語ならcards-data.jsの名前）。
function cardDisplayName(cardId) {
  return getCardName(cardId) || getCardDefinition(cardId)?.name || "";
}

// 🔴【続き934】いま選んでいる山札に入っている札の id（伏せ札の判断に使う）。
//   ⚠ 1枚ごとに `getDeckNormalCards()` を呼ぶと、一覧（99種以上）で**山札を99回組む**
//     ことになる。⇒ **セットごとに1回だけ**数えて覚える。
//   ⚠ 対局中は `getCardSet()` がその対局の値を返す（lockCardSetForGame）のでそれで正しい。
let 山の札の控え = { set: null, ids: null };
function いまの山に入っているか(id) {
  const set = getCardSet();
  if (山の札の控え.set !== set) {
    let ids = null;
    try {
      ids = new Set(getDeckNormalCards().map((d) => d.id));
    } catch (err) {
      ids = null; // 読めなければ今までどおり持ち物だけで決める
    }
    山の札の控え = { set, ids };
  }
  return !!(山の札の控え.ids && 山の札の控え.ids.has(id));
}

let showCardModal = null; // initDeckViewer内で実体を設定する

// ユーザー要望「山札一覧でホバーや長押しでカードを拡大表示できるように」。盤面の#card-preview
// とは別に、山札一覧（全画面パネル）専用の大きな拡大プレビューを持つ。ホバー（PC）と長押し
// （スマホ）で表示し、離すと消える。クリックは従来通り補足テキスト付きモーダル(showCardModal)。
let deckPreviewEl = null;
function getDeckPreviewEl() {
  if (!deckPreviewEl) {
    deckPreviewEl = document.createElement("div");
    deckPreviewEl.id = "deck-viewer-card-preview";
    deckPreviewEl.style.cssText = `
      position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
      width: min(26rem, 82vw); max-height: 88vh; aspect-ratio: 1 / 1;
      overflow: hidden; background-size: cover; background-position: center; background-repeat: no-repeat;
      border-radius: var(--card-corner); border: 2px solid rgba(255, 255, 255, 0.75);
      box-shadow: 0 1rem 3rem rgba(0, 0, 0, 0.75); pointer-events: none;
      z-index: 2300; display: none;
    `;
    document.body.appendChild(deckPreviewEl);
  }
  return deckPreviewEl;
}
function showDeckPreview(def) {
  const el = getDeckPreviewEl();
  showCardFace(el, def.id, getCardImagePath(def.id));
  el.setAttribute("aria-label", cardDisplayName(def.id));
  el.style.display = "block";
}
function hideDeckPreview() {
  if (deckPreviewEl) deckPreviewEl.style.display = "none";
}

// 🔴【続き722】ユーザー指示「**対局中の基本設定内のカード一覧は山札一覧にしよう。
//   実際に今の対局で使用している山札の中身を枚数入りで表示。いつものホーム画面の図鑑の
//   時のカード一覧は今のままでいいです。**」
//   ⇒ 同じ一覧を2つの顔で出す。対局中は**その対局の山の中身＋枚数**、それ以外は今までどおり。
//   ⓘ 出すのは「山をどう組んだか（種類と枚数）」であって、**残り枚数ではない**。
//     山は裏向きなので、残りが見えると引かれた札が分かってしまう＝対局の情報が変わる。
export function isDeckListMode() {
  try {
    // ⚠ state に turn という欄は無い（実際のブラウザで確かめた）。対局が始まっているかは
    //   **activePlayers に席が入っているか**で見る（ホーム画面では空）。
    return (getState().activePlayers || []).length > 0;
  } catch {
    return false;
  }
}
// オプションの項目名とパネルの題。対局中だけ「山札一覧」。
export function deckViewerTitle() {
  return isDeckListMode() ? t("deckviewer.titleDeck") : t("deckviewer.title");
}

function buildCardTile(def, showCount) {
  const tile = document.createElement("button");
  tile.type = "button";
  // 🔴【#737・続き802】**色は CSS（style.css の .deck-viewer-tile）が持つ。**
  //   じか書きだと明暗2テーマの上書きが効かず、明るいテーマでも暗いままになる。
  tile.className = "deck-viewer-tile";
  // 🔴【#924・続き953】カード名を**絵の下端に重ねる**ので、余白と隙間は 0 にする
  //   （余白が残ると、重ねた名前が絵の外へずれる）。地と枠（＝無し）は CSS が持つ。
  tile.style.cssText = `
    position: relative; display: flex; flex-direction: column; align-items: center;
    gap: 0; padding: 0; border-radius: calc(0.45rem / var(--dv-k, 1)); cursor: pointer;
    font-family: sans-serif; text-align: center;
  `;

  // 🔴【#660 の続き・2026-11-14（続き716）】ユーザー報告「**拡張と1stの効果文テキストが
  //   表示されてないです**」（山札一覧の画像つき）。
  //   0th拡張・1st EDITION は**文字を焼き込んだ絵を持たない**ので、`getCardImagePath` が返す
  //   のは**文字なしの下地**。通常カードだけ文字が焼かれているため、**並ぶと拡張だけ空っぽ**に見える。
  //   🔴 続き714 でここは「サムネは小さくて読めないから」と**見送ったが、それは判断違いだった**
  //     ——読めるかどうかではなく、**隣と見た目が揃っているか**の問題だった。
  //   ⇒ そういう札は `<img>` ではなく **showCardFace でカード面を組み立てる**
  //     （カード面は入れ物に対する割合で組まれているので、小さくしても崩れない）。
  //   ⚠ 文字を焼き込んだ絵を持つ札（リメイク34種）は**今までどおり img**
  //     ＝一覧に DOM のカード面を大量に作らない（99種ぶん作ると重い）。
  // 🔴【#738・続き793】**限定報酬の札は、持っていない間は伏せる。**
  //   報告「カード一覧でハテナのしえんしゃ押すと中身見れちゃう」。続き780 で伏せたのは
  //   **コレクションの画面だけ**で、ここ（図鑑のカード一覧）は塞いでいなかった。
  //   ⚠ 塞ぐのは**4か所全部**（名前・絵・拡大・補足）。どれか1つ残ると中身が割れる。
  //   ⚠ 持ち物がまだ読めていない時は**伏せる側に倒す**（迷ったら隠す）。
  // 🔴【続き934】**いま選んでいる山札に入っている札は伏せない。**
  //   ユーザー判断 2026-12-01 で「0thリメイク ＋ クラファン限定」を**誰でも遊べる**ように
  //   したので、志炎者は**持っていなくても対局で出てくる**（山札の中身は持ち物とは別）。
  //   そこで一覧だけ「？」にすると、**遊べるのに読めない**＝一覧が嘘をつくことになる。
  //   しかも対局ではカードの面に効果文が出るので、ここで隠しても何も守れない。
  //   ⚠ #738 の趣旨（**遊べない間**の限定札を割らない）は残っている。
  const 伏せる = (() => {
    if (!CF_NORMAL_CARDS.some((d) => d.id === def.id)) return false;
    if (いまの山に入っているか(def.id)) return false;
    try {
      const c = getCollection();
      return !(Number(c?.cards?.[def.id]) > 0);
    } catch (err) {
      return true;
    }
  })();

  const face = document.createElement("div");
  // 🔴【#924・続き953】落ち影は style.css（.deck-viewer-face）。大きさだけここ。
  //   ⚠ 4.2rem → 5.2rem。名前が絵の中へ入ったぶん縦が空いたので、そこを絵に回している
  //     （タイル全体の高さは前とほぼ同じ＝PC の詰まり方は変わらない）。
  face.className = "deck-viewer-face";
  face.style.cssText =
    "position: relative; width: calc(5.2rem / var(--dv-k, 1)); height: calc(5.2rem / var(--dv-k, 1));" +
    "border-radius: var(--card-corner); overflow: hidden;";
  if (伏せる) {
    // 色だけは出す（色順の格子で灰色の札だけ浮くと「壊れている」ように見える＝続き780）。
    face.style.cssText +=
      "display: flex; align-items: center; justify-content: center; opacity: 0.9;" +
      "background: var(--color-" + def.color + ", #666);";
    const q = document.createElement("div");
    q.textContent = "？";
    // ⚠ 自前の濃い地を持つので文字色を決め打ちしてよい（教訓15 の例外）。黄・桃でも読めるよう影を付ける。
    q.style.cssText =
      "font-size: calc(2.2rem / var(--dv-k, 1)); font-weight: bold; color: #fff;" +
      "text-shadow: 0 0.1rem 0.3rem rgba(0,0,0,0.75);";
    face.appendChild(q);
  } else if (hasNoPrintedFace(def.id)) {
    showCardFace(face, def.id, null); // アプリが文字を描く
  } else {
    const img = document.createElement("img");
    img.src = getCardImagePath(def.id);
    img.alt = cardDisplayName(def.id);
    img.loading = "lazy";
    img.style.cssText = "width: 100%; height: 100%; object-fit: cover; display: block;";
    face.appendChild(img);
  }
  tile.appendChild(face);

  // 🔴【2026-11-14・続き717】ユーザー指示「**図鑑のここは山札一覧ではなくカード一覧に
  //   しよう。なので中のカードも枚数表示は不要です。**」
  //   ⇒ 「山札に何枚入っているか」の札（×N）は外す。ここは**カードの一覧**であって、
  //     山の中身の話ではない。
  //   ⚠ def.count 自体は残す（山札の構成を作る側＝cards-data.js が使っている）。

  // 【続き722】対局中の山札一覧でだけ、山に何枚入っているかを出す。
  if (showCount && def.count > 0) {
    const n = document.createElement("div");
    n.textContent = t("deckviewer.countN", { n: def.count });
    n.style.cssText =
      "position: absolute; right: calc(0.25rem / var(--dv-k, 1)); top: calc(0.25rem / var(--dv-k, 1));" +
      "padding: 0 calc(0.3rem / var(--dv-k, 1)); border-radius: calc(0.6rem / var(--dv-k, 1));" +
      "background: rgba(15, 23, 32, 0.82); color: #fff;" +
      "font-size: calc(0.6rem / var(--dv-k, 1)); line-height: 1.5; font-weight: bold; z-index: 1;";
    // ⚠ 絵の中へ（タイルに付けると、札より広い所の右上＝札の外に出る）。
    face.appendChild(n);
  }

  const name = document.createElement("div");
  name.textContent = 伏せる ? "？？？" : cardDisplayName(def.id);
  // 🔴【#924・続き953】名前は**絵の下端に重ねる**（地のぼかしと白文字は style.css）。
  //   ⚠ 絵の外に書いていた時は3行まで見せていたが、重ねる以上は絵を隠しすぎないことが先。
  //     ⇒ **2行で切って…を出す**（前は3行で**黙って切れていた**ので、切れたことが分かる
  //        ぶんむしろ正直になっている）。切れた時のために**全文を title に入れる**。
  //   ⚠ 文字色の決め打ちは教訓15 の例外（自前の濃い地を持つ）。
  name.className = "deck-viewer-name";
  name.style.cssText =
    "position: absolute; left: 0; right: 0; bottom: 0;" +
    "padding: calc(0.7rem / var(--dv-k, 1)) calc(0.2rem / var(--dv-k, 1)) calc(0.16rem / var(--dv-k, 1));" +
    "font-size: calc(0.6rem / var(--dv-k, 1)); line-height: 1.15; font-weight: bold;" +
    "display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;";
  tile.title = name.textContent;
  // 🔴 **絵の中**へ入れる（タイルへ付けると、タイルは列いっぱいに広がるので
  //   重ねた地が札の左右からはみ出す＝実測で見つけた）。face は overflow:hidden なので
  //   札の丸い角でそのまま切り取られる。
  face.appendChild(name);

  // ホバー（PC）で拡大プレビュー。
  // 🔴 伏せた札には拡大を付けない（付けると中身が割れる）。
  if (!伏せる) tile.addEventListener("mouseenter", () => showDeckPreview(def));
  tile.addEventListener("mouseleave", hideDeckPreview);

  // 長押し（スマホ）で拡大プレビュー。長押しが発火した後のクリックは、補足モーダルを
  // 開かずプレビューを閉じるだけにする（長押しとタップを区別する）。
  let holdTimer = null;
  let didLongPress = false;
  tile.addEventListener(
    "touchstart",
    () => {
      didLongPress = false;
      if (伏せる) return; // 🔴 伏せた札は長押しでも出さない
      holdTimer = setTimeout(() => {
        didLongPress = true;
        showDeckPreview(def);
      }, 300);
    },
    { passive: true }
  );
  const cancelHold = () => {
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    hideDeckPreview();
  };
  tile.addEventListener("touchend", cancelHold);
  tile.addEventListener("touchmove", cancelHold);
  tile.addEventListener("touchcancel", cancelHold);

  tile.addEventListener("click", () => {
    if (didLongPress) {
      didLongPress = false;
      return; // 長押しプレビュー後のクリックは無視
    }
    hideDeckPreview();
    // 🔴【#738・続き793】伏せた札は**補足のモーダルも開かない**（中身が割れる）。
    if (伏せる) return;
    // 【続き624】拡大モーダルも初めて必要になった時に作る（起動時には作らない）。
    // 🔴 ここで作る形にしておくと、山札一覧を開かずに buildDeckSections() だけを
    //    使う側（図鑑）から押された時も落ちない（元は initDeckViewer で作っていたので
    //    「initDeckViewer後に呼ぶこと」という前提が要っていた）。
    if (!showCardModal) showCardModal = buildCardModal();
    showCardModal(def);
  });

  return tile;
}

function buildSection(title, cardDefs, showCount) {
  const section = document.createElement("div");
  section.style.cssText = "margin-bottom: 0.8rem;";

  const heading = document.createElement("div");
  // 対局中は「何種」ではなく「何種・合計何枚」を出す（山の中身の話なので枚数が主役）。
  const 合計 = cardDefs.reduce((a, c) => a + (c.count > 0 ? c.count : 1), 0);
  heading.textContent = showCount
    ? t("deckviewer.sectionDeck", { title, n: cardDefs.length, total: 合計 })
    : t("deckviewer.section", { title, n: cardDefs.length });
  heading.className = "deck-viewer-heading"; // 色は style.css（#737・続き802）
  heading.style.cssText = `
    font-weight: bold; margin-bottom: calc(0.4rem / var(--dv-k, 1));
    padding-bottom: calc(0.3rem / var(--dv-k, 1));
    font-size: calc(0.85rem / var(--dv-k, 1));
    font-family: sans-serif;
  `;
  section.appendChild(heading);

  const grid = document.createElement("div");
  // 🔴【#924・続き953】列の幅と隙間も --dv-k で割る（割らないと、札だけ大きくして
  //   列が狭いままになり、札同士が重なる）。
  grid.style.cssText =
    "display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(5.6rem / var(--dv-k, 1)), 1fr));" +
    "gap: calc(0.5rem / var(--dv-k, 1));";
  for (const def of cardDefs) {
    grid.appendChild(buildCardTile(def, showCount));
  }
  section.appendChild(grid);
  return section;
}

// タイルクリックで開く、カード拡大画像＋補足テキストのモーダル。
function buildCardModal() {
  const backdrop = document.createElement("div");
  backdrop.id = "deck-card-modal-backdrop";
  backdrop.style.cssText = "position: fixed; inset: 0; background: rgba(0, 0, 0, 0.7); z-index: 2100; display: none;";

  const modal = document.createElement("div");
  modal.id = "deck-viewer-card-modal"; // 色は style.css（#737・続き802）
  modal.style.cssText = `
    position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
    width: min(62rem, calc(94vw / var(--stage-scale, 1)));
    max-height: calc(92vh / var(--stage-scale, 1)); overflow-y: auto;
    /* 【続き1093】角丸はやめる（インラインなので CSS の装丁が届かない唯一の箱だった）。 */
    border-radius: 0; padding: 1rem; z-index: 2101;
    font-family: sans-serif; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6);
    display: none;
  `;

  // 拡大画像の右隣に補足テキストを並べ、縦スクロールをなるべく減らす
  // （狭い画面ではflex-wrapで縦積みにフォールバック）。
  const content = document.createElement("div");
  content.style.cssText = "display: flex; gap: 0.8rem; margin-bottom: 0.8rem; flex-wrap: wrap;";

  const img = document.createElement("div");
  // 🔴【#721】絵を大きくする。実測（932x430）では **107px** しかなかった。
  //   ⚠ **ステージの中で vh / vw をそのまま使わない。** vh は「実画面」の高さなので、
  //     body ごと倍率で縮むぶん**二重に小さくなる**（58vh のつもりが画面では 119px だった）。
  //     ⇒ `--stage-scale` で割って打ち消す（ミニロックが style.css で使っているのと同じ手）。
  //     rem はもともとステージ側の物差しなので割らない。
  // 🔴【#845・#854・続き880】**`align-self: flex-start` を忘れない。**
  //   横並びの flex は既定で高さいっぱいに伸びる（align-items: stretch）ので、
  //   右の列の文が長い札（我忘れの白き龍など）では**カードの枠が縦へ伸びて正方形でなくなる**。
  //   枠の絵は `background-size: cover` なので、縦に伸びた箱では**横が切り落とされ**、
  //   「illustration : YGM」の頭が消え、題名と ONLY の印が重なった（報告の絵がまさにこれ）。
  //   ⚠ `aspect-ratio` より stretch の高さが勝つので、aspect-ratio だけでは守れない。
  //   ⓘ まったく同じ直しが `.card-note-image`（style.css）に 2026-11-10・B-4 で入っている。
  //     あちらの写しをここに書いた時に、この1語だけが落ちた。
  img.style.cssText =
    "position: relative; width: min(28rem, calc(56vh / var(--stage-scale, 1)), calc(46vw / var(--stage-scale, 1))); flex-shrink: 0; align-self: flex-start; border-radius: var(--card-corner); display: block; aspect-ratio: 1 / 1; overflow: hidden; background-size: cover; background-position: center; background-repeat: no-repeat;";

  const textCol = document.createElement("div");
  // ⚠ min-width は**絵より小さく**しておく（狭い画面で縦積みに落ちるのを妨げない）。
  textCol.style.cssText = "flex: 1 1 16rem; min-width: 0;";

  const name = document.createElement("div");
  name.style.cssText = "font-weight: bold; font-size: 1.35rem; margin-bottom: 0.5rem; line-break: strict;";

  const note = document.createElement("div");
  note.className = "deck-viewer-note"; // 色は style.css（#737・続き802）
  note.style.cssText = `
    padding: 0.5rem; border-radius: 0.25rem;
    font-size: 1rem; line-height: 1.7; white-space: pre-wrap; line-break: strict;
  `;
  textCol.appendChild(name);
  textCol.appendChild(note);
  content.appendChild(img);
  content.appendChild(textCol);

  function close() {
    backdrop.style.display = "none";
    modal.style.display = "none";
  }
  function open(def) {
    showCardFace(img, def.id, getCardImagePath(def.id));
    img.setAttribute("aria-label", cardDisplayName(def.id));
    name.textContent = cardDisplayName(def.id);
    note.textContent = getCardNote(def.id) || def.note || t("deckviewer.noNote");
    backdrop.style.display = "block";
    modal.style.display = "block";
  }

  modal.appendChild(createModalCloseX(close));
  modal.appendChild(content);
  backdrop.addEventListener("click", close);

  document.body.appendChild(backdrop);
  document.body.appendChild(modal);

  return open;
}

function buildPanel(close) {
  const panel = document.createElement("div");
  panel.id = "deck-viewer-panel";
  // ユーザー要望「山札一覧は全画面表示にしましょう」。中央モーダルではなく画面いっぱいに
  // 広げ、中身は縦スクロールで見せる。
  // 🔴【#827・続き857】上端の帯（#option-area）はこの画面より手前に在るので、
  //   上の余白を帯のぶん空ける。**じか書き（cssText）は CSS の上書きが効かない**ので、
  //   ここで直に書く（続き721・737 と同じ家族）。値は共通の --page-top-safe。
  panel.style.cssText = `
    position: fixed; inset: 0; overflow-y: auto;
    padding: calc(var(--page-top-safe, 3.4rem) + 0.6rem) 1.2rem 2rem; z-index: 2001;
    font-family: sans-serif; font-size: 0.85rem;
    display: none;
  `;

  const titleEl = document.createElement("div");
  titleEl.id = "deck-viewer-title";
  titleEl.textContent = deckViewerTitle();
  titleEl.style.cssText = "font-weight: bold; margin-bottom: 0.6rem; padding-right: 1.6rem;";
  // 🔴【#641】左上に名前のある戻る口を置く（✕ だけだと『見当たらない』という報告になる）。
  const backBtn = document.createElement("button");
  backBtn.id = "deck-viewer-back";
  backBtn.textContent = t("common.back");
  backBtn.style.cssText = "margin-bottom: 0.6rem;";
  backBtn.addEventListener("click", close);
  panel.appendChild(backBtn);
  panel.appendChild(titleEl);
  const closeX = createModalCloseX(close);
  // 🔴【#641】この一覧は全画面＋縦スクロール。✕ を中の要素のままにすると
  //   **下へスクロールした時に画面の外へ流れて見えなくなる**。貼り付けたままにする。
  closeX.style.position = "fixed";
  panel.appendChild(closeX);

  // 【続き722】中身は開くたびに作り直す（対局中かどうか・カードセットが変わるため）。
  const body = document.createElement("div");
  body.id = "deck-viewer-body";
  panel.appendChild(body);
  if (isUiV2()) {
    closeX.remove(); // 戻る所は左上の1つだけ
    dressPageWorld(panel, { キューブ: 3, 戻る: backBtn, 題: titleEl });
  }

  return panel;
}

// 山札一覧の中身（3セクション）だけを組み立てて返す。図鑑／ルールブックの全画面版
// （codex-page.js）からも使う。カードのクリック→拡大のモーダルは初めて押された時に
// 作られるので（続き624）、initDeckViewer より先に呼んでも構わない。
// 🔴【#640】**出す時だけ**色で並べ直す（表そのものは触らない＝サーバー側の写しと
//   ズレない）。同じ色の中の順は変えない（安定）ので、既に色で揃っている一覧は
//   1枚も動かない。動くのは**表の末尾に足された札**（紅の鉄拳）だけ。
// 🔴【続き740】色の順は **src/card-sort.js に1つだけ**置いた（ここ・マイデッキ編集・
//   コレクションの3か所に同じ表が生まれかけたため）。
const 色でそろえる = sortCardDefsByColor;
export function buildDeckSections(opts = {}) {
  const wrap = document.createElement("div");
  // 🔴 対局中（山札一覧）は **getDeckNormalCards()** をそのまま出す——あれが
  //   「この対局の山をどう組むか」を決めている本人なので、ここで組み直すと必ずズレる
  //   （まぜるの時の配分も、1st を選んだ時にどの33種が入るかも、全部あちらが持っている）。
  const 枚数を出す = !!opts.showCount;
  if (枚数を出す) {
    wrap.appendChild(buildSection(t("deckviewer.normal"), 色でそろえる(getDeckNormalCards()), true));
    wrap.appendChild(buildSection(t("deckviewer.eternal"), getEternalCards(), true));
    wrap.appendChild(buildSection(t("deckviewer.first"), FIRST_CARDS, true));
    return wrap;
  }
  // 0th拡張を選んでいる時は、その33種を先に出す（いま山札に入っているものが上に来るように）。
  // 🔴 「まぜる」の時は両方出す。既定（リメイク）では**1枚も出さない**——この関数は図鑑からも
  //   使われるので、遊んでいる人に未公開のカードが並ばないようにする。
  // 🔴 「いま山札に入っているものだけ」を出す。セットが3つ以上になったので、
  //   「REMAKE 以外なら0th拡張」のような**裏返しの条件では足りない**（1st EDITION を
  //   選んだ時に0th拡張が並んでしまう）。⇒ セットごとに**何を出すかを直接書く**。
  // 🔴【#739・続き802】ユーザー要望「**カード一覧は設定中の山札ではなく、すべてのカードが
  //   表示されていて欲しい**」。⇒ 対局が始まっていない時（図鑑から開いた時）は**全部出す**。
  //   ⚠ 対局中は今までどおり **その対局の山の中身だけ**（上の `枚数を出す` の枝＝#740）。
  //     「一覧に無い札が出てくる」のが困るのは対局中の話で、図鑑は読み物なので逆。
  //   🔴【続き851 で変わった】**「全部」は管理者だけ**になった（下の `全部出す` の注）。
  //     管理者以外にはリメイクの33種だけが並ぶ。
  // 🔴【続き851】ユーザー指示「**図鑑のカード一覧も管理者以外はリメイクだけにしておいて**」。
  //   ⇒ 「全部出す」そのものを**管理者だけ**にした。管理者以外に残るのは下のセットごとの枝だけで、
  //   既定は REMAKE なので **通常19＋エターナル7＋ファースト7 ＝ リメイクの33種**だけが並ぶ。
  //   ⚠ **セットごとの枝は外さない**——エディションを選べるのは管理者だけ（続き850）だが、
  //     万一セットが remake 以外になっている人には**その山の中身**が並ばないといけない
  //     （「一覧に無い札が対局で出てくる」のが、この関数でいちばん困る形）。
  //   ⚠ 志炎者（限定報酬）もここで消える。伏せ札（「？」）で楽しみを見せるのは
  //     コレクションの側の役目（#738・続き780）で、あちらは今までどおり。
  const 全部出す = !!opts.showAll && isAdminUser();
  const セット = getCardSet();
  const 混ぜる = セット === CARD_SETS.MIXED || 全部出す;
  if (セット === CARD_SETS.EX0 || 混ぜる) {
    wrap.appendChild(buildSection(t("deckviewer.ex0"), 色でそろえる(EX0_NORMAL_CARDS)));
  }
  if (セット === CARD_SETS.FIRST_ED || 混ぜる) {
    wrap.appendChild(buildSection(t("deckviewer.firstEd"), 色でそろえる(FIRST_ED_NORMAL_CARDS)));
  }
  // 🔴【続き840】旧0th は**「まぜる」にも入るようになった**（ユーザー指示「混ぜるには
  //   旧0th混ぜよう！」）。⇒ まぜるを選んでいる時も出す。**出し忘れると「一覧に無い札が
  //   対局で出てくる」**（この関数の上のコメントのとおり、いちばん困る形）。
  //   ⚠ 旧0th は**管理者だけ**。「全部出す」時だけはそこを変えない
  //     （まぜる自体が管理者だけのセットなので、混ぜるの枝には要らない）。
  if (セット === CARD_SETS.OLD_0TH || セット === CARD_SETS.MIXED || 全部出す) {
    wrap.appendChild(buildSection(t("deckviewer.old0th"), 色でそろえる(OLD0TH_NORMAL_CARDS)));
  }
  // 🔴【続き782】リメイク＋志炎者。リメイクの19種と志炎者7種の**両方**を出す。
  //   ⚠ 片方だけ出すと「一覧に無い札が出てくる」になる（この関数の上のコメントの通り）。
  if (セット === CARD_SETS.REMAKE_CF || 全部出す) {
    wrap.appendChild(buildSection(t("deckviewer.cf"), 色でそろえる(CF_NORMAL_CARDS)));
    // 🔴【続き934】**この3種も同じ山札に入っている**ので、一緒に出す。
    //   片方だけ出すと「一覧に無い札が対局で出てくる」になる（上の注のとおり）。
    wrap.appendChild(buildSection(t("deckviewer.new"), 色でそろえる(NEW_NORMAL_CARDS)));
  }
  if (セット === CARD_SETS.REMAKE || セット === CARD_SETS.REMAKE_CF || 混ぜる || 全部出す) {
    wrap.appendChild(buildSection(t("deckviewer.normal"), 色でそろえる(NORMAL_CARDS)));
  }
  // エターナル。🔴 1st EDITION を選んでいる時は**その対局で実際に出てくるのは1st のEカード**
  //   なので、そちらを出す（getEternalCards と同じ判断。ズレると「一覧に無い札が出てくる」）。
  wrap.appendChild(buildSection(t("deckviewer.eternal"), getEternalCards()));
  wrap.appendChild(buildSection(t("deckviewer.first"), FIRST_CARDS));
  // 1st EDITION の Fカード7種。⚠ **まだどの山にも入れていない**（ファーストカードを1st の
  //   ものに差し替えるかは別途相談）ので、「ここにあるよ」と見せるだけ。
  //   見せるのは 1st を選んでいる人だけ＝遊んでいる人に未公開のカードは並ばない。
  if (セット === CARD_SETS.FIRST_ED || 全部出す) {
    wrap.appendChild(buildSection(t("deckviewer.firstEd1st"), FIRST_ED_FIRST_CARDS));
  }
  return wrap;
}

let openDeckViewerFn = null;

// 「⚙ オプション」の中の「📋 山札一覧」項目から呼ぶ（以前は右上に専用ボタンがあったが、
// 右上のボタン列を整理するためオプションメニューに統合した）。
export function openDeckViewer() {
  openDeckViewerFn?.();
}

export function initDeckViewer() {
  let panel = null;
  let backdrop = null;
  function close() {
    if (!panel) return; // まだ組み立てていない＝開いていないので何もしない
    panel.style.display = "none";
    backdrop.style.display = "none";
  }
  function open() {
    ensureBuilt();
    // 🔴 開くたびに中身を作り直す。対局が始まると「カード一覧」→「山札一覧（枚数入り）」に
    //   変わるし、カードセットも対局ごとに変わるので、1回組んだきりだと**古い顔のまま**になる。
    const 枚数 = isDeckListMode();
    const 題 = panel.querySelector("#deck-viewer-title");
    if (題) 題.textContent = deckViewerTitle();
    const 中 = panel.querySelector("#deck-viewer-body");
    if (中) {
      中.innerHTML = "";
      // 🔴【#739 #740・続き802】対局中は**その対局の山の中身**（枚数入り）、
      //   対局が始まっていない時は**すべてのカード**（図鑑は読み物なので）。
      中.appendChild(buildDeckSections({ showCount: 枚数, showAll: !枚数 }));
    }
    // 🔴🔴【#1069・続き1140】**設定より必ず手前に出す。**
    //   設定のパネルはふだん z-index 1002 だが、**ホーム等の全画面ページが開いている間だけ
    //   2701 まで上がる**（style.css の body.full-screen-page-active）。この一覧は 2001 なので、
    //   ホームから設定を開いて一覧を出すと**設定の後ろに隠れ**、うっすら透けて見えていた。
    //   ⚠ 数字を書き換えるのではなく**その時の設定より上**にする（名簿にしない＝また別の
    //     画面が上がった時に同じことが起きないように）。設定が閉じていれば今までどおり 2001。
    const 設定 = document.getElementById("options-menu-panel");
    const 設定のz = 設定 && getComputedStyle(設定).display !== "none"
      ? parseInt(getComputedStyle(設定).zIndex, 10) || 0
      : 0;
    panel.style.zIndex = String(Math.max(2001, 設定のz + 2));
    backdrop.style.zIndex = String(Math.max(2000, 設定のz + 1));
    panel.style.display = "block";
    backdrop.style.display = "block";
  }
  openDeckViewerFn = open;

  // 【続き624】**パネルの組み立ては「初めて開く時」まで遅らせる**（続き623 の管理者パネルと同じ形）。
  function ensureBuilt() {
    if (panel) return;
    panel = buildPanel(close);
    backdrop = createBackdrop(close, { dim: true, zIndex: 2000 });
    // ハマりどころ: 他のパネル（admin.js/options-menu.js等）と違い、ここだけ生成直後に
    // display:noneを付け忘れていたため、ページを開いた瞬間から画面全体が薄暗いbackdropで
    // 覆われていた。1回目のクリックはこのbackdrop自身をclose()するだけに消費され、
    // 実際にはマウスがまだ動いていない（クリックだけでは新しいpointermoveが発生しない）ため、
    // 盤面のホバー演出が効き始めるにはもう1回の操作が必要になる、という体感になっていた。
    backdrop.style.display = "none";

    document.body.appendChild(backdrop);
    document.body.appendChild(panel);
  }
}
