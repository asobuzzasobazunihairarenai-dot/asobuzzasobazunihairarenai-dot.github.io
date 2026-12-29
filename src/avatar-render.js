import { setThumbSrc } from "./image-thumbs.js";

// アバターの値（絵文字1文字 / Googleプロフィール画像URL / ローカルのアバター画像パス）を
// 実際にDOMへ描画する共通ロジック。以前はmain.js・turn-timer.jsにそれぞれ軽量複製されて
// いたが、駒スキン画像への差し替え時にturn-timer.js側の判定が古いまま（http(s)://のみ対応）
// 残っていたバグ、さらにgame-setup.jsのスタートプレイヤー通知では複製すらされておらず
// textContentへ直接パスを突っ込んでいたバグ、と同じ種類の不具合が2回続けて起きたため、
// 1箇所にまとめた。

export function isImageAvatar(avatar) {
  // 末尾がクエリ文字列(?v=...)やハッシュ付きでも画像として認識する（アップロード済み
  // アバターやキャッシュ避けで path.webp?v=timestamp の形になることがある。以前は $ で
  // 拡張子が末尾のものしか通さず、クエリ付きの画像パスが生テキストで表示されるバグがあった）。
  return typeof avatar === "string" && (/^https?:\/\//.test(avatar) || /\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(avatar));
}

// ローカルのアバター画像は色ごとに正面(front)・左向き(left)・右向き(right)の3バリエーションが
// 用意されている（player-identity.jsのDEFAULT_AVATARS/AVATAR_OPTIONSは常にfront版を
// 「そのプレイヤーが選んだアバター」の正規の値として保持する）。表示する場所（盤面上のどの
// 席か、ステータスエリアか等）によって向きだけを差し替えたい時にこの関数を使う。
// Googleプロフィール画像等、front/left/right接尾辞を持たないアバター（isImageAvatarがtrueでも
// マッチしない）はバリエーションが無いため、そのまま返す（向き替え不可）。
export function getAvatarVariant(avatar, direction) {
  if (typeof avatar !== "string") return avatar;
  const m = avatar.match(/^(.*)-(?:front|left|right)(\.[a-zA-Z0-9]+)$/);
  if (!m) return avatar;
  return `${m[1]}-${direction}${m[2]}`;
}

// ユーザー要望「残りロックが3つになったら対応するアバターに変更」への対応。
// 画像素材/アバター/アバター2（-aura-awakened接尾辞）をassets/avatars/へ
// {color}-{front,left,right}-awakened.webpとしてコピー済み。Google/絵文字アバター等、
// front/left/right接尾辞を持たない（＝アバター1のローカル画像ではない）ものには
// 覚醒版が存在しないため、その場合は元のavatarをそのまま返す。
export function getAwakenedVariant(avatar) {
  if (typeof avatar !== "string") return avatar;
  const m = avatar.match(/^(.*-(?:front|left|right))(\.[a-zA-Z0-9]+)$/);
  if (!m) return avatar;
  return `${m[1]}-awakened${m[2]}`;
}

// ユーザー要望「残りロックが1つになったらアバター3（激昂版）に変更」への対応。
// 画像素材/アバター/アバター3（-aura-enraged接尾辞）をassets/avatars/へ
// {color}-{front,left,right}-enraged.webpとしてコピー済み（当初pngで提供されたため
// 拡張子を.pngに固定していたが、後にユーザーが軽量なwebp版に差し替えたため、
// getAwakenedVariantと同様に元の拡張子をそのまま使う形に戻した）。
export function getEnragedVariant(avatar) {
  if (typeof avatar !== "string") return avatar;
  const m = avatar.match(/^(.*-(?:front|left|right))(\.[a-zA-Z0-9]+)$/);
  if (!m) return avatar;
  // 氷海王の正面だけ、初めに入れた絵が別の人の物だった。差し替えたので名前が違う（端末の控えに残った古い絵を使わせない）
  if (m[1].endsWith("avatar-blue-ice-sea-king-front")) return `${m[1]}2-enraged${m[2]}`;
  return `${m[1]}-enraged${m[2]}`;
}

// 【2026-11-04・#505】既定は**小さい版**（256px角）を貼る。盤面の席は最大74px＝dpr3でも
// 222pxなので、見た目は変わらないのにメモリは 2.25MB → 0.25MB になる（実測）。
// 🔴 大きく出す所（自分のステータスの大きいアバター・勝利画面）だけ { large: true } を渡す。
//    既定を「小さい方」にしてあるのは、**新しく足した表示が黙って重くならないようにする**ため
//    （足し忘れると少しぼやけるだけで済む／逆だと誰も気づかないまま重くなる）。
export function applyAvatarContent(el, avatar, opts) {
  if (isImageAvatar(avatar)) {
    let img = el.querySelector("img.avatar-image");
    if (!img) {
      img = document.createElement("img");
      img.className = "avatar-image";
      el.textContent = "";
      el.appendChild(img);
    }
    if (opts && opts.large) img.src = avatar;
    else setThumbSrc(img, avatar);
  } else {
    el.querySelector("img.avatar-image")?.remove();
    el.textContent = avatar;
  }
}
