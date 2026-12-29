// ショップのカタログ（ユーザー要望「駒スキンやアバター、カード裏面、プレイマット背景を
// 購入できるようにします」）。各カテゴリの実際の項目一覧・価格は、それぞれの持ち主モジュール
// （piece-skins.js/card-back-skins.js/playmat.js/background.js）が唯一の正として持ち、
// ここではその集計だけを行う（ラベル・id・価格の複製を避けるため）。
//
// ユーザー確認済み: 駒スキン・カード裏面・プレイマット・背景は現在すでに全項目無料だが、
// まだ既存ユーザーがいないため、今回から各カテゴリの標準（既定）項目だけ無料のまま残し、
// それ以外は有料にする（各モジュールのgetXShopItems()参照）。価格はまだ具体的な指定が
// 無いため、対局終了ごとの通貨獲得額（50、supabase_setup_so7.sqlのso7_award_match_currency
// 参照）を基準にしたプレースホルダー値にしてある。実際の金額は後で調整すること。
import { getSkinShopItems } from "./piece-skins.js";
import { getCardBackShopItems } from "./card-back-skins.js";
import { getPlaymatShopItems } from "./playmat.js";
import { getBackgroundShopItems } from "./background.js";
import { getPetShopItems } from "./pet-skins.js";
import { getDecoShopItems } from "./piece-deco-data.js";
import { getTrailShopItems } from "./piece-trail-data.js";
import { getAvatarShopItems } from "./player-identity.js";
import { isItemUnlocked } from "./online.js";
import { t } from "./ui-text.js"; // UI英語化フェーズ13

// label は多言語化のため labelKey（ui-text.js のキー）で持ち、表示側（shop.js）が t() で解決する。
export const SHOP_CATEGORIES = [
  { key: "piece-skin", labelKey: "shop.cat.pieceSkin", items: getSkinShopItems() },
  { key: "piece-deco", labelKey: "shop.cat.pieceDeco", items: getDecoShopItems() },
  { key: "piece-trail", labelKey: "shop.cat.pieceTrail", items: getTrailShopItems() },
  { key: "card-back", labelKey: "shop.cat.cardBack", items: getCardBackShopItems() },
  { key: "playmat", labelKey: "shop.cat.playmat", items: getPlaymatShopItems() },
  { key: "background", labelKey: "shop.cat.background", items: getBackgroundShopItems() },
  // ユーザー要望「ペットをショップに。全て有料・初期は未所持・少し高め（500→300）」。
  { key: "pet", labelKey: "shop.cat.pet", items: getPetShopItems() },
  // ユーザー要望「国王アバターはショップで200で有料に」。色アバターは無料のまま、
  // 国王/女王アバターだけを有料商品として並べる（getAvatarShopItems）。
  { key: "avatar", labelKey: "shop.cat.avatar", items: getAvatarShopItems() },
  // ユーザー要望2026-08-12「作成できるマイデッキは基本2個。ショップで上限を+2できる（100コイン）」。
  // 購入するとisItemUnlocked("mydeck-extra-slots")がtrueになり、my-deck-list.jsが maxDeckSlots で
  // 作成上限を2→4に上げる。見た目上の画像はマイデッキアイコンを流用。
  {
    key: "mydeck",
    labelKey: "shop.cat.mydeck",
    items: [
      {
        itemKey: "mydeck-extra-slots",
        labelKey: "shop.item.deckSlots",
        cost: 100,
        imagePath: "assets/icons/my-deck.svg",
      },
    ],
  },
  // 【続き1193】いちばん後ろに置く（ユーザー判断）。まだ何も買えないので、開いてすぐ見えると残念に感じる。
  //   ⚠ 売り出す時は先頭へ戻す（棚の1つ目が、開いた時に最初に見える棚になる）。
  // 🔴【続き977】カードセットの**箱**。ユーザー指示「箱の販売行こうか！ショップに並べよう！
  //   でも、カミングスーンとかにして、まだ、変えない状態にしておこうか！」
  //   ⓘ 記録（続き744・続き860）どおり **旧0th と 1st＝箱／0th拡張＝パック**。
  //     続き974 で 1st をパックから外したので、**箱が唯一の入手経路**になる。
  //   ⚠ `comingSoon: true` の品は**買えない**（shop.js が値段のボタンを作らない）。
  //     値段もまだ決めない——決まっていない数字を出す方が不親切。
  // 【続き1193】ユーザー案「冒頭は『カードの箱』ではなく『カード』にして、箱とパックを並べる」。
  //   パックを開ける画面はまだ管理者だけなので、ほかの人には箱と同じ「準備中」で出す（shop.js）。
  { key: "cards", labelKey: "shop.cat.cards", items: [
    { itemKey: "box-old0th", labelKey: "shop.item.boxOld0th", cost: null, comingSoon: true, cardSet: "old0th" },
    { itemKey: "box-1st", labelKey: "shop.item.box1st", cost: null, comingSoon: true, cardSet: "1st" },
    { itemKey: "pack-ex0", labelKey: "shop.item.packEx0", cost: null, comingSoon: true, pack: true },
  ] },
];

// ユーザー要望「ショップ画面とマイページにアイテムコンプリート率を表示したい」への対応。
// 全カテゴリの項目数のうち、無料(cost===0)または既に購入済みの項目の割合を返す
// （未ログインの間はisItemUnlockedが常にtrueを返すため100%になる——ローカル/オフライン
// プレイを制限しない既存方針と同じ理由）。
export function getShopCompletionStats() {
  let owned = 0;
  let total = 0;
  for (const category of SHOP_CATEGORIES) {
    for (const item of category.items) {
      // 🔴【続き977】**まだ売っていない品は数えない。** 数えると何をしても 100% に
      //   ならず、達成率そのものが壊れる（買う道が無いので永久に埋まらない）。
      if (item.comingSoon) continue;
      total++;
      if (item.cost === 0 || isItemUnlocked(item.itemKey)) owned++;
    }
  }
  return { owned, total, percent: total > 0 ? Math.round((owned / total) * 100) : 0 };
}
