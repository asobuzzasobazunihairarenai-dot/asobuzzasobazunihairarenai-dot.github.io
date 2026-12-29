// 【続き1198】ホームの「7つのキューブがそのまま入口」の景色。
//
// ユーザーが選んだ形（案C）。荒野の石の台の上に7色のキューブが浮き、押すとその遊びへ入る。
//
// 🔴 **景色は1枚の絵、キューブと光だけが別の部品。** ゲームの背景が増えても、絵を1枚
//   差し替えるだけで同じホームになるようにするため（ユーザー方針「背景が変わっても対応できる
//   ホーム画面がいいかも！」）。床の灯りが描いてある絵（world）と、描いていない絵の両方で使える。
// 🔴 **色と行き先に意味は付けない**（7色に属性は無い）。並べ方の都合だけで決めている。
// 🔴 キューブは輪郭が正六角形に見える向き（ユーザー指定）。絵を替える時もここは守る。
// ⚠ この部品は import を1つも持たない葉。札（押した時の行き先・募集中の数など）は
//   home-screen.js の buildTile が作った物を受け取り、見た目だけを着せ替える。

// 位置は 1600x900 のステージの中の割合。x・y はキューブの中心、床は光の輪の中心の高さ。
// 奥の物ほど小さい。重ね順は奥から（層が大きいほど手前）。
export const キューブの並び = [
  { key: "ranked", 色: "#c70025", x: 50, y: 45.5, 床: 70.8, 大: 24, 層: 3 },
  { key: "friendly", 色: "#ee781f", x: 68.5, y: 65.2, 床: 79.8, 大: 16.4, 層: 4 },
  { key: "cpu", 色: "#fabe00", x: 71.6, y: 39.4, 床: 67.9, 大: 12, 層: 2 },
  { key: "codex", 色: "#22ac38", x: 63.3, y: 25.4, 床: 63.6, 大: 10, 層: 1 },
  { key: "shop", 色: "#1bb8ce", x: 36.7, y: 25.4, 床: 63.6, 大: 10, 層: 1 },
  { key: "tutorial", 色: "#f19ec2", x: 28.4, y: 39.4, 床: 67.9, 大: 12, 層: 2 },
  { key: "puzzle", 色: "#915da3", x: 31.5, y: 65.2, 床: 79.8, 大: 16.4, 層: 4 },
];

const 吸い込みMS = 340;
let もう見た = false; // 光が順に降りる長い登場は、アプリを開いて最初の1回だけ

/**
 * @param {HTMLElement} ホーム #home-screen
 * @param {{ 札を作る: (key: string) => HTMLElement|null, 名: (key: string) => string, 添え書き: (key: string) => string, 景色: string, 床の光を足す: boolean, 静か: boolean }} 渡す物
 */
export function buildHomeCubes(ホーム, { 札を作る, 名, 添え書き, 景色, 床の光を足す, 静か }) {
  const 場 = document.createElement("div");
  場.id = "home-cubes";
  if (床の光を足す) 場.classList.add("needs-floor-light");
  if (静か) 場.classList.add("is-calm");
  else 場.classList.add(もう見た ? "is-entering-short" : "is-entering");
  もう見た = true;

  const 絵 = document.createElement("div");
  絵.className = "home-cubes-scene";
  絵.style.backgroundImage = `var(--home-front, var(--home-scene, url("${景色}")))`; // 変数は background.js が決める（続き1230）。--home-front はお正月だけ在る
  const 柱 = document.createElement("div");
  柱.className = "home-cubes-beams";
  場.append(絵, 柱);

  キューブの並び.forEach((c, i) => {
    const 札 = 札を作る(c.key);
    if (!札) return;
    札.classList.add("is-cube");
    const st = 札.style;
    st.setProperty("--c", c.色);
    st.setProperty("--x", c.x + "%");
    st.setProperty("--y", c.y + "%");
    st.setProperty("--size", c.大 + "rem");
    st.setProperty("--floor", ((c.床 - c.y) * 0.5625).toFixed(2) + "rem"); // 900px = 56.25rem
    st.setProperty("--i", String(i));
    st.zIndex = String(c.層);

    // 光の柱は札の中ではなく、全部のキューブより奥の1枚に置く（中に置くと、隣の文字にかかった）。
    const 光 = document.createElement("i");
    光.className = "home-cube-beam";
    for (const k of ["--c", "--x", "--y", "--size", "--i"]) 光.style.setProperty(k, st.getPropertyValue(k));
    光.style.setProperty("--c-soft", c.色 + "4d"); // color-mix は iOS 16.2 より前で効かないので、薄めた色を渡す
    光.style.setProperty("--c-deep", c.色 + "cc");
    柱.appendChild(光);
    札.addEventListener("pointerenter", () => 光.classList.add("is-lit"));
    札.addEventListener("pointerleave", () => 光.classList.remove("is-lit"));
    const 床 = document.createElement("i");
    床.className = "home-cube-floor";
    札.prepend(床);

    const 置き場 = 札.querySelector(".home-screen-tile-icon");
    if (置き場) {
      const img = document.createElement("img");
      img.className = "home-cube-img";
      img.src = `assets/home/cube-${i}.webp`;
      img.alt = "";
      img.draggable = false;
      置き場.className = "home-screen-tile-icon home-cube-body";
      置き場.replaceChildren(img);
    }
    const 字 = 札.querySelector(".home-screen-tile-label");
    if (字) {
      字.textContent = 名(c.key);
      const 添 = 添え書き(c.key);
      if (添) {
        const s = document.createElement("span");
        s.className = "home-cube-sub";
        s.textContent = 添;
        字.appendChild(s);
      }
    }
    場.appendChild(札);
  });

  if (!静か) {
    const 粒 = document.createElement("div");
    粒.className = "home-cubes-motes";
    for (let i = 0; i < 14; i++) {
      const p = document.createElement("i");
      const c = キューブの並び[i % 7];
      p.style.cssText = `left:${(i * 61.8 + 4) % 100}%;--c:${c.色};--s:${(0.5 + ((i * 5) % 4) * 0.22).toFixed(2)}rem;--d:${11 + ((i * 7) % 9)}s;--w:${-((i * 37) % 20)}s`;
      粒.appendChild(p);
    }
    場.appendChild(粒);
  }
  ホーム.appendChild(場);

  // ── 押すと吸い込まれて、その遊びへ入る ──
  // ⚠ 行き先を開くのは札が元から持っている click。ここは**先に受けて一拍おき、もう一度押す**だけ。
  //   （札と同じ要素に聞き耳を足すと、先に付いた方が先に動く端末があるので、親で受ける）
  let 吸い込み中 = false;
  let 通す = false;
  if (静か) return 場;
  場.addEventListener(
    "click",
    (e) => {
      if (通す) return;
      const 札 = e.target.closest?.(".is-cube");
      if (!札 || 札.classList.contains("is-soon") || e.target.closest(".home-screen-tile-notify-badge")) return;
      e.stopPropagation();
      e.preventDefault();
      if (吸い込み中) return;
      吸い込み中 = true;
      const 開く = () => {
        通す = true;
        try {
          札.click();
        } finally {
          通す = false;
          吸い込み中 = false;
          場.classList.remove("is-diving"); // 上に窓が開くだけの行き先では、ホームは残る
          ホーム.classList.remove("is-diving");
          札.classList.remove("is-chosen");
        }
      };
      try {
        const c = キューブの並び.find((v) => v.key === 札.dataset.tile);
        場.style.setProperty("--dive-x", c.x + "%");
        場.style.setProperty("--dive-y", c.y + "%");
        札.classList.add("is-chosen");
        場.classList.add("is-diving");
        ホーム.classList.add("is-diving");
        const 閃光 = document.createElement("div");
        閃光.id = "home-dive-flash";
        閃光.style.setProperty("--c", c.色);
        閃光.style.setProperty("--dive-x", c.x + "%");
        閃光.style.setProperty("--dive-y", c.y + "%");
        document.body.appendChild(閃光);
        setTimeout(() => 閃光.remove(), 900);
      } catch (err) {
        /* 飾りが出せなくても、入口は必ず開く */
      }
      setTimeout(開く, 吸い込みMS);
    },
    true
  );
  return 場;
}
