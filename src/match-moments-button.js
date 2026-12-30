// 【続き1215】「名場面を見る」ボタン。対局の終わりの画面が2つ（1人用・CPU戦の終了パネル／オンラインの個人結果）在るので、
// ここ1つを両方から使う。見せる場面が無い時は null ＝ ボタンごと出さない。
// 画面（match-film.js）は押された時に初めて読む。押さない人には何も増えない。
import { buildMoments } from "./match-moments.js";
import { t } from "./ui-text.js";
import { getState } from "./state.js";
import { COLORS, SEAT_TO_SIDE } from "./board-layout.js";
import { VIVID } from "./victory-celebration.js";
import { getVictoryStage } from "./background.js";
import { getSkinImagePath } from "./piece-skins.js";
import { getCardImagePath } from "./cards-data.js";
import { getPlayerName, getPlayerAvatar } from "./player-identity.js";

// 【続き1243】「勝利の動画を作る」ボタン。7色そろえて勝った時だけ。録画できない端末では出さない。
// 🔴【続き1249】カードの絵には名前も効果文も入っていない（文字はアプリが重ねている）。絵だけだと下半分が白紙になる。
// 文字を組む場所は1つだけなので、1枚ずつ順に作る。
async function loadCardFaces(ids, loadImage) {
  const { bakeCardTextIfNeeded } = await import("./card-dissolve.js");
  await document.fonts?.ready; // 待たないと、黙って別の書体で描かれる
  const faces = [];
  for (const id of ids) {
    const img = await loadImage(getCardImagePath(id));
    faces.push(await bakeCardTextIfNeeded(img, id).catch(() => img)); // 描けなくても動画は作る
  }
  return faces;
}

export function buildVictoryVideoButton(winner, className) {
  if (typeof VideoEncoder === "undefined" && (typeof MediaRecorder === "undefined" || !HTMLCanvasElement.prototype.captureStream)) return null;
  const { tokens } = getState();
  const locked = COLORS.map((_, i) => tokens.find((k) => k.kind === "card" && k.location.zone === "lock" && k.location.side === SEAT_TO_SIDE[winner] && k.location.index === i));
  if (locked.some((k) => !k)) return null;
  const own = tokens.find((k) => k.kind === "piece" && k.player === winner)?.color;
  const pieceSrc = getSkinImagePath(own || "red", winner);
  const gem = COLORS.indexOf(own);
  const material = { // 盤が片づく前に、いまの姿で控える
    names: COLORS, colors: COLORS.map((c) => VIVID[c]), own: VIVID[own] || "#fff0cf",
    pieceSrc, gemSrc: gem >= 0 && pieceSrc === `assets/pieces/${own}.webp` ? `assets/home/cube-${gem}.webp` : null,
    stage: getVictoryStage(), loadCards: (loadImage) => loadCardFaces(locked.map((k) => k.cardId), loadImage), avatar: getPlayerAvatar(winner), name: getPlayerName(winner),
  };
  const b = document.createElement("button");
  b.type = "button";
  b.className = `${className} vv-open`;
  b.textContent = t("vv.button");
  b.addEventListener("click", async (e) => {
    e.stopPropagation();
    (await import("./victory-video.js")).openVictoryVideo(material);
  });
  return b;
}

export function buildMomentsButton(勝者, className) {
  let 場面 = [];
  try {
    場面 = buildMoments(勝者); // 盤が片づく前に、いまの姿で決めておく
  } catch (err) {
    console.warn("名場面を選べなかった", err); // 飾りなので、対局の終わりを止めない
  }
  if (場面.length < 2) return null;
  const b = document.createElement("button");
  b.type = "button";
  b.className = `${className} mf-open`;
  b.textContent = `▶ ${t("mf.button")}`;
  b.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (b.disabled) return;
    b.disabled = true;
    try {
      (await import("./match-film.js")).playMatchFilm(場面);
    } catch (err) {
      console.error("名場面を出せなかった", err);
    } finally {
      b.disabled = false;
    }
  });
  return b;
}
