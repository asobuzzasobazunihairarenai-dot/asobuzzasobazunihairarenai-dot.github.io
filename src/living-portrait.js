// 【続き1240】絵のアバターを、生きているように動かす（息・まばたき・視線・顔の向き・髪・のけぞり）。
//
// 絵は描き直さない。1枚の絵を、場所ごとに少しずらして写すだけ（ずらし方は、下の FRAG の D()）。
// まばたきは、眉の下の肌を引き下ろして目を隠す。だから**目の位置を絵ごとに測った表（地図）が要る**。
// 表に無い絵は、今までどおり動かない絵のまま（呼ぶ側は何も気にしなくてよい）。
// 🔴 表を足す時は、原寸（768px）の絵で目を拡大して測る。±2px ずれると、まぶたが目からはみ出す。
// 🔴 顔を大きく回さない（turn は ±1 まで）。それ以上は絵が歪む。
// ⚠ 葉。何も import しない。動かしてよいか・いま見えているかは、呼ぶ側が渡す。

// 目: [中心x, 半分の幅, 肌の上端（眉の下）, 上のまつ毛, 下まぶた]。palEyes は肩の相棒の目
const 地図 = {
  "eidos-noir-front": { eyes: [[340, 24, 190, 201, 214.5], [427.5, 24, 190, 200.5, 214]], pal: [[517, 14.5, 312, 319, 360], [605, 20.5, 327, 335, 377]], smile: 1, aura: 0 },
  "eidos-noir-front-awakened": { eyes: [[339.6, 23.5, 189, 196.5, 213], [426, 23.5, 187, 196, 212]], pal: [[520.8, 16, 311, 317.5, 361], [606.7, 22, 325, 332.5, 376]], smile: 0.6, aura: 0.25 },
  // 目が光っているので、まばたきはしない（光が消えて見える）
  "eidos-noir-front-enraged": { eyes: null, pal: null, smile: 0, aura: 1 },
};
const 名前 = (src) => /([^/]+)\.[a-z]+(\?.*)?$/i.exec(src || "")?.[1] || "";
export function canLive(src) {
  return Object.hasOwn(地図, 名前(src));
}

const FRAG = `precision highp float;uniform sampler2D T;uniform vec3 turn,look,rim;uniform vec4 face,pal,mood;uniform vec4 e0,e1,p0,p1;uniform vec4 lows;uniform float t;varying vec2 v;
float ell(vec2 p,vec2 c,vec2 r){vec2 q=(p-c)/r;return max(0.,1.-dot(q,q));}
float bump(vec2 p,vec2 c,vec2 r){vec2 q=(p-c)/r;return exp(-dot(q,q)*1.6);}
float headW(vec2 p){float w=1.-smoothstep(285.,410.,p.y);return w*(1.-smoothstep(478.,545.,p.x)*smoothstep(225.,275.,p.y));}
float dep(vec2 p){return sqrt(ell(p,vec2(383.,205.),vec2(165.,215.)))*.8+bump(p,vec2(382.,235.),vec2(26.,48.))*.42+bump(p,vec2(382.,330.),vec2(45.,34.))*.12;}
vec2 D(vec2 p){vec2 d=vec2(0.);float w=headW(p),z=dep(p);
 d.x+=w*turn.x*(z*21.-5.);d.y+=w*turn.y*(z*15.-3.);
 vec2 r=p-vec2(383.,372.);d+=w*vec2(-r.y,r.x)*turn.z;
 float hr=w*(1.-smoothstep(0.,.36,ell(p,vec2(383.,225.),vec2(118.,160.)))),low=smoothstep(60.,320.,p.y);
 d.x+=hr*low*(sin(t*1.7+p.y*.018+p.x*.01)*3.4+sin(t*2.9+p.y*.04)*1.1);d.y+=hr*sin(t*1.3+p.x*.03)*.9;
 float b=face.z,sh=smoothstep(330.,470.,p.y)*(1.-smoothstep(560.,768.,p.y));
 d.y-=b*(sh*5.5+w*3.2);d.x+=b*sh*(p.x-380.)*.013;d.x+=turn.x*3.5*smoothstep(768.,420.,p.y)*(1.-w);
 float f=smoothstep(0.,.3,ell(p,vec2(573.,362.),vec2(112.,125.)));
 d.y+=f*pal.y;d.x+=f*pal.z*(1.+.8*sqrt(ell(p,vec2(573.,345.),vec2(95.,95.))));
 float tl=smoothstep(655.,690.,p.x)*(1.-smoothstep(440.,475.,p.y));
 d.x+=tl*sin(t*1.5+p.y*.026)*7.*smoothstep(470.,170.,p.y);d.y+=tl*sin(t*1.1+p.x*.05)*3.;
 float au=mood.y*(1.-smoothstep(0.,.25,ell(p,vec2(383.,240.),vec2(170.,250.))))*(1.-smoothstep(380.,520.,p.y))*(1.-f);
 d.x+=au*(sin(t*4.1+p.y*.035)*6.+sin(t*6.3+p.y*.07+p.x*.02)*3.);d.y+=au*sin(t*5.+p.x*.04)*5.;
 float bl=bump(p,vec2(345.,182.),vec2(34.,13.)),br=bump(p,vec2(422.,182.),vec2(34.,13.));
 d.y+=face.x*(bl*smoothstep(325.,365.,p.x)+br*smoothstep(440.,400.,p.x)+.35*(bl+br))*4.5;
 float ml=bump(p,vec2(352.,303.),vec2(15.,13.)),mr=bump(p,vec2(411.,302.),vec2(15.,13.));
 d.y-=face.y*(ml*3.6+mr*5.);d.x+=face.y*(mr*2.-ml*1.6);return d;}
vec2 lid(vec2 p,vec4 e,float yl,float k){float u=(p.x-e.x)/max(e.y,1.),q=1.-u*u;if(q<=0.||e.y<1.)return p;q=sqrt(q);
 float mid=yl-1.5,yt=mix(mid,e.w,q),yb=mix(yt-1.,e.z,smoothstep(0.,.35,q));yl=mix(mid,yl,q);
 if(p.y<yb||p.y>yl||yl-yt<.6)return p;float L=yt+k*(yl-yt)*.93;
 if(p.y<L)p.y=yb+(p.y-yb)*(yt-yb)/(L-yb);else p.y=yt+(p.y-L)*(yl-yt)/(yl-L);return p;}
float A(vec2 p){return texture2D(T,p/768.).a;}
void main(){vec2 p=v*768.;vec2 s=p-D(p);s=p-D(s);s=p-D(s);vec2 q=s;
 s=lid(s,e0,lows.x,look.x);s=lid(s,e1,lows.y,look.x);s=lid(s,p0,lows.z,pal.x);s=lid(s,p1,lows.w,pal.x);
 if(e0.y>1.)s-=look.yz*(bump(s,vec2(e0.x-1.,(e0.w+lows.x)*.5),vec2(13.,8.))+bump(s,vec2(e1.x,(e1.w+lows.y)*.5),vec2(13.,8.)))*vec2(3.6,1.8);
 vec4 c=texture2D(T,s/768.);
 float w=headW(q),nx=dep(q+vec2(2.5,0.))-dep(q-vec2(2.5,0.));c.rgb*=1.+w*clamp(-nx*turn.x*5.,-.24,.24);
 c.rgb+=c.a*bump(q,vec2(371.,595.),vec2(40.,46.))*vec3(.30,.24,.62)*((.5+.5*sin(t*1.9))*.55+face.w*1.5)*(.35+c.b*1.6);
 c.rgb+=c.a*smoothstep(655.,690.,q.x)*c.rgb*vec3(.4,.5,.9)*(.6+.6*sin(t*2.3-q.y*.03));
 float a0=0.,g=0.;for(int i=0;i<4;i++){float R=3.+float(i)*4.8;a0+=A(s+vec2(R,R*.3))*A(s+vec2(-R,R*.3))*A(s+vec2(0.,-R));
  float G=5.+float(i)*6.;g+=(A(s+vec2(G,0.))+A(s-vec2(G,0.))+A(s+vec2(0.,G))+A(s-vec2(0.,G)))*.25;}
 a0=pow(clamp(1.-a0*.25,0.,1.),1.5);c.rgb+=c.a*a0*rim*(.34+dot(c.rgb,vec3(.8)));
 c.rgb*=mood.x;c+=vec4(rim,.55)*(1.-c.a)*pow(clamp(g*.25,0.,1.),1.7)*mood.z;
 float fd=(1.-smoothstep(560.,745.,p.y))*smoothstep(0.,60.,p.x)*smoothstep(768.,708.,p.x);gl_FragColor=c*fd;}`;
const VERT = "attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}";

let 描ける = true; // 一度でも失敗したら、この起動の間は今までの絵に戻す
const 生きている = new Map(); // 絵の入れ物 → 状態
let raf = 0;
let 前のコマ = 0;
let 見えているか = () => true;

export function setLivingVisibility(fn) {
  見えているか = fn;
}

function 用意(canvas) {
  const G = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false, depth: false });
  if (!G) return null;
  const P = G.createProgram();
  for (const [k, s] of [[G.VERTEX_SHADER, VERT], [G.FRAGMENT_SHADER, FRAG]]) {
    const x = G.createShader(k);
    G.shaderSource(x, s);
    G.compileShader(x);
    G.attachShader(P, x);
  }
  G.bindAttribLocation(P, 0, "a");
  G.linkProgram(P);
  if (!G.getProgramParameter(P, G.LINK_STATUS)) return null;
  G.useProgram(P);
  G.bindBuffer(G.ARRAY_BUFFER, G.createBuffer());
  G.bufferData(G.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), G.STATIC_DRAW);
  G.enableVertexAttribArray(0);
  G.vertexAttribPointer(0, 2, G.FLOAT, false, 0, 0);
  const 場所 = new Map();
  const U = (n, ...a) => {
    if (!場所.has(n)) 場所.set(n, G.getUniformLocation(P, n));
    G[`uniform${a.length}f`](場所.get(n), ...a);
  };
  return { G, U };
}

// el: 絵の入れ物（中に img が在る）。同じ絵で何度呼んでもよい。phone は細かさを落とす
export function animatePortrait(el, src, { color = "", phone = false, size = phone ? 320 : 480 } = {}) {
  if (!描ける || !canLive(src)) return stopPortrait(el);
  let s = 生きている.get(el);
  if (!s) {
    const canvas = document.createElement("canvas");
    canvas.className = "living-portrait";
    canvas.width = canvas.height = size;
    let gl = null;
    try {
      gl = 用意(canvas);
    } catch (err) {
      console.warn("アバターを動かす準備に失敗", err);
    }
    if (!gl) {
      描ける = false;
      return;
    }
    s = { el, canvas, ...gl, src: "", tex: null, map: null, 始: performance.now(), 乱: Math.random() * 60, turn: 0, turnTo: false, hitAt: -1e9, gladAt: -1e9, nextBlink: 0, blinkAt: -1e9, palBlink: 0, palAt: -1e9, glanceAt: -1e9, nextGlance: 0, glanceTo: 1, rim: [0.6, 0.7, 0.9], phone };
    canvas.addEventListener("webglcontextlost", () => {
      if (生きている.get(el)?.canvas !== canvas) return; // 自分で片づけた時（stopPortrait）も、この合図が来る
      描ける = false;
      for (const x of [...生きている.keys()]) stopPortrait(x);
    });
    el.appendChild(canvas);
    生きている.set(el, s);
  }
  if (s.colorName !== color) {
    s.colorName = color;
    el.style.color = color || "#dfe6f2";
    const m = getComputedStyle(el).color.match(/[\d.]+/g);
    if (m) s.rim = m.slice(0, 3).map((x) => Number(x) / 255);
  }
  if (s.src !== src) {
    s.src = src;
    const img = new Image();
    img.onload = () => {
      if (s.src !== src || 生きている.get(el) !== s) return; // もう別の絵になった
      try {
        let 元 = img;
        if (phone) {
          元 = document.createElement("canvas");
          元.width = 元.height = 512;
          元.getContext("2d").drawImage(img, 0, 0, 512, 512);
        }
        const { G } = s;
        const tex = G.createTexture();
        G.pixelStorei(G.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        G.bindTexture(G.TEXTURE_2D, tex);
        G.texImage2D(G.TEXTURE_2D, 0, G.RGBA, G.RGBA, G.UNSIGNED_BYTE, 元);
        for (const k of [G.TEXTURE_MIN_FILTER, G.TEXTURE_MAG_FILTER]) G.texParameteri(G.TEXTURE_2D, k, G.LINEAR);
        for (const k of [G.TEXTURE_WRAP_S, G.TEXTURE_WRAP_T]) G.texParameteri(G.TEXTURE_2D, k, G.CLAMP_TO_EDGE);
        if (s.tex) G.deleteTexture(s.tex);
        s.tex = tex;
        s.map = 地図[名前(src)];
        描く(s, performance.now());
        el.classList.add("is-living"); // 描けてから、元の絵を隠す
      } catch (err) {
        console.warn("アバターの絵を渡せなかった", err);
        stopPortrait(el);
      }
    };
    img.onerror = () => {
      if (s.src === src) stopPortrait(el); // 元の絵（img）がそのまま見える
    };
    img.src = src;
  }
  if (!raf) raf = requestAnimationFrame(回す);
}

export function stopPortrait(el) {
  const s = 生きている.get(el);
  if (!s) return;
  生きている.delete(el);
  el.classList.remove("is-living");
  el.style.color = "";
  s.canvas.remove();
  s.G.getExtension("WEBGL_lose_context")?.loseContext();
}

// 手番かどうか
export function setPortraitTurn(el, on) {
  const s = 生きている.get(el);
  if (s) s.turnTo = !!on;
}
// kind: "hit"＝やられた / "glad"＝うまくいった
export function reactPortrait(el, kind) {
  const s = 生きている.get(el);
  if (!s) return;
  if (kind === "hit") s.hitAt = performance.now();
  else if (kind === "glad") s.gladAt = performance.now();
}

const 坂 = (a, b, x) => {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
const 山 = (t, a, b, c, d) => 坂(a, b, t) * (1 - 坂(c, d, t));
const 閉じ = (秒, 長) => {
  const u = 秒 / 長;
  return u < 0 || u > 1 ? 0 : u < 0.35 ? 坂(0, 0.35, u) : 1 - 坂(0.45, 1, u);
};

function 描く(s, now, dt = 0) {
  const { U, G, map } = s;
  if (!map) return;
  const t = (now - s.始) / 1000 + s.乱;
  s.turn += ((s.turnTo ? 1 : 0) - s.turn) * Math.min(1, dt * 3.2);
  const A = s.turn;
  const h = (now - s.hitAt) / 1000;
  const B = 山(h, 0, 0.12, 1.3, 2.2);
  const C = 山((now - s.gladAt) / 1000, 0.1, 0.7, 2.8, 3.6);
  const 揺 = h > 0 && h < 1.2 ? Math.exp(-h * 4) * Math.sin(h * 26) : 0;
  if (now > s.nextBlink) {
    if (s.nextBlink) s.blinkAt = now;
    s.nextBlink = now + (Math.random() < 0.16 ? 330 : 2200 + Math.random() * 3800); // たまに2回続ける
  }
  if (now > s.palBlink) {
    if (s.palBlink) s.palAt = now;
    s.palBlink = now + 1800 + Math.random() * 4200;
  }
  if (now > s.nextGlance) {
    if (s.nextGlance) {
      s.glanceAt = now;
      s.glanceTo = Math.random() < 0.5 ? -1 : 1;
    }
    s.nextGlance = now + 6000 + Math.random() * 8000;
  }
  const g = (now - s.glanceAt) / 1000;
  const 横 = 山(g, 0.15, 0.75, 1.5, 2.2) * s.glanceTo * (1 - B);
  const 目 = 山(g, 0, 0.2, 1.45, 1.8) * s.glanceTo * (1 - B);
  const yaw = Math.sin(t * 0.62) * 0.3 + Math.sin(t * 1.13 + 1) * 0.1 + 横 * 0.7 - B * 0.9 + 揺 * 0.5;
  // 自分の番は、盤を見下ろして考える
  const pit = Math.sin(t * 0.8) * 0.12 + A * 0.4 - B * 0.6 - C * 0.32;
  U("turn", Math.max(-1, Math.min(1, yaw)), pit, Math.sin(t * 0.5) * 0.007 - A * 0.016 + B * 0.045 + C * 0.02 + 揺 * 0.02);
  U("look", Math.max(閉じ((now - s.blinkAt) / 1000, 0.26), B * 0.18, C * 0.12), yaw * 0.35 + 目, A * 0.7 - C * 0.2);
  U("face", B, C * map.smile, Math.sin(t * 1.55) * 0.5 + 0.5 + B * 0.6, 山(h, 0, 0.1, 0.2, 1.2) + C * 0.7);
  U("pal", 閉じ((now - s.palAt) / 1000, 0.22), Math.sin(t * 1.55 - 0.5) * -3 + 山(h, 0, 0.1, 0.2, 1.4) * 6 - Math.abs(Math.sin(t * 5.2)) * C * 7, yaw * 3, 0);
  const 光 = 0.42 + A * 0.5 + C * 0.4;
  U("mood", 0.86 + A * 0.18, map.aura, 0.32 + A * 0.4, 0);
  U("rim", s.rim[0] * 光, s.rim[1] * 光, s.rim[2] * 光);
  const [e0, e1] = map.eyes || [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
  const [p0, p1] = map.pal || [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
  U("e0", ...e0.slice(0, 4));
  U("e1", ...e1.slice(0, 4));
  U("p0", ...p0.slice(0, 4));
  U("p1", ...p1.slice(0, 4));
  U("lows", e0[4], e1[4], p0[4], p1[4]);
  U("t", t % 600);
  G.viewport(0, 0, s.canvas.width, s.canvas.height);
  G.clearColor(0, 0, 0, 0);
  G.clear(G.COLOR_BUFFER_BIT);
  G.drawArrays(G.TRIANGLE_STRIP, 0, 4);
}

function 回す(now) {
  raf = 0;
  if (!生きている.size) return;
  raf = requestAnimationFrame(回す);
  const 間 = now - 前のコマ;
  const phone = 生きている.values().next().value.phone;
  if (間 < (phone ? 48 : 32)) return; // 毎秒20コマ（PCは30）
  前のコマ = now;
  for (const s of [...生きている.values()]) {
    if (!s.el.isConnected) stopPortrait(s.el);
    else if (見えているか(s.el)) 描く(s, now, Math.min(0.1, 間 / 1000));
  }
}
