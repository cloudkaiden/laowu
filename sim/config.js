// 吴一把 sim 外部配置
// 战斗初值来自 docs/设计/数值定义.md（v0.1）；全部可覆盖，可直接改本文件。
'use strict';

module.exports = {
  // 空间：一维整数格带
  board: {
    min: -2,
    max: 6,
    startGapCandidates: [1, 2, 3, 4, 5, 6], // 实际可行值由 rules.feasibleStartGaps 过滤
    retreatAllowance: 2
  },

  // 恐惧
  fear: {
    start: 0,
    max: 100,
    leakThresholds: [25, 50, 75, 100], // 稳/紧/抖/炸/逃
    singleHitCap: 25
  },

  // 四攻
  attacks: {
    face: { baseFear: 14, breakPart: 'face' },
    roar: { baseFear: 8, nearBandMultiplier: 0.5, lineBandMultiplier: 0.5, breakPart: 'throat' },
    gaze: { baseFear: 4, breakPart: 'eye', markPart: 'throat', markBeats: 2 },
    spine: { baseFear: 11, breakPart: 'back' },
    // 四攻射程判定（D = g + M + P ≤ ranges[action]）。
    // 默认 false = 保持现行可复现口径；true = 对齐设计文档 §12.3（见研究报告候选 G）。
    rangeGate: false
  },

  // 威胁感知：四攻只产生威胁源，恐惧按可达部位 T × ΣS × C × G 汇总
  // 当前为中性姿态、全部位可达的起点；姿态/遮挡/射程后续接入。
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
      close: 3.25,
      rear: 3.9,
      gaze: 1.15,
      roar: 2.1,
      advance: 1.2,
      pressure: 1.8,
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
      pressure: { B: 7, A: 2.5 },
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

    // 退让回撤：后撤时只回退自己上一次上前给对方的威胁增量。
    // 自己侧自费不回撤；窗口 1 拍；累计不超过该次上前期间对方侧总量。
    rollback: {
      ratio: 0.3,
      windowBeats: 1
    },

    // 移动事件（上前/压线/自爆）的对方侧威胁是否忽略部位射程门控。
    // false = 现行口径（受 ranges.advance/pressure/selfDestruct 门控）；
    // true  = 「逼近感」全部位可达，回到设计值 5.2 / 7.7 / 15.1。
    movementIgnoreRange: false
  },

  // 可用带
  bands: {
    // 贴线补全候选：true 时贴线合法动作从 {face,spine} 扩到 {face,spine,roar,gaze}
    lineFull: false,
    far: ['roar', 'gaze'],
    mid: ['roar', 'gaze', 'spine'],
    near: ['face', 'roar', 'gaze', 'spine'],
    line: ['face', 'spine'],
    contact: []
  },

  // 移动与压线成本
  move: {
    advanceSelfHighFear: 20,   // 压线发起方
    advanceOppLowFear: 5,      // 被压方
    finalAdvanceSelfFear: 5,   // 从贴线最后撞进去的小成本
    retreatFearSteps: [3, 4, 5], // 连续后撤加价
    // 退让保护（默认关）：被接近方后撤时，接近威胁按比例衰减并付退让成本
    retreatMitigation: 0,
    // 研究候选：四攻同拍带上前的挂件（同时秘密出招，不引入轮流先手）
    advanceStrike: false,
    retreatDodgeFactor: 0
  },

  // 单向四环相克：脸压背、背压眼、眼压吼、吼压脸
  counter: {
    multiplier: 1.5,
    guardedMultiplier: 1.0,
    // 被守部位是否仍允许相克打断（false = 现行口径：守势取消相克及其独特效果）
    stopEvenGuarded: false,
    // 贴线相克补全：lineFull 开启时，贴线「眼神」可打断「贴脸」（face>spine>gaze>face 闭环）
    lineGazeCountersFace: false,
    map: { face: 'spine', spine: 'gaze', gaze: 'roar', roar: 'face' },
    targetPart: { face: 'back', spine: 'eye', gaze: 'throat', roar: 'face' }
  },

  // 守势
  guard: {
    points: 2,
    parts: ['face', 'back', 'eye', 'throat'],
    damageMultiplier: 0.5
  },

  // 标记
  mark: { damageMultiplier: 1.5 },

  // 相生连招：贴脸 → 吼 → 老吴
  combo: {
    seg2Multiplier: 1.2,
    seg3Multiplier: 1.5,
    throatMarkMultiplier: 1.25,
    windowBeats: 2,
    chainBeats: 4,
    multiplierCap: 2.0
  },

  // 嚼口香糖
  gum: { heal: 18, cooldownBeats: 10, immunityHits: 1 },

  // 僵持
  stalemate: {
    fearPerTrigger: 5,
    triggerBeats: 2,
    shrinkTriggerBeats: 4,
    // 拖延判定只看「无人上前」（默认只看「不打也不上前」）
    triggerOnNoAdvance: false,
    // 舞台收缩真正把双方各向中间推 1 格（默认只扣后退余量）
    shrinkClosesGap: false
  },

  // 吴被眼压吼后的下一拍输出
  roarDebuff: { multiplier: 0.5, beats: 1 },

  // 一局
  rules: {
    maxBeats: 18,
    hardTimeoutSeconds: 90,
    timeoutRule: 'higher_fear_loses'
  },

  // 三类 bot 的行为参数（不影响规则，只影响选招）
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

  // 跑批设置
  sim: {
    gamesPerMatchup: 300,
    fixedScriptGames: 50,
    seed: 20261210,
    outDir: 'out',
    // 信息结构消融：true 时 observation 额外暴露对方精确恐惧（仅研究用，默认关）
    exposeExactFear: false,
    // 测量口径：true 时双方各用独立随机流，消除共用流造成的座位偏置（默认关）
    splitRng: false
  }
};
