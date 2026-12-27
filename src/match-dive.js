// 【続き1213】ホームや選ぶ画面から対戦へ移る時、キューブへ飛び込み、光を抜けると盤に着く（ユーザー承認の見本2）。
//
// 絵は1枚の canvas だけ。光がいちばん濃い瞬間に、呼んだ側が「画面を閉じて盤を用意する」処理をする。
// 🔴 **切り替えは描画（rAF）ではなく時計（setTimeout）で必ず起こす。** 裏に回ったタブでは rAF が止まるので、
//   描画に任せると対戦が始まらなくなる。飾りが描けなくても、対戦は必ず始まる。
// 🔴 キューブの色に意味は付けない（7色に属性は無い）。押したキューブの色をそのまま使うだけ。
// 🔴 盤そのものは動かさない。配る演出が画面上の位置を測りながら動くので、盤を寄せるとズレる（#374）。
import { キューブの色 } from "./page-world.js";
import { isArrivalEffectDisabled } from "./motion-prefs.js";
import { isFlatten2dMode } from "./tablet-2d-mode.js";
import { playSceneSound } from "./sound.js";

const 近づくMS = 560; // 押してから光に包まれるまで
const 抜けるMS = 620; // 光が開いて盤が見えるまで
const 盤が見えるMS = 380; // 抜け始めてから、盤がほぼ見えるまで
const 範囲 = (v) => Math.max(0, Math.min(1, v));
let 飛び込み中 = false;

const 静かにする = () => {
  try {
    return isArrivalEffectDisabled() || isFlatten2dMode() || document.hidden || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return true;
  }
};

/** 押されたキューブの、いまの画面上の位置。押した画面が先に閉じる時は、閉じる前に呼んで覚えておく。 */
export function cubeSpotOf(絵) {
  const r = 絵?.getBoundingClientRect?.();
  return r && r.width > 4 ? { x: r.left + r.width / 2, y: r.top + r.height / 2, 幅: r.width, 絵 } : null;
}

/**
 * @param {() => (void|Promise<void>)} 切り替え 光に隠れている間に、画面を閉じて盤を用意する処理
 * @param {{ 色?: number, 元?: {x: number, y: number, 幅: number, 絵?: HTMLElement}|null }} 設定 色 = 0〜6（どのキューブか）
 * @returns {Promise<void>} 盤がほぼ見えたら解決する（呼んだ側はその後に配り始める。札が光の輪より手前を飛ばないように）
 */
export async function diveIntoMatch(切り替え, { 色 = 0, 元 = null } = {}) {
  if (飛び込み中 || 静かにする()) {
    await 切り替え();
    return;
  }
  飛び込み中 = true;
  let 画 = null;
  try {
    画 = 描き始める(色, 元);
    playSceneSound("matchDive", { delayMs: 近づくMS });
  } catch (err) {
    console.warn("飛び込みの絵を出せなかった", err);
  }
  if (画) await new Promise((r) => setTimeout(r, 近づくMS));
  try {
    await 切り替え();
  } finally {
    画?.抜ける();
    飛び込み中 = false;
  }
  if (画) await new Promise((r) => setTimeout(r, 盤が見えるMS));
}

function 描き始める(色, 元) {
  const 板 = document.createElement("canvas");
  板.id = "match-dive";
  document.body.appendChild(板);
  const 幅 = 板.clientWidth || innerWidth;
  const 高 = 板.clientHeight || innerHeight;
  // 速く流れる絵なので細かさは要らない。長い辺を1280までにして、スマホでも軽くする。
  const 倍 = Math.min(1.5, window.devicePixelRatio || 1, 1280 / Math.max(幅, 高));
  板.width = Math.round(幅 * 倍);
  板.height = Math.round(高 * 倍);
  const g = 板.getContext("2d");
  const 箱 = 板.getBoundingClientRect();
  const 寄 = 箱.width ? 幅 / 箱.width : 1; // 画面ごと縮めて見せている時の、画面の座標 → 板の座標
  const 始点 = 元 ? { x: (元.x - 箱.left) * 寄, y: (元.y - 箱.top) * 寄, 幅: 元.幅 * 寄 } : { x: 幅 / 2, y: 高 * 0.46, 幅: 高 * 0.3 };
  const 元の絵 = 元?.絵;
  if (元の絵) 元の絵.style.visibility = "hidden"; // 飛び出したキューブと2つに見えないように
  const 絵 = new Image();
  絵.src = `assets/home/cube-${色}.webp`;
  const c = キューブの色[色] ?? キューブの色[0];
  const 対角 = Math.hypot(幅, 高);
  // 流れる光の筋。毎回同じ並びでよい（作り直さない）
  const 筋 = Array.from({ length: 46 }, (_, i) => ({
    角: i * 2.39996 + (i % 3) * 0.21, 早: 0.55 + ((i * 37) % 45) / 100, 始: ((i * 53) % 60) / 100,
    色: i % 4 === 0 ? キューブの色[i % 7] : "#fff",
  }));
  const 始 = performance.now();
  let 抜 = false;
  let 抜けた = 0; // 開き始めてからの時間
  let 前 = 始;
  const 済 = () => {
    if (元の絵) 元の絵.style.visibility = ""; // 始められずに元の画面が残った時のため
    板.width = 板.height = 0; // iOS はこうしないと絵のメモリをすぐ返さない
    板.remove();
  };
  const 筋を描く = (進, 濃) => {
    g.lineCap = "round";
    for (const s of 筋) {
      const p = 範囲((進 - s.始 * 0.5) * s.早 * 1.7);
      if (p <= 0 || p >= 1) continue;
      const 内 = (0.08 + p * p * 0.62) * 対角;
      const 長 = (0.02 + p * 0.16) * 対角;
      g.globalAlpha = 濃 * Math.sin(Math.PI * p);
      g.strokeStyle = s.色;
      g.lineWidth = 1 + p * 2.4;
      g.beginPath();
      g.moveTo(幅 / 2 + Math.cos(s.角) * 内, 高 / 2 + Math.sin(s.角) * 内);
      g.lineTo(幅 / 2 + Math.cos(s.角) * (内 + 長), 高 / 2 + Math.sin(s.角) * (内 + 長));
      g.stroke();
    }
    g.globalAlpha = 1;
  };
  const 丸 = (x, y, r, 段) => {
    const 塗 = g.createRadialGradient(x, y, 0, x, y, Math.max(1, r));
    for (const [at, col] of 段) 塗.addColorStop(at, col);
    g.fillStyle = 塗;
    g.fillRect(0, 0, 幅, 高);
  };
  // 光に包まれた姿。真っ白な1枚にはしない（準備が長い端末では、これがしばらく見えている）
  const 光に包まれる = () => {
    g.fillStyle = "#0b0b0e";
    g.fillRect(0, 0, 幅, 高);
    丸(幅 / 2, 高 / 2, 対角 * 0.62, [[0, "#fffdf6"], [0.16, "#fff3d6"], [0.46, c], [1, c + "30"]]);
  };
  const 近づく = (p) => {
    // 景色を暗く落とす → キューブが真ん中へ寄りながら、画面いっぱいまで近づく → 真ん中の光が満ちる
    g.globalAlpha = 範囲(p * 2.6) * 0.92;
    g.fillStyle = "#0b0b0e";
    g.fillRect(0, 0, 幅, 高);
    g.globalAlpha = 1;
    const 寄り = 1 - Math.pow(1 - 範囲(p * 1.5), 3);
    const x = 始点.x + (幅 / 2 - 始点.x) * 寄り;
    const y = 始点.y + (高 / 2 - 始点.y) * 寄り;
    const 大 = 始点.幅 * Math.pow((対角 * 2.6) / 始点.幅, Math.pow(p, 1.9)) * (1 - 0.07 * Math.sin(Math.PI * 範囲(p * 4)));
    丸(x, y, 大 * 0.95, [[0, c + "aa"], [0.5, c + "44"], [1, c + "00"]]);
    if (絵.complete && 絵.naturalWidth) {
      const h = (大 * 絵.naturalHeight) / 絵.naturalWidth;
      g.drawImage(絵, x - 大 / 2, y - h / 2, 大, h);
    }
    筋を描く(p * 1.1, 範囲((p - 0.2) * 3));
    const 光 = 範囲((p - 0.5) / 0.5);
    if (光 > 0) {
      丸(幅 / 2, 高 / 2, 対角 * (0.05 + 光 * 光 * 0.4), [[0, `rgba(255,253,246,${光})`], [0.4, `rgba(255,243,214,${光 * 0.8})`], [1, "rgba(255,243,214,0)"]]);
      g.globalAlpha = 光 * 光 * 光;
      光に包まれる();
      g.globalAlpha = 1;
    }
  };
  const 抜けていく = (q) => {
    const 開 = q * q * (3 - 2 * q);
    g.globalAlpha = 1 - 範囲((q - 0.35) / 0.65);
    光に包まれる();
    g.globalAlpha = 1;
    // 真ん中から光が開く
    g.globalCompositeOperation = "destination-out";
    const R = 対角 * 開 * 0.78;
    丸(幅 / 2, 高 / 2, R * 1.3, [[0, "rgba(0,0,0,1)"], [0.62, "rgba(0,0,0,1)"], [1, "rgba(0,0,0,0)"]]);
    g.globalCompositeOperation = "lighter";
    // 開いていくふちを、7色の光の輪が走る
    キューブの色.forEach((col, i) => {
      g.globalAlpha = (1 - q) * 0.8;
      g.strokeStyle = col;
      g.lineWidth = 2.2 + 5 * (1 - q);
      g.beginPath();
      g.arc(幅 / 2, 高 / 2, Math.max(1, R * (1 + i * 0.022)), 0, 6.2832);
      g.stroke();
    });
    g.globalAlpha = 1;
    筋を描く(0.35 + q * 0.75, (1 - q) * 0.8);
    g.globalCompositeOperation = "source-over";
  };
  const コマ = (now) => {
    if (!板.isConnected) return;
    g.setTransform(板.width / 幅, 0, 0, 板.height / 高, 0, 0);
    g.clearRect(0, 0, 幅, 高);
    // 配る準備で画面が止まっても、開く動きは飛ばさない（1コマで進む時間に上限を付ける）
    const 進んだ = Math.max(0, Math.min(34, now - 前));
    前 = now;
    if (抜) {
      抜けた += 進んだ;
      const q = 範囲(抜けた / 抜けるMS);
      if (q >= 1) return 済();
      抜けていく(q);
    } else 近づく(範囲((now - 始) / 近づくMS));
    requestAnimationFrame(コマ);
  };
  requestAnimationFrame(コマ);
  return {
    抜ける() {
      板.style.pointerEvents = "none"; // 盤が見え始めたら、もう触れる
      抜 = true;
      setTimeout(済, 抜けるMS + 1800); // 描画が止まっていても、覆いを必ず外す
    },
  };
}
