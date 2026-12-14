/* 端到端 PvE 战役模拟（1-1 → 4-5）
 *
 * 目的：在“一次真正的战役流程”里观察逐关通过率、重试与双输重赛、星级、天赋点、章节奖励，
 *       并把占位参数（星级阈值、天赋 +2%/级、aiMercy、初始天赋点）拉成敏感性对照。
 *
 * 口径：
 * - 只调用 src/match + src/ai + data/levels + src/campaign + src/talent 的公开接口；
 *   不改规则、不改数值、不写 game.js。
 * - 玩家模型：v11（沿用 research/v11-calibrate.js 的固定默认打法）/ skilled（读公开信息的简单改进打法）。
 * - 一局 = 一次尝试；负/平可无限立即重试（与游戏一致）；双输在可重赛关第一次作废、第二次判负。
 * - 天赋点数在每次胜利后按固定优先级立即加点（模拟“拿到就用”的玩家）；加点策略见 ALLOC 常量。
 * - 所有种子由 (SEED, 战役序号, 关卡序号, 尝试序号) 混合得到，可复现；同一关的重复尝试不会复用同一随机流。
 *
 * 用法：
 *   node research/campaign-e2e.js
 *   node research/campaign-e2e.js --careers=1200 --seed=20261214
 *   node research/campaign-e2e.js --careers=400 --sens-careers=300 --json
 *   node research/campaign-e2e.js --out=research/out/campaign-e2e.json --md-out=research/out/campaign-e2e-tables.md
 */

'use strict';

const matchApi = require('../src/match.js');
const aiApi = require('../src/ai.js');
const levelsData = require('../data/levels.js');
const talentApi = require('../src/talent.js');
const storage = require('../src/storage.js');

const LEVELS = levelsData.LEVELS;

function arg(name, fallback) {
  const hit = process.argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0];
  return hit ? hit.split('=')[1] : fallback;
}

const SEED = parseInt(arg('seed', '20261214'), 10) || 20261214;
const CAREERS = Math.max(50, parseInt(arg('careers', '1200'), 10) || 1200);
const SENS_CAREERS = Math.max(50, parseInt(arg('sens-careers', '400'), 10) || 400);
const AS_JSON = process.argv.indexOf('--json') >= 0;
const OUT = arg('out', '');
const MD_OUT = arg('md-out', '');

// ---------------------------------------------------------------- 玩家模型

const COUNTER_OF = { face: 'spine', spine: 'gaze', gaze: 'roar', roar: 'face' };
const PART_OF_ACTION = { face: 'face', roar: 'eye', spine: 'face', gaze: 'throat' };

// V11 固定默认打法：只按站位带选招；守自身破绽＋脸/喉；恐惧 ≥70 时 25% 嚼糖。
function decideV11(obs, rng, level) {
  const legal = obs.legalActions.filter(function (a) { return a !== 'stand'; });
  let action = 'stand';
  const g = obs.g;
  const r = rng();
  if (legal.length) {
    if (g >= 4) {
      action = r < 0.55 ? 'advance' : (legal.indexOf('roar') >= 0 ? 'roar' : legal[0]);
    } else if (g === 3) {
      action = r < 0.3 ? 'advance' : (legal.indexOf('roar') >= 0 ? 'roar' : legal[0]);
    } else if (g === 2) {
      if (r < 0.45) action = 'face';
      else if (legal.indexOf('spine') >= 0 && r < 0.7) action = 'spine';
      else action = legal.indexOf('roar') >= 0 ? 'roar' : 'face';
    } else {
      action = r < 0.5 ? 'face' : (legal.indexOf('spine') >= 0 ? 'spine' : 'face');
    }
    if (legal.indexOf(action) < 0) action = legal[0];
  }

  const guardParts = obs.guardParts;
  const guards = [];
  if (obs.myBreak && guardParts.indexOf(obs.myBreak) >= 0) guards.push(obs.myBreak);
  const order = ['face', 'throat', 'back', 'eye'];
  for (let i = 0; i < order.length && guards.length < 2; i++) {
    if (guardParts.indexOf(order[i]) >= 0 && guards.indexOf(order[i]) < 0) guards.push(order[i]);
  }
  return {
    action: action,
    guard: guards,
    gum: !!(level.gum && obs.gumReady && obs.myFear >= 70 && rng() < 0.25),
    faceTarget: obs.myBreak && obs.myBreak !== 'back' ? obs.myBreak : 'throat',
    gazeTarget: 'throat'
  };
}

// 简单“会读公开信息”的打法：另掷一次骰子，50% 用相克接对方上一拍（不用低交付的眼）；
// 守对方上一拍会打的部位＋自己破绽；口香糖与 v11 相同。
function decideReader(obs, rng, level) {
  const legal = obs.legalActions.filter(function (a) { return a !== 'stand'; });
  let action = 'stand';
  const g = obs.g;
  const r = rng();
  const rCounter = rng();
  const counter = obs.oppLast ? COUNTER_OF[obs.oppLast] : null;
  // 眼（凝视）基础交付低，即便相克 ×1.647 也不如贴脸；读招模型不拿它当反制。
  if (counter && counter !== 'gaze' && legal.indexOf(counter) >= 0 && rCounter < 0.5) {
    action = counter;
  } else if (legal.length) {
    if (g >= 4) action = r < 0.55 ? 'advance' : (legal.indexOf('roar') >= 0 ? 'roar' : legal[0]);
    else if (g === 3) action = r < 0.3 ? 'advance' : (legal.indexOf('roar') >= 0 ? 'roar' : legal[0]);
    else if (g === 2) {
      if (r < 0.45) action = 'face';
      else if (legal.indexOf('spine') >= 0 && r < 0.7) action = 'spine';
      else action = legal.indexOf('roar') >= 0 ? 'roar' : 'face';
    } else action = r < 0.5 ? 'face' : (legal.indexOf('spine') >= 0 ? 'spine' : 'face');
    if (legal.indexOf(action) < 0) action = legal[0];
  }

  const guardParts = obs.guardParts;
  const pref = [];
  const threat = obs.oppLast ? PART_OF_ACTION[obs.oppLast] : null;
  if (threat && guardParts.indexOf(threat) >= 0) pref.push(threat);
  if (obs.myBreak && guardParts.indexOf(obs.myBreak) >= 0 && pref.indexOf(obs.myBreak) < 0) {
    pref.push(obs.myBreak);
  }
  ['face', 'throat', 'back', 'eye'].forEach(function (p) {
    if (guardParts.indexOf(p) >= 0 && pref.indexOf(p) < 0) pref.push(p);
  });
  return {
    action: action,
    guard: pref.slice(0, 2),
    gum: !!(level.gum && obs.gumReady && obs.myFear >= 70 && rng() < 0.25),
    faceTarget: obs.myBreak && obs.myBreak !== 'back' ? obs.myBreak : 'throat',
    gazeTarget: 'throat'
  };
}

// 简单“会用糖”的打法：动作与守势同 v11，只把口香糖阈值从 70/25% 改成 62/90%。
function decideGum(obs, rng, level) {
  const d = decideV11(obs, rng, level);
  d.gum = !!(level.gum && obs.gumReady && obs.myFear >= 62 && rng() < 0.9);
  return d;
}

const MODELS = { v11: decideV11, reader: decideReader, gum: decideGum };

// ---------------------------------------------------------------- 天赋（研究侧复刻）

const ATK_NODE = { face: 'face_press', spine: 'back_arch', gaze: 'eye_gaze', roar: 'throat_roar' };
const DEF_NODE = { face: 'face_skin', back: 'back_muscle', throat: 'throat_guard', eye: 'eye_shield' };

// 与 src/talent.createForPlayer 同构；step 可调用于敏感性。
// defenseMode='asis' 复刻现状（容错节点把受到的恐惧乘大）；'invert' 为“容错应减伤”的对照。
function makeTalent(save, opts) {
  const step = opts.talentStep;
  return {
    attackMult: function (side, action) {
      if (side !== 'A') return 1;
      const id = ATK_NODE[action];
      return id ? 1 + step * (save.talent.nodes[id] || 0) : 1;
    },
    defendMult: function (side, part) {
      if (side !== 'A') return 1;
      const id = DEF_NODE[part];
      const lv = id ? (save.talent.nodes[id] || 0) : 0;
      if (!lv) return 1;
      return opts.defenseMode === 'invert' ? 1 / (1 + step * lv) : 1 + step * lv;
    }
  };
}

const ORDER_STRENGTH = [
  'face_press', 'back_arch', 'throat_roar', 'eye_gaze',
  'face_skin', 'back_muscle', 'throat_guard', 'eye_shield',
  'face_line', 'back_guard', 'eye_view', 'throat_break'
];
const ORDER_TOLERANCE = [
  'face_skin', 'back_muscle', 'throat_guard', 'eye_shield',
  'face_press', 'back_arch', 'throat_roar', 'eye_gaze',
  'face_line', 'back_guard', 'eye_view', 'throat_break'
];

function allocate(save, opts) {
  if (opts.alloc === 'none') return;
  const order = opts.alloc === 'tolerance' ? ORDER_TOLERANCE : ORDER_STRENGTH;
  let progress = true;
  while (save.talent.points > 0 && progress) {
    progress = false;
    for (let i = 0; i < order.length; i++) {
      if (save.talent.points <= 0) break;
      const id = order[i];
      if (talentApi.canUp(save, id).ok) {
        talentApi.up(save, id);
        progress = true;
      }
    }
  }
}

// ---------------------------------------------------------------- 星级与奖励（参数化）

const STAR_CFG = {
  current: { kind: 'abs', threeFear: 25, threeBeats: 12, twoFear: 50 },
  strict: { kind: 'abs', threeFear: 20, threeBeats: 10, twoFear: 40 },
  loose: { kind: 'abs', threeFear: 30, threeBeats: 14, twoFear: 60 },
  // 诊断用：以“胜利时双方恐惧差”为锚，检验是否只有绝对恐惧锚不可达。
  margin: { kind: 'margin', threeMargin: 15, threeBeats: 12, twoMargin: 8 }
};

function starsFor(beats, fear, cfg, margin) {
  if (cfg.kind === 'margin') {
    if (margin >= cfg.threeMargin && beats <= cfg.threeBeats) return 3;
    if (margin >= cfg.twoMargin) return 2;
    return 1;
  }
  if (fear < cfg.threeFear && beats <= cfg.threeBeats) return 3;
  if (fear < cfg.twoFear) return 2;
  return 1;
}

function chapterAllStars(save, chapter) {
  const ids = LEVELS.filter(function (l) { return l.chapter === chapter; }).map(function (l) { return l.id; });
  return ids.every(function (id) { return (save.progress.stars[id] || 0) >= 3; });
}

// 与 src/campaign.recordWin 同构，只把星级阈值参数化。
function recordWin(save, level, info, starCfg) {
  const out = { firstClear: false, stars: 0, points: 0, chapterEnd: false, perfect: false };
  const winStars = starsFor(info.beats, info.fear, starCfg, info.margin || 0);
  out.stars = winStars;
  if (save.progress.cleared.indexOf(level.id) < 0) {
    save.progress.cleared.push(level.id);
    out.firstClear = true;
    out.points += 1;
  }
  const prevStars = save.progress.stars[level.id] || 0;
  if (winStars > prevStars) save.progress.stars[level.id] = winStars;
  const prevBeats = save.progress.bestBeats[level.id] || 0;
  if (!prevBeats || info.beats < prevBeats) save.progress.bestBeats[level.id] = info.beats;

  if (level.index === 5) {
    out.chapterEnd = true;
    const tag = String(level.chapter);
    if (save.progress.chapterReward.indexOf(tag) < 0) {
      save.progress.chapterReward.push(tag);
      out.points += 2;
    }
  }
  if (chapterAllStars(save, level.chapter)) {
    out.perfect = true;
    const tag = level.chapter + ':perfect';
    if (save.progress.chapterReward.indexOf(tag) < 0) {
      save.progress.chapterReward.push(tag);
      out.points += 3;
    }
  }
  save.talent.points += out.points;
  return out;
}

// ---------------------------------------------------------------- 单局

function mixSeed(a, b, c) {
  let h = (a >>> 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (b + 0x85ebca6b), 0xc2b2ae35) >>> 0;
  h = Math.imul(h ^ (c + 0x27d4eb2f), 0x165667b1) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2545f491) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

function runOne(level, decider, seed, save, opts) {
  const mercy = opts.mercy === 'zero' ? 0 : (level.aiMercy || 0);
  const m = matchApi.makeMatch({
    level: level,
    mode: 'pve',
    playerName: '白爪',
    oppName: '黑尾',
    ai: aiApi.createAI(level.ai, level.persona, { mercy: mercy }),
    talent: opts.talentStep > 0 ? makeTalent(save, opts) : null,
    seed: seed
  });
  matchApi.startBeat(m);
  const rng = matchApi.createRng(seed ^ 0x9e3779b9);
  let guard = 0;
  while (!m.outcome && guard < 120) {
    guard++;
    if (m.phase === 'humanWarn') { matchApi.applyHumanEvent(m); continue; }
    if (m.phase === 'select') {
      const obs = matchApi.observation(m, 'A');
      matchApi.submit(m, 'A', decider(obs, rng, level));
      if (m.outcome) break;
      if (m.phase === 'reveal') matchApi.nextBeat(m);
    } else if (m.phase === 'reveal') {
      matchApi.nextBeat(m);
    } else break;
  }
  if (!m.outcome) matchApi.matchTimeout(m);
  const o = m.outcome;
  return {
    win: o.winner === 'A',
    draw: !o.winner && !o.double,
    double: !!o.double,
    detail: o.detail,
    kind: o.kind,
    beats: o.beats,
    fear: m.players.A.fear,
    oppFear: m.players.B.fear,
    margin: m.players.B.fear - m.players.A.fear
  };
}

// ---------------------------------------------------------------- 战役

function emptyLevelStat(level) {
  return {
    id: level.id,
    chapter: level.chapter,
    ai: level.ai,
    persona: level.persona,
    aiMercy: level.aiMercy || 0,
    startGap: level.startGap,
    retreat: level.retreat,
    humans: level.humans,
    noRematch: !!level.noRematch,
    challenge: !!level.challenge,
    attempts: [],
    matches: 0,
    wins: 0,
    voids: 0,
    doubleLoss: 0,
    singleLoss: 0,
    draws: 0,
    star1: 0,
    star2: 0,
    star3: 0,
    winFear: 0,
    winBeats: 0,
    winFears: [],
    winBeatsList: [],
    winMargins: [],
    pointsStart: [],
    spentStart: [],
    unspentStart: [],
    maxConsec: [],
    stuck5: 0,
    grindMatches: 0,
    grindSuccess: 0
  };
}

function simulateCareer(careerIdx, opts) {
  const save = storage.defaultSave();
  save.talent.points = opts.initialPoints;
  const decider = MODELS[opts.model];
  const perLevel = {};
  LEVELS.forEach(function (lv) { perLevel[lv.id] = emptyLevelStat(lv); });

  const career = {
    attempts: 0,
    matches: 0,
    voids: 0,
    doubleLoss: 0,
    singleLoss: 0,
    draws: 0,
    grindMatches: 0,
    grindSuccess: 0,
    talentEarned: 0,
    talentSpent: 0,
    pointsEnd: 0,
    stars3: 0,
    perfectChapters: 0,
    unfinished: 0,
    bottleneck: '',
    bottleneckAttempts: 0,
    details: {}
  };

  function tally(detail) {
    career.details[detail] = (career.details[detail] || 0) + 1;
  }

  LEVELS.forEach(function (level, li) {
    const st = perLevel[level.id];
    st.pointsStart.push(save.talent.points);
    st.spentStart.push(talentApi.spentPoints(save));
    st.unspentStart.push(save.talent.points);

    let attempts = 0;
    let consec = 0;
    let maxConsec = 0;
    let doubleUsed = false;
    let cleared = false;

    while (!cleared && attempts < 400) {
      const seed = mixSeed(opts.seed, careerIdx, li * 1000 + attempts);
      const res = runOne(level, decider, seed, save, opts);
      attempts++;
      career.matches++;
      st.matches++;
      tally(res.kind + '/' + res.detail);

      if (res.win) {
        const rec = recordWin(save, level, { beats: res.beats, fear: res.fear, margin: res.margin }, opts.starCfg);
        st.wins++;
        st.winFear += res.fear;
        st.winBeats += res.beats;
        st.winFears.push(res.fear);
        st.winBeatsList.push(res.beats);
        st.winMargins.push(res.margin);
        if (rec.stars === 3) st.star3++;
        else if (rec.stars === 2) st.star2++;
        else st.star1++;
        career.talentEarned += rec.points;
        if (rec.perfect) career.perfectChapters++;
        allocate(save, opts);
        cleared = true;
      } else if (res.double && !level.noRematch && !doubleUsed) {
        doubleUsed = true;
        st.voids++;
        career.voids++;
      } else {
        consec++;
        if (consec > maxConsec) maxConsec = consec;
        doubleUsed = false;
        if (res.double) { st.doubleLoss++; career.doubleLoss++; }
        else if (res.draw) { st.draws++; career.draws++; }
        else { st.singleLoss++; career.singleLoss++; }
      }
    }

    st.attempts.push(attempts);
    st.maxConsec.push(maxConsec);
    if (maxConsec >= 5) st.stuck5++;
    career.attempts += attempts;
    if (!cleared) career.unfinished++;
    if (attempts > career.bottleneckAttempts) {
      career.bottleneckAttempts = attempts;
      career.bottleneck = level.id;
    }

    if (opts.grindCap > 0 && cleared) {
      let stars = save.progress.stars[level.id] || 0;
      let tries = 0;
      while (stars < 3 && tries < opts.grindCap) {
        tries++;
        const seed = mixSeed(opts.seed ^ 0x5bd1e995, careerIdx, li * 1000 + 700 + tries);
        const res = runOne(level, decider, seed, save, opts);
        st.grindMatches++;
        career.grindMatches++;
        career.matches++;
        tally(res.kind + '/' + res.detail);
        if (res.win) {
          recordWin(save, level, { beats: res.beats, fear: res.fear, margin: res.margin }, opts.starCfg);
          allocate(save, opts);
          stars = save.progress.stars[level.id] || 0;
        }
      }
      if ((save.progress.stars[level.id] || 0) >= 3) {
        st.grindSuccess++;
        career.grindSuccess++;
      }
    }
  });

  career.talentSpent = talentApi.spentPoints(save);
  career.pointsEnd = save.talent.points;
  career.stars3 = LEVELS.filter(function (l) { return (save.progress.stars[l.id] || 0) >= 3; }).length;
  return { perLevel: perLevel, career: career };
}

// ---------------------------------------------------------------- 统计

function mean(a) {
  if (!a.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return s / a.length;
}

function quantile(a, q) {
  if (!a.length) return 0;
  const b = a.slice().sort(function (x, y) { return x - y; });
  const i = Math.min(b.length - 1, Math.max(0, Math.ceil(q * b.length) - 1));
  return b[i];
}

function pct(x, d) { return (x * 100).toFixed(d === undefined ? 1 : d); }

function aggregateOpts(opts) {
  const levelIds = LEVELS.map(function (l) { return l.id; });
  const perLevel = {};
  LEVELS.forEach(function (lv) { perLevel[lv.id] = emptyLevelStat(lv); });
  const careerTotals = { attempts: [], matches: [], voids: [], doubleLoss: [], singleLoss: [], draws: [], grindMatches: [] };
  const bottlenecks = {};
  const detailTotals = {};
  function tallyAll(details) {
    for (const k in details) detailTotals[k] = (detailTotals[k] || 0) + details[k];
  }
  let perfectChapters = 0;
  let stars3 = 0;
  let pointsEnd = 0;
  let earned = 0;
  let spent = 0;
  let unfinished = 0;

  for (let c = 0; c < opts.careers; c++) {
    const res = simulateCareer(c, opts);
    LEVELS.forEach(function (lv) {
      const src = res.perLevel[lv.id];
      const dst = perLevel[lv.id];
      dst.attempts.push(src.attempts[0]);
      dst.matches += src.matches;
      dst.wins += src.wins;
      dst.voids += src.voids;
      dst.doubleLoss += src.doubleLoss;
      dst.singleLoss += src.singleLoss;
      dst.draws += src.draws;
      dst.star1 += src.star1;
      dst.star2 += src.star2;
      dst.star3 += src.star3;
      dst.winFear += src.winFear;
      dst.winBeats += src.winBeats;
      for (let i = 0; i < src.winFears.length; i++) dst.winFears.push(src.winFears[i]);
      for (let i = 0; i < src.winBeatsList.length; i++) dst.winBeatsList.push(src.winBeatsList[i]);
      for (let i = 0; i < src.winMargins.length; i++) dst.winMargins.push(src.winMargins[i]);
      dst.pointsStart.push(src.pointsStart[0]);
      dst.spentStart.push(src.spentStart[0]);
      dst.unspentStart.push(src.unspentStart[0]);
      dst.maxConsec.push(src.maxConsec[0]);
      if (src.maxConsec[0] >= 5) dst.stuck5++;
      dst.grindMatches += src.grindMatches;
      dst.grindSuccess += src.grindSuccess;
    });
    const cr = res.career;
    careerTotals.attempts.push(cr.attempts);
    careerTotals.matches.push(cr.matches);
    careerTotals.voids.push(cr.voids);
    careerTotals.doubleLoss.push(cr.doubleLoss);
    careerTotals.singleLoss.push(cr.singleLoss);
    careerTotals.draws.push(cr.draws);
    careerTotals.grindMatches.push(cr.grindMatches);
    perfectChapters += cr.perfectChapters;
    stars3 += cr.stars3;
    pointsEnd += cr.pointsEnd;
    earned += cr.talentEarned;
    spent += cr.talentSpent;
    unfinished += cr.unfinished;
    tallyAll(cr.details);
    if (cr.bottleneck) bottlenecks[cr.bottleneck] = (bottlenecks[cr.bottleneck] || 0) + 1;
  }

  const rows = LEVELS.map(function (lv) {
    const s = perLevel[lv.id];
    const n = opts.careers;
    return {
      id: lv.id,
      chapter: lv.chapter,
      ai: lv.ai,
      persona: lv.persona,
      aiMercy: lv.aiMercy || 0,
      startGap: lv.startGap,
      retreat: lv.retreat,
      humans: lv.humans,
      noRematch: !!lv.noRematch,
      challenge: !!lv.challenge,
      matches: s.matches,
      attemptsMean: mean(s.attempts),
      attemptsP50: quantile(s.attempts, 0.5),
      attemptsP90: quantile(s.attempts, 0.9),
      attemptsMax: s.attempts.reduce(function (a, b) { return Math.max(a, b); }, 0),
      winRate: s.matches ? s.wins / s.matches : 0,
      voidRate: s.matches ? s.voids / s.matches : 0,
      doubleLossRate: s.matches ? s.doubleLoss / s.matches : 0,
      singleLossRate: s.matches ? s.singleLoss / s.matches : 0,
      drawRate: s.matches ? s.draws / s.matches : 0,
      star1Rate: s.wins ? s.star1 / s.wins : 0,
      star2Rate: s.wins ? s.star2 / s.wins : 0,
      star3Rate: s.wins ? s.star3 / s.wins : 0,
      winFear: s.wins ? s.winFear / s.wins : 0,
      winBeats: s.wins ? s.winBeats / s.wins : 0,
      winFearP10: quantile(s.winFears, 0.1),
      winFearP50: quantile(s.winFears, 0.5),
      winFearP90: quantile(s.winFears, 0.9),
      winBeatsP90: quantile(s.winBeatsList, 0.9),
      winMarginMean: mean(s.winMargins),
      winMarginP10: quantile(s.winMargins, 0.1),
      pointsStartMean: mean(s.pointsStart),
      spentStartMean: mean(s.spentStart),
      maxConsecMean: mean(s.maxConsec),
      stuck5Rate: s.stuck5 / n,
      grindMatchesMean: mean([s.grindMatches / n]),
      grindSuccessRate: s.grindSuccess / n
    };
  });

  return {
    meta: {
      seed: opts.seed,
      careers: opts.careers,
      model: opts.model,
      talentStep: opts.talentStep,
      alloc: opts.alloc,
      defenseMode: opts.defenseMode,
      initialPoints: opts.initialPoints,
      mercy: opts.mercy,
      starMode: opts.starMode,
      grindCap: opts.grindCap
    },
    rows: rows,
    totals: {
      attemptsMean: mean(careerTotals.attempts),
      attemptsP50: quantile(careerTotals.attempts, 0.5),
      attemptsP90: quantile(careerTotals.attempts, 0.9),
      attemptsP99: quantile(careerTotals.attempts, 0.99),
      matchesMean: mean(careerTotals.matches),
      voidsMean: mean(careerTotals.voids),
      doubleLossMean: mean(careerTotals.doubleLoss),
      singleLossMean: mean(careerTotals.singleLoss),
      drawsMean: mean(careerTotals.draws),
      grindMatchesMean: mean(careerTotals.grindMatches),
      stars3Mean: stars3 / opts.careers,
      perfectChapterRate: perfectChapters / opts.careers,
      pointsEndMean: pointsEnd / opts.careers,
      earnedMean: earned / opts.careers,
      spentMean: spent / opts.careers,
      unfinished: unfinished,
      details: detailTotals,
      bottlenecks: bottlenecks
    }
  };
}

function makeOpts(over) {
  return Object.assign({
    seed: SEED,
    careers: CAREERS,
    model: 'v11',
    talentStep: 0.02,
    alloc: 'strength',
    defenseMode: 'asis',
    initialPoints: 3,
    mercy: 'asis',
    starMode: 'current',
    starCfg: STAR_CFG.current,
    grindCap: 0
  }, over || {});
}

// ---------------------------------------------------------------- 输出

function rowLine(r) {
  return '| ' + r.id +
    ' | ' + r.ai + ' | ' + r.persona +
    ' | ' + pct(r.winRate) + '%' +
    ' | ' + r.attemptsMean.toFixed(2) +
    ' | ' + r.attemptsP90 +
    ' | ' + pct(r.voidRate) + '%' +
    ' | ' + pct(r.doubleLossRate) + '%' +
    ' | ' + pct(r.drawRate) + '%' +
    ' | ' + pct(r.star3Rate) + '%' +
    ' | ' + pct(r.star2Rate) + '%' +
    ' | ' + pct(r.star1Rate) + '%' +
    ' | ' + r.winFear.toFixed(1) +
    ' | ' + r.winBeats.toFixed(1) +
    ' | ' + r.pointsStartMean.toFixed(1) +
    ' | ' + r.spentStartMean.toFixed(1) +
    ' | ' + r.maxConsecMean.toFixed(2) +
    ' | ' + pct(r.stuck5Rate) + '% |';
}

function printResult(title, agg) {
  console.log('');
  console.log('## ' + title);
  console.log('');
  console.log('| 关卡 | AI | 人格 | 单次胜率 | 平均尝试 | P90尝试 | 双输作废 | 第二次双输负 | 平局 | 3★ | 2★ | 1★ | 胜利恐惧 | 胜利拍数 | 关前点数 | 关前已花 | 最大连败 | ≥5连败 |');
  console.log('|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  agg.rows.forEach(function (r) { console.log(rowLine(r)); });
  const t = agg.totals;
  console.log('');
  console.log('战役总尝试 平均 ' + t.attemptsMean.toFixed(1) + ' / P50 ' + t.attemptsP50 + ' / P90 ' + t.attemptsP90 + ' / P99 ' + t.attemptsP99 +
    '；双输作废 ' + t.voidsMean.toFixed(1) + '；第二次双输负 ' + t.doubleLossMean.toFixed(2) +
    '；平局 ' + t.drawsMean.toFixed(2) + '；总对局 ' + t.matchesMean.toFixed(1) +
    '；终局 3★ 关数 ' + t.stars3Mean.toFixed(2) + '/20；满星章 ' + pct(t.perfectChapterRate) +
    '；天赋点 获得 ' + t.earnedMean.toFixed(1) + ' 已花 ' + t.spentMean.toFixed(1) + ' 余 ' + t.pointsEndMean.toFixed(1) +
    '；未完成 ' + t.unfinished);
  console.log('最卡关卡分布：' + JSON.stringify(t.bottlenecks));
}

// 独立逐关校验：与 research/v11-calibrate.js 完全相同的种子与打法，用于确认复现一致。
function validatePerLevel(trials) {
  return LEVELS.map(function (level, li) {
    let win = 0, lose = 0, draw = 0, dbl = 0, beats = 0, fear = 0;
    const save = storage.defaultSave();
    save.talent.points = 0;
    for (let i = 0; i < trials; i++) {
      const seed = (SEED + li * 100003 + i * 7919) >>> 0;
      // 直接复用 v11 的决策函数与空天赋
      const m = matchApi.makeMatch({
        level: level,
        mode: 'pve',
        playerName: '白爪',
        oppName: '黑尾',
        ai: aiApi.createAI(level.ai, level.persona, { mercy: level.aiMercy || 0 }),
        seed: seed
      });
      matchApi.startBeat(m);
      const rng = matchApi.createRng(seed ^ 0x9e3779b9);
      let guard = 0;
      while (!m.outcome && guard < 80) {
        guard++;
        if (m.phase === 'humanWarn') { matchApi.applyHumanEvent(m); continue; }
        if (m.phase === 'select') {
          const obs = matchApi.observation(m, 'A');
          matchApi.submit(m, 'A', decideV11(obs, rng, level));
          if (m.outcome) break;
          if (m.phase === 'reveal') matchApi.nextBeat(m);
        } else if (m.phase === 'reveal') {
          matchApi.nextBeat(m);
        } else break;
      }
      if (!m.outcome) matchApi.matchTimeout(m);
      if (m.outcome.double) dbl++;
      if (m.outcome.winner === 'A') win++;
      else if (m.outcome.winner === 'B') lose++;
      else if (!m.outcome.double) draw++;
      beats += m.outcome.beats;
      fear += m.players.A.fear;
    }
    return {
      id: level.id, win: win / trials, lose: lose / trials, draw: draw / trials,
      double: dbl / trials, avgBeats: beats / trials, avgFear: fear / trials
    };
  });
}

// ---------------------------------------------------------------- 主流程

const base = aggregateOpts(makeOpts());
const baseS = aggregateOpts(makeOpts({ careers: SENS_CAREERS }));
const noTalent = aggregateOpts(makeOpts({ talentStep: 0, alloc: 'none', careers: SENS_CAREERS }));
const skilled = aggregateOpts(makeOpts({ model: 'gum', careers: SENS_CAREERS }));
const reader = aggregateOpts(makeOpts({ model: 'reader', careers: SENS_CAREERS }));
const grind = aggregateOpts(makeOpts({ grindCap: 10, careers: SENS_CAREERS }));
const mercyZero = aggregateOpts(makeOpts({ mercy: 'zero', careers: SENS_CAREERS }));
const init0 = aggregateOpts(makeOpts({ initialPoints: 0, careers: SENS_CAREERS }));
const init10 = aggregateOpts(makeOpts({ initialPoints: 10, careers: SENS_CAREERS }));
const step1 = aggregateOpts(makeOpts({ talentStep: 0.01, careers: SENS_CAREERS }));
const step4 = aggregateOpts(makeOpts({ talentStep: 0.04, careers: SENS_CAREERS }));
const starStrict = aggregateOpts(makeOpts({ starMode: 'strict', starCfg: STAR_CFG.strict, careers: SENS_CAREERS }));
const starLoose = aggregateOpts(makeOpts({ starMode: 'loose', starCfg: STAR_CFG.loose, careers: SENS_CAREERS }));
const starMargin = aggregateOpts(makeOpts({ starMode: 'margin', starCfg: STAR_CFG.margin, careers: SENS_CAREERS }));
const tolAsis = aggregateOpts(makeOpts({ alloc: 'tolerance', careers: SENS_CAREERS }));
const tolInvert = aggregateOpts(makeOpts({ alloc: 'tolerance', defenseMode: 'invert', careers: SENS_CAREERS }));

const validation = validatePerLevel(1000);

const out = {
  meta: {
    date: '2026-12-14',
    seed: SEED,
    careersBase: CAREERS,
    careersSens: SENS_CAREERS,
    note: '研究侧脚本；不改规则与数值。天赋乘区与 src/talent 同构，星级阈值参数化。'
  },
  validation: validation,
  base: base,
  noTalent: noTalent,
  skilled: skilled,
  reader: reader,
  grind: grind,
  mercyZero: mercyZero,
  init0: init0,
  init10: init10,
  step1: step1,
  step4: step4,
  starStrict: starStrict,
  starLoose: starLoose,
  starMargin: starMargin,
  toleranceAsis: tolAsis,
  toleranceInvert: tolInvert
};

if (OUT) {
  const fs = require('fs');
  const path = require('path');
  const dir = path.dirname(OUT);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.error('wrote ' + OUT);
}

if (AS_JSON) {
  console.log(JSON.stringify(out, null, 2));
} else {
  console.log('端到端 PvE 战役模拟（model=' + base.meta.model + ', careers=' + CAREERS + ', 敏感性 ' + SENS_CAREERS + ', seed=' + SEED + '）');
  console.log('');
  console.log('独立逐关校验（与 v11-calibrate 同种子，1000 局/关）：');
  console.log('| 关卡 | 胜率 | 负率 | 平 | 双输 | 平均拍 |');
  console.log('|---|---:|---:|---:|---:|---:|');
  validation.forEach(function (r) {
    console.log('| ' + r.id + ' | ' + pct(r.win) + '% | ' + pct(r.lose) + '% | ' + pct(r.draw) + '% | ' + pct(r.double) + '% | ' + r.avgBeats.toFixed(1) + ' |');
  });

  printResult('A 基准战役（v11 打法 + 天赋 +2%/级 + 初始 3 点 + 首通即走）', base);
  printResult('B 无天赋（0 点、不加点）', noTalent);
  printResult('C 会用糖（糖阈值 62、90% 嚼，其余同 v11）', skilled);
  printResult('C2 会读招（50% 相克上一拍＋守对方上一拍部位，糖同 v11）', reader);
  printResult('D 刷星玩家（每关重打至 3★，上限 10 次）', grind);
  printResult('E 关掉 aiMercy（全部 0）', mercyZero);
  printResult('F 初始天赋点 0', init0);
  printResult('G 初始天赋点 10', init10);
  printResult('H 天赋 +1%/级', step1);
  printResult('I 天赋 +4%/级', step4);
  printResult('J 星级阈值收紧（3★ <20 恐惧且 ≤10 拍；2★ <40）', starStrict);
  printResult('K 星级阈值放宽（3★ <30 恐惧且 ≤14 拍；2★ <60）', starLoose);
  printResult('K2 星级改以“恐惧差”为锚（诊断：3★ 差值≥15 且 ≤12 拍；2★ 差值≥8）', starMargin);
  printResult('L 容错优先加点（现状乘区：容错=受伤更大）', tolAsis);
  printResult('M 容错优先加点（对照：容错=减伤）', tolInvert);

  // 敏感性汇总
  console.log('');
  console.log('## 敏感性汇总（逐关单次胜率 %，S=敏感性样本）');
  const scen = [
    ['A 基准', baseS], ['B 无天赋', noTalent], ['C 会用糖', skilled], ['C2 会读招', reader], ['E 无犹豫', mercyZero],
    ['H +1%', step1], ['I +4%', step4], ['L 容错(现状)', tolAsis], ['M 容错(减伤)', tolInvert]
  ];
  console.log('| 关卡 | ' + scen.map(function (s) { return s[0]; }).join(' | ') + ' |');
  console.log('|---|' + scen.map(function () { return '---:'; }).join('|') + '|');
  LEVELS.forEach(function (lv, i) {
    console.log('| ' + lv.id + ' | ' + scen.map(function (s) { return pct(s[1].rows[i].winRate); }).join(' | ') + ' |');
  });
  console.log('| 战役总尝试 | ' + scen.map(function (s) { return s[1].totals.attemptsMean.toFixed(1); }).join(' | ') + ' |');
  console.log('');
  console.log('## 星级/奖励敏感性（每关首通星级分布，S=敏感性样本）');
  console.log('| 方案 | 3★关数均值 | 满星章率 | 3★占比 | 2★占比 | 1★占比 |');
  console.log('|---|---:|---:|---:|---:|---:|---:|');
  [['现状 25/12/50', baseS], ['收紧 20/10/40', starStrict], ['放宽 30/14/60', starLoose], ['差值锚 ≥15/≥8', starMargin], ['刷星至3★', grind]].forEach(function (pair) {
    const a = pair[1];
    let s1 = 0, s2 = 0, s3 = 0;
    a.rows.forEach(function (r) { s1 += r.star1Rate; s2 += r.star2Rate; s3 += r.star3Rate; });
    const n = a.rows.length;
    console.log('| ' + pair[0] + ' | ' + a.totals.stars3Mean.toFixed(2) + ' | ' + pct(a.totals.perfectChapterRate) + '% | ' +
      pct(s3 / n) + '% | ' + pct(s2 / n) + '% | ' + pct(s1 / n) + '% |');
  });
  console.log('');
  console.log('## 胜利时的己方恐惧分布（基准，说明星级阈值可达性）');
  console.log('| 关卡 | 胜率 | 恐惧P10 | 恐惧P50 | 恐惧P90 | 拍数P90 | 恐惧差均值 | 恐惧差P10 |');
  console.log('|---|---:|---:|---:|---:|---:|---:|---:|');
  base.rows.forEach(function (r) {
    console.log('| ' + r.id + ' | ' + pct(r.winRate) + '% | ' + r.winFearP10.toFixed(0) + ' | ' +
      r.winFearP50.toFixed(0) + ' | ' + r.winFearP90.toFixed(0) + ' | ' + r.winBeatsP90.toFixed(0) + ' | ' +
      r.winMarginMean.toFixed(1) + ' | ' + r.winMarginP10.toFixed(0) + ' |');
  });
  console.log('');
  console.log('## 结局明细（基准，场均次数）');
  const dt = base.totals.details;
  console.log(JSON.stringify(dt));
  console.log('');
  console.log('## 战役成本对比');
  console.log('| 方案 | 总尝试均值 | P90 | 双输作废 | 第二个双输负 | 平局 | 总对局 | 终局点数 |');
  console.log('|---|---:|---:|---:|---:|---:|---:|---:|');
  [
    ['A 基准', baseS], ['B 无天赋', noTalent], ['C 会用糖', skilled], ['C2 会读招', reader], ['D 刷星', grind],
    ['E 无犹豫', mercyZero], ['F 初始0', init0], ['G 初始10', init10],
    ['H +1%', step1], ['I +4%', step4], ['L 容错(现状)', tolAsis], ['M 容错(减伤)', tolInvert]
  ].forEach(function (pair) {
    const t = pair[1].totals;
    console.log('| ' + pair[0] + ' | ' + t.attemptsMean.toFixed(1) + ' | ' + t.attemptsP90 + ' | ' +
      t.voidsMean.toFixed(1) + ' | ' + t.doubleLossMean.toFixed(2) + ' | ' + t.drawsMean.toFixed(2) + ' | ' +
      t.matchesMean.toFixed(1) + ' | ' + t.pointsEndMean.toFixed(1) + ' |');
  });
}

if (MD_OUT) {
  const fs = require('fs');
  const path = require('path');
  const dir = path.dirname(MD_OUT);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const lines = [];
  lines.push('# 端到端 PvE 战役模拟原始表');
  lines.push('');
  lines.push('> 由 `research/campaign-e2e.js` 生成，日期 2026-12-14，seed=' + SEED +
    '，基准 careers=' + CAREERS + '，敏感性 careers=' + SENS_CAREERS + '。');
  lines.push('');
  [['A 基准', base], ['B 无天赋', noTalent], ['C 会用糖', skilled], ['C2 会读招', reader], ['D 刷星', grind],
    ['E 无犹豫', mercyZero], ['F 初始0', init0], ['G 初始10', init10],
    ['H +1%', step1], ['I +4%', step4], ['J 收紧', starStrict], ['K 放宽', starLoose],
    ['K2 差值锚', starMargin],
    ['L 容错(现状)', tolAsis], ['M 容错(减伤)', tolInvert]].forEach(function (pair) {
    lines.push('## ' + pair[0]);
    lines.push('');
    lines.push('| 关卡 | AI | 人格 | 胜率 | 平均尝试 | P90 | 双输作废 | 第二次双输 | 平局 | 3★ | 2★ | 1★ | 胜利恐惧 | 拍数 | 关前点 | 已花 | 连败 | ≥5连败 |');
    lines.push('|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
    pair[1].rows.forEach(function (r) { lines.push(rowLine(r)); });
    const t = pair[1].totals;
    lines.push('');
    lines.push('总尝试 ' + t.attemptsMean.toFixed(1) + '（P50 ' + t.attemptsP50 + ' / P90 ' + t.attemptsP90 + ' / P99 ' + t.attemptsP99 +
      '）；双输作废 ' + t.voidsMean.toFixed(1) + '；第二次双输负 ' + t.doubleLossMean.toFixed(2) +
      '；平局 ' + t.drawsMean.toFixed(2) + '；总对局 ' + t.matchesMean.toFixed(1) +
      '；终局 3★ ' + t.stars3Mean.toFixed(2) + '/20；满星章率 ' + pct(t.perfectChapterRate) +
      '；点数获得 ' + t.earnedMean.toFixed(1) + ' / 花费 ' + t.spentMean.toFixed(1) + ' / 余 ' + t.pointsEndMean.toFixed(1) +
      '；最卡关卡 ' + JSON.stringify(t.bottlenecks));
    lines.push('');
  });
  fs.writeFileSync(MD_OUT, lines.join('\n'));
  console.error('wrote ' + MD_OUT);
}
