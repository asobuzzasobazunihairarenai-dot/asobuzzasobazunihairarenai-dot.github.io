// 【続き1239】名場面の再演。覚えておいた動き（match-moments.js）を、本物の盤の上でもう一度演じる。
// 🔴 見せるだけ。差し替えるのは盤の絵の元（state.js の showReplayState）だけで、進行・時計・記録・通信には知らせない。
//    対局の側で何か動いたら（再戦が始まった等）、state.js が必ず本物の盤へ戻し、ここは onAbort で止まる。
import { getState, showReplayState, endReplayState } from "./state.js";
import { getReplayStage, applyChanges } from "./match-moments.js";

const 待つ = (ms) => new Promise((ok) => setTimeout(ok, ms));
const 場 = (l) => l?.zone === "cell" || l?.zone === "lock";
const 同じ所 = (a, b) => a?.zone === b?.zone && a?.row === b?.row && a?.col === b?.col && a?.side === b?.side && a?.index === b?.index && a?.player === b?.player;

export const canReplay = () => !!getReplayStage()?.ready();

/** 再: { tokens, 手順, 山場 } → { 止める, 終わり(Promise<最後まで見たか>) } */
export function playReplay(再) {
  const 台 = getReplayStage();
  const 今の対局 = getState();
  let 止 = false;
  let 盤 = 再.tokens;
  const 映す = (tokens) => {
    if (止) return;
    showReplayState({ ...今の対局, tokens }, () => { 止 = true; });
    台.render();
  };

  async function 札を動かす(変) {
    const 動く = [];
    for (const [id, 後] of 変) {
      const 前 = 盤.find((t) => t.id === id);
      if ((後 ?? 前)?.kind !== "card" || (後 && 前 && 同じ所(前.location, 後.location))) continue;
      const から = 台.rectOf(前?.location ?? { zone: "deck" }, id);
      動く.push({ id, 前, 後, から });
    }
    if (!動く.length) return;
    映す(盤.filter((t) => !動く.some((x) => x.id === t.id)));
    await Promise.all(動く.map(async (x, i) => {
      await 待つ(Math.min(i, 6) * 90);
      const まで = 止 ? null : 台.rectOf(x.後?.location ?? { zone: "discard" }, x.id);
      if (!x.から || !まで) return;
      const 表 = 場(x.後?.location) ? x.後.faceUp : 場(x.前?.location) ? x.前.faceUp : !x.後;
      await 台.fly(x.から, まで, (x.後 ?? x.前).cardId, 表);
    }));
    if (止) return;
    映す(applyChanges(盤, 変.filter(([id]) => 動く.some((x) => x.id === id))));
    const 錠 = 動く.filter((x) => x.後?.location.zone === "lock" && !x.後.placed);
    if (錠.length) await Promise.race([Promise.all(錠.map((x) => 台.lock(x.後.cardId, x.後.location))), 待つ(3200)]);
  }

  async function 一手(手, 山場) {
    if (手.門) {
      await 台.focus({ gate: 手.門.defender }, 1.35);
      if (止) return;
      台.gate(手.門.attacker, 手.門.defender);
      return 待つ(2500);
    }
    const 錠 = 山場 && 手.変.find(([, t]) => t?.location.zone === "lock");
    if (錠) await 台.focus(錠[1].location, 1.45);
    if (止) return;
    await 札を動かす(手.変);
    if (止) return;
    const 後 = applyChanges(盤, 手.変);
    const 駒 = 手.変.map(([id, t]) => ({ t, 前: 盤.find((x) => x.id === id) })).filter((x) => x.t?.kind === "piece" && x.前?.location.zone === "cell" && !同じ所(x.t.location, x.前.location));
    盤 = 後;
    映す(後);
    if (駒.length) {
      await Promise.race([Promise.all(駒.map((x) => 台.hop(x.t.id, x.前.location))), 待つ(3000)]);
      if (!止) 駒.forEach((x) => 台.arrive(x.t.location));
    }
    await 待つ(駒.length ? 520 : 260);
  }

  const 終わり = (async () => {
    try {
      映す(盤);
      await 待つ(650);
      for (let i = 0; i < 再.手順.length && !止; i++) await 一手(再.手順[i], 再.山場 && i === 再.手順.length - 1);
      if (!止) await 待つ(700);
    } catch (err) {
      console.warn("名場面の再演を続けられなかった", err); // 飾りなので、次の場面へ進む
    }
    const 最後まで = !止;
    止 = true;
    return 最後まで;
  })();
  return { 終わり, 止める: () => { 止 = true; } };
}

/** 本物の盤へ戻す（場面の間・閉じる時） */
export function leaveReplay() {
  endReplayState();
  const 台 = getReplayStage();
  台.home();
  台.render();
}
