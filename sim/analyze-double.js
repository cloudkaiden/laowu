// 双输成因拆解：只统计，不改规则。
'use strict';
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { createBot, STYLE_NAMES } = require('./lib/bot');
const { playGame } = require('./lib/engine');

const best = require('./out/search-results.json').bestParams;
const STYLES = STYLE_NAMES;
for (const style of STYLES) Object.assign(config.bots[style], best.bots[style]);
for (const key of Object.keys(best.threat.T)) config.threat.T[key] = best.threat.T[key];
for (const key of Object.keys(best.threat.selfB)) config.threat.selfCost[key].B = best.threat.selfB[key];
for (const key of Object.keys(best.threat.range)) config.threat.ranges[key] = best.threat.range[key];
config.counter.multiplier = best.threat.counterMultiplier;
config.guard.damageMultiplier = best.threat.guardMultiplier;
config.attacks.roar.nearBandMultiplier = best.threat.roarNear;
config.move.retreatFearSteps = [
  best.threat.retreatBase,
  best.threat.retreatBase + best.threat.retreatInc,
  best.threat.retreatBase + 2 * best.threat.retreatInc
];
config.gum.heal = best.threat.gumHeal;
config.board.retreatAllowance = best.threat.retreatAllowance;

const PAIRS = [
  ['aggressive', 'conservative'],
  ['aggressive', 'bluff'],
  ['conservative', 'bluff'],
  ['aggressive', 'aggressive'],
  ['conservative', 'conservative'],
  ['bluff', 'bluff']
];
const GAPS = [1, 2, 3, 4];
const GAMES = 2000;
const SEED = 9940000;

const CATS = ['contact', 'eye', 'crossing', 'fear'];
const CAT_NAMES = {
  contact: '肢体接触',
  eye: '眼神交汇',
  crossing: '同拍双进路径相交',
  fear: '恐惧同爆/其他'
};

function emptyStats() {
  return {
    games: 0,
    doubles: 0,
    cats: Object.fromEntries(
      CATS.map((c) => [c, { count: 0, fearA: 0, fearB: 0, anyRisky: 0, self: 0, pressure: 0, bothRisky: 0 }])
    )
  };
}

function depthOf(action, gBefore, gAfter) {
  if (action !== 'advance') return null;
  if (gBefore === 1) return 'self';
  if (gBefore === 2 || gAfter <= 1) return 'pressure';
  return 'normal';
}

const byGap = {};
for (const g of GAPS) byGap[g] = emptyStats();
const total = emptyStats();
let lastBeatMissing = 0;

for (let pi = 0; pi < PAIRS.length; pi++) {
  const [a, b] = PAIRS[pi];
  const orders = a === b ? [[a, b]] : [[a, b], [b, a]];
  for (const gap of GAPS) {
    for (let oi = 0; oi < orders.length; oi++) {
      const [sa, sb] = orders[oi];
      const botA = createBot(sa, null, config);
      const botB = createBot(sb, null, config);
      for (let i = 0; i < GAMES; i++) {
        const rec = playGame({
          startGap: gap,
          seed: SEED + gap * 100000 + pi * 10000 + oi * 5000 + i,
          policyA: botA,
          policyB: botB,
          styleA: sa,
          styleB: sb,
          cfg: config
        });
        byGap[gap].games++;
        total.games++;
        if (rec.outcome.kind !== 'double') continue;
        byGap[gap].doubles++;
        total.doubles++;

        let cat = 'fear';
        const lbForCat = rec.lastBeat;
        const crossingAction =
          lbForCat &&
          lbForCat.A.action === 'advance' &&
          lbForCat.B.action === 'advance' &&
          lbForCat.gBefore === 1;
        if (rec.outcome.detail === 'double_eye') cat = 'eye';
        else if (crossingAction) cat = 'crossing';
        else if (rec.outcome.detail === 'double_contact') cat = 'contact';
        else if (rec.outcome.detail === 'double_fear') cat = 'fear';

        const lb = rec.lastBeat;
        const dA = lb ? depthOf(lb.A.action, lb.gBefore, lb.gAfter) : null;
        const dB = lb ? depthOf(lb.B.action, lb.gBefore, lb.gAfter) : null;
        const anyRisky = !!(dA || dB);
        const bothRisky = !!(dA && dB);
        const self = dA === 'self' || dB === 'self';
        const pressure = dA === 'pressure' || dB === 'pressure';

        for (const stats of [byGap[gap], total]) {
          const c = stats.cats[cat];
          c.count++;
          c.fearA += rec.finalFear.A;
          c.fearB += rec.finalFear.B;
          if (anyRisky) c.anyRisky++;
          if (self) c.self++;
          if (pressure) c.pressure++;
          if (bothRisky) c.bothRisky++;
        }
      }
    }
  }
}

function finalizeStats(stats) {
  const out = { games: stats.games, doubles: stats.doubles, doubleRate: stats.doubles / stats.games * 100, cats: {} };
  for (const cat of CATS) {
    const c = stats.cats[cat];
    out.cats[cat] = {
      count: c.count,
      share: stats.doubles ? (c.count / stats.doubles) * 100 : 0,
      avgFearA: c.count ? c.fearA / c.count : 0,
      avgFearB: c.count ? c.fearB / c.count : 0,
      anyRisky: c.count ? (c.anyRisky / c.count) * 100 : 0,
      self: c.count ? (c.self / c.count) * 100 : 0,
      pressure: c.count ? (c.pressure / c.count) * 100 : 0,
      bothRisky: c.count ? (c.bothRisky / c.count) * 100 : 0
    };
  }
  const all = Object.values(stats.cats);
  const totalAnyRisky = all.reduce((s, c) => s + c.anyRisky, 0);
  const totalSelf = all.reduce((s, c) => s + c.self, 0);
  const totalPressure = all.reduce((s, c) => s + c.pressure, 0);
  const totalBoth = all.reduce((s, c) => s + c.bothRisky, 0);
  out.avgFearA = stats.doubles ? all.reduce((s, c) => s + c.fearA, 0) / stats.doubles : 0;
  out.avgFearB = stats.doubles ? all.reduce((s, c) => s + c.fearB, 0) / stats.doubles : 0;
  out.anyRisky = stats.doubles ? (totalAnyRisky / stats.doubles) * 100 : 0;
  out.self = stats.doubles ? (totalSelf / stats.doubles) * 100 : 0;
  out.pressure = stats.doubles ? (totalPressure / stats.doubles) * 100 : 0;
  out.bothRisky = stats.doubles ? (totalBoth / stats.doubles) * 100 : 0;
  return out;
}

const result = {
  generatedAt: new Date().toISOString(),
  gamesPerMatchupPerGap: GAMES,
  lastBeatMissing,
  total: finalizeStats(total),
  byGap: Object.fromEntries(GAPS.map((g) => [g, finalizeStats(byGap[g])]))
};
const outDir = path.resolve(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'double-breakdown.json'), JSON.stringify(result, null, 2));

const f = (v) => Number(v).toFixed(1);
const md = [];
md.push('# 双输成因拆解');
md.push('');
md.push(`样本：${total.games} 局，${total.doubles} 次双输；每个风格对/格差 2000 局。只统计，不改规则。`);
md.push('');
md.push('## 总览');
md.push('');
md.push('| 类别 | 次数 | 占双输 | 平均 F_A | 平均 F_B | 任一方自爆/压线 | 自爆 | 压线 |');
md.push('|---|---|---|---|---|---|---|---|');
for (const cat of CATS) {
  const c = result.total.cats[cat];
  md.push(
    `| ${CAT_NAMES[cat]} | ${c.count} | ${f(c.share)}% | ${f(c.avgFearA)} | ${f(c.avgFearB)} | ${f(c.anyRisky)}% | ${f(c.self)}% | ${f(c.pressure)}% |`
  );
}
md.push('');
md.push('## 按起始格差分列');
md.push('');
md.push('| g | 双输率 | 肢体接触 | 眼神交汇 | 同拍双进路径相交 | 恐惧同爆/其他 |');
md.push('|---|---|---|---|---|---|');
for (const g of GAPS) {
  const s = result.byGap[g];
  md.push(
    `| ${g} | ${f(s.doubleRate)}% | ${s.cats.contact.count} (${f(s.cats.contact.share)}%) | ${s.cats.eye.count} (${f(s.cats.eye.share)}%) | ${s.cats.crossing.count} (${f(s.cats.crossing.share)}%) | ${s.cats.fear.count} (${f(s.cats.fear.share)}%) |`
  );
}
md.push('');
md.push('## 双输时恐惧与赌动作');
md.push('');
md.push('| g | 平均 F_A | 平均 F_B | 任一方自爆/压线 | 自爆 | 压线 | 双方都压/自爆 |');
md.push('|---|---|---|---|---|---|---|');
for (const g of GAPS) {
  const s = result.byGap[g];
  md.push(
    `| ${g} | ${f(s.avgFearA)} | ${f(s.avgFearB)} | ${f(s.anyRisky)}% | ${f(s.self)}% | ${f(s.pressure)}% | ${f(s.bothRisky)}% |`
  );
}
md.push('');
md.push('## 分类别恐惧与赌动作');
md.push('');
md.push('| 类别 | 平均 F_A | 平均 F_B | 任一方自爆/压线 | 自爆 | 压线 | 双方都压/自爆 |');
md.push('|---|---|---|---|---|---|---|');
for (const cat of CATS) {
  const c = result.total.cats[cat];
  md.push(
    `| ${CAT_NAMES[cat]} | ${f(c.avgFearA)} | ${f(c.avgFearB)} | ${f(c.anyRisky)}% | ${f(c.self)}% | ${f(c.pressure)}% | ${f(c.bothRisky)}% |`
  );
}
fs.writeFileSync(path.join(outDir, 'double-breakdown.md'), md.join('\n') + '\n');

console.log('total doubles', result.total.doubles, '/', result.total.games);
for (const cat of CATS) {
  const c = result.total.cats[cat];
  console.log(CAT_NAMES[cat], c.count, `${f(c.share)}%`, `fear=${f(c.avgFearA)}/${f(c.avgFearB)}`, `risky=${f(c.anyRisky)}%`, `self=${f(c.self)}%`, `press=${f(c.pressure)}%`);
}
for (const g of GAPS) {
  const s = result.byGap[g];
  console.log(
    `g${g}`,
    `double=${f(s.doubleRate)}%`,
    `contact=${f(s.cats.contact.share)}%`,
    `eye=${f(s.cats.eye.share)}%`,
    `cross=${f(s.cats.crossing.share)}%`,
    `fear=${f(s.cats.fear.share)}%`,
    `risky=${f(s.anyRisky)}%`,
    `self=${f(s.self)}%`,
    `press=${f(s.pressure)}%`
  );
}
console.log('lastBeatMissing', lastBeatMissing);
