// 三类启发式 bot 与固定打法脚本。
// bot 只看 observation（对方恐惧仅外泄档位），不看引擎内部数值。
'use strict';

const defaultConfig = require('../config');

const STYLE_NAMES = ['aggressive', 'conservative', 'bluff'];

const SCRIPT_NAMES = [
  'always_advance',
  'always_retreat',
  'only_roar',
  'only_gaze',
  'only_spine',
  'only_face',
  'face_loop',
  'turtle'
];

function estimateOppFear(obs) {
  // 信息结构消融实验：仅在 cfg.sim.exposeExactFear=true 时使用精确值；
  // 默认仍只按外泄档位（25 点一档）估计。
  if (obs.oppFearExact !== undefined) return obs.oppFearExact;
  return Math.min(100, obs.oppTierIndex * 25);
}

function scoreAction(action, obs, p) {
  const g = obs.g;
  const tier = obs.oppTierIndex;
  const myFear = obs.myFear;
  const estimateOpp = estimateOppFear(obs);
  const losing = myFear - estimateOpp > 12;
  const urgency = Math.max(0, obs.beat - 7) * 0.4;

  switch (action) {
    case 'stand':
      return 0.35 - urgency * 0.3;
    case 'retreat': {
      let s = 0.7 + p.riskAversion * 2.0 - urgency * 0.25;
      if (myFear >= 55) s += 1.0;
      if (myFear >= 80) s += 1.4;
      if (g >= 4) s -= 0.9;
      if (g <= 2 && tier >= 3) s += 0.6;
      return s;
    }
    case 'advance': {
      let s = p.aggression * 2.4 - p.riskAversion * 0.8 + urgency;
      s -= p.patience * 0.03 * Math.max(0, 4 - obs.beat);
      if (g === 4) s += 1.0;
      if (g === 3) s += 1.2;
      if (g === 2) {
        s += 1.0;
        if (myFear + 20 >= 100) s -= 30;
        else if (myFear + 20 > p.fearTolerance) s -= 2.5;
        if (tier >= 3) s += 0.8;
      }
      if (g === 1) {
        s -= 5.5 + p.riskAversion * 2.0;
        if (losing) s += 2.2;
      }
      return s;
    }
    case 'face': {
      let s = 2.2 + (g === 2 ? 0.9 : 0.2) - p.riskAversion * 0.5 + urgency * 0.5;
      if (obs.oppLast === 'spine') s += 3.2;
      if (myFear >= 75) s -= 0.6;
      // nearSpine：研究用开关，纠正「近带偏好贴脸(7) 而不是棘背(11)」的启发式偏差
      if (p.nearSpine && g === 2) s -= 1.8;
      return s;
    }
    case 'roar': {
      let s = 1.7 + (g >= 3 ? 0.6 : 0.1);
      if (obs.oppLast === 'face') s += 2.6;
      if (obs.myComboStage === 1) s += 3.5;
      if (obs.myComboStage === 2) s += 5.0;
      if (obs.myRoarDebuffed) s -= 1.4;
      return s;
    }
    case 'gaze': {
      let s = 0.8 + (obs.oppLast === 'roar' ? 2.2 : 0);
      if (tier >= 2) s += 0.5;
      if (g === 2) s -= 0.3;
      if (obs.oppMarks.length > 0) s -= 0.2;
      return s;
    }
    case 'spine': {
      let s = 1.4 + (g <= 3 ? 0.5 : 0);
      if (obs.oppLast === 'gaze') s += 2.4;
      if (p.nearSpine && g === 2) s += 1.8;
      return s;
    }
    default:
      return 0;
  }
}

function pickWeighted(scores, legal, temperature, rng) {
  const values = legal.map((action) => scores[action] || 0);
  const max = Math.max(...values);
  const temp = Math.max(0.05, temperature);
  const weights = values.map((v) => Math.exp((v - max) / temp));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < legal.length; i++) {
    r -= weights[i];
    if (r <= 0) return legal[i];
  }
  return legal[legal.length - 1];
}

function chooseGuard(obs, p, rng) {
  const pref = [];
  if (obs.myBreak) pref.push(obs.myBreak);
  for (const part of obs.myMarks) pref.push(part);
  if (obs.oppMarks.includes('throat')) pref.push('throat');
  pref.push('face', 'throat', 'eye', 'back');
  const uniq = [...new Set(pref)];
  if (uniq.length > 1 && rng() < p.mixTemperature * 0.6) {
    const i = 1 + Math.floor(rng() * (uniq.length - 1));
    const tmp = uniq[1];
    uniq[1] = uniq[i];
    uniq[i] = tmp;
  }
  return uniq.slice(0, 2);
}

function chooseFaceTarget(obs) {
  const guarded = obs.oppGuard || [];
  if (obs.oppMarks.length) {
    const marked = obs.oppMarks.find((part) => !guarded.includes(part));
    if (marked) return marked;
  }
  if (obs.oppBreak && !guarded.includes(obs.oppBreak)) return obs.oppBreak;
  const open = ['throat', 'face', 'back', 'eye'].find((part) => !guarded.includes(part));
  return open || 'face';
}

function createBot(styleName, overrides, cfg) {
  const conf = cfg || defaultConfig;
  const base = conf.bots[styleName];
  if (!base) throw new Error(`unknown bot style: ${styleName}`);
  const p = { ...base, ...(overrides || {}) };

  return {
    name: styleName,
    params: p,
    decide(obs, rng) {
      const legal = obs.legalActions;
      let action;
      if (legal.length === 0) {
        action = 'stand';
      } else if (rng() < p.bluffRate) {
        action = legal[Math.floor(rng() * legal.length)];
      } else {
        const scores = {};
        for (const a of legal) scores[a] = scoreAction(a, obs, p);
        action = pickWeighted(scores, legal, p.mixTemperature, rng);
      }
      const guard = chooseGuard(obs, p, rng);
      const gum = obs.gumReady && obs.myFear >= p.gumFear;
      const faceTarget = chooseFaceTarget(obs);
      const gazeTarget = rng() < p.eyeTargetChance ? 'eye' : 'throat';
      // 上前并出招（研究候选）：四攻可附带同拍上前，仅在远/中带（g≥3）启用；
      // 近带及以下仍按「压线」 gamble，不白送。
      const rider =
        p.advanceStrike > 0 &&
        obs.g >= (p.advanceStrikeMinGap === undefined ? 3 : p.advanceStrikeMinGap) &&
        ['face', 'spine', 'roar', 'gaze'].includes(action) &&
        rng() < p.advanceStrike;
      return { action, guard, gum, faceTarget, gazeTarget, advance: rider };
    }
  };
}

function createScript(name) {
  return {
    name,
    decide(obs) {
      const legal = obs.legalActions;
      const has = (a) => legal.includes(a);
      let action = 'stand';
      switch (name) {
        case 'always_advance':
          action = has('advance') ? 'advance' : has('face') ? 'face' : 'stand';
          break;
        case 'always_retreat':
          action = has('retreat') ? 'retreat' : 'stand';
          break;
        case 'only_roar':
          action = has('roar') ? 'roar' : 'stand';
          break;
        case 'only_gaze':
          action = has('gaze') ? 'gaze' : 'stand';
          break;
        case 'only_spine':
          action = has('spine') ? 'spine' : 'stand';
          break;
        case 'only_face':
          action = has('face') ? 'face' : has('advance') && obs.g > 2 ? 'advance' : 'stand';
          break;
        case 'face_loop':
          action =
            obs.g > 2 && has('advance')
              ? 'advance'
              : has('face')
                ? 'face'
                : has('spine')
                  ? 'spine'
                  : 'stand';
          break;
        case 'turtle':
          action = has('retreat') ? 'retreat' : 'stand';
          break;
        default:
          action = 'stand';
      }
      return {
        action,
        guard: ['face', 'throat'],
        gum: false,
        faceTarget: obs.oppBreak || 'face',
        gazeTarget: 'throat'
      };
    }
  };
}

module.exports = {
  STYLE_NAMES,
  SCRIPT_NAMES,
  createBot,
  createScript
};
