// 小さなボタンに入れる**線画のアイコン**を1か所で持つ、何も import しない葉。
//
// 【なぜ要るか・#912・続き938】ユーザー報告「**補足アイコン、キープアイコンをこのアプリの
//   雰囲気に合わせて作らない？**」。続き908 で字を落としてアイコンだけにした所が、
//   **絵文字そのまま**（🔍 📌 ⏸）だったので、端末ごとに絵柄が変わるうえ、
//   金と濃紺で組んだこのアプリの中で**そこだけ別のゲームの色**に見えていた。
//
// 【作り】他の `assets/icons/*.svg` と同じ作法にそろえてある:
//   48角の viewBox ／ 塗りは濃紺（#0f172a）／ 線は **currentColor**（置く側の文字色を継ぐ）／
//   stroke-width 2.4 ／ 角は丸く。
//
// 🔴 **`<img>` ではなく「その場に差し込む SVG」にする。** `<img>` だと `currentColor` が
//   効かないので、明暗2テーマやボタンごとの色に付いていけない（教訓15 の家族）。
//
// ⚠ **絵柄は実寸（29px）で選んだ**（`scratchpad/_shot912/アイコン案.png`）。
//   虫眼鏡と画鋲は小さくすると線が潰れて読めないので、**巻物**と**栞**にした
//   （ユーザー判断「おすすめで！」）。
//
// ⚠ 大きさは**置く側の CSS**が決める（ここでは width/height を書かない）。

const 外枠 =
  'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none" stroke="currentColor" ' +
  'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';

const 絵 = {
  // 補足＝**巻物**。上下に巻いた軸と、中の文の線。「読むもの」だと一目で分かる。
  note: '<rect x="10" y="12" width="28" height="24" rx="3" fill="#0f172a"/><path d="M10 16h28M10 32h28"/><path d="M17 22h14M17 27h9"/>',
  // キープ＝**栞（しおり）**。「ここに挟んで残しておく」。小さくしても形が崩れない。
  keep: '<path d="M15 8h18v32l-9-8-9 8z" fill="#0f172a"/>',
  // 消えないようにする＝**一時停止**。キープ（栞）と並ぶので、別の形にしておく。
  pause: '<rect x="15" y="12" width="6" height="24" rx="2" fill="#0f172a"/><rect x="27" y="12" width="6" height="24" rx="2" fill="#0f172a"/>',
};

// その名前のアイコンの SVG 文字列（無い名前なら null）。
export function iconSvg(name) {
  const 中身 = 絵[name];
  return 中身 ? "<svg " + 外枠 + ">" + 中身 + "</svg>" : null;
}

// 要素の中身をアイコン1つに差し替える。アイコンが無ければ、渡された字をそのまま入れる
// （知らない名前でボタンが**空っぽ**にならないように）。
export function setIcon(el, name, 字が無い時 = "") {
  if (!el) return el;
  const svg = iconSvg(name);
  if (svg) el.innerHTML = svg;
  else el.textContent = 字が無い時;
  return el;
}
