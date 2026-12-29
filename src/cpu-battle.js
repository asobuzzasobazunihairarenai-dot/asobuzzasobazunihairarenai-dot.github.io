// ローカル1人用「CPU戦」。新しいAIは書かず、既存の「疑似CPUモード」（合法手をランダムに
// 選ぶ自動プレイ。performPriorityTimeoutAutoAction）をそのまま“CPU戦”として表に出す薄い
// ラッパー。あなた(A)対CPU(C)の2人対戦をローカルで開始し、C席を疑似CPU（＝自分以外）に
// 設定するだけで、C席がムーブ・ロック・ハンド・各種選択・接触まで自動で進む。
//
// 仕組み上の要点:
// - ローカルモードでは getSelfSeat()==="A" 固定。疑似CPUの対象は「自分以外」なので、
//   includeSelf=false のままで C 席だけが自動化される（A は今まで通り手動）。
// - 疑似CPUの自動プレイはターンタイマーの tick に乗って駆動される（turn-timer.js の
//   tick() は isTurnTimerEnabled() が false だと早期 return する）。よってタイマーを
//   有効化する。あなた(A)側が時間切れで急かされないよう、基本時間は長めに設定する
//   （疑似CPU対象=C はこの値ではなく getPseudoCpuDeadlineMs() を使うため影響しない）。
// - 2人対戦の座席は game-setup.js の AUTO_SEATS_BY_COUNT[2] = ["A","C"]。

import {
  setPseudoCpuModeEnabled,
  setPseudoCpuIncludeSelf,
  setPseudoCpuDeadlineMs,
  setTurnTimerEnabled,
  setRopeBaseSeconds,
  setRopeBaseOverride,
} from "./admin.js";
import { quickStart } from "./game-setup.js";
import { setPlayerName, setPlayerAvatar, ENTRUSTED_AVATAR, changeIdentitiesTogether } from "./player-identity.js";
import { setAutoProcessingEnabled } from "./card-effect-engine.js";
import {
  setCpuBattleActive,
  setSeatLoadout,
  setCurrentCpuRank,
  clearSeatLoadouts,
  takePendingDeckLook,
  getCpuPlayerCount,
  isCpuBlackWhiteEnabled,
  isCpuBoostEnabled,
  isCpuMyDeckEnabled,
  isCpuSelfTimerEnabled,
  setCpuSelfTimerEnabled,
  isCpuBattleActive,
} from "./cpu-battle-state.js";
// 【#626】右下のタイマーボタンから、CPU戦のタイマーをその場で切れるようにする。
import { registerLocalTimerToggle } from "./timer-toggle.js";
import { resetGame, setupMyDeckMode, applySeatNoir, adoptSavedState } from "./state.js";
// 🔴【続き883】ノワールのお試し（期間限定）。期間と「聞くべきか」はあちらが持つ。
import { shouldOfferNoir, buildNoirPicture, NOIR_TRIAL_UNTIL } from "./noir-trial.js";
import { showConfirmModal } from "./ui-helpers.js";
import { t } from "./ui-text.js";
import { logAction } from "./action-log.js";
// マイデッキ戦（本気エイドス戦）用。my-deck.jsはcards-data.jsだけに依存する葉モジュールなので
// ここから安全にimportできる（online.js等は経由しない）。
import { getSelectedDeckId, getDeckById, makeRandomDeck } from "./my-deck.js";
import { lockCardSetForGame } from "./card-set.js"; // 【#927・続き951】この対局で使う版を決める

const CPU_SEAT = "C"; // 2人対戦の相手席（AUTO_SEATS_BY_COUNT[2] = ["A","C"]）

// CPU戦のプレイ人数ごとの座席（game-setup.js の AUTO_SEATS_BY_COUNT と一致）。あなた=A、残りがCPU。
const SEATS_BY_COUNT = { 2: ["A", "C"], 3: ["A", "B", "C"], 4: ["A", "B", "C", "D"] };
// 全座席（人数を切り替えても前回のCPU席の名前/アバターが残らないよう、後始末で全部を戻すのに使う）。
const ALL_SEATS = ["A", "B", "C", "D"];
// count人対戦のCPU座席（A以外）を返す。
function cpuSeatsFor(count) {
  const seats = SEATS_BY_COUNT[count] || SEATS_BY_COUNT[2];
  return seats.filter((s) => s !== "A");
}

// CPUの思考時間（＝疑似CPU対象席の基本時間）。短すぎると演出を読む前に次々進んでしまうため、
// 手が見える程度の間を置く。
const CPU_THINK_MS = 1300;
// あなた(A)側の基本時間。実質“急かされない”ようにするための長め設定（15分）。
const HUMAN_BASE_SECONDS = 900;

// 「自分にも持ち時間を付ける」設定から基本時間を決める。**式はここ1か所だけ**にする
// （#586: 入/切のどちらでも必ず書き直す。2か所に書くと片方を直して食い違う）。
function applyCpuSelfTimerBase() {
  setRopeBaseOverride(isCpuSelfTimerEnabled() ? null : HUMAN_BASE_SECONDS);
}

// オープニング画面の「CPU戦」ボタンから呼ぶ。設定を整え、盤面を空にして（オープニングの
// 裏で）準備する。この後に呼び出し側が close() で盤面を見せ、続けて runCpuBattleSetup() を
// 呼ぶ——そうすると空の盤面の上でセットアップ演出（ファースト配布→盤面配置）が実際に見える。
export async function startCpuBattle(count = getCpuPlayerCount()) {
  // このセッションを「CPU戦」として印を付ける。これが立っている間、ローカルでは自分(A)の番
  // だけでなくCPU席の番も自動処理（フェイズ進行＋自動アクション）で駆動される
  // （phase-automation.js / main.js の getAutoDriveSeat 参照）。
  setCpuBattleActive(true);
  // CPU戦の間だけ、右上の「🎲 セットアップ」ウィザードのボタン／パネルをCSSで隠す
  // （ユーザー要望2026-08-07: CPU対戦時は不要）。オンライン時の非表示と同じ仕組み。
  document.body.classList.add("cpu-battle-mode");
  // A以外の全座席（人数に応じて C / B,C / B,C,D）を疑似CPU（自分以外）で自動化。A は手動のまま。
  setPseudoCpuModeEnabled(true);
  setPseudoCpuIncludeSelf(false);
  setPseudoCpuDeadlineMs(CPU_THINK_MS);
  // フェイズ自動進行が前提（CPUの番を自動で流すため）。既定でONだが念のため明示的に有効化する。
  setAutoProcessingEnabled(true);
  // 疑似CPUの自動プレイはタイマー tick で駆動されるため、タイマーを有効化する。
  setTurnTimerEnabled(true);
  // あなた(A)は時間切れで急かされないよう基本時間を長めに（CPU席はこの値を使わない）。
  // ただし「自分にも持ち時間を付ける」(isCpuSelfTimerEnabled)を選んでいる時は上書きしない
  // ——ここで15分にしてしまうと、免除を外しても実質時間切れが来ないため（ユーザー要望
  // 2026-09-09「タイマーあり（実質自分だけ）」）。管理者モードで設定した基本時間で回す。
  // 🔴【#586・2026-11-12】**入/切のどちらでも必ず書き直す。**
  //   以前は「切」の時だけ 900 秒を書いていたので、一度「切」で遊ぶとその値が残り、
  //   次に「入」にしても 15分 のままで**時間切れが永遠に来なかった**
  //   （報告「CPU戦の詳細設定のタイマーが効いていない」）。
  //   入の時は null ＝ 管理者モードのスライダーの値（既定30秒）で普通に回る。
  applyCpuSelfTimerBase();
  // 🔴【#626・2026-11-14】ユーザー提案「CPU戦でタイマーを適用している時、右下のタイマー
  //   ボタンを押して停止できるようにする？」。オンラインの切り替えは**相手の承認**が要るが、
  //   CPU戦には承認する相手がいない＝その場で切ってよい。
  //   ⚠ **上の1行とまったく同じ式で基本時間を書き直す**（2か所に別々の式を書くと必ずズレる
  //     ＝#586 で実際に起きた事故）。だから式を関数に括って両方から呼ぶ形にしてある。
  //   ⚠ 切り替えた設定はそのまま保存される（次のCPU戦もその設定で始まる）。
  registerLocalTimerToggle({
    isAvailable: () => isCpuBattleActive(),
    isOn: () => isCpuSelfTimerEnabled(),
    toggle: () => {
      setCpuSelfTimerEnabled(!isCpuSelfTimerEnabled());
      applyCpuSelfTimerBase();
    },
  });
  // 人数切替で前回のCPU席の名前/アバターが残らないよう、まず相手席（A以外）をクリアする。
  // 【重要】自分(A)は消さない——マイページ等で設定した自分の名前・アバターを保持する
  // （ユーザー報告「マイページで名前変更→CPU戦開始→プレイヤーAに戻る」の修正。ローカルCPU戦の
  // 自分は常に座席A）。
  const cpuSeats = cpuSeatsFor(count);
  changeIdentitiesTogether(() => {
  for (const seat of ALL_SEATS) {
    if (seat === "A") continue;
    setPlayerName(seat, "");
    setPlayerAvatar(seat, null);
  }
  cpuSeats.forEach((seat, i) => {
    // 相手席の表示名。1体なら「CPU」、複数なら「CPU 1」「CPU 2」…（tutorial-battle.js と同じ setPlayerName）。
    setPlayerName(seat, cpuSeats.length === 1 ? "CPU" : `CPU ${i + 1}`);
    // CPUのアバターは「（基本）託された者たち」＝基本7色アバターを、CPUのファーストカードの色に
    // 連動させる（ユーザー要望2026-08-09）。青年と同じセンチネル方式で、駒が配られ次第その色の
    // アバターへ描画時に解決される（player-identity.js entrustedPathForSeat）。
    setPlayerAvatar(seat, ENTRUSTED_AVATAR);
  });
  });
  // 前回の対戦のデッキ見た目オーバーライドが残らないようクリア（本気エイドス戦で座席ごとに
  // 設定→teardownで消すが、念のため開始時にも消す）。
  clearSeatLoadouts();
  // 起動時の既定盤面（テスト用に4人が座った状態）を空にしておく。こうすると close() で
  // 盤面を見せた瞬間に4人がちらつかず、空の盤面から配布演出を見せられる。
  resetGame();
}

// 【続き1231】途中だったCPU戦へ戻る（match-resume.js）。盤と、盤の外で覚えていた物を控え（match-save.js）から戻す。
// 盤を入れると、フェイズの進行（phase-automation.js の restorableTurnPhase）がそのフェイズの頭から始める。
export async function resumeCpuBattle(控え) {
  const { restoreMatchMemory, setResumingMatch } = await import("./match-save.js");
  setResumingMatch(true);
  try {
    await startCpuBattle(控え.state.activePlayers.length);
    changeIdentitiesTogether(() => {
      for (const [seat, 人] of Object.entries(控え.人)) {
        setPlayerName(seat, 人.name || "");
        setPlayerAvatar(seat, 人.avatar ?? null);
      }
    });
    for (const [seat, 装い] of Object.entries(控え.装い)) setSeatLoadout(seat, 装い);
    setCurrentCpuRank(控え.段, 控え.強さ);
    lockCardSetForGame(控え.版);
    restoreMatchMemory(控え);
    adoptSavedState(控え.state);
  } finally {
    setResumingMatch(false);
  }
}

// CPU戦を後始末する（eidos-story.jsのteardownStoryBattleを一般化した版）。ランク戦の
// 「待機中CPU練習」で、マッチ成立時にCPU練習を畳んでオンライン対局へ移る前に呼ぶ。
// 疑似CPU・タイマー・cpu-battle印を全て解除し、相手席の名前/アバターを戻し、盤面を空にする。
// オンライン対局はこの後 subscribeToGame の isOnlineMode/同期timer_config が権威になるので、
// ローカルのpseudoCpu/timerフラグを落としておけば練習のCPU駆動が対局に混入しない。
export async function teardownCpuBattle() {
  setCpuBattleActive(false);
  // 【#586】CPU戦用の基本時間の上書きを必ず外す。残すと、この後に作るオンラインの部屋へ
  //   15分がそのまま持ち込まれる（online.js が部屋を作る時に getRopeBaseSeconds() を送る）。
  setRopeBaseOverride(null);
  document.body.classList.remove("cpu-battle-mode");
  setPseudoCpuModeEnabled(false);
  setPseudoCpuIncludeSelf(false);
  setTurnTimerEnabled(false);
  clearSeatLoadouts();
  // 全CPU席（人数に依らず＝A以外）の名前/アバターを戻す。自分(A)は保持する（上記と同じ理由）。
  changeIdentitiesTogether(() => {
    for (const seat of ALL_SEATS) {
      if (seat === "A") continue;
      setPlayerName(seat, "");
      setPlayerAvatar(seat, null);
    }
  });
  resetGame(); // 練習の盤面を同期的に空にする
  // 🔴【#678・2026-11-15】**効果の途中で畳むと、選択モーダルやヒントが残る**
  //   （報告「ランク戦待機中のCPU練習を途中でやめてホームに戻ったら、『何もないマスを
  //   選択してください』モーダルがホームに出ちゃってる」）。ホームへ戻る経路には
  //   元から後片付けが在ったが、**CPU戦を畳む経路からは呼んでいなかった**。
  //   ⚠ 動的 import（main.js を静的に取り込むと、ここが起動の依存の輪に入る）。
  try {
    const { dismissAllInGameTransientUi } = await import("./main.js");
    dismissAllInGameTransientUi();
  } catch (err) {
    console.error("dismissAllInGameTransientUi failed", err);
  }
  try {
    const { forceCloseGateInvasionModal } = await import("./gate-invasion-modal.js");
    forceCloseGateInvasionModal();
  } catch (err) {
    /* 無ければ何もしない */
  }
  try {
    const { resetVictoryTracking } = await import("./victory.js");
    resetVictoryTracking(); // 練習で勝利していても、次にまた勝利演出が出るように記録をクリア
  } catch (err) {
    console.error("resetVictoryTracking failed", err);
  }
}

// 【#382】デッキを選ぶ画面を出して、確定した「解決済みデッキ」
// （{cards, firstColor, pieceSkinIndex, petIndex, cardBackSetIndex}）を返す。
// 1人用なのでカウントダウンは無し（durationSec: 0）＝好きなだけ選べる。「ホームへ」は
// 渡さない——通常のCPU戦では盤面がもう出ているので、ここから家に帰す意味が薄く、
// 出口は「選ぶ／おまかせ／新規作成」の3つで足りる。
async function askMyDeckForCpuBattle() {
  try {
    const mod = await import("./my-deck-select.js");
    if (mod.isDeckSelectOpen?.()) return null; // 既に開いているなら二重に出さない
    return await new Promise((resolve) => {
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        resolve(v);
      };
      mod.openDeckSelect({ durationSec: 0, 飛び込む: true, onResolved: (r) => finish(r ?? null) });
    });
  } catch (err) {
    console.error("openDeckSelect for CPU battle failed", err);
    return null; // 画面が出せなくても対局は始める（従来どおりの選び方へ落ちる）
  }
}

// オープニングを閉じて盤面を見せた「後」に呼ぶ。空の盤面の上で、2人対戦(A/C)のセットアップ
// を演出付き（quickStartのファースト配布・盤面配置アニメ）で実際に見せながら開始する。
export async function runCpuBattleSetup({
  noirSeat = null,
  noirBrands = false,
  // ユーザー要望2026-09-09「CPU戦でも 白黒あり／ブーストあり／マイデッキあり を選べるように」。
  // 既定はCPU戦モーダルで選んだ設定。物語のエイドス戦は myDeck を明示で渡してくるので、
  // そちらは今までどおりこの設定に左右されない。
  myDeck = isCpuMyDeckEnabled(),
  includeBlackWhite = isCpuBlackWhiteEnabled(),
  boost = isCpuBoostEnabled(),
  myDeckA = null,
  count = getCpuPlayerCount(),
  // 【#382】デッキを選ぶ画面を出すか。人が始めた対局では出す。スモークテスト（自己対戦）は
  // 誰も押さないので false を渡す。
  askDeck = true,
  // 🔴【#927・続き951】**この対局で使うカードの版**。渡さなければ端末の設定（ふだんのCPU戦）。
  //   報告「エイドスのマイデッキが旧0th拡張などのまだ一般公開されてないものが入ってる。
  //   エイドス戦は全て0thリメイクのカードのみでやろう！」——そのとおりだった。
  //   物語戦は白黒とブーストを明示で切ってあった（2026-10-16）のに、**版だけ渡し忘れていた**ので、
  //   管理者がホームで選んだ版（0th拡張・1st）がそのまま物語戦へ流れ込んでいた。
  //   ⚠ **ここで毎回決める**のが肝心——固定したまま解き忘れると、次のふつうのCPU戦まで
  //     その版で遊ばせてしまう（続き925 で段位の強さが持ち越した時と同じ形）。
  //     渡さない時は null＝端末の設定へ戻るので、**持ち越しようがない**。
  cardSet = null,
} = {}) {
  // noirSeat: エイドス物語戦で相手(C)のファースト・駒を黒(noir)にする（配布アニメーションの前に
  // 適用されるので最初から黒く見える）。通常のCPU戦ではnull（＝差し替えなし）。
  // noirBrands: 本気エイドス戦で、ノワールの両端スロットに「誘惑の黒の烙印」を置いて開始する。
  // myDeck: 本気エイドス戦でマイデッキ戦（マイデッキ戦.txt）を有効化する。
  // myDeckA: ユーザー要望2026-08-16「本気エイドス戦でもオンライン戦同様に、マイデッキを選ぶ
  //   ウィンドウを出し、ファースト（開始色）・駒スキン・ペット・裏面まで全部反映してほしい」。
  //   呼び出し側(eidos-story.js)がデッキ選択ウィンドウ(openDeckSelect)で確定した「解決済みデッキ」
  //   {cards, firstColor, pieceSkinIndex, petIndex, cardBackSetIndex} を渡す。無ければ従来通り
  //   「現在選択中のマイデッキ」→おまかせランダムにフォールバックする。
  //
  // 【#382・2026-10-07】ユーザー報告「CPU戦でマイデッキありでやってるけど、マイデッキ選べない」。
  // マイデッキ戦をONにしても**デッキを選ぶ画面が出ず**、「いま選択中のデッキ」か、無ければ
  // おまかせランダムで黙って始まっていた。選ぶ画面（openDeckSelect）を出していたのは
  // **本気エイドス戦とオンラインのランク戦だけ**で、通常のCPU戦だけが取り残されていた。
  //
  // ここ（runCpuBattleSetup）で出すのが肝: CPU戦の入口は複数ある（ホーム画面・オープニング・
  // 対局後パネル・ランク待機中の練習）ので、入口ごとに書くと必ずどれかを書き忘れる
  // （続き549・552・557・560 と同じ考え方＝入口を1か所にする）。配布（quickStart）より
  // 前でなければ開始色・駒スキン・裏面が反映できないので、必ずこの位置で聞く。
  // 🔴【#927・続き951】**いちばん最初に、この対局で使う版を決める。**
  //   デッキを選ぶ画面も山札を組む所も、どちらも `getCardSet()` を見るので、その前に決める。
  //   渡されていなければ null ＝ 端末の設定へ戻す（前の対局の固定を必ず解く）。
  lockCardSetForGame(cardSet);
  if (myDeck && !myDeckA && askDeck) {
    myDeckA = await askMyDeckForCpuBattle();
  }
  // まず A のデッキを確定する（開始色を quickStart へ渡す必要があるので配布前に決める）。
  let deckA = null;
  if (myDeck) {
    deckA = myDeckA && myDeckA.cards && Object.keys(myDeckA.cards).length > 0 ? myDeckA : null;
    if (!deckA) {
      const selId = getSelectedDeckId();
      const saved = selId ? getDeckById(selId) : null;
      deckA = saved?.cards && Object.keys(saved.cards).length > 0 ? saved : { cards: makeRandomDeck().cards };
    }
    // 選んだデッキの見た目（駒スキン・ペット・裏面）を A の座席へ一時オーバーライド（グローバル
    // 設定は汚さない。piece-skins/pet-skins/main.jsのcardBackImageForTokenが参照）。配布演出の前に
    // 設定しておくことで、最初の駒・裏面から正しい見た目になる。
    setSeatLoadout("A", {
      pieceSkinIndex: deckA.pieceSkinIndex,
      petIndex: deckA.petIndex,
      cardBackSetIndex: deckA.cardBackSetIndex,
      pieceDeco: deckA.pieceDeco,
      pieceTrail: deckA.pieceTrail,
    });
    takePendingDeckLook(); // オンライン用の預かり物は、ここでは使わない
  }
  // 開始色（ファーストカード）を A に反映（デッキに色があれば。おまかせデッキも resolveDeck で
  // ランダム色が確定しているので常に色が入る）。C はノワールへ差し替わるので指定しない。
  // 🔴 【2026-11-03】黒（ノワール）は**色としては配れない**。ファーストカードは「山から
  //   その色の札を探す」仕組みで、`first-noir` の色は "noir"＝7色のロックスロットに対応する
  //   番号が無く、そのまま渡すと置き先が -1 になって壊れる。
  //   ⇒ 既にある**エイドス物語戦と同じ道**（applySeatNoir＝セットアップ後に差し替える）へ回す。
  //   ⚠ そのため黒のデッキで遊ぶと seatCount が 2 になる（noirSeat 指定時の既存の決まり）。
  //   ⚠ **noirSeat には入れない。** あちらは「相手(C)がノワール＝エイドス物語戦」用で、
  //     人数が必ず2人に固定される（下の seatCount）。こちらは**自分(A)が黒**なだけなので、
  //     人数は選んだとおりのままにしたい。⇒ 別の変数で持って、quickStart の後に差し替える。
  const 黒のデッキ = deckA?.firstColor === "noir";
  const firstColors = deckA?.firstColor && !黒のデッキ ? { A: deckA.firstColor } : null;
  // 物語のエイドス戦（noirSeat が指定されている＝相手がノワール）は必ず2人。
  // 通常のCPU戦は count(2〜4)人——マイデッキ戦を選んでいても人数は減らさない。
  const seatCount = noirSeat ? 2 : count;
  await quickStart(seatCount, includeBlackWhite, boost, noirSeat, noirBrands, firstColors);
  // 【2026-11-03】管理者が黒（ノワール）のマイデッキを選んだ時は、セットアップが終わってから
  //   自分(A)のファースト・駒を黒へ差し替える（エイドス物語戦とまったく同じ仕組みを流用）。
  //   ⚠ 烙印（noirBrands）は付けない——あれはエイドス物語戦の演出。
  if (黒のデッキ) applySeatNoir("A", false);
  // 🔴【2026-11-28・続き883】**ノワールのお試し（期間限定）。**
  //   ユーザー案「ファーストカードが配られた後にモーダルを出し、ノワールを使用できるように」。
  //   ⚠ 聞くのは**ここ1か所**——CPU戦の入口は複数ある（ホーム・オープニング・対局後パネル・
  //     ランク待機中の練習）ので、入口ごとに書くと必ずどれかを書き忘れる（#382 と同じ考え方）。
  //   ⚠ **配った後**でなければ意味が無い（ファーストカードを差し替える仕掛けなので）。
  //   ⚠ 台本のある物語チュートリアル（noirSeat ＝相手がノワール）では聞かない。
  //   ⚠ 断っても何も起きない＝今までどおりの対局。
  //   🔴 **`askDeck` に繋ぐ**（＝「人が始めた対局か」の印。#382 でデッキを選ぶ画面のために
  //     作られたもので、注にも「スモークテスト（自己対戦）は**誰も押さないので false を渡す**」
  //     と書いてある）。繋がないと、**自動で回す対局がここで永久に止まる**
  //     ——実際、入れた直後の CI でスモークが止まった。
  if (askDeck && shouldOfferNoir({ 既に黒: 黒のデッキ, 台本: !!noirSeat })) {
    const はい = await showConfirmModal(t("noirTrial.body", { until: NOIR_TRIAL_UNTIL }), {
      見出し: t("noirTrial.title"),
      絵: buildNoirPicture(),
      はい: t("noirTrial.yes"),
      いいえ: t("noirTrial.no"),
      // 🔴【#873】**外側を押しても閉じない。** これから始まる対局の中身を決める問いなので、
      //   うっかり外を触って「このまま遊ぶ」へ流れると、気づかないまま別の対局になる。
      覆いで閉じない: true,
    });
    // 🔴 **選んだことを記録する**（お試しの目的が「意見を集めること」なので、
    //   不具合報告に『この対局はノワールだったか』が残っていないと読み解けない）。
    try { logAction("noir-trial", { chose: !!はい, until: NOIR_TRIAL_UNTIL }); } catch (err) { /* 記録は本筋ではない */ }
    if (はい) applySeatNoir("A", false);
  }
  if (myDeck && deckA) {
    // A: 確定したデッキ、C(エイドス): おまかせランダム（ユーザー合意: エイドスのデッキは一旦
    // ランダム）。cardsは{cardId:count}なので展開＋シャッフルして「一番上=末尾」のcardId配列に
    // してから setupMyDeckMode でパイルとして持たせる。
    // 相手側のデッキはおまかせランダム（ユーザー合意: 相手のデッキは一旦ランダム）。
    // 3人・4人戦でも全員ぶん配る——1席でも欠けるとその席だけマイデッキから引けない。
    const piles = { A: expandAndShuffleDeck(deckA.cards) };
    for (const seat of cpuSeatsFor(seatCount)) piles[seat] = expandAndShuffleDeck(makeRandomDeck().cards);
    setupMyDeckMode(piles);
  }
}

// {cardId:count} を、シャッフル済みの cardId 配列（末尾＝一番上）へ展開する。state.jsの内部
// shuffled()に相当する処理をここに小さく持つ（state.jsをmy-deck.jsに依存させないための分担）。
function expandAndShuffleDeck(cards) {
  const flat = [];
  for (const [cardId, count] of Object.entries(cards || {})) {
    for (let i = 0; i < count; i++) flat.push(cardId);
  }
  for (let i = flat.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [flat[i], flat[j]] = [flat[j], flat[i]];
  }
  return flat;
}
