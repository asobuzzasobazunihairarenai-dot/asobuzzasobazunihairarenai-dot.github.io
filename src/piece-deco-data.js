// 駒装飾の品目（続き1233）。ショップの一覧は読み込みの途中で作られるので、ほかを読まない葉にしておく
// （piece-decos.js に置くと、online.js → shop.js → ここ の輪で「まだ無い物」を読みに行って起動が止まる）。
import { t } from "./ui-text.js";

// 値段はユーザー判断（続き1233）: 動かない物 150・動く物 250
export const PIECE_DECOS = [
  ["crown", 150], ["ribbon", 150], ["satellite", 250], ["halo", 150], ["wings", 250], ["circle", 250],
  ["hat", 150], ["cat", 250], ["flag", 250], ["butterfly", 250], ["cloud", 250], ["swords", 250],
].map(([key, cost]) => ({ key, cost, moving: cost === 250, itemKey: "piece-deco:" + key, labelKey: "deco." + key }));
export const findDeco = (key) => PIECE_DECOS.find((d) => d.key === key) ?? null;
export const decoImage = (key) => `assets/decos/${key}.webp`;
export const decoMovie = (key) => `assets/decos/${key}-move.webp`;

export function getDecoShopItems() {
  return PIECE_DECOS.map((d) => ({ itemKey: d.itemKey, label: t(d.labelKey), cost: d.cost, imagePath: decoImage(d.key), movingImagePath: d.moving ? decoMovie(d.key) : null }));
}
