// 威胁感知模型下的数值搜索。
// 主目标：三对风格决胜胜率 50%±3pp；双输率随起始格差单调下降。
// 次目标：压线/自爆赌接触成功率尽量低。只调数值，不改规则结构。
'use strict';

const fs = require('fs');
const path = require('path');
const config = require('./config');
const { createBot, STYLE_NAMES } = require('./lib/bot');
const { playGame } = require('./lib/engine');

const STYLES = STYLE_NAMES;
const CROSS_PAIRS = [
  ['aggressive', 'conservative'],
  ['aggressive', 'bluff'],
  ['conservative', 'bluff']
];
const ALL_PAIRS = [
  ...CROSS_PAIRS,
  ['aggressive', 'aggressive'],
  ['conservative', 'conservative'],
  ['bluff', 'bluff']
];
const BOT_KEYS = ['riskAversion', 'aggression', 'fearTolerance', 'bluffRate', 'mixTemperature', 'gumFear'];
const T_KEYS = ['face', 'spine', 'gaze', 'roar', 'advance', 'pressure', 'selfDestruct'];
const SELF_KEYS = ['advance', 'pressure', 'selfDestruct'];
const RANGE_KEYS = ['face', 'spine', 'gaze', 'roar'];

const BOT_RANGES = {
  aggressive: {
    riskAversion: [0.05, 0.4],
    aggression: [0.6, 1.0],
    fearTolerance: [55, 95],
    bluffRate: [0.02, 0.2],
    mixTemperature: [0.05, 0.4],
    gumFear: [70, 95]
  },
  conservative: {
    riskAversion: [0.35, 0.9],
    aggression: [0.25, 0.85],
    fearTolerance: [35, 75],
    bluffRate: [0.02, 0.2],
    mixTemperature: [0.05, 0.4],
    gumFear: [45, 80]
  },
  bluff: {
    riskAversion: [0.05, 0.6],
    aggression: [0.5, 1.0],
    fearTolerance: [50, 95],
    bluffRate: [0.02, 0.5],
    mixTemperature: [0.05, 0.7],
    gumFear: [55, 95]
  }
};

const THREAT_RANGES = {
  T: {
    face: [2.5, 4.0],
    spine: [3.0, 4.8],
    gaze: [0.8, 1.5],
    roar: [1.6, 2.6],
    advance: [0.8, 1.6],
    pressure: [1.2, 2.4],
    selfDestruct: [2.5, 4.5]
  },
  selfB: {
    advance: [2, 4],
    pressure: [5, 9],
    selfDestruct: [5, 9]
  },
  range: {
    face: [1.8, 2.6],
    spine: [3.0, 4.0],
    gaze: [3.5, 4.8],
    roar: [3.5, 4.5]
  },
  counterMultiplier: [1.3, 1.7],
  guardMultiplier: [0.4, 0.6],
  roarNear: [0.4, 0.6],
  retreatBase: [3, 15],
  retreatInc: [0, 3],
  gumHeal: [8, 22],
  retreatAllowance: [0, 3]
};

const SEARCH_SEED = 9600000;
const FINAL_SEED = 9700000;

function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function rand(rng, lo, hi) {
  return lo + rng() * (hi - lo);
}

function round(value, digits) {
  const f = Math.pow(10, digits);
  return Math.round(value * f) / f;
}

function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

function baselineCandidate() {
  const c = { bots: {}, threat: { T: {}, selfB: {}, range: {} } };
  for (const style of STYLES) {
    c.bots[style] = {};
    for (const key of BOT_KEYS) c.bots[style][key] = config.bots[style][key];
  }
  for (const key of T_KEYS) {
    const sourceKey = key === 'face' ? 'close' : key === 'spine' ? 'rear' : key;
    c.threat.T[key] =
      config.threat.T[key] !== undefined ? config.threat.T[key] : config.threat.T[sourceKey];
  }
  for (const key of SELF_KEYS) c.threat.selfB[key] = config.threat.selfCost[key].B;
  for (const key of RANGE_KEYS) c.threat.range[key] = config.threat.ranges[key];
  c.threat.counterMultiplier = config.counter.multiplier;
  c.threat.guardMultiplier = config.guard.damageMultiplier;
  c.threat.roarNear = config.attacks.roar.nearBandMultiplier;
  c.threat.retreatBase = config.move.retreatFearSteps[0];
  c.threat.retreatInc = config.move.retreatFearSteps[1] - config.move.retreatFearSteps[0];
  c.threat.gumHeal = config.gum.heal;
  c.threat.retreatAllowance = config.board.retreatAllowance;
  return c;
}

function applyCandidate(c) {
  for (const style of STYLES) Object.assign(config.bots[style], c.bots[style]);
  for (const key of T_KEYS) config.threat.T[key] = c.threat.T[key];
  for (const key of SELF_KEYS) config.threat.selfCost[key].B = c.threat.selfB[key];
  for (const key of RANGE_KEYS) config.threat.ranges[key] = c.threat.range[key];
  config.counter.multiplier = c.threat.counterMultiplier;
  config.guard.damageMultiplier = c.threat.guardMultiplier;
  config.attacks.roar.nearBandMultiplier = c.threat.roarNear;
  const rb = Math.round(c.threat.retreatBase);
  const ri = Math.round(c.threat.retreatInc);
  config.move.retreatFearSteps = [rb, rb + ri, rb + 2 * ri];
  config.gum.heal = c.threat.gumHeal;
  config.board.retreatAllowance = c.threat.retreatAllowance;
}

function randomCandidate(rng, base) {
  const c = clone(base);
  for (const style of STYLES) {
    for (const key of BOT_KEYS) {
      const [lo, hi] = BOT_RANGES[style][key];
      c.bots[style][key] = round(rand(rng, lo, hi), 3);
    }
  }
  for (const key of T_KEYS) c.threat.T[key] = round(rand(rng, ...THREAT_RANGES.T[key]), 2);
  for (const key of SELF_KEYS) c.threat.selfB[key] = round(rand(rng, ...THREAT_RANGES.selfB[key]), 2);
  for (const key of RANGE_KEYS) c.threat.range[key] = round(rand(rng, ...THREAT_RANGES.range[key]), 1);
  c.threat.counterMultiplier = round(rand(rng, ...THREAT_RANGES.counterMultiplier), 2);
  c.threat.guardMultiplier = round(rand(rng, ...THREAT_RANGES.guardMultiplier), 2);
  c.threat.roarNear = round(rand(rng, ...THREAT_RANGES.roarNear), 2);
  c.threat.retreatBase = Math.round(rand(rng, ...THREAT_RANGES.retreatBase));
  c.threat.retreatInc = Math.round(rand(rng, ...THREAT_RANGES.retreatInc));
  c.threat.gumHeal = Math.round(rand(rng, ...THREAT_RANGES.gumHeal));
  c.threat.retreatAllowance = Math.round(rand(rng, ...THREAT_RANGES.retreatAllowance));
  return c;
}

function legacyAnchor(base) {
  const c = clone(base);
  Object.assign(c.bots.aggressive, {
    riskAversion: 0.25,
    aggression: 0.7,
    fearTolerance: 70,
    bluffRate: 0.157,
    mixTemperature: 0.257,
    gumFear: 88.05
  });
  Object.assign(c.bots.conservative, {
    riskAversion: 0.8,
    aggression: 0.75,
    fearTolerance: 80,
    bluffRate: 0.103,
    mixTemperature: 0.371,
    gumFear: 78.838
  });
  Object.assign(c.bots.bluff, {
    riskAversion: 0.332,
    aggression: 0.681,
    fearTolerance: 66.267,
    bluffRate: 0.315,
    mixTemperature: 0.461,
    gumFear: 62.186
  });
  return c;
}

function anchors(base) {
  const list = [legacyAnchor(base)];
  const add = (patch) => {
    const c = clone(base);
    for (const [style, params] of Object.entries(patch.bots || {})) Object.assign(c.bots[style], params);
    if (patch.T) Object.assign(c.threat.T, patch.T);
    if (patch.selfB) Object.assign(c.threat.selfB, patch.selfB);
    if (patch.range) Object.assign(c.threat.range, patch.range);
    for (const key of [
      'counterMultiplier',
      'guardMultiplier',
      'roarNear',
      'retreatBase',
      'retreatInc',
      'gumHeal',
      'retreatAllowance'
    ]) {
      if (patch[key] !== undefined) c.threat[key] = patch[key];
    }
    list.push(c);
  };
  add({ T: { pressure: 1.4, selfDestruct: 2.8 }, selfB: { pressure: 6, selfDestruct: 6 } });
  add({ T: { pressure: 2.0, selfDestruct: 4.0 }, selfB: { pressure: 8, selfDestruct: 9 } });
  add({ range: { face: 2.4, spine: 3.8, gaze: 4.6, roar: 4.4 } });
  add({ counterMultiplier: 1.7, guardMultiplier: 0.4, roarNear: 0.4 });
  add({
    bots: {
      aggressive: { riskAversion: 0.15, aggression: 0.85, fearTolerance: 85 },
      conservative: { riskAversion: 0.6, aggression: 0.6, fearTolerance: 60 },
      bluff: { riskAversion: 0.35, aggression: 0.75, fearTolerance: 70 }
    }
  });
  add({
    bots: {
      conservative: { riskAversion: 0.75, aggression: 0.55, fearTolerance: 60 },
      bluff: { riskAversion: 0.2, aggression: 0.8, fearTolerance: 80, bluffRate: 0.2, mixTemperature: 0.25 }
    }
  });
  add({
    bots: {
      conservative: { riskAversion: 0.7, aggression: 0.6, fearTolerance: 65 },
      bluff: { riskAversion: 0.25, aggression: 0.75, fearTolerance: 75, bluffRate: 0.2, mixTemperature: 0.3 }
    }
  });
  add({
    bots: {
      aggressive: { riskAversion: 0.3, aggression: 0.65, fearTolerance: 65 },
      conservative: { riskAversion: 0.8, aggression: 0.5, fearTolerance: 65 },
      bluff: { riskAversion: 0.2, aggression: 0.85, fearTolerance: 85, bluffRate: 0.15, mixTemperature: 0.2 }
    }
  });
  add({
    bots: {
      conservative: { riskAversion: 0.75, aggression: 0.6, fearTolerance: 70 },
      bluff: { riskAversion: 0.3, aggression: 0.8, fearTolerance: 80, bluffRate: 0.15, mixTemperature: 0.2 }
    }
  });
  add({
    bots: {
      conservative: { riskAversion: 0.9, aggression: 0.65, fearTolerance: 70 },
      bluff: { riskAversion: 0.25, aggression: 0.8, fearTolerance: 80, bluffRate: 0.15, mixTemperature: 0.2 }
    }
  });
  add({
    bots: {
      conservative: { riskAversion: 0.7, aggression: 0.55, fearTolerance: 60 },
      bluff: { riskAversion: 0.15, aggression: 0.85, fearTolerance: 85, bluffRate: 0.1, mixTemperature: 0.15 }
    }
  });
  add({
    bots: {
      conservative: { riskAversion: 0.95, aggression: 0.25, fearTolerance: 45, bluffRate: 0.02, mixTemperature: 0.1 },
      bluff: { riskAversion: 0.15, aggression: 0.9, fearTolerance: 90, bluffRate: 0.1, mixTemperature: 0.15 }
    }
  });
  add({
    bots: {
      conservative: { riskAversion: 0.9, aggression: 0.4, fearTolerance: 55, bluffRate: 0.02, mixTemperature: 0.2 },
      bluff: { riskAversion: 0.2, aggression: 0.85, fearTolerance: 85, bluffRate: 0.1, mixTemperature: 0.2 }
    }
  });
  add({
    bots: {
      aggressive: { riskAversion: 0.3, aggression: 0.7, fearTolerance: 70 },
      conservative: { riskAversion: 0.85, aggression: 0.5, fearTolerance: 60, bluffRate: 0.05, mixTemperature: 0.2 },
      bluff: { riskAversion: 0.2, aggression: 0.8, fearTolerance: 80, bluffRate: 0.15, mixTemperature: 0.25 }
    }
  });
  add({
    bots: {
      aggressive: { riskAversion: 0.2, aggression: 0.75, fearTolerance: 75 },
      conservative: { riskAversion: 0.95, aggression: 0.5, fearTolerance: 60, bluffRate: 0.05, mixTemperature: 0.2 },
      bluff: { riskAversion: 0.15, aggression: 0.85, fearTolerance: 85, bluffRate: 0.1, mixTemperature: 0.2 }
    }
  });
  add({
    bots: {
      aggressive: { riskAversion: 0.25, aggression: 0.75, fearTolerance: 75 },
      conservative: { riskAversion: 0.8, aggression: 0.35, fearTolerance: 50 },
      bluff: { riskAversion: 0.1, aggression: 0.95, fearTolerance: 90, bluffRate: 0.05, mixTemperature: 0.1 }
    }
  });
  add({ retreatBase: 6, retreatInc: 1, gumHeal: 14 });
  add({ retreatBase: 7, retreatInc: 1, gumHeal: 12 });
  add({
    retreatBase: 6,
    retreatInc: 1,
    gumHeal: 14,
    bots: {
      conservative: { riskAversion: 0.8, aggression: 0.45, fearTolerance: 55 },
      bluff: { riskAversion: 0.2, aggression: 0.85, fearTolerance: 85, bluffRate: 0.15, mixTemperature: 0.2 }
    }
  });
  add({
    bots: {
      aggressive: { riskAversion: 0.2, aggression: 0.75, fearTolerance: 75 },
      conservative: { riskAversion: 0.85, aggression: 0.55, fearTolerance: 65 },
      bluff: { riskAversion: 0.05, aggression: 1.0, fearTolerance: 95, bluffRate: 0.02, mixTemperature: 0.05 }
    }
  });
  add({
    bots: {
      aggressive: { riskAversion: 0.2, aggression: 0.75, fearTolerance: 75 },
      conservative: { riskAversion: 0.8, aggression: 0.6, fearTolerance: 70 },
      bluff: { riskAversion: 0.1, aggression: 0.95, fearTolerance: 90, bluffRate: 0.05, mixTemperature: 0.1 }
    }
  });
  add({
    bots: {
      aggressive: { riskAversion: 0.25, aggression: 0.7, fearTolerance: 70 },
      conservative: { riskAversion: 0.9, aggression: 0.7, fearTolerance: 75 },
      bluff: { riskAversion: 0.15, aggression: 0.9, fearTolerance: 90, bluffRate: 0.05, mixTemperature: 0.1 }
    }
  });
  add({
    bots: {
      aggressive: { riskAversion: 0.25, aggression: 0.8, fearTolerance: 80 },
      conservative: { riskAversion: 0.95, aggression: 0.4, fearTolerance: 55 },
      bluff: { riskAversion: 0.05, aggression: 0.9, fearTolerance: 95, bluffRate: 0.02, mixTemperature: 0.05 }
    }
  });
  add({
    retreatBase: 10,
    retreatInc: 1,
    gumHeal: 10,
    retreatAllowance: 1,
    bots: {
      aggressive: { riskAversion: 0.19, aggression: 0.684, fearTolerance: 84.157, bluffRate: 0.051, mixTemperature: 0.111, gumFear: 92.791 },
      conservative: { riskAversion: 0.747, aggression: 0.29, fearTolerance: 47.452, bluffRate: 0.127, mixTemperature: 0.4, gumFear: 65.964 },
      bluff: { riskAversion: 0.242, aggression: 0.537, fearTolerance: 67.369, bluffRate: 0.173, mixTemperature: 0.562, gumFear: 65.715 }
    }
  });
  add({
    retreatBase: 12,
    retreatInc: 1,
    gumHeal: 8,
    retreatAllowance: 0,
    bots: {
      aggressive: { riskAversion: 0.2, aggression: 0.75, fearTolerance: 75 },
      conservative: { riskAversion: 0.8, aggression: 0.5, fearTolerance: 60 },
      bluff: { riskAversion: 0.15, aggression: 0.85, fearTolerance: 85, bluffRate: 0.05, mixTemperature: 0.1 }
    }
  });
  add({
    retreatBase: 8,
    retreatInc: 1,
    gumHeal: 12,
    retreatAllowance: 0,
    bots: {
      aggressive: { riskAversion: 0.2, aggression: 0.75, fearTolerance: 75 },
      conservative: { riskAversion: 0.8, aggression: 0.5, fearTolerance: 60 },
      bluff: { riskAversion: 0.2, aggression: 0.8, fearTolerance: 80, bluffRate: 0.1, mixTemperature: 0.2 }
    }
  });
  return list;
}

function perturb(base, rng) {
  const c = clone(base);
  const n = 1 + Math.floor(rng() * 4);
  for (let k = 0; k < n; k++) {
    if (rng() < 0.65) {
      const style = STYLES[Math.floor(rng() * STYLES.length)];
      const key = BOT_KEYS[Math.floor(rng() * BOT_KEYS.length)];
      const [lo, hi] = BOT_RANGES[style][key];
      c.bots[style][key] = round(clamp(c.bots[style][key] + (rng() * 2 - 1) * (hi - lo) * 0.35, lo, hi), 3);
    } else if (rng() < 0.75) {
      const key = T_KEYS[Math.floor(rng() * T_KEYS.length)];
      const [lo, hi] = THREAT_RANGES.T[key];
      c.threat.T[key] = round(clamp(c.threat.T[key] + (rng() * 2 - 1) * (hi - lo) * 0.3, lo, hi), 2);
    } else if (rng() < 0.8) {
      const key = SELF_KEYS[Math.floor(rng() * SELF_KEYS.length)];
      const [lo, hi] = THREAT_RANGES.selfB[key];
      c.threat.selfB[key] = round(clamp(c.threat.selfB[key] + (rng() * 2 - 1) * (hi - lo) * 0.3, lo, hi), 2);
    } else if (rng() < 0.9) {
      const keys = ['retreatBase', 'retreatInc', 'gumHeal', 'retreatAllowance'];
      const key = keys[Math.floor(rng() * keys.length)];
      const [lo, hi] = THREAT_RANGES[key];
      c.threat[key] = Math.round(clamp(c.threat[key] + (rng() * 2 - 1) * (hi - lo) * 0.3, lo, hi));
    } else {
      const key = RANGE_KEYS[Math.floor(rng() * RANGE_KEYS.length)];
      const [lo, hi] = THREAT_RANGES.range[key];
      c.threat.range[key] = round(clamp(c.threat.range[key] + (rng() * 2 - 1) * (hi - lo) * 0.3, lo, hi), 1);
    }
  }
  return c;
}

function runPairs(pairs, gaps, gamesPer, seedBase) {
  const cells = {};
  const gapGames = {};
  const gapDouble = {};
  const byStyle = {};
  let attempts = 0;
  let contacts = 0;
  for (const style of STYLES) byStyle[style] = { attempts: 0, contacts: 0 };
  for (let pi = 0; pi < pairs.length; pi++) {
    const [a, b] = pairs[pi];
    const key = `${a}|${b}`;
    const cell = { winsA: 0, winsB: 0, games: 0 };
    cells[key] = cell;
    const orders = a === b ? [[a, b]] : [[a, b], [b, a]];
    for (const gap of gaps) {
      for (let oi = 0; oi < orders.length; oi++) {
        const [sa, sb] = orders[oi];
        const botA = createBot(sa, null, config);
        const botB = createBot(sb, null, config);
        for (let i = 0; i < gamesPer; i++) {
          const seed = seedBase + gap * 100000 + pi * 10000 + oi * 5000 + i;
          const rec = playGame({
            startGap: gap,
            seed,
            policyA: botA,
            policyB: botB,
            styleA: sa,
            styleB: sb,
            cfg: config
          });
          cell.games += 1;
          gapGames[gap] = (gapGames[gap] || 0) + 1;
          if (rec.outcome.kind === 'double') gapDouble[gap] = (gapDouble[gap] || 0) + 1;
          const w = rec.outcome.winner;
          if (w === 'A') {
            if (sa === a) cell.winsA += 1;
            else cell.winsB += 1;
          } else if (w === 'B') {
            if (sa === a) cell.winsB += 1;
            else cell.winsA += 1;
          }
          attempts += rec.gamble.attempts;
          contacts += rec.gamble.contacts;
          for (const [style, g] of Object.entries(rec.gamble.byStyle)) {
            byStyle[style].attempts += g.attempts;
            byStyle[style].contacts += g.contacts;
          }
        }
      }
    }
  }
  return { cells, gapGames, gapDouble, gamble: { attempts, contacts, byStyle } };
}

function summarize(result) {
  const rates = [];
  for (const [a, b] of CROSS_PAIRS) {
    const cell = result.cells[`${a}|${b}`];
    const d = cell.winsA + cell.winsB;
    rates.push({ pair: `${a}|${b}`, rate: d ? (cell.winsA / d) * 100 : 50 });
  }
  const maxDev = Math.max(...rates.map((r) => Math.abs(r.rate - 50)));
  const doubleRates = [1, 2, 3, 4].map((g) =>
    result.gapGames[g] ? ((result.gapDouble[g] || 0) / result.gapGames[g]) * 100 : 0
  );
  let violation = 0;
  for (let i = 0; i < 3; i++) violation += Math.max(0, doubleRates[i + 1] - doubleRates[i]);
  const attempts = result.gamble.attempts;
  const success = attempts >= 100 ? result.gamble.contacts / attempts : 1;
  const feasible = maxDev <= 3 && violation <= 0.5;
  const score = feasible
    ? success * 100 + maxDev * 0.1 + violation * 10
    : 1000 + maxDev * 10 + violation * 10 + success;
  return { rates, maxDev, doubleRates, violation, success, attempts, feasible, score };
}

function evaluate(cand, gaps, gamesPer, seedBase) {
  applyCandidate(cand);
  const result = runPairs(CROSS_PAIRS, gaps, gamesPer, seedBase);
  return { cand, result, summary: summarize(result) };
}

function evaluateFull(cand, gamesPer) {
  applyCandidate(cand);
  const result = runPairs(ALL_PAIRS, [1, 2, 3, 4], gamesPer, FINAL_SEED);
  const decisive = {};
  const total = {};
  for (const a of STYLES) {
    decisive[a] = {};
    total[a] = {};
  }
  for (const [a, b] of ALL_PAIRS) {
    const cell = result.cells[`${a}|${b}`];
    const d = cell.winsA + cell.winsB;
    if (a === b) {
      decisive[a][b] = 50;
      total[a][b] = ((cell.winsA + cell.winsB) / (2 * cell.games)) * 100;
    } else {
      decisive[a][b] = d ? (cell.winsA / d) * 100 : 50;
      decisive[b][a] = d ? (cell.winsB / d) * 100 : 50;
      total[a][b] = (cell.winsA / cell.games) * 100;
      total[b][a] = (cell.winsB / cell.games) * 100;
    }
  }
  const doubleRates = [1, 2, 3, 4].map((g) =>
    result.gapGames[g] ? ((result.gapDouble[g] || 0) / result.gapGames[g]) * 100 : 0
  );
  return { result, decisive, total, doubleRates };
}

function fmt(v, d) {
  return Number(v).toFixed(d);
}

function main() {
  const rng = makeRng(SEARCH_SEED);
  const base = baselineCandidate();
  const candidates = [base, ...anchors(base)];
  for (let i = 0; i < 40; i++) candidates.push(randomCandidate(rng, base));

  const gaps = [1, 2, 3, 4];
  const gamesPer = 200;
  const evaluated = [];
  console.log(`search: ${candidates.length} candidates`);
  for (let i = 0; i < candidates.length; i++) {
    const item = evaluate(candidates[i], gaps, gamesPer, SEARCH_SEED);
    evaluated.push(item);
    if ((i + 1) % 5 === 0 || i === candidates.length - 1) {
      const best = Math.min(...evaluated.map((e) => e.summary.score));
      console.log(
        `  ${i + 1}/${candidates.length} best=${fmt(best, 2)} curDev=${fmt(item.summary.maxDev, 1)}` +
          ` curDouble=${item.summary.doubleRates.map((x) => fmt(x, 1)).join('/')}` +
          ` curGamble=${fmt(item.summary.success * 100, 1)}%`
      );
    }
  }

  evaluated.sort((x, y) => x.summary.score - y.summary.score);
  const localSeeds = evaluated.slice(0, 6);
  for (let i = 0; i < localSeeds.length; i++) {
    for (let j = 0; j < 5; j++) {
      evaluated.push(evaluate(perturb(localSeeds[i].cand, rng), gaps, gamesPer, SEARCH_SEED));
    }
    console.log(`  local ${i + 1}/${localSeeds.length}`);
  }

  evaluated.sort((x, y) => x.summary.score - y.summary.score);
  const finalPool = evaluated.slice(0, 6).map((e) => e.cand);
  const finalEvaluated = finalPool.map((cand) => evaluate(cand, gaps, 800, FINAL_SEED));
  finalEvaluated.sort((x, y) => x.summary.score - y.summary.score);
  const bestItem = finalEvaluated[0];
  const best = bestItem.cand;
  console.log(
    `best final dev=${fmt(bestItem.summary.maxDev, 1)} ` +
      `double=${bestItem.summary.doubleRates.map((x) => fmt(x, 1)).join('/')} ` +
      `gamble=${fmt(bestItem.summary.success * 100, 1)}%`
  );

  const full = evaluateFull(best, 800);
  const outDir = path.resolve(__dirname, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  const json = {
    generatedAt: new Date().toISOString(),
    objective: '决胜胜率 50±3pp；双输率随格差单调下降；最小化压线/自爆赌接触成功率',
    bestParams: best,
    decisiveMatrix: full.decisive,
    totalMatrix: full.total,
    doubleByGap: full.doubleRates,
    gamble: full.result.gamble,
    search: {
      candidates: evaluated.length,
      gamesPerMatchup: gamesPer,
      bestScore: bestItem.summary.score,
      bestDeviation: bestItem.summary.maxDev,
      bestDoubleRates: bestItem.summary.doubleRates,
      bestGambleSuccess: bestItem.summary.success,
      top5: evaluated.slice(0, 5).map((e) => ({
        score: e.summary.score,
        maxDev: e.summary.maxDev,
        doubleRates: e.summary.doubleRates,
        gambleSuccess: e.summary.success,
        params: e.cand
      }))
    },
    finalGamesPerMatchup: 800
  };
  fs.writeFileSync(path.join(outDir, 'search-results.json'), JSON.stringify(json, null, 2));

  const md = [];
  md.push('# 威胁感知模型数值搜索结果');
  md.push('');
  md.push('目标：三对风格决胜胜率 50%±3pp；双输率随起始格差单调下降；最小化压线/自爆赌接触成功率。');
  md.push('');
  md.push('## 最终参数');
  md.push('');
  md.push('| 风格 | riskAversion | aggression | fearTolerance | bluffRate | mixTemperature | gumFear |');
  md.push('|---|---|---|---|---|---|---|');
  for (const style of STYLES) {
    const p = best.bots[style];
    md.push(`| ${style} | ${p.riskAversion} | ${p.aggression} | ${p.fearTolerance} | ${p.bluffRate} | ${p.mixTemperature} | ${p.gumFear} |`);
  }
  md.push('');
  md.push('| 威胁数值 | 值 |');
  md.push('|---|---|');
  for (const key of T_KEYS) md.push(`| T.${key} | ${best.threat.T[key]} |`);
  for (const key of SELF_KEYS) md.push(`| selfB.${key} | ${best.threat.selfB[key]} |`);
  for (const key of RANGE_KEYS) md.push(`| range.${key} | ${best.threat.range[key]} |`);
  md.push(`| counterMultiplier | ${best.threat.counterMultiplier} |`);
  md.push(`| guardMultiplier | ${best.threat.guardMultiplier} |`);
  md.push(`| roarNear | ${best.threat.roarNear} |`);
  md.push(`| retreatBase | ${best.threat.retreatBase} |`);
  md.push(`| retreatInc | ${best.threat.retreatInc} |`);
  md.push(`| gumHeal | ${best.threat.gumHeal} |`);
  md.push(`| retreatAllowance | ${best.threat.retreatAllowance} |`);
  md.push('');
  md.push('## 决胜胜率矩阵');
  md.push('');
  md.push('| 行 \\ 列 | 激进 | 保守 | 诈唬 |');
  md.push('|---|---|---|---|');
  for (const a of STYLES) {
    md.push(`| ${a} | ${fmt(full.decisive[a].aggressive, 1)}% | ${fmt(full.decisive[a].conservative, 1)}% | ${fmt(full.decisive[a].bluff, 1)}% |`);
  }
  md.push('');
  md.push('## 含双输总胜率矩阵（观察项）');
  md.push('');
  md.push('| 行 \\ 列 | 激进 | 保守 | 诈唬 |');
  md.push('|---|---|---|---|');
  for (const a of STYLES) {
    md.push(`| ${a} | ${fmt(full.total[a].aggressive, 1)}% | ${fmt(full.total[a].conservative, 1)}% | ${fmt(full.total[a].bluff, 1)}% |`);
  }
  md.push('');
  md.push('## 双输率随格差');
  md.push('');
  md.push('| 起始格差 | 双输率 |');
  md.push('|---|---|');
  full.doubleRates.forEach((r, i) => md.push(`| g=${i + 1} | ${fmt(r, 1)}% |`));
  md.push('');
  const g = full.result.gamble;
  md.push('## 赌接触（压线+自爆）');
  md.push('');
  md.push(`- 尝试：${g.attempts}`);
  md.push(`- 接触双输：${g.contacts}`);
  md.push(`- 成功率：${g.attempts ? fmt((g.contacts / g.attempts) * 100, 1) : 'N/A'}%`);
  md.push('');
  md.push('| 风格 | 尝试 | 接触 | 成功率 |');
  md.push('|---|---|---|---|');
  for (const style of STYLES) {
    const s = g.byStyle[style];
    md.push(`| ${style} | ${s.attempts} | ${s.contacts} | ${s.attempts ? fmt((s.contacts / s.attempts) * 100, 1) : 'N/A'}% |`);
  }
  fs.writeFileSync(path.join(outDir, 'search-report.md'), md.join('\n') + '\n');

  console.log('params');
  console.log(JSON.stringify(best, null, 2));
  console.log('decisive');
  for (const a of STYLES) console.log(a, STYLES.map((b) => fmt(full.decisive[a][b], 1)).join(' '));
  console.log('total');
  for (const a of STYLES) console.log(a, STYLES.map((b) => fmt(full.total[a][b], 1)).join(' '));
  console.log('double', full.doubleRates.map((x) => fmt(x, 1)).join('/'));
  console.log(`gamble ${g.attempts}/${g.contacts} = ${g.attempts ? fmt((g.contacts / g.attempts) * 100, 1) : 'N/A'}%`);
}

main();
