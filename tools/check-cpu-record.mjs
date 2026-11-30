// 【続き923】CPU戦の記録（src/cpu-record.js）の配線を見張る。
//
// 🔴 なぜ要るか: この仕組みは**静かに壊れる**。
//   ・CPU の強さの一覧（`CPU_LEVELS`）は cpu-battle-state.js の `DIFFICULTIES` の**写し**
//     （あちらは export していない）。強さを増やした時に片方だけ直すと、新しい強さの記録が
//     **どこにも積まれないまま**遊べてしまう（画面には何も出ない）。
//   ・記録を書く所（victory.js）が外れると、**勝っても何も残らない**——それはまさに
//     続き923 で直した「上級に初めて勝っても誰も何も言わない」状態に戻ることなので、
//     戻ったことに気づけるようにする。
//   ・アカウント同期の合わせ方が「上書き」に戻ると、**ログアウト中に積んだ記録が消える**
//     （物語の進行が同じ理由でマージになっている＝2026-08-17 の報告）。
//
// 🔴 0しか出ない検査にしない: 前提（ファイルが在る・一覧が取れる）が崩れたら、合格ではなく
//   終了コード2 で止まる。
import fs from "node:fs";

const 読む = (p) => {
  if (!fs.existsSync(p)) {
    console.error("❌ 検査そのものが怪しい: " + p + " が無い");
    process.exit(2);
  }
  return fs.readFileSync(p, "utf8");
};

const 記録 = 読む("src/cpu-record.js");
const 状態 = 読む("src/cpu-battle-state.js");
const 勝利 = 読む("src/victory.js");
const パネル = 読む("src/post-game-panel.js");
const ホーム = 読む("src/home-screen.js");
const 文言 = 読む("src/ui-text.js");

const 問題 = [];

// ① 強さの一覧が、本家（cpu-battle-state.js の DIFFICULTIES）と一字一句そろっているか。
const 取り出す = (s, 名) => {
  const m = new RegExp(名 + "\\s*=\\s*\\[([^\\]]*)\\]").exec(s);
  if (!m) return null;
  return m[1]
    .split(",")
    .map((x) => x.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
};
const 本家 = 取り出す(状態, "DIFFICULTIES");
const 写し = 取り出す(記録, "CPU_LEVELS");
if (!本家 || 本家.length < 2) {
  console.error("❌ 検査そのものが怪しい: cpu-battle-state.js の DIFFICULTIES が読めなかった");
  process.exit(2);
}
if (!写し || 写し.length < 2) {
  console.error("❌ 検査そのものが怪しい: cpu-record.js の CPU_LEVELS が読めなかった");
  process.exit(2);
}
if (本家.join(",") !== 写し.join(",")) {
  問題.push(
    "CPUの強さの一覧が食い違っている（増やした時は両方直す）: " +
      "cpu-battle-state=" + 本家.join(",") + " / cpu-record=" + 写し.join(",")
  );
}

// ② 記録を書く所（victory.js）が繋がっているか。
if (!勝利.includes("recordCpuResult(")) 問題.push("victory.js が recordCpuResult を呼んでいない（勝っても何も残らない）");
// ⚠ 物語戦は上で早返りするので、記録は**その後ろ**に在ること（前に在ると物語戦まで数える）。
{
  const 物語 = 勝利.indexOf("storyHandler({ winnerSeat: player, stage: storyStage });");
  const 記す = 勝利.indexOf("recordCpuResult(");
  if (物語 >= 0 && 記す >= 0 && 記す < 物語)
    問題.push("victory.js の recordCpuResult が物語戦の早返りより前に在る（物語戦まで記録してしまう）");
}
// ⚠ AFK代行中（自席をCPUが指している）は記録しない。
if (!/isSelfCpuSubstituted\(\)/.test(勝利)) 問題.push("victory.js が AFK代行を外していない（CPUが指した勝ちを自分の記録にしてしまう）");

// ③ アカウント同期の合わせ方が「上書き」に戻っていないか。
if (!記録.includes('registerSyncedPref("cpuRecord"')) 問題.push("cpu-record.js が registerSyncedPref に乗っていない（端末をまたいで引き継げない）");
if (!/Math\.max\(今\./.test(記録)) 問題.push("cpu-record.js の合わせ方が「大きい方を採る」になっていない（ログアウト中に積んだ記録が消える）");
if (/registerSyncedPref\("cpuRecord",\s*readCpuRecord,\s*書く\)/.test(記録))
  問題.push("cpu-record.js が setter に 書く を渡している（上書きになる。合わせる を渡すこと）");

// ④ 初勝利の判定が1か所だけか（呼ぶ側で数えると、パネルを開き直すたびに初勝利が出る）。
if (!/初勝利\s*=\s*!!won && 段\.w === 0/.test(記録)) 問題.push("cpu-record.js の「初勝利」の判定が見つからない");
if (/初勝利/.test(パネル) && !/記録\.初勝利/.test(パネル))
  問題.push("post-game-panel.js が初勝利を自分で数えている（recordCpuResult が返した印を使うこと）");

// ⑤ 見せる所2つが繋がっているか。
if (!パネル.includes("getCpuLevelStat") && !パネル.includes("記録")) 問題.push("post-game-panel.js が戦績を出していない");
if (!ホーム.includes("home-match-choice-cpu-record")) 問題.push("home-screen.js が強さの下に戦績を出していない");
if (!/戦績を書く\(\);/.test(ホーム)) 問題.push("home-screen.js が強さを押し替えた時に戦績を書き直していない");

// ⑥ 文言が ja/en そろっているか（check-ui-text も見るが、ここでは鍵が在ることだけ）。
for (const k of ["cpurec.firstWin", "cpurec.line", "cpurec.none", "cpurec.streak", "cpurec.best"]) {
  const n = 文言.split('"' + k + '"').length - 1;
  if (n < 2) 問題.push("文言 " + k + " が ja/en の両方にない（" + n + " 件）");
}

// 🔴🔴【続き925】七段位。ここも**静かに壊れる**所がいくつもある。
//   ・段の `difficulty` が cpu-battle-state.js の DIFFICULTIES に無い値になると、
//     強さの差し替えが**黙って効かない**（setCurrentCpuRank が弾いて null にする）。
//   ・段位の対局のあと `setCurrentCpuRank(null)` を忘れると、**次のふつうのCPU戦まで
//     段位の強さで指し、記録も段位に付く**。
//   ・「1段で変わるのは1つだけ」が崩れると、登っている手応え（何が1つ重くなったか）が消える。
{
  const 段 = 読む("src/cpu-rank.js");
  const 画面 = 読む("src/cpu-rank-ui.js");
  const ホーム = 読む("src/home-screen.js");
  // 段の表は**行ごとに素朴に読む**（正規表現だと、この検査を直す時に escape で壊れやすい）。
  const 行 = [];
  for (const l of 段.split(/\r?\n/)) {
    const t = l.trim();
    if (!t.startsWith("{ n:")) continue;
    const 取る = (鍵) => {
      const i = t.indexOf(鍵 + ":");
      if (i < 0) return null;
      const 尻 = t.indexOf(",", i);
      const 生の値 = t.slice(i + 鍵.length + 1, 尻 < 0 ? t.length : 尻);
      // ⚠ 行末の値は「true }」のように閉じ括弧まで入るので、**英数字だけに削る**
      //   （最初それをせず、4段の blackWhite を読み落として「変わっているものが0個」と出た）。
      return 生の値.replace(/[^A-Za-z0-9_.-]/g, "");
    };
    const n = Number(取る("n"));
    if (!Number.isFinite(n)) continue;
    行.push({ n, difficulty: 取る("difficulty"), count: Number(取る("count")), bw: 取る("blackWhite") === "true" });
  }
  if (行.length < 5) {
    console.error("❌ 検査そのものが怪しい: 段の表が " + 行.length + " 件しか読めなかった");
    process.exit(2);
  }
  if (行.map((x) => x.n).join(",") !== 行.map((_, i) => i + 1).join(","))
    問題.push("段の通し番号が 1 から順になっていない: " + 行.map((x) => x.n).join(","));
  for (const x of 行)
    if (!本家.includes(x.difficulty))
      問題.push(x.n + "段の強さが、cpu-battle-state.js の知らない値になっている: " + x.difficulty);
  const 重さ = (x) => 本家.indexOf(x.difficulty) * 100 + x.count * 10 + (x.bw ? 1 : 0);
  for (let i = 1; i < 行.length; i++) {
    if (重さ(行[i]) <= 重さ(行[i - 1])) 問題.push((i + 1) + "段が前の段より重くなっていない（階段が逆転している）");
    const 違い =
      (行[i].difficulty !== 行[i - 1].difficulty ? 1 : 0) + (行[i].count !== 行[i - 1].count ? 1 : 0) + (行[i].bw !== 行[i - 1].bw ? 1 : 0);
    if (違い !== 1) 問題.push((i + 1) + "段で変わっているものが " + 違い + " 個（1段で変わるのは1つだけ）");
  }
  if (行[行.length - 1].difficulty !== 本家[本家.length - 1]) 問題.push("いちばん上の段が最強になっていない");
  // 配線
  if (!勝利.includes("recordCpuRankResult(")) 問題.push("victory.js が段位の結果を記録していない");
  if (!勝利.includes("setCurrentCpuRank(null)")) 問題.push("victory.js が段位を次の対局へ持ち越さない後始末をしていない");
  if (!ホーム.includes("openCpuRankScreen")) 問題.push("home-screen.js に「段位に挑む」の入口が無い");
  if (!ホーム.includes("myDeck: false")) 問題.push("段位の対局でマイデッキを明示で切っていない（ユーザーの設定が漏れる）");
  if (!画面.includes("isCpuRankOpen")) 問題.push("cpu-rank-ui.js が「挑める段か」を見ていない");
  console.log("  ⓘ 段位: " + 行.length + " 段（1段で変わるのは1つだけ・いちばん上は " + 行[行.length - 1].difficulty + "）");
}

// 🔴【続き926】今日の挑戦。ここも静かに壊れる:
//   ・勝ったあとに段位を記録してから今日の段を数えると、**越えた段が動いた後**の段で
//     突き合わせることになり、達成しても数えられない（判定は記録の前）。
//   ・同じ日に2回数えると、続いた日数が1日で何日ぶんも増える。
{
  const 段 = 読む("src/cpu-rank.js");
  const 画面 = 読む("src/cpu-rank-ui.js");
  const ホーム = 読む("src/home-screen.js");
  if (!段.includes("export function getTodayCpuRank"))
    問題.push("cpu-rank.js に今日の段を決める口が無い");
  if (!記録.includes("export function markTodayChallengeDone"))
    問題.push("cpu-record.js に今日の挑戦を記録する口が無い");
  if (!記録.includes("次.today.last === d"))
    問題.push("同じ日に2回数えない守りが無い（続いた日数が1日で何日ぶんも増える）");
  if (!記録.includes("昨日(d)"))
    問題.push("続いた日数が「昨日に達成していれば+1」になっていない");
  // 🔴 判定の順番（今日の段を数えてから記録する）。
  const i今日 = 勝利.indexOf("getTodayCpuRank(");
  const i記録 = 勝利.indexOf("recordCpuRankResult(段, 勝った)");
  if (i今日 < 0) 問題.push("victory.js が今日の段を見ていない");
  else if (i記録 >= 0 && i今日 > i記録)
    問題.push("victory.js が段位を記録した**後**に今日の段を数えている（越えた段が動いた後になる）");
  if (!記録.includes("markTodayChallengeDone") || !勝利.includes("markTodayChallengeDone("))
    問題.push("victory.js が今日の挑戦を記録していない");
  if (!画面.includes("getTodayCpuRank")) 問題.push("段位の画面が今日の段を出していない");
  if (!ホーム.includes("home-match-choice-today")) 問題.push("ホームに今日の挑戦の行が無い");
  console.log("  ⓘ 今日の挑戦: 口・順番・画面2か所とも繋がっている");
}

// 🔴【続き927】段の名前の出どころと、お祝いの紙吹雪。どちらも**静かに壊れる**:
//   ・文言は ja が「{k}段」（漢数字）・en が「Rank {n}」で、**両方渡す rankLabel 1か所**に
//     寄せてある。よそが `t("cpurank.name"` を直に引くと、画面に「{k}段」と出る
//     （引く所は 8 か所あった＝散らすと必ずどれかが古くなる）。
//   ・紙吹雪は**一生に1度のことだけ**（初勝利／段位の初クリア）。毎回に広がると、
//     いちばん効かせたい所が薄まる（ユーザーと決めた形）。
//   ・紙吹雪の**登録**（main.js）が外れると、何も出なくなるのに誰も気づかない
//     （ui-helpers.js 側は「登録が無ければ黙って返す」作りなので、例外も出ない）。
{
  const 段位表 = 読む("src/cpu-rank.js");
  const 段位画面 = 読む("src/cpu-rank-ui.js");
  const 本体 = 読む("src/main.js");
  const 補助 = 読む("src/ui-helpers.js");

  if (!段位画面.includes("export function rankLabel"))
    問題.push("cpu-rank-ui.js に rankLabel が無い（段の名前の出どころを1つに保つ）");
  for (const [名, s] of [
    ["home-screen.js", ホーム],
    ["post-game-panel.js", パネル],
    ["victory.js", 勝利],
  ])
    if (s.includes('t("cpurank.name"'))
      問題.push(名 + " が cpurank.name を直に引いている（rankLabel を通す。渡し忘れると「{k}段」と画面に出る）");
  if (!文言.includes('"cpurank.name": "{n}段"')) 問題.push("日本語の cpurank.name が「{n}段」になっていない");
  if (!文言.includes('"cpurank.name": "Rank {n}"')) 問題.push("英語の cpurank.name が Rank {n} になっていない");
  // 🔴 漢数字は**差し込む値の方**で切り替える（鍵を ja/en で違う差し込みにすると、
  //   既存の「差し込みが ja/en でずれている」検査に止められる。実際に止められた）。
  if (!段位画面.includes('getLang() === "ja" ? rankKanji('))
    問題.push("rankLabel が言語で漢数字を切り替えていない（英語に「Rank 一」と出る／日本語が算用数字になる）");
  if (!段位表.includes("export function rankKanji")) 問題.push("cpu-rank.js に rankKanji が無い");
  for (const k of ["一", "二", "三", "四", "五", "六", "七"])
    if (!段位表.includes('"' + k + '"')) 問題.push("漢数字の表に " + k + " が無い");

  // 「1段で変わるのは1つだけ」を**目に見せる**仕掛け（上の①で表そのものは見張っている）。
  if (!段位表.includes("export function rankDelta")) 問題.push("cpu-rank.js に rankDelta が無い");
  if (!段位画面.includes("rankDelta(")) 問題.push("段位の画面が rankDelta を見ていない（増えた条件に色が付かない）");
  if (!段位画面.includes("is-new")) 問題.push("増えた条件の印（is-new）が無い");
  if (!段位画面.includes("is-next")) 問題.push("いま挑む段の印（is-next）が無い");
  if (!段位画面.includes("cpu-rank-progress")) 問題.push("進み具合の帯（3/7）が無い");

  if (!補助.includes("export function registerCelebrationOpener") || !補助.includes("export async function showCelebration"))
    問題.push("ui-helpers.js にお祝いの受け口が無い");
  if (!本体.includes("registerCelebrationOpener("))
    問題.push("main.js がお祝いを登録していない（登録が無いと紙吹雪は一度も出ない）");
  if (!勝利.includes("showCelebration(")) 問題.push("victory.js がお祝いを呼んでいない");
  // **一生に1度のことだけ**（毎回の勝ちに広がっていないか）。
  if (!勝利.includes("段位の記録?.初クリア") || !勝利.includes("cpu戦の記録?.初勝利"))
    問題.push("紙吹雪が初勝利／段位の初クリアの時だけになっていない（毎回出すと特別さが消える）");
  // 🔴 お金の通信より**前**か（遅い通信の後ろに大事な演出を置かない＝#729 の家族）。
  const i祝 = 勝利.indexOf("await showCelebration(");
  const i金 = 勝利.indexOf("awardCpuWinCurrency()");
  if (i祝 < 0 || i金 < 0) {
    console.error("❌ 検査そのものが怪しい: 紙吹雪／お金の目印が見つからない");
    process.exit(2);
  }
  if (i祝 > i金) 問題.push("紙吹雪がお金の通信より後ろに在る（通信が詰まると出ない）");
  console.log("  ⓘ 続き927: 段の名前は rankLabel 1か所・増えた条件に色・紙吹雪は一生に1度だけ");
}

if (問題.length > 0) {
  console.error("❌ " + 問題.length + " 件");
  for (const p of 問題) console.error("  - " + p);
  process.exitCode = 1;
} else {
  console.log(
    "✅ 問題なし（CPUの強さ " + 本家.length + " 段階が cpu-record と一致・記録は物語戦とAFKを外して書く・" +
      "同期は大きい方を採る・初勝利の判定は1か所・見せる所2つとも繋がっている）"
  );
}
