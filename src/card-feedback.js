// カードの感想：**その対局に出たクラファン限定カード**について、終わったあとに一言もらう。
//
// 🔴【続き942・2026-12-02】ユーザー案「リメイク＋クラファン限定山札を積極的にプレイして
//   感想をもらう仕組みをつくりませんか？**ゲーム終了時に任意のカードに感想をもらう**みたいな！」
//
// 決めたこと（作る前に数えた）:
//   ・感想を貯める所は **不具合報告の道に相乗り**（ユーザー判断）。新しい表も SQL も要らず、
//     こちらが読む道も既にある。先頭に印を付けて探せるようにする
//     （続き757 の「[動作確認]」と同じ形）。
//   ・🔴 **候補はその対局に出た札だけ。** クラファン限定は10種あるが、全部並べると選べないし、
//     遊んでいない札の感想は薄い。**実際に表になった／手札に来た／捨て場に行った札**だけ出す。
//   ・🔴 **毎回は聞かない（1日1回）。** 毎回だと必ず閉じられるようになる。
//   ・お礼にセヴル（1日1回・金額はサーバーが持つ＝続き924 の決まり）。
//
// ⚠ ここは**何を聞くかを決めるだけ**の葉。画面（終了パネル）と送信（online.js）は別。
//   判断を1か所に置くのは、終了パネルが**2つある**ため（CPU戦・オンライン）。
//   2か所に書くと必ず片方が古くなる（このプロジェクトで何度も踏んだ形）。

// ⚠ この2つは **import を1つも持たない**（確かめた）ので、ここが葉のままでいられる。
import { CF_NORMAL_CARDS } from "./cards-data-cf.js";
import { NEW_NORMAL_CARDS } from "./cards-data-new.js";

// 1日1回の記録。⚠ 端末ごと（同期しない）——お礼の二重取りはサーバーが止めるので、
//   ここは「うるさくしない」ためだけの覚え書き。
const KEY = "so7-card-feedback-asked";

/** その対局で**実際に目に入った**クラファン限定カードの id。 */
export function クラファン限定の出た札(state, 限定の名簿) {
  const 限定 = new Set(限定の名簿);
  const 出た = new Set();
  try {
    for (const t of state?.tokens ?? []) {
      if (t.kind !== "card" || !限定.has(t.cardId)) continue;
      const z = t.location?.zone;
      // 🔴 「目に入った」の中身: 表向きになった／手札・ロック・公開に在る。
      //   ⚠ 裏向きのまま盤に在る札は**誰も中身を知らない**ので聞かない
      //     （聞くと、その札が入っていたことを教えてしまう＝#893 の家族）。
      if (t.faceUp || z === "hand" || z === "lock" || z === "publicDraw") 出た.add(t.cardId);
    }
    // 捨て場はトークンが消えて id だけ残る（続き799）。あれは全員に見えているので数える。
    for (const id of state?.piles?.discard ?? []) if (限定.has(id)) 出た.add(id);
  } catch (err) {
    /* 読めなくても対局は終わらせる */
  }
  return [...出た];
}

/** いま聞いてよいか（1日1回）。 */
export function 今日もう聞いたか(いま = Date.now()) {
  try {
    return localStorage.getItem(KEY) === 日付(いま);
  } catch (err) {
    return false; // localStorage が使えない端末では、毎回聞く方がまし（聞けないより）
  }
}

export function 聞いたことにする(いま = Date.now()) {
  try {
    localStorage.setItem(KEY, 日付(いま));
  } catch (err) {
    /* 覚えられなくても進む */
  }
}

// ⚠ サーバーの1日1回は **UTC**（supabase_setup_so7.sql）。こちらも UTC にそろえる
//   ——別の切り方にすると「画面では聞かれないのにお礼だけもらえる日」ができる。
function 日付(いま) {
  return new Date(いま).toISOString().slice(0, 10);
}

/** 感想の強さの3択。⚠ 値は**送る文に出る語**なので、増やす時は文も一緒に見ること。 */
export const 強さの選択肢 = [
  { 値: "strong", 鍵: "cardFeedback.tooStrong" },
  { 値: "ok", 鍵: "cardFeedback.justRight" },
  { 値: "weak", 鍵: "cardFeedback.tooWeak" },
];

/** 送る文。🔴 先頭の印で私が探せるようにする（続き757 と同じ）。 */
export function 感想の文({ cardId, 名前, 強さ, 一言, セット, 版 }) {
  const 改行 = String.fromCharCode(10);
  const 行 = [];
  行.push("[カード感想] " + (名前 || cardId) + "（" + cardId + "）");
  行.push("強さ: " + (強さ || "（えらんでいません）"));
  if (一言) 行.push("ひとこと: " + 一言);
  行.push("山札: " + (セット || "?") + " / v" + (版 || "?"));
  return 行.join(改行);
}

/** 🔴【#1020・続き1072】**何枚ぶんでも1通にまとめた文。**
 *  報告「カード名の隣にそれぞれ強い弱いとかのボタンがあるといいです！カード画像も！」
 *  ⇒ 画面が「1枚えらぶ→強さ」から「**出た札ぜんぶに、その場で強さ**」へ変わったので、
 *    送る文も複数枚を書けるようにする。
 *  ⚠ 先頭の印（[カード感想]）は**変えない**——続き942 からの記録をまとめて探せなくなる。
 *  ⚠ 1枚だけ付けた時も同じ形で書く（読む側で形が2つに分かれない）。
 */
export function 感想の文まとめ({ 行, 一言, セット, 版 }) {
  const 改行 = String.fromCharCode(10);
  const 出 = [];
  const 札 = (行 ?? []).filter((x) => x && x.強さ);
  出.push("[カード感想] " + (札.length > 0 ? 札.length + "件" : "ひとことのみ"));
  for (const x of 札) 出.push("・" + (x.名前 || x.cardId) + "（" + x.cardId + "）: " + x.強さ);
  if (一言) 出.push("ひとこと: " + 一言);
  出.push("山札: " + (セット || "?") + " / v" + (版 || "?"));
  return 出.join(改行);
}

/** クラファン限定の名簿（志炎者7種＋新しい無色3種）。 */
export function クラファン限定の名簿() {
  const ids = [];
  for (const 表 of [CF_NORMAL_CARDS, NEW_NORMAL_CARDS]) {
    for (const c of 表 ?? []) if (c?.id) ids.push(c.id);
  }
  return ids;
}
