// 【続き1218】くわしい説明書（荒野の世界のページ）。
//
// ユーザー要望「通常のチュートリアルは本当に細かく知りたい人が知れるようにかなり完璧な説明のものに。
// ただ、見たい人が見るためのものに」。⇒ **自分から開くだけ。勝手には出さない。**
// 遊びながら覚えるのは物語チュートリアル（tutorial-battle.js）の役目。
//
// 文は rule-manual-text.*.js。用語集・よくある質問・アプリの機能・ランク戦は、今までのデータをそのまま並べる。
// 押された時に読む（動的 import）。🔴 色と章に意味は無い（7色に属性は無い）。
import { getLang } from "./i18n.js";
import { t } from "./ui-text.js";
import { dressPageWorld, キューブの色 } from "./page-world.js";
import { buildCardFace } from "./card-renderer.js";
import { getGlossary, getFaqCategories, getDigitalFeatures } from "./help-content.js";
import { getRankExplainSections } from "./rank-explain.js";
import { RULE_VIDEO_SHORT_ID, RULE_VIDEO_FULL_ID, ruleVideoUrl } from "./rule-videos.js";
import * as 日本語 from "./rule-manual-text.ja.js";
import * as 英語 from "./rule-manual-text.en.js";

const 箱 = (親, 名, 文 = null, 種 = "div") => {
  const e = document.createElement(種);
  if (名) e.className = 名;
  if (文 !== null) e.textContent = 文;
  親?.appendChild(e);
  return e;
};
// 「**強調**」だけを読む
function 文を入れる(e, 文) {
  文.split("**").forEach((s, i) => (i % 2 ? 箱(e, null, s, "b") : e.append(s)));
  return e;
}

/* ── 図 ─────────────────────────────── */
const 駒 = (n) => `assets/home/cube-${n}.webp`;
const カード = (親, id, 名 = "rm-card") => {
  const c = 箱(親, 名);
  c.appendChild(buildCardFace(id));
  return c;
};
// マス目。描く(行, 列) は { 光, 無, 駒, 印 } を返す
function 格子(親, 行数, 列数, 描く, 題 = null) {
  const 図 = 箱(親, "rm-grid-box");
  const g = 箱(図, "rm-grid");
  g.style.setProperty("--n", 列数);
  for (let r = 0; r < 行数; r++) {
    for (let c = 0; c < 列数; c++) {
      const m = 描く(r, c) ?? {};
      const マス = 箱(g, ["rm-cell", m.光 && "is-lit", m.無 && "is-none"].filter(Boolean).join(" "));
      if (m.駒 !== undefined) {
        const i = 箱(マス, null, null, "img");
        i.src = 駒(m.駒);
        i.alt = "";
      }
      if (m.印) 箱(マス, "rm-mark", m.印, "span");
    }
  }
  if (題) 箱(図, "rm-cap", 題);
  return 図;
}
const 離れ = (r, c, r0, c0) => Math.abs(r - r0) + Math.abs(c - c0);
const 札の列 = (親, 組) => {
  for (const [id, 名] of 組) {
    const f = 箱(親, "rm-card-box");
    カード(f, id);
    箱(f, "rm-cap", t(名));
  }
};

const 図たち = {
  // カードの各部。番号の位置は、カードの幅・高さに対する％
  card(親) {
    const 左 = カード(親, "purple-sorry", "rm-card is-big");
    const 並び = 箱(親, "rm-legend");
    [["flavor", -2, 6.5], ["symbol", 100, 14.5], ["color", -2, 36], ["name", 100, 54], ["arrive", -2, 60], ["hand", 100, 69]].forEach(([k, x, y], i) => {
      const p = 箱(左, "rm-pin", String(i + 1), "span");
      p.style.left = `${x}%`;
      p.style.top = `${y}%`;
      const 行 = 箱(並び, "rm-legend-row");
      箱(行, "rm-num", String(i + 1), "span");
      const 印 = k === "arrive" ? "arrival" : k === "hand" ? "hand" : null;
      const 字 = 箱(行, null, null, "span");
      文を入れる(字, t(`rm.card.${k}`));
      if (印) {
        const im = 箱(行, "rm-icon", null, "img");
        im.src = `assets/icons/${印}-effect.png`;
        im.alt = "";
      }
    });
  },
  kinds: (親) => 札の列(親, [["blue-choosable-trap", "rm.kind.normal"], ["first-blue", "rm.kind.first"], ["eternal-blue", "rm.kind.eternal"]]),
  colors: (親) => 札の列(親, [["rainbow-shard", "rm.color.rainbow"], ["white-radiance", "rm.color.white"], ["black-faded-cat", "rm.color.black"]]),
  board(親) {
    const 盤 = 箱(親, "rm-board");
    for (const 辺 of ["top", "right", "bottom", "left"]) {
      const 列 = 箱(盤, `rm-lock is-${辺}`);
      for (const 色 of キューブの色) 箱(列, null, null, "i").style.background = 色;
    }
    格子(盤, 7, 7, (r, c) => {
      const 門 = (r === 0 || r === 6) ? c === 3 : r === 3 && (c === 0 || c === 6);
      return 門 ? { 光: 1, 駒: r === 6 ? 0 : c === 0 ? 2 : r === 0 ? 4 : 6 } : {};
    });
    const 並び = 箱(親, "rm-legend");
    for (const k of ["field", "gate", "lock", "others"]) 文を入れる(箱(箱(並び, "rm-legend-row"), null, null, "span"), t(`rm.board.${k}`));
  },
  flow(親) {
    ["lock", "hand", "move"].forEach((k, i) => {
      if (i) 箱(親, "rm-arrow", "▶");
      const f = 箱(親, "rm-flow");
      const im = 箱(f, null, null, "img");
      im.src = `assets/icons/${k}-phase.svg`;
      im.alt = "";
      箱(f, "rm-flow-name", t(`phase.${k}.label`));
      箱(f, "rm-cap", t(`rm.flow.${k}`));
    });
  },
  near(親) {
    const 図 = (題, 余) => 格子(親, 3, 3, (r, c) => (r === 1 && c === 1 ? { 駒: 0 } : 離れ(r, c, 1, 1) === 1 ? 余(r, c) ?? { 光: 1 } : {}), t(題));
    図("rm.near.ok", () => null);
    図("rm.near.none", (r) => (r === 0 ? { 無: 1, 印: "✕" } : null));
    図("rm.near.piece", (r) => (r === 0 ? { 駒: 4, 印: "✕" } : null));
  },
  range(親) {
    const 図 = (題, 光る) => 格子(親, 5, 5, (r, c) => ({ 光: 光る(r, c), ...(r === 2 && c === 2 ? { 駒: 0 } : {}) }), t(題));
    図("rm.range.next", (r, c) => 離れ(r, c, 2, 2) === 1);
    図("rm.range.around", (r, c) => Math.max(Math.abs(r - 2), Math.abs(c - 2)) === 1);
    図("rm.range.two", (r, c) => 離れ(r, c, 2, 2) <= 2);
  },
  cost(親) {
    札の列(親, [["purple-sorry", "rm.cost.use"]]);
    箱(親, "rm-arrow", "＋");
    札の列(親, [["purple-trial-ritual", "rm.cost.pay"]]);
    箱(親, "rm-arrow", "▶");
    箱(親, "rm-cap is-wide", t("rm.cost.then"));
  },
  gate(親) {
    格子(親, 3, 7, (r, c) => (c !== 3 ? {} : r === 0 ? { 光: 1, 駒: 0 } : r === 1 ? { 印: "▲" } : {}), t("rm.gate.cap"));
  },
};

/* ── 塊を描く ───────────────────────── */
function 塊を描く(親, b) {
  if (b.h) 箱(親, "rm-h", b.h, "h3");
  else if (b.p) 文を入れる(箱(親, "rm-p", null, "p"), b.p);
  else if (b.note || b.ex) 文を入れる(箱(親, b.ex ? "rm-note is-ex" : "rm-note", null, "p"), b.note ?? b.ex);
  else if (b.list || b.steps) {
    const l = 箱(親, b.steps ? "rm-steps" : "rm-list", null, b.steps ? "ol" : "ul");
    for (const s of b.list ?? b.steps) 文を入れる(箱(箱(l, null, null, "li"), null, null, "span"), s);
  } else if (b.fig) 図たち[b.fig]?.(箱(親, `rm-fig is-${b.fig}`));
}
const 塊の文 = (b) => [b.h, b.p, b.note, b.ex, ...(b.list ?? []), ...(b.steps ?? [])].filter(Boolean).join(" ").replaceAll("**", "");

// 章の一覧。ルールの章の後ろに、引いて調べる物を並べる。
function 章たち() {
  const 節 = (h, body) => [{ h }, ...body.map((p) => ({ p }))];
  return [
    { id: "video", title: t("help.sec.video"), blocks: [], 動画: true }, // 【#1137】まず動画。読むより先に、流れが分かる
    ...(getLang() === "ja" ? 日本語 : 英語).RULE_MANUAL,
    { id: "app", title: t("help.sec.digital"), 調べる: true, blocks: getDigitalFeatures().flatMap((e) => 節(e.title, e.body)) },
    { id: "ranked", title: t("help.sec.ranked"), 調べる: true, blocks: getRankExplainSections().flatMap((e) => 節(e.title, e.body)) },
    { id: "glossary", title: t("help.sec.glossary"), 調べる: true, blocks: getGlossary().flatMap((e) => 節(e.term, e.body)) },
    { id: "faq", title: t("help.sec.faq"), 調べる: true, blocks: getFaqCategories().flatMap((c) => c.items.flatMap((e) => 節(e.question, e.answer))) },
  ];
}

function 動画を並べる(親) {
  const 列 = 箱(親, "rm-videos");
  for (const [id, k] of [[RULE_VIDEO_SHORT_ID, "help.video.short"], [RULE_VIDEO_FULL_ID, "help.video.full"]]) {
    const a = 箱(列, "rm-video", null, "a");
    a.href = ruleVideoUrl(id);
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    const im = 箱(a, null, null, "img");
    im.src = `https://img.youtube.com/vi/${id}/mqdefault.jpg`;
    im.alt = "";
    im.addEventListener("error", () => im.remove());
    箱(a, "rm-cap", t(k));
  }
}

/** 章の名前だけの並び（図鑑の右側と、この画面の左側で同じ物を使う）。 */
export function buildManualIndex(選ぶ) {
  const 列 = 箱(null, "rm-index");
  章たち().forEach((c, i) => {
    const b = 箱(列, `rm-tab${c.調べる ? " is-ref" : ""}`, null, "button");
    b.type = "button";
    b.dataset.id = c.id;
    b.style.setProperty("--d", キューブの色[i % 7]);
    箱(b, null, c.title, "span");
    b.addEventListener("click", () => 選ぶ(c.id));
  });
  return 列;
}

let ページ = null;
let 閉じた後 = null;

export function closeRuleManual() {
  if (!ページ) return;
  ページ.remove();
  ページ = null;
  const f = 閉じた後;
  閉じた後 = null;
  f?.();
}

export function openRuleManual({ chapter = "video", onClose = null } = {}) {
  closeRuleManual();
  閉じた後 = onClose;
  const 全部 = 章たち();
  ページ = 箱(null);
  ページ.id = "rule-manual";
  const 戻る = 箱(null, "rm-back", t("cdx.back"), "button");
  戻る.type = "button";
  戻る.addEventListener("click", closeRuleManual);
  dressPageWorld(ページ, { キューブ: 3, 戻る, 題: 箱(null, "rm-title", t("rm.title")), 添え書き: t("rm.sub") });

  const 左 = 箱(ページ, "rm-side");
  const 探す = 箱(左, "rm-search", null, "input");
  探す.type = "search";
  探す.placeholder = t("rm.search");
  探す.setAttribute("aria-label", t("rm.search"));
  const 右 = 箱(ページ, "rm-read");
  右.tabIndex = 0;

  const 見せる = (id, 見出し = null) => {
    const i = Math.max(0, 全部.findIndex((c) => c.id === id));
    const 章 = 全部[i];
    for (const b of 索引.children) {
      const 今 = b.dataset.id === 章.id;
      b.classList.toggle("is-active", 今);
      b.setAttribute("aria-current", String(今));
      if (今) b.scrollIntoView({ block: "nearest" });
    }
    右.style.setProperty("--d", キューブの色[i % 7]);
    右.replaceChildren();
    箱(右, "rm-chapter", 章.title, "h2");
    if (章.動画) 動画を並べる(右);
    for (const b of 章.blocks) 塊を描く(右, b);
    const 次 = 全部[i + 1];
    if (次 && !次.調べる) {
      const n = 箱(右, "rm-next", t("rm.next", { name: 次.title }), "button");
      n.type = "button";
      n.addEventListener("click", () => 見せる(次.id));
    }
    右.scrollTop = 0;
    if (見出し) [...右.querySelectorAll(".rm-h")].find((h) => h.textContent === 見出し)?.scrollIntoView({ block: "start" });
  };
  const 選ぶ = (id, 見出し) => {
    探す.value = "";
    見せる(id, 見出し);
  };
  const 索引 = buildManualIndex((id) => 選ぶ(id));
  左.appendChild(索引);

  // ことばで探す: 見出しごとに1件。見出しに在る物を先に出す。
  探す.addEventListener("input", () => {
    const 語 = 探す.value.trim().toLowerCase();
    if (!語) return 見せる([...索引.children].find((b) => b.classList.contains("is-active"))?.dataset.id ?? "goal");
    const 当たり = [];
    for (const 章 of 全部) {
      let 今 = { 章, 見: null, 文: "" };
      const 積む = () => {
        const 題 = (今.見 ?? 章.title).toLowerCase().includes(語);
        if (題 || 今.文.toLowerCase().includes(語)) 当たり.push({ ...今, 題 });
      };
      for (const b of 章.blocks) {
        if (b.h) {
          積む();
          今 = { 章, 見: b.h, 文: "" };
        } else 今.文 += ` ${塊の文(b)}`;
      }
      積む();
    }
    当たり.sort((a, b) => b.題 - a.題);
    右.replaceChildren();
    箱(右, "rm-chapter", t(当たり.length ? "rm.found" : "rm.notFound", { word: 探す.value.trim() }), "h2");
    for (const x of 当たり.slice(0, 40)) {
      const b = 箱(右, "rm-hit", null, "button");
      b.type = "button";
      箱(b, "rm-hit-title", x.見 ?? x.章.title, "span");
      if (x.見) 箱(b, "rm-hit-from", x.章.title, "span");
      const 文 = x.文.trim();
      const at = Math.max(0, 文.toLowerCase().indexOf(語) - 16);
      箱(b, "rm-hit-text", (at ? "…" : "") + 文.slice(at, at + 90) + (文.length > at + 90 ? "…" : ""), "span");
      b.addEventListener("click", () => 選ぶ(x.章.id, x.見));
    }
    右.scrollTop = 0;
  });

  document.body.appendChild(ページ);
  見せる(chapter);
}
