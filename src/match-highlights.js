// 【演出強化⑤・続き1063】対局後の「この対局の見どころ」。ユーザーが選んだ演出強化の最後の1つ
// （「対局後のハイライト・共有画像」）。match-personal-result-modal.js（対戦終了時の個人結果）と
// 共有画像（victory-summary-image.js）の両方が、ここが返した同じ並びを出す。
//
// 🔴 **新しい記録は1つも取っていない。** 見どころは全部、既に在る物から数えて出す
//    （match-stats-tracker.js のロック枚数の履歴・接触回数、state の通算ターン数）。
//    対局中に新しい計器を増やすと、落ちる不具合（#974〜）の重さに足してしまうため。
//
// 🔴 **ここは葉（leaf）**——DOM も i18n も state も触らない純粋な関数にしてある。
//    文（日本語・英語）は呼ぶ側が t() で作る。そうしておくと、同じ見どころを
//    「画面のバッジ」と「共有画像の文字」の2か所で**同じ順番・同じ中身**で出せる
//    （写しを作ると必ず食い違う＝#477 の家族）。
//
// ⚠ 言葉は**測ったことだけ**を言う。「独走」のように解釈の入る言い方はしない——
//    数えているのは「一度も追い抜かれなかったか」なので、文もそう書く（続き1059 の戒め）。

// 1つの見どころ: { key, params }。key は呼ぶ側の t("mh.<key>") に対応する。
// 返すのは最大 MAX_HIGHLIGHTS 件（多いと「見どころ」ではなくなる）。
const MAX_HIGHLIGHTS = 3;

// 接戦と見なす色数の差（1位と2位）。7色勝利なので勝者は7、2位が6なら差1。
const CLOSE_FINISH_DIFF = 1;

export function buildMatchHighlights({
  activePlayers = [],
  winnerSeat = null,
  lockHistory = [],
  contactsTotal = 0,
  finalCounts = {},
  turnNumber = null,
} = {}) {
  const out = [];
  const 他の席 = activePlayers.filter((s) => s !== winnerSeat);

  // ① 逆転か、一度も追い抜かれなかったか。
  //    🔴 判定は「**他の誰かが勝者より厳密に多かった**最後のターン」。同数は追い抜きではない
  //       （序盤は全員0なので、同数を含めると毎回「逆転」になってしまう）。
  if (winnerSeat && 他の席.length > 0 && lockHistory.length >= 2) {
    let 追い抜かれた最後のターン = null;
    for (const snap of lockHistory) {
      const 勝者の数 = snap.counts?.[winnerSeat] ?? 0;
      let 他の最大 = 0;
      for (const seat of 他の席) 他の最大 = Math.max(他の最大, snap.counts?.[seat] ?? 0);
      if (他の最大 > 勝者の数) 追い抜かれた最後のターン = snap.turn;
    }
    if (追い抜かれた最後のターン != null) out.push({ key: "comeback", params: { turn: 追い抜かれた最後のターン } });
    else out.push({ key: "neverPassed", params: {} });
  }

  // ② 2位との差（接戦）。1位＝勝者の色数、2位＝勝者以外の最大。
  if (winnerSeat && 他の席.length > 0) {
    const 勝者の色数 = finalCounts[winnerSeat] ?? 0;
    let 二位の色数 = 0;
    for (const seat of 他の席) 二位の色数 = Math.max(二位の色数, finalCounts[seat] ?? 0);
    const 差 = 勝者の色数 - 二位の色数;
    //    ⚠ 差0（同じ色数）と差1は言い方が違うので、**ここで key を分ける**（呼ぶ側に
    //       「0なら別の文」を書かせると、画面と共有画像の2か所で食い違う）。
    if (差 === 0) out.push({ key: "tiedFinish", params: { second: 二位の色数 } });
    else if (差 > 0 && 差 <= CLOSE_FINISH_DIFF) out.push({ key: "closeFinish", params: { diff: 差, second: 二位の色数 } });
  }

  // ③ 接触の回数（全員ぶんの合計）。0回も見どころ（「一度もぶつからなかった」）。
  if (contactsTotal > 0) out.push({ key: "contacts", params: { n: contactsTotal } });
  else out.push({ key: "noContact", params: {} });

  // ④ 何ターンで決着したか。
  if (typeof turnNumber === "number" && turnNumber > 0) out.push({ key: "turns", params: { n: turnNumber } });

  return out.slice(0, MAX_HIGHLIGHTS);
}
