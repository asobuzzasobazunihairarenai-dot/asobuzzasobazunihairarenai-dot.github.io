// 【続き1241】駒の軌跡の見本の絵を作る（assets/trails/<名前>.webp と <名前>-move.webp）。
//   node tools/make-trail-images.mjs            全部
//   node tools/make-trail-images.mjs comet ink  名前で選ぶ
// 描くのは本物と同じ関数（piece-trail.js の trailPainter）。駒は、装飾の見本と同じ紋様なしの灰色の石。要 ffmpeg。
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const 根 = join(import.meta.dirname, ".."), 出 = join(根, "assets/trails"), 仮 = mkdtempSync(join(tmpdir(), "trail-"));
mkdirSync(出, { recursive: true });
const sv = createServer((q, r) => {
  const p = join(根, decodeURIComponent(new URL(q.url, "http://x").pathname));
  if (q.url === "/") return r.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><canvas id=c width=440 height=360></canvas>");
  if (!existsSync(p)) return r.writeHead(404).end();
  r.writeHead(200, { "content-type": p.endsWith(".js") ? "text/javascript" : "application/octet-stream" }).end(readFileSync(p));
}).listen(0);
await new Promise((ok) => sv.once("listening", ok));
const b = await chromium.launch(), p = await b.newPage();
await p.goto(`http://127.0.0.1:${sv.address().port}/`);
const 色 = { comet: "#37b9f5", ripple: "#37b9f5", steps: "#ffd23c", weave: "#ff5fb8", ink: "#ffd23c", stars: "#ffd23c", seven: "#ffffff", shards: "#a666ff" };
const 名たち = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(色), コマ数 = 36, 刻 = 50, 切り = "crop=390:280:24:0,scale=360:-2";
for (const 名 of 名たち) {
  const 絵 = await p.evaluate(async ([名, color, コマ数, 刻]) => {
    const { trailPainter } = await import("/src/piece-trail.js");
    const c = document.getElementById("c"), g = c.getContext("2d"), K = 118, sq = 0.62, ms = 520, dx = -1.95, dy = 0.78;
    const 着 = [330, 128], draw = trailPainter(名, { dx, dy, squash: sq, color, ms });
    // 道の下に敷く石の札（墨は暗い地では見えないので）
    const 札 = () => {
      for (let i = 0; i < 3; i++) {
        const q = i / 2, x = 着[0] + dx * K * (1 - q), y = 着[1] + dy * K * (1 - q) + 8, w = 50, h = w * sq;
        for (const [o, f] of [[7, "#4a4a50"], [0, "#c9c7c2"]]) { g.fillStyle = f; g.beginPath(); g.moveTo(x, y - h * 1.06 + o); g.lineTo(x + w * 1.06, y + o); g.lineTo(x, y + h * 1.06 + o); g.lineTo(x - w * 1.06, y + o); g.closePath(); g.fill(); }
      }
    };
    const 駒 = (x, y) => {
      const R = 34, h = (m) => { const t = -Math.PI / 2 + (m * Math.PI) / 3; return [x + Math.cos(t) * R, y + Math.sin(t) * R]; };
      [[[5, 0, 1], "#dcdbd8", "#b9b8b5"], [[5, 4, 3], "#a3a2a1", "#7c7b7c"], [[1, 2, 3], "#727174", "#4c4b50"]].forEach(([角, 上, 下]) => {
        const s = g.createLinearGradient(0, y - R, 0, y + R); s.addColorStop(0, 上); s.addColorStop(1, 下);
        g.fillStyle = s; g.beginPath(); g.moveTo(x, y); for (const m of 角) g.lineTo(...h(m)); g.closePath(); g.fill(); g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 1.2; g.stroke();
      });
    };
    const 枚 = [];
    for (let i = 0; i < コマ数; i++) {
      const t = i * 刻;
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = "source-over"; g.clearRect(0, 0, 440, 360);
      札();
      g.save(); g.lineCap = g.lineJoin = "round"; g.setTransform(K, 0, 0, K, ...着); draw(g, t); g.restore();
      g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
      const q0 = Math.min(1, t / ms), q = q0 * q0 * (3 - 2 * q0), x = 着[0] + dx * K * (1 - q), y = 着[1] + dy * K * (1 - q), z = Math.sin(Math.PI * q0) * 52;
      g.globalAlpha = 0.34 * (1 - z / 90); g.fillStyle = "#000"; g.beginPath(); g.ellipse(x, y + 10, 32, 32 * sq, 0, 0, 7); g.fill(); g.globalAlpha = 1;
      駒(x, y - 14 - z);
      枚.push(c.toDataURL("image/png").slice(22));
    }
    return 枚;
  }, [名, 色[名], コマ数, 刻]);
  絵.forEach((d, i) => writeFileSync(join(仮, `${名}-${String(i).padStart(2, "0")}.png`), Buffer.from(d, "base64")));
  execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", String(1000 / 刻), "-i", join(仮, 名 + "-%02d.png"), "-vf", 切り, "-c:v", "libwebp_anim", "-loop", "0", "-quality", "78", "-compression_level", "3", join(出, 名 + "-move.webp")]);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", join(仮, 名 + "-11.png"), "-vf", 切り, "-c:v", "libwebp", "-quality", "86", join(出, 名 + ".webp")]);
}
await b.close();
sv.close();
console.log("作った", 名たち.length, 出);
