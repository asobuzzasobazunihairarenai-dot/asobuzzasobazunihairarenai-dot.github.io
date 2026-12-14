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
  // 🔴【#939・続き973】パスワードの表示切り替え。ユーザー報告「パスワードのとこの目が
  //   **リアルでちょっと怖いです**笑」——絵文字の 👁 は端末によって写実的な目になる。
  //   ⇒ **線だけの目**（横長の木の葉形＋中の丸）。怖くならないよう瞳は塗らない。
  eye: '<path d="M5 24s7-11 19-11 19 11 19 11-7 11-19 11S5 24 5 24z"/><circle cx="24" cy="24" r="5"/>',
  // 隠す方＝同じ目に**斜線**を重ねる（別の絵にすると、何のボタンか分からなくなる）。
  "eye-off": '<path d="M5 24s7-11 19-11 19 11 19 11-7 11-19 11S5 24 5 24z"/><circle cx="24" cy="24" r="5"/><path d="M10 10l28 28"/>',
  // ── 【続き1092】絵文字を廃止するために足した分（ユーザー要望「全体的に絵文字を廃止して
  //    いきたい！ ただ無くすとわかりやすさが失われるなら、独自のアイコンを用意して！」）。
  //    ⚠ ここから下は**線だけ**で描く（塗りを使わない）。上の note/keep/pause は濃紺で
  //      塗ってあるが、あれは暗い地のボタン専用。こちらは明暗どちらの地にも置くので、
  //      塗ると片方で潰れる（教訓15 の家族）。

  // 未購入・まだ開いていない＝**錠前**。ショップ・スキン・段位で10か所に出る。
  lock: '<rect x="12" y="21" width="24" height="17" rx="3"/><path d="M18 21v-5a6 6 0 0 1 12 0v5"/>',
  // 勝者＝**優勝杯**。結果画面・勝利演出・一覧で8か所。
  trophy: '<path d="M15 10h18v9a9 9 0 0 1-18 0z"/><path d="M15 13h-5v2a6 6 0 0 0 6 6M33 13h5v2a6 6 0 0 1-6 6"/><path d="M24 28v5M17 39h14l-2-6H19z"/>',
  // はい・承認＝**チェック**。
  check: '<path d="M11 25l9 9 17-19"/>',
  // いいえ・却下＝**禁止**。チェックと対で出るので、形をはっきり分ける。
  ban: '<circle cx="24" cy="24" r="15"/><path d="M13.4 13.4l21.2 21.2"/>',
  // 再生・試聴・次へ＝**三角**。
  play: '<path d="M18 13l16 11-16 11z"/>',
  // 停止＝**四角**。再生と並ぶ。
  stop: '<rect x="15" y="15" width="18" height="18" rx="2"/>',
  // 知らせ＝**鈴**。
  bell: '<path d="M24 8a9 9 0 0 1 9 9v8l3 5H12l3-5v-8a9 9 0 0 1 9-9z"/><path d="M20 35a4 4 0 0 0 8 0"/>',
  // 捨てる・消す＝**ごみ箱**。
  trash: '<path d="M11 15h26M19 15v-4h10v4M15 15l2 24h14l2-24"/><path d="M21 21v12M27 21v12"/>',
  // 選び直す＝**戻る矢印**。
  undo: '<path d="M18 13l-9 9 9 9"/><path d="M9 22h17a10 10 0 0 1 0 20h-6"/>',
  // 募集中・いま動いている＝**灯**。中を塗るのはここだけ（灯は塗らないと灯に見えない）。
  live: '<circle cx="24" cy="24" r="6.5" fill="currentColor" stroke="none"/><circle cx="24" cy="24" r="13" opacity=".45"/>',
  // 山札から＝**重ねた札**。手札からと対で出る。
  deck: '<rect x="17" y="13" width="20" height="26" rx="3"/><path d="M12 34V12a3 3 0 0 1 3-3h17"/>',
  // ペット＝**肉球**。「まだ選んでいない」の仮置きにも使う。
  paw: '<ellipse cx="16.5" cy="18" rx="3.4" ry="4.4"/><ellipse cx="24" cy="15" rx="3.4" ry="4.6"/><ellipse cx="31.5" cy="18" rx="3.4" ry="4.4"/><path d="M24 25c5 0 9 4 9 7.5S29 37 24 37s-9-1-9-4.5 4-7.5 9-7.5z"/>',
  // 人どうしの対戦＝**ふたり**。
  people: `<circle cx="18" cy="17" r="5"/><circle cx="31" cy="19" r="4.2"/><path d="M9 38c0-5.4 4-9 9-9s9 3.6 9 9"/><path d="M29 29c5 0 9 3.2 9 8"/>`,
  // おまかせ＝**さいころ**。
  dice: '<rect x="11" y="11" width="26" height="26" rx="5"/><circle cx="18.5" cy="18.5" r="2" fill="currentColor" stroke="none"/><circle cx="24" cy="24" r="2" fill="currentColor" stroke="none"/><circle cx="29.5" cy="29.5" r="2" fill="currentColor" stroke="none"/>',
  // 不具合＝**虫**。
  bug: '<ellipse cx="24" cy="27.5" rx="7.5" ry="9.5"/><path d="M20.5 18.5a4 4 0 0 1 7 0"/><path d="M19.5 13l2.5 4M28.5 13l-2.5 4"/><path d="M16.5 22.5h-5M16.5 28.5h-6M16.5 34.5h-5M31.5 22.5h5M31.5 28.5h6M31.5 34.5h5"/>',
  // 感想・ひとこと＝**吹き出し**。
  speech: '<path d="M10 12h28v20H25l-8 7v-7h-7z"/>',
  // 更新・やり直し＝**回る矢印**。
  refresh: '<path d="M38 24a14 14 0 1 1-4.1-9.9"/><path d="M38 10v8h-8"/>',
  // 困った時＝**注意の三角**。
  alert: '<path d="M24 9l16 29H8z"/><path d="M24 20v9M24 33.5v.5"/>',
  // 音＝**喇叭と波**。
  sound: '<path d="M11 19h7l9-7v24l-9-7h-7z"/><path d="M32 19a7 7 0 0 1 0 10"/>',
  // 試し・テスト＝**フラスコ**。
  flask: '<path d="M20 9v12L11.5 35a3 3 0 0 0 2.6 4.5h19.8a3 3 0 0 0 2.6-4.5L28 21V9"/><path d="M18 9h12M16 28h16"/>',
  // 重さ・速さ＝**計器**。
  gauge: '<path d="M10 33a15 15 0 1 1 28 0"/><path d="M24 33l7.5-8.5"/>',
  // CPU＝**機械の顔**。
  cpu: '<rect x="12" y="17" width="24" height="19" rx="4"/><circle cx="19" cy="26" r="2.2" fill="currentColor" stroke="none"/><circle cx="29" cy="26" r="2.2" fill="currentColor" stroke="none"/><path d="M24 17v-6M20 11h8"/>',
  // 設定＝**歯車**。
  gear: '<circle cx="24" cy="24" r="9"/><circle cx="24" cy="24" r="3.4"/><path d="M24 10v5M24 33v5M10 24h5M33 24h5M14.2 14.2l3.5 3.5M30.3 30.3l3.5 3.5M33.8 14.2l-3.5 3.5M17.7 30.3l-3.5 3.5"/>',
  // 鍵（パスワードなど。錠前 lock とは別の形にして取り違えないようにする）。
  key: '<circle cx="17" cy="24" r="7"/><path d="M24 24h15M34.5 24v5.5M29.5 24v4"/>',
  // 書き物＝**紙**。規約・一覧など。
  doc: '<path d="M14 8h13l9 9v23H14z"/><path d="M27 8v9h9"/><path d="M19 26h11M19 32h8"/>',
  // 端末＝**スマホ**。
  phone: '<rect x="16" y="7" width="16" height="34" rx="4"/><path d="M21 12h6M22 36h4"/>',
  // 学ぶ＝**角帽**。
  cap: '<path d="M24 13L8 20l16 7 16-7z"/><path d="M14 23.5V32c0 2.8 4.5 5 10 5s10-2.2 10-5v-8.5"/>',
  // 書き換える＝**筆**。マイページの名前の編集など。
  pen: '<path d="M31 9l8 8-21 21-10 2 2-10z"/><path d="M27 13l8 8"/>',
};

// その名前のアイコンの SVG 文字列（無い名前なら null）。
export function iconSvg(name) {
  const 中身 = 絵[name];
  return 中身 ? "<svg " + 外枠 + ">" + 中身 + "</svg>" : null;
}

// 【続き1092】**アイコン＋字**に差し替える（絵文字の代わり）。
//   絵文字は全部「字の頭に付いた飾り」だったので、同じ並びになるようにしてある。
//   ⚠ アイコンが無い名前なら**字だけ**入れる（ボタンが空にならない）。
//   ⚠ 包みは <span class="ui-icon">。大きさと間隔は CSS が決める（ここでは書かない）。
//   ⚠ アイコンは読み上げの対象にしない（字の方が本体なので二重に読ませない）。
export function setIconLabel(el, name, 字) {
  if (!el) return el;
  el.textContent = "";
  const svg = iconSvg(name);
  if (svg) {
    const 包み = document.createElement("span");
    包み.className = "ui-icon";
    包み.innerHTML = svg;
    el.appendChild(包み);
  }
  el.appendChild(document.createTextNode(字 == null ? "" : String(字)));
  return el;
}

// アイコンだけの <span> を作って返す（自分で好きな所へ差し込みたい時）。
export function iconEl(name) {
  const svg = iconSvg(name);
  if (!svg) return null;
  const 包み = document.createElement("span");
  包み.className = "ui-icon";
  包み.innerHTML = svg;
  return 包み;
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
