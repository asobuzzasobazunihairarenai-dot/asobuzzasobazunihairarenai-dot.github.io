// 背景画像の選択。画像素材/背景/配下に複数種類（現在3種）が用意されたため、プレイマットと
// 同じ「左下の自分専用ステータスエリアのアイコンから選べる」方式にする。他の実物画像素材と
// 同じ理由でgit管理外（.gitignoreの/assets/backgrounds/参照）。
// ユーザー要望「アカウントに紐づけてほしい」を受け、ログイン中はso7_user_profilesに保存し
// ログインするたびに復元する（online.jsのsaveMyPreference/registerAppearanceApplier参照）。

import { createModalCloseX, createBackdrop } from "./ui-helpers.js";
import { setIconLabel } from "./ui-icons.js";
import { saveMyPreference, isItemUnlocked, openShop } from "./online.js";
import { t } from "./ui-text.js";
import { setThumbSrc } from "./image-thumbs.js"; // UI英語化フェーズ13
import { isNewYear } from "./season.js"; // 【続き1236】お正月の初日の出

// 【続き1235】立体の世界の「時間」。2周（ラウンド）ごとに 朝→昼→夕方→夜 と進み、1局がほぼ1日になる。
//   数字は 2026-12-29 に、実際に遊ばれた48戦を数えて決めた（1局はだいたい6〜10周）。
//   path が昼の絵。ほかの3枚は times + "dawn.webp" など（tools/make-*.py が同じ視点で描く）。立体の形は共通。
//   *_SHADE は、絵の外（カメラが大きく動いた時だけ見える所）の色に掛ける、時間ごとの明るさと色。
const TIME_NAMES = ["dawn", "noon", "dusk", "night"];
const ROUNDS_PER_TIME = 2;
const BLUE_SHADE = [[1.01, 0.85, 0.9], [1.23, 1.23, 1.21], [1.24, 0.93, 0.75], [0.45, 0.52, 0.64]];
const GRAY_SHADE = [[0.77, 0.78, 0.78], [1, 1, 1], [0.74, 0.74, 0.75], [0.49, 0.47, 0.49]];

export const BACKGROUND_OPTIONS = [
  // 【続き1157】色を失った異世界（このゲームの舞台）。1枚の床ではなく、盤のまわりに立つ立体。
  // world: true の背景は .table-background-bg を使わず、gray-world.js（WebGL）と
  // style.css の body.table-bg-world（WebGL が無い時）が描く。絵は tools/make-gray-world.py が作る。
  { id: "world", labelKey: "bg.world", path: "assets/backgrounds/gray-world3.webp", dark: true, world: true, mesh: "assets/world/gray-world3.json", home: "assets/home/wasteland.webp", times: "assets/backgrounds/gray-world3-", shade: GRAY_SHADE, newYear: { home: "assets/home/wasteland-newyear.webp", shade: [1.02, 1.02, 1.02] } },
  // 【続き1230】2つめの世界（ユーザー案）。絵と立体は tools/make-blue-country.py が作る。🔴 path と mesh は必ず同じ回の組。
  { id: "blue", labelKey: "bg.blue", path: "assets/backgrounds/blue-country2.webp", dark: true, world: true, mesh: "assets/world/blue-country.json", home: "assets/home/blue-country.webp", times: "assets/backgrounds/blue-country2-", shade: BLUE_SHADE, victory: { times: "assets/world/victory-blue-", dim: [0.02, 0.08, -0.02, -0.16], pages: true, back: ["#9fb4dc", "#1d2f5c", "#050912"] }, newYear: { home: "assets/home/blue-country-newyear.webp", shade: [1.08, 0.92, 0.74] } },
  // ユーザー指定の既定背景（assets/backgrounds/gray.webp、元は画像素材/背景/灰.webp）。
  // 選択保存の無い人はこれで開始する（下のselectedBackgroundId初期値＝"gray"）。
  { id: "gray", labelKey: "bg.gray", path: "assets/backgrounds/gray.webp" },
  { id: "1", labelKey: "bg.n", labelParams: { n: 1 }, path: "assets/backgrounds/1.webp", dark: true },
  // ユーザーが追加した高画質版（元画像はpng、2.5MB超のため読み込みがやや重い点は
  // 承知の上でラインナップに追加）。
  { id: "1-hq", labelKey: "bg.nHq", labelParams: { n: 1 }, path: "assets/backgrounds/1-hq.png", dark: true },
  { id: "2", labelKey: "bg.n", labelParams: { n: 2 }, path: "assets/backgrounds/2.webp" },
  // 🔴【2026-12-25・続き1155】**この絵は gray.webp と1バイトも違わない**（SHA-256 が一致）。
  //   それなのに gray は無料・こちらは100コインだったので、**既に持っている絵を買えてしまう**
  //   状態だった。⇒ hidden を立てて**ピッカーとショップから外す**。
  //   ⚠ **一覧からは消さない**——消すと、既にこれを選んでいる人の id が解決できなくなり、
  //     既定（暗い方）へ勝手に変わってしまう。残しておけば今までどおり同じ絵が出る。
  { id: "3", labelKey: "bg.n", labelParams: { n: 3 }, path: "assets/backgrounds/3.webp", hidden: true },
];

// 🔴【続き1179】**背景は立体の世界（world: true）だけにする**（続き1230 で2種類になった）（ユーザー指示 2026-12-26「背景設定している
//   ユーザー達も強制的にこの3D背景に…一旦他の背景はラインナップから一旦なくそう！持ち物からも非表示」）。
//   「一旦」なので、消さずに**ここ1つで隠している**。false に戻せば、ほかの背景とショップの棚が全部戻る。
//   ⚠ **変える入口（マイページ・左下・右クリック）は残す**（同日の続き「後々変えれるようにするから、
//     マイページで変更できるようにはしておいて」）。選択画面には、立体の世界だけが並ぶ。
// ⚠ 前に選んだ平らな背景（アカウントの background_id）は、本人が世界を選び直すまで残る。購入の記録には触らない。
export const ONLY_WORLD_BACKGROUND = true;
function isBackgroundOffered(option) {
  return !option.hidden && (!ONLY_WORLD_BACKGROUND || option.world);
}

// 【2026-12-25・続き1155】**既定を暗い方（背景1）にした。** 明るい灰色の石畳だと盤と明るさが
// ほぼ同じで、盤が浮かず色も負けていた（実測の絵で確認）。1-hq の方が綺麗だが **2.5MB ＝他の
// 10〜15倍**あるので、既定には軽い方（167KB・ほぼ同じ構図）を置く。
// ⚠ **既に自分で選んだ人の見た目は変わらない**（main.js の registerAppearanceApplier が
//   `if (backgroundId)` で復元するため。変わるのは一度も選んでいない人だけ）。
// 【続き1157】その後、既定を「色を失った世界」へ替えた（同じく、選んだことのない人だけ変わる）。
let selectedBackgroundId = "world";
// 【続き1230】この端末で最後に選んだ世界。ログインの返事を待つ間に、前の景色が一瞬見えるのを防ぐ（正はアカウントの方）。
const LAST_KEY = "so7-background-last";
try {
  const last = localStorage.getItem(LAST_KEY);
  if (BACKGROUND_OPTIONS.some((b) => b.id === last && b.world)) selectedBackgroundId = last;
} catch (e) { /* 読めなければ既定のまま */ }

// 【続き1156】背景が暗いかどうかを body に伝える。盤面のライト配色（theme-light-ingame）は
// 「盤面のまわりは明るい」前提で文字を焦げ茶にしているので、暗い背景では**文字が沈んで読めない**
// （続き1155 で既定を暗くした時に実際に起きた）。背景に直接書く文字だけを明るくするための印。
// ⚠ 背景を足す時は、暗い絵なら BACKGROUND_OPTIONS に dark: true を付ける。
function applyBackgroundTone() {
  const option = BACKGROUND_OPTIONS.find((b) => b.id === selectedBackgroundId);
  document.body?.classList.toggle("table-bg-dark", !!option?.dark);
  document.body?.classList.toggle("table-bg-world", !!option?.world);
  // 立体が出るまでと、WebGL が使えない端末のための控えの絵（style.css の .scene が使う）
  if (option?.world) document.body?.style.setProperty("--world-image", `url("${new URL(option.path, document.baseURI)}")`);
  // ホームと各ページの景色。変数にしてあるので、開いている画面もその場で替わる（続き1230）
  if (option) document.body?.style.setProperty("--home-scene", `url("${new URL(option.home || option.path, document.baseURI)}")`);
  // お正月だけ、ホームは初日の出。ほかのページは文字が多いので、いつもの暗い景色のまま（続き1236）
  if (option?.newYear && isNewYear()) document.body?.style.setProperty("--home-front", `url("${new URL(option.newYear.home, document.baseURI)}")`);
  else document.body?.style.removeProperty("--home-front");
}
applyBackgroundTone();

// 立体の世界の絵と形（gray-world.js が読む）。立体でない背景なら null。
export function getSelectedWorld() {
  const option = BACKGROUND_OPTIONS.find((b) => b.id === selectedBackgroundId);
  if (!option.world) return null;
  const time = Math.floor((worldRound - 1) / ROUNDS_PER_TIME) % TIME_NAMES.length;
  const sunrise = TIME_NAMES[time] === "dawn" && option.newYear && isNewYear(); // お正月の朝は、初日の出（続き1236）
  return {
    image: TIME_NAMES[time] === "noon" ? option.path : `${option.times}${sunrise ? "newyear" : TIME_NAMES[time]}.webp`,
    mesh: option.mesh,
    shade: sunrise ? option.newYear.shade : option.shade[time],
    slow: worldRoundSlow,
  };
}

// 【続き1242】勝利の場面の舞台（ユーザー判断: 勝利演出は背景によって変わる。ショップでは売らない）。
// 🔴 背景を足す時は、盤の絵・立体・ホームの絵と一緒に、この舞台の絵（1440x810・大きな床が下の2割に来る構図）も作る。
//   書いていない背景は、灰色の荒野の祭壇になる。times があれば、勝った時の時間の絵を使う。
export function getVictoryStage() {
  const v = BACKGROUND_OPTIONS.find((o) => o.id === selectedBackgroundId)?.victory;
  if (!v) return { plate: "assets/world/victory-altar.webp" };
  const time = Math.floor((worldRound - 1) / ROUNDS_PER_TIME) % TIME_NAMES.length;
  return { ...v, plate: `${v.times}${TIME_NAMES[time]}.webp`, dim: v.dim[time] }; // dim＝光を見せるために景色を暗くする量の足し引き（夜は元が暗い）
}

// 【続き1235】いま何周目か。main.js が盤を描き直すたびに伝える（対戦の外は1周目＝朝）。
// 周回は盤の状態に入っているので、オンラインでは全員が同じ時間を見て、途中の対戦へ戻っても同じ時間になる。
// 1周進んだ時だけ、ゆっくり移る。新しい対戦・途中から戻った時は、すぐその時間にする。
let worldRound = 1;
let worldRoundSlow = false;
export function setWorldRound(round) {
  const next = Math.max(1, round || 1);
  if (next === worldRound) return;
  worldRoundSlow = next === worldRound + 1;
  worldRound = next;
}

// 【続き1243】対局の曲と環境音が見る、いまの背景と時間（0=朝 1=昼 2=夕方 3=夜）。
// 🔴 背景を足す時は、sound.js の GAME_SCENES にも曲と環境音を書く（書いていない背景は、灰色の世界の曲だけになる）。
export function getGameScene() {
  return { id: selectedBackgroundId, time: Math.floor((worldRound - 1) / ROUNDS_PER_TIME) % TIME_NAMES.length };
}

// 盤の下に敷く床の絵。立体の世界を選んでいる時は床を敷かない（null）。
export function getSelectedFloorPath() {
  const option = BACKGROUND_OPTIONS.find((b) => b.id === selectedBackgroundId);
  return option.world ? null : option.path;
}

// 【続き1198】ホームの景色。背景を増やす時は、その背景の home にホーム用の絵（1600x900・床に7つの
// 光の輪が描いてある物）を書く。無い背景は、盤の下に敷く絵をそのまま使い、光の輪は CSS が足す。
export function getHomeScene() {
  const option = BACKGROUND_OPTIONS.find((b) => b.id === selectedBackgroundId);
  const path = option.home || option.path;
  return { path, front: option.newYear && isNewYear() ? option.newYear.home : path, litFloor: !!option.home }; // front＝ホームだけの絵（お正月）
}

export function getSelectedBackgroundPath() {
  return BACKGROUND_OPTIONS.find((b) => b.id === selectedBackgroundId).path;
}

// ユーザー要望「背景画像を購入できるようにする」への対応。既定の「背景1」は無料、
// 高画質版は少し高め、それ以外は均一価格にした。まだ具体的な金額指定が無い
// プレースホルダー（対局終了ごとの通貨獲得額50、supabase_setup_so7.sqlの
// so7_award_match_currency参照、が基準）。実際の値は後で調整すること。
function getBackgroundCost(id) {
  if (id === "world") return 0; // 既定背景は無料
  if (id === "blue") return 300; // ユーザー判断（続き1232）。本番の値段表にも同じ行を入れてある
  if (id === "gray") return 0;
  if (id === "1") return 0;
  if (id === "1-hq") return 150;
  return 100;
}

// shop-content.js（ショップのカタログ）がこのまま使えるよう、このモジュール自身の
// BACKGROUND_OPTIONSを唯一の正としてitem一覧を組み立てて返す。
// 表示用の背景名（英語化フェーズ13: 使う時に解決する）。
export function backgroundLabel(option) {
  return option?.labelKey ? t(option.labelKey, option.labelParams || {}) : option?.label || "";
}
export function getBackgroundShopItems() {
  return BACKGROUND_OPTIONS.filter(isBackgroundOffered).map((b) => ({
    itemKey: `background:${b.id}`,
    label: backgroundLabel(b),
    cost: getBackgroundCost(b.id),
    imagePath: b.path,
  }));
}

// ログイン直後、アカウントに保存済みの選択を読み込んで適用する時にも使う
// （online.jsのloadMyPreferences経由、registerAppearanceApplier参照）。
export function setSelectedBackgroundId(id) {
  const option = BACKGROUND_OPTIONS.find((b) => b.id === id);
  if (!option || (ONLY_WORLD_BACKGROUND && !option.world)) return; // 前に選んだ平らな背景が届いても、いまは切り替えない
  if (selectedBackgroundId === id) return;
  selectedBackgroundId = id;
  try { localStorage.setItem(LAST_KEY, id); } catch (e) { /* 覚えられなくても、いまの表示は変わる */ }
  applyBackgroundTone();
  helpers?.render();
  window.dispatchEvent(new CustomEvent("admin:change")); // マイページ着せ替えのサムネ即時更新用
}

// setup-animation.js/playmat.js等と同じ「main.jsから自分のrenderを注入してもらう」
// 循環import回避パターン。ピッカーで選び直した直後に盤面へ即反映するためだけに使う。
let helpers = null; // { render }
export function registerBackgroundHelpers(h) {
  helpers = h;
}

// 左下の自分専用ステータスエリアからいつでも選び直せるピッカー（playmat.jsの
// openPlaymatPicker()と同じ見た目・構造）。プレイマットと同じく全プレイヤーに反映される
// 見た目（盤面の背景そのもの）だが、まずはローカルの見た目切り替えのみ実装する。
export function openBackgroundPicker() {
  const modal = document.createElement("div");
  modal.id = "background-picker-modal";
  const close = () => {
    backdrop.remove();
    modal.remove();
  };
  const backdrop = createBackdrop(close, { zIndex: 10001 });

  const title = document.createElement("div");
  title.className = "piece-skin-modal-title";
  title.textContent = t("bg.title");

  const grid = document.createElement("div");
  grid.className = "piece-skin-modal-grid";
  for (const option of BACKGROUND_OPTIONS) {
    if (!isBackgroundOffered(option)) continue;
    const swatch = document.createElement("button");
    swatch.className = "piece-skin-swatch";
    if (selectedBackgroundId === option.id) swatch.classList.add("is-selected");
    const img = document.createElement("img");
    // 【2026-11-04・#505】同上（原寸6枚で36MB）。
    setThumbSrc(img, option.path);
    img.alt = backgroundLabel(option);
    swatch.appendChild(img);
    if (option.world) {
      // 真ん中はどれも灰色の床なので、まわりの景色が見える左側を切り出し、名前も添える（続き1230）
      img.style.objectPosition = "0% 50%";
      swatch.classList.add("has-name");
      const name = document.createElement("span");
      name.className = "piece-skin-swatch-name";
      name.textContent = backgroundLabel(option);
      swatch.appendChild(name);
    }
    // ユーザー要望「背景画像を購入できるようにする」への対応。未所持の有料背景は
    // 選べないようにし、代わりにショップを開く。
    const itemKey = `background:${option.id}`;
    const cost = getBackgroundCost(option.id);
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
        openShop("background");
        return;
      }
      setSelectedBackgroundId(option.id);
      saveMyPreference({ background_id: option.id }).catch((err) => console.error("saveMyPreference failed", err));
      close();
    });
    grid.appendChild(swatch);
  }

  modal.appendChild(createModalCloseX(close));
  modal.appendChild(title);
  modal.appendChild(grid);
  document.body.appendChild(backdrop);
  document.body.appendChild(modal);
}
