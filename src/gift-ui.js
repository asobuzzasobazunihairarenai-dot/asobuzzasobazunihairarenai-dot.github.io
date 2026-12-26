// フレンドへ贈る時の「誰に贈りますか？」の窓（続き1121）。
// ユーザー要望「ショップにギフト価格を追加したい！フレンドに贈る場合は半額になるとか！」
//   → ユーザー判断「**二割引き**」「**歯止めはなし**」「**送れるのは全て**」。
//
// 🔴 値段も相手もサーバーが検める（so7_gift_item）。ここに出す金額は src/gift-price.js の
//   写しでしかない（画面の表示用）。
// ⚠ 出すのは**成立したフレンドだけ**（申請中には贈れない＝サーバーも弾く）。
// ⚠ 相手がもう持っている品は、押せない形で「持っています」と出す
//   ——押せるのに必ず失敗するボタンを作らない（#729 の家族）。

import { t } from "./ui-text.js";
import { ギフト価格 } from "./gift-price.js";
import { fetchFriends, giftItem, giftPacks, fetchFriendsOwning, getCachedUser } from "./online.js";
import { createModalCloseX, createBackdrop, setTextWithCoin } from "./ui-helpers.js";

import { playSound } from "./sound.js";

function 音(name, opts) {
  try {
    playSound(name, opts);
  } catch {
    /* 音は best-effort */
  }
}

// サーバーが投げてくる合言葉を、遊ぶ人の言葉にする。
function 失敗の文(err) {
  const msg = (err && (err.message || err.error_description)) || String(err || "");
  if (msg.includes("not_friends")) return t("gift.err.notFriends");
  if (msg.includes("already_owned")) return t("gift.err.alreadyOwned");
  if (msg.includes("insufficient_balance")) return t("gift.err.insufficient");
  if (msg.includes("cannot_gift_self")) return t("gift.err.self");
  return t("gift.err.unknown", { msg });
}

/**
 * 贈る相手を選ぶ窓を開く。
 * @param {object} 品 - { itemKey, label, cost } もしくは { pack: true, qty, cost }
 * @param {object} opts - { onSent } 贈れた後に呼ぶ（棚や残高の描き直し用）
 */
export function openGiftPicker(品, opts = {}) {
  if (document.getElementById("gift-picker-modal")) return;
  if (!getCachedUser()) {
    if (typeof opts.onStatus === "function") opts.onStatus(t("gift.loginNeeded"), true);
    return;
  }
  const 定価 = Number(品.cost) || 0;
  const 贈る値段 = ギフト価格(定価);

  const backdrop = createBackdrop(() => close(), { dim: true, zIndex: 10800 });
  const modal = document.createElement("div");
  modal.id = "gift-picker-modal";
  modal.appendChild(createModalCloseX(() => close()));

  const 題 = document.createElement("div");
  題.className = "gift-picker-title";
  題.textContent = t("gift.pickTitle");
  modal.appendChild(題);

  const 何を = document.createElement("div");
  何を.className = "gift-picker-item";
  何を.textContent = t("gift.pickFor", { item: 品.label || "" });
  modal.appendChild(何を);

  const 値段の行 = document.createElement("div");
  値段の行.className = "gift-picker-price";
  setTextWithCoin(値段の行, "{icon} " + 贈る値段); // 数字だけだと値段と読めない（#1055 と同じ）
  modal.appendChild(値段の行);

  const 但し書き = document.createElement("div");
  但し書き.className = "gift-picker-note";
  但し書き.textContent = t("gift.discountNote");
  modal.appendChild(但し書き);

  if (定価 > 贈る値段) {
    const 定価の行 = document.createElement("div");
    定価の行.className = "gift-picker-was";
    定価の行.textContent = t("gift.priceWas", { n: 定価 });
    modal.appendChild(定価の行);
  }

  const 一覧 = document.createElement("div");
  一覧.className = "gift-picker-list";
  modal.appendChild(一覧);

  const 状態 = document.createElement("div");
  状態.className = "gift-picker-status";
  modal.appendChild(状態);

  function close() {
    modal.remove();
    backdrop.remove();
  }
  function 伝える(文, 悪い) {
    状態.textContent = 文;
    状態.classList.toggle("is-bad", !!悪い);
  }

  document.body.appendChild(backdrop);
  document.body.appendChild(modal);

  void (async () => {
    伝える("…");
    let friends = [];
    try {
      friends = (await fetchFriends()).filter((f) => f.status === "accepted");
    } catch (err) {
      伝える(失敗の文(err), true);
      return;
    }
    伝える("");
    if (!friends.length) {
      伝える(t("gift.noFriends"));
      return;
    }
    // 相手がもう持っているかを調べる（持っている人には押せない形で出す）。
    // ⚠ 取れなくても窓は出す（押した時にサーバーが弾くので、二重の守りになっている）。
    let 持ち主 = new Set();
    if (!品.pack) {
      try {
        持ち主 = await fetchFriendsOwning(品.itemKey);
      } catch {
        持ち主 = new Set();
      }
    }
    for (const f of friends) {
      const 行 = document.createElement("div");
      行.className = "gift-picker-row";
      const 名 = document.createElement("span");
      名.className = "gift-picker-name";
      名.textContent = f.name || "";
      行.appendChild(名);

      if (持ち主.has(f.userId)) {
        const 済 = document.createElement("span");
        済.className = "gift-picker-owned";
        済.textContent = t("gift.ownedByFriend");
        行.appendChild(済);
      } else {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "gift-picker-send";
        btn.textContent = t("gift.button");
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          伝える(t("gift.sending"));
          try {
            if (品.pack) await giftPacks(f.userId, 品.qty || 1);
            else await giftItem(品.itemKey, f.userId);
            音("cardPlace", { rate: 1.15 });
            setTimeout(() => 音("victoryColor", { rate: 1.2, gain: 0.9 }), 150);
            伝える(t("gift.sent", { name: f.name || "" }));
            if (typeof opts.onSent === "function") await opts.onSent();
            setTimeout(() => close(), 1200);
          } catch (err) {
            btn.disabled = false;
            伝える(失敗の文(err), true);
          }
        });
        行.appendChild(btn);
      }
      一覧.appendChild(行);
    }
  })();
}
