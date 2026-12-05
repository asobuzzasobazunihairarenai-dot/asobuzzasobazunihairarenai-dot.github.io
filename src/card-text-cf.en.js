// 0thリメイクの限定カード（志炎者7枚）の英語の文。
//
// 🔴 **このファイルは生成物です。手で直さない**（次の生成で消えます）。
//    直す時は tools/cf-text-source.json → node tools/gen-cf-text.mjs。
//
// ⚠ 旧0thにも「◯の志炎を待つ者」という**題名が同じ札**がある（公式サイトに掲載済み）。
//    こちらは「◯を待つ志炎者　-△△-」。**別物なので取り違えないこと**（続き776）。
// ⚠ 扱いは**拡張カード**（新しいエディションではない）。**パックではなく限定報酬**で配る。
// ⓘ 【志炎】＝「相手が、このカードと同色のカードの手札効果を使用した直後に限り、宣言できる」
//    ＝払うコストではなく**割り込みの窓**。**続き781 で実装済み**（既にある窓の仕組みに
//    `color` を1語足しただけで足りた）。続き900・901 で条件も詰めてある。
export const CARD_TEXT_CF_EN = {
  "cf-yellow-scintilla": { name: "Scintilla, Who Awaits the Yellow", flavor: "The beginning is always small, and dazzling.", basic: "", subtitle: "", arrival: "Each opponent may discard 1 yellow card from their hand; if they do, they draw 2. If at least 1 of them did so, place 2 cards from the deck face up on your own space.", hand: "Gain one of the following effects:\n・Place 1 card from the deck face up on your own space.\n・【Shien】Place 2 cards from the deck face up on your own space." },
  "cf-pink-flamma": { name: "Flamma, Who Awaits the Pink", flavor: "With every weave, the flame grows a little larger.", basic: "", subtitle: "", arrival: "Each opponent may discard 1 pink card from their hand; if they do, they draw 2. If at least 1 of them did so, draw 3 cards.", hand: "Gain one of the following effects:\n・Draw 1 card.\n・【Shien】Draw 3 cards." },
  "cf-red-ignis": { name: "Ignis, Who Awaits the Red", flavor: "Fire no longer waits for anyone's permission.", basic: "", subtitle: "", arrival: "Each opponent may discard 1 red card from their hand; if they do, they draw 2. If at least 1 of them did so, discard all cards on any 3 spaces.", hand: "Gain one of the following effects:\n・Discard all cards on any 1 space.\n・【Shien】Discard all cards on any 3 spaces." },
  "cf-orange-brand": { name: "Brand, Who Awaits the Orange", flavor: "The fruit in his arms is hot because it is still burning.", basic: "", subtitle: "", arrival: "Each opponent may discard 1 orange card from their hand; if they do, they draw 2. If at least 1 of them did so, add all cards adjacent to you to your hand.", hand: "Gain one of the following effects:\n・Add 1 card adjacent to you to your hand.\n・【Shien】Add all cards adjacent to you to your hand." },
  "cf-blue-candela": { name: "Candela, Who Awaits the Blue", flavor: "A single candle lights only what is within reach.", basic: "", subtitle: "", arrival: "Each opponent may discard 1 blue card from their hand; if they do, they draw 2. If at least 1 of them did so, each opponent discards down to 2 cards in hand.", hand: "Gain one of the following effects:\n・Each opponent discards 1 card from their hand.\n・【Shien】Each opponent discards down to 2 cards in hand." },
  "cf-green-ember": { name: "Ember, Who Awaits the Green", flavor: "Under the ash, something is still moving.", basic: "", subtitle: "", arrival: "Each opponent may discard 1 green card from their hand; if they do, they draw 2. If at least 1 of them did so, move the face-down cards on any 2 spaces to other spaces, keeping them face-down.", hand: "Gain one of the following effects:\n・Move the face-down card on any 1 space to another space, keeping it face-down.\n・【Shien】Move the face-down cards on any 2 spaces to other spaces, keeping them face-down." },
  "cf-purple-favilla": { name: "Favilla, Who Awaits the Purple", flavor: "Only once it becomes ash does the fire return to the earth.", basic: "", subtitle: "", arrival: "Each opponent may discard 1 purple card from their hand; if they do, they draw 2. If at least 1 of them did so, you are forced to move 3 spaces in one leap.", hand: "Gain one of the following effects:\n・You are forced to move 1 space.\n・【Shien】You are forced to move 3 spaces in one leap." },
};
