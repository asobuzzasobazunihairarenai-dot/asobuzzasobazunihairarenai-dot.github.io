// 【続き1226】駒の絵1枚から、立体のキューブの絵を作る葉（勝利の場面とマイデッキの一覧で使う）。
// 🔴 輪郭が正六角形に見える向き（ユーザー指定）。
/** @param {HTMLImageElement} img 読み込み済みの駒の絵 @param {number} n 大きさ（px） */
export function buildCube(img, n = 440) {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d"), r = n * 0.47, h = (r * Math.sqrt(3)) / 2, m = n / 2;
  const face = (ax, ay, bx, by, ox, oy, dark) => { // (0,0)→o, (1,0)→a, (0,1)→b
    g.save();
    g.transform(ax - ox, ay - oy, bx - ox, by - oy, ox, oy);
    g.drawImage(img, 0, 0, 1.004, 1.004);
    g.fillStyle = `rgba(4,5,12,${dark})`;
    if (dark) g.fillRect(0, 0, 1.004, 1.004);
    g.restore();
  };
  face(m, m - r, m, m, m - h, m - r / 2, 0); // 上
  face(m, m, m - h, m + r / 2, m - h, m - r / 2, 0.26); // 左
  face(m + h, m - r / 2, m, m + r, m, m, 0.46); // 右
  g.strokeStyle = "rgba(255,255,255,.55)";
  g.lineWidth = n * 0.006;
  g.beginPath();
  for (const [x, y] of [[m - h, m - r / 2], [m + h, m - r / 2], [m, m + r]]) { g.moveTo(m, m); g.lineTo(x, y); }
  g.stroke();
  return c;
}
