// 段位の宝石とメダルを立体で見せる（続き1161）
// ------------------------------------------------------------------------------------
// ・宝石と、メダル中央の立方体 … tools/make-rank-gem.py が描いた「光が巡る白い立方体」のコマに、端末で色を掛ける。
//   🔴 立方体は回さない。**外の輪郭が正六角形に見える向きで止めておく**（ユーザー指定 2026-12-25。
//   原画もゲージの枠も正六角形なので、回すと枠からずれて見える）。動くのは光と、中の屈折だけ。
//   絵は白い1組だけなので、7色ぶんを持つより小さい（ほどいて約1.5MB x 2〜3枚）。
// ・メダルの盤面 … **原画はそのまま**。明るさから凹凸を起こして、動く光で照らす。
//
// 🔴 WebGL は使わない。盤面が既に1つ使っていて、iPhone は数が増えるほど落ちやすい。
//   ここは 256x256 の計算を1秒に約30回（重い端末では約15回）するだけ（出ている間だけ。閉じれば止まる）。
// ⚠ 大きく見せる所（ランク戦の結果・シーズン報酬）専用。ホームやマイページの小さい表示は、
//   ずっと出ているうえ宝石が28pxほどしか無いので、今までどおり止まった絵のまま。
// ⚠ 絵が読めない・計算できない時は何もしない＝今までの絵がそのまま残る。
import { isContinuousGlowDisabled } from "./motion-prefs.js";

const CELL = 128; // 1コマの大きさ
const FRAMES = 24; // 光が120度巡るぶん。そこで元と同じ並びに戻る
const COLUMNS = 6;
const TURN_MS = 3600; // ひと巡りの時間
const STEP_MS = 32;

const GEM_COLORS = ["#ff2d47", "#ff8a1f", "#ffd21f", "#2fd45c", "#22c3ee", "#ff78b4", "#a955ff"];

// 原画（256x256）での中央の立方体の位置（実測）と、置き換える立方体の材質
const MEDALS = {
  bronze: { x: 121, y: 105, half: 36, kind: "metal", color: "#e08a50" },
  silver: { x: 126, y: 104.5, half: 32.5, kind: "metal", color: "#e4e2de" },
  gold: { x: 117, y: 109.5, half: 32, kind: "metal", color: "#ffc53a" },
  platinum: { x: 128, y: 113, half: 30, kind: "metal", color: "#fff6e4" },
  diamond: { x: 138, y: 122, half: 30, kind: "body", color: "#a9dcff" },
  master: { x: 136, y: 118, half: 26, kind: "body", color: "#9a4dff" },
  legend: { x: 128, y: 121, half: 30, kind: "body", color: null }, // null: 7色を巡る
};

/** 原画の中で、中央の立方体の中心が在る所（%）。エンブレムは絵の真ん中ではなく**ここ**を中心として置く */
export function emblemCenter(key) {
  const m = MEDALS[key];
  return m ? { x: (m.x / 256) * 100, y: (m.y / 256) * 100 } : { x: 50, y: 50 };
}

// ---- 絵の読み込み（1回だけ。使い終わったら手放す）----
const sheets = new Map();
function sheet(kind) {
  if (!sheets.has(kind)) {
    const img = new Image();
    img.src = `assets/rank-3d/${kind}.webp`;
    sheets.set(kind, img);
  }
  const img = sheets.get(kind);
  return img.complete && img.naturalWidth ? img : null;
}

const canvasOf = (w, h = w) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};
let scratch = null;

// 光の巡り p（0〜1 でひと巡り）の立方体を ctx に描く。絵がまだ無ければ false
function drawCube(ctx, kind, color, p) {
  const base = sheet(kind);
  const shine = sheet("shine");
  if (!base || !shine) return false;
  scratch ??= [canvasOf(CELL).getContext("2d"), canvasOf(CELL).getContext("2d")];
  const [shape, tinted] = scratch;
  const f = (((p % 1) + 1) % 1) * FRAMES;
  const a = Math.floor(f) % FRAMES;
  const put = (to, img, i, alpha) => {
    to.globalAlpha = alpha;
    to.drawImage(img, (i % COLUMNS) * CELL, Math.floor(i / COLUMNS) * CELL, CELL, CELL, 0, 0, CELL, CELL);
  };
  const both = (to, img, gain) => {
    // 隣り合う2コマを混ぜて、光をなめらかに動かす
    put(to, img, a, gain);
    put(to, img, (a + 1) % FRAMES, gain * (f - a));
  };
  for (const c of scratch) {
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = 1;
    c.clearRect(0, 0, CELL, CELL);
  }
  both(shape, base, 1);
  tinted.drawImage(shape.canvas, 0, 0);
  tinted.globalCompositeOperation = "multiply";
  tinted.fillStyle = color;
  tinted.fillRect(0, 0, CELL, CELL);
  tinted.globalCompositeOperation = "destination-in";
  tinted.drawImage(shape.canvas, 0, 0);

  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, CELL, CELL);
  ctx.drawImage(tinted.canvas, 0, 0);
  ctx.globalCompositeOperation = "lighter";
  if (kind === "body") {
    ctx.globalAlpha = 0.55; // 石の中から光っているように
    ctx.drawImage(tinted.canvas, 0, 0);
  }
  both(ctx, shine, kind === "body" ? 0.5 : 0.22); // 強くすると、面が丸ごと白く飛んで宝石に見えなくなる
  return true;
}

// ---- メダルの凹凸 ----
function reliefOf(img, medal) {
  const size = 256;
  const c = canvasOf(size);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, size, size);
  // 描かれている立方体を、暗いくぼみに置き換える（立体の立方体が、そこに収まる）
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    ctx.lineTo(medal.x + Math.cos(a) * medal.half * 1.04, medal.y + Math.sin(a) * medal.half * 1.04);
  }
  ctx.closePath();
  const hole = ctx.createRadialGradient(medal.x, medal.y, 0, medal.x, medal.y, medal.half);
  hole.addColorStop(0, medal.color ?? "#fff4dc");
  hole.addColorStop(0.35, "#3b3540");
  hole.addColorStop(1, "#0d0b10");
  ctx.fillStyle = hole;
  ctx.fill();
  ctx.restore();

  const image = ctx.getImageData(0, 0, size, size);
  const px = image.data;
  const high = new Float32Array(size * size);
  for (let i = 0; i < high.length; i++) high[i] = ((px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) * px[i * 4 + 3]) / 65025;
  // 細かなざらつきを均してから、明るさの差を傾きとして読む
  const soft = new Float32Array(high.length);
  for (let y = 1; y < size - 1; y++)
    for (let x = 1; x < size - 1; x++) {
      const i = y * size + x;
      soft[i] = (high[i] * 4 + (high[i - 1] + high[i + 1] + high[i - size] + high[i + size]) * 2 + high[i - size - 1] + high[i - size + 1] + high[i + size - 1] + high[i + size + 1]) / 16;
    }
  const at = [];
  const normal = [];
  for (let y = 1; y < size - 1; y++)
    for (let x = 1; x < size - 1; x++) {
      const i = y * size + x;
      if (px[i * 4 + 3] < 8) continue;
      const nx = (soft[i - 1] - soft[i + 1]) * 2.1;
      const ny = (soft[i - size] - soft[i + size]) * 2.1;
      const n = 1 / Math.hypot(nx, ny, 1);
      at.push(i * 4);
      normal.push(nx * n, ny * n, n);
    }
  return { ctx, image, base: new Uint8ClampedArray(px), at: Uint32Array.from(at), normal: Float32Array.from(normal) };
}

const GLOSS = Float32Array.from({ length: 257 }, (_, i) => (i / 256) ** 26); // 照り返しの鋭さ

function lightRelief(r, lx, ly) {
  const len = 1 / Math.hypot(lx, ly, 0.85);
  const [x, y, z] = [lx * len, ly * len, 0.85 * len];
  const h = 1 / Math.hypot(x, y, z + 1);
  const [hx, hy, hz] = [x * h, y * h, (z + 1) * h];
  const { at, normal, base } = r;
  const out = r.image.data;
  for (let k = 0, n = 0; k < at.length; k++, n += 3) {
    const lit = normal[n] * x + normal[n + 1] * y + normal[n + 2] * z;
    const face = normal[n] * hx + normal[n + 1] * hy + normal[n + 2] * hz;
    const d = 0.55 + (lit > 0 ? lit : 0) * 0.62;
    const s = GLOSS[face > 0 ? (face * 256) | 0 : 0] * 0.62;
    const i = at[k];
    // 金属らしく、照り返しにも地の色を混ぜる
    out[i] = base[i] * (d + s) + 70 * s;
    out[i + 1] = base[i + 1] * (d + s) + 66 * s;
    out[i + 2] = base[i + 2] * (d + s) + 60 * s;
  }
  r.ctx.putImageData(r.image, 0, 0);
}

// ---- 動かす ----
const live = new Set();
let running = false;
let lastStep = 0;
let cost = 0; // 1コマの計算にかかった時間のならし。重い端末では、描く回数を半分にする
const aim = { x: 0, y: 0 }; // 指・マウスのある方へ傾ける（-1〜1）

function onPointer(e) {
  aim.x = (e.clientX / window.innerWidth) * 2 - 1;
  aim.y = (e.clientY / window.innerHeight) * 2 - 1;
}

function loop(now) {
  if (now - lastStep >= (cost > 12 ? STEP_MS * 2 : STEP_MS)) {
    lastStep = now;
    const from = performance.now();
    for (const item of live) {
      if (item.seen && !item.el.isConnected) {
        live.delete(item);
        continue;
      }
      item.seen ||= item.el.isConnected;
      if (!item.seen && now - item.born > 5000) live.delete(item); // 結局どこにも置かれなかった
      try {
        item.draw(now);
      } catch (err) {
        live.delete(item);
        console.warn("[rank-3d]", err?.message ?? err);
      }
    }
    cost += (performance.now() - from - cost) * 0.1;
  }
  if (live.size) {
    requestAnimationFrame(loop);
    return;
  }
  running = false;
  window.removeEventListener("pointermove", onPointer);
  sheets.clear();
  scratch = null;
}

function run(el, draw) {
  live.add({ el, draw, born: performance.now(), seen: false });
  if (running) return;
  running = true;
  cost = 0;
  aim.x = aim.y = 0;
  window.addEventListener("pointermove", onPointer, { passive: true });
  requestAnimationFrame(loop);
}

/** 立体で見せてよいか（「アニメーションを減らす」設定では、今までの止まった絵のまま） */
export const rank3dAllowed = () => !isContinuousGlowDisabled() && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** 光が巡る宝石（index: 0=赤 〜 6=紫）。flatSrc: 立体の絵が届くまでの間に出しておく、今までの絵 */
export function buildLivingGem(index, flatSrc) {
  const canvas = canvasOf(CELL);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const flat = new Image();
  flat.src = flatSrc;
  let ready = false;
  run(canvas, (now) => {
    if (canvas.style.display === "none") return; // まだ灯っていない
    if (drawCube(ctx, "body", GEM_COLORS[index], now / TURN_MS - index * 0.13)) ready = true;
    else if (!ready && flat.complete && flat.naturalWidth) {
      ctx.clearRect(0, 0, CELL, CELL);
      ctx.drawImage(flat, 0, 0, CELL, CELL);
    }
  });
  return canvas;
}

/** メダルを立体にする。fx: buildRankBadgeImage(effects: true) が作る入れ物 */
export function liftMedal(fx, img, key) {
  const medal = MEDALS[key];
  if (!medal) return;
  let relief = null;
  let cube = null;
  let tilt = null;
  let sway = { x: 0, y: 0 };
  run(fx, (now) => {
    if (!relief) {
      if (!img.complete || !img.naturalWidth || !sheet(medal.kind) || !sheet("shine")) return;
      relief = reliefOf(img, medal);
      tilt = document.createElement("div");
      tilt.className = "rank-3d-medal";
      tilt.style.transformOrigin = `${(medal.x / 256) * 100}% ${(medal.y / 256) * 100}%`; // 立方体を軸に傾ける＝中心がずれない
      relief.ctx.canvas.className = "rank-3d-face";
      cube = canvasOf(CELL);
      cube.className = "rank-3d-cube";
      const side = ((medal.half * 2) / 0.86 / 256) * 100;
      cube.style.cssText = `width:${side}%;left:${(medal.x / 256) * 100}%;top:${(medal.y / 256) * 100}%`;
      tilt.append(relief.ctx.canvas, cube);
      img.replaceWith(tilt);
      fx.classList.add("is-3d");
    }
    const t = now / 1000;
    sway.x += ((aim.x * 0.6 + Math.sin(t * 0.9) * 0.55) - sway.x) * 0.12;
    sway.y += ((aim.y * 0.6 + Math.cos(t * 0.7) * 0.4) - sway.y) * 0.12;
    tilt.style.transform = `perspective(36rem) rotateX(${-sway.y * 8}deg) rotateY(${sway.x * 10}deg)`;
    // 光はゆっくり回りながら、傾きに合わせて流れる
    lightRelief(relief, Math.cos(t * 1.15) * 0.9 - sway.x * 0.7, Math.sin(t * 1.15) * 0.75 - 0.35 - sway.y * 0.7);
    const color = medal.color ?? `hsl(${(t * 40) % 360} 90% 78%)`;
    drawCube(cube.getContext("2d"), medal.kind, color, now / TURN_MS);
  });
}
