// 【#1107・続き1220】お知らせの、どれをまだ読んでいないか（この端末だけの記録）。お知らせを開いた時に読むので、起動は重くならない。
//
// ・ホームの NEW（changelog-signature.js）は今までどおり、お知らせを開けば消える。ここは中の1件ずつの印。
// ・記録するのは「何回ぶんまで読んだか」と「その時の一番上の回に在った物」。後から同じ日に書き足した物も新しいと分かる。
// ⚠ 初めて開いた人に600件の NEW を見せない。記録が無ければ、いちばん新しい回だけを新しいとする。
const KEY = "so7-news-read-v1";
let 記録 = null; // { 回数, 頭: [鍵の指紋], 済: [鍵の指紋] }
let 順番 = new Map(); // 回 → 下から数えて何番目（1〜）

// 鍵は文そのもので長いので、短い数字にして覚える
const 指紋 = (s) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
};
const 頭の鍵 = (e) => (e ? [...(e.items ?? []).map((文) => 指紋(`${e.date}|${文}`)), 指紋(`${e.date}|fixes|${(e.fixes ?? []).length}`)] : []);

function 残す() {
  try {
    localStorage.setItem(KEY, JSON.stringify(記録));
  } catch {
    /* 残せなくても、開いている間は効く */
  }
}

export function 印を読み込む(全部の回) {
  const n = 全部の回.length;
  順番 = new Map(全部の回.map((e, i) => [e, n - i]));
  try {
    記録 = JSON.parse(localStorage.getItem(KEY));
  } catch {
    記録 = null;
  }
  if (記録 && Number.isFinite(記録.回数) && Array.isArray(記録.頭) && Array.isArray(記録.済)) return;
  // 初めて: 前からの「読んだ」の印（日付|件数|回数）から引き継ぐ
  let 回数 = NaN;
  try {
    回数 = Number(localStorage.getItem("so7-changelog-read")?.split("|")[2]);
  } catch {
    /* 読めなければ下の既定 */
  }
  if (!(回数 > 0 && 回数 <= n)) 回数 = n - 1;
  記録 = { 回数, 頭: 頭の鍵(全部の回[n - 回数]), 済: [] };
  残す();
}

export function 新しいか(回, 鍵) {
  const 番 = 順番.get(回) ?? 0;
  if (!記録 || 番 < 記録.回数) return false;
  const h = 指紋(鍵);
  if (番 === 記録.回数 && 記録.頭.includes(h)) return false;
  return !記録.済.includes(h);
}

export function 読んだ(鍵たち) {
  for (const k of 鍵たち) {
    const h = 指紋(k);
    if (!記録.済.includes(h)) 記録.済.push(h);
  }
  残す();
}

export function 全部読んだ(全部の回) {
  記録 = { 回数: 全部の回.length, 頭: 頭の鍵(全部の回[0]), 済: [] };
  残す();
}

export function 新しい物が在るか(全部の回, 鍵たち) {
  return 全部の回.some((e) => (順番.get(e) ?? 0) >= 記録.回数 && 鍵たち(e).some((k) => 新しいか(e, k)));
}
