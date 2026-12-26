#!/usr/bin/env node
// 「他のカードの効果の対象にならない」の守りを見張る（続き863で新設・続き865で決まりが変わった）。
//
// ─────────────────── いまの決まり（ユーザー裁定 2026-11-26・案A）───────────────────
// 🔴 **公開されている札は対象にできない。秘匿の札は対象にできる。**
//   ロックエリア／表向きのマス／公開ドロー → 対象にできない
//   裏向きのマス／手札                     → **対象にできる**
//
// ⓘ ファースト／エターナルは必ずロックエリアに表向きで在るので、今までどおり常に守られる。
//   挙動が変わるのは **我忘れの白き龍** だけ。
//
// 🔴 なぜ検査が要るか（#829 の実害）
//   判定が card-effect-engine.js の private 関数にしか無く export されていなかったので、
//   エンジンの外で同じ一覧を組む人は条件を**手で書き写し**、写すたびに1つずつ欠けた
//   （ヤエザ②といろ落ちガエル■では丸ごと抜け、ゴメンナサイッ！では龍が抜けていた）。
//   さらに前の決まり（cardId だけを見る）は**秘匿情報を漏らしていた**——迷いの森が
//   裏向きの龍のマスだけ黙って飛ばすので、そこが龍だと全員に分かった。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const 読む = (相対) => fs.readFileSync(path.join(ROOT, 相対), "utf8").replace(/\r\n/g, "\n");

let 落ちた = 0;
const NG = (文) => { console.error("  🔴 " + 文); 落ちた++; };
const OK = (文) => console.log("  ✅ " + 文);

// ── ① 葉 ────────────────────────────────────────────────────────
const 葉道 = "src/untargetable-cards.js";
if (!fs.existsSync(path.join(ROOT, 葉道))) {
  console.error("  🔴 " + 葉道 + " が無い（判定の唯一の持ち主）");
  process.exit(1);
}
const 葉 = 読む(葉道);
for (const 名 of ["isTargetableToken", "isCardIdentityPublic", "isProtectedCardKind", "filterTargetableTokens", "NOT_TARGETABLE_CARD_IDS"]) {
  if (new RegExp("export (const|function) " + 名 + "\\b").test(葉)) OK("葉が " + 名 + " を export している");
  else NG("葉が " + 名 + " を export していない");
}
// ⚠ 古い名前は**消さない**（端末のキャッシュに残った古い main.js が import している
//   ＝公開済みの src/*.js から export を消さない。続き423 の実害と同じ家族）。
if (/export function isTargetableByOtherCardEffects\b/.test(葉)) OK("古い名前も残してある（キャッシュの古い端末のため）");
else NG("古い名前（isTargetableByOtherCardEffects）を消している——キャッシュの古い端末が壊れる");
// 🔴🔴 **守りの出どころは「カードの効果文」**（ユーザー判断 2026-11-29・続き906）。
//   「やっぱりこの守りを『色者』につけるのをやめて、効果文で判断するようにしよう！」
//   ⇒ 名簿も種類も見ない。**文に「他のカードの効果の対象にならない」と書いてあるか**だけ。
//   ⚠ 続き886 までは色者の表から引いていた。その時の事情（#870）は「名簿を手書きしていて
//     2枚目を足し忘れた」なので、文で判断すれば**名簿そのものが要らない**＝同じ穴は掘れない。
if (/CARDS_WITH_SHIKIJA_DIAL/.test(葉)) NG("まだ色者の表から引いている（続き906 で文による判断へ変えた）");
else OK("色者の表を見ていない（守りはカードの文で決まる）");
if (/他のカードの効果の対象にならない/.test(葉)) OK("文の印（他のカードの効果の対象にならない）で判断している");
else NG("文の印が無い——何を見て判断しているのか分からない");
// 🔴 判定は**日本語の文**で行う（`getCardText` は今の言語の文を返すので、英語に切り替えただけで
//   守りが外れる／増える＝**言語でルールが変わる**）。
if (/getCardTextJa/.test(葉) && !/\bgetCardText\b\s*\(/.test(葉)) OK("日本語の文で判断している（言語でルールが変わらない）");
else NG("getCardTextJa ではなく今の言語の文を見ている——英語に切り替えると守りが変わる");
// ⚠ 読んでよいのは card-text.js **だけ**（あちらは i18n.js と文の表しか読まない＝輪にならない。
//   card-effect-engine.js も元から card-text.js を読んでいるので、依存は増えていない）。
{
  const 読む = [...葉.matchAll(/^import\s[^\n]*from\s+"\.\/([\w.-]+)"/gm)].map((m) => m[1]);
  const よそ = 読む.filter((f) => f !== "card-text.js");
  if (よそ.length === 0) OK("葉が読むのは文の表だけ（" + (読む.join(",") || "何も読まない") + "）");
  else NG("葉がよそを import している: " + よそ.join(",") + "（輪になり得る）");
  const 文表 = fs.readFileSync(path.join(ROOT, "src/card-text.js"), "utf8");
  const その先 = [...文表.matchAll(/^import\s[^\n]*from\s+"\.\/([\w.-]+)"/gm)].map((m) => m[1]);
  const 怪しい = その先.filter((f) => !/^card-text[\w.-]*\.js$/.test(f) && f !== "i18n.js");
  if (怪しい.length === 0) OK("その card-text.js も、文の表と i18n.js しか読んでいない（輪にならない）");
  else NG("card-text.js が " + 怪しい.join(",") + " を読んでいる（輪になり得る）");
}

// ── 🔴 ② 判定そのものを動かす（決め打ちの8例）────────────────────────
// 名簿や export が在るだけでは「正しく判定する」証拠にならない。
let 対になっている = false;
{
  const mod = await import("file://" + path.join(ROOT, 葉道).replace(/\\/g, "/"));
  const 例 = [
    [{ cardId: "first-red", location: { zone: "lock" } }, false, "ファースト（ロック＝常に公開）"],
    [{ cardId: "eternal-blue", location: { zone: "lock" } }, false, "エターナル（ロック＝常に公開）"],
    [{ cardId: "ex0-white-dragon", location: { zone: "lock" } }, false, "龍（ロック）"],
    // 🔴 2枚目の色者。文に1行書いてあるから守られる（続き905で書いた）。
    [{ cardId: "new-white-young-dragon", location: { zone: "cell", faceUp: true }, faceUp: true }, false, "幼体（表向きのマス）"],
    [{ cardId: "new-white-young-dragon", location: { zone: "cell" }, faceUp: false }, true, "幼体（裏向きのマス＝秘匿なので対象にできる）"],
    [{ cardId: "ex0-white-dragon", location: { zone: "cell" }, faceUp: true }, false, "龍（表向きのマス＝公開）"],
    [{ cardId: "ex0-white-dragon", location: { zone: "cell" }, faceUp: false }, true, "龍（裏向きのマス＝秘匿）"],
    [{ cardId: "ex0-white-dragon", location: { zone: "hand", player: "A" } }, true, "龍（手札＝秘匿）"],
    [{ cardId: "ex0-white-dragon", location: { zone: "publicDraw", player: "A" } }, false, "龍（公開ドロー＝公開）"],
    [{ cardId: "red-dash", location: { zone: "cell" }, faceUp: true }, true, "ふつうの札はどこでも触れる"],
  ];
  let 合 = 0;
  for (const [tok, 期待, 説明] of 例) {
    const 実 = mod.isTargetableToken(tok);
    if (実 === 期待) 合++;
    else NG("判定が違う: " + 説明 + " → " + 実 + "（期待 " + 期待 + "）");
  }
  if (合 === 例.length) OK("判定が8例とも合っている（公開4は触れない・秘匿2とふつう2は触れる）");

  // 🔴 「裏向きなら触れる」と「表向きなら触れない」が**両方**成り立って初めて意味がある。
  const 裏 = mod.isTargetableToken({ cardId: "ex0-white-dragon", location: { zone: "cell" }, faceUp: false });
  const 表 = mod.isTargetableToken({ cardId: "ex0-white-dragon", location: { zone: "cell" }, faceUp: true });
  対になっている = 裏 === true && 表 === false;
  if (対になっている) OK("同じ札でも、裏向きなら触れて表向きなら触れない（対になっている）");
  else NG("裏/表の対になっていない（裏=" + 裏 + " 表=" + 表 + "）");

  // ⚠ 手札の faceUp は「自分の画面で見えるか」でしかない。そこを見ていないことを確かめる。
  const 手表 = mod.isTargetableToken({ cardId: "ex0-white-dragon", location: { zone: "hand", player: "A" }, faceUp: true });
  if (手表 === true) OK("手札は faceUp を見ずに秘匿として扱う（faceUp は自分の画面の話）");
  else NG("手札の faceUp を見てしまっている（state.js の faceUpForLocation は hand で player==='A' を返すだけ）");

  // ── 🔴 文で判断していることを、母数ごと見る（続き906）────────────────
  {
    const 文で = mod.NOT_TARGETABLE_CARD_IDS;
    console.log("  ⓘ 文に『他のカードの効果の対象にならない』と書いてある札: " + 文で.size + " 枚");
    // 母数が崩れたら分かるようにする（0しか出ない検査にしない）。
    if (文で.size >= 20) OK("文で守られる札が " + 文で.size + " 枚（数え方は生きている）");
    else NG("文で守られる札が " + 文で.size + " 枚しかない——文の読み方が壊れている");
    for (const id of ["ex0-white-dragon", "new-white-young-dragon"]) {
      if (文で.has(id)) OK("色者 " + id + " は**文に書いてあるから**守られる");
      else NG("色者 " + id + " の文に印が無い（続き905 で書いた1行が消えていないか）");
    }
    // 🔴 対照: 文に書いていない札は守られない（＝種類では守っていない）。
    if (!文で.has("red-dash") && mod.isProtectedCardKind("red-dash") === false) OK("対照: 文に書いていない札は守られない");
    else NG("文に書いていない札まで守っている（種類で判断していないか）");
    // 🔴【続き908】ブーストの白紙7枚にも1行書いた（ユーザー判断）ので、**受けはもう無い**。
    //   ⇒ **ファースト／エターナルの札は、1枚残らず文にその一行を持っていること**を見る。
    //     黙って受けるのをやめた代わりに、ここが**名前を挙げて止める**。
    const ct = await import("file://" + path.join(ROOT, "src/card-text.js").replace(/\\/g, "/"));
    const JA = ct.getAllCardTextJa();
    const FE = Object.keys(JA).filter((id) => id.startsWith("first-") || id.startsWith("eternal-"));
    const 持たない = FE.filter((id) => !文で.has(id));
    console.log("  ⓘ ファースト／エターナルの札: " + FE.length + " 枚（白紙のブースト7枚を含む）");
    if (FE.length >= 30) OK("ファースト／エターナルを " + FE.length + " 枚見ている（数え方は生きている）");
    else NG("ファースト／エターナルが " + FE.length + " 枚しか見つからない——数え方が壊れている");
    if (持たない.length === 0) OK("ファースト／エターナルは1枚残らず文にその一行を持っている");
    else NG("文にその一行が無いファースト／エターナル: " + 持たない.join(",") + "（守りが外れる）");
    // 🔴 受けを本当に外したか（id の先頭で守る道が残っていないか）。
    const 葉本文 = 読む(葉道);
    if (/startsWith\("(first|eternal)-"\)/.test(葉本文)) NG("葉にまだ id の先頭で守る受けが残っている（文だけで決める約束と食い違う）");
    else OK("葉に id の先頭で守る受けは無い（守りは文だけで決まる）");
  }

  // 🔴 日本語に印がある札は、**英語の文にも同じ一行が出る**こと（続き907）。
  //   判定は日本語で行う（下）ので**ルールは食い違わない**が、文が片方にしか無いと
  //   「英語だと、どこにも書いていないのに守られる札」になって読んでも分からない。
  {
    const 全 = (c) => [c?.basic, c?.subtitle, c?.arrival, c?.hand].filter(Boolean).join("\n");
    const 印ja = /他のカードの効果の対象にならない/;
    const 印en = /cannot be targeted by other cards' effects/i;
    const ct = await import("file://" + path.join(ROOT, "src/card-text.js").replace(/\\/g, "/"));
    const JA = ct.getAllCardTextJa();
    const EN = {};
    // 🔴 名簿を手書きしない。**src に在る英語の文の表を全部拾う**（続き904 で、新しいセットを
    //   名簿に足し忘れて検査が素通りした。拾い方を名簿から「在る物を数える」へ変える）。
    // 🔴 **重ねる順番を card-text.js と同じにする**（土台の card-text.en.js が先、セットの表が後）。
    //   名前順だと `card-text.en.js` が**最後**に来て（"." は "-" より後）、土台が後から
    //   上書きしてしまう——実際それで「英語に無い」と嘘の指摘が出た。
    const en一覧 = fs.readdirSync(path.join(ROOT, "src"))
      .filter((f) => /^card-text[\w.-]*\.en\.js$/.test(f))
      .sort((a, b) => (a === "card-text.en.js" ? -1 : b === "card-text.en.js" ? 1 : a.localeCompare(b)));
    if (en一覧.length < 5) NG("英語の文の表が " + en一覧.length + " 個しか見つからない（拾い方が壊れている）");
    for (const f of en一覧) {
      const m = await import("file://" + path.join(ROOT, "src", f).replace(/\\/g, "/"));
      for (const v of Object.values(m)) {
        if (!v || typeof v !== "object" || Array.isArray(v)) continue;
        for (const [id, c] of Object.entries(v)) if (c && typeof c === "object") EN[id] = c;
      }
    }
    const ja在り = Object.keys(JA).filter((id) => 印ja.test(全(JA[id])));
    const 欠け = ja在り.filter((id) => !印en.test(全(EN[id])));
    const 逆 = Object.keys(EN).filter((id) => 印en.test(全(EN[id])) && !印ja.test(全(JA[id] || {})));
    console.log("  ⓘ 印のある札: 日本語 " + ja在り.length + " 枚 / 英語 " + (ja在り.length - 欠け.length + 逆.length) + " 枚");
    if (欠け.length === 0 && 逆.length === 0) OK("日本語と英語で、印のある札がぴったり同じ");
    else NG("ja/en で食い違う: 英語に無い " + (欠け.join(",") || "0") + " ／ 英語にだけ在る " + (逆.join(",") || "0"));
  }

  // 🔴 言語でルールが変わらないこと（英語に切り替えても同じ判定）。
  {
    const i18n = await import("file://" + path.join(ROOT, "src/i18n.js").replace(/\\/g, "/"));
    const 前 = mod.isTargetableToken({ cardId: "ex0-white-dragon", location: { zone: "cell" }, faceUp: true });
    i18n.setLang("en");
    const 後 = mod.isTargetableToken({ cardId: "ex0-white-dragon", location: { zone: "cell" }, faceUp: true });
    i18n.setLang("ja");
    if (前 === false && 後 === false) OK("英語に切り替えても守りは同じ（日本語の文で判断している）");
    else NG("言語で判定が変わる（ja=" + 前 + " en=" + 後 + "）——getCardTextJa を使うこと");
  }

  const 絞った = mod.filterTargetableTokens([
    { cardId: "first-red", location: { zone: "lock" } },
    { cardId: "ex0-white-dragon", location: { zone: "cell" }, faceUp: true },
    { cardId: "ex0-white-dragon", location: { zone: "cell" }, faceUp: false },
    { cardId: "red-dash", location: { zone: "hand" } },
  ]);
  if (絞った.length === 2) OK("一覧を絞る方も、公開されている2枚だけを落とす");
  else NG("filterTargetableTokens が " + 絞った.length + " 件を返した（期待 2）");
}

// ── ③ 読む側 ────────────────────────────────────────────────────
for (const f of ["src/card-effect-engine.js", "src/main.js"]) {
  const s = 読む(f);
  if (/import\s*\{[^}]*isTargetableToken[^}]*\}\s*from\s*"\.\/untargetable-cards\.js"/.test(s)) {
    OK(f + " が葉から isTargetableToken を読んでいる");
  } else {
    NG(f + " が葉から isTargetableToken を読んでいない");
  }
  if (/^\s*function (isTargetableToken|isProtectedCardKind)\s*\(/m.test(s)) {
    NG(f + " が判定の写しを持っている（葉1か所に集めること）");
  }
  // 🔴 古い判定（cardId だけ）を targeting に使っていないか。
  const 古 = (s.match(/isTargetableByOtherCardEffects\s*\(/g) || []).length;
  if (古 > 0) NG(f + " が古い判定（isTargetableByOtherCardEffects）を " + 古 + " か所で呼んでいる——公開されているかを見ていない");
  // 🔴 トークンではなく cardId を渡していないか。
  const 誤 = (s.match(/isTargetableToken\s*\(\s*\w+\.cardId\s*\)/g) || []).length;
  if (誤 > 0) NG(f + " が isTargetableToken に cardId を渡している（" + 誤 + " か所）——トークンを渡すこと");
}

// ── 🔴 ④ 委任タスクが lock の一覧を組むなら、判定を通す ──────────────────
const main = 読む("src/main.js");
const 行 = main.split("\n");
const 関数 = [];
{
  let 名 = null, 始 = 0;
  for (let i = 0; i < 行.length; i++) {
    const m = 行[i].match(/^(?:async )?function (run[A-Za-z0-9_]*Task)\s*\(/);
    if (!m) continue;
    if (名) 関数.push({ 名, 始 });
    名 = m[1];
    始 = i;
  }
  if (名) 関数.push({ 名, 始 });
}
for (const f of 関数) {
  let j = f.始 + 1;
  for (; j < 行.length; j++) if (/^(?:async )?function [A-Za-z0-9_]+\s*\(/.test(行[j])) break;
  f.終 = j;
}

let 見た = 0;
const 穴 = [];
for (const f of 関数) {
  const 本体 = 行.slice(f.始, f.終).join("\n");
  if (!/zone === "lock"/.test(本体)) continue;
  見た++;
  if (!/isTargetableToken/.test(本体)) 穴.push(f);
}
console.log("  ⓘ 委任タスク " + 関数.length + " 個のうち、ロックの一覧を組むのは " + 見た + " 個");
if (見た < 2) NG("ロックの一覧を組む委任タスクが " + 見た + " 個しか見つからない（数え方が壊れている）");
if (穴.length === 0) OK("ロックの一覧を組む委任タスクは、全部 判定を通している");
for (const f of 穴) NG("src/main.js:" + (f.始 + 1) + " " + f.名 + " が判定を通していない（公開されている札を捨てられる）");

// ── 🔴 ⑤ ゴメンナサイッ！の奪えるロック ──────────────────────────────
{
  const i = main.indexOf("function findGomennasaiEligibility");
  if (i < 0) {
    NG("findGomennasaiEligibility が見つからない");
  } else {
    const j = main.indexOf("\nfunction ", i + 10);
    const 本体 = main.slice(i, j < 0 ? main.length : j);
    if (/startsWith\("first-"\)|startsWith\("eternal-"\)/.test(本体)) {
      NG("ゴメンナサイッ！が条件を手で書き写している（龍が抜ける）。判定を通すこと");
    } else if (/isTargetableToken/.test(本体)) {
      OK("ゴメンナサイッ！の奪えるロックが判定を通している");
    } else {
      NG("ゴメンナサイッ！の奪えるロックに守りが無い");
    }
  }
}

// ── 🔴 ⑥ 手札側（公開ドローだけは守る）────────────────────────────
{
  const eng = 読む("src/card-effect-engine.js");
  const 定義 = /function 捨てられる手札\(player\) \{\s*\n\s*return getHandTokens\(player\)\.filter\(\(t\) => isTargetableToken\(t\)\);/;
  if (定義.test(eng)) OK("エンジンの『捨てられる手札』がトークンで判定している");
  else NG("エンジンの『捨てられる手札』が無い／トークンで判定していない");
  const 使用 = (eng.match(/捨てられる手札\(/g) || []).length - 1;
  console.log("  ⓘ エンジンで『捨てられる手札』を使っている所: " + 使用 + " か所");
  if (使用 >= 13) OK("捨てる／渡す動詞が、全部そこを通っている（13 か所以上）");
  else NG("『捨てられる手札』が " + 使用 + " か所でしか使われていない（13 か所以上のはず）");
  const 数える = (eng.match(/getHandTokens\([^)]*\)\.length/g) || []).length;
  console.log("  ⓘ 枚数を『全部の手札』で数えている所: " + 数える + " か所");
  if (数える >= 5) OK("枚数は今までどおり全部の手札で数えている（裁定: 枚数としては数える）");
  else NG("枚数を全部の手札で数えている所が " + 数える + " か所しかない（裁定と食い違う）");
}

// ── 🔴 ⑦ main.js の「手札から捨てる／奪う」も判定を通す ──────────────
{
  const 的 = [
    ["requestOpponentHandRitualPick", "相手の手札から1枚奪う"],
    ["requestOpponentHandRitualMultiPick", "相手の手札から複数奪う"],
    ["swapHandCardWithOpponentForEffect__inner", "手札の入れ替えで渡す札"],
    ["runSlumOfficialDiscardTask", "スラム上がりの役人"],
    ["runDiscardDownToTask", "N枚以下になるように捨てる"],
    ["runDiscardWholeHandOrderedTask", "手札をすべて捨てる（順を選ぶ）"],
  ];
  let 穴2 = 0;
  for (const [名, 説明] of 的) {
    const i = 行.findIndex((l) => new RegExp("^(?:async )?function " + 名 + "\\s*\\(").test(l));
    if (i < 0) { NG(名 + " が見つからない（名前が変わった？）"); 穴2++; continue; }
    let j = i + 1;
    for (; j < 行.length; j++) if (/^(?:async )?function [A-Za-z0-9_]+\s*\(/.test(行[j])) break;
    const 本体 = 行.slice(i, j).join("\n");
    if (!/isTargetableToken/.test(本体)) { NG("src/main.js:" + (i + 1) + " " + 名 + "（" + 説明 + "）が判定を通していない"); 穴2++; }
  }
  if (穴2 === 0) OK("手札から捨てる／奪う " + 的.length + " か所とも判定を通している");
}

if (落ちた > 0) {
  console.error("\n🔴 " + 落ちた + " 件。`src/untargetable-cards.js` の isTargetableToken(トークン) を通してください。");
  process.exit(1);
}
console.log("✅ 問題なし（判定の持ち主は1つ・読む側2ファイル・委任タスク " + 見た + " 個とも守られている）");
