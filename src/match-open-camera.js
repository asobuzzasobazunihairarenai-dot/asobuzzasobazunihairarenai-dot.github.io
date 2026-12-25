// 🔴【続き1099】**対戦開始の見せ場（カメラ）。** ユーザー要望 2026-12-17
//   「盤面中央の直上の上空から真下に向かってカメラを移動させ、盤面を突き抜け、その後、
//    盤面の中心にアングルを固定してカメラが円周上を移動する感じはどう？」
//   ⇒ 案を4つ出して、ユーザー判断は「**1番と2番のハイブリッド**」＝
//     「降りて一周する」動きの途中で、**手前に来た席が順に光る**形。
//
// 🔴 作る前に数えた: 対戦開始で起きるのは ①「今回のメンバー」紹介 ②ファーストカードが
//   各席へ飛ぶ ③49枚を配る ④スタートプレイヤー発表 の4つで、**カメラは一度も動かない**
//   （cinematic-camera の寄りは接触・ロック・ゲート侵攻・7色目などの決め所だけ）。
//   ここは空白地帯なので、既存の演出と喧嘩しない。
//
// 🔴 **「盤面を突き抜ける」はそのままでは出せない**——盤面の裏side は**どこにも描かれていない**
//   （WebGL が描くのは盤面の表の絵だけで、枠線・文字は DOM）。突き抜けた先は何も無い空間に
//   なるので、**突き抜ける瞬間を白い光で飛ばす**形にした（ユーザーへ説明済み）。
//
// ⚠ **葉**（import は cinematic-camera / motion-prefs / tablet-2d-mode / anim-gate の4本だけで、
//   どれも import を持たない側）。席の位置は **DOM から実物を読む**（席→画面の辺の対応は
//   オンラインでは回るので、board-layout の計算を書き写すと必ずズレる＝実物から取る）。
import { cameraTo, cameraHome, cinematicAllows, getCinematicCamera } from "./cinematic-camera.js";
import { isArrivalEffectDisabled } from "./motion-prefs.js";
import { isFlatten2dMode } from "./tablet-2d-mode.js";
import { beginBoardAnimation, endBoardAnimation } from "./anim-gate.js";

// 盤面を真上から見た時、その辺が**手前（南）に来る**ための回り（度）。
// rotateZ は負で反時計回り＝西(left)が手前へ来る＝座席の時計回り A→B→C→D と一致する。
const SPIN_BY_SIDE = { bottom: 0, left: -90, top: -180, right: -270 };
const 辺の順 = ["bottom", "left", "top", "right"];

// ⚠ 実測したら、ここの合計より**画面での長さの方が長くなる**（cameraTo は rAF で進むので、
//   配布演出の直後など描画が混んでいる時は1コマが伸びる）。だから**短めに置いてある**。
const 拍 = {
  降下: 620, // 真上の引きから、盤面すれすれまで一気に降りる
  光: 200, // 突き抜ける瞬間（白く飛ばす）
  起こす: 420, // 傾きが普段の見え方へ戻る
  一辺: 460, // 1つの辺を回る
  間: 200, // 席が光ってから次へ回り出すまで
  戻る: 320, // 定位置へ
};
const 真上の引き = 0.78; // 盤面全体が小さく見える所から始める
const 降下の寄り = 2.6; // 盤面すれすれ
// 🔴【続き1102・ユーザー要望 2026-12-17】「**もっとローアングルできますか？ あとその時
//   アバターも写ってたいかも！**」
//   ・ローアングル … `tilt` は CSS の `--table-tilt`（既定 42度）への**足し算**なので、
//     プラスにするほど盤面が寝て、**真横に近い目線**になる。42 + 22 = **64度**。
//     ⚠ 深くしすぎると盤面が線に潰れてカードが読めなくなる（90度で真横）。
//   ・アバター … 席のアバターは**盤面の子**なので、寄ったままだと画面の外へ出る。
//     一周している間だけ少し引いて、手前に来た席まで画面に入れる。
const 回る時の寄り = 1.04; // 一周している間の寄り（席まで画面に入る所まで引く）
const 回る時の伏せ = 22; // 既定の傾き（42度）に足す角度＝ローアングル

let 走っている = false;

function 既定の傾き() {
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--table-tilt"));
  return Number.isFinite(v) ? v : 42;
}

// その辺に**人が座っているか**を DOM から読む（席→画面の辺の対応はオンラインでは
// 回るので、board-layout の計算を書き写すと必ずズレる＝実物から取る）。
// 🔴🔴 **数えて2回つまずいた所。**
//   ① アバターの `data-player` で引こうとしたら、**手前（自分）の席のアバターだけ
//      それを持っていない**ので手前が落ちた。
//   ② 名前ラベルで引き直したら、**手前の `.zone-bottom.player-zone` は中身が空**
//      だった（実測: 子要素0個。自分の名前・アバター・手札はそこには描かれない）。
//   ⇒ **手前は常に「人が居る」として扱う**（画面は必ず自分が手前に来るよう回る）。
//     手前で光るのはロックエリアだけになるが、**自分の陣地が光る**のは筋が通る。
function 席の居る辺() {
  const 表 = {};
  for (const side of 辺の順) {
    if (side === "bottom") {
      表[side] = true;
      continue;
    }
    const zone = document.querySelector(`.zone-${side}.player-zone`);
    if (zone?.querySelector(".label")?.textContent?.trim()) 表[side] = true;
  }
  return 表;
}

// ⚠ **毎回探し直す**（render() が走ると要素は作り直されるので、控えた参照は死ぬ）。
function 光らせる(side) {
  消す();
  for (const el of document.querySelectorAll(`.zone-${side}.player-zone, .lock-area.lock-${side}, .opp-stand[data-side="${side}"]`)) {
    el.classList.add("is-match-open-spot");
  }
}

function 消す() {
  for (const el of document.querySelectorAll(".is-match-open-spot")) el.classList.remove("is-match-open-spot");
}

function 白く飛ばす(ms) {
  const el = document.createElement("div");
  el.className = "match-open-flash";
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add("is-on"));
  setTimeout(() => el.remove(), ms + 400);
}

// 対戦開始の見せ場を1回だけ再生する。出せない場面では**何もせずすぐ返る**（対局は止めない）。
export async function playMatchOpenCamera() {
  if (走っている) return;
  // ⚠ 出さない場面: 演出オフ／動きを控える設定／平面表示（3Dの回転をどれも当てていないので
  //   回しても何も起きない）／盤面がまだ無い。
  // 🔴🔴【続き1101】**合言葉は単数形の "highlight"。** 設定のレベル名が "highlights"（複数形）
  //   なので取り違えて複数形で呼んでいたら、**既定のレベルでは常に false**＝ほとんどの人に
  //   1度も出ていなかった（ユーザー報告「段位戦やってみたけど、でなかった」）。
  //   ⚠ 他の13か所は全部 "highlight"。**検査（tools/check-cinematic-allows.mjs）で見張る。**
  if (!cinematicAllows("highlight")) return;
  if (isArrivalEffectDisabled()) return;
  try {
    if (isFlatten2dMode()) return;
  } catch (e) {
    /* 読めない時は出す（今までどおりに倒す） */
  }
  if (!document.getElementById("game-table")) return;

  走っている = true;
  beginBoardAnimation();
  try {
    const 傾き = 既定の傾き();
    const 席 = 席の居る辺();

    // 拍1: 真上から見た平面図（傾きを打ち消す）＋引き。瞬時に当てる。
    await cameraTo({ tilt: -傾き, zoom: 真上の引き, spin: 0, yaw: 0, panX: 0, panY: 0 }, 0);
    // 拍2: 盤面すれすれまで一気に降りる。
    await cameraTo({ zoom: 降下の寄り }, 拍.降下);
    // 拍3: 突き抜ける瞬間（盤面の裏は描かれていないので、光で飛ばす）。
    白く飛ばす(拍.光);
    await new Promise((r) => setTimeout(r, 拍.光));
    // 拍4: 盤面を起こして**ローアングル**へ（普段より寝かせた、真横に近い目線）。
    await cameraTo({ zoom: 回る時の寄り, tilt: 回る時の伏せ }, 拍.起こす);

    // 拍5: 盤面の中心を向いたまま一周する。手前に来た辺に席が居れば、その席が光る。
    for (const side of 辺の順) {
      if (side !== "bottom") await cameraTo({ spin: SPIN_BY_SIDE[side] }, 拍.一辺);
      if (席[side]) 光らせる(side);
      await new Promise((r) => setTimeout(r, 席[side] ? 拍.間 : 60));
    }
    // 一周を閉じる（-360 は見た目が 0 と同じなので、回し切ってから値だけ 0 に戻す）。
    // ⚠ ここで **tilt も 0 に戻す**（ローアングルのまま終わると盤面が寝たままになる）。
    await cameraTo({ spin: -360, zoom: 1, tilt: 0 }, 拍.一辺);
    消す();
    await cameraTo({ spin: 0 }, 0);
  } catch (err) {
    /* 見せ場が転んでも対局は止めない */
  } finally {
    消す();
    走っている = false;
    endBoardAnimation();
    // 🔴 どこで転んでも**必ず定位置へ戻す**（途中の値のまま残ると盤面が傾いたままになる）。
    try {
      if (getCinematicCamera) await cameraHome(拍.戻る);
    } catch (e) {
      /* 戻せなくても対局は続く */
    }
  }
}
