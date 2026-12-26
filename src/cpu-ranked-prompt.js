// 🔴【続き1068】CPU戦を始める時に「ランク戦の相手も探しておきますか？」と聞く
//   （ユーザー発案 2026-12-12「CPU戦の開始時に『ランク戦の待機をしますか？』的なモーダルを
//    出すのはどう？ その際には、まだこのアプリはリリースされてないのでプレイ人口は
//    かなり少ないです的なことも案内しよう！」）。
//
// なぜ要るか: **「待っている間にCPUで練習」は前から在る**（ranked-match.js の startPractice）
//   のに、**その入口がランク戦の待機画面の中にしか無かった**。CPU戦から入ってきた人は
//   「裏でランク戦を探せる」こと自体に気づけない。⇒ **逆向きの入口**をここで足す。
//
// ⚠ この子は**葉**にする（state も盤面も触らない。ホームから呼ばれて答えを返すだけ）。
//   ⚠ ランク戦に入る処理そのものは書かない——書くと ranked-match.js と2本立てになって
//     必ず食い違う（#477 の家族）。**答えを返すだけ**で、入るのは呼び出し側。
//
// ユーザー判断（2026-12-12）:
//   ・出す頻度 … **毎回＋「次回から表示しない」**（切った後はオプションから戻せる）
//   ・未ログイン … **出して、ログインへ誘う**（ランク戦は auth.uid() 前提なので入れない）
import { t } from "./ui-text.js";
import { createBackdrop, setFoldText } from "./ui-helpers.js";
// ⚠ online.js は**使う時に動的 import** する。静的に書くと、この葉を読むだけの
//   オプション画面（設定の出し入れ）まで online.js の一式を引き込む
//   （ranked-match.js / cpu-battle.js を動的にしているのと同じ理由）。

const OFF_KEY = "so7-cpu-ranked-prompt-off"; // "1" ＝ この端末では出さない

export function isCpuRankedPromptOff() {
  try {
    return localStorage.getItem(OFF_KEY) === "1";
  } catch (err) {
    return false;
  }
}

// オプション画面から戻せるようにしておく（切りっぱなしで二度と戻せない設定を作らない）。
export function setCpuRankedPromptOff(off) {
  try {
    if (off) localStorage.setItem(OFF_KEY, "1");
    else localStorage.removeItem(OFF_KEY);
  } catch (err) {
    /* 使えない環境でも致命的ではない */
  }
}

// 返す値: "ranked"（ランク戦も探す）／"cpu"（CPU戦だけ）／"login"（ログインへ）。
// ⚠ 出さない条件（切ってある）の時は、聞かずに "cpu" を返す＝呼び出し側は今までどおり。
export async function askRankedWhileCpu() {
  if (isCpuRankedPromptOff()) return "cpu";
  if (document.getElementById("cpu-ranked-prompt-modal")) return "cpu";

  // ログインしているか先に見る（ボタンの文言が変わる）。失敗したら未ログイン扱い。
  let ログイン済み = false;
  let 人数を数える = null;
  try {
    const on = await import("./online.js");
    人数を数える = on.fetchRankedWaitingCount;
    ログイン済み = !!(await on.getCurrentUser());
  } catch (err) {
    ログイン済み = false;
  }

  return new Promise((resolve) => {
    let 済み = false;
    const 切るチェック = document.createElement("input");

    const 閉じる = (答) => {
      if (済み) return;
      済み = true;
      window.removeEventListener("keydown", onKey, true);
      // どのボタンで閉じても「次回から表示しない」は効かせる（チェックだけ無視されない）。
      if (切るチェック.checked) setCpuRankedPromptOff(true);
      modal.remove();
      backdrop.remove();
      resolve(答);
    };

    // 🔴 外側を押しても閉じない——これから始まる対局の中身を決める問いなので（#873 と同じ）。
    const backdrop = createBackdrop(() => {}, { zIndex: 100200, dim: true, blocksGame: false });
    const modal = document.createElement("div");
    modal.id = "cpu-ranked-prompt-modal";
    modal.style.zIndex = "100201";

    const title = document.createElement("div");
    title.className = "so7-notice-modal-title";
    title.textContent = t("cpuRanked.title");
    modal.appendChild(title);

    const body = document.createElement("div");
    body.className = "so7-notice-modal-body";
    setFoldText(body, ログイン済み ? t("cpuRanked.body") : t("cpuRanked.bodyGuest"));
    modal.appendChild(body);

    // いま何人待っているかを**実数で**出す。⚠ 数えるだけの RPC（fetchRankedWaitingCount）を
    //   使う——pollRanked は先頭でハートビートを打つので、ここから呼ぶと自分の古い行が
    //   生き返る（#677 の実害）。⚠ 数が取れない環境（SQL未実行・未ログイン）では**出さない**。
    const 人数 = document.createElement("div");
    人数.className = "cpu-ranked-prompt-count";
    人数.textContent = "";
    modal.appendChild(人数);
    if (ログイン済み && 人数を数える) {
      void 人数を数える()
        .then((res) => {
          if (!res || 済み) return;
          人数.textContent = t("cpuRanked.waiting", { n: res.waitingCount });
        })
        .catch(() => {});
    }

    const 切る行 = document.createElement("label");
    切る行.className = "cpu-ranked-prompt-off";
    切るチェック.type = "checkbox";
    const 切る文 = document.createElement("span");
    切る文.textContent = t("cpuRanked.off");
    切る行.appendChild(切るチェック);
    切る行.appendChild(切る文);
    modal.appendChild(切る行);

    const row = document.createElement("div");
    row.className = "so7-confirm-modal-buttons";
    // ⚠ 「CPU戦だけ」を先に置く（押し間違えても、思っていたより先へ行かない）。
    const no = document.createElement("button");
    no.type = "button";
    no.className = "so7-notice-modal-ok";
    no.textContent = t("cpuRanked.no");
    no.addEventListener("click", () => 閉じる("cpu"));
    const yes = document.createElement("button");
    yes.type = "button";
    yes.className = "so7-confirm-modal-yes";
    yes.textContent = ログイン済み ? t("cpuRanked.yes") : t("cpuRanked.login");
    yes.addEventListener("click", () => 閉じる(ログイン済み ? "ranked" : "login"));
    row.appendChild(no);
    row.appendChild(yes);
    modal.appendChild(row);

    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        閉じる("cpu");
      }
    };
    window.addEventListener("keydown", onKey, true);

    document.body.appendChild(backdrop);
    document.body.appendChild(modal);
  });
}
