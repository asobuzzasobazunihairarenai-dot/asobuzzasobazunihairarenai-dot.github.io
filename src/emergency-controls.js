// 🚨 動かなくなった時（緊急）の逃げ道を**1か所で**作る葉モジュール（続き964）。
//
// ユーザー要望（2026-12-04）:
//   「緊急ターン終了の隣に、緊急フェイズ終了も足す？」
//   「あとこれらはわかりやすい場所にあったほうがいいかも！」
//   「あと不具合報告ボタン押した時に、こんな緊急用のボタンもあるよ的な案内があってもいいのかな？」
//
// 🔴 **出す所が2つある**（オプションの基本設定／不具合報告の中）ので、作る所をここ1つに集める。
//    呼ぶ側に書くと、片方だけ直して食い違う（このリポジトリで何度も起きた形＝#477 の家族）。
//
// ⚠ ふだんの確認を**あえて迂回する**ボタンなので、押し間違い防止に:
//    ①折りたたみの中（summary を1回押さないと出てこない）②1件ずつ confirm を挟む
//    ③押した結果を必ず文字で返す（**何も起きなかった時に黙らない**＝#729 の家族）。
//
// ⚠ confirm は**わざと**ブラウザのものを使っている（既存の緊急ターン終了と同じ）。
//    アプリ自身のモーダルの層が固まっている時にも押せる必要があるため、そこに依存しない。

import { t } from "./ui-text.js";
import { getState, nextTurn } from "./state.js";
import { isAutoProcessingEnabled } from "./card-effect-engine.js";
import { emergencyAdvancePhase, getCurrentPhase } from "./phase-automation.js";

// この逃げ道を出すかどうかの**唯一の判定**。
//   ・自動処理が切れている時は出さない——フェイズの仕組みそのものが動いておらず
//     （phase-automation.js の shouldBeActive が isAutoProcessingEnabled() を見ている）、
//     ふだんの「ターン終了」ボタンが画面に出ているので逃げ道は要らない。
//   ・対局中でなければ出さない。判定は main.js のブラックボックスと同じ `turnPlayer` を使う
//     （2か所で別々に「対局中か」を書くとズレる＝#377 でそう決めた）。
//   🔴 **`getCurrentPhase()` では判定しない。** フェイズが null のまま止まっているのは、
//     まさにこの逃げ道が要る場面。そこで隠したら逃げ道が無くなる。
export function shouldShowEmergencyControls() {
  try {
    return isAutoProcessingEnabled() && Boolean(getState().turnPlayer);
  } catch {
    return false;
  }
}

// 中身（説明＋ボタン2つ＋結果の行）。入れ物（折りたたみ・見出し）は呼ぶ側が用意する。
export function buildEmergencyControls() {
  const wrap = document.createElement("div");
  wrap.className = "so7-emergency-controls";

  const hint = document.createElement("div");
  hint.className = "so7-emergency-hint";
  hint.textContent = t("emg.hint");
  wrap.appendChild(hint);

  const status = document.createElement("div");
  status.className = "so7-emergency-status";
  status.setAttribute("role", "status"); // 読み上げにも結果が届くように
  const 伝える = (key) => {
    status.textContent = t(key);
  };

  const ボタンを作る = (label, tip, onClick) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "so7-emergency-btn";
    btn.textContent = t(label);
    btn.title = t(tip);
    btn.addEventListener("click", onClick);
    wrap.appendChild(btn);
    return btn;
  };

  // ① 緊急フェイズ終了（続き964 で新設）
  ボタンを作る("emg.phase", "emg.phaseTip", () => {
    if (!confirm(t("emg.phaseConfirm"))) return;
    let 結果 = "none";
    try {
      結果 = emergencyAdvancePhase();
    } catch (err) {
      console.error("emergencyAdvancePhase failed", err);
      伝える("emg.failed");
      return;
    }
    // 🔴 **何が起きたかを必ず返す。** とくに "last"（ムーブ＝最後のフェイズ）と
    //    "none"（フェイズが始まっていない）は**押しても画面が変わらない**ので、
    //    黙っていると「ボタンが壊れている」ように見える。次に押すべきものを名指しする。
    if (結果 === "last") 伝える("emg.lastPhase");
    else if (結果 === "none") 伝える("emg.noPhase");
    else 伝える("emg.donePhase");
  });

  // ② 緊急ターン終了（続き74 から在るもの。文言の鍵もそのまま使い回す）
  ボタンを作る("opt.emergencyEndTurn", "opt.emergencyEndTurnTip", () => {
    if (!confirm(t("opt.emergencyEndTurnConfirm"))) return;
    try {
      nextTurn();
    } catch (err) {
      console.error("emergency nextTurn failed", err);
      伝える("emg.failed");
      return;
    }
    伝える("emg.doneTurn");
  });

  wrap.appendChild(status);
  return wrap;
}

// 折りたたみの見出しに「いま何フェイズか」を添える（押す前に状況が分かるように）。
// フェイズが無い時は添えない（null を文字にして「null」と出さない）。
// ⚠ これは**開いた時点の値**（フェイズが変わっても貼り替えない）。生きているのは下の
//    結果の行の方で、押した時に何が起きたかはそちらが必ず返す。
export function emergencyPhaseLabel() {
  const p = getCurrentPhase();
  if (p === "lock") return t("emg.nowLock");
  if (p === "hand") return t("emg.nowHand");
  if (p === "move") return t("emg.nowMove");
  return "";
}
