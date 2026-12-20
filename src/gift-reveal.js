// フレンドから贈り物が届いた時の演出（続き1121・ユーザー要望 2026-12-20
// 「**贈られた側の画面にでるもらった時の表示を豪華な演出にしたいです！嬉しくなるような**」）。
//
// 流れ（1件ずつ・何件でも続けて出す）:
//   ① 暗い幕が降りて、金の粒がゆっくり漂う
//   ② リボンのかかった箱が上から落ちてきて弾み、脈打ちながら「押して」と誘う
//   ③ 押すと**ふたが飛び**、光の柱が立ち、紙吹雪が舞う（音は2段）
//   ④ 中身がせり上がって一回転し、金の光をまとって止まる
//   ⑤ 「ありがとう！」で閉じる（閉じた時にサーバーへ「見た」と伝える）
//
// ⚠ **動きを控える設定**（prefers-reduced-motion）では、箱も回転も光の柱も出さず、
//   中身と贈り主の名前だけを静かに出す（#348 の発熱対策と同じ扱い）。
// ⚠ 音は best-effort（鳴らなくても演出は進む）。
// 🔴 **ここで転んでもホーム画面を止めない**——呼び出し側（home-screen.js）が catch する。

import { t } from "./ui-text.js";
import { playSound } from "./sound.js";
import { SHOP_CATEGORIES } from "./shop-content.js";
import { markGiftsSeen } from "./online.js";

const パックの絵 = "assets/ui-v2/pack-0th-face.webp";

function 動きを控える() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

// 品の鍵から「名前と絵」を引く。ショップの棚（SHOP_CATEGORIES）が唯一の正。
// ⚠ 見つからない時も**名前だけで出す**（棚から外れた品を贈られても、何も出ないよりはよい）。
function 品を探す(itemKey) {
  for (const cat of SHOP_CATEGORIES) {
    for (const item of cat.items || []) {
      if (item.itemKey === itemKey) return item;
    }
  }
  return null;
}

function 品の名前(item, itemKey) {
  if (!item) return itemKey || "";
  if (item.label) return item.label;
  if (item.labelKey) return t(item.labelKey);
  return item.itemKey || "";
}

function 音(name, opts) {
  try {
    playSound(name, opts);
  } catch {
    /* 音は best-effort */
  }
}

function 待つ(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// 金の粒（幕の中をゆっくり漂う）。控えめな数にする（多いと重い）。
function 粒をまく(親, 数) {
  for (let i = 0; i < 数; i++) {
    const p = document.createElement("i");
    p.className = "gift-reveal-mote";
    p.style.left = `${Math.random() * 100}%`;
    p.style.top = `${60 + Math.random() * 45}%`;
    p.style.animationDelay = `${Math.random() * 6}s`;
    p.style.animationDuration = `${7 + Math.random() * 7}s`;
    p.style.setProperty("--mote-size", `${2 + Math.random() * 4}px`);
    親.appendChild(p);
  }
}

// 紙吹雪。7色＋金（このゲームの色）。
const 紙の色 = ["#f87171", "#fb923c", "#fde047", "#4ade80", "#38bdf8", "#f472b6", "#a78bfa", "#fcd34d"];
function 紙吹雪(親, 数) {
  for (let i = 0; i < 数; i++) {
    const c = document.createElement("i");
    c.className = "gift-reveal-confetti";
    c.style.left = `${Math.random() * 100}%`;
    c.style.backgroundColor = 紙の色[i % 紙の色.length];
    c.style.animationDelay = `${Math.random() * 0.5}s`;
    c.style.animationDuration = `${1.6 + Math.random() * 1.6}s`;
    c.style.setProperty("--confetti-drift", `${(Math.random() - 0.5) * 240}px`);
    c.style.setProperty("--confetti-spin", `${540 + Math.random() * 900}deg`);
    親.appendChild(c);
  }
}

// 贈り物1件ぶんの演出。閉じられたら解決する。
function 一件を見せる(贈り物) {
  return new Promise((resolve) => {
    const 控えめ = 動きを控える();
    const 幕 = document.createElement("div");
    幕.className = "gift-reveal-backdrop";
    幕.id = "gift-reveal-backdrop";
    if (控えめ) 幕.classList.add("is-calm");

    const 舞台 = document.createElement("div");
    舞台.className = "gift-reveal-stage";
    幕.appendChild(舞台);

    if (!控えめ) 粒をまく(幕, 18);

    // ── 文言 ──
    const 見出し = document.createElement("div");
    見出し.className = "gift-reveal-headline";
    見出し.textContent = t("gift.reveal.title");
    舞台.appendChild(見出し);

    // 🔴【続き1122】**贈り主を強調する**（ユーザー要望 2026-12-20
    //   「送り主のアバターと名前も強調した方がいいかも！」）。
    //   ⚠ アバターが無い人もいる（設定していない／古いサーバー）ので、
     //     その時は**名前の1文字**を丸の中に出す（空の丸より誰からか分かる）。
    const 名前 = 贈り物.fromName || t("gift.reveal.someone");
    const 誰から = document.createElement("div");
    誰から.className = "gift-reveal-from";
    const 顔 = document.createElement("span");
    顔.className = "gift-reveal-sender-avatar";
    if (贈り物.fromAvatar) {
      顔.style.backgroundImage = 'url("' + 贈り物.fromAvatar + '")';
    } else {
      顔.classList.add("is-letter");
      顔.textContent = [...名前][0] || "?";
    }
    const 文の列 = document.createElement("span");
    文の列.className = "gift-reveal-sender-info";
    const 肩書 = document.createElement("span");
    肩書.className = "gift-reveal-sender-label";
    肩書.textContent = t("gift.reveal.senderLabel");
    const 名 = document.createElement("span");
    名.className = "gift-reveal-sender-name";
    名.textContent = t("gift.reveal.senderName", { name: 名前 });
    文の列.append(肩書, 名);
    誰から.append(顔, 文の列);
    舞台.appendChild(誰から);

    // ── 箱 ──
    const 箱まわり = document.createElement("div");
    箱まわり.className = "gift-reveal-boxwrap";
    舞台.appendChild(箱まわり);

    const 光の柱 = document.createElement("div");
    光の柱.className = "gift-reveal-beam";
    箱まわり.appendChild(光の柱);

    const 光輪 = document.createElement("div");
    光輪.className = "gift-reveal-halo";
    箱まわり.appendChild(光輪);

    const 箱 = document.createElement("button");
    箱.type = "button";
    箱.className = "gift-reveal-box";
    箱.setAttribute("aria-label", t("gift.reveal.open"));
    const 本体 = document.createElement("span");
    本体.className = "gift-reveal-box-body";
    const ふた = document.createElement("span");
    ふた.className = "gift-reveal-box-lid";
    const 帯縦 = document.createElement("span");
    帯縦.className = "gift-reveal-box-ribbon-v";
    const 帯横 = document.createElement("span");
    帯横.className = "gift-reveal-box-ribbon-h";
    const 結び = document.createElement("span");
    結び.className = "gift-reveal-box-bow";
    箱.append(本体, 帯縦, 帯横, ふた, 結び);
    箱まわり.appendChild(箱);

    // ── 中身（最初は隠れている） ──
    const 中身 = document.createElement("div");
    中身.className = "gift-reveal-prize";
    const 品 = 贈り物.kind === "pack" ? null : 品を探す(贈り物.itemKey);
    const 絵 = document.createElement("img");
    絵.className = "gift-reveal-prize-art";
    絵.alt = "";
    if (贈り物.kind === "pack") {
      絵.src = パックの絵;
    } else if (品 && 品.imagePath) {
      絵.src = 品.imagePath;
    }
    if (絵.getAttribute("src")) 中身.appendChild(絵);
    const 品名 = document.createElement("div");
    品名.className = "gift-reveal-prize-name";
    品名.textContent =
      贈り物.kind === "pack"
        ? t("gift.reveal.packs", { n: 贈り物.qty })
        : 品の名前(品, 贈り物.itemKey);
    中身.appendChild(品名);
    箱まわり.appendChild(中身);

    // ── 押してね／ありがとう ──
    const 下の行 = document.createElement("div");
    下の行.className = "gift-reveal-hint";
    下の行.textContent = t("gift.reveal.tapToOpen");
    舞台.appendChild(下の行);

    const 閉じる = document.createElement("button");
    閉じる.type = "button";
    閉じる.className = "gift-reveal-close";
    閉じる.textContent = t("gift.reveal.thanks");
    閉じる.hidden = true;
    舞台.appendChild(閉じる);

    document.body.appendChild(幕);
    requestAnimationFrame(() => 幕.classList.add("is-on"));

    let 開いた = false;
    const 開ける = async () => {
      if (開いた) return;
      開いた = true;
      箱.disabled = true;
      幕.classList.add("is-opened");
      下の行.hidden = true;
      音("victoryBurst", { gain: 0.95 });
      if (!控えめ) {
        紙吹雪(幕, 64);
        await 待つ(420);
        音("victoryFan", { gain: 0.9 });
        await 待つ(380);
      }
      幕.classList.add("is-prize");
      音("victoryColorAll", { rate: 1.05, gain: 0.85 });
      閉じる.hidden = false;
    };

    箱.addEventListener("click", () => void 開ける());
    // ⚠ 幕のどこを押しても開く（箱が小さい端末でも開けない人が出ないように）。
    //   ただし**開いた後は幕を押しても閉じない**（「ありがとう」を押して閉じる）。
    幕.addEventListener("click", (e) => {
      if (!開いた && e.target === 幕) void 開ける();
    });

    const 片付ける = () => {
      幕.classList.remove("is-on");
      setTimeout(() => 幕.remove(), 320);
      resolve();
    };
    閉じる.addEventListener("click", () => {
      音("buttonPress");
      片付ける();
    });

    // 控えめな設定では、箱を出さずに最初から中身を見せる。
    if (控えめ) void 開ける();
  });
}

// ホーム画面から呼ぶ入口。届いているものを1件ずつ見せ、最後に「見た」と伝える。
// 🔴 **何も届いていなければ何もしない**（通信1回で済む）。
export async function maybeShowGiftReveal(贈り物たち) {
  const 一覧 = Array.isArray(贈り物たち) ? 贈り物たち : [];
  if (!一覧.length) return 0;
  for (const g of 一覧) {
    try {
      await 一件を見せる(g);
    } catch (err) {
      console.error("gift reveal failed", err);
    }
  }
  try {
    await markGiftsSeen(一覧.map((g) => g.id).filter((x) => x != null));
  } catch {
    /* 印が付かなくても、次に開いた時にもう一度出るだけ */
  }
  return 一覧.length;
}
