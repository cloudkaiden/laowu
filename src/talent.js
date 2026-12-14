/* 天赋：四部位 × 3 项（设计单 §4.1）。
 * 占位幅度：强度 +2%/级、容错 -2%/级、单项上限 5 级；专精项占位不生效。
 * 只作为战斗乘区，不改恐惧上限、格差、可用带、连招窗口。
 */
'use strict';

const STEP = 0.02;
const MAX_NODE_LEVEL = 5;

const NODES = [
  { id: 'face_press', part: 'face', kind: 'strength', action: 'face', label: '压脸' },
  { id: 'face_skin', part: 'face', kind: 'tolerance', label: '脸皮' },
  { id: 'face_line', part: 'face', kind: 'special', label: '压线容错' },
  { id: 'back_arch', part: 'back', kind: 'strength', action: 'spine', label: '拱背' },
  { id: 'back_muscle', part: 'back', kind: 'tolerance', label: '背肌' },
  { id: 'back_guard', part: 'back', kind: 'special', label: '护背' },
  { id: 'eye_gaze', part: 'eye', kind: 'strength', action: 'gaze', label: '凝视' },
  { id: 'eye_shield', part: 'eye', kind: 'tolerance', label: '护眼' },
  { id: 'eye_view', part: 'eye', kind: 'special', label: '视野' },
  { id: 'throat_roar', part: 'throat', kind: 'strength', action: 'roar', label: '吼叫' },
  { id: 'throat_guard', part: 'throat', kind: 'tolerance', label: '护喉' },
  { id: 'throat_break', part: 'throat', kind: 'special', label: '破嗓' }
];

const GROUPS = [
  { part: 'face', label: '脸', openAfter: '1-1' },
  { part: 'throat', label: '喉', openAfter: '1-1' },
  { part: 'back', label: '背', openAfter: '1-3' },
  { part: 'eye', label: '眼', openAfter: '1-4' }
];

function nodeById(id) {
  for (let i = 0; i < NODES.length; i++) {
    if (NODES[i].id === id) return NODES[i];
  }
  return null;
}

function groupUnlocked(save, part) {
  const g = GROUPS.filter(function (x) { return x.part === part; })[0];
  if (!g) return false;
  return save.progress.cleared.indexOf(g.openAfter) >= 0;
}

function levelOf(save, id) {
  return (save.talent.nodes && save.talent.nodes[id]) || 0;
}

function canUp(save, id) {
  const node = nodeById(id);
  if (!node) return { ok: false, reason: '无此节点' };
  if (save.talent.points <= 0) return { ok: false, reason: '天赋点不足' };
  if (levelOf(save, id) >= MAX_NODE_LEVEL) return { ok: false, reason: '已满级' };
  if (!groupUnlocked(save, node.part)) return { ok: false, reason: '该组尚未解锁' };
  return { ok: true, reason: '' };
}

function up(save, id) {
  const c = canUp(save, id);
  if (!c.ok) return c;
  save.talent.points -= 1;
  save.talent.nodes[id] = levelOf(save, id) + 1;
  return { ok: true, reason: '' };
}

function spentPoints(save) {
  let spent = 0;
  for (const id in save.talent.nodes) spent += save.talent.nodes[id] || 0;
  return spent;
}

function reset(save) {
  const refund = spentPoints(save);
  for (const id in save.talent.nodes) save.talent.nodes[id] = 0;
  save.talent.points += refund;
  return refund;
}

function attackMultByNodes(levels) {
  // 强度是增伤：等级越高，打出的恐惧越高。5 级时为 1.10。
  return 1 + STEP * (levels || 0);
}

function defendMultByNodes(levels) {
  // 容错是减伤：等级越高，受到的恐惧越低。5 级时为 0.90。
  return Math.max(0, 1 - STEP * (levels || 0));
}

// 只对玩家侧生效；B 侧（AI）无成长加成。
function createForPlayer(save) {
  const nodes = save.talent.nodes;
  const attackNode = {};
  const defendNode = {};
  for (let i = 0; i < NODES.length; i++) {
    const n = NODES[i];
    if (n.kind === 'strength' && n.action) attackNode[n.action] = n.id;
    if (n.kind === 'tolerance') defendNode[n.part] = n.id;
  }
  return {
    attackMult: function (side, action) {
      if (side !== 'A') return 1;
      const id = attackNode[action];
      return id ? attackMultByNodes(nodes[id]) : 1;
    },
    defendMult: function (side, part) {
      if (side !== 'A') return 1;
      const id = defendNode[part];
      return id ? defendMultByNodes(nodes[id]) : 1;
    },
    summary: function () {
      return { step: STEP, maxLevel: MAX_NODE_LEVEL, spent: spentPoints(save), points: save.talent.points };
    }
  };
}

module.exports = {
  STEP: STEP,
  MAX_NODE_LEVEL: MAX_NODE_LEVEL,
  NODES: NODES,
  GROUPS: GROUPS,
  nodeById: nodeById,
  groupUnlocked: groupUnlocked,
  levelOf: levelOf,
  canUp: canUp,
  up: up,
  reset: reset,
  spentPoints: spentPoints,
  createForPlayer: createForPlayer
};
