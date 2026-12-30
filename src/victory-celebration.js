// 勝利演出「七色、集結」（2026-08-30、ユーザーとチャッピー案の擦り合わせで確定）。
//
// 【物語の線引き・重要】7色を集めたことで「世界に色が戻った」とは、まだ物語上確定していない
// （ユーザー確定）。だからこの演出では**色が世界に還る様子を見せない**。七色は勝者の国宝キューブへ
// 吸い込まれ、そのあと何が起きたのかは**強烈な白い光で覆い隠す**。断定する文言も出さない
// （出すのは「七色、集結 / VICTORY / 勝者名」だけ。勝者にも敗者にも同じものを出す）。
//
// 【段】WAIT → COLORS → GATHER → PULSE → FLASH → VICTORY →（リザルトへ）
//   WAIT    盤面操作を止め、BGMを短くフェードダウンして「間」を作る
//   COLORS  勝者のロックエリアの7色が 赤→橙→黄→緑→青→桃→紫 の順に発光（後半ほど速く）
//           →7色そろったところで一度だけ同時に強く光る
//   GATHER  七色が帯・霧のように揺れながらキューブへ向かい、周囲を短く旋回してから吸い込まれる
//           （直線のレーザーにしない・水色一色に混ぜない＝7色が見分けられること）
//   PULSE   キューブが3回脈動（後ろほど強い）。わずかな拡大・発光・色残像・ごく小さな画面振動
//   FLASH   キューブ中心から白が全画面へ。真っ白にはせず盤面の輪郭がうっすら残る＋淡い七色の残光
//   VICTORY 白を保ったまま、アバターと「七色、集結 / VICTORY / 勝者名」を浮かび上がらせる
//
// 【描き分け】盤面の位置に依るもの（スロットの発光・キューブの脈動）は DOM/CSS、位置に依らない
// 大量描画（光の帯・霧・白飛び・残光）は Canvas。card-dissolve.js（V4/V5）と同じ作法で、
// canvas は body 直下・ステージ座標・pointer-events:none の独立レイヤーにする。
// ゲームロジックには一切触れない（勝敗・戦績登録は victory.js 側で演出より先に確定済み）。
//
// 【パラメータ】全て CSS 変数から読む（--vic-*）。管理者モードのシミュレーター
// （victory-preview.js）が同じ変数を書き換えるので、**シミュレーターと本番で数値が分かれない**。

import { COLORS, SEAT_TO_SIDE } from "./board-layout.js";
import { playSound, stopGameBgm, playVictoryChime, playVictoryChimeChord, getVictoryChimeStyle, playSceneSound, playVictoryImpact, playPulseThump, playLockSnap, playPillarRise, playStoneHush } from "./sound.js";
import { getVictoryStage } from "./background.js";
import { createVictoryFilm } from "./victory-film.js"; // 後半の荒野の場面（続き1222）
import { isUiV2 } from "./ui-v2.js";
import { getSkinImagePath } from "./piece-skins.js";
import { createSevenPillars, playPetrify } from "./climax-fx.js"; // 7本の柱・石になる駒（続き1185）
import { getSelfSeat, isSpectatingGame } from "./online.js";
// 演出中は対局中のお知らせ（獲得/ロック/効果の理由など）を出さない（ユーザー報告2026-09-02）。
import { setCelebrationActive } from "./celebration-state.js";

// 🔴【A-1・2026-11-10】WebGL を畳む／戻す。**必ず対で動かす**ので1か所にまとめる。
//   保険のタイマーを必ず置く——dismiss() を1つ取りこぼすと、その対局の間ずっと
//   CSS描画のまま（＝絵は同じだが、WebGLにした理由であるチカチカ対策が効かない）になる。
let board3dSuspendedByUs = false;
let board3dResumeSafetyTimer = null;
const BOARD3D_SUSPEND_MAX_MS = 180000; // 演出フラグの保険と同じ3分
function suspendBoard3dForCelebration() {
  if (board3dSuspendedByUs) return;
  board3dSuspendedByUs = true;
  try { setBoard3dSuspended(true); } catch (err) { /* 畳めなくても演出は進める */ }
  clearTimeout(board3dResumeSafetyTimer);
  board3dResumeSafetyTimer = setTimeout(() => resumeBoard3dForCelebration(), BOARD3D_SUSPEND_MAX_MS);
}
function resumeBoard3dForCelebration() {
  document.body.classList.remove("vic-board-hidden"); // 🔴 盤を戻すのは、WebGL を起こすより前
  clearTimeout(board3dResumeSafetyTimer);
  board3dResumeSafetyTimer = null;
  if (!board3dSuspendedByUs) return;
  board3dSuspendedByUs = false;
  try { setBoard3dSuspended(false); } catch (err) { /* 戻せなくても CSS描画で見える */ }
}

// 演出フラグの保険タイマー（dismiss が呼ばれなかった時に必ず元へ戻すため）。
let celebrationSafetyTimer = null;
import { isArrivalEffectDisabled, isFlightAnimationDisabled } from "./motion-prefs.js";
import { isDeviceLight } from "./device-light.js";
import { isTouchPrimaryDevice } from "./device-detect.js";
import { getState } from "./state.js";
import { waitForBoardAnimation } from "./anim-gate.js";
// カメラは cinematic-camera.js（import を1つも持たない葉モジュール）から直に使う。
// ただし「この要素を画面の中央へ」の計算は main.js 側にしか無いので、そこだけ登録で受け取る
// （main.js を import すると循環 import になる＝続き573 で実際に TDZ で落ちている）。
import { cinematicAllows, cameraHome, isCinematicCameraHome } from "./cinematic-camera.js";
import { buildCardBox } from "./card-face-display.js";
import { getCardImagePath } from "./cards-data.js";
import { getPlayerName, getPlayerAvatar } from "./player-identity.js";
import { applyAvatarContent, getAvatarVariant, getEnragedVariant } from "./avatar-render.js";
import { animatePortrait } from "./living-portrait.js";
import { t } from "./ui-text.js";
import { logAction } from "./action-log.js";
// 【続き643】全画面 canvas（約23MB）を張った瞬間を墜落の控えに残す。葉モジュールなので循環しない。
import { noteBlackboxWeight, effectCanvasDpr } from "./crash-blackbox.js";
// 🔴【A-1・2026-11-10】盤面が白で覆われている間は WebGL描画ごと畳んで、GPU側の持ち物を返す。
//   ⚠ board-3d.js から victory-celebration.js へは辿れないので循環しない（機械で確認済み）。
import { setBoard3dSuspended } from "./board-3d.js";
// 【#459】勝利演出の前に、残っている霧散演出の canvas を手放させる。
// card-dissolve.js は crash-blackbox.js だけを読む葉なので、ここから読んでも循環しない
// （循環させると続き573 のように TDZ で落ちる）。
import { releaseAllCardDissolves } from "./card-dissolve.js";

// 盤面パレット(--color-*)はくすみ気味なので、演出用に彩度を上げた色を使う
// （card-dissolve.js の DISSOLVE_HEX と同じ考え方・同じ値）。
export const VIVID = {
  red: "#ff405c", orange: "#ff8a32", yellow: "#ffd84a", green: "#42e58a",
  blue: "#49a8ff", pink: "#ff74c8", purple: "#a875ff",
};

// 各段の基準の長さ（ms）。--vic-speed で全体を伸縮する。
const BASE = {
  hush: 300, // WAIT: BGMフェード
  hushHold: 400, //    間
  colorFirst: 260, // COLORS: 1色目の間隔（後半に向けて colorLast まで詰める）
  colorLast: 120,
  colorAllFlare: 420, //    7色そろっての同時発光
  fan: 780, // （任意）ロックした7枚が中央に扇状に並ぶ段
  fanHold: 200,
  gather: 950, // GATHER: キューブへ吸い込まれるまで
  pulse: 380, // PULSE: 1回あたり（×回数）
  flash: 560, // FLASH: 白が全画面を覆うまで
  victoryIn: 520, // VICTORY: 文字とアバターが浮かび上がる
  victoryHold: 1200, //    見せている時間
};

function readSettings() {
  const cs = getComputedStyle(document.documentElement);
  const num = (name, fb) => {
    const v = parseFloat(cs.getPropertyValue(name));
    return Number.isFinite(v) ? v : fb;
  };
  const mobile = isTouchPrimaryDevice();
  return {
    speed: Math.max(0.3, num("--vic-speed", 1)), // 大きいほど速い
    colorStep: num("--vic-color-step", 1), // 1色ごとの間隔の倍率
    gatherSpeed: Math.max(0.3, num("--vic-gather-speed", 1)),
    // 【#385・2026-10-07】ユーザー要望「なんかもっと派手な凝ったアニメーション演出がいい」。
    // 報告のログ（`diag-victory-celebration`）で**演出は全段そろって10.3秒走っていた**ことは
    // 確認できた（`light:false` / `reducedMotion:false` ＝短縮版でもない）。そのうえで物足りない
    // という評価なので、足す方向で直す。まず効くのが**スマホの減衰**——`mobile:true` だったので、
    // 光の帯は**半分**、振動と残光は6割に落ちていた＝一番「派手さ」に効く所を削っていた。
    // 減衰を入れた理由は #348（iPhoneが熱い）だが、あれは**変化が無い間も描き続けていた**件で、
    // こちらは**10秒で終わる一度だけの見せ場**なので事情が違う。0に戻さず 0.85 まで戻す。
    stream: num("--vic-stream", 1) * (mobile ? 0.85 : 1), // 光の帯・霧の量
    pulseCount: Math.max(1, Math.round(num("--vic-pulse-count", 3))),
    pulsePower: num("--vic-pulse-power", 1),
    shake: num("--vic-shake", 1) * (mobile ? 0.8 : 1),
    flashSpeed: Math.max(0.3, num("--vic-flash-speed", 1)),
    white: Math.min(0.98, Math.max(0.5, num("--vic-white", 0.88))), // 白の濃さ
    residue: num("--vic-residue", 1) * (mobile ? 0.85 : 1), // 白の中の七色残光
    // 【#385】脈動のたびに七色の衝撃波を広げる（0で切れる）。DOM＋CSSなので安い。
    rings: num("--vic-rings", 1),
    // 【#385】VICTORY の文字の背後に回る七色の光芒（0で切れる）。
    rays: num("--vic-rays", 1),
    avatarSize: num("--vic-avatar-size", 16), // vmin
    fan: num("--vic-fan", 1) >= 0.5, // ロックした7枚の扇を見せるか
    // 【2026-10-29・ユーザー要望「演出のディテールの凝り度を上げたい」】足した4つ＋ズーム。
    // どれも 0 で切れる（既存の --vic-rings / --vic-rays と同じ作法）。
    cubeRing: num("--vic-cube-ring", 1), // 吸った七色がキューブの周りに溜まる環
    cracks: num("--vic-cracks", 1), // 最後の脈動で表面に走る光のひび
    silhouettes: num("--vic-silhouettes", 1), // 白い光の中に浮かぶ7枚のシルエット
    // 脈動の間だけ寄る倍率。1.01 以下なら寄らない。アグレッシブモードが「切」の人にも寄らない。
    // 🔴【#1113/#1118・続き1220】指の端末では寄らない。寄ると盤の絵を全部大きく描き直すので、いちばん重い所に山が重なる。
    pulseZoom: mobile ? 1 : num("--vic-pulse-zoom", 1.45),
    hold: num("--vic-hold", 1), // 勝利表示を見せる長さの倍率
    mobile,
  };
}

const wait = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
// 【最重要・#192】body 自体がステージ変形（translate+scale、main.js の applyViewportStage）を
// 持っている。#victory-celebration は position:fixed だが body の中にあるので、その変形の
// 影響を受ける座標系に置かれる。一方 getBoundingClientRect() が返すのは**変形後の実画面座標**。
// そのまま left/top に入れると変形が二重にかかり、スマホ／タブレット（倍率≠1・オフセットあり）
// では光やカードが実物から大きく離れた場所に出る（PCは倍率1・オフセット0なので露見しない）。
// ここで root の矩形から倍率と原点を割り出し、**rectOf を通した時点でローカル座標に直す**。
// これ1か所で、光・疑似キューブ・扇のカード・白飛びの中心・キャンバスがまとめて正しくなる。
// 【2026-10-29】脈動の間だけキューブへ寄るための口。main.js が focusCameraOnElement を登録する。
// 登録されていない環境（テスト・プレビュー）では寄らないだけで、演出は今までどおり動く。
let focusCameraHelper = null;
export function registerVictoryCameraFocus(fn) {
  focusCameraHelper = typeof fn === "function" ? fn : null;
}

let stageRoot = null;
let stageS = 1, stageX = 0, stageY = 0, stageW = 0, stageH = 0, stageAt = -1;
function syncStage() {
  if (!stageRoot) return;
  // 1フレームに1回だけ測り直す（毎回測るとリサイズ・盤面追従で無駄が多い）。
  const now = performance.now();
  if (now - stageAt < 12) return;
  stageAt = now;
  const r = stageRoot.getBoundingClientRect();
  const w = stageRoot.clientWidth || 0;
  const ratio = w > 0 && r.width > 0 ? r.width / w : 1;
  stageS = Number.isFinite(ratio) && ratio > 0.05 ? ratio : 1;
  stageX = r.left;
  stageY = r.top;
  stageW = stageRoot.clientWidth || innerWidth;
  stageH = stageRoot.clientHeight || innerHeight;
}
const rectOf = (el) => {
  syncStage();
  const r = el.getBoundingClientRect();
  return {
    left: (r.left - stageX) / stageS,
    top: (r.top - stageY) / stageS,
    right: (r.right - stageX) / stageS,
    bottom: (r.bottom - stageY) / stageS,
    width: r.width / stageS,
    height: r.height / stageS,
  };
};
const centerOf = (el) => { const r = rectOf(el); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
// 演出の中で「画面の幅・高さ」として使う値も、同じローカル座標系のものにする。
const viewW = () => { syncStage(); return stageW || innerWidth; };
const viewH = () => { syncStage(); return stageH || innerHeight; };

// 画面内に実際に見えているか（大きさがあり、ビューポートと重なっている）。
function isVisibleOnScreen(el) {
  if (!el) return false;
  const r = rectOf(el);
  if (r.width < 4 || r.height < 4) return false;
  return r.right > 0 && r.bottom > 0 && r.left < viewW() && r.top < viewH();
}

// 【#192】スマホでは本物のロックエリアが画面外（または極小）になり、プレイヤーが見ているのは
// 画面端の「ミニロックエリア」(.mini-lock-slot、data-side/data-index は本物と同じ)。
// 本物の座標に光を置くと「全然違うところが光る」ので、実際に見えている方を採用する。
// PC は本物が見えているので従来どおり（ミニが無い/見えない時も本物のまま）。
function findLockSlots(player) {
  const side = SEAT_TO_SIDE[player];
  const table = document.getElementById("game-table");
  const real = COLORS.map((_, i) =>
    table ? table.querySelector(`.lock-slot[data-side="${side}"][data-index="${i}"]`) : null
  );
  if (real.filter(isVisibleOnScreen).length >= 4) return real;
  const mini = COLORS.map((_, i) =>
    document.querySelector(`.mini-lock-slot[data-side="${side}"][data-index="${i}"]`)
  );
  return mini.filter(isVisibleOnScreen).length >= 4 ? mini : real;
}
function findWinnerPiece(player) {
  const table = document.getElementById("game-table");
  return table ? table.querySelector(`.piece[data-owner="${player}"]`) : null;
}

let running = false;
let skipRequested = false;
export function isVictoryCelebrationRunning() {
  return running;
}
// 進行中の段を外へ伝える（シミュレーターのステージ表示に使う）。
let onStage = null;
export function setVictoryStageListener(fn) {
  onStage = fn;
}

// 演出を再生し、勝利表示まで終わったら解決する Promise を返す。
// 返り値の film: true なら、勝者の姿と名前まで大きく出し終えている（重ねて窓を出さなくてよい）。
// opts.keepWhite: true なら白い幕を残したまま解決する（リザルトへ地続きで渡すため）。
//   → 呼び出し側は返り値の dismiss() を、リザルトの表示が終わってから呼ぶ。
// 例外が起きても必ず解決する（演出のせいでリザルトへ進めないことがあってはならない）。
export async function playVictoryCelebration(player, opts = {}) {
  const { keepWhite = true } = opts;
  if (running) return { dismiss: () => {} };
  running = true;
  // 🔴 #459: ここで全面 canvas をもう1枚張る前に、霧散演出の取り残しを片付けさせる。
  //    実測（#459 の控え）では、霧散を張った瞬間に合計 77MB・勝利演出の瞬間に 74MB だった。
  //    重ねないだけで山がひとつ減る。止めても右の使用モーダルは必ず出る（スキップと同じ道）。
  try { releaseAllCardDissolves(); } catch {}
  skipRequested = false;
  // ここから「勝利演出＋リザルト」の間は、対局中のお知らせ（獲得/ロック/効果の理由など）を
  // 出さない。既に出ているもの（7色目のロック通知など）もこの時点で片付ける。
  setCelebrationActive(true);
  clearTimeout(celebrationSafetyTimer);
  // 保険: dismiss が何らかの理由で呼ばれなくても、必ず元に戻す（お知らせが以後ずっと
  // 出なくなる方が実害が大きいため）。通常は下の dismiss() で解除される。
  celebrationSafetyTimer = setTimeout(() => setCelebrationActive(false), 180000);
  const s = readSettings();
  const light = isFlightAnimationDisabled() || isArrivalEffectDisabled() || isDeviceLight() || prefersReducedMotion();
  const sp = light ? 3.2 : s.speed; // 動きを減らす設定なら一気に短く
  const ms = (base) => Math.round(base / sp);

  const liveSlots = () => findLockSlots(player).filter(Boolean);
  let slots = liveSlots();
  const piece = findWinnerPiece(player);
  let root = null;
  let cards = [];
  let flares = [];
  let stopFlareTrack = null;
  let ghost = null;
  let stopCanvas = null;
  // 【2026-10-29】足したディテールの持ち物。root の子なので root ごと消えるが、
  // 白に隠れた時点で先に片付ける（下の FLASH 参照）。
  let cubeRing = null;
  let cubeCracks = null;
  let stopCubeTrack = null;
  let cameraZoomed = false;
  let pillars = null;
  let 石の駒 = null;
  // 【続き1222】後半を荒野の場面で見せる。用意できない時・控えめの設定・?ui=0 は null のままで、今までの演出になる
  let film = null;
  let 用意 = null;
  const ringTimers = [];
  // 【#349「CPUの勝利演出がだいぶはしょられてるように見えた」の切り分け用】手元（iPhone相当の
  // 画面・PC、CPUの勝ち／自分の勝ち）では全段が同じ長さで出て再現しなかった。短く見える原因の候補は
  // 「演出中に画面を触って早送りになった」「端末の『視差効果を減らす』で一気に短くなった」
  // 「端末が重くて動きが飛んだ」なので、次の報告でどれか分かるよう、段ごとの時刻と合わせて記録する。
  const t0 = performance.now();
  const stageLog = [];
  let skipAt = null;
  const stage = (name) => {
    stageLog.push(`${name}@${Math.round(performance.now() - t0)}`);
    try { onStage?.(name); } catch (e) {}
  };

  try {
    root = buildRoot();
    document.body.appendChild(root);
    stageRoot = root;
    stageAt = -1;
    syncStage();
    // タップ/クリックで残りを短縮できる（スキップしても勝敗・報酬・リザルトには影響しない）。
    const onSkip = () => {
      if (!skipRequested) skipAt = Math.round(performance.now() - t0);
      skipRequested = true;
    };
    root.addEventListener("pointerdown", onSkip);
    window.addEventListener("keydown", onSkip);
    root._cleanupSkip = () => { window.removeEventListener("keydown", onSkip); };

    const cube = piece ? centerOf(piece) : { x: viewW() / 2, y: viewH() * 0.5 };
    const cubeSize = piece ? rectOf(piece).width : 0;
    // 🔴 【2026-10-29】カメラが寄ると**盤面上の駒は画面の中で動く**。衝撃波と白の中心を
    //    最初に測った cube のまま使うと、寄った後にずれる（続き608 で踏んだ「ゴーストが
    //    カメラの外に居る」のと同じ形）。寄りが入り得る段では必ず今の位置を測る。
    // 🔴【#797・続き820】**キューブが実際に見えている所**を返す。
    //   以前は駒の中心をそのまま返していたが、キューブは translateZ で持ち上がっている
    //   ぶん位置を補正して置かれている（placeGhostCube）。ここが報告
    //   「脈動の波動がキューブとは全然違うところで起こってました」の本体——
    //   衝撃波（spawnPulseRing）と溜まる環（spawnCubeRing）はこの値を使う。
    //   ⚠ ジュエルの駒は壁を消して天面だけにしてある（#730・続き790）ので、
    //     見えている中心が大きく動く＝ずれが目に見えるほど大きくなっていた。
    //   ⚠ まだキューブが出ていない段（WAIT/COLORS）では、今までどおり駒の中心。
    const cubeNow = () => {
      if (ghost) {
        const r = rectOf(ghost);
        if (r.width > 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      return piece ? centerOf(piece) : cube;
    };

    // --- WAIT: 操作を止め、BGMを短くフェードダウンして間を作る ---------------------
    stage("WAIT");
    document.body.classList.add("victory-celebration-active");
    // 【#1096・続き1192】最後のロックの鎖（約2.3秒）が終わってから始める。同時に出ていて、
    //   何が起きているか分からなかった。⚠ 上限つき（演出の印が残っても、勝利は必ず始まる）。
    await waitForBoardAnimation(2800);
    try { stopGameBgm(ms(BASE.hush)); } catch (e) {}
    root.classList.add("is-hushed");
    if (!light) 石の駒 = turnSelfPieceToStone(root, player);
    if (!light && isUiV2()) 用意 = prepareFilm(root, player, s).catch((err) => { console.warn("荒野の場面を用意できなかった", err); return null; });
    // 🔴🔴【続き1084・ユーザー要望】**7色が灯る前にカメラを引く。**
    //   7色目のロックは「最後の1色」の見せ場で finalZoom（既定 1.85）まで寄っている。
    //   戻すのは `scheduleCameraHome`（最大 finalHoldMs ＝既定1.8秒後）の**予約**なので、
    //   **寄ったまま COLORS の点灯が始まり、7つのスロットのうち1つしか画面に入らなかった**
    //   （ユーザー「いまは最後のロックにズームしっぱなしで点灯する。少し引いてからのがいい」）。
    //   ⇒ WAIT の間（既定 700ms）に引き切る。寄り→引き→（PULSE で）また寄る、という
    //     メリハリにもなる。
    // ⚠ **await しない**——引く動きと BGM のフェードは並行に進めたい。
    // ⚠ 既に引いている時は呼んでも動かない（cameraTo は from==target なら no-op）ので、
    //   寄りを切っている人にも影響しない。それでも判定を1つ挟むのは、**後から来る
    //   scheduleCameraHome の予約と競走させない**ため（あちらも home なので結果は同じ）。
    if (!isCinematicCameraHome()) {
      try {
        void cameraHome(Math.max(200, ms(BASE.hush + BASE.hushHold) - 120));
      } catch (e) {
        /* カメラが無い環境（テスト・プレビュー）では引かないだけ */
      }
    }
    await step(ms(BASE.hush) + ms(BASE.hushHold));

    // --- COLORS: 7色が順に発光 → 最後に同時発光 -----------------------------------
    stage("COLORS");
    slots = liveSlots(); // 直前の render() で作り直されている可能性があるので取り直す
    flares = spawnSlotFlares(root.querySelector(".vic-slots"), slots);
    stopFlareTrack = trackSlotFlares(flares, liveSlots);
    if (!light) pillars = startPillars(root, liveSlots, cube, s);
    // 【続き1221】1色ごとの音をやめて、そろう瞬間へ向けてひと続きで高まる音に（管理者の別の鳴らし方では今までどおり）
    const ひと続き = getVictoryChimeStyle() === "sample";
    const 間 = (i) => ms((BASE.colorFirst + (BASE.colorLast - BASE.colorFirst) * (slots.length > 1 ? i / (slots.length - 1) : 1)) * s.colorStep);
    if (ひと続き) playSceneSound("colorsRise", { delayMs: slots.reduce((sum, _, i) => sum + 間(i), 0) });
    for (let i = 0; i < slots.length; i++) {
      flares[i]?.firstChild?.classList.add("is-lit");
      pillars?.light(i);
      // 【ユーザー報告2026-09-09】「一個ずつ光るときの音がダサい」。到達効果音（カードに乗った時の
      // 音）を7回鳴らしていたのが賑やかすぎたので、鐘の響きだけで見せる形にした。以前の鳴り方は
      // 管理者モードの「鳴らし方」で "legacy" を選べば戻る（その時だけ到達効果音も重ねる）。
      if (getVictoryChimeStyle() === "legacy") playSound("arrivalEffect");
      if (!ひと続き) playVictoryChime(i); // 色が灯るたびに1段ずつ音が上がる（ユーザー要望2026-09-03）
      // 前半はゆっくり、後半に向けてテンポを上げる
      await step(間(i));
    }
    flares.forEach((el) => el.firstChild?.classList.add("is-all"));
    if (pillars) {
      pillars.burst(); // 鎖が一斉にはじけて、7本の柱が立つ
      playLockSnap({ snapMs: 40 });
      playPillarRise();
    }
    // 7色が同時に灯る瞬間。鐘で通すなら和音、以前の鳴り方なら従来どおり到達効果音。
    if (getVictoryChimeStyle() === "legacy") playSound("arrivalEffect");
    else playVictoryChimeChord();
    await step(ms(BASE.colorAllFlare));
    film = 用意 ? await Promise.race([用意, wait(400).then(() => null)]) : null;

    // --- （任意）ロックした7枚が中央に扇状に並ぶ ----------------------------------
    if (s.fan && !light) {
      cards = spawnLockedCards(root, player, liveSlots(), { x: viewW() / 2, y: viewH() * 0.42 }, film?.spots, film?.boxes);
      if (film) { // 7本の柱の光を抜けて、荒野の祭壇へ
        film.enter();
        stopFlareTrack?.();
        stopFlareTrack = null;
        root.classList.add("is-film");
        pillars?.stop();
        pillars = null;
        石の駒?.stop();
        document.body.classList.add("vic-board-hidden"); // 画面を覆ったので、下の盤は休ませる
        suspendBoard3dForCelebration();
      }
      if (cards.length) {
        playSound("victoryFan"); // 【2026-10-31】それまでは「カードを抜く音」の流用だった
        requestAnimationFrame(() => cards.forEach((c) => c.classList.add("is-flying")));
        // 色はカードへ移ったので、ロックエリアの光は残さず落とす（ユーザー報告2026-08-31）。
        flares.forEach((el) => el.firstChild?.classList.add("is-drained"));
        setTimeout(() => { stopFlareTrack?.(); stopFlareTrack = null; }, 700);
        await step(ms(BASE.fan * (film ? 1.5 : 1)));
        await step(ms(BASE.fanHold));
      }
    }

    // --- GATHER: 七色が帯・霧になってキューブへ吸い込まれる -------------------------
    stage("GATHER");
    playSceneSound("gatherIn", { delayMs: ms(BASE.gather / s.gatherSpeed) - 50 }); // 【2026-10-31】それまでは「カードを抜く音」の流用（扇と同じ音）だった
    石の駒?.fade();
    if (film) {
      film.gather(ms(BASE.gather / s.gatherSpeed));
    } else if (pillars) {
      pillars.gather(ms(BASE.gather / s.gatherSpeed));
    } else if (!light) {
      // 柱を出せなかった時の控え。帯の出どころ: カードが浮いているならカードの位置から、そうでなければスロットから。
      const origins = cards.length
        ? COLORS.map((_, i) => centerOf(cards[Math.min(i, cards.length - 1)]))
        : liveSlots().map((el) => centerOf(el));
      stopCanvas = runGatherCanvas(root, origins, cube, s, ms(BASE.gather / s.gatherSpeed));
    }
    if (!film) ghost = spawnGhostCube(root.querySelector(".vic-cubes"), piece, cube, cubeSize, player);
    ghost?.classList.add("is-charging");
    // 【2026-10-29】吸った色がキューブに溜まっていくのを見せる（ユーザー案⑤）。
    // 盤面と同じ傾きで寝かせた環を置き、帯が着くのに合わせて1色ずつ灯す。
    if (s.cubeRing > 0 && !light && !film) {
      cubeRing = spawnCubeRing(root.querySelector(".vic-cubes"), cubeNow(), cubeSize, s.cubeRing);
      const perColor = Math.max(40, ms(BASE.gather / s.gatherSpeed) / COLORS.length);
      for (let i = 0; i < COLORS.length; i++) {
        ringTimers.push(setTimeout(() => {
          cubeRing?.children[i]?.classList.add("is-on");
        }, Math.round(perColor * i)));
      }
    }
    // 宙に浮いたカードは、その場で縮むのではなく**キューブへ飛び込んで**消える。
    absorbCardsIntoCube(cards, film ? film.cube : cube);
    await step(ms(BASE.gather / s.gatherSpeed));
    cards.forEach((c) => c.remove());
    cards = [];

    // --- PULSE: キューブが脈動する（後ろほど強く） ---------------------------------
    stage("PULSE");
    // 🔴🔴【#1013・続き1054】**ここで WebGL を畳む。**（A-1 は FLASH で畳んでいたが遅かった）
    //   報告「CPU練習の勝利演出時に落ちました」の計器が、落ちる直前の盤面を残していた:
    //     `camLagMs: 420` / `camLagRebuilt: true` / `texNewColor: 262` / 1コマ 42ms
    //     ＝ **この段のカメラ寄せに追いつこうとして、盤面が作り直されている最中**だった。
    //     同じ瞬間に勝利演出の canvas（gather）と手札の霧散の canvas が生きていて、
    //     記録されたピークは 71MB（うち WebGL のテクスチャ16＋バッファ11）。
    //   ⇒ **寄せる前に畳む**と、①テクスチャ・バッファ・描画用 canvas の合わせて約33MBが返り
    //     ②そもそも**カメラ追従の作り直しが起きない**。
    //   ⚠ 続き683 は「畳むのは白が覆い切ってから（覆う前だと切り替わりが見えてしまう）」と
    //     書いたが、**この段はカメラが大きく寄り、白い脈動が何度も走る**ので、いちばん
    //     切り替わりが分からない所。畳んでいる間は CSS が同じ絵を描く。
    //   ⚠ 下の FLASH にも同じ呼び出しが残っているが、**2度目は何もしない**
    //     （board3dSuspendedByUs で守ってある）＝取りこぼしの保険として残す。
    // 🔴【#1113/#1118・続き1220】指の端末では、ここでは畳まない。畳むと CSS が盤の札を約100枚の層で描き始め、
    //   かえって重くなる（実測: 層131枚 → 229枚）。寄らないので追いかけの作り直しも起きない。白が覆ってから畳む。
    if (!s.mobile) suspendBoard3dForCelebration();
    // 🔴 【2026-10-29・ユーザー案】脈動の間だけキューブへ寄る。
    //   ・寄せるのは #game-table（カメラ）だが、この演出は**その外のレイヤー**に居る。
     //    疑似キューブ・環・ひびは**毎フレーム本物の駒を測り直して追従させる**
    //    （trackSlotFlares と同じやり方。やらないとキューブが2つに分かれて見える）。
    //   ・アグレッシブモードを「切」にしている人には寄せない（cinematicAllows）。
    //   ・動きを減らす設定（light）でも寄せない。
    //   ・戻すのは FLASH の白が画面を覆ってから（下）。寄ったままにすると、この演出が
    //     リザルトの背景として数分間残る間ずっと盤面が歪む。
    if (s.pulseZoom > 1.01 && !light && !film && piece && focusCameraHelper && cinematicAllows("highlight")) {
      cameraZoomed = true;
      stopCubeTrack = trackCubeLayers(() => ghost, () => cubeRing, () => cubeCracks, piece, player);
      try {
        await focusCameraHelper(piece, { zoom: s.pulseZoom, ms: Math.max(220, ms(BASE.pulse)) });
      } catch (err) {
        console.error("victory camera zoom failed", err);
      }
    }
    for (let i = 0; i < s.pulseCount; i++) {
      const power = ((i + 1) / s.pulseCount) * s.pulsePower;
      if (film) film.pulse((i + 1) / s.pulseCount);
      else pulseOnce(root, ghost, power, s.shake, ms(BASE.pulse));
      // 【#385】脈動のたびに七色の衝撃波。--vic-rings が 0 なら出さない。
      if (s.rings > 0 && !film) spawnPulseRing(root, cubeNow(), power * s.rings, i, ms(BASE.pulse));
      // 【2026-10-29・ユーザー案⑦】溜まった環が脈動のたびに満ちて光る（3回とも同じ動きの
      // 繰り返しに見えないように、回を追うごとに強くする）。
      if (cubeRing) {
        cubeRing.classList.add("is-full");
        cubeRing.style.setProperty("--vic-ring-beat-power", String(power));
        cubeRing.style.setProperty("--vic-ring-beat-ms", `${ms(BASE.pulse)}ms`);
        cubeRing.classList.remove("is-beat");
        void cubeRing.offsetWidth; // アニメーションを再スタートさせる
        cubeRing.classList.add("is-beat");
      }
      // 【2026-10-29・ユーザー案⑧】最後の脈動で表面に光のひびが走る＝次の破裂の予告。
      if (s.cracks > 0 && !light && !film && i === s.pulseCount - 1 && !cubeCracks) {
        cubeCracks = spawnCubeCracks(root.querySelector(".vic-cubes"), cubeNow(), cubeSize, s.cracks, ms(BASE.pulse));
      }
      // 【2026-10-31】それまでは「駒を置く音」＋合成の「ドクン」だった（ユーザー報告
      // 「キューブの脈動の音が気に入っていない」）。録音した音1本にして、後ろの脈動ほど
      // 強くする（power は 1/3 → 2/3 → 1）。
      // ⚠ 合成の playPulseThump は残してある（管理者モードの調整つまみもそのまま）。
      //    戻したい時はこの1行を playSound("piecePlace"); playPulseThump(power); に替える。
      // ⚠ power には --vic-pulse-power（既定1.6）が掛かっていて1を超えるので、強弱には使えない
      //    （実測で2回目から頭打ちになり、2回目と3回目が同じ音量になった）。回数の比で出す。
      playSound("victoryPulse", { gain: 0.55 + (0.45 * (i + 1)) / s.pulseCount });
      await step(ms(BASE.pulse));
    }

    // --- FLASH: 白い光が全画面を覆う（何が起きたかは見せない） ----------------------
    stage("FLASH");
    // 【2026-10-31】それまでは「ターン切替の音」＋合成の一撃だった。山場なので録音した音1本に。
    // ⚠ 合成の playVictoryImpact は残してある（戻したい時はこの下に1行足す）。
    playSound("victoryBurst");
    const burst = cubeNow(); // 寄っている間に動いているので測り直す
    root.style.setProperty("--vic-flash-x", `${burst.x}px`);
    root.style.setProperty("--vic-flash-y", `${burst.y}px`);
    root.style.setProperty("--vic-flash-ms", `${ms(BASE.flash / s.flashSpeed)}ms`);
    root.style.setProperty("--vic-white-alpha", String(s.white));
    if (film) film.burst(ms(BASE.flash / s.flashSpeed));
    else root.classList.add("is-flash");
    if (stopCanvas) { stopCanvas(); stopCanvas = null; }
    pillars?.stop();
    石の駒?.stop();
    // 【2026-10-29・ユーザー案⑪】白い光の中に、揃えた7枚のシルエットが一瞬だけ浮く。
    // 「どう勝ったか」が残るディテール。白地の上なので、暗い影として置くだけで見える。
    if (s.silhouettes > 0 && !light && !film) spawnFlashSilhouettes(root, player, s);
    // 環とひびは白に隠れるので、ここで片付ける（この演出はリザルトの背景として数分間残るため、
    // 見えないものを置いたままにしない）。
    cubeRing?.remove(); cubeRing = null;
    cubeCracks?.remove(); cubeCracks = null;
    await step(ms(BASE.flash / s.flashSpeed));
    // 🔴【A-1】ここから先、盤面は白（既定88%）の下に隠れ、**勝利モーダルを閉じるまで（＝数分）**
    //   見えない。その間ずっと WebGL のテクスチャ18MB＋描画バッファ14MB を握っているのは
    //   無駄なので畳む。戻すのは下の dismiss()（＋保険のタイマー）。
    //   ⚠ 畳むのは**白が覆い切ってから**（覆う前だと切り替わりが見えてしまう）。
    //   ⚠ 畳んでいる間は CSS描画が同じ絵を描くので、万一 dismiss が呼ばれなくても
    //     「盤面が消える」ことにはならない（それでも保険のタイマーで必ず戻す）。
    // 🔴【続き1220】白の下の盤は、畳むだけでなく描かせない（畳むと代わりに CSS が同じ盤を描き続けていた）。
    //   幕の地も不透明にしてあるので、見え方は変わらない。戻すのは resumeBoard3dForCelebration。
    document.body.classList.add("vic-board-hidden");
    suspendBoard3dForCelebration();
    // 🔴 カメラを戻すのはここ。白が画面を覆い切っているので**戻る動きは見えない**。
    //    ⚠ 追従は**戻り切ってから**止める。止めたまま戻すと盤面だけが動いて疑似キューブが
    //      取り残される（白は 88% なので完全には隠れない）。finally にも保険の停止がある。
    if (cameraZoomed) {
      cameraZoomed = false;
      cameraHome(600).then(() => {
        stopCubeTrack?.();
        stopCubeTrack = null;
      });
    } else {
      stopCubeTrack?.();
      stopCubeTrack = null;
    }

    // --- VICTORY: 白を保ったまま勝利表示 ------------------------------------------
    stage("VICTORY");
    playSound("victoryTitle"); // 【2026-10-31】ここは今まで無音だった
    if (film) {
      film.reveal();
      buildWinnerStage(root, player, s.mobile);
    } else buildVictoryText(root, player, s);
    requestAnimationFrame(() => root.classList.add("is-victory"));
    await step(ms(BASE.victoryIn));
    await step(ms(BASE.victoryHold * s.hold * (film ? 1.6 : 1)));
    film?.settle();

    // 【重さ対策・2026-09-06】ここから先、この演出は「勝利モーダル→通貨→順位→個人結果→
    // 対戦終了パネル」の**背景**として数分間残る。見せ場は終わっているので、白の中の七色残光の
    // ような重い装飾はここで止める（style.css の .is-settled）。演出そのものの見え方は変わらない。
    root.classList.add("is-settled");
    stage("RESULT");
  } catch (err) {
    console.error("[so7] playVictoryCelebration failed", err);
  } finally {
    for (const c of cards) c.remove();
    stopFlareTrack?.();
    for (const id of ringTimers) clearTimeout(id);
    // 🔴 寄ったまま終わらせない（例外で落ちた時も盤面を元に戻す）。
    stopCubeTrack?.();
    if (cameraZoomed) { cameraZoomed = false; cameraHome(300); }
    stageRoot = null;
    // 【A-1】例外で落ちた時も、白が出ていなければ盤面はそのまま見えているので即戻す。
    //   白を残して返す通常の道（keepWhite）では畳んだままにし、dismiss() で戻す。
    if (!keepWhite) resumeBoard3dForCelebration();
    if (root && !root.classList.contains("is-settled")) film?.settle();
    // flares / ghost は root の子なので root ごと消える。盤面側には何も付けていない。
    if (stopCanvas) stopCanvas();
    pillars?.stop();
    石の駒?.stop();
    document.body.classList.remove("victory-celebration-active");
    try {
      logAction("diag-victory-celebration", {
        player,
        stages: stageLog,
        totalMs: Math.round(performance.now() - t0),
        skippedByTapAtMs: skipAt, // null＝触っていない
        light, // true＝短縮版（下の2つのどちらか）
        flightDisabled: isFlightAnimationDisabled(),
        reducedMotion: prefersReducedMotion(),
        mobile: s.mobile,
      });
    } catch (e) { /* 記録できなくても演出は終える */ }
    running = false;
  }

  // 白い幕を残したまま返す（リザルトが出てから dismiss してもらう）。
  const el = root;
  const dismiss = () => {
    // 白を引く＝リザルトまで終わったので、対局中のお知らせを元に戻す。
    clearTimeout(celebrationSafetyTimer);
    setCelebrationActive(false);
    resumeBoard3dForCelebration(); // 【A-1】白を引くので盤面が見える＝WebGLを戻す
    if (!el) return;
    el._cleanupSkip?.();
    el.classList.add("is-dismissing");
    setTimeout(() => { film?.stop(); el.remove(); }, 700);
  };
  if (!keepWhite) dismiss();
  return { dismiss, film: !!film };

  // スキップされたら以降の待ちを一気に詰める
  async function step(msValue) {
    if (skipRequested) return wait(Math.min(60, msValue));
    return wait(msValue);
  }
}

function prefersReducedMotion() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch (e) {
    return false;
  }
}

// 【続き1185】7本の柱。出せない時は null（今までの光の帯で見せる）。
function startPillars(root, getSlots, cube, s) {
  try {
    const slots = getSlots();
    if (slots.length !== COLORS.length) return null;
    const boxes = slots.map((el) => rectOf(flareTargetOf(el)));
    const cell = boxes.reduce((n, r) => n + r.width, 0) / boxes.length;
    const high = boxes.reduce((n, r) => n + r.height, 0) / boxes.length;
    return createSevenPillars({
      host: root.querySelector(".vic-slots"),
      slots: () => getSlots().map((el) => centerOf(flareTargetOf(el))),
      cube, cell, squash: Math.min(1, Math.max(0.4, high / cell)),
      names: COLORS, colors: COLORS.map((c) => VIVID[c]), amount: s.mobile ? 0.7 : 1,
      view: { w: viewW(), h: viewH() },
    });
  } catch (err) {
    console.warn("7本の柱を出せなかった", err);
    return null;
  }
}

// 【続き1185】負けた人の画面だけ: 自分の駒の色が抜けて、静かに石になる。
// 本物の駒は幕の裏で暗いので、幕の手前に複製を置いてそちらを変える（脈動するキューブと同じ作り）。
function turnSelfPieceToStone(root, winner) {
  try {
    const me = getSelfSeat();
    if (isSpectatingGame() || !me || me === winner || !getState().activePlayers?.includes(me)) return null;
    const piece = findWinnerPiece(me);
    if (!piece) return null;
    const w = rectOf(piece).width;
    const el = spawnGhostCube(root.querySelector(".vic-cubes"), piece, centerOf(piece), w, me);
    if (!el) return null;
    el.classList.add("is-stone");
    const stopTrack = trackCubeLayers(() => el, () => null, () => null, piece, me); // 幕が下りる間にカメラが引く
    const own = getState().tokens.find((tk) => tk.kind === "piece" && tk.player === me);
    playPetrify({
      ...centerOf(piece), cell: w * 1.35, color: VIVID[own?.color] || "#c9d0df",
      track: () => { const r = rectOf(piece); return { x: r.left + r.width / 2, y: r.top + r.height / 2, cell: r.width * 1.35 }; },
    });
    playStoneHush();
    return {
      fade() { stopTrack(); el.classList.add("is-gone"); },
      stop() { stopTrack(); el.remove(); },
    };
  } catch (err) {
    console.warn("石になる駒を出せなかった", err);
    return null;
  }
}

function buildRoot() {
  const root = document.createElement("div");
  root.id = "victory-celebration";
  root.setAttribute("aria-hidden", "true");
  const veil = document.createElement("div");
  veil.className = "vic-veil";
  // 幕(.vic-veil)は backdrop-filter で盤面の彩度・明るさを落とすので、盤面側の要素を
  // いくら光らせても「暗転の裏側」になって色が出ない（ユーザー報告2026-08-30）。
  // 色を見せたいもの（スロットの光・脈動するキューブ）は、幕より手前のこのレイヤーに置く。
  const slotLayer = document.createElement("div");
  slotLayer.className = "vic-slots";
  const canvas = document.createElement("canvas");
  canvas.className = "vic-canvas";
  const cubeLayer = document.createElement("div");
  cubeLayer.className = "vic-cubes";
  const flash = document.createElement("div");
  flash.className = "vic-flash";
  // 【2026-10-29】白い光の中に浮かぶシルエットの層（白より手前・勝利の文字より奥）。
  const silhouettes = document.createElement("div");
  silhouettes.className = "vic-silhouettes";
  const text = document.createElement("div");
  text.className = "vic-text";
  root.append(veil, slotLayer, canvas, cubeLayer, flash, silhouettes, text);
  return root;
}

// COLORS: 勝者のロックスロットと同じ位置・同じ色の光を、幕より手前に置き直す。
// （盤面のスロット自体を光らせると幕の backdrop-filter で色が沈んでしまうため。）
// 色は盤面パレットではなく演出用の VIVID を使う＝暗い幕の上でもはっきり色が分かる。
// 盤面のスロットが**画面上のどこに・どんな形で**映っているかを実測する。
// 【なぜ必要か】盤面は perspective + rotateX + scale3d の中にあり、スロットは画面上では
// 台形（＝傾き・縮み・せん断が混ざった形）に映る。ここで矩形をそのまま重ねると光だけが
// 立って見え、自前の perspective で寝かせても**盤面とは消失点が違う**ので位置がずれる
// （ユーザー報告2026-08-31「ロックの光と実際のロックカードの位置がずれています」）。
// 3Dの計算を自前で積み上げるのではなく、**スロットの中に目印を3つ置いて、その3点が画面上の
// どこに映るかを測り**、同じ写り方（アフィン変換）を光の板にも適用する。これならブラウザが
// 実際に描いた結果をそのまま使うので、傾き・縮み・せん断・盤面の拡大率が全部込みで一致する。
// 🔴 何枚かまとめて測る時は、目印を全部置いてから測る（1枚ずつ置いて測ると、そのたびに画面全体の配置を計算し直す）
function placeSlotMarks(slot) {
  const mark = (left, top) => {
    const d = document.createElement("div");
    d.style.cssText = `position:absolute;left:${left};top:${top};width:0;height:0;pointer-events:none;`;
    slot.appendChild(d);
    return d;
  };
  return [mark("0", "0"), mark("100%", "0"), mark("0", "100%")];
}
function measureSlotQuad(slot, [o, x, y]) {
  const W = slot.clientWidth || slot.offsetWidth || 0;
  const H = slot.clientHeight || slot.offsetHeight || 0;
  if (!W || !H) return null;
  const po = rectOf(o), px = rectOf(x), py = rectOf(y);
  const m11 = (px.left - po.left) / W, m12 = (px.top - po.top) / W;
  const m21 = (py.left - po.left) / H, m22 = (py.top - po.top) / H;
  const det = m11 * m22 - m12 * m21;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-6) return null; // 潰れている＝測れていない
  return { W, H, matrix: `matrix(${m11}, ${m12}, ${m21}, ${m22}, ${po.left}, ${po.top})` };
}

// 光を合わせる相手は「ロックスロットの枠」ではなく**実際に置かれているカード**にする。
// スロットの枠はカードより一回り大きいので、枠に合わせるとカードの外側に光の輪が浮いて見え、
// ユーザーには「ずれている」ように映る（報告2026-08-31）。カードが無い時だけ枠で代用する。
function flareTargetOf(slot) {
  return slot.querySelector(".board-card") || slot;
}

function applySlotQuads(els, slots) {
  const targets = slots.map(flareTargetOf);
  const marks = targets.map(placeSlotMarks);
  const found = targets.map((target, i) => [measureSlotQuad(target, marks[i]), rectOf(target)]);
  marks.flat().forEach((el) => el.remove());
  els.forEach((el, i) => applySlotQuad(el, ...found[i]));
}
function applySlotQuad(el, q, r) {
  if (q) {
    el.style.width = `${q.W}px`;
    el.style.height = `${q.H}px`;
    el.style.transform = q.matrix;
    return;
  }
  // 予備（測れなかった時）: 実測の矩形にそのまま重ねる
  el.style.width = `${Math.max(10, r.width)}px`;
  el.style.height = `${Math.max(10, r.height)}px`;
  el.style.transform = `translate(${r.left}px, ${r.top}px)`;
}

function spawnSlotFlares(layer, slots) {
  if (!layer) return [];
  const els = slots.map((slot, i) => {
    const el = document.createElement("div");
    el.className = "vic-slot";
    el.style.setProperty("--vic-slot-rgb", hexToRgb(VIVID[COLORS[i]] || "#ffffff"));
    const plate = document.createElement("div");
    plate.className = "vic-slot-plate";
    el.appendChild(plate);
    layer.appendChild(el);
    return el;
  });
  applySlotQuads(els, slots);
  return els;
}

// 演出の途中で盤面が動くことがある（render() で手札の枚数が変わると fitTableToViewport が
// 倍率を計算し直す・ウィンドウのリサイズ・「盤面拡大」など）。置いた時の座標のまま放置すると
// そのぶん光が実物のスロットからズレるので、**盤面が動いたら測り直して貼り直す**。
// 毎フレーム測り直すのではなく、スロットの位置が実際に変わった時だけ測り直す。
function trackSlotFlares(flares, getSlots) {
  let raf = 0;
  let last = "";
  const tick = () => {
    raf = requestAnimationFrame(tick);
    const slots = getSlots();
    if (slots.length !== flares.length) return;
    let key = "";
    for (const el of slots) {
      const r = rectOf(flareTargetOf(el));
      key += `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)};`;
    }
    if (key === last) return;
    last = key;
    applySlotQuads(flares, slots);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}
function tableTilt() {
  return getComputedStyle(document.documentElement).getPropertyValue("--table-tilt").trim() || "42deg";
}
function hexToRgb(hex) {
  const h = String(hex).replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

// PULSE: 実物の駒はそのままに、**少し半透明の疑似的な駒**を幕より手前に重ねて、
// こちらを脈動させる（ユーザー提案2026-08-30。以前は実物を光らせていたが、幕の裏で
// 暗くなるうえ、見えているのは白い丸が広がるだけになっていた）。
// 3D空間の外に置いても立方体に見えるよう、ドラッグゴースト(.drag-ghost-piece-outer/-inner)と
// 同じ「perspective + 盤面と同じ傾き」の入れ子を使う。中身は本物の .piece の複製なので、
// プレイヤーが選んでいる駒スキンがそのまま反映される。
function spawnGhostCube(layer, piece, cube, sizePx, player) {
  if (!layer || !piece) return null;
  const size = Math.max(18, sizePx || rectOf(piece).width);
  const outer = document.createElement("div");
  outer.className = "vic-cube";
  outer.style.left = `${cube.x}px`;
  outer.style.top = `${cube.y}px`;
  outer.style.width = `${size}px`;
  outer.style.height = `${size}px`;
  // 発光を白一色にすると、脈動が「ただの白い丸」に見えてしまう（ユーザー報告2026-08-31）。
  // 勝者の駒の色を混ぜて、白は芯だけに留める。
  const own = getState().tokens.find((tk) => tk.kind === "piece" && tk.player === player);
  outer.style.setProperty("--vic-cube-rgb", hexToRgb(VIVID[own?.color] || "#ffffff"));
  const inner = document.createElement("div");
  inner.className = "vic-cube-inner";
  const tilt = tableTilt();
  const clone = piece.cloneNode(true);
  clone.classList.remove("is-my-turn-glow", "is-victory-charging", "is-victory-pulse", "hover-active");
  clone.removeAttribute("data-owner"); // 飾りペットを二重に出さない
  // 🔴【#730・続き790】報告「勝利演出の時、ジュエルが、キューブになる」。
  //   宝石の立体を描くのは WebGL で、描く相手は **#game-table の中の駒だけ**。
  //   この演出の層は body 直下＝盤面の外なので、複製には立体が描かれず
  //   **DOM の立方体（壁4枚）がそのまま見えていた**。
  //   ⇒ 飛翔演出（#545/#549）と同じ手当て＝**壁を消して天面だけ見せる**。
  //     本家は main.js の `markOutsideBoardPiece()`（あちらを import すると循環＝続き573）。
  //     見た目の規則は style.css の `.piece.is-jewel-ghost` に1つだけ在る。
  if (clone.classList.contains("is-jewel-piece")) clone.classList.add("is-jewel-ghost");
  clone.classList.add("vic-cube-clone"); // 置き直す時にこれを測る（placeGhostCube）
  inner.appendChild(clone);
  outer.appendChild(inner);
  layer.appendChild(outer);
  placeGhostCube(outer, piece, cube, size);
  return outer;
}

// 疑似キューブを、実物の駒にぴったり重なる位置・大きさへ置く。
// 🔴 【2026-10-29】**何度でも呼べる**形にした（元は spawnGhostCube の中で1回だけ走っていた）。
//    脈動の間にカメラが寄ると実物の駒は画面の中で動くので、毎フレームこれを呼び直して追従させる
//    （trackCubeLayers）。呼ぶたびに同じ結果になるよう、**まず素の中心へ置いてから測って直す**。
function placeGhostCube(outer, piece, center, sizePx) {
  if (!outer) return;
  const clone = outer.querySelector(".vic-cube-clone");
  const size = Math.max(18, sizePx || (piece ? rectOf(piece).width : 0) || 18);
  const inner = outer.querySelector(".vic-cube-inner");
  outer.style.width = `${size}px`;
  outer.style.height = `${size}px`;
  outer.style.left = `${center.x}px`;
  outer.style.top = `${center.y}px`;
  if (!clone || !inner) return;
  // 盤面は fitTableToViewport の scale3d で拡大されているので、複製をそのまま置くと実物より
  // 小さく見える。CSS上の駒の幅（複製を置いてから測る＝確実に値が取れる）と画面上の実測幅の
  // 比で inner を拡大して、実物にぴったり重なる大きさにする。
  // scale() ではなく scale3d() を使う（scale() はZ軸＝壁の高さを縮めないので立方体が崩れる。
  // fitTableToViewport で同じ罠を踏んだのと同じ理由）。
  const cssW = parseFloat(getComputedStyle(clone).width) || size;
  const k = cssW > 0 ? size / cssW : 1;
  inner.style.transform = `rotateX(${tableTilt()}) scale3d(${k}, ${k}, ${k})`;
  // 立方体は translateZ で持ち上がっている分だけ、箱の中心と「見えている立方体の中心」が
  // ずれる（実測すると実物の駒の少し上に浮いて見えた）。複製を置いた後に実際の見た目の
  // 中心を測り、その差だけ箱をずらして、実物にぴったり重なるようにする。
  const cr = rectOf(clone);
  if (cr.width > 0) {
    outer.style.left = `${center.x + (center.x - (cr.left + cr.width / 2))}px`;
    outer.style.top = `${center.y + (center.y - (cr.top + cr.height / 2))}px`;
  }
  // 🔴【#797・続き820】**補正した後の「見えている中心」を返す。**
  //   脈動の輪とひびも**同じ所**へ置くため（別々に置くと、補正ぶんだけ離れる＝報告の形）。
  //   ⚠ 補正できなかった時（複製がまだ測れない）は、元の中心をそのまま返す。
  const 見えている中心 = rectOf(outer);
  if (見えている中心.width > 0) {
    return { x: 見えている中心.left + 見えている中心.width / 2, y: 見えている中心.top + 見えている中心.height / 2 };
  }
  return center;
}

// 【2026-10-29・ユーザー案⑤】吸った七色がキューブの周りに溜まっていく環。
// 盤面と同じ傾きで寝かせる（衝撃波 .vic-pulse-ring と同じ考え方）ので、机の上に在るように見える。
// DOM は7枚＋器の8個だけ＝キャンバスを増やさない（#441 で canvas は1枚23MBだと分かっている）。
function spawnCubeRing(layer, center, sizePx, power) {
  if (!layer) return null;
  const size = Math.max(18, sizePx || 18);
  const ring = document.createElement("div");
  ring.className = "vic-cube-ring";
  ring.style.left = `${center.x}px`;
  ring.style.top = `${center.y}px`;
  ring.style.width = `${size * 2.6}px`;
  ring.style.height = `${size * 2.6}px`;
  ring.style.setProperty("--vic-cube-ring-power", String(power));
  ring.style.setProperty("--table-tilt-local", tableTilt());
  COLORS.forEach((color, i) => {
    const arc = document.createElement("div");
    arc.className = "vic-cube-ring-arc";
    arc.style.setProperty("--vic-arc-rgb", hexToRgb(VIVID[color] || "#ffffff"));
    arc.style.setProperty("--vic-arc-turn", `${(360 / COLORS.length) * i}deg`);
    ring.appendChild(arc);
  });
  layer.appendChild(ring);
  return ring;
}

// 【2026-10-29・ユーザー案⑧】最後の脈動で表面に走る光のひび。次の破裂の予告になる。
// 細い板を数枚、別々の角度で伸ばすだけ（CSSアニメーション。重い filter は使わない）。
function spawnCubeCracks(layer, center, sizePx, power, durMs) {
  if (!layer) return null;
  const size = Math.max(18, sizePx || 18);
  const box = document.createElement("div");
  box.className = "vic-cube-cracks";
  box.style.left = `${center.x}px`;
  box.style.top = `${center.y}px`;
  box.style.width = `${size * 1.7}px`;
  box.style.height = `${size * 1.7}px`;
  box.style.setProperty("--vic-cracks-power", String(power));
  box.style.setProperty("--vic-cracks-ms", `${Math.max(220, durMs)}ms`);
  // 角度は均等ではなく散らす（均等だと「星」に見えて、割れ目に見えない）。
  for (const deg of [-64, -18, 12, 47, 96, 138]) {
    const line = document.createElement("div");
    line.className = "vic-crack";
    line.style.setProperty("--vic-crack-deg", `${deg}deg`);
    line.style.setProperty("--vic-crack-delay", `${Math.round(Math.random() * 90)}ms`);
    box.appendChild(line);
  }
  layer.appendChild(box);
  return box;
}

// 🔴 【2026-10-29】カメラが寄っている間、キューブ・環・ひびを**毎フレーム実物の駒へ追従**させる。
//    カメラ変形は #game-table にしか掛からず、この演出はその外のレイヤーに居るので、
//    これをやらないと**キューブが2つに分かれて見える**（続き608 と同じ罠）。
//    trackSlotFlares と同じく、**実測した箱が変わった時だけ**置き直す（無駄な書き込みを避ける）。
function trackCubeLayers(getGhost, getRing, getCracks, piece, player) {
  if (!piece) return () => {};
  void player;
  let raf = 0;
  let last = "";
  const place = () => {
    const r = rectOf(piece);
    if (!(r.width > 0)) return;
    const key = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}`;
    if (key === last) return;
    last = key;
    const center = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    // 🔴【#797・続き820】**輪とひびは、キューブが実際に見えている中心へ置く。**
    //   キューブは translateZ で持ち上がっているぶん位置を補正している（placeGhostCube）。
    //   輪だけ補正前の駒の中心に置いていたので、**補正ぶんだけ離れて見えた**（報告の形）。
    //   ⚠ ジュエルの駒は壁を消して天面だけにしてある（#730・続き790）ので、
    //     見えている中心が大きく動く＝ずれが目に見えるほど大きくなっていた。
    const 中心 = placeGhostCube(getGhost(), piece, center, r.width) || center;
    const ring = getRing();
    if (ring) {
      ring.style.left = `${中心.x}px`;
      ring.style.top = `${中心.y}px`;
      ring.style.width = `${r.width * 2.6}px`;
      ring.style.height = `${r.width * 2.6}px`;
    }
    const cracks = getCracks();
    if (cracks) {
      cracks.style.left = `${中心.x}px`;
      cracks.style.top = `${中心.y}px`;
      cracks.style.width = `${r.width * 1.7}px`;
      cracks.style.height = `${r.width * 1.7}px`;
    }
  };
  const tick = () => {
    raf = requestAnimationFrame(tick);
    place();
  };
  // 🔴 カメラが変形を書いたその場でも呼んでもらう（下の syncVictoryCubeToCamera）。
  //    rAF だけに任せると「書かれてから次のコマまで」疑似キューブが取り残される
  //    （実測でヘッドレス最大151px。実機は1コマぶんだが、0 にできるならした方がよい）。
  //    しかも rAF は画面が見えていない間は進まない（#360 で実害）。
  cubeSyncFn = place;
  raf = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(raf);
    if (cubeSyncFn === place) cubeSyncFn = null;
  };
}

// main.js が #game-table の変形を書いた直後に呼ぶ（カメラの1手ごとに疑似キューブも動く）。
// 追従していない間は何もしない＝呼び出し側は条件を持たなくてよい。
let cubeSyncFn = null;
export function syncVictoryCubeToCamera() {
  if (!cubeSyncFn) return;
  try {
    cubeSyncFn();
  } catch (err) {
    console.error("syncVictoryCubeToCamera failed", err);
  }
}

// 【2026-10-29・ユーザー案⑪】白い光の中に、揃えた7枚のシルエットが一瞬だけ浮く。
// 「どう勝ったか」が残るディテール。白地の上なので、暗い影として置くだけで読める。
// ⚠ 扇の段（spawnLockedCards）と違い、**位置を測らない**（白で盤面は見えないので、
//   画面の中央に扇状に並べるだけでよい）。1秒ほどで自分から消える。
function spawnFlashSilhouettes(root, player, s) {
  const layer = root.querySelector(".vic-silhouettes");
  if (!layer) return;
  const side = SEAT_TO_SIDE[player];
  const state = getState();
  const vmin = Math.min(viewW(), viewH()) / 100;
  let shown = 0;
  COLORS.forEach((color, index) => {
    const token = state.tokens.find(
      (tk) => tk.kind === "card" && tk.location.zone === "lock" && tk.location.side === side && tk.location.index === index
    );
    if (!token) return;
    const el = document.createElement("div");
    el.className = "vic-silhouette";
    const offset = index - (COLORS.length - 1) / 2;
    el.style.setProperty("--vic-sil-x", `${offset * 8.4 * vmin}px`);
    el.style.setProperty("--vic-sil-y", `${Math.abs(offset) * 1.3 * vmin}px`);
    el.style.setProperty("--vic-sil-rot", `${offset * 11}deg`);
    el.style.setProperty("--vic-sil-delay", `${index * 26}ms`);
    el.style.setProperty("--vic-sil-rgb", hexToRgb(VIVID[color] || "#ffffff"));
    el.style.width = `${12 * vmin}px`;
    el.style.height = `${12 * vmin}px`;
    el.style.zIndex = String(10 + (7 - Math.abs(offset)));
    layer.appendChild(el);
    shown++;
  });
  if (shown === 0) return;
  layer.style.setProperty("--vic-sil-power", String(s.silhouettes));
  requestAnimationFrame(() => layer.classList.add("is-on"));
  // 見せ場は一瞬。白の中に残り続けると、リザルトの背景として数分間居座ることになる。
  setTimeout(() => {
    layer.classList.remove("is-on");
    setTimeout(() => { layer.innerHTML = ""; }, 420);
  }, 1100);
}

// 中央に扇状に並んだカードを、キューブの位置へ飛び込ませて消す（ユーザー要望2026-08-31
// 「宙に浮いたロックカードが駒に入っていった方が良い」）。カードの箱は元のスロットの位置に
// 置いてあるので、そこからキューブ中心までの差分を改めて --vic-card-tx/ty に入れ直す。
function absorbCardsIntoCube(cards, cube) {
  cards.forEach((el, i) => {
    const cx = parseFloat(el.dataset.cx || "0");
    const cy = parseFloat(el.dataset.cy || "0");
    el.style.setProperty("--vic-card-tx", `${cube.x - cx}px`);
    el.style.setProperty("--vic-card-ty", `${cube.y - cy}px`);
    el.style.setProperty("--vic-card-spin", `${(i % 2 ? 1 : -1) * (140 + i * 25)}deg`);
    el.classList.add("is-absorbing");
  });
}

// 脈動のたびに、同じ疑似キューブが一回り大きく広がって消える残像を1つ置く。
function spawnCubeEcho(ghost, power) {
  if (!ghost?.parentNode) return;
  const echo = ghost.cloneNode(true);
  echo.classList.remove("is-charging", "is-pulse");
  echo.classList.add("is-echo");
  echo.style.setProperty("--vic-echo-power", String(power));
  ghost.parentNode.appendChild(echo);
  setTimeout(() => echo.remove(), 1200);
}

// 【#385】脈動に合わせてキューブから広がる七色の衝撃波。1回ごとに色を変える
// （赤→橙→黄…の順＝COLORS の並びと同じにして、7色の話だと分かるようにする）。
// DOM 1枚＋CSSアニメーションなので、キャンバスの描画量を増やさない。
function spawnPulseRing(root, cube, power, colorIndex, durMs) {
  // 疑似キューブと同じ層（幕より手前。幕の backdrop-filter の裏だと色が沈む）。
  const layer = root.querySelector(".vic-cubes") || root;
  const ring = document.createElement("div");
  ring.className = "vic-pulse-ring";
  const hex = VIVID[COLORS[colorIndex % COLORS.length]] || "#ffffff";
  ring.style.left = `${cube.x}px`;
  ring.style.top = `${cube.y}px`;
  // 🔴 【2026-10-29】hexToRgb は **"255, 64, 92" という文字列**を返す。ここは `.r/.g/.b` を
  //    読んでいたため "undefined, undefined, undefined" が入り、rgba(var(--vic-ring-rgb), …) が
  //    **計算時に無効**になって border-color も box-shadow も落ちていた（＝#385 で足した七色の
  //    衝撃波が、色も光も出ていなかった）。スロットの光・キューブの発光は文字列のまま渡していて
  //    正しかったので、ここだけの取り違え。**同じ関数の戻り値の形を、呼ぶ所ごとに確かめる。**
  ring.style.setProperty("--vic-ring-rgb", hexToRgb(hex));
  ring.style.setProperty("--vic-ring-power", String(power));
  ring.style.setProperty("--vic-ring-ms", `${Math.max(240, durMs * 2.4)}ms`);
  layer.appendChild(ring);
  setTimeout(() => ring.remove(), Math.max(240, durMs * 2.4) + 120);
}

// キューブの脈動1回分（疑似キューブの拡大・発光＋残像＋ごく小さな画面振動）。
function pulseOnce(root, ghost, power, shake, durMs) {
  root.style.setProperty("--vic-pulse-power", String(power));
  root.style.setProperty("--vic-pulse-ms", `${durMs}ms`);
  root.classList.remove("is-pulsing");
  void root.offsetWidth; // アニメーションを再スタートさせる
  root.classList.add("is-pulsing");
  if (ghost) {
    ghost.classList.remove("is-pulse");
    void ghost.offsetWidth;
    ghost.style.setProperty("--vic-pulse-power", String(power));
    ghost.style.setProperty("--vic-pulse-ms", `${durMs}ms`);
    ghost.classList.add("is-pulse");
    spawnCubeEcho(ghost, power);
  }
  const amp = 2.2 * power * shake;
  document.documentElement.style.setProperty("--vic-shake-amp", `${amp}px`);
}

// 勝利表示（白い光の中に浮かび上がる）。文言は物語の意味を断定しないものだけ。
// 光芒は小さな絵に1回だけ描いて、大きく引き伸ばす（ぼんやりした光なので粗さは見えない）。
// 🔴 CSS のグラデーション＋マスクだと、画面の3倍の板をマスクぶんまで持ち、勝った瞬間の重さの半分近くを占めていた。
function drawRays() {
  const c = document.createElement("canvas");
  c.className = "vic-rays";
  c.width = c.height = 512;
  const g = c.getContext("2d");
  if (!g) return c;
  g.translate(256, 256);
  for (let i = 0; i < 14; i++) {
    const a = (i * 26 * Math.PI) / 180 - Math.PI / 2;
    if (i * 26 >= 360) break;
    g.fillStyle = `rgba(${hexToRgb(VIVID[COLORS[i % COLORS.length]] || "#ffffff")}, 0.5)`;
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, 256, a, a + (6 * Math.PI) / 180);
    g.fill();
  }
  // 中心ほど薄く＝文字の下が濁らないように抜く。外の端もなじませる
  const m = g.createRadialGradient(0, 0, 0, 0, 0, 256);
  m.addColorStop(0.2, "rgba(0,0,0,0)");
  m.addColorStop(0.59, "#000");
  m.addColorStop(1, "#000");
  g.globalCompositeOperation = "destination-in";
  g.fillStyle = m;
  g.fillRect(-256, -256, 512, 512);
  return c;
}

function buildVictoryText(root, player, s) {
  const box = root.querySelector(".vic-text");
  box.innerHTML = "";
  // 【#385】文字の背後にゆっくり回る七色の光芒。白い光の中に「何かが起きた」感を足す。
  // 文字より奥（CSS側で z-index を下げてある）。--vic-rays が 0 なら出さない。
  if (s.rays > 0) {
    const rays = drawRays();
    rays.style.setProperty("--vic-rays-power", String(s.rays));
    box.appendChild(rays);
  }
  const avatar = document.createElement("div");
  avatar.className = "vic-avatar";
  avatar.style.fontSize = `${s.avatarSize}vmin`;
  applyAvatarContent(avatar, getPlayerAvatar(player), { large: true });
  const lead = document.createElement("div");
  lead.className = "vic-lead";
  lead.textContent = t("vic.lead");
  const title = document.createElement("div");
  title.className = "vic-title";
  title.textContent = t("vic.title");
  const name = document.createElement("div");
  name.className = "vic-name";
  name.textContent = getPlayerName(player);
  box.append(avatar, lead, title, name);
}

// 【続き1222】後半の場面の材料をそろえる。標準の駒は宝石のキューブ、ほかの駒スキンはその絵で組んだキューブになる。
async function prepareFilm(root, player, s) {
  const own = getState().tokens.find((tk) => tk.kind === "piece" && tk.player === player)?.color;
  const src = getSkinImagePath(own || "red", player);
  const gem = COLORS.indexOf(own);
  // カードの面は、間を取っている間に1枚ずつ作っておく（まとめて作ると、浮かび上がる瞬間に固まる）
  const boxes = new Map();
  const side = SEAT_TO_SIDE[player];
  for (const tk of getState().tokens.filter((k) => k.kind === "card" && k.location.zone === "lock" && k.location.side === side)) {
    boxes.set(tk.id, buildCardBox(tk.cardId, getCardImagePath(tk.cardId)));
    await wait(16);
  }
  const film = await createVictoryFilm({
    host: root, view: { w: viewW(), h: viewH() }, names: COLORS, colors: COLORS.map((c) => VIVID[c]), own: VIVID[own] || "#fff0cf",
    pieceSrc: src, gemSrc: gem >= 0 && src === `assets/pieces/${own}.webp` ? `assets/home/cube-${gem}.webp` : null, mobile: s.mobile, stage: getVictoryStage(),
  });
  if (film) film.boxes = boxes;
  return film;
}

// 光の中に立つ勝者。7色がそろった時の姿（絵が無いアバターは、写真や絵文字を丸く）。
function buildWinnerStage(root, player, mobile) {
  const box = root.querySelector(".vic-text");
  box.innerHTML = "";
  box.classList.add("is-stage");
  box.style.setProperty("--vf-u", `${Math.min(viewH() / 720, viewW() / 900)}px`);
  box.style.setProperty("--vf-h", `${viewH()}px`);
  const avatar = getPlayerAvatar(player);
  const figure = document.createElement("div");
  const drawn = typeof avatar === "string" && /assets\/avatars\//.test(avatar);
  figure.className = drawn ? "vf-figure" : "vf-figure is-round";
  const src = drawn ? getEnragedVariant(getAvatarVariant(avatar, "front")) : avatar;
  applyAvatarContent(figure, src, { large: true });
  // 【続き1244】勝者が顔を上げ、炎や髪がゆれる。動かせない絵・動かせない端末では、今までの絵のまま
  if (drawn) animatePortrait(figure, src, { victor: true, phone: mobile, size: mobile ? 400 : 640 });
  const words = document.createElement("div");
  words.className = "vf-words";
  const line = (name, text) => { const el = document.createElement("div"); el.className = name; el.textContent = text; words.appendChild(el); return el; };
  line("vf-lead", t("vic.lead"));
  const title = line("vf-title", "");
  [...t("vic.title")].forEach((ch, i) => { const c = document.createElement("span"); c.textContent = ch; c.style.setProperty("--i", i); title.appendChild(c); });
  line("vf-name", getPlayerName(player));
  box.append(figure, words);
}

// ロックした7枚を、いまロックエリアに見えている位置そのままで作り、中央へ扇状に集める。
// spots を渡すと、扇ではなくその場所（荒野の祭壇の上の弧）へ集める。
function spawnLockedCards(root, player, slots, mid, spots = null, boxes = null) {
  const side = SEAT_TO_SIDE[player];
  const state = getState();
  const vmin = Math.min(viewW(), viewH()) / 100;
  const out = [];
  COLORS.forEach((color, index) => {
    const token = state.tokens.find(
      (tk) => tk.kind === "card" && tk.location.zone === "lock" && tk.location.side === side && tk.location.index === index
    );
    const slot = slots[index];
    if (!token || !slot) return;
    const r = rectOf(slot);
    if (r.width === 0) return;
    const el = document.createElement("div");
    el.className = "vic-card";
    el.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;`;
    el.dataset.cx = String(r.left + r.width / 2);
    el.dataset.cy = String(r.top + r.height / 2);
    const offset = index - (COLORS.length - 1) / 2;
    el.style.setProperty("--vic-card-tx", `${mid.x - (r.left + r.width / 2) + offset * 9.2 * vmin}px`);
    el.style.setProperty("--vic-card-ty", `${mid.y - (r.top + r.height / 2) + Math.abs(offset) * 1.1 * vmin}px`);
    el.style.setProperty("--vic-card-rot", `${offset * 13}deg`);
    el.style.setProperty("--vic-card-scale", String((13 * vmin) / r.width));
    el.style.setProperty("--vic-card-color", VIVID[color] || "#fff");
    const spot = spots?.[index];
    if (spot) {
      el.style.setProperty("--vic-card-tx", `${spot.x - (r.left + r.width / 2)}px`);
      el.style.setProperty("--vic-card-ty", `${spot.y - (r.top + r.height / 2)}px`);
      el.style.setProperty("--vic-card-rot", `${spot.rot}deg`);
      el.style.setProperty("--vic-card-scale", String(spot.size / r.width));
    }
    el.style.zIndex = String(10 + (7 - Math.abs(offset)));
    el.appendChild(boxes?.get(token.id) || buildCardBox(token.cardId, getCardImagePath(token.cardId)));
    root.appendChild(el);
    out.push(el);
  });
  return out;
}

// GATHER段のCanvas: 7色が帯・霧のように揺れながらキューブへ向かい、周囲を短く旋回してから
// 吸い込まれる。直線のレーザーにしない・7色が混ざって水色一色にならないようにする。
function runGatherCanvas(root, origins, cube, s, durMs) {
  const canvas = root.querySelector(".vic-canvas");
  // 【A-1・2026-11-10】上限は crash-blackbox.js に1つだけ置いてある（既定値を2か所に書かない）。
  // 【続き826】解像度の決め方は crash-blackbox.js に1つだけ（スマホはさらに低い）。
  const dpr = effectCanvasDpr();
  const W = canvas.clientWidth || viewW();
  const H = canvas.clientHeight || viewH();
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // 🔴 ここが勝利演出でいちばん重い瞬間（1600x900 に dpr の2乗 ＝ 約23MB）。
  //    GATHER の約950msだけ生きて width=0 で手放されるので、**5秒ごとの心拍では跨いでしまう。**
  //    #454/#446（勝利演出中に落ちた）の決め手を残すため、張った直後に1回だけ控える。
  noteBlackboxWeight("victory-gather-canvas");

  // 色ごとに、スロット→キューブへ向かう粒（帯を構成する）
  const perColor = Math.max(6, Math.round(22 * s.stream));
  const parts = [];
  COLORS.forEach((color, i) => {
    const from = origins[i];
    if (!from) return;
    for (let k = 0; k < perColor; k++) {
      parts.push({
        color: VIVID[color] || "#fff",
        from,
        // 出発の遅れ（色ごとにずらして、帯が順に伸びていくように）
        delay: (i / COLORS.length) * 0.22 + (k / perColor) * 0.5,
        // 揺れ（直線にしないための横ぶれ）
        sway: (Math.sin(i * 3.1 + k * 1.7) * 0.5 + Math.sin(k * 0.9) * 0.5) * (60 + (k % 5) * 22),
        swayPhase: k * 0.7 + i,
        size: 2.4 + (k % 4) * 1.1,
        // 旋回（キューブの手前で短く回ってから吸い込まれる）
        spin: (k % 2 ? 1 : -1) * (0.7 + (k % 3) * 0.25),
      });
    }
  });

  let raf = 0;
  const t0 = performance.now();
  let stopped = false;
  function frame(now) {
    if (stopped) return;
    const tt = Math.min(1, (now - t0) / durMs);
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    for (const p of parts) {
      const local = (tt - p.delay) / (1 - p.delay);
      if (local <= 0) continue;
      const u = Math.min(1, local);
      // 手前90%は「揺れながら近づく」、最後10%で旋回して吸い込まれる
      const approach = Math.min(1, u / 0.9);
      const swirl = Math.max(0, (u - 0.9) / 0.1);
      const ease = approach * approach * (3 - 2 * approach);
      let x = p.from.x + (cube.x - p.from.x) * ease;
      let y = p.from.y + (cube.y - p.from.y) * ease;
      // 横ぶれ（進むほど収束）
      const wob = Math.sin(u * 6.2 + p.swayPhase) * p.sway * (1 - ease);
      const dx = cube.x - p.from.x;
      const dy = cube.y - p.from.y;
      const len = Math.hypot(dx, dy) || 1;
      x += (-dy / len) * wob;
      y += (dx / len) * wob;
      if (swirl > 0) {
        const ang = swirl * Math.PI * 2 * p.spin;
        const rad = 26 * (1 - swirl);
        x = cube.x + Math.cos(ang) * rad;
        y = cube.y + Math.sin(ang) * rad;
      }
      const alpha = Math.min(1, u * 3) * (1 - swirl * 0.5) * 0.85;
      ctx.fillStyle = p.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(x, y, p.size, 0, Math.PI * 2);
      ctx.fill();
      // 霧（薄く大きい残り）
      ctx.globalAlpha = alpha * 0.18 * s.stream;
      ctx.beginPath();
      ctx.arc(x, y, p.size * 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    ctx.clearRect(0, 0, W, H);
    // 【重さ対策・2026-09-06】この後もキャンバスは勝利表示・リザルトの背景として残り続けるが、
    // 中身はもう使わない。全画面ぶんの描画バッファ（1600x900 に dpr の2乗＝最大20MB超）を
    // 抱えたままにすると、画像だけで既に苦しいiPhoneのGPUメモリを圧迫する（#223 の系統）。
    // 大きさを 0 にして手放す（要素自体は root ごと片付けられる時に消える）。
    canvas.width = 0;
    canvas.height = 0;
  };
}
