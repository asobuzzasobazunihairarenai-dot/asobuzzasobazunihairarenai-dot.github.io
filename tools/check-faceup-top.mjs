// 🔴【#995・続き1033】「場の表向きのカード」を対象にする所が、１番上の原則を守っているか見張る。
//
// なぜ在るか:
//   報告「2枚白カードが発動してました。」（#995）の正体は、白の意思の覚醒が
//   **積みの下に埋まった表向きの札まで対象にしていた**ことだった。
//   カードの補足説明は「カードの下にある表向きのカードは対象ではない。（１番上の原則）」。
//   到達効果と手札効果の**2か所が同じ数え方を書き写していた**ので、2か所とも間違っていた。
//   ⇒ 今後「表向きのカードを対象にする」効果を足す時に同じ間違いをしないよう、
//     **盤面の表向きを positive に見ている行**を全部拾って、
//     ①一番上を取る助け（findTopCardAtCell / getFaceUpTopCardsOnBoard）を使っているか
//     ②でなければ**理由つきで下の表に載っているか**を確かめる。
//
// 直し方（落ちた時）:
//   - 効果の対象を選ぶ行なら → `getFaceUpTopCardsOnBoard()` を使う（各マス1枚・一番上だけ）。
//   - 対象選びではない（枚数を数える／1枚のトークンを見る／公開情報かの判定 等）なら
//     → 下の 例外 に **理由を20字以上**書いて足す。書けないなら、たぶん直す方が正しい。
//
// ⚠ 見るのは「positive な faceUp」だけ（`!t.faceUp` ＝裏向きを探す行は対象外）。
// ⚠ 行の文面を鍵にしているので、**コードを書き換えたら表の方も直す**（古い行は下で名指しする）。

import fs from "node:fs";
import path from "node:path";

const 根 = process.cwd();
const 助けの名 = ["findTopCardAtCell", "getFaceUpTopCardsOnBoard", "findTopCardAt("];

// 記録だけのファイル（お知らせ・対処済みの名簿・カードの文）は見ない。
const 見ないファイル = new Set([
  "changelog.js",
  "handled-bug-reports.js",
  "card-text.ja.js",
  "card-text.en.js",
  "bug-report-thanks.js",
]);

const 例外 = [
  {
    file: "src/cpu-brain.js",
    行: '(t) => t.kind === "card" && t.cardId === cardId && t.faceUp && t.location?.zone === "cell" && t.location.row === 3 && t.location.col === 3',
    理由: "CPUが【状況】カードが中央で効いているかを見る所。効果の対象を選んでいるのではなく、場に出ている状況の読み取り。",
  },
  {
    file: "src/cpu-brain.js",
    行: '(t) => t.kind === "card" && t.cardId === cardId && t.faceUp && t.location?.zone === "cell"',
    理由: "CPUが特定の札が場に表向きで出ているかを見る所。裏向きは非公開情報なので数えない、という意図でこの形。対象選びではない。",
  },
  {
    file: "src/cpu-brain.js",
    行: '(loc.zone === "cell" && t.faceUp) ||',
    理由: "CPUが『誰でも見えている札』を数えて山札の残りを推測する所。埋まった表向きも一度は全員が見ているので、知っていて正しい。",
  },
  {
    file: "src/cpu-brain.js",
    行: '(t) => t.kind === "card" && t.location.zone === "cell" && t.faceUp && 相手の要る色.has(getCardDefinition(t.cardId)?.color)',
    理由: "神鳴・ワイナウエアで壊す価値があるかのCPUの値踏み。埋まっている表向きが在るマスも『積まれている＝壊す価値がある』ので、一番上に絞らない方が実態に合う。",
  },
  {
    file: "src/main.js",
    行: "if (!token || token.faceUp || token.location?.zone !== \"cell\") return;",
    理由: "1枚のトークンが裏から表に変わった時だけカメラを寄せる判定。盤面から対象を集めている所ではない。",
  },
  {
    file: "src/main.js",
    行: '(tk) => tk.kind === "card" && hasShikijaDial(tk.cardId) && tk.faceUp && tk.location.zone === "cell"',
    理由: "志炎者が2枚以上表向きに出た時、いちばん新しい1枚だけ残して他を裏返す所。積みの上下ではなく『表向きで場に在るか』で決める設計（続き1005）。",
  },
  {
    file: "src/main.js",
    行: 'const wasPublic = token.location.zone === "cell" || token.location.zone === "lock" ? token.faceUp : false;',
    理由: "掴んだ1枚が公開されていたかを控える所。掴めるのは一番上だけなので、そもそも埋まった札は来ない。",
  },
  {
    file: "src/untargetable-cards.js",
    行: 'if (zone === "cell") return !!token.faceUp; // 盤面は表裏そのまま',
    理由: "1枚のトークンの中身が公開情報かを決める所。埋まっていても表向きなら中身は見られているので、これで正しい。",
  },
];

const 鍵 = (f, l) => f + " ||| " + l.replace(/\s+/g, " ").trim();
const 例外の鍵 = new Map();
for (const e of 例外) {
  if (!e.理由 || e.理由.length < 20) {
    console.error("NG 例外の理由が短すぎる（20字以上）: " + e.file + " / " + e.行.slice(0, 60));
    process.exit(1);
  }
  例外の鍵.set(鍵(e.file, e.行), false);
}

const 行たち = [];
for (const f of fs.readdirSync(path.join(根, "src"))) {
  if (!f.endsWith(".js") || 見ないファイル.has(f)) continue;
  const 本文 = fs.readFileSync(path.join(根, "src", f), "utf8").split(/\r?\n/);
  本文.forEach((l, i) => 行たち.push({ file: "src/" + f, n: i + 1, l, 全体: 本文 }));
}

const 悪い = [];
for (const r of 行たち) {
  if (!/faceUp/.test(r.l)) continue;
  if (!/"cell"/.test(r.l)) continue;
  // トークンを作っている（`{ faceUp: … }` の形）だけ外す。
  // ⚠ ただの `/faceUp\s*:/` にすると**三項演算子の `? token.faceUp : false` まで外れる**
  //   （実際に main.js の1行を見逃していた）ので、直前が `{` か `,` の時だけ。
  if (/[{,]\s*faceUp\s*:/.test(r.l)) continue;
  // positive な faceUp が残るか（`!t.faceUp` だけの行は裏向き探しなので対象外）。
  // ⚠ `!!token.faceUp`（二重否定）は positive なので外さない。
  const 否定を外した = r.l.replace(/(?<!!)!\s*[\w.?[\]]*faceUp/g, "");
  const positive = /faceUp/.test(否定を外した);
  if (!positive) continue;

  // 近く（±4行）に一番上を取る助けが在れば合格
  const 近く = r.全体.slice(Math.max(0, r.n - 5), r.n + 4).join("\n");
  if (助けの名.some((h) => 近く.includes(h))) continue;

  const k = 鍵(r.file, r.l);
  if (例外の鍵.has(k)) {
    例外の鍵.set(k, true);
    continue;
  }
  悪い.push(r);
}

let だめ = 0;
for (const r of 悪い) {
  console.error(
    "NG " + r.file + ":" + r.n + " 盤面の表向きを対象にしているのに、一番上を取る助けも例外の理由も無い\n    " + r.l.trim().slice(0, 140)
  );
  だめ++;
}
for (const [k, 当たった] of 例外の鍵) {
  if (!当たった) {
    console.error("NG 例外の表に、src から消えた行が残っている（表を直すこと）\n    " + k.slice(0, 170));
    だめ++;
  }
}

if (だめ > 0) {
  console.error("");
  console.error("→ 効果の対象を選ぶ行なら getFaceUpTopCardsOnBoard() を使う（各マス一番上だけ）。");
  console.error("→ 対象選びでないなら tools/check-faceup-top.mjs の 例外 に理由を20字以上書いて足す。");
  process.exit(1);
}
console.log("OK 盤面の表向きの対象は " + 例外.length + " 件の例外以外すべて１番上の原則を通している");
