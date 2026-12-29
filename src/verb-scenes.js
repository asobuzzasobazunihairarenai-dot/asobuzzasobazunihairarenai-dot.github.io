// 【続き1216】通常カードの短い見せ場。カードごとではなく「していること」ごとに、光の動き方を1つずつ持つ。
// 🔴 色に属性は無い。炎・水・葉・箱などの「物」は描かない。どの色でも同じ形で、違うのは動きだけ。
// 🔴 待ち時間は足さない（呼ぶ側は投げっぱなし）。到達では色の光の終わりに重ねる。
// 座標はステージ座標、長さの単位はマスの幅＝1。足元（使った人の駒のマス）を中心に描く。
import { stage, put, glow, drawSparks, drawRing, makeSparks, thin, rnd, clamp01, TAU } from "./card-impact.js";
import { streak } from "./effect-fx.js";

const out3 = (q) => 1 - (1 - clamp01(q)) ** 3;
const smooth = (q) => { const t = clamp01(q); return t * t * (3 - 2 * t); };
const bump = (q) => Math.sin(Math.PI * clamp01(q));
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i, i / n));
const LIFE = 760;
// 🔴 根元を1点に集めて扇に開くと、葉や茎に見える（緑と桃で実際にそう見えた）。立てる光は必ず平行に、離して置く。

const VERBS = {
  // 跳ぶ: 輪が足元で縮み、上へ突き抜ける
  jump: (o) => {
    const rays = list(14, (i, k) => ({ a: k * TAU, r: rnd(0.35, 0.6), h: rnd(1.4, 2.8), wait: 210 + rnd(0, 60) }));
    return (ctx, ms, onBoard, upright) => {
      onBoard();
      const q = ms / 230;
      if (q < 1) drawRing(ctx, 0.25, 1.5 - 1.05 * smooth(q), o.color, 0.12, bump(0.2 + q * 0.7));
      for (let k = 0; k < 2; k++) { const w = (ms - 220 - k * 80) / 420; if (w > 0 && w < 1) drawRing(ctx, w, 0.45 + 0.9 * out3(w), o.color, 0.08, 1); }
      upright();
      const u = (ms - 210) / 330;
      if (u > 0 && u < 1) { ctx.globalAlpha = 1 - u; put(ctx, glow(o.color), 0, -1.5 * out3(u), 0.75, 1 + 2.4 * out3(u)); put(ctx, glow("#ffffff"), 0, -1.5 * out3(u), 0.22, 0.8 + 2.2 * out3(u)); }
      for (const p of thin(rays)) { const w = (ms - p.wait) / 330; if (w > 0 && w < 1.3) streak(ctx, o.color, (e) => [Math.cos(p.a) * p.r, Math.sin(p.a) * p.r * o.squash - p.h * out3(e)], Math.min(1, w), 0.45, 0.06, clamp01(1.3 - w)); }
    };
  },
  // 入れ替える: 2本の光が、互いの居た所へ回り込む
  swap: (o) => (ctx, ms, onBoard, upright) => {
    onBoard();
    drawRing(ctx, ms / LIFE, 1.25, o.color, 0.05, 0.6 * bump(ms / LIFE));
    upright();
    const q = smooth(ms / 560), end = clamp01((LIFE - ms) / 200);
    for (const s of [0, 1]) for (const [w, c] of [[0.2, o.color], [0.07, "#ffffff"]]) {
      const at = (e) => { const a = s * Math.PI + Math.PI * 1.5 * e; return [Math.cos(a) * 1.25, Math.sin(a) * 1.25 * o.squash - 0.45 * bump(e)]; };
      streak(ctx, c, at, q, 0.55, w, end, 14);
      const [x, y] = at(q);
      ctx.globalAlpha = end; put(ctx, glow(c), x, y, w * 4);
    }
  },
  // 集める: まわりの光と輪を足元へたぐり寄せ、1つにまとめて灯す
  gather: (o) => {
    const pull = list(30, () => ({ a: rnd(0, TAU), r: rnd(1.4, 2.3), wait: rnd(0, 190), turn: rnd(0.4, 1.1), w: rnd(0.08, 0.14) }));
    return (ctx, ms, onBoard, upright) => {
      onBoard();
      for (let k = 0; k < 2; k++) { const q = (ms - k * 130) / 360; if (q > 0 && q < 1) drawRing(ctx, 0.2, 2 - 1.6 * smooth(q), o.color, 0.1, Math.min(1, q * 4)); }
      upright();
      for (const p of thin(pull)) {
        const q = (ms - p.wait) / 330, at = (e) => { const r = p.r * (1 - e ** 1.5), a = p.a + p.turn * e; return [Math.cos(a) * r, Math.sin(a) * r * o.squash]; };
        if (q > 0 && q < 1.2) { streak(ctx, o.color, at, Math.min(1, q), 0.42, p.w, clamp01((1.2 - q) * 5)); streak(ctx, "#ffffff", at, Math.min(1, q), 0.2, p.w * 0.4, clamp01((1.2 - q) * 5)); }
      }
      const u = (ms - 330) / 430;
      if (u > 0 && u < 1) { ctx.globalAlpha = Math.min(1, u * 5) * (1 - u); put(ctx, glow(o.color), 0, -0.6 * out3(u), 2.2, 1.6 + 1.4 * out3(u)); put(ctx, glow("#ffffff"), 0, -0.6 * out3(u), 0.7, 0.7 + 0.9 * out3(u)); }
    };
  },
  // 引く: 平行な光が、床の輪から1本ずつ上へ抜けていく
  draw: (o) => (ctx, ms, onBoard, upright) => {
    onBoard();
    drawRing(ctx, ms / LIFE, 0.95 + 0.25 * out3(ms / LIFE), o.color, 0.08, 1);
    upright();
    for (let i = 0; i < 5; i++) {
      const q = (ms - i * 65) / 480;
      if (q <= 0 || q >= 1) continue;
      const x = (i - 2) * 0.4, y = -0.4 - 2.3 * q * q, tall = 0.7 + 1.3 * q, a = Math.min(1, q * 6) * clamp01((1 - q) * 3);
      ctx.globalAlpha = a * 0.9; put(ctx, glow(o.color), x, y, 0.6, tall * 1.35);
      ctx.globalAlpha = a; put(ctx, glow("#ffffff"), x, y, 0.2, tall);
    }
  },
  // 運にゆだねる: 7色の点が輪になって回り、1つに重なる
  chance: (o) => (ctx, ms, onBoard, upright) => {
    upright();
    const q = clamp01(ms / 600), r = 1.25 * (1 - smooth((ms - 380) / 240)), turn = TAU * 1.4 * out3(q), end = clamp01((LIFE - ms) / 200);
    o.seven.forEach((c, i) => {
      const at = (e) => { const a = (i / 7) * TAU + turn - 0.55 * (1 - q) * (1 - e); return [Math.cos(a) * r, Math.sin(a) * r * o.squash - 0.7]; };
      ctx.globalAlpha = Math.min(1, ms / 90) * end;
      const [x, y] = at(1);
      put(ctx, glow(c), x, y, 0.62); put(ctx, glow("#ffffff"), x, y, 0.2);
      if (r > 0.1) streak(ctx, c, at, 1, 1, 0.07, end * 0.7);
    });
    const u = (ms - 560) / 200;
    if (u > 0 && u < 1) { ctx.globalAlpha = 1 - u; put(ctx, glow("#ffffff"), 0, -0.7, 1.4 + out3(u)); }
  },
  // 置く: まわりのマスへ、光の柱が順に降りる（足元から伸ばすと、緑の時に草の芽に見えた）
  build: (o) => {
    const arcs = list(8, (i, k) => ({ a: k * TAU, r: i % 2 ? 1.42 : 1, wait: i * 34 }));
    return (ctx, ms, onBoard, upright) => {
      upright();
      for (const p of arcs) {
        const q = (ms - p.wait) / 340, x = Math.cos(p.a) * p.r, y = Math.sin(p.a) * p.r * o.squash;
        if (q > 0 && q < 1.25) {
          const h = 1.9 * (1 - smooth(q)), a = Math.min(1, q * 5) * clamp01((1.25 - q) * 4);
          ctx.globalAlpha = a * 0.9; put(ctx, glow(o.color), x, y - h - 0.35, 0.34, 1.1);
          ctx.globalAlpha = a; put(ctx, glow("#ffffff"), x, y - h - 0.3, 0.12, 0.8);
        }
        const u = (ms - p.wait - 320) / 260;
        if (u > 0 && u < 1) { ctx.save(); ctx.translate(x, y); ctx.globalAlpha = 1 - u; put(ctx, glow(o.color), 0, 0, 0.75, 0.75 * o.squash); ctx.scale(1, o.squash); drawRing(ctx, u, 0.1 + 0.4 * out3(u), o.color, 0.07, 1); ctx.restore(); }
      }
    };
  },
  // 手放す: 光が上から沈み、床を低く払う
  drop: (o) => {
    const rain = list(20, () => ({ x: rnd(-1.3, 1.3), h: rnd(1.4, 2.6), wait: rnd(0, 230), y: rnd(-0.4, 0.5) }));
    return (ctx, ms, onBoard, upright) => {
      onBoard();
      for (let k = 0; k < 2; k++) { const w = (ms - 260 - k * 90) / 400; if (w > 0 && w < 1) drawRing(ctx, w, 0.4 + 1.8 * out3(w), o.color, 0.14, 0.9); }
      upright();
      for (const p of thin(rain)) { const q = (ms - p.wait) / 280; if (q > 0 && q < 1.2) streak(ctx, o.color, (e) => [p.x, p.y - p.h * (1 - e * e)], Math.min(1, q), 0.45, 0.06, clamp01((1.2 - q) * 4)); }
    };
  },
  // 囲む: 外から輪が狭まり、足元で閉じる
  close: (o) => {
    const bits = makeSparks(22, () => rnd(0, TAU), [1, 3], [1, 3], [0.25, 0.4], () => o.color);
    return (ctx, ms, onBoard, upright) => {
      onBoard();
      for (let k = 0; k < 3; k++) { const q = (ms - k * 80) / 360; if (q > 0 && q < 1) drawRing(ctx, 0.2, 2.1 - 1.55 * smooth(q), o.color, 0.1, Math.min(1, q * 4)); }
      const u = (ms - 520) / 240;
      if (u > 0 && u < 1) drawRing(ctx, u, 0.55, o.color, 0.2, 1);
      upright();
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, q = ms / 420; if (q < 1.2) streak(ctx, "#ffffff", (e) => [Math.cos(a) * (2 - 1.5 * e), Math.sin(a) * (2 - 1.5 * e) * o.squash], smooth(Math.min(1, q)), 0.3, 0.05, clamp01((1.2 - q) * 4) * 0.9); }
      if (ms > 480) drawSparks(ctx, bits, (ms - 480) / 1000, o.squash);
    };
  },
  // 選ぶ: 床に3つの輪が順に灯り、三角につながる
  choose: (o) => {
    const at = list(3, (i, k) => { const a = -Math.PI / 2 + k * TAU; return [Math.cos(a) * 1.25, Math.sin(a) * 1.25]; });
    return (ctx, ms, onBoard, upright) => {
      const end = clamp01((LIFE - ms) / 220);
      onBoard();
      for (let i = 0; i < 3; i++) {
        const q = (ms - i * 110) / 420, l = smooth((ms - 260 - i * 60) / 240), [x, y] = at[i], [u, v] = at[(i + 1) % 3];
        if (q > 0) { ctx.save(); ctx.translate(x, y); ctx.globalAlpha = Math.min(1, q * 4) * end * 0.8; put(ctx, glow(o.color), 0, 0, 1.2); drawRing(ctx, 0.2, 0.22 + 0.24 * out3(q), o.color, 0.09, end); if (q < 1) drawRing(ctx, q, 0.3 + 0.55 * out3(q), o.color, 0.05, 1); ctx.restore(); }
        if (l > 0) streak(ctx, "#ffffff", (e) => [x + (u - x) * (0.3 + 0.4 * e), y + (v - y) * (0.3 + 0.4 * e)], l, 1, 0.05, end * 0.9, 3);
      }
      upright();
      for (let i = 0; i < 3; i++) { const q = (ms - i * 110) / 360, [x, y] = at[i]; if (q > 0 && q < 1) { ctx.globalAlpha = (1 - q) * 0.9; put(ctx, glow(o.color), x, y * o.squash - 0.6 * out3(q), 0.4, 0.8 + 1.4 * out3(q)); put(ctx, glow("#ffffff"), x, y * o.squash - 0.6 * out3(q), 0.12, 0.6 + 1.2 * out3(q)); } }
    };
  },
};
// 【続き1238】同じ「していること」に、盤のカードが応える動き（board-3d.js の waveBoardCards が毎コマ呼ぶ）。
//   (中心から何マスか, 横, 縦, ミリ秒, 何枚目か) → [浮く高さ（カード1枚＝1）, 前後の傾き, 左右の傾き（度）]
const lean = (dx, dy, d, deg) => [(-dy / d) * deg, (dx / d) * deg]; // 正＝中心から外へ起き上がる
const hop = (q) => (q <= 0 || q >= 1 ? 0 : Math.sin(Math.PI * q));
const MOVES = {
  jump: (d, dx, dy, ms) => { const b = hop((ms - 190 - d * 70) / 340); return [(b * 0.75) / (1 + d * 0.22), ...lean(dx, dy, d, b * 26)]; }, // 波が外へ走る
  gather: (d, dx, dy, ms) => { const w = smooth((ms - (3 - d) * 60) / 320) * (1 - smooth((ms - 620) / 220)); return [w * 0.36, ...lean(dx, dy, d, -w * 32)]; }, // 中心へ引かれる
  drop: (d, dx, dy, ms) => { const q = (ms - 230 - d * 70) / 420, b = hop(q * 2.6), u = hop((q - 0.3) / 0.7); return [(u * 0.95) / (1 + d * 0.22), ...lean(dx, dy, d, u * 20 - b * 20)]; }, // 内へ傾いて沈み、はね返る
  swap: (d, dx, dy, ms) => { const b = hop((ms - ((Math.atan2(dy, dx) / TAU + 1) % 1) * 400) / 360); return [b * 0.6, ...lean(dx, dy, d, b * 22)]; }, // 波が一周する
  chance: (d, dx, dy, ms, n) => { const w = smooth(ms / 260) * (1 - smooth((ms - 560) / 260)); return [w * (0.42 + 0.2 * Math.sin(ms / 85 + n * 2.4)), Math.sin(ms / 70 + n * 1.7) * w * 20, Math.cos(ms / 65 + n * 2.9) * w * 20]; }, // 浮いて、ばらばらに震える
  build: (d, dx, dy, ms) => { const b = hop((ms - 40 - ((Math.atan2(dy, dx) / TAU + 1) % 1) * 272) / 420); return d < 1.6 ? [b * 1.1, -b * 34, 0] : [b * 0.3, 0, 0]; }, // 1枚ずつ立ち上がる
  draw: (d, dx, dy, ms) => { const b = hop((ms - 40 - Math.abs(dx) * 90 - d * 30) / 440); return [(b * 1.5) / (0.6 + d * 0.5), -b * 20, 0]; }, // まっすぐ上へ抜ける
  close: (d, dx, dy, ms) => { const w = smooth((ms - (2.6 - d) * 90) / 260) * (1 - smooth((ms - 540) / 130)); return [w * 0.45, ...lean(dx, dy, d, w * 40)]; }, // 壁のように起き上がって、閉じる
  // choose（パーティー）は、着いた時に駒が跳ねる演出があるので持たない
};
export const WAVE_LIFE = 1050;
// ファースト・エターナルの見せ場で、盤の端まで走る大波。強さ1＝エターナル。fast は同じ対局の2回目から
export const greatWave = (強さ, fast = 1) => (d, dx, dy, ms) => {
  const b = hop((ms * fast - 160 - d * 85) / 420);
  return [(b * 1.15 * 強さ) / (1 + d * 0.1), ...lean(dx, dy, d, b * 34 * 強さ)];
};
export const moveOf = (verb) => MOVES[verb] ?? null;

// 何をしているか。書いていない所は、もう自分の演出を持っている（置く札は紋章が飛ぶ・白と黒を「置く」演出・割り込みの演出）
const 到達 = {
  "red-jump-pad": "jump", "red-counter-lock": "draw", "orange-mass-change": "swap", "orange-harvest-sow": "gather",
  "yellow-sleight-of-hand": "swap", "yellow-gamble": "chance", "green-joint-construction": "build", "green-growing-trees": "build",
  "blue-slum-official": "drop", "blue-choosable-trap": "close", "pink-party": "choose" /* 到達は card-quips.js の紙吹雪（続き1228） */, "pink-present": "draw", "purple-trial-ritual": "chance",
  "white-radiance": "draw", "white-awakening": "drop", "black-faded-cat": "drop",
};
const 手札 = {
  "orange-mass-change": "swap", "orange-harvest-sow": "gather", "yellow-sleight-of-hand": "swap", "yellow-gamble": "chance",
  "green-joint-construction": "build", "green-growing-trees": "build", "blue-slum-official": "draw", "purple-trial-ritual": "chance",
  "rainbow-shard": "draw", "white-radiance": "draw", "white-awakening": "build", "black-faded-cat": "drop",
};
export const verbOf = (cardId, from) => (from === "hand" ? 手札 : 到達)[cardId] ?? null;
export function playVerbScene(verb, o) {
  if (!VERBS[verb] || !(o.cell > 4)) return false;
  const draw = VERBS[verb](o);
  return !!stage({ x: o.x, y: o.y, cell: o.cell, squash: o.squash, box: [2.5, 3.2, 1.9], life: LIFE, sharp: 0.7, track: o.track }, (ctx, ms, onBoard, upright) => {
    ctx.globalCompositeOperation = "lighter";
    draw(ctx, ms, onBoard, upright);
  });
}
