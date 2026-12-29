// ユーザー要望（続き95）「以前相談した対戦終了時の個人結果を実装しましょう」。
// 表示内容はユーザー確認済み: 「各プレイヤーの試合内スタッツ」＋「順位（3-4人戦）」。
// rank-reveal-modal.js（戦績システム全体の通算順位）とは別物で、あくまで今回の
// 1対局限りの結果——victory.jsのcheckForVictory()から、勝者・敗者を問わず全員の
// 画面に出す（勝者だけに絞る理由が無いため）。
//
// 「試合内スタッツ」はロックした色数・手札残り枚数に加え（続き97）、接触回数・
// 使用したカード枚数（match-stats-tracker.js参照、対局中の操作をリアルタイムに
// 集計するトラッカー）も表示する。
// 「順位」はロック色数の多い順（同数は同順位）。2人戦は勝者/敗者の2択で自明なため
// 順位表は出さず、自分のスタッツだけを見せる。

import { createBackdrop, createModalCloseX } from "./ui-helpers.js";
import { getState } from "./state.js";
import { getPlayerName, getPlayerAvatar } from "./player-identity.js";
import { getSelfSeat } from "./online.js";
// 【続き1063】SEAT_TO_SIDE は、ロック色数の写し（getLockedCountForSeat）を victory.js へ
// 寄せた時に使う所が無くなったので外した。
import { applyAvatarContent } from "./avatar-render.js";
import { getMatchStats, getMostUsedCardOverall, getMostUsedCardForSeat, getLockHistory, getLocalMatchDurationMinutes } from "./match-stats-tracker.js";
// 【続き1063】この対局の見どころ（葉。DOM も i18n も触らない純粋な関数）。
import { buildMatchHighlights } from "./match-highlights.js";
import { buildMomentsButton, buildVictoryVideoButton } from "./match-moments-button.js";
// 【続き1063】共有画像。戦績システムへ登録する証拠画像と**同じ関数**を使う
//   （写しを作らない＝#477 の家族）。見どころを渡した時だけ下に帯が増える。
import { generateVictorySummaryCanvas } from "./victory-summary-image.js";
// 🔴【続き1063】ロックした色数の数え方は victory.js が**唯一の正**。ここに写しを持っていた
//   ために、ノワールの席で**順位表・グラフの最後の点だけが1色多く**出ていた
//   （写しが `!t.placed` を落としていた＝続き1059 と同じ家族。ノワールは無色＝「置いているだけ」
//   なので7色勝利には数えない）。⚠ victory.js → このモジュール → victory.js の輪になるが、
//   呼ぶのは関数の中（画面を出す時）だけなので評価順の問題は起きない。
import { getLockedCount, isColorSlotStillFilled } from "./victory.js";
// 【続き1064】ユーザー選択の案B「7色を主役に」。ロックした色を**その色の玉**で見せる。
//   ⚠ COLORS[index] がロックエリアのスロットの色（board-layout.js が唯一の正）。
import { COLORS } from "./board-layout.js";
import { getCardImagePath, getCardDefinition } from "./cards-data.js";
import { showCardFace } from "./card-face-display.js";
import { getCardName } from "./card-text.js"; // UI英語化フェーズ13: 表示用のカード名
import { t } from "./ui-text.js"; // UI英語化フェーズ13
// 🔴【続き1024】音と順位表の出方（ユーザー要望「ほかにも演出強化していきたい」→「全部やろう！！」）。
//   ここは **290行あって音も動きも0**だった（続き1019 でそろえた5か所の隣で取り残されていた）。
//   ⚠ 新しい音源は1つも足していない。
import { playSound } from "./sound.js";
import { 飾りを控えるか } from "./reward-flair.js";

const SVGNS = "http://www.w3.org/2000/svg";
// 順位表の行を1行ずつ出す間隔。🔴 **合計で1秒を超えさせない**——対戦の流れに
//   待ち時間を足すと「まどろっこしい」になる（#608 の実害。4人でも 270ms）。
const ROW_REVEAL_STEP_MS = 90;
// その座席の駒の色（＝プレイヤーの色）を実際のCSS変数値で返す（折れ線の色に使う）。
function seatColorHex(seat) {
  const piece = getState().tokens.find((t) => t.kind === "piece" && t.player === seat);
  const color = piece?.color;
  if (!color) return "#94a3b8";
  const v = getComputedStyle(document.documentElement).getPropertyValue(`--color-${color}`).trim();
  return v || "#94a3b8";
}

// ターンごとの各プレイヤーのロック枚数の折れ線グラフ（SVG、外部ライブラリ不要）。
// ユーザー要望「どこで逆転したのか見れて楽しそう」。データが2点以上ある時だけ描く。
function buildLockLineChart(activePlayers, winnerSeat) {
  const history = getLockHistory();
  // 対戦終了時点（勝利の瞬間のロック）が最後のターン遷移に乗らないことがあるため、現在値を
  // 最後の点として補う。
  const curTurn = getState().turnNumber ?? (history.length ? history[history.length - 1].turn + 1 : 1);
  const curCounts = {};
  for (const seat of activePlayers) curCounts[seat] = getLockedCountForSeat(seat);
  const points = history.slice();
  if (!points.length || points[points.length - 1].turn !== curTurn) points.push({ turn: curTurn, counts: curCounts });
  else points[points.length - 1] = { turn: curTurn, counts: curCounts };
  if (points.length < 2) return null; // 短すぎて折れ線にならない

  const W = 340;
  const H = 190;
  const padL = 26;
  const padR = 12;
  const padT = 12;
  const padB = 34;
  const x0 = padL;
  const x1 = W - padR;
  const y0 = H - padB; // ロック0の位置（下）
  const y1 = padT; // ロック7の位置（上）
  const turns = points.map((p) => p.turn);
  const minT = Math.min(...turns);
  const maxT = Math.max(...turns);
  const xFor = (t) => x0 + (maxT === minT ? 0.5 : (t - minT) / (maxT - minT)) * (x1 - x0);
  const yFor = (v) => y0 + (Math.max(0, Math.min(7, v)) / 7) * (y1 - y0);

  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("class", "match-lock-chart");

  const mk = (tag, attrs) => {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  };
  // Y軸の目盛り（0〜7）＋横グリッド線。
  for (let v = 0; v <= 7; v++) {
    svg.appendChild(mk("line", { x1: x0, y1: yFor(v), x2: x1, y2: yFor(v), stroke: "rgba(255,255,255,0.12)", "stroke-width": 1 }));
    const lbl = mk("text", { x: x0 - 4, y: yFor(v) + 3, "text-anchor": "end", "font-size": 8, fill: "rgba(255,255,255,0.6)" });
    lbl.textContent = String(v);
    svg.appendChild(lbl);
  }
  // X軸ラベル（最初と最後のターン）。
  for (const t of [minT, maxT]) {
    const lbl = mk("text", { x: xFor(t), y: H - 20, "text-anchor": "middle", "font-size": 8, fill: "rgba(255,255,255,0.6)" });
    lbl.textContent = `T${t}`;
    svg.appendChild(lbl);
  }
  // 各プレイヤーの折れ線＋凡例。
  const legend = document.createElement("div");
  legend.className = "match-lock-chart-legend";
  activePlayers.forEach((seat, i) => {
    const color = seatColorHex(seat);
    const isWinner = seat === winnerSeat;
    const ptsStr = points.map((p) => `${xFor(p.turn)},${yFor(p.counts[seat] ?? 0)}`).join(" ");
    svg.appendChild(mk("polyline", { points: ptsStr, fill: "none", stroke: color, "stroke-width": isWinner ? 3 : 2, "stroke-linejoin": "round", "stroke-linecap": "round", opacity: 0.95 }));
    for (const p of points) svg.appendChild(mk("circle", { cx: xFor(p.turn), cy: yFor(p.counts[seat] ?? 0), r: isWinner ? 2.6 : 2, fill: color }));
    const item = document.createElement("span");
    item.className = "match-lock-chart-legend-item";
    const dot = document.createElement("span");
    dot.className = "match-lock-chart-legend-dot";
    dot.style.background = color;
    item.appendChild(dot);
    item.appendChild(document.createTextNode(getPlayerName(seat)));
    legend.appendChild(item);
  });

  const wrap = document.createElement("div");
  wrap.className = "match-lock-chart-wrap";
  wrap.appendChild(svg);
  wrap.appendChild(legend);
  return wrap;
}

const AUTO_CLOSE_MS = 7000;

// ロックした色数は victory.js の getLockedCount（7色勝利の数え方そのもの）を使う。
// ⚠ ここに写しを置かない——無色（白・黒）と「置いているだけ」(placed) の扱いが
//   1つでも食い違うと、順位表とグラフが別の数を出す（続き1063 で実際に起きていた）。
function getLockedCountForSeat(seat) {
  return getLockedCount(seat);
}

function getHandCountForSeat(seat) {
  return getState().tokens.filter((t) => t.kind === "card" && t.location.zone === "hand" && t.location.player === seat).length;
}

// 戻り値のPromiseはモーダルが閉じた（自動/手動どちらでも）タイミングでresolveする
// （victory.js側で他のエピローグモーダルとの順番を制御するため、currency-award-modal.js
// 等と同じパターン）。
export function showMatchPersonalResultModal({ activePlayers, winnerSeat }) {
  return new Promise((resolve) => {
    const selfSeat = getSelfSeat();
    const standings = activePlayers
      .map((seat) => ({ seat, locked: getLockedCountForSeat(seat), hand: getHandCountForSeat(seat) }))
      .sort((a, b) => b.locked - a.locked);
    let rank = 0;
    let prevLocked = null;
    const ranked = standings.map((entry, i) => {
      if (entry.locked !== prevLocked) rank = i + 1;
      prevLocked = entry.locked;
      return { ...entry, rank };
    });
    const selfEntry = ranked.find((e) => e.seat === selfSeat);

    // 【続き1063】この対局の見どころ。**新しい記録は取っていない**——既に在る物
    // （ロック枚数の履歴・接触回数・通算ターン数）から数えるだけ。
    const 接触の合計 = activePlayers.reduce((n, seat) => n + (getMatchStats(seat).contactsMade || 0), 0);
    const 最終の色数 = {};
    for (const e of ranked) 最終の色数[e.seat] = e.locked;
    const 見どころ = buildMatchHighlights({
      activePlayers,
      winnerSeat,
      lockHistory: getLockHistory(),
      contactsTotal: 接触の合計,
      finalCounts: 最終の色数,
      turnNumber: getState().turnNumber,
    });
    // 画面のバッジと共有画像で**同じ文**を出す（2か所で作り直さない）。
    const 見どころの文 = 見どころ.map((h) => t("mh." + h.key, h.params));

    const modal = document.createElement("div");
    modal.id = "match-personal-result-modal";
    // 🔴【続き1024】1行ずつ出す時の刻みのタイマー。**閉じた時に必ず止める**
    //   （閉じた後に鳴ると、次のモーダルの音に混ざる）。
    const 刻みのタイマー = [];
    const rowEls = [];
    let done = false;
    const close = () => {
      if (done) return;
      done = true;
      clearTimeout(autoCloseTimer);
      for (const id of 刻みのタイマー) clearTimeout(id);
      backdrop.remove();
      modal.remove();
      resolve();
    };
    const backdrop = createBackdrop(close, { dim: true, zIndex: 10530 });

    const title = document.createElement("div");
    title.className = "match-personal-result-title";
  title.textContent = t("mpr.title");
    modal.appendChild(title);

    // 3人以上の対局だけ順位表を見せる（2人戦は勝者/敗者の2択で自明なため）。
    if (activePlayers.length >= 3) {
      const list = document.createElement("div");
      list.className = "match-personal-result-standings";
      for (const entry of ranked) {
        const row = document.createElement("div");
        row.className = "match-personal-result-row";
        if (entry.seat === selfSeat) row.classList.add("is-self");
        if (entry.seat === winnerSeat) row.classList.add("is-winner");

        const rankEl = document.createElement("div");
        rankEl.className = "match-personal-result-rank";
    rankEl.textContent = t("mpr.rankN", { n: entry.rank });
        row.appendChild(rankEl);

        const avatarEl = document.createElement("div");
        avatarEl.className = "match-personal-result-avatar";
        applyAvatarContent(avatarEl, getPlayerAvatar(entry.seat));
        row.appendChild(avatarEl);

        const nameEl = document.createElement("div");
        nameEl.className = "match-personal-result-name";
        nameEl.textContent = getPlayerName(entry.seat);
        row.appendChild(nameEl);

        // 【続き1064】ロックした色を玉で見せる（ユーザー選択の案B）。
        // 🔴 色の集合は victory.js の isColorSlotStillFilled（7色勝利の数え方そのもの）で引く。
        //   ここに写しを作らない——同じ画面の中で数が食い違う（続き1063 の実害・rules-facts.md）。
        // ⚠ 点いていない玉は「破線の輪」＝色だけに頼らずに見分けられる形にしてある。
        const chipsEl = document.createElement("div");
        chipsEl.className = "match-personal-result-chips";
        // ⚠ 数字は消さずにここへ残す（読み上げと、PC でホバーした時に読める）。
        chipsEl.title = t("mpr.lockedN", { n: entry.locked });
        chipsEl.setAttribute("aria-label", chipsEl.title);
        for (let i = 0; i < COLORS.length; i++) {
          const chip = document.createElement("span");
          const 点いている = isColorSlotStillFilled(entry.seat, i);
          chip.className = "match-personal-result-chip" + (点いている ? "" : " is-off");
          if (点いている) chip.style.setProperty("--chip-color", "var(--color-" + COLORS[i] + ")");
          chipsEl.appendChild(chip);
        }
        // ⚠ 右端にあった「n/7色」は外した。玉を足したぶん幅が足りず、**名前が切れた**
        //   （実測 PC 6px・スマホ 39px）。玉7個がその数そのものなので情報は減らない。
        row.appendChild(chipsEl);

        list.appendChild(row);
        rowEls.push(row);
      }
      modal.appendChild(list);
    }

    if (見どころの文.length) {
      const hiBlock = document.createElement("div");
      hiBlock.className = "match-personal-result-highlights";
      const hiTitle = document.createElement("div");
      hiTitle.className = "match-personal-result-self-title";
      hiTitle.textContent = t("mh.title");
      hiBlock.appendChild(hiTitle);
      for (const line of 見どころの文) {
        const row = document.createElement("div");
        row.className = "match-personal-result-highlight";
        // ⚠ 文字色は決め打ちしない（このモーダルが自分で持っている色を継承する＝教訓15）。
        row.textContent = line;
        hiBlock.appendChild(row);
      }
      modal.appendChild(hiBlock);
    }

    // 🔴 置き場所は「見どころの直後」。一番下に置くと、このモーダルは中身がはみ出して
    //    閉じる（実測: 中身 1078 / 箱 761）ので、**スクロールしないと見えない**所に沈む。
    // 【続き1063】結果を画像で共有／保存。🔴 **押した時にだけ**作る
    //   （勝ったら毎回作る形にすると、落ちる不具合（#974〜）の重さに足してしまう）。
    const shareRow = document.createElement("div");
    shareRow.className = "match-personal-result-share";
    const shareBtn = document.createElement("button");
    shareBtn.type = "button";
    shareBtn.className = "match-personal-result-share-btn";
    // スマホは OS の共有シート、PC は画像のダウンロード。canShare はファイルを渡して聞く
    // （存在するだけでは画像を共有できるとは限らないため、押した時にもう一度確かめる）。
    const 共有できる = typeof navigator !== "undefined" && typeof navigator.share === "function" && typeof navigator.canShare === "function";
    const 既定の文 = t(共有できる ? "mpr.shareBtn" : "mpr.saveBtn");
    shareBtn.textContent = 既定の文;
    let 作成中 = false;
    shareBtn.addEventListener("click", async () => {
      if (作成中) return;
      作成中 = true;
      shareBtn.disabled = true;
      shareBtn.textContent = t("mpr.shareBusy");
      let canvas = null;
      try {
        canvas = await generateVictorySummaryCanvas({
          activePlayers,
          winnerSeat,
          durationMinutes: getLocalMatchDurationMinutes(),
          highlightLines: 見どころの文,
        });
        const blob = await new Promise((ok, ng) =>
          canvas.toBlob((b) => (b ? ok(b) : ng(new Error("PNG変換に失敗"))), "image/png")
        );
        const 名 = "so7-result-" + new Date().toISOString().slice(0, 10) + ".png";
        let 共有した = false;
        if (共有できる) {
          const file = new File([blob], 名, { type: "image/png" });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: t("vsi.header") });
            共有した = true;
          }
        }
        if (!共有した) {
          // ダウンロードの道。objectURL は放っておくと画像ぶんのメモリを掴み続けるので必ず解く。
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = 名;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 10000);
        }
        shareBtn.textContent = 既定の文;
      } catch (err) {
        // 共有シートを自分で閉じた（AbortError）のは失敗ではない＝何も言わない。
        if (err && err.name === "AbortError") shareBtn.textContent = 既定の文;
        else {
          console.error("share result image failed", err);
          shareBtn.textContent = t("mpr.shareFail");
        }
      } finally {
        // 🔴 画像はファイル容量ではなく**幅×高さ×4バイト**でメモリを食う（#223）。必ず捨てる。
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        作成中 = false;
        shareBtn.disabled = false;
      }
    });
    const 名場面 = buildMomentsButton(winnerSeat, "match-personal-result-share-btn");
    if (名場面) shareRow.appendChild(名場面);
    const 勝利の動画 = buildVictoryVideoButton(winnerSeat, "match-personal-result-share-btn");
    if (勝利の動画) shareRow.appendChild(勝利の動画);
    shareRow.appendChild(shareBtn);
    modal.appendChild(shareRow);

    if (selfEntry) {
      const { contactsMade, cardsUsed } = getMatchStats(selfSeat);
      const selfBlock = document.createElement("div");
      selfBlock.className = "match-personal-result-self";
      const selfTitle = document.createElement("div");
      selfTitle.className = "match-personal-result-self-title";
    selfTitle.textContent = t("mpr.yours");
      selfBlock.appendChild(selfTitle);
      const selfStats = document.createElement("div");
      selfStats.className = "match-personal-result-self-stats";
    selfStats.textContent = t("mpr.selfStats", { locked: selfEntry.locked, hand: selfEntry.hand });
      selfBlock.appendChild(selfStats);
      const selfStats2 = document.createElement("div");
      selfStats2.className = "match-personal-result-self-stats-sub";
    selfStats2.textContent = t("mpr.selfStats2", { contacts: contactsMade, cards: cardsUsed });
      selfBlock.appendChild(selfStats2);
      modal.appendChild(selfBlock);
    }

    // MVPカード（この対戦で最も使われたカード。全体＝全座席合計、あなた＝自分の座席）。
    // ユーザー要望「対戦終了時に全体MVPカード・自分MVPカードを表示したい」。
    const overallMvp = getMostUsedCardOverall();
    const selfMvp = getMostUsedCardForSeat(selfSeat);
    if (overallMvp || selfMvp) {
      const mvpBlock = document.createElement("div");
      mvpBlock.className = "match-personal-result-mvp";
      const mvpTitle = document.createElement("div");
      mvpTitle.className = "match-personal-result-self-title";
    mvpTitle.textContent = t("mpr.mvpTitle");
      mvpBlock.appendChild(mvpTitle);
      const row = document.createElement("div");
      row.className = "match-personal-result-mvp-row";
      const makeCol = (labelText, mvp) => {
        const col = document.createElement("div");
        col.className = "match-personal-result-mvp-col";
        const lbl = document.createElement("div");
        lbl.className = "match-personal-result-mvp-label";
        lbl.textContent = labelText;
        col.appendChild(lbl);
        if (mvp) {
          const img = document.createElement("div");
          img.className = "match-personal-result-mvp-card";
          showCardFace(img, mvp.cardId, getCardImagePath(mvp.cardId));
          img.setAttribute("aria-label", getCardDefinition(mvp.cardId)?.name ?? "");
          col.appendChild(img);
          const name = document.createElement("div");
          name.className = "match-personal-result-mvp-name";
      name.textContent = t("mpr.mvpName", { name: getCardName(mvp.cardId) || getCardDefinition(mvp.cardId)?.name || mvp.cardId, n: mvp.count });
          col.appendChild(name);
        } else {
          const none = document.createElement("div");
          none.className = "match-personal-result-mvp-name";
      none.textContent = t("mpr.noUse");
          col.appendChild(none);
        }
        return col;
      };
    row.appendChild(makeCol(t("mpr.overall"), overallMvp));
    row.appendChild(makeCol(t("mpr.you"), selfMvp));
      mvpBlock.appendChild(row);
      modal.appendChild(mvpBlock);
    }

    // ターンごとのロック枚数の折れ線グラフ（どこで逆転したか等）。
    const chart = buildLockLineChart(activePlayers, winnerSeat);
    if (chart) {
      const chartBlock = document.createElement("div");
      chartBlock.className = "match-personal-result-chart";
      const chartTitle = document.createElement("div");
      chartTitle.className = "match-personal-result-self-title";
    chartTitle.textContent = t("mpr.chartTitle");
      chartBlock.appendChild(chartTitle);
      chartBlock.appendChild(chart);
      modal.appendChild(chartBlock);
    }

    modal.appendChild(createModalCloseX(close));
    document.body.appendChild(backdrop);
    document.body.appendChild(modal);

    // 🔴【続き1024】順位表を1行ずつ、上から順に出す（＋1行ごとに刻みの音）。
    //   ⚠ **出し方の向きが大事**: 動きを足すなら「見えている物を一度消す」のではなく
    //     「まだ出ていない物が出てくる」側に書く——CSS の class を**足した時だけ**
    //     アニメが走る形にしてあるので、万一ここが動かなくても**行はそのまま見える**
    //     （逆向きに書くと、転んだ時に順位表が永久に消える）。
    const 控える = 飾りを控えるか();
    rowEls.forEach((row, i) => {
      const 遅れ = i * ROW_REVEAL_STEP_MS;
      if (!控える) {
        row.style.animationDelay = `${遅れ}ms`;
        row.classList.add("is-reveal");
      }
      刻みのタイマー.push(
        setTimeout(() => {
          try {
            // 自分の行だけ明るい音。上から順に音程を下げる＝「1位から読み下げている」感じ。
            if (row.classList.contains("is-self")) playSound("victoryColorAll", { rate: 1.12, gain: 0.45 });
            else playSound("cardFlip", { rate: Math.max(0.8, 1.26 - i * 0.08), gain: 0.45 });
          } catch {
            /* 音は best-effort（ここで転んでも結果の表示は残る＝#807 の家族） */
          }
        }, 遅れ)
      );
    });

    // ユーザー要望（変更）: 対戦終了時のモーダルは自動で次へ進まない。✕/背景クリックでのみ閉じる。
    const autoCloseTimer = null;
  });
}
