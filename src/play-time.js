// 遊んだ時間を数える葉。
//
// 🔴【続き1073・2026-12-12】ユーザー要望「マイページに『総プレイ時間』の項目入れませんか？
//   なおその場合**画面を放置している時間は除きます**」。判断は「アカウントに貯める／放置は3分」。
//
// 決めたこと（作る前に数えた）:
//   ・🔴 **数えるのはこちら（画面）側。** サーバーの last_seen_at の差分で数えると、
//     **開きっぱなしの放置が全部プレイ時間になる**（要望と逆）。
//   ・🔴 **送る道は増やさない。** ログイン中は**すでに2分おきに**「まだ見ています」の合図を
//     送っている（online.js の touchPresence）。そこへ「この間に何秒遊んだか」を相乗りさせる。
//   ・🔴 **まだ送れていない端数は端末に残す**ので、タブを閉じても次に開いた時に送られる。
//
// ⚠ ここは **import を1つも持たない葉**（通信も DOM の組み立ても持たない）。
//   そうしておくと、送る側（online.js）と出す側（my-page.js）の両方から安心して使える。

const 控えの鍵 = "so7-play-seconds-pending";
const 放置とみなす = 3 * 60 * 1000; // ユーザー判断（続き1073）
const 刻みの間隔 = 10000;
// ⚠ 1回の刻みで足せる上限。端末が眠っていた間（画面を閉じていた等）の実時間を
//   そのまま足さないための歯止め。刻みの間隔より少しだけ大きくしてある。
const ひと刻みの上限 = 20000;
// ⚠ 送れないまま貯まり続けないよう上限を置く（12時間）。ここに当たるのは
//   「ずっとログインしていない」「ずっと通信に失敗している」時だけ。
const 控えの上限 = 12 * 60 * 60;

let 最後に触った = Date.now();
let 前の時刻 = Date.now();
let 端数ms = 0;
let 刻み = null;
let 始めた = false;

function 読む() {
  try {
    const v = Number(localStorage.getItem(控えの鍵));
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  } catch (err) {
    return 0; // localStorage が使えない端末でも、遊べなくはならない
  }
}

function 書く(秒) {
  try {
    const n = Math.max(0, Math.min(控えの上限, Math.floor(秒)));
    if (n > 0) localStorage.setItem(控えの鍵, String(n));
    else localStorage.removeItem(控えの鍵);
  } catch (err) {
    /* 覚えられなくても遊べる */
  }
}

/** いま「遊んでいる」か。画面が前面にあって、直近3分以内に触っている時だけ数える。 */
function 遊んでいるか(いま) {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return false;
  return いま - 最後に触った < 放置とみなす;
}

function 触った() {
  最後に触った = Date.now();
}

function ひと刻み() {
  const いま = Date.now();
  const 経った = Math.min(Math.max(0, いま - 前の時刻), ひと刻みの上限);
  前の時刻 = いま;
  if (!遊んでいるか(いま)) return;
  端数ms += 経った;
  if (端数ms < 1000) return;
  const 足す = Math.floor(端数ms / 1000);
  端数ms -= 足す * 1000;
  書く(読む() + 足す);
}

/** 数え始める（2回呼んでも1つだけ）。 */
export function startPlayTimeTracking() {
  if (始めた || typeof document === "undefined") return;
  始めた = true;
  最後に触った = Date.now();
  前の時刻 = Date.now();
  for (const 名 of ["pointerdown", "keydown", "wheel", "touchstart"]) {
    document.addEventListener(名, 触った, { passive: true, capture: true });
  }
  // ⚠ 戻ってきた瞬間を「触った」とは数えない（戻しただけで放置が続くこともある）。
  //   ただし**時計は合わせ直す**——裏に回っていた間の実時間を後から足さないため。
  document.addEventListener("visibilitychange", () => {
    前の時刻 = Date.now();
    端数ms = 0;
  });
  刻み = setInterval(ひと刻み, 刻みの間隔);
}

/** まだ送っていない秒を取り出す（取り出したぶんは控えから消える）。 */
export function takePendingPlaySeconds() {
  const n = 読む();
  if (n > 0) 書く(0);
  return n;
}

/** 送れなかったぶんを控えへ戻す。 */
export function putBackPlaySeconds(秒) {
  const n = Math.floor(Number(秒) || 0);
  if (n > 0) 書く(読む() + n);
}

/** いま控えにある秒（表示を少しだけ新しく見せるために使う）。 */
export function getPendingPlaySeconds() {
  return 読む();
}

/** 試験用: 数えるのをやめる。 */
export function stopPlayTimeTracking() {
  if (刻み) clearInterval(刻み);
  刻み = null;
  始めた = false;
}
