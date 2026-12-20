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
const 寸法 = [120, 260, 433];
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
    console.error(`❌ フレーバーが帯からはみ出す札が ${悪い.length} 件（${枚数} 種 × ${言語.length} 言語 × ${寸法.length} 寸法 を測った）`);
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
    console.log(`✅ 問題なし（フレーバーは全部1行に収まる・${枚数} 種 × ${言語.length} 言語 × ${寸法.length} 寸法 ＝ ${枚数 * 言語.length * 寸法.length} 回描いて測った）`);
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
