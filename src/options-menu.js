// 画面右上の「⚙ オプション」ボタン。押すと開発者/管理者向けの各種ツールや、プレイヤーが
// その場で切り替えたい基本設定をまとめた小さなドロップダウンが開く。以前は「⚙ 管理者モード」が
// 単独のボタンとして左上にあったが、ここに統合し、左上はゲームタイトル表示用に空けた。

import { openAdminPanel } from "./admin.js";
import { setIconLabel } from "./ui-icons.js";
import { getLang, setLangWithNotice, SUPPORTED_LANGS, LANG_LABEL, onLangChange } from "./i18n.js";
import { t } from "./ui-text.js";
// 🔴【続き1068】CPU戦開始時の「ランク戦も探す？」の出し入れ。モーダルの中の
//   「次回から表示しない」で切った人が、ここから戻せるようにする
//   （切りっぱなしで二度と戻せない設定を作らない＝このセクションの決まり）。
import { isCpuRankedPromptOff, setCpuRankedPromptOff } from "./cpu-ranked-prompt.js";
import { isRivalVoiceOn, isRivalWordsOn, setRivalVoiceOn, setRivalWordsOn } from "./rival-words.js";
import { isAutoDragRestrictionEnabled, setAutoDragRestrictionEnabled } from "./auto-drag-restriction.js";
import { openActionLogPanel } from "./action-log.js";
import { markCleanExit } from "./crash-blackbox.js";
import { openCardDevMode } from "./card-dev-mode.js";
import { isProfileLayoutEditMode, setProfileLayoutEditMode } from "./profile-layout-editor.js";
import { isAutoProcessingEnabled, setAutoProcessingEnabled } from "./card-effect-engine.js";
import {
  isPseudoCpuModeEnabled,
  setPseudoCpuModeEnabled,
  isPseudoCpuIncludeSelf,
  setPseudoCpuIncludeSelf,
  getPseudoCpuDeadlineMs,
  setPseudoCpuDeadlineMs,
} from "./admin.js";
import { openDeckViewer, deckViewerTitle } from "./deck-viewer.js";
import { canResignNow, requestResign } from "./resign.js";
import { isLockAreaBarVisible, setLockAreaBarVisible } from "./lock-area-bar.js";
import { isLockColorVisible, setLockColorVisible } from "./lock-color.js";
import { getCinematicLevel, setCinematicLevel } from "./cinematic-camera.js";
import { isInteractionToggleVisible, setInteractionToggleVisible } from "./interaction-mode.js";
import { isTouchPrimaryDevice } from "./device-detect.js";
import { isActionConfirmEnabled, setActionConfirmEnabled } from "./action-confirm-prefs.js";
import { isCellConfirmEnabled, setCellConfirmEnabled } from "./cell-confirm.js";
import { isAutoPaySingleExtraColorEnabled, setAutoPaySingleExtraColorEnabled } from "./auto-pay-single-cost.js"; // #489
import { isBoardIllustOnly, setBoardIllustOnly } from "./board-card-display.js";
import { isFixedHandEnabled, setFixedHandEnabled } from "./fixed-hand.js";
import { getSoundVolume, setSoundVolume, getBgmVolume, setBgmVolume, supportsVibration, isVibrationEnabled, setVibrationEnabled, DEFAULT_SOUND_VOLUME, DEFAULT_BGM_VOLUME} from "./sound.js";
import {
  setCardPreviewSize,
  getCardPreviewSide,
  setCardPreviewSide,
  setCardArrivalSize,
  DEFAULT_CARD_PREVIEW_SIZE,
  DEFAULT_CARD_ARRIVAL_SIZE,
} from "./card-preview-size.js";
import {
  getCpuSpeed,
  setCpuSpeed,
  isCpuAutoSkipEnabled,
  setCpuAutoSkipEnabled,
  getCpuDifficulty,
  setCpuDifficulty,
  isAfkCpuTakeoverEnabled,
  setAfkCpuTakeoverEnabled,
  getAfkTimeoutThreshold,
  setAfkTimeoutThreshold,
  getAfkCpuDifficulty,
  setAfkCpuDifficulty,
} from "./cpu-battle-state.js";
import { SHORTCUT_TARGETS, getShortcut, setShortcut, registerShortcutSettingsOpener } from "./player-buttons.js";
import { createBackdrop, showConfirmModal } from "./ui-helpers.js";
import { isDeviceLight, setDeviceLight } from "./device-light.js";
import {
  isFlightAnimationDisabled,
  setFlightAnimationDisabled,
  isArrivalEffectDisabled,
  setArrivalEffectDisabled,
  isContinuousGlowDisabled,
  setContinuousGlowDisabled,
  applyReduceGlow,
  getContinuousGlowSetting,
  rememberMotionHere,
  isOpponentBaseTimerVisible,
  setOpponentBaseTimerVisible,
} from "./motion-prefs.js";
// 🔴【続き757】実機の動作確認（device-check.js）。
// ⚠ cpu-battle-state.js は pref-registry だけを読む軽いモジュール＝循環しない。
import { runDeviceCheck, formatDeviceCheck } from "./device-check.js";
import { isCpuBattleActive } from "./cpu-battle-state.js";
import {
  saveMyPreference,
  resetMyAppearanceSettings,
  isAdminUser,
  getCurrentUser,
  signInWithGoogle,
  isOnlineMode,
  getSelfSeat,
  fetchAndHydrate,
  getCurrentGameId,
  isRankedGame,
  deleteMyAccount,
} from "./online.js";
import { buildIconButtonContent, wireIconButtonClick, onIconLabelRefresh } from "./icon-action-button.js";
import { openStatsPlayerLinkModal } from "./stats-player-link.js";
import { fetchStatsProfile } from "./stats-profile.js";
import { isFlatten2dMode, setFlatten2dMode } from "./tablet-2d-mode.js";
// 【#679】ホームに追加したアプリからも新しい見た目を選べるように（localStorage は別の入れ物）。
import { isUiV2, setUiV2 } from "./ui-v2.js";
import { isFullscreenSupported, isFullscreenActive, toggleFullscreen } from "./fullscreen-toggle.js";
import {
  isRankedNotifyEnabled,
  setRankedNotifyEnabled,
  getRankedNotifyWindow,
  setRankedNotifyWindow,
} from "./ranked-notify.js";
import { getOptionArea } from "./option-area.js";
import { getState, requestAutoProcessingToggle } from "./state.js";
// 🔴【続き964】「🚨 動かなくなった時（緊急）」。作る所は emergency-controls.js の1つだけ
//   （不具合報告の中にも同じものを出すので、ここに書くと片方だけ直して食い違う）。
import { shouldShowEmergencyControls, buildEmergencyControls, emergencyPhaseLabel } from "./emergency-controls.js";
import { getFinalLockApprovalOrder } from "./board-layout.js";
import { isBoard3dEnabled, setBoard3dEnabledSetting, isBoard3dLit, setBoard3dLit } from "./board-3d-setting.js";
// 【続き1114】立体ペット。設定値だけの極小モジュール（three.js を巻き込まない）。
import { isPet3dEnabledSetting, setPet3dEnabledSetting } from "./pet-3d-setting.js";
// 【続き1077】「見た目の重さ」の3段。判断だけを持つ葉（import を1つも持たない）。
import { GRAPHICS_PRESETS, detectGraphicsPreset, getGraphicsPreset } from "./graphics-preset.js";

function buildMenuItem(label, onClick) {
  const btn = document.createElement("button");
  btn.className = "options-menu-item";
  btn.textContent = label;
  btn.addEventListener("click", onClick);
  return btn;
}

// 🔴【続き1074】アカウントの削除。**2段階で聞く**——取り消せない操作なので。
//   ⚠ プライバシーポリシー（privacy.html）に「⚙オプションから削除できる」と書いた。
//     置き場所を変える時は**あちらの文も直す**こと（直さないとポリシーが嘘になる）。
async function confirmAndDeleteAccount() {
  const ok1 = await showConfirmModal(t("del.body"), { 見出し: t("del.title"), はい: t("del.yes") });
  if (!ok1) return;
  const ok2 = await showConfirmModal(t("del.body2"), { 見出し: t("del.title2"), はい: t("del.yes2") });
  if (!ok2) return;
  const { showNoticeModal } = await import("./ui-helpers.js");
  try {
    await deleteMyAccount();
  } catch (err) {
    console.error("アカウントの削除に失敗", err);
    showNoticeModal(t("del.failed"));
    return;
  }
  // 消した後の画面には前の人の名前・設定が残っているので、丸ごと読み込み直す。
  showNoticeModal(t("del.done"), {
    onClose: () => {
      markCleanExit(); // 意図的な再読み込み＝ブラックボックスに「不審な落下」と誤検知させない
      window.location.reload();
    },
  });
}

function buildSectionTitle(text) {
  const el = document.createElement("div");
  el.className = "options-menu-section-title";
  el.textContent = text;
  return el;
}

// 項目数が増えて縦に長くなりすぎたため、admin.jsの<details>と同じ考え方で、性質の近い
// 項目をグループごとに開閉できるようにする。buildContent(content)で中身を組み立てる。
// icon（続き64、ユーザー要望「見た目を整理するアイデアをください」への対応で追加した
// 「セクション見出しに小さいアイコンを付けて一覧性を上げる」）: 絵文字1文字程度を想定。
// onReset（省略可、同じくユーザー要望「セクションごとの初期設定に戻すボタン」）: 渡すと
// summary行の右端に小さな「戻す」ボタンを出す。クリックしてもdetailsの開閉（summaryの
// 既定動作）が起きないようstopPropagation/preventDefaultする。
// 🔴【続き722】?ui=v2 の基本設定を、試作（Settings）の「左に分類・右に中身」へ。
//   ユーザーの問い「出来そう？」への答え＝**できる。しかも思ったより小さく済んだ。**
//   この画面は既に「見出し＋中身」の箱（<details>）の積み重ねなので、**その見出しを
//   左の列へ写して、選んだ1つだけを開く**だけでよかった（設定の中身は1行も触らない）。
//   ⚠ 既定（?ui=0）では**この関数は何もしない**＝今までどおりの1本の長い列。
//   ⚠ 畳む／開く仕掛け自体は残してある（左の列を押すと details.open を付け替えるだけ）。
//     効かない時も「全部開いた長い列」に戻るだけで、設定が消えることはない。
//   ⚠ 見出しの無い行（言語・よく使う設定・管理者用など）は**右の列の上にそのまま**残す。
// 🔴🔴【続き1136・ユーザー判断「大きな札を並べた入口にする」「スクロールは無くしたい」】
//   詳細設定を**2枚の画面**にする: ①大きな札を並べた入口 ②押した群だけが画面いっぱい。
//   ⚠ **巻物（スクロール）を出さない**のが目的なので、群の中身が1画面に入らない時は
//     **ページ送り（＜ 1/2 ＞）**で分ける。実測（スマホ横）で入らないのは
//     「画面の見え方」だけ（1041 対 入る高さ 671）だが、文字を大きくすると増える。
//   ⚠ 設定の中身（行の作り方）は**1行も触らない**。並べ替えているだけなので、
//     この関数が失敗しても applyOptionsRailV2（左の列）に戻るだけで設定は消えない。
//   ⚠ 管理者向けの行は**元から isAdminUser() の時しか作られない**（管理者へ寄せる 参照）
//     ので、ここで隠す必要は無い＝一般の人の札には最初から出ない。
// 🔴🔴【続き1137・ユーザー報告「通常の設定画面も項目を広げるとスクロールなしなので、
//   下側が見れなくなります」】基本設定（1画面目）にも**同じページ送り**を付ける。
//   ⚠ **並びは1つも変えない**（札にもしない）——ここは「開いた直後にそのまま触れる」
//     のが取り柄の画面（続き299）。やるのは「入らない分を次のページへ送る」だけ。
//   ⚠ 中の箱を**包まない**。`#options-menu-panel.is-basic-view > .options-menu-details` のように
//     **直下を指す規則**（#318）が たくさん在るので、包むと見た目が丸ごと崩れる。
//   ⚠ 折りたたみを開け閉めすると高さが変わるので、**その都度数え直し、
//     いま触った箱が居るページへ移る**（勝手に別のページへ飛ばされないため）。
function applyBasicPagerV3(panel) {
  try {
    if (!panel || !document.body.classList.contains("ui-v2")) return false;
    const 戻る = panel.querySelector("#options-menu-back");
    const 題 = [...panel.children].find((el) => el.classList?.contains("options-menu-section-title")) || null;
    const 送り = document.createElement("div");
    送り.className = "options-v3-pager";
    送り.hidden = true;
    let 総頁 = 1, 今の頁 = 0;
    // 🔴🔴【実測で判明】**「同じ物か」で外してはいけない。「種類」で外す。**
    //   画面は何度も描き直され、そのたびに新しいページ送りができる。
    //   古い回の見張りが残っていると、そちらは**新しいページ送りを「自分のではない」と
    //   見なして隠してしまう**（実際に、送りが display:none になって押せなくなった）。
    const 対象 = () => [...panel.children].filter((el) => el !== 戻る && el !== 題
      && !el.classList.contains("options-v3-pager") && !el.classList.contains("options-menu-section-title"));
    const 頁を見せる = (p) => {
      今の頁 = Math.max(0, Math.min(総頁 - 1, p));
      for (const el of 対象()) el.classList.toggle("is-v3-hidden", Number(el.dataset.v3Page || 0) !== 今の頁);
      送り.querySelector(".options-v3-pager-now").textContent = (今の頁 + 1) + " / " + 総頁;
      送り.querySelector(".options-v3-pager-prev").disabled = 今の頁 === 0;
      送り.querySelector(".options-v3-pager-next").disabled = 今の頁 >= 総頁 - 1;
    };
    const 頁を組む = (居たい) => {
      const 子 = 対象();
      for (const el of 子) { el.classList.remove("is-v3-hidden"); delete el.dataset.v3Page; }
      panel.classList.remove("is-v3-overflow");
      送り.hidden = true;
      const cs = getComputedStyle(panel);
      // ⚠ 入る高さ＝パネルの中身の高さ から、上の2つと送りと余白を引く。
      //   （getBoundingClientRect は画面の倍率が掛かるので使わない＝続き1122 の罠）
      const 入る = panel.clientHeight - parseFloat(cs.paddingTop || 0) - parseFloat(cs.paddingBottom || 0)
        - (戻る ? 戻る.offsetHeight : 0) - (題 ? 題.offsetHeight : 0) - 48;
      if (入る <= 0 || !子.length) return;
      let 頁 = 0, 積 = 0, 最大 = 0;
      for (const el of 子) {
        const h = el.offsetHeight + 10;
        最大 = Math.max(最大, h);
        if (積 > 0 && 積 + h > 入る) { 頁++; 積 = 0; }
        el.dataset.v3Page = String(頁);
        積 += h;
      }
      総頁 = 頁 + 1;
      if (最大 > 入る) panel.classList.add("is-v3-overflow"); // 1つで画面を超える時だけ巻物を許す
      if (総頁 > 1) 送り.hidden = false;
      const 行き先 = 居たい && 居たい.dataset.v3Page != null ? Number(居たい.dataset.v3Page) : 今の頁;
      頁を見せる(行き先);
      // 🔴🔴【実測で足した】**見積もりが足りないことがある**（ページ送りの高さ・行の余白・
      //   折り返しの増減）。実測で 23px あふれた。⇒ **出してから実際のあふれを測り、
      //   その分だけ入る高さを削って数え直す**（多くても3回で止める＝無限に回らない）。
      let 余り = panel.scrollHeight - panel.clientHeight;
      let 回 = 0;
      while (余り > 0 && 回 < 3) {
        const 詰める = 余り + 6;
        let p = 0, 積2 = 0;
        for (const el of 子) {
          const h = el.offsetHeight + 10;
          if (積2 > 0 && 積2 + h > 入る - 詰める * (回 + 1)) { p++; 積2 = 0; }
          el.dataset.v3Page = String(p);
          積2 += h;
        }
        総頁 = p + 1;
        if (総頁 > 1) 送り.hidden = false;
        頁を見せる(Math.min(今の頁, 総頁 - 1));
        余り = panel.scrollHeight - panel.clientHeight;
        回++;
      }
    };
    for (const [名, 役] of [["options-v3-pager-prev", -1], ["options-v3-pager-next", 1]]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = 名;
      b.textContent = 役 < 0 ? "＜" : "＞";
      b.addEventListener("click", () => 頁を見せる(今の頁 + 役));
      送り.appendChild(b);
    }
    {
      const now = document.createElement("span");
      now.className = "options-v3-pager-now";
      送り.insertBefore(now, 送り.lastChild);
    }
    panel.appendChild(送り);
    panel.classList.add("is-v3");
    // 折りたたみの開け閉め（toggle は上へ伝わらないので**捕まえる段**で受ける）。
    // 🔴 **見張りは1つだけ**（描き直すたびに足すと、古い回の分まで走る）。
    //   いちばん新しい「数え直す係」をパネルに預けておき、見張りはそれを呼ぶ。
    panel.__v3Repage = 頁を組む;
    if (!panel.dataset.v3PagerBound) {
      panel.dataset.v3PagerBound = "1";
      panel.addEventListener("toggle", (e) => {
        const 箱 = e.target && e.target.closest ? e.target.closest(".options-menu-details") : null;
        panel.__v3Repage?.(箱 && 箱.parentElement === panel ? 箱 : null);
      }, true); // toggle は上へ伝わらないので**捕まえる段**で受ける
    }
    頁を組む(null);
    return true;
  } catch (err) {
    console.error("applyBasicPagerV3 failed", err); // 失敗したら今までどおり（下の巻物）
    return false;
  }
}
// 🔴【続き1138・ユーザー要望「基本設定画面もタイルにしませんか？」】
//   行動（カード一覧・タイトルに戻る・詳細設定）は**押したら即その行動**の札にする
//   ＝群の中へ入れない（1回で済むタップを2回にしない）。
function applyOptionsTilesV3(panel, { 行動も札に = false, 残りの名 = null } = {}) {
  try {
    if (!panel || !document.body.classList.contains("ui-v2")) return false;
    const 箱 = [...panel.children].filter((el) => el.tagName === "DETAILS" && el.classList.contains("options-menu-details"));
    if (箱.length + (行動も札に ? 1 : 0) < 2) return false;
    const 戻る = panel.querySelector("#options-menu-back");
    const 題 = [...panel.children].find((el) => el.classList?.contains("options-menu-section-title")) || null;
    let 残り = [...panel.children].filter((el) => el !== 戻る && el !== 題 && !箱.includes(el));

    const 舞台 = document.createElement("div");
    舞台.className = "options-v3-stage";
    const 札板 = document.createElement("div");
    札板.className = "options-v3-tiles";
    const 群箱 = document.createElement("div");
    群箱.className = "options-v3-group";
    const 送り = document.createElement("div");
    送り.className = "options-v3-pager";
    const 控え = document.createElement("div");
    控え.className = "options-v3-holder";
    控え.hidden = true;

    // 群の一覧（折りたたみの箱）＋ 見出しを持たない行をまとめた「その他」の1枚
    const 群たち = 箱.map((d) => ({ 名: d.querySelector(".options-menu-details-title"), 中身: d }));
    // ⚠ 行動の札は**元のボタンをそのまま押す**（配線を1本も引き直さない＝壊れようがない）。
    const 行動 = 行動も札に
      ? 残り.filter((el) => el.classList.contains("options-menu-item") || el.classList.contains("options-menu-detail-entry"))
      : [];
    for (const el of 行動) {
      const 名 = document.createElement("span");
      名.className = "options-menu-details-title";
      名.textContent = (el.querySelector(".options-menu-detail-entry-title") || el).textContent.trim();
      群たち.push({ 名, 行動: el });
    }
    残り = 残り.filter((el) => !行動.includes(el));
    if (残り.length) {
      const 他 = document.createElement("details");
      他.className = "options-menu-details is-v3-leftovers";
      const 頭 = document.createElement("summary");
      const 名 = document.createElement("span");
      名.className = "options-menu-details-title";
      名.textContent = 残りの名 || t("opt.v3.account");
      頭.appendChild(名);
      他.appendChild(頭);
      const c = document.createElement("div");
      c.className = "options-menu-details-content";
      for (const el of 残り) c.appendChild(el);
      他.appendChild(c);
      群たち.push({ 名, 中身: 他 });
    }
    for (const g of 群たち) if (g.中身) 控え.appendChild(g.中身);
    for (const g of 群たち) if (g.行動) 控え.appendChild(g.行動); // 札から押すので元は隠す

    // ── ページ送り ──────────────────────────────
    let 総頁 = 1;
    let 今の頁 = 0;
    const 頁を見せる = (p) => {
      今の頁 = Math.max(0, Math.min(総頁 - 1, p));
      for (const el of 群箱.querySelectorAll("[data-v3-page]")) {
        el.classList.toggle("is-v3-hidden", Number(el.dataset.v3Page) !== 今の頁);
      }
      送り.querySelector(".options-v3-pager-now").textContent = (今の頁 + 1) + " / " + 総頁;
      送り.querySelector(".options-v3-pager-prev").disabled = 今の頁 === 0;
      送り.querySelector(".options-v3-pager-next").disabled = 今の頁 >= 総頁 - 1;
    };
    const 頁を組む = () => {
      const 中 = 群箱.querySelector(".options-menu-details-content");
      総頁 = 1; 今の頁 = 0;
      群箱.classList.remove("is-v3-overflow");
      送り.hidden = true;
      if (!中) return;
      const 子 = [...中.children];
      for (const el of 子) { el.classList.remove("is-v3-hidden"); delete el.dataset.v3Page; }
      // 🔴🔴【実測で直した】**中身の高さを測ってはいけない**——まだ分けていないので
      //   そこには全部が入っており、「入る高さ」ではなく「ぜんぶの高さ」が返る
      //   （スマホで 267px あふれた）。⇒ **箱の方（親が決めた高さ）から、見出しの行を引く。**
      //   ⚠ getBoundingClientRect は画面の倍率が掛かるので使わない（続き1122 の罠）。
      const 箱el = 群箱.querySelector(".options-menu-details");
      const 見出しel = 箱el ? 箱el.querySelector("summary") : null;
      const 入る = (箱el ? 箱el.clientHeight : 群箱.clientHeight) - (見出しel ? 見出しel.offsetHeight : 0) - 10;
      if (入る <= 0) return;
      let 頁 = 0, 積 = 0, 最大 = 0;
      for (const el of 子) {
        const h = el.offsetHeight + 8; // 8 ＝ 行間のおおよそ
        最大 = Math.max(最大, h);
        if (積 > 0 && 積 + h > 入る) { 頁++; 積 = 0; }
        el.dataset.v3Page = String(頁);
        積 += h;
      }
      総頁 = 頁 + 1;
      // ⚠ 1行だけで画面を超える行は**割れない**ので、その時だけ巻物を許す（正直な逃げ道）。
      if (最大 > 入る) 群箱.classList.add("is-v3-overflow");
      if (総頁 > 1) 送り.hidden = false;
      頁を見せる(0);
    };

    for (const [名, 役] of [["options-v3-pager-prev", -1], ["options-v3-pager-next", 1]]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = 名;
      b.textContent = 役 < 0 ? "＜" : "＞";
      b.addEventListener("click", () => 頁を見せる(今の頁 + 役));
      送り.appendChild(b);
    }
    {
      const now = document.createElement("span");
      now.className = "options-v3-pager-now";
      送り.insertBefore(now, 送り.lastChild);
    }

    // ── 開く／閉じる ────────────────────────────
    const 閉じる = () => {
      for (const g of 群たち) if (g.中身) 控え.appendChild(g.中身);
      送り.hidden = true;
      panel.classList.remove("is-v3-group-open");
    };
    const 開く = (i) => {
      const g = 群たち[i];
      if (!g) return;
      if (g.行動) { g.行動.click(); return; } // 行動の札＝元のボタンをそのまま押す
      群箱.insertBefore(g.中身, 送り);
      g.中身.open = true;
      panel.classList.add("is-v3-group-open");
      頁を組む();
    };

    群たち.forEach((g, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "options-v3-tile";
      // ⚠ 名前の部品ごと写す（線画アイコンが付いているので、字だけだと絵が落ちる）。
      b.appendChild(g.名 ? g.名.cloneNode(true) : document.createTextNode(""));
      b.addEventListener("click", () => 開く(i));
      札板.appendChild(b);
    });

    // 「← 戻る」は、群を開いている間は**札の入口へ戻る**。
    // ⚠ パネル側の**捕まえる段**で受ける——同じボタンに後から足した listener は
    //   先に付いている方より後に走るので、そこでは止められない。
    // 🔴 こちらも**見張りは1つだけ**（上と同じ理由）。
    panel.__v3CloseGroup = 閉じる;
    if (!panel.dataset.v3BackBound) {
      panel.dataset.v3BackBound = "1";
      panel.addEventListener("click", (e) => {
        if (!panel.classList.contains("is-v3-group-open")) return;
        const t2 = e.target;
        if (t2 && t2.closest && t2.closest("#options-menu-back")) {
          e.preventDefault();
          e.stopPropagation();
          panel.__v3CloseGroup?.();
        }
      }, true);
    }

    群箱.appendChild(送り);
    送り.hidden = true;
    舞台.append(札板, 群箱, 控え);
    panel.appendChild(舞台);
    panel.classList.add("is-v3"); // 見た目の当て先（「← 戻る」を左へ寄せる等）
    return true;
  } catch (err) {
    console.error("applyOptionsTilesV3 failed", err); // 失敗したら左の列（v2）へ戻す
    return false;
  }
}
function applyOptionsRailV2(panel) {
  try {
    if (!panel || !document.body.classList.contains("ui-v2")) return;
    const 箱 = [...panel.children].filter((el) => el.tagName === "DETAILS" && el.classList.contains("options-menu-details"));
    if (箱.length < 2) return;
    const 先頭 = panel.firstChild;
    const 見出し行 = [...panel.children].filter((el) => el.classList?.contains("options-menu-section-title"));
    // 🔴🔴【#1047・続き1134・ユーザーの絵で判明】**見出しの行を全部パネル直下に残していた。**
    //   「アクションログ」「管理者モード」「カード開発モード」などは折りたたみの箱ではなく
    //   見出しなので、ここで取り除かれて**中の列の外（＝右の中身の下）に居残っていた**。
    //   そのぶんパネルが画面より高くなり、**画面ぜんぶが巻物**になっていた
    //   （続き1133 で「下の段だけ動く」形にしたのに直らなかったのはこれが理由。
    //    台はログインしていないのでこれらの見出しが出ず、はみ出しを再現できていなかった）。
    //   ⇒ **いちばん上の見出し（「詳細設定」）だけを残し、残りは順番を保ったまま中の列へ**。
    const 題 = 見出し行[0] || null;
    const 残り = [...panel.children].filter((el) => el !== 先頭 && el !== 題);
    const wrap = document.createElement("div");
    wrap.className = "options-v2-wrap";
    const rail = document.createElement("div");
    rail.className = "options-v2-rail";
    const body = document.createElement("div");
    body.className = "options-v2-body";
    for (const el of 残り) body.appendChild(el);
    const 選ぶ = (i) => {
      箱.forEach((s, k) => {
        s.open = k === i;
        s.classList.toggle("is-rail-on", k === i);
      });
      [...rail.children].forEach((b, k) => b.classList.toggle("is-on", k === i));
    };
    箱.forEach((s, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "options-v2-rail-btn";
      b.textContent = s.querySelector(".options-menu-details-title")?.textContent || "";
      b.addEventListener("click", () => 選ぶ(i));
      rail.appendChild(b);
    });
    wrap.append(rail, body);
    panel.appendChild(wrap);
    選ぶ(0);
  } catch (err) {
    console.error("applyOptionsRailV2 failed", err); // 失敗しても今までの長い列が出るだけ
  }
}

function buildCollapsibleSection(title, buildContent, { icon, onReset } = {}) {
  const details = document.createElement("details");
  details.className = "options-menu-details";
  const summary = document.createElement("summary");
  const titleSpan = document.createElement("span");
  titleSpan.className = "options-menu-details-title";
  // 【続き1092】絵文字をやめて線画アイコンへ。知らない名前なら字だけ（空にしない）。
  if (icon) setIconLabel(titleSpan, icon, title);
  else titleSpan.textContent = title;
  summary.appendChild(titleSpan);
  if (onReset) {
    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "options-menu-section-reset-btn";
    resetBtn.textContent = t("opt.reset");
    resetBtn.title = t("opt.resetSectionTip");
    resetBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      onReset();
    });
    summary.appendChild(resetBtn);
  }
  details.appendChild(summary);
  const content = document.createElement("div");
  content.className = "options-menu-details-content";
  buildContent(content);
  details.appendChild(content);
  return details;
}

// ユーザー要望2026-08-28「基本設定内のUIを整備したい（ライトユーザーに優しくない）」への
// 対応（続き299）。折りたたまずベタ置きする「よく使う設定」ブロックの見出し。
// buildCollapsibleSectionと違い常に開いた状態＝パネルを開いた直後にそのまま操作できる。
function buildPlainGroupHeader(title, onReset) {
  const row = document.createElement("div");
  row.className = "options-menu-plain-group-header";
  const titleSpan = document.createElement("span");
  titleSpan.className = "options-menu-details-title";
  titleSpan.textContent = title;
  row.appendChild(titleSpan);
  if (onReset) {
    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "options-menu-section-reset-btn";
    resetBtn.textContent = t("opt.reset");
    resetBtn.title = t("opt.resetGroupTip");
    resetBtn.addEventListener("click", onReset);
    row.appendChild(resetBtn);
  }
  return row;
}

// 【続き640・ユーザー要望「デフォに戻せるようにもしてください」】つまみ1つだけを既定へ
// 戻す小さなボタン。セクション見出しの「戻す」は**そのセクションの設定を全部**戻してしまう
// ので（「画面の見え方」なら9項目）、大きさのように「いじって迷子になりやすい」項目には、
// その行だけ戻せる口を付ける。見た目は見出しの「戻す」と同じクラスを使い回す
// （スマホ用の拡大規則も同じクラスに付いているので、それもそのまま効く）。
function buildRowResetButton(onReset) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "options-menu-section-reset-btn";
  btn.textContent = t("opt.reset");
  btn.title = t("opt.resetRowTip");
  btn.addEventListener("click", onReset);
  return btn;
}

// セクションの中でさらに数項目をまとめたい時の小見出し。折りたたみは使わない——
// 折りたたみの中に折りたたみがあると存在に気づけないため、続き299で入れ子を全廃した。
function buildSubLabel(text) {
  const el = document.createElement("div");
  el.className = "options-menu-sub-label";
  el.textContent = text;
  return el;
}

// 「テスト用・上級者向け」セクション（続き299）。以前は「自動処理・タイマー」の中に、
// 普通に遊ぶ人には縁のない疑似CPUモードの設定（3項目＋長い説明）が常時並んでいて、
// ライトユーザーが自動処理のON/OFFを探しづらくなっていた。機能は残したまま（ユーザー要望
// 続き107「疑似CPUモードの設定を管理者以外にも触れるように」は維持）、専用の折りたたみへ
// 移した。AFK時のCPU代行（管理者のみ表示）も性質が近いのでここへまとめる。
function buildAdvancedSection() {
  return buildCollapsibleSection(
    t("opt.sec.group.advanced"),
    (content) => {
      const pseudoCpuNote = document.createElement("div");
      pseudoCpuNote.classList.add("options-menu-inline-note"); // 【続き1134】大きさは CSS 側で決める
      pseudoCpuNote.style.cssText = "color: #94a3b8; margin: 0 0 0.3rem; line-height: 1.5;";
      pseudoCpuNote.style.setProperty("--note-size", "0.75rem"); // ⚠ もとの大きさはそのまま（PCの見た目は変わらない）
      pseudoCpuNote.textContent =
        "疑似CPUモード（自動選択のテスト用）: オンライン対戦では部屋作成時の" +
        "チェックボックスが対局全体で優先される（下の「有効化」はローカルモード用）。" +
        "「自分の座席も対象に含める」は各プレイヤー個人の選択で、対局中いつでも変更できる。";
      content.appendChild(pseudoCpuNote);

      const pseudoCpuEnableRow = buildCheckboxRow("疑似CPUモードを有効にする（ローカルモード用）", isPseudoCpuModeEnabled(), (checked) => {
        setPseudoCpuModeEnabled(checked);
        window.dispatchEvent(new CustomEvent("admin:change"));
        // ユーザー要望（続き99）「ONにしたら現在持っている基本時間及び砂時計は0に
        // してください」。turn-timer.js側でこのイベントを受け、今まさに優先権を
        // 持っている座席が新しい設定で対象になったなら、待たずにその場で基本時間を
        // 1秒へ縮める。
        window.dispatchEvent(new CustomEvent("pseudo-cpu-settings-changed"));
      });
      content.appendChild(pseudoCpuEnableRow);

      const pseudoCpuSelfRow = buildCheckboxRow(
        "自分の座席も対象に含める（ONにすると対局が最初から最後まで自動進行し、観戦に徹することができる）",
        isPseudoCpuIncludeSelf(),
        (checked) => {
          setPseudoCpuIncludeSelf(checked);
          window.dispatchEvent(new CustomEvent("admin:change"));
          window.dispatchEvent(new CustomEvent("pseudo-cpu-settings-changed"));
        }
      );
      content.appendChild(pseudoCpuSelfRow);

      // ユーザー要望「疑似CPUモードの基本時間（従来固定1秒）をオプションで変更できる
      // ように」。対象座席がこの秒数だけで即タイムアウト→自動代行する。速くも遅くも
      // できるよう0.2〜10秒で調整可能（admin.jsのgetPseudoCpuDeadlineMs、localStorage保存）。
      const pseudoCpuTimeRow = document.createElement("label");
      pseudoCpuTimeRow.style.cssText =
        "display: flex; align-items: center; gap: 0.5rem; margin: 0.4rem 0 0.2rem;";
      pseudoCpuTimeRow.classList.add("options-menu-inline-note"); // 【続き1134】大きさは CSS 側で決める
      pseudoCpuTimeRow.style.setProperty("--note-size", "0.85rem"); // ⚠ もとの大きさはそのまま（PCの見た目は変わらない）
      const pseudoCpuTimeLabel = document.createElement("span");
      pseudoCpuTimeLabel.textContent = "疑似CPUの基本時間";
      pseudoCpuTimeLabel.style.cssText = "flex: 1;";
      const pseudoCpuTimeInput = document.createElement("input");
      pseudoCpuTimeInput.type = "number";
      pseudoCpuTimeInput.min = "0.2";
      pseudoCpuTimeInput.max = "10";
      pseudoCpuTimeInput.step = "0.1";
      pseudoCpuTimeInput.value = String(getPseudoCpuDeadlineMs() / 1000);
      pseudoCpuTimeInput.style.cssText =
        "width: 4.5rem; padding: 0.2rem 0.3rem; background: rgba(15,23,32,0.9); " +
        "border: 1px solid rgba(148,163,184,0.5); border-radius: 0.3rem; color: #e2e8f0;";
      pseudoCpuTimeInput.addEventListener("change", () => {
        const sec = Number(pseudoCpuTimeInput.value);
        if (Number.isFinite(sec) && sec > 0) {
          setPseudoCpuDeadlineMs(Math.round(sec * 1000));
          window.dispatchEvent(new CustomEvent("pseudo-cpu-settings-changed"));
        }
        pseudoCpuTimeInput.value = String(getPseudoCpuDeadlineMs() / 1000);
      });
      const pseudoCpuTimeUnit = document.createElement("span");
      pseudoCpuTimeUnit.textContent = "秒";
      pseudoCpuTimeRow.appendChild(pseudoCpuTimeLabel);
      pseudoCpuTimeRow.appendChild(pseudoCpuTimeInput);
      pseudoCpuTimeRow.appendChild(pseudoCpuTimeUnit);
      content.appendChild(pseudoCpuTimeRow);

      // AFK時のCPU代行（ユーザー要望2026-08-08）。連続タイムアップ回数のしきい値・代行CPUの
      // 強さは管理者だけが調整できる。切替そのものの挙動はturn-timer.js/main.jsが担い、
      // ここは設定値の編集だけ。
      if (isAdminUser()) {
        const afkTitle = document.createElement("div");
        afkTitle.classList.add("options-menu-inline-note"); // 【続き1134】大きさは CSS 側で決める
        afkTitle.style.cssText = "color: #fbbf24; margin: 0.9rem 0 0.3rem; font-weight: bold;";
        afkTitle.style.setProperty("--note-size", "0.78rem"); // ⚠ もとの大きさはそのまま（PCの見た目は変わらない）
        afkTitle.textContent = "AFK時のCPU代行（管理者のみ）";
        content.appendChild(afkTitle);

        content.appendChild(
          buildCheckboxRow("連続タイムアップで自動的にCPU代行へ切り替える", isAfkCpuTakeoverEnabled(), (checked) =>
            setAfkCpuTakeoverEnabled(checked)
          )
        );

        const afkThRow = document.createElement("label");
        afkThRow.classList.add("options-menu-inline-note"); // 【続き1134】大きさは CSS 側で決める
        afkThRow.style.cssText = "display:flex; align-items:center; gap:0.5rem; margin:0.4rem 0 0.2rem;";
        afkThRow.style.setProperty("--note-size", "0.85rem"); // ⚠ もとの大きさはそのまま（PCの見た目は変わらない）
        const afkThLabel = document.createElement("span");
        afkThLabel.textContent = "CPU代行へ切り替える連続タイムアップ回数";
        afkThLabel.style.cssText = "flex:1;";
        const afkThInput = document.createElement("input");
        afkThInput.type = "number";
        afkThInput.min = "1";
        afkThInput.max = "20";
        afkThInput.step = "1";
        afkThInput.value = String(getAfkTimeoutThreshold());
        afkThInput.style.cssText =
          "width:4rem; padding:0.2rem 0.3rem; background:rgba(15,23,32,0.9); border:1px solid rgba(148,163,184,0.5); border-radius:0.3rem; color:#e2e8f0;";
        afkThInput.addEventListener("change", () => {
          setAfkTimeoutThreshold(afkThInput.value);
          afkThInput.value = String(getAfkTimeoutThreshold());
        });
        const afkThUnit = document.createElement("span");
        afkThUnit.textContent = "回";
        afkThRow.append(afkThLabel, afkThInput, afkThUnit);
        content.appendChild(afkThRow);

        const afkDiffRow = document.createElement("label");
        afkDiffRow.classList.add("options-menu-inline-note"); // 【続き1134】大きさは CSS 側で決める
        afkDiffRow.style.cssText = "display:flex; align-items:center; gap:0.5rem; margin:0.2rem 0;";
        afkDiffRow.style.setProperty("--note-size", "0.85rem"); // ⚠ もとの大きさはそのまま（PCの見た目は変わらない）
        const afkDiffLabel = document.createElement("span");
        afkDiffLabel.textContent = "代行CPUの強さ";
        afkDiffLabel.style.cssText = "flex:1;";
        const afkDiffSel = document.createElement("select");
        afkDiffSel.style.cssText =
          "padding:0.2rem 0.3rem; background:rgba(15,23,32,0.9); border:1px solid rgba(148,163,184,0.5); border-radius:0.3rem; color:#e2e8f0;";
        [
          ["rookie", t("cpu.diff.rookie")],
          ["intermediate", t("cpu.diff.intermediate")],
          ["advanced", t("cpu.diff.advanced")],
          ["master", t("cpu.diff.master")],
        ].forEach(([v, label]) => {
          const opt = document.createElement("option");
          opt.value = v;
          opt.textContent = label;
          if (v === getAfkCpuDifficulty()) opt.selected = true;
          afkDiffSel.appendChild(opt);
        });
        afkDiffSel.addEventListener("change", () => setAfkCpuDifficulty(afkDiffSel.value));
        afkDiffRow.append(afkDiffLabel, afkDiffSel);
        content.appendChild(afkDiffRow);
      }
    },
    { icon: "flask" }
  );
}

function buildCheckboxRow(label, checked, onChange) {
  const row = document.createElement("label");
  row.className = "options-menu-checkbox-row";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = checked;
  checkbox.addEventListener("change", () => onChange(checkbox.checked));
  const span = document.createElement("span");
  span.textContent = label;
  row.appendChild(checkbox);
  row.appendChild(span);
  return row;
}

function buildVolumeRow() {
  const row = document.createElement("div");
  row.className = "options-menu-volume-row";
  const label = document.createElement("span");
  label.textContent = t("opt.soundVolume");
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "100";
  slider.step = "5";
  slider.value = String(Math.round(getSoundVolume() * 100));
  const valueLabel = document.createElement("span");
  valueLabel.className = "options-menu-volume-value";
  valueLabel.textContent = `${slider.value}%`;
  slider.addEventListener("input", () => {
    setSoundVolume(Number(slider.value) / 100);
    valueLabel.textContent = `${slider.value}%`;
  });
  row.appendChild(label);
  row.appendChild(slider);
  row.appendChild(valueLabel);
  return row;
}

// ユーザー要望「『オープニングBGMの音量』ではなくて『BGM』でよい。BGM全体の音量を
// 調整できるように」への対応。以前はオープニングBGM専用の個別音量（CSS変数）を
// 直接操作していたが、オープニング/ゲーム中/勝利時/待機中の全BGMをまとめて上下できる
// マスター音量（sound.jsのgetBgmVolume/setBgmVolume、効果音のmasterVolumeと対になる
// 独立した値）に切り替えた。個別のBGMごとの微調整は引き続き管理者モードの
// 「効果音の音量（個別）」グループに残っている。
function buildBgmVolumeRow() {
  const row = document.createElement("div");
  row.className = "options-menu-volume-row";
  const labelEl = document.createElement("span");
  labelEl.textContent = t("opt.bgmVolume");
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "100";
  slider.step = "5";
  slider.value = String(Math.round(getBgmVolume() * 100));
  const valueLabel = document.createElement("span");
  valueLabel.className = "options-menu-volume-value";
  valueLabel.textContent = `${slider.value}%`;
  slider.addEventListener("input", () => {
    setBgmVolume(Number(slider.value) / 100);
    valueLabel.textContent = `${slider.value}%`;
  });
  slider.addEventListener("change", () => {
    // ハマりどころ（online.jsのコメント参照）: so7_user_profilesにまだ
    // sound_volume_bgm列が存在しない環境でSELECT文に含めるとアカウント設定の復元が
    // 丸ごと壊れるため、保存(saveMyPreference、独立した更新なので失敗しても他の設定に
    // 影響しない)はしても、読み込み側への追加はsupabase_setup_so7.sql実行後に行う。
    saveMyPreference({ sound_volume_bgm: Number(slider.value) });
  });
  row.appendChild(labelEl);
  row.appendChild(slider);
  row.appendChild(valueLabel);
  return row;
}

// ユーザー要望「駒スキンやプレイマット等のアカウントに紐づく設定を初期化する
// ボタンを設置したい。基本設定の中がいいかな？」への対応。ネイティブのconfirm()は
// このアプリの他のどのモーダル/確認とも見た目が揃わないため使わず、代わりに
// 「1回目のクリックで『本当にリセットしますか？』に文言が変わり、5秒以内にもう一度
// 押すと実行される（それを過ぎると自動的に元の文言へ戻る）」という2段階クリックの
// 確認にした。実行後は各モジュール（駒スキン・プレイマット・カード裏面・背景・
// 名前・アバター）のローカル状態を1つずつ書き換えるより、ページを再読み込みして
// loadMyPreferences()に正しい既定値を読み直させる方が確実なため、成功時は
// window.location.reload()する。
function buildResetAppearanceRow() {
  const row = document.createElement("div");
  row.className = "options-menu-reset-row";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "options-menu-reset-btn";
  btn.textContent = t("opt.resetAccount");

  const hint = document.createElement("div");
  hint.className = "options-menu-reset-hint";
  hint.textContent = t("opt.resetAccountDesc");

  let armed = false;
  let armTimeoutId = null;
  function disarm() {
    armed = false;
    clearTimeout(armTimeoutId);
    btn.textContent = t("opt.resetAccount");
    btn.classList.remove("is-armed");
  }

  btn.addEventListener("click", async () => {
    if (!armed) {
      armed = true;
      btn.textContent = t("opt.resetAccountConfirm");
      btn.classList.add("is-armed");
      armTimeoutId = setTimeout(disarm, 5000);
      return;
    }
    disarm();
    btn.disabled = true;
    btn.textContent = t("opt.resetAccountBusy");
    try {
      await resetMyAppearanceSettings();
      markCleanExit(); // 意図的なリロード＝ブラックボックスに「不審な落下」と誤検知させない。
      window.location.reload();
    } catch (err) {
      console.error("resetMyAppearanceSettings failed", err);
      btn.disabled = false;
      btn.textContent = t("opt.resetAccountFailed");
      setTimeout(() => {
        btn.textContent = t("opt.resetAccount");
      }, 3000);
    }
  });

  row.appendChild(btn);
  row.appendChild(hint);
  return row;
}

// ユーザー要望「『カード拡大プレビューのサイズ』をいじったら実際にわかりやすいように
// プレビューを表示させてください」への対応。以前はスライダーの数値だけが変わり、
// 実際の見た目は盤面のカードにカーソルを乗せ直さないと確認できなかった。ここでは
// main.js側の本物のホバープレビュー（#card-preview）とは別に、画面中央に固定表示する
// 専用のデモ用要素を用意し、同じ--card-preview-sizeを共有することで見た目を完全に
// 一致させつつ、main.jsに触れず（循環import回避）このファイル単体で完結させる。
// スライダーを操作している間だけ表示し、操作が止まって少し経つと自動で消える
// （admin.jsのランクリングプレビューと同じ「操作が続く限り延長される一時表示」方式）。
let cardPreviewDemoEl = null;
let cardPreviewDemoHideTimer = null;
function showCardPreviewSizeDemo() {
  if (!cardPreviewDemoEl) {
    cardPreviewDemoEl = document.createElement("div");
    cardPreviewDemoEl.id = "options-menu-card-preview-demo";
    cardPreviewDemoEl.style.backgroundImage = 'url("assets/cards/back-normal.webp")';
    document.body.appendChild(cardPreviewDemoEl);
  }
  cardPreviewDemoEl.style.display = "block";
  clearTimeout(cardPreviewDemoHideTimer);
  cardPreviewDemoHideTimer = setTimeout(() => {
    cardPreviewDemoEl.style.display = "none";
  }, 1500);
}

// 【#438・続き640】「右上に出るカード」のデモ。上のデモ（画面中央）と**別の要素**にした
// 理由が2つある:
//  ・🔴 中央のデモは `body.is-phone-device` のまとめ上書きで**拡大が掛かっている**
//    （style.css の #options-menu-card-preview-demo を含む一覧）。右上に出る本物の
//    カードにはその拡大が掛からないので、同じ要素を使い回すとスマホで**実際より大きく
//    見えて**しまう。
//  ・右上という**場所そのもの**が答えの一部（#438 の質問は「どっちのカード？」だった）。
//    本物と同じ top/right の変数を使って同じ場所に出せば、見ただけで分かる。
let cardArrivalDemoEl = null;
let cardArrivalDemoHideTimer = null;
function showCardArrivalSizeDemo() {
  if (!cardArrivalDemoEl) {
    cardArrivalDemoEl = document.createElement("div");
    cardArrivalDemoEl.id = "options-menu-card-arrival-demo";
    cardArrivalDemoEl.style.backgroundImage = 'url("assets/cards/back-normal.webp")';
    document.body.appendChild(cardArrivalDemoEl);
  }
  cardArrivalDemoEl.style.display = "block";
  clearTimeout(cardArrivalDemoHideTimer);
  cardArrivalDemoHideTimer = setTimeout(() => {
    cardArrivalDemoEl.style.display = "none";
  }, 1500);
}

// 【続き640】カードの大きさを決めるつまみは2つ（長押しの拡大／右上に出るカード）あり、
// 作りは同じなので1つの組み立てにまとめた。**片方だけ直して食い違う**のを防ぐため
// （この日の作業は、まさにその食い違いを3件直している）。
// apply は card-preview-size.js の setter（CSS変数の反映＋端末への保存＋admin:change の
// 発火をまとめて行う。初回設定モーダルと同じ経路なので、どちらで変えても好みが保たれる）。
function buildCardSizeRow({ label, varName, min, max, def, apply, showDemo }) {
  const row = document.createElement("div");
  row.className = "options-menu-volume-row";
  const labelEl = document.createElement("span");
  labelEl.textContent = label;
  // 今の値はCSS変数から読む（管理者モードで動かした値もそのまま拾える）。
  const current = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(varName));
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = String(min);
  slider.max = String(max);
  slider.step = "0.5";
  const valueLabel = document.createElement("span");
  valueLabel.className = "options-menu-volume-value";
  const show = (v) => {
    slider.value = String(v);
    valueLabel.textContent = `${v}rem`;
  };
  show(Number.isFinite(current) ? current : def);
  slider.addEventListener("input", () => {
    show(apply(Number(slider.value)));
    showDemo();
  });
  row.appendChild(labelEl);
  row.appendChild(slider);
  row.appendChild(valueLabel);
  row.appendChild(
    buildRowResetButton(() => {
      show(apply(def));
      showDemo();
    })
  );
  return row;
}

function buildCardPreviewSizeRow() {
  return buildCardSizeRow({
    label: t("opt.cardPreviewSize"),
    varName: "--card-preview-size",
    min: 8,
    max: 52, // 【#358】上限を広げた（card-preview-size.js の MAX と合わせる）
    def: DEFAULT_CARD_PREVIEW_SIZE,
    apply: setCardPreviewSize,
    showDemo: showCardPreviewSizeDemo,
  });
}

// 【#438・続き640・ユーザー要望】到達した時・手札の効果を使った時に画面の右上へ出る
// カードの大きさ。元は管理者モードだけで動かせた（card-preview-size.js のコメント参照）。
function buildCardArrivalSizeRow() {
  return buildCardSizeRow({
    label: t("opt.cardArrivalSize"),
    varName: "--card-arrival-modal-size",
    min: 8,
    max: 40, // 管理者モードのつまみと同じ上限
    def: DEFAULT_CARD_ARRIVAL_SIZE,
    apply: setCardArrivalSize,
    showDemo: showCardArrivalSizeDemo,
  });
}

// カード拡大プレビューを、指の長タップ／マウスホバー位置の右・左どちらに出すかを選ぶ
// セグメント（ユーザー要望2026-08-07: スマホ・PCとも右拡大/左拡大を選べるように。既定は右）。
function buildCardPreviewSideRow() {
  const row = document.createElement("div");
  row.className = "options-menu-volume-row";
  const label = document.createElement("span");
  label.textContent = t("opt.cardPreviewSide");
  row.appendChild(label);
  const group = document.createElement("div");
  group.className = "options-menu-segment";
  const buttons = [];
  const refresh = () => {
    const cur = getCardPreviewSide();
    for (const b of buttons) b.classList.toggle("is-selected", b.dataset.v === cur);
  };
  for (const [v, text] of [
    ["right", t("opt.zoom.right")],
    ["left", t("opt.zoom.left")],
  ]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "options-menu-segment-btn";
    btn.dataset.v = v;
    btn.textContent = text;
    btn.addEventListener("click", () => {
      setCardPreviewSide(v);
      refresh();
    });
    group.appendChild(btn);
    buttons.push(btn);
  }
  row.appendChild(group);
  refresh();
  return row;
}

// CPU戦（1人用）のCPUの速さ（ゆっくり／普通／早い）を選ぶセグメント。ユーザー要望
// 「CPUが速すぎてザ・ギャンブル等のモーダルが読み取れない」。選ぶとその場で反映され、
// 次のCPUの手から効く（cpu-battle-state.js、端末に保存）。
// 【2026-09-29・続き547・ユーザー要望】「アグレッシブモード（仮）」。行動を決めた後に
// カメラが駒や対象へ寄る。**通常の移動は毎ターン必ず起きる**ので、既定の「決め所だけ」では
// 接触などに絞り、「全部」を選んだ人だけ移動にも寄る。既定は「切」（新しい見せ方なので、
// まずは自分で入れてもらう）。
function buildCinematicRow(onClose) {
  const row = document.createElement("div");
  row.className = "options-menu-volume-row";
  const label = document.createElement("span");
  label.textContent = t("opt.cinematic");
  row.appendChild(label);
  const group = document.createElement("div");
  group.className = "options-menu-segment";
  const buttons = [];
  const refresh = () => {
    const cur = getCinematicLevel();
    for (const b of buttons) b.classList.toggle("is-selected", b.dataset.v === cur);
  };
  for (const [v, text] of [
    ["off", t("opt.cinematic.off")],
    ["highlights", t("opt.cinematic.highlights")],
    ["all", t("opt.cinematic.all")],
  ]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "options-menu-segment-btn";
    btn.dataset.v = v;
    btn.textContent = text;
    btn.addEventListener("click", () => {
      setCinematicLevel(v);
      refresh();
    });
    group.appendChild(btn);
    buttons.push(btn);
  }
  row.appendChild(group);
  // 【続き548・ユーザー要望】「試しに見るのに一苦労」。接触の演出だけをその場で再生する。
  // 盤面に駒が2つ以上ある（＝対戦中）時だけ押せる。押すとオプションを閉じてから再生する
  // （このパネルが盤面を覆っているので、閉じないと見えない）。
  const demo = document.createElement("button");
  demo.type = "button";
  demo.className = "options-menu-segment-btn options-menu-demo-btn";
  demo.textContent = t("opt.cinematic.demo");
  // 起動直後でも盤面には駒が置かれている（＝駒の数だけでは「対戦中」と判定できない。
  // 続き548でこれを取り違えて検査が落ちた）。実際に手番が回っていることも条件にする。
  const st = getState();
  const piecesOnBoard = st.tokens.filter((tk) => tk.kind === "piece" && tk.location?.zone === "cell").length;
  if (piecesOnBoard < 2 || !st.turnPlayer) {
    demo.disabled = true;
    demo.title = t("opt.cinematic.demoNeedGame");
  }
  demo.addEventListener("click", () => {
    if (demo.disabled) return;
    onClose?.();
    window.dispatchEvent(new CustomEvent("so7:preview-contact"));
  });
  row.appendChild(demo);
  // 【続き549】最後の1色（#359）の見本。7色目まで遊ばないと見られない場面なので、
  // カメラの寄り方だけをその場で見せる。
  const demoFinal = document.createElement("button");
  demoFinal.type = "button";
  demoFinal.className = "options-menu-segment-btn options-menu-demo-btn";
  demoFinal.textContent = t("opt.cinematic.demoFinalLock");
  if (demo.disabled) {
    demoFinal.disabled = true;
    demoFinal.title = demo.title;
  }
  demoFinal.addEventListener("click", () => {
    if (demoFinal.disabled) return;
    onClose?.();
    window.dispatchEvent(new CustomEvent("so7:preview-final-lock"));
  });
  row.appendChild(demoFinal);
  // 【続き674】ゲート侵攻成功の見本。滅多に起きない場面なので、その場で見られるようにする。
  const demoGate = document.createElement("button");
  demoGate.type = "button";
  demoGate.className = "options-menu-segment-btn options-menu-demo-btn";
  demoGate.textContent = t("opt.cinematic.demoGateBreak");
  if (demo.disabled) {
    demoGate.disabled = true;
    demoGate.title = demo.title;
  }
  demoGate.addEventListener("click", () => {
    if (demoGate.disabled) return;
    onClose?.();
    window.dispatchEvent(new CustomEvent("so7:preview-gate-break"));
  });
  row.appendChild(demoGate);
  refresh();
  return row;
}

function buildCpuSpeedRow() {
  const row = document.createElement("div");
  row.className = "options-menu-volume-row";
  const label = document.createElement("span");
  label.textContent = t("opt.cpuSpeed");
  row.appendChild(label);
  const group = document.createElement("div");
  group.className = "options-menu-segment";
  const buttons = [];
  const refresh = () => {
    const cur = getCpuSpeed();
    for (const b of buttons) b.classList.toggle("is-selected", b.dataset.v === cur);
  };
  for (const [v, text] of [
    ["slow", t("opt.speed.slow")],
    ["normal", t("opt.speed.normal")],
    ["fast", t("opt.speed.fast")],
  ]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "options-menu-segment-btn";
    btn.dataset.v = v;
    btn.textContent = text;
    btn.addEventListener("click", () => {
      setCpuSpeed(v);
      refresh();
    });
    group.appendChild(btn);
    buttons.push(btn);
  }
  row.appendChild(group);
  refresh();
  return row;
}

// CPU戦のCPUの強さ（新人／中級／上級／最強）を選ぶセグメント。ユーザー要望2026-08-07
// 「CPUを賢くしたい。現状の完全ランダムを新人とし段階的に強く、最強だけのぞき見OK」。
// 選ぶとその場で反映され、次のCPUの手から効く（cpu-battle-state.js、端末に保存）。
function buildCpuDifficultyRow() {
  const row = document.createElement("div");
  row.className = "options-menu-volume-row";
  const label = document.createElement("span");
  label.textContent = t("opt.cpuStrength");
  row.appendChild(label);
  const group = document.createElement("div");
  group.className = "options-menu-segment";
  const buttons = [];
  const refresh = () => {
    const cur = getCpuDifficulty();
    for (const b of buttons) b.classList.toggle("is-selected", b.dataset.v === cur);
  };
  for (const [v, key] of [
    ["rookie", "cpu.diff.rookie"],
    ["intermediate", "cpu.diff.intermediate"],
    ["advanced", "cpu.diff.advanced"],
    ["master", "cpu.diff.master"],
  ]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "options-menu-segment-btn";
    btn.dataset.v = v;
    btn.textContent = t(key);
    btn.addEventListener("click", () => {
      setCpuDifficulty(v);
      refresh();
    });
    group.appendChild(btn);
    buttons.push(btn);
  }
  row.appendChild(group);
  refresh();
  return row;
}

// 言語（ja/en）切替。ユーザー要望「英語表示の有効化」。現状の翻訳対象はカードのテキスト
// （タイトル・効果文・フレーバー・カード名）のみ＝メニュー等のUIはまだ日本語のまま。選ぶと
// setLang で保存(localStorage・この端末のみ)し、onLangChange→盤面再描画でカード面が切り替わる。
function buildLanguageRow() {
  const wrap = document.createElement("div");
  // 【#318】基本設定では他の行と同じカードの見た目にする（style.css）。
  wrap.className = "options-menu-basic-row";
  const row = document.createElement("div");
  row.className = "options-menu-volume-row";
  const label = document.createElement("span");
  label.textContent = "言語 / Language";
  row.appendChild(label);
  const group = document.createElement("div");
  group.className = "options-menu-segment";
  const buttons = [];
  const refresh = () => {
    const cur = getLang();
    for (const b of buttons) b.classList.toggle("is-selected", b.dataset.v === cur);
  };
  for (const v of SUPPORTED_LANGS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "options-menu-segment-btn";
    btn.dataset.v = v;
    btn.textContent = LANG_LABEL[v] || v;
    btn.addEventListener("click", () => {
      // 【#390】切り替えは1秒前後かかるので、案内を出しながら行う。
      void setLangWithNotice(v); // localStorage（端末フォールバック）＋ onLangChange→再描画
      // 【#469】アカウントへの保存はここでは行わない。online.js が onLangChange を購読して
      // 1か所で書く（オープニング画面の言語ボタンはここを通らず、保存されていなかった
      // ＝報告「ゲーム中に日本語に切り替えたのに、次始めるときまた英語からになっちゃう」）。
      refresh();
    });
    group.appendChild(btn);
    buttons.push(btn);
  }
  row.appendChild(group);
  wrap.appendChild(row);
  refresh();
  return wrap;
}

// ユーザー要望「戦績管理システムにすでに登録済みで、でもデジタル版を初めてやる人の
// ために、戦績管理システムのプレイヤー登録をアカウントに紐づける設定を設けたい。
// オプションの基本設定内に配置する」。実際のモーダル（一覧・検索・申請）は
// stats-player-link.jsが持つ。
// ユーザー要望「戦績管理システムのプレイヤーと連携について、Googleアカウントでログイン
// してないと連携できない仕様にしましょう。ゲストやマジックリンクでログインしている
// ときは『Googleアカウントでログインしていないと連携できない』旨を表示し、かつ
// 『Googleアカウントでログインしなおす』的なボタンもそこに置きましょう」（続き63）。
// 連携申請（requestStatsPlayerLink）自体はuser_idさえ紐づいていれば技術的には
// どのログイン方式でも実行できてしまうが、ゲスト（匿名）やマジックリンクのメール
// アドレスはブラウザ/端末を変えると再現できず「本人確認」の意味が薄いため、
// 最も本人性の高いGoogleログインだけに限定する。
// ユーザー要望（続き64）「基本設定内のUIを整理したい。戦績システム連携は一番上に
// 強調してください。連携済みであったり、戦績システムでプレイヤー承認されていれば
// グレー表示で」。専用のカード風の見た目（options-menu-stats-link-card）にし、
// パネルの一番上（「基本設定」タイトルのすぐ下）に単独で置く——折りたたみセクションに
// 入れると畳まれて目立たなくなるため、他の設定グループとは別枠にした。
function buildStatsPlayerLinkRow() {
  const row = document.createElement("div");
  row.className = "options-menu-stats-link-card";

  const labelEl = document.createElement("div");
  labelEl.className = "options-menu-stats-link-title";
  labelEl.textContent = t("opt.statsLink");
  row.appendChild(labelEl);

  const actionArea = document.createElement("div");
  actionArea.style.cssText = "display: flex; align-items: center; gap: 0.4rem; margin-top: 0.3rem;";
  row.appendChild(actionArea);

  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = t("opt.statsLinkSelect");
  btn.className = "options-menu-item";
  btn.style.cssText = "width: auto; flex: none; padding: 0.3rem 0.8rem;";
  btn.disabled = true;
  btn.addEventListener("click", openStatsPlayerLinkModal);
  actionArea.appendChild(btn);

  function showLinkedState() {
    row.classList.add("is-linked");
    actionArea.innerHTML = "";
    const done = document.createElement("div");
    done.textContent = t("opt.statsLinkDone");
    // 薄い黄緑だと（既定の）ライトテーマで視認性が悪かったので、濃い緑＋太字に（ユーザー報告）。
    done.classList.add("options-menu-inline-note"); // 【続き1134】大きさは CSS 側で決める
    done.style.cssText = "color: #15803d; font-weight: 700;";
    done.style.setProperty("--note-size", "0.85rem"); // ⚠ もとの大きさはそのまま（PCの見た目は変わらない）
    actionArea.appendChild(done);
  }

  function showGoogleRequiredState() {
    actionArea.innerHTML = "";
    const note = document.createElement("div");
    note.textContent = t("opt.statsLinkGoogleOnly");
    note.classList.add("options-menu-inline-note"); // 【続き1134】大きさは CSS 側で決める
    note.style.cssText = "color: #fca5a5; line-height: 1.4;";
    note.style.setProperty("--note-size", "0.7rem"); // ⚠ もとの大きさはそのまま（PCの見た目は変わらない）
    const reloginBtn = document.createElement("button");
    reloginBtn.type = "button";
    reloginBtn.textContent = t("opt.statsLinkReloginGoogle");
    reloginBtn.className = "options-menu-item";
    reloginBtn.style.cssText = "width: auto; flex: none; padding: 0.3rem 0.8rem; margin-top: 0.3rem;";
    reloginBtn.addEventListener("click", () => {
      signInWithGoogle().catch((err) => console.error("signInWithGoogle failed", err));
    });
    const stack = document.createElement("div");
    stack.appendChild(note);
    stack.appendChild(reloginBtn);
    actionArea.appendChild(stack);
  }

  (async () => {
    let user = null;
    try {
      user = await getCurrentUser();
    } catch (err) {
      console.error("getCurrentUser (stats player link gate) failed", err);
    }
    // ユーザー報告「Googleでログインしているのに『ログインしていない』と出る」。原因は
    // app_metadata.provider だけを見ていたこと——Supabaseでは、アカウントの主プロバイダが
    // email/マジックリンクでGoogleを後から連携した場合など、Google認証済みでも
    // app_metadata.provider が "google" 以外になり得る。Googleのアイデンティティ自体が
    // 紐づいているかを、providers配列・identities配列も含めて総合的に判定する。
    const appMeta = user?.app_metadata ?? {};
    const providerList = Array.isArray(appMeta.providers) ? appMeta.providers : [];
    const identities = Array.isArray(user?.identities) ? user.identities : [];
    const isGoogleLinked =
      appMeta.provider === "google" ||
      providerList.includes("google") ||
      identities.some((identity) => identity?.provider === "google");
    if (!isGoogleLinked) {
      showGoogleRequiredState();
      return;
    }
    // 既に戦績システム側で連携（承認）済みなら、選ぶことがもう無いのでグレー表示にする
    // （ユーザー要望「連携済みであったり、戦績システムでプレイヤー承認されていれば
    // グレー表示で」）。fetchStatsProfileのlinkedは承認が完了した状態を指す。
    try {
      const profile = await fetchStatsProfile(user.id);
      if (profile?.linked) {
        showLinkedState();
        return;
      }
    } catch (err) {
      console.error("fetchStatsProfile (stats player link gate) failed", err);
    }
    btn.disabled = false;
  })();

  return row;
}

// 「モーダル表示時間」グループの3スライダー共通部品。admin.jsの対応するスライダーと同じ
// CSS変数を直接setPropertyで共有するため、基本設定側から変更しても管理者モードの表示に
// 反映される。範囲・デフォルトもadmin.js側と揃えてある（1〜15秒、step 0.5）。
function buildDurationRow(label, cssVar, defaultValue, onSave) {
  const row = document.createElement("div");
  row.className = "options-menu-volume-row";
  const labelEl = document.createElement("span");
  labelEl.textContent = label;
  const current = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(cssVar));
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "1";
  slider.max = "15";
  slider.step = "0.5";
  slider.value = String(Number.isFinite(current) ? current : defaultValue);
  const valueLabel = document.createElement("span");
  valueLabel.className = "options-menu-volume-value";
  valueLabel.textContent = t("opt.seconds", { n: slider.value });
  slider.addEventListener("input", () => {
    const value = Number(slider.value);
    document.documentElement.style.setProperty(cssVar, String(value));
    valueLabel.textContent = t("opt.seconds", { n: slider.value });
    window.dispatchEvent(new CustomEvent("admin:change"));
    onSave(value);
  });
  row.appendChild(labelEl);
  row.appendChild(slider);
  row.appendChild(valueLabel);
  return row;
}

// 「手札シャッフル」「盤面拡大」「1枚ドロー」（プレイヤー用ボタン）にキーボードショートカットを
// 割り当てる行。ボタンをクリックすると次に押したキーをそのまま割り当てる「記録待ち」状態になる
// （player-buttons.jsのgetShortcut/setShortcutで実体を保持）。プレイヤー用ボタンを右クリックした
// 時にも、このパネルを開いてこの行までスクロールする（initOptionsMenu内でregisterする）。
// 現在の全ショートカット割り当て（SHORTCUT_TARGETS分）をso7_user_profilesへ保存する。
function persistShortcuts() {
  const shortcuts = {};
  for (const { id } of SHORTCUT_TARGETS) {
    const key = getShortcut(id);
    if (key) shortcuts[id] = key;
  }
  saveMyPreference({ shortcuts });
}

function buildShortcutRow(buttonId, label) {
  const row = document.createElement("div");
  row.className = "options-menu-shortcut-row";
  row.dataset.shortcutFor = buttonId;

  const labelEl = document.createElement("span");
  labelEl.textContent = label;

  const keyBtn = document.createElement("button");
  keyBtn.className = "options-menu-shortcut-key";
  function refresh() {
    const key = getShortcut(buttonId);
    keyBtn.textContent = key ? key.toUpperCase() : t("opt.shortcutUnset");
  }
  refresh();
  keyBtn.addEventListener("click", () => {
    keyBtn.textContent = t("opt.pressKey");
    function onKey(e) {
      e.preventDefault();
      e.stopPropagation();
      window.removeEventListener("keydown", onKey, true);
      if (e.key !== "Escape") setShortcut(buttonId, e.key.toLowerCase());
      refresh();
      persistShortcuts();
    }
    window.addEventListener("keydown", onKey, true);
  });

  const clearBtn = document.createElement("button");
  clearBtn.className = "options-menu-shortcut-clear";
  clearBtn.textContent = "×";
  clearBtn.title = t("opt.shortcutClearTip");
  clearBtn.addEventListener("click", () => {
    setShortcut(buttonId, null);
    refresh();
    persistShortcuts();
  });

  row.appendChild(labelEl);
  row.appendChild(keyBtn);
  row.appendChild(clearBtn);
  return { row, refresh };
}

// 「おすすめ」ボタンでまとめて割り当てるショートカットキー（手札シャッフル=S、盤面拡大=Z、
// 1枚ドロー=D）。ターン終了はキー操作だと誤操作の影響が大きい（ターンを間違えて進めてしまう）
// ため、おすすめでは割り当てず未設定のままにする。
const RECOMMENDED_SHORTCUTS = {
  "hand-shuffle-button": "s",
  "board-zoom-button": "z",
  "draw-button": "d",
  "end-turn-button": null,
};

export function initOptionsMenu() {
  const panel = document.createElement("div");
  panel.id = "options-menu-panel";
  panel.style.display = "none";

  // ユーザー報告「マイページを開いた状態でオプションを出すと、他の場所をクリックしても
  // オプションが閉じない」。オプションは透明backdrop(z-index 890)のクリックで閉じる方式だが、
  // マイページ等のより手前のモーダル（backdrop z-index 2300）が開いていると、外側クリックが
  // そちらに奪われてオプションのbackdropに届かず、1クリックでは閉じない。backdropの重なりに
  // 依存しないよう、オプションが開いている間はドキュメント全体のpointerdown（キャプチャ相）で
  // 「オプションのパネル外かつオプションボタン外」のクリックを検知して閉じる。パネル内や
  // オプションボタン自身、およびオプションから開く子パネル（管理者/山札一覧）内のクリックは
  // 閉じない（それらを触っている最中に裏でオプションが消えないように）。
  // 🔴🔴【続き1138・ユーザー報告2件】「確認の窓で『やめる』を押すとホームまで戻る」
  //   「タイトルでカード一覧を見ようとするとホームに戻される」。
  //   **原因は、ここが「名前を並べた3つ」しか例外にしていなかったこと**（名簿方式）。
  //   設定の上に出た窓（確認・カード一覧の中の窓・ヘルプ…）は全部「外」と見なされ、
  //   その窓を押した瞬間に設定が閉じていた。名前を足す直し方では、**次に窓が増えた時に
  //   また同じことが起きる**（今日の文字の大きさと同じ罠）。
  //   ⇒ **「設定より手前に出ているものの上なら閉じない」**という形にした。
  //   ⚠ 上端のアイコン列（#option-area）だけは別扱い——あれは「別の画面へ行く」ための
  //     並びなので、今までどおり閉じる（設定が開いている間だけ z が高くしてあるので、
  //     下の数え方だと「手前」に見えてしまう）。
  function 手前に出ているか(t) {
    if (!(t instanceof Element)) return false;
    const 自分 = parseInt(getComputedStyle(panel).zIndex, 10) || 0;
    for (let el = t; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      const z = parseInt(getComputedStyle(el).zIndex, 10);
      if (Number.isFinite(z) && z > 自分) return true;
    }
    return false;
  }
  function onDocPointerDown(e) {
    const t = e.target;
    if (panel.contains(t)) return;
    if (document.getElementById("options-menu-button")?.contains(t)) return;
    if (t.closest?.("#option-area")) { close(); return; } // 別の画面へ行く＝今までどおり閉じる
    if (手前に出ているか(t)) return;
    if (t.closest?.("#admin-panel, #deck-viewer-panel, #profile-layout-export")) return;
    close();
  }
  function close() {
    panel.style.display = "none";
    backdrop.style.display = "none";
    detailMode = false; // 次に開いた時は必ず基本設定から
    // ユーザー報告2026-08-28「ホーム画面からオプションを開くと上の黒帯が消えちゃってます」。
    // #options-menu-panel は inset:0 の全画面ページで、#option-area（上端のアイコン列＋装飾帯）
    // より前面にあったため、開いている間だけ帯が隠れていた。開閉に合わせてbodyクラスを付け外し、
    // CSS側でアイコン列を最前面へ出す（style.css の body.options-menu-open 参照）。
    document.body.classList.remove("options-menu-open");
    document.removeEventListener("pointerdown", onDocPointerDown, true);
  }
  // 言語セレクタはこのパネル内にあるので、切り替えたらパネル自身も新しい言語で作り直す
  // （開いている時だけ。閉じていれば次に開いた時 renderContent が新言語で組む）。
  onLangChange(() => {
    if (panel.style.display !== "none") renderContent();
  });
  function open() {
    document.addEventListener("pointerdown", onDocPointerDown, true);
    // 開くたびに中身を作り直す。パネルは起動時に1回だけ組み立てる方式だと、その時点では
    // まだアカウントの設定（online.jsのloadMyPreferences、ログイン直後に非同期で読み込む）が
    // 間に合っておらず、チェックボックス・スライダー・ショートカットキーの表示が起動直後の
    // デフォルト値のまま固定されてしまう（実際の設定値=各モジュールの内部状態は正しく
    // 復元されているが、パネルの見た目だけがそれを反映しないため「設定が記憶されていない」
    // ように見えるバグがあった）。開くたびに最新の値で作り直せば、ログイン直後の読み込みが
    // 完了していればその値が、まだなら暫定のデフォルトが、常に正しく表示される。
    renderContent();
    // 🔴🔴【続き1135・ユーザー報告「右側の窓のスクロールが効かず、下が見えない」】
    //   ここが **"block" と直接書かれていた**ので、CSS の `display: flex` が**一度も効いて
    //   いなかった**（コードに直接書いた指定は、どの CSS よりも強い）。
    //   ⇒ 続き1133 で作った「上は動かず、中の列だけが動く」2段の形が**丸ごと無効**で、
    //     続き1134 で足した overflow:hidden だけが効いていたため、**あふれた分が
    //     切り落とされて二度と見られない**状態になっていた（＝報告そのもの）。
    //   ⚠ 他の所が `panel.style.display !== "none"` で開いているかを見ているので、
    //     空文字にはせず、**いまの見た目に合う値を入れる**。
    panel.style.display = document.body.classList.contains("ui-v2") ? "flex" : "block";
    backdrop.style.display = "block";
    document.body.classList.add("options-menu-open"); // 上端の装飾帯を前面に保つ（closeのコメント参照）
  }

  // 🔴【続き963】ユーザー判断「添付のこれらは管理者にのみ表示でいいかも！
  //   管理者パネルに移行する？もしくは詳細設定に管理者タブを追加でもいいよ！」
  //   ⇒ **詳細設定に「🔐 管理者用」タブを足す**方を採った。管理者パネル(admin.js)は
  //     位置合わせのつまみを手で詰めた格子で、節を増やすとレイアウトを作り直すことに
  //     なる（続き816・873 の教訓）。しかもここの設定は options-menu.js に配線済みなので、
  //     あちらへ移すと配線を全部引き直すことになる。**新しい <details> を1つ足すだけ**で、
  //     左の列のタブは applyOptionsRailV2 が自動で作る。
  //   ⚠ 行は**今までどおり作ってから寄せる**（作る所の形を変えない）。管理者でなければ
  //     作った行はどこにも付けずに捨てる＝元の場所からは消える。
  let 管理者だけの行 = [];
  function 管理者へ寄せる(行) {
    if (行 && isAdminUser()) 管理者だけの行.push(行);
  }

  let shortcutSectionEl = null;
  // 基本設定ビュー(false)／詳細設定ビュー(true)。閉じると必ず基本設定へ戻す（close参照）。
  let detailMode = false;

  function renderContent() {
    panel.innerHTML = "";
    管理者だけの行 = []; // 【続き963】描き直すたびに空にする（前の回の行が残ると二重に出る）
    // 【#318】基本設定の1画面目だけ、並んでいるものの見た目を揃える（style.css の
    // is-basic-view 参照）。詳細設定ビューは項目が多く性質も違うので今までどおり。
    panel.classList.toggle("is-basic-view", !detailMode);

    // 全画面表示（ユーザー要望）にしたので、他の全画面ページ同様に左上へ「← 戻る」を置く。
    // ユーザー要望2026-08-28「よく使う設定より下の設定は詳細設定というボタンを作り格納する
    // のはどうかな？」。パネルを2ビュー（基本設定／詳細設定）に分け、detailMode で切り替える。
    // 折りたたみの中に折りたたみを作らない方針（続き299）を守りつつ、開いた直後に見えるものを
    // さらに減らすための構成。詳細設定ビューの「戻る」は基本設定ビューへ戻る。
    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.id = "options-menu-back";
    backBtn.textContent = isUiV2() || !detailMode ? t("common.back") : t("opt.backToBasic");
    backBtn.addEventListener("click", () => {
      if (detailMode) {
        detailMode = false;
        renderContent();
        panel.scrollTop = 0;
        return;
      }
      close();
    });
    panel.appendChild(backBtn);

    panel.appendChild(buildSectionTitle(detailMode ? t("opt.detailSettings") : t("opt.basicSettings")));

    // ユーザー要望2026-08-28「基本設定内のUIを整備したい。現在ライトユーザーには優しくない」
    // への対応（続き299）。方針は2つ。
    //  A: よく使う設定（音量・カードの大きさ・全画面・使う前に確認）は折りたたまずベタ置きにし、
    //     開いた直後に「まず触るもの」がそのまま操作できるようにした。
    //  B: 残りは「機能の種類」（表示・演出／自動処理・タイマー）ではなく「困りごと」で分けた
    //     （動きが重い／画面の見え方／…）。困っている人が症状の言葉から辿り着けるようにするため。
    // あわせて、入れ子の折りたたみ（旧「ロックエリア関連」「モーダル表示時間」「アニメーションを
    // 減らす」）は、開いた中にさらに閉じた箱がある＝存在に気づけないため全廃し、小見出し
    // （buildSubLabel）に置き換えた。機能自体は1つも減らしていない（置き場所と呼び方の変更のみ）。
    if (!detailMode) panel.appendChild(buildLanguageRow());
    // ユーザー要望2026-08-28「戦績システムとの連携済み表示は基本設定ではなく、マイページに
    // 小さくさらっとあった方が良い」。ここからは撤去し、マイページ（my-page.js）へ移した。
    // buildStatsPlayerLinkRow自体は、将来また基本設定に出したくなった時のため残してある。

    // 【2026-09-06・ユーザー要望】基本設定の1画面目を「7つのボタン」に絞る（セブンの7に合わせる）。
    // 以前はここに 言語／音量2本／カード拡大サイズ／確認2つ／振動 がベタ置きで並んでおり、
    // 合計12行・スマホでは1行が実画面12px しかなくて押しづらかった（前回の実測）。
    // 中身は減らさず、性質でまとめて畳む——①言語 ②音量 ③案内表示 ④詳細設定 ⑤山札一覧
    // ⑥（対局中は降参・未実装） ⑦タイトルに戻る。カード拡大サイズは詳細設定の
    // 「画面の見え方」へ移した（見た目の微調整であり、毎回触る設定ではないため）。
    if (!detailMode) {
      // ② 音量（効果音・BGM）
      panel.appendChild(
        buildCollapsibleSection(
          t("opt.sec.group.volume"),
          (content) => {
            const volumeRow = buildVolumeRow();
            const volumeSlider = volumeRow.querySelector("input[type=range]");
            volumeSlider.addEventListener("change", () => {
              saveMyPreference({ sound_volume: Number(volumeSlider.value) / 100 });
            });
            content.appendChild(volumeRow);
            content.appendChild(buildBgmVolumeRow());
          },
          {
            icon: "sound",
            // 【続き608】**既定値は sound.js の定数から読む。** 以前はここに 0.8 / 0.5 と
            // 書いてあり、既定（0.3→0.15）と食い違って**リセットすると既定より大きくなって**いた。
            // ⚠ sound_volume は 0〜1 だが sound_volume_bgm は 0〜100（online.js の読み込みが
            // `/ 100` している）。単位が違うので、そのまま同じ値を入れない。
            onReset: () => {
              setSoundVolume(DEFAULT_SOUND_VOLUME);
              setBgmVolume(DEFAULT_BGM_VOLUME);
              saveMyPreference({ sound_volume: DEFAULT_SOUND_VOLUME, sound_volume_bgm: Math.round(DEFAULT_BGM_VOLUME * 100) });
              renderContent();
            },
          }
        )
      );
      // ③ 案内表示（うっかり操作を防ぐ確認モーダルと、その仲間）
      panel.appendChild(
        buildCollapsibleSection(
          t("opt.sec.group.guides"),
          (content) => {
            // 【続き1247】ホームを開いている時だけ（案内はホームの上で行う）
            if (document.getElementById("home-screen")) {
              content.appendChild(buildMenuItem(t("opt.btn.homeGuide"), async () => {
                close();
                const m = await import("./home-guide.js");
                if (await m.playHomeGuide()) document.querySelector('#home-screen [data-tile="tutorial"]')?.click();
              }));
            }
            // ユーザー要望「ロック前・手札使用前の確認モーダルを全デバイスで出す。モーダルの
            // 『今後表示しない』でオフにでき、ここから再度オンに戻せるように」。
            content.appendChild(
              buildCheckboxRow(t("opt.chk.actionConfirm"), isActionConfirmEnabled(), (checked) => {
                setActionConfirmEnabled(checked);
                saveMyPreference({ action_confirm_enabled: checked });
              })
            );
            // ユーザー要望2026-09-01「マス選択の確認モーダル」。上の確認とは別設定
            // （マス選択は頻度が段違いに高いので、こちらだけ切りたいのが自然なため）。
            content.appendChild(
              buildCheckboxRow(t("opt.chk.cellConfirm"), isCellConfirmEnabled(), (checked) => {
                // 🔴【#651・続き741】**切る時だけ**警告を出す（ユーザー要望）。
                //   #651 の報告は「カードを確認したら、そのカードがもらえた」——この確認を
                //   切ると**押した瞬間に確定**するので、その事故が起きる。入れる時は無警告。
                if (checked) {
                  setCellConfirmEnabled(true, "options");
                  return;
                }
                // ⚠ いったんオンに戻してから聞く（聞いている間だけ切れている状態を作らない）。
                setCellConfirmEnabled(true, "options");
                renderContent();
                showConfirmModal(t("cellConfirm.offWarn"), {
                  見出し: t("cellConfirm.offWarnTitle"),
                  はい: t("cellConfirm.offWarnYes"),
                }).then((ok) => {
                  if (ok) setCellConfirmEnabled(false, "options");
                  renderContent();
                });
              })
            );
            // 【続き1068】CPU戦を始める時に「ランク戦の相手も探しておきますか？」と聞く。
            //   既定は出す（チェック入り）。モーダルの中の「次回から表示しない」と同じ設定。
            content.appendChild(
              buildCheckboxRow(t("opt.chk.cpuRankedPrompt"), !isCpuRankedPromptOff(), (checked) => {
                setCpuRankedPromptOff(!checked);
              })
            );
            // 【続き1240】対戦中の、相手（エイドス）の一言
            content.appendChild(
              buildCheckboxRow(t("opt.chk.rivalWords"), isRivalWordsOn(), (checked) => {
                setRivalWordsOn(checked);
              })
            );
            content.appendChild(
              buildCheckboxRow(t("opt.chk.rivalVoice"), isRivalVoiceOn(), (checked) => {
                setRivalVoiceOn(checked);
              })
            );
            // 【#489】追色コストの候補が1枚しか無い時に、選ばせずに払う。既定は切。
            content.appendChild(
              buildCheckboxRow(t("opt.chk.autoPaySingleCost"), isAutoPaySingleExtraColorEnabled(), (checked) => {
                setAutoPaySingleExtraColorEnabled(checked);
              })
            );
            // ユーザー要望2026-09-03「スマホであれば振動を与えることできる？」。**対応している
            // 端末でだけ**出す（iPhone/iPadのSafariにはVibration APIが無いため）。
            if (supportsVibration()) {
              content.appendChild(
                buildCheckboxRow(t("opt.chk.vibration"), isVibrationEnabled(), (checked) => {
                  setVibrationEnabled(checked);
                })
              );
            }
          },
          {
            icon: "speech",
            onReset: () => {
              setActionConfirmEnabled(true);
              setCellConfirmEnabled(true, "options-reset");
              setCpuRankedPromptOff(false); // 【続き1068】既定は出す
              setAutoPaySingleExtraColorEnabled(false); // #489: 既定は切
              saveMyPreference({ action_confirm_enabled: true });
              renderContent();
            },
          }
        )
      );
      // 🚨【続き964】動かなくなった時（緊急）。ユーザー要望「緊急ターン終了の隣に、緊急
      //   フェイズ終了も足す？」「これらはわかりやすい場所にあったほうがいいかも」。
      //   🔴 **対局中で、かつ自動処理がONの時だけ**出す（shouldShowEmergencyControls）。
      //     自動処理OFFではフェイズの仕組みそのものが動いておらず、ふだんの「ターン終了」
      //     ボタンが画面に在るので逃げ道は要らない。
      //   ⚠ 2026-09-06 の決まり「基本設定の1画面目は7つ」をこの時だけ8つにする——
      //     対局中にしか出ず、折りたたんであるので1行しか増えない。**止まって困っている人が
      //     2タップで辿り着ける**ことの方が大事（それまでは詳細設定の奥で3〜4タップ）。
      if (shouldShowEmergencyControls()) {
        const 緊急の見出し = emergencyPhaseLabel();
        panel.appendChild(
          buildCollapsibleSection(
            緊急の見出し ? t("emg.secWithPhase", { p: 緊急の見出し }) : t("emg.sec"),
            (content) => {
              content.appendChild(buildEmergencyControls());
            },
            { icon: "alert" }
          )
        );
      }
    }
    // 「山札一覧」だけは対局中によく開くため基本設定ビューに残す。
    if (!detailMode) {
      const detailBtn = document.createElement("button");
      detailBtn.type = "button";
      detailBtn.className = "options-menu-detail-entry";
      const detailTitle = document.createElement("span");
      detailTitle.className = "options-menu-detail-entry-title";
      // 【#318】右端に共通の矢印（›）を出すようにしたので、文字の ▸ は重複するため外した。
      detailTitle.textContent = t("opt.detailSettings");
      const detailHint = document.createElement("span");
      detailHint.className = "options-menu-detail-entry-hint";
      detailHint.textContent = t("opt.detailSettingsHint");
      detailBtn.appendChild(detailTitle);
      detailBtn.appendChild(detailHint);
      detailBtn.addEventListener("click", () => {
        detailMode = true;
        renderContent();
        panel.scrollTop = 0;
      });
      panel.appendChild(detailBtn);

      const basicDivider = document.createElement("div");
      basicDivider.className = "options-menu-divider";
      panel.appendChild(basicDivider);

      panel.appendChild(
        buildMenuItem(deckViewerTitle(), () => {
          // 🔴🔴【続き1138・ユーザー報告「カード一覧を見ようとするとホームに戻される」】
          //   ここは **close() してから開いていた**ので、一覧を閉じると設定ではなく
          //   ホームに出てしまっていた。一覧は設定より手前に出る読み物なので、
          //   **設定は開いたままにして、閉じたら設定へ戻る**形にする。
          //   ⚠ 管理者モード・カード開発モードは**今までどおり閉じる**——あちらは
          //     盤面を見ながら触る道具で、全画面の設定が被ると使い物にならないため。
          openDeckViewer();
        })
      );
      // ⑥ 降参（続き456）。**オンラインの2人戦を戦っている最中だけ**出す
      //（CPU戦はいつでもタイトルへ戻れるので不要、3・4人戦は仕様未定＝canResignNow が false）。
      // 押した時にもう一度 canResignNow() を見るのは、メニューを開いたまま対局が終わることが
      // あるため（待ちを挟んだら確かめ直す＝続き437の形）。
      if (canResignNow()) {
        const resignBtn = buildMenuItem(t("resign.menu"), () => {
          close();
          void requestResign();
        });
        resignBtn.classList.add("options-menu-item-danger");
        panel.appendChild(resignBtn);
      }
      // 対局中の状態（盤面・オンライン接続等）を個別に片付けるより、ページを丸ごと
      // 再読み込みする方が確実で安全（Googleログイン後の遷移等、既存の「戻ってくると
      // 最初からになる」フローと同じ挙動）。オンライン対戦中でも部屋の座席自体は
      // サーバー側に残るため、「進行中の対局を再開」から戻ってこられる。
      panel.appendChild(
        buildMenuItem(t("opt.backToTitle"), () => {
          markCleanExit(); // 意図的なリロード＝ブラックボックスに「不審な落下」と誤検知させない。
          window.location.reload();
        })
      );
      // 🔴【続き1139・ユーザー判断「基本設定画面ですが、タイルではなくタイルにする前のやつのが
      //   見やすかったかも」】⇒ **基本設定は札にしない**（続き1138 で一度札にしたが戻した）。
      //   ここは項目が6つしかなく、開いた直後にそのまま触れるのが取り柄の画面なので、
      //   札にすると「押す → 開く」が1回ぶん増えるだけだった。
      //   ⚠ 詳細設定の札（applyOptionsTilesV3）はそのまま。入らない分は続き1137 のページ送り。
      // 🔴🔴【続き1144・ユーザー判断】「**今画面下部にページ移動ボタンが出るけど、
      //   これをやるくらいならスクロールのがマシ**」⇒ **基本設定のページ送りをやめた**。
      //   送っていただいた絵のとおり、ページ送りは**1つの並びを見出しの途中で切る**ので
      //   かえって読みにくかった（詳細設定は群ごとに切れるので札＋ページ送りのまま）。
      //   ⚠ 代わりに**この画面だけ巻物を許す**（下の is-basic-scroll）。
      //     「画面全体のスクロールは嫌」（#1047）に反するように見えるが、**ユーザーが
      //     この画面についてはスクロールの方がよいと決めた**ので、その判断に従う。
      panel.classList.add("is-basic-scroll");
      panel.classList.remove("is-v3", "is-v3-overflow");
      for (const el of panel.querySelectorAll(".options-v3-pager")) el.remove();
      for (const el of panel.querySelectorAll(".is-v3-hidden")) el.classList.remove("is-v3-hidden");
      return;
    }

    // 🔴【続き1144】詳細設定へ移る時は、基本設定の巻物の印を必ず外す（取り残すと札が巻物になる）。
    panel.classList.remove("is-basic-scroll");

    // --- ここから下は詳細設定ビュー。「困りごと」ごとの折りたたみ（入れ子なし・1階層のみ） ---

    // 「動きが重い・カクつくとき」。旧「表示・演出 > アニメーションを減らす」（入れ子の中の
    // 入れ子）＋タブレットのちらつき対策の2D表示を、症状の名前で1つにまとめた。純粋に
    // クライアントローカルな描画設定のため、ONにしても相手プレイヤーの画面には影響しない。
    panel.appendChild(
      buildCollapsibleSection(
        t("opt.sec.group.heavy"),
        (content) => {
          // 🔴【続き1077】**まとめて切り替える3段**（下の細かいつまみは、そのまま残す）。
          //   重さに効くつまみは6つあり、置き場所も「ここ」と「管理者モード」に分かれている。
          //   重い端末の人が、畳まれた節を開いて3つのチェックを順に外すのは遠い。
          //   ⚠ **標準の中身は、いまの既定と1つも違わない**（段を足したことで既定を変えない）。
          //   ⚠ どの段にも当てはまらない時は「自分で選んだ設定」と出す（嘘をつかない）。
          const 段の行 = {};
          const 段の箱 = document.createElement("div");
          段の箱.className = "options-gfx";
          const 段の見出し = document.createElement("div");
          段の見出し.className = "options-gfx-title";
          段の見出し.textContent = t("opt.gfx.title");
          段の箱.appendChild(段の見出し);
          const 段の並び = document.createElement("div");
          段の並び.className = "options-gfx-row";
          段の箱.appendChild(段の並び);
          const 自分で = document.createElement("div");
          自分で.className = "options-gfx-custom";
          自分で.textContent = t("opt.gfx.custom");
          段の箱.appendChild(自分で);
          const 予告 = document.createElement("div");
          予告.className = "options-gfx-note";
          予告.textContent = t("opt.gfx.note");
          段の箱.appendChild(予告);
          const 段のボタン = new Map();
          const いまの値 = () => ({
            flightOff: isFlightAnimationDisabled(),
            arrivalOff: isArrivalEffectDisabled(),
            glowOff: getContinuousGlowSetting(),
            device: isDeviceLight(),
            lit: isBoard3dLit(),
            flat: isFlatten2dMode(),
          });
          const 段の印を更新 = () => {
            const key = detectGraphicsPreset(いまの値());
            for (const [k, b] of 段のボタン) {
              b.classList.toggle("is-on", k === key);
              b.setAttribute("aria-pressed", k === key ? "true" : "false");
            }
            自分で.hidden = !!key;
          };
          const つまみを合わせる = (行, v) => {
            const i = 行 && 行.querySelector("input");
            if (i) i.checked = v; // ⚠ change は起こさない（下の onChange が走ると二重に保存する）
          };
          // 【続き1231】見た目の重さは端末ごと。アカウントには送らない（スマホで軽くして PC まで軽くならないように）
          const この端末に覚える = () => {
            applyReduceGlow();
            rememberMotionHere();
          };
          const 段を当てる = (key) => {
            const p = getGraphicsPreset(key);
            if (!p) return;
            setFlightAnimationDisabled(p.flightOff);
            setArrivalEffectDisabled(p.arrivalOff);
            setContinuousGlowDisabled(p.glowOff);
            setDeviceLight(p.device);
            setBoard3dLit(p.lit);
            setFlatten2dMode(p.flat);
            この端末に覚える();
            つまみを合わせる(段の行.flight, p.flightOff);
            つまみを合わせる(段の行.arrival, p.arrivalOff);
            つまみを合わせる(段の行.glow, p.glowOff);
            つまみを合わせる(段の行.flat, p.flat);
            段の印を更新();
          };
          for (const p of GRAPHICS_PRESETS) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "options-gfx-btn";
            const 名 = document.createElement("span");
            名.className = "options-gfx-btn-name";
            名.textContent = t("opt.gfx." + p.key);
            b.appendChild(名);
            const 説 = document.createElement("span");
            説.className = "options-gfx-btn-desc";
            説.textContent = t("opt.gfx." + p.key + "Desc");
            b.appendChild(説);
            b.addEventListener("click", () => 段を当てる(p.key));
            段のボタン.set(p.key, b);
            段の並び.appendChild(b);
          }
          content.appendChild(段の箱);
          段の行.flight = buildCheckboxRow(t("opt.chk.disableFlight"), isFlightAnimationDisabled(), (checked) => {
            setFlightAnimationDisabled(checked);
            この端末に覚える();
            段の印を更新();
          });
          content.appendChild(段の行.flight);
          段の行.arrival = buildCheckboxRow(t("opt.chk.disableArrival"), isArrivalEffectDisabled(), (checked) => {
            setArrivalEffectDisabled(checked);
            この端末に覚える();
            段の印を更新();
          });
          content.appendChild(段の行.arrival);
          段の行.glow = buildCheckboxRow(t("opt.chk.disableGlow"), getContinuousGlowSetting(), (checked) => {
            setContinuousGlowDisabled(checked);
            この端末に覚える();
            段の印を更新();
          });
          content.appendChild(段の行.glow);
          // 盤面の描き方（WebGL）。2026-09-05から既定ON——iPhone/iPadのチカチカ・強制終了が
          // これで解消したため。うまく描けない端末のために切れるようにしておく。設定値だけを
          // 持つ極小モジュール(board-3d-setting.js)を見て、実際の描画モジュール（three.jsを
          // 含むので重い）は切り替えた時にだけ動的importする。
          管理者へ寄せる(
            buildCheckboxRow(t("opt.chk.board3d"), isBoard3dEnabled(), (checked) => {
              setBoard3dEnabledSetting(checked);
              import("./board-3d.js")
                .then((m) => m.setBoard3dActive(checked))
                .catch((err) => console.error("board-3d の切り替えに失敗", err));
            })
          );
          // 【続き1114】盤面のペットを立体で描く（試作）。盤面のWebGLに相乗りするので、
          //   WebGLがOFFの端末では何も起きない（今までどおり平面の絵のまま）。
          管理者へ寄せる(
            buildCheckboxRow(t("opt.chk.pet3d"), isPet3dEnabledSetting(), (checked) => {
              setPet3dEnabledSetting(checked);
              import("./pet-3d.js")
                .then((m) => m.setPet3dEnabled(checked))
                .catch((err) => console.error("立体ペットの切り替えに失敗", err));
            })
          );
          // 実体はtablet-2d-mode.jsで管理者モードのトグルと共有している（同じ状態）。
          段の行.flat = buildCheckboxRow(t("opt.chk.flatten2d"), isFlatten2dMode(), (checked) => {
            setFlatten2dMode(checked);
            この端末に覚える();
            段の印を更新(); // 【続き1077】段の印も合わせる
          });
          管理者へ寄せる(段の行.flat);
          段の印を更新(); // 【続き1077】最初に出す時の印
          // 🔴【#679・2026-11-15】報告「**V2をホームに追加して起動するとV1の画面になる**」。
          //   v2 の印は localStorage なのに、**ホーム画面に追加したアプリは
          //   ブラウザとは別の入れ物**を持つ（iOS の標準の振る舞い）ので、
          //   ブラウザで `?ui=v2` を付けても、そこから追加したアプリには伝わらない。
          //   しかも**ホーム画面のアイコンからは `?` を付けられない**ので、
          //   アプリの中から入れる口が無かった。⇒ ここに置く。
          //   ⚠ **この端末だけ**（アカウントには同期しない＝ui-v2.js の決まり）。
          管理者へ寄せる(
            buildCheckboxRow(t("opt.chk.uiV2"), isUiV2(), (checked) => {
              setUiV2(checked);
            })
          );
        },
        {
          icon: "gauge",
          onReset: () => {
            setFlightAnimationDisabled(false);
            setArrivalEffectDisabled(false);
            setContinuousGlowDisabled(false);
            setDeviceLight(false);
            applyReduceGlow();
            rememberMotionHere();
            // ⚠【続き963】平らな2D表示は「🔐 管理者用」へ移したので、ここでは戻さない
            //   （行の無いセクションの「戻す」がその設定を変えるのは分かりにくい）。
            //   戻す口は管理者用タブの「戻す」が引き継いでいる。
            window.dispatchEvent(new CustomEvent("admin:change"));
            saveMyPreference({
              flight_animation_disabled: false,
              arrival_effect_disabled: false,
              continuous_glow_disabled: false,
            });
            renderContent();
          },
        }
      )
    );

    // 「画面の見え方」。旧「表示・演出」から、よく使う設定へ移した分と動作の重さ関連を
    // 除いた残り＋旧入れ子2つ（ロックエリア関連／モーダル表示時間）を小見出しで並べた。
    panel.appendChild(
      buildCollapsibleSection(
        t("opt.sec.group.look"),
        (content) => {
          // 【2026-09-06】基本設定を7項目に絞った際、ここへ移した（見た目の微調整であり、
          // 毎回触る設定ではないため）。設定そのものは今までどおり効く。
          content.appendChild(buildCardPreviewSizeRow());
          // 【#438・続き640】長押しの拡大のすぐ下に置く（#438 の質問が「どっちのカード？」
          // だったので、2つが並んでいれば見分けがつく）。
          content.appendChild(buildCardArrivalSizeRow());
          // ユーザー要望「盤面（場・捨て場・ロックエリア）のカードは遠景で文字が読めないので、
          // イラストのみのカード画像で映えさせたい。ホバー拡大や手札は通常のテキストあり画像
          // のまま」。この端末のみのローカル設定（board-card-display.js、相手には非同期）。
          管理者へ寄せる(
            buildCheckboxRow(t("opt.chk.boardIllustOnly"), isBoardIllustOnly(), (checked) => {
              setBoardIllustOnly(checked);
            })
          );
          content.appendChild(buildCardPreviewSideRow());
          // ユーザー要望2026-08-07「マウスホイールで盤面を拡大すると自分の手札が見切れる。
          // ステータスエリアのように画角固定できないか」（fixed-hand.js）。
          管理者へ寄せる(
            buildCheckboxRow(t("opt.chk.fixedHand"), isFixedHandEnabled(), (checked) => {
              setFixedHandEnabled(checked);
            })
          );
          content.appendChild(
            buildCheckboxRow(t("opt.chk.lockAreaBar"), isLockAreaBarVisible(), (checked) => {
              setLockAreaBarVisible(checked);
              window.dispatchEvent(new CustomEvent("admin:change"));
              saveMyPreference({ lock_area_bar_visible: checked });
            })
          );
          // 【#371・2026-10-06・ユーザー要望】「駒消し・カード消し」は既定で出さない。
          // タッチ端末でだけ意味があるので、その時だけ選べるようにする。
          if (isTouchPrimaryDevice()) {
            管理者へ寄せる(
              buildCheckboxRow(t("opt.chk.interactionToggle"), isInteractionToggleVisible(), (checked) => {
                setInteractionToggleVisible(checked);
              })
            );
          }
          // 【続き547・ユーザー要望】アグレッシブモード（仮）。行動のあとカメラが寄る。
          content.appendChild(buildCinematicRow(close));
          content.appendChild(
            buildCheckboxRow(t("opt.chk.lockColor"), isLockColorVisible(), (checked) => {
              setLockColorVisible(checked);
              window.dispatchEvent(new CustomEvent("admin:change"));
              saveMyPreference({ lock_color_visible: checked });
            })
          );
          // 自分自身のカウントダウンは常に表示する（この設定の対象外）。画面中央の砂時計
          // ロープも誰の分でも常時表示のまま（turn-timer.jsのupdateRope）。
          content.appendChild(
            buildCheckboxRow(t("opt.chk.opponentBaseTimer"), isOpponentBaseTimerVisible(), (checked) => {
              setOpponentBaseTimerVisible(checked);
              saveMyPreference({ opponent_base_timer_visible: checked });
            })
          );
          content.appendChild(buildSubLabel(t("opt.sec.modalDuration")));
          content.appendChild(
            buildDurationRow(t("opt.dur.gateInvasion"), "--gate-invasion-modal-step-duration", 3.5, (value) => {
              saveMyPreference({ gate_invasion_modal_duration: value });
            })
          );
          content.appendChild(
            buildDurationRow(t("opt.dur.cardArrival"), "--card-arrival-modal-duration", 5, (value) => {
              saveMyPreference({ card_arrival_modal_duration: value });
            })
          );
          content.appendChild(
            buildDurationRow(t("opt.dur.handPickup"), "--hand-pickup-toast-duration", 5, (value) => {
              saveMyPreference({ hand_pickup_toast_duration: value });
            })
          );
        },
        {
          icon: "eye",
          onReset: () => {
            // 【続き640】大きさの2つは、これまでこのセクションの「戻す」の対象外だった。
            setCardPreviewSize(DEFAULT_CARD_PREVIEW_SIZE);
            setCardArrivalSize(DEFAULT_CARD_ARRIVAL_SIZE);
            setBoardIllustOnly(false);
            setLockAreaBarVisible(true);
            setLockColorVisible(true);
            setOpponentBaseTimerVisible(true); // 【#806・続き825】既定は「出す」
            document.documentElement.style.setProperty("--gate-invasion-modal-step-duration", "3.5");
            document.documentElement.style.setProperty("--card-arrival-modal-duration", "5");
            document.documentElement.style.setProperty("--hand-pickup-toast-duration", "5");
            window.dispatchEvent(new CustomEvent("admin:change"));
            saveMyPreference({
              lock_area_bar_visible: true,
              lock_color_visible: true,
              opponent_base_timer_visible: false,
              gate_invasion_modal_duration: 3.5,
              card_arrival_modal_duration: 5,
              hand_pickup_toast_duration: 5,
            });
            renderContent();
          },
        }
      )
    );

    // CPU戦（1人用）の設定。ユーザー要望「CPUの行動が速すぎてモーダルが読めない。速さを
    // ゆっくり／普通／早いで選べるように」。
    panel.appendChild(
      buildCollapsibleSection(
        t("opt.sec.cpuBattle"),
        (content) => {
          content.appendChild(buildCpuDifficultyRow());
          const diffNote = document.createElement("div");
          diffNote.classList.add("options-menu-inline-note"); // 【続き1134】大きさは CSS 側で決める
          diffNote.style.cssText = "color: #94a3b8; margin: 0.1rem 0 0.5rem; line-height: 1.5;";
          diffNote.style.setProperty("--note-size", "0.72rem"); // ⚠ もとの大きさはそのまま（PCの見た目は変わらない）
          diffNote.textContent =
            t("opt.cpuDifficultyNote");
          content.appendChild(diffNote);
          content.appendChild(
            buildCheckboxRow(t("opt.chk.cpuAutoAdvance"), isCpuAutoSkipEnabled(), (checked) => {
              setCpuAutoSkipEnabled(checked);
            })
          );
          content.appendChild(buildCpuSpeedRow());
        },
        {
          icon: "cpu",
          onReset: () => {
            setCpuSpeed("normal");
            setCpuAutoSkipEnabled(true);
            setCpuDifficulty("intermediate"); // ②CPU戦を強くする: 既定を中級に（cpu-battle-state.js参照）
            renderContent();
          },
        }
      )
    );

    // ユーザー要望「この自動処理を適用するかしないかを基本設定で変えれるようにもしたい」
    // への対応。対象カードは今のところ到達効果3枚・手札効果2枚（src/card-effects.jsに
    // 構造化データがあるもの）。ユーザー要望「オプションの基本設定はすべてアカウントに
    // 紐づけるように」への対応で、他の基本設定と同じくsaveMyPreferenceで保存する
    // （以前は試験運用中のためセッション限りだったが、この機能自体が実用段階に
    // 達したため account 保存に切り替えた）。デフォルトON（続き63）。
    panel.appendChild(
      buildCollapsibleSection(
        t("opt.sec.group.auto"),
        (content) => {
          const note = document.createElement("div");
          note.classList.add("options-menu-inline-note"); // 【続き1134】大きさは CSS 側で決める
          note.style.cssText = "color: #94a3b8; margin-bottom: 0.5rem; line-height: 1.5;";
          note.style.setProperty("--note-size", "0.75rem"); // ⚠ もとの大きさはそのまま（PCの見た目は変わらない）
          // 🔴【続き963】切り替えのスイッチは「🔐 管理者用」へ寄せたので、一般ユーザーには
          //   「ONにすると」で始まらない方を出す（無いスイッチの説明を残さない）。
          note.textContent = isAdminUser() ? t("opt.autoProcessNote") : t("opt.autoProcessNotePlain");
          content.appendChild(note);
          // ユーザー要望（続き66）「自動処理モードはデフォではオンですが、オフにする
          // 場合はタイム制同様に全プレイヤーへの承認制にしましょう。1人だけ自動処理
          // モードとかだと変な挙動になっちゃいそうなので全員が同じモードの方が良い」。
          // オンライン中だけ承認申請（main.jsのbuildAutoProcessingToggleBanner等が
          // 実際の承認バナー・反映を担当）にし、ローカルモード（1人が全座席を操作）は
          // 従来通り即座に切り替える。
          // ランク戦は自動処理必須（docs/ranked-spec.md）。ランク対局中はONで固定し、
          // オフにできないようにする（承認申請の経路にも入れない。状態の最終担保はmain.jsの
          // render末尾の強制ON）。
          const inRankedGame = isOnlineMode() && isRankedGame();
          const autoProcessingCheckboxRow = buildCheckboxRow(
            t("opt.autoProcessing"),
            inRankedGame ? true : isAutoProcessingEnabled(),
            async (checked) => {
              if (inRankedGame) {
                // ランク戦ではオフにさせない。チェックを元に戻して終わる。
                renderContent();
                return;
              }
              if (isOnlineMode()) {
                const selfSeat = getSelfSeat();
                const queue = getFinalLockApprovalOrder(selfSeat, getState().activePlayers);
                if (getState().pendingAutoProcessingToggle) {
                  renderContent(); // 既に別の承認待ちが進行中ならチェックボックスの見た目を元に戻す
                  return;
                }
                if (queue.length === 0) {
                  // 他に参加者がいない（承認不要で即時反映してよい）場合はそのまま切り替える。
                  setAutoProcessingEnabled(checked);
                  return;
                }
                try {
                  await requestAutoProcessingToggle(selfSeat, checked, queue);
                  await fetchAndHydrate(getCurrentGameId());
                } catch (err) {
                  console.error("requestAutoProcessingToggle failed", err);
                }
                renderContent(); // 承認待ちの間はチェックボックスの見た目を元の値に戻しておく
                return;
              }
              setAutoProcessingEnabled(checked);
            }
          );
          if (inRankedGame) {
            const input = autoProcessingCheckboxRow.querySelector("input");
            if (input) {
              input.checked = true;
              input.disabled = true;
            }
            autoProcessingCheckboxRow.style.opacity = "0.75";
            const rankedNote = document.createElement("div");
            rankedNote.classList.add("options-menu-inline-note"); // 【続き1134】大きさは CSS 側で決める
            rankedNote.style.cssText = "color: #fbbf24; margin: 0.2rem 0 0.5rem 0;";
            rankedNote.style.setProperty("--note-size", "0.72rem"); // ⚠ もとの大きさはそのまま（PCの見た目は変わらない）
            rankedNote.textContent = t("opt.rankedAutoFixed");
            管理者へ寄せる(autoProcessingCheckboxRow);
            管理者へ寄せる(rankedNote);
          } else {
            管理者へ寄せる(autoProcessingCheckboxRow);
          }

          // ユーザー要望「自動処理モードでは駒やカードをルールに反して自由に動かせてしまうのを
          // 制限したい。ただし管理者だけはこの制限を解除できるように（制限が無い方がテストしやすい）」。
          // 制限ON（既定）時は、自動処理中に掴めるのは自分の手札カードだけになり、駒・盤面/ロックの
          // カード・山・相手の手札は掴めず、不正なドロップ（ロック不可タイミングのロック等）も弾かれる
          // （auto-drag-restriction.js / main.jsのfindDraggableAt・onDragEnd参照）。管理者にだけ
          // 解除チェックボックスを見せる。
          if (isAdminUser()) {
            const dragRestrictRow = buildCheckboxRow(
              "自動処理中も自由にドラッグする（操作制限を解除・管理者用）",
              !isAutoDragRestrictionEnabled(),
              (checked) => {
                setAutoDragRestrictionEnabled(!checked);
              }
            );
            管理者へ寄せる(dragRestrictRow); // 【続き963】元から管理者だけの行なので、一緒に寄せる
          }

          // 🔴【続き964】**緊急ターン終了はここから基本設定の1画面目へ移した。**
          //   ユーザー要望「これらはわかりやすい場所にあったほうがいいかも」。
          //   元の要望（続き74）も「オプションの**基本設定**の中に新設してください」だったが、
          //   続き299 で自動処理の節ごと詳細設定へ移った時に、一緒に奥へ入ってしまっていた
          //   （止まって困っている人が、タブを選んで辿り着くまで3〜4タップかかる形）。
          //   いまは「🚨 動かなくなった時（緊急）」として基本設定に在り、緊急フェイズ終了と
          //   並んでいる。作る所は emergency-controls.js（不具合報告の中にも同じものを出す）。

        },
        {
          icon: "gear",
          onReset: () => {
            setAutoProcessingEnabled(true);
            renderContent();
          },
        }
      )
    );

    // ランク戦の「待機プレイヤーが現れたら通知」（続き162、ranked-notify.js）。プレイ人口が
    // 少ない間のコールドスタート対策。アプリを開いている人向けの軽量版（タブ点滅＋音＋バナー）。
    // 設定はこの端末に保存（localStorage）。閉じていても届くプッシュ通知は次フェーズ。
    panel.appendChild(
      buildCollapsibleSection(
        t("opt.sec.rankedNotify"),
        (content) => {
          const note = document.createElement("div");
          note.classList.add("options-menu-inline-note"); // 【続き1134】大きさは CSS 側で決める
          note.style.cssText = "color: #94a3b8; margin-bottom: 0.5rem; line-height: 1.5;";
          note.style.setProperty("--note-size", "0.75rem"); // ⚠ もとの大きさはそのまま（PCの見た目は変わらない）
          note.textContent =
            t("opt.rankedNotifyNote");
          content.appendChild(note);

          const enableRow = buildCheckboxRow(t("opt.notify.enable"), isRankedNotifyEnabled(), (checked) => {
            setRankedNotifyEnabled(checked);
          });
          content.appendChild(enableRow);

          // 通知してもいい時間帯（開始・終了の「時」）。
          const win = getRankedNotifyWindow();
          let curStart = win.start;
          let curEnd = win.end;
          const timeRow = document.createElement("div");
          timeRow.style.cssText =
            "display:flex; align-items:center; gap:0.4rem; margin:0.5rem 0 0.2rem; flex-wrap:wrap;";
      timeRow.classList.add("options-menu-inline-note"); // 【続き1134】大きさは CSS 側で決める
      timeRow.style.setProperty("--note-size", "0.85rem"); // ⚠ もとの大きさはそのまま（PCの見た目は変わらない）
          const timeLabel = document.createElement("span");
          timeLabel.textContent = t("opt.notify.timeLabel");
          const mkHourSelect = (value, onChange) => {
            const sel = document.createElement("select");
            sel.style.cssText =
              "padding:0.2rem 0.3rem; background:rgba(15,23,32,0.9); border:1px solid rgba(148,163,184,0.5); border-radius:0.3rem; color:#e2e8f0;";
            for (let h = 0; h < 24; h++) {
              const opt = document.createElement("option");
              opt.value = String(h);
              opt.textContent = t("opt.hour", { h });
              if (h === value) opt.selected = true;
              sel.appendChild(opt);
            }
            sel.addEventListener("change", () => onChange(parseInt(sel.value, 10)));
            return sel;
          };
          const startSel = mkHourSelect(curStart, (v) => {
            curStart = v;
            setRankedNotifyWindow(curStart, curEnd);
          });
          const endSel = mkHourSelect(curEnd, (v) => {
            curEnd = v;
            setRankedNotifyWindow(curStart, curEnd);
          });
          const tilde = document.createElement("span");
          tilde.textContent = "〜";
          timeRow.append(timeLabel, startSel, tilde, endSel);
          content.appendChild(timeRow);

          const winNote = document.createElement("div");
          winNote.classList.add("options-menu-inline-note"); // 【続き1134】大きさは CSS 側で決める
          winNote.style.cssText = "color:#94a3b8; margin-top:0.3rem; line-height:1.5;";
          winNote.style.setProperty("--note-size", "0.72rem"); // ⚠ もとの大きさはそのまま（PCの見た目は変わらない）
          winNote.textContent = t("opt.notify.hint");
          content.appendChild(winNote);
        },
        { icon: "trophy" }
      )
    );

    const shortcutRows = SHORTCUT_TARGETS.map(({ id, labelKey }) => buildShortcutRow(id, t(labelKey)));
    shortcutSectionEl = buildCollapsibleSection(t("opt.sec.shortcuts"), (content) => {
      for (const { row } of shortcutRows) {
        content.appendChild(row);
      }
      const presetBtn = document.createElement("button");
      presetBtn.className = "options-menu-shortcut-preset";
      presetBtn.textContent = t("opt.shortcutRecommended");
      presetBtn.title = t("opt.shortcutPresetTip");
      presetBtn.addEventListener("click", () => {
        for (const [id, key] of Object.entries(RECOMMENDED_SHORTCUTS)) setShortcut(id, key);
        for (const { refresh } of shortcutRows) refresh();
        persistShortcuts();
      });
      content.appendChild(presetBtn);
    });
    panel.appendChild(shortcutSectionEl);

    // 🔴【続き963】ここまでに寄せた行を「🔐 管理者用」の1タブにまとめる。
    //   ⚠ 左の列のタブは applyOptionsRailV2 が <details> を見て作るので、足すのはこれ1つでよい。
    //   ⚠ 「テスト用・上級者向け」も管理者だけに絞る（ユーザーが添付した画面の1つ）。
    //     🔴 続き107 のユーザー要望「疑似CPUモードの設定を管理者以外にも触れるように」を
    //        **今回のユーザー判断で取り消している**（後から来た判断の方が強い）。元に戻すなら
    //        buildAdvancedSection() をこの if の外へ出すだけ。
    if (isAdminUser()) {
      if (管理者だけの行.length) {
        panel.appendChild(
          buildCollapsibleSection(
            t("opt.sec.group.admin"),
            (content) => {
              for (const 行 of 管理者だけの行) content.appendChild(行);
            },
            {
              icon: "key",
              onReset: () => {
                // ⚠ 平らな2D表示の「戻す」は、元は「動きが重い・カクつくとき」が持っていた。
                //   行がこちらへ移ったので、戻す口も一緒に移す。
                setFlatten2dMode(false);
                window.dispatchEvent(new CustomEvent("admin:change"));
                saveMyPreference({ flatten_2d_mode: false });
                renderContent();
              },
            }
          )
        );
      }
      panel.appendChild(buildAdvancedSection());
    }

    panel.appendChild(buildResetAppearanceRow());

    const divider = document.createElement("div");
    divider.className = "options-menu-divider";
    panel.appendChild(divider);

    // 「📋 山札一覧」は基本設定ビューへ移した（対局中によく開くため、詳細設定に埋めない）。
    // 「🎓 チュートリアルを見る」はヘルプ画面へ移設済み（help.js）。
    // ユーザー要望「アクションログは誰でも見れてコピーできるようにしましょう」への
    // 対応（続き60時点では管理者限定にしていたが、不具合報告の際に誰でもログを
    // コピーして提出できた方が良いと判断し、他の管理者専用項目とは切り離した）。
    panel.appendChild(
      buildMenuItem(t("opt.actionLog"), () => {
        close();
        openActionLogPanel();
      })
    );
    // 🔴【続き1074】「このアプリについて」——利用規約・プライバシーポリシーと、
    //   アカウントの削除。**規約のページ（terms.html / privacy.html）はアプリ本体から
    //   独立した素のHTML**にしてある（アプリが壊れていても読めるように＝legal.css に理由）。
    panel.appendChild(
      buildCollapsibleSection(
        t("opt.sec.group.about"),
        (content) => {
          content.appendChild(
            buildMenuItem(t("opt.link.terms"), () => {
              window.open("terms.html", "_blank", "noopener");
            })
          );
          content.appendChild(
            buildMenuItem(t("opt.link.privacy"), () => {
              window.open("privacy.html", "_blank", "noopener");
            })
          );
          // ⚠ 削除はログインしている人にだけ出す。getCurrentUser は非同期なので、
          //   先に隠して作り、本人だと分かってから出す（描画を待たせない）。
          const delBtn = buildMenuItem(t("opt.btn.deleteAccount"), () => {
            void confirmAndDeleteAccount();
          });
          delBtn.classList.add("options-menu-item-danger");
          delBtn.hidden = true;
          content.appendChild(delBtn);
          void getCurrentUser()
            .then((user) => {
              if (user) delBtn.hidden = false;
            })
            .catch(() => {});
        },
        { icon: "doc" }
      )
    );
    // 「🐛 不具合報告」はユーザー要望でオプションメニューの外（オプションエリアのオンライン
    // アイコンの左隣、main.jsのbuildBugReportWidget）へ常設で外出ししたため、ここには置かない。
    // ユーザー要望「管理者モードの制限についてオプションの『管理者モード』ボタンから
    // 一般ユーザーは入れないようにしたい」への対応。位置合わせ用のスライダー等は
    // 元々「開発者が調整して出力欄の値をCSSへ反映する」ための道具であり、各プレイヤー
    // 個別の設定ではないため、開発者アカウントだけに絞るのが実態に合っている
    // （isAdminUserは表示の出し分けだけで、この管理者モード自体には元々
    // サーバー側で保護すべき機密操作は無い——通貨付与等の本当に危険な機能は
    // admin.js内の「🔐 管理者専用」セクションが別途サーバー側でも制限している）。
    if (isAdminUser()) {
      panel.appendChild(
        buildMenuItem(t("opt.adminMode"), () => {
          close();
          openAdminPanel();
        })
      );
      // ユーザー要望「カード効果の自動処理を作っていくにあたり、実際にゲーム画面で
      // 確認したい。管理者モードを潜っていくのは大変なので、オプションの直下に
      // 『カード開発モード』として追加してほしい。もちろん管理者のみ入れるように」
      // への対応。上の「⚙ 管理者モード」と同じisAdminUser()ガードをそのまま流用する。
      panel.appendChild(
        buildMenuItem("カード開発モード", () => {
          close();
          openCardDevMode();
        })
      );
      // 【続き1226・ユーザー要望】初めての人の画面を見る。記録は空に見せるだけで、消さない・変えない
      //   （仕掛けは index.html の先頭）。読み直すので、対局中は出さない。
      if (!isOnlineMode() && !isCpuBattleActive()) {
        panel.appendChild(
          buildMenuItem("初めての人として見る（自分の記録は変わりません）", () => {
            sessionStorage.setItem("so7-first-view", "1");
            location.replace(location.pathname);
          })
        );
      }
      // 🔴【続き757】**実機の動作確認。** 検査もテストもスモークも全部ヘッドレスで、
      //   毎回「実機では見ていない」で終わっていた。ヘッドレスは CSS の遷移の速さ・
      //   WebGL の重さ・メモリ・通知の可否について平気で嘘をつくので、**実機から数字を
      //   持ち帰る道**を作った。絵は運ばない（重い）——不具合報告が #717〜#719 を一発で
      //   決めたのと同じ「見取り図（箱・大きさ・重なり）」の考え方。
      //   ⚠ 画面を開け閉めするので**対局中は出さない**。
      if (!isOnlineMode() && !isCpuBattleActive()) {
        panel.appendChild(
          buildMenuItem("実機の動作確認を送る", () => {
            close();
            void runDeviceCheckFlow();
          })
        );
      }
      // ユーザー要望「管理者モードにマイページ内レイアウト変更モードのオンオフを追加。ONで
      // マイページの要素をドラッグ移動・端で拡大縮小でき、設定はテキスト出力して焼き込む」。
      // profile-layout-editor.js が実体。ONにしてマイページを開くと編集ハンドル/ツールバーが出る。
      panel.appendChild(
        buildCheckboxRow("マイページのレイアウト編集モード（管理者用）", isProfileLayoutEditMode(), (checked) => {
          setProfileLayoutEditMode(checked);
        })
      );
      // ユーザー要望2026-08-15「前半チュートリアルを済ませていると物語チュートリアルが最初から
      // 演出されない。管理者だけが押せる『チュートリアル実績リセット』が欲しい」。物語進捗
      // (so7-eidos-progress-v1)を消して、次回タイル起動で導入から演出し直せるようにする。表示名は消さない。
      panel.appendChild(
        buildMenuItem("チュートリアル実績をリセット（管理者用）", async () => {
          close();
          if (!window.confirm("物語チュートリアルの進行状況（導入既読・クリア状況など）をリセットしますか？\n次回タイル起動時に最初から演出されます（プレイヤー名は消えません）。")) return;
          try {
            const { resetEidosProgress } = await import("./eidos-story.js");
            resetEidosProgress();
            window.alert("チュートリアル実績をリセットしました。");
          } catch (err) {
            console.error("resetEidosProgress failed", err);
          }
        })
      );
    }
    // ユーザー要望「オプション画面に『タイトルに戻る』があってもいいかも」への対応。
    // 【続き722】左の列（v2）は**詳細設定の画面だけ**に作る。
    //   基本設定の画面は上で return しているのでここへ来ない＝そのまま。
    //   ⓘ それで正しい: 1画面目は7つのボタンに絞ってある（2026-09-06 のユーザー要望）ので
    //     短く、長い列で困るのは**詳細設定の方**だけ。
    // 🔴【続き1136】**札を並べた入口**（V3）を先に試し、だめなら今までの左の列（V2）。
    if (!applyOptionsTilesV3(panel)) applyOptionsRailV2(panel);
  }

  renderContent();

  // プレイヤー用ボタンを右クリックした時、このパネルを開いて該当行を目立たせる。
  // open()が毎回中身を作り直すため、querySelectorは常にその時点の最新DOMを見る。
  registerShortcutSettingsOpener((buttonId) => {
    open();
    if (shortcutSectionEl) shortcutSectionEl.open = true;
    const row = panel.querySelector(`[data-shortcut-for="${buttonId}"]`);
    if (row) {
      row.scrollIntoView({ block: "center" });
      row.classList.add("is-highlighted");
      setTimeout(() => row.classList.remove("is-highlighted"), 1500);
    }
  });

  // ツールパネルなので背景は暗くしない。外側クリックで閉じる（統一ルール）。
  // ハマりどころ: このパネル自体のz-index(901)は他パネル(999〜1000)より低くしてあるため、
  // backdropも合わせて低くしないと（以前ここを999のままにしていた）、backdropがパネルより
  // 手前に来てパネル内のボタン・チェックボックスへのクリックを奪ってしまい、
  // 「管理者モードを押しても開かない」「チェックボックスが外せない」という形で症状が出る。
  const backdrop = createBackdrop(close, { dim: false, zIndex: 890 });
  backdrop.style.display = "none";

  const toggleBtn = document.createElement("button");
  toggleBtn.id = "options-menu-button";
  const { captionEl, tooltipEl } = buildIconButtonContent(toggleBtn, {
    icon: "assets/icons/options.svg",
    tooltip: "",
  });
  // 【続き618】言語が変わったら貼り直す。
  onIconLabelRefresh(() => {
    captionEl.textContent = t("opt.title");
    if (tooltipEl) tooltipEl.textContent = t("opt.iconTip");
  });
  wireIconButtonClick(toggleBtn, {
    detailTitle: () => t("opt.title"),
    detailParagraphs: () => [
      t("opt.iconDetail"),
    ],
    onAction: open,
  });

  document.body.appendChild(backdrop);
  document.body.appendChild(panel);
  getOptionArea().appendChild(toggleBtn);
}

// 🔴【続き757】**実機の動作確認を走らせて送る。**
//   ① 何をするかを先に言って、押してもらってから始める（勝手に送らない）
//   ② 進み具合をその場に出す（止まったように見えない）
//   ③ 集めた数字を**不具合報告と同じ道**で送る（新しい通信路を作らない）
//   ⚠ 送る中身は数字と要素の名前だけ。絵も個人の情報も運ばない。
async function runDeviceCheckFlow() {
  const { showConfirmModal, showNoticeModal } = await import("./ui-helpers.js");
  const よいか = await showConfirmModal(
    "この端末の画面の大きさ・メモリ・動きの速さを測って、開発者へ送ります。\n画面がいくつか自動で開いたり閉じたりします（30秒ほど）。\n送るのは数字だけで、絵や個人の情報は送りません。",
    { 見出し: "実機の動作確認", はい: "はじめる", いいえ: "やめる" }
  );
  if (!よいか) return;

  // 進み具合の小さな札（押せない・じゃまをしない）
  const 札 = document.createElement("div");
  札.id = "device-check-progress";
  札.textContent = "はじめています…";
  document.body.appendChild(札);
  const 進み = (s) => { 札.textContent = s; };

  let 結果 = null;
  try {
    結果 = await runDeviceCheck({ onProgress: 進み });
  } catch (err) {
    札.remove();
    showNoticeModal("測っている途中で止まりました。\n\n" + String(err?.message || err).slice(0, 200), { 見出し: "動作確認" });
    return;
  }
  進み("送っています…");
  const 文 = formatDeviceCheck(結果);
  try {
    const { submitBugReport } = await import("./online.js");
    const { getActionLogText } = await import("./action-log.js");
    await submitBugReport({
      comment: 文,
      actionLog: getActionLogText ? getActionLogText() : "",
      consoleLog: "",
      context: { deviceCheck: 結果 },
    });
    札.remove();
    showNoticeModal("送りました。ありがとうございます。\n\n" + 文.slice(0, 900), { 見出し: "動作確認：送信しました" });
  } catch (err) {
    札.remove();
    // 🔴 送れなくても測った中身は見せる（その場で読めれば用は足りる＝#729 の教訓）。
    showNoticeModal("送れませんでした（下の文をそのまま開発者へ貼っても大丈夫です）。\n\n" +
      String(err?.message || err).slice(0, 160) + "\n\n" + 文, { 見出し: "動作確認" });
  }
}
