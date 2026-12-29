// 駒装飾の立体（続き1233）。王冠・翼・めぐる衛星など12種を、盤の WebGL の中で駒に付ける。
//
// - board-3d.js の駒と同じ場面に置く。駒1つにつき「根」を1つ作り、駒と同じ行列で動かす。
// - 盤のほかの物は深度を使わず、描く順だけで前後を決めている。装飾は形が込み入っているので、
//   根（駒と同じ大きさの見えない箱）で深度を空にし、駒のぶんだけ深度を書いてから、装飾を深度つきで描く。
//   だから、駒の後ろへ回った衛星や剣は、ちゃんと駒に隠れる。
// - 盤のカメラは高い所から見下ろし、盤は白っぽい。立つ物は奥へ寝かせて顔を見せ、光は足し算（白の上で消える）でなく色で塗る。
// - 光は計算しない。質感は、焼いておいた玉の絵（assets/decos/m-*.webp）から取る（スマホでも軽い）。
// - 動く物は、毎秒30コマ（スマホは20コマ）まで。動きを控える設定と「重い演出だけ減らす」では止まる。
import * as THREE from "../vendor/three.module.min.js";
import { isContinuousGlowDisabled } from "./motion-prefs.js";

const 絵の置き場 = "assets/decos/";
const 色 = { red: 0xff1f3a, orange: 0xff7a12, yellow: 0xf5b400, green: 0x00c878, blue: 0x00b4e0, pink: 0xff5fb8, purple: 0x9040ff, noir: 0x6f78a8 };
const 動く = new Set(["satellite", "wings", "circle", "cat", "flag", "butterfly", "cloud", "swords"]);

// ---- 絵と材料（全部の駒で使い回す） ----
let 描き直して = () => {};
const 絵たち = new Map();
function 絵(name) {
  let t = 絵たち.get(name);
  if (!t) {
    t = new THREE.TextureLoader().load(絵の置き場 + name + ".webp", () => 描き直して());
    t.colorSpace = THREE.SRGBColorSpace;
    絵たち.set(name, t);
  }
  return t;
}
const 材たち = new Map();
const 覚える = (key, make) => {
  if (!材たち.has(key)) 材たち.set(key, make());
  return 材たち.get(key);
};
const 玉 = (name, 追加 = {}) =>
  覚える(name + JSON.stringify(追加.key ?? ""), () => {
    const { key, ...o } = 追加;
    return new THREE.MeshMatcapMaterial({ matcap: 絵("m-" + name), transparent: true, side: THREE.DoubleSide, ...o });
  });
const 発光 = (key, o) => 覚える(key, () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, ...o }));
let 光の点 = null;
function 丸い光() {
  if (光の点) return 光の点;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.25, "rgba(255,255,255,.42)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  光の点 = new THREE.CanvasTexture(c);
  return 光の点;
}
const 光材 = (color, opacity) =>
  覚える("光" + color + opacity, () => new THREE.SpriteMaterial({ map: 丸い光(), color, opacity, transparent: true, depthWrite: false }));
const 光 = (color, size, opacity, ...pos) => {
  const s = new THREE.Sprite(光材(color, opacity));
  s.scale.set(size, size, 1);
  s.position.set(...(pos.length ? pos : [0, 0, 0]));
  return s;
};

// ---- 形 ----
const 置く = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")), new THREE.Vector3(sx, sy, sz)));
/** 同じ材料の形を1つに束ねる（描く回数を減らす）。[形, 色] の並び。 */
function 束ねる(parts) {
  const pos = [], nor = [], uv = [], col = [];
  const c = new THREE.Color();
  for (const p of parts) {
    const [g0, 塗り] = Array.isArray(p) ? p : [p, 0xffffff];
    const g = g0.index ? g0.toNonIndexed() : g0;
    c.set(塗り);
    const n = g.attributes.position.count;
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    uv.push(...(g.attributes.uv?.array ?? new Array(n * 2).fill(0)));
    for (let i = 0; i < n; i++) col.push(c.r, c.g, c.b);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return out;
}
const 形たち = new Map();
const 形 = (key, make) => {
  if (!形たち.has(key)) 形たち.set(key, make());
  return 形たち.get(key);
};
const 線の形 = (点, 曲線) => {
  const s = new THREE.Shape();
  s.moveTo(...点);
  for (const c of 曲線) (c.length === 2 ? s.lineTo(...c) : c.length === 4 ? s.quadraticCurveTo(...c) : s.bezierCurveTo(...c));
  return s;
};
const 宝石 = { key: "宝石", vertexColors: true };
const V = THREE.Vector3;

// ---- 12種。y が上、駒は1辺1の箱（底が y=0）。上に載る物は 天面から（y=0 が駒の天面）。 ----
const 作り方 = {
  crown() {
    const n = 8;
    const 金 = 形("crown金", () => {
      const p = [置く(new THREE.CylinderGeometry(0.335, 0.31, 0.12, 40, 1, true), 0, 0.06)];
      for (const y of [0, 0.12]) p.push(置く(new THREE.TorusGeometry(y ? 0.335 : 0.31, 0.02, 8, 40), 0, y, 0, Math.PI / 2));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, h = i % 2 ? 0.2 : 0.3;
        const s = 線の形([-0.13, 0], [[-0.03, h * 0.35, 0, h], [0.03, h * 0.35, 0.13, 0]]);
        p.push(置く(new THREE.ExtrudeGeometry(s, { depth: 0.018, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1, curveSegments: 6 }), Math.sin(a) * 0.335, 0.12, Math.cos(a) * 0.335, 0.16, a));
      }
      return 束ねる(p);
    });
    const 石 = 形("crown石", () => {
      const p = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, h = i % 2 ? 0.2 : 0.3, r = 0.335 + h * 0.16;
        p.push([置く(new THREE.SphereGeometry(i % 2 ? 0.026 : 0.038, 12, 8), Math.sin(a) * r, 0.14 + h, Math.cos(a) * r), i % 2 ? 0xffffff : 0xff2140]);
        p.push([置く(new THREE.OctahedronGeometry(0.036), Math.sin(a + 0.39) * 0.33, 0.06, Math.cos(a + 0.39) * 0.33), i % 2 ? 0x2c6bff : 0xff2140]);
      }
      return 束ねる(p);
    });
    const 布 = 形("crown布", () => 置く(new THREE.SphereGeometry(0.29, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.03));
    return { 上: [[金, 玉("gold")], [石, 玉("gem", 宝石)], [布, 玉("velvet")]], 傾き: [-0.5, 0, -0.08], 浮き: 0.06, 倍: 1.12 };
  },
  ribbon() {
    const 帯 = 形("ribbon帯", () => {
      const b = (sx, sz) => 置く(new THREE.BoxGeometry(1.03, 1.02, 1.03), 0, 0.505, 0, 0, 0, 0, sx, 1, sz);
      return 束ねる([b(0.19, 1), b(1, 0.19)]);
    });
    const 縁 = 形("ribbon縁", () => {
      const b = (sx, sz) => 置く(new THREE.BoxGeometry(1.018, 1.012, 1.018), 0, 0.503, 0, 0, 0, 0, sx, 1, sz);
      return 束ねる([b(0.25, 1), b(1, 0.25)]);
    });
    const 結び = 形("ribbon結び", () => {
      const p = [置く(new THREE.SphereGeometry(0.08, 18, 12), 0, 0.05)];
      for (const d of [-1, 1]) {
        const cu = new THREE.CatmullRomCurve3([[0, 0], [0.14, 0.17], [0.36, 0.2], [0.43, 0.07], [0.3, -0.01], [0.02, 0]].map((q) => new V(q[0] * d, q[1], 0)));
        const n = 28, v = [], ix = [], G = new THREE.BufferGeometry();
        for (let i = 0; i <= n; i++) {
          const q = cu.getPoint(i / n), w = 0.05 + 0.075 * Math.sin((Math.PI * i) / n);
          v.push(q.x, q.y, -w, q.x, q.y, w);
          if (i < n) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
        }
        G.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
        G.setIndex(ix);
        G.computeVertexNormals();
        p.push(置く(G, 0, 0, 0, 0, 0.45 * d));
        const q = new THREE.PlaneGeometry(0.13, 0.46, 1, 10), a = q.attributes.position;
        for (let i = 0; i < a.count; i++) {
          const y = 0.23 - a.getY(i);
          a.setXYZ(i, a.getX(i), 0.03 - y * 0.05 + 0.02 * Math.sin(y * 9), y);
        }
        q.computeVertexNormals();
        p.push(置く(q, 0, 0, 0, 0, d * 0.75));
      }
      return 束ねる(p);
    });
    return { 帯: [[縁, 玉("gold")], [帯, 玉("silk")]], 上: [[結び, 玉("silk")]], 傾き: [-0.55, 0.35, 0], 倍: 1.25 };
  },
  satellite() {
    const 中 = [];
    const 石 = 形("sat石", () => new THREE.BoxGeometry(0.21, 0.21, 0.21));
    const 尾 = 形("sat尾", () => {
      // 後ろへ細く消える帯。進む向きの反対へ伸ばす
      const v = [], c = [], ix = [], n = 22, G = new THREE.BufferGeometry();
      for (let i = 0; i <= n; i++) {
        const a = -(i / n) * 1.25, w = 0.075 * (1 - i / n), k = 0.9 * (1 - i / n);
        for (const s of [-1, 1]) {
          v.push(Math.cos(a) * (1 + s * w), 0, Math.sin(a) * (1 + s * w));
          c.push(1, 1, 1, k);
        }
        if (i < n) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      }
      G.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
      G.setAttribute("color", new THREE.Float32BufferAttribute(c, 4));
      G.setIndex(ix);
      return G;
    });
    const 輪 = 形("sat輪", () => 置く(new THREE.TorusGeometry(1, 0.012, 4, 72), 0, 0, 0, Math.PI / 2));
    for (let i = 0; i < 3; i++) {
      const c = [0xffb21a, 0x18bdf0, 0xff4fae][i], r = 0.86 + 0.06 * i, 面 = new THREE.Object3D(), 回 = new THREE.Object3D();
      面.position.y = 0.55;
      面.rotation.set([0.35, -0.5, 0.12][i], 0, [0.3, 0.42, -0.6][i]);
      面.scale.setScalar(r);
      面.add(new THREE.Mesh(輪, 発光("sat輪" + i, { color: c, opacity: 0.75 })));
      const 玉石 = new THREE.Mesh(石, 玉("gem", { key: "sat" + i, color: c }));
      玉石.position.x = 1;
      const 帯 = new THREE.Mesh(尾, 発光("sat尾" + i, { color: c, vertexColors: true }));
      帯.scale.z = i === 1 ? -1 : 1;
      回.add(玉石, 帯, 光(c, 0.62, 0.55, 1, 0, 0));
      面.add(回);
      中.push({ 面, 回, 玉石, 向: i === 1 ? 1 : -1, 始: i * 2.1 });
    }
    return {
      全: 中.map((o) => o.面),
      動き(t) {
        for (const o of 中) {
          o.回.rotation.y = o.向 * t * 0.9 + o.始;
          o.玉石.rotation.set(t, t * 1.7, 0);
        }
      },
    };
  },
  halo() {
    const g = new THREE.Object3D();
    g.position.y = 0.3;
    g.rotation.set(-0.12, 0, 0.1);
    g.scale.setScalar(1.12);
    const 輪 = new THREE.Mesh(形("halo", () => 置く(new THREE.TorusGeometry(0.4, 0.045, 10, 64), 0, 0, 0, Math.PI / 2)), 発光("halo", { color: 0xffe28a, depthWrite: true }));
    const にじみ = new THREE.Mesh(形("haloにじみ", () => 置く(new THREE.PlaneGeometry(1.3, 1.3), 0, 0, 0, -Math.PI / 2)), 発光("haloにじみ", { map: 輪の光(), color: 0xffa200 }));
    g.add(輪, にじみ);
    return { 天: [g] };
  },
  wings() {
    const 羽 = 形("wing", () => {
      const p = [];
      for (let r = 0; r < 3; r++)
        for (let i = 0; i < 8 - r; i++) {
          const L = (0.72 - 0.07 * i) * (1 - r * 0.23);
          const g = new THREE.ShapeGeometry(線の形([0, 0], [[L * 0.4, 0.085, L, 0], [L * 0.45, -0.06, 0, 0]]), 6);
          p.push([置く(g, 0.03 * i, -0.035 * i, 0.012 * r + 0.002 * i, 0, 0, 1.02 - 0.2 * i), [0xffa92e, 0xffd06b, 0xfff3cf][r]]);
        }
      return 束ねる(p);
    });
    const 中 = [-1, 1].map((d) => {
      const m = new THREE.Mesh(羽, 発光("wing", { vertexColors: true, opacity: 0.95 }));
      m.scale.set(d * 1.2, 1.2, 1);
      m.position.set(d * 0.42, 0.86, -0.3);
      m.rotation.x = -0.85;
      return { m, d };
    });
    return { 全: [...中.map((o) => o.m), 光(0xffa030, 1.2, 0.35, -0.85, 1.0, -0.6), 光(0xffa030, 1.2, 0.35, 0.85, 1.0, -0.6)], 動き: (t) => 中.forEach((o) => (o.m.rotation.y = o.d * (0.05 + Math.sin(t * 1.6) * 0.24))) };
  },
  circle(c) {
    const 陣 = new THREE.Mesh(形("circle", () => 置く(new THREE.PlaneGeometry(2.1, 2.1), 0, 0.02, 0, -Math.PI / 2)), 発光("circle" + c, { map: 絵("t-circle"), color: 色[c] }));
    const 粒 = Array.from({ length: 9 }, (_, i) => Object.assign(光(色[c], 0.13, 0.9), { u: [i * 2.4, 0.66 + 0.09 * (i % 4), (i * 0.37) % 1] }));
    return {
      全: [陣, 光(色[c], 2.5, 0.34, 0, 0.08, 0), ...粒],
      動き(t) {
        陣.rotation.y = t / 5;
        for (const s of 粒) {
          const f = (s.u[2] + t / 5) % 1;
          s.position.set(Math.cos(s.u[0]) * s.u[1], f * 0.95, Math.sin(s.u[0]) * s.u[1]);
          s.scale.setScalar(0.2 * Math.sin(f * Math.PI));
        }
      },
    };
  },
  hat() {
    const 布 = 形("hat布", () => {
      const b = new THREE.RingGeometry(0.2, 0.56, 48, 5), p = b.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getY(i), p.getX(i)), r = Math.hypot(p.getX(i), p.getY(i));
        p.setZ(i, (r - 0.2) * (0.1 + 0.16 * Math.sin(a * 3 + 0.6)));
      }
      b.computeVertexNormals();
      const k = new THREE.CylinderGeometry(0.015, 0.3, 0.78, 36, 18, true), q = k.attributes.position;
      for (let i = 0; i < q.count; i++) {
        const y = (q.getY(i) + 0.39) / 0.78, z = 1 + 0.07 * Math.sin(y * 22);
        q.setXYZ(i, q.getX(i) * z + y * y * y * 0.3, q.getY(i) - y * y * y * 0.1, q.getZ(i) * z);
      }
      k.computeVertexNormals();
      return 束ねる([置く(b, 0, 0, 0, -Math.PI / 2), 置く(k, 0, 0.39)]);
    });
    const 帯 = 形("hat帯", () => 置く(new THREE.CylinderGeometry(0.285, 0.308, 0.09, 40, 1, true), 0, 0.055));
    const 金具 = 形("hat金具", () => 置く(new THREE.TorusGeometry(0.055, 0.014, 4, 4), 0, 0.06, 0.31));
    return { 上: [[布, 玉("hat")], [帯, 玉("band")], [金具, 玉("gold")]], 傾き: [-0.62, 0.25, -0.1], 浮き: 0.1 };
  },
  cat() {
    const 耳 = 形("cat耳", () => 束ねる([-1, 1].map((d) => 置く(置く(new THREE.ConeGeometry(0.19, 0.34, 4, 1), 0, 0, 0, 0, Math.PI / 4), d * 0.31, 0.17, 0.02, -0.75, 0, -d * 0.16, 1.3, 1.3, 0.8))));
    const 内 = 形("cat内", () => 束ねる([-1, 1].map((d) => 置く(置く(new THREE.ConeGeometry(0.12, 0.23, 4, 1), 0, 0, 0, 0, Math.PI / 4), d * 0.31, 0.17, 0.1, -0.75, 0, -d * 0.16, 1.3, 1.3, 0.8))));
    const 尾 = 形("cat尾", () => {
      const cu = new THREE.CatmullRomCurve3([[0, 0, 0], [0.42, -0.02, -0.12], [0.66, 0.2, 0.05], [0.66, 0.54, 0.12], [0.52, 0.76, 0.14], [0.66, 0.91, 0.16]].map((v) => new V(...v)));
      const p = cu.getPoint(1);
      return 束ねる([new THREE.TubeGeometry(cu, 36, 0.075, 10), 置く(new THREE.SphereGeometry(0.077, 12, 8), p.x, p.y, p.z)]);
    });
    const しっぽ = new THREE.Mesh(尾, 玉("fur"));
    しっぽ.position.set(0.2, 0.12, -0.5);
    return { 上: [[耳, 玉("fur")], [内, 玉("pink")]], 全: [しっぽ], 動き: (t) => しっぽ.rotation.set(0, Math.sin(t * 1.3) * 0.16, Math.sin(t * 1.3 + 0.6) * 0.09) };
  },
  flag(c) {
    const 竿 = 形("flag竿", () => 束ねる([置く(new THREE.CylinderGeometry(0.026, 0.026, 1.0, 10), -0.3, 0.48, -0.2), 置く(new THREE.SphereGeometry(0.06, 14, 10), -0.3, 1.0, -0.2)]));
    const g = new THREE.PlaneGeometry(0.7, 0.46, 20, 5), 元 = g.attributes.position.array.slice();
    const m = new THREE.Mesh(g, 玉("cloth", { key: "flag" + c, map: 絵("t-flag-" + c) }));
    m.position.set(0.07, 0.74, -0.2);
    return {
      上: [[竿, 玉("gold")]],
      天: [m],
      傾き: [-0.7, 0, 0],
      動き(t) {
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const x = 元[i * 3] + 0.35;
          p.setZ(i, Math.sin(x * 8 - t * 3) * 0.12 * x);
          p.setY(i, 元[i * 3 + 1] - x * x * 0.08);
        }
        p.needsUpdate = true;
        g.computeVertexNormals();
      },
      片づけ: () => g.dispose(),
    };
  },
  butterfly() {
    const 羽 = 形("butterfly", () =>
      束ねる([[0.75, 0.24, 0.12], [-0.55, 0.17, 0.09]].map(([a, l, r]) => 置く(new THREE.ShapeGeometry(線の形([0, 0], [[l * 0.2, r * 1.4, l * 1.1, r * 1.2, l, 0], [l * 0.9, -r * 0.7, l * 0.3, -r * 0.5, 0, 0]]), 8), 0, 0, 0, 0, 0, a)))
    );
    const 匹 = [0x16b8ff, 0x8a5cff, 0xff5cc0, 0x22d6c8].map((c, i) => {
      const b = new THREE.Object3D();
      const w = [-1, 1].map((d) => {
        const m = new THREE.Mesh(羽, 発光("butterfly" + i, { color: c, opacity: 0.9 }));
        m.scale.x = d;
        b.add(m);
        return m;
      });
      b.add(光(c, 0.55, 0.4));
      b.scale.setScalar([1.6, 1.3, 1.2, 1.1][i]);
      return { b, w };
    });
    return {
      全: 匹.map((o) => o.b),
      動き(t) {
        匹.forEach(({ b, w }, i) => {
          const a = t * 0.7 * (i % 2 ? -1 : 1) + i * 1.57, r = 0.72 + 0.08 * (i % 3);
          b.position.set(Math.cos(a) * r, 0.8 + 0.26 * Math.sin(t * 1.3 + i * 1.7) + 0.08 * i, Math.sin(a) * r * 0.85 + 0.1);
          b.rotation.set(-1.0, -a * 0.4, 0.2, "YXZ");
          w[0].rotation.y = -(0.3 + 0.75 * Math.abs(Math.sin(t * 5 + i)));
          w[1].rotation.y = -w[0].rotation.y;
        });
      },
    };
  },
  cloud() {
    const 雲形 = 形("cloud", () =>
      束ねる([[0, 0.04, 0, 0.24], [-0.27, -0.03, 0.03, 0.17], [0.27, -0.02, 0, 0.18], [0.12, 0.12, -0.05, 0.18], [-0.13, 0.1, 0.04, 0.17], [-0.42, -0.07, 0, 0.1], [0.43, -0.07, 0.02, 0.11], [0, -0.05, 0.14, 0.17], [0.17, -0.05, 0.12, 0.13]].map(([x, y, z, r]) => 置く(new THREE.SphereGeometry(r, 18, 12), x, y, z)))
    );
    const 雲 = new THREE.Mesh(雲形, 玉("cloud"));
    雲.scale.setScalar(0.92);
    const 粒形 = 形("cloud粒", () => new THREE.OctahedronGeometry(0.06));
    const 粒 = [0xff2f48, 0xff8a1c, 0xffcf1a, 0x1fd070, 0x1cc4f4, 0xff64b8, 0x9a58ff].map((c) => new THREE.Mesh(粒形, 発光("cloud" + c, { color: c })));
    return {
      天: [雲, ...粒],
      動き(t) {
        雲.position.y = 0.5 + Math.sin(t) * 0.03;
        粒.forEach((s, i) => {
          const f = (t / 3 + i * 0.37) % 1;
          s.position.set(-0.36 + i * 0.12, 0.36 - f * 0.34, 0.1 * Math.sin(i * 2.4) + 0.3);
          s.scale.setScalar(Math.sin(f * Math.PI) + 0.01);
        });
      },
    };
  },
  swords() {
    const 刃 = 形("sword刃", () => new THREE.ExtrudeGeometry(線の形([-0.05, 0], [[-0.045, -0.52], [0, -0.64], [0.045, -0.52], [0.05, 0]]), { depth: 0.006, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.016, bevelSegments: 1 }));
    const 柄 = 形("sword柄", () => 束ねる([置く(new THREE.BoxGeometry(0.26, 0.04, 0.055), 0, 0.015), 置く(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 8), 0, 0.1), 置く(new THREE.OctahedronGeometry(0.042), 0, 0.2)]));
    const 輪 = new THREE.Object3D();
    const 本 = Array.from({ length: 5 }, (_, i) => {
      const s = new THREE.Object3D(), a = (i / 5) * Math.PI * 2;
      s.add(new THREE.Mesh(刃, 玉("silver")), new THREE.Mesh(柄, 玉("gold")));
      s.position.set(Math.sin(a) * 0.62, 0.8, Math.cos(a) * 0.62);
      s.rotation.set(-0.95, a, 0, "YXZ"); // 切っ先を外へ寝かせる（真上に近いカメラから刃が見えるように）
      s.scale.setScalar(1.15);
      輪.add(s);
      return s;
    });
    return {
      全: [輪, 光(0xffa040, 2.2, 0.2, 0, 0.3, 0)],
      動き(t) {
        輪.rotation.y = t * 0.45 + 0.2;
        本.forEach((s, i) => (s.position.y = 0.8 + Math.sin(t * 1.2 + i * 1.26) * 0.05));
      },
    };
  },
};
let 輪の絵 = null;
function 輪の光() {
  if (輪の絵) return 輪の絵;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(64, 64, 14, 64, 64, 64);
  for (const [k, a] of [[0, 0], [0.32, 0.16], [0.51, 0.85], [0.7, 0.2], [1, 0]]) r.addColorStop(k, `rgba(255,255,255,${a})`);
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  輪の絵 = new THREE.CanvasTexture(c);
  return 輪の絵;
}

export const DECO_3D_KEYS = Object.keys(作り方);

// ---- 駒に付ける ----
const 根たち = new Map(); // 駒の要素 → 根
const 箱材 = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, depthWrite: true });
let 箱形 = null;

function 組む(key, 駒の色) {
  if (!箱形) 箱形 = new THREE.BoxGeometry(0.97, 0.97, 0.97).translate(0, 0, 0.485);
  const 根 = new THREE.Object3D();
  根.matrixAutoUpdate = false;
  const 箱 = new THREE.Mesh(箱形, 箱材);
  箱.frustumCulled = false;
  根.add(箱);
  // 盤のほかの物が残した深度を消してから、駒のぶんだけ書く
  箱.onBeforeRender = (r) => {
    r.state.buffers.depth.setMask(true);
    r.clearDepth();
  };
  const d = 作り方[key](駒の色);
  // 立体は y が上・z が手前。盤は z が上・y が手前（盤の行列に上下の反転が入っている）なので、起こして裏返す。
  // 高さの違い（駒の高さ÷幅）は「天」のずれで吸う
  const 起 = new THREE.Object3D();
  起.rotation.x = Math.PI / 2;
  起.scale.z = -1;
  const 天 = new THREE.Object3D();
  if (d.傾き) 天.rotation.set(...d.傾き, "YXZ");
  if (d.倍) 天.scale.setScalar(d.倍);
  for (const [g, m] of d.上 ?? []) 天.add(new THREE.Mesh(g, m));
  for (const o of d.天 ?? []) 天.add(o);
  const 帯 = new THREE.Object3D();
  for (const [g, m] of d.帯 ?? []) 帯.add(new THREE.Mesh(g, m));
  起.add(天, 帯, ...(d.全 ?? []));
  根.add(起);
  const 子 = [];
  起.traverse((o) => {
    if (o.isMesh || o.isSprite) {
      o.frustumCulled = false;
      子.push(o);
    }
  });
  // 光る物は後（深度を書かないので、先に描くと後ろの物が上に載る）
  子.sort((a, b) => Number(!a.material.depthWrite) - Number(!b.material.depthWrite));
  子.unshift(箱);
  d.動き?.(0.6);
  根.userData.deco = { key, 色: 駒の色, 箱, 天, 帯, 子, 動き: 動く.has(key) ? d.動き : null, 浮き: d.浮き ?? 0.005, 片づけ: d.片づけ };
  return 根;
}

/** 駒1つぶん。m = 駒の左上の行列（board-3d の localMatrixTo）、w・h = 駒の大きさ、H = 天面の高さ */
export function placeDeco(pieceEl, rootGroup, m, w, h, H, sortZ, domIndex, 濃さ, onReady) {
  const key = pieceEl.dataset.pieceDeco;
  let 根 = 根たち.get(pieceEl);
  if (!作り方[key] || 濃さ < 0.35) {
    if (根) 根.visible = false;
    return;
  }
  const c = 色[pieceEl.dataset.pieceDecoColor] ? pieceEl.dataset.pieceDecoColor : "yellow";
  描き直して = onReady;
  if (根 && (根.userData.deco.key !== key || 根.userData.deco.色 !== c)) {
    外す(根);
    根 = null;
  }
  if (!根) {
    根 = 組む(key, c);
    根たち.set(pieceEl, 根);
    rootGroup.add(根);
  }
  const k = H / w, d = 根.userData.deco;
  根.matrix.copy(m).scale(new V(w, h, w));
  根.matrixWorldNeedsUpdate = true;
  d.天.position.y = k + d.浮き;
  d.帯.scale.y = d.箱.scale.z = k;
  根.userData.sortZ = sortZ;
  根.userData.domIndex = domIndex + 0.004;
  根.visible = true;
}
function 外す(根) {
  根.parent?.remove(根);
  根.userData.deco.片づけ?.();
}
export function hideDeco(pieceEl) {
  const 根 = 根たち.get(pieceEl);
  if (根) 根.visible = false;
}
/** 居なくなった駒のぶんを片づける。live = いま描いている駒 */
export function pruneDecos(live) {
  for (const [el, 根] of 根たち) {
    if (live.has(el)) continue;
    外す(根);
    根たち.delete(el);
  }
}
export function decoMeshes() {
  return 根たち.values();
}
/** 並び順が決まった後に呼ぶ。中の部品を、根のすぐ後に描く */
export function orderDecos() {
  for (const 根 of 根たち.values()) 根.userData.deco.子.forEach((o, i) => (o.renderOrder = 根.renderOrder + (i + 1) / 1000));
}
let 前のコマ = 0;
/** 動く装飾を進める。描き直しが要る時だけ true */
export function tickDecos(スマホ) {
  if (!根たち.size) return false;
  const 今 = performance.now();
  if (今 - 前のコマ < (スマホ ? 50 : 33)) return false;
  let 変わった = false;
  for (const 根 of 根たち.values()) {
    if (!根.visible || !根.userData.deco.動き) continue;
    if (!変わった && (isContinuousGlowDisabled() || matchMedia("(prefers-reduced-motion: reduce)").matches)) return false;
    根.userData.deco.動き(今 / 1000);
    変わった = true;
  }
  if (変わった) 前のコマ = 今;
  return 変わった;
}
