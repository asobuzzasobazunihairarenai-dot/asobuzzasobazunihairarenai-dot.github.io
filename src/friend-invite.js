// フレンドを対戦に誘う ＋ 誘いを受け取る（【続き1096】2026-12-16）。
//
// ユーザー要望「誘う場合、誘われた側はどうなる？」→「③（ブラウザを閉じていても届く
// プッシュ通知）もいれて、フレンド毎にミュートとかできたらいいんじゃないかな？
// LINEとかと同じ仕組みにするのはどう？ ミュートにしてるのは相手にバレないようにするとか！
// 心理的な配慮をいれるかんじで！」
//
// 【LINE の「通知オフ」に合わせた決め】
//   ・誘いは**行として必ず届く**。ミュートが黙らせるのは「**知らせ方**」だけ:
//       - プッシュを送らない（サーバー側の so7-send-push が静かに外す）
//       - 画面の札を出さない（ここで muted を見て出さない）
//       - 画面上部の数字にも足さない（friends-ui.js）
//     ⇒ それでも、自分からフレンド一覧を開けば**静かに見える**。
//        「気づかないふりをする自由」と「やっぱり参加する自由」の両方を残すため。
//   ・ミュートしていることは**相手に一切分からない**。誘った側に出るのは「誘いました」だけで、
//     届いたか・既読か・断られたかは**何も返ってこない**（サーバー側で返していない）。
//
// 🔴 **オンラインかどうかで「誘う」を隠さない。** オフラインの相手にもプッシュで届くし、
//    次に開いた時には一覧に残っている（10分以内なら）。隠すと③の意味が無くなる。
//
// ⚠ online-ui.js は**動的 import** にしてある。あちらは home-screen.js と相互に
//    import し合っている（既存の輪）ので、静的に繋ぐと TDZ で落ちる余地を増やす
//    （続き573 の実害と同じ形）。ここは輪の外に置く。

import {
  inviteFriendToRoom,
  fetchMyInvites,
  respondInvite,
  setFriendMute,
  createRoom,
  joinRoom,
  getCurrentGameId,
  sendPushToUsers,
  getCachedUser,
} from "./online.js";
import { createBackdrop } from "./ui-helpers.js";
// 【続き1096】画面の真ん中がふさがっているかを見る（このアプリ共通の決まり。anim-gate.js は
//   import を1つも持たない葉なので、ここから引いても輪にならない）。
import { markCenterBusy, describeCenterBlocker } from "./anim-gate.js";
import { iconEl } from "./ui-icons.js";
import { t } from "./ui-text.js";

function 使えるか() {
  const user = getCachedUser();
  return !!user && !user.is_anonymous;
}

// 盤面を遊んでいる最中は札を出さない（手が止まる）。ホーム画面・タイトル画面が出ている間だけ
// 出し、対局中に届いた誘いは**次にホームへ戻った時**に出す（10分以内なら生きている）。
// ⚠ オンラインの待機部屋は、ホーム画面を背後に残したまま開くので「出してよい」側に入る。
function 盤面を見ているか() {
  return !document.getElementById("home-screen") && !document.getElementById("opening-screen");
}

// ── 誘う側 ──────────────────────────────────────────────────────────────────
// フレンド一覧の「誘う」から呼ぶ。部屋に居なければ**合言葉つきの部屋を自動で作って**から誘う
// （合言葉が無いと公開ロビーから通りすがりが入れてしまう。誘われた側はサーバー側の
//  so7_join_room が合言葉を飛ばすので、知らなくても入れる）。
// 戻り値: "ok" / "not_friend" / "failed"。
export async function inviteFriendFromList(userId, name) {
  if (!使えるか()) return "failed";
  let gameId = getCurrentGameId();
  let 作った = false;
  if (!gameId) {
    const 合言葉 = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
    try {
      gameId = await createRoom(t("fi.roomName"), 合言葉, false);
    } catch (err) {
      console.error("inviteFriendFromList: createRoom failed", err);
      return "failed";
    }
    作った = true;
    try {
      const m = await import("./online-ui.js");
      m.setSavedRoomPassword(gameId, 合言葉);
    } catch { /* 合言葉の控えは本筋ではない */ }
  }

  const r = await inviteFriendToRoom(userId, gameId);
  if (r !== "ok") return r === "not_friend" ? "not_friend" : "failed";

  // プッシュ（ブラウザを閉じていても届く）。相手がミュートしていればサーバー側で静かに
  // 外される——こちらには**何も返らない**ので、画面は「誘いました」のままで変わらない。
  // 🔴 **待たない**（実測で分かった・続き1096）。誘い自体はもう行として残っているので、
  //    プッシュの往復を待つと、その間ボタンが「誘っています...」のまま固まる
  //    （手元の測りでは4秒待っても戻らなかった＝サーバー部品が止まっている時の姿）。
  //    投げっぱなしにして、画面はすぐ「誘いました」に進める。
  void sendPushToUsers([userId], {
    title: t("fi.pushTitle"),
    // 🔴 **誰からかは書かない。** プッシュはロック画面に出るので、そこに名前を載せると
    //    本人が見ていない所で交友関係が人目に触れる。誰からかは、開いた時の札で分かる。
    body: t("fi.pushBody"),
    url: "./",
    tag: "so7-friend-invite",
    kind: "friend_invite",
  }).catch(() => { /* 届かなくても誘い自体は残っている */ });

  // 自分も部屋で待つ（作ったばかりの時は、待機画面を開いて相手を待てるようにする）。
  if (作った) {
    try {
      const m = await import("./online-ui.js");
      history.replaceState(null, "", "?room=" + gameId);
      m.openOnlinePanel();
    } catch { /* 開けなくても部屋は在る */ }
  }
  return "ok";
}


// ミュートの入れ／切り。相手には分からない。
export async function toggleFriendMute(userId, muted) {
  return await setFriendMute(userId, muted);
}

// ── 誘われる側 ──────────────────────────────────────────────────────────────
// 同じ誘いで札を何度も出さない／一度ことわった誘いは出し直さない。
const 出した = new Set();
const ことわった = new Set();
let 札が出ている = false;

// 誘いに「参加する」。部屋へ入って待機画面を開く。
// ⚠ 札からも、フレンド一覧の中の誘いの行からも、**この1か所を通る**
//    （2か所に書くと必ず食い違う＝#477 の家族）。
export async function acceptInvite(invite, 閉じる) {
  const r = await respondInvite(invite.inviteId, true);
  if (r !== "accepted") return false;
  try {
    await joinRoom(invite.gameId);
  } catch (err) {
    console.error("friend-invite: joinRoom failed", err);
    return false;
  }
  try {
    const m = await import("./online-ui.js");
    history.replaceState(null, "", "?room=" + invite.gameId);
    m.openOnlinePanel();
  } catch { /* 開けなくても席には着いている */ }
  札?.();
  return true;
}

// 届いた誘いの札（画面の真ん中に小さく）。触らずに置いておくこともできる。
function 札を出す(invite) {
  if (札が出ている || document.getElementById("friend-invite-modal")) return;
  札が出ている = true;
  const backdrop = createBackdrop(() => 閉じる(), { dim: true, zIndex: 10720 });
  const modal = document.createElement("div");
  modal.id = "friend-invite-modal";
  // 中央を占める物として名乗る（この上に別の知らせを重ねさせない＝続き950 の決まり）。
  markCenterBusy(modal);

  const 題 = document.createElement("div");
  題.className = "friend-invite-modal-title";
  const 絵 = iconEl("people");
  if (絵) 題.appendChild(絵);
  題.appendChild(document.createTextNode(t("fi.cardTitle")));
  modal.appendChild(題);

  const 本文 = document.createElement("div");
  本文.className = "friend-invite-body";
  本文.textContent = t("fi.cardBody", { name: invite.name || t("fi.someone") });
  modal.appendChild(本文);

  const 状況 = document.createElement("div");
  状況.className = "friend-invite-status";
  modal.appendChild(状況);

  const 並び = document.createElement("div");
  並び.className = "friend-invite-actions";
  const 参加 = document.createElement("button");
  参加.type = "button";
  参加.className = "friend-btn is-primary";
  参加.textContent = t("fi.join");
  参加.addEventListener("click", async () => {
    参加.disabled = true;
    後.disabled = true;
    状況.textContent = t("fi.joining");
    const ok = await acceptInvite(invite, 閉じる);
    if (!ok) {
      状況.textContent = t("fi.joinFailed");
      後.disabled = false;
    }
  });
  const 後 = document.createElement("button");
  後.type = "button";
  後.className = "friend-btn";
  後.textContent = t("fi.later");
  後.addEventListener("click", () => {
    // ⚠ ここでは**断りをサーバーへ送らない**。「今はやめておく」は自分の画面を畳むだけで、
    //    誘いは一覧に残る（後から気が変わって参加できる）。断ったことは誘った側に伝わらない。
    ことわった.add(invite.inviteId);
    閉じる();
  });
  並び.appendChild(参加);
  並び.appendChild(後);
  modal.appendChild(並び);

  function 閉じる() {
    modal.remove();
    backdrop.remove();
    札が出ている = false;
  }

  document.body.appendChild(backdrop);
  document.body.appendChild(modal);
}

// ── 見張り ──────────────────────────────────────────────────────────────────
// 🔴 フレンド申請とは違って、誘いは**急ぐもの**（相手が部屋で待っている）なので、
//    ここだけは見張りを置く。30秒おき・ログイン中のみ・画面が前面にある時だけ。
//    ⚠ 画面が裏にある間に止めるのは、見ていない端末から問い合わせを出し続けないため
//      （裏に居る人へはプッシュが届く）。
const 間隔ms = 30000;
let 見張り = null;

export async function checkFriendInvitesNow() {
  if (!使えるか()) return [];
  const list = await fetchMyInvites();
  // 画面の札は、黙らせていない相手の分だけ・まだ出していない分だけ。
  // 🔴 真ん中が別の窓（ログインボーナス・規約の同意など）でふさがっている間は出さない。
  //    実測の絵で、ログインボーナスの上に重なって出たので足した（続き1096）。
  //    出さなかった分は**印を付けずに**見送るので、次の見回り（30秒後）でまた試される。
  const ふさがり = describeCenterBlocker();
  if (!盤面を見ているか() && ふさがり === "none") {
    for (const inv of list) {
      if (inv.muted) continue;
      if (出した.has(inv.inviteId) || ことわった.has(inv.inviteId)) continue;
      出した.add(inv.inviteId);
      札を出す(inv);
      break; // 一度に1つ（積み上げない）
    }
  }
  // 画面上部の数字も合わせる（フレンド申請と同じ場所）。
  // ⚠ 動的 import（friends-ui.js はこのファイルを import しているので、静的に繋ぐと輪になる）。
  try {
    const m = await import("./friends-ui.js");
    await m.refreshFriendRequestBadge();
  } catch { /* 数字は本筋ではない */ }
  return list;
}

export function startFriendInviteWatch() {
  if (見張り !== null) return;
  見張り = setInterval(() => {
    if (document.hidden) return;
    void checkFriendInvitesNow().catch(() => {});
  }, 間隔ms);
  // 🔴 **最初の1回は少し待つ**（実測の絵で分かった・続き1096）。ホーム画面は開いた直後に
  //   ログインボーナスやお知らせを自分で開くので、同じ瞬間に見に行くと**まだ何も出ていない**＝
  //   ふさがりの検めをすり抜け、札がその窓と重なって出てしまう。3秒待てば向こうが先に出るので、
  //   こちらは次の見回り（30秒後）へ素直に回る。
  setTimeout(() => { void checkFriendInvitesNow().catch(() => {}); }, 3000);
}

export function stopFriendInviteWatch() {
  if (見張り === null) return;
  clearInterval(見張り);
  見張り = null;
}
