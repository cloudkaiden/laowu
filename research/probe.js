// 研究探针：按变体测 V1–V10 与归因指标。只读 sim/lib 与 sim/config，不改源文件、不写 sim/out。
// 用法：node research/probe.js --variant=baseline --seed=20261214 --games=200
'use strict';

const fs = require('fs');
const path = require('path');

const config = require('../sim/config');
const rules = require('../sim/lib/rules');
const threat = require('../sim/lib/threat');
const { playGame } = require('../sim/lib/engine');
const { createBot, createScript, STYLE_NAMES, SCRIPT_NAMES } = require('../sim/lib/bot');

const STYLE_LABELS = { aggressive: '激进', conservative: '保守', bluff: '诈唬' };
const SCRIPT_LABELS = {
  always_advance: '全压线',
  always_retreat: '全后撤',
  only_roar: '只吴',
  only_gaze: '只眼神',
  only_spine: '只棘背',
  only_face: '只贴脸',
  face_loop: '贴脸-压线循环',
  turtle: '龟缩到超时'
};

// ---------- 配置快照与变体 ----------
const SNAPSHOT = JSON.parse(JSON.stringify(config));

function deepClone(x) {
  return JSON.parse(JSON.stringify(x));
}

function resetConfig() {
  for (const key of Object.keys(config)) delete config[key];
  Object.assign(config, deepClone(SNAPSHOT));
}

function setPath(obj, pathStr, value) {
  const parts = pathStr.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!cur[parts[i]]) cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

// 结构/参数候选。R 前缀=结构修复，P 前缀=纯参数。
const VARIANTS = {
  baseline: [],
  // 复现修复前口径：四攻射程判定被静默跳过
  NOGATE: [['attacks.rangeGate', false]],
  // R1 移动威胁去部位射程门控：恢复设计值「上前 +5.2」
  R1: [['threat.movementIgnoreRange', true]],
  // R2 压线自费凸性：17.5 → 10.5；压线对方威胁 1.8 → 2.2
  R2: [
    ['threat.selfCost.pressure.B', 4.2],
    ['threat.T.pressure', 2.2]
  ],
  // R4 贴线补上吴（×0.5），让贴脸在贴线有可读反制
  R4: [['bands.line', ['face', 'spine', 'roar']]],
  // R5 被守不再取消相克打断（只降 C 与增量）
  R5: [['counter.stopEvenGuarded', true]],
  // F 贴脸退出近带，只在贴线可用
  F: [['bands.near', ['roar', 'gaze', 'spine']]],
  R1R2: [
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 4.2],
    ['threat.T.pressure', 2.2]
  ],
  R1R2F: [
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 4.2],
    ['threat.T.pressure', 2.2],
    ['bands.near', ['roar', 'gaze', 'spine']]
  ],
  R1R2FR4: [
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 4.2],
    ['threat.T.pressure', 2.2],
    ['bands.near', ['roar', 'gaze', 'spine']],
    ['bands.line', ['face', 'spine', 'roar']]
  ],
  R6: [['attacks.roar.nearBandMultiplier', 1.0]],
  BEST: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5]
  ],
  BESTA: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2]
  ],
  BESTA2: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['threat.T.pressure', 2.4]
  ],
  BESTSHA: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true]
  ],
  BESTSHAX: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['sim.exposeExactFear', true]
  ],
  AS25: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.25],
    ['bots.conservative.advanceStrike', 0.25],
    ['bots.bluff.advanceStrike', 0.25]
  ],
  AS50: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.5],
    ['bots.conservative.advanceStrike', 0.5],
    ['bots.bluff.advanceStrike', 0.5]
  ],
  AS100: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 1.0],
    ['bots.conservative.advanceStrike', 1.0],
    ['bots.bluff.advanceStrike', 1.0]
  ],
  BT30: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['threat.T.advance', 3.0]
  ],
  RD: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0]
  ],
  AS50BT: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.5],
    ['bots.conservative.advanceStrike', 0.5],
    ['bots.bluff.advanceStrike', 0.5],
    ['threat.T.advance', 3.0]
  ],
  AS50RD: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.5],
    ['bots.conservative.advanceStrike', 0.5],
    ['bots.bluff.advanceStrike', 0.5],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0]
  ],
  BTRD: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['threat.T.advance', 3.0],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0]
  ],
  AS50BTRD: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.5],
    ['bots.conservative.advanceStrike', 0.5],
    ['bots.bluff.advanceStrike', 0.5],
    ['threat.T.advance', 3.0],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0]
  ],
  LN: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['bands.lineFull', true]
  ],
  AS50LN: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.5],
    ['bots.conservative.advanceStrike', 0.5],
    ['bots.bluff.advanceStrike', 0.5],
    ['bands.lineFull', true]
  ],
  AS50BTLN: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.5],
    ['bots.conservative.advanceStrike', 0.5],
    ['bots.bluff.advanceStrike', 0.5],
    ['threat.T.advance', 3.0],
    ['bands.lineFull', true]
  ],
  ALL: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.5],
    ['bots.conservative.advanceStrike', 0.5],
    ['bots.bluff.advanceStrike', 0.5],
    ['threat.T.advance', 3.0],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0],
    ['bands.lineFull', true]
  ],
  AS50G4: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.5],
    ['bots.conservative.advanceStrike', 0.5],
    ['bots.bluff.advanceStrike', 0.5],
    ['bots.aggressive.advanceStrikeMinGap', 4],
    ['bots.conservative.advanceStrikeMinGap', 4],
    ['bots.bluff.advanceStrikeMinGap', 4]
  ],  AS35G4: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.35],
    ['bots.conservative.advanceStrike', 0.35],
    ['bots.bluff.advanceStrike', 0.35],
    ['bots.aggressive.advanceStrikeMinGap', 4],
    ['bots.conservative.advanceStrikeMinGap', 4],
    ['bots.bluff.advanceStrikeMinGap', 4]
  ],  ALLG4: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.5],
    ['bots.conservative.advanceStrike', 0.5],
    ['bots.bluff.advanceStrike', 0.5],
    ['bots.aggressive.advanceStrikeMinGap', 4],
    ['bots.conservative.advanceStrikeMinGap', 4],
    ['bots.bluff.advanceStrikeMinGap', 4],
    ['threat.T.advance', 3.0],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0],
    ['bands.lineFull', true]
  ],  BESTSHA18: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['gum.heal', 18.5]
  ],  ALLG18: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.5],
    ['bots.conservative.advanceStrike', 0.5],
    ['bots.bluff.advanceStrike', 0.5],
    ['bots.aggressive.advanceStrikeMinGap', 3],
    ['bots.conservative.advanceStrikeMinGap', 3],
    ['bots.bluff.advanceStrikeMinGap', 3],
    ['threat.T.advance', 3.0],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0],
    ['bands.lineFull', true],
    ['gum.heal', 18.5]
  ],  C1: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.5],
    ['bots.conservative.advanceStrike', 0.5],
    ['bots.bluff.advanceStrike', 0.5],
    ['bots.aggressive.advanceStrikeMinGap', 3],
    ['bots.conservative.advanceStrikeMinGap', 3],
    ['bots.bluff.advanceStrikeMinGap', 3],
    ['threat.T.advance', 3.0],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0],
    ['gum.heal', 18.5]
  ],  C2: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.25],
    ['bots.conservative.advanceStrike', 0.25],
    ['bots.bluff.advanceStrike', 0.25],
    ['bots.aggressive.advanceStrikeMinGap', 3],
    ['bots.conservative.advanceStrikeMinGap', 3],
    ['bots.bluff.advanceStrikeMinGap', 3],
    ['threat.T.advance', 3.0],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0],
    ['bands.lineFull', true],
    ['gum.heal', 18.5]
  ],  C3: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.35],
    ['bots.conservative.advanceStrike', 0.35],
    ['bots.bluff.advanceStrike', 0.35],
    ['bots.aggressive.advanceStrikeMinGap', 3],
    ['bots.conservative.advanceStrikeMinGap', 3],
    ['bots.bluff.advanceStrikeMinGap', 3],
    ['threat.T.advance', 3.0],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0],
    ['bands.lineFull', true],
    ['gum.heal', 18.5]
  ],  C4: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.25],
    ['bots.conservative.advanceStrike', 0.25],
    ['bots.bluff.advanceStrike', 0.25],
    ['bots.aggressive.advanceStrikeMinGap', 3],
    ['bots.conservative.advanceStrikeMinGap', 3],
    ['bots.bluff.advanceStrikeMinGap', 3],
    ['threat.T.advance', 3.0],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0],
    ['gum.heal', 18.5]
  ],  C5: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.5],
    ['bots.conservative.advanceStrike', 0.5],
    ['bots.bluff.advanceStrike', 0.5],
    ['bots.aggressive.advanceStrikeMinGap', 2],
    ['bots.conservative.advanceStrikeMinGap', 2],
    ['bots.bluff.advanceStrikeMinGap', 2],
    ['threat.T.advance', 3.0],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0],
    ['gum.heal', 18.5]
  ],  C6: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['move.advanceStrike', true],
    ['bots.aggressive.advanceStrike', 0.35],
    ['bots.conservative.advanceStrike', 0.35],
    ['bots.bluff.advanceStrike', 0.35],
    ['bots.aggressive.advanceStrikeMinGap', 2],
    ['bots.conservative.advanceStrikeMinGap', 2],
    ['bots.bluff.advanceStrikeMinGap', 2],
    ['threat.T.advance', 3.0],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0],
    ['bands.lineFull', true],
    ['gum.heal', 18.5]
  ],  D1: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['threat.T.advance', 3.0],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0],
    ['gum.heal', 18.5]
  ],  D2: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['threat.T.advance', 3.0],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 1.0],
    ['bands.lineFull', true],
    ['gum.heal', 18.5]
  ],  E1: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['gum.heal', 18.5],
    ['counter.stopEvenGuarded', true]
  ],  E2: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['gum.heal', 18.5],
    ['counter.stopEvenGuarded', true],
    ['bands.lineFull', true]
  ],  F1: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['gum.heal', 18.5],
    ['bands.lineFull', true],
    ['counter.lineGazeCountersFace', true]
  ],  F2: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['bands.lineFull', true],
    ['counter.lineGazeCountersFace', true]
  ],  BESTSHASMART: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['bots.aggressive.nearSpine', 1],
    ['bots.conservative.nearSpine', 1],
    ['bots.bluff.nearSpine', 1]
  ],
  BESTSHABOT: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['threat.T.advance', 2.2],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true],
    ['bots.aggressive.fearTolerance', 65],
    ['bots.conservative.fearTolerance', 65],
    ['bots.bluff.fearTolerance', 65],
    ['bots.aggressive.gumFear', 75],
    ['bots.conservative.gumFear', 75],
    ['bots.bluff.gumFear', 75],
    ['bots.aggressive.mixTemperature', 0.3],
    ['bots.conservative.mixTemperature', 0.3],
    ['bots.bluff.mixTemperature', 0.3]
  ],
  BESTSH: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.T.close', 3.318],
    ['threat.T.rear', 4.799],
    ['threat.T.roar', 2.569],
    ['threat.T.gaze', 1.629],
    ['guard.damageMultiplier', 0.558],
    ['gum.heal', 16.283],
    ['counter.multiplier', 1.647],
    ['threat.selfCost.pressure.B', 2.626],
    ['threat.T.pressure', 1.99],
    ['move.retreatMitigation', 0.488],
    ['move.retreatDodgeFactor', 0.5],
    ['stalemate.triggerOnNoAdvance', true],
    ['stalemate.shrinkClosesGap', true]
  ],
  // G = 修复射程门控后的基线；以下候选都在 G 之上
  GR1: [['threat.movementIgnoreRange', true]],
  GR1R2: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 2.4],
    ['threat.T.pressure', 2.2]
  ],
  GR1R2D: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 2.4],
    ['threat.T.pressure', 2.2],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 0.4]
  ],
  GR1R2DR4: [
    ['attacks.rangeGate', true],
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 2.4],
    ['threat.T.pressure', 2.2],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 0.4],
    ['bands.line', ['face', 'spine', 'roar']]
  ],
  // D 退让代价：后撤不再近乎免费化解接近威胁
  D1: [
    ['threat.movementIgnoreRange', true],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 0.4]
  ],
  D2: [
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 2.4],
    ['threat.T.pressure', 2.2],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 0.4]
  ],
  D3: [
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 2.4],
    ['threat.T.pressure', 2.2],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 0.4],
    ['bands.near', ['roar', 'gaze', 'spine']],
    ['bands.line', ['face', 'spine', 'roar']],
    ['counter.stopEvenGuarded', true]
  ],
  E1: [
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 2.4],
    ['threat.T.pressure', 2.2],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 0.4],
    ['counter.stopEvenGuarded', true]
  ],
  E2: [
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 2.4],
    ['threat.T.pressure', 2.2],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 0.4],
    ['counter.stopEvenGuarded', true],
    ['bands.line', ['face', 'spine', 'roar']]
  ],
  D4: [
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 2.4],
    ['threat.T.pressure', 2.2],
    ['move.retreatMitigation', 0.5],
    ['move.retreatDodgeFactor', 0.4],
    ['bands.near', ['roar', 'gaze', 'spine']],
    ['bands.line', ['face', 'spine', 'roar']],
    ['counter.stopEvenGuarded', true],
    ['attacks.roar.nearBandMultiplier', 1.0]
  ],
  S: [
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 4.2],
    ['threat.T.pressure', 2.2],
    ['bands.near', ['roar', 'gaze', 'spine']],
    ['bands.line', ['face', 'spine', 'roar']],
    ['counter.stopEvenGuarded', true],
    ['attacks.roar.nearBandMultiplier', 1.0]
  ],
  // bot 参数消融：只统一保命参数，保留性格参数
  BOTGUM: [
    ['bots.aggressive.gumFear', 75],
    ['bots.conservative.gumFear', 75],
    ['bots.bluff.gumFear', 75],
    ['bots.aggressive.eyeTargetChance', 0.03],
    ['bots.conservative.eyeTargetChance', 0.03],
    ['bots.bluff.eyeTargetChance', 0.03]
  ],
  BOTFEAR: [
    ['bots.aggressive.fearTolerance', 65],
    ['bots.conservative.fearTolerance', 65],
    ['bots.bluff.fearTolerance', 65],
    ['bots.aggressive.gumFear', 75],
    ['bots.conservative.gumFear', 75],
    ['bots.bluff.gumFear', 75],
    ['bots.aggressive.mixTemperature', 0.3],
    ['bots.conservative.mixTemperature', 0.3],
    ['bots.bluff.mixTemperature', 0.3]
  ],
  SBOTFEAR: [
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 4.2],
    ['threat.T.pressure', 2.2],
    ['bands.near', ['roar', 'gaze', 'spine']],
    ['bands.line', ['face', 'spine', 'roar']],
    ['counter.stopEvenGuarded', true],
    ['attacks.roar.nearBandMultiplier', 1.0],
    ['bots.aggressive.fearTolerance', 65],
    ['bots.conservative.fearTolerance', 65],
    ['bots.bluff.fearTolerance', 65],
    ['bots.aggressive.gumFear', 75],
    ['bots.conservative.gumFear', 75],
    ['bots.bluff.gumFear', 75],
    ['bots.aggressive.mixTemperature', 0.3],
    ['bots.conservative.mixTemperature', 0.3],
    ['bots.bluff.mixTemperature', 0.3]
  ],
  R1R2FR4R5: [
    ['threat.movementIgnoreRange', true],
    ['threat.selfCost.pressure.B', 4.2],
    ['threat.T.pressure', 2.2],
    ['bands.near', ['roar', 'gaze', 'spine']],
    ['bands.line', ['face', 'spine', 'roar']],
    ['counter.stopEvenGuarded', true]
  ]
};

function applyVariant(name) {
  const patch = VARIANTS[name];
  if (!patch) throw new Error('unknown variant: ' + name + '\n可选：' + Object.keys(VARIANTS).join(', '));
  for (const [p, v] of patch) setPath(config, p, v);
}

// ---------- 研究用固定打法（只在探针内，不进 sim/lib） ----------
function researchPolicy(name) {
  return {
    name,
    decide(obs, rng) {
      const legal = obs.legalActions;
      const has = (a) => legal.includes(a);
      const pick = (...xs) => xs.find(has) || 'stand';
      let action = 'stand';
      let guard = ['face', 'throat'];
      switch (name) {
        case 'face_spam':
          action = obs.g > 2 ? pick('advance') : pick('face');
          guard = ['face', 'throat'];
          break;
        case 'line_rush':
          action = obs.g > 1 ? pick('advance') : pick('face');
          guard = ['face', 'back'];
          break;
        case 'roar_poke':
          action = pick('roar', 'retreat');
          guard = ['throat', 'face'];
          break;
        case 'gaze_poke':
          action = pick('gaze', 'retreat');
          guard = ['eye', 'face'];
          break;
        case 'spine_poke':
          action = pick('spine', 'advance');
          guard = ['back', 'face'];
          break;
        case 'anti_face':
          // 不护脸：让「吴克贴脸」的打断真正生效
          action = obs.oppLast === 'face' && has('roar') ? 'roar' : pick('face', 'advance', 'stand');
          guard = ['throat', 'back'];
          break;
        case 'anti_turtle':
          action = obs.g > 1 ? pick('advance') : pick('face', 'spine');
          guard = ['face', 'back'];
          break;
        default:
          action = 'stand';
      }
      const guard2 = [...new Set(guard)];
      for (const part of rules.BODY_PARTS) {
        if (guard2.length >= 2) break;
        if (!guard2.includes(part)) guard2.push(part);
      }
      const rider =
        config.move.advanceStrike &&
        obs.g >= 3 &&
        ['face', 'spine', 'roar', 'gaze'].includes(action);
      return {
        action,
        guard: guard2.slice(0, 2),
        gum: rng() < 0.02,
        faceTarget: obs.oppBreak || 'face',
        gazeTarget: 'throat',
        advance: rider
      };
    }
  };
}

const RESEARCH_SCRIPTS = ['face_spam', 'line_rush', 'roar_poke', 'gaze_poke', 'spine_poke', 'anti_face', 'anti_turtle'];

// ---------- 参数 ----------
function readArg(name, fallback) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const ARGS = {
  variant: readArg('variant', 'baseline'),
  seed: Number(readArg('seed', 20261214)),
  games: Number(readArg('games', 400)),
  scriptGames: Number(readArg('script-games', 100)),
  duelGames: Number(readArg('duel-games', 100)),
  gaps: String(readArg('gaps', '1,2,3,4')).split(',').map(Number),
  out: readArg('out', null)
};
const GAPS = ARGS.gaps;

// ---------- 单局跑批 ----------
function emptyCell() {
  return {
    games: 0,
    winsA: 0,
    winsB: 0,
    double: 0,
    timeout: 0,
    draw: 0,
    beats: 0,
    firstAdv: { A: 0, B: 0, both: 0, none: 0 },
    firstAdvDec: 0,
    firstAdvDecWins: 0,
    earlyAdvDec: 0,
    earlyAdvDecWins: 0,
    lead8: { lead: 0, win: 0 },
    actionsA: {},
    actionsB: {},
    gamble: { attempts: 0, contacts: 0 },
    breakdown: null,
    bandBeats: {}
  };
}

function addBreakdown(dst, src) {
  if (!src) return;
  for (const side of ['A', 'B']) {
    if (!dst[side]) dst[side] = {};
    for (const key of Object.keys(src[side])) {
      dst[side][key] = (dst[side][key] || 0) + src[side][key];
    }
  }
}

function addBand(dst, src) {
  for (const key of Object.keys(src || {})) dst[key] = (dst[key] || 0) + src[key];
}

function runCell(gap, styleA, styleB, games, seedBase, opts) {
  const cell = emptyCell();
  const policyA = opts.policyA || createBot(styleA, null, config);
  const policyB = opts.policyB || createBot(styleB, null, config);
  const wantBreakdown = !!opts.breakdown;
  const mirror = styleA === styleB;
  if (wantBreakdown) cell.breakdown = { A: {}, B: {} };
  for (let i = 0; i < games; i++) {
    const rec = playGame({
      startGap: gap,
      seed: seedBase + i,
      policyA,
      policyB,
      styleA,
      styleB,
      cfg: config,
      breakdown: wantBreakdown
    });
    cell.games += 1;
    cell.beats += rec.outcome.beats;
    const w = rec.outcome.winner;
    if (w === 'A') cell.winsA += 1;
    else if (w === 'B') cell.winsB += 1;
    if (rec.outcome.kind === 'double') cell.double += 1;
    if (rec.outcome.kind === 'timeout') cell.timeout += 1;
    if (rec.outcome.kind === 'timeout' && w === null) cell.draw += 1;
    cell.gamble.attempts += rec.gamble.attempts;
    cell.gamble.contacts += rec.gamble.contacts;
    addBand(cell.bandBeats, rec.bandBeats);
    if (wantBreakdown) addBreakdown(cell.breakdown, rec.breakdown);
    if (mirror) {
      const fa = rec.firstAdvancer || 'none';
      cell.firstAdv[fa] = (cell.firstAdv[fa] || 0) + 1;
      if ((w === 'A' || w === 'B') && (fa === 'A' || fa === 'B')) {
        cell.firstAdvDec += 1;
        if (fa === w) cell.firstAdvDecWins += 1;
        if (rec.firstAdvanceBeat !== null && rec.firstAdvanceBeat <= 2) {
          cell.earlyAdvDec += 1;
          if (fa === w) cell.earlyAdvDecWins += 1;
        }
      }
      if (w === 'A' || w === 'B') {
        const f8 = rec.fearAfterBeat8;
        if (f8 && f8.A !== f8.B) {
          const leader = f8.A < f8.B ? 'A' : 'B';
          cell.lead8.lead += 1;
          if (leader === w) cell.lead8.win += 1;
        }
      }
    }
    // 动作结构：镜像局按一侧统计，避免同风格双计
    if (mirror) {
      for (const a of Object.keys(rec.actionCounts)) {
        cell.actionsA[a] = (cell.actionsA[a] || 0) + rec.actionCounts[a];
      }
    }
  }
  return cell;
}

let CELL_INDEX = 0;
function nextSeed() {
  CELL_INDEX += 1;
  return ARGS.seed + CELL_INDEX * 10000;
}

// ---------- 指标 ----------
function pct(x) {
  return Number.isFinite(x) ? Number(x * 100).toFixed(1) : '—';
}

function decisive(cell) {
  return cell.winsA + cell.winsB;
}

function runProbe() {
  resetConfig();
  applyVariant(ARGS.variant);
  // 探针统一用独立随机流做座位对称测量（不影响 sim/run.js 默认口径）
  config.sim.splitRng = true;
  const seed = ARGS.seed;
  const games = ARGS.games;

  // 1) 风格矩阵（每格单一座位；转置格由另一座位覆盖）
  const cells = {};
  for (const gap of GAPS) {
    for (const a of STYLE_NAMES) {
      for (const b of STYLE_NAMES) {
        cells[`${gap}|${a}|${b}`] = runCell(gap, a, b, games, nextSeed(), { breakdown: true });
      }
    }
  }

  // 2) 固定打法（官方 8 条）
  const scripts = {};
  for (const gap of GAPS) {
    for (const name of SCRIPT_NAMES) {
      const script = createScript(name);
      const per = { script: name, gap, decisive: 0, wins: 0, double: 0, timeout: 0, draw: 0 };
      for (const style of STYLE_NAMES) {
        const bot = createBot(style, null, config);
        for (const seat of ['A', 'B']) {
          const cell = runCell(gap, seat === 'A' ? bot.name : name, seat === 'A' ? name : bot.name, ARGS.scriptGames, nextSeed(), {
            policyA: seat === 'A' ? bot : script,
            policyB: seat === 'A' ? script : bot
          });
          per.decisive += decisive(cell);
          per.wins += seat === 'A' ? cell.winsB : cell.winsA;
          per.double += cell.double;
          per.timeout += cell.timeout;
          per.draw += cell.draw;
        }
      }
      per.winRate = per.decisive ? per.wins / per.decisive : null;
      scripts[`${gap}|${name}`] = per;
    }
  }

  // 3) 研究打法互打（看支配解有没有反制）
  const duels = {};
  for (const gap of [Math.min(...GAPS), Math.max(...GAPS)]) {
    for (const a of RESEARCH_SCRIPTS) {
      for (const b of RESEARCH_SCRIPTS) {
        const cell = runCell(gap, a, b, ARGS.duelGames, nextSeed(), {
          policyA: researchPolicy(a),
          policyB: researchPolicy(b)
        });
        duels[`${gap}|${a}|${b}`] = {
          games: cell.games,
          aWin: decisive(cell) ? cell.winsA / decisive(cell) : null,
          double: cell.double / cell.games,
          draw: cell.draw / cell.games
        };
      }
    }
  }

  // 4) V1 / V2 / V9 / V10
  const perGap = {};
  for (const gap of GAPS) {
    const styleRate = {};
    for (const a of STYLE_NAMES) {
      styleRate[a] = {};
      for (const b of STYLE_NAMES) {
        if (a === b) {
          styleRate[a][b] = 0.5;
        } else {
          const ab = cells[`${gap}|${a}|${b}`];
          const ba = cells[`${gap}|${b}|${a}`];
          const dec = decisive(ab) + decisive(ba);
          styleRate[a][b] = dec ? (ab.winsA + ba.winsB) / dec : null;
        }
      }
    }
    const spreads = {};
    for (const b of STYLE_NAMES) {
      const rates = STYLE_NAMES.map((a) => styleRate[a][b]).filter((x) => x !== null);
      spreads[b] = rates.length ? Math.max(...rates) - Math.min(...rates) : null;
    }
    let mixA = 0;
    let mixB = 0;
    for (const a of STYLE_NAMES) {
      const c = cells[`${gap}|${a}|${a}`];
      mixA += c.winsA;
      mixB += c.winsB;
    }
    const seat = { pooled: mixA + mixB ? Math.abs(mixA - mixB) / (mixA + mixB) : null };
    let double = 0;
    let timeout = 0;
    let gamesGap = 0;
    let beats = 0;
    let gambleAttempts = 0;
    let gambleContacts = 0;
    let firstAdvGames = 0;
    let firstAdvWins = 0;
    let earlyGames = 0;
    let earlyWins = 0;
    let leadGames = 0;
    let leadWins = 0;
    let firstAdvAll = 0;
    let firstAdvAllWins = 0;
    for (const a of STYLE_NAMES) {
      for (const b of STYLE_NAMES) {
        const c = cells[`${gap}|${a}|${b}`];
        double += c.double;
        timeout += c.timeout;
        gamesGap += c.games;
        beats += c.beats;
        gambleAttempts += c.gamble.attempts;
        gambleContacts += c.gamble.contacts;
        if (a === b) {
          for (const side of ['A', 'B']) {
            firstAdvAll += c.firstAdv[side];
            if (side === 'A') firstAdvAllWins += c.winsA;
            else firstAdvAllWins += c.winsB;
          }
          firstAdvGames += c.firstAdvDec;
          firstAdvWins += c.firstAdvDecWins;
          earlyGames += c.earlyAdvDec;
          earlyWins += c.earlyAdvDecWins;
          leadGames += c.lead8.lead;
          leadWins += c.lead8.win;
        }
      }
    }
    perGap[gap] = {
      styleRate,
      spreads,
      seat,
      double: double / gamesGap,
      timeout: timeout / gamesGap,
      avgBeats: beats / gamesGap,
      gamble: gambleAttempts ? gambleContacts / gambleAttempts : null,
      gambleAttemptsPerGame: gambleAttempts / gamesGap,
      // V9：镜像同策略决胜局里，先上前一方的胜率
      firstAdvRate: firstAdvGames ? firstAdvWins / firstAdvGames : null,
      earlyAdvRate: earlyGames ? earlyWins / earlyGames : null,
      leadRate: leadGames ? leadWins / leadGames : null,
      seatBias: seat.pooled
    };
  }

  let allA = 0;
  let allB = 0;
  for (const gap of GAPS) {
    for (const a of STYLE_NAMES) {
      const c = cells[`${gap}|${a}|${a}`];
      allA += c.winsA;
      allB += c.winsB;
    }
  }
  const v1 = allA + allB ? Math.abs(allA - allB) / (allA + allB) : null;
  return { variant: ARGS.variant, seed, games, gaps: GAPS, cells, scripts, duels, perGap, v1 };
}

// ---------- 汇总输出 ----------
function main() {
  const result = runProbe();
  const lines = [];
  const f = (x) => (x === null || x === undefined ? '—' : Number(x).toFixed(1));
  const pp = (x) => (x === null || x === undefined ? '—' : `${(x * 100).toFixed(1)}`);

  lines.push(`# 研究探针 · 变体 ${result.variant}`);
  lines.push('');
  lines.push(`种子 ${result.seed}；每格 ${result.games} 局；起始格差 ${result.gaps.join('/')}。`);
  lines.push('');
  lines.push('## V1–V10');
  lines.push('');
  lines.push(`**V1 座位偏置（全格差合并）**：${pp(result.v1)}pp`);
  lines.push('');
  lines.push('| g | V1 座位偏置 | V2 风格极差 | V4 双输 | V6 超时 | V7 平均拍数 | V8 赌成功率 | V9 先上前胜率 | V10 领先者胜率 |');
  lines.push('|---|---|---|---|---|---|---|---|---|');
  for (const gap of result.gaps) {
    const p = result.perGap[gap];
    const spread = Math.max(...Object.values(p.spreads).filter((x) => x !== null));
    lines.push(
      `| ${gap} | ${pp(p.seatBias)}pp | ${pp(spread)}pp | ${pp(p.double)}% | ${pp(p.timeout)}% | ${f(p.avgBeats)} | ${pp(p.gamble)}% | ${pp(p.firstAdvRate)}%（前2拍 ${pp(p.earlyAdvRate)}%） | ${pp(p.leadRate)}% |`
    );
  }
  lines.push('');
  lines.push('## 风格决胜胜率（行=玩家，列=AI）');
  lines.push('');
  for (const gap of result.gaps) {
    const p = result.perGap[gap];
    lines.push(`g=${gap}`);
    lines.push('');
    lines.push(`| 行 \\ 列 | ${STYLE_NAMES.map((x) => STYLE_LABELS[x]).join(' | ')} |`);
    lines.push(`|---|${STYLE_NAMES.map(() => '---').join('|')}|`);
    for (const a of STYLE_NAMES) {
      lines.push(`| ${STYLE_LABELS[a]} | ${STYLE_NAMES.map((b) => pp(p.styleRate[a][b])).join(' | ')} |`);
    }
    lines.push('');
  }
  lines.push('## 官方固定打法自身决胜胜率（>60% 判支配）');
  lines.push('');
  lines.push('| g | ' + SCRIPT_NAMES.map((s) => SCRIPT_LABELS[s]).join(' | ') + ' |');
  lines.push('|---|' + SCRIPT_NAMES.map(() => '---').join('|') + '|');
  for (const gap of result.gaps) {
    const row = SCRIPT_NAMES.map((s) => {
      const x = result.scripts[`${gap}|${s}`];
      return `${x.winRate === null ? '—' : `${(x.winRate * 100).toFixed(1)}%`}`;
    });
    lines.push(`| ${gap} | ${row.join(' | ')} |`);
  }
  lines.push('');
  lines.push('## 研究打法互打（行胜率；g=最小/最大）');
  lines.push('');
  for (const gap of [Math.min(...result.gaps), Math.max(...result.gaps)]) {
    lines.push(`g=${gap}`);
    lines.push('');
    lines.push(`| 行 \\ 列 | ${RESEARCH_SCRIPTS.join(' | ')} |`);
    lines.push(`|---|${RESEARCH_SCRIPTS.map(() => '---').join('|')}|`);
    for (const a of RESEARCH_SCRIPTS) {
      const row = RESEARCH_SCRIPTS.map((b) => {
        const d = result.duels[`${gap}|${a}|${b}`];
        return d.aWin === null ? '—' : (d.aWin * 100).toFixed(1);
      });
      lines.push(`| ${a} | ${row.join(' | ')} |`);
    }
    lines.push('');
  }

  const text = lines.join('\n');
  console.log(text);

  if (ARGS.out) {
    const outDir = path.isAbsolute(ARGS.out) ? ARGS.out : path.resolve(__dirname, ARGS.out);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, `probe-${result.variant}.json`), JSON.stringify(result, null, 2));
    fs.writeFileSync(path.join(outDir, `probe-${result.variant}.md`), text + '\n');
    console.log(`\nwrote ${path.join(outDir, `probe-${result.variant}.json`)}`);
  }
}

if (require.main === module) main();

module.exports = { VARIANTS, applyVariant, runProbe, resetConfig };
