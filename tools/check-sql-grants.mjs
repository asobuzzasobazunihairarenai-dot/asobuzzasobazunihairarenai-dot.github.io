#!/usr/bin/env node
// SQLの関数の「開けっぱなし」を見張る（続き862）。
//
// 🔴 なぜ要るか: このファイルには `revoke execute on function ... from public;` が58か所あるが、
//    あれは **anon / authenticated を1つも止めていない**。Supabase は新しい関数へ既定で
//    その2つの役へ EXECUTE を付けるので、public から revoke しても残る。
//    ⇒ 「revoke from public を書いたから閉じた」と思い込むのが、いちばん起こりやすい事故。
//    実際 so7_ranked_apply_delta（security definer・引数に他人の uuid を取る＝誰のランクでも
//    書き換えられる）が、公開されている anon キーだけで呼べる状態で長く置かれていた。
//
// 見る決まりは1つだけ:
//   revoke ... from public が在る関数は、次のどちらかでなければならない。
//     ① `grant execute ... to authenticated;` が在る  ＝ 意図して開けてある（中で誰かを検める）
//     ② `revoke execute ... from anon, authenticated;` が在る ＝ 本当に閉じてある
//   どちらも無い＝「閉じたつもりで開いている」。
//
// ⚠ ②を足す前に、その関数が**クライアントから1度も呼ばれていない**ことを確かめること
//   （src/*.js の rpc 名で grep）。呼ばれているのに閉じると機能が丸ごと止まる。
// ⚠ 逆に①が在る関数は閉じてはいけない。管理者用RPC（so7_ranked_admin_apply_delta など）は
//   「authenticated に開けて、関数の中でメールを検める」形が意図。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const 道 = path.join(ROOT, "supabase_setup_so7.sql");

function 読む() {
  return fs.readFileSync(道, "utf8").replace(/\r\n/g, "\n");
}

// 署名（関数名＋引数の型）を鍵にする。`grant  execute`（空白2つ）のような揺れに当たること。
function 鍵(行) {
  const m = 行.match(/on\s+function\s+([a-z0-9_]+\s*\([^)]*\))/i);
  return m ? m[1].replace(/\s+/g, " ").trim() : null;
}

function 集める(s) {
  const 表 = new Map();
  const 行たち = s.split("\n");
  for (let i = 0; i < 行たち.length; i++) {
    const t = 行たち[i].trim();
    if (!/^(grant|revoke)\s+execute\s+on\s+function/i.test(t)) continue;
    const k = 鍵(t);
    if (!k) continue;
    if (!表.has(k)) 表.set(k, { pub: 0, grantAuth: false, revAuth: false });
    const r = 表.get(k);
    const revoke = /^revoke\s/i.test(t);
    if (revoke && /from\s+public\s*;?$/i.test(t)) r.pub = i + 1;
    if (!revoke && /to\s+(anon\s*,\s*)?authenticated\s*;?$/i.test(t)) r.grantAuth = true;
    if (revoke && /from\s+anon\s*,\s*authenticated\s*;?$/i.test(t)) r.revAuth = true;
  }
  return 表;
}

const s = 読む();
const 表 = 集める(s);
const 対象 = [...表.entries()].filter(([, r]) => r.pub);

const 穴 = [];
const お金の穴 = [];

// 🔴🔴【続き924】**お金を書き換える関数が、金額を引数で受け取っていないか。**
//   続き923 で数えたら4件がそうなっていて、とくに so7_award_cpu_win は上限も回数制限も
//   無かった（公開されている鍵だけで、いくらでもセヴルを増やせた）。so7_purchase_item は
//   値段が引数で、0セヴルで何でも買えた。
//   ⇒ **残高（so7_user_currency.balance）を書き換える関数は、金額を引数に取らない。**
//     金額は関数の中の定数か、サーバーの表（so7_shop_prices）から引く。
//   ⚠ 例外は管理者用の1件だけ（中でメールを検めている）。名簿に**理由つきで**書く。
{
  const 金額を取ってよい = new Map([
    [
      "so7_admin_grant_currency",
      "管理者だけが使う手動の付与。関数の中でメールを検めている（so7_is_admin）。",
    ],
    [
      "so7_claim_daily_login_bonus",
      "🔴【続き1016】**署名に p_amount が在るが、中では見ていない**（金額はサーバーの定数 20）。" +
        "残しているのは、利用者の端末のキャッシュに生きている古いアプリが { p_amount: 20 } を渡して" +
        "呼ぶため——署名を変えると、その端末でボーナスが丸ごと出なくなる（続き423 の教訓）。" +
        "⚠ この名簿から外したくなった時は、先にアプリ側の呼び方を引数なしへ戻すこと。",
    ],
    [
      "so7_ranked_apply_delta",
      "ランクの増減。**クライアントからは呼べない**（続き862 で anon/authenticated から revoke 済み）。お金を書くのは p_delta ではなく季節の報酬（so7_ranked_season_reward が順位から決める）。",
    ],
  ]);
  const 残高を書く関数 = [];
  for (const m of s.matchAll(/create or replace function (so7_[a-z0-9_]+)\(([\s\S]*?)\)\s*\n\s*returns/g)) {
    const 名 = m[1];
    const 署名 = m[2];
    const 頭 = m.index;
    const 尻 = s.indexOf("\n$$;", 頭);
    const 本体 = 尻 > 頭 ? s.slice(頭, 尻) : s.slice(頭, 頭 + 4000);
    if (!/so7_user_currency[\s\S]*balance\s*(\+|-)/.test(本体)) continue;
    const 金額の引数 = [...署名.matchAll(/p_(amount|cost|bonus|delta|winner_bonus)\s+(int|integer|numeric|bigint|smallint)/g)].map(
      (x) => "p_" + x[1]
    );
    残高を書く関数.push({ 名, 金額の引数 });
  }
  if (残高を書く関数.length < 3) {
    console.error("❌ 検査そのものが怪しい: 残高を書き換える関数が " + 残高を書く関数.length + " 件しか取れなかった");
    process.exit(2);
  }
  // 🔴 同じ名前で古い定義と新しい定義が両方在る（全文は後が勝つ）ので、**最後の定義**だけを見る。
  const 最後 = new Map();
  for (const x of 残高を書く関数) 最後.set(x.名, x);
  let 見た = 0;
  for (const [名, x] of 最後) {
    見た++;
    if (x.金額の引数.length === 0) continue;
    if (金額を取ってよい.has(名)) continue;
    お金の穴.push(
      "お金を書き換える関数が金額を引数で受け取っている: " + 名 + "(" + x.金額の引数.join(", ") + ")" +
        "（中の定数か so7_shop_prices から引く。意図して開けるなら、この検査の 金額を取ってよい に**理由つきで**足す）"
    );
  }
  for (const [名, 理由] of 金額を取ってよい) {
    if (!最後.has(名)) お金の穴.push("金額を取ってよい の名簿に在るが、もう残高を書いていない: " + 名 + "（名簿から外す）");
    if (!理由 || 理由.length < 20) お金の穴.push("金額を取ってよい の理由が書かれていない: " + 名);
  }
  console.log("  ⓘ 残高を書き換える関数: " + 見た + " 件（金額を引数に取らないこと。例外 " + 金額を取ってよい.size + " 件）");

  // 🔴🔴【続き943】**残高を書き換える関数は、anon からも revoke する。**
  //   Supabase は新しい関数に**既定で anon / authenticated へ EXECUTE を付ける**ので、
  //   `revoke ... from public` だけでは **anon の明示の grant が残る**（続き862 で学んだ所）。
  //   実際、続き939・942 で足した2つがこの形で残っていた（本番の目録で見つけた）。
  //   ⚠ いまはどれも中で auth.uid() を見て弾くので**実害は無い**。閉じるのは、
  //     **次に誰かが uid の検めを忘れた時に、公開鍵だけで呼べる形にしないため**。
  //   ⚠ 例外の名簿は作らない（名簿は必ず古くなる）。閉じられない事情ができた時に、
  //     その時の理由つきで作る。
  {
    const 行たち = s.split(String.fromCharCode(10));
    let 閉じている = 0;
    for (const 名 of [...最後.keys()].sort()) {
      const 印 = "on function " + 名 + "(";
      let 最後の行 = null;
      let 行番 = 0;
      for (let i = 0; i < 行たち.length; i++) {
        const 小 = 行たち[i].trim().toLowerCase();
        if (!小.startsWith("revoke execute on function ")) continue;
        if (!小.includes(印)) continue;
        最後の行 = 行たち[i].trim();
        行番 = i + 1;
      }
      if (!最後の行) {
        お金の穴.push("残高を書き換える関数に revoke が1行も無い: " + 名);
        continue;
      }
      if (!/\banon\b/i.test(最後の行)) {
        お金の穴.push(
          "残高を書き換える関数が anon から閉じられていない: " + 名 + "（supabase_setup_so7.sql:" + 行番 + "）" +
            "。`from public;` を **`from public, anon;`** にする（Supabase の既定の grant が残るため）"
        );
        continue;
      }
      閉じている++;
    }
    console.log("  ⓘ そのうち anon からも閉じてある: " + 閉じている + " / " + 最後.size + " 件");
  }
}
let 開けてある = 0;
let 閉じた = 0;
for (const [k, r] of 対象) {
  if (r.grantAuth) 開けてある++;
  else if (r.revAuth) 閉じた++;
  else 穴.push([k, r.pub]);
}

// 0しか出ない検査にしない: 数えた母数そのものを出す。
console.log("  revoke ... from public が在る関数: " + 対象.length + " 件");
console.log("    ・authenticated へ grant 済み（意図して開けてある）: " + 開けてある + " 件");
console.log("    ・anon / authenticated からも revoke 済み（本当に閉じてある）: " + 閉じた + " 件");

// ⚠ 母数が崩れたら、数え方が壊れた合図（実測 58 件・2026-11-26）。
if (対象.length < 40) {
  console.error("🔴 revoke from public が " + 対象.length + " 件しか見つからない（数え方が壊れている）");
  process.exit(1);
}
// ⚠ 閉じてある関数が0件になったら、続き862 の直しが消えた合図。
if (閉じた < 1) {
  console.error("🔴 anon / authenticated から revoke してある関数が1件も無い（続き862 の直しが消えている）");
  process.exit(1);
}

if (お金の穴.length > 0) {
  console.error("");
  console.error("🔴 お金の口に " + お金の穴.length + " 件");
  for (const t of お金の穴) console.error("    - " + t);
  process.exitCode = 1;
}

if (穴.length > 0) {
  console.error("");
  console.error("🔴 「閉じたつもりで開いている」関数が " + 穴.length + " 件");
  for (const [k, 行] of 穴) {
    console.error("    supabase_setup_so7.sql:" + 行 + "  " + k);
  }
  console.error("");
  console.error("  `from public` の revoke は anon / authenticated を止めません。どちらかを足してください:");
  console.error("    ① クライアントから呼ぶなら  grant execute on function <署名> to authenticated;");
  console.error("    ② 内部専用なら              revoke execute on function <署名> from anon, authenticated;");
  console.error("  ⚠ ②にする前に、src/*.js でその名前を grep して呼ばれていないことを確かめてください。");
  process.exit(1);
}

console.log("  ✅ 「閉じたつもりで開いている」関数は 0 件");
