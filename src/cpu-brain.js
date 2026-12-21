// ローカルCPU戦の「賢いCPU」の思考。performPriorityTimeoutAutoAction（main.js）の各選択
// （まずは移動先）で、完全ランダム（新人）の代わりに評価値の高い手を選ぶ。難易度は
// cpu-battle-state.js が持つ（新人＝ここを使わずランダム／中級・上級・最強でここを使う）。
//
// 設計方針:
//  - 効果を厳密にシミュレーションはしない（19種のカード効果を正確に読み切るのはコストと
//    不確実性が高い）。代わりに「確信の持てる少数の指標」だけで堅実に評価する:
//      ①相手ゲートへの着地＝ターン終了時にゲート侵攻（手札半分＋エターナル獲得）＝最重要。
//      ②明確に自滅な到達カード（選べる罠・ザ・ギャンブル等）はマイナス。
//      ③まだロックしていない色のカードに着地＝手札に加われば7色勝利へ前進＝ゆるくプラス。
//      ④接触（体当たりで相手をゲートへ戻す妨害）は、相手が自分より進んでいれば価値が高い。
//  - 伏せカードは「非公開情報」。中級・上級は中立(0)扱い。最強(のぞき見)だけ中身を見て評価。
//  - 同点の手が複数あればその中からランダムに選ぶ（ロボット的な一本道を避ける）。
// main.js を import しない（循環回避）。DOM/スタック順に依存する情報（着地マスの一番上の
// カード・駒の持ち主）は main.js 側で調べて enriched candidate として渡してもらう。

import { getState } from "./state.js";
import { getCardDefinition } from "./cards-data.js";
import { GATE_POSITIONS, SIDE_TO_SEAT, SEAT_TO_SIDE, COLORS } from "./board-layout.js";
import { isCpuPeekAllowed, isCpuOpponentAware } from "./cpu-battle-state.js";
// #310: 「ディメンションをこのターン既に使ったか」を見るため（重ねても意味が無いので二度撃たない）。
// card-effect-engine.js は cpu-brain.js を import しないので循環しない。
import { isMovementBoostActiveThisTurn, getMoveCandidates } from "./card-effect-engine.js";
// 【続き922】【財力】の条件（財力≦2・財力＝1 等）を**データから読む**ため。条件を書き写すと
// カードを直した時にズレる。card-effects.js は葉に近いデータ（ui-text と wealth だけを読む）で、
// card-effect-engine.js 経由で既に読み込まれているので新しい輪は作らない。
import { CARD_EFFECTS } from "./card-effects.js";
// 🔴【#1012・続き1057】「捨てられるロック」の数え方は**ここで写さない**
//   （ファースト／エターナルは他の効果の対象にならない＝#477 の家族を作らない）。
import { isTargetableToken } from "./untargetable-cards.js";
// 🔴🔴【続き1083】**「どの色をロックしているか」は自分で数えない。** 正は locked-colors.js（葉）。
//   それまで cpu-brain は4か所とも写しを持っていて、無色・placed（ノワール）・にじいろの呪いの
//   色の**3つとも落としていた**（`neededColors` は**スロットの位置の色**で数えていた）。
//   ⚠ victory.js からは import できない（online.js・音・モーダル一式を引く）ので葉にしてある。
import { getLockedCount, getLockedCardCount, getNeededColors } from "./locked-colors.js";
import { cardMatchesColor } from "./card-color-match.js"; // 色が合うかは自分で書かない（続き1080）
import { logAction } from "./action-log.js"; // 値踏みで転んだ時に、黙らせずに記録する（#745）

// カードごとの「そのマスに着地して到達効果を受けるのが得か損か」の大まかな評価値。
// 確信の持てるものだけ載せる（不明・中立なカードは 0 のまま＝載せない）。過剰な決めつけで
// かえって弱くしないよう、明確に自滅な系はマイナス、明確にカード得な系はプラスに留める。
const ARRIVAL_VALUE = {
  // 🔴 【#458・2026-11-03】報告「CPU1がゲートに罠が置かれていることを知りながら自ゲートに
  //   行きました！しかも大事なロックを外すことになるのに。なんで？」
  //   原因は**ものさしの算数**だった。-3 では自ゲート防衛の加点に負ける:
  //     ・相手が自ゲートの隣（距離1）＝ +9  → -3 と足して +6 で「行く」
  //     ・距離2                     ＝ +5  → -3 と足して +2 で「行く」
  //   ロックを1枚失うのは**7枚そろえる勝ち筋が1枚遠のく**ことなので、1マスの前進(+3)
  //   2つぶんよりずっと重い。⇒ **-7** にして算数を合わせた:
  //     ・距離2の守り(+5) − 7 = **-2 → 行かない**（ふだんはこちら）
  //     ・距離1の緊急(+9) − 7 = **+2 → それでも行く**
  //   ユーザー方針「**明確に勝利へ近づくための理由があるなら**そこへ行ってもいい」
  //   （＝次のターンに確実にゲート侵攻される、は行く理由として認める）とそろえてある。
  //   ⚠ 止めるのではなく**重みで決める**形にしてあるので、他の良い手がもっと大きければ行く。
  "blue-choosable-trap": -7, // 選べる罠: 手札半分捨て/強制移動/ロック捨て…どれかを必ず被る
  "yellow-gamble": -1, // ザ・ギャンブル: 手札全捨てのリスク
  "pink-present": -1, // プレゼント: 最少ロックの相手を利する可能性
  "orange-harvest-sow": 2, // 収穫と種まき: カード回収（手札得）
  "green-growing-trees": 1, // 増殖する樹々: カード配置
  "purple-trial-ritual": 1, // 試練の儀式: 連続移動（機動力）
  "red-jump-pad": 1, // ジャンプ台: 大きく移動（機動力）
  "black-contract-brand": 1,

  // 🔴 【#504・2026-11-04】ユーザーの問い「**今オレンジバスに乗るとどうなるかまで予測させて
  //   点数付けすることはできないの？**」——できる。評価値は**関数でも書ける**ようにした
  //   （数のままのカードは今までどおり）。
  //   報告は「CPUが2枚のオレンジバスを行き来する」。原因は**この札が自分で輪を作る**こと:
  //     到達「『バスストップ』のあるマスに移動する。これをあなたの隣に表向きで置く。
  //       その『バスストップ』をあなたの手札に加える。」
  //   ＝乗るたびに**自分の隣へ置き直される**ので、次のターンもまた隣にオレンジバスがある。
  //   そのうえ色は橙なので「まだ要る色」の+1 が毎回付き、前進より得に見えてしまう。
  //   ⇒ **表向きのバスストップが場にある時だけ得**（移動＋カード1枚）。無ければ
  //     「隣へ置き直されるだけ」＝**得が無いのに輪を作る**ので、はっきりマイナスにする。
  //
  //   🔴【#519・2026-11-06】**-3 では足りなかった**（報告「CPUがオレンジバスを次に進む先に
  //     置いて、何も得ないまま進んでくる。これは勿体無い行為だと思う」。報告のビルドは
  //     この -3 が**入った後**のもの）。原因は #458（CPUが罠のある自ゲートへ行く）と
  //     **まったく同じ「ものさしの算数」**——橙の「まだ要る色」の +1 と前進の加点が乗ると、
  //     -3 では合計がプラスのままで「行く」になる。選べる罠を -7 にした時と同じ値にそろえた。
  //     ⚠ **止めるのではなく重みで決める**ままにしてある（他に良い手が無ければ行く）。
  //     ⚠ バスストップが在る時の +2 は**変えていない**（そちらは得な手）。
  "ex0-orange-bus": () => (hasFaceUpCardOnBoard("ex0-orange-bus-stop") ? 2 : -7),

  // 🔴【#605・2026-11-12】報告「CPUがジャンプ台の効果で**何も得られない**フェスティバルの
  //   マスを選択した」。【状況】カード5種（1st）の到達は「これを場の中央に表向きで置く」
  //   だけで、**既に場の中央に在るなら不発**（#537）＝何も起きない。
  //   ⇒ 中央に在るなら **-7**（#458・#519 と同じ値。前進や「まだ要る色」の加点に負けない）。
  //     そうでなければ **+1**（誰にでも効く札なので、自分だけの得は小さい）。
  //   ⚠ 止めるのではなく**重みで決める**ままにしてある（他に良い手が無ければ行く）。
  ...Object.fromEntries(
    ["1st-red-unrest", "1st-orange-festival", "1st-green-bubble", "1st-pink-growth", "1st-black-depression"].map((id) => [
      id,
      () => (isCardAtBoardCenter(id) ? -7 : 1),
    ])
  ),
};

// その札が**場の中央（3,3）に表向きで**置かれているか（【状況】カードが効いている状態）。
function isCardAtBoardCenter(cardId) {
  return getState().tokens.some(
    (t) => t.kind === "card" && t.cardId === cardId && t.faceUp && t.location?.zone === "cell" && t.location.row === 3 && t.location.col === 3
  );
}

// 場に**表向きで**置かれているカードがあるか（裏向きは非公開情報なので数えない
// ＝CPUにだけ見える形にしない）。
function hasFaceUpCardOnBoard(cardId) {
  return getState().tokens.some(
    (t) => t.kind === "card" && t.cardId === cardId && t.faceUp && t.location?.zone === "cell"
  );
}

// ARRIVAL_VALUE の引き方。関数なら呼んで数にする（例外が出ても 0 で続ける＝
// 評価の失敗で CPU が止まらないように）。
function arrivalValueOf(cardId) {
  const v = ARRIVAL_VALUE[cardId];
  if (typeof v === "function") {
    try {
      return v() || 0;
    } catch (e) {
      return 0;
    }
  }
  return v ?? 0;
}

// このマスがどの座席のゲートか（ゲートでなければ null）。GATE_POSITIONS/着地候補はどちらも
// state 絶対座標（performPriorityTimeoutAutoAction が dataset.row/col をそのまま state
// location に使っている）なので、そのまま突き合わせられる。
function gateSeatAt(row, col) {
  for (const [side, pos] of Object.entries(GATE_POSITIONS)) {
    if (pos.row === row && pos.col === col) return SIDE_TO_SEAT[side];
  }
  return null;
}

// 各座席のロック枚数（進行度の目安）。
// 🔴【続き1083】**正は locked-colors.js の getLockedCardCount**（#170 と同じ「枚数」）。
//   それまではロックゾーンの札をそのまま数えていたので、**無色・置いているだけ・呪いの枠の
//   1枚目まで「ロックした」と数えていた**。⚠ 呼ぶ側（21か所）を変えないため関数は残す。
function lockCountBySeat(state) {
  const counts = {};
  for (const seat of Object.values(SIDE_TO_SEAT)) counts[seat] = getLockedCardCount(seat);
  return counts;
}

// seat がまだロックしていない色の集合（着地して手札に加われば勝利へ前進する色）。
// 🔴🔴【続き1083】**ここが一番効いていた。** それまでは `COLORS[t.location.index]`
//   ＝**スロットの位置の色**で数えていたので、そこに何が置いてあっても「その色はロック済み」
//   と見ていた ⇒ 無色を置かれた色・ノワールを置いているだけの色・**呪いの枠に1枚置いただけの色**
//   を「もう要らない」と判断し、**呪いを外すのに要る2枚目を集めなくなっていた**。
//   ⚠ この関数は21か所から呼ばれるので、形は変えずに中身だけ葉へ寄せた。
function neededColors(state, seat) {
  return getNeededColors(seat);
}

// #340: 自分のゲートに相手の駒が迫っているか（マンハッタン距離2以内）。「自ゲートを固める」の
// 判定を2か所（前進度を数えない／防衛の加点）で使うので、同じ条件を1つの関数にまとめた
// （片方だけ条件が変わって食い違うのを防ぐ）。
// #340（ユーザー報告「CPU1がCPU2のゲートの隣にいて侵攻目前なのに、CPU2は自ゲートに戻らなかった」）
// の**本当の原因**。ジャンプ台・ゴメンナサイ等、カード効果で駒が動く時の行き先は
// card-effect-engine の MOVE が `pickLocation` で選ばせているが、用途を渡していなかったため
// CPUの自動選択は chooseEffectCell の既定＝**「拾う/乗る」用の判断**になっていた。
// あの判断には移動の善し悪し（自ゲート防衛・接触の危険・相手ゲートへの前進）が一切入らない。
// 実際の報告の場面（Cが(0,1)からジャンプ台で2マス）でも、既定の判断は「相手ゲートに近いマス」
// として(1,2)を選び、自分のゲート(0,3)を素通りしていた。
// 移動フェイズと同じものさし（scoreMove）で選ぶ。候補は {zone,row,col} だけなので、
// 盤面から「そのマスの一番上のカード・駒」を補ってから採点し、選ばれたマスを元の形で返す。
function chooseMoveDestinationCell(cells, driveSeat) {
  const state = getState();
  const list = (cells || []).filter((c) => c && c.row != null && c.col != null);
  if (list.length === 0) return null;
  const enriched = list.map((c) => {
    const stack = state.tokens.filter(
      (t) => t.kind === "card" && t.location.zone === "cell" && t.location.row === c.row && t.location.col === c.col
    );
    const top = stack[stack.length - 1];
    const piece = state.tokens.find(
      (t) => t.kind === "piece" && t.location.zone === "cell" && t.location.row === c.row && t.location.col === c.col
    );
    return {
      row: c.row,
      col: c.col,
      isMove: true,
      topCardId: top?.cardId ?? null,
      topFaceUp: !!top?.faceUp,
      occupantPlayer: piece?.player ?? null,
    };
  });
  const chosen = chooseMoveCandidate(enriched, driveSeat);
  if (!chosen) return null;
  return list.find((c) => c.row === chosen.row && c.col === chosen.col) ?? null;
}

// 自ゲートへ、相手の駒がどれだけ近づいているか（マンハッタン距離。遠い/居ないなら Infinity）。
// 🔴【#830・続き868】`player` を渡すと**その相手だけ**を測る（接触の相手を名指しで測るため）。
//   渡さなければ今までどおり「いちばん近い相手」の距離。
// 🔴【#902・続き921】**式はここ1つだけ。** 移動の採点（ctx を持っている）と、相手選び
//   （state から作る）の**2つが同じ物差し**を見る。2か所に書くと必ず片方が古くなる。
function 自ゲートへの距離(myGate, 相手の駒, player) {
  if (!myGate || !相手の駒 || 相手の駒.length === 0) return Infinity;
  let m = Infinity;
  for (const p of 相手の駒) {
    if (player && p.player !== player) continue;
    const d = Math.abs(p.row - myGate.row) + Math.abs(p.col - myGate.col);
    if (d < m) m = d;
  }
  return m;
}
// 盤上に居る、参加中の相手の駒（`player` も持たせる＝名指しで測れる）。
function 相手の駒たち(state, seat) {
  const active = state.activePlayers ?? [];
  return state.tokens
    .filter((t) => t.kind === "piece" && t.player !== seat && active.includes(t.player) && t.location.zone === "cell")
    .map((t) => ({ row: t.location.row, col: t.location.col, player: t.player }));
}
function gateThreatDistance(ctx, player) {
  return 自ゲートへの距離(ctx.myGate, ctx.oppPieceCells, player);
}
function gateThreatened(ctx) {
  return gateThreatDistance(ctx) <= 2;
}


// 🔴🔴【続き922・提案④・ユーザー要望「提案④もやろう！」】**1手読み。**
//   それまでの採点は**いまの盤面**しか見ていなかった。足りなかったのは
//   「**自分がそこへ動いた結果、相手の次の1手がどう変わるか**」。
//
// ⚠ **差で測る**（動かなかった場合 − 動いた場合）。そうしないと、どの候補にも等しく掛かる
//   脅威まで数えることになり、既存のものさし（自ゲート防衛 +9/+5・相手の隣 -6）と**二重に効く**。
//   差なら「**自分の移動で本当に変わった所**」だけが出る——自分の駒が塞ぐマス／どいて空くマス。
// ⚠ **既存のものさしが見ている2つは数えない**:
//     ・自分のゲートへの着地 → 上の onMyGateHere の +9/+5
//     ・自分の駒の隣に付かれること → 上の -6
//   数えるのは「相手が踏めるマスの**中身**」＝位置でしか変わらない所。
// ⚠ 読むのは**1手だけ**。盤面はカード効果で大きく動くので、深く読んでも当たらない
//   （このファイルの冒頭の設計方針「効果を厳密にシミュレーションはしない」）。
// ⚠ 接触の候補では呼ばない——接触では**攻撃側はその場に留まる**（state.js の RESPOND_CONTACT）
//   ので、自分の位置が変わらない＝差が常に 0 になる。
// ⚠ 使っているのは**表向きのカードだけ**＝のぞき見はしていない。それでも最強だけに掛けるのは、
//   難易度の設計（上級は「相手を考慮する」程度に留める＝cpu-battle-state.js の注）に合わせたもの。
function 相手の次の一手の重さ(state, seat, 自駒の位置, ctx) {
  let 最大 = 0;
  for (const p of ctx.activePlayers) {
    if (p === seat) continue;
    const op = pieceCellOf(state, p);
    if (!op) continue;
    const 相手の要る色 = neededColors(state, p);
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const row = op.row + dr;
      const col = op.col + dc;
      if (row < 0 || row > 6 || col < 0 || col > 6) continue;
      // 移動は**カードのあるマス**にしか行けない（総合ルール506.2／609.1）。
      if (!cellHasCard(state, row, col)) continue;
      // この手を指した後、自分の駒がそこに居るなら相手は着地できない（＝塞げる）。
      if (自駒の位置 && row === 自駒の位置.row && col === 自駒の位置.col) continue;
      // 他の駒が居るマスにも着地できない。⚠ **自分の駒は数えない**——自分の位置は上の行で
      //   見ている（盤面に残っている元の位置は、どいた後なので空きとして扱うのが正しい）。
      if (他の駒が居る(state, row, col, seat)) continue;
      // 自分のゲートへの着地は数えない（既存の +9/+5 と二重になる）。
      if (ctx.myGate && row === ctx.myGate.row && col === ctx.myGate.col) continue;
      const top = topFaceUpCardAt(state, row, col);
      let v = 0.3; // 動ける先が在ること自体（ごく小さく）
      // 🔴🔴 **あと1色で勝つ相手が、その最後の色の表向きカードを拾う**＝いちばん重い返し手。
      //   それまで CPU は、この手の「勝ち筋を断つ」をカードを拾う時（chooseEffectCell の優先2）
      //   にしか見ていなかった——**移動では一度も見ていなかった**。
      // ⚠ 判定は**その相手ごと**に行う。`opponentsLastNeededColors` は「あと1色の相手が
      //   欲しい色」を**全員ぶんまとめた集合**なので、それで判定すると**その色を待っていない相手**
      //   まで最大級の脅威に数えてしまう（実測で引き分けになって気づいた）。
      if (top?.color && 相手の要る色.size === 1 && 相手の要る色.has(top.color)) v = 5;
      else if (top?.color && 相手の要る色.has(top.color)) v = 1.2;
      // その相手が**別の相手のゲート**に乗る（＝ゲート侵攻で大きく進む）のも、こちらにとって損。
      const そのマスのゲート = gateSeatAt(row, col);
      if (そのマスのゲート && そのマスのゲート !== p && ctx.activePlayers.includes(そのマスのゲート))
        v = Math.max(v, 2);
      if (v > 最大) 最大 = v;
    }
  }
  return 最大;
}
// そのマスに「自分以外の」駒が居るか。
function 他の駒が居る(state, row, col, seat) {
  return state.tokens.some(
    (t) =>
      t.kind === "piece" &&
      t.player !== seat &&
      t.location.zone === "cell" &&
      t.location.row === row &&
      t.location.col === col
  );
}

function scoreMove(c, seat, ctx) {
  let score = 0;
  const gateSeat = gateSeatAt(c.row, c.col);

  if (c.isMove) {
    // ①相手ゲートへの着地＝ターン終了時にゲート侵攻。最重要。
    if (gateSeat && gateSeat !== seat && ctx.activePlayers.includes(gateSeat)) score += 6;
    // 自分のゲートに戻っても侵攻ボーナスは無いので、他に良い手があればそちらを優先。
    if (gateSeat === seat) score -= 0.5;

    // ②③着地カードの評価（表向き、または最強ののぞき見時のみ中身が分かる）。
    const known = c.topCardId && (c.topFaceUp || ctx.peek);
    if (known) {
      score += arrivalValueOf(c.topCardId);
      const def = getCardDefinition(c.topCardId);
      if (def && ctx.needed.has(def.color)) score += 1; // まだ要る色
    }
    // ⑤方向性（ユーザー要望2026-08-08「ゲート侵攻/接触/自ゲート防衛を狙う動きを」）。ランダムで
    // うろつかず、目的を持って動くよう、相手ゲートへの“近づき度”を強めに加点する。
    // 不具合#38「最短ルートを選ばない」対応: 途中のカード拾い（要る色+1／収穫+2等）に負けて
    // 寄り道しないよう、1マス近づく＝+3（旧+1.5から増強）。ゲート直行を明確に優先させる。
    const here = { row: c.row, col: c.col };
    // #340（ユーザー報告「CPU1がCPU2のゲートの隣にいてゲート侵攻目前。そのタイミングでCPU2は
    // 自ゲートに戻って妨害できるチャンスだったのに行かなかった」）。自ゲートを固める手は、
    // 定義上どうしても相手ゲートから遠ざかるので、この「前進度」の項でまとめて減点されていた。
    // 実測（報告のT21）: (0,1)から自ゲート(0,3)へ＝防衛+5 に対し前進度が**−6**で、
    // 何もしない別のマス(1,2)（0点）に負けていた。ジャンプ台のように2マス動ける時は
    // 前進度の振れ幅が2倍(±6)になるので、特に負けやすい。
    // 守りに入る手を攻めのものさしで測らない——自ゲートを固める手では前進度を数えない。
    const isDefensiveGateHold =
      ctx.myGate && here.row === ctx.myGate.row && here.col === ctx.myGate.col && gateThreatened(ctx);
    if (!isDefensiveGateHold && ctx.myCell && ctx.oppGates.length > 0) {
      score += (minDistTo(ctx.myCell, ctx.oppGates) - minDistTo(here, ctx.oppGates)) * 3;
    }
    // 🔴🔴【#861・続き887】**ジャンプ台に乗ると、その場で2マス一気に動ける**
    //   （到達効果 MOVE count:2 atOnce。テレポートではない）。ところが上の「前進度」は
    //   **乗ったマスまで**しか測らないので、CPU には「ここを踏めば相手ゲートに届く」が
    //   見えていなかった（報告「CPUが、ジャンプ台になればゲート侵攻できたのにしてこなかった」）。
    //   ⇒ 乗った先から跳べるマスを**本物の候補の出し方**（getMoveCandidates）で出して、
    //     いちばん良い跳び先で測り直す。
    //   ⚠ **表向きだと分かっている時だけ**（known）。裏向きの札の中身で判断させない
    //     ——それは覗き見（isCpuPeekAllowed の設定に従う）。
    //   ⚠ 跳び先に**相手のゲートが在るならゲート侵攻**なので、距離では足りない。
    //     重みは自ゲートの緊急防衛(+9)より少し下＝攻めより守りを優先する既存の形にそろえた。
    if (known && c.topCardId === "red-jump-pad" && ctx.oppGates.length > 0) {
      let 跳び先 = [];
      try { 跳び先 = getMoveCandidates({ zone: "cell", row: c.row, col: c.col }, 2, true) || []; } catch (e) { 跳び先 = []; }
      if (跳び先.length > 0) {
        const ゲートへ届く = 跳び先.some((d) => ctx.oppGates.some((g) => g.row === d.row && g.col === d.col));
        // ⚠ **直接ゲートに着地する手（+6）より下**にする——あちらは確実だが、
        //   こちらは「跳び先でゲートを選べば」の話なので、同点以上だと回り道を選ぶ。
        if (ゲートへ届く) score += 5;
        else {
          const いちばん近い = Math.min(...跳び先.map((d) => minDistTo({ row: d.row, col: d.col }, ctx.oppGates)));
          // 乗ったマスから、さらにどれだけ近づけるか（同じ重み＝1マスにつき+3）。
          score += Math.max(0, minDistTo(here, ctx.oppGates) - いちばん近い) * 3;
        }
      }
    }
    // 接触狙い（相手駒へ近づく）は「カウンターロック所持時のみ」（ユーザー方針2026-08-08:
    // カウンターロックが無いのにむやみに相手の隣へ行かない＝接触は相手に主導権を渡すと危険）。
    if (ctx.hasCounterLock && ctx.myCell && ctx.oppPieceCells.length > 0) {
      score += (minDistTo(ctx.myCell, ctx.oppPieceCells) - minDistTo(here, ctx.oppPieceCells)) * (ctx.oppAware ? 0.8 : 0.4);
    }
    // 自ゲート防衛（占有）。ユーザー指摘2026-08-08「自ゲートに乗られた時点で侵攻はもう手遅れ」。
    // 実効的な防御は“乗られる前に自駒で自ゲートを占有する”こと——相手は占有マスへ着地できず
    // 接触どまりになり（main.jsの移動候補は占有マスを除外）、接触では攻撃側はその場に留まる
    // （state.js RESPOND_CONTACT）ため、ゲート侵攻（＝ゲートへの着地）が成立しない。よって相手駒が
    // 自ゲートに接近（マンハッタン距離≤2）している時に自ゲートへ移動する手を高く評価する。
    const onMyGateHere = ctx.myGate && here.row === ctx.myGate.row && here.col === ctx.myGate.col;
    // 侵攻が迫っている時だけ自ゲートを固める（普段は前進を優先）。
    // #340: 差し迫り具合で重みを変える。**相手が自ゲートの隣（距離1）＝次の相手のターンに
    // 乗られて確定で侵攻される**ので、他のどんな前進より優先すべき緊急事態
    // （前進度は1マスあたり+3、ジャンプ台等で2マス動けば+6まで出るので、それを上回る+9にする）。
    // 距離2はまだ猶予があるので従来どおり+5＝前進と釣り合わせる。
    if (onMyGateHere) {
      const d = gateThreatDistance(ctx);
      if (d <= 1) score += 9;
      else if (d <= 2) score += 5;
    }
    // カウンターロック未所持時は、相手駒の隣（＝次の相手ターンに接触され、手札を奪われ自ゲートへ
    // 戻される危険な位置）で終わるのを避ける（ユーザー報告#59-②「無防備なのに隣に来る」）。ペナルティは
    // ゲート接近1マス分(+3)を上回る−4にして、単なる前進のために不用意に隣で終わらないようにする。
    // 例外1: 自ゲート占有（上の防衛）は避けない。例外2: 相手ゲートへの着地（＝ゲート侵攻）は、
    // 侵攻がこのターン終了時に解決してから相手の手番が来るため、その後に隣接していても手遅れで
    // 無関係。侵攻(+6)を潰さないようペナルティ対象外にする。
    if (!ctx.hasCounterLock && ctx.oppPieceCells.length > 0) {
      const adjToOpp = ctx.oppPieceCells.some((p) => Math.abs(p.row - here.row) + Math.abs(p.col - here.col) === 1);
      const landingOnOppGate = gateSeat && gateSeat !== seat && ctx.activePlayers.includes(gateSeat);
      // 🔴【#628・2026-11-14】報告「CPUがわざわざ接触されに私の前に来た」。**−4 では足りない。**
      //   実際に起きた手を足し算すると: 前進1マス **+3** ／ そのマスの札（オレンジバス）**+2** ／
      //   まだ要る色 **+1** ＝ +6 に対してペナルティ −4 ＝ **差し引き +2 で「行く」**になっていた。
      //   （#59-② の時に −4 を入れたが、その後カードの価値付けが増えて追い抜かれた形。）
      //   ⇒ **−6**。上の足し算は 0 になり、他の無難なマスに負ける。
      //   ⚠ 止めるのではなく**重みで決める**ままにしてある（#458・#519・#605 と同じ方針）
      //     ——前進が2マスぶん（+6）取れる手や、札の価値が高い手なら今までどおり行く。
      //   ⚠ カウンターロックを持っている時は今までどおりペナルティ無し（守りがあるので）。
      if (adjToOpp && !onMyGateHere && !landingOnOppGate) score -= 6;
    }
    // 【続き922・提案④】1手読み: この手で相手の次の1手をどれだけ潰せるか（差で測る）。
    // ⚠ 最強（master）だけ。⚠ ctx.state が無い呼び方（古い道）では何もしない。
    if (ctx.peek && ctx.state) {
      const 動かないと = 相手の次の一手の重さ(ctx.state, seat, ctx.myCell, ctx);
      const 動いたら = 相手の次の一手の重さ(ctx.state, seat, here, ctx);
      // 潰せたぶんだけ加点／相手に選択肢を渡すぶんだけ減点。重みは1マスの前進(+3)より軽く、
      // 「最後の色を拾わせない」(5) がいちばん大きく出るようにしてある。
      score += 動かないと - 動いたら;
    }
    // #218（ユーザー指摘2026-09-03「CPUが端を移動していっている。端は次の選択肢が少なくなり
    // がちだけど強い手か？」）: 端に寄るのは「相手ゲートへの最短ルート」を選んだ結果であって
    // 端を好んでいるわけではないが、指摘の通り端・角は次に動ける先が少なく損。同点の時だけ
    // 内側を選ぶよう、ごく小さな差（内側+0.3／辺+0.15／角0）を付ける。ゲート接近1マス分(+3)
    // より十分小さいので、最短ルートの判断は変えない。
    const openNeighbors =
      (here.row > 0 ? 1 : 0) + (here.row < 6 ? 1 : 0) + (here.col > 0 ? 1 : 0) + (here.col < 6 ? 1 : 0);
    score += (openNeighbors - 2) * 0.15;
  } else if (c.occupantPlayer && c.occupantPlayer !== seat) {
    // ④接触（体当たり）。攻めの体当たりはカウンターロック所持時のみ（未所持で不用意に接触しない、
    // ユーザー方針2026-08-08）。上級以上は相手が自分以上に進んでいれば高評価。
    // ※「自ゲート上の侵入者への体当たり」は、相手のターン終了時に侵攻が既に解決しているため
    //   そもそも発生しない“手遅れ”の状況（ユーザー指摘）。ここでは特別扱いしない。
    // 🔴【#830・続き868】**相手があと一歩でゲート侵攻できる時は、カウンターロックが無くても
    //   接触して止める。** ユーザー判断2026-11-27。報告「あと一歩でゲート侵攻できる位置に
    //   私がいるのにCPUが接触してこなかった」。
    //   ⚠ 2026-08-08 の方針（攻めの接触はカウンターロック所持時のみ）そのものは変えていない。
    //     これは**守りの非常事態の例外**。接触すると相手は**自分のゲートへ強制移動**される
    //     （state.js の RESPOND_CONTACT ＋ ゲート侵攻③の帰還と同じ形）ので、脅威がその場で消える。
    //   重みは自ゲート占有（上の onMyGateHere）とそろえた＝距離1で+9・距離2で+5。距離1は
    //   「次の相手のターンに乗られて確定で侵攻される」緊急事態なので、どんな前進(+3/マス)より優先。
    //   ⚠ 名指しで測る——**自ゲートを脅かしていない別の相手**へ体当たりしても守りにならない。
    const 自ゲートへの脅かし = gateThreatDistance(ctx, c.occupantPlayer);
    if (自ゲートへの脅かし <= 1) score += 9;
    else if (自ゲートへの脅かし <= 2) score += 5;
    if (ctx.hasCounterLock) {
      const theirLocks = ctx.locks[c.occupantPlayer] ?? 0;
      const myLocks = ctx.locks[seat] ?? 0;
      if (ctx.oppAware && theirLocks >= myLocks) score += 2;
      else score += 0.3;
    }
    // 🔴🔴【#984・続き1030】報告「CPUが、**どうせ次のターン接触されるのに**接触してきた！なんで？」。
    //   実際に起きたこと（カルテの記録から再現）: CPU(C)の駒は (6,2)、**プレイヤーの自ゲート
    //   (6,3) の隣**まで進んでいた。プレイヤーは自ゲートに乗って侵攻を止めた。そこで CPU は接触した。
    //   🔴 **接触は相手を「相手自身のゲート」へ戻す**（state.js の RESPOND_CONTACT）ので、
    //     **相手が既に自分のゲートに乗っている時は1マスも動かない**——つまり
    //     「邪魔な駒をどかしてゲートへ入る」ことは**原理的にできない**。手に入るのは手札1枚だけ。
    //     しかも**攻撃側はその場に留まる**ので、戻された相手の真隣に居続ける ⇒ **次の相手の手番で
    //     接触され返し、6マス進んだぶんを全部失って自ゲートへ帰される。**
    //   ⇒ 2026-08-08 の方針（カウンターロックが無いのにむやみに相手の隣に居ない）を、
    //     **移動の手だけでなく接触の手にも**効かせる。重みは #628 とそろえて −6。
    //   ⚠ 判定は「**戻した後も隣に居るか**」＝自分の居る所と**相手のゲート**が距離1か。
    //     相手が自ゲートから離れている普通の接触では、相手は遠くへ飛ぶので**今までどおり接触する**
    //     （この罰は #984 の形だけに当たる）。
    //   ⚠ カウンターロックを持っている時は罰しない（守りがあるので＝#628 と同じ扱い）。
    //   ⚠ **自ゲート防衛の非常事態（上の +9 / +5）には当てない**——あちらは「次の手番で確定で
    //     侵攻される」のを止める手なので、接触され返す危険より重い。
    if (!ctx.hasCounterLock && ctx.myCell && 自ゲートへの脅かし > 2) {
      const 相手の辺 = SEAT_TO_SIDE[c.occupantPlayer];
      const 相手ゲート = 相手の辺 ? GATE_POSITIONS[相手の辺] : null;
      if (相手ゲート) {
        const 戻った後の距離 =
          Math.abs(相手ゲート.row - ctx.myCell.row) + Math.abs(相手ゲート.col - ctx.myCell.col);
        if (戻った後の距離 === 1) score -= 6;
      }
    }
  }
  return score;
}

// cell から cells 群への最小マンハッタン距離。
function minDistTo(cell, cells) {
  let m = Infinity;
  for (const g of cells) {
    const d = Math.abs(g.row - cell.row) + Math.abs(g.col - cell.col);
    if (d < m) m = d;
  }
  return m;
}

// 移動/接触の候補（enriched: {el, isMove, row, col, topCardId, topFaceUp, occupantPlayer}）から
// 最善手を選ぶ。候補が無ければ null。同点はランダムに1つ。
export function chooseMoveCandidate(candidates, driveSeat) {
  if (!candidates || candidates.length === 0) return null;
  const state = getState();
  const active = state.activePlayers ?? [];
  // 🔴【#830・続き868】`player` も持たせる。接触の相手を**名指しで**「自ゲートをどれだけ
  //   脅かしているか」測るのに要る（row/col しか読まない所には影響しない）。
  // 🔴【#902・続き921】作り手は `相手の駒たち` 1つ（相手選びも同じものを使う）。
  const oppPieceCells = 相手の駒たち(state, driveSeat);
  const myGatePos = GATE_POSITIONS[SEAT_TO_SIDE[driveSeat]] || null;
  const ctx = {
    peek: isCpuPeekAllowed(),
    oppAware: isCpuOpponentAware(),
    activePlayers: active,
    locks: lockCountBySeat(state),
    needed: neededColors(state, driveSeat),
    // 方向性スコア用（ユーザー要望2026-08-08）。
    myCell: pieceCellOf(state, driveSeat),
    oppGates: activeOpponentGateCells(state, driveSeat),
    oppPieceCells,
    myGate: myGatePos ? { row: myGatePos.row, col: myGatePos.col } : null,
    // カウンターロックを手札に持っているか（接触の攻め/守りの判断に使う。ユーザー方針2026-08-08）。
    hasCounterLock: state.tokens.some(
      (t) => 手札か(t, driveSeat) && t.cardId === "red-counter-lock"
    ),
    // 【続き922・提案④】1手読みに要るもの。
    //   state … 相手の次の1手を**本物の盤面**から数えるため（候補の enriched 情報だけでは足りない）。
    // ⚠ 「あと1色」は**相手ごと**に 相手の次の一手の重さ() の中で見る（まとめた集合では測れない）。
    state,
  };
  let best = -Infinity;
  const scored = candidates.map((c) => {
    const s = scoreMove(c, driveSeat, ctx);
    if (s > best) best = s;
    return { c, s };
  });
  const top = scored.filter((x) => x.s >= best - 0.01).map((x) => x.c);
  return top[Math.floor(Math.random() * top.length)];
}

// --- 色宣言（ザ・ギャンブル／試練の儀式）の思考 ---------------------------------------------
// ザ・ギャンブル(yellow-gamble): 宣言色が公開ドローに出ると手札を全部捨てる＝「当てたくない」。
//   → 引かれにくい（残りが少ない）色を最少数だけ宣言する。
// 試練の儀式(purple-trial-ritual): 置いたカードが宣言色なら儀式が続く＝「当てたい」。
//   → 出やすい（残りが多い）色を宣言する。
// 中級・上級は公開情報から各色の残り枚数を推定（フェア）。最強のみ山札(順序)をのぞき見して確実な宣言。

const TOTAL_PER_COLOR = 14; // 各7色 = 2種 × 7枚（通常カードのみが山札に入る）

// 公開情報から推定した「まだ引かれ得る各色の枚数」。CPUから見えているカード（ロック・表向きの
// 盤面・自分の手札・公開ドロー・捨て場）を全体(14)から引く。相手の手札・伏せカードは不明として残す。
function remainingByColorFair(state, seat) {
  const gone = {};
  for (const c of COLORS) gone[c] = 0;
  const bump = (cardId) => {
    const col = getCardDefinition(cardId)?.color;
    if (COLORS.includes(col)) gone[col] += 1;
  };
  for (const t of state.tokens) {
    if (t.kind !== "card") continue;
    const loc = t.location;
    const visible =
      loc.zone === "lock" ||
      (loc.zone === "cell" && t.faceUp) ||
      loc.zone === "publicDraw" ||
      (loc.zone === "hand" && loc.player === seat);
    if (visible) bump(t.cardId);
  }
  for (const cardId of state.piles?.discard ?? []) bump(cardId);
  const remaining = {};
  for (const c of COLORS) remaining[c] = Math.max(0, TOTAL_PER_COLOR - gone[c]);
  return remaining;
}

export function chooseDeclaredColors(cardId, requiredCount, driveSeat) {
  const state = getState();
  const seek = cardId !== "yellow-gamble"; // ギャンブルだけ「当てたくない」、それ以外(試練)は「当てたい」
  const n = Math.max(1, requiredCount || 1);

  // 最強: 山札の一番上（次に引かれる/置かれる）をのぞき見する。ただし不具合報告#53
  // 「最強CPUだと試練の儀式などを当てすぎる」への対応で、seek（試練の儀式＝当てたい）側では
  // のぞき見しない。のぞき見すると宣言色が必ず当たり続けて儀式が延々と続き（実測40連続以上、
  // 盤面を延々と移動）、強すぎて理不尽になるため。seek側は下の「フェアな残り枚数推定」に任せ、
  // 最強でも「確率的に賢く当てにいく」程度に留める。のぞき見はギャンブル（当てたくない＝自分の
  // 不利を避けたいだけで無限連鎖にはならない）側でのみ使う。
  if (isCpuPeekAllowed() && !seek) {
    const deck = state.piles?.deck ?? [];
    const topColors = [];
    for (let i = 0; i < n && i < deck.length; i++) {
      topColors.push(getCardDefinition(deck[deck.length - 1 - i])?.color);
    }
    // ギャンブル: これから引かれる n 枚の色を避けて宣言する（虹があれば全色に当たるので避けられない）。
    const hasRainbow = topColors.includes("rainbow");
    if (!hasRainbow) {
      const drawn = new Set(topColors.filter((c) => COLORS.includes(c)));
      const remaining = remainingByColorFair(state, driveSeat);
      // 引かれない色の中から、さらに残りが少ない色を優先して n 色選ぶ（この先の再抽選にも強い）。
      const safe = COLORS.filter((c) => !drawn.has(c)).sort((a, b) => remaining[a] - remaining[b]);
      if (safe.length >= n) return safe.slice(0, n);
    }
    // 避けられない場合は下の一般ロジック（残り最少）で妥協。
  }

  // 中級・上級: スカーシティ推定で宣言。seek=残りが多い色、avoid=残りが少ない色。
  const remaining = remainingByColorFair(state, driveSeat);
  const sorted = COLORS.slice().sort((a, b) => remaining[b] - remaining[a]); // 多い順
  return seek ? sorted.slice(0, n) : sorted.slice(-n);
}

// --- 効果の選択肢（パーティ／選べる罠 等）の思考 ------------------------------------------
// 選択肢はカードごとに意味が違うため、id で分かるカードだけ賢く選び、不明なカードは usable の
// 中からランダム（新人相当）にフォールバックする。usableCandidates は usable:true のものだけが
// 渡ってくる前提（呼び出し側で絞り込み済み）。
const OPTION_RANK = {
  // 0thリメイクの限定カード（志炎者7枚・続き782）: 【志炎】が使えるなら必ずそちら。
  // 🔴 **【志炎】は窓が開いている時しか候補に入らない**（isHandEffectOptionUsable が絞る）ので、
  //   ここで上に置いても「いつでも大きい方を撃つ」にはならない。窓の中でだけ効く。
  // ⚠ 表が無いと `chooseEffectOption` は**ランダム**に落ちる＝せっかく割り込んだのに
  //   小さい方を選ぶことがある（それでは割り込んだ意味がない）。
  "cf-red-ignis": { "cf-red-ignis-shien": 3, "cf-red-ignis-plain": 1 },
  "cf-orange-brand": { "cf-orange-brand-shien": 3, "cf-orange-brand-plain": 1 },
  "cf-yellow-scintilla": { "cf-yellow-scintilla-shien": 3, "cf-yellow-scintilla-plain": 1 },
  "cf-green-ember": { "cf-green-ember-shien": 3, "cf-green-ember-plain": 1 },
  "cf-blue-candela": { "cf-blue-candela-shien": 3, "cf-blue-candela-plain": 1 },
  "cf-pink-flamma": { "cf-pink-flamma-shien": 3, "cf-pink-flamma-plain": 1 },
  "cf-purple-favilla": { "cf-purple-favilla-shien": 3, "cf-purple-favilla-plain": 1 },
  // パーティー（pink-party）: 場のカードを手札に得る(pickup)＞1マス移動(move)＞2枚オープン(open-two)。
  // 高いほど良い。
  // ユーザー要望2026-09-01「パーティの効果では2マスオープンを選ばないように（非合理なことが
  // 多いので）」。マイナスにしておくと、**他に選べる選択肢がある限り絶対に選ばれず**、
  // 2枚オープンしか使えない状況（移動先も場のカードも無い）でだけ選ばれる（＝不発を避ける）。
  // 🔴【2026-11-14・試作】3択目が「相手１人を１マス移動させる（到達は得ない）」に変わった。
  //   相手を良い札から押しのける・ゲートから遠ざける手になるので、**2枚オープン（-10＝他に
  //   選べる限り絶対に選ばない）とは違い、ふつうの手として選ばせる**。
  //   ⚠ ただし自分の得（札を得る・自分が動く）より下に置く——相手を動かすと、移動先が裏向きなら
  //     **相手にその札を見せてしまう**（「移動」の定義にオープンが含まれる）。
  //   ⚠ "open-two" の行は**残してある**（試作を戻す時のため。いまは候補に出ない）。
  "pink-party": { pickup: 3, move: 2, "move-opponent": 1, "open-two": -10 },
  // 選べる罠（blue-choosable-trap）: いずれも損だが、被害の小さい順に。ゲート強制移動(カード損失
  // 無し)＞手札半分捨て（札は失うがロックは無事）＞ロックを1枚捨て（色が減る＝勝利が遠のく最悪）。
  "blue-choosable-trap": { "forced-move-to-own-gate": 3, "discard-half-hand": 2, "discard-one-locked-card": 1 },
  // なないろの欠片（rainbow-shard）: 2枚揃った時に使う想定なので、単なる1枚ドローより「2枚ロック＋2枚
  // ドロー」を優先（handEffectValueForで2枚所持時のみ価値を付けているため、通常ここはlock-pairが選ばれる）。
  "rainbow-shard": { "lock-pair": 2, draw: 1 },
  // 誘惑の黒の烙印★(a)「ロックしなかったら1枚ドローしてよい」のはい/いいえ（confirmGenericYesNoの
  // id="yes"/"no"）。ただの無料ドローで損は無いので、CPUは常に「ドローする」を選ぶ（不具合#115:
  // これが未登録だとchooseEffectOptionが50/50のランダムになり、烙印2枚でも0〜2枚とばらついていた）。
  "black-contract-brand": { yes: 1, no: 0 },
  // 🔴【#855・続き880】報告「CPUがフェスティバルでカードを取らないのなんで？」。
  //   調べたら**取らないのではなく、コイン投げだった**——`chooseEffectOption` は
  //   `OPTION_RANK` に登録の無いカードを**ランダム**に落とす（この表のすぐ上、烙印の注に
  //   「#115: これが未登録だと50/50のランダムになる」と自分で書いてある、その形）。
  //   ⇒ 「はい／いいえ」を聞く 1st EDITION の札を**4枚とも**登録する。
  //   ⚠ `tools/check-cpu-interrupts.mjs` が「はい／いいえを聞く札が全部ここに在るか」を
  //     毎回見張る（新しい札を足した時に、また黙ってコイン投げに落ちないように）。
  //
  //   フェスティバル（【状況】「相手の周囲以外のカードを１枚、手札に加えてもよい」）:
  //   ただで盤面の1枚が手に入る。断る理由が無いので必ず「加える」。
  "1st-orange-festival": { yes: 1, no: 0 },
  //   経済成長（【状況】「１枚ドローしてもよい」）: ただの無料ドロー＝烙印とまったく同じ理屈。
  "1st-pink-growth": { yes: 1, no: 0 },
  //   貴族の特権（「ロックしてもよい、ただし最後のロックはできない」）: ロックは勝利条件
  //   そのものなので、できる時はする。⚠ 最後の1色は元から候補に出ない（＝自滅しない）。
  "1st-yellow-privilege": { yes: 1, no: 0 },
  //   飛空艇アルヴァ（「手札を無作為に３枚捨てる。**そうしたなら**…強制移動してもよい」）:
  //   捨てるのは断れない（既に済んでいる）ので、ここで断ると**捨て損**になる。必ず動く。
  "1st-white-airship": { yes: 1, no: 0 },
  // 🔴 【状況】の【財力】宣言（main.js の feSituationAsk。id は yes/no）。
  //   「隠れている財力まで数えて、この効果を受けるか」を本人に聞く所なので、
  //   **効果が損な札は断るのが正しい**（どちらも一方的な損で、見返りが1つも無い）。
  //   治安悪化＝ロックを1枚捨てる or 手札4枚捨てる／不況＝手札を1枚捨てる。
  "1st-red-unrest": { yes: 0, no: 1 },
  // 🔴【続き882】志炎を募る白塔。**同じ札に2択が2つ**あるので id を分けてある。
  //   ・直下に置く: 手札1枚を出して**2枚ドロー**＝得。必ず置く。
  //   ・壊す: **ロックを1枚捨てる**＝ふつうは勝利条件そのものを削るので壊さない。
  //     🔴🔴【#1012・続き1057】報告「CPUが白塔の下にカードが大量に溜まっていて
  //       白塔を破壊すれば大量に到達コンボ起こせるのに破壊しないのなんで？」。
  //       **そのとおりだった**——到達した札は**既定で手札に入る**ので下の札が次の一番上になり、
  //       表向きが続く限り**到達が連鎖する**（ユーザーの指摘 2026-12-10）。
  //       ⇒ 下の `rankOf` で**割に合う時だけ**この 0 を上書きする（表はそのまま＝既定は壊さない）。
  "new-white-tower": { "place-yes": 1, "place-no": 0, "break-yes": 0, "break-no": 1 },
  "1st-black-depression": { yes: 0, no: 1 },
  // 🔴【続き922】今回撃てるようにした札の2択（登録が無いと**コイン投げ**になる＝#115/#855）。
  //   バスストップ: 「手札1枚捨てて表向きで置く」より「裏向きで置く」——**手札を失わない**。
  "ex0-orange-bus-stop": { "ex0-busstop-facedown": 2, "ex0-busstop-discard-faceup": 1 },
  //   スラム街（到達・踏んだ本人が選ぶ）: 手札を無作為に2枚まで捨てる方が、ロックを1枚失うより軽い
  //   （ロックは勝利条件そのもの＝選べる罠の並びと同じ考え方）。
  "1st-purple-slum": { "1st-slum-random-discard": 2, "1st-slum-discard-locked": 1 },
  // 🔴【#610・2026-11-13】報告「CPUがジャンプ台を取れたはずなのにオープンを選んだ」。
  //   行動ログで **色寄せの笛（赤）** と確定（報告の『増殖』はカード名の記憶違い）。
  //   この2択は登録が無く、main.js の #120 のコメントどおり**コイン投げ**になっていた。
  //   ⇒ 「同色の表向きカードを手札に得る」を上に置く。取るのは**確実な1枚**で、
  //     オープンは**裏向きの札を1枚めくるだけ**（自分の得になるとは限らず、
  //     しかも相手に情報を与える）。
  //   ⚠ 強いマイナスにはしない（-5 以下だと dropAvoidedOptions が候補から外す）。
  //     場に同色の表向きが無い時は『取る』が使えないので、オープンが正しく残る。
  ...Object.fromEntries(
    ["red", "orange", "yellow", "green", "blue", "pink", "purple"].map((c) => [
      "ex0-flute-" + c,
      { "ex0-flute-pickup": 3, "ex0-flute-flip": 1 },
    ])
  ),
};

// 【#615】色寄せの笛で「取る」対象が、笛そのもの以外に1枚も無いか。
// ⚠ なないろの欠片は「★ これはすべての色」なので、同色として数える
//   （続き698 の #613 で engine 側も同じ扱いにした）。
function 取れるのが笛だけ(state, cardId) {
  const 色 = getCardDefinition(cardId)?.color;
  if (!色) return false;
  const 札 = state?.tokens ?? [];
  for (const t of 札) {
    if (t.kind !== "card" || !t.faceUp || t.location?.zone !== "cell") continue;
    if (String(t.cardId).startsWith("ex0-flute-")) continue;
    const d = getCardDefinition(t.cardId);
    if (!d) continue;
    if (d.color === 色 || d.color === "rainbow") return false;
  }
  return true;
}

// --- ゲート侵攻の状況判断（ユーザー要望2026-08-08「ゲート侵攻に重きを」） ---------------------
function pieceCellOf(state, seat) {
  const p = state.tokens.find((t) => t.kind === "piece" && t.player === seat);
  return p && p.location.zone === "cell" ? { row: p.location.row, col: p.location.col } : null;
}
function activeOpponentGateCells(state, seat) {
  const active = state.activePlayers ?? [];
  const cells = [];
  for (const [side, pos] of Object.entries(GATE_POSITIONS)) {
    const owner = SIDE_TO_SEAT[side];
    if (owner && owner !== seat && active.includes(owner)) cells.push({ row: pos.row, col: pos.col });
  }
  return cells;
}
// 🔴🔴【#1064・続き1146】このターンを終了する札を撃ってよいか。
//   ユーザー報告「CPUがディメンションを使ったのに、食べ過ぎで自らターンを終えた」。
//   ディメンションは**追色コストで手札を1枚捨てて**「このターンの移動を2マスにする」札なので、
//   移動する前にターンを終えると**払った1枚が丸損**になる（#310 で「2回撃つのは損」を
//   直したのと同じ家族）。
//   ⚠ ハンドフェイズは**ムーブフェイズより前**（ロック→ハンド→ムーブ）なので、
//     伸びが立っている＝まだ移動していない、とみなしてよい。
//     効果でハンドフェイズへ戻った後（＝移動済み）は惜しくないが、その見分けは付かないので
//     **安全側（撃たない）**に倒す——2枚ドローを見送る損より、払った札と2マス移動を
//     捨てる損の方が大きい。

// 🔴🔴【#1048・続き1148】追色コストを**なないろの欠片でしか払えない**か。
//   ユーザー指摘「CPUがなないろの欠片2枚持ちでセレナーデを使ったが、**コストに欠片を捨てて**
//   いる。欠片2枚でロックするのもセレナーデで1枚ロックするのも勝利への歩みは同じなら、
//   欠片2枚ロック（＋2枚ドロー）の方が得では？」——**そのとおり**。
//   欠片は「すべての色」なので、同色の札が他に無いと**追色コストに食われる**。
//   ⚠ 欠片が**2枚**ある時だけ効かせる——1枚しか無い時は「2枚ロック」が使えないので、
//     欠片をコストに使ってでもロックを進める方が得（欠片はロックフェイズでは
//     ロックできない札なので、抱えていても色は増えない）。
function 追色を欠片でしか払えないか(state, seat, cardId) {
  const 色 = getCardDefinition(cardId)?.color;
  if (!色) return false;
  const 手札 = 手札の札(state, seat);
  const 欠片 = 手札.filter((t) => t.cardId === "rainbow-shard").length;
  if (欠片 < 2) return false;
  const 同色のほか = 手札.some((t) => t.cardId !== "rainbow-shard" && getCardDefinition(t.cardId)?.color === 色);
  return !同色のほか;
}

function ターンを捨てるのは惜しいか(state, seat) {
  return isMovementBoostActiveThisTurn(seat);
}
// 今まさに相手ゲートに乗っている（＝このままターン終了でゲート侵攻できる）か。
function isOnActiveOpponentGate(state, seat) {
  const cell = pieceCellOf(state, seat);
  if (!cell) return false;
  return activeOpponentGateCells(state, seat).some((g) => g.row === cell.row && g.col === cell.col);
}
// 1マス（上下左右）移動で相手ゲートに乗れるか。
// 🔴🔴【#903・続き921】**「あと1マス」でも、そのゲートにカードが無ければ乗れない。**
//   通常の移動は「**カードが在って、駒が居ない**マス」にしか行けない（getMoveCandidates）。
//   ここを**距離だけ**で見ていたので、CPU は**乗れないゲートを「もう乗れる」と思い込んで**いた:
//     ・合同建設で**自ゲート**に置いてしまい、肝心の足場を作らなかった（報告 #903 そのもの）
//     ・パーティの「1マス移動」を高く買った（乗れないのに）
//     ・自ゲートのカードが侵攻で戻ってくると見込んだ（侵攻できないのに）
//   ⇒ **乗れる条件まで見る。** 4か所とも同じ勘違いなので、ここ1つ直せば全部直る。
//   ⓘ 「足場が無いなら自分で作る」方は chooseEmptyCellToPlace が受け持つ（すぐ下）。
function canReachOpponentGateInOneStep(state, seat) {
  const cell = pieceCellOf(state, seat);
  if (!cell) return false;
  return activeOpponentGateCells(state, seat).some(
    (g) =>
      Math.abs(g.row - cell.row) + Math.abs(g.col - cell.col) === 1 &&
      cellHasCard(state, g.row, g.col) &&
      !cellHasPiece(state, g.row, g.col)
  );
}

// 不具合報告#205「CPUがパーティで2枚オープンを選びました！なんでだろう？」。原因は、
// 選択肢の評価（chooseEffectOption / OPTION_RANK）が**賢いCPU（中級以上）でしか使われず**、
// 新人CPU・時間切れの自動代行は使える選択肢からランダムに選んでいたこと。「2枚オープンは
// 選ばない」のような“強いマイナス”は戦略の good/better ではなく「やってはいけない」なので、
// 難易度に関係なく避ける。他に選べる選択肢が無い時だけ残す（不発を避ける）。
const OPTION_AVOID_THRESHOLD = -5;
export function dropAvoidedOptions(cardId, usableCandidates) {
  const list = usableCandidates ?? [];
  const rankMap = OPTION_RANK[cardId];
  if (!rankMap || list.length === 0) return list;
  const kept = list.filter((o) => (rankMap[o.id] ?? 0) > OPTION_AVOID_THRESHOLD);
  return kept.length > 0 ? kept : list;
}

// 🔴【#945・続き1006】自分のゲートに相手が乗っていて、**その相手を実際に動かせる**か。
//   ⚠ 「動かせるか」は main.js が**本物の候補から**渡す席の一覧（opt.movableSeats）で見る
//     ——「1マス先にカードがあって駒がいない」の数え方をここに写すと必ずズレる。
//   ⚠ 距離の物差しは 自ゲートへの距離（#902・続き921 と同じ式。ここ1つだけ）。
function 自ゲートの侵入者を動かせる(state, driveSeat, opt) {
  const 席たち = opt?.movableSeats;
  if (!Array.isArray(席たち) || 席たち.length === 0) return false;
  const myGate = ownGateCell(driveSeat);
  if (!myGate) return false;
  const 駒 = 相手の駒たち(state, driveSeat);
  return 席たち.some((p) => p && p !== driveSeat && 自ゲートへの距離(myGate, 駒, p) === 0);
}

// 🔴🔴【#1012・続き1057】志炎を募る白塔を「壊す」と、どれだけ到達が続くか。
//   到達した札は**既定で手札に入る**ので、下の表向きが次の一番上になって**また到達する**
//   （移動系で駒がそのマスを離れた時だけ止まる）。＝ **表向きが続いている枚数**が取り分。
//   ⚠ 塔は**自分が今いるマス**の一番上に在る（到達効果を処理している最中なので）。
//   ⚠ 裏向きに当たったらそこで止める（めくられないので連鎖しない）。
function 白塔を壊した時の到達の数(state, seat) {
  const 駒 = pieceCellOf(state, seat);
  if (!駒) return 0;
  const 積み = (state.tokens || []).filter(
    (t) => t.kind === "card" && t.location?.zone === "cell" && t.location.row === 駒.row && t.location.col === 駒.col
  );
  if (積み.length < 2) return 0;
  if (積み[積み.length - 1].cardId !== "new-white-tower") return 0;
  let 数 = 0;
  for (let i = 積み.length - 2; i >= 0; i--) {
    if (!積み[i].faceUp) break;
    数++;
  }
  return 数;
}
// 捨てても**色が減らない**ロックが在るか（同じ色を2枚以上ロックしている＝重複）。
//   ⚠ 7色勝利は**色の種類**で数えるので、重複の1枚を捨てても勝利条件は1ミリも減らない。
//   ⚠ ファースト／エターナルは他の効果の対象にならないので、そもそも捨てられない
//     （数え方は isTargetableToken ＝ engine と同じ入口を通す）。
function 捨てても色が減らないロック(state, seat) {
  const side = SEAT_TO_SIDE[seat];
  const 札 = (state.tokens || []).filter(
    (t) => t.kind === "card" && t.location?.zone === "lock" && t.location.side === side && isTargetableToken(t)
  );
  const 色ごと = new Map();
  for (const t of 札) {
    const c = getCardDefinition(t.cardId)?.color;
    if (!c) continue;
    色ごと.set(c, (色ごと.get(c) || 0) + 1);
  }
  return 札.filter((t) => {
    const c = getCardDefinition(t.cardId)?.color;
    return c && (色ごと.get(c) || 0) >= 2;
  });
}
// 【#1012・続き1057】ロックを1枚捨てる時、**色が減らない1枚**を選ぶ（選べる罠でも効く）。
//   ⚠ 重複が無ければ今までどおり無作為（＝不発にしない＝善処の原則）。
export function chooseLockedToDiscard(candidates, driveSeat, state, rand) {
  const 安全 = 捨てても色が減らないロック(state, driveSeat);
  const 安全な場所 = candidates.filter((c) =>
    安全.some((t) => t.location.side === c.side && t.location.index === c.index)
  );
  return rand(安全な場所.length > 0 ? 安全な場所 : candidates);
}

export function chooseEffectOption(cardId, usableCandidates, driveSeat) {
  if (!usableCandidates || usableCandidates.length === 0) return null;
  const rankMap = OPTION_RANK[cardId];
  if (!rankMap) {
    // 未対応のカード（ザ・ギャンブルの公開方式・なないろの欠片のロック先等）は無理に評価せず
    // ランダム（新人相当）。
    return usableCandidates[Math.floor(Math.random() * usableCandidates.length)];
  }
  const state = getState();
  const rankOf = (opt) => {
    let r = rankMap[opt.id] ?? 0;
    // 🔴🔴【#1012・続き1057】志炎を募る白塔の「壊す」。既定は 0（損だからしない）だが、
    //   **① 捨てても色が減らないロックが在り、② 下に表向きが1枚以上ある**時だけ上へ。
    //   その時の取り分は「下の表向きの枚数ぶんの到達」で、到達した札は手札に入る＝**ただの得**。
    //   ⚠ 色が減る捨て方しか無い時は**今までどおり壊さない**（勝利条件を削らない）。
    if (cardId === "new-white-tower" && opt.id === "break-yes") {
      const 到達 = 白塔を壊した時の到達の数(state, driveSeat);
      if (到達 >= 1 && 捨てても色が減らないロック(state, driveSeat).length > 0) r = 3;
    }
    // ゲート侵攻重視（ユーザー要望2026-08-08）:
    // ・パーティの「1マス移動」で相手ゲートに乗れるなら、拾うより移動を優先（侵攻セットアップ）。
    if (cardId === "pink-party" && opt.id === "move" && canReachOpponentGateInOneStep(state, driveSeat)) r = 5;
    // ・選べる罠の「自ゲートへ強制移動」は、今まさに相手ゲートに乗って侵攻できる状況なら避ける
    //   （自ゲートへ戻ると侵攻が消える）。手札半分捨て等の方がマシ。
    if (cardId === "blue-choosable-trap" && opt.id === "forced-move-to-own-gate" && isOnActiveOpponentGate(state, driveSeat)) r = -1;
    // 🔴🔴【#945・続き1006】報告「パーティの効果選択で私を移動させればゲート侵攻を
    //   防げたのにしてこなかった」。**そのとおりだった**——3択の評価は
    //   「拾う(3) ＞ 1マス移動(2) ＞ 相手を動かす(1)」の固定で、**自分のゲートに
    //   乗られていても1ミリも変わらなかった**（#902・続き921 で直したのは「誰を狙うか」
    //   の方で、「どの選択肢を選ぶか」はそのままだった）。
    //   ⇒ **自分のゲートに乗られていて、その相手を実際に動かせる時だけ**、拾うより上へ。
    //     1マスどかせば、このターンの終わりの侵攻が消える（ゲート侵攻は「ターン終了」が
    //     押された瞬間に手番の人に限らず判定される＝gate-invasion.js）。
    //   ⚠ **乗られている時だけ**にする。距離1・2で動かしても、押しやる先がゲートの隣とは
    //     限らないので守りにならないし、下手をすると**ゲートの上に押し込む**。
    //   ⚠ 「自分が今まさに相手ゲートに乗れる」時（下の move の 5）の方は**上に置いたまま**
    //     ——攻め込む方を優先する（ユーザー要望2026-08-08「ゲート侵攻に重きを」）。
    //     防ぐと何も起きないが、撃ち合えば互いにエターナルを得る＝攻めの方が前へ進む。
    if (cardId === "pink-party" && opt.id === "move-opponent" && 自ゲートの侵入者を動かせる(state, driveSeat, opt)) r = 4;
    // 🔴【#615・2026-11-13】報告「CPUが笛で笛を手札に加えた。次自分が進む予定の場所を
    //   オープンのがいい気がするけど」。#610 で入れた「取る＞オープン」は**取れるものが
    //   他に在る前提**で、**取れるのが笛そのものしか無い時**は意味が薄い
    //   （取っても、その笛でまた同じ2択が来るだけ）。⇒ その時だけ取るの評価を下げて、
    //   オープン（裏向きを1枚めくって場の情報が増える）を選ばせる。
    //   ⚠ 取る対象が他にも在るなら今までどおり「取る」が上（#610 の判断は変えない）。
    if (/^ex0-flute-/.test(cardId) && opt.id === "ex0-flute-pickup" && 取れるのが笛だけ(state, cardId)) r = 0;
    return r;
  };
  let best = null;
  let bestScore = -Infinity;
  for (const opt of usableCandidates) {
    const score = rankOf(opt);
    if (score > bestScore) {
      bestScore = score;
      best = opt;
    }
  }
  return best ?? usableCandidates[0];
}

// 効果中のマス選択（type:"cell"の自動代行）用。候補に相手ゲートがあればそこを最優先で選ぶ
// （パーティの1マス移動先・試練の隣接マス等でゲートへ向かう＝侵攻セットアップ）。無ければ
// ランダム（新人相当）。ユーザー要望2026-08-08「ゲート侵攻に重きを」。
// そのマスの一番上の“表向き”カード（{cardId, color}）。裏向き/無しはnull（表向きは公開情報＝フェア）。
function topFaceUpCardAt(state, row, col) {
  const cards = state.tokens.filter(
    (t) => t.kind === "card" && t.location.zone === "cell" && t.location.row === row && t.location.col === col
  );
  const top = cards[cards.length - 1]; // 末尾＝一番上（1番上の原則）
  if (!top || !top.faceUp) return null;
  return { cardId: top.cardId, color: getCardDefinition(top.cardId)?.color ?? null };
}

// そのマスのカードを取り除くと、相手のゲート侵攻の踏み台を1つ潰せるか（ユーザー要望2026-08-08
// 「人間のゲート侵攻を予測して移動予定先のカードを無くす」）。移動は移動先にカードが必要なため、
// 侵攻経路上のカードを拾ってしまえば相手はそのマスへ進めない。判定: 自分のゲートを脅かしている
// （近い）相手駒に隣接し、かつ自分のゲートにその相手駒より近いマス＝相手の“次の一歩”。
function blocksOpponentInvasionStep(state, seat, cell) {
  const gatePos = GATE_POSITIONS[SEAT_TO_SIDE[seat]];
  if (!gatePos) return false;
  const gateCell = { row: gatePos.row, col: gatePos.col };
  const distToGate = (p) => Math.abs(p.row - gateCell.row) + Math.abs(p.col - gateCell.col);
  const cellDist = distToGate(cell);
  const active = state.activePlayers ?? [];
  for (const t of state.tokens) {
    if (t.kind !== "piece" || t.player === seat || !active.includes(t.player) || t.location.zone !== "cell") continue;
    const opp = { row: t.location.row, col: t.location.col };
    const oppDist = distToGate(opp);
    const adjacent = Math.abs(cell.row - opp.row) + Math.abs(cell.col - opp.col) === 1;
    if (oppDist <= 4 && adjacent && cellDist < oppDist) return true; // 相手が侵攻中で、cellはその踏み台
  }
  return false;
}

// 参加中の相手のうち「あと1色で7色勝利」の人が必要としている色の集合（不具合報告#201）。
// その色の表向きカードを場から回収してしまえば、相手の勝ち筋を1つ潰せる。
function opponentsLastNeededColors(state, seat) {
  const out = new Set();
  for (const p of state.activePlayers ?? []) {
    if (p === seat) continue;
    const missing = [...neededColors(state, p)];
    if (missing.length === 1) out.add(missing[0]);
  }
  return out;
}

// #313（ユーザー要望「ワイナウェアで破壊するのは相手が欲しそうな色のカードまたは相手の移動候補が
// いい」）。マス選択は用途で価値がまるごと逆さまになる——「拾う/置く」なら要る色や相手ゲートは
// 大歓迎だが、「そのマスのカードを全部捨てる（＝壊す）」では要る色を壊すのは自滅で、相手ゲートの
// カードを壊すと自分の侵攻の足場まで消える。purpose を受け取って選び方を切り替える。
// purpose: "destroy"（ワイナウエア）／それ以外は従来どおり「拾う・オープンする」前提。
// 🔴【#945・続き1006】パーティの「相手1人を1マス移動させる」で、**どの相手をどかすか**。
//   ⚠ 物差しは **chooseTargetPlayer と同じ**（#902・続き921 で「自ゲートに乗っている相手が
//     いちばん上」と決めた判断）。ここに書き写すと必ず片方が古くなる。
function 動かす相手のマス(candidates, driveSeat, state) {
  const 席ごとのマス = new Map();
  for (const c of candidates || []) {
    if (!c || c.row == null || c.col == null) continue;
    const 駒 = state.tokens.find(
      (t) => t.kind === "piece" && t.location.zone === "cell" && t.location.row === c.row && t.location.col === c.col
    );
    if (駒?.player && 駒.player !== driveSeat && !席ごとのマス.has(駒.player)) 席ごとのマス.set(駒.player, c);
  }
  if (席ごとのマス.size === 0) return null;
  const 選んだ席 = chooseTargetPlayer([...席ごとのマス.keys()], driveSeat);
  return 選んだ席 ? 席ごとのマス.get(選んだ席) ?? null : null;
}

// 🔴【#945・続き1006】**どこへ押しやるか。** 考え方は2つだけ。
//   ① **どのゲートにも乗せない**（自分のゲートは言うまでもないが、別の相手のゲートへ
//      押し込むのも損＝押された相手がターン終了時に侵攻して得をする。移動の採点
//      （scoreMove）の「その相手が別の相手のゲートに乗るのも、こちらにとって損」と同じ判断）。
//   ② 残った中では**自分のゲートから遠いマス**へ（また戻ってこられるまでの手数を稼ぐ）。
//   ⚠ ①で全部外れる時は候補を減らさない（効果を不発にしない＝dropAvoidedCells と同じ作法）。
function 押しやる先(candidates, driveSeat, state, rand) {
  const list = (candidates || []).filter((c) => c && c.row != null && c.col != null);
  if (list.length === 0) return null;
  const ゲート = [...activeOpponentGateCells(state, driveSeat)];
  const 自ゲート = ownGateCell(driveSeat);
  if (自ゲート) ゲート.push(自ゲート);
  const ゲートを除いた = list.filter((c) => !ゲート.some((g) => g.row === c.row && g.col === c.col));
  const 候補 = ゲートを除いた.length > 0 ? ゲートを除いた : list;
  if (!自ゲート) return rand(候補);
  let 最遠 = -Infinity;
  const 採点 = 候補.map((c) => {
    const d = Math.abs(c.row - 自ゲート.row) + Math.abs(c.col - 自ゲート.col);
    if (d > 最遠) 最遠 = d;
    return { c, d };
  });
  return rand(採点.filter((x) => x.d >= 最遠).map((x) => x.c));
}

export function chooseEffectCell(candidates, driveSeat, purpose, cardId) {
  if (!candidates || candidates.length === 0) return null;
  const state = getState();
  const rand = (arr) => arr[Math.floor(Math.random() * arr.length)];
  if (purpose === "destroy") return chooseCellToDestroy(candidates, driveSeat, state, rand);
  // 【#1012・続き1057】ロックを1枚捨てる所（選べる罠・白塔）。色が減らない1枚を選ぶ。
  if (purpose === "discard-locked") return chooseLockedToDiscard(candidates, driveSeat, state, rand);
  if (purpose === "place") return chooseCellToPlace(candidates, driveSeat, state, rand, cardId);
  if (purpose === "move") return chooseMoveDestinationCell(candidates, driveSeat) ?? rand(candidates);
  // 🔴【#945・続き1006】パーティの「相手1人を1マス移動させる」専用の2つ。
  //   既定の判断（下の優先1〜6）は**自分が拾う/乗るため**のものなので、
  //   「誰をどかすか」「どこへ押しやるか」には**正反対のことを言う**（#340 と同じ罠）。
  if (purpose === "opponent-to-move") return 動かす相手のマス(candidates, driveSeat, state) ?? rand(candidates);
  if (purpose === "move-opponent-dest") return 押しやる先(candidates, driveSeat, state, rand);
  // 優先1: 相手ゲートに乗れる候補（ゲート侵攻セットアップ）。
  const gates = activeOpponentGateCells(state, driveSeat);
  const gateCandidates = candidates.filter((c) => gates.some((g) => g.row === c.row && g.col === c.col));
  if (gateCandidates.length > 0) return rand(gateCandidates);
  // 優先2: 相手の“あと1色”を潰す（不具合報告#201「私が後、緑を集めれば勝ちの段階でCPUが
  // パーティに到達したが、盤面の緑のカードを回収しなかった」）。相手が6色ロック済み＝あと1色で
  // 勝ちの時、その色の表向きカードが候補にあれば回収して勝ち筋を断つ。自分が要る色を取る
  // （下の優先4）より、相手の勝利を止める方を先にする。
  const denyColors = opponentsLastNeededColors(state, driveSeat);
  if (denyColors.size > 0) {
    const denyCandidates = candidates.filter((c) => {
      const card = topFaceUpCardAt(state, c.row, c.col);
      return card?.color && denyColors.has(card.color);
    });
    if (denyCandidates.length > 0) return rand(denyCandidates);
  }
  // 優先3: 自ゲート防衛。相手の侵攻経路上のカードがあれば拾って踏み台を潰す（進めなくする）。
  const defensiveCandidates = candidates.filter((c) => topFaceUpCardAt(state, c.row, c.col) && blocksOpponentInvasionStep(state, driveSeat, c));
  if (defensiveCandidates.length > 0) return rand(defensiveCandidates);
  // 優先4: 場に出ている“強い道具”は積極的に手札へ回収する。左から順に優先。
  //   pink-party … #226（ユーザー要望「CPUは相手の踏んだパーティは積極的に回収していった方が
  //     いい。相手のリソースも減らせる」）。パーティは伏せて置く→自分で踏んで手札に戻す、を
  //     繰り返せる“使い回せる”カードなので、盤面にある間に奪うと相手のループを断てる。
  //   red-jump-pad … ユーザー要望2026-08-08（機動力/防衛の道具）。
  const PICKUP_PRIORITY_CARDS = ["pink-party", "red-jump-pad"];
  for (const wanted of PICKUP_PRIORITY_CARDS) {
    const hits = candidates.filter((c) => topFaceUpCardAt(state, c.row, c.col)?.cardId === wanted);
    if (hits.length > 0) return rand(hits);
  }
  // 優先5: まだ要る色の“表向き”カードがあるマス（拾えば7色勝利へ前進）。
  const needed = neededColors(state, driveSeat);
  const neededCardCandidates = candidates.filter((c) => {
    const card = topFaceUpCardAt(state, c.row, c.col);
    return card?.color && needed.has(card.color);
  });
  if (neededCardCandidates.length > 0) return rand(neededCardCandidates);
  // 優先6: 目的の無いマス選択（パーティの2枚オープンの伏せマス等、上の表向き条件に当てはまらない
  // 場合）でも、完全ランダムで“無関係なところ”を選ばない（不具合#39対応）。相手ゲートに最も近い
  // マスを選ぶ＝侵攻ルート上の伏せカードを偵察する、という目的を持たせる。相手ゲートが無ければ
  // 従来どおりランダム。
  const gateCells = activeOpponentGateCells(state, driveSeat);
  if (gateCells.length > 0) {
    let best = Infinity;
    const scored = candidates.map((c) => {
      const d = minDistTo({ row: c.row, col: c.col }, gateCells);
      if (d < best) best = d;
      return { c, d };
    });
    const closest = scored.filter((x) => x.d <= best).map((x) => x.c);
    return rand(closest);
  }
  return rand(candidates);
}

// #313: 「そのマスのカードを全部捨てる」（紅蓮の火山 ワイナウエア）の対象マス。
// 壊して一番おいしいのは、①相手の次の一歩（移動はカードのあるマスにしか行けないので、踏み台を
// 消すと相手はそこへ進めない＝ユーザーの言う「相手の移動候補」）②相手がまだ要る色の表向きカード
// （拾われると相手のロックが1色進む＝ユーザーの言う「相手が欲しそうな色」）。逆に、自分がまだ要る
// 色・自分の足場・相手ゲートのカードを壊すのは自滅なので減点する。同点なら無作為（一本道を避ける）。
function chooseCellToDestroy(candidates, seat, state, rand) {
  const myNeeds = neededColors(state, seat);
  const lastNeeds = opponentsLastNeededColors(state, seat); // あと1色で勝つ相手が欲しい色
  const oppNeeds = new Set();
  for (const p of (state.activePlayers || []).filter((x) => x !== seat)) for (const c of neededColors(state, p)) oppNeeds.add(c);
  const oppGates = activeOpponentGateCells(state, seat);
  const myGate = ownGateCell(seat);
  const myCell = pieceCellOf(state, seat);
  const oppCells = (state.activePlayers || [])
    .filter((p) => p !== seat)
    .map((p) => pieceCellOf(state, p))
    .filter(Boolean);
  const stackCountAt = (c) =>
    state.tokens.filter(
      (t) => t.kind === "card" && t.location.zone === "cell" && t.location.row === c.row && t.location.col === c.col
    ).length;

  const score = (c) => {
    let v = 0;
    const top = topFaceUpCardAt(state, c.row, c.col);
    // ①相手の侵攻の踏み台（自ゲートへ向かう次の一歩）を消す＝守り。一番強い。
    if (blocksOpponentInvasionStep(state, seat, c)) v += 5;
    // ②相手が欲しい色の表向きカードを消す（あと1色の相手のものなら勝ち筋を直接断てる）。
    if (top?.color && lastNeeds.has(top.color)) v += 4;
    else if (top?.color && oppNeeds.has(top.color)) v += 3;
    // ③相手の駒の隣＝相手の移動先の候補を1つ減らす。
    if (oppCells.some((o) => manhattan(o, c) === 1)) v += 2;
    // ④自分のゲートに置かれたカードは相手の着地の足場になる。相手が近い時だけ消す価値がある。
    if (myGate && c.row === myGate.row && c.col === myGate.col) v += opponentThreateningOwnGate(state, seat, 3) ? 3 : -2;
    // ⑤積み重なっているマスはまとめて減らせる（1枚につき+1、上限+2）。
    v += Math.min(2, Math.max(0, stackCountAt(c) - 1));
    // ⑥自滅の減点: 自分がまだ要る色／自分の次の一歩／相手ゲート（自分の侵攻の足場）。
    if (top?.color && myNeeds.has(top.color)) v -= 4;
    if (myCell && manhattan(myCell, c) === 1) v -= 3;
    if (oppGates.some((g) => g.row === c.row && g.col === c.col)) v -= 5;
    return v;
  };

  let best = -Infinity;
  const scored = candidates.map((c) => {
    const v = score(c);
    if (v > best) best = v;
    return { c, v };
  });
  return rand(scored.filter((x) => x.v >= best).map((x) => x.c));
}

// #336: CPUの自動選択でだけ「なるべく選ばない候補」を外す。**外した結果が空になるなら
// 元のまま返す**（効果を不発にしない＝善処の原則）。人間の候補・ハイライトには一切触れない
// （呼び出しているのは main.js のCPU自動解決だけ）。この形にしてあるのは、続き442の教訓
// 「送る側だけでなく受け取る側が繋がっているかまで測る」ために、ここを直接測れるようにするため。
export function dropAvoidedCells(candidates, avoidCells) {
  if (!Array.isArray(candidates) || !avoidCells || avoidCells.length === 0) return candidates;
  const kept = candidates.filter((c) => !avoidCells.some((a) => a.row === c.row && a.col === c.col));
  return kept.length > 0 ? kept : candidates;
}
export function dropAvoidedTokenIds(tokenIds, avoidTokenIds) {
  const all = [...(tokenIds || [])];
  if (!avoidTokenIds || avoidTokenIds.length === 0) return all;
  const kept = all.filter((id) => !avoidTokenIds.includes(id));
  return kept.length > 0 ? kept : all;
}

// #337（ユーザー報告「CPUが増殖する樹々の手札効果で各プレイヤーのゲートにカード置いたけど、
// 目指してなさそうなゲートにも置いたのなんでだろう？」）。「山札/手札からこのマスへ置く」
// （増殖する樹々の手札効果・プリドゥエン等、PLACE_CARD の CHOOSE）の置き先。
// 従来は用途を渡していなかったので chooseEffectCell の既定＝「拾う/乗る」用の判断が効き、
// 優先1「候補に相手ゲートがあればそこ」で**参加者全員のゲートに1枚ずつ**置いていた。
// 置くことの意味は「そこが着地できるマスになる」（移動はカードのあるマスにしか行けない）
// ＝自分の侵攻ルートを敷く手なので、狙っていない相手のゲートに敷くのは足場を配るだけ。
function chooseCellToPlace(candidates, seat, state, rand, cardId) {
  // 🔴🔴【続き922】**罠として置くのか、足場として置くのかで狙いが正反対になる。**
  //   それまではどちらも「足場」として扱っていたので、**伏せ札のトラップを自分の隣に置く**
  //   （下の「距離1なら +2」）形になっていた＝自分が踏む所に罠を置く。続き921 の申し送りで
  //   「置き先の判断が先に要る」と書いた、まさにそこ。
  //   ⚠ 判定は **arrivalValueOf（「そのマスに着地して到達効果を受けるのが得か損か」の表）に聞く**
  //     ——同じ事実を2か所に書かない。負の札＝踏むと損＝**罠**（選べる罠 -7・オレンジバス -7 等）。
  //   ⚠ cardId が渡ってこない時（purpose だけの古い呼び方）は**今までどおり足場**として扱う。
  if (arrivalValueOf(cardId) < 0) return 罠の置き先(candidates, seat, state, rand);
  const myCell = pieceCellOf(state, seat);
  const myGate = ownGateCell(seat);
  const oppGates = activeOpponentGateCells(state, seat);
  const at = (list, c) => list.some((g) => g.row === c.row && g.col === c.col);
  // 自分が狙っているゲート＝自分の駒から一番近い相手ゲートのうち、**もう手が届く**もの。
  // 「一番近い」だけで判定すると、盤の中央寄りにいる時は3つとも同じ距離になり、
  // 結局3つとも「狙っている」ことになって全員のゲートに置いてしまう（#337の実測で確認）。
  // 移動は1ターン1マス（ディメンションで2マス）なので、2マス以内＝次の1〜2手で乗れる距離。
  const REACHABLE_GATE_DIST = 2;
  let nearestOppGateDist = Infinity;
  let targetGates = [];
  if (myCell && oppGates.length > 0) {
    nearestOppGateDist = Math.min(...oppGates.map((g) => manhattan(myCell, g)));
    // 0マス＝もう乗っている＝そこに着地点を作る必要は無い（むしろ #311 のとおり、この時は
    // 自分のゲートに置いて侵攻の3段階目で回収するのが一番得）。1〜2マスの時だけ「狙う」と見なす。
    if (nearestOppGateDist >= 1 && nearestOppGateDist <= REACHABLE_GATE_DIST)
      targetGates = oppGates.filter((g) => manhattan(myCell, g) === nearestOppGateDist);
  }
  // #311 と同じ判断: 侵攻が見込めて相手が自ゲートに近くないなら、自ゲートに置いた札は
  // ゲート侵攻の3段階目でそのまま手札へ戻る＝実質ノーコスト。逆に普段は相手の踏み台になる。
  const ownGateGood =
    !!myGate &&
    (isOnActiveOpponentGate(state, seat) || canReachOpponentGateInOneStep(state, seat)) &&
    !opponentThreateningOwnGate(state, seat, 3);
  const oppPieceCells = state.tokens
    .filter((t) => t.kind === "piece" && t.location.zone === "cell" && t.player && t.player !== seat)
    .map((t) => t.location);
  const score = (c) => {
    if (c.row == null || c.col == null) return 0; // ロックスロット等（この用途では来ない想定）
    let v = 0;
    if (myGate && c.row === myGate.row && c.col === myGate.col) v += ownGateGood ? 5 : -4;
    else if (at(targetGates, c)) v += 4; // もう手が届く相手ゲート＝侵攻の着地点を作る
    else if (at(oppGates, c)) v -= 3; // 遠い相手のゲート＝今作っても自分では使えない足場配り
    if (myCell) {
      const d = manhattan(myCell, c);
      if (d === 1) v += 2; // 自分の次の一歩
      else if (d === 2) v += 1;
      if (oppGates.length > 0 && Number.isFinite(nearestOppGateDist)) {
        // 自分→そのマス→一番近い相手ゲート が遠回りになっていない＝侵攻ルート上の踏み台。
        const dg = Math.min(...oppGates.map((g) => manhattan(c, g)));
        if (d + dg <= nearestOppGateDist) v += 2;
      }
    }
    for (const p of oppPieceCells) if (manhattan(p, c) === 1) v -= 2; // 相手の次の一歩を作らない
    if (cellHasCard(state, c.row, c.col)) v -= 1; // 既にカードがある＝新しい足場にならない
    return v;
  };
  let best = -Infinity;
  const scored = candidates.map((c) => {
    const v = score(c);
    if (v > best) best = v;
    return { c, v };
  });
  return rand(scored.filter((x) => x.v >= best).map((x) => x.c));
}

// 🔴【続き922】**踏むと損な札（罠）の置き先。** 足場の置き先（上）とは狙いが正反対なので、
//   同じ採点に条件を足すのではなく**別の関数**にした（条件を混ぜると、どちらの意図で
//   その行が在るのかが読めなくなる）。
// 考え方:
//   ・**自分が踏まない所**に置く（自分の次の一歩に置くのが一番まずい）。
//   ・**相手が次に踏む所**に置く（相手の駒の隣）。
//   ・**既にカードが在るマスは良い置き先**——そこは誰でも着地できるマス（移動はカードの
//     あるマスにしか行けない）＝踏まれやすい。足場としては逆に「新しい足場にならない」ので
//     減点だった所で、ここだけ向きが反対になる。
//   ・**自分のゲートには置かない**。強制移動（接触・ゲート侵攻③）で自分が戻る所なので、
//     自分で踏む危険がいちばん高い。
function 罠の置き先(candidates, seat, state, rand) {
  const myCell = pieceCellOf(state, seat);
  const myGate = ownGateCell(seat);
  const 相手の駒 = 相手の駒たち(state, seat);
  const score = (c) => {
    if (c.row == null || c.col == null) return 0;
    let v = 0;
    if (myGate && c.row === myGate.row && c.col === myGate.col) v -= 5;
    if (myCell) {
      const d = manhattan(myCell, c);
      if (d === 1) v -= 4; // 自分の次の一歩＝自分で踏む
      else if (d === 2) v -= 1;
      else v += 1;
    }
    for (const p of 相手の駒) {
      const d = manhattan(p, c);
      if (d === 1) v += 3; // 相手の次の一歩
      else if (d === 2) v += 1;
    }
    if (cellHasCard(state, c.row, c.col)) v += 2; // 既に「着地できるマス」＝踏まれやすい
    return v;
  };
  let best = -Infinity;
  const scored = candidates.map((c) => {
    const v = score(c);
    if (v > best) best = v;
    return { c, v };
  });
  return rand(scored.filter((x) => x.v >= best).map((x) => x.c));
}

// #311（ユーザー要望「ゲート侵攻ができそうなら合同建設などでは自分のゲートに置くのがいい。後で
// 回収できるカードなので。しかし相手が自分のゲートの近くにいるならやらない方がいい」）。
// 「何もない1マスに1枚置く」（合同建設）の置き先。ゲート侵攻の3段階目で自分のゲートのカードは
// 手札に回収されるので、侵攻が見込める時に自ゲートへ置くと、そのカードは実質そのまま手札に戻る。
// ただし自ゲートのカードは相手の着地の足場でもある（移動はカードのあるマスにしか行けない）ので、
// 相手の駒が近い時は今までどおり置かない。
// 🔴🔴【#980・2026-12-06】ユーザー報告「CPUが次に進むマスがないのに合同建設で関係のない
//   ところに置いていた」。**そのとおりだった。** 移動は**カードが在って駒が居ないマス**に
//   しか行けないので、まわりにカードが1枚も無ければ CPU は**次の手番で1マスも動けない**。
//   それでも下の既定は「相手ゲートにいちばん近い空きマス」を選ぶので、**盤の反対側**に
//   置いて自分は立ち往生したままだった（#903 で足した枝は「隣の相手ゲート」限定なので、
//   ゲートが隣に無い場面は素通りしていた）。
// ⚠ moveCandidates は**呼ぶ側が本物の候補**（getMoveCandidates の結果）を渡す。
//   「動けるか」の数え方を cpu-brain に写すと本物とズレる（続き1006 の教訓）。
//   渡されなければ今までどおりの判断（null＝分からない、で素通り）。
export function chooseEmptyCellToPlace(emptyCells, seat, { moveCandidates = null } = {}) {
  if (!emptyCells || emptyCells.length === 0) return null;
  const state = getState();
  const rand = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const myGate = ownGateCell(seat);
  const isMyGate = (c) => myGate && c.row === myGate.row && c.col === myGate.col;
  const myGateCandidate = emptyCells.find(isMyGate);
  const 既に乗っている = isOnActiveOpponentGate(state, seat);
  const invasionLikely = 既に乗っている || canReachOpponentGateInOneStep(state, seat);
  if (myGateCandidate && invasionLikely && !opponentThreateningOwnGate(state, seat, 3)) return myGateCandidate;
  // 🔴🔴【#903・続き921・ユーザー判断】**足場が無いなら、自分で作る。**
  //   報告「CPU3が、ゲートまで後1マスの場面の合同建設でゲートにカードを置かなかった」。
  //   隣の相手ゲートが**空き候補に入っている**＝そこにカードが無い＝**いま乗れない**。
  //   そこへ置けば、次の自分の手番で乗って**ゲート侵攻**（手札半分を奪う＋エターナル1枚＋
  //   自ゲートのカード回収）に届く。盤面のどの前進より大きい1手なので、いちばん先に見る。
  //   ⚠ **もう乗っている時はやらない**——その時は侵攻がこのターンの終わりに起きるので、
  //     自ゲートに置いて③の回収でカードを取り戻す方が得（#311 の判断はそのまま）。
  //   ⚠ 相手に足場を1つ渡すことにはなるが、侵攻の見返りの方がはるかに大きい。
  //   ⚠ 距離2（一気に2マス）は見ていない——あれは専用のカードが要るので、
  //     「あと1マス」の確実な形だけに絞った。
  if (!既に乗っている) {
    const myCell = pieceCellOf(state, seat);
    const 相手ゲート = activeOpponentGateCells(state, seat);
    const 隣の相手ゲート = myCell
      ? emptyCells.filter(
          (c) => 相手ゲート.some((g) => g.row === c.row && g.col === c.col) && manhattan(myCell, c) === 1
        )
      : [];
    if (隣の相手ゲート.length > 0) return rand(隣の相手ゲート);
  }
  // 🔴🔴【#980】**動ける先が1つも無い時は、自分の隣に足場を作る。**
  //   ⚠ 動ける先が在る時は今までどおり（足場より侵攻ルートの方が大きい）。
  //   ⚠ 隣が複数なら**相手ゲートにいちばん近い隣**を選ぶ（足場が前進にもなる）。
  //   ⚠ 自ゲートは避ける（相手の足場になる＝#311 の考え方）。ただし隣が自ゲートしか
  //     無ければ**立ち往生よりはまし**なのでそこに置く。
  if (Array.isArray(moveCandidates) && moveCandidates.length === 0) {
    const 立ち往生の駒 = pieceCellOf(state, seat);
    // ⚠ 他人の駒が居るマスは、カードを置いても**着地できない**（足場にならない）。
    //   合同建設の候補には元から入らないが、元祖0th「富裕層の気まぐれ」の候補には入る。
    const 隣 = 立ち往生の駒
      ? emptyCells.filter((c) => manhattan(立ち往生の駒, c) === 1 && !他の駒が居る(state, c.row, c.col, seat))
      : [];
    const 隣の安全 = 隣.filter((c) => !isMyGate(c));
    const 足場の候補 = 隣の安全.length > 0 ? 隣の安全 : 隣;
    if (足場の候補.length > 0) {
      const 相手ゲートたち = activeOpponentGateCells(state, seat);
      if (相手ゲートたち.length === 0) return rand(足場の候補);
      let いちばん近い = Infinity;
      const 点をつけた = 足場の候補.map((c) => {
        const d = minDistTo(c, 相手ゲートたち);
        if (d < いちばん近い) いちばん近い = d;
        return { c, d };
      });
      return rand(点をつけた.filter((x) => x.d <= いちばん近い).map((x) => x.c));
    }
  }
  // 従来どおり: 自ゲートは避けて、相手ゲートに最も近い空きマス（侵攻ルートの足場を作る）。
  const safe = emptyCells.filter((c) => !isMyGate(c));
  const pool = safe.length > 0 ? safe : emptyCells; // 万一自ゲートしか無ければやむを得ずそこ
  const gates = activeOpponentGateCells(state, seat);
  if (gates.length === 0) return rand(pool);
  let best = Infinity;
  const scored = pool.map((c) => {
    const d = minDistTo(c, gates);
    if (d < best) best = d;
    return { c, d };
  });
  return rand(scored.filter((x) => x.d <= best).map((x) => x.c));
}

// --- 手札効果の能動使用（ユーザー要望2026-08-08「CPUに手札効果を使わせる」）-----------------
// まずは「明確に得で安全な効果」だけを能動的に使う保守的な第一歩。リスクのある効果
// （ザ・ギャンブル＝手札全捨ての危険、対象が読みにくい効果 等）は使わない（テーブルに載せない）。
// 値が正のカードの中で最も高いものを使う。無ければ null（使わずスキップ）。
// --- CPUの手札効果の価値評価（ユーザー要望2026-08-09「Bをやって最終的に全カード」） ----------
// chooseHandEffectCard が使う「そのカードの手札効果を今使うと得か」の評価。0以下は使わない。
// canUseHandEffect（追色コスト・使用回数・自動処理ON）は呼び出し元(main.js)で既にフィルタ済み
// なので、ここでは「コストは払える前提で、実際に意味のある効果か（対象がいる/不発でない/損しない）」
// を状況で評価する。カードごとにswitchで足していく＝段階的に全カードへ広げられる構造にした。
// 未対応カードは default:0（＝使わない）。載っていない＝バグではなく「まだ賢く撃てない」状態。

// 盤面のカードのあるマスが、駒から withinCells 以内（マンハッタン距離）に1つでもあるか。
// withinCells=Infinity で盤面全体（＝カードが1枚でも場にあるか）。回収系（収穫と種まき・
// ハーベスト・ゲンテクニーク）が空撃ちで追色を無駄にしないためのガード。駒位置は既存のpieceCellOf。
function boardHasPickableCardWithin(state, seat, withinCells) {
  const cardCells = state.tokens.filter((t) => t.kind === "card" && t.location.zone === "cell");
  if (cardCells.length === 0) return false;
  if (!Number.isFinite(withinCells)) return true;
  const loc = pieceCellOf(state, seat);
  if (!loc) return false;
  return cardCells.some((t) => Math.abs(t.location.row - loc.row) + Math.abs(t.location.col - loc.col) <= withinCells);
}
// 手札が min 枚以上の相手が1人でもいるか（セレスティア等の妨害が実際に効くか）。手札枚数は
// 公開情報なので難易度に依らず判定してよい。
function anyOpponentHandAtLeast(state, seat, min) {
  const opps = (state.activePlayers || []).filter((p) => p !== seat);
  return opps.some(
    (p) => 手札の札(state, p).length >= min
  );
}
function manhattan(a, b) {
  return Math.abs(a.row - b.row) + Math.abs(a.col - b.col);
}
// 盤面に駒がいる相手が1人でもいるか（プレゼント等「相手の隣に置く」系が空撃ちしないためのガード）。
function anyOpponentPieceOnBoard(state, seat) {
  return (state.activePlayers || []).some((p) => p !== seat && !!pieceCellOf(state, p));
}
// 相手ゲートまでの最短距離（activeOpponentGateCellsは既存のものを再利用。{row,col}の配列を返す）。
function distToNearestOppGate(cell, state, seat) {
  const gates = activeOpponentGateCells(state, seat);
  if (!cell || gates.length === 0) return Infinity;
  return Math.min(...gates.map((g) => manhattan(cell, g)));
}
// 相手の駒のマスのうち、CPUの駒から range 以内（マンハッタン）のもの（マスチェンジの対象候補）。
function opponentPieceCellsWithin(state, seat, range) {
  const loc = pieceCellOf(state, seat);
  if (!loc) return [];
  const opps = (state.activePlayers || []).filter((p) => p !== seat);
  return state.tokens
    .filter((t) => t.kind === "piece" && t.location.zone === "cell" && opps.includes(t.player) && manhattan(t.location, loc) <= range)
    .map((t) => t.location);
}
// --- E: 進行・ロック系＋パーティのゲート侵攻コンボ用ヘルパー（ユーザー要望2026-08-09）---
function ownGateCell(seat) {
  const g = GATE_POSITIONS[SEAT_TO_SIDE[seat]];
  return g ? { row: g.row, col: g.col } : null;
}
function cellHasCard(state, row, col) {
  return state.tokens.some((t) => t.kind === "card" && t.location.zone === "cell" && t.location.row === row && t.location.col === col);
}
function cellHasPiece(state, row, col) {
  return state.tokens.some((t) => t.kind === "piece" && t.location.zone === "cell" && t.location.row === row && t.location.col === col);
}
// 相手の駒が自分のゲートから within 以内にいる（＝ゲート侵攻が迫っている）か。コノハナサクヤで
// 引き剥がす判断に使う（ユーザー案: 相手の自ゲート侵攻間近に引き剥がす）。
function opponentThreateningOwnGate(state, seat, within) {
  const gate = ownGateCell(seat);
  if (!gate) return false;
  const opps = (state.activePlayers || []).filter((p) => p !== seat);
  return state.tokens.some(
    (t) => t.kind === "piece" && t.location.zone === "cell" && opps.includes(t.player) && manhattan(t.location, gate) <= within
  );
}
// CPUの駒の within 以内（マンハッタン）に伏せカードがあるか（サフランで進行先を偵察する判断）。
function faceDownCardWithin(state, seat, within) {
  const loc = pieceCellOf(state, seat);
  if (!loc) return false;
  return state.tokens.some(
    (t) => t.kind === "card" && t.location.zone === "cell" && !t.faceUp && manhattan(t.location, loc) <= within
  );
}
// パーティのゲート侵攻コンボ: CPUの駒が「カードも駒も無い相手ゲート」の隣にいるか。そこにパーティを
// 伏せて置けば、同ターンのムーブフェイズでそのゲートへ乗れて（移動はカードのあるマスにしか行けない）、
// パーティは踏んでも安全（選択肢式）なので確実にゲート侵攻できる。
function adjacentToCardlessOpponentGate(state, seat) {
  const loc = pieceCellOf(state, seat);
  if (!loc) return false;
  return activeOpponentGateCells(state, seat).some(
    (g) => manhattan(loc, g) === 1 && !cellHasCard(state, g.row, g.col) && !cellHasPiece(state, g.row, g.col)
  );
}
// そのプレイヤーが実際にロックしている“色”の数（無色カードは除外＝勝利判定と同じ数え方）。7で勝利。
// 🔴【続き1083】正は locked-colors.js の getLockedCount。それまでは無色こそ外していたが、
//   **placed（ノワール）と呪いの枠の1枚目を数えていた** ⇒ 「6色＝リーチ」を読み違えていた。
function distinctLockedColorCount(state, seat) {
  return getLockedCount(seat);
}
// 🔴🔴【続き874】**ルール上の「手札」には公開ドローエリアも含まれる。**
//   card-effect-engine.js の `getHandTokens` と同じ定義（docs/cards.md の補足:
//   「公開ドローで駐機しているカードも**あなたの手札**であることに変わりはない」）。
//   🔴 cpu-brain は長らく **`zone === "hand"` だけ**で数えていたので、**公開ドロー中の札を
//     数え落としていた**（#839 の調べで見つけた・**9か所**）。手札の枚数は
//     「撃つか」「誰を狙うか」の判断に直に効くので、ここで1つにそろえる。
//   ⚠ **写しを増やさない**——engine の `getHandTokens` は export されていないので、
//     同じ条件を**この2つの関数だけ**が持つ。新しく数える所を足す時もここを呼ぶこと。
function 手札か(t, p) {
  return t.kind === "card" && t.location.player === p
    && (t.location.zone === "hand" || t.location.zone === "publicDraw");
}
function 手札の札(state, p) {
  return (state.tokens || []).filter((t) => 手札か(t, p));
}
function cpuHandHas(state, seat, cardId) {
  return 手札の札(state, seat).some((t) => t.cardId === cardId);
}
// 相手が「7色目リーチ(6色ロック)で、かつ欠けている色のカード（または虹）を手札に実際に持っている
// ＝次ターン勝てる」ことが“分かる”か。相手の手札は非公開なので、のぞき見できる最強(isCpuPeekAllowed)の
// 時だけ確定判定する（ユーザー指定2026-08-10「相手が最後のロックカードを持っていると分かる時のみ」）。
function opponentCanWinNextTurn(state, seat) {
  if (!isCpuPeekAllowed()) return false; // 相手の手札を見られない＝持っているか分からない
  for (const p of (state.activePlayers || []).filter((x) => x !== seat)) {
    if (distinctLockedColorCount(state, p) < COLORS.length - 1) continue; // 6色未満はリーチでない
    // 🔴【続き1083】欠けている色も葉から取る（写しを持たない）。
    const missing = [...getNeededColors(p)];
    const hand = 手札の札(state, p);
    if (hand.some((t) => t.cardId === "rainbow-shard" || missing.includes(getCardDefinition(t.cardId)?.color))) return true;
  }
  return false;
}
// ディメンション判定: 1マスでは届かない「マンハッタン距離ちょうど2」のマスに、相手ゲート、または
// 表向きでまだ要る色のカードがある（＝2マス移動がちょうど得になる）か。カードがあり駒がいないマスのみ。
function beneficialTwoMoveExists(state, seat) {
  const loc = pieceCellOf(state, seat);
  if (!loc) return false;
  const gates = activeOpponentGateCells(state, seat);
  const needed = neededColors(state, seat);
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      if (Math.abs(dr) + Math.abs(dc) !== 2) continue;
      const row = loc.row + dr;
      const col = loc.col + dc;
      if (row < 0 || row > 6 || col < 0 || col > 6) continue;
      if (!cellHasCard(state, row, col) || cellHasPiece(state, row, col)) continue;
      if (gates.some((g) => g.row === row && g.col === col)) return true; // 相手ゲートに2マスで乗れる＝侵攻
      const top = topFaceUpCardAt(state, row, col);
      if (top?.color && needed.has(top.color)) return true; // 表向きの要る色に2マスで届く
    }
  }
  return false;
}


// --- 【続き922】残り85枚を撃てるようにするための物差し -----------------------------------
// 🔴 どれも「盤面か手札から**数えられる**こと」だけを見る。読めないものは条件にしない
//   （間違った値を入れると CPU が下手になる＝この関数の冒頭の方針）。
function 捨て場の枚数(state) {
  return state.piles?.discard?.length ?? 0;
}
function 相手の最大手札(state, seat) {
  const 相手 = (state.activePlayers || []).filter((x) => x !== seat);
  return Math.max(0, ...相手.map((p) => 手札の札(state, p).length));
}
// 「１番多くロックしているプレイヤー」を対象にする札（カラフルホール・盗賊の技・にじいろの呪い
// 等）は、**自分が単独で最多だと自分に当たる**。その自滅を外すための判定。
function 自分が単独最多ロックか(state, seat) {
  const 数 = lockCountBySeat(state);
  const 自分 = 数[seat] ?? 0;
  const 相手 = (state.activePlayers || []).filter((x) => x !== seat).map((p) => 数[p] ?? 0);
  return 自分 > Math.max(0, ...相手);
}
function 相手の最大ロック色数(state, seat) {
  const 相手 = (state.activePlayers || []).filter((x) => x !== seat);
  return Math.max(0, ...相手.map((p) => distinctLockedColorCount(state, p)));
}
// そのマスに min 枚以上のカードが積まれているマスがあるか（「任意の1マスのカードをすべて」系が
// おいしくなる形）。faceDown を true にすると裏向きだけ数える（ピュアバーガー）。
function 積まれたマスがある(state, min, faceDown) {
  const 数 = {};
  for (const t of state.tokens) {
    if (t.kind !== "card" || t.location.zone !== "cell") continue;
    if (faceDown && t.faceUp) continue;
    const k = t.location.row + "," + t.location.col;
    数[k] = (数[k] ?? 0) + 1;
  }
  return Object.values(数).some((n) => n >= min);
}
function 盤面の裏向きがある(state) {
  return state.tokens.some((t) => t.kind === "card" && t.location.zone === "cell" && !t.faceUp);
}
// 🔴【#995・続き1033】**各マスの一番上が表向きのものだけ**数える（１番上の原則）。
//   埋まっている表向きまで数えていたため、白の意思の覚醒を1枚使った直後でも
//   「まだ表向きが3枚以上ある」と見えて、**2枚目を無駄打ちしていた**
//   （報告「2枚白カードが発動してました。」の、CPU 側の原因）。
function 盤面の表向きの枚数(state) {
  const 上 = new Map();
  for (const t of state.tokens) {
    if (t.kind !== "card" || t.location?.zone !== "cell") continue;
    上.set(t.location.row + "," + t.location.col, t); // 配列の後ろほど上（#18）
  }
  let n = 0;
  for (const t of 上.values()) if (t.faceUp) n++;
  return n;
}
// 「任意の1マスのカードをすべて捨てる」（神鳴・ワイナウエア）で壊す価値があるか。
// ①2枚以上積まれたマス ②相手がまだ要る色の**表向き**カード（拾われると相手を利する）。
function 破壊したいマスがある(state, seat) {
  if (積まれたマスがある(state, 2, false)) return true;
  const 相手の要る色 = new Set();
  for (const p of (state.activePlayers || []).filter((x) => x !== seat))
    for (const c of neededColors(state, p)) 相手の要る色.add(c);
  return state.tokens.some(
    (t) => t.kind === "card" && t.location.zone === "cell" && t.faceUp && 相手の要る色.has(getCardDefinition(t.cardId)?.color)
  );
}
// CPU の駒の隣（マンハッタン距離1）に相手の駒が居るか（紅蓮の拳＝接触できる形）。
function 周囲に相手の駒がいる(state, seat) {
  return opponentPieceCellsWithin(state, seat, 1).length > 0;
}
// 通常の移動でどこかへ行けるか（禁断の果実＝動けない時の脱出手段としてだけ使う）。
function 通常の移動先がある(state, seat) {
  const loc = pieceCellOf(state, seat);
  if (!loc) return false;
  try {
    return (getMoveCandidates({ zone: "cell", row: loc.row, col: loc.col }, 1, false) || []).length > 0;
  } catch (e) {
    return true; // 分からない時は「動ける」側（＝脱出手段を撃たない）に倒す
  }
}
// ジョイナール「何もないあなたの隣のマスに強制移動することを、任意の回数繰り返す」。
// 🔴 **カードの無いマスへ行ける唯一の移動**なので、空のゲートにそのまま乗れることがある
//   （＝ターン終了時にゲート侵攻）。カードも駒も無いマスだけを辿って届くかを幅優先で見る。
function 空きマスだけで届く(state, seat) {
  const start = pieceCellOf(state, seat);
  const gates = activeOpponentGateCells(state, seat);
  if (!start || gates.length === 0) return { ゲート: false, 前進: 0 };
  const 空き = (r, c) =>
    r >= 0 && r <= 6 && c >= 0 && c <= 6 && !cellHasCard(state, r, c) && !cellHasPiece(state, r, c);
  const 見た = new Set([start.row + "," + start.col]);
  let 波 = [start];
  let ゲート = false;
  let 最短 = minDistTo(start, gates);
  while (波.length > 0) {
    const 次 = [];
    for (const cell of 波) {
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const r = cell.row + dr;
        const c = cell.col + dc;
        const k = r + "," + c;
        if (見た.has(k) || !空き(r, c)) continue;
        見た.add(k);
        次.push({ row: r, col: c });
        if (gates.some((g) => g.row === r && g.col === c)) ゲート = true;
        const d = minDistTo({ row: r, col: c }, gates);
        if (d < 最短) 最短 = d;
      }
    }
    波 = 次;
  }
  return { ゲート, 前進: Math.max(0, minDistTo(start, gates) - 最短) };
}
// 【財力】の札を使うために、いま手札を**減らしたい**か（コノハナサクヤ1st＝相手に渡す札の唯一の使い道）。
// 手札の中に「財力がこれ以下／ちょうどこれ」で使える札があり、いまの手札がそれより多い時だけ。
function 財力を下げたいか(state, seat, handCount) {
  for (const t of 手札の札(state, seat)) {
    for (const w of 財力条件たち(t.cardId)) {
      if (Number.isFinite(w.max) && handCount > w.max) return true;
      if (Number.isFinite(w.eq) && handCount > w.eq) return true;
    }
  }
  return false;
}
// 【財力】を**+1 だけ**上げたいか（ドムス・ネロ1st＝全員の財力を1多く数える札）。
function 財力をあと1上げたいか(state, seat, handCount) {
  for (const t of 手札の札(state, seat)) {
    for (const w of 財力条件たち(t.cardId)) {
      if (Number.isFinite(w.min) && w.min === handCount + 1) return true;
      if (Number.isFinite(w.eq) && w.eq === handCount + 1) return true;
    }
  }
  return false;
}
// その札の手札効果（と選択肢）が持つ【財力】の条件。**データから読む**（条件を書き写すとズレる）。
function 財力条件たち(cardId) {
  const e = CARD_EFFECTS[cardId];
  if (!e) return [];
  return [e.handEffect?.wealth, ...(e.handEffectOptions || []).map((o) => o?.wealth)].filter(
    (w) => w && !w.variable
  );
}
// 色寄せの笛: ①同色の表向きカードを手札に得る ②任意の1マスをオープン。
// ①が使えて、しかも**その色がまだ要る色**なら 2（ロックが1色進む）。それ以外は 1。
function 笛の値(state, seat, cardId) {
  const 色 = getCardDefinition(cardId)?.color;
  if (!色) return 1;
  if (取れるのが笛だけ(state, cardId)) return 1; // 取れる札が笛しか無い＝オープンだけになる
  return neededColors(state, seat).has(色) ? 2 : 1;
}
// これ自身を盤面に置く札（手札からは減るが、札は盤面に残って誰かが踏む）。
// 🔴 **罠（踏むと損な札）なら武器として 2、足場・道具なら 1**（他に良い手が無い時だけ撃つ）。
//   罠かどうかは arrivalValueOf に聞く——置き先を決める 罠の置き先() と**同じ物差し**にする
//   （2か所で違う判断をすると「罠を自分の隣に置く」のような食い違いが出る）。
function 置く札の値(cardId) {
  return arrivalValueOf(cardId) < 0 ? 2 : 1;
}
// 自分のゲートに置く札（ゲートチャージ）。#311 と同じ判断——侵攻が見込める時なら、自ゲートに
// 置いた札はゲート侵攻③でそのまま手札へ戻る。ふだんは**相手の着地の足場**になるので置かない。
function 自ゲートに置いてよいか(state, seat) {
  return (
    (isOnActiveOpponentGate(state, seat) || canReachOpponentGateInOneStep(state, seat)) &&
    !opponentThreateningOwnGate(state, seat, 3)
  );
}
// 【状況】カードを場の中央に置く札。**既に中央に在るなら不発**（#537・ARRIVAL_VALUE の注）。
function 状況を出せるか(cardId) {
  return !isCardAtBoardCenter(cardId);
}

// 1枚の手札効果カードの価値（大きいほど優先。0以下は使わない）。
// 実測の台から値踏みだけを呼ぶ口（遊びには使わない）。
// ⓘ 使っていない: 実測（scratchpad の probe）から**本物の値踏み**を動かすための覗き穴なので、
//   アプリ側に呼ぶ所が無いのが正しい。export しているのは probe が import するため。
export function debugScoreHandEffect(card, seat, state, handCount) {
  return handEffectValueFor(card, seat, state, handCount);
}
function handEffectValueFor(card, seat, state, handCount) {
  switch (card.cardId) {
    // --- 既存（維持。回収系は空撃ち防止のガードを追加）---
    case "orange-harvest-sow": // 収穫と種まき: 盤面の1枚を回収して1枚置く（手札の質UP）
      return boardHasPickableCardWithin(state, seat, Infinity) ? 2 : 0;
    case "green-growing-trees": // 増殖する樹々: 山札から3枚を裏向き配置（軽い盤面展開）
      return 1;
    case "blue-slum-official": // スラム上がり: 自分を捨ててから「手札1枚以下なら2枚ドロー」。使用前2枚以下の時だけ得
      return handCount <= 2 ? 2 : 0;
    // --- B: 明快で得なカード（ユーザー要望2026-08-09）---
    case "eternal-yellow": // ドムス・ネロ: 2枚ドロー（相手全員は1枚）。1v1でも純増。1/turn・コストはcanUseHandEffect担保
      return 3;
    case "first-red": { // フェニックス: 捨て場の上から2番目を回収
      // 🔴【#1024・2026-12-14】**同じ札を捨てて同じ札を拾うだけなら、使わない。**
      //   報告「CPUがフェニックスの効果で追色でカウンターロックを捨てて、捨て場の
      //   カウンターロックを手に入れました。これは無駄な行為です。」
      //   取れるのは**いまの捨て場の1番上**（追色で1枚捨てると、それが2番目に下がるため。
      //   カード自身の補足にも「実質捨て場の上から２番目のカードは、効果使用前の捨て場の
      //   １番上のカードとなる」と書いてある）。だから追色で捨てられる赤の手札が**どれも
      //   取れる札と同じ種類**なら、捨てて同じものを拾うだけ＝手札の中身は1ミリも変わらない。
      //   ⚠ 1枚でも違う赤が在れば今までどおり使う（その場合 discardability が強い札＝
      //     カウンターロック等を残すので、取れる札と違う方が捨てられる）。
      //   ⚠ 候補の数え方は engine の findSameColorDiscardCandidates に合わせる
      //     （publicDraw も手札＝続き55／色の判定は cardMatchesColor＝続き1080）。
      const 捨て場 = state.piles?.discard ?? [];
      if (捨て場.length < 2) return 0; // 空撃ち防止（engine 側も2枚未満なら不発）
      const 取れる札 = 捨て場[捨て場.length - 1];
      const 捨てられる赤 = (state.tokens || []).filter(
        (t) =>
          t.kind === "card" &&
          t.location?.player === seat &&
          (t.location.zone === "hand" || t.location.zone === "publicDraw") &&
          cardMatchesColor(t.cardId, "red")
      );
      if (捨てられる赤.length > 0 && 捨てられる赤.every((t) => t.cardId === 取れる札)) return 0;
      return 2;
    }
    case "first-orange": // ハーベスト: 2マス以内の1枚を回収
      return boardHasPickableCardWithin(state, seat, 2) ? 2 : 0;
    case "eternal-purple": // ゲンテクニーク: 任意の1マスを回収して山札から置き直す
      return boardHasPickableCardWithin(state, seat, Infinity) ? 2 : 0;
    case "first-blue": // セレスティア: 手札2枚以上の相手全員から1枚ずつ捨てさせる（妨害）。対象がいる時だけ
      return anyOpponentHandAtLeast(state, seat, 2) ? 2 : 0;
    case "eternal-green": // マンズウッド: 1枚ドロー（微益・手札循環）
      return 1;
    case "eternal-blue": // プリドゥエン: 山札から2枚を裏向き配置（軽い盤面展開）
      return 1;
    // --- C: 妨害・攻撃系（ユーザー要望2026-08-09、状況ガード付き。実行は共にマス選択で自動解決可）---
    case "orange-mass-change": { // マスチェンジ: 3マス以内の相手と入替。CPUが相手ゲートに近づき、かつ入替後に
      // 相手（CPUの元マスへ移る）がCPUより侵攻に近くならない時だけ使う（ユーザー要望2026-08-09:
      // 入替で相手の方がゲートに近づいてしまうなら、相手を利するのでやらない）。
      const myCell = pieceCellOf(state, seat);
      if (!myCell) return 0;
      const myOldDist = distToNearestOppGate(myCell, state, seat);
      for (const p of (state.activePlayers || []).filter((x) => x !== seat)) {
        const oppCell = pieceCellOf(state, p);
        if (!oppCell || manhattan(oppCell, myCell) > 3) continue;
        const cpuNewDist = distToNearestOppGate(oppCell, state, seat); // CPUはoppCellへ移る
        if (!(cpuNewDist < myOldDist)) continue; // 前進しないなら不要
        const oppNewInvadeDist = distToNearestOppGate(myCell, state, p); // 相手はmyCellへ→相手が侵攻できるゲートまでの距離
        if (oppNewInvadeDist < cpuNewDist) continue; // 相手の方がゲートに近くなる＝相手を利する→やらない
        return 2;
      }
      return 0;
    }
    case "eternal-red": { // ワイナウエア: 任意の1マスのカードを全捨て。(1)2枚以上積まれたマス（clutter）か、
      // (2)相手がまだ必要な色の“表向き”盤面カード（拾われると相手を利する）を潰せる時だけ、低優先。
      // 注意: eternal-redは盤面マスのカードのみ対象で、ロックエリアのロック済みカードは壊せない
      //（ユーザー案「相手のロックした色を破壊」はこのカードでは不可）。
      const cardCells = state.tokens.filter((t) => t.kind === "card" && t.location.zone === "cell");
      const stacks = {};
      for (const t of cardCells) {
        const k = t.location.row + "," + t.location.col;
        stacks[k] = (stacks[k] ?? 0) + 1;
      }
      if (Object.values(stacks).some((n) => n >= 2)) return 1;
      const oppNeeds = new Set();
      for (const p of (state.activePlayers || []).filter((x) => x !== seat)) for (const c of neededColors(state, p)) oppNeeds.add(c);
      return cardCells.some((t) => t.faceUp && oppNeeds.has(getCardDefinition(t.cardId)?.color)) ? 1 : 0;
    }
    // --- D: 配置・トラップ系（ユーザー要望2026-08-09。カード枚数が減らない=実質お得なものを先行）---
    case "pink-present": // プレゼント: 相手の隣に伏せて置き1枚ドロー（keepsCardOnUseで手札枚数±0＋ドローの上振れ）。相手が盤上にいる時だけ
      return anyOpponentPieceOnBoard(state, seat) ? 1 : 0;
    // --- E: 進行・ロック系＋パーティのゲート侵攻コンボ（ユーザー要望2026-08-09）---
    case "pink-party": // パーティ: ゲート侵攻コンボ。カードも駒も無い相手ゲートの隣にいる時だけ、そのゲートに
      // パーティを伏せて置く→同ターンに乗って侵攻（踏んでも安全）。それ以外はカード損なので使わない。最優先級。
      return adjacentToCardlessOpponentGate(state, seat) ? 4 : 0;
    case "purple-trial-ritual": // 試練の儀式: 山札から隣に置いて移動、宣言色が続けば連鎖＝無償の機動力＋盤面前進（宣言はchooseDeclaredColorsが担当）
      return 2;
    case "eternal-pink": // コノハナサクヤ: 相手を自分の隣へ引き寄せる。相手が自ゲート侵攻間近（2マス以内）な時に引き剥がすのが有効。追色はcanUseHandEffect担保
      return opponentThreateningOwnGate(state, seat, 2) ? 2 : 0;
    case "first-yellow": // サフラン: 2マス以内を最大4枚オープン。最強はのぞき見済で無意味なので非対象。進行先に伏せカードがある時だけ（同ターンの移動判断に活きる）
      return !isCpuPeekAllowed() && faceDownCardWithin(state, seat, 2) ? 1 : 0;
    case "first-pink": // セレナーデ: 【追色1】手札を1枚ロック（最後のロック以外）。ロックフェイズとは別にもう1色進む＝
      // 勝利へ明確に前進。使用可否（ロックできる手札あり＋追色コスト＋1ターン1回）はcanUseHandEffectが担保。
      // 🔴【#1048】ただし**コストに欠片を食う**なら撃たない（上の説明）。欠片2枚の
      //   「2枚ロック＋2枚ドロー」の方が、同じ1色ぶんの前進に2枚のドローが付く。
      if (追色を欠片でしか払えないか(state, seat, card.cardId)) return 0;
      return 3;
    // --- F: ハイリスク系（ユーザー要望2026-08-10。厳しめ条件で、危険が低い時だけ使う）---
    case "yellow-gamble": { // ザ・ギャンブル: 宣言色が公開ドローに出ると手札全捨て。CPUは残枚数が最少の2色を宣言する
      // ので、その2色が枯れかけ（推定残り合計≤2）＝当たる危険が低い時だけ使う（実質ほぼ安全なドロー）。
      // 手札2枚以上（DISCARD_ONE）はcanUseHandEffectが担保。
      const rem = remainingByColorFair(state, seat);
      const twoLowestSum = Object.values(rem).sort((a, b) => a - b).slice(0, 2).reduce((s, n) => s + n, 0);
      return twoLowestSum <= 2 ? 2 : 0;
    }
    case "eternal-orange": { // マルメゴ: 4枚ドロー、橙が出たら手札全捨て＋移動不可。橙が枯れかけ（推定残り≤1）かつ
      // 手札が少ない（≤2＝外れても失う分が小さく、むしろ補充したい）時だけ使う。追色（橙）はcanUseHandEffect担保。
      const rem = remainingByColorFair(state, seat);
      return (rem.orange ?? 99) <= 1 && handCount <= 2 ? 3 : 0;
    }
    case "black-faded-cat": { // 色落ちキャット(手札): 手札を全捨てして1枚ドロー。捨てて損する札（まだ要る色・貴重札）が
      // 他に1枚も無い＝手札が全部“不要札”の時だけ、入れ替えのために使う。
      const others = 手札の札(state, seat).filter((t) => t.id !== card.id);
      if (others.length === 0) return 0; // 捨てる他札が無い＝ただの自己捨て+1ドローで無意味
      const needed = neededColors(state, seat);
      const allJunk = others.every((t) => {
        if (isPreciousCard(t.cardId)) return false; // 貴重札は残す
        const col = getCardDefinition(t.cardId)?.color;
        if (!col || !COLORS.includes(col)) return false; // 白黒虹等は安全側で「捨ててよくない」
        return !needed.has(col); // 既にロック済みの色＝不要
      });
      return allJunk ? 1 : 0;
    }
    // --- 追加（ユーザー案2026-08-10。条件が明確に判定できるものだけ）---
    case "white-radiance": // なないろの巨光: 全員3枚ドロー＋フェイズ終了。通常は相手も利するので使わないが、相手が
      // 次ターン確実に勝てる（6色リーチ＋欠け色を手札に所持）と“分かって”いて、かつ自分がゴメンナサイ
      // 非所持の“詰み”の時だけ、ゴメンナサイを引き当てて阻止するための決死のドローに使う（ユーザー指定で
      // 「相手が最後のロックカードを持っていると分かる時のみ」＝相手手札が見える最強のみ発動）。
      return opponentCanWinNextTurn(state, seat) && !cpuHandHas(state, seat, "purple-sorry") ? 3 : 0;
    case "rainbow-shard": { // なないろの欠片: 貴重札なので通常は温存(0)。2枚揃った時だけ「2枚ロック＋2枚ドロー」で使う
      // （lock-pairはOPTION_RANKで優先。単体温存は追色コスト/セレナーデのロック対象として手動で活かす想定）。
      const shardCount = 手札の札(state, seat).filter((t) => t.cardId === "rainbow-shard").length;
      return shardCount >= 2 ? 2 : 0;
    }
    case "first-purple": // ディメンション: 【追色1】このターン2マス移動。1マスでは届かない距離2のマスが相手ゲート/表向きの
      // 要る色の時だけ使う（ちょうど届く時のみ得。ユーザー案）。追色コストはcanUseHandEffect担保。
      // #310（ユーザー報告「CPUが1ターンに2回ディメンションを使用しました。一回しか効果ないのに
      // 勿体無い行為です」）: ルール上は1ターンに何度でも撃てる（usageLimitが無い）が、「2マス移動」は
      // 重ねても効果が増えないので、2回目は追色コストで手札を1枚失うだけの丸損。既に発動済みなら撃たない。
      if (isMovementBoostActiveThisTurn(seat)) return 0;
      return beneficialTwoMoveExists(state, seat) ? 2 : 0;
    case "first-green": // 奇跡の森(first): 【追色1】2枚公開ドロー（ターン終了で捨てる、1/turn）。引いた札はこのターン
      // 使える（publicDrawも手札扱いにしたのでCPUも使用可能になった。ユーザー指摘2026-08-10）。緑が既に
      // ロック済み＝追色コストが実質タダの時だけ、「引いて今ターン使えるものがあれば使う」ために撃つ。
      // 緑がまだ要る色なら温存。使用可否（別の緑あり＋1/turn）はcanUseHandEffectが担保。
      return !neededColors(state, seat).has("green") ? 1 : 0;
    // --- 【続き921】撃てていなかった札（ユーザー要望「最強CPUをもっと強くしたい」）-----
    // 🔴 数えたら、**手札効果を持つ 125 枚のうち CPU が能動的に撃てるのは 37 枚**だけで、
    //   残り 88 枚は `default: 0` ＝ **一生使わない**（#839・#860 の「使ってこない」の正体）。
    //   ⇒ **条件が機械で判定できるものから**足していく。判定が怪しいものは足さない
    //     （この関数の冒頭の方針どおり。間違った値を入れると CPU が下手になる）。
    //   ⓘ 残りの数は `scratchpad/_cpu数える.mjs` が毎回出す。
    case "green-joint-construction":
      // 合同建設: 全員が「カードの置かれていないマス」に1枚置く。
      // 🔴【#903・続き921 との合わせ技】**空いている隣の相手ゲート**に自分の札を置けば、
      //   次の自分の手番でそこへ乗れる＝**ゲート侵攻**（手札半分を奪う＋エターナル1枚＋
      //   自ゲートのカード回収）。置き先を決めるのは chooseEmptyCellToPlace で、そちらは
      //   続き921 で**まさにその足場を作る**ようにした。判定は パーティと同じ関数を使う。
      // ⚠ 置くのは**山札から**（main.js の合同建設の自動代行）＝手札は減らない。
      //   失うのはこの札1枚だけ。
      // ⚠ パーティ(4)より一段低い——**相手全員も1枚ずつ置く**ので、相手にも足場を配る。
      return adjacentToCardlessOpponentGate(state, seat) ? 3 : 0;
    case "first-noir": {
      // ノワール: 「これの置かれた色のロックエリアにカードを１枚ロックする。そうしたなら、
      //   １枚ドローし、１マス移動する。」
      // 🔴 **ロック（＝1色進む）＋ドロー＋移動**を1枚で行い、しかも**この札は残る**
      //   （ロックエリアに置いたまま使う）。スロットが空けばまた使える＝繰り返し効く。
      //   勝利条件そのものを前に進めるので最優先級（パーティと同じ 4）。
      // ⚠ 使えるかどうか（スロットが空いている・その色の手札が在る＝#119）は
      //   `isHandEffectUsable` が見ていて、呼び出し元（main.js）が既に絞っている。
      //   ⇒ ここに来た時点で**必ずロックできる**ので、条件は付けない。
      return 4;
    }
    case "yellow-sleight-of-hand": {
      // スリカエ（手品師の技）: 相手1人と手札を**無作為に1枚ずつ**交換する。
      // 🔴 どちらも無作為なので、**ふだんは得も損もしない。**
      //   ⇒ 色落ちキャットと同じ考え方で、**手放す札が全部「不要札」の時だけ**撃つ
      //     （失うものが無く、相手の札を1枚引けるぶんだけ得）。
      // ⚠ 相手が手札を持っていなければ不発（engine が不発にする）ので撃たない。
      if (!anyOpponentHandAtLeast(state, seat, 1)) return 0;
      const ほか = 手札の札(state, seat).filter((t) => t.id !== card.id);
      if (ほか.length === 0) return 0; // 渡せる札がこれ自身しか無い
      const 要る = neededColors(state, seat);
      const 全部不要 = ほか.every((t) => {
        if (isPreciousCard(t.cardId)) return false; // 貴重札は手放さない
        const col = getCardDefinition(t.cardId)?.color;
        if (!col || !COLORS.includes(col)) return false; // 白黒虹は安全側で「手放さない」
        return !要る.has(col); // 既にロック済みの色＝不要
      });
      return 全部不要 ? 1 : 0;
    }
    // --- 0thリメイクの限定カード（志炎者7枚・続き782）--------------------------------
    // 🔴 ユーザー依頼「CPUも使うようにして」。
    //   ⚠ 【志炎】は窓（相手が同色の手札効果を使った直後）でしか候補に入らない。
    //     ここの値は「窓の中で撃つか」と「自分のハンドフェイズに小さい方を撃つか」の両方に効く。
    //   ⚠ 手札を1枚失う（この札自身を捨てる）ので、**見返りが在る時だけ**撃つ。
    case "cf-red-ignis":      // 任意のマスのカードをすべて捨てる
    case "cf-yellow-scintilla": // 任意のマスのカードをオープンする
    case "cf-green-ember":    // 裏向きのカードを別のマスへ
    case "cf-blue-candela":   // 相手全員が手札を捨てる
    case "cf-orange-brand":   // あなたの隣のカードを手札に加える
    case "cf-pink-flamma":    // ドロー
    case "cf-purple-favilla": // 強制移動
      // 🔴【#745・続き803】ここは `cf志炎の値(t, …)` と書いてあった。**`t` はこの関数に
      //   存在しない**（引数は card / seat / state / handCount）ので、CPU が志炎者の札を
      //   値踏みするたびに ReferenceError で落ち、**CPU が一歩も動けず対局が止まっていた**
      //   （報告の console_log に 200ms おきの `Can't find variable: t` が並んでいた）。
      //   ⚠ しかも中身は札を**一度も見ていない**ので、引数そのものが要らなかった。
      return cf志炎の値(seat, state, handCount);
    // --- 取りこぼしていた割り込み3枚（続き782 で見つけた）-----------------------------
    // 🔴 どれも `default: 0` に落ちていて**一度も選ばれていなかった**（#620/#624 と同じ形）。
    case "ex0-yellow-little-mouse":
      // リトルマウス（義賊術）: **自分より多くロックしている人**から無作為に奪う
      //   （#1049・2026-12-21 で「1番多く」から変えた）。**相手のターンにも割り込める**。
      // ⓘ 誰も自分より多くロックしていない時は、そもそも使える札に出てこない
      //   （hasStealableMostLockedTarget が窓を絞る）ので、ここで値を付けても空撃ちしない。
      // ⚠ 自分のターンに使うと「このターンを終了する」が付くので、ハンドフェイズの頭では損。
      //   ⇒ **自分のターンでない時**（＝割り込み）だけ撃つ。
      return state.turnPlayer !== seat ? 2 : 0;
    case "1st-yellow-lock-change":
      // ロックチェンジ: 自分のロック札を手札に戻す。**色を1つ失う**ので、ふだんは損。
      //   ⇒ 手札が尽きかけている時（0〜1枚）だけ、手を作るために撃つ。
      return handCount <= 1 ? 1 : 0;
    // ⚠ リーチキャンセル（ex0-yellow-reach-cancel）はここには書けない。
    //   あれは **到達効果の窓**（requiresArrivalEffectWindow）で、`isHandEffectOptionUsable` が
    //   常に false を返す作り（実行は main.js の専用の窓）。CPU の割り込みは別の道が要る。
    //   **申し送りに残す**（ここで 0 に落ちているのは正しい）。
    // --- 割り込み（相手のロック宣言に差し込む札）------------------------------------
    // 🔴【#620/#624・2026-11-14】報告「CPUが私の最後のロックの時にやり直しの鍵を使ってこなかった」
    //   「最後ロックする時、CPUが賄賂を使ってこなかった」。**どちらもここに登録が無く、
    //   default の 0 に落ちていた**＝使える場面でも一度も選ばれない。
    //   ⚠ この2枚は『相手がロックを宣言した時』にしか使えない（getAnytimeUsableHandTokensFor が
    //     窓を絞る）ので、ここで値を付けても**窓の外では走らない**。
    //   ⚠ 相手が何色ロックしているかで重みを変える（手札を1枚払うので、序盤に撃つと損）。
    // 🔴【続き798】旧0th・強欲なパレット（いつでも使える）。
    //   「色を１色宣言する。相手全員は『宣言色を1枚渡す』か『3枚捨てる』のどちらかを得る。」
    //   ⚠ **相手の手札が多いほど効く**（渡させるか、3枚も捨てさせるか）。
    //   ⚠ 自分の手札を1枚失う（このカード自身）ので、相手が手札を持っていない時は撃たない。
    case "0th-black-greedy-palette": {
      const 相手の手札 = (state.activePlayers || [])
        .filter((x) => x !== seat)
        .map((p) => 手札の札(state, p).length);
      const 最大手札 = Math.max(0, ...相手の手札);
      if (最大手札 === 0) return 0; // 誰も手札を持っていない＝何も起きない
      if (最大手札 >= 4) return 3; // たっぷり持っている相手に刺さる
      return 1;
    }
    case "ex0-purple-redo-key": // やり直しのカギ: 宣言した相手はこのターンにロックできない
    case "1st-purple-bribe": {  // 裏貴族の賄賂: ロックしようとした札を奪い、手札から1枚渡す
      const 最大 = Math.max(
        0,
        ...(state.activePlayers || []).filter((x) => x !== seat).map((p) => distinctLockedColorCount(state, p))
      );
      if (最大 >= COLORS.length - 1) return 4; // 6色＝次で勝たれる。ここで止めないと負ける
      if (最大 >= 4) return 2;                 // 終盤。1枚払ってでも止める価値がある
      return 0;                                // 序盤は温存（紫はロックの種にもなる）
    }
    // ================================================================================
    // 【続き922・ユーザー要望「CPUがすべて打てるようにしよう！」】残っていた85枚を全部登録した。
    // 🔴 方針はこの関数の冒頭と同じ——**条件が機械で判定できる形にしてから**値を付ける。
    //   ただし「読めないから default:0」で済ませるのはやめた。それが #839・#860
    //   （「CPUが◯◯を使ってこない」）の正体で、**黙って一生使われない**形になる。
    //   ⇒ どの札も case を持たせ、**使うと損になる場面だけ**を条件で外した。
    //   ⓘ tools/check-cpu-interrupts.mjs が「手札効果を持つ札が全部ここに在るか」を毎回数える。
    // ⚠ 値の目安: 4＝勝利条件を直接動かす／3＝強い妨害か大きな得／2＝はっきり得／
    //   1＝小さな得（他に良い手が無い時だけ撃つ）／0＝この場面では損。
    // --------------------------------------------------------------------------------
    // ① これ自身を盤面に置く札（置き先は 罠の置き先() ／ chooseCellToPlace が決める）
    case "red-jump-pad":           // ジャンプ台: ゲート以外に表向き（2マス跳びの道具）
    case "blue-choosable-trap":    // 選べる罠: 裏向き（踏むと必ず損＝arrivalValueOf -7）
    case "black-contract-brand":   // 誘惑の黒の烙印: 裏向き
    case "1st-white-airship":      // 飛空艇アルヴァ: 表向き
    case "1st-white-revolution":   // 革命: プレイヤーの隣以外に表向き
    case "ex0-green-lost-forest":  // 迷いの森: 隣以外・駒のいないマスに表向き
    case "ex0-orange-bus":         // オレンジバス: 隣以外に表向き（バスストップが無ければ踏み損）
    case "ex0-blue-strict-watch":  // 厳重警戒: 駒のいないマスに表向き（踏むと戻される）
    case "ex0-white-someones-shadow": // 誰かの影: 周囲以外に裏向き
    case "ex0-white-dragon":       // 我忘れの白き龍: 任意のマスに表向き（【色者】が動き出す）
    case "new-white-young-dragon": // 惑う白龍の幼体
    case "new-white-cubit":        // 弱者に懐く箱猫
    case "new-white-tower":        // 志炎を募る白塔
      return 置く札の値(card.cardId);
    case "ex0-pink-wish-for-peace": // 平和への願い: 1枚ドロー＋裏向きで置く＝手札は減らない
      return 2;
    case "1st-purple-slum":        // スラム街: 裏向き（踏むと手札無作為捨て or ロック捨て＝強い罠）
    case "1st-orange-conglomerate": // 財閥: 裏向き＋【財力＝S】Sマスまでオープン
    case "0th-blue-set-trap":      // 仕掛けられた罠: 周囲以外に裏向き＋そのマスの周囲1枚を捨てる
      return 2;
    case "0th-blue-greedy-bridge": // 欲しがりの吊り橋: 裏向き＋周囲の1枚をこれの直下に隠す
      return 1;
    case "0th-pink-favorite-flower": // 誰かの好きな花: 最多ロックの相手の周囲に表向き＋1枚ドロー
      return 自分が単独最多ロックか(state, seat) ? 0 : 2;
    case "0th-orange-lost-item":   // 誰かの落とし物: 相手のゲートに裏向き＋1枚ドロー
      // 🔴 相手のゲートにカードを置く＝**自分がそこへ乗れるようになる**（移動はカードのある
      //   マスにしか行けない＝#903）。ドローが付くので手札も減らない。
      return 2;
    case "ex0-yellow-gate-charge": // ゲートチャージ: これを**自分の**ゲートに表向きで置く
      return 自ゲートに置いてよいか(state, seat) ? 1 : 0;
    case "ex0-orange-bus-stop":    // バスストップ: 「手札1枚捨てて表向き」か「裏向き」（OPTION_RANKで後者）
      return 1;
    case "white-awakening":        // なないろの覚醒: 場の表向き全部の上に山札から1枚ずつ裏向きで置く
      // 表向きの札が多い時だけ（相手が拾える札を隠す）。白＝ロックにならない死に札なので損は小さい。
      return 盤面の表向きの枚数(state) >= 3 ? 1 : 0;
    case "0th-white-rainbow-rain": // なないろのあめ: 縦か横1列（7マス）に山札から1枚ずつ
    case "ex0-green-creation":     // 大地創造: 何もない4マスに置いてオープン
    case "ex0-purple-hidden-fortune": // 隠し財産: カードのあるマスの1番下に1枚置く
    case "1st-green-largesse":     // 大盤振舞: 【財力＝S】Sマスに山札から1枚ずつ
    case "1st-black-great-order":  // 偉大なる大号令: 【財力≧5】中央8マスに山札から置く
      return 1;
    case "0th-green-peoples-road": // 民の道の建設: 裏向き2枚を別のマスへ移す
      return 積まれたマスがある(state, 1, true) && 盤面の裏向きがある(state) ? 1 : 0;
    // --------------------------------------------------------------------------------
    // ② 捨て場・盤面からカードを得る（はっきり手札が増える＝素直に得）
    case "ex0-red-beginning":      // 始まりの赤: 捨て場の上から2番目を手札に（フェイズ終了）
      return 捨て場の枚数(state) >= 2 ? 2 : 0;
    case "1st-blue-poor-heart":    // 貧しき者の心: 【財力≦2】捨て場の1番上を手札に（これは捨てる）
      return 捨て場の枚数(state) >= 1 ? 1 : 0;
    case "eternal-1st-blue":       // 【財力＝4】捨て場の上から2枚を手札に（フェイズ終了）
      return 捨て場の枚数(state) >= 2 ? 3 : 0;
    case "first-1st-red":          // 【財力＝1】捨て場の1番上を手札に（1ターン1回・札は残る）
      return 捨て場の枚数(state) >= 1 ? 2 : 0;
    case "first-1st-orange":       // 【財力＝1】2マス以内の1枚を手札に（1ターン1回・札は残る）
      return boardHasPickableCardWithin(state, seat, 2) ? 2 : 0;
    case "eternal-1st-orange":     // 【財力＝1】任意の1マスのカードをすべて手札に（ターン終了）
      if (ターンを捨てるのは惜しいか(state, seat)) return 0; // 【#1064】移動の伸びを捨てない
      if (積まれたマスがある(state, 2, false)) return 3; // 積まれたマスを総取り
      return boardHasPickableCardWithin(state, seat, Infinity) ? 2 : 0;
    case "ex0-black-bad-burger":   // バッドバーガー: 任意の1マスを全捨て＋1枚ドロー
      // 黒＝ロックにならない死に札なので、撃つだけで手札の質が上がる（ドローで枚数も戻る）。
      return 2;
    case "ex0-white-pure-burger":  // ピュアバーガー: 1マスの**裏向きの枚数**ぶんドロー
      if (積まれたマスがある(state, 2, true)) return 3;
      return 盤面の裏向きがある(state) ? 1 : 0;
    case "0th-pink-disclosure":    // 情報開示: 2枚ドローして公開（このターンは使えない）
      return 2;
    case "0th-purple-apocalypse":  // 予言者の技: 2色宣言→1枚公開ドロー、当たれば繰り返す
      return 2;
    case "ex0-blue-appraiser":     // 鑑定士の技: 裏向きをオープンして手札に、当たれば繰り返す
      return 盤面の裏向きがある(state) ? 2 : 0;
    case "ex0-blue-jake":          // 歴史家ジェイク: 裏向きをオープン、当たれば繰り返す（7枚で総取り）
      return 盤面の裏向きがある(state) ? 1 : 0;
    case "first-1st-green":        // 【財力＝1】2枚公開ドロー（ターン終了時に捨てる・1ターン1回）
      return 1;
    case "1st-pink-overeating":    // 食べ過ぎ: 【財力≧3】2枚ドロー（**このターンを終了する**）
      // ⚠ ターン終了＝ムーブを捨てる。侵攻が目前の時にそれを捨てるのは丸損。
      if (isOnActiveOpponentGate(state, seat) || canReachOpponentGateInOneStep(state, seat)) return 0;
      if (ターンを捨てるのは惜しいか(state, seat)) return 0; // 【#1064】移動の伸びを捨てない
      return opponentThreateningOwnGate(state, seat, 2) ? 0 : 2;
    case "ex0-green-peterhood":    // ピーターフッド: 1〜7を選び、全員がその枚数になるよう引く/捨てる
      // 🔴 自分が引けて相手が捨てる形になる時だけ（自分の手札が相手よりはっきり少ない）。
      return handCount + 1 < 相手の最大手札(state, seat) ? 3 : 0;
    case "eternal-1st-purple":     // 【財力＝6】相手1人と手札をすべて交換（ターン終了）
      if (ターンを捨てるのは惜しいか(state, seat)) return 0; // 【#1064】移動の伸びを捨てない
      return 相手の最大手札(state, seat) > handCount ? 2 : 0;
    case "eternal-1st-green":      // 【財力＝3】任意の1マスに手札から1枚裏向きで置く
      return 1;
    case "eternal-1st-pink":       // 【財力＝5】相手1人に手札から任意の枚数渡す
      // 🔴 **相手に札をあげる**ので、ふだんは明確に損。使い道は1つだけ——
      //   手札を減らして【財力≦】の札を使えるようにする時（財力＝手札の枚数）。
      return 財力を下げたいか(state, seat, handCount) ? 1 : 0;
    case "eternal-1st-yellow":     // 【財力＝2】次の自分のターンまで全員が財力を1多く数える（1ターン1回）
      // ⚠ **全員**に効くので、こちらだけ得になるのは「あと1だけ足りない札を持っている」時。
      //   札は残る（エターナルカード）ので、撃っても失うものは無い。
      return 財力をあと1上げたいか(state, seat, handCount) ? 1 : 0;
    // --------------------------------------------------------------------------------
    // ③ 相手のロック・手札を削る（勝利条件そのものを遅らせる＝重い）
    case "0th-white-colorful-hole": { // カラフルホール: 最多ロックの相手のロック1枚を手札に
      if (自分が単独最多ロックか(state, seat)) return 0; // 自分に当たる
      const 最大 = 相手の最大ロック色数(state, seat);
      if (最大 < 2) return 0;
      return 最大 >= 5 ? 4 : 3; // 相手が勝ちに近いほど重い
    }
    case "0th-black-rainbow-curse": // にじいろの呪い: 最多ロックの相手が★を背負う（続き1081: その色はロックの代わりに1枚ずつ置く形になり、2枚そろうまでロックにならない＝実質2ターン遅らせる）
      return !自分が単独最多ロックか(state, seat) && 相手の最大ロック色数(state, seat) >= 2 ? 3 : 0;
    case "1st-blue-robbery":        // 強盗: 【財力≦2】最多ロックの相手のロック1枚を手札に（ターン終了）
      if (ターンを捨てるのは惜しいか(state, seat)) return 0; // 【#1064】移動の伸びを捨てない
      return !自分が単独最多ロックか(state, seat) && 相手の最大ロック色数(state, seat) >= 2 ? 3 : 0;
    case "0th-black-faded-frog":    // いろ落ちガエル: 最多ロックの全員がロック1枚を捨てる／自分は手札全捨て
      // ⚠ **自分の手札を全部捨てる**ので、失うものが小さい時だけ。
      if (自分が単独最多ロックか(state, seat)) return 0;
      return handCount <= 2 && 相手の最大ロック色数(state, seat) >= 3 ? 3 : 0;
    case "1st-white-whim":          // 富裕層の気まぐれ(1st): 【財力≧6】相手全員がロック1枚捨て＋2枚ドロー
      // ⚠ 相手に2枚ずつ配るので、ロックを削る値打ちが勝つ終盤だけ強く見る。
      return 相手の最大ロック色数(state, seat) >= 4 ? 3 : 1;
    case "ex0-pink-yaeza": {        // ヤエザ: 相手1人が「手札全捨て＋1ドロー」か「ロック1枚捨て」
      const 相手 = (state.activePlayers || []).filter((x) => x !== seat);
      const 刺さる = 相手.some((p) => 手札の札(state, p).length >= 2 || distinctLockedColorCount(state, p) >= 1);
      return 刺さる ? 3 : 0;
    }
    case "ex0-black-vood-contract": // ヴド族の契約: 全員が手札2枚以下に捨てる。そうしたなら1枚ロックしてよい
      // 🔴 **自分の手札が少なく相手が多い時**が狙い目（相手だけ大きく削れて、自分は1色ロックできる）。
      if (相手の最大手札(state, seat) - handCount >= 2) return 3;
      return handCount <= 3 ? 1 : 0;
    case "0th-yellow-steal":        // 盗賊の技: 最多ロックの相手の手札から無作為に1枚
      return !自分が単独最多ロックか(state, seat) && 相手の最大手札(state, seat) >= 1 ? 2 : 0;
    case "0th-green-rich-whim":     // 富裕層の気まぐれ(旧0th): 手札3枚以上の全員が1枚を伏せて置く
      return 相手の最大手札(state, seat) >= 3 ? 2 : 0;
    case "first-1st-blue":          // 【財力＝1】手札3枚以上の相手全員から無作為に1枚捨てさせる（1/turn）
      return anyOpponentHandAtLeast(state, seat, 3) ? 2 : 0;
    case "0th-yellow-thunder":      // 神鳴: 任意の1マスのカードをすべて捨てる
      return 破壊したいマスがある(state, seat) ? 1 : 0;
    case "1st-red-unrest":          // 治安悪化【状況】: 財力5以上の全員がロック1枚 or 手札4枚を捨てる
      // 🔴 **自分の手札が少ない時だけ**撃つ（自分には当たらず、相手にだけ刺さる）。
      if (!状況を出せるか(card.cardId)) return 0; // 既に中央に在る＝不発
      if (handCount > 4) return 0;
      return 相手の最大手札(state, seat) >= 5 ? 3 : 1;
    case "1st-black-depression":    // 不況【状況】: 財力2以上の全員が手札1枚を捨てる
      if (!状況を出せるか(card.cardId)) return 0;
      return handCount <= 1 && 相手の最大手札(state, seat) >= 2 ? 3 : 0;
    case "1st-orange-festival":     // フェスティバル【状況】: 全員がターン開始時に1枚拾ってよい
    case "1st-green-bubble":        // 建設バブル【状況】: 全員がターン開始時に2マスへ置く
    case "1st-pink-growth":         // 経済成長【状況】: 全員がターン開始時に1枚引いてよい
      // ⚠ 全員に効くので中立。中央が空いている時だけ、小さな得として撃つ。
      return 状況を出せるか(card.cardId) ? 1 : 0;
    case "ex0-purple-vivian":       // ヴィヴィアン: 相手1人がムーブフェイズを行い、その札を自分がもらう
      // ⚠ **相手を動かす**ので、自ゲートが近い相手がいる時は撃たない（侵攻を手伝うことになる）。
      return opponentThreateningOwnGate(state, seat, 2) ? 0 : 1;
    // --------------------------------------------------------------------------------
    // ④ 機動力・ロック（勝利条件へ直接前進する手）
    case "0th-red-dash":            // ダッシュ: このターン、通常の移動のあとに1マス多く歩ける
      if (isMovementBoostActiveThisTurn(seat)) return 0; // 重ねても増えない（#310 と同じ）
      return 通常の移動先がある(state, seat) ? 2 : 0;
    case "1st-red-poor-march":      // 貧民の行進: 【財力≦2】このターンの通常の移動は2マス
    case "eternal-1st-red":         // 【財力＝0】このターンの通常の移動は2マス
    case "first-1st-purple":        // 【財力＝1】このターンの通常の移動は2マス先へ一気に（1/turn）
      if (isMovementBoostActiveThisTurn(seat)) return 0;
      return beneficialTwoMoveExists(state, seat) ? 2 : 0;
    case "ex0-red-crimson-fist":    // 紅蓮の拳: 【追色S】周囲の相手に接触する（奪うのはSの2倍）
      return 周囲に相手の駒がいる(state, seat) ? 3 : 0;
    case "ex0-orange-mccool":       // マックール: 【追色1】相手の周囲へ強制移動（このターンを終了する）
      // ⚠ ターン終了のコストがあるぶん控えめ。相手が盤上に居る時だけ。
      return anyOpponentPieceOnBoard(state, seat) ? 1 : 0;
    case "ex0-red-joyner": {        // ジョイナール: 何もない隣のマスへの強制移動を任意の回数（ターン終了）
      // 🔴 **カードの無いマスへ行ける唯一の移動**。空いた相手ゲートまで辿れれば、そのまま
      //   ゲート侵攻（手札半分＋エターナル1枚）＝盤面のどの前進より大きい。
      const r = 空きマスだけで届く(state, seat);
      if (r.ゲート) return 4;
      return r.前進 >= 2 ? 2 : 0;
    }
    case "0th-orange-force":        // フォース: 【追色1】相手1人をカードの置かれた任意のマスへ動かす
      // 🔴 自ゲートに迫っている相手を**引き剥がす**のが本命（コノハナサクヤと同じ考え方）。
      if (opponentThreateningOwnGate(state, seat, 1)) return 3;
      return opponentThreateningOwnGate(state, seat, 2) ? 2 : 0;
    case "1st-yellow-privilege":    // 貴族の特権: 【財力≧3】ロック1枚（最後以外）or 1人を1マス動かす
    case "first-1st-pink":          // 【財力＝1】ロック1枚（最後以外）・1ターン1回・札は残る
      // ロックは勝利条件そのもの。セレナーデ(first-pink)と同じ重み。
      return 3;
    case "first-1st-yellow":        // 【財力＝1】2マス以内を4枚までオープン（1/turn）
      return !isCpuPeekAllowed() && faceDownCardWithin(state, seat, 2) ? 1 : 0;
    case "ex0-pink-mystic-fruit":   // 禁断の果実: 右隣の相手に1マス動かされる（このフェイズを終了する）
      // 🔴 **動かす先を決めるのは相手**＝ふだんは危険。どこにも動けない時の脱出手段としてだけ。
      return 通常の移動先がある(state, seat) ? 0 : 1;
    case "ex0-flute-red":
    case "ex0-flute-orange":
    case "ex0-flute-yellow":
    case "ex0-flute-green":
    case "ex0-flute-blue":
    case "ex0-flute-pink":
    case "ex0-flute-purple":        // 色寄せの笛: 同色の表向きを手札に、または1マスをオープン
      return 笛の値(state, seat, card.cardId);
    // --------------------------------------------------------------------------------
    // ⑤ ここだけは 0 が正しい（別の道で動く札）
    case "ex0-yellow-reach-cancel":
      // リーチキャンセル: 「無色以外のカードの**到達効果の処理の直前**に使える」。
      // 🔴 あれは手札効果の選択肢ではなく**到達効果の窓**（requiresArrivalEffectWindow）で、
      //   isHandEffectOptionUsable は常に false を返す。CPU は main.js の
      //   offerArrivalCancelInterrupt が別に判断している（#476 で基準を入れた）ので、
      //   ここで値を付けても走らない。**0 が正しい。**
      return 0;
    // --- 上に無い札（＝新しく足された札）は 0。黙って一生使われない形になるので、
    //     tools/check-cpu-interrupts.mjs が「全部 case を持っているか」を毎回数える。---
    default:
      return 0;
  }
}

// 0thリメイクの限定カード（志炎者7枚）の手札効果の値（続き782）。
// 🔴 7枚とも**同じ骨**なので1つの関数で決める（7回書くと必ず1枚ずれる）。
// 考え方:
//   ・**窓の中（＝相手の手札効果に割り込める）なら積極的に撃つ**。大きい方が使えるので見返りが大きい。
//   ・自分のハンドフェイズでは**小さい方**しか使えないので、手札に余裕がある時だけ。
//   ・手札が1枚（これだけ）なら撃たない——この札自身を捨てるので手札が0になる。
// ⚠ 札そのものは見ない（7枚とも同じ形で、色が違うだけ）。引数に札を取らないのは
//   わざと——取ると「渡し忘れ」が起きる（#745 で実際に起きた）。
function cf志炎の値(seat, state, handCount) {
  if (handCount <= 1) return 0; // これを捨てると手札が無くなる
  // 窓の中かどうかは**本家の判定に聞く**（条件を書き写すとズレる）。
  // ⚠ ここでは「自分のターンではない＝割り込みの場面」で代用する。窓そのものは
  //   isHandEffectOptionUsable が既に見ていて、使えない選択肢は候補に入らない。
  if (state.turnPlayer !== seat) return 3; // 割り込めるなら撃つ
  return handCount >= 4 ? 1 : 0;           // 自分の番は、手札に余裕がある時だけ
}

// 🔴🔴【#917・続き940】**「なんとなく」で未ロックの色を手放さない。**
//   ユーザー指摘「CPUですが、自分の未ロックのカードもバンバン使っちゃってない？
//   **理由があれば使っていいと思うけど、なんとなく使ってるだけなら弱いかも**」。
//   続き922 で手札効果125枚とも撃てるようにした時の副作用で、そこで自分でも
//   「1 を付けた足場を置く系は、他に良い手が無いと必ず撃つので盤面に札を撒きやすい」と
//   申し送りに書いていた。まさにそれが出た。
//   🔴 ロックは**勝利条件そのもの**なので、まだ要る色の最後の1枚を小さな得で手放すのは常に損。
//   ⇒ **値が 1（小さな得）の時だけ**取っておく。2以上（はっきり得・妨害）なら今までどおり撃つ
//     ＝ユーザーの言う「理由があれば使っていい」。
//   ⚠ 判定は**その色の手札がこれ1枚だけ**の時に限る（2枚あるなら1枚使ってもロックは残る）。
//   ⚠ なないろの欠片は**すべての色**なので、まだ要る色が1つでもあれば取っておく。
//   ⚠ 無色（白・黒）はロックにならないので対象外（#713）。
function ロックに取っておきたい札か(card, seat, state) {
  const 色 = getCardDefinition(card?.cardId)?.color;
  if (!色) return false;
  const 要る = neededColors(state, seat);
  if (card.cardId === "rainbow-shard") return 要る.size > 0;
  if (!COLORS.includes(色)) return false; // 無色（白・黒）はロックできない
  if (!要る.has(色)) return false; // もうロック済みの色＝手放してよい
  const 同色 = 手札の札(state, seat).filter((t) => getCardDefinition(t.cardId)?.color === 色);
  return 同色.length <= 1;
}

export function chooseHandEffectCard(usableCards, driveSeat) {
  if (!usableCards || usableCards.length === 0) return null;
  const state = getState();
  const handCount = 手札の札(state, driveSeat).length;
  let best = null;
  let bestScore = 0; // 0以下（未対応／今は使うべきでない）は採用しない
  for (const t of usableCards) {
    // 🔴🔴【#745・続き803】**1枚の値踏みで転んでも、CPU を止めない。**
    //   報告「なんか止まってしまいました！」の正体は、ここで投げられた
    //   `ReferenceError: Can't find variable: t`（志炎者の分岐の書き間違い）だった。
    //   例外がそのまま上へ抜けると **CPU が一歩も動けず、対局が丸ごと止まる**
    //   ——しかも 200ms おきに投げ続けるので、画面には何の説明も出ない。
    //   ⚠ **握りつぶすのではなく、札の名前を添えて必ず記録する**（不具合報告に載る）。
    //     黙って 0 を返すだけにすると、今度は「CPU がその札を一生使わない」が
    //     静かに起きる（#620/#624 と同じ形）。
    let score = 0;
    try {
      score = handEffectValueFor(t, driveSeat, state, handCount);
    } catch (err) {
      try {
        logAction("diag-cpu-value-error", { cardId: t?.cardId ?? null, seat: driveSeat, message: String(err?.message || err) });
      } catch (e) {}
      console.error("[cpu-brain] 値踏みで例外", t?.cardId, err);
      score = 0;
    }
    // 🔴【#917】小さな得（1）のために、まだ要る色の最後の1枚を手放さない（上の注）。
    if (score > 0 && score <= 1 && ロックに取っておきたい札か(t, driveSeat, state)) {
      try {
        logAction("diag-cpu-keep-for-lock", { cardId: t?.cardId ?? null, seat: driveSeat, score });
      } catch (e) {}
      score = 0;
    }
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

// 強い/残しておきたいカード（リアクション札・虹・ファースト/エターナル）。手放す時は避け、
// 奪う時は狙う。
function isPreciousCard(cardId) {
  return (
    cardId === "rainbow-shard" ||
    cardId === "purple-sorry" ||
    cardId === "red-counter-lock" ||
    (cardId || "").startsWith("first-") ||
    (cardId || "").startsWith("eternal-")
  );
}

// 手札から1枚「手放す」時（コスト支払い・場に置く・捨てる等、requestHandCardChoiceForEffectの
// 自動代行）に、一番手放してよいカードを選ぶ。ロック済みの色＝冗長で手放しやすい、まだ要る色・
// 強い札＝残したい。候補は tokenId の集合（Set/配列）。
// 「どれだけ手放してよいか」。大きいほど手放してよい。
// 🔴 chooseHandCardToken と chooseRedundantHandCards の**両方**がこれを使う（同じ基準を
//   2か所に書くと、片方を直してもう片方が取り残される）。
function discardability(token, needed) {
  const color = getCardDefinition(token.cardId)?.color;
  let d = 0;
  if (color && COLORS.includes(color)) d += needed.has(color) ? -2 : 2; // 要る色は残す/ロック済みは手放してよい
  if (isPreciousCard(token.cardId)) d -= 3; // 強い/リアクション札は残す
  return d;
}

export function chooseHandCardToken(tokenIds, driveSeat) {
  const ids = [...(tokenIds || [])];
  if (ids.length === 0) return null;
  const state = getState();
  const needed = neededColors(state, driveSeat); // まだロックしていない色
  const tokens = ids.map((id) => state.tokens.find((t) => t.id === id)).filter(Boolean);
  if (tokens.length === 0) return ids[0];
  tokens.sort((a, b) => discardability(b, needed) - discardability(a, needed));
  return tokens[0].id;
}

// 【2026-11-06・#517】「任意の枚数を捨ててよい」効果（やり直しのカギ等）で、CPUが**何枚**
// 捨てるかを決める。返すのは「手放してよい札」だけ。
// 🔴 **全部捨てて引き直す形にはしない**——強い札（リアクション札・虹・ファースト／エターナル）や
//   まだ要る色まで失ってしまう。discardability が 0 より大きい札＝「ロック済みの色で、
//   かつ強い札でもない」＝持っていても重複している札だけを手放す。
//   ⇒ 1枚も該当しなければ 0 枚（＝この効果は不発）。それが正しい（捨てる理由が無い）。
export function chooseRedundantHandCards(tokenIds, driveSeat) {
  const ids = [...(tokenIds || [])];
  if (ids.length === 0) return [];
  const state = getState();
  const needed = neededColors(state, driveSeat);
  const tokens = ids.map((id) => state.tokens.find((t) => t.id === id)).filter(Boolean);
  return tokens
    .filter((t) => discardability(t, needed) > 0)
    .sort((a, b) => discardability(b, needed) - discardability(a, needed))
    .map((t) => t.id);
}

// セレナーデ/カウンターロック等の「手札を1枚ロックする」時に、どれをロックするかの選択（ユーザー
// 要望2026-08-10）。ロックは“手放す”のと真逆で、価値の高い札こそロックしたい。優先:
//   ①なないろの欠片（本来ロックしづらい貴重札を1色に変換できる＝一番活かせる）
//   ②まだ要る色のカード（ロックすれば7色勝利へ前進）
//   ③その他。
// chooseHandCardToken（手放す用）とは逆基準。候補は tokenId の集合（呼び出し側でロック可能札に絞り済み）。
export function chooseHandCardToLock(tokenIds, driveSeat) {
  const ids = [...(tokenIds || [])];
  if (ids.length === 0) return null;
  const state = getState();
  const needed = neededColors(state, driveSeat);
  const tokens = ids.map((id) => state.tokens.find((t) => t.id === id)).filter(Boolean);
  if (tokens.length === 0) return ids[0];
  const lockValue = (t) => {
    if (t.cardId === "rainbow-shard") return 3; // 虹を1色に変換＝最優先（他の手段ではロックしづらい）
    const color = getCardDefinition(t.cardId)?.color;
    if (color && COLORS.includes(color) && needed.has(color)) return 2; // まだ要る色
    return 1;
  };
  tokens.sort((a, b) => lockValue(b) - lockValue(a));
  return tokens[0].id;
}

// スリカエ（手品師の技）で相手に「渡す」1枚を選ぶ自動代行（ユーザー要望2026-08-08
// 「未ロック＝まだ要る色のカードはなるべく渡さない」）。渡す＝失う＋相手に与える、の両面から
// 一番渡してよい札を選ぶ: ①自分がまだ要る色は渡さない（進行を失う）②相手がまだ要る色も渡さない
// （相手を助ける）③自分も相手もロック済みの色＝双方に無害＝最も渡してよい。強い/貴重札は温存。
export function chooseSwapGiveCard(tokenIds, giverSeat, targetSeat) {
  const ids = [...(tokenIds || [])];
  if (ids.length === 0) return null;
  const state = getState();
  const myNeeded = neededColors(state, giverSeat);
  const theirNeeded = neededColors(state, targetSeat);
  const tokens = ids.map((id) => state.tokens.find((t) => t.id === id)).filter(Boolean);
  if (tokens.length === 0) return ids[0];
  // 【報告#363】「スリカエで、エイドスが私の未ロック色のカードを渡してきた。」
  // 以前は「自分がまだ要る色」(-3/+2＝幅5)の方が「相手がまだ要る色」(-2/+1＝幅3)より重く、
  //   ・自分はロック済み／相手はまだ要る色 → 0
  //   ・自分がまだ要る色／相手はロック済み → -2
  // となるため、**相手が欲しい色を進んで渡す**のが最善手になっていた。渡した1枚はそのまま
  // 相手のロック＝勝利条件の1色になり得るので、これは他のどの損より重い。減点の大きさで
  // 競わせるのをやめ、「①相手を助けない → ②自分の要る色を手放さない → ③貴重札を温存」の
  // 順に必ず効く重みにする（①の100は②③をどれだけ足しても越えられない）。
  const giveability = (t) => {
    const color = getCardDefinition(t.cardId)?.color;
    let g = 0;
    if (color && COLORS.includes(color)) {
      if (theirNeeded.has(color)) g -= 100; // ①相手がまだ要る色は絶対に与えたくない（他に渡せる札があるなら必ず避ける）
      if (myNeeded.has(color)) g -= 10; // ②自分がまだ要る色は渡したくない
      else g += 2; // 自分はロック済み＝手放してよい
    }
    if (isPreciousCard(t.cardId)) g -= 4; // ③強い/リアクション/虹/ファースト/エターナルは温存
    return g;
  };
  tokens.sort((a, b) => giveability(b) - giveability(a));
  return tokens[0].id;
}

// 相手の手札から1枚奪う（スリカエ・接触・ゲート侵攻）自動代行。中級・上級は相手の手札の中身が
// 見えない（非公開）ためランダム。最強のみ、のぞき見して一番価値の高い札を奪う（自分がまだ要る色＝
// 奪えば自分がロックできる／相手の強いリアクション札を無力化／強力なカード）。
export function chooseOpponentHandCardToSteal(tokens, driveSeat) {
  const arr = [...(tokens || [])];
  if (arr.length === 0) return null;
  if (!isCpuPeekAllowed()) return arr[Math.floor(Math.random() * arr.length)];
  const state = getState();
  const needed = neededColors(state, driveSeat);
  const value = (t) => {
    const color = getCardDefinition(t.cardId)?.color;
    let v = 0;
    if (color && COLORS.includes(color) && needed.has(color)) v += 3; // まだ要る色を奪えば自分がロックできる
    if (isPreciousCard(t.cardId)) v += 2; // 強い/リアクション札を奪って無力化
    return v;
  };
  return arr.slice().sort((a, b) => value(b) - value(a))[0];
}

// 対象プレイヤーの選択（スリカエ/マスチェンジ/プレゼント手札/結ばれの一本桜 等、アバターを選ぶ効果）。
// 従来はCPUも常にランダムに選んでいた（2人戦なら相手は1人＝実質決定的だが、3-4人戦＝続き226で
// 対応、では“誰を狙うか”は本当の戦略判断）。カードを問わず「最も脅威な相手」を狙う汎用
// ヒューリスティック（奪う/入れ替える/引き寄せる系の妨害効果はこれが正しく、それ以外の効果でも
// 妥当な既定）。候補は座席の配列/集合（呼び出し側で自分を除いた相手だけに絞り済み）。
//
// 🔴🔴【#902・続き921】**それまで「脅威」をロック数と手札枚数だけで測っていた＝盤面を
//   1ミリも見ていなかった。** 報告「パーティの効果で私が相手のゲートに行ったのに、CPUは
//   パーティの効果で私をゲートから移動させなかった」——CPU は、**自分のゲートに乗っている
//   相手**より「ロックが多いだけの相手」を選んでいた。
//
//   ⇒ **自ゲートをどれだけ脅かしているか**を、ロック数より上の位に置く。
//     ・距離0（**もう自ゲートに乗っている**）… いちばん上。ゲート侵攻は
//       **「ターン終了」が押された瞬間**に、手番の人に限らず判定される（gate-invasion.js）。
//       ＝**このターンの終わりに起きる。** 1マスどかせば消える。
//     ・距離1 … 次の相手の手番で乗られる。
//     ・距離2 … まだ余裕がある。
//   ⚠ **名指しで測る**（自ゲートを脅かしていない相手を狙っても守りにならない＝続き868 と同じ）。
//   ⚠ 物差しは移動の採点と**同じ関数**（自ゲートへの距離）。2か所に書くと片方が古くなる。
//   ⓘ この関数は「動かす効果」にも「手札を奪う効果」にも使われる汎用の既定なので、
//     動かす効果では脅威がその場で消え、それ以外でも「いちばん危ない相手を妨害する」で筋が通る。
//     カードごとに重みを変えたくなったら、呼び出し側（main.js の picker）から用途を渡す形にできる。
export function chooseTargetPlayer(players, driveSeat) {
  const arr = [...(players || [])];
  if (arr.length === 0) return null;
  if (arr.length === 1) return arr[0];
  const state = getState();
  const locks = lockCountBySeat(state);
  const handCount = {};
  for (const t of state.tokens) {
    if (t.kind === "card" && (t.location.zone === "hand" || t.location.zone === "publicDraw")) {
      handCount[t.location.player] = (handCount[t.location.player] ?? 0) + 1;
    }
  }
  const myGate = ownGateCell(driveSeat);
  const 駒 = 相手の駒たち(state, driveSeat);
  const 脅かし点 = (p) => {
    const d = 自ゲートへの距離(myGate, 駒, p);
    if (d === 0) return 3; // もう乗っている＝このターンの終わりに侵攻される
    if (d === 1) return 2;
    if (d === 2) return 1;
    return 0;
  };
  let best = null;
  let bestKey = -Infinity;
  const scored = arr.map((p) => ({ p, lk: locks[p] ?? 0, hc: handCount[p] ?? 0, th: 脅かし点(p) }));
  for (const s of scored) {
    // 自ゲートへの脅かし＞ロック数＞手札枚数（ロックは最大7なので lk*100 は 700 まで。
    // 脅かしの位を 10000 にして、**どんなロック差より上**に置く）。
    const key = s.th * 10000 + s.lk * 100 + s.hc;
    if (key > bestKey) {
      bestKey = key;
      best = [s];
    } else if (key === bestKey) {
      best.push(s);
    }
  }
  return best[Math.floor(Math.random() * best.length)].p; // 同点は無作為
}
