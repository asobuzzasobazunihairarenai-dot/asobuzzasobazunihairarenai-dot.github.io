// ゲーム内通貨の所持金額表示（ユーザー要望「ヘルプボタンの横に通貨アイコンと所持金額を
// 表示させたい」）。#help-button・#my-page-button・#options-menu-buttonと同じ並びの
// さらに左隣（画面右上）に置く常設ウィジェット。未ログイン・ローカルモードでは通貨自体が
// 存在しない（アカウントに紐づく残高のため）ので0のまま表示する。
// ユーザー要望「所持金表示のアイコンをクリックすると『ショップ』『所持金について』の
// 二つのプルダウンが出るようにしてほしい」への対応で、クリック時に直接ショップ
// （shop.js、online.jsのopenShop経由）を開くのをやめ、小さな2択メニューを出すように
// した。「所持金について」はお金がどんな時にもらえるかの説明パネルを開く。

import { getCachedUser, getMyCurrencyBalance, openShop } from "./online.js";
import { onCardPacksChange, isCollectionReady } from "./card-packs.js"; // 【#888・続き909】
import { getOptionArea } from "./option-area.js";
// 🔴【#993・続き1028】数え上げは続き1019 の共通部品をそのまま使う（同じ物を2つ作らない）。
import { countUpNumber } from "./reward-flair.js";
import { createBackdrop, createModalCloseX, CURRENCY_ICON } from "./ui-helpers.js";
import { toStageLocalRect, STAGE_WIDTH } from "./main.js";
import { t } from "./ui-text.js"; // UI英語化フェーズ13

let amountEl = null;
let displayButtonEl = null;

export function initCurrencyDisplay() {
  const el = document.createElement("button");
  el.type = "button";
  el.id = "currency-display";
  el.title = t("cur.iconTip");
  el.addEventListener("click", () => toggleCurrencyMenu(el));
  displayButtonEl = el;

  // ユーザーが格納した専用アイコン（画像素材/アイコン/通貨.png）を使う。絵文字🪙は
  // フォールバックとして残さず、この画像に一本化した。
  const icon = document.createElement("img");
  icon.id = "currency-display-icon";
  icon.src = CURRENCY_ICON; // 【続き871】パスを直書きしない（ui-helpers が唯一の持ち主）
  icon.alt = "";
  el.appendChild(icon);

  amountEl = document.createElement("span");
  amountEl.id = "currency-display-amount";
  amountEl.textContent = "0";
  el.appendChild(amountEl);

  getOptionArea().appendChild(el);

  // 🔴【#888・続き909】**持ち物が変わったら、この数字もその場で直す。**
  //   報告「オプションエリアのセヴルの値がパックを購入しても減りません」。
  //   それまでは呼ぶ側が1か所ずつ `refreshCurrencyDisplay()` を足す決まりで、
  //   パックの購入（card-pack-ui）とデイリーの刻み（続き854 の `noteProgress`）が
  //   **どちらも足されていなかった**＝お金が増えても減っても上の数字だけ古いまま。
  //   ⇒ 持ち物の通信は**残高も一緒に返す**ので、その知らせに乗る。
  //     これで、これから足す「お金が動く所」も自動で追いつく。
  //   ⚠ まだ読めていない間（`balance` が既定の0）は触らない——0 と書くと、
  //     読み込みの一瞬だけ残高が消えたように見える。
  onCardPacksChange((持ち物) => {
    if (!amountEl || !isCollectionReady()) return;
    残高を書く(Number(持ち物?.balance));
  });
}

// ── 数字を書く係 ────────────────────────────────────────────────────────
// 🔴【#993・続き1028】報告「デイリーチャレンジの受けとるを押して**セヴルが所持金のとこに
//   行ったけど所持金が増えない**」。測ると、**増えてはいた**——ただし**コインが着く 1.3秒前に**。
//   受け取りの通信が返った時点で持ち物の知らせが飛び、この数字が先に書き換わるので、
//   プレイヤーが見るのは「数字はもう変わっている → そのあとコインが着く → 何も起きない」。
//   ⇒ **コインが飛んでいる間は数字を止め、着いた時に数え上げる**。
//   ⚠ 止めている間に来た値は**捨てずに預かる**（着地の時にその値へ数え上げる）。
//   ⚠ 飛ばさない時（動きを控える設定・残高の箱が画面に無い時）は今までどおり即書き。
let 飛行中 = 0;
let 預かった値 = null;
function 残高を書く(n) {
  if (!amountEl || !Number.isFinite(n)) return;
  if (飛行中 > 0) {
    預かった値 = n;
    return;
  }
  amountEl.textContent = String(n);
}

// 預かっていた値を出す（着地の時・保険の時に呼ぶ）。数える元を渡せば数え上げる。
function 預かりを出す(数える元) {
  飛行中 = 0;
  const 目標 = 預かった値;
  預かった値 = null;
  // 🔴🔴【#1009・続き1052】**ここで `Number(null)` が 0 になる罠を踏んでいた**。下の注が同じ罠を
  //   「数える元」について警告していたのに、**「目標」の側に残っていた**。
  //   預かった値が null（残高の知らせが来ないまま解いた）と `Number(null)` が **0 で有限**なので
  //   この関所を**通り抜け**、下で `String(null)` が書かれて **所持金が「null」と表示された**。
  //   ※ 預かった値は上の `残高を書く` が有限な数値の時だけ入れるので、
  //   　**包まずにそのまま** `Number.isFinite` へ渡すのが正しい（null はここで落ちる）。
  if (!amountEl || !Number.isFinite(目標)) return;
  // 🔴 数える元が無い＝**コインが飛ばなかった時**（保険・動きを控える設定・出発点が無い）。
  //   そこで数え上げると「どこから数えるか」が無いので、**その場で書く**。
  //   ⚠ `Number(null)` は **0** なので、null を「数字」と見なしてはいけない
  //     （見なすと**残高が一瞬 0 になってから数え上がる**＝実測で踏んだ）。
  if (数える元 === null || 数える元 === undefined || !Number.isFinite(Number(数える元))) {
    amountEl.textContent = String(目標);
    return;
  }
  const 元 = Number(数える元);
  try {
    countUpNumber({
      from: 元,
      to: Number(目標),
      steps: 10,
      intervalMs: 45,
      render: (n) => {
        if (amountEl) amountEl.textContent = String(n);
      },
    });
  } catch {
    amountEl.textContent = String(目標);
  }
}

// 🔴【#993・続き1028】**受け取る前に数字を止める**ための口。
//   デイリーの受け取りは「通信が返る → 持ち物の知らせで数字が変わる → そのあとコインが飛ぶ」
//   の順なので、**押した時点で止めておかないと間に合わない**（コインが着く1.3秒前に
//   数字だけ先に変わる＝報告 #993 そのもの）。戻り値は**解く関数**（保険用）。
//   ⚠ 解き忘れると数字が止まったままになるので、**呼ぶ側は必ず保険で解く**。
export function holdCurrencyDisplay() {
  飛行中++;
  let 済 = false;
  return () => {
    if (済) return;
    済 = true;
    飛行中 = Math.max(0, 飛行中 - 1);
    if (飛行中 === 0) 預かりを出す(null);
  };
}

// クリックのたびに開閉をトグルする小さな2択メニュー（「常駐ツールパネル向け」の
// 非ディム背景クリックで閉じる、ui-helpers.jsのcreateBackdrop dim:false）。
let currentMenu = null;
let currentMenuBackdrop = null;
function closeCurrencyMenu() {
  currentMenu?.remove();
  currentMenuBackdrop?.remove();
  currentMenu = null;
  currentMenuBackdrop = null;
}
function toggleCurrencyMenu(anchorEl) {
  if (currentMenu) {
    closeCurrencyMenu();
    return;
  }
  // ユーザー報告「出てくるボタンが所持金アイコンのすぐ下ではなく、大きく離れた
  // 位置に出る」の原因: #currency-dropdown-menuはposition:fixedでdocument.body
  // 直下に置かれるが、bodyにはステージの拡大縮小transform（applyViewportStage、
  // main.js）がかかっており、CSSの仕様上これがposition:fixed/absoluteな子孫の
  // 新しい基準（containing block）になる。そのためgetBoundingClientRect()が返す
  // 生の実画面ピクセルをそのままtop/rightに使うと、実際にはステージのローカル
  // 座標系（1600x900固定の仮想解像度）の値として再解釈されてしまい、実際の位置と
  // ズレる（cursor-position機能やturn-timer.jsの警告バッジ位置決めで既に踏んでいた
  // のと同じ「position:fixedな子孫はステージのローカル座標に変換してから使う」問題）。
  const rect = toStageLocalRect(anchorEl.getBoundingClientRect());
  const backdrop = createBackdrop(closeCurrencyMenu, { dim: false, zIndex: 9500 });
  const menu = document.createElement("div");
  menu.id = "currency-dropdown-menu";
  menu.style.top = `${rect.bottom + 6}px`;
  menu.style.right = `${STAGE_WIDTH - rect.right}px`;

  const shopBtn = document.createElement("button");
  shopBtn.type = "button";
  shopBtn.textContent = t("cur.shop");
  shopBtn.addEventListener("click", () => {
    closeCurrencyMenu();
    openShop();
  });
  menu.appendChild(shopBtn);

  const aboutBtn = document.createElement("button");
  aboutBtn.type = "button";
  aboutBtn.textContent = t("cur.about");
  aboutBtn.addEventListener("click", () => {
    closeCurrencyMenu();
    showCurrencyAboutPanel();
  });
  menu.appendChild(aboutBtn);

  document.body.appendChild(backdrop);
  document.body.appendChild(menu);
  currentMenu = menu;
  currentMenuBackdrop = backdrop;
}

// 「所持金について」——お金がどんな時にもらえるかの説明。実際の金額は
// supabase_setup_so7.sqlのso7_award_match_currency/so7_claim_daily_login_bonusの
// デフォルト値（呼び出し側であるonline.jsのawardMatchCurrency/claimDailyLoginBonus
// はどちらも金額を明示せずデフォルトのまま呼んでいるため、実際に適用される値と一致）
// をそのまま案内文に反映している。金額を変えたら、ここも一緒に直すこと。
function showCurrencyAboutPanel() {
  const backdrop = createBackdrop(close, { dim: true, zIndex: 9600 });
  const panel = document.createElement("div");
  panel.id = "currency-about-panel";
  function close() {
    backdrop.remove();
    panel.remove();
  }
  const title = document.createElement("div");
  title.className = "currency-about-title";
  title.textContent = t("cur.aboutTitle");
  panel.appendChild(title);

  const list = document.createElement("ul");
  list.className = "currency-about-list";
  const items = [
    t("cur.about1"),
    t("cur.about2"),
    t("cur.about3"),
  ];
  for (const text of items) {
    const li = document.createElement("li");
    li.textContent = text;
    list.appendChild(li);
  }
  panel.appendChild(list);

  panel.appendChild(createModalCloseX(close));
  document.body.appendChild(backdrop);
  document.body.appendChild(panel);
}

// 対局終了時の付与(online.jsのawardMatchCurrency)・shop.jsでの購入の後など、残高が
// 変わり得るタイミングで呼び直す。ログイン状態が変わった時（online.jsのonAuthChange）にも
// main.js側から呼ばれる。
export async function refreshCurrencyDisplay() {
  if (!amountEl) return;
  const user = getCachedUser();
  if (!user) {
    残高を書く(0);
    return;
  }
  const balance = await getMyCurrencyBalance();
  残高を書く(Number(balance));
}

// ユーザー要望「対戦終了時にお金がもらえる演出を追加したい」への対応。通貨アイコンを
// 一瞬光らせる(is-pulsing、transformではなくfilterで表現——#currency-display自体は
// 位置調整用のtransformを既に持っているため、同じプロパティを2箇所から操作すると
// 後勝ちで上書きされてしまう。他の演出でも使っている教訓)のと、「+N」の文字が
// アイコンから浮かび上がって消えていく演出を同時に行う。victory.jsのcheckForVictory()
// から、online.jsのawardMatchCurrency()が返した「自分が実際に受け取った額」が
// 1以上の時だけ呼ばれる。
export function showCurrencyAwardEffect(amount) {
  const el = document.getElementById("currency-display");
  if (!el || amount <= 0) return;

  el.classList.remove("is-pulsing");
  void el.offsetWidth; // 同じアニメーションを連続で再生できるよう、一度リフローを挟んで再スタートさせる
  el.classList.add("is-pulsing");
  setTimeout(() => el.classList.remove("is-pulsing"), 900);

  // 🔴🔴【続き1119・不具合報告 #1045】「**セヴルを受け取るとここに数字が出ます**」。
  //   絵では「+N」が**所持金の欄ではなく人型アイコンの上**に出て、**画面の上端で切れて**いた。
  //   原因は2つとも、この数行に在った。
  //   ① 🔴 **物差しの取り違え**——下の flyCurrencyToBalance に書いてある注意と同じ罠。
  //      `position: fixed` でも body にステージ倍率の transform が掛かっているので
  //      **left/top はステージ座標**。`getBoundingClientRect()` は**実画面px**を返すので、
  //      そのまま入れるとまったく違う場所に出る（実測: スマホ横向きで **183px 左**へずれた）。
  //      ⇒ `toStageLocalRect` で揃える（この関数は既にこのファイルで2か所使っている）。
  //   ② 🔴 **上から昇らせていた**——「+N」は 2.6rem **上へ**昇って消える作り。
  //      所持金の欄は**画面のてっぺんのヘッダー**に在るので、上端から昇らせると
  //      画面の外へ出て切れる。⇒ **下端から昇らせる**（昇りきった所がちょうど欄の辺り）。
  const rect = toStageLocalRect(el.getBoundingClientRect());
  const floatEl = document.createElement("div");
  floatEl.className = "currency-award-float";
  floatEl.textContent = `+${amount}`;
  //   ⚠ **`toStageLocalRect` は left/right/top/bottom しか返さない**（width も height も無い）。
  //     `rect.width` と書くと NaN になり、`left: NaNpx` は無効なので**位置指定ごと消えて**
  //     画面の左端に出る。中心は left と right から出す（下の飛ぶコインも同じ書き方）。
  floatEl.style.left = `${(rect.left + rect.right) / 2}px`;
  floatEl.style.top = `${rect.bottom}px`;
  document.body.appendChild(floatEl);
  setTimeout(() => floatEl.remove(), 1700);
}

// 【#703・続き746】ユーザー要望「チャレンジ報酬を受けるとき、セヴルがオプションエリアの
//   所持金のとこに入ってく演出入れるのどう？」。
//
//   もらった場所（押したボタン）から、オプションエリアの所持金まで**セヴルが飛んでいく**。
//   着いたら、既にある showCurrencyAwardEffect（アイコンが光る＋「+N」が浮かぶ）へ繋ぐので、
//   「光る」ところの作りは**2つに分かれない**。
//
//   ⚠ 新しい絵は1枚も足していない（既に使っている assets/icons/currency.png を飛ばすだけ）。
//   ⚠ canvas も filter も使わない（#441・#607 で実機が落ちた全画面 canvas の家族／
//     #634 の backdrop-filter。動かすのは transform と opacity だけ）。
//   ⚠ **飛ばせなくても必ず光る**。所持金の欄が画面に無い時（出していない画面）でも、
//     「もらった」ことが伝わらないのが一番悪い。
//   ⚠ 動きを減らす設定の人には飛ばさない（光るのは出す）。
const SEVRE_FLY_MS = 620;
// 🔴【#905・続き931】中央で一拍ためる演出の長さ（ユーザー案「画面の中央に拡大されて、
//   一度フワーってくる感じで」）。**合わせて約1.3秒**——長すぎると受け取るたびに待たされる。
const SEVRE_GATHER_MS = 420; // 押した所 → 画面の中央へ集まる
const SEVRE_HOLD_MS = 260; // 中央でためる（光の輪が広がる）
export function flyCurrencyToBalance(fromEl, amount, opts = {}) {
  const 枚 = Math.max(1, Math.min(5, opts.coins ?? 3));
  const 的 = document.getElementById("currency-display");
  const 出 = () => showCurrencyAwardEffect(amount);
  // 🔴【#993・続き1028】飛ばせない時に**止めっぱなしにしない**（数字が永久に古くなる）。
  const 飛ばせない = () => {
    if (飛行中 > 0) 預かりを出す(null);
    出();
  };
  if (!的 || !fromEl || amount <= 0) return void 飛ばせない();
  let 減らす = false;
  try {
    減らす = !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  } catch {}
  if (減らす) return void 飛ばせない();

  // 🔴🔴 物差しに注意（続き740・746 で2回踏んだ）。`position: fixed` でも、body に
  //   ステージ倍率の transform が掛かっているので **left/top はステージ座標**。
  //   getBoundingClientRect() が返すのは**実画面px**なので、そのまま入れると
  //   まったく違う場所から飛ぶ。toStageLocalRect で揃えてから使う。
  const a0 = fromEl.getBoundingClientRect();
  const b0 = 的.getBoundingClientRect();
  if (!a0.width || !b0.width) return void 飛ばせない();
  const a1 = toStageLocalRect(a0);
  const b1 = toStageLocalRect(b0);
  const a = { left: a1.left, top: a1.top, width: a1.right - a1.left, height: a1.bottom - a1.top };
  const 着く = { x: (b1.left + b1.right) / 2, y: (b1.top + b1.bottom) / 2 };

  // 🔴【#905・続き931】ユーザー案「途中、**画面の中央に拡大されて、一度フワーって**くる
  //   感じでオプションエリアに向かっていく演出はどう？ 要するに少し演出が寂しい」。
  //   ⇒ 1本の道（押した所 → 残高）を **3拍**にする:
  //     ①押した所 → **画面の中央**へ集まりながら**大きくなる**
  //     ②中央で**一拍ためる**（光の輪が1つ広がる＝「フワー」）
  //     ③中央 → 残高へ、**小さくなりながら**飛ぶ
  // ⚠ 中央は**ステージの中央**。`position: fixed` でも body にステージ倍率の transform が
  //   掛かっているので、画面の px をそのまま入れると違う場所になる（続き740・746 で2回踏んだ）
  //   ——`toStageLocalRect` で揃える。
  const 画面の中央 = toStageLocalRect({
    left: window.innerWidth / 2, right: window.innerWidth / 2,
    top: window.innerHeight / 2, bottom: window.innerHeight / 2,
  });
  const 中央 = { x: 画面の中央.left, y: 画面の中央.top };

  // 🔴【#993・続き1028】ここから着地までは数字を止める（上の holdCurrencyDisplay の注）。
  //   ⚠ 既に止まっている（押した時に止めた）なら**そのまま引き継ぐ**。止まっていなければ
  //     ここで止める（お礼・カードの感想は「飛ばしてから残高が届く」順なので、これで足りる）。
  const 数える元 = Number(amountEl?.textContent);
  if (飛行中 === 0) 飛行中++;

  for (let i = 0; i < 枚; i++) {
    const coin = document.createElement("img");
    coin.className = "currency-fly-coin";
    coin.src = CURRENCY_ICON;
    coin.alt = "";
    coin.setAttribute("aria-hidden", "true");
    // 出発は押した所の中。少しばらけさせて「何枚か飛んだ」感を出す。
    const ずれX = (Math.random() - 0.5) * a.width * 0.6;
    const ずれY = (Math.random() - 0.5) * a.height * 0.6;
    const 出発X = a.left + a.width / 2 + ずれX;
    const 出発Y = a.top + a.height / 2 + ずれY;
    coin.style.left = 出発X + "px";
    coin.style.top = 出発Y + "px";
    document.body.appendChild(coin);
    const 遅れ = i * 70;
    // ①中央へ。**少しだけばらけたまま**集める（完全に重ねると1枚に見える）。
    const 集まるX = 中央.x + (Math.random() - 0.5) * 42;
    const 集まるY = 中央.y + (Math.random() - 0.5) * 26;
    const 集まる = () => {
      coin.style.transition = `transform ${SEVRE_GATHER_MS}ms cubic-bezier(.2,.8,.3,1)`;
      coin.style.transform =
        "translate(-50%,-50%) translate(" + (集まるX - 出発X) + "px," + (集まるY - 出発Y) + "px) scale(1.75)";
    };
    // ③残高へ。
    const 進める = () => {
      coin.style.transition = `transform ${SEVRE_FLY_MS}ms cubic-bezier(.4,0,.2,1), opacity 180ms ease ${SEVRE_FLY_MS - 180}ms`;
      coin.style.transform =
        "translate(-50%,-50%) translate(" + (着く.x - 出発X) + "px," + (着く.y - 出発Y) + "px) scale(0.5)";
      coin.style.opacity = "0";
    };
    // 🔴 rAF だけに頼らない（画面が見えていない間は進まず、コインが残る＝#360 の家族）。
    setTimeout(() => requestAnimationFrame(集まる), 遅れ + 16);
    setTimeout(() => requestAnimationFrame(進める), 遅れ + SEVRE_GATHER_MS + SEVRE_HOLD_MS);
    setTimeout(() => coin.remove(), 遅れ + SEVRE_GATHER_MS + SEVRE_HOLD_MS + SEVRE_FLY_MS + 400);
  }
  // ②ための合図＝中央に光の輪を1つ。コインが集まり切る頃に出す。
  //   ⚠ 1つだけ（枚数ぶん出すと、ただの点滅になる）。⚠ 指は食べない。
  setTimeout(() => {
    const 輪 = document.createElement("div");
    輪.className = "currency-gather-ring";
    輪.style.left = 中央.x + "px";
    輪.style.top = 中央.y + "px";
    輪.setAttribute("aria-hidden", "true");
    document.body.appendChild(輪);
    setTimeout(() => 輪.remove(), 900);
  }, SEVRE_GATHER_MS - 60);
  // 最後の1枚が着く頃に光らせる（先に光ると「飛んで来た」ように見えない）。
  const 着地まで = (枚 - 1) * 70 + SEVRE_GATHER_MS + SEVRE_HOLD_MS + SEVRE_FLY_MS - 120;
  setTimeout(出, 着地まで);
  // 🔴【#993・続き1028】着いた所で数字を数え上げる。⚠ 例外で止めない（お金は既に入っている）。
  setTimeout(() => 預かりを出す(数える元), 着地まで);
}
