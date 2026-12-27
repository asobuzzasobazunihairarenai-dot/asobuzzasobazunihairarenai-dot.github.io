// src/style.css の機械的な検査。
//
// 【なぜ道具にしたか・続き619】これまで毎回**手で**走らせていた（「CSSブレース平衡」）。
// 人が覚えている限り動く検査は、忘れた回に静かに通ってしまう。GitHub Actions からも
// 同じものを走らせるため、`node tools/check-css.mjs` の形に出した。
//
// 見るもの:
//   ① { } の数が合っているか（置換スクリプトで塊を壊した時にいちばん先に出る症状）
//   ③ **プレイヤーが動かせる大きさの「既定値」が3か所で一致しているか**（続き640）
//      🔴 既定値は **style.css 末尾の :root ブロック**（実際の見た目を決める）・
//      **admin.js のつまみの default**（管理者モードの「戻す」が使う）・
//      **card-preview-size.js の定数**（オプションの行ごとの「戻す」が使う）の3か所にある。
//      ズレると「戻す」を押した時に既定と違う値へ戻る＝続き608（🔊の戻すが既定より大きい）・
//      続き627（勝利BGMの既定）で**実際に2回起きた**事故。人が3か所を見比べるのは無理なので
//      機械で照合する。
//   ② `max-height` に `vh` を使っていないか
//      🔴 **このアプリで `vh` は「画面の高さ」ではない。** 画面全体が 1600x900 の
//      ステージを縮めて描く作りなので、body の中では **1vh = 4.30 ステージpx**
//      （iPhone 横持ちの実測）＝ `100vh` がステージの高さ900のうち430しかカバーしない。
//      続き613 で `max-height: Nvh` を25か所すべて rem に直したので、**ここが0であることを
//      これからも保ちたい**。新しく書かれたらこの検査が落ちる。
//      ⚠ `width: min(Nrem, Mvw)` の形は**多くの場合 rem 側が勝つので実害が無い**（続き613 で
//      69件を「触らない」と判断した）。だから **vw は禁止していない**。`height: Nvh` も、
//      実寸を決めている所が残っているので今回は対象外（続き613 の申し送り）。
//
// 終了コード: 0=合格 / 1=問題あり / 2=検査そのものが失敗（探し方が空振り）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ⚠ **今いるフォルダ（cwd）に頼らない。** リポジトリのどこから走らせても、CI から走らせても
// 同じファイルを見るように、この検査ファイル自身の位置から辿る。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.join(HERE, "..", "src", "style.css");
const SHOW = "src/style.css"; // 人に見せる名前
let src;
try {
  src = fs.readFileSync(FILE, "utf8");
} catch (e) {
  console.error("❌ " + SHOW + " を読めない: " + e.message);
  process.exit(2);
}
if (src.length < 10000) {
  // 探し方が空振りして「0件＝合格」になるのを防ぐ（続き593 と同じ考え方）。
  console.error("❌ " + SHOW + " が短すぎる（" + src.length + "文字）。検査が当たっていない疑い。");
  process.exit(2);
}

// コメントを外してから数える（コメントの中の { } を数えないため）
const noComments = src.replace(/\/\*[\s\S]*?\*\//g, "");
const open = (noComments.match(/\{/g) || []).length;
const close = (noComments.match(/\}/g) || []).length;

const problems = [];
if (open !== close) problems.push("{ が " + open + " 個・} が " + close + " 個で合っていない");

// max-height に vh（コメントは外した状態で探す）
// ⚠ **`\bvh\b` と書いてはいけない（続き619 で実際に空振りした）。** `90vh` の「0」と「v」は
// どちらも単語文字なので、その間に単語境界が無く、一致しない＝**落ちるべき時に落ちない検査**に
// なる。わざと `max-height: 90vh` を混ぜる A/B をやって初めて気づいた。
// 「数字のすぐ後ろの vh」を探す形にする。`calc(100vh - 2rem)` のような書き方も拾える。
// 🔴【続き967】ただし **`var(--stage-scale)` で割っている形は通す。**
//   この検査が心配しているのは「vh を画面の高さだと思って書くと、ステージの縮みのぶん
//   足りなくなる」こと。倍率で割るのは**まさにその取り違えを打ち消す書き方**で、
//   割った結果は本当に画面基準になる（続き967 の縦向きの報告画面で実測）。
//   ⚠ 素の vh は今までどおり落とす（A/B で確かめている）。
const 倍率で割っているか = (line) => line.includes("var(--stage-scale");
const vhLines = [];
let 倍率で割ったvh = 0;
noComments.split(/\r?\n/).forEach((line, i) => {
  if (!/max-height\s*:[^;]*[0-9.]vh\b/.test(line)) return;
  if (倍率で割っているか(line)) { 倍率で割ったvh += 1; return; }
  vhLines.push(i + 1 + ": " + line.trim());
});
if (vhLines.length) {
  problems.push(
    "max-height に vh を使っている " + vhLines.length + " 件（ステージ基準の rem で書く。"
      + "56.25rem がステージの高さ＝100vh 相当）:\n    " + vhLines.join("\n    ")
  );
}

// ③ 既定値が3か所で一致しているか（上の説明参照）
const DEFAULT_TRIPLES = [
  { cssVar: "--card-preview-size", jsConst: "DEFAULT_CARD_PREVIEW_SIZE" },
  { cssVar: "--card-arrival-modal-size", jsConst: "DEFAULT_CARD_ARRIVAL_SIZE" },
];
const CPS_FILE = path.join(HERE, "..", "src", "card-preview-size.js");
const ADMIN_FILE = path.join(HERE, "..", "src", "admin.js");
let cpsSrc;
let adminSrc;
try {
  cpsSrc = fs.readFileSync(CPS_FILE, "utf8");
  adminSrc = fs.readFileSync(ADMIN_FILE, "utf8");
} catch (e) {
  console.error("❌ 既定値の照合に必要なファイルを読めない: " + e.message);
  process.exit(2);
}
for (const { cssVar, jsConst } of DEFAULT_TRIPLES) {
  // CSS: **最後の**宣言を採る。同じ詳細度の :root 宣言は後に書かれた方が勝つので、
  // ファイル末尾のまとめブロックが実際の既定値（style.css のそのブロックのコメント参照）。
  const cssMatches = [...noComments.matchAll(new RegExp(cssVar + "\\s*:\\s*([0-9.]+)rem", "g"))];
  const jsMatch = new RegExp("export const " + jsConst + "\\s*=\\s*([0-9.]+)\\s*;").exec(cpsSrc);
  const adminMatch = new RegExp('key:\\s*"' + cssVar + '"[^}]*?default:\\s*([0-9.]+)').exec(adminSrc);
  if (!cssMatches.length || !jsMatch || !adminMatch) {
    // 探し方が空振りしている＝「一致していた」ではない。黙って合格にしない。
    console.error(
      "❌ " + cssVar + " の既定値を見つけられなかった（css=" + cssMatches.length
        + " js=" + Boolean(jsMatch) + " admin=" + Boolean(adminMatch) + "）。検査が当たっていない疑い。"
    );
    process.exit(2);
  }
  const cssVal = parseFloat(cssMatches[cssMatches.length - 1][1]);
  const jsVal = parseFloat(jsMatch[1]);
  const adminVal = parseFloat(adminMatch[1]);
  if (!(cssVal === jsVal && jsVal === adminVal)) {
    problems.push(
      cssVar + " の既定値が3か所で食い違っている: style.css(末尾の:root)=" + cssVal
        + " / src/admin.js(つまみのdefault)=" + adminVal
        + " / src/card-preview-size.js(" + jsConst + ")=" + jsVal
    );
  }
}


// ④ 宝石の駒（1st EDITION）の陰影が、立方体の駒のCSSと同じ光の当たり方か。
//    🔴 続き677 の実害: jewelFacetShade の ny の符号を逆に書いていて、
//    **宝石だけ手前が暗く奥が明るい**（立方体と逆）という当たり方になっていた。
//    しかも同時に表裏も裏返っていて内側を見ていたため、**目で見ても気づけなかった**。
//    ⇒ style.css の .piece-wall-* の brightness と式を毎回突き合わせる。
const 壁 = [
  { 名: '手前', cls: 'piece-wall-front', n: [0, 1, 0], 既定: 1 },
  { 名: '奥', cls: 'piece-wall-back', n: [0, -1, 0] },
  { 名: '右', cls: 'piece-wall-right', n: [1, 0, 0] },
  { 名: '左', cls: 'piece-wall-left', n: [-1, 0, 0] },
  { 名: '上面', cls: 'piece-top', n: [0, 0, 1], 既定: 1 },
];
const { jewelFacetShade } = await import('../src/jewel-piece-shape.js');
let 宝石照合 = 0;
for (const w of 壁) {
  // 🔴 **行頭で探す**（続き648）。`body.pieces-interaction-hidden .piece-wall-back {` のような
  //    別の規則が先に当たると、まったく違う塊を読んでしまう。
  const 頭 = src.indexOf("\n." + w.cls + " {");
  if (頭 < 0) {
    console.error('❌ style.css に .' + w.cls + ' が無い。検査が当たっていない疑い。');
    process.exit(2);
  }
  const 塊 = src.slice(頭, src.indexOf('}', 頭));
  const m = /filter:\s*brightness\(([0-9.]+)\)/.exec(塊);
  const css値 = m ? parseFloat(m[1]) : w.既定;
  if (!Number.isFinite(css値)) {
    console.error('❌ .' + w.cls + ' の brightness を読めなかった。検査が当たっていない疑い。');
    process.exit(2);
  }
  // きらめき（上＋手前だけに乗る演出）を除いた素の値で比べる。
  const [nx, ny, nz] = w.n;
  const kz = nz >= 0 ? 0.325 * nz : 0.1 * nz;
  const 素 = 0.675 + 0.125 * nx + 0.325 * ny + kz;
  if (Math.abs(素 - css値) > 1e-9) {
    problems.push(
      '宝石の陰影が立方体のCSSと合っていない: ' + w.名 + '（.' + w.cls + '） CSS=' + css値
        + ' / 式=' + 素.toFixed(4) + '（src/jewel-piece-shape.js の jewelFacetShade）'
    );
  }
  // 式そのものが書き換わっていないかも見る（上の素の値は検査側の写しなので）。
  const 実 = jewelFacetShade(nx, ny, nz);
  if (実 + 1e-9 < 素) {
    problems.push('宝石の陰影の式が ' + w.名 + ' で暗くなっている: ' + 実.toFixed(4) + ' < ' + 素.toFixed(4));
  }
  宝石照合++;
}
// 🔴【2026-11-14・続き704】**2枚目の CSS（src/ui-v2.css）も見る。**
//   試作の見た目は全部あちらに書いており、**何も検査が当たっていなかった**。
//   ブレースが1つ合わないだけで**そのファイルの規則が丸ごと効かなくなる**ので、
//   平衡と `vh` だけは同じ目で見る（既定値の照合・宝石の式は style.css だけの話）。
//   ⚠ 中身が増えても落ちない形にしてある（短すぎる時だけ「当たっていない疑い」で止める）。
const V2 = path.join(HERE, "..", "src", "ui-v2.css");
const V2SHOW = "src/ui-v2.css";
let v2開 = 0;
let v2閉 = 0;
try {
  const v2src = fs.readFileSync(V2, "utf8");
  if (v2src.length < 2000) {
    console.error("❌ " + V2SHOW + " が短すぎる（" + v2src.length + "文字）。検査が当たっていない疑い。");
    process.exit(2);
  }
  const v2n = v2src.replace(/\/\*[\s\S]*?\*\//g, "");
  v2開 = (v2n.match(/\{/g) || []).length;
  v2閉 = (v2n.match(/\}/g) || []).length;
  if (v2開 !== v2閉) problems.push(V2SHOW + ": { が " + v2開 + " 個・} が " + v2閉 + " 個で合っていない");
  // ステージ（1600x900）は画面に合わせて縮むので、vh は「画面の高さ」ではない（続き613）。
  for (const m of v2n.matchAll(/max-height:[^;}]*vh/g)) {
    problems.push(V2SHOW + ": max-height に vh を使っている（" + m[0].trim().slice(0, 40) + "）");
  }
} catch (e) {
  console.error("❌ " + V2SHOW + " を読めない: " + e.message);
  process.exit(2);
}

// 🔴【2026-11-14・#634】backdrop-filter の宣言の数を見張る。
//   墜落（10回）を別の角度から測って分かったこと: **全画面の backdrop-filter は
//   「後ろを写し取ってから掛ける」ので、どの計器にも写らないバッファを数枚持つ**
//   （実測で名目11.3MB・iOS の実費はその2〜3倍）。
//   crash-blackbox.js の BACKDROP_SELECTORS は**要素を名指しで**数えているので、
//   CSS に新しい backdrop-filter が増えると**黙って数え落とす**。
//   ⇒ 宣言の行数が変わったら落として、一覧の更新を促す。
{
  const 宣言 = [];
  for (const [i, line] of src.split(/\r?\n/).entries()) {
    if (!/backdrop-filter:/.test(line)) continue;
    if (/:\s*none/.test(line)) continue; // 打ち消しは数えない
    if (/@supports/.test(line)) continue; // 機能の問い合わせは宣言ではない
    宣言.push(i + 1);
  }
  // 【続き715】勝利演出の幕（.vic-veil）の全画面 backdrop-filter を外した（2行減った）。
  const 想定 = 4; // 4か所（いまは -webkit- 付きで2行になるものは無い）
  if (宣言.length !== 想定) {
    problems.push(
      SHOW + ": backdrop-filter の宣言が " + 宣言.length + " 行（想定 " + 想定 + "）。"
        + "行 " + 宣言.join(",") + "。src/crash-blackbox.js の BACKDROP_SELECTORS と"
        + " この想定値を一緒に直すこと（#634 の計器が数え落とす）"
    );
  }
}

// 🔴【2026-11-15・続き721】「戻る」の一覧が2枚の CSS でズレていないか見張る。
//   ユーザー指摘「ショップ画面の左上の戻るボタンテクスチャがないよ」の正体は、
//   **ui-v2.css の真鍮の一覧に、存在しない id が3つ書かれていた**こと
//   （#settings-back / #shop-back / #my-deck-list-back）。
//   🔴 **存在しない id は何のエラーも出さずに黙って無視される**ので、
//     「書いたのに効かない」が静かに残る。しかも続き717 では style.css の側で
//     **同じ事故（#deck-viewer-back の加え忘れ）**を起こしている。
//   ⇒ 正は style.css の「大きさの一覧」。ui-v2.css の真鍮の一覧がそれと
//     **同じ集合**であることを機械で突き合わせる。
{
  const v2 = fs.readFileSync(V2, "utf8");
  const 取る = (src, re, what) => {
    const m = src.match(re);
    if (!m) { problems.push(what + " の『戻る』の一覧が見つからない（目印が変わった？）"); return null; }
    return [...m[0].matchAll(/#([a-z0-9-]+-back)/g)].map((x) => x[1]).sort();
  };
  const 正 = 取る(src, /#changelog-back,[\s\S]*?#options-menu-back \{/, SHOW);
  const 真鍮 = 取る(v2, /body\.ui-v2 #changelog-back,[\s\S]*?-back \{/, V2SHOW);
  if (正 && 真鍮) {
    const 足りない = 正.filter((x) => !真鍮.includes(x));
    const 余り = 真鍮.filter((x) => !正.includes(x));
    if (足りない.length || 余り.length) {
      problems.push(
        "「戻る」の一覧が2枚の CSS で食い違っている。"
          + (足りない.length ? V2SHOW + " に足りない: " + 足りない.join(",") + "。" : "")
          + (余り.length ? V2SHOW + " にだけ在る（存在しない id の疑い）: " + 余り.join(",") + "。" : "")
          + "両方の一覧を一緒に直すこと"
      );
    }
    // 🔴 そもそも**本当にその id が在るか**も見る（両方の一覧に同じ綴り間違いを
    //   書いてしまえば上の照合は通ってしまうため）。
    const html = fs.readFileSync(path.join(HERE, "..", "index.html"), "utf8");
    const js = fs.readdirSync(path.join(HERE, "..", "src"))
      .filter((f) => f.endsWith(".js"))
      .map((f) => fs.readFileSync(path.join(HERE, "..", "src", f), "utf8"))
      .join(" ");
    const 無い = 正.filter((id) => !html.includes(id) && !js.includes(id));
    if (無い.length) problems.push("「戻る」の一覧に、どこにも無い id が在る: " + 無い.join(","));
  }
}


// 🔴【#845・#854・続き880】**カードの枠を入れる箱は `align-self: flex-start` を持つ。**
//   横並びの flex は既定で高さいっぱいに伸びる（align-items: stretch）ので、右の列の文が
//   長い札では箱が縦へ伸びて**正方形でなくなる**。枠の絵は cover なので横が切り落とされ、
//   「illustration : YGM」の頭が消え、題名と ONLY の印が重なる（実測 比 0.821）。
//   ⚠ `aspect-ratio: 1/1` だけでは守れない（stretch の高さが勝つ）。
//   ⓘ 2026-11-10・B-4 で `.card-note-image` に入れた直しが、続き721 で図鑑の札へ写した時に
//     **この1語だけ落ちた**。同じ穴を3回掘らないよう、2か所を名指しで見張る。
{
  const 四角い = /align-self:\s*flex-start/;
  const 比 = /aspect-ratio:\s*1\s*\/\s*1/;
  // ① 補足モーダル（style.css の規則）
  const m = src.match(/\.card-note-image\s*\{[^}]*\}/);
  if (!m) problems.push(SHOW + " に .card-note-image の規則が見つからない（目印が変わった？）");
  else if (!四角い.test(m[0])) problems.push(SHOW + " の .card-note-image に align-self: flex-start が無い（縦へ伸びて正方形でなくなる）");
  else if (!比.test(m[0])) problems.push(SHOW + " の .card-note-image に aspect-ratio: 1 / 1 が無い");
  // ② 図鑑の札（じか書き。CSS ではなく JS に在るので、そちらを読む）
  const dv = fs.readFileSync(path.join(HERE, "..", "src", "deck-viewer.js"), "utf8");
  const 一行 = dv.split("\n").find((l) => 比.test(l) && l.includes("background-size: cover"));
  if (!一行) problems.push("src/deck-viewer.js にカードの枠の箱（aspect-ratio + cover）が見つからない（目印が変わった？）");
  else if (!四角い.test(一行)) problems.push("src/deck-viewer.js のカードの枠の箱に align-self: flex-start が無い（#845・#854 の形に戻る）");
}
// 🔴【続き919】**ロックエリアの重なりのずらしと、席ごとの回転は同じ transform に同居する。**
//   どちらかを別の所へ書くと、もう一方が**黙って消える**:
//     ・JS から `el.style.transform` を当てる → 回転が消えて席ごとの向きが壊れる
//     ・CSS からずらしを外す → 重なった札が全部同じ場所に戻って「1枚にしか見えない」
//   どちらもモックで実際に起こし、**絵を見ても気づけず**（4倍に拡大して初めて分かった）、
//   実測の方が先に嘘をついた。だから機械で見張る。
let 重なり照合 = 0;
{
  const 期待 = [
    { 名: ".lock-bottom .board-card", 回転: null, 軸: "縦" },
    { 名: ".lock-top .board-card", 回転: "rotate(0deg)", 軸: "縦" },
    { 名: ".lock-left .board-card", 回転: "rotate(90deg)", 軸: "横" },
    { 名: ".lock-right .board-card", 回転: "rotate(90deg)", 軸: "横" },
  ];
  if (!/--lock-stack-step:\s*\d/.test(src)) {
    problems.push(SHOW + " に --lock-stack-step の既定値が無い（ロックの重なりのずらし量）");
  }
  for (const e of 期待) {
    const 正規 = e.名.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = src.match(new RegExp(正規 + "\\s*\\{[^}]*\\}"));
    if (!m) { problems.push(SHOW + " に " + e.名 + " の規則が無い（目印が変わった？）"); continue; }
    const 本文 = m[0];
    if (!本文.includes("--lock-stack-step")) {
      problems.push(SHOW + " の " + e.名 + " に --lock-stack-step が無い（重なった札がずれず1枚にしか見えない）");
      continue;
    }
    // 🔴 向き: .lock-top と .lock-right は**エリア自身が rotate(180deg)** なので、
    //   画面で外側へ出すには local では逆。⇒ 上下＝縦に ＋ ／ 左右＝横に −。
    //   画面の向きで書いて、奥と右が**盤の内側**へ伸びたのが実害。
    const 縦 = /translate\(\s*0\s*,\s*calc\(var\(--stack-i[^)]*\)\s*\*\s*var\(--lock-stack-step\)\s*\)\s*\)/.test(本文);
    const 横 = /translate\(\s*calc\(var\(--stack-i[^)]*\)\s*\*\s*var\(--lock-stack-step\)\s*\*\s*-1\s*\)\s*,\s*0\s*\)/.test(本文);
    if (e.軸 === "縦" && !縦) problems.push(SHOW + " の " + e.名 + " のずらしが縦＋になっていない（盤の内側へ伸びる）");
    if (e.軸 === "横" && !横) problems.push(SHOW + " の " + e.名 + " のずらしが横−になっていない（盤の内側へ伸びる）");
    if (e.回転 && !本文.includes(e.回転)) {
      problems.push(SHOW + " の " + e.名 + " から " + e.回転 + " が消えている（席ごとのカードの向きが壊れる）");
    }
    重なり照合++;
  }
  // JS 側: ずらしは CSS 変数で渡し、transform には書かない。
  const mj = fs.readFileSync(path.join(HERE, "..", "src", "main.js"), "utf8");
  if (!mj.includes('setProperty("--stack-i"')) {
    problems.push("src/main.js が --stack-i を渡していない（重なった札がずれない）");
  }
  const 塊 = mj.match(/const isLockStack[\s\S]{0,2000}?badgeHost\.appendChild\(badge\);/);
  if (!塊) problems.push("src/main.js に重なりのずらしの塊（isLockStack 〜 badgeHost）が見つからない（目印が変わった？）");
  else if (/\.style\.transform\s*=/.test(塊[0])) {
    problems.push("src/main.js の重なりのずらしが style.transform を書いている（CSS の席ごとの回転が消える）");
  }
}

// ── ⑤ 🔴🔴【続き941】案内板の中の箱に position: fixed を書かない ───────────────
//   ユーザー報告「オンライン対戦で、右下に今まで出てた**〇〇のターンです**的なやつが
//   出なくなってる」。正体は v2 の規則が `position: fixed` で上端中央へ移していたこと——
//   ところが親（#phase-guide-bar）は **transform を持っている**ので、`fixed` は画面ではなく
//   **その親を基準**に置かれる。結果 y=754 になり、**body { overflow: clip }（高さ720）の外**へ
//   出て、まるごと刈り取られていた。**v2 が既定になってから、一度も画面に出ていなかった。**
//   ⚠ 同じ罠は `#phase-guide-bar` の中の要素すべてに当たる（スキップ・マイデッキ・ターン表示）。
//   ⚠ 上端へ移したいなら、`fixed` では届かない——**箱を案内板の外（body 直下）へ動かす**こと
//     （#turn-hint-bar が body 直下なのはこの理由）。
{
  const 案内板の子 = [
    "#phase-automation-turn-status",
    "#phase-automation-skip-button",
    "#phase-automation-mydeck-button",
  ];
  // ⚠ 変数名は当てずっぽうで書かない（最初 css / v2css と書いて落ちた）。
  // 🔴 **コメントを落としてから見る。** 最初そのまま見たら、規則の中のコメント
  //   「#phase-guide-bar（position:fixed）」を拾って**嘘の指摘**が出た（続き762・811 と同じ家族）。
  const コメント無し = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
  const v2本文 = コメント無し(fs.readFileSync(path.join(HERE, "..", "src", "ui-v2.css"), "utf8"));
  for (const [名, 本文] of [[SHOW, noComments], [V2SHOW, v2本文]]) {
    for (const 的 of 案内板の子) {
      // その id を名指しする規則の本体を全部見る
      const 正 = new RegExp("[^{}]*" + 的.replace("#", "#") + "[^{}]*\\{([^}]*)\\}", "g");
      for (const m of 本文.matchAll(正)) {
        if (/position\s*:\s*fixed/.test(m[1])) {
          problems.push(
            名 + " の " + 的 + " に position: fixed がある"
              + "（親の #phase-guide-bar に transform があるので画面基準にならず、body の clip の外へ出て消える＝続き941 の実害）"
          );
        }
      }
    }
  }
}

// 🔴【続き1211】**注釈の途中に「*/」を書くと、直後の規則が丸ごと無視される。**
//   「final-lock-approval-*/ timer-…」と書いた覚え書きがその場で閉じ、続きの日本語が選択子の一部になって、
//   自動処理の承認の帯が画面の外（ページのいちばん下）に置かれたままだった。エラーは出ない。
for (const 名 of ["style.css", "ui-v2.css"]) {
  const 残り = fs.readFileSync(path.join(HERE, "..", "src", 名), "utf8").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  for (const m of 残り.matchAll(/([^{};]+)\{/g)) {
    if (/\*\/|[。、「」（）]/.test(m[1])) {
      problems.push(名 + ":" + 残り.slice(0, m.index + m[1].search(/\S/)).split("\n").length + " 注釈が途中で閉じていて、次の規則が効いていない: " + m[1].trim().slice(0, 50));
    }
  }
}

if (problems.length) {
  console.error("❌ CSS に問題 " + problems.length + " 件");
  for (const p of problems) console.error("  ・" + p);
  process.exit(1);
}
console.log(
  "✅ 問題なし（" + SHOW + " / ブレース " + open + "対" + close + "・max-height の素の vh 0件（倍率で割った形 " + 倍率で割ったvh + " 件は通す）・"
    + "既定値の3か所照合 " + DEFAULT_TRIPLES.length + "件・宝石の陰影 " + 宝石照合 + "面"
    + "・ロックの重なり " + 重なり照合 + "辺"
    + " ／ " + V2SHOW + " / ブレース " + v2開 + "対" + v2閉 + "）"
);
