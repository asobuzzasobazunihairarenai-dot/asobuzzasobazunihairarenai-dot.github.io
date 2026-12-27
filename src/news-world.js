// 【続き1205】お知らせ（荒野の世界の見た目・新しい UI だけ）。
//
// ユーザー要望「お知らせの中身をジャンル分けしたい」。左の5つの札で中身をしぼる。
// 🔴 「すべて」では、不具合の直しは今までどおり1行に畳む（件数も出さない＝続き535 のユーザー判断）。
//    「不具合の直し」の札は、見たい人が自分で押した時だけ並べる。
// ⓘ 本文（changelog.js）は大きいので、このファイルごと押された時に読む。`?ui=0` は今までの画面のまま。
import { CHANGELOG } from "./changelog.js";
import { markChangelogRead } from "./changelog-signature.js";
import { renderNoticeText } from "./notice-markup.js";
import { dressPageWorld, キューブの色 } from "./page-world.js";
import { getLang } from "./i18n.js";
import { t } from "./ui-text.js";
import { 印を読み込む, 新しいか, 読んだ, 全部読んだ, 新しい物が在るか } from "./news-read.js";

const 札 = ["all", "play", "look", "gift", "fix"];
const 一度に出す回数 = 14;

// 新しい回は changelog.js の `kinds`（items と同じ順番）に書いてある。
// 書いていない古い回だけ、言葉から見当をつける（600件を手で分けていないので、外れることがある）。
function 見当をつける(文) {
  if (/不具合|バグ|直しました|修正しました/.test(文)) return "fix";
  // 🔴 「プレゼント」は見当をつけない。運営がカードやスキンを贈る回だけ、kinds に gift と書く（ユーザー判断）。
  if (/追加しました|できるように|選べる|遊べ|対応しました|CPU|効果が|ルール/.test(文)) return "play";
  if (/演出|見た目|見やす|読みやす|見え|絵|音|曲|光|画面|景色|背景|大きく|アイコン|デザイン|映像|色|文字|描き/.test(文)) return "look";
  return "play";
}

const 有る = (x) => Array.isArray(x) && x.length > 0;

// 1回ぶんを、画面に出す形にする。英語が無い回は日本語のまま出す（過去分は英訳しない方針）。
function 回をほどく(e) {
  const en = getLang() !== "ja";
  const 本文 = en && 有る(e.itemsEn) ? e.itemsEn : (e.items ?? []);
  const 見出し = en && 有る(e.itemsEn) ? e.summaryEn : e.summary;
  const 種 = 有る(e.kinds) && e.kinds.length === e.items?.length ? e.kinds : null;
  return {
    日: e.date,
    元: e,
    良い: 本文.map((文, i) => ({
      文,
      鍵: `${e.date}|${e.items?.[i] ?? 文}`,
      見出し: 見出し?.length === 本文.length ? 見出し[i] : null,
      種: 種 ? 種[i] : 見当をつける(e.summary?.length === e.items.length ? e.summary[i] : e.items[i]),
    })),
    直し: en && 有る(e.fixesEn) ? e.fixesEn : (e.fixes ?? []),
    裏: en && 有る(e.devItemsEn) ? e.devItemsEn : (e.devItems ?? []),
    日本語だけ: en && ((有る(e.items) && !有る(e.itemsEn)) || (有る(e.fixes) && !有る(e.fixesEn))),
  };
}

function 日付の字(日) {
  const [年, 月, 日にち] = 日.split("-").map(Number);
  const 今年 = CHANGELOG[0].date.startsWith(String(年));
  if (getLang() === "ja") return `${今年 ? "" : `${年}年`}${月}月${日にち}日`;
  return new Date(年, 月 - 1, 日にち).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    ...(今年 ? {} : { year: "numeric" }),
  });
}

function 箱(名, 種 = "div") {
  const el = document.createElement(種);
  el.className = 名;
  return el;
}

// 押すと下に開く1行。見出しが無い古い回は、本文を1行に切って見せ、開くと全部出る。
// 新: まだ読んでいない物の鍵（在れば NEW を付け、開いたら消す）。
function 行を作る(見出し, 中身を作る, { 色 = null, 小さい = false, 新 = [] } = {}) {
  const 行 = 箱(`nw-item${小さい ? " is-quiet" : ""}${新.length ? " is-new" : ""}`);
  if (色) 行.style.setProperty("--d", 色);
  const 押す = 箱("nw-head", "button");
  押す.type = "button";
  const 字 = 箱("nw-text", "span");
  renderNoticeText(字, 見出し);
  const 詳 = 箱("nw-more", "span");
  押す.append(...(新.length ? [新しい印()] : []), 字, 詳);
  const 中 = 箱("nw-detail");
  const 描く = (開) => {
    行.classList.toggle("is-open", 開);
    押す.setAttribute("aria-expanded", String(開));
    詳.textContent = t(開 ? "news.close" : "news.more");
    中.hidden = !開;
  };
  押す.addEventListener("click", () => {
    const 開 = !行.classList.contains("is-open");
    if (開 && !中.firstChild) 中身を作る(中);
    if (開 && 行.classList.contains("is-new")) {
      読んだ(新);
      行.classList.remove("is-new");
      行.dispatchEvent(new CustomEvent("nw-read", { bubbles: true }));
    }
    描く(開);
  });
  描く(false);
  行.append(押す, 中);
  return 行;
}

function 新しい印() {
  const 印 = 箱("nw-new", "span");
  印.textContent = "NEW";
  return 印;
}

function 並べる(親, 文たち, 新 = false) {
  for (const 文 of 文たち) {
    const p = 箱(`nw-line${新 ? " is-new" : ""}`);
    renderNoticeText(p, 文);
    if (新) p.prepend(新しい印());
    親.appendChild(p);
  }
}

// 1回ぶんを描く。しぼった結果なにも残らなければ null。
function 回を描く(回, 選, admin) {
  const 良い = 選 === "fix" ? [] : 回.良い.filter((x) => 選 === "all" || x.種 === 選);
  const 古い直し = 選 === "fix" ? 回.良い.filter((x) => x.種 === "fix") : [];
  const 直しを出す = 回.直し.length > 0 && (選 === "all" || 選 === "fix");
  const 裏を出す = admin && 回.裏.length > 0 && (選 === "all" || 選 === "fix");
  if (!良い.length && !古い直し.length && !直しを出す && !裏を出す) return null;

  const 節 = 箱("nw-entry");
  if (回.日本語だけ) {
    const 注 = 箱("nw-note");
    注.textContent = t("chg.jaOnly");
    節.appendChild(注);
  }
  const 新 = (鍵) => (新しいか(回.元, 鍵) ? [鍵] : []);
  const 直しの新 = 新(`${回.日}|fixes|${回.直し.length}`);
  良い.forEach((x, i) => {
    const 行 = 行を作る(x.見出し ?? x.文, (中) => 並べる(中, [x.文]), { 色: キューブの色[i % 7], 新: 新(x.鍵) });
    if (!x.見出し) 行.classList.add("is-bare");
    節.appendChild(行);
  });
  if (選 === "fix") {
    並べる(節, 回.直し, 直しの新.length > 0);
    for (const x of 古い直し) 並べる(節, [x.見出し ?? x.文], 新(x.鍵).length > 0);
  } else if (直しを出す) {
    節.appendChild(行を作る(t("chg.fixesLine"), (中) => 並べる(中, 回.直し), { 小さい: true, 新: 直しの新 }));
  }
  if (裏を出す) 節.appendChild(行を作る(t("chg.devHead"), (中) => 並べる(中, 回.裏), { 小さい: true }));
  return 節;
}

let ページ = null;

export function openNewsWorld({ admin = false } = {}) {
  if (ページ) return;
  印を読み込む(CHANGELOG); // 🔴 markChangelogRead より前（前に読んだ所を、そこから引き継ぐ）
  markChangelogRead();
  ページ = document.createElement("div");
  ページ.id = "changelog-modal"; // 重なりの順番・上の帯の余白は、今までの画面の決まりをそのまま使う
  const 戻る = document.createElement("button");
  戻る.type = "button";
  戻る.id = "changelog-back";
  戻る.textContent = t("chg.back");
  戻る.addEventListener("click", () => {
    ページ.remove();
    ページ = null;
  });
  const 題 = 箱("changelog-modal-title");
  題.textContent = t("news.title");
  dressPageWorld(ページ, { キューブ: 1, 戻る, 題, 添え書き: t("news.sub") });

  const 札の列 = 箱("nw-tabs");
  const 紙 = 箱("nw-list");
  let 選 = "all";
  let 次 = 0;
  let 前の日 = "";

  const 続きを出す = () => {
    let 出した = 0;
    while (次 < CHANGELOG.length && 出した < 一度に出す回数) {
      const 回 = 回をほどく(CHANGELOG[次++]);
      const 節 = 回を描く(回, 選, admin);
      if (!節) continue;
      if (回.日 !== 前の日) {
        const 日 = 箱("nw-date");
        日.textContent = 日付の字(回.日);
        紙.appendChild(日);
        前の日 = 回.日;
      }
      紙.appendChild(節);
      出した += 1;
    }
    if (次 >= CHANGELOG.length && !紙.firstChild) {
      const 空 = 箱("nw-note");
      空.textContent = t(選 === "gift" ? "news.noGift" : "chg.empty");
      紙.appendChild(空);
    }
  };
  const 選ぶ = (k) => {
    選 = k;
    次 = 0;
    前の日 = "";
    紙.replaceChildren();
    紙.scrollTop = 0;
    for (const b of 札の列.querySelectorAll(".nw-tab")) {
      b.classList.toggle("is-active", b.dataset.kind === k);
      b.setAttribute("aria-pressed", String(b.dataset.kind === k));
    }
    続きを出す();
  };
  紙.addEventListener("scroll", () => {
    if (紙.scrollTop + 紙.clientHeight > 紙.scrollHeight - 500) 続きを出す();
  });
  for (const k of 札) {
    const b = 箱("nw-tab", "button");
    b.type = "button";
    b.dataset.kind = k;
    b.textContent = t(`news.kind.${k}`);
    b.addEventListener("click", () => 選ぶ(k));
    札の列.appendChild(b);
  }
  // 【#1107】まだ読んでいない物が在る時だけ出す
  const 全部 = 箱("nw-readall", "button");
  全部.type = "button";
  全部.textContent = t("news.readAll");
  const 出し入れ = () => {
    全部.hidden = !新しい物が在るか(CHANGELOG, (e) => {
      const 回 = 回をほどく(e);
      return [...回.良い.map((x) => x.鍵), ...(回.直し.length ? [`${回.日}|fixes|${回.直し.length}`] : [])];
    });
  };
  全部.addEventListener("click", () => {
    全部読んだ(CHANGELOG);
    ページ.querySelectorAll(".is-new").forEach((el) => el.classList.remove("is-new"));
    出し入れ();
  });
  紙.addEventListener("nw-read", 出し入れ);
  出し入れ();
  札の列.appendChild(全部);
  ページ.append(札の列, 紙);
  選ぶ("all");
  document.body.appendChild(ページ);
}
