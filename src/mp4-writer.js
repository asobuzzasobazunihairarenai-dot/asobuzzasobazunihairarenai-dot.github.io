// 【続き1243】端末が作った映像（H.264）と音（AAC）の断片を、1本の mp4 に並べる。victory-video.js だけが使う。
// どのコマも同じ長さ・並び替えなし（B フレームなし）が前提。見出し（moov）を先に置くので、開いてすぐ再生が始まる。
const join = (parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const u8 = (...v) => new Uint8Array(v);
const u16 = (...v) => new Uint8Array(v.flatMap((n) => [(n >> 8) & 255, n & 255]));
const u32 = (...v) => new Uint8Array(v.flatMap((n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]));
const text = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const zero = (n) => new Uint8Array(n);
const box = (type, ...parts) => {
  const body = join(parts);
  return join([u32(body.length + 8), text(type), body]);
};
const full = (type, flags, ...parts) => box(type, u32(flags), ...parts);
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

function avcEntry({ width, height, config }) {
  return box("avc1", zero(6), u16(1), zero(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), zero(32), u16(24, 0xffff), box("avcC", config));
}
function aacEntry({ rate, channels, config }) {
  const tag = (id, ...parts) => { const body = join(parts); return join([u8(id, body.length), body]); };
  const esds = tag(3, u16(1), u8(0), tag(4, u8(0x40, 0x15, 0, 0, 0), u32(128000, 128000), tag(5, config)), tag(6, u8(2)));
  return box("mp4a", zero(6), u16(1), zero(8), u16(channels, 16), u32(0), u32(rate * 65536), full("esds", 0, esds));
}

// track: { kind: "video"|"audio", scale: 1秒の目盛り, step: 1つの長さ, chunks: [{ data, key }], ... }
function trak(track, id, offset) {
  const { kind, scale, step, chunks } = track;
  const isVideo = kind === "video", ms = Math.round((chunks.length * step * 1000) / scale);
  const keys = chunks.flatMap((c, i) => (c.key ? [i + 1] : []));
  return box("trak",
    full("tkhd", 3, u32(0, 0, id, 0, ms), zero(8), u16(0, 0, isVideo ? 0 : 0x100, 0), MATRIX, u32((track.width || 0) * 65536, (track.height || 0) * 65536)),
    box("mdia",
      full("mdhd", 0, u32(0, 0, scale, chunks.length * step), u16(0x55c4, 0)),
      full("hdlr", 0, u32(0), text(isVideo ? "vide" : "soun"), zero(12), u8(0)),
      box("minf",
        isVideo ? full("vmhd", 1, zero(8)) : full("smhd", 0, zero(4)),
        box("dinf", full("dref", 0, u32(1), full("url ", 1))),
        box("stbl",
          full("stsd", 0, u32(1), isVideo ? avcEntry(track) : aacEntry(track)),
          full("stts", 0, u32(1, chunks.length, step)),
          ...(isVideo ? [full("stss", 0, u32(keys.length, ...keys))] : []),
          full("stsc", 0, u32(1, 1, chunks.length, 1)),
          full("stsz", 0, u32(0, chunks.length, ...chunks.map((c) => c.data.length))),
          full("stco", 0, u32(1, offset))))));
}

export function writeMp4(tracks) {
  const sizes = tracks.map((k) => k.chunks.reduce((n, c) => n + c.data.length, 0));
  const ms = Math.max(...tracks.map((k) => Math.round((k.chunks.length * k.step * 1000) / k.scale)));
  const head = box("ftyp", text("isom"), u32(512), text("isomiso2avc1mp41"));
  const moov = (base) => {
    let at = base;
    const traks = tracks.map((k, i) => { const b = trak(k, i + 1, at); at += sizes[i]; return b; });
    return box("moov", full("mvhd", 0, u32(0, 0, 1000, ms, 0x10000), u16(0x100), zero(10), MATRIX, zero(24), u32(tracks.length + 1)), ...traks);
  };
  const base = head.length + moov(0).length + 8; // 見出しの長さは、中の数字が変わっても同じ
  const mdat = join([u32(sizes.reduce((a, b) => a + b, 8)), text("mdat")]);
  return new Blob([head, moov(base), mdat, ...tracks.flatMap((k) => k.chunks.map((c) => c.data))], { type: "video/mp4" });
}
