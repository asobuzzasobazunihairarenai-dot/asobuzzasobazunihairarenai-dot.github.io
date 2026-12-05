// Supabase Edge Function: so7-apply-action
// 役割: 7 SHADES OF S:EVEN オンライン対戦（第一弾・最小構成）で、クライアントから送られた
//       アクションを受け取り、盤面状態（山札・手札の中身など「隠すべき情報」を含む）を
//       サーバー側だけが知る形で更新する。クライアントは自分が見えるビュー
//       （so7_game_tokens_visible / so7_game_piles_visible）を通してしか状態を読めないため、
//       山札の並び順や他プレイヤーの手札を実際に読み書きできるのはこの関数だけ。
//
// デプロイ方法(Supabaseダッシュボード、notify-on-event.tsと同じ運用):
//   1. 左メニュー「Edge Functions」→「Deploy a new function」
//   2. Function name: so7-apply-action
//   3. このファイルの中身をまるごと貼り付けて Deploy
//   4. SQL Editorで supabase_setup_so7.sql を先に実行し、so7_apply_and_commit RPC・
//      各テーブル・ビューを作成しておくこと。
//
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY は Supabase が自動で
// 環境変数として渡してくれるので、自分で設定する必要はない。
//
// 権限チェックの方針: このアプリのPhase1方針「ルール適用は一切しない」(CLAUDE.md)に
// 合わせ、「呼び出し元がこのゲームのいずれかの座席を持っているか」だけを確認する。
// 「今の手番か」「このトークンは自分の物か」は問わない（ローカル版と同じ自由度）。
//
// ポートしているアクションはMOVE_TOKEN / DRAW_FROM_PILE / SEND_TOKEN_TO_PILE / FLIP_TOKEN /
// SHUFFLE_HAND / SET_TURN_PLAYER / NEXT_TURN / BOOTSTRAP_GAME / REQUEST_FINAL_LOCK /
// RESPOND_FINAL_LOCK / REQUEST_CONTACT / RESPOND_CONTACT。それ以外（セットアップウィザードの
// 個別ステップ等）はローカルモード専用のまま。「公開ドロー」ボタンは新しいアクション型を
// 追加せず、DRAW_FROM_PILEを location.zone="publicDraw"で呼ぶだけなので追加のポートは不要
// （faceUpForLocation/mergePublicDrawIntoHand参照）。相手ゲート侵攻ボーナスはNEXT_TURNの
// 処理直前にapplyGateInvasions()として組み込み済み（隠し情報の無作為抽選が必要なため、
// サーバー側で判定から適用まで行う。詳細は該当コメント参照）。RESPOND_CONTACT（接触の
// 承認、ユーザー要望「接触処理の自動化」＋「接触を無効にする効果のカードがあるので承認/
// 拒否モーダルを出す」）も同じ理由（相手の手札から無作為に1枚奪う）でreduce()内に直接
// 実装した（詳細はRESPOND_CONTACTケースのコメント参照）。REQUEST_FINAL_LOCK/
// RESPOND_FINAL_LOCK・REQUEST_CONTACT/RESPOND_CONTACT（承認フロー、src/state.jsと同じ
// ロジック）は隠す必要の無い公開情報のみを扱うため、特別な権限チェックは無い（座席さえ
// 持っていれば誰でも承認/却下できる、既存の「座席を持っていれば何でも動かせる」方針の
// まま）。

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

// ---------------------------------------------------------------------------
// src/board-layout.js・src/cards-data.jsからの複製。
// このEdge Functionはダッシュボードに直接貼り付けてデプロイする運用（ビルド無しの
// 静的サイト側からrelative importできない）ため、値をそのままコピーしている。
// 元ファイルの該当箇所を変更したら、こちらも忘れずに直すこと。
// ---------------------------------------------------------------------------
const COLORS = ["red", "orange", "yellow", "green", "blue", "pink", "purple"];
const GATE_POSITIONS: Record<string, { row: number; col: number }> = {
  top: { row: 0, col: 3 },
  bottom: { row: 6, col: 3 },
  left: { row: 3, col: 0 },
  right: { row: 3, col: 6 },
};
const SEAT_TO_SIDE: Record<string, string> = { A: "bottom", B: "left", C: "top", D: "right" };
const SIDE_TO_SEAT: Record<string, string> = { bottom: "A", left: "B", top: "C", right: "D" };
const SEAT_ORDER = ["A", "B", "C", "D"];

const NORMAL_CARDS: { id: string; color: string; count: number }[] = [
  { id: "red-jump-pad", color: "red", count: 7 },
  { id: "red-counter-lock", color: "red", count: 7 },
  { id: "orange-mass-change", color: "orange", count: 7 },
  { id: "orange-harvest-sow", color: "orange", count: 7 },
  { id: "yellow-sleight-of-hand", color: "yellow", count: 7 },
  { id: "yellow-gamble", color: "yellow", count: 7 },
  { id: "green-joint-construction", color: "green", count: 7 },
  { id: "green-growing-trees", color: "green", count: 7 },
  { id: "blue-slum-official", color: "blue", count: 7 },
  { id: "blue-choosable-trap", color: "blue", count: 7 },
  { id: "pink-party", color: "pink", count: 7 },
  { id: "pink-present", color: "pink", count: 7 },
  { id: "purple-trial-ritual", color: "purple", count: 7 },
  { id: "purple-sorry", color: "purple", count: 7 },
  { id: "rainbow-shard", color: "rainbow", count: 7 },
  { id: "white-radiance", color: "white", count: 2 },
  { id: "white-awakening", color: "white", count: 2 },
  { id: "black-faded-cat", color: "black", count: 1 },
  { id: "black-contract-brand", color: "black", count: 2 },
];

// 0th拡張（0th EDITION 拡張）の33種。**管理者だけが選べるテストモード**で使う。
// 🔴 **src/cards-data-ex0.js と同じ内容を持つ写し**（正はあちら＝tools/ex0-cards.mjs が作る）。
//   枚数を直す時は両方。合計105枚＋なないろの欠片7枚＝112枚でリメイクと同じになる。
// ⚠ マイデッキ戦の検証（NORMAL_CARD_ID_SET）には**入れない**——マイデッキはリメイク専用。
const EX0_NORMAL_CARDS: { id: string; color: string; count: number }[] = [
  { id: "ex0-orange-bus", color: "orange", count: 5 },
  { id: "ex0-yellow-reach-cancel", color: "yellow", count: 5 },
  { id: "ex0-green-lost-forest", color: "green", count: 5 },
  { id: "ex0-blue-appraiser", color: "blue", count: 5 },
  { id: "ex0-pink-wish-for-peace", color: "pink", count: 5 },
  { id: "ex0-purple-hidden-fortune", color: "purple", count: 5 },
  { id: "ex0-red-beginning", color: "red", count: 5 },
  { id: "ex0-orange-bus-stop", color: "orange", count: 4 },
  { id: "ex0-yellow-gate-charge", color: "yellow", count: 4 },
  { id: "ex0-green-creation", color: "green", count: 4 },
  { id: "ex0-blue-strict-watch", color: "blue", count: 4 },
  { id: "ex0-pink-mystic-fruit", color: "pink", count: 4 },
  { id: "ex0-purple-redo-key", color: "purple", count: 4 },
  { id: "ex0-flute-red", color: "red", count: 4 },
  { id: "ex0-flute-orange", color: "orange", count: 4 },
  { id: "ex0-flute-yellow", color: "yellow", count: 4 },
  { id: "ex0-flute-green", color: "green", count: 4 },
  { id: "ex0-flute-blue", color: "blue", count: 4 },
  { id: "ex0-flute-pink", color: "pink", count: 4 },
  { id: "ex0-flute-purple", color: "purple", count: 4 },
  { id: "ex0-red-joyner", color: "red", count: 1 },
  { id: "ex0-orange-mccool", color: "orange", count: 1 },
  { id: "ex0-yellow-little-mouse", color: "yellow", count: 1 },
  { id: "ex0-green-peterhood", color: "green", count: 1 },
  { id: "ex0-blue-jake", color: "blue", count: 1 },
  { id: "ex0-pink-yaeza", color: "pink", count: 1 },
  { id: "ex0-purple-vivian", color: "purple", count: 1 },
  { id: "ex0-white-pure-burger", color: "white", count: 2 },
  { id: "ex0-white-someones-shadow", color: "white", count: 1 },
  { id: "ex0-white-dragon", color: "white", count: 1 },
  { id: "ex0-black-bad-burger", color: "black", count: 2 },
  { id: "ex0-black-vood-contract", color: "black", count: 1 },
  { id: "ex0-red-crimson-fist", color: "red", count: 4 },
];

// 1st EDITION の通常カード19種。**管理者だけが選べるテストモード**で使う。
// 🔴 **src/cards-data-1st.js と同じ内容を持つ写し**（正はあちら＝tools/first-cards.mjs が作る）。
//   枚数を直す時は両方。合計105枚＋なないろの欠片7枚＝112枚でリメイクと同じになる。
// ⚠ マイデッキ戦の検証（NORMAL_CARD_ID_SET）には**入れない**——マイデッキはリメイク専用。
const FIRST_ED_NORMAL_CARDS: { id: string; color: string; count: number }[] = [
  { id: "1st-red-poor-march", color: "red", count: 7 },
  { id: "1st-red-unrest", color: "red", count: 7 },
  { id: "1st-orange-conglomerate", color: "orange", count: 7 },
  { id: "1st-orange-festival", color: "orange", count: 7 },
  { id: "1st-yellow-privilege", color: "yellow", count: 7 },
  { id: "1st-yellow-lock-change", color: "yellow", count: 7 },
  { id: "1st-green-largesse", color: "green", count: 7 },
  { id: "1st-green-bubble", color: "green", count: 7 },
  { id: "1st-blue-robbery", color: "blue", count: 7 },
  { id: "1st-blue-poor-heart", color: "blue", count: 7 },
  { id: "1st-pink-overeating", color: "pink", count: 7 },
  { id: "1st-pink-growth", color: "pink", count: 7 },
  { id: "1st-purple-slum", color: "purple", count: 7 },
  { id: "1st-purple-bribe", color: "purple", count: 7 },
  { id: "1st-white-airship", color: "white", count: 1 },
  { id: "1st-white-whim", color: "white", count: 1 },
  { id: "1st-white-revolution", color: "white", count: 1 },
  { id: "1st-black-depression", color: "black", count: 2 },
  { id: "1st-black-great-order", color: "black", count: 2 },
];

// 旧0th EDITION（白地に虹の輪の版・2026.04 第2版）の通常カード19種。
// 🔴 **src/cards-data-0th.js と同じ内容を持つ写し**（正はあちら＝tools/gen-0th-text.mjs が作る）。
//   枚数を直す時は両方。7色は1色2種×7枚＝98、無色5種で7枚（白2+2・黒1+1+1）＝105枚。
//   これにリメイクのなないろの欠片7枚を足して112枚でリメイクと同じになる。
// ⚠ 旧0thには**虹・エターナル・ファーストが無い**（どれもリメイクのものをそのまま使う）。
// ⚠ 「まぜる」（続き840 で4セット目に入った）もこの表を見るので、**写し忘れると
//   CPU戦とフレンドリーマッチで山札の中身が違う**という一番分かりにくい形で出る。
const OLD0TH_NORMAL_CARDS: { id: string; color: string; count: number }[] = [
  { id: "0th-red-dash", color: "red", count: 7 },
  { id: "0th-red-counterattack", color: "red", count: 7 },
  { id: "0th-orange-force", color: "orange", count: 7 },
  { id: "0th-orange-lost-item", color: "orange", count: 7 },
  { id: "0th-yellow-steal", color: "yellow", count: 7 },
  { id: "0th-yellow-thunder", color: "yellow", count: 7 },
  { id: "0th-green-peoples-road", color: "green", count: 7 },
  { id: "0th-green-rich-whim", color: "green", count: 7 },
  { id: "0th-blue-greedy-bridge", color: "blue", count: 7 },
  { id: "0th-blue-set-trap", color: "blue", count: 7 },
  { id: "0th-pink-disclosure", color: "pink", count: 7 },
  { id: "0th-pink-favorite-flower", color: "pink", count: 7 },
  { id: "0th-purple-wait", color: "purple", count: 7 },
  { id: "0th-purple-apocalypse", color: "purple", count: 7 },
  { id: "0th-white-colorful-hole", color: "white", count: 2 },
  { id: "0th-white-rainbow-rain", color: "white", count: 2 },
  { id: "0th-black-faded-frog", color: "black", count: 1 },
  { id: "0th-black-greedy-palette", color: "black", count: 1 },
  { id: "0th-black-rainbow-curse", color: "black", count: 1 },
];

// 🔴🔴【続き878】**0thリメイクの限定カード（志炎者7枚）の写し**（正は src/cards-data-cf.js）。
//   ⚠ `remake+cf`（リメイク＋志炎者。管理者のテスト用）の枝が**今まで無かった**ので、
//     オンラインのフレンドリーマッチでは**知らない値としてリメイクの山札に落ちていた**
//     ＝志炎者が1枚も入らず、CPU戦と中身が食い違っていた（続き840 の旧0thと同じ形）。
//   ⚠ ここの count は**山札に入れられる枚数の上限（7）**。`remake+cf` では下の枝で
//     **2枚ずつ**に上書きする（ユーザー指示 2026-11-28）。クライアント側（cards-data.js）と
//     **同じ数**であること——ズレると山札の中身が食い違う。`check-cards` が照合する。
const CF_NORMAL_CARDS: { id: string; color: string; count: number }[] = [
  { id: "cf-yellow-scintilla", color: "yellow", count: 7 },
  { id: "cf-pink-flamma", color: "pink", count: 7 },
  { id: "cf-red-ignis", color: "red", count: 7 },
  { id: "cf-orange-brand", color: "orange", count: 7 },
  { id: "cf-blue-candela", color: "blue", count: 7 },
  { id: "cf-green-ember", color: "green", count: 7 },
  { id: "cf-purple-favilla", color: "purple", count: 7 },
];

// 🔴🔴【続き882】**新しい無色カード3枚の写し**（正は src/cards-data-new.js）。
//   ユーザーから 2026-11-28 に届いた新作。いまは `remake+cf`（リメイク＋志炎者）の
//   山札にだけ混ざる。⚠ 片方だけ直すと CPU戦とオンラインで山札が食い違う。
const NEW_NORMAL_CARDS: { id: string; color: string; count: number }[] = [
  { id: "new-white-young-dragon", color: "white", count: 1 },
  { id: "new-white-cubit", color: "white", count: 1 },
  { id: "new-white-tower", color: "white", count: 3 },
];

// どのカードセットで山札を組むか。クライアント（src/card-set.js）と同じ文字列。
// 「まぜる」の山札を、通常のエディションと同じ内訳（7色×14枚・虹7・白4・黒3＝112枚）で組む。
// 🔴【続き840】混ぜる相手は **リメイク＋0th拡張＋1st＋旧0th の4セット**（ユーザー指示
//   「混ぜるには旧0th混ぜよう！」）。枚数の決まりは1枚も変えていない（種類が 64 → 78 に増える）。
// 🔴 これは src/mixed-deck.js の**写し**。考え方の全文はあちらの冒頭に書いてある。
//   ズレると「CPU戦とフレンドリーマッチで山札の中身が違う」という分かりにくい形で出るので、
//   tools/check-cards.mjs が毎回照合する。
const MIXED_PER_COLOR = 14;
const MIXED_WHITE = 4;
const MIXED_BLACK = 3;
const MIXED_COLORS = ["red", "orange", "yellow", "green", "blue", "pink", "purple"];

function mixedInterleave<T>(lists: T[][]): T[] {
  const out: T[] = [];
  const max = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < max; i++) {
    for (const l of lists) {
      if (i < l.length) out.push(l[i]);
    }
  }
  return out;
}

function mixedPickRandom<T>(list: T[], n: number): T[] {
  const pool = [...list];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

function buildMixedNormalCards(
  remake: { id: string; color: string; count: number }[],
  ex0: { id: string; color: string; count: number }[],
  firstEd: { id: string; color: string; count: number }[],
  old0th: { id: string; color: string; count: number }[]
): { id: string; color: string; count: number }[] {
  const sets = [remake || [], ex0 || [], firstEd || [], old0th || []];
  const out: { id: string; color: string; count: number }[] = [];
  for (const color of MIXED_COLORS) {
    const perSet = sets.map((s) => s.filter((c) => c.color === color));
    const all = mixedInterleave(perSet);
    if (all.length === 0) continue;
    const only = all.filter((c) => (c.count ?? 1) === 1);
    const rest = all.filter((c) => (c.count ?? 1) !== 1);
    const nokori = MIXED_PER_COLOR - only.length;
    for (const c of only) out.push({ id: c.id, color: c.color, count: 1 });
    if (rest.length === 0) continue;
    const base = Math.floor(nokori / rest.length);
    let amari = nokori - base * rest.length;
    for (const c of rest) {
      const n = base + (amari > 0 ? 1 : 0);
      if (amari > 0) amari--;
      if (n > 0) out.push({ id: c.id, color: c.color, count: n });
    }
  }
  const rainbow = sets.flat().find((c) => c.color === "rainbow");
  if (rainbow) out.push({ id: rainbow.id, color: "rainbow", count: rainbow.count ?? 7 });
  for (const [color, want] of [["white", MIXED_WHITE], ["black", MIXED_BLACK]] as [string, number][]) {
    const all = mixedInterleave(sets.map((s) => s.filter((c) => c.color === color)));
    for (const c of mixedPickRandom(all, want)) out.push({ id: c.id, color, count: 1 });
  }
  return out;
}
function deckPoolForCardSet(cardSet: unknown): { id: string; color: string; count: number }[] {
  if (cardSet === "ex0") {
    // 0th拡張のみ。なないろの欠片はリメイクのものと同じカードなので使い回す。
    return [...EX0_NORMAL_CARDS, ...NORMAL_CARDS.filter((c) => c.id === "rainbow-shard")];
  }
  if (cardSet === "1st") {
    // 1st EDITION のみ。なないろの欠片はリメイクのものと同じカードなので使い回す。
    return [...FIRST_ED_NORMAL_CARDS, ...NORMAL_CARDS.filter((c) => c.id === "rainbow-shard")];
  }
  // 🔴【続き840】旧0thの枝が**今まで無かった**（知らない値としてリメイクに落ちていた＝
  //   オンラインで旧0thを選ぶと、CPU戦と山札の中身が食い違っていた）。
  if (cardSet === "0th") {
    // 旧0thのみ。なないろの欠片はリメイクのものと同じカードなので使い回す。
    return [...OLD0TH_NORMAL_CARDS, ...NORMAL_CARDS.filter((c) => c.id === "rainbow-shard")];
  }
  if (cardSet === "mixed") {
    return buildMixedNormalCards(NORMAL_CARDS, EX0_NORMAL_CARDS, FIRST_ED_NORMAL_CARDS, OLD0TH_NORMAL_CARDS);
  }
  // 🔴【続き878】リメイク ＋ 志炎者（**各2枚**）。管理者のテスト用。
  //   ⚠ クライアントは src/cards-data.js の同じ枝。**枚数も同じ 2** でなければ、
  //     CPU戦とオンラインで山札の中身が食い違う。
  if (cardSet === "remake+cf") {
    // 🔴【続き882】新しい無色カード3枚を混ぜ、そのぶん抜く（ユーザー指示 2026-11-28）。
    //   抜くもの: なないろの巨光(2)／色落ちキャット(1)／誘惑の黒の烙印(2)／**7色とも2枚ずつ**。
    //   ⚠ 各色は2種あるので**どちらも1枚ずつ**減らす。算数は src/cards-data.js の同じ枝に書いた。
    const 抜く = new Set(["white-radiance", "black-faded-cat", "black-contract-brand"]);
    const 色を減らす = new Set(["red", "orange", "yellow", "green", "blue", "pink", "purple"]);
    const 土台 = NORMAL_CARDS.filter((c) => !抜く.has(c.id)).map((c) =>
      色を減らす.has(c.color) ? { ...c, count: (c.count ?? 1) - 1 } : { ...c }
    );
    return [...土台, ...CF_NORMAL_CARDS.map((c) => ({ ...c, count: 2 })), ...NEW_NORMAL_CARDS.map((c) => ({ ...c }))];
  }
  return NORMAL_CARDS; // 既定（知らない値が来た時もここ＝安全側）
}

// ════════════════════════════════════════════════════════════════════════════
// マイ山札（部屋主が選んだ「みんなのマイ山札」）で山を組む（続き744・③）
//
// 🔴 **公式ルールに照らして検めるのはここだけ。** SQL（so7_offer_my_stack）は形しか見ていない
//   （配列か・件数・count が 1..7 か）。**山を組む場所が1つしか無いので、ここで弾けば抜け道が無い。**
//   2か所で検めると必ずズレる。
//
// ■ 公式の山札カスタマイズルール（https://www.asobuzz.net/variant-rules）
//   ① 赤橙黄緑青桃紫 … 各**14枚ちょうど** ／ 虹 … **7枚ちょうど** ／ 無色（白+黒）… **7枚以下**
//   ② 同じ名前のカードは **7枚まで**
//   ※ **ONLYカードは1種類につき1枚まで**
//
// 🔴 **src/my-stack.js の buildMyStackNormalCards と同じ考え方**（あちらが正。ここは写し）。
//   揃っていないグループだけ標準へ落とす（全部捨てるより、直し忘れた1色だけが戻る方が事故が小さい）。
const MY_STACK_MAX_SAME = 7;
const MY_STACK_MAX_ONLY = 1;
// 🔴 ONLY カード（絵の左下に ONLY と印字）。**`count === 1` では代用できない**
//   （black-faded-cat や 1st の白は1枚刷りだが ONLY ではない）。
//   🔴 **src/cards-data-ex0.js の `only: true` と同じ顔ぶれ**（tools/check-cards.mjs が照合する）。
const ONLY_CARD_IDS = new Set<string>([
  "ex0-red-joyner",
  "ex0-orange-mccool",
  "ex0-yellow-little-mouse",
  "ex0-green-peterhood",
  "ex0-blue-jake",
  "ex0-pink-yaeza",
  "ex0-purple-vivian",
  "ex0-white-someones-shadow",
  "ex0-white-dragon",
  "ex0-black-vood-contract",
]);
// 無色（白・黒）は**1つの枠**として扱う（公式ルール①）。
function myStackGroupOf(color: string): string {
  return color === "white" || color === "black" ? "colorless" : color;
}
function buildDeckFromRecipe(
  recipe: unknown,
  baseCards: { id: string; color: string; count: number }[],
  sets: { id: string; color: string; count: number }[][],
): { id: string; color: string; count: number }[] {
  // 枠（グループごとの枚数）は標準の山札から数える。7色と虹は**ちょうど**、無色だけ**以下**。
  const quota: Record<string, { n: number; exact: boolean }> = {};
  for (const c of baseCards) {
    const g = myStackGroupOf(c.color);
    quota[g] = { n: (quota[g]?.n ?? 0) + (c.count ?? 1), exact: g !== "colorless" };
  }
  // 選べる札（リメイク＋0th拡張＋1st を全部。マイ山札はエディションを混ぜられる遊び方）。
  const byId = new Map<string, { id: string; color: string; count: number }>();
  for (const list of sets) for (const c of list) if (!byId.has(c.id)) byId.set(c.id, c);

  // 🔴 同じ id が2回来ても足し合わせない（足すと上限を越えられてしまう）。**最初の1つだけ**採る。
  const want = new Map<string, number>();
  for (const r of Array.isArray(recipe) ? recipe : []) {
    const id = String((r as { id?: unknown })?.id ?? "");
    if (!id || want.has(id)) continue;
    const n = Math.floor(Number((r as { count?: unknown })?.count) || 0);
    if (n > 0) want.set(id, n);
  }

  const out: { id: string; color: string; count: number }[] = [];
  for (const [g, q] of Object.entries(quota)) {
    const picked: { id: string; color: string; count: number }[] = [];
    let total = 0;
    for (const [id, raw] of want) {
      const c = byId.get(id);
      if (!c || myStackGroupOf(c.color) !== g) continue;
      const cap = ONLY_CARD_IDS.has(id) ? MY_STACK_MAX_ONLY : MY_STACK_MAX_SAME;
      const n = Math.min(raw, cap);
      if (n > 0) {
        picked.push({ id: c.id, color: c.color, count: n });
        total += n;
      }
    }
    // ⚠ 無色は「0枚」も正しい（7枚以下）。7色・虹は 0 なら必ず不正（exact）。
    const ok = q.exact ? total === q.n : total <= q.n;
    if (ok) out.push(...picked);
    else out.push(...baseCards.filter((c) => myStackGroupOf(c.color) === g).map((c) => ({ ...c })));
  }
  return out;
}


const FIRST_CARDS: { id: string; color: string }[] = [
  { id: "first-red", color: "red" },
  { id: "first-orange", color: "orange" },
  { id: "first-yellow", color: "yellow" },
  { id: "first-green", color: "green" },
  { id: "first-blue", color: "blue" },
  { id: "first-pink", color: "pink" },
  { id: "first-purple", color: "purple" },
];

// 1st EDITION のファーストカード（◯のジュエル）7種。
// 🔴 **src/cards-data-1st.js の FIRST_ED_FIRST_CARDS と同じ並び**（tools/check-cards.mjs が照合する）。
const FIRST_ED_FIRST_CARDS: { id: string; color: string }[] = [
  { id: "first-1st-red", color: "red" },
  { id: "first-1st-orange", color: "orange" },
  { id: "first-1st-yellow", color: "yellow" },
  { id: "first-1st-green", color: "green" },
  { id: "first-1st-blue", color: "blue" },
  { id: "first-1st-pink", color: "pink" },
  { id: "first-1st-purple", color: "purple" },
];

// ファーストカードの山を、その対局のカードセットに従って返す（クライアントの
// getFirstCards と同じ判断。ユーザー判断 2026-11-06）。
// ⚠ 知らない値が来たらリメイク（古いクライアントが cardSet を送ってこない場合も同じ）。
// 🔴 mixed は**色ごとにどちらか1枚**。14枚の山にすると同じ色のファーストが2人に配られる。
function firstPoolForCardSet(cardSet: string | null | undefined): { id: string; color: string }[] {
  if (cardSet === "1st") return FIRST_ED_FIRST_CARDS;
  if (cardSet === "mixed") {
    return FIRST_CARDS.map((c) => {
      const alt = FIRST_ED_FIRST_CARDS.find((f) => f.color === c.color);
      return alt && Math.random() < 0.5 ? alt : c;
    });
  }
  return FIRST_CARDS;
}

function shuffled<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function expandDeck(defs: { id: string; count?: number }[]): string[] {
  const ids: string[] = [];
  for (const def of defs) {
    for (let i = 0; i < (def.count ?? 1); i++) ids.push(def.id);
  }
  return ids;
}

// マイデッキ戦: プロフィールの my_deck（{ "<cardId>": <枚数>, ... } 形式）を cardId の配列へ
// 展開する。通常カード(NORMAL_CARDS)のidのみ受け付け、不正な値・負数は無視する
// （クライアント側 my-deck.js でも検証済みだが、サーバーでも防御的にフィルタする）。
const NORMAL_CARD_ID_SET = new Set(NORMAL_CARDS.map((c) => c.id));
function expandMyDeck(raw: any): string[] {
  if (!raw || typeof raw !== "object") return [];
  const ids: string[] = [];
  for (const [cardId, count] of Object.entries(raw)) {
    if (!NORMAL_CARD_ID_SET.has(cardId)) continue;
    const n = Math.max(0, Math.floor(Number(count) || 0));
    for (let i = 0; i < n; i++) ids.push(cardId);
  }
  return ids;
}

// マイデッキ戦F4/F5: ファースト色・ランダムデッキのサーバー側ロジック（src/my-deck.jsと揃える）。
const MYDECK_SPECIAL_COLORS = new Set(["white", "black", "rainbow"]);
const NON_SPECIAL_CARD_IDS = NORMAL_CARDS.filter((c) => !MYDECK_SPECIAL_COLORS.has(c.color)).map((c) => c.id);
const FIRST_COLORS = ["red", "orange", "yellow", "green", "blue", "pink", "purple"];
// 🔴 【2026-11-04・ユーザー判断「Aで！」】管理者が選べる黒（ノワール）のマイデッキを、
//   フレンドリーマッチでも効かせる。**"noir" は「色」ではない**（7色のロックスロットに
//   対応する番号が無い）ので、FIRST_COLORS には足さず**別の一覧**で受け付ける。
//   足してしまうと randomFirstColor() が黒を引いたり、`first-${色}` の組み立てが
//   `COLORS.indexOf("noir") === -1` のまま通って**存在しないスロットへ置いて壊れる**。
//   実際の配り方は BOOTSTRAP_GAME 側（ローカルの APPLY_SEAT_NOIR と同じ形）。
const SELECTABLE_FIRST_COLORS = [...FIRST_COLORS, "noir"];
function randomFirstColor(): string {
  return FIRST_COLORS[Math.floor(Math.random() * FIRST_COLORS.length)];
}
// おまかせ/タイムアップ/未選択のフォールバック: 非スペシャル通常7枚（同名7まで）。
function randomDeckCards(): Record<string, number> {
  const cards: Record<string, number> = {};
  for (let i = 0; i < 7; i++) {
    const pool = NON_SPECIAL_CARD_IDS.filter((id) => (cards[id] ?? 0) < 7);
    if (pool.length === 0) break;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    cards[pick] = (cards[pick] ?? 0) + 1;
  }
  return cards;
}
// 座席の selected_deck（クライアントが書いた解決済みデッキ）を安全に解釈する。無ければランダム。
function resolveSelectedDeck(raw: any): {
  cards: Record<string, number>;
  firstColor: string;
  pieceSkinIndex: number | null;
  petIndex: number | null;
  cardBackSetIndex: number | null;
} {
  const validColor = raw && SELECTABLE_FIRST_COLORS.includes(raw.firstColor) ? raw.firstColor : null;
  const cards = raw && raw.cards && typeof raw.cards === "object" ? raw.cards : null;
  const num = (v: any) => (typeof v === "number" ? v : null);
  if (cards && Object.keys(cards).length > 0) {
    return {
      cards,
      firstColor: validColor || randomFirstColor(),
      pieceSkinIndex: num(raw.pieceSkinIndex),
      petIndex: num(raw.petIndex),
      cardBackSetIndex: num(raw.cardBackSetIndex),
    };
  }
  return { cards: randomDeckCards(), firstColor: validColor || randomFirstColor(), pieceSkinIndex: null, petIndex: null, cardBackSetIndex: null };
}

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

// ---------------------------------------------------------------------------
// 型（src/state.jsのtokens/pilesと同じ形）
// ---------------------------------------------------------------------------
type Location =
  | { zone: "cell"; row: number; col: number }
  | { zone: "lock"; side: string; index: number }
  | { zone: "hand"; player: string }
  | { zone: "publicDraw"; player: string };

type Token = {
  id: string;
  kind: "card" | "piece";
  cardId?: string;
  faceUp?: boolean;
  color?: string;
  player?: string;
  location: Location;
  revealSource?: "manual" | "draw"; // 手札公開エリア（zone: "publicDraw"）内でのみ意味を持つ
  arrivalSuppressed?: boolean; // 続き59: 直前のMOVE_TOKENが「到達効果を得ない」移動だったか
  placed?: boolean; // ノワール（黒のファーストカード）: 「置いている」だけで正式なロックではない（7色勝利に数えない）
  myDeckOwner?: string; // マイデッキ戦: このカードがどの席のマイデッキ由来か（裏面の印。手札→盤面→奪取後も保持）
};

// マイデッキ戦では "myDeck-<seat>"（例 "myDeck-A"）というパイルも動的に持つため、
// 固定キーに加えて任意の文字列キーを許す（loadState/commitはObject.entriesで汎用的に扱う）。
type Piles = { deck: string[]; eternal: string[]; first: string[]; discard: string[]; [key: string]: string[] };

type PendingFinalLock = {
  tokenId: string;
  location: Location;
  attacker: string;
  queue: string[];
} | null;

// 🔴 stealCount ＝この接触で奪う枚数（省略時1）。0th拡張の紅の鉄拳の手札効果【追色S】
//   だけが「Sの２倍」を入れる。古い行（この欄が無い pending_contact）も読めるよう省略可にする。
type PendingContact = { attacker: string; defender: string; stealCount?: number } | null;

// タイマーオン/オフの承認待ち（続き64、src/state.jsのpendingTimerToggleと同じ形）。
type PendingTimerToggle = { requester: string; nextEnabled: boolean; queue: string[] } | null;

// 自動処理モードのオン/オフ承認待ち（続き66、src/state.jsのpendingAutoProcessingToggleと
// 同じ形）。timerConfigと違い、実際の有効値自体はサーバー側に持たせない
// （各クライアントが自分のisAutoProcessingEnabledを個別に持つ設定のため）。
type PendingAutoProcessingToggle = { requester: string; nextEnabled: boolean; queue: string[] } | null;

type TimerConfig = {
  enabled: boolean;
  initialHourglassStock: number;
  maxHourglassStock: number;
  ropeBaseSeconds: number;
  ropeExtensionSeconds: number;
  turnsToReplenishHourglass: number;
  reducedBaseSeconds: number;
} | null;

type GameState = {
  tokens: Token[];
  piles: Piles;
  activePlayers: string[];
  turnPlayer: string | null;
  turnNumber: number | null;
  roundNumber: number | null;
  startPlayer: string | null;
  pendingFinalLock: PendingFinalLock;
  pendingContact: PendingContact;
  pendingTimerToggle: PendingTimerToggle;
  timerConfig: TimerConfig;
  timerToggleRejectStreak: Record<string, number>;
  pendingAutoProcessingToggle: PendingAutoProcessingToggle;
  // 【#167・続き659】手番プレイヤーが「今どのフェイズまで進んだか」。
  //   { player, phase: "hand"|"move", turnNumber, moveActionTaken } | null（src/state.js と同じ形）。
  //   🔴 これまで型に無く、DBへも書いていなかったので**再読み込みで必ず消えていた**＝#167 が
  //   一度も効いていなかった（2026-11-03 に発覚）。列・保存・読み戻しをまとめて足した。
  turnPhase: { player: string; phase: string; turnNumber: number | null; moveActionTaken?: boolean } | null;
  myDeckMode: boolean; // マイデッキ戦か（BOOTSTRAP_GAMEで確定、対局中は不変）
};

// オンライン版では手札の表裏フラグをローカル版のような「自分がAかどうか」で決める必要が
// ない（マスキングはso7_game_seatsの持ち主判定だけで行うため）。ロックエリアは物理ルール通り
// 常に表向き、盤面マスへの新規配置は裏向き、という部分だけ移植する。
function faceUpForLocation(location: Location): boolean {
  if (location.zone === "hand") return true;
  if (location.zone === "lock") return true;
  if (location.zone === "publicDraw") return true; // 公開ドロー：誰が引いたか常に見える
  return false;
}
const isTable = (l: Location) => l.zone === "cell" || l.zone === "lock";

// 「公開ドロー」で引いたカードを、手札シャッフル・ターン終了のどちらかが起きた時点で
// 通常の手札へ合流させる（src/state.jsのmergePublicDrawIntoHandと同じロジック）。
function mergePublicDrawIntoHand(tokens: Token[], player: string): Token[] {
  return tokens.map((t) =>
    t.kind === "card" && t.location.zone === "publicDraw" && (t.location as { player: string }).player === player
      ? { ...t, location: { zone: "hand", player } }
      : t
  );
}

// ---------------------------------------------------------------------------
// reduce: src/state.jsのreduce()から、今回ポートする6ケースのみ移植したもの。
// ---------------------------------------------------------------------------
function reduce(current: GameState, action: any): GameState {
  switch (action.type) {
    case "MOVE_TOKEN": {
      const token = current.tokens.find((t) => t.id === action.tokenId);
      if (!token) return current;
      // src/state.jsのMOVE_TOKENケースと同じarrivalSuppressedの付与（続き59、
      // remote-move-animator.jsが試練の儀式・マスチェンジ等「到達効果を得ない」移動を
      // 誤って到達扱いしてしまうバグの対応）。
      const next: Token = { ...token, location: action.location, arrivalSuppressed: !!action.suppressArrival };
      if (token.kind === "card") {
        if (action.location.zone === "lock") {
          next.faceUp = true;
        } else if (!(isTable(token.location) && isTable(action.location))) {
          next.faceUp = faceUpForLocation(action.location);
        }
      // 🔴🔴【#876・続き891】**誰が表にしたかを覚える。**
      //   公式の用語集:「向きは、**オープンした、または場に表向きで置いたプレイヤー**から
      //   見て正の方向とする」。色者の移動先（円盤）はこの向きで読むので、覚えていないと
      //   **誰が出しても同じ向き**になる（報告 #876）。
      //   ⚠ **state に入れる**（クライアントのローカルな記録では、オンラインで他の人の画面に
      //     無い＝同じ盤面を別の向きで読んでしまう）。サーバーにも同じ処理が要る。
      //   ⚠ **表になった時だけ**書く（表のまま動かしても向きは変わらない）。
        if (next.faceUp && !token.faceUp) next.orientSeat = (action.by as string | undefined) ?? current.turnPlayer ?? null;
        // src/state.jsのMOVE_TOKENケースと同じ「手動配置」印付け。
        if (action.location.zone === "publicDraw" && token.location.zone !== "publicDraw") {
          next.revealSource = "manual";
        }
      }
      const rest = current.tokens.filter((t) => t.id !== action.tokenId);
      return { ...current, tokens: [...rest, next] };
    }
    // 🔴🔴【#877・続き890】**山札の一番上を、手札を経由せずそのまま捨て場へ。**
    //   ユーザー指摘「色者の効果の定義に捨て色を一度手札に入れるってありましたっけ？」
    //   ——**無い**。公式の用語集は「山札から1枚捨て」。それまでは「いったん手札へ引いて
    //   すぐ捨てる」作りだったので、**一瞬だけ手札が1枚増え**、獲得のお知らせまで出ていた。
    //   ⚠ 山札が空なら、捨て場をそのまま裏向きで山札へ戻してから捨てる（DRAW_FROM_PILE と
    //     同じノーシャッフルの補充。ここだけ別の決まりにしない）。
    case "DISCARD_TOP_OF_DECK": {
      let piles = current.piles;
      let deck = piles.deck as string[] | undefined;
      if ((!deck || deck.length === 0) && piles.discard.length > 0) {
        piles = { ...piles, deck: [...piles.discard].reverse(), discard: [] };
        deck = piles.deck;
      }
      if (!deck || deck.length === 0) return current;
      const cardId = deck[deck.length - 1];
      return { ...current, piles: { ...piles, deck: deck.slice(0, -1), discard: [...piles.discard, cardId] } };
    }
    case "DRAW_FROM_PILE": {
      // ユーザー要望「山札がなくなったら、自動でノーシャッフルで捨て場のカードを山札に
      // します。捨て場の一番上のカードが山札の一番下になります」。src/state.jsの
      // DRAW_FROM_PILEと同じ自動補充をサーバー側にもポートする（オンラインでも山札切れ時に
      // 自動で補充が効くように）。山札が空で捨て場に残りがあれば、まず捨て場をそのまま
      // 裏向きで山札へ戻す（ノーシャッフル＝reverse。捨て場をひっくり返すので、捨て場の
      // 一番上が新しい山札の一番下＝最後に引かれるカードになる）。
      let piles = current.piles;
      let pileArray = piles[action.pile as keyof Piles];
      if (action.pile === "deck" && (!pileArray || pileArray.length === 0) && current.piles.discard.length > 0) {
        piles = { ...current.piles, deck: [...current.piles.discard].reverse(), discard: [] };
        pileArray = piles.deck;
      }
      if (!pileArray || pileArray.length === 0) return current;
      const cardId = pileArray[pileArray.length - 1];
      piles = { ...piles, [action.pile]: pileArray.slice(0, -1) };
      const faceUp = faceUpForLocation(action.location);
      const newToken: Token = { id: uid("card"), kind: "card", cardId, faceUp, location: action.location };
      if (action.location.zone === "publicDraw") newToken.revealSource = "draw";
      return { ...current, piles, tokens: [...current.tokens, newToken] };
    }
    case "DRAW_FROM_MY_DECK": {
      // マイデッキ戦: ロックする代わりに、自分のマイデッキ("myDeck-<seat>")の一番上から
      // 1枚を手札へ加える（マイデッキ.txt）。マイデッキは山札ではないので補充はしない
      // （空なら何も起きない＝currentをそのまま返す）。seatは呼び出し元が自分の席を渡す。
      const seat: string = action.seat;
      const pileName = `myDeck-${seat}`;
      const myDeck = current.piles[pileName];
      if (!myDeck || myDeck.length === 0) return current;
      const cardId = myDeck[myDeck.length - 1];
      const piles = { ...current.piles, [pileName]: myDeck.slice(0, -1) };
      // マイデッキから引いた札は手札へ（location.zoneは通常 "hand"）。faceUpForLocationに従う。
      const faceUp = faceUpForLocation(action.location);
      // myDeckOwner: この札がマイデッキ由来であることの印（フェーズ5の裏面の印）。手札→盤面→
      // 奪取後もトークンに付いて回り、全員が所有者の裏面で見られる（マスクしない公開情報）。
      const newToken: Token = { id: uid("card"), kind: "card", cardId, faceUp, location: action.location, myDeckOwner: seat };
      return { ...current, piles, tokens: [...current.tokens, newToken] };
    }
    case "SEND_TOKEN_TO_PILE": {
      const token = current.tokens.find((t) => t.id === action.tokenId);
      if (!token) return current;
      const tokens = current.tokens.filter((t) => t.id !== action.tokenId);
      const pileArray = current.piles[action.pile as keyof Piles];
      const piles = { ...current.piles, [action.pile]: [...pileArray, token.cardId] };
      return { ...current, tokens, piles };
    }
    case "FLIP_TOKEN": {
      // 🔴【#876・続き891】裏→表にした人を覚える（MOVE_TOKEN と同じ理由。上の注を参照）。
      const tokens = current.tokens.map((t) =>
        t.id === action.tokenId && t.kind === "card"
          ? { ...t, faceUp: !t.faceUp, ...(!t.faceUp ? { orientSeat: (action.by as string | undefined) ?? current.turnPlayer ?? null } : {}) }
          : t
      );
      return { ...current, tokens };
    }
    // src/state.jsのREQUEST_CONTACT/RESPOND_CONTACTケースと同じロジック（ユーザー要望
    // 「接触処理の自動化」＋「接触を無効にする効果のカードが存在するので、接触される
    // プレイヤーには承認/拒否モーダルを出す」）。REQUEST_FINAL_LOCK/RESPOND_FINAL_LOCKと
    // 同じ「保留→承認で確定、却下ならそのまま消える」の2段階（承認者はdefenderの1人だけ
    // なのでqueueは無い）。
    case "REQUEST_CONTACT": {
      if (current.pendingContact) return current;
      // 🔴 stealCount ＝この接触で奪う枚数（既定1）。0th拡張の紅の鉄拳の手札効果【追色S】
      //   だけが「Sの２倍」を渡す。src/state.js の同じケースと同じロジック。
      //   古いクライアントは送ってこない＝1枚＝今までどおり。おかしな値は1枚に丸める。
      const stealN = Number.isFinite(action.stealCount) && action.stealCount >= 1 ? Math.floor(action.stealCount) : 1;
      return { ...current, pendingContact: { attacker: action.attacker, defender: action.defender, stealCount: stealN } };
    }
    // 「無作為に1枚」は隠し情報の抽選のため、クライアント側では行えずここ（サーバー）で
    // 行う必要がある——ゲート侵攻ボーナスの「手札を半分奪う」と全く同じ理由。相手の
    // ゲートに表向きのカードがあった場合の到達効果は、ここでは駒の位置を変えるだけに
    // とどめ、通常の移動と同じ経路（クライアント側のremote-move-animator.jsが
    // hydrateState後の差分検知で自動的に検知し、駒の持ち主自身の画面に到達モーダルを
    // 出す）に任せる。ゲート侵攻ボーナスの③（自分のゲートのカードを無条件で手札に
    // 加える）とは違い、ここでは到達モーダルでの通常の確認フローをそのまま使う。
    case "RESPOND_CONTACT": {
      const pending = current.pendingContact;
      if (!pending) return current;
      if (!action.approve) {
        return { ...current, pendingContact: null };
      }
      const defenderHand = current.tokens.filter(
        (t) => t.kind === "card" && t.location.zone === "hand" && (t.location as { player: string }).player === pending.defender
      );
      let tokens = current.tokens;
      if (defenderHand.length > 0) {
        // ユーザー要望「接触でカードを奪うときも、スリカエの時同様、儀式的に裏向きの
        // 手札からカードを奪うステップを入れてください」への対応（src/main.jsの
        // requestOpponentHandRitualPick）。action.stolenCardIdが渡された場合はそれを
        // 使う——これはdefender自身のクライアントが、defender自身の手札（元々全て
        // 見えている自分の手札）を裏向き・シャッフル表示して選ばせた結果のため、
        // 隠し情報の抽選という点での公平性は損なわない（サーバー側で改めて乱数を
        // 引き直す必要がない）。渡されなかった場合は従来通りサーバー側でランダムに選ぶ
        // （フォールバック、クライアントが未対応の場合の保険）。
        // 🔴 奪う枚数（既定1）。紅の鉄拳の手札効果【追色S】だけが「Sの２倍」を渡す。
        //   儀式で選ばれた1枚を必ず先に数え、足りない分だけ無作為に足す。相手の手札が
        //   それより少なければある分だけ（善処の原則）。src/state.js と同じロジック。
        const takeN = Number.isFinite(pending.stealCount) && (pending.stealCount ?? 0) >= 1 ? Math.floor(pending.stealCount!) : 1;
        const chosen = action.stolenCardId ? defenderHand.find((t) => t.id === action.stolenCardId) : null;
        const takeList: typeof defenderHand = [];
        if (chosen) takeList.push(chosen);
        for (const t of shuffled(defenderHand.filter((x) => !takeList.some((y) => y.id === x.id)))) {
          if (takeList.length >= takeN) break;
          takeList.push(t);
        }
        const takeIds = new Set(takeList.map((t) => t.id));
        tokens = tokens.map((t) =>
          takeIds.has(t.id)
            ? {
                ...t,
                location: { zone: "hand", player: pending.attacker },
                faceUp: faceUpForLocation({ zone: "hand", player: pending.attacker }),
              }
            : t
        );
      }
      // src/state.jsのRESPOND_CONTACTケースと同じロジック（ユーザー確認「Aが既にBのゲートに
      // いる状態でBに接触した場合、Bを自分のゲートへ強制移動させようとしても『1マスに駒は
      // 1つ』のためBはその場に留まる」）。この占有チェックが無いと、A（攻撃側）がB（防御側）
      // のゲートに乗っている間に接触が成立すると、Bの駒も同じマスへ移動させてしまい2つの駒が
      // 同一マスに重なってしまう。
      const side = SEAT_TO_SIDE[pending.defender];
      const homeGate = GATE_POSITIONS[side];
      const homeGateOccupied = tokens.some(
        (t) =>
          t.kind === "piece" &&
          t.player !== pending.defender &&
          t.location.zone === "cell" &&
          (t.location as { row: number; col: number }).row === homeGate.row &&
          (t.location as { row: number; col: number }).col === homeGate.col
      );
      if (!homeGateOccupied) {
        tokens = tokens.map((t) =>
          t.kind === "piece" && t.player === pending.defender ? { ...t, location: { zone: "cell", ...homeGate } } : t
        );
      }
      return { ...current, tokens, pendingContact: null };
    }
    // src/state.jsのSHUFFLE_HANDケースと同じロジック（手札シャッフルボタン）。
    // order_indexはコミット時に配列の並び順からそのまま再採番される（tokenToRow参照）ため、
    // ここで並び替えた配列を返すだけで、次回fetchAndHydrate時の手札の並びに反映される。
    case "SHUFFLE_HAND": {
      // src/state.jsのSHUFFLE_HANDケースと同じロジック。シャッフル前に、まだ手札へ
      // 合流していない公開ドローのカードがあれば先に合流させる。
      const hasPendingPublicDraw = current.tokens.some(
        (t) => t.kind === "card" && t.location.zone === "publicDraw" && (t.location as { player: string }).player === action.player
      );
      const mergedTokens = hasPendingPublicDraw ? mergePublicDrawIntoHand(current.tokens, action.player) : current.tokens;
      const handTokens = mergedTokens.filter(
        (t) => t.kind === "card" && t.location.zone === "hand" && (t.location as { player: string }).player === action.player
      );
      if (handTokens.length < 2) {
        if (!hasPendingPublicDraw) return current;
        return { ...current, tokens: mergedTokens };
      }
      const others = mergedTokens.filter(
        (t) => !(t.kind === "card" && t.location.zone === "hand" && (t.location as { player: string }).player === action.player)
      );
      return { ...current, tokens: [...others, ...shuffled(handTokens)] };
    }
    // #167: 手番プレイヤーの「今どのフェイズか」を共有ステートに残す（src/state.jsのSET_TURN_PHASEと同じ）。
    // これが無いと、オンライン対局中に再読み込みした人が必ずロックフェイズから再開し、
    // そのターン2枚目のロックができてしまっていた。書き込めるのは手番プレイヤー本人だけ
    // （actionのplayerは呼び出し元の実際の座席で上書き済み。下のeffectiveAction参照）。
    case "SET_TURN_PHASE": {
      if (action.player !== current.turnPlayer) return current;
      return {
        ...current,
        turnPhase: action.phase
          ? {
              player: action.player,
              phase: action.phase,
              turnNumber: action.turnNumber ?? current.turnNumber ?? null,
              moveActionTaken: !!action.moveActionTaken,
            }
          : null,
      };
    }
    case "SET_TURN_PLAYER": {
      return { ...current, turnPlayer: action.player, turnNumber: 1, roundNumber: 1, startPlayer: action.player };
    }
    case "NEXT_TURN": {
      if (!current.turnPlayer || current.activePlayers.length === 0) return current;
      const order = SEAT_ORDER.filter((p) => current.activePlayers.includes(p));
      const idx = order.indexOf(current.turnPlayer);
      const next = order[(idx + 1) % order.length];
      // ターンを終えるプレイヤー自身の公開ドローが残っていれば、ここで手札へ合流させる。
      const tokens = mergePublicDrawIntoHand(current.tokens, current.turnPlayer);
      return {
        ...current,
        tokens,
        // 【#167・続き659】新しいターンは「ロックフェイズから」が既定なので、前のターンの
        //   フェイズの記録は持ち越さない（restorableTurnPhase は turnNumber も見るので
        //   残っていても誤作動はしないが、DBに古い記録を残さない方が読み違えにくい）。
        turnPhase: null,
        turnPlayer: next,
        turnNumber: (current.turnNumber ?? 1) + 1,
        roundNumber: next === current.startPlayer ? (current.roundNumber ?? 1) + 1 : current.roundNumber ?? 1,
      };
    }
    // 新設: セットアップウィザードの代わりに、参加座席(action.players、時計回り順、
    // so7_game_seatsから組み立てる)へファーストカード+同色の駒を配り、盤面49マスへ
    // 山札を裏向きで配り、無作為にスタートプレイヤーを決める、という一連の初期化を
    // まとめて行う（SETUP_ASSIGN_FIRST_CARDS + SETUP_FILL_BOARD + SET_TURN_PLAYERの合体版）。
    case "BOOTSTRAP_GAME": {
      const players: { player: string; side: string; firstColor?: string }[] = action.players;
      const includeBlackWhite: boolean = !!action.includeBlackWhite;
      // ブーストモード（ユーザー要望）: src/state.jsのSETUP_ASSIGN_FIRST_CARDSと同じ処理を
      // サーバー側にもポートする。各プレイヤーのファーストカードの左右隣の色スロットに
      // 「効果なしファーストカード」(first-blank-<color>)を表向きでロックして開始する
      // （7色勝利のカウントに含む＝ブースト。idが"first-"始まりなので他のカードの効果の
      // 対象にもならない）。端の色は盤内の隣だけロックする。
      const boost: boolean = !!action.boost;

      // 🔴 ファーストカードもカードセットに従う（1st なら◯のジュエル、まぜるなら色ごとに抽選）。
      const 配るファースト = firstPoolForCardSet((action as { cardSet?: string }).cardSet);
      const firstPile = shuffled(expandDeck(配るファースト));
      const newTokens: Token[] = [];
      for (const { player, side, firstColor } of players) {
        // マイデッキ戦: ファーストは各自が選んだデッキの色（first-<color>）で配る。同じ色が
        // 被ってもよい（共有の firstPile からは取らない）。通常戦は従来通り無作為に配る。
        let cardId: string;
        let color: string;
        // 🔴 【2026-11-04】黒（ノワール）のマイデッキ。**"noir" は色として配れない**ので、
        //   ローカルの APPLY_SEAT_NOIR（src/state.js）とまったく同じ形にする:
        //   ①無作為に配った色のスロットへ `first-noir` を **placed: true** で置く
        //     （placed ＝「置いているだけ」＝victory.js の7色集計から除かれる）
        //   ②駒の色だけ "noir" にする
        //   ③ブーストの「効果なしファースト」はこの席には置かない（烙印と同じスロットに
        //     重なるため。#391 でローカル側が同じ理由で取り除いている）
        //   ⚠ 色スロットは**無作為のまま**でよい——ローカルも「普通に配ってから差し替える」
        //     ので、どの色の枠に置かれるかは元から運。
        // 🔴【#969・続き994】**マイデッキOFFの部屋でも黒で配る**（上で noir だけ拾っている）。
        //   ⚠ "noir" は COLORS に無いので、下の `COLORS.includes(firstColor)` は通らない
        //     ＝色スロットは今までどおり無作為に配られ、そこへ first-noir を置く形になる。
        const 黒のデッキ = firstColor === "noir";
        if (action.myDeckMode && firstColor && COLORS.includes(firstColor)) {
          color = firstColor;
          cardId = `first-${firstColor}`;
        } else {
          if (firstPile.length === 0) break;
          cardId = firstPile.pop()!;
          color = 配るファースト.find((c) => c.id === cardId)!.color;
        }
        const colorIndex = COLORS.indexOf(color);
        newTokens.push({
          id: uid("card"),
          kind: "card",
          cardId: 黒のデッキ ? "first-noir" : cardId,
          faceUp: true,
          ...(黒のデッキ ? { placed: true } : {}),
          location: { zone: "lock", side, index: colorIndex },
        });
        newTokens.push({
          id: uid("piece"),
          kind: "piece",
          color: 黒のデッキ ? "noir" : color,
          player,
          location: { zone: "cell", ...GATE_POSITIONS[side] },
        });
        if (boost && !黒のデッキ) {
          // 両端は色相環でラップアラウンド（赤なら橙と紫、紫なら赤と桃）。常に左右2枚ロック。
          const n = COLORS.length;
          for (const nb of [(colorIndex - 1 + n) % n, (colorIndex + 1) % n]) {
            newTokens.push({
              id: uid("card"),
              kind: "card",
              cardId: `first-blank-${COLORS[nb]}`,
              faceUp: true,
              location: { zone: "lock", side, index: nb },
            });
          }
        }
      }

      // 0th拡張のテストモード（管理者のみ・src/card-set.js）。開始を押した人の選択が
      // action.cardSet で届く。🔴 **山札を組むのはここだけ**なので、ここが見ないと
      // クライアントで何を選んでもオンラインではリメイクの山札になる。
      // 【続き744】部屋主が「みんなのマイ山札」を選んだ時は、そのレシピで組む（action.deckRecipe）。
      // 🔴 公式ルールの検めは buildDeckFromRecipe の中だけ（SQL は形しか見ていない）。
      const 山のレシピ = (action as { deckRecipe?: unknown }).deckRecipe;
      const cardPool = Array.isArray(山のレシピ) && 山のレシピ.length > 0
        ? buildDeckFromRecipe(山のレシピ, NORMAL_CARDS, [NORMAL_CARDS, EX0_NORMAL_CARDS, FIRST_ED_NORMAL_CARDS])
        : deckPoolForCardSet(action.cardSet);
      let pool = expandDeck(cardPool);
      if (!includeBlackWhite) {
        pool = pool.filter((cardId) => {
          const def = cardPool.find((c) => c.id === cardId)!;
          return def.color !== "white" && def.color !== "black";
        });
      }
      const shuffledPool = shuffled(pool);
      const boardCardIds = shuffledPool.slice(0, 49);
      const remainingDeck = shuffledPool.slice(49);
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 7; col++) {
          const i = row * 7 + col;
          newTokens.push({
            id: uid("card"),
            kind: "card",
            cardId: boardCardIds[i],
            faceUp: false,
            location: { zone: "cell", row, col },
          });
        }
      }

      const activePlayers = players.map((p) => p.player);
      const startPlayer = activePlayers[Math.floor(Math.random() * activePlayers.length)];

      const piles: Piles = {
        deck: remainingDeck,
        eternal: shuffled(expandDeck(FIRST_CARDS.map((c) => ({ id: c.id, count: 1 })))), // placeholder, overwritten below
        first: firstPile,
        discard: [],
      };
      // マイデッキ戦: 各席の持ち込みデッキ（handlerがプロフィールの my_deck から読んで
      // シャッフル済みの cardId 配列）を "myDeck-<seat>" パイルとして持たせる。中身は
      // so7_game_piles_visible が discard 以外は返さない（枚数のみ公開）ので、相手にも本人にも
      // 並び順・中身は見えず、残り枚数だけが分かる。
      const myDecks: Record<string, string[]> = action.myDecks ?? {};
      for (const seat of Object.keys(myDecks)) {
        piles[`myDeck-${seat}`] = Array.isArray(myDecks[seat]) ? myDecks[seat] : [];
      }
      return {
        tokens: newTokens,
        piles,
        activePlayers,
        turnPlayer: startPlayer,
        turnNumber: 1,
        roundNumber: 1,
        startPlayer,
        pendingFinalLock: null,
        pendingContact: null,
        pendingTimerToggle: null,
        timerConfig: action.timerConfig ?? null,
        timerToggleRejectStreak: {},
        pendingAutoProcessingToggle: null,
        myDeckMode: !!action.myDeckMode,
      };
    }
    // 最後のロック承認①②（src/state.jsのREQUEST_FINAL_LOCK/RESPOND_FINAL_LOCKケースと
    // 同じロジック）。
    case "REQUEST_FINAL_LOCK": {
      if (current.pendingFinalLock) return current;
      return {
        ...current,
        pendingFinalLock: {
          tokenId: action.tokenId,
          location: action.location,
          attacker: action.attacker,
          queue: action.queue,
        },
      };
    }
    case "RESPOND_FINAL_LOCK": {
      const pending = current.pendingFinalLock;
      if (!pending) return current;
      if (!action.approve) {
        return { ...current, pendingFinalLock: null };
      }
      const queue = pending.queue.slice(1);
      if (queue.length === 0) {
        const token = current.tokens.find((t) => t.id === pending.tokenId);
        if (!token) return { ...current, pendingFinalLock: null };
        const next: Token = { ...token, location: pending.location, faceUp: true };
        const rest = current.tokens.filter((t) => t.id !== pending.tokenId);
        return { ...current, tokens: [...rest, next], pendingFinalLock: null };
      }
      return { ...current, pendingFinalLock: { ...pending, queue } };
    }
    // タイマーオン/オフの承認①②（続き64、src/state.jsのREQUEST_TIMER_TOGGLE/
    // RESPOND_TIMER_TOGGLEケースと同じ「保留→queueの先頭から順に承認、誰か1人でも
    // 却下すればnullに戻す」パターン）。src/state.js側と違い、timer_configは
    // このサーバー側のGameStateにしか存在しない（クライアント側はso7_games.
    // timer_configを直接読むだけの別経路のため）ため、queueが空になった＝全員承認の
    // 瞬間にここでtimerConfig.enabledを実際に書き換える。3連続却下でリクエスト元が
    // 使えなくなるロックアウトも、公開情報（誰が何回連続で却下されたか）なので
    // timerToggleRejectStreakとしてここで管理し、そのままgamesPatchへ含める。
    case "REQUEST_TIMER_TOGGLE": {
      if (current.pendingTimerToggle) return current;
      if ((current.timerToggleRejectStreak?.[action.requester] ?? 0) >= 3) return current;
      // 続き68バグ修正: 承認が必要な他のアクティブプレイヤーが1人もいない
      // （queueが最初から空）場合、以前はpendingTimerToggleを承認待ちのまま作成する
      // だけで、それを解決するはずのRESPOND_TIMER_TOGGLEが一度も呼ばれる機会が無く
      // （承認者がいないため）、pendingTimerToggleが永久に残り続けてしまっていた。
      // ボタン側はpendingTimerToggleがある間ずっとdisabledになる設計のため、
      // 「ボタンを押しても何も起きない（実際は一度だけ内部的に壊れて、以後は
      // クリックしても早期returnするだけになっていた）」というユーザー報告の原因は
      // これだった。RESPOND_TIMER_TOGGLE側の「queueが空になった瞬間に即timerConfig
      // へ反映する」処理と同じことを、ここでも先に判定して行う。
      if (action.queue.length === 0) {
        return {
          ...current,
          timerConfig: current.timerConfig ? { ...current.timerConfig, enabled: action.nextEnabled } : current.timerConfig,
        };
      }
      return {
        ...current,
        pendingTimerToggle: {
          requester: action.requester,
          nextEnabled: action.nextEnabled,
          queue: action.queue,
        },
      };
    }
    case "RESPOND_TIMER_TOGGLE": {
      const pending = current.pendingTimerToggle;
      if (!pending) return current;
      if (!action.approve) {
        const streak = { ...(current.timerToggleRejectStreak ?? {}) };
        streak[pending.requester] = (streak[pending.requester] ?? 0) + 1;
        return { ...current, pendingTimerToggle: null, timerToggleRejectStreak: streak };
      }
      const queue = pending.queue.slice(1);
      if (queue.length === 0) {
        const streak = { ...(current.timerToggleRejectStreak ?? {}) };
        streak[pending.requester] = 0;
        return {
          ...current,
          pendingTimerToggle: null,
          timerToggleRejectStreak: streak,
          timerConfig: current.timerConfig ? { ...current.timerConfig, enabled: pending.nextEnabled } : current.timerConfig,
        };
      }
      return { ...current, pendingTimerToggle: { ...pending, queue } };
    }
    // 自動処理モードのオン/オフ承認①②（続き66、pendingTimerToggleと同じパターンだが、
    // 実際に反映する値自体は各クライアントが自分で持つ設定のためサーバー側では
    // 何も書き換えず、queueの進行管理だけを行う）。
    case "REQUEST_AUTO_PROCESSING_TOGGLE": {
      if (current.pendingAutoProcessingToggle) return current;
      return {
        ...current,
        pendingAutoProcessingToggle: {
          requester: action.requester,
          nextEnabled: action.nextEnabled,
          queue: action.queue,
        },
      };
    }
    case "RESPOND_AUTO_PROCESSING_TOGGLE": {
      const pending = current.pendingAutoProcessingToggle;
      if (!pending) return current;
      if (!action.approve) {
        return { ...current, pendingAutoProcessingToggle: null };
      }
      const queue = pending.queue.slice(1);
      if (queue.length === 0) {
        return { ...current, pendingAutoProcessingToggle: null };
      }
      return { ...current, pendingAutoProcessingToggle: { ...pending, queue } };
    }
    default:
      return current;
  }
}

// ---------------------------------------------------------------------------
// 相手ゲート侵攻ボーナス（src/gate-invasion.js・src/state.jsからの移植）。
// ローカル版は「奪う手札」「エターナルの山の一番上」をクライアント側で無作為抽選していたが、
// オンラインではどちらも隠し情報（RLSでマスクされクライアントから見えない）のため、
// サーバー（このEdge Function、サービスロールキーでマスク無しアクセス）側で抽選から
// 確定まで行う。NEXT_TURNアクションの処理直前（reduce()を呼ぶ前）に、参加中の全プレイヤーを
// 時計回り順に走査して適用する。
// ---------------------------------------------------------------------------
type GateInvasionEvent = {
  attacker: string;
  defender: string;
  stolenCount: number;
  stolenTokenIds: string[]; // 中身は誰にも公開しない（攻撃側自身は次回fetchAndHydrate後に自分の手札として解決できる）
  eternalCardId: string | null; // ロックは常に表向き＝公開情報なので実際のcardIdをそのまま含めてよい
  bumpedCards: { tokenId: string; cardId: string }[]; // 同上、常に公開情報
  gateCards: { tokenId: string; cardId: string | null; wasPublic: boolean }[]; // 元のfaceUpに従う。裏向きだった分はcardIdをnullにする
};

function findInvadedDefender(state: GameState, attacker: string): string | null {
  const piece = state.tokens.find((t) => t.kind === "piece" && t.player === attacker);
  if (!piece || piece.location.zone !== "cell") return null;
  const loc = piece.location as { zone: "cell"; row: number; col: number };
  for (const [side, pos] of Object.entries(GATE_POSITIONS)) {
    if (pos.row !== loc.row || pos.col !== loc.col) continue;
    const defender = SIDE_TO_SEAT[side];
    if (defender === attacker) return null; // 自分のゲートは対象外
    if (!state.activePlayers.includes(defender)) return null; // 空席のゲートは対象外
    return defender;
  }
  return null;
}

// steals（省略可）: 攻撃側が自分で選んだ「奪う手札トークンid」の対応表（attacker座席 -> tokenId[]）。
// ユーザー要望「ゲート侵攻でもスリカエのように奪う札を自分で選びたい」。クライアントがターン
// 終了前に相手の裏向き手札から選び、NEXT_TURNに添えて送る（main.jsのendTurn/state.jsのnextTurn）。
// 妥当（枚数一致＆全て相手の手札に実在）なら選択を採用し、そうでなければ従来通り無作為に奪う
// （＝古いクライアントや不正値に対する後方互換フォールバック）。
function applyGateInvasions(
  initial: GameState,
  steals?: Record<string, string[]>
): { state: GameState; events: GateInvasionEvent[] } {
  let state = initial;
  const events: GateInvasionEvent[] = [];
  const order = SEAT_ORDER.filter((p) => state.activePlayers.includes(p));

  for (const attacker of order) {
    const defender = findInvadedDefender(state, attacker);
    if (!defender) continue;

    // ①手札を半分（端数切り捨て）奪う。攻撃側が選んだ札(steals)が妥当ならそれを、無ければ無作為に。
    const defenderHand = state.tokens.filter(
      (t) => t.kind === "card" && t.location.zone === "hand" && (t.location as { player: string }).player === defender
    );
    const stealCount = Math.floor(defenderHand.length / 2);
    const chosen = steals?.[attacker];
    const chosenValid =
      Array.isArray(chosen) &&
      chosen.length === stealCount &&
      new Set(chosen).size === chosen.length &&
      chosen.every((id) => defenderHand.some((t) => t.id === id));
    const stolen = chosenValid ? defenderHand.filter((t) => (chosen as string[]).includes(t.id)) : shuffled(defenderHand).slice(0, stealCount);
    const stolenIds = new Set(stolen.map((t) => t.id));
    state = {
      ...state,
      tokens: state.tokens.map((t) =>
        stolenIds.has(t.id) ? { ...t, location: { zone: "hand", player: attacker }, faceUp: faceUpForLocation({ zone: "hand", player: attacker }) } : t
      ),
    };

    // ②エターナルカードを1枚無作為に獲得し、自分のロックエリアの対応する色にロックする。
    // そのスロットに既に何か（ファーストカードを除く）があれば、先に手札へ加える。
    let eternalCardId: string | null = null;
    const bumpedCards: { tokenId: string; cardId: string }[] = [];
    if (state.piles.eternal.length > 0) {
      const eternalPile = [...state.piles.eternal];
      eternalCardId = eternalPile.pop()!;
      // 🔴 1st EDITION の Eカードは id が "eternal-1st-red" のような形なので、
      //   "eternal-" を落とすだけだと "1st-red" になって COLORS に当たらない（-1 で壊れる）。
      //   **末尾の1語を色として読む**（"eternal-red" でも "eternal-1st-red" でも通る）。
      const color = eternalCardId.split("-").pop()!;
      const colorIndex = COLORS.indexOf(color);
      const side = SEAT_TO_SIDE[attacker];
      const bumpedTokens = state.tokens.filter(
        (t) =>
          t.kind === "card" &&
          t.location.zone === "lock" &&
          (t.location as { side: string }).side === side &&
          (t.location as { index: number }).index === colorIndex &&
          !!t.cardId &&
          !t.cardId.startsWith("first-")
      );
      const bumpedIds = new Set(bumpedTokens.map((t) => t.id));
      for (const t of bumpedTokens) bumpedCards.push({ tokenId: t.id, cardId: t.cardId! });
      const newEternalToken: Token = {
        id: uid("card"),
        kind: "card",
        cardId: eternalCardId,
        faceUp: true,
        location: { zone: "lock", side, index: colorIndex },
      };
      state = {
        ...state,
        tokens: [
          ...state.tokens.map((t) =>
            bumpedIds.has(t.id)
              ? { ...t, location: { zone: "hand", player: attacker }, faceUp: faceUpForLocation({ zone: "hand", player: attacker }) }
              : t
          ),
          newEternalToken,
        ],
        piles: { ...state.piles, eternal: eternalPile },
      };
    }

    // ③自分のゲートにあるカードを全て手札に加え、ゲートに帰還する
    const side = SEAT_TO_SIDE[attacker];
    const homeGate = GATE_POSITIONS[side];
    const gateTokens = state.tokens.filter(
      (t) =>
        t.kind === "card" &&
        t.location.zone === "cell" &&
        (t.location as { row: number; col: number }).row === homeGate.row &&
        (t.location as { row: number; col: number }).col === homeGate.col
    );
    const gateCards = gateTokens.map((t) => ({
      tokenId: t.id,
      cardId: t.faceUp ? t.cardId ?? null : null,
      wasPublic: !!t.faceUp,
    }));
    const gateIds = new Set(gateTokens.map((t) => t.id));
    state = {
      ...state,
      tokens: state.tokens.map((t) => {
        if (gateIds.has(t.id)) {
          return { ...t, location: { zone: "hand", player: attacker }, faceUp: faceUpForLocation({ zone: "hand", player: attacker }) };
        }
        if (t.kind === "piece" && t.player === attacker) {
          return { ...t, location: { zone: "cell", ...homeGate } };
        }
        return t;
      }),
    };

    events.push({
      attacker,
      defender,
      stolenCount: stealCount,
      stolenTokenIds: [...stolenIds],
      eternalCardId,
      bumpedCards,
      gateCards,
    });
  }

  return { state, events };
}

// エターナルカード7種（各色1種）。BOOTSTRAP_GAMEのeternal山づくり専用に、上のreduce内の
// placeholderをここで正しい構成に差し替える（NORMAL_CARDS/FIRST_CARDSと同じ場所に
// まとめて置くと長くなりすぎるため、値だけここに分離した）。
const ETERNAL_CARD_IDS = [
  "eternal-red",
  "eternal-orange",
  "eternal-yellow",
  "eternal-green",
  "eternal-blue",
  "eternal-pink",
  "eternal-purple",
];

// 1st EDITION の Eカード7種。🔴 ユーザー判断（2026-11-05）で**リメイクと同じ役回り**
//   ＝ゲート侵攻に成功したら、その色のロックエリアへ即ロック。
//   カードセットが "1st" の時だけ、エターナルの山がこれになる。
// 🔴 **src/cards-data-1st.js の FIRST_ED_ETERNAL_CARDS と同じ並び**（tools/check-cards.mjs が照合する）。
const FIRST_ED_ETERNAL_CARD_IDS = [
  "eternal-1st-red",
  "eternal-1st-orange",
  "eternal-1st-yellow",
  "eternal-1st-green",
  "eternal-1st-blue",
  "eternal-1st-pink",
  "eternal-1st-purple",
];

// エターナルの山を、その対局のカードセットに従って返す。
// ⚠ 知らない値が来たらリメイク（古いクライアントが cardSet を送ってこない場合も同じ）。
// ⚠ "mixed" も**リメイクのもの**（クライアントの getEternalCards と同じ判断。
//   7枚の山に14種を混ぜると、同じ色のEカードが2枚出る形も作れてしまう）。
function eternalPoolForCardSet(cardSet: string | null | undefined): string[] {
  return cardSet === "1st" ? FIRST_ED_ETERNAL_CARD_IDS : ETERNAL_CARD_IDS;
}

// ---------------------------------------------------------------------------
// DB <-> GameState 変換
// ---------------------------------------------------------------------------
async function loadState(db: any, gameId: string): Promise<{ state: GameState; version: number }> {
  const [{ data: gameRow }, { data: tokenRows }, { data: pileRows }] = await Promise.all([
    db.from("so7_games").select("*").eq("id", gameId).maybeSingle(),
    db.from("so7_game_tokens").select("*").eq("game_id", gameId).order("order_index", { ascending: true }),
    db.from("so7_game_piles").select("*").eq("game_id", gameId),
  ]);
  if (!gameRow) throw new Error("game_not_found");

  const tokens: Token[] = (tokenRows ?? []).map((r: any) => {
    const location: Location =
      r.zone === "cell"
        ? { zone: "cell", row: r.row, col: r.col }
        : r.zone === "lock"
        ? { zone: "lock", side: r.side, index: r.idx }
        : r.zone === "publicDraw"
        ? { zone: "publicDraw", player: r.hand_player }
        : { zone: "hand", player: r.hand_player };
    const token: Token = { id: r.token_id, kind: r.kind, location };
    // 続き60のarrivalSuppressed。kind問わず持ち得る汎用フラグ（src/state.jsの
    // MOVE_TOKENケースと同じ扱い）なので、card/pieceどちらの分岐にも依らずここで拾う。
    if (r.arrival_suppressed) token.arrivalSuppressed = true;
    // マイデッキ戦の所有者印（フェーズ5）。次回の書き戻しでも保持されるよう必ず拾う。
    if (r.my_deck_owner) token.myDeckOwner = r.my_deck_owner;
    if (r.kind === "card") {
      token.cardId = r.card_id;
      token.faceUp = r.face_up;
      if (r.reveal_source) token.revealSource = r.reveal_source;
    } else {
      token.color = r.color;
      token.player = r.piece_player;
    }
    return token;
  });

  const piles: Piles = { deck: [], eternal: [], first: [], discard: [] };
  for (const r of pileRows ?? []) {
    piles[r.pile_name as keyof Piles] = r.cards ?? [];
  }

  return {
    state: {
      tokens,
      piles,
      activePlayers: gameRow.active_players ?? [],
      turnPlayer: gameRow.turn_player,
      turnNumber: gameRow.turn_number,
      roundNumber: gameRow.round_number,
      startPlayer: gameRow.start_player,
      pendingFinalLock: gameRow.pending_final_lock ?? null,
      pendingContact: gameRow.pending_contact ?? null,
      pendingTimerToggle: gameRow.pending_timer_toggle ?? null,
      timerConfig: gameRow.timer_config ?? null,
      timerToggleRejectStreak: gameRow.timer_toggle_reject_streak ?? {},
      pendingAutoProcessingToggle: gameRow.pending_auto_processing_toggle ?? null,
      turnPhase: gameRow.turn_phase ?? null, // 【#167・続き659】
      myDeckMode: gameRow.my_deck_mode ?? false,
    },
    version: gameRow.version,
  };
}

function tokenToRow(t: Token, orderIndex: number) {
  const loc: any = t.location;
  return {
    token_id: t.id,
    kind: t.kind,
    card_id: t.cardId ?? null,
    face_up: t.faceUp ?? false,
    color: t.color ?? null,
    piece_player: t.player ?? null,
    zone: loc.zone,
    row: loc.zone === "cell" ? loc.row : null,
    col: loc.zone === "cell" ? loc.col : null,
    side: loc.zone === "lock" ? loc.side : null,
    idx: loc.zone === "lock" ? loc.index : null,
    hand_player: loc.zone === "hand" || loc.zone === "publicDraw" ? loc.player : null,
    reveal_source: t.revealSource ?? null,
    arrival_suppressed: t.arrivalSuppressed ?? false,
    my_deck_owner: t.myDeckOwner ?? null,
    order_index: orderIndex,
  };
}

// ブラウザ（別オリジンから動く静的サイト）から直接呼び出すため、CORS対応が必須。
// これが無いと、ブラウザが本番のPOSTリクエストの前に送る「OPTIONSプリフライト」に
// このFunctionが正しく応答できず、supabase-js側では「Failed to send a request to the
// Edge Function」という中身の分からないエラーになる（実際に何が悪いかはFunction側の
// ログを見ないと分からないため、原因特定しづらいハマりどころ）。
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

Deno.serve(async (req) => {
  // ブラウザが本番リクエストの前に送るプリフライト確認。ここで204+CORSヘッダーを
  // 返さないと、実際のPOSTリクエスト自体が送信されない。
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  try {
    if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) return json({ ok: false, error: "unauthorized" }, 401);
    const userId = userData.user.id;

    const body = await req.json();
    const gameId: string = body.game_id;
    const action = body.action;
    if (!gameId || !action?.type) return json({ ok: false, error: "bad_request" }, 400);

    const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // 部屋の参加確認: 呼び出し元がこの部屋に参加しているか（so7_game_seatsに行があるか）。
    // 参加した時点ではまだ座席(seat)は決まっていない（「ゲームを開始する」を押した瞬間に
    // ランダムに割り振られる）ため、BOOTSTRAP_GAME以外のアクションだけ、実際に座席が
    // 割り当て済み（seatがnullでない）ことも追加で要求する。
    const { data: seatRow } = await db
      .from("so7_game_seats")
      .select("seat")
      .eq("game_id", gameId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!seatRow) return json({ ok: false, error: "not_seated" }, 403);
    if (action.type !== "BOOTSTRAP_GAME" && !seatRow.seat) {
      return json({ ok: false, error: "no_seat_assigned" }, 403);
    }

    let effectiveAction = action;
    // #167: フェイズの記録は「呼び出し元の実際の座席」に強制する（他人のフェイズを
    // 書き換えられないように）。reduce側でも「手番プレイヤー本人か」を再確認している。
    if (action.type === "SET_TURN_PHASE") {
      effectiveAction = { ...action, player: seatRow.seat };
    }
    if (action.type === "BOOTSTRAP_GAME") {
      // 参加時は座席を選ばせていないため、ここで部屋の参加者全員(so7_game_seats)を集めて
      // ランダムに座席(A/B/C/D、最大4人)を割り振り、書き戻す。ゲームロジック(reduce)の
      // BOOTSTRAP_GAMEケース自体は既存のまま（players引数を要求する形）なので、ここで
      // 組み立てたplayersを差し込む。
      const { data: memberRows, error: memberErr } = await db.from("so7_game_seats").select("user_id").eq("game_id", gameId);
      if (memberErr) return json({ ok: false, error: memberErr.message }, 500);
      const memberIds = (memberRows ?? []).map((r: any) => r.user_id as string);
      if (memberIds.length < 2) return json({ ok: false, error: "not_enough_players" }, 400);

      // 座席の並び順はローカル版(src/game-setup.jsのAUTO_SEATS_BY_COUNT)と揃える:
      // 2人なら対面(A・C)、3人ならA・B・C、4人なら全員。2人だけ隣同士(A・B)にならないよう
      // 特別扱いする。
      const seatsForCount: Record<number, string[]> = {
        2: ["A", "C"],
        3: ["A", "B", "C"],
        4: ["A", "B", "C", "D"],
      };
      const seatsToUse = seatsForCount[memberIds.length] ?? SEAT_ORDER.slice(0, memberIds.length);
      const shuffledIds = shuffled(memberIds).slice(0, seatsToUse.length);
      const assignments = shuffledIds.map((uid, i) => ({ userId: uid, seat: seatsToUse[i] }));
      for (const a of assignments) {
        const { error: updErr } = await db
          .from("so7_game_seats")
          .update({ seat: a.seat })
          .eq("game_id", gameId)
          .eq("user_id", a.userId);
        if (updErr) return json({ ok: false, error: updErr.message }, 500);
      }
      // マイデッキ戦: 各席のユーザーが保存した my_deck を読み、シャッフルして席ごとの
      // デッキ(cardId配列)にする。プロフィールは本人しか読めないRLSだが、この関数は
      // サービスロール(db)で動くので全員分まとめて読める。読めなかった/空のデッキは空配列＝
      // 「マイデッキが無い」状態（ドローしても何も起きない、で無害。マイデッキ.txt）。
      let myDecks: Record<string, string[]> | undefined;
      const firstColorBySeat: Record<string, string> = {};
      // 🔴🔴【#969・続き994】**ノワールは「マイデッキ戦」の外でも選べる。**
      //   以前は座席行の selected_deck を読むのが myDeckMode の中だけだったので、
      //   **マイデッキOFFの部屋では黒を選んでも「いつもの7色」で始まっていた**（報告 #969）。
      //   ⇒ OFF の部屋でも座席行を読み、**firstColor が "noir" の時だけ**拾う。
      //   ⚠ デッキ・ペット・裏面は読まない——OFF の部屋の約束（マイデッキは使わない）は変えない。
      //   ⚠ 駒スキンだけは 0 に戻す（黒の駒には番号違いの絵が無く、noir-1.webp 等で404になる）。
      if (!action.myDeckMode) {
        const { data: seatRowsNoir } = await db
          .from("so7_game_seats")
          .select("user_id, selected_deck")
          .eq("game_id", gameId)
          .in("user_id", assignments.map((a) => a.userId));
        const noirByUser = new Map((seatRowsNoir ?? []).map((r: any) => [r.user_id as string, r.selected_deck]));
        for (const a of assignments) {
          const raw = noirByUser.get(a.userId);
          if (raw && typeof raw === "object" && (raw as any).firstColor === "noir") {
            firstColorBySeat[a.seat] = "noir";
            await db.from("so7_game_seats").update({ piece_skin_index: 0 }).eq("game_id", gameId).eq("user_id", a.userId);
          }
        }
      }
      if (action.myDeckMode) {
        myDecks = {};
        // F4/F5: 各席が「デッキ選択」で書いた selected_deck を読む（座席行はサービスロールで
        // 全員分読める）。未選択/空ならランダム7枚＋ランダム色にフォールバック。
        const { data: seatRows2 } = await db
          .from("so7_game_seats")
          .select("user_id, selected_deck")
          .eq("game_id", gameId)
          .in("user_id", assignments.map((a) => a.userId));
        const selByUser = new Map((seatRows2 ?? []).map((r: any) => [r.user_id as string, r.selected_deck]));
        for (const a of assignments) {
          const sel = resolveSelectedDeck(selByUser.get(a.userId));
          myDecks[a.seat] = shuffled(expandMyDeck(sel.cards));
          firstColorBySeat[a.seat] = sel.firstColor;
          // デッキの駒/ペット/裏面スキンを座席行へ一時上書き（非nullのみ。roster経由で全員の
          // 描画に反映される。プロフィール既定は書き換えない＝この対戦だけ）。
          const skinPatch: Record<string, number> = {};
          if (typeof sel.pieceSkinIndex === "number") skinPatch.piece_skin_index = sel.pieceSkinIndex;
          if (typeof sel.petIndex === "number") skinPatch.pet_index = sel.petIndex;
          if (typeof sel.cardBackSetIndex === "number") skinPatch.card_back_set_index = sel.cardBackSetIndex;
          if (Object.keys(skinPatch).length > 0) {
            await db.from("so7_game_seats").update(skinPatch).eq("game_id", gameId).eq("user_id", a.userId);
          }
        }
      }
      const players = assignments.map((a) => ({
        player: a.seat,
        side: SEAT_TO_SIDE[a.seat],
        firstColor: firstColorBySeat[a.seat],
      }));
      effectiveAction = { ...action, players, myDecks, myDeckMode: !!action.myDeckMode };
    }

    const { state: current, version } = await loadState(db, gameId);

    // ターンを進める直前に、相手ゲート侵攻ボーナスの対象者がいないか全員分チェックし、
    // 該当すれば適用する（ローカル版のgate-invasion.jsと同じ判定・処理を、隠し情報の
    // 抽選が必要な分だけサーバー側で行う）。該当者がいなければworkingStateはcurrentのまま。
    let workingState = current;
    let gateInvasionEvents: GateInvasionEvent[] = [];
    if (effectiveAction.type === "NEXT_TURN") {
      // 攻撃側が選んだ「奪う札」があれば渡す（無ければサーバーが無作為に選ぶ＝後方互換）。
      const steals = (effectiveAction as { gateInvasionSteals?: Record<string, string[]> }).gateInvasionSteals;
      const result = applyGateInvasions(workingState, steals);
      workingState = result.state;
      gateInvasionEvents = result.events;
    }

    const next = reduce(workingState, effectiveAction);

    // BOOTSTRAP_GAMEのeternal placeholderを正しい構成に差し替える
    // （reduce()内で仮の値を入れているのはETERNAL_CARD_IDSの定義位置の都合のため）。
    if (action.type === "BOOTSTRAP_GAME") {
      next.piles.eternal = shuffled(eternalPoolForCardSet((action as { cardSet?: string }).cardSet));
    }

    if (next === current) {
      // 何も変わらなかった（例: 山が空でDRAW_FROM_PILEが不発）場合は書き込みをスキップ。
      return json({ ok: true, unchanged: true });
    }

    const tokensJson = next.tokens.map((t, i) => tokenToRow(t, i));
    const pilesJson = Object.entries(next.piles).map(([pile_name, cards]) => ({ pile_name, cards }));
    const gamesPatch: any = {
      active_players: next.activePlayers,
      turn_player: next.turnPlayer,
      turn_number: next.turnNumber,
      round_number: next.roundNumber,
      start_player: next.startPlayer,
    };
    // ターンタイマー設定（基本時間・延長時間・初期/最大砂時計数・補充ターン数・有効/無効）を
    // 対局全体で共通の値に固定する。includeBlackWhiteと同じく、BOOTSTRAP_GAME実行時に
    // 部屋作成者のその時点のローカル設定を1回だけ書き込み、以後は対局中変更しない
    // （src/online.jsのstartGame()参照）。優先権自体の状態（priorityPlayer等）はここを
    // 経由しない——updateMyIdentity()と同じ「クライアントから直接テーブルへ書き込む」
    // パターンで別途同期する（隠す必要の無い公開情報のため）。
    if (action.type === "BOOTSTRAP_GAME" && action.timerConfig) {
      gamesPatch.timer_config = action.timerConfig;
    }
    // マイデッキ戦フラグを対局全体の固定値として1回だけ書き込む（timer_configと同じ扱い）。
    if (action.type === "BOOTSTRAP_GAME") {
      gamesPatch.my_deck_mode = !!action.myDeckMode;
    }
    // 対局が始まったら status を 'open'（＝ロビー・参加募集中）から 'playing'（＝対局中）へ進める。
    // これが今まで書かれておらず、開始後も status='open' のままだったため、(1) getMyActiveGames()
    // が status<>'open' で絞る「再接続で続けられる対局」の一覧に出ず、通信が切れて再読込すると
    // 進行中の対局が見つからずタイトルに戻る（#77の主因）、(2) 開始済みの部屋が listOpenRooms の
    // 参加募集一覧に残り続ける、という2つの症状が出ていた。SQLのcommit RPCは
    // status = coalesce(p_games_patch->>'status', status) なので、この1行で正しく遷移する。
    if (action.type === "BOOTSTRAP_GAME") {
      gamesPatch.status = "playing";
    }
    // 最後のロック承認: このアクションの時だけpending_final_lockを含める（保留が解消
    // された時はnullを明示的に含める）。それ以外のアクションはキー自体を含めないため、
    // SQL側のcoalesce()が現在値をそのまま維持する（supabase_setup_so7.sql参照）。
    if (effectiveAction.type === "REQUEST_FINAL_LOCK" || effectiveAction.type === "RESPOND_FINAL_LOCK") {
      gamesPatch.pending_final_lock = next.pendingFinalLock ?? null;
    }
    // 接触の承認待ち: 最後のロック承認と全く同じパターン（このアクションの時だけ
    // pending_contactを含める。保留解消時はnullを明示的に含める）。
    if (effectiveAction.type === "REQUEST_CONTACT" || effectiveAction.type === "RESPOND_CONTACT") {
      gamesPatch.pending_contact = next.pendingContact ?? null;
    }
    // タイマーオン/オフの承認（続き64）: 最後のロック承認・接触承認と同じパターンで
    // pending_timer_toggle/timer_toggle_reject_streakを含める。加えて、この2アクションの
    // 時だけtimer_configも常に含める（reduce()内で全員承認が完了した瞬間だけ実際に
    // enabledが書き換わる。それ以外のタイミングでは中身が変わらないまま同じ値を
    // 書き戻すだけなので無害）。
    if (effectiveAction.type === "REQUEST_TIMER_TOGGLE" || effectiveAction.type === "RESPOND_TIMER_TOGGLE") {
      gamesPatch.pending_timer_toggle = next.pendingTimerToggle ?? null;
      gamesPatch.timer_toggle_reject_streak = next.timerToggleRejectStreak ?? {};
      gamesPatch.timer_config = next.timerConfig ?? null;
    }
    // 自動処理モードのオン/オフ承認（続き66）: 最後のロック承認・タイマーオン/オフと
    // 同じパターン。
    if (effectiveAction.type === "REQUEST_AUTO_PROCESSING_TOGGLE" || effectiveAction.type === "RESPOND_AUTO_PROCESSING_TOGGLE") {
      gamesPatch.pending_auto_processing_toggle = next.pendingAutoProcessingToggle ?? null;
    }

    // 【#167・続き659】フェイズの記録。SET_TURN_PHASE と NEXT_TURN の両方で書く
    //   （NEXT_TURN は turnPhase を null に戻すので、消す方も保存しないと前のターンの
    //   記録が残り続けて「まだムーブフェイズの途中」と誤認される）。
    if (effectiveAction.type === "SET_TURN_PHASE" || effectiveAction.type === "NEXT_TURN") {
      gamesPatch.turn_phase = next.turnPhase ?? null;
    }

    const { error: commitErr } = await db.rpc("so7_apply_and_commit", {
      p_game_id: gameId,
      p_expected_version: version,
      p_games_patch: gamesPatch,
      p_tokens: tokensJson,
      p_piles: pilesJson,
    });
    if (commitErr) {
      const isConflict = String(commitErr.message ?? "").includes("version_conflict");
      return json({ ok: false, error: isConflict ? "version_conflict" : commitErr.message }, isConflict ? 409 : 500);
    }

    // 「もう一度遊ぶ」機能（src/online.jsのcheckRematchReadiness/setRematchReady、
    // supabase_setup_so7.sqlのrematch_ready参照）: 新しい対局が始まったので、次の
    // 対局終了時にまた素の状態から使えるよう、この部屋の全座席のrematch_readyを
    // falseへ戻す。失敗しても対局開始自体は既に成功しているため致命的ではない
    // （次回「もう一度遊ぶ」を押した時に古いtrueが残っていても、全員分揃わなければ
    // どのみち再開しないだけ）。
    if (action.type === "BOOTSTRAP_GAME") {
      await db.from("so7_game_seats").update({ rematch_ready: false }).eq("game_id", gameId);
    }

    // 他のクライアントへ「変わったよ」と知らせる（盤面データ自体は載せない。受け取った側は
    // 自分が見えるビューを取り直す）。actorSeat/actionTypeは常に含める——隠す必要の無い
    // 情報（誰が何のアクションを行ったか）で、turn-timer.jsのonStateChangeがオンライン中に
    // 「本当に優先権保持者本人の操作でロープをリセットすべきか」を判定するのに使う
    // （src/last-action-info.js参照）。ゲート侵攻ボーナスが発生した場合だけ、公開しても
    // 問題ない範囲の情報（誰が誰に侵攻したか・奪った枚数・エターナルカードの種類等。
    // 奪った手札の中身そのものは含めない）をgateInvasionEventsとして追加で送る。
    await db.channel(`game:${gameId}`).send({
      type: "broadcast",
      event: "state_changed",
      payload: {
        actorSeat: seatRow.seat,
        actionType: effectiveAction.type,
        ...(gateInvasionEvents.length > 0 ? { gateInvasionEvents } : {}),
      },
    });

    // 山から自分の手札へ引いた場合だけ、獲得ポップアップ用に実際のcardIdを返す
    // （それ以外の場合、呼び出し元に山の中身を教えてはいけない）。
    // ユーザー報告「ザ・ギャンブルで宣言色が出ているのに手札が全て捨てられない」の
    // 確定原因: publicDraw（表向き・全員に公開のゾーン、faceUpForLocationにより
    // 常にtrue）はzone==="hand"ではないため、この条件が常にfalseになりrevealedCardId
    // が常にnullで返っていた。src/card-effect-engine.jsのPUBLIC_DRAW_MATCHING_
    // DECLARED_COLOR_COUNT（src/main.jsのpublicDrawForEffect経由）はこの戻り値だけを
    // 頼りに宣言色との一致判定用のrevealedCardIdsを組み立てているため、オンライン対戦
    // では公開ドローで実際に何が出ても常に「何も一致しなかった」扱いになり、手札を
    // 全て捨てる処理が一切発動しなかった。publicDrawは元々全員に見える設計（盤面の
    // 状態自体に平文のcardIdが乗る、RLSで隠されるのはhand/deck等の非公開ゾーンだけ）
    // のため、ここで教えても山の中身を漏らすことにはならない。zone==="publicDraw"の
    // 場合も対象に含める（座席の所有者チェックは不要、公開情報のため誰が引いても良い）。
    let revealedCardId: string | null = null;
    if (action.type === "DRAW_FROM_PILE" && (action.location?.zone === "hand" || action.location?.zone === "publicDraw")) {
      const drawnToken = next.tokens[next.tokens.length - 1];
      if (
        drawnToken &&
        ((drawnToken.location.zone === "hand" && drawnToken.location.player === seatRow.seat) ||
          drawnToken.location.zone === "publicDraw")
      ) {
        revealedCardId = drawnToken.cardId ?? null;
      }
    } else if (action.type === "DRAW_FROM_PILE" && action.revealToActor && action.location?.zone === "cell") {
      // 試練の儀式専用（ユーザー要望2026-08-08「オンラインもローカル同様のじらしフリップに」）。
      // 山札から盤面(cell)へ“裏向き”で置いたカードの中身を、引いた本人（＝このリクエスト元）にだけ
      // 応答で返す。盤面のカード自体は伏せたまま（faceUpForLocationでcell=裏向き）＝他プレイヤーの
      // ビューには中身が出ない。応答はリクエストした本人にしか返らないため山札の中身は漏れない。
      const drawnToken = next.tokens[next.tokens.length - 1];
      if (drawnToken && drawnToken.location.zone === "cell") revealedCardId = drawnToken.cardId ?? null;
    }

    return json({ ok: true, revealedCardId });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
});
