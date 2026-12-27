// カードの効果の見せ場（続き1183）。部品は card-impact.js の物を使う。長さの単位は「マスの幅＝1」。
// 🔴 どれも必ず時間で終わる（ずっと動き続けるものは入れない＝#348 の発熱）。
import {
  stage, put, glow, smoke, shade, drawCracks, drawSparks, paintStone, drawRing,
  makeCrack, makeStones, makeSparks, taper, thin, sprite, rnd, clamp01, TAU,
} from "./card-impact.js";

const easeOut = (q) => 1 - (1 - clamp01(q)) ** 3;
const easeIn = (q) => clamp01(q) ** 2.4;
const smooth = (q) => { const t = clamp01(q); return t * t * (3 - 2 * t); };
const around = (n, f) => Array.from({ length: n }, (_, i) => f(i, (TAU * i) / n));

// ---- 床に焼き付く紋章 ----
// 色ごとの紋章は、駒（キューブ）の真ん中に刻まれている原画のもの（ユーザー指定）。描き起こさず、駒の絵の
// 真ん中の四角から白い線だけを取り出して使う。駒スキンを変えていても、紋章は標準の絵のもの。
const CRESTS = ["red", "orange", "yellow", "green", "blue", "pink", "purple", "noir"];
const crests = new Map(); // 色の名前 → 線だけの絵（白・透明）
function cutCrest(name) {
  const img = new Image();
  img.onload = () => {
    const n = 192;
    const cv = document.createElement("canvas");
    cv.width = cv.height = n;
    const g = cv.getContext("2d");
    const w = img.naturalWidth;
    g.drawImage(img, w * 0.358, w * 0.358, w * 0.284, w * 0.284, 0, 0, n, n);
    const d = g.getImageData(0, 0, n, n);
    const px = d.data;
    const low = Math.min(px[0], px[1], px[2]); // 左上の角＝地の色。白い線はここから離れている
    for (let k = 0; k < px.length; k += 4) {
      const a = clamp01(((Math.min(px[k], px[k + 1], px[k + 2]) - low) / (255 - low) - 0.25) / 0.5);
      px[k] = px[k + 1] = px[k + 2] = 255;
      px[k + 3] = a * 255;
    }
    g.putImageData(d, 0, 0);
    crests.set(name, cv);
  };
  img.src = `assets/pieces/${name}.webp`;
}
(window.requestIdleCallback ?? ((fn) => setTimeout(fn, 4000)))(() => CRESTS.forEach(cutCrest), { timeout: 8000 });

const tinted = (name, color) => sprite(`crest${name}${color}`, 192, (g, n) => {
  g.drawImage(crests.get(name), 0, 0);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = color;
  g.fillRect(0, 0, n, n);
});
// 紋章だけの絵（まだ読めていない時は null）
export const crestMark = (name, color) => (crests.has(name) ? tinted(name, color) : null);
// name: 色の名前（rainbow は7つの紋章を輪に並べる）/ colors: 光の色
function sigil(name, colors) {
  const color = colors.length > 1 ? "#fff0cf" : colors[0];
  const list = name === "rainbow" ? CRESTS.slice(0, 7) : [name];
  const ready = list.every((c) => crests.has(c)); // 紋章の無い色（白・黒）と、まだ読めていない時は、枠だけ
  return sprite(`sigil${ready ? name : "-"}${color}`, 384, (g, n) => {
    g.translate(n / 2, n / 2);
    g.scale(n / 2, n / 2);
    g.lineCap = g.lineJoin = "round";
    const frame = () => {
      for (const r of [0.93, 0.83]) { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); }
      g.beginPath();
      for (let i = 0; i < 28; i++) { const a = (TAU * i) / 28 + TAU / 56, l = i % 4 ? 0.88 : 0.97; g.moveTo(Math.cos(a) * 0.83, Math.sin(a) * 0.83); g.lineTo(Math.cos(a) * l, Math.sin(a) * l); }
      if (list.length === 1) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.moveTo(a * 0.5, b * 0.5); g.lineTo(a * 0.587, b * 0.587); } // 駒の絵と同じ、四角の角から輪へ伸びる線
      if (list.length === 1) g.rect(-0.5, -0.5, 1, 1);
      g.stroke();
    };
    for (const [style, w, a] of [[color, 0.06, 0.35], [color, 0.028, 1], ["#ffffff", 0.01, 0.95]]) { g.strokeStyle = style; g.lineWidth = w; g.globalAlpha = a; frame(); }
    if (!ready) return;
    list.forEach((c, i) => {
      const a = (TAU * i) / list.length, many = list.length > 1;
      const x = many ? Math.sin(a) * 0.56 : 0, y = many ? -Math.cos(a) * 0.56 : 0, w = many ? 0.42 : 0.94;
      g.shadowColor = colors[i] ?? color;
      g.shadowBlur = many ? 8 : 16;
      g.globalAlpha = 1;
      put(g, tinted(c, colors[i] ?? color), x, y, w);
      g.shadowBlur = 0;
      g.globalAlpha = 0.6;
      put(g, crests.get(c), x, y, w);
    });
  });
}

// ---- 色ごとの動き ----
// 🔴 このゲームに「緑は植物・赤は炎」のような色ごとの属性は無い（ユーザー指定）。葉・炎・水・雷など、
//    物に見える形は描かない。どの色も同じ光の筋・粒・輪で、違うのは動き方の雰囲気だけ。
// at(e): 道のりの e（0〜1）の所の [x, y]。q まで進んだ光の筋を、尾を引いて描く
export function streak(ctx, color, at, q, len, w, alpha, n = 7) {
  for (const [style, k, al] of [[color, 2.6, 0.25], [color, 1, 0.85], ["#ffffff", 0.36, 0.9]]) {
    ctx.strokeStyle = style;
    for (let i = 1; i <= n; i++) {
      const e0 = q - len * (1 - (i - 1) / n), e1 = q - len * (1 - i / n);
      if (e1 <= 0) continue;
      ctx.globalAlpha = alpha * al * (i / n) ** 1.4;
      ctx.lineWidth = w * k * (0.3 + (0.7 * i) / n);
      ctx.beginPath();
      ctx.moveTo(...at(Math.max(0, e0)));
      ctx.lineTo(...at(e1));
      ctx.stroke();
    }
  }
}
const any = () => rnd(0, TAU);
const MOTIONS = {
  red(color, squash) { // 鋭く、2度はじける
    const rays = around(56, (i) => ({ a: any(), r: rnd(0.8, 2), h: rnd(0.5, 2.7), wait: i % 2 ? rnd(0, 60) : rnd(210, 280), t: rnd(320, 480), w: rnd(0.045, 0.095) }));
    return (ctx, ms) => {
      for (const p of thin(rays)) {
        const q = (ms - p.wait) / p.t;
        if (q > 0 && q < 1.3) streak(ctx, color, (e) => { const k = easeOut(e); return [Math.cos(p.a) * (0.25 + p.r * k), Math.sin(p.a) * (0.25 + p.r * k) * squash - p.h * k]; }, Math.min(1, q), 0.42, p.w, clamp01((1.3 - q) * 1.8));
      }
    };
  },
  orange(color, squash) { // 太くゆったり、波のように押し広がる
    const grains = around(26, () => ({ a: any(), r: rnd(0.9, 1.9), h: rnd(0.25, 0.85), wait: rnd(0, 330), t: rnd(560, 780), s: rnd(0.16, 0.34) }));
    return (ctx, ms, life, onBoard, upright) => {
      onBoard();
      for (let k = 0; k < 3; k++) { const q = (ms - k * 170) / 760; drawRing(ctx, q, 0.35 + easeOut(q) * 1.85, color, 0.2, 0.75); }
      upright();
      ctx.globalCompositeOperation = "lighter";
      const swell = Math.sin(Math.PI * clamp01(ms / (life - 150)));
      ctx.globalAlpha = swell * 0.75;
      put(ctx, glow(color), 0, -0.35 * swell, 3, 1.5 + swell * 1.1);
      for (const p of thin(grains)) {
        const q = (ms - p.wait) / p.t;
        if (q <= 0 || q >= 1) continue;
        const r = 0.3 + p.r * easeOut(q);
        ctx.globalAlpha = Math.min(1, q * 6) * (1 - q);
        put(ctx, glow(color), Math.cos(p.a) * r, Math.sin(p.a) * r * squash - Math.sin(Math.PI * q) * p.h, p.s * 1.6, p.s * 1.3);
      }
    };
  },
  yellow(color, squash) { // 速く、あちこちで瞬く
    const glints = around(30, (i) => ({ a: any(), r: Math.sqrt(Math.random()) * 1.5, h: rnd(0, 2.3), wait: i * 26 + rnd(0, 40), t: rnd(150, 240), s: rnd(0.5, 1.25) }));
    const dashes = around(22, (i) => ({ a: any(), r: rnd(1, 2), h: rnd(0, 0.9), wait: rnd(0, 520), t: rnd(150, 230) }));
    return (ctx, ms) => {
      for (const p of thin(dashes)) {
        const q = (ms - p.wait) / p.t;
        if (q > 0 && q < 1) streak(ctx, color, (e) => [Math.cos(p.a) * (0.4 + p.r * e), Math.sin(p.a) * (0.4 + p.r * e) * squash - p.h * e], q, 0.4, 0.035, 1 - q);
      }
      for (const p of thin(glints)) {
        const q = (ms - p.wait) / p.t;
        if (q <= 0 || q >= 1) continue;
        const s = p.s * Math.sin(Math.PI * q), x = Math.cos(p.a) * p.r, y = Math.sin(p.a) * p.r * squash - p.h;
        ctx.globalAlpha = 1;
        put(ctx, glow(color), x, y, s, 0.1);
        put(ctx, glow(color), x, y, 0.1, s);
        put(ctx, glow(color), x, y, s * 0.42);
      }
    };
  },
  green(color, squash) { // ゆるやかに弧を描いてほどけていく
    const ribbons = around(8, (i, a) => ({ a, dir: i % 2 ? 1 : -1, turn: rnd(1.9, 2.9), r: rnd(1.1, 1.8), lift: rnd(0.4, 1.5), wait: i * 22, w: rnd(0.055, 0.1) }));
    return (ctx, ms, life) => {
      for (const p of ribbons) {
        const q = easeOut((ms - p.wait) / (life - 330));
        if (q > 0) streak(ctx, color, (e) => { const a = p.a + p.dir * p.turn * e, r = 0.3 + p.r * e; return [Math.cos(a) * r, Math.sin(a) * r * squash - Math.sin(Math.PI * e * 0.85) * p.lift]; }, q, 0.8, p.w, clamp01((life - 90 - ms) / 320), 26);
      }
    };
  },
  blue(color, squash) { // 静かに輪が広がり、まわりに薄い光が揺れる
    const veil = around(30, (i, a) => ({ a, p: rnd(-0.12, 0.12) }));
    return (ctx, ms, life, onBoard, upright) => {
      onBoard();
      for (let k = 0; k < 5; k++) { const q = (ms - k * 130) / 720; drawRing(ctx, q, 0.2 + smooth(q) * 2.1, k % 2 ? "#ffffff" : color, 0.05, 0.75); }
      upright();
      ctx.globalCompositeOperation = "lighter";
      const env = Math.sin(Math.PI * clamp01(ms / (life - 100)));
      for (const v of thin(veil)) {
        const h = (1.15 + 0.5 * Math.sin(v.a * 3 + ms / 150)) * env, a = v.a + v.p + ms / 2600;
        ctx.globalAlpha = env * 0.55;
        put(ctx, glow(color), Math.cos(a) * 1.02, Math.sin(a) * 1.02 * squash - h * 0.45, 0.15, h * 1.5);
      }
    };
  },
  pink(color, squash) { // 丸い光が、ふわりと舞い上がる
    const orbs = around(58, (i) => ({ a: any(), r: rnd(0.3, 1.25), wait: i * 8, v: rnd(1.2, 2.9), s: rnd(0.2, 0.62), t: rnd(0.8, 1.9), white: i % 4 === 0 }));
    return (ctx, ms, life) => {
      ctx.globalAlpha = Math.sin(Math.PI * clamp01(ms / life)) * 0.4;
      put(ctx, glow(color), 0, -0.7, 2.4, 3.2);
      for (const p of thin(orbs)) {
        const q = (ms - p.wait) / (life - 470);
        if (q <= 0 || q >= 1) continue;
        const a = p.a + p.t * q, r = p.r * (0.7 + 0.45 * Math.sin(Math.PI * q));
        ctx.globalAlpha = Math.sin(Math.PI * q) * 0.8;
        put(ctx, glow(p.white ? "#ffffff" : color), Math.cos(a) * r, Math.sin(a) * r * squash - p.v * smooth(q), p.s * (0.7 + 0.5 * q));
      }
    };
  },
  purple(color, squash) { // 一度まん中へ集まってから、ひらく
    const OPEN = 540;
    const inward = around(34, () => ({ a: any(), r: rnd(1.3, 2.3), wait: rnd(0, 250), w: rnd(0.03, 0.06) }));
    const outward = around(26, (i, a) => ({ a: a + rnd(-0.1, 0.1), r: rnd(1.1, 2), h: rnd(0.1, 1), w: rnd(0.035, 0.065) }));
    return (ctx, ms, life, onBoard, upright) => {
      const after = ms - OPEN;
      if (after < 0) {
        for (const p of thin(inward)) {
          const q = clamp01((ms - p.wait) / (OPEN - p.wait));
          if (q > 0) streak(ctx, color, (e) => { const r = p.r * (1 - e ** 1.7), a = p.a + e * 2.6; return [Math.cos(a) * r, Math.sin(a) * r * squash - 0.35 * e]; }, q, 0.2, p.w, Math.min(1, q * 4));
        }
        ctx.globalAlpha = (ms / OPEN) ** 2 * 0.9;
        put(ctx, glow(color), 0, -0.35, 0.5 + (1.3 * ms) / OPEN);
        return;
      }
      ctx.globalAlpha = clamp01(1 - after / 300);
      put(ctx, glow(color), 0, -0.3, 3.4, 2.7);
      for (const p of thin(outward)) {
        const q = after / 560;
        if (q < 1.25) streak(ctx, color, (e) => { const k = easeOut(e); return [Math.cos(p.a) * p.r * k, Math.sin(p.a) * p.r * k * squash - 0.35 - p.h * k + 0.35 * e]; }, Math.min(1, q), 0.35, p.w, clamp01((1.25 - q) * 1.6));
      }
      onBoard();
      for (let k = 0; k < 2; k++) { const q = (after - k * 90) / 560; drawRing(ctx, q, 0.3 + easeOut(q) * 1.9, k ? "#ffffff" : color, 0.08, 0.8); }
      upright();
    };
  },
  rainbow(color, squash, colors) { // 7本の光の柱が輪になって回る
    const sparks = makeSparks(60, () => rnd(0, TAU), [2, 8], [2, 7], [0.4, 0.9], (i) => colors[i % colors.length]);
    return (ctx, ms, life, onBoard, upright) => {
      upright();
      ctx.globalCompositeOperation = "lighter";
      colors.forEach((c, i) => {
        const q = clamp01((ms - i * 45) / 300), out = clamp01((life - ms) / 340), a = (TAU * i) / colors.length + ms / 620;
        const x = Math.cos(a) * 0.85, y = Math.sin(a) * 0.85 * squash, h = 2.9 * easeOut(q);
        ctx.globalAlpha = q * out * 0.85;
        put(ctx, glow(c), x, y - h / 2, 0.62, h * 1.25);
        put(ctx, glow(c), x, y, 0.85, 0.6);
      });
      drawSparks(ctx, sparks, Math.max(0, ms - 260) / 1000, squash);
    };
  },
  plain(color, squash) { // 白・黒・無色
    const sparks = makeSparks(40, () => rnd(0, TAU), [2, 7], [1, 6], [0.3, 0.8], () => color);
    return (ctx, ms, life, onBoard, upright) => {
      upright();
      ctx.globalCompositeOperation = "lighter";
      const h = Math.sin(Math.PI * clamp01(ms / (life - 200))) ** 0.6;
      ctx.globalAlpha = 0.8 * h;
      put(ctx, glow(color), 0, -1.1, 1.5, 4.2 * h);
      drawSparks(ctx, sparks, ms / 1000, squash);
    };
  },
};
MOTIONS.noir = MOTIONS.purple;

// 到達: 紋章が床に焼き付き、その色の光が動く。連鎖の2回目からは短く（quick）。
export const ARRIVAL_SCENE_MS = 1350;
export function playArrivalScene({ x, y, cell, squash = 0.74, name, colors, quick = false, track }) {
  if (!(cell > 4)) return false;
  const life = quick ? 1000 : ARRIVAL_SCENE_MS;
  const color = colors[0];
  const motion = (MOTIONS[name] ?? MOTIONS.plain)(color, squash, colors);
  const mark = sigil(name, colors);
  const shock = around(quick ? 0 : 9, (i, a) => ({ lines: makeCrack(a + rnd(-0.25, 0.25), rnd(0.7, 1.4)), color }));
  stage({ x, y, cell, squash, box: [2.6, 3.7, 2], life, track }, (ctx, ms, onBoard, upright) => {
    onBoard();
    const born = easeOut(ms / 200), out = clamp01((life - ms) / 420);
    drawCracks(ctx, shock, ms, life, 0.06, 120);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = clamp01(1 - ms / 300);
    put(ctx, glow(color), 0, 0, 4.4 * born);
    ctx.save();
    ctx.rotate((1 - born) * -0.9); // 回りながら降りて、紋章が正しい向きで止まる
    ctx.globalAlpha = Math.min(1, ms / 90) * out * (0.72 + 0.28 * Math.sin(ms / 85));
    const s = 2.5 + (1 - born) * 1.5;
    put(ctx, mark, 0, 0, s);
    ctx.restore();
    for (let k = 0; k < 2; k++) { const q = (ms - 40 - k * 110) / 560; drawRing(ctx, q, 0.5 + easeOut(q) * 1.95, colors[k % colors.length], 0.1, k ? 0.5 : 0.9); }
    upright();
    ctx.globalCompositeOperation = "lighter";
    motion(ctx, ms, life, onBoard, upright);
  });
  return true;
}

// 白を置く: 音が消えるような閃光。輪郭だけの光の柱が静かに立ち、羽のような光が降る。
export function playWhiteRite({ x, y, cell, squash = 0.74, life = 1250, track }) {
  if (!(cell > 4)) return false;
  const motes = around(34, () => ({ x: rnd(-1.5, 1.5), y: rnd(-2.8, -0.6), v: rnd(0.8, 1.9), s: rnd(0.08, 0.2), wait: rnd(300, 700), p: rnd(0, 9) }));
  const HIT = 420;
  stage({ x, y, cell, squash, box: [2.8, 3.4, 2], life, track }, (ctx, ms, onBoard, upright) => {
    const after = ms - HIT;
    if (after < 0) { // 光がすうっと1本の線に集まる
      const q = ms / HIT;
      upright();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = q;
      put(ctx, glow("#eaf2ff"), 0, -1.4, 0.9 * (1 - q) + 0.12, 4.6);
      onBoard();
      drawRing(ctx, 0.15, 2.3 * (1 - q) + 0.35, "#eaf2ff", 0.05, q);
      return;
    }
    onBoard();
    for (let k = 0; k < 3; k++) { const q = (after - k * 90) / 700; drawRing(ctx, q, 0.4 + easeOut(q) * 2.3, "#ffffff", 0.07, 0.9 - k * 0.2); }
    upright();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = clamp01(1 - after / 420);
    put(ctx, glow("#ffffff"), 0, 0, 5.4, 3.9);
    ctx.globalAlpha = clamp01(1 - after / (life - HIT)) * 0.9;
    const w = 0.55 + easeOut(after / 260) * 0.35;
    for (const side of [-1, 1]) put(ctx, glow("#f4f8ff"), side * w, -1.2, 0.16, 4.2);
    put(ctx, glow("#eaf2ff"), 0, -1.2, w * 2.2, 4.4);
    for (const m of thin(motes)) {
      const s = (ms - m.wait) / 1000;
      if (s <= 0) continue;
      ctx.globalAlpha = Math.min(1, s * 6) * clamp01((life - ms) / 350) * 0.95;
      put(ctx, glow("#ffffff"), m.x + Math.sin(s * 4 + m.p) * 0.16, m.y + m.v * s, m.s, m.s * 0.6);
    }
  });
  return true;
}

// 黒を置く: まわりの光を吸う渦。中心は穴のように黒いまま。最後に縁がぱちりと閉じる。
export function playBlackRite({ x, y, cell, squash = 0.74, life = 1250, track }) {
  if (!(cell > 4)) return false;
  const arms = around(5, (i, a) => a);
  const grit = around(46, () => ({ a: rnd(0, TAU), r: rnd(1.2, 2.5), wait: rnd(0, 520), t: rnd(320, 620), s: rnd(0.02, 0.055) }));
  const chips = makeStones(12, () => rnd(0, TAU), [1, 1], [1, 1], [0.04, 0.09]).map((p) => ({ ...p, r: rnd(1.3, 2.2), wait: rnd(0, 380) }));
  const SHUT = 900;
  stage({ x, y, cell, squash, box: [2.8, 2.6, 2.2], life, track }, (ctx, ms, onBoard, upright) => {
    const open = easeOut(ms / 380) * (1 - easeIn((ms - SHUT + 120) / 200));
    onBoard();
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 0.92 * open;
    put(ctx, shade(), 0, 0, 5.2);
    ctx.globalAlpha = open;
    put(ctx, shade(), 0, 0, 2.1);
    ctx.globalCompositeOperation = "lighter";
    for (const a0 of arms) { // 渦の腕
      const pts = Array.from({ length: 19 }, (_, k) => { const q = k / 18, a = a0 + q * 2.6 - ms / 190, r = (0.5 + q * 1.7) * open; return [Math.cos(a) * r, Math.sin(a) * r]; });
      for (const [style, w, al] of [["#6d5a9c", 0.34, 0.4], ["#cfc4ee", 0.09, 0.7]]) { ctx.globalAlpha = al * open; ctx.fillStyle = style; ctx.beginPath(); taper(ctx, pts, 1, w); ctx.fill(); }
    }
    ctx.strokeStyle = "#e9e2ff";
    ctx.lineWidth = 0.035;
    ctx.globalAlpha = 0.9 * open;
    ctx.beginPath();
    ctx.arc(0, 0, 0.55 * open, 0, TAU);
    ctx.stroke();
    upright();
    const pull = (p, q) => { const r = p.r * (1 - q ** 1.7), a = p.a - q * 2.8; return [Math.cos(a) * r, Math.sin(a) * r * squash - Math.sin(Math.PI * q) * 0.4]; };
    ctx.strokeStyle = "#bfb3e6";
    for (const p of thin(grit)) {
      const q = (ms - p.wait) / p.t;
      if (q <= 0 || q >= 1) continue;
      ctx.globalAlpha = Math.min(1, q * 4) * 0.8;
      ctx.lineWidth = p.s;
      ctx.beginPath();
      ctx.moveTo(...pull(p, Math.max(0, q - 0.1)));
      ctx.lineTo(...pull(p, q));
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";
    for (const p of chips) {
      const q = (ms - p.wait) / 520;
      if (q <= 0 || q >= 1) continue;
      ctx.globalAlpha = Math.min(1, q * 5);
      paintStone(ctx, { ...p, s: p.s * (1 - q * 0.6) }, ...pull(p, q), q * 9);
    }
    if (ms > SHUT) {
      onBoard();
      const s = ms - SHUT;
      drawRing(ctx, s / 330, 0.2 + easeOut(s / 330) * 2.2, "#b7a6ea", 0.06, 1);
      upright();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = clamp01(1 - s / 170);
      put(ctx, glow("#d8ccff"), 0, 0, 2.6, 0.5);
    }
  });
  return true;
}

// まとめて捨てる: 盤の上を衝撃波が1回走る。reach＝どこまで届くか（マス）、ms＝端に着くまで。
export function playDiscardWave({ x, y, cell, squash = 0.74, color, reach = 5, ms: span = 420, track }) {
  if (!(cell > 4)) return false;
  const life = span + 260;
  const cracks = around(10, (i, a) => ({ lines: makeCrack(a + rnd(-0.2, 0.2), rnd(1.2, 2.4)), color }));
  const dust = around(26, (i, a) => ({ a: a + rnd(-0.1, 0.1), s: rnd(0.8, 1.5), i: i % 3 }));
  stage({ x, y, cell, squash, box: [reach + 1, reach * squash + 1.4, reach * squash + 1], life, sharp: 0.55, track }, (ctx, ms, onBoard, upright) => {
    const r = reach * clamp01(ms / span), out = clamp01((life - ms) / 260);
    onBoard();
    drawCracks(ctx, cracks, ms, life, 0.1, 140);
    ctx.globalCompositeOperation = "lighter";
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(0.05, r), 0, TAU);
    for (const [style, w, a] of [[color, 1.1, 0.16], [color, 0.42, 0.45], ["#ffffff", 0.09, 0.95]]) { ctx.globalAlpha = a * out; ctx.strokeStyle = style; ctx.lineWidth = w; ctx.stroke(); }
    ctx.globalAlpha = clamp01(1 - ms / 240);
    put(ctx, glow(color), 0, 0, 5);
    upright();
    for (const d of thin(dust)) { // 波の先に立つ土けむり
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.5 * out * Math.min(1, ms / 90);
      put(ctx, smoke(d.i), Math.cos(d.a) * r, Math.sin(d.a) * r * squash - 0.2, d.s, d.s * 0.8);
    }
  });
  return true;
}

// 手札の効果: 紋章が中央に結ばれ、選んだ相手（マスや人）へ飛んで刻まれる。
export function playSigilRise({ x, y, cell, name, colors, life = 900 }) {
  if (!(cell > 4)) return false;
  const mark = sigil(name, colors);
  const bits = around(40, () => ({ a: rnd(0, TAU), r: rnd(0.8, 2.1), wait: rnd(0, 0.35), s: rnd(0.04, 0.1) }));
  stage({ x, y, cell, squash: 1, box: [2.2, 2.2, 2.2], life, sharp: 0.8 }, (ctx, ms, onBoard, upright) => {
    const q = ms / life, form = smooth(q / 0.45), out = clamp01((1 - q) / 0.35);
    upright();
    ctx.globalCompositeOperation = "lighter";
    bits.forEach((b, i) => { // 砕けた粒が紋章へ集まる
      const e = clamp01((q / 0.45 - b.wait) / (1 - b.wait));
      if (e <= 0 || e >= 1) return;
      const r = b.r * (1 - e) + 0.55 * e, a = b.a + e * 1.8;
      ctx.globalAlpha = Math.min(1, e * 4);
      put(ctx, glow(colors[i % colors.length]), Math.cos(a) * r, Math.sin(a) * r, b.s * 2);
    });
    ctx.save();
    ctx.rotate((1 - form) * -1.4);
    ctx.globalAlpha = form * out;
    put(ctx, mark, 0, 0, 1.9 + (1 - form) * 1.2 + (1 - out) * 0.7);
    ctx.restore();
    ctx.globalAlpha = Math.sin(Math.PI * clamp01(q / 0.9)) * 0.45;
    put(ctx, glow(colors[0]), 0, 0, 3.2);
  });
  return true;
}
export const SIGIL_FLY_MS = 380;
export function playSigilFlight({ from, to, cell, squash = 0.74, name, colors, track }) {
  const dx = (from.x - to.x) / cell, dy = (from.y - to.y) / cell;
  if (!(cell > 4)) return false;
  const color = colors[0], mark = sigil(name, colors);
  const life = SIGIL_FLY_MS + 520;
  const sparks = makeSparks(44, () => rnd(0, TAU), [2, 8], [1, 5], [0.2, 0.5], (i) => (i % 3 ? color : "#ffffff"));
  const bow = Math.min(1.6, Math.hypot(dx, dy) * 0.16);
  const at = (q) => [dx * (1 - q), dy * (1 - q) - Math.sin(Math.PI * q) * bow];
  stage({ x: to.x, y: to.y, cell, squash, box: [Math.abs(dx) + 2, Math.max(0, -dy) + 3, Math.max(0, dy) + 2], life, sharp: 0.6, track }, (ctx, ms, onBoard, upright) => {
    const after = ms - SIGIL_FLY_MS;
    ctx.globalCompositeOperation = "lighter";
    if (after < 0) {
      const q = easeIn(ms / SIGIL_FLY_MS);
      upright();
      for (let i = 1; i <= 12; i++) { // 尾
        const k = i / 12;
        ctx.globalAlpha = k ** 2 * 0.8;
        ctx.strokeStyle = i > 9 ? "#ffffff" : color;
        ctx.lineWidth = 0.34 * k;
        ctx.beginPath();
        ctx.moveTo(...at(Math.max(0, q - 0.32 * (1 - (i - 1) / 12))));
        ctx.lineTo(...at(Math.max(0, q - 0.32 * (1 - k))));
        ctx.stroke();
      }
      const [px, py] = at(q);
      ctx.globalAlpha = 1;
      put(ctx, glow(color), px, py, 1.9);
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(1, 1 - q * (1 - squash)); // 着く頃には床と同じ傾きになる
      ctx.rotate(q * TAU); // 1回転して、着いた時に正しい向き
      put(ctx, mark, 0, 0, 1.3 - q * 0.25);
      ctx.restore();
      return;
    }
    onBoard();
    const e = after / 520;
    ctx.globalAlpha = clamp01(1 - e * 2.6);
    put(ctx, glow(color), 0, 0, 3.4);
    ctx.globalAlpha = clamp01((1 - e) * 1.6);
    put(ctx, mark, 0, 0, 1.05 + easeOut(e * 2) * 0.75);
    drawRing(ctx, e, 0.5 + easeOut(e) * 1.4, color, 0.09, 0.9);
    upright();
    drawSparks(ctx, sparks, after / 1000, squash);
  });
  return true;
}
