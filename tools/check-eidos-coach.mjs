// 【続き1219】易しいエイドス戦の説明: 出す条件と文が1対1か、日英がそろっているか、長すぎないかを見る。
//   条件だけ足して文を忘れると、その場面で説明が黙って出なくなる（対戦は止めない作りなので気づけない）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const R = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const 文 = (await import("data:text/javascript," + encodeURIComponent(fs.readFileSync(path.join(R, "eidos-coach-text.js"), "utf8")))).COACH_TEXT;
const 元 = fs.readFileSync(path.join(R, "eidos-coach.js"), "utf8");
const 表 = 元.slice(元.indexOf("const 説明たち = ["), 元.indexOf("export const COACH_KEYS"));
const 出来事 = [...(表.match(/\.\.\.\[([^\]]+)\]\.map/)?.[1] ?? "").matchAll(/"(\w+)"/g)].map((m) => m[1]);
const 条件 = [...[...表.matchAll(/\{ k: "(\w+)"/g)].map((m) => m[1]), ...出来事];
const 悪 = [];
if (条件.length < 20) 悪.push(`条件を ${条件.length} 件しか読めない（書き方が変わったら、この検査も直す）`);
for (const k of 条件) for (const 言 of ["ja", "en"]) if (!文[言][k]) 悪.push(`${k}: ${言} の文が無い`);
for (const k of Object.keys(文.ja)) if (!条件.includes(k)) 悪.push(`${k}: 文は在るのに、出す条件が無い`);
// 記録から拾う出来事は、拾う所（出来事.set）にも名前が在るか
for (const k of 出来事) if (元.split(`"${k}"`).length < 3) 悪.push(`${k}: 起きたことを拾う所が無い`);
for (const [言, 上限, 補足上限] of [["ja", 26, 42], ["en", 58, 84]])
  for (const [k, [say, note]] of Object.entries(文[言])) {
    const 行 = say.split("\n");
    if (行.length > 2) 悪.push(`${言} ${k}: セリフが3行以上`);
    for (const x of 行) if (x.length > 上限) 悪.push(`${言} ${k}: 1行が長い（${x.length}字）${x}`);
    if (note && note.length > 補足上限) 悪.push(`${言} ${k}: 補足が長い（${note.length}字）${note}`);
    if (言 === "ja" && 行.some((x) => x.endsWith("。"))) 悪.push(`${k}: セリフの行末に「。」`);
    if (!!note !== !!文[言 === "ja" ? "en" : "ja"][k]?.[1]) 悪.push(`${k}: 補足が片方の言葉にしか無い`);
  }
// 【続き1254】セリフの声が、日英とも在るか（無くても文字は出るので、気づけない）
const 声 = path.join(R, "..", "assets", "sounds", "voice");
const 台本 = fs.readFileSync(path.join(R, "tutorial-battle.js"), "utf8");
const 台本の声 = [...台本.matchAll(/(?:\bvoice|rightVoice|nextVoice): "(\w+)"/g)].map((m) => `tb-${m[1]}`);
if (new Set(台本の声).size < 23) 悪.push(`チュートリアルの声を ${new Set(台本の声).size} 個しか読めない`);
for (const k of new Set([...台本の声, ...条件.map((x) => `coach-${x}`)]))
  for (const 言 of ["ja", "en"]) if (!fs.existsSync(path.join(声, `eidos-${言}-${k}.mp3`))) 悪.push(`声が無い: eidos-${言}-${k}.mp3`);
if (悪.length) {
  console.error("❌ エイドス戦の説明\n" + 悪.map((x) => "  " + x).join("\n"));
  process.exit(1);
}
console.log(`✅ エイドス戦の説明: ${条件.length}件（日英そろっている）`);
