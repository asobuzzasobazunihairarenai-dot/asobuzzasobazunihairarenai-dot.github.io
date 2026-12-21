// glb の「絵のかたまり」だけを差し替える（2026-12-21・続き1150）。
//
//   node tools/patch-glb-texture.mjs <glb> <新しい絵.jpg>
//
// 🔴 **Blender から glb を書き出し直さない**ため。書き出すと形の変化（シェイプキー）の
//   名前が増えて立体ペットが丸ごと読めなくなった実害がある（続き1116）。
//   ここでは JSON の中身（頂点・形の変化・UV）には一切触れず、
//   画像の bufferView だけ入れ替えて、後ろに並んでいるかたまりの位置をずらし直す。
// ⚠ 元のファイルは <glb>.bak に控える。
import fs from "node:fs";

const [GLB, IMG] = process.argv.slice(2);
if (!GLB || !IMG) { console.error("使い方: node tools/patch-glb-texture.mjs <glb> <絵.jpg>"); process.exit(1); }
const b = fs.readFileSync(GLB);
fs.writeFileSync(GLB + ".bak", b);
const jlen = b.readUInt32LE(12);
const j = JSON.parse(b.slice(20, 20 + jlen).toString("utf8"));
const binHeader = 20 + jlen;
const bin = b.slice(binHeader + 8, binHeader + 8 + b.readUInt32LE(binHeader));
const imgIdx = j.images[0].bufferView;
const 新画 = fs.readFileSync(IMG);

const 並び = j.bufferViews.map((v, i) => ({ i, off: v.byteOffset || 0, v })).sort((a, c) => a.off - c.off);
const 部品 = []; let 位置 = 0;
for (const p of 並び) {
  const 中身 = p.i === imgIdx ? 新画 : bin.slice(p.off, p.off + p.v.byteLength);
  部品.push(中身);
  p.v.byteOffset = 位置; p.v.byteLength = 中身.length;
  位置 += 中身.length;
  const 余り = 位置 % 4;
  if (余り) { 部品.push(Buffer.alloc(4 - 余り)); 位置 += 4 - 余り; }
}
const 新bin = Buffer.concat(部品);
j.buffers[0].byteLength = 新bin.length;
let jstr = Buffer.from(JSON.stringify(j), "utf8");
if (jstr.length % 4) jstr = Buffer.concat([jstr, Buffer.alloc(4 - (jstr.length % 4), 0x20)]);
const head = Buffer.alloc(12); head.write("glTF", 0, "ascii"); head.writeUInt32LE(2, 4);
head.writeUInt32LE(12 + 8 + jstr.length + 8 + 新bin.length, 8);
const jc = Buffer.alloc(8); jc.writeUInt32LE(jstr.length, 0); jc.write("JSON", 4, "ascii");
const bc = Buffer.alloc(8); bc.writeUInt32LE(新bin.length, 0); bc.write("BIN\0", 4, "ascii");
fs.writeFileSync(GLB, Buffer.concat([head, jc, jstr, bc, 新bin]));
console.log("絵 " + 新画.length + " バイトへ差し替えた / glb " + b.length + " → " + fs.statSync(GLB).size);
