// 「戻る」操作でアプリから出てしまうのを防ぐ（#377 → #974/#976/#990・続き1026で全画面へ拡張）。
//
// ★なぜ要るか（2026-10-06・crash-blackbox の記録で判明）
//   報告 #377「CPUとの4人対戦中に落ちてタイトルに戻ってしまった」は**落ちていなかった**。
//   ブラックボックスが残した起動時の記録が決定的で:
//       navType: "back_forward" ／ prevInGame: true ／ prevMode: "cpu"
//       prevLastError: null ／ secsSincePrev: 7
//   `back_forward` は**履歴を戻った**という意味。iPhone は画面の端のスワイプが「戻る」なので、
//   横持ちで遊んでいれば十分起こり得る。アプリ側には pushState も popstate の受けも
//   無かった（replaceState だけ）。
//
// 🔴★なぜ作り直したか（2026-12-07・続き1026。#974 #976 #986 #990 の4件を並べて分かった）
//   「落ちました」の記録を4件並べると、**4件とも navType が `back_forward`**。ところが
//   直前のメモリは **53〜76MB（ピーク73〜213MB）とバラバラ**で、**量だけでは説明が付かない**。
//   ⇒ 軽い3件（#974 #976 #990）は「戻る」で出てしまった筋が濃い。
//   🔴 ところが**この守りは `setBackGuardActive(true)` の間（＝対局中）しか働いていなかった**。
//      #977 は**ショップ**、#990 は**不具合報告の画面**で起きている。つまり
//      **守りが無い場所で起きていた**。しかも**「戻る」が押された形跡がどこにも残らない**ので、
//      ①画面端のスワイプなのか ②iOS がページを捨てたのか**見分けられなかった**。
//   ⇒ ① 目印を**起動時から常に1つ積む**（対局中だけでなく、どの画面でも popstate を受けられる）
//      ② **止めた回数を数える**（ブラックボックスが持ち越す＝次の報告で①②を見分けられる）
//      ③ 🔴 **出口は残す**（2回続けての「戻る」なら通す）。HPのリンクから来た人の
//         「戻る」を永久に奪わないため。**対局中だけは何回でも止める**（やめるのは⚙から）。
//   🔴 ④ あわせて**match終了時の `history.back()` をやめた**。あれは「自分が積んだ目印を
//      自分で戻す」ためのものだったが、**こちらから履歴を動かす**ので、取り違えると
//      それ自体がアプリを出る原因になり得る。常に1つ積む形にしたので、戻す必要がない。
//
// 設計上の注意: アプリの他モジュールを一切 import しない（crash-blackbox.js と同じ方針。
// 循環 import を作らない）。window/history/document だけを使い、全て try/catch で囲む。

const MARK = "so7-back-guard";
// 2回続けての「戻る」と見なす窓。短すぎると出られず、長すぎると誤反応を通してしまう。
const EXIT_WINDOW_MS = 2500;

let active = false; // 対局中か（対局中は何回でも止める）
let armed = false; // 目印を積んであるか
let noticeEl = null;
let noticeTimer = null;
let noticeText = "対戦中です。やめる時はオプション（⚙）から。";
let outsideText = "もう一度「戻る」でアプリを閉じます。";

// 🔴 計器（crash-blackbox が心拍で読む。ここからは blackbox を import しない＝
//   向こうから registerBlackboxProbe で取りに来てもらう形にする＝続き643 と同じ）。
let heldCount = 0; // 止めた回数
let outCount = 0; // 通した回数（2回続けての「戻る」）
let lastHoldAt = 0;

// 案内の文はアプリ側（ui-text.js）から渡してもらう。この葉モジュールは翻訳を持たない。
export function setBackGuardNotice(text, outside) {
  if (typeof text === "string" && text) noticeText = text;
  if (typeof outside === "string" && outside) outsideText = outside;
}

function showNotice(text) {
  try {
    if (!noticeEl) {
      noticeEl = document.createElement("div");
      noticeEl.id = "back-guard-notice";
      document.body.appendChild(noticeEl);
    }
    noticeEl.textContent = text;
    noticeEl.classList.add("show");
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      noticeEl?.classList.remove("show");
      noticeTimer = null;
    }, 2600);
  } catch {
    /* 案内が出せなくても、戻るを止める方が大事 */
  }
}

function arm() {
  if (armed) return;
  try {
    history.pushState({ [MARK]: true }, "", location.href);
    armed = true;
  } catch {
    /* ignore */
  }
}

function onPopState(e) {
  void e;
  const now = Date.now();
  // 目印が1つ食われた。
  armed = false;
  if (active) {
    // 対局中は何回でも止める（やめるのは⚙オプションから）。
    heldCount++;
    lastHoldAt = now;
    arm();
    showNotice(noticeText);
    return;
  }
  // 🔴 対局外: 2回続けて（EXIT_WINDOW_MS 以内に）来たら**通す**＝目印を積み直さない。
  //   積み直さなければ、この文書内の元の入口に留まったままで、次の「戻る」で素直に出られる。
  if (lastHoldAt && now - lastHoldAt <= EXIT_WINDOW_MS) {
    outCount++;
    lastHoldAt = 0;
    return;
  }
  heldCount++;
  lastHoldAt = now;
  arm();
  showNotice(outsideText);
}

// 対局の開始・終了に合わせて呼ぶ（main.js の subscribe から、状態が変わった時だけ）。
export function setBackGuardActive(on) {
  const next = !!on;
  if (next === active) return;
  active = next;
  // 🔴 目印は常に1つ積んである（対局の開始・終了で積み降ろししない＝続き1026 ④）。
  arm();
}

export function isBackGuardActive() {
  return active;
}

// 🔴 ブラックボックス用。**数字だけを返す**（心拍＝5秒ごとに呼ばれる）。
export function getBackGuardHeldCount() {
  return heldCount;
}
export function getBackGuardOutCount() {
  return outCount;
}
export function getBackGuardSecsSinceHold() {
  return lastHoldAt ? Math.round((Date.now() - lastHoldAt) / 1000) : null;
}

try {
  window.addEventListener("popstate", onPopState);
  // 🔴 起動時から守る（どの画面でも popstate を受けられるようにするため、目印が1つ要る）。
  //   ⚠ 同じURLへの pushState なので、見た目も共有URLも1文字も変わらない。
  arm();
} catch {
  /* ignore */
}
