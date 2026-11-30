// 【続き925】七段位を選ぶ画面。
//
// ■ なぜ別の画面にしたか
//   CPU戦の設定パネルは既に4組（強さ・人数・対戦ルール・使うカード）で詰まっていて、
//   スマホでは2列に折り返している（続き848）。そこへ7段ぶんの行を足すと**また窮屈になる**
//   （#741「この選択モーダルが細々している」の二の舞）。⇒ 全画面の別ページにした。
//
// ■ 守った決まり（ユーザーへ提案した時の2つ）
//   ・**下の段へいつでも戻れる**（越えた段は何度でも挑める）。
//   ・**負けても何かが残る**（挑んだ回数を段ごとに出す）。
//
// ⚠ **対局を始めるのはここではない。** 選ばれた段を呼び出し元（home-screen.js）へ返すだけ。
//   始める一連（startCpuBattle → ホームを閉じる → runCpuBattleSetup）は #647 で
//   「式を2か所に書かない」と決めて1か所にまとめた所なので、そこを通す。
// ⚠ 条件の説明（強さ・人数・ルール）は**表から組み立てる**。手で書くと、表を直した時にズレる。
import { CPU_RANKS, CPU_RANK_MAX, isCpuRankOpen, getTodayCpuRank } from "./cpu-rank.js";
import { getClearedCpuRank, getCpuRankStat, getTodayChallengeState } from "./cpu-record.js";
import { t } from "./ui-text.js";
import { createModalCloseX } from "./ui-helpers.js";

let 画面 = null;
let 鍵を見る = null;

export function isCpuRankScreenOpen() {
  return !!画面;
}

export function closeCpuRankScreen() {
  if (鍵を見る) {
    document.removeEventListener("keydown", 鍵を見る);
    鍵を見る = null;
  }
  画面?.remove();
  画面 = null;
}

// その段の条件を1行の言葉にする（表から組み立てる＝手書きの説明を持たない）。
function 条件の文(r) {
  const 札 = [t("cpu.diff." + r.difficulty), t("cpu.count." + r.count)];
  if (r.blackWhite) 札.push(t("home.matchChoice.ruleBlackWhite"));
  // ⚠ ブーストは段に入れていない（勝負が早く終わる設定＝難しさとは別の軸。cpu-rank.js の注）。
  return 札.join(" ・ ");
}

export function openCpuRankScreen({ onPick } = {}) {
  if (画面) return;
  const cleared = getClearedCpuRank();
  // 【続き926】今日の挑戦（段位から自動で決まる1日1つ）。
  const 今日の段 = getTodayCpuRank(cleared);
  const 今日 = getTodayChallengeState();

  画面 = document.createElement("div");
  画面.id = "cpu-rank-screen";
  画面.className = "deck-chooser";

  const 題 = document.createElement("div");
  題.className = "deck-chooser-title";
  題.textContent = t("cpurank.title");
  画面.appendChild(題);

  const 説明 = document.createElement("div");
  説明.className = "cpu-rank-note";
  説明.textContent =
    cleared >= CPU_RANK_MAX ? t("cpurank.allCleared") : t("cpurank.note", { n: cleared, next: cleared + 1 });
  画面.appendChild(説明);

  // 🔴 今日の挑戦。**続いた日数**がこの仕掛けの本体なので、達成した日はそれを出す。
  const 今日の行 = document.createElement("div");
  今日の行.className = "cpu-rank-today";
  今日の行.textContent = 今日.達成した
    ? t("cputoday.done", { name: t("cpurank.name", { n: 今日の段 }), n: 今日.streak })
    : t("cputoday.todo", { name: t("cpurank.name", { n: 今日の段 }) });
  画面.appendChild(今日の行);

  const 並び = document.createElement("div");
  並び.className = "cpu-rank-list";
  for (const r of CPU_RANKS) {
    const 開いている = isCpuRankOpen(r.n, cleared);
    const 越えた = r.n <= cleared;
    const s = getCpuRankStat(r.n);

    const 行 = document.createElement("button");
    行.type = "button";
    行.className = "cpu-rank-row" + (越えた ? " is-cleared" : "") + (!開いている ? " is-locked" : "");
    行.dataset.rank = String(r.n);
    行.disabled = !開いている;

    if (r.n === 今日の段) 行.classList.add("is-today");
    const 印 = document.createElement("span");
    印.className = "cpu-rank-mark";
    // ⚠ 字だけで分かるようにする（印の絵だけに頼らない）。読み上げにも名前が乗る。
    印.textContent = 越えた ? "✓" : 開いている ? "▶" : "🔒";
    行.appendChild(印);

    const 中 = document.createElement("span");
    中.className = "cpu-rank-body";
    const 名 = document.createElement("span");
    名.className = "cpu-rank-name";
    名.textContent = t("cpurank.name", { n: r.n });
    const 条 = document.createElement("span");
    条.className = "cpu-rank-cond";
    条.textContent = 条件の文(r);
    中.appendChild(名);
    中.appendChild(条);
    行.appendChild(中);

    const 戦績 = document.createElement("span");
    戦績.className = "cpu-rank-stat";
    // 🔴 **負けても何かが残る**——挑んだことがあれば必ず数を出す。
    戦績.textContent = s.w === 0 && s.l === 0 ? "" : t("cpurank.stat", { w: s.w, l: s.l });
    行.appendChild(戦績);

    if (r.n === 今日の段) {
      const 札 = document.createElement("span");
      札.className = "cpu-rank-todaytag";
      札.textContent = t("cputoday.tag");
      行.appendChild(札);
    }
    行.setAttribute(
      "aria-label",
      t("cpurank.name", { n: r.n }) +
        " " +
        条件の文(r) +
        (越えた ? " " + t("cpurank.cleared") : "") +
        (r.n === 今日の段 ? " " + t("cputoday.tag") : "")
    );
    if (開いている)
      行.addEventListener("click", () => {
        closeCpuRankScreen();
        onPick?.(r);
      });
    並び.appendChild(行);
  }
  画面.appendChild(並び);

  画面.appendChild(createModalCloseX(() => closeCpuRankScreen()));
  document.body.appendChild(画面);

  鍵を見る = (e) => {
    if (e.key === "Escape") closeCpuRankScreen();
  };
  document.addEventListener("keydown", 鍵を見る);
}
