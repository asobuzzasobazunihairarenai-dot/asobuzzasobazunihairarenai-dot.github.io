// カード専用の見せ場（続き1199）。ファースト7種・エターナル7種だけが持つ、効果の「していること」を光で見せる演出。
// 🔴 色に属性は無い（ユーザー指定）。炎・水・葉などの「物」は描かない。違うのは光の動き方だけ。
//    コノハナサクヤの花びらだけは、桜のカードそのものの絵柄として前から在る物（続き406 の後に足した「手繰り寄せる」演出）を引き継いでいる。
// 🔴 待ち時間は足さない（呼ぶ側は投げっぱなし）。どれも必ず時間で終わる。同じ対局の2回目からは quick（早回し）。
// 座標はステージ座標、長さの単位はマスの幅＝1。盤の向きは席で変わるので、マスや席の位置は必ず呼ぶ側が測って渡す。
import { stage, put, glow, shade, drawCracks, drawSparks, drawRing, makeCrack, makeSparks, thin, rnd, clamp01, TAU } from "./card-impact.js";
import { streak, crestMark } from "./effect-fx.js";

const out3 = (q) => 1 - (1 - clamp01(q)) ** 3;
const smooth = (q) => { const t = clamp01(q); return t * t * (3 - 2 * t); };
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i, i / n));
const any = () => rnd(0, TAU);
const bump = (q) => Math.sin(Math.PI * clamp01(q));
const lit = (ctx) => { ctx.globalCompositeOperation = "lighter"; };

// o: 呼ぶ側から来た物 / box: [左右, 上, 下] / life: 本来の長さ
function show(o, box, life, draw, sharp = 0.75) {
  if (!(o.cell > 4)) return false;
  const fast = o.quick ? 1.7 : 1;
  const area = box[0] * 2 * (box[1] + box[2]) * o.cell * o.cell; // 広い範囲を描く時は、細かさを落とす
  const fine = area > 260000 ? 0.45 : area > 130000 ? 0.6 : sharp;
  return !!stage({ x: o.x, y: o.y, cell: o.cell, squash: o.squash, box, life: life / fast, sharp: fine, track: o.track }, (ctx, ms, onBoard, upright) => {
    lit(ctx);
    draw(ctx, ms * fast, onBoard, upright);
  });
}
const rel = (o, p) => ({ x: (p.x - o.x) / o.cell, y: (p.y - o.y) / o.cell });
const reachBox = (pts, up = 3, side = 1.6, down = 1.4) => [
  Math.max(0, ...pts.map((p) => Math.abs(p.x))) + side,
  Math.max(0, ...pts.map((p) => -p.y)) + up,
  Math.max(0, ...pts.map((p) => p.y)) + down,
];
function crest(ctx, o, x, y, size, alpha) {
  const mark = crestMark(o.name, o.color);
  if (!mark || alpha <= 0) return;
  ctx.globalAlpha = clamp01(alpha) * 0.32; // 後ろの光は弱く（真ん中が白く飛ぶと紋章が読めない）
  put(ctx, glow(o.color), x, y, size * 2.4);
  ctx.globalAlpha = clamp01(alpha);
  put(ctx, mark, x, y, size);
  put(ctx, mark, x, y, size);
}
const sparks = (ctx, bits, ms, squash) => { if (ms > 0) drawSparks(ctx, bits, ms / 1000, squash); }; // 始まる前の粒は描かない
const flash = (ctx, o, q, size) => {
  if (q <= 0 || q >= 1) return;
  ctx.globalAlpha = (1 - q) ** 1.5;
  put(ctx, glow(o.color), 0, 0, size * (0.6 + 0.4 * out3(q)));
};

const SCENES = {
  // フェニックス: 捨て場の下の1枚が、左右へ光を広げながら舞い上がる
  "first-red"(o) {
    const fan = list(26, (i) => ({ side: i % 2 ? 1 : -1, k: (i >> 1) / 12, wait: 240 + (i >> 1) * 22 }));
    const bits = makeSparks(40, any, [1, 5], [3, 9], [0.4, 0.9], (i) => (i % 3 ? o.color : "#ffffff"));
    return show(o, [2.9, 4.6, 1.1], 1300, (ctx, ms, onBoard, upright) => {
      const up = 2.5 * smooth(ms / 720), end = clamp01((1300 - ms) / 360);
      onBoard();
      for (let k = 0; k < 2; k++) drawRing(ctx, (ms - k * 150) / 620, 0.4 + out3((ms - k * 150) / 620) * 1.2, o.color, 0.08, 0.9);
      upright();
      ctx.globalAlpha = end * 0.7;
      put(ctx, glow(o.color), 0, -up / 2, 0.8, up + 1.4);
      for (const p of fan) { // 弧を描いて広がる光の筋
        const q = out3((ms - p.wait) / 520), len = 1.1 + 1.5 * (1 - Math.abs(p.k - 0.45));
        if (q > 0) streak(ctx, o.color, (e) => [p.side * len * Math.sin(e * 1.75) * (0.55 + 0.55 * p.k), -up - (p.k * 1.7 - 0.55) * e - 0.5 * Math.sin(Math.PI * e)], q, 0.95, 0.075, end * (0.5 + 0.5 * p.k), 8);
      }
      crest(ctx, o, 0, -up, 1.25, Math.min(1, ms / 160) * end);
      sparks(ctx, bits, ms - 180, o.squash);
    });
  },
  // ハーベスト: まわりの光を1点へ手繰り寄せ、すくい上げる
  "first-orange"(o) {
    const pull = list(44, () => ({ a: any(), r: rnd(1.6, 2.7), wait: rnd(0, 300), w: rnd(0.04, 0.09), turn: rnd(0.5, 1.3) }));
    return show(o, [3, 3.8, 2.2], 1150, (ctx, ms, onBoard, upright) => {
      onBoard();
      for (let k = 0; k < 3; k++) { const q = (ms - k * 140) / 480; if (q > 0 && q < 1) drawRing(ctx, 0.25, 2.2 * (1 - smooth(q)) + 0.35, o.color, 0.08, bump(q)); }
      upright();
      for (const p of thin(pull)) {
        const q = (ms - p.wait) / 430;
        if (q > 0 && q < 1.2) streak(ctx, o.color, (e) => { const r = p.r * (1 - e ** 1.6), a = p.a + p.turn * e; return [Math.cos(a) * r, Math.sin(a) * r * o.squash]; }, Math.min(1, q), 0.35, p.w, clamp01((1.2 - q) * 4));
      }
      const u = out3((ms - 560) / 420), end = clamp01((1150 - ms) / 300);
      flash(ctx, o, (ms - 540) / 380, 3.4);
      if (u > 0) { ctx.globalAlpha = end; put(ctx, glow(o.color), 0, -1.2 * u, 0.9, 1 + 2.6 * u); crest(ctx, o, 0, -2 * u, 1.05, end); }
    });
  },
  // サフラン: 足元から光が渡っていき、届く2マスの範囲が順に瞬く（o.cells＝範囲のマス。d は何マス先か）
  "first-yellow"(o) {
    const cells = o.cells.map((c) => ({ ...rel(o, c), d: c.d, wait: 90 + c.d * 210 + rnd(0, 60) }));
    return show(o, reachBox(cells, 2.6), 1200, (ctx, ms, onBoard, upright) => {
      upright();
      flash(ctx, o, ms / 320, 2.6);
      for (const c of cells) {
        const q = (ms - c.wait) / 560;
        if (q <= 0 || q >= 1) continue;
        ctx.save();
        ctx.translate(c.x, c.y);
        const s = bump(Math.min(1, q * 1.5));
        ctx.globalAlpha = 1 - q;
        put(ctx, glow(o.color), 0, 0, 1.25, 1.25 * o.squash);
        put(ctx, glow(o.color), 0, -0.5 * out3(q), 0.2, 2.1 * s);
        put(ctx, glow("#ffffff"), 0, -0.35, 1.5 * s, 0.09);
        put(ctx, glow("#ffffff"), 0, -0.35, 0.09, 1.5 * s);
        ctx.scale(1, o.squash);
        drawRing(ctx, q, 0.2 + 0.4 * out3(q), o.color, 0.06, 1);
        ctx.restore();
      }
    });
  },
  // ヴァーディアン: 足元から2本の光が、絡み合いながらほどけて伸びる
  "first-green"(o) {
    const motes = list(34, (i) => ({ a: any(), r: rnd(0.3, 1.3), h: rnd(0.3, 3), wait: 150 + i * 16, s: rnd(0.12, 0.34) }));
    return show(o, [2.2, 4.8, 1.2], 1300, (ctx, ms, onBoard, upright) => {
      const q = smooth(ms / 900), end = clamp01((1300 - ms) / 380);
      onBoard();
      drawRing(ctx, ms / 700, 0.4 + 1.3 * out3(ms / 700), o.color, 0.08, 1);
      upright();
      for (let k = 0; k < 2; k++) for (let j = 0; j < 3; j++) { // 2本の束
        streak(ctx, o.color, (e) => { const a = k * Math.PI + e * 7 + j * 0.16, r = 0.55 * Math.sin(Math.PI * Math.min(1, e * 0.72 + 0.12)) + e * e * 0.75; return [Math.cos(a) * r, -3.9 * e + Math.sin(a) * r * 0.3]; }, q, 0.85, j ? 0.045 : 0.12, end, 30);
      }
      for (const p of thin(motes)) {
        const e = (ms - p.wait) / 620;
        if (e <= 0 || e >= 1) continue;
        ctx.globalAlpha = bump(e) * 0.8;
        put(ctx, glow(o.color), Math.cos(p.a + e) * p.r, -p.h * (0.4 + 0.6 * e), p.s);
      }
      flash(ctx, o, ms / 360, 2.6);
    });
  },
  // セレスティア: 狙われた人ごとに、静かな光の幕が降りて輪が広がる（o はその人の手札の所）
  "first-blue"(o) {
    const fall = list(38, () => ({ x: rnd(-1.5, 1.5), z: rnd(-0.5, 0.5), wait: rnd(0, 480), h: rnd(2.4, 4), t: rnd(300, 460), w: rnd(0.025, 0.06) }));
    return show(o, [2.6, 4.2, 1.7], 1200, (ctx, ms, onBoard, upright) => {
      const env = bump(ms / 1200);
      onBoard();
      for (let k = 0; k < 4; k++) { const q = (ms - 260 - k * 130) / 640; drawRing(ctx, q, 0.2 + 1.9 * smooth(q), k % 2 ? "#ffffff" : o.color, 0.05, 0.9); }
      upright();
      ctx.globalAlpha = env * 0.55;
      put(ctx, glow(o.color), 0, -1.3, 4, 5);
      for (const p of thin(fall)) {
        const q = (ms - p.wait) / p.t;
        if (q > 0 && q < 1.25) streak(ctx, o.color, (e) => [p.x, p.z - p.h * (1 - e)], Math.min(1, q), 0.5, p.w, clamp01((1.25 - q) * 4));
      }
      crest(ctx, o, 0, -1.7 + 1.5 * smooth(ms / 620), 1.3, env * 1.3);
    });
  },
  // セレナーデ: 途切れた輪が歌うように回りながら寄り添い、1つに閉じる
  "first-pink"(o) {
    const arcs = list(9, (i) => ({ r: 0.75 + (i % 3) * 0.42, a: any(), len: rnd(0.9, 1.9), v: (i % 2 ? 1 : -1) * rnd(2.4, 4.2) }));
    const orbs = list(26, (i) => ({ a: any(), r: rnd(0.5, 1.6), wait: 480 + i * 12, v: rnd(1, 2.6), s: rnd(0.16, 0.42) }));
    return show(o, [2.4, 3.6, 2], 1250, (ctx, ms, onBoard, upright) => {
      const q = smooth(ms / 620), end = clamp01((1250 - ms) / 380);
      onBoard();
      ctx.strokeStyle = o.color;
      for (const p of arcs) {
        const r = p.r * (1 - 0.35 * q) + (1 - q) * 0.75, a = p.a + p.v * (1 - q), len = p.len + (TAU - p.len) * q ** 3;
        for (const [w, al, style] of [[0.2, 0.22, o.color], [0.065, 0.85, o.color], [0.02, 0.9, "#ffffff"]]) {
          ctx.globalAlpha = Math.min(1, ms / 140) * end * al; ctx.strokeStyle = style; ctx.lineWidth = w;
          ctx.beginPath(); ctx.arc(0, 0, r, a, a + len); ctx.stroke();
        }
      }
      drawRing(ctx, (ms - 600) / 560, 0.7 + 1.3 * out3((ms - 600) / 560), "#ffffff", 0.07, 1);
      upright();
      flash(ctx, o, (ms - 580) / 420, 3.4);
      for (const p of thin(orbs)) {
        const e = (ms - p.wait) / 560;
        if (e <= 0 || e >= 1) continue;
        ctx.globalAlpha = bump(e) * 0.85;
        put(ctx, glow(o.color), Math.cos(p.a + e) * p.r, Math.sin(p.a + e) * p.r * o.squash - p.v * smooth(e), p.s);
      }
    });
  },
  // ディメンション: 足元へ空間が吸い込まれ、間を飛ばした2マス先に出口が開く（o.cells の d === 2 が出口）
  "first-purple"(o) {
    const doors = o.cells.filter((c) => c.d === 2).map((c) => ({ ...rel(o, c), wait: 470 + rnd(0, 120) }));
    const swirl = list(30, () => ({ a: any(), r: rnd(0.9, 1.7), wait: rnd(0, 240), w: rnd(0.04, 0.08) }));
    return show(o, reachBox(doors, 2.4), 1250, (ctx, ms, onBoard, upright) => {
      upright();
      const hole = bump(ms / 900);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = hole;
      put(ctx, shade(), 0, 0, 1.9 * hole, 1.9 * hole * o.squash);
      lit(ctx);
      for (const p of thin(swirl)) {
        const q = (ms - p.wait) / 420;
        if (q > 0 && q < 1.2) streak(ctx, o.color, (e) => { const r = p.r * (1 - e ** 1.4) + 0.12, a = p.a + 3.4 * e; return [Math.cos(a) * r, Math.sin(a) * r * o.squash]; }, Math.min(1, q), 0.4, p.w, clamp01((1.2 - q) * 4));
      }
      flash(ctx, o, (ms - 420) / 260, 2.4);
      for (const c of doors) {
        const q = (ms - c.wait) / 640;
        if (q <= 0 || q >= 1) continue;
        const wide = out3(q * 2.2);
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = (1 - q) * 0.9;
        put(ctx, shade(), 0, 0, 1.15 * wide, 1.15 * wide * o.squash);
        lit(ctx);
        ctx.globalAlpha = 1 - q;
        put(ctx, glow(o.color), 0, 0, 1.7 * wide, 1.7 * wide * o.squash);
        put(ctx, glow(o.color), 0, -0.6 * wide, 0.34, 2.6 * wide);
        ctx.scale(1, o.squash);
        drawRing(ctx, q, 0.48 * wide, o.color, 0.075, 1.3);
        drawRing(ctx, q, 0.3 * wide, "#ffffff", 0.04, 1);
        ctx.restore();
      }
    });
  },
  // ワイナウエア《紅色の雨》: 選んだマスへ、紅い光の筋が降りそそいで砕く
  "eternal-red"(o) {
    const rain = list(64, (i) => ({ x: rnd(-0.75, 0.75), z: rnd(-0.4, 0.4), wait: i * 9, h: rnd(4, 5.4), t: rnd(150, 230), w: rnd(0.05, 0.12) }));
    const cracks = list(9, (i, k) => ({ lines: makeCrack(k * TAU + rnd(-0.2, 0.2), rnd(0.9, 1.8)), color: o.color }));
    const bits = makeSparks(70, any, [2, 9], [3, 10], [0.4, 0.9], (i) => (i % 4 ? o.color : "#ffffff"));
    return show(o, [3, 5.6, 2], 1500, (ctx, ms, onBoard, upright) => {
      const hit = Math.max(0, ms - 170);
      onBoard();
      drawCracks(ctx, cracks, hit, 1250, 0.11, 420);
      lit(ctx);
      for (let k = 0; k < 4; k++) { const q = (hit - k * 150) / 460; drawRing(ctx, q, 0.3 + 1.6 * out3(q), k % 2 ? "#ffffff" : o.color, 0.07, 0.9); }
      upright();
      const heat = Math.min(1, hit / 160) * clamp01((1350 - ms) / 620);
      ctx.globalAlpha = heat * 0.85;
      put(ctx, glow(o.color), 0, 0, 3.4, 2.6);
      ctx.globalAlpha = heat * 0.45;
      put(ctx, glow(o.color), 0, -2.4, 2, 6);
      for (const p of thin(rain)) {
        const q = (ms - p.wait) / p.t;
        if (q > 0 && q < 1.35) streak(ctx, o.color, (e) => [p.x + 0.9 * (1 - e), p.z - p.h * (1 - e)], Math.min(1, q), 0.45, p.w, clamp01((1.35 - q) * 3));
      }
      sparks(ctx, bits, hit, o.squash);
    });
  },
  // マルメゴ《果実の提案》: 4つの光がひとつずつ生まれ、誘うように巡ってから、ひとつに重なる
  "eternal-orange"(o) {
    return show(o, [2.6, 4.2, 1.5], 1500, (ctx, ms, onBoard, upright) => {
      onBoard();
      drawRing(ctx, ms / 760, 0.4 + 1.5 * out3(ms / 760), o.color, 0.09, 1);
      upright();
      const close = smooth((ms - 980) / 260), end = clamp01((1500 - ms) / 260);
      ctx.globalAlpha = bump(ms / 1400) * 0.5;
      put(ctx, glow(o.color), 0, -1.5, 3.8, 4.2);
      for (let i = 0; i < 4; i++) {
        const born = clamp01((ms - i * 130) / 260);
        if (born <= 0) continue;
        const at = (t) => { const a = (TAU * i) / 4 + t / 330, r = 1.35 * out3((t - i * 130) / 420) * (1 - close); return [Math.cos(a) * r, -1.6 * out3((t - i * 130) / 420) + Math.sin(a) * r * 0.38]; };
        for (let k = 5; k >= 0; k--) { // 残像
          const [x, y] = at(Math.max(i * 130, ms - k * 26));
          ctx.globalAlpha = born * end * (k ? 0.24 * (1 - k / 6) : 1);
          put(ctx, glow(o.color), x, y, (k ? 0.85 : 1.15 + 0.12 * Math.sin(ms / 70 + i)) * born);
        }
        const [x, y] = at(ms);
        ctx.globalAlpha = born * end;
        put(ctx, glow("#ffffff"), x - 0.1, y - 0.12, 0.34);
      }
      const q = (ms - 1210) / 290;
      if (q > 0) { ctx.globalAlpha = 1 - clamp01(q); put(ctx, glow(o.color), 0, -1.6, 2 + 2.6 * out3(q)); }
    });
  },
  // ドムス・ネロ《富豪の威厳》: 使った人から光の柱が立ち、全員へ分け与えられる（o.seats＝ほかの人の手札の所）
  "eternal-yellow"(o) {
    const seats = o.seats.map((s) => rel(o, s));
    const glints = list(26, () => ({ a: any(), r: rnd(0.2, 1.3), h: rnd(0, 3.2), wait: rnd(60, 700), s: rnd(0.5, 1.1) }));
    return show(o, reachBox(seats, 4.4, 1.8, 1.8), 1450, (ctx, ms, onBoard, upright) => {
      const up = out3(ms / 260), end = clamp01((1450 - ms) / 420);
      onBoard();
      for (let k = 0; k < 2; k++) drawRing(ctx, (ms - k * 160) / 620, 0.4 + 1.5 * out3((ms - k * 160) / 620), o.color, 0.08, 1);
      upright();
      ctx.globalAlpha = end * 0.9;
      put(ctx, glow(o.color), 0, -1.7 * up, 1.1, 5 * up);
      put(ctx, glow("#ffffff"), 0, -1.4 * up, 0.28, 3.8 * up);
      crest(ctx, o, 0, -0.4, 1.4, end * up);
      for (const p of thin(glints)) {
        const q = (ms - p.wait) / 230;
        if (q <= 0 || q >= 1) continue;
        ctx.globalAlpha = 1;
        const x = Math.cos(p.a) * p.r, s = p.s * bump(q);
        put(ctx, glow(o.color), x, -p.h, s, 0.09);
        put(ctx, glow(o.color), x, -p.h, 0.09, s);
      }
      for (const s of seats) {
        const far = Math.hypot(s.x, s.y), high = Math.min(3, 1 + far * 0.18), q = (ms - 260) / 520;
        for (let j = -1; j < 2; j++) if (q > 0 && q < 1.5) streak(ctx, o.color, (e) => { const k = smooth(e); return [s.x * k + j * 0.22 * bump(e), s.y * k - (high + j * 0.3) * bump(e)]; }, Math.min(1, q), 0.55, j ? 0.05 : 0.15, clamp01((1.5 - q) * 3), 16);
        const e = (ms - 740) / 520;
        if (e <= 0 || e >= 1) continue;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.globalAlpha = 1 - e;
        put(ctx, glow(o.color), 0, 0, 2.2);
        ctx.scale(1, o.squash);
        drawRing(ctx, e, 0.3 + 1.1 * out3(e), o.color, 0.08, 1);
        ctx.restore();
      }
    });
  },
  // マンズウッド《永久の生命力》: 鼓動のように2度打ち、光の輪が次々に浮かび上がっていく（草木の形にはしない）
  "eternal-green"(o) {
    const beats = [0, 150, 560, 710];
    const motes = list(48, (i) => ({ a: any(), r: rnd(0.3, 1.5), h: rnd(1.4, 4), wait: rnd(80, 760), s: rnd(0.14, 0.42), turn: rnd(-1.6, 1.6), white: i % 5 === 0 }));
    return show(o, [2.8, 5, 1.8], 1450, (ctx, ms, onBoard, upright) => {
      const end = clamp01((1450 - ms) / 480);
      onBoard();
      for (const t of beats) drawRing(ctx, (ms - t) / 620, 0.3 + 2 * out3((ms - t) / 620), o.color, 0.09, 1);
      upright();
      const throb = Math.max(0, ...beats.map((t) => (ms > t ? 1 - (ms - t) / 260 : 0)));
      ctx.globalAlpha = end * (0.35 + 0.5 * throb);
      put(ctx, glow(o.color), 0, -1.3, 2.4 + throb, 5);
      for (let k = 0; k < 7; k++) { // 浮かび上がる輪
        const q = (ms - 90 - k * 105) / 760;
        if (q <= 0 || q >= 1) continue;
        ctx.save();
        ctx.translate(0, -4 * smooth(q));
        ctx.scale(1, 0.34);
        drawRing(ctx, 0.25, 1.05 + 0.3 * Math.sin(k * 2 + ms / 260) - 0.45 * q, o.color, 0.08, bump(q) * 1.4);
        ctx.restore();
      }
      for (const p of thin(motes)) {
        const q = (ms - p.wait) / 640;
        if (q <= 0 || q >= 1) continue;
        ctx.globalAlpha = bump(q);
        put(ctx, glow(p.white ? "#ffffff" : o.color), Math.cos(p.a + p.turn * q) * p.r, Math.sin(p.a + p.turn * q) * p.r * 0.4 - p.h * smooth(q), p.s);
      }
      crest(ctx, o, 0, -1.3, 1.5 + 0.25 * throb, end * smooth((ms - 120) / 320));
    });
  },
  // プリドゥエン《神秘の航路》: 山から選んだマスへ、床の上に光の道が渡り、着いた所に波紋が立つ（o.from＝山）
  "eternal-blue"(o) {
    const f = rel(o, o.from), far = Math.hypot(f.x, f.y) || 1, nx = -f.y / far, ny = f.x / far;
    const bow = Math.min(1.3, far * 0.16);
    const lanes = list(9, (i) => ({ j: (i - 4) / 4, w: i === 4 ? 0.13 : rnd(0.03, 0.06), p: any() }));
    const twinkle = list(30, () => ({ e: Math.random(), j: rnd(-1, 1), s: rnd(0.25, 0.6) }));
    const at = (e, j, sway = 0) => { const k = 1 - e, side = Math.sin(Math.PI * e) * bow + (j * 0.38 + sway) * Math.sin(Math.PI * Math.min(1, e * 1.05)); return [f.x * k + nx * side, f.y * k + ny * side]; };
    return show(o, reachBox([f], 2.2, 2, 2), 1450, (ctx, ms, onBoard, upright) => {
      const q = smooth(ms / 620), end = clamp01((1450 - ms) / 520);
      upright();
      for (const p of lanes) streak(ctx, o.color, (e) => at(e, p.j, 0.1 * Math.sin(e * 9 + p.p - ms / 160)), q, 1, p.w, end * 0.8, 20);
      for (const t of thin(twinkle)) {
        const e = (ms - t.e * 620) / 420;
        if (e <= 0 || e >= 1) continue;
        const [x, y] = at(t.e, t.j);
        ctx.globalAlpha = 1;
        put(ctx, glow("#ffffff"), x, y, t.s * bump(e), 0.06);
        put(ctx, glow(o.color), x, y, 0.06, t.s * bump(e));
      }
      onBoard();
      for (let k = 0; k < 4; k++) { const e = (ms - 560 - k * 130) / 640; drawRing(ctx, e, 0.2 + 1.5 * smooth(e), k % 2 ? "#ffffff" : o.color, 0.06, 1); }
      upright();
      flash(ctx, o, (ms - 560) / 420, 2.8);
      crest(ctx, o, 0, 0, 1.2, end * smooth((ms - 560) / 160) * 0.9);
    });
  },
  // コノハナサクヤ《恋の訪れ》: 花びらが相手（o.from）を包み、手を引くように、あなたの隣（o）へ流れる
  "eternal-pink"(o) {
    const f = rel(o, o.from);
    const petals = list(74, (i) => ({ a: any(), r: rnd(0.45, 1.05), h: rnd(0, 1.5), wait: rnd(0, 430), t: rnd(560, 760), s: rnd(0.1, 0.19), spin: rnd(-7, 7), side: rnd(-0.55, 0.55), white: i % 4 === 0 }));
    return show(o, reachBox([f], 3.2, 2, 1.8), 1500, (ctx, ms, onBoard, upright) => {
      upright();
      const wrap = bump(ms / 700), come = smooth((ms - 300) / 480);
      ctx.globalAlpha = wrap * 0.7;
      put(ctx, glow(o.color), f.x, f.y - 0.4, 2.8);
      ctx.globalAlpha = come * clamp01((1500 - ms) / 480) * 0.7;
      put(ctx, glow(o.color), 0, -0.3, 2.8);
      if (ms > 260) streak(ctx, o.color, (e) => [f.x * (1 - e), f.y * (1 - e) - 0.9 * bump(e)], come, 0.7, 0.1, clamp01((1200 - ms) / 420) * 0.8, 16);
      for (const p of thin(petals)) {
        const q = (ms - 200 - p.wait) / p.t, e = smooth(q), a = p.a + ms / 260, r = p.r * (q > 1 ? 1 + (q - 1) * 0.6 : 1 - 0.25 * bump(q));
        const x = f.x * (1 - e) + Math.cos(a) * r * (1 - 0.5 * bump(e)) + p.side * bump(e), y = f.y * (1 - e) + Math.sin(a) * r * o.squash - p.h - 0.7 * bump(e);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = Math.min(1, ms / 200) * clamp01((1500 - ms) / 420);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.a + (p.spin * ms) / 1000);
        ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(p.a + ms / 210))); // ひらひら
        ctx.fillStyle = p.white ? "#fff2f7" : o.color;
        ctx.beginPath();
        ctx.moveTo(0, p.s);
        ctx.bezierCurveTo(p.s * 1.1, p.s * 0.3, p.s * 0.8, -p.s, p.s * 0.16, -p.s);
        ctx.lineTo(0, -p.s * 0.72);
        ctx.lineTo(-p.s * 0.16, -p.s);
        ctx.bezierCurveTo(-p.s * 0.8, -p.s, -p.s * 1.1, p.s * 0.3, 0, p.s);
        ctx.fill();
        ctx.restore();
      }
      lit(ctx);
      onBoard();
      drawRing(ctx, (ms - 760) / 600, 0.3 + 1.2 * out3((ms - 760) / 600), o.color, 0.08, 1);
    });
  },
  // ゲンテクニーク《遺伝子組み換え》: 2本の光の鎖が組み合わさって立ち上がり、途中で組み替わる
  "eternal-purple"(o) {
    const N = 26;
    const bits = makeSparks(44, any, [2, 7], [2, 7], [0.4, 0.8], (i) => (i % 3 ? o.color : "#ffffff"));
    return show(o, [2.4, 4.7, 1.5], 1500, (ctx, ms, onBoard, upright) => {
      const grow = smooth(ms / 560), swap = smooth((ms - 620) / 320), end = clamp01((1500 - ms) / 340);
      onBoard();
      drawRing(ctx, ms / 620, 0.3 + 1.2 * out3(ms / 620), o.color, 0.08, 1);
      drawRing(ctx, (ms - 900) / 560, 0.3 + 1.7 * out3((ms - 900) / 560), "#ffffff", 0.07, 1);
      upright();
      ctx.globalAlpha = end * 0.5;
      put(ctx, glow(o.color), 0, -1.8 * grow, 2.4, 4.8 * grow);
      const at = (k, s) => { const a = k * 8.5 + ms / 190 + s * Math.PI * (1 + swap), r = 0.72 * (1 - 0.75 * bump(swap)); return [Math.cos(a) * r, -3.7 * k, Math.sin(a)]; };
      for (let i = 0; i <= N; i++) {
        const k = i / N;
        if (k > grow) break;
        const a = at(k, 0), b = at(k, 1);
        if (i % 2 === 0) { // 2本をつなぐ段
          ctx.globalAlpha = end * 0.55 * (1 - bump(swap));
          ctx.strokeStyle = o.color; ctx.lineWidth = 0.045;
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        }
        for (const [p, c] of [[a, o.color], [b, "#ffffff"]]) { ctx.globalAlpha = end * (0.55 + 0.45 * p[2]); put(ctx, glow(c === "#ffffff" ? "#ffffff" : o.color), p[0], p[1], (c === "#ffffff" ? 0.24 : 0.42) * (1 + 0.35 * p[2])); }
      }
      const q = (ms - 760) / 420;
      if (q > 0 && q < 1) { ctx.globalAlpha = 1 - q; put(ctx, glow(o.color), 0, -1.8, 2 + 2.4 * out3(q)); }
      sparks(ctx, bits, ms - 780, o.squash);
    });
  },
};
export const hasCardScene = (cardId) => Object.hasOwn(SCENES, cardId ?? "");
// 1か所に立つ見せ場は、マスより大きく見せる。ただし上の余白に収まる大きさまで（[望む倍率, 上へ何マス要るか]）
const ROOM = {
  "first-red": [1.4, 4], "first-orange": [1.3, 3.2], "first-green": [1.5, 4.2], "first-pink": [1.5, 3],
  "eternal-red": [1.35, 3.4], "eternal-orange": [1.6, 3.2], "eternal-green": [1.5, 4.4], "eternal-purple": [1.4, 4],
};
export function playCardScene(cardId, o) {
  const room = ROOM[cardId];
  if (!room || !(o.cell > 4)) return SCENES[cardId]?.(o) ?? false;
  const k = Math.min(room[0], Math.max(0.8, (o.y - 20) / (room[1] * o.cell)));
  return SCENES[cardId]({ ...o, cell: o.cell * k, track: () => { const p = o.track?.(); return p && { ...p, cell: p.cell * k }; } });
}
