// 【続き1163】駒の立体と質感（ユーザー要望 2026-12-25「紋様部分を彫り込みにするとか！質感とか！」）。
//
// ・形 … 角を丸めた箱を1つ。以前は平らな絵を5枚貼っていた。
//   凸な立体なので「外を向いた面だけ描く」で正しい絵になる（宝石の駒と同じ＝深度バッファは要らない）。
// ・彫り … 駒スキンの絵そのものから深さを起こす（地の色から離れた所ほど深い）。**絵は描き直さない。**
//   深さは色と同じ1枚のテクスチャの alpha に入れるので、GPU に置く枚数は増えない。
// ・質感 … 専用のシェーダー。溝の奥行き（視差）・溝に落ちる影・つやと照り返しを、駒の上の座標で計算する。
//   🔴 盤面の光源（applyLightRig）は使わない。盤面の行列には Y の反転が入っていて、法線の向きを取り違えやすい。
//   ⚠ 動かない光だけで作ってあるので、毎コマ描き直す必要は無い（#348 の発熱対策を壊さない）。
// ・DOM で描く駒（飛んでいる間・ドラッグ中・左下の見本・WebGL を使えない端末）には、
//   同じ深さから陰影を焼いた絵を貼る（paintPieceFaces）。
//
// ⚠ three.js 以外を import しない葉にしておく（続き573 の循環対策）。
import * as THREE from "../vendor/three.module.min.js";

const SIZE_PC = 256;
const SIZE_PHONE = 192;
const KEEP = 14; // 覚えておく絵の数（7色×2種ぶん）

const artByUrl = new Map(); // url → { state, size, rgba, tex, face, waiting }

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---- 絵から彫りの深さを起こす ----
function blur(src, n, r) {
  let a = src;
  for (let pass = 0; pass < 2; pass++) {
    const out = new Float32Array(n * n);
    const step = pass ? n : 1;
    for (let i = 0; i < n; i++) {
      const base = pass ? i : i * n;
      for (let j = 0; j < n; j++) {
        let s = 0;
        for (let k = -r; k <= r; k++) s += a[base + Math.min(n - 1, Math.max(0, j + k)) * step];
        out[base + j * step] = s / (2 * r + 1);
      }
    }
    a = out;
  }
  return a;
}

function carve(px, n) {
  // 地の色＝いちばん多い色（16段階に丸めて数える）
  const count = new Map();
  for (let i = 0; i < px.length; i += 4) {
    const k = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4);
    const c = count.get(k) ?? [0, 0, 0, 0];
    c[0]++; c[1] += px[i]; c[2] += px[i + 1]; c[3] += px[i + 2];
    count.set(k, c);
  }
  const top = [...count.values()].reduce((a, b) => (b[0] > a[0] ? b : a));
  const base = [top[1] / top[0], top[2] / top[0], top[3] / top[0]];
  const far = new Float32Array(n * n);
  let near = 0;
  for (let i = 0; i < far.length; i++) {
    const d = Math.hypot(px[i * 4] - base[0], px[i * 4 + 1] - base[1], px[i * 4 + 2] - base[2]);
    far[i] = d;
    if (d < 40) near++;
  }
  const flat = near / far.length > 0.42; // 地がはっきりした図柄＝彫る。絵画のような図柄＝明暗で浮き彫りにする
  let depth = new Float32Array(n * n);
  if (flat) {
    const sorted = Float32Array.from(far).sort();
    const full = Math.max(60, sorted[Math.floor(sorted.length * 0.97)]); // 図柄の色までの距離
    for (let i = 0; i < depth.length; i++) depth[i] = smooth(0.5, 0.95, far[i] / full); // 線の色の内側から掘る＝溝の壁まで線の色になる
  } else {
    for (let i = 0; i < depth.length; i++) {
      depth[i] = 0.75 * (1 - (0.3 * px[i * 4] + 0.59 * px[i * 4 + 1] + 0.11 * px[i * 4 + 2]) / 255);
    }
  }
  // 角の外側に残っている余白（標準の絵は角が丸く、その外が明るい灰色）を地の色で埋める
  if (flat) {
    const r = n * 0.09;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = Math.max(r - x, x - (n - 1 - r), 0);
        const dy = Math.max(r - y, y - (n - 1 - r), 0);
        if (dx * dx + dy * dy < (r * 0.94) ** 2 || !dx || !dy) continue;
        const i = y * n + x;
        px[i * 4] = base[0]; px[i * 4 + 1] = base[1]; px[i * 4 + 2] = base[2];
        depth[i] = 0;
      }
    }
  }
  return blur(depth, n, flat ? 1 : 2);
}

// ---- DOM の駒に貼る絵（陰影を焼いたもの）----
function bakeFace(art) {
  const { size: n, rgba } = art;
  const cv = document.createElement("canvas");
  cv.width = cv.height = n;
  const g = cv.getContext("2d");
  const out = g.createImageData(n, n);
  const at = (x, y) => 255 - rgba[(Math.min(n - 1, Math.max(0, y)) * n + Math.min(n - 1, Math.max(0, x))) * 4 + 3];
  const k = n / 256;
  const s = Math.max(1, Math.round(2 * k));
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      const slope = (at(x - s, y - s) - at(x + s, y + s)) / 255; // 左上の縁は影、右下の縁は光
      const deep = at(x, y) / 255;
      const u = x / n;
      const v = y / n;
      const rim = Math.min(u, v, 1 - u, 1 - v);
      const bevel = 1 - smooth(0.015, 0.075, rim);
      const lift = bevel * (u + v < 1 ? 0.2 : -0.24);
      const sheen = 0.13 * (1 - smooth(0.1, 0.75, u * 0.6 + v));
      const m = 0.93 - 0.1 * deep + 0.42 * slope + lift + sheen;
      const w = 255 * (Math.max(0, slope) * 0.16 + bevel * (u + v < 1 ? 0.14 : 0));
      out.data[i] = rgba[i] * m + w;
      out.data[i + 1] = rgba[i + 1] * m + w;
      out.data[i + 2] = rgba[i + 2] * m + w;
      out.data[i + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  return cv.toDataURL("image/webp", 0.9);
}

function loadArt(url) {
  let art = artByUrl.get(url);
  if (art) {
    artByUrl.delete(url);
    artByUrl.set(url, art); // 使った物を後ろへ（前から捨てる）
    return art;
  }
  art = { state: "loading", size: 0, rgba: null, tex: null, face: null, waiting: [] };
  artByUrl.set(url, art);
  const img = new Image();
  const finish = (state) => {
    art.state = state;
    for (const fn of art.waiting.splice(0)) {
      try { fn(); } catch (err) { /* 1つ失敗しても残りへ知らせる */ }
    }
  };
  img.onerror = () => finish("failed"); // 絵が読めなければ、今までの描き方のまま
  img.onload = () => {
    try {
      const n = document.body.classList.contains("is-phone-device") ? SIZE_PHONE : SIZE_PC;
      const cv = document.createElement("canvas");
      cv.width = cv.height = n;
      const g = cv.getContext("2d", { willReadFrequently: true });
      g.imageSmoothingQuality = "high";
      g.drawImage(img, 0, 0, n, n);
      const px = g.getImageData(0, 0, n, n).data;
      const depth = carve(px, n);
      const rgba = new Uint8Array(px);
      for (let i = 0; i < depth.length; i++) rgba[i * 4 + 3] = 255 - Math.round(depth[i] * 255);
      art.size = n;
      art.rgba = rgba;
      art.face = bakeFace(art);
      finish("ready");
    } catch (err) {
      console.warn("[piece-solid]", err?.message ?? err);
      finish("failed");
    }
  };
  img.src = url;
  for (const [key, old] of artByUrl) {
    if (artByUrl.size <= KEEP) break;
    if (old.state === "loading" || old.inUse) continue;
    old.tex?.dispose();
    artByUrl.delete(key);
  }
  return art;
}

/** DOM の駒の面（5枚）に、彫りの陰影を焼いた絵を貼る。読めるまでは元の絵 */
export function paintPieceFaces(pieceEl, url) {
  pieceEl.dataset.pieceArt = url;
  const art = loadArt(url);
  const put = () => {
    const src = art.face ?? url;
    for (const face of pieceEl.querySelectorAll(".piece-face")) face.style.backgroundImage = `url("${src}")`;
  };
  put();
  if (art.state === "loading") art.waiting.push(put);
}

/** 立体で描ける用意ができているか。まだなら onReady を1度だけ呼ぶ */
export function isPieceSolidReady(url, onReady) {
  if (!url) return false;
  const art = loadArt(url);
  if (art.state === "loading" && onReady && !art.waiting.includes(onReady)) art.waiting.push(onReady);
  return art.state === "ready";
}

// ---- 形 ----
let geometry = null;
function solidGeometry() {
  if (geometry) return geometry;
  const R = 0.085; // 角の丸み（駒の幅に対する割合）
  const ARC = 5;
  const flat = 0.5 - R;
  const half = flat + (R * Math.PI) / 4;
  // 面の片側の刻み: [箱の上の位置, 絵の上の位置]
  const line = [];
  for (let i = ARC; i >= 0; i--) {
    const a = ((Math.PI / 4) * i) / ARC;
    line.push([-(flat + R * Math.tan(a)), 0.5 - (flat + R * a) / (2 * half)]);
  }
  for (let i = 0; i <= ARC; i++) {
    const a = ((Math.PI / 4) * i) / ARC;
    line.push([flat + R * Math.tan(a), 0.5 + (flat + R * a) / (2 * half)]);
  }
  // 面ごとの [絵の右, 絵の下, 外] の向き。x=右・y=手前・z=上。どの壁も外から見て正立する
  const faces = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
    [[-1, 0, 0], [0, 0, -1], [0, -1, 0]],
    [[0, -1, 0], [0, 0, -1], [1, 0, 0]],
    [[0, 1, 0], [0, 0, -1], [-1, 0, 0]],
  ];
  const pos = [], nor = [], tan = [], bit = [], uv = [], index = [];
  const count = line.length;
  for (const [T, B, N] of faces) {
    const start = pos.length / 3;
    const outward = (T[1] * B[2] - T[2] * B[1]) * N[0] + (T[2] * B[0] - T[0] * B[2]) * N[1] + (T[0] * B[1] - T[1] * B[0]) * N[2];
    for (const [b, v] of line) {
      for (const [t, u] of line) {
        const q = [0, 1, 2].map((i) => T[i] * t + B[i] * b + N[i] * 0.5);
        const inner = q.map((c) => Math.min(flat, Math.max(-flat, c)));
        let n = q.map((c, i) => c - inner[i]);
        const len = Math.hypot(...n);
        n = n.map((c) => c / len);
        pos.push(inner[0] + n[0] * R, inner[1] + n[1] * R, inner[2] + n[2] * R + 0.5);
        nor.push(...n);
        for (const [axis, out] of [[T, tan], [B, bit]]) {
          const d = axis[0] * n[0] + axis[1] * n[1] + axis[2] * n[2];
          const w = axis.map((c, i) => c - n[i] * d);
          const l = Math.hypot(...w) || 1;
          out.push(...w.map((c) => c / l));
        }
        uv.push(u, v);
      }
    }
    for (let y = 0; y < count - 1; y++) {
      for (let x = 0; x < count - 1; x++) {
        const a = start + y * count + x;
        const c = a + count;
        // 外から見て反時計回りにそろえる
        if (outward > 0) index.push(a, a + 1, c, a + 1, c + 1, c);
        else index.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
  }
  geometry = new THREE.BufferGeometry();
  const set = (name, data, size) => geometry.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  set("position", pos, 3);
  set("normal", nor, 3);
  set("tangentU", tan, 3);
  set("tangentV", bit, 3);
  set("uv", uv, 2);
  geometry.setIndex(index);
  return geometry;
}

// ---- 質感 ----
const VERTEX = /* glsl */ `
attribute vec3 tangentU;
attribute vec3 tangentV;
varying vec3 vP;
varying vec3 vN;
varying vec3 vT;
varying vec3 vB;
varying vec3 vCam;
varying vec2 vUv0;
void main() {
  vP = position;
  vN = normal;
  vT = tangentU;
  vB = tangentV;
  vUv0 = uv;
  vCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D art;   // rgb: 絵、a: 1 = 表面 / 0 = 溝の底
uniform float opacity;
uniform float bright;
uniform vec4 finish;     // x: 面の金属らしさ / y: 線（溝）の金属らしさ / z: つや（1 = 今までどおり） / w: 線が光る強さ
uniform float fuzz;      // 布や石のように、つやが無く縁がふわっと明るい
varying vec3 vP;
varying vec3 vN;
varying vec3 vT;
varying vec3 vB;
varying vec3 vCam;
varying vec2 vUv0;

const float DEPTH = 0.034;                       // 溝の深さ（駒の幅に対する割合）
const vec3 KEY = vec3(0.36, 0.42, 0.83);         // 主な光（右手前の上から）

float edgeMask(vec2 uv) {
  vec2 e = min(uv, 1.0 - uv);
  return smoothstep(0.012, 0.05, min(e.x, e.y));
}
vec2 gx;
vec2 gy;
float depthAt(vec2 uv) {
  return (1.0 - textureGrad(art, uv, gx, gy).a) * DEPTH * edgeMask(uv);
}
// 撮影スタジオの照明。上に大きな面光源、横に細い光、下は盤の照り返し
vec3 studio(vec3 r) {
  float sky = smoothstep(-0.3, 1.0, r.z);
  vec3 c = mix(vec3(0.01), vec3(0.07, 0.08, 0.10), sky);
  vec2 q = r.xy / max(0.25, r.z + 0.35);
  float box = smoothstep(0.62, 0.42, abs(q.x - 0.28)) * smoothstep(0.44, 0.12, abs(q.y + 1.12)) * step(0.0, r.z);
  c += vec3(1.35, 1.3, 1.22) * box;
  float strip = smoothstep(0.10, 0.04, abs(r.x + 0.72)) * smoothstep(-0.2, 0.2, r.z) * smoothstep(0.95, 0.6, abs(r.z));
  c += vec3(1.2, 1.35, 1.6) * strip;
  return c;
}
void main() {
  gx = dFdx(vUv0);
  gy = dFdy(vUv0);
  vec3 N = normalize(vN);
  vec3 T = normalize(vT);
  vec3 B = normalize(vB);
  vec3 V = normalize(vCam - vP);
  vec3 vt = vec3(dot(V, T), dot(V, B), max(0.18, dot(V, N)));

  // 溝の奥行き: 視線をたどって、最初に面に当たる所を探す
  vec2 uv = vUv0;
  vec2 stepUv = -vt.xy / vt.z * DEPTH / 14.0;
  float ray = 0.0;
  float here = depthAt(uv);
  float before = here;
  for (int i = 0; i < 14; i++) {
    if (ray >= here) break;
    uv += stepUv;
    ray += DEPTH / 14.0;
    before = here;
    here = depthAt(uv);
  }
  float over = ray - here;
  float under = before - (ray - DEPTH / 14.0);
  uv -= stepUv * clamp(over / max(1e-4, over + under), 0.0, 1.0);

  float d = depthAt(uv);
  // 小さく映っている時は、画面の1画素ぶんより細かい傾きを拾わない（溝の縁がざらつくのを防ぐ）
  float TEXEL = clamp(max(length(gx), length(gy)) * 0.8, 1.0 / 220.0, 1.0 / 28.0);
  vec2 slope = vec2(depthAt(uv + vec2(TEXEL, 0.0)) - depthAt(uv - vec2(TEXEL, 0.0)),
                    depthAt(uv + vec2(0.0, TEXEL)) - depthAt(uv - vec2(0.0, TEXEL))) / (2.0 * TEXEL);
  vec3 n = normalize(N + (T * slope.x + B * slope.y) * 1.25);

  // 溝の中へ落ちる影
  vec3 lt = vec3(dot(KEY, T), dot(KEY, B), dot(KEY, N));
  float shade = 1.0;
  if (d > 0.002 && lt.z > 0.05) {
    vec2 toward = lt.xy / lt.z * d;
    for (int i = 1; i <= 6; i++) {
      float f = float(i) / 6.0;
      shade = min(shade, 1.0 - smoothstep(0.0, DEPTH * 0.3, d * (1.0 - f) - depthAt(uv + toward * f)));
    }
  }

  vec4 tex = textureGrad(art, uv, gx, gy);
  float carved = d / DEPTH;
  vec3 base = tex.rgb;

  float lambert = max(0.0, dot(n, KEY));
  float sky = 0.5 + 0.5 * n.z;
  vec3 light = mix(vec3(0.20, 0.19, 0.20), vec3(0.50, 0.52, 0.56), sky) + vec3(0.80, 0.77, 0.72) * lambert * mix(0.28, 1.0, shade);
  light *= mix(1.0, 0.86, carved);                 // 溝の底は少し沈む
  light *= mix(0.55, 1.0, smoothstep(0.0, 0.42, vP.z + max(0.0, N.z) * 0.5)); // 盤に近い裾は暗い
  vec3 color = base * light;

  // 樹脂の中で光が回り込む感じ: 縁ほど色が濃く明るい
  float facing = max(0.0, dot(N, V));
  color += base * base * (0.30 * pow(1.0 - facing, 2.0) + 0.05);

  // つや。溝の底はつや消し
  vec3 away = reflect(-V, normalize(mix(N, n, 0.55)));
  away = normalize(away + (vP - vec3(0.0, 0.0, 0.5)) * vec3(1.15, 0.95, 0.25)); // 近い照明の映り込み＝面の中で流れる
  float fresnel = 0.045 + 0.955 * pow(1.0 - max(0.0, dot(n, V)), 5.0);
  float gloss = mix(1.0, 0.22, carved);
  float metal = mix(finish.x, finish.y, smoothstep(0.35, 0.7, carved));
  color = mix(color, base * (0.16 + 0.5 * lambert) + base * studio(away) * 1.5, metal);
  color += studio(away) * (fresnel + 0.02) * gloss * finish.z * (1.0 - metal * 0.6);
  color += base * base * finish.w * mix(0.06, 1.0, carved) + base * fuzz * 0.55 * pow(1.0 - facing, 1.6);
  vec3 h = normalize(KEY + V);
  color += vec3(1.0, 0.96, 0.88) * (pow(max(0.0, dot(n, h)), 90.0) * 0.75 + pow(max(0.0, dot(n, h)), 14.0) * 0.07) * mix(0.35, 1.0, shade) * finish.z;

  // 白い駒の白飛びを抑える（明るい所だけ、なだらかに頭打ち）
  color = mix(color, 0.72 + 0.28 * (1.0 - exp(-(color - 0.72) / 0.28)), step(0.72, color));
  gl_FragColor = vec4(color * bright, opacity);
  #include <colorspace_fragment>
}`;

/** 駒の立体を作る。url の絵が用意できている時だけ呼ぶこと */
export function createPieceSolid() {
  const material = new THREE.ShaderMaterial({
    uniforms: { art: { value: null }, opacity: { value: 1 }, bright: { value: 1 }, finish: { value: new THREE.Vector4(0, 0, 1, 0) }, fuzz: { value: 0 } },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(solidGeometry(), material);
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// 番号ごとの仕上げ [面の金属, 線の金属, つや, 線の光, けば]。無い番号は、今までの樹脂の駒
const 仕上げ = { 15: [0.1, 0, 2, 0.5, 0.5], 16: [0.55, 1, 1, 0.15, 0], 17: [0, 0, 0.04, 0.5, 0], 18: [0, 0, 1.5, 0.7, 0], 19: [0, 0, 1.5, 0, 0], 20: [0.8, 0, 0.7, 1.6, 0], 21: [0, 0, 0, 0, 0.8], 22: [0, 0.8, 0.25, 0.1, 0] };

export function dressPieceSolid(mesh, url, { opacity = 1, bright = 1 } = {}, anisotropy = 4) {
  const art = loadArt(url);
  if (art.state !== "ready") return false;
  if (!art.tex) {
    const tex = new THREE.DataTexture(art.rgba, art.size, art.size, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
    art.tex = tex;
  }
  mesh.material.uniforms.art.value = art.tex;
  mesh.material.uniforms.opacity.value = opacity;
  mesh.material.uniforms.bright.value = bright;
  const 仕 = 仕上げ[/-(\d+)\.webp$/.exec(url)?.[1]] ?? [0, 0, 1, 0, 0];
  mesh.material.uniforms.finish.value.set(仕[0], 仕[1], 仕[2], 仕[3]);
  mesh.material.uniforms.fuzz.value = 仕[4];
  mesh.material.opacity = opacity;
  return true;
}

/** いま貼っている絵だけ残して、GPU のテクスチャを返す（live: 使っている url の Set） */
export function releasePieceTextures(live = new Set()) {
  for (const [url, art] of artByUrl) {
    art.inUse = live.has(url);
    if (art.inUse || !art.tex) continue;
    art.tex.dispose();
    art.tex = null;
  }
}

export function getPieceSolidInfo() {
  let bytes = 0;
  for (const art of artByUrl.values()) if (art.tex) bytes += art.size * art.size * 4;
  return { arts: artByUrl.size, textureBytes: bytes };
}
