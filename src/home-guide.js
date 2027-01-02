// 【続き1247】ホームを初めて開いた人に、案内役がホームを案内する（5つ・触ると次へ）。
//
// 案内役の姿: 黒い芯に、ゲームの7色の湯気をまとう球。絵は使わず、1枚の四角に式だけで描く。
// 🔴 案内役は名乗らない（ユーザー判断）。
// 🔴 出すのは1回だけ・まだ一度も遊んでいない人だけ（first-steps.js の needsHomeGuide）。設定からいつでも見直せる。
// 🔴 待たせない: 触ればすぐ次へ。いつでも「とばす」。最後の「はじめる」は、そのまま物語チュートリアルに入る。
// 🔴 セリフ（ui-text.js の homeGuide.1〜5）を変えたら、声（assets/sounds/voice/guide-<ja|en>-<番号>.mp3）も作り直す。
// 光らせる所はキューブや左の列の実際の位置を測って決める（並びを変えても追いかける）。
import { isDeviceLight } from "./device-light.js";
import { getLang } from "./i18n.js";
import { isContinuousGlowDisabled } from "./motion-prefs.js";
import { isRivalVoiceOn } from "./rival-words.js";
import { isVoicePlaying, playVoice, stopVoice } from "./sound.js";
import { t } from "./ui-text.js";
import { isShownOnScreen } from "./ui-helpers.js";

// 光らせる所（タイルの data-tile）と、案内役のいる所。[x, y] は 1600x900 の台の上。
const 場面 = [
  { 光: [], 居る: () => [800, 378] },
  { 光: ["ranked", "friendly", "cpu"], 居る: (箱) => [箱[0].x, Math.max(187, 箱[0].y - 箱[0].w * 0.69)] },
  { 光: ["codex", "shop"], 居る: () => [800, 500] },
  { 光: ["mypage"], 居る: (箱) => [箱[0].x + 箱[0].w * 1.3, 箱[0].y + 38] },
  { 光: ["tutorial"], 居る: (箱) => [箱[0].x + 箱[0].w * 1.18, 箱[0].y - 箱[0].w * 0.47] },
];
const なめらか = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const 間 = (a, b, k) => a + (b - a) * k;

const 頂点 = "attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}";
const 式 = `precision highp float;varying vec2 v;uniform float t;uniform float talk;
float h(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fb(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return s;}
vec3 c7(float i){i=mod(i,7.);if(i<.5)return vec3(.92,.27,.24);if(i<1.5)return vec3(.95,.55,.22);if(i<2.5)return vec3(.95,.82,.35);if(i<3.5)return vec3(.36,.78,.45);if(i<4.5)return vec3(.32,.66,.95);if(i<5.5)return vec3(.95,.55,.74);return vec3(.60,.42,.92);}
vec3 hue(float x){x=fract(x)*7.;float i=floor(x);return mix(c7(i),c7(i+1.),smoothstep(.15,.85,x-i));}
void main(){vec2 p=v*1.25;p.y+=.06;float r=length(p),a=atan(p.y,p.x);
 float br=1.+.025*sin(t*1.1)+.03*talk*sin(t*9.);float R=.40*br;
 vec2 d=p/max(r,1e-3);
 vec3 q=vec3(d*1.7,r*2.6-t*.34)+vec3(0.,-t*.16,t*.05);
 float w=fb(q+1.6*fb(q*1.4+t*.07));float w2=fb(vec3(p*3.4-vec2(0.,t*.42),t*.13)+w*1.5);
 R+=.075*(w-.48)+.03*(w2-.5);
 float out_=smoothstep(R-.09,R+.05,r);
 float up=.5+.5*d.y;float reach=mix(.26,.62,up)*(.55+.9*w);
 float s=clamp(1.-(r-R)/reach,0.,1.);
 float steam=out_*pow(s,1.7)*smoothstep(.28,.72,w*.55+w2*.6)*1.5;
 float rim=exp(-pow((r-R)/.045,2.))*smoothstep(.25,.75,w2)*.85;
 float hu=a/6.2832+.5+.10*w+.02*t;vec3 col=mix(vec3(.95),hue(hu),.86);
 float core=1.-smoothstep(R-.10,R+.05,r);float z=sqrt(max(0.,1.-r*r/(R*R)));
 float vein=smoothstep(.56,.80,fb(vec3(p*4.2,t*.10+z*1.6)+w))*(1.-z*.55)*.5;
 vec3 inner=hue(hu+.12)*vein*.55+col*pow(1.-z,3.)*.42;
 float eye=exp(-dot(p,p)/.02)*(.05+.30*talk*(.5+.5*sin(t*9.)));
 inner+=vec3(1.)*eye*.9;
 float halo=exp(-max(0.,r-R)*5.)*.17*out_*smoothstep(1.05,.55,r);
 vec3 c=col*(steam+rim*1.05+halo)+core*inner;float al=clamp(max(core*.97,steam*.85+rim*.8+halo*.5),0.,1.);
 float edge=smoothstep(1.22,.95,r);gl_FragColor=vec4(c*edge,al*edge);}`;

// 描く関数 (秒, 話しているか 0〜1) を返す。WebGL が使えなければ null（CSS の簡単な玉のまま）。
function 姿を用意する(canvas) {
  const g = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true });
  if (!g) return null;
  try {
    const 組 = g.createProgram();
    for (const [種, 文] of [[g.VERTEX_SHADER, 頂点], [g.FRAGMENT_SHADER, 式]]) {
      const s = g.createShader(種);
      g.shaderSource(s, 文);
      g.compileShader(s);
      g.attachShader(組, s);
    }
    g.linkProgram(組);
    if (!g.getProgramParameter(組, g.LINK_STATUS)) return null;
    g.useProgram(組);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    const 点 = g.getAttribLocation(組, "p");
    g.enableVertexAttribArray(点);
    g.vertexAttribPointer(点, 2, g.FLOAT, false, 0, 0);
    const 秒 = g.getUniformLocation(組, "t");
    const 話 = g.getUniformLocation(組, "talk");
    return (a, b) => {
      if (g.isContextLost()) return;
      g.viewport(0, 0, canvas.width, canvas.height);
      g.clearColor(0, 0, 0, 0);
      g.clear(g.COLOR_BUFFER_BIT);
      g.uniform1f(秒, a);
      g.uniform1f(話, b);
      g.drawArrays(g.TRIANGLES, 0, 3);
    };
  } catch {
    return null;
  }
}

let いま = null; // 出ている案内の片づけ方
let 支度 = null; // 先に作っておいた玉 { 玉, 描く }

const 声の名 = (n) => (getLang() === "en" ? `guide-en-${n}` : `guide-ja-${n === 2 ? "2b" : n}`); // 2b ＝「橙」の上げ下げを直した物（だいだ＼い）
// 声を先に受け取って、端末の控えに入れておく
const 声を取る = (n) => {
  if (isRivalVoiceOn()) fetch(`assets/sounds/voice/${声の名(n)}.mp3`).then((r) => r.arrayBuffer()).catch(() => {});
};

function 玉を作る() {
  const 玉 = document.createElement("canvas");
  玉.className = "hg-orb";
  玉.width = 玉.height = document.body.classList.contains("is-phone-device") ? 260 : 416;
  const 描く = 姿を用意する(玉);
  if (!描く) 玉.classList.add("is-plain");
  return { 玉, 描く };
}

/** 【続き1248】描く準備は重い（遅い端末で1秒ほど）ので、利用規約を読んでいる間に済ませる。同意したらすぐ案内が始まる。 */
export async function prepareHomeGuide() {
  const { needsHomeGuide } = await import("./first-steps.js");
  if (!needsHomeGuide()) return;
  声を取る(1);
  setTimeout(() => {
    if (支度 || いま || !document.getElementById("legal-consent-modal")) return;
    支度 = 玉を作る();
    支度.描く?.(0, 0);
  }, 500);
}

/** ホームを案内する。「はじめる」が押されたら true、とばした・あとで・ホームが閉じたら false。 */
export function playHomeGuide() {
  いま?.(false);
  const home = document.getElementById("home-screen");
  if (!home) return Promise.resolve(false);
  return new Promise((終わった) => {
    const 作る = (tag, name, 文) => {
      const el = document.createElement(tag);
      el.className = name;
      if (文) el.textContent = 文;
      return el;
    };
    const 幕 = 作る("div", "");
    幕.id = "home-guide";
    幕.setAttribute("role", "dialog");
    幕.tabIndex = -1;
    const 闇 = 作る("canvas", "hg-dark");
    闇.width = 800;
    闇.height = 450;
    const { 玉, 描く } = 支度 || 玉を作る();
    支度 = null;
    const 帯 = 作る("div", "hg-band");
    const 文 = 作る("p", "hg-text");
    文.setAttribute("aria-live", "polite");
    const 点々 = 作る("div", "hg-dots");
    for (const _ of 場面) 点々.appendChild(作る("i", ""));
    const 押す = 作る("div", "hg-buttons");
    const はじめる = 作る("button", "hg-go", t("homeGuide.start"));
    const あとで = 作る("button", "hg-later", t("homeGuide.later"));
    const とばす = 作る("button", "hg-skip", t("homeGuide.skip"));
    for (const b of [はじめる, あとで, とばす]) b.type = "button";
    押す.append(はじめる, あとで);
    帯.append(文, 押す, 点々, とばす);
    幕.append(闇, 玉, 帯);
    document.body.appendChild(幕);
    document.body.classList.add("home-guide-on"); // 下の「次にやること」を引っ込める

    const 静か = isDeviceLight() || isContinuousGlowDisabled() || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const 筆 = 闇.getContext("2d");
    let 番 = 0;
    let 前の所 = null;
    let 箱 = [];
    let 所 = [800, 378];
    let 始めた = performance.now();
    let 出た時 = 始めた;
    let 前のコマ = 0;
    let 済んだ絵 = "";
    let 輪 = 0;

    // 画面の上の位置を、1600x900 の台の上の位置に直す（スマホは画面全体が縮んでいる）
    const 測る = (key) => {
      const el = home.querySelector(`.home-screen-tile[data-tile="${key}"]`);
      const 台 = 幕.getBoundingClientRect();
      if (!el || !台.width) return null;
      const r = el.getBoundingClientRect();
      const k = 1600 / 台.width;
      const 所 = (q) => ({ x: (q.left + q.width / 2 - 台.left) * k, y: (q.top + q.height / 2 - 台.top) * k, w: q.width * k, h: q.height * k });
      const 名 = el.querySelector(".home-screen-tile-label");
      if (!名) return { ...所(r), 名: null };
      const 字 = document.createRange(); // 名前の箱は字より広いので、字そのものの幅を測る
      字.selectNodeContents(名);
      return { ...所(r), 名: 所(字.getBoundingClientRect()) };
    };
    const 進む = (次) => {
      前の所 = 番 === 次 ? null : 所;
      番 = 次;
      箱 = 場面[番].光.map(測る).filter(Boolean);
      所 = 箱.length === 場面[番].光.length ? 場面[番].居る(箱) : [800, 378];
      始めた = performance.now();
      済んだ絵 = "";
      文.textContent = t(`homeGuide.${番 + 1}`);
      文.classList.remove("is-new");
      void 文.offsetWidth; // 文が変わるたびに、もう一度ふわっと出す
      文.classList.add("is-new");
      [...点々.children].forEach((d, i) => d.classList.toggle("is-on", i === 番));
      const 最後 = 番 === 場面.length - 1;
      幕.classList.toggle("is-last", 最後);
      if (最後) はじめる.focus({ preventScroll: true });
    };
    // 声は文字を待たせない。触って次へ進むと、そこで止まる。次の声は先に取っておく。
    const 話す = () => {
      if (!isRivalVoiceOn()) return;
      void playVoice(声の名(番 + 1), 番 ? 2500 : 8000); // 始まりはホームを開いた直後で忙しいので、長めに待つ
      if (番 < 場面.length - 1) 声を取る(番 + 2);
    };
    const 闇を塗る = (濃さ, 明るさ) => {
      const 印 = `${番}|${濃さ.toFixed(2)}|${明るさ.toFixed(2)}`;
      if (印 === 済んだ絵 || !筆) return; // 変わらないコマは塗り直さない
      済んだ絵 = 印;
      筆.globalCompositeOperation = "source-over";
      筆.clearRect(0, 0, 800, 450);
      筆.fillStyle = `rgba(4, 5, 9, ${0.64 * 濃さ})`;
      筆.fillRect(0, 0, 800, 450);
      筆.globalCompositeOperation = "destination-out";
      // キューブは丸く、その名前は横長に、暗さをくり抜く（隣の名前まで明るくしない）
      const くり抜く = (x, y, 横, 縦, 芯) => {
        筆.save();
        筆.translate(x / 2, y / 2);
        筆.scale(横 / 2, 縦 / 2);
        const 光 = 筆.createRadialGradient(0, 0, 芯, 0, 0, 1);
        光.addColorStop(0, `rgba(0, 0, 0, ${明るさ})`);
        光.addColorStop(1, "rgba(0, 0, 0, 0)");
        筆.fillStyle = 光;
        筆.fillRect(-1, -1, 2, 2);
        筆.restore();
      };
      for (const b of 箱) {
        くり抜く(b.x, b.y, b.w * 0.6, b.w * 0.6, 0.72);
        if (b.名) くり抜く(b.名.x, b.名.y, b.名.w * 0.6 + 6, b.名.h * 0.72, 0.8);
      }
    };
    const コマ = (今) => {
      if (!home.isConnected) return 閉じる(false); // 言語の切り替えなどで、ホームが作り直された
      輪 = requestAnimationFrame(コマ);
      if (今 - 前のコマ < 30) return; // 毎秒30コマまで
      前のコマ = 今;
      const u = 静か ? 9 : (今 - 始めた) / 1000;
      const 出 = 静か ? 1 : なめらか((今 - 出た時) / 1200);
      const k = 前の所 ? なめらか(u / 0.8) : 1;
      const 元 = 前の所 || 所;
      const x = 間(元[0], 所[0], k);
      const y = 間(元[1], 所[1], k) - (静か ? 0 : Math.sin(k * Math.PI) * 32 + Math.sin(今 / 667) * 8);
      玉.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${((番 ? 0.92 : 1.12) * (0.6 + 0.4 * 出)).toFixed(3)})`;
      玉.style.opacity = 出;
      if (!静か || !済んだ絵) 描く?.(静か ? 7 : (今 - 出た時) / 1000 + 3, !静か && ((u > 0.5 && u < 2.6) || isVoicePlaying()) ? 1 : 0);
      闇を塗る(出, なめらか((u - 0.35) / 0.45));
    };
    const 閉じる = (始める) => {
      if (!いま) return;
      いま = null;
      stopVoice();
      cancelAnimationFrame(輪);
      document.removeEventListener("keydown", 鍵, true);
      window.removeEventListener("resize", 測り直す);
      document.body.classList.remove("home-guide-on");
      幕.classList.add("is-leaving");
      setTimeout(() => {
        玉.getContext("webgl")?.getExtension("WEBGL_lose_context")?.loseContext();
        幕.remove();
      }, 始める || !home.isConnected ? 0 : 350);
      終わった(始める);
    };
    const 次へ = () => {
      if (performance.now() - 始めた < 250) return; // 2回続けて触れてしまった分は数えない
      if (番 >= 場面.length - 1) return;
      進む(番 + 1);
      話す();
    };
    const 測り直す = () => {
      const 時 = 始めた;
      進む(番);
      始めた = Math.min(時, performance.now() - 900);
    };
    const 鍵 = (e) => {
      if (e.key === "Escape") 閉じる(false);
      else if (e.key === "ArrowRight" || ((e.key === "Enter" || e.key === " ") && !e.target?.closest?.("#home-guide button"))) 次へ();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    幕.addEventListener("click", (e) => {
      e.stopPropagation();
      if (e.target === はじめる) 閉じる(true);
      else if (e.target === あとで || e.target === とばす) 閉じる(false);
      else 次へ();
    });
    document.addEventListener("keydown", 鍵, true);
    window.addEventListener("resize", 測り直す);
    いま = 閉じる;
    幕.focus({ preventScroll: true });
    進む(0);
    話す();
    輪 = requestAnimationFrame(コマ);
  });
}

/** 初めての人にだけ出す。タイトルの幕やほかの窓が片づくまで待つ。出した時は、押された結果を返す。 */
export async function maybePlayHomeGuide({ 始める }) {
  const { needsHomeGuide, noteHomeGuided } = await import("./first-steps.js");
  const home = document.getElementById("home-screen");
  const ふさがり = "#opening-screen, #story-film, .so7-modal-backdrop, #legal-consent-modal, #bug-thanks-modal, #title-unlock, #home-match-choice";
  while (needsHomeGuide()) {
    if (!home?.isConnected) return;
    if (!document.hidden && !isShownOnScreen(ふさがり)) {
      noteHomeGuided();
      if (await playHomeGuide()) 始める();
      return;
    }
    await new Promise((r) => setTimeout(r, 60));
  }
}
