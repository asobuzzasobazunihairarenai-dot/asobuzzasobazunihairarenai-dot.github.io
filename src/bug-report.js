// アプリ内「不具合報告」（ユーザー要望）。オプションメニューから開けるモーダルでコメントを
// 入力して送ると、その時点のアクションログ・コンソールログ・状況（バージョン/UA/画面/部屋ID）を
// 自動で添付して so7_bug_reports へ保存する（online.jsのsubmitBugReport）。管理者は管理者
// ダッシュボードの「不具合報告」から一覧を読める（so7_get_admin_bug_reports経由）。
//
// メール通知（「私に届く」）については、外部メール配信サービス（Resend等）を使うSupabase
// Edge Functionが別途必要なため、まずはDB保存＋管理者ダッシュボード表示で確実に届くように
// している。メール送信は後からEdge Functionを足せば、このinsertをトリガーに送れる。

import {
  submitBugReport,
  isOnlineMode,
  getCachedUser,
  getSelfSeat,
  onBugLogRequestEvents,
  broadcastBugLogRequest,
  onBugLogResponseEvents,
  broadcastBugLogResponse,
  uploadBugShot,
} from "./online.js";
import { getActionLogText, getCarriedActionLogText } from "./action-log.js";
import { 報告の縦向きを見直す, 打つ画面を付ける } from "./report-portrait.js";
import { getBlackboxSummary, registerBlackboxProbe } from "./crash-blackbox.js";
import { getPlayerName } from "./player-identity.js";
import { createBackdrop, createModalCloseX, setFoldText } from "./ui-helpers.js";
import { APP_VERSION } from "./app-version.js";
import { getState } from "./state.js";
import { isCpuBattleActive, isSelfCpuSubstituted, getCpuDifficulty, getCpuPlayerCount, getAfkCpuDifficulty } from "./cpu-battle-state.js";
// ユーザー要望2026-09-02「ログにCPUが何モードかなど様々な前提条件を入れておくのが今後に活かせる」。
// 不具合の再現条件になりやすい設定（CPUの強さ・2D表示・自動処理・演出オフ等）を、報告に必ず添える。
import { isFlatten2dMode, isIso25dMode } from "./tablet-2d-mode.js";
import { isFlightAnimationDisabled, isArrivalEffectDisabled, getContinuousGlowSetting } from "./motion-prefs.js";
import { isDeviceLight } from "./device-light.js";
import { isAutoPhaseSkipEnabled } from "./auto-phase-skip-setting.js";
import { getLang } from "./i18n.js";
import { isAutoProcessingEnabled } from "./card-effect-engine.js";
// 🔴【続き964】「🚨 動かなくなった時（緊急）」。オプションの基本設定と**同じものを**出す
//   （作る所は emergency-controls.js の1つだけ。ここに書き写すと片方だけ直して食い違う）。
import { shouldShowEmergencyControls, buildEmergencyControls } from "./emergency-controls.js";
import { isCellConfirmEnabled } from "./cell-confirm.js";
import { t } from "./ui-text.js"; // UI英語化フェーズ13
import { buildCardFace } from "./card-renderer.js";
// 【2026-10-11】「今の画面を伝える」用。盤面の絵をWebGLが実際に何枚描いているかを読む
// （#369「盤面が真っ白」はこの数字が0かどうかで一発で切り分けられた）。board-3d.js は
// main.js より下位のモジュールで、ここを import しても循環しない。
import { getBoard3dStats, probeBoard3dPixels, setBoard3dSuspended } from "./board-3d.js";

// ---- コンソールログの簡易リングバッファ（起動時にconsoleをフックして直近を保持する） ----
const CONSOLE_BUFFER_MAX = 300;
const consoleBuffer = [];
let consoleHooked = false;

// 🔴【#376・2026-11-11】**Error をそのまま JSON.stringify すると message が消える。**
//   name/message/stack は列挙可能なプロパティではないので {} か {"status":400} になる。
//   ⇒ console.error("○○ failed", err) という書き方が**アプリ中に何十か所もある**のに、
//     報告に届くのは「失敗した」という事実だけで、**理由が1文字も残っていなかった**。
//   ⚠ Supabase の一部のエラーは Error ではなく素のオブジェクト（message を持つ）なので、
//     stringify が {} になった時も message を拾う。
function stringifyLogArg(a) {
  if (typeof a === "string") return a;
  if (a instanceof Error) {
    const 名 = a.name || "Error";
    const 他 = [];
    for (const k of ["status", "statusCode", "code"]) if (a[k] !== undefined) 他.push(k + "=" + a[k]);
    return 名 + ": " + (a.message || "") + (他.length ? " (" + 他.join(" ") + ")" : "");
  }
  try {
    const s = JSON.stringify(a);
    if ((s === undefined || s === "{}") && a && typeof a.message === "string") return String(a.message);
    return s === undefined ? String(a) : s;
  } catch {
    return String(a);
  }
}

function installConsoleCapture() {
  if (consoleHooked) return;
  consoleHooked = true;
  // index.htmlの最初期インラインスクリプトが既にconsoleを包んでwindow.__so7ConsoleBufferへ
  // 蓄積している場合は、そちら（Tailwind等のモジュール前ログも取れる）を使うのでここでは
  // 二重に包まない。getConsoleLogText()がwindow.__so7ConsoleBufferを優先して読む。
  if (typeof window !== "undefined" && Array.isArray(window.__so7ConsoleBuffer)) return;
  // ユーザー報告「不具合報告でコンソールを取得できていません」。以前は warn/error だけを
  // 包んでいたため、console.log/info しか出ていない対局では添付が「(なし)」になっていた。
  // 不具合報告に載せる目的では log/info も拾う必要があるので全レベルを包む。
  // トレードオフ: console.log/info を包むと devtools の出力元表示がこの wrapper
  // （bug-report.js）になる（本来の呼び出し元の行が見えなくなる）。ただし今はアプリが
  // 自動でコンソールを添付するので、devtoolsを手でコピーする前提自体が薄れており許容する。
  // なお高頻度のデバッグログ（remote-move-animatorのBLINK_DEBUG等）は既定でオフにして
  // あるので、300件のリングバッファが無意味なログで溢れることはない。
  const levels = ["log", "info", "warn", "error"];
  for (const level of levels) {
    const original = console[level]?.bind(console);
    if (!original) continue;
    console[level] = (...args) => {
      try {
        const text = args.map(stringifyLogArg).join(" ");
        const ts = new Date().toISOString().slice(11, 23);
        consoleBuffer.push(`[${ts}] ${level.toUpperCase()}: ${text}`);
        if (consoleBuffer.length > CONSOLE_BUFFER_MAX) consoleBuffer.shift();
      } catch {
        /* キャプチャ失敗は無視（元のログ出力は必ず行う） */
      }
      original(...args);
    };
  }
  // 未捕捉エラーも拾う（スタックまで残す）。
  window.addEventListener("error", (e) => {
    const ts = new Date().toISOString().slice(11, 23);
    consoleBuffer.push(`[${ts}] UNCAUGHT: ${e?.message ?? ""} @ ${e?.filename ?? ""}:${e?.lineno ?? ""}`);
    if (consoleBuffer.length > CONSOLE_BUFFER_MAX) consoleBuffer.shift();
  });
  window.addEventListener("unhandledrejection", (e) => {
    const ts = new Date().toISOString().slice(11, 23);
    consoleBuffer.push(`[${ts}] UNHANDLED_REJECTION: ${String(e?.reason?.message ?? e?.reason ?? "")}`);
    if (consoleBuffer.length > CONSOLE_BUFFER_MAX) consoleBuffer.shift();
  });
}
installConsoleCapture();

function getConsoleLogText() {
  // 最初期インラインスクリプト（index.html）のバッファがあればそれを優先（モジュール前の
  // ログまで含む）。無い環境（テスト等）ではこのモジュール内のフォールバックバッファを使う。
  const early = typeof window !== "undefined" ? window.__so7ConsoleBuffer : null;
  return (Array.isArray(early) ? early : consoleBuffer).join("\n");
}

// ---- 対戦相手のログ収集（ユーザー要望「不具合報告時に相手全員のログも取得したい」） ----
// このモジュールはmain.jsから起動時にeager importされる（installConsoleCaptureのため）ので、
// ここで応答リスナーを常時登録しておけば、自分が報告者でなくても、他プレイヤーの報告時の
// 収集要求に自分のログを返せる。状態は一切変えない、online.jsの合図の上に乗るだけの処理。
// 🔴🔴【#915・続き940】**相手の応答にも「前回（読み込み直す前）のログ」を付ける。**
//   報告 #915「ゲート侵攻したら相手にバグが起きました」では、相手のログは**確かに集まって
//   いた**のに役に立たなかった——**不具合に当たった人は読み込み直す**ので、その人の
//   「今回」のログは、いちばん見たい時間帯より後から始まる。
//   （実測: 侵攻が 19:58:45 なのに、相手のログは 19:59:56 から＝28行だけだった）
//   #563 で自分のログには同じ手当てをしてある（withCarriedActionLog）。相手側にも要る。
//   ⚠ **末尾だけ**にする。応答は realtime の broadcast で運ぶので、丸ごと付けると
//     メッセージが大きくなりすぎて届かない。不具合の瞬間は前回ログの**終わり**に在る。
const PEER_CARRIED_MAX_CHARS = 30000;
const 改行 = String.fromCharCode(10); // 🔴 エスケープを書かない（置換の道具で何度も食われた）
function peerActionLogText() {
  const 今回 = getActionLogText();
  let 前回 = null;
  try {
    前回 = getCarriedActionLogText();
  } catch (err) {
    前回 = null;
  }
  if (!前回) return 今回;
  let 切った = 前回;
  if (切った.length > PEER_CARRIED_MAX_CHARS) {
    切った = "…（前回のログの古い方は省きました）" + 改行 + 切った.slice(-PEER_CARRIED_MAX_CHARS);
  }
  return (
    "==== この人の前回（再読み込み／落ちる前）のログ ====" + 改行 + 切った +
    改行 + "==== この人のここから今回 ====" + 改行 + 今回
  );
}

onBugLogRequestEvents((payload) => {
  if (!payload || !payload.requestId) return;
  try {
    const seat = getSelfSeat();
    broadcastBugLogResponse({
      requestId: payload.requestId,
      seat,
      name: getPlayerName(seat),
      actionLog: peerActionLogText(),
      consoleLog: getConsoleLogText(),
    });
  } catch (err) {
    console.error("bug log response failed", err);
  }
});

// 報告者側: 全プレイヤーへ収集要求をbroadcastし、一定時間だけ応答を集める。realtimeの
// 取りこぼし対策に何度か再送する（delegateToPlayerForEffectの再送と同じ考え方）。
// 自分自身の応答は（送信元には基本echoされないうえ）別途本文に添付するため座席で弾く。
async function collectPeerLogs(timeoutMs = 2500) {
  if (!isOnlineMode()) return [];
  const requestId = `buglog-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const selfSeat = getSelfSeat();
  const responses = new Map(); // seat（無ければname）-> { seat, name, actionLog, consoleLog }
  const unregister = onBugLogResponseEvents((payload) => {
    if (!payload || payload.requestId !== requestId) return;
    if (payload.seat && payload.seat === selfSeat) return;
    responses.set(payload.seat ?? payload.name ?? String(responses.size), payload);
  });
  broadcastBugLogRequest({ requestId });
  await new Promise((resolve) => {
    const resend = setInterval(() => broadcastBugLogRequest({ requestId }), 800);
    setTimeout(() => {
      clearInterval(resend);
      resolve();
    }, timeoutMs);
  });
  unregister();
  return [...responses.values()];
}

// 収集した自分＋相手のログを、見出し付きで1本のテキストに束ねる（so7_bug_reportsの
// action_log/console_log列にそのまま入れる。新しい列やSQLの追加は不要）。
// 🔴【#563・2026-11-11】**再入場・墜落の前のログを頭に付ける。**
//   ログはメモリだけなので、再読み込みした瞬間に消える——報告「ムーブフェイズで移動できず
//   再入場したらゲートにいた」では、**肝心の時間帯が丸ごと欠けていた**（35行しか無かった）。
//   ⚠ **今回のぶんの前に置く**（時系列どおり）。見出しで区切るので取り違えようがない。
//   ⚠ 前回のぶんが無い（初回起動・localStorage が使えない）時は何も足さない。
function withCarriedActionLog(text) {
  let carried = null;
  try {
    carried = getCarriedActionLogText();
  } catch (err) {
    carried = null;
  }
  if (!carried) return text;
  return "==== 前回（再読み込み／落ちる前）のログ ====\n" + carried + "\n==== ここから今回 ====\n" + text;
}

function sectionLabel(name, seat, kind, extra = "") {
  return `==== ${name ?? "?"}（${seat ?? "?"}${extra}）の${kind} ====`;
}
function buildCombinedLogs(peers) {
  let actionLog = withCarriedActionLog(getActionLogText());
  let consoleLog = getConsoleLogText();
  // オフライン/単独時は従来通り自分のぶんだけをそのまま返す（見出しも付けない）。
  if (!isOnlineMode()) return { actionLog, consoleLog };
  const selfSeat = getSelfSeat();
  const selfName = getPlayerName(selfSeat);
  actionLog = `${sectionLabel(selfName, selfSeat, "アクションログ", "／報告者")}\n${actionLog || "(なし)"}`;
  consoleLog = `${sectionLabel(selfName, selfSeat, "コンソール", "／報告者")}\n${consoleLog || "(なし)"}`;
  for (const p of peers) {
    actionLog += `\n\n${sectionLabel(p.name, p.seat, "アクションログ")}\n${p.actionLog || "(なし)"}`;
    consoleLog += `\n\n${sectionLabel(p.name, p.seat, "コンソール")}\n${p.consoleLog || "(なし)"}`;
  }
  return { actionLog, consoleLog };
}

// #187「手札が見えなくなる」の調査用。報告した瞬間の自分の手札の見え方を記録する。
// 再現手順が分からない（こちらでは再現できていない）不具合なので、次に起きた時に
// 「要素が無いのか／中身が空なのか／画面の外に出ているのか／透明なのか」を切り分けられる
// ようにしておく。中身（カード名）は載せない＝ここに隠し情報は入らない。
// 添付画像の下ごしらえ（ユーザー要望2026-08-29「不具合報告に任意でスクショを貼れるように」）。
// 長辺を1600pxまで縮めてWebPにする（元がPNGのスクショだと数MBになるため）。切り抜きはしない
// ——不具合の場所が画面の端にあることも多いので、画面全体をそのまま見たい。
const SHOT_MAX_DIMENSION = 1600;
const SHOT_WEBP_QUALITY = 0.82;
const SHOT_MAX_INPUT_BYTES = 10 * 1024 * 1024;

// 🔴【#972・#974・続き997】**描いたら、元の大きさの板をその場で手放す。**
//
//   報告「縦向きで不具合報告すると落ちることが多い」「CPU対戦中に縦向きで不具合報告して
//   いたら落ちました」。スマホのスクショは元の大きさで展開されるので、例えば 1179x2556 なら
//   1179×2556×4 ＝ **約12MB**（#223 の家族＝「幅×高さ×4バイト」）。以前はそれを
//   **縮小先の canvas（約4.7MB）と WebP の書き出しが終わるまで抱えたまま**だった
//   ＝いちばん苦しい瞬間に3つ同時。対局中の盤面に重なると、余力の少ない端末では落ち得る。
//   ⇒ ①描き終わったら元の板を手放す ②書き出したら canvas も手放す。
//   ⚠ **出来上がる絵は1ピクセルも変わらない**（長辺1600・WebP・画質0.82のまま）。
//   ⚠ これで必ず直るとは言えない（こちらでは落ちるところを再現できていない）。
//     あわせて crash-blackbox.js の方で**落ちた記録が届く**ようにした＝次は証拠から読める。
// 🔴🔴【続き1069・#974 の家族】**縮めてから展開する。**
//
//   続き997 で「描き終わったら元の板を手放す」ようにしたが、**展開そのもの**は今までどおり
//   元の大きさだった。iPhone のスクショ 1290x2796 なら **約14MB の板が一度は必ずできる**
//   （#223 の家族＝「幅×高さ×4バイト」）。対局中の盤面に重なる、いちばん苦しい瞬間に。
//   ⇒ 絵の**見出しだけ**を読んで大きさを先に知り、createImageBitmap に
//     **縮めた大きさで展開させる**（元の大きさの板を**一度も作らない**）。
//     実測: 14MB → **1.1MB**（737x1600）＝**約13MB 減る**。
//   ⚠ **出来上がる絵は今までと同じ**（長辺1600・WebP・画質0.82）。
//   ⚠ 見出しが読めない形式や、縮小つきの createImageBitmap が無い端末では
//     **今までどおりの道**へ落ちる（遊べなくなる方が悪い）。
//   ⚠ これで必ず直るとは言えない——**落ちる所はこちらで再現できていない**。
//     ⓘ 台では「報告画面を縦向きで開くだけ」は **26MB のまま増えなかった**（盤面は畳まれる）。
//       増えるのは**貼る時**だけ、と分かったのでここを削った。
function 絵の大きさを見出しから読む(buf) {
  try {
    const u8 = new Uint8Array(buf);
    const dv = new DataView(buf);
    // PNG: 署名8バイト ＋ IHDR（長さ4・型4）の後に 幅4・高さ4
    if (u8.length > 24 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) {
      return { w: dv.getUint32(16), h: dv.getUint32(20) };
    }
    // JPEG: 印を順に歩いて SOF（絵の大きさを持つ印）を探す
    if (u8.length > 4 && u8[0] === 0xff && u8[1] === 0xd8) {
      let i = 2;
      while (i + 9 < u8.length) {
        if (u8[i] !== 0xff) { i++; continue; }
        const m = u8[i + 1];
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
        const len = dv.getUint16(i + 2);
        if (len < 2) return null;
        const SOF = (m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf);
        if (SOF) return { h: dv.getUint16(i + 5), w: dv.getUint16(i + 7) };
        i += 2 + len;
      }
    }
  } catch (err) {
    /* 読めなければ今までどおりの道へ */
  }
  return null;
}

async function 縮めて展開する(file) {
  try {
    if (typeof createImageBitmap !== "function") return null;
    const 見出し = await file.slice(0, 131072).arrayBuffer();
    const 大きさ = 絵の大きさを見出しから読む(見出し);
    if (!大きさ || !大きさ.w || !大きさ.h) return null;
    const scale = Math.min(1, SHOT_MAX_DIMENSION / Math.max(大きさ.w, 大きさ.h));
    if (scale >= 1) return null; // 縮める必要が無いなら今までどおり
    const 板 = await createImageBitmap(file, {
      resizeWidth: Math.round(大きさ.w * scale),
      resizeHeight: Math.round(大きさ.h * scale),
      resizeQuality: "high",
      imageOrientation: "from-image",
    });
    // ⚠ 縮小に対応していない端末は、頼んでも元の大きさで返してくる。その時は使わない。
    if (!板 || !板.width || !板.height) return null;
    if (板.width > Math.round(大きさ.w * scale) + 2) { try { 板.close(); } catch (e) {} return null; }
    return 板;
  } catch (err) {
    return null;
  }
}

async function fileToShotBlob(file) {
  const 小さい板 = await 縮めて展開する(file);
  if (小さい板) {
    const canvas = document.createElement("canvas");
    canvas.width = 小さい板.width;
    canvas.height = 小さい板.height;
    canvas.getContext("2d").drawImage(小さい板, 0, 0);
    try { 小さい板.close(); } catch (err) { /* 手放せなくても致命的ではない */ }
    try {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", SHOT_WEBP_QUALITY));
      if (!blob) throw new Error(t("bug.attachFailedInline"));
      return blob;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  const objectUrl = URL.createObjectURL(file);
  let img;
  try {
    img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(t("bug.attachFailedInline")));
      image.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) throw new Error(t("bug.attachFailedInline"));
  const scale = Math.min(1, SHOT_MAX_DIMENSION / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  // 🔴 ここで元の大きさの板を手放す（下の書き出しの間、抱えたままにしない）。
  try { img.src = ""; } catch (err) { /* 手放せなくても致命的ではない */ }
  img = null;
  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", SHOT_WEBP_QUALITY));
    if (!blob) throw new Error(t("bug.attachFailedInline"));
    return blob;
  } finally {
    // 🔴 縮小先も手放す（報告を送り終えるまで抱えたままにしない）。例外で抜けても通る。
    canvas.width = 0;
    canvas.height = 0;
  }
}

// #194 の切り分け用（2026-09-01）。カード面（buildCardFace）を画面外に1枚描いて、
// タイトル・ルビ・効果文が「カード面の高さの何%の位置か」を測って返す。
// 手元のChromiumでは タイトル52.5% / 効果文58% になる。実機（iOS Safari）でこれが
// ずれていれば、ruby が行の高さを食っているという仮説が裏付けられる。
// 文字（カード名・効果文）は載せない＝隠し情報も個人情報も入らない。
function gatherCardFaceSnapshot() {
  try {
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:-9999px;top:0;width:300px;height:300px;pointer-events:none;";
    // ルビ付きのカード（収穫と種まき）で測る。無い場合はここで例外になり null を返す。
    host.appendChild(buildCardFace("orange-harvest-sow"));
    document.body.appendChild(host);
    const face = host.querySelector(".card-face");
    const fr = face.getBoundingClientRect();
    const pct = (el, key) => {
      if (!el || !fr.height) return null;
      const r = el.getBoundingClientRect();
      return { top: +(((r.top - fr.top) / fr.height) * 100).toFixed(1), h: +((r.height / fr.height) * 100).toFixed(1) };
    };
    const out = {
      face: [Math.round(fr.width), Math.round(fr.height)],
      title: pct(face.querySelector(".card-face-title")),
      rt: pct(face.querySelector(".card-face-title rt")),
      effect: pct(face.querySelector(".card-face-effect")),
      divider: pct(face.querySelector(".card-face-divider")),
      // 書体が実際に当たっているか（Webフォントが読めていないと行の高さも変わる）。
      titleFont: getComputedStyle(face.querySelector(".card-face-title") || face).fontFamily.slice(0, 60),
      fontsReady: typeof document.fonts?.status === "string" ? document.fonts.status : "unknown",
    };
    host.remove();
    return out;
  } catch (err) {
    return { error: String(err).slice(0, 120) };
  }
}

function gatherHandSnapshot() {
  try {
    const st = getState();
    const seat = getSelfSeat();
    const handTokens = (st?.tokens ?? []).filter(
      (t) => t.kind === "card" && t.location?.zone === "hand" && t.location.player === seat
    ).length;
    const els = [...document.querySelectorAll(".hand-card.is-self")];
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cards = els.slice(0, 12).map((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const mount = el.querySelector(":scope > .card-face-mount");
      return {
        x: Math.round(r.left),
        y: Math.round(r.top),
        w: Math.round(r.width),
        h: Math.round(r.height),
        onScreen: r.right > 0 && r.left < vw && r.bottom > 0 && r.top < vh,
        vis: cs.visibility,
        disp: cs.display,
        op: cs.opacity,
        bg: cs.backgroundImage === "none" ? "none" : "image",
        face: mount ? mount.children.length : -1, // -1=マウント自体が無い、0=空
      };
    });
    return { seat, handTokens, elements: els.length, viewport: vw + "x" + vh, cards };
  } catch (e) {
    return { error: String(e).slice(0, 120) };
  }
}

// #223（iPhoneでCPU戦中にアプリが落ちてタイトルへ戻る）の切り分け用: その瞬間の「画面の重さ」。
// iOS は端末のメモリが厳しくなるとページのプロセスごと落とすため、落ちた時に何をどれだけ
// 抱えていたかが分かると原因を追える。画像は幅×高さ×4バイトで効くので、DOM上の <img> から
// 実寸を合計する（背景画像は実寸が同期で取れないので枚数だけ）。個人情報・伏せ情報は含めない。
const IMAGE_EXT = [".webp", ".png", ".jpg", ".jpeg", ".gif"];
function gatherWeightSnapshot() {
  try {
    let imgBytes = 0;
    let imgCount = 0;
    for (const im of document.querySelectorAll("img")) {
      if (!im.naturalWidth) continue;
      imgCount++;
      imgBytes += im.naturalWidth * im.naturalHeight * 4;
    }
    let canvasBytes = 0;
    let canvasCount = 0;
    for (const c of document.querySelectorAll("canvas")) {
      canvasCount++;
      canvasBytes += c.width * c.height * 4;
    }
    let fetched = 0;
    try {
      const seen = new Set();
      for (const e of performance.getEntriesByType("resource")) {
        if (!IMAGE_EXT.some((x) => e.name.split("?")[0].toLowerCase().endsWith(x))) continue;
        if (seen.has(e.name)) continue;
        seen.add(e.name);
        fetched++;
      }
    } catch {}
    return {
      domNodes: document.getElementsByTagName("*").length,
      imgCount,
      imgMB: Math.round(imgBytes / 1048576),
      canvasCount,
      canvasMB: Math.round(canvasBytes / 1048576),
      fetchedImages: fetched,
      dpr: window.devicePixelRatio || 1,
    };
  } catch {
    return null;
  }
}
// 【2026-10-11・ユーザー提案】**「今の画面を伝える」。報告した人が何を見ていたかを文字で残す。**
// 「debugの機能に、画像添付以外に『今の画面を伝える』とかもあってもいいかも！どう？」への対応で、
// **画像ではなく文字にした**のが肝:
//   ・画像は添付できないことがある（#376 は未解決。10/5 の7件は全滅した）し、試遊（未ログイン）では
//     そもそも Storage へ上げられない。**文字は報告の本体に入るので必ず届く。**
//   ・ブラウザから本物のスクリーンショットは自動では撮れない（撮影許可のダイアログか、画面を
//     描き直す外部ライブラリが要る）。だから「文字で画面の状態を書き出す」が現実的な最善。
// この数日の #369（盤面が真っ白）・#389（モーダルが出ない＝実は画面最上部に17pxで出ていた）・
// #391 は、どれも「その時画面に何が出ていたか」が分からず推測に時間を使った。下の項目は全部、
// あの3件を1回で切り分けられるものだけに絞ってある。
//
// **撮る時点は「報告の画面を開いた瞬間」**（送信時ではない）。報告モーダル自体が画面を覆って
// しまうので、送信時に撮ると「報告モーダルが出ている画面」しか残らない。
// 個人情報・伏せ情報は入れない——**カード名・手札の中身は載せず、数と位置だけ**にする。
// 画面に出ているボタンの文字は入る（プレイヤー名がボタンに出ている場合があるので、
// 送るかどうかはチェックで選べるようにしてある）。
function gatherScreenSnapshot() {
  const clip = (s, n = 70) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const num = (sel) => {
    try {
      return document.querySelectorAll(sel).length;
    } catch {
      return -1;
    }
  };
  const shown = (el) => {
    if (!el) return false;
    try {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    } catch {
      return false;
    }
  };
  // 盤面の縮尺。main.js の currentStageScale は外へ出していないので、実際に当たっている
  // body の transform から読む（物差しを2つ持たない＝#378 で踏んだ形を避ける）。
  const stageScale = (() => {
    try {
      const tr = getComputedStyle(document.body).transform;
      if (!tr || tr === "none") return 1;
      const m = tr.match(/matrix(?:3d)?\(([^)]+)\)/);
      if (!m) return 1;
      return +parseFloat(m[1].split(",")[0]).toFixed(3);
    } catch {
      return null;
    }
  })();
  const out = { at: new Date().toISOString() };

  // ① 画面（#378 の黒余白・縦向きで来た時の切り分け）
  try {
    const vv = window.visualViewport;
    out.view = {
      inner: window.innerWidth + "x" + window.innerHeight,
      visual: vv ? Math.round(vv.width) + "x" + Math.round(vv.height) : null,
      orientation: window.innerWidth >= window.innerHeight ? "landscape" : "portrait",
      stageScale,
      rotateNotice: shown(document.getElementById("rotate-device-overlay")),
      // 起動中の「読み込み中」が消え残っていないか（続き568 で入れた覆い。三重の保険を
      // 付けたが、残っていたら盤面を隠す）。
      bootLoading: !!document.getElementById("boot-loading"),
      scrollY: Math.round(window.scrollY || 0),
      // 🔴 【#452・2026-10-31】**ここが無くて切り分けできなかった。**
      // 報告 #452 の画像では、画面の下に黒い帯が出ているのに
      // inner も visual も同じ 932x371 で**食い違いが無い**（＝続き559 で直した
      // 「visualViewport だけが変わる」形ではない）。つまり**ブラウザが短い値を返したまま**で、
      // アプリ側からは「本当は 430 ある」と知る手がかりが1つも無かった。
      //
      // 手がかりになるのは次の2つ:
      //   ・standalone（ホーム画面から開いたアプリ）なら**ブラウザの枠が無い**ので、
      //     見えている高さは端末の画面とほぼ同じはず。短ければ**値が古い**と言える。
      //   ・Safari で開いているなら、下のバーのぶん短いのは**正常**。
      // ⇒ この2つを区別するために standalone と端末の画面サイズを残す。
      // ⚠ **判定して直す所まではまだ入れていない**（iPad の分割表示など、standalone でも
      //   本当に小さい場合があるため。次の報告でこの3行を見てから決める）。
      standalone: (() => {
        try {
          if (window.navigator && window.navigator.standalone === true) return "ios-home";
          if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return "standalone";
          if (window.matchMedia && window.matchMedia("(display-mode: fullscreen)").matches) return "fullscreen";
          return "browser";
        } catch (e) {
          return "?";
        }
      })(),
      screen: (() => {
        try {
          return screen.width + "x" + screen.height + " avail " + screen.availWidth + "x" + screen.availHeight;
        } catch (e) {
          return null;
        }
      })(),
      outer: window.outerWidth + "x" + window.outerHeight,
      clientH: document.documentElement ? document.documentElement.clientHeight : null,
      dpr: window.devicePixelRatio || 1,
    };
  } catch (e) {
    out.view = { error: clip(e, 80) };
  }

  // ② 画面に出ている覆い・モーダル（#389「モーダルが出ない」はこれ一発で分かった）。
  //    body の直下だけを見る——このアプリのモーダル・背景・オープニングは全部 body 直下に
  //    付くので、新しいモーダルが増えても勝手に拾える（名前を決め打ちしない）。
  try {
    const layers = [];
    for (const el of document.body.children) {
      if (!shown(el)) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const head =
        el.querySelector("h1, h2, h3, [class*='title'], [class*='Title']")?.textContent || el.textContent;
      layers.push({
        el: (el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 3).join(".") : "")).slice(0, 70),
        z: cs.zIndex === "auto" ? 0 : +cs.zIndex || 0,
        pos: cs.position,
        box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(","),
        head: clip(head, 60),
      });
    }
    layers.sort((a, b) => b.z - a.z);
    // 【2026-11-14】見取り図を描くので、取りこぼさないよう 14 → 24 へ（1件あたり数十バイト）。
    out.layers = layers.slice(0, 24);
  } catch (e) {
    out.layers = [{ error: clip(e, 80) }];
  }

  // ③ 手番・フェイズ・優先権・承認待ち（「操作を待っているのに気づけない」系の切り分け）
  try {
    const st = getState();
    out.turn = {
      turnPlayer: st?.turnPlayer ?? null,
      turnNumber: st?.turnNumber ?? null,
      roundNumber: st?.roundNumber ?? null,
      turnPhase: st?.turnPhase ? `${st.turnPhase.player}/${st.turnPhase.phase}` : null,
      priority: st?.priorityPlayer ? `${st.priorityPlayer}(${st.priorityPhase ?? "?"})` : null,
      pendingFinalLock: st?.pendingFinalLock?.attacker ?? null,
      pendingContact: st?.pendingContact ? `${st.pendingContact.attacker}->${st.pendingContact.defender}` : null,
      pendingTimerToggle: !!st?.pendingTimerToggle,
    };
  } catch (e) {
    out.turn = { error: clip(e, 80) };
  }

  // ④ 光っている候補の数（#383 の駒ハイライト・#375 の奪われたスロット・あと1色 など）。
  //    クラス名は当てずっぽうで書かず、実際に main.js が付けている名前を使っている（続き569 の教訓）。
  out.highlights = {
    cells: num("#game-table .cell"),
    moveCells: num("#game-table .cell.phase-move-highlight"),
    effectCells: num("#game-table .card-effect-target-cell"),
    effectPieces: num("#game-table .piece.is-effect-target-piece"),
    pickTargets: num("#game-table .is-pick-target"),
    pickable: num("#game-table .is-pickable"),
    oneAway: num("#game-table .is-one-away"),
    justRobbed: num("#game-table .lock-slot.is-just-robbed"),
    pieces: num("#game-table .piece"),
    lockSlots: num("#game-table .lock-slot"),
    selfHandCards: num(".hand-card.is-self"),
  };

  // ⑤ 盤面が本当に描けているか（#369「盤面が真っ白」の決め手）。
  //    WebGLが描く板が0枚で、かつ CSS 側の絵も剥がされている（board-3d-on）と、
  //    **何も見えない盤面**になる。CSSの隠し方は `background-image: none` なので、
  //    display や opacity ではなく背景画像の有無で見る（続き556 で踏んだ形）。
  try {
    const s = getBoard3dStats();
    // 【#590・2026-11-12】「ゲーム終了後、盤面が真っ暗」。続き683 から**勝利演出の間だけ
    //   WebGL を畳む**（GPU側の持ち物を返す）ようにしたばかりなので、まずそこを疑えるように
    //   「畳んでいたか」を残す。⚠ 畳んでいる間は CSS が盤面を描くので、ここが 1 なら
    //   「畳んだまま」ではなく「畳んだあと CSS でも描けていない」という別の話になる。
    // 🔴 canvasOk / wantDrawMs は続き696 で board-3d 側に足したのに**ここへ載せ忘れていた**
    //    ので、#614 でもまた読めなかった（続き643 の「数えているのに報告に出ない」穴）。
    out.board = { webglActive: s.active, suspended: s.suspended ? 1 : 0, quads: s.quads, textures: s.textures, rebuildMs: s.rebuildMs, frameMs: s.frameMs, canvasOk: s.canvasOk, wantDrawMs: s.wantDrawMs };
    // 🔴 #590 / #601 / #614 は3回とも「読める数字は全部正常なのに真っ暗」だった。
    //    ⇒ canvas の画素を25点だけ読む。色あり:0 なら **WebGLが黒い絵を描いている**、
    //      色あり>0 なら **絵は描けていて、別の何かが覆っている**——ここで二分できる。
    out.board.pixels = probeBoard3dPixels();
  } catch (e) {
    out.board = { error: clip(e, 80) };
  }
  try {
    const arts = [...document.querySelectorAll(".board-card, .piece-face, .stack-top, .playmat-bg")].slice(0, 60);
    out.board.cssStripped = document.body.classList.contains("board-3d-on");
    out.board.artworkShown = arts.filter((el) => getComputedStyle(el).backgroundImage !== "none").length;
    out.board.artworkTotal = arts.length;
  } catch (e) {
    out.board.artworkError = clip(e, 80);
  }

  // ⑥ いま押せるボタンの文字（「何を押せばいいか分からない」系の報告で効く）。
  // 🔴【2026-11-18・#720 の教訓】**先頭から16個で切ると、いちばん知りたいボタンが毎回落ちる。**
  //   モーダルは body の**末尾**に足されるので、文書の順で16個取ると「盤面の脇のアイコン＋
  //   フェイズの帯」で埋まり、**開いていたモーダルの中のボタンが1つも入らない**。
  //   #720 では「プレイヤー選択モーダルに自分の席のボタンが在ったのか」が
  //   いちばんの手がかりだったのに、この16個の壁で読めなかった（手元で作って測り直す
  //   遠回りになった）。⇒ **前と後ろの両方から取る**（後ろ＝新しく足された層＝いま開いて
  //   いるもの）。間を飛ばした時はそう書く——数が合わないまま並べると「これで全部」と
  //   読み違える。
  try {
    const 全部 = [...document.querySelectorAll("button")]
      .filter((b) => shown(b))
      .map((b) => clip(b.textContent || b.getAttribute("aria-label") || b.id, 24))
      .filter((s) => s.length > 0);
    const 前 = 12;
    const 後 = 8;
    out.buttons =
      全部.length <= 前 + 後
        ? 全部
        : [...全部.slice(0, 前), "…(" + (全部.length - 前 - 後) + "個 省略)", ...全部.slice(-後)];
  } catch (e) {
    out.buttons = [clip(e, 80)];
  }

  // 🔴 ⑦【2026-11-14・#617 の教訓】**「押せるはずなのに押せない」を名指しする。**
  //   #617（練習中の帯が「ここでやめる」に重なっていた）は、②の layers に箱も重なり順も
  //   残っていたのに、**人が見比べないと分からなかった**。⇒ その場で機械に見比べさせる。
  //   このアプリの当たり判定は `elementsFromPoint` の自前判定（教訓4）なので、
  //   **同じ見方で**「ボタンの中心にいま何が居るか」を見ればそのまま答えになる。
  //   ⚠ 出るのは覆われていた物だけ（ふだんは 0 件＝空振りしない計器かどうかは
  //     「0しか出ない計器ではない」ことを #617 の再現で確かめてある）。
  //   ⚠ 中心が隠れていても端が押せることはあるので、断定ではなく手がかりとして読む。
  try {
    const 名 = (el) =>
      (el.tagName.toLowerCase() +
        (el.id ? "#" + el.id : "") +
        (el.className && typeof el.className === "string"
          ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".")
          : "")).slice(0, 56);
    // 🔴 **覆っている物でまとめる。** 実測で、モーダルの覆い（backdrop）が出ていると
    //   アイコン列の8個が一斉に挙がって一覧が埋まり、肝心の1件が押し出された。
    //   「何が」「いくつ」覆っているかを1行にすれば、どちらも読める。
    const 束 = new Map();
    const 的 = [...document.querySelectorAll("button, [role='button']")].filter(shown).slice(0, 48);
    for (const b of 的) {
      const r = b.getBoundingClientRect();
      const top = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2)[0];
      if (!top || top === b || b.contains(top)) continue;
      // その要素が「ボタンの中身」なら覆いではない（子も自分の一部）。
      if (top.closest && top.closest("button, [role='button']") === b) continue;
      // 🔴 **親が子を覆うのは普通**（スクロールする入れ物など）。実測で
      //   `#turn-event-stock-prev-list` が中のチップを覆っていると出て、誤報だった。
      if (top.contains && top.contains(b)) continue;
      const k = 名(top);
      if (!束.has(k)) 束.set(k, { by: k, n: 0, els: [] });
      const v = 束.get(k);
      v.n++;
      if (v.els.length < 3) v.els.push(名(b) + "（" + clip(b.textContent || b.getAttribute("aria-label"), 16) + "）");
    }
    out.covered = [...束.values()].sort((a, b) => a.n - b.n).slice(0, 6);
  } catch (e) {
    out.covered = [{ error: clip(e, 80) }];
  }
  return out;
}

function gatherContext() {
  let roomId = null;
  try {
    // 部屋IDはURLハッシュ/クエリに載っていることがある。無ければnull。
    roomId = new URLSearchParams(location.search).get("game") || null;
  } catch {
    /* noop */
  }
  // ユーザー要望2026-08-08（#48）: 不具合報告に「オンライン/ローカル/CPU戦のどれか」「各座席が
  // 人間かCPUか」等の対局コンテキストを載せる（後から状況を切り分けやすくするため）。
  let gameContext = null;
  try {
    const st = getState();
    gameContext = {
      mode: isOnlineMode() ? "online" : isCpuBattleActive() ? "cpu-battle(1P)" : "local",
      selfSeat: getSelfSeat(),
      activePlayers: st?.activePlayers ?? null,
      turnPlayer: st?.turnPlayer ?? null,
      selfCpuSubstituted: isSelfCpuSubstituted(), // 自席がAFKでCPU代行中か
      // --- 再現条件になりやすい前提（ユーザー要望2026-09-02） ---
      cpuDifficulty: (() => { try { return getCpuDifficulty(); } catch { return null; } })(), // 新人/中級/上級/最強
      cpuPlayerCount: (() => { try { return getCpuPlayerCount(); } catch { return null; } })(),
      afkCpuDifficulty: (() => { try { return getAfkCpuDifficulty(); } catch { return null; } })(),
      settings: {
        flat2d: (() => { try { return isFlatten2dMode(); } catch { return null; } })(), // 盤面を平らな2D表示に
        iso25d: (() => { try { return isIso25dMode(); } catch { return null; } })(),
        autoProcessing: (() => { try { return isAutoProcessingEnabled(); } catch { return null; } })(), // カード効果の自動処理
        autoPhaseSkip: (() => { try { return isAutoPhaseSkipEnabled(); } catch { return null; } })(), // 自動送り
        noFlightAnim: (() => { try { return isFlightAnimationDisabled(); } catch { return null; } })(),
        noArrivalEffect: (() => { try { return isArrivalEffectDisabled(); } catch { return null; } })(),
        deviceLight: (() => { try { return isDeviceLight(); } catch { return null; } })(), // 重い演出だけ減らす（この端末）
        noContinuousGlow: (() => { try { return getContinuousGlowSetting(); } catch { return null; } })(),
        cellConfirm: (() => { try { return isCellConfirmEnabled(); } catch { return null; } })(), // 「このマスでいいですか？」
        lang: (() => { try { return getLang(); } catch { return null; } })(),
        theme: document.body.classList.contains("theme-light") ? "light" : "dark",
        phoneDevice: document.body.classList.contains("is-phone-device"),
        fullScreen: !!document.fullscreenElement,
      },
    };
  } catch {
    /* noop */
  }
  return {
    version: APP_VERSION,
    userAgent: navigator.userAgent,
    screen: `${window.innerWidth}x${window.innerHeight}`,
    href: location.href,
    roomId,
    at: new Date().toISOString(),
    gameContext,
    hand: gatherHandSnapshot(), // #187: 手札が見えなくなる件の切り分け用
    weight: gatherWeightSnapshot(), // #223: 落ちた瞬間の画面の重さ（画像・DOM・canvas）
    cardFace: gatherCardFaceSnapshot(), // #194: カード面のタイトル/ルビ/効果文の位置（実機の実測値）
    // リロードを跨ぐブラックボックス（crash-blackbox.js）: メモリのピーク・遷移種別・前回セッションの
    // 不審終了（＝落ちてタイトルに戻った疑い）を載せる。「スマホでたまに落ちる」原因追跡用。
    blackbox: (() => {
      try {
        return getBlackboxSummary();
      } catch {
        return null;
      }
    })(),
  };
}

let modalEl = null;
let backdropEl = null;

let pasteHandler = null; // 報告モーダルが開いている間だけ有効な Ctrl+V 受け取り

// 🔴🔴【#972・#974・#976・続き1009】**報告を書いている間は、盤面の WebGL を畳む。**
//   報告3件「縦向きで不具合報告すると落ちる」。続き997 で足した記録が #976 で初めて届き、
//   読める形になった:
//     secsSincePrev **8** ／ prevWasHidden **null**（＝裏に回っていない＝**見えている最中**）
//     ／ prevLastError **null**（例外なし）／ prevAllMB **53**・ピーク 75（＝量としては軽い）
//     ／ prevMode "cpu"・prevInGame true ／ standalone "ios-home"・dpr 3
//   ＝**量で落ちたのではない。** そして同じ報告の console に、開き直した後の端末で
//     「WebGL context lost」が**2回**出ていた（title 画面で、である）。
//   🔴 縦横を変えるたびに**描画バッファが作り直される**（手元の実測: 横 11MB → 縦 4MB →
//     横 11MB）。iOS で文脈が落ちると board-3d は作り直しに行く（#278 の道）ので、
//     **文章を打っている間ずっと、覆われて誰も見ていない盤面のために作り直しが走る**。
//   ⇒ 報告を書いている間は畳む。**見えないものを描かない**だけで、新しい仕組みは作らない
//     （勝利演出が続き683 から使っている道をそのまま借りる）。
//   ⚠ 畳むのは**開いた時の画面の記録（gatherScreenSnapshot）を撮った後**。
//     あれには「WebGLが黒い絵を描いていないか」の画素の計器が入っている（#590/#601/#614）ので、
//     先に畳むと**その計器が毎回 null になる**。
//   ⚠ 畳んでいる間は CSS が同じ絵を描く（＝見た目は変わらない。しかも覆いで暗い）。
//   ⚠ **必ず対で動かす**ので、取りこぼし用の保険タイマーを置く（勝利演出と同じ）。
let board3d畳んだ = false;
let board3d保険 = null;
const BOARD3D_REPORT_MAX_MS = 600000; // 10分（長文を書く人が居るので、演出の3分より長く）
function 盤面を畳む() {
  if (board3d畳んだ) return;
  board3d畳んだ = true;
  try { setBoard3dSuspended(true); } catch (err) { /* 畳めなくても報告は書ける */ }
  clearTimeout(board3d保険);
  board3d保険 = setTimeout(() => 盤面を戻す(), BOARD3D_REPORT_MAX_MS);
}
function 盤面を戻す() {
  clearTimeout(board3d保険);
  board3d保険 = null;
  if (!board3d畳んだ) return;
  board3d畳んだ = false;
  try { setBoard3dSuspended(false); } catch (err) { /* 戻せなくても CSS描画で見える */ }
}

// 🔴【#976・続き1009】**次に落ちた時、「報告を書いている最中だったか」を読めるようにする。**
//   #976 の記録には prevMode "cpu" しか無く、**報告画面が開いていたかどうかが分からなかった**
//   （報告の文面を信じるしかなかった）。⇒ 心拍（5秒ごと）が拾う計器として登録する。
//   ⚠ 返すのは数字だけ・走査はしない（crash-blackbox の決まり）。
//   ⚠ 縦の作りかどうかも一緒に（印は report-portrait.js が1か所で付けている）。
registerBlackboxProbe("rep", () => ({
  open: modalEl ? 1 : 0,
  portrait: document.body.classList.contains("so7-report-portrait") ? 1 : 0,
}));

let 打つ画面を外す = null; // 【#1088】
function close() {
  打つ画面を外す?.();
  打つ画面を外す = null;
  if (pasteHandler) { window.removeEventListener("paste", pasteHandler); pasteHandler = null; }
  modalEl?.remove();
  backdropEl?.remove();
  modalEl = null;
  backdropEl = null;
  // 閉じたら元に戻す（縦のままだと「横向きにしてください」に戻る＝それが正しい）。
  報告の縦向きを見直す();
  盤面を戻す(); // 【#976・続き1009】畳んでいた WebGL を戻す
}

export function openBugReportModal() {
  if (modalEl) return;
  // 【2026-10-11】画面の状態は**ここで撮る**。この下で報告モーダルと背景を body へ足すと、
  // 報告した人が見ていた画面はその覆いの下に隠れてしまう（送信時に撮ると「報告モーダルが
  // 出ている画面」しか残らない）。
  const screenAtOpen = gatherScreenSnapshot();
  const openedAt = Date.now();
  // 🔴【#972・#974・#976・続き1009】記録を撮った**後**に畳む（上の覚え書き）。
  盤面を畳む();
  // blocksGame:false（続き455）。この背景は「盤面のタップを透かさない」ためだけに要る。
  // 続き455で `.so7-modal-backdrop` を「ゲームの進行を止める印」にも流用したため、
  // **不具合報告を書いている間ずっとフェイズが進まなくなっていた**（実機ログ:
  // blocker "backdrop>div#bug-report-modal" でフェイズが最大16秒待たされていた）。
  // 報告は対局中に書くものなので、報告している最中に対局が固まるのは本末転倒。
  // 対局の流れに属さない「アプリが出すウィンドウ」なので、進行の妨害からは外す。
  // 【#431】モーダル（style.css で 100095）とセットで最前面へ。10040 のままだと
  // 背景だけが他の覆いの下に潜り、モーダルは前・背景は後ろという食い違いになる。
  backdropEl = createBackdrop(close, { dim: true, zIndex: 100094, blocksGame: false });
  // 🔴【続き967】縦向きで書く時、この覆いは**画面の外まで広げる**必要がある
  //   （縦ではステージが画面の真ん中の細い帯になるので、既定の inset:0 では帯しか覆えず、
  //    左右に盤面が覗く＝実測で確認）。style.css が目印で見分けるための印。
  backdropEl.classList.add("bug-report-backdrop");
  modalEl = document.createElement("div");
  modalEl.id = "bug-report-modal";

  const title = document.createElement("div");
  title.className = "bug-report-title";
  title.textContent = t("bug.title");

  const desc = document.createElement("div");
  desc.className = "bug-report-desc";
  setFoldText(desc, t("bug.desc"));

  // 🔄【続き968】ユーザー要望「不具合報告画面を横向きで開いている時に縦にもできるよ的な
  //   ことを教えてあげたい！」。続き967 で縦向きを許したが、**黙っていては誰も気づかない。**
  //   ⚠ **出し分けは CSS に任せる**（指で押す端末が横向きの時だけ）。ここで判定すると、
  //     開いたまま回した時に古いまま残る——向きは変わり続けるので、作る時の値で決めない。
  const rotateHint = document.createElement("div");
  rotateHint.className = "bug-report-rotate-hint";
  rotateHint.textContent = t("bug.rotateHint");

  const textarea = document.createElement("textarea");
  textarea.className = "bug-report-textarea";
  textarea.placeholder = t("bug.placeholder");
  textarea.rows = 6;

  const status = document.createElement("div");
  status.className = "bug-report-status";

  // --- 画像の添付（任意。ユーザー要望2026-08-29）--------------------------------
  // 選択・貼り付け(Ctrl+V)・ドラッグ＆ドロップの3通りで受け取り、送る直前にWebPへ縮めてから
  // Storageへ上げる。画像の送信に失敗しても、本文とログの送信は必ず行う。
  let shotBlob = null;
  const attachWrap = document.createElement("div");
  attachWrap.className = "bug-report-attach";

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.style.display = "none";

  const attachBtn = document.createElement("button");
  attachBtn.type = "button";
  attachBtn.className = "bug-report-attach-btn";
  attachBtn.textContent = t("bug.attach");
  attachBtn.addEventListener("click", () => fileInput.click());

  const attachHint = document.createElement("div");
  attachHint.className = "bug-report-attach-hint";
  attachHint.textContent = t("bug.attachHint");

  const preview = document.createElement("div");
  preview.className = "bug-report-attach-preview";
  preview.style.display = "none";
  const previewImg = document.createElement("img");
  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "bug-report-attach-remove";
  removeBtn.textContent = t("bug.attachRemove");
  removeBtn.addEventListener("click", () => setShot(null));
  preview.append(previewImg, removeBtn);

  function setShot(file) {
    if (previewImg.src) URL.revokeObjectURL(previewImg.src);
    if (!file) {
      shotBlob = null;
      previewImg.removeAttribute("src");
      preview.style.display = "none";
      attachBtn.style.display = "";
      return;
    }
    shotBlob = file;
    previewImg.src = URL.createObjectURL(file);
    preview.style.display = "";
    attachBtn.style.display = "none";
    status.classList.remove("is-error");
    status.textContent = "";
  }
  function acceptFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { status.textContent = t("bug.attachBadType"); status.classList.add("is-error"); return; }
    if (file.size > SHOT_MAX_INPUT_BYTES) { status.textContent = t("bug.attachTooBig"); status.classList.add("is-error"); return; }
    setShot(file);
  }
  fileInput.addEventListener("change", () => acceptFile(fileInput.files?.[0]));
  // Ctrl+V でスクリーンショットをそのまま貼れるように（この報告モーダルが開いている間だけ）。
  const onPaste = (e) => {
    const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type?.startsWith("image/"));
    if (!item) return;
    const file = item.getAsFile();
    if (file) { e.preventDefault(); acceptFile(file); }
  };
  window.addEventListener("paste", onPaste);
  pasteHandler = onPaste; // close() で外す
  // ドラッグ＆ドロップ
  attachWrap.addEventListener("dragover", (e) => { e.preventDefault(); attachWrap.classList.add("is-dragover"); });
  attachWrap.addEventListener("dragleave", () => attachWrap.classList.remove("is-dragover"));
  attachWrap.addEventListener("drop", (e) => {
    e.preventDefault();
    attachWrap.classList.remove("is-dragover");
    acceptFile(e.dataTransfer?.files?.[0]);
  });
  attachWrap.append(attachBtn, preview, attachHint, fileInput);
  // 【2026-10-11】**画像の添付はログイン中だけ**。保存先（Storageの bug-shots）は
  // 「ログイン済みの人が自分のフォルダへ」しか書けない作りで、公開読み取りのバケットを
  // 誰でも書ける状態にするのは危ないのでそこは開けない。試遊（未ログイン）の人には
  // 代わりに「今の画面の状態」（文字）が効く——下のチェックは未ログインでも使える。
  if (!getCachedUser()) {
    attachBtn.style.display = "none";
    attachHint.textContent = t("bug.attachLoginOnly");
  }

  // --- 今の画面の状態（任意・既定ON。ユーザー提案2026-10-11）---------------------
  const screenWrap = document.createElement("label");
  screenWrap.className = "bug-report-screen";
  const screenCheck = document.createElement("input");
  screenCheck.type = "checkbox";
  screenCheck.checked = true; // 既定ON（これが無いと、こちらは毎回推測から始めることになる）
  const screenLabel = document.createElement("span");
  screenLabel.textContent = t("bug.screenSnap");
  screenWrap.append(screenCheck, screenLabel);
  const screenHint = document.createElement("div");
  screenHint.className = "bug-report-attach-hint";
  screenHint.textContent = t("bug.screenSnapHint");

  // --- 🚨 進まなくなっていませんか？（続き964・ユーザー要望）--------------------
  // 報告を書きに来る人の多くは「止まって困っている人」なので、ここで逃げ道を知らせる。
  // ⚠ **畳んである**（summary を押さないとボタンは出てこない）。ふだんの確認をあえて
  //   迂回するボタンなので、報告を書いている最中にうっかり当たらないようにする。
  // ⚠ 押しても**この報告モーダルは閉じない**＝書いた文は残る。直ってから、そのまま
  //   送ってもらえるのがいちばん良い（何が起きたのかはこちらが知りたい）。
  let 緊急の案内 = null;
  if (shouldShowEmergencyControls()) {
    緊急の案内 = document.createElement("details");
    緊急の案内.className = "bug-report-emergency";
    const sum = document.createElement("summary");
    sum.textContent = t("emg.bugNotice");
    緊急の案内.appendChild(sum);
    緊急の案内.appendChild(buildEmergencyControls());
  }

  const actions = document.createElement("div");
  actions.className = "bug-report-actions";

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "bug-report-cancel";
  cancelBtn.textContent = t("bug.cancel");
  cancelBtn.addEventListener("click", close);

  const submitBtn = document.createElement("button");
  submitBtn.type = "button";
  submitBtn.className = "bug-report-submit";
  submitBtn.textContent = t("bug.submit");
  submitBtn.addEventListener("click", async () => {
    const comment = textarea.value.trim();
    if (!comment) {
      status.textContent = t("bug.needText");
      status.classList.add("is-error");
      return;
    }
    submitBtn.disabled = true;
    cancelBtn.disabled = true;
    status.classList.remove("is-error");
    status.textContent = isOnlineMode() ? t("bug.sendingOnline") : t("bug.sending");
    try {
      // 画像は「送れたら添える」扱い。失敗しても本文とログの送信は必ず行う
      // （バケット未作成＝SQL未実行や、未ログインでも報告自体は成立させる）。
      // 🔴【#376・2026-11-11】**画像を先に送る。** 以前はログの写しを取った後に送っていたので、
      //   失敗した時の console.error が**その報告のコンソールログには入らなかった**
      //   （写しは既に出来上がっているため）。⇒ 10/5 に7件続けて失敗したのに、理由が
      //   1件も残っていなかった。順番を入れ替えるだけで、次に失敗した時は写しに入る。
      //   あわせて context.shotError にも残す（コンソールが短い端末でも必ず読める）。
      let shotWarning = "";
      let shotUrl = null;
      let shotError = null;
      if (shotBlob) {
        status.textContent = t("bug.uploadingShot");
        try {
          const blob = await fileToShotBlob(shotBlob);
          shotUrl = await uploadBugShot(blob);
        } catch (err) {
          shotError = stringifyLogArg(err);
          console.error("uploadBugShot failed", err);
          shotWarning = t("bug.shotFailed");
        }
        status.textContent = isOnlineMode() ? t("bug.sendingOnline") : t("bug.sending");
      }
      // 🔴【続き739】**ログや画面の状態づくりで落ちても、報告は必ず送る。**
      //   いちばん大事なのは**コメント**で、添え物のせいで1件も届かないのが最悪。
      //   ユーザー報告「debug送れなくなりました」の時、画面には理由が1文字も出ていなかった。
      let actionLog = "";
      let consoleLog = "";
      let context = {};
      const 添え物の失敗 = [];
      try {
        const peers = await collectPeerLogs();
        const r = buildCombinedLogs(peers);
        actionLog = r.actionLog;
        consoleLog = r.consoleLog;
      } catch (err) {
        console.error("buildCombinedLogs failed", err);
        添え物の失敗.push("log:" + stringifyLogArg(err));
      }
      try {
        context = gatherContext() || {};
      } catch (err) {
        console.error("gatherContext failed", err);
        添え物の失敗.push("context:" + stringifyLogArg(err));
      }
      // 開いた瞬間の画面の状態。何秒前の話かも残す（開いたまま対局が進むことがあるため）。
      try {
        if (screenCheck.checked) {
          context.screen2 = { ...screenAtOpen, agoMs: Date.now() - openedAt };
        }
      } catch (err) {
        添え物の失敗.push("screen2:" + stringifyLogArg(err));
      }
      if (shotUrl) context.shotUrl = shotUrl;
      if (shotError) context.shotError = shotError;
      if (添え物の失敗.length) context.buildErrors = 添え物の失敗;
      await submitBugReport({
        comment,
        actionLog,
        consoleLog,
        context,
      });
      status.classList.remove("is-error");
      status.textContent = shotWarning ? t("bug.sent") + " " + shotWarning : t("bug.sent");
      submitBtn.textContent = t("bug.sentBtn");
      setTimeout(close, 1400);
    } catch (err) {
      console.error("submitBugReport failed", err);
      // 🔴【続き739】**ここで諦めない。** 添え物（ログ・画面の状態・画像）を全部落として、
      //   **コメントだけ**でもう一度送る。報告が1件も届かないのがいちばん損。
      let 救えた = false;
      try {
        status.textContent = t("bug.retrying");
        await submitBugReport({
          comment,
          actionLog: "(添え物の送信に失敗したため省略)",
          consoleLog: null,
          context: { retryMinimal: true, firstError: stringifyLogArg(err) },
        });
        救えた = true;
      } catch (err2) {
        console.error("submitBugReport retry failed", err2);
      }
      if (救えた) {
        status.classList.remove("is-error");
        status.textContent = t("bug.sentMinimal");
        submitBtn.textContent = t("bug.sentBtn");
        setTimeout(close, 2200);
        return;
      }
      status.classList.add("is-error");
      // 🔴 **本当の理由を出す。** これまでは何が起きても同じ1文だったので、
      //   原因に辿り着く手がかりがゼロだった（#729 でパックのボタンに対して直したのと同じ形）。
      status.textContent =
        t("bug.failed") +
        "（" +
        String(stringifyLogArg(err)).replace(/s+/g, " ").trim().slice(0, 160) +
        "）";
      submitBtn.disabled = false;
      cancelBtn.disabled = false;
    }
  });

  // 【#1088】スマホで打っている間だけ「キャンセル」の代わりに出す（キーボードをしまう）。
  const typingDoneBtn = document.createElement("button");
  typingDoneBtn.type = "button";
  typingDoneBtn.className = "bug-report-cancel bug-report-typing-done";
  typingDoneBtn.textContent = t("bug.typingDone");
  typingDoneBtn.addEventListener("click", () => textarea.blur());

  actions.appendChild(cancelBtn);
  actions.appendChild(typingDoneBtn);
  actions.appendChild(submitBtn);

  modalEl.appendChild(createModalCloseX(close));
  modalEl.appendChild(title);
  // 【続き1175】題とボタン以外は1つの箱に入れ、低い画面（横向きのスマホ）ではこの中だけを巻く。
  const 中 = document.createElement("div");
  中.className = "bug-report-scroll";
  modalEl.appendChild(中);
  中.appendChild(desc);
  if (緊急の案内) 中.appendChild(緊急の案内); // 【続き964】本文より先＝止まっている人が最初に見る所
  中.appendChild(rotateHint); // 【続き968】入力欄のすぐ上＝これから打つ所の手前で教える
  // 🔴【続き968】**打ち始めたら案内を消す。** 実測で、案内（実画面34px）を足すと横向きで
  //   「送信する」が画面の下へ押し出された（A/B: 案内なしなら画面の中・ありだと外）。
  //   案内は**書く前の助言**なので、書き始めたら引っ込めて送信ボタンに場所を譲る。
  //   ⚠ 縮めるのは案内であって**入力欄ではない**（入力欄を縮めたら目的と逆になる）。
  textarea.addEventListener("input", () => {
    modalEl?.classList.toggle("has-text", textarea.value.length > 0);
  });
  中.appendChild(textarea);
  中.appendChild(attachWrap);
  中.appendChild(screenWrap);
  中.appendChild(screenHint);
  modalEl.appendChild(status);
  modalEl.appendChild(actions);

  document.body.appendChild(backdropEl);
  document.body.appendChild(modalEl);
  // 🔴【続き967】開いた瞬間に見直す（0.5秒ごとの自己修復を待つと、その間だけ
  //   「横向きにしてください」が出てしまう）。判断は report-portrait.js の1か所。
  報告の縦向きを見直す();
  打つ画面を外す = 打つ画面を付ける(modalEl, textarea);
  textarea.focus();
}
