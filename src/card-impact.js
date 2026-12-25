// カードがマスに叩きつけられた瞬間の演出（続き1158）
// ------------------------------------------------------------------------------------
// 飛び方（すーっ→ピタッ→ストン）は main.js の playCardCellLanding のまま。ここは**着地の後**だけ。
//   強い版: 閃光 → 亀裂 → 光の輪2重 → 稲妻 → 光の柱 → 石の破片と火の粉 → 盤の揺れ
//   軽い版: 閃光・短い亀裂・輪1つ・破片少し（続けて何枚も置く時の2枚目から。テンポを止めない＝#1010）
//
// 🔴 **裏向きの札の色は絶対に使わない。** 通常カードの裏は全色共通なので、色で光らせると
//   伏せた札の色がばれる（続き1158 まで色の粒がそうなっていた）。色を決めるのは呼ぶ側。
// 🔴 揺らすのは **WebGL の板だけ**。盤の DOM を揺らすと、直後に始まる次の演出が
//   揺れている最中の位置を測ってしまい、駒や札がずれた所へ飛ぶ。
// ⚠ 葉（crash-blackbox だけに依存）。
import { effectCanvasDpr } from "./crash-blackbox.js";

const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
let shaking = null;

function shakeBoard(px) {
  const canvas = document.getElementById("board-3d-canvas");
  if (!canvas?.animate) return;
  try {
    shaking?.cancel();
    shaking = canvas.animate(
      [[0, 0], [-0.4, 1], [0.7, -0.6], [-0.5, 0.35], [0.2, -0.2], [0, 0]].map(([x, y]) => ({ transform: `translate(${x * px}px, ${y * px}px)` })),
      { duration: 240, easing: "ease-out" },
    );
  } catch (err) {
    /* 揺れなくても困らない */
  }
}

// 札の縁から外へ走る折れ線。盤の平面の上の座標（1.0＝マスの幅）で持つ。
function makeCrack(angle, length) {
  const edge = 0.47 / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
  const points = [];
  const steps = Math.max(4, Math.round(length * 7));
  let a = angle;
  let x = Math.cos(angle) * edge;
  let y = Math.sin(angle) * edge;
  for (let i = 0; i <= steps; i++) {
    points.push([x, y]);
    a = angle + rnd(-0.62, 0.62);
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

function strokePart(ctx, points, grow) {
  const last = (points.length - 1) * grow;
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i <= Math.floor(last); i++) ctx.lineTo(points[i][0], points[i][1]);
  const i = Math.floor(last);
  if (i < points.length - 1) {
    const f = last - i;
    ctx.lineTo(points[i][0] + (points[i + 1][0] - points[i][0]) * f, points[i][1] + (points[i + 1][1] - points[i][1]) * f);
  }
  ctx.stroke();
}

/**
 * x, y: 着地の中心（ステージ座標） / cell: マスの幅（ステージ座標） / squash: 盤の傾きによる縦の潰れ
 * colors: 光の色（"#rrggbb" を1つ以上。虹は7つ） / strong: 強い版か
 */
export function playCardImpact({ x, y, cell, squash = 0.74, colors, strong = true }) {
  if (!(cell > 4) || !colors?.length) return;
  const reach = strong ? 3.8 : 1.9; // 中心から端まで（マス何個ぶん）
  const w = Math.ceil(cell * reach * 2);
  const h = Math.ceil(cell * reach * 2 * 0.95);
  const canvas = document.createElement("canvas");
  canvas.className = "card-impact-canvas";
  const dpr = effectCanvasDpr();
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const cy = h * 0.62; // 柱と破片は上へ伸びるので、中心を下寄りに
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  canvas.style.transform = `translate(${x - w / 2}px, ${y - cy}px)`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  document.body.appendChild(canvas);

  const pick = (i) => colors[i % colors.length];
  const crackCount = strong ? 13 : 6;
  const cracks = Array.from({ length: crackCount }, (_, i) => ({
    lines: makeCrack((TAU * i) / crackCount + rnd(-0.2, 0.2), strong ? rnd(0.95, 2.5) : rnd(0.4, 0.9)),
    color: pick(i),
  }));
  const stones = Array.from({ length: strong ? 24 : 5 }, () => {
    const a = rnd(0, TAU);
    return { a, r: rnd(0.45, 0.7), v: rnd(0.9, strong ? 2.6 : 1.6), up: rnd(1.6, strong ? 4.4 : 2.6), s: rnd(0.045, strong ? 0.15 : 0.09), spin: rnd(-9, 9), g: Math.round(rnd(96, 176)) };
  });
  const embers = Array.from({ length: strong ? 40 : 7 }, (_, i) => {
    const a = rnd(0, TAU);
    return { a, r: rnd(0.3, 0.6), v: rnd(1.2, strong ? 4 : 2.4), up: rnd(0.8, strong ? 5 : 2.6), s: rnd(0.018, 0.045), color: pick(i) };
  });
  const life = strong ? 1050 : 480;
  const start = performance.now();
  if (strong) shakeBoard(cell * 0.11);

  // 盤の平面の上に描く（1.0＝マスの幅、縦は傾きで潰れる）
  const onBoard = () => ctx.setTransform(cell * dpr, 0, 0, cell * squash * dpr, (w / 2) * dpr, cy * dpr);
  // 立っている物・飛んでいる物（縦は潰さない）
  const upright = () => ctx.setTransform(cell * dpr, 0, 0, cell * dpr, (w / 2) * dpr, cy * dpr);

  const frame = (now) => {
    const ms = Math.max(0, now - start); // 最初のコマは now が start より僅かに前のことがある
    if (ms >= life || !canvas.isConnected) {
      canvas.width = canvas.height = 0; // iOS はこうしないと絵のメモリをすぐ返さない
      canvas.remove();
      return;
    }
    const t = ms / life;
    const sec = ms / 1000;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // 亀裂: 黒い割れ目 → その中が札の色で燃える
    onBoard();
    const grow = Math.min(1, ms / (strong ? 110 : 70));
    const crackFade = t < 0.45 ? 1 : Math.max(0, 1 - (t - 0.45) / 0.55);
    for (const crack of cracks) {
      for (const line of crack.lines) {
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 0.8 * crackFade;
        ctx.strokeStyle = "#08080b";
        ctx.lineWidth = strong ? 0.1 : 0.06;
        strokePart(ctx, line, grow);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.35 * crackFade;
        ctx.strokeStyle = crack.color;
        ctx.lineWidth = strong ? 0.24 : 0.12;
        strokePart(ctx, line, grow);
        ctx.globalAlpha = crackFade;
        ctx.lineWidth = 0.034;
        strokePart(ctx, line, grow);
        ctx.globalAlpha = crackFade * Math.max(0, 1 - t * 2.4);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 0.02;
        strokePart(ctx, line, grow);
      }
    }

    // 光の輪（盤の上を広がる）
    ctx.globalCompositeOperation = "lighter";
    for (let k = 0; k < (strong ? 2 : 1); k++) {
      const p = (ms - k * 90) / (strong ? 560 : 360);
      if (p <= 0 || p >= 1) continue;
      const e = 1 - (1 - p) ** 3;
      ctx.beginPath();
      ctx.arc(0, 0, 0.5 + e * (reach - 0.75), 0, TAU);
      ctx.globalAlpha = (1 - p) * (k ? 0.45 : 0.9);
      ctx.strokeStyle = pick(k * 3);
      ctx.lineWidth = 0.06 + (1 - p) * (strong ? 0.34 : 0.2);
      ctx.stroke();
      ctx.globalAlpha *= 0.8;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 0.025;
      ctx.stroke();
    }

    // 閃光（札の下から漏れる光）
    const flash = Math.max(0, 1 - ms / (strong ? 300 : 170));
    if (flash > 0) {
      const size = strong ? 2.4 : 1.2;
      const g = ctx.createRadialGradient(0, 0, 0.3, 0, 0, size);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.35, pick(0));
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = flash * flash * 0.9;
      ctx.fillStyle = g;
      ctx.fillRect(-size, -size, size * 2, size * 2);
    }

    upright();
    if (strong) {
      // 光の柱
      const beam = ms < 60 ? ms / 60 : Math.max(0, 1 - (ms - 60) / 430);
      if (beam > 0) {
        const g = ctx.createLinearGradient(0, 0.2, 0, -2.3);
        g.addColorStop(0, pick(0));
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = beam * 0.75;
        ctx.fillStyle = g;
        const half = 0.5 * (0.55 + beam * 0.45);
        ctx.fillRect(-half, -2.3, half * 2, 2.5);
        ctx.globalAlpha = beam * 0.6;
        ctx.fillRect(-half * 0.45, -2.3, half * 0.9, 2.5);
      }
      // 稲妻（2コマごとに形が変わる）
      if (ms < 380) {
        onBoard();
        ctx.globalAlpha = (1 - ms / 380) * (Math.random() < 0.25 ? 0.25 : 1);
        for (let i = 0; i < 6; i++) {
          const a = rnd(0, TAU);
          const far = rnd(1.4, 2.8);
          ctx.beginPath();
          for (let k = 0; k <= 7; k++) {
            const r = 0.5 + ((far - 0.5) * k) / 7;
            const aa = a + rnd(-0.16, 0.16);
            ctx.lineTo(Math.cos(aa) * r, Math.sin(aa) * r);
          }
          ctx.strokeStyle = pick(i);
          ctx.lineWidth = 0.09;
          ctx.stroke();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 0.028;
          ctx.stroke();
        }
        upright();
      }
    }

    // 火の粉
    for (const p of embers) {
      const d = p.r + (p.v * (1 - Math.exp(-3.2 * sec))) / 3.2 * 1.6;
      const z = Math.max(0, p.up * sec - 6.5 * sec * sec);
      ctx.globalAlpha = Math.max(0, 1 - t * 1.15);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(Math.cos(p.a) * d, Math.sin(p.a) * d * squash - z, p.s, 0, TAU);
      ctx.fill();
    }
    // 石の破片
    ctx.globalCompositeOperation = "source-over";
    for (const p of stones) {
      const d = p.r + p.v * sec * 0.75;
      const z = Math.max(0, p.up * sec - 8.5 * sec * sec);
      const px = Math.cos(p.a) * d;
      const py = Math.sin(p.a) * d * squash - z;
      const q = p.spin * sec;
      ctx.globalAlpha = Math.min(1, Math.max(0, 2.2 - t * 2.2));
      ctx.fillStyle = `rgb(${p.g},${p.g},${p.g + 5})`;
      ctx.beginPath();
      for (let k = 0; k < 4; k++) {
        const r = p.s * (k % 2 ? 0.65 : 1);
        ctx.lineTo(px + Math.cos(q + (k * TAU) / 4) * r, py + Math.sin(q + (k * TAU) / 4) * r);
      }
      ctx.fill();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
