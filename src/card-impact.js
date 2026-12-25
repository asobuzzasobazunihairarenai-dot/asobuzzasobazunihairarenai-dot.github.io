// 盤の上の「ぶつかった瞬間」の演出（続き1158・1159）
// ------------------------------------------------------------------------------------
// ・札がマスに叩きつけられた時（playCardImpact）。飛び方は main.js の playCardCellLanding のまま、
//   ここは**着地の後**だけ。続けて何枚も置く時の2枚目からは軽い版（テンポを止めない＝#1010）。
// ・接触（playContactCharge → playContactRush → playContactClash）。main.js の playContactLunge が
//   もともと持っている 助走・突進・衝突 の時間にそのまま重ねるだけで、**全体の長さは延ばさない**。
//
// 🔴 **裏向きの札の色は絶対に使わない。** 通常カードの裏は全色共通なので、色で光らせると
//   伏せた札の色がばれる（続き1158 まで色の粒がそうなっていた）。色を決めるのは呼ぶ側。
// 🔴 揺らすのは **WebGL の板だけ**。盤の DOM を揺らすと、直後に始まる次の演出が
//   揺れている最中の位置を測ってしまい、駒や札がずれた所へ飛ぶ。
// ⚠ 葉（crash-blackbox と board-pin だけに依存）。座標はすべてステージ座標、長さの単位はマスの幅＝1.0。
import { effectCanvasDpr } from "./crash-blackbox.js";
import { pinToBoard } from "./board-pin.js";

const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
let shaking = null;

function shakeBoard(px, ms = 240) {
  const canvas = document.getElementById("board-3d-canvas");
  if (!canvas?.animate) return;
  try {
    shaking?.cancel();
    shaking = canvas.animate(
      [[0, 0], [-0.4, 1], [0.7, -0.6], [-0.5, 0.35], [0.2, -0.2], [0, 0]].map(([x, y]) => ({ transform: `translate(${x * px}px, ${y * px}px)` })),
      { duration: ms, easing: "ease-out" },
    );
  } catch (err) {
    /* 揺れなくても困らない */
  }
}

// ---- 煙と光のもと絵（1回だけ作って使い回す。64〜128px の小さな絵）----
const sprites = new Map();
function sprite(key, size, paint) {
  let c = sprites.get(key);
  if (!c) {
    c = document.createElement("canvas");
    c.width = c.height = size;
    paint(c.getContext("2d"), size);
    sprites.set(key, c);
  }
  return c;
}
// 煙のかたまり: 重ねた値ノイズを丸くぼかして切り抜く。左上が明るく右下が暗い＝光が当たって見える。
function smoke(i, color = null) {
  if (color) {
    return sprite(`smoke${i}${color}`, 96, (g, n) => {
      g.drawImage(smoke(i), 0, 0);
      g.globalCompositeOperation = "source-in";
      g.fillStyle = color;
      g.fillRect(0, 0, n, n);
    });
  }
  return sprite(`smoke${i}`, 96, (g, n) => {
    const grid = Array.from({ length: 1024 }, Math.random);
    const at = (x, y) => grid[((y & 31) << 5) | (x & 31)];
    const noise = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y);
      let u = x - xi, v = y - yi;
      u = u * u * (3 - 2 * u);
      v = v * v * (3 - 2 * v);
      return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
    };
    const img = g.createImageData(n, n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const f = noise(x / 19, y / 19) * 0.5 + noise(x / 9, y / 9 + 7) * 0.3 + noise(x / 4, y / 4 + 13) * 0.2;
        const dx = (x / n) * 2 - 1, dy = (y / n) * 2 - 1;
        const d = Math.hypot(dx, dy);
        const k = (y * n + x) * 4;
        const lit = 118 + 70 * f - 46 * (dx + dy);
        img.data[k] = img.data[k + 1] = lit;
        img.data[k + 2] = lit + 6;
        img.data[k + 3] = 255 * clamp01((1.05 - d - (1 - f) * 0.62) * 2.1) * clamp01((1 - d) * 4);
      }
    }
    g.putImageData(img, 0, 0);
  });
}
const glow = (color) =>
  sprite(`glow${color}`, 128, (g, n) => {
    const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    r.addColorStop(0, "#ffffff");
    r.addColorStop(0.12, "#ffffff");
    r.addColorStop(0.3, color);
    r.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, n, n);
  });
// 最初の1回でもたつかないよう、手の空いた時に煙だけ作っておく。
(window.requestIdleCallback ?? ((fn) => setTimeout(fn, 4000)))(() => [0, 1, 2].forEach((i) => smoke(i)));

// 札の縁から外へ走る折れ線。盤の平面の上の座標（1.0＝マスの幅）で持つ。
function makeCrack(angle, length) {
  const edge = 0.47 / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
  const points = [];
  const steps = Math.max(5, Math.round(length * 9));
  let a = angle;
  let x = Math.cos(angle) * edge;
  let y = Math.sin(angle) * edge;
  for (let i = 0; i <= steps; i++) {
    points.push([x, y]);
    a = angle + (i % 2 ? 1 : -1) * rnd(0.05, 0.72);
    x += (Math.cos(a) * length) / steps;
    y += (Math.sin(a) * length) / steps;
  }
  const branches = [];
  if (length > 0.8) {
    const at = points[Math.floor(steps * rnd(0.35, 0.6))];
    let [bx, by] = at;
    const ba = angle + (Math.random() < 0.5 ? -1 : 1) * rnd(0.6, 1);
    const b = [[bx, by]];
    for (let i = 0; i < 3; i++) {
      bx += Math.cos(ba + rnd(-0.4, 0.4)) * length * 0.13;
      by += Math.sin(ba + rnd(-0.4, 0.4)) * length * 0.13;
      b.push([bx, by]);
    }
    branches.push(b);
  }
  return [points, ...branches];
}

// 根元が太く先が0になる割れ目を、いまの path に足す（grow: 0〜1 どこまで伸びたか）。
function taper(ctx, points, grow, width) {
  const last = (points.length - 1) * grow;
  const n = Math.ceil(last);
  if (n < 1) return;
  const at = (i) => {
    if (i < n) return points[i];
    const f = last - (n - 1);
    const [p, q] = [points[n - 1], points[n]];
    return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
  };
  const left = [];
  const right = [];
  for (let i = 0; i < n; i++) {
    const p = at(i);
    const q = at(i + 1);
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const half = (width / 2) * (1 - i / n) * (i % 2 ? 0.75 : 1.15); // 太さもがたつかせる
    const nx = (-(q[1] - p[1]) / len) * half;
    const ny = ((q[0] - p[0]) / len) * half;
    left.push([p[0] + nx, p[1] + ny]);
    right.unshift([p[0] - nx, p[1] - ny]);
  }
  ctx.moveTo(...left[0]);
  for (const p of [...left.slice(1), at(n), ...right]) ctx.lineTo(p[0], p[1]);
}

// 描くのが追いつかない端末では、粒と煙を1つおきにする（決めるのは stage。描く側は thin を通すだけ）。
let slow = false;
const thin = (list) => (slow ? list.filter((_, i) => i % 2 === 0) : list);

// ---- 1枚の canvas を出して、終わったら必ず片づける ----
// box: 中心から [左右, 上, 下] へ何マスぶん描くか。draw(ctx, ms, onBoard, upright) を毎コマ呼ぶ。
// track: いまの {x, y, cell} を返す関数（任意）。演出の途中でカメラが動いても、盤に貼り付いたままにする。
function stage({ x, y, cell, squash, box: [side, up, down], life, track }, draw) {
  const w = Math.ceil(cell * side * 2);
  const h = Math.ceil(cell * (up + down));
  const canvas = document.createElement("canvas");
  canvas.className = "card-impact-canvas";
  const dpr = effectCanvasDpr();
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  canvas.style.transformOrigin = "0 0";
  canvas.style.transform = `translate(${x - w / 2}px, ${y - cell * up}px)`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  document.body.appendChild(canvas);
  if (track) pinToBoard(canvas, track);
  const ox = (w / 2) * dpr;
  const oy = cell * up * dpr;
  const k = cell * dpr;
  const onBoard = () => ctx.setTransform(k, 0, 0, k * squash, ox, oy); // 盤の平面（傾きで縦が潰れる）
  const upright = () => ctx.setTransform(k, 0, 0, k, ox, oy); // 立っている物・飛んでいる物
  const start = performance.now();
  let last = start;
  let pace = 16; // 1コマの長さのならし
  const frame = (now) => {
    pace += (Math.min(200, Math.max(0, now - last)) - pace) * 0.35;
    last = now;
    slow = pace > 42;
    const ms = Math.max(0, now - start); // 最初のコマは now が start より僅かに前のことがある
    if (ms >= life || !canvas.isConnected) {
      canvas.width = canvas.height = 0; // iOS はこうしないと絵のメモリをすぐ返さない
      canvas.remove();
      return;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = ctx.lineJoin = "round";
    draw(ctx, ms, onBoard, upright);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// ---- 部品 ----
const put = (ctx, img, x, y, w, h = w) => ctx.drawImage(img, x - w / 2, y - h / 2, w, h);

// 亀裂: 黒い割れ目 → 白熱 → 色 → 冷えて消える
function drawCracks(ctx, cracks, ms, life, wide, growMs) {
  const grow = Math.min(1, ms / growMs);
  const fade = clamp01(1 - (ms / life - 0.4) / 0.42);
  const heat = clamp01(1 - ms / (life * 0.55));
  const colors = new Set(cracks.map((c) => c.color));
  const pass = (op, alpha, style, width, only) => {
    if (alpha <= 0.01) return;
    ctx.globalCompositeOperation = op;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = style;
    ctx.beginPath();
    for (const c of cracks) if (!only || c.color === only) for (const line of c.lines) taper(ctx, line, grow, width);
    ctx.fill();
  };
  pass("source-over", 0.22 * fade, "#ffffff", wide * 1.5); // 割れ口の欠けた縁
  pass("source-over", 0.92 * fade, "#050507", wide);
  for (const c of colors) {
    pass("lighter", 0.3 * heat, c, wide * 4.5, c);
    pass("lighter", heat, c, wide * 0.8, c);
  }
  pass("lighter", heat * heat, "#ffffff", wide * 0.36);
}

// 飛び散る物の位置。g で落ちて、1回だけ弾む。
function hop(up, g, sec) {
  const land = (2 * up) / g;
  if (sec < land) return up * sec - (g / 2) * sec * sec;
  const s2 = sec - land;
  return Math.max(0, up * 0.36 * s2 - (g / 2) * s2 * s2);
}
const slide = (p, sec) => p.r + (p.v * (1 - Math.exp(-p.drag * sec))) / p.drag;

// 火花: 速いほど長い尾を引き、白→色→消える
function drawSparks(ctx, list, sec, squash) {
  ctx.globalCompositeOperation = "lighter";
  for (const p of thin(list)) {
    const q = sec / p.life;
    if (q >= 1) continue;
    const at = (s) => {
      const d = slide(p, s);
      return [Math.cos(p.a) * d, Math.sin(p.a) * d * squash - hop(p.up, 11, s)];
    };
    const [x1, y1] = at(sec);
    const [x0, y0] = at(Math.max(0, sec - 0.045));
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.globalAlpha = (1 - q) * 0.9;
    ctx.strokeStyle = p.color;
    ctx.lineWidth = p.s * 2.4;
    ctx.stroke();
    ctx.globalAlpha = clamp01(1 - q * 1.6);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = p.s;
    ctx.stroke();
  }
}

// 石の破片: 影を落とし、上の面だけ明るい
function drawStones(ctx, list, sec, squash, alpha) {
  if (alpha <= 0) return;
  ctx.globalCompositeOperation = "source-over";
  for (const p of thin(list)) {
    const d = slide(p, sec);
    const x = Math.cos(p.a) * d;
    const y = Math.sin(p.a) * d * squash;
    const z = hop(p.up, 13, sec);
    ctx.globalAlpha = 0.5 * alpha * clamp01(1 - z / 1.6);
    ctx.fillStyle = "#000000";
    ctx.beginPath();
    ctx.ellipse(x + z * 0.25, y + p.s * 0.35, p.s * 1.15, p.s * 0.6, 0, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = alpha;
    const turn = p.spin * Math.min(sec, (2.7 * p.up) / 13);
    const cx = x;
    const cy = y - z;
    const pts = p.shape.map((r, i) => [cx + Math.cos(turn + (i * TAU) / p.shape.length) * r * p.s, cy + Math.sin(turn + (i * TAU) / p.shape.length) * r * p.s]);
    const mid = [cx - p.s * 0.12, cy - p.s * 0.2];
    pts.forEach((q, i) => {
      const n = pts[(i + 1) % pts.length];
      const face = (q[0] + n[0]) / 2 - cx + ((q[1] + n[1]) / 2 - cy) * 1.4; // 左上を向く面ほど明るい
      const v = Math.round(p.g - (face / p.s) * 48);
      ctx.fillStyle = `rgb(${v},${v},${v + 5})`;
      ctx.beginPath();
      ctx.moveTo(mid[0], mid[1]);
      ctx.lineTo(q[0], q[1]);
      ctx.lineTo(n[0], n[1]);
      ctx.fill();
    });
  }
}

// 土煙: 地を這って外へ広がり、ゆっくり昇りながら薄れる。閃光が残るうちは内側から色で照らされる。
function drawSmoke(ctx, list, ms, squash) {
  for (const p of thin(list)) {
    const q = (ms - p.wait) / p.life;
    if (q <= 0 || q >= 1) continue;
    const e = 1 - (1 - q) ** 2.4;
    const d = p.r + p.v * e;
    const size = p.s * (0.45 + 0.95 * e);
    const x = Math.cos(p.a) * d;
    const y = Math.sin(p.a) * d * squash - p.up * q - size * 0.12;
    const body = Math.min(1, q * 9) * (1 - q) ** 1.5;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = body * p.alpha;
    put(ctx, smoke(p.i), x, y, size, size * 0.82);
    const lit = body * clamp01(1 - ms / 420);
    if (lit > 0.02) {
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = lit * 0.6;
      put(ctx, smoke(p.i, p.color), x, y, size, size * 0.82);
    }
  }
}

function drawRing(ctx, p, radius, color, width, alpha) {
  if (p <= 0 || p >= 1) return;
  ctx.globalCompositeOperation = "lighter";
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TAU);
  for (const [style, w, a] of [[color, width * 3.2, 0.2], [color, width, 0.8], ["#ffffff", width * 0.28, 0.9]]) {
    ctx.globalAlpha = (1 - p) ** 1.4 * alpha * a;
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.stroke();
  }
}

function drawBolts(ctx, count, from, near, far, pick) {
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < count; i++) {
    const a = rnd(0, TAU);
    const len = rnd(near, far);
    ctx.beginPath();
    let off = 0;
    for (let k = 0; k <= 9; k++) {
      const r = from + ((len - from) * k) / 9;
      off += rnd(-0.11, 0.11);
      ctx.lineTo(Math.cos(a + off) * r, Math.sin(a + off) * r);
    }
    const base = ctx.globalAlpha;
    for (const [style, w, al] of [[pick(i), 0.17, 0.3], [pick(i), 0.06, 1], ["#ffffff", 0.024, 1]]) {
      ctx.globalAlpha = base * al;
      ctx.strokeStyle = style;
      ctx.lineWidth = w;
      ctx.stroke();
    }
    ctx.globalAlpha = base;
  }
}

const makeStones = (n, angle, speed, up, size) =>
  Array.from({ length: n }, () => ({
    a: angle(), r: rnd(0.35, 0.6), v: rnd(...speed), drag: 2.4, up: rnd(...up), s: rnd(...size) * (Math.random() < 0.15 ? 1.7 : 1), spin: rnd(-14, 14), g: rnd(92, 150),
    shape: Array.from({ length: 6 }, () => rnd(0.62, 1.1)),
  }));
const makeSparks = (n, angle, speed, up, life, pick) =>
  Array.from({ length: n }, (_, i) => ({ a: angle(), r: rnd(0.1, 0.45), v: rnd(...speed), drag: 3.4, up: rnd(...up), s: rnd(0.012, 0.028), life: rnd(...life), color: pick(i) }));
const makeSmoke = (n, angle, reach, size, alpha, life, pick) =>
  Array.from({ length: n }, (_, i) => ({ a: angle(i), r: rnd(0.3, 0.5), v: rnd(...reach), s: rnd(...size), up: rnd(0.1, 0.55), wait: rnd(0, 60), life: rnd(...life), alpha, i: i % 3, color: pick(i) }));

/**
 * 札の着地。x, y: 中心（ステージ座標） / cell: マスの幅（ステージ座標） / squash: 盤の傾きによる縦の潰れ
 * colors: 光の色（"#rrggbb" を1つ以上。虹は7つ） / strong: 強い版か
 * track: いまのマスの {x, y, cell} を返す関数（続けて駒が動くと、消える前にカメラが動く＝#1080）
 */
export function playCardImpact({ x, y, cell, squash = 0.74, colors, strong = true, track }) {
  if (!(cell > 4) || !colors?.length) return;
  const pick = (i) => colors[i % colors.length];
  const core = colors.length > 1 ? "#fff3dc" : pick(0); // 虹は1色に寄せず、白い光から7色が飛び散る
  const any = () => rnd(0, TAU);
  const reach = strong ? 3.8 : 1.9; // 中心から端まで（マス何個ぶん）
  const life = strong ? 1150 : 480;
  const count = strong ? 13 : 6;
  const cracks = Array.from({ length: count }, (_, i) => ({
    lines: makeCrack((TAU * i) / count + rnd(-0.2, 0.2), strong ? rnd(0.95, 2.5) : rnd(0.4, 0.9)),
    color: pick(i),
  }));
  const stones = strong ? makeStones(26, any, [1.6, 5.2], [1.6, 5], [0.03, 0.085]) : makeStones(5, any, [1.2, 2.8], [1.2, 2.6], [0.025, 0.05]);
  const sparks = strong ? makeSparks(56, any, [3, 12], [0.6, 5.4], [0.25, 0.8], pick) : makeSparks(12, any, [2, 6], [0.4, 2.6], [0.16, 0.36], pick);
  const dust = strong
    ? makeSmoke(20, (i) => (TAU * i) / 20 + rnd(-0.2, 0.2), [0.7, 2.1], [0.9, 1.8], 0.72, [620, 1050], pick)
    : makeSmoke(7, (i) => (TAU * i) / 7, [0.3, 0.8], [0.6, 1], 0.32, [280, 440], pick);
  if (strong) shakeBoard(cell * 0.11);

  stage({ x, y, cell, squash, box: [reach, strong ? 4.2 : 2, reach * squash], life, track }, (ctx, ms, onBoard, upright) => {
    onBoard();
    drawCracks(ctx, cracks, ms, life, strong ? 0.085 : 0.055, strong ? 110 : 70);
    for (let k = 0; k < (strong ? 2 : 1); k++) {
      const p = (ms - k * 90) / (strong ? 560 : 360);
      drawRing(ctx, p, 0.5 + (1 - (1 - p) ** 3) * (reach - 0.8), pick(k * 3), strong ? 0.13 : 0.08, k ? 0.5 : 1);
    }
    // 札の下から漏れる閃光。盤とまわりの札を照らす
    const flash = clamp01(1 - ms / (strong ? 420 : 190));
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = flash ** 2.2 * 0.95;
    put(ctx, glow(core), 0, 0, strong ? 6.4 : 3);
    if (strong && ms < 380) {
      ctx.globalAlpha = (1 - ms / 380) * (Math.random() < 0.25 ? 0.3 : 1);
      drawBolts(ctx, 5, 0.5, 1.4, 3, pick);
    }
    upright();
    if (strong) {
      // 光の柱: 芯と、まわりのにじみ
      const beam = ms < 60 ? ms / 60 : clamp01(1 - (ms - 60) / 460);
      ctx.globalCompositeOperation = "lighter";
      for (const [w, a] of [[2.1, 0.45], [1, 0.75], [0.42, 0.8]]) {
        ctx.globalAlpha = beam ** 1.5 * a;
        put(ctx, glow(core), 0, -1.5, w * (0.5 + beam * 0.5), 6);
      }
    }
    drawSmoke(ctx, dust, ms, squash);
    drawStones(ctx, stones, ms / 1000, squash, clamp01(2.4 - (ms / life) * 2.4));
    drawSparks(ctx, sparks, ms / 1000, squash);
  });
}

/** 助走: まわりの光と砂が駒へ吸い込まれる。ms＝助走の長さ（呼ぶ側の時間に合わせる） */
export function playContactCharge({ x, y, cell, squash = 0.74, color, ms: life, track }) {
  if (!(cell > 4) || !(life > 80)) return;
  const bits = Array.from({ length: 34 }, () => ({ a: rnd(0, TAU), r: rnd(1, 2.5), wait: rnd(0, 0.5), s: rnd(0.014, 0.034), up: rnd(-0.1, 0.9) }));
  stage({ x, y, cell, squash, box: [2.7, 2.7, 2.2], life, track }, (ctx, ms, onBoard, upright) => {
    const t = ms / life;
    onBoard();
    const p = 1 - t;
    ctx.globalAlpha = 1;
    drawRing(ctx, 0.25 + p * 0.6, 0.4 + p * 1.9, color, 0.07, 1.1);
    upright();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (const b of bits) {
      const q = clamp01((t - b.wait) / (1 - b.wait));
      if (q <= 0) continue;
      const at = (u) => {
        const r = b.r * (1 - u ** 2.2);
        return [Math.cos(b.a + u * 0.7) * r, Math.sin(b.a + u * 0.7) * r * squash - b.up * (1 - u) - 0.2];
      };
      ctx.beginPath();
      ctx.moveTo(...at(Math.max(0, q - 0.14)));
      ctx.lineTo(...at(q));
      ctx.globalAlpha = Math.min(1, q * 4) * 0.9;
      ctx.strokeStyle = color;
      ctx.lineWidth = b.s * 2.4;
      ctx.stroke();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = b.s * 0.8;
      ctx.stroke();
    }
    ctx.globalAlpha = t * t * 0.85;
    put(ctx, glow(color), 0, -0.15, 0.9 + t * 1.1);
  });
}

/** 突進: 駒の後ろに光の尾と土煙を引く。from → to（ステージ座標）を ms で走る */
export function playContactRush({ from, to, cell, squash = 0.74, color, ms: run, track }) {
  if (!(cell > 4) || !(run > 80)) return;
  const dx = (to.x - from.x) / cell;
  const dy = (to.y - from.y) / cell;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const dust = Array.from({ length: 12 }, (_, i) => ({ at: i / 12, off: rnd(-0.22, 0.22), s: rnd(0.5, 0.95), i: i % 3 }));
  const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
  const side = Math.abs(dx) + 1.4;
  stage({ x: from.x, y: from.y, cell, squash, box: [side, Math.max(0, -dy) + 1.4, Math.max(0, dy) + 1.4], life: run + 260, track }, (ctx, ms, onBoard, upright) => {
    upright();
    const head = ease(clamp01(ms / run));
    const tail = ease(clamp01((ms - 150) / run));
    const out = clamp01(1 - (ms - run) / 260);
    for (const d of dust) {
      const age = (head - d.at) * 1.6;
      if (age <= 0) continue;
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.42 * out * clamp01(1.2 - age);
      put(ctx, smoke(d.i), dx * d.at + nx * d.off, dy * d.at + ny * d.off + 0.12 - age * 0.12, d.s * (0.6 + age * 0.6));
    }
    const hx = dx * head;
    const hy = dy * head;
    ctx.globalCompositeOperation = "lighter";
    for (const [w, a, style] of [[0.62, 0.32, color], [0.34, 0.6, color], [0.13, 0.95, "#ffffff"]]) {
      ctx.beginPath(); // 先が太く、後ろへ細くなる尾
      ctx.moveTo(dx * tail, dy * tail);
      ctx.lineTo(hx + nx * w, hy + ny * w - 0.12);
      ctx.lineTo(hx - nx * w, hy - ny * w - 0.12);
      ctx.closePath();
      ctx.globalAlpha = a * out * Math.min(1, ms / 90);
      ctx.fillStyle = style;
      ctx.fill();
    }
    ctx.globalAlpha = 0.8 * out * head;
    put(ctx, glow(color), hx, hy - 0.12, 1.7);
  });
}

/**
 * 衝突。x, y: ぶつかった点（ステージ座標） / dir: 突進の向き（盤の平面の角度・ラジアン）
 * track: いまのぶつかった点を返す関数（この演出の途中で、寄っていたカメラが元へ戻る）
 * 火花と土煙は**突進の向きへ**強く飛ぶ＝どちらがどちらを弾いたのかが絵で分かる。
 */
export function playContactClash({ x, y, cell, squash = 0.74, color, dir, track }) {
  if (!(cell > 4)) return;
  const pick = (i) => (i % 4 === 3 ? "#ffd9a0" : color); // 火花の一部は鉄を打った時の色
  const front = (w) => () => dir + (Math.random() + Math.random() - 1) * w;
  const life = 1250;
  const cracks = Array.from({ length: 12 }, (_, i) => {
    const off = ((i / 12) * 2 - 1) * Math.PI + rnd(-0.18, 0.18);
    return { lines: makeCrack(dir + off, 0.55 + 2.5 * clamp01(Math.cos(off)) + rnd(0, 0.5)), color };
  });
  const sparks = [...makeSparks(90, front(0.95), [5, 19], [0.4, 5.6], [0.25, 0.85], pick), ...makeSparks(34, () => rnd(0, TAU), [2, 9], [1, 6.4], [0.25, 0.7], pick)];
  const stones = makeStones(30, front(1.5), [2, 8], [1.6, 5.6], [0.03, 0.095]);
  const dust = [...makeSmoke(16, front(1), [0.9, 3], [1.1, 2.3], 0.85, [650, 1150], pick), ...makeSmoke(12, (i) => (TAU * i) / 12, [0.6, 1.7], [0.9, 1.6], 0.7, [520, 950], pick)];
  const rays = Array.from({ length: 11 }, () => ({ a: rnd(0, TAU), l: rnd(1.6, 3.6), w: rnd(0.05, 0.16) }));
  shakeBoard(cell * 0.2, 320);

  stage({ x, y, cell, squash, box: [4.8, 4.4, 4.2], life, track }, (ctx, ms, onBoard, upright) => {
    onBoard();
    drawCracks(ctx, cracks, ms, life, 0.1, 90);
    for (let k = 0; k < 3; k++) {
      const p = (ms - k * 70) / (520 + k * 90);
      drawRing(ctx, p, 0.25 + (1 - (1 - p) ** 3.4) * (4.3 - k * 0.7), k === 1 ? "#ffffff" : color, 0.17 - k * 0.04, 1 - k * 0.3);
    }
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = clamp01(1 - ms / 520) ** 2 * 0.9;
    put(ctx, glow(color), 0, 0, 8.4);
    if (ms < 460) {
      ctx.globalAlpha = (1 - ms / 460) * (Math.random() < 0.25 ? 0.3 : 1);
      drawBolts(ctx, 6, 0.2, 1.4, 3.6, pick);
    }
    upright();
    drawSmoke(ctx, dust, ms, squash);
    drawStones(ctx, stones, ms / 1000, squash, clamp01(2.4 - (ms / life) * 2.4));
    drawSparks(ctx, sparks, ms / 1000, squash);
    // ぶつかった点の白い星: 四方へ伸びる光条と、横に長いレンズの光
    const star = clamp01(1 - ms / 260);
    if (star > 0) {
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "#ffffff";
      for (const r of rays) {
        const l = r.l * (0.35 + 0.65 * (1 - star ** 3));
        const c = Math.cos(r.a);
        const s = Math.sin(r.a);
        ctx.globalAlpha = star * 0.75;
        ctx.beginPath();
        ctx.moveTo(-s * r.w * star, -0.2 + c * r.w * star);
        ctx.lineTo(c * l, s * l - 0.2);
        ctx.lineTo(s * r.w * star, -0.2 - c * r.w * star);
        ctx.fill();
      }
      ctx.globalAlpha = star;
      put(ctx, glow(color), 0, -0.2, 9 * (0.5 + star * 0.5), 0.55 * star);
      put(ctx, glow(color), 0, -0.2, 2.6 * (0.6 + star * 0.4));
    }
  });
}

/**
 * 山札を切る見せ場の光（deck-shuffle.js から）。盤に光の輪が灯り、7色の光の帯が札の渦と一緒に回って、
 * 最後に中心へ吸い込まれる。from / whirl / gather / ms: 灯る・回り出す・吸い込む・終わる時刻（ミリ秒）
 */
export function playShuffleAura({ x, y, cell, squash = 0.74, colors, from, whirl, gather, ms: life, isSkipped }) {
  if (!(cell > 4) || !colors?.length) return;
  const motes = Array.from({ length: 110 }, (_, i) => ({
    a: rnd(0, TAU), r: rnd(0.7, 4.1), up: rnd(0.4, 3.8), s: rnd(0.02, 0.055), v: rnd(1.6, 3.4), wait: rnd(0, 500), color: colors[i % colors.length],
  }));
  stage({ x, y, cell, squash, box: [4.8, 5.4, 4.8 * squash], life }, (ctx, ms, onBoard, upright) => {
    if (isSkipped?.()) return;
    const lit = clamp01((ms - from) / 400);
    if (lit <= 0) return;
    const spin = clamp01((ms - whirl) / 300);
    const pull = clamp01((ms - gather) / (life - gather)) ** 1.6; // 0→1 で中心へ吸い込む
    const turn = (Math.max(0, ms - whirl) / 1000) * 5.2;
    onBoard();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = lit * (0.4 + spin * 0.2 + pull * 0.4);
    put(ctx, glow("#dfe6ff"), 0, 0, 6.6 - pull * 3.6);
    // 光の帯: 1本ずつ色が違い、しっぽへ向かって細く薄くなる
    colors.forEach((color, i) => {
      const head = turn * (i % 2 ? -0.8 : 1) + (TAU * i) / colors.length;
      const radius = (2.1 + (i % 4) * 0.52) * (1 - pull * 0.9);
      const way = i % 2 ? 1 : -1;
      ctx.strokeStyle = color;
      for (let k = 0; k < 14; k++) {
        const a = head + way * k * 0.13;
        const f = 1 - k / 14;
        ctx.beginPath();
        ctx.arc(0, 0, radius, Math.min(a, a + way * 0.14), Math.max(a, a + way * 0.14));
        ctx.globalAlpha = spin * f * f * 0.3;
        ctx.lineWidth = 0.6 * f;
        ctx.stroke();
        ctx.globalAlpha = spin * f * f * 0.9;
        ctx.lineWidth = 0.15 * f;
        ctx.stroke();
      }
      ctx.globalAlpha = spin * 0.95;
      put(ctx, glow(color), Math.cos(head) * radius, Math.sin(head) * radius, 1.3);
    });
    // 吸い込まれる光の筋
    if (pull > 0) {
      ctx.lineWidth = 0.05;
      for (const m of motes.slice(0, 40)) {
        const r = m.r * 1.25 * (1 - pull) + 0.3;
        ctx.globalAlpha = Math.sin(pull * Math.PI) * 0.9;
        ctx.strokeStyle = m.color;
        ctx.beginPath();
        ctx.moveTo(Math.cos(m.a) * r, Math.sin(m.a) * r);
        ctx.lineTo(Math.cos(m.a) * (r + 1.3), Math.sin(m.a) * (r + 1.3));
        ctx.stroke();
      }
    }
    // 舞い上がる光の粒
    upright();
    ctx.globalCompositeOperation = "lighter";
    for (const m of thin(motes)) {
      const t = clamp01((ms - from - m.wait) / 700);
      if (t <= 0) continue;
      const a = m.a + turn * 0.35 * m.v * 0.4;
      const r = m.r * (1 - pull);
      const size = m.s * (5 + 2 * Math.sin(ms / 60 + m.a * 9));
      ctx.globalAlpha = t * 0.85;
      put(ctx, glow(m.color), Math.cos(a) * r, Math.sin(a) * r * squash - m.up * t * (1 - pull * 0.8), size);
    }
  });
}
