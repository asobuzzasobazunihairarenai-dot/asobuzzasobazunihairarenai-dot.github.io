// 【続き1097】詰め7シェイズ（一人用の問題）のデータ。
//
// 🔴🔴 **盤面に置けるのは「到達しても何も起きない札」だけ。**
//   続き1097 で 129 種すべての到達効果を数えたところ、何も起きないのは
//   **ファーストカード7種とエターナルカード7種（＋虹の欠片）だけ**だった。
//   通常カード19種はどれも到達で何かする——しかも
//   ・ザ・ギャンブル／スライトオブハンド＝**乱数**（読み切れない）
//   ・パーティ／色宣言／マスチェンジ＝**選択を求める**（盤面が解答中に動く）
//   ので、「盤面が全部見えていて読み切る」という問題の形と噛み合わない。
//   ⇒ 問題の地は**静かな札**で敷く。エターナルは実際にロックされる札
//     （state.js の GATE_INVASION_ETERNAL ＝ゲート侵攻ボーナス）なので、
//     ロックして色を数える道も正規に通る。
//   ⚠ ノワール（first-noir）は**無色**なので使わない（置いているだけ扱いになる＝続き1059）。
//
// 記号（board の1文字）→ カードid。
export const LEGEND = {
  // すでにロック済みの色＝踏んでも進まない「囮」。見た目が単調にならないよう2種を混ぜる。
  r: "first-red",
  R: "eternal-red",
  o: "first-orange",
  O: "eternal-orange",
  y: "first-yellow",
  Y: "eternal-yellow",
  g: "first-green",
  G: "eternal-green",
  // まだロックしていない色＝問題の鍵。
  B: "eternal-blue",
  P: "eternal-pink",
  U: "eternal-purple",
};

// すでにロックされている色のスロットに置いておく札（実際の対局と同じくファーストカード）。
export const LOCK_CARD_FOR_COLOR = {
  red: "first-red",
  orange: "first-orange",
  yellow: "first-yellow",
  green: "first-green",
  blue: "first-blue",
  pink: "first-pink",
  purple: "first-purple",
};

export const PUZZLES = [
  {
    id: "p1",
    // 🔴 数えるのは「ターン番号」ではなく**動いた回数（手数）**（続き1097）。
    //   正解は2手——(6,3)→(6,2) で桃、(6,2)→(5,2) で紫。ロックは青・桃・紫の3回。
    maxMoves: 2,
    // 赤・橙・黄・緑はロック済み。残りは青・桃・紫の3色。
    lockedColors: ["red", "orange", "yellow", "green"],
    // 青は手札に在る（1ターン目のロックフェイズで置ける）。
    hand: ["eternal-blue"],
    piece: { row: 6, col: 3 },
    //        列  0123456
    board: [
      "rOyGrOy", // row 0
      "OyGrOyG", // row 1
      "yGrOyGr", // row 2
      "GrOyGrO", // row 3
      "rOyGrOy", // row 4
      "OyGrOyG", // row 5   ← 鍵の2マスは下の keyCells で差し替える
      "yGrOyGr", // row 6   ← 駒は (6,3)。(6,2) は keyCells で桃に差し替える
    ],
    // 🔴 board の文字は「見た目の地」。鍵になる3マスだけは**ここで明示**する
    //   （文字の表を目で数えると取り違えるため。続き1097 で実際に1回取り違えた）。
    keyCells: [
      { row: 6, col: 2, cardId: "eternal-pink" },   // 正解の1歩目（桃）
      { row: 5, col: 2, cardId: "eternal-purple" }, // 正解の2歩目（紫）
      { row: 5, col: 3, cardId: "eternal-purple" }, // 罠（紫。ここへ先に行くと桃に届かない）
    ],
  },
];
