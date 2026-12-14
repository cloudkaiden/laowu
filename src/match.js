/* 单局流程：一拍推进、结算顺序、双输/超时。
 * 结算逐条对齐 sim/lib/engine.js；规则判定全部走 src/rules.js。
 * 交互层只调用 submit / nextBeat，不在 UI 里写规则。
 */
'use strict';

const rules = require('./rules.js');
const balance = require('../data/balance.js');
const strings = require('../data/strings.js');

function createRng(seed) {
  let s = seed >>> 0;
  return function rng() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makePlayer(name, style, pos, cfg) {
  return {
    name: name,
    style: style,
    pos: pos,
    fear: cfg.fear.start,
    retreat: cfg.board.retreatAllowance,
    retreatStreak: 0,
    posture: 'forward',
    lastAction: null,
    breakPart: null,
    marks: {},
    comboStage: 0,
    comboSetBeat: -1,
    comboExpires: -1,
    roarDebuffUntil: -1,
    noFaceUntil: -1,
    gumReadyBeat: 0,
    guard: [],
    lastAdvanceOppThreat: 0,
    advanceOppThreatTotal: 0,
    rollbackRefunded: 0,
    displayTier: 'steady',
    gumUsed: 0,
    lastDelta: 0
  };
}

function activeMarks(player, beat) {
  return Object.keys(player.marks).filter(function (part) {
    return beat < player.marks[part];
  });
}

function effectiveComboStage(player, beat) {
  if (player.comboStage > 0 && beat > player.comboSetBeat && beat < player.comboExpires) {
    return player.comboStage;
  }
  return 0;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function makeMatch(opts) {
  const cfg = balance;
  const level = opts.level || {
    id: 'hotseat', title: '同桌对战', actions: ['face', 'roar', 'gaze', 'spine', 'advance', 'retreat'],
    guardParts: ['face', 'back', 'eye', 'throat'], gum: true, startGap: 4, retreat: 2, humans: 0
  };
  const seed = (opts.seed === undefined ? Date.now() : opts.seed) >>> 0;
  const gap = level.startGap === undefined ? 4 : level.startGap;
  const pA = makePlayer(opts.playerName || '白爪', 'player', 0, cfg);
  const pB = makePlayer(opts.oppName || '黑尾', 'ai', gap, cfg);
  pA.retreat = level.retreat === undefined ? cfg.board.retreatAllowance : level.retreat;
  pB.retreat = pA.retreat;

  const m = {
    mode: opts.mode || 'pve',
    level: level,
    cfg: cfg,
    seed: seed,
    rngAi: createRng((seed ^ 0x9e3779b9) >>> 0),
    rngEvent: createRng((seed ^ 0x51ed270b) >>> 0),
    beat: 0,
    phase: 'select',
    players: { A: pA, B: pB },
    pending: { A: null, B: null },
    humanBeats: [],
    clampBeat: false,
    humanWarnUntil: 0,
    humanLastAmount: 0,
    humanTriggered: false,
    humanCount: 0,
    stalemateCount: 0,
    outcome: null,
    reveal: null,
    lines: [],
    history: [],
    receivedHits: { A: [], B: [] },
    beatStartedAt: 0,
    beatLimitMs: 3000,
    startedAt: Date.now(),
    deadlineAt: 0,
    ai: opts.ai || null,
    talent: opts.talent || null,
    talentLog: []
  };
  m.startedAt = Date.now();
  m.deadlineAt = m.startedAt + cfg.rules.hardTimeoutSeconds * 1000;

  scheduleHumans(m);
  return m;
}

function scheduleHumans(m) {
  const count = m.level.humans || 0;
  const beats = [];
  let guard = 0;
  for (let i = 0; i < count && guard < 40; i++) {
    guard++;
    const b = 4 + Math.floor(m.rngEvent() * 10);
    let clash = false;
    for (let j = 0; j < beats.length; j++) {
      if (Math.abs(beats[j] - b) < 3) clash = true;
    }
    if (clash) { i -= 1; continue; }
    beats.push(b);
  }
  beats.sort(function (a, b) { return a - b; });
  m.humanBeats = beats;
}

function bandOf(m) {
  return rules.bandOf(rules.gapOf(m.players.A.pos, m.players.B.pos));
}

function legalActionsFor(m, side) {
  const me = m.players[side];
  const band = bandOf(m);
  const allowed = m.level.actions || ['face', 'roar', 'gaze', 'spine', 'advance', 'retreat'];
  const order = ['face', 'roar', 'gaze', 'spine', 'advance', 'retreat', 'stand'];
  let list = rules.actionsForBand(band).filter(function (action) {
    if (allowed.indexOf(action) < 0) return false;
    if (action === 'retreat' && me.retreat <= 0) return false;
    if (action === 'face' && m.beat < me.noFaceUntil) return false;
    if (m.clampBeat && ['face', 'spine', 'retreat'].indexOf(action) < 0) return false;
    return true;
  });
  list = order.filter(function (a) { return list.indexOf(a) >= 0; });
  return list;
}

function observation(m, side) {
  const me = m.players[side];
  const opp = m.players[side === 'A' ? 'B' : 'A'];
  const beat = m.beat;
  const g = rules.gapOf(me.pos, opp.pos);
  return {
    beat: beat,
    maxBeats: m.cfg.rules.maxBeats,
    g: g,
    band: rules.bandOf(g),
    myFear: me.fear,
    oppTier: rules.leakTier(opp.fear),
    oppTierIndex: rules.leakIndex(opp.fear),
    myRetreat: me.retreat,
    oppRetreat: opp.retreat,
    myPosture: me.posture,
    oppPosture: opp.posture,
    myBreak: me.breakPart,
    oppBreak: opp.breakPart,
    oppGuard: (opp.guard || []).slice(),
    myMarks: activeMarks(me, beat),
    oppMarks: activeMarks(opp, beat),
    myLast: me.lastAction,
    oppLast: opp.lastAction,
    myComboStage: effectiveComboStage(me, beat),
    myRoarDebuffed: beat < me.roarDebuffUntil,
    myNoFace: beat < me.noFaceUntil,
    gumReady: beat >= me.gumReadyBeat,
    legalActions: legalActionsFor(m, side),
    guardParts: (m.level.guardParts || m.cfg.guard.parts).slice(),
    clampBeat: m.clampBeat
  };
}

function sanitizeDecision(m, side, decision) {
  const me = m.players[side];
  const legal = legalActionsFor(m, side);
  let action = decision && decision.action;
  if (legal.indexOf(action) < 0) action = 'stand';

  const allowedGuards = m.level.guardParts || m.cfg.guard.parts;
  let guard = Array.isArray(decision && decision.guard)
    ? decision.guard.filter(function (part) { return allowedGuards.indexOf(part) >= 0; })
    : [];
  guard = guard.filter(function (part, i, arr) { return arr.indexOf(part) === i; });
  for (let i = 0; i < allowedGuards.length && guard.length < m.cfg.guard.points; i++) {
    if (guard.indexOf(allowedGuards[i]) < 0) guard.push(allowedGuards[i]);
  }

  let faceTarget = decision && decision.faceTarget;
  if (rules.BODY_PARTS.indexOf(faceTarget) < 0) faceTarget = 'face';
  const gazeTarget = (decision && decision.gazeTarget === 'eye') ? 'eye' : 'throat';

  return {
    action: action,
    guard: guard.slice(0, m.cfg.guard.points),
    gum: !!(decision && decision.gum) && !!m.level.gum && m.beat >= me.gumReadyBeat,
    faceTarget: faceTarget,
    gazeTarget: gazeTarget
  };
}

function startBeat(m) {
  m.phase = 'select';
  m.pending = { A: null, B: null };
  m.reveal = null;
  m.clampBeat = false;
  m.beatStartedAt = Date.now();

  // 人类事件：只在未炸毛时触发；贴线/接触不触发
  const gi = m.humanBeats.indexOf(m.beat);
  if (gi >= 0) {
    const g = rules.gapOf(m.players.A.pos, m.players.B.pos);
    if (m.players.A.fear < 70 && m.players.B.fear < 70 && g >= 2) {
      m.humanBeats.splice(gi, 1);
      m.phase = 'humanWarn';
      m.humanWarnUntil = Date.now() + m.cfg.humanWarnMs;
      m.humanTriggered = true;
      return;
    }
    m.humanBeats.splice(gi, 1);
  }

  const panic = m.players.A.fear >= 75 || m.players.B.fear >= 75 ||
    rules.gapOf(m.players.A.pos, m.players.B.pos) === 1;
  m.beatLimitMs = (panic ? m.cfg.beatSecondsPanic : m.cfg.beatSeconds) * 1000;
}

function applyHumanEvent(m) {
  const rng = m.rngEvent;
  const amount = 15 + Math.floor(rng() * 6);
  m.humanLastAmount = amount;
  m.humanCount += 1;
  const A = m.players.A;
  const B = m.players.B;
  A.fear = rules.clampFear(A.fear + amount);
  B.fear = rules.clampFear(B.fear + amount);
  const sign = B.pos >= A.pos ? 1 : -1;
  const g = rules.gapOf(A.pos, B.pos);
  if (g >= 3) {
    A.pos += sign;
    B.pos -= sign;
  } else if (g === 2) {
    A.pos += sign;
  }
  m.clampBeat = true;
  m.phase = 'select';
  m.beatStartedAt = Date.now();
  m.beatLimitMs = m.cfg.beatSeconds * 1000;
  m.players.A.displayTier = rules.stickyLeakTier(m.players.A.fear, m.players.A.displayTier);
  m.players.B.displayTier = rules.stickyLeakTier(m.players.B.fear, m.players.B.displayTier);
  m.lines.push({ t: '人类插手：双方恐惧 +' + amount + '，站位被压到贴线；这一拍只能用近身动作。', c: 'danger' });
  checkBothFled(m);
}

function checkBothFled(m) {
  const A = m.players.A;
  const B = m.players.B;
  const fledA = A.fear >= m.cfg.fear.max;
  const fledB = B.fear >= m.cfg.fear.max;
  if (!fledA && !fledB) return false;
  if (fledA && fledB) {
    setOutcome(m, 'double_fear', 'double', null, '同一拍双方恐惧都满 100，两只猫一起转身逃跑。');
  } else if (fledA) {
    setOutcome(m, 'single', 'flee', 'B', A.name + ' 恐惧满 100，转身逃跑。');
  } else {
    setOutcome(m, 'single', 'flee', 'A', B.name + ' 恐惧满 100，转身逃跑。');
  }
  return true;
}

function setOutcome(m, kind, detail, winner, reason) {
  m.outcome = {
    kind: kind,
    detail: detail,
    winner: winner,
    reason: reason,
    beats: m.beat + 1,
    double: kind.indexOf('double') === 0
  };
  m.phase = 'ended';
}

function addFear(m, player, amount, source) {
  if (!amount) return;
  const before = player.fear;
  player.fear = rules.clampFear(player.fear + amount);
  player.lastDelta = player.fear - before;
  if (player.lastDelta !== 0 && m.players.A === player) {
    // 玩家自己的精确变化可用于 HUD；对手只留档位
    m.talentLog.push({ source: source, delta: player.lastDelta });
  }
}

function reduceFear(m, player, amount) {
  const actual = Math.min(player.fear, Math.max(0, amount));
  player.fear = rules.clampFear(player.fear - actual);
  return actual;
}

function tierLine(m, side, before, after) {
  const b = rules.leakTier(before);
  const a = rules.leakTier(after);
  if (a === b) return null;
  const name = m.players[side].name;
  return { t: name + ' 外泄：' + strings.TIERS[b] + ' → ' + strings.TIERS[a], c: 'warn' };
}

function talentAttackMult(m, side, action) {
  if (!m.talent) return 1;
  return m.talent.attackMult(side, action);
}

function talentDefendMult(m, side, part) {
  if (!m.talent) return 1;
  return m.talent.defendMult(side, part);
}

function submit(m, side, decision) {
  if (m.phase !== 'select' || m.pending[side]) return { ok: false, reason: 'not_select' };
  m.pending[side] = sanitizeDecision(m, side, decision);
  if (m.mode === 'pve' && side === 'A' && m.ai) {
    const obs = observation(m, 'B');
    m.pending.B = sanitizeDecision(m, 'B', m.ai.decide(obs, m.rngAi));
    resolveBeat(m);
  } else if (m.pending.A && m.pending.B) {
    resolveBeat(m);
  }
  return { ok: true, state: snapshot(m, side) };
}

function timeoutBeat(m, side) {
  if (m.phase !== 'select') return;
  const s = side === 'B' ? 'B' : 'A';
  const me = m.players[s];
  const guards = me.guard && me.guard.length ? me.guard.slice() : (m.level.guardParts || []).slice(0, 2);
  submit(m, s, { action: 'stand', guard: guards, gum: false, faceTarget: 'face', gazeTarget: 'throat' });
}

function matchTimeout(m, cause) {
  if (m.outcome) return m.outcome;
  const bySeconds = cause === 'seconds';
  const label = bySeconds ? '90 秒到' : '18 拍到';
  const A = m.players.A;
  const B = m.players.B;
  let winner = null;
  let detail = 'timeout_draw';
  if (A.fear > B.fear) { winner = 'B'; detail = 'timeout_B_win'; }
  else if (B.fear > A.fear) { winner = 'A'; detail = 'timeout_A_win'; }
  const reason = winner
    ? label + '：' + (winner === 'A' ? A.name : B.name) + ' 恐惧更低，撑住了（第 ' + (m.beat + 1) + ' 拍）。'
    : label + '：双方恐惧相同，记平局，可重试（第 ' + (m.beat + 1) + ' 拍）。';
  setOutcome(m, 'timeout', detail, winner, reason);
  m.outcome.timeoutBy = bySeconds ? 'seconds' : 'beats';
  return m.outcome;
}

function resolveBeat(m) {
  const cfg = m.cfg;
  const A = m.players.A;
  const B = m.players.B;
  const decA = m.pending.A;
  const decB = m.pending.B;
  if (!decA || !decB) return;

  const beat = m.beat;
  const gBefore = rules.gapOf(A.pos, B.pos);
  const bandBefore = rules.bandOf(gBefore);
  const fearBefore = { A: A.fear, B: B.fear };
  const tierBefore = { A: rules.leakTier(A.fear), B: rules.leakTier(B.fear) };
  const lines = [];
  m.lines = lines;
  if (m.humanTriggered) {
    lines.push({ t: '人类插手：双方恐惧 +' + m.humanLastAmount + '，站位被压到贴线；这一拍动作受限。', c: 'danger' });
    m.humanTriggered = false;
  }

  const postureA = rules.postureAfter(decA.action, A.posture);
  const postureB = rules.postureAfter(decB.action, B.posture);

  // 0) 眼神交汇
  const eyeBoth =
    decA.action === 'gaze' && decB.action === 'gaze' &&
    decA.gazeTarget === 'eye' && decB.gazeTarget === 'eye' &&
    postureA !== 'back' && postureB !== 'back' &&
    rules.attackLegal('gaze', bandBefore);
  if (eyeBoth) {
    lines.push({ t: '双方都指眼：眼神交汇，立即双输。', c: 'danger' });
    setOutcome(m, 'double_eye', 'eye', null, '双方本拍都指眼，眼神真正交汇；按规则判双方双输。');
    finishReveal(m, {
      beat: beat, gBefore: gBefore, gAfter: gBefore, bandBefore: bandBefore, bandAfter: bandBefore,
      fearBefore: fearBefore, tierBefore: tierBefore, actions: decisionsForReveal(decA, decB)
    });
    return;
  }

  // 1) 口香糖
  let immuneA = false;
  let immuneB = false;
  if (decA.gum) {
    const before = A.fear;
    A.fear = rules.healFear(A.fear, cfg.gum.heal);
    A.gumReadyBeat = beat + cfg.gum.cooldownBeats;
    A.gumUsed += 1;
    immuneA = true;
    lines.push({ t: A.name + ' 嚼口香糖：恐惧 -' + Math.round(before - A.fear) + '，本拍挡一次命中。', c: 'heal' });
  }
  if (decB.gum) {
    const before = B.fear;
    B.fear = rules.healFear(B.fear, cfg.gum.heal);
    B.gumReadyBeat = beat + cfg.gum.cooldownBeats;
    B.gumUsed += 1;
    immuneB = true;
    lines.push({ t: B.name + ' 嚼口香糖：恐惧 -' + Math.round(before - B.fear) + '，本拍挡一次命中。', c: 'heal' });
  }

  // 2) 移动
  const sign = B.pos >= A.pos ? 1 : -1;
  let dA = 0;
  let dB = 0;
  let retreatedA = false;
  let retreatedB = false;
  if (decA.action === 'advance') dA = sign;
  if (decB.action === 'advance') dB = -sign;
  if (decA.action === 'retreat' && A.retreat > 0) {
    dA = -sign;
    retreatedA = true;
    const step = Math.min(A.retreatStreak, cfg.move.retreatFearSteps.length - 1);
    addFear(m, A, cfg.move.retreatFearSteps[step], 'retreat');
    A.retreat -= 1;
    A.retreatStreak += 1;
    lines.push({ t: A.name + ' 后撤：消耗 1 格后退余量，恐惧 +' + cfg.move.retreatFearSteps[step] + '。', c: 'warn' });
  } else if (decA.action !== 'retreat') {
    A.retreatStreak = 0;
  }
  if (decB.action === 'retreat' && B.retreat > 0) {
    dB = sign;
    retreatedB = true;
    const step = Math.min(B.retreatStreak, cfg.move.retreatFearSteps.length - 1);
    addFear(m, B, cfg.move.retreatFearSteps[step], 'retreat');
    B.retreat -= 1;
    B.retreatStreak += 1;
    lines.push({ t: B.name + ' 后撤：消耗 1 格后退余量，恐惧 +' + cfg.move.retreatFearSteps[step] + '。', c: 'warn' });
  } else if (decB.action !== 'retreat') {
    B.retreatStreak = 0;
  }

  const crossing = gBefore === 1 && dA === sign && dB === -sign;
  const posA2 = A.pos + dA;
  const posB2 = B.pos + dB;
  const gAfter = rules.gapOf(posA2, posB2);
  const contactCandidate = crossing || gAfter === 0;
  A.pos = posA2;
  B.pos = posB2;

  if (dA !== 0 || dB !== 0) {
    lines.push({ t: '站位：' + strings.BANDS[bandBefore] + ' → ' + strings.BANDS[rules.bandOf(gAfter)] + '。', c: 'dim' });
  }

  // 3) 移动双边恐惧
  const bandAfter = rules.bandOf(gAfter);
  const depthOf = function (dec, gBefore2) {
    if (dec.action !== 'advance') return null;
    if (gBefore2 === 1) return 'selfDestruct';
    if (gBefore2 === 2 || bandAfter === 'line' || bandAfter === 'contact') return 'pressure';
    return 'advance';
  };
  const depthA = depthOf(decA, gBefore);
  const depthB = depthOf(decB, gBefore);
  const retreatMitigation = clamp(cfg.move.retreatMitigation || 0, 0, 1);
  const retreatDodgeFactor = Math.max(0, cfg.move.retreatDodgeFactor || 0);

  const deliver = function (attacker, defender, threatRaw, targetRetreated) {
    let toDefender = threatRaw;
    if (retreatMitigation > 0 && targetRetreated) toDefender = threatRaw * (1 - retreatMitigation);
    addFear(m, defender, toDefender, 'moveThreat');
    if (retreatDodgeFactor > 0 && targetRetreated) {
      addFear(m, defender, threatRaw * retreatDodgeFactor, 'dodge');
    }
    attacker.lastAdvanceOppThreat = threatRaw;
    attacker.advanceOppThreatTotal += threatRaw;
  };
  if (depthA) {
    addFear(m, A, rules.selfCost(depthA), 'moveSelf');
    const oppThreat = rules.opponentThreat(depthA, { guardParts: decB.guard, posture: postureB, g: gAfter });
    deliver(A, B, oppThreat, retreatedB);
    lines.push({ t: A.name + (depthA === 'selfDestruct' ? ' 撞线（贴线最后一步）。' : (depthA === 'pressure' ? ' 压线：自己付高成本。' : ' 上前：双方都感到逼近。')), c: 'warn' });
  }
  if (depthB) {
    addFear(m, B, rules.selfCost(depthB), 'moveSelf');
    const oppThreat = rules.opponentThreat(depthB, { guardParts: decA.guard, posture: postureA, g: gAfter });
    deliver(B, A, oppThreat, retreatedA);
    lines.push({ t: B.name + (depthB === 'selfDestruct' ? ' 撞线（贴线最后一步）。' : (depthB === 'pressure' ? ' 压线：自己付高成本。' : ' 上前：双方都感到逼近。')), c: 'warn' });
  }

  // 退让回撤
  const rollbackRatio = Math.max(0, (cfg.threat.rollback && cfg.threat.rollback.ratio) || 0);
  const applyRollback = function (retreater, opponent, retreated) {
    if (!retreated || rollbackRatio <= 0 || retreater.lastAdvanceOppThreat <= 0) return;
    const cap = retreater.advanceOppThreatTotal - retreater.rollbackRefunded;
    const intended = rollbackRatio * retreater.lastAdvanceOppThreat;
    const actual = reduceFear(m, opponent, Math.min(intended, cap));
    retreater.rollbackRefunded += actual;
  };
  applyRollback(A, B, retreatedA);
  applyRollback(B, A, retreatedB);

  if (!depthA) {
    A.lastAdvanceOppThreat = 0;
    A.advanceOppThreatTotal = 0;
    A.rollbackRefunded = 0;
  }
  if (!depthB) {
    B.lastAdvanceOppThreat = 0;
    B.advanceOppThreatTotal = 0;
    B.rollbackRefunded = 0;
  }
  if (checkBothFled(m)) {
    finishReveal(m, {
      beat: beat, gBefore: gBefore, gAfter: gAfter, bandBefore: bandBefore, bandAfter: bandAfter,
      fearBefore: fearBefore, tierBefore: tierBefore, actions: decisionsForReveal(decA, decB)
    });
    return;
  }

  // 4) 攻击结算
  const attackBand = (gAfter === 0 || crossing) ? 'line' : bandAfter;
  const marksOnA = activeMarks(A, beat);
  const marksOnB = activeMarks(B, beat);
  let resA = rules.resolveAttack({
    action: decA.action, band: attackBand, faceTarget: decA.faceTarget,
    defenderLastAction: B.lastAction, defenderGuardParts: decB.guard,
    defenderMarkedParts: marksOnB, defenderPosture: postureB, gap: gAfter,
    attackerComboStage: effectiveComboStage(A, beat),
    attackerRoarDebuffed: beat < A.roarDebuffUntil
  });
  let resB = rules.resolveAttack({
    action: decB.action, band: attackBand, faceTarget: decB.faceTarget,
    defenderLastAction: A.lastAction, defenderGuardParts: decA.guard,
    defenderMarkedParts: marksOnA, defenderPosture: postureA, gap: gAfter,
    attackerComboStage: effectiveComboStage(B, beat),
    attackerRoarDebuffed: beat < B.roarDebuffUntil
  });
  if (resA.valid && immuneB) resA = neutralize(resA, 'immune');
  if (resB.valid && immuneA) resB = neutralize(resB, 'immune');

  const countersAt = function (attackerAction, targetAction) {
    return rules.counterOf(attackerAction) === targetAction;
  };
  const stoppedA = resB.valid && !resB.immune && (!resB.guarded || cfg.counter.stopEvenGuarded) &&
    resB.counter && rules.isAttack(decA.action) && countersAt(decB.action, decA.action);
  const stoppedB = resA.valid && !resA.immune && (!resA.guarded || cfg.counter.stopEvenGuarded) &&
    resA.counter && rules.isAttack(decB.action) && countersAt(decA.action, decB.action);
  if (stoppedA) resA = neutralize(resA, 'cancelled');
  if (stoppedB) resB = neutralize(resB, 'cancelled');

  // 成长乘区（占位）：只作用在攻击恐惧上，不改规则与上限。
  if (resA.valid && resA.fear > 0) {
    const mult = talentAttackMult(m, 'A', decA.action) * talentDefendMult(m, 'B', resA.part);
    resA = Object.assign({}, resA, { fear: Math.min(cfg.fear.singleHitCap, Math.round(resA.fear * mult)) });
  }
  if (resB.valid && resB.fear > 0) {
    const mult = talentAttackMult(m, 'B', decB.action) * talentDefendMult(m, 'A', resB.part);
    resB = Object.assign({}, resB, { fear: Math.min(cfg.fear.singleHitCap, Math.round(resB.fear * mult)) });
  }

  const preAttackFearB = B.fear;
  const preAttackFearA = A.fear;
  if (resB.valid) {
    addFear(m, A, resB.fear, 'attack:' + resB.action);
    if (resB.fear > 0) m.receivedHits.A.push({ action: resB.action, part: resB.part, beat: beat, fear: resB.fear });
  }
  if (resA.valid) {
    addFear(m, B, resA.fear, 'attack:' + resA.action);
    if (resA.fear > 0) m.receivedHits.B.push({ action: resA.action, part: resA.part, beat: beat, fear: resA.fear });
  }
  if (resA.valid && resA.fear > 0) {
    const tags = [];
    if (resA.guarded) tags.push('被守');
    if (resA.counter) tags.push('相克');
    if (resA.comboStage === 2) tags.push('连招·段2');
    if (resA.comboStage === 3) tags.push('连招·老吴');
    if (resA.immune) tags.push('被口香糖挡下');
    if (resA.cancelledByCounter) tags.push('被相克打断');
    lines.push({
      t: A.name + ' ' + strings.ACTIONS[decA.action].label + ' → ' + B.name + '·' +
        strings.PARTS[resA.part].label + (tags.length ? '（' + tags.join('、') + '）' : ''),
      c: resA.counter ? 'purple' : 'danger'
    });
    const tier = tierLine(m, 'B', preAttackFearB, B.fear);
    if (tier) lines.push(tier);
  }
  if (resB.valid && resB.fear > 0) {
    const tags = [];
    if (resB.guarded) tags.push('被守');
    if (resB.counter) tags.push('相克');
    if (resB.comboStage === 2) tags.push('连招·段2');
    if (resB.comboStage === 3) tags.push('连招·老吴');
    if (resB.immune) tags.push('被口香糖挡下');
    if (resB.cancelledByCounter) tags.push('被相克打断');
    lines.push({
      t: B.name + ' ' + strings.ACTIONS[decB.action].label + ' → ' + A.name + '·' +
        strings.PARTS[resB.part].label + (tags.length ? '（' + tags.join('、') + '）' : ''),
      c: resB.counter ? 'purple' : 'danger'
    });
    const tier = tierLine(m, 'A', preAttackFearA, A.fear);
    if (tier) lines.push(tier);
  }
  void preAttackFearA;
  if (checkBothFled(m)) {
    finishReveal(m, {
      beat: beat, gBefore: gBefore, gAfter: gAfter, bandBefore: bandBefore, bandAfter: bandAfter,
      fearBefore: fearBefore, tierBefore: tierBefore, actions: decisionsForReveal(decA, decB)
    });
    return;
  }

  // 5) 打断
  const weakHit = function (res, defender, marks) {
    return res.valid && !res.immune && !res.guarded &&
      (res.counter || res.part === defender.breakPart || marks.indexOf(res.part) >= 0);
  };
  const interruptA = decA.action === 'advance' && weakHit(resB, A, marksOnA);
  const interruptB = decB.action === 'advance' && weakHit(resA, B, marksOnB);
  if (interruptA) {
    A.pos -= sign;
    lines.push({ t: A.name + ' 的上前被打断，接触不成立。', c: 'warn' });
  }
  if (interruptB) {
    B.pos += sign;
    lines.push({ t: B.name + ' 的上前被打断，接触不成立。', c: 'warn' });
  }

  // 6) 物理接触
  if (contactCandidate && !interruptA && !interruptB) {
    lines.push({ t: '接触区重叠：肢体接触成立，双方双输。', c: 'danger' });
    setOutcome(m, 'double_contact', 'contact', null, '两只猫的接触区重叠，肢体接触成立；按规则判双方双输。');
    finishReveal(m, {
      beat: beat, gBefore: gBefore, gAfter: gAfter, bandBefore: bandBefore, bandAfter: bandAfter,
      fearBefore: fearBefore, tierBefore: tierBefore, actions: decisionsForReveal(decA, decB)
    });
    return;
  }

  // 7) 状态收尾
  updatePlayerState(m, A, decA, resA, beat);
  updatePlayerState(m, B, decB, resB, beat);

  const gapNow = rules.gapOf(A.pos, B.pos);
  if (!rules.attackLegal('roar', rules.bandOf(gapNow))) {
    A.comboStage = 0;
    B.comboStage = 0;
  }
  for (let i = 0; i < 2; i++) {
    const player = i === 0 ? A : B;
    if (player.comboStage > 0 &&
      !(beat + 1 > player.comboSetBeat && beat + 1 < player.comboExpires)) {
      player.comboStage = 0;
    }
  }

  // 8) 僵持
  const noAttack = !rules.isAttack(decA.action) && !rules.isAttack(decB.action);
  const noAdvance = decA.action !== 'advance' && decB.action !== 'advance';
  const stall = noAdvance && (cfg.stalemate.triggerOnNoAdvance ? true : noAttack);
  if (stall) {
    m.stalemateCount += 1;
    if (m.stalemateCount === cfg.stalemate.triggerBeats) {
      addFear(m, A, cfg.stalemate.fearPerTrigger, 'stalemate');
      addFear(m, B, cfg.stalemate.fearPerTrigger, 'stalemate');
      lines.push({ t: '连续僵持：双方恐惧 +' + cfg.stalemate.fearPerTrigger + '。', c: 'warn' });
    }
    if (m.stalemateCount >= cfg.stalemate.shrinkTriggerBeats) {
      if (cfg.stalemate.shrinkClosesGap && gapNow >= 3) {
        const dir = B.pos > A.pos ? 1 : -1;
        A.pos += dir;
        B.pos -= dir;
        lines.push({ t: '舞台收缩：双方各向中间挪 1 格。', c: 'warn' });
      } else if (A.retreat > 0 && B.retreat > 0) {
        A.retreat -= 1;
        B.retreat -= 1;
        lines.push({ t: '舞台收缩：双方后退余量各 -1。', c: 'warn' });
      } else {
        addFear(m, A, cfg.stalemate.fearPerTrigger, 'stalemate');
        addFear(m, B, cfg.stalemate.fearPerTrigger, 'stalemate');
        lines.push({ t: '舞台收缩：余量不足，双方恐惧 +' + cfg.stalemate.fearPerTrigger + '。', c: 'warn' });
      }
      m.stalemateCount = 0;
    }
  } else {
    m.stalemateCount = 0;
  }

  // 9) 记录与收尾
  const fearAfter = { A: A.fear, B: B.fear };
  m.history.push({ beat: beat, fear: fearAfter });
  A.displayTier = rules.leakTier(A.fear);
  B.displayTier = rules.leakTier(B.fear);

  finishReveal(m, {
    beat: beat, gBefore: gBefore, gAfter: rules.gapOf(A.pos, B.pos),
    bandBefore: bandBefore, bandAfter: rules.bandOf(rules.gapOf(A.pos, B.pos)),
    fearBefore: fearBefore, tierBefore: tierBefore,
    actions: decisionsForReveal(decA, decB)
  });

  if (m.outcome) return;
  if (m.beat >= cfg.rules.maxBeats - 1) {
    matchTimeout(m, 'beats');
    m.reveal.outcome = m.outcome;
    return;
  }
  m.phase = 'reveal';
}

function neutralize(res, why) {
  return Object.assign({}, res, {
    fear: 0,
    immune: why === 'immune',
    cancelledByCounter: why === 'cancelled',
    markThroat: false,
    noFaceNext: false,
    roarDebuffNext: false,
    comboStart: false,
    comboBreak: false
  });
}

function updatePlayerState(m, player, dec, res, beat) {
  const cfg = m.cfg;
  player.breakPart = rules.isAttack(dec.action) ? rules.breakPartOf(dec.action) : null;
  player.lastAction = dec.action;
  player.posture = rules.postureAfter(dec.action, player.posture);
  player.guard = dec.guard.slice();

  const opponent = player === m.players.A ? m.players.B : m.players.A;
  if (res.valid && res.markThroat) {
    opponent.marks.throat = beat + 1 + cfg.attacks.gaze.markBeats;
  }
  if (res.valid && res.noFaceNext) {
    opponent.noFaceUntil = beat + 2;
  }
  if (res.valid && res.roarDebuffNext) {
    opponent.roarDebuffUntil = beat + 2;
    opponent.comboStage = 0;
  }
  if (res.valid && !res.immune && !res.cancelledByCounter) {
    if (res.comboStart) {
      player.comboStage = 1;
      player.comboSetBeat = beat;
      player.comboExpires = beat + 1 + cfg.combo.windowBeats;
    } else if (res.comboStage === 2) {
      player.comboStage = 2;
      player.comboSetBeat = beat;
      player.comboExpires = beat + 1 + cfg.combo.windowBeats;
    } else if (res.comboStage === 3) {
      player.comboStage = 0;
    }
  }
  if (res.comboBreak || res.immune || res.cancelledByCounter) player.comboStage = 0;
}

function decisionsForReveal(decA, decB) {
  return {
    A: { action: decA.action, faceTarget: decA.faceTarget, gazeTarget: decA.gazeTarget, guard: decA.guard.slice(), gum: decA.gum },
    B: { action: decB.action, faceTarget: decB.faceTarget, gazeTarget: decB.gazeTarget, guard: decB.guard.slice(), gum: decB.gum }
  };
}

function finishReveal(m, data) {
  const A = m.players.A;
  const B = m.players.B;
  m.reveal = {
    beat: m.beat + 1,
    gBefore: data.gBefore,
    gAfter: data.gAfter,
    bandBefore: data.bandBefore,
    bandAfter: data.bandAfter,
    actions: data.actions,
    lines: m.lines.slice(),
    fearBefore: data.fearBefore,
    fearAfter: { A: A.fear, B: B.fear },
    tierBefore: data.tierBefore,
    tierAfter: { A: rules.leakTier(A.fear), B: rules.leakTier(B.fear) },
    combo: { A: effectiveComboStage(A, m.beat), B: effectiveComboStage(B, m.beat) },
    outcome: m.outcome
  };
  A.displayTier = rules.stickyLeakTier(A.fear, A.displayTier);
  B.displayTier = rules.stickyLeakTier(B.fear, B.displayTier);
  if (!m.outcome) m.phase = 'reveal';
}

function nextBeat(m) {
  if (m.outcome) return;
  if (m.beat >= m.cfg.rules.maxBeats - 1) {
    matchTimeout(m, 'beats');
    return;
  }
  m.beat += 1;
  startBeat(m);
}

function innerFraction(fear) {
  const f = Math.max(0, Math.min(99.999, fear));
  const idx = Math.min(3, Math.floor(f / 25));
  return (f - idx * 25) / 25;
}

/* humanSide：当前操作方。只有这一方能看到自己的精确恐惧；对手只给档位与档内强度。 */
function snapshot(m, humanSide) {
  const side = humanSide === 'B' ? 'B' : 'A';
  const me = m.players[side];
  const opp = m.players[side === 'A' ? 'B' : 'A'];
  const catView = function (p, s) {
    const exact = s === side;
    const marks = activeMarks(p, m.beat);
    return {
      name: p.name,
      tier: p.displayTier,
      fearDraw: exact ? p.fear : (rules.leakIndex(p.fear) * 25 + 12.5),
      retreat: p.retreat,
      breakPart: p.breakPart,
      marks: marks,
      markLeft: marks.map(function (part) { return Math.max(0, p.marks[part] - m.beat); }),
      comboStage: effectiveComboStage(p, m.beat),
      comboLeft: Math.max(0, p.comboExpires - m.beat - 1),
      guard: p.guard.slice()
    };
  };
  return {
    mode: m.mode,
    level: m.level.id,
    beat: m.beat + 1,
    maxBeats: m.cfg.rules.maxBeats,
    phase: m.phase,
    band: rules.bandOf(rules.gapOf(me.pos, opp.pos)),
    clampBeat: m.clampBeat,
    side: side,
    names: { A: m.players.A.name, B: m.players.B.name },
    cats: { A: catView(m.players.A, 'A'), B: catView(m.players.B, 'B') },
    me: {
      name: me.name, fear: Math.round(me.fear * 10) / 10, tier: me.displayTier,
      retreat: me.retreat, guard: me.guard.slice(), comboStage: effectiveComboStage(me, m.beat),
      gumReady: m.beat >= me.gumReadyBeat, gumLeft: Math.max(0, me.gumReadyBeat - m.beat),
      lastAction: me.lastAction, breakPart: me.breakPart,
      marks: activeMarks(me, m.beat)
    },
    opp: {
      name: opp.name, tier: opp.displayTier,
      inner: Math.round(innerFraction(opp.fear) * 4) / 4,
      retreat: opp.retreat,
      lastAction: opp.lastAction, breakPart: opp.breakPart,
      marks: activeMarks(opp, m.beat), guard: opp.guard.slice(),
      comboStage: effectiveComboStage(opp, m.beat)
    },
    outcome: m.outcome,
    reveal: m.reveal,
    humanCount: m.humanCount,
    history: m.history.slice()
  };
}

module.exports = {
  createRng: createRng,
  makeMatch: makeMatch,
  submit: submit,
  nextBeat: nextBeat,
  startBeat: startBeat,
  applyHumanEvent: applyHumanEvent,
  timeoutBeat: timeoutBeat,
  matchTimeout: matchTimeout,
  observation: observation,
  legalActionsFor: legalActionsFor,
  snapshot: snapshot,
  bandOf: bandOf,
  activeMarks: activeMarks
};
