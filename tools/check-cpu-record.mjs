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
