// 威胁感知模型（第一步）：四攻改为 T × ΣS 起点，恐惧增量按可达部位汇总。
// 当前只实现中性姿态、全部位可达的起点；姿态/遮挡/射程与移动双边代价在后续步骤接入。
'use strict';

const config = require('../config');

const PARTS = ['face', 'eye', 'mouth', 'throat', 'back', 'belly'];

function sourceOf(action) {
  return (config.threat.sources || {})[action] || null;
}

function TOf(action, band) {
  const source = sourceOf(action);
  if (!source) return 0;
  const direct = config.threat.T[action];
  let t = direct !== undefined ? direct : config.threat.T[source] || 0;
  if (action === 'roar' && band === 'near') {
    t *= config.attacks.roar.nearBandMultiplier;
  }
  if (action === 'roar' && band === 'line' && config.attacks.roar.lineBandMultiplier !== undefined) {
    t *= config.attacks.roar.lineBandMultiplier;
  }
  return t;
}

// 朝向带来的完全遮挡：以配置遮挡表为准。
function occlusionOf(posture) {
  return (config.threat.occlusion || {})[posture] || { half: [], full: [] };
}

function fullyOccluded(posture, part) {
  return occlusionOf(posture).full.includes(part);
}

function halfPenalty(event, part, posture) {
  const source = sourceOf(event);
  if (!occlusionOf(posture).half.includes(part)) return 0;
  // 吴按声音定位喉，不受半遮挡 +0.2。
  if (source === 'roar' && part === 'throat') return 0;
  return 0.2;
}

function partDistance(event, part, g, posture) {
  const source = sourceOf(event);
  const m = config.threat.M && config.threat.M[source] ? config.threat.M[source][part] || 0 : 0;
  const p = config.threat.P && config.threat.P[posture] ? config.threat.P[posture][part] || 0 : 0;
  const d = g + m + p + halfPenalty(event, part, posture);
  return Math.round(d * 2) / 2;
}

function isReachable(event, part, g, posture) {
  if (fullyOccluded(posture, part)) return false;
  if (g === undefined) return true;
  const range = (config.threat.ranges || {})[event];
  if (range === undefined) return true;
  return partDistance(event, part, g, posture) <= range;
}

// ΣS：同一威胁源下，对所有可达部位求和。
// opts.counter 为真时，未守部位 C=1.5、被守部位 C 回 1.0；被守部位 G=0.5。
function sumS(action, opts) {
  const source = sourceOf(action);
  if (!source) return 0;
  const counter = !!opts.counter;
  const guardParts = opts.guardParts || [];
  const posture = opts.posture || 'forward';
  const g = opts.g;
  const counterMult = config.counter.multiplier;
  const guardMult = config.guard.damageMultiplier;
  let sum = 0;
  for (const part of PARTS) {
    if (!isReachable(action, part, g, posture)) continue;
    const s = (config.threat.S[part] || {})[source] || 0;
    if (!s) continue;
    const guarded = guardParts.includes(part);
    const c = counter && !guarded ? counterMult : 1;
    const guard = guarded ? guardMult : 1;
    sum += s * c * guard;
  }
  return sum;
}

function neutralBase(action, band) {
  return TOf(action, band) * sumS(action, { counter: false, guardParts: [] });
}

// 自己侧行动代价：B_event × A_style。四攻/站定为 0。
function selfCost(event) {
  const c = (config.threat.selfCost || {})[event];
  if (!c) return 0;
  return c.B * c.A;
}

// 对方侧威胁：T_event × ΣS × G（移动事件无相克 C）。
// 移动事件（上前/压线/自爆）默认与攻击一样受部位射程门控。
// threat.movementIgnoreRange=true 时改为「逼近感」不受单部位射程门控，
// 用于验证设计值「上前对方 +5.2 / 压线 +7.7 / 自爆 +15.1」是否被射程门控吃掉。
function opponentThreat(event, opts) {
  const isMovement = event === 'advance' || event === 'pressure' || event === 'selfDestruct';
  const ignoreRange = isMovement && config.threat.movementIgnoreRange;
  return (
    TOf(event) *
    sumS(event, {
      counter: false,
      guardParts: (opts && opts.guardParts) || [],
      posture: (opts && opts.posture) || 'forward',
      g: ignoreRange ? undefined : opts && opts.g
    })
  );
}

// 返回一次攻击的对方侧恐惧增量。
// opts: { counter, guardParts, postMultiplier }
function resolveAttackFear(action, band, opts) {
  const source = sourceOf(action);
  if (!source) return { valid: false, source: null, T: 0, sumS: 0, base: 0, fear: 0 };
  const T = TOf(action, band);
  const sum = sumS(action, {
    counter: !!opts.counter,
    guardParts: opts.guardParts || [],
    posture: opts.defenderPosture || 'forward',
    g: opts.g
  });
  const base = T * sumS(action, { counter: false, guardParts: [], posture: 'forward' });
  if (opts.g !== undefined && sum === 0) {
    return { valid: false, source, T, sumS: 0, base, fear: 0 };
  }
  let post = opts.postMultiplier || 1;
  if (post > config.combo.multiplierCap) post = config.combo.multiplierCap;
  let fear = Math.round(T * sum * post);
  if (fear > config.fear.singleHitCap) fear = config.fear.singleHitCap;
  if (fear < 0) fear = 0;
  return { valid: true, source, T, sumS: sum, base, fear };
}

module.exports = {
  PARTS,
  sourceOf,
  TOf,
  sumS,
  neutralBase,
  selfCost,
  opponentThreat,
  resolveAttackFear
};
