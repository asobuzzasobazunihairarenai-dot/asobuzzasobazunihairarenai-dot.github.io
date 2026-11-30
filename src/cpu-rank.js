// 【続き925】CPU戦の**七段位**（ユーザー要望「レベルをつけて、そのレベルのCPUに勝利していく
// 快感を得られ、継続してCPU戦を楽しんでもらえる設計にしたい」の③）。
//
// 🔴🔴 **新しいCPUの強さは1つも作らない。** 強さは4段階しか無いが、
//   **強さ4 × 人数3 × 対戦ルールのつまみ**の組み合わせで段は7つ作れる。
//   ⇒ AI を増やさずに「登っていく手応え」だけを足せる（作るものが少ないほど壊れにくい）。
//
// ■ 守った決まり（提案した時にユーザーへ伝えた2つ）
//   ・**下の段へいつでも戻れる**。勝てない段で詰まると、そこで遊ぶのをやめてしまう。
//   ・**負けても何かが進む**（挑んだ回数が残る）。勝ちだけが進む設計はいちばん続かない。
//
// ⚠ このファイルは**葉**（何も import しない）。段の中身は「データ」なので、
//   画面（cpu-rank-ui.js）も開始の処理（cpu-battle.js）も、ここを読むだけにする。
// ⚠ 段の名前は `ui-text.js` の鍵で持ち、**条件の説明は作らない**——条件はこの表から
//   画面側が組み立てる（手で書くと、表を直した時にズレる）。

// 7色のゲームなので七段。🔴 **1段で変わるのは1つだけ**（強さか、人数か、白黒カードか）。
// 「何が1つ重くなったか」が分かることが、登っている手応えそのものなので、ここは崩さない
// （実測の「1段ごとに変わるのは1つだけ」が見張っている）。
// ⚠ **ブーストは段に入れない。** あれは「両隣に効果なしファーストをロックして始める」＝
//   勝負が**早く終わる**設定で、難しさとは別の軸。混ぜると階段の意味がぼやける。
// ⚠ `difficulty` は cpu-battle-state.js の DIFFICULTIES と同じ値
//   （`tools/check-cpu-record.mjs` が食い違いを見張る）。
export const CPU_RANKS = [
  { n: 1, difficulty: "rookie", count: 2, blackWhite: false },
  { n: 2, difficulty: "intermediate", count: 2, blackWhite: false },
  { n: 3, difficulty: "intermediate", count: 3, blackWhite: false },
  { n: 4, difficulty: "intermediate", count: 3, blackWhite: true },
  { n: 5, difficulty: "advanced", count: 3, blackWhite: true },
  { n: 6, difficulty: "advanced", count: 4, blackWhite: true },
  { n: 7, difficulty: "master", count: 4, blackWhite: true },
];

export const CPU_RANK_MAX = CPU_RANKS.length;

export function getCpuRank(n) {
  return CPU_RANKS.find((r) => r.n === n) || null;
}

// 挑める段か。**いつでも下へ戻れる**ので、条件は「越えていない段は1つ先まで」だけ。
export function isCpuRankOpen(n, cleared) {
  return n >= 1 && n <= CPU_RANK_MAX && n <= (cleared || 0) + 1;
}

// 🔴【続き927】段の名前の漢数字（一段〜七段）。**日本語の時だけ**使う。
// ⚠ 英語は "Rank 4"（漢数字を混ぜない）。呼ぶ側は `rankLabel`（cpu-rank-ui.js）1つに
//   寄せてあるので、文言の鍵を直に引かないこと——8か所に散ると、どれかが必ず古くなる。
const 漢数字 = ["", "一", "二", "三", "四", "五", "六", "七"];
export function rankKanji(n) {
  return 漢数字[Math.floor(n)] || String(n);
}

// 🔴【続き927】**前の段から何が1つ重くなったか**（"difficulty" / "count" / "blackWhite"）。
//   一段は基準なので null。
// ⚠ これは飾りではない。「**1段で変わるのは1つだけ**」がこの階段の肝（続き925）なのに、
//   画面は条件を「中級 ・ 3人 ・ 白黒カード」と平板に並べるだけで、**何が1つ増えたかが
//   読み取れなかった**（撮った絵で分かった）。増えた所だけ色を変えるために要る。
// ⚠ 表が崩れて2つ以上変わっていたら**最初の1つ**を返す（画面は落とさない）。
//   崩れていること自体は `tools/check-cpu-record.mjs` が名指しで止める。
export function rankDelta(n) {
  const i = CPU_RANKS.findIndex((r) => r.n === n);
  if (i <= 0) return null;
  const 今 = CPU_RANKS[i];
  const 前 = CPU_RANKS[i - 1];
  if (今.difficulty !== 前.difficulty) return "difficulty";
  if (今.count !== 前.count) return "count";
  if (今.blackWhite !== 前.blackWhite) return "blackWhite";
  return null;
}

// 🔴【続き926】**今日の挑戦**（ユーザー相談の④）。1日1つ、段位から自動で決まる。
//   ・まだ越えていない段があるなら、**その次の段**（＝いま目指している所）。
//   ・全部越えた人は、**日付で回す**（毎日違う段が来る＝遊ぶ理由が途切れない）。
// ⚠ **純粋な関数**にしてある（日付を引数で受ける）。そうしないと実測で「明日」を測れない。
// ⚠ 新しいご褒美は付けない——お金の口は自己申告で呼べる（続き924 の申し送り）ので、
//   ここで増やすと的になる。**続いた日数**そのものを見せるのが、この仕掛けの本体。
export function getTodayCpuRank(cleared, 日付) {
  const c = Math.max(0, Math.min(CPU_RANK_MAX, Math.floor(cleared || 0)));
  if (c < CPU_RANK_MAX) return c + 1;
  // ⚠ 日付を渡さなければ今日（引数で受けられるのは、実測で明日を測れるようにするため）。
  const d = String(日付 || 今日の日付());
  let 種 = 0;
  for (let i = 0; i < d.length; i++) 種 = (種 * 31 + d.charCodeAt(i)) % 100000;
  return (種 % CPU_RANK_MAX) + 1;
}
function 今日の日付() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}
