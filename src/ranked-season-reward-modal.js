// シーズン終了報酬モーダル（docs/ranked-spec.md「シーズン終了時のランク報酬」）。
// 新シーズンに初めてログイン/ランクに触れた時、前シーズンの到達ランク（ピーク）に応じた
// 通貨が既に付与されている。この画面はそれを「先月の報酬」として1回だけ見せる祝賀モーダル。
// 通貨自体はサーバー側（so7_ranked_apply_delta のシーズン切替）で付与済みなので、この画面は
// 表示に徹し、閉じたら呼び出し側が so7_ranked_claim_reward で未受取記録をクリアする。
//
// 🔴【続き1019】**コインが降る＋数え上げ＋音**（ユーザー要望 2026-12-06「演出強化」→
//   選択は「もらう・上がるをそろえる」）。放射の光とバッジは元から在ったが、
//   **音が1つも鳴らず、金額も最初から出ているだけ**だった。⇒ ①題が出る音 →
//   ②一拍おいてコインが降り、金額が0から数え上がる（音も1つ）。
//   ⚠ 部品は reward-flair.js（5か所で同じ物を使う＝#477 の家族を作らない）。
//   ⚠ **新しい音源は足していない**（勝利演出のものを流用。私は音を聴けないので、
//     合わなければ名前の差し替えだけで直る）。
//   ⚠ 閉じたら必ずタイマーを止める（閉じた後に動く物を作らない）。

import { createBackdrop, CURRENCY_ICON } from "./ui-helpers.js";
import { rainCoins, countUpNumber } from "./reward-flair.js";
import { playSound } from "./sound.js";
import { buildRankBadgeImage, rankName } from "./rank-badge.js";
import { isContinuousGlowDisabled } from "./motion-prefs.js";
import { t } from "./ui-text.js"; // UI英語化フェーズ13

// { season:"2026-07", rank:0..6, amount:int }。閉じたら resolve する Promise を返す
// （呼び出し側が await して、その後 claimSeasonReward() を呼ぶ）。
export function showSeasonRewardModal({ season, rank, amount }) {
  return new Promise((resolve) => {
    let backdrop = null;
    let modal = null;
    const timers = [];
    let 数えを止める = null;
    const close = () => {
      for (const id of timers) clearTimeout(id);
      timers.length = 0;
      数えを止める?.();
      数えを止める = null;
      backdrop?.remove();
      modal?.remove();
      resolve();
    };
    backdrop = createBackdrop(close, { dim: true, zIndex: 20100 });
    backdrop.classList.add("so7-stage-backdrop"); // 【続き1162】枠の無い見せ場。まわりを暗くして主役を浮かべる
    document.body.appendChild(backdrop);

    modal = document.createElement("div");
    modal.id = "season-reward-modal";
    if (!isContinuousGlowDisabled()) modal.classList.add("is-celebrating");

    const title = document.createElement("div");
    title.className = "season-reward-title";
  title.textContent = t("rsr.title");
    modal.appendChild(title);

    const sub = document.createElement("div");
    sub.className = "season-reward-sub";
  sub.textContent = season ? t("rsr.subWith", { season }) : t("rsr.sub");
    modal.appendChild(sub);

    // 背後に回る金色の放射バースト（祝賀感）。reduce-glow時は静止。
    const burst = document.createElement("div");
    burst.className = "season-reward-burst";
    const badgeWrap = document.createElement("div");
    badgeWrap.className = "season-reward-badge";
    badgeWrap.appendChild(burst);
    badgeWrap.appendChild(buildRankBadgeImage(rank, { effects: true, size: "10rem" }));
    modal.appendChild(badgeWrap);

    const rname = document.createElement("div");
    rname.className = "season-reward-rankname";
    rname.textContent = rankName(rank);
    modal.appendChild(rname);

    const reward = document.createElement("div");
    reward.className = "season-reward-amount";
    const coin = document.createElement("img");
    coin.className = "season-reward-coin";
    coin.src = CURRENCY_ICON; // 【続き871】パスを直書きしない
  coin.alt = t("rsr.coinAlt");
    reward.appendChild(coin);
    const amt = document.createElement("span");
    amt.className = "season-reward-amount-num";
    // ⚠ 0から数え上げる（下の演出）。数えない時は reward-flair.js が即座に正しい数を書く。
    amt.textContent = "+0";
    reward.appendChild(amt);
    modal.appendChild(reward);

    const note = document.createElement("div");
    note.className = "season-reward-note";
  note.textContent = t("rsr.note");
    modal.appendChild(note);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "season-reward-claim";
  btn.textContent = t("rsr.claim");
    btn.addEventListener("click", close);
    modal.appendChild(btn);

    document.body.appendChild(modal);

    // ── 演出（題が出る → 一拍おいてコインが降り、金額が数え上がる）────────────
    //   🔴 2つの音を同時に鳴らさない（重なると潰れる）ので、間を置く。
    playSound("victoryTitle");
    timers.push(
      setTimeout(() => {
        if (!modal?.isConnected) return;
        playSound("victoryColor");
        rainCoins(backdrop, { count: 36 }); // 月に1度の報酬なので多め。枠が無いので画面いっぱいに降らせる
        数えを止める = countUpNumber({
          to: amount ?? 0,
          render: (n) => (amt.textContent = `+${n}`),
          onLanded: () => amt.classList.add("reward-flair-landed"),
        });
      }, 520)
    );
  });
}
