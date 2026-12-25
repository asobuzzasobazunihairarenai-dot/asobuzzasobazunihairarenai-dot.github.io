// 対戦開始の「山札を切る」見せ場（続き1160）
// ------------------------------------------------------------------------------------
// 隅の山札が盤の中央へ舞い上がる → 左右に割って切り混ぜる → 7色の光の中で渦になって回る →
// 1つの束に戻って盤の中央へ叩きつけられる。そのあと setup-animation.js が、その束から49マスへ配る。
//
// 🔴 **札は必ず裏だけを見せる**（両面とも裏の絵）。表を1枚でも見せると、伏せて配る札の中身がばれる。
// ⚠ 見た目だけ。山札の並びは state.js がもう決め終えていて、ここは何も変えない。
// ⚠ 裏に回ったタブでは requestAnimationFrame が止まる。オンラインの開始が止まらないよう、
//   終わりは必ずタイマーでも来るようにしてある。
import { stageClientToLocal, stageDelta } from "./main.js";
import { cinematicAllows } from "./cinematic-camera.js";
import { isArrivalEffectDisabled, isFlightAnimationDisabled } from "./motion-prefs.js";
import { isFlatten2dMode } from "./tablet-2d-mode.js";
import { playCardImpact, playShuffleAura } from "./card-impact.js";
import { playSound, playPulseThump } from "./sound.js";

// 時間の区切り（ミリ秒）。音 deck-shuffle.mp3 が 1.9秒なので、それに合わせてある。
const RISE = 380;
const SPLIT = 560;
const WEAVE = 1010;
const WHIRL = 1760;
const GATHER = 1980;
const SLAM = 2080;

const COUNT = 28;
const GAP = 0.021; // 束の1枚ぶんの厚み（マスの幅＝1）
const TAU = Math.PI * 2;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const part = (ms, a, b) => clamp01((ms - a) / (b - a));
const ease = (p) => p * p * (3 - 2 * p);
const mix = (a, b, p) => a + (b - a) * p;

// i 枚目の札の、その瞬間の置き所。x/y は盤の面、z は盤からの高さ（単位はどれもマスの幅）。
function pose(i, ms) {
  const inStack = { x: 0, y: 0, z: i * GAP, rx: 0, ry: 0, rz: 0 };
  if (ms < RISE) {
    // 舞い上がる: 上の札ほど先に伸びて、アコーディオンのように開く
    const p = Math.sin(part(ms, 0, RISE) * Math.PI);
    return { ...inStack, z: inStack.z + p * i * 0.05, rz: p * (i - COUNT / 2) * 2.2 };
  }
  const right = i >= COUNT / 2;
  const k = right ? i - COUNT / 2 : i;
  const side = right ? 1 : -1;
  const half = { x: side * 1.15, y: 0, z: 0.35 + k * GAP * 1.6, rx: 0, ry: side * -24, rz: side * 5 };
  const woven = { ...inStack, z: (k * 2 + (right ? 1 : 0)) * GAP };
  if (ms < SPLIT) return blend(inStack, half, ease(part(ms, RISE, SPLIT)));
  if (ms < WEAVE) {
    // 切り混ぜる: 左右から1枚ずつ、弧を描いて重なる
    const from = SPLIT + ((k * 2 + (right ? 1 : 0)) / COUNT) * (WEAVE - SPLIT - 170);
    const p = part(ms, from, from + 170);
    const out = blend(half, woven, ease(p));
    out.z += Math.sin(p * Math.PI) * 0.75;
    return out;
  }
  // 渦: 上下2段の輪が逆向きに回り、札は進む向きへひねりながら立つ
  const lap = part(ms, WEAVE, GATHER);
  const angle = (k / (COUNT / 2)) * TAU + side * (lap * lap * 0.45 + lap * 0.75) * TAU * 1.15;
  const reach = right ? 2.9 : 1.75;
  const spread = {
    x: Math.cos(angle) * reach,
    y: Math.sin(angle) * reach,
    z: (right ? 0.25 : 1.25) + Math.sin(angle * 2 + lap * 9) * 0.28,
    rx: 58,
    ry: lap * 360 * side,
    rz: (angle * 360) / TAU + 90,
  };
  const open = ease(part(ms, WEAVE, WEAVE + 260));
  const close = part(ms, WHIRL, GATHER) ** 2;
  const away = open * (1 - close);
  const out = blend(woven, spread, away);
  // 立てる角度は「盤の上で回した後に」かけるので、束へ戻る時は最後にぴたりと揃う
  out.rz = spread.rz * away;
  return out;
}

function blend(a, b, p) {
  const out = {};
  for (const key of Object.keys(a)) out[key] = mix(a[key], b[key], p);
  return out;
}

function allowed() {
  if (!cinematicAllows("highlight") || isArrivalEffectDisabled() || isFlightAnimationDisabled() || isFlatten2dMode()) return false;
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

// 山札を切る。出せない場面では null を返す（呼ぶ側は今までどおり隅の山札から配る）。
// 返り値: { rect() … いま配り始める位置, deal(残りの割合) … 束を減らす, finish() … 残りを隅の山へ戻す, remove() }
export async function playDeckShuffle({ pileEl, centerEl, backImage, colors, isSkipped, onSlam }) {
  const pile = pileEl?.getBoundingClientRect();
  const center = centerEl?.getBoundingClientRect();
  if (!allowed() || !(pile?.width > 4) || !(center?.width > 4)) return null;

  const mid = (r) => stageClientToLocal(r.left + r.width / 2, r.top + r.height / 2);
  const cell = stageDelta(center.width);
  const from = mid(pile);
  const to = mid(center);
  const pileScale = pile.width / center.width;
  const tilt = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--table-tilt")) || 42;

  const dim = document.createElement("div");
  dim.className = "deck-shuffle-dim";
  document.body.appendChild(dim);
  const squash = center.height / center.width;
  playShuffleAura({ x: to.x, y: to.y, cell, squash, colors, from: SPLIT, whirl: WEAVE, gather: WHIRL, ms: SLAM, isSkipped });

  const root = document.createElement("div");
  root.className = "deck-shuffle";
  root.style.perspective = `${cell * 15}px`;
  const board = document.createElement("div");
  board.style.transform = `rotateX(${tilt}deg)`;
  root.appendChild(board);
  const cards = Array.from({ length: COUNT }, () => {
    const card = document.createElement("i");
    card.style.cssText = `width:${cell}px;height:${cell}px;margin:${-cell / 2}px;background-image:url("${backImage}")`;
    board.appendChild(card);
    return card;
  });
  const place = (x, y, scale) => (root.style.transform = `translate(${x}px, ${y}px) scale(${scale})`);
  const draw = (ms) => {
    const go = ease(part(ms, 0, RISE));
    const lift = go * (1 - part(ms, GATHER, SLAM) ** 3); // 最後の0.1秒で、宙から盤へ落ちる
    place(mix(from.x, to.x, go), mix(from.y, to.y, go) - Math.sin(go * Math.PI) * cell * 0.8, mix(pileScale, 1.12, go));
    cards.forEach((card, i) => {
      const p = pose(i, ms);
      card.style.transform =
        `translate3d(${p.x * cell}px, ${p.y * cell}px, ${(p.z + lift * 1.1) * cell}px) rotateZ(${p.rz}deg) rotateX(${p.rx}deg) rotateY(${p.ry}deg)`;
    });
  };
  draw(0);
  document.body.appendChild(root);
  pileEl.style.visibility = "hidden";

  const remove = () => {
    root.remove();
    dim.remove();
    pileEl.style.visibility = "";
  };

  playSound("deckShuffle");
  try {
    await new Promise((resolve, reject) => {
      const start = performance.now();
      const limit = setTimeout(resolve, SLAM + 500);
      const frame = (now) => {
        const ms = Math.max(0, now - start);
        try {
          if (isSkipped() || ms >= SLAM) {
            clearTimeout(limit);
            resolve();
            return;
          }
          draw(ms);
        } catch (err) {
          clearTimeout(limit);
          reject(err);
          return;
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  } catch (err) {
    remove(); // 見せ場が転んでも、配るところへは必ず進む
    return null;
  }
  if (isSkipped()) {
    remove();
    return null;
  }

  // 束になって盤の中央に落ちた瞬間
  draw(SLAM);
  dim.classList.add("is-off");
  playPulseThump(1);
  playCardImpact({ x: to.x, y: to.y, cell, squash, colors });
  onSlam?.(centerEl, colors);

  let top = COUNT;
  return {
    rect: () => (cards[Math.max(0, top - 1)] || root).getBoundingClientRect(),
    // 配るにつれて束が低くなる（最後の数枚は「残りの山札」として隅へ戻す）
    deal(left) {
      const next = Math.max(6, Math.round(COUNT * left));
      while (top > next) cards[--top].style.visibility = "hidden";
    },
    async finish() {
      const [x0, y0] = [to.x, to.y];
      try {
        const back = root.animate(
          [
            { transform: `translate(${x0}px, ${y0}px) scale(1.12)` },
            { transform: `translate(${(x0 + from.x) / 2}px, ${(y0 + from.y) / 2 - cell * 0.7}px) scale(${(1.12 + pileScale) / 2 + 0.12})`, offset: 0.5 },
            { transform: `translate(${from.x}px, ${from.y}px) scale(${pileScale})` },
          ],
          { duration: 340, easing: "ease-in-out", fill: "forwards" },
        ).finished;
        await Promise.race([back, new Promise((r) => setTimeout(r, 600))]); // 裏のタブでは終わりが来ない
      } catch (err) {
        /* 戻る動きが出なくても、下の片づけで山札は必ず見える */
      }
      remove();
    },
    remove,
  };
}
