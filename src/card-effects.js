// カード効果の構造化データ（DSL）試作。ユーザーと相談の上決めた方針:
// ・カード効果を「動詞（verb）＋パラメータ」の配列として表現する。
// ・効果テキストは保存せず、常にこのデータから毎回その場で生成する
//   （generateEffectText参照。データを1箇所直せば表示文もズレなく追従する）。
// ・将来的にはカード画像のテキスト欄を空欄にして、この生成テキストを重ねて表示する構想がある。
//
// 🔴【2026-10-16 訂正】ここには長らく「**まだゲーム本体には一切配線していない、パイロット5枚
// だけの設計たたき台**」と書いてあったが、**とっくに本番で全カードを動かしている**（下の
// CARD_EFFECTS は全34種ぶん揃っており、card-effect-engine.js が実際に実行している）。
// 古い説明のまま置いておくと、次に読む人が「この仕組みは使われていない」と誤解するので直した。
// **揃っているかは `node tools/check-cards.mjs` が見ている**（カードを足して効果データを
// 忘れると、その場で名前を挙げて教えてくれる）。
//
// 【当初のパイロット5枚】最初にこの形で書けるかを試した5枚（いまは全カードが入っている）:
//   1. ゴメンナサイッ！   - 最小構成（動詞1つ・数量1つだけ）
//   2. 奇跡の森 マンズウッド - 「ドロー」動詞＋「追色」コストの最小構成
//   3. ジャンプ台         - 「効果カード自身は手札に加えない」という既定動作の上書き
//   4. 収穫と種まき       - 対象選択＋連続する2アクション（拾う→置く、同じマスを参照）
//   5. 黄金の宮殿 ドムス・ネロ - 自分/相手全員で数量が違う複数ターゲット＋使用回数制限
//
// このデータ構造で表現しきれないカードが見つかるたびに、動詞・パラメータの語彙を
// 増やしていく想定（このファイル冒頭のVERBS一覧がそのまま「今サポートしている動詞」の
// 一覧になる）。

// --- 語彙（今回のパイロット5枚を表現するのに必要な最小セット） -----------------------
// verb一覧。新しいカードを追加するたびに、ここに無い動詞が必要になったら追記する。
import { t } from "./ui-text.js"; // UI英語化フェーズ11（選択肢ラベルの解決に使う）
import { renderWealthCondition } from "./wealth.js"; // 1st EDITION の【財力】（印字の形で文に出す）

export const VERBS = {
  MOVE: "move", // 自分の駒を移動する
  DRAW: "draw", // 山札から手札にカードを加える
  PICKUP_TO_HAND: "pickup_to_hand", // 盤面上のカードを手札に加える
  PLACE_CARD: "place_card", // 手札または山札からマスにカードを置く
  DISCARD_SAME_COLOR: "discard_same_color", // 「追色」コスト: 同色のカードを手札から捨てる
  SWAP_POSITION: "swap_position", // 自分の駒と、範囲内にいる相手の駒の位置を入れ替える（「移動」ではない）
  LOCK_PAIR: "lock_pair", // なないろの欠片専用: 手札の同名2枚を任意のロックスロットへまとめてロックする
  DRAW_IF_FEWEST_LOCKED: "draw_if_fewest_locked", // カウンターロック専用: 自分のロック枚数が全員中で最少（同率含む）なら1枚ドロー
  DRAW_IF_LOWEST_WEALTH: "draw_if_lowest_wealth", // 1st EDITION・貧しき心専用: 自分の財力が全員中で最小（同率含む）ならNドロー
  SWAP_RANDOM_HAND_CARD: "swap_random_hand_card", // 手品師の技専用: 選んだ相手と、互いの手札から無作為に1枚ずつ交換する
  DRAW_ALL_FEWEST_LOCKED: "draw_all_fewest_locked", // プレゼント専用: ロック枚数が全員中で最少（同率含む）の全員がそれぞれ1枚ドロー
  DISCARD_ALL_FACEUP_ON_BOARD: "discard_all_faceup_on_board", // 白の意思の覚醒専用: 盤面（マス）にある表向きのカードを全て捨てる
  DISCARD_SELF: "discard_self", // このカード自身を捨てる（既定動作「手札に加える」の代わり）
  ALL_PLAYERS_DISCARD_HAND_AND_DRAW: "all_players_discard_hand_and_draw", // 色落ちキャット専用: 全員が手札を全て捨ててから指定枚数ドローする
  DISCARD_HALF_HAND: "discard_half_hand", // 選べる罠専用: 自分の手札を半分（端数切り捨て）、自分で選んで捨てる
  FORCED_MOVE_TO_OWN_GATE: "forced_move_to_own_gate", // 選べる罠専用: 自分のゲートへ強制移動する（「移動」なので到達判定は連鎖する）
  DISCARD_ONE_LOCKED_CARD: "discard_one_locked_card", // 選べる罠専用: 自分のロックしているカードから1枚選んで捨てる
  DECLARE_COLORS: "declare_colors", // ザ・ギャンブル/試練の儀式専用: 色を宣言する（宣言数は固定/以上のどちらかをaction側で指定）
  PUBLIC_DRAW_MATCHING_DECLARED_COLOR_COUNT: "public_draw_matching_declared_color_count", // ザ・ギャンブル専用: 直前に宣言した色の種類数分、公開ドローする
  DISCARD_HAND_IF_REVEALED_MATCHES_DECLARED: "discard_hand_if_revealed_matches_declared", // ザ・ギャンブル専用: 公開したカードの中に宣言色があれば手札を全て捨てる
  RITUAL_PLACE_MOVE_REPEAT: "ritual_place_move_repeat", // 試練の儀式専用: 隣に山札から1枚表向きで置く→そこへ移動（到達効果無し）→宣言色なら繰り返す
  ALL_PLAYERS_PLACE_ONE_CARD_IN_EMPTY_CELL: "all_players_place_one_card_in_empty_cell", // 合同建設専用: 全員がそれぞれ、何もない1マスに山札または手札から1枚裏向きで置く
  ALL_PLAYERS_DISCARD_TO_THREE: "all_players_discard_to_three", // スラム上がりの役人専用: 全員がそれぞれ、手札が3枚になるまで自分で選んで捨てる
  ALL_PLAYERS_CHOOSE_PARTY_OPTION: "all_players_choose_party_option", // パーティー専用: 全員がそれぞれ、3つの選択肢から1つ選んで得る
  END_CURRENT_PHASE: "end_current_phase", // なないろの巨光・スラム上がりの役人・ザ・ギャンブル専用: 現在のフェイズを強制的に終了する
  PLACE_SELF_ADJACENT_TO_CHOSEN_OPPONENT: "place_self_adjacent_to_chosen_opponent", // プレゼント専用: 相手を選び、その隣に自分自身を裏向きで置く
  PLACE_DECK_CARD_ON_ALL_FACEUP_CELLS: "place_deck_card_on_all_faceup_cells", // 白の意思の覚醒専用: 場の全ての表向きのカードの上に山札から1枚ずつ裏向きで置く
  DISCARD_OWN_HAND: "discard_own_hand", // （旧・色落ちキャット手札効果。効果変更で未使用に。他カードで使う可能性を残し定義は残置）自分の手札を全て捨てる
  DISCARD_ANY_OWN_LOCKED_DRAW_PER: "discard_any_own_locked_draw_per", // 色落ちキャット手札効果専用: 自分のロックカードを任意の枚数捨て、1枚につきdrawPer枚ドロー
  DISCARD_ONE_HAND_CARD: "discard_one_hand_card", // ザ・ギャンブル専用: 手札から1枚を選んで捨てる（追色コストと違い色の制約は無い）
  DRAW_IF_HAND_AT_MOST: "draw_if_hand_at_most", // スラム上がりの役人専用: 自分の手札が指定枚数以下ならドローする
  // ザ・ギャンブルの手札効果専用: 「上記の到達効果を得る」の前後に別のアクション
  // （手札を1枚捨てる・このフェイズを終了する）が挟まるカード用。既存のeffectDef単位の
  // inheritsArrivalフラグ（マスチェンジ・手品師の技・試練の儀式・合同建設の手札効果、
  // どれも「上記の到達効果を得る」だけで完結する）とは別に、actions配列の中の
  // 1アクションとして「到達効果のactionsをそのまま呼ぶ」を表現できるようにした。
  INHERIT_ARRIVAL_ACTIONS: "inherit_arrival_actions",
  // ここから続き43（ファースト/エターナルカードの手札効果を4枚追加）で新設した動詞。
  PICKUP_DISCARD_SECOND_FROM_TOP: "pickup_discard_second_from_top", // 赤のキューブ フェニックス専用: 捨て場の上から2番目のカードを手札に加える
  FLIP_UP_TO_N_WITHIN_RANGE: "flip_up_to_n_within_range", // 黄のキューブ サフラン専用: Nマス以内の裏向きカードを、M枚まで（してもよい）オープンする
  DISCARD_RANDOM_FROM_QUALIFYING_OPPONENTS: "discard_random_from_qualifying_opponents", // 青のキューブ セレスティア専用: 手札が指定枚数以上ある相手全員から無作為に1枚ずつ捨てる
  DISCARD_ALL_AT_CHOSEN_CELL: "discard_all_at_chosen_cell",
  // 0th拡張で新設。
  PICKUP_FACEUP_SAME_COLOR_TO_HAND: "pickup_faceup_same_color_to_hand",
  // ここから 0th拡張の第2弾（続き651）。
  PLACE_DECK_CARDS_IN_CHOSEN_CELLS: "place_deck_cards_in_chosen_cells", // 大地創造・迷いの森: 条件に合うNマスを選び、山札から1枚ずつ置く（revealでオープンも）
  DISCARD_ALL_ADJACENT_CARDS: "discard_all_adjacent_cards", // 迷いの森: あなたの隣（4マス）のカードをすべて捨てる
  DRAW_IF_HAND_ODD: "draw_if_hand_odd", // 不思議な果実: 手札が奇数枚ならドロー
  PLACE_WHOLE_HAND_AT_CHOSEN_CELL: "place_whole_hand_at_chosen_cell", // バッドバーガー: 中央と四隅のうち駒のいない1マスへ手札を全部置く
  DRAW_PER_FACEDOWN_AT_CHOSEN_CELL: "draw_per_facedown_at_chosen_cell", // ピュアバーガー(手札): 選んだマスの裏向きの枚数ぶんドロー
  DISCARD_OWN_HAND_DOWN_TO: "discard_own_hand_down_to", // 厳重警戒: あなたの手札が指定枚数になるように、自分で選んで捨てる
  DISCARD_ANY_HAND_THEN_DRAW_SAME: "discard_any_hand_then_draw_same", // やり直しのカギ: 手札を任意の枚数捨ててもよい。捨てた枚数分ドロー
  DRAW_IF_OPENED_THIS_TURN: "draw_if_opened_this_turn", // バスストップ: このターンにこれがオープンされたのならドロー
  // ⚠ 下の2つは足下の隠し財産の**作り直す前**の形（2026-11-03・#473/#474 で
  //   PLACE_DECK_OR_HAND_CARD_AT_BOTTOM_OF_CHOSEN_CELL に置き換えた）。どのカードからも
  //   使われていないが、実装は残してある（戻したくなった時に使える／消すと動詞の数が
  //   文の生成側とズレる）。
  PUBLIC_DRAW_TO_BOTTOM_OF_CHOSEN_CELL: "public_draw_to_bottom_of_chosen_cell", // 足下の隠し財産(旧): 1枚ドローして公開し、選んだマスの1番下に表向きで置く
  PLACE_HAND_CARD_AT_BOTTOM_OF_CHOSEN_CELL: "place_hand_card_at_bottom_of_chosen_cell", // 足下の隠し財産(旧・手札): 手札1枚を選んだマスの1番下に表向きで置く
  PLACE_DECK_OR_HAND_CARD_AT_BOTTOM_OF_CHOSEN_CELL: "place_deck_or_hand_card_at_bottom_of_chosen_cell", // 足下の隠し財産: 山札または手札から1枚を、選んだマスの1番下に表向きで置く
  MOVE_TO_CELL_WITH_NAMED_FACEUP_CARD: "move_to_cell_with_named_faceup_card", // オレンジバス: 「バスストップ」のあるマスに移動する
  PICKUP_NAMED_CARD_AT_OWN_CELL: "pickup_named_card_at_own_cell", // オレンジバス: そのバスストップを手札に加える
  FORCED_MOVE: "forced_move", // ジョイナー等: ふつうの「強制移動」（カードが無いマスにも行ける）
  FORCED_MOVE_TO_PREVIOUS_CELL: "forced_move_to_previous_cell", // リーチキャンセル: 移動前のマスに強制移動する
  GATE_CHARGE_PLACE_OR_RETURN: "gate_charge_place_or_return", // ゲートチャージ: オープンされたならゲートへ／そうでないなら戻って捨てる
  END_TURN: "end_turn", // 「このターンを終了する。」（「このフェイズを終了する」とは別物）
  PEEK_FACEDOWN_AT_CHOSEN_CELLS: "peek_facedown_at_chosen_cells", // 鑑定士の技・ジェイク: 裏向きのカードの表面を見る
  DECLARE_AND_OPEN_TO_HAND_REPEAT: "declare_and_open_to_hand_repeat", // 鑑定士の技(手札): 色宣言→オープンして手札に加える→当たれば繰り返す
  DECLARE_AND_OPEN_UP_TO_N_THEN_HAND: "declare_and_open_up_to_n_then_hand", // ジェイク(手札): 色宣言→オープン→当たれば繰り返す（計N枚まで）。N枚目も当たりなら全部手札へ
  ALL_PLAYERS_DRAW_AND_PLACE_ONE_AT_CHOSEN_CELL: "all_players_draw_and_place_one_at_chosen_cell", // ピュアバーガー: 全員1枚ドローし、手札1枚をそのマスの1番上に置く
  MOVE_SELF_BY_RIGHT_NEIGHBOR: "move_self_by_right_neighbor", // 不思議な果実: あなたの右隣の相手が、あなたを1マス移動させる
  PLACE_DECK_CARDS_IN_CROSS_AND_OPEN_ALL: "place_deck_cards_in_cross_and_open_all", // 誰かの白きカゲ: 十字方向の計12マスに1枚ずつ置いて全部オープン
  PICKUP_ADJACENT_CARDS_TO_HAND: "pickup_adjacent_cards_to_hand", // マックール: あなたの隣のマスのカードをN枚手札に加える
  FORCED_MOVE_TO_SURROUNDING_OF_CHOSEN_OPPONENT: "forced_move_to_surrounding_of_chosen_opponent", // マックール(手札): 相手を1人選び、その相手の周囲に強制移動する
  STEAL_RANDOM_FROM_MOST_LOCKED: "steal_random_from_most_locked", // リトルマウス: 1番多くロックしているプレイヤーから無作為にN枚
  END_TURN_IF_OWN_TURN: "end_turn_if_own_turn", // リトルマウス(手札): あなたのターンに使ったならこのターンを終了する
  // 🔴【続き983】黄の志炎者専用: **自分の足元（いま駒が乗っているマス）に、山札から N 枚
  //   表向きで置く**。count で枚数。
  //   ⚠ **置くだけで到達効果は起こさない**（試練の儀式の「表向きで置く→移動（到達効果無し）」
  //     と同じ扱い。「置く」は「到達」ではない）。
  PLACE_DECK_CARDS_AT_SELF_FACE_UP: "place_deck_cards_at_self_face_up",
  PLACE_DECK_CARDS_ON_ADJACENT: "place_deck_cards_on_adjacent", // ピーターフッド: あなたの隣に山札からN枚ずつ裏向きで置く
  ALL_PLAYERS_SET_HAND_SIZE: "all_players_set_hand_size", // ピーターフッド(手札): 1〜7の数を選び、全員の手札をその枚数にする
  GIVE_SELF_TO_CHOSEN_OPPONENT_WITH_OPTIONS: "give_self_to_chosen_opponent_with_options", // ヤエザ: 相手1人がこれを手札に加え、2択のどちらかを得る
  ALL_PLAYERS_DISCARD_DOWN_TO_THEN_MAY_LOCK: "all_players_discard_down_to_then_may_lock", // ヴド族との契約: 全員が手札N枚以下になるまで捨て、捨てたならロックしてもよい
  REGISTER_PEACE_WISH: "register_peace_wish", // 平和への願い: 次の自分のターンの開始時まで持ち越して判定する
  CONTACT_CHOSEN_OPPONENT_IN_SURROUNDING: "contact_chosen_opponent_in_surrounding", // 紅の鉄拳: あなたの周囲の相手1人に接触する
  DISABLE_LOCK_THIS_TURN_FOR_DECLARER: "disable_lock_this_turn_for_declarer", // やり直しのカギ(手札): ロックを宣言した相手はこのターンロックできない
  CANCEL_ARRIVAL_EFFECT: "cancel_arrival_effect", // リーチキャンセル(手札): そのカードの効果を無効にし、そのカードを捨てる
  CHOSEN_OPPONENT_DOES_MOVE_PHASE_FOR_YOU: "chosen_opponent_does_move_phase_for_you", // ヴィヴィアン: 相手がムーブフェイズを行い、到達したカードは自分の手札へ // やり直しのカギ: 手札を任意の枚数捨ててもよい。捨てた枚数分ドロー // 厳重警戒: あなたの手札が指定枚数になるように、自分で選んで捨てる // 色寄せの笛専用: これと同色の、場の表向きのカード１枚を手札に加える
  PICKUP_DISCARD_TOP: "pickup_discard_top", // 赤のはじまり専用: 捨て場の１番上のカードを手札に加える // 紅蓮の火山 ワイナウエア専用: 任意の1マスのカードを全て捨てる
  // 続き44で新設。
  PUBLIC_DRAW_THEN_DISCARD_AT_TURN_END: "public_draw_then_discard_at_turn_end", // 緑のキューブ ヴァーディアン(first-green)専用: N枚公開ドローし、ターン終了時にそれらを捨てる
  MOVE_CHOSEN_OPPONENT_ADJACENT_TO_SELF: "move_chosen_opponent_adjacent_to_self", // 結ばれの一本桜 コノハナサクヤ専用: 相手を選び、その駒をあなたの「周囲」（縦横斜めの8マス。#224）へ移動させる（「移動」扱い）
  PUBLIC_DRAW_DISABLE_HAND_EFFECTS_CONDITIONAL_DISCARD: "public_draw_disable_hand_effects_conditional_discard", // 禁断の果実 マルメゴ専用: N枚公開ドロー、それらの手札効果は今ターン使用不可、橙が混ざっていたら手札全捨て＋今ターン移動不可
  ANNOUNCE_MOVEMENT_BOOST_THIS_TURN: "announce_movement_boost_this_turn", // 紫のキューブ ディメンション専用: このターンの通常の移動が2マス一気になる（このアプリは元々移動先を制限しないため、実際には案内のみ）
  // 続き45（ユーザーがdocs/cards.mdの空欄だった効果文を補完）で新設。
  LOCK_ONE_HAND_CARD_EXCEPT_FINAL: "lock_one_hand_card_except_final", // 桃のキューブ セレナーデ専用: 手札を1枚選んでロックする（通常の色一致ルール、ただし7色目＝勝利になるロックは対象外）
  // 黒のキューブ ノワール(first-noir)専用: ノワールは「置いている」プレースホルダーとしてずっと
  // ロックエリアに残る（7色カウント外・他カードの効果の対象外）。この効果は、ノワールの置かれた
  // 色スロットへ手札のカードを1枚ロックする（そのロック札は7色カウントに入る・除去され得る）。
  // スロットに既にロック札があれば使えない（除去されて空けば再度使える）。
  LOCK_HAND_CARD_INTO_NOIR_SLOT: "lock_hand_card_into_noir_slot",
  // ── ここから 1st EDITION（続き668）。 ───────────────────────────────────────────
  // 🔴 【状況】カード5種の共通の到達効果。「このカードを場の中央に表向きで置く。」
  //   置いたあとは `situation` の効果が**全員のターン開始時に**効き続ける
  //   （card-effect-engine.js の getActiveSituationCardId / runSituationEffect）。
  PLACE_SELF_AT_BOARD_CENTER: "place_self_at_board_center",
  QUALIFYING_PLAYERS_DRAW_AND_MOVE: "qualifying_players_draw_and_move", // 貧民の行進(到達): 財力N以下の全員がドローして移動
  GIVE_HAND_CARDS_TO_CHOSEN_PLAYER: "give_hand_cards_to_chosen_player", // 財閥の威光・恋の押付け: 選んだ相手に自分の手札を渡す
  PICKUP_OWN_LOCKED_TO_HAND: "pickup_own_locked_to_hand", // ロックチェンジ: 自分のロックしているカードを手札に戻す
  MOVE_CHOSEN_PLAYER_ONE_CELL: "move_chosen_player_one_cell", // 貴族の特権(手札②): 選んだプレイヤーが1マス移動する
  STACK_ADJACENT_CARDS_ON_OWN_CELL: "stack_adjacent_cards_on_own_cell", // 食べ過ぎ(到達): 隣のカードを裏向きで自分のマスへ積む
  FLIP_SELF_FACE_DOWN: "flip_self_face_down", // 路地裏のスラム街(到達①): このカードを裏向きにする
  PICKUP_FROM_OPPONENT_GATE: "pickup_from_opponent_gate", // 苦渋の強盗(到達): 相手ゲートのカードを手札に加える
  // 旧0th・誰かの落とし物(手札): 相手を1人選び、このカード自身をその相手のゲートへ裏向きで置く。
  //   ⚠ 「あなたのゲート」へ置く道（TARGET_SELECTIONS.OWN_GATE）はあるが、**相手のゲート**は無かった。
  PLACE_SELF_AT_CHOSEN_OPPONENT_GATE: "place_self_at_chosen_opponent_gate",
  // 旧0th・仕掛けられた罠(手札): **直前に置いたマスの周囲**（斜めも含む8マス）のカードから
  //   1枚選んで捨てる。⚠ 「周囲」は斜めも含む8マス（用語集。「隣」＝前後左右の4マスとは別）。
  DISCARD_ONE_CARD_AROUND_LAST_PLACED: "discard_one_card_around_last_placed",
  // 旧0th・誰かの好きな花(到達): 相手を1人選び、**このカード自身**をその相手の手札へ渡す。
  //   ⚠ 既にある GIVE_HAND_CARDS_TO_CHOSEN_PLAYER は「手札の札を渡す」もので、
  //     **盤面に在るこのカード自身**を渡す道は無かった。
  GIVE_SELF_TO_CHOSEN_OPPONENT: "give_self_to_chosen_opponent",
  // 旧0th・いろ落ちガエル(到達): **1番少なく**ロックしている人を1人選び、これをその人の手札へ。
  GIVE_SELF_TO_FEWEST_LOCKED: "give_self_to_fewest_locked",
  // 旧0th・いろ落ちガエル(手札): 1番多くロックしている**全員**が、自分のロック1枚を選んで捨てる。
  MOST_LOCKED_EACH_DISCARD_ONE_LOCKED: "most_locked_each_discard_one_locked",
  // 旧0th・誰かの好きな花(手札): 1番多くロックしている人を1人選び、その人の**周囲**の
  //   駒のいないマスへ、これを表向きで置く。
  PLACE_SELF_AROUND_MOST_LOCKED: "place_self_around_most_locked",
  // 🔴【続き882】弱者に懐く箱猫: 1番**少なく**ロックしているプレイヤーの**隣**（前後左右の4マス）に
  //   これを**裏向き**で置く。上の PLACE_SELF_AROUND_MOST_LOCKED の裏返しだが、
  //   ⚠ あちらは「周囲（8マス）・プレイヤーのいないマス・表向き」で、**3つとも違う**。
  PLACE_SELF_ADJACENT_TO_FEWEST_LOCKED: "place_self_adjacent_to_fewest_locked",
  // 🔴【続き882】志炎を募る白塔: 「全員は、これの**直下**に自分の手札から表向きで１枚置いて、
  //   ２枚ドローしてもよい。」⚠ 「直下」＝**同じマスの、この札のすぐ下**（ユーザー判断）。
  ALL_PLAYERS_MAY_PLACE_UNDER_AND_DRAW: "all_players_may_place_under_and_draw",
  // 🔴【続き882】志炎を募る白塔: 「あなたのロックしているカードを１枚捨てるなら、これを捨てる。」
  //   ＝塔を壊す代金。壊すと下に積み上がった札が表に出る（＝到達の連鎖が動き出す）。
  MAY_DISCARD_LOCKED_TO_DISCARD_SELF: "may_discard_locked_to_discard_self",
  // 旧0th・にじいろの呪い(手札): 1番多くロックしている人を1人選び、**その人の**空いている
  //   ロックエリアへこれを表向きで置く（＝その人が上記の到達効果を得る）。
  MOST_LOCKED_GAINS_LOCK_PLACEMENT: "most_locked_gains_lock_placement",
  // 旧0th・欲しがりの吊り橋(手札): 直前に置いたマスの周囲のカードを1枚選び、**これの直下**へ置く。
  MOVE_ONE_CARD_AROUND_LAST_PLACED_UNDER_SELF: "move_one_card_around_last_placed_under_self",
  // 旧0th・フォース(手札): 相手を1人選び、**カードの置かれた任意のマス**へ移動させる。
  //   ⚠ 距離の縛りが無い（ふつうの移動は1マス）。⚠ 「移動」なので到達効果も起きる。
  MOVE_CHOSEN_OPPONENT_TO_ANY_CARD_CELL: "move_chosen_opponent_to_any_card_cell",
  // 旧0th・なないろのあめ(到達): **カードのない**すべてのマスに山札から1枚ずつ裏向きで置く。
  //   ⚠ 「何もないマス」（駒も不可）ではない——**カードが無ければ駒が居ても置ける**。
  PLACE_DECK_CARDS_AT_ALL_CARDLESS_CELLS: "place_deck_cards_at_all_cardless_cells",
  // 旧0th・なないろのあめ(手札): 縦または横の1列（7マス）を選び、その列に1枚ずつ置く。
  PLACE_DECK_CARDS_ALONG_CHOSEN_LINE: "place_deck_cards_along_chosen_line",
  // 旧0th・予言者の技(手札): 色をN色宣言→山札から1枚公開→宣言色なら繰り返す。
  //   ⚠ 鑑定士の技（盤面の裏向きをオープン）と骨組みは同じ。違いは**山札から公開**すること。
  DECLARE_AND_PUBLIC_DRAW_REPEAT: "declare_and_public_draw_repeat",
  // 旧0th・強欲なパレット(手札): 相手全員が「宣言色を1枚渡す」か「3枚捨てる」を**自分で**選ぶ。
  OPPONENTS_CHOOSE_GIVE_COLOR_OR_DISCARD: "opponents_choose_give_color_or_discard",
  STEAL_LOCKED_FROM_MOST_LOCKED: "steal_locked_from_most_locked", // 苦渋の強盗(手札): 1番多くロックしている人のロック札を1枚奪う
  STEAL_RANDOM_AND_GIVE_SELF: "steal_random_and_give_self", // 裏貴族の賄賂(到達): 無作為に1枚奪い、これを相手の手札へ
  BRIBE_ON_LOCK_DECLARE: "bribe_on_lock_declare", // 裏貴族の賄賂(手札): ロック宣言に割り込み、その札を奪って1枚渡す
  GIVE_SELF_TO_EXTREME_WEALTH: "give_self_to_extreme_wealth", // 大富豪の気紛れ(到達): 財力が1番多い人へこれを渡す
  ALL_OPPONENTS_DISCARD_LOCKED_AND_DRAW: "all_opponents_discard_locked_and_draw", // 大富豪の気紛れ(手札)
  EQUALIZE_HAND_SIZES: "equalize_hand_sizes", // ドゥエンの革命(到達): 1番多い人が捨て、1番少ない人が引く
  ALL_PLAYERS_DISCARD_TO_FEWEST: "all_players_discard_to_fewest", // 偉大なる大号令: 全員が1番少ない人の枚数まで捨てる
  PLACE_DECK_CARDS_AROUND_CENTER: "place_deck_cards_around_center", // 偉大なる大号令: 中央の周囲8マスに山札から置く
  ALL_PLAYERS_MOVE_TO_CENTER_ADJACENT: "all_players_move_to_center_adjacent", // 偉大なる大号令: 全員が中央の上下左右へ
  PICKUP_ALL_AT_CHOSEN_CELL_TO_HAND: "pickup_all_at_chosen_cell_to_hand", // 愚直な欲求(E橙): 任意の1マスのカードを全部手札へ
  WEALTH_BONUS_FOR_ALL_UNTIL_NEXT_TURN: "wealth_bonus_for_all_until_next_turn", // 富豪の教え(E黄): 全員の財力を1多く
  SWAP_ENTIRE_HAND_WITH_CHOSEN: "swap_entire_hand_with_chosen", // カオスチェンジ(E紫): 相手と手札を全部交換

  // --- 0thリメイクの限定カード（志炎者7枚・続き781）-------------------------------
  // 🔴 7枚とも**同じ骨**（色だけ違う）なので、動詞も7枚で共有する。
  //   到達: 「相手全員は、自分の手札から◯のカードを１枚捨て、２枚ドローしてもよい。
  //          １人以上がそうしたなら、〈効果〉。」
  //   手札: 「以下の効果のうち１つ得る。・〈小〉 ・【志炎】〈大〉」
  OPPONENTS_MAY_DISCARD_COLOR_AND_DRAW: "opponents_may_discard_color_and_draw", // 志炎者(到達の前半)
  DISCARD_ALL_AT_CHOSEN_CELLS: "discard_all_at_chosen_cells", // 志炎者 赤: 任意のNマスのカードをすべて捨てる
  MOVE_FACEDOWN_CARDS_TO_OTHER_CELLS: "move_facedown_cards_to_other_cells", // 志炎者 緑: 裏向きのカードを裏向きのまま別のマスへ
  // --- 旧0th EDITION（続き789）-----------------------------------------------
  FLIP_AT_FIXED_CELLS_ONE_BY_ONE: "flip_at_fixed_cells_one_by_one", // 情報開示●: 決まったマスから1つずつ選んでオープン
  ALL_OPPONENTS_DISCARD_HAND: "all_opponents_discard_hand", // 志炎者 青: 相手全員が手札を捨てる（N枚／M枚になるように）
};

// 効果の主語（誰が対象か）。
export const TARGETS = {
  SELF: "self",
  ALL_OPPONENTS: "all_opponents",
  ALL_PLAYERS: "all_players", // なないろの巨光専用: 自分を含む参加者全員
};

// カードを置くマスの選び方。「choose」はプレイヤーが実際にマスを選ぶ（UIでの対象選択が
// 必要）、「sameAs」は同じ効果内の別のアクションで選んだマスをそのまま指す
// （収穫と種まきの「拾ったマスに置き直す」を表現するために必要になった）。
export const TARGET_SELECTIONS = {
  CHOOSE: "choose",
  SAME_AS: "same_as",
  // 増殖する樹々専用: プレイヤーが選ぶのではなく、範囲内の該当マス全てが自動的に対象になる
  // （destination.withinCellsと組み合わせて使う）。
  ALL_WITHIN_RANGE: "all_within_range",
  // 黒の契約の烙印専用: 自分のロックエリアの空いているスロット（通常のロックと違い色を
  // 問わない）から選ぶ。
  OWN_EMPTY_LOCK_SLOTS: "own_empty_lock_slots",
  // 0th拡張（ゲートチャージ）専用: 「あなたのゲート」。選ぶ余地が無いので候補を出さない。
  OWN_GATE: "own_gate",
};

// --- パイロットカード5枚 --------------------------------------------------------------
// cardIdはcards-data.jsの実際のidと一致させてある（将来ここを正規の効果データ置き場に
// 昇格させる時、getCardDefinition()の結果とこのファイルをcardId経由で突き合わせられる
// ようにするため）。
// 0th拡張・色寄せの笛（7色）の2択。**到達効果と手札効果が同じ内容**（手札効果の印字は
// 「上記の到達効果を得る。」）なので、片方だけ直してズレないよう**同じ配列を両方から参照する**。
// ⚠ 中身は書き換えない（7枚が同じ配列を共有しているため）。
// 善処の原則: 選べない選択肢は isArrivalOptionUsable / isHandEffectOptionUsable が落とす
//   （同色の表向きが場に無い／裏向きのカードが場に無い）。両方だめなら不発。
// 0th拡張・厳重警戒の2択（到達効果）。
// 🔴 ②は「移動先のカードはオープンしない」＝**到達しない**。noArrival で ctx.arrivedAt を
//   立てないようにしてある（立てると呼び出し元が移動先の到達処理＝自動オープンまでやる）。
const EX0_STRICT_WATCH_OPTIONS = [
  {
    id: "ex0-strict-discard-to-1",
    labelKey: "cef.opt.ex0StrictDiscardTo1",
    // 手札が1枚以下なら捨てるものが無い＝選べない（善処の原則）。
    // ⓘ 到達効果の時点では、このカード自身はまだ盤面にあるので手札に数えない。
    requiresMinHandSize: 2,
    actions: [{ verb: VERBS.DISCARD_OWN_HAND_DOWN_TO, keep: 1 }],
  },
  {
    id: "ex0-strict-gate",
    labelKey: "cef.opt.ex0StrictGate",
    requiresNotAtOwnGate: true,
    actions: [{ verb: VERBS.FORCED_MOVE_TO_OWN_GATE, noArrival: true }],
  },
];

const EX0_FLUTE_OPTIONS = [
  {
    id: "ex0-flute-pickup",
    labelKey: "cef.opt.ex0FlutePickup",
    requiresFaceUpSameColorOnBoard: true,
    actions: [{ verb: VERBS.PICKUP_FACEUP_SAME_COLOR_TO_HAND }],
  },
  {
    id: "ex0-flute-flip",
    labelKey: "cef.opt.ex0FluteFlip",
    requiresFaceDownCardOnBoard: true,
    // withinCells を渡さない＝場（49マス）全体。optional: false＝「してもよい」ではなく必ず1枚。
    actions: [{ verb: VERBS.FLIP_UP_TO_N_WITHIN_RANGE, maxCount: 1, optional: false }],
  },
];

export const CARD_EFFECTS = {
  // 1. ゴメンナサイッ！（紫、通常カード） 到達効果: 「１マス移動する。」
  // 手札効果は「【追色１】相手が最後のロックを宣言した時に使える。相手のロックしている
  // １枚をあなたの手札に加える。」（訂正: 以前このコメントは「あなたへのロック・接触の
  // 宣言時に使える。それを無効にする。」と書いていたが、これはdocs/cards.mdの実際の
  // 文言と食い違う誤りだった）。相手の新しいロック自体はこの効果の処理後にそのまま
  // 成立する（手札効果補足参照）——つまり「無効化」ではなく「相手が既に持っている
  // ロックを1枚横取りする」効果で、新しいロックが成立しても結局7色揃わなくなる、
  // という間接的な牽制。ロック承認フローへの割り込みが必要な特殊な発動条件のため、
  // 通常のhandEffect（Hand Phaseの自己申告で使う一般的な仕組み）としては表現せず、
  // main.jsのfindGomennasaiEligibility/useGomennasaiOnFinalLockに直接実装した
  // （続き64）。handEffectデータを持たないため、ユーザー報告「ハンドフェイズで
  // 通常はトーンダウンさせるべき」への対応で、hasHandEffectData前提のトーンダウン
  // 判定（main.js）とは別に、常に反応時専用（Hand Phaseの自己申告では絶対に
  // 使えない）と明示するフラグを立てる。
  "purple-sorry": {
    handEffectReactiveOnly: true,
    arrival: {
      actions: [{ verb: VERBS.MOVE, count: 1 }],
    },
  },

  // 2. 奇跡の森 マンズウッド（緑、エターナルカード） 手札効果: 「【追色１】１枚ドロー。」
  "eternal-green": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      actions: [{ verb: VERBS.DRAW, count: 1, target: TARGETS.SELF }],
    },
  },

  // 3. ジャンプ台（赤、通常カード）
  // 到達効果: 「これはあなたの手札に加えない。２マス先に一気に移動する。」
  // ユーザー指摘: 「一気に」は言い回しではなく実際の挙動を変える条件。atOnce:falseだと
  // 「1マス移動して到達判定→もう1マス移動して到達判定」を2回繰り返す（各ステップで
  // 通常の移動ルール＝移動先にカードが必要、が適用される）。atOnce:trueだと中間マスの
  // カード・駒の有無を問わず最終着地点まで直接ワープし、到達判定も最終着地点でのみ
  // 発生する（ノート「１マス目のカードや相手の駒等の有無は関係ない」の通り）。
  // 手札効果: 「これをゲート以外の任意のマスに表向きで置く。」
  "red-jump-pad": {
    arrival: {
      // 既定動作（効果処理後にこのカード自身を手札に加える）を明示的に上書きする。
      addsCardToHandAfter: false,
      // 🔴【続き947】ここに在った `sound: "jump"` は **main.js の `PIECE_MOVE_STYLES` へ移した**。
      //   ユーザー要望「ジャンプ台で移動するときに専用の効果音を使ってください」は**そのまま守られる**
      //   ——2マス一気に動く＝移動の段階が `jump` になるので、同じ音が同じ瞬間に鳴る。
      //   ⚠ 移した理由は**二重に鳴るのを避けるため**。`moveAndSyncForEffect` は
      //     `action.sound` を鳴らした**すぐ後に** `playPieceMoveAnimation` を呼ぶので、
      //     両方に音を持たせると同じ音が2回鳴る。
      //   ⚠ あわせて、**他の跳躍**（試練の儀式・コノハナサクヤ・ゴメンナサイ等）にも同じ音が付いた
      //     ——それまで音を持っていたのはこの札だけだった。
      //   ⓘ `sound` の仕組み自体は engine に残っている（card-effect-engine.js の VERBS.MOVE）。
      //     移動の段階と関係ない音を鳴らしたい札が出てきたら、また使える。
      actions: [{ verb: VERBS.MOVE, count: 2, atOnce: true }],
    },
    handEffect: {
      // このカード自身が「置かれる」対象になるため、通常の手札効果のデフォルト
      // 「効果発動時にこのカードを捨てる」の対象外にする（なないろの欠片の
      // 「２枚をロックする」選択肢と同じ考え方）。
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          destination: { selection: TARGET_SELECTIONS.CHOOSE, excludeGates: true },
        },
      ],
    },
  },

  // カウンターロック（赤、通常カード） 到達効果: 「１番少なくロックしているなら
  // １枚ドロー。」（補足: 「１番少なくロックしている」＝ロックしている枚数が
  // 参加者の中で１番少ないこと。同率首位も対象に含む一般的な解釈）。
  // 手札効果（「あなたへの接触の宣言時に使える。その接触を無効にする。あなたの
  // 手札を１枚ロックしてもよい。」）は、接触の承認/拒否フロー自体への割り込みが
  // 必要な別種の発動条件のため、通常のhandEffect（Hand Phaseの自己申告で使う
  // 一般的な仕組み）としては表現せず、ゴメンナサイッ！のfindGomennasaiEligibility/
  // useGomennasaiOnFinalLockと同じパターンでmain.jsのfindCounterLockToken/
  // useCounterLockOnContact/checkCounterLockAutoApprovalに直接実装した（続き89）。
  // ゴメンナサイッ！と同じ理由でhandEffectReactiveOnlyを立てる（Hand Phaseの
  // トーンダウン対応）。
  "red-counter-lock": {
    handEffectReactiveOnly: true,
    arrival: {
      actions: [{ verb: VERBS.DRAW_IF_FEWEST_LOCKED }],
    },
  },

  // プレゼント（桃、通常カード） 到達効果: 「１番少なくロックしている全員は、
  // １枚ドロー。」カウンターロックと違い、効果の使用者だけでなく「該当する
  // 全員」がそれぞれドローする（DRAW_ALL_FEWEST_LOCKED）。
  // 手札効果（「これを相手の隣に裏向きで置く。１枚ドロー。」）は「相手を選ぶ→隣接する
  // 空きマスを選ぶ」という新しい対象選択の組み合わせが必要なため今回は対象外。
  "pink-present": {
    arrival: {
      actions: [{ verb: VERBS.DRAW_ALL_FEWEST_LOCKED }],
    },
    // 手札効果: 「これを相手の隣に裏向きで置く。１枚ドロー。」相手を選び、その隣接
    // マスへこのカード自身を置く（このカード自身が「置かれる」対象になるため
    // keepsCardOnUse）。
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        { verb: VERBS.PLACE_SELF_ADJACENT_TO_CHOSEN_OPPONENT },
        { verb: VERBS.DRAW, count: 1, target: TARGETS.SELF },
      ],
    },
  },

  // 白の意思の覚醒（白、通常カード） 到達効果: 「場の全ての表向きのカードを
  // 捨てる。」（補足: カードの下にある表向きのカードは対象外＝１番上の原則、
  // つまり元々「場」＝盤面マスの一番上のカードしか意味を持たないため、対象は
  // 単純に「盤面マスにある表向きカード全部」でよい）。
  "white-awakening": {
    arrival: {
      actions: [{ verb: VERBS.DISCARD_ALL_FACEUP_ON_BOARD }],
    },
    // 手札効果: 「場の全ての表向きのカードの上に山札から１枚ずつ裏向きで置く。」
    handEffect: {
      actions: [{ verb: VERBS.PLACE_DECK_CARD_ON_ALL_FACEUP_CELLS }],
    },
  },

  // 増殖する樹々（緑、通常カード） 到達効果: 「２マス以内の何もない全てのマスに
  // 山札からカードを１枚ずつ裏向きで置く。」プレイヤーが選ぶのではなく、範囲内の
  // 該当マス全てが自動的に対象になる（destination.selection: ALL_WITHIN_RANGE）。
  "green-growing-trees": {
    arrival: {
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "deck",
          faceUp: false,
          destination: { selection: TARGET_SELECTIONS.ALL_WITHIN_RANGE, withinCells: 2 },
        },
      ],
    },
    // 手札効果: 「任意の３マスに山札から１枚ずつ裏向きで置く。」既存のPLACE_CARD
    // （source:"deck"・CHOOSE・count:3）をそのまま使う（続き89、ユーザーが
    // カード効果テキスト.txt/docs/cards.mdをこの生成文の語順に合わせて修正済み。
    // 続き25で決めた「生成文の語順統一を優先」の通り、生成側は変更していない）。
    handEffect: {
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          count: 3,
          source: "deck",
          faceUp: false,
          destination: { selection: TARGET_SELECTIONS.CHOOSE },
        },
      ],
    },
  },

  // なないろの巨光（白、通常カード） 到達効果: 「全員、３枚ドロー。これを
  // 捨てる。」既定動作（処理後に手札へ加える）を上書きし、代わりに捨てる
  // （DISCARD_SELF）。
  "white-radiance": {
    arrival: {
      addsCardToHandAfter: false,
      actions: [
        { verb: VERBS.DRAW, count: 3, target: TARGETS.ALL_PLAYERS },
        { verb: VERBS.DISCARD_SELF },
      ],
    },
    // 手札効果: 「全員、３枚ドロー。このフェイズを終了する。」到達効果と違い自分自身は
    // 捨てない（手札効果の既定「使用時にこのカードを捨てる」がそのまま適用される）。
    handEffect: {
      actions: [
        { verb: VERBS.DRAW, count: 3, target: TARGETS.ALL_PLAYERS },
        { verb: VERBS.END_CURRENT_PHASE },
      ],
    },
  },

  // 色落ちキャット（黒、通常カード） 到達効果: 「これを捨てる。全員、手札を全て
  // 捨て、１枚ドロー。」なないろの巨光と同じ「捨てる」。以前は巨光側が
  // 「このカードを」だったのでselfLabelで上書きしていたが、2026-11-01（続き647）に
  // 両方「これを」へ揃えたので既定のままでよい。
  "black-faded-cat": {
    arrival: {
      addsCardToHandAfter: false,
      actions: [
        { verb: VERBS.DISCARD_SELF },
        { verb: VERBS.ALL_PLAYERS_DISCARD_HAND_AND_DRAW, count: 1 },
      ],
    },
    // 手札効果（2026-08-18ユーザーが効果変更）: 「あなたのロックしているカードを任意の枚数
    // 捨てる。捨てたカード１枚に付き３枚ドロー。このフェイズを終了する。」
    handEffect: {
      actions: [
        { verb: VERBS.DISCARD_ANY_OWN_LOCKED_DRAW_PER, drawPer: 3 },
        { verb: VERBS.END_CURRENT_PHASE },
      ],
    },
  },

  // 黒の契約の烙印（黒、通常カード） 到達効果: 「あなたの空いているロックエリアに、
  // これを表向きで置く。」（補足: 「置く」であって「ロックした」扱いにはならない
  // ため、通常のロックの色制限は関係なく空いていればどの色のスロットでもよい）。
  // ★（あなたのロックフェイズにロックしないなら〜）・■（これを任意のマスに裏向きで
  // 置く）は基本効果・手札効果の話で、いずれも今回のスコープ外。
  "black-contract-brand": {
    arrival: {
      addsCardToHandAfter: false,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          destination: { selection: TARGET_SELECTIONS.OWN_EMPTY_LOCK_SLOTS },
        },
      ],
    },
    // 手札効果: 「これを任意のマスに裏向きで置く。」ジャンプ台の手札効果と同じ
    // PLACE_CARD(source:"self")パターン（ゲート除外は無い・裏向き指定のみ違う）。
    // このカード自身が「置かれる」対象になるため、既定の「使用時にこのカードを
    // 捨てる」の対象外にする（keepsCardOnUse）。
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: false,
          destination: { selection: TARGET_SELECTIONS.CHOOSE },
        },
      ],
    },
  },

  // 4. 収穫と種まき（橙、通常カード）
  // 到達効果: 「任意の１マスの１枚をあなたの手札に加える。そのマスに手札から１枚
  // 裏向きで置く。」／手札効果: 「上記の到達効果を得る。」（docs/cards.md、
  // コスト無し）。ユーザー報告「手札からドラッグしても使用宣言がかからず、場に
  // 裏向きで置かれてしまう」の原因: handEffectデータ自体が無く、main.js側の
  // hasHandEffectData判定が常にfalseを返すため、ドラッグ時の自動処理割り込み
  // （runAutoHandEffect）に一切乗らず、通常の手札→盤面への配置にフォールスルー
  // していた。試練の儀式・マスチェンジ等と同じinheritsArrivalパターンで、
  // コスト無しでそのままarrivalと同じactionsを実行するhandEffectを追加する。
  "orange-harvest-sow": {
    arrival: {
      actions: [
        {
          verb: VERBS.PICKUP_TO_HAND,
          count: 1,
          target: { zone: "cell", selection: TARGET_SELECTIONS.CHOOSE, count: 1, saveAs: "chosenCell" },
        },
        {
          verb: VERBS.PLACE_CARD,
          count: 1,
          source: "hand",
          faceUp: false,
          destination: { zone: "cell", selection: TARGET_SELECTIONS.SAME_AS, ref: "chosenCell" },
        },
      ],
    },
    handEffect: {
      inheritsArrival: true,
      actions: [
        {
          verb: VERBS.PICKUP_TO_HAND,
          count: 1,
          target: { zone: "cell", selection: TARGET_SELECTIONS.CHOOSE, count: 1, saveAs: "chosenCell" },
        },
        {
          verb: VERBS.PLACE_CARD,
          count: 1,
          source: "hand",
          faceUp: false,
          destination: { zone: "cell", selection: TARGET_SELECTIONS.SAME_AS, ref: "chosenCell" },
        },
      ],
    },
  },

  // 5. 黄金の宮殿 ドムス・ネロ（黄、エターナルカード）
  // 手札効果: 「【追色１】２枚ドロー。相手全員は１枚ドロー。この効果は１ターンに
  // １度のみ得られる。」
  "eternal-yellow": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      usageLimit: { per: "turn", count: 1 },
      actions: [
        { verb: VERBS.DRAW, count: 2, target: TARGETS.SELF },
        { verb: VERBS.DRAW, count: 1, target: TARGETS.ALL_OPPONENTS },
      ],
    },
  },

  // 手品師の技 -スリカエ-（黄、通常カード）
  // 到達効果: 「相手１人の手札から無作為に１枚、あなたの手札に加える。あなたの手札から
  // １枚、その相手の手札に加える。」
  // 手札効果: 「上記の到達効果を得る。」——コスト無し。
  // ユーザー要望（続き87）「一旦『スリカエ』の手札効果を『この効果はいつでも使える。
  // 上記の到達効果を得る。』から『上記の到達効果を得る。』に変更します。
  // そうすると事実上『いつでも使える』カードはなくなりますが、今後、そういった
  // カードが出てくるし、スリカエをまたいつでも使えるカードにする場合があるので
  // 『いつでも使える』ギミック自体は削除しないでください」への対応。usableAnytime:
  // trueをこのカードから外しただけで、他の手札効果と同じ「ハンドフェイズ中のみ」に
  // 戻る（生成テキストからも「この効果はいつでも使える。」が自動的に消える、
  // card-effects.jsのgenerateEffectText参照）。usableAnytime自体の仕組み
  // （main.js/card-effect-engine.js/online.jsのfireAnytimeCheckpoint等）は
  // 一切削除していない——将来別のカードに`usableAnytime: true`を付ければそのまま
  // 使える。
  "yellow-sleight-of-hand": {
    arrival: {
      actions: [{ verb: VERBS.SWAP_RANDOM_HAND_CARD }],
    },
    handEffect: {
      // inheritsArrival: 到達効果と全く同じactionsを実行するが、生成テキストは
      // 「上記の到達効果を得る。」になる（docs/cards.md参照）。
      inheritsArrival: true,
      actions: [{ verb: VERBS.SWAP_RANDOM_HAND_CARD }],
    },
  },

  // 6. なないろの欠片（虹、通常カード） 手札効果: 「以下の効果のうち１つ得る。
  // ・１枚ドロー。・これを含めた「なないろの欠片」が２枚、あなたの手札にある時に
  // 使える。その２枚を任意の１箇所にロックする。２枚ドロー。」
  // ユーザー要望「手札効果は２つあります。効果選択モーダルを出してください。
  // 使用できない方はグレー表示。」への対応で、両方の選択肢をDSL化した
  // （handEffectOptions、複数選択肢を持つ手札効果の最初の例）。
  "rainbow-shard": {
    // 到達効果: 「到達効果はない。」（docs/cards.md）。actions:[]にすることで
    // runArrivalEffect()自体は動く（＝自己申告モーダルを出さず自動処理される）が
    // 何も実行せず、既定動作（このカード自身を手札に加える）だけが起きる。
    arrival: { actions: [] },
    handEffectOptions: [
      { id: "draw", labelKey: "cef.opt.draw1", actions: [{ verb: VERBS.DRAW, count: 1, target: TARGETS.SELF }] },
      {
        id: "lock-pair",
        labelKey: "cef.opt.lockPair",
        // これを含めた「なないろの欠片」が2枚、手札にある時だけ選べる。
        requiresPairInHand: true,
        // このカード自身が「ロックされる2枚」の1枚になるため、通常の手札効果の
        // デフォルト「効果発動時にこのカードを捨てる」の対象外にする
        // （docs/cards.md: 効果発動時の処遇は選択肢ごとに違う）。
        keepsCardOnUse: true,
        actions: [{ verb: VERBS.LOCK_PAIR }, { verb: VERBS.DRAW, count: 2, target: TARGETS.SELF }],
      },
    ],
  },

  // 7. 終わりなき化学 ゲンテクニーク（紫、エターナルカード） 手札効果:
  // 「【追色１】任意の１マスの１枚をあなたの手札に加える。そのマスに山札から
  // １枚裏向きで置く。」——収穫と種まきと同じ「拾う→同じマスに置き直す」の形だが、
  // 置き直す方の出どころが手札ではなく山札。
  "eternal-purple": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      actions: [
        {
          verb: VERBS.PICKUP_TO_HAND,
          count: 1,
          target: { zone: "cell", selection: TARGET_SELECTIONS.CHOOSE, count: 1, saveAs: "chosenCell" },
        },
        {
          verb: VERBS.PLACE_CARD,
          count: 1,
          source: "deck",
          faceUp: false,
          destination: { zone: "cell", selection: TARGET_SELECTIONS.SAME_AS, ref: "chosenCell" },
        },
      ],
    },
  },

  // 8. 月下の漂流船 プリドゥエン（青、エターナルカード） 手札効果:
  // 「【追色１】任意の２マスに山札から１枚ずつ裏向きで置く。」
  "eternal-blue": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          count: 2,
          source: "deck",
          faceUp: false,
          destination: { zone: "cell", selection: TARGET_SELECTIONS.CHOOSE },
        },
      ],
    },
  },

  // 9. マスチェンジ（橙、通常カード） 到達効果: 「３マス以内の相手のいる場所と
  // あなたのいる場所を入れ替える。相手はこれの到達効果を得ない。」／
  // 手札効果: 「【追色１】上記の到達効果を得る。」——同じ入れ替え効果を
  // 到達・手札の両方から呼べるよう、アクション自体を共有する。
  // 「入れ替える」は「移動」ではないため、入れ替え先のカードはオープンせず
  // 到達判定も連鎖しない（docs/cards.md 到達効果補足）。
  "orange-mass-change": {
    arrival: {
      actions: [{ verb: VERBS.SWAP_POSITION, count: 3 }],
    },
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      // inheritsArrival: 実際の実行はarrivalと同じactionsをそのまま使うが、
      // 生成テキストは「上記の到達効果を得る。」という参照文になる
      // （docs/cards.md、renderAction()参照）。
      inheritsArrival: true,
      actions: [{ verb: VERBS.SWAP_POSITION, count: 3 }],
    },
  },

  // 10. 橙のキューブ ハーベスト（橙、ファーストカード） 手札効果:
  // 「【追色１】２マス以内の１枚をあなたの手札に加える。」
  // cardIdはcards-data.js（FIRST_CARDS）の実際のid「first-orange」に合わせる
  // （「色-first」ではなく「first-色」——main.js側のクリック判定
  // (cardId?.startsWith("first-"))もこの命名規則に依存している）。
  "first-orange": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      actions: [
        {
          verb: VERBS.PICKUP_TO_HAND,
          count: 1,
          withinCells: 2,
          target: { zone: "cell", selection: TARGET_SELECTIONS.CHOOSE, count: 1 },
        },
      ],
    },
  },

  // 赤のキューブ フェニックス（赤、ファーストカード） 手札効果:
  // 「【追色１】捨て場の１番上から２番目のカードをあなたの手札に加える。」
  "first-red": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      actions: [{ verb: VERBS.PICKUP_DISCARD_SECOND_FROM_TOP }],
    },
  },

  // 黄のキューブ サフラン（黄、ファーストカード） 手札効果:
  // 「【追色１】２マス以内のカードを４枚までオープンしてもよい。」
  "first-yellow": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      actions: [{ verb: VERBS.FLIP_UP_TO_N_WITHIN_RANGE, withinCells: 2, maxCount: 4 }],
    },
  },

  // 青のキューブ セレスティア（青、ファーストカード） 手札効果:
  // 「【追色１】手札が２枚以上ある相手全員の手札から、無作為に１枚ずつ選び、
  // それらを捨てる。」
  "first-blue": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      actions: [{ verb: VERBS.DISCARD_RANDOM_FROM_QUALIFYING_OPPONENTS, minHandSize: 2 }],
    },
  },

  // 紅蓮の火山 ワイナウエア（赤、エターナルカード） 手札効果:
  // 「《紅色の雨》：【追色１】任意の１マスのカードをすべて捨てる。」
  "eternal-red": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      actions: [{ verb: VERBS.DISCARD_ALL_AT_CHOSEN_CELL }],
    },
  },

  // 緑のキューブ ヴァーディアン（緑、ファーストカード） 手札効果:
  // 【2026-09-28】この効果は元々「奇跡の森 マンズウッド」用に作られたが、マンズウッド
  // （eternal-green）の効果は「【追色１】１枚ドロー。」に変わっており、いまこの動詞を使うのは
  // **このヴァーディアンだけ**。コメントが「マンズウッド専用」のまま残っていて実際に読み違えた。
  // 「【追色１】２枚ドローして、それらをすべて公開する。ターン終了時、それらを
  // 捨てる。この効果は１ターンに１度のみ得られる。」
  "first-green": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      usageLimit: { per: "turn", count: 1 },
      actions: [{ verb: VERBS.PUBLIC_DRAW_THEN_DISCARD_AT_TURN_END, count: 2 }],
    },
  },

  // 結ばれの一本桜 コノハナサクヤ（桃、エターナルカード） 手札効果:
  // 「《恋の訪れ》：【追色１】相手をあなたの周囲へ移動する。このターンあなたは
  // 接触できない。」
  "eternal-pink": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      actions: [{ verb: VERBS.MOVE_CHOSEN_OPPONENT_ADJACENT_TO_SELF }],
    },
  },

  // 禁断の果実 マルメゴ（橙、エターナルカード） 手札効果:
  // 「《果実の提案》：【追色１】４枚ドロー。それらを公開する。それらの手札効果は
  // このターン使うことができない。その中に橙のカードがあったなら、あなたの手札を
  // すべて捨て、あなたはこのターン移動できない。」
  "eternal-orange": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      actions: [{ verb: VERBS.PUBLIC_DRAW_DISABLE_HAND_EFFECTS_CONDITIONAL_DISCARD, count: 4 }],
    },
  },

  // 紫のキューブ ディメンション（紫、ファーストカード） 手札効果:
  // 「【追色１】このターンの通常の移動は２マス先に一気に移動する。」続き44時点では
  // docs/cards.mdに追色コストの記載が無く、コスト無しとして実装していたが、ユーザーが
  // docs/cards.mdを追色コストありに修正（2026-07-27）。このアプリはそもそもムーブ
  // フェイズの移動先を制限していない（Phase 1方針「ルール適用は一切しない」、ドラッグで
  // 盤面のどこへでも置ける）ため、実際に「２マス先まで動けるようにする」ための制限
  // 緩和処理は元から不要——この手札効果は自己申告の案内として扱う（コストの支払い
  // 自体は他のファーストカードと同じ通常の追色フローで行われる）。
  "first-purple": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      actions: [{ verb: VERBS.ANNOUNCE_MOVEMENT_BOOST_THIS_TURN, atOnce: true }],
    },
  },

  // 桃のキューブ セレナーデ（桃、ファーストカード） 手札効果:
  // 「【追色１】あなたの手札を１枚ロックする、ただし最後のロックはできない。
  // この効果は１ターンに１度のみ得られる。」（ユーザーがdocs/cards.mdの空欄
  // だった効果文を補完、2026-07-27）
  // ユーザー指摘「善処の原則は発動宣言時に適用される——最後のロックしか候補が
  // 無いなら、コストを払う前の発動宣言自体ができない」への対応で
  // requiresLockableCardAvailable:trueを付け、isHandEffectOptionUsableの時点で
  // 弾かれるようにしてある。
  "first-pink": {
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      usageLimit: { per: "turn", count: 1 },
      requiresLockableCardAvailable: true,
      actions: [{ verb: VERBS.LOCK_ONE_HAND_CARD_EXCEPT_FINAL }],
    },
  },

  // 黒のキューブ ノワール（黒、エイドス物語戦専用のファーストカード）。ユーザー要望2026-08-15。
  // ノワール自身は開始時からエイドスのロックエリアに「置いている」プレースホルダーとしてずっと
  // 残る（7色カウント外・他カードの効果の対象外）。手札効果「これの置かれた色のロック
  // エリアにカードを１枚ロックする。そうしたなら、１枚ドローし、１マス移動する。」＝ノワールの
  // 置かれた色スロットへ手札のカードを1枚ロック（LOCK_HAND_CARD_INTO_NOIR_SLOT）→1枚ドロー→
  // 1マス移動。ロック札は7色カウントに入り、他効果で除去され得る。除去されてスロットが空けば
  // 再度使える（ユーザー補足: セブンではロックカードがなくなる場合がある）。追色コスト無し。
  // ロックエリアに置かれていても使える（idが"first-"始まりでis-usable-while-lockedの対象）。
  "first-noir": {
    handEffect: {
      // 🔴【#895・続き909】印字は「カードを１枚ロックする。**そうしたなら**、１枚ドローし、
      //   １マス移動する。」＝ドローと移動は**ロックできた時だけ**。それまで条件が無かったので、
      //   スロットが既に埋まっている・その色の手札が無い・選ぶのをやめた——どの場合でも
      //   **ただで1枚引いて1マス動けた**（毎ターン使えるので効きが大きい）。
      actions: [
        { verb: VERBS.LOCK_HAND_CARD_INTO_NOIR_SLOT },
        //   ⚠ 印は**ドローの側だけ**でよい（engine は break するので、移動もまとめて止まる）。
        { verb: VERBS.DRAW, count: 1, target: TARGETS.SELF, stopIfPreviousFailed: true },
        { verb: VERBS.MOVE, count: 1 },
      ],
    },
  },

  // 選べる罠（青、通常カード） 到達効果: 「以下の効果のうち１つ得る。・あなたの手札を
  // 半分捨てる。・あなたのゲートに強制移動する。・あなたのロックしているカードを1枚
  // 捨てる。」なないろの欠片のhandEffectOptionsと同じ「複数選択肢から1つ」の考え方だが、
  // こちらは手札効果ではなく到達効果自身の選択のため、専用の`arrivalOptions`という
  // 別のトップレベルキーで表現する（`arrival`とは排他、runArrivalEffect側で分岐する）。
  // 善処の原則（docs/cards.md補足）で各選択肢に条件があり、選べる選択肢が1つも無い
  // 場合は不発（続き26で実装したannounceFizzle経由でプレイヤーに伝わる）。
  "blue-choosable-trap": {
    arrivalOptions: [
      {
        id: "discard-half-hand",
        labelKey: "cef.opt.discardHalf",
        // 手札枚数が１枚以下のときは選べない（docs/cards.md補足）。
        requiresMinHandSize: 2,
        actions: [{ verb: VERBS.DISCARD_HALF_HAND }],
      },
      {
        id: "forced-move-to-own-gate",
        labelKey: "cef.opt.forcedGate",
        // 自分のゲートにいるときは選べない（docs/cards.md補足）。
        requiresNotAtOwnGate: true,
        actions: [{ verb: VERBS.FORCED_MOVE_TO_OWN_GATE }],
      },
      {
        id: "discard-one-locked-card",
        labelKey: "cef.opt.discardLock",
        // 捨てれるロックカードが無いときは選べない（docs/cards.md補足）。
        requiresHasLockedCard: true,
        actions: [{ verb: VERBS.DISCARD_ONE_LOCKED_CARD }],
      },
    ],
    // 手札効果: 「これを任意のマスに裏向きで置く。」黒の契約の烙印・パーティーと同じ
    // PLACE_CARD(source:"self")パターン。以前は印字が「このカードを」だったので selfLabel で
    // 上書きしていたが、2026-09-24 に印刷カードどおり「これを」へ揃えたので既定のままでよい。
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: false,
          destination: { selection: TARGET_SELECTIONS.CHOOSE },
        },
      ],
    },
  },

  // ザ・ギャンブル（黄、通常カード） 到達効果: 「２色以上、色を宣言する。その色の種類の
  // 数分ドローし公開する。それらの中に宣言色があるなら、あなたの手札を全て捨てる。」
  // 「ドロー」＝「山札から手札に加える」ため、この効果でドローしたカードも「手札を
  // 全て捨てる」の対象（docs/cards.md補足）——実装上は、ドローを「公開ドロー」
  // （state.jsの既存publicDrawゾーン、手札シャッフル/ターン終了まで手札に合流しない
  // 表向き専用ゾーン）として行い、DISCARD_HAND_IF_REVEALED_MATCHES_DECLAREDが
  // 手札＋公開ドロー分の両方をまとめて対象にすることで、この補足を素直に満たす。
  "yellow-gamble": {
    arrival: {
      actions: [
        { verb: VERBS.DECLARE_COLORS, minCount: 2 },
        { verb: VERBS.PUBLIC_DRAW_MATCHING_DECLARED_COLOR_COUNT },
        { verb: VERBS.DISCARD_HAND_IF_REVEALED_MATCHES_DECLARED },
      ],
    },
    // 手札効果: 「あなたは手札を１枚捨てる。上記の到達効果を得る。このフェイズを
    // 終了する。」到達効果と全く同じ処理をINHERIT_ARRIVAL_ACTIONSで挟み込む
    // （前後に「1枚捨てる」「フェイズ終了」が付くため、続き29のeffectDef単位の
    // inheritsArrivalフラグでは表現できず、アクション単位の新しい動詞にした）。
    handEffect: {
      actions: [
        { verb: VERBS.DISCARD_ONE_HAND_CARD },
        { verb: VERBS.INHERIT_ARRIVAL_ACTIONS },
        { verb: VERBS.END_CURRENT_PHASE },
      ],
    },
  },

  // 試練の儀式（紫、通常カード） 到達効果: 「色を３色宣言する。あなたの隣に山札から
  // １枚表向きで置く。そのマスに移動し、移動先の到達効果は得ない。置いたカードが
  // 宣言色ならこの効果を繰り返す。」置く→移動→判定→（該当すれば）繰り返す、という
  // 一連の流れ全体をRITUAL_PLACE_MOVE_REPEAT 1つの動詞にまとめている（各繰り返しの
  // 隣接マスをその都度選ばせる必要があり、PLACE_CARD等の既存動詞を機械的に組み合わせる
  // よりも専用動詞の方がシンプルなため）。
  "purple-trial-ritual": {
    arrival: {
      actions: [
        { verb: VERBS.DECLARE_COLORS, count: 3 },
        { verb: VERBS.RITUAL_PLACE_MOVE_REPEAT },
      ],
    },
    // 手札効果: 「上記の到達効果を得る。」到達効果と全く同じactionsを
    // そのまま実行する（inheritsArrival、続き29のマスチェンジ・手品師の技と
    // 同じパターン）。
    handEffect: {
      inheritsArrival: true,
      actions: [
        { verb: VERBS.DECLARE_COLORS, count: 3 },
        { verb: VERBS.RITUAL_PLACE_MOVE_REPEAT },
      ],
    },
  },

  // 合同建設（緑、通常カード） 到達効果: 「全員は何もない１マスに山札または手札から
  // １枚裏向きで置く。」（ユーザー要望によりマス数を２→１に変更、続き51）。
  // 処理順の原則（効果の使用者から時計回り）に沿い、各プレイヤーが自分自身の選択
  // （マス・山札か手札か・手札ならどのカードか）を行う。他プレイヤーの選択は
  // 自分のクライアントでは表現できないため、main.js側のhelpers.delegateToPlayer
  // （オンライン中は対象プレイヤー本人の画面へ委任するbroadcast往復）に委ねる。
  "green-joint-construction": {
    arrival: {
      actions: [{ verb: VERBS.ALL_PLAYERS_PLACE_ONE_CARD_IN_EMPTY_CELL }],
    },
    // 手札効果: 「上記の到達効果を得る。」到達効果と同じ（inheritsArrival）。
    handEffect: {
      inheritsArrival: true,
      actions: [{ verb: VERBS.ALL_PLAYERS_PLACE_ONE_CARD_IN_EMPTY_CELL }],
    },
  },

  // スラム上がりの役人（青、通常カード） 到達効果: 「全員は手札が３枚になるように
  // 捨てる。」合同建設と同じdelegateToPlayerパターン。
  "blue-slum-official": {
    arrival: {
      actions: [{ verb: VERBS.ALL_PLAYERS_DISCARD_TO_THREE }],
    },
    // 手札効果: 「あなたの手札が１枚以下なら２枚ドロー。このフェイズを終了する。」
    // 手札効果は原則使用時に自分自身を先に捨てるため（docs/cards.md補足）、この
    // 「１枚以下」判定の時点でこのカード自身は既に手札から居ない。
    handEffect: {
      actions: [
        { verb: VERBS.DRAW_IF_HAND_AT_MOST, maxHandSize: 1, count: 2 },
        { verb: VERBS.END_CURRENT_PHASE },
      ],
    },
  },

  // パーティー（桃、通常カード） 到達効果: 「全員は以下の効果のうち１つ得る。
  // ・１マス移動し、移動先の到達効果は得ない。・場の任意の１枚をあなたの手札に加える。
  // ・相手１人を１マス移動させ、その相手は移動先の到達効果を得ない。」合同建設と同じdelegateToPlayerパターンだが、
  // 各プレイヤーが委任された先でさらに3択から1つ選ぶ（main.js側で選べる罠と同じ
  // showHandEffectOptionPickerを流用）。
  "pink-party": {
    arrival: {
      actions: [{ verb: VERBS.ALL_PLAYERS_CHOOSE_PARTY_OPTION }],
    },
    // 手札効果: 「これを任意のマスに裏向きで置く。」黒の契約の烙印の手札効果と
    // 全く同じPLACE_CARD(source:"self")パターン。
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: false,
          destination: { selection: TARGET_SELECTIONS.CHOOSE },
        },
      ],
    },
  },

  // ================= ここから 0th拡張（0th EDITION 拡張） =================
  // ⚠ ここに載っているカードだけが自動処理される。**載っていないカードは
  //   今までどおり「文を読んでプレイヤーが自分で処理する」**（ユドンリウムコネクト方式）。
  //   半端なデータを置くと間違った処理が勝手に走るので、**1枚ずつ完成させてから載せる**。

  // 赤のはじまり（赤、0th拡張） 到達効果: 「捨て場の１番上のカードをあなたの手札に加える。」
  // 手札効果: 「捨て場の上から２番目のカードをあなたの手札に加える。このフェイズを終了する。」
  // 捨て場から取る動詞は、フェニックス（first-red）の「上から２番目」が既にあるので
  // その1段手前の素直な形。helpers.drawFromDiscard がそのまま使える。
  // 🔴 ただし到達側の helpers にその関数が無く、到達効果は2日間ずっと落ちていた（#477）。
  "ex0-red-beginning": {
    arrival: {
      actions: [{ verb: VERBS.PICKUP_DISCARD_TOP }],
    },
    // 🔴 【2026-11-03・#467】ユーザー判断で、手札効果だけ「上から２番目」に変えた
    //   （到達は１番上のまま）。報告「なぜ、赤の始まりの到達効果が不発になった？」の
    //   調査で、到達と手札がまったく同じ効果なのは面白みが無いという話になった経緯。
    //   使う動詞は赤のキューブ フェニックス（first-red）と同じものがそのまま使える。
    handEffect: {
      //   🔴 **「２番目」は自分自身を数えた上での２番目**（2026-11-03 ユーザー説明）。
      //     このカードは到達も手札も「捨て場の１番上を取りたい」が、**手札効果は『捨ててから
      //     発動』が原則**なので「１番上」と書くと**発動して捨てた自分を永遠に拾う**ことになる。
      //     それを避けるための「２番目」なので、**取れるのが使う直前の１番上になるのが正しい**。
      actions: [{ verb: VERBS.PICKUP_DISCARD_SECOND_FROM_TOP }, { verb: VERBS.END_CURRENT_PHASE }],
    },
  },

  // 大地創造（緑・4枚） 到達効果: 「何もない４マスに山札から１枚ずつ裏向きで置く。それらをオープンする。」
  // 手札効果: 「上記の到達効果を得る。」
  // ⚠ 「何もないマス」＝カードも駒も置かれていないマス（用語集）。駒がいないので、
  //   オープンしても到達は起きない（到達＝表向きのカードの上に駒が置かれたタイミング）。
  "ex0-green-creation": {
    arrival: {
      actions: [{ verb: VERBS.PLACE_DECK_CARDS_IN_CHOSEN_CELLS, count: 4, requireNoPiece: true, reveal: true }],
    },
    handEffect: {
      inheritsArrival: true,
      actions: [{ verb: VERBS.PLACE_DECK_CARDS_IN_CHOSEN_CELLS, count: 4, requireNoPiece: true, reveal: true }],
    },
  },

  // 迷いの森（緑・5枚） 到達効果: 「１枚ドロー。カードの置かれていない４マスに山札から１枚ずつ
  // 裏向きで置く。あなたの隣のカードをすべて捨てる。」
  // 手札効果: 「これをあなたの隣以外の、プレイヤーのいないマスに表向きで置く。」
  // 🔴 置く先は**「カードの置かれていない」マス**＝大地創造の「何もないマス」と違って
  //   **駒がいてもよい**（カードの文がそう書き分けられている）。裏向きで置くだけなので到達も起きない。
  "ex0-green-lost-forest": {
    arrival: {
      actions: [
        { verb: VERBS.DRAW, count: 1 },
        { verb: VERBS.PLACE_DECK_CARDS_IN_CHOSEN_CELLS, count: 4, requireNoPiece: false, reveal: false },
        { verb: VERBS.DISCARD_ALL_ADJACENT_CARDS },
      ],
    },
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE, excludeAdjacent: true, excludePieceCells: true },
        },
      ],
    },
  },

  // 気まぐれな果実（桃・4枚）
  // 🔴【#1049 の回・2026-12-21・ユーザー判断】題を「不思議な果実」から変えた。
  //   印刷された札とは**効果が3か所ちがう**（下の #494）ので、別の名前にした。
  //   到達効果: 「あなたの手札が偶数枚なら１枚ドロー。」
  //   手札効果: 「あなたの隣の２マス以上にカードが置かれている時に使える。
  //     あなたの右隣の相手が、あなたを１マス移動させる。このフェイズを終了する。」
  // 🔴 【#494・2026-11-04・ユーザー指定】3か所変わった:
  //   ①到達が「奇数枚」→「**偶数枚**」 ②手札効果の「１枚ドロー。」が**無くなった**
  //   ③手札効果の締めが「このターンを終了する。」→「**このフェイズを終了する。**」
  //   ⓘ 「隣」＝前後左右の4マス（用語集）。「右隣の相手」＝手番順でひとつ前の席
  //     （座席は A=手前/B=左/C=奥/D=右 で手番は A→B→C→D なので、A の右手側は D）。
  "ex0-pink-mystic-fruit": {
    handEffect: {
      requiresAdjacentCardsAtLeast: 2,
      actions: [
        { verb: VERBS.MOVE_SELF_BY_RIGHT_NEIGHBOR, count: 1 },
        { verb: VERBS.END_CURRENT_PHASE },
      ],
    },
    arrival: {
      actions: [{ verb: VERBS.DRAW_IF_HAND_ODD, count: 1, parity: "even" }],
    },
  },

  // バッドバーガー（黒・2枚） 到達効果: 「１枚ドロー。場の中央と四隅のマスのうち、プレイヤーの
  // いないマスを１マス選ぶ。あなたの手札をすべて、そのマスの１番上に置く。」
  // 手札効果: 「任意の１マスのカードをすべて捨てる。１枚ドロー。」
  // ⓘ 到達の「手札をすべて」は**ドローした1枚も含む**（句点の順どおり、先にドローする）。
  //   このカード自身はまだ盤面にあるので含まれない（既定動作で効果の後に手札へ入る）。
  "ex0-black-bad-burger": {
    arrival: {
      actions: [{ verb: VERBS.DRAW, count: 1 }, { verb: VERBS.PLACE_WHOLE_HAND_AT_CHOSEN_CELL }],
    },
    handEffect: {
      actions: [{ verb: VERBS.DISCARD_ALL_AT_CHOSEN_CELL }, { verb: VERBS.DRAW, count: 1 }],
    },
  },

  // ピュアバーガー（白・2枚） 手札効果: 「任意の１マスを選ぶ。そのマスの裏向きのカードの枚数分ドロー。」
  // ⚠ **到達効果はまだ自動処理にしていない**（「全員は１枚ドローし、自分の手札から１枚を
  //   そのマスの１番上に置く」＝全員への委任が要る）。docs/ex0-effects-plan.md 参照。
  // ピュアバーガー（白・2枚）
  //   到達: 「プレイヤーのいないマスを１マス選ぶ。全員は１枚ドローし、自分の手札から１枚を
  //         そのマスの１番上に置く。」
  //   手札: 「任意の１マスを選ぶ。そのマスの裏向きのカードの枚数分ドロー。」
  // ⚠ 「１番上に置く」＝ふつうに置けばそうなる（重なり順は配列の末尾が上）。
  "ex0-white-pure-burger": {
    arrival: {
      actions: [{ verb: VERBS.ALL_PLAYERS_DRAW_AND_PLACE_ONE_AT_CHOSEN_CELL, count: 1 }],
    },
    handEffect: {
      actions: [{ verb: VERBS.DRAW_PER_FACEDOWN_AT_CHOSEN_CELL }],
    },
  },

  // オレンジバス（橙・5枚）
  //   到達: 「『バスストップ』のあるマスに移動する。これをあなたの隣に表向きで置く。
  //         その『バスストップ』をあなたの手札に加える。」
  //   手札: 「これをあなたの隣以外のマスに表向きで置く。」
  // 🔴 **裏向きのバスストップは対象ではない**（2026-11-02 ユーザー回答）。対象にすると
  //   伏せ情報が漏れる。だから表向きのものだけを探す。
  // 🔴 addsCardToHandAfter: false ＝これ自身は手札に入らず**盤面（あなたの隣）へ置く**。
  "ex0-orange-bus": {
    arrival: {
      addsCardToHandAfter: false,
      actions: [
        { verb: VERBS.MOVE_TO_CELL_WITH_NAMED_FACEUP_CARD, targetCardId: "ex0-orange-bus-stop", targetName: "バスストップ" },
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE, onlyAdjacent: true },
          // 🔴 【#492・2026-11-04】**ここは止めない。** ユーザー報告「オレンジバスの到達効果に
          //   ついて、バスストップがなくても、このカードを隣に置くはできます」＝句点の原則
          //   どおり、1句目（移動）が不発でも2句目（置く）は行う。
          //   ⚠ 続き652 で `stopIfPreviousFailed: true` を立てたのは私の読み違い。テストで
          //     「移動できていないのに元いたマスの隣に置いた」と見えたが、**それが正しい動き**
          //     だった（置く先は「あなたの隣」＝移動していなければ元のマスの隣で合っている）。
        },
        {
          verb: VERBS.PICKUP_NAMED_CARD_AT_OWN_CELL,
          targetCardId: "ex0-orange-bus-stop",
          targetName: "バスストップ",
          // 3句目の「**その**『バスストップ』」は1句目で移った先の札を指すので、移動できて
          // いなければ行わない。⚠ 「直前」では駄目——2句目（置く）は成功するので止まらない。
          stopIfAnyPreviousFailed: true,
        },
      ],
    },
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE, excludeAdjacent: true, excludeOwnCell: true },
        },
      ],
    },
  },

  // 平和への願い（桃・5枚）
  //   到達: 「次のあなたのターンの開始時、あなたがこれの上にいて、その間に誰も手札効果を
  //         使っていないなら、全員は２枚ドローし、これを裏向きにする。そうでないなら、
  //         これをあなたの手札に加える。」
  //   手札: 「１枚ドロー。これをあなたの隣以外のマスに裏向きで置く。」
  // 🔴 到達の時点では**何も起きない**（印を付けて持ち越すだけ）。実際の判定は
  //   main.js の resolvePeaceWishesAtTurnStart（ターンが切り替わった瞬間）が行う。
  // 🔴 addsCardToHandAfter: false ＝到達では手札に加えない（盤面に残して持ち越す）。
  "ex0-pink-wish-for-peace": {
    arrival: {
      addsCardToHandAfter: false,
      actions: [{ verb: VERBS.REGISTER_PEACE_WISH, count: 2 }],
    },
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        { verb: VERBS.DRAW, count: 1 },
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: false,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE, excludeAdjacent: true },
        },
      ],
    },
  },

  // バスストップ（橙・4枚） 手札効果: 「以下の効果のうち１つ得る。／・あなたの手札を１枚捨てる。
  // これを任意のマスに表向きで置く。／・これを任意のマスに裏向きで置く。」
  // ⚠ **到達効果はまだ**（「このターンにこれがオープンされたのなら」の記録が要る）。
  // 🔴 どちらの選択肢も**これ自身を盤面へ置く**ので keepsCardOnUse（＝先に捨てない）。
  //   ①で捨てるのは**別の手札1枚**なので exceptSelf を渡す（自分を捨てると置けなくなる）。
  "ex0-orange-bus-stop": {
    // 到達効果: 「これはあなたの手札に加えない。このターンにこれがオープンされたのなら、１枚ドロー。」
    // 🔴 addsCardToHandAfter: false ＝「手札に加えない」（盤面に残る）。
    arrival: {
      addsCardToHandAfter: false,
      actions: [{ verb: VERBS.DRAW_IF_OPENED_THIS_TURN, count: 1 }],
    },
    handEffectOptions: [
      {
        id: "ex0-busstop-discard-faceup",
        labelKey: "cef.opt.ex0BusStopFaceUp",
        keepsCardOnUse: true,
        // 善処の原則（これ自身＋捨てる1枚＝2枚ないと選べない）は、
        // isHandEffectOptionUsable の「DISCARD_ONE_HAND_CARD があるなら、自分以外の手札が
        // 1枚以上あるか」の判定が既に担っている。
        // ⚠ requiresMinHandSize は**到達効果の側だけが見る**フラグなので、ここに書いても効かない。
        actions: [
          { verb: VERBS.DISCARD_ONE_HAND_CARD, exceptSelf: true },
          {
            verb: VERBS.PLACE_CARD,
            source: "self",
            faceUp: true,
            count: 1,
            destination: { selection: TARGET_SELECTIONS.CHOOSE },
          },
        ],
      },
      {
        id: "ex0-busstop-facedown",
        labelKey: "cef.opt.ex0BusStopFaceDown",
        keepsCardOnUse: true,
        actions: [
          {
            verb: VERBS.PLACE_CARD,
            source: "self",
            faceUp: false,
            count: 1,
            destination: { selection: TARGET_SELECTIONS.CHOOSE },
          },
        ],
      },
    ],
  },

  // ゲートチャージ（黄・4枚）
  //   到達: 「１枚ドロー。このターンにこれがオープンされたのなら、これをあなたのゲートに表向きで
  //         置く。そうでないなら、移動前のマスに強制移動し、これを捨てる。ただし相手のゲートへは
  //         移動できない。」
  //   手札: 「これをあなたのゲートに表向きで置く。」
  // 🔴 addsCardToHandAfter: false ＝どちらの枝でも**手札には入らない**（ゲートへ置くか捨てる）。
  "ex0-yellow-gate-charge": {
    arrival: {
      addsCardToHandAfter: false,
      actions: [{ verb: VERBS.DRAW, count: 1 }, { verb: VERBS.GATE_CHARGE_PLACE_OR_RETURN }],
    },
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.OWN_GATE },
        },
      ],
    },
  },

  // 後援するヴィヴィアン（紫・1枚・ONLY）
  //   到達: 「相手を１人選ぶ。その相手はムーブフェイズを行う。その相手が到達したカードを
  //         自分の手札に加えるなら、代わりにそのカードをあなたの手札に加える。」
  //   手札: 「上記の到達効果を得る。」
  // ⚠ 「ムーブフェイズを行う」は、このアプリでは**1マスの移動＋移動先のオープン＋到達**に
  //   まとめてある（接触を選ぶ道は作っていない＝申し送り）。
  "ex0-purple-vivian": {
    arrival: {
      actions: [{ verb: VERBS.CHOSEN_OPPONENT_DOES_MOVE_PHASE_FOR_YOU }],
    },
    handEffect: {
      inheritsArrival: true,
      actions: [{ verb: VERBS.INHERIT_ARRIVAL_ACTIONS }],
    },
  },

  // 我忘れの白き龍（ノクスアエル）（白・1枚・ONLY）
  //   ★ 「これは他のカードの効果の対象にならない。」→ isTargetableByOtherCardEffects で除く。
  //   【色者】 「これが場に表向きである限り、各プレイヤーのターン終了時に山札から１枚捨て、
  //     そのカードの色（捨色）を確認して、①移動先表示に従いこれをそのマスに置く。
  //     ②その色の効果を得る。」
  //     → **この常駐の処理は main.js の resolveShikijaAtTurnEnd が行う**（ターンが切り替わった
  //       瞬間に、その前のターンのプレイヤーの「ターン終了時」として走る）。
  //   到達: 「１枚ドロー。１マス強制移動する。」（補足「これに到達しても、これをあなたの
  //         手札に加えない。」＝ addsCardToHandAfter: false ＋ hideNoHandNote）
  //   手札: 「これを任意のマスに表向きで置く。」

  // ── 🔴【2026-11-28・続き882】新しい無色カード3枚 ──────────────────────────
  //   ユーザーから文章で届いた新作。経緯は src/cards-data-new.js の冒頭。

  // 惑う白龍の幼体（白・ONLY・1枚）: **2枚目の【色者】**。
  //   ⚠ 【色者】そのものは効果データではなく main.js の resolveShikijaAtTurnEnd が回す
  //     （ターン終了時に働くので、到達・手札効果の仕組みには乗らない）。白黒の中身は
  //     src/shikija-dial.js の表。ここに書くのは到達と手札効果だけ。
  //   ⚠ 到達は親（我忘れの白き龍）から**1枚ドローが無い**＝強制移動だけ。
  //   ⚠ `addsCardToHandAfter: false`＝「これに到達しても、これをあなたの手札に加えない」。
  "new-white-young-dragon": {
    arrival: {
      addsCardToHandAfter: false,
      hideNoHandNote: true,
      actions: [{ verb: VERBS.FORCED_MOVE, count: 1 }],
    },
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE },
        },
      ],
    },
  },

  // 弱者に懐く箱猫（白・ONLY・1枚）
  //   到達「１枚ドロー。これを１番少なくロックしているプレイヤーの隣に裏向きで置く。」
  //   ⚠ これ自身を置くので `addsCardToHandAfter: false`（手札に加えない）。
  "new-white-cubit": {
    arrival: {
      addsCardToHandAfter: false,
      hideNoHandNote: true,
      actions: [
        { verb: VERBS.DRAW, count: 1 },
        { verb: VERBS.PLACE_SELF_ADJACENT_TO_FEWEST_LOCKED },
      ],
    },
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE },
        },
      ],
    },
  },

  // 志炎を募る白塔（白・3枚）
  //   到達「これをあなたの手札に加えない。全員は、これの直下に自分の手札から表向きで１枚
  //        置いて、２枚ドローしてもよい。あなたのロックしているカードを１枚捨てるなら、これを捨てる。」
  //   ⚠ 2つの行は**順番どおり**（置かせてから、壊すかを聞く）。先に壊すと置く所が消える。
  "new-white-tower": {
    arrival: {
      addsCardToHandAfter: false,
      hideNoHandNote: true,
      actions: [
        { verb: VERBS.ALL_PLAYERS_MAY_PLACE_UNDER_AND_DRAW, draw: 2 },
        { verb: VERBS.MAY_DISCARD_LOCKED_TO_DISCARD_SELF },
      ],
    },
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE },
        },
      ],
    },
  },

  "ex0-white-dragon": {
    arrival: {
      addsCardToHandAfter: false,
      hideNoHandNote: true,
      actions: [{ verb: VERBS.DRAW, count: 1 }, { verb: VERBS.FORCED_MOVE, count: 1 }],
    },
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE },
        },
      ],
    },
  },

  // 紅の鉄拳（赤・4枚）
  //   到達: 「以下の効果のうち１つ得る。／・【追色１】２枚ドロー。／
  //         ・あなたの周囲の相手を１人選ぶ。その相手に接触する。」
  //   手札: 「【追色S】あなたの周囲の相手を１人選ぶ。その相手に接触する。」
  // 🔴 到達の②で奪う枚数は**通常の接触と同じ1枚**（2026-11-02 ユーザー回答）。
  // 🔴 【2026-11-03・ユーザー承認「改修しましょう」】手札効果の【追色S】を入れた。
  //   ・`variable: true` ＝払う枚数を使う人が決める（1枚目を払った後に「何枚にするか」を聞く）。
  //     上限は手札にある同色のカードの枚数（印字の「あなたの手札にある赤のカードの枚数まで」）。
  //     Sは1以上なので、赤が1枚も無ければそもそも使えない（既存の `count: 1` の判定がそれ）。
  //   ・`stealMultiplier: 2` ＝「接触で奪えるカードはSの２倍の枚数である」。
  //     奪う処理はローカルが state.js、オンラインが Edge Function なので**両方に同じ形で**
  //     stealCount を通してある（既定1＝ふだんの接触は何も変わらない）。
  //   ⚠ **Edge Function の手動再デプロイが要る**（オンライン戦でだけ2倍が効かない状態になる）。
  "ex0-red-crimson-fist": {
    arrivalOptions: [
      {
        id: "ex0-fist-draw",
        labelKey: "cef.opt.ex0FistDraw",
        cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
        actions: [{ verb: VERBS.DRAW, count: 2 }],
      },
      {
        id: "ex0-fist-contact",
        labelKey: "cef.opt.ex0FistContact",
        requiresOpponentInSurrounding: true,
        actions: [{ verb: VERBS.CONTACT_CHOSEN_OPPONENT_IN_SURROUNDING }],
      },
    ],
    handEffect: {
      // 【追色S】＝払う枚数を使う人が決める追色コスト（count: 1 は「最低1枚は要る」の意味）。
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1, variable: true },
      requiresOpponentInSurrounding: true,
      actions: [{ verb: VERBS.CONTACT_CHOSEN_OPPONENT_IN_SURROUNDING, stealMultiplier: 2 }],
    },
  },

  // 異能者　マックールのネオ・フォース（橙・1枚・ONLY）
  //   到達: 「あなたの隣のマスのカードを２枚、あなたの手札に加える。」
  //   手札: 「【追色１】相手を１人選ぶ。その相手の周囲に強制移動する。移動先のカードは
  //         オープンしない。このターンを終了する。」
  "ex0-orange-mccool": {
    arrival: {
      actions: [{ verb: VERBS.PICKUP_ADJACENT_CARDS_TO_HAND, count: 2 }],
    },
    handEffect: {
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      actions: [
        { verb: VERBS.FORCED_MOVE_TO_SURROUNDING_OF_CHOSEN_OPPONENT, noArrival: true },
        { verb: VERBS.END_TURN },
      ],
    },
  },

  // 大盗賊　リトルマウスの義賊術（黄・1枚・ONLY）
  //   到達: 「あなたより多くロックしているプレイヤーを１人選ぶ。そのプレイヤーの手札から
  //         無作為に２枚、あなたの手札に加える。」
  //   手札: 「いつでも使える。上記の到達効果を得る。あなたのターンに使ったなら、
  //         このターンを終了する。」
  // 🔴【#1049・2026-12-21・ユーザー判断】印字は「１番多くロックしているプレイヤー」だったが、
  //   **デジタル版だけ「あなたより多く」に変えた**（勝っている人しか狙えない＝追う側の札）。
  //   題も「手癖」→「義賊術」に変えた。AD への報告控えに記載済み。
  // ⚠ 自分は候補に入らない（自分より多い人だけ＝自分は絶対に当たらない）。
  "ex0-yellow-little-mouse": {
    arrival: {
      actions: [{ verb: VERBS.STEAL_RANDOM_FROM_MOST_LOCKED, count: 2, moreThanSelf: true }],
    },
    handEffect: {
      usableAnytime: true,
      usableAnytimeLabel: "いつでも使える。", // 印字どおり（手品師の技とは文言が違う）
      // 🔴【#566 / #562】**相手のターンに割り込みで使う時は、奪える相手がいないと何も起きない**
      //   （「あなたのターンに使ったなら」という2文目の条件が外れるため）＝善処の原則で使えない。
      //   ⚠ 割り込みで END_TURN そのものが効かないわけではない——条件無しの札なら相手のターンでも終わる。
      //   自分のターンなら今までどおり（奪えなくてもターンを終える）。
      requiresStealTargetUnlessOwnTurn: true,
      // ⚠ inheritsArrival は立てない。立てると生成文が「上記の到達効果を得る。」
      //   だけになり、2文目（ターンを終了する）が消える。
      actions: [
        { verb: VERBS.INHERIT_ARRIVAL_ACTIONS },
        { verb: VERBS.END_TURN_IF_OWN_TURN },
      ],
    },
  },

  // 森の民　ピーターフッドの日常（緑・1枚・ONLY）
  //   到達: 「あなたの隣に山札から３枚ずつ裏向きで置く。」
  //   手札: 「１〜７の数字を１つ選ぶ。全員は手札がその枚数になるようにドローする、
  //         または捨てる。このフェイズを終了する。」
  "ex0-green-peterhood": {
    arrival: {
      actions: [{ verb: VERBS.PLACE_DECK_CARDS_ON_ADJACENT, count: 3 }],
    },
    handEffect: {
      actions: [
        { verb: VERBS.ALL_PLAYERS_SET_HAND_SIZE, min: 1, max: 7 },
        { verb: VERBS.END_CURRENT_PHASE },
      ],
    },
  },

  // 魅惑のヤエザ（桃・1枚・ONLY）
  //   到達: 「相手を１人選ぶ。その相手はこれを自分の手札に加え、以下の効果のうち１つ得る。
  //         ・自分の手札をすべて捨てる。１枚ドロー。／・自分のロックしている１枚を捨てる。」
  //   手札: 「上記の到達効果を得る。」
  // 🔴 addsCardToHandAfter: false ＝これは**相手の手札**に行く。
  // 🔴 手札効果は keepsCardOnUse（先に捨てると渡すものが無くなる）。
  "ex0-pink-yaeza": {
    arrival: {
      addsCardToHandAfter: false,
      actions: [{ verb: VERBS.GIVE_SELF_TO_CHOSEN_OPPONENT_WITH_OPTIONS }],
    },
    handEffect: {
      keepsCardOnUse: true,
      inheritsArrival: true,
      actions: [{ verb: VERBS.INHERIT_ARRIVAL_ACTIONS }],
    },
  },

  // ヴド族との契約（黒・1枚・ONLY）
  //   到達: 「全員は手札が２枚以下になるように捨てる。そうしたなら、自分の手札を１枚
  //         ロックしてもよい、ただし最後のロックはできない。」
  //   手札: 「上記の到達効果を得る。」
  // ⚠ **「自分の」は『全員』それぞれを指す**と読んだ（ヤエザの「その相手は…自分の手札に
  //   加え」と同じ用法＝直前の主語を指す）。つまり捨てた人は全員ロックしてよい。
  //   ⚠ 読み替えが要るならここだけ直せばよい（ユーザー確認待ち）。
  "ex0-black-vood-contract": {
    arrival: {
      actions: [{ verb: VERBS.ALL_PLAYERS_DISCARD_DOWN_TO_THEN_MAY_LOCK, keep: 2 }],
    },
    handEffect: {
      inheritsArrival: true,
      actions: [{ verb: VERBS.INHERIT_ARRIVAL_ACTIONS }],
    },
  },

  // 鑑定士の技 -トゥルーアイズ-（青・5枚）
  //   到達: 「任意の１マスの裏向きのカードの表面を見る。」
  //   手札: 「色を２色宣言する。プレイヤーのいない１マスの裏向きのカードをオープンし、
  //         あなたの手札に加える。そのカードが宣言色なら、ここまでを繰り返す。このフェイズを終了する。」
  // ⓘ 補足「見るのは選んだマスの１番上のカードである。（１番上の原則）」
  // ⓘ 補足「『ここまで』とは『色を２色宣言する』から『あなたの手札に加える』まで」＝
  //   繰り返すたびに色を宣言し直す。「このフェイズを終了する」は繰り返さない。
  // ⚠ 到達効果（見る）は**オンラインでは中身が読めない**（裏向きのカードは cardId が
  //   マスクされる）。その時は「手元で確かめてください」と出す＝ルール違反にはならない
  //   （見る効果なので、盤面は何も変わらない）。CPU戦では普通に見られる。
  "ex0-blue-appraiser": {
    arrival: {
      actions: [{ verb: VERBS.PEEK_FACEDOWN_AT_CHOSEN_CELLS, count: 1 }],
    },
    handEffect: {
      actions: [
        { verb: VERBS.DECLARE_AND_OPEN_TO_HAND_REPEAT, colorCount: 2 },
        { verb: VERBS.END_CURRENT_PHASE },
      ],
    },
  },

  // 歴史家　ジェイクの記憶術（青・1枚・ONLY）
  //   到達: 「任意の７マスの裏向きのカードの表面を見る。」
  //   手札: 「色を１色宣言する。プレイヤーのいない１マスの裏向きのカードをオープンする。
  //         そのカードが宣言色なら、ここまでを繰り返す、ただし計７枚までしかオープンできない。
  //         ７枚目が宣言色なら、それら７枚をあなたの手札に加える。このターンを終了する。」
  // 🔴 鑑定士の技と似ているが**毎回手札に入れるのではない**（7枚目も当たった時だけ全部）。
  "ex0-blue-jake": {
    arrival: {
      actions: [{ verb: VERBS.PEEK_FACEDOWN_AT_CHOSEN_CELLS, count: 7 }],
    },
    handEffect: {
      actions: [
        { verb: VERBS.DECLARE_AND_OPEN_UP_TO_N_THEN_HAND, colorCount: 1, maxCount: 7 },
        { verb: VERBS.END_TURN },
      ],
    },
  },

  // 足下の隠し財産（紫・5枚）
  //   到達: 「あなたのいるマス以外の、カードの置かれたマスを１マス選ぶ。山札または手札から
  //         １枚を、そのマスの１番下に表向きで置く。」
  //   手札: 「上記の到達効果を得る。」
  // 🔴 【2026-11-03・#473/#474】ユーザー判断で**効果を丸ごと作り直した**。前の形は
  //   「隣以外のマス」「１枚ドローして公開」「手札から置く方は選択肢②」だったが、
  //   以下のとおり確認を取って単純にした（ユーザー回答そのまま）:
  //     (a) 「山札または手札から」は**使う人がその場で選ぶ**
  //     (b) 選んだマスに**駒がいてもよい**（「カードの置かれたマス」としか書いていない）
  //     (c) １番下に置くので**到達は起きない**
  //     (d) 手札効果の②（手札から置く）は**消してよい**（新しい到達効果に吸収される）
  //   🔴 さらに追加の指示「隠し財産だけど**自分のいるマス以外**が良いな！」。
  //     ⇒ 縛りは「隣以外（4マス）」から「**自分のいるマス以外（1マス）**」へ入れ替わった。
  //       **隣のマスは選べる。** 補足の2文（「あなたのいるマスも選べる。」「あなたの隣のマスは
  //       選べない。」）はどちらも逆の意味になったので外した（本文が明示している）。
  "ex0-purple-hidden-fortune": {
    arrival: {
      actions: [{ verb: VERBS.PLACE_DECK_OR_HAND_CARD_AT_BOTTOM_OF_CHOSEN_CELL, count: 1 }],
    },
    handEffect: {
      inheritsArrival: true,
      actions: [{ verb: VERBS.INHERIT_ARRIVAL_ACTIONS }],
    },
  },

  // リーチキャンセル（黄・5枚）
  //   到達: 「移動前のマスに強制移動する。」
  //   手札: 「無色以外のカードの到達効果の処理の直前に使える。そのカードの効果を無効にし、
  //         そのカードを捨てる。」
  // 🔴 **この手札効果の実行は main.js の offerArrivalCancelInterrupt が行う**（下の
  //   CANCEL_ARRIVAL_EFFECT のコメント参照）。ここのデータは効果文の生成と
  //   「ハンドフェイズでは使えない」（handEffectReactiveOnly）のために置いてある。
  // ⚠ usableAnytime は立てない——ふだんの割り込みモーダル（ロック宣言・移動宣言の後）に
  //   並べても「到達効果の処理の直前」にはならないので、別の窓で聞く。
  "ex0-yellow-reach-cancel": {
    handEffectReactiveOnly: true,
    arrival: {
      actions: [{ verb: VERBS.FORCED_MOVE_TO_PREVIOUS_CELL }],
    },
    handEffect: {
      requiresArrivalEffectWindow: true,
      actions: [{ verb: VERBS.CANCEL_ARRIVAL_EFFECT }],
    },
  },

  // 走り人　ジョイナーの走術（赤・1枚・ONLY）
  //   到達: 「１マス強制移動する。」
  //   手札: 「何もないあなたの隣のマスに強制移動することを、任意の回数繰り返す。このターンを終了する。」
  // ⓘ 「何もないマス」＝カードも駒も無いマス（用語集）。カードが無いので到達は起きない。
  "ex0-red-joyner": {
    arrival: {
      actions: [{ verb: VERBS.FORCED_MOVE, count: 1 }],
    },
    handEffect: {
      actions: [
        { verb: VERBS.FORCED_MOVE, count: 1, requireEmpty: true, repeat: "any" },
        { verb: VERBS.END_TURN },
      ],
    },
  },

  // 誰かの白きカゲ（白・1枚・ONLY）
  //   到達: 「これを捨てる。このマスから十字方向の計１２マスに山札から１枚ずつ裏向きで置く。
  //         それらをすべてオープンする。」
  //   手札: 「これをあなたの周囲以外のマスに裏向きで置く。」
  // ⓘ 「周囲」＝斜めも含む8マス（「隣」＝前後左右4マスとは別の概念＝用語集）。
  // 🔴 addsCardToHandAfter: false ＝これは捨てる（DISCARD_SELF が先に書いてあるので
  //   「これはあなたの手札に加えない。」の一文は生成されない＝印字どおり）。
  "ex0-white-someones-shadow": {
    arrival: {
      addsCardToHandAfter: false,
      actions: [
        { verb: VERBS.DISCARD_SELF },
        { verb: VERBS.PLACE_DECK_CARDS_IN_CROSS_AND_OPEN_ALL, count: 1, cellCount: 12 },
      ],
    },
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: false,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE, excludeSurrounding: true },
        },
      ],
    },
  },

  // やり直しのカギ（紫・4枚）
  //   到達: 「あなたの手札を任意の枚数捨ててもよい。捨てた枚数分ドロー。」
  //   手札: 「相手がロックを宣言した時に使える。その相手はこのターンにロックできない。」
  // 🔴 handEffectReactiveOnly ＝**ハンドフェイズの自己申告では使えない**（割り込み専用）。
  //   usableAnytime を立てると、既にある割り込みモーダル（triggerAnytimeInterruptCheckpoint）
  //   に並ぶ。ロック宣言の窓かどうかは requiresOpponentLockDeclaration が見る。
  // ⚠ usableAnytimeLabel で文言を印字に合わせている（既定は「この効果はいつでも使える。」）。
  "ex0-purple-redo-key": {
    handEffectReactiveOnly: true,
    arrival: {
      actions: [{ verb: VERBS.DISCARD_ANY_HAND_THEN_DRAW_SAME }],
    },
    handEffect: {
      usableAnytime: true,
      usableAnytimeLabel: "相手がロックを宣言した時に使える。",
      requiresOpponentLockDeclaration: true,
      actions: [{ verb: VERBS.DISABLE_LOCK_THIS_TURN_FOR_DECLARER }],
    },
  },

  // 厳重警戒（青・4枚） 到達効果: 「以下の効果のうち１つ得る。／・あなたの手札が１枚になるように
  // 捨てる。／・あなたのゲートに強制移動する。移動先のカードはオープンしない。」
  // 手札効果: 「これをプレイヤーのいないマスに表向きで置く。」
  "ex0-blue-strict-watch": {
    arrivalOptions: EX0_STRICT_WATCH_OPTIONS,
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE, excludePieceCells: true },
        },
      ],
    },
  },

  // 色寄せの笛（7色・各4枚＝計28枚）。**0th拡張の山札の4分の1がこれ**なので、
  // ここが自動で動くかどうかで遊び心地がだいぶ変わる。7枚は色だけが違い、効果は同じ。
  // 色寄せの笛（赤）。到達効果・手札効果とも EX0_FLUTE_OPTIONS（上の2択）。
  "ex0-flute-red": {
    arrivalOptions: EX0_FLUTE_OPTIONS,
    handEffectOptions: EX0_FLUTE_OPTIONS,
  },
  // 色寄せの笛（橙）。到達効果・手札効果とも EX0_FLUTE_OPTIONS（上の2択）。
  "ex0-flute-orange": {
    arrivalOptions: EX0_FLUTE_OPTIONS,
    handEffectOptions: EX0_FLUTE_OPTIONS,
  },
  // 色寄せの笛（黄）。到達効果・手札効果とも EX0_FLUTE_OPTIONS（上の2択）。
  "ex0-flute-yellow": {
    arrivalOptions: EX0_FLUTE_OPTIONS,
    handEffectOptions: EX0_FLUTE_OPTIONS,
  },
  // 色寄せの笛（緑）。到達効果・手札効果とも EX0_FLUTE_OPTIONS（上の2択）。
  "ex0-flute-green": {
    arrivalOptions: EX0_FLUTE_OPTIONS,
    handEffectOptions: EX0_FLUTE_OPTIONS,
  },
  // 色寄せの笛（青）。到達効果・手札効果とも EX0_FLUTE_OPTIONS（上の2択）。
  "ex0-flute-blue": {
    arrivalOptions: EX0_FLUTE_OPTIONS,
    handEffectOptions: EX0_FLUTE_OPTIONS,
  },
  // 色寄せの笛（桃）。到達効果・手札効果とも EX0_FLUTE_OPTIONS（上の2択）。
  "ex0-flute-pink": {
    arrivalOptions: EX0_FLUTE_OPTIONS,
    handEffectOptions: EX0_FLUTE_OPTIONS,
  },
  // 色寄せの笛（紫）。到達効果・手札効果とも EX0_FLUTE_OPTIONS（上の2択）。
  "ex0-flute-purple": {
    arrivalOptions: EX0_FLUTE_OPTIONS,
    handEffectOptions: EX0_FLUTE_OPTIONS,
  },

  // ================= ここから 1st EDITION =================
  // ⚠ ここに載っているカードだけが自動処理される。**載っていないカードは今までどおり
  //   「文を読んでプレイヤーが自分で処理する」**（0th拡張と同じ段取り）。
  //
  // 🔴 【財力】＝そのプレイヤーの手札の枚数（＋修正値）。リメイクの【追色】とは**別の仕組み**で、
  //   何も捨てない「条件」。考え方と読み方は src/wealth.js の冒頭に全部書いた。
  //   データでは `wealth: { eq: 0 } / { max: 2 } / { min: 3 } / { variable: true }` と書く。
  //   🔴 **罰の効果（治安悪化等）でも「本人は宣言しないはず」と決め打ちしない**
  //   （ユーザー指摘「あえて罰を受けたいときも出てきます」）。宣言で結果が変わる時だけ
  //   本人に聞く＝wealthNeedsDeclaration() で見る。【状況】カードを入れる時にここを使う。
  //
  // ⚠ **生成文と印字は一致しない。** 1st EDITION の印字は「このカードを捨てる。」のような
  //   **旧い言い回し**で、生成側は続き647 で「これ」に揃えてある。画面に出るのは印字の方
  //   （src/card-text-1st.ja.js）なので遊びには影響しないが、**カード開発モードの照合は
  //   1st では当てにならない**ので見ない。
  //
  // ⚠ **片側だけ入れているカードがある。** もう片方は今までどおり手で処理する
  //   （canAutoProcessArrival と hasHandEffectData は別々に見るので、作りとして成立する
  //   ＝続き652 で確かめた）。カードごとのコメントに「もう片方はまだ」と書いてある。

  // 貧しき心（青・7枚）
  //   到達: 「あなたの財力が１番小さいなら２枚ドロー。」
  //   手札: 「【財力≦２】捨て場の１番上のカードをあなたの手札に加える。このカードを捨てる。」
  // ⚠ 「１番小さい」は**同率も含む**（カウンターロックの「１番少なくロック」と同じ扱い）。
  // 🔴 **捨てる順が大事。** 印字は「捨て場の１番上のカードをあなたの手札に加える。**このカードを
  //   捨てる。**」＝拾ってから捨てる。engine の既定（発動時にまず自分を捨てる）だと、
  //   **捨てた自分自身が１番上になって、それを拾ってしまう**（テストで実際にそうなった。
  //   赤のはじまりが「２番目」と書かれているのと同じ罠）。
  //   ⇒ keepsCardOnUse で既定を止め、**最後に DISCARD_SELF** で印字どおりの順にする。
  //   ⓘ docs/cards.md の凡例「効果カード自身の処遇の**記載がなければ**発動時に捨てる」にも合う
  //     （1st は記載が在るので、書かれた順に従う）。
  "1st-blue-poor-heart": {
    arrival: {
      actions: [{ verb: VERBS.DRAW_IF_LOWEST_WEALTH, count: 2 }],
    },
    handEffect: {
      wealth: { max: 2 },
      keepsCardOnUse: true,
      actions: [{ verb: VERBS.PICKUP_DISCARD_TOP }, { verb: VERBS.DISCARD_SELF }],
    },
  },

  // 食べ過ぎ（桃・7枚）
  //   到達: 「２枚ドロー。あなたの隣計４マスのカードを裏向きにして、あなたのいるマスに
  //         重ねて置く。」
  //   手札: 「【財力≧３】２枚ドロー。このターンを終了する。」
  // 🔴【#533・2026-11-09】ユーザー指示「文中の『このカードを捨てる』はさくじょで！」。
  //   ⇒ 文から消し、データ側も **keepsCardOnUse / DISCARD_SELF をやめて既定に戻した**
  //   （手札効果は既定で「発動時にまず自分を捨てる」）。文だけ消すと、文に無い動きが
  //   残って食い違う。動きの差は捨て場の1番上が一瞬変わるだけで、何にも影響しない
  //   （この札は捨て場から取らない）。
  // ⚠ 到達の「隣」＝前後左右の4マス（用語集）。裏向きで足下へ積むので到達は起きない。
  "1st-pink-overeating": {
    arrival: {
      actions: [{ verb: VERBS.DRAW, count: 2 }, { verb: VERBS.STACK_ADJACENT_CARDS_ON_OWN_CELL }],
    },
    handEffect: {
      wealth: { min: 3 },
      actions: [{ verb: VERBS.DRAW, count: 2 }, { verb: VERBS.END_TURN }],
    },
  },

  // 路地裏のスラム街（紫・7枚）
  //   到達: 「【財力≧３】以下の効果のうち１つ得る。
  //         ・あなたの手札を２枚以下になるように無作為に捨てる。このカードを裏向きにする。
  //         ・あなたのロックしているカードを１枚捨てる。」
  //   手札: 「【財力≧３】このカードを任意のマスに裏向きで置く。」
  // 🔴 ①は **keepsCardOnBoard**（このカードは手札に入らず、裏向きでそのマスに残る）。
  //   選択肢ごとに違うので effectDef ではなく**選択肢に**書く（②は今までどおり手札へ）。
  // ⚠ 財力の条件は選択肢それぞれに付ける（arrivalOptions は effectDef の wealth を見ない）。
  "1st-purple-slum": {
    arrivalOptions: [
      {
        id: "1st-slum-random-discard",
        labelKey: "cef.opt.feSlumRandomDiscard",
        wealth: { min: 3 },
        keepsCardOnBoard: true,
        actions: [
          { verb: VERBS.DISCARD_OWN_HAND_DOWN_TO, keep: 2, random: true },
          { verb: VERBS.FLIP_SELF_FACE_DOWN },
        ],
      },
      {
        id: "1st-slum-discard-locked",
        labelKey: "cef.opt.feSlumDiscardLocked",
        wealth: { min: 3 },
        requiresHasLockedCard: true,
        actions: [{ verb: VERBS.DISCARD_ONE_LOCKED_CARD }],
      },
    ],
    handEffect: {
      wealth: { min: 3 },
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE },
        },
      ],
    },
  },

  // 飛空艇アルヴァ（白・1枚）
  //   到達: 「【財力≧６】あなたの手札を無作為に３枚捨てる。そうしたなら、カードの置かれて
  //         いない７マス先に一気に強制移動してもよい。このカードをあなたの隣に表向きで置く。」
  //   手札: 「このカードを任意のマスに表向きで置く。」（財力の条件は無い）
  // 🔴 「そうしたなら」＝**捨てられた時だけ**次へ進む（stopIfPreviousFailed）。
  // 🔴 「７マス先に一気に」＝ちょうど距離7のマス全部（atOnce）。盤は7x7なので、
  //   端から端までを渡る大移動になる。requireEmpty ＝「カードの置かれていない」。
  // ⚠ 「あなたの隣に置く」は**移動したあとの隣**（onlyAdjacent は ctx.pieceLocation を見る）。
  // ⚠ addsCardToHandAfter: false ＝これ自身は手札に入らず盤面へ置く（オレンジバスと同じ）。
  "1st-white-airship": {
    arrival: {
      wealth: { min: 6 },
      addsCardToHandAfter: false,
      actions: [
        { verb: VERBS.DISCARD_OWN_HAND_DOWN_TO, count: 3, random: true },
        { verb: VERBS.FORCED_MOVE, count: 7, atOnce: true, requireEmpty: true, optional: true, stopIfPreviousFailed: true },
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE, onlyAdjacent: true },
        },
      ],
    },
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE },
        },
      ],
    },
  },

  // ドゥエンの革命（白・1枚）
  //   到達: 「手札が１番多いプレイヤーは、手札が１番少ないプレイヤーの手札枚数になるまで
  //         カードを捨て、手札が１番少ないプレイヤーは、手札が１番多いプレイヤーの手札枚数に
  //         なるまでドロー。このカードを捨てる。」
  //   手札: 「このカードをプレイヤーの隣以外のマスに表向きで置く（プレイヤーのいるマスを除く）。」
  // ⚠ 「隣」＝前後左右の4マス（用語集）。駒のいるマスも除く＝続き651 で作った2つの絞り込みそのもの。
  // 🔴 到達は**手札の枚数**で数える（財力ではない＝印字のとおり。Eカードの＋1は入らない）。
  "1st-white-revolution": {
    arrival: {
      addsCardToHandAfter: false,
      actions: [{ verb: VERBS.EQUALIZE_HAND_SIZES }, { verb: VERBS.DISCARD_SELF }],
    },
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE, excludeAdjacent: true, excludePieceCells: true },
        },
      ],
    },
  },

  // 財閥の威光（橙・7枚）
  //   到達: 「【財力≧３】財力の１番少ないプレイヤーを１人選ぶ。そのプレイヤーの手札に
  //         あなたの手札から２枚加える。」
  //   手札: 「このカードを任意のマスに裏向きで置く。【財力＝S】任意のマスのカードを
  //         Sマスまでオープンしてもよい。」
  // 🔴 **財力の印が2文目の頭に付いている**ので、効果全体ではなく**アクションに**付ける
  //   （generateEffectText がその句の頭に出す）。【財力＝S】は条件ではなく「S＝あなたの財力」の宣言。
  // ⚠ Sは**オープンを始める前に1回だけ数える**（engine の 上限）。オープンで手札が増えても伸びない。
  "1st-orange-conglomerate": {
    arrival: {
      wealth: { min: 3 },
      // ⚠ 「プレイヤー」＝自分も含む（「相手」と書かれていない）。自分が1番少ない時は
      //   自分しか選べず、自分に渡す＝何も起きない（literal な読み）。
      actions: [{ verb: VERBS.GIVE_HAND_CARDS_TO_CHOSEN_PLAYER, pick: "lowest_wealth", count: 2 }],
    },
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE },
        },
        { verb: VERBS.FLIP_UP_TO_N_WITHIN_RANGE, maxCount: "wealth", wealth: { variable: true } },
      ],
    },
  },

  // 大盤振舞（緑・7枚）
  //   到達: 「あなたの隣計２マスにあなたの手札から裏向きで１枚ずつ置く。」
  //   手札: 「【財力＝S】カードの置かれていないSマスに山札からカードを裏向きで１枚ずつ置く。
  //         このカードを捨てる。」
  // ⚠ 「カードの置かれていない」＝カードが無いだけで**駒はいてよい**（用語集。requireNoPiece: false）。
  // 🔴 印字は「…置く。**このカードを捨てる。**」＝置いてから捨てる。既定（先に捨てる）だと
  //   Sを数える時の手札が1枚少なくなるので、**印字どおりの順**にする（貧しき心と同じ）。
  "1st-green-largesse": {
    arrival: {
      // 「隣**計２マス**」＝前後左右の4マスのうち2マスを選ぶ。出どころは**手札**。
      actions: [{ verb: VERBS.PLACE_DECK_CARDS_ON_ADJACENT, source: "hand", total: 2 }],
    },
    handEffect: {
      wealth: { variable: true },
      keepsCardOnUse: true,
      actions: [
        { verb: VERBS.PLACE_DECK_CARDS_IN_CHOSEN_CELLS, count: "wealth", requireNoPiece: false, reveal: false },
        { verb: VERBS.DISCARD_SELF },
      ],
    },
  },

  // ── 1st EDITION の Eカード（ゲート侵攻で獲得。ロックされていても手札効果が使える） ──
  // ⚠ 基本効果の「あなたはいつでも、自分の財力を１多く計算してもよい」は**効果データではなく
  //   財力の計算そのもの**に入っている（card-effect-engine.js の countOwnedFirstEdEternals）。

  // 新緑の史文　グリングリン（緑）
  //   手札: 「【財力＝３】任意の１マスに手札からカードを１枚裏向きで置く。」
  "eternal-1st-green": {
    handEffect: {
      wealth: { eq: 3 },
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "hand",
          count: 1,
          destination: { selection: TARGET_SELECTIONS.CHOOSE },
        },
      ],
    },
  },

  // 古の蒼書　ティセリオス（青）
  //   手札: 「【財力＝４】捨て場の１番上から２枚のカードをあなたの手札に加える。
  //         このフェイズを終了する。」
  // ⚠ 「１番上から２枚」＝1枚取るともう1枚が１番上に来るので、同じ動詞を2回で足りる。
  "eternal-1st-blue": {
    handEffect: {
      wealth: { eq: 4 },
      actions: [
        { verb: VERBS.PICKUP_DISCARD_TOP },
        { verb: VERBS.PICKUP_DISCARD_TOP },
        { verb: VERBS.END_CURRENT_PHASE },
      ],
    },
  },

  // ══════════ 1st EDITION の残り（2026-11-06・続き668 で追加） ══════════

  // 貧民の行進（赤・7枚）
  //   到達: 「このカードをあなたの手札に加える。財力２以下のプレイヤーは全員、２枚ドローし
  //         ２マス移動する、移動先のカードはオープンしない。」
  //   手札: 「【財力≦２】このターン通常の移動では２マス移動し、移動先のカードはオープンしない。
  //         このカードを捨てる。」
  // ⚠ 到達の1文目は既定動作（手札に加える）そのものなので、アクションには書かない。
  // ⚠ 「２マス移動」は距離2のマス（ring）として扱う。「２マス先に一気に」との違いは途中の
  //   マスに止まるかどうかだけで、ここは**オープンしない**指定なので差が出ない。
  "1st-red-poor-march": {
    arrival: {
      // 🔴【#631】文は「**このカードをあなたの手札に加える。**財力２以下の…」の順。
      //   先に手札へ入るので、自分の財力はその1枚ぶん増えた状態で数える。
      addsCardToHandFirst: true,
      actions: [{ verb: VERBS.QUALIFYING_PLAYERS_DRAW_AND_MOVE, qualifyWealth: { max: 2 }, draw: 2, move: 2 }],
    },
    handEffect: {
      wealth: { max: 2 },
      keepsCardOnUse: true,
      actions: [{ verb: VERBS.ANNOUNCE_MOVEMENT_BOOST_THIS_TURN, noOpen: true }, { verb: VERBS.DISCARD_SELF }],
    },
  },

  // 治安悪化（赤・7枚）【状況】
  //   常時: 「【状況】財力５以上のプレイヤーは全員、自分のターン開始時に以下の効果のうち１つ得る。
  //         ・自分のロックしているカードを１枚捨てる。／・自分の手札を４枚捨てる。」
  //   到達: 「このカードを場の中央に表向きで置く。」　手札: 「上記の到達時の効果を得る。」
  // 🔴 **罰の効果でも「本人は宣言しないはず」と決め打ちしない**（ユーザー指摘「あえて罰を
  //   受けたいときも出てきます」）。宣言で効くかどうかが変わる人にだけ聞く
  //   （situationNeedsWealthDeclaration → main.js が本人に確認する）。
  "1st-red-unrest": {
    situation: {
      wealth: { min: 5 },
      options: [
        {
          id: "1st-unrest-discard-locked",
          labelKey: "cef.opt.feUnrestDiscardLocked",
          requiresHasLockedCard: true,
          actions: [{ verb: VERBS.DISCARD_ONE_LOCKED_CARD }],
        },
        {
          id: "1st-unrest-discard-4",
          labelKey: "cef.opt.feUnrestDiscard4",
          requiresMinHandSize: 1,
          actions: [{ verb: VERBS.DISCARD_OWN_HAND_DOWN_TO, count: 4 }],
        },
      ],
    },
    arrival: {
      addsCardToHandAfter: false,
      // 🔴【続き783】ユーザー指示「状況カードすべての到達効果の冒頭に「１枚ドロー。」を追加しよう」。
      //   ⚠ **印刷されたカードには書かれていない**（デジタル版だけの調整）。カードの補足に明記してある。
      //   ⚠ 手札効果「上記の到達時の効果を得る。」は到達効果をそのまま得るので、**手札から使った時も引く**。
      //   🔴 arrivalOnly: **手札効果には引き継がない**（ユーザー判断 2026-11-21
      //     「手札効果の時は引かないようにしよう！」）。印字の手札効果「上記の到達時の効果を得る。」が
      //     指しているのは**印字の到達効果**＝場の中央に置くだけ、なので筋が通る。
      actions: [
        { verb: VERBS.DRAW, count: 1, target: TARGETS.SELF, arrivalOnly: true },
        { verb: VERBS.PLACE_SELF_AT_BOARD_CENTER },
      ],
    },
    handEffect: {
      keepsCardOnUse: true,
      inheritsArrival: true,
      actions: [{ verb: VERBS.INHERIT_ARRIVAL_ACTIONS }],
    },
  },

  // フェスティバル（橙・7枚）【状況】
  //   常時: 「【状況】プレイヤー全員は、自分のターン開始時に相手プレイヤーの周囲以外のカードを
  //         １枚、自分の手札に加えてもよい。」
  // ⚠ 「周囲」＝縦横斜めの8マス（用語集。「隣」＝前後左右4マスとは別）。
  "1st-orange-festival": {
    situation: {
      actions: [{ verb: VERBS.PICKUP_TO_HAND, optional: true, excludeOpponentSurrounding: true }],
    },
    arrival: {
      addsCardToHandAfter: false,
      // 🔴【続き783】ユーザー指示「状況カードすべての到達効果の冒頭に「１枚ドロー。」を追加しよう」。
      //   ⚠ **印刷されたカードには書かれていない**（デジタル版だけの調整）。カードの補足に明記してある。
      //   ⚠ 手札効果「上記の到達時の効果を得る。」は到達効果をそのまま得るので、**手札から使った時も引く**。
      //   🔴 arrivalOnly: **手札効果には引き継がない**（ユーザー判断 2026-11-21
      //     「手札効果の時は引かないようにしよう！」）。印字の手札効果「上記の到達時の効果を得る。」が
      //     指しているのは**印字の到達効果**＝場の中央に置くだけ、なので筋が通る。
      actions: [
        { verb: VERBS.DRAW, count: 1, target: TARGETS.SELF, arrivalOnly: true },
        { verb: VERBS.PLACE_SELF_AT_BOARD_CENTER },
      ],
    },
    handEffect: {
      keepsCardOnUse: true,
      inheritsArrival: true,
      actions: [{ verb: VERBS.INHERIT_ARRIVAL_ACTIONS }],
    },
  },

  // 貴族の特権（黄・7枚）
  //   到達: 「【財力≧３】あなたのロックエリアにカードを１枚ロックしてもよい、
  //         ただし最後のロックはできない。」
  //   手札: 「【財力≧３】このカードを捨て、以下の効果のうち１つ得る。
  //         ・上記の到達時の効果を得る。／・任意のプレイヤーを１人選ぶ。そのプレイヤーは１マス移動する。」
  // ⚠ 「最後のロックはできない」＝7色目になるスロットは除く（LOCK_ONE_HAND_CARD_EXCEPT_FINAL
  //   が元からそうなっている＝セレナーデと同じ）。
  "1st-yellow-privilege": {
    arrival: {
      wealth: { min: 3 },
      actions: [{ verb: VERBS.LOCK_ONE_HAND_CARD_EXCEPT_FINAL, lockArea: true, optional: true }],
    },
    handEffectOptions: [
      {
        id: "1st-privilege-lock",
        labelKey: "cef.opt.fePrivilegeLock",
        wealth: { min: 3 },
        requiresLockableCardAvailable: true,
        actions: [{ verb: VERBS.LOCK_ONE_HAND_CARD_EXCEPT_FINAL, lockArea: true, optional: true }],
      },
      {
        id: "1st-privilege-move",
        labelKey: "cef.opt.fePrivilegeMove",
        wealth: { min: 3 },
        actions: [{ verb: VERBS.MOVE_CHOSEN_PLAYER_ONE_CELL }],
      },
    ],
  },

  // ロックチェンジ（黄・7枚）
  //   到達: 「あなたのロックしているカードを１枚、あなたの手札に加える。そうしたなら、
  //         あなたのロックエリアにカードを１枚ロックする、ただし最後のロックはできない。」
  //   手札: 「この効果はいつでも使える。このカードを捨てる。上記の到達時の効果を得る。」
  // 🔴 「そうしたなら」＝戻せた時だけロックする（stopIfPreviousFailed）。
  //   ⓘ 戻した1枚をそのまま置き直すこともできる（印字に除外が無い）。それでも
  //     **色を変えたい時に役に立つ**のがこのカードの狙い。
  "1st-yellow-lock-change": {
    arrival: {
      actions: [
        { verb: VERBS.PICKUP_OWN_LOCKED_TO_HAND },
        { verb: VERBS.LOCK_ONE_HAND_CARD_EXCEPT_FINAL, lockArea: true, stopIfPreviousFailed: true },
      ],
    },
    handEffect: {
      usableAnytime: true,
      usableAnytimeLabel: "この効果はいつでも使える。",
      keepsCardOnUse: true,
      actions: [{ verb: VERBS.DISCARD_SELF }, { verb: VERBS.INHERIT_ARRIVAL_ACTIONS }],
    },
  },

  // 建設バブル（緑・7枚）【状況】
  //   常時: 「【状況】プレイヤー全員は、自分のターン開始時にカードの置かれていない２マスに
  //         自分の手札または山札からカードを裏向きで１枚ずつ置く。」
  // ⚠ 「カードの置かれていない」＝カードが無いだけで**駒はいてよい**（requireNoPiece: false）。
  "1st-green-bubble": {
    situation: {
      actions: [
        { verb: VERBS.PLACE_DECK_CARDS_IN_CHOSEN_CELLS, count: 2, requireNoPiece: false, allowHand: true },
      ],
    },
    arrival: {
      addsCardToHandAfter: false,
      // 🔴【続き783】ユーザー指示「状況カードすべての到達効果の冒頭に「１枚ドロー。」を追加しよう」。
      //   ⚠ **印刷されたカードには書かれていない**（デジタル版だけの調整）。カードの補足に明記してある。
      //   ⚠ 手札効果「上記の到達時の効果を得る。」は到達効果をそのまま得るので、**手札から使った時も引く**。
      //   🔴 arrivalOnly: **手札効果には引き継がない**（ユーザー判断 2026-11-21
      //     「手札効果の時は引かないようにしよう！」）。印字の手札効果「上記の到達時の効果を得る。」が
      //     指しているのは**印字の到達効果**＝場の中央に置くだけ、なので筋が通る。
      actions: [
        { verb: VERBS.DRAW, count: 1, target: TARGETS.SELF, arrivalOnly: true },
        { verb: VERBS.PLACE_SELF_AT_BOARD_CENTER },
      ],
    },
    handEffect: {
      keepsCardOnUse: true,
      inheritsArrival: true,
      actions: [{ verb: VERBS.INHERIT_ARRIVAL_ACTIONS }],
    },
  },

  // 苦渋の強盗（青・7枚）
  //   到達: 「【財力≦２】相手ゲートのカードを１枚、あなたの手札に加える。」
  //   手札: 「【財力≦２】１番多くロックしているプレイヤーを１人選び、そのプレイヤーの
  //         ロックしているカード１枚をあなたの手札に加える。このカードを捨てる。このターンを終了する。」
  // ⚠ 印字どおりの順（奪う→捨てる→ターン終了）＝貧しき心と同じ理由で keepsCardOnUse。
  "1st-blue-robbery": {
    arrival: {
      wealth: { max: 2 },
      actions: [{ verb: VERBS.PICKUP_FROM_OPPONENT_GATE }],
    },
    handEffect: {
      wealth: { max: 2 },
      keepsCardOnUse: true,
      actions: [
        { verb: VERBS.STEAL_LOCKED_FROM_MOST_LOCKED },
        { verb: VERBS.DISCARD_SELF },
        { verb: VERBS.END_TURN },
      ],
    },
  },

  // 経済成長（桃・7枚）【状況】
  //   常時: 「【状況】プレイヤーは全員、自分のターン開始時に１枚ドローしてもよい。」
  "1st-pink-growth": {
    situation: {
      actions: [{ verb: VERBS.DRAW, count: 1, optional: true }],
    },
    arrival: {
      addsCardToHandAfter: false,
      // 🔴【続き783】ユーザー指示「状況カードすべての到達効果の冒頭に「１枚ドロー。」を追加しよう」。
      //   ⚠ **印刷されたカードには書かれていない**（デジタル版だけの調整）。カードの補足に明記してある。
      //   ⚠ 手札効果「上記の到達時の効果を得る。」は到達効果をそのまま得るので、**手札から使った時も引く**。
      //   🔴 arrivalOnly: **手札効果には引き継がない**（ユーザー判断 2026-11-21
      //     「手札効果の時は引かないようにしよう！」）。印字の手札効果「上記の到達時の効果を得る。」が
      //     指しているのは**印字の到達効果**＝場の中央に置くだけ、なので筋が通る。
      actions: [
        { verb: VERBS.DRAW, count: 1, target: TARGETS.SELF, arrivalOnly: true },
        { verb: VERBS.PLACE_SELF_AT_BOARD_CENTER },
      ],
    },
    handEffect: {
      keepsCardOnUse: true,
      inheritsArrival: true,
      actions: [{ verb: VERBS.INHERIT_ARRIVAL_ACTIONS }],
    },
  },

  // 裏貴族の賄賂（紫・7枚）
  //   到達: 「相手プレイヤーを１人選ぶ。その相手の手札から無作為に１枚、あなたの手札に加える。
  //         このカードをその相手の手札に加える。」
  //   手札: 「相手プレイヤーがロックを宣言した時に使える。このカードを捨てる。相手がロックしよう
  //         としたカードをあなたの手札に加える。あなたの手札から１枚、その相手の手札に加える。」
  // 🔴 到達は addsCardToHandAfter: false（これ自身は**相手の**手札へ行く）。
  // 🔴 手札効果は**ロック宣言の窓でだけ**使える（やり直しのカギと同じ仕組み）。さらに
  //   「どの札をロックしようとしているか」が分かっている時だけ（requiresLockDeclaredToken）。
  "1st-purple-bribe": {
    handEffectReactiveOnly: true,
    arrival: {
      addsCardToHandAfter: false,
      actions: [{ verb: VERBS.STEAL_RANDOM_AND_GIVE_SELF }],
    },
    handEffect: {
      usableAnytime: true,
      usableAnytimeLabel: "相手プレイヤーがロックを宣言した時に使える。",
      requiresOpponentLockDeclaration: true,
      requiresLockDeclaredToken: true,
      keepsCardOnUse: true,
      actions: [{ verb: VERBS.BRIBE_ON_LOCK_DECLARE }],
    },
  },

  // 大富豪の気紛れ（白・1枚）
  //   到達: 「２枚ドロー。財力の１番多いプレイヤーを１人選び、このカードをそのプレイヤーの
  //         手札に加える。」
  //   手札: 「【財力≧６】相手プレイヤーは全員、自分のロックしているカードを１枚捨て、２枚ドロー。
  //         このカードを捨てる。」
  "1st-white-whim": {
    arrival: {
      addsCardToHandAfter: false,
      actions: [{ verb: VERBS.DRAW, count: 2 }, { verb: VERBS.GIVE_SELF_TO_EXTREME_WEALTH }],
    },
    handEffect: {
      wealth: { min: 6 },
      keepsCardOnUse: true,
      actions: [
        { verb: VERBS.ALL_OPPONENTS_DISCARD_LOCKED_AND_DRAW, draw: 2 },
        { verb: VERBS.DISCARD_SELF },
      ],
    },
  },

  // デプレッション（黒・2枚）【状況】
  //   常時: 「【状況】財力２以上のプレイヤーは全員、自分のターン開始時に自分の手札を１枚捨てる。」
  "1st-black-depression": {
    situation: {
      wealth: { min: 2 },
      actions: [{ verb: VERBS.DISCARD_OWN_HAND_DOWN_TO, count: 1 }],
    },
    arrival: {
      addsCardToHandAfter: false,
      // 🔴【続き783】ユーザー指示「状況カードすべての到達効果の冒頭に「１枚ドロー。」を追加しよう」。
      //   ⚠ **印刷されたカードには書かれていない**（デジタル版だけの調整）。カードの補足に明記してある。
      //   ⚠ 手札効果「上記の到達時の効果を得る。」は到達効果をそのまま得るので、**手札から使った時も引く**。
      //   🔴 arrivalOnly: **手札効果には引き継がない**（ユーザー判断 2026-11-21
      //     「手札効果の時は引かないようにしよう！」）。印字の手札効果「上記の到達時の効果を得る。」が
      //     指しているのは**印字の到達効果**＝場の中央に置くだけ、なので筋が通る。
      actions: [
        { verb: VERBS.DRAW, count: 1, target: TARGETS.SELF, arrivalOnly: true },
        { verb: VERBS.PLACE_SELF_AT_BOARD_CENTER },
      ],
    },
    handEffect: {
      keepsCardOnUse: true,
      inheritsArrival: true,
      actions: [{ verb: VERBS.INHERIT_ARRIVAL_ACTIONS }],
    },
  },

  // 偉大なる大号令（黒・2枚）
  //   到達: 「場の中央の周囲８マスに山札からカードを裏向きで置く。プレイヤー全員は、場の中央の
  //         上下左右（各自ゲートの方角）のマスに移動し、移動先のカードはオープンしない。
  //         プレイヤー全員は、１番手札の少ないプレイヤーの手札枚数になるまで手札を捨てる。」
  //   手札: 「【財力≧５】このカードを捨てる。上記の到達時の効果を得る。」
  // ⚠ 「各自ゲートの方角」は座標から決まるので誰にも聞かない。
  "1st-black-great-order": {
    arrival: {
      actions: [
        { verb: VERBS.PLACE_DECK_CARDS_AROUND_CENTER },
        { verb: VERBS.ALL_PLAYERS_MOVE_TO_CENTER_ADJACENT },
        { verb: VERBS.ALL_PLAYERS_DISCARD_TO_FEWEST },
      ],
    },
    handEffect: {
      wealth: { min: 5 },
      keepsCardOnUse: true,
      actions: [{ verb: VERBS.DISCARD_SELF }, { verb: VERBS.INHERIT_ARRIVAL_ACTIONS }],
    },
  },

  // ── 1st EDITION の Eカード（残り5色） ──

  // 走書の赤歴　ジョイナール（赤）
  //   手札: 「【財力＝０】このターンの通常の移動は２マス移動する。」
  // ⚠ 既存の ANNOUNCE_MOVEMENT_BOOST_THIS_TURN をそのまま使う（ディメンションと同じ仕組み）。
  //   印字は「２マス移動する」で「一気に」が無いが、このアプリは途中のマスに止まる形を
  //   持たないので、行ける先（距離2のマス）は同じになる。
  "eternal-1st-red": {
    handEffect: {
      wealth: { eq: 0 },
      // ⚠ noOpen も atOnce も付けない＝ふつうの「２マス移動する」（1マスずつ2回）。
      //   🔴 以前ここに `plain: true` と書いてあったが、**エンジンも文の生成も読んでいない**
      //     （どちらも noOpen / atOnce が無いことで判断する）＝書き換えても何も変わらない
      //     印だったので外した（続き876）。
      actions: [{ verb: VERBS.ANNOUNCE_MOVEMENT_BOOST_THIS_TURN }],
    },
  },

  // 強欲の絵本　オレギャング（橙）
  //   手札: 「【財力＝１】任意の１マスのカードをすべてあなたの手札に加える。このターンを終了する。」
  "eternal-1st-orange": {
    handEffect: {
      wealth: { eq: 1 },
      actions: [{ verb: VERBS.PICKUP_ALL_AT_CHOSEN_CELL_TO_HAND }, { verb: VERBS.END_TURN }],
    },
  },

  // 黄王学の薦め　ネロイズム（黄）
  //   手札: 「【財力＝２】次のあなたのターン開始時までプレイヤー全員は、財力を１多く計算する。
  //         この効果は１ターンに１度のみ得られる。」
  "eternal-1st-yellow": {
    handEffect: {
      wealth: { eq: 2 },
      usageLimit: { per: "turn", count: 1 },
      actions: [{ verb: VERBS.WEALTH_BONUS_FOR_ALL_UNTIL_NEXT_TURN }],
    },
  },

  // 古紙恋書　ラブック（桃）
  //   手札: 「【財力＝５】相手プレイヤーを１人選ぶ。あなたの手札から任意の枚数選び、
  //         その相手の手札に加える。」
  // ⚠ 「任意の枚数」＝0枚でもよい（選ばなければそこで終わり＝不発）。
  "eternal-1st-pink": {
    handEffect: {
      wealth: { eq: 5 },
      actions: [{ verb: VERBS.GIVE_HAND_CARDS_TO_CHOSEN_PLAYER, count: "any" }],
    },
  },

  // 混沌の論文　カオスペーパー（紫）
  //   手札: 「【財力＝６】相手プレイヤーを１人選ぶ。その相手と手札をすべて交換する。
  //         このターンを終了する。」
  "eternal-1st-purple": {
    handEffect: {
      wealth: { eq: 6 },
      actions: [{ verb: VERBS.SWAP_ENTIRE_HAND_WITH_CHOSEN }, { verb: VERBS.END_TURN }],
    },
  },

  // ===== 1st EDITION ファーストカード（◯のジュエル）7種 =====
  // 🔴 コストは【財力＝１】（あなたの手札の枚数がちょうど１枚）。リメイクの【追色１】とは
  //   別の仕組みで**何も捨てない**ので cost ではなく wealth で書く（src/wealth.js 参照）。
  //   7種とも印字の末尾が「この効果は１ターンに１度のみ得られる。」なので usageLimit を付ける。
  // ⚠ 中身はリメイクのファーストカードとほぼ同じ動詞で足りた。違うのは**赤（１番上／リメイクは
  //   ２番目）**と**青（３枚以上／リメイクは２枚以上）**の2つだけ。
  // ⚠ 到達効果は無い（ファーストカードは山札に入らず、開始時からロックエリアに在る）。

  // 赤のジュエル　ルビナグナ（赤）
  //   手札: 「【財力＝１】捨て場の１番上のカードをあなたの手札に加える。
  //         この効果は１ターンに１度のみ得られる。」
  "first-1st-red": {
    handEffect: {
      wealth: { eq: 1 },
      usageLimit: { per: "turn", count: 1 },
      actions: [{ verb: VERBS.PICKUP_DISCARD_TOP }],
    },
  },

  // 橙のジュエル　カリブランス（橙）
  //   手札: 「【財力＝１】あなたから２マス以内のマスのカードを１枚、あなたの手札に加える。
  //         この効果は１ターンに１度のみ得られる。」
  "first-1st-orange": {
    handEffect: {
      wealth: { eq: 1 },
      usageLimit: { per: "turn", count: 1 },
      actions: [
        {
          verb: VERBS.PICKUP_TO_HAND,
          count: 1,
          withinCells: 2,
          target: { zone: "cell", selection: TARGET_SELECTIONS.CHOOSE, count: 1 },
        },
      ],
    },
  },

  // 黄のジュエル　ルミナジア（黄）
  //   手札: 「【財力＝１】あなたから２マス以内のマスのカードを４枚までオープンしてもよい。
  //         この効果は１ターンに１度のみ得られる。」
  "first-1st-yellow": {
    handEffect: {
      wealth: { eq: 1 },
      usageLimit: { per: "turn", count: 1 },
      actions: [{ verb: VERBS.FLIP_UP_TO_N_WITHIN_RANGE, withinCells: 2, maxCount: 4 }],
    },
  },

  // 緑のジュエル　ネオリーフィア（緑）
  //   手札: 「【財力＝１】２枚ドローして、それらをすべて公開する。ターン終了時、手札の
  //         それらのカードを捨てる。この効果は１ターンに１度のみ得られる。」
  "first-1st-green": {
    handEffect: {
      wealth: { eq: 1 },
      usageLimit: { per: "turn", count: 1 },
      actions: [{ verb: VERBS.PUBLIC_DRAW_THEN_DISCARD_AT_TURN_END, count: 2 }],
    },
  },

  // 青のジュエル　ラピスティア（青）
  //   手札: 「【財力＝１】手札が３枚以上ある相手プレイヤー全員の手札から、カードを無作為に
  //         １枚ずつ選び、それらを捨てる。この効果は１ターンに１度のみ得られる。」
  //   ⚠ リメイクのセレスティアは「２枚以上」。こちらは**３枚以上**（印字どおり）。
  "first-1st-blue": {
    handEffect: {
      wealth: { eq: 1 },
      usageLimit: { per: "turn", count: 1 },
      // 🔴【#702・続き745】ユーザー判断「3枚以上じゃなくて2枚以上にしよう」＝**ルールの変更**。
      //   文（card-text-1st.ja.js）と数（ここ）の**両方**を直さないと、書いてあることと
      //   起きることが食い違う。アートディレクターへの報告控えにも1行入れてある。
      actions: [{ verb: VERBS.DISCARD_RANDOM_FROM_QUALIFYING_OPPONENTS, minHandSize: 2 }],
    },
  },

  // 桃のジュエル　モルガライト（桃）
  //   手札: 「【財力＝１】あなたのロックエリアにカードを１枚ロックする、ただし最後のロックは
  //         できない。この効果は１ターンに１度のみ得られる。」
  //   ⚠ 印字が「あなたのロックエリアに」なので lockArea: true（1st の貴族の特権と同じ語）。
  //   requiresLockableCardAvailable は善処の原則（最後のロックしか候補が無いなら発動宣言
  //   自体ができない）。リメイクのセレナーデと同じ理由で付けてある。
  "first-1st-pink": {
    handEffect: {
      wealth: { eq: 1 },
      usageLimit: { per: "turn", count: 1 },
      requiresLockableCardAvailable: true,
      actions: [{ verb: VERBS.LOCK_ONE_HAND_CARD_EXCEPT_FINAL, lockArea: true }],
    },
  },

  // 紫のジュエル　ラヴェルナイト（紫）
  //   手札: 「【財力＝１】このターンの通常の移動は２マス先に一気に移動する。
  //         この効果は１ターンに１度のみ得られる。」
  "first-1st-purple": {
    handEffect: {
      wealth: { eq: 1 },
      usageLimit: { per: "turn", count: 1 },
      actions: [{ verb: VERBS.ANNOUNCE_MOVEMENT_BOOST_THIS_TURN, atOnce: true }],
    },
  },

  // --- 0thリメイクの限定カード（志炎者7枚・続き781）-------------------------------
  // 🔴 **7枚とも同じ骨**（色だけ違う）。印字:
  //   到達: 「相手全員は、自分の手札から◯のカードを１枚捨て、２枚ドローしてもよい。
  //          １人以上がそうしたなら、〈大きい効果〉。」
  //   手札: 「以下の効果のうち１つ得る。・〈小さい効果〉 ・【志炎】〈大きい効果〉」
  // 🔴 【志炎】＝**払うコストではなく割り込みの窓**（公式サイトの基本用語集）。
  //   「相手が、このカードと同色のカードの**手札効果を使用した直後に限り**、宣言できる」。
  //   ⇒ requiresOpponentSameColorHandEffect が窓を見る（やり直しのカギの
  //     requiresOpponentLockDeclaration と**同じ形**）。usableAnytime が無いと
  //     自分のハンドフェイズ以外で出せないので、必ず対で付ける。
  // ⚠ このカード自身の処遇は書かれていないので**既定どおり**——到達なら手札に加え、
  //   手札効果なら発動時に捨てる（資料「効果カード自身の記載がなければ発動時に捨てる」）。

  // 黄を待つ志炎者　-スキンティラ-（黄）
  //   ⓘ【続き983】**効果が変わった**: 「任意の4マスをオープン」→「自分の足元に山札から表向きで置く」
  //     （小1枚／【志炎】2枚／到達2枚）。オープンではなくなったので withinCells の話も無くなった。
  "cf-yellow-scintilla": {
    arrival: {
      actions: [
        { verb: VERBS.OPPONENTS_MAY_DISCARD_COLOR_AND_DRAW, draw: 2 },
        // 🔴 「１人以上がそうしたなら」＝**捨てた人が1人も居なければ起きない**。
        // 🔴【続き983】ユーザー判断で「任意の4マスをオープン」→
        //   「**自分の足元に山札から2枚表向きで置く**」。
        { verb: VERBS.PLACE_DECK_CARDS_AT_SELF_FACE_UP, count: 2, stopIfPreviousFailed: true },
      ],
    },
    handEffectOptions: [
      // 🔴【続き983】**小さい版も一緒に変える**（7枚の「小さい版／大きい版」の形を保つため。
      //   小だけ残すと、黄だけ小と大が別の種類になって見比べられなくなる）。
      { id: "cf-yellow-scintilla-plain", labelKey: "cef.opt.cfPlaceSelf1", actions: [{ verb: VERBS.PLACE_DECK_CARDS_AT_SELF_FACE_UP, count: 1 }] },
      {
        id: "cf-yellow-scintilla-shien",
        labelKey: "cef.opt.cfShienPlaceSelf2",
        // 🔴 【志炎】の窓でしか宣言できない（相手が同色の手札効果を使った直後）。
        usableAnytime: true,
        usableAnytimeLabelKey: "cef.shienWindow",
        requiresOpponentSameColorHandEffect: true,
        actions: [{ verb: VERBS.PLACE_DECK_CARDS_AT_SELF_FACE_UP, count: 2 }],
      },
    ],
  },

  // 桃を待つ志炎者　-フランマ-（桃）
  //   ⓘ ユーザー判断で**２枚→３枚**（到達と【志炎】の両方・続き766）。相手が2枚引けるぶん釣り合う。
  "cf-pink-flamma": {
    arrival: {
      actions: [
        { verb: VERBS.OPPONENTS_MAY_DISCARD_COLOR_AND_DRAW, draw: 2 },
        // 🔴 「１人以上がそうしたなら」＝**捨てた人が1人も居なければ起きない**。
        { verb: VERBS.DRAW, count: 3, target: TARGETS.SELF , stopIfPreviousFailed: true },
      ],
    },
    handEffectOptions: [
      { id: "cf-pink-flamma-plain", labelKey: "cef.opt.cfDraw1", actions: [{ verb: VERBS.DRAW, count: 1, target: TARGETS.SELF }] },
      {
        id: "cf-pink-flamma-shien",
        labelKey: "cef.opt.cfShienDraw3",
        // 🔴 【志炎】の窓でしか宣言できない（相手が同色の手札効果を使った直後）。
        usableAnytime: true,
        usableAnytimeLabelKey: "cef.shienWindow",
        requiresOpponentSameColorHandEffect: true,
        actions: [{ verb: VERBS.DRAW, count: 3, target: TARGETS.SELF }],
      },
    ],
  },

  // 赤を待つ志炎者　-イグニス-（赤）
  //   ⓘ 任意のNマスの、そこにあるカードを**全部**（積まれている分も表裏も問わず）捨てる。
  "cf-red-ignis": {
    arrival: {
      actions: [
        { verb: VERBS.OPPONENTS_MAY_DISCARD_COLOR_AND_DRAW, draw: 2 },
        // 🔴 「１人以上がそうしたなら」＝**捨てた人が1人も居なければ起きない**。
        { verb: VERBS.DISCARD_ALL_AT_CHOSEN_CELLS, count: 3 , stopIfPreviousFailed: true },
      ],
    },
    handEffectOptions: [
      { id: "cf-red-ignis-plain", labelKey: "cef.opt.cfDiscardCell1", actions: [{ verb: VERBS.DISCARD_ALL_AT_CHOSEN_CELLS, count: 1 }] },
      {
        id: "cf-red-ignis-shien",
        labelKey: "cef.opt.cfShienDiscardCell3",
        // 🔴 【志炎】の窓でしか宣言できない（相手が同色の手札効果を使った直後）。
        usableAnytime: true,
        usableAnytimeLabelKey: "cef.shienWindow",
        requiresOpponentSameColorHandEffect: true,
        actions: [{ verb: VERBS.DISCARD_ALL_AT_CHOSEN_CELLS, count: 3 }],
      },
    ],
  },

  // 橙を待つ志炎者　-ブランド-（橙）
  //   ⓘ 「あなたの隣」＝**前後左右の4マス**（斜めは「周囲」＝総合ルール）。すべて＝積まれている分も全部。
  "cf-orange-brand": {
    arrival: {
      actions: [
        { verb: VERBS.OPPONENTS_MAY_DISCARD_COLOR_AND_DRAW, draw: 2 },
        // 🔴 「１人以上がそうしたなら」＝**捨てた人が1人も居なければ起きない**。
        { verb: VERBS.PICKUP_ADJACENT_CARDS_TO_HAND, count: "all" , stopIfPreviousFailed: true },
      ],
    },
    handEffectOptions: [
      { id: "cf-orange-brand-plain", labelKey: "cef.opt.cfPickAdj1", actions: [{ verb: VERBS.PICKUP_ADJACENT_CARDS_TO_HAND, count: 1 }] },
      {
        id: "cf-orange-brand-shien",
        labelKey: "cef.opt.cfShienPickAdjAll",
        // 🔴 【志炎】の窓でしか宣言できない（相手が同色の手札効果を使った直後）。
        usableAnytime: true,
        usableAnytimeLabelKey: "cef.shienWindow",
        requiresOpponentSameColorHandEffect: true,
        actions: [{ verb: VERBS.PICKUP_ADJACENT_CARDS_TO_HAND, count: "all" }],
      },
    ],
  },

  // 青を待つ志炎者　-カンデラ-（青）
  //   ⓘ ⚠ 手札が２枚以下の人は捨てない（「〜になるように捨てる」の決まり）。
  "cf-blue-candela": {
    arrival: {
      actions: [
        { verb: VERBS.OPPONENTS_MAY_DISCARD_COLOR_AND_DRAW, draw: 2 },
        // 🔴 「１人以上がそうしたなら」＝**捨てた人が1人も居なければ起きない**。
        { verb: VERBS.ALL_OPPONENTS_DISCARD_HAND, downTo: 2 , stopIfPreviousFailed: true },
      ],
    },
    handEffectOptions: [
      { id: "cf-blue-candela-plain", labelKey: "cef.opt.cfOppDiscard1", actions: [{ verb: VERBS.ALL_OPPONENTS_DISCARD_HAND, count: 1 }] },
      {
        id: "cf-blue-candela-shien",
        labelKey: "cef.opt.cfShienOppDiscardTo2",
        // 🔴 【志炎】の窓でしか宣言できない（相手が同色の手札効果を使った直後）。
        usableAnytime: true,
        usableAnytimeLabelKey: "cef.shienWindow",
        requiresOpponentSameColorHandEffect: true,
        actions: [{ verb: VERBS.ALL_OPPONENTS_DISCARD_HAND, downTo: 2 }],
      },
    ],
  },

  // 緑を待つ志炎者　-エンバー-（緑）
  //   ⓘ 🔴 **裏向きのまま**動かす（中身を見てはいけない＝ユーザー確認・続き766）。
  "cf-green-ember": {
    arrival: {
      actions: [
        { verb: VERBS.OPPONENTS_MAY_DISCARD_COLOR_AND_DRAW, draw: 2 },
        // 🔴 「１人以上がそうしたなら」＝**捨てた人が1人も居なければ起きない**。
        { verb: VERBS.MOVE_FACEDOWN_CARDS_TO_OTHER_CELLS, count: 2 , stopIfPreviousFailed: true },
      ],
    },
    handEffectOptions: [
      { id: "cf-green-ember-plain", labelKey: "cef.opt.cfMoveFacedown1", actions: [{ verb: VERBS.MOVE_FACEDOWN_CARDS_TO_OTHER_CELLS, count: 1 }] },
      {
        id: "cf-green-ember-shien",
        labelKey: "cef.opt.cfShienMoveFacedown2",
        // 🔴 【志炎】の窓でしか宣言できない（相手が同色の手札効果を使った直後）。
        usableAnytime: true,
        usableAnytimeLabelKey: "cef.shienWindow",
        requiresOpponentSameColorHandEffect: true,
        actions: [{ verb: VERBS.MOVE_FACEDOWN_CARDS_TO_OTHER_CELLS, count: 2 }],
      },
    ],
  },

  // 紫を待つ志炎者　-ファウィラ-（紫）
  //   ⓘ 「一気に」＝途中のマスのカードや駒の有無を問わない。強制移動なのでカードの無いマスにも行ける。
  "cf-purple-favilla": {
    arrival: {
      actions: [
        { verb: VERBS.OPPONENTS_MAY_DISCARD_COLOR_AND_DRAW, draw: 2 },
        // 🔴 「１人以上がそうしたなら」＝**捨てた人が1人も居なければ起きない**。
        // 🔴【続き982】ユーザー判断で **2マス → 3マス**（小さい版が1マスなので、1→3 の差が
        //   赤（1→3）・黄（1→4）とそろう。それまで紫だけ 1→2 で、7枚でいちばん差が小さかった）。
        { verb: VERBS.FORCED_MOVE, count: 3, atOnce: true , stopIfPreviousFailed: true },
      ],
    },
    handEffectOptions: [
      { id: "cf-purple-favilla-plain", labelKey: "cef.opt.cfForcedMove1", actions: [{ verb: VERBS.FORCED_MOVE, count: 1 }] },
      {
        id: "cf-purple-favilla-shien",
        labelKey: "cef.opt.cfShienForcedMove3",
        // 🔴 【志炎】の窓でしか宣言できない（相手が同色の手札効果を使った直後）。
        usableAnytime: true,
        usableAnytimeLabelKey: "cef.shienWindow",
        requiresOpponentSameColorHandEffect: true,
        actions: [{ verb: VERBS.FORCED_MOVE, count: 3, atOnce: true }],
      },
    ],
  },

  // --- 旧0th EDITION（第2版 2026.04）通常カード・続き788 ------------------------
  // 🔴 計画書は [docs/0th-effects-plan.md](docs/0th-effects-plan.md)。
  //   ここに入れたのは「**既にある動詞で足りる**」分と、A の節（１マス移動）。
  //   残り（B・C・D の節）は**まだ**＝カードは出るが自己申告で遊ぶ。
  // ⚠ 旧0th は**管理者だけ**が選べるセット。遊んでいる人の画面は変わらない。

  // ダッシュ（赤）
  //   ● 「１マス移動する。」 ■ 「このターン、通常の移動をしたなら、１マス移動する。」
  //   🔴 **強制移動ではない**（ユーザー確認済み 2026-11-19）＝移動先は本人が選び、到達も起きる。
  //     `MOVE_CHOSEN_PLAYER_ONE_CELL` が元からその作りなので、`self: true` で自分に当てる。
  //   ⚠ ■の「通常の移動をしたなら」は**接触を数えない**（requiresNormalMoveThisTurn）。
  "0th-red-dash": {
    arrival: { actions: [{ verb: VERBS.MOVE_CHOSEN_PLAYER_ONE_CELL, self: true }] },
    // 🔴🔴【#768・続き800】報告「ダッシュの手札効果が使えない」。
    //   **フェイズの順番は lock → hand → move**（phase-automation.js の PHASES）。
    //   ハンドフェイズはムーブフェイズの**前**なので、`requiresNormalMoveThisTurn`
    //   （このターンに通常の移動をしたか）は自分のハンドフェイズでは**原理的に一度も真に
    //   ならない** ＝ この札は一度も使えなかった。
    //   ⇒ 「宣言しておいて、このターンの通常の移動のあとに１マス多く歩ける」形にする。
    //     `ANNOUNCE_MOVEMENT_BOOST_THIS_TURN` の `plain`（＝一気にではなく **1マスずつ2回**）は
    //     貧民の行進■・走書の赤歴 ジョイナールが既に使っている仕組み。
    //   ⚠ **接触で終えたターンは歩数を使わない**ので、「通常の移動をしたなら」の条件は
    //     この形でもそのまま守られる（接触しただけでは1マス多く歩けない）。
    handEffect: {
      // ⚠ noOpen も atOnce も付けない＝ふつうの「２マス移動する」（1マスずつ2回）。
      //   🔴 以前ここに `plain: true` と書いてあったが、**エンジンも文の生成も読んでいない**
      //     （どちらも noOpen / atOnce が無いことで判断する）＝書き換えても何も変わらない
      //     印だったので外した（続き876）。
      actions: [{ verb: VERBS.ANNOUNCE_MOVEMENT_BOOST_THIS_TURN }],
    },
  },

  // ちょっと待った！（紫）
  //   ● 「移動前のマスに強制移動する。移動先のカードはオープンしない。１マス移動する。」
  //   🔴 **前半だけが強制移動**。後半の「１マス移動する」は強制移動ではない（取り違えやすい）。
  //   ■ 「【追色１】相手が最後のロックを宣言した時に使える。相手がロックしようとした
  //      カードを捨てる。その相手はこのターンにロックできない。」
  //     🔴 **効果データには乗らない。** ゴメンナサイッ！（purple-sorry）とまったく同じ窓
  //       （最後のロックの全員承認）に割り込むので、main.js の
  //       findWaitAMomentEligibility / useWaitAMomentOnFinalLock に直接実装してある。
  //     ⚠ handEffectReactiveOnly ＝**ハンドフェイズの自己申告では絶対に使えない**
  //       （handEffect を持たない札なので、この印が無いと説明が出ない）。
  "0th-purple-wait": {
    handEffectReactiveOnly: true,
    arrival: {
      // 🔴【#836・続き869】**デジタル版だけ、文の先頭に「これをあなたの手札に加える。」を足した**
      //   （ユーザー判断2026-11-27）。604.3「カード自身の処遇が記載されている場合は 604.2 では
      //   なくその記載に従う」＋112.1「句点ごとに順に処理する」＝**先頭に書けば効果より先に
      //   手札へ入る**（先例は1st 貧民の行進）。⇒ 先に抜けるのでこの札のマスが**空になり**、
      //   続く「１マス移動する」で**戻れなくなる**（506.2「カードの無いマスには移動できない」）。
      //   ＝#835「ちょっと待ったに何度も乗れる」が、歯止めではなく**ルールとして**起きなくなる。
      //   ⚠ 印字には無い一文。**消すと #835 が戻る。**
      addsCardToHandFirst: true,
      actions: [
        { verb: VERBS.FORCED_MOVE_TO_PREVIOUS_CELL, noArrival: true },
        { verb: VERBS.MOVE_CHOSEN_PLAYER_ONE_CELL, self: true },
      ],
    },
  },

  // 神鳴 -カミナリ-（黄）
  //   ● 「あなたのゲートに強制移動する。移動先のカードはオープンしない。」
  //   ■ 「任意の１マスのカードをすべて捨てる。」
  "0th-yellow-thunder": {
    arrival: { actions: [{ verb: VERBS.FORCED_MOVE_TO_OWN_GATE, noArrival: true }] },
    handEffect: { actions: [{ verb: VERBS.DISCARD_ALL_AT_CHOSEN_CELL }] },
  },

  // 盗賊の技 -スティール-（黄）
  //   ● 「１番多くロックしているプレイヤーを１人選ぶ。そのプレイヤーの手札から無作為に１枚、
  //      あなたの手札に加える。」 ■ 「上記の到達効果を得る。」
  //   ⚠ リトルマウス（0th拡張）は2枚。こちらは**1枚**。
  "0th-yellow-steal": {
    arrival: { actions: [{ verb: VERBS.STEAL_RANDOM_FROM_MOST_LOCKED, count: 1 }] },
    handEffect: { inheritsArrival: true, actions: [{ verb: VERBS.INHERIT_ARRIVAL_ACTIONS }] },
  },

  // カラフルホール（白）
  //   ● 「任意の１マスのカードをすべてあなたの手札に加える。」
  //   ■ 「１番多くロックしているプレイヤーを１人選ぶ。そのプレイヤーのロックしている１枚を、
  //      そのプレイヤーに選ばせ、あなたの手札に加える。」
  "0th-white-colorful-hole": {
    arrival: { actions: [{ verb: VERBS.PICKUP_ALL_AT_CHOSEN_CELL_TO_HAND }] },
    handEffect: { actions: [{ verb: VERBS.STEAL_LOCKED_FROM_MOST_LOCKED }] },
  },

  // 富裕層の気まぐれ（緑）
  //   ● 「手札が３枚以上ある全員は、自分の手札から１枚を、カードの置かれていない任意のマスに
  //      裏向きで置く。置けなかったカードは捨てる。」 ■ 「上記の到達効果を得る。」
  "0th-green-rich-whim": {
    // 🔴【#756・続き800】`handOnly` ＝ 山札からは置けない（印字「自分の手札から１枚を」）。
    //   `minHandSize` も**これまで誰も読んでいなかった**ので、動詞の側で読むようにした。
    arrival: { actions: [{ verb: VERBS.ALL_PLAYERS_PLACE_ONE_CARD_IN_EMPTY_CELL, minHandSize: 3, handOnly: true }] },
    handEffect: { inheritsArrival: true, actions: [{ verb: VERBS.INHERIT_ARRIVAL_ACTIONS }] },
  },

  // 民の道の建設（緑）
  //   ● 「カードの置かれていない任意の５マスに山札から１枚ずつ裏向きで置く。」
  //   ⚠ ■（裏向きのまま2枚を動かす）は**まだ**＝B の節。
  //   ■ 「相手の周囲以外の任意の２マスの裏向きのカードを２枚選ぶ。
  //      その２枚を裏向きのまま、カードの置かれていない任意の２マスに置く。」
  //     🔴 志炎者 緑と**同じ動詞**。違うのは絞り2つ（取る側＝相手の周囲以外／置く側＝カードが無いマス）。
  "0th-green-peoples-road": {
    arrival: { actions: [{ verb: VERBS.PLACE_DECK_CARDS_IN_CHOSEN_CELLS, count: 5 }] },
    handEffect: {
      actions: [
        {
          verb: VERBS.MOVE_FACEDOWN_CARDS_TO_OTHER_CELLS,
          count: 2,
          excludeAroundOpponents: true,
          destOnlyCardless: true,
        },
      ],
    },
  },

  // 誰かの好きな花（桃）
  //   ● 「相手を１人選ぶ。これをその相手の手札に加える。このターンにこれがオープンされたのなら、１枚ドロー。」
  //     🔴 **「このターンにこれがオープンされたのなら」は、到達から走っている限りほぼ必ず真**
  //       （到達効果は「駒が乗って、裏向きならめくれた」時に起きる）。元から表向きだった札に
  //       乗った時だけ偽になり得るが、engine は「めくったか」を知らない。
  //       ⇒ **引く**側に倒す（印字の条件が満たされている場合の方が多く、善処の原則にも合う）。
  //       ⚠ この判断は**カードの補足にも書いてある**（後から読む人が迷わないように）。
  //   ⚠ ■（1番多くロックしている人の周囲へ表向きで置く）は**まだ**。
  "0th-pink-favorite-flower": {
    arrival: {
      // これ自身は相手へ渡すので、自分の手札には加えない。
      addsCardToHandAfter: false,
      actions: [
        { verb: VERBS.GIVE_SELF_TO_CHOSEN_OPPONENT },
        // 🔴【続き796】「このターンにこれがオープンされたのなら、１枚ドロー。」
        //   **先例があった**——バスストップ（0th拡張）の 。
        //   推測で「だいたい真だから引く」にしていたのを、**印字どおりの条件**に直した。
        //   ⚠ 前の行動（渡す）が不発なら引かない。
        { verb: VERBS.DRAW_IF_OPENED_THIS_TURN, count: 1, stopIfPreviousFailed: true },
      ],
    },
    // ■ 「１番多くロックしているプレイヤーを１人選ぶ。そのプレイヤーの周囲の、
    //    プレイヤーのいないマスにこれを表向きで置く。１枚ドロー。」
    handEffect: {
      keepsCardOnUse: true, // これ自身を盤面へ置くので手札へ戻さない
      actions: [
        { verb: VERBS.PLACE_SELF_AROUND_MOST_LOCKED },
        { verb: VERBS.DRAW, count: 1, target: TARGETS.SELF, stopIfPreviousFailed: true },
      ],
    },
  },

  // 仕掛けられた罠（青）
  //   ● 「あなたの手札を半分捨てる。」 ⚠ ■は**まだ**＝B の節。
  //   ■ 「これをあなたの周囲以外の任意のマスに裏向きで置く。そのマスの周囲のカードから１枚選び、捨てる。」
  //     ⚠ 「あなたの周囲以外」は既にある `excludeSurrounding` で足りた（迷いの森と同じ）。
  "0th-blue-set-trap": {
    arrival: { actions: [{ verb: VERBS.DISCARD_HALF_HAND }] },
    handEffect: {
      // ⚠ これ自身を盤面へ置くので、使った後に手札へ戻さない。
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: false,
          destination: { selection: TARGET_SELECTIONS.CHOOSE, excludeSurrounding: true },
        },
        { verb: VERBS.DISCARD_ONE_CARD_AROUND_LAST_PLACED, stopIfPreviousFailed: true },
      ],
    },
  },

  // 欲しがりの吊り橋（青）
  //   ● 2択。どちらも既にある動詞で足りる。 ⚠ ■は**まだ**＝B の節。
  "0th-blue-greedy-bridge": {
    arrivalOptions: [
      // 🔴【#755・続き797】報告「手札がないのに一枚捨てるを選べてた」＋「今後新カードを追加する時も気をつけて」。
      //   **選んでも何も起きない選択肢は出さない**（善処の原則）。手札が1枚も無ければこの枝は選べない。
      { id: "0th-bridge-discard", labelKey: "cef.opt.0thBridgeDiscard", requiresMinHandSize: 1, actions: [{ verb: VERBS.DISCARD_ONE_HAND_CARD }] },
      { id: "0th-bridge-back", labelKey: "cef.opt.0thBridgeBack", actions: [{ verb: VERBS.FORCED_MOVE_TO_PREVIOUS_CELL, noArrival: true }] },
    ],
    // ■ 「これをあなたの周囲以外の任意のマスに裏向きで置く。そのマスの周囲のカードから
    //    １枚選び、これの直下に置く。」
    //   ⚠ 仕掛けられた罠■と**同じ形**（置く所まで一緒）。違うのは「捨てる」か「直下へ置く」か。
    handEffect: {
      keepsCardOnUse: true,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: false,
          destination: { selection: TARGET_SELECTIONS.CHOOSE, excludeSurrounding: true },
        },
        { verb: VERBS.MOVE_ONE_CARD_AROUND_LAST_PLACED_UNDER_SELF, stopIfPreviousFailed: true },
      ],
    },
  },

  // 誰かの落とし物（橙）
  //   ● 「１枚ドロー。」 ⚠ ■（相手のゲートへ置く）は**まだ**＝B の節。
  // 反撃（赤）
  //   ● 「あなたの手札が１番少ないなら、２枚ドローし、あなたの手札を１枚捨てる。」
  //     🔴 `DRAW_IF_LOWEST_WEALTH` は**財力＝手札の枚数**（`getWealth().base` が手札の数）なので、
  //       「手札が1番少ない」と**まったく同じ条件**。新しい動詞は要らない。
  //     ⚠ 引けなかった（1番少なくない）なら捨てない＝`stopIfPreviousFailed`。
  //   ■ 「あなたへの接触の宣言時に使える。その接触を無効にする。あなたはその相手に接触する。」
  //     🔴 **効果データには乗らない。** カウンターロック（red-counter-lock）とまったく同じ窓
  //       （接触の承認）に割り込むので、main.js の
  //       findCounterattackToken / useCounterattackOnContact に直接実装してある。
  //     ⚠ handEffectReactiveOnly ＝**ハンドフェイズの自己申告では絶対に使えない**。
  "0th-red-counterattack": {
    handEffectReactiveOnly: true,
    arrival: {
      actions: [
        { verb: VERBS.DRAW_IF_LOWEST_WEALTH, count: 2 },
        { verb: VERBS.DISCARD_ONE_HAND_CARD, stopIfPreviousFailed: true },
      ],
    },
  },

  //   ■ 「相手を１人選ぶ。これをその相手のゲートに裏向きで置く。１枚ドロー。」
  "0th-orange-lost-item": {
    arrival: { actions: [{ verb: VERBS.DRAW, count: 1, target: TARGETS.SELF }] },
    handEffect: {
      // ⚠ これ自身を盤面へ置くので、使った後に手札へ戻さない。
      keepsCardOnUse: true,
      actions: [
        { verb: VERBS.PLACE_SELF_AT_CHOSEN_OPPONENT_GATE },
        { verb: VERBS.DRAW, count: 1, stopIfPreviousFailed: true },
      ],
    },
  },

  // フォース（橙）
  //   ● 「あなたの隣の１枚をあなたの手札に加える。」 ⚠ ■（距離の縛りが無い移動）は**まだ**＝A の節。
  //   ■ 「【追色１】相手を１人選ぶ。その相手をカードの置かれた任意のマスへ移動する。」
  "0th-orange-force": {
    arrival: { actions: [{ verb: VERBS.PICKUP_ADJACENT_CARDS_TO_HAND, count: 1 }] },
    handEffect: {
      // 【追色１】＝同じ色の手札を1枚捨てる。
      cost: { verb: VERBS.DISCARD_SAME_COLOR, count: 1 },
      actions: [{ verb: VERBS.MOVE_CHOSEN_OPPONENT_TO_ANY_CARD_CELL }],
    },
  },

  // 強欲なパレット（黒）
  //   ● 「あなたの手札をすべて捨てる。」 ⚠ ■（いつでも使える・全員に2択）は**まだ**＝D の節。
  // いろ落ちガエル（黒）
  //   ● 「全員は手札をすべて捨てる。１番少なくロックしているプレイヤーを１人選ぶ。
  //      これをそのプレイヤーの手札に加える。」
  //     ⚠ これ自身は渡すので、自分の手札には加えない。
  //     ⚠ 全員が捨てる処理は既にある動詞（色落ちキャットと同じ）を count 0 で使う。
  //     🔴【続き804】ここは `drawCount: 0` と書いていた。あの動詞が読むのは **`count`** なので
  //       **印が1つ効いていなかった**（引く枚数はたまたま0になるが、お知らせが
  //       「undefined 枚ドローしました」になっていた）。`tools/check-action-flags.mjs` が見つけた。
  //   ■ 「１番多くロックしている全員は、自分のロックしている１枚を選んで捨てる。
  //      あなたの手札をすべて捨てる。」
  // なないろのあめ（白）
  //   ● 「カードのないすべてのマスに山札から１枚ずつ裏向きで置く。」
  //   ■ 「場の任意の縦または横１列（７マス）を選ぶ。その列に山札から１枚ずつ裏向きで置く。」
  "0th-white-rainbow-rain": {
    arrival: { actions: [{ verb: VERBS.PLACE_DECK_CARDS_AT_ALL_CARDLESS_CELLS }] },
    handEffect: { actions: [{ verb: VERBS.PLACE_DECK_CARDS_ALONG_CHOSEN_LINE }] },
  },

  "0th-black-faded-frog": {
    arrival: {
      addsCardToHandAfter: false,
      actions: [
        { verb: VERBS.ALL_PLAYERS_DISCARD_HAND_AND_DRAW, count: 0 },
        { verb: VERBS.GIVE_SELF_TO_FEWEST_LOCKED },
      ],
    },
    handEffect: {
      actions: [
        { verb: VERBS.MOST_LOCKED_EACH_DISCARD_ONE_LOCKED },
        { verb: VERBS.DISCARD_OWN_HAND },
      ],
    },
  },

  //   ■ 「いつでも使える。色を１色宣言する。相手全員は以下の効果のうち１つ得る。
  //      ・自分の手札から宣言色の１枚を選び、あなたの手札に加える。・自分の手札を３枚捨てる。」
  "0th-black-greedy-palette": {
    arrival: { actions: [{ verb: VERBS.DISCARD_OWN_HAND }] },
    handEffect: {
      // 「いつでも使える」＝自分のハンドフェイズ以外でも出せる。
      usableAnytime: true,
      usableAnytimeLabel: "いつでも使える。",
      actions: [
        { verb: VERBS.DECLARE_COLORS, count: 1 },
        { verb: VERBS.OPPONENTS_CHOOSE_GIVE_COLOR_OR_DISCARD, discardCount: 3, stopIfPreviousFailed: true },
      ],
    },
  },

  // 情報開示（桃）
  //   ■ 「２枚ドローして、それらを公開する。それらの手札効果はこのターン使うことができない。」
  //   ⚠ ●（中央と四隅を一度に開ける）は**まだ**＝C の節（同時に複数の到達が起きる順番を決める必要）。
  "0th-pink-disclosure": {
    // 🔴 ● 「場の中央と四隅のカードをオープンする。オープンするカードが１枚もないなら、
    //      任意の１マスのカードをオープンする。」
    //   **ユーザー裁定（2026-11-21）**:「到達したプレイヤーが、場の四隅と中央の中から
    //   **１マスずつ選択してオープンしていきます**。」⇒ 到達は1枚ずつ順に起きる。
    //   ⚠ ぶら下がり節は「5マスとも開けるものが無かった時」だけ通る（stopIfPreviousFailed の裏返し
    //     ＝前が**成功したら**やらない）ので、`onlyIfPreviousFailed` で書く。
    arrival: {
      actions: [
        {
          verb: VERBS.FLIP_AT_FIXED_CELLS_ONE_BY_ONE,
          // ⚠ 盤は7x7。中央 (3,3) と四隅 (0,0)(0,6)(6,0)(6,6)。
          cells: [
            { row: 3, col: 3 },
            { row: 0, col: 0 },
            { row: 0, col: 6 },
            { row: 6, col: 0 },
            { row: 6, col: 6 },
          ],
        },
        // 「１枚もないなら、任意の１マスのカードをオープンする。」
        // ⚠ 範囲を渡さない＝場の49マス（0th拡張「色よ、笛」と同じ形）。
        { verb: VERBS.FLIP_UP_TO_N_WITHIN_RANGE, maxCount: 1, optional: false, onlyIfPreviousFailed: true },
      ],
    },
    handEffect: {
      actions: [{ verb: VERBS.PUBLIC_DRAW_DISABLE_HAND_EFFECTS_CONDITIONAL_DISCARD, count: 2, noConditionalDiscard: true }],
    },
  },

  // 予言者の技 -アポカリプス-（紫）
  //   ● 「あなたの手札から１枚を、あなたの周囲の任意のマスに裏向きで置く。」
  //   🔴 「周囲」＝斜めも含む**8マス**。`withinCells` は別の選び方専用で距離もマンハッタンなので、
  //     `onlySurrounding` を engine に足した（続き789）。
  //   ⚠ ■（2色宣言して繰り返す）は**まだ**＝C の節。
  "0th-purple-apocalypse": {
    arrival: {
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "hand",
          faceUp: false,
          destination: { selection: TARGET_SELECTIONS.CHOOSE, onlySurrounding: true },
        },
      ],
    },
    // ■ 「色を２色宣言する。１枚ドローして公開する。そのカードが宣言色なら、ここまでを繰り返す。」
    //   ⚠ 「色」を宣言するので、白黒（無色）は宣言できない（declareColors 側が7色だけ出す）。
    //   ⚠ 「なないろの欠片」はすべての色を兼ねる＝必ず当たり（カードの補足どおり）。
    handEffect: {
      actions: [{ verb: VERBS.DECLARE_AND_PUBLIC_DRAW_REPEAT, colorCount: 2 }],
    },
  },

  // にじいろの呪い（黒）
  //   ★ 「これの置かれたロックエリアへのロックには、同色のカードが２枚以上必要になる…」
  //     🔴 ★は**ロックの判定そのもの**なので、効果データではなく phase-automation.js の
  //       `isCardLockable` に入れてある（烙印と同じ形・続き789）。
  //   ● 「あなたの空いているロックエリアに、これを表向きで置く。」
  //     ⚠ 烙印（black-contract-brand）の到達と**同じ一文**なので、同じ仕掛けを使う。
  //   ⚠ ■（1番多くロックしている人が上記の到達効果を得る）は**まだ**＝D の節。
  "0th-black-rainbow-curse": {
    arrival: {
      addsCardToHandAfter: false,
      actions: [
        {
          verb: VERBS.PLACE_CARD,
          source: "self",
          faceUp: true,
          destination: { selection: TARGET_SELECTIONS.OWN_EMPTY_LOCK_SLOTS },
        },
      ],
    },
    // ■ 「１番多くロックしているプレイヤーを１人選ぶ。そのプレイヤーは上記の到達効果を得る。」
    //   ⚠ ★（ロックに同色2枚以上が要る）は**カードに付いてくる決まり**なので、
    //     選ばれた相手のロックエリアでもそのまま効く（phase-automation.js 側）。
    handEffect: {
      keepsCardOnUse: true,
      actions: [{ verb: VERBS.MOST_LOCKED_GAINS_LOCK_PLACEMENT }],
    },
  },

};

// --- 効果データ → 表示テキスト生成 -----------------------------------------------------
// ユーザー確認済み方針「効果を修正したら効果文も毎回上書き生成される（＝そもそも保存せず
// 毎回その場で計算する）」。動詞ごとにテンプレート文を持たせる方式（1つの万能組み立て
// ロジックにはしない——日本語は助数詞・語順が動詞ごとに変わるため）。
// 生成される文章は今の説明書の言い回しほど自然ではない、やや機械的な文になる想定
// （フレーバーテキストΩは別枠のまま人力で書く）。

// ユーザー要望「効果文が生成される」を実際の説明書の言い回しに近づけるための微調整。
// 説明書（docs/cards.md）は数字を全角（１２３…）で書く慣習のため、生成テキストでも
// 半角の数値をそのまま埋め込まず全角に変換する。
const FULLWIDTH_DIGITS = "０１２３４５６７８９";
function toFullWidthNumber(n) {
  // 🔴 1st EDITION の【財力＝S】。枚数・マス数が「その場の財力」で決まるアクションは
  //   データ側に count: "wealth" と書く（card-effect-engine.js の amountOf が実際の数にする）。
  //   文に出す時は印字どおり **半角の S**（数字ではなく記号なので全角にしない＝【追色S】と同じ）。
  if (n === "wealth") return "S";
  return String(n).replace(/[0-9]/g, (d) => FULLWIDTH_DIGITS[Number(d)]);
}

function renderTargetLabel(target) {
  if (target === TARGETS.ALL_OPPONENTS) return "相手全員は";
  // なないろの巨光専用: docs/cards.mdの実際の文言は「全員は」ではなく「全員、」
  // （読点区切り）になっている。ALL_OPPONENTSとは別の言い回しのため区別する。
  if (target === TARGETS.ALL_PLAYERS) return "全員、";
  return ""; // 自分が主語の場合、既存の説明書と同じく主語を省略する
}

function renderAction(action, context) {
  const count = toFullWidthNumber(action.count);
  switch (action.verb) {
    case VERBS.MOVE:
      // atOnce（一気に）: 中間マスの状態を無視して直接ワープする、実際に挙動が変わる
      // 条件（ユーザー指摘、単なる言い回しの違いではない）。falseなら1マスずつの
      // 通常移動をcount回繰り返す想定（各回で移動先にカードが必要、到達判定も毎回発生）。
      return action.atOnce ? `${count}マス先に一気に移動する。` : `${count}マス移動する。`;
    case VERBS.DRAW:
      // 1st EDITION（経済成長の【状況】）「…１枚ドローしてもよい。」
      return `${renderTargetLabel(action.target)}${count}枚ドロー${action.optional ? "してもよい。" : "。"}`;
    case VERBS.PICKUP_DISCARD_SECOND_FROM_TOP:
      return "捨て場の１番上から２番目のカードをあなたの手札に加える。";
    case VERBS.PICKUP_DISCARD_TOP:
      return "捨て場の１番上のカードをあなたの手札に加える。";
    case VERBS.FLIP_UP_TO_N_WITHIN_RANGE:
      // 色寄せの笛: withinCells を渡さない（＝場の全体）・optional:false（＝必ず）の形。
      if (action.withinCells == null) {
        return `任意の${toFullWidthNumber(action.maxCount)}マスのカードをオープンする。`;
      }
      return `${toFullWidthNumber(action.withinCells)}マス以内のカードを${toFullWidthNumber(action.maxCount)}枚までオープンしてもよい。`;
    case VERBS.PICKUP_FACEUP_SAME_COLOR_TO_HAND:
      return "これと同色の、場の表向きのカード１枚をあなたの手札に加える。";
    case VERBS.PLACE_DECK_CARDS_IN_CHOSEN_CELLS: {
      const どのマス = action.requireNoPiece ? "何もない" : "カードの置かれていない";
      // 🔴 1st EDITION（建設バブル）だけ**語順が違う**（印字が「…からカードを裏向きで
      //   １枚ずつ置く。」）。既存の文（大地創造・迷いの森・大盤振舞）は1文字も変えない。
      if (action.allowHand) {
        return `${どのマス}${toFullWidthNumber(action.count)}マスに自分の手札または山札からカードを裏向きで１枚ずつ置く。`;
      }
      const 置く = `${どのマス}${toFullWidthNumber(action.count)}マスに山札から１枚ずつ裏向きで置く。`;
      return action.reveal ? `${置く}それらをオープンする。` : 置く;
    }
    case VERBS.DISCARD_ALL_ADJACENT_CARDS:
      return "あなたの隣のカードをすべて捨てる。";
    case VERBS.DRAW_IF_HAND_ODD:
      // 【#494】奇数／偶数はデータの parity で切り替える（既定は奇数＝元の形）。
      return `あなたの手札が${action.parity === "even" ? "偶数" : "奇数"}枚なら${count}枚ドロー。`;
    case VERBS.PLACE_WHOLE_HAND_AT_CHOSEN_CELL:
      return "場の中央と四隅のマスのうち、プレイヤーのいないマスを１マス選ぶ。あなたの手札をすべて、そのマスの１番上に置く。";
    case VERBS.DRAW_PER_FACEDOWN_AT_CHOSEN_CELL:
      return "任意の１マスを選ぶ。そのマスの裏向きのカードの枚数分ドロー。";
    case VERBS.DISCARD_OWN_HAND_DOWN_TO:
      // 1st EDITION で2つ足した書き方（印字に合わせて文も分ける）:
      //   count ＝「ちょうどN枚捨てる」／ random ＝「無作為に」。
      if (action.count != null) {
        return `あなたの手札を${action.random ? "無作為に" : ""}${count}枚捨てる。`;
      }
      if (action.random) return `あなたの手札を${toFullWidthNumber(action.keep)}枚以下になるように無作為に捨てる。`;
      return `あなたの手札が${toFullWidthNumber(action.keep)}枚になるように捨てる。`;
    case VERBS.DISCARD_ANY_HAND_THEN_DRAW_SAME:
      return "あなたの手札を任意の枚数捨ててもよい。捨てた枚数分ドロー。";
    case VERBS.DRAW_IF_OPENED_THIS_TURN:
      return `このターンにこれがオープンされたのなら、${count}枚ドロー。`;
    case VERBS.PUBLIC_DRAW_TO_BOTTOM_OF_CHOSEN_CELL:
      return `あなたの隣以外の、カードの置かれたマスを${toFullWidthNumber(1)}マス選ぶ。${count}枚ドローして公開する。そのカードを選んだマスの${toFullWidthNumber(1)}番下に表向きで置く。`;
    case VERBS.PLACE_HAND_CARD_AT_BOTTOM_OF_CHOSEN_CELL:
      return `あなたの手札から${count}枚を、カードの置かれた任意のマスの${toFullWidthNumber(1)}番下に表向きで置く。`;
    case VERBS.PLACE_DECK_OR_HAND_CARD_AT_BOTTOM_OF_CHOSEN_CELL:
      // 【#473/#474】足下の隠し財産。印字どおりの2文。数字は全角（他のカードと同じ）。
      return `あなたのいるマス以外の、カードの置かれたマスを${toFullWidthNumber(1)}マス選ぶ。山札または手札から${count}枚を、そのマスの${toFullWidthNumber(1)}番下に表向きで置く。`;
    case VERBS.MOVE_TO_CELL_WITH_NAMED_FACEUP_CARD:
      // ⚠ カード名は action.targetName から取る（このファイルは cards-data.js を import
      //   していない＝getCardDefinition が無い。import すると循環する）。
      return `「${action.targetName}」のあるマスに移動する。`;
    case VERBS.PICKUP_NAMED_CARD_AT_OWN_CELL:
      return `その「${action.targetName}」をあなたの手札に加える。`;
    case VERBS.FORCED_MOVE: {
      if (action.repeat === "any")
        return `${action.requireEmpty ? "何もないあなたの隣のマス" : count + "マス"}に強制移動することを、任意の回数繰り返す。`;
      // 1st EDITION（飛空艇アルヴァ）「カードの置かれていない７マス先に一気に強制移動してもよい。」
      if (action.atOnce) {
        const 頭 = action.stopIfPreviousFailed ? "そうしたなら、" : "";
        return `${頭}${action.requireEmpty ? "カードの置かれていない" : ""}${count}マス先に一気に強制移動${action.optional ? "してもよい。" : "する。"}`;
      }
      return `${count}マス強制移動する。${action.noArrival ? "移動先のカードはオープンしない。" : ""}`;
    }
    case VERBS.FORCED_MOVE_TO_PREVIOUS_CELL:
      return "移動前のマスに強制移動する。";
    case VERBS.GATE_CHARGE_PLACE_OR_RETURN:
      return "このターンにこれがオープンされたのなら、これをあなたのゲートに表向きで置く。そうでないなら、移動前のマスに強制移動し、これを捨てる。ただし相手のゲートへは移動できない。";
    case VERBS.END_TURN:
      return "このターンを終了する。";
    case VERBS.PEEK_FACEDOWN_AT_CHOSEN_CELLS:
      return `任意の${count}マスの裏向きのカードの表面を見る。`;
    case VERBS.DECLARE_AND_OPEN_TO_HAND_REPEAT:
      return `色を${toFullWidthNumber(action.colorCount)}色宣言する。プレイヤーのいない１マスの裏向きのカードをオープンし、あなたの手札に加える。そのカードが宣言色なら、ここまでを繰り返す。`;
    case VERBS.DECLARE_AND_OPEN_UP_TO_N_THEN_HAND:
      return `色を${toFullWidthNumber(action.colorCount)}色宣言する。プレイヤーのいない１マスの裏向きのカードをオープンする。そのカードが宣言色なら、ここまでを繰り返す、ただし計${toFullWidthNumber(action.maxCount)}枚までしかオープンできない。${toFullWidthNumber(action.maxCount)}枚目が宣言色なら、それら${toFullWidthNumber(action.maxCount)}枚をあなたの手札に加える。`;
    case VERBS.ALL_PLAYERS_DRAW_AND_PLACE_ONE_AT_CHOSEN_CELL:
      return `プレイヤーのいないマスを${toFullWidthNumber(1)}マス選ぶ。全員は${count}枚ドローし、自分の手札から${toFullWidthNumber(1)}枚をそのマスの${toFullWidthNumber(1)}番上に置く。`;
    case VERBS.MOVE_SELF_BY_RIGHT_NEIGHBOR:
      return `あなたの右隣の相手が、あなたを${count}マス移動させる。`;
    case VERBS.CHOSEN_OPPONENT_DOES_MOVE_PHASE_FOR_YOU:
      return `相手を${toFullWidthNumber(1)}人選ぶ。その相手はムーブフェイズを行う。その相手が到達したカードを自分の手札に加えるなら、代わりにそのカードをあなたの手札に加える。`;
    case VERBS.DISABLE_LOCK_THIS_TURN_FOR_DECLARER:
      return "その相手はこのターンにロックできない。";
    case VERBS.CANCEL_ARRIVAL_EFFECT:
      return "そのカードの効果を無効にし、そのカードを捨てる。";
    case VERBS.REGISTER_PEACE_WISH:
      return `次のあなたのターンの開始時、あなたがこれの上にいて、その間に誰も手札効果を使っていないなら、全員は${count}枚ドローし、これを裏向きにする。そうでないなら、これをあなたの手札に加える。`;
    case VERBS.CONTACT_CHOSEN_OPPONENT_IN_SURROUNDING:
      return `あなたの周囲の相手を${toFullWidthNumber(1)}人選ぶ。その相手に接触する。`;
    case VERBS.PICKUP_ADJACENT_CARDS_TO_HAND:
      return `あなたの隣のマスのカードを${count}枚、あなたの手札に加える。`;
    case VERBS.FORCED_MOVE_TO_SURROUNDING_OF_CHOSEN_OPPONENT:
      return `相手を${toFullWidthNumber(1)}人選ぶ。その相手の周囲に強制移動する。${action.noArrival ? "移動先のカードはオープンしない。" : ""}`;
    case VERBS.STEAL_RANDOM_FROM_MOST_LOCKED:
      return `${toFullWidthNumber(1)}番多くロックしているプレイヤーを${toFullWidthNumber(1)}人選ぶ。そのプレイヤーの手札から無作為に${count}枚、あなたの手札に加える。`;
    case VERBS.END_TURN_IF_OWN_TURN:
      return "あなたのターンに使ったなら、このターンを終了する。";
    case VERBS.PLACE_DECK_CARDS_ON_ADJACENT:
      // 1st EDITION（大盤振舞）「あなたの隣計２マスにあなたの手札から裏向きで１枚ずつ置く。」
      if (action.total != null || action.source === "hand") {
        return `あなたの隣計${toFullWidthNumber(action.total)}マスに${action.source === "hand" ? "あなたの手札" : "山札"}から裏向きで１枚ずつ置く。`;
      }
      return `あなたの隣に山札から${count}枚ずつ裏向きで置く。`;
    case VERBS.ALL_PLAYERS_SET_HAND_SIZE:
      return `${toFullWidthNumber(action.min)}〜${toFullWidthNumber(action.max)}の数字を${toFullWidthNumber(1)}つ選ぶ。全員は手札がその枚数になるようにドローする、または捨てる。`;
    case VERBS.GIVE_SELF_TO_CHOSEN_OPPONENT_WITH_OPTIONS:
      // ⚠ 2つの選択肢は**相手が**選ぶので arrivalOptions（使用者が選ぶ形）では表せない。
      //   文はここに直接書く（印字どおり）。
      return `相手を${toFullWidthNumber(1)}人選ぶ。その相手はこれを自分の手札に加え、以下の効果のうち${toFullWidthNumber(1)}つ得る。\n・自分の手札をすべて捨てる。${toFullWidthNumber(1)}枚ドロー。\n・自分のロックしている${toFullWidthNumber(1)}枚を捨てる。`;
    case VERBS.ALL_PLAYERS_DISCARD_DOWN_TO_THEN_MAY_LOCK:
      return `全員は手札が${toFullWidthNumber(action.keep)}枚以下になるように捨てる。そうしたなら、自分の手札を${toFullWidthNumber(1)}枚ロックしてもよい、ただし最後のロックはできない。`;
    case VERBS.PLACE_DECK_CARDS_IN_CROSS_AND_OPEN_ALL:
      return `このマスから十字方向の計${toFullWidthNumber(action.cellCount)}マスに山札から${count}枚ずつ裏向きで置く。それらをすべてオープンする。`;
    case VERBS.DISCARD_RANDOM_FROM_QUALIFYING_OPPONENTS:
      return `手札が${toFullWidthNumber(action.minHandSize)}枚以上ある相手全員の手札から、無作為に１枚ずつ選び、それらを捨てる。`;
    // --- 0thリメイクの限定カード（志炎者7枚・続き781）---
    case VERBS.OPPONENTS_MAY_DISCARD_COLOR_AND_DRAW:
      return `相手全員は、自分の手札からこれと同色のカードを１枚捨て、${toFullWidthNumber(action.draw ?? 2)}枚ドローしてもよい。`;
    case VERBS.DISCARD_ALL_AT_CHOSEN_CELLS:
      return `任意の${toFullWidthNumber(action.count ?? 1)}マスのカードをすべて捨てる。`;
    case VERBS.ALL_OPPONENTS_DISCARD_HAND:
      return Number.isFinite(action.downTo)
        ? `相手全員は自分の手札が${toFullWidthNumber(action.downTo)}枚になるように捨てる。`
        : `相手全員は自分の手札を${toFullWidthNumber(action.count ?? 1)}枚捨てる。`;
    case VERBS.MOVE_FACEDOWN_CARDS_TO_OTHER_CELLS:
      return `任意の${toFullWidthNumber(action.count ?? 1)}マスの裏向きのカードを、裏向きのまま別のマスに置く。`;
    case VERBS.DISCARD_ALL_AT_CHOSEN_CELL:
      return "任意の１マスのカードをすべて捨てる。";
    case VERBS.PUBLIC_DRAW_THEN_DISCARD_AT_TURN_END:
      return `${count}枚ドローして、それらをすべて公開する。ターン終了時、それらを捨てる。`;
    case VERBS.MOVE_CHOSEN_OPPONENT_ADJACENT_TO_SELF:
      return "相手をあなたの周囲へ移動する。このターンあなたは接触できない。";
    case VERBS.PUBLIC_DRAW_DISABLE_HAND_EFFECTS_CONDITIONAL_DISCARD:
      return `${count}枚ドロー。それらを公開する。それらの手札効果はこのターン使うことができない。その中に橙のカードがあったなら、あなたの手札をすべて捨て、あなたはこのターン移動できない。`;
    case VERBS.ANNOUNCE_MOVEMENT_BOOST_THIS_TURN:
      // 🔴【#714・続き751】「一気に」は言い回しではなく**実際の動きを変える条件**
      //   （途中のマスのカード・駒の有無を問わなくなる）。⇒ **文も動きも atOnce で決める**
      //   （以前は「何も指定が無ければ一気に」が既定だったので、貧民の行進と
      //    走書の赤歴　ジョイナールまで一気に扱われていた）。
      if (action.atOnce) return "このターンの通常の移動は２マス先に一気に移動する。";
      if (action.noOpen) return "このターン通常の移動では２マス移動し、移動先のカードはオープンしない。";
      return "このターンの通常の移動は２マス移動する。"; // plain（既定）
    case VERBS.LOCK_ONE_HAND_CARD_EXCEPT_FINAL:
      // 🔴 1st EDITION（貴族の特権・ロックチェンジ）は印字が「あなたの**ロックエリアに**
      //   カードを１枚ロックする」。リメイク（セレナーデ等）は「あなたの手札を１枚ロックする」。
      //   言い回しが違うだけで中身は同じなので、**データに書いた文言の指定**で切り替える
      //   （stopIfPreviousFailed のような処理用のフラグから文を推測しない）。
      if (action.lockArea) {
        const 頭 = action.stopIfPreviousFailed ? "そうしたなら、" : "";
        return `${頭}あなたのロックエリアにカードを１枚ロック${action.optional ? "してもよい" : "する"}、ただし最後のロックはできない。`;
      }
      return "あなたの手札を１枚ロックする、ただし最後のロックはできない。";
    case VERBS.LOCK_HAND_CARD_INTO_NOIR_SLOT:
      return "これの置かれた色のロックエリアにカードを１枚ロックする。そうしたなら、";
    case VERBS.PICKUP_TO_HAND: {
      const zoneLabel = action.withinCells
        ? `${toFullWidthNumber(action.withinCells)}マス以内の`
        : action.target?.selection === TARGET_SELECTIONS.CHOOSE
          ? `任意の${toFullWidthNumber(action.target.count)}マスの`
          : "";
      if (action.target?.saveAs) context.selections[action.target.saveAs] = action.target;
      // 1st EDITION（フェスティバルの【状況】）「相手プレイヤーの周囲以外のカードを１枚、
      //   自分の手札に加えてもよい。」
      if (action.excludeOpponentSurrounding) {
        return `相手プレイヤーの周囲以外のカードを${toFullWidthNumber(action.count ?? 1)}枚、自分の手札に加え${action.optional ? "てもよい。" : "る。"}`;
      }
      return `${zoneLabel}${count}枚をあなたの手札に加える。`;
    }
    case VERBS.PLACE_CARD: {
      const faceLabel = action.faceUp ? "表向きで" : "裏向きで";
      // source: "self"（ジャンプ台の手札効果等）: 「手札から／山札から○枚」ではなく
      // 「これを」で始まる、このカード自身を指す専用の文型になる。
      if (action.source === "self") {
        // 黒の契約の烙印専用: 実際の文言は「これを」始まりではなく「あなたの空いている
        // ロックエリアに、これを〜置く」という置き場所（ロックエリア）が先に来る語順。
        if (action.destination?.selection === TARGET_SELECTIONS.OWN_EMPTY_LOCK_SLOTS) {
          return `あなたの空いているロックエリアに、これを${faceLabel}置く。`;
        }
        // 0th拡張（ゲートチャージ）: 「これをあなたのゲートに表向きで置く。」
        if (action.destination?.selection === TARGET_SELECTIONS.OWN_GATE) {
          return `これをあなたのゲートに${faceLabel}置く。`;
        }
        // 0th拡張（迷いの森・厳重警戒）: 置き先の条件をそのまま文にする。印字の語順に合わせて
        // 「あなたの隣以外の、プレイヤーのいないマスに」となるよう、隣→駒の順でつなぐ。
        const destLabel = action.destination?.onlyAdjacent
          ? "あなたの隣に"
          : action.destination?.excludeGates
          ? "ゲート以外の任意のマスに"
          : action.destination?.excludeSurrounding
            ? "あなたの周囲以外のマスに"
            : action.destination?.excludeAdjacent && action.destination?.excludePieceCells
              ? "あなたの隣以外の、プレイヤーのいないマスに"
              : action.destination?.excludeAdjacent
                ? "あなたの隣以外のマスに"
                : action.destination?.excludePieceCells
                  ? "プレイヤーのいないマスに"
                  : "任意のマスに";
        // selfLabelで上書きできる。以前は選べる罠の印字が「このカードを」だったため
        // 使っていたが、2026-09-24に印刷カードどおり「これを」へ揃えたので、いま渡して
        // いるカードは無い（既定の「これ」で全部足りる）。
        return `${action.selfLabel ?? "これ"}を${destLabel}${faceLabel}置く。`;
      }
      const sourceLabel = action.source === "hand" ? "手札から" : "山札から";
      // 増殖する樹々専用: 範囲内の「何もないマス」全てが自動的に対象になる（プレイヤーが
      // 選ぶ必要が無い）ため、他の選択式（choose/same_as）とは別の専用の文型になる。
      if (action.destination?.selection === TARGET_SELECTIONS.ALL_WITHIN_RANGE) {
        // 「１枚ずつ」は該当マス1つあたりの枚数を指す固定値で、action.count（無指定＝
        // undefined）とは無関係のため、上のcount変数は使わずここだけ決め打ちにする。
        const rangeLabel = action.destination.withinCells ? `${toFullWidthNumber(action.destination.withinCells)}マス以内の` : "";
        return `${rangeLabel}何もない全てのマスに${sourceLabel}カードを１枚ずつ${faceLabel}置く。`;
      }
      const destLabel =
        action.destination?.selection === TARGET_SELECTIONS.SAME_AS
          ? "そのマスに"
          : action.count > 1
            ? `任意の${count}マスに`
            : "任意のマスに";
      const perCardCount = action.destination?.selection === TARGET_SELECTIONS.SAME_AS ? count : "１";
      return `${destLabel}${sourceLabel}${perCardCount}枚${action.count > 1 ? "ずつ" : ""}${faceLabel}置く。`;
    }
    case VERBS.SWAP_POSITION:
      // ユーザー指摘: 生成文に「相手はこのカードの到達効果を得ない。」が欠けていた。
      // 入れ替えの結果、相手はこのカード（マスチェンジ）がまだ置かれたままの
      // マス（=このカードの使用者が元いたマス）へ移動することになるが、そこで
      // 到達判定を発生させると、相手がまた同じマスチェンジに到達→また入れ替え…と
      // 無限ループしてしまう。それを防ぐため到達判定を連鎖させない
      // （card-effect-engine.jsのVERBS.SWAP_POSITIONがctx.arrivedAtをセットしない）
      // という実装は元々あったが、その挙動を説明する一文がテキスト側に無かった。
      return `${count}マス以内の相手のいる場所とあなたのいる場所を入れ替える。相手はこれの到達効果を得ない。`;
    case VERBS.LOCK_PAIR:
      return "その２枚を任意の１箇所にロックする。";
    case VERBS.DRAW_IF_FEWEST_LOCKED:
      return "１番少なくロックしているなら１枚ドロー。";
    case VERBS.DRAW_IF_LOWEST_WEALTH:
      return `あなたの財力が１番小さいなら${toFullWidthNumber(action.count ?? 1)}枚ドロー。`;
    case VERBS.SWAP_RANDOM_HAND_CARD:
      return "相手１人の手札から無作為に１枚、あなたの手札に加える。あなたの手札から１枚、その相手の手札に加える。";
    case VERBS.DRAW_ALL_FEWEST_LOCKED:
      return "１番少なくロックしている全員は、１枚ドロー。";
    case VERBS.DISCARD_ALL_FACEUP_ON_BOARD:
      return "場の全ての表向きのカードを捨てる。";
    case VERBS.DISCARD_SELF:
      // 以前はなないろの巨光が「このカードを捨てる。」、色落ちキャットが「これを捨てる。」と
      // 実際の文言が違っていた（docs/cards.mdの表記ゆれ）ため action.selfLabel で選べるように
      // していたが、2026-11-01（続き647）に両方「これを」へ揃えたので既定だけで足りる。
      // 引数は残してあるが、いま渡しているカードは無い。
      return `${action.selfLabel ?? "これ"}を捨てる。`;
    case VERBS.ALL_PLAYERS_DISCARD_HAND_AND_DRAW:
      return `全員、手札を全て捨て、${count}枚ドロー。`;
    case VERBS.DISCARD_HALF_HAND:
      return "あなたの手札を半分捨てる。";
    case VERBS.FORCED_MOVE_TO_OWN_GATE:
      // 0th拡張（厳重警戒）: noArrival ＝「移動先のカードはオープンしない」。
      return action.noArrival ? "あなたのゲートに強制移動する。移動先のカードはオープンしない。" : "あなたのゲートに強制移動する。";
    case VERBS.DISCARD_ONE_LOCKED_CARD:
      return "あなたのロックしている１枚を捨てる。";
    case VERBS.DECLARE_COLORS:
      // ザ・ギャンブル（「以上」＝下限のみ指定、count自体はプレイヤーが選ぶ）と
      // 試練の儀式（固定数）とで実際の文言の語順が違う（docs/cards.md）ため、
      // action.minCount/countのどちらが指定されているかで文型を分ける。
      return action.minCount != null
        ? `${toFullWidthNumber(action.minCount)}色以上、色を宣言する。`
        : `色を${toFullWidthNumber(action.count)}色宣言する。`;
    case VERBS.PUBLIC_DRAW_MATCHING_DECLARED_COLOR_COUNT:
      return "その色の種類の数分ドローし公開する。";
    case VERBS.DISCARD_HAND_IF_REVEALED_MATCHES_DECLARED:
      return "それらの中に宣言色があるなら、あなたの手札を全て捨てる。";
    case VERBS.RITUAL_PLACE_MOVE_REPEAT:
      return "あなたの隣に山札から１枚表向きで置く。そのマスに移動し、移動先の到達効果は得ない。置いたカードが宣言色ならこの効果を繰り返す。";
    case VERBS.ALL_PLAYERS_PLACE_ONE_CARD_IN_EMPTY_CELL:
      return "全員は何もない１マスに山札または手札から１枚裏向きで置く。";
    case VERBS.ALL_PLAYERS_DISCARD_TO_THREE:
      return "全員は手札が３枚になるように捨てる。";
    case VERBS.ALL_PLAYERS_CHOOSE_PARTY_OPTION:
      return "全員は以下の効果のうち１つ得る。・１マス移動し、移動先の到達効果は得ない。・場の任意の１枚をあなたの手札に加える。・相手１人を１マス移動させ、その相手は移動先の到達効果を得ない。";
    case VERBS.END_CURRENT_PHASE:
      return "このフェイズを終了する。";
    case VERBS.PLACE_SELF_ADJACENT_TO_CHOSEN_OPPONENT:
      return "これを相手の隣に裏向きで置く。";
    case VERBS.PLACE_DECK_CARD_ON_ALL_FACEUP_CELLS:
      return "場の全ての表向きのカードの上に山札から１枚ずつ裏向きで置く。";
    case VERBS.DISCARD_OWN_HAND:
      return "あなたの手札をすべて捨てる。";
    case VERBS.DISCARD_ANY_OWN_LOCKED_DRAW_PER:
      return `あなたのロックしているカードを任意の枚数捨てる。捨てたカード１枚に付き${toFullWidthNumber(action.drawPer)}枚ドロー。`;
    case VERBS.DISCARD_ONE_HAND_CARD:
      return "あなたは手札を１枚捨てる。";
    case VERBS.DRAW_IF_HAND_AT_MOST:
      return `あなたの手札が${toFullWidthNumber(action.maxHandSize)}枚以下なら${count}枚ドロー。`;
    case VERBS.INHERIT_ARRIVAL_ACTIONS:
      return "上記の到達効果を得る。";
    // ══════════ ここから 1st EDITION（続き668） ══════════
    case VERBS.PLACE_SELF_AT_BOARD_CENTER:
      return "このカードを場の中央に表向きで置く。";
    case VERBS.QUALIFYING_PLAYERS_DRAW_AND_MOVE:
      return `財力${toFullWidthNumber(action.qualifyWealth?.max)}以下のプレイヤーは全員、${toFullWidthNumber(action.draw)}枚ドローし${toFullWidthNumber(action.move)}マス移動する、移動先のカードはオープンしない。`;
    case VERBS.GIVE_HAND_CARDS_TO_CHOSEN_PLAYER:
      if (action.pick === "lowest_wealth") {
        return `財力の１番少ないプレイヤーを１人選ぶ。そのプレイヤーの手札にあなたの手札から${count}枚加える。`;
      }
      return "相手プレイヤーを１人選ぶ。あなたの手札から任意の枚数選び、その相手の手札に加える。";
    case VERBS.PICKUP_OWN_LOCKED_TO_HAND:
      return "あなたのロックしているカードを１枚、あなたの手札に加える。";
    case VERBS.MOVE_CHOSEN_PLAYER_ONE_CELL:
      return "任意のプレイヤーを１人選ぶ。そのプレイヤーは１マス移動する。";
    case VERBS.STACK_ADJACENT_CARDS_ON_OWN_CELL:
      return "あなたの隣計４マスのカードを裏向きにして、あなたのいるマスに重ねて置く。";
    case VERBS.FLIP_SELF_FACE_DOWN:
      return "このカードを裏向きにする。";
    case VERBS.PICKUP_FROM_OPPONENT_GATE:
      return "相手ゲートのカードを１枚、あなたの手札に加える。";
    case VERBS.STEAL_LOCKED_FROM_MOST_LOCKED:
      return "１番多くロックしているプレイヤーを１人選び、そのプレイヤーのロックしているカード１枚をあなたの手札に加える。";
    case VERBS.STEAL_RANDOM_AND_GIVE_SELF:
      return "相手プレイヤーを１人選ぶ。その相手の手札から無作為に１枚、あなたの手札に加える。このカードをその相手の手札に加える。";
    case VERBS.BRIBE_ON_LOCK_DECLARE:
      return "このカードを捨てる。相手がロックしようとしたカードをあなたの手札に加える。あなたの手札から１枚、その相手の手札に加える。";
    case VERBS.GIVE_SELF_TO_EXTREME_WEALTH:
      return "財力の１番多いプレイヤーを１人選び、このカードをそのプレイヤーの手札に加える。";
    case VERBS.ALL_OPPONENTS_DISCARD_LOCKED_AND_DRAW:
      return `相手プレイヤーは全員、自分のロックしているカードを１枚捨て、${toFullWidthNumber(action.draw)}枚ドロー。`;
    case VERBS.EQUALIZE_HAND_SIZES:
      return "手札が１番多いプレイヤーは、手札が１番少ないプレイヤーの手札枚数になるまでカードを捨て、手札が１番少ないプレイヤーは、手札が１番多いプレイヤーの手札枚数になるまでドロー。";
    case VERBS.ALL_PLAYERS_DISCARD_TO_FEWEST:
      return "プレイヤー全員は、１番手札の少ないプレイヤーの手札枚数になるまで手札を捨てる。";
    case VERBS.PLACE_DECK_CARDS_AROUND_CENTER:
      return "場の中央の周囲８マスに山札からカードを裏向きで置く。";
    case VERBS.ALL_PLAYERS_MOVE_TO_CENTER_ADJACENT:
      return "プレイヤー全員は、場の中央の上下左右（各自ゲートの方角）のマスに移動し、移動先のカードはオープンしない。";
    case VERBS.PICKUP_ALL_AT_CHOSEN_CELL_TO_HAND:
      return "任意の１マスのカードをすべてあなたの手札に加える。";
    case VERBS.WEALTH_BONUS_FOR_ALL_UNTIL_NEXT_TURN:
      // ⚠ 「この効果は１ターンに１度のみ得られる。」は書かない——**usageLimit が自動で足す**
      //   （書くと2回出る。実測で見つけた）。
      return "次のあなたのターン開始時までプレイヤー全員は、財力を１多く計算する。";
    case VERBS.SWAP_ENTIRE_HAND_WITH_CHOSEN:
      return "相手プレイヤーを１人選ぶ。その相手と手札をすべて交換する。";
    default:
      return `（未対応の動詞: ${action.verb}）`;
  }
}

function renderCost(cost) {
  if (!cost) return "";
  // 【追色S】＝払う枚数が決まっていないコスト（紅の鉄拳・0th拡張）。印字どおり S は半角のまま
  //   （数字ではなく記号なので全角にしない。カードの右上の印も「⬡×S」）。
  if (cost.verb === VERBS.DISCARD_SAME_COLOR) return cost.variable ? "【追色S】" : `【追色${toFullWidthNumber(cost.count)}】`;
  return "";
}

function renderUsageLimit(usageLimit) {
  if (!usageLimit) return "";
  const perLabel = usageLimit.per === "turn" ? "１ターン" : usageLimit.per;
  return `この効果は${perLabel}に${toFullWidthNumber(usageLimit.count)}度のみ得られる。`;
}

// effectDef: CARD_EFFECTS[cardId].arrival または .handEffect のどちらか一方。
export function generateEffectText(effectDef) {
  if (!effectDef) return "";
  const context = { selections: {} };
  const parts = [];
  // docs/cards.mdの凡例通り、既定動作（到達効果処理後にこのカード自身を手札に加える）を
  // 上書きしている場合だけ、その旨を明示する一文を先頭に足す（ジャンプ台等）。ただし
  // DISCARD_SELFやPLACE_CARD(source:"self")のように、アクション自体が既にこのカードの
  // 行方を明示している場合は、docs/cards.md側にも「これは手札に加えない」の一文が
  // 存在しない（なないろの巨光・色落ちキャット・黒の契約の烙印で確認済み）ため、
  // 冗長な一文を足さない。
  const actionsHandleSelf = effectActionsHandleSelf(effectDef);
  // ⚠ 0th拡張の我忘れの白き龍は「これに到達しても、これをあなたの手札に加えない。」が
  //   **補足（カード下部の説明）**に書かれていて、効果文の本文には出てこない。
  //   hideNoHandNote でその1文を出さないようにする（印字と合わせるため）。
  if (effectDef.addsCardToHandAfter === false && !actionsHandleSelf && !effectDef.hideNoHandNote)
    parts.push("これはあなたの手札に加えない。");
  // ユーザー要望「マスチェンジのように『上記の到達効果を得る』で生成文を整理
  // できないか。到達効果の文面を手札効果が踏襲している場合この文言を使用する
  // ように」。手品師の技の「この効果はいつでも使える。」も同じく、今まで
  // generateEffectTextが素通りしていたフラグだったため、あわせて文章化する。
  // ⚠ 文言はカードごとに違う（手品師の技は「この効果はいつでも使える。」、0th拡張の
  //   リトルマウスは「いつでも使える。」）。既定はそのままで、違うカードだけ上書きする。
  if (effectDef.usableAnytime) parts.push(effectDef.usableAnytimeLabel ?? "この効果はいつでも使える。");
  // 0th拡張（不思議な果実）: 「〜の時に使える。」という使用条件そのものを文にする。
  // 🔴 判定は isHandEffectOptionUsable 側の requiresAdjacentCardsAtLeast が持っている。
  //   文だけ書いて判定を足し忘れる（またはその逆）と食い違うので、**同じフラグから両方**出す。
  // 0th拡張（リーチキャンセル）: 割り込みの窓そのものが使用条件。
  if (effectDef.requiresArrivalEffectWindow) parts.push("無色以外のカードの到達効果の処理の直前に使える。");
  if (Number.isFinite(effectDef.requiresAdjacentCardsAtLeast))
    parts.push(`あなたの隣の${toFullWidthNumber(effectDef.requiresAdjacentCardsAtLeast)}マス以上にカードが置かれている時に使える。`);
  const costText = renderCost(effectDef.cost);
  if (costText) parts.push(costText);
  // 🔴 1st EDITION の【財力】。リメイクの【追色】と同じ位置（効果文の頭）に出す。
  //   ⚠ **アクションごとに付くこともある**（財閥の威光の手札効果は「…置く。【財力＝S】…」と
  //     2文目の頭に付いている）。そちらは下の action.wealth で前置きする。
  const wealthText = renderWealthCondition(effectDef.wealth);
  if (wealthText) parts.push(wealthText);
  // inheritsArrival: true（マスチェンジ・手品師の技の手札効果等）は、実際の
  // アクション配列（エンジン実行用にactionsは引き続き持つ）をテキスト化せず、
  // 代わりに「上記の到達効果を得る。」という参照文だけを出す
  // （docs/cards.mdの凡例通り、到達効果と全く同じ処理を手札効果からも呼べる
  // カードに共通の言い回し）。
  if (effectDef.inheritsArrival) {
    parts.push("上記の到達効果を得る。");
  } else {
    for (const action of effectDef.actions) {
      // アクション単位の【財力】はその句の頭に出す（財閥の威光の手札効果）。
      parts.push(renderWealthCondition(action.wealth) + renderAction(action, context));
    }
  }
  const limitText = renderUsageLimit(effectDef.usageLimit);
  if (limitText) parts.push(limitText);
  return parts.join("");
}

// handEffectOptions（複数選択肢を持つ手札効果、なないろの欠片等）専用。各選択肢を
// 「以下の効果のうち１つ得る。」の書式でまとめてテキスト化する（card-dev-mode.jsの
// 生成/実際テキスト比較用）。
//
// ユーザー指摘「生成文の『その』が文脈的に何を指すかわからない」への対応。
// requiresPairInHand（このカードを含めて同名2枚が手札に揃っている時だけ選べる、
// なないろの欠片の「２枚をロックする」選択肢用の特殊条件）は、選択肢が「使えるか
// どうか」の判定（card-effect-engine.jsのisHandEffectOptionUsable）にしか使われて
// おらず、generateEffectText側にはこの条件を文章化する仕組みが無かった。そのため
// 生成文はいきなり「その２枚を〜」から始まってしまい、「その」の指す相手（＝この
// カードを含めた同名2枚）がdocs/cards.mdの実際の文章と違って説明されないまま
// 欠けていた。requiresPairInHandを持つ選択肢には、cardNameを使って
// 「これを含めた「カード名」が２枚、あなたの手札にある時に使える。」という一文を
// 先頭に補うようにした（docs/cards.mdの実際の文言と同じ形）。
export function generateHandEffectOptionsText(options, cardName) {
  if (!options?.length) return "";
  const lines = options.map((opt) => {
    const prefix = opt.requiresPairInHand && cardName ? `これを含めた「${cardName}」が２枚、あなたの手札にある時に使える。` : "";
    return `・${prefix}${generateEffectText(opt)}`;
  });
  return `以下の効果のうち１つ得る。${lines.join("")}`;
}

// --- 動作確認用（このファイル単体で実行し、docs/cards.mdの実際の文章と目視比較する） ---
// 例: `node src/card-effects.js` で実行できる。ゲーム本体からは呼ばれない、
// スキーマ検証だけが目的の使い捨てチェック。
if (typeof process !== "undefined" && process.argv[1] && process.argv[1].endsWith("card-effects.js")) {
  console.log("生成テキスト vs docs/cards.mdの実際の文章（比較用）:\n");
  console.log("[ゴメンナサイッ！到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["purple-sorry"].arrival));
  console.log("  実際: １マス移動する。\n");

  console.log("[手品師の技 -スリカエ- 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["yellow-sleight-of-hand"].arrival));
  console.log("  実際: 相手１人の手札から無作為に１枚、あなたの手札に加える。あなたの手札から１枚、その相手の手札に加える。\n");

  console.log("[プレゼント 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["pink-present"].arrival));
  console.log("  実際: １番少なくロックしている全員は、１枚ドロー。\n");

  console.log("[白の意思の覚醒 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["white-awakening"].arrival));
  console.log("  実際: 場の全ての表向きのカードを捨てる。\n");

  console.log("[増殖する樹々 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["green-growing-trees"].arrival));
  console.log("  実際: ２マス以内の何もない全てのマスに山札からカードを１枚ずつ裏向きで置く。\n");

  console.log("[奇跡の森 マンズウッド 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["eternal-green"].handEffect));
  console.log("  実際: 【追色１】１枚ドロー。\n");

  console.log("[ジャンプ台 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["red-jump-pad"].arrival));
  console.log("  実際: これはあなたの手札に加えない。２マス先に一気に移動する。\n");

  console.log("[ジャンプ台 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["red-jump-pad"].handEffect));
  console.log("  実際: これをゲート以外の任意のマスに表向きで置く。\n");

  console.log("[カウンターロック 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["red-counter-lock"].arrival));
  console.log("  実際: １番少なくロックしているなら１枚ドロー。\n");

  console.log("[収穫と種まき 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["orange-harvest-sow"].arrival));
  console.log("  実際: 任意の１マスの１枚をあなたの手札に加える。手札から１枚をそのマスに裏向きで置く。\n");

  console.log("[黄金の宮殿 ドムス・ネロ 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["eternal-yellow"].handEffect));
  console.log("  実際: 【追色１】２枚ドロー。相手全員は１枚ドロー。この効果は１ターンに１度のみ得られる。\n");

  console.log("[なないろの欠片 手札効果]");
  console.log("  生成: " + generateHandEffectOptionsText(CARD_EFFECTS["rainbow-shard"].handEffectOptions, "なないろの欠片"));
  console.log(
    "  実際: 以下の効果のうち１つ得る。・１枚ドロー。・これを含めた「なないろの欠片」が２枚、あなたの手札にある時に使える。その２枚を任意の１箇所にロックする。２枚ドロー。\n"
  );

  console.log("[マスチェンジ 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["orange-mass-change"].arrival));
  console.log("  実際: ３マス以内の相手のいる場所とあなたのいる場所を入れ替える。相手はこれの到達効果を得ない。\n");

  console.log("[マスチェンジ 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["orange-mass-change"].handEffect));
  console.log("  実際: 【追色１】上記の到達効果を得る。\n");

  console.log("[手品師の技 -スリカエ- 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["yellow-sleight-of-hand"].handEffect));
  console.log("  実際: この効果はいつでも使える。上記の到達効果を得る。\n");

  console.log("[なないろの巨光 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["white-radiance"].arrival));
  console.log("  実際: 全員、３枚ドロー。これを捨てる。\n");

  console.log("[色落ちキャット 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["black-faded-cat"].arrival));
  console.log("  実際: これを捨てる。全員、手札を全て捨て、１枚ドロー。\n");

  console.log("[選べる罠 到達効果]");
  console.log(
    "  生成: " + generateHandEffectOptionsText(CARD_EFFECTS["blue-choosable-trap"].arrivalOptions)
  );
  console.log(
    "  実際: 以下の効果のうち１つ得る。・あなたの手札を半分捨てる。・あなたのゲートに強制移動する。・あなたのロックしている１枚を捨てる。\n"
  );

  console.log("[ザ・ギャンブル 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["yellow-gamble"].arrival));
  console.log(
    "  実際: ２色以上、色を宣言する。その色の種類の数分ドローし公開する。それらの中に宣言色があるなら、あなたの手札を全て捨てる。\n"
  );

  console.log("[試練の儀式 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["purple-trial-ritual"].arrival));
  console.log(
    "  実際: 色を３色宣言する。あなたの隣に山札から１枚表向きで置く。そのマスに移動し、移動先の到達効果は得ない。置いたカードが宣言色ならこの効果を繰り返す。\n"
  );

  console.log("[試練の儀式 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["purple-trial-ritual"].handEffect));
  console.log("  実際: 上記の到達効果を得る。\n");

  console.log("[黒の契約の烙印 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["black-contract-brand"].arrival));
  console.log("  実際: あなたの空いているロックエリアに、これを表向きで置く。\n");

  console.log("[黒の契約の烙印 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["black-contract-brand"].handEffect));
  console.log("  実際: これを任意のマスに裏向きで置く。\n");

  console.log("[合同建設 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["green-joint-construction"].arrival));
  console.log("  実際: 全員は何もない１マスに山札または手札から１枚裏向きで置く。\n");

  console.log("[合同建設 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["green-joint-construction"].handEffect));
  console.log("  実際: 上記の到達効果を得る。\n");

  console.log("[スラム上がりの役人 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["blue-slum-official"].arrival));
  console.log("  実際: 全員は手札が３枚になるように捨てる。\n");

  console.log("[パーティー 到達効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["pink-party"].arrival));
  console.log(
    "  実際: 全員は以下の効果のうち１つ得る。・１マス移動し、移動先の到達効果は得ない。・場の任意の１枚をあなたの手札に加える。・相手１人を１マス移動させ、その相手は移動先の到達効果を得ない。\n"
  );

  console.log("[パーティー 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["pink-party"].handEffect));
  console.log("  実際: これを任意のマスに裏向きで置く。\n");

  console.log("[増殖する樹々 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["green-growing-trees"].handEffect));
  console.log("  実際: 任意の３マスに山札からカードを裏向きで１枚ずつ置く。\n");

  console.log("[選べる罠 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["blue-choosable-trap"].handEffect));
  console.log("  実際: これを任意のマスに裏向きで置く。\n");

  console.log("[色落ちキャット 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["black-faded-cat"].handEffect));
  console.log("  実際: あなたの手札をすべて捨てる。１枚ドロー。\n");

  console.log("[白の意思の覚醒 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["white-awakening"].handEffect));
  console.log("  実際: 場の全ての表向きのカードの上に山札から１枚ずつ裏向きで置く。\n");

  console.log("[プレゼント 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["pink-present"].handEffect));
  console.log("  実際: これを相手の隣に裏向きで置く。１枚ドロー。\n");

  console.log("[なないろの巨光 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["white-radiance"].handEffect));
  console.log("  実際: 全員、３枚ドロー。このフェイズを終了する。\n");

  console.log("[スラム上がりの役人 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["blue-slum-official"].handEffect));
  console.log("  実際: あなたの手札が１枚以下なら２枚ドロー。このフェイズを終了する。\n");

  console.log("[ザ・ギャンブル 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["yellow-gamble"].handEffect));
  console.log("  実際: あなたは手札を１枚捨てる。上記の到達効果を得る。このフェイズを終了する。\n");

  console.log("[赤のキューブ フェニックス 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["first-red"].handEffect));
  console.log("  実際: 【追色１】捨て場の１番上から２番目のカードをあなたの手札に加える。\n");

  console.log("[黄のキューブ サフラン 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["first-yellow"].handEffect));
  console.log("  実際: 【追色１】２マス以内のカードを４枚までオープンしてもよい。\n");

  console.log("[青のキューブ セレスティア 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["first-blue"].handEffect));
  console.log("  実際: 【追色１】手札が２枚以上ある相手全員の手札から、無作為に１枚ずつ選び、それらを捨てる。\n");

  console.log("[紅蓮の火山 ワイナウエア 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["eternal-red"].handEffect));
  console.log("  実際: 【追色１】任意の１マスのカードをすべて捨てる。\n");

  console.log("[緑のキューブ ヴァーディアン 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["first-green"].handEffect));
  console.log("  実際: 【追色１】２枚ドローして、それらをすべて公開する。ターン終了時、それらを捨てる。この効果は１ターンに１度のみ得られる。\n");

  console.log("[結ばれの一本桜 コノハナサクヤ 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["eternal-pink"].handEffect));
  console.log("  実際: 【追色１】相手をあなたの周囲へ移動する。このターンあなたは接触できない。\n");

  console.log("[禁断の果実 マルメゴ 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["eternal-orange"].handEffect));
  console.log(
    "  実際: 【追色１】４枚ドロー。それらを公開する。それらの手札効果はこのターン使うことができない。その中に橙のカードがあったなら、あなたの手札をすべて捨て、あなたはこのターン移動できない。\n"
  );

  console.log("[紫のキューブ ディメンション 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["first-purple"].handEffect));
  console.log("  実際: 【追色１】このターンの通常の移動は２マス先に一気に移動する。\n");

  console.log("[桃のキューブ セレナーデ 手札効果]");
  console.log("  生成: " + generateEffectText(CARD_EFFECTS["first-pink"].handEffect));
  console.log("  実際: 【追色１】あなたの手札を１枚ロックする、ただし最後のロックはできない。この効果は１ターンに１度のみ得られる。\n");
}

// 選択肢の表示ラベル。labelKey（ui-text.jsのキー）を持つものは現在の言語で解決し、
// 旧来の label（文字列）を持つものはそのまま返す。表示のたびに呼ぶこと
// （定数に翻訳結果を埋めると言語切替に追随しないため。UI英語化フェーズ11）。
export function optionLabel(option) {
  if (!option) return "";
  return option.labelKey ? t(option.labelKey) : (option.label ?? option.id ?? "");
}

// 🔴【#672・2026-11-15】「このカード自身の行方を、効果の文が自分で書いているか」。
//   ① 効果文の生成（「これはあなたの手札に加えない。」を足すかどうか＝generateEffectText）と
//   ② **不発だった時に手札へ入れるかどうか**（card-effect-engine.js の runArrivalEffect）
//   の**両方**がこれを見る。**式を2か所に書かない**ため、ここに1つだけ置いて両方から呼ぶ。
//   ⓘ true ＝「置く／捨てる／ゲートへ置く／相手へ渡す」と**効果の文が自分で書いている**札。
//     その行動が**1つも起きなかった（不発）**なら札は盤面に取り残されるので、ルールブックの
//     原則どおり**手札に入る**（「これは手札に加えない」と書いてある札だけが例外）。
export function effectActionsHandleSelf(effectDef) {
  if (!effectDef) return false;
  return !!effectDef.actions?.some(
    (a) =>
      a.verb === VERBS.DISCARD_SELF ||
      (a.verb === VERBS.PLACE_CARD && a.source === "self") ||
      a.verb === VERBS.GATE_CHARGE_PLACE_OR_RETURN ||
      a.verb === VERBS.GIVE_SELF_TO_CHOSEN_OPPONENT_WITH_OPTIONS ||
      a.verb === VERBS.REGISTER_PEACE_WISH
  );
}
