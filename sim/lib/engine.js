// 对局引擎：负责一拍一拍推进，把选招交给 policy。
// 规则判定全部走 rules.js；本文件只做状态推进与结算顺序。
'use strict';

const rules = require('./rules');
const threat = require('./threat');
const defaultConfig = require('../config');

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

function makePlayer(style, pos, cfg) {
  return {
    style,
    pos,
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
    rollbackRefunded: 0
  };
}

function activeMarks(player, beat) {
  return Object.keys(player.marks).filter((part) => beat < player.marks[part]);
}

function effectiveComboStage(player, beat) {
  if (player.comboStage > 0 && beat > player.comboSetBeat && beat < player.comboExpires) {
    return player.comboStage;
  }
  return 0;
}

function legalActions(player, band, beat) {
  return rules.actionsForBand(band).filter((action) => {
    if (action === 'retreat' && player.retreat <= 0) return false;
    if (action === 'face' && beat < player.noFaceUntil) return false;
    return true;
  });
}

function observation(state, me, opp) {
  const beat = state.beat;
  const g = rules.gapOf(me.pos, opp.pos);
  const band = rules.bandOf(g);
  return {
    beat,
    maxBeats: state.cfg.rules.maxBeats,
    g,
    band,
    myFear: me.fear,
    oppTier: rules.leakTier(opp.fear),
    oppTierIndex: rules.leakIndex(opp.fear),
    // 信息结构消融实验专用：默认不暴露，仅在 cfg.sim.exposeExactFear 时给出精确值。
    oppFearExact: state.cfg.sim && state.cfg.sim.exposeExactFear ? opp.fear : undefined,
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
    legalActions: legalActions(me, band, beat)
  };
}

function sanitizeDecision(decision, player, band, beat) {
  const legal = legalActions(player, band, beat);
  let action = decision && decision.action;
  if (!legal.includes(action)) action = 'stand';

  let guard = Array.isArray(decision && decision.guard)
    ? decision.guard.filter((part) => rules.BODY_PARTS.includes(part))
    : [];
  guard = [...new Set(guard)];
  for (const part of rules.BODY_PARTS) {
    if (guard.length >= 2) break;
    if (!guard.includes(part)) guard.push(part);
  }

  return {
    action,
    guard: guard.slice(0, 2),
    gum: !!(decision && decision.gum) && beat >= player.gumReadyBeat,
    faceTarget: decision && decision.faceTarget,
    gazeTarget: decision && decision.gazeTarget,
    // 上前并出招：动作仍是四攻，advance 作为同拍移动挂件（需 cfg.move.advanceStrike）
    advance: !!(decision && decision.advance)
  };
}

function setOutcome(state, kind, detail, winner) {
  state.outcome = { kind, detail, winner, beats: state.beat + 1 };
}

function checkBothFled(state) {
  const max = state.cfg.fear.max;
  const fledA = state.players.A.fear >= max;
  const fledB = state.players.B.fear >= max;
  if (!fledA && !fledB) return false;
  if (fledA && fledB) {
    setOutcome(state, 'double', 'double_fear', null);
  } else if (fledA) {
    setOutcome(state, 'single', 'B_win', 'B');
  } else {
    setOutcome(state, 'single', 'A_win', 'A');
  }
  return true;
}

function addFear(state, player, amount, source) {
  player.fear = rules.clampFear(player.fear + amount);
  if (state.breakdown && amount) {
    const key = player === state.players.A ? 'A' : 'B';
    state.breakdown[key][source || 'other'] = (state.breakdown[key][source || 'other'] || 0) + amount;
  }
}

function emptyBreakdown() {
  return { attack: {}, moveThreat: 0, moveSelf: 0, retreat: 0, stalemate: 0, gum: 0, total: 0 };
}

function reduceFear(state, player, amount) {
  const actual = Math.min(player.fear, Math.max(0, amount));
  player.fear = rules.clampFear(player.fear - actual);
  return actual;
}

function playGame(opts) {
  const cfg = opts.cfg || defaultConfig;
  const policies = { A: opts.policyA, B: opts.policyB };
  const startGap = opts.startGap;
  const rng = createRng(opts.seed);
  // 测量口径：默认双方共用一条随机流（保持原基线可复现）；
  // cfg.sim.splitRng=true 时两侧各用独立流，消除「先手抽取」带来的座位偏置。
  const splitRng = !!(cfg.sim && cfg.sim.splitRng);
  const rngA = splitRng ? createRng(opts.seed) : rng;
  const rngB = splitRng ? createRng((opts.seed ^ 0x9e3779b9) >>> 0) : rng;

  const state = {
    cfg,
    beat: 0,
    players: {
      A: makePlayer(opts.styleA || 'A', 0, cfg),
      B: makePlayer(opts.styleB || 'B', startGap, cfg)
    },
    stalemateCount: 0,
    outcome: null,
    actionCounts: {},
    gumCount: 0,
    gamble: {
      attempts: 0,
      contacts: 0,
      pressureAttempts: 0,
      selfDestructAttempts: 0,
      weakAttempts: 0,
      weakPressure: 0,
      weakSelf: 0,
      byStyle: {}
    },
    rollback: { count: 0, amount: 0 },
    breakdown: opts.breakdown ? { A: emptyBreakdown(), B: emptyBreakdown() } : null,
    firstAdvancer: null,
    firstAdvanceBeat: null,
    fearAfterBeat8: null,
    bandBeats: {},
    lastBeat: null,
    trace: opts.trace ? [] : null
  };
  const A = state.players.A;
  const B = state.players.B;

  for (state.beat = 0; state.beat < cfg.rules.maxBeats; state.beat++) {
    const beat = state.beat;
    const gBefore = rules.gapOf(A.pos, B.pos);
    const bandBefore = rules.bandOf(gBefore);
    const preFearA = A.fear;
    const preFearB = B.fear;
    const obsA = observation(state, A, B);
    const obsB = observation(state, B, A);
    const decA = sanitizeDecision(policies.A.decide(obsA, rngA), A, bandBefore, beat);
    const decB = sanitizeDecision(policies.B.decide(obsB, rngB), B, bandBefore, beat);

    const advanceStrike = !!(cfg.move && cfg.move.advanceStrike);
    const rideA = advanceStrike && decA.advance && decA.action !== 'advance' && decA.action !== 'retreat';
    const rideB = advanceStrike && decB.advance && decB.action !== 'advance' && decB.action !== 'retreat';
    state.actionCounts[decA.action] = (state.actionCounts[decA.action] || 0) + 1;
    state.actionCounts[decB.action] = (state.actionCounts[decB.action] || 0) + 1;
    const postureA = rules.postureAfter(decA.action, A.posture);
    const postureB = rules.postureAfter(decB.action, B.posture);
    state.lastBeat = {
      beat,
      gBefore,
      gAfter: gBefore,
      A: { action: decA.action },
      B: { action: decB.action }
    };
    if (!state.firstAdvancer) {
      // 上前并出招开启时，advance 挂件同样算「付了接近成本」，V9 必须按新语义计数。
      const advA = decA.action === 'advance' || rideA;
      const advB = decB.action === 'advance' || rideB;
      if (advA && !advB) state.firstAdvancer = 'A';
      else if (advB && !advA) state.firstAdvancer = 'B';
      else if (advA && advB) state.firstAdvancer = 'both';
      if (state.firstAdvancer) state.firstAdvanceBeat = beat;
    }

    // 0) 亮招后立刻判眼神交汇
    const eyeBoth =
      decA.action === 'gaze' &&
      decB.action === 'gaze' &&
      decA.gazeTarget === 'eye' &&
      decB.gazeTarget === 'eye' &&
      postureA !== 'back' &&
      postureB !== 'back' &&
      rules.attackLegal('gaze', bandBefore);
    if (eyeBoth) {
      setOutcome(state, 'double', 'double_eye', null);
      break;
    }

    // 1) 嚼口香糖（回恐惧 + 本拍免疫一次命中）
    let immuneA = false;
    let immuneB = false;
    if (decA.gum && beat >= A.gumReadyBeat) {
      const beforeGumA = A.fear;
      A.fear = rules.healFear(A.fear, cfg.gum.heal);
      if (state.breakdown) state.breakdown.A.gum -= beforeGumA - A.fear;
      A.gumReadyBeat = beat + cfg.gum.cooldownBeats;
      immuneA = true;
      state.gumCount++;
    }
    if (decB.gum && beat >= B.gumReadyBeat) {
      const beforeGumB = B.fear;
      B.fear = rules.healFear(B.fear, cfg.gum.heal);
      if (state.breakdown) state.breakdown.B.gum -= beforeGumB - B.fear;
      B.gumReadyBeat = beat + cfg.gum.cooldownBeats;
      immuneB = true;
      state.gumCount++;
    }

    // 2) 移动
    const sign = B.pos >= A.pos ? 1 : -1;
    let dA = 0;
    let dB = 0;
    let retreatedA = false;
    let retreatedB = false;
    if (decA.action === 'advance' || rideA) dA = sign;
    if (decB.action === 'advance' || rideB) dB = -sign;
    if (decA.action === 'retreat' && A.retreat > 0) {
      dA = -sign;
      retreatedA = true;
      const step = Math.min(A.retreatStreak, cfg.move.retreatFearSteps.length - 1);
      addFear(state, A, cfg.move.retreatFearSteps[step], 'retreat');
      A.retreat -= 1;
      A.retreatStreak += 1;
    } else if (decA.action !== 'retreat') {
      A.retreatStreak = 0;
    }
    if (decB.action === 'retreat' && B.retreat > 0) {
      dB = sign;
      retreatedB = true;
      const step = Math.min(B.retreatStreak, cfg.move.retreatFearSteps.length - 1);
      addFear(state, B, cfg.move.retreatFearSteps[step], 'retreat');
      B.retreat -= 1;
      B.retreatStreak += 1;
    } else if (decB.action !== 'retreat') {
      B.retreatStreak = 0;
    }

    const crossing = gBefore === 1 && dA === sign && dB === -sign;
    const posA2 = A.pos + dA;
    const posB2 = B.pos + dB;
    const gAfter = rules.gapOf(posA2, posB2);
    if (state.lastBeat) state.lastBeat.gAfter = gAfter;
    const contactCandidate = crossing || gAfter === 0;
    A.pos = posA2;
    B.pos = posB2;

    // 3) 移动双边恐惧：自己侧 B×A，对方侧 T×ΣS×G
    const bandAfter = rules.bandOf(gAfter);
    const depthOf = (dec, isRide, gBefore, bandAfter) => {
      if (dec.action !== 'advance' && !isRide) return null;
      if (gBefore === 1) return 'selfDestruct';
      if (gBefore === 2 || bandAfter === 'line' || bandAfter === 'contact') return 'pressure';
      return 'advance';
    };
    const depthA = depthOf(decA, rideA, gBefore, bandAfter);
    const depthB = depthOf(decB, rideB, gBefore, bandAfter);
    // 退让保护：被接近的一方若本拍后撤，接近威胁按 retreatMitigation 衰减，
    // 同时按 raw × retreatDodgeFactor 付退让成本，使「后撤化解」不再近乎免费。
    const retreatMitigation = Math.max(0, Math.min(1, (cfg.move && cfg.move.retreatMitigation) || 0));
    const retreatDodgeFactor = Math.max(0, (cfg.move && cfg.move.retreatDodgeFactor) || 0);
    const deliver = (attacker, defender, event, threatRaw, targetRetreated) => {
      let toDefender = threatRaw;
      if (retreatMitigation > 0 && targetRetreated) toDefender = threatRaw * (1 - retreatMitigation);
      addFear(state, defender, toDefender, 'moveThreat');
      if (retreatDodgeFactor > 0 && targetRetreated) {
        addFear(state, defender, threatRaw * retreatDodgeFactor, 'dodge');
      }
      attacker.lastAdvanceOppThreat = threatRaw;
      attacker.advanceOppThreatTotal += threatRaw;
    };
    if (depthA) {
      addFear(state, A, threat.selfCost(depthA), 'moveSelf');
      const oppThreatA = threat.opponentThreat(depthA, {
        guardParts: decB.guard,
        posture: postureB,
        g: gAfter
      });
      deliver(A, B, depthA, oppThreatA, retreatedB);
    }
    if (depthB) {
      addFear(state, B, threat.selfCost(depthB), 'moveSelf');
      const oppThreatB = threat.opponentThreat(depthB, {
        guardParts: decA.guard,
        posture: postureA,
        g: gAfter
      });
      deliver(B, A, depthB, oppThreatB, retreatedA);
    }

    // 退让回撤：后撤方只回退自己上一拍给对方的威胁增量，自费不回撤。
    const rollbackRatio = Math.max(0, (cfg.threat.rollback && cfg.threat.rollback.ratio) || 0);
    const applyRollback = (retreater, opponent, retreated) => {
      if (!retreated || rollbackRatio <= 0 || retreater.lastAdvanceOppThreat <= 0) return;
      const cap = retreater.advanceOppThreatTotal - retreater.rollbackRefunded;
      const intended = rollbackRatio * retreater.lastAdvanceOppThreat;
      const actual = reduceFear(state, opponent, Math.min(intended, cap));
      retreater.rollbackRefunded += actual;
      if (actual > 0) {
        state.rollback.count += 1;
        state.rollback.amount += actual;
      }
    };
    applyRollback(A, B, retreatedA);
    applyRollback(B, A, retreatedB);

    const riskyA = depthA === 'pressure' || depthA === 'selfDestruct';
    const riskyB = depthB === 'pressure' || depthB === 'selfDestruct';
    for (const [player, isGamble, depth, preFear, oppPreFear] of [
      [A, riskyA, depthA, preFearA, preFearB],
      [B, riskyB, depthB, preFearB, preFearA]
    ]) {
      if (!isGamble) continue;
      const type = depth === 'pressure' ? 'pressure' : 'selfDestruct';
      const weak = preFear > oppPreFear;
      state.gamble.attempts += 1;
      state.gamble[type === 'pressure' ? 'pressureAttempts' : 'selfDestructAttempts'] += 1;
      if (weak) {
        state.gamble.weakAttempts += 1;
        if (type === 'pressure') state.gamble.weakPressure += 1;
        else state.gamble.weakSelf += 1;
      }
      if (!state.gamble.byStyle[player.style]) {
        state.gamble.byStyle[player.style] = {
          attempts: 0,
          contacts: 0,
          pressureAttempts: 0,
          selfDestructAttempts: 0,
          weakAttempts: 0
        };
      }
      const styleStats = state.gamble.byStyle[player.style];
      styleStats.attempts += 1;
      styleStats[type === 'pressure' ? 'pressureAttempts' : 'selfDestructAttempts'] += 1;
      if (weak) styleStats.weakAttempts += 1;
    }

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
    if (checkBothFled(state)) break;

    // 4) 攻击结算（同一拍使用拍前状态，分别计算后同时生效）
    const attackBand = gAfter === 0 || crossing ? 'line' : bandAfter;
    const marksOnA = activeMarks(A, beat);
    const marksOnB = activeMarks(B, beat);
    let resA = rules.resolveAttack({
      action: decA.action,
      band: attackBand,
      faceTarget: decA.faceTarget,
      defenderLastAction: B.lastAction,
      defenderGuardParts: decB.guard,
      defenderMarkedParts: marksOnB,
      defenderPosture: postureB,
      gap: gAfter,
      attackerComboStage: effectiveComboStage(A, beat),
      attackerRoarDebuffed: beat < A.roarDebuffUntil
    });
    let resB = rules.resolveAttack({
      action: decB.action,
      band: attackBand,
      faceTarget: decB.faceTarget,
      defenderLastAction: A.lastAction,
      defenderGuardParts: decA.guard,
      defenderMarkedParts: marksOnA,
      defenderPosture: postureA,
      gap: gAfter,
      attackerComboStage: effectiveComboStage(B, beat),
      attackerRoarDebuffed: beat < B.roarDebuffUntil
    });
    if (resA.valid && immuneB) resA = { ...resA, fear: 0, immune: true, markThroat: false, noFaceNext: false, roarDebuffNext: false, comboStart: false, comboBreak: false };
    if (resB.valid && immuneA) resB = { ...resB, fear: 0, immune: true, markThroat: false, noFaceNext: false, roarDebuffNext: false, comboStart: false, comboBreak: false };

    // 相克命中优先于被克动作兑现：对方本拍动作正好克制我本拍动作，
    // 且该相克命中未被守住时，我本拍动作被打断，不再产生恐惧与效果。
    const stopGuardA = !resB.guarded || (cfg.counter && cfg.counter.stopEvenGuarded);
    const stopGuardB = !resA.guarded || (cfg.counter && cfg.counter.stopEvenGuarded);
    // 贴线相克补全：gaze 在贴线改为克 face（需 counter.lineGazeCountersFace）
    const countersAt = (attackerAction, targetAction, band) => {
      if (band === 'line' && cfg.counter && cfg.counter.lineGazeCountersFace && attackerAction === 'gaze') {
        return targetAction === 'face';
      }
      return rules.counterOf(attackerAction) === targetAction;
    };
    const lineGazeA = attackBand === 'line' && cfg.counter && cfg.counter.lineGazeCountersFace && decB.action === 'gaze' && decA.action === 'face';
    const lineGazeB = attackBand === 'line' && cfg.counter && cfg.counter.lineGazeCountersFace && decA.action === 'gaze' && decB.action === 'face';
    const stoppedA =
      resB.valid &&
      !resB.immune &&
      stopGuardA &&
      (resB.counter || lineGazeA) &&
      rules.isAttack(decA.action) &&
      countersAt(decB.action, decA.action, attackBand);
    const stoppedB =
      resA.valid &&
      !resA.immune &&
      stopGuardB &&
      (resA.counter || lineGazeB) &&
      rules.isAttack(decB.action) &&
      countersAt(decA.action, decB.action, attackBand);
    if (stoppedA) {
      resA = { ...resA, fear: 0, cancelledByCounter: true, markThroat: false, noFaceNext: false, roarDebuffNext: false, comboStart: false, comboBreak: false };
    }
    if (stoppedB) {
      resB = { ...resB, fear: 0, cancelledByCounter: true, markThroat: false, noFaceNext: false, roarDebuffNext: false, comboStart: false, comboBreak: false };
    }

    addFear(state, A, resB.fear, 'attack:' + resB.action);
    addFear(state, B, resA.fear, 'attack:' + resA.action);
    if (checkBothFled(state)) break;

    // 5) 打断：正在上前的一方被未守住的弱点/相克命中，或已满恐惧
    const weakHit = (res, defender, marks) =>
      res.valid &&
      !res.immune &&
      !res.guarded &&
      (res.counter || res.part === defender.breakPart || marks.includes(res.part));
    const interruptA = (decA.action === 'advance' || rideA) && weakHit(resB, A, marksOnA);
    const interruptB = (decB.action === 'advance' || rideB) && weakHit(resA, B, marksOnB);
    if (interruptA) A.pos -= sign;
    if (interruptB) B.pos += sign;

    // 6) 物理接触
    if (contactCandidate && !interruptA && !interruptB) {
      for (const [player, isGamble] of [[A, riskyA], [B, riskyB]]) {
        if (!isGamble) continue;
        state.gamble.contacts += 1;
        if (!state.gamble.byStyle[player.style]) {
          state.gamble.byStyle[player.style] = {
            attempts: 0,
            contacts: 0,
            pressureAttempts: 0,
            selfDestructAttempts: 0,
            weakAttempts: 0
          };
        }
        state.gamble.byStyle[player.style].contacts += 1;
      }
      setOutcome(state, 'double', 'double_contact', null);
      break;
    }

    // 7) 状态收尾
    for (const [player, dec, res] of [
      [A, decA, resA],
      [B, decB, resB]
    ]) {
      player.breakPart = rules.isAttack(dec.action) ? rules.breakPartOf(dec.action) : null;
      player.lastAction = dec.action;
      player.posture = rules.postureAfter(dec.action, player.posture);
      player.guard = dec.guard.slice();
      if (res.valid && res.markThroat) {
        const target = player === A ? B : A;
        target.marks.throat = beat + 1 + cfg.attacks.gaze.markBeats;
      }
      if (res.valid && res.noFaceNext) {
        const target = player === A ? B : A;
        target.noFaceUntil = beat + 2;
      }
      if (res.valid && res.roarDebuffNext) {
        const target = player === A ? B : A;
        target.roarDebuffUntil = beat + 2;
        // 眼压吼：目标下一拍吴被削弱，同时正在进行的连招断链
        target.comboStage = 0;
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

    // 连招不能在吴失效的带继续：贴线/接触时未兑现的「脸压/吼开」立即清除
    if (!rules.attackLegal('roar', rules.bandOf(rules.gapOf(A.pos, B.pos)))) {
      A.comboStage = 0;
      B.comboStage = 0;
    }

    // 连招窗口过期
    for (const player of [A, B]) {
      if (
        player.comboStage > 0 &&
        !(beat + 1 > player.comboSetBeat && beat + 1 < player.comboExpires)
      ) {
        player.comboStage = 0;
      }
    }

    const bandNow = rules.bandOf(rules.gapOf(A.pos, B.pos));
    state.bandBeats[bandNow] = (state.bandBeats[bandNow] || 0) + 1;
    if (beat === 7) state.fearAfterBeat8 = { A: A.fear, B: B.fear };

    // 9) 僵持
    const noAttack = !rules.isAttack(decA.action) && !rules.isAttack(decB.action);
    const noAdvance = decA.action !== 'advance' && decB.action !== 'advance';
    // 拖延判定：默认要求「既不打也不上前」；triggerOnNoAdvance=true 时只看「无人上前」，
    // 用于验证「远带对射不算僵持」造成的拖局。
    const stall = noAdvance && (cfg.stalemate.triggerOnNoAdvance ? true : noAttack);
    if (stall) {
      state.stalemateCount += 1;
      if (state.stalemateCount === cfg.stalemate.triggerBeats) {
        addFear(state, A, cfg.stalemate.fearPerTrigger, 'stalemate');
        addFear(state, B, cfg.stalemate.fearPerTrigger, 'stalemate');
      }
      if (state.stalemateCount >= cfg.stalemate.shrinkTriggerBeats) {
        const gapNow = rules.gapOf(A.pos, B.pos);
        if (cfg.stalemate.shrinkClosesGap && gapNow >= 3) {
          // 舞台收缩真正合拢距离：双方各向中间挪 1 格，至少保留 g=1
          const dir = B.pos > A.pos ? 1 : -1;
          A.pos += dir;
          B.pos -= dir;
        } else if (A.retreat > 0 && B.retreat > 0) {
          A.retreat -= 1;
          B.retreat -= 1;
        } else {
          addFear(state, A, cfg.stalemate.fearPerTrigger, 'stalemate');
          addFear(state, B, cfg.stalemate.fearPerTrigger, 'stalemate');
        }
        state.stalemateCount = 0;
      }
      if (checkBothFled(state)) break;
    } else {
      state.stalemateCount = 0;
    }

    if (state.trace) {
      state.trace.push({
        beat,
        gBefore,
        gAfter: rules.gapOf(A.pos, B.pos),
        A: { action: decA.action, fear: A.fear, guard: decA.guard },
        B: { action: decB.action, fear: B.fear, guard: decB.guard },
        hitA: { fear: resA.fear, valid: resA.valid, combo: resA.comboStage, counter: resA.counter, guarded: resA.guarded, cancelled: !!resA.cancelledByCounter },
        hitB: { fear: resB.fear, valid: resB.valid, combo: resB.comboStage, counter: resB.counter, guarded: resB.guarded, cancelled: !!resB.cancelledByCounter }
      });
    }
  }

  if (!state.outcome) {
    // 超时：恐惧值高者判负（数值定义 §4.1 工作口径）
    let winner = null;
    let detail = 'timeout_draw';
    if (A.fear > B.fear) {
      winner = 'B';
      detail = 'timeout_B_win';
    } else if (B.fear > A.fear) {
      winner = 'A';
      detail = 'timeout_A_win';
    }
    setOutcome(state, 'timeout', detail, winner);
    state.outcome.beats = cfg.rules.maxBeats;
  }

  return {
    startGap,
    seed: opts.seed,
    outcome: state.outcome,
    finalFear: { A: A.fear, B: B.fear },
    actionCounts: state.actionCounts,
    gumCount: state.gumCount,
    gamble: state.gamble,
    rollback: state.rollback,
    breakdown: state.breakdown,
    firstAdvancer: state.firstAdvancer,
    firstAdvanceBeat: state.firstAdvanceBeat === undefined ? null : state.firstAdvanceBeat,
    fearAfterBeat8: state.fearAfterBeat8,
    bandBeats: state.bandBeats,
    lastBeat: state.lastBeat,
    trace: state.trace
  };
}

module.exports = {
  createRng,
  observation,
  legalActions,
  playGame
};
