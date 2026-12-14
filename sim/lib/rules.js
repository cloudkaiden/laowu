// 规则层：纯函数，不读写全局状态、不产生随机数、不接 UI。
'use strict';

const config = require('../config');
const threat = require('./threat');

const BODY_PARTS = ['face', 'back', 'eye', 'throat'];
const ATTACKS = ['face', 'roar', 'gaze', 'spine'];
const MOVES = ['advance', 'retreat', 'stand'];
const ACTION_NAMES = ['face', 'roar', 'gaze', 'spine', 'advance', 'retreat', 'stand'];

const BAND_BY_GAP = { 4: 'far', 3: 'mid', 2: 'near', 1: 'line', 0: 'contact' };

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
  return ATTACKS.includes(action);
}

// 身体朝向由动作带来：棘背→侧身；贴脸/吴/眼神/上前→正对；后撤/站定保持。
function postureAfter(action, current) {
  if (action === 'spine') return 'side';
  if (action === 'face' || action === 'roar' || action === 'gaze' || action === 'advance') return 'forward';
  return current || 'forward';
}

function actionsForBand(band) {
  const base = config.bands[band] || [];
  // 贴线补全：lineFull=true 时把 roar/gaze 并入贴线合法动作（相克环才能闭合）
  const attacks = band === 'line' && config.bands.lineFull ? [...base, 'roar', 'gaze'] : base;
  return attacks.concat(MOVES);
}

function attackLegal(action, band) {
  if (!isAttack(action)) return false;
  if ((config.bands[band] || []).includes(action)) return true;
  // 贴线补全：默认只 face/spine，lineFull=true 时加入 roar/gaze，使相克环在贴线闭合。
  return !!(config.bands.lineFull && band === 'line' && ['roar', 'gaze'].includes(action));
}

function baseFear(action, band) {
  return threat.neutralBase(action, band);
}

function breakPartOf(action) {
  const a = config.attacks[action];
  return a ? a.breakPart : null;
}

// 该攻击克制的动作：脸→棘背、棘背→眼神、眼神→吴、吴→贴脸
function counterOf(action) {
  return config.counter.map[action] || null;
}

function counterTargetPart(action) {
  return config.counter.targetPart[action] || null;
}

// 相克判定：对手上一拍使用了被克动作
function counterTriggered(action, defenderLastAction) {
  return isAttack(action) && !!defenderLastAction && counterOf(action) === defenderLastAction;
}

function clampFear(fear) {
  return Math.max(0, Math.min(config.fear.max, fear));
}

// 恐惧只涨不自动降；返回是否逃跑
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

// 起始格差可行性：A 固定 0，B 在 g；双方各留 2 格后退余量，且不出 9 格舞台
function feasibleStartGaps(candidates) {
  const b = config.board;
  return (candidates || b.startGapCandidates).filter((g) => {
    if (!Number.isInteger(g) || g < 1) return false;
    const posA = 0;
    const posB = g;
    if (posA < b.min || posB > b.max) return false;
    if (posA - b.retreatAllowance < b.min) return false;
    if (posB + b.retreatAllowance > b.max) return false;
    return true;
  });
}

// 单次攻击的完整结算（纯函数）
// opts: {
//   action, band, faceTarget,
//   defenderLastAction, defenderGuardParts, defenderMarkedParts,
//   attackerComboStage, attackerRoarDebuffed
// }
function resolveAttack(opts) {
  const action = opts.action;
  const band = opts.band;
  const out = {
    valid: false,
    action,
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
    part = BODY_PARTS.includes(opts.faceTarget) ? opts.faceTarget : 'face';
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

  // 背对时视线/声音锥失效：贴脸、吴、眼神不能成立；棘背仍可绕后。
  if (
    opts.defenderPosture === 'back' &&
    (action === 'face' || action === 'roar' || action === 'gaze')
  ) {
    return out;
  }

  const guardParts = opts.defenderGuardParts || [];
  const guarded = guardParts.includes(part);

  const markedParts = opts.defenderMarkedParts || [];
  let markMult = markedParts.includes(part) ? config.mark.damageMultiplier : 1;
  if (comboStage === 3 && part === 'throat' && markedParts.includes('throat')) {
    markMult *= config.combo.throatMarkMultiplier;
  }

  const roarMult =
    action === 'roar' && opts.attackerRoarDebuffed ? config.roarDebuff.multiplier : 1;

  // 对方侧：先按可达部位汇总 T × S × C × G，再叠加连招/标记/减益。
  // 第一步先按中性姿态、全部位可达计算；姿态/遮挡/射程后续接入。
  const tr = threat.resolveAttackFear(action, band, {
    counter,
    guardParts,
    defenderPosture: opts.defenderPosture || 'forward',
    // 部位距离 D = g + M + P 要真的传进威胁层：此前误传 gap，威胁层读 opts.g，
    // 导致四攻的射程/可达判定被静默跳过（设计文档 §12.3）。attacks.rangeGate=false 可复现旧行为。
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

  // 独特效果：被守住则不生效
  if (action === 'face') {
    // 段 1 只要求「未被守住脸」，打背也算压中
    out.comboStart = !guardParts.includes('face');
  } else if (action === 'roar') {
    out.noFaceNext = !guarded;
    out.comboBreak = comboStage > 0 && guarded && part === 'throat';
  } else if (action === 'gaze') {
    // 背压眼：被棘背克中且未守住时，标记被打断
    const gazeCountered = counter && opts.defenderLastAction === 'spine';
    out.markThroat = !(gazeCountered && !guarded);
    out.roarDebuffNext = counter && opts.defenderLastAction === 'roar' && !guarded;
  }

  return out;
}

module.exports = {
  BODY_PARTS,
  ATTACKS,
  MOVES,
  ACTION_NAMES,
  roundInt,
  gapOf,
  bandOf,
  isAttack,
  postureAfter,
  actionsForBand,
  attackLegal,
  baseFear,
  breakPartOf,
  counterOf,
  counterTargetPart,
  counterTriggered,
  clampFear,
  gainFear,
  healFear,
  leakTier,
  leakIndex,
  feasibleStartGaps,
  resolveAttack
};
