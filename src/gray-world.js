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

const IMAGE_URL = "assets/backgrounds/gray-world.webp";
const MESH_URL = "assets/world/gray-world.json";
const UNIT_PX = 100; // 立体の 1.0 ＝ 盤面の 100px（make-gray-world.py と同じ）

let mesh = null;
let loading = null;
let failed = false;
let onReady = null;

const VERT = `
attribute float shade; varying vec3 vWorld; varying float vShade;
void main() { vWorld = position; vShade = shade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// 絵を描いた時の視点から、この点が絵のどこに写っていたかを求める。
const FRAG = `
precision highp float;
uniform sampler2D map; uniform vec3 eye; uniform vec2 pitch; uniform vec4 lens;
varying vec3 vWorld; varying float vShade;
void main() {
  vec3 v = vWorld - eye;
  float depth = max(v.y * pitch.x - v.z * pitch.y, 0.01);
  float up = v.y * pitch.y + v.z * pitch.x;
  vec2 uv = vec2(0.5 + lens.x * v.x / depth, 0.5 + lens.y * up / depth + lens.z);
  // 絵の外（カメラが大きく動いた時だけ見える）は、縁の色を引き延ばさず、焼いておいた頂点の色へ。
  vec3 baked = vShade * vec3(0.985, 0.995, 1.03);
  vec2 over = max(abs(uv - 0.5) - 0.47, 0.0);
  float fade = clamp(1.0 - length(over) * 9.0, 0.0, 1.0);
  vec3 seen = mix(baked, texture2D(map, clamp(uv, 0.002, 0.998)).rgb, fade);
  // 絵の視点から見えなかった面（対戦開始の一周で裏へ回った時の台の裏側など）には、映すものが無い。
  // そのまま映すと絵が縞に伸びるので、面の向きを見て頂点の色にする。
  float facing = dot(normalize(cross(dFdx(vWorld), dFdy(vWorld))), normalize(eye - vWorld));
  gl_FragColor = vec4(mix(baked, seen, smoothstep(0.02, 0.16, facing)), 1.0);
}`;

async function build() {
  const [res, texture] = await Promise.all([fetch(MESH_URL), new THREE.TextureLoader().loadAsync(IMAGE_URL)]);
  if (!res.ok) throw new Error("gray-world: 立体を読めない " + res.status);
  const d = await res.json();
  const pos = new Float32Array(d.v.length);
  for (let i = 0; i < pos.length; i++) pos[i] = d.v[i] / d.unit;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute("shade", new THREE.BufferAttribute(new Uint8Array(d.c), 1, true));
  geometry.setIndex(d.i);
  texture.colorSpace = THREE.NoColorSpace; // 下の描き方は色を変換しない＝絵のままの色で出す
  texture.generateMipmaps = false; // 縮小版の控えを作らない（メモリ 1/3 ぶん）
  texture.minFilter = THREE.LinearFilter;
  const [sw, sh] = d.stage;
  const a = (d.pitch * Math.PI) / 180;
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.DoubleSide,
    uniforms: {
      map: { value: texture },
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
  // 盤の板は深度を書かず描く順だけで重なる。世界の深度が残っていると盤が負けるので消す。
  m.onAfterRender = (r) => { r.clearDepth(); };
  return m;
}

/** 盤面を組み直すたびに board-3d から呼ばれる。wanted=false なら外す。 */
export function syncGrayWorld(rootGroup, table, wanted, requestDraw) {
  onReady = requestDraw;
  const mat = wanted && table ? table.querySelector(".playmat-bg") : null;
  if (!wanted || failed || !mat) {
    if (!wanted) releaseGrayWorld();
    return;
  }
  if (!mesh) {
    if (!loading) {
      const mine = (loading = build().then(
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
  // 盤の中心（.playmat-bg は拡大が掛かるが、中心は動かない）。
  let x = mat.offsetWidth / 2;
  let y = mat.offsetHeight / 2;
  for (let n = mat; n && n !== table; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
  // 立体は Y が奥・盤面の CSS 座標は Y が手前なので、Y だけ裏返す。
  mesh.matrix.set(UNIT_PX, 0, 0, x, 0, -UNIT_PX, 0, y, 0, 0, UNIT_PX, 0, 0, 0, 0, 1);
  mesh.matrixWorldNeedsUpdate = true;
  if (mesh.parent !== rootGroup) rootGroup.add(mesh);
  document.body.classList.add("gray-world-on"); // CSS 側の同じ絵を下げる
}

function dispose(m) {
  m.geometry.dispose();
  m.material.uniforms.map.value.dispose();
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
