// オンライン対戦での「相手ゲート侵攻ボーナス」通知。サーバー（so7-apply-action.ts）が
// ターン終了時に自動で判定・適用済みのため、ローカル版のような「OKを押すまで進まない」
// 確認ポップアップではなく、既に起きたことを1件ずつ・画面中央のモーダルで、時間が来たら
// 自動的に次へ進む形で伝える（同時に何件も右下トーストが積み重なって読めなくなっていた
// 問題を解消するため）。見た目はローカル版gate-invasion.jsのshowBonusStepModalを踏襲する。

import { getCardDefinition, getCardImagePath } from "./cards-data.js";
import { showCardFace } from "./card-face-display.js";
import { getSelfSeat } from "./online.js";
import { isPickupVisible, getPlayerNameOrYou } from "./hand-announcer.js";
import { createModalCloseX, neutralModalSkin } from "./ui-helpers.js";
import { getState } from "./state.js";
import { logAction } from "./action-log.js";
import { isFlightAnimationDisabled, isArrivalEffectDisabled } from "./motion-prefs.js";
import { t } from "./ui-text.js"; // UI英語化フェーズ6
import { getCardName } from "./card-text.js";
import { releaseGateInvasionStage, clearGateInvasionStage } from "./gate-invasion-stage.js";
import { playSound } from "./sound.js"; // 【#440】ゲート侵攻成功の音

// ユーザー要望「ゲート侵攻のエターナル獲得のド派手な演出がオンラインで出ない（テストモードでは
// 出る）」。ローカル版(gate-invasion.js)はrunEternalでeternalAnimHelper（3Dフリップ＋色バースト）
// を再生するが、オンラインはサーバー処理＋この受信モーダル経路のため演出が載っていなかった。
// main.jsの純演出関数(playEternalAcquisitionAnim)をここに注入し、エターナル獲得ステップで
// モーダルの代わりに再生する（他の演出helperと同じregister注入パターン）。
let eternalAnimHelper = null; // (attacker, cardId, cardDef, onDone) => void
// 【2026-11-08・続き674】ゲート侵攻成功の演出「GATE BREAK」。中身は main.js。
let gateBreakEffect = null; // (attacker, defender) => void
export function registerGateInvasionModalGateBreak(fn) {
  gateBreakEffect = fn;
}

export function registerGateInvasionModalEternalAnim(fn) {
  eternalAnimHelper = fn;
}
// 手札を奪う飛翔演出（ユーザー要望「スリカエの時のような奪う演出をオンラインでも」）。
let stealAnimHelper = null; // (attacker, defender, count, onDone) => void
// 【2026-09-07】③自ゲートへの帰還の演出（ローカル版の registerReturnHomeAnimHelper と同じ実体）。
let returnHomeAnimHelper = null; // (attacker) => void
export function registerGateInvasionModalReturnHomeAnim(fn) {
  returnHomeAnimHelper = fn;
}

export function registerGateInvasionModalStealAnim(fn) {
  stealAnimHelper = fn;
}
// 🔴🔴【#971・#964・続き996】**飛ばした段の中に「手札を奪う」段があったら、相手を解き放つ。**
//
//   報告 #971「リムさんがムーブフェイズで動けなくなったみたい」／#964「画面が更新されない」。
//   本番ログで形が確定した: 攻撃側(D)が **残り3段の所でスキップを押し**（diag-gate-invasion-skipped）、
//   その3段の中に**奪取の段**が入っていた。⇒ 攻撃側の端末では儀式が一度も始まらないので、
//   **終了の合図（ritual_pick_ended）が永久に送られない**。
//   一方、奪われる側(A)の端末は**自分の列を先に進めて**奪取の段に着いていて、
//   「儀式が終わるまで待つ」の中で**2分**止まる。その間 isGateInvasionQueueActive() が真なので、
//   フェイズの自動進行も丸ごと止まる＝**自分の手番なのに何も起きない**（報告そのまま）。
//
//   ⚠ 列を空にできるのは skipAll（スキップ／✕＝次へではなく「スキップ」／背景）と
//     forceCloseGateInvasionModal（勝利等の後片付け）だけなので、**その2か所で解き放つ**。
//   ⚠ 誰が合図を送れるかは**席の話**なので、ここでは判断しない（main.js 側が攻撃側本人か見る）。
//   ⚠ 既に儀式が始まった段（_stealAnimDone）は、あちらが自分で合図を送るので触らない。
let stealSkippedHelper = null; // (stealAnim, via) => void
export function registerGateInvasionModalStealSkipped(fn) {
  stealSkippedHelper = fn;
}
function 飛ばした奪取の待ちを解き放つ(段たち, via) {
  if (!stealSkippedHelper) return;
  for (const step of 段たち) {
    if (!step?.stealAnim || step._stealAnimDone) continue;
    try {
      stealSkippedHelper(step.stealAnim, via);
    } catch (err) {
      console.error("gate-invasion steal skip release failed", err);
    }
  }
}
// 獲得予定エターナルの描画を「キューに積んだ時点」で先に隠すための注入
// （ユーザー報告「演出の前にエターナルがロックされて見えてしまい、演出直前に急に消える」）。
// オンラインはサーバーが先にロック状態を確定するため、演出が回ってくるまでの数秒間、獲得済み
// エターナルがロックエリアに見えてしまう。main.js側のrender抑制(suppressedEternalLockRender)を
// enqueue時点で立て、演出（着地）で「今ロックされた」ように見せる。解除は演出末尾と、保険として
// キュー枯渇時(registerOnGateInvasionQueueDrainedにmain.jsが登録)で行う。
let eternalPreHideHelper = null; // (attacker, cardId) => void
export function registerGateInvasionModalEternalPreHide(fn) {
  eternalPreHideHelper = fn;
}

// 攻撃側本人の画面だけは、fetchAndHydrate()後の自分の手札として実際のcardIdが見えている
// （RLSで自分の手札はマスクされないため）。それ以外の閲覧者には解決しない
// （isPickupVisibleがwasPublic:falseかつ本人以外を弾くため、渡しても表示には使われないが、
// 念のため自分以外の視点では常にnullのままにする）。
function resolveIfSelf(attacker, tokenId) {
  if (attacker !== getSelfSeat()) return null;
  return getState().tokens.find((t) => t.id === tokenId)?.cardId ?? null;
}

// 【#428・2026-10-24】**出たばかりの背景クリックでは飛ばさない。**
// ユーザー報告（YGM）「ゲート侵攻の演出がスキップされました」。記録では **6段を積んだのに
// 2段で止まって**いた。列を途中で空にできるのは skipAll（スキップ／✕／**背景を押す**）か
// 例外だけで、例外の記録（diag-gate-invasion-modal-error）は無かった＝**背景が押された**。
// 🔴 背景は**画面全体を覆う**うえ、演出は**相手の操作で突然現れる**ので、**盤面を触ろうと
// していた指がそのまま背景に当たって6段まとめて消える**。背景を押せるようにしたのは #380 で、
// それ以前は何も起きなかった（＝この事故は比較的新しい）。
// 対策は「出てから少しの間だけ背景を無視する」。✕とスキップは**狙って押すもの**なので
// 今までどおり即座に効く（小さい的なので、たまたま当たることはほぼ無い）。
const BACKDROP_SHIELD_MS = 500; // 1段 3.5秒の約14%。狙って押す人は待たされない長さ
let stepShownAt = 0;            // いまの段が画面に出た時刻

function getStepDurationMs() {
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--gate-invasion-modal-step-duration").trim();
  const seconds = parseFloat(raw);
  return (Number.isNaN(seconds) ? 3.5 : seconds) * 1000;
}

// pickups: [{cardId, wasPublic}, ...]。公開/非公開の出し分けはhand-announcer.jsの
// isPickupVisibleと同じ基準（announceHandPickupsの右下トーストと矛盾しないように）。
function buildCardsHtml(player, pickups) {
  const visible = pickups.filter((p) => isPickupVisible(p, player));
  const hiddenCount = pickups.length - visible.length;
  const cardsHtml = visible
    .map((p) => {
      const def = getCardDefinition(p.cardId);
      // カード画像は showStep 後に showCardFace で描画（テキスト/画像モード対応）。ここでは
      // data-cardface-id のプレースホルダーだけ置く。
      return `
        <div class="gate-invasion-modal-card">
          <div class="gate-invasion-modal-card-img" data-cardface-id="${p.cardId}"></div>
          <div class="gate-invasion-modal-card-name">${getCardName(def.id) || def.name}</div>
        </div>
      `;
    })
    .join("");
  const hiddenNote = hiddenCount > 0 ? `<div class="gate-invasion-modal-hidden-note">${t("game.gate.hiddenNote", { n: hiddenCount })}</div>` : "";
  return `<div class="gate-invasion-modal-cards">${cardsHtml}</div>${hiddenNote}`;
}

// events（gateInvasionEventsの配列）を、ローカル版と同じ粒度のステップ列に展開する。
function buildSteps(events) {
  const steps = [];
  for (const ev of events) {
    // 【#440・2026-11-03】侵攻の1段目で音を鳴らす（ローカル版 gate-invasion.js の
    // runBonusFor の頭と同じ位置。あちらと同じ音を同じ回数＝1人ぶん1回）。
    steps.push({
      text: t("game.gate.step.invade", { attacker: getPlayerNameOrYou(ev.attacker), defender: getPlayerNameOrYou(ev.defender) }),
      sound: "gateInvasion",
      // 【続き674】音だけだと寂しいので、同じ段で「GATE BREAK」の演出も出す。
      gateBreak: { attacker: ev.attacker, defender: ev.defender },
    });

    if (ev.stolenCount > 0) {
      // buildStepsは各クライアントで動く（getSelfSeatは自分の視点）。奪われた本人には、
      // 奪われた自分のカードを一覧表示する（online.jsが手札消滅前に解決したdefenderStolenCards、
      // ユーザー要望）。攻撃者本人はresolveIfSelfで解決、それ以外の閲覧者には非公開のまま。
      const self = getSelfSeat();
      const stolenCardsHtml =
        self === ev.defender && ev.defenderStolenCards
          ? buildCardsHtml(ev.defender, ev.defenderStolenCards.map((c) => ({ cardId: c.cardId, wasPublic: false })))
          : buildCardsHtml(ev.attacker, (ev.stolenTokenIds ?? []).map((id) => ({ cardId: resolveIfSelf(ev.attacker, id), wasPublic: false })));
      // ①まず「ゲート侵攻成功！」の告知モーダルを出す（ユーザー報告「奪う演出が
      // 『ゲート侵攻成功』モーダルより先に出てしまう」への対応で、告知→演出→結果の順に
      // 並べ替えた。以前は告知＋一覧＋奪う演出を1ステップに詰め、演出を先に流していた）。
      steps.push({
        text: t("game.gate.step.stealIntro", { attacker: getPlayerNameOrYou(ev.attacker), defender: getPlayerNameOrYou(ev.defender), n: ev.stolenCount }),
      });
      // ②告知のあとに奪う飛翔演出（スリカエ風の儀式）を再生し、完了してから奪ったカードの
      // 一覧モーダルを見せる（showStepがstealAnimを先に再生→同じステップを描き直す）。
      steps.push({
        text: t("game.gate.step.stealDone", { attacker: getPlayerNameOrYou(ev.attacker), defender: getPlayerNameOrYou(ev.defender), n: ev.stolenCount }),
        cardsHtml: stolenCardsHtml,
        stealAnim: {
          attacker: ev.attacker,
          defender: ev.defender,
          count: ev.stolenCount,
          stolenTokenIds: ev.stolenTokenIds ?? [],
        },
        // 【2026-09-07】この段に来て初めて、奪われた札が実際に手札を移ったように見せる
        // （それまでは gate-invasion-stage.js が相手の手札に残っている姿で描いている）。
        releaseStage: { attacker: ev.attacker, group: "steal" },
      });
    } else {
      steps.push({ text: t("game.gate.step.stealNone", { attacker: getPlayerNameOrYou(ev.attacker), defender: getPlayerNameOrYou(ev.defender) }), releaseStage: { attacker: ev.attacker, group: "steal" } });
    }

    if (ev.eternalCardId) {
      const def = getCardDefinition(ev.eternalCardId);
      steps.push({
        text: t("game.gate.step.eternal", { attacker: getPlayerNameOrYou(ev.attacker), card: getCardName(ev.eternalCardId) || def.name }),
        releaseStage: { attacker: ev.attacker, group: "eternal" },
        cardsHtml: buildCardsHtml(ev.attacker, [{ cardId: ev.eternalCardId, wasPublic: true }]),
        // 演出が使える環境では、このステップをモーダルの代わりに派手な3Dフリップ演出で見せる。
        eternalAnim: { attacker: ev.attacker, cardId: ev.eternalCardId },
      });
      if ((ev.bumpedCards ?? []).length > 0) {
        steps.push({
          text: t("game.gate.step.eternalPushed", { attacker: getPlayerNameOrYou(ev.attacker) }),
          cardsHtml: buildCardsHtml(ev.attacker, (ev.bumpedCards ?? []).map((b) => ({ cardId: b.cardId, wasPublic: true }))),
        });
      }
    } else {
      steps.push({ text: t("game.gate.step.eternalEmpty", { attacker: getPlayerNameOrYou(ev.attacker) }), releaseStage: { attacker: ev.attacker, group: "eternal" } });
    }

    if ((ev.gateCards ?? []).length > 0) {
      steps.push({
        returnHomeAnim: { attacker: ev.attacker },
        text: t("game.gate.step.returnHomeCards", { attacker: getPlayerNameOrYou(ev.attacker) }),
        cardsHtml: buildCardsHtml(
          ev.attacker,
          (ev.gateCards ?? []).map((g) => ({
            // 裏向きだったカード(wasPublic:false)はサーバーがcardIdを送ってこない
            // （非攻撃者に見せてはいけないため）。攻撃側自身の画面だけは、移動後の
            // 自分の手札として実際に見えているので、resolveIfSelfで解決する。
            cardId: g.wasPublic ? g.cardId : resolveIfSelf(ev.attacker, g.tokenId),
            wasPublic: g.wasPublic,
          }))
        ),
      });
    } else {
      steps.push({ returnHomeAnim: { attacker: ev.attacker }, text: t("game.gate.step.returnHome", { attacker: getPlayerNameOrYou(ev.attacker) }) });
    }
  }
  return steps;
}

let queue = [];
let currentTimer = null;
let modalEl = null;
let backdropEl = null;

// ユーザー報告「ターン告知がゲート侵攻モーダルと被る」への対応。main.jsがターン告知を
// 出す前に「今このモーダル列は表示中/待機中か」を確認できるようにする
// （online.jsのisGateInvasionPendingと合わせて使う——こちらはキューが実際に積まれてから
// 空になるまでの間をカバーし、そちらは積まれる直前の一瞬をカバーする）。
export function isGateInvasionQueueActive() {
  return queue.length > 0 || !!modalEl;
}

// ユーザー要望「スリカエ（いつでも使える手札効果）をゲート侵攻処理中に使おうとした
// 場合は予約扱いにし、使えるタイミングになったら確認モーダルを出す」への対応で、
// main.jsの「ターン告知の重なり防止」に続く2つ目の利用者が現れたため、単一の
// コールバックを上書きする方式から複数登録できるリスナー配列方式に変更した
// （state.jsのsubscribe()・tablet-2d-mode.jsのonFlatten2dModeChange()と同じ形）。
const queueDrainedListeners = [];
export function registerOnGateInvasionQueueDrained(fn) {
  queueDrainedListeners.push(fn);
  return () => {
    const i = queueDrainedListeners.indexOf(fn);
    if (i >= 0) queueDrainedListeners.splice(i, 1);
  };
}
function notifyQueueDrained() {
  for (const fn of queueDrainedListeners) fn();
}

// render()から毎回呼ばれる保険（ユーザー報告「オンラインのゲート侵攻演出が出ない」対策）。
// 表示中のはずのモーダル/背景が何らかの理由でDOMから外れていたら、同じ要素をそのまま貼り
// 直す。timer（currentTimer）は生きたままなので、貼り直せば残りステップの自動送りも継続する。
// remote-move-animator.jsのreapplyActiveHighlights等と同じ「render()の末尾で毎回貼り直す」方式。
export function reapplyGateInvasionModal() {
  if (modalEl && !document.body.contains(modalEl)) {
    logAction("diag-gate-invasion-reattach", {});
    if (backdropEl && !document.body.contains(backdropEl)) document.body.appendChild(backdropEl);
    document.body.appendChild(modalEl);
  }
}

function closeCurrent() {
  if (currentTimer) {
    clearTimeout(currentTimer);
    currentTimer = null;
  }
  if (modalEl) modalEl.remove();
  if (backdropEl) backdropEl.remove();
  modalEl = null;
  backdropEl = null;
}

// 残っているゲート侵攻モーダル（キュー＋表示中の1枚）を強制的に片付ける。勝利等でゲート侵攻の
// 途中で対局が終了/リセットされ、モーダルが盤面に取り残される事故(#107)の後始末に使う。
let closedCount = 0;
export function forceCloseGateInvasionModal() {
  closedCount++;
  // 🔴【#971・続き996】ここでも同じ（勝利等で列を捨てる時）。
  飛ばした奪取の待ちを解き放つ(queue, "強制終了");
  queue = [];
  closeCurrent();
  clearGateInvasionStage();
}

function showStep(step) {
  // 🔴【#564・2026-11-11】演出とモーダルが同時に出て、演出が見えなかった。
  //   ⇒ **奪う飛翔演出とまったく同じ形**（演出 → 終わってから同じ段を描き直す）にそろえる。
  //   ⚠ 演出が出せなかった時は 0 が返るので、**今までどおり即座に**モーダルを出す。
  if (step.gateBreak && !step._gateBreakDone) {
    step._gateBreakDone = true;
    let 演出の待ち = 0;
    try { 演出の待ち = gateBreakEffect?.(step.gateBreak.attacker, step.gateBreak.defender) || 0; } catch (err) { console.error("gate break effect failed", err); }
    // 【続き1177】音は、演出が出た時は演出の側が砕ける瞬間に合わせて鳴らす。
    if (演出の待ち > 0) { step._soundDone = true; setTimeout(() => showStep(step), 演出の待ち); return; }
  }
  // 【#440・2026-11-03】段に音が指定されていれば鳴らす（いまはゲート侵攻の告知だけ）。同じ段を描き直しても1回だけ。
  if (step.sound && !step._soundDone) {
    step._soundDone = true;
    try { playSound(step.sound); } catch (err) { console.error("step sound failed", err); }
  }
  // 帰還の演出は「盤面で起きたこと」を見せるだけなので、モーダルは止めずに同時に出す。
  if (step.returnHomeAnim && returnHomeAnimHelper && !isArrivalEffectDisabled()) {
    try { returnHomeAnimHelper(step.returnHomeAnim.attacker); } catch (err) { console.error("returnHomeAnim failed", err); }
  }
  // エターナル獲得ステップは、演出（3Dフリップ＋色バースト）が使える環境では、静的な
  // モーダルの代わりにローカル版と同じ派手な演出を再生する（ユーザー要望）。演出は盤面の
  // エターナル山・ロックスロットのDOM位置を読むため、盤面が見えているオンライン対局中に
  // そのまま動く。演出完了(onDone)で次のステップへ。演出が使えない設定・helper未注入の
  // 時は従来通り下のモーダル表示にフォールバックする。
  if (step.eternalAnim && eternalAnimHelper && !isFlightAnimationDisabled() && !isArrivalEffectDisabled()) {
    logAction("diag-gate-invasion-eternal-anim", { attacker: step.eternalAnim.attacker, cardId: step.eternalAnim.cardId });
    const { attacker, cardId } = step.eternalAnim;
    // ユーザー報告「演出の前にすでにエターナルカードがロックされている（見えてしまう）」。
    // オンラインはサーバーが先に状態を適用（＝カードをロックスロットへ配置）してから演出が
    // 走るため、演出開始時点で獲得済みのカードがロック枠に見えてしまう（ローカル版は演出後に
    // ロックするので起きない）。演出（山札→中央でフリップ→ロックへ飛ぶ）の間だけ、実際に
    // ロックされたそのカード要素を隠し、演出完了時に表示して「今ロックされた」ように見せる。
    const lockedTok = getState().tokens.find(
      (t) => t.kind === "card" && t.cardId === cardId && t.location.zone === "lock"
    );
    const hideLockedCard = () => {
      const el = lockedTok ? document.querySelector(`[data-token-id="${lockedTok.id}"]`) : null;
      if (el) el.style.visibility = "hidden";
      return el;
    };
    let lockedEl = hideLockedCard();
    // 演出中にrender()で盤面が作り直されても隠し直す保険（要素が差し替わるため参照を取り直す）。
    const rehideTimer = setInterval(() => {
      if (lockedTok) lockedEl = hideLockedCard();
    }, 200);
    let advanced = false;
    const goNext = () => {
      if (advanced) return;
      advanced = true;
      clearInterval(rehideTimer);
      // 演出が着地した瞬間に据え置きを解除する（＝ここで初めてロックエリアに現れる）。
      try { releaseGateInvasionStage(attacker, "eternal"); } catch (err) { /* 見た目だけなので握りつぶす */ }
      const el = lockedTok ? document.querySelector(`[data-token-id="${lockedTok.id}"]`) : null;
      if (el) el.style.visibility = "";
      advance();
    };
    try {
      eternalAnimHelper(attacker, cardId, getCardDefinition(cardId), goNext);
    } catch (err) {
      console.error("gate-invasion-modal eternal anim failed", err);
      goNext();
    }
    return;
  }

  // 手札を奪う飛翔演出（ユーザー要望）。奪取ステップでは、まず「奪う」飛翔演出を再生し、
  // 完了してから同じステップを描画し直して奪ったカードの一覧モーダルを見せる
  // （step._stealAnimDoneで2回目は演出を飛ばす）。演出が使えない環境ではそのまま一覧モーダルへ。
  if (
    step.stealAnim &&
    stealAnimHelper &&
    !step._stealAnimDone &&
    (step.stealAnim.count ?? 0) > 0 &&
    !isFlightAnimationDisabled() &&
    !isArrivalEffectDisabled()
  ) {
    step._stealAnimDone = true;
    logAction("diag-gate-invasion-steal-anim", { attacker: step.stealAnim.attacker, defender: step.stealAnim.defender, count: step.stealAnim.count });
    try {
      // stealAnimHelper（main.jsのplayGateInvasionStealRitual）にステップの奪取情報を丸ごと渡す
      // （attacker/defender/count/stolenTokenIds）。完了後に同じステップを描き直して一覧モーダルへ。
      const mine = closedCount;
      // 【続き1178】待っている間に強制的に片づけられていたら（退室など）、告知を出し直さない
      stealAnimHelper(step.stealAnim, () => { if (mine === closedCount) showStep(step); });
    } catch (err) {
      console.error("gate-invasion-modal steal anim failed", err);
      showStep(step);
    }
    return;
  }

  // この段の結果を、いま初めて見せる（据え置きの解除。gate-invasion-stage.js 参照）。
  if (step.releaseStage) {
    try {
      releaseGateInvasionStage(step.releaseStage.attacker, step.releaseStage.group);
    } catch (err) {
      /* 見た目だけなので握りつぶす */
    }
  }
  // この告知の列を終える（スキップ・×・背景の押下で共通）。3か所に同じ処理を散らすと
  // どれかだけ直し忘れる。
  const skipAll = (via) => {
    // どの操作で飛ばしたかを残す（次に『勝手にスキップされた』と報告が来た時、
    // 押されたのか・例外なのかを1行で切り分けられるように）。
    logAction("diag-gate-invasion-skipped", { via: via || "?", 残り: queue.length });
    // 🔴【#971・続き996】捨てる段の中に「手札を奪う」段があれば、相手を待たせたままにしない。
    飛ばした奪取の待ちを解き放つ(queue, via || "?");
    queue = [];
    closeCurrent();
    notifyQueueDrained();
  };
  backdropEl = document.createElement("div");
  backdropEl.style.cssText = "position: fixed; inset: 0; z-index: 10001; background: rgba(0, 0, 0, 0.55); cursor: pointer;";
  // 【#380】背景（画面の関係ない所）を押したら、×ボタン・スキップと**同じこと**をする。
  // こちらの告知は自動で進むので「次へ」は無く、できるのは列を終えること。
  backdropEl.addEventListener("click", () => {
    const since = Date.now() - stepShownAt;
    if (since < BACKDROP_SHIELD_MS) {
      // 出たばかり＝盤面を触ろうとした指が当たった可能性が高いので無視する。
      logAction("diag-gate-invasion-skip-ignored", { sinceMs: since });
      return;
    }
    skipAll("背景");
  });

  modalEl = document.createElement("div");
  modalEl.className = "so7-gate-notice"; // 【続き1177】箱ではなく、左右が消える暗い帯で出す（style.css の続き1165）
  const size = getComputedStyle(document.documentElement).getPropertyValue("--gate-invasion-modal-size").trim() || "28rem";
  const skin = neutralModalSkin();
  modalEl.style.cssText = `
    position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
    width: min(${size}, 92vw); border-radius: 0.5rem; padding: 1.2rem;
    z-index: 10002; font-family: sans-serif; ${skin.panel}
  `;

  const title = document.createElement("div");
  title.textContent = t("game.gate.title");
  title.style.cssText = `font-weight: bold; margin-bottom: 0.6rem; color: ${skin.gold};`;

  const body = document.createElement("div");
  body.style.cssText = "font-size: 0.9rem; line-height: 1.7; margin-bottom: 0.8rem; white-space: pre-wrap;";
  body.textContent = step.text;

  const skipBtn = document.createElement("button");
  skipBtn.textContent = t("game.gate.skip");
  skipBtn.style.cssText =
    `padding: 0.4rem 1.4rem; ${skin.btn} border: none; border-radius: 0.25rem; cursor: pointer; margin-top: 0.4rem;`;
  skipBtn.addEventListener("click", () => skipAll("スキップ"));

  // 🔴【#565・2026-11-11】**✕ は「この告知を閉じる」＝次の段へ進むだけにする。**
  //   報告「侵攻された後一気にムーブフェイズになってしまっている」。行動ログに
  //   `diag-gate-invasion-skipped {via:"✕", 残り:5}` が残っていた＝**✕ が残り5段を
  //   まとめて飛ばしていた**（スキップボタンとまったく同じ動き）。
  //   ✕ は「いま出ているものを閉じる」と読まれるので、列ごと消えるのは驚きになる。
  //   ⇒ ✕＝次の段へ／「スキップ」＝列を終える、と役割を分ける（できることは減らない）。
  const nextStep = (via) => {
    logAction("diag-gate-invasion-next", { via: via || "?", 残り: queue.length });
    closeCurrent();
    advance();
  };
  modalEl.appendChild(createModalCloseX(() => nextStep("✕")));
  modalEl.appendChild(title);
  modalEl.appendChild(body);
  if (step.cardsHtml) {
    const cardsWrap = document.createElement("div");
    cardsWrap.innerHTML = step.cardsHtml;
    modalEl.appendChild(cardsWrap);
    // プレースホルダーにカード面（テキスト合成/画像）を描画する。
    cardsWrap.querySelectorAll(".gate-invasion-modal-card-img[data-cardface-id]").forEach((el) => {
      const id = el.dataset.cardfaceId;
      showCardFace(el, id, getCardImagePath(id));
    });
  }
  modalEl.appendChild(skipBtn);

  document.body.appendChild(backdropEl);
  document.body.appendChild(modalEl);
  // 調査用: showStepが実際にモーダルをDOMへ追加できたか（ここまで来れば画面に出ているはず）。
  stepShownAt = Date.now();
  logAction("diag-gate-invasion-showstep", { text: String(step?.text ?? "").slice(0, 24), inDom: document.body.contains(modalEl) });

  currentTimer = setTimeout(() => {
    closeCurrent();
    advance();
  }, getStepDurationMs());
}

function advance() {
  if (queue.length === 0) {
    notifyQueueDrained();
    return;
  }
  const step = queue.shift();
  // ユーザー報告（続き86）「ゲート侵攻時の手札を選ぶやつとかの演出が表示されて
  // いない」の調査用。このモーダル自体には元々try/catchが無く、showStep内の
  // どこか（buildCardsHtmlが参照するgetCardDefinition/getCardImagePath等）で
  // 想定外の値（存在しないcardId等）に当たって例外が飛ぶと、そこで静かに処理が
  // 止まり、以後キューに積まれた分も含めて二度と表示されなくなる
  // （queue/modalElの状態は最後に成功した時点のまま残り得るため、
  // isGateInvasionQueueActive()はtrueのまま固まって見える）。診断ログを残し、
  // 例外発生時はこのステップを諦めて次へ進めるようにする（無限に固まったままに
  // ならないようにする保険）。
  try {
    showStep(step);
  } catch (err) {
    console.error("gate-invasion-modal showStep failed", err);
    logAction("diag-gate-invasion-modal-error", { message: String(err?.message ?? err), stepText: step?.text });
    closeCurrent();
    advance();
  }
}

// events: so7-apply-action.tsのstate_changed Broadcastペイロードに載っているgateInvasionEvents。
// 既に表示中/待機中のキューがあれば、その末尾に新しいステップを追加する（連続してゲート侵攻が
// 起きた場合でも、既存の表示を中断せず順番に見せる）。
export function enqueueGateInvasionSteps(events) {
  let newSteps;
  try {
    newSteps = buildSteps(events);
  } catch (err) {
    console.error("gate-invasion-modal buildSteps failed", err);
    logAction("diag-gate-invasion-modal-error", { message: String(err?.message ?? err), phase: "buildSteps" });
    return;
  }
  // 保険（ユーザー報告「オンラインのゲート侵攻演出が出ない」対策）: modalElが残っているのに
  // 実際にはDOMから外れている（何らかの理由で消えた・作り直された）場合、staleとみなして
  // リセットする。これが残ったままだと wasEmpty=false になり、以後ゲート侵攻演出が二度と
  // 出なくなる（isGateInvasionQueueActive()だけtrueで固まる）。
  if (modalEl && !document.body.contains(modalEl)) {
    logAction("diag-gate-invasion-stale-modal", {});
    closeCurrent();
  }
  const wasEmpty = queue.length === 0 && !modalEl;
  // 調査用（ユーザー報告「オンラインのゲート侵攻演出が出ない」）: enqueue時点でwasEmptyが
  // falseだと、既存のmodalEl/queueが残っているとみなしてadvance()を呼ばず、演出が
  // 出ないまま詰まる。wasEmpty・残キュー・modalElの有無を記録して原因を切り分ける。
  logAction("diag-gate-invasion-enqueue", { newSteps: newSteps.length, wasEmpty, queueLenBefore: queue.length, hasModalEl: !!modalEl });
  // 【#1094】この侵攻がいつ届いたか。奪われる側が「もう終わった合図か」を見分けるのに使う。
  for (const step of newSteps) if (step.stealAnim) step.stealAnim.queuedAt = Date.now();
  queue.push(...newSteps);
  // 新規シーケンス開始時のみ、獲得予定エターナルを先に隠す（issue: 演出前の見え／急な消え）。
  // 既存キューへの追加時は、進行中の演出が使う単一の抑制状態を上書きしないよう触らない。
  if (wasEmpty && eternalPreHideHelper) {
    const firstEternal = events.find((ev) => ev.eternalCardId);
    if (firstEternal) {
      try {
        eternalPreHideHelper(firstEternal.attacker, firstEternal.eternalCardId);
      } catch (err) {
        console.error("gate-invasion-modal eternal pre-hide failed", err);
      }
    }
  }
  if (wasEmpty) advance();
}
