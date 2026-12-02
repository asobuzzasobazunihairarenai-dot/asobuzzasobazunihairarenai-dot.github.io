// 🔴【#921・続き947】通信が切れている間、**静かに知らせる**部品。
//
// 【なぜ要るか】報告 #921「種まきでごめんなさいを取ったら反映されず自分の手札だけ持って
//   いかれた。その後、ハンドフェイズのスキップボタンが押せなくなった」を調べたら、
//   **カードの処理は①も②も正しく行われていた**（ただし 60秒・99秒 遅れて）。壊れていたのは
//   通信の方で、realtime が CHANNEL_ERROR を出してから **92秒間、盤面が1度も更新されなかった**。
//   ところが当時のコードは **CHANNEL_ERROR をログに書くだけ**（online.js にそう書いてあった
//   ——「挙動は変えない」）＝**画面は99秒ものあいだ無言**で、遊ぶ人から見れば
//   「アプリが壊れた」としか見えない。
//   ⚠ その間ボタンが出ないのは**仕様どおり**（効果の処理中はフェイズを進めさせない＝#892）。
//     直すべきは「**なぜ止まっているのかを言わないこと**」の方。
//
// 【決まり】
//   ・🔴 **すぐには出さない**（既定 6秒）。一瞬の揺らぎで出ると、かえって不安にさせるだけ。
//   ・⚠ **CLOSED では出さない**——部屋を出る時の正常な終了でも来るため。
//     見るのは **CHANNEL_ERROR と TIMED_OUT** だけ。
//   ・⚠ **指を食べない**（pointer-events: none）。知らせるだけで、操作は一切妨げない。
//   ・🔴 つながったら「**つながりました**」を一瞬だけ出す。**出しっぱなしの不安を閉じる**。
//     ⚠ ただし**警告を出していた時だけ**（最初に繋がった時に毎回出てもうるさいだけ）。
//   ・⚠ 置き場所は**画面の下の中央**。上の中央は `#turn-hint-bar` が使っている（続き941）。
//
// ⚠ これは**葉**（ui-text.js しか読まない）。online.js から呼ばれる側で、呼び返さない。
import { t } from "./ui-text.js";

// 出すまでの待ち。短い揺らぎで出さないための間。
const 出すまでms = 6000;
// つながった時の「つながりました」を出しておく長さ。
const 復帰の表示ms = 2200;

let 箱 = null;
let 出すタイマー = null;
let 消すタイマー = null;
let 出している = false;

function 作る() {
  if (箱 && 箱.isConnected) return 箱;
  箱 = document.createElement("div");
  箱.id = "connection-notice";
  // ⚠ 読み上げには出す（画面を見ていない人にも伝わるように）。
  箱.setAttribute("role", "status");
  箱.setAttribute("aria-live", "polite");
  document.body.appendChild(箱);
  return 箱;
}

function 書く(文, 種類) {
  const el = 作る();
  el.textContent = 文;
  el.dataset.kind = 種類; // "warn" / "ok"（色はCSSが決める）
  // ⚠ 付けた瞬間に出すと、ブラウザが「出る前の状態」を描かずに飛ばすことがある
  //   （既存のトースト演出と同じ作法＝turn-announce.js）。
  requestAnimationFrame(() => el.classList.add("is-shown"));
}

function しまう() {
  if (!箱 || !箱.isConnected) return;
  箱.classList.remove("is-shown");
  // 消え終わってから取り除く（途中で消すとフェードが飛ぶ）。
  const el = 箱;
  // ⚠ 消す条件は**その要素自身**で見る（`el === 箱` で見ると、間に箱が作り直された時に
  //   古い方が DOM に残り、`getElementById` が**出ていない方**を拾うようになる）。
  setTimeout(() => {
    if (!el.classList.contains("is-shown")) el.remove();
  }, 400);
}

function 止める() {
  if (出すタイマー) clearTimeout(出すタイマー);
  if (消すタイマー) clearTimeout(消すタイマー);
  出すタイマー = null;
  消すタイマー = null;
}

/**
 * realtime の購読状態が変わった時に呼ぶ。
 * @param {string} status "SUBSCRIBED" / "CHANNEL_ERROR" / "TIMED_OUT" / "CLOSED"
 */
export function noteRealtimeStatus(status) {
  if (typeof document === "undefined") return;
  if (status === "SUBSCRIBED") {
    止める();
    // 🔴 警告を出していた時だけ「つながりました」。出していなければ黙って戻る。
    if (出している) {
      出している = false;
      書く(t("game.connection.back"), "ok");
      消すタイマー = setTimeout(しまう, 復帰の表示ms);
    } else {
      しまう();
    }
    return;
  }
  // ⚠ CLOSED は部屋を出る時にも来るので、警告の対象にしない。
  if (status !== "CHANNEL_ERROR" && status !== "TIMED_OUT") return;
  if (出している || 出すタイマー) return; // 既に出している／出す予定がある
  出すタイマー = setTimeout(() => {
    出すタイマー = null;
    出している = true;
    書く(t("game.connection.unstable"), "warn");
  }, 出すまでms);
}

/** 対局から抜ける時など、知らせを畳む。 */
export function clearConnectionNotice() {
  止める();
  出している = false;
  しまう();
}

/** 実測用（いま警告を出しているか）。 */
export function isConnectionNoticeShown() {
  return !!(箱 && 箱.isConnected && 箱.classList.contains("is-shown"));
}
