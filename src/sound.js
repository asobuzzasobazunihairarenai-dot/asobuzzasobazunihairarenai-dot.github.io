// 効果音の再生。実物の音声ファイル(音声/効果音/)は画像素材と同じ理由でgit管理外にし、
// assets/sounds/に英語名でコピーして使う（.gitignoreの/音声/・/assets/sounds/参照）。
// 音量は「マスター音量」（オプションメニューの基本設定、0〜1）と「効果音ごとの音量」
// （管理者モードの「効果音の音量（個別）」グループ、CSS変数として0〜100を保持）の
// 掛け算で最終的な再生音量を決める。

import { getState, subscribe } from "./state.js";
import { logAction } from "./action-log.js";
import { registerSyncedPref } from "./pref-registry.js";
import { noteStep } from "./crash-blackbox.js";

// ユーザー報告「iPhoneで基本設定のBGM音量を下げようとしたけど変化がありません」の
// 原因: iOS Safariは仕様として<audio>/<video>要素の.volumeプロパティのsetterを
// 無視する（ハードウェアの音量ボタン/サイレントスイッチだけを音量の決定権にするという
// Apple独自のポリシーで、古いiOSからずっとそう）。そのため.volumeを直接書き換える
// 今までの実装（applyLiveBgmVolume等）は、デスクトップ/Android等では効くがiOSだけ
// 無反応になる。唯一の回避策はWeb Audio API（AudioContext→GainNode）を経由すること
// ——GainNode.gain.valueはiOSでも実際の音量に反映される（Howler.js等の音声ライブラリが
// 同じ理由でこの方式を使っている）。BGM用の使い回しAudioインスタンスをGainNode経由の
// 出力に繋ぎ直し、以後は音量調整をGainNode側に一本化する（.volumeは常に1のままにして
// 二重に減衰しないようにする）。
let audioCtx = null;

// ---- スマホで別画面を開いている間は音を止める / iPhoneのマナーモードを尊重する ----
// ユーザー報告2026-08-17「スマホで別の画面を開いていてもBGMや効果音が鳴り続けています。
// 閉じてる間は鳴らない方が良いです。あとiPhoneのマナーモードを無視して音が鳴っている気も
// します」。2段構えで対処する：
//  (1) navigator.audioSession.type='ambient'（iOS 16.4+）。'ambient'カテゴリは
//      サイレント（マナー）スイッチで消音され、かつアプリがバックグラウンド/画面ロックに
//      なると自動で無音になる。iPhoneの2つの不満（マナーモード無視・裏でも鳴る）を両方直す。
//      Chrome等このAPIが無いブラウザでは何もしない（下の(2)で補う）。
//  (2) visibilitychange。ページが隠れたら再生中のBGMを一時停止し効果音も鳴らさない、
//      戻ったら隠れる直前に鳴っていたBGMだけ再開する（全プラットフォーム共通の保険）。
//      ※将来「通知音は閉じていても鳴らす」を足す時は、この効果音ゲートを通さない別経路にする。
let ambientSessionSet = false;
function ensureAmbientAudioSession() {
  if (ambientSessionSet) return;
  try {
    if (typeof navigator !== "undefined" && navigator.audioSession) {
      navigator.audioSession.type = "ambient";
      ambientSessionSet = true;
    }
  } catch (err) {
    /* 未対応環境は無視（visibilitychange側で対処する） */
  }
}

// ページが隠れた時に一時停止したBGMのAudio要素。戻った時にこれだけ再開する。
const bgmResumeOnVisible = new Set();
function allBgmAudios() {
  return [openingBgmAudio, gameBgmAudio, waitingBgmAudio, waitingIntroAudio, victoryBgmAudio];
}
// #221（ユーザー報告2026-09-03「スマホでゲーム画面を閉じる（収納する）とプンって音がなる」）:
// 鳴っている音を途中でいきなり止めると、波形が途切れて「プツッ／プン」というクリック音が出る
// （特にiOS）。止める直前にごく短く音量を絞ってから止めることで、この耳障りな音を防ぐ。
// 戻ってきた時のために元の音量は覚えておき、再開時に戻す。
const bgmVolumeBeforeFade = new WeakMap();
function fadeOutAndPause(a) {
  const startVolume = a.volume;
  bgmVolumeBeforeFade.set(a, startVolume);
  const steps = 6;
  const stepMs = 20;
  let i = 0;
  const tick = () => {
    i += 1;
    try {
      a.volume = Math.max(0, startVolume * (1 - i / steps));
      if (i >= steps) {
        a.pause();
        a.volume = startVolume; // 次に再生する時のために戻しておく
        return;
      }
    } catch (err) {
      try {
        a.pause();
      } catch (err2) {
        /* ignore */
      }
      return;
    }
    setTimeout(tick, stepMs);
  };
  setTimeout(tick, stepMs);
}

function handleVisibilityChange() {
  if (document.hidden) {
    // 隠れた瞬間、再生中のBGMを一時停止して覚えておく（効果音はplaySound側でゲートする）。
    for (const a of allBgmAudios()) {
      if (a && !a.paused) {
        bgmResumeOnVisible.add(a);
        try {
          fadeOutAndPause(a);
        } catch (err) {
          /* ignore */
        }
      }
    }
    // 効果音側（Web Audio）も、鳴っている途中で iOS にサスペンドされるとクリック音の元になる。
    // 明示的に suspend しておく（次に音を出す時 getAudioContext() が resume するので実害なし）。
    try {
      if (audioCtx && audioCtx.state === "running") audioCtx.suspend().catch(() => {});
    } catch (err) {
      /* ignore */
    }
  } else {
    // 【2026-09-09・続き505】戻ってきたら **先に AudioContext を resume する**。
    // BGMは createMediaElementSource でこの AudioContext を通しているので、context が
    // suspended のままだと「再生中なのに完全に無音」になる（要素は動いているので
    // paused では検知できず、原因が分からない不具合になる）。上の hidden 側で明示的に
    // suspend しているのに、ここで戻していなかった＝iPhoneでアプリを切り替えて戻ると
    // BGMだけ聞こえなくなる経路があった。
    try {
      if (audioCtx && audioCtx.state !== "running") audioCtx.resume().catch(() => {});
    } catch (err) {
      /* ignore */
    }
    // 戻ったら、隠れる直前に鳴っていたBGMだけ再開する。
    for (const a of bgmResumeOnVisible) {
      try {
        a.play().catch(() => {});
      } catch (err) {
        /* ignore */
      }
    }
    bgmResumeOnVisible.clear();
  }
}
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", handleVisibilityChange);
}

function getAudioContext() {
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) audioCtx = new Ctor();
  ensureAmbientAudioSession();
  // iOSはユーザー操作直後でもcontextがsuspended状態のままのことがあるため、
  // 呼ぶたびにresumeを試みておく（既にrunning中なら何もしない、無害な呼び出し）。
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  return audioCtx;
}

// audioElごとに1度しか呼べない（同じ要素で2回createMediaElementSourceを呼ぶと
// 例外になる）ため、呼び出し側のBGM生成コード（if (!xBgmAudio) { ... }の中）で
// Audioインスタンスの生成と同時に1回だけ呼ぶこと。AudioContext自体が使えない
// 古い環境ではnullを返し、呼び出し側は.volumeへのフォールバックに切り替える。
function attachGainNode(audioEl) {
  const ctx = getAudioContext();
  if (!ctx) return null;
  try {
    const source = ctx.createMediaElementSource(audioEl);
    const gainNode = ctx.createGain();
    source.connect(gainNode);
    gainNode.connect(ctx.destination);
    return gainNode;
  } catch (err) {
    console.error("attachGainNode failed", err);
    return null;
  }
}

// GainNode経由・.volumeフォールバックのどちらでも同じ呼び方で音量を設定できるようにする
// ヘルパー。gainNodeが使える時はそちらを正とし（iOSで確実に効くのはこちらだけ）、
// audio.volumeは1のまま固定して二重減衰を防ぐ。gainNodeが無い（取得失敗）環境だけ、
// 従来通りaudio.volumeに反映する。
function setBgmTrackVolume(audioEl, gainNode, volume) {
  if (gainNode) {
    gainNode.gain.value = volume;
    audioEl.volume = 1;
  } else {
    audioEl.volume = volume;
  }
}

// 【再生開始時のフェードイン】ユーザー報告2026-09-09「ホームに入って流れ始めるときだけ最初が
// 気になる」への対応。ループ素材は繋ぎ目を消すために末尾3秒を先頭へ重ねてあるので、ファイルの
// 0秒目は「曲の途中の音が最大音量で」始まる。無音から突然そこへ飛び込むと唐突に聞こえる。
//
// フェードインを**ファイルに焼き込んではいけない**——ループのたびにフェードインしてしまい、
// せっかく消した繋ぎ目が復活する。必ずここ＝再生開始時にかけること（tools/shrink-audio.mjs
// の冒頭にも同じ注意を書いてある）。
//
// タイマーはそのトラックのフェードアウトと同じ変数を共有する（timer引数）。共有しないと、
// フェードイン中に stop*Bgm が呼ばれた時にお互いを打ち消せず、音量を下げる処理と上げる処理が
// 同時に走り続ける。目標音量は毎回読み直す（getTarget）——固定値で捕まえると、フェード中に
// 音量スライダーを動かしても、フェード終了時に古い値へ巻き戻ってしまう。
// 【2026-09-09・続き505】BGMを mp3 から m4a(AAC) へ移した（続き503）ぶんのリスク止め。
// ユーザー報告「なぜかBGMが鳴ってない」を手元で再現できなかったので、次の2つを入れる。
//
// ① 万一その端末で m4a を再生できなかった時は、**残してある mp3 へ自動で切り替える**。
//    元の mp3 は消していない（続き503。古い sound.js がキャッシュされた端末で404に
//    しないため）ので必ず在る。切り替えは1回だけ（無限に往復しない）。
// ② 鳴らし始めた数秒後の状態を1回だけ行動ログに残す。「鳴っていない」の正体が
//    **そもそも始まっていない / 音量が0 / AudioContextが止まっている / ファイルを
//    再生できない** のどれなのかを、次の報告で推測せず特定できるようにする（続き473と
//    同じ考え方＝再現できない時は測れるようにしてから直す）。
function createBgmAudio(name) {
  const a = new Audio("assets/sounds/" + name + ".m4a");
  a.addEventListener("error", () => {
    if (a.dataset.so7Fallback) return; // 既に mp3 へ切り替え済み
    a.dataset.so7Fallback = "1";
    try {
      logAction("diag-bgm-fallback", { name, code: a.error ? a.error.code : null });
    } catch (err) {
      /* ログ失敗は無視 */
    }
    const wasPlaying = !a.paused;
    a.src = "assets/sounds/" + name + ".mp3";
    a.load();
    if (wasPlaying) a.play().catch(() => {});
  });
  return a;
}

const bgmDiagDone = new Set();
function watchBgm(name, audioEl, getGain, getTarget) {
  if (bgmDiagDone.has(name)) return; // 1回の起動につき1トラック1回だけ
  bgmDiagDone.add(name);
  setTimeout(() => {
    try {
      const g = getGain();
      logAction("diag-bgm", {
        name,
        src: (audioEl.currentSrc || audioEl.src || "").split("/").pop(),
        paused: audioEl.paused,
        t: Number(audioEl.currentTime.toFixed(2)),
        readyState: audioEl.readyState,
        err: audioEl.error ? audioEl.error.code : null,
        gain: g ? Number(g.gain.value.toFixed(3)) : null,
        elVol: Number(audioEl.volume.toFixed(3)),
        target: Number(getTarget().toFixed(3)),
        masterBgm: masterBgmVolume,
        ctx: audioCtx ? audioCtx.state : null,
        hidden: typeof document !== "undefined" ? document.hidden : null,
      });
    } catch (err) {
      /* ログ失敗は無視 */
    }
    // 🔴【#851・続き880】報告「BGMが鳴ってませんでした！」の正体は、この行が持っていた:
    //   `paused:false / t:1.51 / err:null / gain:0.18` ＝**要素は鳴っている**のに
    //   **`ctx:"suspended"`** ＝ AudioContext が止まっている。BGM は
    //   createMediaElementSource でこの context を通すので、**完全に無音**になる。
    //   ⚠ iOS の AudioContext は**人の操作の流れでしか resume できない**。だから
    //     ここで resume を叩き続けても、触ってくれるまでは running にならない。
    //   ⇒ ①触ってもらえた時に確実に拾えるよう、running になるまで見張る（initSoundUnlock の
    //     listener が毎回 resume を叩くので、触られた直後に running へ変わる）
    //     ②**変わったか／変わらなかったかを必ず記録する**——1枚の写真（3秒後）だけでは
    //     「このあと鳴ったのか、ずっと無音だったのか」が分からず、次も同じ所で止まる。
    try {
      if (audioCtx && audioCtx.state !== "running") 見張る(name);
    } catch (err) {
      /* 見張れなくても再生は続ける */
    }
  }, 3000);
}

// AudioContext が止まっていて音が出ない時だけ回る見張り（ふだんは1度も動かない）。
const 見張り済み = new Set();
function 見張る(name) {
  if (見張り済み.has(name)) return;
  見張り済み.add(name);
  const 始め = Date.now();
  const 限度 = 30000; // これを過ぎたら諦めて「ずっと無音だった」と残す
  const 間隔 = 500;
  const 見る = () => {
    const c = audioCtx;
    if (!c) return;
    if (c.state === "running") {
      try {
        logAction("diag-bgm-recovered", { name, afterMs: Date.now() - 始め });
      } catch (err) {
        /* ignore */
      }
      return;
    }
    // 触られていれば initSoundUnlock 側が resume を叩くが、こちらからも一度試す
    // （人の操作の直後に回ってくることがあるため。失敗しても害はない）。
    try {
      c.resume().catch(() => {});
    } catch (err) {
      /* ignore */
    }
    if (Date.now() - 始め >= 限度) {
      try {
        logAction("diag-bgm-stuck", { name, state: c.state, ms: Date.now() - 始め });
      } catch (err) {
        /* ignore */
      }
      return;
    }
    setTimeout(見る, 間隔);
  };
  setTimeout(見る, 間隔);
}

const BGM_FADE_IN_MS = 1400;
// 【#456・2026-11-03】ホーム・対局のBGMだけ、長く・立ち上がりを寝かせる。
// ユーザー要望「ループさせるために最初が違和感ある位置から曲が始まるからそれを隠したい」。
// 直線だと 0.2秒で既に 14% まで上がって頭が聞こえてしまうが、2.2乗なら 0.2% ＝ ほぼ無音。
const HOME_BGM_FADE_IN_MS = 3200;
const HOME_BGM_FADE_CURVE = 2.2;
function fadeInBgm(audioEl, gainNode, getTarget, timer, opts = {}) {
  if (timer.get()) clearInterval(timer.get());
  setBgmTrackVolume(audioEl, gainNode, 0);
  // 【2026-09-09・続き505】進み具合は「呼ばれた回数」ではなく**実際に経過した時間**で決める。
  // 回数で数えると、端末が重くて setInterval が遅れた分だけフェードが間延びする——実測で
  // 1フレーム135〜190msかかっている端末では、1.4秒のつもりが数秒〜十数秒かかり、その間
  // ずっとほぼ無音＝「BGMが鳴っていない」ように聞こえてしまう。時間で見れば、何回呼ばれても
  // 必ず 1.4 秒で鳴り切る（遅れた時は一段が大きくなるだけ）。
  const startedAt = Date.now();
  const 尺 = opts.durationMs ?? BGM_FADE_IN_MS;
  const 曲線 = opts.curve ?? 1; // 1 なら今までどおりの直線
  timer.set(setInterval(() => {
    const ratio = Math.min(1, (Date.now() - startedAt) / 尺);
    setBgmTrackVolume(audioEl, gainNode, getTarget() * (曲線 === 1 ? ratio : Math.pow(ratio, 曲線)));
    if (ratio >= 1) {
      clearInterval(timer.get());
      timer.set(null);
    }
  }, 30));
}

const SOUND_DEFS = {
  buttonPress: { path: "assets/sounds/button-press.mp3", cssVar: "--sound-volume-button-press" },
  handShuffle: { path: "assets/sounds/hand-shuffle.mp3", cssVar: "--sound-volume-hand-shuffle" },
  deckShuffle: { path: "assets/sounds/deck-shuffle.mp3", cssVar: "--sound-volume-deck-shuffle" },
  cardFlip: { path: "assets/sounds/card-flip.mp3", cssVar: "--sound-volume-card-flip" },
  cardPlace: { path: "assets/sounds/card-place.mp3", cssVar: "--sound-volume-card-place" },
  piecePlace: { path: "assets/sounds/piece-place.mp3", cssVar: "--sound-volume-piece-place" },
  cardDraw: { path: "assets/sounds/card-draw.mp3", cssVar: "--sound-volume-card-draw" },
  arrivalEffect: { path: "assets/sounds/arrival-effect.mp3", cssVar: "--sound-volume-arrival-effect" },
  lock: { path: "assets/sounds/lock.mp3", cssVar: "--sound-volume-lock" },
  turnSwitch: { path: "assets/sounds/turn-switch.mp3", cssVar: "--sound-volume-turn-switch" },
  // ユーザー要望「マスチェンジで入れ替わるときアニメで効果音を使用してください」
  // 「ジャンプ台で移動するときに次の効果音を使ってください」への対応。
  swap: { path: "assets/sounds/swap.wav", cssVar: "--sound-volume-swap" },
  jump: { path: "assets/sounds/jump.mp3", cssVar: "--sound-volume-jump" },
  // 【2026-10-31】勝利演出の7段ぶん（ElevenLabs で作ってユーザーが選んだもの）。
  // それまでは「カードを抜く音」「駒を置く音」「ターン切替の音」を流用していた（続き637 で判明）。
  // ⚠ 段ごとの音量は実測で決めてある（style.css の同名の変数のコメント参照）。
  // 【続き1221】1色ごとに鳴らすのをやめ、7色がそろう瞬間へ向けてひと続きで高まる（山は1.5秒の所）
  victoryRise: { path: "assets/sounds/victory-rise.mp3", cssVar: "--sound-volume-victory-color" },
  victoryColorAll: { path: "assets/sounds/victory-color-all-2.mp3", cssVar: "--sound-volume-victory-color-all" },
  victoryFan: { path: "assets/sounds/victory-fan-2.mp3", cssVar: "--sound-volume-victory-fan" },
  victoryGather: { path: "assets/sounds/victory-gather-2.mp3", cssVar: "--sound-volume-victory-gather" },
  victoryPulse: { path: "assets/sounds/heavy-thump.mp3", cssVar: "--sound-volume-victory-pulse" },
  victoryBurst: { path: "assets/sounds/victory-burst-2.mp3", cssVar: "--sound-volume-victory-burst" },
  victoryTitle: { path: "assets/sounds/victory-title-2.mp3", cssVar: "--sound-volume-victory-title" },
  // 【#440・2026-11-03】ゲート侵攻成功。ユーザー報告「ゲート侵攻成功した時がなんか静か」。
  //   それまでこの場面には音を鳴らすコードが1行も無かった（続き637 で調査済み）。
  //   ⚠ 音源は ElevenLabs で4候補作り、**数字で選んだ**（私は音を聴けない）。採ったのは
  //     芯（500Hz〜4kHz）が低音（<300Hz）より +16.6dB と最も中音寄りのもの。iPhone 本体の
  //     スピーカーは300Hz以下がほとんど出ないので、ここが聞こえるかどうかを決める
  //     （続き641 の S5＝脈動が「低音に全振りでスマホでほぼ聞こえない」になった失敗の対策）。
  //     -15 LUFS / 真のピーク -3 dBFS に整えてある（2.20秒）。
  gateInvasion: { path: "assets/sounds/gate-invasion-2.mp3", cssVar: "--sound-volume-gate-invasion" },
  // 🔴【続き1221】末尾が -2 の音は、同じ場面を商用に使える形で作り直した物（ユーザーが聞き比べて選択）。前の版は古い端末のために残す。
  // 【続き1188】見せ場の音（ElevenLabs で4つずつ作り、ユーザーが聞き比べて選んだ物）。-15 LUFS・ピーク -3dB 台
  lockChain: { path: "assets/sounds/lock-chain-2.mp3", cssVar: "--sound-volume-lock" },
  // 光の門が破れる音。石の砕ける gate-break.mp3 は使わなくなったが、古い版の端末のために置いてある
  gateBreak: { path: "assets/sounds/gate-burst-2.mp3", cssVar: "--sound-volume-gate-invasion" },
  matchPoint: { path: "assets/sounds/match-point-2.mp3", cssVar: "--sound-volume-scene" },
  shieldBlock: { path: "assets/sounds/shield-block-2.mp3", cssVar: "--sound-volume-scene" },
  timeStop: { path: "assets/sounds/time-stop-2.mp3", cssVar: "--sound-volume-scene" },
  versusClash: { path: "assets/sounds/versus-clash-2.mp3", cssVar: "--sound-volume-scene" },
  heavyThump: { path: "assets/sounds/heavy-thump.mp3", cssVar: "--sound-volume-scene" }, // 重い一打（前は合成音）
  heartBeat: { path: "assets/sounds/heart-beat.mp3", cssVar: "--sound-volume-scene" }, // 1回ぶんの「ドクン」
  coins: { path: "assets/sounds/coins.mp3", cssVar: "--sound-volume-scene" }, // セヴルをもらった・払った時
  awakenAura: { path: "assets/sounds/awaken-aura-2.mp3", cssVar: "--sound-volume-scene" },
};

// オープニングBGM（ユーザー提供、音声/BGM/オープニング.mp3）。効果音(playSound)と違い
// ループ再生し続ける必要があるため、使い回す単一のAudioインスタンスを持つ。ブラウザの
// 自動再生制限により、ページ読み込み直後には再生できない（ユーザーの操作＝STARTボタン
// クリックが必要）ため、opening-screen.jsがそのクリックハンドラ内から呼ぶ設計にする。
let openingBgmAudio = null;
let openingBgmGain = null;

// 【BGMは常に1つだけ】ユーザー報告2026-09-03「マイページからホームに戻ったらタイトルのBGMが
// 鳴り始めて、CPU戦を開始してもそのBGMが鳴りやまなかった」への根本対策。以前は play*Bgm() が
// それぞれ自分のトラックを鳴らすだけで、**前のBGMを止めるのは呼び出し側の責任**だった。
// 画面遷移は数が多く（タイトル/ホーム/マイページ/ロビー/対局/勝利/対戦終了…）、どこか1か所で
// 止め忘れると重なって鳴り続ける。ここで「新しいBGMを鳴らす時は他を必ず止める」を1か所に
// まとめ、止め忘れという事故が構造的に起きないようにする。
// （呼び出し側に残っている stop*Bgm() は無害な二重呼び出しになるだけなので、そのままでよい）
function stopOtherBgms(keep) {
  if (keep !== "opening") stopOpeningBgm(250);
  if (keep !== "titleFilm" && keep !== "opening") stopTitleFilmSound(250);
  if (keep !== "game") stopGameBgm(250);
  if (keep !== "waiting") stopWaitingBgm(250);
  if (keep !== "victory") stopVictoryBgm(250);
}
// 🔴【#851・続き880】**止まっている AudioContext の上で BGM を始めない。**
//   iOS では「要素は鳴っているのに context が suspended ＝完全に無音」という形になり、
//   しかも `currentTime` だけが進むので、触った頃には**曲の頭が終わっている**。
//   （opening-screen.js の skipIntroToContent は、Googleログインから戻った時など
//     **人の操作を経ずに**鳴らし始める。あそこの注は「ブロックされても実害が無い」と
//     書いてあるが、本当は**ブロックされずに無音で進む**のがいちばん困る形だった。）
//   ⇒ context が止まっている間は始めず、**鳴らせるようになってから頭から**始める。
//   ⚠ context そのものが無い端末（WebAudio 非対応）では**今までどおりすぐ始める**
//     （あちらは要素だけで鳴るので、待つと永久に鳴らない）。
//   ⚠ 待っている間に別の曲が始まったら、待っていた方は**捨てる**（token で見分ける）。
let bgm待ち番号 = 0;
let openingPending = false; // 待っている間に止められたら、許可が下りても鳴らさない
function 鳴らせるようになったら(fn) {
  const 私の番号 = ++bgm待ち番号;
  const 限度 = Date.now() + 600000;
  const 見る = () => {
    if (私の番号 !== bgm待ち番号) return; // 別の曲が始まった＝この待ちは捨てる
    const c = audioCtx;
    if (!c || c.state === "running") { fn(); return; }
    try { c.resume().catch(() => {}); } catch (err) { /* ignore */ }
    if (Date.now() > 限度) return;
    setTimeout(見る, 200);
  };
  見る();
}

export function playOpeningBgm() {
  stopOtherBgms("opening");
  // ⚠ **先に context を作らせてから**見る。`audioCtx` は getAudioContext() が初めて
  //   呼ばれるまで null で、BGM の場合それは attachGainNode の中＝この判定より後。
  //   先に見ると「まだ null ＝止まっていない」と読んでしまい、素通りして無音で始まる。
  try { getAudioContext(); } catch (err) { /* 非対応端末では null のまま */ }
  // context が止まっているなら、鳴らせるようになってから**頭から**始める。
  if (audioCtx && audioCtx.state !== "running") {
    try { logAction("diag-bgm-deferred", { name: "opening", state: audioCtx.state }); } catch (err) { /* ignore */ }
    openingPending = true;
    鳴らせるようになったら(() => {
      if (openingPending) playOpeningBgm();
    });
    return;
  }
  openingPending = false;
  bgm待ち番号++; // ここから先は本当に始める＝待っているものがあれば捨てさせる
  if (!openingBgmAudio) {
    openingBgmAudio = createBgmAudio("opening-bgm");
    openingBgmAudio.loop = true;
    openingBgmGain = attachGainNode(openingBgmAudio);
  }
  openingBgmAudio.currentTime = 0;
  openingBgmAudio.play().catch(() => {});
  const openingTarget = () => Math.min(1, Math.max(0, masterBgmVolume * getPerSoundVolume("--sound-volume-opening-bgm")));
  fadeInBgm(openingBgmAudio, openingBgmGain, openingTarget, openingFadeTimer);
  watchBgm("opening", openingBgmAudio, () => openingBgmGain, openingTarget);
}

let bgmFadeIntervalId = null;
const openingFadeTimer = { get: () => bgmFadeIntervalId, set: (v) => { bgmFadeIntervalId = v; } };

// ゲーム本編に入ったら（オープニング画面が閉じたら）止める。ユーザー要望「音楽もプチっと
// 終わるんじゃなくてフェードアウトしてほしい」への対応で、即座にpauseするのではなく
// durationMsかけて音量を0まで滑らかに下げてから止める（opening-screen.js側の
// オーバーレイのフェードアウト時間=CLOSE_TRANSITION_MSと合わせて呼ばれる想定）。
export function stopOpeningBgm(durationMs = 600) {
  openingPending = false;
  if (!openingBgmAudio) return;
  if (bgmFadeIntervalId) clearInterval(bgmFadeIntervalId);
  const startVolume = openingBgmGain ? openingBgmGain.gain.value : openingBgmAudio.volume;
  const stepMs = 30;
  const steps = Math.max(1, Math.round(durationMs / stepMs));
  let step = 0;
  bgmFadeIntervalId = setInterval(() => {
    step++;
    const ratio = Math.max(0, 1 - step / steps);
    setBgmTrackVolume(openingBgmAudio, openingBgmGain, startVolume * ratio);
    if (step >= steps) {
      clearInterval(bgmFadeIntervalId);
      bgmFadeIntervalId = null;
      openingBgmAudio.pause();
      openingBgmAudio.currentTime = 0;
    }
  }, stepMs);
}

// 【続き1197】タイトルへ至る動画の音。動画そのものは音なしで流し、音はこちらで鳴らす
// （iPhone は動画の音量をページから変えられないため。ここなら音量の設定がそのまま効く）。
// 🔴【続き1201】ユーザー報告「オープニングムービーの音がない」。<audio> を触れた瞬間に鳴らしていたが、
//   指で触った時、許可が下りるのは**指を離した時**なので、断られたまま8秒間ずっと無音だった。
//   ⇒ 先に読み込んでおき、**鳴らせるようになった瞬間に、映像の進んだ位置から**鳴らす。
// ファイルの頭が動画の頭（1コマ目）。使い終えたら波形は手放す（約3MB）。
const TITLE_FILM_PATH = "assets/sounds/title-film-v2.mp3";
let titleFilmLoad = null; // 読み込み中・済みの Promise
let titleFilmBuffer = null;
let titleFilmNodes = null; // { src, gain }
let titleFilmToken = 0;

// { prepare: true } … 読み込むだけで、鳴らさない（タイトルを組み立てた時に呼ぶ）
export function playTitleFilmSound({ prepare = false } = {}) {
  const ctx = getAudioContext();
  if (!ctx) return; // 音の仕組みが無い古い端末では、映像だけ流す
  if (!titleFilmLoad) {
    const load = fetch(TITLE_FILM_PATH)
      .then((r) => r.arrayBuffer())
      .then((buf) => ctx.decodeAudioData(buf))
      .then((decoded) => {
        if (titleFilmLoad === load) titleFilmBuffer = decoded; // 待つ間に止められていたら捨てる
      });
    titleFilmLoad = load;
    load.catch((err) => {
      logAction("diag-sound-play-failed", { name: "titleFilm", phase: "decode", errorName: err?.name ?? null });
    });
  }
  if (prepare) return;
  stopOtherBgms("titleFilm");
  const token = ++titleFilmToken;
  const startedAt = performance.now();
  const tryStart = () => {
    if (token !== titleFilmToken) return;
    const late = (performance.now() - startedAt) / 1000;
    if (late > 8) return;
    if (!titleFilmBuffer || ctx.state !== "running") {
      if (ctx.state !== "running") ctx.resume().catch(() => {});
      setTimeout(tryStart, 40);
      return;
    }
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = titleFilmBuffer;
    const volume = Math.min(1, Math.max(0, masterBgmVolume * getPerSoundVolume("--sound-volume-title-film")));
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(volume, ctx.currentTime + 0.06); // 途中から入る時のプツッという音を防ぐ
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(0, late);
    titleFilmNodes = { src, gain };
    if (late > 1) logAction("diag-title-film-late", { ms: Math.round(late * 1000) });
  };
  tryStart();
}

export function stopTitleFilmSound(durationMs = 600) {
  titleFilmToken++; // まだ鳴っていなくても、待っている物は止める
  const nodes = titleFilmNodes;
  titleFilmNodes = titleFilmBuffer = titleFilmLoad = null;
  if (!nodes || !audioCtx) return;
  try {
    const t = audioCtx.currentTime;
    nodes.gain.gain.cancelScheduledValues(t);
    nodes.gain.gain.setValueAtTime(nodes.gain.gain.value, t);
    nodes.gain.gain.linearRampToValueAtTime(0, t + durationMs / 1000);
    nodes.src.stop(t + durationMs / 1000 + 0.05);
  } catch (err) {
    /* もう終わっている */
  }
}

// ユーザー要望「ゲーム時のBGM追加しました。ゲーム開始時から流れるようにしたいです」
// への対応。オープニングBGMと同じ「使い回す単一のAudioインスタンス、ループ再生」
// 方式にする。
let gameBgmAudio = null;
let gameBgmGain = null;
let gameBgmName = ""; // いまの曲。背景ごとに違う（続き1243）
const gameBgmTracks = new Map(); // 名前 → { audio, gain }。一度作った物は使い回す
let gameBgmPlayFailLogs = 0;
const gameBgmTarget = () => Math.min(1, Math.max(0, masterBgmVolume * getPerSoundVolume("--sound-volume-game-bgm")));

// --- 【続き1237・1243】対局の曲と、その上に重ねる音 ------------------------------
// 曲は背景ごとに違う。上に、決着が近づいた時の音（tension）と、背景と時間に合わせた環境音（ambience）を重ねる。
// tension は、誰かが5色そろえたら1段目、6色（あと1色）で2段目。数字はその段での大きさ（0＝鳴らさない）。
// 弦は「ド」の長い音。灰色の世界の曲は低い音が「ド」と「ラ♭」を行き来するので、どこに重ねても濁らない。
//   青の国の曲は和音が次々に変わり、何半音ずらしても濁る所が出る（測って確かめた）ので、弦を使わず太鼓だけ。
// 🔴 曲を差し替えたり背景を足したりしたら、弦の音の高さが合うかを必ず測る。
// 音のファイルは、前後に0.5秒ずつ余白（続きの音）が付いている。輪は 0.25秒目から length 秒ぶん。
//   余白ごと繰り返すとつなぎ目が二重になるので、loopStart / loopEnd を必ず使う。
// 環境音は曲より約16dB小さく作ってある（長く鳴る音は、大きいとうるさい）。時間は 朝・昼・夕方・夜 の順。
const LOOP_LENGTH = { "tension-strings": 24.5508 }; // 書いていない物は 24.48
const GAME_SCENES = {
  world: { bgm: "game-bgm", tension: { "tension-strings": [1, 1], "tension-drum": [0, 1] }, ambience: ["ambience-wind", "ambience-wind", "ambience-wind", "ambience-wind"] },
  blue: { bgm: "blue-bgm", tension: { "tension-drum": [0.5, 1] }, ambience: ["ambience-blue-day", "ambience-blue-day", "ambience-blue-dusk", "ambience-blue-night"] },
};
let readGameScene = null; // main.js が渡す。{ id: 背景, time: 0〜3 }（sound.js から background.js を読むと輪になる）
export function registerGameScene(fn) {
  readGameScene = fn;
}
const gameScene = () => {
  const now = readGameScene?.() ?? {};
  const scene = GAME_SCENES[now.id];
  return scene ? { ...scene, ambience: scene.ambience[now.time ?? 0] } : { ...GAME_SCENES.world, ambience: null }; // 平らな背景は曲だけ
};
let tensionLevel = 0; // 0=ふつう 1=誰かが5色 2=誰かが6色。盤を見て main.js が決める
let gameBgmOn = false;
let tensionMaster = null; // 曲と同じ音量のつまみ
const tensionPlaying = new Map(); // 名前 → { gain, src, volume }

export function setTensionLevel(level) {
  if (level === tensionLevel) return;
  tensionLevel = level;
  applyTension();
}

// 盤を描き直すたびに呼ばれる。背景か時間が変わっていれば、曲と環境音を合わせる
let followedScene = "";
export function followGameScene() {
  if (!gameBgmOn) return;
  const { bgm, ambience } = gameScene();
  if (followedScene === bgm + ambience) return;
  followedScene = bgm + ambience;
  if (bgm !== gameBgmName) playGameBgm();
  else applyTension(6);
}

function applyTension(fadeOutSec = 1.5) {
  const master = gameBgmTarget();
  if (tensionMaster && audioCtx) tensionMaster.gain.setTargetAtTime(master, audioCtx.currentTime, 0.1);
  const want = new Map();
  if (gameBgmOn && master > 0) {
    const { tension, ambience } = gameScene();
    if (tensionLevel) for (const [name, volumes] of Object.entries(tension)) if (volumes[tensionLevel - 1]) want.set(name, volumes[tensionLevel - 1]);
    if (ambience) want.set(ambience, 1);
  }
  for (const [name, now] of [...tensionPlaying]) {
    if (want.has(name)) continue;
    tensionPlaying.delete(name);
    if (!now.src) continue; // まだ読み込み中。読み終わった時に、消されていれば鳴らさない
    now.gain.gain.cancelScheduledValues(audioCtx.currentTime);
    now.gain.gain.setTargetAtTime(0, audioCtx.currentTime, fadeOutSec / 4);
    now.src.stop(audioCtx.currentTime + fadeOutSec * 1.6);
  }
  for (const [name, volume] of want) {
    const now = tensionPlaying.get(name);
    if (!now) void startTensionLayer(name, volume);
    else if (now.volume !== volume) {
      now.volume = volume;
      now.gain?.gain.setTargetAtTime(volume, audioCtx.currentTime, 1.2);
    }
  }
}

async function startTensionLayer(name, volume) {
  const mine = { volume };
  tensionPlaying.set(name, mine);
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    // 5秒ほどで消える効果音と違って大きい（1つ約5MB）ので、使う間だけ持つ。終わればそのまま捨てられる
    const buffer = await ctx.decodeAudioData(await (await fetch(`assets/sounds/${name}.mp3`)).arrayBuffer());
    if (tensionPlaying.get(name) !== mine) return; // 読み込む間に、もう要らなくなった
    if (!tensionMaster) {
      tensionMaster = ctx.createGain();
      tensionMaster.gain.value = gameBgmTarget();
      tensionMaster.connect(ctx.destination);
    }
    mine.gain = ctx.createGain();
    mine.gain.gain.value = 0;
    mine.gain.gain.setTargetAtTime(mine.volume, ctx.currentTime, 1.2); // ゆっくり入る
    mine.src = ctx.createBufferSource();
    mine.src.buffer = buffer;
    mine.src.loop = true;
    mine.src.loopStart = 0.25;
    mine.src.loopEnd = 0.25 + (LOOP_LENGTH[name] ?? 24.48);
    mine.src.connect(mine.gain).connect(tensionMaster);
    mine.src.start(0, 0.25);
  } catch (err) {
    if (tensionPlaying.get(name) === mine) tensionPlaying.delete(name); // 曲だけで続ける
  }
}

// 【続き1246】相手（エイドス）の声。大きさは「効果音の音量」と一緒。使う時に読み、鳴り終われば捨てる。
// 読むのに手間取ったら（0.8秒）鳴らさない＝文字だけ先に出て、声が遅れて来るのを防ぐ。
const VOICE_DIR = "assets/sounds/voice/";
let voiceNow = null;
const 声を読む = async (ctx, name) => ctx.decodeAudioData(await (await fetch(`${VOICE_DIR}${name}.mp3`)).arrayBuffer());
let 次の声 = null; // { name, buffer }（1つだけ持つ）
/** 次に話す声を、すぐ鳴らせる形まで先に作っておく（混んだ端末では、作るのに何秒もかかる）。 */
export function prepareVoice(name) {
  if (次の声?.name === name || masterVolume * getPerSoundVolume("--sound-volume-voice") <= 0) return;
  const ctx = getAudioContext();
  if (ctx) 次の声 = { name, buffer: 声を読む(ctx, name).catch(() => null) };
}
export async function playVoice(name, 待てる = 800) {
  stopVoice();
  if (typeof document !== "undefined" && document.hidden) return false;
  const volume = Math.min(1, masterVolume * getPerSoundVolume("--sound-volume-voice"));
  const ctx = volume > 0 ? getAudioContext() : null;
  if (!ctx) return false;
  const mine = (voiceNow = { src: null, 支度中: true });
  const 先 = 次の声?.name === name ? 次の声.buffer : null;
  if (先) 次の声 = null;
  try {
    const from = performance.now();
    const buffer = (先 && (await 先)) || (await 声を読む(ctx, name));
    if (voiceNow !== mine || document.hidden || ctx.state !== "running" || performance.now() - from > 待てる) return false;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    mine.src = ctx.createBufferSource();
    mine.src.buffer = buffer;
    mine.src.connect(gain).connect(ctx.destination);
    mine.src.onended = () => (mine.src = null);
    mine.src.start();
    return true;
  } catch {
    return false; // 声が出なくても、文字は出ている
  } finally {
    mine.支度中 = false;
  }
}
/** いま声が鳴っているか（案内役が、話している間だけ光る）。 */
export const isVoicePlaying = () => !!voiceNow?.src;
/** 声が鳴っているか、鳴らす支度の途中か（話し終わるのを待つ所が見る）。 */
export const isVoiceBusy = () => !!voiceNow?.src || !!voiceNow?.支度中;
export function stopVoice() {
  try {
    voiceNow?.src?.stop();
  } catch {
    /* もう鳴り終わっている */
  }
  voiceNow = null;
}

// ⓘ 使っていない: 実測の台が、いま重なっている音とその大きさを読む口（アプリからは呼ばない）。
export const debugTension = () => ({
  level: tensionLevel,
  bgm: gameBgmAudio && !gameBgmAudio.paused ? gameBgmName : null,
  layers: [...tensionPlaying].map(([name, p]) => [name, +(p.gain?.gain.value ?? 0).toFixed(2)]),
  master: +(tensionMaster?.gain.value ?? 0).toFixed(2),
});

export function playGameBgm() {
  stopOtherBgms("game");
  gameBgmOn = true;
  applyTension();
  const { bgm } = gameScene();
  if (gameBgmName !== bgm) {
    if (gameBgmAudio && !gameBgmAudio.paused) fadeOutAndPause(gameBgmAudio); // 対局中に背景を選び直した時
    let track = gameBgmTracks.get(bgm);
    if (!track) {
      const audio = createBgmAudio(bgm);
      audio.loop = true;
      gameBgmTracks.set(bgm, (track = { audio, gain: attachGainNode(audio) }));
    }
    gameBgmName = bgm;
    gameBgmAudio = track.audio;
    gameBgmGain = track.gain;
  }
  gameBgmAudio.currentTime = 0;
  // 弾かれた時は理由を残す（#343: 自動再生の制限＝NotAllowedError か、それ以外かを見分けるため）。
  // 取り直しのたびに出ないよう、1回の対局で最初の3回まで。
  gameBgmAudio.play().catch((err) => {
    if (gameBgmPlayFailLogs < 3) {
      gameBgmPlayFailLogs++;
      logAction("diag-bgm-play-failed", { name: "game", errorName: err?.name ?? null });
    }
  });
  const gameTarget = gameBgmTarget;
  // #456: ホーム・対局のBGMだけ、長く・寝かせて立ち上げる（曲の頭を隠す）。
  fadeInBgm(gameBgmAudio, gameBgmGain, gameTarget, gameFadeTimer, {
    durationMs: HOME_BGM_FADE_IN_MS,
    curve: HOME_BGM_FADE_CURVE,
  });
  watchBgm("game", gameBgmAudio, () => gameBgmGain, gameTarget);
}

export function stopGameBgm(durationMs = 600) {
  gameBgmOn = false;
  applyTension(durationMs / 1000);
  if (!gameBgmAudio) return;
  if (gameBgmFadeIntervalId) clearInterval(gameBgmFadeIntervalId);
  const startVolume = gameBgmGain ? gameBgmGain.gain.value : gameBgmAudio.volume;
  const stepMs = 30;
  const steps = Math.max(1, Math.round(durationMs / stepMs));
  let step = 0;
  gameBgmFadeIntervalId = setInterval(() => {
    step++;
    const ratio = Math.max(0, 1 - step / steps);
    setBgmTrackVolume(gameBgmAudio, gameBgmGain, startVolume * ratio);
    if (step >= steps) {
      clearInterval(gameBgmFadeIntervalId);
      gameBgmFadeIntervalId = null;
      gameBgmAudio.pause();
      gameBgmAudio.currentTime = 0;
    }
  }, stepMs);
}
let gameBgmFadeIntervalId = null;
const gameFadeTimer = { get: () => gameBgmFadeIntervalId, set: (v) => { gameBgmFadeIntervalId = v; } };

// ユーザー要望「プレイヤー待機中のBGMを追加しました」への対応。オンライン対戦の
// 部屋で他のプレイヤーを待っている間（online-ui.jsの「対戦相手を待っています」/
// 「ゲームを開始する」表示中）に流す。部屋パネルはonRosterChange等のたびに中身を
// 何度も再描画するため、既に再生中なら再スタートしない（currentTimeを巻き戻すと
// 再描画のたびに音が飛んでしまう）よう、他のBGMと違って明示的にガードする。
let waitingBgmAudio = null;
let waitingBgmGain = null;

// 【続き1201】ユーザー報告「ホーム画面のBGMの最初が中途半端なところから始まっている」。
//   繰り返し用の音源は、原曲の1分8秒目からの113秒（つなぎ目を消すため）なので、必ず曲の途中から始まる。
//   ⇒ **最初の1回だけ、原曲の本当の出だし（waiting-intro.m4a＝0〜76秒）を流し、72秒目で繰り返し用へ
//     滑り込ませる。** 同じ曲の同じ所を重ねるので、つなぎ目は分からない（ずれは実測15ms以内）。
//   繰り返し用は**最初から音量0で一緒に流しておく**。後から play() すると、iPhone では人の操作の外なので断られ得る。
const WAITING_LOOP_FROM = 68; // 繰り返し用の頭は、原曲の何秒目か（tools/shrink-audio.mjs と同じ値）
const WAITING_LOOP_LEN = 113;
const WAITING_HANDOVER_AT = 72.2; // ここから1.2秒かけて入れ替える（繰り返し用の頭3秒は、末尾と混ざっているので避ける）
let waitingIntroAudio = null;
let waitingMix = null; // { intro, loop } それぞれの GainNode（合わせた先が waitingBgmGain）
let waitingHandoverTimer = null;
let waitingPending = false; // 音の許可が下りるのを待っている

function buildWaitingBgm() {
  waitingBgmAudio = createBgmAudio("waiting-bgm");
  waitingBgmAudio.loop = true;
  const ctx = getAudioContext();
  if (!ctx) return; // 出だしは重ねられないので、今までどおり繰り返し用だけで鳴らす
  try {
    waitingBgmGain = ctx.createGain();
    waitingBgmGain.connect(ctx.destination);
    const intro = new Audio("assets/sounds/waiting-intro.m4a");
    const mix = { intro: ctx.createGain(), loop: ctx.createGain() };
    ctx.createMediaElementSource(waitingBgmAudio).connect(mix.loop).connect(waitingBgmGain);
    ctx.createMediaElementSource(intro).connect(mix.intro).connect(waitingBgmGain);
    waitingIntroAudio = intro;
    waitingMix = mix;
  } catch (err) {
    console.error("buildWaitingBgm failed", err);
  }
}

function endWaitingIntro(ms) {
  clearInterval(waitingHandoverTimer);
  waitingHandoverTimer = null;
  if (!waitingMix) return;
  const t = audioCtx.currentTime;
  for (const [key, to] of [["intro", 0], ["loop", 1]]) {
    const g = waitingMix[key].gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(to, t + ms / 1000);
  }
  const intro = waitingIntroAudio;
  setTimeout(() => {
    if (!waitingHandoverTimer) intro.pause(); // その間に鳴らし直していたら触らない
  }, ms + 100);
}

function startWaitingIntro() {
  const intro = waitingIntroAudio;
  const loop = waitingBgmAudio;
  const t0 = audioCtx.currentTime;
  for (const [key, v] of [["intro", 1], ["loop", 0]]) {
    waitingMix[key].gain.cancelScheduledValues(t0);
    waitingMix[key].gain.setValueAtTime(v, t0);
  }
  intro.currentTime = 0;
  intro.play().catch(() => endWaitingIntro(400));
  clearInterval(waitingHandoverTimer);
  let 合わせた = 0;
  waitingHandoverTimer = setInterval(() => {
    if (intro.error || intro.ended) {
      endWaitingIntro(400);
      return;
    }
    const t = intro.currentTime;
    // 入れ替える前に、音量0のまま繰り返し用の位置を合わせる（最大3回）
    if (t > WAITING_HANDOVER_AT - 6 && t < WAITING_HANDOVER_AT - 1 && 合わせた < 3) {
      const want = (t - WAITING_LOOP_FROM + WAITING_LOOP_LEN) % WAITING_LOOP_LEN;
      if (Math.abs(loop.currentTime - want) > 0.03) {
        合わせた++;
        loop.currentTime = want;
      }
      if (loop.paused && !document.hidden) loop.play().catch(() => {});
    }
    if (t >= WAITING_HANDOVER_AT) endWaitingIntro(1200);
  }, 200);
}

export function playWaitingBgm() {
  stopOtherBgms("waiting");
  if (!waitingBgmAudio) buildWaitingBgm();
  const waitingTarget = () => Math.min(1, Math.max(0, masterBgmVolume * getPerSoundVolume("--sound-volume-waiting-bgm")));
  if (waitingBgmAudio.paused) {
    // 音の許可がまだなら、下りてから頭から始める（無音のまま曲だけ進むと、また途中から聞こえる）
    if (audioCtx && audioCtx.state !== "running") {
      waitingPending = true;
      鳴らせるようになったら(() => {
        if (waitingPending) playWaitingBgm();
      });
      return;
    }
    waitingPending = false;
    bgm待ち番号++;
    const 出だし = waitingMix && !waitingIntroAudio.error;
    waitingBgmAudio.currentTime = 出だし ? WAITING_LOOP_LEN - WAITING_LOOP_FROM : 0;
    waitingBgmAudio.play().catch(() => {});
    if (出だし) startWaitingIntro();
    // 出だしが無い時は、途中から始まるのを隠すため長く立ち上げる（続き456。ホームには入っていなかった）
    fadeInBgm(waitingBgmAudio, waitingBgmGain, waitingTarget, waitingFadeTimer,
      出だし ? { durationMs: 700 } : { durationMs: HOME_BGM_FADE_IN_MS, curve: HOME_BGM_FADE_CURVE });
    watchBgm("waiting", waitingBgmAudio, () => waitingBgmGain, waitingTarget);
  } else {
    // 既に鳴っている時は鳴らし直さない（従来通り）。フェードインもしない——途中から
    // 音量を0に落として上げ直すと、聴いている側には「一瞬途切れた」ようにしか聞こえない。
    setBgmTrackVolume(waitingBgmAudio, waitingBgmGain, waitingTarget());
  }
}

export function stopWaitingBgm(durationMs = 600) {
  waitingPending = false;
  if (!waitingBgmAudio || waitingBgmAudio.paused) {
    clearInterval(waitingHandoverTimer);
    waitingHandoverTimer = null;
    waitingIntroAudio?.pause();
    return;
  }
  if (waitingBgmFadeIntervalId) clearInterval(waitingBgmFadeIntervalId);
  const startVolume = waitingBgmGain ? waitingBgmGain.gain.value : waitingBgmAudio.volume;
  const stepMs = 30;
  const steps = Math.max(1, Math.round(durationMs / stepMs));
  let step = 0;
  waitingBgmFadeIntervalId = setInterval(() => {
    step++;
    const ratio = Math.max(0, 1 - step / steps);
    setBgmTrackVolume(waitingBgmAudio, waitingBgmGain, startVolume * ratio);
    if (step >= steps) {
      clearInterval(waitingBgmFadeIntervalId);
      waitingBgmFadeIntervalId = null;
      waitingBgmAudio.pause();
      waitingBgmAudio.currentTime = 0;
      clearInterval(waitingHandoverTimer);
      waitingHandoverTimer = null;
      waitingIntroAudio?.pause();
    }
  }, stepMs);
}
let waitingBgmFadeIntervalId = null;
const waitingFadeTimer = { get: () => waitingBgmFadeIntervalId, set: (v) => { waitingBgmFadeIntervalId = v; } };

// victory.js・tutorial.jsと同じ「turnPlayerがnull→非nullに変わった瞬間＝新しい対局が
// 実際に始まった」検知パターンを、このモジュール自身で完結させる（main.js側の配線を
// 増やさずに済む）。セットアップウィザードの各ステップを経てここまで来る時点で、
// 既にユーザー操作（ボタンクリック）を経ているため、ブラウザの自動再生制限には
// 引っかからない。対局が実際に始まったら、待機中BGMが鳴りっぱなしにならないよう
// あわせて止める。
let wasGameStartedForBgm = false;
// 盤面から離れている（ホーム画面・オープニング画面が開いている）かどうか。DOMだけを見るので
// 他モジュールへの依存が増えない（sound.jsは葉モジュールに近い状態を保ちたい）。
// 🔴 【#439・2026-10-29】ここは「在るか」ではなく**見えているか**を見なければならない。
//    オープニング画面は閉じる時に `overlay.style.display = "none"` にするだけで、**要素は
//    DOM に残りっぱなし**（opening-screen.js の close() / forceCloseOpeningScreen）。
//    `getElementById` で在るかだけを見ていたため、**起動してから一度もオープニングを通れば
//    その後ずっと「盤面を離れている」と判定**され、下の retryOnGesture が毎回素通りしていた
//    ＝ **自動再生の制限で弾かれた対局BGMを取り直す保険が、一度も効いていなかった。**
//    （報告 #439「効果音は出てるけどBGMが止まってる」の実機ログ: 対局開始の3秒後に
//     `diag-bgm-play-failed {name:"game", errorName:"NotAllowedError"}` → その後 8 分間
//     paused:true のまま。効果音は Web Audio なので鳴り続ける＝報告どおりの壊れ方。
//     #343 で pointerup / touchend を足したのも、この素通りのせいで効かなかった。）
//    ⚠ ホーム画面は閉じる時に remove() されるので「在るか」でも正しかったが、**同じ落とし穴を
//      作らないため両方とも見え方で判定する**。
function isAwayFromBoard() {
  if (typeof document === "undefined") return false;
  const showing = (id) => {
    const el = document.getElementById(id);
    if (!el) return false;
    if (el.style && el.style.display === "none") return false;
    try {
      return getComputedStyle(el).display !== "none";
    } catch {
      return true; // 読めない時は「見えている」側に倒す（鳴らし直さない方が安全）
    }
  };
  return showing("home-screen") || showing("opening-screen");
}

export function initGameBgmAutoStart() {
  subscribe(() => {
    const started = Boolean(getState().turnPlayer);
    if (started && !wasGameStartedForBgm) {
      stopWaitingBgm();
      // 勝利BGMも止める。「もう一度戦う」（CPU戦）やオンラインの再戦で新しい対局が始まった時、
      // 勝利ファンファーレが鳴りっぱなしのままゲームBGMと重なる不具合への対応（ユーザー報告
      // 2026-08-13、CPU戦で勝利BGM中に再戦すると消えなかった）。
      stopVictoryBgm();
      gameBgmPlayFailLogs = 0; // 弾かれた理由の記録は対局ごとに数え直す
      playGameBgm();
    }
    wasGameStartedForBgm = started;
  });
  // ユーザー報告「ゲームBGMが鳴っていない気がする」。上のplayGameBgm()は状態購読
  // （＝サーバー同期などユーザー操作の“外”）から呼ばれるため、モバイルの自動再生制限で
  // <audio>.play()がブロックされ、無音のまま .catch で握りつぶされることがある。
  // 保険として、ユーザー操作のたびに「対局中なのに game BGM が止まっている」場合は
  // 取り直す（操作起点なら再生が通る）。既に鳴っていれば何もしない（gameBgmAudio.pausedで判定）。
  if (typeof window !== "undefined") {
    const retryOnGesture = () => {
      // ユーザー報告2026-09-02「対戦後、ホーム画面に戻っても盤面の時のBGMのまま」。
      // 対局が終わってホームへ戻っても state.turnPlayer は残ったままなので、この保険が
      // **ホーム画面のクリックのたびにゲームBGMを鳴らし直していた**（ホームへ戻る時に
      // 止めても、次のクリックで戻ってしまう）。盤面を離れている間は取り直さない。
      if (isAwayFromBoard()) return;
      if (Boolean(getState().turnPlayer) && gameBgmAudio && gameBgmAudio.paused) playGameBgm();
    };
    window.addEventListener("pointerdown", retryOnGesture, { passive: true });
    window.addEventListener("keydown", retryOnGesture, { passive: true });
    // 【2026-09-18・#343の続き】実機の記録（YGMさんのiPhone）で、対局開始3秒後のゲームBGMが
    // paused:true・t:0 のまま＝**始まっていなかった**（オープニング・待機BGMはタップ起点なので鳴る）。
    // 上の保険は pointerdown で取り直していたが、ブラウザの決まりでは**指で触った時の pointerdown は
    // 「音を鳴らしてよい操作」に数えられない**（数えられるのは指を離した時＝pointerup / touchend、
    // それと click）。つまり iPhone ではこの保険が一度も効いていなかった可能性が高い。離した時にも
    // 取り直す（鳴っていれば何もしないので、何度呼ばれても重ならない）。
    window.addEventListener("pointerup", retryOnGesture, { passive: true });
    window.addEventListener("touchend", retryOnGesture, { passive: true });
  }
}

// マスター音量（0〜1）。オプションメニューの「基本設定」から調整できる（効果音のみ、
// BGMはmasterBgmVolume参照）。ユーザー要望「BGMと効果音の初期音量を50%にしてほしい」
// への対応でデフォルトを0.5にした（効果音は毎回new Audio()で鳴らす時に参照するため、
// この値を変えるだけで次に鳴る音から反映される）。ユーザー要望（2026-07-30）でデフォルトを
// 0.3（30%）に変更（保存済み設定がある人はそちらが優先されるため、新規/未設定ユーザー向け）。
// 【2026-10-24・続き608】さらに 0.15（15%）へ。ユーザー報告「初プレイの人は音が大きすぎると
// いわれる方がいました」。🔴 **初回のサウンド設定モーダルは試遊の入口からは出さない**作りなので
// （main.js の `if (!isTrialEntry()) maybeShowFirstRunBgmModal()`）、**初めて遊ぶ人こそ音量を
// 調整する画面を一度も見ずにこの既定値で始まる**。だから既定値そのものを下げるのが効く。
// 🔴 **既定値はここだけに書く。** オプションの「🔊」区画のリセットは別の値（0.8 / 0.5）を
// 持っていて、**リセットを押すと既定より大きくなる**という食い違いになっていた（既定が 0.5 だった
// 頃の名残り）。両方からこの定数を読む形にして、二度とズレないようにした。
export const DEFAULT_SOUND_VOLUME = 0.15;
export const DEFAULT_BGM_VOLUME = 0.15;
let masterVolume = DEFAULT_SOUND_VOLUME;

export function getSoundVolume() {
  return masterVolume;
}

export function setSoundVolume(next) {
  masterVolume = Math.min(1, Math.max(0, next));
}

// ユーザー要望「『オープニングBGMの音量』ではなくて『BGM』でよい。BGM全体の音量を
// 調整できるように」への対応。効果音のmasterVolumeとは独立した、BGM専用のマスター
// 音量（0〜1）。オープニング/ゲーム中/勝利時/待機中の全BGMがこれで一括調整できる
// （各playXBgm()参照）。管理者モードの「効果音の音量（個別）」にある4つの個別BGM
// スライダー（--sound-volume-*-bgm）は、このマスター値に対する相対的な微調整として
// そのまま残す（効果音の個別スライダーと同じ「マスター×個別」の二段構え）。
// デフォルトはユーザー要望（2026-07-30）により0.3（初期音量30%）。保存済み設定がある人は
// そちらが優先される（新規/未設定ユーザー向けの初期値）。
// 【2026-10-24・続き608】効果音と揃えて 0.15（15%）へ（理由は masterVolume のコメント）。
let masterBgmVolume = DEFAULT_BGM_VOLUME;

export function getBgmVolume() {
  return masterBgmVolume;
}

// ユーザー報告「基本設定でBGM音量を操作してもBGMに変化がありません」の原因: BGMは
// オープニング/ゲーム中/待機中それぞれ使い回しの単一Audioインスタンス（openingBgmAudio
// 等）を持ち、.volumeは各playXBgm()を"呼んだ瞬間"にしか設定していなかった。効果音
// （playSound、毎回new Audio()を使い捨てる方式）と違い、既に再生中のBGMはスライダーを
// 動かしても音量がそのまま変わらなかった。setBgmVolume自体で、今まさに再生中の
// 全BGMインスタンスの.volumeをその場で更新するようにして解決する。
export function setBgmVolume(next) {
  masterBgmVolume = Math.min(1, Math.max(0, next));
  applyLiveBgmVolume();
}

// 現在再生中（生成済み）の各BGM Audioインスタンスへ、最新のmasterBgmVolume×個別音量を
// 即座に反映する。フェードアウト中（bgmFadeIntervalId等が動いている間）は、フェードの
// 方が.volumeを継続的に上書きするため、ここでの変更はフェードに飲まれるが実害は無い
// （フェード終了＝停止するだけなので、フェード中に音量を変えたいという要求自体が
// 稀なケース）。
// 【続き1223】物語の動画の音。動画の中の音を、ほかの曲と同じ音量の設定に通す（動画の側は story-film.js）。
let 物語の音 = null; // { v, gain }
function 物語の音量を合わせる() {
  if (物語の音) setBgmTrackVolume(物語の音.v, 物語の音.gain, Math.min(1, Math.max(0, masterBgmVolume * getPerSoundVolume("--sound-volume-story-film"))));
}
export function attachStoryFilmSound(v) {
  stopOtherBgms("story");
  const 私 = (物語の音 = { v, gain: attachGainNode(v) });
  物語の音量を合わせる();
  return {
    用意: () => void getAudioContext(), // 触れた時に、止まっている音の仕組みを起こす
    止める() {
      if (物語の音 === 私) 物語の音 = null;
      if (私.gain && audioCtx) 私.gain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.18);
      else v.volume = 0;
    },
  };
}

function applyLiveBgmVolume() {
  物語の音量を合わせる();
  if (openingBgmAudio && !openingBgmAudio.paused) {
    setBgmTrackVolume(openingBgmAudio, openingBgmGain, Math.min(1, Math.max(0, masterBgmVolume * getPerSoundVolume("--sound-volume-opening-bgm"))));
  }
  if (gameBgmAudio && !gameBgmAudio.paused) {
    setBgmTrackVolume(gameBgmAudio, gameBgmGain, gameBgmTarget());
    applyTension();
  }
  if (waitingBgmAudio && !waitingBgmAudio.paused) {
    setBgmTrackVolume(waitingBgmAudio, waitingBgmGain, Math.min(1, Math.max(0, masterBgmVolume * getPerSoundVolume("--sound-volume-waiting-bgm"))));
  }
}

function getPerSoundVolume(cssVar) {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim();
  const pct = parseFloat(raw);
  return (Number.isNaN(pct) ? 80 : pct) / 100;
}

// ユーザー要望「『勝利時.mp3』をBGMフォルダへ移しました。音量調整などではBGMとして
// 扱ってください」への対応。以前はSOUND_DEFS（効果音、鳴らすたびnew Audio()を使い
// 捨てにする方式）の一員だったが、オープニングBGMと同じ「-bgm」接尾辞のファイル名
// 規約に合わせてassets/sounds/victory-bgm.m4a へ配置してもらう前提にし、専用の
// CSS変数（--sound-volume-victory-bgm）で音量を管理する。ループはしない（勝利の瞬間に
// 1回だけ再生するBGM）ため、オープニングBGMのような使い回しAudioインスタンスは不要で、
// 効果音と同じ「毎回new Audio()」のままでよい。
// 使い回す単一インスタンスにして、管理者モードの試聴（トグル）で止められるようにする
// （ユーザー要望2026-08-08「試聴開始したら停止ボタンに変わるように」）。実際の勝利時は
// loop=falseの一回きり、試聴時はloop=trueで止めるまでループする。
let victoryBgmAudio = null;
let victoryBgmGain = null;
let victoryBgmFadeIntervalId = null;
// 【続き1243】勝利の動画に入れる音を、先に1本へ混ぜる。端末からは鳴らさず、録画にだけ流す（音を消している人の動画にも入る）。
// list: [{ name: 効果音の名前, at: 秒, gain }]。作れなければ null（音の無い動画になる）。
export async function renderVideoMix(list, { bgmAt, length }) {
  const ctx = getAudioContext();
  if (!ctx || typeof OfflineAudioContext === "undefined") return null;
  try {
    const rate = 44100;
    const off = new OfflineAudioContext(2, Math.ceil(length * rate), rate);
    const read = async (path) => off.decodeAudioData(await (await fetch(path)).arrayBuffer());
    const put = (buffer, at, volume) => {
      const src = off.createBufferSource(), g = off.createGain();
      src.buffer = buffer;
      g.gain.value = volume;
      src.connect(g).connect(off.destination);
      src.start(Math.max(0, at), Math.max(0, -at));
      return g;
    };
    const bgm = read("assets/sounds/victory-bgm.m4a").catch(() => read("assets/sounds/victory-bgm.mp3")).then((b) => {
      const g = put(b, bgmAt, 0.45);
      g.gain.setValueAtTime(0.45, length - 1.2);
      g.gain.linearRampToValueAtTime(0, length - 0.05);
    });
    await Promise.all([bgm, ...list.map(async ({ name, at, gain = 1 }) => {
      const def = SOUND_DEFS[name];
      put(await read(def.path), at, getPerSoundVolume(def.cssVar) * gain * 0.7);
    })]);
    const buffer = await off.startRendering();
    return {
      buffer,
      prepare() {
        const out = ctx.createMediaStreamDestination(), src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(out);
        return { stream: out.stream, start: () => src.start(), stop: () => { try { src.stop(); } catch { /* もう終わっている */ } } };
      },
    };
  } catch (err) {
    console.warn("動画の音を作れなかった", err);
    return null;
  }
}

export function playVictoryBgm(loop = false) {
  stopOtherBgms("victory");
  const volume = Math.min(1, Math.max(0, masterBgmVolume * getPerSoundVolume("--sound-volume-victory-bgm")));
  if (volume <= 0 && !loop) return; // 実際の勝利時は音量0なら鳴らさない（従来通り）
  if (!victoryBgmAudio) {
    victoryBgmAudio = createBgmAudio("victory-bgm");
    victoryBgmGain = attachGainNode(victoryBgmAudio);
  }
  if (victoryBgmFadeIntervalId) {
    clearInterval(victoryBgmFadeIntervalId);
    victoryBgmFadeIntervalId = null;
  }
  victoryBgmAudio.loop = loop;
  setBgmTrackVolume(victoryBgmAudio, victoryBgmGain, volume);
  victoryBgmAudio.currentTime = 0;
  victoryBgmAudio.play().catch(() => {});
}
export function stopVictoryBgm(durationMs = 300) {
  if (!victoryBgmAudio || victoryBgmAudio.paused) return;
  if (victoryBgmFadeIntervalId) clearInterval(victoryBgmFadeIntervalId);
  const startVolume = victoryBgmGain ? victoryBgmGain.gain.value : victoryBgmAudio.volume;
  const stepMs = 30;
  const steps = Math.max(1, Math.round(durationMs / stepMs));
  let step = 0;
  victoryBgmFadeIntervalId = setInterval(() => {
    step++;
    const ratio = Math.max(0, 1 - step / steps);
    setBgmTrackVolume(victoryBgmAudio, victoryBgmGain, startVolume * ratio);
    if (step >= steps) {
      clearInterval(victoryBgmFadeIntervalId);
      victoryBgmFadeIntervalId = null;
      victoryBgmAudio.pause();
      victoryBgmAudio.currentTime = 0;
    }
  }, stepMs);
}

// 管理者モードの各BGMスライダーの「▶ 試聴 / ⏹ 停止」トグル用（ユーザー要望2026-08-08）。
// 再生中なら止めてfalseを、止まっていたら鳴らしてtrueを返す（呼び出し側がボタン表示を切り替える）。
// 勝利時BGMだけは試聴中ループさせて、止めるまで鳴り続けるようにする。
export function toggleBgmPreview(cssVar) {
  const ctrl = {
    "--sound-volume-opening-bgm": { getAudio: () => openingBgmAudio, play: playOpeningBgm, stop: stopOpeningBgm },
    "--sound-volume-game-bgm": { getAudio: () => gameBgmAudio, play: playGameBgm, stop: stopGameBgm },
    "--sound-volume-waiting-bgm": { getAudio: () => waitingBgmAudio, play: playWaitingBgm, stop: stopWaitingBgm },
    "--sound-volume-victory-bgm": { getAudio: () => victoryBgmAudio, play: () => playVictoryBgm(true), stop: stopVictoryBgm },
  }[cssVar];
  if (!ctrl) return false;
  const audio = ctrl.getAudio();
  if (audio && !audio.paused) {
    ctrl.stop(0);
    return false;
  }
  ctrl.play();
  return true;
}

// ユーザー要望「管理者モードでBGMを個別調整するとき実際に音量確認でそのBGMを
// 鳴らせるようにしてください」（続き63）。admin.jsの各BGM個別音量スライダーの
// previewOnInteractから呼ばれる。スライダーはpointerdown時に1回、以後input（値が
// 変わるたび＝ドラッグ中）にも毎回呼ばれる設計（admin.js側のコメント参照）ため、
// 既に再生中ならcurrentTimeをリセットせず音量だけ更新し（毎回頭出しされて耳障りに
// ならないように）、まだ再生していなければ各playXBgm()で最初から始める。
export function previewBgmVolume(cssVar) {
  // 開始/停止は「▶ 試聴」トグル（toggleBgmPreview）が担うので、ここではスライダー操作中に
  // 「今試聴で鳴っているBGMの音量をその場で更新する」だけにする（鳴っていなければ何もしない）。
  const trackByVar = {
    "--sound-volume-opening-bgm": { getAudio: () => openingBgmAudio, getGain: () => openingBgmGain },
    "--sound-volume-game-bgm": { getAudio: () => gameBgmAudio, getGain: () => gameBgmGain },
    "--sound-volume-waiting-bgm": { getAudio: () => waitingBgmAudio, getGain: () => waitingBgmGain },
    "--sound-volume-victory-bgm": { getAudio: () => victoryBgmAudio, getGain: () => victoryBgmGain },
  };
  const track = trackByVar[cssVar];
  if (!track) return;
  const audio = track.getAudio();
  if (audio && !audio.paused) {
    const volume = Math.min(1, Math.max(0, masterBgmVolume * getPerSoundVolume(cssVar)));
    setBgmTrackVolume(audio, track.getGain(), volume);
  }
}

// ユーザー報告「iPhoneで効果音が鳴らない（playSound failed NotAllowedError）」。iOSは
// new Audio().play() を「ユーザー操作の外」からは弾く。しかもページが一度アンロック済みでも、
// 毎回新しく生成する<audio>要素の再生は操作外だと弾かれ続ける。効果音は自動処理から鳴らす
// ことが多いため、ほぼ全て無音になっていた。対策として効果音はWeb Audio(AudioContext)経由で
// 鳴らす——一度ユーザー操作でAudioContextをresumeすれば、以後はデコード済みバッファを操作の
// 外からでも鳴らせる（Howler.js等と同じ方式）。バッファは初回操作時（initSoundUnlock）に一括
// デコードしてキャッシュする。未対応/未ロード時は従来の new Audio() にフォールバックする。
const soundBufferCache = new Map(); // name -> AudioBuffer | "loading" | null(失敗)

// 🔴【#543・2026-11-10】**デコード済みの音が端末のメモリをどれだけ食っているか**を
//   墜落の控えに載せる。AudioBuffer は非圧縮（1秒あたり 44100×4バイト×チャンネル数）なので、
//   mp3 のファイル容量からは想像できない大きさになる——勝利演出で7本増えたばかりで、
//   画像・canvas を減らしても落ちる原因として**まだ一度も数えていない**量。
//   ⚠ どの計器にも写らない量を数えるのが目的なので、**長さとチャンネル数から素直に計算**する。
export function getDecodedSoundInfo() {
  let 本数 = 0;
  let バイト = 0;
  let 秒 = 0;
  for (const v of soundBufferCache.values()) {
    if (!v || typeof v !== "object" || typeof v.length !== "number") continue;
    本数++;
    秒 += v.duration || 0;
    バイト += (v.length || 0) * (v.numberOfChannels || 1) * 4;
  }
  return { count: 本数, MB: Math.round(バイト / 1048576), sec: Math.round(秒) };
}
function loadSoundBuffer(name) {
  const def = SOUND_DEFS[name];
  const ctx = getAudioContext();
  if (!def || !ctx || soundBufferCache.has(name)) return;
  soundBufferCache.set(name, "loading");
  fetch(def.path)
    .then((r) => r.arrayBuffer())
    .then((buf) => ctx.decodeAudioData(buf))
    .then((decoded) => soundBufferCache.set(name, decoded))
    .catch((err) => {
      soundBufferCache.set(name, null);
      logAction("diag-sound-play-failed", { name, phase: "decode", errorName: err?.name ?? null });
    });
}

// from: 音の何秒目から鳴らすか（盛り上がりの途中から入る短い版で使う）
function playSoundViaWebAudio(name, volume, rate, from = 0) {
  const ctx = getAudioContext(); // 呼ぶたびにresumeも試みる
  if (!ctx) return false;
  const buf = soundBufferCache.get(name);
  if (buf === undefined) {
    loadSoundBuffer(name); // 未ロードなら今から読む（今回は間に合わないが次回以降鳴る）
    return false;
  }
  if (buf === "loading" || buf === null || ctx.state !== "running") return false;
  try {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // 再生速度＝音程。勝利演出の「色が灯る音」を7回ぶん1段ずつ上げるのに使う。
    if (rate && rate !== 1) src.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    if (from > 0) {
      gain.gain.setValueAtTime(0, ctx.currentTime); // 途中から入る時のプツッという音を防ぐ
      gain.gain.linearRampToValueAtTime(volume, ctx.currentTime + 0.03);
    }
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(0, from);
    return true;
  } catch {
    return false;
  }
}

// 最初のユーザー操作（タップ/クリック/キー）で、AudioContextをresumeし、全効果音バッファを
// 事前デコードしてiOSの効果音をアンロックする。main.jsの起動時に一度呼ぶ。
let soundUnlockInstalled = false;
export function initSoundUnlock() {
  if (soundUnlockInstalled || typeof window === "undefined") return;
  soundUnlockInstalled = true;
  ensureAmbientAudioSession(); // iOSのマナーモード/バックグラウンド消音を有効化（対応環境のみ）
  const unlock = () => {
    const ctx = getAudioContext(); // resumeを試みる
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
    for (const name of Object.keys(SOUND_DEFS)) loadSoundBuffer(name);
    // iOSのアンロックを確実にするため、無音の1サンプルを一度鳴らす。
    if (ctx) {
      try {
        const src = ctx.createBufferSource();
        src.buffer = ctx.createBuffer(1, 1, 22050);
        src.connect(ctx.destination);
        src.start(0);
      } catch {
        /* noop */
      }
    }
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
  window.addEventListener("touchstart", unlock, { passive: true });
  // 【続き1201】指で触った時、音の許可が下りるのは「触れた瞬間」ではなく「離した時」。
  // 離した時にも叩かないと、最初の1回の操作では音が出ず、次に触るまで無音になる（タイトルの映像がこれだった）。
  const resume = () => {
    if (audioCtx && audioCtx.state !== "running" && !document.hidden) audioCtx.resume().catch(() => {});
  };
  for (const ev of ["touchend", "pointerup", "click"]) window.addEventListener(ev, resume, { passive: true, capture: true });
}

// ユーザー要望2026-08-08「ザ・ギャンブルや試練の儀式のとき、心臓の鼓動の効果音を入れたい」。
// 専用の音源ファイルは持たず、AudioContextで「ドクッ…ドクッ」（lub-dub）を合成してループする。
// 効果音マスター音量(masterVolume)に連動。startHeartbeat/stopHeartbeatで囲んで使う（緊張場面で
// 鳴らし、結果が出たら止める）。多重startは無視、stopは冪等。
let heartbeatActive = false;
let heartbeatTimer = null;
// ユーザー要望2026-09-03「鼓動の効果音をもう少し大きくできる？」。以前は 62Hz / 48Hz の
// サイン波1本だけだったが、この帯域はスマホの小さなスピーカーではほとんど鳴らない（physically
// 再生できない）ため、音量を上げても大きくならなかった。**低音（体で感じる本体）＋その上の
// 中音（小さなスピーカーでも実際に聞こえる成分）の2層**にして、聞こえの大きさを底上げする。
// ピークの合計が 1.0 を超えると歪む（Web Audioは destination で頭打ち）ので、低音0.62＋
// 中音はその45%＝合計0.90までに収めてある。
function schedulePartial(ctx, when, freq, peak, decay) {
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, when);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq * 0.6), when + decay * 0.78);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(when);
    osc.stop(when + decay + 0.04);
  } catch {
    /* 合成に失敗しても進行は止めない */
  }
}
// ⓘ 使っていない: 続き1221 で鼓動を録音に替えた。戻す時のために残してある。
function scheduleThump(ctx, when, freq, peak) {
  schedulePartial(ctx, when, freq, peak, 0.18); // 低音（本体）
  schedulePartial(ctx, when, freq * 2.6, peak * 0.45, 0.12); // 中音（スマホでも聞こえる成分）
  // #237（ユーザー報告2026-09-04「iPhoneでザ・ギャンブルの心臓の鼓動が聞こえなかった」）。
  // 続き381で中音（×2.6＝約160Hz）を足したが、**iPhone本体のスピーカーは300Hz以下がほとんど
  // 出ない**（物理的に小さすぎる）ため、まだ本体では鳴っていないに等しかった。イヤホンや
  // PCでは低音が聞こえるので気づきにくい。可聴域まで持ち上げた短い「コッ」を1層足す
  // ——低音（体で感じる）と合わせて、スピーカーでもイヤホンでも同じ鼓動として聞こえる。
  // 倍率・音量は実測で決めた（OfflineAudioContextで合成し、400Hzのハイパスを通して
  // 「スマホのスピーカーで実際に出る帯域」だけのRMSを比べた）: ×7・0.5倍・60msで、
  // その帯域の音量が現行の約3.0倍。全帯域のピークは0.87で歪まない（1.0未満）。
  schedulePartial(ctx, when, freq * 7, peak * 0.5, 0.06);
}

// スマホの振動（ユーザー要望2026-09-03「スマホであれば振動を与えることできる？」）。
// Vibration API は Android Chrome 等では使えるが、**iPhone/iPad の Safari には実装が無い**
// （Appleが未対応。どのサイトからも振動させられない）。そのため supportsVibration() が false の
// 端末では設定項目自体を出さない。
const VIBRATION_KEY = "so7-vibration-enabled";
let vibrationEnabled = true;
try {
  const saved = localStorage.getItem(VIBRATION_KEY);
  if (saved !== null) vibrationEnabled = saved === "1";
} catch {
  /* localStorageが使えない環境でも既定値で動く */
}
export function supportsVibration() {
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}
export function isVibrationEnabled() {
  return vibrationEnabled;
}
export function setVibrationEnabled(v) {
  vibrationEnabled = !!v;
  try {
    localStorage.setItem(VIBRATION_KEY, vibrationEnabled ? "1" : "0");
  } catch {
    /* ignore */
  }
}
// pattern は navigator.vibrate と同じ（数値=ミリ秒、配列=[振動,休止,振動,...]）。
// 画面が隠れている間は鳴らさない効果音と同じ考え方で振動もしない。
export function vibrate(pattern) {
  if (!vibrationEnabled || !supportsVibration()) return;
  if (typeof document !== "undefined" && document.hidden) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    /* 未対応・拒否された場合は何もしない */
  }
}

// アカウントにも保存する（pref-registry.js 参照）。振動できない端末では設定項目自体を
// 出さないので、その端末では単に使われない値として残るだけ。
registerSyncedPref("vibration", isVibrationEnabled, setVibrationEnabled);

export function startHeartbeat() {
  if (heartbeatActive) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  heartbeatActive = true;
  const periodMs = 900;
  // #237の切り分け用。次に「聞こえなかった」と報告された時、音の作り方の問題なのか
  // （＝下のstateはrunningなのに聞こえない＝端末のスピーカー/マナースイッチ）、
  // それとも音を出す前段で止まっているのか（state が suspended・音量0・画面が隠れている）を
  // 推測せずに判定できるようにする。1回の鼓動につき最初の1回だけ残す。
  try {
    logAction("diag-heartbeat", {
      state: ctx.state,
      masterVolume,
      hidden: typeof document !== "undefined" ? document.hidden : null,
      session: (typeof navigator !== "undefined" && navigator.audioSession?.type) || null,
    });
  } catch (err) {
    /* 記録できなくても鳴らす方を優先 */
  }
  // AudioContext の resume は非同期で、iOSでは要求してから running になるまで少し待つ。
  // 以前は「running でなければ何もせず次の鼓動(900ms後)まで待つ」実装だったため、
  // 立ち上がりの数拍が丸ごと無音になっていた。running になるまでは短い間隔で見に行く。
  let warmupLeft = 16; // 120ms × 16 ≒ 2秒
  const beat = () => {
    if (!heartbeatActive) return;
    const c = getAudioContext();
    if (c && c.state !== "running" && warmupLeft > 0) {
      warmupLeft--;
      heartbeatTimer = setTimeout(beat, 120);
      return;
    }
    if (c && c.state === "running") {
      playSound("heartBeat"); // 【続き1221】合成音をやめて、録音の「ドクン」に
    }
    // 鼓動に合わせてスマホを短く2回振動させる（ドク・ドクッ）。対応端末のみ。
    vibrate([32, 158, 24]);
    heartbeatTimer = setTimeout(beat, periodMs);
  };
  beat();
}
export function stopHeartbeat() {
  heartbeatActive = false;
  // 鳴り止めると同時に振動も止める（振動だけ残ると気持ち悪いため）。
  if (supportsVibration()) {
    try {
      navigator.vibrate(0);
    } catch {
      /* ignore */
    }
  }
  if (heartbeatTimer) {
    clearTimeout(heartbeatTimer);
    heartbeatTimer = null;
  }
}

// options（どちらも省略できる。既存の呼び出しは1つも変えなくてよい）:
//   rate … 再生速度＝音程。同じ音を少しずつ高く鳴らしたい時に使う（勝利演出の「色が灯る音」）
//   gain … その回だけの強弱。段ごとの音量にさらに掛ける（勝利演出の脈動3回を強くしていく）
export function playSound(name, options) {
  // ページが別画面/バックグラウンドに隠れている間は効果音を鳴らさない（スマホで別アプリを
  // 開いている時に鳴り続けないように）。BGMはvisibilitychangeで一時停止済み。
  if (typeof document !== "undefined" && document.hidden) return;
  const def = SOUND_DEFS[name];
  if (!def) return;
  noteStep(name); // 落ちた時に、直前の演出が分かるように（続き1224）
  const rate = Number(options?.rate) > 0 ? Number(options.rate) : 1;
  const gain = Number.isFinite(Number(options?.gain)) ? Math.max(0, Number(options.gain)) : 1;
  const volume = Math.min(1, Math.max(0, masterVolume * getPerSoundVolume(def.cssVar) * gain));
  if (volume <= 0) return;
  // まずWeb Audioで鳴らす（iOSでも初回操作後は確実に鳴る）。未対応/未ロード時のみ従来方式へ。
  if (playSoundViaWebAudio(name, volume, rate, options?.from)) return;
  const audio = new Audio(def.path);
  audio.volume = volume;
  if (rate !== 1) audio.playbackRate = rate;
  // 自動再生制限等で失敗してもゲーム進行は止めない。原因調査用に理由だけ記録する
  // （console.errorはiOSで大量に出て邪魔なため出さず、アクションログにだけ残す）。
  audio.play().catch((err) => {
    logAction("diag-sound-play-failed", { name, errorName: err?.name ?? null, message: String(err?.message ?? err) });
  });
}

// ユーザー要望2026-09-03「追色演出時のカードの脈動に効果音をつけたい／勝利時の演出にも」。
// 【続き1221】合成音をやめて、録音の重い一打にした（ユーザー「合成音のものは基本気に入ってない」）。
function canPlaySynth() {
  if (typeof document !== "undefined" && document.hidden) return false;
  return masterVolume > 0;
}

// 追色演出：カードが脈打つ瞬間の「ドクン」。強さ0〜1（演出側の脈動の強さに合わせる）。
export function playPulseThump(strength = 1) {
  playSound("heavyThump", { gain: Math.max(0.3, Math.min(1.1, strength * 0.8)) });
}

// 勝利演出：七色が1つずつ灯る時の音。index 0〜6 で音が上がっていく（集まっていく高揚感）。
// 【ユーザー報告2026-09-09】「勝利時にロックカードが一個ずつ光るときの音がダサい」。
// 原因は流用元にあった——この音は schedulePartial で組んでいたが、あれは**鼓動や「コツン」と
// いう打撃音のための関数**で、鳴っている間に音程が 0.6倍まで滑り落ちる作りになっている
// （打撃音ではそれが正しい）。鐘や鈴は音程が動かないので、1音ごとに「ボヨン」と下がって
// 安っぽく聞こえていた。鐘専用の組み立て（下記 scheduleBellPartial）を用意して切り替える。
//   "whump"   … 低い「バフン」（既定・ユーザー要望2026-09-09）。空気が押し出される感じ。
//   "bell"    … 澄んだ鐘。音程は動かさず、倍音ほど早く消え、余韻が長い。
//   "crystal" … 鐘＋きらめき。少し遅らせた高い部分音を足して粒が散るように響かせる。
//   "legacy"  … 以前のまま（到達効果音を重ねる形も含めて元に戻す）。
// 【2026-10-31】既定を合成音から**録音した音**へ変えた（ユーザー報告「色が灯る音が
// 気に入っていない」への対応で、音を作り直したもの）。合成音の4種類は管理者モードの
// 「鳴らし方」で今までどおり選べる＝聴き比べはできる。
let victoryChimeStyle = "sample";
export function getVictoryChimeStyle() {
  return victoryChimeStyle;
}
export function setVictoryChimeStyle(style) {
  if (style === "sample" || style === "whump" || style === "bell" || style === "crystal" || style === "legacy") {
    victoryChimeStyle = style;
  }
}
// 音程を動かさない部分音。立ち上がりを速く、余韻を長く取る（鐘・鈴の鳴り方）。
function scheduleBellPartial(ctx, when, freq, peak, decay) {
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, when); // ここが打撃音との違い（滑り落とさない）
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(when);
    osc.stop(when + decay + 0.05);
  } catch {
    /* 合成に失敗しても進行は止めない */
  }
}
// 「バフン」の空気成分。白色雑音を低い方だけ通して短く鳴らす（これが無いと「ドン」になる）。
// 雑音の元は文脈ごとに1つ作って使い回す（毎回作ると無駄なうえ、端末によっては重い）。
let noiseBuffer = null;
let noiseBufferCtx = null;
function getNoiseBuffer(ctx) {
  if (noiseBuffer && noiseBufferCtx === ctx) return noiseBuffer;
  const len = Math.max(1, Math.floor(ctx.sampleRate * 0.6));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  noiseBuffer = buf;
  noiseBufferCtx = ctx;
  return buf;
}
function scheduleAirPuff(ctx, when, peak, decay, cutoff, opts = {}) {
  try {
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = opts.type || "lowpass";
    if (opts.q) lp.Q.setValueAtTime(opts.q, when);
    lp.frequency.setValueAtTime(cutoff, when);
    if (!opts.hold) lp.frequency.exponentialRampToValueAtTime(Math.max(80, cutoff * 0.45), when + decay);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    src.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    src.start(when);
    src.stop(when + decay + 0.03);
  } catch {
    /* 合成に失敗しても進行は止めない */
  }
}
// 低い「バフン」1発。低音（体で感じる本体）＋中音＋可聴域の芯＋空気、の4層。
// **iPhone本体のスピーカーは300Hz以下がほとんど出ない**（#237・続き381で実測）ので、
// 低音だけで作るとスマホでは無音同然になる。scheduleThump と同じ考え方で上の層を足す。
function scheduleWhump(ctx, when, freq, peak, decay) {
  schedulePartial(ctx, when, freq, peak, decay);                   // 低音（本体・鳴りながら下がる）
  schedulePartial(ctx, when, freq * 2.6, peak * 0.5, decay * 0.6); // 中音
  scheduleAirPuff(ctx, when, peak * 0.42, decay * 0.7, freq * 9);  // 「フ」の空気（本体）
  // ここから下は**スマホのスピーカーで実際に出る帯域**の層。最初は schedulePartial（打撃音用）で
  // 高い部分音を1本足しただけだったが、あの関数は鳴りながら音程が0.6倍まで落ちるので、
  // 足した芯が**すぐ400Hzより下へ逃げてしまい**、実測で400Hz以上の成分がほぼ0だった
  // （＝iPhone本体では無音同然。#237・続き381と同じ罠を踏みかけた）。
  // 音程が動かない部品（scheduleBellPartial）と、帯域を絞った空気で作り直した。
  // 量は実測で決めた（OfflineAudioContext で合成し、400Hzのハイパスを通した後のRMS＝
  // 「スマホのスピーカーで実際に出る分」を比べた）。0.0039 では #237 で手当てした鼓動(0.0010)より
  // 上とはいえ心細いので、0.008前後＝勝利の一撃(0.0097)に近いところまで上げてある。
  scheduleBellPartial(ctx, when, 470, peak * 0.46, 0.15);          // 芯（音程を落とさない）
  scheduleBellPartial(ctx, when, 780, peak * 0.24, 0.1);
  scheduleAirPuff(ctx, when, peak * 0.7, 0.16, 900, { type: "bandpass", q: 0.8, hold: true }); // 「フ」の芯
}
// 「バフン」の音程。低いまま7段ゆるやかに上がる（旋律にならない程度の上がり幅）。
const VICTORY_WHUMP_SCALE = [96, 104, 113, 123, 134, 146, 159];
// 全音階（ド レ ミ ソ ラ ド レ）で7段。和音にせず単音を重ねて澄んだ響きにする。
const VICTORY_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
export function playVictoryChime(index = 0) {
  // 既定（sample）: 録音した音を、全音ずつ上げながら7回。再生速度で音程を変えるので
  // 音源は1つで済む（2^(2i/12) ＝ 7音目でちょうど1オクターブ上）。
  // ⚠ 速くすると音も短くなるが、7回の間隔も 0.26→0.12秒 と詰まっていくので噛み合う。
  if (victoryChimeStyle === "sample") {
    // 【続き1221】ランク戦の結果で段が灯る所だけが使う（勝利は victoryRise のひと続き）
    playSound("piecePlace", { rate: Math.pow(2, (2 * Math.max(0, Math.min(6, index))) / 12), gain: 0.8 });
    return;
  }
  if (!canPlaySynth()) return;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return;
  const i = Math.max(0, Math.min(VICTORY_SCALE.length - 1, index));
  const freq = VICTORY_SCALE[i];
  const peak = Math.min(0.34, masterVolume * 0.5);
  const t = ctx.currentTime + 0.01;
  if (victoryChimeStyle === "whump") {
    scheduleWhump(ctx, t, VICTORY_WHUMP_SCALE[i], Math.min(0.5, masterVolume * 0.72), 0.34);
    return;
  }
  if (victoryChimeStyle === "legacy") {
    schedulePartial(ctx, t, freq, peak, 0.5);
    schedulePartial(ctx, t, freq * 2, peak * 0.3, 0.35); // 倍音で鈴のような明るさを足す
    return;
  }
  scheduleBellPartial(ctx, t, freq, peak, 1.15);
  scheduleBellPartial(ctx, t, freq * 2, peak * 0.34, 0.8);
  scheduleBellPartial(ctx, t, freq * 3, peak * 0.16, 0.5);
  scheduleBellPartial(ctx, t, freq * 4.2, peak * 0.09, 0.32); // 整数倍でない部分音＝金属らしさ
  if (victoryChimeStyle === "crystal") {
    scheduleBellPartial(ctx, t + 0.03, freq * 5.4, peak * 0.1, 0.5);
    scheduleBellPartial(ctx, t + 0.07, freq * 8, peak * 0.06, 0.4);
  }
}
// 7色が同時に灯る瞬間の和音（1音ずつのチャイムと同じ音階から4音）。
// 以前はここも到達効果音を1回鳴らすだけだったので、鐘に替えると浮いてしまう。
export function playVictoryChimeChord() {
  if (victoryChimeStyle === "sample") {
    playSound("victoryColorAll"); // 7色が同時に灯る瞬間の音（S1と同じ音色の和音）
    return;
  }
  if (!canPlaySynth()) return;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return;
  const peak = Math.min(0.26, masterVolume * 0.38);
  const t = ctx.currentTime + 0.01;
  if (victoryChimeStyle === "whump") {
    // 7色が同時に灯る瞬間は、一段低く長い「バフゥン」で締める。
    scheduleWhump(ctx, t, 74, Math.min(0.58, masterVolume * 0.85), 0.62);
    return;
  }
  for (const [n, i] of [[0, 0], [2, 1], [4, 2], [6, 3]]) {
    const freq = VICTORY_SCALE[n];
    scheduleBellPartial(ctx, t + i * 0.012, freq, peak, 1.5); // ほんの少しずらして厚みを出す
    scheduleBellPartial(ctx, t + i * 0.012, freq * 2, peak * 0.3, 0.9);
  }
}

// ═══ 見せ場の音（続き1187）═══
// ユーザー「合成音については、音量とかの問題ではなく、音そのものがカッコ悪い気がします」。
// 続き1158〜1185 で足した合成音は全部やめ、**録音した音だけ**にした。どの場面で何を鳴らすかはこの表の1か所。
// 🔴 見せ場に音を足す時は、合成せずに録音を用意して、ここに1行足す。
//    null ＝ その瞬間に別の録音（ロック・到達・ゲート侵攻・勝利の音）が鳴っているので、何も重ねない。
// lead: 音の頭から山までの長さ（ミリ秒）。そのぶん早く鳴らし始め、山を絵の衝突に合わせる。
const SCENE_SOUNDS = {
  lockForge: { name: "lockChain", lead: 160 },
  gateBreak: { name: "gateBreak", lead: 120 },
  gateHit: { name: "shieldBlock", rate: 0.85, gain: 0.55, lead: 60 }, // 光の門を打つ2回
  pillarRise: null, // 「勝利: 7色が同時に灯る」が鳴る
  colorTone: null, // 「到達効果」が鳴る
  whiteHush: null, // 「ロック」が鳴る
  blackSwallow: null,
  stoneHush: null, // 負けは静かに
  eternalDawn: { name: "arrivalEffect" },
  reach: { name: "matchPoint", lead: 330 }, // だんだん高まって、光がそろう瞬間に山が来る
  lockSnap: null, // 「勝利: 7色が同時に灯る」が鳴る
  colorsRise: { name: "victoryRise", lead: 1500 }, // 7色が灯る間。そろう瞬間に山が来る
  gatherIn: { name: "victoryGather", lead: 1070 }, // 吸い込まれる間。吸い終わりに山が来る
  shadow: { name: "cardDraw", rate: 0.8 },
  faceCut: { name: "awakenAura", lead: 80 }, // 覚醒・激昂。オーラが立ちのぼる音（ユーザー選択・続き1191）
  versus: { name: "versusClash", lead: 150 },
  matchDive: { name: "gateBreak", rate: 1.06, gain: 0.7, lead: 120 }, // 対戦へ飛び込んで、光を抜ける瞬間（光の門と同じ録音）
  starterPass: { name: "piecePlace", rate: 1.5, gain: 0.35 }, // スタートプレイヤー決定: 光が席を通るたび
  starterDecided: { name: "arrivalEffect" }, // 選ばれた人の所で止まった瞬間
  filmCard: { name: "cardPlace" }, // 名場面: 札が現れる
  filmFinale: { name: "victoryColorAll" }, // 名場面: 7本の光が立つ
  shield: { name: "shieldBlock" },
  timeStop: { name: "timeStop", lead: 340 },
  stamp: { name: "heavyThump", gain: 0.8 }, // スラム上がりの役人の判子（続き1228）
  heart: { name: "heartBeat" }, // 残り時間わずか・最後のロックの鼓動
};
export function playSceneSound(scene, { delayMs = 0, gain = 1 } = {}) {
  const def = SCENE_SOUNDS[scene];
  if (!def) return false;
  const wait = delayMs - (def.lead ?? 0) / (def.rate ?? 1);
  // 山までの時間が足りない時は、足りないぶんだけ音の途中から入る（短い版でも、山は絵に合う）
  const from = def.lead && wait < 0 ? (-wait * (def.rate ?? 1)) / 1000 : 0;
  const go = () => playSound(def.name, { rate: def.rate, gain: (def.gain ?? 1) * gain, from });
  if (wait > 0) setTimeout(go, wait);
  else go();
  return true;
}
// 呼ぶ側の名前は変えていない（利用者の端末に古い main.js が残っていても、読み込みに失敗しないように）。
// hitAfterMs: 錠前を打ち付けるまで（null ＝ 置いただけなので鳴らさない）/ soft: 続けてロックした時の軽い版
export const playLockForge = ({ hitAfterMs = null, soft = false } = {}) =>
  hitAfterMs == null ? false : playSceneSound("lockForge", { delayMs: hitAfterMs, gain: soft ? 0.75 : 1 });
// hits: 打つ時刻 / shatterMs: 破れる時刻
export const playGateBreak = (hits = [], shatterMs = 0) => {
  for (const at of hits) playSceneSound("gateHit", { delayMs: at });
  return playSceneSound("gateBreak", { delayMs: shatterMs });
};
export const playEternalDawnSound = () => playSceneSound("eternalDawn", { delayMs: 400 }); // 表が見える頃
export const playReachRise = ({ burstMs = 1180, strong = true } = {}) => playSceneSound("reach", { delayMs: burstMs, gain: strong ? 1 : 0.6 });
export const playLockSnap = ({ snapMs = 230 } = {}) => playSceneSound("lockSnap", { delayMs: snapMs });
export const playShadowWhoosh = () => playSceneSound("shadow");
export const playPillarRise = () => playSceneSound("pillarRise");
export const playFaceCutHit = () => playSceneSound("faceCut", { delayMs: 100 });
export const playVersusHit = (hitSec) => playSceneSound("versus", { delayMs: hitSec * 1000 });
export const playStoneHush = () => playSceneSound("stoneHush");
export const playColorTone = () => playSceneSound("colorTone");
export const playWhiteHush = () => playSceneSound("whiteHush");
export const playBlackSwallow = () => playSceneSound("blackSwallow");

// 勝利演出：白く弾ける瞬間の一撃（低い衝撃＋高く抜ける残響）。
export function playVictoryImpact() {
  if (!canPlaySynth()) return;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return;
  const peak = Math.min(0.55, masterVolume * 0.9);
  const t = ctx.currentTime + 0.01;
  schedulePartial(ctx, t, 55, peak, 0.9); // 腹に来る低音
  schedulePartial(ctx, t, 165, peak * 0.5, 0.7);
  schedulePartial(ctx, t + 0.02, 1318.51, peak * 0.28, 1.1); // 高く抜ける残響
}
