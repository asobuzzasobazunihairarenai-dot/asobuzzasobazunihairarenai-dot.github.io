// 節目の見せ場（続き1185）: 7色勝利の柱・覚醒と激昂のカットイン・対戦紹介の衝突・負けた人の駒が石になる。
// 部品は card-impact.js、紋章は effect-fx.js（キューブに刻まれた原画）のものを使う。
// 🔴 勝利でも「世界に色が戻った」とは見せない。七色は勝者のキューブへ吸い込まれるだけ（ユーザー確定）。
import {
  stage, put, glow, link, rnd, clamp01, TAU, sprite, makeSparks, drawSparks, makeSmoke, drawSmoke, makeStones, drawStones,
  drawRing, makeCrack, drawCracks,
} from "./card-impact.js";
import { crestMark } from "./effect-fx.js";

const easeOut = (t) => 1 - (1 - clamp01(t)) ** 3;
const easeIn = (t) => clamp01(t) ** 3;
const smooth = (t) => { const u = clamp01(t); return u * u * (3 - 2 * u); };

// 縦に立つ光の柱（芯は白・ふちは色。上へ行くほど薄い）
const beam = (color) =>
  sprite(`beam${color}`, 256, (g, n) => {
    for (const [style, w, a] of [[color, 0.5, 0.35], [color, 0.24, 0.8], ["#ffffff", 0.09, 1]]) {
      const across = g.createLinearGradient(n * (0.5 - w), 0, n * (0.5 + w), 0);
      across.addColorStop(0, "rgba(0,0,0,0)");
      across.addColorStop(0.5, style);
      across.addColorStop(1, "rgba(0,0,0,0)");
      g.globalAlpha = a;
      g.fillStyle = across;
      g.fillRect(0, 0, n, n);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = "destination-in";
    const up = g.createLinearGradient(0, 0, 0, n);
    for (const [at, a] of [[0, 0], [0.45, 0.55], [0.9, 1], [1, 0.75]]) up.addColorStop(at, `rgba(0,0,0,${a})`);
    g.fillStyle = up;
    g.fillRect(0, 0, n, n);
  });

/**
 * 7色勝利: ロックした7枚を縛る鎖が、色が灯るたびに灼けていき、そろった瞬間に一斉にはじけて7本の柱になる。
 * 柱は紋章を先頭に、弧を描いてキューブへ吸い込まれる。段の進め方は victory-celebration.js が決めるので、
 * light(i) → burst() → gather(ms) → stop() の順に呼んでもらう（途中で飛ばされても、順番どおりなら壊れない）。
 * slots()・cube はどちらも host の中の座標。
 */
export function createSevenPillars({ host, slots, cube, cell, squash = 0.74, names, colors, amount = 1, view }) {
  const rel = () => slots().map((p) => ({ x: (p.x - cube.x) / cell, y: (p.y - cube.y) / cell }));
  let at = rel();
  if (!(cell > 6) || at.length !== names.length) return null;
  const xs = at.map((p) => p.x), ys = at.map((p) => p.y);
  const sky = -cube.y / cell; // 画面の上端
  // 縦に並ぶ席の柱は短く。奥の席は、紋章が画面の上に切れない高さまで
  const tall = Math.max(1.5, Math.min(Math.max(...ys) - Math.min(...ys) > Math.max(...xs) - Math.min(...xs) ? 2.4 : 4.4, Math.min(...ys) - sky));
  // 画面の外まで canvas を作らない
  const side = Math.min(Math.max(...xs.map(Math.abs)) + 1.4, Math.max(cube.x, view.w - cube.x) / cell);
  const up = Math.min(Math.max(1.8, -Math.min(...ys) + tall + 0.7), cube.y / cell);
  const down = Math.min(Math.max(1.8, Math.max(...ys) + 1), (view.h - cube.y) / cell);
  const S = { lit: names.map(() => 0), burst: 0, gather: 0, gatherMs: 900, stopped: false };
  const motes = Array.from({ length: Math.round(70 * amount) }, (_, i) => ({ i: i % names.length, u: rnd(0, 1), off: rnd(-0.22, 0.22), s: rnd(0.03, 0.09), v: rnd(0.35, 0.9), ph: rnd(0, TAU) }));
  const shards = names.map(() => Array.from({ length: 12 }, () => ({ a: rnd(0, TAU), v: rnd(1.4, 4.6), up: rnd(1.5, 6.5), spin: rnd(-14, 14), e: Math.random() < 0.5 ? 0 : 1 })));
  const sparks = names.map((_, k) => makeSparks(14, () => rnd(0, TAU), [2, 6], [2, 7], [0.25, 0.6], (i) => (i % 3 ? colors[k] : "#ffffff")));
  let count = 0;
  let canvas = null;
  // 柱の根元 → てっぺん → 弧 → キューブ。u=0〜1
  const path = (i, u) => {
    const b = at[i], top = b.y - tall * 0.8;
    if (u < 0.35) return [b.x, b.y + (top - b.y) * (u / 0.35)];
    const t = (u - 0.35) / 0.65, r = 1 - t;
    const bend = (i - 3) * 0.16;
    const c1 = [b.x + bend, Math.max(sky + 0.3, top - tall * 0.45)], c2 = [bend * 7, Math.max(sky + 0.3, Math.min(-1.6, top * 0.4 - 1))];
    const x = r ** 3 * b.x + 3 * r * r * t * c1[0] + 3 * r * t * t * c2[0];
    const y = r ** 3 * top + 3 * r * r * t * c1[1] + 3 * r * t * t * c2[1];
    const swirl = Math.sin(t * Math.PI) * 0.2, a = t * 7 + i;
    return [x + Math.cos(a) * swirl, y + Math.sin(a) * swirl * 0.6];
  };
  stage({ x: cube.x, y: cube.y, cell, squash, box: [side, up, down], life: 30000, host }, (ctx, ms, onBoard, upright) => {
    if (!canvas) canvas = ctx.canvas;
    if (++count % 10 === 0 && !S.gather) { const p = rel(); if (p.length === names.length) at = p; }
    upright();
    const now = performance.now();
    const b = S.burst ? now - S.burst : -1;
    const g = S.gather ? (now - S.gather) / S.gatherMs : 0;
    const chainIn = clamp01(ms / 260);
    // 鎖: 1枚ずつXに掛かっている。灯った色から灼ける
    if (b < 620) {
      at.forEach((p, i) => {
        const hot = S.lit[i] ? clamp01((now - S.lit[i]) / 200) : 0;
        if (b < 0) {
          const shake = hot * 0.012 * Math.sin(now / 17 + i);
          for (const lean of [Math.PI / 4, -Math.PI / 4]) {
            for (let k = -3; k <= 3; k++) {
              ctx.save();
              ctx.translate(p.x + shake, p.y);
              ctx.scale(1, squash);
              ctx.rotate(lean);
              ctx.translate(k * 0.155, 0);
              ctx.globalCompositeOperation = "source-over";
              ctx.globalAlpha = chainIn;
              put(ctx, link(k & 1), 0, 0, 0.27);
              if (hot > 0) {
                ctx.globalCompositeOperation = "lighter";
                ctx.globalAlpha = hot;
                put(ctx, link(k & 1, colors[i]), 0, 0, 0.27);
              }
              ctx.restore();
            }
          }
        } else {
          const sec = b / 1000;
          for (const c of thinOut(shards[i], amount)) {
            const d = c.v * sec * 0.75;
            ctx.save();
            ctx.translate(p.x + Math.cos(c.a) * d, p.y + Math.sin(c.a) * d * squash - c.up * sec + 9 * sec * sec);
            ctx.rotate(c.spin * sec + c.a);
            ctx.globalCompositeOperation = "source-over";
            ctx.globalAlpha = clamp01(1.5 - b / 420);
            put(ctx, link(c.e), 0, 0, 0.26);
            ctx.globalCompositeOperation = "lighter";
            ctx.globalAlpha *= clamp01(1 - b / 380);
            put(ctx, link(c.e, colors[i]), 0, 0, 0.26);
            ctx.restore();
          }
        }
        if (hot > 0 && b < 0) { // 灯った印の、低い光
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = 0.5 * hot;
          put(ctx, beam(colors[i]), p.x, p.y - 0.4, 0.5, 0.95);
        }
      });
    }
    if (b < 0) return;
    const rise = easeOut(b / 330);
    const flash = clamp01(1 - b / 300);
    at.forEach((p, i) => {
      const color = colors[i];
      const sec = b / 1000;
      ctx.save();
      ctx.translate(p.x, p.y);
      if (sec < 0.7) drawSparks(ctx, sparks[i], sec, squash);
      ctx.save();
      ctx.scale(1, squash);
      drawRing(ctx, b / 520, 0.4 + 1.3 * easeOut(b / 520), color, 0.05, 0.8);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = (0.35 + 0.65 * flash) * (1 - clamp01(g * 2.4));
      put(ctx, glow(color), 0, 0, 1.5 + flash);
      ctx.restore();
      ctx.restore();
      const swirlIn = clamp01(g * 1.25 - i * 0.03);
      const head = 0.35 * rise + 0.65 * smooth(swirlIn / 0.8);
      const tail = smooth((swirlIn - 0.18) / 0.82);
      ctx.globalCompositeOperation = "lighter";
      if (g <= 0) {
        const h = tall * rise, sway = 1 + 0.07 * Math.sin(now / 90 + i * 2);
        ctx.globalAlpha = 0.92;
        put(ctx, beam(color), p.x, p.y - h / 2 + 0.06, (1.15 + 0.6 * flash) * sway, h);
      } else if (tail < 1) {
        // 柱の光が、尾を引いてキューブへ
        const n = 22;
        const pts = Array.from({ length: n + 1 }, (_, k) => path(i, tail + (head - tail) * (k / n)));
        ctx.lineCap = "butt"; // 丸い端だと、つなぎ目が重なって点々に見える
        for (const [style, w, a] of [[color, 0.4, 0.22], [color, 0.2, 0.75], ["#ffffff", 0.07, 0.95]]) {
          ctx.strokeStyle = style;
          for (let k = 0; k < n; k++) {
            const q = (k + 1) / n;
            ctx.globalAlpha = a * (0.25 + 0.75 * q);
            ctx.lineWidth = w * (0.25 + 0.75 * Math.sin(Math.min(1, q * 1.1) * 1.9));
            ctx.beginPath();
            ctx.moveTo(...pts[k]);
            ctx.lineTo(...pts[k + 1]);
            ctx.stroke();
          }
        }
        ctx.lineCap = "round";
      }
      // 紋章: 柱の中ほどに浮かび、先頭になって飛ぶ
      const pop = clamp01((b - 130 - i * 28) / 200);
      const mark = pop > 0 && head < 0.995 ? crestMark(names[i], color) : null;
      if (mark) {
        const [x, y] = g > 0 ? path(i, Math.max(0.24, head)) : [p.x, Math.max(sky + 0.5, p.y - tall * 0.8 * (0.24 / 0.35) + 0.05 * Math.sin(now / 260 + i))];
        const near = clamp01((head - 0.7) / 0.3);
        const s = (0.78 + 0.5 * (1 - easeOut(pop))) * (1 - 0.6 * near);
        ctx.globalAlpha = pop * 0.6;
        put(ctx, glow(color), x, y, s * 1.7);
        ctx.globalAlpha = pop;
        put(ctx, mark, x, y, s);
        put(ctx, crestMark(names[i], "#ffffff"), x, y, s * 0.98);
      }
    });
    // 柱の中を昇る粒
    if (g < 0.5) {
      for (const m of motes) {
        const p = at[m.i], u = (m.u + (b / 1000) * m.v) % 1;
        ctx.globalAlpha = Math.sin(u * Math.PI) * rise * (1 - g * 2) * 0.9;
        put(ctx, glow(m.s > 0.06 ? colors[m.i] : "#ffffff"), p.x + m.off * (1 - u * 0.5) + Math.sin(m.ph + u * 6) * 0.04, p.y - tall * u, m.s * 2.4);
      }
    }
    // キューブ: 1色着くたびに輪が立ち、光が濃くなる
    if (g > 0.3) {
      const out = clamp01((1.5 - g) / 0.4);
      const got = clamp01((g - 0.5) / 0.5);
      ctx.save();
      ctx.scale(1, squash);
      names.forEach((_, i) => { const q = (g - (0.8 + i * 0.03) / 1.25) / 0.34; drawRing(ctx, q, 0.35 + 1.5 * easeOut(q), colors[i], 0.04, 0.9); });
      ctx.restore();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.65 * got * out;
      put(ctx, glow("#ffffff"), 0, 0, 0.9 + got * 0.7);
      names.forEach((_, i) => { const a = now / 260 + (i * TAU) / 7; ctx.globalAlpha = 0.6 * got * out; put(ctx, glow(colors[i]), Math.cos(a) * 0.42, Math.sin(a) * 0.42 * squash, 0.9); });
      if (g >= 1.5) S.stopped = true;
    }
    if (S.stopped) canvas.remove(); // 次のコマで stage が絵のメモリを返す
  });
  return {
    light(i) { S.lit[i] ||= performance.now(); },
    burst() { S.burst ||= performance.now(); },
    gather(ms) { S.burst ||= performance.now() - 400; S.gather ||= performance.now(); S.gatherMs = Math.max(200, ms); },
    stop() { S.stopped = true; canvas?.remove(); },
  };
}
const thinOut = (list, amount) => (amount >= 0.95 ? list : list.slice(0, Math.ceil(list.length * amount)));

/**
 * 覚醒・激昂: 斜めの帯が画面を横切り、目覚めた顔が一瞬だけ大きく映る。img はもう読めている絵（無ければ emoji）。
 * rage: 激昂（2度目の変化）。揺れと残像が付く。
 */
export const FACE_CUT_MS = 980;
export function playFaceCut({ x, y, width, band, color, img = null, emoji = "", rage = false, flip = false }) {
  const half = width / band / 2 + 0.1;
  const lines = Array.from({ length: 54 }, () => ({ y: rnd(-0.5, 0.5), v: rnd(3.5, 11), len: rnd(0.5, 2.6), w: rnd(0.004, 0.022), at: rnd(0, half * 2 + 3), white: Math.random() < 0.3 }));
  const dir = flip ? -1 : 1;
  return stage({ x, y, cell: band, squash: 1, box: [half, 0.82, 0.82], life: FACE_CUT_MS, z: 9998 }, (ctx, ms, _b, upright) => {
    upright();
    const open = easeOut(ms / 130) * (1 - easeIn((ms - 760) / 210));
    if (open <= 0.003) return;
    const h = 0.5 * open, lean = 0.055;
    const edge = (px, s) => -px * lean * dir + s * h;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-half, edge(-half, -1));
    ctx.lineTo(half, edge(half, -1));
    ctx.lineTo(half, edge(half, 1));
    ctx.lineTo(-half, edge(-half, 1));
    ctx.clip();
    ctx.fillStyle = "#06060b";
    ctx.fillRect(-half, -1, half * 2, 2);
    ctx.globalCompositeOperation = "lighter";
    for (const l of lines) {
      const px = half + 1 - ((l.at + (ms / 1000) * l.v) % (half * 2 + 3));
      ctx.globalAlpha = l.white ? 0.5 : 0.75;
      ctx.fillStyle = l.white ? "#ffffff" : color;
      ctx.fillRect(px * dir - (dir < 0 ? l.len : 0), l.y - px * dir * lean * dir, l.len, l.w);
    }
    // 顔: 速く入って、ゆっくり流れ、速く抜ける
    const go = (1 - easeOut(ms / 210)) * 3.4 - (ms / 1000) * 0.22 - easeIn((ms - 740) / 240) * 3.4;
    const quake = rage ? Math.sin(ms / 13) * 0.018 * clamp01(1 - ms / 520) : 0;
    const face = (dx, alpha, op) => {
      ctx.globalCompositeOperation = op;
      ctx.globalAlpha = alpha;
      const fx = (go + dx) * dir, s = rage ? 2.35 : 2.1;
      if (img) put(ctx, img, fx, 0.1 * s + quake, s);
      else { ctx.font = "0.86px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(emoji, fx, quake); }
    };
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = rage ? 0.75 : 0.5;
    put(ctx, glow(color), go * dir, 0, half * 2.2, 2.3); // 光は顔の後ろに付いて動く
    if (rage) { face(0.3, 0.22, "lighter"); face(-0.3, 0.22, "lighter"); }
    face(0, 1, "source-over");
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = clamp01(1 - ms / 190);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(-half, -1, half * 2, 2);
    ctx.restore();
    ctx.globalCompositeOperation = "lighter";
    for (const s of [-1, 1]) {
      for (const [style, w, a] of [[color, 0.06, 0.5], ["#ffffff", 0.014, 1]]) {
        ctx.globalAlpha = a;
        ctx.strokeStyle = style;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(-half, edge(-half, s));
        ctx.lineTo(half, edge(half, s));
        ctx.stroke();
      }
    }
  });
}

/** 対戦紹介: パネルどうしがぶつかった瞬間の火花（境目1本ぶん）。lean は境目の傾き（上端と下端の横のずれ・px） */
export function playVersusClash({ host, x, h, lean, colors, big = true }) {
  const cell = h / 2;
  const sparks = [];
  for (let k = 0; k < (big ? 9 : 6); k++) {
    const v = rnd(-0.92, 0.92);
    for (const side of [0, Math.PI]) sparks.push({ v, list: makeSparks(big ? 9 : 6, () => side + rnd(-0.9, 0.9), [1.2, big ? 5 : 3], [0.4, 3], [0.2, 0.65], (i) => (i % 2 ? "#ffffff" : colors[side ? 0 : 1])) });
  }
  stage({ x, y: h / 2, cell, squash: 1, box: [big ? 1.1 : 0.55, 1, 1], life: 1500, sharp: 0.7, host, z: 5 }, (ctx, ms, _b, upright) => {
    upright();
    const at = (v) => (-v * lean) / 2 / cell;
    const hit = clamp01(1 - ms / 260);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = hit;
    put(ctx, glow(colors[0]), -0.12, 0, 1.6, 3);
    put(ctx, glow(colors[1]), 0.12, 0, 1.6, 3);
    put(ctx, glow("#ffffff"), 0, 0, 0.9, 2.8);
    const hum = 0.55 + 0.45 * Math.abs(Math.sin(ms / 70)) * clamp01(1.4 - ms / 900);
    for (const [style, w, a] of [[colors[0], 0.05, 0.4], [colors[1], 0.05, 0.4], ["#ffffff", 0.012 + 0.03 * hit, 1]]) {
      ctx.globalAlpha = a * hum * clamp01((1500 - ms) / 400);
      ctx.strokeStyle = style;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(at(-1), -1);
      ctx.lineTo(at(1), 1);
      ctx.stroke();
    }
    for (const s of sparks) {
      ctx.save();
      ctx.translate(at(s.v), s.v);
      ctx.scale(0.42, 0.42);
      drawSparks(ctx, s.list, ms / 1000, 1);
      ctx.restore();
    }
  });
}

/** 負けた人の駒: 色の光が抜けて昇り、ひびが入り、細かい砂が落ちる（駒そのものを灰色にするのは呼ぶ側） */
export function playPetrify({ x, y, cell, squash = 0.74, color, track }) {
  if (!(cell > 4)) return;
  const wisps = Array.from({ length: 22 }, () => ({ x: rnd(-0.3, 0.3), wait: rnd(0, 380), life: rnd(500, 900), up: rnd(0.7, 1.9), s: rnd(0.05, 0.13), ph: rnd(0, TAU) }));
  const dust = makeSmoke(9, () => rnd(0, TAU), [0.3, 0.7], [0.5, 0.95], [0.22, 0.4], [600, 1000], () => null);
  const bits = makeStones(9, () => rnd(0, TAU), [0.3, 1.1], [0.2, 0.9], [0.018, 0.04]);
  const cracks = Array.from({ length: 5 }, (_, i) => ({ color: "#c9d0df", lines: makeCrack((TAU * i) / 5 + rnd(-0.4, 0.4), rnd(0.3, 0.6)) }));
  stage({ x, y, cell, squash, box: [1.5, 2.6, 1.3], life: 1450, track, z: 10460 }, (ctx, ms, onBoard, upright) => {
    onBoard();
    if (ms > 260) drawCracks(ctx, cracks, ms - 260, 1150, 0.026, 260);
    upright();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = clamp01(1 - ms / 520) * 0.8;
    put(ctx, glow(color), 0, -0.15, 1.7);
    for (const w of wisps) {
      const q = (ms - w.wait) / w.life;
      if (q <= 0 || q >= 1) continue;
      ctx.globalAlpha = Math.sin(q * Math.PI) * 0.9;
      put(ctx, glow(q < 0.45 ? color : "#c9d0df"), w.x + Math.sin(w.ph + q * 4) * 0.12, -0.3 - w.up * easeOut(q), w.s * 2.4);
    }
    if (ms > 330) {
      drawSmoke(ctx, dust, ms - 330, squash);
      drawStones(ctx, bits, (ms - 330) / 1000, squash, clamp01((1450 - ms) / 350));
    }
  });
}
