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
import { isDeviceLight } from "./device-light.js";
import { animatePortrait, canLive, reactPortrait, setLivingVisibility, setPortraitTurn, stopPortrait } from "./living-portrait.js";
import { isContinuousGlowDisabled } from "./motion-prefs.js";

const SIZE = 390; // 立ち絵の元の大きさ（ステージ座標）。カメラが動いても作り直さず scale で合わせる
let layer = null;
const stands = new Map(); // 席 → { root, fig, art, ghost, plate, side, avatar, angle }
let box = null; // 盤の置き場所（描き直しのたびに測り直す）

const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// 【続き1240】絵を生きているように動かすのは、光り続ける演出を切っていない・動きを控えていない時だけ
const 生かす = (avatar) => canLive(avatar) && !isDeviceLight() && !isContinuousGlowDisabled() && !reduced();
// ホームなどの全画面ページや、覆い切る演出の下では描かない
const 覆い = "#home-screen, #profile-page, #ranking-page, #codex-page, #my-deck-page, #my-deck-list-page, #opening-screen, .match-intro.is-covering, #match-film, #victory-celebration.is-film, #victory-video";
setLivingVisibility((art) => !document.hidden && art.closest(".opp-stand")?.style.visibility !== "hidden" && !document.querySelector(覆い));

// 立っている人に起きた事（手番・やられた・攻めた・色が増えた）を知らせる先。一言を言わせるのに使う
let 知らせる = () => {};
export function onStandEvent(fn) {
  知らせる = fn;
}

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
  const over = el(el(root, "opp-stand-over"), "opp-stand-over-art"); // 盤に重なった所にだけ見える、薄い絵
  return { root, fig, over: over.parentElement, overArt: over, move, art, ghost, plate: el(root, "opp-stand-plate"), side: "", avatar: "", tier: 0 };
}

// 描き直しのたびに main.js が呼ぶ。people: [{ player, side, avatar, tier, color, isTurn, name }]
export function syncOpponentStands(people) {
  const scene = document.getElementById("scene");
  const on = standsWanted() && people.length > 0;
  document.body.classList.toggle("opp-stands-on", on);
  if (!on) {
    for (const s of stands.values()) stopPortrait(s.art);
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
    stopPortrait(s.art);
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
      applyAvatarContent(s.overArt, p.avatar);
      if (s.avatar && p.tier > s.tier) react(s, "awake");
      s.avatar = p.avatar;
    }
    // スマホでは小さくて動きが見えないので、立っている方は動かさない（一言の時に大きく出る＝rival-words.js）
    if (!phone && 生かす(p.avatar)) animatePortrait(s.art, p.avatar, { color: p.color });
    else stopPortrait(s.art);
    setPortraitTurn(s.art, p.isTurn);
    if (s.locks !== undefined && p.locks > s.locks) {
      reactPortrait(s.art, "glad");
      知らせる(p.player, "gain", p.locks);
    }
    if (s.wasTurn === false && p.isTurn) 知らせる(p.player, "turn", p.locks);
    s.locks = p.locks;
    s.wasTurn = !!p.isTurn;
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

// 凸な図形を [lo, hi] の正方形で切る（切り抜きの型紙を、絵の大きさに収めるため）
function crop(points, lo, hi) {
  let out = points;
  for (const [axis, edge, sign] of [["x", lo, 1], ["x", hi, -1], ["y", lo, 1], ["y", hi, -1]]) {
    const src = out;
    out = [];
    src.forEach((a, i) => {
      const b = src[(i + 1) % src.length];
      const da = (a[axis] - edge) * sign;
      const db = (b[axis] - edge) * sign;
      if (da >= 0) out.push(a);
      if (da * db < 0) {
        const u = da / (da - db);
        out.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
      }
    });
  }
  return out;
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
    // 🔴 立ち位置は必ず「ロックエリアの真ん中を通る線」の上（ユーザー指定）。横へはずらさない。
    // 顔が盤と手札に重ならない所まで、その線の上をまっすぐ後ろへ下がる。画面に入りきらなければ少し小さくし、
    // まだ足りなければ、画面に入る所で止まる。
    // それでも盤に重なる所は、薄くぼかした絵（opp-stand-over）が見える。
    const close = Math.max(0, n[0] * Math.sin(spin) + n[1] * Math.cos(spin)); // 手前を向いている度合い
    const mark = 0.5 + 0.42 * close; // 絵のどの高さを線に乗せるか。真横は真ん中、手前に来るほど胸や足元（顔はその上に出る）
    const least = 0.78 - 0.28 * far;
    const phone = document.body.classList.contains("is-phone-device");
    const low = box.sceneH - (phone ? 205 : 165); // これより下はボタンと「◯◯のターンです」が在る
    let put = null;
    for (let small = 1; small > least; small *= 0.98) {
      const stand = (out) => {
        const p = at(n[0] * out, n[1] * out);
        if (!p) return null;
        const near = size / p.w;
        const k = Math.min(3, (near * (0.5 - 0.1 * far - 0.06 * close) * small) / SIZE);
        const r = SIZE * 0.25 * k; // 顔の半径。顔の中心は絵の上から4割、線に乗せるのは mark の高さ
        const fy = p.y - SIZE * (mark - 0.4) * k;
        const room = r + near * (0.075 + 0.03 * (1 - far)); // 手札の奥行きぶん空ける
        const inside = p.x > r && p.x < box.sceneW - r && fy > r * 1.45 && fy < low - r * 0.8;
        return { k, inside, x: p.x - (SIZE / 2) * k, y: p.y - SIZE * mark * k, px: p.x, fy, r, near, clear: !quad.every(Boolean) || gap(quad, p.x, fy) >= room };
      };
      // ok を満たす所と満たさない所の境目を探す
      const edge = (a, b, ok) => {
        for (let i = 0; i < 9; i++) {
          const mid = (a + b) / 2;
          const q = stand(mid);
          if (!q || ok(q)) b = mid;
          else a = mid;
        }
        return b;
      };
      const back = edge(1, 2.8, (q) => q.clear);
      put = stand(back) || put;
      if (!put || put.inside) break;
      if (small * 0.98 <= least) put = stand(edge(back, 1, (q) => q.inside)) || put;
    }
    s.root.style.visibility = put ? "" : "hidden";
    if (!put) continue;
    const { k, x, y } = put;
    s.root.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${k.toFixed(4)})`;
    s.root.classList.toggle("is-far", far > 0.6);
    // 名札: 字の大きさは立ち絵の大きさによらず一定。横の人は足元（画面の下へは出さない）、奥の人は手札の左
    s.root.style.setProperty("--k", k.toFixed(4));
    // 名札が画面の下（右はボタン・スマホの左は自分の手札）に当たる時は、胸の高さまで上げる
    const plateY = ((phone && s.side === "left" ? box.sceneH - 430 : low - (phone ? 55 : 10)) - y) / k;
    s.root.style.setProperty("--plate-y", `${Math.max(SIZE * 0.66, Math.min(SIZE * 0.95, plateY)).toFixed(0)}px`);
    s.root.style.setProperty("--plate-x", `${(SIZE / 2 + (put.near * 0.13) / k).toFixed(0)}px`);
    // 盤を回すと、体と後ろの影がずれて奥行きに見える
    const a = Math.max(-50, Math.min(50, (spin * 180) / Math.PI));
    s.root.style.setProperty("--turn", `${(a * -0.28).toFixed(1)}deg`);
    s.root.style.setProperty("--shift", `${(a * 0.7).toFixed(1)}px`);
    if (quad.every(Boolean)) {
      // 🔴【続き1174】型紙は必ず絵の大きさに収める。ブラウザは型紙の外枠と同じ大きさの描画面を作るので、
      //   盤の四隅をそのまま書いていた時は、3人で描画メモリの約半分を使っていた。重ならない時は型紙ごと要らない。
      const local = quad.map((c) => ({ x: (c.x - x) / k, y: (c.y - y) / k }));
      const d = (points) => `M${points.map((c) => `${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join("L")}Z`;
      const m = s.wide ? 400 : 90; // 光と影がはみ出すぶん。覚醒の光が広がる間だけ広く
      const hole = crop(local, -m, SIZE + m);
      const cover = crop(local, 0, SIZE);
      s.fig.style.clipPath = hole.length > 2 ? `path(evenodd, "M${-m} ${-m}H${SIZE + m}V${SIZE + m}H${-m}Z ${d(hole)}")` : "";
      // 奥の人は盤の向こうなので映さない
      const shown = cover.length > 2 && far < 0.95;
      s.over.style.display = shown ? "" : "none";
      if (shown) {
        s.over.style.clipPath = `path("${d(cover)}")`;
        s.over.style.opacity = (0.3 * (1 - far)).toFixed(2);
      }
    } else {
      s.fig.style.clipPath = "";
      s.over.style.display = "none";
    }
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
    s.wide = true;
    placeOpponentStands();
    setTimeout(() => {
      f.remove();
      s.wide = false;
      placeOpponentStands();
    }, 1150);
    s.move.animate([{ transform: "none" }, { transform: "scale(1.12)", offset: 0.25 }, { transform: "none" }], { duration: 900, easing: "ease-out" });
    return;
  }
  if (kind === "hit") reactPortrait(s.art, "hit");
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
  if (s) 知らせる(player, kind, s.locks);
}
