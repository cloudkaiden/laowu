/* 确定性教学示范：3-4 接触双输、4-3 贴线双输。
 * 只读固定脚本，不接入对局引擎（不用 RNG、不写存档、不计分、不入统计）；
 * 由关卡简报与图鉴/帮助页进入，可逐步查看与重放。
 */
'use strict';

const DEMOS = {
  '3-4': {
    id: '3-4',
    levelTitle: '3-4 同归于尽',
    title: '接触双输 · 3-4',
    startGap: 2,
    intro: '近带开局（g=2）。接触只看身体接触区：g=1 是相切，g=0 才是重叠。',
    steps: [
      { gap: 2, a: '贴脸→脸', b: '棘背→背', note: '双方都在近带施压，格差仍是 g=2，没有接触。' },
      { gap: 1, a: '上前', b: '站定', note: '白爪上前一格，g=2→1；贴线只是相切，还不算接触。' },
      { gap: 0, a: '上前', b: '上前', note: '双方同拍上前，g=1→0，两只猫的接触区重叠。' }
    ],
    result: {
      tone: 'double',
      title: '双方双输',
      reason: '接触成立，按规则判双方双输。普通关本局作废、可重赛 1 次；3-5 / 4-5 双输直接判负。'
    }
  },
  '4-3': {
    id: '4-3',
    levelTitle: '4-3 贴线挑战',
    title: '贴线双输 · 4-3',
    startGap: 1,
    intro: '贴线开局（g=1），相切但未重叠。此时任意一方上前，格差就会变成 0。',
    steps: [
      { gap: 1, a: '贴脸→脸', b: '贴脸→脸', note: '贴线仍可贴脸施压；相切不算接触。' },
      { gap: 0, a: '上前', b: '站定', note: '白爪单独上前一格，g=1→0，接触区重叠，同样判双方双输。' }
    ],
    result: {
      tone: 'double',
      title: '双方双输',
      reason: '贴线不是安全线：只要有人上前到 g=0，接触就成立。挑战关高风险，本局不计入首通率。'
    }
  }
};

const IDS = ['3-4', '4-3'];

function getDemo(id) {
  return DEMOS[id] || null;
}

function hasDemo(id) {
  return !!DEMOS[id];
}

function ids() {
  return IDS.slice();
}

module.exports = {
  IDS: IDS,
  getDemo: getDemo,
  hasDemo: hasDemo,
  ids: ids
};
