// ホーム画面（続き73、ユーザー要望「HUERISE→タイトル画面→ホーム画面」）。
// オープニング画面でログインを終えた後、今までは直接「オンラインで続ける」パネル
// （部屋の作成/参加）へ進んでいたが、その手前にナビゲーションのハブとなる画面を
// 挟む。今回のスコープは「ハブ画面のみ先に（実装済みの2つは実際に開く、残りは
// 近日公開の見た目だけ）」——ユーザーが実装範囲を明示的に選んだ結果。
//
// 実装済み2枚（フレンドリーマッチ／ショップ）は、押すと既存のパネルをそのまま開く
// （online-ui.js/shop.jsの既存コード・見た目は一切変更しない）。それ以外の6枚は
// クリックしても何も始まらず、「近日公開」の軽いトースト表示だけを返す。

import { subscribe, getState } from "./state.js";
import { setIconLabel } from "./ui-icons.js";
import { t } from "./ui-text.js";
import { onLangChange } from "./i18n.js";
import { openOnlinePanel } from "./online-ui.js";
import { openShopPanel } from "./shop.js";
// ユーザー要望（続き74）「プロフィール／マイページは画面全体版にしましょう」への
// 対応で新設したページ（profile-page.js、中身はmy-page.jsの既存ロジックを再利用）。
import { openProfilePage } from "./profile-page.js";
// ユーザー要望「図鑑については山札一覧をとりあえず流用してください」。deck-viewer.js
// は元々「開発用ツール」と明記された既存のモーダルだが、「とりあえず」の指示のため
// 画面全体版には作り直さず、そのまま配線するだけに留めた。
import { openDeckViewer } from "./deck-viewer.js";
import { syncFullScreenPageActive } from "./option-area.js";
import { openCodexPage } from "./codex-page.js";
// ユーザー要望「ランキングを実装しましょう」への対応で新設したページ。
import { openRankingPage } from "./ranking-page.js";
// ランク戦フェーズ4/6: 現ランクをホームに常時表示（称号バッジ静止版＋七色ゲージ）。
import { getSelfRank, fetchRankedWaitingCount, fetchOpenRoomCount, leaveRankedQueue, getCurrentUser, isAdminUser } from "./online.js";
// 【#677】キューに残っていたのを自分で外した時だけ1行残す（次の報告で1行で分かるように）。
import { logAction } from "./action-log.js";
import { rankName } from "./rank-badge.js";
import { getCollection, onCardPacksChange } from "./card-packs.js"; // 🔴【#751・続き815】未開封パックの枚数バッジ

// 🔴【#751・続き815】**持ち物（パックの枚数）が変わったらバッジを付け直す。**
//   ⚠ タイルは作り直しで数え直すので、ここでは**出ている時だけ**描き直せばよい。
//   ⚠ ホームが出ていない時に描き直すと、閉じている画面を起こしてしまう。
onCardPacksChange(() => {
  try {
    // ⚠ ホーム全体を作り直さない（作り直す関数は無く、openHomeScreen を呼ぶと二重に出る）。
    //   **バッジだけ差し替える。**
    const tile = document.querySelector('.home-screen-tile[data-tile="packs"]');
    if (!tile) return;
    tile.querySelector(".home-screen-tile-count-badge")?.remove();
    const n = Math.max(0, Math.floor(Number(getCollection()?.packs) || 0));
    if (n <= 0) return;
    const b = document.createElement("div");
    b.className = "home-screen-tile-count-badge";
    b.dataset.tile = "packs";
    b.textContent = String(n);
    tile.appendChild(b);
  } catch { /* バッジのためにホームを壊さない */ }
});
import { getCardSet } from "./card-set.js";
// 🔴【続き832】エディションを選ぶ画面（画面全体・箱が並ぶ）。
import { openEditionChooser, セットの名, いまの選択 } from "./edition-select-ui.js";
import { showNoticeModal } from "./ui-helpers.js"; // 【#864・続き893】i の説明をモーダルで出す
// 【続き725】マイ山札（山札の組み方）。my-stack.js は import を1つも持たない葉なので循環しない。
import { isMyStackEnabled } from "./my-stack.js"; // 切り替えは使うカードの回転台が持つ（続き881）
import { isUiV2 } from "./ui-v2.js"; // 【2026-11-14】試作のレイアウト（?ui=v2 の時だけ使う）
// 【続き733】デイリーチャレンジ／ウィークリーの「7色のリング」（ユーザー要望）。
import { buildDailyRing } from "./daily-ring.js";
import { buildRankShowcase } from "./rank-showcase.js";
import { showRankExplanationModal } from "./rank-explain.js";
// チュートリアルCPU戦（台本化された練習試合）。完全ローカル機能。
import { startTutorialBattle, registerTutorialHomeOpener } from "./tutorial-battle.js";
// 案内人エイドスの物語チュートリアル（オンボーディング）のフロー制御。🎓タイルはこの入口へ。
import { startEidosStory } from "./eidos-story.js";
import { buildFirstStepCard, noteCpuBattlePlayed } from "./first-steps.js";
// 🔴【続き756】自分の進行中の対局へ戻る札（アプリを閉じると戻る道が無かった）。
import { buildResumeMatchCard } from "./resume-match.js";
// ローカル1人用CPU戦（cpu-battle.js）はCPU選択時に動的import（下の openMatchChoiceModal 参照）。
// ※静的importにすると、cpu-battle.js が芋づる式に読み込む依存（game-setup.js→…）でモジュール
//   評価順が変わり、online.js↔phase-automation.js の循環参照が表面化して
//   「Cannot access 'phaseChangeEventListeners' before initialization」で起動時に真っ黒になった
//   （不具合2026-08-08）。必要時だけ読み込む動的importにして静的な依存辺を作らない。
// お知らせ／更新情報（デプロイのたびに概要を追記）。
// 【続き621】**お知らせの本文（592KB）は起動時に読まない。** 押された時に読む。
// NEW の印だけは起動時に要るので、3つの数字を持つ小さなモジュールから引く。
import { hasUnreadChangelog } from "./changelog-signature.js";

// 【続き621】お知らせを押された時に本文を読み込んで開く。
// 🔴 **わざと先読みしない。** 暇な時に先に読んでおく手もあるが、592KB の解析は
// **弱い端末では引っかかり**になるので、遊んでいる最中に突然それが走る方が困る
// （起動が遅かった原因そのものが「解析の重さ」だった＝続き620 の測定）。
// 読み込みに失敗しても、ホーム画面は壊さない（記録だけ残して何もしない）。
async function openChangelogLazily() {
  try {
    const { openChangelogModal } = await import("./changelog.js");
    openChangelogModal({ admin: isAdminUser() });
  } catch (err) {
    console.error("changelog load failed", err);
  }
}
// CPU戦の強さ選択（対戦モード選択モーダルで選べるようにする。ユーザー要望2026-08-09）。
// cpu-battle-state.js は依存ゼロの葉モジュールなので静的importでも循環参照の心配はない
// （cpu-battle.js 本体の動的importとは別物）。選んだ値は端末に保存され、CPU戦開始時に効く。
import {
  getCpuDifficulty,
  setCpuDifficulty,
  getCpuPlayerCount,
  setCpuPlayerCount,
  isCpuBlackWhiteEnabled,
  setCpuBlackWhiteEnabled,
  isCpuBoostEnabled,
  setCpuBoostEnabled,
  isCpuMyDeckEnabled,
  setCpuMyDeckEnabled,
  isCpuSelfTimerEnabled,
  setCpuSelfTimerEnabled,
} from "./cpu-battle-state.js";
// 【続き923】CPU戦の戦績（強さの選び口のすぐ下に出す）。cpu-record.js は pref-registry だけを読む葉。
import { getCpuLevelStat, getCpuStreak } from "./cpu-record.js";
// 【続き925】七段位。画面は選ばれた段を返すだけで、**始める一連はここ**（#647「式を2か所に
// 書かない」で1か所にまとめた startCpuBattleFromHome）を通す。
import { openCpuRankScreen, rankLabel } from "./cpu-rank-ui.js";
import { getTodayCpuRank } from "./cpu-rank.js";
import { getClearedCpuRank, getTodayChallengeState } from "./cpu-record.js";
import { setCurrentCpuRank } from "./cpu-battle-state.js";
import { maybeShowAlphaNotice } from "./alpha-notice.js";
import { ensureLegalConsent } from "./legal-consent.js";
import { buildPwaInstallBanner } from "./pwa-install.js";
// ユーザー要望2026-09-02: 管理者が投稿した「全員へのお知らせ」を、ホームで一度だけ出す。
import { maybeShowAnnouncement } from "./announcement.js";
// ユーザー要望2026-09-02「ホームのランクマッチのところに“通知をオンにしませんか”的なバッジを」。
import { shouldSuggestRankedNotify, enableRankedNotifyFromPrompt } from "./ranked-notify.js";

let overlayEl = null;
let toastEl = null;
let toastTimer = null;

// ホーム背景画像を起動時に先読みしておく（ユーザー報告「ホームに入る時に一瞬黒い
// 画面が出る」の対策）。読み込み済みなら、ホームを開いた瞬間から背景画像が表示され暗転しない。
// 2026-09-09: PNG(2104KB)からWebP(230KB)へ差し替え。起動時に必ず落ちてくる中で単体最大の
// ファイルだった（他の画像は既にWebP化済みで、これだけPNGのまま残っていた）。元のPNGは
// 利用者の端末に古いCSSがキャッシュされている場合に備えて assets/ に残してある。
const homeBgPreload = new Image();
homeBgPreload.src = "assets/home-bg.webp";
// 🔴【続き755・墜落の追跡】**先読みは一度ホームが出たら手放す。**
//    この絵は 1672x941 ＝ decode 後 **6.0MB**。画像のメモリはファイル容量（230KB）ではなく
//    **幅×高さ×4バイト**で効く（#223）。しかも `new Image()` は DOM に入っていないので
//    **不具合報告の imgMB に1MBも写らない**——続き643 で「勝利サマリの先読み＝どの計器にも
//    写らない数十MBの山」を踏んだのと、まったく同じ形が残っていた。
//    ⚠ 先読みの役目は「初めてホームを開く時の暗転をなくす」ことだけ。一度出した後は
//      ファイルは HTTP の控えに在るので、手放しても暗転は戻らない。
//    ⚠ ホームが開いている間は CSS の背景（style.css の #home-screen）が同じ絵を掴んでいる
//      ので、見た目は1pxも変わらない。閉じれば端末が引き取れる＝**対局中は6MB軽くなる**。
let 先読みを手放したか = false;
// 抱えている間は計器に名乗る（どの計器にも写らない量だったので＝crash-blackbox の
// registerHeldImage のコメント参照）。MB は tools/check-held-images.mjs が実寸と照合する。
void import("./crash-blackbox.js")
  .then((m) => m.registerHeldImage("home-bg-preload", "assets/home-bg.webp", 6.0))
  .catch(() => {});
function releaseHomeBgPreload() {
  if (先読みを手放したか) return;
  先読みを手放したか = true;
  try {
    // ⚠ `src = ""` はこのページ自身を読みに行ってしまうので、属性を外す。
    homeBgPreload.removeAttribute("src");
  } catch (err) {
    /* 手放せなくても害は無い（今までどおり抱えたまま） */
  }
  void import("./crash-blackbox.js").then((m) => m.releaseHeldImage("home-bg-preload")).catch(() => {});
}

// icon: 画像が無い時のフォールバック絵文字。image: ユーザー作成のホーム画面アイコン
// （assets/home-icons/、枠なしでそのまま表示する）。
const TILES = [
  {
    icon: "🎓",
    image: "assets/home-icons/tutorial.webp",
    key: "tutorial", labelKey: "home.tile.tutorial",
    status: "ready",
    onOpen: () => {
      // 案内人エイドスの物語オーケストレーターへ。初回は導入シーン→操作チュートリアルの順で進む。
      // 終了/中断時にホームへ戻れるよう openHomeScreen を渡す（startEidosStoryが内部で
      // registerTutorialHomeOpenerに配線する）。
      closeHomeScreen();
      startEidosStory({ openHome: () => openHomeScreen() });
    },
  },
  // 🔴【#647・2026-11-14】ユーザー要望「CPU戦とフレンドリーマッチは**このホーム画面から
  //   すでに分かれてて**もいいかもね！」。以前は1つのタイル（🤝 CPUマッチ＆フレンドリーマッチ）
  //   を押すと2択のモーダルが出る形だった＝**遊び始めるまでに必ず1回よけいに押す**。
  //   ⇒ ホームから直接それぞれへ。
  //   ⚠ 2択のモーダル（openMatchChoiceModal）は**残してある**。戻す時はこの2行を元の1行に
  //     戻すだけでよい。
  // ⚠ 絵のアイコンがまだ無いので線画（V2_ICON.cpu）を使う。絵文字（🤖）は、他のタイルが
  //   水彩の線画なのに**1つだけ立体の色物**になって明らかに浮いた（撮って分かった）。
  //   水彩のアイコンができたら image: を足すだけで切り替わる。
  // ⚠ **いきなり始めない。** 強さ・人数・ルールの設定はこのモーダルの中にしか無いので、
  //   直接 startCpuBattleFromHome() を呼ぶと設定を触る場所が消える（#647 の直し漏れ）。
  // 🔴🔴【#906・続き932】ユーザー判断「一般ユーザーは**段位の画面から**にする？」→「それでいこう」。
  //   **一般ユーザーは段位の画面を入口にする。** 設定パネルはつまみが4組あって、押すたびに
  //   「何を選ぶか」を考えさせる——続き923 の相談の目的は「**継続して遊んでもらうこと**」
  //   なので、「**今日はここ**」が決まっている画面の方が筋が通る（段位は条件を全部決めるので
  //   つまみを触る必要も無い。7段並ぶが**開いているのは次の1段だけ**なので重くない）。
  // 🔴 ⚠ **「自由に設定して遊ぶ」の道は必ず残す**（段位の画面の下）。2人戦でのんびり、
  //   白黒カードだけ試す、といった遊び方の入口が消えてしまうため。
  // 🔴【続き1013】ユーザー要望「管理者でCPU戦タップした後の画面を一般ユーザーと同じにしよう！」。
  //   それまで管理者だけ設定パネルへ直行していた（続き932 で「エディションの選択など、
  //   あちらにしか無いものがある」として分けた）が、**管理者が一般ユーザーの見ている物を
  //   見られない**のは、確かめる立場としてはむしろ困る。⇒ 席で分けるのをやめた。
  // ⚠ 設定パネルは**段位の画面の下の「自由に設定して遊ぶ」から今までどおり開ける**
  //   （エディションの選択も生きている）。管理者が失う物は無く、1回多く押すだけ。
  {
    icon: "🤖",
    svgKey: "cpu",
    key: "cpu",
    labelKey: "home.tile.cpu",
    status: "ready",
    onOpen: () => {
      openCpuRankScreen({
        onPick: (r) => {
          void startCpuBattleFromHome(r);
        },
        on自由: () => openMatchChoiceModal({ mode: "cpu" }),
      });
    },
  },
  // 【続き1097】詰め7シェイズ（一人用の問題）。ユーザー判断 2026-12-16。
  //   「325人が来て7人しか残らなかった」の数字を見て、**2回目に開く理由**を作るために足した。
  //   ⚠ 相手が要らない遊びなので、CPU戦の次（＝ひとりで遊べるものの並び）に置く。
  {
    icon: "🧩",
    svgKey: "puzzle",
    key: "puzzle",
    labelKey: "home.tile.puzzle",
    status: "ready",
    onOpen: async () => {
      closeHomeScreen();
      const m = await import("./daily-puzzle.js");
      m.startDailyPuzzle({ openHome: () => openHomeScreen() });
    },
  },
  {
    icon: "🤝",
    image: "assets/home-icons/friend-match.webp",
    key: "friendly",
    labelKey: "home.tile.friendly",
    status: "ready",
    // 【#975】いま募集中の部屋が在れば札を出す（ランク戦の showWaitingCount と同じ仕組み）。
    showRoomCount: true,
    onOpen: () => openOnlinePanel(),
  },
  {
    icon: "🏆",
    image: "assets/home-icons/rank-match.webp",
    key: "ranked", labelKey: "home.tile.ranked",
    status: "ready",
    showWaitingCount: true, // 続き162: 今何人が対戦相手を募集中かをタイルに表示（コールドスタート対策）
    showNotifySuggest: true, // ユーザー要望2026-09-02: まだ通知をONにしていない人に勧めるバッジ
    onOpen: async () => {
      // ランク戦のマッチメイキング（フェーズ2b、ranked-match.js）。cpu-battle.jsと同じく
      // 動的importで静的な依存辺を作らない（循環参照の回避）。ホームは閉じ、キャンセル/失敗時は
      // openHomeScreen()で戻す（ranked-match.js側にonExitとして注入）。
      closeHomeScreen();
      try {
        const { startRankedMatchmaking } = await import("./ranked-match.js");
        await startRankedMatchmaking(() => openHomeScreen());
      } catch (err) {
        console.error("ranked matchmaking start failed", err);
        openHomeScreen();
      }
    },
  },
  { icon: "🛒", image: "assets/home-icons/shop.webp", key: "shop", labelKey: "home.tile.shop", status: "ready", onOpen: () => openShopPanel() },
  {
    icon: "📊",
    image: "assets/home-icons/ranking.webp",
    key: "ranking", labelKey: "home.tile.ranking",
    status: "ready",
    onOpen: () => {
      closeHomeScreen();
      openRankingPage(() => openHomeScreen());
    },
  },
  {
    icon: "👤",
    image: "assets/home-icons/my-page.webp",
    // マイデッキ編集はマイページ内の大ボタンへ移設（ユーザー要望2026-08-11）。ラベルもそれに合わせる。
    key: "mypage", labelKey: "home.tile.mypage",
    status: "ready",
    onOpen: () => {
      closeHomeScreen();
      openProfilePage(() => openHomeScreen());
    },
  },
  {
    icon: "📖",
    image: "assets/home-icons/rulebook.webp",
    key: "codex", labelKey: "home.tile.codex",
    status: "ready",
    onOpen: () => {
      // ユーザー要望「山札一覧＋ヘルプを全画面で並べて表示」。全画面の図鑑ページを開く。
      closeHomeScreen();
      openCodexPage(() => openHomeScreen());
    },
  },
  // 【続き621】押された時に本文を読む（動的 import）。ホーム画面の他のタイル
  // （デッキ構築・不具合のお礼）と同じやり方。
  { icon: "📰", image: "assets/home-icons/news.webp", key: "news", labelKey: "home.tile.news", status: "ready", onOpen: () => void openChangelogLazily(), showNewIfUnread: () => hasUnreadChangelog() },
  // 🔴【2026-11-15・続き726】「パックを開ける」。ユーザー指示「**ではパック開封に進もう！
  //   今は管理者だけが見れるようにしてください。**」
  //   ⚠ `adminOnly: true` を見て**管理者以外の画面にはこのタイルごと出さない**
  //     （2か所の組み立て＝既定と v2 の両方で同じ関数 出すタイル() を通す）。
  //   🔴【続き731】ユーザー判断「**パックを開けるはまだV2だけにしませんか？**」。
  //     ⇒ `v2Only: true` も付けて、**?ui=v2 の時だけ**出す。まだ出来たてで、
  //       サーバーの用意（SQL）も要るので、既定の画面に出すのは早い。
  //   ⓘ 試作（project/Main.dc.html）に在って、続き704 で「中身が無いので置かない」と
  //     見送ったタイル。マイ山札（続き725/726）が入って中身ができたので置く。
  //   ⚠ 絵のアイコンがまだ無いので線画（V2_ICON.shop）を使い回す。
  {
    icon: "🎴",
    svgKey: "shop",
    key: "packs",
    labelKey: "home.tile.packs",
    status: "ready",
    adminOnly: true,
    v2Only: true,
    // 🔴【#751・続き815】**開けていないパックの枚数**をバッジで出す（ユーザー案）。
    //   ⚠ 0 の時は出さない（0 のバッジは「何か在る」と誤読させるだけ）。
    //   ⚠ 持ち物がまだ届いていない間も 0 として扱う＝出ない。届いたら下の購読で付く。
    showCount: () => Math.max(0, Math.floor(Number(getCollection()?.packs) || 0)),
    onOpen: async () => {
      const m = await import("./card-pack-ui.js");
      m.openCardPackPanel(true);
    },
  },
];

// 画面に出すタイル（管理者だけのものを落とす）。**組み立ては2通りある**ので、
// どちらも必ずここを通す（片方だけ直すと「ある時だけ出る」＝#477 の形になる）。
function 出すタイル() {
  const admin = isAdminUser();
  const v2 = isUiV2();
  return TILES.filter((t) => (!t.adminOnly || admin) && (!t.v2Only || v2));
}

// クラウドファンディングの帯。期限を過ぎたら null を返す（＝出さない）。
// URL は CAMPFIRE の正式なもの。/preview?token=… の限定公開URLは絶対に使わない。
const CF_URL = "https://camp-fire.jp/projects/967235/view";
const CF_END = new Date("2026-11-15T23:59:59+09:00").getTime(); // 日本時間の締切
function buildCrowdfundingBanner() {
  if (Date.now() > CF_END) return null;
  const box = document.createElement("button");
  box.type = "button";
  box.id = "home-screen-cf";
  const main = document.createElement("span");
  main.className = "home-screen-cf-main";
  main.textContent = t("home.cf.title");
  // 🔴【#636・2026-11-14】報告「『まで』の改行が見栄え的に残念。中途半端な改行は基本的に
  //   見栄え的に残念です。」。日付の括弧が「（11/15／まで）」と2行に割れていた。
  //   ⇒ **括弧の中は途中で折らない**（別の span にして white-space: nowrap）。
  //   ⚠ 文を短くする手もあるが、締切の日付は**いちばん伝えたい情報**なので消さない。
  const until = document.createElement("span");
  until.className = "home-screen-cf-until";
  until.textContent = t("home.cf.until");
  main.appendChild(until);
  const cta = document.createElement("span");
  cta.className = "home-screen-cf-cta";
  cta.textContent = t("home.cf.cta");
  box.appendChild(main);
  box.appendChild(cta);
  // 🔴 別のタブで開く（アプリを離れさせない）。ホーム画面に追加したアプリからでも
  //   ブラウザ側で開く。noopener は必ず付ける。
  box.addEventListener("click", () => {
    try { window.open(CF_URL, "_blank", "noopener"); } catch (e) { location.href = CF_URL; }
  });
  return box;
}

// 「近日公開」タイルを押した時の軽いトースト。モーダルを挟むほどの重さは不要
// なため、数秒で自動的に消える控えめな通知にする。
function showHomeToast(text) {
  if (!overlayEl) return;
  clearTimeout(toastTimer);
  if (!toastEl) {
    toastEl = document.createElement("div");
    toastEl.id = "home-screen-toast";
    overlayEl.appendChild(toastEl);
  }
  toastEl.textContent = text;
  toastEl.classList.add("is-visible");
  toastTimer = setTimeout(() => toastEl?.classList.remove("is-visible"), 2400);
}
function showComingSoonToast(label) {
  showHomeToast(t("home.comingSoon", { label }));
}

// ユーザー要望2026-08-08「ホームの『フレンドリーマッチ』を『CPUマッチ＆フレンドリーマッチ』に
// 変更し、押すとフレンドリーマッチかCPU戦かを選ぶ巨大モーダルを出す。その後は既存のモーダル/
// フローへ」。ここでその選択モーダルを出す。選んだ後はそれぞれ既存の導線に合流する:
//   ・フレンドリーマッチ → openOnlinePanel()（既存の部屋作成/参加パネル）
//   ・CPU戦 → opening-screen.js のCPU戦ボタンと同じ startCpuBattle→盤面表示→runCpuBattleSetup
let matchChoiceEl = null;
function closeMatchChoiceModal() {
  matchChoiceEl?.remove();
  matchChoiceEl = null;
}
// 【#647】CPU戦を始める一連。ホームのタイルからも、2択のモーダルからも、**同じ道**を通す。
// 🔴 式を2か所に書かない（#586 で実際にズレた）。
// 🔴【続き925】段（CPU_RANKS の1つ）を渡すと、その段の条件で始める。渡さなければ今までどおり
//   ユーザーの設定で始める。**入口を増やさない**のが肝（#647 の直し漏れと同じ轍を踏まない）。
async function startCpuBattleFromHome(段 = null) {
  noteCpuBattlePlayed(); // 「次にやること」の段階を進める（first-steps.js）
  // 🔴【続き1068】ユーザー発案「CPU戦の開始時に『ランク戦の待機をしますか？』的なモーダルを
  //   出すのはどう？」。**「待っている間にCPUで練習」は前から在る**のに、入口がランク戦の
  //   待機画面の中にしか無かった＝CPU戦から来た人は気づけない。⇒ ここで逆向きに聞く。
  //   🔴🔴 **段位への挑戦でも聞く。** 最初は「挑戦の邪魔になる」と思って段位では聞かない
  //     形にしたが、**ホームの「CPU戦」の札は段位の画面を開く**（#906・続き932 で
  //     一般ユーザーの入口をそちらにした）ので、聞かないと**ほとんどの人に一度も出ない**
  //     ——台で押してみて気づいた。⇒ 聞いた上で、**中断されることを本文に書いて**選んでもらう。
  //   ⚠ 聞くのはここ1か所（#647 の「入口を増やさない」）。
  try {
    const { askRankedWhileCpu } = await import("./cpu-ranked-prompt.js");
    const 返事 = await askRankedWhileCpu();
    if (返事 === "login") {
      openOnlinePanel(); // ホームは背後に残す（ログインしたらまた押してもらう）
      return;
    }
    if (返事 === "ranked") {
      const { startRankedMatchmaking } = await import("./ranked-match.js");
      // ⚠ 人数も条件も**ふつうの道とまったく同じ式**から取る（2か所に書かない＝#586）。
      const count = 段 ? 段.count : getCpuPlayerCount();
      const 条件 = 段 ? { includeBlackWhite: !!段.blackWhite, boost: false, myDeck: false } : {};
      setCurrentCpuRank(段 ? 段.n : null, 段 ? 段.difficulty : null);
      closeHomeScreen();
      await startRankedMatchmaking(() => openHomeScreen(), { すぐ練習: { count, 条件 } });
      return;
    }
  } catch (err) {
    // 聞けなかった時は黙って今までどおり CPU戦を始める（遊べなくなる方が悪い）。
    console.error("askRankedWhileCpu failed", err);
  }
  try {
    // 動的import（静的依存辺を作らないため。ファイル冒頭の import 撤去のコメント参照）。
    const { startCpuBattle, runCpuBattleSetup } = await import("./cpu-battle.js");
    const count = 段 ? 段.count : getCpuPlayerCount();
    // 🔴 段位の強さは**永続化しない差し替え**（setCpuDifficulty は localStorage へ書くので、
    //   段位に挑むたびにユーザーの好みを書き換えてしまう＝物語戦と同じ理由）。
    //   対局が終わったら victory.js が null に戻す（持ち越さない）。
    setCurrentCpuRank(段 ? 段.n : null, 段 ? 段.difficulty : null);
    await startCpuBattle(count);
    // ユーザー報告2026-09-03「セットアップ直前に一瞬セットアップされた盤面が映る」。
    // 以前はここで先にホームを閉じていたため、上の動的importが解決するまでの間（初回は
    // 数フレームかかる）、起動時の既定盤面（テスト用に4人が座った状態）が見えていた。
    // 盤面を空にする resetGame は startCpuBattle の中にあるので、**閉じるのはその後**にする。
    closeHomeScreen();
    // 盤面が見えてからセットアップ演出（ファースト配布→盤面配置）を始める。
    // ⚠ 段位では**マイデッキを使わない**（段の条件は強さ・人数・ルールだけ）。渡さないと
    //   ユーザーの設定が効いてしまい、デッキを選ぶ画面まで出る（#382）。
    // ⚠ 段の条件は**全部ここで決め切る**。渡さなかったつまみはユーザーの設定が効いてしまう
    //   ので、段で使わないもの（ブースト・マイデッキ）も**明示で false**にする。
    const 段の条件 = 段 ? { includeBlackWhite: !!段.blackWhite, boost: false, myDeck: false } : {};
    setTimeout(() => {
      runCpuBattleSetup({ count, ...段の条件 }).catch((err) => console.error("runCpuBattleSetup failed", err));
    }, 60);
  } catch (err) {
    console.error("CPU battle start failed", err);
  }
}

// 🔴【#647 の直し漏れ・2026-11-14（続き716）】ユーザー報告「**CPU戦を押すとすぐに CPU戦が
//   始まってしまいます。CPUの詳細を切れないまま始まっちゃいます。**」
//   ⇒ **私がホームのタイルを分けた時に壊した。** 強さ・人数・黒白・ブースト・マイデッキ・
//     持ち時間の設定は**この2択モーダルの中にだけ**在ったので、タイルから直接始めると
//     設定を触る場所が無くなっていた（#437・#507 で積み上げた「詳細」が丸ごと素通し）。
//   ⇒ このモーダルに **CPU だけの形**（mode: "cpu"）を足す: 2択は出さず、詳細と
//     「はじめる」だけを出す。フレンドリーは今までどおり部屋のパネルへ直行。
//   🔴 **教訓: 入口を分ける時は、まとめて置いてあった設定がどこへ行くかを必ず数える。**
function openMatchChoiceModal(opts = {}) {
  if (!overlayEl || matchChoiceEl) return;
  const cpuだけ = opts.mode === "cpu";
  const back = document.createElement("div");
  back.id = "home-match-choice";

  const panel = document.createElement("div");
  panel.className = "home-match-choice-panel";

  const title = document.createElement("div");
  title.className = "home-match-choice-title";
  title.textContent = cpuだけ ? t("home.matchChoice.cpu") : t("home.matchChoice.title");
  panel.appendChild(title);

  const options = document.createElement("div");
  options.className = "home-match-choice-options";

  const makeOption = (icon, label, desc, onPick) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "home-match-choice-option";
    const iconEl = document.createElement("div");
    iconEl.className = "home-match-choice-option-icon";
    setIconLabel(iconEl, icon, "");
    const labelEl = document.createElement("div");
    labelEl.className = "home-match-choice-option-label";
    labelEl.textContent = label;
    const descEl = document.createElement("div");
    descEl.className = "home-match-choice-option-desc";
    descEl.textContent = desc;
    btn.append(iconEl, labelEl, descEl);
    btn.addEventListener("click", onPick);
    options.appendChild(btn);
    return btn;
  };

  if (!cpuだけ) {
    makeOption("people", t("home.matchChoice.friendly"), t("home.matchChoice.friendlyDesc"), () => {
      closeMatchChoiceModal();
      openOnlinePanel(); // 既存の部屋モーダルへ（ホームは背後に残り、対局開始で自動で閉じる）
    });
    makeOption("cpu", t("home.matchChoice.cpu"), t("home.matchChoice.cpuDesc"), async () => {
      closeMatchChoiceModal();
      await startCpuBattleFromHome();
    });
    panel.appendChild(options);
  }

  // 🔴 【#437・2026-11-03】ユーザー要望「このモーダルではまずCPUかフレンドリーかの2択だけで
  //   いい気がします！CPUを選んだ後に細かい設定のがいいかも！」＋「CPU戦の方は『詳細を
  //   設定する。』的なボタンを設けて、それを押さなければおすすめ設定でスタート」。
  //   ⇒ 強さ・人数・ルール・カードセットは**畳んで**おき、押した時だけ開く。
  //   ⓘ **おすすめ設定＝そのまま保存されている既定値**（CPU人数2＝あなた＋CPU1体／
  //     強さ『普通』＝intermediate／ルールは全部切）なので、何も触らなければそれで始まる。
  //   ⚠ **設定を変えた人の選択は捨てない。** 一度いじった人は次もその設定で始まるので、
  //     既定と違う時だけ**畳んだ状態でも分かるように1行で出す**（黙って別の設定で
  //     始まるのがいちばん困る）。
  // 🔴【#666・2026-11-15】説明文は **i マークの中へ畳む**（ユーザー要望
  //   「わかりやすくテキストはほぼ無しにして。必要な情報はそれぞれの項目に i マークで隠そう」）。
  //   ⚠ 文そのものは消さない——**知りたい人は押せば読める**（消すと、設定の意味が分からない
  //     人の逃げ道が無くなる）。
  //   ⚠ 色は決め打ちしない（教訓15。明暗2テーマ）。見た目は style.css の .home-match-choice-info。
  const 説明を畳む = (見出し, 説明) => {
    if (!見出し || !説明) return;
    説明.hidden = true;
    const info = document.createElement("button");
    info.type = "button";
    info.className = "home-match-choice-info";
    info.textContent = "i";
    info.setAttribute("aria-label", t("home.matchChoice.infoLabel"));
    info.title = t("home.matchChoice.infoLabel");
    // 🔴【#864・続き893】ユーザー要望「**i を押したらモーダルで出たほうがいいかも！**」。
    //   その場で開くと**下の項目がいちいち押し下げられて**、読む前に並びが動く。
    //   ⚠ 説明の文は**そのまま使う**（モーダル用に書き直さない＝2か所に持たない）。
    //   ⚠ 見出しは**その項目の名前**（見出しの中の i の字と記号は除く）。
    info.addEventListener("click", (e) => {
      e.stopPropagation();
      const 題 = (見出し.textContent || "").replace(/[i\u24d8\u2139]/g, "").trim();
      showNoticeModal(説明.textContent || "", { 見出し: 題 || null });
    });
    見出し.appendChild(info);
  };

  const details = document.createElement("div");
  details.className = "home-match-choice-details";
  // 🔴【#666・2026-11-15】ユーザー要望「**こうなっては設定値を最初からこのモーダルに出した方が
  //   良いです。わかりやすくテキストはほぼ無しにして。必要な情報はそれぞれの項目に i マークで
  //   隠そう。**」＝ CPU だけの形になったのだから、**畳んでおく意味がもう無い**。
  //   ⇒ CPU の画面では**最初から開く**。2択の画面（フレンドリーと並ぶ形）では今までどおり畳む
  //     ——あちらは「まずどちらか選ぶ」のが主役で、設定はその後なので（#437 の経緯）。
  details.hidden = !cpuだけ;
  const detailsToggle = document.createElement("button");
  detailsToggle.type = "button";
  detailsToggle.className = "home-match-choice-details-toggle";
  // CPU だけの形では、開閉のボタン自体が要らない（最初から開いている）。
  if (cpuだけ) detailsToggle.hidden = true;
  const detailsNote = document.createElement("div");
  // 【#507・2026-11-11】ユーザー「ここでの詳細設定はCPUに関することだけな気がします！
  //   なのでボタンは右側にあった方がいい？？」⇒ 2択は 🤝フレンドリー（左）／🤖CPU戦（右）の
  //   並びなので、このボタンと1行を**右端へ寄せて CPU 側の下に付ける**（どちらの話かが
  //   位置で分かる）。⚠ 強さ・人数・ルールは本当に CPU 戦専用だが、**カードセット（管理者
  //   だけ）はフレンドリーの既定値にもなる**（部屋で選べばそちらが勝つ＝続き687）。
  //   ⚠ is-details-note を足すのは、`home-match-choice-difficulty-hint` が詳細の中の
  //     説明文とも共用のクラスで、そちらまで右寄せにしたくないため。
  detailsNote.className = "home-match-choice-difficulty-hint is-details-note";
  // いまの設定が『おすすめ』のままかどうか。おすすめ＝人数2・強さ普通・ルール全部切。
  const isRecommended = () =>
    getCpuPlayerCount() === 2 &&
    getCpuDifficulty() === "intermediate" &&
    !isCpuBlackWhiteEnabled() &&
    !isCpuBoostEnabled() &&
    !isCpuMyDeckEnabled() &&
    !isCpuSelfTimerEnabled();
  const refreshDetailsToggle = () => {
    detailsToggle.textContent = details.hidden
      ? t("home.matchChoice.detailsOpen")
      : t("home.matchChoice.detailsClose");
    detailsToggle.setAttribute("aria-expanded", details.hidden ? "false" : "true");
    // 畳んでいる間だけ、既定と違う設定になっていることを知らせる。
    const 出す = details.hidden && !isRecommended();
    detailsNote.hidden = !出す;
    detailsNote.textContent = 出す ? t("home.matchChoice.detailsChanged") : "";
  };
  detailsToggle.addEventListener("click", () => {
    details.hidden = !details.hidden;
    refreshDetailsToggle();
  });
  panel.appendChild(detailsToggle);
  panel.appendChild(detailsNote);

  // CPU戦用の「CPUの強さ」選択（ユーザー要望2026-08-09）。ここで選ぶと即 setCpuDifficulty で
  // 端末に保存され、上の「CPU戦（1人用）」を押した時にその強さで始まる。フレンドリーマッチには
  // 影響しない（CPU戦専用の設定）。基本設定のセグメント（options-menu.js buildCpuDifficultyRow）
  // と同じ選択肢・同じ保存先を使うので、どちらで変えても一貫する。
  const diff = document.createElement("div");
  diff.className = "home-match-choice-difficulty";
  const diffLabel = document.createElement("div");
  diffLabel.className = "home-match-choice-difficulty-label";
  diffLabel.textContent = t(cpuだけ ? "home.matchChoice.difficultyLabelShort" : "home.matchChoice.difficultyLabel");
  diff.appendChild(diffLabel);
  const seg = document.createElement("div");
  seg.className = "home-match-choice-segment";
  const segButtons = [];
  const refreshSeg = () => {
    const cur = getCpuDifficulty();
    for (const b of segButtons) b.classList.toggle("is-selected", b.dataset.v === cur);
    戦績を書く(); // 強さを選び直したら、その強さの戦績に差し替える
  };
  for (const [v, key] of [
    ["rookie", "cpu.diff.rookie"],
    ["intermediate", "cpu.diff.intermediate"],
    ["advanced", "cpu.diff.advanced"],
    ["master", "cpu.diff.master"],
  ]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "home-match-choice-segment-btn";
    b.dataset.v = v;
    b.textContent = t(key);
    b.addEventListener("click", () => {
      setCpuDifficulty(v);
      refreshSeg();
    });
    seg.appendChild(b);
    segButtons.push(b);
  }
  diff.appendChild(seg);
  // 🔴【続き923】**選んでいる強さの戦績をその場に出す。** 「上級 3勝9敗」が強さの選び口の
  //   すぐ下に見えると、次に何を目指すのかが分かる（ユーザー要望「継続して遊んでもらうこと」）。
  // ⚠ マイページには足さない——あそこは管理者が手で詰めた格子なので、節を増やすと
  //   レイアウトを作り直すことになる（続き816・873 の教訓）。
  const 戦績行 = document.createElement("div");
  戦績行.className = "home-match-choice-cpu-record";
  diff.appendChild(戦績行);
  const 戦績を書く = () => {
    const lv = getCpuDifficulty();
    const s = getCpuLevelStat(lv);
    const 名 = t("cpu.diff." + lv);
    戦績行.textContent =
      s.w === 0 && s.l === 0
        ? t("cpurec.none", { level: 名 })
        : t("cpurec.line", { level: 名, w: s.w, l: s.l });
    // ⚠ 最高連勝は**全体の記録**なので、その強さで一度も遊んでいない時は添えない
    //   （「まだ勝っていません（最高7連勝）」は読んで意味が通らない＝実測の文を見て直した）。
    const b = getCpuStreak();
    if (s.w + s.l > 0 && b.bestStreak >= 2) 戦績行.textContent += t("cpurec.best", { n: b.bestStreak });
  };
  const diffHint = document.createElement("div");
  diffHint.className = "home-match-choice-difficulty-hint";
  diffHint.textContent = t("home.matchChoice.difficultyHint");
  diff.appendChild(diffHint);
  説明を畳む(diffLabel, diffHint);
  refreshSeg();
  details.appendChild(diff);

  // CPU戦の人数選択（2〜4人。続き226）。あなた＋残りがCPU（2人=あなた+CPU1体、3人=+2体、4人=+3体）。
  const cnt = document.createElement("div");
  cnt.className = "home-match-choice-difficulty";
  const cntLabel = document.createElement("div");
  cntLabel.className = "home-match-choice-difficulty-label";
  cntLabel.textContent = t(cpuだけ ? "home.matchChoice.countLabelShort" : "home.matchChoice.countLabel");
  cnt.appendChild(cntLabel);
  const cntSeg = document.createElement("div");
  cntSeg.className = "home-match-choice-segment";
  const cntButtons = [];
  const refreshCnt = () => {
    const cur = getCpuPlayerCount();
    for (const b of cntButtons) b.classList.toggle("is-selected", Number(b.dataset.v) === cur);
  };
  for (const [v, key] of [
    [2, "cpu.count.2"],
    [3, "cpu.count.3"],
    [4, "cpu.count.4"],
  ]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "home-match-choice-segment-btn";
    b.dataset.v = String(v);
    b.textContent = t(key);
    b.addEventListener("click", () => {
      setCpuPlayerCount(v);
      refreshCnt();
    });
    cntSeg.appendChild(b);
    cntButtons.push(b);
  }
  cnt.appendChild(cntSeg);
  const cntHint = document.createElement("div");
  cntHint.className = "home-match-choice-difficulty-hint";
  cntHint.textContent = t("home.matchChoice.countHint");
  cnt.appendChild(cntHint);
  説明を畳む(cntLabel, cntHint);
  refreshCnt();
  details.appendChild(cnt);

  // CPU戦の対戦ルール（ユーザー要望2026-09-09「CPU戦でも 白黒あり／タイマーあり（実質自分だけ）／
  // ブーストあり／マイデッキあり を選べるようにしたい」）。オンラインの部屋で選べるものと同じ4つ。
  // 押すたびに入り／外れが切り替わり、端末とアカウントに保存される（人数・強さと同じ扱い）。
  const rules = document.createElement("div");
  rules.className = "home-match-choice-difficulty";
  const rulesLabel = document.createElement("div");
  rulesLabel.className = "home-match-choice-difficulty-label";
  rulesLabel.textContent = t("home.matchChoice.rulesLabel");
  rules.appendChild(rulesLabel);
  const rulesRow = document.createElement("div");
  rulesRow.className = "home-match-choice-rules";
  for (const [key, get, set] of [
    ["home.matchChoice.ruleBlackWhite", isCpuBlackWhiteEnabled, setCpuBlackWhiteEnabled],
    ["home.matchChoice.ruleBoost", isCpuBoostEnabled, setCpuBoostEnabled],
    ["home.matchChoice.ruleMyDeck", isCpuMyDeckEnabled, setCpuMyDeckEnabled],
    ["home.matchChoice.ruleSelfTimer", isCpuSelfTimerEnabled, setCpuSelfTimerEnabled],
  ]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "home-match-choice-rule-btn";
    b.textContent = t(key);
    const refresh = () => {
      const on = !!get();
      b.classList.toggle("is-selected", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    };
    b.addEventListener("click", () => {
      set(!get());
      refresh();
    });
    refresh();
    rulesRow.appendChild(b);
  }
  rules.appendChild(rulesRow);
  const rulesHint = document.createElement("div");
  rulesHint.className = "home-match-choice-difficulty-hint";
  rulesHint.textContent = t("home.matchChoice.rulesHint");
  rules.appendChild(rulesHint);
  説明を畳む(rulesLabel, rulesHint);
  details.appendChild(rules);

  // 🔴【#859・続き881】**「山札（標準／マイ山札）」の組はここから消した。**
  //   ユーザー案「使うカードを選択する画面にマイ山札も並べて、このページの山札の項目は
  //   無くしたほうがいい？」⇒「全部すすめよう」。どちらも「**何のカードで遊ぶか**」の
  //   1つの問いなのに、2つに分かれていて**噛み合い方も分かりにくかった**（#859 の質問そのもの）。
  //   ⇒ 下の「使うカード」の回転台に**マイ山札の箱を並べる**（edition-select-ui.js）。
  //   ⚠ 「組み方を編集」はそちらの組へ移した（マイ山札を選んでいる時だけ出す）。

  // 🔴 管理者だけに出す「テストモード」。0th拡張（0th EDITION 拡張）の33種で遊ぶための入口。
  //   遊んでいる人には**この区画自体が存在しない**（既定はリメイクの33種のまま）。
  //   ⚠ ここで選んだものは**次に始める対局から**効く（いま走っている対局の山札は変えられない）。
  //   ⚠ **ここは CPU戦用の既定**。フレンドリーマッチは続き650 から部屋ごとに効くようになり、
  //     さらに 2026-11-10 から**部屋の中でも選べる**（online-ui.js の buildRoomCardSetChooser）。
  //     部屋で選ばなければ、ここの選択がそのまま使われる。
  //   🔴 **ランク戦はここを見ない**（必ずリメイク）。それまでは端末の設定が漏れていた。
  // 🔴【#859・続き881】**この組は全員に出す**（それまでは管理者だけだった）。
  //   マイ山札がここへ移ったので、管理者だけにすると**マイ山札が遊んでいる人から消える**。
  //   ⚠ 並べる中身は今までどおり出し分ける——管理者でない人には**公開済みのもの＋マイ山札**
  //     だけ（未公開の 1st EDITION・旧0th・まぜる等は出ない＝edition-select-ui.js の `公開` 印）。
  //   ⚠ 「試験モード」の見た目（home-match-choice-testmode）は**管理者の時だけ**付ける。
  {
    const 管理者 = isAdminUser();
    const setBox = document.createElement("div");
    setBox.className = "home-match-choice-difficulty" + (管理者 ? " home-match-choice-testmode" : "");
    const setLabel = document.createElement("div");
    setLabel.className = "home-match-choice-difficulty-label";
    // 🔴【#859・続き881】管理者でない人には「テストモード（管理者のみ）」ではない言い方を出す。
    setLabel.textContent = 管理者
      ? t(cpuだけ ? "home.matchChoice.cardSetLabelShort" : "home.matchChoice.cardSetLabel")
      : t(cpuだけ ? "home.matchChoice.deckPickLabelShort" : "home.matchChoice.deckPickLabel");
    setBox.appendChild(setLabel);
    // 🔴【続き832】**6つのボタンを横に並べるのをやめた。**
    //   報告 #741「この選択モーダルが細々している」はこの列のことで、箱の絵を持っているのに
    //   ここでは1枚も見えていなかった。⇒ 「いま何か」の1行と「変える」だけを置き、
    //   押したら**画面全体の選択画面**（フレンドリーマッチの山札選びと同じ形）を開く。
    const setRow = document.createElement("div");
    setRow.className = "home-match-choice-edition-row";
    const setNow = document.createElement("span");
    setNow.className = "home-match-choice-edition-now";
    const setBtn = document.createElement("button");
    setBtn.type = "button";
    setBtn.className = "home-match-choice-segment-btn";
    setBtn.textContent = t("edition.change");
    // 🔴【#859・続き881】「組み方を編集」はマイ山札を選んでいる時だけ出す
    //   （選んでいない時に出すと、押しても対局には効かない＝#729 の家族）。
    //   ⚠ **動的 import** にする（静的に書くと home-screen.js → my-stack-editor.js →
    //     cards-data.js と輪になり得る。続き725 からの作法）。
    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "home-match-choice-stack-edit";
    editBtn.textContent = t("home.matchChoice.stackEdit");
    editBtn.addEventListener("click", async () => {
      // 🔴【続き734・#675】**先にこのモーダルを閉じる**（設定モーダルの方が手前なので、
      //   閉じずに開くとマイ山札の画面がその後ろに出る）。
      closeMatchChoiceModal();
      const m = await import("./my-stack-editor.js");
      // 未公開の0th拡張・1st EDITION の札は管理者だけに見せる（使うカードと同じ扱い）。
      m.setMyStackShowAllSets(管理者);
      m.openMyStackEditor();
    });
    // 🔴【#864・続き893】ユーザー要望「**使うカード選択したらこの画面では箱とかの絵が
    //   出るといいかも！**」。名前だけだと、どれを選んでいるのか一目で分からない。
    //   ⚠ 箱の絵を持たない選択（マイ山札・0th拡張・まぜる等）では**何も出さない**
    //     （代わりの絵をでっち上げない）。判定は箱の持ち主（deck-box-3d）に聞く。
    //   ⚠ 動的 import（home-screen → deck-box-3d の静的 import は増やさない）。
    const setArt = document.createElement("div");
    setArt.className = "home-match-choice-edition-art";
    const 箱を描く = async (sel) => {
      setArt.innerHTML = "";
      try {
        const m = await import("./deck-box-3d.js");
        if (!m.hasDeckBoxArt?.(sel)) return;
        setArt.appendChild(m.buildDeckBox3d(sel, { size: 54, flat: true }));
      } catch {}
    };
    const refreshSet = () => {
      const いま = いまの選択();
      setNow.textContent = セットの名(いま);
      editBtn.hidden = !isMyStackEnabled();
      void 箱を描く(いま);
    };
    setBtn.addEventListener("click", () => {
      openEditionChooser({ 試験も: 管理者, onChanged: () => refreshSet() });
    });
    setRow.append(setArt, setNow, setBtn);
    setBox.appendChild(setRow);
    setBox.appendChild(editBtn);
    const setHint = document.createElement("div");
    setHint.className = "home-match-choice-difficulty-hint";
    // ⚠ 説明も分ける——管理者でない人に 0th拡張・まぜるの話をしても、その札は並ばない。
    setHint.textContent = t(管理者 ? "home.matchChoice.cardSetHint" : "home.matchChoice.deckPickHint");
    setBox.appendChild(setHint);
    説明を畳む(setLabel, setHint);
    refreshSet();
    details.appendChild(setBox);
  }

  // 🔴【#850・続き874】**「使うカード」と「山札」を隣どうしにする。**
  //   ユーザー指摘「使うカードと山札の項目ってあわせたほうがよくない？」。
  //   どちらも「**何のカードで遊ぶか**」なので、離れていると2回考えることになる。
  //   ⚠ 格子（続き848 の auto-fit 2列）は**DOM の順に行で詰める**ので、
  //     「使うカード」を「山札」の**直前**へ動かすだけで**同じ行に並ぶ**:
  //       1行目 強さ ｜ 人数   2行目 **使うカード ｜ 山札**   3行目 対戦ルール
  //   ⚠ 片方しか無い時（管理者でない／マイ山札が無い）は**並べ替えない**＝今までどおり。
  //   ⚠ 作る順は変えていない（作る所は条件が入り組んでいるので、**できあがってから並べ替える**）。
  {
    // 🔴【#859・続き881】**「使うカード」と「山札」は1つになった**ので、対はもう無い。
    //   ⚠ 組は「変える」ボタン（`.home-match-choice-edition-row`）で見分ける
    //     ——管理者でない人には `home-match-choice-testmode` が付かないため。
    const 使うカード = details.querySelector(".home-match-choice-edition-row")?.closest(".home-match-choice-difficulty") || null;
    const 山札 = null;
    // 対戦ルールの組は「ルールのボタン」を持つ組。
    const ルール = details.querySelector(".home-match-choice-rule-btn")?.closest(".home-match-choice-difficulty") || null;
    if (使うカード && 山札) {
      // 🔴🔴 **DOM で隣どうしにするだけでは足りない。** 2列の格子は**行で詰める**ので、
      //   対（使うカード・山札）が**偶数番目から始まらないと斜めに割れる**
      //   （実測: 強さ0・人数1・ルール2・使うカード3・山札4 ⇒ 使うカードは1行目の右、
      //    山札は2行目の左＝**同じ行に並ばない**。最初これで通してしまった）。
      //   ⇒ 対を**3番目と4番目**（0から数えて2・3）に置く＝人数のすぐ後ろへ。
      //     あわせて**対戦ルールは最後へ**（いちばん背が高いので、最後の行に置くと収まりもよい）。
      //   並びは「強さ｜人数」「**使うカード｜山札**」「対戦ルール」になる。
      //   ⚠ 1列になる狭い端末では、そのまま縦に並ぶだけ（対は隣どうしのまま）。
      details.insertBefore(使うカード, 山札);
      if (ルール) details.appendChild(ルール);
    }
  }

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "home-match-choice-cancel";
  cancel.textContent = t("common.back");
  cancel.addEventListener("click", closeMatchChoiceModal);
  panel.appendChild(details);
  refreshDetailsToggle(); // 文言と「設定を変えています」の1行を、開く前に一度そろえる
  // 🔴【#824・続き848】「はじめる」と「戻る」を1つの箱に入れる。
  //   PC では今までどおり縦に積まれる（箱はただの入れ物）が、**横長の端末では
  //   横に並べて1段ぶん縮める**（style.css の `.home-match-choice-foot`）。
  //   ⚠ DOM の順は**今までどおり はじめる → 戻る**（縦に積まれる PC の見え方を変えない）。
  //     横に並べた時の左右（#746: やめる側が左・進む側が右）は **CSS の `order` 1か所**で
  //     決める——並べ替えを DOM でやると、片方が出ない形（2択の画面）で取りこぼす。
  const foot = document.createElement("div");
  foot.className = "home-match-choice-foot";
  // 【#647 の直し】CPU だけの形では、ここに「はじめる」を置く（2択の代わり）。
  // ⚠ 二度押しで2回始まらないように、押したら無効にする。
  if (cpuだけ) {
    const start = document.createElement("button");
    start.type = "button";
    start.className = "home-match-choice-start";
    start.textContent = t("home.matchChoice.cpuStart");
    start.addEventListener("click", async () => {
      if (start.disabled) return;
      start.disabled = true;
      closeMatchChoiceModal();
      await startCpuBattleFromHome();
    });
    foot.appendChild(start);
  }
  if (cpuだけ) {
    // 🔴【続き925】「段位に挑む」。CPU戦の設定パネルは既に4組で詰まっている（スマホでは
    //   2列に折り返す＝続き848）ので、7段ぶんは**全画面の別ページ**に出す。
    const 段位 = document.createElement("button");
    段位.type = "button";
    段位.className = "home-match-choice-rank-btn";
    段位.textContent = t("cpurank.open");
    段位.addEventListener("click", () => {
      closeMatchChoiceModal();
      openCpuRankScreen({
        onPick: (r) => {
          void startCpuBattleFromHome(r);
        },
      });
    });
    panel.appendChild(段位);
    // 🔴【続き926】**今日の挑戦**を1行だけ。開いた時に「今日は何をするか」が決まっているのが、
    //   継続にはいちばん効く（ユーザー要望「目的は継続して遊んでもらうこと」）。
    const 今日の行 = document.createElement("div");
    今日の行.className = "home-match-choice-today";
    const 段 = getTodayCpuRank(getClearedCpuRank());
    const 今日 = getTodayChallengeState();
    今日の行.textContent = 今日.達成した
      ? t("cputoday.done", { name: rankLabel(段), n: 今日.streak })
      : t("cputoday.todo", { name: rankLabel(段) });
    panel.appendChild(今日の行);
  }
  foot.appendChild(cancel);
  panel.appendChild(foot);

  // 背景クリックでも閉じる（パネル内クリックは伝播させない）。
  back.addEventListener("click", closeMatchChoiceModal);
  panel.addEventListener("click", (e) => e.stopPropagation());

  back.appendChild(panel);
  overlayEl.appendChild(back);
  matchChoiceEl = back;
}

// ═══════════ 【2026-11-14・続き704】試作のレイアウトをホーム画面へ（?ui=v2 の時だけ）═══════════
// ユーザーの問い「以前描画提案してくれたやつとほぼ同じようにできる？今は既存のレイアウトありきで
// 雰囲気を変えてるだけだよね？？」→ そのとおりだったので、**組み立てから変える**。
//
// 🔴 **既定の画面は1行も変えない。** `isUiV2()` の時だけこちらを組み立て、
//   v2 に決まったら古い方を消す（ユーザーと合意した段取り）。
//
// 試作（project/Main.dc.html）との対応:
//   ・左に縦のアイコン列（試作 104px）→ **112px**（指で押せる方へ少し広げた）
//   ・上に見出しの行（英字の肩書き＋「ホーム」＋右に告知）
//   ・本体は2列（左＝ランク戦の大きな札／右＝遊ぶ入口の札）
//
// ⚠ **試作に在って、このアプリに無いもの**: 「パックを開ける」。タイルが無いので置かない
//   （中身の無い札を並べるより、在る8つを意味のある場所へ割り振る）。
// ⚠ **行き先は重複させない。** 左の列＝マイページ・図鑑・ランキング・お知らせ（見る所）、
//   本体＝ランク戦・CPU＆フレンドリー・物語チュートリアル・ショップ（遊ぶ・買う所）。
//   試作どおり左の列は**本当に押せる道**で、飾りではない。
// 🔴 **文字の大きさは試作の値をそのまま使えない。** ステージ(1600x900)は画面に合わせて
//   縮むので、スマホ横（932x430）では倍率 0.478 ＝ 試作の 12px は**実画面 5.7px**。
//   ⇒ 読ませたい文字は **25px（1.56rem）以上**にしてある。英字の肩書きは飾りなので小さめ。
// 🔴【2026-11-14・続き705】v2 専用の線画アイコン（ユーザー判断「ホーム画面の既存の
//   メニューアイコンも流用しなくていいよ！」）。
//   既定のアイコンは**水彩の絵**で、試作のアイボリー＋金の線画とは別の世界のもの。
//   ⇒ 四隅の線画（assets/ui-v2/corner-*.svg）と同じ**金の細い線**で描き直す。
//   ⚠ **画像ファイルを1枚も増やさない**（画像は「幅×高さ×4バイト」でメモリを食う＝#223・#607）。
//     インラインSVGなので、大きさを変えてもぼけないし、色は currentColor で親から継ぐ。
//   ⚠ 既定の見た目では使わない（v2 の組み立てからしか呼ばない）。
const V2_ICON = {
  // ランク戦＝王冠
  ranked:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.2 17.4 5 7.2l4 4.6 3-6.4 3 6.4 4-4.6 1.8 10.2z"/><path d="M4.6 20.2h14.8"/></svg>',
  // CPU＆フレンドリー＝向かい合う2つのキューブ（#647 で分ける前の1枚。残してある）
  match:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.6 8.6 6 6.8l3.4 1.8v4L6 14.4l-3.4-1.8z"/><path d="M14.6 11.4 18 9.6l3.4 1.8v4L18 17.2l-3.4-1.8z"/><path d="M9.8 11.6h4.4"/></svg>',
  // 【#647】CPU戦＝キューブと、向かい合う四角い相手（機械）
  cpu:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.6 8.6 6 6.8l3.4 1.8v4L6 14.4l-3.4-1.8z"/><rect x="14.4" y="8.4" width="7.2" height="7.2" rx="1.2"/><path d="M16.8 11.4h.01M19.2 11.4h.01M16.9 13.8h2.2"/><path d="M9.8 11.6h4.4"/></svg>',
  // 【#647】フレンドリーマッチ＝2つのキューブが向かい合う（人と人）
  friendly:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.6 8.6 6 6.8l3.4 1.8v4L6 14.4l-3.4-1.8z"/><path d="M14.6 11.4 18 9.6l3.4 1.8v4L18 17.2l-3.4-1.8z"/><path d="M9.8 11.6h4.4"/></svg>',
  // 物語チュートリアル＝案内（方位磁針）
  tutorial:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.4"/><path d="M15.4 8.6 13.4 13.4 8.6 15.4l2-4.8z"/></svg>',
  // 【続き1097】詰め7シェイズ＝盤面のマスに立つ旗（解く目印）
  puzzle:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.6" y="3.6" width="16.8" height="16.8" rx="1.6"/><path d="M9.2 3.6v16.8M14.8 3.6v16.8M3.6 9.2h16.8M3.6 14.8h16.8"/><path d="M12 7.4v9.2M12 7.4l4 1.6-4 1.6"/></svg>',
  // ショップ＝手提げ袋
  shop:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.8 7.8h14.4l-1.2 12.4H6z"/><path d="M8.8 7.8a3.2 3.2 0 0 1 6.4 0"/></svg>',
  // マイページ＝人
  mypage:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.2" r="3.4"/><path d="M4.8 20.4a7.2 7.2 0 0 1 14.4 0"/></svg>',
  // 図鑑＝開いた本
  codex:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.4C9.6 4.9 7 4.4 4 4.4v13.2c3 0 5.6.5 8 2 2.4-1.5 5-2 8-2V4.4c-3 0-5.6.5-8 2z"/><path d="M12 6.4v13.2"/></svg>',
  // ランキング＝表彰台
  ranking:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.6 20.4v-4.8h5v4.8z"/><path d="M9.6 20.4V9.6h5v10.8z"/><path d="M15.6 20.4v-7.2h5v7.2z"/></svg>',
  // お知らせ＝巻いた紙
  news:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.6 4.8h12.8v14.6H3.6z"/><path d="M6.4 8.6h7.2M6.4 11.8h7.2M6.4 15h4.4"/><path d="M16.4 8.6h4v8.6a2.2 2.2 0 0 1-4 .6"/></svg>',
};

// v2 のタイルの絵を線画へ差し替える。絵が無い key はそのまま（既定の絵が出る）。
function applyV2Icon(el, key) {
  const svg = V2_ICON[key];
  if (!svg) return;
  const host = el.querySelector(".home-screen-tile-icon");
  if (!host) return;
  host.innerHTML = svg;
  host.classList.add("is-v2-icon");
}

function buildHomeV2(overlayEl, parts) {
  const tileByKey = new Map();
  for (const tile of 出すタイル()) tileByKey.set(tile.key, tile);
  const 作る = (key) => {
    const tile = tileByKey.get(key);
    return tile ? buildTile(tile) : null;
  };

  // ── 左の縦のアイコン列（見る所へ行く道）
  const rail = document.createElement("div");
  rail.id = "home-v2-rail";
  // 🔴【ユーザーの問い「添付１のこれは何？」】ここには試作にならってロゴの印を置いていたが、
  //   "S:7" という略号は**何のことか分からない**という指摘。⇒ このゲームそのものの印＝
  //   **七色の点**に替えた（押せるものではなく、列の天を締めるだけの飾り）。
  const mark = document.createElement("div");
  mark.id = "home-v2-rail-mark";
  for (const c of ["red", "orange", "yellow", "green", "blue", "pink", "purple"]) {
    const dot = document.createElement("span");
    dot.className = "home-v2-rail-dot";
    dot.style.background = "var(--color-" + c + ")";
    mark.appendChild(dot);
  }
  rail.appendChild(mark);
  for (const key of ["mypage", "codex", "ranking", "news"]) {
    const el = 作る(key);
    if (el) {
      el.classList.add("is-rail");
      applyV2Icon(el, key);
      // 🔴 列の幅は狭い（実測でスマホは実画面47px）。「マイページ／マイデッキ編集」のような
      //   長い名前は入らないので、**列の中だけ短い名前**にする（押した先は同じ）。
      const lab = el.querySelector(".home-screen-tile-label");
      if (lab) lab.textContent = t("home.rail." + key);
      rail.appendChild(el);
    }
  }
  overlayEl.appendChild(rail);

  const main = document.createElement("div");
  main.id = "home-v2-main";
  overlayEl.appendChild(main);

  // ── 見出しの行（英字の肩書き＋「ホーム」＋右に告知）
  const header = document.createElement("div");
  header.id = "home-v2-header";
  const headLeft = document.createElement("div");
  const eyebrow = document.createElement("div");
  eyebrow.className = "home-v2-eyebrow";
  eyebrow.textContent = "HOME";
  const h1 = document.createElement("div");
  h1.id = "home-v2-title";
  h1.textContent = "7 SHADES OF S:EVEN";
  const sub = document.createElement("div");
  sub.id = "home-v2-subtitle";
  sub.textContent = t("home.subtitle");
  headLeft.append(eyebrow, h1, sub);
  header.appendChild(headLeft);
  // 🔴【続き733】7色のリング（デイリーチャレンジ／ウィークリー）。
  //   ⚠ **パックと同じ扱い**（管理者 かつ v2）。ここは v2 の組み立ての中なので v2 は自明、
  //     管理者かどうかだけ見る。普段は小さな輪だけ＝「スマートな表示」（ユーザー要望）。
  if (isAdminUser()) {
    try {
      const ring = buildDailyRing();
      ring.classList.add("is-v2-header");
      header.appendChild(ring);
    } catch (err) {
      console.error("daily ring failed", err);
    }
  }
  // クラウドファンディングの帯は、試作の「右の札」の位置へ（期限を過ぎたら parts.cf が null）。
  if (parts.cf) {
    parts.cf.classList.add("is-v2-header");
    header.appendChild(parts.cf);
  }
  main.appendChild(header);

  const body = document.createElement("div");
  body.id = "home-v2-body";
  main.appendChild(body);

  // ── 左の列：ランク戦を主役に
  const colL = document.createElement("div");
  colL.className = "home-v2-col";
  const hero = document.createElement("div");
  hero.id = "home-v2-hero";
  const heroTile = 作る("ranked");
  if (heroTile) {
    heroTile.classList.add("is-hero");
    applyV2Icon(heroTile, "ranked");
    hero.appendChild(heroTile);
  }
  // 現ランク表示は、試作のヒーローの中の「次のランクまで」の位置へ入れる。
  parts.rankArea.classList.add("is-v2-hero");
  hero.appendChild(parts.rankArea);
  colL.appendChild(hero);
  const shopTile = 作る("shop");
  if (shopTile) {
    shopTile.classList.add("is-wide");
    applyV2Icon(shopTile, "shop");
    colL.appendChild(shopTile);
  }
  // 🔴【#1034】ユーザー案「**ホームのパックを開けるを、ホームの左側のお知らせとかある
  //   ところに引っ越して、スクロール不要にした方が良くない？**」。
  //   数えた事実: 「パックを開ける」は右の列の**5番目**（続きから・はじめての人の案内が
  //   出ている時はさらに下）で、画面に収まらず**スクロールしないと出てこなかった**。
  //   ⇒ 左の列のショップの下へ。買う所（ショップ）と開ける所が隣り合うので筋も通る。
  //   ⚠ 右の列の一覧からは**外す**（両方に出すと2つ並ぶ）。
  const packsTile = 作る("packs");
  if (packsTile) {
    packsTile.classList.add("is-wide");
    applyV2Icon(packsTile, "packs");
    colL.appendChild(packsTile);
  }
  body.appendChild(colL);

  // ── 右の列：遊ぶ入口
  const colR = document.createElement("div");
  colR.className = "home-v2-col is-right";
  // はじめての人の「次にやること」は、在る時だけ右の列のいちばん上へ。
  // 🔴【続き756】「続きから」は**いちばん上**に置く（押してほしい物が一番先に見える）。
  if (parts.resumeCard) colR.appendChild(parts.resumeCard);
  if (parts.firstStep) {
    parts.firstStep.classList.add("is-v2");
    colR.appendChild(parts.firstStep);
  }
  // 【#647】CPU戦とフレンドリーマッチは分かれたので、右の列は3つ並ぶ。
  // 【続き726】管理者だけ「パックを開ける」が4つ目として加わる（作る() が null を返すので
  //   管理者でなければ**この行は何も足さない**）。
  // 🔴【続き1097】並べ方は**この鍵の一覧**で決まる。TILES に足しただけでは画面に出ない
  //   （実際に1度それで出なかった）。詰め7シェイズは「ひとりで遊ぶもの」なので CPU戦の次。
  // ⚠【#1034】"packs" はここから外し、**左の列**（ショップの下）へ移した。
  for (const key of ["cpu", "puzzle", "friendly", "tutorial"]) {
    const el = 作る(key);
    if (el) {
      el.classList.add("is-card");
      applyV2Icon(el, key);
      colR.appendChild(el);
    }
  }
  body.appendChild(colR);
}

function buildTile(tile) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = tile.status === "ready" ? "home-screen-tile" : "home-screen-tile is-soon";
  // 【2026-11-14】v2 のレイアウトが「どのタイルをどこに置くか」を名前で決められるように。
  // 既定の見た目では使わない（CSS 側で `body.ui-v2` の下だけが見る）。
  if (tile.key) btn.dataset.tile = tile.key;

  const iconEl = document.createElement("div");
  iconEl.className = "home-screen-tile-icon";
  if (tile.image) {
    // ユーザー作成のアイコン画像をそのまま表示（枠なし）。読み込み失敗時は絵文字へフォールバック。
    const img = document.createElement("img");
    img.src = tile.image;
    img.alt = "";
    img.className = "home-screen-tile-icon-img";
    img.addEventListener("error", () => {
      iconEl.textContent = tile.icon;
    });
    iconEl.appendChild(img);
  } else if (tile.svgKey && V2_ICON[tile.svgKey]) {
    // 【#647】絵を持たないタイルは線画で描く（絵文字だと浮くため）。
    iconEl.innerHTML = V2_ICON[tile.svgKey];
    iconEl.classList.add("is-line-icon");
  } else {
    iconEl.textContent = tile.icon;
  }
  btn.appendChild(iconEl);

  const labelEl = document.createElement("div");
  labelEl.className = "home-screen-tile-label";
  labelEl.textContent = t(tile.labelKey);
  btn.appendChild(labelEl);

  if (tile.status === "soon") {
    const badge = document.createElement("div");
    badge.className = "home-screen-tile-badge";
    badge.textContent = t("home.comingSoonBadge");
    btn.appendChild(badge);
  }

  // 未読お知らせがあれば「NEW」バッジ（ユーザー要望）。
  if (tile.showNewIfUnread && tile.showNewIfUnread()) {
    const newBadge = document.createElement("div");
    newBadge.className = "home-screen-tile-new-badge";
    newBadge.textContent = t("home.newBadge");
    btn.appendChild(newBadge);
  }

  // 🔴【#751・続き815】数のバッジ（いまは「開けていないパック」だけ）。
  //   ⚠ 0 なら作らない。タイルを作り直す時に毎回数え直すので、古い数が残らない。
  if (tile.showCount) {
    const n = tile.showCount();
    if (n > 0) {
      const countBadge = document.createElement("div");
      countBadge.className = "home-screen-tile-count-badge";
      countBadge.dataset.tile = tile.key || "";
      countBadge.textContent = String(n);
      btn.appendChild(countBadge);
    }
  }

  // 【#975】フレンドリーマッチの札に「◯部屋が募集中」。ランク戦と**同じクラス**を使う
  // （見た目を2つ持たない）。🔴 だから**どちらの札かは data-tile で見分ける**
  //   ——クラスだけで querySelector すると先に見つかった方を書き換えてしまう。
  if (tile.showRoomCount) {
    const roomBadge = document.createElement("div");
    roomBadge.className = "home-screen-tile-waiting-badge";
    roomBadge.style.display = "none";
    btn.appendChild(roomBadge);
  }

  // 続き162: ランク戦タイルに「今◯人が対戦相手を募集中」を表示（コールドスタート対策）。
  // 既定は非表示。openHomeScreen の待機人数ポーラー(updateRankedWaitingBadge)が更新する。
  if (tile.showWaitingCount) {
    const waitBadge = document.createElement("div");
    waitBadge.className = "home-screen-tile-waiting-badge";
    waitBadge.style.display = "none";
    btn.appendChild(waitBadge);
  }

  // ユーザー要望2026-09-02: ランク戦の「募集中の人が現れたらお知らせ」をまだONにしていない
  // 人に、その場でONにできるバッジを出す（既定は非表示。updateRankedNotifyBadgeが出し分ける）。
  // タイル自体が<button>なので、入れ子の<button>にはせずクリックだけ自前で拾い、伝播を止める
  // （押してもランク戦は始まらない）。
  if (tile.showNotifySuggest) {
    const notifyBadge = document.createElement("div");
    notifyBadge.className = "home-screen-tile-notify-badge";
    notifyBadge.setAttribute("role", "button");
    notifyBadge.tabIndex = 0;
    notifyBadge.textContent = t("home.notifyBadge");
    notifyBadge.title = t("home.notifyBadgeTip");
    notifyBadge.style.display = "none";
    const turnOn = (e) => {
      e.stopPropagation();
      e.preventDefault();
      enableRankedNotifyFromPrompt();
      notifyBadge.style.display = "none";
      showHomeToast(t("home.notifyEnabledToast"));
    };
    notifyBadge.addEventListener("click", turnOn);
    notifyBadge.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") turnOn(e);
    });
    btn.appendChild(notifyBadge);
  }

  btn.addEventListener("click", () => {
    if (tile.status !== "ready") {
      showComingSoonToast(t(tile.labelKey));
      return;
    }
    tile.onOpen();
    // 開いた後は未読でなくなるので、このタイルのNEWバッジを消す（お知らせはモーダルで
    // ホーム画面の上に開くため、ホーム自体は残る）。
    if (tile.showNewIfUnread && !tile.showNewIfUnread()) {
      btn.querySelector(".home-screen-tile-new-badge")?.remove();
    }
  });
  return btn;
}

export function openHomeScreen() {
  if (overlayEl) return;
  // 【続き602・2026-10-20】不具合報告をくれた人へのお礼を、ここで一度だけ見に行く。
  // 対局中には出さない（手が止まる）し、起動直後の案内モーダルとも重ならない。
  // 動的import（この画面の起動を重くしない）・投げっぱなし（失敗してもホームは開く）。
  void import("./bug-report-thanks.js").then((m) => m.maybeShowBugReportThanks()).catch(() => {});
  // 🔴【続き1121】**フレンドからの贈り物**が届いていたら、ここで開けてもらう
  //   （ユーザー要望「贈られた側の画面にでるもらった時の表示を豪華な演出にしたい」）。
  //   ⚠ **届いていなければ窓は1つも作らない**（通信1回だけで済ませる）。
  //   ⚠ お礼の窓と重ならないよう、**先に贈り物を全部見せてから**ではなく、
  //     どちらも「開いていたら出さない」作りなので、取ってくるのが遅い方が後に出る。
  //   ⚠ 投げっぱなし（失敗してもホームは開く＝続き423 の家族）。
  void import("./online.js")
    .then((m) => m.fetchMyGifts())
    .then(async (gifts) => {
      if (!gifts || !gifts.length) return;
      const r = await import("./gift-reveal.js");
      await r.maybeShowGiftReveal(gifts);
    })
    .catch((err) => console.error("gift reveal failed", err));
  // 【#444】届いているフレンド申請の数を、画面上部のマイページアイコンに出し直す
  // （ユーザー要望「フレンドの申請が来ていることが画面上部のどこかでわかるといいかも！」）。
  // 動的import・投げっぱなし（失敗してもホームは開く）。常時の見張りは置かない
  // ——申請は急ぐものではないので、ホームへ戻るたびに見れば足りる。
  void import("./friends-ui.js").then((m) => m.refreshFriendRequestBadge()).catch(() => {});
  // 🔴【続き1096】**対戦のお誘いだけは見張りを置く**（30秒おき）。フレンド申請と違って、
  //   誘いは相手が部屋で待っている＝急ぐもの。ホームへ来たここで始めて、以降は
  //   friend-invite.js が自分で回し続ける（二度呼んでも増えない）。
  //   ⚠ 画面が裏にある間は問い合わせを出さない（裏の人へはプッシュが届く）。
  void import("./friend-invite.js").then((m) => m.startFriendInviteWatch()).catch(() => {});
  // #210: どの経路でホームへ戻っても勝利ファンファーレは止める（対戦終了パネルの各ボタン
  // だけでなく、最小化してから戻る等の経路もあるため、ここで一括して面倒を見る）。
  // あわせて盤面のBGMも止める（ユーザー報告2026-09-02「対戦後、ホーム画面に戻っても
  // 盤面の時のBGMのまま」）。対局へ戻れば initGameBgmAutoStart 側で鳴り直す。
  // #216（ユーザー報告2026-09-03「対戦終了後、ホームに戻ってもBGMが鳴らない」）:
  // 盤面のBGMを止めるだけだと無音になってしまうので、タイトル画面と同じBGMへ切り替える。
  void import("./sound.js")
    .then((m) => {
      m.stopVictoryBgm();
      m.stopGameBgm();
      m.playWaitingBgm(); // ユーザー指定2026-09-03: ホーム画面は待機中BGM（とりあえず）
    })
    .catch(() => {});
  overlayEl = document.createElement("div");
  overlayEl.id = "home-screen";
  // 🔴【続き755】背景の先読み（6MB）はここで手放す。CSS の背景が同じ絵を掴むので暗転しない。
  releaseHomeBgPreload();
  // 【2026-11-14】試作のレイアウトを使うか。**ここで1回だけ決める**（途中で変わると半端になる）。
  const uiV2 = isUiV2();
  if (uiV2) overlayEl.classList.add("is-v2");

  const title = document.createElement("div");
  title.id = "home-screen-title";
  title.textContent = "7 SHADES OF S:EVEN";
  if (!uiV2) overlayEl.appendChild(title);

  const subtitle = document.createElement("div");
  subtitle.id = "home-screen-subtitle";
  subtitle.textContent = t("home.subtitle");
  if (!uiV2) overlayEl.appendChild(subtitle);

  // ═══ クラウドファンディングの帯（2026-11-08・ユーザー要望「アプリのホーム画面に
  //     クラファンのリンク載せれる？」→「上に帯で出す」）═══
  // 🔴 **終わったら自動で消える。** 期限を過ぎた告知が出たままになるのがいちばん格好悪い。
  //   日付は端末の時計で見る（サーバーに聞かない＝ホームの表示を1本の問い合わせにも
  //   依存させないため）。時計がずれている端末では多少前後するが、害は無い。
  // ⚠ 終わったらこのブロックごと消してよい（ui-text の home.cf.* と style.css の
  //   #home-screen-cf も一緒に）。
  const cf = buildCrowdfundingBanner();
  if (cf && !uiV2) overlayEl.appendChild(cf);

  // 現ランク表示（ログイン済みかつランクデータがある時だけ非同期で出す）。押すとランキングへ。
  const rankArea = document.createElement("div");
  rankArea.id = "home-screen-rank";
  rankArea.style.display = "none";
  if (!uiV2) overlayEl.appendChild(rankArea);
  renderHomeRank(rankArea);

  // はじめての人の「次にやること」（first-steps.js）。3歩を終えた人・✕で消した人には出ない。
  // 押した時の中身は、ホームが既に持っている入口をそのまま渡す（新しい導線を増やさない）。
  const firstStep = buildFirstStepCard({
    story: () => {
      closeHomeScreen();
      startEidosStory({ openHome: () => openHomeScreen() });
    },
    cpu: async () => {
      // 初めての1戦は1対1（いちばん短くて分かりやすい）。ホームのCPU戦と同じ手順。
      noteCpuBattlePlayed();
      try {
        const { startCpuBattle, runCpuBattleSetup } = await import("./cpu-battle.js");
        await startCpuBattle(2);
        closeHomeScreen(); // 盤面が空になってから見せる（続き379）
        setTimeout(() => {
          runCpuBattleSetup({ count: 2 }).catch((err) => console.error("runCpuBattleSetup failed", err));
        }, 60);
      } catch (err) {
        console.error("first-step CPU battle failed", err);
      }
    },
    online: async () => {
      // 相手が見つかる可能性が一番高いのはランク戦（待っている間はCPU練習もできる）。
      closeHomeScreen();
      try {
        const { startRankedMatchmaking } = await import("./ranked-match.js");
        await startRankedMatchmaking(() => openHomeScreen());
      } catch (err) {
        console.error("first-step ranked start failed", err);
        openHomeScreen();
      }
    },
  });
  if (firstStep && !uiV2) overlayEl.appendChild(firstStep);

  // 🔴【続き756】**自分の進行中の対局へ戻る札。** ふだんは何も出ない（1件も無ければ消える）。
  //   ⚠ **既定と v2 の両方に出す**——これは試作の飾りではなく「戻れない」を直す物なので、
  //     片方だけに出すと「ある時だけ出る」（#477 の家族）になる。
  //   ⚠ ホームを待たせない（中身は通信が終わってから入る＝#685 の家族）。
  const resumeCard = buildResumeMatchCard({
    onResume: () => {
      // 盤面を見せる。ホームが開いたままだと盤面を覆う（online-ui.js と同じ理由）。
      closeHomeScreen();
    },
  });
  if (resumeCard && !uiV2) overlayEl.appendChild(resumeCard);

  if (uiV2) {
    buildHomeV2(overlayEl, { cf, rankArea, firstStep, resumeCard });
  } else {
    const grid = document.createElement("div");
    grid.id = "home-screen-grid";
    for (const tile of 出すタイル()) grid.appendChild(buildTile(tile));
    overlayEl.appendChild(grid);
  }

  // ユーザー要望2026-09-02「ブラウザで開いた人にPWAを案内してボタン一つでホームに追加」。
  // 追加できる環境（Android Chrome等）ではボタンで即追加、iPhoneは手順を案内する。
  // 追加済み／「あとで」を押した端末では、この要素は非表示のまま残るだけ。
  overlayEl.appendChild(buildPwaInstallBanner());

  document.body.appendChild(overlayEl);
  // ユーザー要望（続き75）「ホーム画面やプロフ全画面でも上のオプションエリアのアイコン等は
  // 表示していてください」。full-screen-page-active共通クラス（style.css参照）。
  syncFullScreenPageActive();
  startRankedWaitingPoll(); // ランク戦タイルの待機人数表示（続き162）
  // ユーザー要望2026-09-01「ホーム画面に行く時に、現在このアプリはα版です、デバッグに
  // 協力してください的なモーダルを素人にもわかりやすく出したい」。アプリを開くたびに1回だけ
  // 出す（ホームへ戻るたびには出さない）。詳しくは alpha-notice.js を参照。
  // 🔴【続き1074】**規約への同意が先。** まだの人には、押されるまでこの先のお知らせを
  //   出さない（同意の箱の後ろで、お知らせが何枚も積み上がらないようにするため）。
  //   既に同意している人には何も起きず、今までどおりすぐ下へ進む。
  void ensureLegalConsent().then(() => {
    maybeShowAlphaNotice();
    // 取得は非同期。α版のお知らせと重ならないよう、少し待ってから出す（α版を閉じた頃に届く）。
    setTimeout(() => void maybeShowAnnouncement(), 1200);
  });
}

// ホーム画面の現ランク表示を非同期で描画する。未ログイン（getSelfRankがundefined）や
// ランクSQL未デプロイ（RPCエラー）の時は例外を握りつぶして非表示のままにする（graceful）。
async function renderHomeRank(container) {
  let info = null;
  try {
    info = await getSelfRank();
  } catch {
    return; // RPC未デプロイ等 → 非表示のまま
  }
  // 描画中にホーム画面が閉じられていたら何もしない。
  if (!info || !overlayEl || !overlayEl.contains(container)) return;
  container.innerHTML = "";
  const label = document.createElement("div");
  label.className = "home-rank-label";
  label.textContent = t("home.rankLabel");
  container.appendChild(label);
  // バッジ＋U型ゲージ＋宝石の合成表示（rank-showcase.js）を左上にコンパクトに出す（大きな
   // グリッドと重ならないよう控えめに。位置・サイズは管理者モードで調整可）。
  container.appendChild(
    buildRankShowcase(info.rank ?? 0, info.gauge ?? 0, info.legend_points ?? 0, { scale: 0.4 })
  );
  const nm = document.createElement("div");
  nm.className = "home-rank-name";
  nm.textContent = rankName(info.rank ?? 0);
  container.appendChild(nm);
  container.style.display = "flex";
  // クリックでランク戦の説明モーダルを開く（ユーザー要望2026-08-17）。以前は勝率等のランキング
  // 画面へ遷移していたが、それは戦績システムの「順位」でランク戦の段位とは別物のため紛らわしく、
  // 一旦「表示専用」にしていた。今回、ランクの仕組みを説明するモーダルへの入口にした。
  container.style.cursor = "pointer";
  container.title = t("home.rankAboutTitle");
  container.onclick = () => showRankExplanationModal();
}

// 続き162: ランク戦タイルの「今◯人が対戦相手を募集中」表示。ホーム画面が開いている間だけ、
// 待機人数を定期取得してタイルのバッジを更新する（コールドスタート対策。入る前に状況が見える）。
let rankedWaitTimer = null;
async function updateRankedWaitingBadge() {
  if (!overlayEl) return;
  // 🔴【#975】札は2つある（ランク戦とフレンドリーマッチ）。**どちらかをクラスだけで
  //   探すと、DOM で先に在る方を書き換えてしまう**ので data-tile で絞る。
  const badge = overlayEl.querySelector('[data-tile="ranked"] .home-screen-tile-waiting-badge');
  if (!badge) return;
  const notifyBadge = overlayEl.querySelector(".home-screen-tile-notify-badge");
  const user = await getCurrentUser();
  if (!user) {
    badge.style.display = "none";
    if (notifyBadge) notifyBadge.style.display = "none"; // 未ログインでは勧めない（通知はログイン前提）
    return;
  }
  // ユーザー要望2026-09-02: まだONにしていない人にだけ勧める。
  if (notifyBadge) notifyBadge.style.display = shouldSuggestRankedNotify() ? "" : "none";
  // 🔴【#677・2026-11-15】ここで pollRanked() を呼んではいけない。あれは先頭で
  //   **ハートビートを打つ**ので、待機中にアプリを閉じて戻ってきた人の古いキュー行が
  //   **この札のポーリング（15秒ごと）で生き返り続ける**＝いつまでもキューに残り、
  //   その自分1人が「1人が待機中」として出ていた（報告そのまま）。
  //   ⇒ 数えるだけの関数に替える（自分は数に入らない）。
  let res;
  try {
    res = await fetchRankedWaitingCount();
  } catch {
    return;
  }
  if (!overlayEl || !res) return;
  // 🔴 ホーム画面が出ているのに、まだキューに残っている＝**待機画面が無い状態で
  //   組まれる**ことになり、『対戦開始』を押せない（AFK扱いで外される）。
  //   押せない約束を残さないよう、自分でキューから抜ける。
  if (res.myStatus === "waiting") {
    logAction("diag-ranked-stale-queue-left", { from: "home-badge" });
    try {
      await leaveRankedQueue();
    } catch (e) {
      /* 抜けられなくても札を出さないだけ */
    }
    badge.style.display = "none";
    return;
  }
  const count = res.waitingCount || 0;
  if (count >= 1) {
    badge.textContent = t("home.waitingBadge", { count });
    badge.style.display = "";
  } else {
    badge.style.display = "none";
  }
}
// 【#975】フレンドリーマッチの札。数えるのは**掃除の後に残っている部屋**なので、
// 「いま誰かが居る部屋」の数になる（fetchOpenRoomCount の注を見よ）。
// ⚠ 0 の時は**出さない**——「0部屋」と書くと「誰も遊んでいない」と広告することになる。
async function updateFriendlyRoomBadge() {
  if (!overlayEl) return;
  const badge = overlayEl.querySelector('[data-tile="friendly"] .home-screen-tile-waiting-badge');
  if (!badge) return;
  const user = await getCurrentUser();
  if (!user) {
    badge.style.display = "none"; // 未ログインではビューを読めない（authenticated だけ）
    return;
  }
  let count = 0;
  try {
    count = await fetchOpenRoomCount();
  } catch {
    return; // 読めなかった時は今の表示のまま（0 と書いて嘘をつかない）
  }
  if (!overlayEl) return;
  if (count >= 1) {
    badge.textContent = t("home.roomBadge", { count });
    badge.style.display = "";
  } else {
    badge.style.display = "none";
  }
}

// 【#975】部屋の数は**1回おき（30秒ごと）**に数える。掃除のRPCを伴うので、
// ランク戦と同じ15秒で回すと待っているだけの人が倍の書き込みを起こす。
let 部屋を数える番 = 0;
function startRankedWaitingPoll() {
  stopRankedWaitingPoll();
  void updateRankedWaitingBadge();
  部屋を数える番 = 0;
  void updateFriendlyRoomBadge();
  rankedWaitTimer = setInterval(() => {
    void updateRankedWaitingBadge();
    部屋を数える番 += 1;
    if (部屋を数える番 % 2 === 0) void updateFriendlyRoomBadge();
  }, 15000);
}
function stopRankedWaitingPoll() {
  if (rankedWaitTimer) {
    clearInterval(rankedWaitTimer);
    rankedWaitTimer = null;
  }
}

export function closeHomeScreen() {
  stopRankedWaitingPoll();
  overlayEl?.remove();
  overlayEl = null;
  toastEl = null;
  matchChoiceEl = null; // overlayElごと消えるので参照だけリセット
  clearTimeout(toastTimer);
  syncFullScreenPageActive();
}

// ユーザー報告（続き74）「『ゲームを開始する』を押してもホーム画面が消えません」。
// online-ui.jsのinitOnlineUi()が部屋モーダル(#online-panel)を自動で閉じるのと
// 全く同じ「turnPlayerがnull→非nullに変わった瞬間だけを検知する」パターンを、
// ホーム画面自身にも独立して適用する（online-ui.js側の実装に依存せず、ホーム画面が
// 開いている間はどの経路でゲームが始まってもここで確実に閉じる）。
let wasGameStarted = false;
subscribe(() => {
  const started = Boolean(getState().turnPlayer);
  if (started && !wasGameStarted && overlayEl) closeHomeScreen();
  wasGameStarted = started;
});

// 言語切替（options-menuの言語セレクタ）でホーム画面が開いていれば作り直す（開いていない時は
// 次に開いた時点でt()が新しい言語で組む）。マッチ選択モーダルは開き直さない（開いていれば
// closeHomeScreenでoverlayごと消えるが、稀なケースなので許容）。
onLangChange(() => {
  if (overlayEl) {
    closeHomeScreen();
    openHomeScreen();
  }
});
