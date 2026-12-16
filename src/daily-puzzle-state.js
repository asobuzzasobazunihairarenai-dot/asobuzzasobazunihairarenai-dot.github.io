// 【続き1097】「いま詰め7シェーズを解いている最中か」の印だけを持つ葉。
//
// 🔴 **import を1つも持たない。** main.js は勝利判定を止めるためにこの印を見る必要があるが、
//   daily-puzzle.js 本体は admin.js を引き、admin.js は main.js を引くので、
//   main.js から daily-puzzle.js を直に引くと**循環 import**になる（続き573 の TDZ の罠）。
//   ⇒ `cpu-battle-state.js` と同じ作法で、印だけをこの葉へ出す。
let 解いている = false;

export function setDailyPuzzleActive(v) {
  解いている = !!v;
}

export function isDailyPuzzleActive() {
  return 解いている;
}
