// 📌 「キープ」した拡大カードを**1か所で**まとめる葉モジュール（続き972）。
//
// ユーザー報告 #928「手札効果の拡大にキープアイコンがない気がする！なんで？」
//   ⇒ 事実だった。キープは **到達の拡大カード（card-arrival.js）の中だけ**に在り、
//     手札効果の拡大カード（hand-effect-ui.js）には「⏸ 消えないように」しか無かった。
//
// 🔴 **なぜ共有するのか（別々に作ってはいけない理由）**
//   2つの拡大カードは **まったく同じ場所に出る**——どちらも
//   `--card-arrival-modal-top` / `--card-arrival-modal-right` を使っている。
//   キープすると左上へ移して少しずつずらして並べるが、**ずらす番号を別々に数えると
//   到達のキープと手札効果のキープが同じ番号になり、ぴったり重なって読めなくなる。**
//   ⇒ 並びの番号はここ1つで数える。
//
// ⚠ このファイルは**何も import しない**（葉）。両方から読まれるので、輪を作らないため。
//
// ⚠ **消えた物を自分で片付ける**（下の `掃除`）。キープした札は ✕ でも消えるし、
//   勝利の演出の後片付けのように**こちらが知らない道**でも DOM から消される。
//   消えた分を覚えたままだと**並びの番号が無駄に増えて、次のキープが画面の外へ行く。**

const 並び = new Set();

// DOM から消えた物を落とす。⚠ 番号を振り直す前に必ず通す。
function 掃除() {
  for (const m of [...並び]) {
    if (!m || !m.isConnected) 並び.delete(m);
  }
}

function 番号を振り直す() {
  掃除();
  let i = 0;
  for (const m of 並び) {
    m.style.setProperty("--kept-index", String(i));
    i += 1;
  }
}

// キープする（押された時に呼ぶ）。見た目の印も付ける。
export function keepModal(modal) {
  if (!modal) return;
  modal.classList.add("is-kept");
  並び.add(modal);
  番号を振り直す();
}

// キープをやめる／閉じた時に呼ぶ。キープされていたら true を返す
// （呼ぶ側が「キープだったので並びを詰め直した」と分かるように）。
export function releaseKeptModal(modal) {
  if (!modal) return false;
  const 居た = 並び.delete(modal);
  if (居た) 番号を振り直す();
  return 居た;
}

export function isKeptModal(modal) {
  return !!modal && 並び.has(modal);
}

// いま並んでいる数（実測・検査用）。⚠ 消えた物を数えないよう、先に掃除する。
export function keptModalCount() {
  掃除();
  return 並び.size;
}
