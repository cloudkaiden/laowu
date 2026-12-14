/* AI A1–A5 分档（2026-12-14 设计单 §2）
 * 读招能力、失误率、保命与眼神开关；人格只决定动作权重（见 data/balance.js bots）。
 * 失误率为设计单占位值，未经 V11 标定。
 */
'use strict';

module.exports = {
  tiers: {
    A1: {
      id: 'A1',
      index: 1,
      name: 'A1 · 只看站位',
      readLast: false,
      readBreak: false,
      readGuard: false,
      readMarks: false,
      allowCombo: false,
      allowGum: false,
      allowEye: false,
      allowRetreat: false,
      allowPressure: false,
      errorRate: 0.20
    },
    A2: {
      id: 'A2',
      index: 2,
      name: 'A2 · 会卡 CD 嚼',
      readLast: false,
      readBreak: false,
      readGuard: false,
      readMarks: false,
      allowCombo: false,
      allowGum: true,
      gumFear: 70,
      allowEye: false,
      allowRetreat: false,
      allowPressure: false,
      errorRate: 0.14
    },
    A3: {
      id: 'A3',
      index: 3,
      name: 'A3 · 读上一拍破绽',
      readLast: true,
      readBreak: true,
      readGuard: false,
      readMarks: false,
      allowCombo: false,
      allowGum: true,
      gumFear: 70,
      allowEye: false,
      allowRetreat: true,
      allowPressure: true,
      errorRate: 0.10
    },
    A4: {
      id: 'A4',
      index: 4,
      name: 'A4 · 读守势与标记',
      readLast: true,
      readBreak: true,
      readGuard: true,
      readMarks: true,
      allowCombo: false,
      allowGum: true,
      gumFear: 70,
      allowEye: true,
      eyeTargetChance: 0.05,
      allowRetreat: true,
      allowPressure: true,
      errorRate: 0.06
    },
    A5: {
      id: 'A5',
      index: 5,
      name: 'A5 · 连招与压线',
      readLast: true,
      readBreak: true,
      readGuard: true,
      readMarks: true,
      allowCombo: true,
      allowGum: true,
      gumFear: 70,
      allowEye: true,
      eyeTargetChance: 0.05,
      allowRetreat: true,
      allowPressure: true,
      selfDestructRule: true,
      errorRate: 0.03
    }
  },
  personas: {
    bluff: { id: 'bluff', label: '诈唬', style: 'bluff' },
    aggressive: { id: 'aggressive', label: '激进', style: 'aggressive' },
    conservative: { id: 'conservative', label: '保守', style: 'conservative' }
  }
};
