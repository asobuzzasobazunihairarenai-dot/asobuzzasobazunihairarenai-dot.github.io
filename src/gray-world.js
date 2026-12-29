// 色を失った異世界（盤を置く場所）。続き1157
// ------------------------------------------------------------------------------------
// 高い石の台に載った盤から、崩れた灰色の世界を見下ろす。**board-3d が既に持っている
// WebGL の場面に相乗り**して描く（新しい文脈は作らない＝未解決の「落ちる」報告に触れない）。
//
// 🔴 端末は光も影も霧もぼけも計算しない。それらは tools/make-gray-world.py が1枚の絵に
//   描き込んであり、ここではその絵を粗い立体へ**映写機のように映す**だけ。
//   それでも立体なので、カメラが動けば手前の柱と奥の地面がずれて見える。
// 🔴 **自分からは1コマも描かせない**（#348 の発熱対策）。盤が描かれるコマに乗るだけ。
// ⚠ WebGL が使えない時は、同じ絵を style.css が .scene の地として敷く（視点が同じなので
//   カメラが定位置なら見た目は変わらない）。
import * as THREE from "../vendor/three.module.min.js";
import { getSelectedWorld } from "./background.js"; // 【続き1230】どの世界かは、選んでいる背景が決める

const UNIT_PX = 100; // 立体の 1.0 ＝ 盤面の 100px（make-gray-world.py と同じ）

let mesh = null;
let loading = null;
let failed = false;
let shownMesh; // いま出している（読んでいる）世界の形
let onReady = null;
let drawBoard = null; // 盤をもう1コマ描いてもらう（板の作り直しはしない）
let centerX = 0; // 盤の中心（#game-table の中の座標）
let centerY = 0;

const VERT = `
attribute vec3 shade; varying vec3 vWorld; varying vec3 vShade;
void main() { vWorld = position; vShade = shade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// 絵を描いた時の視点から、この点が絵のどこに写っていたかを求める。
const FRAG = `
precision highp float;
uniform sampler2D map; uniform sampler2D mapNext; uniform vec3 shadeNow; uniform vec3 shadeNext; uniform float turn; // turn＝次の時間への進み（0〜1）
uniform vec3 eye; uniform vec2 pitch; uniform vec4 lens;
uniform vec4 wave; uniform vec4 tint; // wave = 中心x, 中心y, 広がり, 強さ / tint = 色, 虹か
varying vec3 vWorld; varying vec3 vShade;
void main() {
  vec3 v = vWorld - eye;
  float depth = max(v.y * pitch.x - v.z * pitch.y, 0.01);
  float up = v.y * pitch.y + v.z * pitch.x;
  vec2 uv = vec2(0.5 + lens.x * v.x / depth, 0.5 + lens.y * up / depth + lens.z);
  // 絵の外（カメラが大きく動いた時だけ見える）は、縁の色を引き延ばさず、焼いておいた頂点の色へ。
  // 🔴 溶け切るのは縁（0.5）の手前。外まで続けると縁の1列が伸びて縞になる（続き1230）。
  vec3 baked = min(vShade * mix(shadeNow, shadeNext, turn), 1.0);
  vec2 over = max(abs(uv - 0.5) - 0.43, 0.0);
  float fade = clamp(1.0 - length(over) * 15.0, 0.0, 1.0);
  vec2 at = clamp(uv, 0.002, 0.998);
  vec3 seen = mix(baked, mix(texture2D(map, at).rgb, texture2D(mapNext, at).rgb, turn), fade);
  // 絵の視点から見えなかった面（対戦開始の一周で裏へ回った時の台の裏側など）には、映すものが無い。
  // そのまま映すと絵が縞に伸びるので、面の向きを見て頂点の色にする。
  float facing = dot(normalize(cross(dFdx(vWorld), dFdy(vWorld))), normalize(eye - vWorld));
  vec3 stone = mix(baked, seen, smoothstep(0.02, 0.16, facing));
  // 札が叩きつけられた時の色の波。石のひび（絵の暗い線）ほど強く光る＝世界に一瞬だけ色が戻る。
  if (wave.w > 0.0) {
    float d = length(vWorld.xy - wave.xy) + max(-vWorld.z, 0.0) * 0.45;
    float ring = exp(-pow((d - wave.z) / 1.1, 2.0));
    float wake = smoothstep(wave.z, wave.z - 7.0, d) * 0.5 * step(d, wave.z);
    float lum = dot(stone, vec3(0.333));
    float crack = smoothstep(0.20, 0.07, lum);
    vec3 hue = mix(tint.rgb, 0.55 + 0.45 * cos(6.2832 * (atan(vWorld.y - wave.y, vWorld.x - wave.x) / 6.2832 + vec3(0.0, 0.33, 0.67))), tint.w);
    hue *= hue; // 淡い色（桃など）は、明るい石の上で白く飛ばないよう濃くしてから使う
    stone = mix(stone, hue * (0.25 + lum * 1.7), clamp(wave.w * (ring * 0.85 + wake * 0.45), 0.0, 1.0));
    stone += hue * wave.w * (ring * 0.16 + (ring + wake) * crack * 0.9);
  }
  // 開幕の一周で地平線の方を向いた時、地面の端がギザギザの縁に見えないよう、遠くは闇へ溶かす。
  stone = mix(stone, vec3(0.075, 0.078, 0.086), smoothstep(26.0, 45.0, length(vWorld.xy - vec2(0.0, 4.0))));
  gl_FragColor = vec4(stone, 1.0);
}`;

async function loadPicture(path) {
  const texture = await new THREE.TextureLoader().loadAsync(path);
  texture.colorSpace = THREE.NoColorSpace; // 描き方は色を変換しない＝絵のままの色で出す
  texture.generateMipmaps = false; // 縮小版の控えを作らない（メモリ 1/3 ぶん）
  texture.minFilter = THREE.LinearFilter;
  return texture;
}

async function build(world) {
  const [res, texture] = await Promise.all([fetch(world.mesh), loadPicture(world.image)]);
  if (!res.ok) throw new Error("gray-world: 立体を読めない " + res.status);
  const d = await res.json();
  const pos = new Float32Array(d.v.length);
  for (let i = 0; i < pos.length; i++) pos[i] = d.v[i] / d.unit;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  // c3＝頂点の色（赤緑青）。c だけの古い立体は明るさだけなので、石の色を付ける。
  const shade = d.c3 ? new Uint8Array(d.c3) : Uint8Array.from({ length: d.c.length * 3 }, (_, i) => Math.min(255, d.c[(i / 3) | 0] * [0.985, 0.995, 1.03][i % 3]));
  geometry.setAttribute("shade", new THREE.BufferAttribute(shade, 3, true));
  geometry.setIndex(d.i);
  const [sw, sh] = d.stage;
  const a = (d.pitch * Math.PI) / 180;
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.DoubleSide,
    uniforms: {
      map: { value: texture },
      mapNext: { value: texture },
      shadeNow: { value: new THREE.Vector3(...world.shade) },
      shadeNext: { value: new THREE.Vector3(...world.shade) },
      turn: { value: 0 },
      wave: { value: new THREE.Vector4(0, 0, 0, 0) },
      tint: { value: new THREE.Vector4(1, 1, 1, 0) },
      eye: { value: new THREE.Vector3(...d.cam) },
      pitch: { value: new THREE.Vector2(Math.sin(a), Math.cos(a)) },
      lens: { value: new THREE.Vector4(d.persp / (sw * d.over), d.persp / (sh * d.over), (sh / 2 - d.axisY) / (sh * d.over), 0) },
    },
  });
  const m = new THREE.Mesh(geometry, material);
  m.name = "gray-world";
  m.matrixAutoUpdate = false;
  m.frustumCulled = false;
  m.renderOrder = -1000000; // いちばん先に描く
  m.userData.image = world.image; // いま映している絵
  // 盤の板は深度を書かず描く順だけで重なる。世界の深度が残っていると盤が負けるので消す。
  m.onAfterRender = (r) => { r.clearDepth(); };
  return m;
}

/** 盤面を組み直すたびに board-3d から呼ばれる。wanted=false なら外す。 */
export function syncGrayWorld(rootGroup, table, wanted, requestRebuild, requestDraw) {
  onReady = requestRebuild;
  drawBoard = requestDraw;
  const mat = wanted && table ? table.querySelector(".playmat-bg") : null;
  const world = getSelectedWorld();
  if (world?.mesh !== shownMesh) { // 別の世界に選び直した
    releaseGrayWorld();
    failed = false;
    shownMesh = world?.mesh;
  }
  if (!wanted || failed || !mat || !world) {
    if (!wanted) releaseGrayWorld();
    return;
  }
  if (!mesh) {
    if (!loading) {
      const mine = (loading = build(world).then(
        (m) => {
          if (loading !== mine) { dispose(m); return; } // 待っている間に外された
          loading = null;
          mesh = m;
          onReady?.();
        },
        (err) => {
          if (loading === mine) loading = null;
          failed = true; // 同じ失敗を毎回繰り返さない。CSS の絵が出たままになる
          console.warn("gray-world:", err?.message || err);
        },
      ));
    }
    return;
  }
  followTime(world);
  // 盤の中心（.playmat-bg は拡大が掛かるが、中心は動かない）。
  let x = mat.offsetWidth / 2;
  let y = mat.offsetHeight / 2;
  for (let n = mat; n && n !== table; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
  centerX = x;
  centerY = y;
  // 立体は Y が奥・盤面の CSS 座標は Y が手前なので、Y だけ裏返す。
  mesh.matrix.set(UNIT_PX, 0, 0, x, 0, -UNIT_PX, 0, y, 0, 0, UNIT_PX, 0, 0, 0, 0, 1);
  mesh.matrixWorldNeedsUpdate = true;
  if (mesh.parent !== rootGroup) rootGroup.add(mesh);
  document.body.classList.add("gray-world-on"); // CSS 側の同じ絵を下げる
}

// 【続き1235】時間が進んだら、次の時間の絵を読んで、いまの絵からゆっくり移す。
// 絵を2枚持つのは移る間だけ（終われば前の絵を捨てる）。盤を描いてもらうのも、その間の1秒に14回だけ。
// 移っている途中でさらに進んだ時は、終わってから続ける。絵を読めなければ、いまの時間のまま（対戦は止めない）。
const TURN_MS = 5000;
let turning = false;
async function followTime(world) {
  if (turning || !mesh || world.image === mesh.userData.image) return;
  turning = true;
  const m = mesh;
  try {
    const next = await loadPicture(world.image);
    if (m !== mesh) { next.dispose(); return; } // 読んでいる間に、世界ごと外された
    const u = m.material.uniforms;
    u.mapNext.value = next;
    u.shadeNext.value.set(...world.shade);
    const start = performance.now();
    for (let p = 0; world.slow && p < 1 && m === mesh; ) {
      p = Math.min(1, (performance.now() - start) / TURN_MS);
      u.turn.value = p * p * (3 - 2 * p);
      drawBoard?.();
      await new Promise((r) => setTimeout(r, 70));
    }
    if (m !== mesh) return; // 絵は dispose() が捨てている
    u.map.value.dispose();
    u.map.value = next;
    u.shadeNow.value.copy(u.shadeNext.value);
    u.turn.value = 0;
    m.userData.image = world.image;
    drawBoard?.();
  } catch (err) {
    m.userData.image = world.image; // 同じ失敗を繰り返さない。次の時間でまた試す
    console.warn("gray-world: 次の時間の絵を読めない", err?.message || err);
  } finally {
    turning = false;
  }
  const now = getSelectedWorld();
  if (m === mesh && now?.mesh === shownMesh) followTime(now);
}

// 札が着地した時の色の波（card-impact.js の強い版と同時）。detail: { x, y, colors }
// x, y は #game-table の中の座標。🔴 この1秒足らずの間だけ盤を描き続ける（終われば止まる）。
const WAVE_MS = 950;
let waveStart = 0;
window.addEventListener("so7-card-impact", (e) => {
  if (!mesh || !mesh.parent) return;
  const { x, y, colors } = e.detail || {};
  if (!Number.isFinite(x) || !Number.isFinite(y) || !colors?.length) return;
  const { wave, tint } = mesh.material.uniforms;
  const c = new THREE.Color().setStyle(colors[0], THREE.LinearSRGBColorSpace); // 色を変換せず、そのままの値で使う
  tint.value.set(c.r, c.g, c.b, colors.length > 1 ? 1 : 0);
  wave.value.set((x - centerX) / UNIT_PX, (centerY - y) / UNIT_PX, 0, 0);
  const running = waveStart > 0;
  waveStart = performance.now();
  if (!running) requestAnimationFrame(stepWave);
});
function stepWave(now) {
  const p = Math.max(0, now - waveStart) / WAVE_MS;
  const wave = mesh?.material.uniforms.wave.value;
  if (!wave) { waveStart = 0; return; }
  if (p >= 1) {
    wave.w = 0;
    waveStart = 0;
  } else {
    wave.z = 0.4 + 17 * (1 - (1 - p) ** 1.8);
    wave.w = 1 - p * p;
    requestAnimationFrame(stepWave);
  }
  drawBoard?.();
}

function dispose(m) {
  m.geometry.dispose();
  m.material.uniforms.map.value.dispose();
  m.material.uniforms.mapNext.value.dispose();
  m.material.dispose();
}

export function releaseGrayWorld() {
  document.body?.classList.remove("gray-world-on");
  loading = null;
  if (!mesh) return;
  mesh.parent?.remove(mesh);
  dispose(mesh);
  mesh = null;
}
