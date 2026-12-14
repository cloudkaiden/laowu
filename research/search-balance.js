// 一轮参数搜索（不迭代逼近）：固定结构，只搜数值，目标 V2/V3/V9 + V4/V6/V10 约束。
// 用法：node research/search-balance.js --seed=20261221 --games=100 --samples=48
'use strict';

const fs = require('fs');
const path = require('path');
const config = require('../sim/config');
const { playGame } = require('../sim/lib/engine');
const { createBot, createScript, STYLE_NAMES, SCRIPT_NAMES } = require('../sim/lib/bot');

const SNAPSHOT = JSON.parse(JSON.stringify(config));
const STYLES = STYLE_NAMES;
const GAPS = [1, 2, 3, 4];

function reset() {
  for (const key of Object.keys(config)) delete config[key];
  Object.assign(config, JSON.parse(JSON.stringify(SNAPSHOT)));
}

// 固定结构：修复射程门控 + 逼近感不受部位射程门控 + 压线成本凸性 + 退让代价
function applyStructure() {
  config.attacks.rangeGate = true;
  config.threat.movementIgnoreRange = true;
  config.threat.selfCost.pressure.B = 2.4;
  config.threat.T.pressure = 2.2;
  config.move.retreatMitigation = 0.5;
  config.move.retreatDodgeFactor = 0.4;
  config.sim.splitRng = true;
}

function readArg(name, fallback) {
  const p = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(p));
  return hit ? hit.slice(p.length) : fallback;
}

const SEED = Number(readArg('seed', 20261221));
const GAMES = Number(readArg('games', 100));
const SCRIPT_GAMES = Number(readArg('script-games', 40));
const SAMPLES = Number(readArg('samples', 48));
const OUT = readArg('out', 'out/search-balance');

function rngFactory(seed) {
  let s = seed >>> 0;
  return function rng() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = rngFactory(SEED);
let cellSeed = SEED;

function runCell(gap, styleA, styleB, games, policyA, policyB) {
  cellSeed += 10000;
  let gamesN = 0;
  let winsA = 0;
  let winsB = 0;
  let double = 0;
  let timeout = 0;
  let draw = 0;
  let beats = 0;
  let gambleAttempts = 0;
  let gambleContacts = 0;
  let firstAdvDec = 0;
  let firstAdvDecWins = 0;
  let lead = 0;
  let leadWin = 0;
  const mirror = styleA === styleB;
  const A = policyA || createBot(styleA, null, config);
  const B = policyB || createBot(styleB, null, config);
  for (let i = 0; i < games; i++) {
    const rec = playGame({
      startGap: gap,
      seed: cellSeed + i,
      policyA: A,
      policyB: B,
      styleA,
      styleB,
      cfg: config
    });
    gamesN += 1;
    beats += rec.outcome.beats;
    const w = rec.outcome.winner;
    if (w === 'A') winsA += 1;
    else if (w === 'B') winsB += 1;
    if (rec.outcome.kind === 'double') double += 1;
    if (rec.outcome.kind === 'timeout') timeout += 1;
    if (rec.outcome.kind === 'timeout' && w === null) draw += 1;
    gambleAttempts += rec.gamble.attempts;
    gambleContacts += rec.gamble.contacts;
    if (mirror && (w === 'A' || w === 'B')) {
      const fa = rec.firstAdvancer;
      if (fa === 'A' || fa === 'B') {
        firstAdvDec += 1;
        if (fa === w) firstAdvDecWins += 1;
      }
      const f8 = rec.fearAfterBeat8;
      if (f8 && f8.A !== f8.B) {
        lead += 1;
        if ((f8.A < f8.B ? 'A' : 'B') === w) leadWin += 1;
      }
    }
  }
  return { gamesN, winsA, winsB, double, timeout, draw, beats, gambleAttempts, gambleContacts, firstAdvDec, firstAdvDecWins, lead, leadWin };
}

function evaluate() {
  const cells = {};
  for (const gap of GAPS) {
    for (const a of STYLES) {
      for (const b of STYLES) {
        cells[`${gap}|${a}|${b}`] = runCell(gap, a, b, GAMES);
      }
    }
  }
  const byGap = {};
  for (const gap of GAPS) {
    let dbl = 0;
    let tmo = 0;
    let games = 0;
    let beats = 0;
    let ga = 0;
    let gc = 0;
    let faDec = 0;
    let faWin = 0;
    let lead = 0;
    let leadWin = 0;
    let seatA = 0;
    let seatB = 0;
    for (const a of STYLES) {
      for (const b of STYLES) {
        const c = cells[`${gap}|${a}|${b}`];
        dbl += c.double;
        tmo += c.timeout;
        games += c.gamesN;
        beats += c.beats;
        ga += c.gambleAttempts;
        gc += c.gambleContacts;
        if (a === b) {
          faDec += c.firstAdvDec;
          faWin += c.firstAdvDecWins;
          lead += c.lead;
          leadWin += c.leadWin;
          seatA += c.winsA;
          seatB += c.winsB;
        }
      }
    }
    byGap[gap] = {
      double: dbl / games,
      timeout: tmo / games,
      avgBeats: beats / games,
      gamble: ga ? gc / ga : null,
      firstAdv: faDec ? faWin / faDec : null,
      lead: lead ? leadWin / lead : null,
      seat: seatA + seatB ? Math.abs(seatA - seatB) / (seatA + seatB) : null
    };
  }
  // V2：同一 AI 下三种玩家风格的决胜胜率极差
  const styleRate = (gap, a, b) => {
    if (a === b) return 0.5;
    const ab = cells[`${gap}|${a}|${b}`];
    const ba = cells[`${gap}|${b}|${a}`];
    const dec = ab.winsA + ab.winsB + ba.winsA + ba.winsB;
    return dec ? (ab.winsA + ba.winsB) / dec : null;
  };
  let v2 = 0;
  for (const gap of GAPS) {
    for (const b of STYLES) {
      const rates = STYLES.map((a) => styleRate(gap, a, b)).filter((x) => x !== null);
      v2 = Math.max(v2, Math.max(...rates) - Math.min(...rates));
    }
  }
  // V3：官方固定打法自身决胜胜率
  let v3 = 0;
  let v3who = '';
  for (const gap of GAPS) {
    for (const name of SCRIPT_NAMES) {
      const script = createScript(name);
      let dec = 0;
      let wins = 0;
      for (const style of STYLES) {
        const bot = createBot(style, null, config);
        for (const seat of ['A', 'B']) {
          const c = runCell(gap, seat === 'A' ? style : name, seat === 'A' ? name : style, SCRIPT_GAMES, seat === 'A' ? bot : script, seat === 'A' ? script : bot);
          dec += c.winsA + c.winsB;
          wins += seat === 'A' ? c.winsB : c.winsA;
        }
      }
      const r = dec ? wins / dec : 0;
      if (r > v3) {
        v3 = r;
        v3who = `${name}@g${gap}`;
      }
    }
  }
  const v6 = Math.max(...GAPS.map((g) => byGap[g].timeout));
  const v9 = Math.min(...GAPS.map((g) => byGap[g].firstAdv ?? 1));
  const v10 = Math.max(...GAPS.map((g) => byGap[g].lead ?? 0));
  const v1 = (() => {
    let a = 0;
    let b = 0;
    for (const gap of GAPS) {
      for (const s of STYLES) {
        a += cells[`${gap}|${s}|${s}`].winsA;
        b += cells[`${gap}|${s}|${s}`].winsB;
      }
    }
    return a + b ? Math.abs(a - b) / (a + b) : null;
  })();
  const avgBeats = GAPS.map((g) => byGap[g].avgBeats);
  const v7ok = Math.min(...avgBeats) >= 11.5 && Math.max(...avgBeats) <= 18;
  const v4g4 = byGap[4].double;
  const v5 = GAPS.every((g, i) => i === 0 || byGap[g].double <= byGap[GAPS[i - 1]].double + 0.005);

  const penalty =
    120 * Math.max(0, v2 - 0.15) +
    100 * Math.max(0, v3 - 0.6) +
    100 * Math.max(0, 0.45 - v9) +
    100 * Math.max(0, v4g4 - 0.2) +
    100 * Math.max(0, v6 - 0.1) +
    60 * Math.max(0, v10 - 0.75) +
    (v5 ? 0 : 20) +
    (v7ok ? 0 : 20) +
    20 * Math.max(0, (v1 || 0) - 0.03);

  return { v1, v2, v3, v3who, v4g4, v5, v6, avgBeats, v9, v10, penalty, byGap };
}

const PARAM_SPECS = [
  ['attacks.closeT', 3.0, 4.3],
  ['attacks.rearT', 3.9, 5.0],
  ['attacks.roarT', 2.1, 3.0],
  ['attacks.gazeT', 1.15, 1.8],
  ['guard.mult', 0.45, 0.7],
  ['gum.heal', 8, 18],
  ['counter.mult', 1.3, 1.8],
  ['pressure.selfB', 1.8, 3.0],
  ['pressure.T', 1.8, 2.6],
  ['retreat.mitigation', 0, 0.6],
  ['retreat.dodge', 0, 0.5]
];

function applyParams(p) {
  applyStructure();
  config.threat.T.close = p['attacks.closeT'];
  config.threat.T.rear = p['attacks.rearT'];
  config.threat.T.roar = p['attacks.roarT'];
  config.threat.T.gaze = p['attacks.gazeT'];
  config.guard.damageMultiplier = p['guard.mult'];
  config.gum.heal = p['gum.heal'];
  config.counter.multiplier = p['counter.mult'];
  config.threat.selfCost.pressure.B = p['pressure.selfB'];
  config.threat.T.pressure = p['pressure.T'];
  config.move.retreatMitigation = p['retreat.mitigation'];
  config.move.retreatDodgeFactor = p['retreat.dodge'];
}

function randomParams() {
  const p = {};
  for (const [k, lo, hi] of PARAM_SPECS) p[k] = lo + rng() * (hi - lo);
  return p;
}

function round3(p) {
  const o = {};
  for (const k of Object.keys(p)) o[k] = Math.round(p[k] * 1000) / 1000;
  return o;
}

function perturb(p) {
  const o = { ...p };
  const n = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < n; i++) {
    const [k, lo, hi] = PARAM_SPECS[Math.floor(rng() * PARAM_SPECS.length)];
    o[k] = Math.min(hi, Math.max(lo, o[k] + (rng() * 2 - 1) * (hi - lo) * 0.25));
  }
  return o;
}

function main() {
  const evaluated = [];
  const total = SAMPLES + 1;
  for (let i = 0; i < total; i++) {
    const p = i === 0 ? {
      'attacks.closeT': SNAPSHOT.threat.T.close,
      'attacks.rearT': SNAPSHOT.threat.T.rear,
      'attacks.roarT': SNAPSHOT.threat.T.roar,
      'attacks.gazeT': SNAPSHOT.threat.T.gaze,
      'guard.mult': SNAPSHOT.guard.damageMultiplier,
      'gum.heal': SNAPSHOT.gum.heal,
      'counter.mult': SNAPSHOT.counter.multiplier,
      'pressure.selfB': 2.4,
      'pressure.T': 2.2,
      'retreat.mitigation': 0.5,
      'retreat.dodge': 0.4
    } : randomParams();
    reset();
    applyParams(p);
    const m = evaluate();
    evaluated.push({ params: round3(p), metrics: m });
    process.stdout.write(
      `  ${i + 1}/${total} pen=${m.penalty.toFixed(1)} V2=${(m.v2 * 100).toFixed(1)} V3=${(m.v3 * 100).toFixed(1)} V6=${(m.v6 * 100).toFixed(1)} V9=${(m.v9 * 100).toFixed(1)}\n`
    );
  }
  // 局部扰动：只对前 3 名各扰 3 个（一次性，不再迭代）
  evaluated.sort((x, y) => x.metrics.penalty - y.metrics.penalty);
  const seeds = evaluated.slice(0, 3).map((e) => e.params);
  for (const base of seeds) {
    for (let j = 0; j < 3; j++) {
      const p = perturb(base);
      reset();
      applyParams(p);
      const m = evaluate();
      evaluated.push({ params: round3(p), metrics: m });
    }
  }
  evaluated.sort((x, y) => x.metrics.penalty - y.metrics.penalty);
  const best = evaluated[0];
  const outDir = path.isAbsolute(OUT) ? OUT : path.resolve(__dirname, OUT);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'search-balance.json'), JSON.stringify({ seed: SEED, games: GAMES, evaluated }, null, 2));
  console.log('\nBEST', JSON.stringify(best, null, 2));
}

main();
