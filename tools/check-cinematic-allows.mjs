// 【続き1101】`cinematicAllows()` の合言葉の綴りを見張る。
//
// 🔴🔴 **実害があった（2026-12-17・続き1101）。** 設定のレベル名は "highlights"（複数形）だが、
//   `cinematicAllows` が通す合言葉は **"highlight"（単数形）**:
//
//     export function cinematicAllows(kind) {
//       if (level === "off") return false;
//       if (level === "all") return true;
//       return kind === "highlight";      // ← ここ
//     }
//
//   続き1099 で足した対戦開始の見せ場が `cinematicAllows("highlights")` と**複数形**で
//   呼んでいたため、**既定のレベル（"highlights"）では常に false**＝ほとんどの人に1度も
//   出ていなかった（ユーザー報告「段位戦やってみたけど、でなかった」）。
//   ⚠ **静かに false になるだけで、例外も警告も出ない**のがこの間違いの厄介な所。
//   ⚠ 実測の台が `setCinematicLevel("all")` を明示して測っていたので、**合格していたのに
//     既定では出ない**という形になっていた（＝台は既定でも測ること）。
import fs from "node:fs";
import path from "node:path";

const SRC = "src";
const 正しい合言葉 = "highlight";
const 問題 = [];
let 数えた = 0;

const files = fs.readdirSync(SRC).filter((f) => f.endsWith(".js"));
for (const f of files) {
  const p = path.join(SRC, f);
  const c = fs.readFileSync(p, "utf8");
  const 行 = c.split(/\r?\n/);
  行.forEach((line, i) => {
    // 定義そのもの（cinematic-camera.js の export function）は対象外
    if (/export function cinematicAllows/.test(line)) return;
    // コメント行は対象外（経緯の説明に綴りが出てくる）
    const 本文 = line.replace(/^\s*\/\/.*$/, "");
    for (const m of 本文.matchAll(/cinematicAllows\(\s*(["'])([^"']*)\1\s*\)/g)) {
      数えた++;
      if (m[2] !== 正しい合言葉) {
        問題.push(`${p}:${i + 1}  cinematicAllows("${m[2]}") ← 合言葉は "${正しい合言葉}"（単数形）。この綴りでは既定のレベルで常に false になる`);
      }
    }
    // 文字列ではない引数（変数など）も見つけたら知らせる（意図があるなら例外として足す）
    for (const m of 本文.matchAll(/cinematicAllows\(\s*([A-Za-z_$][\w$]*)\s*\)/g)) {
      数えた++;
      問題.push(`${p}:${i + 1}  cinematicAllows(${m[1]}) ← 変数で呼んでいる。綴りを見張れないので、文字列で書くか、この検査に例外を足すこと`);
    }
  });
}

if (問題.length > 0) {
  console.log(`❌ 演出の合言葉に問題 ${問題.length} 件`);
  for (const q of 問題) console.log("  ・" + q);
  process.exit(1);
}
console.log(`✅ 問題なし（cinematicAllows の呼び出し ${数えた} 件、すべて "${正しい合言葉}"）`);
