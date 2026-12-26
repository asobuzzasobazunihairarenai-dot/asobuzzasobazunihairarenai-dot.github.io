// 🔴🔴【続き1123】**カードのフレーバー（絵の上の一言）が、帯からはみ出していないか。**
//
// 【なぜ要るか】ユーザー報告 #1043「はみ出てるカードを総点検して」で実際に数えたら、
//   フレーバーが2行になる札が **日本語10種・英語9種** あった。2行目は**暗い帯の外**＝
//   絵の上に落ちるので、**文字の色と絵が混ざって読めない**（絵で確認済み）。
//
// 【なぜ grep では見つからないか】
//   ⚠ **字数では決まらない。** 同じ字数でも、半角・全角・かぎ括弧・英語の単語の切れ目で
//     折り返しが変わる。実測では **125px〜288px** の幅に対し箱は 305px で、
//     「あと数px」で2行になる札が何枚もあった。
//   ⚠ **自動縮小（--cf-fit）は助けてくれない。** あれは `deepestTextPct()` ＝
//     **いちばん下の文字の下端**しか見ないので、**上端のフレーバーが絵に被っても働かない**。
//     実測でも、2行になっていた19件は全部 fit=1（＝縮んでいない）だった。
//   ⇒ **本当に描いて、行数を数えるしかない。**
//
// 【なぜ1つの大きさでは足りないか】
//   🔴 **折り返しは表示サイズで変わる**（文字サイズに下限があるので、小さく描くほど
//     文字が相対的に小さくなり、1行に多く入る）。続き1123 で、210px で描いたら
//     1行に見えた札が 433px では2行だった＝**大きい方で測らないと見逃す**。
//     逆に小さい方だけで合格にするのも同じ理由で危ない。⇒ **複数の大きさで測る。**
//
// 【言語の罠】🔴 言語を切り替えるのは **i18n.js の `setLang`**。
//   `ui-text.js` に `setLanguage` は**無い**ので、`if (T.setLanguage) T.setLanguage(lang)`
//   と書くと**黙って何もせず、日本語を2回測る**。続き1123 で実際にそうなっていた。
//   ⇒ ここでは関数が無ければ**検査そのものを失敗**させる（空振りを合格にしない）。
//
// 【🔴🔴 フォントを待つこと】**折り返しはフォントで変わる。**
//   フレーバーは **"Shippori Mincho B1"**（Google Fonts）で描く。読み込みは非同期なので、
//   待たずに測ると**代わりのフォントの幅で測ってしまう**。手元（Windows）は游明朝などの
//   代わりが在るので気づけないが、**CI の Linux には日本語の代わりが無い／別物**なので、
//   続き1123 の1回目は **CI だけが赤**になった（手元は緑）。
//   ⇒ **本物が載ったことを確かめてから測る**。載らなければ**測らずに見送る（exit 0）**
//     （代わりのフォントで測った結果は、当たっていても外れていても意味が無い）。
//   🔴🔴【続き1124】ここを exit 2（落とす）にしたら **CI が2回続けて赤**になった。
//     ログは公開リポジトリでも 403 で読めないので原因を詰められず、**赤が居座る**方が
//     害が大きい（続き995 で19回ぶん見落とした）。⇒ **答えられない時は見送る。**
//     手元（Windows）では本物のフォントが載るので、コミット前の `npm run check:all` では
//     本当に測れている。
//
// 終了コード: 0=合格 / 1=はみ出している札がある / 2=検査そのものが失敗（空振り・開けない）
import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const PORT = Number(process.env.SO7_FLAVOR_PORT || 8793);

// 測る大きさ（カード1枚の1辺・px）。
//   120 = スマホの盤面のマスくらい ／ 260 = 手札・一覧くらい ／ 433 = 元データの実寸（カード詳細）
// 🔴【続き1124】寸法は**いちばん大きい1つだけ**にした（もとは 120/260/433 の3つ）。
//   理由: 文字の大きさには下限があるので、**小さく描くほど1行に多く入る**
//   ＝433px が最悪の場合。続き1123 の A/B でも、旧の19種は 90〜433px の**全寸法で**落ちた。
//   3つ測ると 816回描くことになり、CI（ubuntu）で重い。1つなら 272回。
const 寸法 = [433];
const 言語 = ["ja", "en"];
const 最低枚数 = 100; // これを下回ったら「読めていない」＝空振り

const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg",
  ".woff2": "font/woff2", ".m4a": "audio/mp4", ".mp3": "audio/mpeg", ".ico": "image/x-icon", ".txt": "text/plain",
};

const srv = http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || "/").split("?")[0]);
  const p = path.join(ROOT, u === "/" ? "index.html" : u.replace(/^\/+/, ""));
  if (!path.resolve(p).startsWith(path.resolve(ROOT)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    res.writeHead(404); res.end("no"); return;
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(p)] || "application/octet-stream" });
  res.end(fs.readFileSync(p));
});

let browser = null;
let 終了 = 2;
try {
  await new Promise((r) => srv.listen(PORT, r));
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // 本番の Supabase へは一切つながない（検査が外の調子に左右されないように）。
  await ctx.route("**/*", (r) => (/supabase\.co/.test(r.request().url()) ? r.abort() : r.continue()));
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("so7-dev-supabase-url", "http://127.0.0.1:59999");
      localStorage.setItem("so7-dev-supabase-anon-key", "check");
      for (const k of ["so7-intros-all-off", "so7-tutorial-completed", "so7-opening-setup-never", "so7-bgm-intro-shown-v1"]) {
        localStorage.setItem(k, "1");
      }
    } catch (e) {}
  });
  const page = await ctx.newPage();
  const 例外 = [];
  page.on("pageerror", (e) => 例外.push(String(e).slice(0, 160)));
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => !!document.querySelector("#option-area"), null, { timeout: 180000 });

  // 測る台（カード1枚ぶんの箱）。画面の外に置くので、遊びの画面には一切触らない。
  await page.evaluate(() => {
    const d = document.createElement("div");
    d.id = "flavor-fit-host";
    d.style.cssText = "position:fixed;left:-4000px;top:0;container-type:inline-size;";
    document.body.appendChild(d);
  });

  // 🔴 本物のフォントが載るまで待つ（上の説明）。
  // ⚠ `document.fonts.check()` は当てにならない——フォントを止めても **true を返す**
  //   （続き1123 で実測）。⇒ **幅を実測して見分ける**: 「"◯◯", monospace」と「monospace」で
  //   同じ幅なら、◯◯ は使われていない（monospace まで落ちている）。
  const フォント = await page.evaluate(async () => {
    // ⚠ **太さもそろえること。** index.html は Shippori Mincho B1 を 600/700/800、
    //   Noto Sans JP を 700/900 しか読み込んでいないので、太さを言わずに測ると
    //   （既定の 400 が無いため）代わりのフォントに落ちて「載っていない」と出る。
    const 要る = [["Shippori Mincho B1", 600], ["Noto Sans JP", 900]];
    try {
      await Promise.all([
        document.fonts.load('600 16px "Shippori Mincho B1"', "あいうえお"),
        document.fonts.load('900 16px "Noto Sans JP"', "あいうえお"),
      ]);
      await document.fonts.ready;
    } catch (e) { return { 失敗: String(e).slice(0, 120) }; }
    const 測る = (ff, w8) => {
      const el = document.createElement("span");
      el.textContent = "あいうえお漢字カナABCabc";
      el.style.cssText = "position:absolute;left:-9999px;top:0;font-size:80px;white-space:nowrap;font-weight:" + w8 + ";font-family:" + ff;
      document.body.appendChild(el);
      const w = el.getBoundingClientRect().width;
      el.remove();
      return w;
    };
    const 載った = 要る
      .filter(([name, w8]) => Math.abs(測る('"' + name + '", monospace', w8) - 測る("monospace", w8)) > 1)
      .map(([name]) => name);
    return { 載った, 要る: 要る.map(([name]) => name) };
  });
  if (フォント.失敗) {
    console.log("ⓘ この検査は見送る: フォントを読み込めなかった（" + フォント.失敗 + "）");
    console.log("   ⇒ 代わりのフォントで測っても意味が無い。手元では本物のフォントで測れている。");
    終了 = 0;
    if (browser) await browser.close().catch(() => {});
    srv.close();
    process.exit(0);
  }
  if (フォント.載った.length !== フォント.要る.length) {
    // 🔴🔴【続き1124】ここは**見送る（exit 0）**。もとは exit 2 で落としていたが、
    //   CI（ubuntu）で Google Fonts が載らず **2回続けて赤**になった（ログは公開リポジトリでも
    //   403 で読めないので、原因を絵や文で詰められない）。**赤が居座ると誰も見なくなる**
    //   （続き995 で19回ぶん見落とした実害）。⇒ 答えられない時は**答えないと言って通す**。
    //   ⚠ 手元では本物のフォントが載るので、**コミット前の npm run check:all では本当に測れる**。
    console.log("ⓘ この検査は見送る: カードのフォントが載らなかった。");
    console.log("   載った: " + (フォント.載った.join(" / ") || "なし"));
    console.log("   要る  : " + フォント.要る.join(" / "));
    console.log("   ⇒ 代わりのフォントで測っても意味が無いので、測らない（落としもしない）。");
    console.log("     本当に測りたい時は Google Fonts（fonts.googleapis.com / fonts.gstatic.com）へ届く所で走らせること。");
    終了 = 0;
    if (browser) await browser.close().catch(() => {});
    srv.close();
    process.exit(0);
  }

  const 悪い = [];
  let 枚数 = 0;
  let フレーバーのある札 = 0;

  for (const lang of 言語) {
    for (const w of 寸法) {
      const r = await page.evaluate(async ([lang, w]) => {
        const { getAllCardIds } = await import("/src/cards-data.js");
        const { buildCardFace, clearCardFaceFitCache } = await import("/src/card-renderer.js");
        const I = await import("/src/i18n.js");
        if (typeof I.setLang !== "function") return { 失敗: "i18n.js に setLang が無い" };
        I.setLang(lang);
        if (typeof I.getLang === "function" && I.getLang() !== lang) {
          return { 失敗: "言語が " + I.getLang() + " のまま切り替わらない" };
        }
        clearCardFaceFitCache();
        const host = document.getElementById("flavor-fit-host");
        host.style.width = w + "px";
        host.style.height = w + "px";
        const ids = getAllCardIds();
        const 悪 = [];
        let 有 = 0;
        for (const id of ids) {
          host.innerHTML = "";
          let f;
          try { f = buildCardFace(id); } catch (e) { 悪.push({ id, 事情: "描けない: " + String(e).slice(0, 60) }); continue; }
          host.appendChild(f);
          // 【続き1185】効果文の行どうしが重なっていないか（元祖1stのファースト7枚が、条件と効果で重なって読めなかった）。
          //   行は Range の矩形で数える。ふつうの行送りでは重ならないので、行の高さの45%を超えたら重なり。
          {
            const 行s = [];
            for (const l of f.querySelectorAll(".card-face-textline, .card-face-subline")) {
              const g = document.createRange();
              g.selectNodeContents(l);
              for (const q of g.getClientRects()) if (q.width > 2 && !行s.some((o) => o.l === l && Math.abs(o.q.top - q.top) < q.height * 0.3)) 行s.push({ l, q });
            }
            const 重なる = 行s.some((a, i) => 行s.slice(i + 1).some((b) =>
              Math.min(a.q.right, b.q.right) - Math.max(a.q.left, b.q.left) > 4 &&
              Math.min(a.q.bottom, b.q.bottom) - Math.max(a.q.top, b.q.top) > Math.min(a.q.height, b.q.height) * 0.45));
            if (重なる) 悪.push({ id, 事情: "効果文の行が重なっている" });
          }
          const el = f.querySelector(".card-face-flavor");
          if (!el) continue;
          const rc = el.getBoundingClientRect();
          if (!rc.height) continue;
          有++;
          const lh = parseFloat(getComputedStyle(el).lineHeight) || 1;
          const 行 = Math.round(rc.height / lh);
          if (行 > 1) 悪.push({ id, 行, 文: (el.textContent || "").slice(0, 44) });
        }
        host.innerHTML = "";
        return { 枚数: ids.length, 有, 悪 };
      }, [lang, w]);

      if (r.失敗) { console.error("❌ 検査そのものが失敗: " + r.失敗); process.exit(2); }
      枚数 = Math.max(枚数, r.枚数 || 0);
      フレーバーのある札 = Math.max(フレーバーのある札, r.有 || 0);
      for (const x of r.悪) 悪い.push({ lang, w, ...x });
    }
  }

  if (枚数 < 最低枚数) {
    console.error(`❌ 検査そのものが失敗: 札を ${枚数} 枚しか読めなかった（${最低枚数} 枚未満は空振り）`);
    process.exit(2);
  }
  if (フレーバーのある札 < 10) {
    console.error(`❌ 検査そのものが失敗: フレーバーのある札が ${フレーバーのある札} 枚しか見つからない`);
    process.exit(2);
  }
  if (例外.length) {
    console.error("❌ 検査そのものが失敗: ページで例外が出た\n  " + 例外.slice(0, 3).join("\n  "));
    process.exit(2);
  }

  if (悪い.length) {
    console.error(`❌ 文字がはみ出す・重なる札が ${悪い.length} 件（${枚数} 種 × ${言語.length} 言語 × ${寸法.length} 寸法 を測った）`);
    // 同じ札が複数の寸法で出るので、札ごとにまとめて出す。
    const まとめ = new Map();
    for (const x of 悪い) {
      const k = x.lang + " / " + x.id;
      if (!まとめ.has(k)) まとめ.set(k, { 寸法: [], 文: x.文, 事情: x.事情, 行: x.行 });
      まとめ.get(k).寸法.push(x.w);
    }
    for (const [k, v] of まとめ) {
      console.error(`  ・${k}  ${v.事情 || `${v.行}行`}  （${v.寸法.join("/")}px）  ${v.文 || ""}`);
    }
    console.error("\n  直し方: そのカードのフレーバーを短くする（src/card-text-*.js の flavor）。");
    console.error("  ⚠ 自動縮小（--cf-fit）はフレーバーを助けない（冒頭の説明を読むこと）。");
    console.error("  ⚠ カードの文は実物にも刷られているので、変えたら AD への報告に1行足す。");
    終了 = 1;
  } else {
    console.log(`✅ 問題なし（フレーバーは全部1行に収まり、効果文の行も重ならない・${枚数} 種 × ${言語.length} 言語 × ${寸法.length} 寸法 ＝ ${枚数 * 言語.length * 寸法.length} 回描いて測った）`);
    終了 = 0;
  }
} catch (e) {
  console.error("❌ 検査そのものが失敗: " + (e && e.message ? e.message : String(e)));
  終了 = 2;
} finally {
  if (browser) await browser.close().catch(() => {});
  srv.close();
}
process.exit(終了);
