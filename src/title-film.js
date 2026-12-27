// 【続き1197】タイトル画面の景色と、そこへ至る短い動画。
//
// 流れ: 黒い地に HUERISE → 触る → 動画（荒野の神殿へ飛び、7色が降りてロゴになる・約8秒）
//       → 最後の絵とロゴを**普通の画像**として残し、動画は手放す → その上に入口のボタンが出る。
//
// 🔴 **import を1つも持たない葉**（置く場所と、終わった時に呼ぶ物を受け取るだけ）。
// 🔴 動画に文字は焼き込んでいない（ボタンも言語も本物の部品が上に出る）。
// 🔴 動画の音は使わない（muted）。iPhone は動画の音量をページから変えられず、
//   触った瞬間（pointerdown）には音つきの再生も許さない。音は sound.js が別に鳴らす。
// 🔴 **動画のために先へ進めなくならないこと。** 絵が 2.5 秒出なければ動画をあきらめ、
//   始まってからも長さ＋2秒で必ず終わらせる。どちらも「最後の絵とロゴ」へ着く。
// ⚠ 動画と最後の絵のロゴは同じ場所・同じ大きさ（tools ではなく合成の台で合わせた値）。
//   片方だけ動かすと、切り替わる瞬間にロゴが跳ぶ。

const 動画 = "assets/title/title-film-v1.mp4";
const 景色 = "assets/title/title-end-v1.webp";
const ロゴ = "assets/ui-v2/logo.webp";
const 動画の長さMS = 8100;
const 七色 = ["#c70025", "#ee781f", "#fabe00", "#22ac38", "#1bb8ce", "#f19ec2", "#915da3"];

/**
 * @param {HTMLElement} 置き場 #opening-screen
 * @param {{ 動画を使う: boolean }} 設定
 */
export function createTitleFilm(置き場, { 動画を使う = true } = {}) {
  const 箱 = document.createElement("div");
  箱.id = "title-film";
  const 絵 = document.createElement("div");
  絵.className = "title-film-scene";
  絵.style.backgroundImage = `url("${景色}")`;
  const 粒 = document.createElement("canvas");
  粒.className = "title-film-motes";
  粒.width = 960;
  粒.height = 540;
  const 印 = document.createElement("img");
  印.className = "title-film-logo";
  印.src = ロゴ;
  印.alt = "7 SHADES OF S:EVEN";
  箱.append(絵, 粒, 印);
  置き場.appendChild(箱);

  let 映像 = null;
  if (動画を使う) {
    try {
      映像 = document.createElement("video");
      映像.className = "title-film-video";
      映像.muted = true;
      映像.defaultMuted = true;
      映像.playsInline = true;
      映像.setAttribute("playsinline", "");
      映像.setAttribute("muted", "");
      映像.preload = "auto";
      映像.disablePictureInPicture = true;
      映像.src = 動画;
      箱.appendChild(映像);
    } catch (err) {
      映像 = null;
    }
  }

  let 終えた = false; // 最後の絵に着いた
  let 片付けた = false;
  let 粒の番号 = 0;
  const 待ち = [];
  const あとで = (fn, ms) => 待ち.push(setTimeout(fn, ms));

  function 映像を手放す() {
    const v = 映像;
    映像 = null;
    if (!v) return;
    try {
      v.pause();
      v.removeAttribute("src");
      v.load(); // iPhone は src を外しただけでは動画のメモリを返さない
    } catch (err) {
      /* 手放せなくても先へ進む */
    }
    v.remove();
  }

  // 立ちのぼる光の粒（色は7色。動画の最後と同じ動き方）。1秒に30枚まで。
  function 粒を動かす() {
    const g = 粒.getContext("2d");
    if (!g) return;
    const 札 = 七色.map((c) => {
      const e = document.createElement("canvas");
      e.width = e.height = 32;
      const q = e.getContext("2d");
      const r = q.createRadialGradient(16, 16, 0, 16, 16, 16);
      r.addColorStop(0, "#fff");
      r.addColorStop(0.18, c);
      r.addColorStop(1, "transparent");
      q.fillStyle = r;
      q.fillRect(0, 0, 32, 32);
      return e;
    });
    const 群 = Array.from({ length: 46 }, (_, i) => ({ a: i * 2.39996, r: Math.sqrt((i + 0.5) / 46), v: 0.4 + ((i * 13) % 10) / 10, s: 9 + ((i * 7) % 5) * 4 }));
    const 頭 = performance.now();
    let 前 = 0;
    const 回す = (t) => {
      if (片付けた) return;
      粒の番号 = requestAnimationFrame(回す);
      if (t - 前 < 32) return;
      前 = t;
      const T = (t - 頭) / 1000;
      const 出 = Math.min(1, T / 0.8);
      g.clearRect(0, 0, 960, 540);
      g.globalCompositeOperation = "lighter";
      群.forEach((p, i) => {
        const y = 560 - ((T * 20 * p.v + p.r * 570 + p.a * 91) % 600);
        const x = ((p.a * 137) % 960) + Math.sin(T * 0.6 + p.a) * 9;
        g.globalAlpha = 出 * 0.75 * (0.5 + 0.5 * Math.sin(T * 1.7 * p.v + p.a));
        g.drawImage(札[i % 7], x - p.s / 2, y - p.s / 2, p.s, p.s);
      });
    };
    粒の番号 = requestAnimationFrame(回す);
  }

  /** 最後の絵とロゴだけの姿にする（動画を飛ばした時も、使わない時も、ここへ着く）。 */
  function 最後の絵へ() {
    if (終えた || 片付けた) return;
    終えた = true;
    箱.classList.add("is-end");
    if (動画を使う) 粒を動かす();
    if (!映像) return;
    映像.classList.add("is-out");
    あとで(映像を手放す, 420); // 薄れ終わってから
  }

  /**
   * 触った瞬間に呼ぶ。
   * @param {{ 始まった: () => void, 終わった: () => void }} 知らせ
   */
  function 流す({ 始まった, 終わった }) {
    let 映った = false;
    let 済んだ = false;
    const 済ませる = () => {
      if (済んだ) return;
      済んだ = true;
      if (!映った) {
        映った = true;
        始まった?.(false);
      }
      最後の絵へ();
      箱.removeEventListener("pointerdown", 触った);
      箱.classList.remove("is-playing");
      終わった?.();
    };
    // 触れば飛ばせる。始まった直後の連打では飛ばさない（起動を急いで叩く人がいる）。
    const 触った = () => {
      if (映った && performance.now() - 映った時 > 700) 済ませる();
    };
    let 映った時 = 0;
    if (!映像) {
      済ませる();
      return;
    }
    箱.classList.add("is-playing");
    箱.addEventListener("pointerdown", 触った);
    const 映った印 = () => {
      if (映った || 済んだ) return;
      映った = true;
      映った時 = performance.now();
      始まった?.(true);
      あとで(済ませる, 動画の長さMS + 2000);
    };
    const v = 映像;
    if (typeof v.requestVideoFrameCallback === "function") v.requestVideoFrameCallback(映った印);
    else v.addEventListener("timeupdate", 映った印, { once: true });
    v.addEventListener("ended", 済ませる, { once: true });
    v.addEventListener("error", 済ませる, { once: true });
    あとで(() => {
      if (!映った) 済ませる();
    }, 2500);
    try {
      v.play()?.catch?.(済ませる);
    } catch (err) {
      済ませる();
    }
  }

  /** 画面を閉じた後。絵も動画も手放す。 */
  function 片付ける() {
    if (片付けた) return;
    片付けた = true;
    待ち.forEach(clearTimeout);
    cancelAnimationFrame(粒の番号);
    映像を手放す();
    粒.width = 粒.height = 1;
    絵.style.backgroundImage = "none";
    箱.remove();
  }

  return { 流す, 最後の絵へ, 片付ける };
}
