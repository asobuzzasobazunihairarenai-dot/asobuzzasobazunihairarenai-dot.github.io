// 攻防の見せ場（続き1182）: 防ぐ・割り込む・最後のロックの間・ロックを奪う・手札を奪う
// ------------------------------------------------------------------------------------
// 部品（1枚の canvas を出して必ず片づける stage、火花・石・煙・鎖）は card-impact.js のものを使う。
// 座標はすべてステージ座標、長さの単位はマスの幅＝1.0。長さは、置き換える前の演出から延ばしていない。
// 🔴 奪われた**手札**の中身は絶対に出さない（裏の絵だけ）。ロックの札は全員に見えているので出してよい。
import {
  stage, put, glow, smoke, shade, link, plate, crest, loadCrest, drawChains, drawCracks, drawSparks, drawStones, drawSmoke, drawRing, drawBolts,
  makeCrack, makeStones, makeSparks, makeSmoke, taper, thin, shakeBoard, rnd, clamp01, TAU,
} from "./card-impact.js";

const easeOut = (t) => 1 - (1 - clamp01(t)) ** 3;
const easeIn = (t) => clamp01(t) ** 3;
const smooth = (t) => { const u = clamp01(t); return u * u * (3 - 2 * u); };

// ---- 1. 防いだ！ ----
export const SHIELD_HIT_MS = 190;
// 球面に貼った六角形のタイル（半径1の円の中）。1回だけ作る。
let dome = null;
function domeTiles() {
  if (dome) return dome;
  const s = 0.155;
  const bulge = (x, y) => {
    const r = Math.hypot(x, y);
    if (r < 1e-6) return [0, 0];
    const k = Math.sin((Math.min(1, r) * Math.PI) / 2) / r;
    return [x * k, y * k];
  };
  dome = [];
  for (let q = -8; q <= 8; q++) {
    for (let r = -8; r <= 8; r++) {
      const cx = s * Math.sqrt(3) * (q + r / 2);
      const cy = s * 1.5 * r;
      const d = Math.hypot(cx, cy);
      if (d > 0.97) continue;
      const pts = Array.from({ length: 6 }, (_, i) => bulge(cx + Math.sin((i * TAU) / 6) * s * 0.93, cy + Math.cos((i * TAU) / 6) * s * 0.93));
      const [x, y] = bulge(cx, cy);
      dome.push({ pts, x, y, d, wait: Math.random(), spin: rnd(-3, 3), far: rnd(0.7, 1.5) });
    }
  }
  return dome;
}
/**
 * 守る人の色の光の盾が突進を受け止め、ひび割れながら弾き返す（900ms）。
 * x, y: 守る人の駒 / color: 守る色 / attack: 攻める色 / dir: 攻める人 → 守る人 の向き（盤の平面の角度）
 */
export function playShieldBlock({ x, y, cell, squash = 0.74, color, attack, dir = Math.PI / 2, track }) {
  if (!(cell > 4)) return;
  const life = 900;
  const R = 1.4;
  const ux = Math.cos(dir), uy = Math.sin(dir) * squash;
  const mid = -0.32;
  const hit = [-ux * R * 0.8, mid - uy * R * 0.8]; // 盾の面で、攻める人の側
  const back = (w) => () => dir + Math.PI + (Math.random() + Math.random() - 1) * w;
  const pick = (i) => (i % 4 === 3 ? "#ffffff" : i % 2 ? color : attack);
  const sparks = [...makeSparks(70, back(1.1), [5, 17], [0.4, 5], [0.22, 0.65], pick), ...makeSparks(26, () => rnd(0, TAU), [2, 8], [1, 5], [0.2, 0.55], pick)];
  const stones = makeStones(16, back(1.3), [2, 6.5], [1.4, 4.6], [0.03, 0.08]);
  const dust = makeSmoke(14, (i) => (TAU * i) / 14, [0.9, 2.1], [0.9, 1.6], 0.6, [380, 660], () => color);
  const floor = Array.from({ length: 10 }, (_, i) => ({ lines: makeCrack((TAU * i) / 10 + rnd(-0.2, 0.2), rnd(0.8, 2)), color }));
  const veins = Array.from({ length: 7 }, (_, i) => makeCrack((TAU * i) / 7 + rnd(-0.3, 0.3), rnd(0.5, 1)).map((line) => line.map(([a, b]) => {
    const r = Math.hypot(a, b) || 1;
    return [(a / r) * Math.max(0, r - 0.5), (b / r) * Math.max(0, r - 0.5)];
  })));
  let shook = false;
  stage({ x, y, cell, squash, box: [4.4, 3.9, 3.6], life, track }, (ctx, ms, onBoard, upright) => {
    const after = ms - SHIELD_HIT_MS;
    if (after >= 0 && !shook) {
      shook = true;
      shakeBoard(cell * 0.17, 300);
    }
    onBoard();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = Math.min(1, ms / 90) * clamp01(1 - (ms - 500) / 380) * 0.7;
    put(ctx, glow(color), 0, 0, 4.6);
    drawRing(ctx, 0.12 + clamp01(ms / life) * 0.8, 1.15, color, 0.07, 1.2);
    if (after >= 0) {
      drawCracks(ctx, floor, after, life - SHIELD_HIT_MS, 0.08, 90);
      for (let k = 0; k < 2; k++) drawRing(ctx, (after - k * 90) / 560, 0.9 + easeOut((after - k * 90) / 560) * 2.9, k ? "#ffffff" : color, 0.14, k ? 0.6 : 1);
    }
    upright();
    if (after >= 0) drawSmoke(ctx, dust, after, squash);
    // 突進の光が盾へ
    if (after < 60) {
      const q = easeIn(ms / SHIELD_HIT_MS);
      const from = [-ux * 4.2, mid - uy * 4.2];
      const hx = from[0] + (hit[0] - from[0]) * q, hy = from[1] + (hit[1] - from[1]) * q;
      const tx = hx - ux * 2.1 * q, ty = hy - uy * 2.1 * q;
      const len = Math.hypot(hx - tx, hy - ty) || 1;
      const nx = -(hy - ty) / len, ny = (hx - tx) / len;
      ctx.globalCompositeOperation = "lighter";
      for (const [w, a, style] of [[0.5, 0.35, attack], [0.26, 0.7, attack], [0.1, 1, "#ffffff"]]) {
        ctx.globalAlpha = a * Math.min(1, ms / 50);
        ctx.fillStyle = style;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(hx + nx * w, hy + ny * w);
        ctx.lineTo(hx - nx * w, hy - ny * w);
        ctx.fill();
      }
      ctx.globalAlpha = 0.9;
      put(ctx, glow(attack), hx, hy, 1.5);
    }
    // 盾。縁ほど明るく、当たった所から波が走り、最後はタイルごと外へ弾ける
    const open = easeOut(ms / 130);
    const burst = clamp01((after - 330) / (life - SHIELD_HIT_MS - 330));
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = open * (1 - burst) * 0.55;
    put(ctx, glow(color), 0, mid, R * 2.7);
    for (const tile of domeTiles()) {
      const px = tile.x * R, py = mid + tile.y * R;
      const far = Math.hypot(px - hit[0], py - hit[1]);
      const wave = after < 0 ? 0 : Math.exp(-(((far - after * 0.0085) / 0.32) ** 2)) * clamp01(1 - after / 520);
      const struck = after < 0 ? 0 : Math.exp(-far * 2.2) * clamp01(1 - after / 420);
      const lit = 0.16 + tile.d ** 3 * 0.62 + wave * 0.9 + struck;
      const out = burst > 0 ? clamp01((burst - tile.wait * 0.25) / 0.75) : 0;
      const alpha = open * lit * (1 - out) ** 1.4;
      if (alpha < 0.02) continue;
      const grow = (0.35 + 0.65 * open) * (1 + out * tile.far);
      const turn = out * tile.spin;
      const c = Math.cos(turn), s = Math.sin(turn);
      ctx.beginPath();
      for (const [ax, ay] of tile.pts) {
        const lx = (ax - tile.x) * R, ly = (ay - tile.y) * R;
        ctx.lineTo(tile.x * R * grow + lx * c - ly * s, mid + tile.y * R * grow + lx * s + ly * c);
      }
      ctx.closePath();
      ctx.globalAlpha = Math.min(1, alpha * 0.5);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.strokeStyle = wave + struck > 0.45 ? "#ffffff" : color;
      ctx.lineWidth = 0.028;
      ctx.stroke();
    }
    if (after < 0) return;
    // 当たった所: 盾のひび・閃光・横に長い光・跳ね返る火花
    ctx.save();
    ctx.translate(hit[0], hit[1]);
    if (burst < 1) {
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "#ffffff";
      ctx.globalAlpha = 0.95 * (1 - burst);
      ctx.beginPath();
      for (const lines of veins) for (const line of lines) taper(ctx, line, clamp01(after / 80), 0.055);
      ctx.fill();
    }
    const flash = clamp01(1 - after / 300);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = flash;
    put(ctx, glow(color), 0, 0, 3.6 * (0.6 + flash * 0.4));
    put(ctx, glow("#ffffff"), 0, 0, 7.5 * flash, 0.42 * flash);
    if (after < 260) {
      ctx.globalAlpha = 1 - after / 260;
      drawBolts(ctx, 4, 0.2, 0.9, 2, pick);
    }
    drawStones(ctx, stones, after / 1000, squash, clamp01(2.2 - (after / 710) * 2.2));
    drawSparks(ctx, sparks, after / 1000, squash);
    ctx.restore();
  });
}

// ---- 2. 割り込み: 時が止まる ----
/**
 * 割り込みの宣言の後ろに敷く。空気の粒が宙で止まり、斜めの一閃が走って、砕けた光の欠片も宙で止まる。
 * host: 宣言の入れ物（全画面） / x, y: 画面の中心（ステージ座標） / slam: カードが叩きつけられる時刻
 */
export function playTimeStop({ host, x, y, w, h, color, slam = 260, life }) {
  const cell = h / 10;
  const side = w / cell / 2 + 0.2;
  const tilt = -0.32;
  const hold = (v, sec) => v * (1 - Math.exp(-7.5 * sec)) / 7.5; // 一気に飛んで、宙で止まる
  const motes = Array.from({ length: 90 }, () => ({ x: rnd(-side, side), y: rnd(-5, 5), s: rnd(0.02, 0.07), a: rnd(0.25, 0.8), push: rnd(4, 14) }));
  const glass = Array.from({ length: 58 }, () => {
    const a = rnd(0, TAU);
    return { a, r: rnd(0.9, 1.5), v: rnd(9, 44), s: rnd(0.09, 0.4), turn: rnd(0, TAU), spin: rnd(-16, 16), g: rnd(0, 1), shape: [0, 1, 2].map((i) => (i * TAU) / 3 + rnd(-0.6, 0.6)) };
  });
  const lines = Array.from({ length: 46 }, () => ({ a: rnd(0, TAU), r: rnd(3.8, 5.6), l: rnd(2, 6), w: rnd(0.03, 0.13) }));
  stage({ x, y, cell, squash: 1, box: [side, 5.05, 5.05], life, sharp: 0.55, host }, (ctx, ms, onBoard, upright) => {
    upright();
    const out = clamp01((life - ms) / 320);
    const after = (ms - slam) / 1000;
    const kick = after > 0 ? Math.exp(-after * 6) : 0;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#dfe3ea";
    for (const m of thin(motes)) {
      const d = Math.hypot(m.x, m.y) || 1;
      const go = after > 0 ? hold(m.push, after) : 0;
      ctx.globalAlpha = m.a * out * Math.min(1, ms / 90);
      ctx.beginPath();
      ctx.arc(m.x + (m.x / d) * go, m.y + (m.y / d) * go, m.s, 0, TAU);
      ctx.fill();
    }
    ctx.save();
    ctx.rotate(tilt);
    // 一閃。左から右へ走り抜け、細く残る
    const run = clamp01((ms - 30) / 150);
    if (run > 0) {
      const thick = ms < slam ? 0.1 : 0.1 + kick * 0.5;
      const reach = side * 1.25;
      const x1 = -reach + run * reach * 2;
      ctx.globalCompositeOperation = "lighter";
      for (const [k, a, style] of [[7, 0.28, color], [2.6, 0.7, color], [0.8, 1, "#ffffff"]]) {
        ctx.globalAlpha = a * out * (ms < slam ? 1 : 0.35 + kick * 0.65);
        ctx.fillStyle = style;
        ctx.beginPath();
        ctx.moveTo(-reach, 0);
        ctx.quadraticCurveTo((x1 - reach) / 2, -thick * k, x1, 0);
        ctx.quadraticCurveTo((x1 - reach) / 2, thick * k, -reach, 0);
        ctx.fill();
      }
      if (run < 1) {
        ctx.globalAlpha = 1;
        put(ctx, glow(color), x1, 0, 3.4);
      }
    }
    ctx.restore();
    if (after <= 0) return;
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = kick;
    put(ctx, glow(color), 0, 0, 15);
    ctx.globalAlpha = 0.34 * out;
    put(ctx, glow(color), 0, 0, 8.5);
    ctx.fillStyle = "#ffffff";
    for (const l of lines) { // 集中線
      const c = Math.cos(l.a), s = Math.sin(l.a);
      ctx.globalAlpha = kick * 0.8 + 0.1 * out;
      ctx.beginPath();
      ctx.moveTo(c * l.r, s * l.r);
      ctx.lineTo(c * (l.r + l.l) - s * l.w, s * (l.r + l.l) + c * l.w);
      ctx.lineTo(c * (l.r + l.l) + s * l.w, s * (l.r + l.l) - c * l.w);
      ctx.fill();
    }
    for (const p of thin(glass)) {
      const d = p.r + hold(p.v, after);
      const turn = p.turn + hold(p.spin, after);
      const px = Math.cos(p.a) * d, py = Math.sin(p.a) * d;
      ctx.beginPath();
      for (const a of p.shape) ctx.lineTo(px + Math.cos(a + turn) * p.s, py + Math.sin(a + turn) * p.s * 0.8);
      ctx.closePath();
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = out * 0.8;
      ctx.fillStyle = p.g < 0.35 ? color : p.g < 0.7 ? "#8b909c" : "#d8dce4";
      ctx.fill();
      ctx.globalAlpha = out;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 0.02;
      ctx.stroke();
    }
  });
}

// ---- 3. 最後のロックの「間」 ----
export const HUSH_MS = 2300;
/** 7つ目の枠の上で錠前が震え、光が吸い込まれていく。待ちが長くても、動くのはこの間だけ */
export function playFinalLockHush({ x, y, cell, squash = 0.74, colors, track }) {
  if (!(cell > 4) || !colors?.length) return;
  loadCrest();
  const pick = (i) => colors[i % colors.length];
  const bits = Array.from({ length: 54 }, (_, i) => ({ a: rnd(0, TAU), r: rnd(1.6, 3.4), at: rnd(0, 0.72), up: rnd(0.2, 1.5), s: rnd(0.02, 0.05), color: pick(i) }));
  stage({ x, y, cell, squash, box: [3.6, 4, 2.7], life: HUSH_MS, track }, (ctx, ms, onBoard, upright) => {
    const t = ms / HUSH_MS;
    const inOut = Math.min(1, ms / 220) * clamp01((HUSH_MS - ms) / 420);
    onBoard();
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 0.6 * inOut;
    put(ctx, shade(), 0, 0, 5.4);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.75 * inOut;
    put(ctx, glow(pick(0)), 0, 0, 2.2 + 0.3 * Math.sin(ms / 130));
    for (let k = 0; k < 3; k++) {
      const p = (t * 1.5 - k * 0.42) % 1.4;
      if (p > 0 && p < 1) drawRing(ctx, 0.2 + (1 - p) * 0.6, 0.5 + (1 - p) * 2.6, pick(k), 0.05, 0.8 * Math.min(1, p * 5) * inOut);
    }
    drawChains(ctx, { near: () => 0.42, wave: 0.03 + 0.05 * t, phase: ms / 18, hot: 0.25 + 0.55 * t, colorOf: pick, alpha: inOut });
    upright();
    ctx.globalCompositeOperation = "lighter";
    for (const b of thin(bits)) {
      const q = clamp01((t - b.at) / 0.28);
      if (q <= 0 || q >= 1) continue;
      const r = b.r * (1 - q * q);
      ctx.globalAlpha = Math.min(1, q * 5) * inOut;
      put(ctx, glow(b.color), Math.cos(b.a + q) * r, Math.sin(b.a + q) * r * squash - b.up * (1 - q) - 0.5 * q, b.s * 6);
    }
    // 錠前: 宙に浮き、鼓動のたびに強く震える
    const beat = Math.max(0, Math.sin(ms / 115)) ** 3;
    const jolt = (0.012 + 0.05 * t * t) * (0.4 + beat);
    const lift = -0.62 - 0.12 * Math.sin(ms / 420);
    const size = 1.25 + 0.09 * beat;
    ctx.save();
    ctx.translate(rnd(-1, 1) * jolt, lift + rnd(-1, 1) * jolt);
    ctx.rotate(rnd(-1, 1) * jolt * 1.4);
    ctx.globalAlpha = (0.6 + 0.4 * beat) * inOut;
    put(ctx, glow(pick(0)), 0, 0, 2.3 + beat * 0.9);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = inOut;
    if (crest.naturalWidth) put(ctx, plate(), 0, 0, size);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = (0.25 + 0.75 * t) * (0.5 + 0.5 * beat) * inOut;
    put(ctx, glow("#ffffff"), 0, 0.02, 0.4 + 0.3 * t);
    ctx.restore();
  });
}

// ---- 4. ロックを奪う ----
export const LOCK_SNAP_MS = 230;
/** 鎖が引きちぎられ、錠前が砕ける（900ms）。toward: 奪う人の方向（盤の平面の角度） */
export function playLockBreak({ x, y, cell, squash = 0.74, colors, toward = -Math.PI / 2, track }) {
  if (!(cell > 4) || !colors?.length) return;
  loadCrest();
  const pick = (i) => colors[i % colors.length];
  const forge = (i) => (i % 3 === 2 ? "#ffd9a0" : pick(i));
  const life = 950;
  const any = () => rnd(0, TAU);
  const links = [];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    for (let k = 0; k < 8; k++) {
      const r = 0.42 + k * 0.245;
      const fly = toward + rnd(-1.1, 1.1);
      links.push({ a, r, k, vx: Math.cos(a) * rnd(0.6, 3.4) + Math.cos(fly) * rnd(0.5, 3), vy: (Math.sin(a) * rnd(0.4, 2.4) + Math.sin(fly) * rnd(0.4, 2)) * squash, up: rnd(2.4, 6.6), spin: rnd(-17, 17), grow: rnd(0, 0.5) });
    }
  }
  const cuts = Array.from({ length: 7 }, (_, i) => (i * TAU) / 7 + rnd(-0.25, 0.25));
  const bits = cuts.map((a, i) => {
    const b = i === 6 ? cuts[0] + TAU : cuts[i + 1];
    const m = (a + b) / 2;
    return { a, b, m, v: rnd(1.8, 4.6), up: rnd(2.2, 5.4), spin: rnd(-9, 9) };
  });
  const sparks = [...makeSparks(66, any, [2, 11], [2, 8], [0.25, 0.7], forge), ...makeSparks(24, () => toward + rnd(-0.6, 0.6), [6, 15], [1, 4], [0.25, 0.6], forge)];
  const stones = makeStones(12, any, [1.4, 4.4], [1.4, 4], [0.028, 0.07]);
  const dust = makeSmoke(12, (i) => (TAU * i) / 12, [0.6, 1.6], [0.8, 1.4], 0.55, [380, 640], pick);
  const cracks = Array.from({ length: 10 }, (_, i) => ({ lines: makeCrack((TAU * i) / 10 + rnd(-0.2, 0.2), rnd(0.5, 1.5)), color: pick(i) }));
  let shook = false;
  stage({ x, y, cell, squash, box: [4, 4.6, 3.4], life, track }, (ctx, ms, onBoard, upright) => {
    const after = ms - LOCK_SNAP_MS;
    onBoard();
    if (after < 0) {
      const t = ms / LOCK_SNAP_MS;
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.5 + 0.5 * t;
      put(ctx, glow(pick(0)), 0, 0, 1.8 + t * 1.6);
      ctx.save();
      ctx.translate(Math.cos(toward) * 0.2 * t * t, Math.sin(toward) * 0.2 * t * t); // 奪う人の方へ引っ張られる
      drawChains(ctx, { near: () => 0.38, wave: 0.03 + 0.09 * t, phase: ms / 9, hot: t, colorOf: pick, alpha: Math.min(1, ms / 50) });
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = Math.min(1, ms / 50);
      if (crest.naturalWidth) put(ctx, plate(), rnd(-1, 1) * 0.05 * t, rnd(-1, 1) * 0.05 * t, 1.18);
      ctx.restore();
      return;
    }
    if (!shook) {
      shook = true;
      shakeBoard(cell * 0.14, 280);
    }
    const sec = after / 1000;
    const fade = clamp01((life - ms) / 300);
    drawCracks(ctx, cracks, after, life - LOCK_SNAP_MS, 0.075, 80);
    drawRing(ctx, after / 480, 0.4 + easeOut(after / 480) * 2.5, pick(0), 0.13, 1);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = clamp01(1 - after / 380) ** 2;
    put(ctx, glow(pick(0)), 0, 0, 5.4);
    upright();
    drawSmoke(ctx, dust, after, squash);
    drawStones(ctx, stones, sec, squash, fade);
    const g = 13;
    for (const l of thin(links)) { // ちぎれた輪
      const z = l.up * sec - (g / 2) * sec * sec;
      const px = Math.cos(l.a) * l.r + l.vx * sec, py = Math.sin(l.a) * l.r * squash + l.vy * sec - z;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(l.a + l.spin * sec);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = fade;
      const size = 0.42 * (1 + l.grow * sec * 2);
      put(ctx, link(l.k % 2), 0, 0, size);
      const heat = clamp01(1 - after / 420);
      if (heat > 0.02) {
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = heat;
        put(ctx, link(l.k % 2, pick(l.k)), 0, 0, size);
      }
      ctx.restore();
    }
    if (crest.naturalWidth) {
      for (const b of bits) { // 砕けた錠前（扇形に割れる）
        const z = b.up * sec - (g / 2) * sec * sec;
        ctx.save();
        ctx.translate(Math.cos(b.m) * b.v * sec, Math.sin(b.m) * b.v * sec * squash - z);
        ctx.rotate(b.spin * sec);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(b.a) * 0.8, Math.sin(b.a) * 0.8);
        ctx.lineTo(Math.cos(b.b) * 0.8, Math.sin(b.b) * 0.8);
        ctx.closePath();
        ctx.clip();
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = fade;
        put(ctx, plate(), 0, 0, 1.18);
        ctx.restore();
      }
    }
    drawSparks(ctx, sparks, sec, squash);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = clamp01(1 - after / 200);
    put(ctx, glow("#ffffff"), 0, 0, 6, 0.4);
    put(ctx, glow(pick(0)), 0, -0.1, 2.8);
  });
}

// 2点をつなぐ演出の入れ物。from を原点にする
const spanBox = (dx, dy, pad) => [Math.abs(dx) + pad, Math.max(0, -dy) + pad, Math.max(0, dy) + pad];
/** 奪ったロックの札が、ちぎれた鎖を引きずりながら奪った人の手札へ。img: 札の絵（全員に見えている札） */
export function playLockDrag({ from, to, cell, color, img, ms: life = 720, track }) {
  const dx = (to.x - from.x) / cell, dy = (to.y - from.y) / cell;
  const len = Math.hypot(dx, dy);
  if (!(cell > 4) || len < 0.5) return;
  const nx = -dy / len, ny = dx / len;
  const bend = Math.min(1.6, len * 0.16) * (dx < 0 ? 1 : -1);
  const at = (q) => {
    const k = Math.sin(Math.PI * q) * bend;
    return [dx * q + nx * k, dy * q + ny * k - Math.sin(Math.PI * q) * 0.7];
  };
  stage({ x: from.x, y: from.y, cell, squash: 1, box: spanBox(dx, dy, 2.4), life: life + 160, sharp: 0.7, track }, (ctx, ms, onBoard, upright) => {
    upright();
    const t = clamp01(ms / life);
    const q = t < 0.18 ? 0 : easeIn((t - 0.18) / 0.82) * 0.5 + smooth((t - 0.18) / 0.82) * 0.5;
    const out = clamp01(1 - (ms - life) / 160);
    ctx.globalCompositeOperation = "lighter";
    for (let i = 1; i <= 12; i++) { // 光の尾
      const a = at(Math.max(0, q - 0.3 * (1 - (i - 1) / 12))), b = at(Math.max(0, q - 0.3 * (1 - i / 12)));
      for (const [w, al, style] of [[0.7, 0.28, color], [0.18, 0.85, "#ffffff"]]) {
        ctx.globalAlpha = al * (i / 12) ** 2 * out * Math.min(1, q * 8);
        ctx.strokeStyle = style;
        ctx.lineWidth = w * (i / 12);
        ctx.beginPath();
        ctx.moveTo(...a);
        ctx.lineTo(...b);
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = "source-over";
    for (let k = 1; k <= 7; k++) { // 引きずる鎖
      const back = q - k * (0.21 / len);
      if (back <= 0) break;
      const [px, py] = at(back);
      const [fx, fy] = at(back + 0.01);
      ctx.save();
      ctx.translate(px + nx * Math.sin(ms / 40 + k) * 0.05 * k, py + ny * Math.sin(ms / 40 + k) * 0.05 * k);
      ctx.rotate(Math.atan2(fy - py, fx - px));
      ctx.globalAlpha = out;
      put(ctx, link(k % 2), 0, 0, 0.38);
      ctx.restore();
    }
    const [hx, hy] = at(q);
    const size = 0.98 * (1 + 0.32 * Math.sin(Math.PI * q));
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.85 * out;
    put(ctx, glow(color), hx, hy, 2.5);
    ctx.save();
    ctx.translate(hx + (t < 0.18 ? rnd(-0.05, 0.05) : 0), hy);
    ctx.rotate(Math.sin(q * 7) * 0.22);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = out;
    if (img?.naturalWidth) put(ctx, img, 0, 0, size);
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.05;
    ctx.strokeRect(-size / 2, -size / 2, size, size);
    ctx.restore();
  });
}

// ---- 5. 手札を奪う: 影の手 ----
/** 奪う人から影の手が伸び、相手の手札から裏向きの1枚をつかんで戻る（900ms）。back: カードの裏の絵 */
export function playShadowGrab({ from, to, cell, color, back }) {
  const dx = (to.x - from.x) / cell, dy = (to.y - from.y) / cell;
  const len = Math.hypot(dx, dy);
  if (!(cell > 4) || len < 1) return false;
  const life = 900, GRAB = 380, PULL = 500;
  const aim = Math.atan2(dy, dx);
  const nx = -dy / len, ny = dx / len;
  const puffs = Array.from({ length: 26 }, () => ({ at: rnd(0, 1), off: rnd(-0.3, 0.3), s: rnd(0.7, 1.5), i: Math.floor(rnd(0, 3)), v: rnd(-0.5, 0.5) }));
  const flecks = makeSparks(26, () => rnd(0, TAU), [2, 8], [0.4, 3], [0.2, 0.45], () => color);
  const scale = Math.min(1.5, 0.8 + len * 0.05);
  stage({ x: from.x, y: from.y, cell, squash: 1, box: spanBox(dx, dy, 3), life, sharp: 0.7 }, (ctx, ms, onBoard, upright) => {
    upright();
    const reach = ms < GRAB ? easeOut(ms / GRAB) : ms < PULL ? 1 : 1 - easeIn((ms - PULL) / (life - PULL));
    const grip = smooth((ms - GRAB + 60) / 130);
    const fade = Math.min(1, ms / 70) * clamp01((life - ms) / 110);
    const sway = (q) => Math.sin(q * 5 + ms / 90) * 0.16 * Math.sin(Math.PI * q);
    const at = (q) => [dx * q + nx * sway(q), dy * q + ny * sway(q)];
    const palm = Math.max(0, reach - (0.75 * scale) / len);
    ctx.globalCompositeOperation = "source-over";
    for (const p of thin(puffs)) { // 腕は黒い煙
      const q = p.at * palm;
      const [px, py] = at(q);
      ctx.globalAlpha = fade * 0.75;
      put(ctx, shade(), px + nx * p.off, py + ny * p.off, p.s * (0.5 + 0.5 * p.at));
      ctx.globalAlpha = fade * 0.4;
      put(ctx, smoke(p.i, "#17131f"), px + nx * (p.off + p.v * 0.4), py + ny * (p.off + p.v * 0.4), p.s * 1.1);
    }
    const arm = Array.from({ length: 15 }, (_, i) => at((palm * i) / 14));
    const stroke = (style, w, a, op) => {
      ctx.globalCompositeOperation = op;
      ctx.globalAlpha = a * fade;
      ctx.strokeStyle = style;
      for (let i = 1; i < arm.length; i++) {
        ctx.lineWidth = w * (0.45 + 0.55 * (i / 14));
        ctx.beginPath();
        ctx.moveTo(...arm[i - 1]);
        ctx.lineTo(...arm[i]);
        ctx.stroke();
      }
    };
    stroke(color, 0.95 * scale, 0.16, "lighter");
    // 1本の棒に見えないよう、ねじれながら絡む影の筋を束ねる。根元ほど薄く、手に近いほど濃い
    for (const [style, grow, op, a] of [[color, 0.07, "lighter", 0.5], ["#07060b", 0, "source-over", 0.94]]) {
      ctx.globalCompositeOperation = op;
      ctx.strokeStyle = style;
      for (let k = 0; k < 5; k++) {
        const strand = (q) => {
          const o = Math.sin(q * (7 + k * 1.3) + k * 1.9 - ms / 70) * (0.05 + 0.16 * (1 - q)) * scale;
          const [ax, ay] = at(palm * q);
          return [ax + nx * o, ay + ny * o];
        };
        for (let i = 1; i <= 16; i++) {
          const q = i / 16;
          ctx.globalAlpha = a * fade * Math.min(1, 0.25 + q * 1.1);
          ctx.lineWidth = (0.05 + 0.15 * q) * scale + grow;
          ctx.beginPath();
          ctx.moveTo(...strand((i - 1) / 16));
          ctx.lineTo(...strand(q));
          ctx.stroke();
        }
      }
    }
    const [px, py] = at(palm);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(aim);
    ctx.scale(scale, scale);
    if (ms >= GRAB) { // つかんだ札は裏向きのまま。指の下に敷く
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = fade;
      ctx.save();
      ctx.translate(0.72, 0);
      ctx.rotate(-aim + 0.18);
      const s = 0.95;
      if (back?.naturalWidth) put(ctx, back, 0, 0, s);
      else {
        ctx.fillStyle = "#c9ccd4";
        ctx.fillRect(-s / 2, -s / 2, s, s);
      }
      ctx.restore();
    }
    // 指: 付け根 → 節 → 先。つかむと内へ曲がる
    const fingers = [[-0.3, -0.5, 0.86], [-0.12, -0.18, 1.06], [0.08, 0.1, 1.04], [0.26, 0.4, 0.84], [0.3, 1.15, 0.6]].map(([oy, a, l]) => {
      const inward = oy > 0 ? -1 : 1;
      const a1 = a * (1 - 0.35 * grip);
      const a2 = a1 + inward * grip * 1.15;
      const j = [0.16 + Math.cos(a1) * l * 0.55, oy + Math.sin(a1) * l * 0.55];
      return [[0.05, oy], j, [j[0] + Math.cos(a2) * l * 0.55, j[1] + Math.sin(a2) * l * 0.55]];
    });
    const hand = (grow, style, a, op) => {
      ctx.globalCompositeOperation = op;
      ctx.globalAlpha = a * fade;
      ctx.fillStyle = ctx.strokeStyle = style;
      ctx.beginPath();
      ctx.ellipse(-0.06, 0, 0.36 + grow, 0.4 + grow, 0, 0, TAU);
      ctx.fill();
      for (const f of fingers) {
        [0.2, 0.13].forEach((w, i) => {
          ctx.lineWidth = w + grow * 2;
          ctx.beginPath();
          ctx.moveTo(...f[i]);
          ctx.lineTo(...f[i + 1]);
          ctx.stroke();
        });
        const [m, e] = [f[1], f[2]]; // 尖った爪
        const d = Math.hypot(e[0] - m[0], e[1] - m[1]) || 1;
        const vx = (e[0] - m[0]) / d, vy = (e[1] - m[1]) / d;
        ctx.beginPath();
        ctx.moveTo(e[0] - vy * (0.065 + grow), e[1] + vx * (0.065 + grow));
        ctx.lineTo(e[0] + vx * (0.24 + grow), e[1] + vy * (0.24 + grow));
        ctx.lineTo(e[0] + vy * (0.065 + grow), e[1] - vx * (0.065 + grow));
        ctx.fill();
      }
    };
    hand(0.12, color, 0.22, "lighter");
    hand(0.04, color, 0.85, "lighter");
    hand(0, "#07060b", 1, "source-over");
    ctx.restore();
    if (ms >= GRAB) { // つかんだ瞬間の光
      const after = ms - GRAB;
      ctx.save();
      ctx.translate(dx, dy);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = clamp01(1 - after / 240);
      put(ctx, glow(color), 0, 0, 3);
      drawRing(ctx, after / 360, 0.3 + easeOut(after / 360) * 1.4, color, 0.08, 1);
      drawSparks(ctx, flecks, after / 1000, 1);
      ctx.restore();
    }
  });
  return true;
}

// ---- 6. 手札をすり替える・渡す（続き1195）: 手は出さない ----
/**
 * 裏向きの1枚が from から to へ静かに移る（820ms）。
 * vanish: true ＝すり替え。途中で横を向いて薄い光になり、気付いた時には相手の側に在る（スリカエ「奪ったのではない。気付かれなかっただけさ。」）
 * vanish: false ＝渡す。弧を描いて手元へ届く。
 * ⚠ 札は必ず裏の絵。表や札の色を使うと、手札の中身がばれる。
 */
export function playCardSlip({ from, to, cell, color, back, vanish = false }) {
  const dx = (to.x - from.x) / cell, dy = (to.y - from.y) / cell;
  const len = Math.hypot(dx, dy);
  if (!(cell > 4) || len < 1) return false;
  const life = 820, GONE = 0.34, BACK = 0.62;
  const nx = -dy / len, ny = dx / len;
  const bend = Math.min(1.5, len * 0.14) * (dx < 0 ? 1 : -1);
  const at = (q) => {
    const k = Math.sin(Math.PI * q) * bend;
    return [dx * q + nx * k, dy * q + ny * k - Math.sin(Math.PI * q) * (vanish ? 0.15 : 0.8)];
  };
  const flecks = makeSparks(vanish ? 10 : 16, () => rnd(0, TAU), [0.6, 2.4], [-0.6, 1], [0.25, 0.5], () => color);
  stage({ x: from.x, y: from.y, cell, squash: 1, box: spanBox(dx, dy, 2.6), life, sharp: 0.8 }, (ctx, ms, onBoard, upright) => {
    upright();
    const t = clamp01(ms / life);
    const q = vanish ? smooth(t) : smooth(t / 0.86);
    const fade = Math.min(1, ms / 80) * clamp01((life - ms) / 130);
    // すり替え: 横を向ききると見えなくなり、先の側で現れる。渡す: 少し傾くだけ
    const turn = vanish ? (t < GONE ? Math.cos((Math.PI / 2) * smooth(t / GONE)) : t > BACK ? Math.sin((Math.PI / 2) * smooth((t - BACK) / (1 - BACK))) : 0) : 1;
    ctx.globalCompositeOperation = "lighter";
    const span = vanish ? 0.42 : 0.3;
    for (let i = 1; i <= 16; i++) { // 通った跡の細い光
      const a = at(Math.max(0, q - span * (1 - (i - 1) / 16))), b = at(Math.max(0, q - span * (1 - i / 16)));
      const wide = vanish ? [[0.16, 0.16, color], [0.035, 0.8, "#ffffff"]] : [[0.5, 0.2, color], [0.1, 0.6, "#ffffff"]];
      for (const [w, al, style] of wide) {
        ctx.globalAlpha = al * (i / 16) ** 2 * fade * Math.min(1, q * 7);
        ctx.strokeStyle = style;
        ctx.lineWidth = w * (0.3 + 0.7 * (i / 16));
        ctx.beginPath();
        ctx.moveTo(...a);
        ctx.lineTo(...b);
        ctx.stroke();
      }
    }
    const [hx, hy] = at(q);
    const size = 1.25 * (1 + (vanish ? 0.06 : 0.22) * Math.sin(Math.PI * q));
    const card = (x, y, sx, alpha) => {
      if (sx < 0.02) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((vanish ? 0.1 : 0.2) * Math.sin(q * 5));
      ctx.scale(sx, 1);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = alpha * fade;
      if (back?.naturalWidth) put(ctx, back, 0, 0, size);
      else {
        ctx.fillStyle = "#c9ccd4";
        ctx.fillRect(-size / 2, -size / 2, size, size);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.035;
      ctx.strokeRect(-size / 2, -size / 2, size, size);
      ctx.restore();
    };
    ctx.globalAlpha = (vanish ? 0.35 : 0.65) * fade * turn;
    put(ctx, glow(color), hx, hy, 2.2);
    if (vanish) for (const k of [2, 1]) card(...at(Math.max(0, q - 0.05 * k)), turn, 0.2 / k); // うすい残像
    card(hx, hy, turn, 1);
    if (vanish) { // 横を向いた札のふちだけが、すっと光る
      const edge = clamp01(1 - turn * 1.5);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.9 * edge * fade;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(hx - 0.018, hy - size / 2, 0.036, size);
      ctx.globalAlpha = 0.5 * edge * fade;
      put(ctx, glow(color), hx, hy, 1.3);
    }
    const land = ms - life * 0.84;
    if (land > 0) {
      ctx.save();
      ctx.translate(dx, dy);
      ctx.globalCompositeOperation = "lighter";
      drawSparks(ctx, flecks, land / 1000, 0.8);
      ctx.restore();
    }
  });
  return true;
}
