// 【続き1223】物語の動画（語りつき・約1分40秒）。タイトルの「物語」ボタンと、初めて開いた人に1回だけ。
// 【続き1228】初めての人にも全文を流す（ユーザー判断）。「とばす」は初回も、画面に触れた時だけ出す（同）。
// 短い版（36秒・字幕だけ）は、いまはどこからも流していない。
//
// 🔴 字幕は動画に焼き込まない（言語の切り替えに付いていく。文は ui-text.js の opening.story.*）。
// 🔴 **動画のために先へ進めなくならないこと。** 絵が出ない・途中で止まった時は、必ず「終わった」を呼ぶ。
// 🔴 指で触る端末は、触れた瞬間（pointerdown）には音つきの再生を許さない。その時は音なしで始め、
//   指を離した時に音を出す（続き1201 と同じ罠）。音量は sound.js の1か所（iPhone は動画の音量を変えられない）。
// ⚠ 動画を作り直したら、ファイル名と、下の時刻も一緒に直す。
// 【続き1245】英語表示の人には、英語の語りの版（en）。映像・曲・効果音は日本語版と同じで、行の始まりだけ声に合わせてある。
//   流す前に言語を変えたら動画も替える。流れている途中なら、字幕だけ替わる（声はそのまま）。読めない時は日本語の版へ落ちる。
import { t } from "./ui-text.js";
import { getLang, onLangChange } from "./i18n.js";
import { attachStoryFilmSound } from "./sound.js";

const 版 = {
  full: {
    src: "assets/story/story-full-v1.mp4", 秒: 102.5,
    字幕: [
      [0.9, 3.8, 1], [3.95, 6.7, 2], [7.8, 11, 3], [11.1, 14.7, 4], [15.6, 21.5, 5], [22.6, 27.6, 6], [30, 34, 7],
      [35.9, 39.2, 8], [39.35, 42.7, 9], [43.6, 46.6, 10], [46.75, 49.7, 11], [51.2, 57.3, 12], [58.9, 61.3, 13], [61.4, 64.4, 14],
      [64.5, 68.4, 15], [68.9, 70.7, 16], [70.7, 72.6, 17], [72.7, 76.5, 18], [77.4, 81.7, 19], [82.5, 84.75, 20], [84.85, 88.05, 21],
      [88.15, 92.6, 22], [92.7, 94.8, 23], [95.5, 98.2, 24],
    ],
    en: {
      src: "assets/story/story-full-en-v1.mp4",
      字幕: [
        [0.9, 4, 1], [4.15, 7.1, 2], [7.8, 10.9, 3], [11.1, 14.7, 4], [15.7, 21.5, 5], [22.8, 27.6, 6], [30.1, 34, 7],
        [35.9, 39.2, 8], [39.4, 42.7, 9], [43.6, 46.0, 10], [46.1, 49.7, 11], [51.2, 57.3, 12], [58.9, 61.05, 13], [61.15, 64.3, 14],
        [64.5, 68.4, 15], [68.9, 70.4, 16], [70.4, 72.6, 17], [72.7, 76.5, 18], [77.4, 81.7, 19], [82.4, 85.35, 20], [85.45, 88, 21],
        [88.1, 92, 22], [92.1, 94.8, 23], [95.5, 98.2, 24],
      ],
    },
  },
  short: {
    src: "assets/story/story-short-v1.mp4", 秒: 36,
    字幕: [[0.5, 3, 1], [3.1, 5.7, 2], [5.95, 8.95, "s3"], [9.6, 13.6, 6], [15.25, 17.65, 7], [17.9, 21, "s10"], [21.45, 24.95, 20], [29, 31.7, 24]],
  },
};
const 見た印 = "so7-story-film-seen";

// ⚠ 訪問の印（so7-visitor-key）は起動してすぐ online.js が付けるので、**読み込まれた瞬間に**見ておく。
const 初めて = (() => {
  try {
    return !["so7-visitor-key", "so7-changelog-read", 見た印].some((k) => localStorage.getItem(k));
  } catch (err) {
    return false; // 覚えておけない端末では、毎回流れてしまうので出さない
  }
})();
/** 初めて開いた人か（前に遊んだことがある人には、勝手に流さない）。 */
export const shouldAutoPlayStory = () => 初めて;

/**
 * 画面を作る（この時点では流さない）。
 * @param {HTMLElement} 置き場
 * @param {{ 種類: "full"|"short", 初回?: boolean, 終わった: (なぜ: "end"|"skip"|"fail"|"full"|"text") => void }} 設定
 */
export function createStoryFilm(置き場, { 種類, 初回 = false, 終わった }) {
  const { 秒 } = 版[種類];
  const 選ぶ = () => (getLang() === "en" && 版[種類].en) || 版[種類];
  let 声 = 選ぶ();
  const 短い = 種類 === "short";
  const 箱 = document.createElement("div");
  箱.id = "story-film";
  箱.className = 短い ? "is-short" : "is-full";
  const 映像 = document.createElement("video");
  映像.playsInline = true;
  映像.setAttribute("playsinline", "");
  映像.preload = "auto";
  映像.disablePictureInPicture = true;
  映像.src = 声.src;
  const 文 = document.createElement("p");
  文.className = "story-film-line";
  const 釦 = (key, なぜ, name) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `story-film-btn ${name}`;
    b.textContent = t(key);
    b.addEventListener("click", (e) => { e.stopPropagation(); 済ませる(なぜ); });
    return b;
  };
  const とばす = 釦("storyFilm.skip", "skip", "is-skip");
  const もう1つ = 短い ? 釦("storyFilm.full", "full", "is-more") : 釦("storyFilm.text", "text", "is-more");
  const 待ち札 = document.createElement("div");
  待ち札.className = "story-film-wait";
  待ち札.textContent = t("storyFilm.loading");
  箱.append(映像, 文, 待ち札, とばす, もう1つ);
  置き場.appendChild(箱);

  let 映った時 = 0;
  let 済んだ = false;
  let 番号 = 0;
  let 前の行 = null;
  let 進んだ = [0, 0]; // 最後に進んだ位置と、その時刻
  let 音 = null;
  const 言葉 = (k) => (typeof k === "number" ? t(`opening.story.${k}`) : t(`storyFilm.${k}`));
  const 言語の見張り = onLangChange(() => {
    とばす.textContent = t("storyFilm.skip");
    もう1つ.textContent = t(短い ? "storyFilm.full" : "storyFilm.text");
    前の行 = null;
    if (始めた || 済んだ || 選ぶ() === 声) return;
    声 = 選ぶ();
    映像.src = 声.src;
  });

  function 済ませる(なぜ, 知らせる = true) {
    if (済んだ) return;
    済んだ = true;
    cancelAnimationFrame(番号);
    clearInterval(見張り);
    document.removeEventListener("visibilitychange", 隠れた);
    for (const n of ["pointerup", "touchend", "click"]) window.removeEventListener(n, 音を出す, true);
    言語の見張り();
    音?.止める();
    箱.classList.add("is-leaving");
    setTimeout(() => {
      try {
        映像.pause();
        映像.removeAttribute("src");
        映像.load(); // iPhone は src を外しただけでは動画のメモリを返さない
      } catch (err) {
        /* 手放せなくても先へ進む */
      }
      箱.remove();
    }, 700);
    if (知らせる) 終わった?.(なぜ);
  }

  const 回す = () => {
    番号 = requestAnimationFrame(回す);
    const now = 映像.currentTime;
    const 行 = 声.字幕.find(([a, b]) => now >= a - 0.3 && now < b) || null;
    if (行 !== 前の行) {
      前の行 = 行;
      文.classList.toggle("is-on", !!行);
      if (行) 文.textContent = 言葉(行[2]);
    }
  };
  /** 映像を流す。音つきを断られた端末では、音なしで始める（音は 音を出す が戻す）。 */
  const 再生 = () => {
    映像.muted = false;
    映像.play()?.catch?.((err) => {
      if (済んだ || err?.name === "AbortError" || 映像.error) return; // 差し替えた時と、読めなかった時（error の側で片づける）
      映像.muted = true;
      映像.play()?.catch?.((e2) => { if (e2?.name !== "AbortError" && !映像.error) 済ませる("fail"); });
    });
  };
  const 読めない = () => {
    if (済んだ) return;
    if (映った時 || 声 === 版[種類]) { 済ませる("fail"); return; }
    声 = 版[種類];
    映像.src = 声.src;
    進んだ = [0, performance.now()];
    if (始めた) 再生();
  };
  const 映った = () => {
    if (映った時 || 済んだ) return;
    映った時 = performance.now();
    箱.classList.add("is-on");
    進んだ = [映像.currentTime, performance.now()];
  };
  // 止まったまま取り残さない（通信が切れた時など）。裏に回っている間は数えない
  const 見張り = setInterval(() => {
    if (document.hidden || !始めた) { 進んだ[1] = performance.now(); return; }
    if (映像.currentTime !== 進んだ[0]) 進んだ = [映像.currentTime, performance.now()];
    const 止まり = performance.now() - 進んだ[1];
    箱.classList.toggle("is-waiting", 止まり > 700);
    if (止まり > 700 && 映った時 && 映像.paused && !映像.ended) 映像.play()?.catch?.(() => {}); // 端末の都合で勝手に止められた時（12秒待って閉じるより、続きから）
    if (止まり > (映った時 ? 12000 : 初回 ? 8000 : 短い ? 4000 : 12000) || 映像.currentTime > 秒 + 1) 済ませる(映った時 ? "end" : "fail");
  }, 250);
  const 隠れた = () => {
    if (!始めた || 済んだ) return;
    if (document.hidden) 映像.pause();
    else 映像.play()?.catch?.(() => { 映像.muted = true; 映像.play()?.catch?.(() => {}); });
  };
  function 音を出す() {
    if (済んだ || !映像.muted) return;
    音?.用意();
    映像.muted = false;
    映像.play()?.catch?.(() => { 映像.muted = true; 映像.play()?.catch?.(() => {}); });
  }
  let 始めた = false;

  映像.addEventListener("playing", 映った);
  映像.addEventListener("ended", () => 済ませる("end"));
  映像.addEventListener("error", 読めない);
  document.addEventListener("visibilitychange", 隠れた);
  for (const n of ["pointerup", "touchend", "click"]) window.addEventListener(n, 音を出す, true);
  // 【続き1225・#1125】ボタンは隠しておき、画面に触れる（マウスを動かす）と3.5秒だけ出す。指なら、もう一度触れると隠れる。
  // 右上の設定の歯車も一緒に隠す（ui-v2.css。#story-film.is-ui を見ている）。
  let 隠す予約 = 0;
  const 釦を見せる = (出す) => {
    clearTimeout(隠す予約);
    箱.classList.toggle("is-ui", 出す);
    if (出す) 隠す予約 = setTimeout(() => 釦を見せる(false), 3500);
  };
  let 指 = false;
  箱.addEventListener("pointerdown", (e) => { 指 = e.pointerType !== "mouse"; });
  箱.addEventListener("click", () => {
    if (!映った時 || performance.now() - 映った時 < 500) return; // 動画を始めた時のタップは数えない
    釦を見せる(!(指 && 箱.classList.contains("is-ui")));
  });
  箱.addEventListener("focusin", () => 釦を見せる(true));
  箱.addEventListener("pointermove", (e) => { if (映った時 && e.pointerType === "mouse" && Math.abs(e.movementX) + Math.abs(e.movementY) > 2) 釦を見せる(true); });

  return {
    流す() {
      if (始めた || 済んだ) return;
      始めた = true;
      進んだ = [0, performance.now()];
      if (初回) {
        try { localStorage.setItem(見た印, "1"); } catch (err) { /* 覚えられなくても流す */ }
      }
      箱.classList.add("is-open");
      音 = attachStoryFilmSound(映像);
      番号 = requestAnimationFrame(回す);
      再生();
    },
    済ませる,
    /** 流さないまま手放す。 */
    捨てる: () => 済ませる("skip", false),
  };
}
