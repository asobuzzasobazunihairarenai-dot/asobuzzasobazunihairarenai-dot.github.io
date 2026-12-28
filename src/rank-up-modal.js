// ユーザー要望「勝利時ランクアップした場合に何かモーダル出したい」への対応。
// post-game-panel.js（勝者が戦績システムへコメントを登録するタイミング）から、
// この対戦が承認されればランク（stats-profile.jsのgetTierInfo、対戦数に応じた
// 色付きリング）が上がるかどうかを判定して呼ばれる。
//
// ハマりどころ（設計判断）: 実際の対戦記録(matches行)は管理者の承認待ち(pending)の
// 状態で登録されるため、承認されるまでは戦績システム側のmatchesCountは実際には
// 増えない。しかし「勝った瞬間に気持ちよく祝いたい」という趣旨からすると、承認を
// 待ってから（数分〜数日後、プレイヤーはもう見ていない可能性が高い）通知しても
// 意味が薄い。そのため、呼び出し元（post-game-panel.js）は「この対戦が承認された
// 場合の見込みのランク」を対戦前の対戦数+1として楽観的に計算し、実際にティアが
// 変わる場合だけこのモーダルを呼ぶ。
//
// 🔴【続き1019】**上がる瞬間を作った**（ユーザー要望 2026-12-06「演出強化」→ 選択は
//   「もらう・上がるをそろえる」）。それまでここは**バッジ → 矢印 → 大きいバッジが
//   いきなり並ぶだけ・音は1つも鳴らない**63行だった（ランク戦の結果・シーズン報酬には
//   放射の光が在るのに、こちらには無かった）。⇒ ①背後に金の放射 ②溜めてから新しい
//   バッジが弾けて出る ③古いバッジは薄れる ④音を2段（溜め → 決め）。
//   ⚠ **新しい音源は足していない**（勝利演出の「集まる」と「弾ける」を流用。私は音を
//     聴けないので、合わなければ名前の差し替えだけで直る）。
//   ⚠ 「動きを控える」時は**溜めずに最初から並べる**（待たされるだけになるので）。
//   ⚠ 閉じたら必ずタイマーを止める（閉じた後に動く物を作らない）。

import { createModalCloseX, createBackdrop } from "./ui-helpers.js";
import { t } from "./ui-text.js"; // UI英語化フェーズ13
import { addBurst, 飾りを控えるか } from "./reward-flair.js";
import { playSound, playSceneSound } from "./sound.js";

// 溜め（モーダルが出てから新しいバッジが弾けるまで）。ランク戦の結果の
// GEM_START_DELAY（500ms）と同じ間合いにそろえてある。
const ARRIVE_DELAY_MS = 520;

function buildBadge(tier, { large } = {}) {
  const badge = document.createElement("div");
  badge.className = `rank-up-modal-badge${large ? " is-large" : ""}${tier.type === "rainbow" ? " is-rainbow" : ""}`;
  if (tier.type !== "rainbow") {
    badge.style.setProperty("--rank-up-badge-color", tier.color);
  }
  return badge;
}

export function showRankUpModal({ fromTier, toTier }) {
  const modal = document.createElement("div");
  modal.id = "rank-up-modal";
  const timers = [];
  const close = () => {
    for (const id of timers) clearTimeout(id);
    timers.length = 0;
    backdrop.remove();
    modal.remove();
  };
  const backdrop = createBackdrop(close, { dim: true, zIndex: 10700 });

  const closeX = createModalCloseX(close);
  closeX.classList.add("rank-up-modal-close");
  modal.appendChild(closeX);

  // 背後に回る金の放射（reduce-glow 設定では止まる／動きを控える時は出さない）。
  addBurst(modal);

  const title = document.createElement("div");
  title.className = "rank-up-modal-title";
  title.textContent = t("rum.title");
  modal.appendChild(title);

  const row = document.createElement("div");
  row.className = "rank-up-modal-row";
  const 旧 = buildBadge(fromTier);
  row.appendChild(旧);

  const arrow = document.createElement("div");
  arrow.className = "rank-up-modal-arrow";
  arrow.textContent = "→";
  row.appendChild(arrow);

  const 新 = buildBadge(toTier, { large: true });
  row.appendChild(新);
  modal.appendChild(row);

  const subtitle = document.createElement("div");
  subtitle.className = "rank-up-modal-subtitle";
  subtitle.textContent = t("rum.subtitle", { from: fromTier.label, to: toTier.label });
  modal.appendChild(subtitle);

  document.body.appendChild(backdrop);
  document.body.appendChild(modal);

  // ── 上がる瞬間 ──────────────────────────────────────────────────────────
  if (飾りを控えるか()) {
    // 控える時は溜めない（待たされるだけ）。決めの音だけ1つ鳴らす。
    playSound("victoryBurst");
    return;
  }
  // ① 溜め（「集まる」音）。新しいバッジはまだ出さない。
  新.style.opacity = "0";
  playSceneSound("gatherIn", { delayMs: ARRIVE_DELAY_MS });
  // ② 弾けて出る（「弾ける」音）。同時に古いバッジが薄れる。
  timers.push(
    setTimeout(() => {
      if (!modal.isConnected) return;
      新.style.opacity = "";
      新.classList.add("is-arrive");
      旧.classList.add("is-leaving");
      playSound("victoryBurst");
    }, ARRIVE_DELAY_MS)
  );
}
