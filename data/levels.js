/* 20 关数据（2026-12-14 设计单 §1.2）
 * 只铺结构与修饰；AI 档、人格、起始格差、后退余量、人类事件次数均来自设计单。
 * 1-1～1-5 为五步教学：动作/守势部位按关卡逐级开放。
 */
'use strict';

const ALL_ACTIONS = ['face', 'roar', 'gaze', 'spine', 'advance', 'retreat'];
const ALL_GUARDS = ['face', 'back', 'eye', 'throat'];
const L1_ACTIONS = ['face', 'roar', 'advance', 'retreat'];
const L1_GUARDS = ['face', 'throat'];

function lv(id, chapter, index, title, teach, opts) {
  return Object.assign({
    id: id,
    chapter: chapter,
    index: index,
    title: title,
    teach: teach,
    ai: 'A1',
    persona: 'bluff',
    startGap: 4,
    retreat: 2,
    humans: 0,
    noRematch: false,
    challenge: false,
    aiMercy: 0,
    actions: ALL_ACTIONS.slice(),
    guardParts: ALL_GUARDS.slice(),
    gum: true
  }, opts || {});
}

const LEVELS = [
  lv('1-1', 1, 1, '先学会怕', '恐惧满 100 就逃；接近只能靠「上前」；贴脸不接触。', {
    teach: '恐惧满 100 就逃。接近只能靠「上前」，贴脸只压到接触区边缘。',
    ai: 'A1', persona: 'bluff',
    actions: L1_ACTIONS.slice(), guardParts: L1_GUARDS.slice(), gum: false
  }),
  lv('1-2', 1, 2, '留一颗糖', '口香糖一局只有 1–2 次，早用会浪费。', {
    teach: '口香糖回 18.5 恐惧并在本拍挡一次命中，CD 10 拍；等着用。',
    ai: 'A1', persona: 'bluff',
    actions: L1_ACTIONS.slice(), guardParts: L1_GUARDS.slice(), gum: true
  }),
  lv('1-3', 1, 3, '上前是押注', '「上前」是主动接近，也是把自己押上桌；对手会更频繁贴近。', {
    teach: '「上前」是唯一接近动作，会同时让对方涨恐惧；别把它当必经。',
    ai: 'A1', persona: 'aggressive',
    actions: L1_ACTIONS.slice(), guardParts: L1_GUARDS.slice(), gum: true
  }),
  lv('1-4', 1, 4, '护背露背', '棘背护背但露背；上一拍露的破绽，这一拍会被相克。', {
    teach: '棘背侧身护背、露背；上一拍的动作会留下破绽，下一拍被相克。',
    ai: 'A2', persona: 'aggressive',
    actions: L1_ACTIONS.concat(['spine']), guardParts: L1_GUARDS.concat(['back']), gum: true
  }),
  lv('1-5', 1, 5, '章末复习', '全动作开放：四环、连招与人类事件都会出现。', {
    teach: '全动作开放。先读破绽，再决定这一拍压哪、守哪。',
    ai: 'A2', persona: 'aggressive', humans: 1
  }),

  lv('2-1', 2, 1, '读上一拍', '读对方上一拍露出的破绽，用相克动作接上。', {
    teach: '对方上一拍的动作会留下破绽；相克只读上一拍，不读本拍。',
    ai: 'A2', persona: 'bluff'
  }),
  lv('2-2', 2, 2, '守势取舍', '4 个部位只守 2 个，护错地方等于没护。', {
    teach: '守势只有 2 点。守脸和喉更稳，还是补背和眼，要看对方上一拍。',
    ai: 'A2', persona: 'aggressive'
  }),
  lv('2-3', 2, 3, '压线威胁', '压线是高成本接近；后撤余量决定你还能退几次。', {
    teach: '从近带继续「上前」就是压线：自己付高恐惧，对方付小恐惧。',
    ai: 'A3', persona: 'aggressive'
  }),
  lv('2-4', 2, 4, '背水', '后退余量只有 1 格，后撤不再能无限化解。', {
    teach: '你的后退余量只有 1 格；退完就只能站定、攻击或压线。',
    ai: 'A3', persona: 'conservative', retreat: 1
  }),
  lv('2-5', 2, 5, '读招对读招', '中带开局，双方都更快进入接触威胁。', {
    teach: '中带开局。谁先读懂上一拍，谁就少付一次接近成本。',
    ai: 'A3', persona: 'conservative', startGap: 3
  }),

  lv('3-1', 3, 1, '读外泄', '恐惧是暗牌，只能读对方的稳/紧/抖/炸。', {
    teach: '对方的恐惧永远不显示数字，只能看外泄档位与档内强度。',
    ai: 'A3', persona: 'conservative'
  }),
  lv('3-2', 3, 2, '人类插手', '人类事件双方一起涨恐惧，再把距离压到贴线。', {
    teach: '人类事件不偏袒：双方一起涨 15–20 恐惧，距离压到贴线。',
    ai: 'A4', persona: 'aggressive', humans: 2
  }),
  lv('3-3', 3, 3, '连招链', '贴脸→吼→老吴：连招是跨拍状态，段段可被打断。', {
    teach: '贴脸起手挂「脸压」，2 拍内接吴，再过 2 拍接老吴；每段只花一拍。',
    ai: 'A4', persona: 'aggressive', combo: true
  }),
  lv('3-4', 3, 4, '同归于尽', '近带开局，一步就是贴线；接触与眼神交汇都是双输。', {
    teach: '接触与眼神交汇都判双方双输，本局作废；这两条是贴线边界的少见路线，别为了省一拍去撞。',
    ai: 'A4', persona: 'conservative', startGap: 2
  }),
  lv('3-5', 3, 5, '不能靠重赛', '本关双输直接判负，没有重赛。', {
    teach: '本关双输直接判负。把「不退」当成最后一手，而不是默认选项。',
    ai: 'A4', persona: 'conservative', noRematch: true
  }),

  lv('4-1', 4, 1, '全动作与守势', '读守势：对方守住的部位，这一拍就别硬打。', {
    teach: '对方上一拍的守势会公开；避开被守部位，改打空门。',
    ai: 'A4', persona: 'conservative'
  }),
  lv('4-2', 4, 2, '背水局', '双方后退余量 0，只能向前解决。', {
    teach: '双方都没有后退余量；后撤无效，压线与接触成为唯一出路。',
    ai: 'A4', persona: 'conservative', retreat: 0
  }),
  lv('4-3', 4, 3, '贴线挑战', '贴线开局，一步就是接触；高风险短局。', {
    teach: '贴线开局（g=1）只是相切；任意一方上前到 g=0 就会接触。高风险，不计入首通率。',
    ai: 'A5', persona: 'aggressive', startGap: 1, challenge: true
  }),
  lv('4-4', 4, 4, '双威胁', '人类事件两次，标记与连招同时压过来。', {
    teach: '人类事件固定 2 次；先处理标记，再想连招，别在夹击拍送接触。',
    ai: 'A5', persona: 'conservative', humans: 2
  }),
  lv('4-5', 4, 5, '终局', '双输不重赛；读招、守势、连招全部用上。', {
    teach: '终局：双输直接判负，对手会铺连招，也会在必败时自爆。',
    ai: 'A5', persona: 'conservative', humans: 1, noRematch: true
  })
];

// V11 标定：逐关 AI 犹豫率（只影响 AI 选招，不改规则与 BESTSHA18 数值）。
const AI_MERCY = {
  '1-1': 0.10,
  '1-2': 0,
  '1-3': 0,
  '1-4': 0.16,
  '1-5': 0.30,
  '2-1': 0.16,
  '2-2': 0.15,
  '2-3': 0.08,
  '2-4': 0.14,
  '2-5': 0.05,
  '3-1': 0.05,
  '3-2': 0.10,
  '3-3': 0.03,
  '3-4': 0,
  '3-5': 0,
  '4-1': 0,
  '4-2': 0.15,
  '4-3': 0.15,
  '4-4': 0,
  '4-5': 0
};
LEVELS.forEach(function (level) {
  level.aiMercy = AI_MERCY[level.id] || 0;
});

const CHAPTERS = [
  { id: 1, name: '第一章 · 巷口', subtitle: '五步教学' },
  { id: 2, name: '第二章 · 纸箱', subtitle: '读招与守势' },
  { id: 3, name: '第三章 · 楼道', subtitle: '暗牌与外泄' },
  { id: 4, name: '第四章 · 天台', subtitle: '终局' }
];

function byId(id) {
  for (let i = 0; i < LEVELS.length; i++) {
    if (LEVELS[i].id === id) return LEVELS[i];
  }
  return null;
}

function chapterLevels(chapter) {
  return LEVELS.filter(function (l) { return l.chapter === chapter; });
}

module.exports = {
  ALL_ACTIONS: ALL_ACTIONS,
  ALL_GUARDS: ALL_GUARDS,
  LEVELS: LEVELS,
  CHAPTERS: CHAPTERS,
  byId: byId,
  chapterLevels: chapterLevels
};
