// マイデッキ戦の「デッキ選択」オーバーレイ（ユーザー要望2026-08-11、F4）。
// 開始時に全員へ出す（60秒）。ロビーからも事前選択に使える。自分のデッキから1つ選ぶか、
// 「おまかせ」でランダム7枚。タイムアップ時は自動でランダム。選んだ結果（解決済みデッキ）を
// onResolved で返す（呼び出し側 online.js が座席へ保存する）。
//
// 解決済みデッキ = { deckId, name, cards, firstColor, pieceSkinIndex, petIndex, cardBackSetIndex, random }。
// firstColor が null のデッキはここでランダムな色に確定する（対戦では色が要るため）。

import { getCardImagePath } from "./cards-data.js";
import { buildCardBox } from "./card-face-display.js"; // 🔴 表のカードは必ずこれで出す（絵だけ敷くと効果文が出ない）
import { t } from "./ui-text.js"; // UI英語化フェーズ10
import { isUiV2 } from "./ui-v2.js";
import { dressPageWorld } from "./page-world.js"; // 【続き1209】荒野の全画面ページ
import { diveIntoMatch } from "./match-dive.js";
import { setPendingDeckLook } from "./cpu-battle-state.js";
import { getAllDecks, makeRandomDeck, createDeck, validateDeck, deckTotal, FIRST_COLORS } from "./my-deck.js";

const MDS_COLOR_HEX = {
  red: "#c70025",
  orange: "#ee781f",
  yellow: "#fabe00",
  green: "#22ac38",
  blue: "#1bb8ce",
  pink: "#f19ec2",
  purple: "#915da3",
};

let overlayEl = null;
let countdownTimer = null;
let resolvedOnce = false;
let onResolvedCb = null;

function randomFirstColor() {
  return FIRST_COLORS[Math.floor(Math.random() * FIRST_COLORS.length)];
}

// デッキ（保存形）を対戦用に解決する。firstColorが無ければランダムに確定。
function resolveDeck(deck, random = false) {
  return {
    deckId: deck.id ?? null,
    name: deck.name ?? t("mydeckselect.L35"),
    cards: { ...deck.cards },
    firstColor: deck.firstColor || randomFirstColor(),
    pieceSkinIndex: typeof deck.pieceSkinIndex === "number" ? deck.pieceSkinIndex : null,
    petIndex: typeof deck.petIndex === "number" ? deck.petIndex : null,
    cardBackSetIndex: typeof deck.cardBackSetIndex === "number" ? deck.cardBackSetIndex : null,
    pieceDeco: typeof deck.pieceDeco === "string" ? deck.pieceDeco : null,
    pieceTrail: typeof deck.pieceTrail === "string" ? deck.pieceTrail : null,
    random,
  };
}

function finish(resolved) {
  if (resolvedOnce) return;
  resolvedOnce = true;
  clearInterval(countdownTimer);
  setPendingDeckLook({ pieceDeco: resolved?.pieceDeco ?? null, pieceTrail: resolved?.pieceTrail ?? null });
  const cb = onResolvedCb;
  // 【続き1213】選んだらそのまま対戦が始まる入口だけ、盤へ飛び込む
  if (選んだら飛び込む) void diveIntoMatch(closeDeckSelect).then(() => cb?.(resolved));
  else {
    closeDeckSelect();
    cb?.(resolved);
  }
}
let 選んだら飛び込む = false;

function representativeCardId(deck) {
  let best = null;
  let bestCount = 0;
  for (const [cardId, count] of Object.entries(deck.cards || {})) {
    if (count > bestCount) {
      best = cardId;
      bestCount = count;
    }
  }
  return best;
}

function buildDeckBox(deck) {
  const valid = validateDeck(deck.cards).ok;
  const box = document.createElement("button");
  box.type = "button";
  box.className = "mds-deck" + (valid ? "" : " is-invalid");
  box.disabled = !valid;

  const art = document.createElement("div");
  art.className = "mds-deck-art";
  const accent = deck.firstColor ? MDS_COLOR_HEX[deck.firstColor] : "#64748b";
  art.style.setProperty("--mds-accent", accent);
  const rep = representativeCardId(deck);
  if (rep) {
    art.appendChild(buildCardBox(rep, getCardImagePath(rep)));
  }
  box.appendChild(art);

  const name = document.createElement("div");
  name.className = "mds-deck-name";
  name.textContent = deck.name || t("mydeckselect.L35");
  box.appendChild(name);

  const meta = document.createElement("div");
  meta.className = "mds-deck-meta";
    meta.textContent = t("mdl.deckCount", { n: deckTotal(deck.cards) });
  box.appendChild(meta);

  if (valid) box.addEventListener("click", () => finish(resolveDeck(deck, false)));
  return box;
}

function renderBody(bodyEl) {
  bodyEl.innerHTML = "";
  const decks = getAllDecks();
  if (decks.length === 0) {
    const empty = document.createElement("div");
    empty.className = "mds-empty";
    empty.textContent = t("mydeckselect.L107");
    bodyEl.appendChild(empty);
  } else {
    const grid = document.createElement("div");
    grid.className = "mds-grid";
    for (const deck of decks) grid.appendChild(buildDeckBox(deck));
    bodyEl.appendChild(grid);
  }
}

// 【続き1209】荒野のページ（新しい見た目）のデッキ1つぶん。art は正方形のカードの絵。
function 台を作る(絵, 名, 添え, 色, 押した時) {
  const 台 = document.createElement("button");
  台.type = "button";
  台.className = "dks-deck";
  台.style.setProperty("--k", 色);
  const 枠 = document.createElement("span");
  枠.className = "dks-art";
  枠.append(...絵);
  const 字 = document.createElement("span");
  字.className = "dks-name";
  字.textContent = 名;
  const 小 = document.createElement("span");
  小.className = "dks-meta";
  小.textContent = 添え;
  台.append(枠, 字, 小);
  if (押した時) 台.addEventListener("click", 押した時);
  else 台.disabled = true;
  return 台;
}

function 絵を作る(src) {
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  img.draggable = false;
  return img;
}

// 「おまかせ」はいつも先頭（デッキが多い人でも、巻かずに押せる）。「新規作成」は最後。
function 荒野に並べる(棚, おまかせ, 新規) {
  棚.innerHTML = "";
  const 七色 = Array.from({ length: 7 }, (_, i) => {
    const 小箱 = 絵を作る(`assets/home/cube-${i}.webp`);
    小箱.className = "dks-cube";
    小箱.style.setProperty("--i", i);
    return 小箱;
  });
  棚.appendChild(台を作る(七色, t("dks.auto"), t("dks.autoSub"), "#f0cf90", おまかせ));
  for (const deck of getAllDecks()) {
    const 使える = validateDeck(deck.cards).ok;
    const 顔 = representativeCardId(deck);
    棚.appendChild(
      台を作る(
        顔 ? [buildCardBox(顔, getCardImagePath(顔))] : [],
        deck.name || t("mydeckselect.L35"),
        使える ? t("mdl.deckCount", { n: deckTotal(deck.cards) }) : t("mydeckselect.L94"),
        MDS_COLOR_HEX[deck.firstColor] || "#cfc8b8",
        使える ? () => finish(resolveDeck(deck, false)) : null
      )
    );
  }
  const 足す = document.createElement("span");
  足す.className = "dks-plus";
  足す.textContent = "＋";
  const 新 = 台を作る([足す], t("dks.new"), t("dks.newSub"), "#cfc8b8", 新規);
  新.classList.add("is-new");
  棚.appendChild(新);
}

// durationSec: カウントダウン秒数（0以下でカウントダウン無し＝ロビーからの事前選択用）。
// onHome: 指定するとアクション行に「🏠 ホームに戻る」ボタンを出す（ユーザー要望：デッキ選択
// まで来てからやめたい時に、戻る手段が無く詰まっていた）。対局が既に始まっている最中の
// デッキ選択（main.jsのshowDeckSelect）では抜けられると困るので、渡すのは対局開始前の
// 入口（ランク戦のマッチング前・物語の本気エイドス戦の開始前）だけにしている。
// 飛び込む: 選んだ直後に盤が出る入口（CPU戦・本気のエイドス戦）では true。
export function openDeckSelect({ durationSec = 60, onResolved, subtitle, onHome, 飛び込む = false } = {}) {
  if (overlayEl) return;
  選んだら飛び込む = 飛び込む;
  resolvedOnce = false;
  onResolvedCb = onResolved;

  overlayEl = document.createElement("div");
  overlayEl.id = "my-deck-select";

  const おまかせ = () => finish(resolveDeck(makeRandomDeck(t("mydeckselect.L161")), true));
  const ホームへ = () => {
    if (resolvedOnce) return;
    resolvedOnce = true; // カウントダウンの自動確定（finish）が後から走らないように
    clearInterval(countdownTimer);
    closeDeckSelect();
    onHome();
  };
  const 新規作成 = async (描き直す) => {
    // 選択中に新しいデッキを作る。編集を閉じたらこの選択オーバーレイの一覧を作り直す
    // （カウントダウンは継続。ピッカー同様に動的importでTDZ回避）。
    const deck = createDeck(t("mydeckselect.L169"));
    const { openMyDeckBuilder } = await import("./my-deck-builder.js");
    if (overlayEl) overlayEl.style.display = "none";
    openMyDeckBuilder(deck.id, () => {
      if (overlayEl) {
        overlayEl.style.display = "";
        描き直す();
      }
    });
  };

  if (isUiV2()) {
    const 題 = document.createElement("div");
    題.textContent = t("dks.title");
    // 対局が始まっている時（onHome なし）は戻り道を出さない。
    const 戻る = document.createElement(typeof onHome === "function" ? "button" : "span");
    if (typeof onHome === "function") {
      戻る.type = "button";
      戻る.textContent = t("dks.back");
      戻る.addEventListener("click", ホームへ);
    } else 戻る.className = "dks-noback";
    dressPageWorld(overlayEl, { キューブ: 0, 戻る, 題, 添え書き: subtitle || t("dks.sub") });
    const 棚 = document.createElement("div");
    棚.className = "dks-shelf";
    const 並べる = () => 荒野に並べる(棚, おまかせ, () => void 新規作成(並べる));
    並べる();
    overlayEl.appendChild(棚);
    document.body.appendChild(overlayEl);
    if (durationSec > 0) {
      const 時計 = document.createElement("div");
      時計.className = "dks-clock";
      overlayEl.appendChild(時計);
      秒読み(durationSec, (n) => {
        時計.textContent = t("dks.clock", { n });
        時計.classList.toggle("is-last", n <= 10);
      }, おまかせ);
    }
    return;
  }

  const panel = document.createElement("div");
  panel.id = "mds-panel";

  const title = document.createElement("div");
  title.id = "mds-title";
  title.textContent = t("mydeckselect.L135");
  panel.appendChild(title);

  const sub = document.createElement("div");
  sub.id = "mds-subtitle";
  sub.textContent = subtitle || t("mydeckselect.L140");
  panel.appendChild(sub);

  let countdownEl = null;
  if (durationSec > 0) {
    countdownEl = document.createElement("div");
    countdownEl.id = "mds-countdown";
    panel.appendChild(countdownEl);
  }

  const body = document.createElement("div");
  body.id = "mds-body";
  panel.appendChild(body);
  renderBody(body);

  const actions = document.createElement("div");
  actions.id = "mds-actions";
  const rndBtn = document.createElement("button");
  rndBtn.type = "button";
  rndBtn.className = "mds-action mds-action-random";
  rndBtn.textContent = t("mydeckselect.L160");
  rndBtn.addEventListener("click", おまかせ);
  const newBtn = document.createElement("button");
  newBtn.type = "button";
  newBtn.className = "mds-action mds-action-new";
  newBtn.textContent = t("mydeckselect.L165");
  newBtn.addEventListener("click", () => void 新規作成(() => renderBody(body)));
  actions.append(rndBtn, newBtn);
  if (typeof onHome === "function") {
    const homeBtn = document.createElement("button");
    homeBtn.type = "button";
    homeBtn.className = "mds-action mds-action-home";
    homeBtn.textContent = t("mydeckselect.L184");
    homeBtn.addEventListener("click", ホームへ);
    actions.appendChild(homeBtn);
  }
  panel.appendChild(actions);

  overlayEl.appendChild(panel);
  document.body.appendChild(overlayEl);

  if (durationSec > 0) 秒読み(durationSec, (n) => { countdownEl.textContent = t("mds.countdown", { n }); }, おまかせ);
}

function 秒読み(秒, 見せる, 時間切れ) {
  let remain = Math.ceil(秒);
  const tick = () => {
    見せる(remain);
    if (remain <= 0) {
      時間切れ();
      return;
    }
    remain -= 1;
  };
  tick();
  countdownTimer = setInterval(tick, 1000);
}

export function closeDeckSelect() {
  clearInterval(countdownTimer);
  countdownTimer = null;
  overlayEl?.remove();
  overlayEl = null;
}

export function isDeckSelectOpen() {
  return !!overlayEl;
}
