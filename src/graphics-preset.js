// 「見た目の重さ」を3段にまとめたもの（続き1077）。
//
// 🔴 なぜ要ったか: 重さに効くつまみは**6つ**あり（飛ぶ動き・到達の光・ずっと光る・
//   盤面の描き方・平らな2D・盤面に光を当てる）、しかも置き場所が
//   「動きが重い・カクつくとき」の中と管理者モードに分かれている。
//   重い端末の人は、畳まれた節を開いて**3つのチェックを順に外す**必要があった。
//   落ちる報告が9件ある以上、「いちばん軽くする」を1回で選べる方がいい。
//
// ⚠ **この葉は判断だけを持つ。** 設定を読み書きしない（import を1つも持たない）ので、
//   どこから呼んでも循環しないし、検査からも呼べる。
//   実際に当てるのは options-menu.js（setter を全部持っているのはあちら）。
//
// ⚠ **細かいつまみは消さない。** 段を選んだ後に、1つだけ戻したい人が必ずいる。
//   どの段にも当てはまらない時は「自分で選んだ設定」と出す（嘘をつかない）。
//
// ⚠ **標準の中身は、いまの既定と1つも違わない**（段を足したことで既定が変わらないように）。

// 軽い順。`flat` は盤面を平らな2D表示にするかどうか。
export const GRAPHICS_PRESETS = [
  { key: "light",    flightOff: true,  arrivalOff: true,  glowOff: true,  lit: false, flat: true,  device: true },
  { key: "medium",   flightOff: true,  arrivalOff: true,  glowOff: true,  lit: true,  flat: false, device: true },
  // 【続き1231】短い演出は残して、描き続ける重い物だけを減らす（device-light.js）。重い端末に勧めるのはこれ
  { key: "trim",     flightOff: false, arrivalOff: false, glowOff: false, lit: true,  flat: false, device: true },
  { key: "standard", flightOff: false, arrivalOff: false, glowOff: false, lit: true,  flat: false, device: false },
];

export const DEFAULT_GRAPHICS_PRESET = "standard";

// いまの設定がどの段に当てはまるか。どれでもなければ null（＝自分で選んだ設定）。
export function detectGraphicsPreset(now) {
  if (!now) return null;
  for (const p of GRAPHICS_PRESETS) {
    if (
      !!now.flightOff === p.flightOff &&
      !!now.arrivalOff === p.arrivalOff &&
      !!now.glowOff === p.glowOff &&
      !!now.lit === p.lit &&
      !!now.flat === p.flat &&
      !!now.device === p.device
    ) {
      return p.key;
    }
  }
  return null;
}

export function getGraphicsPreset(key) {
  return GRAPHICS_PRESETS.find((p) => p.key === key) || null;
}
