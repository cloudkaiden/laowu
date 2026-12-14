/* BESTSHA18 战斗基础配置（2026-12-14）
 * 来源：balance-fix-report.md §0 / §6.2；数值不在本文件重算。
 * 与 research/probe.js 的 VARIANTS.BESTSHA18 覆盖表逐字段对齐；
 * sim/config.js 只保留默认口径（口香糖 18），不随本表改动。
 * 仅作为乘区的成长值不在这里，见 src/talent.js（占位）。
 */
'use strict';

module.exports = {
  board: {
    min: -2,
    max: 6,
    retreatAllowance: 2
  },

  fear: {
    start: 0,
    max: 100,
    leakThresholds: [25, 50, 75, 100],
    singleHitCap: 25,
    // 外泄档位的显示滞回（判定与 sim 一致，不带滞回；滞回只用于 HUD 显示）
    leakHysteresis: 3
  },

  attacks: {
    face: { baseFear: 14, breakPart: 'face' },
    roar: { baseFear: 8, nearBandMultiplier: 0.5, lineBandMultiplier: 0.5, breakPart: 'throat' },
    gaze: { baseFear: 4, breakPart: 'eye', markPart: 'throat', markBeats: 2 },
    spine: { baseFear: 11, breakPart: 'back' },
    rangeGate: true
  },

  threat: {
    sources: {
      face: 'close',
      spine: 'rear',
      gaze: 'gaze',
      roar: 'roar',
      advance: 'close',
      pressure: 'close',
      selfDestruct: 'close',
      bodyPress: 'bodyPress'
    },
    T: {
      close: 3.318,
      rear: 4.799,
      gaze: 1.629,
      roar: 2.569,
      advance: 2.2,
      pressure: 1.99,
      selfDestruct: 3.5,
      bodyPress: 2.0
    },
    S: {
      face: { close: 1.2, rear: 0.2, gaze: 0.8, roar: 0.4, bodyPress: 0.8 },
      eye: { close: 0.8, rear: 0.1, gaze: 1.5, roar: 0.6, bodyPress: 0.3 },
      mouth: { close: 0.8, rear: 0.2, gaze: 0.3, roar: 0.9, bodyPress: 0.4 },
      throat: { close: 0.6, rear: 0.3, gaze: 0.7, roar: 1.4, bodyPress: 0.7 },
      back: { close: 0.2, rear: 1.4, gaze: 0.1, roar: 0.3, bodyPress: 0.9 },
      belly: { close: 0.7, rear: 0.6, gaze: 0.1, roar: 0.2, bodyPress: 1.3 }
    },
    selfCost: {
      advance: { B: 3, A: 1.0 },
      retreat: { B: 3, A: 1.0 },
      pressure: { B: 2.626, A: 2.5 },
      selfDestruct: { B: 7, A: 3.0 },
      bodyPress: { B: 4, A: 1.5 }
    },
    ranges: {
      face: 2.2,
      spine: 3.5,
      gaze: 4.2,
      roar: 4.0,
      advance: 2.2,
      pressure: 2.2,
      selfDestruct: 2.2,
      bodyPress: 2.2
    },
    M: {
      close: { face: 0, eye: 0.5, mouth: 0.2, throat: 0.5, back: 0, belly: 0.6 },
      rear: { face: 0.4, eye: 0, mouth: 0.5, throat: 0.4, back: 0, belly: 0.3 },
      gaze: { face: 0.5, eye: 0, mouth: 0.4, throat: 0, back: 1.0, belly: 0.7 },
      roar: { face: 0, eye: 0.4, mouth: 0.2, throat: 0, back: 1.0, belly: 0.8 },
      bodyPress: { face: 0, eye: 0.5, mouth: 0.2, throat: 0.5, back: 0, belly: 0.6 }
    },
    P: {
      forward: { face: 0, eye: 0, mouth: 0, throat: 0, back: 0, belly: 0 },
      side: { face: 0.2, eye: 0.2, mouth: 0.2, throat: 0.2, back: -0.3, belly: 0.4 },
      back: { face: 0.8, eye: 0.8, mouth: 0.8, throat: 0.5, back: -0.3, belly: 0.2 }
    },
    occlusion: {
      forward: { half: ['throat', 'back'], full: [] },
      side: { half: ['mouth', 'belly'], full: [] },
      back: { half: ['belly'], full: ['face', 'eye', 'mouth', 'throat'] }
    },
    rollback: {
      ratio: 0.3,
      windowBeats: 1
    },
    movementIgnoreRange: true
  },

  bands: {
    lineFull: false,
    far: ['roar', 'gaze'],
    mid: ['roar', 'gaze', 'spine'],
    near: ['face', 'roar', 'gaze', 'spine'],
    line: ['face', 'spine'],
    contact: []
  },

  move: {
    advanceSelfHighFear: 20,
    advanceOppLowFear: 5,
    finalAdvanceSelfFear: 5,
    retreatFearSteps: [3, 4, 5],
    retreatMitigation: 0.488,
    advanceStrike: false,
    retreatDodgeFactor: 0.5
  },

  counter: {
    multiplier: 1.647,
    guardedMultiplier: 1.0,
    stopEvenGuarded: false,
    lineGazeCountersFace: false,
    map: { face: 'spine', spine: 'gaze', gaze: 'roar', roar: 'face' },
    targetPart: { face: 'back', spine: 'eye', gaze: 'throat', roar: 'face' }
  },

  guard: {
    points: 2,
    parts: ['face', 'back', 'eye', 'throat'],
    damageMultiplier: 0.558
  },

  mark: { damageMultiplier: 1.5 },

  combo: {
    seg2Multiplier: 1.2,
    seg3Multiplier: 1.5,
    throatMarkMultiplier: 1.25,
    windowBeats: 2,
    chainBeats: 4,
    multiplierCap: 2.0
  },

  gum: { heal: 18.5, cooldownBeats: 10, immunityHits: 1 },

  stalemate: {
    fearPerTrigger: 5,
    triggerBeats: 2,
    shrinkTriggerBeats: 4,
    triggerOnNoAdvance: true,
    shrinkClosesGap: true
  },

  roarDebuff: { multiplier: 0.5, beats: 1 },

  rules: {
    maxBeats: 18,
    hardTimeoutSeconds: 90,
    timeoutRule: 'higher_fear_loses'
  },

  // AI 人格权重：沿用 sim/config.js 的三类 bot 参数。
  // 分档（A1–A5）只决定读招能力、失误率与人格；不改这里的基础规则。
  bots: {
    aggressive: {
      riskAversion: 0.2,
      aggression: 0.8,
      bluffRate: 0.1,
      patience: 2,
      fearTolerance: 80,
      mixTemperature: 0.2,
      gumFear: 88,
      eyeTargetChance: 0.03
    },
    conservative: {
      riskAversion: 0.8,
      aggression: 0.3,
      bluffRate: 0.05,
      patience: 6,
      fearTolerance: 45,
      mixTemperature: 0.1,
      gumFear: 58,
      eyeTargetChance: 0
    },
    bluff: {
      riskAversion: 0.45,
      aggression: 0.6,
      bluffRate: 0.35,
      patience: 3,
      fearTolerance: 65,
      mixTemperature: 0.6,
      gumFear: 75,
      eyeTargetChance: 0.08
    }
  },

  // 单拍选择时限（秒）；任一恐惧 ≥75 或贴线起改为 2 秒
  beatSeconds: 3,
  beatSecondsPanic: 2,
  humanWarnMs: 800
};
