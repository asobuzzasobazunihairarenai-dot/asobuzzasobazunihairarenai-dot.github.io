// 【続き1240】対戦中に、相手（いまはエイドスだけ）が一言話す。左上の空いた所に、動く姿で短く現れる。
//
// なぜ左上か: いつもの画角だと、奥に立つ相手はスマホで60pxほどしかなく、表情が見えない。
// 🔴 見せるだけ。何も待たせない・何も隠さない・触れない。ほかの物が出ている時は、後回しにせず黙る。
// 🔴 うるさくしない: 続けて話さない（間は14秒より長く）。手番の一言は3回に1回。設定で切れる。
// 文は ui-text.js の rival.*。エイドスの口調（静か・「君」）で書く。
import { getEidosStoryStage } from "./cpu-battle-state.js";
import { getAvatarVariant, getAwakenedVariant, getEnragedVariant, applyAvatarContent } from "./avatar-render.js";
import { isDeviceLight } from "./device-light.js";
import { getLockedCount } from "./locked-colors.js";
import { animatePortrait, canLive, reactPortrait, setPortraitTurn, stopPortrait } from "./living-portrait.js";
import { isContinuousGlowDisabled } from "./motion-prefs.js";
import { onStandEvent } from "./opponent-stands.js";
import { getPlayerAvatar } from "./player-identity.js";
import { getState } from "./state.js";
import { t } from "./ui-text.js";

const KEY = "so7-rival-words-off";
const 間 = 14000;
const 出ている長さ = 3000;
const 数 = { turn: 3, hit: 2, attack: 2, near: 1, watch: 1 };
const 邪魔 = "#eidos-coach, .so7-modal-backdrop, #match-film, #victory-celebration, #victory-modal, #home-screen, #opening-screen, .match-intro, #start-player-reveal";

export function isRivalWordsOn() {
  try {
    return localStorage.getItem(KEY) !== "1";
  } catch {
    return true;
  }
}
export function setRivalWordsOn(on) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "1");
  } catch {
    /* 覚えられなくても困らない */
  }
  if (!on) 片づける();
}

let 箱 = null; // { el, art, text }
let 話した時 = -1e9;
let 手番の数 = 0;
let 次の手番 = 1; // 何回目の手番から、また話してよいか
let 手番の時計 = 0;
let 前の文 = "";
let 時計 = 0;
const 話した = new Set(); // 1つの対戦で1回だけの物（あと1色）
let 対戦 = null;
let 前の合計 = 0;

function 片づける() {
  clearTimeout(時計);
  if (!箱) return;
  stopPortrait(箱.art);
  箱.el.remove();
  箱 = null;
}

function 作る() {
  const el = document.createElement("div");
  el.id = "rival-words";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = '<div class="rw-art"></div><div class="rw-line"><span class="rw-name"></span><span class="rw-text"></span></div>';
  document.body.appendChild(el);
  箱 = { el, art: el.querySelector(".rw-art"), text: el.querySelector(".rw-text") };
  el.querySelector(".rw-name").textContent = t("coach.label");
}

export function sayRivalLine(player, kind, 番 = null) {
  if (!箱?.el.isConnected) {
    片づける();
    作る();
  }
  const locks = getLockedCount(player);
  let 絵 = getAvatarVariant(getPlayerAvatar(player), "front");
  if (locks >= 6) 絵 = getEnragedVariant(絵);
  else if (locks >= 4) 絵 = getAwakenedVariant(絵);
  const phone = document.body.classList.contains("is-phone-device");
  applyAvatarContent(箱.art, 絵, { large: true });
  const 動かす = canLive(絵) && !isDeviceLight() && !isContinuousGlowDisabled() && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (動かす) animatePortrait(箱.art, 絵, { color: "#a892ff", phone, size: phone ? 416 : 560 });
  else stopPortrait(箱.art);
  let n = 番 ?? 1 + Math.floor(Math.random() * 数[kind]);
  if (番 === null && 数[kind] > 1 && `${kind}.${n}` === 前の文) n = (n % 数[kind]) + 1;
  前の文 = `${kind}.${n}`;
  箱.text.textContent = t(`rival.${kind}.${n}`);
  setPortraitTurn(箱.art, kind === "turn" || kind === "attack" || kind === "watch");
  箱.el.classList.add("is-on");
  if (kind === "hit" || kind === "near") setTimeout(() => 箱 && reactPortrait(箱.art, kind === "hit" ? "hit" : "glad"), 180);
  clearTimeout(時計);
  時計 = setTimeout(() => 箱?.el.classList.remove("is-on"), 出ている長さ);
  話した時 = performance.now();
}

function 起きた(player, 事, locks) {
  if (!getEidosStoryStage()) {
    if (箱) 片づける();
    return;
  }
  const s = getState();
  // 盤を作り直したら（＝新しい対戦）、数え直す
  const 色の合計 = ["A", "B", "C", "D"].reduce((n, x) => n + getLockedCount(x), 0);
  if (対戦 !== getEidosStoryStage() || 色の合計 < 前の合計 - 5) {
    話した.clear();
    手番の数 = 0;
    次の手番 = 1;
    対戦 = getEidosStoryStage();
  }
  前の合計 = 色の合計;
  let kind = 事;
  if (事 === "gain") {
    // 6色目は、激昂した顔の帯（climax-fx.js）が横切る。終わってから話す
    if (locks === 6 && !話した.has("near")) setTimeout(() => あと1色を話す(player, 5), 2700);
    return;
  }
  if (事 === "turn") {
    手番の数++;
    const 相手 = s.tokens.find((k) => k.kind === "piece" && k.player !== player)?.player;
    if (相手 && getLockedCount(相手) === 6 && !話した.has("watch")) kind = "watch";
    else if (手番の数 < 次の手番) return;
    // 番が変わった直後は、紹介や知らせが出てくることがある。少し待って、空いている時だけ話す
    clearTimeout(手番の時計);
    手番の時計 = setTimeout(() => {
      if (getEidosStoryStage() && getState().turnPlayer === player && 話す(player, kind) && kind === "turn") 次の手番 = 手番の数 + 3;
    }, 900);
    return;
  }
  話す(player, kind);
}

// 一度しか来ない場面なので、ほかの物が出ていたら、空くまで少し待つ（長くは待たない）
function あと1色を話す(player, 残り) {
  if (!getEidosStoryStage() || getLockedCount(player) !== 6 || 話した.has("near")) return;
  if (!話す(player, "near") && 残り > 0) setTimeout(() => あと1色を話す(player, 残り - 1), 1200);
}

// 話せたら true。何か出ている時・さっき話したばかりの時は、黙る
function 話す(player, kind) {
  if (!数[kind] || !isRivalWordsOn() || document.hidden) return false;
  if (performance.now() - 話した時 < (kind === "near" || kind === "watch" ? 5000 : 間)) return false;
  if (document.body.classList.contains("card-scene-on")) return false;
  for (const el of document.querySelectorAll(邪魔)) if (el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true) return false;
  if (kind === "near" || kind === "watch") 話した.add(kind);
  sayRivalLine(player, kind);
  return true;
}

export function initRivalWords() {
  onStandEvent((player, 事, locks) => {
    try {
      起きた(player, 事, locks);
    } catch (err) {
      console.warn("相手の一言を出せなかった", err);
    }
  });
}
