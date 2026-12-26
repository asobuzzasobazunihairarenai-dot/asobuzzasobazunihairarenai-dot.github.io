// 【続き1088・ユーザー要望】HUERISE の紙からタイトル画面へ移る演出。
//
// ユーザー「**ヒュライズからのタイトル画面とかもっとカッコよくしたいです！
//   燃えていく感じ以外でもっとかっこいい演出案ある？？**」
// ⇒ 4案を出して選んでもらった（2026-12-13）＝**「光が紙を7つに裁つ」**。
//   7色の光の筋が次々に紙を走って断ち切り、7枚の破片がそれぞれの色をまといながら
//   下へ滑り落ちて、その下からタイトル画面が現れる。
//
// 🔴 **import を1つも持たない葉**（紙の要素を受け取って、演出を乗せて、片付けるだけ）。
//
// ⚠ **燃える演出（opening-screen.js の buildHueriseBurn）は消していない。**
//   公開済みの道なので残してある（続き713〜714・800・811・818・846・852 の積み重ねが
//   そこに在る）。切り替えは opening-screen.js の定数1つ。
//
// 🔴 なぜ破片が「紙と同じ絵」になるか（ここが肝）:
//   紙（.opening-start-gate）の見た目は **白一色 ＋ 中央に HUERISE の文字画像1枚**だけ。
//   だから「白い地＋同じ位置の同じ画像」を7枚作って clip-path で切り分ければ、
//   重ねた時に**元の紙と1画素も変わらない絵**になる。切ってから落とすと、
//   初めて切れ目が見える。
//   ⚠ 人魂（.opening-aura-wrap）は動いているので破片には入れない（CSS で隠す）。
//
// ⚠ **フィルタ（blur・drop-shadow）を1つも使わない。** 燃える演出は feTurbulence と
//   feDisplacementMap を毎コマ焼いていて、実機で「カクカクぎこちない」の報告が出た
//   （#826・続き846/852）。こちらは **transform と opacity だけ**で動く。

// 演出の長さ（ミリ秒）。燃える演出の 3800ms より短い＝待たされる時間が減る。
export const SLICE_TRANSITION_MS = 2600;

// このゲームの7色（新しい色を作らない＝世界の色のままにする）。
const 七色 = ["#c70025", "#ee781f", "#fabe00", "#22ac38", "#1bb8ce", "#f19ec2", "#915da3"];

// 平行に裁つ時の「傾き」。右へ行くほど上がる（％）。
const 傾き = 22;

function まぜる(配列) {
  const a =配列.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * 紙を7枚に裁つ演出を組み立てて、動かし始める。
 * @param {HTMLElement} 紙 .opening-start-gate
 * @param {string} 文字画像 HUERISE の画像のアドレス（紙の中央に在るもの）
 * @returns {{stop: () => void} | null} 作れなければ null（＝呼ぶ側は今までどおりのフェードへ）
 */
export function buildHueriseSlice(紙, 文字画像) {
  if (!紙 || !document.body) return null;
  let 箱 = null;
  try {
    const rect = 紙.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return null;

    // ── 7枚ぶんの境界線（上端と下端を入れて8本）──
    // 内側の6本は7等分の位置に少しだけ揺らぎを入れる（定規で引いたように見せない）。
    const 左端 = [-25];
    for (let i = 1; i <= 6; i++) 左端.push((i / 7) * 100 + (Math.random() * 7 - 3.5));
    左端.push(125);
    const 右端 = 左端.map((y) => y - 傾き);

    const 色 = まぜる(七色);
    // 🔴【続き1190】破片は**自分の帯の大きさ**で作る。7枚とも画面いっぱいで作っていたので、
    //   割れている間だけ画面7枚ぶんの描画メモリが要り、iPhone がページを落としていた。
    //   ⚠ 紙の高さは transform の掛かっていない clientHeight（rect は縮んだ後の値）。
    const 紙高 = 紙.clientHeight || rect.height;
    箱 = document.createElement("div");
    箱.className = "huerise-shards";

    // ── 7枚の破片（＝紙と同じ絵を切り分けたもの）──
    const 破片たち = [];
    for (let i = 0; i < 7; i++) {
      const 破片 = document.createElement("div");
      破片.className = "huerise-shard";
      const 端 = [左端[i], 右端[i], 左端[i + 1], 右端[i + 1]];
      const 上 = Math.max(0, Math.min(...端) - 1);
      const 高 = Math.max(1, Math.min(100, Math.max(...端) + 1) - 上);
      const 内 = (y) => ((y - 上) / 高) * 100; // 紙の中の％ → 帯の中の％
      破片.style.top = `${上}%`;
      破片.style.bottom = "auto";
      破片.style.height = `${高}%`;
      // 回る中心は、今までどおり紙の真ん中。
      破片.style.transformOrigin = `50% ${内(50)}%`;
      破片.style.clipPath =
        `polygon(-2% ${内(左端[i])}%, 102% ${内(右端[i])}%, 102% ${内(右端[i + 1])}%, -2% ${内(左端[i + 1])}%)`;
      const 面 = document.createElement("div");
      面.className = "huerise-shard-face";
      面.style.top = `${(-上 / 高) * 100}%`;
      面.style.bottom = "auto";
      面.style.height = `${(100 / 高) * 100}%`;
      // 切り口（その帯の上の境目）に色を残す。clip-path が帯の上端だけを残すので、
      // 破片と一緒に落ちる＝走った光の跡がそのまま紙のふちになる。
      // ⚠ 一番上の帯（i=0）は画面の外が上端なので入れない。
      let ふち = null;
      if (i > 0) {
        const dy = ((右端[i] - 左端[i]) / 100) * rect.height;
        const 角 = (Math.atan2(dy, rect.width) * 180) / Math.PI;
        ふち = document.createElement("div");
        ふち.className = "huerise-shard-edge";
        ふち.style.top = `${内(左端[i])}%`;
        ふち.style.transform = `rotate(${角}deg)`;
        ふち.style.setProperty("--edge-color", 色[i]);
      }
      if (文字画像) {
        const img = document.createElement("img");
        img.src = 文字画像;
        img.alt = "";
        img.setAttribute("aria-hidden", "true");
        面.appendChild(img);
      }
      破片.appendChild(面);
      // ⚠ ふちは**面の後**に足す（DOM順で後が手前＝教訓3の家族。先に足すと面に隠れる）。
      if (ふち) 破片.appendChild(ふち);
      箱.appendChild(破片);
      破片たち.push(破片);
    }

    // ── 光の筋（内側の6本の境界線を走る）──
    // 角度は箱の縦横比から出す（％のままでは斜めの角度が合わない）。
    const 筋たち = [];
    for (let i = 1; i <= 6; i++) {
      const dy = ((右端[i] - 左端[i]) / 100) * rect.height;
      const 角 = (Math.atan2(dy, rect.width) * 180) / Math.PI;
      const 筋 = document.createElement("div");
      筋.className = "huerise-slash";
      筋.style.top = `${左端[i]}%`;
      筋.style.transform = `rotate(${角}deg)`;
      筋.style.setProperty("--slash-color", 色[i]);
      箱.appendChild(筋);
      筋たち.push(筋);
    }

    紙.appendChild(箱);

    // ── 動かす（Web Animations。CSS の transition では時間差を細かく組めない）──
    const 動き = [];
    筋たち.forEach((筋, i) => {
      動き.push(
        筋.animate(
          [
            { width: "0%", opacity: 1 },
            { width: "145%", opacity: 1, offset: 0.55 },
            { width: "145%", opacity: 0 },
          ],
          { duration: 760, delay: i * 120, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)", fill: "forwards" }
        )
      );
    });
    破片たち.forEach((破片, i) => {
      // 切られた順（上から）に、少しずつ違う速さ・角度で滑り落ちる。
      const 横 = (Math.random() * 2 - 1) * 6;
      const 回り = (Math.random() * 2 - 1) * 5;
      const 落ちる = 1250 + Math.random() * 260;
      動き.push(
        破片.animate(
          [
            { transform: "translate3d(0, 0, 0) rotate(0deg)", opacity: 1 },
            { transform: `translate3d(${横 * 0.25}%, ${紙高 * 0.06}px, 0) rotate(${回り * 0.3}deg)`, opacity: 1, offset: 0.3 },
            { transform: `translate3d(${横}%, ${紙高 * 1.25}px, 0) rotate(${回り}deg)`, opacity: 0.85 },
          ],
          { duration: 落ちる, delay: 420 + i * 110, easing: "cubic-bezier(0.45, 0, 0.75, 0.3)", fill: "forwards" }
        )
      );
    });

    return {
      stop() {
        for (const a of 動き) { try { a.cancel(); } catch (err) {} }
        try { 箱.remove(); } catch (err) {}
      },
    };
  } catch (err) {
    // 演出のために画面が進まなくなる、という事故は起こさない。
    try { 箱?.remove(); } catch (e) {}
    return null;
  }
}
