// 【続き1207】対戦の記録（戦績システムの記録を、アプリの中で見る）。
//
// ユーザー判断（2026-12-27）「見れる記録は本人の関わった対戦だけにしませんか？」。
// 🔴 **自分が入っていない対戦は、出さないだけでなくサーバーから取りもしない**（fetchMyMatches）。
//    ランキングで人の名前を押した時も、その人の戦績ではなく「自分との対戦」だけを出す。
// ⓘ 見るだけの画面。アナログの対戦の申請・承認・コメントの返信は、今までどおり戦績システムの側。
// ⓘ マイページ／ランキングの**中に**重ねる。下のページが閉じれば一緒に消えるので、重なりの順番や
//    「他のページを開いたら閉じる」を、こちらで持たなくてよい。
import { fetchMyMatches, fetchMatchComments } from "./stats-profile.js";
import { dressPageWorld } from "./page-world.js";
import { setThumbSrc } from "./image-thumbs.js";
import { getLang } from "./i18n.js";
import { t } from "./ui-text.js";

const 既定の姿 = "assets/avatars/protagonist-gray-front.webp";
const 一度に出す数 = 30;

function 箱(名, 字, 種 = "div") {
  const el = document.createElement(種);
  el.className = 名;
  if (字 !== undefined) el.textContent = 字;
  return el;
}

function 顔(url) {
  const img = 箱("rk-row-face", undefined, "img");
  const 絵 = url || 既定の姿;
  const 立ち姿 = /assets\/avatars\//.test(絵);
  img.alt = "";
  img.draggable = false;
  img.classList.toggle("is-photo", !立ち姿);
  img.addEventListener("error", () => {
    if (img.dataset.fallback || (img.dataset.fullSrc && !img.src.endsWith(img.dataset.fullSrc))) return;
    img.dataset.fallback = "1";
    img.classList.remove("is-photo");
    img.src = 既定の姿;
    img.style.display = ""; // index.html の共通処理が、読めなかった絵を先に隠している
  });
  if (立ち姿) setThumbSrc(img, 絵);
  else img.src = 絵;
  return img;
}

function 日付の字(日) {
  const [年, 月, 日にち] = String(日 || "").split("-").map(Number);
  if (!年 || !月 || !日にち) return "";
  const 今年 = new Date().getFullYear() === 年;
  if (getLang() === "ja") return `${今年 ? "" : `${年}年`}${月}月${日にち}日`;
  return new Date(年, 月 - 1, 日にち).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(今年 ? {} : { year: "numeric" }),
  });
}

// 相手ごとの「何戦・自分の勝ち・相手の勝ち」。3〜4人の対戦では、どちらも勝っていない回がある。
function 相手ごとに数える(記録) {
  const 表 = new Map();
  for (const m of 記録.matches) {
    for (const p of m.others) {
      if (!p.id) continue;
      const r = 表.get(p.id) ?? { ...p, 戦: 0, 自: 0, 相: 0 };
      r.戦 += 1;
      if (m.won) r.自 += 1;
      if (m.winnerId === p.id) r.相 += 1;
      表.set(p.id, r);
    }
  }
  return [...表.values()].sort((a, b) => b.戦 - a.戦 || b.自 - a.自);
}

async function 中身を足す(中, m) {
  if (m.imageUrl) {
    const img = 箱("vsr-board", undefined, "img");
    img.alt = t("vsr.board");
    img.addEventListener("error", () => img.remove());
    img.src = m.imageUrl;
    中.appendChild(img);
  }
  const 欄 = 箱("vsr-notes");
  中.appendChild(欄);
  if (m.minutes) 欄.appendChild(箱("vsr-small", t("vsr.minutes", { n: m.minutes })));
  const 言葉 = 箱("vsr-small", t("vsr.loading"));
  欄.appendChild(言葉);
  try {
    const 返事 = await fetchMatchComments(m.id);
    const 全部 = [...(m.feedback ? [{ name: null, text: m.feedback }] : []), ...返事];
    if (!全部.length) {
      言葉.textContent = t("vsr.noComment");
      return;
    }
    言葉.remove();
    for (const c of 全部) {
      const 行 = 箱("vsr-comment");
      if (c.name) 行.appendChild(箱("vsr-who", c.name, "b"));
      行.appendChild(箱("vsr-said", c.text, "span"));
      欄.appendChild(行);
    }
  } catch (err) {
    console.error("fetchMatchComments failed", err);
    言葉.textContent = t("vsr.commentFail");
  }
}

function 一戦を描く(m) {
  const 行 = 箱("vsr-item" + (m.won ? " is-won" : ""));
  const 押す = 箱("nw-head vsr-head", undefined, "button");
  押す.type = "button";
  const 相手 = [...m.others.map((p) => p.name || t("vsr.unknown")), ...m.guests.map((n) => t("vsr.guest", { name: n }))];
  const 人たち = 箱("nw-text", undefined, "span");
  if (!相手.length) 相手.push(t("vsr.unknown"));
  相手.forEach((n, i) => 人たち.append(箱("vsr-whole", n + (i < 相手.length - 1 ? t("vsr.sep") : ""), "span"))); // 名前の途中で折り返さない
  押す.append(
    箱("vsr-day", 日付の字(m.date), "span"),
    箱("vsr-result", t(m.won ? "vsr.win" : "vsr.lose"), "span"),
    人たち
  );
  const 詳 = 箱("nw-more", t("news.more"), "span");
  押す.appendChild(詳);
  押す.setAttribute("aria-expanded", "false");
  const 中 = 箱("vsr-detail");
  中.hidden = true;
  押す.addEventListener("click", () => {
    中.hidden = !中.hidden;
    押す.setAttribute("aria-expanded", String(!中.hidden));
    詳.textContent = t(中.hidden ? "news.more" : "news.close");
    if (!中.firstChild) void 中身を足す(中, m);
  });
  行.append(押す, 中);
  return 行;
}

/**
 * @param {HTMLElement} 親 マイページかランキングの一番外の要素
 * @param {{ 相手?: { id: string, name: string } | null }} 設定 相手を渡すと、その人との対戦だけを開く
 */
export async function openMatchHistory(親, { 相手 = null } = {}) {
  if (!親 || 親.querySelector("#match-history-page")) return;
  const ページ = document.createElement("div");
  ページ.id = "match-history-page";
  const 戻る = 箱("", t("chg.back"), "button");
  戻る.type = "button";
  戻る.id = "match-history-back";
  戻る.addEventListener("click", () => ページ.remove());
  dressPageWorld(ページ, { キューブ: 6, 戻る, 題: 箱("", t("vsr.title")), 添え書き: t("vsr.sub") });
  const 人の列 = 箱("vsr-people");
  const 紙 = 箱("vsr-list");
  const 知らせ = 箱("vsr-empty", t("vsr.loading"));
  const 計 = 箱("vsr-sum");
  ページ.append(計, 人の列, 紙, 知らせ);
  親.appendChild(ページ);

  let 記録;
  try {
    記録 = await fetchMyMatches();
  } catch (err) {
    console.error("fetchMyMatches failed", err);
    知らせ.textContent = t("vsr.fail");
    return;
  }
  if (!ページ.isConnected) return; // 読んでいる間に閉じられた
  if (!記録 || (!記録.matches.length && !相手)) {
    知らせ.textContent = t("vsr.empty");
    return;
  }
  知らせ.remove();

  const 人たち = 相手ごとに数える(記録);
  if (相手 && !人たち.some((p) => p.id === 相手.id)) 人たち.unshift({ ...相手, 戦: 0, 自: 0, 相: 0 });
  let 選 = 相手?.id ?? null;
  let 出す = [];
  let 次 = 0;

  const 続きを出す = () => {
    for (const m of 出す.slice(次, 次 + 一度に出す数)) 紙.appendChild(一戦を描く(m));
    次 += 一度に出す数;
  };
  const 選ぶ = (id) => {
    選 = id;
    次 = 0;
    出す = id ? 記録.matches.filter((m) => m.others.some((p) => p.id === id)) : 記録.matches;
    for (const b of 人の列.children) {
      const 当 = (b.dataset.player || null) === id;
      b.classList.toggle("is-active", 当);
      b.setAttribute("aria-pressed", String(当));
    }
    const 人 = 人たち.find((p) => p.id === id);
    紙.replaceChildren();
    紙.scrollTop = 0;
    if (人) {
      計.textContent = 人.戦 ? t("vsr.versus", { name: 人.name || t("vsr.unknown"), n: 人.戦, me: 人.自, you: 人.相 }) : t("vsr.never", { name: 人.name || t("vsr.unknown") });
    } else {
      const 勝 = 記録.matches.filter((m) => m.won).length;
      計.textContent = t("vsr.total", { n: 記録.matches.length, w: 勝 });
      // 通算（マイページの数字）と合わない人が出るので、理由を先に書いておく
      if (記録.seedCount > 0) 紙.appendChild(箱("vsr-small", t("vsr.seed", { n: 記録.seedCount })));
    }
    続きを出す();
  };
  紙.addEventListener("scroll", () => {
    if (次 < 出す.length && 紙.scrollTop + 紙.clientHeight > 紙.scrollHeight - 500) 続きを出す();
  });

  const 札を作る = (id, 名, 数, url) => {
    const b = 箱("vsr-person", undefined, "button");
    b.type = "button";
    if (id) {
      b.dataset.player = id;
      b.appendChild(顔(url));
    }
    b.append(箱("vsr-name", 名, "span"), 箱("vsr-count", t("rank.value.matches", { v: 数 }), "span"));
    b.addEventListener("click", () => 選ぶ(id));
    人の列.appendChild(b);
  };
  札を作る(null, t("vsr.all"), 記録.matches.length);
  for (const p of 人たち) 札を作る(p.id, p.name || t("vsr.unknown"), p.戦, p.avatarUrl);
  選ぶ(選);
  人の列.querySelector(".is-active")?.scrollIntoView({ block: "nearest" });
}
