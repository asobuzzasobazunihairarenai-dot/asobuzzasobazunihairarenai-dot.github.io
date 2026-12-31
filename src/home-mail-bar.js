// ホームの上に出す、届いた物の細い帯（続き1251・ユーザーの案「お礼やお知らせは、
// 『更新があります』の通知と同じように上部に」）。前は、ホームを開いた瞬間に窓が勝手に開いていた。
//
// ・1本だけ出す。いくつか届いていたら、見終わるたびに次の1本（贈り物 → お礼 → お知らせ）。
// ・「見る」で、今までの窓・演出をそのまま開く。中身はここでは作らない。
// ・✕ は「あとで」。見たことにはしないので、次にホームを開いた時にまた出る。
// ・「更新があります」が出ている間は、そちらに場所をゆずる（style.css）。
// ・帯はホーム画面の中に置く。ホームが閉じれば一緒に消えるので、対戦中には出ない。
import { t } from "./ui-text.js";

const 確かめる間 = 180000; // ホームを開いたままの人にも届くように、3分おき
const 済み = new Set(); // この起動の間に「見る」を押した物。記録が届く前に聞き直しても、二度出さない
let 後で = new Set(); // ✕ で閉じた物。ホームを開き直すと空になる
let 番 = 0;

async function 届いた物() {
  const 組 = await Promise.allSettled([
    import("./online.js").then(async (m) => {
      const 贈り物 = ((await m.fetchMyGifts()) || []).filter((g) => !済み.has("gift:" + g.id));
      return 贈り物.length ? [{
        札: 贈り物.map((g) => "gift:" + g.id),
        文: "mail.gift",
        開く: async () => (await import("./gift-reveal.js")).maybeShowGiftReveal(贈り物),
      }] : [];
    }),
    import("./bug-report-thanks.js").then(async (m) => {
      const 行 = (await m.loadBugReportThanks()).filter((r) => !済み.has("thanks:" + r.id));
      return 行.length ? [{ 札: 行.map((r) => "thanks:" + r.id), 文: "mail.thanks", 開く: () => m.showThanksModal(行) }] : [];
    }),
    import("./announcement.js").then(async (m) => {
      const a = await m.loadUnseenAnnouncement();
      return a ? [{ 札: ["ann:" + a.id], 文: "mail.announcement", 開く: () => m.openAnnouncement(a) }] : [];
    }),
  ]);
  return 組.flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .filter((x) => !x.札.every((k) => 済み.has(k) || 後で.has(k)));
}

function 帯を出す(home, 物, 次へ) {
  const 帯 = document.createElement("div");
  帯.id = "home-mail-bar";
  帯.setAttribute("role", "status");
  const 文 = document.createElement("span");
  文.className = "home-mail-bar-text";
  文.textContent = t(物.文);
  const 見る = document.createElement("button");
  見る.type = "button";
  見る.className = "home-mail-bar-open";
  見る.textContent = t("mail.open");
  見る.addEventListener("click", async () => {
    帯.remove();
    for (const k of 物.札) 済み.add(k);
    try {
      await 物.開く();
    } catch (err) {
      console.error("home mail open failed", err);
    }
    次へ();
  });
  const 閉じる = document.createElement("button");
  閉じる.type = "button";
  閉じる.className = "home-mail-bar-close";
  閉じる.setAttribute("aria-label", t("mail.later"));
  閉じる.textContent = "×";
  閉じる.addEventListener("click", () => {
    帯.remove();
    for (const k of 物.札) 後で.add(k);
    次へ();
  });
  帯.append(文, 見る, 閉じる);
  home.appendChild(帯);
}

// ホーム画面を開いた時に呼ぶ（初めての人には、同意と案内とα版のお知らせが済んでから）。
export function startHomeMail(home) {
  const 私 = ++番;
  後で = new Set();
  let 時計 = 0;
  const 見に行く = async () => {
    clearTimeout(時計);
    if (私 !== 番 || !home?.isConnected) return;
    if (!document.hidden && !home.querySelector("#home-mail-bar")) {
      const 物 = (await 届いた物())[0];
      if (私 !== 番 || !home.isConnected) return;
      if (物 && !home.querySelector("#home-mail-bar")) 帯を出す(home, 物, 見に行く);
    }
    時計 = setTimeout(見に行く, 確かめる間);
  };
  void 見に行く();
  // 起動してすぐは、ログインがまだ戻っていないことがある
  setTimeout(見に行く, 12000);
}

// ⓘ 使っていない: 窓の点検（tools/check-hidden-windows.mjs）が、いちばん長い文で帯だけを開く
export function showHomeMailPreview() {
  const home = document.getElementById("home-screen");
  if (home) 帯を出す(home, { 札: [], 文: "mail.announcement", 開く() {} }, () => {});
}
