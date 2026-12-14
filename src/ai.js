/* AI 决策：A1–A5 分档 + 诈唬/激进/保守人格。
 * 只读 match 生成的 observation；observation 不含玩家精确恐惧、不含玩家本拍选择。
 * 评分函数沿用 sim/lib/bot.js（同一套启发式），分档只做读招裁剪与失误率。
 */
'use strict';

const balance = require('../data/balance.js');
const tierData = require('../data/ai-tiers.js').tiers;
const personaData = require('../data/ai-tiers.js').personas;

function estimateOppFear(obs) {
  return Math.min(100, obs.oppTierIndex * 25);
}

function scoreAction(action, obs, p, tier) {
  const g = obs.g;
  const tierIdx = obs.oppTierIndex;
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
      if (g <= 2 && tierIdx >= 3) s += 0.6;
      return s;
    }
    case 'advance': {
      let s = p.aggression * 2.4 - p.riskAversion * 0.8 + urgency;
      s -= p.patience * 0.03 * Math.max(0, 4 - obs.beat);
      if (g === 4) s += 1.0;
      if (g === 3) s += 1.2;
      if (g === 2) {
        s += 1.0;
        if (tier.index === 3 && myFear >= 50) s -= 99;
        if (myFear + 20 >= 100) s -= 30;
        else if (myFear + 20 > p.fearTolerance) s -= 2.5;
        if (tierIdx >= 3) s += 0.8;
      }
      if (g === 1) {
        s -= 5.5 + p.riskAversion * 2.0;
        if (losing) s += 2.2;
      }
      if (!tier.allowPressure && g <= 2) s -= 99;
      if (g === 1 && !(tier.selfDestructRule && estimateOpp + 25 <= myFear && myFear >= 80)) s -= 99;
      return s;
    }
    case 'face': {
      let s = 2.2 + (g === 2 ? 0.9 : 0.2) - p.riskAversion * 0.5 + urgency * 0.5;
      if (obs.oppLast === 'spine') s += 3.2;
      if (myFear >= 75) s -= 0.6;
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
      if (tierIdx >= 2) s += 0.5;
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
  const max = Math.max.apply(null, values);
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

function chooseGuard(obs, p, rng, tier) {
  const allowed = obs.guardParts || ['face', 'back', 'eye', 'throat'];
  const pref = [];
  if (obs.myBreak && allowed.indexOf(obs.myBreak) >= 0) pref.push(obs.myBreak);
  if (tier.readMarks) {
    for (const part of obs.myMarks) {
      if (allowed.indexOf(part) >= 0) pref.push(part);
    }
  }
  pref.push('face', 'throat', 'eye', 'back');
  const uniq = [];
  for (const part of pref) {
    if (uniq.indexOf(part) < 0 && allowed.indexOf(part) >= 0) uniq.push(part);
  }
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
    const marked = obs.oppMarks.filter((part) => guarded.indexOf(part) < 0)[0];
    if (marked) return marked;
  }
  if (obs.oppBreak && guarded.indexOf(obs.oppBreak) < 0) return obs.oppBreak;
  const open = ['throat', 'face', 'back', 'eye'].filter((part) => guarded.indexOf(part) < 0)[0];
  return open || 'face';
}

function maskObservation(obs, tier) {
  return {
    beat: obs.beat,
    g: obs.g,
    band: obs.band,
    myFear: obs.myFear,
    oppTierIndex: obs.oppTierIndex,
    oppTier: obs.oppTier,
    legalActions: obs.legalActions,
    guardParts: obs.guardParts,
    myBreak: obs.myBreak,
    myMarks: obs.myMarks,
    myComboStage: tier.allowCombo ? obs.myComboStage : 0,
    myRoarDebuffed: obs.myRoarDebuffed,
    gumReady: obs.gumReady,
    oppLast: tier.readLast ? obs.oppLast : null,
    oppBreak: tier.readBreak ? obs.oppBreak : null,
    oppGuard: tier.readGuard ? obs.oppGuard : [],
    oppMarks: tier.readMarks ? obs.oppMarks : []
  };
}

function createAI(tierId, personaId, options) {
  const baseTier = tierData[tierId] || tierData.A1;
  // 关卡可临时开启连招，用于 3-3 教学；不改变该档位的其他行为。
  const tier = (!baseTier.allowCombo && options && options.combo)
    ? Object.assign({}, baseTier, { allowCombo: true })
    : baseTier;
  const persona = personaData[personaId] || personaData.bluff;
  const p = Object.assign({}, balance.bots[persona.style], {
    bluffRate: tier.errorRate
  });
  if (tier.gumFear !== undefined) p.gumFear = tier.gumFear;
  // V11 标定用：关卡可给 AI 增加“犹豫/让招”概率，只影响选招，不改规则数值。
  const mercy = Math.max(0, Math.min(0.6, (options && options.mercy) || 0));

  return {
    tier: tier,
    persona: persona,
    name: tier.name,
    mercy: mercy,
    decide(obs, rng) {
      const masked = maskObservation(obs, tier);
      // A4/A5 只按 60% 概率真的去读对方守势
      if (tier.readGuard && rng() >= 0.6) masked.oppGuard = [];
      const rawLegal = masked.legalActions || [];
      // 分档边界：A1/A2 不后撤、不压线；只有 A5 在必败局才自爆。
      let legal = rawLegal.filter(function (a) {
        if (a === 'retreat' && !tier.allowRetreat) return false;
        if (a === 'advance' && !tier.allowPressure && masked.g <= 2) return false;
        if (a === 'advance' && masked.g <= 1) {
          if (!tier.selfDestructRule) return false;
          if (!(estimateOppFear(masked) + 25 <= masked.myFear && masked.myFear >= 80)) return false;
        }
        return true;
      });
      if (!legal.length) legal = rawLegal.length ? rawLegal.slice() : ['stand'];
      let action;
      if (legal.length === 0) {
        action = 'stand';
      } else if (rng() < tier.errorRate) {
        action = legal[Math.floor(rng() * legal.length)];
      } else {
        const scores = {};
        for (let i = 0; i < legal.length; i++) {
          scores[legal[i]] = scoreAction(legal[i], masked, p, tier);
        }
        action = pickWeighted(scores, legal, p.mixTemperature, rng);
      }
      // A5：压线前有一次假后撤
      if (tier.index === 5 && action === 'advance' && masked.g === 2 &&
        legal.indexOf('retreat') >= 0 && rng() < 0.3) {
        action = 'retreat';
      }
      // V11 关卡补偿：犹豫一拍（站定，不嚼），只在 mercy>0 时消耗随机数，
      // 保证未配置 mercy 的基线仍可逐局复现。
      let forcedStand = false;
      if (mercy > 0 && rng() < mercy) {
        action = 'stand';
        forcedStand = true;
      }
      const guard = chooseGuard(masked, p, rng, tier);
      const gum = !!(tier.allowGum && masked.gumReady && masked.myFear >= p.gumFear && !forcedStand);
      const faceTarget = chooseFaceTarget(masked);
      const eyeChance = tier.allowEye ? (tier.eyeTargetChance || 0) : 0;
      const gazeTarget = rng() < eyeChance ? 'eye' : 'throat';
      return {
        action: action,
        guard: guard,
        gum: gum,
        faceTarget: faceTarget,
        gazeTarget: gazeTarget
      };
    }
  };
}

module.exports = {
  createAI: createAI,
  tierOf: function (id) { return tierData[id] || tierData.A1; },
  personaOf: function (id) { return personaData[id] || personaData.bluff; }
};
