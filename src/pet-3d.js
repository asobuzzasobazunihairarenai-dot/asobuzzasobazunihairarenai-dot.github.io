// 立体ペット（続き1114）
// ------------------------------------------------------------------------------------
// Meshy で作った立体データ（assets/pets/<名>/<名>.glb）を、**board-3d が既に持っている
// WebGL の場面に相乗りさせて**描く。平面のスプライト（piece-pet.js の <img>）の代わりに
// 同じ場所・同じ大きさで立体を置く。
//
// 🔴🔴 **新しい WebGL を作らないのが肝。** 未解決の「落ちる」報告（#974 #976 #977 #986
//   #990 #1003 #1005 #1013 #1018）は WebGL の文脈作り直しに関わっている疑いがあるので、
//   文脈をもう1つ増やさない。board-3d が動いていない時は、今までどおりスプライトのまま。
//
// 🔴🔴【#1081・続き1168】**盤面の絵の中には置かない。平面のペットと同じ層（#piece-pet-layer）に出す。**
//   盤面のキャンバスは DOM より奥にあるので、中に置くと、駒の光・マスの枠・ハイライトなど
//   **DOM で描いている物が全部ペットを貫通して見える**（報告4回 #1052 と #1081。1つずつ
//   WebGL へ移す直し方では、光を足すたびに再発した）。
//   ⇒ 盤面のキャンバスに**ペットだけを描いて**、その周りだけを1匹に1枚の小さな canvas へ写す。
//     WebGL は増えない。増えるのは1匹あたり1辺200〜400ピクセルの canvas だけ。
//
// 🔴 GLTFLoader（110KB）は入れない。このモデルは mesh 1・材質 1・JPEG 1枚と単純なので、
//   下の parseGlb() で直接読む（jewel-piece-shape.js が形をコードで組むのと同じ流儀）。
// ------------------------------------------------------------------------------------
import * as THREE from "../vendor/three.module.min.js";
import { isPet3dEnabledSetting, setPet3dEnabledSetting } from "./pet-3d-setting.js";
import { isDeviceLight } from "./device-light.js";

// 立体データを持っているペット。無い名前は今までどおりスプライトで描く。
const MODEL_URLS = {
  cubit: "assets/pets/cubit/cubit.glb",
};

// 向き → Y軸まわりの回転。モデルは +Z（カメラの方）を向いて作られている。
// 🔴🔴【#1058・続き1143】「キュービットが後ろ方向に歩いている」＝**左右が逆だった**。
//   Y軸まわりに θ 回すと、顔の向き (0,0,1) は (sinθ, 0, cosθ) へ動く。
//   ⇒ **+90度で顔は画面の右（+X）**。「右へ歩く＝right」なので right が +90度。
//   それまでは left に +90度を当てていたので、左へ歩く時に右を向いていた（＝後ろ歩き）。
const FACING_TURN = {
  front: 0,
  back: Math.PI,
  left: -Math.PI / 2,
  right: Math.PI / 2,
};

let enabled = isPet3dEnabledSetting();

// 【続き1115】「動きを控える」端末では、体の動き（呼吸・よちよち・伸び縮み）を止める。
// 🔴 止めると board-3d の描き直しも止まる（毎コマ描かない＝#348 の発熱対策がそのまま効く）。
let reduceMotion = false;
try {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  reduceMotion = mq.matches;
  mq.addEventListener("change", (e) => { reduceMotion = e.matches; });
} catch (e) {
  /* matchMedia が無い端末では今までどおり動かす */
}
let group = null; // 場面に置く入れ物（中に1匹ずつの立体が入る）
const petScene = new THREE.Scene(); // ペットだけの場面（盤面の場面とは分ける。上の【#1081】）
const slots = []; // { root, mesh, el, canvas } ＝ .piece-pet 1つぶん
const loaded = new Map(); // name -> { geometry, material, height } / Promise / null(失敗)

export function isPet3dEnabled() {
  return enabled;
}

export function setPet3dEnabled(on) {
  enabled = !!on;
  setPet3dEnabledSetting(enabled);
  if (!enabled) 全部しまう();
}

// board-3d が描くのをやめた時に呼ぶ。隠していた平面のペットを出し直す。
// 🔴 これを忘れると、WebGL を切った瞬間にペットが**消えたまま**になる。
export function releasePet3d() {
  全部しまう();
}

export function hasPet3dModel(name) {
  return Object.prototype.hasOwnProperty.call(MODEL_URLS, name);
}

// --- GLB を読む ----------------------------------------------------------------------
// GLB は「12バイトの頭 ＋ チャンクの並び」。チャンクは JSON と BIN の2つだけ。
function parseGlb(buffer) {
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("glTF の印が無い");
  if (dv.getUint32(4, true) !== 2) throw new Error("glTF 2.0 ではない");
  let off = 12;
  let json = null;
  let bin = null;
  while (off + 8 <= dv.byteLength) {
    const len = dv.getUint32(off, true);
    const type = dv.getUint32(off + 4, true);
    const body = buffer.slice(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === 0x004e4942) bin = body;
    off += 8 + len;
  }
  if (!json || !bin) throw new Error("JSON か BIN のチャンクが無い");
  return { json, bin };
}

const COMPONENT = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
const ITEM_SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function readAccessor(json, bin, index) {
  const acc = json.accessors[index];
  const Ctor = COMPONENT[acc.componentType];
  const items = ITEM_SIZE[acc.type];
  if (!Ctor || !items) throw new Error("知らない型: " + acc.componentType + "/" + acc.type);
  let array;
  if (acc.bufferView != null) {
    const bv = json.bufferViews[acc.bufferView];
    const byteOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
    array = new Ctor(bin, byteOffset, acc.count * items);
  } else {
    // bufferView が無い＝全部ゼロから始まる（sparse 専用）
    array = new Ctor(acc.count * items);
  }
  // 🔴🔴【続き1116】**sparse（まばら）形式**。形の変化（モーフ）は、動く頂点だけを
  //   「番号＋ずれ」で持つ形で書き出される（Blender の既定）。これを読めないと
  //   accessor.bufferView が無く、立体ペットの読み込みがまるごと失敗する。
  if (acc.sparse) {
    array = new Ctor(array); // bin の上に重なっているので、書き換える前に写しを作る
    const sp = acc.sparse;
    const IC = COMPONENT[sp.indices.componentType];
    const ibv = json.bufferViews[sp.indices.bufferView];
    const vbv = json.bufferViews[sp.values.bufferView];
    if (!IC || !ibv || !vbv) throw new Error("sparse の中身が読めない");
    const idx = new IC(bin, (ibv.byteOffset || 0) + (sp.indices.byteOffset || 0), sp.count);
    const val = new Ctor(bin, (vbv.byteOffset || 0) + (sp.values.byteOffset || 0), sp.count * items);
    for (let i = 0; i < sp.count; i++) {
      const dst = idx[i] * items;
      for (let k = 0; k < items; k++) array[dst + k] = val[i * items + k];
    }
  }
  return { array, itemSize: items };
}

async function buildModel(name) {
  const res = await fetch(MODEL_URLS[name]);
  if (!res.ok) throw new Error("読み込めない: " + res.status);
  const { json, bin } = parseGlb(await res.arrayBuffer());

  const prim = json.meshes[0].primitives[0];
  const geometry = new THREE.BufferGeometry();
  const pos = readAccessor(json, bin, prim.attributes.POSITION);
  geometry.setAttribute("position", new THREE.BufferAttribute(pos.array, 3));
  if (prim.attributes.NORMAL != null) {
    const nrm = readAccessor(json, bin, prim.attributes.NORMAL);
    geometry.setAttribute("normal", new THREE.BufferAttribute(nrm.array, 3));
  }
  if (prim.attributes.TEXCOORD_0 != null) {
    const uv = readAccessor(json, bin, prim.attributes.TEXCOORD_0);
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv.array, 2));
  }
  if (prim.indices != null) {
    const idx = readAccessor(json, bin, prim.indices);
    geometry.setIndex(new THREE.BufferAttribute(idx.array, 1));
  }
  // 【続き1116】形の変化（シェイプキー＝glTF のモーフターゲット）。
  //   骨を入れずに耳や脚を動かすための仕掛け。体はつながったまま変形するので、
  //   部位ごとに切り分けた時のような**継ぎ目の穴が開かない**。
  const 名前 = (json.meshes[0].extras && json.meshes[0].extras.targetNames) || [];
  if (Array.isArray(prim.targets) && prim.targets.length) {
    const 一覧 = [];
    prim.targets.forEach((tg, i) => {
      if (tg.POSITION == null) return;
      const a = readAccessor(json, bin, tg.POSITION);
      const attr = new THREE.BufferAttribute(a.array, 3);
      attr.name = 名前[i] || "t" + i;
      一覧.push(attr);
    });
    if (一覧.length) {
      geometry.morphAttributes.position = 一覧;
      // 🔴 glTF は「元の形からのずれ」で持つ。three.js の既定は「そのものの座標」なので、
      //   ここを true にしないと体が明後日の方向へ吹き飛ぶ。
      geometry.morphTargetsRelative = true;
    }
  }
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const height = Math.max(0.001, box.max.y - box.min.y);

  // 絵（JPEG）を取り出してテクスチャにする。
  let map = null;
  const imgIndex = prim.material != null && json.materials[prim.material]
    && json.materials[prim.material].pbrMetallicRoughness
    && json.materials[prim.material].pbrMetallicRoughness.baseColorTexture
    ? json.textures[json.materials[prim.material].pbrMetallicRoughness.baseColorTexture.index].source
    : null;
  if (imgIndex != null) {
    const im = json.images[imgIndex];
    const bv = json.bufferViews[im.bufferView];
    const blob = new Blob([new Uint8Array(bin, bv.byteOffset || 0, bv.byteLength)], {
      type: im.mimeType || "image/jpeg",
    });
    const bitmap = await createImageBitmap(blob);
    map = new THREE.Texture(bitmap);
    // 🔴 glTF の UV は上が原点なので、three.js の既定（flipY=true）だと絵が上下逆になる。
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
  }

  // 🔴 光源に頼らない材質（MeshBasicMaterial）にしてある。board-3d の光は
  //   「盤面に光を当てる」設定がONの時しか居らず、こちらの都合で光源を足すと
  //   盤面のカードまで明るくなってしまうため。Meshy の絵には陰影が描き込まれている。
  const material = new THREE.MeshBasicMaterial({
    map,
    // 🔴🔴【続き1114・実測で判明】**transparent: true にしないと盤面に隠れる。**
    //   three.js は描く物を「不透明の組」と「透明の組」に分け、**不透明を全部描いてから
    //   透明を描く**。renderOrder は**組の中の順番**しか決めない。盤面の板は
    //   transparent:true なので、ペットを不透明のままにすると**必ず板より先に描かれ**、
    //   手前半分の板（盤面は傾いているのでカメラに近い）に上書きされて見えなかった。
    //   ⇒ 同じ透明の組に入れ、renderOrder を大きくして**その中の最後**に描く。
    //   ⚠ 絵に透けている所は無いので、見た目は不透明のまま。
    transparent: true,
    // 🔴🔴【#1052・続き1126・絵で判明】**両面を描く。** ここを FrontSide（表の面だけ）に
    //   していたせいで、**体に穴が開いて盤面が透けて見えていた**（ユーザー報告2回ぶん）。
    //   ⚠ 続き1116 では「気のせい」と答えてしまった。その時の確かめ方（赤く塗って
    //     描かれた面積を数える）では**輪郭の面積がほとんど変わらない**ので差が出ず、
    //     +6.7% を「ふれ幅の内」と読んでしまった。**穴は内側に開くので、面積ではなく
    //     絵を見ないと分からない。**
    //   🔴 出るのは**形の変化（シェイプキー）を当てている間だけ**。歩きの形は
    //     5345頂点のうち 2011（38%）を動かすので、動いた先で面の裏表が入れ替わり、
    //     表だけ描く設定では描かれなくなる。動きを控える端末（形の変化が全部0）では
    //     6枚撮って1枚も欠けなかった＝**これが切り分けの決め手**。
    //   ⚠ そもそも**この立体データの材質は doubleSided: true** と書いてある
    //     （＝作った側が両面で描いてほしいと言っている）。素直にそれに従う。
    side: json.materials && prim.material != null && json.materials[prim.material]
      && json.materials[prim.material].doubleSided === false
      ? THREE.FrontSide
      : THREE.DoubleSide,
    // 板（カード）は深度を書かない（depthWrite:false）ので、深度バッファは空のまま
    // ペットの番が来る。ペットは自分の深度だけで前後が決まる＝自分の耳が顔を隠すような
    // 重なりが正しく出る。
    depthTest: true,
    depthWrite: true,
  });

  return { geometry, material, height, center: box.getCenter(new THREE.Vector3()) };
}

function modelFor(name) {
  if (!hasPet3dModel(name)) return null;
  const got = loaded.get(name);
  if (got !== undefined) return got instanceof Promise ? null : got;
  const p = buildModel(name)
    .then((m) => {
      loaded.set(name, m);
      return m;
    })
    .catch((err) => {
      console.warn("pet-3d: 立体ペットを読めませんでした", name, err);
      loaded.set(name, null);
      return null;
    });
  loaded.set(name, p);
  return null;
}

function 全部しまう() {
  for (const s of slots) {
    if (s.root.parent) s.root.parent.remove(s.root);
    if (s.el) s.el.style.visibility = "";
    s.canvas?.remove();
  }
  slots.length = 0;
  if (group && group.parent) group.parent.remove(group);
  group = null;
}

/**
 * board-3d の毎コマから呼ぶ。立体ペットを置き直して、描き直しが要るなら true を返す。
 * @param {HTMLElement} sceneEl .scene の要素（画面座標 → 場面座標の変換に使う）
 */
export function syncPet3d(sceneEl) {
  if (!enabled || !sceneEl || isDeviceLight()) {
    if (slots.length) 全部しまう();
    return false;
  }
  const els = document.querySelectorAll(".piece-pet");
  if (!els.length) {
    if (slots.length) 全部しまう();
    return false;
  }
  if (!group) {
    group = new THREE.Group();
    group.renderOrder = 100000; // 盤面の板より後に描く＝一番手前
    group.userData.pet3d = true; // 診断（board-3d の debugPet3dProbe が探す目印）
    petScene.add(group);
  }

  const sceneRect = sceneEl.getBoundingClientRect();
  const W = sceneEl.clientWidth;
  if (W <= 0 || sceneRect.width <= 0) return false;
  const stageScale = sceneRect.width / W;

  const 今 = performance.now() / 1000;
  let changed = false;
  let used = 0;
  for (const el of els) {
    const img = el.querySelector(".piece-pet-sprite");
    if (!img) continue;
    const name = petNameFromSrc(img.getAttribute("src") || "");
    const model = name ? modelFor(name) : null;
    if (!model) {
      // まだ読めていない／立体を持たないペットは、今までどおり平面のまま。
      if (img.style.visibility === "hidden") {
        img.style.visibility = "";
        changed = true;
      }
      continue;
    }
    const r = img.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;

    let slot = slots[used];
    if (!slot) {
      const mesh = new THREE.Mesh(model.geometry, model.material);
      mesh.updateMorphTargets(); // 形の変化の受け皿（influences / dictionary）を用意する
      mesh.renderOrder = 100000;
      // 🔴🔴【#1052・続き1127・絵で判明】**描く直前に深度バッファを空にする。**
      //   両面にしても（続き1126）、**札に重なった所だけ**まだ体が透けていた
      //   （ユーザー指摘「キューブの影が貫通してる？」＝そのとおりだった）。
      //   🔴 盤面の板は **depthWrite: false**（board-3d の注のとおり）＝深度を1つも書かない。
      //     つまりペットの番が来た時に深度バッファに入っているのは**前のコマの残り**で、
      //     ペットは歩いて動くので、**自分がさっき居た所の深度**に負けて頭や耳が消えていた。
      //   ⇒ ここで clearDepth() して、ペットが**自分の深度だけ**で前後を決めるようにする
      //     （耳が顔を隠す重なりは今までどおり正しく出る）。
      //   ⚠ depthTest を切る手もあるが、それだと**自分の重なりも壊れる**（後ろの面が
      //     前の面を上書きする）ので採らない。
      //   ⚠ ペットが2匹以上重なった時は、**後に描かれた方が必ず手前**になる
      //     （各自が描く前に深度を空にするため）。盤面で重なることはまず無いので良しとする。
      mesh.onBeforeRender = (r) => { r.clearDepth(); };
      const root = new THREE.Group();
      root.add(mesh);
      group.add(root);
      slot = { root, mesh, el: img };
      slots.push(slot);
      changed = true;
    } else if (slot.mesh.geometry !== model.geometry) {
      slot.mesh.geometry = model.geometry;
      slot.mesh.material = model.material;
      slot.mesh.updateMorphTargets(); // 形が変わったら受け皿も作り直す
      changed = true;
    }
    slot.el = img;
    used++;

    // 画面座標 → .scene のレイアウト座標（CSSピクセル）。
    // board-3d のカメラは「(x, -y, 0) が CSSピクセル (x, y) に写る」ように組んである。
    const cx = (r.left + r.width / 2 - sceneRect.left) / stageScale;
    const cy = (r.top + r.height / 2 - sceneRect.top) / stageScale;
    const h = r.height / stageScale;
    const scale = h / model.height;
    slot.h = h;

    const src = img.getAttribute("src") || "";
    // 【続き1115】向きは**ぱっと切り替えず回して向き直らせる**（平面の絵は差し替えしか
    //   できなかったが、立体なら回せる）。いちばん近い回り方で寄せる。
    const 目標 = FACING_TURN[facingFromSrc(src)] ?? 0;
    if (slot.turn === undefined) {
      slot.turn = 目標;
    } else if (slot.turn !== 目標) {
      let d = 目標 - slot.turn;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      slot.turn += Math.abs(d) < 0.02 || reduceMotion ? d : d * 0.22;
      changed = true;
    }

    const next = { x: cx, y: -cy, s: scale };
    const prev = slot.last;
    if (!prev || prev.x !== next.x || prev.y !== next.y || prev.s !== next.s) {
      slot.last = next;
      changed = true;
    }
    slot.root.position.set(next.x, next.y, 0);
    slot.root.scale.setScalar(scale);
    slot.root.rotation.set(0, slot.turn, 0);

    if (slot.phase === undefined) slot.phase = Math.random() * 10; // 全員が同じ拍にならないように
    if (動きを付ける(slot, model, motionFromSrc(src), 今)) changed = true;
    if (img.style.visibility !== "hidden") {
      img.style.visibility = "hidden";
      changed = true;
    }
  }

  // 余った枠を片付ける（ペットが減った時）
  while (slots.length > used) {
    const s = slots.pop();
    if (s.root.parent) s.root.parent.remove(s.root);
    if (s.el) s.el.style.visibility = "";
    s.canvas?.remove();
    changed = true;
  }
  return changed;
}

// ペットだけを盤面のキャンバスに描き、1匹ずつ小さな canvas へ写す（頭の【#1081】）。
// 🔴 キャンバスの中身は上書きされる＝**呼んだ側は、このあと必ず盤面を描き直すこと**。
// ⚠ 描いた直後（同じ処理の中）に写す。コマが終わるとキャンバスの中身は消える。
let 写した幅 = 0;
// 画面の大きさが変わってキャンバスの細かさが変わった＝じっとしていても写し直す。
export function petsNeedRedraw(renderer) {
  return slots.length > 0 && renderer.domElement.width !== 写した幅;
}
export function drawPets3d(renderer, camera, sceneEl) {
  写した幅 = renderer.domElement.width;
  const layer = document.getElementById("piece-pet-layer");
  if (!slots.length || !layer) return true; // しまった直後など。盤面だけ描き直せばよい
  renderer.render(petScene, camera);
  const src = renderer.domElement;
  const W = sceneEl.clientWidth;
  const k = src.width / W; // 場面の1pxが、キャンバスの何ピクセルか
  const sceneRect = sceneEl.getBoundingClientRect();
  const layerRect = layer.getBoundingClientRect();
  const stageScale = sceneRect.width / W;
  const ox = (sceneRect.left - layerRect.left) / stageScale;
  const oy = (sceneRect.top - layerRect.top) / stageScale;
  for (const s of slots) {
    if (!s.canvas) {
      s.canvas = document.createElement("canvas");
      s.canvas.className = "piece-pet-3d";
      layer.appendChild(s.canvas);
    }
    // 跳ねる・伸びる・傾くぶんの余白を込みで、体の高さの2倍の正方形を写す。
    // ⚠ 大きさは32刻み（呼吸で1ピクセル変わるたびに canvas を作り直さないため）。
    const n = Math.max(32, Math.ceil((s.h * 2 * k) / 32) * 32);
    const sx = Math.round(s.last.x * k - n / 2);
    const sy = Math.round(-s.last.y * k - n / 2);
    if (s.canvas.width !== n) {
      s.canvas.width = n;
      s.canvas.height = n;
      s.canvas.style.width = s.canvas.style.height = n / k + "px";
    }
    const g = s.canvas.getContext("2d");
    g.clearRect(0, 0, n, n);
    g.drawImage(src, sx, sy, n, n, 0, 0, n, n);
    // 【#1085】駒の奥に居る時は、駒の輪郭に重なる所を消す（輪郭は piece-pet.js が求める。座標はステージ）
    const cut = s.el?.behindPiece;
    if (cut) {
      g.globalCompositeOperation = "destination-out";
      g.beginPath();
      for (const c of cut) g.lineTo((c.x - ox) * k - sx, (c.y - oy) * k - sy);
      g.fill();
      g.globalCompositeOperation = "source-over";
    }
    s.canvas.style.transform = `translate(${ox + sx / k}px, ${oy + sy / k}px)`;
  }
  return true;
}

export function getPet3dGroup() {
  return group;
}

// 骨の入っていないモデルに、**体ごとの動き**を付ける（上下・傾き・伸び縮み）。
// 平面の絵は「歩く絵」「あくびの絵」と**絵そのものが差し替わる**が、立体は1つの姿しか
// 無いので、代わりに体の動かし方で見分けがつくようにする。
// 返り値: 前のコマから姿が変わったか（＝盤面を描き直す必要があるか）。
function 動きを付ける(slot, model, motion, 今) {
  const c = model.center;
  let dy = 0;
  let roll = 0;
  let pitch = 0;
  let sx = 1;
  let sy = 1;
  let sz = 1;
  if (!reduceMotion) {
    const t = 今 + slot.phase;
    if (motion === "walk") {
      // よちよち歩き: 一歩ごとに体が持ち上がり、左右に揺れる
      const w = t * 9;
      dy = Math.abs(Math.sin(w)) * 0.07;
      roll = Math.sin(w) * 0.1;
      pitch = Math.sin(w * 2) * 0.03;
    } else if (motion === "jump") {
      // 跳ねる: 伸びと縮み（上下の移動そのものは平面の時と同じ仕掛けが動かしている）
      sy = 1 + Math.sin(t * 7) * 0.1;
      sx = 1 - (sy - 1) * 0.5;
      sz = sx;
      pitch = -0.1;
    } else if (motion === "yawn") {
      // あくび: ゆっくり伸び上がってのけぞる
      const a = (Math.sin(t * 1.6) + 1) / 2;
      sy = 1 + a * 0.1;
      sx = 1 - a * 0.04;
      sz = sx;
      pitch = -a * 0.18;
      dy = a * 0.05;
    } else if (motion === "ear") {
      // 耳をぴくぴく: 小刻みに首をかしげる
      roll = Math.sin(t * 11) * 0.12;
      pitch = Math.sin(t * 5.5) * 0.04;
    } else if (motion !== "static") {
      // 待機＝呼吸。ごく小さく上下させる
      const b = t * 1.9;
      dy = Math.sin(b) * 0.025;
      sy = 1 + Math.sin(b) * 0.018;
      sx = 1 - Math.sin(b) * 0.009;
      sz = sx;
    }
  }
  // 【続き1116】形の変化（耳・脚）。体ごとの動きと合わせて「歩いている」ように見せる。
  let 耳 = 0;
  let 歩A = 0;
  let 歩B = 0;
  if (!reduceMotion) {
    const t = 今 + slot.phase;
    if (motion === "walk") {
      // 対角の2本ずつが交互に前へ出る（四つ足の歩き方）
      const w = t * 9;
      歩A = (Math.sin(w) + 1) / 2;
      歩B = 1 - 歩A;
      耳 = 0.12 + Math.sin(w) * 0.12; // 歩くたびに耳も少し揺れる
    } else if (motion === "ear") {
      耳 = 0.2 + ((Math.sin(t * 9) + 1) / 2) * 0.8;
    } else if (motion === "yawn") {
      // 🔴 マイナスにすると「逆向きの変化」になる＝耳が後ろへ寝る
      耳 = -0.25 * ((Math.sin(t * 1.6) + 1) / 2);
    } else if (motion === "jump") {
      耳 = 0.55; // 跳ねている間は耳がぴんと立つ
    } else if (motion !== "static") {
      // 待機中は、たまにピクッと耳が動くだけ
      const g = Math.sin(t * 0.7);
      耳 = g > 0.9 ? (g - 0.9) * 6 : 0;
    }
  }
  const 影響 = slot.mesh.morphTargetInfluences;
  const 名簿 = slot.mesh.morphTargetDictionary;
  if (影響 && 名簿) {
    if (名簿.ear != null) 影響[名簿.ear] = 耳;
    if (名簿.stepA != null) 影響[名簿.stepA] = 歩A;
    if (名簿.stepB != null) 影響[名簿.stepB] = 歩B;
  }
  // 🔴 回転は mesh 自身の原点（＝体のほぼ中心）のまわりで起きる。position は回転の**後**に
  //   効くので、dy は画面の上下そのものになる。
  slot.mesh.position.set(-c.x, -c.y + dy, -c.z);
  slot.mesh.rotation.set(pitch, 0, roll);
  slot.mesh.scale.set(sx, sy, sz);
  // 前のコマと同じ姿かどうかだけ見る合わせ値（描き直しの要否を決めるため）。
  const 姿 = dy + roll * 7 + pitch * 13 + sx * 29 + sy * 31 + 耳 * 37 + 歩A * 41 + 歩B * 43;
  const 変わった = slot.pose !== 姿;
  slot.pose = 姿;
  return 変わった;
}

// 動きもスプライトのファイル名から読む。
//   assets/pets/cubit/cubit-left-walk.webp → "walk"
function motionFromSrc(src) {
  const m = /-(front|back|left|right)-([a-z0-9]+)\.[a-z0-9]+$/.exec(src);
  return m ? m[2] : "idle";
}

// 向きはスプライトのファイル名から読む（piece-pet.js を触らずに済ませるため）。
//   assets/pets/cubit/cubit-left-walk.webp → "left"
function facingFromSrc(src) {
  const m = /-(front|back|left|right)-[^/]*$/.exec(src);
  return m ? m[1] : "front";
}

// 不具合報告・実測の台から中身を見るための口。
export function debugPet3dInfo() {
  return {
    enabled,
    reduceMotion,
    inScene: !!(group && group.parent),
    slots: slots.length,
    models: Array.from(loaded.entries()).map(([k, v]) => [k, v instanceof Promise ? "読み込み中" : v ? "ok" : "失敗"]),
    first: slots[0]
      ? {
          x: Math.round(slots[0].root.position.x),
          y: Math.round(slots[0].root.position.y),
          scale: Number(slots[0].root.scale.x.toFixed(2)),
          turn: Number(slots[0].root.rotation.y.toFixed(2)),
          tris: slots[0].mesh.geometry.index ? slots[0].mesh.geometry.index.count / 3 : 0,
          // 動きの様子（実測の台が時間を置いて2回読み、変わっているかを見る）
          dy: Number(slots[0].mesh.position.y.toFixed(4)),
          roll: Number(slots[0].mesh.rotation.z.toFixed(4)),
          pitch: Number(slots[0].mesh.rotation.x.toFixed(4)),
          sy: Number(slots[0].mesh.scale.y.toFixed(4)),
          耳: Number((slots[0].mesh.morphTargetInfluences?.[slots[0].mesh.morphTargetDictionary?.ear ?? -1] ?? 0).toFixed(4)),
          歩A: Number((slots[0].mesh.morphTargetInfluences?.[slots[0].mesh.morphTargetDictionary?.stepA ?? -1] ?? 0).toFixed(4)),
          形の数: slots[0].mesh.morphTargetInfluences ? slots[0].mesh.morphTargetInfluences.length : 0,
          motion: slots[0].el ? /-(?:front|back|left|right)-([a-z0-9]+)\./.exec(slots[0].el.getAttribute("src") || "")?.[1] || "?" : "?",
        }
      : null,
  };
}

function petNameFromSrc(src) {
  // assets/pets/<名>/<名>-<向き>-<動き>.webp
  const m = /assets\/pets\/([^/]+)\//.exec(src);
  return m ? m[1] : "";
}
