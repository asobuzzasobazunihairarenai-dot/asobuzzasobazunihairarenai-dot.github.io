// ユーザー要望（続き87）「勝利時にお金を獲得した演出モーダルが欲しい」への対応。
// currency-display.jsのshowCurrencyAwardEffect()（通貨アイコンが一瞬光る程度の
// 控えめな演出）とは別に、勝利エピローグ（勝利モーダルの後）でしっかり見せる
// 専用モーダルを新設した。victory.jsのcheckForVictory()から、awardMatchCurrency()が
// 返した「このクライアントが実際に受け取った額」が1以上の時だけ呼ばれる
// （0の場合＝他クライアントが先に付与済み、は今まで通り何も出さない）。
//
// 🔴【続き1019】**コインが降る＋数え上げ＋音**（ユーザー要望 2026-12-06「演出強化」→
//   選択は「もらう・上がるをそろえる」）。それまでここは**コインの絵と `+20` の文字だけ、
//   音は1つも鳴らなかった**。#953 でログインボーナスだけが豪華になり、**毎回の対戦で
//   もらうこちらが置いていかれていた**。部品は reward-flair.js（5か所で同じ物を使う）。
//   ⚠ 🔴 **ログインボーナスと違って「押して開ける」にはしない。** あれは1日1回の贈り物
//     なので儀式が似合うが、こちらは**対戦が終わるたび**に出る。押す手を1つ足すと
//     「まどろっこしい」になる（#608 の実害＝対戦の流れに手数を足さない）。
//     ⇒ 開いた瞬間に勝手に始まり、閉じ方は今までどおり（背景クリック）。
//   ⚠ 金額は**数え上げの最後に必ず正しい数で止まる**（reward-flair.js が面倒を見る）。
//   ⚠ 「動きを控える」設定では飾りを出さず、金額だけ即座に出す。

import { createBackdrop, CURRENCY_ICON } from "./ui-helpers.js";
import { t } from "./ui-text.js"; // UI英語化フェーズ13
import { rainCoins, countUpNumber } from "./reward-flair.js";
import { playSound } from "./sound.js";

const AUTO_CLOSE_MS = 3200;

// 戻り値のPromiseは、モーダルが閉じた（自動 or 手動どちらでも）タイミングでresolveする。
// victory.js側でランキング演出・戦績パネルへの引き継ぎの順番を制御するために使う。
export function showCurrencyAwardModal(amount) {
  return new Promise((resolve) => {
    const modal = document.createElement("div");
    modal.id = "currency-award-modal";
    let done = false;
    // ⚠ 数え上げの途中で閉じられてもタイマーを残さない（閉じた後に動く物を作らない）。
    let 数えを止める = null;
    const close = () => {
      if (done) return;
      done = true;
      clearTimeout(autoCloseTimer);
      数えを止める?.();
      数えを止める = null;
      backdrop.remove();
      modal.remove();
      resolve();
    };
    const backdrop = createBackdrop(close, { dim: true, zIndex: 10520 });

    // 🔴【#844・続き871】絵文字ではなく本物のセヴルアイコン（総点検）。
    const coin = document.createElement("img");
    coin.className = "currency-award-modal-coin";
    coin.src = CURRENCY_ICON;
    coin.alt = "";
    modal.appendChild(coin);

    const title = document.createElement("div");
    title.className = "currency-award-modal-title";
    title.textContent = t("cam.title");
    modal.appendChild(title);

    const amountEl = document.createElement("div");
    amountEl.className = "currency-award-modal-amount";
    amountEl.textContent = "+0";
    modal.appendChild(amountEl);

    document.body.appendChild(backdrop);
    document.body.appendChild(modal);

    // 🔴 音。⚠ **専用の音源は無い**ので、勝利の段の1本目（短い確認音）を流用している
    //   ＝ログインボーナス（#953）と同じ音。私は音を聴けないので、合わなければ
    //   ここの名前を差し替えてほしい。
    playSound("victoryColor");
    // コインが降る。⚠ 要素は**この箱の中だけ**（画面いっぱいに降らせると、後ろの
    //   盤面のタップ判定に被る＝教訓3 の家族）。
    rainCoins(modal);
    // 金額の数え上げ（0 → もらえた額）。
    数えを止める = countUpNumber({
      to: amount,
      render: (n) => (amountEl.textContent = `+${n}`),
      onLanded: () => amountEl.classList.add("reward-flair-landed"),
    });

    // ユーザー要望（変更）: 対戦終了時のモーダルは自動で次へ進まない。✕/背景クリックでのみ閉じる。
    const autoCloseTimer = null;
  });
}
