// 【続き1222】勝利演出の後半: 荒野の祭壇の上で、七色が勝者のキューブへ集まり、脈打ち、白く弾け、勝者が現れる。
// 段の進め方と音は victory-celebration.js が決める。enter → gather → pulse×n → burst → reveal → settle の順に呼んでもらう。
//
// 🔴 「世界に色が戻った」とは見せない（ユーザー確定）。景色は最後まで灰色で、何が起きたかは白い光で隠す。
// 🔴 色に属性は無い。どの色も同じ光の帯・輪・粒にする。
// 【続き1242】舞台は選んでいる背景で変わる（background.js の getVictoryStage が決めて、呼ぶ側が渡す）。光とキューブの動きはどの舞台も同じ。
// ⚠ 葉（card-impact / effect-fx / crash-blackbox だけに依存）。座標は host の中の座標。画面に見えている間、下の盤は休ませてよい。
import { buildCube } from "./hex-cube.js";
import { glow, sprite, taper, rnd, clamp01, TAU } from "./card-impact.js";
import { crestMark } from "./effect-fx.js";

const easeOut = (t) => 1 - (1 - clamp01(t)) ** 3;
const smooth = (t) => { const u = clamp01(t); return u * u * (3 - 2 * u); };
const load = (src) => new Promise((ok) => {
  const img = new Image();
  img.onload = () => (img.decode ? img.decode().then(() => ok(img), () => ok(img)) : ok(img));
  img.onerror = () => ok(null);
  img.src = src;
});
const ALTAR = "assets/world/victory-altar.webp";
let ready = { src: "", img: null }; // 覚えておくのは1枚だけ
export const preloadVictoryFilm = (src = ALTAR) => {
  if (ready.src !== src || !ready.img) {
    const next = { src, img: load(src).then((img) => { if (!img && ready === next) ready = { src: "", img: null }; return img; }) };
    ready = next;
  }
  return ready.img;
};

// 舞い上がる古い本のページ（青の国の舞台だけ）。文字は読めない線で描く。表と、影になった裏の2枚
const page = (dark) =>
  sprite(`vf-page-${dark}`, 96, (c) => {
    const d = c.createLinearGradient(0, 0, 72, 96);
    d.addColorStop(0, dark ? "#8e8168" : "#f4e8c9");
    d.addColorStop(1, dark ? "#5f5647" : "#cdb98d");
    c.fillStyle = d;
    c.beginPath();
    c.translate(12, 0); // 紙は 72x96。正方形の絵の真ん中に置く
    c.moveTo(3, 5); c.lineTo(66, 2); c.lineTo(69, 30); c.lineTo(66, 58); c.lineTo(70, 93); c.lineTo(30, 91); c.lineTo(4, 94); c.lineTo(6, 50);
    c.closePath();
    c.fill();
    c.fillStyle = dark ? "rgba(40,34,26,.35)" : "rgba(84,66,40,.5)";
    for (let i = 0; i < 9; i++) c.fillRect(13, 16 + i * 8, [46, 40, 47, 31, 45, 42, 47, 38, 22][i], 2.2);
  });

// 中心から放射する光の筋（1回だけ描いて、回しながら重ねる）
const rays = (key, count, paint) =>
  sprite(`vfrays${key}`, 640, (g, n) => {
    g.translate(n / 2, n / 2);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + rnd(-0.12, 0.12), w = rnd(0.012, 0.06), len = (n / 2) * rnd(0.6, 1);
      const r = g.createRadialGradient(0, 0, 0, 0, 0, len);
      const c = paint(i);
      r.addColorStop(0, c);
      r.addColorStop(0.35, c);
      r.addColorStop(1, "rgba(0,0,0,0)");
      for (const k of [1, 0.6, 0.3]) {
        g.globalAlpha = 0.3;
        g.fillStyle = r;
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, len, a - w * k, a + w * k);
        g.fill();
      }
    }
  });

// 空間の割れ目。ほぼまっすぐ走り、時々折れて枝分かれする（細かく波打たせると稲妻に見える）
function shatter(angle, length) {
  const line = [[Math.cos(angle) * 0.42, Math.sin(angle) * 0.42]], out = [line];
  let a = angle, [x, y] = line[0];
  for (let i = 0; i < 4; i++) {
    a = angle + rnd(-0.22, 0.22);
    x += (Math.cos(a) * length) / 4;
    y += (Math.sin(a) * length) / 4;
    line.push([x, y]);
    if (i < 3 && Math.random() < 0.55) {
      const b = a + (Math.random() < 0.5 ? -1 : 1) * rnd(0.5, 0.95), l = length * rnd(0.12, 0.3);
      out.push([[x, y], [x + Math.cos(b) * l * 0.5, y + Math.sin(b) * l * 0.5], [x + Math.cos(b + 0.15) * l, y + Math.sin(b + 0.15) * l]]);
    }
  }
  return out;
}

// 縦の光の柱（横に薄れる帯）
const shaft = (color) =>
  sprite(`vfshaft${color}`, 128, (g, n) => {
    for (const [c, w, a] of [[color, 0.5, 0.4], [color, 0.2, 0.8], ["#ffffff", 0.06, 1]]) {
      const r = g.createLinearGradient(n * (0.5 - w), 0, n * (0.5 + w), 0);
      r.addColorStop(0, "rgba(0,0,0,0)");
      r.addColorStop(0.5, c);
      r.addColorStop(1, "rgba(0,0,0,0)");
      g.globalAlpha = a;
      g.fillStyle = r;
      g.fillRect(0, 0, n, n);
    }
  });


/**
 * host: 置く場所 / view: {w,h} / names, colors: 7色の名前と光の色 / own: 勝者の色 / pieceSrc: 駒の絵 / gemSrc: 宝石のキューブの絵（標準の駒の時だけ）
 * 用意できなければ null（呼ぶ側は今までの演出で見せる）。
 */
export async function createVictoryFilm({ host, view, names, colors, own = "#fff0cf", pieceSrc, gemSrc = null, mobile = false, stage = {}, dpr: fixedDpr = 0, over = null, clock = null }) {
  const [plate, gem, piece] = await Promise.all([preloadVictoryFilm(stage.plate).then((img) => img || preloadVictoryFilm()), gemSrc ? load(gemSrc) : null, load(pieceSrc)]);
  if (!plate || !(gem || piece) || !host.isConnected) return null;
  const cube = gem || buildCube(piece);
  const { w: W, h: H } = view;
  const U = Math.min(H / 720, W / 900); // 絵の単位（高さ720の時に1）
  const dpr = fixedDpr || Math.min(mobile ? 1.5 : 1.25, window.devicePixelRatio || 1, 1600 / W);
  const canvas = document.createElement("canvas");
  canvas.className = "vf-canvas";
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return null;
  const C = { x: W / 2, y: H * 0.54 }; // キューブの居場所
  const T = { enter: 0, gather: 0, gatherMs: 1, beats: [], burst: 0, burstMs: 1, reveal: 0, stopped: false };
  // カードの浮かぶ所: 祭壇の上に弧を描く
  const gap = Math.min(150 * U, (W * 0.92) / 7);
  const spots = names.map((_, i) => {
    const o = i - 3;
    return { x: C.x + o * gap, y: H * 0.23 + (o * o) * 11 * U, rot: o * 4.5, size: Math.min(132 * U, gap * 0.9) };
  });
  const floor = H * 0.86;
  const amount = mobile ? 0.6 : 1;
  const motes = Array.from({ length: Math.round(90 * amount) }, (_, i) => ({ c: i % 7, a: rnd(0, TAU), r: rnd(240, 620), wait: rnd(0, 0.55), s: rnd(5, 15) }));
  const embers = Array.from({ length: Math.round(70 * amount) }, (_, i) => ({ c: i % 7, x: rnd(0, 1), u: rnd(0, 1), v: rnd(0.04, 0.13), s: rnd(3, 11), ph: rnd(0, TAU) }));
  // ページは左手前（崩れた大書庫）から舞い上がり、キューブのまわりを巡る
  const pages = stage.pages ? Array.from({ length: Math.round(46 * amount) }, (_, i) => ({ wait: rnd(0, 1.5), way: rnd(1.5, 2.6), a: rnd(0, TAU), r: rnd(0.5, 1.05), v: rnd(0.22, 0.5), s: rnd(20, 44) * (i % 9 ? 1 : 1.7), flip: rnd(1.6, 3.4), ph: rnd(0, TAU), x: rnd(-0.04, 0.16) })) : [];
  const back = stage.back || ["#8d8496", "#262536", "#07080f"];
  const cracks = Array.from({ length: 19 }, (_, i) => ({ lines: shatter((i / 19) * TAU + rnd(-0.12, 0.12), rnd(1.6, 4.6)), color: colors[i % 7] }));
  const white = rays("w", 26, () => "#ffffff"), seven = rays("7", 28, (i) => colors[i % 7]);
  // 使う絵は先に描いておく（出る瞬間に固まらないように、1つずつ間を空けて）
  for (const [i, name] of names.entries()) {
    shaft(colors[i]);
    glow(colors[i]);
    crestMark(name, colors[i]);
    await new Promise((ok) => setTimeout(ok, 8));
  }
  const mark = (x, y, s, sprite_, a) => {
    if (a <= 0.004 || s <= 0) return;
    ctx.globalAlpha = Math.min(1, a);
    ctx.drawImage(sprite_, x - s / 2, y - s / 2, s, s);
  };
  const spin = (img, x, y, s, turn, a) => {
    if (a <= 0.004) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    mark(0, 0, s, img, a);
    ctx.restore();
  };
  const ring = (x, y, r, squash, width, color, a) => {
    if (a <= 0.004 || r <= 0) return;
    ctx.globalAlpha = a;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * squash, 0, 0, TAU);
    ctx.stroke();
  };
  const scene = (zoom) => {
    const k = Math.max(W / plate.width, H / plate.height) * zoom, pw = plate.width * k, ph = plate.height * k;
    // 祭壇の床が下に残るように、下を合わせて寄る
    ctx.drawImage(plate, C.x - pw / 2, H - ph + (ph - H) * 0.12, pw, ph);
  };
  // ページ1枚。くるくる返りながら、裏になった時は影の色になる
  const leaf = (x, y, s, turn, f, a) => {
    if (a <= 0.01) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    ctx.scale(1, Math.abs(f) < 0.06 ? 0.06 : f);
    ctx.globalAlpha = Math.min(1, a);
    ctx.drawImage(page(f < 0), -s / 2, -s / 2, s, s);
    ctx.restore();
  };
  const flyPages = (now, e, g, burst) => {
    ctx.globalCompositeOperation = "source-over";
    for (const p of pages) {
      const u = (e - p.wait) / p.way;
      if (u <= 0) continue;
      const on = smooth(u), a = p.a + e * p.v * (1 + 2.2 * smooth(g)), R = p.r * (1 - 0.5 * smooth(g)) * (1 + 2 * burst);
      const x = (W * p.x) * (1 - on) + (C.x + Math.cos(a) * W * 0.5 * R) * on;
      const y = H * 1.06 * (1 - on) + (C.y - H * 0.06 + Math.sin(a) * H * 0.4 * R) * on - Math.sin(on * Math.PI) * H * 0.1;
      leaf(x, y, p.s * U * (0.7 + 0.3 * on), p.ph + e * 0.5, Math.cos(e * p.flip + p.ph), clamp01(u * 5) * 0.92);
    }
    ctx.globalCompositeOperation = "lighter";
  };
  // i番の光の帯の、u（0=カード 1=キューブ）での位置。渦を巻いて近づく
  const ribbon = (i, side, u) => {
    const s = spots[i], dx = s.x - C.x, dy = (s.y - C.y) * 1.25, e = smooth(u);
    const r = Math.hypot(dx, dy) * (1 - e) + Math.sin(u * Math.PI) * (90 + side * 46) * U;
    const a = Math.atan2(dy, dx) + e * (3.5 + side * 0.9);
    return [C.x + Math.cos(a) * r, C.y + Math.sin(a) * r * 0.72];
  };

  function altar(now) {
    const e = (now - T.enter) / 1000;
    const g = T.gather ? (now - T.gather) / T.gatherMs : 0;
    const last = T.beats[T.beats.length - 1];
    const b = last ? (now - last.at) / 1000 : -1;
    const punch = last ? last.power * Math.exp(-b * 5.5) : 0;
    const charge = clamp01(T.beats.length / 3) * (last ? 1 : 0);
    const shake = punch * 9 * U;
    ctx.save();
    ctx.translate(Math.sin(now / 13) * shake, Math.cos(now / 17) * shake * 0.7);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    const zoom = 1.03 + e * 0.012 + 0.16 * smooth(g) + 0.05 * T.beats.length * (last ? easeOut(b * 4) : 0) + punch * 0.05;
    scene(zoom);
    // 衝撃波が通る所だけ、景色が押し広げられて見える
    if (last && b < 0.7) {
      const r = easeOut(b / 0.7) * W * 0.62, w = 64 * U;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(C.x, C.y, r + w, (r + w) * 0.8, 0, 0, TAU);
      ctx.ellipse(C.x, C.y, Math.max(1, r), Math.max(1, r) * 0.8, 0, 0, TAU);
      ctx.clip("evenodd");
      scene(zoom * 1.045);
      ctx.restore();
    }
    ctx.globalAlpha = clamp01(0.16 + (stage.dim || 0) + (stage.dim == null ? 0.42 : 0.26) * smooth(g) + 0.1 * charge);
    ctx.fillStyle = "#04050b";
    ctx.fillRect(-20, -20, W + 40, H + 40);
    ctx.globalCompositeOperation = "lighter";
    // 7本の柱と、床に落ちる光
    const fall = easeOut(e / 0.42), hold = 1 - smooth(g * 1.6);
    names.forEach((_, i) => {
      const s = spots[i], breathe = 1 + 0.08 * Math.sin(now / 160 + i * 1.7);
      ctx.globalAlpha = 0.62 * fall * hold;
      const w = (52 + 220 * (1 - fall)) * U * breathe;
      if (hold > 0.01) ctx.drawImage(shaft(colors[i]), s.x - w / 2, -10, w, floor + 10);
      ctx.save();
      ctx.translate(s.x, floor);
      ctx.scale(1, 0.24);
      mark(0, 0, 250 * U, glow(colors[i]), 0.5 * fall * hold);
      ctx.restore();
      mark(s.x, s.y, 300 * U, glow(colors[i]), 0.3 * fall * hold);
    });
    if (pages.length) flyPages(now, e, g, T.burst ? clamp01((now - T.burst) / T.burstMs) : 0);
    // 光の帯: カードからキューブへ、渦を巻いて
    if (g > 0 && g < 1.25) {
      names.forEach((_, i) => {
        for (let side = 0; side < 2; side++) {
          const u = g * 1.28 - i * 0.035 - side * 0.05;
          const head = clamp01(u), tail = clamp01(u - 0.42);
          if (head <= 0 || tail >= 1) continue;
          const n = mobile ? 14 : 22;
          const pts = Array.from({ length: n + 1 }, (_, k) => ribbon(i, side, tail + (head - tail) * (k / n)));
          for (const [style, w, a] of [[colors[i], 34, 0.16], [colors[i], 13, 0.7], ["#ffffff", 4, 0.9]]) {
            ctx.strokeStyle = style;
            for (let k = 0; k < n; k++) {
              const q = (k + 1) / n;
              ctx.globalAlpha = a * q;
              ctx.lineWidth = w * U * (side ? 0.55 : 1) * (0.2 + 0.8 * q);
              ctx.beginPath();
              ctx.moveTo(...pts[k]);
              ctx.lineTo(...pts[k + 1]);
              ctx.stroke();
            }
          }
          if (head < 1) mark(pts[n][0], pts[n][1], 74 * U, glow(colors[i]), 0.95);
        }
      });
      for (const p of motes) {
        const u = (g * 1.2 - p.wait) / 0.6;
        if (u <= 0 || u >= 1) continue;
        const r = p.r * U * (1 - smooth(u)), a = p.a + u * 3;
        mark(C.x + Math.cos(a) * r, C.y + Math.sin(a) * r * 0.72, p.s * U * (1 + u), glow(colors[p.c]), Math.sin(u * Math.PI));
      }
    }
    // キューブ
    const full = smooth((g - 0.35) / 0.65);
    const come = easeOut((e - 0.15) / 0.5);
    const beatGrow = T.beats.length ? T.beats.length * 0.09 * easeOut(b * 5) + punch * 0.1 : 0;
    const size = (118 + 92 * full) * U * (0.6 + 0.4 * come) * (1 + beatGrow);
    const y = C.y + (1 - come) * 60 * U + Math.sin(now / 700) * 4 * U;
    if (full > 0) {
      spin(seven, C.x, y, size * (3.2 + 1.9 * charge + punch), now / 5200, (0.22 + 0.34 * charge) * full + punch * 0.25);
      spin(white, C.x, y, size * (2.2 + 2.2 * charge + punch * 1.6), -now / 3900, (0.12 + 0.36 * charge) * full + punch * 0.35);
    }
    mark(C.x, y, size * 2.5, glow(own), (0.25 + 0.4 * full + punch * 0.3) * come);
    names.forEach((_, i) => { // 着いた色から、輪になって回る
      const on = smooth((g * 1.28 - i * 0.035 - 0.9) / 0.12);
      if (on <= 0) return;
      const a = now / 420 + (i * TAU) / 7, r = size * (0.78 + 0.1 * punch);
      mark(C.x + Math.cos(a) * r, y + Math.sin(a) * r * 0.42, size * 0.34, glow(colors[i]), on * 0.95);
      const hit = (g * 1.28 - i * 0.035 - 0.98) * (T.gatherMs / 1000);
      if (hit > 0 && hit < 0.45) ring(C.x, y, size * (0.5 + 1.6 * easeOut(hit / 0.45)), 0.8, 5 * U * (1 - hit / 0.45), colors[i], 0.8 * (1 - hit / 0.45));
    });
    ctx.globalCompositeOperation = "source-over";
    mark(C.x, y, size, cube, come);
    ctx.globalCompositeOperation = "lighter";
    mark(C.x, y, size, cube, (0.25 * full + 0.3 * charge + punch * 0.6) * come); // 内から灼ける
    if (last) {
      mark(C.x, y, size * (0.5 + 0.5 * punch), glow("#ffffff"), 0.35 * charge + punch * 0.5);
      T.beats.forEach((beat) => {
        const q = (now - beat.at) / 760;
        if (q < 0 || q >= 1) return;
        const r = easeOut(q) * W * 0.62;
        ring(C.x, C.y, r, 0.8, 26 * U * (1 - q), own, 0.3 * (1 - q));
        ring(C.x, C.y, r, 0.8, 7 * U * (1 - q), "#ffffff", 0.9 * (1 - q));
        colors.forEach((c, i) => ring(C.x, C.y, r * (0.72 + i * 0.03), 0.8, 4 * U * (1 - q), c, 0.5 * (1 - q)));
      });
    }
    // 最後の脈動: 空間に光のひびが走る
    if (T.beats.length >= 3 || T.burst) {
      const from = T.beats[2]?.at ?? T.burst, grow = easeOut((now - from) / 300), hot = T.burst ? 1 + 3 * clamp01((now - T.burst) / T.burstMs) : 1;
      ctx.save();
      ctx.translate(C.x, y);
      ctx.scale(size * 0.86, size * 0.86);
      for (const [w, a, tint] of [[0.13, 0.2, true], [0.045, 0.55, true], [0.026, 1, false]]) {
        ctx.globalAlpha = a;
        for (const c of cracks) {
          ctx.fillStyle = tint ? c.color : "#ffffff";
          ctx.beginPath();
          c.lines.forEach((line, k) => taper(ctx, line, k ? clamp01(grow * 2 - 1) : grow, w * hot)); // 枝は幹が届いてから
          ctx.fill();
        }
      }
      ctx.restore();
    }
    ctx.restore();
    // 盤から抜けてきた光（入る瞬間）
    const open = 1 - smooth(e / 0.4);
    if (open > 0) {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = open;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
    }
    if (T.burst) {
      const q = clamp01((now - T.burst) / T.burstMs);
      const r = Math.hypot(W, H) * (0.05 + 0.9 * q * q + 0.2 * easeOut(q * 3));
      ctx.globalCompositeOperation = "source-over";
      const d = ctx.createRadialGradient(C.x, C.y, 0, C.x, C.y, r);
      d.addColorStop(0, "#ffffff");
      d.addColorStop(0.62, "rgba(255,255,255,.96)");
      d.addColorStop(1, "rgba(255,255,255,0)");
      ctx.globalAlpha = 1;
      ctx.fillStyle = d;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = smooth((q - 0.45) / 0.5);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
    }
  }

  // 光の中に立つ勝者の後ろ。灰色の荒野も、色の戻った世界も見せない
  const HX = W / 2, HY = H * 0.45, AY = H * 0.63; // AY: 後光の輪の中心（紋章は上半分に並べる）
  function light(now) {
    const e = (now - T.reveal) / 1000;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    const d = ctx.createRadialGradient(HX, HY, 0, HX, HY, Math.hypot(W, H) * 0.62);
    d.addColorStop(0, "#fffaf0");
    d.addColorStop(0.16, "#f3e6cb");
    d.addColorStop(0.34, back[0]);
    d.addColorStop(0.62, back[1]);
    d.addColorStop(1, back[2]);
    ctx.fillStyle = d;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    mark(HX, HY, 1250 * U, glow(own), 0.24);
    spin(seven, HX, HY, Math.hypot(W, H) * 1.25, e * 0.05, 0.55);
    spin(white, HX, HY, Math.hypot(W, H) * 1.05, -e * 0.035, 0.34);
    // 7つの紋章の輪（後光）
    const born = easeOut((e - 0.15) / 0.8), R = 392 * U * (0.72 + 0.28 * born);
    for (const [r, w, a] of [[1, 2.2, 0.75], [0.84, 1.4, 0.55], [1.03, 0.8, 0.5]]) ring(HX, AY, R * r, 1, w * U, "#fff3d6", a * born);
    for (let i = 0; i < 84; i++) { // 輪の目盛り
      const a = (i / 84) * TAU - e * 0.06, l = i % 12 === 0 ? 0.075 : 0.03;
      ctx.globalAlpha = 0.5 * born;
      ctx.lineWidth = 1.4 * U;
      ctx.strokeStyle = "#fff3d6";
      ctx.beginPath();
      ctx.moveTo(HX + Math.cos(a) * R, AY + Math.sin(a) * R);
      ctx.lineTo(HX + Math.cos(a) * R * (1 - l), AY + Math.sin(a) * R * (1 - l));
      ctx.stroke();
    }
    names.forEach((name, i) => {
      const a = -Math.PI / 2 + (i - 3) * 0.475 * (0.6 + 0.4 * born), on = easeOut((e - 0.25 - i * 0.05) / 0.4);
      const x = HX + Math.cos(a) * R, y = AY + Math.sin(a) * R, s = 88 * U * (1.5 - 0.5 * on);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.86 * on;
      ctx.fillStyle = "#0b0c18";
      ctx.beginPath();
      ctx.arc(x, y, s * 0.5, 0, TAU);
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ring(x, y, s * 0.5, 1, 3 * U, colors[i], on);
      mark(x, y, s * 1.5, glow(colors[i]), 0.22 * on);
      const m = crestMark(name, colors[i]);
      if (m) { mark(x, y, s * 0.92, m, on); mark(x, y, s * 0.92, m, on * 0.6); }
    });
    if (pages.length) { // 弾けたページが、勝者のまわりへゆっくり降りてくる
      ctx.globalCompositeOperation = "source-over";
      for (const p of pages) {
        const u = (p.ph / TAU + e * p.v * 0.22) % 1, x = ((p.a / TAU) * 1.1 - 0.05) * W;
        leaf(x + Math.sin(p.ph + e * 0.7) * 34 * U, H * (u * 1.24 - 0.12), p.s * U, p.ph + e * 0.35, Math.cos(e * p.flip * 0.5 + p.ph), 0.8 * smooth((Math.abs(x - HX) / W - 0.12) / 0.16));
      }
      ctx.globalCompositeOperation = "lighter";
    }
    for (const p of embers) {
      const u = (p.u + e * p.v) % 1;
      mark(p.x * W + Math.sin(p.ph + u * 9) * 16 * U, H * (1.04 - u * 1.1), p.s * U * 1.8, glow(colors[p.c]), Math.sin(u * Math.PI) * 0.9);
    }
    // 白は、縁から中心へ引いていく（全体を薄めると灰色にくすむ）
    const cover = 1 - smooth((e - 0.1) / 0.85);
    if (cover > 0) {
      ctx.globalCompositeOperation = "source-over";
      const far = Math.hypot(W, H) * 0.62 * (0.25 + 1.6 * cover);
      const c = ctx.createRadialGradient(HX, HY, 0, HX, HY, far);
      c.addColorStop(0, "#ffffff");
      c.addColorStop(clamp01(cover * 1.1), "rgba(255,255,255,.98)");
      c.addColorStop(1, "rgba(255,255,255,0)");
      ctx.globalAlpha = Math.min(1, cover * 2.2);
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, W, H);
    }
  }

  let raf = 0;
  let restAt = Infinity; // これを過ぎたら最後の1枚で止める
  const frame = () => {
    if (T.stopped) return;
    const now = stamp();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (T.reveal) light(now);
    else altar(now);
    over?.(ctx, now); // 動画に残す時、カードと勝者と文字を同じ1枚に描き足す（victory-video.js・続き1243）
    // 結果の画面の後ろに数分残るので、見せ終わったら最後の1枚で止める（発熱対策）
    if (now < restAt && !clock) raf = requestAnimationFrame(frame);
  };
  const stamp = clock || (() => performance.now()); // clock を渡すと、時計は呼ぶ側が進める（1コマずつ描く時）
  return {
    el: canvas,
    cube: C,
    spots,
    draw: frame,
    enter() { T.enter = stamp(); host.prepend(canvas); frame(); },
    gather(ms) { T.gather = stamp(); T.gatherMs = Math.max(200, ms); },
    pulse(power) { T.beats.push({ at: stamp(), power }); },
    burst(ms) { T.burst = stamp(); T.burstMs = Math.max(120, ms); },
    reveal() { T.reveal = stamp(); },
    // 🔴【続き1230】触って早送りすると、勝者が現れた直後にここへ来る。白が引き切って紋章がそろうまでは描き続ける
    //   （すぐ止めると、真っ白な1枚が勝者の後ろに残ったままになった）。
    settle() { restAt = T.reveal ? Math.max(stamp(), T.reveal + 2200) : 0; },
    stop() { T.stopped = true; cancelAnimationFrame(raf); canvas.width = canvas.height = 0; canvas.remove(); },
  };
}
