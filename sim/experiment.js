// 单版对照实验：回撤/起始格差/后撤自费。
// 每次只跑一个版本；同一批种子下可加跑 baseline 作为参照。
'use strict';
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { createBot, STYLE_NAMES } = require('./lib/bot');
const { playGame } = require('./lib/engine');

const best = require('./out/search-results.json').bestParams;
const STYLES = STYLE_NAMES;
const CROSS_PAIRS = [
  ['aggressive', 'conservative'],
  ['aggressive', 'bluff'],
  ['conservative', 'bluff']
];
const ALL_PAIRS = [...CROSS_PAIRS, ['aggressive', 'aggressive'], ['conservative', 'conservative'], ['bluff', 'bluff']];

function applyBest() {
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
}

function parseArgs() {
  const args = {};
  for (const raw of process.argv.slice(2)) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(raw);
    if (!m) continue;
    args[m[1]] = m[2] === undefined ? true : m[2];
  }
  return args;
}

const args = parseArgs();
const gapList = String(args.gaps || '1,2,3,4')
  .split(',')
  .map((x) => Number(x))
  .filter((x) => x >= 1 && x <= 6);
const gamesPer = Number(args.games || 1000);
const seedBase = Number(args.seed || 9950000);
const ratio = args.rollback === undefined ? null : Number(args.rollback);
const tag = String(args.tag || (ratio === null ? 'baseline' : `rollback-${ratio}`));

function emptyStyle() {
  return { attempts: 0, contacts: 0, pressureAttempts: 0, selfDestructAttempts: 0, weakAttempts: 0 };
}

function runVersion(label, rollbackRatio) {
  applyBest();
  if (rollbackRatio !== null) config.threat.rollback.ratio = rollbackRatio;
  const cells = {};
  const gap = {};
  for (const g of gapList) gap[g] = { games: 0, double: 0, timeout: 0 };
  const total = { games: 0, double: 0, timeout: 0, single: 0 };
  const gamble = {
    attempts: 0,
    contacts: 0,
    pressureAttempts: 0,
    selfDestructAttempts: 0,
    weakAttempts: 0,
    weakPressure: 0,
    weakSelf: 0,
    weakGames: 0,
    weakRepeatGames: 0,
    byStyle: Object.fromEntries(STYLES.map((s) => [s, emptyStyle()]))
  };
  const rollback = { count: 0, amount: 0 };

  for (let pi = 0; pi < ALL_PAIRS.length; pi++) {
    const [a, b] = ALL_PAIRS[pi];
    const key = `${a}|${b}`;
    cells[key] = { winsA: 0, winsB: 0, games: 0 };
    const orders = a === b ? [[a, b]] : [[a, b], [b, a]];
    for (const g of gapList) {
      for (let oi = 0; oi < orders.length; oi++) {
        const [sa, sb] = orders[oi];
        const botA = createBot(sa, null, config);
        const botB = createBot(sb, null, config);
        for (let i = 0; i < gamesPer; i++) {
          const rec = playGame({
            startGap: g,
            seed: seedBase + g * 100000 + pi * 10000 + oi * 5000 + i,
            policyA: botA,
            policyB: botB,
            styleA: sa,
            styleB: sb,
            cfg: config
          });
          cells[key].games += 1;
          total.games += 1;
          gap[g].games += 1;
          const w = rec.outcome.winner;
          if (w === 'A') {
            if (sa === a) cells[key].winsA += 1;
            else cells[key].winsB += 1;
          } else if (w === 'B') {
            if (sa === a) cells[key].winsB += 1;
            else cells[key].winsA += 1;
          }
          if (rec.outcome.kind === 'double') {
            total.double += 1;
            gap[g].double += 1;
          } else if (rec.outcome.kind === 'timeout') {
            total.timeout += 1;
            gap[g].timeout += 1;
          } else {
            total.single += 1;
          }
          const gm = rec.gamble;
          gamble.attempts += gm.attempts;
          gamble.contacts += gm.contacts;
          gamble.pressureAttempts += gm.pressureAttempts;
          gamble.selfDestructAttempts += gm.selfDestructAttempts;
          gamble.weakAttempts += gm.weakAttempts;
          gamble.weakPressure += gm.weakPressure;
          gamble.weakSelf += gm.weakSelf;
          if (gm.weakAttempts > 0) gamble.weakGames += 1;
          if (gm.weakAttempts >= 2) gamble.weakRepeatGames += 1;
          for (const style of STYLES) {
            const gs = gm.byStyle[style];
            if (!gs) continue;
            gamble.byStyle[style].attempts += gs.attempts;
            gamble.byStyle[style].contacts += gs.contacts;
            gamble.byStyle[style].pressureAttempts += gs.pressureAttempts || 0;
            gamble.byStyle[style].selfDestructAttempts += gs.selfDestructAttempts || 0;
            gamble.byStyle[style].weakAttempts += gs.weakAttempts || 0;
          }
          rollback.count += rec.rollback.count;
          rollback.amount += rec.rollback.amount;
        }
      }
    }
  }

  const pairRates = CROSS_PAIRS.map(([a, b]) => {
    const c = cells[`${a}|${b}`];
    const d = c.winsA + c.winsB;
    return { pair: `${a}|${b}`, rate: d ? (c.winsA / d) * 100 : 50 };
  });
  const maxDev = Math.max(...pairRates.map((r) => Math.abs(r.rate - 50)));
  const pct = (x, d = 1) => Number(x).toFixed(d);
  return {
    label,
    rollbackRatio,
    gaps: gapList,
    gamesPerMatchupPerGap: gamesPer,
    total: {
      games: total.games,
      doubleRate: (total.double / total.games) * 100,
      timeoutRate: (total.timeout / total.games) * 100,
      decisiveRate: (total.single / total.games) * 100
    },
    byGap: Object.fromEntries(
      gapList.map((g) => [
        g,
        {
          games: gap[g].games,
          doubleRate: (gap[g].double / gap[g].games) * 100,
          timeoutRate: (gap[g].timeout / gap[g].games) * 100
        }
      ])
    ),
    decisive: { pairs: pairRates, maxDev },
    gamble: {
      attempts: gamble.attempts,
      contacts: gamble.contacts,
      successRate: gamble.attempts ? (gamble.contacts / gamble.attempts) * 100 : null,
      attemptsPerGame: gamble.attempts / total.games,
      pressurePerGame: gamble.pressureAttempts / total.games,
      selfDestructPerGame: gamble.selfDestructAttempts / total.games,
      pressureShare: gamble.attempts ? (gamble.pressureAttempts / gamble.attempts) * 100 : 0,
      selfDestructShare: gamble.attempts ? (gamble.selfDestructAttempts / gamble.attempts) * 100 : 0,
      weakAttempts: gamble.weakAttempts,
      weakPerGame: gamble.weakAttempts / total.games,
      weakShare: gamble.attempts ? (gamble.weakAttempts / gamble.attempts) * 100 : 0,
      weakPressure: gamble.weakPressure,
      weakSelf: gamble.weakSelf,
      weakGames: gamble.weakGames,
      weakGamesRate: (gamble.weakGames / total.games) * 100,
      weakRepeatGames: gamble.weakRepeatGames,
      weakRepeatRate: (gamble.weakRepeatGames / total.games) * 100,
      byStyle: gamble.byStyle
    },
    rollback: {
      count: rollback.count,
      amount: rollback.amount,
      perGame: rollback.count / total.games,
      amountPerGame: rollback.amount / total.games
    },
    cells,
    fmt: undefined,
    pct
  };
}

const results = [];
const baseline = runVersion('baseline', 0);
results.push(baseline);
if (ratio !== null && ratio > 0) results.push(runVersion(tag, ratio));
const focus = results[results.length - 1];

const outDir = path.resolve(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
const json = { generatedAt: new Date().toISOString(), focus: focus.label, versions: results.map((r) => ({ ...r, fmt: undefined, pct: undefined })) };
fs.writeFileSync(path.join(outDir, `experiment-${tag}.json`), JSON.stringify(json, null, 2));

const f = (x) => Number(x).toFixed(1);
const md = [];
md.push(`# 单版实验：${focus.label}`);
md.push('');
md.push(`样本：每个风格对/格差 ${gamesPer} 局；格差 ${gapList.join('/')}。`);
md.push('');
md.push('## 总览');
md.push('');
md.push('| 指标 | baseline | ' + focus.label + ' |');
md.push('|---|---|---|');
md.push(`| 双输率 | ${f(baseline.total.doubleRate)}% | ${f(focus.total.doubleRate)}% |`);
md.push(`| 超时率 | ${f(baseline.total.timeoutRate)}% | ${f(focus.total.timeoutRate)}% |`);
md.push(`| 决胜率 | ${f(baseline.total.decisiveRate)}% | ${f(focus.total.decisiveRate)}% |`);
md.push(`| 决胜最大偏差 | ${f(baseline.decisive.maxDev)}pp | ${f(focus.decisive.maxDev)}pp |`);
md.push(
  `| 赌成功率 | ${baseline.gamble.successRate === null ? 'N/A' : f(baseline.gamble.successRate) + '%'} | ${
    focus.gamble.successRate === null ? 'N/A' : f(focus.gamble.successRate) + '%'
  } |`
);
md.push('');
md.push('## 双输率与超时率按格差');
md.push('');
md.push('| g | 双输率 baseline | 双输率 ' + focus.label + ' | 超时率 baseline | 超时率 ' + focus.label + ' |');
md.push('|---|---|---|---|---|');
for (const g of gapList) {
  md.push(
    `| ${g} | ${f(baseline.byGap[g].doubleRate)}% | ${f(focus.byGap[g].doubleRate)}% | ${f(baseline.byGap[g].timeoutRate)}% | ${f(focus.byGap[g].timeoutRate)}% |`
  );
}
md.push('');
md.push('## 决胜偏差');
md.push('');
md.push('| 对局 | baseline | ' + focus.label + ' |');
md.push('|---|---|---|');
for (let i = 0; i < CROSS_PAIRS.length; i++) {
  const b = baseline.decisive.pairs[i];
  const c = focus.decisive.pairs[i];
  md.push(`| ${b.pair} | ${f(b.rate)}% | ${f(c.rate)}% |`);
}
md.push('');
md.push('## 赌动作使用频率');
md.push('');
md.push('| 指标 | baseline | ' + focus.label + ' |');
md.push('|---|---|---|');
md.push(`| 赌尝试/局 | ${baseline.gamble.attemptsPerGame.toFixed(2)} | ${focus.gamble.attemptsPerGame.toFixed(2)} |`);
md.push(`| 压线/局 | ${baseline.gamble.pressurePerGame.toFixed(2)} | ${focus.gamble.pressurePerGame.toFixed(2)} |`);
md.push(`| 自爆/局 | ${baseline.gamble.selfDestructPerGame.toFixed(2)} | ${focus.gamble.selfDestructPerGame.toFixed(2)} |`);
md.push(`| 弱方赌/局 | ${baseline.gamble.weakPerGame.toFixed(2)} | ${focus.gamble.weakPerGame.toFixed(2)} |`);
md.push(`| 弱方赌占比 | ${f(baseline.gamble.weakShare)}% | ${f(focus.gamble.weakShare)}% |`);
md.push(`| 弱方出现赌的局 | ${f(baseline.gamble.weakGamesRate)}% | ${f(focus.gamble.weakGamesRate)}% |`);
md.push(`| 弱方反复赌（≥2次/局） | ${f(baseline.gamble.weakRepeatRate)}% | ${f(focus.gamble.weakRepeatRate)}% |`);
md.push('');
md.push('| 风格 | 赌尝试/局 baseline | 赌尝试/局 ' + focus.label + ' |');
md.push('|---|---|---|');
for (const style of STYLES) {
  const b = baseline.gamble.byStyle[style];
  const c = focus.gamble.byStyle[style];
  md.push(`| ${style} | ${(b.attempts / baseline.total.games).toFixed(2)} | ${(c.attempts / focus.total.games).toFixed(2)} |`);
}
md.push('');
md.push('## 回撤触发');
md.push('');
md.push(`- 触发次数：${focus.rollback.count}（${focus.rollback.perGame.toFixed(2)}/局）`);
md.push(`- 回撤总量：${f(focus.rollback.amount)}（${focus.rollback.amountPerGame.toFixed(2)}/局）`);
fs.writeFileSync(path.join(outDir, `experiment-${tag}.md`), md.join('\n') + '\n');

console.log(`version ${focus.label} gaps=${gapList.join('/')} games=${focus.total.games}`);
console.log(
  `double=${f(focus.total.doubleRate)}% timeout=${f(focus.total.timeoutRate)}% decisiveMaxDev=${f(focus.decisive.maxDev)}pp gamble=${focus.gamble.successRate === null ? 'N/A' : f(focus.gamble.successRate) + '%'}`
);
console.log(
  `perGame gamble=${focus.gamble.attemptsPerGame.toFixed(2)} pressure=${focus.gamble.pressurePerGame.toFixed(2)} self=${focus.gamble.selfDestructPerGame.toFixed(2)} weak=${focus.gamble.weakPerGame.toFixed(2)} weakRepeat=${f(focus.gamble.weakRepeatRate)}%`
);
console.log(`rollback count=${focus.rollback.count} amount=${f(focus.rollback.amount)}`);
for (const g of gapList) console.log(`g${g} double=${f(focus.byGap[g].doubleRate)}% timeout=${f(focus.byGap[g].timeoutRate)}%`);
console.log('baseline double', f(baseline.total.doubleRate), 'timeout', f(baseline.total.timeoutRate), 'dev', f(baseline.decisive.maxDev), 'gamble', baseline.gamble.successRate === null ? 'N/A' : f(baseline.gamble.successRate));
