// 🔴【続き1019】「もらう・上がる」の場面で使い回す演出の部品。
//
// ■ なぜ在るか（ユーザー要望 2026-12-06「演出強化をしたいと思います。何か案はある？」）
//   数えてみると、**対局中**は札を置く音・引く音・到達効果・手番・ゲート侵攻…と音が揃い、
//   **勝利演出**は1149行＋音6種なのに、**対局が終わった後の「もらう・上がる」場面は
//   5つとも静止画で無音**だった（セヴル獲得53行／昇段63行／ランク戦の結果157行／
//   シーズン報酬82行／パック開封611行）。#953 でログインボーナスだけが
//   「押して開ける・コインが降る・数え上げ・音」になり、**同じ嬉しさの場面が置いて
//   いかれていた**＝#953 とまったく同じ家族。⇒ ユーザー選択は「もらう・上がるをそろえる」。
//   同じ物を5か所に書くと必ず食い違う（#477 の家族）ので、**部品はここに1つだけ**置く。
//
// 🔴 きまり（どれも実害から来ている）
//  ・**canvas は使わない**（全画面の canvas は1枚で約23MB ＝#441・#607 で実機が落ちている）。
//  ・**新しい絵も音源も1枚も足さない。** 降るコインは既にある通貨アイコン1枚の使い回し
//    （**同じ src ＝展開は1回ぶん**。#223 の家族を作らない）。音は既に在る物を鳴らし分ける
//    （`playSound` は `rate` で音程を変えられるので、音源1つで段を作れる＝続き637 の作法）。
//  ・降らせるのは**渡された箱の中だけ**（画面いっぱいに降らせると、後ろのタップ判定に
//    被る＝教訓3 の家族）。
//  ・大きさは **em** で書く（箱の font-size に乗る）＝続き1002 の「ステージの縮みの
//    打ち消し」がそのまま効く（`--stage-scale` でこのアプリは body ごと縮む）。
//  ・**文字色は決め打ちしない**（教訓15。明暗2テーマある）。色は呼ぶ側の既存の規則に任せる。
//  ・**例外を投げない。** ここで転ぶと、お金や段位の知らせ**そのもの**が出なくなる
//    （#807・続き823 の「演出で鎖が止まる」と同じ形）。
//  ・「動きを控える」時は**飾りを出さず、結果だけ即座に見せる**（OS の設定と、
//    ⚙オプションの「到達・ロック演出を減らす」の両方を見る）。
import { CURRENCY_ICON } from "./ui-helpers.js";
import { isArrivalEffectDisabled } from "./motion-prefs.js";

// 一時的な演出を控えるか。⚠ OS の指定（prefers-reduced-motion）と、重い端末向けの
//   ⚙設定（到達・ロック演出＝一時的な演出）の**両方**を見る。
export function 飾りを控えるか() {
  try {
    if (isArrivalEffectDisabled()) return true;
  } catch {
    /* 設定が読めなくても演出は出す */
  }
  try {
    return !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  } catch {
    return false;
  }
}

// ── 押して開ける所（大きなコイン）─────────────────────────────────────────
//   開ける前は中身（金額）を見せない＝**開ける楽しみを残す**。
//   ⚠ 蓋そのものは開けた後も**消さずに畳む**（消すと箱の高さが跳ねて、押した指の下で
//     ボタンが動く＝#953 で踏んだ）。畳むのは呼ぶ側（is-open を付けてから display:none）。
export function createRewardLid(labelText) {
  const 蓋 = document.createElement("button");
  蓋.className = "reward-flair-lid";
  蓋.type = "button";
  const コイン = document.createElement("img");
  コイン.className = "reward-flair-lid-coin";
  コイン.src = CURRENCY_ICON;
  コイン.alt = "";
  const 文 = document.createElement("span");
  文.className = "reward-flair-lid-text";
  文.textContent = labelText ?? "";
  蓋.appendChild(コイン);
  蓋.appendChild(文);
  return 蓋;
}

// 蓋を畳む（開けた時に呼ぶ）。⚠ 高さを跳ねさせないため、弾ける動きの後で消す。
export function closeRewardLid(蓋) {
  if (!蓋) return;
  try {
    蓋.classList.add("is-open");
    setTimeout(() => {
      if (蓋.isConnected) 蓋.style.display = "none";
    }, 420);
  } catch {
    /* 畳めなくても中身は出ている */
  }
}

// ── コインが降る ────────────────────────────────────────────────────────
//   host は **position 済みの箱**（モーダル本体）。その中だけに降る。
export function rainCoins(host, { count = 14, lifeMs = 2400 } = {}) {
  if (!host) return;
  if (飾りを控えるか()) return;
  try {
    const 雨 = document.createElement("div");
    雨.className = "reward-flair-rain";
    雨.setAttribute("aria-hidden", "true");
    for (let i = 0; i < count; i++) {
      const c = document.createElement("img");
      c.src = CURRENCY_ICON; // 同じ src ＝展開は1回ぶん
      c.alt = "";
      c.style.left = Math.random() * 100 + "%";
      c.style.animationDelay = Math.random() * 0.5 + "s";
      c.style.animationDuration = 1.1 + Math.random() * 0.9 + "s";
      c.style.setProperty("--drift", (Math.random() * 2 - 1) * 60 + "px");
      c.style.setProperty("--rot", Math.random() * 720 - 360 + "deg");
      雨.appendChild(c);
    }
    host.appendChild(雨);
    setTimeout(() => 雨.remove(), lifeMs);
  } catch {
    /* 降らなくても金額は出ている */
  }
}

// ── 数字が0から数え上がる ───────────────────────────────────────────────
//   render(いまの数) を呼ぶだけ（文の組み立ては呼ぶ側に任せる＝言語も単位も触らない）。
//   戻り値は止める関数。⚠ **閉じた時に必ず止める**（閉じた後に動く物を作らない）。
//   ⚠ どんな歩幅でも**最後は必ず正しい数で止める**（小さい額で飛ばさない）。
//   🔴【#993・続き1028】`from` を足した（既定 0 ＝今までの呼び方は1ミリも変わらない）。
//     残高のように「3311 から 3341 へ」数えたい所が出てきたため。0 から数え直すと
//     **所持金が一瞬 0 になる**ので、あちらでは必ず `from` を渡す。
export function countUpNumber({ from = 0, to, render, onLanded, steps = 12, intervalMs = 55 } = {}) {
  const 開始 = Number(from) || 0;
  const 的 = Number(to) || 0;
  const 出す = (n) => {
    try {
      render?.(n);
    } catch {
      /* 描けなくても数えは続ける */
    }
  };
  const 着地 = () => {
    try {
      onLanded?.();
    } catch {
      /* 着地の合図で転ばない */
    }
  };
  // 控える時・0以下の時は数えない（結果だけ出す）。
  if (的 <= 開始 || 飾りを控えるか()) {
    出す(的);
    着地();
    return () => {};
  }
  出す(開始);
  const 歩 = Math.max(1, Math.ceil((的 - 開始) / Math.max(1, steps)));
  let 今 = 開始;
  let id = setInterval(() => {
    今 = Math.min(的, 今 + 歩);
    出す(今);
    if (今 >= 的) {
      clearInterval(id);
      id = null;
      着地();
    }
  }, intervalMs);
  return () => {
    if (id) clearInterval(id);
    id = null;
  };
}

// ── 背後に回る放射の光（昇段・報酬の「おめでとう」の地）────────────────────
//   ⚠ 既に同じ物を持っている画面（ランク戦の結果・シーズン報酬）はそのまま使う。
//     ここは**持っていなかった画面**（昇段）のために足した共通の地。
export function addBurst(host) {
  if (!host) return null;
  if (飾りを控えるか()) return null;
  try {
    const b = document.createElement("div");
    b.className = "reward-flair-burst";
    b.setAttribute("aria-hidden", "true");
    host.appendChild(b);
    return b;
  } catch {
    return null;
  }
}
