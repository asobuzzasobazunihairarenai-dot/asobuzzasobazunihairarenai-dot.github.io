// 【続き1163】盤面のカード・山・プレイマットの質感（ユーザー要望 2026-12-25「質感とか最上級にできますか？」）。
//
// 既にある板の材質に、少しだけ計算を足す。**板もテクスチャも増やさない。**
//   card   … 紙の厚み・机に落ちる影・縁の面取り・つや（1枚ごとに反りがわずかに違う）
//   back   … card ＋ 紋様の空押し（伏せた札）
//   foil   … card ＋ 光の当たる所だけ虹色の箔（エターナル）
//   pile   … 山の一番上。影は山の足元に別にあるので出さない
//   mat    … 布目
// ⚠ 動かない光だけで作ってあるので、毎コマ描き直す必要は無い（#348）。
//   光は画面に固定なので、カメラが動くとカードの上を光が滑る。
// ⚠ 絵の色は変えない。色で札を見分けるゲームなので、足すのは白い光と縁の陰影だけにする。
// ⚠ 何も import しない葉にしておく（続き573 の循環対策）。

const KINDS = {
  //       厚み   影    つや   空押し 箔   布目 外へ広げる幅
  none: [0, 0, 0, 0, 0, 0, 0],
  card: [0.024, 0.55, 1, 0, 0, 0, 0.12],
  back: [0.024, 0.55, 0.8, 1, 0, 0, 0.12],
  foil: [0.024, 0.55, 1.2, 0, 1, 0, 0.12],
  pile: [0, 0, 0.8, 1, 0, 0, 0],
  mat: [0, 0, 0.45, 0, 0, 1, 0],
};

export function finishKindFor(el, url) {
  const c = el.classList;
  if (c.contains("board-card")) return c.contains("is-facedown") ? "back" : /eternal-/.test(url) ? "foil" : "card";
  if (c.contains("stack-top")) return "pile";
  if (c.contains("playmat-bg")) return "mat";
  return "none";
}

/** 板の材質に仕上げの計算を差し込む（材質を作った直後に1度だけ） */
export function prepareFinish(material) {
  const u = {
    finA: { value: [0, 0, 0, 0] }, // 厚み・影・つや・空押し
    finB: { value: [0, 0, 0, 0] }, // 箔・布目・広げる幅・反り
    finDown: { value: [0, 1] }, // 画面の下は、板の上ではどちらか
  };
  material.userData.finish = u;
  material.customProgramCacheKey = () => "so7-finish-1";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform vec4 finB;\nvarying vec2 vFin;\nvarying vec2 vScreen;")
      .replace(
        "#include <begin_vertex>",
        `float finGrow = 1.0 + 2.0 * finB.z;
vec3 transformed = vec3(position.xy * finGrow, position.z);
vFin = (uv - 0.5) * finGrow + 0.5;
#ifdef USE_MAP
  vMapUv = vFin;
#endif`
      )
      .replace("#include <project_vertex>", "#include <project_vertex>\nvScreen = gl_Position.xy / gl_Position.w;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform vec4 finA;
uniform vec4 finB;
uniform vec2 finDown;
varying vec2 vFin;
varying vec2 vScreen;
float finBox(vec2 p) {
  const float r = 0.012; // 角はほぼ直角（CSS の --card-corner と同じ割合）
  vec2 q = abs(p - 0.5) - (0.5 - r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}`
      )
      .replace(
        "#include <opaque_fragment>",
        `float finPx = max(1e-4, max(fwidth(vFin.x), fwidth(vFin.y)));
float finS = vScreen.x * 0.75 + vScreen.y * 0.65 + finB.w;
float finGlow = exp(-pow((finS - 0.30) / 0.34, 2.0));
#ifdef USE_MAP
if (finA.w > 0.0) { // 空押し: 柄の境目だけに明暗を付ける
  vec2 e = finDown * max(finPx, 0.004);
  float a = dot(texture2D(map, vMapUv - e).rgb, vec3(0.33));
  float b = dot(texture2D(map, vMapUv + e).rgb, vec3(0.33));
  outgoingLight *= 1.0 + clamp((a - b) * 0.55, -0.28, 0.28) * finA.w;
}
#endif
if (finB.y > 0.0) { // 布目: 1画素より細かくなる距離では消す（モアレを出さない）
  vec2 t = vFin * 300.0;
  float show = 1.0 - smoothstep(0.22, 0.5, finPx * 300.0);
  float over = mod(floor(t.x) + floor(t.y), 2.0);
  vec2 f = fract(t) - 0.5;
  float thread = mix(1.0 - 2.0 * f.x * f.x, 1.0 - 2.0 * f.y * f.y, over);
  outgoingLight *= 1.0 + (thread - 0.82) * 0.30 * show * finB.y;
}
if (finB.x > 0.0) { // 箔: 光の当たっている所だけ
  vec3 hue = 0.5 + 0.5 * cos(6.2832 * (finS * 2.2 + vFin.x * 0.6 - vFin.y * 0.4 + vec3(0.0, 0.33, 0.67)));
  float ray = pow(0.5 + 0.5 * sin((vFin.x + vFin.y) * 34.0), 3.0);
  outgoingLight += hue * (0.05 + 0.09 * ray) * (0.35 + 0.65 * finGlow) * finB.x;
}
outgoingLight *= 1.0 + 0.10 * finGlow * finA.z;
outgoingLight += vec3(1.0, 0.98, 0.94) * 0.045 * finGlow * finGlow * finA.z;
if (finA.x > 0.0) {
  float sd = finBox(vFin);
  float inside = 1.0 - smoothstep(-finPx, finPx * 0.5, sd);
  // 面取り: 奥の縁は光を拾い、手前の縁は沈む
  vec2 c = vFin - 0.5;
  float facing = dot(abs(c.x) > abs(c.y) ? vec2(sign(c.x), 0.0) : vec2(0.0, sign(c.y)), finDown);
  float rim = smoothstep(-0.03, -0.004, sd);
  outgoingLight *= 1.0 + rim * (facing < -0.3 ? 0.55 : (facing > 0.3 ? -0.22 : 0.10));
  float side = 1.0 - smoothstep(-finPx, finPx * 0.5, finBox(vFin - finDown * finA.x));
  float shadow = (1.0 - smoothstep(-0.03, 0.075, finBox(vFin - finDown * 0.045 - vec2(0.012, 0.0)))) * finA.y;
  vec3 paper = vec3(0.60, 0.58, 0.55);
  outgoingLight = mix(paper * side, outgoingLight, inside);
  diffuseColor.a *= max(inside, max(side, shadow));
}
#include <opaque_fragment>`
      );
  };
}

export function applyFinish(mesh, el, url) {
  const u = mesh.material.userData.finish;
  if (!u) return;
  const [thick, shadow, gloss, emboss, foil, weave, grow] = KINDS[finishKindFor(el, url)];
  u.finA.value = [thick, shadow, gloss, emboss];
  // 反り: 札ごとに決まった小さなずれ（作り直しても変わらないよう、置かれたマスから決める）
  const cell = el.closest(".cell, .lock-slot");
  const seed = cell ? Number(cell.dataset.row ?? 0) * 7 + Number(cell.dataset.col ?? cell.dataset.index ?? 0) : 0;
  const bend = cell ? (Math.abs(Math.sin(seed * 12.9898 + 4.1) * 43758.5453) % 1) - 0.5 : 0;
  u.finB.value = [foil, weave, grow, bend * 0.3];
  mesh.onBeforeRender = grow || emboss ? () => aim(mesh) : () => {};
}

// 画面の下（＝見ている人の手前）が板の上でどちらかを、描く直前に求める。
// 札が横向きに置かれていても、盤が回っても、影と厚みはいつも手前に出る。
function aim(mesh) {
  const e = mesh.matrixWorld.elements;
  const x = -e[1] / (Math.hypot(e[0], e[1], e[2]) || 1);
  const y = -e[5] / (Math.hypot(e[4], e[5], e[6]) || 1);
  const l = Math.hypot(x, y) || 1;
  mesh.material.userData.finish.finDown.value = [x / l, y / l];
  mesh.material.uniformsNeedUpdate = true;
}
