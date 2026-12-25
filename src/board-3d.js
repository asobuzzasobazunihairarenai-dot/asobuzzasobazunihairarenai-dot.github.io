// 盤面のWebGL描画（three.js）— iPhoneのチカチカ／強制終了対策の第1段（2026-09-04）。
//
// 【なぜ作るのか】
// 今の盤面は 49マス・カード・駒・プレイマットが**全部バラバラのHTML要素**で、ブラウザは
// それぞれに合成レイヤーとテクスチャを用意して重ね合わせている。iOSはこの「枚数」と
// そのためのGPUメモリに厳しく、限界に近づくとチラつき、超えるとページごと落ちる（#223）。
// three.jsは**1枚のキャンバスにまとめて描く**ので、この重ね合わせの負担そのものが消える。
//
// 【この段の設計（重要）】
// ゲームのロジックやDOM構造は一切作り直さない。やることは
//   「#game-table の中で **背景画像を描いている要素** を探し、その要素が画面上のどこに
//     どう映るはずかを計算して、同じ絵をWebGLで描く。元のDOMからは絵だけ剥がす」
// だけ。つまり **CSS 3D → WebGL の変換器**であって、盤面の作り直しではない。
// これにより:
//   ・タップ判定（elementsFromPoint ベースの自前方式）は**そのまま**動く。DOMの箱は残す。
//   ・管理者モードの位置調整スライダーも**そのまま**効く（CSSの値を読んで描くため）。
//   ・カード面の文字・多言語・自動フィットも影響を受けない（この段では文字は元のDOMのまま）。
//   ・失敗しても設定を戻せば完全に元通り（既定はOFF）。
//
// 【投影の一致】
// CSSの perspective は「(perspective-origin, P) にカメラを置き、z=0 の平面に投影する」
// ピンホールカメラそのもの。three.js 側でも同じ位置・同じ視錐台（画面の中心とカメラの
// 真下がズレるので**軸をずらした視錐台**）を作れば、DOMの当たり判定と描いた絵がピクセル
// 単位で一致する。位置は各要素の offsetLeft/offsetTop（＝変形前のレイアウト座標）と
// computed transform を root まで積み上げて求める——CSSの計算を二重に書かない。

import * as THREE from "../vendor/three.module.min.js";
import { subscribe } from "./state.js";
import { logAction } from "./action-log.js";
import {
  isBoard3dEnabled,
  setBoard3dEnabledSetting,
  setBoard3dInvalidator,
  setBoard3dTransformNoter,
  setBoard3dFlusher,
  setBoard3dAnimTracker,
  isBoard3dLit,
  setBoard3dLitChangeHandler,
  getBoard3dLight,
  setBoard3dLightChangeHandler,
} from "./board-3d-setting.js";
// 【#324・2026-09-07】2D表示（body.diagnostic-flatten-3d）中はWebGL描画を止めるために見る。
// tablet-2d-mode.js は board-3d.js を import しないので循環しない。
import { isFlatten2dMode, onFlatten2dModeChange } from "./tablet-2d-mode.js";
// 【続き677】1st EDITION の駒は立方体ではなく**宝石の立体**で描く。
// jewel-piece-shape.js は three.js 以外を import しない葉なので循環しない（続き573）。
import { getJewelGeometry, getJewelFacetCount, JEWEL_TOP_Z } from "./jewel-piece-shape.js";
// 【#543・2026-11-10】WebGL が抱えている量を墜落の控えへ（crash-blackbox は import を
// 1つも持たない葉なので循環しない）。
import { registerBlackboxProbe } from "./crash-blackbox.js";
// 【続き1114】立体ペット。board-3d の WebGL に相乗りして描く（新しい文脈は作らない）。
import { syncPet3d, releasePet3d } from "./pet-3d.js";
import { isPet3dEnabledSetting } from "./pet-3d-setting.js";
import { syncGrayWorld, releaseGrayWorld } from "./gray-world.js";
// 【続き1163】カード・山・マットの質感（厚み・つや・空押し・箔・布目）。何も import しない葉。
import { applyFinish, prepareFinish } from "./card-finish.js";
// 【続き1163】駒の立体と質感（彫り込み・つや）。three.js 以外を import しない葉。
import { createPieceSolid, dressPieceSolid, getPieceSolidInfo, isPieceSolidReady, releasePieceTextures } from "./piece-solid.js";

let renderer = null;
let scene = null;
let camera = null;
let canvasEl = null;
let rootGroup = null;
let rafId = null;
let active = false;
let needsRebuild = true;
// 【#348「iPhoneの画面がすごく熱い」】以前は requestAnimationFrame のたびに**毎回** renderer.render()
// していた（何も変わっていなくても1秒に最大60回、iPhoneでは3倍の解像度で盤面全体を描き直す）。
// 描く中身（板の位置・色・テクスチャ）が変わるのは「作り直した／見え方(カメラ・盤面の変形)が
// 変わった／テクスチャが読み込み終わった／キャンバスの大きさが変わった」時だけなので、その時だけ描く。
// 待っている間の描画は 60回/秒 → 保険の作り直し（500ms毎）ぶんの 約2回/秒 になる。
let needsDraw = true;
let drawsSinceLog = 0;
let lastCameraKey = "";
// 【2026-10-18・ユーザー報告「カメラがズームするとき、駒と盤面がしっかり連動していないことが
// ある。マットだけ動いて、少し後に駒がジャンプする」】
// **本当にズレているのかを実機で測って記録に残す**（手元＝ヘッドレスは毎秒3コマしか出ないので、
// 滑らかさの違いを測れない。推測で直す前に、数字が不具合報告に乗るようにする）。
// 測るのは「**DOM の変形を書いてから、WebGL がその変形で描き終えるまで**」。
// DOM（マット・枠・光）は style を書いた時点で動くので、この時間がそのまま
// 「マットは動いたのに駒はまだ前の位置」の長さになる。diag-board3d に camLagMs として出す。
// ⚠ **board-3d の中だけで読むと必ず 0 になる**（syncCamera が読んで同じフレームで描くため）。
//   なので書く側（main.js の writeTableTransform）から合図をもらう。
let pendingTransformKey = null;  // DOM に書かれたが、まだ描けていない変形
let pendingTransformAt = 0;      // それが書かれた時刻
let worstCamLagMs = 0;           // 前回の記録以降でいちばん長かったズレ
let camLagSamples = 0;           // そのうち実際に測れた回数
// 【#409・2026-10-20】**いちばん長かったズレが『どういう待たされ方』だったのかを足す。**
// 実機（PC・毎秒100コマ出ている速い機械）でも 40〜150ms のズレが出ており、**描くのが重いせい
// ではない**ところまでは分かった。残るのは「主スレッドが1回どかんと止まった」のか「コマは
// 回っていたのに描き直しが何コマも飛んだ」のかで、**直し方が正反対になる**。
//   ・**frames は普通 1**（変形は board-3d のコマとコマの間に書かれ、次のコマで描かれるため）。
//     この時 **camLagMs ≒ camLagGapMs** なら「その1コマが長かった」＝**主スレッドが詰まった**。
//     直す先は『1コマでやっている仕事を減らすこと』（作り直し・テクスチャの作り直しなど）。
//   ・**frames が 2 以上**なら、**コマは回っていたのに描き直しを飛ばした**ということ。
//     これは board-3d 側の作りの問題（syncCamera の早期 return など）で、直す先が全く違う。
//   ⚠ ヘッドレスはWebGLをCPUで描くので**絶対値は参考にならない**。実機の数字で読むこと。
// rebuilt は、その描いたコマで板の作り直しが走っていたか（作り直しは実機で 103〜151ms かかる）。
let frameSeq = 0;                // frame() が回った回数
let pendingTransformFrame = 0;   // 変形が書かれた時点の frameSeq
let worstCamLagFrames = 0;       // いちばん長かったズレの「飛んだコマ数」
let worstCamLagGapMs = 0;        // そのコマの間隔
let worstCamLagRebuilt = false;  // そのコマで作り直しが走っていたか
let rebuildTimer = null;
let unsubscribe = null;

// 要素 → その要素を描いているメッシュ。作り直しを避けて使い回す。
const meshByElement = new Map();
// 同じ要素が「画像の板」と「形の板」を両方持つことがある（例: 盤面のカードは、絵はWebGL、
// 枠線もWebGL）。混ざらないように別のMapで持つ。
const shapeMeshByElement = new Map();
// 【続き677】.piece.is-jewel-piece → 宝石の立体（1つの .piece につき1つ）。
// こちらは板（PlaneGeometry）ではないので上の2つとは別に持つ。
const jewelMeshByElement = new Map();
// 【続き1163】.piece → 角の丸い立体（ジュエル以外の駒。1つの .piece につき1つ）。
const solidMeshByElement = new Map();
// 画像URL → テクスチャ。同じカード裏面などを何度も読み込まない。
// 🔴🔴【続き752・墜落11件（#377 #446 #454 #459 #505 #516 #543 #579 #629 #634 #663）】
//   **この棚には長いあいだ掃除が1つも無かった**（`textureCache.delete` はこのファイルに
//   1か所も無く、対局を畳む時に丸ごと clear するだけ）。形の板（shapeTextures）には
//   #275 の時から上限と掃除が在るのに、**絵の方だけ取り残されていた。**
//   ＝一度でも盤面に出た絵は、盤面から消えても、その対局の間ずっと GPU に居座る。
//
//   実測（続き752・本物の控え11件。全件 navType:back_forward ＋ prevLastError:null
//   ＝例外ゼロで端末がタブを捨てている）:
//     #579（2026-11-11・256px へ縮める前） tex **62MB** / 合計 **137MB**
//     #663（2026-11-14・縮めた後）        tex **46MB** / 合計 **106MB**
//   画像36MB・canvas24MB より大きい＝**いちばん重い所がここだった。**
//   手元の実測でも、カードを12枚めくって裏へ戻すと **12枚とも残り、どれも板が貼っていない**
//   （1往復で19%が無駄。長い4人戦ではこれが積もる）。
const textureCache = new Map();
// 🔴 **棚の大きさは「枚数」ではなく「MB」で測る。**
//   形の板は全部256px以下なので枚数で足りるが、絵は 0.18MB（ロックの帯）から
//   6MB（背景）まで**30倍**ちがう。枚数で切ると「背景1枚を捨ててカードの絵32枚を残す」
//   ような取り違えが起きる（実測: 背景 1672x941＝6MB・プレイマット 1080x1080＝4.45MB・
//   カードの絵 256x256＝0.25MB）。
// 🔴【#797 ほか墜落10件・続き821】**スマホだけ、持ち分をさらに絞る。**
//   墜落の記録を10件とも読んだら、**全部 dpr 3 のスマホ**で、例外ではなく
//   **OS がタブを捨てていた**（`prevLastError: null`）。いちばん新しい #797 の内訳は
//   合計 93MB ＝ canvas 24 ＋ **WebGLのテクスチャ 34** ＋ 画像 14 ＋ 合成層 15 ＋ 音 11 で、
//   **いちばん大きいのがテクスチャ**（115枚）。
//   ⚠ PC では1件も落ちていないので、**PC は今までどおり**（絵の読み直しを増やさない）。
//   ⚠ 捨てても絵は消えない（次に要る時に読み直すだけ）。
//   🔴 **これで落ちなくなったとは言えない。** 山をもう一段下げただけ。
function スマホか() {
  try { return document.body.classList.contains("is-phone-device"); } catch { return false; }
}
const IMAGE_TEX_SPARE_MB_PC = 6; // いま貼っている分への上乗せ（めくり戻しを吸収＝カードの絵24枚ぶん）
const IMAGE_TEX_HARD_MAX_MB_PC = 32; // 端末のメモリのための絶対上限
const IMAGE_TEX_SPARE_MB_PHONE = 3;
const IMAGE_TEX_HARD_MAX_MB_PHONE = 18;
let imageTextureEvictions = 0;
const textureLoader = new THREE.TextureLoader();

// この段で「絵を担当する」要素。ここに挙げたものだけWebGLで描き、CSS側では絵を消す
// （src/style.css の body.board-3d-on 参照）。枠線・光彩・文字は今まで通りDOMのまま。
// 🔴🔴【#750・続き803】**ここには一度「床とプレイマットは入れない」と書いてあった。**
//   その後（2026-09-05・第3段）キャンバスを盤面DOMの**奥**へ置く作りに変えた時に、
//   重なり順のために2つとも**入れた**のに、この覚え書きだけ古いまま残っていた。
//   しかもそこには「background-size:contain なので箱と絵の縦横比が違い、板にそのまま
//   貼ると伸びてしまう」と**起きることまで書いてあった**——そのとおりになった
//   （1672x941 の絵が正方形の板いっぱいに伸び、**縦に1.78倍**＝「背景が縦向き」）。
//   ⇒ いまは下の containBox() が `background-size: contain` を尊重するので入れてよい。
//   ⚠ **覚え書きが古いまま残ると、同じ取り違えがまた起きる。**
// 【床（.table-background-bg）について】4.75倍に拡大された巨大な板で、傾けると地平線の
// 彼方まで伸びる（実測で画面座標 -59197〜60799px）。
// 【プレイマット（.playmat-bg）について】`background-size: 100% 100%`（箱いっぱいに
// 引き伸ばす）なので、板にそのまま貼るのが**CSSとまったく同じ**＝調整は要らない。
// 【#245】山の側面（.stack-front/back/left/right）はここに入れない。あちらは画像を持たず
// CSSの色と inset の影だけで描いているので、WebGLに移そうとしても板が作られず、
// 塗りを剥がした結果まるごと消えてしまう（ユーザー報告「山札の側面がなくなっちゃってます」）。
// 山の**上面**だけは実際のカード画像を持つのでWebGLで描く。
// .lock-area-bar-image（盤面とロックエリアの間の装飾バー・4辺で計4枚）もここに含める。
// iPhoneでこのバーだけがチカチカし続ける報告（#257/#259）があり、WebGL描画がONの時に
// 「盤面の中で唯一DOMが絵を描いたまま残っていた要素」がこれだったため。板は薄く盤面の
// 平面に収まり、DOM順でも盤面・ロックエリアより前（＝奥に描かれる）ので重なり順は変わらない。
const PAINT_SELECTOR = [".board-card", ".piece-face", ".stack-top", ".lock-area-bar-image", ".playmat-bg", ".table-background-bg"].join(",");

// 【第2段（2026-09-04）】画像だけでなく、**マスとロックスロットの「形」**（角丸の枠と
// 薄い背景色）もWebGLで描く。狙いは合成レイヤーの枚数を減らすこと——iOSは preserve-3d の
// 中の要素ひとつひとつに合成レイヤーを作るので、49マス＋28スロットが「何も塗らない箱」に
// なれば、その分の描画コストが丸ごと消える（実測: 盤面の中で何かを塗っているDOM要素が
// 156 → 26 になった）。
//
// 【これらは画像を持たないので、CSSの値からその場でテクスチャを作る】
// 枠線・背景色・角丸の値は getComputedStyle から読む。ただしWebGL描画中はその値を
// **こちら側で剥がしている**ので、読む瞬間だけ剥がすルールを一時的に無効化する
// （stripSheet.disabled）。剥がすのは背景色と枠線の色だけで、**枠線の太さは残す**
// （box-sizing の都合でレイアウトが変わってしまうため）。outline（選択中のマスの光る枠）と
// box-shadow（ロックスロットのグロー）は剥がさない——箱の内側/外側に描かれるもので、
// WebGLの板（枠だけ・中は透明）に隠されないため、今までどおりDOMのまま動く。
const SHAPE_SELECTOR = ".cell, .lock-slot, .board-card";
// 🔴🔴【続き1130】**立体ペットが居る時だけ、床の飾りもこちらで描く。**
//   ユーザー報告（実機の絵つき）「マスのハイライトがペットに貫通している」
//   「ジュエルの丸い影の枠がペットより手前に来ている」。
//   【なぜ起きるか】このキャンバスは**盤面のDOMより奥**（上の 1414 行目の注）。
//     立体ペットはキャンバスの中に居るので、**DOMで描いている物は何でもペットより手前**になる。
//     緑のハイライト（壁と輪）もジュエルの光の輪も DOM なので、必ず貫通して見える。
//   【直し方】立体の中に居る物の重なりは**立体の中で決める**のが筋（ユーザー判断「Aで行こう」）。
//     ⇒ これらも板にして同じ絵の中へ入れる。床の飾りは床の高さに在るので、
//       その上に立つペットが自然に手前になる。
//   ⚠ **立体ペットが切れている時は今までどおり**（＝遊んでいる人の見た目も負荷も1ミリも変わらない）。
//     立体ペットは既定OFFの試作で、しかも居る間は毎コマ描き直している（frame の syncPet3d）ので、
//     この追加で新しく増える描き直しは無い。
const PET_FLOOR_SELECTOR = ".so7-move-glow-flame, .so7-move-glow-ring, .piece-glow, .piece";
function shapeSelector() {
  return isPet3dEnabledSetting() ? SHAPE_SELECTOR + ", " + PET_FLOOR_SELECTOR : SHAPE_SELECTOR;
}

// 【続き677】宝石の立体で描く駒。.piece に付く目印（main.js の buildCubePiece）。
// この駒の .piece-face は板にしない（代わりに立体を1つ描く）。
const JEWEL_SELECTOR = ".piece.is-jewel-piece";
function isJewelFace(el) {
  return el.classList.contains("piece-face") && !!el.parentElement?.classList.contains("is-jewel-piece");
}
// 【続き1163】ふつうの駒も、絵の用意ができ次第、板5枚ではなく立体1つで描く。
// ⚠ 用意ができるまで・絵が読めない時は、今までどおり板で描く。
const SOLID_SELECTOR = ".piece[data-piece-art]:not(.is-jewel-piece)";
const onPieceArtReady = () => {
  needsRebuild = true;
  scheduleRender();
};
function isSolidFace(el) {
  if (!el.classList.contains("piece-face")) return false;
  const piece = el.parentElement;
  return !!piece?.matches(SOLID_SELECTOR) && isPieceSolidReady(piece.dataset.pieceArt, onPieceArtReady);
}
let stripSheet = null;
function ensureStripSheet() {
  if (stripSheet) return stripSheet;
  const el = document.createElement("style");
  el.id = "board-3d-shape-strip";
  el.textContent =
    // 盤面の外の同名要素（ドラッグ/移動ゴースト等）まで剥がさないよう #game-table の中に限る。
    "body.board-3d-on #game-table .cell, body.board-3d-on #game-table .lock-slot, body.board-3d-on #game-table .board-card {" +
    "background-color: transparent !important; border-color: transparent !important; }" +
    // ロックスロットのグロー（枠の外側にぼんやり広がる色）もWebGL側で描くので剥がす。
    "body.board-3d-on #game-table .lock-slot { box-shadow: none !important; }" +
    // 🔴【続き1130】立体ペットが居る時だけ、床の飾りも WebGL 側で描く（上の shapeSelector）。
    //   ⚠ **アニメーションも止める**。板の位置と絵は作り直しの時にしか読み直さないので、
    //     DOM だけが動くと**動いているのに板は止まっている**という食い違いになる。
    //     ⇒ 立体ペットを出している間は、光は**揺れず・昇らず、立ったまま**になる。
    //   ⚠ !important が要る（光はアニメーションで値を書くので、ふつうの宣言では勝てない）。
    "body.board-3d-on.pet-3d-on #game-table .so7-move-glow-flame {" +
    "background-image: none !important; animation: none !important; }" +
    "body.board-3d-on.pet-3d-on #game-table .so7-move-glow-ring {" +
    "border-color: transparent !important; animation: none !important; }" +
    "body.board-3d-on.pet-3d-on #game-table .piece-glow {" +
    "box-shadow: none !important; animation: none !important; }" +
    "body.board-3d-on.pet-3d-on #game-table .piece { box-shadow: none !important; }" +
    "body.board-3d-on.pet-3d-on #game-table .cell { outline-color: transparent !important; }";
  document.head.appendChild(el);
  stripSheet = el.sheet;
  return stripSheet;
}

// 角丸の枠＋背景色を1枚の小さな画像として作る（同じ見た目のものは使い回す）。
const shapeTextures = new Map();
// 捨てた（作り直した）回数。増え続けているなら「同じ見た目のテクスチャを毎フレーム作り直して
// いる＝GPUへの転送が止まらない」状態で、iOSのチカチカの原因になり得る（#262の切り分け用）。
let shapeTextureEvictions = 0;
// 【#330・2026-09-07】ユーザー報告「iPhoneでカクつく」。報告ログでは texShape が上限80に
// 張り付いたまま texEvicted が 433 まで増え続けており（＝同じ枠を作り直してGPUへ送り直す
// 動作が止まらない）、rebuildMs も 50〜209ms あった。ただし**何が新しい鍵を生み続けて
// いるのか**は既存のログからは分からない。推測で丸め処理を入れる前に、内訳を残す:
//   texNewColor … 大きさ・角丸・線幅は同じで**色だけ**違う鍵（明滅アニメが原因ならこれが伸びる）
//   texNewGeom  … 大きさそのものが違う鍵（レイアウトの微揺れが原因ならこちらが伸びる）
// どちらが伸びるかで、丸めるべき対象（色か寸法か）が推測なしに決まる。
let shapeTextureNewColorOnly = 0;
let shapeTextureNewGeom = 0;
// 鍵のうち「寸法の部分」だけを集めた集合（同じ寸法が既にあるか＝色だけの差か、を判定する）。
const shapeGeomPrefixes = new Map(); // prefix -> その寸法を使っている鍵の数
function shapeKeyGeomPrefix(key) {
  const i = key.indexOf("|", key.indexOf("|", key.indexOf("|") + 1) + 1); // w x h | r | bw まで
  return i < 0 ? key : key.slice(0, i);
}
// 【2026-09-08・続き481】#330（iPhoneのカクつき）の原因。実機ログで確定した——
// 1回の対戦で「色だけ違う鍵」が 67→416 と増え続ける一方、「寸法が違う鍵」は 4 のまま
// 動かなかった（diag-board3d の texNewColor / texNewGeom）。手番の明滅・グロー・ハイライトは
// 色や透明度が連続的に変わるので、その値をそのまま鍵にすると**毎フレーム新しい鍵**になり、
// 上限80枚の棚から追い出しては作り直す（texEvicted が 340 まで増えていた）。その作り直しが
// rebuildMs 40〜138ms、frameMs 最大 571ms という数字の正体。
// 対策: 鍵にする前に色を粗い刻みへ丸める。8/255 と 1/16 の刻みなら、白地に薄く重なる光の
// 見え方は変わらないのに、鍵の種類が桁違いに減って棚に収まるようになる。
// 丸めた色は**描画にもそのまま使う**（鍵と絵がずれると「同じ鍵なのに違う色」になるため）。
const COLOR_STEP = 8; // 0-255 を8刻みに
const ALPHA_STEP = 16; // 透明度を1/16刻みに
const quantizedColorCache = new Map();
function quantizeColor(css) {
  if (typeof css !== "string" || css === "") return css;
  const cached = quantizedColorCache.get(css);
  if (cached !== undefined) return cached;
  let out = css;
  const open = css.indexOf("(");
  const close = css.lastIndexOf(")");
  if (open > 0 && close > open && (css.startsWith("rgb(") || css.startsWith("rgba("))) {
    const parts = css.slice(open + 1, close).split(",").map((v) => v.trim());
    if (parts.length >= 3) {
      const ch = parts.slice(0, 3).map((v) => {
        const n = Math.max(0, Math.min(255, Math.round(parseFloat(v) || 0)));
        return Math.min(255, Math.round(n / COLOR_STEP) * COLOR_STEP);
      });
      if (parts.length >= 4) {
        const a = Math.max(0, Math.min(1, parseFloat(parts[3]) || 0));
        out = "rgba(" + ch.join(",") + "," + Math.round(a * ALPHA_STEP) / ALPHA_STEP + ")";
      } else {
        out = "rgb(" + ch.join(",") + ")";
      }
    }
  }
  if (quantizedColorCache.size > 4000) quantizedColorCache.clear();
  quantizedColorCache.set(css, out);
  return out;
}

// 【#275】上限。テクスチャは1辺最大256pxなので、この枚数でも数MB程度に収まる。
// 【#339・2026-09-08】この 80 という固定値そのものが「重い」の原因だった。実機ログでは
// **画面に出ている形の数（shapes）が 125〜137** で、上限 80 を常に超えている。下の
// pruneShapeTextures は「今どの板も使っているものは捨てない」ので描画は壊れないが、
// **使っていないものは毎回すべて捨てられる**＝棚に余白が1枚も残らない。手番の明滅のように
// 色が行ったり来たりする形は、戻ってきた時に必ず作り直しになる（texEvicted が 12→174 と
// 延々増え続けていたのがこれ）。続き481の色の丸めは「鍵の種類」を減らしたが、
// **同時に必要な数が上限を超えている**限り効果が出ない。
// 対策: 上限を固定値ではなく「いま画面に出ている数＋余白」にする。余白がある限り、
// 明滅で戻ってきた色は作り直さずに済む。絶対上限は端末のメモリのために残す
// （iPhone は画像だけで既に 51MB・ピーク 68MB。青天井にはしない）。
const SHAPE_TEXTURE_SPARE = 64; // 画面の形の数に上乗せする余白（明滅の色の行き来を吸収する分）
const SHAPE_TEXTURE_HARD_MAX = 256; // 端末のメモリのための絶対上限
// 🔴【続き724】ユーザー指摘「**なないろなのに金はなんかおかしいかも！**」。
//   ★すべての色（なないろの欠片）の枠だけは1色で表せないので、**七色のグラデーション**で描く。
//   ⓘ CSS の `border-image` では WebGL 側が読み取れず、DOM の層に取り残される（#669 の再発）。
//     ⇒ **枠を描いているのはここ（canvas）**なので、ここで線の色をグラデーションにすればよい。
//     画像ファイルは1枚も足さない（#607 の実測どおり、画像は幅×高さ×4バイトでメモリを食う）。
const RING_RAINBOW = ["#c70025", "#ee781f", "#fabe00", "#22ac38", "#1bb8ce", "#f19ec2", "#915da3"];

function shapeTexture(key, spec) {
  let tex = shapeTextures.get(key);
  // 【#275】使ったものは列の最後尾へ入れ直す（LRU）。ユーザー報告「盤面のカードの一部と
  // ロックエリアバーの一部が不規則にチカチカする」。以前は**入れた順**に古いものから捨てて
  // いたため、点滅アニメ（マスの点滅・使えるカードの明滅）で毎フレーム新しい見た目が増えると、
  // 毎フレーム使われている49マス・28スロットの分まで巻き添えで捨てられ、次のフレームで作り直し
  // →GPUへ転送し直し、を延々と繰り返していた（実測 texEvicted が180まで増え続けていた）。
  // 使い続けているものは捨てられないようにする。
  if (tex) {
    shapeTextures.delete(key);
    shapeTextures.set(key, tex);
    return tex;
  }
  const scale = 2; // 縁がギザギザにならない程度の解像度で十分（1辺は最大256pxに抑える）
  const pad = spec.pad || 0;
  const fullW = spec.w + pad * 2;
  const fullH = spec.h + pad * 2;
  const cw = Math.max(4, Math.min(256, Math.round(fullW * scale)));
  const ch = Math.max(4, Math.min(256, Math.round(fullH * scale)));
  const sx = cw / fullW;
  const sy = ch / fullH;
  const padX = pad * sx;
  const padY = pad * sy;
  // 新しく作る鍵の内訳を数える（#330。実際にキャンバスを作る＝GPUへ送る直前）。
  const geomPrefix = shapeKeyGeomPrefix(key);
  if (shapeGeomPrefixes.has(geomPrefix)) shapeTextureNewColorOnly++;
  else shapeTextureNewGeom++;
  shapeGeomPrefixes.set(geomPrefix, (shapeGeomPrefixes.get(geomPrefix) || 0) + 1);
  const cv = document.createElement("canvas");
  cv.width = cw;
  cv.height = ch;
  const g = cv.getContext("2d");
  const r = Math.max(0, spec.r) * Math.min(sx, sy);
  const bw = spec.bw * Math.min(sx, sy);
  const path = (inset) => {
    const x = padX + inset, y = padY + inset, w = cw - padX * 2 - inset * 2, h = ch - padY * 2 - inset * 2;
    const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
    g.beginPath();
    g.moveTo(x + rr, y);
    g.lineTo(x + w - rr, y);
    g.quadraticCurveTo(x + w, y, x + w, y + rr);
    g.lineTo(x + w, y + h - rr);
    g.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    g.lineTo(x + rr, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - rr);
    g.lineTo(x, y + rr);
    g.quadraticCurveTo(x, y, x + rr, y);
    g.closePath();
  };
  // グロー（外側のぼかし）。枠と同じ形をぼかして描くだけ。
  if (spec.glow) {
    g.save();
    g.shadowColor = spec.glow.color;
    g.shadowBlur = spec.glow.blur * Math.min(sx, sy) * 2; // canvasのぼかしはCSSのおよそ半分の広がり
    g.shadowOffsetX = spec.glow.dx * sx;
    g.shadowOffsetY = spec.glow.dy * sy;
    path(-spec.glow.spread * Math.min(sx, sy));
    g.strokeStyle = spec.glow.color;
    g.lineWidth = Math.max(1, bw);
    g.stroke();
    g.restore();
  }
  // 【続き1130】縦のグラデーション（ハイライトの壁）。CSS の「上へ」はキャンバスでは下から上。
  //   ⚠ テクスチャは flipY:false で貼る（CSSと同じYが下向き）ので、ここも CSS と同じ向きで描く。
  if (spec.grad && spec.grad.stops.length >= 2) {
    path(0);
    const y0 = spec.grad.toTop ? ch - padY : padY;
    const y1 = spec.grad.toTop ? padY : ch - padY;
    const lg = g.createLinearGradient(0, y0, 0, y1);
    for (const [c, p] of spec.grad.stops) lg.addColorStop(p, c);
    g.fillStyle = lg;
    g.fill();
  }
  if (spec.bg && spec.bg !== "transparent") {
    path(0);
    g.fillStyle = spec.bg;
    g.fill();
  }
  if (bw > 0.2 && spec.bc && spec.bc !== "transparent") {
    path(bw / 2);
    g.lineWidth = bw;
    if (spec.rainbow) {
      // 斜めの七色。板の四隅を結ぶ向きにすると、どの辺にも全部の色が少しずつ乗る。
      const grad = g.createLinearGradient(0, 0, cw, ch);
      RING_RAINBOW.forEach((c, i) => grad.addColorStop(i / (RING_RAINBOW.length - 1), c));
      g.strokeStyle = grad;
    } else {
      g.strokeStyle = spec.bc;
    }
    g.stroke();
  }
  // 【続き1130】outline は箱の**外側**に描かれるので、最後に、はみ出した所へ描く。
  if (spec.ol) {
    const sc = Math.min(sx, sy);
    const ow = spec.ol.w * sc;
    // CSS の outline は「箱の縁から offset だけ外、そこから width ぶん外へ」。
    const inset = -(spec.ol.off * sc + ow / 2);
    path(inset);
    g.lineWidth = Math.max(1, ow);
    g.strokeStyle = spec.ol.color;
    g.stroke();
  }
  tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false; // 画像テクスチャと同じ理由（CSSはYが下向き。#238）
  shapeTextures.set(key, tex);
  return tex;
}

// 【#275・重要】いま板が使っているテクスチャは絶対に捨てない。以前は shapeTexture() の中で
// 「入れた順に古いものから」捨てていたが、**まだ板が参照しているテクスチャを dispose して**
// いた。見た目が変わらない板は shapeTexture() を呼び直さない（key が同じなら素通り）ので、
// 捨てられたことに気づけず、GPU上の中身が無いテクスチャを貼ったまま描き続ける——これが
// 「盤面のカードの一部・ロックエリアバーの一部が不規則にチカチカする」の正体と考えられる。
// 片付けは作り直しの最後にまとめて行い、**今どの板も使っていないもの**だけを捨てる。
function pruneShapeTextures() {
  const inUse = new Set();
  for (const mesh of shapeMeshByElement.values()) {
    if (mesh.userData.shapeKey) inUse.add(mesh.userData.shapeKey);
  }
  // #339: 「いま出ている数＋余白」を棚の大きさにする（上の定数のコメント参照）。
  const budget = Math.min(SHAPE_TEXTURE_HARD_MAX, inUse.size + SHAPE_TEXTURE_SPARE);
  if (shapeTextures.size <= budget) return;
  for (const key of [...shapeTextures.keys()]) {
    if (shapeTextures.size <= budget) break;
    if (inUse.has(key)) continue;
    shapeTextures.get(key)?.dispose();
    shapeTextures.delete(key);
    shapeTextureEvictions++;
    // 捨てた鍵のぶん、寸法の集合からも1つ減らす（残り0なら消す）。
    const gp = shapeKeyGeomPrefix(key);
    const left = (shapeGeomPrefixes.get(gp) || 1) - 1;
    if (left <= 0) shapeGeomPrefixes.delete(gp);
    else shapeGeomPrefixes.set(gp, left);
  }
}

// 🔴【続き752】使っていない絵のテクスチャだけを片付ける。
// ⚠ **いま板が貼っているものは絶対に捨てない**（#275 の実害そのもの。捨てると板は
//   貼り直さない——ensureMesh は url が同じなら素通りするので——GPU上の中身が無い
//   テクスチャを貼ったまま描き続け、「不規則にチカチカする」になる）。
//   見るのは**同一性**（texture オブジェクト）で、url の文字列ではない——同じ絵を
//   別の上限で持つことがあるため（鍵に "|256" が付く）。
// ⚠ 捨てるのは**前（いちばん長く使っていない方）から**。getTexture が当たった時に
//   後ろへ回しているので、Map の並びがそのまま LRU になる。
// ⚠ 捨てても絵が消えるわけではない——次に要る時に読み直すだけ（余白があるので
//   めくり戻しでは読み直しにならない）。
function pruneImageTextures() {
  const 使用中 = new Set();
  for (const m of allMeshes()) if (m?.material?.map) 使用中.add(m.material.map);
  const 量 = (t) => {
    const im = t?.image;
    const w = im?.width || im?.naturalWidth || 0;
    const h = im?.height || im?.naturalHeight || 0;
    return (w * h * 4) / 1048576;
  };
  let 使用中MB = 0;
  let 合計MB = 0;
  for (const t of textureCache.values()) {
    const m = 量(t);
    合計MB += m;
    if (使用中.has(t)) 使用中MB += m;
  }
  // 【続き821】スマホは絞る（上の注）。**毎回見る**——端末の判定は後から付くことがある。
  const 絞る = スマホか();
  const 上限 = 絞る ? IMAGE_TEX_HARD_MAX_MB_PHONE : IMAGE_TEX_HARD_MAX_MB_PC;
  const 余白 = 絞る ? IMAGE_TEX_SPARE_MB_PHONE : IMAGE_TEX_SPARE_MB_PC;
  const budget = Math.min(上限, 使用中MB + 余白);
  if (合計MB <= budget) return;
  for (const [key, t] of [...textureCache]) {
    if (合計MB <= budget) break;
    if (使用中.has(t)) continue; // 🔴【#275】いま貼っているものは捨てない
    合計MB -= 量(t);
    try { t.dispose(); } catch (err) { /* 捨て損ねても描画は続ける */ }
    textureCache.delete(key);
    imageTextureEvictions++;
  }
}

// --- 色の読み取り --------------------------------------------------------------------
// CSSの色は rgb()/rgba() とは限らない。**アニメーションやトランジションの最中、Chromeは
// computed値を oklab(...) で返す**ことがある（実測で判明。マスの背景色が
// "oklab(0.83 0.013 0.17 / 0.11)" になっていた）。文字列を自前で解釈すると取りこぼすので、
// 1x1のcanvasに実際に塗って読み返す＝**ブラウザ自身に解釈させる**。どんな書き方の色でも
// 正しく rgba に直せる。同じ文字列は何度も出るのでキャッシュする。
let colorCanvasCtx = null;
const colorCache = new Map();
function parseCssColor(c) {
  if (!c || c === "transparent" || c === "none") return null;
  const hit = colorCache.get(c);
  if (hit !== undefined) return hit;
  let out = null;
  try {
    if (!colorCanvasCtx) {
      const cv = document.createElement("canvas");
      cv.width = 1;
      cv.height = 1;
      colorCanvasCtx = cv.getContext("2d", { willReadFrequently: true });
    }
    const g = colorCanvasCtx;
    g.clearRect(0, 0, 1, 1);
    g.fillStyle = "#000";
    g.fillStyle = c;
    g.fillRect(0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    // getImageData は「黒の上に重ねた結果」ではなく素の値（アルファ付き）を返す。
    out = { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
  } catch (err) {
    out = null;
  }
  colorCache.set(c, out);
  if (colorCache.size > 512) colorCache.delete(colorCache.keys().next().value);
  return out;
}

// 色を少しだけ丸めた文字列にする。CSSのトランジション中は色が連続的に変わるので、そのまま
// テクスチャの見分けに使うと**1フレームごとに新しいテクスチャが増える**（＝メモリを
// 食い潰す。iOSのために減らしているのに本末転倒）。見た目に分からない程度に段階を
// 粗くして、使い回しが効くようにする。
function quantColor(c) {
  const v = parseCssColor(c);
  if (!v) return null;
  // 【#275】段階をさらに粗くした（8→16）。マスの点滅（move-highlight-blink）は背景色を
  // color-mix で連続的に変えるので、細かく見分けると1フレームごとに新しい見た目が増える。
  const q = (n) => Math.round(n / 16) * 16;
  const a = Math.round(v.a * 10) / 10;
  return `rgba(${q(v.r)}, ${q(v.g)}, ${q(v.b)}, ${a})`;
}

// 透明かどうか。
function isVisibleColor(c) {
  const v = parseCssColor(c);
  return !!v && v.a > 0.01;
}

// computed の box-shadow から、外側へ広がるグロー1つ分を取り出す（inset・複数指定は扱わない）。
// 例: "rgb(199, 0, 37) 0px 0px 2.4px 0.8px"
// 🔴【続き1130】**縦1方向の linear-gradient だけ**を読む（ハイライトの壁＝so7-move-glow-flame）。
//   ⚠ 斜め・円・繰り返しは読まない（読めない物を半端に描くと、元の見た目と食い違う）。
//   ⚠ 色は粗い刻みへ丸める（#330 と同じ理由。炎のゆらぎで毎コマ新しい鍵ができるのを防ぐ）。
function parseVerticalGradient(v) {
  if (!v || v === "none" || !v.startsWith("linear-gradient(")) return null;
  const inner = v.slice("linear-gradient(".length, v.lastIndexOf(")"));
  // 🔴【実測】**ブラウザは既定の向き（to bottom）を省いて返す。**
  //   北・西・東の壁（to top）は板ができたのに、**南の壁だけ 3枚とも板ができなかった**のがこれ。
  //   ⇒ 向きが書かれていなければ「下へ」。斜め・角度・その他の向きは今までどおり読まない。
  const m = inner.match(/^to (top|bottom)\s*,\s*([\s\S]+)$/);
  let toTop, rest;
  if (m) { toTop = m[1] === "top"; rest = m[2]; }
  else if (/^(to\s|-?[\d.]+(deg|rad|grad|turn))/.test(inner)) return null; // 横・斜めは読まない
  else { toTop = false; rest = inner; }
  // 「rgba(...) 12%」の並び。カッコの中のカンマで切らないよう、深さを見ながら切る。
  const parts = [];
  let depth = 0, cur = "";
  for (const ch of rest) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) { parts.push(cur); cur = ""; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  const stops = [];
  for (let i = 0; i < parts.length; i++) {
    const t = parts[i].trim();
    const pm = t.match(/\s([\d.]+)%$/);
    const color = pm ? t.slice(0, t.length - pm[0].length).trim() : t;
    if (!color) return null;
    const pos = pm ? parseFloat(pm[1]) / 100 : (parts.length === 1 ? 0 : i / (parts.length - 1));
    stops.push([quantColor(color), Math.max(0, Math.min(1, pos))]);
  }
  if (stops.length < 2) return null;
  return { toTop, stops };
}

function parseBoxShadow(v) {
  if (!v || v === "none" || v.includes("inset")) return null;
  // 色の部分（先頭）と、そのあとの px 値だけを取り出す。色の書き方は問わない。
  const px = v.match(/(-?[\d.]+)px/g);
  if (!px || px.length < 2) return null;
  const color = v.slice(0, v.indexOf(px[0])).trim();
  if (!isVisibleColor(color)) return null;
  const n = px.map((x) => parseFloat(x));
  const blur = n[2] || 0;
  const spread = n[3] || 0;
  if (blur <= 0 && spread <= 0) return null;
  // 【#275】ぼかし・広がりも段階を粗くする（光が脈打つアニメで毎フレーム別物になるのを防ぐ）。
  const q2 = (x) => Math.round(x / 2) * 2;
  return { color: quantColor(color), dx: Math.round(n[0]), dy: Math.round(n[1]), blur: q2(blur), spread: q2(spread) };
}

// 直前に読んだ結果と、その時刻。マス・スロットの枠線や背景色は滅多に変わらないので、
// 毎回の作り直しで読み直すのはもったいない（読むには剥がすルールの一時無効化＝スタイルの
// 全再計算が2回かかる）。一定間隔でだけ読み直し、間は前回の結果を使い回す。
let lastShapeSpecs = new Map();
let lastShapeReadAt = 0;
const SHAPE_READ_INTERVAL_MS = 400;

// 前回読んだ時に見た要素（塗りが無くて板を作らなかったものも含む）。DOMが作り直された
// ことを見分けるために持つ——【#253】render() は盤面のDOMを毎回作り直すので、その直後は
// キャッシュの要素が**全部いなくなる**。以前はそれを消すだけで次の読み直し（最大400ms後）まで
// 待っていたため、その間だけマスとロックの色枠が丸ごと0枚になっていた
// （ユーザー報告「たまに処理中にロックエリアのカラー枠が全部消えたりついたりします」。
//  実際にログへ quads:59 / shapes:0 のように残っていた）。
let lastShapeSeen = new Set();

// 剥がすルールを一瞬だけ無効化して、CSSが本来意図している値を読む。
function readShapeSpecs(table, force) {
  const now = performance.now();
  const els = table.querySelectorAll(shapeSelector());
  // 前回見ていない要素が1つでもあれば、DOMが作り直された＝キャッシュはもう使えない。
  // 間隔を待たずに読み直す（待つと上記のとおり枠が消える）。
  let replaced = false;
  for (const el of els) {
    if (!lastShapeSeen.has(el)) { replaced = true; break; }
  }
  if (!force && !replaced && now - lastShapeReadAt < SHAPE_READ_INTERVAL_MS) {
    // 前回の結果のうち、まだ画面にある要素の分だけを使う。
    for (const el of [...lastShapeSpecs.keys()]) {
      if (!el.isConnected) lastShapeSpecs.delete(el);
    }
    return lastShapeSpecs;
  }
  lastShapeReadAt = now;
  lastShapeSeen = new Set(els);
  return (lastShapeSpecs = readShapeSpecsNow(table));
}

function readShapeSpecsNow(table) {
  const sheet = ensureStripSheet();
  const specs = new Map();
  const 床も描くか = isPet3dEnabledSetting();
  const wasDisabled = sheet ? sheet.disabled : true;
  if (sheet) sheet.disabled = true;
  try {
    for (const el of table.querySelectorAll(shapeSelector())) {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w <= 0 || h <= 0) continue;
      const cs = getComputedStyle(el);
      const bg = isVisibleColor(cs.backgroundColor) ? quantColor(cs.backgroundColor) : null;
      const bc = isVisibleColor(cs.borderTopColor) ? quantColor(cs.borderTopColor) : null;
      const bw = parseFloat(cs.borderTopWidth) || 0;
      // 【続き724】★すべての色の札だけ、枠を七色のグラデーションで描く目印。
      //   CSS 側は `--so7-ring-rainbow: 1` を立てるだけ（border-image は使わない＝読めないので）。
      const rainbow = cs.getPropertyValue("--so7-ring-rainbow").trim() === "1";
      // 外側へ広がるグロー（inset は箱の内側なので対象外＝DOMのまま）。
      const glow = parseBoxShadow(cs.boxShadow);
      // 【続き1130】縦のグラデーション（ハイライトの壁）。他の形は読まない＝読めない物は
      //   今までどおり DOM のまま（板にしてから「塗れませんでした」になるのが一番まずい）。
      const grad = parseVerticalGradient(cs.backgroundImage);
      // 🔴【続き1130】**outline（候補のマスの緑の枠）も読む。**
      //   今までは「箱の外に描かれるので板に隠されない」という理由で DOM のままだったが、
      //   立体ペットが床に立つと**その枠がペットを貫通して見える**（ユーザー報告の絵）。
      //   ⚠ 立体ペットが居る時だけ読む（居ない時は今までどおり DOM＝見た目も負荷も変えない）。
      const ol = 床も描くか
        ? (() => {
            const ow = parseFloat(cs.outlineWidth) || 0;
            if (ow <= 0 || cs.outlineStyle === "none" || !isVisibleColor(cs.outlineColor)) return null;
            return { color: quantColor(cs.outlineColor), w: ow, off: parseFloat(cs.outlineOffset) || 0 };
          })()
        : null;
      if (!bg && (!bc || bw <= 0) && !glow && !grad && !ol) continue; // 何も塗らない箱は板を作らない
      specs.set(el, {
        w, h, bg, bc, bw, rainbow, grad, ol,
        // 【続き1164】角丸は % でも来る（--card-corner）。幅に対する割合を px に直す
        r: (parseFloat(cs.borderTopLeftRadius) || 0) * (cs.borderTopLeftRadius.endsWith("%") ? w / 100 : 1),
        glow,
        pad: Math.max(
          glow ? Math.ceil(glow.blur + glow.spread + 2) : 0,
          ol ? Math.ceil(ol.off + ol.w + 2) : 0
        ),
      });
    }
  } finally {
    if (sheet) sheet.disabled = wasDisabled === true ? true : false;
  }
  return specs;
}

function getScene() {
  return document.querySelector(".scene");
}
function getTable() {
  return document.getElementById("game-table");
}

// --- 変形の積み上げ ------------------------------------------------------------------
// el の「root から見た」変形行列を求める。ブラウザがやっているのと同じ順序で
//   （祖先の) translate(offsetLeft, offsetTop) → 自分の transform（transform-origin 込み）
// を積む。offsetLeft/offsetTop は transform の影響を受けない“レイアウト上の位置”なので、
// CSS 側の計算（grid・margin・padding）を一切写さずに済む。
function matrixFromComputedTransform(el) {
  const cs = getComputedStyle(el);
  const tr = cs.transform;
  const m = new THREE.Matrix4();
  if (!tr || tr === "none") return m;
  const nums = tr.match(/matrix3?d?\(([^)]+)\)/);
  if (!nums) return m;
  const v = nums[1].split(",").map((s) => parseFloat(s));
  if (tr.startsWith("matrix3d")) {
    // CSSのmatrix3dは列優先の16個。three.jsのset()は行優先なので入れ替える。
    m.set(v[0], v[4], v[8], v[12], v[1], v[5], v[9], v[13], v[2], v[6], v[10], v[14], v[3], v[7], v[11], v[15]);
  } else {
    // 2Dのmatrix(a,b,c,d,e,f)
    m.set(v[0], v[2], 0, v[4], v[1], v[3], 0, v[5], 0, 0, 1, 0, 0, 0, 0, 1);
  }
  // transform-origin の分だけ前後に平行移動する（CSSと同じ扱い）。
  const origin = (cs.transformOrigin || "0px 0px").split(" ").map((s) => parseFloat(s) || 0);
  const ox = origin[0] ?? 0;
  const oy = origin[1] ?? 0;
  const oz = origin[2] ?? 0;
  const pre = new THREE.Matrix4().makeTranslation(ox, oy, oz);
  const post = new THREE.Matrix4().makeTranslation(-ox, -oy, -oz);
  return pre.multiply(m).multiply(post);
}

// el の左上を原点とする座標系へ移す行列（root からの相対）。CSS座標系（Yは下向き）のまま返す。
function localMatrixTo(el, root) {
  const chain = [];
  let node = el;
  while (node && node !== root) {
    chain.push(node);
    node = node.offsetParent;
    if (!node) break;
  }
  const m = new THREE.Matrix4();
  for (let i = chain.length - 1; i >= 0; i--) {
    const n = chain[i];
    m.multiply(new THREE.Matrix4().makeTranslation(n.offsetLeft, n.offsetTop, 0));
    m.multiply(matrixFromComputedTransform(n));
  }
  return m;
}

// --- テクスチャ ----------------------------------------------------------------------
function backgroundImageUrl(el) {
  // 【重要】computed style は読まない。3D描画がONの間は CSS 側（body.board-3d-on）が
  // background-image を none に上書きしているため、computed からは常に none が返る
  // （最初これで「板が0枚」になった）。盤面の絵はすべて main.js が**インラインstyleで**
  // 設定しているので、そちらを直接読む。
  const bg = el.style.backgroundImage;
  if (!bg || bg === "none") return null;
  const m = bg.match(/url\((['"]?)(.*?)\1\)/);
  return m ? m[2] : null;
}

// 🔴【#607・2026-11-12】**盤面のカードのテクスチャを小さくする。**
//   墜落の控え（#607）で内訳が割れた: 合計 121MB のうち **WebGLのテクスチャが62MB（119枚）**
//   で、画像36MB・canvas24MB より大きい——**いちばん重い所だった**。
//   🔴 実測（iPhone 932x430・dpr3・4人戦）: 盤面のカードは画面上 **26x18 CSS px＝77画素**
//     しか無いのに、テクスチャは **433x433** を積んでいた（必要の31倍の画素数）。
//   ⇒ 読み込んだ絵を **256px へ縮めてから**GPUへ渡す。カード1枚 0.75MB → 0.26MB（65%減）。
//   ⚠ **256 の根拠**: いちばん寄る時（カードを開く 1.8倍・最後の1色 1.85倍）でも
//     26 × 1.85 ≒ 48 CSS px。PCの大きい画面（ステージ倍率1.6・dpr2）でも 48×1.6×2 ≒ 154画素。
//     256 はその1.6倍の余裕がある。
//   ⚠ **縮めるのはカード・駒の絵だけ**。プレイマットと背景は画面いっぱいに出る
//     （実測で1238画素要る）ので触らない。ロックの帯も663画素要るので触らない。
//   ⚠ **元の絵（assets）は1枚も触っていない。** 長押しの拡大・右上に出るカードは
//     DOMが原寸で出すので、今までどおりくっきり出る。
// 🔴【続き821】スマホはもう一段小さく。上のコメントのとおり**実測で要るのは約160画素**なので、
//   192 でも 1.2倍の余裕がある。面積は (192/256)^2 = 56%＝テクスチャの山がほぼ半分になる。
//   ⚠ PC は 256 のまま（落ちていないので画質を下げる理由が無い）。
const CARD_TEX_MAX_PX_PC = 256;
const CARD_TEX_MAX_PX_PHONE = 192;
// 🔴🔴【#920・続き940】**プレイマット・背景・ロックの帯も、スマホでは絞る。**
//   それまで「画面いっぱいに出るので触らない」としていたが、**触らない理由が無くなった**:
//   ・assets/playmats/black.webp と blue.webp は **2048x2048 ＝ テクスチャ 16MB**（1枚で）。
//     背景は 1672x941 ＝ 6MB。合わせて **22MB**。
//   ・この2枚は**常にどれかの板が貼っている**ので、pruneImageTextures は絶対に捨てない
//     （#275 の決まり。捨てるとチカチカする）⇒ **スマホの上限 18MB には構造的に届かない。**
//   ・報告 #920 の prevGlTexMB は **29MB** で、ほぼこの2枚だった。
//     続き821・826 で絞った分（3MB＋6.9MB）より、ここ1か所の方がずっと大きい。
// 🔴 **1440 の根拠は実測**（scratchpad/_p920d.mjs）。スマホ横 932x430・dpr 3 で
//   プレイマットが要るのは **1238 デバイス画素**（CSS 413px × dpr 3）。背景は同じ箱に
//   contain で収まるので、長辺の要求はこれ以下。1440 は実測の **1.16倍**の余裕がある。
//   ⚠ これ以上下げないこと（1280 だと余裕が 3% しか無く、もう少し大きいスマホで足りない）。
//   ⇒ black/blue プレイマット 16MB → **7.9MB**、背景 6MB → **4.45MB**（合わせて 9.6MB 減）。
//     white プレイマット（1080角）は 1440 より小さいので**今までどおり原寸**。
// ⚠ **PC は1ミリも変えない**（墜落は全部 dpr 3 のスマホで、PC では1件も起きていない）。
//   PC の要求は実測 691 画素（1280x800 dpr1）だが、大きな画面・dpr2 では倍要るので触らない。
const BIG_TEX_MAX_PX_PHONE = 1440;
function texCapFor(el) {
  if (!el || !el.classList) return 0;
  if (el.classList.contains("board-card") || el.classList.contains("stack-top") || el.classList.contains("piece-face")) {
    return スマホか() ? CARD_TEX_MAX_PX_PHONE : CARD_TEX_MAX_PX_PC;
  }
  // プレイマット・背景・ロックの帯（画面いっぱいに出るもの）。
  if (
    el.classList.contains("playmat-bg") ||
    el.classList.contains("table-background-bg") ||
    el.classList.contains("lock-area-bar-image")
  ) {
    return スマホか() ? BIG_TEX_MAX_PX_PHONE : 0;
  }
  return 0;
}
// 読み込んだ絵を小さい canvas へ描き直して、そちらをGPUへ渡す。
// ⚠ 元の <img> の参照をここで手放すので、decode 済みの大きい絵も回収される。
// ⚠ 縮められなかった時は原寸のまま描く（絵が出ないより良い）。
function shrinkTextureImage(tex, maxPx) {
  try {
    const im = tex && tex.image;
    const w = im && (im.naturalWidth || im.width);
    const h = im && (im.naturalHeight || im.height);
    if (!w || !h) return;
    const 長辺 = Math.max(w, h);
    if (長辺 <= maxPx) return;
    const k = maxPx / 長辺;
    const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(w * k));
    cv.height = Math.max(1, Math.round(h * k));
    const g = cv.getContext("2d");
    if (!g) return;
    g.imageSmoothingQuality = "high";
    g.drawImage(im, 0, 0, cv.width, cv.height);
    tex.image = cv;
    tex.needsUpdate = true;
  } catch (err) {
    /* 縮められなくても描画は続ける */
  }
}

function getTexture(url, maxPx = 0) {
  // 同じ絵を別の上限で使うことがあり得るので、鍵に上限も入れる。
  const key = maxPx ? url + "|" + maxPx : url;
  let tex = textureCache.get(key);
  // 🔴【続き752】当たったら後ろへ回す（Map の並びをそのまま LRU にする）。
  //   pruneImageTextures は前から捨てるので、これが無いと「ずっと使っている絵」が
  //   いつまでも先頭に居座り、捨てる順番が「作った順」になってしまう。
  if (tex) {
    textureCache.delete(key);
    textureCache.set(key, tex);
  }
  if (!tex) {
    tex = textureLoader.load(url, (t) => {
      if (maxPx) shrinkTextureImage(t, maxPx);
      // 🔴【続き752】**ここでも掃除する。** 絵の読み込みは非同期なので、作り直しの最後で
      //   掃除する時、その回に作ったテクスチャは**まだ中身が無く大きさ0に見える**
      //   ＝棚の判定に入らない（実測で棚を 1.0〜1.5MB 超えたままになった）。
      //   読み終わったここでは大きさが分かっているので、ここで入れ直す。
      //   ⚠ いま貼っているものは pruneImageTextures が必ず守るので、読み終わった直後の
      //     この絵が捨てられることはない（板から外れていたなら、捨てて正しい）。
      pruneImageTextures();
      // 🔴【#750】**置き直しも要る。** containBox は絵の本当の大きさを使うので、
      //   読み終わるまでは「箱いっぱい」で置かれている。描き直すだけでは直らない。
      needsRebuild = true;
      scheduleRender();
    });
    tex.colorSpace = THREE.SRGBColorSpace;
    // 【重要】three.jsの既定(flipY=true)は「Yが上向き」の座標系向け。ここではCSSの座標系
    // （Yが下向き）のまま板を並べているので、そのままだと絵が**上下逆さま**に貼られる
    // （実測: ロックしたカードの文字が上下反転して見えた＝#238。カード裏面はほぼ上下対称の
    // 柄なので気づきにくく、表向きのロックカードで初めて分かった）。
    tex.flipY = false;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = renderer ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 1;
    textureCache.set(key, tex);
  }
  return tex;
}

// --- 見え方（祖先まで見る）------------------------------------------------------------
// CSSでは opacity / visibility は**祖先から継承して効く**。WebGL側はその要素だけを見て
// 描くので、親が消しているものまで描いてしまう。実際 #240 は「セットアップ中、駒の親
// （.piece）が opacity:0 で隠れているのに、子の .piece-face を全部描いてしまい、まだ出て
// いないはずの駒が変な形で見えていた」というもの。root まで遡って実効値を求める。
// CSSの filter から brightness(x) だけを取り出して掛け合わせる。
// 【#265・重要】駒の立方体の陰影は box-shadow ではなく **filter: brightness()** で付けている
// （.piece-wall-back 0.35 / -left 0.55 / -right 0.8 / -front と -top は等倍）。WebGL側でこれを
// 読んでいなかったため、5面すべてが同じ明るさの同じスキン画像で描かれ、立体の陰影が丸ごと
// 失われていた＝「駒が少し透けているように見える」の正体。CSSの filter はDOMには残っている
// が、その要素はもう何も塗らない（背景画像を剥がしてある）ので効き目が無い。
function cssBrightness(filter) {
  if (!filter || filter === "none") return 1;
  let b = 1;
  // 正規表現を使わずに素朴に走査する（このファイルはCRLFで、エスケープの取り違えが起きやすいため）。
  let i = 0;
  for (;;) {
    const start = filter.indexOf("brightness(", i);
    if (start < 0) break;
    const end = filter.indexOf(")", start);
    if (end < 0) break;
    let raw = filter.slice(start + "brightness(".length, end).trim();
    let pct = false;
    if (raw.endsWith("%")) { pct = true; raw = raw.slice(0, -1); }
    const v = parseFloat(raw);
    if (Number.isFinite(v)) b *= pct ? v / 100 : v;
    i = end + 1;
  }
  return b;
}

function effectiveVisual(el, root) {
  let opacity = 1;
  let brightness = 1;
  let node = el;
  while (node && node !== root) {
    const cs = getComputedStyle(node);
    if (cs.display === "none" || cs.visibility === "hidden") return { opacity: 0, brightness: 1, hidden: true };
    const o = parseFloat(cs.opacity);
    if (Number.isFinite(o)) opacity *= o;
    // filter は「その要素とその子孫の描画」に掛かるので、opacity と同じく祖先まで遡って掛ける。
    brightness *= cssBrightness(cs.filter);
    node = node.parentElement;
  }
  return { opacity, brightness, hidden: opacity <= 0.001 };
}

// 【暗転（膜）はWebGL側では描かない・2026-09-05 #263】
// マス選択中の「候補以外を暗くする」膜は .cell::after / .lock-slot::after のDOMが描いている。
// 続き422でキャンバスを盤面DOMの**奥**へ移したので、この膜は WebGL が描いたカード・駒・山の
// 上にもそのまま掛かる（#game-table が z-index:1、キャンバスは 0）。つまりWebGL側で同じ膜の
// 色を板に混ぜると **二重に暗くなる**（0.45 × 0.45 ≒ 0.20）。実際それが「PCだと暗転が濃すぎる。
// スマホだといい感じ」の正体だった——スマホはWebGL描画が起動に失敗していてDOMの膜だけが
// 効いており、そちらが本来の濃さだった。よってここでは何もしない（板は常に素の色で描く）。

// --- 走査してメッシュを作る -----------------------------------------------------------
const QUAD = new THREE.PlaneGeometry(1, 1);

// 【試作 2026-09-29】板の材質。既定は MeshBasicMaterial（光を計算しない＝軽い。#348 の
// 発熱対策）。「盤面に光を当てる」がONの時だけ MeshStandardMaterial にして、光源を置く。
// 板はCSSの matrix3d をそのまま積んだ本物の3D行列で置かれているので（駒の5面が立方体に
// なっている）、光を当てると上面と側面で陰影が分かれる＝∞:EVEN の3D卓と同じ見え方になる。
// roughness を高め・metalness を0にしてあるのは、紙のカードと樹脂の駒が主役だから
// （金属のようにギラつかせない）。
function makeQuadMaterial() {
  const common = { transparent: true, depthWrite: false, side: THREE.DoubleSide };
  return isBoard3dLit()
    ? new THREE.MeshStandardMaterial({ ...common, roughness: 0.72, metalness: 0.0 })
    : new THREE.MeshBasicMaterial(common);
}

// 光源。ONの時だけ scene に足し、OFFに戻したら外す（置きっぱなしにすると、材質が
// MeshBasicMaterial に戻っても計算の対象として残ってしまう）。
let lightRig = null;
let hemiLight = null;
let keyLight = null;
let fillLight = null;
function applyLightRig() {
  if (!scene) return;
  const want = isBoard3dLit();
  // 🔴【#616・2026-11-13】**別の場面（scene）に残っている光源を「在る」と数えない。**
  //   これが「勝利演出から戻ると盤面が真っ黒」の正体だった。renderer を作り直すと
  //   scene は新品になるのに lightRig はモジュールに残るので、ここが
  //   「もう置いてある」と判断して**新しい scene に光源を1つも足さなかった**。
  //   「盤面に光を当てる」がONだと材質は光を要るもの（MeshStandardMaterial）なので、
  //   光源ゼロ＝**全部真っ黒**。実測で scene.children が 2 → 1 に減っていた。
  if (lightRig && lightRig.parent !== scene) {
    lightRig = null;
    hemiLight = keyLight = fillLight = null;
  }
  if (want && !lightRig) {
    lightRig = new THREE.Group();
    // 空と地面の色を分けた柔らかい下地。これだけで真っ黒な影が出るのを防ぐ。
    hemiLight = new THREE.HemisphereLight(0xffffff, 0x8a8078, 1);
    lightRig.add(hemiLight);
    // 主光源。**Zが負**なのが肝——盤面の板はCSSの行列にY軸の反転が含まれるため
    // **表がカメラと逆を向いている**。素直に手前(+Z)から当てると光が板の裏に当たり、
    // 見えている面がずっと影の中になって「陰影が付く前に全体が暗くなる」（実測で判明）。
    keyLight = new THREE.DirectionalLight(0xfff4e2, 1);
    lightRig.add(keyLight);
    // 影になる側が潰れないよう、反対側から弱く1灯。
    fillLight = new THREE.DirectionalLight(0xdfe8ff, 1);
    lightRig.add(fillLight);
    scene.add(lightRig);
    updateLightRig();
  } else if (!want && lightRig) {
    scene.remove(lightRig);
    lightRig = null;
    hemiLight = keyLight = fillLight = null;
  }
}

// 【2026-09-29】管理者モードのつまみから呼ぶ。**材質の作り直しは要らない**ので、
// 強さと向きだけを差し替えて描き直す（材質を捨てて作り直すと重いうえ、つまみを回すたびに
// 盤面が一瞬消える）。
function updateLightRig() {
  if (!lightRig) return;
  const L = getBoard3dLight();
  if (hemiLight) hemiLight.intensity = L.hemi;
  if (keyLight) {
    keyLight.intensity = L.key;
    keyLight.position.set(L.dirX, L.dirY, -0.85);
  }
  if (fillLight) {
    fillLight.intensity = L.fill;
    fillLight.position.set(-L.dirX, -L.dirY * 0.35, -0.6);
  }
}

// 🔴【#750・続き803】CSS の `background-size: contain` を尊重して、絵を貼る矩形を出す。
//   板は既定で「箱いっぱい」に貼るが、contain は**絵の縦横比を保ったまま箱に収める**ので、
//   そのまま貼ると縦横比が狂う（床の絵が縦に伸びて見えていたのがこれ）。
//   ⚠ **cover は扱わない。** あちらは箱からはみ出した分をCSSが切り落とすが、板は
//     切り落とせない（テクスチャは複数の要素で使い回すので repeat/offset も触れない）。
//     いまのまま「箱いっぱい」の方が、はみ出すより事故が小さい。
//   ⚠ 絵がまだ読めていない間は null（＝今までどおり箱いっぱい）。読み終わった時に
//     getTexture が needsRebuild を立てるので、次のコマで正しい形に置き直される。
function containBox(cs, mesh, w, h) {
  if (cs.backgroundSize !== "contain") return null;
  const img = mesh.material.map?.image;
  const nw = img?.naturalWidth || img?.width || 0;
  const nh = img?.naturalHeight || img?.height || 0;
  if (!(nw > 0 && nh > 0)) return null;
  const s = Math.min(w / nw, h / nh);
  const iw = nw * s;
  const ih = nh * s;
  const pos = String(cs.backgroundPosition || "0% 0%").trim().split(/s+/);
  return {
    x: 貼る位置(pos[0], w - iw),
    y: 貼る位置(pos[1] ?? pos[0], h - ih),
    w: iw,
    h: ih,
  };
}
// background-position の片側を、余白（箱 − 絵）に対する実際のずれに直す。
// ⚠ getComputedStyle は多くの場合 "0% 0%" / "50% 50%" / "12px 0px" に正規化するが、
//   語（center/left/…）で返るブラウザもあるので両方を受ける。
function 貼る位置(token, free) {
  const s = String(token || "0%");
  if (s === "center") return free / 2;
  if (s === "left" || s === "top") return 0;
  if (s === "right" || s === "bottom") return free;
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return 0;
  return s.endsWith("%") ? (n / 100) * free : n;
}

function ensureMesh(el, url) {
  let mesh = meshByElement.get(el);
  if (!mesh) {
    const mat = makeQuadMaterial();
    prepareFinish(mat);
    mesh = new THREE.Mesh(QUAD, mat);
    meshByElement.set(el, mesh);
    rootGroup.add(mesh);
  }
  if (mesh.material.map?.__url !== url) {
    const tex = getTexture(url, texCapFor(el));
    tex.__url = url;
    mesh.material.map = tex;
    mesh.material.needsUpdate = true;
  }
  applyFinish(mesh, el, url);
  return mesh;
}

function ensureShapeMesh(el, spec) {
  // 続き481: 色を丸めてから鍵にする（明滅で毎フレーム新しい鍵ができるのを防ぐ。上の quantizeColor 参照）。
  const bc = quantizeColor(spec.bc);
  const bg = quantizeColor(spec.bg);
  const glowColor = spec.glow ? quantizeColor(spec.glow.color) : null;
  const paintSpec = spec.glow
    ? { ...spec, bc, bg, glow: { ...spec.glow, color: glowColor } }
    : { ...spec, bc, bg };
  const key =
    spec.w + "x" + spec.h + "|" + spec.r + "|" + spec.bw + "|" + (spec.rainbow ? "rainbow" : bc) + "|" + bg +
    "|" + (spec.glow ? glowColor + spec.glow.blur + "/" + spec.glow.spread : "") +
    "|" + (spec.grad ? (spec.grad.toTop ? "t" : "b") + spec.grad.stops.map((x) => x[0] + "@" + x[1].toFixed(2)).join(",") : "") +
    "|" + (spec.ol ? spec.ol.color + spec.ol.w + "/" + spec.ol.off : "");
  let mesh = shapeMeshByElement.get(el);
  if (!mesh) {
    const mat = makeQuadMaterial();
    mesh = new THREE.Mesh(QUAD, mat);
    shapeMeshByElement.set(el, mesh);
    rootGroup.add(mesh);
  }
  if (mesh.userData.shapeKey !== key) {
    mesh.userData.shapeKey = key;
    mesh.material.map = shapeTexture(key, paintSpec); // 続き481: 鍵と同じ丸めた色で描く
    mesh.material.needsUpdate = true;
  }
  return mesh;
}

// 【続き677】1つの要素ぶんの板を置く。
// 🔴 **rebuild() から全要素ぶん呼ぶのと、「動いている駒を毎コマ追いかける」時に
//    その駒の分だけ呼ぶのと、同じ関数を通す**（2か所に同じ置き方を書くと必ず食い違う）。
// orderRef が null の時は重なり順（domIndex）を今のまま据え置く＝並べ替えの基準が
// 動かないので、追いかけている間に前後関係が入れ替わらない。
// 戻り値: { painted, shaped }（rebuild() が「見かけた要素」を数えるのに使う）
function paintOne(el, table, shapeSpecs, orderRef) {
  const out = { painted: false, shaped: false };
  {
    const shape = shapeSpecs.get(el);
    const url = backgroundImageUrl(el);
    if (!url && !shape) return out;
    // 【#381】`board3d-skip` が付いている間は板を作らない（既にある板は下の後片付けで
    // 取り下げられる）。CSSのtransitionで動かしたい要素を、一時的にDOM描画へ戻すための
    // 目印。全体の作り直しは実機で56〜280ms掛かるので、動いている間ずっと追いかけるのは
    // 無理がある（#381: 接触のタックル中は毎秒3回しか描けていなかった）。
    // 【続き677】いまはその代わりに「動いている駒だけを毎コマ置き直す」道があるので、
    // 駒についてはDOMへ渡さなくなった（main.js の handLungeToDom 参照）。この目印は
    // 他の用途のために残してある。
    if (el.classList.contains("board3d-skip")) return out;
    // 【続き677】宝石の駒の面は板にしない（1つの立体として別に描く）。
    if (isJewelFace(el) || isSolidFace(el)) return out;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return out;
    const vis = effectiveVisual(el, table);
    if (vis.hidden) return out;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (w <= 0 || h <= 0) return out;
    const base = localMatrixTo(el, table);
    // 1つの要素が「絵の板」と「形の板（枠線・背景色・グロー）」の両方を持つことがある
    // （盤面のカード＝絵はWebGL・枠線もWebGL）。CSSと同じく、枠線は絵の上に描く。
    // box（省略可）＝箱の中で絵を貼る矩形。**絵の板にだけ**渡す（#750）。
    // 枠線・背景色の板（shape）は箱そのものなので、今までどおり渡さない。
    const place = (mesh, pad, box) => {
      const bx = box ? box.x : 0;
      const by = box ? box.y : 0;
      const bw = box ? box.w : w;
      const bh = box ? box.h : h;
      const m = base.clone();
      // 板は「左上原点・幅bw高さbh」。PlaneGeometryは中心原点なので中心へずらす。
      // グロー（外へ広がるぼかし）がある時はその分だけ一回り大きくする（中心は同じ）。
      m.multiply(new THREE.Matrix4().makeTranslation(bx + bw / 2, by + bh / 2, 0));
      m.multiply(new THREE.Matrix4().makeScale(bw + pad * 2, bh + pad * 2, 1));
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(m);
      mesh.material.opacity = vis.opacity;
      // 暗転はDOMの膜（.cell::after）がキャンバスの手前から掛けてくれるので、ここでは混ぜない
      // （上の説明参照。混ぜると二重に暗くなる）。板の色に入れるのは、CSSが filter:brightness で
      // 付けている**面ごとの陰影**だけ（駒の立方体。#265）。
      // 色空間に SRGBColorSpace を渡すのが要点——sRGBはおおむねべき乗なので、sRGB空間で
      // 指定した係数を掛けると CSS の brightness() と同じ結果になる（リニアのまま渡すと
      // 掛け算の意味が変わって暗くなりすぎる。続き420で踏んだのと同じ話）。
      const b = Math.max(0, Math.min(4, vis.brightness));
      mesh.material.color.setRGB(b, b, b, THREE.SRGBColorSpace);
      // orderRef が null（＝毎コマの追いかけ）なら、重なり順は据え置く。
      if (orderRef) mesh.userData.domIndex = orderRef.n++;
      mesh.visible = true;
      // 【#314】CSSの backface-visibility: hidden を尊重する（ユーザー報告「キューブの奥側
      // 上の辺の黒太線が気になります」）。駒の立方体の**奥の壁**は、CSSでは裏を向いた瞬間に
      // 消える（.piece-face に backface-visibility: hidden がある）が、こちらは板を両面
      // （DoubleSide）で描いていたため、上面のさらに向こう側に**一番暗い面（brightness 0.35）**
      // がそのまま見えて、黒い太線に見えていた。
      // 判定はCSSと同じ「その要素の表側（ローカル+Z）がカメラの方を向いているか」。行列の
      // 3列目が変形後の+Z軸、4列目が板の中心。Yを反転して置いてあるが、法線と視線の両方が
      // 同じように反転するので内積の符号は変わらない（＝この判定はそのまま使える）。
      if (cs.backfaceVisibility === "hidden" || cs.webkitBackfaceVisibility === "hidden") {
        _world.multiplyMatrices(rootGroup.matrix, mesh.matrix);
        const e = _world.elements;
        const dot =
          e[8] * (camera.position.x - e[12]) +
          e[9] * (camera.position.y - e[13]) +
          e[10] * (camera.position.z - e[14]);
        if (dot <= 0) mesh.visible = false;
      }
    };
    if (url) {
      out.painted = true;
      const imgMesh = ensureMesh(el, url);
      place(imgMesh, 0, containBox(cs, imgMesh, w, h));
    }
    if (shape) {
      out.shaped = true;
      place(ensureShapeMesh(el, shape), shape.pad || 0);
    }
  }
  return out;
}

// --- 宝石の駒（1st EDITION）------------------------------------------------------------
// 🔴 板ではなく**閉じた立体**なので、描き方が板とは1つだけ違う:
//    このアプリは半透明の板を重ねるために**深度バッファを使わず、描く順番だけ**で
//    前後を決めている（sortByDepth）。立体の中の面どうしは順番では決められないが、
//    **凸な立体なら「外を向いた面だけ描く」だけで正しい絵になる**（画面のどの点も
//    外向きの面にちょうど1回だけ覆われる）。だから深度バッファは要らない。
// 🔴 ⚠ 「外を向いた面」がどちらかを**自分で計算してはいけない。**
//    盤面の行列には Y の反転（rootGroup の scale(1,-1,1)）が入っていて巻き方が裏返るが、
//    **three.js がそれを自分で埋め合わせている**（renderBufferDirect が
//    object.matrixWorld.determinant() < 0 を見て frontFace を切り替える）。
//    ここで行列式を見て BackSide に替えると**二重に裏返り、宝石の内側が描かれる**——
//    上から見ると facet の線が底の一点へ集まる「傘」になる（続き677 で実際にそうなった）。
function placeJewel(pieceEl, table) {
  // 描かない時は、既にある立体を必ず隠す。
  // ⚠ 作り直し（rebuild）は「見かけなかった立体」を片付けるので放っておいても消えるが、
  //   **毎コマの追いかけ中は作り直しが走らない**ので、隠さないと古い位置に残り続ける。
  const やめる = () => {
    const m = jewelMeshByElement.get(pieceEl);
    if (m) m.visible = false;
    return false;
  };
  const color = pieceEl.dataset.jewelColor;
  const geo = getJewelGeometry(color);
  if (!geo) return やめる();
  const cs = getComputedStyle(pieceEl);
  if (cs.display === "none" || cs.visibility === "hidden") return やめる();
  const vis = effectiveVisual(pieceEl, table);
  if (vis.hidden) return やめる();
  const w = pieceEl.offsetWidth;
  const h = pieceEl.offsetHeight;
  if (w <= 0 || h <= 0) return やめる();
  // 🔴 宝石の高さは **駒の幅から** 決める（--piece-height ではない）。
  //    宝石の比率は決まっている（本物のブリリアントは 深さ ≒ 直径の 0.6）ので、
  //    幅に対して決めないと「宝石ではない形」になる。結果として**立方体の駒より低い**。
  //    詳しくは jewel-piece-shape.js の冒頭（上から見てとがりが見えない条件）。
  // 【#544・2026-11-11】ユーザー要望「ジュエルの駒はもう少し大きい方がいいかも」→「一旦、1.2倍に！」。
  //   ⚠ **立方体の駒は触らない**（--piece-size はそのまま）。ここで宝石だけ大きくする。
  //   ⚠ 当たり判定の箱（DOMの .piece）は元の大きさのままなので、**見た目だけ**が1.2倍。
  //     掴みやすさを変えたい時は --piece-hitbox-scale の方を動かす。
  const 宝石倍率 = 1.2;
  const H = Math.min(w, h) * 宝石倍率;
  let mesh = jewelMeshByElement.get(pieceEl);
  if (!mesh) {
    const mat = new THREE.MeshBasicMaterial({
      // 🔴 陰影はファセットごとの頂点色に焼き込んである（立方体のCSSと同じ式）。
      //    「盤面に光を当てる」がONでも MeshStandardMaterial にはしない——
      //    二重に陰影が付いて、立方体の駒と見え方が揃わなくなる。
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    jewelMeshByElement.set(pieceEl, mesh);
    rootGroup.add(mesh);
  } else if (mesh.geometry !== geo) {
    mesh.geometry = geo; // 色が変わった（席の入れ替え等）
  }
  const m = localMatrixTo(pieceEl, table);
  // 立体は単位の箱（x,y ∈ [-0.5,0.5]・z は駒の幅を 1 とした高さ）で組んであるので、
  // 中心へずらして w・h・H を掛ける＝底が盤の面に触れる。
  m.multiply(new THREE.Matrix4().makeTranslation(w / 2, h / 2, 0));
  m.multiply(new THREE.Matrix4().makeScale(w * 宝石倍率, h * 宝石倍率, H));
  mesh.matrix.copy(m);
  mesh.material.opacity = vis.opacity;
  // 並べ替えの鍵は「盤の面からどれだけ持ち上がっているか」（sortByDepth 参照）。
  // 立体の行列の z は底＝0 なので、そのままだとカードと同じ平面と見なされる。
  // 宝石の真ん中の高さを使う＝立方体の上面と同じようにカードより手前へ来る。
  mesh.userData.sortZ = m.elements[14] + H * JEWEL_TOP_Z * 0.5;
  mesh.userData.domIndex = 1e6; // 同じ高さのものの中では最後（＝いちばん手前）
  // 外向きの面がどちらになるかを行列式の符号で決める（上の説明）。
  // 🔴 **side は FrontSide で固定**（＝外を向いた面だけ描く）。立体の三角は
  //    「外から見て反時計回り」に組んである（jewel-piece-shape.js）。
  //    ⚠ 盤面の行列には Y の反転（rootGroup の scale(1,-1,1)）が入っていて巻き方が
  //      裏返るが、**three.js はそれを自分で埋め合わせる**（renderBufferDirect が
  //      object.matrixWorld.determinant() < 0 を見て frontFace を切り替える）。
  //      ここで行列式を見て BackSide に替えると**二重に裏返って宝石の内側が描かれる**。
  //      実際それをやってしまい、上から見ると「傘」に見えた——天面を白く塗る試験
  //      （scratchpad の白塗り版）で**白い天面が1枚も見えない**ことから分かった（続き677）。
  mesh.material.side = THREE.FrontSide;
  mesh.visible = true;
  return true;
}

// --- ふつうの駒の立体（続き1163。形と質感は piece-solid.js）------------------------------
// 置き方は宝石の駒と同じ考え方（凸な立体・外向きの面だけ・深度バッファなし）。
function placeSolid(pieceEl, table) {
  const hide = () => {
    const m = solidMeshByElement.get(pieceEl);
    if (m) m.visible = false;
    return false;
  };
  const url = pieceEl.dataset.pieceArt;
  const top = pieceEl.querySelector(".piece-top");
  if (!top || !isPieceSolidReady(url, onPieceArtReady)) return hide();
  // 濃さは天面から読む（駒を薄くする演出は .piece ではなく面に掛けている）
  const cs = getComputedStyle(top);
  if (cs.display === "none" || cs.visibility === "hidden") return hide();
  const vis = effectiveVisual(top, table);
  const w = pieceEl.offsetWidth;
  const h = pieceEl.offsetHeight;
  if (vis.hidden || w <= 0 || h <= 0) return hide();
  const m = localMatrixTo(pieceEl, table);
  const base = m.elements[14];
  const lifted = localMatrixTo(top, table);
  // 天面の中心の高さ − 底の中心の高さ ＝ 駒の高さ（--piece-height を二重に書かない）
  const H = matrixFromComputedTransform(top).elements[14];
  if (!(H > 0)) return hide();
  let mesh = solidMeshByElement.get(pieceEl);
  if (!mesh) {
    mesh = createPieceSolid();
    solidMeshByElement.set(pieceEl, mesh);
    rootGroup.add(mesh);
  }
  if (!dressPieceSolid(mesh, url, { opacity: vis.opacity, bright: Math.max(0, Math.min(4, vis.brightness)) }, スマホか() ? 2 : 4)) return hide();
  mesh.userData.art = url;
  m.multiply(new THREE.Matrix4().makeTranslation(w / 2, h / 2, 0));
  m.multiply(new THREE.Matrix4().makeScale(w, h, H));
  mesh.matrix.copy(m);
  mesh.userData.sortZ = (base + lifted.elements[14]) / 2;
  mesh.userData.domIndex = 1e6 + m.elements[13] / 1e3; // 同じ高さなら、手前に居る駒ほど後（＝手前）に描く
  mesh.visible = true;
  return true;
}

function rebuild() {
  const table = getTable();
  if (!table || !rootGroup) return;
  // 【続き1157】盤のまわりの世界（背景に「色を失った世界」を選んでいる時だけ）。
  // 読み終わったらもう一度ここを通す（その時に置かれる）。
  try {
    syncGrayWorld(rootGroup, table, document.body.classList.contains("table-bg-world"), () => { needsRebuild = true; }, scheduleRender);
  } catch (err) {
    /* 世界が描けなくても盤面は描き続ける */
  }
  const seen = new Set();
  const seenShapes = new Set();
  // マス・ロックスロットの「形」は先に読む（この中だけ剥がすルールを外すため、
  // 後段の走査とは分けてある）。
  const shapeSpecs = readShapeSpecs(table);
  const els = table.querySelectorAll(PAINT_SELECTOR + "," + shapeSelector());
  // DOMの並び順＝重なり順。手前のものを少しだけカメラ側へ寄せて、同じ平面上の
  // カードと駒がZファイティング（ちらつき）を起こさないようにする。
  const orderRef = { n: 0 };
  for (const el of els) {
    const r = paintOne(el, table, shapeSpecs, orderRef);
    if (r.painted) seen.add(el);
    if (r.shaped) seenShapes.add(el);
  }
  // 【続き677】宝石の駒（立体）。
  const seenJewels = new Set();
  for (const pieceEl of table.querySelectorAll(JEWEL_SELECTOR)) {
    if (placeJewel(pieceEl, table)) seenJewels.add(pieceEl);
  }
  const seenSolids = new Set();
  const liveArts = new Set();
  for (const pieceEl of table.querySelectorAll(SOLID_SELECTOR)) {
    if (!placeSolid(pieceEl, table)) continue;
    seenSolids.add(pieceEl);
    liveArts.add(pieceEl.dataset.pieceArt);
  }
  for (const [el, mesh] of solidMeshByElement) {
    if (seenSolids.has(el)) continue;
    rootGroup.remove(mesh);
    mesh.material.dispose(); // 形は全部の駒で使い回すので捨てない
    solidMeshByElement.delete(el);
  }
  releasePieceTextures(liveArts);
  for (const [el, mesh] of jewelMeshByElement) {
    if (seenJewels.has(el)) continue;
    rootGroup.remove(mesh);
    mesh.material.dispose(); // 🔴 形（geometry）は色ごとに使い回すので捨てない
    jewelMeshByElement.delete(el);
  }
  // 消えた要素のメッシュを片付ける（カードが手札へ戻った等）。
  for (const [el, mesh] of meshByElement) {
    if (seen.has(el)) continue;
    rootGroup.remove(mesh);
    mesh.material.dispose();
    meshByElement.delete(el);
  }
  for (const [el, mesh] of shapeMeshByElement) {
    if (seenShapes.has(el)) continue;
    rootGroup.remove(mesh);
    mesh.material.dispose();
    shapeMeshByElement.delete(el);
  }
  pruneShapeTextures(); // 【#275】使われていないテクスチャだけを片付ける
  pruneImageTextures(); // 【続き752】絵のテクスチャも同じく（墜落11件。上の説明を参照）
  needsRebuild = false;
  needsSort = true; // 板の位置が変わったので並べ替え直す
}

// 画面上でどれだけ引き伸ばされているか（ステージ倍率）。キャンバスの解像度とログで使う。
let lastStageScale = 1;

// --- カメラ（CSSのperspectiveと同じ投影）----------------------------------------------
function syncCamera() {
  const sceneEl = getScene();
  const table = getTable();
  if (!sceneEl || !table) return false;
  const rect = sceneEl.getBoundingClientRect();
  const W = sceneEl.clientWidth;
  const H = sceneEl.clientHeight;
  if (W <= 0 || H <= 0) return false;
  const cs = getComputedStyle(sceneEl);
  const P = parseFloat(cs.perspective) || 1000;
  const po = (cs.perspectiveOrigin || "50% 50%").split(" ").map((s) => parseFloat(s) || 0);
  const ox = po[0] ?? W / 2;
  const oy = po[1] ?? H / 2;

  // キャンバスの大きさ（実ピクセル）。
  // 【重要・#244】devicePixelRatio だけで決めてはいけない。このアプリは 1600x900 の
  // 「ステージ」を body ごと拡大／縮小して画面に合わせるので（applyViewportStage）、
  // 大きな画面では盤面が実寸より大きく引き伸ばされて表示される。CSSの描画は最終的な
  // 倍率で描き直されるので問題ないが、**WebGLのキャンバスは固定サイズのビットマップ**
  // なので、そのまま引き伸ばされてぼやける。
  // 実測（ユーザー報告#244）: 画面2560x1276・dpr0.75 の環境ではステージ倍率が1.42倍で、
  // キャンバス1200x675 が画面上2268x1276 に引き伸ばされていた（約1.9倍）。カード裏の
  // 細かい模様がつぶれ、一様な濃いグレーに見えていた（dpr1.2・倍率0.96のもう一方は
  // ほぼ1:1で、そちらが実物に近い色味だった）。
  // 「画面上の大きさ ÷ レイアウト上の大きさ」がそのまま必要な倍率なので、それを掛ける
  // （盤面拡大などスケールが変わっても自動で追随する）。iOSのメモリを考えて上限は2倍のまま。
  const stageScale = W > 0 && rect.width > 0 ? rect.width / W : 1;
  lastStageScale = stageScale;
  const dpr = Math.min((window.devicePixelRatio || 1) * stageScale, 2);
  if (canvasEl.width !== Math.round(W * dpr) || canvasEl.height !== Math.round(H * dpr)) {
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    canvasEl.style.width = `${W}px`;
    canvasEl.style.height = `${H}px`;
    needsDraw = true; // 大きさを変えるとキャンバスは消えるので必ず描き直す（#348）
  }
  // #348: カメラを決める値が1つでも変わったら描き直す（変わらなければ前のフレームと同じ絵）。
  const cameraKey = `${W}|${H}|${P}|${ox}|${oy}|${dpr}`;
  if (cameraKey !== lastCameraKey) {
    lastCameraKey = cameraKey;
    needsDraw = true;
  }

  // カメラは (ox, oy, P)。CSSはY下向きなので、シーン側はYを反転して置く。
  camera.position.set(ox, -oy, P);
  camera.up.set(0, 1, 0);
  camera.lookAt(ox, -oy, 0);
  // 軸をずらした視錐台。near = P（z=0 の平面までの距離）。
  // 【実測で判明】near を P（z=0 の平面までの距離）にすると、盤面は 42度 傾いていて手前側が
  // カメラに近づくため、**手前半分がまるごと near で切り取られる**（画面の真ん中に水平の
  // 切れ目ができた）。CSSは z<perspective なら手前でも描くので、near はずっと近くに置き、
  // 視錐台の縁も同じ比率で縮める（同じ投影のまま near だけ手前へ動かす）。
  const near = Math.max(1, P * 0.02);
  const k = near / P;
  camera.projectionMatrix.makePerspective((0 - ox) * k, (W - ox) * k, (0 + oy) * k, (-H + oy) * k, near, P + 40000, THREE.WebGLCoordinateSystem);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

  // ルート＝#game-table の変形。.scene 内での位置（レイアウト）＋自身のtransform。
  const tRect = table.getBoundingClientRect();
  void tRect;
  const m = localMatrixTo(table, sceneEl);
  // CSS座標（Y下）→ three座標（Y上）へ。Yを反転する行列で挟む。
  const flip = new THREE.Matrix4().makeScale(1, -1, 1);
  const root = new THREE.Matrix4().multiplyMatrices(flip, m);
  rootGroup.matrixAutoUpdate = false;
  if (!rootGroup.matrix.equals(root)) {
    rootGroup.matrix.copy(root);
    needsSort = true; // 盤面の見え方が変わったので前後関係を計算し直す
  }
  return true;
}

// --- ループ --------------------------------------------------------------------------
function scheduleRender() {
  // rAFループが回っているので、次のフレームで反映される（#348: 変化が無いと描かないので、印を立てる）。
  needsDraw = true;
}

// 重なり順を「カメラからの遠さ」で決める（#241）。
// 板は半透明を含むので深度バッファ(depthWrite)を使わず、描く順番だけで重なりを決めている。
// 最初はDOMの並び順をそのまま使っていたが、CSSの3D（preserve-3d）は**実際のZ位置**で
// 前後を決めるため、駒（translateZで持ち上がっている）より後ろのDOMにあるカードが駒の上に
// 描かれてしまっていた。毎フレーム、板の中心のワールドZ（カメラは z=P から -z を見ている
// ので、Zが大きいほど手前）で並べ替える。同じ高さのもの（盤面のカード同士）はDOM順に従う。
const _center = new THREE.Vector3();
const _world = new THREE.Matrix4();
function allMeshes() {
  return [...meshByElement.values(), ...shapeMeshByElement.values(), ...jewelMeshByElement.values(), ...solidMeshByElement.values()];
}

let needsSort = true;
function sortByDepth() {
  if (!needsSort) return;
  needsSort = false;
  const list = [];
  for (const mesh of allMeshes()) {
    // 【重要・#258の真因】以前はここで「ワールド座標での板の中心のZ」を並べ替えの鍵にしていた。
    // ところが盤面は42度傾いているので、**同じ平面に載っているだけ**の板でも、手前寄りにある
    // ものほどZが大きくなる（実測: 奥の列のカード -165.8 / プレイマット -28.3 / 床 +324.5）。
    // つまりこの鍵は事実上「盤面のどの列にいるか」を見ていただけで、重なりの前後とは無関係。
    // 小さくて同じ大きさのタイル同士（マスとその中のカード）は中心がほぼ一致するので今まで
    // 破綻しなかったが、**盤面全体を覆うほど大きい板**（床＝4.75倍）を入れた瞬間、その中心が
    // 手前寄りにあるせいでZが最大になり、**最後に描かれて盤面を丸ごと隠した**（#258）。
    //
    // 正しい鍵は「盤面の平面からどれだけ持ち上がっているか」＝板自身の translateZ。
    // 駒だけが立方体として持ち上がっており（数px以上）、カード・マス・山の上面・プレイマット・
    // 床はすべて 0＝同じ高さ。同じ高さのものはCSSと同じく**DOMの並び順**で決める。
    // こうすると、盤面のどこにあるか・どれだけ大きいかに関係なく、CSSでの見え方と一致する。
    // 【続き677】宝石の立体は底が盤の面（行列の z が 0）なので、真ん中の高さを
    // userData.sortZ に入れてある。板はそのまま行列の z を使う。
    list.push({ mesh, z: mesh.userData.sortZ ?? mesh.matrix.elements[14], i: mesh.userData.domIndex ?? 0 });
  }
  // 【重要・#251】同じ高さのものは「DOMの並び順」で決める、という意図だったが、比較が
  // `a.z !== b.z` の**厳密比較**だったため事実上その分岐に入らなかった。マスとその中の
  // カードは同じ平面にあるのに、行列を積み上げた結果のZには 1e-9 程度の誤差が必ず乗るので、
  // 毎回「別の高さ」と判定されて並び順が誤差で決まっていた（実測: ゲートのマスの板が
  // カードより後に描かれ、.cell.is-gate の黄色い膜 rgba(250,204,21,0.12) がカード全面に
  // 被って「カードの裏面が黄色っぽく透ける」状態になっていた）。
  // わずかな差は「同じ高さ」とみなす（行列の積み上げで 1e-9 程度の誤差が乗るため）。
  // 駒はtranslateZで数px以上持ち上がっているので、0.5px の幅なら駒とカードの前後（#241）は
  // 今までどおり正しく決まる。
  const SAME_PLANE = 0.5;
  list.sort((a, b) => (Math.abs(a.z - b.z) > SAME_PLANE ? a.z - b.z : a.i - b.i));
  for (let i = 0; i < list.length; i++) list[i].mesh.renderOrder = i;
}

// 実機での重さを見るための計測（管理者モードの表示・不具合報告用）。ヘッドレスのテスト環境は
// GPUが無くWebGLをCPUで描くため、そこでの数値は実機の参考にならない——必ず実機で見る。
let lastRebuildMs = 0;
let rebuildCount = 0; // 【続き677】作り直しが何回走ったか（追いかけの検証で「作り直し無しで追いついたか」を見る）
let lastDrawMs = 0;
let frameAvgMs = 0;
let lastFrameAt = 0;

// 実機での重さを、行動ログにも定期的に残す（ユーザー要望2026-09-05「ログに出力するように
// するのはどうでしょう？」）。管理者パネルを開いていなくても、不具合報告や📜行動ログから
// 実機の数値をそのまま読める——ヘッドレスのテスト環境はGPUが無いので、実機の数値だけが頼り。
// 20秒に1回だけ（ログを埋めない）。
const LOG_INTERVAL_MS = 20000;
let lastStatsLogAt = 0;
function maybeLogStats() {
  const now = performance.now();
  // 1回目は「まだ何も描いていない」状態で出ても意味が無いので、動き出して5秒経ってから。
  if (!lastStatsLogAt) {
    lastStatsLogAt = now - (LOG_INTERVAL_MS - 5000);
    return;
  }
  if (now - lastStatsLogAt < LOG_INTERVAL_MS) return;
  const spanMs = now - lastStatsLogAt;
  lastStatsLogAt = now;
  // #348: 実機で「待っている間にどれだけ描いているか」を見るための数（1秒あたりの描画回数）。
  const drawsPerSec = spanMs > 0 ? +((drawsSinceLog * 1000) / spanMs).toFixed(1) : null;
  drawsSinceLog = 0;
  // この回ぶんを控えてから 0 に戻す（戻してから使うと**常に 0**という嘘の記録になる）。
  const camLagForLog = worstCamLagMs;
  const camLagCountForLog = camLagSamples;
  const camLagFramesForLog = worstCamLagFrames;
  const camLagGapForLog = worstCamLagGapMs;
  const camLagRebuiltForLog = worstCamLagRebuilt;
  worstCamLagMs = 0;
  camLagSamples = 0;
  worstCamLagFrames = 0;
  worstCamLagGapMs = 0;
  worstCamLagRebuilt = false;
  try {
    const st = getBoard3dStats();
    logAction("diag-board3d", {
      quads: st.quads,
      shapes: st.shapes,
      textures: st.textures,
      texImg: st.texImg,
      texShape: st.texShape,
      texEvicted: st.texEvicted,
      texNewColor: st.texNewColor,
      texNewGeom: st.texNewGeom,
      frameMs: st.frameMs,
      // カメラが動いた時、マット・枠（DOM）が動いてから駒・カードの絵（WebGL）が追いつくまでの
      // いちばん長かった時間（ms）と、その回数。0 なら同じフレームで揃っている。
      camLagMs: +camLagForLog.toFixed(1),
      camLagN: camLagCountForLog,
      camLagFrames: camLagFramesForLog,
      camLagGapMs: +camLagGapForLog.toFixed(1),
      camLagRebuilt: camLagRebuiltForLog,
      drawMs: st.drawMs,
      rebuildMs: st.rebuildMs,
      drawsPerSec,
      dpr: window.devicePixelRatio || 1,
      // #247「カードにドロップシャドウのようなものがある」の切り分け用。
      // #238a は「移動できるマスを選んでいる間だけ、暗転の膜のせいでカードが浮いて見える」
      // だったので、その膜が出ている状況かどうかと、実際に膜の色を混ぜた板の枚数を残す。
      tinted: st.tinted, // 素の白でない板の数（駒の面の陰影＝filter:brightness を反映したもの）
      dim:
        (document.body.classList.contains("phase-move-picking") ? "move" : "") +
          (document.body.classList.contains("card-effect-picking-cells") ? "+effect" : "") || null,
      // #244 の切り分け用: 画面上でどれだけ引き伸ばされているか（ステージ倍率）と、
      // その結果キャンバス1ピクセルが画面の何ピクセルに広がっているか。1.0 に近ければ等倍。
      stage: lastStageScale ? +lastStageScale.toFixed(2) : null,
      canvas: canvasEl ? canvasEl.width + "x" + canvasEl.height : null,
      onScreen: canvasEl && lastStageScale ? Math.round(canvasEl.clientWidth * lastStageScale) + "x" + Math.round(canvasEl.clientHeight * lastStageScale) : null,
    });
  } catch (err) {
    /* 記録できなくても描画は続ける */
  }
}

// --- 光る演出をキャンバスの手前へ逃がす層 ---------------------------------------------
// 【ユーザー報告2026-09-05「自ターン時の駒のカラーEFFECTがしっかり光っていない」】
// 【2026-09-05以降】WebGLのキャンバスは盤面のDOMより**奥**（z-index:0・.scene の先頭）にある。
// 盤面で塗っているものは全部WebGLへ移したので、DOM側は「大きさと当たり判定だけの透明な箱」に
// なっており、奥に敷いても何も隠れない。逆に光・枠・刻印・ハイライトはDOMのまま自然に手前に
// なるので、一時期あった「手前へ逃がす層」（board-3d-overlay.js）は役目を終えて撤去した。
// 【#301/#302】「今すぐ描き直す」。飛翔演出が実物を visibility で見せた直後に呼ばれる。
// frame() を待たずにその場で板を作り直して描く——実機のログでは1フレームが 60〜200ms あるので、
// 次のフレームまで待つと「箱はあるが絵が無い」瞬間がはっきり見えてしまう。
// 中身は frame() と同じ（作り直し→カメラ→並べ替え→描く）。失敗しても演出は止めない。
function flushNow() {
  if (!active || !renderer) return;
  try {
    needsRebuild = true;
    rebuild();
    if (!syncCamera()) return;
    sortByDepth();
    renderer.render(scene, camera);
  } catch (err) {
    console.warn("board-3d: 即時の描き直しに失敗", err?.message || err);
  }
}

// --- 「動いているものだけを毎コマ追いかける」-------------------------------------------
// 【続き677・ユーザー要望「接触と助走もそのままで行きたい！方法はない？」】
// 🔴 作り直し（rebuild）は実機で 56〜280ms 掛かるので、CSSのtransitionで動いている1.5秒の
//    あいだ呼び続けることはできない（#381: 毎秒3回しか描けず、ガクガクに見えた）。
//    だから今までは `board3d-skip` を付けて**DOMに描かせていた**——それが #523
//   「接触演出時、自分の駒がひらぺったくなります」の原因そのものだった（続き671）。
// 🔴 **動いている1つを追いかけるだけなら作り直しは要らない。** その要素の行列を読み直して
//    置き直すだけ（paintOne / placeJewel）＝走査も後片付けもしないので、板1枚ぶんの費用。
//    ⇒ WebGLのまま 60コマで滑らかに動き、DOMへ渡す必要が無くなる。
// ⚠ 追いかけている間は**重なり順を据え置く**（paintOne の orderRef=null）。毎コマ番号を
//    振り直すと、走査の順番のゆらぎで前後が入れ替わってちらつく。
const trackedEls = new Set();
export function trackAnimElement(el, on) {
  if (!el) return;
  if (on) trackedEls.add(el);
  else trackedEls.delete(el);
  needsDraw = true;
  needsSort = true;
  if (!on) needsRebuild = true; // 追いかけ終わりは、正しい重なり順へ戻すために1回作り直す
}
const EMPTY_SHAPE_SPECS = new Map();
function refreshTracked(table) {
  if (!trackedEls.size || !table) return false;
  let any = false;
  // 「形」は読まない（マス・ロックスロットは動かないので、動いている駒には関係ない）。
  // 読みに行くと剥がすルールの出し入れが入って重くなる。
  const 形なし = EMPTY_SHAPE_SPECS;
  for (const el of trackedEls) {
    if (!el.isConnected) continue;
    try {
      if (el.matches(JEWEL_SELECTOR)) {
        if (placeJewel(el, table)) any = true;
      } else if (el.matches(SOLID_SELECTOR) && placeSolid(el, table)) {
        any = true;
      } else {
        for (const child of el.querySelectorAll(PAINT_SELECTOR)) {
          if (paintOne(child, table, 形なし, null).painted) any = true;
        }
        if (el.matches(PAINT_SELECTOR) && paintOne(el, table, 形なし, null).painted) any = true;
      }
      // 宝石の駒が子に居ることもある（将来 .piece を包む要素を追いかける場合）
      for (const j of el.querySelectorAll(JEWEL_SELECTOR)) {
        if (placeJewel(j, table)) any = true;
      }
      for (const p of el.querySelectorAll(SOLID_SELECTOR)) {
        if (placeSolid(p, table)) any = true;
      }
    } catch (err) {
      /* 1つ失敗しても他の駒の追いかけは続ける */
    }
  }
  return any;
}

// 🔴【#590・#601・2026-11-12】「ゲーム終了後、盤面が真っ暗になりました」。
//   #601 の計器で決め手が出た:
//     webglActive: true / suspended: 0 / quads: 204 / textures: 41 /
//     cssStripped: true / artworkShown: 0
//   ＝**WebGLは板もテクスチャも持っているのに、画面には何も出ていない。**
//   board-3d-on が付いている間は CSS 側の絵が剥がされるので、WebGLが実際に描けて
//   いないと**何も見えない盤面**になる（#369 と同じ致命的な組み合わせ）。
//   🔴 #369 の verifyRecovery は「文脈が失われたか」「板が0枚か」しか見ないので、
//     この形（板はある・文脈も生きている）を素通りする。
//   ⇒ 毎コマ2つ見て、だめならCSS描画へ戻す（**真っ暗より今までの見た目**）:
//     ① キャンバスの健康（在る・DOMに繋がっている・大きさがある・隠れていない・
//        いま場面の中に居る）
//     ② 「描きたいのに描けていない」が続いていないか
//   ⚠ **「長く描いていない」は正常**（#348: 変化が無ければ描かない＝発熱対策）。
//     見るのは needsDraw が立ちっぱなしの時間だけ。
//   ⚠ 畳んでいる間（勝利演出・続き683）は active が false なので、ここは走らない。
//   🔴【#616・2026-11-13】**3つ目の形が出た。** 報告「画面が真っ暗になってしまう」の
//     行動ログに `diag-board3d-suspend {on:1}` → 1秒後に `{on:0, ok:1}`＝
//     **勝利演出で畳んで、戻して「成功した」ことになっている**。ところが報告時の状態は
//     `canvasOk: null`（健康）・`wantDrawMs: 0`（描けている扱い）・`quads: 98`・
//     `textures: 44` なのに、**画素を25点読むと色ありが0**＝**描いた絵が真っ黒**だった。
//     ⇒ 上の①②では**絶対に捕まらない**（どちらも「健康」と答える）。
//     ⇒ **画素そのものを見る**のを足した。見るのは2秒に1回だけ（readPixels はGPUの
//        同期待ちが起きるので毎コマは高い）。
//     🔴 **最初の1回は作り直して粘る**（dispose → 作り直し）。#369 の時と違い、ここは
//        「畳んで戻した直後」という**作り直しで直る見込みのある壊れ方**なので、
//        いきなりCSSへ落とすと WebGL の見た目を無駄に失う。
//        作り直してもまだ真っ黒なら、そこでCSS描画へ落とす（**真っ暗より今までの見た目**）。
//     ⚠ 空振りしない条件を付けた: 板もテクスチャも在る時だけ見る。
//        盤面に何も無い時（起動直後・2D表示）は真っ黒が正常なので、見ない。
const BLANK_GRACE_MS = 2500;
// 画素を見る間隔と、何回続けて真っ黒なら動くか。2回＝約4秒（見間違いで落とさないため）。
const BLANK_PIXEL_CHECK_MS = 2000;
const BLANK_PIXEL_STRIKES = 2;
let wantDrawSince = 0;
let blankSince = 0;
let lastPixelCheckAt = 0;
let blackStrikes = 0;
let blankRecoverTried = false;
// 🔴 **作り直した直後・動き始めた直後は、画素を見てはいけない。**
//   実測で踏んだ: 作り直しの直後は板が戻っていても**カメラの同期がまだ**で、
//   probeBoard3dPixels() は自分で1回描いてから読むので**本当に真っ黒に見える**。
//   そのまま数えると「作り直した→やっぱり黒い→CSSへ落とす」と一直線になり、
//   **粘るために入れた作り直しが、落ちるまでを早めるだけ**になっていた。
let pixelCheckPausedUntil = 0;
// 【#618/#625】最初の1コマを描き終えるまで board-3d-on を付けない（CSSの絵を出したままにする）。
let pendingShowAfterDraw = false;
const BLANK_PIXEL_WARMUP_MS = 6000;
function canvasHealth() {
  if (!canvasEl) return "canvasなし";
  if (!canvasEl.isConnected) return "canvasがDOMから外れている";
  if (canvasEl.parentElement !== getScene()) return "canvasが別の場面に残っている";
  if (!canvasEl.width || !canvasEl.height) return "canvasの画素が0";
  const r = canvasEl.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return "canvasの箱が0";
  try {
    const st = getComputedStyle(canvasEl);
    if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) < 0.02) return "canvasが隠れている";
  } catch (err) {
    /* 計算値が取れない端末でも描画は止めない */
  }
  return null;
}
// 【#616】描いた絵が本当に真っ黒かを見る。2秒に1回だけ・板とテクスチャが在る時だけ。
function 画素が真っ黒か(now) {
  if (now < pixelCheckPausedUntil) {
    blackStrikes = 0;
    return false;
  }
  if (now - lastPixelCheckAt < BLANK_PIXEL_CHECK_MS) return false;
  lastPixelCheckAt = now;
  // 🔴🔴【#992・続き1030】**覆われている間は見ない。**
  //   報告「HUERISE から燃える演出がカクつく」。CPU を測ったら、燃えている9秒のうち
  //   **readPixels に 4.1秒**使っていた（1回あたり約1秒・2秒おきに4回）＝止まって見える正体。
  //   readPixels は GPU の仕事が終わるのを待つ（同期）ので、25点読むと25回待つ。
  //   🔴 しかも**この時いちばん起きやすい**——続き846 で覆われている間は作り直しを止めた
  //     ので needsDraw が立ちっぱなしになり、見張りは「描きたいのに描けていない」と思う。
  //   ⇒ **覆われている間は真っ黒かどうかを見ない。** 誰にも見えていないのだから、
  //     そこで真っ黒を見つけても意味が無い（覆いが外れてから見れば足りる）。
  //   ⚠ 見張りそのものは消さない＝#590/#601/#614/#616 の守りは覆いが外れた所で効く。
  if (覆われているか()) {
    blackStrikes = 0;
    return false;
  }
  const 板 = meshByElement.size + shapeMeshByElement.size;
  const 絵 = textureCache.size + shapeTextures.size;
  // 描くものが無ければ真っ黒が正常。見ない（0しか出ない計器にしない）。
  if (板 < 4 || 絵 < 2) {
    blackStrikes = 0;
    return false;
  }
  const p = probeBoard3dPixels();
  if (!p || p.読めた !== true) {
    blackStrikes = 0;
    return false;
  }
  blackStrikes = p.色あり === 0 ? blackStrikes + 1 : 0;
  return blackStrikes >= BLANK_PIXEL_STRIKES;
}
function watchForBlankBoard(now) {
  // 🔴【#992・続き1030】オープニングの間は見張らない（canvasHealth も箱を測る＝
  //   燃えている間は強制同期レイアウトになる）。覆いが外れてから見れば足りる。
  //   ⚠ ここは毎コマ通るので、**クラスだけ**で見る（当たり判定は 画素が真っ黒か の方で）。
  if (!active || board3dSuspended || document.body.classList.contains("opening-screen-active")) {
    blankSince = 0;
    blackStrikes = 0;
    return;
  }
  let 理由 = canvasHealth() ?? (wantDrawSince && now - wantDrawSince > BLANK_GRACE_MS ? "描きたいのに描けていない" : null);
  if (!理由 && 画素が真っ黒か(now)) {
    // 🔴 最初の1回は作り直して粘る（畳んで戻した直後に起きる壊れ方なので、直る見込みがある）。
    if (!blankRecoverTried) {
      blankRecoverTried = true;
      blackStrikes = 0;
      blankSince = 0;
      try {
        logAction("diag-board3d-black", {
          段: "作り直す",
          quads: meshByElement.size + shapeMeshByElement.size,
          textures: textureCache.size + shapeTextures.size,
        });
      } catch (err) {}
      console.warn("board-3d: 描いた絵が真っ黒なので、作り直して粘ります");
      // ⚠ disposeRenderer() だけだと rootGroup が null になり、rebuild() が頭で帰るので
      //   **誰も作り直さない**。ensureRenderer() まで自分で呼ぶ（#278 の復帰と同じ道）。
      let 作れた = false;
      try {
        disposeRenderer();
        作れた = ensureRenderer();
        needsRebuild = true;
        needsDraw = true;
        // 🔴 作り直した直後は見ない（カメラの同期も板の作り直しもこれから＝必ず黒く見える）。
        pixelCheckPausedUntil = now + BLANK_PIXEL_WARMUP_MS;
      } catch (err) {
        作れた = false;
      }
      if (作れた) return;
      理由 = "真っ黒で、作り直しもできない";
    } else {
      // 作り直しても直らなかった（または既に1回試した）。CSS描画へ落とす。
      理由 = "描いた絵が真っ黒";
    }
  }
  if (!理由) {
    blankSince = 0;
    return;
  }
  if (!blankSince) blankSince = now;
  if (now - blankSince < BLANK_GRACE_MS) return;
  blankSince = 0;
  try {
    logAction("diag-board3d-blank", {
      理由,
      quads: meshByElement.size + shapeMeshByElement.size,
      textures: textureCache.size + shapeTextures.size,
      frameMs: +frameAvgMs.toFixed(1),
    });
  } catch (err) {}
  console.warn("board-3d: 盤面が見えていないので、CSS描画へ戻します (" + 理由 + ")");
  // 設定そのものは変えない（次に開いた時はまたWebGLで試す＝#369 と同じ方針）。
  try {
    setBoard3dActive(false);
  } catch (err) {}
}

// 🔴【続き1130】ハイライトの光が作り直された合図（phase-automation から）。
//   200ms ごとの見回りだけだと、作り直しのたびに最大200msぶん板が遅れる＝光がちらつく。
try {
  document.addEventListener("so7-floor-glow-changed", () => {
    if (isPet3dEnabledSetting()) needsRebuild = true;
  });
} catch (err) {}
let lastFloorCountAt = 0;
let lastFloorCount = -1;
function frame() {
  if (!active) return;
  rafId = requestAnimationFrame(frame);
  // 🔴【続き1130】床の飾りを WebGL 側で描いている印（剥がすルールの当て先）。
  //   ⚠ **ここ（コマの頭）で付ける。** 下の方に置いたら、変化が無いコマは
  //     syncCamera の早期 return で素通りして**一度も付かなかった**（実測）。
  const 立体ペット = isPet3dEnabledSetting();
  document.body.classList.toggle("pet-3d-on", 立体ペット);
  // 🔴【続き1130】**床の飾りが増えた・減ったら作り直す。**
  //   ハイライトの光は render() の後に phase-automation が足すので、
  //   誰も作り直しを頼まない＝**DOMには在るのに板が1枚もできない**（実測で 0/12 だった）。
  //   ⚠ 数えるのは 200ms に1回だけ（毎コマ全部を数えるのは高い）。
  const 今 = performance.now(); // ⚠ 下の t0 はまだ宣言されていない（使うと frame が丸ごと死ぬ＝実測）
  if (立体ペット && 今 - lastFloorCountAt > 200) {
    lastFloorCountAt = 今;
    const tb = getTable();
    const n = tb ? tb.querySelectorAll(PET_FLOOR_SELECTOR).length : 0;
    if (n !== lastFloorCount) { lastFloorCount = n; needsRebuild = true; }
  }
  const t0 = performance.now();
  maybeLogStats();
  frameSeq++;
  const gapMs = lastFrameAt ? t0 - lastFrameAt : 0; // このコマが前のコマから何ms空いたか
  if (lastFrameAt) frameAvgMs = frameAvgMs * 0.9 + (t0 - lastFrameAt) * 0.1;
  lastFrameAt = t0;
  // 【#590/#601】描きたいのに描けていない時間を測り、見えていないならCSS描画へ戻す。
  if (needsDraw && !wantDrawSince) wantDrawSince = t0;
  watchForBlankBoard(t0);
  if (!active) return; // 上で畳まれたら、このコマはここまで
  // 🔴🔴【#992・続き1030】**オープニング（燃える演出）の間は、このコマで何もしない。**
  //   続き846 で止めたのは**板の作り直し**だけで、`syncCamera()`（箱を測る＋計算値を読む）と
  //   追いかけ（refreshTracked）は**毎コマ走り続けていた**。燃える演出は毎コマ SVG を
  //   書き換えるので、箱を1つ測るたびに**画面全体のレイアウト計算をやり直させる**
  //   （強制同期レイアウト）＝実測で燃えている間だけで数秒ぶん。
  //   ⚠ 覆いが外れたら**1回作り直す**（休んでいる間の変化を取り戻す）。markDirty 任せに
  //     しないのは、オープニングが閉じた後に盤面が1つも動かない対局があり得るため。
  if (document.body.classList.contains("opening-screen-active")) {
    オープニング中だった = true;
    return;
  }
  if (オープニング中だった) {
    オープニング中だった = false;
    needsRebuild = true;
    needsDraw = true;
  }
  let rebuiltThisFrame = false;
  if (needsRebuild) {
    rebuild();
    rebuiltThisFrame = true;
    lastRebuildMs = performance.now() - t0;
    rebuildCount++;
    needsDraw = true;
  }
  if (!syncCamera()) return;
  // 【続き677】動いているものを追いかける（作り直しはしない）。
  if (trackedEls.size) {
    if (refreshTracked(getTable())) {
      needsDraw = true;
      needsSort = true;
    }
  }
  if (needsSort) needsDraw = true; // 盤面の変形が変わった（syncCamera）か作り直した（rebuild）
  // 【続き1114】立体ペットを置き直す。動いていればこのコマは描き直す。
  try {
    if (syncPet3d(scene, getScene())) needsDraw = true;
  } catch (err) {
    /* 立体ペットで落ちても盤面は描き続ける */
  }
  sortByDepth();
  // #348: 何も変わっていなければ、前のフレームと同じ絵なので描かない（発熱対策）。
  if (!needsDraw) return;
  needsDraw = false;
  drawsSinceLog++;
  const t1 = performance.now();
  // 【#278】文脈が失われかけていると three.js が投げることがある（実測: iPhoneで
  // "shaderSource must be an instance of WebGLShader" が未捕捉例外として出ていた）。
  // 未捕捉のまま出すと本物のエラーが埋もれるので、ここで受けて復帰の流れに合流させる。
  try {
    renderer.render(scene, camera);
  } catch (err) {
    console.warn("board-3d: 描画に失敗", err?.message || err);
    handleContextLost();
    return;
  }
  wantDrawSince = 0; // 【#590/#601】描けた＝「描きたいのに描けていない」の計測をやめる
  // 【#618/#625】描けたので、ここではじめて CSS 側の絵を引っ込める（上の pendingShowAfterDraw）。
  if (pendingShowAfterDraw) {
    pendingShowAfterDraw = false;
    try { document.body.classList.add("board-3d-on"); } catch (err) {}
  }
  lastDrawMs = lastDrawMs * 0.8 + (performance.now() - t1) * 0.2;
  // 描き終えた。DOM に書かれた変形に追いついたなら、待たせた時間がズレの長さ。
  if (pendingTransformKey !== null) {
    const lag = performance.now() - pendingTransformAt;
    if (lag > worstCamLagMs) {
      worstCamLagMs = lag;
      // いちばん長かった1回について、どういう待たされ方だったかを一緒に控える。
      worstCamLagFrames = frameSeq - pendingTransformFrame;
      worstCamLagGapMs = gapMs;
      worstCamLagRebuilt = rebuiltThisFrame;
    }
    camLagSamples++;
    pendingTransformKey = null;
  }
}

// main.js が #game-table の transform を書いた時に呼ばれる（board-3d-setting.js 経由）。
function noteTransformWritten(key) {
  if (!active) return;
  if (key === pendingTransformKey) return; // 同じ値の書き直しは数えない
  pendingTransformKey = key;
  pendingTransformAt = performance.now();
  pendingTransformFrame = frameSeq;
  needsDraw = true; // 変形が変わったのだから描き直す（#348 の「変化が無ければ描かない」の対象外）
}
// 🔴【続き846】**盤面が全画面ページに覆われているか。**
//   実機（#817・iPhone）の記録では、板の作り直しが **44〜215ms** かかっていて、
//   それが 500ms ごとの保険で**ホーム画面の裏でも**ずっと走っていた。
//   ⚠ クラス（body.full-screen-page-active）だけで決めない——全画面ページが DOM に
//     残ったまま隠れている時に、見えているのに止めてしまう。**画面の真ん中で実際に
//     何が最前面か**を見る（教訓3・4 の家族）。
//   ⚠ 読むのは 500ms に1回だけなので、この当たり判定は費用にならない。
// ⚠ オープニング（#opening-screen）も名簿に残してあるが、**当てにしない**——燃えている間は
//   当たり判定をすり抜ける（下の 覆われているか() の先頭を見ること）。あちらは body の
//   クラスで見ている。この行は、燃えていない間（タイトルを眺めている間）のための控え。
const 全画面ページ =
  "#home-screen, #profile-page, #ranking-page, #codex-page, #my-deck-page, #my-deck-list-page, #opening-screen";
function 覆われているか() {
  try {
    // 🔴🔴【#826・続き852】**オープニングだけは当たり判定で捕まえられない。**
    //   燃えている紙（.opening-start-gate.is-burning）は CSS マスクで真ん中に穴が開き、
    //   WebKit では**マスクで抜けた所は当たり判定からも抜ける**。その下の燃える SVG は
    //   `pointer-events: none`（ui-v2.css）。⇒ 画面の真ん中を見ると canvas まで素通りして
    //   「覆われていない」になる。実機の記録（#826）では、燃えている 3.8秒のあいだ
    //   covered が 1→0 に落ち、その裏で板の作り直し（53ms）が 500ms ごとに走っていた。
    //   ⇒ オープニングは**body のクラスで見る**（あれは閉じるまで必ず付いている）。
    //   ⚠ 他の全画面ページは今までどおり当たり判定で見る——DOM に残ったまま隠れている
    //     ことがあり、クラスだけでは「見えているのに止める」事故が起きる（続き846）。
    if (document.body.classList.contains("opening-screen-active")) return true;
    const c = canvasEl;
    if (!c) return false;
    const g = c.getBoundingClientRect();
    if (g.width < 2 || g.height < 2) return false;
    // 🔴 重なりの列を**上から**見て、canvas に行き着く前に全画面ページが在れば覆い。
    //   ⚠ 「最前面がページか」では足りない——ホームの上にお知らせの札が出ているだけで
    //     『覆われていない』になってしまう（盤面は確かに隠れているのに）。
    const 列 = document.elementsFromPoint(g.x + g.width / 2, g.y + g.height / 2);
    for (const el of 列) {
      if (el === c) return false; // canvas まで来た＝手前に全画面ページは無かった
      if (typeof el.closest === "function" && el.closest(全画面ページ)) return true;
    }
    return false;
  } catch (err) {
    return false; // 判定できないなら今までどおり（止める方へ倒さない）
  }
}
let 覆われていた = false;
let オープニング中だった = false; // 【#992・続き1030】燃えている間は休み、明けたら1回作り直す

function markDirty() {
  // 🔴【続き846】覆われている間は**保険の作り直しをしない**（実機で 44〜215ms／回）。
  //   作り直さなければ描き直しも起きない＝描画の費用も一緒に消える。
  const 覆い = 覆われているか();
  if (覆い) {
    if (!覆われていた) {
      覆われていた = true;
      try { logAction("diag-board3d-covered", { on: 1 }); } catch (err) {}
    }
    return;
  }
  if (覆われていた) {
    // 覆いが外れた。覆われている間の変化を取り戻すため、ここで1回作り直す。
    覆われていた = false;
    try { logAction("diag-board3d-covered", { on: 0 }); } catch (err) {}
  }
  needsRebuild = true;
}

// --- 起動・停止 ----------------------------------------------------------------------
// 【#278】WebGLの文脈（GPUとのつながり）が失われた時の自動復帰。
// ユーザー報告「まだロックエリアバーの一部と盤面のカードの一部がチカチカします」＋
// コンソールに `Context Lost` → 0.09秒後に `Context Restored`。以前は失われた時点で
// **CSS描画へ戻したきり**だったので、GPUが戻ってきても盤面はCSSのままで、iPhoneでは
// その状態のチカチカが再発していた（続き398で入れた保険が、そのまま片道切符になっていた）。
// 戻ってきたら作り直して再開する。失われ続ける端末で無限に往復しないよう回数の上限を設け、
// 上限に達したらCSS描画のまま静かに諦める（＝以前と同じ振る舞い）。
const CONTEXT_LOST_RETRY_MAX = 4;
// 復帰の後、本当に描けたかを確かめるまでの待ち時間。rAFのループと500msの保険が
// 一巡するだけの余裕を見る（#369）。
const RECOVERY_VERIFY_MS = 1800;
let contextLostCount = 0;
let contextRecoveryTimer = null;
// 🔴【続き1086】文脈をいくつ作って、いくつ返したか（次に落ちた報告で読む）。
let ctxMadeCount = 0;
let ctxFreedCount = 0;
let loseContextExtOk = null; // WEBGL_lose_context が使えるか（使えない端末では返せない）
// 🔴🔴【続き1075・2026-12-12】**GPU側の文脈を本当に返す。**
//   報告9件（#974 #976 #977 #986 #990 #1003 #1005 #1013 #1018）は
//   「**勝利演出の時と、縦向きで不具合報告を書いている時だけ**落ちる」。この2つは
//   `setBoard3dSuspended` を呼ぶ**アプリ中でただ2か所**で、どちらもここを通る。
//   🔴 ところが `renderer.dispose()` は three.js 自身の持ち物（プログラム・描画リスト）を
//     捨てるだけで、**WebGL の文脈そのものは返さない**（手元の three r163 の中で
//     `WEBGL_lose_context` を使っているのは `forceContextLoss()` の**1か所だけ**）。
//   ⇒ 畳む／戻すたびに**使われない文脈が1つずつ残る**。板を DOM から外しても、
//     ごみ集めが来るまで文脈は生きている（iOS は特に遅い）。ブラウザは同時に持てる
//     文脈の数に上限があり（Safari で十数個）、超えると**古い方を強制的に落とす**
//     ＝ #976 の記録に「WebGL context lost」が2回出ていた形。そこから作り直しが走り、
//     さらに文脈が増える。**JSのメモリには1バイトも写らない**ので、足あとが
//     「61〜67MBで平ら」なまま死ぬ（#1018）のとも辻褄が合う。
//   ⚠ `forceContextLoss()` は拡張が無い端末では**何もしない**（three 側で null を見ている）
//     ので、使えない端末では今までどおり。
function disposeRenderer() {
  // 🔴🔴【続き1086】**返した回数を数える。** 続き1075 で「文脈を本当に返す」ようにしたが、
  //   `forceContextLoss()` は拡張が無い端末では**何もしない**ので、効いているかどうかは
  //   こちらからは見えない。⇒ 作った数・返した数・拡張が使えるかを計器に出し、
  //   **次に落ちた報告で読めるようにする**（推測で「直った」と言わないため）。
  if (renderer) ctxFreedCount++;
  // 🔴 返すのが先、捨てるのが後（捨ててからだと renderer 越しに返せない）。
  try { releaseGrayWorld(); } catch (err) {} // 【続き1157】死んだ文脈の絵を持ち越さない
  try { renderer?.forceContextLoss?.(); } catch (err) {}
  try { renderer?.dispose?.(); } catch (err) {}
  renderer = null;
  scene = null;
  camera = null;
  rootGroup = null;
  try { canvasEl?.remove(); } catch (err) {}
  canvasEl = null;
  // 🔴【#616】光源の参照も捨てる。残すと、作り直した scene に光源を足さないまま
  //   「もう置いてある」と判断してしまう（上の applyLightRig のコメント参照）。
  lightRig = null;
  hemiLight = keyLight = fillLight = null;
  // GPU側の中身はもう無いので、こちらの持ち物も全部捨てて作り直させる。
  meshByElement.clear();
  shapeMeshByElement.clear();
  solidMeshByElement.clear();
  releasePieceTextures();
  for (const tex of textureCache.values()) { try { tex.dispose(); } catch (err) {} }
  textureCache.clear();
  for (const tex of shapeTextures.values()) { try { tex.dispose(); } catch (err) {} }
  shapeTextures.clear();
  lastShapeSpecs = new Map();
  lastShapeSeen = new Set();
  lastShapeReadAt = 0;
}
// 🔴🔴【続き1086】**文脈（WebGLの土台）は手放さず、重い持ち物だけ返す。**
//   続き683/1054 が「盤面が見えていない間は WebGL ごと畳む」ことにしたのは、
//   **テクスチャと描画バッファで約32MB**をどの計器にも写らないまま抱えていたから。
//   その狙いは正しい（続き1054 で勝利演出の山は 57MB → 24MB に下がった）。
//   🔴 ところが `disposeRenderer()` は文脈ごと捨てるので、戻る時に**作り直し**が走る。
//     ブラウザが同時に持てる文脈の数には上限があり（Safari で十数個）、畳む／戻すを
//     繰り返すと上限に当たって**古い方が強制的に落とされる**（#976 の記録に
//     「WebGL context lost」が2回／#1018 は最後の15秒で2回作り直されていた）。
//     しかも**JSのメモリには1バイトも写らない**ので、足あとが「61〜67MBで平ら」なまま死ぬ。
//   ⇒ **両方を取る**: 重い持ち物（絵の板・形の板・描画バッファ）だけ返し、
//     renderer / scene / camera / rootGroup / canvas は**そのまま取っておく**。
//     戻る時は `ensureRenderer()` が生きている renderer を見つけてそのまま使うので、
//     **文脈の作り直しが1回も起きない**。
//   ⚠ メッシュと材質はここでは触らない——描画を止める所（reconcileBoard3dActive の
//     else 枝）が**既に全部外して material.dispose() まで済ませている**（数えて確認）。
//   ⚠ 描画バッファは `setSize(1, 1)` で縮める。戻す時は syncCamera が
//     「板の大きさが違う」と見て**自動で元に戻す**（1236行）。
function releaseGpuHeavy() {
  if (!renderer) return;
  releasePieceTextures();
  for (const tex of textureCache.values()) { try { tex.dispose(); } catch (err) {} }
  textureCache.clear();
  for (const tex of shapeTextures.values()) { try { tex.dispose(); } catch (err) {} }
  shapeTextures.clear();
  lastShapeSpecs = new Map();
  lastShapeSeen = new Set();
  lastShapeReadAt = 0;
  try { renderer.setPixelRatio(1); renderer.setSize(1, 1, false); } catch (err) {}
  try { renderer.renderLists?.dispose?.(); } catch (err) {}
  lastCameraKey = ""; // 次に戻る時、必ず大きさを測り直させる
  needsDraw = true;
}
function handleContextLost() {
  contextLostCount++;
  try {
    logAction("diag-board3d-context-lost", { count: contextLostCount, willRetry: contextLostCount <= CONTEXT_LOST_RETRY_MAX });
  } catch (err) {}
  console.warn("board-3d: WebGL context lost — 作り直して復帰を試みます (" + contextLostCount + ")");
  try { setBoard3dActive(false); } catch (err) {}
  disposeRenderer();
  if (contextLostCount <= CONTEXT_LOST_RETRY_MAX) scheduleContextRecovery(1200 * contextLostCount);
}
// 【#369・2026-10-06】**「復帰したつもり」で実際には描けていない**ことがある。
// 報告 #369「なんかこんな画面になっちゃってる」は、盤面のカード・駒・山・プレイマットが
// 全部消えて白い枠だけが浮いた画面だった。ログには文脈が失われた記録が1回と復帰の記録が1回。
// つまり復帰は「成功した」ことになっていたのに描けていない。これが致命的なのは、
// **`body.board-3d-on` が戻ると CSS 側が盤面の絵を隠す**（.board-card / .piece-face /
// .stack-top / .lock-area-bar-image / .playmat-bg / .table-background-bg）ためで、
// WebGLが描かない＋CSSも隠される＝**何も見えない盤面**になる。
// このモジュールの元々の意図は「黙って従来のCSS描画へ戻す＝真っ黒な盤面のまま操作不能に
// しない」なので、復帰の後に**本当に描けたか**を確かめ、だめならCSS描画へ戻す。
function verifyRecovery() {
  setTimeout(() => {
    if (!active) return; // 既に他の理由でOFFになっていれば何もしない
    let lost = false;
    try {
      lost = renderer?.getContext?.()?.isContextLost?.() === true;
    } catch (err) {
      lost = true;
    }
    const quads = meshByElement.size + shapeMeshByElement.size;
    if (!lost && quads > 0) return; // ちゃんと描けている
    try {
      logAction("diag-board3d-context-recover-failed", { lost, quads, count: contextLostCount });
    } catch (err) {}
    console.warn("board-3d: 復帰したが描けていないので、CSS描画へ戻します (lost=" + lost + ", quads=" + quads + ")");
    // CSS描画へ戻す＝body.board-3d-on が外れ、盤面の絵が見えるようになる。
    // 設定そのものは変えない（次に開いた時はまたWebGLで試す）。
    try { setBoard3dActive(false); } catch (err) {}
  }, RECOVERY_VERIFY_MS);
}

function scheduleContextRecovery(delayMs) {
  if (contextRecoveryTimer) return;
  contextRecoveryTimer = setTimeout(() => {
    contextRecoveryTimer = null;
    if (active) return; // 既に他の経路で復帰していれば何もしない
    if (!isBoard3dEnabled()) return; // 設定でOFFにされていたら戻さない
    const ok = setBoard3dActive(true);
    try { logAction("diag-board3d-context-recover", { ok, count: contextLostCount }); } catch (err) {}
    if (ok) verifyRecovery();
  }, Math.max(0, delayMs));
}

function ensureRenderer() {
  // 【#369】文脈が失われた renderer を使い回すと、作り直したつもりで何も描けない。
  // 生きているかを確かめ、死んでいたら捨ててから作り直す。
  if (renderer) {
    let dead = false;
    try {
      dead = renderer.getContext?.()?.isContextLost?.() === true;
    } catch (err) {
      dead = true;
    }
    if (!dead) return true;
    disposeRenderer();
  }
  const sceneEl = getScene();
  if (!sceneEl) return false;
  canvasEl = document.createElement("canvas");
  canvasEl.id = "board-3d-canvas";
  // 盤面のDOM（当たり判定用に残す）より手前、UI（ボタン・モーダル）より奥に置く。
  canvasEl.style.cssText =
    "position:absolute; left:0; top:0; pointer-events:none; z-index:0;";
  sceneEl.insertBefore(canvasEl, sceneEl.firstChild);
  try {
    // 【#278】スマホではアンチエイリアスを切る。GPU側に「見えている画面と同じ大きさの絵」を
    // もう1枚（実際にはもっと）余分に持たせる仕組みなので、画像だけで既に48MB使っている
    // iPhoneでは、文脈ごと打ち切られる（Context Lost）一押しになりやすい。板は角ばった
    // 四角なので、切っても縁が少しかたくなる程度で済む。解像度は下げない（#244 のぼやけの
    // 原因になるため）。
    const phone = document.body.classList.contains("is-phone-device");
    renderer = new THREE.WebGLRenderer({ canvas: canvasEl, alpha: true, antialias: !phone, powerPreference: "low-power" });
    ctxMadeCount++;
    // 🔴【続き1086】`forceContextLoss()`（＝続き1075 の直し）が**この端末で本当に効くか**。
    //   拡張が無ければ three 側は何もしないので、返したつもりで文脈が残る。
    try {
      loseContextExtOk = !!renderer.getContext?.()?.getExtension?.("WEBGL_lose_context");
    } catch (err) { loseContextExtOk = null; }
  } catch (err) {
    console.error("board-3d: WebGLRenderer failed", err);
    canvasEl.remove();
    canvasEl = null;
    return false;
  }
  renderer.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera();
  rootGroup = new THREE.Group();
  scene.add(rootGroup);
  applyLightRig(); // 【試作】「盤面に光を当てる」がONなら光源を置く
  // iOSはWebGLの描画を打ち切ることがある（メモリ不足など）。その時は黙って
  // 従来のCSS描画へ戻す——真っ黒な盤面のまま操作不能、という状態を作らない。
  canvasEl.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    // 🔴【続き1075】**こちらから返した板の合図は拾わない。**
    //   `forceContextLoss()` の合図は後のコマで届くので、その時にはもう
    //   この板を使っていない（畳んだ後か、作り直した後）。拾ってしまうと
    //   「文脈が失われた」と数えて**要らない作り直しを予約**し、記録も汚れる。
    //   いま使っている板かどうかで見分ける（時間に頼らない）。
    if (e.currentTarget !== canvasEl) return;
    handleContextLost();
  });
  // 【#278】失われた文脈が戻ってきた時のために、こちらも拾っておく（下の自動復帰の保険）。
  canvasEl.addEventListener("webglcontextrestored", (e) => {
    if (e.currentTarget !== canvasEl) return; // 上と同じ理由
    scheduleContextRecovery(0);
  });
  return true;
}

// 使うかどうかの設定（2026-09-05から既定ON）。iPhone/iPadのチカチカ・強制終了が
// この描画で解消したことを実機で確認できたため、全員に既定で効かせる。うまく描けない端末の
// ために、基本設定「動きが重い・カクつくとき」と管理者モードから切り替えられるようにしてある
// （WebGLを開始できない端末では ensureRenderer が false を返し、自動的に従来のCSS描画のまま
//  になる。描画中に打ち切られた場合も webglcontextlost で自動的に戻る）。
// 🔴【#750・続き803】**検証用の覗き穴**（アプリからは呼ばない）。
//   WebGL が描いた板の大きさは DOM に出ないので、実測が「絵が縦に伸びていないか」を
//   確かめる手段が無かった。要素を渡すと、その板の**横と縦の長さ**を返す。
//   ⚠ 行列の 0列目・1列目の長さ＝板の幅と高さ（PlaneGeometry は 1x1 なので倍率がそのまま）。
export function debugPaintedQuadSize(el) {
  const mesh = meshByElement.get(el);
  if (!mesh) return null;
  const e = mesh.matrix.elements;
  const w = Math.hypot(e[0], e[1], e[2]);
  const h = Math.hypot(e[4], e[5], e[6]);
  return { w, h, ratio: h > 0 ? w / h : 0, visible: mesh.visible };
}

export function setBoard3dEnabled(on) {
  setBoard3dEnabledSetting(!!on);
  return setBoard3dActive(!!on);
}
// 2D表示のON/OFFに追随する（#324）。ONになったら止め、OFFに戻ったら設定に従って再開する。
try {
  onFlatten2dModeChange(() => {
    reconcileBoard3dActive();
  });
} catch (err) {
  /* 監視できなくても、次に設定を触った時に反映される */
}

// 起動時に一度呼ぶ（main.js）。設定がONなら描画を始める。
export function applyStoredBoard3d() {
  if (!isBoard3dEnabled()) return false;
  return setBoard3dActive(true);
}

export function isBoard3dActive() {
  return active;
}

// 【#324・2026-09-07・重要】2D表示の間はWebGL描画を動かさない。
// このファイルは冒頭の説明のとおり「**CSSの3D → WebGL の変換器**」で、CSSがどう映すはずかを
// 計算して同じ絵を描いている。ところが2D表示は style.css で
//   body.diagnostic-flatten-3d .scene { perspective: none; }
//   body.diagnostic-flatten-3d * { transform-style: flat !important; }
// ＝**CSS側が3D合成そのものをやめる**ので、変換元が存在しない。それでも syncCamera() は
// perspective が "none"（parseFloat が NaN）なので既定値の1000を使って**勝手な透視投影**で
// 描き、しかも各要素の変形を preserve-3d 前提で合成するため、盤面まるごとが実際とは別の
// 位置・別の大きさに描かれる。
// 実測（852x393・dpr3・2D表示）: 盤面のDOMは (318,113) 214x200 にあるのに、WebGLは
// (212,42) 約102px幅＝**半分の大きさで左上へずれて**描いていた。プレイマット・カード・駒は
// WebGLが描くのでそちらへ、ロックエリアの枠・各種エフェクト・タップ判定はDOMのままなので
// こちらへ——と**二重の盤面**になり、ユーザー報告#324「ロックエリアの枠のエフェクトなどが
// ずれてます」になっていた。2D表示はもともと「3D合成をやめて軽く・確実に描く」ための表示
// なので、WebGLを止めれば素のCSS描画に戻るだけで失うものは無い。
let board3dDesired = false;
// 🔴【A-1・2026-11-10】**盤面が見えていない間だけ、WebGL描画ごと畳む。**
//   #543 まで「勝利演出の後に落ちる」の報告が6回。続き679 で数え漏れていた量を測ったら、
//   **WebGL のテクスチャ18MB＋描画バッファ14MB＝約32MB**が、どの計器にも写らないまま
//   抱えられていた（`<img>` にも `<canvas>` にも出ない）。
//   勝利演出は FLASH で白が画面を覆い、**勝利モーダルを閉じるまで（＝数分）盤面は見えない**。
//   その間ずっと32MBを握っているのは無駄なので、**捨てて、戻る時に作り直す**。
//   🔴 止めるだけ（setBoard3dActive(false)）では材質を捨てるだけで、**テクスチャと
//     描画バッファは返らない**。GPU側を返すには disposeRenderer() まで要る。
//   ⚠ 畳んでいる間は CSS描画が盤面を描く（＝見た目は同じ絵）。ただし iOS では CSS の
//     3D合成が自前の層を作るので、**実際に返る量は32MBより小さい**（どれだけかは実機でしか
//     分からない）。少なくとも WebGL のテクスチャと描画バッファは確実に返る。
//   ⚠ 作り直しは ensureRenderer() が全部やる（#278 の文脈喪失からの復帰と同じ道なので
//     実績がある）。作り直せなかった時は false が返り、CSS描画のまま静かに続く。
let board3dSuspended = false;
export function setBoard3dSuspended(on) {
  const next = !!on;
  if (next === board3dSuspended) return active;
  board3dSuspended = next;
  const r = reconcileBoard3dActive();
  if (next) {
    // 畳んだ後に GPU側の持ち物を返す（順番が逆だと、作り直し待ちの板が残る）。
    // 🔴🔴【続き1086】**文脈は捨てない**（releaseGpuHeavy の長い説明を参照）。
    //   返る量は disposeRenderer() と同じ（絵の板・形の板・描画バッファ）だが、
    //   戻る時に**文脈の作り直しが起きない**。
    releaseGpuHeavy();
    try { logAction("diag-board3d-suspend", { on: 1 }); } catch (err) {}
  } else {
    try { logAction("diag-board3d-suspend", { on: 0, ok: r ? 1 : 0 }); } catch (err) {}
  }
  return r;
}
export function isBoard3dSuspended() {
  return board3dSuspended;
}


export function setBoard3dActive(on) {
  board3dDesired = !!on;
  return reconcileBoard3dActive();
}

// 「設定でON」かつ「2D表示ではない」時だけ実際に動かす。2D表示の切り替えでも呼ばれる。
function reconcileBoard3dActive() {
  let flat = false;
  try { flat = isFlatten2dMode(); } catch (err) { flat = false; }
  const on = board3dDesired && !flat && !board3dSuspended;
  if (on === active) return active;
  if (on) {
    if (!ensureRenderer()) return false;
    active = true;
    // 🔴【#618/#625・2026-11-14】**「描けてから見せる」。**
    //   `board-3d-on` が付いた瞬間から CSS 側は盤面の絵を剥がすので、WebGL が最初の1コマを
    //   描き終えるまでの数コマは**何も無い盤面**になる。#616 を直すまでは「ずっと真っ暗」
    //   だったものが、直った後は「**一瞬だけ真っ暗**」として残った（報告そのまま）。
    //   ⇒ クラスを付けるのは**最初に描けた後**（下の frame() の描画成功の所）。
    //   ⚠ それまでは今までどおり CSS が盤面を描くので、見た目が欠ける瞬間が無くなる。
    //   ⚠ WebGL の canvas は盤面DOMより奥なので、両方出ている間も二重には見えない。
    pendingShowAfterDraw = true;
    needsRebuild = true;
    needsDraw = true;
    // 【#616】動き始めた直後も画素は見ない（上の BLANK_PIXEL_WARMUP_MS の理由と同じ）。
    //   勝利演出から戻った時（setBoard3dSuspended(false)）もここを通る。
    blackStrikes = 0;
    try { pixelCheckPausedUntil = performance.now() + BLANK_PIXEL_WARMUP_MS; } catch (err) {}
    unsubscribe = subscribe(() => markDirty());
    window.addEventListener("resize", markDirty);
    // 【#297】盤面のDOMを描き直した合図（main.js の render()）を受け取る。状態が変わらない
    // 描き直し（駒の着地で隠していた駒を戻す等）も、次のフレームで必ず作り直されるようになる。
    setBoard3dInvalidator(markDirty);
    setBoard3dTransformNoter(noteTransformWritten);
    // 【#301/#302】演出が実物を見せた瞬間に、その場で描き直せるようにする（上の flushNow）。
    setBoard3dFlusher(flushNow);
    // 【続き677】動いているものを毎コマ追いかける口を開ける（main.js から trackBoard3dAnim で呼ぶ）。
    setBoard3dAnimTracker(trackAnimElement);
    // 【試作 2026-09-29】「盤面に光を当てる」を切り替えたら、材質は板ごとに作って**使い回して
    // いる**ので、全部捨てて作り直させる（次の rebuild() で makeQuadMaterial が新しい材質を
    // 作る）。光源も足し外しする。
    setBoard3dLitChangeHandler(() => {
      try {
        for (const mesh of allMeshes()) {
          rootGroup?.remove(mesh);
          mesh.material.dispose();
        }
      } catch (err) { /* 作り直しの途中で落ちても、描画が止まるだけにはしない */ }
      meshByElement.clear();
      shapeMeshByElement.clear();
      solidMeshByElement.clear(); // 【続き1163】
      jewelMeshByElement.clear(); // 【続き677】こちらも捨てたので表から外す（忘れると空の表が残る）
      applyLightRig();
      needsRebuild = true;
      flushNow();
    });
    // 光の強さ・向きだけの変更（つまみ）。材質はそのままで良いので軽い。
    setBoard3dLightChangeHandler(() => {
      updateLightRig();
      flushNow();
    });
    // 保険: 状態変更を伴わない見た目の変化（管理者モードのスライダー等）にも追随する。
    rebuildTimer = setInterval(markDirty, 500);
    rafId = requestAnimationFrame(frame);
  } else {
    active = false;
    pendingShowAfterDraw = false; // 【#618/#625】待ちを残さない
    document.body.classList.remove("board-3d-on");
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    clearInterval(rebuildTimer);
    rebuildTimer = null;
    window.removeEventListener("resize", markDirty);
    setBoard3dInvalidator(null);
    setBoard3dTransformNoter(null);
    setBoard3dFlusher(null);
    setBoard3dAnimTracker(null);
    unsubscribe?.();
    unsubscribe = null;
    // 【#278】文脈が失われた後にもここを通る（handleContextLost）ので、GPU側の後片付けは
    // 全部 try で包む——失敗しても「CSS描画へ戻す」ところまでは必ず終わらせる。
    try {
      for (const mesh of allMeshes()) {
        rootGroup?.remove(mesh);
        mesh.material.dispose();
      }
    } catch (err) {}
    meshByElement.clear();
    shapeMeshByElement.clear();
    solidMeshByElement.clear(); // 【続き1163】
    releasePieceTextures();
    jewelMeshByElement.clear(); // 【続き677】
    trackedEls.clear(); // 追いかけ途中で止まっても残さない
    // 【続き1114】立体ペットをしまい、隠していた平面のペットを出し直す。
    try { releasePet3d(); } catch (err) {}
    try { releaseGrayWorld(); } catch (err) {}
    lastStatsLogAt = 0;
    try { if (renderer) renderer.clear(); } catch (err) {}
  }
  return active;
}

// 描画中の枚数など（管理者モードの表示・不具合報告用）。
// 🔴【#543・2026-11-10】**WebGL が抱えている量**を墜落の控えへ。
//   勝利演出の後に落ちる報告が6回目で、数えている量（画像・canvas）は下がり続けている
//   のに落ちる。**GPU 側のテクスチャは `<img>` にも `<canvas>` にも写らない**ので、
//   まだ一度も数えていない。three.js の info から枚数を、キャッシュしている絵から
//   「幅×高さ×4」を見積もる（#223 と同じ数え方）。
export function getBoard3dMemoryInfo() {
  // 🔴【続き1086】畳んでいる間も、文脈の数だけは出す（落ちた報告で読むため）。
  //   ⚠ `active` の意味は変えない（今までどおり「描いているか」）。
  const ctx = { ctxMade: ctxMadeCount, ctxFreed: ctxFreedCount, loseExt: loseContextExtOk === null ? null : (loseContextExtOk ? 1 : 0) };
  if (!renderer || !active) return { active: 0, ...ctx };
  // 🔴【続き940】**絵の板と形の板を分けて数える。** texMB は両方の合計なので、
  //   墜落の報告に 29MB と出ても「どちらが大きいのか」が読めず、**2回取り違えた**
  //   （①上限が効いていないと誤読 ②形の板は小さいと誤読）。
  //   ⚠ 上限の掛け方も別物: 絵の板は MB で、形の板は**枚数**で切っている。
  //     分けて出せば、次の報告でどちらの上限が足りていないかが名指しになる。
  let texPx = 0;
  let imgPx = 0;
  let shapePx = 0;
  const 量 = (t) => {
    const im = t?.image;
    const w = im?.width || im?.naturalWidth || 0;
    const h = im?.height || im?.naturalHeight || 0;
    return w && h ? w * h * 4 : 0;
  };
  for (const t of textureCache.values()) imgPx += 量(t);
  for (const t of shapeTextures.values()) shapePx += 量(t);
  imgPx += getPieceSolidInfo().textureBytes; // 【続き1163】駒の絵（彫りの深さ込み）
  texPx = imgPx + shapePx;
  const info = renderer.info || {};
  return {
    active: 1,
    tex: info.memory?.textures ?? 0,
    geo: info.memory?.geometries ?? 0,
    prog: info.programs?.length ?? 0,
    texMB: Math.round(texPx / 1048576),
    imgTexMB: Math.round((imgPx / 1048576) * 10) / 10,
    imgTexN: textureCache.size,
    shapeTexMB: Math.round((shapePx / 1048576) * 10) / 10,
    shapeTexN: shapeTextures.size,
    bufMB: Math.round(((renderer.domElement?.width || 0) * (renderer.domElement?.height || 0) * 4) / 1048576),
    ...ctx, // 【続き1086】文脈をいくつ作って、いくつ返したか
  };
}

// 【#590 / #601 / #614「盤面（画面）が真っ暗」】3回とも**板もテクスチャもあり、canvas も健康で、
//   描画も速い**のに真っ暗、という同じ形だった。読める数字が全部「正常」なので決められない。
//   ⇒ 🔴 **canvas の画素そのものを読む**（続き622「時間が測れない時は、決まった値で語る」）。
//   ⚠ preserveDrawingBuffer: false なので**コマが終わると中身が消える**（続き677 で踏んだ）。
//     だから「その場で1回描いてから」読む。
//   ⚠ 全画素を読むと 23MB 動かすことになるので、**25点だけ**読む（#441 の教訓）。
export function probeBoard3dPixels() {
  try {
    if (!active || board3dSuspended || !renderer || !scene || !camera) return null;
    const gl = renderer.getContext?.();
    if (!gl || gl.isContextLost?.() === true) return { 読めた: false, 理由: "文脈が無い" };
    renderer.render(scene, camera);
    const W = renderer.domElement.width;
    const H = renderer.domElement.height;
    if (!W || !H) return { 読めた: false, 理由: "画素が0" };
    const px = new Uint8Array(4);
    let 標本 = 0;
    let 色あり = 0;
    let 最大 = 0;
    let 合計 = 0;
    for (let iy = 1; iy <= 5; iy++) {
      for (let ix = 1; ix <= 5; ix++) {
        gl.readPixels(Math.floor((W * ix) / 6), Math.floor((H * iy) / 6), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const v = Math.max(px[0], px[1], px[2]);
        標本 += 1;
        合計 += v;
        if (v > 最大) 最大 = v;
        if (v > 12 && px[3] > 12) 色あり += 1;
      }
    }
    return { 読めた: true, 標本, 色あり, 最大, 平均: Math.round(合計 / Math.max(1, 標本)) };
  } catch (err) {
    return { 読めた: false, 理由: String(err).slice(0, 60) };
  }
}
export function getBoard3dStats() {
  return {
    active,
    suspended: board3dSuspended, // 【#590】勝利演出の間だけ畳む（続き683）。戻し損ねていないか
    // 【#590/#601】真っ暗の切り分け用。canvasOk が null 以外なら「WebGLは持っているが
    //   画面に出ていない」が確定する（#601 はここが読めずに決められなかった）。
    canvasOk: canvasHealth(),
    wantDrawMs: wantDrawSince ? Math.round(performance.now() - wantDrawSince) : 0,
    quads: meshByElement.size + shapeMeshByElement.size,
    shapes: shapeMeshByElement.size,
    // 【続き677】宝石の立体の数と、1つあたりのファセット数、いま追いかけているものの数。
    jewels: jewelMeshByElement.size,
    jewelFacets: jewelMeshByElement.size ? getJewelFacetCount() : 0,
    tracking: trackedEls.size,
    tinted: allMeshes().filter((m) => m.material.color.getHex() !== 0xffffff).length,
    textures: textureCache.size + shapeTextures.size,
    // 内訳（#262の切り分け用）。texShape が上限48に張り付き texEvicted が増え続けるなら、
    // テクスチャの作り直しが止まっていない＝チカチカの原因として濃厚。
    texImg: textureCache.size,
    texShape: shapeTextures.size,
    texEvicted: shapeTextureEvictions,
    texImgEvicted: imageTextureEvictions, // 【続き752】絵のテクスチャを捨てた回数
    texNewColor: shapeTextureNewColorOnly,
    texNewGeom: shapeTextureNewGeom,
    rebuildMs: +lastRebuildMs.toFixed(1),
    rebuilds: rebuildCount,
    drawMs: +lastDrawMs.toFixed(2),
    frameMs: +frameAvgMs.toFixed(1),
  };
}

// --- 検証用 --------------------------------------------------------------------------
// 指定の要素をWebGL側で描いている板の「画面上の四隅」を返す。DOM の
// getBoundingClientRect と突き合わせて、投影がCSSと一致しているかを実測で確かめるためのもの
// （このプロジェクトの他の3D関連と同じく、理屈で合わせずに必ず数値で確認する）。
export function debugProjectElement(el) {
  const mesh = meshByElement.get(el);
  const sceneEl = getScene();
  if (!mesh || !sceneEl || !camera) return null;
  camera.updateMatrixWorld(true);
  rootGroup.updateMatrixWorld(true);
  const W = sceneEl.clientWidth;
  const H = sceneEl.clientHeight;
  const world = new THREE.Matrix4().multiplyMatrices(rootGroup.matrix, mesh.matrix);
  const mvp = new THREE.Matrix4()
    .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    .multiply(world);
  const pts = [];
  for (const [x, y] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
    const v = new THREE.Vector4(x, y, 0, 1).applyMatrix4(mvp);
    pts.push([((v.x / v.w) * 0.5 + 0.5) * W, (-(v.y / v.w) * 0.5 + 0.5) * H]);
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const r = sceneEl.getBoundingClientRect();
  return {
    // 画面座標（getBoundingClientRect と同じ基準）へ直して返す。
    left: Math.min(...xs) + r.left,
    right: Math.max(...xs) + r.left,
    top: Math.min(...ys) + r.top,
    bottom: Math.max(...ys) + r.top,
  };
}

// 検証用: その要素を描いている板の「描く順番」（大きいほど手前）。#241（駒がカードに
// 隠れる）のように重なり順が問題になった時、目で見て判断せず数値で確かめるために使う。
// 【続き1114】立体ペットが本当に描かれる所に居るか測る（見えない時の切り分け用）。
export function debugPet3dProbe() {
  if (!scene || !camera) return { scene: false };
  const g = scene.children.find((c) => c.userData && c.userData.pet3d);
  if (!g) return { scene: true, group: false, sceneChildren: scene.children.length };
  const mesh = g.children[0] && g.children[0].children[0];
  if (!mesh) return { scene: true, group: true, mesh: false };
  mesh.updateWorldMatrix(true, false);
  const v = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
  const ndc = v.clone().project(camera);
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  return {
    scene: true, group: true, mesh: true,
    visible: mesh.visible, groupVisible: g.visible,
    world: { x: Math.round(v.x), y: Math.round(v.y), z: Math.round(v.z) },
    ndc: { x: +ndc.x.toFixed(3), y: +ndc.y.toFixed(3), z: +ndc.z.toFixed(3) },
    hasMap: !!mesh.material.map,
    matType: mesh.material.type,
    renderOrder: mesh.renderOrder,
    frustumCulled: mesh.frustumCulled,
    radius: Math.round(mesh.geometry.boundingSphere.radius * 100) / 100,
    camZ: Math.round(camera.position.z),
    info: { calls: renderer.info.render.calls, tris: renderer.info.render.triangles },
    sceneChildren: scene.children.length,
    板: (() => {
      const b = rootGroup && rootGroup.children[0];
      if (!b || !b.material) return null;
      return { type: b.material.type, depthTest: b.material.depthTest, depthWrite: b.material.depthWrite, transparent: b.material.transparent, renderOrder: b.renderOrder };
    })(),
    sortObjects: renderer.sortObjects,
  };
}

// 【続き1115】立体ペットの材質を取り出す（画素で不透明かを測るため）。
export function debugPet3dMaterial() {
  if (!scene) return null;
  const g = scene.children.find((c) => c.userData && c.userData.pet3d);
  const mesh = g && g.children[0] && g.children[0].children[0];
  return mesh ? mesh.material : null;
}

// 【#1052・続き1127】立体ペットの入れ物を取り出す（台で**止めてから**、居る時と
//   居ない時の絵を比べるため。「透けているか」は面積や矩形では測れない＝続き1126 の教訓）。
export function debugPet3dGroup() {
  if (!scene) return null;
  return scene.children.find((c) => c.userData && c.userData.pet3d) || null;
}

export function debugShapeKeys() {
  return [...shapeTextures.keys()];
}

// 検証用【続き752】**絵のテクスチャの内訳を1枚ずつ名指しする。**
//   墜落11件の控えでは、いちばん重いのが WebGL のテクスチャだった（#579 で 62MB・#663 で 46MB。
//   画像36MB・canvas24MB より大きい）。合計だけ見ても「どの絵が積もっているか」が分からないので、
//   1枚ずつ url と寸法を返す。読むだけで何も変えない。
export function debugImageTextures() {
  // いまどれかの板が実際に貼っているテクスチャ（同一性で見る。url の文字列では
  // 「同じ絵を別の上限で」掴んでいる分を取り違える）。
  const 使用中 = new Set();
  for (const m of allMeshes()) if (m?.material?.map) 使用中.add(m.material.map);
  const out = [];
  for (const [key, t] of textureCache) {
    const im = t?.image;
    const w = im?.width || im?.naturalWidth || 0;
    const h = im?.height || im?.naturalHeight || 0;
    out.push({ key, w, h, mb: Math.round((w * h * 4 / 1048576) * 100) / 100, inUse: 使用中.has(t) });
  }
  return out;
}

export function debugRenderOrder(el) {
  const mesh = meshByElement.get(el);
  return mesh ? mesh.renderOrder : null;
}

// 検証用: その要素の「絵の板」と「形の板」がどう描かれているか（重なり順・色・不透明度）。
export function debugMeshInfo(el) {
  const one = (mesh) =>
    mesh
      ? {
          renderOrder: mesh.renderOrder,
          color: "#" + mesh.material.color.getHexString(),
          opacity: +mesh.material.opacity.toFixed(3),
          visible: mesh.visible,
          domIndex: mesh.userData.domIndex,
          z: +(mesh.matrix.elements[14]).toFixed(2),
          // 並べ替えに実際に使っている値（ワールド座標での板の中心のZ）。上の z は板の
          // ローカル行列の平行移動成分で、盤面の傾き（rootGroup）が入っていない別物なので、
          // 描画順を調べる時はこちらを見ること。
          worldZ: (() => {
            const w = new THREE.Matrix4().multiplyMatrices(rootGroup.matrix, mesh.matrix);
            const c = new THREE.Vector3(0, 0, 0).applyMatrix4(w);
            return +c.z.toFixed(2);
          })(),
        }
      : null;
  return { image: one(meshByElement.get(el)), shape: one(shapeMeshByElement.get(el)) };
}

// 【続き677】検証用: 宝石の立体がどこに置かれているか。
// 🔴 「毎コマ追いかけているか」を**行列の数字で**確かめるためのもの。見た目では
//    「動いていない」と「毎秒3回しか動いていない」が区別できない（#381 でそれを3回読み違えた）。
export function debugJewelMeshInfo(pieceEl) {
  const mesh = jewelMeshByElement.get(pieceEl);
  if (!mesh) return null;
  const e = mesh.matrix.elements;
  return {
    renderOrder: mesh.renderOrder,
    visible: mesh.visible,
    opacity: +mesh.material.opacity.toFixed(3),
    // 盤面（#game-table）のローカル座標での置き場所と大きさ。追いかけているかはここを見る。
    x: +e[12].toFixed(2),
    y: +e[13].toFixed(2),
    z: +e[14].toFixed(2),
    w: +e[0].toFixed(2),
    h: +e[5].toFixed(2),
    hz: +e[10].toFixed(2),
    sortZ: +(mesh.userData.sortZ ?? 0).toFixed(2),
    side: mesh.material.side === THREE.BackSide ? "back" : mesh.material.side === THREE.FrontSide ? "front" : "double",
    faces: mesh.geometry.getAttribute("position").count / 3,
    tracking: trackedEls.has(pieceEl),
  };
}

// 【#543】このファイルが読み込まれた時点で計器を登録しておく（描画がOFFでも active:0 を返す）。
try {
  registerBlackboxProbe("gl", getBoard3dMemoryInfo);
} catch (err) {
  /* 計器が登録できなくても描画は続ける */
}
