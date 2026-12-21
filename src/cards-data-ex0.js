// 0th拡張（0th EDITION 拡張）のカードデータ。NORMAL_CARDS と同じ形。
//
// 枚数はユーザー指示「1色14枚になるようになるべく均等に混ぜる。ONLYカードは1枚ずつ」から計算した。
// 7色98枚＋白4枚＋黒3枚＝105枚。これに虹（なないろの欠片7枚・リメイクのものを使い回す）を
// 足して**112枚**で、リメイクとぴったり同じ枚数になる。
// only: true は「1枚しか入れられない」カード（元のカードに ONLY と印字されている）。
//
// 作り直すには node tools/gen-ex0-text.mjs。**手で直さない**（tools/ex0-cards.mjs が正）。
export const EX0_NORMAL_CARDS = [
  { id: "ex0-orange-bus", name: "オレンジバス", color: "orange", count: 5, note: "到達効果補足: 「バスストップ」という名前のカードがある。「「バスストップ」があるマス」とは「バスストップ」が表向きで一番上にあるマスのこと。手札効果補足: あなたのいるマスには置けない。" },
  { id: "ex0-yellow-reach-cancel", name: "リーチキャンセル", color: "yellow", count: 5, note: "特になし。" },
  { id: "ex0-green-lost-forest", name: "迷いの森", color: "green", count: 5, note: "特になし。" },
  { id: "ex0-blue-appraiser", name: "鑑定士の技 -トゥルーアイズ-", color: "blue", count: 5, note: "見るのは選んだマスの１番上のカードである。（１番上の原則） 「ここまで」とは「色を２色宣言する」から「あなたの手札に加える」までである。繰り返すたびに色を宣言し直す。（カードの下線部と同じ範囲） 「このフェイズを終了する」は繰り返さない。" },
  { id: "ex0-pink-wish-for-peace", name: "平和への願い", color: "pink", count: 5, note: "どちらになるかは、次のあなたのターンの開始時に決まる。 条件を満たしたときは、これをあなたの手札に加えない。裏向きにしてそのマスに残す。 「そうでないなら」とは、あなたがこれの上にいない／誰かが手札効果を使った、のどちらかである。" },
  { id: "ex0-purple-hidden-fortune", name: "足下の隠し財産", color: "purple", count: 5, note: "表向きで置くため、そのカードは公開されている。" },
  { id: "ex0-red-beginning", name: "赤のはじまり", color: "red", count: 5, note: "手札効果補足: 仮に今がハンドフェイズであるならハンドフェイズを終了し、ムーブフェイズを開始する。" },
  { id: "ex0-orange-bus-stop", name: "バスストップ", color: "orange", count: 4, note: "到達効果補足: 到達した（表向きのカードの上にプレイヤーの駒が乗った）瞬間に到達効果は発動する。よって、プレイヤーの駒が乗ったままであれば２度目の到達効果は発動しない。" },
  { id: "ex0-yellow-gate-charge", name: "ゲートチャージ", color: "yellow", count: 4, note: "到達効果補足: 移動前の場所が相手のゲートなら強制移動は行わない。" },
  { id: "ex0-green-creation", name: "大地創造", color: "green", count: 4, note: "到達効果補足: 置く順もオープンする順も任意の順である。" },
  { id: "ex0-blue-strict-watch", name: "厳重警戒", color: "blue", count: 4, note: "到達効果補足: あなたの手札が１枚以下で捨てることができない場合、あなたのゲートに強制移動するしかない。あなたがあなたのゲートにいるなら手札を残り１枚になるように捨てるしかない。" },
  { id: "ex0-pink-mystic-fruit", name: "気まぐれな果実", color: "pink", count: 4, note: "到達効果補足: デジタル版では偶数枚に変更されている。偶数とは、例えば「０,２,４,６,８,,,,」である（手札が０枚の時も偶数）。手札効果補足: 「移動させる」とあるので、移動先は右隣のプレイヤーが選ぶことができる。" },
  { id: "ex0-purple-redo-key", name: "やり直しのカギ", color: "purple", count: 4, note: "特になし。" },
  { id: "ex0-flute-red", name: "色寄せの笛", color: "red", count: 4, note: "特になし。" },
  { id: "ex0-flute-orange", name: "色寄せの笛", color: "orange", count: 4, note: "特になし。" },
  { id: "ex0-flute-yellow", name: "色寄せの笛", color: "yellow", count: 4, note: "特になし。" },
  { id: "ex0-flute-green", name: "色寄せの笛", color: "green", count: 4, note: "特になし。" },
  { id: "ex0-flute-blue", name: "色寄せの笛", color: "blue", count: 4, note: "特になし。" },
  { id: "ex0-flute-pink", name: "色寄せの笛", color: "pink", count: 4, note: "特になし。" },
  { id: "ex0-flute-purple", name: "色寄せの笛", color: "purple", count: 4, note: "特になし。" },
  { id: "ex0-red-joyner", name: "走り人　ジョイナーの走術", color: "red", count: 1, only: true, note: "手札効果補足: 意味のないループ行為は禁止である。" },
  { id: "ex0-orange-mccool", name: "異能者　マックールのネオ・フォース", color: "orange", count: 1, only: true, note: "到達効果補足: 「２マスの」ではないため、同じマスから２枚加えることものできる。手札効果補足: あなたが移動する。" },
  { id: "ex0-yellow-little-mouse", name: "大盗賊　リトルマウスの義賊術", color: "yellow", count: 1, only: true, note: "手札効果補足: 「いつでも使える」とあるが、カード効果の処理中等、「処理中」には使えない。詳しくは、よくある質問参照。" },
  { id: "ex0-green-peterhood", name: "森の民　ピーターフッドの日常", color: "green", count: 1, only: true, note: "手札効果補足: 仮に今がハンドフェイズであるならハンドフェイズを終了し、ムーブフェイズを開始する。" },
  { id: "ex0-blue-jake", name: "歴史家　ジェイクの記憶術", color: "blue", count: 1, only: true, note: "到達効果補足: あなたのみが見ることができる。手札効果補足: ７枚宣言通りでなければ、オープンしたカードは表向きのまま場に残る。" },
  { id: "ex0-pink-yaeza", name: "魅惑のヤエザ", color: "pink", count: 1, only: true, note: "到達効果補足: 手札が０枚の場合は、ロックしているカードを捨てるしかない。ロックしているカードを捨てられない場合は手札をすべて捨てるしかない。" },
  { id: "ex0-purple-vivian", name: "後援するヴィヴィアン", color: "purple", count: 1, only: true, note: "到達効果補足: 手札に加えない到達効果の場合は、そのカードはあなたの手札に加えない。" },
  { id: "ex0-white-pure-burger", name: "ピュアバーガー", color: "white", count: 2, note: "特になし。" },
  { id: "ex0-white-someones-shadow", name: "誰かの白きカゲ", color: "white", count: 1, only: true, note: "特になし。" },
  { id: "ex0-white-dragon", name: "我忘れの白き龍", color: "white", count: 1, only: true, note: "※ デジタル版では、ゲームバランス調整のため、印刷されたカードから効果を一部変えています。この【色者】は、移動先の円盤の並びをリメイク版の絵に合わせてあります（旧0th拡張の印刷カードとは並びが違い、白・黒では移動しません）。 【色者】（しきじゃ）とは。これが場に表向きである限り、各プレイヤーのターン終了時に山札から１枚捨て、そのカードの色（捨色）を確認して、①移動先表示に従いこれをそのマスに置く。②その色の効果を得る。 移動先表示（絵の円盤）は、カードの上を上として、緑＝上／青＝右上／桃＝右／紫＝右下／赤＝左下／橙＝左／黄＝左上。 捨色が無色（白・黒）なら、これは移動しない（②の効果だけを得る）。 捨色が虹なら、そのターンのプレイヤーがこれの移動先（周囲の８マス）を決める。 カードの向きは、オープンした、または場に表向きで置いたプレイヤーから見て正の方向とする。 他の色者カードが新たに場に出たときは、これを裏向きにする。 これに到達しても、これをあなたの手札に加えない。 効果に記載の無い色が出た場合は何もしない。捨色には黒と白を含む。 任意のマスを選ぶ等の決定行為が必要な場合は、そのターンのプレイヤーが決定する。" },
  { id: "ex0-black-bad-burger", name: "バッドバーガー", color: "black", count: 2, note: "特になし。" },
  { id: "ex0-black-vood-contract", name: "ヴド族との契約", color: "black", count: 1, only: true, note: "特になし。" },
  { id: "ex0-red-crimson-fist", name: "紅の鉄拳", color: "red", count: 4, note: "【追色S】とは。追色コストをS枚支払う（これと同色のS枚のカードをあなたの手札から捨てる）ことで、次の効果を得る。Sは自然数である。 Sは使う人が決める。あなたの手札にある赤のカードの枚数までである。 Sは１以上なので、赤のカードが手札に１枚も無いならこの手札効果は使えない。 カードの右上の「⬡×S」は、このカードに追色コストがあり、その枚数が決まっていないことを表す印である。" },
];
