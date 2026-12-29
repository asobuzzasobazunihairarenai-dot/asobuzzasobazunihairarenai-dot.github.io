// 【続き1215】対局の名場面（ユーザー承認の見本6）を見せる画面。「見る」を押した人だけに流す（動的 import）。
// 何を場面にするかは match-moments.js が決める。ここは見せるだけ。
//
// 🔴 場面は触れば次へ進む。最後の場面は、閉じるまで残る。閉じれば元の画面へ戻る。
// 🔴 門の絵は対局中と同じ部品（playGateShatter）。描き写さない。
import { getState } from "./state.js";
import { getPlayerName, getPlayerAvatar } from "./player-identity.js";
import { applyAvatarContent, getAvatarVariant } from "./avatar-render.js";
import { getHomeScene } from "./background.js";
import { paintCardFace } from "./card-face-display.js";
import { getCardName } from "./card-text.js";
import { getCardIllustPath, getCardDefinition } from "./cards-data.js";
import { thumbImagePath } from "./image-thumbs.js";
import { playGateShatter, GATE_HITS, GATE_SHATTER_MS } from "./card-impact.js";
import { crestMark } from "./effect-fx.js";
import { playGateBreak, playSceneSound } from "./sound.js";
import { t } from "./ui-text.js";
import { canReplay, playReplay, leaveReplay } from "./match-replay.js";

const 長さ = { gate: 3100, gain: 2900, last: 2900 };
const 七色 = ["red", "orange", "yellow", "green", "blue", "pink", "purple"];
const 色を読む = (名) => getComputedStyle(document.documentElement).getPropertyValue(`--color-${名}`).trim() || "#f6c945";
const 駒色 = (席) => getState().tokens.find((k) => k.kind === "piece" && k.player === 席)?.color ?? null;
const 席の色 = (席) => {
  const c = 駒色(席);
  return c && c !== "rainbow" ? (c === "noir" ? "#a892ff" : 色を読む(c)) : "#f6c945";
};
const 箱 = (名, 親, 文) => {
  const el = document.createElement("div");
  el.className = 名;
  if (文 != null) el.textContent = 文;
  親?.appendChild(el);
  return el;
};

function 人(席, 親, 名) {
  const el = 箱(`mf-person ${名}`, 親);
  const 絵 = getAvatarVariant(getPlayerAvatar(席), "front");
  if (typeof 絵 === "string" && /assets\/avatars\//.test(絵)) el.classList.add("is-figure");
  el.style.setProperty("--c", 席の色(席));
  applyAvatarContent(el, 絵, { large: true });
  return el;
}

export function playMatchFilm(場面, { onClose = null } = {}) {
  if (!場面?.length || document.getElementById("match-film")) return null;
  const 幕 = document.createElement("div");
  幕.id = "match-film";
  document.body.appendChild(幕);
  const 高 = 幕.clientHeight || innerHeight;
  const 幅 = 幕.clientWidth || innerWidth;
  幕.style.setProperty("--h", `${高}px`);
  幕.style.setProperty("--sw", `${幅}px`);
  箱("mf-mark", 幕, t("mf.mark"));
  let 今 = null;
  let 番 = -1;
  let 時計 = null;
  let 出した時 = 0;
  let 再演中 = null;
  // 【続き1239】盤の上で演じている間は、盤のほかを隠す（後から出る光や、飛ぶ札は隠さない）
  let 隠した = [];
  const 盤だけにする = (する) => {
    if (する === !!隠した.length) return;
    隠した.forEach((el) => el.classList.remove("is-replay-hidden"));
    隠した = する ? [...document.body.children].filter((el) => el !== 幕 && el.id !== "scene") : [];
    隠した.forEach((el) => el.classList.add("is-replay-hidden"));
    幕.classList.toggle("is-live", する);
  };
  const 再演をやめる = () => {
    if (!再演中) return;
    再演中.止める();
    再演中 = null;
    leaveReplay();
  };

  const 閉じる = () => {
    clearTimeout(時計);
    再演をやめる();
    盤だけにする(false);
    番 = -1;
    幕.classList.add("is-leaving");
    幕.style.pointerEvents = "none";
    setTimeout(() => {
      幕.remove();
      onClose?.();
    }, 260);
  };
  const 見出し = (el, 小, 大) => {
    const 帯 = 箱("mf-caption", el);
    箱("mf-kicker", 帯, 小);
    箱("mf-title", 帯, 大);
  };
  const ターン = (s) => (s.turn > 0 ? t("mf.turn", { n: s.turn }) : "");

  const 題 = (s) => {
    if (s.kind === "gate") return t("mf.gate", { name: getPlayerName(s.attacker) });
    if (s.kind === "gain") return t("mf.gain", { n: s.cards.length });
    const 名 = s.cards.map((c) => getCardName(c.cardId) || getCardDefinition(c.cardId)?.name).filter(Boolean);
    return 名.length === 1 ? t("mf.last", { name: 名[0] }) : t("mf.lastMany");
  };

  const 作る = {
    gate(s, el) {
      箱("mf-back", el).style.backgroundImage = `url("${getHomeScene().path}")`;
      人(s.attacker, el, "is-left");
      見出し(el, ターン(s), 題(s));
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      const 前 = new Set(document.querySelectorAll(".card-impact-canvas"));
      const 守る色 = 駒色(s.defender);
      if (!playGateShatter({ x: 幅 * 0.66, y: 高 * 0.74, cell: 高 * 0.24, squash: 0.5, attack: 席の色(s.attacker), defend: 席の色(s.defender), mark: (c) => crestMark(守る色, c) })) return;
      // 場面の中へ移す（場面が替われば絵も一緒に片づく）
      for (const c of document.querySelectorAll(".card-impact-canvas")) if (!前.has(c)) el.insertBefore(c, el.children[1]);
      playGateBreak(GATE_HITS, GATE_SHATTER_MS);
    },
    gain(s, el) {
      札を並べる(s, el);
      見出し(el, ターン(s), 題(s));
    },
    last(s, el) {
      札を並べる(s, el);
      見出し(el, ターン(s), 題(s));
    },
    finale(s, el) {
      箱("mf-back", el).style.backgroundImage = `url("${getHomeScene().path}")`;
      const 柱 = 箱("mf-pillars", el);
      七色.forEach((c, i) => {
        const p = 箱("mf-pillar", 柱);
        p.style.setProperty("--c", 色を読む(c));
        p.style.setProperty("--d", `${i * 90}ms`);
      });
      人(s.seat, el, "is-center");
      const 帯 = 箱("mf-end", el);
      箱("mf-end-title", 帯, s.sevenColors ? t("mf.seven") : t("mf.win"));
      箱("mf-end-name", 帯, getPlayerName(s.seat));
      const 列 = 箱("mf-buttons", 帯);
      for (const [鍵, する] of [["mf.again", () => 出す(0)], ["mf.close", 閉じる]]) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = t(鍵);
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          する();
        });
        列.appendChild(b);
      }
      playSceneSound("filmFinale");
    },
  };
  const 札を並べる = (s, el) => {
    // 後ろは同じカードの絵を大きくぼかした物（小さい版を引き伸ばすので軽い）
    箱("mf-back is-card", el).style.backgroundImage = `url("${thumbImagePath(getCardIllustPath(s.cards[0].cardId))}")`;
    const 列 = 箱("mf-cards", el);
    const 札 = s.cards.slice(0, 5);
    列.style.setProperty("--n", 札.length);
    札.forEach((c, i) => {
      const 枠 = 箱("mf-card", 列);
      枠.style.setProperty("--i", i - (札.length - 1) / 2);
      枠.style.setProperty("--d", `${120 + i * 150}ms`);
      枠.style.setProperty("--c", 色を読む(c.color));
      paintCardFace(箱("mf-card-face", 枠), c.cardId);
      箱("mf-shine", 枠);
      playSceneSound("filmCard", { delayMs: 120 + i * 150 });
    });
  };

  const 出す = (n) => {
    clearTimeout(時計);
    番 = n;
    出した時 = performance.now();
    const s = 場面[n];
    再演をやめる();
    今?.remove();
    今 = 箱(`mf-scene is-${s.kind}`, null);
    幕.prepend(今);
    const 演じる = !!s.replay && canReplay();
    盤だけにする(演じる);
    if (演じる) {
      見出し(今, ターン(s), 題(s));
      const これ = (再演中 = playReplay(s.replay));
      void これ.終わり.then(() => 再演中 === これ && 出す(n + 1));
      return;
    }
    作る[s.kind](s, 今);
    if (n < 場面.length - 1) 時計 = setTimeout(() => 出す(n + 1), 長さ[s.kind] ?? 2600);
  };
  幕.addEventListener("click", () => {
    if (performance.now() - 出した時 > 250 && 番 < 場面.length - 1) 出す(番 + 1);
  });
  出す(0);
  return { 出す, 閉じる };
}
