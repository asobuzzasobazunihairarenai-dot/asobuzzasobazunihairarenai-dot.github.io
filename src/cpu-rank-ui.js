// 【続き925】七段位を選ぶ画面。【続き927】読み取れるように作り直した。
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
// 🔴【続き927】ユーザーの問い「段位のモーダルももっとディテールあげる？」。撮った絵を見たら、
//   素っ気ないのは**飾りが無いからではなく、情報が読み取れないから**だった:
//     ・「1段」「2段」＝算用数字。**七段位**と言っているのに位らしさが無い ⇒ 漢数字へ。
//     ・✓ ▶ 🔒 が小さい記号だけで、**いま挑む段**がひと目で分からない ⇒ 次の段を大きく金色に。
//     ・進み具合が説明文の中にしか無い ⇒ **帯（3/7）**にした。
//     ・条件が「中級 ・ 3人 ・ 白黒カード」と平板で、**1段で何が1つ重くなったか**が
//       読み取れない（そこが階段の肝＝続き925）⇒ **増えた所だけ色を変える**（rankDelta）。
//     ・七段（最強）が他と同じ見た目で、**頂点に見えない** ⇒ 専用の縁と印。
//
// ⚠ **対局を始めるのはここではない。** 選ばれた段を呼び出し元（home-screen.js）へ返すだけ。
//   始める一連（startCpuBattle → ホームを閉じる → runCpuBattleSetup）は #647 で
//   「式を2か所に書かない」と決めて1か所にまとめた所なので、そこを通す。
// ⚠ 条件の説明（強さ・人数・ルール）は**表から組み立てる**。手で書くと、表を直した時にズレる。
import { CPU_RANKS, CPU_RANK_MAX, isCpuRankOpen, getTodayCpuRank, rankKanji, rankDelta } from "./cpu-rank.js";
import { setIconLabel } from "./ui-icons.js";
import { getClearedCpuRank, getCpuRankStat, getTodayChallengeState } from "./cpu-record.js";
import { t } from "./ui-text.js";
import { getLang } from "./i18n.js";
import { createModalCloseX } from "./ui-helpers.js";
import { isUiV2 } from "./ui-v2.js";
import { dressPageWorld, キューブの色 } from "./page-world.js";
import { cubeSpotOf } from "./match-dive.js";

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
  try {
    document.body.classList.remove("is-cpu-rank-open");
  } catch (e) {
    /* 片付けだけ */
  }
}

// 🔴【続き927】段の名前。**ここだけが文言の鍵を引く。**
// ⚠ 日本語は漢数字（一段）・英語は算用数字（Rank 1）。鍵を ja/en で違う差し込みにすると
//   「差し込みが ja/en でずれている」で検査に止められるので、**差し込む値の方**を言語で変える
//   （数字の書き方は言語の一部＝日付の書き方と同じ考え方）。
// ⚠ 呼ぶ所は 8 か所あり、散らすと必ずどれかが古くなる。
export function rankLabel(n) {
  return t("cpurank.name", { n: getLang() === "ja" ? rankKanji(n) : n });
}

// その段の条件を**パーツに分けて**返す（表から組み立てる＝手書きの説明を持たない）。
// ⚠ ブーストは段に入れていない（勝負が早く終わる設定＝難しさとは別の軸。cpu-rank.js の注）。
function 条件のパーツ(r) {
  const 札 = [
    { k: "difficulty", text: t("cpu.diff." + r.difficulty) },
    { k: "count", text: t("cpu.count." + r.count) },
  ];
  if (r.blackWhite) 札.push({ k: "blackWhite", text: t("home.matchChoice.ruleBlackWhite") });
  return 札;
}
function 条件の文(r) {
  return 条件のパーツ(r)
    .map((x) => x.text)
    .join(" ・ ");
}

// 【続き1202】荒野の石の柱の階段。段が上がるほど柱が高く、越えた段のキューブだけ色が灯る。
// ⚠ 柱を押せばそのままその段が始まる（今までの行と同じ＝1回で始まる）。右上の金のボタンは「次の段」への近道。
// ⚠ 載せる中身は下の行の形（?ui=0）と同じ。足りない物を作らないこと（条件・増えた所・戦績・今日・頂点）。
function 階段を作る({ cleared, 今日の段, 今日, 次の段, onPick, on自由 }) {
  const 作 = (tag, cls, text) => {
    const e = document.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    if (tag === "button") e.type = "button";
    return e;
  };
  const 始める = (r) => {
    // 【続き1213】選んだ柱のキューブへ飛び込む。画面を閉じる前に、いま浮いている場所を覚える
    const 色 = CPU_RANKS.indexOf(r);
    const 元 = cubeSpotOf(画面?.querySelector(`.cr-step[data-rank="${r.n}"] .cr-cube`));
    closeCpuRankScreen();
    onPick?.(r, { 色, 元 });
  };
  const 題 = 作("div", "cr-title", t("cpurank.title"));
  const 戻る = 作("button", "cr-back", t("common.back"));
  戻る.addEventListener("click", () => closeCpuRankScreen());
  dressPageWorld(画面, { キューブ: 2, 戻る, 題, 添え書き: t("cpurank.progress", { n: cleared, max: CPU_RANK_MAX }) });

  const 右 = 作("div", "cr-actions");
  const 挑む段 = CPU_RANKS.find((r) => r.n === (次の段 || 今日の段));
  const 挑む = 作("button", "cr-go", t("cpurank.go", { name: rankLabel(挑む段.n) }));
  挑む.addEventListener("click", () => 始める(挑む段));
  右.append(挑む);
  if (typeof on自由 === "function") {
    const 自由 = 作("button", "cr-free", t("cpurank.free"));
    自由.addEventListener("click", () => {
      closeCpuRankScreen();
      on自由();
    });
    右.append(自由);
  }
  const 今日の行 = 作("div", "cr-today", 今日.達成した
    ? t("cputoday.done", { name: rankLabel(今日の段), n: 今日.streak })
    : t("cputoday.todo", { name: rankLabel(今日の段) }));
  右.append(今日の行);
  画面.appendChild(右);

  const 段々 = 作("div", "cr-stairs");
  CPU_RANKS.forEach((r, i) => {
    const 開 = isCpuRankOpen(r.n, cleared);
    const 越えた = r.n <= cleared;
    const 柱 = 作("button", "cr-step" + (越えた ? " is-cleared" : "") + (開 ? "" : " is-locked") + (r.n === 次の段 ? " is-next" : ""));
    柱.dataset.rank = String(r.n);
    柱.disabled = !開;
    柱.style.setProperty("--i", String(i));
    柱.style.setProperty("--m", キューブの色[i]);
    const 絵 = 作("img", "cr-cube");
    絵.src = `assets/home/cube-${i}.webp`;
    絵.alt = "";
    絵.draggable = false;
    const 石 = 作("span", "cr-stone");
    石.append(作("span", "cr-name", rankLabel(r.n)));
    const 札 = [越えた ? "✓ " + t("cpurank.cleared") : "", r.n === 次の段 ? t("cpurank.next") : "", r.n === CPU_RANK_MAX && !越えた ? t("cpurank.top") : ""].filter(Boolean)[0];
    if (札) 石.append(作("span", "cr-tag", 札));
    const 増えた = rankDelta(r.n);
    for (const x of 条件のパーツ(r)) 石.append(作("span", "cr-cond" + (x.k === 増えた ? " is-new" : ""), x.text));
    const 戦 = getCpuRankStat(r.n);
    if (戦.w || 戦.l) 石.append(作("span", "cr-stat", t("cpurank.stat", { w: 戦.w, l: 戦.l })));
    柱.append(作("i", "cr-light"), 絵, 石);
    柱.setAttribute("aria-label", [rankLabel(r.n), 条件の文(r), 札 || "", r.n === 今日の段 ? t("cputoday.tag") : ""].filter(Boolean).join(" "));
    柱.addEventListener("click", () => 始める(r));
    段々.appendChild(柱);
  });
  画面.appendChild(段々);
}

// 画面を出した後の片付け（ホームを隠す・Escで閉じる）。行の形と柱の形で同じ物を使う。
function 画面を出す() {
  document.body.appendChild(画面);
  try {
    document.body.classList.add("is-cpu-rank-open");
  } catch (e) {
    /* 見た目だけ */
  }
  鍵を見る = (e) => {
    if (e.key === "Escape") closeCpuRankScreen();
  };
  document.addEventListener("keydown", 鍵を見る);
}

// opts.on自由 … 渡すと画面の下に「自由に設定して遊ぶ」が出る（押すと閉じてから呼ぶ）。
// 🔴【#906・続き932】一般ユーザーはこの画面が **CPU戦の入口**になった。入口にする以上、
//   **設定して遊ぶ道を必ず残す**——2人戦でのんびり、白黒カードだけ試す、といった遊び方の
//   入口がここしか無くなるため。⚠ 渡されなければ出さない（押せない約束を残さない＝#729）。
export function openCpuRankScreen({ onPick, on自由 = null } = {}) {
  if (画面) return;
  const cleared = getClearedCpuRank();
  // 【続き926】今日の挑戦（段位から自動で決まる1日1つ）。
  const 今日の段 = getTodayCpuRank(cleared);
  const 今日 = getTodayChallengeState();
  // いま挑む段（まだ越えていない段があればその次）。全部越えていれば無し。
  const 次の段 = cleared < CPU_RANK_MAX ? cleared + 1 : 0;

  画面 = document.createElement("div");
  画面.id = "cpu-rank-screen";
  if (isUiV2()) {
    階段を作る({ cleared, 今日の段, 今日, 次の段, onPick, on自由 });
    画面を出す();
    return;
  }
  画面.className = "deck-chooser";

  const 題 = document.createElement("div");
  題.className = "deck-chooser-title";
  題.textContent = t("cpurank.title");
  画面.appendChild(題);

  // 🔴【続き927】進み具合の帯。それまでは説明文の中に「いま3段まで越えています」と
  //   文字で書いてあるだけで、**どこまで来たか**がひと目で分からなかった。
  const 帯 = document.createElement("div");
  帯.className = "cpu-rank-progress";
  const 溝 = document.createElement("span");
  溝.className = "cpu-rank-progress-track";
  const 身 = document.createElement("span");
  身.className = "cpu-rank-progress-fill";
  身.style.width = Math.round((cleared / CPU_RANK_MAX) * 100) + "%";
  溝.appendChild(身);
  const 数 = document.createElement("span");
  数.className = "cpu-rank-progress-num";
  数.textContent = t("cpurank.progress", { n: cleared, max: CPU_RANK_MAX });
  帯.appendChild(溝);
  帯.appendChild(数);
  帯.setAttribute("aria-label", t("cpurank.progress", { n: cleared, max: CPU_RANK_MAX }));
  画面.appendChild(帯);

  const 説明 = document.createElement("div");
  説明.className = "cpu-rank-note";
  説明.textContent =
    cleared >= CPU_RANK_MAX ? t("cpurank.allCleared") : t("cpurank.note", { n: cleared, next: cleared + 1 });
  画面.appendChild(説明);

  // 🔴 今日の挑戦。**続いた日数**がこの仕掛けの本体なので、達成した日はそれを出す。
  const 今日の行 = document.createElement("div");
  今日の行.className = "cpu-rank-today";
  今日の行.textContent = 今日.達成した
    ? t("cputoday.done", { name: rankLabel(今日の段), n: 今日.streak })
    : t("cputoday.todo", { name: rankLabel(今日の段) });
  画面.appendChild(今日の行);

  const 並び = document.createElement("div");
  並び.className = "cpu-rank-list";
  for (const r of CPU_RANKS) {
    const 開いている = isCpuRankOpen(r.n, cleared);
    const 越えた = r.n <= cleared;
    const s = getCpuRankStat(r.n);
    const 増えた = rankDelta(r.n);

    const 行 = document.createElement("button");
    行.type = "button";
    行.className = "cpu-rank-row" + (越えた ? " is-cleared" : "") + (!開いている ? " is-locked" : "");
    行.dataset.rank = String(r.n);
    行.disabled = !開いている;

    // 🔴 いま挑む段は**大きく金色**に（いちばん押してほしい行なのに、小さな ▶ だけだった）。
    if (r.n === 次の段) 行.classList.add("is-next");
    // 🔴 七段は頂点。他と同じ見た目だと「登り切った所」に見えない。
    if (r.n === CPU_RANK_MAX) 行.classList.add("is-top");
    if (r.n === 今日の段) 行.classList.add("is-today");

    const 印 = document.createElement("span");
    印.className = "cpu-rank-mark";
    // ⚠ 字だけで分かるようにする（印の絵だけに頼らない）。読み上げにも名前が乗る。
    if (越えた) 印.textContent = "✓";
    else setIconLabel(印, 開いている ? "play" : "lock", "");
    行.appendChild(印);

    const 中 = document.createElement("span");
    中.className = "cpu-rank-body";
    const 名の行 = document.createElement("span");
    名の行.className = "cpu-rank-nameline";
    const 名 = document.createElement("span");
    名.className = "cpu-rank-name";
    名.textContent = rankLabel(r.n);
    名の行.appendChild(名);
    if (r.n === CPU_RANK_MAX) {
      const 頂 = document.createElement("span");
      頂.className = "cpu-rank-toptag";
      頂.textContent = t("cpurank.top");
      名の行.appendChild(頂);
    }
    if (r.n === 次の段) {
      const 次札 = document.createElement("span");
      次札.className = "cpu-rank-nexttag";
      次札.textContent = t("cpurank.next");
      名の行.appendChild(次札);
    }
    if (r.n === 今日の段) {
      const 札 = document.createElement("span");
      札.className = "cpu-rank-todaytag";
      札.textContent = t("cputoday.tag");
      名の行.appendChild(札);
    }
    中.appendChild(名の行);

    // 🔴 条件は**パーツごと**に出し、前の段から増えた所だけ色を変える
    //   （「1段で変わるのは1つだけ」を目で分かるようにする＝この階段の肝）。
    const 条 = document.createElement("span");
    条.className = "cpu-rank-cond";
    const パーツ = 条件のパーツ(r);
    パーツ.forEach((x, i) => {
      if (i > 0) {
        const 区切り = document.createElement("span");
        区切り.className = "cpu-rank-sep";
        区切り.textContent = " ・ ";
        条.appendChild(区切り);
      }
      const p = document.createElement("span");
      p.className = "cpu-rank-part" + (x.k === 増えた ? " is-new" : "");
      p.textContent = x.text;
      条.appendChild(p);
    });
    中.appendChild(条);
    行.appendChild(中);

    const 戦績 = document.createElement("span");
    戦績.className = "cpu-rank-stat";
    // 🔴 **負けても何かが残る**——挑んだことがあれば必ず数を出す。
    戦績.textContent = s.w === 0 && s.l === 0 ? "" : t("cpurank.stat", { w: s.w, l: s.l });
    行.appendChild(戦績);

    行.setAttribute(
      "aria-label",
      rankLabel(r.n) +
        " " +
        条件の文(r) +
        (越えた ? " " + t("cpurank.cleared") : "") +
        (r.n === 次の段 ? " " + t("cpurank.next") : "") +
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

  // 🔴【#906・続き932】自由に設定して遊ぶ道。**段の並びより控えめに**（主役は段位）。
  if (typeof on自由 === "function") {
    const 自由 = document.createElement("button");
    自由.type = "button";
    自由.className = "cpu-rank-free";
    自由.textContent = t("cpurank.free");
    自由.addEventListener("click", () => {
      closeCpuRankScreen();
      on自由();
    });
    画面.appendChild(自由);
  }

  画面.appendChild(createModalCloseX(() => closeCpuRankScreen()));
  // 🔴【#906・続き932】開いている間は**ホームを隠す**。幕は半透明なので、隠さないと
  //   後ろのホームの文字（CPU戦・フレンドリーマッチ…）が段の行に重なって読めなくなる
  //   （撮って分かった）。`#deck-chooser` がロビーに対して同じ手当てを持っている（続き832）。
  // ⚠ `visibility: hidden` なので、閉じた時にちらつかない（再描画が要らない）。
  画面を出す();
}
