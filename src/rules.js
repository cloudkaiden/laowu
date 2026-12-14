/* 规则层：纯函数，不读写全局状态、不产生随机数、不接 UI。
 * 逐条对齐 sim/lib/threat.js + sim/lib/rules.js 的 BESTSHA18 口径。
 * 任何判定都从这里走，渲染与流程不得各写一套。
 */
'use strict';

const config = require('../data/balance.js');

const BODY_PARTS = ['face', 'back', 'eye', 'throat'];
const ATTACKS = ['face', 'roar', 'gaze', 'spine'];
const MOVES = ['advance', 'retreat', 'stand'];
const ACTION_NAMES = ['face', 'roar', 'gaze', 'spine', 'advance', 'retreat', 'stand'];
const THREAT_PARTS = ['face', 'eye', 'mouth', 'throat', 'back', 'belly'];

function roundInt(x) {
  return Math.round(x);
}

function gapOf(posA, posB) {
  return Math.abs(posA - posB);
}

function bandOf(g) {
  if (g >= 4) return 'far';
  if (g === 3) return 'mid';
  if (g === 2) return 'near';
  if (g === 1) return 'line';
  return 'contact';
}

function isAttack(action) {
  return ATTACKS.indexOf(action) >= 0;
}

function postureAfter(action, current) {
  if (action === 'spine') return 'side';
  if (action === 'face' || action === 'roar' || action === 'gaze' || action === 'advance') return 'forward';
  return current || 'forward';
}

function actionsForBand(band) {
  const base = config.bands[band] || [];
  const attacks = band === 'line' && config.bands.lineFull ? base.concat(['roar', 'gaze']) : base;
  return attacks.concat(MOVES);
}

function attackLegal(action, band) {
  if (!isAttack(action)) return false;
  if ((config.bands[band] || []).indexOf(action) >= 0) return true;
  return !!(config.bands.lineFull && band === 'line' && ['roar', 'gaze'].indexOf(action) >= 0);
}

function sourceOf(action) {
  return (config.threat.sources || {})[action] || null;
}

function TOf(action, band) {
  const source = sourceOf(action);
  if (!source) return 0;
  const direct = config.threat.T[action];
  let t = direct !== undefined ? direct : config.threat.T[source] || 0;
  if (action === 'roar' && band === 'near') t *= config.attacks.roar.nearBandMultiplier;
  if (action === 'roar' && band === 'line' && config.attacks.roar.lineBandMultiplier !== undefined) {
    t *= config.attacks.roar.lineBandMultiplier;
  }
  return t;
}

function occlusionOf(posture) {
  return (config.threat.occlusion || {})[posture] || { half: [], full: [] };
}

function fullyOccluded(posture, part) {
  return occlusionOf(posture).full.indexOf(part) >= 0;
}

function halfPenalty(event, part, posture) {
  const source = sourceOf(event);
  if (occlusionOf(posture).half.indexOf(part) < 0) return 0;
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
  for (let i = 0; i < THREAT_PARTS.length; i++) {
    const part = THREAT_PARTS[i];
    if (!isReachable(action, part, g, posture)) continue;
    const s = (config.threat.S[part] || {})[source] || 0;
    if (!s) continue;
    const guarded = guardParts.indexOf(part) >= 0;
    const c = counter && !guarded ? counterMult : 1;
    const guard = guarded ? guardMult : 1;
    sum += s * c * guard;
  }
  return sum;
}

function neutralBase(action, band) {
  return TOf(action, band) * sumS(action, { counter: false, guardParts: [] });
}

function baseFear(action, band) {
  return neutralBase(action, band);
}

function selfCost(event) {
  const c = (config.threat.selfCost || {})[event];
  if (!c) return 0;
  return c.B * c.A;
}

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

function breakPartOf(action) {
  const a = config.attacks[action];
  return a ? a.breakPart : null;
}

function counterOf(action) {
  return config.counter.map[action] || null;
}

function counterTargetPart(action) {
  return config.counter.targetPart[action] || null;
}

function counterTriggered(action, defenderLastAction) {
  return isAttack(action) && !!defenderLastAction && counterOf(action) === defenderLastAction;
}

function clampFear(fear) {
  return Math.max(0, Math.min(config.fear.max, fear));
}

function gainFear(fear, delta) {
  const next = clampFear(fear + delta);
  return { fear: next, fled: next >= config.fear.max };
}

function healFear(fear, amount) {
  return Math.max(0, fear - amount);
}

function leakTier(fear) {
  const t = config.fear.leakThresholds;
  if (fear >= t[3]) return 'fled';
  if (fear >= t[2]) return 'panic';
  if (fear >= t[1]) return 'shaky';
  if (fear >= t[0]) return 'tense';
  return 'steady';
}

function leakIndex(fear) {
  return ['steady', 'tense', 'shaky', 'panic', 'fled'].indexOf(leakTier(fear));
}

// 仅用于 HUD 的滞回显示；判定与 AI 观测一律用 leakTier。
function stickyLeakTier(fear, previousTier) {
  const order = ['steady', 'tense', 'shaky', 'panic', 'fled'];
  let idx = leakIndex(fear);
  const prev = order.indexOf(previousTier);
  if (prev >= 0) {
    const h = config.fear.leakHysteresis || 0;
    if (idx > prev && idx <= 4) {
      const boundary = config.fear.leakThresholds[idx - 1];
      if (fear < boundary + h) idx = prev;
    } else if (idx < prev && prev >= 1) {
      const boundary = config.fear.leakThresholds[prev - 1];
      if (fear > boundary - h) idx = prev;
    }
  }
  return order[Math.max(0, Math.min(4, idx))];
}

function resolveAttack(opts) {
  const action = opts.action;
  const band = opts.band;
  const out = {
    valid: false,
    action: action,
    base: 0,
    part: null,
    counter: false,
    guarded: false,
    comboStage: 0,
    multiplier: 1,
    fear: 0,
    markThroat: false,
    noFaceNext: false,
    roarDebuffNext: false,
    comboStart: false,
    comboBreak: false
  };
  if (!attackLegal(action, band)) return out;

  let part = null;
  let comboStage = 0;
  let comboMult = 1;

  if (action === 'face') {
    part = BODY_PARTS.indexOf(opts.faceTarget) >= 0 ? opts.faceTarget : 'face';
  } else if (action === 'roar') {
    if (opts.attackerComboStage === 1) {
      comboStage = 2;
      comboMult = config.combo.seg2Multiplier;
      part = 'throat';
    } else if (opts.attackerComboStage === 2) {
      comboStage = 3;
      comboMult = config.combo.seg3Multiplier;
      part = 'throat';
    } else {
      part = 'eye';
    }
  } else if (action === 'spine') {
    part = 'face';
  } else if (action === 'gaze') {
    part = 'throat';
  }

  const counter = counterTriggered(action, opts.defenderLastAction);
  if (counter) part = counterTargetPart(action);

  if (
    opts.defenderPosture === 'back' &&
    (action === 'face' || action === 'roar' || action === 'gaze')
  ) {
    return out;
  }

  const guardParts = opts.defenderGuardParts || [];
  const guarded = guardParts.indexOf(part) >= 0;

  const markedParts = opts.defenderMarkedParts || [];
  let markMult = markedParts.indexOf(part) >= 0 ? config.mark.damageMultiplier : 1;
  if (comboStage === 3 && part === 'throat' && markedParts.indexOf('throat') >= 0) {
    markMult *= config.combo.throatMarkMultiplier;
  }

  const roarMult =
    action === 'roar' && opts.attackerRoarDebuffed ? config.roarDebuff.multiplier : 1;

  const tr = resolveAttackFear(action, band, {
    counter: counter,
    guardParts: guardParts,
    defenderPosture: opts.defenderPosture || 'forward',
    g: config.attacks.rangeGate === false ? undefined : opts.gap,
    postMultiplier: comboMult * markMult * roarMult
  });
  if (!tr.valid) return out;
  const fear = tr.fear;

  out.valid = true;
  out.base = tr.base;
  out.part = part;
  out.counter = counter;
  out.guarded = guarded;
  out.comboStage = comboStage;
  out.multiplier = tr.base > 0 ? fear / tr.base : 1;
  out.fear = fear;

  if (action === 'face') {
    out.comboStart = guardParts.indexOf('face') < 0;
  } else if (action === 'roar') {
    out.noFaceNext = !guarded;
    out.comboBreak = comboStage > 0 && guarded && part === 'throat';
  } else if (action === 'gaze') {
    const gazeCountered = counter && opts.defenderLastAction === 'spine';
    out.markThroat = !(gazeCountered && !guarded);
    out.roarDebuffNext = counter && opts.defenderLastAction === 'roar' && !guarded;
  }

  return out;
}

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
    return { valid: false, source: source, T: T, sumS: 0, base: base, fear: 0 };
  }
  let post = opts.postMultiplier || 1;
  if (post > config.combo.multiplierCap) post = config.combo.multiplierCap;
  let fear = Math.round(T * sum * post);
  if (fear > config.fear.singleHitCap) fear = config.fear.singleHitCap;
  if (fear < 0) fear = 0;
  return { valid: true, source: source, T: T, sumS: sum, base: base, fear: fear };
}

module.exports = {
  config: config,
  BODY_PARTS: BODY_PARTS,
  ATTACKS: ATTACKS,
  MOVES: MOVES,
  ACTION_NAMES: ACTION_NAMES,
  roundInt: roundInt,
  gapOf: gapOf,
  bandOf: bandOf,
  isAttack: isAttack,
  postureAfter: postureAfter,
  actionsForBand: actionsForBand,
  attackLegal: attackLegal,
  baseFear: baseFear,
  breakPartOf: breakPartOf,
  counterOf: counterOf,
  counterTargetPart: counterTargetPart,
  counterTriggered: counterTriggered,
  clampFear: clampFear,
  gainFear: gainFear,
  healFear: healFear,
  leakTier: leakTier,
  leakIndex: leakIndex,
  stickyLeakTier: stickyLeakTier,
  selfCost: selfCost,
  opponentThreat: opponentThreat,
  resolveAttack: resolveAttack
};
