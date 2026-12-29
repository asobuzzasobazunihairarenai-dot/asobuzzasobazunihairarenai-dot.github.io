// 【続き1231】途中で終わった対戦へ戻るかを、開き直した時に聞く。控えは match-save.js。
//
// - 落ちた時だけでなく、更新の読み込み直し・アプリを閉じた時にも聞く（どれも「途中の対戦が在る」のは同じ）。
//   自分でやめた対戦・決着した対戦には、控えが無いので聞かない。
// - 聞くのはタイトル画面が出ている間だけ。先へ進んだ人の手は止めない（オンラインはホームの「続きから」の札が残る）。
import { logAction } from "./action-log.js";
import { getBlackboxBootReport } from "./crash-blackbox.js";
import { isDeviceLight, setDeviceLight } from "./device-light.js";
import { clearSavedMatch, readSavedMatch } from "./match-save.js";
import { getCachedUser, listMyActiveGames, rejoinMyGame } from "./online.js";
import { forceCloseOpeningScreen } from "./opening-screen.js";
import { showConfirmModal, showNoticeModal } from "./ui-helpers.js";
import { t } from "./ui-text.js";

const タイトルが出ている = () => {
  const e = document.getElementById("opening-screen");
  return !!e && e.style.display !== "none" && !e.classList.contains("is-closing");
};

const 待つ = (ms) => new Promise((r) => setTimeout(r, ms));

function 軽くするか() {
  const 行 = document.createElement("label");
  行.className = "so7-confirm-modal-check";
  const 印 = document.createElement("input");
  印.type = "checkbox";
  行.append(印, document.createTextNode(t("resume.light")));
  return { 行, 印 };
}

/** 起動の終わりに1回だけ呼ぶ（main.js）。 */
export async function offerMatchResume() {
  const 控え = readSavedMatch();
  if (!控え) return;
  let 番 = 控え.state?.turnNumber ?? null;
  if (控え.kind === "online") {
    // まだ続いているかをサーバーに聞く。重い端末ではログインが戻るのも遅いので、戻るまで待ってから聞く
    for (let i = 0; i < 60 && !getCachedUser() && タイトルが出ている(); i++) await 待つ(500);
    let 対局 = null;
    for (let i = 0; i < 3 && !対局 && タイトルが出ている(); i++) {
      if (i) await 待つ(2000); // 通信のつまずきに備えて、もう2回だけ
      対局 = (await listMyActiveGames()).find((g) => g.gameId === 控え.gameId) ?? null;
    }
    if (!対局) return;
    番 = 対局.turnNumber ?? 控え.turn;
  }
  if (!タイトルが出ている()) return;
  // 落ちた端末にだけ、軽くして戻る道を添える
  const 軽く = getBlackboxBootReport()?.prevInGame && !isDeviceLight() ? 軽くするか() : null;
  const 戻る = await showConfirmModal(
    t(控え.kind === "online" ? "resume.askOnline" : 控え.物語 ? "resume.askStory" : "resume.askCpu", { n: 番 ?? 1 }),
    { 見出し: t("resume.askTitle"), はい: t("resume.askYes"), いいえ: t("resume.askNo"), 覆いで閉じない: true, 主役: true, 添え物: 軽く?.行 },
  );
  logAction("diag-match-resume", { kind: 控え.kind, turn: 番, back: 戻る, light: !!軽く?.印.checked });
  if (!戻る) {
    clearSavedMatch();
    return;
  }
  if (軽く?.印.checked) setDeviceLight(true);
  try {
    if (控え.kind === "online") await rejoinMyGame(控え.gameId);
    else if (控え.物語) await (await import("./eidos-story.js")).resumeStoryBattle(控え);
    else await (await import("./cpu-battle.js")).resumeCpuBattle(控え);
    forceCloseOpeningScreen();
  } catch (err) {
    console.error("対戦に戻れなかった", err);
    const 理由 = String(err?.message || err).slice(0, 160);
    logAction("diag-match-resume-failed", { reason: 理由 });
    showNoticeModal(t("resume.failedBody", { reason: 理由 }), { 見出し: t("resume.failedTitle") });
  }
}
