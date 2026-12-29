import { getCardBackSetIndex, backImagePath } from "./card-back-skins.js";
import { getLang } from "./i18n.js"; // UI英語化フェーズ12: ブーストカードの仮デザイン内の文字だけに使う
import { EX0_NORMAL_CARDS } from "./cards-data-ex0.js"; // 0th拡張の33種
import { FIRST_ED_NORMAL_CARDS, FIRST_ED_ETERNAL_CARDS, FIRST_ED_FIRST_CARDS } from "./cards-data-1st.js"; // 1st EDITION の19種＋E7種＋F7種
import { OLD0TH_NORMAL_CARDS } from "./cards-data-0th.js"; // 旧0th EDITION の19種（E・Fはリメイクのものを使う）
import { CF_NORMAL_CARDS } from "./cards-data-cf.js"; // 0thリメイクの限定カード（志炎者7枚・拡張カード／限定報酬）
import { NEW_NORMAL_CARDS } from "./cards-data-new.js"; // 🔴【続き882】新しい無色カード3枚（いまは「リメイク＋志炎者」の山札だけ）
import { getCardSet, CARD_SETS } from "./card-set.js"; // どのセットで山札を組むか
import { buildMixedNormalCards } from "./mixed-deck.js";
import { isMyStackActive, getMyStackRecipe, buildMyStackNormalCards } from "./my-stack.js"; // マイ山札（続き725） // 「まぜる」を通常のエディションと同じ枚数で組む

// 実際のカードデータ（docs/cards.md, docs/rulebook.mdより）。
// 「カード効果・カードデータはコードに埋め込まず、外部データとして持つ」という方針(CLAUDE.md)
// に沿って、ゲームロジック(state.js)や描画(main.js)から分離したこのファイルにまとめる。
// 到達効果・手札効果本文はカード画像自体に描かれているため含めない。noteはdocs/cards.mdの
// 「補足:」欄（画像には印刷されていない、ルール解釈の補足説明）を転記したもので、
// 山札一覧（deck-viewer.js）の「補足」ボタンで表示する。

// 通常カード19種、合計112枚（赤橙黄緑青桃紫は各色2種×7枚=98枚、虹1種×7枚、
// 無色(白黒)4種で合計7枚：色落ちキャットのみ1枚、他3種は2枚ずつ）。
export const NORMAL_CARDS = [
  { id: "red-jump-pad", name: "ジャンプ台", color: "red", count: 7, note: "「一気に移動」なので１マス目のカードや相手の駒等の有無は関係ない。" },
  { id: "red-counter-lock", name: "カウンターロック", color: "red", count: 7, note: "到達効果補足: 「１番少なくロックしている」とは、ロックしている枚数が１番少ないことである。手札効果補足: なし。" },
  { id: "orange-mass-change", name: "マスチェンジ", color: "orange", count: 7, note: "「３マス以内」とは、仮に３マス移動する場合に移動できる範囲のことである。「いる場所を入れ替える」とは駒を入れ替えるということ。自身の扱う駒の色はそのまま変わらない。「移動」ではないため入れ替え先の裏向きカードはオープンしない。ただし入れ替わり先に既に表向きのカードがあれば、その到達効果は発動する（発動者・相手とも、それぞれの入れ替わり先について）。到達効果で使った場合、相手が入れ替わった先＝マスチェンジ自身は再発動しない。マスチェンジが到達効果処理後に手札へ加わり、その下に表向きのカードが露出すれば、それが相手の到達効果として発動する。手札効果で使った場合も、入れ替わり先に表向きのカードがあれば到達効果を発動する。入れ替わりは同時のため、両者の入れ替わり先に表向きのカードがあれば両者とも発動し、処理順は処理順の原則（発動者から時計回り）に従う。" },
  { id: "orange-harvest-sow", name: "収穫と種まき", color: "orange", count: 7, note: "特になし。" },
  { id: "yellow-sleight-of-hand", name: "手品師の技 -スリカエ-", color: "yellow", count: 7, note: "特になし。" },
  { id: "yellow-gamble", name: "ザ・ギャンブル", color: "yellow", count: 7, note: "「ドロー」とは「山札から手札に加える」ことなので、手札をすべて捨てる際、この効果でドローしたカードもすべて捨てる。到達効果処理後に効果カード自身を手札に加えるため、このカードは捨てなくてもよい。" },
  { id: "green-joint-construction", name: "合同建設", color: "green", count: 7, note: "「何もないマス」とはカードもなくプレイヤーもいないマスのことである。複数のプレイヤーを対象にした効果は原則、効果の使用者から時計回りに効果を処理する（処理順の原則）。" },
  { id: "green-growing-trees", name: "増殖する樹々", color: "green", count: 7, note: "「何もないマス」とはカードもなくプレイヤーもいないマスのことである。「２マス以内」とは、仮に２マス移動する場合に移動できる範囲のことを示す。自分のいるマスも対象である。手札効果補足: カードの置かれているマスへも置くことができる。" },
  { id: "blue-slum-official", name: "スラム上がりの役人", color: "blue", count: 7, note: "複数のプレイヤーを対象にした効果は原則、効果の使用者から時計回りに効果を処理する（処理順の原則）。手札効果補足: 効果発動時に「このカードを捨てる」ため、「あなたの手札が１枚以下なら」のカウントの際にこのカード自身は含まない。" },
  { id: "blue-choosable-trap", name: "選べる罠", color: "blue", count: 7, note: "手札枚数が１枚以下のときは「あなたの手札を半分捨てる」は選べない（善処の原則）。自分のゲートにいるときは「あなたのゲートに強制移動する」は選べない。捨てれるロックカードが無いときは「あなたのロックしている1枚を捨てる」は選べない。全て選べないときは効果は不発。手札効果補足: カードの置かれているマスへも置くことができる。" },
  { id: "pink-party", name: "パーティー", color: "pink", count: 7, note: "※ デジタル版では、ゲームバランス調整のため、印刷されたカードから効果を一部変えています。この「パーティー」は、３つ目の選択肢を「相手１人を１マス移動させる（移動先の到達効果は得ない）」に変えています（印刷では「場の任意の２枚をオープンする。」）。 複数のプレイヤーを対象にした効果は原則、効果の使用者から時計回りに効果を処理する（処理順の原則）。移動先の「到達効果は発動しない」ので効果処理は行われておらず、そのカードは手札には加わらない。" },
  { id: "pink-present", name: "プレゼント", color: "pink", count: 7, note: "「１番少なくロックしている」とは、ロックしている枚数が１番少ないことである。手札効果補足: 「隣」とは前後左右のマスのことである。" },
  { id: "purple-trial-ritual", name: "試練の儀式", color: "purple", count: 7, note: "「隣」とは前後左右のマスのことである。移動先の「到達効果は発動しない」ので効果処理は行われておらず、そのカードは手札には加わらない。「この効果を繰り返す」ため、宣言色が出続ければ何マスでも移動できる。" },
  { id: "purple-sorry", name: "ゴメンナサイッ！", color: "purple", count: 7, note: "手札効果補足: 相手はこの効果の処理が終わった後で宣言していたカードをロックする。" },
  { id: "rainbow-shard", name: "なないろの欠片", color: "rainbow", count: 7, note: "手札効果のためハンドフェイズでロックする。ロック枚数の扱いは２枚である。内１枚が何らかの効果でなくなっても残りの１枚のロックは継続する。" },
  { id: "white-radiance", name: "なないろの巨光", color: "white", count: 2, note: "複数のプレイヤーを対象にした効果は原則、効果の使用者から時計回りに効果を処理する（処理順の原則）。「フェイズ」とは「ロックフェイズ」「ハンドフェイズ」「ムーブフェイズ」のことである。" },
  { id: "white-awakening", name: "白の意思の覚醒", color: "white", count: 2, note: "カードの下にある表向きのカードは対象ではない。（１番上の原則）" },
  { id: "black-faded-cat", name: "色落ちキャット", color: "black", count: 1, note: "複数のプレイヤーを対象にした効果は原則、効果の使用者から時計回りに効果を処理する（処理順の原則）。" },
  { id: "black-contract-brand", name: "誘惑の黒の烙印", color: "black", count: 2, note: "基本効果補足: ロックする際の捨てる２枚の手札の色は問わない。到達効果補足: 「置く」は「ロック」していることにはならない。（旧名: 黒の契約の烙印。idはblack-contract-brandのまま）" },
];

// エターナルカード7種、各色1種・1枚（相手ゲート侵攻ボーナスで獲得するボーナスカード）。
export const ETERNAL_CARDS = [
  { id: "eternal-red", name: "紅蓮の火山 ワイナウエア", color: "red", note: "１マスに複数枚のカードがあれば、それらをすべて捨てる。" },
  { id: "eternal-orange", name: "禁断の果実 マルメゴ", color: "orange", note: "効果の使用により手札をすべて捨てずに済んだ場合で、まだ橙のカードを持っている限り何度でも効果を使用できる。「なないろの欠片」をドローした場合は、すべての色を兼ねているため橙として処理し、手札をすべて捨て、あなたはこのターン移動できない。" },
  { id: "eternal-yellow", name: "黄金の宮殿 ドムス・ネロ", color: "yellow", note: "複数のプレイヤーを対象にした効果は原則、効果の使用者から時計回りに効果を処理する（処理順の原則）。" },
  { id: "eternal-green", name: "奇跡の森 マンズウッド", color: "green", note: "なし。" },
  { id: "eternal-blue", name: "月下の漂流船 プリドゥエン", color: "blue", note: "カードの置かれた場所も対象にできる。" },
  { id: "eternal-pink", name: "結ばれの一本桜 コノハナサクヤ", color: "pink", note: "効果の対象となった相手プレイヤーは「移動」扱いになるため、移動先のカードが裏向きであればオープンし到達効果を得る。相手をあなたの隣に移動させた後、ムーブフェイズで移動先がなく相手に接触することしかできない場合は、接触できないため、山札から自分の隣にカードを裏向きで置きターン終了となる。" },
  { id: "eternal-purple", name: "終わりなき化学 ゲンテクニーク", color: "purple", note: "自分の手札に加えるのは選んだマスの１番上のカードである。（１番上の原則）" },
];

// ファーストカード7種、各色1種・1枚（ゲーム開始前に配られる、駒と同色のカード）。
export const FIRST_CARDS = [
  { id: "first-red", name: "赤のキューブ フェニックス", color: "red", note: "追色により赤のカードを捨ててから使用するため、実質捨て場の上から２番目のカードは、効果使用前の捨て場の１番上のカードとなる。手に入れたカードが赤ならば、そのカードを捨て、もう一度効果を使えるが、意味のない行為になる場合のループ行為は禁止とする。" },
  { id: "first-orange", name: "橙のキューブ ハーベスト", color: "orange", note: "相手の駒が乗っているマスも対象にでき、対象のマスのカードの表裏は問わない。手札にまだ橙のカードを持っていれば、そのカードを捨てることで何度でも効果を使ってもよい。「あなたから２マス以内」とは、仮に２マス移動する場合に移動できる範囲のことを示す。自分のいるマスも対象である。" },
  { id: "first-yellow", name: "黄のキューブ サフラン", color: "yellow", note: "「あなたから２マス以内」とは、仮に２マス移動する場合に移動できる範囲のことを示す。自分のいるマスも対象である。" },
  { id: "first-green", name: "緑のキューブ ヴァーディアン", color: "green", note: "ドロー（手札に加える）とあるが、オープンした状態で相手プレイヤーに見える状態で公開したままにしておくのが望ましい。" },
  { id: "first-blue", name: "青のキューブ セレスティア", color: "blue", note: "複数のプレイヤーを対象にした効果は原則、効果の使用者から時計回りに効果を処理する（処理順の原則）。" },
  { id: "first-pink", name: "桃のキューブ セレナーデ", color: "pink", note: "ロックフェイズでカードを１枚ロックしていたとしても、このカードの手札効果でもう１枚ロックすることができる。" },
  { id: "first-purple", name: "紫のキューブ ディメンション", color: "purple", note: "「一気に移動」なので１マス目のカードや相手の駒等の有無は関係ない。「通常の移動」とはムーブフェイズで通常行う移動のこと。" },
];

// ブーストモード用の「効果なしファーストカード」（ユーザー要望）。ゲーム開始時に各プレイヤーの
// ファーストカードの左右隣の色スロットへロックされ、7色勝利のカウントに含まれる（＝ブースト）。
// 基本効果「他のカードの効果の対象にならない」は、idが "first-" で始まることで自動的に満たす
// （card-effect-engine.jsのisTargetableByOtherCardEffects参照）。実物の絵柄はまだ無いため、
// デザインは仮（色のベタ塗り＋"BOOST"表記）で、getCardImagePathがSVGデータURIを返す。
const BOOST_COLOR_JP = { red: "赤", orange: "橙", yellow: "黄", green: "緑", blue: "青", pink: "桃", purple: "紫" };
const BOOST_COLOR_HEX = {
  red: "#c70025", orange: "#ee781f", yellow: "#fabe00", green: "#22ac38", blue: "#1bb8ce", pink: "#f19ec2", purple: "#915da3",
};
export const BOOST_BLANK_FIRST_CARDS = Object.keys(BOOST_COLOR_JP).map((color) => ({
  id: `first-blank-${color}`,
  name: `${BOOST_COLOR_JP[color]}のブーストカード`,
  color,
  note: "ブーストモード用の効果なしファーストカード。効果は持たず、他のカードの効果の対象にもならない。",
  isBlankBoost: true,
}));
// 【#291/#296/#307】「スマホ（iPhone）だけブーストカードが描画されない」の対策。
// ブーストカードは**全カード中でただ1枚だけSVGで描いている**仮デザインで、他は全部 webp/png。
// 実機のスクリーンショットでは、盤面のカード・ファーストカード・駒はすべて描かれていて
// **ブーストカードだけが空のスロット**だった＝「SVGだから落ちている」以外に共通点が無い。
// 盤面はWebGL（three.js）で描いており、**SVG画像をWebGLのテクスチャに載せる経路は iOS Safari で
// 昔から不安定**（ラスタライズの扱いがブラウザごとに違う）。Playwright の WebKit では再現
// しなかったが、あれは Windows 上の WebKit で **iOS Safari とは描画の土台が別物**なので、
// 「WebKitで大丈夫だった」を根拠にしてはいけなかった（続き441の私の誤り）。
//
// そこで**SVGをやめ、同じ絵をcanvasに描いてPNGにして返す**。PNGはどの環境でも同じように
// デコードされ、WebGLのテクスチャにもそのまま載る。見た目は今までと同じ仮デザインのまま。
// canvasが使えない環境（Node上のテスト等、描画しないので実害は無い）ではSVGの文字列に戻す。
const boostCardImageCache = new Map(); // "色|言語" → data URI
function roundRectPath(ctx, x, y, w, h, r) {
  // ctx.roundRect は比較的新しい（iOS16未満に無い）ので、手で描く。
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function blankBoostCardDataUri(color) {
  const lang = getLang();
  const key = `${color}|${lang}`;
  const cached = boostCardImageCache.get(key);
  if (cached) return cached;
  const hex = BOOST_COLOR_HEX[color] || "#888888";
  const noEffect = lang === "en" ? "No effect" : "効果なし";
  try {
    if (typeof document === "undefined") throw new Error("no document");
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    const k = size / 200; // 元のSVG（200x200）の座標をそのまま使えるようにする倍率
    ctx.fillStyle = hex;
    roundRectPath(ctx, 0, 0, size, size, 16 * k);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.lineWidth = 5 * k;
    roundRectPath(ctx, 8 * k, 8 * k, 184 * k, 184 * k, 12 * k);
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold ${30 * k}px sans-serif`;
    ctx.fillText("BOOST", 100 * k, 98 * k);
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.font = `${17 * k}px sans-serif`;
    ctx.fillText(noEffect, 100 * k, 130 * k);
    const url = canvas.toDataURL("image/png");
    boostCardImageCache.set(key, url);
    return url;
  } catch (err) {
    // canvasが使えない環境（テスト等）だけ、従来のSVGへ落とす。
    return blankBoostCardSvgDataUri(color, noEffect);
  }
}
function blankBoostCardSvgDataUri(color, noEffect) {
  const hex = BOOST_COLOR_HEX[color] || "#888888";
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'>` +
    `<rect width='200' height='200' rx='16' fill='${hex}'/>` +
    `<rect x='8' y='8' width='184' height='184' rx='12' fill='none' stroke='rgba(255,255,255,0.65)' stroke-width='5'/>` +
    `<text x='100' y='98' font-size='30' font-family='sans-serif' font-weight='bold' fill='white' text-anchor='middle'>BOOST</text>` +
    `<text x='100' y='130' font-size='17' font-family='sans-serif' fill='rgba(255,255,255,0.9)' text-anchor='middle'>${noEffect}</text>` +
    `</svg>`;
  // 【#291/#296】「スマホだけブーストカードが描画されない」への対策。手元では Chromium/WebKit
  // ともPC幅・スマホ幅の4通りで正しく描画され再現できなかったが、この画像データ自体に不備が
  // あった: `data:image/svg+xml;utf8,` の `utf8` は**正しくないMIMEパラメータ**（正しくは
  // `charset=utf-8`）。厳しめのパーサーはこれを理由に読み込みを拒む。加えて、この文字列は
  // CSSの url("...") の中・WebGLのテクスチャ読み込み・<img> の3経路すべてを通るので、
  // パーセントエンコードのままだと経路ごとの解釈の違いを踏む余地が残る。
  // 最も広く確実に通る形（正しいcharset + base64）に変えた。日本語（「効果なし」）を含むので
  // btoa には必ず UTF-8 のバイト列を渡す（btoa は Latin-1 しか受け取れない）。
  const bytes = new TextEncoder().encode(svg);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `data:image/svg+xml;charset=utf-8;base64,${btoa(bin)}`;
}

// エイドス物語戦専用の「効果なしの黒いファーストカード」（ユーザー要望2026-08-15）。エイドス(C)は
// 通常の色付きファーストの代わりにこれを持つ。効果は一切持たず（CARD_EFFECTSに登録しない）、
// idが "first-" で始まるので他のカードの効果の対象にもならない（isTargetableByOtherCardEffects）。
// 絵柄はノワール・エイドス専用の駒スキンをそのまま使う（assets/cards/first-noir.webp、駒は
// assets/pieces/noir.webp）。FIRST_CARDS（通常の配布用の山）には入れないので、普通の対戦で
// 配られることはない（state.jsのAPPLY_SEAT_NOIRでエイドスのファーストだけ差し替える）。
export const NOIR_FIRST_CARD = {
  id: "first-noir",
  name: "黒のキューブ　ノワール",
  color: "noir",
  // 🔴【#900・続き912】補足を書き直した（ユーザーの問い「ノワールのカード補足ってでますか？」）。
  //   出てはいたが、中身が**古いうえに、カードに書いてあることの写し**だった:
  //     ・「エイドス専用」＝もう正しくない（マイデッキ戦の黒・ノワールのお試しでも使う）
  //     ・基本効果と手札効果をそのまま繰り返していた——続き888 から**文はカードの面に出る**ので、
  //       補足で繰り返しても読む人の役に立たない
  //   ⇒ **カードに書いていないこと**だけを書く（#895 の取り違えが起きた所をとくに）。
  note: "ロックエリアに置いたまま、何度でも使えます（ロックした札が他の効果で取り除かれてスロットが空けば、また使えます）。ロックできなかった時は、ドローも移動もしません（「そうしたなら」のため）。なお、ロックフェイズにふつうにロックした時はドローは付きません——ドローが付くのは、このカードの手札効果でロックした時だけです。",
  isNoir: true,
};

// カードid → 定義の逆引き（山札・手札等に入っている実際のトークンのcardIdから
// 名前・色を引くために使う）。
// 🔴 0th拡張の33種は**どのセットで遊んでいても逆引きできる**ようにここへ入れる。
//   切り替わるのは「山札に何を入れるか」だけで、名前・色・絵の引きは常に通る必要がある
//   （オンラインで相手が0th拡張のカードを出した時に、こちらが引けないと描けない）。
const ALL_CARDS = [
  ...NORMAL_CARDS, ...EX0_NORMAL_CARDS, ...FIRST_ED_NORMAL_CARDS, ...OLD0TH_NORMAL_CARDS, ...CF_NORMAL_CARDS,
  ...NEW_NORMAL_CARDS,
  ...ETERNAL_CARDS, ...FIRST_ED_ETERNAL_CARDS,
  ...FIRST_CARDS, ...FIRST_ED_FIRST_CARDS, ...BOOST_BLANK_FIRST_CARDS, NOIR_FIRST_CARD,
];
const CARD_BY_ID = new Map(ALL_CARDS.map((c) => [c.id, c]));

// 【続き725】マイ山札で遊ぶ時に、選べる札の全部（3セット分）。
//   ⚠ 遊んでいる人の画面に未公開の札が並ばないよう、**どこまで選ばせるかは画面側が決める**
//     （my-stack-editor.js）。ここは「選ばれた id を解決できる」ようにするだけ。
//   🔴【続き779】志炎者7枚（限定報酬）もここに入れる。my-stack-editor.js は**2つ目以降のセットを
//     「持っている札」だけに絞る**（`copiesOf(id, true) > 0`）ので、**配られるまでは誰の画面にも出ない**。
//     ⚠ 山札に入れられるのは**7枚**（ONLY の「1種類1枚まで」ではない＝ユーザー判断 2026-11-21）。
export const MY_STACK_SETS = [NORMAL_CARDS, EX0_NORMAL_CARDS, FIRST_ED_NORMAL_CARDS, CF_NORMAL_CARDS];

// 🔴🔴【#1060・続き1142】**この対局の山札の中身は1回だけ決めて、ずっと同じものを返す。**
//   「まぜる」の山札は白黒を **Math.random() で選び直す**ので、呼ぶたびに顔ぶれが変わっていた。
//   呼ぶ所は3つ（state.js の山札・リセット・SETUP_FILL_BOARD）＋ deck-viewer の一覧 ＝
//   **山札・盤面・一覧がそれぞれ別の抽選**になり、「対局に出た札が一覧に無い」（報告 #1060）
//   が起きていた。⇒ セット（とマイ山札）が同じ間は**同じ配列を返す**。
//   ⚠ 新しい対局のたびに引き直したいので、state.js の対局開始で rerollDeckNormalCards() を呼ぶ。
let 山札の写し = null;
function 山札の鍵() {
  return getCardSet() + "|" + (isMyStackActive() ? JSON.stringify(getMyStackRecipe()) : "");
}
// 新しい対局を始める時に呼ぶ（次の getDeckNormalCards でもう一度抽選する）。
export function rerollDeckNormalCards() {
  山札の写し = null;
}
export function getDeckNormalCards() {
  const 鍵 = 山札の鍵();
  if (山札の写し && 山札の写し.鍵 === 鍵) return 山札の写し.list;
  const list = 山札を組む();
  山札の写し = { 鍵, list };
  return list;
}
// 【続き1231】途中の対戦へ戻る時に、山札一覧の顔ぶれを引き直さない（match-save.js）。
export function exportDeckList() {
  return getDeckNormalCards().map((c) => [c.id, c.count]);
}
/** ⚠ 版（card-set.js の lockCardSetForGame）を決めた後に呼ぶ。 */
export function importDeckList(list) {
  const 札 = (list ?? []).map(([id, count]) => CARD_BY_ID.has(id) && { ...CARD_BY_ID.get(id), count }).filter(Boolean);
  if (札.length) 山札の写し = { 鍵: 山札の鍵(), list: 札 };
}
function 山札を組む() {
  // 🔴【続き725】マイ山札。**色ごとの合計は標準と同じまま**、その色の中の内訳だけ差し替える。
  //   ⚠ オンラインでは my-stack.js 側が黙っている（山札を組むのはサーバーだけなので）。
  if (isMyStackActive()) {
    return buildMyStackNormalCards(MY_STACK_SETS, getMyStackRecipe(), 標準の山札());
  }
  return 標準の山札();
}

// 山札に入れる「通常カード」を、いま選ばれているカードセットに従って返す。
//
// ⚠ 0th拡張には**虹が無い**（なないろの欠片はリメイクのものと一字一句同じなので作っていない）。
//   そのため 0th拡張の山札には、リメイクの rainbow-shard をそのまま足して 112 枚にする。
// ⚠ 0th拡張には**ファーストカード・エターナルカードが無い**。そちらはリメイクのものを使う
//   （ユーザー確認済み）。ここが返すのは通常カードだけなので、その2種には影響しない。
// ⚠ 1st EDITION も同じで、**虹（なないろの欠片）だけリメイクのものを使い回す**
//   （印字が一字一句同じなので作っていない＝0th拡張と同じ）。Eカード・Fカードは別の山なので
//   ここには出てこない（1st のEカードは入れていない＝続き665 の申し送り参照）。
// マイ山札を使わない時の山札（＝今までの getDeckNormalCards の中身そのまま）。
function 標準の山札() {
  const set = getCardSet();
  const rainbow = NORMAL_CARDS.find((c) => c.id === "rainbow-shard");
  if (set === CARD_SETS.EX0) {
    return rainbow ? [...EX0_NORMAL_CARDS, rainbow] : [...EX0_NORMAL_CARDS];
  }
  if (set === CARD_SETS.FIRST_ED) {
    return rainbow ? [...FIRST_ED_NORMAL_CARDS, rainbow] : [...FIRST_ED_NORMAL_CARDS];
  }
  // ⚠ 旧0th も同じで、**虹（なないろの欠片）だけリメイクのものを使い回す**（印字が一字一句同じ）。
  //   Eカード・Fカードもリメイクのものをそのまま使う（ユーザー判断 2026-11-19）ので、
  //   getEternalCards / getFirstCards には旧0thの枝を足していない＝既定のまま。
  if (set === CARD_SETS.OLD_0TH) {
    return rainbow ? [...OLD0TH_NORMAL_CARDS, rainbow] : [...OLD0TH_NORMAL_CARDS];
  }
  // 🔴【2026-11-06・続き671】ユーザー指示「混ぜるときは山札の総枚数は通常エディションの
  //   枚数にしてください。たとえば赤は全部で１４枚に…その中で混ぜるカードのバランスが
  //   なるべく均等になるように」。以前は3セットを**そのまま繋げていた**ので赤だけで42枚・
  //   合計322枚になっていた。組み方は src/mixed-deck.js の冒頭に書いてある。
  //   🔴【続き840】ユーザー指示「混ぜるには旧0th混ぜよう！」⇒ **4セット目に旧0th**を足した。
  //     枚数の決まり（7色×14・虹7・白4・黒3＝112枚）は変わらない（種類が 64 → 78 に増えるだけ）。
  if (set === CARD_SETS.MIXED) {
    return buildMixedNormalCards(NORMAL_CARDS, EX0_NORMAL_CARDS, FIRST_ED_NORMAL_CARDS, OLD0TH_NORMAL_CARDS);
  }
  // 🔴【続き782】リメイク ＋ 志炎者。管理者のテスト用。
  //   🔴【続き878】**各2枚**（ユーザー指示 2026-11-28「しえんしゃとリメイクを混ぜる版では
  //     しえんしゃは2枚ずつにしよう！」）。続き782 は各1枚だった。
  //   ⚠ 志炎者の count は 7（山札に入れられる枚数）だが、ここでは **2枚ずつ**に上書きする。
  //   ⚠ 元の定義を書き換えない（**写しを作る**）——同じ配列を他所も見ているので、
  //     ここで count を書き換えると図鑑やマイ山札の表示まで 2 になる。
  //   🔴 **サーバー（supabase/functions/so7-apply-action.ts）にも同じ枝と同じ枚数が要る。**
  //     片方だけ直すと、CPU戦とオンラインのフレンドリーマッチで山札が食い違う
  //     （続き840 で旧0thがまさにそうなっていた）。`check-cards` が両方を照合する。
  if (set === CARD_SETS.REMAKE_CF) {
    // 🔴【続き882】ユーザー指示 2026-11-28: **新しい無色カード3枚をここへ混ぜる**。
    //   112枚に収めるため、同じ山札から抜くもの（ユーザー指示そのまま）:
    //     ・なないろの巨光(2) ／ 色落ちキャット(1) ／ 誘惑の黒の烙印(2)  … 計5枚
    //     ・**7色とも2枚ずつ**（志炎者を2枚ずつ入れた14枚ぶんの相殺）… 計14枚
    //   ⚠ 各色は2種あるので、**どちらも1枚ずつ**減らす（7→6・7→6）。片方だけ2枚減らすと
    //     その札だけ薄くなる。
    //   ⚠ 結果この山札には**黒が1枚も入らない**（抜いた3枚が黒と巨光だったため）。
    //   算数: 7色 6×2×7=84 ＋ 虹7 ＋ 白(覚醒2＋幼体1＋箱猫1＋白塔3)=7 ＋ 志炎者14 ＝ **112**。
    //   🔴 **サーバー（so7-apply-action.ts）にも同じ山札が要る**（check-cards が照合する）。
    const 抜く = new Set(["white-radiance", "black-faded-cat", "black-contract-brand"]);
    const 色を減らす = new Set(["red", "orange", "yellow", "green", "blue", "pink", "purple"]);
    const 土台 = NORMAL_CARDS.filter((c) => !抜く.has(c.id)).map((c) =>
      色を減らす.has(c.color) ? { ...c, count: (c.count ?? 1) - 1 } : { ...c }
    );
    return [...土台, ...CF_NORMAL_CARDS.map((c) => ({ ...c, count: 2 })), ...NEW_NORMAL_CARDS.map((c) => ({ ...c }))];
  }
  return NORMAL_CARDS;
}

// エターナルカードの山を、いま選ばれているカードセットに従って返す。
//
// 🔴 1st EDITION には**専用のEカード7種がある**。ユーザー判断（2026-11-05）で
//   「1stのエターナルの基本効果（手札にあるならロックエリアを全部手札に加える）は無くして、
//   リメイク同様に侵攻成功したら即ロックでいい」となったので、**役回りはリメイクと同じ**
//   ＝この山から1枚取って、その色のロックエリアへ表向きでロックする。
// ⚠ 0th拡張には Eカードが無いので、あちらはリメイクのものを使う（ユーザー確認済み）。
// ⚠ 「まぜる」も**リメイクのもの**にしてある（7枚の山に14種を混ぜると、どの色が出るかが
//   運になりすぎるうえ、同じ色のEカードが2枚出る形も作れてしまう）。
export function getEternalCards() {
  return getCardSet() === CARD_SETS.FIRST_ED ? FIRST_ED_ETERNAL_CARDS : ETERNAL_CARDS;
}

// ファーストカードの山を、いま選ばれているカードセットに従って返す。
//
// ユーザー判断（2026-11-06）:「今後プレイするエディションを選択できるようにします。その際に
//   そのEDITIONのファーストカードにするようにしよう。混ぜる場合は0thと1st両方のファースト
//   カードの中からゲーム開始時にランダムに配るようにしよう。」
//
// 🔴 「まぜる」は **色ごとに「リメイク／1st」のどちらか1枚**を選ぶ（14枚の山にはしない）。
//   14枚にすると**同じ色のファーストが2人に配られる**形ができてしまい、7色勝利の
//   数え方（色スロット）とロックエリアの前提が崩れる。getEternalCards と同じ判断。
// ⚠ 0th拡張には**ファーストカードが無い**（続き649 で確認済み）ので、リメイクのものを使う。
export function getFirstCards() {
  const set = getCardSet();
  if (set === CARD_SETS.FIRST_ED) return FIRST_ED_FIRST_CARDS;
  if (set === CARD_SETS.MIXED) {
    return FIRST_CARDS.map((c) => {
      const alt = FIRST_ED_FIRST_CARDS.find((f) => f.color === c.color);
      return alt && Math.random() < 0.5 ? alt : c;
    });
  }
  return FIRST_CARDS;
}

// 【続き1123】**ある札の全部**（id だけ）。カードの文字が枠からはみ出していないかを
//   129種ぜんぶ描いて測る台（ユーザー指示「はみ出てるカードを総点検して」）のための口。
//   ⚠ 遊びには使わない。山札に何を入れるかは getDeckNormalCards() が決める。
export function getAllCardIds() {
  return ALL_CARDS.map((c) => c.id);
}
export function getCardDefinition(cardId) {
  return CARD_BY_ID.get(cardId);
}

// 実物のカード画像（画像素材/配下、assets/cards/にコピーしてcardIdをそのままファイル名にした
// もの）。プレイマット画像と同じ理由で、実際の絵柄はgit管理・公開リポジトリには含めない
// （.gitignoreの/assets/cards/参照）。画像自体にタイトル・色・効果テキストまで描かれているため、
// 表向きの時はこの画像を表示するだけでよく、別途テキストを重ねて表示する必要はない。
export function getCardImagePath(cardId) {
  // cardIdがnull（オンラインで中身が隠れた裏向き札・特定できなかった札など）の時に
  // `assets/cards/null.webp` を取りに行って404になるのを防ぐ（#67ほか、コンソール/不具合
  // 報告のノイズ源）。中身不明の札は「表画像の代わりに裏面」を返すのが最も無難なフォールバック。
  if (!cardId) return getCardBackImagePath(null);
  // ブーストモードの効果なしファーストカードは実画像がまだ無いため、仮の色ベタ塗りSVGを返す。
  const def = CARD_BY_ID.get(cardId);
  if (def?.isBlankBoost) return blankBoostCardDataUri(def.color);
  // 🔴 0th拡張（0th EDITION 拡張）は**文字を焼き込んだ画像を作らない**（文字はアプリが描く＝
  //   そうしないと英語に切り替えられない。tools/check-cards.mjs も『assets/cards には置かない』を
  //   検査している）。ところが**生のURLを使う所**（飛翔ゴースト・霧散演出・山札一覧の img）が
  //   あり、そこで必ず404になっていた（0th拡張でCPU戦を回して初めて分かった）。
  //   文字なしの下地へ振り替える——文字は乗らないが、**絵が出ないより良い**。
  //   🔴 **1st EDITION も同じ**（続き665）。prefix を2か所に散らさないよう1つの関数にまとめた
  //   ——4つ目のセットを足した人が、同じ穴をもう一度掘らないように。
  if (hasNoPrintedFace(cardId)) return getCardBlankPath(cardId);
  return `assets/cards/${cardId}.webp`;
}

// 「文字を焼き込んだ画像（assets/cards/）を持たない」カードか。
// 0th拡張・1st EDITION は文字をアプリが描くので、あちらには置かない（検査もそうなっている）。
export function hasNoPrintedFace(cardId) {
  if (typeof cardId !== "string") return false;
  // 文字入りの絵を持つカードは除く（いまは該当なし＝hasBakedCardFace 参照）。
  if (hasBakedCardFace(cardId)) return false;
  // 🔴【#761・続き803】**志炎者（cf-）を足し忘れていた。** すぐ上の getCardImagePath に
  //   「4つ目のセットを足した人が、同じ穴をもう一度掘らないように」と書いてあるのに、
  //   続き779 で志炎者を足した時に**ここだけ漏れた**。絵は assets/cards-blank/ に在るのに
  //   `assets/cards/cf-*.webp` を取りに行って **404** になっていた
  //   （マイデッキ編集に並べた実測で出た。山札一覧・霧散演出・飛翔ゴーストでも同じ）。
  // 🔴🔴【続き888】**リメイクの札も「下地＋アプリが描く文字」にそろえた**
  //   （ユーザーの問い「焼かれたやつをやめたらどうかな？」）。
  //   調べたら、リメイクの効果文は **ja・en の両方がデータに在り**（card-text.ja/en.js）、
  //   **カードの面はもともとアプリが描いていて英語にも切り替わっていた**
  //   （実測: 同じ12枚で日本語945字 → 英語1838字）。焼いた絵は**下に敷いてあるだけ**で、
  //   その上をアプリの文字の帯が覆っていた＝**日本語の文字を二重に持っていた**。
  //   ⇒ 下地（assets/cards-blank/、34種とも在ることを確認）に切り替えると、
  //     **見た目は変わらないまま**（実測: 文字12/12・はみ出し0・404なし）、
  //     同じ文を2か所で持たなくて済む。
  //   ⚠ **焼いた絵（assets/cards/）は消さない**（公開済みの素材は消さない決まり）。
  //     戻したくなったら、この return を元の接頭辞の並びに戻すだけ。
  //   ⓘ 戻す時の形（続き888 より前）:
  //     return cardId.startsWith("ex0-") || cardId.startsWith("1st-") || cardId.startsWith("0th-")
  //       || cardId.startsWith("cf-") || cardId.startsWith("new-")
  //       || cardId.startsWith("eternal-1st-") || cardId.startsWith("first-1st-");
  return true;
}

// 「カードの絵に文字が焼き込まれている」カードか（＝アプリは文字を描かず、絵をそのまま出す）。
//
// 絵に文字が焼き込まれているカード（その上からアプリが文字を描くと二重になるので画像モードで出す）。
// 🔴 2026-11-06（続き668）時点で**該当なし**。
//   1st EDITION の Fカード7種は、しばらく印刷データ（完成カードそのもの）を暫定で当てていて
//   ここに載っていたが、ジュエル版の文字無しの絵（tools/make-jewel-first.mjs）へ差し替えたので
//   外した。⇒ 7枚とも英語に切り替わり、効果文を直せば画面にも反映される。
// ⚠ 関数は**残す**。また文字入りの絵を当てる日が来た時の入口
//   （card-face-display.js の showCardFace と、下の hasNoPrintedFace が見ている）。
export function hasBakedCardFace(cardId) {
  return false;
}

// 「イラストのみ」版のカード画像（assets/cards-illust/配下、cardIdをそのままファイル名に）。
// ユーザー要望「盤面（場・捨て場・ロックエリア）のカードは遠景でテキストが読めないので、
// イラストだけのカード画像で表示したい。ホバー拡大や手札は通常のテキストあり画像のまま」。
// 盤面描画側（board-card-display.jsのisBoardIllustOnly()がONのとき）だけがこれを使う。
// 全カード分の画像が揃っているが、念のため未定義（ブーストの効果なしカード等）は通常画像へ。
export function getCardIllustPath(cardId) {
  const def = CARD_BY_ID.get(cardId);
  if (def?.isBlankBoost) return blankBoostCardDataUri(def.color);
  return `assets/cards-illust/${cardId}.webp`;
}

// 「テキスト無し」版のカード画像（assets/cards-blank/配下、cardIdをそのままファイル名に）。
// 枠・仕切り線・装飾・イラスト・エンブレム・色枠は含むが、タイトル・効果文・フレーバー等の
// 「テキスト」だけが空欄のブランク画像。card-renderer.js がこれを土台に、アプリ側でテキストを
// 重ねて表示する（ユーザー合意「テキストのみアプリ側／それ以外は画像」）。全33種＋ノワールを
// 用意済み。未定義（ブースト等）はイラスト版へフォールバック。
export function getCardBlankPath(cardId) {
  const def = CARD_BY_ID.get(cardId);
  if (def?.isBlankBoost) return blankBoostCardDataUri(def.color);
  return `assets/cards-blank/${cardId}.webp`;
}

// 裏面は「通常カード」「エターナルカード」「ファーストカード」でデザインが違う（物理カードと
// 同じ）。idの接頭辞（"eternal-"/"first-"）で判別する。
// cardIdがnullの場合（オンライン対戦で、本当に中身が見えない裏向きカード・他人の手札を
// 描画する時。so7_game_tokens_visibleビューがマスクした結果、真にcardIdが分からない）は
// 通常カードの裏面にフォールバックする（このオンライン対戦の第一弾では盤面49マスは
// 通常カードのみで構成されるため、実用上はこれで正しい）。
// どの「セット」の裏面画像を使うかは、通常はプレイヤー自身だけのローカルな見た目の好み
// （card-back-skins.js）に従う。ただしマイデッキ戦フェーズ5では、マイデッキ由来の札は
// 「所有者が設定した裏面」で全員に見せる必要があるため、backSetIndexOverride で所有者の
// 裏面セットindexを渡せるようにする（呼び出し側 main.js の cardBackImageForToken 参照）。
export function getCardBackImagePath(cardId, backSetIndexOverride) {
  const idx = typeof backSetIndexOverride === "number" ? backSetIndexOverride : getCardBackSetIndex();
  if (!cardId) return backImagePath("normal", idx);
  if (cardId.startsWith("eternal-")) return backImagePath("eternal", idx);
  if (cardId.startsWith("first-")) return backImagePath("first", idx);
  return backImagePath("normal", idx);
}
