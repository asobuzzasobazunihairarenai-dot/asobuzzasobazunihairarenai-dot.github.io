// お知らせ（更新情報）の本文に書かれている印を、画面で読める形にする、ごく小さな仕組み。
//
// 🔴 なぜ要ったか（2026-12-12・続き1075）:
//   changelog.js の本文はずっと `textContent` にそのまま入れていたので、
//   **強調** の印が**アスタリスク4つのまま画面に出ていた**。
//   数えたら **2310文**（245エントリ中）がこの状態で、ずっと前からそうだった。
//   `\n` と書いた12文も**「バックスラッシュn」という2文字のまま**出ていた。
//
// ⚠ **タグは1種も許さない。** 許すのは印だけで、HTML としては解釈しない
//   （card-text-markup.js と同じ方針）。できるのは「太字にする」「コード風にする」
//   「行を変える」の3つだけ。innerHTML は1か所も使わない。
//
// 🔴 **斜体（単独の `*`）は実装しない。** 数えたら単独の `*` は **63件**あり、
//   その中身は `--card-landing-*` や `h*1.6`、`calc(… * 2.6)` ＝**掛け算やCSSの名前**だった。
//   斜体として解釈すると、これらが壊れる。
//
// 🔴 **改行に直すのは「コードの外」だけ。** devItems には
//   「印を `\n` のまま書いていた」「`\n` が本物の改行になり」のように
//   **`\n` という文字そのものの話をしている文が4つ**ある。数えたら4つとも
//   バッククォートの中だったので、コードの中では改行に直さないことで両方正しく出る。
//
// ⚠ 印が無い文は**今までと1文字も変わらない**。
//
// ⚠ 印の閉じ忘れ（`**` が奇数個＝2文、`` ` `` が奇数個＝1文）は、
//   印をそのまま字として出す（文が欠ける方が悪いため）。

const 太字の印 = "**";
const コードの印 = "`";

// 文を「太字／コード」の並びに分ける。印が無ければ1つだけ返る。
// 左から順に読み、**先に出てきた印を優先する**ので、
// 「**`avoidCells` に乗せた**」（太字の中にコード・369文）も
// 「`if they do, **they** draw 2`」（コードの中に ** ・2文）も正しく出る。
function 走る(s, 太字か, 出) {
  let i = 0;
  let 控え = "";
  const 流す = () => {
    if (控え) 出.push({ text: 控え, bold: 太字か, code: false });
    控え = "";
  };
  while (i < s.length) {
    if (s.startsWith(太字の印, i)) {
      const 閉 = s.indexOf(太字の印, i + 太字の印.length);
      if (閉 >= 0) {
        流す();
        走る(s.slice(i + 太字の印.length, 閉), true, 出);
        i = 閉 + 太字の印.length;
        continue;
      }
      // 閉じ忘れ: 印をそのまま字として出す
    }
    if (s[i] === コードの印) {
      const 閉 = s.indexOf(コードの印, i + 1);
      if (閉 > i + 1) {
        流す();
        出.push({ text: s.slice(i + 1, 閉), bold: 太字か, code: true });
        i = 閉 + 1;
        continue;
      }
      // 閉じ忘れ・中身が空: 印をそのまま字として出す
    }
    控え += s[i];
    i += 1;
  }
  流す();
}

// 画面に出す並びを作る。
// 戻り: [{ text, bold, code } | { br: true }]
export function splitNoticeRuns(text) {
  const s = String(text ?? "");
  const 素 = [];
  走る(s, false, 素);
  const 出 = [];
  for (const r of 素) {
    if (r.code) {
      // 🔴 コードの中は一切いじらない（`\n` そのものの話をしている文があるため）
      出.push(r);
      continue;
    }
    const 行 = r.text.split(/\\n|\n/);
    for (let i = 0; i < 行.length; i += 1) {
      if (i > 0) 出.push({ br: true });
      if (行[i]) 出.push({ text: 行[i], bold: r.bold, code: false });
    }
  }
  return 出;
}

// 要素の中身を、印を解釈した形で作り直す。
// ⚠ innerHTML は使わない。作るのは文字の節点と strong / code / br だけ。
export function renderNoticeText(el, text) {
  if (!el) return;
  el.textContent = "";
  for (const r of splitNoticeRuns(text)) {
    if (r.br) {
      el.appendChild(document.createElement("br"));
      continue;
    }
    let 節 = document.createTextNode(r.text);
    if (r.code) {
      const c = document.createElement("code");
      c.className = "notice-code";
      c.textContent = r.text;
      節 = c;
    }
    if (r.bold) {
      const b = document.createElement("strong");
      b.appendChild(節);
      節 = b;
    }
    el.appendChild(節);
  }
}

// 印を取り除いた素の文（文字として比べる所・読み上げる所で使う）。
export function stripNoticeMarkup(text) {
  return splitNoticeRuns(text).map((r) => (r.br ? "\n" : r.text)).join("");
}
