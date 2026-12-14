/* 文案、标签与短句。数值不在这里。 */
'use strict';

const ACTIONS = {
  face: { label: '贴脸', short: '贴', tag: '近身', desc: '压到接触区边缘，指定一个部位；不产生接触。' },
  roar: { label: '吴', short: '吴', tag: '远程', desc: '远带/中带可用，近带减半；打喉，命中后对方下一拍不能贴脸。' },
  gaze: { label: '眼神', short: '眼', tag: '标记', desc: '标记喉 2 拍；指眼会压制吴，但双方都指眼＝眼神交汇双输。' },
  spine: { label: '棘背', short: '背', tag: '护背', desc: '侧身护背、露背；打脸，并抖掉对方的眼神标记。' },
  advance: { label: '上前', short: '进', tag: '接近', desc: '唯一接近动作：双方都会涨恐惧；从近带继续上前＝压线。' },
  retreat: { label: '后撤', short: '退', tag: '拉开', desc: '拉开一格，消耗后退余量；连续后撤恐惧加价。' },
  stand: { label: '站定', short: '站', tag: '不动', desc: '不移动；超时默认站定并沿用上一拍守势。' }
};

const PARTS = {
  face: { label: '脸', shape: '圆', short: '脸' },
  back: { label: '背', shape: '方', short: '背' },
  eye: { label: '眼', shape: '菱', short: '眼' },
  throat: { label: '喉', shape: '三角', short: '喉' }
};

const TIERS = {
  steady: '稳',
  tense: '紧',
  shaky: '抖',
  panic: '炸',
  fled: '逃'
};

const BANDS = {
  far: '远带',
  mid: '中带',
  near: '近带',
  line: '贴线',
  contact: '接触'
};

const PERSONAS = {
  bluff: '诈唬',
  aggressive: '激进',
  conservative: '保守'
};

const OUTCOME = {
  single: '单方逃跑',
  double_contact: '双输 · 肢体接触',
  double_eye: '双输 · 眼神交汇',
  double_fear: '双输 · 同拍满恐惧',
  timeout_win: '拍数到 · 恐惧高者判负',
  timeout_draw: '拍数到 · 平局'
};

const HELP = [
  ['同时性', '每拍双方同时秘密选招，锁定后同时揭示、同时结算；没有轮流先手。热座只有输入顺序，揭示与结算仍同时。'],
  ['每拍', '1 个主动作 + 2 点守势；口香糖是独立按钮，不占动作、不占守势。'],
  ['恐惧', '0–100，满 100 转身逃跑即判负。自己的数值精确可见，对手只看稳/紧/抖/炸与档内强度。'],
  ['四攻', '贴脸压近身；吴远程打喉；眼神标记喉；棘背侧身打脸。四攻只制造恐惧，不产生接触。'],
  ['相克', '单向四环：脸压背 → 背压眼 → 眼压吼 → 吼压脸。相克只读对方上一拍动作。'],
  ['接触', '只有「上前」会把格差推到 0；双方从贴线同拍上前＝路径相交，接触成立即双输。这是贴线边界的少见路线，不是常规打法。'],
  ['眼神交汇', '双方本拍都选眼神且都指眼＝双输；单方指眼只压制吴。需要双方同拍撞上，实战少见。'],
  ['连招', '贴脸→吴→老吴：段 2 ×1.2、段 3 ×1.5，喉标记再 ×1.25，总倍率上限 ×2.0。'],
  ['双输处理', '普通关本局作废、重赛 1 次，第二次双输判负；3-5 与 4-5 双输直接判负。'],
  ['星级', '胜利才计星：对方恐惧减自己 ≥15 且 ≤13 拍＝3★；差 ≥8＝2★；差 <8＝1★。1-1 序章放宽到差 ≥12。失败、双输、平局不计星。'],
  ['总星奖励', '四章合计 ≥48/60 星时，章末一次性获得 3 天赋点；章末另发 2 点。'],
  ['超时', '18 拍或 90 秒为上限；恐惧高者判负，同值平局可重试。']
];

module.exports = {
  ACTIONS: ACTIONS,
  PARTS: PARTS,
  TIERS: TIERS,
  BANDS: BANDS,
  PERSONAS: PERSONAS,
  OUTCOME: OUTCOME,
  HELP: HELP
};
