// 【続き1241】駒の軌跡。駒が動いた跡に、短く残る絵。いつ・誰の駒に出すかは main.js（spawnPieceMoveTrail）が決める。
// 🔴 待ち時間は足さない（呼ぶ側は投げっぱなし）。駒より奥でも手前でもなく、通り終わった所にだけ描く。
// 🔴 盤には白いカードも在る。足し算の光は白の上で消えるので、色で塗ってから光を重ねる。
// 座標はステージ座標、長さの単位はマスの幅＝1。着く所を中心に描く。
import { stage, put, glow, thin, rnd, clamp01, TAU } from "./card-impact.js";

const list = (n, f) => Array.from({ length: n }, (_, i) => f(i, i / Math.max(1, n - 1)));
const out3 = (q) => 1 - (1 - clamp01(q)) ** 3;
const 残る = (ms, 出た, 長さ) => clamp01((ms - 出た) / 90) * clamp01(1 - (ms - 出た - 90) / 長さ);
const 七色 = ["#ff3b4e", "#ff9130", "#ffd23c", "#35d07f", "#37b9f5", "#ff86c8", "#a666ff"];

// 道の上の q（0＝出た所、1＝着く所）を、駒が通る時刻。main.js の跳びの曲線に近い形
const 通る時刻 = (o, q) => o.ms * (0.16 + 0.72 * q);

const TRAILS = {
  // 彗星: 白い芯と、色の尾が細く消える
  comet: (o) => {
    const 粒 = list(26, (i, k) => ({ q: k, n: rnd(-0.17, 0.17), r: rnd(0.05, 0.13), d: rnd(-0.12, 0.12) }));
    return (ctx, ms) => {
      const 頭 = clamp01((ms / o.ms - 0.16) / 0.72), 尾 = clamp01((ms - o.ms * 0.55) / 820);
      for (const [c, w, a] of [["#14121c", 0.34, 0.16], [o.color, 0.46, 0.4], [o.color, 0.26, 0.95], ["#ffffff", 0.09, 1]])
        for (let i = 0; i < 16; i++) {
          const k = i / 16, a0 = 尾 + (頭 - 尾) * k, a1 = 尾 + (頭 - 尾) * (k + 1 / 16);
          if (a1 <= a0) continue;
          ctx.globalAlpha = a * (k + 0.06) * clamp01(1.25 - 尾);
          ctx.strokeStyle = c;
          ctx.lineWidth = w * (0.12 + 0.88 * k);
          ctx.beginPath(); ctx.moveTo(...o.at(a0)); ctx.lineTo(...o.at(a1)); ctx.stroke();
        }
      for (const p of thin(粒)) {
        const t0 = 通る時刻(o, p.q), a = 残る(ms, t0, 760);
        if (!a) continue;
        const [x, y] = o.at(p.q, p.n + p.d * out3((ms - t0) / 500));
        ctx.globalAlpha = a; put(ctx, glow(o.color), x, y, p.r * 2.4); put(ctx, glow("#ffffff"), x, y, p.r);
      }
    };
  },
  // 波紋: 通ったマスごとに、水面のような輪が広がる
  ripple: (o) => {
    const 輪 = list(Math.max(2, Math.round(o.len * 1.6) + 1), (i, k) => k);
    return (ctx, ms) => {
      for (const q of 輪) for (let j = 0; j < 2; j++) {
        const e = (ms - 通る時刻(o, q) - j * 130) / 720;
        if (e <= 0 || e >= 1) continue;
        const [x, y] = o.at(q), r = 0.12 + 0.5 * out3(e);
        for (const [c, w, a] of [[o.color, 0.075, 0.9], ["#ffffff", 0.024, 0.95]]) {
          ctx.globalAlpha = a * (1 - e) ** 1.2; ctx.strokeStyle = c; ctx.lineWidth = w * (1 - e * 0.5);
          ctx.beginPath(); ctx.ellipse(x, y, r, r * o.squash, 0, 0, TAU); ctx.stroke();
        }
      }
    };
  },
  // 足あと: 左右の足あとが、順に灯って消える
  steps: (o) => {
    const 足 = list(Math.max(3, Math.round(o.len * 3) + 1), (i, k) => ({ q: k * 0.94, 左: i % 2 ? 1 : -1 }));
    return (ctx, ms) => {
      for (const p of 足) {
        const a = 残る(ms, 通る時刻(o, p.q), 900);
        if (!a) continue;
        const [x, y] = o.at(p.q, p.左 * 0.15);
        ctx.globalAlpha = a * 0.7; put(ctx, glow(o.color), x, y, 0.8, 0.8 * o.squash);
        ctx.save(); ctx.translate(x, y); ctx.scale(1, o.squash); ctx.rotate(o.角 + p.左 * 0.12);
        for (const [c, m, al] of [["#14121c", 2.05, 0.5], [o.color, 1.75, 1], ["#ffffff", 1.1, 0.9]]) {
          ctx.globalAlpha = a * al; ctx.fillStyle = c;
          ctx.beginPath(); ctx.ellipse(0.05, 0, 0.088 * m, 0.05 * m, 0, 0, TAU); ctx.fill();
          ctx.beginPath(); ctx.ellipse(-0.14, 0, 0.04 * m, 0.036 * m, 0, 0, TAU); ctx.fill();
        }
        ctx.restore();
      }
    };
  },
  // 織り糸: 2本の光が編み合わさって、ほどける
  weave: (o) => {
    const 点 = Math.max(18, Math.round(o.len * 16));
    return (ctx, ms) => {
      const 頭 = clamp01((ms / o.ms - 0.16) / 0.72), 後 = clamp01((ms - o.ms) / 760), 幅 = 0.13 + 0.2 * out3(後);
      for (const [向, c] of [[1, o.color], [-1, "#ffffff"]])
        for (const [色, w, a] of [["#14121c", 0.1, 0.3], [c, 0.052, 0.95]]) {
          ctx.globalAlpha = a * (1 - 後) ** 1.3; ctx.strokeStyle = 色; ctx.lineWidth = w * (1 - 後 * 0.6);
          ctx.beginPath();
          for (let i = 0; i <= 点; i++) { const q = i / 点; if (q > 頭) break; const [x, y] = o.at(q, 向 * Math.sin(q * o.len * 4.4 + 0.4) * 幅 * Math.sin(Math.PI * clamp01(q * 0.96 + 0.02))); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
          ctx.stroke();
        }
    };
  },
  // 星くず: 小さな星が、通り道にこぼれて瞬く
  stars: (o) => {
    const 星 = list(Math.round(12 + o.len * 9), (i, k) => ({ q: clamp01(k + rnd(-0.04, 0.04)), n: rnd(-0.3, 0.3), r: rnd(0.09, 0.23), 遅: rnd(0, 160), 長: rnd(520, 980), 回: rnd(0, TAU), 白: i % 3 === 0 }));
    return (ctx, ms) => {
      for (const p of thin(星)) {
        const t0 = 通る時刻(o, p.q) + p.遅, a = 残る(ms, t0, p.長);
        if (!a) continue;
        const 齢 = (ms - t0) / 1000, [x, y] = o.at(p.q, p.n), 瞬 = 0.72 + 0.28 * Math.sin(齢 * 17 + p.回), r = p.r * 瞬;
        ctx.globalAlpha = a * 0.75; put(ctx, glow(o.color), x, y + 齢 * 0.1, r * 3.2);
        for (const [c, 倍, al] of [["#14121c", 1.35, 0.4], [p.白 ? "#ffffff" : o.color, 1, 1]]) {
          ctx.globalAlpha = a * al; ctx.fillStyle = c; ctx.beginPath();
          for (let i = 0; i < 8; i++) { const d = (i % 2 ? r * 0.24 : r) * 倍, t = 齢 * 0.9 + p.回 + (i * TAU) / 8; ctx.lineTo(x + Math.cos(t) * d, y + 齢 * 0.1 + Math.sin(t) * d); }
          ctx.closePath(); ctx.fill();
        }
      }
    };
  },
  // 墨: 筆でひと息に引いた線。かすれて消える
  ink: (o) => {
    const 毛 = list(24, (i, k) => ({ n: (k - 0.5) * 0.36, 太: rnd(0.012, 0.034), 始: rnd(0, 0.08), 終: 1 - rnd(0, 0.5) * (i % 3 ? 1 : 0.2), 揺: rnd(-0.02, 0.02) }));
    const 飛 = list(9, () => ({ q: rnd(0.1, 1), n: rnd(-0.36, 0.36), r: rnd(0.012, 0.045) }));
    return (ctx, ms) => {
      const 頭 = clamp01((ms / o.ms - 0.16) / 0.72), a = clamp01(1 - (ms - o.ms - 180) / 780);
      const 線 = (c, 倍, al) => {
        ctx.strokeStyle = c;
        for (const m of 毛) {
          const e = Math.min(頭, m.終); if (e <= m.始) continue;
          ctx.globalAlpha = al * a; ctx.lineWidth = m.太 * 倍; ctx.beginPath();
          for (let i = 0; i <= 14; i++) { const q = m.始 + ((e - m.始) * i) / 14; const [x, y] = o.at(q, m.n * (0.4 + 0.95 * Math.sin(Math.PI * clamp01(q * 0.8 + 0.12)) ** 1.5) * (1 - 0.55 * q) + m.揺 * Math.sin(q * 9)); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
          ctx.stroke();
        }
      };
      線(o.color, 2.2, 0.28); 線("#0c0a12", 1, 0.92);
      ctx.fillStyle = "#0c0a12";
      for (const p of 飛) if (p.q < 頭) { const [x, y] = o.at(p.q, p.n); ctx.globalAlpha = a * 0.85; ctx.beginPath(); ctx.ellipse(x, y, p.r, p.r * o.squash, 0, 0, TAU); ctx.fill(); }
    };
  },
  // 七色の帯: 7本の線が並んで走り、1本ずつほどけて消える
  seven: (o) => (ctx, ms) => {
    七色.forEach((c, j) => {
      const 頭 = clamp01((ms / o.ms - 0.14 - j * 0.012) / 0.72), 尾 = clamp01((ms - o.ms * 0.75 - j * 55) / 560), n = (j - 3) * 0.066;
      if (頭 <= 尾) return;
      const 引く = (色, w, a) => { ctx.globalAlpha = a; ctx.strokeStyle = 色; ctx.lineWidth = w; ctx.beginPath(); for (let i = 0; i <= 10; i++) { const p = o.at(尾 + ((頭 - 尾) * i) / 10, n); i ? ctx.lineTo(...p) : ctx.moveTo(...p); } ctx.stroke(); };
      引く(c, 0.066, 0.95); 引く("#ffffff", 0.014, 0.6);
    });
  },
  // かけら: 小さなキューブがこぼれ、跳ねて転がり、消える
  shards: (o) => {
    const 面 = [["#ffffff", 0.55], ["#ffffff", 0.12], ["#000000", 0.32]]; // 上・左・右の明るさ
    const 欠 = list(Math.round(6 + o.len * 5), (i, k) => ({ q: clamp01(k + rnd(-0.05, 0.05)), n: rnd(-0.12, 0.12), 横: rnd(-0.26, 0.26), 大: rnd(0.07, 0.135), 高: rnd(0.28, 0.6), 回: rnd(-2.4, 2.4), 長: rnd(780, 1100) }));
    return (ctx, ms) => {
      for (const p of 欠) {
        const t0 = 通る時刻(o, p.q), a = 残る(ms, t0, p.長);
        if (!a) continue;
        const e = clamp01((ms - t0) / (p.長 * 0.75)), 跳 = e < 0.55 ? Math.sin((Math.PI * e) / 0.55) : 0.3 * Math.sin((Math.PI * (e - 0.55)) / 0.45);
        const [x, y] = o.at(p.q, p.n + p.横 * out3(e)), R = p.大;
        ctx.globalAlpha = a * 0.3; ctx.fillStyle = "#000000"; ctx.beginPath(); ctx.ellipse(x, y, R * 0.9, R * 0.9 * o.squash, 0, 0, TAU); ctx.fill();
        ctx.save(); ctx.translate(x, y - R * 0.6 - p.高 * Math.max(0, 跳)); ctx.rotate(p.回 * (1 - e) ** 2);
        ctx.globalAlpha = a * 0.55; put(ctx, glow(o.color), 0, 0, R * 5);
        面.forEach(([色, 濃], k) => {
          const h = (m) => { const t = -Math.PI / 2 + (m * Math.PI) / 3; return [Math.cos(t) * R, Math.sin(t) * R]; };
          const 角 = [[5, 0, 1], [5, 4, 3], [1, 2, 3]][k];
          for (const [c, al] of [[o.color, 1], [色, 濃]]) {
            ctx.globalAlpha = a * al; ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(0, 0);
            for (const m of 角) ctx.lineTo(...h(m));
            ctx.closePath(); ctx.fill();
          }
        });
        ctx.restore();
      }
    };
  },
};
/** 描く関数 (ctx, ms) を返す。ショップの見本の絵（tools/make-trail-images.mjs）も、ここから作る */
export function trailPainter(key, { dx, dy, squash, color, ms }) {
  const len = Math.hypot(dx, dy / squash), ux = -dx / len, uy = -dy / squash / len;
  // 盤の平面での横ずれ n を、画面の向きへ直す
  const at = (q, n = 0) => [dx * (1 - q) - uy * n, dy * (1 - q) + ux * n * squash];
  return TRAILS[key]({ color, ms, len, squash, at, 角: Math.atan2(uy, ux) });
}

/** 描けた時だけ true（呼ぶ側は、false なら今までの細い光を出す） */
export function playPieceTrail(key, { from, to, cell, squash = 0.74, color, ms, track }) {
  if (!TRAILS[key] || !(cell > 4)) return false;
  const dx = (from.x - to.x) / cell, dy = (from.y - to.y) / cell;
  if (Math.hypot(dx, dy / squash) < 0.2) return false;
  const draw = trailPainter(key, { dx, dy, squash, color, ms });
  return !!stage({ x: to.x, y: to.y, cell, squash, box: [Math.abs(dx) + 1, Math.max(0, -dy) + 1.2, Math.max(0, dy) + 1], life: ms + 1300, sharp: 0.8, track }, (ctx, now, onBoard, upright) => {
    upright();
    draw(ctx, now);
  });
}
