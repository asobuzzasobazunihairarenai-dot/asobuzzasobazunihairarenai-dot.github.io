// 【続き1243】勝利の場面を、短い動画にして保存する（ユーザー承認）。「勝利の動画を作る」を押した人だけが読む（動的 import）。
// 絵は victory-film.js（勝利演出と同じ部品）に、カード・勝者の姿・文字を描き足して、1枚の canvas にする。
// 作り方は2つ。どちらも、音は先に1本へ混ぜておき、動画にだけ入れる。
//   ① 1コマずつ描いて並べる（WebCodecs）。描くのが遅い端末でも、1秒30コマのなめらかな動画になる。ふつうはこちら。
//   ② ①ができない端末（音を AAC にできない iPhone など）は、流しながら録る（MediaRecorder）。画面を離れると絵が
//      止まるので、その時は作り直してもらう。
// 🔴 どちらもできない端末ではボタンを出さない（match-moments-button.js）。
import { createVictoryFilm } from "./victory-film.js";
import { getEnragedVariant, getAvatarVariant } from "./avatar-render.js";
import { renderVideoMix } from "./sound.js";
import { createVictorPortrait } from "./living-portrait.js";
import { t } from "./ui-text.js";
import { writeMp4 } from "./mp4-writer.js";
import { setBoard3dSuspended } from "./board-3d.js";

const W = 1280, H = 720, FPS = 30;
const T = { gather: 1900, gatherMs: 1450, pulses: [3450, 4000, 4500], burst: 5000, burstMs: 520, reveal: 5520, end: 10600 };
// 動画はここから始める。場面の頭は真っ白な光なので、そのまま使うと、投稿した時の見出しの絵が真っ白になる
const SKIP = 560;
const FONT = '"Shippori Mincho B1", "Hiragino Mincho ProN", "Yu Mincho", serif';
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (v) => 1 - (1 - clamp01(v)) ** 3;
const smooth = (v) => { const u = clamp01(v); return u * u * (3 - 2 * u); };

const loadImage = (src) =>
  new Promise((ok) => {
    if (typeof src !== "string" || !/[./]/.test(src)) return ok(null); // 絵文字のアバター
    const img = new Image();
    if (/^https?:/.test(src)) img.crossOrigin = "anonymous"; // 付けないと、録画の時に止められる
    img.onload = () => ok(img);
    img.onerror = () => ok(null);
    img.src = src;
  });

// 勝者の姿。立ち絵は足元を溶かし、写真と絵文字は丸く
function buildFigure(img, avatar, isDrawn, cube) {
  const c = document.createElement("canvas");
  const s = (c.width = c.height = Math.round(H * (isDrawn ? 0.83 : 0.46)));
  const g = c.getContext("2d");
  if (isDrawn && img) {
    const k = Math.min(s / img.width, s / img.height);
    g.drawImage(img, (s - img.width * k) / 2, (s - img.height * k) / 2, img.width * k, img.height * k);
    const fade = g.createLinearGradient(0, s, 0, 0);
    fade.addColorStop(0.01, "rgba(0,0,0,0)");
    fade.addColorStop(0.26, "#000");
    g.globalCompositeOperation = "destination-in";
    g.fillStyle = fade;
    g.fillRect(0, 0, s, s);
  } else if (img) {
    const k = Math.max(s / img.width, s / img.height);
    g.beginPath();
    g.arc(s / 2, s / 2, s / 2 - 4, 0, 7);
    g.save();
    g.clip();
    g.drawImage(img, (s - img.width * k) / 2, (s - img.height * k) / 2, img.width * k, img.height * k);
    g.restore();
    g.lineWidth = 7;
    g.strokeStyle = "#fff3d6";
    g.stroke();
  } else if (typeof avatar === "string" && !/[./]/.test(avatar)) {
    g.font = `${s * 0.65}px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(avatar, s / 2, s * 0.54);
  } else if (cube) g.drawImage(cube, 0, 0, s, s); // 絵が読めなかった時は、駒のキューブ
  return c;
}

// 下の文字。光のぼかしは重いので、先に1回だけ描いておき、毎コマは絵として置く（作る時間が半分になった）
const layer = (w, h, draw) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  draw(g);
  return c;
};
// 文字を、間を空けて並べる時の、それぞれの真ん中の x と幅
function spread(g, text, gap) {
  const widths = [...text].map((ch) => g.measureText(ch).width);
  let x = W / 2 - (widths.reduce((a, b) => a + b, 0) + gap * (widths.length - 1)) / 2;
  return [...text].map((ch, i) => {
    const at = { ch, w: widths[i], x: x + widths[i] / 2 };
    x += widths[i] + gap;
    return at;
  });
}
function buildWords(name) {
  const back = layer(W, H, (g) => {
    const veil = g.createLinearGradient(0, H, 0, H * 0.54);
    veil.addColorStop(0, "rgba(5,6,13,1)");
    veil.addColorStop(0.48, "rgba(5,6,13,.94)");
    veil.addColorStop(1, "rgba(5,6,13,0)");
    g.fillStyle = veil;
    g.fillRect(0, H * 0.54, W, H * 0.46);
    g.font = `600 27px ${FONT}`;
    g.fillStyle = "#ffe9bd";
    g.textAlign = "center";
    const lead = t("vic.lead");
    for (const { ch, x } of spread(g, lead, /[A-Z]/.test(lead) ? 7 : 17)) g.fillText(ch, x, 488);
  });
  const foot = layer(W, H, (g) => {
    g.font = `700 34px ${FONT}`;
    g.fillStyle = "#fff6e0";
    g.textAlign = "center";
    g.fillText(name, W / 2, 664, W * 0.6);
    const half = Math.min(W * 0.3, g.measureText(name).width / 2) + 36;
    for (const side of [-1, 1]) {
      const from = W / 2 + side * half, line = g.createLinearGradient(from, 0, from + side * 185, 0);
      line.addColorStop(0, "#ffe0a0");
      line.addColorStop(1, "rgba(255,224,160,0)");
      g.fillStyle = line;
      g.fillRect(Math.min(from, from + side * 185), 653, 185, 1.5);
    }
    g.font = `600 19px ${FONT}`;
    g.fillStyle = "#e9d9b4";
    g.fillText("7 SHADES OF S:EVEN　　seven.asobuzz.net", W / 2, 702);
  });
  const font = `800 118px ${FONT}`;
  let places;
  layer(1, 1, (g) => { g.font = font; places = spread(g, t("vic.title"), 12); });
  const title = places.map(({ ch, x, w }) => ({
    x,
    img: layer(Math.ceil(w) + 80, 200, (g) => {
      const gold = g.createLinearGradient(0, 48, 0, 146);
      for (const [at, c] of [[0.1, "#ffffff"], [0.44, "#ffe9b0"], [0.56, "#c98f35"], [0.7, "#fff3cf"], [0.95, "#d9a24a"]]) gold.addColorStop(at, c);
      g.font = font;
      g.textAlign = "center";
      g.fillStyle = gold;
      g.shadowColor = "rgba(255,214,140,.55)";
      g.shadowBlur = 16;
      g.fillText(ch, (Math.ceil(w) + 80) / 2, 140);
    }),
  }));
  return (g, e) => {
    g.globalAlpha = smooth((e - 0.35) / 0.9);
    g.drawImage(back, 0, 0);
    title.forEach(({ x, img }, i) => {
      const u = easeOut((e - 0.42 - i * 0.055) / 0.62), k = 2.1 - 1.1 * u;
      if (u <= 0) return;
      g.globalAlpha = u;
      g.drawImage(img, x - (img.width * k) / 2, 604 + 14 * (1 - u) - 140 * k, img.width * k, img.height * k);
    });
    g.globalAlpha = smooth((e - 0.95) / 0.7);
    g.drawImage(foot, 0, 0);
    g.globalAlpha = 1;
  };
}

const pickType = () =>
  ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4;codecs=avc1.4D401F,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((x) => MediaRecorder.isTypeSupported(x));

/**
 * 材料: { names, colors, own, pieceSrc, gemSrc, stage, loadCards: カード7枚の面（文字入り）を作る関数, avatar, name }（対局が終わった時の姿。match-moments-button.js が控える）
 * 返り値: 動画の Blob。途中でやめたら null。
 */
async function makeVictory(host, m, signal, onProgress) {
  const isDrawn = typeof m.avatar === "string" && /assets\/avatars\//.test(m.avatar);
  const sec = (ms) => (ms - SKIP) / 1000; // 場面の時刻 → 動画の秒
  const faceSrc = isDrawn ? getEnragedVariant(getAvatarVariant(m.avatar, "front")) : m.avatar;
  const [cards, face, mix] = await Promise.all([
    m.loadCards(loadImage),
    loadImage(faceSrc),
    renderVideoMix(
      [
        { name: "victoryFan", at: 0 },
        { name: "victoryGather", at: sec(T.gather + T.gatherMs - 1120) },
        ...T.pulses.map((ms, i) => ({ name: "victoryPulse", at: sec(ms), gain: 0.7 + 0.15 * i })),
        { name: "victoryBurst", at: sec(T.burst) },
        { name: "victoryTitle", at: sec(T.reveal) },
      ],
      { bgmAt: sec(T.reveal), length: sec(T.end) },
    ),
    ...["600 27px", "800 118px", "700 34px"].map((f) => document.fonts?.load(`${f} ${FONT}`, t("vic.lead") + t("vic.title") + m.name).catch(() => {})),
  ]);
  if (signal.aborted) return null;
  const figure = buildFigure(face, m.avatar, isDrawn, face ? null : await loadImage(m.gemSrc || m.pieceSrc));
  const alive = isDrawn ? createVictorPortrait(face, faceSrc, figure.width) : null;
  const drawWords = buildWords(m.name);
  const byFrame = await canEncode(mix);
  let start = 0; // 動画の頭の時刻
  let film = null;
  let time = 1000; // ①の時計。0 は「まだ始まっていない」の印なので、1秒目から始める
  const over = (g, now) => {
    const at = now - start;
    g.globalCompositeOperation = "source-over";
    if (at < T.reveal) {
      const q = (at - T.gather) / T.gatherMs;
      cards.forEach((img, i) => {
        if (!img) return;
        const s = film.spots[i], up = easeOut((at - 40 - i * 70) / 620), go = smooth((q - i * 0.035) / 0.6);
        if (up <= 0 || go >= 1) return;
        const swirl = Math.sin(go * Math.PI) * 70, a = Math.atan2(film.cube.y - s.y, film.cube.x - s.x) + Math.PI / 2;
        const size = s.size * (0.55 + 0.45 * up) * (1 - 0.94 * go);
        g.save();
        g.globalAlpha = Math.min(1, up * 1.6) * (1 - go ** 6);
        g.translate(s.x + (film.cube.x - s.x) * go + Math.cos(a) * swirl, s.y + (film.cube.y - s.y) * go + Math.sin(a) * swirl + (1 - up) * 240 + Math.sin(now / 420 + i) * 4);
        g.rotate((s.rot * Math.PI) / 180 + go * 2.6);
        g.fillStyle = "#1d1a18"; // 紙の厚み
        g.fillRect(-size / 2 + 2, -size / 2 + 3, size, size);
        g.drawImage(img, -size / 2, -size / 2, size, size);
        g.restore();
      });
    } else {
      const e = (at - T.reveal) / 1000, k = 1.22 - 0.22 * easeOut(e / 1.5), s = figure.width * k;
      const x = W / 2 - s / 2, y = isDrawn ? 14 + (figure.width - s) * 0.6 : H * 0.16 + (figure.width - s) * 0.6;
      const winner = alive ? alive.canvas : figure;
      alive?.draw(e);
      g.globalAlpha = clamp01(e / 0.37);
      g.drawImage(winner, x, y, s, s);
      const lit = 0.9 * (1 - easeOut((e - 0.2) / 1.1));
      if (lit > 0.01) { // 光の中から現れる
        g.globalCompositeOperation = "lighter";
        g.globalAlpha = lit * clamp01(e / 0.37);
        g.drawImage(winner, x, y, s, s);
        g.globalCompositeOperation = "source-over";
      }
      drawWords(g, e);
    }
    onProgress(clamp01((at - SKIP) / (T.end - SKIP)));
  };
  film = await createVictoryFilm({ host, view: { w: W, h: H }, names: m.names, colors: m.colors, own: m.own, pieceSrc: m.pieceSrc, gemSrc: m.gemSrc, stage: m.stage, dpr: 1, over, clock: byFrame ? () => time : null });
  if (!film || signal.aborted) {
    alive?.stop();
    return null;
  }
  const events = [
    [T.gather, () => film.gather(T.gatherMs)],
    ...T.pulses.map((ms, k) => [ms, () => film.pulse((k + 1) / 3)]),
    [T.burst, () => film.burst(T.burstMs)],
    [T.reveal, () => film.reveal()],
  ];
  start = byFrame ? time : performance.now();
  film.enter();
  try {
    return await (byFrame ? encodeFrames(film, events, mix.buffer, signal, (ms) => { time = start + ms; }) : recordLive(film, events, mix, signal));
  } finally {
    film.stop();
    alive?.stop();
  }
}

const VIDEO = { codec: "avc1.42E01F", width: W, height: H, bitrate: 6_000_000, framerate: FPS };
const AUDIO = { codec: "mp4a.40.2", sampleRate: 44100, numberOfChannels: 2, bitrate: 128_000 };
async function canEncode(mix) {
  if (!mix || typeof VideoEncoder === "undefined" || typeof AudioEncoder === "undefined") return false;
  try {
    const [v, a] = await Promise.all([VideoEncoder.isConfigSupported(VIDEO), AudioEncoder.isConfigSupported(AUDIO)]);
    return !!(v.supported && a.supported);
  } catch {
    return false;
  }
}

// ① 1コマずつ描いて並べる
async function encodeFrames(film, events, sound, signal, setTime) {
  let failed = null;
  const collect = () => {
    const track = { chunks: [], config: null };
    track.output = (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      track.chunks.push({ data, key: chunk.type === "key" });
      const d = meta?.decoderConfig?.description;
      if (d) track.config = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d).slice();
    };
    return track;
  };
  const video = collect(), audio = collect();
  const error = (e) => { failed ??= e; };
  const ve = new VideoEncoder({ output: video.output, error }), ae = new AudioEncoder({ output: audio.output, error });
  try {
    ve.configure({ ...VIDEO, avc: { format: "avc" } });
    ae.configure(AUDIO);
    const L = sound.getChannelData(0), R = sound.getChannelData(1), size = 4096;
    for (let at = 0; at < L.length; at += size) {
      const n = Math.min(size, L.length - at), data = new Float32Array(n * 2);
      data.set(L.subarray(at, at + n));
      data.set(R.subarray(at, at + n), n);
      const part = new AudioData({ format: "f32-planar", sampleRate: 44100, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((at / 44100) * 1e6), data });
      ae.encode(part);
      part.close();
    }
    const left = [...events], total = Math.round(((T.end - SKIP) / 1000) * FPS);
    for (let n = 0; n < total; n++) {
      if (signal.aborted) return null;
      const ms = SKIP + (n * 1000) / FPS;
      while (left.length && left[0][0] <= ms) {
        const [when, run] = left.shift();
        setTime(when);
        run();
      }
      setTime(ms);
      film.draw();
      const frame = new VideoFrame(film.el, { timestamp: Math.round((n * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      ve.encode(frame, { keyFrame: n % (FPS * 2) === 0 });
      frame.close();
      do await new Promise((ok) => setTimeout(ok)); // 画面に進み具合を見せる間。詰まっていたら待つ
      while (ve.encodeQueueSize > 3 && !failed);
      if (failed) throw failed;
    }
    await Promise.all([ve.flush(), ae.flush()]);
    if (failed) throw failed;
    if (!video.config || !audio.config) throw new Error("映像か音の見出しが無い");
    return writeMp4([
      { kind: "video", scale: FPS * 1000, step: 1000, width: W, height: H, ...video },
      { kind: "audio", scale: 44100, step: 1024, rate: 44100, channels: 2, ...audio },
    ]);
  } finally {
    for (const e of [ve, ae]) if (e.state !== "closed") e.close();
  }
}

// ② 流しながら録る
function recordLive(film, events, mix, signal) {
  const type = pickType();
  const start = performance.now();
  const stream = film.el.captureStream(FPS);
  const sound = mix?.prepare();
  sound?.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
  const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 128_000 });
  const parts = [];
  recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
  return new Promise((ok) => {
    const finish = (keep) => {
      timers.forEach(clearTimeout);
      document.removeEventListener("visibilitychange", left);
      signal.removeEventListener("abort", left);
      const done = () => {
        sound?.stop();
        stream.getTracks().forEach((track) => track.stop());
        ok(keep && parts.length ? new Blob(parts, { type: type.split(";")[0] }) : null);
      };
      if (recorder.state === "inactive") return done(); // まだ録り始めていない
      recorder.onstop = done;
      recorder.stop();
    };
    const left = () => { if (document.hidden || signal.aborted) finish(false); };
    document.addEventListener("visibilitychange", left);
    signal.addEventListener("abort", left);
    recorder.onerror = () => finish(false);
    const timers = [[SKIP, () => { recorder.start(); sound?.start(); }], ...events, [T.end, () => finish(true)]].map(([ms, run]) => setTimeout(run, Math.max(0, start + ms - performance.now())));
  });
}

const el = (tag, className, parent, text) => {
  const n = document.createElement(tag);
  n.className = className;
  if (tag === "button") n.type = "button";
  if (text != null) n.textContent = text;
  parent?.appendChild(n);
  return n;
};

export function openVictoryVideo(material) {
  if (document.getElementById("victory-video")) return;
  const root = el("div", "", document.body);
  root.id = "victory-video";
  const stage = el("div", "vv-stage", root);
  const foot = el("div", "vv-foot", root);
  const abort = new AbortController();
  // 覆っている間、下の盤は休ませる（描くのが約3割速くなる）。勝利演出が先に休ませていたら、戻すのもあちらに任せる
  const rests = !document.body.classList.contains("vic-board-hidden");
  const rest = (on) => {
    if (!rests) return;
    document.body.classList.toggle("vic-board-hidden", on);
    setBoard3dSuspended(on);
  };
  rest(true);
  let url = null;
  const close = () => {
    abort.abort();
    if (url) URL.revokeObjectURL(url); // 放っておくと、動画ぶんのメモリを掴み続ける
    root.remove();
    rest(false);
  };
  const make = async () => {
    stage.replaceChildren();
    foot.replaceChildren();
    const line = el("div", "vv-line", foot);
    const bar = el("i", "", line);
    el("div", "vv-text", foot, t("vv.busy"));
    el("button", "vv-btn", foot, t("vv.cancel")).addEventListener("click", close);
    let blob = null;
    try {
      blob = await makeVictory(stage, material, abort.signal, (p) => { bar.style.width = `${p * 100}%`; });
    } catch (err) {
      console.error("勝利の動画を作れなかった", err);
    }
    if (abort.signal.aborted) return;
    stage.replaceChildren();
    foot.replaceChildren();
    if (!blob) {
      el("div", "vv-text", foot, t("vv.fail"));
      el("button", "vv-btn is-main", foot, t("vv.again")).addEventListener("click", make);
    } else {
      url = URL.createObjectURL(blob);
      const video = el("video", "vv-video", stage);
      Object.assign(video, { src: url, controls: true, playsInline: true, loop: true });
      video.play().catch(() => {}); // 断られた端末では、押せば始まる
      const name = `so7-victory-${new Date().toLocaleDateString("sv-SE")}.${blob.type.includes("mp4") ? "mp4" : "webm"}`;
      const file = new File([blob], name, { type: blob.type });
      const canShare = !!navigator.canShare?.({ files: [file] });
      el("button", "vv-btn is-main", foot, t(canShare ? "vv.share" : "vv.save")).addEventListener("click", async () => {
        if (canShare) {
          try {
            await navigator.share({ files: [file] });
            return;
          } catch (err) {
            if (err?.name === "AbortError") return; // 自分で閉じた
          }
        }
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
      });
    }
    el("button", "vv-btn", foot, t("vv.close")).addEventListener("click", close);
  };
  void make();
}
