// 「スマホでたまに落ちてタイトル画面に戻る」（#77／CPU戦でも発生＝通信ではなくクライアント側の
// リロード。多くはモバイルのメモリ不足によるタブ破棄/再読込）の原因を突き止めるための
// “ブラックボックス”。アプリの通常のログ・エラー捕捉は全てインメモリで、ページが落ちる
// （＝リロードされる）と消えてしまうため、落ちた直後の不具合報告には手がかりが残らなかった。
//
// この葉モジュールは localStorage に小さな記録を「心拍」で書き続け、次回起動時に「前回の
// セッションが不自然に終わっていないか（さっきまで動いていたのにクリーン終了マークが無い）」
// を判定する。判定結果・遷移種別(navType)・JSヒープのピーク・直前の未捕捉エラーを次の
// 不具合報告（アクションログ）に載せることで、次に落ちた時に原因（メモリ超過か・どの画面か・
// CPU戦かオンラインか）を掴めるようにする。
//
// 設計上の注意: アプリの他モジュールを一切importしない（循環import/TDZ回避。[[circular-import-tdz-and-no-cache-bust]]）。
// window/localStorage/performance のみ使用。全て try/catch で、記録失敗がアプリを壊さないようにする。

// 🔴【A-1・2026-11-10】**全画面の演出 canvas の解像度の上限。**
//   勝利演出の吸い込みと手札の霧散は、どちらも 1600x900 のステージいっぱいの canvas を
//   張る。メモリは「幅×高さ×4バイト」なので（#223）、上限 2 では**1枚で約23MB**になり、
//   #441 で iPhone が落ちた原因そのもの。1.5 にすると面積が (1.5/2)^2 = 56% になって
//   **1枚あたり約13MB**まで下がる。粒子の演出なので輪郭の甘さは見分けにくい。
//   ⚠ **2か所（勝利演出・霧散）で同じ値が要る**ので、ここに1つだけ置いて両方が読む
//     （既定値を2か所に書くと必ずズレる＝このプロジェクトで何度も踏んだ形）。
//   ⚠ 上げたい時はこの数字だけを変える。canvas の作り方は触らない。
export const EFFECT_CANVAS_MAX_DPR = 1.5;

// 🔴🔴【続き826・墜落11件】**スマホだけ、さらに 1.0 まで下げる。**
//   報告 #797 の内訳を算術で突き合わせた（932x430・dpr 3・ステージ倍率 0.478）:
//     canvas 24MB ＝ 盤面の WebGL（2293x1290x4 = 11.8MB）＋ 吸い込みの canvas（2400x1350x4 = 13.0MB）。
//   **どちらも同じ瞬間（GATHER）に要る**——あの段では盤面がまだ見えているので WebGL は
//   畳めない（畳むのは FLASH の白が覆い切ってから＝設計どおり）。
//   ⇒ 残る確実な手はこの解像度。1.0 なら 1600x900 ＝ **5.8MB**（7.2MB 減）。
//   ⚠ **PC は1ミリも変えない。** 墜落11件は全部 dpr 3 のスマホで、PC では1件も起きていない。
//   ⚠ 粒子・霧の演出なので輪郭の甘さは見分けにくい（1.5 へ下げた時も同じ判断をしている）。
//     気になるならこの数字だけを戻す。canvas の作り方は触らない。
export const EFFECT_CANVAS_MAX_DPR_PHONE = 1.0;

// 演出 canvas の解像度を決める、唯一の入口。**呼ぶ側で端末を見分けない**
//   （2か所に書くと必ずズレる＝このプロジェクトで何度も踏んだ形）。
export function effectCanvasDpr() {
  let スマホ = false;
  try {
    スマホ = !!document.body?.classList?.contains("is-phone-device");
  } catch {
    /* 画面が無い所から呼ばれても落とさない */
  }
  const 上限 = スマホ ? EFFECT_CANVAS_MAX_DPR_PHONE : EFFECT_CANVAS_MAX_DPR;
  let dpr = 1;
  try {
    dpr = window.devicePixelRatio || 1;
  } catch {}
  return Math.min(dpr, 上限);
}

const KEY = "so7-blackbox-v1";
// 🔴🔴【続き1061】**落ちる直前の数秒の足あと。**
//   ここまでの計器は「最後の1件」しか残らない（上の KEY を毎回上書きするため）ので、
//   報告からは**落ちた瞬間の1枚の静止画**しか読めなかった。#974 #976 #977 #986 #990
//   #1003 #1005 #1013 の8件で、ピークも場面もバラバラ（54〜213MB）なのに原因が
//   絞れないのはこれが理由——**どう増えて落ちたのか**が分からない。
//   ⇒ 直近の数十件だけを輪のように残す（1件 約70バイト × 32件 ＝ 2KB強）。
//   ⚠ 心拍を速くするのとは違う。**同じ回数のまま、履歴を持つ**だけ（続き1049 で
//     「心拍を短くするのは筋が違う」と測って決めたのと矛盾しない）。
const TRAIL_KEY = "so7-blackbox-trail-v1";
const TRAIL_MAX = 32;
let trail = [];
const HEARTBEAT_MS = 5000;
// 「さっきまで動いていた」とみなす猶予。これより前の記録なら、単に前回きちんと閉じて時間が
// 経ってから開き直しただけの可能性が高いので不審扱いしない。
// 🔴🔴【#972・#974・続き997】**90秒では短すぎた。**
//   「落ちた → アプリを開き直す → 不具合報告を書いて送る」という**報告そのものの流れ**に、
//   90秒はまったく足りない（起動が実測7.7秒、そこから文章を書く）。しかも iOS は裏に
//   回ったタブの時計を止めるので、最後の心拍が**落ちるずっと前**になることがある。
//   ⇒ #972・#974 はどちらも `bootReport: null`＝**落ちた記録が1行も届かなかった。**
//   ⚠ 窓を広げると「対局中に自分で読み込み直した」も疑いに入るが、`navType`（reload か）と
//     下の `prevWasHidden`（裏に回っていたか）で**読んで見分けられる**。
//     記録が無いと**何も分からない**ので、取りこぼすより混ざる方を選ぶ。
const RECENT_MS = 600000;

let ctx = { inGame: false, mode: "title" }; // setBlackboxContextで更新（現在どの画面/対局か）
let peakHeapMB = 0;
let peakImgMB = 0; // 画像の重さのピーク（iOSでは heapMB が0なので、これが唯一の負荷の記録になる）
// 【2026-10-31・続き643】canvas の量も数える。
// 🔴 **これが無かったせいで #441/#432（まとめて捨てて落ちる）の「同時に生きた全画面 canvas
//    197.8MB」が、報告の数字に一度も現れなかった**（続き634 で計器の穴として記録した）。
//    さらに #454/#446（勝利演出中に落ちる）でも決め手が出せなかったので足す。
//    canvas は 幅×高さ×4バイト で効く＝画像と同じ理屈で、全画面1枚で約23MBになる。
let peakCanvasMB = 0;
let peakTotalMB = 0;
// 画像＋canvas の合計のピーク（端末が苦しくなるのは合計なので、これが本命）
let peakAllMB = 0; // 【#543】さらに WebGL のテクスチャ・描画バッファ・音まで足した合計のピーク
// 🔴【#634】合成レイヤーの見積りのピーク（layerWeight 参照）。
//   ⚠ **allMB には足さない**——過去の報告（121 / 105MB）と比べられなくなる。別に持つ。
let peakLayersMB = 0;
// 🔴【続き755】そのピークの時に**いちばん大きかった1枚**と、昇格していた枚数。
//   peakLayersMB だけでは「何が量を作ったのか」が分からなかった（layerWeight の注を参照）。
let peakLayersTop = null;
let peakLayersTopMB = 0;
let peakLayersTopSize = null;
let peakLayersCount = 0;
// 🔴🔴【続き880】**この見積りは上限であって、そのぶん減らせる量ではない。**
//   実測（本物の2人CPU戦・932x430・dpr3。scratchpad/_p880layers.mjs）:
//     数えた 91枚 ＝ **入れ子でないもの 2枚（10MB）** ＋ **入れ子 89枚（9MB）**
//   ＝ `#game-table` は preserve-3d の入れ物なので、その中の 49マス・駒・カードも全部
//   条件に当たり、**同じ画素を何十回も足している**。
//   ⇒ 続き879 で「合成層のピーク 92MB が本命」と読んだのは**この重複を見ていなかった**。
//   ⚠ かわりに「入れ子でないものだけ」は**下限**（preserve-3d の子は本当に自分の層を
//     持つことがあるので、こちらは数え落とす）。**上限と下限の両方を残して幅で読む。**
let peakLayersRootMB = 0;
let peakBackdropMB = 0;
let peakTag = null; // そのピークを記録した場面（noteBlackboxWeight の呼び元。心拍なら null）
// 🔴 **場面ごとの最大。これが本命。** 「合計のピーク」は画像が重い瞬間に奪われるので
//    （実測: 対局中の心拍 69MB > 勝利演出の GATHER 59MB）、peakTag だけでは
//    「canvas を張っていた時に何MB抱えていたか」が残らない。落ちた後に読めるのは
//    起動時の控えだけなので、**場面ごとに最大を覚えておく**。場面は数個しか無い。
const tagPeaks = {};
const TAG_PEAKS_MAX = 8; // 万一増えても localStorage を太らせない
let cleanExit = false; // 意図的なリロード/遷移の直前に markCleanExit() で true にする
let bootReport = null; // 起動時、前回が不審終了に見えた場合だけ中身が入る

function readRecord() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
}

function heapMB() {
  try {
    const used = performance?.memory?.usedJSHeapSize;
    return used ? Math.round(used / 1048576) : 0;
  } catch {
    return 0;
  }
}

// 画面が抱えている画像の重さ（展開後の推定MB）と DOM 要素数。#223（iPhoneで対戦中に落ちて
// タイトルへ戻る）の追跡用。iOS Safari は performance.memory を持たないため heapMB が常に0で、
// これまで「落ちた時どれだけ重かったか」を示す数字が1つも無かった。画像は 幅×高さ×4バイト で
// メモリを食うので、DOM上の <img> の実寸を合計すれば、iOSでも使える負荷の目安になる
// （背景画像は実寸が同期で取れないので含まない＝あくまで目安）。
// 【2026-10-31・続き643】canvas も同じ理屈（幅×高さ×4バイト）で数える。bug-report.js の
// gatherWeightSnapshot と**同じ式**にしてある（報告時の weight と突き合わせられるように）。
// ⚠ WebGL の canvas は実際には深度バッファ・テクスチャぶんも食うので、この式は**過小評価**。
//   それでも「23MBの全画面 canvas が何枚生きていたか」は分かる。
// 🔴【#543・2026-11-10】**他のモジュールが「自分だけが知っている数字」を足せる口。**
//   勝利演出の後に落ちる報告が6回目になり、数えている量（画像・canvas）は下がり続けて
//   いるのに落ちる。⇒ **まだ数えていない所**（WebGLのテクスチャ・読み込んだ音・
//   ランク戦の待機）を足すために、各モジュールから小さな関数を登録してもらう。
//   ⚠ このファイルは**他のモジュールを一切 import しない**決まり（循環import/TDZ回避）なので、
//     こちらから取りに行くのではなく**向こうから登録してもらう**形にする。
//   ⚠ 登録する関数は**数字だけを返す**こと（重い走査はしない）。心拍（5秒ごと）で呼ばれる。
const probes = new Map();
export function registerBlackboxProbe(name, fn) {
  if (typeof name === "string" && typeof fn === "function") probes.set(name, fn);
}

// 🔴【#634・2026-11-14】合成レイヤーの見積り——**どの計器にも写っていなかった量**。
//   ここまで数えたのは <img> / canvas / WebGLテクスチャ / WebGL描画バッファ / 音だけ。
//   合計を 121 → 105MB まで下げても落ち続けたので、別の角度から測ったら在った:
//
//   実測（iPhone 932x430・dpr3・4人CPU戦。scratchpad/p634layers.mjs）
//     ・変形(3D)と preserve-3d で **常時 27MB 相当**が昇格している
//     ・勝利演出の間だけ **全画面の backdrop-filter が1枚**（名目 11.3MB）増える
//
//   🔴 backdrop-filter は「後ろを写し取ってから掛ける」ので、名目の面積では済まない。
//   iOS は写し取り＋ぼかしの往復ぶんバッファを持つので、実際は名目の2〜3倍。
//   ＝ここだけで 24〜35MB が、どの数字にも出ないまま乗っていた。
//
// ⚠ あくまで**見積り**。本物の合成レイヤーは JS から読めない（CDP の LayerTree も
//   ヘッドレスのソフト描画では空が返った）。狙いは「次の報告で桁が分かる」こと。
// ⚠ position:fixed だけでは昇格しないので**数えない**（最初の見積りはこれを混ぜて
//   57MB を盛っていた＝見積りを盛ると判断を誤る）。
// 🔴 **計器そのものが重かったので作りを直した（実測）。**
//   最初は「4秒に1回・全要素に getComputedStyle」で書いたが、実測で
//   **1回 60〜185ms**（中央60.9ms・900要素）掛かった。心拍は5秒ごと、しかも
//   noteBlackboxWeight は**勝利演出で canvas を張った瞬間**に走るので、
//   いちばん苦しい所でコマを落とす＝**計器が不具合を作る**。やめた。
//   ⇒ 2つに割った:
//     ① 変形・preserve-3d のぶん（実測19MBで**ほぼ動かない**＝盤面そのもの）
//        … **1セッションに1回だけ**測る（60秒の間引き＋値が取れたら測り直さない）
//     ② backdrop-filter のぶん（演出中だけ増える＝**ここが見たい**）
//        … 🔴 **全要素を舐めない。** style.css で backdrop-filter を持つのは
//        3か所だけなので、その**要素を名指しで**見る（DOM を数個引くだけ＝ほぼ無料）。
//   ⚠ 名指しなので、CSS に4か所目が増えたら数え落とす。
//     ⇒ `tools/check-css.mjs` が「backdrop-filter の宣言は3か所」を見張る。
const LAYER_SCAN_RETRY_MS = 60000;
const LAYER_SCAN_MAX_ELEMENTS = 1200;
// style.css で backdrop-filter を持つ要素。**2026-11-14（続き715）時点で宣言は4行・4か所。**
// 🔴 **勝利演出の幕（.vic-veil）は外した**——#634 の山の正体がそこだったため（続き715）。
//    いま全画面に掛かるのは #home-match-choice だけで、これはホームのモーダル＝対局中は出ない。
//    残り3つは小さな帯（名前・言語トグル・称号）なので量としては誤差。
// ⚠ 一覧が古くなると数え落とす ⇒ tools/check-css.mjs が宣言の行数を見張る。
const BACKDROP_SELECTORS = [
  "#home-match-choice", // 全画面のモーダル（ホームなので対局中は出ない）
  ".self-status-name",
  ".self-status-hand-count",
  ".opening-lang-toggle",
  ".my-page-fav-title",
];
let layer3dCache = null;
let layer3dAt = 0;
function scan3dLayers() {
  const now = Date.now();
  if (layer3dCache && now - layer3dAt < LAYER_SCAN_RETRY_MS) return layer3dCache;
  // 🔴 **「一度測ったら二度と測らない」にはできない。** 実測で踏んだ:
  //   起動直後（盤面がまだ無い）に測ると 6MB、対局が始まってから測ると 33MB。
  //   一度きりにすると**小さい方で固定**されて、肝心の対局中が分からない。
  //   ⇒ 60秒ごとに測り直す（60ms／分＝0.1%）。ピークは peakLayersMB が覚える。
  // ⚠ ただし**勝利演出の間は測らない**——そこがいちばんコマを落とせない瞬間で、
  //   しかも増えるのは backdrop の方（あちらは名指しなので毎回ただで取れる）。
  try {
    if (layer3dCache && document.getElementById("victory-celebration")) return layer3dCache;
  } catch {
    /* DOM が無い環境では気にしない */
  }
  const t0 = typeof performance !== "undefined" && performance.now ? performance.now() : 0;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const all = document.getElementsByTagName("*");
  const n = Math.min(all.length, LAYER_SCAN_MAX_ELEMENTS);
  let threeMB = 0;
  let promoted = 0;
  let clipMB = 0;
  // 🔴【続き755】**いちばん大きい1枚の名前**も覚える。
  //   peakLayersMB は #663 で 33MB（ピーク **79MB**）だったが、**数字しか残らないので
  //   「何が倍にしたのか」が分からない**（peakTag が合計にだけ在って、レイヤーには無かった）。
  //   ⇒ 名前と大きさを1つだけ持ち帰る。ループの中で比べるだけ＝ほぼ無料。
  let 最大MB = 0;
  let 最大名 = null;
  let 最大寸 = null;
  // 🔴【続き880】重複ぶんを分けるために、当たった要素と面積を控える（91個ほど＝ただ）。
  const 当たり = [];
  for (let i = 0; i < n; i++) {
    const el = all[i];
    const cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    // 🔴【続き1174】切り抜き（clip-path）の型紙。ブラウザは**型紙の外枠**と同じ大きさの描画面を作るので、
    //   小さい要素でも型紙が大きいと何十MBにもなる（相手の立ち絵3人で描画メモリの約半分を使っていた。
    //   3D の要素ではないので、この計器には1MBも写っていなかった）。座標の幅から見積もる。
    const cp = cs.clipPath;
    if (cp && cp.startsWith("path") && el.offsetWidth > 0) {
      const ns = (cp.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
      const side = ((Math.max(...ns) - Math.min(...ns)) * el.getBoundingClientRect().width) / el.offsetWidth;
      clipMB += (side * side * dpr * dpr * 4) / 1048576;
    }
    const tr = cs.transform;
    const is3d = !!tr && tr !== "none" && (tr.indexOf("matrix3d") >= 0 || tr.indexOf("3d") >= 0);
    const pre3d = cs.transformStyle === "preserve-3d";
    if (!is3d && !pre3d) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const mb = r.width * dpr * r.height * dpr * 4 / 1048576;
    threeMB += mb;
    promoted++;
    当たり.push([el, mb]);
    if (mb > 最大MB) {
      最大MB = mb;
      // 🔴【続き880】**大きさも残す。** #857 では `#game-table` が 54MB と出たが、
      //   手元（932x430・dpr3）では同じ要素が 675x429 ＝ **9.9MB** にしかならない。
      //   大きさが無いと「なぜ5倍なのか」を推測するしかなく、実際に推測して外した。
      最大寸 = Math.round(r.width) + "x" + Math.round(r.height);
      // id → 最初のクラス → タグ名。長い名前は切る（記録は数百バイトに収める）。
      最大名 = (el.id ? "#" + el.id : el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : el.tagName).slice(0, 36);
    }
  }
  // 🔴【続き880】「入れ子でないもの」だけの合計も出す（＝同じ画素を何十回も数えない方の値）。
  //   当たった要素は 100個ほどで、祖先を辿る深さも十数段なので、ここの費用はほぼ0。
  //   ⚠ 上限（threeMB）と下限（rootMB）の**両方**を残す。片方だけだと必ず読み違える。
  let rootMB = 0;
  let nested = 0;
  const 集 = new Set();
  for (const [el] of 当たり) 集.add(el);
  for (const [el, mb] of 当たり) {
    let p = el.parentElement;
    let 親在り = false;
    while (p) {
      if (集.has(p)) { 親在り = true; break; }
      p = p.parentElement;
    }
    if (親在り) nested++;
    else rootMB += mb;
  }
  const t1 = typeof performance !== "undefined" && performance.now ? performance.now() : 0;
  layer3dCache = {
    layers3dMB: Math.round(threeMB),
    layersRootMB: Math.round(rootMB),
    layersNested: nested,
    promotedCount: promoted,
    clipMB: Math.round(clipMB),
    layerTop: 最大名,
    layerTopSize: 最大寸,
    layerTopMB: Math.round(最大MB),
    layerScanned: n,
    // 🔴 実機でこの走査がいくら掛かったかも残す（60ms を超えるなら作りを見直す合図）。
    layerScanMs: Math.round(t1 - t0),
  };
  layer3dAt = now;
  return layer3dCache;
}
function layerWeight() {
  try {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const three = scan3dLayers();
    let bdMB = 0;
    let bdCount = 0;
    for (const sel of BACKDROP_SELECTORS) {
      let list;
      try {
        list = document.querySelectorAll(sel);
      } catch {
        continue;
      }
      for (const el of list) {
        const cs = window.getComputedStyle(el);
        const on = (cs.backdropFilter && cs.backdropFilter !== "none") || (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== "none");
        // 透明なら実際には合成されない（.vic-veil は .is-hushed が付くまで opacity 0）。
        if (!on || cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        bdCount++;
        bdMB += r.width * dpr * r.height * dpr * 4 / 1048576;
      }
    }
    return {
      // 🔴 名目の面積。iOS の実費はこの2〜3倍と見てよい（上のコメント参照）。
      backdropMB: Math.round(bdMB),
      backdropCount: bdCount,
      layersMB: Math.round(three.layers3dMB + bdMB),
      layers3dMB: three.layers3dMB,
      // 🔴【続き880】入れ子ぶんを除いた下限と、除いた枚数（上の注を参照）。
      layersRootMB: Math.round((three.layersRootMB || 0) + bdMB),
      layersNested: three.layersNested ?? null,
      promotedCount: three.promotedCount,
      clipMB: three.clipMB,
      // 🔴【続き755】いちばん大きい1枚（何が量を作っているのか）。
      layerTop: three.layerTop ?? null,
      layerTopSize: three.layerTopSize ?? null,
      layerTopMB: three.layerTopMB ?? 0,
      layerScanned: three.layerScanned,
      layerScanMs: three.layerScanMs,
    };
  } catch {
    return { layersMB: 0, layers3dMB: 0, layersRootMB: 0, layersNested: null, layerTopSize: null, backdropMB: 0, backdropCount: 0, promotedCount: 0, layerTop: null, layerTopMB: 0, layerScanned: 0, layerScanMs: 0 };
  }
}

// 🔴【続き755】**<img> でも <canvas> でもない画像**を数える入口。
//
//   imgMB は `document.getElementsByTagName("img")` を舐めただけなので、次の2つは
//   **1MBも数えていない**のに端末のメモリは食う:
//     ① CSS や style.backgroundImage の背景画像（要素が <img> ではない）
//     ② `new Image()` で先読みしただけの絵（DOM に入っていない）
//   ②は続き643 で「勝利サマリの先読み＝どの計器にも写らない数十MBの山」として一度踏んだのに、
//   同じ形が**ホーム背景の先読み（6.0MB）**として残っていた（続き755 で手放すようにした）。
//   ⇒ 抱えている側が自分で名乗る形にして、**次の報告で桁が分かる**ようにする。
//
// ⚠ 走査は一切しない（名乗りを足すだけ＝ただ）。#634 で「計器そのものが重くて演出を
//   止めた」ので、心拍で回るものに走査を増やさない。
// ⚠ MB は呼び元が書くが、**`tools/check-held-images.mjs` が絵の実寸と毎回突き合わせる**
//   （絵を差し替えて寸法が変わったら落ちる＝書き写した数字が古くなったまま残らない）。
const heldImages = new Map();
export function registerHeldImage(key, assetPath, mb) {
  if (typeof key !== "string" || !Number.isFinite(Number(mb))) return;
  heldImages.set(key, Number(mb));
}
export function releaseHeldImage(key) {
  heldImages.delete(key);
}
function heldImageMB() {
  let mb = 0;
  for (const v of heldImages.values()) mb += v;
  return Math.round(mb * 10) / 10;
}

function pageWeight() {
  try {
    let bytes = 0;
    let count = 0;
    const list = document.getElementsByTagName("img");
    for (let i = 0; i < list.length; i++) {
      const w = list[i].naturalWidth;
      if (!w) continue;
      count++;
      bytes += w * list[i].naturalHeight * 4;
    }
    let cBytes = 0;
    let cCount = 0;
    const cList = document.getElementsByTagName("canvas");
    for (let i = 0; i < cList.length; i++) {
      cCount++;
      cBytes += cList[i].width * cList[i].height * 4;
    }
    const out = {
      imgMB: Math.round(bytes / 1048576),
      imgCount: count,
      canvasMB: Math.round(cBytes / 1048576),
      canvasCount: cCount,
      totalMB: Math.round((bytes + cBytes) / 1048576),
      domNodes: document.getElementsByTagName("*").length,
      audioEls: document.getElementsByTagName("audio").length,
      // 🔴【#543】**ランク戦の待機中かどうか。** 落ちた報告6件のうち #454 と #543 は
      //   どちらも「ランク戦の待機中にCPU練習で勝った」。待機中は裏で通信と巡回が
      //   動いているので、メモリだけの話ではない疑いがある。DOM を1つ見るだけ（軽い）。
      rankedWait: document.getElementById("ranked-practice-banner") ? 1 : 0,
      // 🔴【続き755】<img> でも canvas でもない画像（CSSの背景・先読み）。registerHeldImage 参照。
      heldImgMB: heldImageMB(),
      // 🔴【#634】合成レイヤーの見積り（layerWeight のコメント参照）。4秒に1回だけ測り直す。
      ...layerWeight(),
    };
    // 登録された計器を足す（1つ失敗しても他は残す）。
    for (const [name, fn] of probes) {
      try {
        const v = fn();
        if (v && typeof v === "object") for (const k of Object.keys(v)) out[name + "_" + k] = v[k];
      } catch {
        /* その計器だけ諦める */
      }
    }
    return out;
  } catch {
    return { imgMB: 0, imgCount: 0, canvasMB: 0, canvasCount: 0, totalMB: 0, domNodes: 0 };
  }
}

function writeRecord(extra) {
  try {
    const now = heapMB();
    if (now > peakHeapMB) peakHeapMB = now;
    const weight = pageWeight();
    if (weight.imgMB > peakImgMB) peakImgMB = weight.imgMB;
    if (weight.canvasMB > peakCanvasMB) peakCanvasMB = weight.canvasMB;
    // 🔴 ピークの場面を覚えるのは**合計が伸びた時だけ**。画像だけ・canvasだけで更新すると、
    //    「どの場面がいちばん重かったか」が混ざって読めなくなる。
    // extraMB は「DOM に入っていない画像」等、pageWeight では見えない分を呼び元が足すもの。
    const extraMB = (extra && Number(extra.extraMB)) || 0;
    const totalNow = weight.totalMB + Math.round(extraMB);
    if (totalNow > peakTotalMB) {
      peakTotalMB = totalNow;
      peakTag = (extra && extra.weightTag) || null;
    }
    // 🔴【#543・2026-11-10】**端末が本当に抱えている量**は、画像＋canvas だけではない。
    //   WebGL のテクスチャと描画バッファ（実測でこの2つだけで31MB）、デコード済みの音は
    //   `<img>` にも `<canvas>` にも写らない。⇒ それらも足した allMB を別に持つ。
    //   ⚠ **totalMB の意味は変えない**——過去の報告（79/48/54MB）と比べられなくなるため。
    // 🔴【続き755】CSSの背景・先読みの絵（heldImgMB）も allMB に足す。これも
    //   `<img>` にも `<canvas>` にも写らない量で、実測で 10MB 前後あった。
    const 計器MB = (weight.gl_texMB || 0) + (weight.gl_bufMB || 0) + (weight.snd_MB || 0) + (weight.heldImgMB || 0);
    const allNow = totalNow + 計器MB;
    if (allNow > peakAllMB) peakAllMB = allNow;
    // 🔴【#634】合成レイヤーの見積り。allMB とは**足し合わせない**（上のコメント）。
    if ((weight.layersMB || 0) > peakLayersMB) {
      peakLayersMB = weight.layersMB || 0;
      // 🔴【続き755】**ピークの時に何がいちばん大きかったか**も残す。
      //   #663 は 33MB（ピーク79MB）だったが、数字しか無いので「何が倍にしたのか」が
      //   分からなかった（合計には peakTag が在るのに、レイヤーには無かった）。
      peakLayersTop = weight.layerTop ?? null;
      peakLayersTopMB = weight.layerTopMB ?? 0;
      peakLayersTopSize = weight.layerTopSize ?? null;
      peakLayersCount = weight.promotedCount ?? 0;
      // 🔴【続き880】**同じ瞬間の下限**も一緒に控える（別々にピークを取ると、
      //   上限と下限が違う場面の値になって幅として読めなくなる）。
      peakLayersRootMB = weight.layersRootMB ?? 0;
    }
    if ((weight.backdropMB || 0) > peakBackdropMB) peakBackdropMB = weight.backdropMB || 0;
    const tag = (extra && extra.weightTag) || null;
    if (tag && (tagPeaks[tag] === undefined || totalNow > tagPeaks[tag])) {
      if (tagPeaks[tag] !== undefined || Object.keys(tagPeaks).length < TAG_PEAKS_MAX) tagPeaks[tag] = totalNow;
    }
    const rec = {
      t: Date.now(),
      inGame: ctx.inGame,
      mode: ctx.mode,
      heapMB: now,
      peakHeapMB,
      imgMB: weight.imgMB,
      peakImgMB,
      imgCount: weight.imgCount,
      canvasMB: weight.canvasMB,
      canvasCount: weight.canvasCount,
      peakCanvasMB,
      peakTotalMB,
      peakTag,
      tagPeaks,
      domNodes: weight.domNodes,
      // 【#543】ここから下が 2026-11-10 に足した欄。
      allMB: allNow,
      peakAllMB,
      glTex: weight.gl_tex ?? null,
      glTexMB: weight.gl_texMB ?? null,
      // 🔴【#920・続き940】**絵の板と形の板を分けて残す。** glTexMB は両方の合計なので、
      //   報告に 29MB と出ても「どちらが大きいのか」が読めず、**2回取り違えた**
      //   （①上限が効いていないと誤読 ②形の板が大きいと誤読）。上限の掛け方も別物で、
      //   絵の板は MB・形の板は**枚数**で切っている。分けて出せば、次の報告で
      //   どちらの上限が足りていないかが名指しになる。
      //   ⓘ #920 の正体は imgTexMB の側だった（プレイマット 16MB ＋ 背景 6MB）。
      glImgTexMB: weight.gl_imgTexMB ?? null,
      glImgTexN: weight.gl_imgTexN ?? null,
      glShapeTexMB: weight.gl_shapeTexMB ?? null,
      glShapeTexN: weight.gl_shapeTexN ?? null,
      glBufMB: weight.gl_bufMB ?? null,
      sndCount: weight.snd_count ?? null,
      sndMB: weight.snd_MB ?? null,
      // 🔴【続き755】CSSの背景・先読みの絵（registerHeldImage 参照）。allMB には足してある。
      heldImgMB: weight.heldImgMB ?? null,
      // 🔴【#634・2026-11-14】ここから下が合成レイヤーの見積り。
      layersMB: weight.layersMB ?? null,
      peakLayersMB,
      // 🔴【続き880】上限（layersMB）だけでは読み違える。同じ瞬間の下限と、除いた枚数。
      layersRootMB: weight.layersRootMB ?? null,
      layersNested: weight.layersNested ?? null,
      peakLayersRootMB,
      // 🔴【続き755】ピークの時のいちばん大きい1枚（何が量を作ったのか）。
      peakLayersTop,
      peakLayersTopMB,
      peakLayersTopSize,
      peakLayersCount,
      layerTop: weight.layerTop ?? null,
      layerTopMB: weight.layerTopMB ?? null,
      layerTopSize: weight.layerTopSize ?? null,
      layers3dMB: weight.layers3dMB ?? null,
      // 🔴【続き880】**走査そのものに掛かった時間**（#634 で「計器が不具合を作った」ので、
      //   60ms を超えたら作りを見直す合図——と自分で書いてあるのに、記録に残していなかった）。
      layerScanMs: weight.layerScanMs ?? null,
      layerScanned: weight.layerScanned ?? null,
      backdropMB: weight.backdropMB ?? null,
      peakBackdropMB,
      backdropCount: weight.backdropCount ?? null,
      promotedCount: weight.promotedCount ?? null,
      clipMB: weight.clipMB ?? null,
      audioEls: weight.audioEls ?? null,
      rankedWait: weight.rankedWait ?? null,
      // 🔴【#976・続き1009】不具合報告を書いている最中だったか（bug-report.js が登録する計器）。
      //   ⚠ この記録は**決まった欄だけ**を書くので、ここに足さないと残らない
      //     （計器を登録しただけでは記録に出ない＝測って気づいた）。
      repOpen: weight.rep_open ?? null,
      repPortrait: weight.rep_portrait ?? null,
      // 🔴【#974 #976 #990・続き1026】**「戻る」が来た回数**（back-guard.js が登録する計器）。
      //   墜落4件とも navType が `back_forward` なのにメモリはバラバラだったので、
      //   「画面端のスワイプ」と「iOS がページを捨てた」を見分けるためにここを読む。
      backHeld: weight.back_held ?? null,
      backOut: weight.back_out ?? null,
      backSec: weight.back_sec ?? null,
      // 🔴🔴【続き1086】**WebGL の文脈をいくつ作って、いくつ返したか**（board-3d.js の計器）。
      //   落ちる報告9件は「勝利演出の時と、縦向きで不具合報告を書いている時だけ」。
      //   どちらも盤面の WebGL を畳む所で、続き1075 までは畳む／戻すたびに文脈を
      //   作り直していた。文脈の漏れは**JSのメモリに1バイトも写らない**ので、
      //   #1018 の足あとは「61〜67MBで平ら」なまま死んでいた。
      //   ⇒ 続き1086 で**文脈を手放さない**ようにしたが、効いているかは手元では
      //     確かめられない（この端末は Safari ではなく、上限にも当たらない）。
      //   **次に落ちた報告でこの3つを読む**: made が増え続けていなければ効いている。
      glCtxMade: weight.gl_ctxMade ?? null,
      glCtxFreed: weight.gl_ctxFreed ?? null,
      glLoseExt: weight.gl_loseExt ?? null, // forceContextLoss が本当に効く端末か
      cleanExit,
      ...(extra || {}),
    };
    localStorage.setItem(KEY, JSON.stringify(rec));
    // 🔴【続き1061】足あとは**別の鍵**へ、**短い欄だけ**で。
    //   ⚠ 上の1件（KEY）の方が大事なので**後に**書く（容量で弾かれても本体は残る）。
    //   ⚠ 欄名を1文字にしてあるのは、32件ぶんが localStorage と行動ログの両方に乗るため。
    try {
      trail.push({
        t: rec.t,
        g: tag || null, // いま張った物の名前（noteBlackboxWeight の引数）
        T: totalNow, // 画像＋canvas
        A: allNow, // ＋WebGL・音・先読み
        H: now, // JSヒープ（iOS では 0）
        L: weight.layersMB ?? null, // 合成レイヤーの見積り（上限）
        X: weight.gl_texMB ?? null, // WebGL のテクスチャ
        D: weight.domNodes ?? null,
      });
      if (trail.length > TRAIL_MAX) trail = trail.slice(-TRAIL_MAX);
      localStorage.setItem(TRAIL_KEY, JSON.stringify(trail));
    } catch {
      /* 容量で弾かれても本体の記録は残っている */
    }
  } catch {
    /* localStorage不可（プライベートモード等）でも致命的でない */
  }
}

function navType() {
  try {
    return performance.getEntriesByType("navigation")[0]?.type ?? "unknown";
  } catch {
    return "unknown";
  }
}

// 現在の画面/対局コンテキストを更新（main.jsのrender購読から呼ぶ）。変化した時だけ書く。
export function setBlackboxContext(next) {
  const merged = { ...ctx, ...next };
  if (merged.inGame === ctx.inGame && merged.mode === ctx.mode) return;
  ctx = merged;
  writeRecord();
}

// 意図的にリロード/遷移する直前に呼ぶ（options-menuの「アプリ再読み込み」・update-checkerの
// 更新リロード等）。これを呼んでおけば、次回起動時にそのリロードを「不審な落下」と誤検知しない。
export function markCleanExit() {
  cleanExit = true;
  writeRecord();
}

// 【2026-10-31・続き643】**重い物を作った瞬間に、その場で測って保存する入口。**
//
// 🔴 **なぜ心拍（5秒ごと）では足りないか。** 勝利演出の全画面 canvas（約23MB）は
//    GATHER の約950msだけ生きて、終わると width=0 で手放される。手札の霧散も1枚あたり
//    8秒のTTLで消える。**5秒に1回の心拍では、いちばん重い瞬間を跨いでしまう確率が高い。**
//    #454/#446 の報告に canvas の山が1つも写っていなかったのは、計器が canvas を数えて
//    いなかったのが主因だが、仮に数えていても**測る時刻が合わない**ところだった。
//
// ⚠ この関数は localStorage へ**同期で書く**（記録は数百バイトなので実測で1ms未満だが、
//   演出のループの中から毎フレーム呼ぶ用途ではない）。**「作った直後に1回」だけ呼ぶ。**
//   落ちる前に保存されていないと意味が無いので、ここは書くのが正しい。
// ⚠ 第2引数 extraMB は「**DOM に入っていない画像**」のような、pageWeight（DOM を走査する）
//   では数えられない分を呼び元が自分で足すためのもの。new Image() で読んだだけの画像は
//   DOM に無いが端末のメモリは食う——勝利サマリの先読みがまさにそれで、**どの計器にも
//   写らない数十MBの山**だった。
export function noteBlackboxWeight(tag, extraMB) {
  writeRecord({
    weightTag: typeof tag === "string" ? tag.slice(0, 40) : null,
    extraMB: Number.isFinite(Number(extraMB)) ? Number(extraMB) : 0,
  });
}

// 【続き1224・#1124】**落ちる直前の数秒に、何が起きていたか。** 上の記録は5秒ごと、行動ログの保存も最後の数秒が
//   欠けるので、「選べる罠の後に落ちた」までしか分からなかった。鳴らした音の名前（＝どの演出か）を、起きた瞬間に
//   1つずつ書く。重さは測らない（DOM を見て回らない）ので、続けて呼んでよい。
const STEP_KEY = "so7-blackbox-steps-v1";
const STEP_MAX = 24;
let steps = [];
export function noteStep(name) {
  try {
    steps.push([Date.now(), String(name).slice(0, 32)]);
    if (steps.length > STEP_MAX) steps = steps.slice(-STEP_MAX);
    localStorage.setItem(STEP_KEY, JSON.stringify(steps));
  } catch {
    /* 書けなくても対局は止めない */
  }
}
// 前回の分。「落ちたと分かる最後の記録」から何秒前か、ではなく時刻のまま返す（読む側が並べる）
function readSteps() {
  try {
    const a = JSON.parse(localStorage.getItem(STEP_KEY) || "null");
    localStorage.removeItem(STEP_KEY);
    return Array.isArray(a) ? a.slice(-STEP_MAX) : null;
  } catch {
    return null;
  }
}

// 起動時に判定した「前回は不審終了っぽい」レポート（無ければnull）。main.jsがアクションログへ流す。
export function getBlackboxBootReport() {
  return bootReport;
}

// 不具合報告に載せる現況サマリ（bug-report.jsが使う）。
export function getBlackboxSummary() {
  let limitMB = 0;
  try {
    const lim = performance?.memory?.jsHeapSizeLimit;
    limitMB = lim ? Math.round(lim / 1048576) : 0;
  } catch {
    /* ignore */
  }
  const w = pageWeight();
  // 🔴【#543・2026-11-10】登録された計器（gl_* / snd_* など）と、新しく数えるように
  //   した欄（audioEls / rankedWait）も**そのまま載せる**。載せ忘れると「数えているのに
  //   報告に出ない」ことになり、続き643 で踏んだ穴とまったく同じになる。
  const 追加 = {};
  for (const k of Object.keys(w)) {
    if (k === "imgMB" || k === "canvasMB" || k === "canvasCount" || k === "totalMB") continue;
    if (k === "imgCount" || k === "domNodes") continue; // 既に bootReport 側で見ている
    追加[k] = w[k];
  }
  return {
    ...追加,
    navType: navType(),
    heapMB: heapMB(),
    peakHeapMB,
    heapLimitMB: limitMB,
    imgMB: w.imgMB,
    peakImgMB,
    canvasMB: w.canvasMB,
    canvasCount: w.canvasCount,
    peakCanvasMB,
    peakTotalMB,
    peakTag,
    tagPeaks,
    inGame: ctx.inGame,
    mode: ctx.mode,
    bootReport,
  };
}

// 🔴【続き1061】前回の足あと。**読むのは起動時の1回だけ**で、読んだらすぐ消す
//   （次の回の足あとと混ざらないように）。
function readTrail() {
  try {
    const a = JSON.parse(localStorage.getItem(TRAIL_KEY) || "null");
    return Array.isArray(a) ? a.slice(-TRAIL_MAX) : null;
  } catch {
    return null;
  }
}

function init() {
  const prev = readRecord();
  const prevTrail = readTrail();
  const prevSteps = readSteps();
  try {
    localStorage.removeItem(TRAIL_KEY);
  } catch {
    /* 消せなくても次の setItem で上書きされる */
  }
  trail = [];
  const now = Date.now();
  // 前回記録があり、クリーン終了マークが無く、つい先ほど（RECENT_MS以内）まで動いていて、
  // かつ「対局中だった」か「未捕捉エラーがあった」なら、不審な落下（クラッシュ/ブラウザによる
  // タブ破棄・再読込）の可能性が高い。タイトル画面での単なる手動リフレッシュ等（対局中でなく
  // エラーも無い）はノイズなのでフラグしない——狙いは「対局から突然タイトルに戻る」の追跡。
  const recent = prev && prev.cleanExit !== true && typeof prev.t === "number" && now - prev.t < RECENT_MS;
  // 🔴🔴【#977・続き1012】**不具合報告の画面が開いていた時も疑う。**
  //   #977「ショップ画面で不具合報告の画面を縦向きにしただけで落ちました」は、
  //   前回が対局中ではなかった（inGame:false・ショップ）ので、この門で **記録を
  //   わざと捨てていた** ⇒ 届いた報告は bootReport:null。#972・#974・#976 と合わせて
  //   4件目なのに、**4件とも落ちた時の数字が1行も無い**という事態になっていた。
  //   ⚠ 「タイトルでの手動リフレッシュはノイズ」という元の判断は変えていない——
  //     **報告画面が開いていた時だけ**を足す（いま追っている形そのもの）。
  if (recent && (prev.inGame === true || prev.lastError || prev.repOpen === 1)) {
    bootReport = {
      suspectedCrash: true,
      navType: navType(), // "reload"ならブラウザ/ユーザーによる再読込、"navigate"なら新規遷移
      secsSincePrev: Math.round((now - prev.t) / 1000),
      prevInGame: prev.inGame ?? null, // 落ちた時に対局中だったか
      prevMode: prev.mode ?? null, // "cpu" / "online" / "local" / "title" 等
      prevHeapMB: prev.heapMB ?? null,
      prevPeakHeapMB: prev.peakHeapMB ?? null, // メモリがどこまで膨らんでいたか＝負荷の指標
      prevImgMB: prev.imgMB ?? null, // 落ちる直前に画面が抱えていた画像の重さ（展開後の推定MB）
      prevPeakImgMB: prev.peakImgMB ?? null, // そのセッション中のピーク
      // 【続き643】canvas の量。🔴 **ここが無くて #441/#454 の決め手が出せなかった。**
      prevCanvasMB: prev.canvasMB ?? null,
      prevCanvasCount: prev.canvasCount ?? null,
      prevPeakCanvasMB: prev.peakCanvasMB ?? null,
      prevPeakTotalMB: prev.peakTotalMB ?? null, // 画像＋canvas の合計のピーク＝端末が苦しむ量
      prevPeakTag: prev.peakTag ?? null, // その合計のピークを出した場面（noteBlackboxWeight の引数）
      // 🔴 **場面ごとの最大（画像＋canvas の合計MB）。落ちた時に何を抱えていたかはここで読む。**
      //    例: {"victory-gather-canvas":59} なら、勝利演出の全画面canvasを張っていた時に59MB。
      prevTagPeaks: prev.tagPeaks ?? null,
      // 🔴🔴【続き1061】**落ちる直前の足あと**（古い順。1件＝1回の記録）。
      //   t=時刻 / g=その時に張った物 / T=画像＋canvas / A=＋WebGL・音 /
      //   H=JSヒープ / L=合成レイヤー / X=WebGLテクスチャ / D=DOMの数。
      //   ⚠ **増え方**を読むための欄。1枚の静止画（prevPeak*）では分からなかった
      //     「どこから急に増えたか」をここで見る。
      prevTrail: prevTrail ?? null,
      prevSteps, // 【続き1224】落ちる直前に鳴らした音（[時刻, 名前]）
      prevImgCount: prev.imgCount ?? null,
      prevDomNodes: prev.domNodes ?? null,
      // 【#543・2026-11-10】画像・canvas に写らない量。勝利演出の後に落ちる報告が6回目で、
      //   数えている量は下がり続けているのに落ちるため、**まだ数えていない所**を足した。
      prevAllMB: prev.allMB ?? null, // WebGL のテクスチャ・描画バッファ・音まで足した合計
      prevPeakAllMB: prev.peakAllMB ?? null,
      prevGlTex: prev.glTex ?? null,
      prevGlTexMB: prev.glTexMB ?? null,
      // 🔴【#920・続き940】合計だけでは読み違える（上の注）。絵の板／形の板に割った内訳。
      prevGlImgTexMB: prev.glImgTexMB ?? null,
      prevGlImgTexN: prev.glImgTexN ?? null,
      prevGlShapeTexMB: prev.glShapeTexMB ?? null,
      prevGlShapeTexN: prev.glShapeTexN ?? null,
      prevGlBufMB: prev.glBufMB ?? null,
      prevSndCount: prev.sndCount ?? null,
      prevSndMB: prev.sndMB ?? null,
      // 🔴【続き755】<img> でも canvas でもない画像（CSSの背景・先読み）。
      //   0 なら「手放す直しが効いた」、数MB残っていれば「まだ抱えている」が1行で分かる。
      prevHeldImgMB: prev.heldImgMB ?? null,
      prevAudioEls: prev.audioEls ?? null,
      prevRankedWait: prev.rankedWait ?? null, // 🔴 ランク戦の待機中だったか（#454・#543 とも待機中）
      // 🔴【#634・2026-11-14】合成レイヤーの見積り（layerWeight のコメントに実測と根拠）。
      //   **allMB には足していない**ので、落ちた時の本当の負荷は
      //   prevPeakAllMB ＋ prevPeakLayersMB（backdrop ぶんはさらに2〜3倍）で読む。
      prevLayersMB: prev.layersMB ?? null,
      prevPeakLayersMB: prev.peakLayersMB ?? null,
      // 🔴🔴【続き880】**この見積りは幅で読む。** prevPeakLayersMB は上限（入れ子の重複を
      //   含む＝実測で 91枚のうち 89枚が入れ子）、prevPeakLayersRootMB が下限。
      //   続き879 で「92MB が本命」と読んだのは、上限だけを見ていたため。
      prevLayersRootMB: prev.layersRootMB ?? null,
      prevLayersNested: prev.layersNested ?? null,
      prevPeakLayersRootMB: prev.peakLayersRootMB ?? null,
      prevLayerScanMs: prev.layerScanMs ?? null, // 計器そのものの重さ（60ms 超なら作り直す合図）
      // 🔴【続き755】**ピークの時にいちばん大きかった1枚**。#663 は 33MB（ピーク79MB）
      //   だったが数字しか無く、何が倍にしたのか分からなかった。ここで名前が分かる。
      prevPeakLayersTop: prev.peakLayersTop ?? null,
      prevPeakLayersTopMB: prev.peakLayersTopMB ?? null,
      prevPeakLayersTopSize: prev.peakLayersTopSize ?? null,
      prevPeakLayersCount: prev.peakLayersCount ?? null,
      prevLayers3dMB: prev.layers3dMB ?? null,
      prevBackdropMB: prev.backdropMB ?? null,
      prevPeakBackdropMB: prev.peakBackdropMB ?? null,
      prevBackdropCount: prev.backdropCount ?? null,
      prevPromotedCount: prev.promotedCount ?? null,
      prevClipMB: prev.clipMB ?? null,
      prevLastError: prev.lastError ?? null, // 直前の未捕捉エラー（あれば）
      // 🔴【#972・#974・続き997】**裏に回ったまま捨てられたのか、見えている最中に落ちたのか。**
      //   前者なら iOS のタブ破棄（打つ手はメモリを減らすこと）、後者ならその場の負荷。
      //   この1行が無いと、窓を広げたぶん混ざった「自分で読み込み直した」と見分けられない。
      prevWasHidden: prev.wasHidden ?? null,
      prevSecsHidden: typeof prev.hiddenAt === "number" ? Math.round((now - prev.hiddenAt) / 1000) : null,
      // 🔴【#976・続き1009】**不具合報告を書いている最中だったか。**
      //   #976 は「縦向きで不具合報告すると落ちる」の3件目だが、記録には prevMode "cpu" しか
      //   無く、**報告画面が開いていたかどうかが読めなかった**。bug-report.js が計器を
      //   登録する（rep_open / rep_portrait）ので、ここで前回ぶんを持ち越す。
      prevRepOpen: prev.repOpen ?? null,
      prevRepPortrait: prev.repPortrait ?? null,
      // 🔴【続き1026】**前回「戻る」が何回来ていたか。** 1回でも来ていれば、その端末では
      //   画面端のスワイプが実際に起きている＝#981「タブ切り替えが反応しちゃう」と同じ筋。
      prevBackHeld: prev.backHeld ?? null,
      prevBackOut: prev.backOut ?? null,
      prevBackSec: prev.backSec ?? null,
      // 🔴🔴【続き1086】**落ちる直前、WebGL の文脈をいくつ作って、いくつ返していたか。**
      //   made がどんどん増えていれば、畳む／戻すのたびに作り直している（＝続き1086 の
      //   直しが効いていない）。loseExt が 0 なら、その端末では文脈を返す道が無い。
      prevGlCtxMade: prev.glCtxMade ?? null,
      prevGlCtxFreed: prev.glCtxFreed ?? null,
      prevGlLoseExt: prev.glLoseExt ?? null,
    };
  }
  // 今回セッションの記録を開始（cleanExit=falseで初期化）。
  cleanExit = false;
  writeRecord({ sessionStart: now });

  // 未捕捉エラー/Promise拒否を localStorage 側にも残す（bug-report.jsのインメモリ捕捉は
  // リロードで消えるため、こちらは“落ちる直前のエラー”を次回起動へ持ち越す用）。
  const persistError = (msg) => {
    try {
      const r = readRecord() || {};
      r.lastError = String(msg).slice(0, 300);
      r.lastErrorAt = Date.now();
      r.cleanExit = false;
      localStorage.setItem(KEY, JSON.stringify(r));
    } catch {
      /* ignore */
    }
  };
  try {
    window.addEventListener("error", (e) => persistError(`${e?.message ?? ""} @ ${e?.filename ?? ""}:${e?.lineno ?? ""}`));
    window.addEventListener("unhandledrejection", (e) => persistError(`REJECTION: ${e?.reason?.message ?? e?.reason ?? ""}`));
    // 心拍。動いている間ずっと最終活動時刻＋ピークメモリを更新し続ける。
    setInterval(() => writeRecord(), HEARTBEAT_MS);
    // 🔴🔴【#972・#974・続き997】**裏に回る瞬間にも書く。**
    //   iOS は裏に回ったタブの時計を止め、しばらくすると**そのまま捨てる**（続き975 の
    //   「畳んで久々に開くと真っ黒」も同じ家族）。心拍は止まるので、最後の記録は
    //   「裏に回る前の5秒以内」ではなく**もっと古いもの**になり得る。
    //   ⚠ 写真を選ぶ画面（不具合報告に絵を添える時）でも裏に回るので、まさに #972 の場面。
    //   ⚠ `cleanExit` は**触らない**（意図的な再読み込みは markCleanExit が別に立てる）。
    const 裏に回った = () => {
      try { writeRecord({ hiddenAt: Date.now(), wasHidden: true }); } catch { /* ignore */ }
    };
    window.addEventListener("pagehide", 裏に回った);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") 裏に回った();
      else { try { writeRecord({ wasHidden: false }); } catch { /* ignore */ } }
    });
  } catch {
    /* ignore */
  }
}

init();
