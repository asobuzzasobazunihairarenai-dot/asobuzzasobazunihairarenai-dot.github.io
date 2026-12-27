// ランキングの画面全体版（続き74）。ユーザー要望「ランキングを実装しましょう。勝率
// ランキング/勝利数ランキング/対戦数ランキングでどうだろう？」。fetchLeaderboard()
// （stats-profile.js、fetchStatsProfile()が元々内部で持っていた全プレイヤー集計を
// 流用して新設）が返す3種類のトップN（既定20件）をタブで切り替えて表示する。
// home-screen.js/profile-page.jsと同じ「画面全体のページ、モーダルではない」構造。

import { fetchLeaderboard } from "./stats-profile.js";
import { createBackdrop, createModalCloseX } from "./ui-helpers.js";
import { buildIconButtonContent, wireIconButtonClick } from "./icon-action-button.js";
import { t } from "./ui-text.js";
import { onLangChange } from "./i18n.js";
import { getOptionArea, syncFullScreenPageActive } from "./option-area.js";
import { closeShopPanel } from "./shop.js";
import { closeProfilePage } from "./profile-page.js";
import { isUiV2 } from "./ui-v2.js";
import { dressPageWorld } from "./page-world.js";
import { setThumbSrc } from "./image-thumbs.js";
// 全画面ページを同時に1つだけにする（関数内でのみ使う遅延束縛なので循環importでも安全）。
import { closeHelpPanel } from "./help.js";

let overlayEl = null;
let listEl = null;
let statusEl = null;
let activeTab = "winRate";
let infoBackdropEl = null;
let infoModalEl = null;

const TABS = [
  { key: "winRate", labelKey: "rank.cat.winRate", valueLabel: (row) => t("rank.value.winRate", { v: row.winRate }) },
  { key: "wins", labelKey: "rank.cat.wins", valueLabel: (row) => t("rank.value.wins", { v: row.winsCount }) },
  { key: "matches", labelKey: "rank.cat.matches", valueLabel: (row) => t("rank.value.matches", { v: row.matchesCount }) },
];

let cachedLeaderboard = null;

// ── 【続き1202】荒野の表彰台 ──
// 左に上位3人の表彰台、右に4位から。右上の3つの札は、どれを選んでいても
// 「3つのランキングの1位と自分の順位」が全部見えるようにしてある（ユーザー要望「3つのランキングを、
// タブ切替ではなく横に同時表示に」を、表彰台にした後も残すため）。
const 見せる人数 = 20;
const 既定の姿 = "assets/avatars/protagonist-gray-front.webp";
const 自分の行 = (rows) => rows.find((r) => r.matchesCount > 0 && r.playerId && r.playerId === cachedLeaderboard.myPlayerId) ?? null;

function 姿を貼る(img, row, 大きく) {
  const url = row.avatarUrl || 既定の姿;
  // 切り抜いてある絵（立ち姿）はそのまま、写真は丸く切る。
  const 立ち姿 = /assets\/avatars\//.test(url);
  img.classList.toggle("is-photo", !立ち姿);
  img.alt = "";
  img.draggable = false;
  img.addEventListener("error", () => {
    if (img.dataset.fallback || (img.dataset.fullSrc && !img.src.endsWith(img.dataset.fullSrc))) return; // 小さい版が無いだけ＝原寸へ戻る
    img.dataset.fallback = "1";
    img.classList.remove("is-photo");
    img.src = 既定の姿;
    img.style.display = ""; // index.html の共通処理が、読めなかった絵を先に隠している
  });
  if (大きく || !立ち姿) img.src = url;
  else setThumbSrc(img, url);
}

function 要素(cls, text, tag = "div") {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// 【続き1207】名前を押すと「自分との対戦」を開く。人の戦績そのものは出さない（ユーザー判断）。
// ログインしていない・未連携の人は、比べる自分がいないので押せないまま。
function 押せるようにする(el, row) {
  if (!cachedLeaderboard.myPlayerId || !row.playerId) return;
  el.classList.add("is-tappable");
  el.setAttribute("role", "button");
  el.tabIndex = 0;
  const 開く = async () => {
    try {
      const { openMatchHistory } = await import("./match-history.js");
      const 本人 = row.playerId === cachedLeaderboard?.myPlayerId;
      await openMatchHistory(overlayEl, { 相手: 本人 ? null : { id: row.playerId, name: row.name, avatarUrl: row.avatarUrl } });
    } catch (err) {
      console.error("match history load failed", err);
    }
  };
  el.addEventListener("click", 開く);
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      void 開く();
    }
  });
}

function renderWorld() {
  if (!cachedLeaderboard || !listEl) return;
  const tab = TABS.find((v) => v.key === activeTab);
  const 全員 = cachedLeaderboard[tab.key] ?? [];
  listEl.replaceChildren();

  const 札たち = 要素("rk-cats");
  for (const v of TABS) {
    const rows = cachedLeaderboard[v.key] ?? [];
    const b = 要素("rk-cat" + (v.key === activeTab ? " is-active" : ""), undefined, "button");
    b.type = "button";
    b.setAttribute("aria-pressed", String(v.key === activeTab));
    b.appendChild(要素("rk-cat-name", t(v.labelKey)));
    if (rows[0]) {
      const 上 = 要素("rk-cat-top");
      上.append(要素("", t("rank.catTop", { name: rows[0].name }), "span"), 要素("", v.valueLabel(rows[0]), "span"));
      b.appendChild(上);
    }
    const 私 = 自分の行(rows);
    if (私) b.appendChild(要素("rk-cat-me", t("rank.catMe", { r: 私.rank })));
    b.addEventListener("click", () => {
      if (activeTab === v.key) return;
      activeTab = v.key;
      renderWorld();
    });
    札たち.appendChild(b);
  }

  if (!全員.length) {
    listEl.append(札たち, 要素("rk-empty", t("rank.empty")));
    return;
  }

  const 台 = 要素("rk-podium");
  全員.slice(0, 3).forEach((row, i) => {
    const p = 要素("rk-stand is-place" + (i + 1) + (row === 自分の行(全員) ? " is-self" : ""));
    const img = 要素("rk-figure", undefined, "img");
    姿を貼る(img, row, true);
    const 石 = 要素("rk-stone");
    石.append(要素("rk-stand-rank", String(row.rank)), 要素("rk-stand-name", row.name), 要素("rk-stand-value", tab.valueLabel(row)));
    p.append(要素("rk-stand-light", undefined, "i"), img, 石);
    押せるようにする(石, row);
    台.appendChild(p);
  });

  const 行を作る = (row) => {
    const e = 要素("rk-row" + (row === 自分の行(全員) ? " is-self" : ""));
    const img = 要素("rk-row-face", undefined, "img");
    姿を貼る(img, row, false);
    e.append(要素("rk-row-rank", String(row.rank)), img, 要素("rk-row-name", row.name), 要素("rk-row-value", tab.valueLabel(row)));
    押せるようにする(e, row);
    return e;
  };
  const 列 = 要素("rk-list");
  全員.slice(3, 見せる人数).forEach((row) => 列.appendChild(行を作る(row)));
  const 欄 = 要素("rk-side");
  欄.appendChild(列);
  // 20位より下でも、自分の順位はいつも見える所に置く
  const 私 = 自分の行(全員);
  if (私 && 全員.indexOf(私) >= 見せる人数) {
    const e = 行を作る(私);
    e.classList.add("is-pinned");
    欄.appendChild(e);
  }
  listEl.append(札たち, 台, 欄);
}

function buildRow(row, valueLabel) {
  const item = document.createElement("div");
  item.className = "ranking-page-row";
  if (row.rank <= 3) item.classList.add(`is-top${row.rank}`);
  // ユーザー要望「ランキングで自分がハイライト（点滅など）で強調されていると分かりやすい」。
  // fetchLeaderboardが返す myPlayerId と一致する行を強調する（CSSのis-selfで点滅ハイライト）。
  if (row.playerId && cachedLeaderboard && row.playerId === cachedLeaderboard.myPlayerId) {
    item.classList.add("is-self");
  }

  const rankEl = document.createElement("div");
  rankEl.className = "ranking-page-row-rank";
  rankEl.textContent = `${row.rank}`;
  item.appendChild(rankEl);

  if (row.avatarUrl) {
    const avatarEl = document.createElement("img");
    avatarEl.className = "ranking-page-row-avatar";
    avatarEl.src = row.avatarUrl;
    avatarEl.alt = "";
    item.appendChild(avatarEl);
  }

  const nameEl = document.createElement("div");
  nameEl.className = "ranking-page-row-name";
  nameEl.textContent = row.name;
  item.appendChild(nameEl);

  const valueEl = document.createElement("div");
  valueEl.className = "ranking-page-row-value";
  valueEl.textContent = valueLabel(row);
  item.appendChild(valueEl);

  return item;
}

// ユーザー要望「3つのランキング（勝率・勝利数・対戦数）を、タブ切替ではなく横に同時表示に。
// 横に余白がたくさんあるし、マイページ同様に枠も不要」。listEl の中に3カラムを並べる。
function renderTab() {
  if (!cachedLeaderboard || !listEl) return;
  listEl.innerHTML = "";
  for (const tab of TABS) {
    const col = document.createElement("div");
    col.className = "ranking-page-column";

    const heading = document.createElement("div");
    heading.className = "ranking-page-column-heading";
    heading.textContent = t(tab.labelKey);
    col.appendChild(heading);

    const rows = cachedLeaderboard[tab.key];
    if (!rows || rows.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ranking-page-empty";
      empty.textContent = t("rank.empty");
      col.appendChild(empty);
    } else {
      for (const row of rows) col.appendChild(buildRow(row, tab.valueLabel));
    }
    listEl.appendChild(col);
  }
}

// ユーザー要望（続き77）「ランキングページにランキングルールをiマークで載せておいて
// ください」。同順位の決め方・勝率ランキングの参加基準（動的ボーダー）を説明する
// 簡易モーダル。他の簡易モーダルと同じcreateBackdrop/createModalCloseXパターン。
function closeInfoModal() {
  infoBackdropEl?.remove();
  infoBackdropEl = null;
  infoModalEl?.remove();
  infoModalEl = null;
}

function openInfoModal() {
  if (infoModalEl) return;
  infoBackdropEl = createBackdrop(closeInfoModal, { dim: true, zIndex: 1610 });
  infoModalEl = document.createElement("div");
  infoModalEl.id = "ranking-info-modal";

  const title = document.createElement("div");
  title.id = "ranking-info-modal-title";
  title.textContent = t("rank.rules.title");
  infoModalEl.appendChild(title);

  const body = document.createElement("div");
  body.id = "ranking-info-modal-body";
  const border = cachedLeaderboard?.winRateBorder;
  const average = cachedLeaderboard?.winRateAverageMatches;
  const borderLine =
    typeof border === "number" && typeof average === "number"
      ? t("rank.rules.border", { average: average.toFixed(1), border: border.toFixed(1) })
      : null;
  const lines = [
    t("rank.rules.b1"),
    ...(borderLine ? [borderLine] : []),
    t("rank.rules.b2"),
  ];
  for (const line of lines) {
    const p = document.createElement("p");
    p.textContent = line;
    body.appendChild(p);
  }
  infoModalEl.appendChild(body);
  infoModalEl.appendChild(createModalCloseX(closeInfoModal));

  document.body.appendChild(infoModalEl);
}

function buildTabs() {
  const tabsEl = document.createElement("div");
  tabsEl.id = "ranking-page-tabs";
  for (const tab of TABS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ranking-page-tab" + (tab.key === activeTab ? " is-active" : "");
    btn.textContent = t(tab.labelKey);
    btn.addEventListener("click", () => {
      activeTab = tab.key;
      for (const el of tabsEl.children) el.classList.remove("is-active");
      btn.classList.add("is-active");
      renderTab();
    });
    tabsEl.appendChild(btn);
  }
  return tabsEl;
}

export async function openRankingPage(onClose) {
  if (overlayEl) return;
  // #2026-08-16: ショップから開くとランキング(1500)がショップ(2601)の背面に隠れるため、
  // 先にショップを閉じてから開く（ショップ未表示なら安全なno-op）。ヘルプ/プロフィールも同様。
  closeShopPanel();
  // ユーザー報告2026-08-18「マイページ画面でオプションエリアの『ランキング』を押しても反応しない
  // （背面に行ってる？）」。マイページ(#profile-page z:2650)はランキング(1500)より前面のため、
  // 閉じないと背面に隠れてクリックできない。先にマイページを閉じる（未表示なら安全なno-op）。
  closeProfilePage();
  closeHelpPanel();
  overlayEl = document.createElement("div");
  overlayEl.id = "ranking-page";

  const backBtn = document.createElement("button");
  backBtn.type = "button";
  backBtn.id = "ranking-page-back";
  // ユーザー指摘（続き84）「戻る場所はホームとは限らない（オプションエリアの
  // アイコンから直接開く経路もある）ので単に『戻る』でいい」。
  backBtn.textContent = t("common.back");
  backBtn.addEventListener("click", () => {
    closeRankingPage();
    onClose?.();
  });
  overlayEl.appendChild(backBtn);

  const title = document.createElement("div");
  title.id = "ranking-page-title";
  const titleText = document.createElement("span");
  titleText.textContent = t("rank.title");
  title.appendChild(titleText);

  const infoBtn = document.createElement("button");
  infoBtn.type = "button";
  infoBtn.id = "ranking-page-info-btn";
  infoBtn.textContent = "ⓘ";
  infoBtn.title = t("rank.rulesBtnTip");
  infoBtn.addEventListener("click", openInfoModal);
  title.appendChild(infoBtn);

  overlayEl.appendChild(title);

  // ユーザー要望「枠は不要・3ランキングを横に同時表示」。囲う枠(#ranking-page-card)は撤去し、
  // 3カラムのリスト(#ranking-page-list、CSSでflex横並び)を直接ページに置く。タブも廃止。
  statusEl = document.createElement("div");
  statusEl.id = "ranking-page-status";
  statusEl.textContent = t("rank.loading");
  overlayEl.appendChild(statusEl);

  listEl = document.createElement("div");
  listEl.id = "ranking-page-list";
  overlayEl.appendChild(listEl);

  const 世界 = isUiV2();
  if (世界) dressPageWorld(overlayEl, { キューブ: 0, 戻る: backBtn, 題: title, 添え書き: t("rank.sub") });

  document.body.appendChild(overlayEl);
  // ユーザー要望（続き75）「ホーム画面やプロフ全画面でも上のオプションエリアのアイコン等は
  // 表示していてください」。full-screen-page-active共通クラス（style.css参照）。開いている
  // 全画面ページの実状から同期する（重ねて開いて閉じてもオプションエリアが消えないように）。
  syncFullScreenPageActive();

  try {
    const ページ = overlayEl;
    const 結果 = await fetchLeaderboard(世界 ? 9999 : undefined);
    if (overlayEl !== ページ) return; // 読んでいる間に閉じられた
    cachedLeaderboard = 結果;
    statusEl.remove();
    statusEl = null;
    if (世界) renderWorld();
    else renderTab();
  } catch (err) {
    console.error("fetchLeaderboard failed", err);
    if (statusEl) statusEl.textContent = t("rank.loadFail");
  }
}

export function closeRankingPage() {
  closeInfoModal();
  overlayEl?.remove();
  overlayEl = null;
  listEl = null;
  statusEl = null;
  cachedLeaderboard = null;
  syncFullScreenPageActive();
}

// ユーザー要望（続き77）「オプションエリアにランキングアイコンを追加したいです。
// ヘルプアイコンとマイページアイコンの間にお願いします」。my-page.js/help.jsと同じ
// 部品（icon-action-button.js）・同じ「アイコンのみ」見た目にする。option-areaから
// はいつでも開けるため、戻るボタンはこのページ自体を閉じるだけでよい（onCloseなし）。
// 【ユーザー要望2026-09-07】「オプションエリアのランキングアイコンをタップしたら、
// 『ランキングを見る』『戦績システムへ』の2つを選べるようにしたい」。
// 戦績システムは別サイト（姉妹プロジェクト BATTLE-log）なので新しいタブで開く。
// 他の簡易モーダルと同じ createBackdrop / createModalCloseX の作りにそろえる。
// 【2026-09-07・続き475】独自ドメイン（seven.asobuzz.net）へ引っ越しても壊れないよう、
// アドレスを直書きせず「今開いているページの1つ上」から組み立てる。
//   引っ越し前: .../github.io/7-SHADES-.../ → ../BATTLE-log/ → .../github.io/BATTLE-log/
//   引っ越し後: seven.asobuzz.net/         → ../BATTLE-log/ → seven.asobuzz.net/BATTLE-log/
// URLの ".." はドメイン直下より上へは行かないので、両方の形で正しく解決される。
// ローカルの確認用サーバーには戦績システムが無いので、そこだけ公開アドレスへ逃がす。
const STATS_SITE_URL =
  location.hostname === "localhost" || location.hostname === "127.0.0.1"
    ? "https://asobuzzasobazunihairarenai-dot.github.io/BATTLE-log/"
    : new URL("../BATTLE-log/", location.href).href;
let choiceBackdropEl = null;
let choiceMenuEl = null;

function closeRankingChoiceMenu() {
  choiceBackdropEl?.remove();
  choiceBackdropEl = null;
  choiceMenuEl?.remove();
  choiceMenuEl = null;
}

function openRankingChoiceMenu() {
  if (choiceMenuEl) return;
  // 【#443】覆いの z は CSS ではなくここで決まるので、メニュー(style.css で 2703)と
  // 一緒に上げる。片方だけ上げると、覆いが全画面ページの後ろに取り残されて暗くならない。
  choiceBackdropEl = createBackdrop(closeRankingChoiceMenu, { dim: true, zIndex: 2702 });
  choiceMenuEl = document.createElement("div");
  choiceMenuEl.id = "ranking-choice-menu";

  const title = document.createElement("div");
  title.className = "ranking-choice-title";
  title.textContent = t("rank.iconCaption");
  choiceMenuEl.appendChild(title);

  const add = (labelKey, onClick) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ranking-choice-item";
    b.textContent = t(labelKey);
    b.addEventListener("click", () => {
      closeRankingChoiceMenu();
      onClick();
    });
    choiceMenuEl.appendChild(b);
  };
  add("rank.choice.inApp", () => openRankingPage());
  add("rank.choice.statsSite", () => window.open(STATS_SITE_URL, "_blank", "noopener"));

  choiceMenuEl.appendChild(createModalCloseX(closeRankingChoiceMenu));
  document.body.appendChild(choiceMenuEl);
}

export function initRankingIcon() {
  const btn = document.createElement("button");
  btn.id = "ranking-page-button";
  const { captionEl, tooltipEl } = buildIconButtonContent(btn, {
    icon: "assets/icons/ranking.svg",
    tooltip: t("rank.iconTip"),
  });
  captionEl.textContent = t("rank.iconCaption");
  wireIconButtonClick(btn, {
    detailTitle: () => t("rank.iconCaption"),
    detailParagraphs: () => [t("rank.iconDetail")],
    onAction: () => openRankingChoiceMenu(),
  });
  getOptionArea().appendChild(btn);
  onLangChange(() => {
    tooltipEl.textContent = t("rank.iconTip");
    captionEl.textContent = t("rank.iconCaption");
  });
}
