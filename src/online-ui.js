// オンライン対戦（第一弾・最小構成）の入り口UI。ログイン・部屋の作成/参加・座席選択・
// ゲーム開始のための簡易モーダル。洗練されたロビー画面は次回以降のスコープなので、
// 今回は「部屋コードをLINE等で直接共有する」という前提の最小限の見た目にしている。
// 既存の他モーダル（admin.js・deck-viewer.js等）と同じくui-helpers.jsの
// createModalCloseX/createBackdropを使い、閉じ方の一貫性を保つ。

import {
  isOnlineAvailable,
  signInWithMagicLink,
  signInWithGoogle,
  signInAnonymously,
  getCurrentUser,
  onAuthChange,
  createRoom,
  joinRoom,
  listOpenRooms,
  listSpectatableGames,
  spectateGame,
  getMyActiveGames,
  leaveGameById,
  getRoomName,
  getRoomIsRanked,
  getRankedCardSet, // 🔴【続き861】ランク戦の投票で決まったセットを読む
  getMemberCount,
  getRoomHostInfo,
  getCurrentGameId,
  getMySeat,
  isSpectatingGame,
  MAX_SEATS,
  ROOM_FULL_ERROR,
  leaveGame,
  signOut,
  startGame,
  getDebugLog,
  onRosterChange,
  subscribeToOpenRoomsChanges,
  getAccountDisplayLabel,
  isAdminUser,
  listStackOffers,
  resolveRoomDeckChoice,
  getSeatNoirChoice, // 🔴【#969・続き994】この席の「ノワールで参加」
  writeSeatNoirChoice,
  readSeatNoirChoice,
} from "./online.js";
// 【続き743】この対局の山札（公式の箱／みんなのマイ山札／おまかせ）。
import { buildDeckChoiceSummary, closeDeckChooser } from "./deck-choice-ui.js";
import { iconEl, setIconLabel } from "./ui-icons.js";
import { isUiV2 } from "./ui-v2.js";
import { dressPageWorld } from "./page-world.js"; // 【続き1206】
import { setIcon } from "./ui-icons.js"; // 【#939・続き973】パスワードの目を線画に
import { t } from "./ui-text.js"; // UI英語化フェーズ11
// 🔴【#969・続き994】お試しの期間と終わりの日は noir-trial.js の1か所だけ（終われば勝手に消える）。
import { shouldOfferNoir, NOIR_TRIAL_UNTIL } from "./noir-trial.js";
// 【2026-11-10】部屋ごとのカードセット（管理者だけ選べる）。card-set.js は何も import しない葉。
import { getCardSet, CARD_SETS, isCardSetPublished } from "./card-set.js";
import { isLobbyPseudoCpuToggleVisible } from "./cpu-battle-state.js";
import { createModalCloseX, createBackdrop, setFoldText } from "./ui-helpers.js";
import { subscribe, getState, isOnlineMode, notifyListeners } from "./state.js";
import { playWaitingBgm, stopWaitingBgm } from "./sound.js";
import { closeHomeScreen, openHomeScreen } from "./home-screen.js";

// 部屋名の文字数上限。部屋一覧・ヘッダーの部屋バッジ等、限られた幅に表示する箇所が
// 複数あるため、極端に長い部屋名で崩れないよう作成時点で制限する（サーバー側
// so7_create_roomでも同じ上限で切り詰める、両方で持たせるのは既存の他の入力欄と同じ方針）。
const ROOM_NAME_MAX_LENGTH = 20;

// ユーザー要望「対戦相手を待っている間、公式Discordを開くボタンを並べたい」への対応。
const OFFICIAL_DISCORD_URL = "https://discord.gg/stP78fswKx";

let panelEl = null;
let backdropEl = null;
let contentEl = null;
let unsubscribeOpenRooms = null; // 続き65: 部屋一覧のリアルタイム購読解除関数

// ユーザー報告「『オンラインで続ける』を押した直後、まだ部屋を選んでいない段階なのに
// モーダルの背後がテストモード（ローカルのサンドボックス）盤面のまま、B/C/Dにダミーの
// アバターが座っていたりセットアップボタンが出ていたりする」への対応。実際に部屋へ
// 入室するまではonline.jsのisOnlineMode()はまだfalseのままのため、main.js側の
// 「オンライン中はローカル専用UIを隠す」既存の仕組み（body.is-online-modeクラス、
// style.css参照）がこの段階では効いていなかった。
//
// ハマりどころ（ユーザー報告「モーダルを閉じるとテストモード画面に行っちゃう。今
// 見えている背景を維持してほしい」）: 当初はこのパネルが「開いている間だけ」true を
// 返す実装だったため、部屋を選ばずに✕で閉じると盤面がローカルのテストモード表示へ
// 戻ってしまっていた。「オンラインで続ける」を一度でも押したら、その後パネルを
// 閉じても（部屋に入らないままでも）二度とローカル表示へは戻らない「一方向のラッチ」
// に変更した（ページを読み込み直すかテストモードから入り直さない限りfalseへは
// 戻らない）。
let onlineIntentActive = false;
export function isOnlineIntentActive() {
  return onlineIntentActive;
}

// ユーザー報告「『オンラインで続ける』を押した後、次の画面に行くがテストモードの
// 画面（ローカルのサンドボックス盤面）に一瞬移ってしまっている」への対応。以前は
// このフラグをopenOnlinePanel()内でのみtrueにしていたが、openOnlinePanel()自体は
// オープニング画面のフェードアウト演出（opening-screen.jsのCLOSE_TRANSITION_MS）が
// 終わった後に呼ばれるため、フェードアウトしている最中はまだこのフラグがfalseの
// ままで、透けて見える背後の盤面がローカル表示（B/C/Dのダミーアバター等）のまま
// だった。クリックされた瞬間にこの軽量版だけ先に呼び、実際のパネル生成（見た目）は
// これまで通りフェードアウト後のopenOnlinePanel()に任せる。
export function markOnlineIntentActive() {
  onlineIntentActive = true;
  notifyListeners();
}

function closePanel() {
  panelEl?.remove();
  backdropEl?.remove();
  panelEl = null;
  backdropEl = null;
  contentEl = null;
  // 続き65: パネルを閉じたら部屋一覧のリアルタイム購読も止める（開いていない間まで
  // 無駄に受信し続けないように）。
  unsubscribeOpenRooms?.();
  unsubscribeOpenRooms = null;
  // onlineIntentActiveは一方向のラッチのため、部屋を選ばずに閉じても盤面表示は
  // オンライン風のまま維持される（isOnlineIntentActiveのコメント参照）。それでも
  // 念のため再描画は促しておく（他の状態変化と合わせて反映させるため）。
  notifyListeners();
}

function textButton(label) {
  const btn = document.createElement("button");
  btn.textContent = label;
  btn.className = "header-tool-button";
  return btn;
}

// renderPanelContent()はawaitをまたぐ非同期関数のため、短時間に複数回呼ばれる
// （例: 匿名ログイン成功直後、呼び出し元の明示的な再描画とonAuthChange経由の自動再描画が
// ほぼ同時に発生する）と、先に呼ばれた方がcontentEl.innerHTML=""で一旦クリアした「後」に
// 別の呼び出しもクリア→両方が中身を積み増してしまい、パネルの中身が二重に表示される
// バグがあった。世代番号を持たせ、awaitから戻った時点で自分が最新の呼び出しでなければ
// 描画を中断する（＝一番最後に呼ばれたものだけが実際にappendする）ことで解決した。
let renderGeneration = 0;

// ユーザー報告（続き106）「疑似CPUモードのチェックを入れてから『ゲームを開始する』を
// 押したはずなのに、対局を開始してみるとOFFのまま（timerConfig.pseudoCpuModeEnabled
// がfalse）になっていることがある」の原因: このパネル（部屋作成者の待機画面）は
// 「入室・退室はonRosterChange経由でこのパネルが開いている間だけリアルタイムに
// 再描画される」（renderRoomStatus内のコメント参照）ため、ターンタイマー/白黒カード/
// 疑似CPUモードの3つのチェックボックスは毎回この関数内でdocument.createElementから
// 作り直されており、チェック状態を保持する場所がどこにも無かった。ユーザーがチェックを
// 入れた直後に（例えば相手の入室検知や再接続等で）もう一度onRosterChangeが発火して
// 再描画されると、チェックボックスは668/667/684行目付近のハードコードされた初期値
// （タイマーtrue、白黒false、疑似CPUfalse）へ黙って巻き戻ってしまい、その後「ゲームを
// 開始する」を押した時にはユーザーの選択が跡形もなく消えていた。3つの選択状態を
// このパネルの外（モジュールスコープ）に持たせ、再描画のたびにそこから初期値を
// 復元し、ユーザーが変更するたびにそこへ書き戻すことで、再描画をまたいでも選択が
// 保持されるようにする。
let pendingRoomTimerEnabled = true;
let pendingRoomIncludeBlackWhite = false;
let pendingRoomPseudoCpuModeEnabled = false;
let pendingRoomBoost = false;
// マイデッキ戦（マイデッキ.txt）: ロックする代わりに各自の持ち込みデッキから1枚引ける。
let pendingRoomMyDeck = false;
// 🔴【2026-11-10】**この部屋で使うカードのセット**（管理者だけ選べる）。
//   null＝まだ選んでいない＝端末の設定（ホームの『詳細を設定する』で選んだもの）に従う。
//   ⚠ **ランク戦はここを見ない**（必ずリメイク。下の startGame で明示している）——
//     それまでは端末の設定がランク戦にも漏れていて、管理者が 0th拡張 のまま
//     ランク戦を始めると**そのセットで始まってしまっていた**。
//   ⚠ 他の pendingRoom* と同じく、部屋の再描画をまたいで保つためにモジュールスコープに置く
//     （renderRoomStatus はロスターが変わるたびに作り直されるため）。
let pendingRoomCardSet = null;
// 開始を押した時に実際に使うセット。
function roomCardSet() {
  return pendingRoomCardSet ?? getCardSet();
}
// 管理者だけに出す「この部屋で使うカード」の選択。管理者でなければ null を返す
// （押せないものを見せない）。部屋を作る画面は2つある（ロビーのモーダルと
// オンラインパネルの待機中ボックス）ので、**1か所で作って両方から使う**。
function buildRoomCardSetChooser() {
  let 管理者 = false;
  try { 管理者 = isAdminUser(); } catch (err) { 管理者 = false; }
  // 🔴【続き934】**公開したセットは、管理者でなくても部屋で選べる**ようにした
  //   （ユーザー判断 2026-12-01「誰でも遊べる（公開）」）。
  //   ⚠ CPU戦で選べるのに部屋では選べない、という食い違いを作らないため。
  //   ⚠ 並べるのは `isCardSetPublished` が通したものだけ——ここを「ぜんぶ」にすると
  //     **未公開の版（1st・旧0th・まぜる）で遊べてしまう**（card-set.js の注）。
  //   ⚠ 選べるものが1つしか無ければ**出さない**（押しても何も変わらない選択を置かない）。
  const 並べるセット = [
    [CARD_SETS.REMAKE, "home.matchChoice.cardSetRemake"],
    [CARD_SETS.EX0, "home.matchChoice.cardSetEx0"],
    [CARD_SETS.FIRST_ED, "home.matchChoice.cardSet1st"],
    [CARD_SETS.OLD_0TH, "home.matchChoice.cardSet0th"],
    [CARD_SETS.MIXED, "home.matchChoice.cardSetMixed"],
    [CARD_SETS.REMAKE_CF, "home.matchChoice.cardSetRemakeCf"],
  ].filter(([v]) => 管理者 || isCardSetPublished(v));
  if (並べるセット.length < 2) return null;
  const box = document.createElement("div");
  box.className = "lobby-card-set-box";
  const label = document.createElement("div");
  label.className = "lobby-card-set-label";
  label.textContent = t("oui.cardSetLabel");
  box.appendChild(label);
  const seg = document.createElement("div");
  seg.className = "lobby-card-set-seg";
  const btns = [];
  const refresh = () => {
    const cur = roomCardSet();
    for (const b of btns) b.classList.toggle("is-selected", b.dataset.v === cur);
  };
  for (const [v, key] of 並べるセット) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "lobby-card-set-btn";
    b.dataset.v = v;
    b.textContent = t(key);
    b.addEventListener("click", () => {
      pendingRoomCardSet = v;
      refresh();
    });
    seg.appendChild(b);
    btns.push(b);
  }
  box.appendChild(seg);
  const hint = document.createElement("div");
  hint.className = "lobby-card-set-hint";
  hint.textContent = t("oui.cardSetHint");
  box.appendChild(hint);
  refresh();
  return box;
}

async function renderPanelContent() {
  if (!contentEl) return;
  const myGeneration = ++renderGeneration;
  contentEl.innerHTML = "";

  const available = isOnlineAvailable();
  const user = available ? await getCurrentUser() : null;
  if (myGeneration !== renderGeneration) return;

  if (!available) {
    const msg = document.createElement("div");
    msg.textContent =
      t("oui.L150");
    contentEl.appendChild(msg);
  } else if (!user) {
    renderLoginForm();
  } else {
    const gameId = getCurrentGameId();
    if (!gameId) {
      await renderRoomChoice(user, myGeneration);
      if (myGeneration !== renderGeneration) return;
    } else {
      // ユーザー要望のロビー刷新: 部屋に入ったら待機モーダルではなく、盤面へ遷移して
      // 中央にロビーモーダルを出す（対局前=座席未割り当てのとき）。対局中（再開）なら盤面のみ。
      // ユーザー報告「盤面が出ない」の対応: ホーム画面(#home-screen、z-index:1500)が開いたまま
      // だと盤面を覆ってしまうため、盤面へ移る時にホーム画面を閉じる（フレンドリーマッチは
      // ホームを閉じずにこのパネルを開くため、ここで閉じる）。
      closeHomeScreen();
      markOnlineIntentActive();
      closePanel();
      // 【不具合報告#355】「観戦時、このモーダルが出っ放し。」——観戦者は座席を持たない
      // （getMySeat() は null のまま）ので、ここが「まだ対局前の人」と同じ扱いになり、
      // 進行中の盤面の上に「◯◯さんがゲームを開始するのを待っています…」のロビーが出ていた。
      // しかもロビーが閉じるのは「自分に座席が付いた時」だけなので、観戦中は永久に消えない。
      if (getMySeat() || isSpectatingGame() || hasGameStarted()) {
        closeLobbyModal(); // 対局中（再開）・観戦・もう始まっている → 盤面のみ
      } else {
        openLobbyModal(gameId);
      }
      return; // パネルは閉じたので以降は描画しない
    }
  }

  // ユーザー要望で「ログを表示」はこの部屋パネルから撤去（アクションログはオプションの
  // 基本設定から見られるため重複）。buildDebugLogSectionは他から呼ばれなくなるが、
  // 将来また出したくなった時のために関数自体は残しておく。
}

// 【2026-09-21・ユーザー要望】満席（座席は最大4つ）の部屋を押した時に、あふれたことを伝えて
// 「観戦にしますか？」と聞く。はいなら観戦（見るだけ・対局には一切関与しない）で入る。
// 戻り値: 観戦を始めたら true（呼び出し側はそれ以上エラーを出さない）。
async function offerSpectateInstead(gameId) {
  if (!confirm(t("oui.roomFullSpectate", { n: MAX_SEATS }))) return false;
  try {
    await spectateGame(gameId, "public");
    closePanel();
    return true;
  } catch (err) {
    alert(t("oui.watchFailed", { msg: err.message ?? err }));
    return false;
  }
}

// ===== 対戦ロビー（対局前の中央モーダル）: ユーザー要望のロビー刷新 =====
// 部屋作成/入室したら盤面へ遷移し、盤面上に中央モーダルを出す。他プレイヤーの着席は
// online.jsのupdateIdentityRoster（PREVIEW_SEAT_ORDER＝C→B→D）が既に担うため、ここは
// 「部屋主だけ開始できる／他の人には待機表示」のモーダルだけを担当する。座席が割り当てられ
// たら（＝ゲーム開始）ロビーモーダルは自動で閉じる。
let lobbyModalEl = null;
let lobbyModalGameId = null;
let lobbyRosterUnsub = null;
let lobbyStateUnsub = null;
// 【#355】その対局がもう始まっているか。手番が入っていれば始まっている（座席の有無とは別）。
function hasGameStarted() {
  return !!getState().turnPlayer;
}

export function openLobbyModal(gameId) {
  // 【#355】観戦中は「開始を待つ」ロビーを出さない（観戦者は座席を持たず、閉じる合図＝
  // 座席が付く瞬間が来ないため、出してしまうと消えない）。他の経路から呼ばれても出さない。
  if (isSpectatingGame()) {
    closeLobbyModal();
    return;
  }
  if (lobbyModalEl && lobbyModalGameId === gameId) {
    renderLobbyModal();
    return;
  }
  closeLobbyModal();
  lobbyModalGameId = gameId;
  lobbyModalEl = document.createElement("div");
  lobbyModalEl.id = "online-lobby-modal";
  document.body.appendChild(lobbyModalEl);
  playWaitingBgm();
  renderLobbyModal();
  // 入室・退室・座席割り当てのたびに更新。座席が付いたら（ゲーム開始）閉じる。
  // ユーザー報告「部屋主の画面に後から入室した人が着席しない」への対応: onRosterChangeは
  // ロスター（着席プレビュー）を更新するが盤面は再描画しないため、ここで notifyListeners() を
  // 呼んで盤面を描き直し、C→B→Dに着席した他プレイヤーを反映させる。
  // 【#355】対局が始まったら閉じる。以前は「自分に座席が付いた時」だけを閉じる合図にしていたが、
  // **座席をもらえなかった人**（席は最大4つなので、5人目以降は座席が無いまま対局が始まる）と
  // 観戦者は、その合図が永久に来ない＝進行中の盤面の上にロビーが出っ放しになっていた。
  lobbyStateUnsub = subscribe(() => {
    if (lobbyModalEl && hasGameStarted()) closeLobbyModal();
  });
  lobbyRosterUnsub = onRosterChange(() => {
    if (getMySeat() || hasGameStarted()) {
      closeLobbyModal();
      return;
    }
    notifyListeners(); // 盤面を再描画（着席した他プレイヤーを反映）
    renderLobbyModal();
  });
}

export function closeLobbyModal() {
  山札選びを片付ける(); // 【続き743】6秒ごとの問い合わせと箱の回転を止める
  lobbyRosterUnsub?.();
  lobbyRosterUnsub = null;
  lobbyStateUnsub?.();
  lobbyStateUnsub = null;
  lobbyModalEl?.remove();
  lobbyModalEl = null;
  lobbyModalGameId = null;
  stopWaitingBgm();
}

// 開始オプション。ユーザー要望2026-08-10: タイマー/白黒カード/ブーストは「大きいアイコンを
// クリックでオン/オフ」に変更（ON＝点灯、OFF＝グレーアウト）。挙動（pendingRoom*）は不変で見た目だけ変更。
// 疑似CPU（管理者表示ONの時のみ）はアイコン素材が無いので従来のチェックボックスのまま。
// 【続き743】ロビーの「この対局の山札」。**作り直さずに使い回す**——毎回作り直すと
// 箱の回転が初期化されてしまう（renderLobbyModal は入室・退室のたびに走る）。
let lobbyDeckChoice = null;
let lobbyDeckChoiceGameId = null;
function 山札選びの節(gameId) {
  if (lobbyDeckChoice && lobbyDeckChoiceGameId === gameId) return lobbyDeckChoice;
  lobbyDeckChoice?.destroy?.();
  lobbyDeckChoiceGameId = gameId;
  lobbyDeckChoice = buildDeckChoiceSummary(gameId, {
    // 公式山札が選ばれたら、開始時に送るセットもそれに合わせる（2つの値がズレないように）。
    onCardSetPick: (v) => { pendingRoomCardSet = v; },
  });
  return lobbyDeckChoice;
}
function 山札選びを片付ける() {
  closeDeckChooser(); // 画面全体の選び場が開いたままロビーが閉じないように
  lobbyDeckChoice?.destroy?.();
  lobbyDeckChoice = null;
  lobbyDeckChoiceGameId = null;
}

// 🔴🔴【#969・続き994】**「ノワールで参加」の入り切り。部屋の全員に出す。**
//
//   報告「マイデッキOFFのフレンドリーマッチでノワールが選べない」。続き992 は
//   デッキ選択フェイズで聞いていたが、**あのフェイズは「マイデッキ」がONの部屋でしか
//   走らない**ので、OFF の部屋には聞く機会が無かった。⇒ 問いをここへ移し、**1か所**にした。
//
//   ⚠ 部屋の決まり（タイマー・白黒・ブースト・マイデッキ）は**部屋主だけ**のものだが、
//     ノワールは**自分の色の話**なので一人ずつ決める（だから buildLobbyOptionRows とは別）。
//   ⚠ 出すのはお試しの期間内だけ（noir-trial.js の1行が終われば勝手に消える）。
//   🔴 初期値は**サーバーに残っている選択**を読み直して出す——同じ部屋で連戦できる
//     （gameId は部屋の番号＝#956 の教訓）ので前の対局の選択が残り得る。
//     **黙って黒で始まるのがいちばん悪い**ので、残っていれば ON のまま見せる。
//   ⚠ ロビーは入室・退室のたびに作り直されるので、押した値は online.js 側（モジュール
//     スコープ）が覚える＝再描画をまたいで保つ（pendingRoom* と同じ理屈）。
function ノワールの節() {
  if (!shouldOfferNoir()) return null;
  const wrap = document.createElement("div");
  wrap.className = "lobby-icon-toggle-row lobby-noir-row";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "lobby-icon-toggle";
  const img = document.createElement("img");
  img.className = "lobby-icon-toggle-img";
  img.src = "assets/icons/color-card-black.svg";
  img.alt = "";
  const cap = document.createElement("span");
  cap.className = "lobby-icon-toggle-label";
  cap.textContent = t("oui.noirJoin");
  const state = document.createElement("span");
  state.className = "lobby-icon-toggle-state";
  btn.append(img, cap, state);
  let on = getSeatNoirChoice();
  const 塗る = () => {
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    state.textContent = on ? "ON" : "OFF";
  };
  塗る();
  let 押した = false;
  btn.addEventListener("click", () => {
    押した = true; // 🔴 下の読み直しが、押した直後に上書きしないように
    on = !on;
    塗る();
    void writeSeatNoirChoice(on).catch((err) => console.error("writeSeatNoirChoice failed", err));
  });
  // サーバーに残っている選択で塗り直す（押していなければ、これが見える初期値になる）。
  void readSeatNoirChoice()
    .then((残り) => {
      if (押した || !btn.isConnected) return;
      on = !!残り;
      塗る();
    })
    .catch(() => {});
  wrap.appendChild(btn);
  const hint = document.createElement("div");
  // ⚠ 文字色は決め打ちしない（明暗2テーマ＝CSS の教訓14）。
  hint.className = "lobby-noir-hint";
  hint.textContent = t("oui.noirJoinHint", { until: NOIR_TRIAL_UNTIL });
  const box = document.createElement("div");
  box.className = "lobby-noir-box";
  box.appendChild(wrap);
  box.appendChild(hint);
  return box;
}

function buildLobbyOptionRows() {
  const wrap = document.createElement("div");
  wrap.className = "online-lobby-options";
  const iconRow = document.createElement("div");
  iconRow.className = "lobby-icon-toggle-row";
  const addIconToggle = (icon, label, checked, onChange) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lobby-icon-toggle" + (checked ? " is-on" : "");
    btn.setAttribute("aria-pressed", checked ? "true" : "false");
    const img = document.createElement("img");
    img.className = "lobby-icon-toggle-img";
    img.src = icon;
    img.alt = "";
    const cap = document.createElement("span");
    cap.className = "lobby-icon-toggle-label";
    cap.textContent = label;
    const state = document.createElement("span");
    state.className = "lobby-icon-toggle-state";
    state.textContent = checked ? "ON" : "OFF";
    btn.append(img, cap, state);
    let on = checked;
    btn.addEventListener("click", () => {
      on = !on;
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      state.textContent = on ? "ON" : "OFF";
      onChange(on);
    });
    iconRow.appendChild(btn);
  };
  addIconToggle("assets/icons/turn-timer.svg", t("oui.L260"), pendingRoomTimerEnabled, (v) => (pendingRoomTimerEnabled = v));
  addIconToggle("assets/icons/bw-card.svg", t("oui.L261"), pendingRoomIncludeBlackWhite, (v) => (pendingRoomIncludeBlackWhite = v));
  addIconToggle("assets/icons/boost-mode.svg", t("oui.L262"), pendingRoomBoost, (v) => (pendingRoomBoost = v));
  addIconToggle("assets/icons/my-deck.svg", t("oui.L263"), pendingRoomMyDeck, (v) => (pendingRoomMyDeck = v));
  wrap.appendChild(iconRow);
  // 【続き743】管理者だけの「使うカードのセット」は、**ここから外した**——
  //   同じことを決める入口が2つあると必ず食い違う（新しい「この対局の山札」が、
  //   管理者には「まぜる」も含めて同じものを出す）。関数 buildRoomCardSetChooser は
  //   オンラインパネルの待機中ボックス（renderRoomStatus）がまだ使うので消していない。
  // 疑似CPUモードのチェックは管理者モードで表示ONの時だけ出す（既定は非表示。ユーザー要望2026-08-08）。
  // アイコン素材が無いため従来のチェックボックスのまま。
  if (isLobbyPseudoCpuToggleVisible()) {
    const row = document.createElement("label");
    row.className = "online-lobby-option-row";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = pendingRoomPseudoCpuModeEnabled;
    cb.addEventListener("change", () => (pendingRoomPseudoCpuModeEnabled = cb.checked));
    const span = document.createElement("span");
    span.textContent = t("oui.L275");
    row.appendChild(cb);
    row.appendChild(span);
    wrap.appendChild(row);
  }
  return wrap;
}

async function renderLobbyModal() {
  const el = lobbyModalEl;
  const gameId = lobbyModalGameId;
  if (!el) return;
  let info;
  try {
    info = await getRoomHostInfo();
  } catch (err) {
    info = { amIHost: false, hostName: t("oui.L291"), count: 0 };
  }
  if (el !== lobbyModalEl) return; // 別のロビーに切り替わっていたら中断

  el.innerHTML = "";
  const card = document.createElement("div");
  card.className = "online-lobby-card";

  const title = document.createElement("div");
  title.className = "online-lobby-title";
  title.textContent = t("oui.L301");
  card.appendChild(title);

  const countEl = document.createElement("div");
  countEl.className = "online-lobby-count";
  countEl.textContent = t("oui.members", { n: info.count });
  // 【続き1209】4つの席を小さなキューブで見せる（来た人のぶんだけ色が灯る。新しい見た目だけに出る）
  const 席の列 = document.createElement("span");
  席の列.className = "lobby-seats";
  for (let i = 0; i < 4; i += 1) {
    const 席 = document.createElement("img");
    席.src = `assets/home/cube-${[0, 4, 2, 3][i]}.webp`;
    席.alt = "";
    if (i < info.count) 席.className = "is-here";
    席の列.appendChild(席);
  }
  countEl.appendChild(席の列);
  card.appendChild(countEl);
  if (!info.amIHost) card.classList.add("is-guest");

  // 【続き743】この対局の山札。**部屋の全員に出す**（選べるのは部屋主だけだが、
  // 何が候補に挙がっているかは全員が見られる＝ユーザー要望）。
  // ⚠ 使い回すので、ここでは append するだけ（作り直さない＝箱の回転が消えない）。
  card.appendChild(山札選びの節(gameId).el);

  // 🔴【#969・続き994】「ノワールで参加」は**部屋主でなくても出す**（自分の色の話）。
  const 黒の節 = ノワールの節();
  if (黒の節) card.appendChild(黒の節);

  if (info.amIHost) {
    card.appendChild(buildLobbyOptionRows());
    const canStart = info.count >= 2;
    const startBtn = textButton(canStart ? t("oui.startGame", { n: info.count }) : t("oui.L312"));
    startBtn.style.cssText = "display: block; width: 100%; box-sizing: border-box; margin-top: 0.6rem;";
    startBtn.classList.add("lobby-start");
    startBtn.disabled = !canStart;
    startBtn.addEventListener("click", async () => {
      startBtn.disabled = true;
      try {
        // 【続き743】この対局の山札を**始める直前に確定させる**。
        // 🔴 「おまかせ」はここでサーバーが1回だけ引く（端末では引かない＝引き直せてしまう）。
        // ⚠ 何も決めていない部屋では**触らない**——触ると、管理者が選んだセットや端末の
        //   設定が黙ってリメイクに戻る（so7_resolve_deck_choice は未設定を remake と答える）。
        let 使うセット = roomCardSet();
        let 使うレシピ = null;
        try {
          const 今 = await listStackOffers(gameId);
          if (今?.choice?.mode) {
            const 確定 = await resolveRoomDeckChoice(gameId, [CARD_SETS.REMAKE, CARD_SETS.EX0, CARD_SETS.FIRST_ED]);
            if (確定?.mode === "official" && 確定.cardSet) 使うセット = 確定.cardSet;
            else if (確定?.mode === "stack") {
              使うセット = 確定.cardSet || 使うセット;
              使うレシピ = 確定.recipe ?? null;
            }
          }
        } catch (err) {
          // SQL（続き742）がまだの部屋。今までどおり進める（黙って止めない）。
          console.error("山札の確定に失敗（未実行のsupabase_setup_so7.sql追加分がある可能性）", err);
        }
        await startGame(gameId, {
          timerEnabled: pendingRoomTimerEnabled,
          includeBlackWhite: pendingRoomIncludeBlackWhite,
          pseudoCpuModeEnabled: pendingRoomPseudoCpuModeEnabled,
          boost: pendingRoomBoost,
          myDeckMode: pendingRoomMyDeck,
          cardSet: 使うセット,
          deckRecipe: 使うレシピ,
        });
        closeLobbyModal();
      } catch (err) {
        alert(err.message ?? String(err));
        startBtn.disabled = false;
      }
    });
    card.appendChild(startBtn);
  } else {
    const waiting = document.createElement("div");
    waiting.className = "online-lobby-waiting";
    waiting.textContent = t("oui.waitingHost", { host: info.hostName });
    card.appendChild(waiting);
  }

  const leaveBtn = textButton(t("oui.L339"));
  leaveBtn.style.cssText = "display: block; width: 100%; box-sizing: border-box; margin-top: 0.5rem;";
  leaveBtn.classList.add("lobby-leave");
  leaveBtn.addEventListener("click", () => {
    leaveGame();
    closeLobbyModal();
    setSavedRoomPassword(gameId, null);
    history.replaceState(null, "", location.pathname);
    openOnlinePanel(); // 部屋一覧へ戻る
  });
  card.appendChild(leaveBtn);

  el.appendChild(card);
}

// 「Failed to send a request to the Edge Function」のような、詳細が分かりにくいエラーが
// 起きた時に、非エンジニアのユーザーでも状況を報告しやすくするための簡易ログ表示。
// 普段は折りたたんでおき、押した時だけ中身（online.jsが記録した直近のエラー履歴）を
// テキストエリアに表示する。「コピー」ボタンでクリップボードにコピーできる。
function buildDebugLogSection() {
  const wrapper = document.createElement("div");
  wrapper.style.cssText = "margin-top: 0.8rem; border-top: 1px solid rgba(148, 163, 184, 0.25); padding-top: 0.5rem;";

  const toggleBtn = document.createElement("button");
  toggleBtn.textContent = t("oui.L362");
  toggleBtn.className = "header-tool-button";
  toggleBtn.style.cssText = "font-size: 0.7rem; padding: 0.3rem 0.5rem; min-width: auto;";
  wrapper.appendChild(toggleBtn);

  const area = document.createElement("div");
  area.style.display = "none";
  area.style.marginTop = "0.4rem";

  const textarea = document.createElement("textarea");
  textarea.readOnly = true;
  textarea.style.cssText =
    "width: 100%; box-sizing: border-box; height: 8rem; font-size: 0.7rem; font-family: monospace; " +
    "background: rgba(0, 0, 0, 0.3); color: #e2e8f0; border: 1px solid rgba(148, 163, 184, 0.3); " +
    "border-radius: 0.3rem; padding: 0.3rem; resize: vertical;";
  area.appendChild(textarea);

  const hint = document.createElement("div");
  hint.style.cssText = "font-size: 0.7rem; color: #94a3b8; margin: 0.3rem 0;";
  hint.textContent =
    t("oui.L382") +
    t("oui.L383") +
    t("oui.L384");
  area.appendChild(hint);

  const copyBtn = textButton(t("oui.L387"));
  copyBtn.style.cssText = "font-size: 0.7rem; padding: 0.3rem 0.5rem; min-width: auto;";
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(textarea.value);
      copyBtn.textContent = t("oui.L392");
      setTimeout(() => (copyBtn.textContent = t("oui.L387")), 1500);
    } catch {
      textarea.select();
    }
  });
  area.appendChild(copyBtn);

  wrapper.appendChild(area);

  toggleBtn.addEventListener("click", () => {
    const opening = area.style.display === "none";
    area.style.display = opening ? "block" : "none";
    toggleBtn.textContent = opening ? t("oui.L405") : t("oui.L362");
    if (opening) textarea.value = getDebugLog();
  });

  return wrapper;
}

function renderLoginForm() {
  const title = document.createElement("div");
  title.style.cssText = "font-weight: bold; margin-bottom: 0.6rem;";
  title.textContent = t("oui.L415");
  contentEl.appendChild(title);

  const input = document.createElement("input");
  input.type = "email";
  input.placeholder = t("oui.L420");
  input.style.cssText =
    "width: 100%; box-sizing: border-box; padding: 0.4rem; margin-bottom: 0.5rem; border-radius: 0.3rem; " +
    "border: 1px solid rgba(148, 163, 184, 0.4); background: rgba(255, 255, 255, 0.05); color: inherit;";
  contentEl.appendChild(input);

  const status = document.createElement("div");
  status.style.cssText = "font-size: 0.8rem; color: #94a3b8; margin-bottom: 0.5rem; min-height: 1.2em;";
  contentEl.appendChild(status);

  // .header-tool-buttonはdisplayを指定していない（既定でinline-block）ため、幅に余裕が
  // あるこのパネルでは複数のボタンが横並びになってしまい、「Googleでログイン」と
  // 「とりあえず遊ぶ（匿名）」が見た目上ほぼ隣接して紛らわしく表示されるバグがあった
  // （ユーザー報告のスクリーンショットで確認）。ログイン手段のボタンはどれも縦に1列で
  // 並べたい意図が明確なため、ここで明示的にdisplay:block; width:100%;を指定する。
  const btn = textButton(t("oui.L435"));
  btn.style.cssText = "display: block; width: 100%; box-sizing: border-box;";
  btn.addEventListener("click", async () => {
    if (!input.value) return;
    btn.disabled = true;
    status.textContent = t("oui.L440");
    try {
      await signInWithMagicLink(input.value);
      status.textContent = t("oui.L443");
    } catch (err) {
      status.textContent = t("oui.error", { msg: err.message ?? err });
    } finally {
      btn.disabled = false;
    }
  });
  contentEl.appendChild(btn);

  const divider = document.createElement("div");
  divider.style.cssText = "text-align: center; font-size: 0.75rem; color: #94a3b8; margin: 0.7rem 0;";
  divider.textContent = t("oui.L454");
  contentEl.appendChild(divider);

  // Googleログインはページ遷移を伴う（Googleのログイン画面へ実際に飛んで戻ってくる）ため、
  // 押した直後にステータス表示を更新する意味があまりない（成功時はそのままページが
  // 離れる）。事前にSupabaseダッシュボードでのGoogleプロバイダ設定が必要。
  const googleBtn = textButton(t("oui.L460"));
  googleBtn.style.cssText = "display: block; width: 100%; box-sizing: border-box; margin-bottom: 0.4rem;";
  googleBtn.addEventListener("click", async () => {
    googleBtn.disabled = true;
    try {
      await signInWithGoogle();
    } catch (err) {
      status.textContent = t("oui.error", { msg: err.message ?? err });
      googleBtn.disabled = false;
    }
  });
  contentEl.appendChild(googleBtn);

  // 匿名ログインはページ遷移せずその場で完了する（メール確認不要、ユドナリウムのような
  // 手軽さ）。事前にSupabaseダッシュボードで「Anonymous Sign-Ins」を有効化しておく必要がある。
  const anonBtn = textButton(t("oui.L475"));
  anonBtn.style.cssText = "display: block; width: 100%; box-sizing: border-box;";
  anonBtn.addEventListener("click", async () => {
    anonBtn.disabled = true;
    status.textContent = t("oui.L479");
    try {
      await signInAnonymously();
      // ログイン成功はonAuthChange経由でパネルが自動的に更新されるはずだが、念のため
      // ここでも明示的に再描画しておく。
      await renderPanelContent();
    } catch (err) {
      status.textContent = t("oui.error", { msg: err.message ?? err });
      anonBtn.disabled = false;
    }
  });
  contentEl.appendChild(anonBtn);
}

function textInput(placeholderOrValue, { isValue } = {}) {
  const input = document.createElement("input");
  input.type = "text";
  if (isValue) input.value = placeholderOrValue;
  else input.placeholder = placeholderOrValue;
  input.style.cssText =
    "width: 100%; box-sizing: border-box; padding: 0.4rem; margin-bottom: 0.4rem; border-radius: 0.3rem; " +
    "border: 1px solid rgba(148, 163, 184, 0.4); background: rgba(255, 255, 255, 0.05); color: inherit;";
  return input;
}

// パスワード欄に「表示/非表示」切り替えボタンを付けて包む。inputはtype="password"の
// まま渡し、返り値のwrapperをDOMに追加する（inputへの参照自体は呼び出し元がそのまま使える）。
function wrapWithPasswordToggle(input) {
  input.style.marginBottom = "0";
  input.style.paddingRight = "2rem";
  const wrapper = document.createElement("div");
  wrapper.style.cssText = "position: relative; margin-bottom: 0.4rem;";
  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  // 🔴【#939・続き973】ユーザー報告「パスワードのとこの目が**リアルでちょっと怖いです**笑」。
  //   絵文字（👁 / 🙈）は端末によって写実的な絵になるので、他のボタンと同じ**線画**にそろえる
  //   （#912・続き938 で 🔍 📌 ⏸ を線画に替えたのと同じ話）。
  setIcon(toggleBtn, "eye", "");
  toggleBtn.setAttribute("aria-label", t("oui.L514"));
  toggleBtn.title = t("oui.L514");
  toggleBtn.style.cssText =
    "position: absolute; right: 0.2rem; top: 50%; transform: translateY(-50%); background: none; " +
    "border: none; cursor: pointer; font-size: 0.9rem; padding: 0.1rem 0.3rem; line-height: 1; color: inherit; " +
    // ⚠ 線画は**字と同じ大きさ**で入れる（em なので、置く側の字に付いていく）。
    "display: inline-flex; align-items: center; justify-content: center;";
  const svg = toggleBtn.querySelector("svg");
  if (svg) { svg.style.width = "1.15em"; svg.style.height = "1.15em"; }
  toggleBtn.addEventListener("click", () => {
    const nowShowing = input.type === "text";
    input.type = nowShowing ? "password" : "text";
    // 隠している間は目、見えている間は斜線つきの目（同じ絵に線を足すだけ＝何のボタンか迷わない）。
    setIcon(toggleBtn, nowShowing ? "eye" : "eye-off", "");
    const 札 = nowShowing ? t("oui.L514") : t("oui.L522");
    toggleBtn.title = 札;
    toggleBtn.setAttribute("aria-label", 札);
  });
  wrapper.appendChild(input);
  wrapper.appendChild(toggleBtn);
  return wrapper;
}

// 🔴【#682・2026-11-15・続き738】ユーザー判断「**通常の部屋にはPassもかけれますので
//   一旦これは無くしていいと思います**」＝「部屋コードで参加」を畳む。
//
//   🔴 **一緒に「🏆 ランク戦にする」も畳んだ**。理由: 合言葉フレンドランク戦の部屋は
//     SQL のビューが `where ... and not g.is_ranked` で**公開一覧から外している**ので、
//     **部屋コードが唯一の入口**だった。入口だけ消すと「作れるのに誰も入れない部屋」が
//     残る＝壊れた機能になる。片方だけ残さない。
//
//   ⚠ **コードは1行も消していない。** この2つを true に戻せば元どおり。
//     戻す時は、合言葉戦の入口（部屋コード or 一覧に出す）も一緒に考えること。
const 部屋コードで参加できる = false;
// 🔴【続き739】ユーザーの問い「**部屋コードをたたみつつ、ランク対応の部屋をつくれるように
//   するのはどうしたらいい？**」への答え: **ランクの部屋も一覧に出す**
//   （SQL のビューから `and not g.is_ranked` を外した）。入口が一覧になったので、
//   部屋コードを畳んだままでも「作れるのに誰も入れない部屋」にならない。
//   ⚠ 一覧に出る＝**通りすがりが入れる**＝レートの動く対局に知らない人が混ざる。
//     ⇒ 下で**ランクの部屋はパスワード必須**にしてある。
const 合言葉フレンドランク戦を作れる = true;

// 部屋のパスワードは、サーバー側にはハッシュしか保存しない設計（そもそも平文を復元できない）
// ため、「部屋作成後もパスワードを確認できるように」は、作成した本人のこのブラウザだけが
// 作成時に入力した平文を覚えておく、という形でしか実現できない（別端末や別ブラウザからは
// 分からない）。サーバーへは一切送らない、あくまでこのブラウザのlocalStorageだけの記録。
function savedRoomPasswordKey(gameId) {
  return `so7-room-password-${gameId}`;
}
function getSavedRoomPassword(gameId) {
  try {
    return localStorage.getItem(savedRoomPasswordKey(gameId));
  } catch (err) {
    return null;
  }
}
export function setSavedRoomPassword(gameId, password) {
  try {
    if (password) localStorage.setItem(savedRoomPasswordKey(gameId), password);
    else localStorage.removeItem(savedRoomPasswordKey(gameId));
  } catch (err) {
    // localStorageが使えない環境でも致命的ではない（単に「作成後の確認」ができないだけ）
  }
}

// 部屋の状況パネルに表示する、保存済みパスワードの表示/非表示行。
function buildPasswordDisplayRow(password) {
  const row = document.createElement("div");
  row.style.cssText =
    "font-size: 0.75rem; color: #94a3b8; margin-bottom: 0.4rem; display: flex; align-items: center; gap: 0.3rem;";
  row.title = t("oui.L557");
  const label = document.createElement("span");
  label.textContent = t("oui.L559");
  const valueEl = document.createElement("span");
  valueEl.style.cssText = "font-family: monospace; letter-spacing: 0.05em;";
  let visible = false;
  function refresh() {
    valueEl.textContent = visible ? password : "•".repeat(password.length);
  }
  refresh();
  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  setIconLabel(toggleBtn, "eye", "");
  toggleBtn.title = t("oui.L570");
  toggleBtn.style.cssText = "background: none; border: none; cursor: pointer; font-size: 0.8rem; padding: 0 0.2rem; color: inherit;";
  toggleBtn.addEventListener("click", () => {
    visible = !visible;
    refresh();
    setIconLabel(toggleBtn, visible ? "eye-off" : "eye", "");
  });
  row.appendChild(label);
  row.appendChild(valueEl);
  row.appendChild(toggleBtn);
  return row;
}

// 部屋一覧の1行。パスワード無しならクリックでそのまま参加、有りならその場にパスワード
// 入力欄を展開する（別ダイアログを開かず、一覧のその場で完結させる）。
function buildRoomRow(room) {
  const row = document.createElement("div");
  row.className = "online-room-row";
  row.style.cssText =
    "padding: 0.5rem 0.6rem; margin-bottom: 0.4rem; border: 1px solid rgba(148, 163, 184, 0.3); " +
    "border-radius: 0.3rem; cursor: pointer;";

  const label = document.createElement("div");
  label.style.cssText = "font-size: 0.85rem;";
  // 🔴【続き739】ランクの部屋も一覧に出るようになった（#682）。**どれがランクか**が
  //   分からないまま入ると、知らないうちにレートが動く。印を付ける。
  label.textContent = t("oui.roomRow", { lock: "", name: room.name, n: room.member_count });
  if (room.has_password) label.prepend(iconEl("lock"));
  if (room.is_ranked) label.prepend(iconEl("trophy"));
  row.appendChild(label);

  const passRow = document.createElement("div");
  passRow.style.cssText = "display: none; margin-top: 0.4rem;";
  passRow.addEventListener("click", (e) => e.stopPropagation()); // 行自体のクリック(開閉)を誘発しない
  const passInput = textInput(t("oui.L599"));
  passInput.type = "password";
  const passStatus = document.createElement("div");
  passStatus.style.cssText = "font-size: 0.75rem; color: #f87171; min-height: 1.1em;";
  const passConfirmBtn = textButton(t("oui.L603"));
  passConfirmBtn.style.cssText = "display: block; width: 100%; box-sizing: border-box;";
  passRow.appendChild(wrapWithPasswordToggle(passInput));
  passRow.appendChild(passStatus);
  passRow.appendChild(passConfirmBtn);
  row.appendChild(passRow);

  async function attemptJoin(password) {
    try {
      await joinRoom(room.id, password);
      history.replaceState(null, "", `?room=${room.id}`);
      await renderPanelContent();
    } catch (err) {
      if (err?.code === ROOM_FULL_ERROR && (await offerSpectateInstead(room.id))) return;
      if (room.has_password) {
        passStatus.textContent = err.message ?? String(err);
      } else {
        alert(t("oui.joinFailed", { msg: err.message ?? err }));
      }
    }
  }

  passConfirmBtn.addEventListener("click", () => attemptJoin(passInput.value));
  row.addEventListener("click", () => {
    if (room.has_password) {
      passRow.style.display = passRow.style.display === "none" ? "block" : "none";
    } else {
      attemptJoin(null);
    }
  });

  return row;
}

// ユーザー報告「ゲームを開始する画面が二つ連なって表示される」への対応。この関数は
// 内部に複数のawait（getMyActiveGames/listOpenRooms）を持ち、その間にonRosterChange等
// 経由でrenderPanelContent()が再度呼ばれると、古い方の呼び出しがawaitから戻った後も
// 新しい方が既に描画し直したcontentElへ構わず追記を続けてしまい、中身が二重に積み
// 上がるバグがあった（renderPanelContent自体の世代番号ガードは、この関数のawaitの
// "内側"までは守ってくれない）。呼び出し元から受け取ったmyGenerationを内部のawaitの
// 後でも都度チェックし、自分が既に古い世代なら追記せず中断するようにした。
async function renderRoomChoice(user, myGeneration) {
  const title = document.createElement("div");
  title.className = "online-panel-title"; // 【#648】
  // 配信時にメールアドレスが画面に映るのを避けるため、getAccountDisplayLabelで
  // 名前 or 伏せ字メール（匿名は「ゲスト」）を表示する（ユーザー要望）。
  title.textContent = t("oui.onlineWith", { label: getAccountDisplayLabel(user) });
  contentEl.appendChild(title);

  // 誤って「この部屋を離れる」を押した・ブラウザを閉じて放置した等で今は部屋の外にいるが、
  // サーバー上にはまだ自分の座席が残っている対局中の部屋があれば、ここに表示して
  // ワンクリックで再開できるようにする（so7_leave_room/so7_join_room側の変更と対）。
  try {
    const activeGames = await getMyActiveGames();
    if (myGeneration !== renderGeneration) return;
    if (activeGames.length > 0) {
      const resumeLabel = document.createElement("div");
      resumeLabel.className = "online-resume-label";
      resumeLabel.style.cssText = "font-size: 0.85rem; margin-bottom: 0.3rem;";
      resumeLabel.textContent = t("oui.L660");
      contentEl.appendChild(resumeLabel);
      for (const game of activeGames) {
        // 「▶ 再開」と「✕ 抜ける」を横並びに。抜ける＝この部屋の自分の座席をサーバーから消す
        // （全員抜ければ部屋自体も片付く）。放棄した古い部屋がこの一覧に残り続ける件への対応。
        const row = document.createElement("div");
        row.className = "online-resume-row";
        row.style.cssText = "display: flex; gap: 0.4rem; margin-bottom: 0.4rem;";
        const resumeBtn = textButton(t("oui.resume", { name: game.name }));
        resumeBtn.style.cssText = "flex: 1; box-sizing: border-box; min-width: 0;";
        resumeBtn.addEventListener("click", async () => {
          resumeBtn.disabled = true;
          try {
            await joinRoom(game.id);
            history.replaceState(null, "", `?room=${game.id}`);
            await renderPanelContent();
          } catch (err) {
            alert(t("oui.resumeFailed", { msg: err.message ?? err }));
            resumeBtn.disabled = false;
          }
        });
        const leaveBtn = textButton(t("oui.L680"));
        leaveBtn.title = t("oui.L681");
        leaveBtn.style.cssText = "flex: 0 0 auto; box-sizing: border-box;";
        leaveBtn.addEventListener("click", async () => {
      if (!confirm(t("oui.leaveConfirm", { name: game.name }))) return;
          leaveBtn.disabled = true;
          resumeBtn.disabled = true;
          try {
            await leaveGameById(game.id);
            await renderPanelContent();
          } catch (err) {
            alert(t("oui.leaveFailed", { msg: err.message ?? err }));
            leaveBtn.disabled = false;
            resumeBtn.disabled = false;
          }
        });
        row.appendChild(resumeBtn);
        row.appendChild(leaveBtn);
        contentEl.appendChild(row);
      }
      const resumeDivider = document.createElement("div");
      resumeDivider.style.cssText = "border-top: 1px solid rgba(148, 163, 184, 0.3); margin: 0.6rem 0;";
      contentEl.appendChild(resumeDivider);
    }
  } catch (err) {
    // 取れなくても部屋の作成・一覧自体は引き続き使えるようにしておく
  }

  // ユーザー要望2026-08-17「横長にする＝レイアウトを変える。左半分に部屋作成、右半分に参加
  // できる部屋と観戦できる対局」。2カラムにして縦の長さを抑える（スマホ横向きでの見切れ対策にも
  // なる）。左＝部屋作成、右＝参加できる部屋＋観戦できる対局。狭い画面ではCSSで縦積みに折り返す。
  const columnsWrap = document.createElement("div");
  columnsWrap.className = "online-room-columns";
  const leftCol = document.createElement("div");
  leftCol.className = "online-room-col";
  const rightCol = document.createElement("div");
  rightCol.className = "online-room-col";
  columnsWrap.appendChild(leftCol);
  columnsWrap.appendChild(rightCol);
  contentEl.appendChild(columnsWrap);

  // 「部屋を作成」セクション（ユーザー要望「作成／参加／観戦をはっきり分けたい」「フォームを
  // 出しているのに『＋部屋を作成』ボタンがあるのは変」）。以前は畳んでおくトグルだったが、
  // トグルは廃止し、見出しの下にフォームを常に表示する。左カラムに入れる。
  const createLabel = document.createElement("div");
  // 【#648】見出しは共通のクラスへ（絵文字をやめ、小さな英字の肩書きを CSS が付ける）。
  createLabel.className = "online-section-title is-first";
  createLabel.dataset.eyebrow = "CREATE";
  createLabel.textContent = t("oui.L726");
  leftCol.appendChild(createLabel);
  const createForm = document.createElement("div");
  createForm.style.cssText = "margin-bottom: 0.4rem;";
  const nameInput = textInput(t("oui.L730"), { isValue: true });
  nameInput.maxLength = ROOM_NAME_MAX_LENGTH;
  const passInput = textInput(t("oui.L732"));
  passInput.type = "password";
  // 合言葉フレンドランク戦（ユーザー要望・docs/ranked-spec.md「合言葉でフレンドとランク戦」）。
  // チェックすると is_ranked な私的部屋になり、結果がレートに反映される。2人対戦・タイマー＆
  // 自動処理必須・無色なし（＝マッチメイクのランク戦と同じルール）。公開ロビーには出ないので
  // 部屋コードを相手に共有して参加してもらう。
  // 🔴【#682】既定では出さない（上の 合言葉フレンドランク戦を作れる を参照）。
  //   ⚠ `rankedCheckbox` は下の「作成」ボタンが読むので、**要素そのものは作る**
  //     （画面に足さないだけ）。消すと参照が落ちる。
  const rankedRow = document.createElement("label");
  rankedRow.style.cssText =
    "display: flex; align-items: center; gap: 0.4rem; cursor: pointer; margin: 0.2rem 0 0.4rem; font-size: 0.85rem;";
  const rankedCheckbox = document.createElement("input");
  rankedCheckbox.type = "checkbox";
  const rankedLabel = document.createElement("span");
  rankedLabel.textContent = t("oui.L744");
  rankedRow.appendChild(rankedCheckbox);
  rankedRow.appendChild(rankedLabel);
  const rankedNote = document.createElement("div");
  rankedNote.style.cssText = "font-size: 0.72rem; color: #94a3b8; margin: -0.2rem 0 0.4rem 1.4rem; display: none;";
  rankedNote.textContent = t("oui.rankedNote2");
  rankedCheckbox.addEventListener("change", () => {
    rankedNote.style.display = rankedCheckbox.checked ? "block" : "none";
  });

  const createStatus = document.createElement("div");
  createStatus.style.cssText = "font-size: 0.8rem; color: #94a3b8; margin-bottom: 0.3rem; min-height: 1.2em;";
  const createConfirmBtn = textButton(t("oui.L756"));
  // 【#648】この画面でいちばん押してほしいもの＝主役の見た目にする。
  createConfirmBtn.className = (createConfirmBtn.className || "") + " online-primary-btn online-col-end";
  createConfirmBtn.style.cssText = "display: block; width: 100%; box-sizing: border-box;";
  createConfirmBtn.addEventListener("click", async () => {
    createConfirmBtn.disabled = true;
    createStatus.textContent = t("oui.L760");
    // 🔴【続き739】ランクの部屋は**パスワード必須**。一覧に出るようになったので、
    //   無しだと通りすがりが入れてしまい、**レートの動く対局に知らない人が混ざる**。
    if (rankedCheckbox.checked && !(passInput.value || "").trim()) {
      createStatus.textContent = t("oui.rankedNeedsPassword");
      createConfirmBtn.disabled = false;
      return;
    }
    try {
      const gameId = await createRoom(nameInput.value, passInput.value, rankedCheckbox.checked);
      setSavedRoomPassword(gameId, passInput.value || null);
      history.replaceState(null, "", `?room=${gameId}`);
      await renderPanelContent();
    } catch (err) {
      createStatus.textContent = t("oui.error", { msg: err.message ?? err });
      createConfirmBtn.disabled = false;
    }
  });
  createForm.appendChild(nameInput);
  createForm.appendChild(wrapWithPasswordToggle(passInput));
  if (合言葉フレンドランク戦を作れる) {
    createForm.appendChild(rankedRow);
    createForm.appendChild(rankedNote);
  }
  createForm.appendChild(createStatus);
  createForm.appendChild(createConfirmBtn);
  leftCol.appendChild(createForm);

  // 「参加できる部屋」セクションの見出し（ユーザー要望「参加できる部屋／観戦できる対局が
  // まず分かれていた方が良い」）。区切り線＋太字の見出しで観戦セクションと明確に分ける。
  // リアルタイム更新（onRosterChange/部屋一覧の購読）になったため「🔄 更新」ボタンは撤去した。
  // 右カラム（参加できる部屋＋観戦できる対局）。2カラム時は左の作成セクションと分ける上の
  // 区切り線は不要なので、右カラム先頭の見出しからは border-top を外す。
  const listLabel = document.createElement("div");
  listLabel.className = "online-section-title is-first";
  listLabel.dataset.eyebrow = "JOIN";
  listLabel.textContent = t("oui.L786");
  rightCol.appendChild(listLabel);

  const listStatus = document.createElement("div");
  listStatus.className = "online-note"; // 【#648】色は CSS が継ぐ（教訓15）
  rightCol.appendChild(listStatus);

  const listContainer = document.createElement("div");
  rightCol.appendChild(listContainer);

  try {
    const rooms = await listOpenRooms();
    if (myGeneration !== renderGeneration) return;
    if (rooms.length === 0) {
      listStatus.textContent = t("oui.L800");
    } else {
      for (const room of rooms) listContainer.appendChild(buildRoomRow(room));
    }
  } catch (err) {
    listStatus.textContent = t("oui.listFailed", { msg: err.message ?? err });
  }

  // 「部屋コードで参加」（合言葉フレンドランク戦の復活で再追加）。ランク戦の私的部屋は
  // 公開ロビー（so7_games_list, not is_ranked）に出ないため、相手から共有された部屋コードで
  // 参加する経路が必要。通常の部屋にも使える（パスワード付き部屋も、下のパスワード欄で参加可）。
  // 🔴【#682】既定では出さない（上の 部屋コードで参加できる を参照）。
  if (部屋コードで参加できる) {
  const codeJoinLabel = document.createElement("div");
  codeJoinLabel.className = "online-section-title";
  codeJoinLabel.dataset.eyebrow = "ROOM CODE";
  codeJoinLabel.textContent = t("oui.L813");
  rightCol.appendChild(codeJoinLabel);
  const codeJoinForm = document.createElement("div");
  const codeInput = textInput(t("oui.L816"));
  codeInput.maxLength = 6;
  codeInput.style.textTransform = "uppercase";
  const codePassInput = textInput(t("oui.L819"));
  codePassInput.type = "password";
  const codeJoinStatus = document.createElement("div");
  codeJoinStatus.className = "online-note";
  const codeJoinBtn = textButton(t("oui.L823"));
  codeJoinBtn.className = (codeJoinBtn.className || "") + " online-second-btn online-col-end";
  codeJoinBtn.style.cssText = "display: block; width: 100%; box-sizing: border-box;";
  codeJoinBtn.addEventListener("click", async () => {
    const code = (codeInput.value || "").trim().toUpperCase();
    if (!code) { codeJoinStatus.textContent = t("oui.L827"); return; }
    codeJoinBtn.disabled = true;
    codeJoinStatus.textContent = t("oui.L829");
    try {
      await joinRoom(code, codePassInput.value || null);
      setSavedRoomPassword(code, codePassInput.value || null);
      history.replaceState(null, "", `?room=${code}`);
      await renderPanelContent();
    } catch (err) {
      if (err?.code === ROOM_FULL_ERROR && (await offerSpectateInstead(code))) return;
      const msg = /invalid_password/.test(err?.message || "") ? t("oui.L836")
        : /foreign key|not.*found|does not exist/i.test(err?.message || "") ? t("oui.L837")
        : t("oui.joinFailed", { msg: err.message ?? err });
      codeJoinStatus.textContent = msg;
      codeJoinBtn.disabled = false;
    }
  });
  codeJoinForm.appendChild(codeInput);
  codeJoinForm.appendChild(wrapWithPasswordToggle(codePassInput));
  codeJoinForm.appendChild(codeJoinStatus);
  codeJoinForm.appendChild(codeJoinBtn);
  rightCol.appendChild(codeJoinForm);
  }

  // --- 観戦（進行中の対局を後から見る、ユーザー要望） ---
  // 「参加できる部屋」とはっきり分けるため、区切り線＋太字見出しの独立セクションにする。
  const specLabel = document.createElement("div");
  specLabel.className = "online-section-title";
  specLabel.dataset.eyebrow = "WATCH";
  specLabel.textContent = t("oui.L854");
  // 🔴【#648 の続き】観戦は「作る／入る」の対から外して、**2列の下の帯**へ置く。
  //   右の列に3つ積むと、左（1つ）と釣り合わず、下端も揃わない＝「しっくりこない」の正体。
  const watchWrap = document.createElement("div");
  watchWrap.className = "online-watch-row";
  contentEl.appendChild(watchWrap);
  watchWrap.appendChild(specLabel);

  // 見え方モード（公開＝手札等は見えない / すべて＝全手札も丸見えのgod-view）。
  const specModeRow = document.createElement("label");
  specModeRow.className = "online-check-row"; // 【#648】色は CSS が継ぐ
  const specAllCheckbox = document.createElement("input");
  specAllCheckbox.type = "checkbox";
  const specModeText = document.createElement("span");
  specModeText.textContent = t("oui.L863");
  specModeRow.appendChild(specAllCheckbox);
  specModeRow.appendChild(specModeText);
  watchWrap.appendChild(specModeRow);

  const specStatus = document.createElement("div");
  specStatus.style.cssText = "font-size: 0.8rem; color: #94a3b8; min-height: 1.2em;";
  watchWrap.appendChild(specStatus);
  const specContainer = document.createElement("div");
  watchWrap.appendChild(specContainer);

  try {
    const games = await listSpectatableGames();
    if (myGeneration !== renderGeneration) return;
    if (games.length === 0) {
      specStatus.textContent = t("oui.L878");
    } else {
      for (const g of games) {
        const specRowEl = document.createElement("div");
        specRowEl.className = "online-watch-item";
        specRowEl.style.cssText =
          "display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.3rem 0; border-top: 1px solid rgba(148,163,184,0.15);";
        const info = document.createElement("span");
        info.style.cssText = "font-size: 0.82rem; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;";
        info.textContent = t("oui.watchRow", { name: g.name || t("oui.unnamedRoom"), n: g.member_count, lock: "" });
        if (g.has_password) info.append(iconEl("lock"));
        const watchBtn = document.createElement("button");
        watchBtn.type = "button";
        watchBtn.textContent = t("oui.L889");
        watchBtn.style.cssText =
          "flex: 0 0 auto; font-size: 0.78rem; padding: 0.2rem 0.6rem; background: #0e7490; color: #fff; border: none; border-radius: 0.3rem; cursor: pointer;";
        watchBtn.addEventListener("click", async () => {
          watchBtn.disabled = true;
          try {
            await spectateGame(g.id, specAllCheckbox.checked ? "all" : "public");
            closePanel();
          } catch (err) {
            alert(t("oui.watchFailed", { msg: err.message ?? err }));
            watchBtn.disabled = false;
          }
        });
        specRowEl.appendChild(info);
        specRowEl.appendChild(watchBtn);
        specContainer.appendChild(specRowEl);
      }
    }
  } catch (err) {
    specStatus.textContent = t("oui.watchListFailed", { msg: err.message ?? err });
  }

  // ユーザー要望でこの部屋パネルからは「ログアウト」を撤去（用途が分かりづらく場違いなため）。
  // 別アカウントに切り替えたい等でログアウトしたい場合はタイトル画面（opening-screen.js）の
  // ログイン欄から行える。
}

// renderRoomChoice同様、内部のawait（getRoomName/getMemberCount）の間に新しい世代の
// 呼び出しが割り込むケースに備え、myGenerationを都度チェックする（詳しい経緯は
// renderRoomChoiceのコメント参照）。
// 【注意】この関数は現在どこからも呼ばれていない（死んだコード）。ロビー刷新で、部屋に
// 入っている時は renderPanelContent がパネルを閉じて openLobbyModal へ切り替えるようになり、
// この「部屋の待機画面」は表示経路を失った。将来また出したくなった時のために残してある
// （2026-09-05に、英語化の一括置換で壊れていた4箇所を直したうえで確認）。
async function renderRoomStatus(gameId, myGeneration) {
  const mySeat = getMySeat();
  let roomName = t("oui.L730");
  try {
    roomName = await getRoomName(gameId);
  } catch (err) {
    // 名前が取れなくても部屋自体は表示・操作できるようにしておく
  }
  let isRanked = false;
  try {
    isRanked = await getRoomIsRanked(gameId);
  } catch (err) {
    // is_rankedが取れなくても通常部屋として扱う（安全側）
  }
  if (myGeneration !== renderGeneration) return;

  const title = document.createElement("div");
  title.style.cssText = "font-weight: bold; margin-bottom: 0.4rem;";
  title.textContent = mySeat
    ? t("oui.roomHeader", { name: roomName, seat: mySeat })
    : t("oui.roomHeaderNoSeat", { name: roomName });
  contentEl.appendChild(title);

  if (isRanked) {
    const rankedBanner = document.createElement("div");
    rankedBanner.style.cssText =
      "font-size: 0.82rem; font-weight: bold; color: #ffe08a; background: rgba(255,215,120,0.12); " +
      "border: 1px solid rgba(255,215,120,0.4); border-radius: 0.4rem; padding: 0.4rem 0.5rem; margin-bottom: 0.4rem; text-align: center;";
    rankedBanner.textContent = t("oui.L945");
    contentEl.appendChild(rankedBanner);
  }

  const codeHint = document.createElement("div");
  codeHint.style.cssText = "font-size: 0.75rem; color: #94a3b8; margin-bottom: 0.4rem;";
  codeHint.textContent = t("oui.roomCode", { code: gameId });
  contentEl.appendChild(codeHint);

  let count = 0;
  try {
    count = await getMemberCount(gameId);
  } catch (err) {
    // 人数取得に失敗しても部屋自体からは出られるようにしておく
  }
  if (myGeneration !== renderGeneration) return;
  const countEl = document.createElement("div");
  countEl.style.cssText = "font-size: 0.85rem; margin-bottom: 0.6rem;";
  countEl.textContent = mySeat
    ? t("oui.members", { n: count })
    : t("oui.membersRandomSeat", { n: count });
  contentEl.appendChild(countEl);

  const shareHint = document.createElement("div");
  shareHint.style.cssText = "font-size: 0.75rem; color: #94a3b8; margin-bottom: 0.6rem;";
  shareHint.textContent = isRanked
    ? t("oui.shareCode", { code: gameId })
    : t("oui.L972");
  contentEl.appendChild(shareHint);

  // サーバーはパスワードのハッシュしか持たないため、これは「このブラウザで実際に部屋を
  // 作成した時に入力した値」をlocalStorageから引いているだけ（他端末では表示できない）。
  const savedPassword = getSavedRoomPassword(gameId);
  if (savedPassword) {
    contentEl.appendChild(buildPasswordDisplayRow(savedPassword));
  }

  // ユーザー要望「部屋を作ったら『対戦相手を待っています』が画面に出て、公式Discordを
  // 開くボタンも並べたい。2人以上揃ったら『ゲームを開始する（現在●名）』というボタンに
  // 変わり、入室メンバー誰でも押せる」への対応。まだ座席が無い（＝この部屋でゲームが
  // 始まっていない）全員に表示する。入室・退室はonline.jsのonRosterChange経由でこの
  // パネルが開いている間だけリアルタイムに再描画されるため、人数表示・ボタンの切り替わりも
  // 相手側の操作を待たずその場で反映される。
  if (!mySeat) {
    // ユーザー要望「プレイヤー待機中のBGMを追加しました」への対応。まだ座席が無い
    // （＝この部屋でゲームが始まっていない）間、常にこの分岐を通るためここで再生する。
    // playWaitingBgm()自体が「既に再生中なら再スタートしない」ガードを持つため、
    // このパネルがonRosterChange等で何度再描画されても音が飛ぶことはない。
    playWaitingBgm();

    const waitingBox = document.createElement("div");
    waitingBox.style.cssText =
      "text-align: center; padding: 0.8rem 0.5rem; margin-bottom: 0.6rem; " +
      "background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(148, 163, 184, 0.25); border-radius: 0.4rem;";

    if (count < 2) {
      const waitingText = document.createElement("div");
      waitingText.style.cssText = "font-weight: bold; margin-bottom: 0.6rem;";
      waitingText.textContent = t("oui.L1003");
      waitingBox.appendChild(waitingText);
    } else if (isRanked) {
      // 合言葉フレンドランク戦。ルールはマッチメイクのランク戦と同じで固定
      // （タイマー・マイデッキ戦・白黒あり・ブースト 全ON・自動処理必須）。設定の選択肢は
      // 出さず、2〜4人の時に開始できる（得点計算は2〜4人対応＝続き188。順位はロック色数）。
      if (count >= 2 && count <= 4) {
        const readyText = document.createElement("div");
        readyText.style.cssText = "font-weight: bold; margin-bottom: 0.5rem;";
        readyText.textContent = t("oui.rankedReady", { n: count });
        waitingBox.appendChild(readyText);
        const rulesNote = document.createElement("div");
        rulesNote.style.cssText = "font-size: 0.76rem; color: #cbd5e1; margin-bottom: 0.6rem; line-height: 1.4;";
        setFoldText(rulesNote, t("oui.L1016"));
        waitingBox.appendChild(rulesNote);
        const startBtn = textButton(t("oui.rankedStart", { n: count }));
        startBtn.style.cssText = "display: block; width: 100%; box-sizing: border-box;";
        startBtn.addEventListener("click", async () => {
          startBtn.disabled = true;
          try {
            // ランク戦の固定ルール（ユーザー決定2026-08-17）: タイマー・マイデッキ戦・白黒カード・
            // ブーストを全てON。myDeckMode:true かつ skipDeckSelection を渡さないので、開始時に
            // 各プレイヤーへデッキ選択オーバーレイが出る（runDeckSelectionPhase）。
            await startGame(gameId, {
              timerEnabled: true,
              includeBlackWhite: true,
              boost: true,
              myDeckMode: true,
              pseudoCpuModeEnabled: false,
              // 🔴【2026-11-10】**ランク戦は必ずリメイク。**
              //   それまで cardSet を渡していなかったので、startGame は端末の設定
              //   （getCardSet()＝管理者がホームのテストモードで選んだもの）に落ちていた。
              //   ⇒ 管理者が 0th拡張 のままランク戦を始めると**そのセットで始まっていた**。
              // 🔴【続き861】**サーバーが投票で決めたセット**を使う。取れなければ（SQLがまだ・
              //   通信が失敗・投票の結果が空）**必ずリメイク**＝上の決め打ちと同じ所に落ちる。
              cardSet: (await getRankedCardSet(gameId)) || CARD_SETS.REMAKE,
            });
            closePanel();
          } catch (err) {
            alert(err.message ?? String(err));
            startBtn.disabled = false;
          }
        });
        waitingBox.appendChild(startBtn);
      } else {
        // 5人以上いる。ランク戦は2〜4人対戦なので開始できない。
        const tooManyText = document.createElement("div");
        tooManyText.style.cssText = "font-weight: bold; margin-bottom: 0.4rem; color: #fca5a5;";
        tooManyText.textContent = t("oui.rankedNeedPlayers", { n: count });
        waitingBox.appendChild(tooManyText);
        const tooManyNote = document.createElement("div");
        tooManyNote.style.cssText = "font-size: 0.76rem; color: #cbd5e1;";
        tooManyNote.textContent = t("oui.L1048");
        waitingBox.appendChild(tooManyNote);
      }
    } else {
      // ターンタイマーを使うかどうか。ここで決めた値が対局全体で固定される
      // （src/online.jsのstartGame()参照、不公平にならないよう対局中は変更できない）。
      // デフォルトはON——管理者モードの中まで潜らないと有効化できないと気づかれにくい、
      // というユーザー報告への対応。
      const timerRow = document.createElement("label");
      timerRow.style.cssText =
        "display: flex; align-items: center; gap: 0.4rem; cursor: pointer; margin-bottom: 0.5rem; font-size: 0.85rem; text-align: left;";
      const timerCheckbox = document.createElement("input");
      timerCheckbox.type = "checkbox";
      timerCheckbox.checked = pendingRoomTimerEnabled;
      timerCheckbox.addEventListener("change", () => {
        pendingRoomTimerEnabled = timerCheckbox.checked;
      });
      const timerLabel = document.createElement("span");
      timerLabel.textContent = t("oui.L1066");
      timerRow.appendChild(timerCheckbox);
      timerRow.appendChild(timerLabel);
      waitingBox.appendChild(timerRow);

      // ユーザー要望（続き97）「『ゲームを開始する』の時に『無色カードを含める』的な
      // チェックを追加。デフォは含めない」。ローカルモードのセットアップウィザード
      // （game-setup.js）・クイックスタート（quick-start.js）には既にあった設定だが、
      // オンラインの部屋作成フローにはチェックボックス自体が無く、startGame()の
      // includeBlackWhite引数を渡していなかったため常にデフォルト値(false)のまま
      // 固定されていた（結果的に「常に無色なし」にはなっていたが、有りを選ぶ手段が
      // 無かった）。
      const bwRow = document.createElement("label");
      bwRow.style.cssText =
        "display: flex; align-items: center; gap: 0.4rem; cursor: pointer; margin-bottom: 0.5rem; font-size: 0.85rem; text-align: left;";
      const bwCheckbox = document.createElement("input");
      bwCheckbox.type = "checkbox";
      bwCheckbox.checked = pendingRoomIncludeBlackWhite;
      bwCheckbox.addEventListener("change", () => {
        pendingRoomIncludeBlackWhite = bwCheckbox.checked;
      });
      const bwLabel = document.createElement("span");
      bwLabel.textContent = t("oui.L1088");
      bwRow.appendChild(bwCheckbox);
      bwRow.appendChild(bwLabel);
      waitingBox.appendChild(bwRow);

      // ユーザー要望（続き101）「疑似CPUモードを開始しても相手に反映されないので、
      // ゲーム開始ボタンを押す時に疑似CPUモードにチェックを入れるのはどう？」。
      // 続き98の「対局中にRealtime Broadcastで伝える」設計が実機テストで信頼できないと
      // 判明したため、timerEnabled/includeBlackWhiteと同じ「開始ボタンを押した瞬間の
      // 設定を対局全体の固定値としてサーバーに同期する」確実な仕組みに変更した。
      // 疑似CPUモードのチェックは管理者モードで表示ONの時だけ出す（既定は非表示。ユーザー要望2026-08-08）。
      if (isLobbyPseudoCpuToggleVisible()) {
        const pseudoCpuRow = document.createElement("label");
        pseudoCpuRow.style.cssText =
          "display: flex; align-items: center; gap: 0.4rem; cursor: pointer; margin-bottom: 0.5rem; font-size: 0.85rem; text-align: left;";
        const pseudoCpuCheckbox = document.createElement("input");
        pseudoCpuCheckbox.type = "checkbox";
        pseudoCpuCheckbox.checked = pendingRoomPseudoCpuModeEnabled;
        pseudoCpuCheckbox.addEventListener("change", () => {
          pendingRoomPseudoCpuModeEnabled = pseudoCpuCheckbox.checked;
        });
        const pseudoCpuLabel = document.createElement("span");
        pseudoCpuLabel.textContent = t("oui.L275");
        pseudoCpuRow.appendChild(pseudoCpuCheckbox);
        pseudoCpuRow.appendChild(pseudoCpuLabel);
        waitingBox.appendChild(pseudoCpuRow);
      }

      // ブーストモード（ユーザー要望）。timerEnabled/includeBlackWhiteと同じく「開始ボタンを
      // 押した瞬間の設定を対局全体の固定値としてサーバー(BOOTSTRAP_GAME)へ送る」方式。
      const boostRow = document.createElement("label");
      boostRow.style.cssText =
        "display: flex; align-items: center; gap: 0.4rem; cursor: pointer; margin-bottom: 0.5rem; font-size: 0.85rem; text-align: left;";
      const boostCheckbox = document.createElement("input");
      boostCheckbox.type = "checkbox";
      boostCheckbox.checked = pendingRoomBoost;
      boostCheckbox.addEventListener("change", () => {
        pendingRoomBoost = boostCheckbox.checked;
      });
      const boostLabel = document.createElement("span");
      boostLabel.textContent = t("oui.L1128");
      boostRow.appendChild(boostCheckbox);
      boostRow.appendChild(boostLabel);
      waitingBox.appendChild(boostRow);

      // 【2026-11-10】管理者だけ、この部屋で使うカードのセットを選べる（ロビーと同じ部品）。
      const 選ぶ2 = buildRoomCardSetChooser();
      if (選ぶ2) waitingBox.appendChild(選ぶ2);
      const startBtn = textButton(t("oui.startGame", { n: count }));
      // ログインパネルのボタン（renderLoginForm）と同じ理由で、display:blockを明示しないと
      // .header-tool-buttonの既定表示(inline-block)のせいで横並びになってしまう
      // （ユーザー報告のスクリーンショットで確認）。
      startBtn.style.cssText = "display: block; width: 100%; box-sizing: border-box;";
      startBtn.addEventListener("click", async () => {
        startBtn.disabled = true;
        try {
          await startGame(gameId, {
            timerEnabled: timerCheckbox.checked,
            includeBlackWhite: bwCheckbox.checked,
            pseudoCpuModeEnabled: pseudoCpuCheckbox.checked,
            boost: boostCheckbox.checked,
            cardSet: roomCardSet(), // 【2026-11-10】この部屋のセット（管理者が選べる）
          });
          closePanel();
        } catch (err) {
          alert(err.message ?? String(err));
          startBtn.disabled = false;
        }
      });
      waitingBox.appendChild(startBtn);
    }

    const discordBtn = textButton(t("oui.L1156"));
    discordBtn.style.cssText = "display: block; width: 100%; box-sizing: border-box; margin-top: 0.5rem;";
    discordBtn.addEventListener("click", () => {
      window.open(OFFICIAL_DISCORD_URL, "_blank", "noopener,noreferrer");
    });
    waitingBox.appendChild(discordBtn);

    contentEl.appendChild(waitingBox);
  }

  const leaveBtn = textButton(t("oui.L339"));
  leaveBtn.style.cssText = "display: block; width: 100%; box-sizing: border-box;";
  leaveBtn.addEventListener("click", () => {
    leaveGame();
    stopWaitingBgm();
    setSavedRoomPassword(gameId, null);
    history.replaceState(null, "", location.pathname);
    // ユーザー要望「『この部屋を離れる』を押したら、また『オンラインで続ける』を
    // 押した時に出る画面に戻るようにしたい」への対応。以前はパネルごと閉じて
    // いたため、盤面がローカルのテストモード表示へ戻ってしまっていた。
    // leaveGame()でcurrentGameIdがnullに戻っているため、renderPanelContent()を
    // 呼び直せば自動的に部屋一覧（renderRoomChoice）が表示される。
    renderPanelContent();
  });
  contentEl.appendChild(leaveBtn);
}

export function openOnlinePanel() {
  onlineIntentActive = true;
  if (panelEl) return;
  backdropEl = createBackdrop(closePanel, { dim: true, zIndex: 10001 });
  panelEl = document.createElement("div");
  // ユーザー報告（続き92）「部屋を作るモーダルがスマホで小さい」への対応で、位置指定を
  // このinline styleからstyle.cssの#online-panelルールへ移した（victory-modal等、他の
  // 画面中央モーダルと同じ構成に揃える）。inline styleのまま残すと、後で追加する
  // body.is-phone-device #online-panel { transform: ... }（--center-modal-scale-phone
  // 一括調整グループへの合流）がinline styleに負けて効かなくなるため。
  panelEl.id = "online-panel";
  panelEl.appendChild(createModalCloseX(closePanel));
  // 「ホームに戻る」ボタン（ユーザー要望2026-08-10）。パネルを閉じてホーム画面へ戻る。
  // openHomeScreenは冪等（既に開いていれば何もしない）なので、背後にホームが残っていても二重表示しない。
  const homeBtn = document.createElement("button");
  homeBtn.id = "online-panel-home-btn";
  homeBtn.type = "button";
  homeBtn.textContent = t("oui.L1200");
  homeBtn.addEventListener("click", () => {
    // 【続き1206】対戦中・マイページから開いた時は、その場へ戻る（前の ✕ と同じ）。
    const その場へ = isUiV2() && (Boolean(getState().turnPlayer) || document.getElementById("profile-page"));
    closePanel();
    if (その場へ) return;
    openHomeScreen();
  });
  panelEl.appendChild(homeBtn);
  contentEl = document.createElement("div");
  panelEl.appendChild(contentEl);
  if (isUiV2()) {
    // 【続き1206】ホームと同じ荒野のページにする。戻る所は左上の1つだけ（✕ は出さない）。
    panelEl.querySelector(".modal-close-x")?.remove();
    contentEl.className = "om-content";
    const 題 = document.createElement("div");
    題.textContent = t("home.tile.friendly");
    homeBtn.textContent = t("chg.back");
    dressPageWorld(panelEl, { キューブ: 1, 戻る: homeBtn, 題, 添え書き: t("oui.pageSub") });
  }
  document.body.appendChild(backdropEl);
  document.body.appendChild(panelEl);
  renderPanelContent();
  // ユーザー要望「リアルタイムで作成された部屋が表示されるようにしたい」（続き65）。
  // まだどの部屋にも入っていない間はonRosterChange（特定の部屋のbroadcast）が使えない
  // ため、so7_gamesテーブル全体のPostgres Changesを購読し、変化のたびに一覧を含む
  // パネルを再描画する（renderPanelContentは現在の画面がroom-choiceでなければ実質
  // 無害に他の画面を再描画するだけなので、常に呼んで問題ない）。
  unsubscribeOpenRooms = subscribeToOpenRoomsChanges(() => {
    if (panelEl) renderPanelContent();
  });
  // isOnlineIntentActive()を見ているmain.js側の盤面表示（B/C/Dのダミーアバター・
  // セットアップボタン等をローカル専用として隠す判定）を、部屋を選ぶ前のこの時点から
  // 即座に反映させる（state.js自体は変化していないが、盤面側の再描画を強制する）。
  notifyListeners();
}

// マジックリンクのリンクを踏んで戻ってきた時など、ログイン状態が変わったら
// 開いているパネルの中身を更新する。main.jsの起動時に1回呼ぶ。
export function initOnlineUi() {
  onAuthChange(() => {
    if (panelEl) renderPanelContent();
  });

  // ユーザー要望「誰かが部屋に入ってきたら（相手側の他の操作を待たずに）リアルタイムで
  // 待機人数・『ゲームを開始する』ボタンに反映してほしい」への対応。online.js側で
  // 入室・退室・名前変更等のたびに発火する専用の通知（onRosterChange、notifyListeners()
  // より粒度が細かく盤面の駒移動等では発火しない）を購読し、パネルが開いている間だけ
  // 中身を最新化する。
  onRosterChange(() => {
    if (panelEl) renderPanelContent();
  });

  // 誰か1人が「ゲームを開始する」を押した瞬間、他の全クライアントでも部屋モーダルを
  // 自動で閉じる。turnPlayerがnull→非nullに変わった瞬間だけを検知する（離脱→再度別の
  // 部屋に入り直した時にturnPlayerがまたnullに戻るので、そのたびに再度検知できる）。
  let wasGameStarted = false;
  subscribe(() => {
    const started = Boolean(getState().turnPlayer);
    if (started && !wasGameStarted && isOnlineMode() && panelEl) {
      closePanel();
    }
    wasGameStarted = started;
  });
}
