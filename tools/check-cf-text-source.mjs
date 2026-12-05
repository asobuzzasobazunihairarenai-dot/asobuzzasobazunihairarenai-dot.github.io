// 志炎者7枚（クラファン限定カード）の**文の正**と、アプリが表示する文が一致しているかを見る。
//
// 🔴 【#947・続き1007 で足した】`tools/cf-text-source.json` は**アートディレクターへ報告する時の正**で、
//   紙の折り返し（印刷の行）まで持っている。ところが**黄と紫の効果を変えた時、src だけ直して
//   こちらを直し忘れていた**（黄＝4マスオープンのまま・紫＝2マス先のまま）。
//   ⇒ 気づかないまま報告書を起こすと、**現物に間違った文が刷られる**。
//   ⚠ 直す向きは「アプリが正」（2026-09-24 のユーザー判断）なので、ズレたらこの JSON を直す。
//   ⚠ `tools/gen-cf-text.mjs` でこの JSON から src を作れるが、**古い JSON から作ると
//     src の新しい文が消える**。この検査はその事故も一緒に止める。
// ⚠ src は JS の文字列リテラルなので、改行は 2文字の「バックスラッシュ + n」で入っている。
//   読み出す時に本物の改行へ戻してから比べる（前に node -e でここを取り違えて嘘のズレを出した）。
import fs from "node:fs";
const d = JSON.parse(fs.readFileSync("tools/cf-text-source.json", "utf8"));
const 読む = (道) => {
  const s = fs.readFileSync(道, "utf8");
  const 表 = {};
  const re = /"(cf-[a-z-]+)": \{(.*?)\},?\r?\n/g;
  let m;
  while ((m = re.exec(s))) {
    const 中 = m[2];
    const g = (名) => {
      const mm = new RegExp(名 + ': "((?:[^"\\\\]|\\\\.)*)"').exec(中);
      return mm ? mm[1].split(String.fromCharCode(92) + "n").join("\n") : null;
    };
    表[m[1]] = { arrival: g("arrival"), hand: g("hand") };
  }
  return 表;
};
const ja = 読む("src/card-text-cf.ja.js");
const en = 読む("src/card-text-cf.en.js");
let ズレ = 0;
for (const k of Object.keys(d)) {
  const e = d[k];
  const 組 = [
    ["ja arrival", ja[e.id]?.arrival, e.文.arrival],
    ["ja hand", ja[e.id]?.hand, e.文.hand],
    ["en arrival", en[e.id]?.arrival, e.en文.arrival],
    ["en hand", en[e.id]?.hand, e.en文.hand],
  ];
  for (const [名, a, b] of 組) {
    if (a == null) { ズレ++; console.log("🔴 src に見つからない " + e.id + " " + 名); continue; }
    if (a !== b) { ズレ++; console.log("🔴ズレ " + e.id + " " + 名 + "\n  src :" + JSON.stringify(a) + "\n  json:" + JSON.stringify(b)); }
  }
  // 印刷の行（紙の折り返し）を繋ぎ直して文と一致するか。
  const 繋ぐ = (arr) => arr.map((l, i) => (i === 0 ? l : l.startsWith("　") ? l.slice(1) : l.startsWith("・") ? "\n" + l : l)).join("");
  for (const 名 of ["arrival", "hand"]) {
    const 繋 = 繋ぐ(e.印刷の行[名]);
    if (繋 !== e.文[名]) { ズレ++; console.log("🔴 印刷の行と文がズレ " + e.id + " " + 名 + "\n  行:" + JSON.stringify(繋) + "\n  文:" + JSON.stringify(e.文[名])); }
  }
}
console.log(ズレ === 0 ? "✅ 7枚とも src と json が一致（印刷の行も文と一致）" : "🔴 ズレ " + ズレ + " 件");
