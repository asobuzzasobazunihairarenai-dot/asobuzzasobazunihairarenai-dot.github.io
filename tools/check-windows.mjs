// 🔴【続き1207・#1099 #1100 #1101】ホームと各ページの「押せる所」を全部押して、開いた窓が
//   ・画面の外へ見切れていないか　・字が地の色に溶けていないか　・字どうしが重なっていないか
// を測る。窓を足したら自動で見る対象に入る（名簿は要らない）。
//
// なぜ要るか: ページの点検はしていたが、その**一歩奥の窓**は手で開いた物しか見ていなかった。
// しかも、まねたデータが「普通の人」だけで、運営の人の長い文（集計対象外…）で押し出されるのに
// 気づけなかった。⇒ ここでは**わざと長い・多い・無いデータ**を入れてある。
//
//   node tools/check-windows.mjs [PC|SP] [ページ名,…]   SHOTS=フォルダ を付けると絵も残す・ONLY=文字 でその所だけ押す
// 終了コード: 0=合格 / 1=問題あり / 2=検査そのものが失敗
import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = process.env.SO7_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const 型たち = ["PC", "SP"].includes(process.argv[2]) ? [process.argv[2]] : ["SP", "PC"];
const しぼり = (process.argv[3] || "").split(",").filter(Boolean);
const 絵 = process.env.SHOTS || "";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".woff2": "font/woff2" };

const 差替 = {
  "/src/online.js": {
    isAdminUser: "true",
    getCurrentUser: '{id:"u1",email:"x@example.com",is_anonymous:false}',
    getMyCurrencyBalance: "123456",
    getSelfRank: "{rank:2,gauge:4,legend_points:0}",
    fetchMyPlaySeconds: "4524000",
    fetchMyTitleStats: "{matchesCount:148,winsCount:28,winRate:62,rank:2,bugReports:30}",
    fetchMyTitleKey: "null",
    fetchRankedWaitingCount: "{waitingCount:12,myStatus:null}",
    fetchOpenRoomCount: "3",
    getRankedVoteSets: '["remake","ex0","1st","0th"]',
  },
  "/src/stats-profile.js": {
    // 運営枠・承認待ちの人は順位が無い（#1101 はこれで出た）
    fetchStatsProfile: '{linked:true,playerId:"p",name:"とても長い名前のプレイヤーさん",createdAt:"2026-07-19T00:00:00Z",matchesCount:1148,winsCount:1080,winRate:100,matchCountRank:null,winRateRank:null,totalRankedPlayers:38}',
    fetchLeaderboard: '(()=>{const a=Array.from({length:30},(_,i)=>({playerId:"p"+i,name:i%4?"プレイヤー"+i:"とても長い名前のプレイヤーさん",avatarUrl:null,matchesCount:200-i,winsCount:90-i,winRate:90-i,rank:i+1}));return{winRate:a,wins:a,matches:a,winRateBorder:5,winRateAverageMatches:10,myPlayerId:"p7"}})()',
  },
  "/src/card-packs.js": {
    getCollection: '({cards:{},daily:[0,1,2].map(i=>({slot:i,kind:["effects","lock","win"][i],goal:7,progress:i*3,reward:60,step:6,claimed:false})),weekly:{wins:3,claimed:0,steps:[3,6,10]}})',
  },
};
function 差し替える(url, 文) {
  for (const [名, 値] of Object.entries(差替[url] ?? {})) {
    const 当 = new RegExp("export (async )?function " + 名 + "\\(");
    if (!当.test(文)) throw new Error("差し替える関数が無い: " + url + " " + 名);
    文 = 文.replace(当, "$1function _old_" + 名 + "(") + "\nexport " + (/^get(?!C)|^fetch|^getCurrent/.test(名) ? "async " : "") + "function " + 名 + "(){return " + 値 + ";}\n";
  }
  return 文;
}

const ページたち = [
  ["home", "home-screen", ""],
  ["mypage", "profile-page", '(await import("/src/profile-page.js")).openProfilePage(()=>{})'],
  ["ranking", "ranking-page", '(await import("/src/ranking-page.js")).openRankingPage(()=>{})'],
  ["shop", "shop-panel", '(await import("/src/shop.js")).openShopPanel()'],
  ["codex", "codex-page", '(await import("/src/codex-page.js")).openCodexPage(()=>{})'],
  ["friendly", "online-panel", '(await import("/src/online-ui.js")).openOnlinePanel()'],
  ["mydeck", "my-deck-list-page", 'const D=await import("/src/my-deck.js");D.createDeck("とても長い名前のマイデッキその二");D.createDeck("b");(await import("/src/my-deck-list.js")).openMyDeckList(()=>{})'],
  ["stack", "my-stack-panel", '(await import("/src/my-stack-editor.js")).openMyStackEditor()'],
  ["manual", "rule-manual", '(await import("/src/rule-manual.js")).openRuleManual()'],
  ["news", "changelog-modal", '(await import("/src/news-world.js")).openNewsWorld({})'],
];
// 押すとページごと離れる・通信が要る所（押しても窓は開かない）
const 押さない = /ログアウト|再読み込み|更新する|全画面|管理者|Discord|discord|戻る/;

// ── ページの中で走る測る部分 ──
const 測る = async (根たち) => {
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 4000))]);
  const 出 = { 見切れ: [], 薄い: [], 重なり: [], 大きすぎ: [] };
  const 台 = document.body.getBoundingClientRect();
  const 色 = (s) => { const m = s.match(/[\d.]+/g)?.map(Number); return m ? [m[0], m[1], m[2], m[3] ?? 1] : null; };
  const 明 = ([r, g, b]) => { const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const 地 = (el) => { // 塗りが決まるまで外へたどる。絵や濃淡の地は測れないので見ない
    const 層 = [];
    for (let e = el; e; e = e.parentElement) {
      const c = getComputedStyle(e), b = 色(c.backgroundColor);
      if (b && b[3] > 0) 層.push(b);
      if (b && b[3] >= 0.9) break;
      if (/gradient|url/.test(c.backgroundImage) && !/-dress-|corner/.test(c.backgroundImage)) return null;
      if (e === document.body) return null;
    }
    if (!層.length || 層.at(-1)[3] < 0.9) return null;
    return 層.reverse().reduce((下, 上) => [0, 1, 2].map((i) => 上[i] * 上[3] + 下[i] * (1 - 上[3])));
  };
  for (const 根 of 根たち) {
    const 字 = [];
    for (const e of [根, ...根.querySelectorAll("*")]) {
      const 節 = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
      if (e.closest(".card-face, .card-face-mount")) continue; // カードの面は check-card-flavor-fit が見る
      if (!節.length || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const c = getComputedStyle(e);
      const g = document.createRange();
      g.setStart(節[0], 0);
      g.setEndAfter(節.at(-1));
      const 省 = [e, e.parentElement].find((x) => getComputedStyle(x).textOverflow === "ellipsis"); // 「…」の先は描かれない
      const 素 = g.getBoundingClientRect(), 枠 = 省?.getBoundingClientRect();
      const r = 枠 ? new DOMRect(素.x, 素.y, Math.max(0, Math.min(素.right, 枠.right) - 素.x), 素.height) : 素;
      if (r.width < 2 || r.height < 2) continue;
      // 巻ける箱の中で隠れているだけの物は、見切れではない
      let 隠れ = false, 切れ = r.left < 台.left - 1 || r.right > 台.right + 1 || r.top < 台.top - 1 || r.bottom > 台.bottom + 1;
      for (let p = e; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p), q = p.getBoundingClientRect();
        if (/auto|scroll/.test(o.overflowY)) {
          if (r.bottom > q.bottom + 1 || r.top < q.top - 1) 隠れ = true;
          if (r.right > q.right + 2 || r.left < q.left - 2) 切れ = true;
        } else if (/hidden|clip/.test(o.overflowX) && o.textOverflow !== "ellipsis" && (r.right > q.right + 2 || r.left < q.left - 2)) 切れ = true;
        if (o.textOverflow === "ellipsis") { 切れ = (p === 省 ? 素.width > 枠.width + 0.3 : p.scrollWidth > p.clientWidth) && !/とても長い名前/.test(p.textContent); break; } // 「…」で省かれた（人の名前だけは仕方がない）
      }
      if (隠れ) continue;
      const 名 = e.textContent.trim().replace(/\s+/g, " ").slice(0, 18);
      if (切れ) 出.見切れ.push(名);
      const b = 地(e), t = 色(c.color);
      if (b && t && t[3] > 0.2) {
        const 実 = [0, 1, 2].map((i) => t[i] * t[3] + b[i] * (1 - t[3])), x = 明(実), y = 明(b), 比 = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
        if (比 < 2.2 && !e.closest(":disabled, [aria-disabled=true]")) 出.薄い.push(名 + " " + 比.toFixed(1));
      }
      const 倍 = e.offsetWidth ? e.getBoundingClientRect().width / e.offsetWidth : 1;
      字.push({ 名, r, e, 高: parseFloat(c.fontSize) * 倍 });
    }
    // 押すボタンの字が、同じ窓のどの文（見出しも）より大きい＝拡大が二重に掛かっている（#1104）
    if (!根.matches(".is-world-page, #home-screen")) {
      const 文 = Math.max(0, ...字.filter((v) => !v.e.closest("button")).map((v) => v.高));
      for (const v of 字) if (文 && v.名.length >= 4 && v.e.closest("button") && v.高 > 文 * 1.1) 出.大きすぎ.push(v.名 + " " + v.高.toFixed(0) + "px＞" + 文.toFixed(0) + "px");
    }
    for (let i = 0; i < 字.length; i++) for (let j = i + 1; j < 字.length; j++) {
      const a = 字[i], b = 字[j];
      if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 3 && h > Math.min(a.r.height, b.r.height) * 0.35) 出.重なり.push(a.名 + "×" + b.名);
    }
  }
  return 出;
};

const サーバー = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split("?")[0]);
  if (p === "/") p = "/index.html";
  // SO7_SRC=写しのフォルダ で、src と index.html だけ別の版を見る（直しながら前の版を測る用）
  const 元 = process.env.SO7_SRC && (p.startsWith("/src/") || p === "/index.html") ? process.env.SO7_SRC : ROOT;
  fs.readFile(path.join(元, p), (e, b) => {
    if (e) return r.writeHead(404).end();
    try { if (差替[p]) b = Buffer.from(差し替える(p, b.toString())); } catch (err) { console.error(String(err)); process.exit(2); }
    r.writeHead(200, { "Content-Type": MIME[path.extname(p)] || "application/octet-stream", "Cache-Control": "max-age=3600" }).end(b);
  });
});
await new Promise((ok) => サーバー.listen(0, "127.0.0.1", ok));
const 番地 = "http://127.0.0.1:" + サーバー.address().port + "/index.html";

process.on("uncaughtException", (e) => { console.log("::error::検査そのものが止まった " + String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 300)); process.exit(2); });
let 悪 = 0, 窓数 = 0;
const br = await chromium.launch(process.env.CI ? {} : { channel: "chrome", args: ["--use-angle=d3d11"] });
async function 一つの端末(型) {
  const ph = 型 === "SP";
  const c = await br.newContext({ viewport: ph ? { width: 844, height: 390 } : { width: 1280, height: 800 }, isMobile: ph, hasTouch: ph, deviceScaleFactor: 1, userAgent: ph ? "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36" : undefined });
  // 🔴 字体だけは外から読む。止めると別の幅の字で測ることになり、皆の画面と合わない（続き1209）
  await c.route((u) => !(u.hostname.startsWith("127.") || /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) || /\.(mp3|m4a|mp4|glb)$/.test(u.pathname), (r) => r.abort());
  await c.addInitScript(() => {
    for (const k of ["so7-opening-setup-never", "so7-bgm-intro-shown-v1", "so7-intros-all-off", "so7-tutorial-completed", "so7-flatten-2d"]) localStorage.setItem(k, "1");
    localStorage.setItem("so7-board-3d-enabled", "0"); // 立体の盤面は窓の点検に要らない（重い）
    window.confirm = () => false;
    window.alert = () => {};
    window.open = () => null;
  });
  let p = null;
  // 読み直しを重ねると絵のメモリが積もって落ちるので、毎回まっさらなタブで開く
  const 起動 = async () => {
    await p?.close();
    p = await c.newPage();
    p.setDefaultTimeout(30000);
    await p.goto(番地, { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".opening-start-gate");
    await p.waitForTimeout(300);
    await p.evaluate(async () => {
      document.getElementById("opening-screen")?.remove();
      document.body.classList.remove("opening-screen-active");
      (await import("/src/home-screen.js")).openHomeScreen();
    });
    await p.waitForTimeout(700);
  };
  const 片づけ = () => p.evaluate(() => { for (const e of document.querySelectorAll('[id*="consent"],[id*="alpha"],[id*="setup-modal"],.so7-modal-backdrop')) e.remove(); });
  for (const [名, id, 開く] of ページたち) {
    if (しぼり.length && !しぼり.includes(名)) continue;
    const 開き直す = async () => {
      await 起動();
      await 片づけ();
      if (開く) await p.evaluate((s) => new Function("return (async()=>{" + s + "})()")(), 開く);
      await p.waitForTimeout(1300);
      await 片づけ();
      await p.evaluate(() => { window.__前 = new Set(document.querySelectorAll("*")); });
    };
    const 記す = async (題, r) => {
      if (process.env.CI) for (const [k, v] of Object.entries(r)) if (v.length) console.log(`::error::${型} ${名} › ${題} ${k}: ${[...new Set(v)].slice(0, 5).join(" ／ ")}`); // GitHub の画面と API から読める形
      const 何 = Object.entries(r).filter(([, v]) => v.length);
      if (絵) await p.screenshot({ path: path.join(絵, `w_${型}_${名}_${題.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 14)}.jpg`), type: "jpeg", quality: 70, scale: "css", timeout: 8000 }).catch(() => console.log("  （絵は撮れなかった）", 題));
      if (!何.length) return;
      悪++;
      console.log(`NG ${型} ${名} › ${題}`);
      for (const [k, v] of 何) console.log(`     ${k}: ${[...new Set(v)].slice(0, 6).join(" ／ ")}${v.length > 6 ? ` ほか${v.length - 6}` : ""}`);
    };
    await 開き直す();
    if (!(await p.evaluate((i) => !!document.getElementById(i)?.checkVisibility(), id))) { console.error("開けない: " + 名); process.exit(2); }
    await 記す("(ページ)", await p.evaluate(`(${測る})([document.getElementById(${JSON.stringify(id)})])`));
    const 的 = await p.evaluate(([i, 源, だけ]) => {
      const 否 = new RegExp(源);
      const 見た = new Set();
      return [...document.getElementById(i).querySelectorAll("button, [role=button], .my-page-rank-group, .my-page-bg-avatar, .my-page-bg-pet, .daily-ring-ring, #home-screen-rank")].map((b, n) => {
        b.dataset.cw = n;
        const 字 = (b.innerText || b.getAttribute("aria-label") || b.title || "").trim().replace(/\s+/g, " ").slice(0, 16);
        // 同じ種類の札が並ぶ所（ショップの棚・カードの一覧）は先頭の2つだけ
        const 種 = b.className;
        const 数 = [...見た].filter((v) => v.startsWith(種 + "|")).length;
        // 図鑑の章の並びは、押すと説明書（下の manual）が開く。章ごとの点検はあちらがするので、ここは入口だけ
        const 上限 = i === "codex-page" && b.matches(".rm-tab") ? 1 : 8;
        見た.add(種 + "|" + n);
        return { n, 種: b.id + " " + 種, 字: 字 || 種.split(" ")[0] || "絵", 可: b.checkVisibility() && !b.disabled && !否.test(字) && 数 < 上限 };
      }).filter((v) => v.可 && (!だけ || v.字.includes(だけ) || v.種.includes(だけ)));
    }, [id, 押さない.source, process.env.ONLY || ""]);
    for (const m of 的) {
      const 押せた = await p.evaluate(([i, n]) => {
        const b = [...document.getElementById(i)?.querySelectorAll("button, [role=button], .my-page-rank-group, .my-page-bg-avatar, .my-page-bg-pet, .daily-ring-ring, #home-screen-rank") ?? []][n];
        if (!b) return false;
        window.__前 = new Set(document.querySelectorAll("*")); // 後から読み込まれた中身を「開いた窓」と数えない
        if (i !== "home-screen") document.getElementById("home-screen")?.classList.add("is-behind"); // 裏のホームの描き直しは数えない
        b.click();
        return true;
      }, [id, m.n]).catch(() => false);
      await p.waitForTimeout(650);
      let 新 = 0;
      if (押せた) {
        新 = await p.evaluate(() => {
          // 新しく出た、いちばん外側の物（中身が書き換わっただけの物も入る）
          const 出 = [...document.querySelectorAll("body *")].filter((e) => !window.__前.has(e) && window.__前.has(e.parentElement) && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.textContent.trim() && e.getBoundingClientRect().width > 30 && !e.closest("#option-area, #emote-stage, .daily-ring-ring, .is-behind"));
          window.__新 = 出;
          return 出.length;
        }).catch(() => -1);
      }
      if (新 > 0) {
        窓数++;
        await 記す(m.字, await p.evaluate(`(${測る})(window.__新)`));
      }
      // 窓ではなく、ページの中で開く物（「詳しく」など）
      if (押せた && 新 === 0) await 記す(m.字, await p.evaluate(`(${測る})([document.getElementById(${JSON.stringify(id)})].filter((e) => e?.checkVisibility()))`));
      // 閉じられる窓は閉じて続ける（毎回開き直すと遅い）。残っていたら開き直す
      const 戻った = 押せた && (await p.evaluate(async (i) => {
        for (let k = 0; k < 3; k++) {
          const 残 = (window.__新 || []).filter((e) => e.isConnected && e.checkVisibility());
          if (!残.length) break;
          (残.map((e) => e.querySelector(".modal-close-x")).find(Boolean) ?? 残.find((e) => /backdrop/.test(e.className)))?.click();
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          await new Promise((r) => setTimeout(r, 200));
        }
        window.__残 = [...document.querySelectorAll("body *")].filter((e) => !window.__前.has(e) && window.__前.has(e.parentElement) && e.checkVisibility() && !e.closest("#option-area, #emote-stage, .daily-ring-ring, .is-behind")).map((e) => e.tagName + "#" + e.id + "." + e.className).slice(0, 6);
        const 頁 = document.getElementById(i);
        頁?.querySelectorAll(".is-world-page").forEach((e) => e.remove()); // 中に重ねるページ（称号・対戦の記録）
        // ページの中の描き直しは、そのまま続けられる
        return !!頁?.checkVisibility() && ![...document.querySelectorAll("body *")].some((e) => !window.__前.has(e) && window.__前.has(e.parentElement) && !頁.contains(e) && e.checkVisibility() && !e.closest("#option-area, #emote-stage, .daily-ring-ring, .is-behind"));
      }, id).catch(() => false));
      if (process.env.VERBOSE) console.log("   ", 型, 名, m.字, "新", 新, 戻った ? "" : "開き直し " + JSON.stringify(await p.evaluate(() => window.__残).catch(() => 0)), Math.round(performance.now() / 1000) + "s");
      if (!戻った) await 開き直す();
    }
  }
  await c.close();
}
for (const 型 of 型たち) await 一つの端末(型);
await br.close();
サーバー.close();
console.log(`開いた窓 ${窓数}・問題のある所 ${悪}`);
if (窓数 < 5) process.exit(2); // 空振り
process.exit(悪 ? 1 : 0);
