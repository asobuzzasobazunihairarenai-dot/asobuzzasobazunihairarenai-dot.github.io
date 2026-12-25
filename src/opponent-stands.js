// 相手のアバターを「盤の向こうに立つ人」として見せる部品（続き1172）。
// ------------------------------------------------------------------------------------
// 以前は盤の面に寝かせて貼っていたので、縦につぶれて小さかった。ここでは盤の外（.scene の直下）に
// まっすぐ立たせ、立ち位置だけを盤の変形から計算して付いて動かす。
//
// 層の順番: WebGL のキャンバス(0) → この層(0・後) → #game-table(1)。手札やロック枠は必ず手前に出る。
// 🔴 盤の絵はキャンバスの中に在り、この層より奥になる。だから**盤と重なる所は切り抜く**
//    （clip-path の evenodd）。奥の人が盤の陰に隠れて見えるのも、ロックエリアに絶対に被らないのもこれ。
// 🔴 使うのは3D表示の時だけ。平面表示や WebGL なしでは今までどおり盤の上に置く（standsWanted が false）。
// ⚠ 要素は .player-avatar を名乗る。エモートの吹き出し・相手選び・ミュートは、この名前で探しに来る。
import { applyAvatarContent } from "./avatar-render.js";

const SIZE = 390; // 立ち絵の元の大きさ（ステージ座標）。カメラが動いても作り直さず scale で合わせる
let layer = null;
const stands = new Map(); // 席 → { root, fig, art, ghost, plate, side, avatar, angle }
let box = null; // 盤の置き場所（描き直しのたびに測り直す）

const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function standsWanted() {
  const c = document.body.classList;
  return c.contains("board-3d-on") && !c.contains("diagnostic-flatten-3d") && !!document.getElementById("scene");
}

function el(parent, cls) {
  const x = document.createElement("div");
  x.className = cls;
  parent.appendChild(x);
  return x;
}

function make(player) {
  const root = el(layer, "player-avatar opp-stand");
  root.dataset.player = player;
  const fig = el(root, "opp-stand-fig");
  const move = el(fig, "opp-stand-move"); // 反応（のけぞり）用。姿勢・息づかいとぶつからないよう1枚はさむ
  el(move, "opp-stand-halo");
  const ghost = el(move, "opp-stand-ghost");
  const art = el(move, "opp-stand-art");
  el(fig, "opp-stand-mist");
  return { root, fig, move, art, ghost, plate: el(root, "opp-stand-plate"), side: "", avatar: "", tier: 0 };
}

// 描き直しのたびに main.js が呼ぶ。people: [{ player, side, avatar, tier, color, isTurn, name }]
export function syncOpponentStands(people) {
  const scene = document.getElementById("scene");
  const on = standsWanted() && people.length > 0;
  document.body.classList.toggle("opp-stands-on", on);
  if (!on) {
    layer?.remove();
    layer = null;
    stands.clear();
    return;
  }
  if (!layer?.isConnected) {
    layer = document.createElement("div");
    layer.id = "opp-stand-layer";
    scene.insertBefore(layer, document.getElementById("game-table"));
    stands.clear();
  }
  for (const [player, s] of stands) {
    if (people.some((p) => p.player === player)) continue;
    s.root.remove();
    stands.delete(player);
  }
  const phone = document.body.classList.contains("is-phone-device");
  const turnKnown = people.some((p) => p.turnKnown);
  for (const p of people) {
    let s = stands.get(p.player);
    if (!s) stands.set(p.player, (s = make(p.player)));
    s.side = p.side;
    s.root.dataset.side = p.side;
    s.root.style.setProperty("--stand-color", p.color || "#dfe6f2");
    s.root.classList.toggle("is-turn-player", !!p.isTurn);
    s.root.classList.toggle("is-waiting", turnKnown && !p.isTurn);
    s.root.classList.remove("card-effect-target-avatar"); // 選んでいる最中なら、呼ぶ側がこの後で貼り直す
    if (s.avatar !== p.avatar) {
      // 上半身の絵（背景が透明）だけを大きく立たせる。写真や絵文字は、今までどおり丸く切って浮かべる
      const bust = /-(front|left|right)(-[a-z]+)?\.[a-z]+$/i.test(p.avatar || "");
      s.root.classList.toggle("is-round", !bust);
      applyAvatarContent(s.art, p.avatar, { large: bust && !phone });
      if (bust) applyAvatarContent(s.ghost, p.avatar); // 後ろの影は小さい絵で足りる
      else s.ghost.textContent = "";
      if (s.avatar && p.tier > s.tier) react(s, "awake");
      s.avatar = p.avatar;
    }
    s.tier = p.tier;
    if (s.plate.innerHTML !== p.name) s.plate.innerHTML = p.name;
  }
  box = null;
  placeOpponentStands();
}

// 盤の置き場所。変形の前の座標で、#game-table の左上が原点
function measure() {
  const table = document.getElementById("game-table");
  const mat = table?.querySelector(".playmat-bg");
  const scene = document.getElementById("scene");
  if (!mat || !(table.offsetWidth > 0)) return null;
  let x = 0;
  let y = 0;
  for (let n = mat; n && n !== table; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
  const w = mat.offsetWidth;
  const h = mat.offsetHeight;
  const m = new DOMMatrix(getComputedStyle(mat).transform);
  const cs = getComputedStyle(scene);
  const [ox, oy] = cs.perspectiveOrigin.split(" ").map(parseFloat);
  return {
    // .scene は中央寄せなので、盤の中心は必ず .scene の中心
    left: (scene.clientWidth - table.offsetWidth) / 2,
    top: (scene.clientHeight - table.offsetHeight) / 2,
    cx: x + w / 2 + m.e,
    cy: y + h / 2 + m.f,
    hw: (w / 2) * m.a,
    hh: (h / 2) * m.d,
    d: parseFloat(cs.perspective) || 0,
    sceneH: scene.clientHeight,
    sceneW: scene.clientWidth,
    ox,
    oy,
  };
}

// 点から四角形までの距離（中に在れば 0）
function gap(quad, px, py) {
  let inside = true;
  let best = Infinity;
  quad.forEach((a, i) => {
    const b = quad[(i + 1) % 4];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (dx * (py - a.y) - dy * (px - a.x) < 0) inside = false;
    const u = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(px - a.x - dx * u, py - a.y - dy * u));
  });
  return inside ? 0 : best;
}

const SIDE = { left: [-1, 0], right: [1, 0], top: [0, -1] };

// カメラが動いた時と、描き直しの時に呼ぶ
export function placeOpponentStands() {
  if (!layer || !stands.size) return;
  const table = document.getElementById("game-table");
  if (!table) return;
  box ||= measure();
  if (!box) return;
  const cs = getComputedStyle(table);
  if (cs.transform === "none") return;
  const M = new DOMMatrix(cs.transform);
  const [tx, ty] = cs.transformOrigin.split(" ").map(parseFloat);
  // 盤の上の点（中心が0・端が±1）を画面へ映す
  const at = (u, v) => {
    const p = M.transformPoint(new DOMPoint(box.cx + u * box.hw - tx, box.cy + v * box.hh - ty, 0, 1));
    const w = box.d ? 1 - p.z / box.d : 1;
    if (!(w > 0.05)) return null; // 視点の後ろ
    return { x: box.ox + (p.x + tx + box.left - box.ox) / w, y: box.oy + (p.y + ty + box.top - box.oy) / w, w };
  };
  const quad = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
  const size = Math.hypot(M.m11, M.m12, M.m13) * box.hw * 2; // 盤の一辺（遠近を掛ける前）
  // 盤だけを回した角度。傾けた後の m12 は縮んでいるので、奥行きの分（m13）と合わせて戻す
  const spin = Math.atan2(Math.sign(M.m12) * Math.hypot(M.m12, M.m13), M.m11);
  for (const s of stands.values()) {
    const n = SIDE[s.side];
    if (!n) continue;
    // その席が画面の奥を向いている度合い（奥=1・真横や手前=0）。奥ほど小さく、盤の縁のすぐ後ろに立つ
    const far = Math.max(0, -(n[0] * Math.sin(spin) + n[1] * Math.cos(spin)));
    const out = 1 + 0.6 * (1 - far);
    const along = 0.12 * (1 - far); // 横の席は、少し手前寄りに立つ
    const p = at(n[0] * out + (n[1] ? along : 0), n[1] * out + (n[0] ? along : 0));
    s.root.style.visibility = p ? "" : "hidden";
    if (!p) continue;
    let k = Math.min(3, ((size / p.w) * (0.5 - 0.1 * far)) / SIZE);
    const foot = SIZE * (0.94 - 0.34 * far); // 絵のどの高さが立ち位置に来るか（奥の人は胸から下が盤の陰）
    let x = p.x - (SIZE / 2) * k;
    let y = p.y - foot * k;
    // 奥の人は盤の陰に入ってよいが、横や手前の人は盤より手前に居るので、顔が盤に隠れると不自然。
    // 顔が盤の外へ出るまで外へ寄せ、画面の端で足りなければ少しずつ小さくする。名札も画面の下へ出さない。
    const floor = box.sceneH - (p.x < box.sceneW / 2 ? 260 : 150); // 左下には自分のアバター、右下にはボタンが在る
    if (far < 0.6 && n[0] && quad.every(Boolean)) {
      for (const min = k * 0.55; ; k *= 0.97) {
        x = p.x - (SIZE / 2) * k;
        y = p.y - foot * k;
        y -= Math.max(0, Math.min(y + SIZE * 1.03 * k - floor, SIZE * k));
        const free = (px) => gap(quad, px + SIZE * 0.5 * k, y + SIZE * 0.4 * k) >= SIZE * 0.25 * k;
        const edge = p.x < box.sceneW / 2 ? Math.min(x, SIZE * -0.2 * k) : Math.max(x, box.sceneW - SIZE * 0.8 * k);
        if (free(x) || k < min) break;
        if (!free(edge)) continue;
        let near = x;
        let ok = edge;
        for (let i = 0; i < 9; i++) {
          const mid = (near + ok) / 2;
          if (free(mid)) ok = mid;
          else near = mid;
        }
        x = ok;
        break;
      }
    }
    s.root.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${k.toFixed(4)})`;
    s.root.classList.toggle("is-far", far > 0.6);
    s.root.style.setProperty("--foot", `${foot.toFixed(0)}px`);
    // 盤を回すと、体と後ろの影がずれて奥行きに見える
    const a = Math.max(-50, Math.min(50, (spin * 180) / Math.PI));
    s.root.style.setProperty("--turn", `${(a * -0.28).toFixed(1)}deg`);
    s.root.style.setProperty("--shift", `${(a * 0.7).toFixed(1)}px`);
    if (quad.every(Boolean)) {
      const q = quad.map((c) => `${((c.x - x) / k).toFixed(1)} ${((c.y - y) / k).toFixed(1)}`);
      s.fig.style.clipPath = `path(evenodd, "M-400 -400H${SIZE + 400}V${SIZE + 400}H-400Z M${q.join("L")}Z")`;
    } else s.fig.style.clipPath = "";
  }
}

function react(s, kind) {
  if (reduced() || !s.move.animate) return;
  if (kind === "awake") {
    const f = el(s.move, "opp-stand-flare");
    f.animate(
      [{ opacity: 0, transform: "scale(0.4)" }, { opacity: 1, transform: "scale(0.95)", offset: 0.25 }, { opacity: 0, transform: "scale(1.7)" }],
      { duration: 1100, easing: "ease-out" }
    );
    setTimeout(() => f.remove(), 1150);
    s.move.animate([{ transform: "none" }, { transform: "scale(1.12)", offset: 0.25 }, { transform: "none" }], { duration: 900, easing: "ease-out" });
    return;
  }
  // 盤と反対へのけぞる（hit）／盤の方へ身を乗り出す（attack）
  const [nx, ny] = SIDE[s.side] || [0, -1];
  const d = kind === "hit" ? 34 : -22;
  s.move.animate(
    [
      { transform: "none", filter: "none" },
      { transform: `translate(${nx * d}px, ${ny * d}px) rotate(${nx * d * 0.16}deg)`, filter: kind === "hit" ? "brightness(2.1)" : "brightness(1.35)", offset: 0.16 },
      { transform: `translate(${nx * d * -0.2}px, 0)`, filter: "none", offset: 0.55 },
      { transform: "none", filter: "none" },
    ],
    { duration: kind === "hit" ? 720 : 620, easing: "ease-out" }
  );
}
export function reactOpponentStand(player, kind) {
  const s = stands.get(player);
  if (s) react(s, kind);
}
