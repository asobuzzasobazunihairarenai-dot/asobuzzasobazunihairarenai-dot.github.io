// 【続き1214】スタートプレイヤー決定（ユーザー承認の見本4）。光が席から席へ走り、だんだん遅くなって、選ばれた人の所で止まる。
//
// 🔴 誰から始まるかは、呼ばれる前にもう決まっている（1人用はこの端末・オンラインはサーバー）。ここは見せるだけ。
// 🔴 進めるのは描画（rAF）ではなく時計。裏に回ったタブで描画が止まっても、必ず終わって対局が始まる。
// 🔴 押さなくても先へ進む（以前「無駄なワンクリックが必要」と言われた所）。急ぐ人は、触れば飛ばせる。
// 光は時計回り＝手番が回る向き。色は駒の色で、色に意味は付けない。
import { getState } from "./state.js";
import { SEAT_ORDER, SEAT_TO_SIDE, getRotationSteps, rotateSide } from "./board-layout.js";
import { getPlayerName, getPlayerAvatar } from "./player-identity.js";
import { applyAvatarContent, getAvatarVariant } from "./avatar-render.js";
import { getSelfSeat, isSpectatingGame } from "./online.js";
import { isArrivalEffectDisabled } from "./motion-prefs.js";
import { isFlatten2dMode } from "./tablet-2d-mode.js";
import { markCenterBusy } from "./anim-gate.js";
import { playSceneSound } from "./sound.js";
import { t } from "./ui-text.js";

const 走るMS = 2300; // 光が回り始めてから止まるまで
const 見せるMS = 2900; // 止まってから、名前を見せておく長さ
const 読めるMS = 1500; // 止まってから、触っても閉じない長さ（【#1110】続けて触ると、名前が一瞬で消えていた）
const 触れ始めMS = 600; // 出た直後は触っても飛ばさない（前の画面を押した指が、そのまま入る）
const 消えるMS = 320;
const 一周 = Math.PI * 2;
// 席の中心（画面の幅・高さに対する割合）と、輪の上の角度。角度は増えるほど時計回り
const 席の場所 = { bottom: [0.5, 0.74, 0.25], left: [0.13, 0.47, 0.5], top: [0.5, 0.2, 0.75], right: [0.87, 0.47, 1] };
const 七色 = ["red", "orange", "yellow", "green", "blue", "pink", "purple"];
const 範囲 = (v) => Math.max(0, Math.min(1, v));
const 色を読む = (名) => getComputedStyle(document.documentElement).getPropertyValue(`--color-${名}`).trim() || "#f6c945";

export function canRevealStartPlayer() {
  try {
    return !isArrivalEffectDisabled() && !isFlatten2dMode() && !document.hidden && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** 止まってから見せておく長さは、点検の道具だけが変える。 */
export function revealStartPlayer(選ばれた人, { onClose = null, 見せる = 見せるMS } = {}) {
  const 状態 = getState();
  const 居る人 = SEAT_ORDER.filter((s) => s === 選ばれた人 || (状態.activePlayers || []).includes(s));
  const 回り = getRotationSteps(getSelfSeat());
  const 幕 = document.createElement("div");
  幕.id = "start-player-reveal";
  const 板 = document.createElement("canvas");
  幕.appendChild(板);
  const 人 = 居る人.map((席) => {
    const 辺 = rotateSide(SEAT_TO_SIDE[席], 回り);
    const 駒色 = 状態.tokens.find((k) => k.kind === "piece" && k.player === 席)?.color;
    const 色 = 駒色 && 駒色 !== "rainbow" ? 色を読む(駒色) : "#f6c945";
    const el = document.createElement("div");
    el.className = "spr-seat";
    el.style.setProperty("--x", `${席の場所[辺][0] * 100}%`);
    el.style.setProperty("--y", `${席の場所[辺][1] * 100}%`);
    el.style.setProperty("--c", 色);
    const 顔 = document.createElement("div");
    顔.className = "spr-face";
    const 絵 = getAvatarVariant(getPlayerAvatar(席), "front");
    if (typeof 絵 === "string" && /assets\/avatars\//.test(絵)) el.classList.add("is-figure"); // 立ち姿は切り抜かず、写真は丸く
    applyAvatarContent(顔, 絵, { large: 席 === 選ばれた人 });
    const 名 = document.createElement("div");
    名.className = "spr-name";
    名.textContent = getPlayerName(席);
    el.append(顔, 名);
    幕.appendChild(el);
    return { 席, el, 場所: 席の場所[辺], 角: 席の場所[辺][2] * 一周, 色 };
  });
  const 主 = 人.find((p) => p.席 === 選ばれた人);
  const 主の席 = 主.場所;
  const 帯 = document.createElement("div");
  帯.className = "spr-band";
  const 小 = document.createElement("div");
  小.className = "spr-kicker";
  小.textContent = t("spr.kicker");
  const 大 = document.createElement("div");
  大.className = "spr-title";
  if (選ばれた人 === getSelfSeat() && !isSpectatingGame()) 大.textContent = t("spr.you");
  else {
    // 名前がとても長い時は、名前の方だけを縮める（「の番から始まります」は必ず読める）
    const [前, 後] = t("spr.other", { name: "\n" }).split("\n");
    const 名 = document.createElement("span");
    名.className = "spr-who";
    名.textContent = getPlayerName(選ばれた人);
    大.append(前, 名, 後);
  }
  帯.append(小, 大);
  幕.appendChild(帯);
  document.body.appendChild(幕);
  markCenterBusy(幕);

  const 幅 = 幕.clientWidth || innerWidth;
  const 高 = 幕.clientHeight || innerHeight;
  幕.style.setProperty("--h", `${高}px`);
  const 倍 = Math.min(1.5, window.devicePixelRatio || 1, 1280 / Math.max(幅, 高));
  板.width = Math.round(幅 * 倍);
  板.height = Math.round(高 * 倍);
  const g = 板.getContext("2d");
  const 輪の色 = 七色.map(色を読む);

  // 手前から出て、2周と少し回って、選ばれた人で止まる
  const 出発 = 席の場所.bottom[2] * 一周;
  const 道のり = 一周 * 2 + ((((主.角 - 出発) % 一周) + 一周) % 一周);
  const 何処 = (ms) => 出発 + 道のり * (1 - Math.pow(1 - 範囲(ms / 走るMS), 2.6));
  const 点 = (角) => [幅 * (0.5 + 0.37 * Math.cos(角)), 高 * (0.47 + 0.27 * Math.sin(角))];
  const 粒 = Array.from({ length: 46 }, (_, i) => ({ 角: i * 2.39996, 早: 0.16 + ((i * 37) % 50) / 130, 大: 1.2 + (i % 4) * 0.7, 色: 輪の色[i % 7] }));

  const 始 = performance.now();
  let 着いた時 = 0;
  let 終わった = false;
  let 前の人 = null;
  const 予約 = [];

  const 終える = () => {
    if (終わった) return;
    終わった = true;
    予約.forEach(clearTimeout);
    幕.classList.add("is-leaving");
    幕.style.pointerEvents = "none";
    setTimeout(() => {
      板.width = 板.height = 0; // iOS はこうしないと絵のメモリをすぐ返さない
      幕.remove();
      onClose?.();
    }, 消えるMS);
  };
  const 着く = () => {
    if (着いた時 || 終わった) return;
    着いた時 = performance.now();
    for (const p of 人) p.el.classList.toggle("is-lit", p === 主);
    主.el.classList.add("is-chosen");
    幕.style.setProperty("--c", 主.色);
    幕.classList.add("is-decided");
    playSceneSound("starterDecided");
    予約.push(setTimeout(終える, 見せる));
  };
  予約.push(setTimeout(着く, 走るMS + 120));
  幕.addEventListener("click", () => {
    if (!着いた時) {
      if (performance.now() - 始 > 触れ始めMS) 着く();
    }
    else if (performance.now() - 着いた時 > 読めるMS) 終える(); // 続けて2回触っても、名前は必ず一度見える
  });

  const 光 = (x, y, r, 色, 濃) => {
    const 塗 = g.createRadialGradient(x, y, 0, x, y, Math.max(1, r));
    塗.addColorStop(0, "#fff");
    塗.addColorStop(0.25, 色);
    塗.addColorStop(1, "rgba(0,0,0,0)");
    g.globalAlpha = 濃;
    g.fillStyle = 塗;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  const コマ = (now) => {
    if (!幕.isConnected || !板.width) return;
    g.setTransform(板.width / 幅, 0, 0, 板.height / 高, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.clearRect(0, 0, 幅, 高);
    g.globalCompositeOperation = "lighter";
    g.lineCap = "butt"; // 光を足し合わせて描くので、丸い端だと継ぎ目が点々に見える
    if (!着いた時) {
      const ms = now - 始;
      const 頭 = 何処(ms);
      const 尾 = Math.max(0.16, Math.min(1.5, 頭 - 何処(ms - 170)));
      const 段 = 28;
      for (let i = 0; i < 段; i++) {
        const q = (i + 1) / 段; // 尾 → 頭
        const [x0, y0] = 点(頭 - 尾 * (1 - i / 段));
        const [x1, y1] = 点(頭 - 尾 * (1 - q));
        const 色位置 = (1 - q) * 6; // 隣り合う2色を混ぜて、段差なくつなぐ
        g.lineWidth = 高 * (0.004 + 0.022 * q);
        for (const [番, 割] of [[Math.floor(色位置), 1 - (色位置 % 1)], [Math.min(6, Math.floor(色位置) + 1), 色位置 % 1]]) {
          g.globalAlpha = q * q * 0.85 * 割;
          g.strokeStyle = 輪の色[番];
          g.beginPath();
          g.moveTo(x0, y0);
          g.lineTo(x1, y1);
          g.stroke();
        }
      }
      const [hx, hy] = 点(頭);
      光(hx, hy, 高 * 0.06, 輪の色[0], 1);
      let 近い人 = null;
      for (const p of 人) {
        const 差 = Math.abs(((((頭 - p.角) % 一周) + 一周 * 1.5) % 一周) - Math.PI);
        if (差 < 0.42) 近い人 = p;
      }
      if (近い人 !== 前の人) {
        for (const p of 人) p.el.classList.toggle("is-lit", p === 近い人);
        if (近い人) playSceneSound("starterPass");
        前の人 = 近い人;
      }
    } else {
      const q = 範囲((now - 着いた時) / 900);
      const 開 = 1 - Math.pow(1 - q, 3);
      const 移 = 1 - Math.pow(1 - 範囲(q * 2.1), 3); // 人が席から真ん中へ出てくるのに合わせて、輪の中心も動く
      const cx = 幅 * (主の席[0] + (0.5 - 主の席[0]) * 移), cy = 高 * (主の席[1] + (0.46 - 主の席[1]) * 移);
      // 人も同じ時計で動かす（CSS に任せると、混んだ端末で輪だけ先に出てしまう）
      const s = 主.el.style;
      s.left = 移 < 1 ? `${(主の席[0] + (0.5 - 主の席[0]) * 移) * 100}%` : "";
      s.top = 移 < 1 ? `${(主の席[1] + (0.44 - 主の席[1]) * 移) * 100}%` : "";
      s.width = 移 < 1 ? `${高 * (0.26 + 0.32 * 移)}px` : "";
      光(cx, cy, 高 * (0.3 + 0.35 * 開), 主.色, 0.5 * (1 - q) + 0.16);
      if (q < 1) {
        輪の色.forEach((c, i) => {
          const r = 高 * (0.06 + 開 * (0.5 + i * 0.07));
          g.globalAlpha = (1 - q) * 0.85;
          g.strokeStyle = c;
          g.lineWidth = 1.5 + 4 * (1 - q);
          g.beginPath();
          g.ellipse(cx, cy, r * 1.35, r * 0.8, 0, 0, 一周);
          g.stroke();
        });
        for (const p of 粒) {
          const r = 高 * (0.08 + 開 * p.早 * 1.5);
          g.globalAlpha = (1 - q) * 0.95;
          g.fillStyle = p.色;
          g.beginPath();
          g.arc(cx + Math.cos(p.角) * r * 1.35, cy + Math.sin(p.角) * r + 高 * 0.1 * q * q, p.大 * (高 / 800 + 0.5), 0, 一周);
          g.fill();
        }
      }
    }
    g.globalAlpha = 1;
    requestAnimationFrame(コマ);
  };
  requestAnimationFrame(コマ);
  return { 着く, 終える };
}
