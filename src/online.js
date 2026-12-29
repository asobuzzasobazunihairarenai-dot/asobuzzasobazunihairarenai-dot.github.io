import { getTrialSource } from "./trial-entry.js"; // 訪問記録の「どこから来たか」（続き517）
// オンライン対戦（第一弾・最小構成）のクライアント側の窓口。
// supabase-jsは姉妹プロジェクト（7 SHADES OF S:EVEN 戦績管理システム）と同じCDN UMD版を
// index.htmlで読み込み、同じSupabaseプロジェクトに相乗りする（テーブルはso7_プレフィックスで
// 完全に分離、詳細はsupabase_setup_so7.sqlのコメント参照）。
//
// 責務: マジックリンクログイン、部屋の作成/参加（座席選択）、アクションの送信
// （so7-apply-action Edge Function呼び出し）、サーバー状態の取得とstate.jsへの反映
// （hydrateState）、Broadcastでの変化通知の購読。
//
// 隠し情報（山札の中身・他プレイヤーの手札）はso7_game_tokens_visible /
// so7_game_piles_visibleという「見える範囲だけ返すビュー」からしか読まない。生テーブルへの
// 直接アクセスはRLSで拒否されているため、このファイルが山札の並び順等を知ることはできない
// （＝ローカルモードと違い、このクライアント側コードは意図的に「全部は見えない」）。

import {
  setOnlineMode,
  setOnlineTransport,
  setPriorityTransport,
  hydrateState,
  getState,
  isOnlineMode,
  notifyListeners,
  applyRemotePriorityPatch,
  resetGame,
  drawFromMyDeckLocal,
} from "./state.js";
import { t } from "./ui-text.js";
import { startPlayTimeTracking, takePendingPlaySeconds, putBackPlaySeconds } from "./play-time.js"; // 【続き1073】遊んだ時間 // UI英語化フェーズ11
import { SEAT_ORDER } from "./board-layout.js";
import { restorePlacedMark } from "./noir-lock-color.js";
import { markSelfHandled } from "./self-handled-tokens.js";
import { 送れる形に整える } from "./bug-payload.js"; // 🔴【#805・続き822】バイトで整える
import { stageGateInvasionRender } from "./gate-invasion-stage.js";
// マイデッキ戦: ログイン時にアカウント保存のデッキを復元する（my-deck.jsはcards-data.jsのみ
// 依存の葉モジュールなので、online.jsから直接importしても循環参照にならない）。
import { setMyDeckFromAccount, NOIR_FIRST_COLOR } from "./my-deck.js";
import { setLang, onLangChange } from "./i18n.js";
import { setLastActionInfo } from "./last-action-info.js";
// どのカードセット（リメイク / 0th拡張 / まぜる）で山札を組むか。オンラインでは
// 「開始を押した人の選択を対局全体の固定値として1回だけ送る」方式（timerConfig と同じ）。
// card-set.js は何も import しない葉なので、ここから読んでも循環 import にならない。
import { getCardSet, lockCardSetForGame } from "./card-set.js";
// stats-profile.js は他をimportしない葉モジュールなので、ここから直接importしても循環しない。
import { setStatsProfileClient, fetchStatsProfile } from "./stats-profile.js";
import { logAction } from "./action-log.js";
import {
  isTurnTimerEnabled,
  getInitialHourglassStock,
  getMaxHourglassStock,
  getRopeBaseSeconds,
  getRopeExtensionSeconds,
  getTurnsToReplenishHourglass,
  getReducedBaseSeconds,
  ensureThemeForRole,
} from "./admin.js";
import { setLockAreaBarVisible } from "./lock-area-bar.js";
import { setLockColorVisible } from "./lock-color.js";
import { setSoundVolume, setBgmVolume } from "./sound.js";
import { setFlatten2dMode } from "./tablet-2d-mode.js";
import { setDeviceLight } from "./device-light.js";
import { setAutoProcessingEnabled } from "./card-effect-engine.js";
import { setActionConfirmEnabled } from "./action-confirm-prefs.js";
import {
  applyReduceGlow,
  hasMotionChoiceHere,
  setFlightAnimationDisabled,
  setArrivalEffectDisabled,
  setContinuousGlowDisabled,
  setOpponentBaseTimerVisible,
} from "./motion-prefs.js";
import { SHORTCUT_TARGETS, setShortcut } from "./player-buttons.js";
import { applySyncedPrefs, takeChangedSyncedPrefs, resetSyncedPrefTracking } from "./pref-registry.js";

// state.jsの方が唯一の真実（main.jsも同じ関数をstate.jsから直接importして使う）。
// ここでは呼び出し側（online-ui.js）の利便性のためだけに再エクスポートする。
export { isOnlineMode };

import { getSupabaseEndpoint } from "./supabase-endpoint.js"; // 続き630
import { noteRealtimeStatus, clearConnectionNotice } from "./connection-notice.js"; // #921・続き947
// 【続き1014】対戦のカルテ。送る手段だけをここから差す（match-health.js は online.js を読まない）。
import { registerMatchHealthSender, 対局から出た } from "./match-health.js";

// 【続き630】接続先は supabase-endpoint.js が決める（既定は本番。**ローカルの開発ホストで
// 開いた時だけ**、自分のPCで動かした Supabase へ向けられる）。オンラインの自動テストを
// 本番のデータを汚さずに回せるようにするため。安全の理由はあちらの冒頭に書いた。
const { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY } = getSupabaseEndpoint();
const EDGE_FUNCTION_NAME = "so7-apply-action";

// index.htmlでCDN UMD版(<script src=".../supabase.js">)を読み込んでいる前提。
// グローバルの`supabase`オブジェクトが無ければオンライン機能自体を無効化する
// （ローカルモードだけは引き続き使えるようにするため、ここでは例外を投げない）。
const client = typeof window !== "undefined" && window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;
// stats-profile.js（マイページ・ランク表示）は依存の無い葉モジュールのため、ここから
// importして直接クライアントを渡す（循環importの心配が無い）。
setStatsProfileClient(client);

// ハマりどころ（重大、実際のユーザー報告で確認）: 上のsignInWithGoogle/
// signInWithMagicLinkの戻り先を常に「素の」URLにする修正だけでは、既に壊れた
// ハッシュ（`##access_token=...#access_token=...`のように複数連結されたもの）が
// 今まさにURLバーに残っているユーザーは救えない（そのURLをそのまま再利用してもう一度
// ログインし直そうとすると、この修正後も結局その場に残った壊れたハッシュがそのまま
// redirectToの元になってしまうケースが起こり得るため）。Supabase自身のハッシュ検出
// 処理（detectSessionInUrl）が一通り終わるのに十分な猶予（2秒、早すぎるとSupabase自身
// の処理より先に消してしまいセッション確立を阻害する）を置いてから、結果の成否に
// 関わらずURLから確実にハッシュを取り除いておく。これにより、既に壊れたURLで開いて
// しまった場合でも、次にログインし直す時には必ずクリーンな状態から始められる。
if (client && typeof window !== "undefined" && window.location.hash.includes("access_token")) {
  setTimeout(() => {
    if (window.location.hash.includes("access_token")) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, 2000);
}

let currentGameId = null;
let currentSeat = null;
let broadcastChannel = null;
// 観戦中でも送ってよいブロードキャスト（対局の進行に一切影響しないものだけ）。
const SPECTATOR_ALLOWED_BROADCASTS = new Set(["bug_log_request", "bug_log_response"]);
let authChangeListeners = [];

// 観戦（ユーザー要望「後から部屋に入った人が観戦できるように」）。座席を持たず、状態を
// 読むだけ・一切操作しない読み取り専用クライアント。spectateMode: 'public'（公開情報のみ、
// 手札や裏向きは見えない）| 'all'（すべて見える god-view）。spectateViewSeat は盤面をどの
// プレイヤー視点で描くか（＝どの座席を手前に置くか）。実際に操作はできないので「自分の座席」
// ではないが、描画の視点として使う。
let spectating = false;
let spectateMode = "public";
let spectateViewSeat = null;
// 【2026-09-21・ユーザー要望「観戦中は好きなプレイヤーの視点に移動できるように」】
// 盤面を手前に置く座席（＝誰の視点で見るか）。観戦中だけ変えられる。
export function getSpectateViewSeat() {
  return spectateViewSeat;
}
export function setSpectateViewSeat(seat) {
  if (!spectating) return;
  if (!getState().activePlayers?.includes(seat)) return;
  spectateViewSeat = seat;
  notifyListeners(); // 盤面を今の視点で描き直す
}
export function isSpectatingGame() {
  return spectating;
}
export function getSpectateMode() {
  return spectateMode;
}

export function isOnlineAvailable() {
  return !!client;
}

// --- デバッグログ（画面から内容を確認・コピーできるようにする） -----------------------------
// 「Failed to send a request to the Edge Function」のような、ブラウザの開発者ツールを
// 開かないと詳細が分からないエラーが起きた時に、非エンジニアのユーザーでも状況を
// 報告しやすくするための簡易ログ。姉妹プロジェクト（戦績管理システム）の
// デバッグログ機能と同じ考え方。ただしCORSブロックなど、ブラウザがJS側に理由を
// 一切渡さない種類のエラーは、この仕組みでも詳細までは分からない（その場合は
// ブラウザの開発者ツール(F12)のNetworkタブを直接見る必要がある旨、UI側で案内する）。
const debugLogEntries = [];
function logDebug(context, err) {
  const time = new Date().toLocaleTimeString("ja-JP");
  let detail = err?.message ?? String(err);
  if (err?.name) detail = `${err.name}: ${detail}`;
  if (err?.status !== undefined) detail += `（status: ${err.status}）`;
  if (err?.context?.status !== undefined) detail += `（context.status: ${err.context.status}）`;
  debugLogEntries.push(`[${time}] ${context}: ${detail}`);
  if (debugLogEntries.length > 50) debugLogEntries.shift();
  console.error(`[online.js] ${context}`, err);
}
export function getDebugLog() {
  return debugLogEntries.length ? debugLogEntries.join("\n") : t("on.label.noLogYet");
}
export function clearDebugLog() {
  debugLogEntries.length = 0;
}
async function withLog(context, fn) {
  try {
    return await fn();
  } catch (err) {
    logDebug(context, err);
    throw err;
  }
}

// --- 認証（メールのマジックリンク） -----------------------------------------------

// ハマりどころ（重大、実際のユーザー報告のリダイレクト後URLで確認）: 戻り先に
// window.location.hrefをそのまま使うと、そのURLに既に#access_token=...のような
// ハッシュが残っていた場合（何らかの理由で一度でもSupabase側のハッシュ検出に
// 失敗して消えずに残ったケース）、次のログイン試行のredirectTo/emailRedirectToにも
// その古いハッシュがそのまま乗ってしまう。すると戻ってきた時、Googleから渡された
// 新しいハッシュがその末尾にそのまま連結され、`##access_token=...#access_token=...`
// のような壊れたURLになってしまう（実際に発生を確認）。連結された結果token_typeの
// 値が"bearer#access_token=..."のように壊れ、Supabase側がセッションを確立できなく
// なり、以降何度ログインし直してもこの1点で恒久的に失敗し続けるようになっていた。
// 戻り先には常にハッシュを取り除いた「素の」URLを使うことで、この連鎖を防ぐ。
function cleanRedirectUrl() {
  return window.location.origin + window.location.pathname + window.location.search;
}

export async function signInWithMagicLink(email) {
  return withLog("マジックリンク送信", async () => {
    if (!client) throw new Error(t("on.err.noClient"));
    // Supabase側の「Site URL」は姉妹プロジェクト（戦績管理システム）用のポートに設定されて
    // いるため、明示的に「今開いているこのページ」を戻り先として指定する（ホスト/ポートが
    // 変わっても常に正しく動くように）。ただしこのURLはSupabaseダッシュボード
    // 「Authentication > URL Configuration」のRedirect URLs欄で許可されている必要がある。
    const { error } = await client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: cleanRedirectUrl() },
    });
    if (error) throw error;
  });
}

// Googleアカウントでログイン。実際にGoogleのログイン画面へ遷移し、成功すると
// emailRedirectToで指定したこのページへ戻ってくる（マジックリンクと違い、ページ遷移を
// 伴う）。事前にSupabaseダッシュボード「Authentication > Sign In / Providers > Google」で
// Google Cloud Console発行のクライアントID/シークレットを設定し有効化しておく必要がある。
// ユーザー報告「ログアウトして再度ログインすると自動で以前のアカウントにログイン
// されてしまい、別のGoogleアカウントに切り替えられない」への対応。ブラウザに
// Google側のセッションが残っていると、アカウント選択画面を出さずそのまま前回の
// アカウントでサイレントログインしてしまうため、prompt: "select_account"を渡して
// 毎回Googleのアカウント選択画面を強制表示させる。
export async function signInWithGoogle() {
  return withLog("Googleログイン", async () => {
    if (!client) throw new Error(t("on.err.noClient"));
    const { error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: cleanRedirectUrl(), queryParams: { prompt: "select_account" } },
    });
    if (error) throw error;
  });
}

// メールアドレス不要の匿名ログイン（ユドナリウムのような手軽さ）。ページ遷移せずその場で
// 完了し、確実にユニークなauth.uid()が発行されるため、隠し情報のマスキング（RLS）は
// メール/Googleログインと全く同じ仕組みのまま機能する。事前にSupabaseダッシュボード
// 「Authentication > Sign In / Providers」の「Anonymous Sign-Ins」を有効化しておく必要がある。
// ブラウザを変えたりデータを消したりすると同じ人として戻ってこられなくなる点に注意。
export async function signInAnonymously() {
  return withLog("匿名ログイン", async () => {
    if (!client) throw new Error(t("on.err.noClient"));
    const { error } = await client.auth.signInAnonymously();
    if (error) throw error;
  });
}

export async function getCurrentUser() {
  if (!client) return null;
  const { data } = await client.auth.getUser();
  return data?.user ?? null;
}

export async function signOut() {
  if (!client) return;
  // 別のアカウントで入り直した時に、前の人の設定をそのまま書き戻してしまわないように。
  resetSyncedPrefTracking();
  // 【続き573】**ログアウトしたら、名前・アバター・物語の進み具合も端末から消す。**
  // ユーザー報告「試遊版でログイン無しでやろうとしたら、名前がログインした時の名前で、
  // エイドス戦も本気のエイドスからになった」。この3つは**端末（localStorage）が基本の
  // 保存先**で、アカウントはその上に重ねる層という作りだった（未ログインでも遊べるように
  // するための設計で、そこは正しい）。足りていなかったのは**区切り**——ログアウトしても
  // 端末が前の人を忘れなかった。
  //
  // 消して困らない根拠: 名前・アバターは so7_user_profiles、物語の進み具合は
  // so7_user_profiles.eidos_progress に**アカウント側にも保存されている**ので、入り直せば
  // 戻る（進み具合は startEidosStory が読む前に必ず syncEidosProgressFromAccount() を
  // await しているので、空のまま上書きしてしまう事故も起きない）。
  // **音量・テーマ・2D表示などの「この端末の好み」は消さない**——あれは人ではなく端末に
  // 属する設定で、消すと次に使う人にとっても不便なだけ。
  //
  // **通信の前に掃除する**のが肝: `auth.signOut()` は失敗することがあり（セッションが既に
  // 切れている等）、後ろに置くと例外でこの掃除が丸ごと走らない。消しているのは入り直せば
  // 戻る情報だけなので、先にやって困らない。
  try {
    localStorage.removeItem("so7-eidos-progress-v1"); // eidos-story.js の PROGRESS_KEY
  } catch {
    /* 消せなくてもログアウト自体は成立させる */
  }
  try {
    // 名前・アバターは player-identity.js が**起動時に読み込んだ値をメモリにも持っている**
    // ので、localStorage を消すだけでは足りない（消さないと、ログアウトのボタンは
    // ページを再読み込みしないため**前の人の名前が画面に出たまま**になる）。
    //
    // **動的 import にしてある理由（実際に落ちた）**: player-identity.js は online.js を
    // import しており、しかも online.js → admin.js →（中継）→ player-identity.js という
    // 経路があるので、**player-identity.js の本体が online.js より先に走ることがある**。
    // 最初は「向こうから掃除用の関数を登録してもらう」形にしたが、登録の呼び出しが
    // online.js の `let` 宣言に届く前に走り、初期化前アクセス（TDZ）で落ちた。
    // 動的 import は読み込みの輪に入らないので循環にならず、ここに来る時点では
    // 既に読み込み済みなので待ち時間も無い。
    const { clearLocalIdentity } = await import("./player-identity.js");
    clearLocalIdentity();
  } catch (err) {
    console.error("clearLocalIdentity failed", err);
  }
  await client.auth.signOut();
  leaveGame();
}

// 🔴【続き1074】**アカウントの削除。** プライバシーポリシーを公開するにあたって用意した
//   （「ご依頼ください」と書いて人の手で消すより、本人が押せる方が速く・確実で・誠実なので）。
// ⚠ 消すのは常に**ログインしている本人**。サーバー側（so7_delete_my_account）は引数を
//   取らず auth.uid() だけを見る＝他人のIDを渡せる形にしていない。
// ⚠ アイコンの画像は **Storage の API で先に消す**。SQL から storage.objects の行だけを
//   消すと、実体（置き場のファイル）が置き去りになるため。ここが失敗しても削除そのものは
//   続ける（SQL 側に行を消す保険があり、アクセスはできなくなる）。
// ⚠ 消した後も**アクセストークンは期限まで有効**なので、必ずサインアウトしてから戻る。
// ⚠ 戦績管理システムの行は消さず名前を外す（サーバー側でやっている）。消すと
//   **他のプレイヤーの対戦履歴まで壊れる**ため——相手の記録は相手のもの。
export async function deleteMyAccount() {
  if (!client) throw new Error(t("on.err.noClient"));
  const user = await getCurrentUser();
  if (!user) throw new Error(t("on.err.signIn"));
  try {
    await client.storage.from("avatars").remove([`${user.id}.webp`]);
  } catch (err) {
    console.error("アイコン画像の削除に失敗（アカウントの削除は続行）", err);
  }
  const { error } = await client.rpc("so7_delete_my_account");
  if (error) throw error;
  try {
    await signOut();
  } catch (err) {
    console.error("削除後のサインアウトに失敗", err);
  }
}

// ログイン状態が変わるたび（マジックリンクのリンクを踏んだ直後など）に呼ばれる。
// online-ui.jsがログイン画面の表示切り替えに使う。
export function onAuthChange(fn) {
  authChangeListeners.push(fn);
  return () => {
    authChangeListeners = authChangeListeners.filter((f) => f !== fn);
  };
}

// ゲート侵攻ボーナスが発生した時（誰がターン終了を押したかに関わらず、部屋の全クライアント）
// に呼ばれる。main.jsがトースト通知を出すのに使う。onAuthChangeと同じ単純なpub/subパターン。
let gateInvasionEventListeners = [];
export function onGateInvasionEvents(fn) {
  gateInvasionEventListeners.push(fn);
  return () => {
    gateInvasionEventListeners = gateInvasionEventListeners.filter((f) => f !== fn);
  };
}

// ユーザー報告「ゲート侵攻自動処理が完全に終わってから『○○のターン』の表示を出して
// ほしい。現在ゲート侵攻モーダル１枚目と被ってしまっている」への対応。turnPlayerの
// 変化はfetchAndHydrate()内部のhydrateState()が同期的にsubscribe()経由でmain.jsへ
// 通知するが、gateInvasionEventListeners（gate-invasion-modal.jsのモーダル表示）は
// fetchAndHydrate()の.then()後（＝1テック以上あと）に呼ばれるため、そのままだと
// ターン告知の方が必ず先に出て、直後にゲート侵攻モーダルが上から重なって出てしまって
// いた。今まさに処理中のstate_changed broadcastに未処理のゲート侵攻イベントが
// 含まれているかどうかを、main.jsのturnPlayer変化検知（subscribe）が同期的に
// 参照できるようにするための共有フラグ。
let pendingGateInvasionEventCount = 0;
export function isGateInvasionPending() {
  return pendingGateInvasionEventCount > 0;
}

// ユーザー要望「接触タックル演出を参加者全員の画面に表示されるようにして」への対応。
// 以前は承認した本人（defender）の画面だけでフルに再現され、attacker・傍観者の画面には
// remote-move-animator.jsの自動差分検知による素の飛翔ゴーストしか見えていなかった。
// priority_changedと同じ「サーバー状態を一切変えない、見た目の合図だけを直接
// broadcastする」パターンで、承認された瞬間（respondContact()で実際に駒を動かす前）に
// 全クライアントへ「これから接触のタックル演出が始まる」と伝える。実際の状態変更自体は
// 従来通りso7-apply-action.ts経由のstate_changed broadcastで別途伝わる。
let contactTackleEventListeners = [];
export function onContactTackleEvents(fn) {
  contactTackleEventListeners.push(fn);
  return () => {
    contactTackleEventListeners = contactTackleEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastContactTackle(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "contact_tackle", payload });
  }
}

// マイデッキ戦F4: 開始時の「デッキ選択」フェイズ。ホストが開始をbroadcastし、全員が選択
// オーバーレイ（60秒）を出す。各自が選んだ解決済みデッキを自分の座席行(selected_deck)へ書き、
// ホストは全員選択or時間切れでBOOTSTRAP_GAMEを送る（BOOTSTRAP側が selected_deck を読む）。
let deckSelectionStartListeners = [];
export function onDeckSelectionStartEvents(fn) {
  deckSelectionStartListeners.push(fn);
  return () => {
    deckSelectionStartListeners = deckSelectionStartListeners.filter((f) => f !== fn);
  };
}
export function broadcastDeckSelectionStart(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "deck_selection_start", payload });
  }
}
// 選択オーバーレイをどう出すかは main.js から注入（online.jsはUIを持たない。ホスト側の直接表示に使う）。
let deckSelectHandler = null;
export function registerDeckSelectHandler(fn) {
  deckSelectHandler = fn;
}
// 自分の座席へ、選択で解決したデッキ（{cards, firstColor, skins...}）を保存する。
export async function writeSelectedDeck(resolved) {
  if (!currentGameId || !cachedUser) return;
  const { error } = await client
    .from("so7_game_seats")
    .update({ selected_deck: resolved })
    .eq("game_id", currentGameId)
    .eq("user_id", cachedUser.id);
  if (error) console.error("writeSelectedDeck failed", error);
}

// 🔴🔴【#969・続き994】**部屋の「ノワールで参加」。**
//
//   報告「マイデッキOFFのフレンドリーマッチでノワールが選べない」。続き992 で聞く所を
//   デッキ選択フェイズ（上の writeSelectedDeck）に置いたが、**あのフェイズは
//   「マイデッキ」がONの部屋でしか走らない** ⇒ OFF の部屋には聞く機会が無かった。
//   ⇒ 問いは**部屋の待機画面（ロビー）に1つだけ**置き、その選択をここで覚える。
//
//   ⚠ サーバーが読むのは座席行の `selected_deck`。OFF の部屋では他に誰も書かないので
//     **ここが唯一の伝え道**（ONの部屋では、この後のデッキ選択が同じ行を丸ごと
//     上書きするので、main.js が黒の印を載せ直す）。
//   🔴 **前の対局の選択が残り得る**——同じ部屋で「もう一度対戦する」ができる
//     （gameId は部屋の番号＝#956 の教訓）ので、ロビーを開く時に**サーバーから
//     読み直して入り切りの見た目に出す**。黙って黒で始まるのがいちばん悪い。
let 部屋のノワール = false;
export function getSeatNoirChoice() {
  return 部屋のノワール;
}
export async function writeSeatNoirChoice(on) {
  部屋のノワール = !!on;
  if (!currentGameId || !cachedUser) return;
  // ⚠ 切った時は **null で消す**（空のオブジェクトを置くと、サーバーの
  //   resolveSelectedDeck が「選んだデッキ」として読んでしまう）。
  const { error } = await client
    .from("so7_game_seats")
    .update({ selected_deck: on ? { firstColor: NOIR_FIRST_COLOR } : null })
    .eq("game_id", currentGameId)
    .eq("user_id", cachedUser.id);
  if (error) console.error("writeSeatNoirChoice failed", error);
}
export async function readSeatNoirChoice() {
  if (!currentGameId || !cachedUser) return 部屋のノワール;
  const { data, error } = await client
    .from("so7_game_seats")
    .select("selected_deck")
    .eq("game_id", currentGameId)
    .eq("user_id", cachedUser.id)
    .maybeSingle();
  // ⚠ 読めなかった時は**手元の覚えのまま**（嘘の OFF を見せない）。
  if (error) return 部屋のノワール;
  部屋のノワール = (data?.selected_deck?.firstColor ?? null) === NOIR_FIRST_COLOR;
  return 部屋のノワール;
}

// ユーザー要望「接触では、接触した側(attacker)が裏向きの手札から1枚選ぶようにして
// ほしい。今は接触された側(defender)が選ぶ形になってしまっている」。実際に奪う
// カードを決める「儀式的ピック」演出はdefenderの手札を覗く形になるため、覗く本人
// （attacker）の画面で行う必要がある。しかし接触を最終的に確定させる（respondContact
// の呼び出し・タックル演出の再生）のは引き続きdefenderの画面側（元々の実装をそのまま
// 流用、承認/拒否ボタン自体もdefenderにしか出ない設計）に残すため、間に2つの合図が
// 要る: ①defenderが承認した瞬間、「今choiceして良い」とattackerへ伝える
// （broadcastContactApproved）。②attackerが選び終えたら、その結果（token id）を
// defenderへ送り返す（broadcastContactPickResolved）。どちらも状態は一切変えない
// 見た目の合図だけの送受信で、contact_tackleと全く同じパターン。
let contactApprovedEventListeners = [];
export function onContactApprovedEvents(fn) {
  contactApprovedEventListeners.push(fn);
  return () => {
    contactApprovedEventListeners = contactApprovedEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastContactApproved(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "contact_approved", payload });
  }
}

let contactPickResolvedEventListeners = [];
export function onContactPickResolvedEvents(fn) {
  contactPickResolvedEventListeners.push(fn);
  return () => {
    contactPickResolvedEventListeners = contactPickResolvedEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastContactPickResolved(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "contact_pick_resolved", payload });
  }
}

// ユーザー要望「スリカエなどで手札を選ぶとき、奪われる側にも表向きで表示されて
// 相手のマウスがどこにホバーされているかわかるようにしてほしい（奪われる側も
// ドキドキできるように）」。requestOpponentHandRitualPick（main.js）が、選ぶ側の
// クリック待ちの間、対象（targetPlayer）自身の画面に「今どのカードにカーソルが
// 乗っているか」を実況する。状態は一切変えない見た目の合図だけの3種類
// （開始＝両者が同じ並び順を共有するためtoken id配列を送る／ホバー移動／終了）。
let ritualPickStartedEventListeners = [];
export function onRitualPickStartedEvents(fn) {
  ritualPickStartedEventListeners.push(fn);
  return () => {
    ritualPickStartedEventListeners = ritualPickStartedEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastRitualPickStarted(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "ritual_pick_started", payload });
  }
}

let ritualPickHoverEventListeners = [];
export function onRitualPickHoverEvents(fn) {
  ritualPickHoverEventListeners.push(fn);
  return () => {
    ritualPickHoverEventListeners = ritualPickHoverEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastRitualPickHover(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "ritual_pick_hover", payload });
  }
}

let ritualPickEndedEventListeners = [];
export function onRitualPickEndedEvents(fn) {
  ritualPickEndedEventListeners.push(fn);
  return () => {
    ritualPickEndedEventListeners = ritualPickEndedEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastRitualPickEnded(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "ritual_pick_ended", payload });
  }
}

// #162（オンラインの情報漏洩）修正のためのローカルキャッシュ（tokenId → cardId）。
// 以前は攻撃側が broadcastRitualPickStarted の overrides に「奪ったカードの実 cardId」を入れて
// 共有チャンネル game:${gameId}（＝両プレイヤーだけでなく観戦者・無関係な3/4人目も購読）へ
// 送っており、秘匿すべき奪われたカードの中身が全クライアントへ漏れていた（表示は防御側だけに
// 絞られていたが、payload 自体は届いていた＝websocketフレームを見れば分かる）。
// 攻撃側は cardId を一切ブロードキャストせず（overrides 廃止）、奪われる側は下の state_changed
// ハンドラで pre-hydrate state（＝カードがまだ自分の手札にあり cardId が見える段階）から解決した
// 「自分のカード」cardId をここに保持しておき、openRitualPickWatch がここから引く。自分のカードの
// 中身を自分が知るのは正当で、この解決はローカルのみ＝ネットワークには一切出さない。
let gateInvasionStolenCardMap = {};
export function getGateInvasionStolenCardId(tokenId) {
  return gateInvasionStolenCardMap[tokenId] ?? null;
}

// ユーザー要望「スリカエなどで渡されたカードは何が渡されたのか大きくモーダルで
// 表示してわかるようにしてほしい」。渡す側（player）のクライアントで実行される
// main.jsのswapHandCardWithOpponentForEffectが、受け取る側（targetPlayer）自身の
// 画面にだけ「このカードを受け取りました」モーダルを出すための合図。状態は一切
// 変えない見た目だけの合図（他のritual_pick_*と同じパターン）。
let cardReceivedEventListeners = [];
export function onCardReceivedEvents(fn) {
  cardReceivedEventListeners.push(fn);
  return () => {
    cardReceivedEventListeners = cardReceivedEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastCardReceived(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "card_received", payload });
  }
}

// ユーザー要望「カード効果を使用するために手札から使用するカードをドロップした時は、
// 自分を含め何のカードの使用が宣言されたか全員にわかるように表示してほしい」。
// 手札効果を使ったプレイヤー（fromPlayer）自身のクライアントで実行される
// main.jsのannounceHandEffectUseForEffectが、自分はローカルで即座に表示しつつ、
// 他の全プレイヤーの画面にも同じ「使用」モーダルを出すための合図。状態は一切
// 変えない見た目だけの合図（他のritual_pick_*/card_receivedと同じパターン）。
let handEffectUseEventListeners = [];
export function onHandEffectUseEvents(fn) {
  handEffectUseEventListeners.push(fn);
  return () => {
    handEffectUseEventListeners = handEffectUseEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastHandEffectUse(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "hand_effect_use", payload });
  }
}

// ユーザー要望（続き70）「試練の儀式やザ・ギャンブルでの結果は相手にもモーダルで
// 教えてあげてください」。main.jsのannounceEffectReasonForEffect（「おめでとう
// ございます」「残念でした」等の結果理由モーダル）は今まで実行者本人の画面にしか
// 表示しておらず、hand_effect_useと同じ「見た目だけの合図」パターンで他プレイヤーにも
// 中継する。
let effectReasonEventListeners = [];
export function onEffectReasonEvents(fn) {
  effectReasonEventListeners.push(fn);
  return () => {
    effectReasonEventListeners = effectReasonEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastEffectReason(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "effect_reason", payload });
  }
}

// 【続き1199】カード専用の見せ場のうち、選んだマスに出る物を全員の画面へ届ける合図（状態は変えない見た目だけ）。
// 🔴 hand_effect_use に相乗りさせない: 知らない mode を受けた古い版は「手札効果を使った」と見て霧散をもう一度出す。
let cardSceneListeners = [];
export function onCardSceneEvents(fn) {
  cardSceneListeners.push(fn);
}
export function broadcastCardScene(payload) {
  broadcastChannel?.send({ type: "broadcast", event: "card_scene", payload });
}

// 試練の儀式で「踏んだカード」の中央じらしフリップ演出を全員に配信する（ユーザー要望2026-08-08:
// 踏んだカードは公開情報なので、実行者だけでなく全プレイヤーが同じ演出を見られるように）。
// hand_effect_use/effect_reasonと同じ「状態は変えない見た目だけの合図」パターン。
let steppedCardRevealEventListeners = [];
export function onSteppedCardRevealEvents(fn) {
  steppedCardRevealEventListeners.push(fn);
  return () => {
    steppedCardRevealEventListeners = steppedCardRevealEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastSteppedCardReveal(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "stepped_card_reveal", payload });
  }
}

// マスチェンジの入れ替え電撃演出を相手クライアントにも見せる（不具合#43: 実行者本人の画面でしか
// アークが出ていなかった）。stepped_card_revealと同じ「状態は変えない見た目だけの合図」パターン。
// 実際の駒の移動は通常の状態同期＋remote-move-animatorが担い、ここではアーク＋発光だけを再生する。
let massChangeSwapEventListeners = [];
export function onMassChangeSwapEvents(fn) {
  massChangeSwapEventListeners.push(fn);
  return () => {
    massChangeSwapEventListeners = massChangeSwapEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastMassChangeSwap(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "mass_change_swap", payload });
  }
}

// AFK代行の状態（ある席がCPU代行中か）を全員に知らせる（ユーザー要望2026-08-08。相手画面に
// 「CPU操作中」を表示するため）。状態は変えない見た目だけの合図パターン。
let afkCpuStatusEventListeners = [];
export function onAfkCpuStatusEvents(fn) {
  afkCpuStatusEventListeners.push(fn);
  return () => {
    afkCpuStatusEventListeners = afkCpuStatusEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastAfkCpuStatus(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "afk_cpu_status", payload });
  }
}

// ユーザー要望「今相手が何のフェイズかをフェイズ案内板でわかるようにしたい」。フェイズの
// 進行状態（ロック/ハンド/ムーブ）は各クライアントのphase-automation.jsが自分の手番の
// 間だけローカルに持つもので共有ゲーム状態には無いため、hand_effect_useと同じ「状態は
// 一切変えない見た目だけの合図」パターンで、手番プレイヤーが自分のフェイズが変わるたびに
// {player, phase} を全員へ中継する（phaseがnullならそのプレイヤーのフェイズ表示を消す）。
let phaseChangeEventListeners = [];
export function onPhaseChangeEvents(fn) {
  phaseChangeEventListeners.push(fn);
  return () => {
    phaseChangeEventListeners = phaseChangeEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastPhaseChange(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "phase_change", payload });
  }
}

// ザ・ギャンブル・試練の儀式の色宣言を全員に見える化する合図（続き62、ユーザー要望
// 「色宣言するとき相手が何色を宣言したかを見える化したい」）。hand_effect_useと同じ
// 「状態は一切変えない見た目だけの合図」パターン。
let colorsDeclaredEventListeners = [];
export function onColorsDeclaredEvents(fn) {
  colorsDeclaredEventListeners.push(fn);
  return () => {
    colorsDeclaredEventListeners = colorsDeclaredEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastColorsDeclared(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "colors_declared", payload });
  }
}

// ユーザー要望（続き97）「接触回数やカード使用枚数など詳細スタッツを実装」。
// match-stats-tracker.jsが使う合図。この統計は対戦終了時に見せる添え物であり、
// 対局の勝敗判定・盤面状態のような「厳密な整合性が必要な公開情報」ではないため、
// state.jsのreducer（バージョン管理・楽観的並行制御・so7-apply-action.tsでの
// サーバー側検証付き）を経由させず、hand_effect_use等と同じ「見た目だけの合図」と
// 同一のBroadcast経路で全クライアントへ直接飛ばし、各クライアントがローカルに
// 集計する軽量な方式にした（サーバー側Edge Functionの変更・再デプロイが不要という
// メリットもある）。broadcastの取りこぼしがあれば集計が実態とズレる可能性は
// あるが、対戦記録に添える参考スタッツとしては許容範囲と判断した。
let matchStatEventListeners = [];
export function onMatchStatEvents(fn) {
  matchStatEventListeners.push(fn);
  return () => {
    matchStatEventListeners = matchStatEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastMatchStatEvent(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "match_stat", payload });
  }
}

// 色宣言の結果が判明した（試練の儀式のカードが置かれた／ザ・ギャンブルの公開ドローが
// 終わった）合図（続き65、ユーザー要望「実際何色が出るか変わるまではモーダルを継続
// したい」）。colors_declaredで出した表示を、これを受け取った全クライアントが消す。
let colorsResolvedEventListeners = [];
export function onColorsResolvedEvents(fn) {
  colorsResolvedEventListeners.push(fn);
  return () => {
    colorsResolvedEventListeners = colorsResolvedEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastColorsResolved() {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "colors_resolved", payload: { fromPlayer: getSelfSeat() } });
  }
}

// 自動処理モードのオン/オフ承認が全員完了した合図（続き66）。timer_configと違い
// サーバー側に同期カラムを持たないため、pendingAutoProcessingToggleがnullに戻った
// ⚠ 【2026-11-03・続き658】**この「同期カラムを持たない」は今は違う。**
//   その後 SQL に pending_auto_processing_toggle 列が足され、Edge Function も読み書き
//   している。このコメントを信じて「渡さなくていい」と思い込んだせいか、
//   fetchAndHydrate の hydrateState に渡す行が抜けたままになっていた（下で直した）。
//   この合図（broadcast）自体は今も要る——「承認で解決したのか却下で解決したのか」は
//   列の値がnullに戻るだけでは区別できないため。
// ことだけでは「承認で解決したのか却下で解決したのか」を他クライアントが区別できない。
// そのため、最後の承認をした本人のクライアントがこの合図を送り、全クライアント
// （config.broadcast.self:trueにより自分自身も含む）がこれを受けて一斉に
// setAutoProcessingEnabled(nextEnabled)を反映する。
let autoProcessingResolvedEventListeners = [];
export function onAutoProcessingResolvedEvents(fn) {
  autoProcessingResolvedEventListeners.push(fn);
  return () => {
    autoProcessingResolvedEventListeners = autoProcessingResolvedEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastAutoProcessingResolved(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "auto_processing_resolved", payload });
  }
}

// 合同建設・スラム上がりの役人・パーティーのように「全員がそれぞれ自分の選択を
// する」到達効果用。効果の使用者（コーディネーター）が対象プレイヤーへ
// 「あなたの番です、これを解決してください」と伝え（broadcastArrivalDelegateRequest）、
// 対象プレイヤー自身のクライアントがそれを見て自分の手札・盤面を操作し（RLSは
// 座席メンバーであれば誰でもmoveToken等を呼べる設計、RESPOND_CONTACTと同じ）、
// 終わったら「終わりました」と送り返す（broadcastArrivalDelegateResolved）。
// どちらも状態は一切変えない見た目の合図で、実際の状態変更は対象プレイヤー自身の
// クライアントが通常のmoveToken/sendTokenToPile経由で行う（隠し情報の抽選が
// 必要な処理はここには無いため、サーバー側での特別な処理は不要）。
let arrivalDelegateRequestEventListeners = [];
export function onArrivalDelegateRequestEvents(fn) {
  arrivalDelegateRequestEventListeners.push(fn);
  return () => {
    arrivalDelegateRequestEventListeners = arrivalDelegateRequestEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastArrivalDelegateRequest(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "arrival_delegate_request", payload });
  }
}

let arrivalDelegateResolvedEventListeners = [];
export function onArrivalDelegateResolvedEvents(fn) {
  arrivalDelegateResolvedEventListeners.push(fn);
  return () => {
    arrivalDelegateResolvedEventListeners = arrivalDelegateResolvedEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastArrivalDelegateResolved(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "arrival_delegate_resolved", payload });
  }
}

// ユーザー要望「全員のマウスカーソルの位置が全員に見える化したい。アバターと
// そのプレイヤーの色、名前が載っているとわかりやすい」。状態は一切変えない、
// 見た目の合図だけの高頻度broadcast（他の合図と違い、mousemoveのたびに毎回
// 送るのではなく呼び出し側で間引く前提——updateOwnCursorPositionForEffect参照）。
let cursorPositionEventListeners = [];
export function onCursorPositionEvents(fn) {
  cursorPositionEventListeners.push(fn);
  return () => {
    cursorPositionEventListeners = cursorPositionEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastCursorPosition(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "cursor_position", payload });
  }
}
// 続き77:「いつでも使える」割り込みチェックポイント（ロック宣言/処理・移動宣言/処理・
// 接触宣言/処理・カード効果処理）を、行動した本人以外の全クライアントにも伝える合図。
// hand_effect_use（手札効果使用宣言）は既存の別経路で対応済みのため対象外。状態は
// 一切変えない見た目だけの合図（hand_effect_use等と同じパターン）で、so7-apply-action.ts
// （Edge Function）は経由しない——クライアント間の直接broadcastのため、追加のSupabase
// 側の手動再配置は不要。
let anytimeCheckpointEventListeners = [];
export function onAnytimeCheckpointEvents(fn) {
  anytimeCheckpointEventListeners.push(fn);
  return () => {
    anytimeCheckpointEventListeners = anytimeCheckpointEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastAnytimeCheckpoint(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "anytime_checkpoint", payload });
  }
}
// 【#1098・続き1192】割り込みを考えている／使っている間、ほかの人の画面を待たせる合図。
//   状態は変えない（anytime_checkpoint と同じ、クライアント同士の直接の合図）。
let anytimeHoldEventListeners = [];
export function onAnytimeHoldEvents(fn) {
  anytimeHoldEventListeners.push(fn);
}
export function broadcastAnytimeHold(payload) {
  broadcastChannel?.send({ type: "broadcast", event: "anytime_hold", payload });
}
// 続き78: エモート機能（emote.js）。ユーザー要望「押すと相手の画面の自分のアバターから
// その言葉が吹き出しで出る」。状態は一切変えない見た目だけの合図で、hand_effect_use等と
// 同じパターン（so7-apply-action.ts等のEdge Functionは経由しない）。
let emoteEventListeners = [];
export function onEmoteEvents(fn) {
  emoteEventListeners.push(fn);
  return () => {
    emoteEventListeners = emoteEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastEmote(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "emote", payload });
  }
}
// ユーザー要望「不具合報告をするとき、対戦相手全員のアクションログとコンソールも取得して
// 記載できるように」。報告者が全プレイヤーへ「今のあなたのログを送ってください」と要求し
// （broadcastBugLogRequest）、各プレイヤーは自分のアクションログ/コンソールログを送り返す
// （broadcastBugLogResponse）。状態は一切変えない見た目だけの合図で、他の合図と同じく
// クライアント間の直接broadcast（Edge Functionは経由しない）。収集の実処理はbug-report.js。
let bugLogRequestEventListeners = [];
export function onBugLogRequestEvents(fn) {
  bugLogRequestEventListeners.push(fn);
  return () => {
    bugLogRequestEventListeners = bugLogRequestEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastBugLogRequest(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "bug_log_request", payload });
  }
}
let bugLogResponseEventListeners = [];
export function onBugLogResponseEvents(fn) {
  bugLogResponseEventListeners.push(fn);
  return () => {
    bugLogResponseEventListeners = bugLogResponseEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastBugLogResponse(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "bug_log_response", payload });
  }
}
// main.jsのヘッダーボタン（「🌐 オンライン」）のラベルを、ログイン状態が分かるように
// 動的に変える時など、awaitせず同期的に「今ログイン中かどうか」を知りたい場面のために
// キャッシュしておく（getCurrentUser()は毎回サーバーに問い合わせる非同期関数のため）。
let cachedUser = null;
export function getCachedUser() {
  return cachedUser;
}

// Googleログインの場合、Supabaseのuser_metadataにGoogle側のプロフィール画像URLが
// 入っている（マッピング先のキー名は環境によりavatar_url/pictureのどちらのこともあるため
// 両方フォールバックする）。匿名ログイン等では両方とも無く、nullを返す。
export function getGoogleAvatarUrl() {
  return cachedUser?.user_metadata?.avatar_url ?? cachedUser?.user_metadata?.picture ?? null;
}

// ユーザー要望「Googleで初めてログインするとき、アバターやニックネームはこれでいいですか
// というモーダルを出し、自動でGoogleの名前やサムネを設定してほしい」への対応。
// getGoogleAvatarUrlと同じ理由でuser_metadataのキー名をfull_name/nameの順にフォールバック
// する。
// 【ユーザー判断2026-09-08・続き488】「Googleでのアカウント名を拾わないようにした方が良いですか？」
// → 拾わない。Googleの表示名は**本名であることが多く**、対戦相手・観戦者・戦績システムの
// ランキングにそのまま出てしまうと後から取り消せない。
// 表示名として使っている箇所は元から無かった（この関数の呼び出しは「初回ログインの案内を出すか」
// の判定1か所だけだった）が、**将来うっかり使われる余地そのものを無くす**ため、常にnullを返す。
// ★関数自体は消さない: 利用者の端末のキャッシュに古い import が生きている可能性があるため
//   （公開済みのものを消すと「読み込みに失敗しました」で機能ごと起動しなくなる＝続き423）。
export function getGoogleDisplayName() {
  return null;
}

// ユーザー要望「配信時にメールアドレスが画面に映るのが気になる（タイトルのログイン欄・
// 部屋作成欄）」。ログイン中の表示は、メールアドレスをそのまま出さず、名前があれば名前、
// 無ければメールを伏せ字化（a***@example.com）、匿名は「ゲスト」にする。
// ユーザー要望「Googleの名前を一切出さない」: 以前はuser_metadataのfull_name/name
// （＝Googleアカウントの本名）を優先表示していたが、本名が画面に出るのを避けるため
// 使わない。名前があってもGoogle由来なので出さず、常に伏せ字メール（匿名は「ゲスト」）にする。
export function getAccountDisplayLabel(user) {
  if (!user) return "";
  if (user.is_anonymous) return t("on.label.guest");
  const email = user.email;
  if (email && email.includes("@")) {
    const [local, domain] = email.split("@");
    const maskedLocal = local.length <= 1 ? "*" : `${local[0]}***`;
    return `${maskedLocal}@${domain}`;
  }
  return t("on.label.signedIn");
}
let visitRecorded = false;
if (client) {
  client.auth.onAuthStateChange((_event, session) => {
    const wasLoggedIn = !!cachedUser;
    cachedUser = session?.user ?? null;
    // 不具合#77診断: スマホで通信断→タイトルに戻る原因追跡。認証状態の遷移（SIGNED_OUT や
    // セッション失効など）で画面がリセットされている疑いがあるため、イベント種別と前後の
    // ログイン状態を記録する。挙動は変えない（次の不具合報告のログで切り分ける）。
    try {
      logAction("diag-auth", { event: _event, wasLoggedIn, nowLoggedIn: !!cachedUser });
    } catch {
      /* ログ失敗は無視 */
    }
    // 管理者本人だけに見せたいUI（タイトル画面のテストモード/管理者パネルのボタン等）用の
    // bodyクラス。認証が解決するたびに付け外しする（ユーザー要望: これらは管理者だけに表示）。
    try {
      const admin = isAdminUser();
      document.body?.classList.toggle("is-admin-user", admin);
      // 非管理者はテーマトグルを持たないので、管理者がダークに切り替えた端末でも必ずライトに戻す。
      ensureThemeForRole(admin);
    } catch (e) {
      /* body未生成などでも致命的ではない */
    }
    // 訪問ログは「認証セッションが解決した後」に1回だけ記録する。以前はinit直後に呼んで
    // いたが、その時点ではまだcachedUserがnullでuser_idが常に空になり、管理者ダッシュ
    // ボードのログイン履歴が全部「(匿名/未ログイン)」になっていた（ユーザー報告）。
    // onAuthStateChangeはページ読み込み時にINITIAL_SESSION（復元済みセッション or null）で
    // 発火するため、ここで記録すればログイン中ユーザーはuser_id付き＝名前が出る。
    if (!visitRecorded) {
      visitRecorded = true;
      recordVisit().catch((err) => console.error("recordVisit failed", err));
    }
    // ログインした瞬間（未ログイン→ログイン済みへの変化）だけ、アカウントに紐づけて
    // 保存しておいた基本設定・ショートカットを読み込んで適用する。
    if (!wasLoggedIn && cachedUser) {
      loadMyPreferences().catch((err) => console.error("loadMyPreferences failed", err));
      refreshMyUnlocks().catch((err) => console.error("refreshMyUnlocks failed", err));
      touchPresence().catch((err) => console.error("touchPresence failed", err));
    }
    // ログイン種別（ゲスト＝匿名か否か）を自分のプロフィールに記録しておく（戦績連携で
    // 「ゲストはプレイヤー登録しない・戦績上はゲスト表示」の判定に使う。fetchGuestUserIds
    // 参照）。so7_user_profiles.is_guest列が未追加の間はupsertがエラーになるが、ログイン
    // 自体を壊さないよう握りつぶす（列追加SQLを実行すれば有効になる）。
    if (cachedUser) persistMyGuestFlag().catch(() => {});
    for (const fn of authChangeListeners) fn(cachedUser);
  });
  // ユーザー要望「サイトの利用状況（ログイン数・訪問数・誰がログイン中か）がわかるように
  // したい」。訪問ログの記録は上のonAuthStateChange内（セッション解決後）へ移動した
  // （ここで呼ぶとcachedUserがまだnullでuser_idが常に空になっていたため）。ログイン中は
  // 数分おきに「まだ見ている」ことを記録し直す（so7_touch_presence、「ログイン中」判定用）。
  // 🔴【続き1073】**遊んだ時間を数え始める。**（ログインしていなくても数える——
  //   後でログインした時に、貯まっていたぶんがそのまま送られる。）
  startPlayTimeTracking();
  setInterval(() => {
    if (cachedUser) touchPresence().catch((err) => console.error("touchPresence failed", err));
    // ⚠ **送る道は増やさない**。この2分おきの合図に相乗りさせる。
    if (cachedUser) void flushPlaySeconds();
  }, 120000);
}

// --- 基本設定・ショートカットのアカウント永続化 --------------------------------------
// オプションの「基本設定」（ロックエリアバー表示・ロックエリア色表示・効果音の音量・
// アニメーション削減3項目・モーダル表示時間3項目）とショートカットキーを、名前/アバター/
// 駒スキンと同じso7_user_profiles（ユーザーごとに1行の永続プロフィール）に含めて
// アカウントに紐づける。

// ハマりどころ: sound_volume_opening_bgm列をここ・下のSELECT文に追加してみたところ、
// まだ本番のSupabase側にその列が存在しない間は「1つの列が無いだけでSELECT文全体が
// エラーになり、他の設定（ロックエリア表示・音量・モーダル表示時間等）まで丸ごと
// 読み込めなくなる」という重大な副作用が判明したため、いったん元に戻した。
// supabase_setup_so7.sql末尾のalter tableを実際にSupabase側で実行し終えたら、
// 改めてここと下のSELECT文にsound_volume_opening_bgmを追加する（それまではオプション
// メニューのBGM音量スライダーはそのセッション内だけ有効で、アカウントへの永続化は
// まだ効かない）。
const PREFERENCE_DURATION_VARS = {
  gate_invasion_modal_duration: "--gate-invasion-modal-step-duration",
  card_arrival_modal_duration: "--card-arrival-modal-duration",
  hand_pickup_toast_duration: "--hand-pickup-toast-duration",
};

// player-identity.js/piece-skins.jsはどちらもこのファイルを直接importしている
// （isOnlineMode/getSelfSeat/getSyncedIdentity/updateMyIdentity）ため、online.js側から
// それらを直接importし返すと循環importになる。setup-animation.js等と同じ「main.jsから
// 実際の適用ロジックを注入してもらう」パターンで回避する。ログイン直後、部屋に入る前でも
// 名前・アバター・駒スキンが「初期化されて見える」（実際にはso7_user_profilesに保存済み
// なのに、部屋に入るまでローカル表示側に反映する経路が無かった）というユーザー報告への
// 対応。
let identityApplierFn = null;
export function registerIdentityApplier(fn) {
  identityApplierFn = fn;
}

// ユーザー要望「Googleで初めてログインするときアバター/ニックネームの確認モーダルを
// 出したい」への対応。identityApplierFnと同じ「main.jsから注入してもらう」パターン。
// loadMyPreferences()が「so7_user_profilesにまだ行が無い＝初回ログイン」を検知した時、
// Googleログインであれば呼ぶ。
let firstGoogleLoginPrompterFn = null;
export function registerFirstGoogleLoginPrompter(fn) {
  firstGoogleLoginPrompterFn = fn;
}

// playmat.js/card-back-skins.js/background.jsはどれもsaveMyPreference()を使うために
// このファイルを直接importしているため、online.js側からそれらを直接importし返すと
// player-identity.js/piece-skins.jsと同じ理由で循環importになる。上のidentityApplierFnと
// 同じ「main.jsから実際の適用ロジックを注入してもらう」パターンで、ログイン直後に
// 保存済みのプレイマット/カード裏面/背景画像を反映する。
let appearanceApplierFn = null;
export function registerAppearanceApplier(fn) {
  appearanceApplierFn = fn;
}

// ログイン済みならso7_user_profilesへ{user_id, ...patch, updated_at}をupsertするだけの
// 薄い関数。未ログインの間は何もしない（ローカル/未ログインでの利用を妨げないため）。
export async function saveMyPreference(patch) {
  if (!cachedUser) return;
  const { error } = await client
    .from("so7_user_profiles")
    .upsert({ user_id: cachedUser.id, ...patch, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) console.error("saveMyPreference failed", error);
}

// ユーザー要望「駒スキンやプレイマット等のアカウントに紐づく設定を初期化するボタンを
// 設置したい」への対応。options-menu.jsの基本設定から呼ばれる。名前・アバター・駒
// スキン・プレイマット・カード裏面・背景画像を既定値に戻す（ロックエリア表示や
// 音量、アニメーション設定等は対象外——ユーザーの例示（駒スキン・プレイマット）に
// 沿った「見た目・キャラクター設定」だけに絞った）。呼び出し元がこの後ページを
// 再読み込みする想定のため、ここではサーバー側の値を戻すだけで、各モジュールの
// ローカル状態までは触らない（再読み込み時のloadMyPreferences()が正しい既定値を
// 読み直してくれる）。
export async function resetMyAppearanceSettings() {
  if (!cachedUser) return;
  const { error } = await client
    .from("so7_user_profiles")
    .update({
      display_name: null,
      avatar: null,
      piece_skin_index: 0,
      playmat_id: null,
      card_back_set_index: 0,
      background_id: null,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", cachedUser.id);
  if (error) throw error;
  // 名前・アバターのローカルなフォールバック（player-identity.jsのlocalStorage
  // "so7-player-names"/"so7-player-avatars"）も消す。これを消さないと、再読み込み時に
  // player-identity.jsがlocalStorageから古い名前を復元してしまい「初期化」にならない
  // （アカウントのname=nullは identityApplierの if(name) で適用されず上書きできないため）。
  try {
    localStorage.removeItem("so7-player-names");
    localStorage.removeItem("so7-player-avatars");
  } catch {
    /* 消去不可でもアカウント側は初期化済み */
  }
  // custom_avatar_url列はまだ本番に存在しない環境があり得るため（supabase_setup_so7.sqlの
  // 追加分が未実行）、fetchMyCustomAvatarUrlと同じ理由で別クエリにし、失敗してもこの関数
  // 全体は成功扱いのまま進める。
  try {
    const { error: customAvatarError } = await client
      .from("so7_user_profiles")
      .update({ custom_avatar_url: null })
      .eq("user_id", cachedUser.id);
    if (customAvatarError) throw customAvatarError;
  } catch (err) {
    console.error("custom_avatar_urlのリセットに失敗しました（列が未追加の可能性）", err);
  }
}

// ユーザー要望「アップロードしたアバター画像を、アバター変更時に一覧に出るように
// してほしい」への対応。custom_avatar_url列をloadMyPreferences()の大きなSELECT文には
// 混ぜず、あえて独立したクエリにしてある——過去に「まだ本番のSupabase側に存在しない
// 列を1つでもSELECT文に混ぜると、それだけで文全体がエラーになり他の設定（名前・
// アバター・音量等）まで丸ごと読み込めなくなる」という重大な副作用が判明した経緯が
// あるため（このファイル内の他の箇所のコメント参照）。この列は
// supabase_setup_so7.sqlの追加分をまだ実行していない環境でも、ここだけが
// 失敗して(catchでnullを返す)他の機能に影響しないようにする。
export async function fetchMyCustomAvatarUrl() {
  if (!cachedUser) return null;
  try {
    const { data, error } = await client
      .from("so7_user_profiles")
      .select("custom_avatar_url")
      .eq("user_id", cachedUser.id)
      .maybeSingle();
    if (error) throw error;
    return data?.custom_avatar_url ?? null;
  } catch (err) {
    console.error("fetchMyCustomAvatarUrl failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", err);
    return null;
  }
}

// エイドス物語チュートリアルの進捗（intro_seen/tutorial_completed/eidos_easy_cleared等）を
// アカウント（so7_user_profiles.eidos_progress、jsonb）から読む。ユーザー報告2026-08-17
// 「PCでは物語チュートリアルを最後までやったのに、スマホだと最初からになる（同じアカウント）」
// への対応——従来この進捗はlocalStorage（端末ローカル）にしか保存されておらず端末間で
// 共有されていなかった。custom_avatar_urlと同じ理由で大きなSELECT文には混ぜず独立クエリにし、
// 列が未追加の環境でもここだけが失敗して他に影響しないようにする。
export async function fetchMyEidosProgress() {
  if (!cachedUser) return null;
  try {
    const { data, error } = await client
      .from("so7_user_profiles")
      .select("eidos_progress")
      .eq("user_id", cachedUser.id)
      .maybeSingle();
    if (error) throw error;
    const p = data?.eidos_progress ?? null;
    return p && typeof p === "object" ? p : null;
  } catch (err) {
    console.error("fetchMyEidosProgress failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", err);
    return null;
  }
}

// --- この端末にだけ保存されていた設定を、アカウントにも保存する（2026-09-05）------------
// ユーザー報告「基本設定が割とリセットされている印象（CPUの速さとか）」への対応。
// 中身と設計の理由は src/pref-registry.js の冒頭に書いてある。ここでは
//   ・ログイン時に so7_user_profiles.extra_prefs（jsonb）から読んで適用する
//   ・変化を見つけたら書き戻す（15秒ごと＋画面を離れる時）
// の2つだけを行う。**大きなSELECTには混ぜない**——列が1つ無いだけで他の設定まで
// 読めなくなる事故を避けるため、独立したクエリにする（lang / my_deck と同じ作法）。
// この列がまだ無い環境（SQL未実行）では、読み書きを黙って諦める。**console.error にはしない**
// ——「まだ実行していないだけ」という想定内の状態で、しかもログイン中ずっと（保存は15秒ごとに）
// 出続けるため、本物のエラーが埋もれるし、自動テストも失敗扱いになる（実際にオンラインの
// 自動対戦がこれで落ちた）。記録は行動ログへ1回だけ残す。
let extraPrefsUnavailable = false;
function isMissingColumnError(err) {
  return err?.code === "42703" || /extra_prefs.*does not exist/i.test(String(err?.message ?? ""));
}
function noteExtraPrefsUnavailable(where, err) {
  if (!extraPrefsUnavailable) {
    extraPrefsUnavailable = true;
    logAction("diag-extra-prefs-unavailable", { where, message: String(err?.message ?? err) });
  }
}

export async function fetchMyExtraPrefs() {
  if (!cachedUser || extraPrefsUnavailable) return null;
  try {
    const { data, error } = await client
      .from("so7_user_profiles")
      .select("extra_prefs")
      .eq("user_id", cachedUser.id)
      .maybeSingle();
    if (error) throw error;
    const v = data?.extra_prefs ?? null;
    return v && typeof v === "object" ? v : null;
  } catch (err) {
    if (isMissingColumnError(err)) noteExtraPrefsUnavailable("fetch", err);
    else console.error("fetchMyExtraPrefs failed", err);
    return null;
  }
}

let extraPrefsTimer = null;
async function flushExtraPrefs() {
  if (!cachedUser || extraPrefsUnavailable) return;
  const changed = takeChangedSyncedPrefs();
  if (!changed) return;
  try {
    const { error } = await client
      .from("so7_user_profiles")
      .upsert(
        { user_id: cachedUser.id, extra_prefs: changed, updated_at: new Date().toISOString() },
        { onConflict: "user_id" }
      );
    if (error) throw error;
  } catch (err) {
    if (isMissingColumnError(err)) noteExtraPrefsUnavailable("save", err);
    else console.error("extra_prefs の保存に失敗", err);
  }
}

// ログイン後に一度だけ呼ぶ。設定は色々な場所（モーダルの「今後表示しない」等）から変わるので、
// 個々のsetterに保存処理を足すのではなく、**値そのものの変化を定期的に見て**書き戻す
// （呼び忘れの経路ができない）。
function startExtraPrefsAutoSave() {
  if (extraPrefsTimer) return;
  extraPrefsTimer = setInterval(() => {
    if (typeof document !== "undefined" && document.hidden) return;
    void flushExtraPrefs();
  }, 15000);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) void flushExtraPrefs();
  });
}

// 【#469・2026-11-03】表示言語をアカウントへ**書く**所が最初から無かった。
// 報告「ゲーム中に日本語に切り替えたのに、次始めるときまた英語からになっちゃう」の正体:
//   ① 言語の切り替え（setLang）は localStorage にしか残らない
//   ② 次にログインすると下の fetchMyLang → setLang が**アカウントの古い値で上書きする**
// ⇒ 切り替えたら必ずアカウントにも残す。lang 列は既にあるので SQL の実行は要らない。
// ⚠ 未ログインの間は saveMyPreference が何もしないので、ローカルだけの利用は今までどおり。
let restoringLangFromAccount = false;
onLangChange((lang) => {
  if (restoringLangFromAccount) return; // 復元で当てた値を書き戻さない
  void saveMyPreference({ lang });
});

// 表示言語（ja/en）をアカウント（so7_user_profiles.lang）から読む。ユーザー要望「言語設定は
// 端末を変えても引き継がれるようアカウントに記録」。他と同じく大きなSELECTには混ぜず独立クエリ
// （lang列が未追加の環境でもここだけ失敗して他設定に影響させない）。未ログイン/未保存はnull。
export async function fetchMyLang() {
  if (!cachedUser) return null;
  try {
    const { data, error } = await client
      .from("so7_user_profiles")
      .select("lang")
      .eq("user_id", cachedUser.id)
      .maybeSingle();
    if (error) throw error;
    const l = data?.lang ?? null;
    return typeof l === "string" && l ? l : null;
  } catch (err) {
    console.error("fetchMyLang failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", err);
    return null;
  }
}

// --- ゲーム内通貨（ユーザー要望「対局終了毎に一定額稼げる仮想通貨を実装したい。将来的には
// 課金も検討。駒スキン・アバター・カード裏面・プレイマット背景を購入できるようにする」）。
// 残高・所持済みアイテムの実際の増減はso7_user_currency/so7_user_unlocks側のポリシーが
// 直接のUPDATE/INSERTを許可していないため、必ず下の2つのSECURITY DEFINER RPC
// （supabase_setup_so7.sql参照）を経由する。 -----------------------------------------

export async function getMyCurrencyBalance() {
  if (!cachedUser) return 0;
  const { data, error } = await client
    .from("so7_user_currency")
    .select("balance")
    .eq("user_id", cachedUser.id)
    .maybeSingle();
  if (error) {
    console.error("getMyCurrencyBalance failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", error);
    return 0;
  }
  return data?.balance ?? 0;
}

// 対局終了時（victory.jsのcheckForVictory()）に呼ぶ。submitStatsMatchResultと同じく
// currentGameId（このモジュール内部で追跡している現在の部屋）を暗黙に使うため、
// 呼び出し側はwinnerSeat（'A'|'B'|'C'|'D'）だけ渡せばよい。オンライン対戦では勝者本人・
// 傍観者それぞれのクライアントがほぼ同時に勝利を検知するため、同じgame_idに対して
// 複数回呼ばれる前提の設計になっている（so7_award_match_currency自身が「1ゲーム1回」に
// 制限するため、呼び出し側は結果を気にせず気軽に呼んでよい）。ユーザー確認済み
// 「対局終了毎に一定額」に加えて「勝利時にボーナス」も併用するため、winnerSeatに
// 一致する座席だけサーバー側で追加ボーナスが上乗せされる（supabase_setup_so7.sql参照）。
// ユーザー要望「対戦終了時にお金がもらえる演出を追加したい」への対応で、戻り値を
// 「このクライアント（=呼び出し元のauth.uid()）が実際に受け取った額」にした。
// 他クライアントが先に付与済みだった場合は0が返る（＝演出を出すべきでない合図として
// そのまま使える、呼び出し元のvictory.js参照）。
export async function awardMatchCurrency(winnerSeat) {
  if (!client || !currentGameId) return 0;
  const { data, error } = await client.rpc("so7_award_match_currency", {
    p_game_id: currentGameId,
    p_winner_seat: winnerSeat ?? null,
  });
  if (error) {
    console.error("so7_award_match_currency failed", error);
    return 0;
  }
  return data ?? 0;
}

// ユーザー確認済み「ログインボーナス（日次）」。ログイン直後に自動で1回だけ呼ぶ
// （onAuthStateChangeのif (!wasLoggedIn && cachedUser)分岐参照）。本日分を既に
// 受け取っていれば0が返る（RPC自体が1日1回に制限するため、呼び出し側は気軽に呼んでよい）。
export async function claimDailyLoginBonus() {
  if (!client || !cachedUser) return 0;
  // 🔴🔴【続き1004】**引数を明示して呼ぶ。** 本番には引数を持たない古い版が残っており、
  //   引数なしで呼ぶと「どちらの関数か選べない」（PGRST203）で**ボーナスが丸ごと失敗する**。
  //   p_amount を書けば名前が1つに絞れるので、古い版が残っていても通る。
  //   ⚠ 古い版を消した後も、この呼び方のままで正しく通る（既定値と同じ 20 を渡している）。
  // 🔴🔴【続き1016】**サーバーは p_amount を見ない。** 金額はサーバーの定数（20）で、
  //   ここで渡している数字は**使われない**（続き924 の「金額をクライアントに決めさせない」
  //   守り）。渡し続けているのは、利用者の端末のキャッシュに生きている古いアプリと
  //   **同じ署名を本番に残しておくため**——署名を変えると、その端末でボーナスが丸ごと
  //   出なくなる（続き423 の教訓）。**ここの 20 を書き換えても金額は1セヴルも変わらない。**
  const { data, error } = await client.rpc("so7_claim_daily_login_bonus", { p_amount: 20 });
  if (error) {
    console.error("so7_claim_daily_login_bonus failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", error);
    return 0;
  }
  return data ?? 0;
}

// 【#953・続き1003】連続ログイン日数（ログインボーナスの画面に出す）。
//   ⚠ **受け取りの関数とは分けてある。** あちらの返り値（int）を変えると、利用者の
//     端末のキャッシュに生きている古い版のアプリで**ボーナスが丸ごと出なくなる**
//     （続き423 の教訓）。こちらは読むだけなので、足しても何も壊れない。
//   ⚠ サーバーにこの関数がまだ無い端末（SQL を流す前）では error になるので **0 を返す**
//     ＝画面は何も出さない（今までどおりの見え方に落ちる）。
export async function getDailyBonusStreak() {
  if (!client || !cachedUser) return 0;
  const { data, error } = await client.rpc("so7_get_daily_bonus_streak");
  if (error) {
    console.error("so7_get_daily_bonus_streak failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", error);
    return 0;
  }
  return data ?? 0;
}

// ユーザー要望「CPU戦で勝利したらお金ももらえるように」。ユーザー確定方針: 毎回20コイン
// （上限なし）。victory.js が「人間がCPU戦で勝った時」だけ呼ぶ。未ログイン時は残高の
// 概念が無い（アカウント紐付けのため）ので0を返し、呼び出し側は演出を出さない。
export async function awardCpuWinCurrency() {
  if (!client || !cachedUser) return 0;
  const { data, error } = await client.rpc("so7_award_cpu_win");
  if (error) {
    console.error("so7_award_cpu_win failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", error);
    return 0;
  }
  return data ?? 0;
}

// --- Web Push（続き198）: タブ/ブラウザを閉じていても届くプッシュ通知 ------------------------
// 自席の push subscription（endpoint＋鍵）をサーバーへ保存する（so7_save_push_subscription、
// SECURITY DEFINER の upsert）。push-notify.js の subscribeToPush から呼ぶ。
export async function saveMyPushSubscription({ endpoint, p256dh, auth } = {}) {
  if (!client || !cachedUser || !endpoint) return;
  const { error } = await client.rpc("so7_save_push_subscription", {
    p_endpoint: endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
  });
  if (error) console.error("so7_save_push_subscription failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", error);
}

// 指定ユーザー（複数可）へプッシュ通知を送る（so7-send-push Edge Function 経由）。相手が
// タブ/ブラウザを閉じていても届く。ランク戦のマッチ成立時に相手を呼び戻すのに使う。
// 送信は best-effort（失敗しても呼び出し元のフローは止めない）。
// 【続き1096】kind を足した。"friend_invite" を渡すと、Edge Function 側が
// 「成立しているフレンド」も送信先として許し、**自分をミュートしている相手を静かに外す**。
// その道では件数を返さない（返すと、誘った側からミュートが読めてしまう）。
export async function sendPushToUsers(targetUserIds, { title, body, url, tag, kind } = {}) {
  if (!client || !cachedUser) return;
  const ids = (targetUserIds || []).filter(Boolean);
  if (ids.length === 0) return;
  try {
    const { data, error } = await client.functions.invoke("so7-send-push", {
      body: { targetUserIds: ids, title, body, url, tag, kind: kind ?? undefined },
    });
    if (error) {
      // 500等の非2xxの時、supabase-jsのerrorには理由が入らない（"non-2xx"としか出ない）。
      // Edge Function が返す JSON 本文（{ok:false, error:"vapid_not_configured"|
      // "subscription_lookup_failed"|...}）を読み出して原因を明示する。#182と同じ手法。
      let detail = "";
      try {
        const ctx = error.context;
        if (ctx && typeof ctx.text === "function") detail = await ctx.text();
      } catch {}
      console.error("so7-send-push failed（原因の本文）:", detail || error.message || error);
      logAction("diag-send-push-error", { detail: detail || String(error?.message || error) });
    } else if (data) {
      // 成功時: {ok, sent, total, skipped?} が返る。何人に送れたか/なぜスキップしたかを残す。
      logAction("diag-send-push", data);
    }
  } catch (err) {
    console.error("sendPushToUsers failed", err);
  }
}

// --- ランク戦（フリーマッチ）。docs/ranked-spec.md参照。SQLのSECURITY DEFINER RPC
// （so7_ranked_*）の薄いラッパー。キューの2テーブルはRLSで直接読み書き不可・全てRPC経由。--

// 自分の現シーズンのランク（表示用）。{season_id, rank, gauge, legend_points} または null。
export async function getSelfRank() {
  if (!client || !cachedUser) return null;
  const { data, error } = await client.rpc("so7_ranked_get_self");
  if (error) {
    console.error("so7_ranked_get_self failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", error);
    return null;
  }
  return data?.[0] ?? null;
}

// 🔴【続き861】ランク戦の投票に出せる版（＝**公開されている版**）。
//   サーバーの so7_ranked_vote_sets() が**唯一の持ち主**（クライアントに写しを持つと
//   必ず食い違う）。SQL がまだのサーバーでは null を返すので、呼び出し側が
//   「リメイクだけ」に落とす＝今までと同じ振る舞いになる。
export async function getRankedVoteSets() {
  if (!client) return null;
  const { data, error } = await client.rpc("so7_ranked_vote_sets");
  if (error) return null;
  return Array.isArray(data) ? data.filter((x) => typeof x === "string" && x) : null;
}

// 🔴【続き861】この対局でサーバーが決めたセット（投票の結果）。無ければ null。
//   ⚠ 呼び出し側は **null なら必ずリメイク**に落とすこと（決め打ちを外した所の安全網）。
//   so7_games は using(true) で読めるので専用RPCは要らない（getRoomIsRanked と同じ）。
export async function getRankedCardSet(gameId) {
  if (!client || !gameId) return null;
  const { data, error } = await client.from("so7_games").select("ranked_card_set").eq("id", gameId).maybeSingle();
  if (error || !data) return null;
  const v = data.ranked_card_set;
  return typeof v === "string" && v ? v : null;
}

// 【続き496】対戦の参加者ぶんの段位をまとめて取る（対戦開始前の「今回のメンバー」用）。
// ★SQLの追加は要らない——so7_ranked_players は作った時から
//   「ランクは公開情報（相手のランク表示・ランキング）なのでSELECTは全員可」という
//   RLSポリシーになっている（supabase_setup_so7.sql 参照）。書き込みだけがRPC経由。
// 返すのは Map(userId → { rank, seasonId })。記録の無い人は入らない（＝段位を出さない）。
export async function fetchRanksForUsers(userIds) {
  const ids = [...new Set((userIds ?? []).filter(Boolean))];
  if (!client || !cachedUser || ids.length === 0) return new Map();
  const { data, error } = await client
    .from("so7_ranked_players")
    .select("user_id, rank, season_id")
    .in("user_id", ids);
  if (error) {
    console.error("fetchRanksForUsers failed", error);
    return new Map();
  }
  return new Map((data ?? []).map((r) => [r.user_id, { rank: r.rank, seasonId: r.season_id }]));
}

// シーズン終了報酬の「未受取」記録をクリアする（モーダルを表示し終えた後に呼ぶ）。
// 通貨自体はサーバー側のシーズン切替時に付与済みで、これは「1回だけ見せる」ための消し込み。
export async function claimSeasonReward() {
  if (!client || !cachedUser) return;
  const { error } = await client.rpc("so7_ranked_claim_reward");
  if (error) console.error("so7_ranked_claim_reward failed", error);
}

// ランク対局の「昇格演出」（docs/ranked-spec.md フェーズ6）用に、対局開始時点の自分のランクを
// 覚えておく。結果反映後の getSelfRank と比べて rank が上がっていれば昇格＝演出を出す
// （シーズン中は降格なしなので rank 増加＝昇格のみを見ればよい）。結果適用は全クライアントが
// 呼ぶ冪等処理で、どのクライアントが先に適用するか不定のため「結果直前に before を取る」のは
// レースになる。対局開始という結果よりずっと前の確実なタイミングで捕まえる。
let rankedPreMatchRank = null; // {rank, gauge, legend_points} or null
export async function captureRankedPreMatchRank() {
  try {
    rankedPreMatchRank = await getSelfRank();
  } catch {
    rankedPreMatchRank = null;
  }
}
export function getRankedPreMatchRank() {
  return rankedPreMatchRank;
}
export function clearRankedPreMatchRank() {
  rankedPreMatchRank = null;
}

// ランク戦のキューに登録する（deck＝my-deck-selectのresolveDeckが返す解決済みデッキ。席へ引き継ぐ）。
// 人数はおまかせ（2〜4人。段階的フィル＝続き192）。
export async function enqueueRanked(deck) {
  if (!client || !cachedUser) return false;
  const { error } = await client.rpc("so7_ranked_enqueue", { p_deck: deck ?? null });
  if (error) { console.error("so7_ranked_enqueue failed", error); return false; }
  return true;
}

// 待機中に数秒ごとに呼ぶ。返り値: { state:'none'|'waiting'|'forming'|'matched'|'ingame', match_id,
// game_id, waiting_count, size, grow_seconds, opponents:[{user_id,name,avatar,rank}] } or null。
// forming=まだ人集め中（あと grow_seconds 秒で締め切り）、matched=レディチェック（人集め終了）。
export async function pollRanked() {
  if (!client || !cachedUser) return null;
  const { data, error } = await client.rpc("so7_ranked_poll");
  if (error) { console.error("so7_ranked_poll failed", error); return null; }
  return data?.[0] ?? null;
}

// レディチェックで「対戦開始」を押した時。両者readyになれば game_id（文字列）が返る、
// まだ相手待ちなら null。
// 🔴【#677・2026-11-15】**待機画面ではない所から待機人数を知りたい時は、こちらを使う。**
//   pollRanked（so7_ranked_poll）は先頭で必ずハートビートを打つので、ホーム画面の札や
//   バックグラウンドのお知らせから呼ぶと、**自分の古いキュー行が自分のポーリングで
//   生き返り続ける**（＝待機中にアプリを閉じて戻ると、いつまでも自分1人がキューに残り、
//   『1人が待機中』が自分になる）。こちらは数えるだけで、1行も書き換えない。
//   ⚠ 返す数には**自分を含めない**。my_status は「自分がまだキューに残っているか」。
//   ⚠ SQL（so7_ranked_waiting_count）が未実行の環境では null を返す。呼び出し側は
//     null なら札を出さない（＝今までより悪くならない）。
// 🔴🔴【続き1010】ここは **2026-11-15（続き735・#677）から動いていなかった**。
//   `const client = getClient();` と書いてあったが、**getClient はこのファイルにも
//   どこにも無い**（import もしていない）⇒ 呼ぶたびに ReferenceError。
//   呼び元（home-screen.js の updateRankedWaitingBadge）が `catch { return; }` で
//   飲み込むので**何も起きないまま**、①「◯人が対戦募集中」の札が一度も出ず
//   ②#677 で足した「ホームに居るのにキューに残っていたら自分で抜ける」も走らなかった。
//   ⚠ 札が出ないのは「0人だった」と見分けが付かないので、20日間誰も気づかなかった。
//   **教訓: 存在しない名前の呼び出しは `node --check` も npm run check も素通りする。**
export async function fetchRankedWaitingCount() {
  if (!client) return null;
  const { data, error } = await client.rpc("so7_ranked_waiting_count");
  if (error) {
    console.error("so7_ranked_waiting_count failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", error);
    return null;
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return { waitingCount: Number(row.waiting_count) || 0, myStatus: row.my_status || null };
}

export async function readyRanked(matchId) {
  if (!client || !cachedUser) return null;
  const { data, error } = await client.rpc("so7_ranked_ready", { p_match_id: matchId });
  if (error) { console.error("so7_ranked_ready failed", error); return null; }
  return data ?? null;
}

// キューを抜ける／レディチェックをキャンセルする。
export async function leaveRankedQueue() {
  if (!client || !cachedUser) return;
  const { error } = await client.rpc("so7_ranked_leave");
  if (error) console.error("so7_ranked_leave failed", error);
}

// ランク対局の結果を反映する（勝敗→ポイント）。victory.jsの勝利時フックから呼ぶ。
// 全クライアント（勝者本人・傍観者）が呼んでもサーバー側の冪等フラグ(ranked_result_applied)で
// 1回だけ反映される（awardMatchCurrencyと同じ）。戻り値: {winner_delta, loser_delta, ...} か
// {skipped:'not_ranked'|'already_applied'}、失敗時null。呼び出し側は skipped!=='not_ranked' で
// 「ランク対局だった」を判定する（適用済みでもランク対局なので自分のランクを表示する）。
// placements: 座席→順位のマップ（{ A:1, C:2, ... }）。勝者=1位、以降はロック色数の多い順（同数は
// 同順位＝競技順位）を呼び出し側（victory.js）が算出して渡す。2〜4人に対応。
export async function reportRankedResult(gameId, placements) {
  if (!client || !cachedUser || !gameId || !placements || Object.keys(placements).length < 2) return null;
  const { data, error } = await client.rpc("so7_ranked_report_result", {
    p_game_id: gameId,
    p_placements: placements,
  });
  if (error) {
    console.error("so7_ranked_report_result failed", error);
    return null;
  }
  return data ?? null;
}

// --- 管理者専用機能（ユーザー要望「管理者モードで自分の通貨を自由に増やせるように」
// 「サイトの利用状況（ログイン数・訪問数・誰がログイン中か）を見られるように」への対応）。
// isAdminUser()はUI表示の出し分け（管理者モードにこの項目を出すかどうか）だけに使う
// クライアント側の簡易チェックで、本当のアクセス制限ではない（メールアドレスは誰でも
// 閲覧可能なJSに埋め込まれるため）。実際の制限はsupabase_setup_so7.sql側の各関数が
// auth.jwt()->>'email'をサーバー内部で直接チェックする形で行っており、他のユーザーが
// このRPCを直接叩いても'not_authorized'で拒否される。 -----------------------------------
const ADMIN_EMAILS = ["asobuzz.asobazunihairarenai@gmail.com", "shogoshogo0929@gmail.com"];

export function isAdminUser() {
  return !!cachedUser && ADMIN_EMAILS.includes(cachedUser.email);
}

// 管理者モードの「自分の通貨を自由に増やせる」ボタンから呼ぶ。戻り値は更新後の残高。
export async function adminGrantCurrency(amount) {
  const { data, error } = await client.rpc("so7_admin_grant_currency", { p_amount: amount });
  if (error) throw error;
  return data;
}

// 管理者モードの「利用状況」表示から呼ぶ。{totalUsers, totalVisits, visitsToday,
// onlineUsers:[{displayName, lastSeenAt}]}を返す（supabase_setup_so7.sqlのso7_get_admin_stats
// 参照）。
export async function getAdminStats() {
  const { data, error } = await client.rpc("so7_get_admin_stats");
  if (error) throw error;
  return data;
}

// ページを開くたびに（ログイン有無を問わず）1件だけ訪問ログを記録する。生ログはRLSで
// 誰も直接SELECTできない（so7_get_admin_stats経由の集計値だけが管理者に見える）ため、
// 気軽に毎回呼んでよい。
export async function recordVisit() {
  if (!client) return;
  // ユーザー要望「訪問数が実態より多い。自分（管理者）の訪問と、開発中の動作確認の訪問は
  // カウントしないでほしい」。開発（localhost）でのリロードと、管理者本人の訪問は記録しない。
  const host = location.hostname;
  if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0") return;
  if (isAdminUser() || window.__so7FirstView) return; // 【続き1226】管理者が「初めての人として見る」で開いた時も数えない
  // 【2026-09-18 続き517・ユーザー要望（試遊の効果測定）】どこから来たか（source: 試遊の入口なら
  // "trial" / "trial:<値>"、それ以外は null）と、端末ごとの無作為な印（visitor_key: 同じ人の
  // 2回目以降を「人数」から除くため。名前やメールとは結び付かない）も残す。
  // 列を足すSQLをまだ実行していないDBでは、この形の insert は失敗する——その時は従来どおり
  // user_id だけで記録し直す（訪問の記録そのものが止まってしまう方が困るため）。
  const row = { user_id: cachedUser?.id ?? null, source: getTrialSource(), visitor_key: getVisitorKey() };
  let { error } = await client.from("so7_visit_log").insert(row);
  if (error) {
    ({ error } = await client.from("so7_visit_log").insert({ user_id: row.user_id }));
  }
  if (error) console.error("recordVisit failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", error);
}

// 端末ごとの無作為な印（初回に作って localStorage に置く）。訪問の「人数」を数えるためだけのもの。
function getVisitorKey() {
  try {
    let key = localStorage.getItem("so7-visitor-key");
    if (!key) {
      key = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `v${Date.now()}${Math.random().toString(36).slice(2)}`;
      localStorage.setItem("so7-visitor-key", key);
    }
    return key;
  } catch {
    return null;
  }
}

// アプリ内「不具合報告」（bug-report.js）から呼ぶ。認証済みならuser_id付き、未認証でも
// null user_idで投稿できる（so7_bug_reportsのwith checkが両方許可）。ログイン必須にはしない。
// 不具合報告に添える画像のアップロード（ユーザー要望2026-08-29「任意でスクショを貼れるように」）。
// アバターと同じ Storage を使うが、バケットは専用の bug-shots（1報告につき1枚、上書きしない）。
// バケット/ポリシーがまだ無い（SQL未実行）場合はここで失敗するので、呼び出し側は
// 「画像だけ添付できなかった」と伝えて本文の送信は続ける。
export async function uploadBugShot(blob) {
  return withLog("不具合報告の画像アップロード", async () => {
    if (!client) throw new Error(t("on.err.noClient"));
    // 🔴【#376・2026-11-11】**ここで getCurrentUser() だけを見ていたのが穴だった。**
    //   あれは中で auth.getUser() ＝**サーバーへ問い合わせる**ので、アクセストークンが
    //   古いと null が返り「ログインしていない」と誤判定する。ところが添付ボタンを出すかは
    //   bug-report.js が **getCachedUser()（端末に残っている値）**で決めているので、
    //   **ボタンは出るのに送れない**という形になる（10/5 に7件連続で失敗し、翌日は成功した
    //   ＝版は同じ・バケットも生きていた。実測で #368/#369/#370/#378/#380/#571 には画像が在る）。
    //   ⇒ 先に getSession() を通す。**期限が切れていれば supabase-js 自身が更新する**
    //     （こちらでトークンを触らない＝ライブラリの仕組みに乗るだけ）。
    let user = null;
    try {
      const { data } = await client.auth.getSession();
      user = data?.session?.user ?? null;
    } catch (e) {
      /* 下の getCurrentUser() で見直す */
    }
    if (!user) user = await getCurrentUser();
    if (!user) throw new Error(t("on.err.signIn"));
    const path = `${user.id}/${Date.now()}-${Math.floor(Math.random() * 1e6)}.webp`;
    const { error: uploadError } = await client.storage.from("bug-shots").upload(path, blob, {
      contentType: "image/webp",
      upsert: false,
    });
    if (uploadError) throw uploadError;
    const { data } = client.storage.from("bug-shots").getPublicUrl(path);
    if (!data?.publicUrl) throw new Error(t("on.err.noImageUrl"));
    return data.publicUrl;
  });
}

// 🔴【#701・続き745】報告が `PGRST102 "Empty or invalid json"` で弾かれていた。
//   オンラインの報告は**4人ぶんのアクションログとコンソールを連結**する（bug-report.js の
//   buildCombinedLogs）ので、長い対局では本文が何MBにもなる。大きすぎる本文は途中で
//   切られて壊れたJSONとして届く＝この返事になる。
//   ⇒ **サーバーへ出す唯一の口であるここで**、長さを切り、壊れた文字を落とす。
//   ⚠ 切るのは**後ろを残す**（直近の方が原因に近い）。切ったことは本文の頭に書く——
//     黙って短くすると「ログが足りない」と誤診する。
//   ⚠ 単独サロゲート（壊れた絵文字の片割れ）はUTF-8にできず、やはり壊れたJSONになる。
const BUG_LOG_MAX = 300000; // 1本あたりの上限（4人ぶんでも1MBに収まる）
const BUG_CONTEXT_MAX = 120000;
function 送れる形に(s, 上限) {
  if (s == null) return null;
  let t2 = String(s).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");
  if (t2.length > 上限) {
    const 切った = t2.length - 上限;
    t2 = "（長すぎたので古い方を " + 切った + " 文字ぶん省きました）\n" + t2.slice(-上限);
  }
  return t2;
}

// 🔴【続き942】**カードの感想のお礼（セヴル）。** 1日1回・金額はサーバーが持つ
//   （続き924 の決まり。ここで額を渡さない）。SQL をまだ流していないサーバーでは
//   PGRST202 が返るので、**0 を返して黙って進む**（感想そのものは届いている）。
export async function awardCardFeedback() {
  if (!client) return { sevre: 0 };
  const { data, error } = await client.rpc("so7_award_card_feedback");
  if (error) {
    console.warn("awardCardFeedback failed", error.message);
    return { sevre: 0 };
  }
  return { sevre: Number(data?.sevre) || 0 };
}

export async function submitBugReport({ comment, actionLog, consoleLog, context } = {}) {
  if (!client) throw new Error(t("on.err.noOnlineBug"));
  // 🔴【#805・続き822】**バイトで整える。** 上の BUG_LOG_MAX は**文字数**だったが、
  //   日本語は UTF-8 で1文字3バイトなので、30万字＝約900KB。2本＋context で合計2MB近くになり、
  //   受け口で切られて壊れた JSON として弾かれていた（報告 #805 がまさにこれで、
  //   **墜落の記録がまるごと失われた**）。
  //   ⚠ 整え方は葉のモジュール（bug-payload.js）に置いてある——node から直に測れるように。
  const 中身 = 送れる形に整える({ comment, actionLog, consoleLog, context });
  const { error } = await client.from("so7_bug_reports").insert({
    user_id: cachedUser?.id ?? null,
    comment: 中身.comment,
    action_log: 中身.action_log,
    console_log: 中身.console_log,
    context: 中身.context,
  });
  if (error) throw error;
}

// 【続き1014】対戦のカルテを送る。🔴 **投げたら忘れる**（対局の終わりは混んでいるので、
//   ここで待つと勝利演出や戦績の登録に割り込む）。失敗しても何も言わない——カルテは
//   あれば助かる物で、無くても遊べる物なので、利用者に見せる意味が無い。
// ⚠ 未ログイン（試遊）でも送れる（RPC は anon にも開けてある）。client が無い時だけ諦める。
async function submitMatchHealth(card) {
  try {
    if (!client || !card) return;
    const { error } = await client.rpc("so7_submit_match_health", { p_card: card });
    if (error) throw error;
  } catch (err) {
    // 🔴 SQL を流すまでは関数が無い（PGRST202）。黙って諦める＝ここで騒ぐと
    //   「対局の終わりに毎回エラーが出る」という新しい不具合を自分で作ることになる。
  }
}
registerMatchHealthSender(submitMatchHealth);

// 管理者ダッシュボード用: 不具合報告の一覧（SECURITY DEFINER RPC経由、管理者のみ読める）。
// 【続き602・2026-10-20】不具合報告をくれた本人へ、アプリの中でお礼と結果を伝えるための3つ。
// so7_bug_reports は SELECT ポリシーが一切無い（生ログは管理者しか読めない）ので、本人が
// 自分の報告を読む口も無かった。本人の行だけを返す SECURITY DEFINER 関数を経由する
// （supabase_setup_so7.sql 参照。**SQLを実行するまでは下の3つは動かない**）。

// 本人あての「まだ見ていないお知らせ」を取る。取れなければ空配列（＝何も出さない）。
export async function fetchMyFixedBugReports() {
  if (!client) return [];
  const { data, error } = await client.rpc("so7_get_my_fixed_bug_reports");
  if (error) {
    // SQL未実行の環境では関数が無い＝エラーになる。ここで黙って空を返す
    // （お礼が出ないだけで、他の機能は何も壊れない）。
    console.warn("fetchMyFixedBugReports failed", error.message);
    return [];
  }
  return data ?? [];
}

// 見たことを記録する。実際に更新された件数を返す（0なら黙って失敗していないか分かる）。
// 🔴【続き939】お礼に**セヴルも配る**ようになったので、返すのは
//   `{ n: 既読にした件数, sevre: 配った額 }`。
//   ⚠ **SQL をまだ流していないサーバーは数（integer）を返す**ので、その時は
//     `{ n: 数, sevre: 0 }` に直す——お礼は今までどおり出て、セヴルの行だけ出ない。
//     （PGRST202 ではなく「古い戻り値」なので、退避ではなく受け側で吸収する）
export async function ackBugReports(ids) {
  if (!client || !ids?.length) return { n: 0, sevre: 0 };
  const { data, error } = await client.rpc("so7_ack_bug_report", { p_ids: ids });
  if (error) {
    console.warn("ackBugReports failed", error.message);
    return { n: 0, sevre: 0 };
  }
  if (typeof data === "number") return { n: data, sevre: 0 }; // 古いサーバー
  return { n: Number(data?.n) || 0, sevre: Number(data?.sevre) || 0 };
}

// 管理者が「直った内容」を書く（空文字で消す）。実際に更新された件数を返す。
export async function setBugReportNote(id, note) {
  if (!client) return 0;
  const { data, error } = await client.rpc("so7_set_bug_report_note", { p_id: id, p_note: note ?? "" });
  if (error) throw new Error(error.message);
  return data ?? 0;
}
export async function fetchAdminBugReports() {
  if (!client) return [];
  const { data, error } = await client.rpc("so7_get_admin_bug_reports");
  if (error) {
    console.error("fetchAdminBugReports failed", error);
    return [];
  }
  return data ?? [];
}

// ログイン中、「まだこのアカウントで見ている」ことを定期的に記録し直す
// （so7_user_profiles.last_seen_at、管理者モードの「ログイン中」判定の基準）。
export async function touchPresence() {
  if (!client || !cachedUser) return;
  const { error } = await client.rpc("so7_touch_presence");
  if (error) console.error("touchPresence failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", error);
}

// 🔴【続き1073】**遊んだ時間。** 数えるのは play-time.js（画面が前面にある＋直近3分以内に
//   触っている時だけ秒を足す）。ここは「貯まった秒をサーバーへ積む」「合計を読む」だけ。
//   ⚠ 送れなかったぶんは**控えへ戻す**（次の合図で送り直す＝秒を落とさない）。
//   ⚠ 列・関数がまだ無い環境でも**ログインや対局を壊さない**（握りつぶして戻すだけ）。
export async function flushPlaySeconds() {
  if (!client || !cachedUser) return;
  const 秒 = takePendingPlaySeconds();
  if (秒 <= 0) return;
  const { error } = await client.rpc("so7_add_play_seconds", { p_seconds: 秒 });
  if (error) {
    putBackPlaySeconds(秒);
    console.error("flushPlaySeconds failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", error);
  }
}

// 総プレイ時間（秒）。🔴 **専用の小さなクエリ**にしてある——他の設定を読む SELECT へ
//   列を足すと、**列が1つ無いだけで SELECT 全体が失敗**して他の設定まで読めなくなる
//   （supabase_setup_so7.sql の sound_volume_bgm の所に同じ罠が書いてある）。
//   読めなければ null を返し、呼ぶ側は**行ごと出さない**（所持セヴルと同じ作り）。
export async function fetchMyPlaySeconds() {
  if (!client || !cachedUser) return null;
  const { data, error } = await client
    .from("so7_user_profiles")
    .select("play_seconds")
    .eq("user_id", cachedUser.id)
    .maybeSingle();
  if (error) {
    console.error("fetchMyPlaySeconds failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", error);
    return null;
  }
  const n = Number(data?.play_seconds);
  return Number.isFinite(n) ? n : null;
}

// 所持済みの駒スキン/カード裏面/プレイマット/背景等のitem_key（例:
// "piece-skin:3"・"playmat:red-aged"）を、ログイン直後・購入直後に読み直してキャッシュ
// しておく。piece-skins.js等の各ピッカーがロック表示の判定に同期的に使えるようにする
// ため（都度サーバーへ問い合わせるのではなく、このキャッシュを見るだけにする）。

// ══════════ カードの持ち物・パック・ワイルドカード（2026-11-15・続き728）══════════
// 中身の決まりは supabase_setup_so7.sql の『カードの持ち物…』の節と src/card-packs.js の冒頭。
//
// 🔴 **全部サーバーが決める**。残高・持ち物・パックの中身をクライアントが書けると、
//   「欲しい札が出るまでやり直す」「かけらを自分で増やす」ができてしまう。
//   ここは RPC を呼んで**返ってきた物をそのまま渡すだけ**。
// ⚠ どの関数も、SQL をまだ流していない環境では PostgREST が『関数が無い』を返す。
//   例外をそのまま投げて、画面側が「管理者がSQLを流す必要があります」と出せるようにする。
async function カード持ち物RPC(名, 引数) {
  if (!client) throw new Error('not_connected');
  if (!cachedUser) throw new Error('not_authenticated');
  const { data, error } = await client.rpc(名, 引数 || {});
  if (error) {
    console.error(名 + ' failed (未実行のsupabase_setup_so7.sql追加分がある可能性)', error);
    throw error;
  }
  return data;
}

// card-packs.js へ渡す束（あちらは online.js を import しない＝循環を作らないため）。
export const collectionTransport = {
  isLoggedIn: () => !!cachedUser,
  // 🔴 診断用: **表から直接**読んだ残高（ショップの表示と同じ道）。RPC の値と並べると、
  //   食い違った時に「どちらが悪いか」が1回で分かる。
  getBalanceDirect: () => getMyCurrencyBalance(),
  getCollection: () => カード持ち物RPC('so7_get_my_collection'),
  buyPack: (n) => カード持ち物RPC('so7_buy_pack', { p_count: Math.max(1, Math.floor(Number(n) || 1)) }),
  openPack: () => カード持ち物RPC('so7_open_pack'),
  redeemWildcard: (cardId) => カード持ち物RPC('so7_redeem_wildcard', { p_card_id: String(cardId) }),
  // 【#683・続き738】デイリーは1日3つ。どのスロットを受け取るかを渡す。
  claimDailyChallenge: (slot) => カード持ち物RPC('so7_claim_daily_challenge', { p_slot: Math.max(0, Math.min(2, Math.floor(Number(slot) || 0))) }),
  claimWeekly: () => カード持ち物RPC('so7_claim_weekly'),
  // 🔴【続き924】**p_amount を送らない。** どの呼び出し元も 1 しか渡していなかったのに、
  //   渡せる形だと weekly_wins（週の勝ち数）を1回の申告でいくらでも増やせた＝週の報酬を
  //   ただで取れた。⇒ サーバー側で 1 に固定した。
  // ⚠ SQL をまだ流していないサーバーには1引数の関数が無い（PGRST202）ので、**古い呼び方へ退避**
  //   する（続き836 の so7_offer_my_stack と同じ手）。流したら退避は外してよい。
  // ⚠ ここが黙って失敗すると**デイリーの進みが止まる**（呼び出し元は握りつぶす）ので、
  //   退避を付けないと「SQLを流すまで進まない」という気づきにくい形になる。
  noteProgress: async (kind) => {
    try {
      return await カード持ち物RPC('so7_note_progress', { p_kind: String(kind) });
    } catch (e) {
      if (e && e.code === 'PGRST202')
        return カード持ち物RPC('so7_note_progress', { p_kind: String(kind), p_amount: 1 });
      throw e;
    }
  },
  adminGrantAll: () => カード持ち物RPC('so7_admin_grant_all_cards'),
  adminReset: () => カード持ち物RPC('so7_admin_reset_cards'),
};

let myUnlocks = new Set();

export async function refreshMyUnlocks() {
  if (!cachedUser) {
    myUnlocks = new Set();
    return;
  }
  const { data, error } = await client.from("so7_user_unlocks").select("item_key").eq("user_id", cachedUser.id);
  if (error) {
    console.error("refreshMyUnlocks failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", error);
    return;
  }
  myUnlocks = new Set((data ?? []).map((row) => row.item_key));
}

// ピッカー（piece-skins.js等）がロック表示を判定するための同期関数。未ログインの間は
// アカウントに紐づく所持データが存在しないため、ショップ自体を意識させない（何でも
// 選べる、これまで通りの挙動）——ローカル/オフラインでの利用を妨げないため。
export function isItemUnlocked(itemKey) {
  if (!cachedUser) return true;
  return myUnlocks.has(itemKey);
}

// 購入。成功時はキャッシュを読み直してから戻り、失敗時（残高不足・購入済み・未ログイン）は
// 例外を投げる（呼び出し元shop.jsがtry/catchでエラー内容に応じたメッセージを出す想定）。
export async function purchaseItem(itemKey, cost) {
  // 🔴🔴【続き924】**値段はサーバーが持つ**（so7_shop_prices の表）。それまでは値段が
  //   引数だったので、公開されている鍵だけで p_cost: 0 を渡せば**何でもただで買えた**。
  //   ⇒ 渡すのは**鍵だけ**にする。
  // ⚠ SQL をまだ流していないサーバーには1引数の関数が無い（PGRST202）ので、**古い呼び方へ
  //   退避**する（続き836 の so7_offer_my_stack と同じ手）。流したら退避は外してよい。
  const { error } = await client.rpc("so7_purchase_item", { p_item_key: itemKey });
  if (!error) {
    await refreshMyUnlocks();
    return;
  }
  if (error.code === "PGRST202") {
    const 退避 = await client.rpc("so7_purchase_item", { p_item_key: itemKey, p_cost: cost });
    if (退避.error) throw 退避.error;
    await refreshMyUnlocks();
    return;
  }
  throw error;
}

// ── フレンドへの贈り物（続き1121・ユーザー判断「二割引き」「歯止めなし」「送れるのは全て」）──
// 🔴 **値段も相手もサーバーが検める**（so7_gift_item / so7_gift_packs）。
//   こちらから渡すのは「何を」「誰に」だけ。画面に出す値段は src/gift-price.js の写し。
// ⚠ サーバーが投げる合言葉（not_friends / already_owned / insufficient_balance /
//   cannot_gift_self / unknown_item）はそのまま上へ返す。文面は呼び出し側が決める。
export async function giftItem(itemKey, toUserId) {
  const { data, error } = await client.rpc("so7_gift_item", {
    p_item_key: itemKey,
    p_to: toUserId,
  });
  if (error) throw error;
  return data; // 実際に引かれた額（サーバーが決めた値）
}

export async function giftPacks(toUserId, count = 1) {
  const { data, error } = await client.rpc("so7_gift_packs", {
    p_to: toUserId,
    p_count: count,
  });
  if (error) throw error;
  return data;
}

// 受け取った贈り物のうち、まだ知らせていないもの。
// ⚠ SQL をまだ流していないサーバーでは関数が無い（PGRST202）ので、**空で返す**
//   ——ここで転ぶとホーム画面が丸ごと止まる（続き423 の家族）。
export async function fetchMyGifts() {
  if (!getCachedUser()) return [];
  const { data, error } = await client.rpc("so7_get_my_gifts");
  if (error) return [];
  return (data || []).map((r) => ({
    id: r.id,
    fromName: r.from_name || "",
    fromAvatar: r.from_avatar || null, // 🔴【続き1122】贈り主のアバター（演出で大きく出す）
    kind: r.kind,
    itemKey: r.item_key || null,
    qty: r.qty || 1,
    createdAt: r.created_at || null,
  }));
}

// この品をもう持っているフレンドの id（贈る相手を選ぶ画面で使う）。
// ⚠ 取れなくても空の Set を返す（窓は出す。押した時にサーバーが弾く＝二重の守り）。
export async function fetchFriendsOwning(itemKey) {
  if (!itemKey || !getCachedUser()) return new Set();
  const { data, error } = await client.rpc("so7_friends_owning", { p_item_key: itemKey });
  if (error) return new Set();
  return new Set((data || []).map((r) => (typeof r === "string" ? r : r && r.so7_friends_owning)));
}
export async function markGiftsSeen(ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  await client.rpc("so7_mark_gifts_seen", { p_ids: ids });
}

// ショップ（shop.js）の呼び出し口。piece-skins.js/card-back-skins.js/playmat.js/
// background.js（ロックされた項目をクリックした時）・currency-display.js（残高表示自体を
// クリックした時）のどちらも、shop.jsを直接importすると循環import（shop.jsが
// shop-content.js経由でpiece-skins.js等を既にimportしているため）になるので、
// setup-animation.js等と同じ「main.jsから実際の関数を注入してもらう」パターンで回避する。
let shopOpenerFn = null;
export function registerShopOpener(fn) {
  shopOpenerFn = fn;
}
export function openShop(initialCategoryKey) {
  shopOpenerFn?.(initialCategoryKey);
}

// ログイン直後に呼ばれ、保存済みの基本設定・ショートカットを各モジュールへ反映する。
export async function loadMyPreferences() {
  if (!cachedUser) return;
  const { data, error } = await client
    .from("so7_user_profiles")
    .select(
      "lock_area_bar_visible, lock_color_visible, sound_volume, sound_volume_bgm, flight_animation_disabled, " +
        "arrival_effect_disabled, continuous_glow_disabled, gate_invasion_modal_duration, " +
        "card_arrival_modal_duration, hand_pickup_toast_duration, shortcuts, " +
        "display_name, avatar, piece_skin_index, playmat_id, card_back_set_index, background_id, " +
        "flatten_2d_mode, card_auto_processing_enabled, opponent_base_timer_visible, action_confirm_enabled"
    )
    .eq("user_id", cachedUser.id)
    .maybeSingle();
  if (error) {
    console.error("loadMyPreferences failed", error);
    return;
  }
  if (!data) {
    // 初回ログイン等、まだ何も保存していない場合はDBのデフォルト値のまま。
    // Googleログインでの初回だけ、Googleの名前/サムネで自動設定した上で確認モーダルを出す
    // （ユーザー要望）。
    // 続き488: 以前は「Googleの名前か写真が取れたら」出していたが、名前は読まないことにしたので
    // 判定を「初めてのログイン（この行がまだ無い）で、ゲストでない」に変えた。
    // Googleでないログインでも名前を決める機会ができる＝どのログイン方法でも本名が既定にならない。
    if (!cachedUser.is_anonymous) {
      firstGoogleLoginPrompterFn?.();
    }
    return;
  }

  if (typeof data.lock_area_bar_visible === "boolean") setLockAreaBarVisible(data.lock_area_bar_visible);
  if (typeof data.lock_color_visible === "boolean") setLockColorVisible(data.lock_color_visible);
  if (typeof data.sound_volume === "number") setSoundVolume(data.sound_volume);
  // ユーザー要望「オプションの基本設定はすべてアカウントに紐づけるように」への対応。
  // sound_volume_bgmは以前から保存だけ有効化されていたが、supabase_setup_so7.sqlの
  // 列追加が済むまでSELECTに含めていなかった（未実行環境で丸ごと読み込み失敗する
  // リスクのため）。2D表示・カード効果自動処理も同じ列追加が前提。
  if (typeof data.sound_volume_bgm === "number") setBgmVolume(data.sound_volume_bgm / 100);
  // 【続き1231】見た目の重さ（平らな表示と、下の3つの演出）は、この端末で選んだ値が先
  const 端末で選んだ = hasMotionChoiceHere();
  if (!端末で選んだ && typeof data.flatten_2d_mode === "boolean") setFlatten2dMode(data.flatten_2d_mode);
  // カード効果自動処理は「部屋（対局）ごとの共通設定」に変更した（ユーザー要望「自動処理
  // モードは部屋にいる人全員共通に。常にONで開始」）。以前はここでso7_user_profilesの
  // 個人保存値を毎ログインで適用していたため、過去に一度OFFにした人は既定ONのはずが
  // 毎回OFFで起動してしまっていた（ユーザー報告「オンがデフォだったはずがオフになる」）。
  // 個人保存には一切依存させず、常に既定ON（card-effect-engine.jsの初期値）で始め、
  // 対局中の変更は既存の全員承認フロー（requestAutoProcessingToggle）で全員一致させる。
  if (typeof data.opponent_base_timer_visible === "boolean") setOpponentBaseTimerVisible(data.opponent_base_timer_visible);
  if (typeof data.action_confirm_enabled === "boolean") setActionConfirmEnabled(data.action_confirm_enabled);
  if (!端末で選んだ) {
    if (typeof data.flight_animation_disabled === "boolean") setFlightAnimationDisabled(data.flight_animation_disabled);
    if (typeof data.arrival_effect_disabled === "boolean") setArrivalEffectDisabled(data.arrival_effect_disabled);
    if (typeof data.continuous_glow_disabled === "boolean") {
      setContinuousGlowDisabled(data.continuous_glow_disabled);
      applyReduceGlow();
    }
    // 前に「軽め」「いちばん軽い」を選んだ人は、いまの同じ段（描き続ける物も減らす）にそろえる
    if (data.flight_animation_disabled && data.arrival_effect_disabled && data.continuous_glow_disabled) setDeviceLight(true);
  }
  for (const [column, cssVar] of Object.entries(PREFERENCE_DURATION_VARS)) {
    if (typeof data[column] === "number") {
      document.documentElement.style.setProperty(cssVar, String(data[column]));
    }
  }
  if (data.shortcuts && typeof data.shortcuts === "object") {
    for (const { id } of SHORTCUT_TARGETS) {
      setShortcut(id, data.shortcuts[id] ?? null);
    }
  }
  // この端末にだけ保存されていた設定（CPUの速さ等）もアカウントから復元する。
  // 独立したクエリなので、extra_prefs 列がまだ無い環境でもここだけ失敗して他に影響しない。
  fetchMyExtraPrefs()
    .then((extra) => {
      if (extra) applySyncedPrefs(extra);
      startExtraPrefsAutoSave();
    })
    .catch((err) => console.error("extra_prefs の読み込みに失敗", err));
  identityApplierFn?.({
    name: data.display_name || null,
    avatar: data.avatar || null,
    pieceSkinIndex: typeof data.piece_skin_index === "number" ? data.piece_skin_index : null,
  });
  // 続き302: 起動時（ログイン直後）にも、戦績システム側の名前・アバターを今の値へ揃える。
  // ユーザー報告「マイページでアバター変更→戦績システム確認→画像が割れたまま」への対応。
  // 変更した瞬間の同期（autoSyncStatsIdentity、updateMyIdentity経由）は続き300で直したが、
  // それ以前に書き込まれてしまった壊れた値（.../protagonist 等の実在しないURL）は、次に
  // 名前かアバターを変えるまでDBに残り続けていた。ログインのたびに現在値で上書きすれば、
  // アプリを開き直すだけで自動的に直る。連携済みの人だけが対象（未連携には何も作らない）。
  if (data.display_name || data.avatar) {
    autoSyncStatsIdentity({
      name: data.display_name || undefined,
      avatar: data.avatar || undefined,
    }).catch((err) => console.error("autoSyncStatsIdentity (起動時) failed", err));
  }
  appearanceApplierFn?.({
    playmatId: data.playmat_id || null,
    cardBackSetIndex: typeof data.card_back_set_index === "number" ? data.card_back_set_index : null,
    backgroundId: data.background_id || null,
  });
  window.dispatchEvent(new CustomEvent("admin:change"));

  // マイデッキ戦: 保存済みのマイデッキをアカウントから復元する。my_deck列はまだ本番に
  // 無い環境があり得るため、上の大きなSELECTには混ぜず（1列でも未存在だと全設定の読み込みが
  // 丸ごと失敗する既知の落とし穴。custom_avatar_urlと同じ理由）、別クエリで安全に読み、
  // 失敗しても他設定へ影響させない。未ログイン/未保存ならlocalStorageの値のまま。
  try {
    const { data: deckRow, error: deckErr } = await client
      .from("so7_user_profiles")
      .select("my_deck")
      .eq("user_id", cachedUser.id)
      .maybeSingle();
    if (!deckErr && deckRow && deckRow.my_deck && typeof deckRow.my_deck === "object") {
      setMyDeckFromAccount(deckRow.my_deck);
    }
  } catch (err) {
    console.error(t("on.err.deckLoad"), err);
  }

  // 表示言語（ja/en）をアカウントから復元する（ユーザー要望「端末を変えても引き継がれるように」）。
  // my_deck等と同じ独立クエリ（lang列が未追加でもここだけ失敗して他に影響させない）。アカウントに
  // 保存があればそれを、無ければ localStorage の値のまま（setLang は同値なら何もしない）。
  try {
    const lang = await fetchMyLang();
    // 🔴 #469: ここはアカウントの値を**読んで当てている**だけなので、書き戻さない
    //    （同じ値を書くだけで無害ではあるが、ログインのたびに1回余計な書き込みが出る）。
    restoringLangFromAccount = true;
    try {
      if (lang) setLang(lang);
    } finally {
      restoringLangFromAccount = false;
    }
  } catch (err) {
    console.error(t("on.err.langLoad"), err);
  }
}

// --- 部屋の作成・参加・一覧 ---------------------------------------------------------

// 「ブラウザを閉じて放置」を検知するためのハートビート。参加中（ロビーでも対局中でも）は
// ずっと一定間隔で自分の座席のlast_seenを更新し続ける（leaveGame()が呼ばれるまで停止しない）。
// 更新に失敗しても致命的ではない（一定時間送れなければ、次に誰かがlistOpenRooms()を
// 呼んだ時にso7_cleanup_stale_roomsが片付ける——ロビー中の個別座席の掃除も、対局が
// 全員分放置された場合の部屋ごとの掃除も、しきい値の違いはあれ同じ仕組みで行う）。
const HEARTBEAT_MS = 25000;
let heartbeatIntervalId = null;

let lastHeartbeatLogAt = 0;
let heartbeatVisibilityBound = false;
// 今の部屋の生存報告。部屋を移ると差し替わるので、visibilitychange のハンドラは
// 「その時の最新」をここ経由で呼ぶ（古い部屋のIDへ送り続けないため）。
let currentHeartbeatBeat = null;
function stopHeartbeat() {
  if (heartbeatIntervalId) {
    clearInterval(heartbeatIntervalId);
    heartbeatIntervalId = null;
  }
  currentHeartbeatBeat = null;
}

function startHeartbeat(gameId, userId) {
  stopHeartbeat();
  const beat = async () => {
    try {
      await client
        .from("so7_game_seats")
        .update({ last_seen: new Date().toISOString() })
        .eq("game_id", gameId)
        .eq("user_id", userId);
      // 90秒 last_seen が更新されないと、サーバー側の掃除(so7_cleanup_stale_rooms)で座席ごと
      // 消え、結果その部屋も消える。ブラウザは**裏に回ったタブのタイマーを間引く**ので、
      // 「部屋を作ってから別のブラウザへ移った」ような時に届いていない恐れがある。
      // 実際に飛んでいるかを60秒に1回だけ記録して、後から間隔を確かめられるようにする。
      const now = Date.now();
      if (now - lastHeartbeatLogAt >= 60000) {
        lastHeartbeatLogAt = now;
        logAction("diag-room-heartbeat", {
          gameId,
          hidden: typeof document !== "undefined" ? document.hidden : null,
        });
      }
    } catch (err) {
      // 送れなくても致命的ではない（上のコメント参照）。
    }
  };
  currentHeartbeatBeat = beat;
  heartbeatIntervalId = setInterval(beat, HEARTBEAT_MS);
  // 裏に回っている間は間引かれるので、戻ってきた瞬間にも1回送る（掃除に消される窓を狭める）。
  if (typeof document !== "undefined" && !heartbeatVisibilityBound) {
    heartbeatVisibilityBound = true;
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && heartbeatIntervalId) void currentHeartbeatBeat?.();
    });
  }
}

// 不具合#146: 部屋の待機中（対局開始前）にホストが「ゲームを開始する」を押すと、
// so7-apply-action が state_changed をブロードキャストして待機側の fetchAndHydrate を
// 促す設計だが、Realtime が劣化して REST フォールバックになると（コンソールに
// "Realtime send() is automatically falling back to REST API" が出る状態）この
// ブロードキャストが届かず、待機側が「相手を待っています」のまま固まる。ターンタイマーの
// 定期再同期（tick、約3秒ごと）は「対局中」しか回らず、対局開始前のこの隙間を守れない。
// そこで部屋にいる間ずっと（待機中も対局中も）低頻度で fetchAndHydrate を回す安全網を
// 張り、届かなかったブロードキャスト（＝対局開始や相手の手）を必ず数秒で追いつく。
// fetchAndHydrate は冪等で、main.js のフィンガープリント重複排除により状態が変わって
// いなければ再描画も起きないため、常時回しても無害。
let gameResyncIntervalId = null;
const GAME_RESYNC_MS = 5000;
// 🔴【続き949】**realtime が落ちている間は、取り直しを速める。**
//   ⚠ 前提: **操作の送信は realtime を一切使わない**（`callAction` は Edge Function への
//     HTTP）。受け取りだけが realtime で、この取り直しが控えに回っている。
//     つまり realtime が落ちても**対局は進む**——遅くなるだけ。
//     ⇒ 落ちている時だけ間隔を詰めれば、「切れても普通に遊べる」に近づく。
//   ⚠ 詰めるのは落ちている間だけ（ふだんは realtime が即座に伝えるので 5秒で足りる。
//     常に 2秒にすると、何事も無い時までサーバーを余計に叩く）。
const GAME_RESYNC_MS_DEGRADED = 2000;
// realtime が生きているか。`subscribeToGame` の購読コールバックが書く。
// ⚠ 既定は true（まだ一度も報告が来ていない間に「落ちている」と決めつけない）。
let realtimeHealthy = true;

export function noteRealtimeHealthy(ok) {
  realtimeHealthy = !!ok;
}

function stopGameResync() {
  if (gameResyncIntervalId) {
    clearTimeout(gameResyncIntervalId);
    gameResyncIntervalId = null;
  }
}

function startGameResync(gameId) {
  stopGameResync();
  ensureResyncOnForeground(); // 画面に戻ってきた時の取り直し（一度だけ付ける）
  // 🔴 setInterval ではなく**自分で次を予約する**形にした——realtime の生き死にで
  //   間隔を変えるため（setInterval では途中で間隔を変えられない）。
  const 一回 = () => {
    // 部屋を離れた後に取り残されたタイマーが誤って再同期しないよう、現在の部屋idと一致する時だけ回す。
    if (currentGameId !== gameId) {
      stopGameResync();
      return;
    }
    fetchAndHydrate(gameId).catch(() => {});
    gameResyncIntervalId = setTimeout(一回, realtimeHealthy ? GAME_RESYNC_MS : GAME_RESYNC_MS_DEGRADED);
  };
  gameResyncIntervalId = setTimeout(一回, realtimeHealthy ? GAME_RESYNC_MS : GAME_RESYNC_MS_DEGRADED);
}

// 🔴【続き949】**画面に戻ってきたら、待たずに1回取り直す。**
//   スマホは裏に回ると OS がソケットを切り、タイマーも間引く。戻ってきた時に
//   最大5秒ぼんやり古い盤面を見ることになっていた（いちばん起きやすい形なのに、
//   戻った時にやっていたのは生存報告だけだった）。
//   ⚠ 部屋に居る時だけ。⚠ 失敗しても何もしない（次の取り直しが拾う）。
let 戻った時の取り直しを付けたか = false;
function ensureResyncOnForeground() {
  if (戻った時の取り直しを付けたか || typeof document === "undefined") return;
  戻った時の取り直しを付けたか = true;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || !currentGameId) return;
    fetchAndHydrate(currentGameId).catch(() => {});
  });
}

// 部屋を新規作成し、作成者自身もその部屋に参加する（座席はまだ選ばない/決まらない。
// 「ゲームを開始する」を押した瞬間にso7-apply-action Edge Function側で参加者全員へ
// ランダムに割り振られる）。部屋idの生成・パスワードのハッシュ化はサーバー側の
// so7_create_room（SECURITY DEFINER）が行う——クライアントの入力をそのまま主キーとして
// 信頼しないため、また平文パスワードをテーブルへ直接書かせないため。戻り値はroom id
// （URLの?room=に使う）。
export async function createRoom(name, password, ranked = false) {
  return withLog("部屋の作成", async () => {
    const user = await getCurrentUser();
    if (!user) throw new Error(t("on.err.signIn"));
    const { data: gameId, error } = await client.rpc("so7_create_room", {
      room_name: name || null,
      room_password: password || null,
      p_ranked: !!ranked, // 合言葉フレンドランク戦（結果がレートに反映される私的な部屋）
    });
    if (error) throw error;
    // ユーザー報告2026-09-05「ランク戦にチェックしていないのに、もう一方のアカウントの
    // 一覧に出ない」。双方が不具合報告を送った時に突き合わせられるよう、作った部屋の素性を
    // 残す（is_ranked が付いていないか・パスワード付きか・いつ作ったか）。
    logAction("diag-room-created", {
      gameId,
      ranked: !!ranked,
      hasPassword: !!(password && password.length),
      name: name || null,
      userId: user.id,
    });
    await joinRoom(gameId, password);
    // **座席ができたかどうか**まで確かめて残す。サーバー側の掃除は「開いている部屋のうち
    // 座席が1つも無いもの」を即座に消すため（so7_cleanup_stale_rooms）、参加に失敗して
    // 座席ができていないと、相手が一覧を開いた瞬間にその部屋が消える＝「作ったのに出ない」に
    // なる。ここで seats:0 が残っていれば、原因を推測せずに特定できる。
    try {
      const { count, error: seatErr } = await client
        .from("so7_game_seats")
        .select("user_id", { count: "exact", head: true })
        .eq("game_id", gameId);
      logAction("diag-room-seat-check", { gameId, seats: count ?? null, error: seatErr?.message ?? null });
    } catch (err) {
      logAction("diag-room-seat-check", { gameId, seats: null, error: String(err?.message ?? err) });
    }
    return gameId;
  });
}

// 部屋がランク戦（is_ranked）かどうかを返す。合言葉フレンドランク戦の待機画面で、
// バナー表示・2人固定・タイマー/自動処理強制の分岐に使う。so7_gamesはusing(true)で
// 読めるので専用RPCは不要。取得失敗時はfalse（安全側＝通常部屋扱い）。
export async function getRoomIsRanked(gameId) {
  if (!client || !gameId) return false;
  const { data, error } = await client.from("so7_games").select("is_ranked").eq("id", gameId).maybeSingle();
  if (error || !data) return false;
  return !!data.is_ranked;
}

// 部屋に参加する（座席は選ばない。1ユーザーにつき1部屋1行、既に参加済みならUNIQUE制約
// 違反になる）。パスワード照合と座席行の作成をサーバー側のso7_join_room
// （SECURITY DEFINER）に一本化してある——クライアント側だけでパスワードを確認してから
// so7_game_seatsへ直接insertする方式だと、devtools/curlから直接REST APIを叩けば
// パスワードを一切入力せずに参加できてしまう（so7_game_seats_insertポリシー自体は
// user_id=auth.uid()のみのチェックで、パスワードの有無を関知できないため）。
// 永続プロフィール（so7_user_profiles）からの初期値反映もso7_join_room側で行う。
// 【2026-09-21・ユーザー要望】座席は最大4つしか無い。5人目が入ると、その人は対局が始まっても
// 座席がもらえず、何もできないまま盤面を見ることになる（不具合報告#355の原因）。入る前に人数を
// 数えて、満席なら入室自体を断る（呼び出し側はこの印を見て「観戦しますか？」と聞く）。
export const MAX_SEATS = 4;
export const ROOM_FULL_ERROR = "room_full";
async function getOpenRoomMemberCount(gameId) {
  // so7_games_list は「まだ始まっていない部屋」の公開一覧（パスワードの有無と人数だけ）。
  // 数えられなかった時（通信失敗など）は null を返し、入室を止めない（善処の原則）。
  try {
    const { data, error } = await client.from("so7_games_list").select("member_count").eq("id", gameId).maybeSingle();
    const count = typeof data?.member_count === "number" ? data.member_count : null;
    // 数えられたか／いくつだったかを残す（満席なのに入れてしまった等、後から追えるように）。
    logAction("diag-room-full-check", { gameId, count, error: error?.message ?? null });
    if (error) return null;
    return count;
  } catch (err) {
    logAction("diag-room-full-check", { gameId, count: null, error: String(err?.message ?? err).slice(0, 80) });
    return null;
  }
}

// 🔴🔴【#966・続き998】**自分の席が既に在る時は数えない。**
//
//   報告「ランクマッチで対戦開始まで押せるけど、対局に失敗する」。正体はこの満席の守りで、
//   **4人のランク戦でだけ**起きていた。経緯:
//     ・2026-09-21（#355）ここに満席の守りを足した。当時 `so7_games_list` は
//       `and not g.is_ranked` でランクの部屋を**一覧から外していた**ので、
//       ランクでは行が見つからず（count が null）＝**この守りは当たらなかった。**
//     ・2026-11-16（続き739・#682）合言葉フレンドランク戦の入口を一覧へ移すため、
//       その `not is_ranked` を**外した**。⇒ ランクの部屋も一覧に出るようになり、
//       **この守りが黙ってランク戦にも効き始めた。**
//   ランクの席は `so7_ranked_create_game` が**対局を作る時に全員ぶん先に作る**ので、
//   4人のランク戦では自分が入る前から `member_count` が **4**。
//   ⇒ 4 >= MAX_SEATS(4) で `room_full` を投げ、`enterRankedGame` の catch が
//     「対局への入場に失敗しました」を出して終わる（報告の文面そのまま）。
//   🔴 しかも `startGame`（BOOTSTRAP）は `joinRoom` の**後**なので、**誰も入れない
//     ＝誰も開始しない＝部屋は status='open' のまま**で、何度やっても同じ所で落ちる。
//
//   ⇒ **自分の席が既に在ると分かっている呼び方では数えない**（`seatAlreadyMine`）。
//   ⚠ **一覧や部屋コードから入る道の守りは1行も変えない**——#355（5人目が席を
//     もらえないまま盤面を見る）はそのまま防ぐ。
//   ⚠ **「ランクの部屋なら数えない」にしてはいけない。** 合言葉フレンドランク戦は
//     **一覧から人が入ってくる部屋**なので、そこで数えるのをやめると #355 が戻る。
//     見分ける鍵は「ランクかどうか」ではなく「**自分の席が既に在るか**」。
export async function joinRoom(gameId, passwordAttempt, options) {
  return withLog("部屋に参加", async () => {
    const user = await getCurrentUser();
    if (!user) throw new Error(t("on.err.signIn"));

    if (!options?.seatAlreadyMine) {
      const memberCount = await getOpenRoomMemberCount(gameId);
      if (memberCount !== null && memberCount >= MAX_SEATS) {
        const full = new Error(t("on.err.roomFull", { n: MAX_SEATS }));
        full.code = ROOM_FULL_ERROR;
        throw full;
      }
    }

    const { error } = await client.rpc("so7_join_room", {
      p_game_id: gameId,
      p_password_attempt: passwordAttempt ?? null,
    });
    if (error) {
      if (String(error.message ?? "").includes("duplicate key")) {
        throw new Error(t("on.err.alreadyInRoom"));
      }
      if (String(error.message ?? "").includes("invalid_password")) {
        throw new Error(t("on.err.wrongPassword"));
      }
      // 🔴【続き1016】ランダムのランク戦の部屋（マッチングが作った部屋）には、席を与えられた
      // 人以外は入れない（サーバー側の守り）。ふだんは一覧にも出ないので見えないはずだが、
      // 部屋のidを直に叩いた時にそのまま 'ranked_match_room' と出ないようにしておく。
      if (String(error.message ?? "").includes("ranked_match_room")) {
        throw new Error(t("on.err.rankedMatchRoom"));
      }
      throw error;
    }
    currentGameId = gameId;
    currentSeat = null; // ゲーム開始時にランダムに割り当てられる
    spectating = false;
    subscribeToGame(gameId, { announceJoin: true });
    startHeartbeat(gameId, user.id);
  });
}

// 観戦を開始する（ユーザー要望）。座席は取らない（so7_join_roomは呼ばない＝参加者にならない）。
// 状態のbroadcast購読と、観戦用ビュー（公開＝マスク済み / all＝全公開）の読み取りだけを行う
// 読み取り専用モード。ハートビートも送らない（座席行が無いため）。操作系は isSpectatingGame() で
// 全てブロックする（万一送信できてもEdge Function側が非座席者のアクションを弾く安全網もある）。
export async function spectateGame(gameId, mode = "public") {
  return withLog("観戦", async () => {
    const user = await getCurrentUser();
    if (!user) throw new Error(t("on.err.signIn"));
    // 🔴【2026-12-06・続き1016】ユーザー判断「ランク戦は観戦不可にしよう！」。
    // 本当の守りは SQL 側（supabase_setup_spectate.sql の観戦ビューが is_ranked を外す）で、
    // あちらが在れば対局IDを知っていても1行も読めない。ここで断るのは「空っぽの盤面に
    // 入ってしまう」のを防ぐため＝理由を出して入らせない（守りを2枚にしているのではなく、
    // 見え方のため）。取得に失敗した時は false が返るので通常部屋として扱う（＝観戦できる）が、
    // その場合もビューの側が空を返すので、ランク戦の隠し情報が漏れることはない。
    if (await getRoomIsRanked(gameId)) throw new Error(t("on.err.rankedNoSpectate"));
    currentGameId = gameId;
    currentSeat = null;
    spectating = true;
    spectateMode = mode === "all" ? "all" : "public";
    spectateViewSeat = null;
    subscribeToGame(gameId, { announceJoin: false });
    await fetchAndHydrate(gameId);
  });
}

// 開いている（まだ始まっていない）部屋の一覧。so7_games_listビューはパスワードの
// ハッシュ自体を一切含まず、has_password（真偽値）だけを返す。一覧を取る前に必ず
// so7_cleanup_stale_roomsを呼び、ブラウザを閉じて放置された部屋を掃除してから
// 取得する（定期実行cronジョブ等を使わない、「次に誰かが一覧を見た時に掃除される」方式）。
let lastCleanupError = null;
export async function listOpenRooms() {
  try {
    // supabase-jsの.rpc()は失敗時に例外をthrowするのではなく{error}を返すため、
    // 分割代入で明示的に受け取って確認する必要がある（awaitしただけでは失敗に
    // 気づけない）。
    const { error: cleanupErr } = await client.rpc("so7_cleanup_stale_rooms");
    if (cleanupErr) {
      lastCleanupError = cleanupErr.message ?? String(cleanupErr);
      console.error("so7_cleanup_stale_rooms failed", cleanupErr);
    } else {
      lastCleanupError = null;
    }
  } catch (err) {
    lastCleanupError = String(err?.message ?? err);
    console.error("so7_cleanup_stale_rooms failed", err);
  }
  const { data, error } = await client.from("so7_games_list").select("*").order("created_at", { ascending: false });
  if (error) {
    logAction("diag-room-list", { error: error.message, signedIn: !!cachedUser });
    throw error;
  }
  const rooms = data ?? [];
  // 見る側の記録。0件だった時に「そもそも取得できていないのか／本当に0件なのか」を
  // 推測せずに判定できるようにする（ユーザー報告2026-09-05）。
  logAction("diag-room-list", {
    count: rooms.length,
    ids: rooms.slice(0, 10).map((r) => r.id),
    signedIn: !!cachedUser,
    userId: cachedUser?.id ?? null,
    cleanupError: lastCleanupError,
  });
  return rooms;
}

// 🔴【#975・続き1010】ホームの「フレンドリーマッチ」の札に出す「いま募集中の部屋の数」。
//   listOpenRooms と**同じ道**（掃除してから数える）を通る。🔴 **掃除が肝**——so7_games_list は
//   `status = 'open'` だけで**時間を見ない**ので、掃除をしないと**閉じて放置された部屋が
//   いつまでも数に入る**（＝誰も居ないのに「募集中」と出る嘘になる）。掃除は last_seen が
//   90秒 途切れた席を落とすので、**掃除の後に残っている部屋は「いま誰かが居る部屋」**。
//   ⚠ ランクの部屋は数えない（続き739 で一覧から外す条件が消えたので、ビューには混ざっている）。
//   ⚠ ビューの読み取りは authenticated にだけ grant されているので、未ログインでは 0 を返す。
//   ⚠ **自分が入っている部屋は除けない**（ビューに席の持ち主が無い）。アプリを畳んで
//     ホームへ戻った直後の90秒だけ、自分の部屋が1つ数に入り得る。
//   ⚠ listOpenRooms は呼ばない——あれは毎回 diag-room-list を**記録に書く**ので、
//     30秒ごとのポーリングで行動ログが埋まる。
export async function fetchOpenRoomCount() {
  if (!client || !cachedUser) return 0;
  try {
    await client.rpc("so7_cleanup_stale_rooms");
  } catch (err) {
    /* 掃除できなくても数えるだけ（古い部屋が混じり得る） */
  }
  const { data, error } = await client.from("so7_games_list").select("id,is_ranked");
  if (error) return 0;
  return (data ?? []).filter((r) => !r.is_ranked).length;
}
// 観戦できる（進行中の）対局の一覧（supabase_setup_spectate.sqlのso7_games_spectate_list）。
export async function listSpectatableGames() {
  if (!client) return [];
  const { data, error } = await client.from("so7_games_spectate_list").select("*").order("created_at", { ascending: false });
  if (error) {
    console.error("listSpectatableGames failed", error);
    return [];
  }
  return data ?? [];
}

// 🔴【続き756】**自分が入っている進行中の対局の一覧。**
//
//   なぜ要るか: 持ち時間は既定オフなので、オンラインの対局は**待っていても消えない**。
//   ところが「どの対局に居たか」はこのファイルの currentGameId（ただの変数）にしか無く、
//   **アプリを閉じる／読み込み直すと消える**。so7_games_list は status = 'open' だけを
//   返すので一覧にも出ず、観戦の一覧は「見る」用（席は取らない）。
//   ⇒ **自分の対局へ戻る道が1つも無かった。** 非同期対戦を名乗るなら、ここが先。
//
// ⚠ 新しい表も SQL も要らない——so7_game_seats と so7_games はどちらも
//   「秘密情報を含まない」ので authenticated が直接 select できる（supabase_setup_so7.sql）。
// ⚠ 2回に分けて引く（join を1本の select で書くと、埋め込みの関係名に依存して壊れやすい）。
export async function listMyActiveGames() {
  if (!client) return [];
  try {
    const user = await getCurrentUser();
    if (!user) return [];
    const { data: seats, error: seatErr } = await client
      .from("so7_game_seats")
      .select("game_id, seat")
      .eq("user_id", user.id);
    if (seatErr) {
      console.error("listMyActiveGames (seats) failed", seatErr);
      return [];
    }
    const ids = [...new Set((seats ?? []).map((r) => r.game_id).filter(Boolean))];
    if (ids.length === 0) return [];
    const { data: games, error: gameErr } = await client
      .from("so7_games")
      // 🔴 turn_player も引く。so7_games は1行にこれを持っているので、
      //   「あなたの番か」の判定は**列を1つ読むだけ**（盤面を読み込む必要が無い）。
      .select("id, status, created_at, is_ranked, turn_player, turn_number")
      .in("id", ids)
      .eq("status", "playing")
      .order("created_at", { ascending: false });
    if (gameErr) {
      console.error("listMyActiveGames (games) failed", gameErr);
      return [];
    }
    const 自分の席 = new Map((seats ?? []).map((r) => [r.game_id, r.seat]));
    // 相手の名前も添える（「誰との対局か」が分からないと、どれに戻るか選べない）。
    const { data: 全席 } = await client
      .from("so7_game_seats")
      .select("game_id, seat, display_name, user_id")
      .in("game_id", ids);
    const 顔ぶれ = new Map();
    for (const r of 全席 ?? []) {
      if (!顔ぶれ.has(r.game_id)) 顔ぶれ.set(r.game_id, []);
      if (r.user_id !== user.id) 顔ぶれ.get(r.game_id).push(r.display_name || "？");
    }
    return (games ?? []).map((g) => {
      const 席 = 自分の席.get(g.id) ?? null;
      return {
        gameId: g.id,
        seat: 席,
        createdAt: g.created_at,
        isRanked: !!g.is_ranked,
        opponents: 顔ぶれ.get(g.id) ?? [],
        turnPlayer: g.turn_player ?? null,
        turnNumber: g.turn_number ?? null,
        // ⚠ 席がまだ無い（開始直前）時は「あなたの番」とは言わない。
        myTurn: !!席 && !!g.turn_player && g.turn_player === 席,
      };
    });
  } catch (err) {
    console.error("listMyActiveGames failed", err);
    return [];
  }
}

// 🔴【続き756】**自分の対局へ戻る。**
//   joinRoom は使えない——あれは so7_join_room を呼ぶので、**席が既に在ると
//   「duplicate key」で弾かれる**（「すでにこの部屋に参加しています」）。
//   席はもう在るのだから、やるのは「購読・ハートビート・状態の取り込み」だけ。
// ⚠ 自分の席は**サーバーから読む**（開始時に割り当てられた値が正。端末は覚えていない）。
// ⚠ 観戦ではないので spectating は false に戻す（観戦から戻る場合に効く）。
export async function rejoinMyGame(gameId) {
  return withLog("対局に戻る", async () => {
    const user = await getCurrentUser();
    if (!user) throw new Error(t("on.err.signIn"));
    const { data: seat, error } = await client
      .from("so7_game_seats")
      .select("seat")
      .eq("game_id", gameId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) throw error;
    if (!seat) throw new Error(t("on.err.notInThisGame"));
    currentGameId = gameId;
    currentSeat = seat.seat ?? null;
    spectating = false;
    subscribeToGame(gameId, { announceJoin: false });
    startHeartbeat(gameId, user.id);
    await fetchAndHydrate(gameId);
    return { gameId, seat: currentSeat };
  });
}

// 🔴【続き756】**手番が次の人に回ったことを、その人の端末へ届ける。**
//
//   なぜ要るか: 持ち時間は既定オフ＝対局は待っていても消えないのに、**手番が来たことを
//   知る手段が無かった**（自分で開いて確かめるしかない）。プッシュの土台は続き198 から
//   在ったのに、送っていたのは「ランク戦のレディチェック」と「管理者のお知らせ」だけで、
//   **手番については1か所も呼んでいなかった**（続き733 で踏んだ「口は作ったが誰も呼んで
//   いない」と同じ形）。
//
// 🔴 送るのは**手番を終えた本人の端末だけ**（この関数は NEXT_TURN が通った直後にしか
//   呼ばれない）。全員が送ると同じ通知が人数ぶん飛ぶ。
// ⚠ 手番の人は**サーバーから読む**（端末の state は先に進んでいることがある）。
// ⚠ 失敗しても対局は止めない（投げっぱなし・例外は握りつぶす）。
// ⚠ CPU・観戦・1人用では呼ばれない（オンラインの transport を通らない）。
async function 手番が回ったことを知らせる(gameId) {
  try {
    if (!client || !gameId) return;
    const { data: g } = await client
      .from("so7_games")
      .select("turn_player, turn_number, status")
      .eq("id", gameId)
      .maybeSingle();
    if (!g || g.status !== "playing" || !g.turn_player) return;
    // 自分に回ってきた（＝まだ自分の番）なら誰にも送らない。
    if (g.turn_player === currentSeat) return;
    const { data: seat } = await client
      .from("so7_game_seats")
      .select("user_id")
      .eq("game_id", gameId)
      .eq("seat", g.turn_player)
      .maybeSingle();
    if (!seat?.user_id) return;
    // 🔴 **送る前に「誰へ送ろうとしたか」を残す。** 送信が失敗した時に
    //   「誰へのつもりだったか」が消えると、報告を読んでも原因に辿り着けない
    //   （#729・続き739 で同じ形を踏んだ）。成否は下の diag-turn-push-failed で分かる。
    logAction("diag-turn-push", { gameId, to: g.turn_player, turn: g.turn_number ?? null });
    await sendPushToUsers([seat.user_id], {
      title: t("push.yourTurn.title"),
      body: t("push.yourTurn.body"),
      url: "./",
      // 🔴 対局ごとに1つの tag にまとめる。同じ対局で何度も手番が回っても、
      //   端末の通知は積み上がらず**最後の1つに置き換わる**（SW 側が tag でまとめる）。
      tag: "so7-your-turn-" + gameId,
    });
  } catch (err) {
    // 知らせられなくても対局は進む。原因だけ残す。
    try { logAction("diag-turn-push-failed", { reason: String(err?.message || err).slice(0, 120) }); } catch (e) {}
  }
}

// ユーザー要望「オンライン対戦の部屋モーダルで、リアルタイムで作成された部屋が表示
// されるようにしたい」（続き65）。今までは開いた瞬間の1回きりの取得＋手動「🔄 更新」
// ボタンしか無かった。onRosterChange（特定の部屋に入室済みのメンバー変更を、その部屋の
// broadcastチャンネル経由で伝える仕組み）とは違い、こちらは「まだどの部屋にも
// 入っていない状態で、新しい部屋が作られたこと」自体を検知する必要があるため、
// 特定の部屋のbroadcastチャンネルではなくso7_gamesテーブル全体のPostgres Changes
// （supabase_setup_so7.sqlで既にsupabase_realtime publicationに追加済み、
// so7_gamesが対局中のトークン同期のstate_changed broadcastでも使われているのと
// 同じテーブル）を購読する。INSERT/UPDATE/DELETEいずれでも一覧が変わりうるため
// event:"*"で受け、呼び出し元（online-ui.js）が一覧を再取得する。
export function subscribeToOpenRoomsChanges(onChange) {
  if (!client) return () => {};
  const channel = client
    .channel(`open-rooms-${Date.now()}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "so7_games" }, onChange)
    .subscribe();
  return () => {
    client.removeChannel(channel);
  };
}

// 自分がまだ座席を持ったままの、対局中（status<>'open'）の部屋一覧。誤って「この部屋を
// 離れる」を押した・ブラウザを閉じて放置した等で今画面には出ていないが、so7_leave_room側の
// 変更によりサーバー上には座席がまだ残っている対局を、部屋一覧画面から見つけて再開できる
// ようにするためのもの。so7_game_seats/so7_gamesとも既存のRLS（using(true)）でそのまま
// 読めるため、専用のSECURITY DEFINER関数は不要。
export async function getMyActiveGames() {
  const user = await getCurrentUser();
  if (!user) return [];
  const { data, error } = await client
    .from("so7_game_seats")
    .select("game_id, so7_games(name, status)")
    .eq("user_id", user.id);
  if (error) throw error;
  return (data ?? [])
    .filter((row) => row.so7_games && row.so7_games.status !== "open")
    .map((row) => ({ id: row.game_id, name: row.so7_games.name || t("on.label.roomDefault") }));
}

// 「途中退出した部屋」一覧から、今いない別の部屋の座席をワンクリックで抜けるための関数
// （放棄部屋が一覧に残り続ける件への対応）。leaveGame()は「今いる部屋」を離れる用でローカル状態も
// 片付けるが、こちらは今の画面とは無関係な別の部屋の座席をサーバー側で消すだけ。so7_leave_roomは
// 呼び出しユーザー(auth.uid())の座席を消し、全員抜けたら部屋自体も片付ける（SECURITY DEFINER）。
// 「途中退出した部屋」一覧の「抜ける」は“完全に放棄する”意図なので force=true で座席を
// 強制削除する（対局中でも消す）。これをしないと so7_leave_room が対局中の座席を残すため
// 「抜けるボタンを押しても進行中の対局リストから消えない」不具合になる（ユーザー報告2026-08-17）。
export async function leaveGameById(gameId, force = true) {
  if (!client || !gameId) return;
  const { error } = await client.rpc("so7_leave_room", { p_game_id: gameId, p_force: force });
  if (error) throw error;
}

// 部屋名（ゲーム開始後も含め、部屋にいる間ずっと表示するため）。so7_games_listは
// status='openの部屋しか含まないため、開始後の部屋にも使えるようso7_gamesから直接取る
// （name列自体は秘匿の必要が無い、既存のso7_games_select using(true)のまま読める）。
export async function getRoomName(gameId) {
  const { data, error } = await client.from("so7_games").select("name").eq("id", gameId).maybeSingle();
  if (error) throw error;
  return data?.name || t("on.label.roomDefault");
}

// 今この部屋に参加している人数（座席未定でもカウントする）。
// 「ゲームを開始する」ボタンを2人以上揃ってから出す判定に使う。
export async function getMemberCount(gameId) {
  const { count, error } = await client
    .from("so7_game_seats")
    .select("*", { count: "exact", head: true })
    .eq("game_id", gameId);
  if (error) throw error;
  return count ?? 0;
}

// ロビー（対局前）用: 「部屋主」＝最初に入室した人（created_by等の専用列は無く、
// createRoomが即入室するため joined_at 最古が部屋主）と、自分が部屋主か、現在の人数を返す。
export async function getRoomHostInfo() {
  if (!client || !currentGameId) return { amIHost: false, hostName: null, count: 0 };
  const { data, error } = await client
    .from("so7_game_seats")
    .select("user_id, display_name, joined_at")
    .eq("game_id", currentGameId)
    .order("joined_at", { ascending: true });
  if (error || !data || data.length === 0) return { amIHost: false, hostName: null, count: 0 };
  const host = data[0];
  const user = await getCurrentUser();
  return {
    amIHost: !!user && host.user_id === user.id,
    hostName: host.display_name || t("on.label.host"),
    count: data.length,
  };
}

// 任意の部屋の「部屋主」user_id（＝最初に入室した席）を返す。so7_game_seats は
// using(true) で読めるため、currentGameId 以外の部屋についても引ける。スモークの
// ワンタッチ・オンライン監視で「2つのブラウザが同じアカウントか」を判定するのに使う
// （同一アカウントだと (game_id,user_id) 主キーの都合で1部屋に2席入れず、永遠に2人に
// ならないため、早めに検知して案内する）。
export async function getRoomOwnerId(gameId) {
  if (!client || !gameId) return null;
  const { data, error } = await client
    .from("so7_game_seats")
    .select("user_id, joined_at")
    .eq("game_id", gameId)
    .order("joined_at", { ascending: true })
    .limit(1);
  if (error || !data || data.length === 0) return null;
  return data[0].user_id ?? null;
}

// ── フレンドリーマッチの山札選び（続き742 でサーバー側・続き743 で画面） ──────────
//
// 🔴 **マイ山札は端末の中（localStorage）にしか無い。** だから「部屋主が他の人のマイ山札から
//   選ぶ」には、**その人が自分で部屋に出す**しかない（＝預ける表は作らない。詳しくは
//   docs/dev-log.md の続き742）。ここはその口の薄い包み。
//
// ⚠ レシピの形が2つある。端末の中は **{cardId: 枚数}**、サーバーは **[{id, count}]**。
//   取り違えると黙って空の山札になるので、**変換はこの2つの関数の中だけ**に置く。
function レシピを配列へ(recipe) {
  const out = [];
  for (const [id, raw] of Object.entries(recipe || {})) {
    const n = Math.floor(Number(raw) || 0);
    if (typeof id === "string" && id && n > 0) out.push({ id, count: Math.min(n, 7) });
  }
  return out;
}
export function レシピを連想へ(arr) {
  const out = {};
  for (const r of Array.isArray(arr) ? arr : []) {
    const n = Math.floor(Number(r?.count) || 0);
    if (r?.id && n > 0) out[String(r.id)] = n;
  }
  return out;
}

async function 山札選びRPC(名, 引数) {
  if (!client) throw new Error("not_connected");
  if (!cachedUser) throw new Error("not_authenticated");
  const { data, error } = await client.rpc(名, 引数 || {});
  if (error) {
    console.error(名 + " failed (未実行のsupabase_setup_so7.sql追加分がある可能性)", error);
    throw error;
  }
  return data;
}

// 自分のマイ山札を1つ、この部屋に出す。recipe は端末の形（{cardId: 枚数}）。
// 🔴【続き836】skin＝箱の蓋にするカードの id。**これを送らないと他の人の画面では
//   名前だけの無地の箱になる**（続き835 はスキンが端末にしか無かった）。
export async function offerMyStackToRoom(gameId, stackKey, name, cardSet, recipe, skin = "") {
  const 引数 = {
    p_game_id: gameId,
    p_stack_key: String(stackKey),
    p_name: String(name || "").slice(0, 24),
    p_card_set: String(cardSet || "remake"),
    p_recipe: レシピを配列へ(recipe),
  };
  try {
    return await 山札選びRPC("so7_offer_my_stack", { ...引数, p_skin: String(skin || "") });
  } catch (err) {
    // 🔴 続き836 のSQLをまだ流していないサーバーでは、**その引数の関数が無い**（PGRST202）。
    //   箱の絵のために「山札を出せない」になっては本末転倒なので、絵抜きでもう一度送る。
    if (err?.code !== "PGRST202") throw err;
    return 山札選びRPC("so7_offer_my_stack", 引数);
  }
}
// 引っ込める（stackKey を省くと自分のぶん全部）。
export async function withdrawMyStackFromRoom(gameId, stackKey = null) {
  return 山札選びRPC("so7_withdraw_my_stack", { p_game_id: gameId, p_stack_key: stackKey });
}
// ラインナップ＋今の選択＋自分が部屋主か。**部屋に居る全員が読める**（それがこの設計の肝）。
// ⚠ まだSQLを流していないサーバーでは例外になるので、画面側は必ず try で受けること。
export async function listStackOffers(gameId) {
  const d = await 山札選びRPC("so7_list_stack_offers", { p_game_id: gameId });
  return {
    // ⚠ offers の各行は {userId, stackKey, name, cardSet, recipe, skin, ownerName, mine}。
    //   skin は続き836 より前に出された行では無い（＝無地の箱）。
    offers: Array.isArray(d?.offers) ? d.offers : [],
    choice: d?.choice ?? null,
    hostId: d?.hostId ?? null,
    iamHost: !!d?.iamHost,
  };
}
// 部屋主だけ。choice は {mode:"official",cardSet} / {mode:"stack",userId,stackKey} / {mode:"random"}。
export async function setRoomDeckChoice(gameId, choice) {
  return 山札選びRPC("so7_set_deck_choice", { p_game_id: gameId, p_choice: choice });
}
// 🔴 ランダムを**サーバーが1回だけ**引く。部屋主以外が呼んでも引かれない（pending が返る）。
export async function resolveRoomDeckChoice(gameId, officialSets) {
  return 山札選びRPC("so7_resolve_deck_choice", {
    p_game_id: gameId,
    p_official_sets: Array.isArray(officialSets) && officialSets.length ? officialSets : ["remake"],
  });
}

export function getCurrentGameId() {
  return currentGameId;
}

export function getMySeat() {
  return currentSeat;
}

// main.js等の描画側が「自分の手札・自分専用ステータス」をどの座席として扱うかに使う。
// ローカルモードでは常に"A"（これまでの「1人で全座席を動かす」前提を完全に維持する）。
// オンラインモードでは実際に割り当てられた座席を返す（ゲーム開始前や割り当て未反映の間は
// フォールバックとして"A"）。getMySeat()はオンラインでない時・座席未割り当ての間はnullを
// 返す「部屋UI用の正直な値」として役割を分けている（部屋パネルの「今の座席」表示に使う）。
export function getSelfSeat() {
  // 検証用の一時的な抜け道: ?debugSeat=B のようにURLへ付けると、ローカルモードのままでも
  // B/C/Dの視点（盤面のビューア視点回転）を確認できる。本番の座席割り当てには一切影響しない
  // （callAction等はcurrentSeatを直接参照するため、このデバッグ値の影響を受けない）。
  const debugSeat = new URLSearchParams(window.location.search).get("debugSeat");
  if (debugSeat && SEAT_ORDER.includes(debugSeat)) return debugSeat;
  // 観戦中は座席を持たないが、盤面をどのプレイヤー視点で描くか（手前に置く座席）として
  // spectateViewSeat（参加者の1人。fetchAndHydrateで確定）を使う。操作は全てブロックされる。
  if (spectating) return spectateViewSeat || "A";
  return isOnlineMode() ? currentSeat || "A" : "A";
}

// 「この部屋を離れる」ボタンから呼ぶ。ローカルの後始末を先に済ませてからサーバー側の
// 座席削除を行う（so7_leave_room、SECURITY DEFINER。全員抜けた部屋が一覧に残り続ける
// バグへの対応）——サーバー側呼び出しが失敗しても、アプリ自体の利用は継続できるように
// するため。失敗して座席が残っても、いずれso7_cleanup_stale_roomsが回収する。
export async function leaveGame() {
  // 🔴【続き1014】**終わらないまま出た対局のカルテは、ここでしか拾えない。**
  //   「止まって遊べなかった」対局は勝敗が確定しないので victory.js の道を一度も通らない。
  //   報告してくれない人の不具合は、たいていこの形で終わっている＝いちばん値打ちがある。
  //   ⚠ 下で currentGameId を消す**前**に呼ぶ（消した後だとどの対局か分からなくなる）。
  //   ⚠ 勝敗が確定していれば既に送ってあるので、ここでは何も飛ばない（1回だけの掛け金）。
  try {
    対局から出た();
  } catch (err) {
    /* カルテのために退室を止めない */
  }
  const gameIdToLeave = currentGameId;
  const channelToClose = broadcastChannel;
  stopHeartbeat();
  stopGameResync();
  const wasSpectating = spectating;
  currentGameId = null;
  currentSeat = null;
  spectating = false;
  spectateViewSeat = null;
  broadcastChannel = null;
  // ハマりどころ: rosterをここでリセットしないと、退室後も直前にいた部屋の
  // メンバー情報（getSyncedIdentity）が残ったままになる。「この部屋を離れる」を
  // 押した後パネルが閉じずに部屋一覧へ戻る（online-ui.js）ようになったことで、
  // isOnlinePanelOpen()がtrueのまま盤面のB/C/D表示判定が続くため、この古い
  // ロスターのせいで既にいない部屋のダミーアバターが残り続けてしまう。
  roster = {};
  clearRankedPreMatchRank(); // 昇格演出用の対局開始時ランクは、次のランク対局で取り直す
  lockCardSetForGame(null); // 0th拡張のテストモード: 対局ごとの固定を解いて端末の設定へ戻す
  setOnlineMode(false);
  // 🔴【#921・続き947】部屋を出たら通信の知らせも畳む。残すと、オンラインを離れた後の
  //   ホーム画面に「通信が不安定です」が出たままになる（出す条件が無くなっても消えない）。
  clearConnectionNotice();
  // 退室したらローカルのゲーム状態も初期化する。これをしないと turnPlayer 等が「対局中」の
  // まま残り、ホーム/タイトルに戻った後の再描画で、ゲーム開始に紐づくオーバーレイ（チュートリアル
  // 自動開始・不具合報告のお願い）が誤って再発火することがある（実際に確認済み）。resetGame は
  // ローカル専用アクション（サーバーへは送られない）なので、退室後のこの時点で呼んで安全。
  resetGame();
  notifyListeners();

  // 観戦者は座席を持たないので、サーバー側の座席削除（so7_leave_room）は呼ばない
  // （チャンネルだけ閉じる）。
  if (gameIdToLeave && !wasSpectating) {
    try {
      const { error } = await client.rpc("so7_leave_room", { p_game_id: gameIdToLeave });
      if (error) console.error("so7_leave_room failed", error);
      else if (channelToClose) {
        // 入室時（joinRoomのannounceJoin）と対称。待機中に自分が抜けたことを、
        // 座席削除が終わった直後・チャンネルを閉じる直前に他メンバーへ伝える
        // （ユーザー要望の「リアルタイムで着席」の裏返しとして、退室時も待機中の
        // 並びがすぐ詰め直されるようにする）。
        channelToClose.send({ type: "broadcast", event: "identity_changed", payload: {} });
      }
    } catch (err) {
      console.error("so7_leave_room failed", err);
    }
  }
  if (channelToClose) client?.removeChannel(channelToClose);
}

// --- アクション送信（so7-apply-action Edge Function） -------------------------------

async function callAction(action) {
  return withLog(`アクション送信(${action.type})`, async () => {
    // 観戦者は読み取り専用。万一UIのブロックをすり抜けても、ここでアクション送信を止める
    // （サーバー側も非座席者のアクションを弾くが、二重の安全網）。
    if (spectating) return null;
    if (!currentGameId) throw new Error(t("on.err.notInRoom"));
    // 「誰が・何をした結果か」を、この後届くブロードキャストのこだま/直後の
    // fetchAndHydrate()より前に記録しておく（turn-timer.jsのonStateChangeがオンライン中に
    // 「本当に優先権保持者本人の操作か」を判定するのに使う。last-action-info.js参照）。
    setLastActionInfo({ actorSeat: getSelfSeat(), actionType: action.type });
    // #122: ユーザー報告「相手ターンなのに優先権が自分にある」の直接原因はログの
    // `NEXT_TURN` の `Failed to send a request to the Edge Function`（＝リクエスト送信自体が
    // 失敗＝サーバーに届いておらず未処理）。この「送信失敗（FunctionsFetchError）」は一過性の
    // ネットワーク事象で、サーバーは何も適用していないため**リトライが安全**（二重適用にならない）。
    // 一方、非2xx（FunctionsHttpError）や data.ok=false（version_conflict 等）は決定的な失敗
    // なので即throw（リトライしても同じ結果＝サーバーに届いた上でのアプリケーションエラー）。
    const MAX_ATTEMPTS = 4;
    let lastErr = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const { data, error } = await client.functions.invoke(EDGE_FUNCTION_NAME, {
        body: { game_id: currentGameId, action },
      });
      if (!error) {
        if (!data?.ok) throw new Error(data?.error ?? t("on.err.actionFailed"));
        return data;
      }
      lastErr = error;
      // 非2xx（FunctionsHttpError）の本文を1回だけ読む（version_conflictの判定にも、
      // 決定的失敗のログにも使う。Response.text()は1回しか読めないためここで読んで使い回す）。
      let body = "";
      try {
        const ctx = error?.context;
        if (ctx && typeof ctx.text === "function") body = await ctx.text();
      } catch (_) {
        /* 本文が読めなくても判定・throwは続行 */
      }
      // 「送信できなかった」＝サーバー未処理が確実 → リトライ安全。
      const sendFailed =
        error?.name === "FunctionsFetchError" || /failed to send a request/i.test(error?.message || "");
      // 続き223（スモークのオンライン監視でMOVE_TOKENが409 version_conflict→駒2個重なり=piece-overlap
      // →詰み、の根本対応）: version_conflict は「基準versionが古くコミットが0行更新で失敗＝アクションは
      // 適用されていない」ため、最新versionを取り直して同じアクションを再送すれば安全（二重適用にならない）。
      // 特にマスチェンジ(SWAP_POSITION)の入れ替え2手目がここでドロップされると、両駒が片方のマスに
      // 残って永続的なpiece-overlapになりターンが詰まっていた。再試行で2手目が通れば入れ替えが完了する。
      const versionConflict = /version_conflict/.test(body);
      const retryable = sendFailed || versionConflict;
      if (!retryable || attempt === MAX_ATTEMPTS) {
        // 決定的失敗（or リトライ上限）。原因究明用に本文をaction-log/error.messageへ残す。
        if (body) {
          const status = error?.context?.status ?? null;
          logAction("diag-edge-error", {
            actionType: action.type,
            status,
            body: String(body).slice(0, 600),
          });
          error.message = `${error.message} / status=${status ?? "?"} body=${String(body).slice(0, 400)}`;
        }
        throw error;
      }
      // version_conflict のリトライ前は最新状態(version)を取り直す（Edge Function自身も再読込するが、
      // クライアントのローカルビューも新鮮に保つ）。競合は一過性なので短めのバックオフ。
      if (versionConflict && currentGameId) {
        try {
          await fetchAndHydrate(currentGameId);
        } catch (_) {
          /* hydrate失敗は無視して再試行（Edge Function側が正とする） */
        }
        await new Promise((r) => setTimeout(r, 120 * attempt)); // 120→240→360ms
      } else {
        await new Promise((r) => setTimeout(r, 400 * attempt)); // 送信失敗: 400→800→1200ms
      }
      // 次の試行の前に last-action-info を張り直す（成功した試行のブロードキャスト/ハイドレートで
      // 正しく行動として扱われるように）。
      setLastActionInfo({ actorSeat: getSelfSeat(), actionType: action.type });
    }
    throw lastErr;
  });
}

// マイデッキ戦: ロックフェイズで「ロックする代わりに」自分のマイデッキから1枚を手札へ
// 加える（マイデッキ.txtの3択の1つ）。サーバーが "myDeck-<seat>" の一番上を手札へ移す
// （空なら何も起きない）。送信後に自分の画面も即反映するため fetchAndHydrate する
// （submitContactProposal等と同じパターン。他プレイヤーへはサーバーのstate_changed
// Broadcastで届く）。
export async function drawFromMyDeck(seat) {
  // ローカルの本気エイドス戦（マイデッキ戦）ではサーバーを介さず直接dispatchする
  // （phase-automation.jsのボタン・main.jsのCPUが共通してこの関数を呼ぶため、ここで分岐する）。
  if (!isOnlineMode()) {
    drawFromMyDeckLocal(seat);
    return;
  }
  await callAction({ type: "DRAW_FROM_MY_DECK", seat, location: { zone: "hand", player: seat } });
  if (currentGameId) await fetchAndHydrate(currentGameId);
}

// マイデッキ戦F4: 開始時のデッキ選択フェイズ（ホストが呼ぶ）。全員へ開始をbroadcastし、
// ホスト自身もオーバーレイを出す。全員が selected_deck を書く or 60秒経過で抜ける。
const DECK_SELECT_MS = 60000;
async function runDeckSelectionPhase(gameId, timerEnabled = true) {
  // ユーザー要望2026-08-14「タイマー無しの対局では、マイデッキ選択の60秒カウントダウンも無しに」。
  // タイマー無しの時は deadline を null にして全クライアントに「カウントダウン無し（全員が選ぶまで
  // 待つ）」を伝える。ホスト側の待機は、万一誰かが延々と選ばない事故に備えて十分に長い安全上限
  // （15分）だけ設けておく（カウントダウンとしては見せない）。
  const deadline = timerEnabled ? Date.now() + DECK_SELECT_MS : null;
  broadcastDeckSelectionStart({ deadline });
  try {
    // このチャンネルは self:true（送信元にもechoされる）なので、ホストのオーバーレイは
    // onDeckSelectionStartEvents経由でも開くが、echo取りこぼしに備えてここでも確実に直接開く。
    // 二重に開かないよう、showDeckSelect側が isDeckSelectOpen() でガードしている（不具合#70）。
    deckSelectHandler?.(deadline);
  } catch (err) {
    console.error("deckSelectHandler failed", err);
  }
  await waitForAllSelectedOrDeadline(gameId, deadline ?? Date.now() + 15 * 60 * 1000);
}
async function waitForAllSelectedOrDeadline(gameId, deadline) {
  while (Date.now() < deadline) {
    try {
      const { data } = await client.from("so7_game_seats").select("user_id, selected_deck").eq("game_id", gameId);
      const rows = data ?? [];
      if (rows.length > 0 && rows.every((r) => r.selected_deck != null)) return;
    } catch (err) {
      console.error("waitForAllSelectedOrDeadline poll failed", err);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
}

// ゲーム開始（セットアップウィザードの代わり）。座席の割り当てはso7-apply-action
// Edge Function側が部屋の参加者を見てランダムに行う（クライアント側では組み立てない）。
// ユーザー要望「（戦績管理システムに）勝利しなくても対戦に参加すれば登録されるように
// してほしい」への対応。以前はvictory.js（勝利した瞬間）からgetOrCreateStatsPlayer()を
// 呼ぶ経路しか無く、対局が最後まで終わらなかった場合は誰も登録されなかった。
// startGame()（＝「ゲームを開始する」を押した本人）から、座席が決まった直後に参加者
// 全員を登録する。この時点ではこのクライアントのローカルroster（updateIdentityRoster
// 経由、state_changed Broadcastを待って初めて更新される）がまだ最新とは限らないため、
// so7_game_seatsを直接読み直して確実な座席一覧を得る。失敗してもゲーム開始自体は
// 継続できるよう、呼び出し元ではawaitしない（fire and forget）。
// アバターのセンチネル（"protagonist"＝記憶を失った青年／"entrusted"＝託された者たち）を、
// その座席の駒の色（＝配られたファーストカードの色）に対応する実際の画像パスへ解決する。
// 戦績システムは別ドメイン/パスで動くため、センチネルのままURL化すると
// "https://…/protagonist" のような実在しない画像になり反映されない（#今回のバグ。YGM/SHOの
// avatar_urlが .../protagonist になっていた）。player-identity.js の resolveAvatarValue と同義だが、
// online.js から player-identity.js を import すると循環参照になるため、ここでは getState() から
// 駒の色を直接引く（submitStatsMatchResult の従来の inline 解決を共通化・entrusted 対応も追加）。
// センチネル以外（通常のパス・Google画像URL・絵文字等）はそのまま返す。
function resolveAvatarForStats(seat, raw) {
  if (raw !== "protagonist" && raw !== "entrusted") return raw;
  let color = "gray";
  try {
    const piece = getState().tokens.find((t) => t.kind === "piece" && t.player === seat);
    if (piece && piece.color) color = piece.color;
  } catch {
    /* state未初期化などは gray にフォールバック */
  }
  if (raw === "protagonist") return `assets/avatars/protagonist-${color}-front.webp`;
  // entrusted（基本7色アバター）。色未確定(gray)は基本セットに無いので青年の灰色で代用
  // （player-identity.js の entrustedPathForSeat と同じ挙動）。
  return color === "gray" ? "assets/avatars/protagonist-gray-front.webp" : `assets/avatars/${color}-front.webp`;
}

// 【重要な設計変更 2026-09-04】以前はホスト（「ゲームを開始する」を押した人）が
// so7_game_seats を読んで**参加者全員**を戦績プレイヤーとして登録していた。ところが
// 「ゲストは登録しない」の判定に使っていた fetchGuestUserIds は so7_user_profiles を
// 読む実装で、そのテーブルのRLSは using (user_id = auth.uid()) ＝**自分の行しか読めない**。
// つまり他人のゲスト判定は常に空振りし、**ゲストが全員「プレイヤー」という名前で戦績
// システムに登録され続けていた**（2026-07-25以降で30件。ユーザー報告 2026-09-04）。
// 【対策】他人のゲスト判定をやめ、**各クライアントが自分自身だけを登録する**
// （自分が匿名ログインかどうかは cachedUser.is_anonymous で確実に分かる）。
// 対局の記録側（submitStatsMatchResult）は、他の座席については players を
// 「引くだけ（作らない）」に変えた——非ゲストは必ず自分で登録しているので引ければ実プレイヤー、
// 引けなければゲスト、と判定できる。RLS の制約を回避するための追加SQLは要らない。
export async function registerSelfAsStatsPlayer() {
  if (!client || !currentGameId || !cachedUser) return;
  if (cachedUser.is_anonymous) return; // ゲストは戦績システムに登録しない
  if (spectating) return; // 観戦者は参加者ではない
  const seat = currentSeat;
  if (!seat) return; // 座席が無い＝この対局の参加者ではない
  try {
    const identity = getSyncedIdentity(seat);
    // センチネル("protagonist"/"entrusted")は駒の色に応じた実画像へ解決してから絶対URL化する
    // （そのままURL化すると .../protagonist という実在しない画像になる。続き300の教訓）。
    const resolved = resolveAvatarForStats(seat, identity?.avatar ?? null);
    const avatarUrl = resolved ? new URL(resolved, window.location.href).href : null;
    await getOrCreateStatsPlayer(cachedUser.id, identity?.name ?? null, avatarUrl);
  } catch (err) {
    console.error("registerSelfAsStatsPlayer failed", err);
  }
}

let startGameInFlight = false;
export async function startGame(gameId, { includeBlackWhite = false, timerEnabled, pseudoCpuModeEnabled = false, boost = false, myDeckMode = false, skipDeckSelection = false, cardSet, deckRecipe = null } = {}) {
  // 二重起動防止（不具合#70）: マイデッキ戦では開始直後に「デッキ選択フェイズ」(最大60秒)を
  // 回すため、このstartGameのPromiseがすぐには解決しない。その間にロビーが再描画されて開始
  // ボタンが作り直され再クリックされる等でstartGameが二重に走ると、デッキ選択オーバーレイが
  // 2回出て BOOTSTRAP_GAME も二重送信されてしまう。既に進行中なら黙って無視する。
  if (startGameInFlight) return;
  startGameInFlight = true;
  try {
    return await withLog("ゲーム開始", async () => {
    const count = await getMemberCount(gameId);
    if (count < 2) throw new Error(t("on.err.needTwo"));
    // ターンタイマー設定（基本時間・延長時間・初期/最大砂時計数・補充ターン数・有効/無効）は
    // includeBlackWhiteと同じく、開始ボタンを押した本人のその時点の設定を対局全体の固定値
    // として1回だけ送る（プレイヤーごとに異なると不公平になるため、対局中は変更しない）。
    // 有効/無効(enabled)だけは、部屋の状況パネル（online-ui.js）に専用のチェックボックスが
    // あるためそちらの値(timerEnabled)を優先する——管理者モードの奥にあるチェックボックスは
    // 気づかれにくく、オンラインでタイマーが使えないという報告の原因になっていたため。
    // timerEnabledが渡されなかった場合（呼び出し元の想定外の使い方）だけ、admin.jsの
    // ローカル設定にフォールバックする。
    // ユーザー報告（続き101）「疑似CPUモードを開始しても相手に反映されない」への対応。
    // 続き98で追加した「有効化した瞬間にRealtime Broadcastで他クライアントへ伝え、
    // 確認モーダルを出す」という設計は、実際の2クライアントでのテストで反映されない
    // ケースがあり信頼できないと判明した。timerEnabled/includeBlackWhiteと同じく
    // 「部屋作成者が開始ボタンを押す瞬間の設定を対局全体の固定値として1回だけ送る」
    // 既存の確実な仕組みに乗せることにした（enabled自体をtimerConfigに含め、
    // 対局中はどのクライアントでも常にこの同期値を見る）。「自分も含める」
    // (pseudoCpuIncludeSelf)は引き続き各クライアント自身のローカル設定のまま
    // （対局中いつでも自由に変更できる、個人の選択のため）。
    const timerConfig = {
      enabled: timerEnabled !== undefined ? timerEnabled : isTurnTimerEnabled(),
      initialHourglassStock: getInitialHourglassStock(),
      maxHourglassStock: getMaxHourglassStock(),
      ropeBaseSeconds: getRopeBaseSeconds(),
      ropeExtensionSeconds: getRopeExtensionSeconds(),
      turnsToReplenishHourglass: getTurnsToReplenishHourglass(),
      reducedBaseSeconds: getReducedBaseSeconds(),
      pseudoCpuModeEnabled,
      // #232「フリーマッチランク戦でもう一度遊ぶを選ぶとブーストがなくなっている」
      // （2026-09-04）。「もう一度遊ぶ」(maybeTriggerRematch)はタイマーと疑似CPUだけを
      // 引き継ぎ、**ブースト・白黒カード・マイデッキ戦は毎回既定値へ巻き戻っていた**。
      // これらも対局全体の固定ルールなので、同じ「開始時に1回だけ送って全員が共有する」
      // timerConfig に相乗りさせる（so7_games.timer_config は jsonb にそのまま保存される
      // ため、サーバー側の変更は要らない）。読み出しは getSyncedTimerConfig()。
      // 0th拡張のテストモード（管理者のみ）。🔴 **山札はサーバー（BOOTSTRAP_GAME）が組む**ので、
      // ここで送らないと、画面で0th拡張を選んでいてもオンラインではリメイクの山札になる。
      // matchRules に入れておくと「もう一度遊ぶ」でも引き継がれ、全クライアントが
      // getSyncedTimerConfig() から同じ値を読める（＝片方だけ別セット、が起きない）。
      matchRules: { boost, includeBlackWhite, myDeckMode, cardSet: cardSet || getCardSet(), deckRecipe: deckRecipe || null },
    };
    // ユーザー要望（続き102）「疑似CPUモードが適用されない原因をアクションログで
    // 確認できるようにしてほしい」。ゲーム開始時に送信するtimerConfig（疑似CPU
    // モードの有効/無効を含む）をそのままログに残し、後から「サーバーに正しい値が
    // 送られたか」を確認できるようにする。
    logAction("diag-pseudo-cpu", { phase: "startGame-send", timerConfig });
    // boost: ブーストモード（各プレイヤーのファーストカードの左右隣に効果なしファーストカードを
    // ロックして開始）。サーバー側BOOTSTRAP_GAME（so7-apply-action.ts）で処理する。
    // マイデッキ戦: BOOTSTRAPの前に「デッキ選択フェイズ」を回す。ホストが開始を全員へbroadcastし、
    // 各自が選んだデッキを座席へ保存。全員選択or60秒でここを抜け、BOOTSTRAPが座席のselected_deckを読む。
    // ランク戦（ranked-match.js）は enqueue 時に各自のデッキを確定し、席の selected_deck に
    // 既に入っている（so7_ranked_ready がサーバー側で書き込む）ため、デッキ選択フェイズは回さない。
    if (myDeckMode && !skipDeckSelection) await runDeckSelectionPhase(gameId, timerConfig.enabled);
    // myDeckMode: マイデッキ戦（対戦ロビーのトグル）。timerConfig等と同じく開始時に1回だけ
    // 送り、サーバーが各席の selected_deck を読んでシャッフル配布する（so7-apply-action）。
    // 【続き743】deckRecipe＝部屋主が選んだ「みんなのマイ山札」。null なら今までどおり。
    // 🔴 山札を組むのはサーバー（so7-apply-action.ts の BOOTSTRAP_GAME）だけ。ここは渡すだけ。
    const result = await callAction({ type: "BOOTSTRAP_GAME", includeBlackWhite, timerConfig, boost, myDeckMode, cardSet: cardSet || getCardSet(), deckRecipe: deckRecipe || null });
    // 戦績プレイヤーの登録は各クライアントが自分の分だけ行う
    // （main.js のオンライン対局開始検知 → registerSelfAsStatsPlayer）。
    return result;
    });
  } finally {
    startGameInFlight = false;
  }
}

// --- 「もう一度遊ぶ」（ユーザー要望） -----------------------------------------------
// 対局終了後、まだこの部屋にいる（last_seenが新しい）全員が「もう一度遊ぶ」を押した
// 時点で、誰かのクライアントが自動でstartGame()を呼んで再開する。BOOTSTRAP_GAMEは
// 呼ばれた時点でso7_game_seatsに残っている座席だけで座席を割り振り直す既存の仕組みが
// あるため、「続けたくない人は部屋を抜ける、残った人がもう一度遊ぶを押せばその人数で
// 再開」という形が自然に実現できる（supabase_setup_so7.sqlのrematch_ready参照）。

// ハートビート間隔(HEARTBEAT_MS=25秒)より十分長い猶予を持たせた「まだこの部屋に
// いる」判定のしきい値。これより古いlast_seenの座席は「既にブラウザを閉じた」と
// みなし、全員揃うのを待つ対象から除外する。
const REMATCH_FRESH_MS = 70000;


// 【#416/#417・2026-10-16】座席がまだ生きているか（`last_seen` が新しいか）。
// 最後のロックの「詰まり救済」が、**本当に通信が切れている人だけ**を対象にできるようにする
// ための読み取り。各席は 25秒ごと（HEARTBEAT_MS）に `last_seen` を更新し続けるので、
// ゴメンナサイの札を選んでいる最中でも、生きていれば必ず新しいままになる。
// しきい値は「もう一度遊ぶ」の待ち相手判定（REMATCH_FRESH_MS）と同じ 70秒。
// 戻り値: true=生きている / false=止まっている / **null=確かめられなかった**
// （null を false と混同しないこと——「分からない」を「落ちている」と読むと、
//  読み取りが失敗しただけで人を撃つことになる）。
export const SEAT_ALIVE_FRESH_MS = 70000;
// `last_seen` が「まだ新しい」か。**判定だけを切り出してある**——表に出しておくと、
// 部屋に入らなくても true / false / null の3つを直接確かめられる（勝敗に効く判定なので、
// 読み取りの往復に邪魔されずに検査できる形にしておきたい）。
// 戻り値: true=新しい / false=古い / null=値が無い・読めない
export function isLastSeenFresh(lastSeen, freshMs = SEAT_ALIVE_FRESH_MS) {
  if (!lastSeen) return null;
  const t = new Date(lastSeen).getTime();
  if (!Number.isFinite(t)) return null;
  return Date.now() - t < freshMs;
}
export async function isSeatAlive(seat, freshMs = SEAT_ALIVE_FRESH_MS) {
  if (!client || !currentGameId || !seat) return null;
  try {
    // 問い合わせの形は getRematchWaitInfo と同じ（実績のある読み方をそのまま使う）。
    const { data, error } = await client.from("so7_game_seats").select("seat, last_seen").eq("game_id", currentGameId);
    if (error || !Array.isArray(data)) return null;
    const row = data.find((s) => s.seat === seat);
    return isLastSeenFresh(row?.last_seen, freshMs);
  } catch (_) {
    return null;
  }
}
export async function setRematchReady(ready) {
  if (!currentGameId || !currentSeat) {
    logAction("diag-rematch-ready-skipped", { hasGame: !!currentGameId, seat: currentSeat ?? null });
    return;
  }
  logAction("diag-rematch-ready", { seat: currentSeat, ready });
  const { error } = await client
    .from("so7_game_seats")
    .update({ rematch_ready: ready })
    .eq("game_id", currentGameId)
    .eq("seat", currentSeat);
  if (error) throw error;
}

// 今この部屋にいる座席のうち、まだ生きている（last_seenが新しい）ものだけを対象に、
// 全員がrematch_ready=trueかどうかを調べる。1人だけ（全員抜けた等）ならまだ再開しない。
async function checkRematchReadiness(gameId) {
  const { data, error } = await client.from("so7_game_seats").select("seat, rematch_ready, last_seen").eq("game_id", gameId);
  if (error) throw error;
  const now = Date.now();
  const freshSeats = (data ?? []).filter((s) => s.seat && now - new Date(s.last_seen).getTime() < REMATCH_FRESH_MS);
  const allReady = freshSeats.length >= 2 && freshSeats.every((s) => s.rematch_ready);
  return { allReady, freshSeats };
}

// post-game-panel.jsが「もう一度遊ぶ」待ち中に定期的に呼ぶ。全員揃っていれば
// startGame()を呼んで実際に再開する（複数クライアントが同時に「揃った」と気づいて
// 二重にBOOTSTRAP_GAMEを呼ばないよう、fresh+ready座席の中でアルファベット順最初の
// 座席のクライアントだけが実行する決定的なタイブレークにしてある）。戻り値は
// 「このクライアントが再開を実行したか」（呼び出し元が待機UIを閉じる判断に使う
// 必要は無い——実際に再開したかどうかはgetState()の変化で全クライアントが検知する）。
// 【続き581】「もう一度遊ぶ」の待ち状況を画面に出すための読み取り口。
// #406「もう一回っておしても次のゲームがはじまらない」は、**1人でも押さない人がいると
// 永久に始まらない**仕組みなのに、画面が「他の参加者を待っています…」としか言わず、
// **誰を待っているのかが分からなかった**のが実害だった（報告のログにも rematch の記録が
// 1行も無く、押したかどうかすら後から分からなかった）。
export async function getRematchWaitInfo(gameId) {
  try {
    const { allReady, freshSeats } = await checkRematchReadiness(gameId);
    return {
      allReady,
      ready: freshSeats.filter((s) => s.rematch_ready).map((s) => s.seat),
      waiting: freshSeats.filter((s) => !s.rematch_ready).map((s) => s.seat),
      total: freshSeats.length,
    };
  } catch (err) {
    return null; // 通信が一時的に失敗しても待機表示を壊さない
  }
}

export async function maybeTriggerRematch(gameId) {
  const { allReady, freshSeats } = await checkRematchReadiness(gameId);
  if (!allReady) {
    logAction("diag-rematch-waiting", {
      ready: freshSeats.filter((s) => s.rematch_ready).map((s) => s.seat),
      waiting: freshSeats.filter((s) => !s.rematch_ready).map((s) => s.seat),
      total: freshSeats.length,
    });
    return false;
  }
  const triggerSeat = freshSeats.map((s) => s.seat).sort()[0];
  if (getSelfSeat() !== triggerSeat) return false;
  // ユーザー報告（続き102）「疑似CPUモードが適用されない」の調査で判明した別の穴:
  // ここは元々startGame(gameId)をオプション無しで呼んでいたため、ターンタイマー・
  // 疑似CPUモードの設定が前の対局の値を一切引き継がず、毎回デフォルト
  // （timerEnabledは実行者（アルファベット順最初の座席）のその時のローカル設定、
  // pseudoCpuModeEnabledは常にfalse）に巻き戻ってしまっていた。「もう一度遊ぶ」で
  // 同じ設定のまま続けたいはずなので、前の対局のsyncedTimerConfigから引き継ぐ。
  const prevTimerConfig = getSyncedTimerConfig();
  // #232: ブースト・白黒カード・マイデッキ戦も前の対局から引き継ぐ（上の startGame の
  // matchRules 参照）。ランク戦の部屋は固定ルール（全てON）なので、古い対局で matchRules を
  // 持たない場合でもそちらを優先して補う。
  const prevRules = prevTimerConfig?.matchRules ?? null;
  let ranked = false;
  try {
    ranked = await getRoomIsRanked(gameId);
  } catch {
    ranked = false;
  }
  const rules = prevRules ?? (ranked ? { boost: true, includeBlackWhite: true, myDeckMode: true } : null);
  logAction("diag-rematch-rules", { ranked, rules });
  await startGame(gameId, {
    timerEnabled: prevTimerConfig ? prevTimerConfig.enabled : undefined,
    pseudoCpuModeEnabled: prevTimerConfig ? !!prevTimerConfig.pseudoCpuModeEnabled : false,
    boost: !!rules?.boost,
    includeBlackWhite: !!rules?.includeBlackWhite,
    myDeckMode: !!rules?.myDeckMode,
    // 0th拡張のテストモードも引き継ぐ（前の対局と違うセットで始まると紛らわしい）。
    // 古い対局（matchRules に cardSet が無い）では undefined → startGame 側で端末の設定。
    cardSet: rules?.cardSet,
  });
  return true;
}

// ターンタイマー（優先権・砂時計）の状態更新。隠す必要の無い公開情報のため、
// so7-apply-action Edge Functionを経由させず、updateMyIdentity()と同じ「クライアントから
// 直接テーブルへ書き込む」パターンを踏襲する。priority_player/priority_deadline/
// priority_phaseは最後に書いた人が勝つ素朴な上書き（優先権譲渡ボタン自体が「誰でも
// 押せる自己申告制」のため）。hourglassStockだけは座席ごとの差分マージが必要（他座席の
// 値を巻き込んで上書きしないため）で、PostgRESTのUPDATEはSQL式を送れないため専用の
// SECURITY DEFINER関数(so7_merge_hourglass_stock)経由にする。
export async function updatePriorityState(patch) {
  if (spectating) return; // 観戦者は書き込めない（毎回断られて記録にエラーが残っていた・続き1230）
  // 【重要・不具合#128「タイマーが完全に止まる」の根本対策】まずローカル状態へ即時（楽観的に）
  // 反映する。以前はso7_gamesへの書き込み＋broadcast（priority_changed）だけで、自分の
  // ローカル状態は self:true の自己エコーが返ってきて初めて更新される作りだった。ところが
  // Supabase Realtimeが劣化して「send() が REST API にフォールバック」する状況では、この
  // 自己エコーが届かず、タイマー自身の書き込み（基本時間切れ→15秒回復、ロープ延長への遷移等）が
  // ローカルに一切反映されない → priorityDeadlineが期限切れのまま固定 → tickが remaining<=0 を
  // 見続けるが timedOutAutoActionFired が立っていて再発火もせず、タイマーが完全に凍結していた。
  // 書き込む本人はこの優先権状態の権威なので、ローカルへ即時反映するのが正しい（broadcastの
  // 到達可否に依存させない）。applyRemotePriorityPatchは冪等（deadline/player/phaseは上書き、
  // hourglassStockもキー上書き）なので、後から自己エコーが届いて二重適用されても同じ結果になる。
  applyRemotePriorityPatch(patch);
  return withLog("優先権状態の更新", async () => {
    if (!currentGameId) return;
    const dbPatch = {};
    if (patch.player !== undefined) dbPatch.priority_player = patch.player;
    if (patch.deadline !== undefined) dbPatch.priority_deadline = patch.deadline;
    if (patch.phase !== undefined) dbPatch.priority_phase = patch.phase;
    if (Object.keys(dbPatch).length > 0) {
      const { error } = await client.from("so7_games").update(dbPatch).eq("id", currentGameId);
      if (error) throw error;
    }
    if (patch.hourglassStock !== undefined) {
      const { error } = await client.rpc("so7_merge_hourglass_stock", {
        p_game_id: currentGameId,
        p_delta: patch.hourglassStock,
      });
      if (error) throw error;
    }
    // identity_changedと同じ、既にsubscribeToGame()で購読済みのbroadcastChannelを再利用する
    // （以前はここで毎回client.channel(...)を新規に呼んでいたため、購読側と送信側が別々の
    // チャンネルインスタンスになっており、下記のself:true設定が実際には効いていなかった
    // ——押した本人の画面で優先権譲渡ボタンを押しても自分の基本時間タイマーが止まらない、
    // というユーザー報告バグの根本原因）。
    if (broadcastChannel) {
      await broadcastChannel.send({ type: "broadcast", event: "priority_changed", payload: { patch } });
    }
  });
}

// --- サーバー状態の取得・反映 --------------------------------------------------------

// 座席ごとのプレイヤー名・アバター・駒スキン選択のキャッシュ（{seat: {name, avatar,
// pieceSkinIndex, userId}}）。src/player-identity.js・src/piece-skins.jsがオンライン中に
// これを参照する。fetchAndHydrate()のたびに全座席分を取り直すほか、identity_changed
// Broadcast受信時にも単独で取り直す（updateIdentityRoster参照）。
let roster = {};

export function getSyncedIdentity(seat) {
  return roster[seat] ?? null;
}

// 部屋の参加人数（座席の有無に関わらず）が変わった可能性がある瞬間（updateIdentityRoster
// が呼ばれるたび）に通知する。online-ui.jsの部屋パネルが、開いている間だけ待機人数・
// 待機中アバターの表示をその場で最新化するために使う（notifyListeners()は盤面の駒移動
// 等でも毎回呼ばれてしまうため、それとは別に「ロスターが変わったかもしれない」専用の
// 通知にした）。
const rosterChangeListeners = [];
export function onRosterChange(fn) {
  rosterChangeListeners.push(fn);
  return () => {
    const i = rosterChangeListeners.indexOf(fn);
    if (i >= 0) rosterChangeListeners.splice(i, 1);
  };
}

// --- 戦績管理システムとの連携（Phase 1: 対戦結果の自動登録） -------------------------
// 姉妹プロジェクト「7 SHADES OF S:EVEN 戦績管理システム」と全く同じSupabase
// プロジェクトを共有しているため、そちらのplayers/matchesテーブルへ直接
// insertする（supabase_setup_stats_integration.sql参照。players.user_id・
// matches.sourceの2列だけ例外的に追加してもらった）。プレイヤー行自体の登録
// （getOrCreateStatsPlayer）はstartGame()（対局参加時）とvictory.js（勝利した瞬間）の
// 両方から呼ばれる——ユーザー要望「勝利しなくても対戦に参加すれば登録されるように
// してほしい」への対応で対局開始時にも呼ぶようにした。対戦記録自体(matches行)の
// 登録はこれまで通りvictory.js経由のsubmitStatsMatchResult()からだけ。

// requestStatsPlayerLink()で申請中（まだ管理者が承認していない）のuser_id連携先が
// あれば、そのプレイヤーのidを返す。ハマりどころ（重大、ユーザー報告で発覚）:
// 「連携申請→承認前に勝利→新規プレイヤーとして自動登録（承認待ち）」という順で
// 進んだ後、管理者が「編集承認待ち」（連携申請）と「登録承認待ち」（自動登録された
// 重複）の両方を承認してしまうと、同一人物なのに別々の2行が両方approvedのまま
// 恒久的に残ってしまう。根本原因は「重複が承認待ちとして登録されること」自体では
// なく、そもそも連携申請中は重複を作らずに済ませられるはずなのにgetOrCreateStatsPlayer()
// がそれを考慮していなかったこと。ここで先に確認することで、重複の発生自体を防ぐ。
async function findPendingLinkedPlayerId(userId) {
  const { data, error } = await client.from("players").select("id").eq("edit_pending->>userId", userId).limit(1);
  if (error) throw error;
  return data?.[0]?.id ?? null;
}

// 自分のログイン種別（ゲスト＝匿名か否か）をso7_user_profilesへ記録する（onAuthStateChange
// から呼ぶ。ゲスト＝プレイヤー登録しない・戦績上はゲスト表示、の判定材料）。is_guest列が
// 未追加の間はupsertがエラーになるため、呼び出し側で握りつぶす前提（列追加SQL実行で有効化）。
async function persistMyGuestFlag() {
  if (!client || !cachedUser) return;
  const { error } = await client
    .from("so7_user_profiles")
    .upsert({ user_id: cachedUser.id, is_guest: !!cachedUser.is_anonymous, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw error;
}

// 指定のuser_id群のうち「ゲスト(is_guest=true)」のuser_idの集合を返す。戦績連携でプレイヤー
// 登録をスキップする判定に使う。列未追加・取得失敗時は空集合（＝全員実アカウント扱い、
// 実プレイヤーを誤ってスキップして戦績を失う事故を防ぐ安全側）。
// 【撤去 2026-09-04】fetchGuestUserIds（他人のゲスト判定）はここにあったが、
// so7_user_profiles のRLSが using (user_id = auth.uid()) ＝自分の行しか読めないため、
// 他人については常に「ゲストではない」と返る空振り関数だった（＝ゲストが全員戦績システムへ
// 「プレイヤー」として登録され続けた原因）。ゲスト判定は「自分の分は自分で判定して登録する」
// 方式に変えたため不要になった（registerSelfAsStatsPlayer / submitStatsMatchResult 参照）。
// persistMyGuestFlag（自分の is_guest を書く）は管理者向けの利用状況表示で使うので残す。

// 認証済みユーザー(userId)に対応する戦績プレイヤー行のidを取得、無ければ作成する。
// 一度リンクしたら以降は同じ行を使い続ける（ユーザー要望「Googleアカウント等で
// 既に登録済みとわかれば新たに登録は行わない」への対応）。
// ユーザー要望「再戦時にプレイヤー名を変更していれば戦績システムの方も変更される
// ようにしたい。またその時のアバターも登録されるようにしたい」への対応として、
// 既存行が見つかった場合も名前・アバターを対戦のたびに現在値へ同期する
// （変わっていなければ実質no-op）。
async function getOrCreateStatsPlayer(userId, displayName, avatarUrl) {
  const { data: existing, error: selectError } = await client
    .from("players")
    .select("id, name, avatar_url")
    .eq("user_id", userId)
    .maybeSingle();
  if (selectError) throw selectError;

  if (existing) {
    const patch = {};
    if (displayName && displayName !== existing.name) patch.name = displayName;
    if (avatarUrl && avatarUrl !== existing.avatar_url) patch.avatar_url = avatarUrl;
    if (Object.keys(patch).length > 0) {
      const { error: updateError } = await client.from("players").update(patch).eq("id", existing.id);
      if (updateError) throw updateError;
    }
    return existing.id;
  }

  // user_idでの直接リンクはまだ無いが、連携申請（edit_pending）が承認待ちの相手が
  // いればそちらを使う（新規重複を作らない）。この行自体はまだ承認前なので、
  // name/avatar_urlを直接書き換えたりはしない（承認フローを迂回することになるため）。
  const pendingLinkedId = await findPendingLinkedPlayerId(userId);
  if (pendingLinkedId) return pendingLinkedId;

  // 戦績管理システムのplayers.idはtext主キーでDB側のデフォルト値が無く、姉妹プロジェクト
  // 自身（index.html）もクライアント側で"p_"+Date.now()という形のidを生成してから
  // insertしている（DBに生成を任せていない）。ここで単に{user_id,name,status}だけを
  // insertするとid列がnullのままnot null制約違反になる（ユーザー報告で確認した実際の
  // エラー: 23502 null value in column "id"）ため、同じ命名規則でidを生成して渡す。
  // ユーザー要望「(アカウント連携前に対戦してしまい)既存プレイヤーではなく新規の
  // 重複プレイヤーが自動登録されてしまう場合、承認前プレイヤーとして登録できるように
  // したい。それ以外は承認済みプレイヤーと同一に扱ってよい」への対応。姉妹プロジェクト
  // 自身の「プレイヤー登録申請」も既定でstatus='pending'（承認待ち）になる仕組みが
  // 既にあり、管理者コンソールの「承認待ちのプレイヤー登録申請」欄にそのまま表示・
  // 承認/却下できる。自動登録もこの既存の仕組みに素直に乗せる（以前は'approved'で
  // 即時反映していたが、無審査でプレイヤーが増え続けるのは望ましくないため変更した）。
  const { data: created, error: insertError } = await client
    .from("players")
    .insert({
      id: `p_${Date.now()}`,
      user_id: userId,
      name: displayName || t("on.label.player"),
      avatar_url: avatarUrl || "",
      // ユーザー方針変更（2026-07-30）「ログイン済みでの対戦後は承認待ちでなく即承認で登録」。
      // ゲスト（匿名）はそもそもここへ来ない（呼び出し側でスキップ、submitStatsMatchResult/
      // startGame参照）ため、ここへ到達するのは実アカウント＝即approvedでよい。
      status: "approved",
    })
    .select("id")
    .single();
  if (insertError) throw insertError;
  return created.id;
}

// ユーザー要望「アバターやプレイヤー名を変更した時、戦績システムにも反映できるように、
// マイページに戦績システムと同期するためのボタンを追加してほしい」への対応。
// getOrCreateStatsPlayer()自体は既にstartGame()（対局開始時）・victory.js（勝利時）
// から呼ばれ、名前・アバターが変わっていれば同期する仕組みを持っているが、それは
// 「次に対局するまで」待たないと反映されない。マイページから任意のタイミングで
// 手動同期できるようにする。
// ハマりどころ: 呼び出し元（my-page.js）はplayer-identity.jsのgetPlayerName/
// getPlayerAvatar()で「今まさに表示されている実効値」を持っているが、online.js側で
// player-identity.jsを直接importすると循環import（player-identity.js→online.js）に
// なるため、ここでは呼び出し元に計算してもらった値を引数で受け取るだけにする。
export async function syncMyStatsProfile(displayName, avatarPath) {
  if (!cachedUser) throw new Error(t("on.err.notSignedIn"));
  // 呼び出し元(my-page.js)は解決済みのパスを渡す想定だが、万一センチネル("protagonist"等)が
  // 来ても壊れたURL(.../protagonist)にならないよう、念のため自分の座席で解決してから絶対URL化する。
  const resolved = resolveAvatarForStats(getSelfSeat(), avatarPath);
  const avatarUrl = resolved ? new URL(resolved, window.location.href).href : null;
  await getOrCreateStatsPlayer(cachedUser.id, displayName, avatarUrl);
}

// ユーザー要望「戦績管理システムにすでに登録済みで、でもデジタル版を初めてやる人の
// ために、戦績管理システムのプレイヤー登録をアカウントに紐づける設定を設けたい」
// への対応（options-menu.jsの基本設定から呼ばれる）。
//
// 選択肢に出す一覧は「まだどのアカウントとも紐づいていない、承認済みのプレイヤー」
// のみに絞る（user_id is null かつ status='approved'）。既に誰かと紐づいている
// プレイヤーを選べてしまうと紐づけの奪い合いになるため。
export async function listUnlinkedStatsPlayers() {
  const { data, error } = await client
    .from("players")
    .select("id, name, avatar_url")
    .is("user_id", null)
    .eq("status", "approved")
    .order("name", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

// ── 称号（続き313、src/titles.js 参照）─────────────────────────────────────
// 保存先は戦績管理システムの players.title_key（1列）。so7_user_profiles は「自分の行しか
// 読めない」RLSのため他人の称号を出せないが、players は全員が読めるので戦績サイト側でも
// 誰の称号でも表示できる。列が未追加の環境ではエラーになるだけ（称号が出ないだけで他は動く）。
export async function fetchMyTitleKey() {
  if (!client || !cachedUser || cachedUser.is_anonymous) return null;
  try {
    const { data, error } = await client.from("players").select("title_key").eq("user_id", cachedUser.id).maybeSingle();
    if (error) throw error;
    return data?.title_key ?? null;
  } catch (err) {
    console.error("fetchMyTitleKey failed（players.title_key列の追加SQLが未実行かもしれません）", err);
    return null;
  }
}

// お気に入りの称号を保存する（nullで解除）。戦績システムのプレイヤーと連携済みの人だけが対象。
export async function saveMyTitleKey(titleKey) {
  if (!client || !cachedUser || cachedUser.is_anonymous) throw new Error(t("on.err.signIn"));
  const { data: existing, error: selErr } = await client
    .from("players").select("id").eq("user_id", cachedUser.id).maybeSingle();
  if (selErr) throw selErr;
  if (!existing) throw new Error(t("on.err.notLinked"));
  const { error } = await client.from("players").update({ title_key: titleKey }).eq("id", existing.id);
  if (error) throw error;
}

// 称号の解禁判定に使う値をまとめて取る（戦績＋ランク段位＋不具合報告件数）。
// どれか取れなくても、その分だけ0/nullになって「解禁されない」だけで安全に倒れる。
export async function fetchMyTitleStats() {
  const result = { matchesCount: 0, winsCount: 0, winRate: 0, rank: null, bugReports: 0, linked: false };
  if (!client || !cachedUser || cachedUser.is_anonymous) return result;
  try {
    const profile = await fetchStatsProfile(cachedUser.id);
    if (profile) {
      result.linked = !!profile.linked;
      result.matchesCount = profile.matchesCount ?? 0;
      result.winsCount = profile.winsCount ?? 0;
      result.winRate = profile.winRate ?? 0;
    }
  } catch (err) {
    console.error("fetchMyTitleStats: 戦績の取得に失敗", err);
  }
  try {
    const { data } = await client.rpc("so7_ranked_get_self");
    const row = data?.[0] ?? null;
    if (row && typeof row.rank === "number") result.rank = row.rank;
  } catch (err) {
    /* ランク未プレイ・SQL未適用なら null のまま */
  }
  try {
    const { data, error } = await client.rpc("so7_get_bug_report_counts");
    if (error) throw error;
    const mine = (data || []).find((r) => r.user_id === cachedUser.id);
    result.bugReports = mine?.report_count ?? 0;
  } catch (err) {
    /* 集計RPCが未適用なら 0 のまま（称号が解禁されないだけ） */
  }
  return result;
}

// 選んだプレイヤーへの紐づけを申請する。ユーザー要望「このプレイヤー引継ぎは戦績
// 管理システムのプレイヤー編集承認待ちに行く」——実際にuser_id列を書き換えるのでは
// なく、姉妹プロジェクトの既存の「プロフィール編集承認」の仕組み（players.edit_pending、
// 管理者コンソールの「承認待ちのプロフィール編集申請」欄）に相乗りする形で申請する。
// edit_pendingの形は姉妹プロジェクト（index.htmlのsavePlayerEdit）が使っている
// {name, discordId, avatar}と同じ形に、新しく userId を足しただけにしてある
// （name/discordId/avatarは元の値のまま持たせる＝「名前やアバターは変えない、
// アカウント紐づけだけ申請する」という意味になる。姉妹プロジェクト側の表示・
// 承認処理は元々この3項目が必ず入っている前提で書かれているため、あえて空にしない）。
// 承認されればapprovePlayerEdit()がuser_id列へ書き込む（index.html側を対応済み）。
//
// ゲーム内のアバター・名前は、承認を待たずこの場で選んだプレイヤーのものへ即座に
// 変更する（ユーザー要望「そうするとゲーム内のアバターと名前がそれになる」）。
export async function requestStatsPlayerLink(playerId) {
  const user = await getCurrentUser();
  if (!user) throw new Error("not logged in");
  const { data: player, error: selectError } = await client
    .from("players")
    .select("id, name, discord_id, avatar_url")
    .eq("id", playerId)
    .maybeSingle();
  if (selectError) throw selectError;
  if (!player) throw new Error("player not found");

  const { error: updateError } = await client
    .from("players")
    .update({
      edit_pending: {
        name: player.name,
        discordId: player.discord_id ?? "",
        avatar: player.avatar_url ?? "",
        userId: user.id,
      },
    })
    .eq("id", playerId);
  if (updateError) throw updateError;

  await updateMyIdentity({ name: player.name, avatar: player.avatar_url || undefined });
  return player;
}

// victory-summary-image.jsのgenerateVictorySummaryCanvasは、piece-skins.js/
// player-identity.js経由でonline.js自身を参照する（getSelfSeat等）ため、online.js側から
// 直接importすると循環importになる。setup-animation.js/remote-move-animator.js等と同じ
// 「main.jsから注入してもらう」既存パターンで回避する。
let generateVictorySummaryCanvasFn = null;
export function registerVictorySummaryHelper(fn) {
  generateVictorySummaryCanvasFn = fn;
}

// 勝利の瞬間の対戦記録の「証拠画像」を生成し、戦績管理システムと共有している
// Supabase Storageの`match-proofs`バケット（姉妹プロジェクトが証拠画像アップロードに
// 使っているのと同じバケット）へアップロードして公開URLを返す。
//
// 当初はhtml2canvas系ライブラリで実際の盤面(#scene)をそのまま撮影していたが、
// この盤面はpreserve-3d + perspectiveの3D合成やcolor-mix()を多用しており、
// html2canvasでは色・カード柄がまともに再現できなかった（ユーザー報告で複数回確認）。
// 3D合成を撮影の瞬間だけ無効化する案（body.diagnostic-flatten-3d、元々は
// タブレット点滅の原因切り分け用の管理者トグル）も試したが、html2canvas自体が
// 無限にハングする致命的な副作用があったため断念した。そこで方針を変え、DOM解析
// ライブラリを一切使わず、victory-summary-image.jsでCanvas 2D APIへ直接
// 「盤面49マスの状態・各プレイヤーのロックエリア（7色）・各プレイヤーの手札」を
// 描画したサマリー画像を自作することにした。失敗しても対戦記録自体の登録は
// 止めたくないため、ここで発生した例外は呼び出し元へ伝播させずnullを返すだけにする。
async function captureVictoryScreenshot(gameId, { activePlayers, winnerSeat, durationMinutes }) {
  try {
    if (!generateVictorySummaryCanvasFn) return null;
    const canvas = await generateVictorySummaryCanvasFn({ activePlayers, winnerSeat, durationMinutes });
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) return null;
    const path = `digital-${gameId}-${Date.now()}.png`;
    const { error: uploadError } = await client.storage.from("match-proofs").upload(path, blob, {
      contentType: "image/png",
    });
    if (uploadError) {
      console.error("captureVictoryScreenshot upload failed", uploadError);
      return null;
    }
    const { data } = client.storage.from("match-proofs").getPublicUrl(path);
    return data?.publicUrl ?? null;
  } catch (err) {
    console.error("captureVictoryScreenshot failed", err);
    return null;
  }
}

// ユーザー要望「アバター画像を自分でアップロードできるようにしたい。画像はWebPに
// 変換してからサーバーに保存する」への対応。専用のSupabase Storageバケット
// "avatars"（supabase_setup_avatars.sql参照、要ダッシュボード/SQLでの事前セットアップ）
// へ、{user_id}.webpという固定パスで保存する（アップロードのたびに上書き、履歴は
// 残さない——同じ人が何度も試しても際限なく増えないようにするため）。実際のファイル
// 読み込み・正方形クロップ・WebP変換はavatar-upload.js側（ブラウザのCanvas API）で
// 行い、ここでは既にWebP化されたBlobを受け取ってアップロードするだけにする。
export async function uploadAvatarImage(blob) {
  return withLog("アバター画像のアップロード", async () => {
    if (!client) throw new Error(t("on.err.noClient"));
    const user = await getCurrentUser();
    if (!user) throw new Error(t("on.err.signIn"));
    const path = `${user.id}.webp`;
    const { error: uploadError } = await client.storage.from("avatars").upload(path, blob, {
      contentType: "image/webp",
      upsert: true,
    });
    if (uploadError) throw uploadError;
    const { data } = client.storage.from("avatars").getPublicUrl(path);
    if (!data?.publicUrl) throw new Error(t("on.err.noImageUrl"));
    // 上書きアップロードのたびに同じURLになるため、ブラウザ/CDNのキャッシュにより
    // 古い画像のまま見えてしまうことがある。末尾にタイムスタンプを付け、毎回別の
    // URLとして扱われるようにする（画像自体はサーバー上で1枚に保たれたまま）。
    const urlWithCacheBuster = `${data.publicUrl}?v=${Date.now()}`;
    // ユーザー要望「アップロードしたらアバター変更時に一覧に出るようにしてほしい」への
    // 対応。現在選んでいるavatar（他プレイヤーにも見える）とは別に、アップロードした
    // 画像そのものをcustom_avatar_urlへ保存しておく（列が無ければsaveMyPreference側で
    // エラーがログに出るだけで、アップロード自体は成功扱いのまま進める）。
    saveMyPreference({ custom_avatar_url: urlWithCacheBuster }).catch((err) =>
      console.error(t("on.err.avatarSaveFailed"), err)
    );
    return urlWithCacheBuster;
  });
}

// オンライン対戦が勝利で終わった瞬間、victory.jsから（勝者本人の画面からだけ、
// 二重登録防止のため）呼ばれる。参加した座席全員を戦績システムのプレイヤーとして
// 解決（未登録なら自動登録）し、対戦記録を1件登録する。証拠画像（勝利時の盤面
// スクリーンショット）は引き続き添えるが、ユーザー要望（続き95）「対戦終了時、戦績
// システムに自動で戦績申請する際、管理者からの承認は不要とします」により、
// status: "approved"で即時反映する形に戻した（一時、戦績管理システム本来の
// 不正防止の仕組みに合わせて"pending"＋承認制にしていたが、デジタル版はそもそも
// サーバー側で状態を検証した上での自動登録のため、手動申告の不正防止目的の承認制とは
// 前提が異なるとの判断）。
// feedbackはユーザー要望「ゲーム終了時に戦績システムにゲームのコメントを記入する
// 記入欄を出現させる（パス可能）」への対応。post-game-panel.jsが、証拠画像の生成・
// アップロードとは独立して、勝者の入力（または空文字＝パス）を待ってから渡す
// （待つ間、証拠画像自体は先行して生成できる処理なので、ここではawaitせず
// 呼び出し元に委ねる設計にはせず、単純にfeedbackが決まってから呼んでもらう形にした
// ——同時に2回submitStatsMatchResultが走ることは無い前提のため、シンプルさを優先）。
export async function submitStatsMatchResult({ activePlayers, winnerSeat, feedback }) {
  // 「対戦したのに戦績に載らない」の切り分け用（#183）。この関数は途中で静かにreturnする
  // 経路が3つあるため、どこで抜けたかを必ずアクションログに残す。
  if (!client || !currentGameId) {
    logAction("diag-stats-abort", { reason: "no-game-id" });
    return;
  }
  const { data: gameRow, error: gameError } = await client
    .from("so7_games")
    .select("created_at")
    .eq("id", currentGameId)
    .maybeSingle();
  if (gameError) throw gameError;
  if (!gameRow) {
    logAction("diag-stats-abort", { reason: "game-row-missing", gameId: currentGameId });
    return;
  }

  const memberIds = [];
  const guestNames = [];
  let winnerId = null;
  // 先に全座席のゲスト判定をまとめて取る（ゲストはプレイヤー登録せず、名前だけguest_namesへ）。
  // 【2026-09-04】以前はここで全座席分を getOrCreateStatsPlayer していたため、ゲストにも
  // 「プレイヤー」という名前の戦績行が作られていた（他人のゲスト判定は RLS で不可能だった。
  // registerSelfAsStatsPlayer のコメント参照）。今は自分以外の座席は players を**引くだけ**に
  // する——非ゲストは対局開始時に自分で登録済みなので、引ければ実プレイヤー、引けなければ
  // ゲスト（または登録に失敗した人）としてguest_namesに回す。
  const mySeat = getSelfSeat();
  for (const seat of activePlayers) {
    const identity = getSyncedIdentity(seat);
    if (!identity?.userId) continue; // 座席にログインユーザーが紐づいていない（通常は起こらない）
    // 自分の座席だけは（自分がゲストでなければ）ここでも作れる＝開始時の登録が通信エラー等で
    // 失敗していても、勝敗の記録には必ず載る。
    const isSelfNonGuest = seat === mySeat && cachedUser && !cachedUser.is_anonymous;
    if (!isSelfNonGuest) {
      const existingId = await lookupStatsPlayerId(identity.userId);
      if (!existingId) {
        // 戦績プレイヤー行が無い＝ゲスト。名前だけ試合のguest_namesに添える（戦績上
        // 「ゲスト（名前）」表示用）。勝者がゲストの場合はwinner_idはnullのまま。
        guestNames.push(identity.name || t("on.label.guest"));
        continue;
      }
      memberIds.push(existingId);
      if (seat === winnerSeat) winnerId = existingId;
      continue;
    }
    // identity.avatarは、Googleアカウントのアバターなら既に絶対URL、ローカルの
    // アバター選択肢（player-identity.jsのAVATAR_OPTIONS）なら"assets/avatars/..."という
    // このアプリ自身から見た相対パスのどちらかが入っている。戦績管理システムは別ドメイン/
    // パスで動いているため、相対パスのままだとその側の起点で解決されて壊れる
    // （実在しない画像になる）。new URL()で常に絶対URLへ変換してから渡す
    // （既に絶対URLの場合はそのまま維持される）。
    // 「記憶を失った青年」("protagonist")・「託された者たち」("entrusted")はセンチネル値で
    // 保持されるため、そのままだと相対URL解決で壊れる（#今回のバグ）。resolveAvatarForStatsで
    // その座席の駒の色に対応する実際の画像パスへ解決してから絶対URL化する。
    const resolvedAvatar = resolveAvatarForStats(seat, identity.avatar);
    const avatarUrl = resolvedAvatar ? new URL(resolvedAvatar, window.location.href).href : null;
    const playerId = await getOrCreateStatsPlayer(identity.userId, identity.name, avatarUrl);
    memberIds.push(playerId);
    if (seat === winnerSeat) winnerId = playerId;
  }
  // 実プレイヤーが1人もいない（全員ゲスト）試合は戦績に記録しない。
  if (memberIds.length === 0) {
    logAction("diag-stats-abort", { reason: "no-registered-players", guests: guestNames.length });
    return;
  }
  // 【2026-10-12・続き580】**勝者が戦績システムに登録されていない（＝ゲスト）場合は、
  // この先の insert が必ず失敗する。** 姉妹プロジェクト側の `matches.winner_id` は
  // **not null**（あちらの supabase_setup.sql 30行目）なので、null を送ると
  // `23502 null value in column "winner_id" … violates not-null constraint` で弾かれ、
  // **例外になって参加者全員ぶんの記録がまるごと消える**。
  // ここのコメントは以前「勝者がゲストの場合はwinner_idはnullのまま記録する」と書いていたが、
  // **実際のスキーマで試していなかった**（ユーザー報告2026-10-12「戦績システムにちゃんと
  // 登録されないことがある」の正体。10/11夜の4人対戦が1戦まるごと失われていた）。
  //
  // 本当の直しは**あちらの列を null 可にすること**（1行のSQL。戦績サイト側は
  // `players.find(p => p.id === m.winnerId)` が見つからなければ「不明」と出すだけで壊れない
  // ——あちらの index.html を読んで確認済み）。それまでは、ここで**なぜ落ちるのかが
  // 一目で分かる印**を残す（失敗ログだけだと毎回スキーマを調べ直すことになる）。
  if (!winnerId) {
    logAction("diag-stats-winner-not-registered", {
      winnerSeat,
      guests: guestNames.length,
      members: memberIds.length,
      note: "matches.winner_id が not null のままなら、この試合は記録できずに失敗する",
    });
  }

  const durationMinutes = Math.max(1, Math.round((Date.now() - new Date(gameRow.created_at).getTime()) / 60000));
  // 以前はDOMを実際にスクリーンショットしていたため、最後のロックの視覚的な演出
  // （飛翔・到達バースト・ロックスタンプ、合計2.5秒前後）が終わるまで待つ必要があった。
  // 今はgetState()のtokensから直接描画するCanvas生成（victory-summary-image.js）に
  // 切り替えたため、状態自体は承認完了時点で既に確定しており待つ必要が無い。
  const proofImageUrl = await captureVictoryScreenshot(currentGameId, { activePlayers, winnerSeat, durationMinutes });

  // players同様、matches.idもtext主キーでDB側のデフォルトが無く、created_atもbigint
  // （姉妹プロジェクトはDate.now()のミリ秒エポックをそのまま入れている、timestamptzでは
  // ない）。姉妹プロジェクト（index.html）と同じ命名規則・形式で明示的に渡す。
  const matchRow = {
    id: `m_${Date.now()}`,
    date: new Date().toISOString().slice(0, 10),
    members: memberIds,
    winner_id: winnerId,
    duration_minutes: durationMinutes,
    proof_image_url: proofImageUrl,
    created_at: Date.now(),
    status: "approved",
    source: "digital",
    feedback: feedback || "",
  };
  // guest_names列は「ゲストがいる試合」だけ付ける。こうすると通常（ゲスト無し）の試合は
  // guest_names列を参照しないため、列追加SQLをまだ実行していない環境でも記録が壊れない
  // （ゲスト入りの試合だけは列が無いとinsertに失敗するが、SQL実行後は問題なくなる）。
  if (guestNames.length > 0) matchRow.guest_names = guestNames;
  const { error: matchError } = await client.from("matches").insert(matchRow);
  if (matchError) throw matchError;
  // ユーザー要望「対戦終了時、勝者だけでなく参加者全員がコメントできるように」。試合行を
  // 作るのは勝者のクライアントだけなので、作成した試合IDを全参加者へ知らせ、各自が
  // match_feedback_repliesへ自分のコメントを紐づけられるようにする（post-game-panel.js
  // ／submitMatchComment参照）。戻り値でも返す（勝者自身のコメント投稿に使う）。
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "match_recorded", payload: { matchId: matchRow.id } });
  }
  return matchRow.id;
}

// ユーザー要望2026-08-28「戦績システムへの登録は勝敗が決まった瞬間に。対戦ごとに対戦ID
// （日時でよい）を決めて、コメントはそのIDを元に後から付ける形にしたい」への対応。
// 【変更前】登録は「勝者が対戦終了パネルまでたどり着いた時」＝通貨獲得・順位・個人結果・
// ランク結果のモーダルを全部閉じ切った後にしか走らなかった。そのため勝者がその前にタブを
// 閉じる／通信が切れる／（#183のように）部屋から出されると、対戦がまるごと戦績に載らず、
// さらに敗者のコメントも「勝者が作った試合ID」を待つ設計だったため道連れで捨てられていた。
// 【変更後】victory.jsが勝敗確定の瞬間にこれを呼ぶ。試合ID（m_<エポックms>＝実質「日時」）は
// その時点で確定し、以後のコメントは全員がこのIDに対して各自で投稿する。
// この関数は同じ対局につき1回だけ実際に登録する（多重呼び出し・多重クリックに耐える）。
let recordedStatsMatch = { gameId: null, matchId: null, inFlight: null };
// 今の対局で確定済みの試合ID（未登録・別対局ならnull）。
export function getRecordedStatsMatchId() {
  return recordedStatsMatch.gameId && recordedStatsMatch.gameId === currentGameId ? recordedStatsMatch.matchId : null;
}
// 新しい対局が始まった時に呼ぶ（連戦＝同じ部屋でも試合IDは別なので必ず捨てる）。
export function clearRecordedStatsMatch() {
  recordedStatsMatch = { gameId: null, matchId: null, inFlight: null };
}
// 勝者以外のクライアントが、ブロードキャストで受け取った試合IDを覚える。
function noteRecordedStatsMatchId(matchId) {
  if (!matchId || !currentGameId) return;
  if (recordedStatsMatch.gameId === currentGameId && recordedStatsMatch.matchId) return;
  recordedStatsMatch = { gameId: currentGameId, matchId, inFlight: null };
}
// 勝者のクライアントが落ちていた場合に、他の参加者が代わりに登録するまでの待ち時間。
const STATS_BACKUP_DELAY_MS = 20000;
// 「今終わった試合が既に登録されているか」を確かめる窓。連戦で前の試合を誤って
// 「登録済み」と判定しないよう短くする（1試合はどんなに短くてもこれより長くかかる）。
const STATS_RECENT_WINDOW_MS = 5 * 60 * 1000;
// 🔴【2026-11-14】同じ試合が二重に登録されるのを防ぐ窓（上の実害の記録を参照）。
//   短くしてあるのは、同じ顔ぶれの**本物の連戦**を消さないため。
const STATS_DUPLICATE_WINDOW_MS = 3 * 60 * 1000;
export async function ensureStatsMatchRecorded({ activePlayers, winnerSeat, asBackup = false }) {
  if (!client || !currentGameId) {
    logAction("diag-stats-abort", { reason: "no-game-id", asBackup });
    return null;
  }
  const gameId = currentGameId;
  if (recordedStatsMatch.gameId === gameId) {
    if (recordedStatsMatch.matchId) return recordedStatsMatch.matchId;
    if (recordedStatsMatch.inFlight) return recordedStatsMatch.inFlight;
  }
  const run = (async () => {
    if (asBackup) {
      // 勝者が既に登録していれば何もしない（二重登録＝対戦数の二重カウントを防ぐ）。
      const existing = await fetchMyRecentMatchId(STATS_RECENT_WINDOW_MS);
      if (existing) {
        logAction("diag-stats-backup-skip", { matchId: existing });
        return existing;
      }
      logAction("diag-stats-backup-record", { winnerSeat });
    } else {
      // 🔴【2026-11-14】ユーザー報告「ぺてぃっとさんが2戦しかしていないのに勝率33%」。
      //   実データを見ると **同じ試合が2行**在った（m_1794642547829 と m_1794642557873＝
      //   **10秒差・同じ顔ぶれ・同じ勝者・同じ所要時間**）。
      //   ⇒ 1勝1敗（50%）であるべきところが 1勝2敗（33%）になっていた。
      //
      //   🔴 二重を防ぐ仕組みは**「バックアップ経路」にしか無かった**。普通の経路の守りは
      //   「この gameId で登録済みか」だけなので、**「もう一度遊ぶ」で gameId が変わると
      //   同じ勝利をもう一度書ける**（報告どおり、その試合はキャンセルされている）。
      //   ⇒ 普通の経路でも**DBを見てから**書く。窓は短くする（連戦を消さないため）。
      // ⚠ 窓を長くすると、同じ顔ぶれの**本物の連戦**を消してしまう。対局は数十分かかるので
      //   3分あれば「今終わった試合の二重」だけを捕まえられる。
      const dup = await fetchMyRecentMatchId(STATS_DUPLICATE_WINDOW_MS);
      if (dup) {
        logAction("diag-stats-duplicate-skip", { matchId: dup, winnerSeat });
        return dup;
      }
    }
    logAction("diag-stats-submit-start", { activePlayers, winnerSeat, asBackup });
    const id = (await submitStatsMatchResult({ activePlayers, winnerSeat, feedback: "" })) || null;
    logAction("diag-stats-submit-done", { matchId: id, recorded: !!id, asBackup });
    return id;
  })().catch((err) => {
    logAction("diag-stats-submit-failed", { message: String(err?.message || err), asBackup });
    console.error("ensureStatsMatchRecorded failed", err);
    return null;
  });
  recordedStatsMatch = { gameId, matchId: null, inFlight: run };
  const id = await run;
  if (recordedStatsMatch.gameId === gameId) recordedStatsMatch = { gameId, matchId: id, inFlight: null };
  return id;
}
// 自分のコメントを紐づける試合IDを解決する。①自分で登録した/ブロードキャストで受け取った
// ②少し待って受け取る ③自分が参加した直近の試合をmatchesから直接引く、の順に試す。
export async function resolveMatchIdForComment(waitMs = 6000) {
  const known = getRecordedStatsMatchId();
  if (known) return known;
  const start = Date.now();
  while (Date.now() - start < waitMs) {
    await new Promise((r) => setTimeout(r, 300));
    const id = getRecordedStatsMatchId();
    if (id) return id;
  }
  return await fetchMyRecentMatchId(STATS_RECENT_WINDOW_MS);
}
// 勝者以外も「勝者が落ちていたら代わりに登録する」保険を持つ（victory.jsから呼ばれる）。
export function scheduleStatsBackupRecord({ activePlayers, winnerSeat }) {
  const gameId = currentGameId;
  setTimeout(() => {
    if (currentGameId !== gameId) return; // 部屋を離れた/別対局に移った
    if (getRecordedStatsMatchId()) return; // 勝者の登録がブロードキャストで届いている
    void ensureStatsMatchRecorded({ activePlayers, winnerSeat, asBackup: true });
  }, STATS_BACKUP_DELAY_MS);
}

// 対戦終了パネル（post-game-panel.js）から、参加者各自が自分のコメントを投稿する。試合への
// 返信(match_feedback_replies)として、自分の戦績プレイヤーIDに紐づけて保存する（ゲストは
// player_id=null＝戦績システム側で「ゲスト」表示）。matchIdは勝者が作成しブロードキャスト
// したもの（onMatchRecordedEvents）。
// userIdから戦績プレイヤーIDを引く（無ければnull）。
async function lookupStatsPlayerId(userId) {
  if (!userId) return null;
  try {
    const { data } = await client.from("players").select("id").eq("user_id", userId).maybeSingle();
    return data?.id ?? null;
  } catch (err) {
    return null;
  }
}

// 返信IDを (試合ID × プレイヤー) で決定的にする（#45）。同じコメントを「本人が直接投稿」する経路と
// 「勝者が代理投稿」する経路の両方が走っても、同じIDになるためPK重複で片方が弾かれ、二重投稿に
// ならない（upsert ignoreDuplicates）。プレイヤーID不明（ゲスト）は決定的にできないのでランダム。
function deterministicReplyId(matchId, playerId) {
  return playerId ? `r_${matchId}_${playerId}` : `r_${matchId}_g_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

async function insertMatchReply(matchId, playerId, text) {
  const { error } = await client.from("match_feedback_replies").upsert(
    {
      id: deterministicReplyId(matchId, playerId),
      match_id: matchId,
      player_id: playerId,
      comment: text,
      created_at: Date.now(),
    },
    { onConflict: "id", ignoreDuplicates: true }
  );
  if (error) throw error;
}

// 対戦終了パネル（post-game-panel.js）から、自分のコメントを投稿する（自分の戦績プレイヤーIDに
// 紐づけて match_feedback_replies へ。ゲストは player_id=null）。matchIdは勝者が作成したもの。
export async function submitMatchComment(matchId, comment) {
  if (!client || !matchId) return;
  const text = (comment || "").trim();
  if (!text) return;
  const playerId = cachedUser && !cachedUser.is_anonymous ? await lookupStatsPlayerId(cachedUser.id) : null;
  await insertMatchReply(matchId, playerId, text);
}

// #45: 敗者のコメントを、matchIdを確実に持っている勝者が“代理投稿”する経路（敗者からの
// ブロードキャストを受けて呼ぶ）。seatの戦績プレイヤーIDを解決して紐づける。決定的IDにより、
// 敗者本人の直接投稿と重複してもPK重複で弾かれ二重にならない。
export async function submitMatchCommentForSeat(matchId, seat, comment) {
  if (!client || !matchId) return;
  const text = (comment || "").trim();
  if (!text) return;
  const identity = getSyncedIdentity(seat);
  const playerId = await lookupStatsPlayerId(identity?.userId);
  await insertMatchReply(matchId, playerId, text);
}

// 敗者→勝者へコメントを中継する（#45）。勝者側（matchId所持）が submitMatchCommentForSeat で投稿する。
let matchCommentEventListeners = [];
export function onMatchCommentEvents(fn) {
  matchCommentEventListeners.push(fn);
  return () => {
    matchCommentEventListeners = matchCommentEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastMatchComment(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "match_comment", payload });
  }
}

// 不具合#42: 敗者は勝者からの match_recorded ブロードキャストで試合IDを受け取るが、Realtime
// broadcast は取りこぼし得る（実機で「Realtime send() is automatically falling back to REST API」
// の警告あり）。取りこぼすと waitForMatchId が8秒で諦め、コメントが黙って捨てられていた。
// フォールバックとして、自分の戦績プレイヤーIDを含む直近（数分以内）の試合を matches から
// 直接引いて試合IDを得る（勝者が作った試合行は members に全員のIDを含む）。ゲスト/未ログインは
// プレイヤーIDが無いため対象外（従来どおりブロードキャスト頼み）。
export async function fetchMyRecentMatchId(windowMs = 30 * 60 * 1000) {
  if (!client) return null;
  // cachedUserが未設定のこともあるので getCurrentUser でも補う（#45: フォールバックが常に失敗して
  // いた一因の可能性）。
  let user = cachedUser;
  if (!user) {
    try {
      user = await getCurrentUser();
    } catch {
      user = null;
    }
  }
  if (!user || user.is_anonymous) return null;
  const playerId = await lookupStatsPlayerId(user.id);
  if (!playerId) return null;
  // 既定は直近30分以内（クロックずれ・投稿までの時間に余裕を持たせる）。同じ部屋で連戦
  // （もう一度遊ぶ）すると同じ顔ぶれの試合が複数並ぶため、「今終わった試合か」を確かめたい
  // 用途では呼び出し側が短い窓を指定する（ensureStatsMatchRecordedのバックアップ判定など）。
  const cutoff = Date.now() - windowMs;
  try {
    const { data, error } = await client
      .from("matches")
      .select("id, created_at")
      .contains("members", [playerId])
      .gte("created_at", cutoff)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error || !data || data.length === 0) return null;
    return data[0].id;
  } catch (err) {
    return null;
  }
}

// 勝者が試合を記録して作成した試合IDの通知（match_recorded）。敗者側は自分のコメントを
// この試合IDに紐づけるために待ち受ける。
let matchRecordedListeners = [];
export function onMatchRecordedEvents(fn) {
  matchRecordedListeners.push(fn);
  return () => {
    matchRecordedListeners = matchRecordedListeners.filter((f) => f !== fn);
  };
}

// ユーザー要望「オンラインで部屋を作ったら、入室してきた相手がCBDの順に（＝2人だけなら
// 対面のCに）リアルタイムで着席していくようにしたい」への対応。本当の対局用の座席は
// 引き続きゲーム開始時（so7-apply-action Edge FunctionのBOOTSTRAP_GAME）にランダムで
// 決まる（このマッピングとは無関係）が、それより前の待機中は誰にも座席(seat列)が
// 割り当てられていないため、盤面周囲のアバター表示（buildPlayerZone、player-identity.js
// 経由でこのrosterを参照する）が空のままだった。ここでは「本当の座席がまだ無い間だけ」、
// 入室時刻(joined_at)順に仮の座席を割り当てて見た目上だけ着席させる。自分自身は含めない
// （自分の名前・アバターは常にローカルの値がそのまま使われるため、rosterに乗せる必要が
// 無い）。C（自分の対面）→B（左）→D（右）の順で埋める。
const PREVIEW_SEAT_ORDER = ["C", "B", "D"];

// 駒装飾と軌跡の列（続き1233・1241）。無い環境では、1度断られた列は聞かない（新しい列から順に外す）。
const 足した列 = [", piece_deco", ", piece_trail"];
/** プロフィールの駒装飾。undefined＝分からない（列が無い・通信できない・まだ1度も選んでいない）、""＝なし */
export async function fetchMyPieceDeco() {
  if (!cachedUser) return undefined;
  const { data, error } = await client.from("so7_user_profiles").select("piece_deco").eq("user_id", cachedUser.id).maybeSingle();
  return error ? undefined : data?.piece_deco ?? undefined;
}

/** プロフィールの駒の軌跡。返す物の意味は上と同じ */
export async function fetchMyPieceTrail() {
  if (!cachedUser) return undefined;
  const { data, error } = await client.from("so7_user_profiles").select("piece_trail").eq("user_id", cachedUser.id).maybeSingle();
  return error ? undefined : data?.piece_trail ?? undefined;
}

async function updateIdentityRoster(gameId) {
  const 席を読む = (列) =>
    client.from("so7_game_seats").select("seat, user_id, display_name, avatar, piece_skin_index, pet_index, card_back_set_index, joined_at" + 列).eq("game_id", gameId).order("joined_at", { ascending: true });
  let { data: seatRows, error } = await 席を読む(足した列.join(""));
  while (error?.code === "42703" && 足した列.length) {
    足した列.pop();
    ({ data: seatRows, error } = await 席を読む(足した列.join("")));
  }
  if (error) {
    // pet_indexカラムがまだ追加されていない環境（SQLマイグレーション未適用）ではここで
    // undefined columnエラーになるので、pet_index無しで取り直す（ペット同期は列追加後に自動で有効化）。
    ({ data: seatRows, error } = await client
      .from("so7_game_seats")
      .select("seat, user_id, display_name, avatar, piece_skin_index, joined_at")
      .eq("game_id", gameId)
      .order("joined_at", { ascending: true }));
    if (error) throw error;
  }
  const nextRoster = {};
  const unseatedOthers = [];
  for (const r of seatRows ?? []) {
    if (r.seat) {
      nextRoster[r.seat] = {
        name: r.display_name || null,
        avatar: r.avatar || null,
        pieceSkinIndex: r.piece_skin_index ?? 0,
        petIndex: typeof r.pet_index === "number" ? r.pet_index : null,
        pieceDeco: r.piece_deco || null,
        pieceTrail: r.piece_trail || null,
        cardBackSetIndex: typeof r.card_back_set_index === "number" ? r.card_back_set_index : null,
        userId: r.user_id,
      };
      if (cachedUser && r.user_id === cachedUser.id) currentSeat = r.seat;
    } else if (!cachedUser || r.user_id !== cachedUser.id) {
      unseatedOthers.push(r);
    }
  }
  unseatedOthers.forEach((r, i) => {
    const previewSeat = PREVIEW_SEAT_ORDER[i];
    if (!previewSeat || nextRoster[previewSeat]) return; // 既に本座席が決まっている枠は上書きしない
    nextRoster[previewSeat] = {
      name: r.display_name || null,
      avatar: r.avatar || null,
      pieceSkinIndex: r.piece_skin_index ?? 0,
      petIndex: typeof r.pet_index === "number" ? r.pet_index : null,
      pieceDeco: r.piece_deco || null,
      pieceTrail: r.piece_trail || null,
      userId: r.user_id,
    };
  });
  roster = nextRoster;
  for (const fn of rosterChangeListeners) fn();
}

/** 【続き1242】この対戦の間だけの駒装飾・軌跡（マイデッキの物）を、自分の席の行にだけ書く。プロフィールは変えない。 */
export async function updateMySeatLook({ pieceDeco = null, pieceTrail = null } = {}) {
  if (!cachedUser || !currentGameId) return;
  const patch = {};
  if (typeof pieceDeco === "string") patch.piece_deco = pieceDeco;
  if (typeof pieceTrail === "string") patch.piece_trail = pieceTrail;
  if (!Object.keys(patch).length) return;
  const { error } = await client.from("so7_game_seats").update(patch).eq("game_id", currentGameId).eq("user_id", cachedUser.id);
  if (error) throw error;
  if (currentSeat && roster[currentSeat]) Object.assign(roster[currentSeat], "piece_deco" in patch ? { pieceDeco: pieceDeco || null } : {}, "piece_trail" in patch ? { pieceTrail: pieceTrail || null } : {});
if (broadcastChannel) broadcastChannel.send({ type: "broadcast", event: "identity_changed", payload: {} });
}

// 名前・アバター・駒スキンは隠すべき情報ではないため、so7-apply-action Edge Functionを
// 経由させず、joinRoom()と同じ「クライアントから直接テーブルへ書き込む」パターンを踏襲する。
export async function updateMyIdentity({ name, avatar, pieceSkinIndex, petIndex, pieceDeco, pieceTrail } = {}) {
  return withLog("プレイヤー情報の更新", async () => {
    const user = await getCurrentUser();
    if (!user) return;
    const patch = {};
    if (name !== undefined) patch.display_name = name;
    if (avatar !== undefined) patch.avatar = avatar;
    if (pieceSkinIndex !== undefined) patch.piece_skin_index = pieceSkinIndex;
    if (petIndex !== undefined) patch.pet_index = petIndex;
    if (pieceDeco !== undefined) patch.piece_deco = pieceDeco ?? ""; // 必ず単独で送る（列が無い環境で、ほかの更新を巻き込まない）
    if (pieceTrail !== undefined) patch.piece_trail = pieceTrail ?? ""; // これも単独で送る
    if (Object.keys(patch).length === 0) return;

    // ユーザーごとの永続プロフィールへは、部屋に入っているかどうかに関わらず常に反映する
    // （ゲームをまたいで名前/アバター/駒スキンを覚えておくため）。以前はcurrentGameIdが
    // 無いと関数全体が即returnしていたため、部屋に参加する「前」にアバター等を変更しても
    // 実際にはサーバーへ何も送られていなかった——自分の画面には選択が即座に反映されて
    // 見えるため一見成功しているようだが、その後joinRoom()が最初の座席行を作る時点では
    // 永続プロフィールがまだ空/古いままなので、初期値として拾われず、相手プレイヤーには
    // 反映されない（もう一度部屋の中で選び直すと初めて動く、というユーザー報告の原因）。
    const { error: profileErr } = await client
      .from("so7_user_profiles")
      .upsert({ user_id: user.id, ...patch, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (profileErr) console.error("so7_user_profiles upsert failed", profileErr);

    if (!currentGameId) return; // 部屋に入っていない間はso7_game_seats側の更新は対象外

    const { error } = await client
      .from("so7_game_seats")
      .update(patch)
      .eq("game_id", currentGameId)
      .eq("user_id", user.id);
    if (error) throw error;

    // 自分のローカルキャッシュにも即座に反映（次の再取得を待たなくても自分の画面には
    // すぐ反映されるように）。
    if (currentSeat) {
      roster[currentSeat] = {
        ...(roster[currentSeat] ?? { userId: user.id }),
        ...(name !== undefined ? { name } : {}),
        ...(avatar !== undefined ? { avatar } : {}),
        ...(pieceSkinIndex !== undefined ? { pieceSkinIndex } : {}),
        ...(petIndex !== undefined ? { petIndex } : {}),
        ...(pieceDeco !== undefined ? { pieceDeco } : {}),
        ...(pieceTrail !== undefined ? { pieceTrail } : {}),
      };
    }

    // ユーザー要望「戦績システムとの同期を自動でリアルタイムに」。名前/アバターを変えた瞬間に、
    // 既に連携済み（戦績システムにプレイヤー行がある）なら、その行の名前/アバターも即座に更新する
    // （手動の「同期する」ボタンを不要にする）。まだ連携していない人には何も作らない＝勝手に登録
    // しない（登録は従来どおり対局開始・勝利時のみ）。同期失敗しても他の処理には影響させない。
    if (name !== undefined || avatar !== undefined) {
      autoSyncStatsIdentity({ name, avatar }).catch((err) => console.error("autoSyncStatsIdentity failed", err));
    }

    // 他クライアントへ速やかに伝える（盤面のstate_changedとは無関係の情報のため別イベント名
    // にする。次の何らかの操作を待たずに、名前変更等がすぐ他プレイヤーへ伝わるようにする）。
    if (broadcastChannel) {
      broadcastChannel.send({ type: "broadcast", event: "identity_changed", payload: {} });
    }
  });
}

// 名前・アバターを変更した瞬間の「戦績システムへの自動同期」（ユーザー要望）。既に連携済みの
// プレイヤー行がある場合だけ、その行の名前/アバターを更新する（未連携なら何もしない＝勝手に
// 新規登録はしない。登録は startGame/victory 時のみ）。ゲスト（匿名）も対象外。
async function autoSyncStatsIdentity({ name, avatar } = {}) {
  if (!client || !cachedUser || cachedUser.is_anonymous) return;
  if (name === undefined && avatar === undefined) return;
  const { data: existing, error } = await client.from("players").select("id").eq("user_id", cachedUser.id).maybeSingle();
  if (error || !existing) return; // 未連携なら何もしない
  const patch = {};
  if (name !== undefined && name) patch.name = name;
  // ハマりどころ（続き300で修正）: ここだけ resolveAvatarForStats を通しておらず、
  // 「記憶を失った青年」("protagonist")・「託された者たち」("entrusted")のセンチネル値が
  // そのまま絶対URL化されて .../protagonist という実在しない画像URLを戦績システムへ
  // 書き込んでいた（対局登録側は c3331db で修正済みだったが、この即時同期の経路が
  // 取り残されていた）。同じ解決関数を通してから絶対URLにする。
  if (avatar !== undefined && avatar) {
    const resolved = resolveAvatarForStats(getSelfSeat(), avatar);
    if (resolved) patch.avatar_url = new URL(resolved, window.location.href).href;
  }
  if (Object.keys(patch).length === 0) return;
  const { error: updErr } = await client.from("players").update(patch).eq("id", existing.id);
  if (updErr) throw updErr;
}

// so7_games・so7_game_tokens_visible・so7_game_piles_visibleを取得し、state.jsの
// getState()と同じ形に組み直してhydrateState()へ渡す。DRAW_FROM_PILEの応答に含まれる
// revealedCardIdはここでは扱わない（呼び出し元がcallAction()の戻り値から直接使う）。
// 戻り時ガード用（上記 fetchAndHydrate 参照）。main.js が「この対局は終了しました」の通知＋ホーム
// 遷移を登録する。onGameGone は後始末(leaveGame)が終わった後に呼ばれる。
let gameGoneHandler = null;
let gameGoneInFlight = false;
export function registerGameGoneHandler(fn) {
  gameGoneHandler = fn;
}

export async function fetchAndHydrate(gameId) {
  return withLog("状態の取得", async () => {
    // 観戦中は参加者しか読めない *_visible ビューではなく、観戦用ビューから読む
    // （supabase_setup_spectate.sql）。all＝全公開のgod-view、public＝マスク済み（公開情報のみ）。
    const tokensView = spectating ? (spectateMode === "all" ? "so7_game_tokens_all" : "so7_game_tokens_spectate") : "so7_game_tokens_visible";
    const pilesView = spectating ? (spectateMode === "all" ? "so7_game_piles_all" : "so7_game_piles_spectate") : "so7_game_piles_visible";
    const [
      { data: gameRow, error: gameErr },
      { data: tokenRows, error: tokenErr },
      { data: pileRows, error: pileErr },
    ] = await Promise.all([
      client.from("so7_games").select("*").eq("id", gameId).maybeSingle(),
      client.from(tokensView).select("*").eq("game_id", gameId).order("order_index", { ascending: true }),
      client.from(pilesView).select("*").eq("game_id", gameId),
      // 参加時点では自分の座席がまだ決まっていない（null）。「ゲームを開始する」が押されて
      // Edge Function側でランダムに割り当てられた後、この取得のたびに拾い直すことで
      // 自分の座席を知る（実際に割り当てが反映されるのはBroadcast経由でこの関数が
      // 再度呼ばれた時）。座席ロスター（名前・アバター・駒スキン含む全座席分）も同時に
      // 更新する。
      updateIdentityRoster(gameId),
    ]);
    if (gameErr) throw gameErr;
    if (tokenErr) throw tokenErr;
    if (pileErr) throw pileErr;
    if (!gameRow) {
      // 戻り時ガード（ユーザー要望2026-08-14）: 自分が参加中の対局の行がサーバーから消えている
      // ＝掃除(so7_cleanup_stale_rooms、全座席が30分非アクティブ)等で部屋ごと削除された。黙って
      // 古い盤面のまま固まらせず、後始末してから「この対局は終了しました」と知らせてホームへ戻す。
      // gameErrはthrow済みなのでここは「行が本当に無い（クリーンなnot-found）」＝一時エラーではない。
      // 観戦中や、まだ現在の対局でないgameId（別部屋の先読み等）では発火しない。leaveGameが
      // currentGameIdをnullにするので多重発火もしない。
      if (!spectating && gameId && gameId === currentGameId && !gameGoneInFlight) {
        gameGoneInFlight = true;
        try {
          await leaveGame();
        } finally {
          gameGoneInFlight = false;
        }
        gameGoneHandler?.();
      }
      return;
    }

    const tokens = (tokenRows ?? []).map((r) => {
      const location =
        r.zone === "cell"
          ? { zone: "cell", row: r.row, col: r.col }
          : r.zone === "lock"
          ? { zone: "lock", side: r.side, index: r.idx }
          : r.zone === "publicDraw"
          ? { zone: "publicDraw", player: r.hand_player }
          : { zone: "hand", player: r.hand_player };
      const token = { id: r.token_id, kind: r.kind, location };
      // 続き60のarrivalSuppressed（試練の儀式・マスチェンジ等「到達効果を得ない」移動の
      // 目印、remote-move-animator.jsが参照）。kind問わず持ち得る汎用フラグ
      // （state.jsのMOVE_TOKENケースと同じ扱い）なので、card/pieceどちらの分岐にも
      // 依らずここで拾う。
      if (r.arrival_suppressed) token.arrivalSuppressed = true;
      // マイデッキ戦フェーズ5: 所有者の印（so7_game_tokens_visibleがマスクせず公開）。
      // これがある札は、裏向き（cardId不明）でも所有者の裏面で描画する（描画側で参照）。
      if (r.my_deck_owner) token.myDeckOwner = r.my_deck_owner;
      if (r.kind === "card") {
        token.cardId = r.card_id; // 見えない場合はnull（buildFlatCard等はcardId未確定の描画に
        // 対応していないため、この最小構成では「隠れているカードの見た目」の描画は
        // 次回以降の課題として明記する）。
        token.faceUp = r.face_up;
        if (r.reveal_source) token.revealSource = r.reveal_source;
      } else {
        token.color = r.color;
        token.player = r.piece_player;
      }
      return restorePlacedMark(token);
    });

    const piles = { deck: [], eternal: [], first: [], discard: [] };
    for (const r of pileRows ?? []) {
      piles[r.pile_name] = r.pile_name === "discard" ? r.cards ?? [] : new Array(r.card_count ?? 0).fill(null);
    }

    // hydrateState()より前にsyncedTimerConfigを更新する必要がある。hydrateState()は
    // 内部でnotifyListeners()を同期的に呼び、turn-timer.jsのonStateChangeがその場で
    // isTurnTimerEnabled()（synced優先）を参照するため、後から代入すると「ゲーム開始
    // 直後の最初のhydrateではまだsyncedTimerConfigがnullのまま＝ローカルのadmin設定
    // （デフォルトOFF）にフォールバックしてタイマーが初期化されず、次に何か操作して
    // 2回目のhydrateが起きて初めてsyncedTimerConfigが反映され動き出す」というバグが
    // あった（ユーザー報告: 「オンにしたのにゲーム開始後、何かクリックするまでタイマーが
    // 作動しない」）。
    syncedTimerConfig = gameRow.timer_config ?? null;
    // 0th拡張のテストモード: この対局がどのセットで組まれたかを全クライアントで揃える。
    // 盤面・山札の中身自体はサーバーから届く cardId なので、これは「画面がどのセットの
    // 対局だと思っているか」を合わせるためのもの（次の対局で端末の設定へ戻る）。
    lockCardSetForGame(syncedTimerConfig?.matchRules?.cardSet ?? null);
    currentGameIsRanked = !!gameRow.is_ranked; // #127: ランク対局か（AFKでCPU代替せず敗北にするため）
    // 放置敗北等で結果反映済みのランク対局に復帰した時の勝敗表示用（2026-08-18）。
    currentRankedResult = { applied: !!gameRow.ranked_result_applied, winnerSeat: gameRow.ranked_winner_seat ?? null };
    // ユーザー要望（続き102）「疑似CPUモードが適用されない原因をアクションログで
    // 確認できるようにしてほしい」。この対局のtimerConfig（サーバーからの受信値、
    // 疑似CPUモードの有効/無効を含む）を記録し、後から「サーバーから正しい値が
    // 届いているか」を確認できるようにする。値が変わった時だけ記録し（毎回の
    // fetchAndHydrateで同じ値を繰り返し記録するとログが埋まってしまうため）、
    // ログが埋まらないようにする。
    if (JSON.stringify(syncedTimerConfig) !== lastLoggedTimerConfigJson) {
      lastLoggedTimerConfigJson = JSON.stringify(syncedTimerConfig);
      logAction("diag-pseudo-cpu", { phase: "syncedTimerConfig-received", timerConfig: syncedTimerConfig });
    }
    // タイマーオン/オフのロックアウト管理（続き64）。pendingTimerToggle自体は
    // pendingFinalLock/pendingContactと同じくhydrateState()経由でstate.jsのGameStateに
    // 含めるが、timer_toggle_reject_streakはtimer_configと同じく「クライアントの
    // ローカル判定にしか使わない公開情報」のため、syncedTimerConfigと同じ扱いで
    // このモジュールのローカル変数に留める。
    syncedTimerToggleRejectStreak = gameRow.timer_toggle_reject_streak ?? {};
    const activePlayersList = gameRow.active_players ?? [];
    // 【2026-09-21・ユーザー要望「観戦者は完全にゲームに関与しないように」】同時入室などで
    // 座席をもらえないまま対局が始まってしまった人は、ここで観戦へ切り替える。そのままだと
    // getSelfSeat() の「座席が無い時は A」というフォールバックのせいで、本人の画面では
    // **A の視点・A の手札が自分のもののように見え**、全員が対象の効果も自分に起きたように
    // 見えてしまう（実際にはサーバー上の対局には一切関与していない）。
    if (!spectating && currentSeat === null && gameRow.turn_player && currentGameId === gameId) {
      spectating = true;
      spectateMode = "public";
      spectateViewSeat = null;
      stopHeartbeat();
      logAction("diag-became-spectator", { gameId, reason: "no_seat_at_start", activePlayers: activePlayersList });
    }
    // 観戦の描画視点（手前に置く座席）を、まだ決まっていなければ参加者の先頭に固定する。
    if (spectating && !spectateViewSeat && activePlayersList.length > 0) {
      spectateViewSeat = activePlayersList[0];
    }
    hydrateState({
      tokens,
      piles,
      activePlayers: activePlayersList,
      turnPlayer: gameRow.turn_player,
      turnNumber: gameRow.turn_number,
      roundNumber: gameRow.round_number,
      startPlayer: gameRow.start_player,
      priorityPlayer: gameRow.priority_player,
      priorityDeadline: gameRow.priority_deadline,
      priorityPhase: gameRow.priority_phase,
      hourglassStock: gameRow.hourglass_stock ?? {},
      // ハマりどころ（ユーザー報告「オンラインで最後のロックの承認拒否モーダルが出ない」）:
      // supabase_setup_so7.sqlのso7_apply_and_commitはpending_final_lockカラムを正しく
      // 読み書きしているが、ここのhydrateState()に渡すオブジェクトにこのフィールドが
      // 抜けていたため、fetchAndHydrate()が呼ばれるたび（自分の操作直後・他プレイヤーの
      // state_changed Broadcast受信時のいずれも）にstate.pendingFinalLockがundefinedへ
      // 上書きされ、final-lock-approval.jsのバナーが常に非表示扱いになっていた。
      pendingFinalLock: gameRow.pending_final_lock ?? null,
      // 接触の承認待ち（ユーザー要望「接触を無効にする効果のカードがあるので承認/拒否
      // モーダルを出す」）。pendingFinalLockと全く同じ理由でここに含める必要がある——
      // hydrateState()はstateを丸ごと置き換えるため、ここで渡し忘れるとfetchAndHydrate()の
      // たびにstate.pendingContactがundefinedへ上書きされ、承認モーダルが常に非表示に
      // なってしまう。
      pendingContact: gameRow.pending_contact ?? null,
      // タイマーオン/オフの承認待ち（続き64）。pendingFinalLock/pendingContactと全く
      // 同じ理由（hydrateState()は丸ごと置き換えのため渡し忘れるとundefinedへ上書き
      // されてしまう）でここに含める必要がある。
      pendingTimerToggle: gameRow.pending_timer_toggle ?? null,
      // 🔴 【2026-11-03・続き658】自動処理モードのオン/オフの承認待ち（続き66）。
      //   **列も・SQLの保存も・Edge Function の読み書きも全部そろっているのに、
      //   ここで渡すのを忘れていた**ので、`state.pendingAutoProcessingToggle` は
      //   fetchAndHydrate のたびに undefined へ上書きされ、**相手の画面に承認モーダルが
      //   一度も出ていなかった**。上の pendingFinalLock / pendingContact の2つのコメントが
      //   警告している穴に、3つ目が落ちていた。
      //   ⚠ 少し上（broadcastAutoProcessingResolved の所）の「サーバー側に同期カラムを
      //     持たない」というコメントは**古い**（続き66 の時点の話で、その後 SQL に
      //     pending_auto_processing_toggle 列が足された）。消さずに注記だけ足してある。
      //   ⇒ 同じ足し忘れは tools/check-hydrate-fields.mjs が毎回見張る。
      pendingAutoProcessingToggle: gameRow.pending_auto_processing_toggle ?? null,
      // 🔴 【#167・続き659】手番プレイヤーが「今どのフェイズまで進んだか」。
      //   これが無いと、再読み込みのたびに**必ずロックフェイズから再開**し、
      //   そのターンに2枚目のロックができてしまう（#167 はここが抜けていて一度も
      //   効いていなかった。列・保存・読み戻しの3点をまとめて足した）。
      turnPhase: gameRow.turn_phase ?? null,
      // マイデッキ戦か（BOOTSTRAP_GAMEでサーバーが確定・対局中は不変）。select("*")なので
      // my_deck_mode列が未追加の環境ではundefined→false（後方互換）。pendingFinalLock等と
      // 同じく、hydrateStateは丸ごと置き換えなので渡し忘れるとundefinedへ上書きされる。
      myDeckMode: gameRow.my_deck_mode ?? false,
    });
    // 🔴【#565・2026-11-11】**「相手の効果が私の画面に反映されない」を読めるようにする。**
    //   報告「相手のワインウェアが私の画面に反映されてない」を調べたが、**自分側のログには
    //   相手の効果は1行も残らない**（効果を走らせるのは相手のクライアントなので当然）。
    //   こちらに残るのは「受け取った状態」だけなのに、その記録が無かった＝**届いたのか、
    //   届いたが描けなかったのかを切り分けられなかった**。
    //   ⚠ 毎回書くと800件のログがすぐ埋まるので、**中身が変わった時だけ**1行残す。
    try {
      const s = getState();
      const 札 = Array.isArray(s.tokens) ? s.tokens.filter((tk) => tk.kind === "card") : [];
      const 指紋 = [s.turnNumber ?? 0, s.turnPlayer ?? "", 札.length, 札.filter((tk) => tk.faceUp).length].join("/");
      if (指紋 !== lastAppliedStateFingerprint) {
        lastAppliedStateFingerprint = 指紋;
        logAction("diag-state-applied", {
          turn: s.turnNumber ?? null,
          turnPlayer: s.turnPlayer ?? null,
          phase: s.turnPhase?.phase ?? null,
          cards: 札.length,
          faceUp: 札.filter((tk) => tk.faceUp).length,
        });
      }
    } catch (err) {
      /* 記録できなくても対局は続ける */
    }
  });
}
// 【#565】直前に書いた「受け取った状態」の指紋。変わった時だけログを残すため。
let lastAppliedStateFingerprint = null;

// ターンタイマー設定（対局開始時に部屋作成者のローカル設定を1回だけ固定したもの）。
// admin.jsの各getterはturn-timer.js側で「オンライン中はこちらを優先」というラップを
// 経由して参照される（admin.js自体はonline.jsをimportしない、循環import回避のため）。
let syncedTimerConfig = null;
export function getSyncedTimerConfig() {
  return syncedTimerConfig;
}
// #127: この対局がランク対局か（so7_games.is_ranked）。ランクではAFKでCPU代替せず敗北にする。
let currentGameIsRanked = false;
export function isRankedGame() {
  return currentGameIsRanked;
}
// 放置敗北などで結果反映済みのランク対局に復帰した時、勝敗を表示するための情報
// （2026-08-18）。fetchAndHydrate のたびに so7_games から拾う。
let currentRankedResult = { applied: false, winnerSeat: null };
export function getRankedResultInfo() {
  return currentRankedResult;
}
// この対局の結果モーダルを既に表示したか（通常勝利＝victory.js／放置敗北＝finishRankedForfeit／
// 復帰時検知＝main.js のいずれかが表示したらマーク）。復帰時検知が二重に出さないための共有ガード。
const rankedResultShownGames = new Set();
export function markRankedResultShown(gameId) {
  if (gameId) rankedResultShownGames.add(gameId);
}
export function isRankedResultShown(gameId) {
  return !!gameId && rankedResultShownGames.has(gameId);
}
// #127: ランク対局でAFK（連続タイムアップしきい値）に達したプレイヤーが放置敗北した合図を、
// 相手クライアントへ配信する（相手は自分の勝ち＋レート反映を見てホームへ戻る）。他のbroadcast
// （effect_reason等）と同じ「状態は変えない見た目だけの合図」パターン。
let rankedForfeitEventListeners = [];
// 【続き456】降参の合図。**サーバー側（Edge Function）には触らない**——状態そのものは
// 変えず「相手が降参した」という合図だけを流し、受け取った側が自分で対局終了の処理を
// 走らせる（match-stats-tracker.js と同じ考え方＝再デプロイが不要）。
// 【2026-09-07】「防いだ！」の演出は、**防いだ本人の画面にしか出ていなかった**。
// 攻めた側と観戦者はこのゲーム一番の見せ場を見られず、文字のモーダルで結果を知るだけ
// だった。状態は変えず**合図だけ**を流し、受け取った側が同じ演出を再生する
//（降参・ranked_forfeit と同じ形＝Edge Function の変更は不要）。
let blockedEventListeners = [];
export function onBlockedEvents(fn) {
  blockedEventListeners.push(fn);
  return () => {
    blockedEventListeners = blockedEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastBlocked(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "blocked", payload });
  }
}
let resignEventListeners = [];
export function onResignEvents(fn) {
  resignEventListeners.push(fn);
  return () => {
    resignEventListeners = resignEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastResign(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "resign", payload });
  }
}
export function onRankedForfeitEvents(fn) {
  rankedForfeitEventListeners.push(fn);
  return () => {
    rankedForfeitEventListeners = rankedForfeitEventListeners.filter((f) => f !== fn);
  };
}
export function broadcastRankedForfeit(payload) {
  if (broadcastChannel) {
    broadcastChannel.send({ type: "broadcast", event: "ranked_forfeit", payload });
  }
}
// diag-pseudo-cpuログの重複記録防止用（続き102）。
let lastLoggedTimerConfigJson = null;

// タイマーオン/オフボタンの3連続却下ロックアウト（続き64）用。座席ごとの連続却下回数。
let syncedTimerToggleRejectStreak = {};
export function getTimerToggleRejectStreak(seat) {
  return syncedTimerToggleRejectStreak[seat] ?? 0;
}

function subscribeToGame(gameId, { announceJoin = false } = {}) {
  if (broadcastChannel) client.removeChannel(broadcastChannel);
  // config.broadcast.self:trueが無いと、Supabase Realtimeのデフォルト（自分が送信した
  // broadcastは自分自身には配信されない）のせいで、identity_changed/priority_changedを
  // 送信した本人のクライアントだけがその場で反映されず、他プレイヤーの操作を待つまで
  // 自分の変更が自分の画面に見えない、という不具合の温床になっていた
  // （優先権譲渡ボタンを押しても自分の基本時間タイマーが止まらない、というユーザー報告の
  // 根本原因の一つ）。state_changedはEdge Function側から送られる別経路のため影響しない。
  broadcastChannel = client
    .channel(`game:${gameId}`, { config: { broadcast: { self: true } } })
    .on("broadcast", { event: "state_changed" }, ({ payload }) => {
      // ゲート侵攻ボーナスが発生した場合、そのイベントで動いたトークンidを
      // fetchAndHydrate()（＝内部のhydrateState()、ひいてはremote-move-animator.jsの
      // 差分検知）より前にmarkSelfHandledしておく。ゲート侵攻の通知は
      // gate-invasion-modal.js側が専用の中央モーダルで既に案内するため、汎用の差分検知に
      // よる二重の演出・通知（右下トースト等）を防ぐ。fetchAndHydrate()のthen()の後で
      // マークしても、その時点で既にhydrateState()（＝差分検知）は完了してしまっている
      // ため遅い——ここで先にマークする必要がある。
      if (payload?.gateInvasionEvents?.length) {
        const ids = [];
        for (const ev of payload.gateInvasionEvents) {
          ids.push(...(ev.stolenTokenIds ?? []));
          ids.push(...(ev.bumpedCards ?? []).map((b) => b.tokenId));
          ids.push(...(ev.gateCards ?? []).map((g) => g.tokenId));
        }
        markSelfHandled(ids);
        // ユーザー要望「ゲート侵攻で奪われた側のモーダルに、奪われたカードを一覧で出したい」。
        // 奪われるカードは本来「非公開情報」でサーバーは攻撃者にしかcardIdを送らないが、
        // 奪われた本人は元々自分の手札を知っているため開示してよい。手札からカードが抜かれる
        // 前（fetchAndHydrate前）の今のローカルstateなら、自分が奪われた側の時に stolenTokenIds を
        // 自分の手札のcardIdへ解決できる。ここで解決してイベントに添え、gate-invasion-modal.jsが
        // 奪われた本人の画面でだけ一覧表示できるようにする（他クライアントには添えない）。
        const preHydrateState = getState();
        // 【2026-09-07】ゲート侵攻の「見た目の据え置き」を、取り直し(fetchAndHydrate)より**前**に
        // 仕掛ける。ここが決定的な境界——これより後（.then()の中）でしか指示を出せなかったのが、
        // 「エターナルが案内より先にロックされて見える」を何度直しても再発していた原因。
        // 取り直しは同期的に描き直しまで走るので、後から隠しても必ず一度は描かれてしまう。
        // すぐ上の markSelfHandled(ids) をここに置いてあるのと、まったく同じ理由。
        try {
          stageGateInvasionRender(payload.gateInvasionEvents, preHydrateState.tokens);
        } catch (err) {
          console.error("stageGateInvasionRender failed", err);
        }
        for (const ev of payload.gateInvasionEvents) {
          if (currentSeat && ev.defender === currentSeat && (ev.stolenTokenIds ?? []).length) {
            ev.defenderStolenCards = ev.stolenTokenIds.map((tid) => {
              const cardId = preHydrateState.tokens.find((t) => t.id === tid)?.cardId ?? null;
              // #162: 奪取儀式の表向き表示用にもローカル保持する（cardId は fetchAndHydrate 後に
              // 攻撃側の手札へ移って自分にはマスクされるため、今のうちに控えておく）。
              if (cardId) gateInvasionStolenCardMap[tid] = cardId;
              return { tokenId: tid, cardId };
            });
          }
        }
        // 続き75診断ログ: ユーザー報告「ゲート侵攻成功時の手札奪う演出、エターナル
        // 獲得演出が作動しなかった」の調査用。サーバー側(so7-apply-action.ts)が
        // gateInvasionEventsを実際に送ってきたかどうかをまず確認できるようにする。
        logAction("diag-gate-invasion-broadcast", {
          count: payload.gateInvasionEvents.length,
          events: payload.gateInvasionEvents.map((ev) => ({
            attacker: ev.attacker,
            defender: ev.defender,
            stolenCount: ev.stolenCount,
            eternalCardId: ev.eternalCardId ?? null,
          })),
        });
      }
      // ユーザー報告「ターン告知がゲート侵攻モーダルと被る」への対応。turnPlayerの変化を
      // 検知するmain.jsのsubscribe()は、下のfetchAndHydrate()内部で同期的に発火するため、
      // このタイミングで「今回の変化にはゲート侵攻イベントが伴うか」を先に知らせておく
      // （isGateInvasionPending参照）。
      pendingGateInvasionEventCount = payload?.gateInvasionEvents?.length ?? 0;
      // 「誰が・何をした結果の変化か」を、この後のhydrateより前に記録しておく
      // （自分自身の操作の「こだま」も他プレイヤーの操作も同じこの経路を通る）。
      if (payload?.actorSeat) {
        setLastActionInfo({ actorSeat: payload.actorSeat, actionType: payload.actionType });
      }
      fetchAndHydrate(gameId)
        .then(() => {
          // 盤面の再取得（自分の手札等、隠し情報の解決に必要）が終わってから通知する。
          if (payload?.gateInvasionEvents?.length) {
            for (const fn of gateInvasionEventListeners) fn(payload.gateInvasionEvents);
          }
          pendingGateInvasionEventCount = 0;
        })
        .catch(() => {
          pendingGateInvasionEventCount = 0;
        });
    })
    // 名前・アバター・駒スキンの変更は盤面のstate_changedとは別イベントで通知される
    // （updateMyIdentity参照）。ロスターだけ取り直し、notifyListeners()でrender()を
    // 促す（トークン等は変わっていないためfetchAndHydrate()丸ごとは呼ばない）。
    .on("broadcast", { event: "identity_changed" }, () => {
      updateIdentityRoster(gameId)
        .then(() => notifyListeners())
        .catch(() => {});
    })
    // 優先権状態（ターンタイマー）の変化。隠す必要の無い情報のため、state_changedと違い
    // 再取得はせず、パッチそのものを直接マージする（updatePriorityState参照）。
    .on("broadcast", { event: "priority_changed" }, ({ payload }) => {
      if (payload?.patch) applyRemotePriorityPatch(payload.patch);
    })
    // 接触のタックル演出開始の合図（broadcastContactTackle参照）。
    .on("broadcast", { event: "contact_tackle" }, ({ payload }) => {
      for (const fn of contactTackleEventListeners) fn(payload);
    })
    // マイデッキ戦: デッキ選択フェイズ開始の合図（broadcastDeckSelectionStart参照）。
    .on("broadcast", { event: "deck_selection_start" }, ({ payload }) => {
      for (const fn of deckSelectionStartListeners) fn(payload);
    })
    // 接触の儀式的ピックの合図2種（broadcastContactApproved/broadcastContactPickResolved参照）。
    .on("broadcast", { event: "contact_approved" }, ({ payload }) => {
      for (const fn of contactApprovedEventListeners) fn(payload);
    })
    .on("broadcast", { event: "contact_pick_resolved" }, ({ payload }) => {
      for (const fn of contactPickResolvedEventListeners) fn(payload);
    })
    // 儀式的ピック中の実況3種（broadcastRitualPickStarted/Hover/Ended参照）。
    .on("broadcast", { event: "ritual_pick_started" }, ({ payload }) => {
      for (const fn of ritualPickStartedEventListeners) fn(payload);
    })
    .on("broadcast", { event: "ritual_pick_hover" }, ({ payload }) => {
      for (const fn of ritualPickHoverEventListeners) fn(payload);
    })
    .on("broadcast", { event: "ritual_pick_ended" }, ({ payload }) => {
      for (const fn of ritualPickEndedEventListeners) fn(payload);
    })
    // 受け取ったカードの通知（broadcastCardReceived参照）。
    .on("broadcast", { event: "card_received" }, ({ payload }) => {
      for (const fn of cardReceivedEventListeners) fn(payload);
    })
    // 手札効果を使用した通知（broadcastHandEffectUse参照）。
    .on("broadcast", { event: "hand_effect_use" }, ({ payload }) => {
      for (const fn of handEffectUseEventListeners) fn(payload);
    })
    // 効果の結果理由モーダルの通知（broadcastEffectReason参照）。
    .on("broadcast", { event: "effect_reason" }, ({ payload }) => {
      for (const fn of effectReasonEventListeners) fn(payload);
    })
    .on("broadcast", { event: "card_scene" }, ({ payload }) => {
      for (const fn of cardSceneListeners) fn(payload);
    })
    // 試練の儀式「踏んだカード」の中央じらしフリップ演出の通知（broadcastSteppedCardReveal参照）。
    .on("broadcast", { event: "stepped_card_reveal" }, ({ payload }) => {
      for (const fn of steppedCardRevealEventListeners) fn(payload);
    })
    // マスチェンジの入れ替え電撃演出の通知（broadcastMassChangeSwap参照）。
    .on("broadcast", { event: "mass_change_swap" }, ({ payload }) => {
      for (const fn of massChangeSwapEventListeners) fn(payload);
    })
    // AFK代行状態の通知（broadcastAfkCpuStatus参照）。
    .on("broadcast", { event: "afk_cpu_status" }, ({ payload }) => {
      for (const fn of afkCpuStatusEventListeners) fn(payload);
    })
    // 敗者→勝者へのコメント中継（broadcastMatchComment参照、#45）。
    .on("broadcast", { event: "match_comment" }, ({ payload }) => {
      for (const fn of matchCommentEventListeners) fn(payload);
    })
    // 相手のフェイズ表示の通知（broadcastPhaseChange参照）。
    .on("broadcast", { event: "phase_change" }, ({ payload }) => {
      for (const fn of phaseChangeEventListeners) fn(payload);
    })
    // 色宣言の通知（broadcastColorsDeclared参照）。
    .on("broadcast", { event: "colors_declared" }, ({ payload }) => {
      for (const fn of colorsDeclaredEventListeners) fn(payload);
    })
    // 対局内スタッツ（接触回数・カード使用枚数）の通知（broadcastMatchStatEvent参照）。
    .on("broadcast", { event: "match_stat" }, ({ payload }) => {
      for (const fn of matchStatEventListeners) fn(payload);
    })
    .on("broadcast", { event: "match_recorded" }, ({ payload }) => {
      // 受け取った試合IDはモジュール側でも覚える（コメント投稿時に全員が同じIDを使えるように）。
      noteRecordedStatsMatchId(payload?.matchId);
      for (const fn of matchRecordedListeners) fn(payload);
    })
    .on("broadcast", { event: "colors_resolved" }, ({ payload }) => {
      for (const fn of colorsResolvedEventListeners) fn(payload);
    })
    .on("broadcast", { event: "auto_processing_resolved" }, ({ payload }) => {
      for (const fn of autoProcessingResolvedEventListeners) fn(payload);
    })
    // 「全員がそれぞれ選ぶ」到達効果の委任2種（broadcastArrivalDelegateRequest/Resolved参照）。
    .on("broadcast", { event: "arrival_delegate_request" }, ({ payload }) => {
      for (const fn of arrivalDelegateRequestEventListeners) fn(payload);
    })
    .on("broadcast", { event: "arrival_delegate_resolved" }, ({ payload }) => {
      for (const fn of arrivalDelegateResolvedEventListeners) fn(payload);
    })
    // マウスカーソル位置の共有（broadcastCursorPosition参照）。
    .on("broadcast", { event: "cursor_position" }, ({ payload }) => {
      for (const fn of cursorPositionEventListeners) fn(payload);
    })
    // 「いつでも使える」割り込みチェックポイントの通知（broadcastAnytimeCheckpoint参照）。
    .on("broadcast", { event: "anytime_checkpoint" }, ({ payload }) => {
      for (const fn of anytimeCheckpointEventListeners) fn(payload);
    })
    .on("broadcast", { event: "anytime_hold" }, ({ payload }) => {
      for (const fn of anytimeHoldEventListeners) fn(payload);
    })
    // エモートの通知（broadcastEmote参照）。
    .on("broadcast", { event: "emote" }, ({ payload }) => {
      for (const fn of emoteEventListeners) fn(payload);
    })
    // #127: 相手がランク対局でAFK放置敗北した合図（broadcastRankedForfeit参照）。
    .on("broadcast", { event: "ranked_forfeit" }, ({ payload }) => {
      for (const fn of rankedForfeitEventListeners) fn(payload);
    })
    // 【続き456】相手が降参した合図（broadcastResign参照）。
    .on("broadcast", { event: "resign" }, ({ payload }) => {
      for (const fn of resignEventListeners) fn(payload);
    })
    // 【2026-09-07】「防いだ！」の合図（broadcastBlocked参照）。
    .on("broadcast", { event: "blocked" }, ({ payload }) => {
      for (const fn of blockedEventListeners) fn(payload);
    })
    // 不具合報告時のログ収集要求／応答（broadcastBugLogRequest/Response参照）。
    .on("broadcast", { event: "bug_log_request" }, ({ payload }) => {
      for (const fn of bugLogRequestEventListeners) fn(payload);
    })
    .on("broadcast", { event: "bug_log_response" }, ({ payload }) => {
      for (const fn of bugLogResponseEventListeners) fn(payload);
    })
    .subscribe((status) => {
      // 不具合#77診断: スマホで「何度も通信が切れてタイトルに戻る」の原因追跡用に、
      // Realtimeチャンネルの状態遷移（SUBSCRIBED/CHANNEL_ERROR/TIMED_OUT/CLOSED）を記録する。
      // 次の不具合報告のログで、切断の種類・頻度・再購読の有無が分かる。挙動は変えない。
      if (status !== "SUBSCRIBED") logAction("diag-realtime", { status, gameId });
      // 🔴【#921・続き947】**記録するだけでなく、遊んでいる人にも伝える。**
      //   報告 #921 では、ここで CHANNEL_ERROR が出てから**92秒間、盤面が1度も更新されず**、
      //   それでも画面は**何も言わなかった**（上の説明の「挙動は変えない」がそれ）。
      //   遊ぶ人から見れば「カードの効果が反映されない／ボタンが押せない」＝壊れたとしか見えない。
      //   ⚠ 知らせるだけで、操作は一切妨げない（指も食べない）。6秒続いた時だけ出す。
      noteRealtimeStatus(status);
      // 🔴【続き949】落ちている間は盤面の取り直しを速める（5秒 → 2秒）。
      //   ⚠ CLOSED は部屋を出る時にも来るので「落ちている」に数えない（止める方は
      //     stopGameResync が受け持つ）。
      if (status === "SUBSCRIBED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        noteRealtimeHealthy(status === "SUBSCRIBED");
      }
      // ユーザー要望「部屋に入ってきたら、待機中の他メンバーにもリアルタイムで（＝
      // 相手側が何か操作するのを待たずに）伝わってほしい」への対応。channel購読が
      // 実際に確立してから送らないと、.subscribe()呼び出し直後はまだサーバー側の
      // ハンドシェイクが終わっておらず、送信したbroadcastが届かないことがあるため
      // （SUBSCRIBEDコールバックを待つのが公式に推奨される送信タイミング）。
      if (status === "SUBSCRIBED" && announceJoin) {
        broadcastChannel.send({ type: "broadcast", event: "identity_changed", payload: {} });
      }
    });
  setOnlineMode(true);
  // 【2026-09-21・ユーザー要望「観戦者は完全にゲームに関与しないように」】
  // アクション送信は callAction の先頭で既に止めてあるが、ブロードキャスト（「相手が選んだ」の
  // 返事・各種承認・エモート・カーソル等）は素通りしていた。観戦者の画面にも「全員が選ぶ」
  // 効果の選択が出てしまい（getSelfSeat()は観戦中「見ている席」を返すため）、その答えが本物の
  // プレイヤーより先に届き得た。個々の送信箇所（30か所以上）を直すより漏れが無いので、
  // チャンネルの送信口1か所で塞ぐ。不具合ログのやりとりだけは対局に影響しないので通す。
  const rawBroadcastSend = broadcastChannel.send.bind(broadcastChannel);
  // 🔴【#798・続き820】**同じ出来事は1回しか書かない。**
  //   報告「観戦にはいったらうまく試合が始まりませんでした」を調べようとしたら、
  //   行動ログの末尾が `diag-spectator-blocked` ばかり **548件**で、
  //   **全部 `cursor_position`**（マウスの位置＝毎秒何回も送る）だった。
  //   行動ログは巻き取り式なので、**肝心の「なぜ始まらなかったか」が流れて消えていた**。
  //   ＝**記録が調査を潰していた。**
  //   ⇒ 種類ごとに1回だけ書く。2回目からは数えるだけで、次に別の種類を書く時に添える。
  const 塞いだ数 = new Map();
  broadcastChannel.send = (msg) => {
    if (spectating && !SPECTATOR_ALLOWED_BROADCASTS.has(msg?.event)) {
      const 種類 = msg?.event ?? "null";
      const 前 = 塞いだ数.get(種類) || 0;
      塞いだ数.set(種類, 前 + 1);
      if (前 === 0) logAction("diag-spectator-blocked", { event: 種類, 以後は数えるだけ: true });
      return Promise.resolve("ok");
    }
    return rawBroadcastSend(msg);
  };
  // 🔴【続き756】**手番が渡った後に、次の人へ知らせる。**
  //   オンラインで手番が渡るのは state.js の NEXT_TURN だけなので、ここで包めば
  //   「手番を終えた本人の端末」からだけ1回送られる（入口を1つに保つ＝続き698 の教訓）。
  //   ⚠ 投げっぱなし（await しない）。通知の往復でターンの受け渡しを遅らせない。
  setOnlineTransport(async (action) => {
    const data = await callAction(action);
    if (action && action.type === "NEXT_TURN") {
      const g = currentGameId;
      void 手番が回ったことを知らせる(g);
    }
    return data;
  });
  setPriorityTransport(updatePriorityState);
  // fetchAndHydrate()（ネットワーク往復あり）を待たず、この場で即座に再描画を強制する。
  // これが無いと、部屋に参加した直後のわずかな間だけ、まだisOnlineMode()が反映される前の
  // 画面（セットアップウィザード等のローカル専用ボタンがまだ押せる状態）が残ってしまう。
  notifyListeners();
  fetchAndHydrate(gameId).catch(() => {});
  // 不具合#146: 待機中も対局中も低頻度で再同期し、Realtime劣化で届かなかった
  // ブロードキャスト（特に対局開始）を必ず数秒で追いつく安全網（startGameResync参照）。
  startGameResync(gameId);
}

// --- 全員へのお知らせ（ユーザー要望2026-09-02「テスターに連絡したい」）------------------
// 管理者が管理者ダッシュボードから投稿し、プレイヤーがホーム画面を開いた時に一度だけ出す。
// テーブルは so7_announcements（supabase_setup_so7.sql。読みは全員、書きは管理者だけ）。
// SQL未実行でも「取得に失敗して何も出ない」だけで、アプリは今まで通り動く。

// お知らせが「今」掲載期間内かどうか（starts_at/ends_atはどちらもnull可＝制限なし）。
// 管理者ダッシュボードの一覧でも同じ判定を使えるようexportする。
export function isAnnouncementActive(a, now = Date.now()) {
  if (!a) return false;
  if (a.starts_at && new Date(a.starts_at).getTime() > now) return false;
  if (a.ends_at && new Date(a.ends_at).getTime() < now) return false;
  return true;
}

// 最新の「公開中かつ掲載期間内」のお知らせを1件。無ければ null。
export async function fetchLatestAnnouncement() {
  if (!client) return null;
  try {
    // 掲載期間（starts_at / ends_at、どちらもnull可＝制限なし）で絞る。ユーザー要望
    // 2026-09-02「期間を過ぎていたら、初めて開いた人にも出さない」。期間外のものは
    // 返さないので、まだ読んでいない人にも出ない。
    // 絞り込みはSQL側でやらずJS側で行う（PostgRESTの or= を2つ重ねるとAND/ORの解釈が
    // 分かりにくく事故りやすいため。件数はたかが知れているので新しい方から数件見れば足りる）。
    const { data, error } = await client
      .from("so7_announcements")
      .select("id, title, body, created_at, starts_at, ends_at")
      .eq("published", true)
      .order("id", { ascending: false })
      .limit(10);
    if (error) return null; // テーブル未作成・未ログイン等。静かに何も出さない。
    return (data ?? []).find((a) => isAnnouncementActive(a)) ?? null;
  } catch (err) {
    return null;
  }
}

// 管理者ダッシュボード用: 一覧（公開停止中も含む）。
export async function fetchAnnouncements(limit = 30) {
  if (!client) return [];
  const { data, error } = await client
    .from("so7_announcements")
    .select("id, title, body, published, created_at, starts_at, ends_at")
    .order("id", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("fetchAnnouncements failed", error);
    return [];
  }
  return data ?? [];
}

// 管理者ダッシュボード用: 投稿する。
export async function postAnnouncement({ title, body, startsAt = null, endsAt = null }) {
  if (!client) throw new Error("not_online");
  const { error } = await client.from("so7_announcements").insert({
    title: title ?? "",
    body: body ?? "",
    starts_at: startsAt || null, // 空欄なら「制限なし」
    ends_at: endsAt || null,
    created_by: cachedUser?.id ?? null,
  });
  if (error) throw error;
}

// 管理者ダッシュボード用: 公開/停止の切り替え。
export async function setAnnouncementPublished(id, published) {
  if (!client) throw new Error("not_online");
  const { data, error } = await client
    .from("so7_announcements")
    .update({ published: !!published })
    .eq("id", id)
    .select("id");
  if (error) throw error;
  // RLSでUPDATEポリシーが無いと「エラー無し・0件更新」で静かに失敗する（姉妹リポジトリで
  // 実際に踏んだ罠）。0件なら呼び出し側が気づけるように投げる。
  if (!data || data.length === 0) throw new Error("no_rows_updated");
}

// 管理者ダッシュボード用: 削除する。
export async function deleteAnnouncement(id) {
  if (!client) throw new Error("not_online");
  const { data, error } = await client.from("so7_announcements").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new Error("no_rows_deleted");
}

// --- フレンド機能（2026-09-04、ユーザー要望）-----------------------------------------
// 申請は「一度でも対戦した相手」に対してだけ出す（対戦終了パネル／マイページの
// 「最近対戦した人」）。ゲスト（匿名ログイン）は対象外——アカウントが残らないため。
// データとサーバー側の関数は supabase_setup_so7.sql の「フレンド機能」を参照。

// 「今アプリを開いている」とみなす時間。so7_user_profiles.last_seen_at は
// ログイン中2分おきに更新されるので、その倍を少し超える程度にしておく。
const FRIEND_ONLINE_WINDOW_MS = 5 * 60 * 1000;
export function isFriendOnline(lastSeenAt) {
  if (!lastSeenAt) return false;
  const t = new Date(lastSeenAt).getTime();
  return Number.isFinite(t) && Date.now() - t < FRIEND_ONLINE_WINDOW_MS;
}

// フレンド一覧（成立・申請中・受信した申請）。相手の表示名・アバター・最終アクセスつき。
export async function fetchFriends() {
  if (!client || !cachedUser || cachedUser.is_anonymous) return [];
  try {
    const { data, error } = await client.rpc("so7_get_friends");
    if (error) throw error;
    return (data ?? []).map((r) => ({
      userId: r.friend_id,
      status: r.status,
      direction: r.direction, // mutual / outgoing / incoming
      name: r.display_name || null,
      avatar: r.avatar || null,
      lastSeenAt: r.last_seen_at || null,
      online: isFriendOnline(r.last_seen_at),
      createdAt: r.created_at || null, // フレンドになった日（記念日に使う）
      // 🔴【続き1120】相手がセヴンを始めた日。**古いサーバーにはこの列が無い**ので null に
      //   なるだけ——その時は登録記念日が出ないだけで、フレンド記念日は今までどおり出る。
      joinedAt: r.joined_at || null,
    }));
  } catch (err) {
    console.error("fetchFriends failed", err);
    return [];
  }
}

export async function requestFriend(userId) {
  if (!client || !cachedUser || cachedUser.is_anonymous) return null;
  try {
    const { data, error } = await client.rpc("so7_request_friend", { p_target: userId });
    if (error) throw error;
    logAction("diag-friend", { action: "request", result: data ?? null });
    return data ?? null;
  } catch (err) {
    console.error("requestFriend failed", err);
    return null;
  }
}

export async function respondFriend(userId, accept) {
  if (!client || !cachedUser) return null;
  try {
    const { data, error } = await client.rpc("so7_respond_friend", { p_other: userId, p_accept: !!accept });
    if (error) throw error;
    logAction("diag-friend", { action: accept ? "accept" : "decline", result: data ?? null });
    return data ?? null;
  } catch (err) {
    console.error("respondFriend failed", err);
    return null;
  }
}

export async function removeFriend(userId) {
  if (!client || !cachedUser) return false;
  try {
    const { data, error } = await client.rpc("so7_remove_friend", { p_other: userId });
    if (error) throw error;
    return !!data;
  } catch (err) {
    console.error("removeFriend failed", err);
    return false;
  }
}

// ── 【続き1096】フレンドを対戦に誘う / フレンドごとのミュート ──────────────────
// ユーザー要望「誘う場合、誘われた側はどうなる？」→「③（プッシュ）もいれて、フレンド毎に
// ミュートとかできたらいいんじゃないかな？ LINEとかと同じ仕組みにするのはどう？
// ミュートにしてるのは相手にバレないようにするとか！」
//
// 🔴 **ミュートは相手に一切漏らさない。** サーバー側の決めは supabase_setup_so7.sql の
//   「フレンドを対戦に誘う」の節を見よ（別テーブル＋自分の行だけの RLS、誘いの行は
//   RPC 経由でしか読めない、誘った側には件数も返事も返さない）。
// ⚠ ここは**包むだけ**。「誰に出すか・いつ出すか」は friend-invite.js が決める。

// 今いる部屋へフレンドを誘う。'ok' / 'not_friend' / 'no_room' / 'invalid' / null（失敗）。
// ⚠ 相手がミュートしていても 'ok' が返る（＝画面には「送りました」としか出ない）。
export async function inviteFriendToRoom(userId, gameId) {
  if (!client || !cachedUser || cachedUser.is_anonymous) return null;
  try {
    const { data, error } = await client.rpc("so7_invite_friend", { p_to: userId, p_game_id: gameId });
    if (error) throw error;
    logAction("diag-friend-invite", { action: "send", result: data ?? null, gameId });
    return data ?? null;
  } catch (err) {
    console.error("inviteFriendToRoom failed", err);
    return null;
  }
}

// 自分宛に届いている、まだ生きている誘い（10分以内・部屋が開いている・満席でない）。
// muted は「自分がその相手を黙らせているか」＝自分の設定。true の時は画面の札を出さない。
export async function fetchMyInvites() {
  if (!client || !cachedUser || cachedUser.is_anonymous) return [];
  try {
    const { data, error } = await client.rpc("so7_get_my_invites");
    if (error) throw error;
    return (data ?? []).map((r) => ({
      inviteId: r.invite_id,
      fromUserId: r.from_user,
      name: r.display_name || null,
      avatar: r.avatar || null,
      gameId: r.game_id,
      createdAt: r.created_at || null,
      muted: !!r.muted,
    }));
  } catch (err) {
    console.error("fetchMyInvites failed", err);
    return [];
  }
}

// 誘いに返事をする。'accepted' / 'declined' / 'none'（もう無い）。
// ⚠ 断ったことは誘った側に伝わらない（向こうは自分の誘いの行を読めない）。
export async function respondInvite(inviteId, accept) {
  if (!client || !cachedUser) return null;
  try {
    const { data, error } = await client.rpc("so7_respond_invite", { p_id: inviteId, p_accept: !!accept });
    if (error) throw error;
    logAction("diag-friend-invite", { action: accept ? "accept" : "decline", result: data ?? null });
    return data ?? null;
  } catch (err) {
    console.error("respondInvite failed", err);
    return null;
  }
}

// その相手からの知らせを黙らせる／戻す。相手には分からない。
export async function setFriendMute(userId, muted) {
  if (!client || !cachedUser) return false;
  try {
    const { data, error } = await client.rpc("so7_set_friend_mute", { p_target: userId, p_muted: !!muted });
    if (error) throw error;
    return !!data;
  } catch (err) {
    console.error("setFriendMute failed", err);
    return false;
  }
}

// 自分が黙らせている相手の一覧（フレンド一覧の表示用）。
// ⚠ so7_get_friends は1バイトも変えていない（列を足すと戻り値の型が変わる＝続き604）。
export async function fetchMyMutes() {
  if (!client || !cachedUser || cachedUser.is_anonymous) return new Set();
  try {
    const { data, error } = await client.rpc("so7_get_my_mutes");
    if (error) throw error;
    return new Set((data ?? []).map((r) => (typeof r === "string" ? r : r?.so7_get_my_mutes)).filter(Boolean));
  } catch (err) {
    console.error("fetchMyMutes failed", err);
    return new Set();
  }
}

// 「最近対戦した人」＋その相手との通算成績。戦績システムの matches / players から作る
// （どちらも誰でも読めるテーブルなので追加のSQLは要らない）。ゲストは players 行を
// 持たないので自然に除外される＝申請の候補にも上がらない。
export async function fetchRecentOpponents(limit = 12) {
  if (!client || !cachedUser || cachedUser.is_anonymous) return [];
  try {
    const myPlayerId = await lookupStatsPlayerId(cachedUser.id);
    if (!myPlayerId) return []; // まだ一度もオンライン対戦をしていない
    const { data: matches, error } = await client
      .from("matches")
      .select("id, members, winner_id, created_at, date")
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) throw error;
    const mine = (matches ?? []).filter((m) => Array.isArray(m.members) && m.members.includes(myPlayerId));
    // 相手ごとに「対戦数・自分の勝ち数・最後に対戦した日時」を集計する。
    const byPlayer = new Map();
    for (const m of mine) {
      for (const pid of m.members) {
        if (pid === myPlayerId) continue;
        const cur = byPlayer.get(pid) ?? { playerId: pid, matches: 0, wins: 0, lastAt: null };
        cur.matches += 1;
        if (m.winner_id === myPlayerId) cur.wins += 1;
        if (!cur.lastAt) cur.lastAt = m.created_at ?? m.date ?? null;
        byPlayer.set(pid, cur);
      }
    }
    if (byPlayer.size === 0) return [];
    const ids = [...byPlayer.keys()];
    const { data: players, error: pErr } = await client
      .from("players")
      .select("id, name, avatar_url, user_id")
      .in("id", ids);
    if (pErr) throw pErr;
    const out = [];
    for (const p of players ?? []) {
      if (!p.user_id || p.user_id === cachedUser.id) continue; // アカウント未連携の相手には申請できない
      const agg = byPlayer.get(p.id);
      out.push({
        userId: p.user_id,
        playerId: p.id,
        name: p.name || null,
        avatarUrl: p.avatar_url || null,
        matches: agg.matches,
        wins: agg.wins,
        lastAt: agg.lastAt,
      });
    }
    out.sort((a, b) => new Date(b.lastAt ?? 0) - new Date(a.lastAt ?? 0));
    return out.slice(0, limit);
  } catch (err) {
    console.error("fetchRecentOpponents failed", err);
    return [];
  }
}

// その相手との通算成績（フレンド一覧に出す用）。fetchRecentOpponents と同じ集計を
// user_id をキーに引けるようにしたもの。対戦したことが無ければ null。
export async function fetchHeadToHeadByUserId() {
  const list = await fetchRecentOpponents(1000);
  const map = new Map();
  for (const o of list) map.set(o.userId, { matches: o.matches, wins: o.wins });
  return map;
}
