// ショップ（ユーザー要望「ゲーム内通貨を実装し、駒スキンやアバター、カード裏面、
// プレイマット背景を購入できるようにする」）。通貨表示（currency-display.js）をクリック
// するか、各ピッカー（piece-skins.js等）でロックされた項目をクリックすると開く
// （online.jsのregisterShopOpener経由、main.jsが注入する）。
//
// ユーザー要望「商品の見た目がわかるといい。見た目を並べてそこに金額を載せるのが
// わかりやすいかな？おしゃれに並べてください」＋「ショップのビジュアルはMTGAストアの
// 感じを目指したい。モーダルではなく画面全体を使って表示させよう」への対応。
// カテゴリをタブで切り替え、選んだカテゴリの中身を大きめの画像カードのグリッドで
// 表示する（旧・折りたたみ+テキスト行の一覧から作り直した）。中央固定の小さいモーダル
// から、画面全体を使う専用ページ的な表示に変更したため、外側クリックで閉じる
// backdropはもう不要（パネル自体が画面全体を覆うため、外側＝押せる場所が存在しない）。
// 閉じるのは右上の✕ボタンのみ。各カードの画像は各モジュールのgetXShopItems()が返す
// imagePathをそのまま使う。

import { getCachedUser, isAdminUser, getMyCurrencyBalance, isItemUnlocked, purchaseItem } from "./online.js";
import { setIconLabel } from "./ui-icons.js";
import { refreshCurrencyDisplay } from "./currency-display.js";
import { SHOP_CATEGORIES, getShopCompletionStats } from "./shop-content.js";
// 🔴【続き977】箱の絵は**既にある描き方**を使う（新しく作らない）。
//   ⚠ deck-box-3d.js は何も import しない葉なので、輪にならない。
import { buildDeckBox3d } from "./deck-box-3d.js";
import { isUiV2 } from "./ui-v2.js";
import { dressPageWorld } from "./page-world.js";
import { getHomeScene } from "./background.js";
import { t } from "./ui-text.js";
import { ギフト価格 } from "./gift-price.js"; // 🔴【続き1121】贈る時の値段（2割引き・画面用の写し）
import { onLangChange } from "./i18n.js";
// 【続き732】通貨アイコン（セヴル）を文の中へ差し込む共通部品。
import { setTextWithCoin } from "./ui-helpers.js";
// 🔴【続き1024】買えた／買えなかった瞬間の音と光（ユーザー要望「演出強化」→「全部やろう！！」）。
import { playSound } from "./sound.js";
import { 飾りを控えるか } from "./reward-flair.js";
import { getSkinImagePathForVariant } from "./piece-skins.js";
import { petSpriteSrc } from "./pet-skins.js";
// #231: 全画面ページは「同時に1つだけ」に統一する。他のページの opener（ranking/help/profile）は
// 互いを閉じてから開くが、ショップだけ他を閉じておらず、マイページ(z2650)を開いたまま
// ショップ(z2601)を開くとショップが背面になっていた（nav-layering-check が検知）。ここも他を閉じる。
// これらのモジュールは closeShopPanel を import している（循環）が、いずれも hoisted な
// export function を実行時に呼ぶだけなので安全（ranking↔help↔profile 既存の循環と同じ形）。
import { closeRankingPage } from "./ranking-page.js";
import { closeHelpPanel } from "./help.js";
import { closeProfilePage } from "./profile-page.js";

// 商品名（UI英語化フェーズ13: labelKey を持つ商品は使う時に解決する。従来の label もそのまま通す）。
function itemLabel(item) {
  return item?.labelKey ? t(item.labelKey) : item?.label || "";
}

let panelEl = null;
let balanceEl = null;
let completionEl = null;
let statusEl = null;
// 【続き722】「所持済みを隠す」（既定オフ・端末に覚える）。
const HIDE_OWNED_KEY = "so7-shop-hide-owned";
let hideOwned = (() => {
  try {
    return localStorage.getItem(HIDE_OWNED_KEY) === "1";
  } catch {
    return false;
  }
})();
let tabsEl = null;
let gridEl = null;
let backBtnEl = null;
let titleTextEl = null;
let activeCategoryKey = SHOP_CATEGORIES[0]?.key ?? null;
// 🔴【続き1024】買った直後の品のキー（棚を作り直した後の札を光らせるため。buildItemCard 参照）。
let 買った直後のキー = null;

function close() {
  if (panelEl) panelEl.style.display = "none";
  // ショップを閉じたら上部オプションエリアの前面化フラグも外す。
  document.body.classList.remove("shop-open");
}

function setStatus(text, isError) {
  if (!statusEl) return;
  statusEl.textContent = text ?? "";
  statusEl.classList.toggle("is-error", !!isError);
}

// so7_purchase_itemが投げる例外メッセージ（supabase_setup_so7.sql参照）をそのまま
// ユーザー向けの日本語に変換する。
function describePurchaseError(err) {
  const message = String(err?.message ?? err ?? "");
  if (message.includes("insufficient_balance")) return t("shop.alert.notEnough");
  if (message.includes("already_owned")) return t("shop.alert.alreadyOwned");
  if (message.includes("not_authenticated")) return t("shop.alert.loginNeeded");
  return t("shop.buyFailed", { msg: message });
}

// ショップのペット画像をクリックするとアクションを1つ再生する（ユーザー要望2026-08-12
// 「ペット画像をクリックすると欠伸等のいろんなアクションをしてくれるように」）。クリックの
// たびに順番でアクションが変わり、再生し終えると通常姿(static)へ戻る。アニメ素材(webp)は
// それ自体がループ再生されるので、src差し替え＋一定時間後に戻すだけでよい。jumpは静止1コマ
// のためCSSのバウンス(.shop-pet-bounce)を併用してはねて見せる。
const PET_ACTIONS = [
  { motion: "jump", dir: "front", ms: 640, bounce: true },
  { motion: "yawn", dir: "front", ms: 1700 },
  { motion: "walk", dir: "right", ms: 1400 },
  { motion: "ear", dir: "front", ms: 1500 },
  { motion: "walk", dir: "left", ms: 1400 },
  { motion: "idle", dir: "front", ms: 1700 },
];
function attachPetPlayground(thumb, img, sprite) {
  thumb.classList.add("shop-thumb-pet");
  img.title = t("shop.petTip");
  let ai = 0;
  let revertTimer = null;
  const toStatic = () => {
    img.src = petSpriteSrc(sprite, "front", "static");
    img.classList.remove("shop-pet-bounce");
  };
  img.addEventListener("click", (e) => {
    e.stopPropagation(); // カード全体やロックのクリック挙動と混ざらないように。
    const a = PET_ACTIONS[ai % PET_ACTIONS.length];
    ai += 1;
    if (revertTimer) clearTimeout(revertTimer);
    img.classList.remove("shop-pet-bounce");
    void img.offsetWidth; // 連打時もバウンスを再度効かせるためのreflow。
    img.src = petSpriteSrc(sprite, a.dir, a.motion);
    if (a.bounce) img.classList.add("shop-pet-bounce");
    revertTimer = setTimeout(toStatic, a.ms);
  });
}

function buildItemCard(item) {
  const card = document.createElement("div");
  card.className = "shop-item-card";
  // 🔴【続き1024】買った直後の札だけ金色に光らせる（1回だけ）。
  //   ⚠ **買った瞬間の札に class を足しても消える**——`renderGrid()` が棚を丸ごと
  //     作り直すので、その札ごと捨てられる。だから「どの品を買ったか」を覚えておいて、
  //     **作り直された後の札**に付ける（1回使ったら忘れる）。
  if (買った直後のキー && item.itemKey === 買った直後のキー) {
    買った直後のキー = null;
    if (!飾りを控えるか()) card.classList.add("is-just-bought");
  }

  // ユーザー要望2026-08-08「MTGAストアのように、商品ごとに背景を用意したい。暫定として
  // 商品そのものを半透明で巨大化した画像を背景にする」。商品画像を拡大・ぼかし・半透明で
  // カード背面に敷く（下端はマスクで薄くして文字を読みやすく）。CSSは .shop-item-bg 参照。
  const bg = document.createElement("div");
  bg.className = "shop-item-bg";
  // 🔴【続き977】**絵の無い品では url("undefined") を書かない。**
  //   まだ売っていない箱には imagePath が無いので、そのまま書くとブラウザが
  //   `/undefined` を取りに行って 404 になる（実測の 404 の数え上げが捕まえた）。
  if (item.imagePath) {
    bg.style.backgroundImage = `url("${item.imagePath}")`;
  }
  card.appendChild(bg);
  // 【続き497】ペット商品だけは背面の飾りを水彩画の1枚絵にする（ユーザー要望）。
  // background-image は読み込みの失敗を教えてくれないので、先に Image で確かめてから
  // 差し替える＝素材が無い環境では今までどおりスプライトのままになる。
  if (item.bgImagePath && item.bgImagePath !== item.imagePath) {
    const probe = new Image();
    probe.onload = () => {
      bg.classList.add("is-portrait");
      bg.style.backgroundImage = `url("${item.bgImagePath}")`;
    };
    probe.src = item.bgImagePath;
  }

  const thumb = document.createElement("div");
  thumb.className = "shop-item-thumb";
  const isPieceSkin = item.previewColors && typeof item.variant === "number";
  let img = null;
  let cubeFaces = null; // 駒スキンのキューブ3面（色スウォッチで差し替えるため保持）
  if (item.comingSoon) {
    // 🔴【続き977】ユーザー案「**箱の絵と黒のベタ塗りのマスキングに天面にはハテナマーク**」。
    //   ⇒ `buildDeckBox3d` は**絵の組**も受け取れる（続き835）ので、`{ edge: 黒 }` だけ渡すと
    //     **真っ黒な箱**が既存の作りのまま出る＝新しい描き方を1つも足さない。
    //   ⚠ `filter: brightness(0)` で黒くするのは**禁じ手**——箱は preserve-3d なので
    //     filter は枝ごと2Dに潰す（教訓1。このリポジトリで2回踏んでいる）。
    thumb.classList.add("shop-thumb-comingsoon");
    // 【続き1193】パック。開けられる人（管理者）には本物の袋、ほかの人には黒い袋とハテナ。
    if (item.pack) {
      const 袋 = document.createElement("div");
      袋.className = "shop-pack" + (isAdminUser() ? "" : " is-secret");
      if (isAdminUser()) 袋.style.backgroundImage = 'url("assets/ui-v2/pack-0th-face.webp")';
      else 袋.textContent = "?";
      袋.setAttribute("aria-hidden", "true");
      thumb.appendChild(袋);
    }
    const box = item.pack ? null : buildDeckBox3d({ edge: "#0d0b09" }, { size: 110 });
    if (box) {
      // 天面（蓋）にハテナを載せる。⚠ 面そのものに足す（箱の外に置くと一緒に回らない）。
      const lid = box.querySelector(".deck-box-face.is-front");
      if (lid) {
        const q = document.createElement("span");
        q.className = "shop-comingsoon-q";
        q.textContent = "?";
        q.setAttribute("aria-hidden", "true");
        lid.appendChild(q);
      }
      thumb.appendChild(box);
    }
  } else if (item.itemKey === "mydeck-extra-slots") {
    // マイデッキ枠(+2): 箱風のミニ画像を2つ並べる（ユーザー要望2026-08-12）。
    thumb.classList.add("shop-thumb-slotboxes");
    for (let i = 0; i < 2; i++) {
      const box = document.createElement("div");
      box.className = "shop-slot-box";
      const face = document.createElement("div");
      face.className = "shop-slot-box-face";
      face.style.backgroundImage = `url("${item.imagePath}")`;
      box.appendChild(face);
      thumb.appendChild(box);
    }
  } else if (isPieceSkin) {
    // 駒スキン: 立方体（キューブ）に見えるよう、同じ駒画像を上・前・右の3面に貼る（ユーザー要望）。
    thumb.classList.add("shop-thumb-cube");
    const cube = document.createElement("div");
    cube.className = "shop-cube";
    cubeFaces = ["top", "front", "right"].map((f) => {
      const face = document.createElement("div");
      face.className = "shop-cube-face shop-cube-" + f;
      face.style.backgroundImage = `url("${item.imagePath}")`;
      cube.appendChild(face);
      return face;
    });
    thumb.appendChild(cube);
  } else {
    img = document.createElement("img");
    img.src = item.imagePath;
    img.alt = itemLabel(item);
    thumb.appendChild(img);
    // ペット商品は画像クリックで色々なアクション（ジャンプ/欠伸/歩行/耳ピク/固有待機）を
    // 順番に見せる（ユーザー要望2026-08-12）。sprite付き商品（getPetShopItems）だけ有効。
    if (item.sprite) attachPetPlayground(thumb, img, item.sprite);
  }

  // 🔴【続き977】まだ売っていない品は**買えない**。
  //   ⚠ `isItemUnlocked` を通さない——値段も決まっていないので「持っている/いない」の
  //     話そのものが当てはまらない。リボンだけ「近日公開」にして、下段は作らない。
  const owned = item.comingSoon ? false : (item.cost === 0 || isItemUnlocked(item.itemKey));
  // ユーザー要望「ショップのビジュアルはMTGA(Magic: The Gathering Arena)ストアの感じを
  // 目指したい。一つ一つの商品を目立たせてかっこよく並べたい」への対応。所持状況は
  // 画像の隅にリボン風バッジで見せ（MTGAの「SALE」等のリボンと同じ発想）、下段の
  // ボタンは価格だけに専念させる。
  const ribbon = document.createElement("span");
  ribbon.className = "shop-item-ribbon";
  if (item.comingSoon) {
    ribbon.classList.add("is-comingsoon");
    ribbon.textContent = t("shop.ribbon.comingSoon");
    thumb.appendChild(ribbon);
  } else if (owned) {
    ribbon.classList.add(item.cost === 0 ? "is-free" : "is-owned");
    ribbon.textContent = item.cost === 0 ? t("shop.ribbon.free") : t("shop.ribbon.owned");
    thumb.appendChild(ribbon);
  } else {
    thumb.classList.add("is-locked");
    const lockBadge = document.createElement("span");
    lockBadge.className = "shop-item-thumb-lock";
    setIconLabel(lockBadge, "lock", "");
    thumb.appendChild(lockBadge);
  }
  card.appendChild(thumb);

  // ユーザー要望（続き84）「駒スキンは1種類につき7色あるが、今は赤しか見えていない。
  // 7色見られるようにしたい」。piece-skins.jsのgetSkinShopItems()が付けている
  // previewColors/variantがある項目（駒スキンのみ）だけ、サムネイル下に色スウォッチの
  // 行を出す。クリックするとそのカードの画像だけをその場で差し替える（実際に使う色は
  // ファーストカードで決まるため、ここでの色選択は見た目の確認用）。
  if (item.previewColors && typeof item.variant === "number") {
    const swatchRow = document.createElement("div");
    swatchRow.className = "shop-item-color-swatches";
    let activeSwatch = null;
    for (const color of item.previewColors) {
      const swatch = document.createElement("button");
      swatch.type = "button";
      swatch.className = "shop-item-color-swatch";
      swatch.style.setProperty("--swatch-color", `var(--color-${color})`);
      swatch.title = color;
      if (color === item.previewColors[0]) {
        swatch.classList.add("is-active");
        activeSwatch = swatch;
      }
      swatch.addEventListener("click", () => {
        const path = getSkinImagePathForVariant(color, item.variant);
        // 駒スキンはキューブ3面を、それ以外は通常のimgを差し替える。
        if (cubeFaces) cubeFaces.forEach((f) => (f.style.backgroundImage = `url("${path}")`));
        else if (img) img.src = path;
        // 背景の半透明スキン画像も選んだ色に追従させる（不具合報告: 色を変えても背景が
        // 赤(既定のitem.imagePath)のままだった。サムネイルだけ差し替えて背景を忘れていた）。
        bg.style.backgroundImage = `url("${path}")`;
        activeSwatch?.classList.remove("is-active");
        swatch.classList.add("is-active");
        activeSwatch = swatch;
      });
      swatchRow.appendChild(swatch);
    }
    card.appendChild(swatchRow);
  }

  const labelEl = document.createElement("div");
  labelEl.className = "shop-item-card-label";
  labelEl.textContent = itemLabel(item);
  card.appendChild(labelEl);

  const footer = document.createElement("div");
  footer.className = "shop-item-card-footer";
  if (item.pack && isAdminUser()) {
    const 開く = document.createElement("button");
    開く.type = "button";
    開く.className = "shop-item-buy";
    開く.textContent = t("shop.openPack");
    開く.addEventListener("click", () => {
      void import("./card-pack-ui.js").then((m) => m.openCardPackPanel(true)).catch((err) => console.error("card-pack-ui load failed", err));
    });
    footer.appendChild(開く);
  } else if (item.comingSoon) {
    // 🔴【続き977】まだ売っていない品は**押せるボタンを作らない**（押せない約束を
    //   残さない＝#729 の家族）。値段も決まっていないので、1行だけ静かに置く。
    const 準備 = document.createElement("div");
    準備.className = "shop-item-comingsoon-note";
    準備.textContent = t("shop.comingSoonNote");
    footer.appendChild(準備);
  } else if (owned) {
    // 🔴【#914・続き937】ユーザー報告「**ショップアイテムの金額がみえないです！！！**」。
    //   それまでは「リボンで伝えているから下段は空ける」としていたが、**持っている物の
    //   値段が丸ごと消える**ので、全部そろっている列（送ってもらった絵では駒スキン）では
    //   **金額が画面に1つも出ない**。実測で並べて確かめた:
    //     ・何も持っていない状態 … 値段のボタンが出る（🪙80・白字・はみ出し0）
    //     ・全部持っている状態 … **ボタンごと出ない**
    //   ⇒ 持っていても**値段は静かに出す**（押せない1行）。買えるかどうかとは別に、
    //     「これはいくらの品か」は見えていてよい。
    //   ⚠ 無料の品には出さない（リボンが「無料」と言っているので、0 を並べても意味が無い）。
    //   ⚠ **押せるボタンにはしない**（買えないので＝押せない約束を残さない＝#729 の家族）。
    if (item.cost > 0) {
      const 値段 = document.createElement("div");
      値段.className = "shop-item-price-owned";
      setTextWithCoin(値段, t("shop.buyPrice", { n: item.cost }));
      footer.appendChild(値段);
    }
  } else {
    const buyBtn = document.createElement("button");
    buyBtn.type = "button";
    buyBtn.className = "shop-item-buy";
    // 🔴【#844 #846・続き871】**絵文字ではなく本物のセヴルアイコン**にそろえる
    //   （ユーザー指摘「購入金額のとこの通貨のアイコンが違う！**金色で真ん中が
    //   四角くくり抜かれているのがセヴルアイコン**です！総点検を！」）。
    //   ⚠ 並びは**アイコン → 金額**（#846「セヴルアイコンの横に金額がいいかも」）。
    setTextWithCoin(buyBtn, t(isUiV2() ? "shop.buyFor" : "shop.buyPrice", { n: item.cost }));
    buyBtn.addEventListener("click", async () => {
      if (!getCachedUser()) {
        setStatus(t("shop.alert.buyLoginNeeded"), true);
        return;
      }
      buyBtn.disabled = true;
      setStatus(t("shop.buying"));
      try {
        await purchaseItem(item.itemKey, item.cost);
        setStatus(t("shop.purchased", { name: itemLabel(item) }));
        // 🔴【続き1024】買えた瞬間の手応え。いままで**文字が1行変わるだけ**だった
        //   （643行あって音もアニメも0）。⚠ 新しい音源は足していない——
        //   「置く音」＋「色が揃った音」の2段で『支払って手に入った』を作る。
        try {
          playSound("cardPlace", { rate: 1.15 });
          setTimeout(() => playSound("coins", { gain: 0.9 }), 150);
        } catch {
          /* 音は best-effort（ここで転ぶと買えたのに棚が直らない） */
        }
        買った直後のキー = item.itemKey;
        await Promise.all([refreshCurrencyDisplay(), refreshBalance()]);
        renderGrid();
      } catch (err) {
        setStatus(describePurchaseError(err), true);
        // 🔴 買えなかった時も音で返す（セヴルが足りない・すでに持っている等）。
        //   **低い音**にする＝明るい音だと買えたように聞こえる。
        try {
          playSound("cardFlip", { rate: 0.62, gain: 0.8 });
        } catch {
          /* 音は best-effort */
        }
        買った直後のキー = null;
        buyBtn.disabled = false;
      }
    });
    footer.appendChild(buyBtn);
  }

  // 🔴【続き1121】**フレンドに贈る**（ユーザー要望「ショップにギフト価格を追加したい！
  //   フレンドに贈る場合は半額になるとか！」→ ユーザー判断「**二割引き**」）。
  //   ⚠ **自分が持っているかどうかとは関係なく出す**——自分がもう持っている品こそ
  //     「これ良かったよ」と贈りたくなる。
  //   ⚠ まだ売っていない品（comingSoon）・無料の品には出さない。
  if (!item.comingSoon && item.cost > 0) {
    const giftBtn = document.createElement("button");
    giftBtn.type = "button";
    giftBtn.className = "shop-item-gift";
    // 🔴【#1055・続き1126】**セヴルのアイコンを出す。** それまで「贈る 64」と
    //   数字だけだったので、64 が値段だと読み取れなかった（買う側は {icon} を出している）。
    setTextWithCoin(giftBtn, t("gift.button") + " {icon} " + ギフト価格(item.cost));
    giftBtn.addEventListener("click", () => {
      void import("./gift-ui.js").then((m) =>
        m.openGiftPicker(
          { itemKey: item.itemKey, label: itemLabel(item), cost: item.cost },
          {
            onStatus: (msg, bad) => setStatus(msg, bad),
            onSent: async () => {
              await Promise.all([refreshCurrencyDisplay(), refreshBalance()]);
            },
          },
        ),
      ).catch((err) => console.error("gift-ui load failed", err));
    });
    footer.appendChild(giftBtn);
  }
  card.appendChild(footer);

  return card;
}

// 【続き1204】荒野の店。左の台に選んだ品を大きく飾り、右の棚から選ぶ。
// 🔴 台に飾るのは buildItemCard そのもの（値段・購入・贈る・7色の見本・ペットの動きを二重に書かない）。
//   棚の小さな絵も、同じ札から絵の部分だけを借りる。
const 選んだ品 = {}; // 棚ごとに覚える（買った後に並びが変わっても、同じ品を見せたままにする）
function 店を並べる(category, items) {
  const 巻き = gridEl.dataset.cat === category.key ? gridEl.querySelector(".sw-shelf")?.scrollTop ?? 0 : 0;
  gridEl.dataset.cat = category.key;
  gridEl.innerHTML = "";
  const 台 = document.createElement("div");
  台.className = "sw-stage is-" + category.key;
  const 棚 = document.createElement("div");
  棚.className = "sw-shelf";
  gridEl.append(台, 棚);
  if (!items.length) {
    const 空 = document.createElement("div");
    空.className = "sw-empty";
    空.textContent = hideOwned ? t("shop.allOwned") : "";
    棚.appendChild(空);
    return;
  }
  const 飾る = (item) => {
    選んだ品[category.key] = item.itemKey;
    台.replaceChildren(buildItemCard(item));
    if (item.movingImagePath) {
      // 動く駒装飾は、台の上だけ動く絵にする（読めるまでは止まった絵のまま）
      const 動 = new Image();
      動.onload = () => {
        const 今の絵 = 台.querySelector(".shop-item-thumb img");
        if (今の絵 && 選んだ品[category.key] === item.itemKey) 今の絵.src = 動.src;
      };
      動.src = item.movingImagePath;
    }
    台.querySelector(".shop-item-price-owned")?.prepend(t("shop.ribbon.owned"));
    for (const b of 棚.children) {
      const 今 = b.dataset.key === item.itemKey;
      b.classList.toggle("is-on", 今);
      b.setAttribute("aria-pressed", 今 ? "true" : "false");
    }
  };
  for (const item of items) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "sw-tile";
    b.dataset.key = item.itemKey;
    b.setAttribute("aria-label", itemLabel(item));
    b.title = itemLabel(item);
    const 値 = document.createElement("span");
    値.className = "sw-price";
    if (item.comingSoon) {
      値.textContent = t("shop.comingSoonNote");
    } else if (item.cost === 0) 値.textContent = t("shop.ribbon.free");
    else if (isItemUnlocked(item.itemKey)) 値.textContent = t("shop.ribbon.owned");
    else {
      値.classList.add("is-cost");
      setTextWithCoin(値, t("shop.buyPrice", { n: item.cost }));
    }
    b.append(棚の絵(item), 値);
    b.addEventListener("click", () => {
      setStatus("");
      飾る(item);
    });
    棚.appendChild(b);
  }
  飾る(items.find((i) => i.itemKey === 選んだ品[category.key]) ?? items[0]);
  棚.scrollTop = 巻き;
}
function 棚の絵(item) {
  const 光らせる品 = 買った直後のキー; // 買った直後の光は台の札のもの（ここで使い切らない）
  買った直後のキー = null;
  const 絵 = buildItemCard(item).querySelector(".shop-item-thumb");
  買った直後のキー = 光らせる品;
  return 絵;
}

function renderGrid() {
  if (!isUiV2()) gridEl.innerHTML = "";
  const category = SHOP_CATEGORIES.find((c) => c.key === activeCategoryKey) ?? SHOP_CATEGORIES[0];
  if (!category) return;
  // 所持しているか（buildItemCard と同じ数え方。式を2か所に書かないよう、ここでも
  // cost 0＝最初から持っている扱いにそろえる）。
  const 持っている = (item) => item.cost === 0 || isItemUnlocked(item.itemKey);
  let items = category.items.slice();
  if (hideOwned) items = items.filter((item) => !持っている(item));
  // 未所持を先に（同じ組の中の並びは元のまま＝安定なので、既に並んでいる順番は崩れない）。
  items.sort((a, b) => Number(持っている(a)) - Number(持っている(b)));
  if (isUiV2()) return 店を並べる(category, items);
  if (!items.length) {
    const empty = document.createElement("div");
    empty.id = "shop-panel-empty";
    empty.textContent = hideOwned ? t("shop.allOwned") : "";
    gridEl.appendChild(empty);
    return;
  }
  for (const item of items) {
    gridEl.appendChild(buildItemCard(item));
  }
}

function renderTabs() {
  tabsEl.innerHTML = "";
  for (const category of SHOP_CATEGORIES) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "shop-tab";
    if (category.key === activeCategoryKey) tab.classList.add("is-active");
    tab.textContent = t(category.labelKey);
    tab.addEventListener("click", () => {
      activeCategoryKey = category.key;
      renderTabs();
      renderGrid();
    });
    tabsEl.appendChild(tab);
  }
}

async function refreshBalance() {
  if (!balanceEl) return;
  const user = getCachedUser();
  if (!user) {
    balanceEl.textContent = t("shop.balance.loginPrompt");
    if (completionEl) completionEl.textContent = "";
    return;
  }
  const balance = await getMyCurrencyBalance();
  // 【続き732】通貨アイコン（セヴル）を文の中へ。絵文字 🪙 はやめた。
  setTextWithCoin(balanceEl, t("shop.balance", { n: balance }));
  // ユーザー要望「ショップ画面とマイページにアイテムコンプリート率を表示したい」への対応。
  if (completionEl) {
    const { owned, total, percent } = getShopCompletionStats();
    completionEl.textContent = t("shop.completion", { percent, owned, total });
  }
}

// ユーザー要望「モーダルではなく画面全体を使って表示させよう」への対応。ヘッダー
// MTGA風の横スクロール帯の操作（ユーザー要望2026-08-08）。①マウスホイール(縦)→横スクロール
// （横入力=トラックパッド等はネイティブに任せる）。②「適当な場所を掴んでドラッグ」で横へ流せる
// （マウスのみ。タッチはネイティブの横スワイプがそのまま効く）。ドラッグ後のクリックは無効化して
// 「掴んで流しただけで購入される」誤操作を防ぐ。scroll-snapは外し（不安定の原因）、自由スクロール。
function wireHorizontalScroll(el) {
  el.addEventListener(
    "wheel",
    (e) => {
      if (el.scrollWidth <= el.clientWidth) return; // 横に溢れていなければ何もしない
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // 横入力はネイティブへ
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    },
    { passive: false }
  );

  let dragging = false;
  let startX = 0;
  let startScroll = 0;
  let movedPx = 0;
  let pid = null;
  el.addEventListener("pointerdown", (e) => {
    if (document.body.classList.contains("shop-adjust-mode")) return; // 位置調整モード中はドラッグ=画像調整
    if (e.pointerType !== "mouse" || e.button !== 0) return; // タッチはネイティブ横スワイプ
    if (el.scrollWidth <= el.clientWidth) return;
    dragging = true;
    movedPx = 0;
    startX = e.clientX;
    startScroll = el.scrollLeft;
    pid = e.pointerId;
    el.classList.add("is-dragging");
  });
  const onMove = (e) => {
    if (!dragging || e.pointerId !== pid) return;
    const dx = e.clientX - startX;
    if (Math.abs(dx) > movedPx) movedPx = Math.abs(dx);
    el.scrollLeft = startScroll - dx;
  };
  const onUp = (e) => {
    if (!dragging || e.pointerId !== pid) return;
    dragging = false;
    el.classList.remove("is-dragging");
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  // 6px以上ドラッグしていたら、その直後のクリック（購入等）は無効化する。
  el.addEventListener(
    "click",
    (e) => {
      if (movedPx > 6) {
        e.stopPropagation();
        e.preventDefault();
        movedPx = 0;
      }
    },
    true
  );
}

// ユーザー要望2026-08-08「位置調整はスライダーだけでなく実際に画像を触ってドラッグでも」。
// 管理者モードの「ショップ：画像をドラッグで位置調整」ON（body.shop-adjust-mode）中だけ有効。
// 商品画像(.shop-item-thumb)上のドラッグ→--shop-thumb-x/y、それ以外のカード上→--shop-bg-x/y を
// 更新する（全商品連動）。値は :root のインラインCSS変数に書き（スライダーと同じ経路）、
// admin:shop-adjust-change を投げて管理者パネルのスライダー表示・出力を追従させる。
function wireShopAdjustDrag(el) {
  let adj = null;
  const remOf = (name) => {
    const n = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
    return Number.isFinite(n) ? n : 0;
  };
  el.addEventListener(
    "pointerdown",
    (e) => {
      if (!document.body.classList.contains("shop-adjust-mode")) return;
      const card = e.target.closest(".shop-item-card");
      if (!card) return;
      const onThumb = !!e.target.closest(".shop-item-thumb");
      const xVar = onThumb ? "--shop-thumb-x" : "--shop-bg-x";
      const yVar = onThumb ? "--shop-thumb-y" : "--shop-bg-y";
      adj = {
        xVar,
        yVar,
        startX: e.clientX,
        startY: e.clientY,
        startXRem: remOf(xVar),
        startYRem: remOf(yVar),
        pid: e.pointerId,
        root: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
      };
      e.preventDefault();
      e.stopPropagation();
    },
    true // capture: 横スクロールドラッグ・購入クリックより先に奪う
  );
  const move = (e) => {
    if (!adj || e.pointerId !== adj.pid) return;
    const dx = (e.clientX - adj.startX) / adj.root;
    const dy = (e.clientY - adj.startY) / adj.root;
    document.documentElement.style.setProperty(adj.xVar, (adj.startXRem + dx).toFixed(2) + "rem");
    document.documentElement.style.setProperty(adj.yVar, (adj.startYRem + dy).toFixed(2) + "rem");
    window.dispatchEvent(new CustomEvent("admin:shop-adjust-change"));
  };
  const up = (e) => {
    if (adj && e.pointerId === adj.pid) adj = null;
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

// （タイトル・残高・達成率・閉じるボタン）を上部に固定し、タブ＋商品グリッドは
// その下の残り全高を使ってスクロールする、という2段構成にした。
function buildPanel() {
  const panel = document.createElement("div");
  panel.id = "shop-panel";

  const header = document.createElement("div");
  header.id = "shop-panel-header";

  // ユーザー要望（続き85）「ショップもほかの全画面ページに合わせ、『戻る』ボタンを
  // 左上に設置してください。右上の×ボタンは削除で」。profile-page.js/
  // ranking-page.jsと同じ「← 戻る」文言・左上配置に揃える。
  const backBtn = document.createElement("button");
  backBtn.type = "button";
  backBtn.id = "shop-panel-back";
  backBtn.textContent = t("common.back");
  backBtnEl = backBtn;
  backBtn.addEventListener("click", close);
  header.appendChild(backBtn);

  const titleEl = document.createElement("div");
  titleEl.id = "shop-panel-title";
  const titleIcon = document.createElement("img");
  titleIcon.src = "assets/icons/store.png";
  titleIcon.alt = "";
  titleEl.appendChild(titleIcon);
  const titleText = document.createElement("span");
  titleText.className = "shop-panel-title-text";
  titleText.textContent = t("shop.title");
  titleTextEl = titleText;
  titleEl.appendChild(titleText);
  header.appendChild(titleEl);

  const headerInfo = document.createElement("div");
  headerInfo.id = "shop-panel-header-info";
  balanceEl = document.createElement("div");
  balanceEl.id = "shop-panel-balance";
  headerInfo.appendChild(balanceEl);
  completionEl = document.createElement("div");
  completionEl.id = "shop-panel-completion";
  headerInfo.appendChild(completionEl);
  header.appendChild(headerInfo);

  panel.appendChild(header);

  statusEl = document.createElement("div");
  statusEl.id = "shop-panel-status";
  panel.appendChild(statusEl);

  // 🔴【続き722】ユーザーの問い「所持済みをデフォで非表示にしようか？並び替えやソートが
  //   できるようにする？」への答え。
  //   ① **既定で隠すのはやめた**——買ったものが画面から消えると「自分が何を持っているか」を
  //      確かめる場所が無くなる（持ち物の一覧は他に無い）し、全部持っている分類は
  //      **空っぽの画面**になる。達成率「○/○」とも食い違って見える。
  //   ② 代わりに **未所持を先に並べる**（常時・下の renderGrid）。これだけで「まだ買えるもの」が
  //      必ず上に来るので、ソートのつまみを足さなくても目的は果たせる。
  //   ③ そのうえで **「所持済みを隠す」**を1つだけ置く（既定オフ・端末に覚える）。
  //      欲しい人だけ隠せる＝隠したくない人の邪魔をしない。
  //   ⚠ 価格順・名前順のソートは入れない（品数が少なく、分類で既に分かれているため
  //     つまみを増やすだけになる）。
  const filterRow = document.createElement("label");
  filterRow.id = "shop-panel-filter";
  const filterBox = document.createElement("input");
  filterBox.type = "checkbox";
  filterBox.checked = hideOwned;
  filterBox.addEventListener("change", () => {
    hideOwned = filterBox.checked;
    try {
      localStorage.setItem(HIDE_OWNED_KEY, hideOwned ? "1" : "0");
    } catch {
      /* 使えない端末では覚えないだけ */
    }
    renderGrid();
  });
  const filterText = document.createElement("span");
  filterText.textContent = t("shop.hideOwned");
  filterRow.append(filterBox, filterText);
  panel.appendChild(filterRow);

  tabsEl = document.createElement("div");
  tabsEl.id = "shop-panel-tabs";
  panel.appendChild(tabsEl);

  gridEl = document.createElement("div");
  if (isUiV2()) {
    gridEl.id = "shop-world";
    header.append(filterRow);
    dressPageWorld(panel, { キューブ: 4, 戻る: backBtn, 題: titleEl });
  } else {
    gridEl.id = "shop-panel-grid";
    wireHorizontalScroll(gridEl);
    wireShopAdjustDrag(gridEl);
  }
  panel.appendChild(gridEl);

  return panel;
}

// initialCategoryKeyが指定されていれば、そのタブを選んだ状態で開く（ピッカー側の
// ロック項目クリックから開いた時に、関連カテゴリへ直接誘導するため）。
function focusCategory(categoryKey) {
  if (!categoryKey) return;
  if (!SHOP_CATEGORIES.some((c) => c.key === categoryKey)) return;
  activeCategoryKey = categoryKey;
}

export function openShopPanel(initialCategoryKey) {
  // #231: 他の全画面ページを閉じてから開く（ショップが背面に回るのを防ぐ）。未表示なら安全なno-op。
  closeRankingPage();
  closeHelpPanel();
  closeProfilePage();
  setStatus("");
  focusCategory(initialCategoryKey);
  renderTabs();
  renderGrid();
  refreshBalance();
  // この画面は起動の時に1回だけ作るので、景色は開くたびに今の背景へ合わせる
  const 景色 = panelEl.querySelector(".pw-scene");
  if (景色) 景色.style.backgroundImage = `var(--home-scene, url("${getHomeScene().path}"))`;
  panelEl.style.display = "flex";
  // ユーザー報告2026-08-08「ショップで画面上端の黒帯（オプションエリア）が見えない」。ショップは
  // z-index:2601でオプションエリア(通常900/全画面ページ時1600)を覆うため、開いている間だけ
  // オプションエリアをショップより前面へ引き上げる（style.cssの body.shop-open #option-area 参照）。
  document.body.classList.add("shop-open");
}

// ユーザー報告2026-08-16「ショップ画面でオプションエリアのランキング/ヘルプを押しても画面遷移
// しない（背面に行っている）」。ランキング(#ranking-page z-index:1500)・ヘルプ(#help-panel 2501)は
// ショップ(#shop-panel 2601)より背面のため、ショップを開いたまま開くと裏に隠れて見えない。
// これらの遷移先を開く時にショップを閉じてから開くため、外から閉じられるようexportする
// （shop未起動・未表示でも安全なno-op。close内でガード済み）。
export function closeShopPanel() {
  close();
}

export function initShop() {
  panelEl = buildPanel();
  panelEl.style.display = "none";
  document.body.appendChild(panelEl);
  // 言語切替時、パネルが表示中なら中身を新しい言語で更新する（静的な戻る/タイトルも）。
  onLangChange(() => {
    if (backBtnEl) backBtnEl.textContent = t("common.back");
    if (titleTextEl) titleTextEl.textContent = t("shop.title");
    if (panelEl && panelEl.style.display !== "none") {
      renderTabs();
      renderGrid();
      refreshBalance();
    }
  });
}
