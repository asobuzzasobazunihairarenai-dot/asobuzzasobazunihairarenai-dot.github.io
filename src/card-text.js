// カード面の「表示用テキスト」の言語ディスパッチャ。現在の言語(i18n)を見て、cardId ごとの
// テキストを返す。日本語(ja)は card-text.ja.js（生成物・原本）。別言語は card-text.<lang>.js を
// 同じ cardId キーで追加し、下の LANGS に載せるだけ。
//
// フォールバック方針（部分翻訳でも崩れないように）:
//  - そのカードが対象言語に無ければ、丸ごと ja を返す。
//  - 効果文/フレーバー/能力名は、対象言語のフィールドが空なら ja（原文）で表示（未訳の暫定表示）。
//  - titleRuby（ふりがな）は日本語専用。非ja言語では常に無し。
//  - カード名（name）は非ja言語のファイルだけが持つ。ja はここでは付けず、呼び出し側が
//    cards-data.js の日本語名にフォールバックする（getCardName 参照）。
import { getLang } from "./i18n.js";
import { CARD_TEXT_JA } from "./card-text.ja.js";
import { CARD_TEXT_EN } from "./card-text.en.js";
import { CARD_TEXT_EX0_JA } from "./card-text-ex0.ja.js";
import { CARD_TEXT_EX0_EN } from "./card-text-ex0.en.js";
import { CARD_TEXT_1ST_JA } from "./card-text-1st.ja.js";
import { CARD_TEXT_1ST_EN } from "./card-text-1st.en.js";
import { CARD_TEXT_OLD0TH_JA } from "./card-text-0th.ja.js";
import { CARD_TEXT_OLD0TH_EN } from "./card-text-0th.en.js";
import { CARD_TEXT_CF_JA } from "./card-text-cf.ja.js"; // 0thリメイクの限定カード（志炎者7枚・続き779）
import { CARD_TEXT_CF_EN } from "./card-text-cf.en.js";
import { CARD_TEXT_NEW_JA } from "./card-text-new.ja.js"; // 🔴【続き882】新しい無色カード3枚
import { CARD_TEXT_NEW_EN } from "./card-text-new.en.js";
// 🔴【続き908】ブーストの白紙カード7枚の日本語。**英語はここに足さない**——あちらは
//   `card-text.en.js` に名前と補足つきで元から在るので、そちらへ1行足した。
//   ⚠ こちらを別ファイルにしたのは、`card-text.ja.js` が生成物（走らせると丸ごと上書き）だから。
import { CARD_TEXT_BOOST_JA } from "./card-text-boost.ja.js";

// 🔴 0th拡張・1st EDITION・旧0th の文は**別ファイル**で持ち、ここで混ぜる。
//   card-text.ja.js は tools/gen-card-text.mjs が「カード効果　テキスト.txt」から
//   **丸ごと上書きして作る**ので、あちらに書き足すと次の生成で黙って消えるため。
const JA = { ...CARD_TEXT_JA, ...CARD_TEXT_EX0_JA, ...CARD_TEXT_1ST_JA, ...CARD_TEXT_OLD0TH_JA, ...CARD_TEXT_CF_JA, ...CARD_TEXT_NEW_JA, ...CARD_TEXT_BOOST_JA };
const EN = { ...CARD_TEXT_EN, ...CARD_TEXT_EX0_EN, ...CARD_TEXT_1ST_EN, ...CARD_TEXT_OLD0TH_EN, ...CARD_TEXT_CF_EN, ...CARD_TEXT_NEW_EN };
const LANGS = {
  ja: JA,
  en: EN,
};

export function getCardText(cardId) {
  const ja = JA[cardId] || null;
  const lang = getLang();
  if (lang === "ja" || !LANGS[lang]) return ja;
  const loc = LANGS[lang][cardId];
  if (!loc) return ja;                       // 未翻訳カードは丸ごと ja
  if (!ja) return { ...loc, titleRuby: "" };
  const pick = (k) => (loc[k] != null && loc[k] !== "" ? loc[k] : ja[k]); // 空は原文(ja)へ
  return {
    titleRuby: "",                           // ルビは日本語専用（非jaは無し）
    flavor: pick("flavor"),
    subtitle: pick("subtitle"),
    basic: pick("basic"),
    arrival: pick("arrival"),
    hand: pick("hand"),
    name: loc.name || undefined,             // 表示名は getCardName でも引ける
  };
}

// 🔴【続き906】**いまの言語に関わらず、日本語の文**を返す。
//   ルールの判定に使うためのもの（`untargetable-cards.js` が「これは他のカードの効果の
//   対象にならない。」と書いてあるかを見る）。**言語で挙動が変わってはいけない**ので、
//   `getCardText` ではなくこちらを使うこと——英語に切り替えただけで守りが外れる／増える、
//   という事故を作らないため。
export function getCardTextJa(cardId) {
  return JA[cardId] || null;
}

// 🔴【続き906】日本語の文の表そのもの（id → 文）。**書き換えないこと**（読むだけ）。
//   一覧を組む所（「この文を持つ札をぜんぶ数える」）のために開けてある。
export function getAllCardTextJa() {
  return JA;
}

// 表示用カード名。非ja言語はテキストデータの name を返し、無ければ null
// （呼び出し側が cards-data.js の日本語名にフォールバックする）。
export function getCardName(cardId) {
  const lang = getLang();
  if (lang === "ja") return null;
  const name = LANGS[lang]?.[cardId]?.name;
  return name || null;
}

// カードの「補足」（右クリック→カード補足 / 山札一覧 / マイデッキ編集で出る解説文）。
// 日本語の原本は cards-data.js の note（アプリ全体の正）なので、ここでは非ja言語の訳だけを返し、
// 無ければ null（呼び出し側が cards-data.js の日本語 note にフォールバックする）。
export function getCardNote(cardId) {
  const lang = getLang();
  if (lang === "ja") return null;
  const note = LANGS[lang]?.[cardId]?.note;
  return note || null;
}
