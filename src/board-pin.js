// 画面に重ねて置いた演出を、盤のマスに貼り付けておく部品（続き1167・不具合報告 #1080）。
// ------------------------------------------------------------------------------------
// 盤の上の演出の多くは、盤の中ではなく**画面（body 直下）**に置いてある（盤の中に入れると
// render() の作り直しで消えるため）。置いた時に測った位置のままだと、演出の途中でカメラが
// 動いた時に**隣のマスへずれて見える**（報告「ひび割れが隣の関係ないマスにズレちゃいます」）。
//
// 使い方: 要素を body に足した直後に pinToBoard(el, () => {x, y, cell} または null) を呼ぶ。
//   関数は「貼り付け先のマスの、いまの中心と幅（ステージ座標）」を返す。
//   ⚠ マスの要素は render() で作り直されるので、**関数の中で毎回引き直すこと**。
//
// 🔴 動かすのは CSS の translate / scale（独立した指定）だけ。演出自身が使っている transform や
//   アニメーションは1文字も触らないので、どの演出にも後から足せる。
// ⚠ 盤の変形（#game-table の transform とステージの transform）が変わっていない間は測らない＝
//   カメラが止まっていれば、かかるのは文字列の比較だけ。
// ⚠ 葉（何も取り込まない）。
const pins = new Set();
let running = false;

const viewKey = () =>
  (document.getElementById("game-table")?.style.transform || "") + "|" + document.body.style.transform;

// カメラを動かした側（main.js の writeTableTransform）が、書いた直後に呼ぶ。
// 🔴 毎コマの見回りだけだと、カメラより先に走ったコマで**1コマ遅れて**ずれる。
export function updateBoardPins() {
  if (pins.size) update();
}
function step() {
  update();
  if (pins.size) requestAnimationFrame(step);
  else running = false;
}
function update() {
  const key = viewKey();
  for (const p of pins) {
    if (!p.el.isConnected) {
      pins.delete(p);
      continue;
    }
    if (p.key === key) continue;
    p.key = key;
    const now = p.measure();
    if (!now || !(now.cell > 0)) {
      p.key = null; // 作り直しの最中で測れなかった。次のコマでもう一度
      continue;
    }
    // 「置いた時のマスの中心を、いまの中心へ。大きさはマスの幅の比で」を translate と scale に直す。
    const s = now.cell / p.base.cell;
    p.el.style.scale = String(s);
    p.el.style.translate = `${now.x - p.base.x * s - p.ox * (1 - s)}px ${now.y - p.base.y * s - p.oy * (1 - s)}px`;
  }
}

export function pinToBoard(el, measure) {
  try {
    const base = measure();
    if (!base || !(base.cell > 0) || !el?.isConnected) return el;
    const [tx, ty] = getComputedStyle(el).transformOrigin.split(" ").map(parseFloat);
    // el の変形の原点（ステージ座標）。scale はこの点を中心に効く。
    pins.add({ el, measure, base, key: viewKey(), ox: (el.offsetLeft || 0) + (tx || 0), oy: (el.offsetTop || 0) + (ty || 0) });
    if (!running) {
      running = true;
      requestAnimationFrame(step);
    }
  } catch (err) {
    console.warn("演出を盤に貼り付けられなかった", err); // 飾りなので、置いた所のまま続ける
  }
  return el;
}
