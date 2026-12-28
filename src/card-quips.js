// 【続き1228】個性の強い通常カード5枚の遊び心。いつ・どこに出すかは main.js の「遊び心」が決める（全員の画面に出る）。
//   party … パーティー: 7色の紙吹雪 / stamp … スラム上がりの役人: 手札が3枚に決まった判子
//   wheel … ザ・ギャンブル: 宣言した色だけが回る / scatter … 外れて手札が散る / golden … 守れて輝く
//   ribbon … プレゼント: 手札に着いてリボンがほどける
// 🔴 待ち時間は足さない（呼ぶ側は投げっぱなし）。quick は同じ対局の2回目から＝短い版。
// 座標はステージ座標、長さの単位は cell＝1（盤のマス、手札なら札1枚の幅）。
import { stage, put, glow, drawRing, drawSparks, makeSparks, thin, rnd, clamp01, TAU } from "./card-impact.js";
import { streak } from "./effect-fx.js";

const out3 = (q) => 1 - (1 - clamp01(q)) ** 3;
const smooth = (q) => { const t = clamp01(q); return t * t * (3 - 2 * t); };
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i, i / n));

// 判子の絵は1回だけ描く（毎コマ字を描くと重い）
const 判子の絵 = new Map();
// canvas は字体の読み込みを待たない。先に頼んでおき、届いたら描き直す
document.fonts?.load('700 132px "Shippori Mincho B1"', "参").then(() => 判子の絵.clear(), () => {});
function 判子(color) {
  if (判子の絵.has(color)) return 判子の絵.get(color);
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  if (!g) return null;
  g.translate(128, 128);
  g.fillStyle = "rgba(8, 10, 18, 0.62)";
  g.beginPath(); g.arc(0, 0, 122, 0, TAU); g.fill();
  g.strokeStyle = g.fillStyle = color;
  g.lineWidth = 13; g.beginPath(); g.arc(0, 0, 112, 0, TAU); g.stroke();
  g.lineWidth = 4; g.beginPath(); g.arc(0, 0, 97, 0, TAU); g.stroke();
  g.font = '700 132px "Shippori Mincho B1", "Hiragino Mincho ProN", "Yu Mincho", serif';
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("参", 0, 4); // 書類で使う「三」
  // かすれ
  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 90; i++) { g.globalAlpha = rnd(0.2, 0.7); g.beginPath(); g.arc(rnd(-120, 120), rnd(-120, 120), rnd(0.6, 2.6), 0, TAU); g.fill(); }
  判子の絵.set(color, c);
  return c;
}

const QUIPS = {
  party: {
    ms: 1500, quick: 1000, box: [4.2, 4.6, 2],
    make: (o) => {
      const 紙 = list(o.quick ? 40 : 84, (i) => {
        const s = i % 2 ? 1 : -1;
        return { x: s * 1.5, vx: -s * rnd(-4.2, 4.6), vy: -rnd(4.5, 10.5), c: o.seven[i % 7], w: rnd(0.16, 0.28), h: rnd(0.2, 0.36), spin: rnd(5, 13), tilt: rnd(0, TAU), wait: rnd(0, 90) };
      });
      return (ctx, ms, onBoard, upright, life) => {
        ctx.globalCompositeOperation = "lighter";
        onBoard();
        for (let k = 0; k < 2; k++) { const q = (ms - k * 110) / 480; if (q > 0 && q < 1) drawRing(ctx, q, 0.4 + 1.7 * out3(q), o.color, 0.1, 0.9); }
        upright();
        const u = ms / 200;
        if (u < 1) for (const s of [-1, 1]) { ctx.globalAlpha = 1 - u; put(ctx, glow("#ffffff"), s * 1.5, 0.1, 0.9 + 1.4 * u); }
        ctx.globalCompositeOperation = "source-over";
        for (const p of thin(紙)) {
          const t = (ms - p.wait) / 1000;
          if (t <= 0) continue;
          const drag = (1 - Math.exp(-2.2 * t)) / 2.2;
          ctx.save();
          ctx.translate(p.x + p.vx * drag + 0.08 * Math.sin(p.tilt + t * 9), 0.1 + p.vy * drag * 1.15 + 2.3 * t * t);
          ctx.rotate(p.tilt + t * 2);
          const 向き = Math.cos(p.tilt + p.spin * t);
          ctx.scale(Math.max(0.12, Math.abs(向き)), 1);
          ctx.globalAlpha = clamp01((life - ms) / 320);
          ctx.fillStyle = p.c;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          if (向き > 0.55) { ctx.globalAlpha *= 0.45; ctx.fillStyle = "#ffffff"; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); }
          ctx.restore();
        }
      };
    },
  },
  stamp: {
    ms: 1300, quick: 900, box: [1.9, 1.5, 1.5],
    make: (o) => {
      const 絵 = 判子(o.color), はね = makeSparks(18, () => rnd(0, TAU), [1.5, 4], [0.4, 1.6], [0.2, 0.4], () => o.color);
      return (ctx, ms, onBoard, upright, life) => {
        upright();
        const q = clamp01(ms / STAMP_HIT_MS), u = (ms - STAMP_HIT_MS) / 420;
        if (絵) {
          const 大 = 1.35 * (q < 1 ? 2.5 - 1.5 * q * q : 1 + 0.07 * Math.sin(Math.min(1, u * 2.4) * Math.PI));
          ctx.save();
          ctx.rotate(-0.2);
          ctx.globalAlpha = Math.min(1, q * 1.6) * clamp01((life - ms) / 300);
          put(ctx, 絵, 0, -0.12, 大);
          ctx.restore();
        }
        ctx.globalCompositeOperation = "lighter";
        if (u > 0 && u < 1) {
          ctx.globalAlpha = (1 - u) ** 2; put(ctx, glow(o.color), 0, 0, 1.8 + u);
          drawRing(ctx, u, 0.8 + 0.8 * out3(u), o.color, 0.12, 1);
          drawSparks(ctx, はね, (ms - STAMP_HIT_MS) / 1000, 1);
        }
      };
    },
  },
  wheel: {
    ms: 1100, quick: 800, box: [2.8, 3.8, 1.9],
    make: (o) => (ctx, ms, onBoard, upright, life) => {
      ctx.globalCompositeOperation = "lighter";
      const q = clamp01(ms / (life * 0.66)), 昇 = clamp01((ms - life * 0.62) / (life * 0.38)), n = o.colors.length;
      onBoard();
      drawRing(ctx, 0.2, 1.55, "#fff2c4", 0.06, 0.6 * Math.min(1, ms / 120) * (1 - 昇));
      upright();
      const 回 = TAU * 1.6 * out3(q);
      o.colors.forEach((c, i) => {
        const at = (e) => { const a = (i / n) * TAU - Math.PI / 2 + 回 - 0.7 * (1 - q) * (1 - e); return [Math.cos(a) * 1.55, Math.sin(a) * 1.55 * o.squash - 0.35]; };
        const [x, y0] = at(1), y = y0 - 1.7 * 昇 * 昇, a = Math.min(1, ms / 90) * (1 - 昇);
        if (q < 1) streak(ctx, c, at, 1, 1, 0.22, a);
        ctx.globalAlpha = a; put(ctx, glow(c), x, y, 1.7, 1.7 + 2 * 昇); put(ctx, glow(c), x, y, 0.95, 0.95 + 1.6 * 昇); put(ctx, glow("#ffffff"), x, y, 0.42, 0.42 + 1.2 * 昇);
      });
    },
  },
  scatter: {
    ms: 900, quick: 700, box: [3.2, 2.6, 1.3],
    make: (o) => {
      const 札 = list(o.quick ? 6 : 9, (i, k) => ({ a: -Math.PI * (0.1 + 0.8 * (k + 0.05)), r: rnd(1.7, 2.7), spin: rnd(-5, 5), flip: rnd(5, 10), wait: rnd(0, 80) }));
      return (ctx, ms, onBoard, upright) => {
        upright();
        for (const p of 札) {
          const q = (ms - p.wait) / 720;
          if (q <= 0 || q >= 1) continue;
          const d = p.r * out3(q);
          ctx.save();
          ctx.translate(Math.cos(p.a) * d, Math.sin(p.a) * d * 0.8 + 1.1 * q * q);
          ctx.rotate(p.spin * q);
          ctx.scale(Math.max(0.1, Math.abs(Math.cos(p.flip * q))), 1);
          ctx.globalAlpha = clamp01((1 - q) * 2.2);
          if (o.back?.complete && o.back.naturalWidth) put(ctx, o.back, 0, 0, 0.62);
          else { ctx.fillStyle = "#11131c"; ctx.fillRect(-0.31, -0.31, 0.62, 0.62); }
          ctx.restore();
        }
        ctx.globalCompositeOperation = "lighter";
        const u = ms / 300;
        if (u < 1) { ctx.globalAlpha = 1 - u; put(ctx, glow(o.color), 0, 0, 2 + 2.4 * out3(u), 1.4 + 1.4 * out3(u)); }
      };
    },
  },
  golden: {
    ms: 1200, quick: 850, box: [3, 2.4, 1.1],
    make: (o) => {
      const 粒 = list(o.quick ? 18 : 36, () => ({ x: rnd(-2.2, 2.2), h: rnd(0.9, 2), wait: rnd(0, 420), w: rnd(0.05, 0.09) }));
      return (ctx, ms, onBoard, upright, life) => {
        ctx.globalCompositeOperation = "lighter";
        upright();
        const q = ms / life, 明 = Math.sin(Math.PI * clamp01(q)) ** 0.7;
        ctx.globalAlpha = 0.75 * 明; put(ctx, glow("#f6c945"), 0, 0.1, 5.4, 1.9);
        const x = -2.6 + 5.2 * smooth(ms / (life * 0.6)); // 端から端へ走る光
        ctx.globalAlpha = 明; put(ctx, glow("#fff6d8"), x, 0, 0.7, 2);
        for (const p of thin(粒)) { const e = (ms - p.wait) / 620; if (e > 0 && e < 1.2) streak(ctx, "#ffe08a", (k) => [p.x, 0.4 - p.h * out3(k)], Math.min(1, e), 0.35, p.w, clamp01((1.2 - e) * 4)); }
      };
    },
  },
  ribbon: {
    ms: 750, quick: 600, box: [2.2, 1.7, 1.2],
    make: (o) => (ctx, ms, onBoard, upright, life) => {
      ctx.globalCompositeOperation = "lighter";
      upright();
      const q = out3(ms / (life * 0.75)), a = clamp01((life - ms) / 260);
      for (const 向 of [-1, 1]) {
        // 蝶結びの端が、左右へほどけて舞う（2本が交差すると、らせんに見える）
        const at = (e) => [向 * 1.75 * q * e, 0.2 * Math.sin(e * 8 - ms / 80) * e - 0.75 * Math.sin(Math.PI * 0.75 * e) * q + 0.7 * e * (1 - a)];
        streak(ctx, o.color, at, 1, 0.9, 0.17, a, 18);
        streak(ctx, "#ffffff", at, 1, 0.9, 0.05, a, 18);
      }
      const u = ms / 300;
      if (u < 1) { ctx.globalAlpha = 1 - u; put(ctx, glow("#fff6e6"), 0, 0, 0.7 + 1.5 * out3(u)); }
    },
  },
};
export const STAMP_HIT_MS = 170; // 判子が押される時刻（音も合わせる）

export function playQuip(name, o) {
  const q = QUIPS[name];
  if (!q || !(o.cell > 4)) return false;
  const life = o.quick ? q.quick : q.ms, draw = q.make(o);
  return !!stage({ x: o.x, y: o.y, cell: o.cell, squash: o.squash, box: q.box, life, sharp: 0.8, track: o.track }, (ctx, ms, onBoard, upright) => draw(ctx, ms, onBoard, upright, life));
}
