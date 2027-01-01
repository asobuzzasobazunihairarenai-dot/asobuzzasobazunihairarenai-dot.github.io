// 【続き1252】「窓が開いているか」を、下敷きが在るかどうかだけで決めていないかを見張る。
// 閉じた窓の下敷き（.so7-modal-backdrop）は、display:none のまま画面に残っている。
// document.querySelector で聞くと「いつも開いている」になり、ホームの案内と称号の見せ場が一度も出なかった。
import fs from "node:fs";
const 悪い = [];
for (const f of fs.readdirSync("src").filter((f) => f.endsWith(".js") && f !== "changelog.js")) {
  const 文 = fs.readFileSync("src/" + f, "utf8").replace(/^\s*(\/\/|\*|\/\*).*$/gm, "");
  // 下敷きを含む選び方を入れた変数の名前も追う
  const 名 = [...文.matchAll(/(?:const|let)\s+(\S+)\s*=\s*["'`][^"'`\n]*so7-modal-backdrop/g)].map((m) => m[1]);
  for (const m of 文.matchAll(/querySelector\(\s*([^)\n]*)/g)) {
    if (m[1].includes("so7-modal-backdrop") || 名.includes(m[1].trim())) 悪い.push(f + ": querySelector(" + m[1].slice(0, 60));
  }
}
if (悪い.length) {
  console.error("NG 窓が開いているかを querySelector だけで決めている（ui-helpers.js の isShownOnScreen を使う）\n  " + 悪い.join("\n  "));
  process.exit(1);
}
console.log("OK 窓が開いているかの聞き方");
