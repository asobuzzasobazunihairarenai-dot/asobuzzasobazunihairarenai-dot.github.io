// 毎ターン見る演出（続き1184）: 引く札の光の尾 / 手番の光が盤の縁を走る / 駒の着地 / 山札の作り直し
// ------------------------------------------------------------------------------------
// 部品は card-impact.js のものを使う。どれも今までの動きに重ねるだけで、長さは延ばしていない。
// 🔴 引いた札の色は使わない（裏向きで引く人の札の色がばれる）。使うのは引いた人の色だけ。
import {
  stage, put, glow, shade, drawCracks, drawSparks, drawStones, drawSmoke, drawRing,
  makeCrack, makeStones, makeSparks, makeSmoke, rnd, clamp01, TAU,
} from "./card-impact.js";

const easeOut = (t) => 1 - (1 - clamp01(t)) ** 3;
const smooth = (t) => { const u = clamp01(t); return u * u * (3 - 2 * u); };

// ---- ドロー ----
/**
 * 山から手札へ飛ぶ札が引く光の尾と、手札に入った瞬間の小さな光。
 * from / to: 出発点と着地点 / w: 札の幅 / at: いまの札の中心 {x, y} を返す関数 / ms: 飛ぶ長さ / quick: 続けて引いている時
 */
export function playDrawTrail({ from, to, w, color, at, ms: fly, quick = false }) {
  if (!(w > 4)) return;
  const x = (from.x + to.x) / 2;
  const y = (from.y + to.y) / 2;
  const life = fly + (quick ? 180 : 300);
  const end = { x: (to.x - x) / w, y: (to.y - y) / w };
  const box = [Math.abs(end.x) + 2, Math.abs(end.y) + 2.6, Math.abs(end.y) + 2];
  const trail = [];
  const motes = Array.from({ length: quick ? 8 : 18 }, (_, i) => ({ born: (fly * (i + 1)) / (quick ? 10 : 20), vx: rnd(-0.5, 0.5), vy: rnd(-0.2, 0.9), s: rnd(0.08, 0.17), life: rnd(220, 380), p: null }));
  stage({ x, y, cell: w, squash: 1, box, life, sharp: 0.7, z: 9995 }, (ctx, ms, _, upright) => { // 札（9996）の後ろに敷く
    upright();
    ctx.globalCompositeOperation = "lighter";
    const now = ms < fly ? at() : null;
    if (now) trail.push({ x: (now.x - x) / w, y: (now.y - y) / w, t: ms });
    while (trail.length && ms - trail[0].t > 230) trail.shift();
    for (const [style, width, alpha] of [[color, 0.62, 0.16], [color, 0.3, 0.4], ["#ffffff", 0.09, 0.75]]) {
      ctx.strokeStyle = style;
      for (let i = 1; i < trail.length; i++) {
        const fresh = 1 - (ms - trail[i].t) / 230;
        ctx.globalAlpha = Math.max(0, alpha * fresh);
        ctx.lineWidth = width * (0.2 + 0.8 * fresh);
        ctx.beginPath();
        ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
        ctx.lineTo(trail[i].x, trail[i].y);
        ctx.stroke();
      }
    }
    for (const m of motes) {
      const age = ms - m.born;
      if (age < 0 || age > m.life) continue;
      if (!m.p) m.p = trail.at(-1) && { x: trail.at(-1).x + rnd(-0.3, 0.3), y: trail.at(-1).y + rnd(-0.3, 0.3) };
      if (!m.p) continue;
      const q = age / m.life;
      ctx.globalAlpha = (1 - q) * 0.9;
      put(ctx, glow(color), m.p.x + m.vx * q, m.p.y + m.vy * q, m.s * (1.2 - q));
    }
    // 手札に入った瞬間: 横に広がる薄い光と輪
    const hit = (ms - fly * 0.94) / (life - fly * 0.94);
    if (hit > 0 && hit < 1) {
      const a = (1 - hit) ** 1.6;
      ctx.globalAlpha = a * (quick ? 0.35 : 0.6);
      put(ctx, glow(color), end.x, end.y, 1.6 + 1.6 * easeOut(hit), 0.9 * (1 - hit * 0.5));
      if (!quick) {
        ctx.setTransform(ctx.getTransform().translate(end.x, end.y).scale(1, 0.5));
        drawRing(ctx, hit, 0.5 + 0.9 * easeOut(hit), color, 0.05, 0.8);
      }
    }
  });
}

// ---- ターン交代 ----
export const TURN_RUN_MS = 1150;
const EDGE = 4.62; // 盤の縁（中心から、マス何個ぶん）
// 縁の上の1周（0〜4）。0〜1=奥の辺（左→右）/ 1〜2=右 / 2〜3=手前 / 3〜4=左
function onEdge(s) {
  const side = ((Math.floor(s) % 4) + 4) % 4;
  const f = (s - Math.floor(s)) * 2 * EDGE - EDGE;
  return [[f, -EDGE], [EDGE, f], [-f, EDGE], [-EDGE, -f]][side];
}
/**
 * 前の人の席から、次の人の色の光が盤の縁を両回りで走り、次の人の席で合わさって立ちのぼる。
 * plane(u, v): 盤の上の点（中心が0・1マス=1）を画面へ映す関数 / from, to: 席の辺（0=奥 1=右 2=手前 3=左。from は無ければ向かい）
 */
export function playTurnRun({ plane, from, to, color, cell, track }) {
  if (!(cell > 4)) return;
  const o = plane(0, 0);
  const corners = [[-EDGE, -EDGE], [EDGE, -EDGE], [EDGE, EDGE], [-EDGE, EDGE]].map(([u, v]) => plane(u, v));
  const side = Math.max(...corners.map((c) => Math.abs(c.x - o.x))) / cell + 1.2;
  const up = (o.y - Math.min(...corners.map((c) => c.y))) / cell + 2.4;
  const down = (Math.max(...corners.map((c) => c.y)) - o.y) / cell + 1.2;
  const at = (s) => { const p = plane(...onEdge(s)); return [(p.x - o.x) / cell, (p.y - o.y) / cell]; };
  const goal = to + 0.5;
  const start = (from ?? to + 2) + 0.5;
  const cw = (goal - start + 4) % 4 || 2;
  const runs = [cw, cw - 4];
  const reach = 640; // ここで席に着く
  const line = (ctx, points, alphaOf, wide) => {
    for (const [style, width, alpha] of [[color, 0.5, 0.14], [color, 0.17, 0.6], ["#ffffff", 0.055, 0.95]]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width * wide;
      for (let i = 1; i < points.length; i++) {
        ctx.globalAlpha = alpha * alphaOf(i / (points.length - 1));
        ctx.beginPath();
        ctx.moveTo(...points[i - 1]);
        ctx.lineTo(...points[i]);
        ctx.stroke();
      }
    }
  };
  const rays = Array.from({ length: 9 }, (_, i) => ({ f: 0.12 + (0.76 * i) / 8, h: rnd(0.7, 1.7), wait: Math.abs(i - 4) * 22 + rnd(0, 30) }));
  stage({ x: o.x, y: o.y, cell, squash: 1, box: [side, up, down], life: TURN_RUN_MS, track, sharp: 0.7 }, (ctx, ms, _, upright) => {
    upright();
    ctx.globalCompositeOperation = "lighter";
    const go = smooth(ms / reach);
    const gone = clamp01((ms - reach) / 220);
    if (gone < 1) {
      for (const d of runs) {
        const head = start + d * go;
        const tail = Math.min(Math.abs(d) * go, 0.35 + Math.abs(d) * 0.3) * (1 - gone);
        const n = 18;
        line(ctx, Array.from({ length: n + 1 }, (_, i) => at(head - Math.sign(d) * tail * (1 - i / n))), (q) => q * q * (1 - gone), 1);
        ctx.globalAlpha = 1 - gone;
        put(ctx, glow(color), ...at(head), 0.95);
      }
    }
    const lit = ms - reach * 0.93;
    if (lit > 0) {
      const fade = clamp01(1 - (lit - 120) / 420) ** 1.3;
      const open = 0.5 * easeOut(lit / 200);
      const n = 12;
      line(ctx, Array.from({ length: n + 1 }, (_, i) => at(goal - open + (2 * open * i) / n)), (q) => (1 - Math.abs(q * 2 - 1) ** 3) * fade, 1.3);
      for (const r of rays) {
        const q = clamp01((lit - r.wait) / 420);
        if (q <= 0 || q >= 1) continue;
        const [px, py] = at(to + r.f);
        const h = r.h * easeOut(q);
        ctx.globalAlpha = (1 - q) * 0.75;
        put(ctx, glow(color), px, py - h * 0.45, 0.34 * (1 - q * 0.5), h * 1.5);
      }
    }
  });
}

// ---- 駒の着地 ----
/** 石畳が一瞬沈み、砂ぼこりと小石が低く広がる。quick: 続けて動いている時の軽い版 */
export function playFootfall({ x, y, cell, squash = 0.74, color, quick = false, track }) {
  if (!(cell > 4)) return;
  const life = quick ? 400 : 620;
  const any = () => rnd(0, TAU);
  const dust = makeSmoke(quick ? 7 : 15, (i) => (TAU * i) / (quick ? 7 : 15) + rnd(-0.2, 0.2), [0.35, 0.95], [0.42, 0.8], quick ? 0.4 : 0.62, [300, life - 60], () => "#8b8d96");
  const stones = quick ? [] : makeStones(11, any, [1.1, 3.4], [1.1, 3], [0.018, 0.045]);
  const sparks = makeSparks(quick ? 5 : 12, any, [1.5, 5], [0.5, 2.4], [0.15, 0.4], () => color);
  const cracks = quick ? [] : Array.from({ length: 7 }, (_, i) => ({ lines: makeCrack((TAU * i) / 7 + rnd(-0.3, 0.3), rnd(0.25, 0.6)), color }));
  stage({ x, y, cell, squash, box: [1.9, 1.5, 1.5], life, track }, (ctx, ms, onBoard, upright) => {
    onBoard();
    // 沈み込み: 奥の縁に影、手前の縁に光（1マスぶんの石が下がって見える）
    const sink = ms < 55 ? ms / 55 : 1 - smooth((ms - 90) / 230);
    if (sink > 0.01) {
      ctx.globalAlpha = sink * 0.55;
      put(ctx, shade(), 0, 0, 1.5);
      for (const [style, dy, a] of [["#050507", 0.03, 0.5], ["#eef1ff", -0.02, 0.2]]) {
        ctx.globalAlpha = sink * a;
        ctx.strokeStyle = style;
        ctx.lineWidth = 0.045;
        ctx.strokeRect(-0.5, -0.5 + dy, 1, 1);
      }
    }
    if (cracks.length) drawCracks(ctx, cracks, ms, life, 0.032, 60);
    drawRing(ctx, ms / (life * 0.72), 0.42 + 0.85 * easeOut(ms / (life * 0.72)), color, quick ? 0.03 : 0.05, 0.85);
    upright();
    const flash = clamp01(1 - ms / 120);
    if (flash > 0) {
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = flash * (quick ? 0.18 : 0.3);
      put(ctx, glow(color), 0, 0, 1.7, 1.7 * squash);
    }
    drawSmoke(ctx, dust, ms, squash);
    if (stones.length) drawStones(ctx, stones, ms / 1000, squash, clamp01((life - ms) / 200));
    drawSparks(ctx, sparks, ms / 1000, squash);
  });
}

// ---- 山札の作り直し ----
/** 捨て札が舞い上がり、渦を巻いて裏を向き、山札へ吸い込まれる。img: 札の裏 / face: 捨て場の一番上の絵（全員に見えていた札） */
export function playRefillWhirl({ from, to, cell, squash = 0.74, img, face, count = 14, ms: life, color = "#f6d98a" }) {
  if (!(cell > 4) || !img) return;
  const x = (from.x + to.x) / 2;
  const y = (from.y + to.y) / 2;
  const a = { x: (from.x - x) / cell, y: (from.y - y) / cell };
  const b = { x: (to.x - x) / cell, y: (to.y - y) / cell };
  const n = Math.max(6, Math.min(18, count));
  const step = (life * 0.3) / n;
  const each = life * 0.68;
  const cards = Array.from({ length: n }, (_, i) => ({ wait: i * step, turn: rnd(-0.5, 0.5), phase: i * 1.1, r: rnd(1.3, 1.9) }));
  stage({ x, y, cell, squash, box: [Math.abs(a.x) + 2.6, Math.abs(a.y) + 3.2, Math.abs(a.y) + 2.2], life: life + 260, sharp: 0.8 }, (ctx, ms, _, upright) => {
    upright();
    const base = ctx.getTransform();
    const storm = Math.sin(Math.PI * clamp01(ms / life));
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = storm * 0.4;
    put(ctx, glow(color), 0, -0.9, 4.2, 2.6);
    const flying = cards.map((c, i) => {
      const q = clamp01((ms - c.wait) / each);
      const e = smooth(q);
      const swirl = Math.sin(Math.PI * q);
      const ang = c.phase + q * TAU * 1.2;
      return { c, i, q, x: a.x + (b.x - a.x) * e + Math.cos(ang) * swirl * c.r, y: a.y + (b.y - a.y) * e + Math.sin(ang) * swirl * c.r * 0.5 - swirl * 1.35, ang };
    }).filter((f) => f.q > 0 && f.q < 1).sort((p, q) => p.y - q.y);
    for (const f of flying) {
      const flip = Math.cos(Math.PI * clamp01(f.q * 2.2)); // 表 → 裏
      const top = f.i === n - 1 && flip > 0 && face ? face : img;
      ctx.globalCompositeOperation = "source-over";
      ctx.setTransform(base.translate(f.x, f.y).scale(1, squash).rotate((f.c.turn * Math.sin(Math.PI * f.q) + (f.ang - f.c.phase) * (f.q < 1 ? 0.18 * Math.sin(Math.PI * f.q) : 0)) * 57.3).scale(Math.max(0.08, Math.abs(flip)), 1));
      ctx.globalAlpha = Math.min(1, f.q * 8);
      ctx.drawImage(top, -0.43, -0.43, 0.86, 0.86);
      ctx.strokeStyle = "rgba(8,8,12,0.7)";
      ctx.lineWidth = 0.02;
      ctx.strokeRect(-0.43, -0.43, 0.86, 0.86);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = (1 - Math.abs(flip)) * 0.7;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-0.43, -0.43, 0.86, 0.86);
    }
    ctx.setTransform(base);
    const hit = (ms - life * 0.94) / (life * 0.06 + 260);
    if (hit > 0) {
      ctx.setTransform(base.translate(b.x, b.y).scale(1, squash));
      drawRing(ctx, hit, 0.5 + 1.1 * easeOut(hit), color, 0.07, 0.9);
      ctx.globalAlpha = (1 - hit) ** 2 * 0.8;
      put(ctx, glow(color), 0, 0, 2);
    }
  });
}
