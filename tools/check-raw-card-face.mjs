// 【続き1220・#1108 #1109】表のカードに、文字なしの下地をそのまま敷いていないか。
//   続き888 から getCardImagePath は必ず「効果欄が空白の下地」を返す。字はアプリが上に描くので、絵のURLだけを
//   img や背景に入れると、効果文の無いカードが出る（同じ報告が何度も来た）。
//   ⇒ showCardFace / buildCardBox / paintCardFace を通す。字の読めない小ささなら { illustOnly: true } か getCardIllustPath。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const S = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
// 分かった上で敷いている所。[ファイル, その行に在る言葉, 理由]
const 許す = [
  ["card-pack-ui.js", "el.style.backgroundImage", "hasNoPrintedFace で分けた後の道"],
  ["pack-opening.js", "el.style.backgroundImage", "hasNoPrintedFace で分けた後の道"],
  ["deck-viewer.js", "img.src", "hasNoPrintedFace で分けた後の道"],
  ["my-stack-editor.js", "img.src", "hasNoPrintedFace で分けた後の道"],
  ["main.js", "img.src = getCardImagePath(tk.cardId)", "絵が読めるかだけを見る診断。画面には出さない"],
  ["main.js", "movingToken.cardId", "飛ぶ札。文字は cardId を渡して描く"],
  ["main.js", "const liftImg = wasPublic", "飛ぶ札。文字は cardId を渡して描く"],
];
const 敷く = /(\.src\s*=|setAttribute\("src"|backgroundImage|url\(|drawCover\(|drawImage\(|src=")[^;]*getCardImagePath\(/;
const 使った = new Set();
const 悪 = [];
for (const f of fs.readdirSync(S).filter((x) => x.endsWith(".js"))) {
  fs.readFileSync(path.join(S, f), "utf8").split(/\r?\n/).forEach((行, i) => {
    if (/^\s*(\/\/|\*)/.test(行)) return;
    const 飛ぶ = /\b(flyGhost|flyCard)\(/.test(行) && /getCardImagePath\(/.test(行) && !/cardId/.test(行.replace(/getCardImagePath\([^)]*\)/g, ""));
    if (!飛ぶ && !敷く.test(行)) return;
    const k = 許す.findIndex(([a, b]) => a === f && 行.includes(b));
    if (k >= 0) return void 使った.add(k);
    悪.push(`src/${f}:${i + 1}  ${行.trim().slice(0, 130)}`);
  });
}
許す.forEach(([f, 語], k) => { if (!使った.has(k)) 悪.push(`許す所の一覧が古い: ${f}「${語}」はもう無い`); });
if (悪.length) {
  console.error("❌ 効果文の無いカードが出る書き方\n" + 悪.map((x) => "  " + x).join("\n"));
  process.exit(1);
}
console.log(`✅ 表のカードは、文字を描く道を通っている（分かった上で敷いている所 ${許す.length}）`);
