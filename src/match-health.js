// 【続き1014】対戦のカルテ（対局が終わるたびに送る、小さな健康診断）。
//
// ■ なぜ作ったか
//   ユーザー要望「オンライン対戦で不具合があっても報告されない方もいる。対戦ログを必ず
//   収集してしばらく毎回チェックするのはどう？」。
//   🔴🔴 **行動ログの全文を毎回集めるのは成り立たない。** 1試合4席ぶんで13万字
//   （#962 の実測）＝1件最大0.7MB（BUG_TOTAL_BYTES_MAX）。1日20試合で月400MB＝
//   Supabase の枠（500MB）を食い潰す。しかも読む側（私）も1試合で5〜7万トークン使う。
//   ⇒ **「詰まった印が何回立ったか」だけを数えた 1〜2KB のカルテ**を送る。
//     全文は、印が立った時に人が報告してくれた物を見る（または後から自動化する）。
//
// ■ 守った決まり
//   ・🔴 **手札の中身・カード名・盤面は1つも入れない。** 入るのは**印の名前と件数**だけ
//     （プライバシーの話を1行で済ませられる形にしておく＝後から広げるのは簡単だが、
//     集めてしまった物は戻せない）。
//   ・🔴 **対局を1ミリも止めない。** 送るのは勝敗が確定した後で、投げたら忘れる。
//     ここで例外を投げると**勝利演出の鎖が止まる**（#807・続き823 で実際に起きた形）ので、
//     外向きの入口は全部 try で包む。
//   ・⚠ このファイルは **action-log.js しか読まない**（送る手段は外から差してもらう）。
//     `カルテを作る` は**何にも触らない純粋な関数**なので node から直に測れる
//     （bug-payload.js と同じ作り）。
//
// ■ 印の選び方（ここがこの仕組みの肝）
//   🔴 **「飛ばした」「待った」は、ほとんど正常。** 全部数えると毎試合で警報が鳴り、
//   鳴りすぎる警報は無視されるようになる。⇒ **「本当に困ったこと」だけ**を見る:
//     ・待ち切れなかった（*-timeout）── 待っている間は正常、諦めた時だけ異常
//     ・救済が走った（*-rescued / *-retry / *-stuck）── 誰かが詰まった証
//     ・例外（*-error / *-failed）
//   ⚠ 新しい印が増えた時に**この表が黙って古くなる**のを防ぐため、
//     `tools/check-match-health-signals.mjs` が「困った形の名前なのに、どちらの表にも
//     載っていない印」を見張る（載せる時に理由を書くので、判断の履歴も残る）。

import { getActionLogEntries, getActionLogText, getCarriedActionLogText, registerActionLogWatcher } from "./action-log.js";
// 🔴 切り方は bug-payload.js を使い回す（**文字数ではなくバイトで切る**＋壊れた絵文字の
//   片割れを落とす。#805・続き822 で、文字数で切ったせいで報告が丸ごと弾かれた）。
import { 後ろを残して切る, バイト数 } from "./bug-payload.js";
// 🔴【続き1017】**自動テストのカルテを本番へ送らない**ための判定（下の 送ってよい場所か）。
//   判定そのものは supabase-endpoint.js にある物を使い回す（2か所に書くとズレる）。
import { isLocalDevHost } from "./supabase-endpoint.js";

// ── 見る印（立ったら怪しい）──────────────────────────────────────
// 値は「何が起きたか」を人の言葉で（一覧に出すのでそのまま読める）。
export const MATCH_HEALTH_見る = {
  "diag-center-wait-timeout": "中央が空くのを待ち切れなかった",
  // 🔴【続き1017】**この印は件数だけで決めつけない。** 中身に `anim` / `notice` /
  //   `blocker` が入っており、`notice:true, blocker:"none"` は「お知らせの行列が
  //   16秒ぶん長かった」だけのことがある（ドローが連続する場面では人の対局でも起こり得る）。
  //   **本当の停止は `anim:true` か `blocker` に名前が入っている方**なので、立っていたら
  //   行動ログの該当行を読む（添える仕組みが在るのはこのため）。
  "diag-phase-defer-timeout": "フェイズを進めるのを待ち切れなかった",
  "diag-gate-invasion-wait-timeout": "ゲート侵攻の告知を待ち切れなかった",
  "diag-steal-watch-timeout": "奪取の儀式の始まりを待ち切れなかった",
  "diag-victory-step-timeout": "勝利後の段のどれかが時間切れになった",
  "diag-contact-pick-timeout": "接触の選択が時間切れになった",
  "diag-contact-timeout-approve": "接触の承認が時間切れで代わりに進めた",
  "diag-contact-stuck-approve": "接触で詰まったので代わりに進めた",
  "diag-final-lock-stuck-alive": "最後のロックで詰まった（相手は生きていた）",
  "diag-final-lock-stuck-approve": "最後のロックで詰まったので代わりに進めた",
  "diag-final-lock-stuck-unknown": "最後のロックで詰まった（相手の様子が読めなかった）",
  "diag-pseudo-cpu-priority-stuck": "CPUの手番が詰まった",
  "diag-handeffect-busy-watchdog": "手札効果が握ったままになっていたのを剥がした",
  "diag-timeout-latch-rescued": "持ち時間の掛け金が引っかかっていたのを救済した",
  "diag-timeout-latch-retry": "持ち時間の掛け金をやり直した",
  "diag-cpu-picker-rescued": "CPUの選択が止まっていたのを救済した",
  "diag-picker-leak-blocked": "選択の取りこぼしを塞いだ",
  "diag-picker-leak": "選択の後始末が取り残されていたので掃除した",
  "diag-picker-leak-forced": "同上（旗が立っていたが待ち切れずに押し通した＝より重い）",
  "diag-picker-hint-leak": "選択の案内が画面に取り残されていた",
  "diag-drag-ghost-leak": "掴んだ札の影が画面に取り残されていた",
  "diag-flip-ghost-leak": "めくりの影が画面に取り残されていた",
  "diag-pick-candidates-dropped": "選べるはずの候補が落ちた",
  "diag-gate-invasion-skip-ignored": "スキップを押したのに効かなかった",
  "diag-gate-invasion-modal-error": "ゲート侵攻の画面で例外が出た",
  "diag-skip-button-error": "スキップのボタンで例外が出た",
  "diag-cpu-value-error": "CPUの値踏みで例外が出た",
  "diag-edge-error": "サーバー（Edge Function）が断った",
  "diag-lock-click-failed": "ロックに置けなかった",
  "diag-resume-failed": "対局への復帰に失敗した",
  "diag-match-resume-failed": "開き直した時の「続きから戻る」に失敗した（続き1231）",
  "diag-stats-submit-failed": "戦績の登録に失敗した",
  "diag-stats-abort": "戦績の登録を打ち切った",
  "diag-board3d-blank": "盤面が何も描かれていない時間があった",
  "diag-board3d-context-recover-failed": "盤面の描画を作り直せなかった",
  "diag-board3d-import-failed": "盤面の描画そのものが読み込めなかった",
  "diag-crash-recovery": "前回が落ちていた",
  "diag-move-fallback-no-empty-cell": "置ける空きマスが無くて代わりの場所にした",
};

// ── 見ない印（立って当たり前）────────────────────────────────────
// 🔴 ここに入れる時は**なぜ正常なのか**を書く。書けないなら見る側へ。
export const MATCH_HEALTH_見ない = {
  "diag-picker-after-match": "決着の後に残った選ぶ案内を片づけた＝設計どおり（続き1232）",
  "diag-anytime-skip": "いつでも効果を使わないのはふつうの選択",
  "diag-anytime-cpu-skip": "同上（CPU）",
  "diag-arrival-defer": "到達の順番待ち＝設計どおり（諦めた時は別の印が立つ）",
  "diag-diff-arrival-defer": "同上（中継の差分から起こす側）",
  "diag-phase-deferred": "フェイズの順番待ち＝設計どおり（timeout の方を見る）",
  "diag-turn-end-deferred": "ターン終わりの順番待ち＝設計どおり",
  "diag-gate-invasion-deferred": "ゲート侵攻の順番待ち＝設計どおり",
  "diag-gate-invasion-lock-defer": "同上（ロックを待つ）",
  "diag-gate-invasion-skipped": "告知を自分で飛ばすのはふつうの操作",
  "diag-gate-invasion-steal-skip-release": "飛ばした時に相手を解き放つ＝続き996 の直しが働いた証",
  "diag-lock-click-skip": "置けない所を押した時に何もしないのは守り",
  "diag-rematch-ready-skipped": "もう一度遊ばない選択はふつう",
  "diag-turn-end-discard-skipped": "捨てる物が無ければ飛ばす",
  "diag-shien-skip": "出せる札が無ければ聞かない（印字どおり）",
  "diag-postgame-skip": "勝者以外・CPU戦では出さないのが正しい",
  "diag-stats-backup-skip": "勝者が登録済みなら代わりに出す必要が無い",
  "diag-stats-duplicate-skip": "二重登録を避けた＝守りが働いた",
  "diag-hand-drop-while-picking": "選んでいる最中の取り落としを止める守り",
  "diag-hand-effect-blocked-while-picking": "同上",
  "diag-hand-use-confirm-blocked": "同上",
  "diag-modal-blocked": "重ねて開かせない守り",
  "diag-spectator-blocked": "観戦者に触らせない守り",
  "diag-lock-aborted-by-interrupt": "割り込みが入れば中断するのは印字どおり",
  "diag-bgm-deferred": "音は最初の操作まで鳴らせない（ブラウザの決まり）",
  "diag-bgm-fallback": "鳴らせない時に別の手に移るのは設計どおり",
  "diag-bgm-recovered": "戻れた＝正常",
  "diag-bgm-stuck": "音が止まるのは端末側の事情が多く、対局には影響しない",
  "diag-bgm-play-failed": "同上",
  "diag-sound-play-failed": "同上",
  "diag-board3d-context-lost": "iOS では起きる。作り直せた時は実害が無い（failed の方を見る）",
  "diag-board3d-context-recover": "作り直せた＝正常",
  "diag-send-push-error": "通知は本人が切っていることもある",
  "diag-turn-push-failed": "同上",
  "diag-turn-notify-ask-failed": "同上",
};

// 🔴【続き1015】**怪しい対局だけ、行動ログの全文も添える**（ユーザー判断）。
//   なぜ要るか: 「**効果が正しく動かなかった**」種類の不具合は、**その時どのカードが
//   どこにあったか**が分からないと原因が特定できない。#993（志炎者が毎回不発）では、
//   オンラインで相手の手札がこちら側からマスクされているために、続き990 で
//   **「仕様どおり」と誤った結論**を出した——決め手は手札そのものだった。
//   ⚠ 手札は**観戦の「すべて見える」（so7_game_tokens_all）でもともと誰でも見られる**ので、
//     ここで新しく見えるようになるものは無い（お知らせにもそう書いた）。
//   ⚠ **ふつうに遊べた対局には添えない。** 全試合に添えると月400MBになる（続き1014 の計算）。
// ⚠ 添える大きさは**人の報告より小さく**取る（1件 0.7MB → 0.15MB）。怪しい対局は
//   たくさん来る可能性があり、しかも**後ろ＝終わりの方**に原因が居る。
export const MATCH_LOG_BYTES_MAX = 150000;

// 対局の長さの上限（これより長い空きは「見ていなかった」とみなして数えない）。
// ⚠ iOS は裏に回ったタブの時計を止めるので、畳んで翌日開いた差が混ざると意味を失う。
const 無言の上限秒 = 600;

// ── カルテを作る（純粋な関数。node から直に測れる）──────────────
// entries: action-log の生のエントリ（{t, turn, round, category, detail}）。
// signalCounts を渡せば**それを正**として使う（生きた数え。下の箱を見ること）。
// 渡さなければ entries から数える（純粋な関数として node から測るための道）。
export function カルテを作る({ entries = [], mode = null, gameId = null, seat = null, players = null, ended = null, startedAt = null, appVersion = null, device = null, actionLog = null, signalCounts = null } = {}) {
  const 印 = {};
  let 件数 = 0;
  let 例外 = 0;
  let 最後の例外 = null;
  let いちばん長い無言 = 0;
  let 前の時刻 = null;
  let ターン = null;
  for (const e of entries) {
    if (!e) continue;
    const c = typeof e.category === "string" ? e.category : "";
    if (Object.prototype.hasOwnProperty.call(MATCH_HEALTH_見る, c)) {
      印[c] = (印[c] || 0) + 1;
      件数++;
      if (/-(error|failed)$/.test(c)) {
        例外++;
        最後の例外 = c;
      }
    }
    if (typeof e.turn === "number") ターン = e.turn;
    const t = typeof e.t === "number" ? e.t : null;
    if (t != null) {
      if (前の時刻 != null) {
        const 差 = Math.round((t - 前の時刻) / 1000);
        if (差 > いちばん長い無言 && 差 <= 無言の上限秒) いちばん長い無言 = 差;
      }
      前の時刻 = t;
    }
  }
  // 🔴【続き1015】生きた数えが在ればそちらを正にする。
  //   バッファは800行の輪なので、**長い対局では序盤の印が消えている**（実測で踏んだ）。
  if (signalCounts && typeof signalCounts === "object") {
    for (const k of Object.keys(印)) delete 印[k];
    件数 = 0;
    例外 = 0;
    最後の例外 = null;
    for (const [c, n] of Object.entries(signalCounts)) {
      if (!Object.prototype.hasOwnProperty.call(MATCH_HEALTH_見る, c)) continue;
      const 数 = Number(n) || 0;
      if (数 <= 0) continue;
      印[c] = 数;
      件数 += 数;
      if (/-(error|failed)$/.test(c)) {
        例外 += 数;
        最後の例外 = c;
      }
    }
  }
  const 終わり = 前の時刻;
  const 始まり = typeof startedAt === "number" ? startedAt : entries.length ? entries[0]?.t ?? null : null;
  const 秒 = 始まり != null && 終わり != null ? Math.max(0, Math.round((終わり - 始まり) / 1000)) : null;
  // 🔴 怪しい時だけログを添える。「勝敗が決まらないまま終わった」も怪しい側に入れる
  //   ——印が1つも立たずに止まる形があり（#971 の奪われた側は**何も映らないまま**だった）、
  //   そういう対局こそ誰も報告してくれない。
  const 怪しい = 件数 > 0 || 例外 > 0 || ended === "left";
  const ログ = 怪しい && actionLog ? 後ろを残して切る(String(actionLog), MATCH_LOG_BYTES_MAX) : null;
  return {
    gameId: gameId == null ? null : Number(gameId),
    seat: seat == null ? null : String(seat).slice(0, 4),
    mode: mode == null ? null : String(mode).slice(0, 16),
    ended: ended == null ? null : String(ended).slice(0, 16),
    players: players == null ? null : Number(players),
    turns: ターン,
    secs: 秒,
    signals: 印,
    signalCount: 件数,
    errors: 例外,
    lastError: 最後の例外,
    longestGapSecs: いちばん長い無言,
    appVersion: appVersion == null ? null : String(appVersion).slice(0, 32),
    device: device == null ? null : String(device).slice(0, 64),
    logLines: entries.length,
    // 🔴 怪しくない対局では **null**（＝ふだんの対局に手札は1文字も乗らない）。
    actionLog: ログ,
    logBytes: ログ ? バイト数(ログ) : 0,
  };
}

// ── 対局の始まり／終わりを覚えて、終わったら1回だけ送る ─────────────
let 送る関数 = null;
export function registerMatchHealthSender(fn) {
  送る関数 = typeof fn === "function" ? fn : null;
}
let 覚え = null;
// 🔴【続き1015】**書かれた瞬間に数える。** バッファ（800行の輪）を終わりに数えると
//   長い対局で序盤の印を見落とす＝いちばん怪しい対局でいちばん数えられない。
//   ⚠ 対局が始まった時に0へ戻す（前の対局の数を持ち越さない）。
//   ⚠ 対局の外で立った印も数えてしまうが、カルテを送るのは対局の終わりだけなので
//     「始まり〜終わり」の間のものが入る（厳密には始まる前の分が少し混ざり得る）。
let 生きた数え = {};
registerActionLogWatcher((category) => {
  if (!Object.prototype.hasOwnProperty.call(MATCH_HEALTH_見る, category)) return;
  生きた数え[category] = (生きた数え[category] || 0) + 1;
});
let 読む関数 = null;
// mode / seat / players / appVersion / device を返す関数（main.js が差す）。
export function registerMatchHealthContext(fn) {
  読む関数 = typeof fn === "function" ? fn : null;
}

export function 対局が始まった(info = {}) {
  try {
    覚え = { gameId: info.gameId ?? null, startedAt: Date.now(), 送った: false };
    生きた数え = {};
  } catch (err) {
    /* カルテのために対局を止めない */
  }
}

// ── どこから送ってよいか ──────────────────────────────────────────
// 🔴🔴【続き1017】**作った翌日、届いた7件が7件とも自分の自動テストだった。**
//   `test/smoke.mjs` は `http://localhost:8795/index.html` でアプリを開くが、
//   開発用の接続先（so7-dev-supabase-url）を立てていないので **本番の Supabase に繋がる**
//   ＝ GitHub Actions が push のたびに CPU戦を1局こなし、**そのカルテを本番へ送っていた**
//   （行動ログ76KB付きで5件。ヘッドレスでは演出が進まないので `diag-phase-defer-timeout`
//   が必ず立ち、**全部「怪しい」判定**になる）。⇒ 本物のプレイヤーのカルテは**0件**で、
//   「警報が鳴りすぎている」という最初の読みも**人のデータを1件も見ていなかった**。
// ⇒ **ローカルの開発ホストからは送らない。** 開発中は行動ログを直に読めるので要らない。
// ⚠ 自動テストで**カルテそのものを測りたい時**だけ、localStorage に
//   `so7-dev-send-match-health = "1"` を立てる（**ローカルでしか効かない**）。
//   逆向き（本番で止める旗）にはしない——端末の値で本番の収集を止められてはいけない。
function 送ってよい場所か() {
  try {
    if (!isLocalDevHost()) return true; // 本番・GitHub Pages はそのまま送る
    return localStorage.getItem("so7-dev-send-match-health") === "1";
  } catch (err) {
    return true; // 判定できない時は今までどおり送る（取りこぼす方が惜しい）
  }
}

function 送る(ended) {
  try {
    if (!覚え || 覚え.送った) return false;
    // 🔴 止める時は 覚え.送った を立てない（「送った」という嘘の印を残さないため）。
    if (!送ってよい場所か()) return false;
    覚え.送った = true;
    const 文脈 = 読む関数 ? 読む関数() || {} : {};
    // 🔴 落ちて開き直した後の「前回のぶん」も繋ぐ（#563 の持ち越し）。**落ちた対局の
    //   直前はそこにしか残っていない。** 怪しくなければ下で丸ごと捨てられる。
    let ログの材料 = null;
    try {
      const 今 = getActionLogText();
      const 前 = getCarriedActionLogText();
      ログの材料 = 前 ? 前 + "\n──（ここから今回の起動）──\n" + 今 : 今;
    } catch (err) {
      /* ログが取れなくてもカルテは送る */
    }
    const カルテ = カルテを作る({
      entries: getActionLogEntries(),
      actionLog: ログの材料,
      signalCounts: 生きた数え,
      ended,
      gameId: 覚え.gameId ?? 文脈.gameId ?? null,
      startedAt: 覚え.startedAt,
      mode: 文脈.mode ?? null,
      seat: 文脈.seat ?? null,
      players: 文脈.players ?? null,
      appVersion: 文脈.appVersion ?? null,
      device: 文脈.device ?? null,
    });
    if (送る関数) void 送る関数(カルテ);
    return true;
  } catch (err) {
    // 🔴 ここで投げると勝利演出の鎖が止まる（#807・続き823）。黙って諦める。
    return false;
  }
}

// 勝敗が確定した時（victory.js から。全員の端末で通る）。
export function 対局が終わった(ended = "end") {
  return 送る(ended);
}

// 終わらないまま部屋を出た時（online.js の leaveGame から）。
// 🔴 **ここがいちばん値打ちがある**——「止まって遊べなかった」対局は、勝敗が確定しないので
//   上の道を一度も通らない。報告してくれない人の不具合は、たいていこの形で終わっている。
export function 対局から出た() {
  const 送った = 送る("left");
  覚え = null;
  return 送った;
}
