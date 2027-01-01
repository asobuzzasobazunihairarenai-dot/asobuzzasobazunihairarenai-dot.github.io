// 【続き1232・#1140】称号を手に入れた時の見せ場。ホームを開いた時に、前に見た時から増えていれば出す。
//
// - 称号は保存されず、その場の戦績から決まる（titles.js）。だから「知っている称号」を端末に覚えて、増えた分を見せる。
// - 初めての端末では、集める系の称号は黙って覚えるだけにする（持ち物の読み込みが間に合わず、昔の物を新しいと言わないため）。
import { fetchMyTitleStats, getCachedUser, saveMyTitleKey } from "./online.js";
import { computeUnlockedTitleKeys, getTitleDef } from "./titles.js";
import { t } from "./ui-text.js";
import { playSound } from "./sound.js";
import { isShownOnScreen } from "./ui-helpers.js";

const 鍵 = (id) => "so7-titles-known:" + id;
const 待つ = (ms) => new Promise((r) => setTimeout(r, ms));
const 空いている = () => document.getElementById("home-screen")
  && !isShownOnScreen(".so7-modal-backdrop, #bug-thanks-modal, #so7-confirm-modal, .page-world, #title-unlock, #home-guide");
let 調べた時刻 = 0;

export async function maybeCelebrateTitles() {
  const 人 = getCachedUser();
  if (!人 || 人.is_anonymous || Date.now() - 調べた時刻 < 60000) return;
  調べた時刻 = Date.now();
  const stats = await fetchMyTitleStats();
  if (!stats.linked) return;
  await 待つ(2500);
  (await import("./my-page.js")).addCollectionCounts(stats);
  const いま = computeUnlockedTitleKeys(stats);
  let 前 = null;
  try { 前 = JSON.parse(localStorage.getItem(鍵(人.id)) || "null"); } catch (err) { /* 壊れていたら覚え直す */ }
  const 覚える = () => {
    try { localStorage.setItem(鍵(人.id), JSON.stringify([...new Set([...(前 || []), ...いま])])); } catch (err) { /* 覚えられない端末では出さない */ }
  };
  if (!Array.isArray(前)) return 覚える();
  const 新しい = いま.filter((k) => !前.includes(k));
  if (!新しい.length) return;
  for (let i = 0; i < 40 && !空いている(); i++) await 待つ(1500);
  if (!空いている()) return; // 次にホームへ来た時に出す
  覚える();
  showTitleUnlock(新しい);
}

/** 見せる（点検の道具からも呼ぶ）。複数あれば、最後に取った1つを大きく、残りは名前を並べる。 */
export function showTitleUnlock(keys) {
  const defs = keys.map(getTitleDef).filter(Boolean);
  if (!defs.length || document.getElementById("title-unlock")) return;
  const 主 = defs.at(-1);
  const 幕 = document.createElement("div");
  幕.id = "title-unlock";
  const 要 = (tag, name, 文) => {
    const e = document.createElement(tag);
    e.className = name;
    if (文) e.textContent = 文;
    return e;
  };
  const 光 = 要("div", "tu-rays");
  const 輪 = 要("div", "tu-ring");
  for (let i = 0; i < 7; i++) {
    const 玉 = 要("i", "");
    玉.style.setProperty("--i", i);
    輪.appendChild(玉);
  }
  const 札 = 要("div", "tu-plate");
  札.append(要("p", "tu-head", t("titleUnlock.head")), 要("b", "tu-name", t(主.labelKey)), 要("p", "tu-how", t(主.descKey)));
  if (defs.length > 1) 札.appendChild(要("p", "tu-more", defs.slice(0, -1).map((d) => t(d.labelKey)).join("・")));
  const 段 = 要("div", "tu-buttons");
  const 閉 = 要("button", "tu-btn", t("titleUnlock.close"));
  const 着 = 要("button", "tu-btn is-main", t("titleUnlock.wear"));
  閉.type = 着.type = "button";
  const 終 = () => {
    幕.classList.add("is-leaving");
    setTimeout(() => 幕.remove(), 420);
  };
  閉.addEventListener("click", 終);
  着.addEventListener("click", async () => {
    着.disabled = true;
    try {
      await saveMyTitleKey(主.key);
      着.textContent = t("titleUnlock.done");
      window.dispatchEvent(new CustomEvent("self-title-changed"));
      setTimeout(終, 700);
    } catch (err) {
      着.disabled = false;
      着.textContent = t("mypage.saveFailed", { msg: err?.message ?? err });
    }
  });
  段.append(閉, 着);
  札.appendChild(段);
  幕.append(光, 輪, 札);
  document.body.appendChild(幕);
  playSound("victoryGather"); // 1.07秒後に山が来る（札が出る瞬間）
}
