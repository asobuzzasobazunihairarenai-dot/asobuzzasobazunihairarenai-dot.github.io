// 【続き1241】駒の軌跡の品目。piece-deco-data.js と同じ理由で、ほかを読まない葉にしておく（輪になると起動が止まる）。
import { t } from "./ui-text.js";

// 値段はユーザー判断（続き1241）
export const PIECE_TRAILS = [
  ["ripple", 150], ["steps", 150], ["weave", 150], ["ink", 150],
  ["comet", 250], ["stars", 250], ["seven", 250], ["shards", 250],
].map(([key, cost]) => ({ key, cost, itemKey: "piece-trail:" + key, labelKey: "trail." + key }));
export const findTrail = (key) => PIECE_TRAILS.find((d) => d.key === key) ?? null;
export const trailImage = (key) => `assets/trails/${key}.webp`;
export const trailMovie = (key) => `assets/trails/${key}-move.webp`;

export function getTrailShopItems() {
  return PIECE_TRAILS.map((d) => ({ itemKey: d.itemKey, label: t(d.labelKey), cost: d.cost, imagePath: trailImage(d.key), movingImagePath: trailMovie(d.key) }));
}
