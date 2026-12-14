/* 核心结案 QA：容错符号、恐惧差星级、1-1 连败、双输路线、全通尝试与 V11 星级复跑。
 *
 * 口径：
 * - 玩家策略与 research/v11-calibrate.js 完全共用 research/player-policy.js；
 * - 每关独立对局使用固定种子 seed + levelIndex*100003 + trial*7919；
 * - 战役模拟从 1-1 打到 4-5，失败/双输重试；双输首局作废、第二次判负，3-5/4-5 不重赛；
 * - 容错 build：每次胜利后把可用点数全部投到已解锁的容错节点（每项上限 5）；
 * - 基准 build：不点天赋，点数保留；
 * - --buggy-talent 用旧符号（1+0.02×级）跑同一 build，仅用于修复前后对照。
 *
 * 用法：
 *   node research/core-qa.js --trials=1000 --campaigns=1200
 *   node research/core-qa.js --mode=first --trials=1000
 *   node research/core-qa.js --mode=stars --trials=1000
 *   node research/core-qa.js --mode=talent --campaigns=1200
 *   node research/core-qa.js --mode=campaign --campaigns=1200
 *   node research/core-qa.js --json
 */
'use strict';

const matchApi = require('../src/match.js');
const aiApi = require('../src/ai.js');
const levelsData = require('../data/levels.js');
const campaign = require('../src/campaign.js');
const talent = require('../src/talent.js');
const storage = require('../src/storage.js');
const playerPolicy = require('./player-policy.js');

function arg(name, fallback) {
  const hit = process.argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0];
  return hit ? hit.split('=')[1] : fallback;
}

const MODE = arg('mode', 'all');
const TRIALS = Math.max(20, parseInt(arg('trials', '1000'), 10) || 1000);
const CAMPAIGNS = Math.max(20, parseInt(arg('campaigns', '1200'), 10) || 1200);
const SEED = parseInt(arg('seed', '20261214'), 10) || 20261214;
const BUGGY = process.argv.indexOf('--buggy-talent') >= 0;
const AS_JSON = process.argv.indexOf('--json') >= 0;

function pct(v) { return v.toFixed(1); }

function playGame(level, save, seed, opts) {
  const talentObj = save ? makeTalent(save, !!(opts && opts.buggyTalent)) : null;
  const m = matchApi.makeMatch({
    level: level,
    mode: 'pve',
    playerName: '白爪',
    oppName: '黑尾',
    ai: aiApi.createAI(level.ai, level.persona, { mercy: level.aiMercy || 0, combo: !!level.combo }),
    talent: talentObj,
    seed: seed
  });
  matchApi.startBeat(m);
  const rng = matchApi.createRng(seed ^ 0x9e3779b9);
  let guard = 0;
  while (!m.outcome && guard < 80) {
    guard++;
    if (m.phase === 'humanWarn') {
      matchApi.applyHumanEvent(m);
      continue;
    }
    if (m.phase === 'select') {
      const obs = matchApi.observation(m, 'A');
      matchApi.submit(m, 'A', playerPolicy.playerDecision(obs, rng, level));
      if (m.outcome) break;
      if (m.phase === 'reveal') matchApi.nextBeat(m);
    } else if (m.phase === 'reveal') {
      matchApi.nextBeat(m);
    } else {
      break;
    }
  }
  if (!m.outcome) throw new Error('no outcome: ' + level.id + ' phase=' + m.phase);
  return m;
}

function makeTalent(save, buggy) {
  const t = talent.createForPlayer(save);
  if (!buggy) return t;
  const fixed = t.defendMult;
  t.defendMult = function (side, part) {
    if (side !== 'A') return 1;
    return 2 - fixed(side, part);
  };
  return t;
}

function oldStars(beats, fear) {
  if (fear < 25 && beats <= 12) return 3;
  if (fear < 50) return 2;
  return 1;
}

function spendTolerance(save) {
  const toleranceIds = talent.NODES.filter(function (n) { return n.kind === 'tolerance'; })
    .map(function (n) { return n.id; });
  let guard = 0;
  while (save.talent.points > 0 && guard < 100) {
    guard++;
    let target = null;
    let best = 99;
    for (let i = 0; i < toleranceIds.length; i++) {
      const id = toleranceIds[i];
      const node = talent.nodeById(id);
      if (!talent.groupUnlocked(save, node.part)) continue;
      const lv = talent.levelOf(save, id);
      if (lv >= talent.MAX_NODE_LEVEL) continue;
      if (lv < best) { best = lv; target = id; }
    }
    if (!target) break;
    const r = talent.up(save, target);
    if (!r.ok) break;
  }
}

function spendStrength(save) {
  const strengthIds = talent.NODES.filter(function (n) { return n.kind === 'strength'; })
    .map(function (n) { return n.id; });
  let guard = 0;
  while (save.talent.points > 0 && guard < 100) {
    guard++;
    let target = null;
    let best = 99;
    for (let i = 0; i < strengthIds.length; i++) {
      const id = strengthIds[i];
      const node = talent.nodeById(id);
      if (!talent.groupUnlocked(save, node.part)) continue;
      const lv = talent.levelOf(save, id);
      if (lv >= talent.MAX_NODE_LEVEL) continue;
      if (lv < best) { best = lv; target = id; }
    }
    if (!target) break;
    const r = talent.up(save, target);
    if (!r.ok) break;
  }
}

function talentBuild(kind) {
  const save = { progress: { cleared: ['1-1'] }, talent: { points: 5, nodes: {} } };
  const id = kind === 'strength' ? 'face_press' : 'face_skin';
  for (let i = 0; i < 5; i++) talent.up(save, id);
  return talent.createForPlayer(save);
}

// 单次贴脸、未守脸：验证强度是增伤、容错是减伤（只读构造，不写存档）。
function probeFaceHit(talentObj, defendMode) {
  const level = {
    id: 'probe', title: 'probe', actions: ['face', 'roar', 'gaze', 'spine', 'advance', 'retreat'],
    guardParts: [], gum: false, startGap: 2, retreat: 2, humans: 0
  };
  const m = matchApi.makeMatch({
    level: level, mode: 'pve', playerName: '白爪', oppName: '黑尾', seed: 1,
    talent: talentObj
  });
  matchApi.startBeat(m);
  if (!defendMode) {
    matchApi.submit(m, 'B', { action: 'stand', guard: [], gum: false, faceTarget: 'face', gazeTarget: 'throat' });
    const before = m.players.B.fear;
    matchApi.submit(m, 'A', { action: 'face', guard: [], gum: false, faceTarget: 'throat', gazeTarget: 'throat' });
    return Math.round((m.players.B.fear - before) * 10) / 10;
  }
  matchApi.submit(m, 'A', { action: 'stand', guard: [], gum: false, faceTarget: 'face', gazeTarget: 'throat' });
  const before = m.players.A.fear;
  matchApi.submit(m, 'B', { action: 'face', guard: [], gum: false, faceTarget: 'face', gazeTarget: 'throat' });
  return Math.round((m.players.A.fear - before) * 10) / 10;
}

function runTalentProbe() {
  return {
    base: probeFaceHit(null, false),
    strength: probeFaceHit(talentBuild('strength'), false),
    tolerance: probeFaceHit(talentBuild('tolerance'), true)
  };
}

/* ---------- 1-1 连续 1000 局 ---------- */

function runFirst() {
  const level = levelsData.byId('1-1');
  let win = 0;
  let lose = 0;
  let draw = 0;
  let double = 0;
  let contact = 0;
  let eye = 0;
  let fearDouble = 0;
  let nonWinStreak = 0;
  let lossStreak = 0;
  let maxNonWin = 0;
  let maxLoss = 0;
  let runs5 = 0;
  let lossRuns5 = 0;
  let gamesIn5 = 0;
  for (let i = 0; i < TRIALS; i++) {
    const seed = (SEED + i * 7919) >>> 0;
    const m = playGame(level, null, seed, {});
    const o = m.outcome;
    if (o.winner === 'A') { win++; nonWinStreak = 0; lossStreak = 0; }
    else {
      nonWinStreak++;
      if (o.winner === 'B') lose++;
      else if (o.double) double++;
      else draw++;
      if (o.winner === 'B') lossStreak++;
      else lossStreak = 0;
      if (nonWinStreak === 5) runs5++;
      if (lossStreak === 5) lossRuns5++;
      if (nonWinStreak >= 5) gamesIn5++;
    }
    if (o.detail === 'contact') contact++;
    if (o.detail === 'eye') eye++;
    if (o.detail === 'double_fear') fearDouble++;
    if (nonWinStreak > maxNonWin) maxNonWin = nonWinStreak;
    if (lossStreak > maxLoss) maxLoss = lossStreak;
  }
  return {
    trials: TRIALS,
    win: win / TRIALS * 100,
    lose: lose / TRIALS * 100,
    draw: draw / TRIALS * 100,
    double: double / TRIALS * 100,
    contact: contact,
    eye: eye,
    fearDouble: fearDouble,
    maxNonWinStreak: maxNonWin,
    maxLossStreak: maxLoss,
    runs5: runs5,
    lossRuns5: lossRuns5,
    gamesIn5: gamesIn5
  };
}

/* ---------- 逐关星级分布 ---------- */

function runStars() {
  const rows = [];
  const totalNew = { 3: 0, 2: 0, 1: 0 };
  const totalOld = { 3: 0, 2: 0, 1: 0 };
  for (let li = 0; li < levelsData.LEVELS.length; li++) {
    const level = levelsData.LEVELS[li];
    let win = 0;
    let double = 0;
    let diffSum = 0;
    const newStars = { 3: 0, 2: 0, 1: 0 };
    const old = { 3: 0, 2: 0, 1: 0 };
    for (let i = 0; i < TRIALS; i++) {
      const seed = (SEED + li * 100003 + i * 7919) >>> 0;
      const m = playGame(level, null, seed, {});
      const o = m.outcome;
      if (o.winner !== 'A') { if (o.double) double++; continue; }
      win++;
      const my = m.players.A.fear;
      const opp = m.players.B.fear;
      diffSum += opp - my;
      const s = campaign.starsForWin(o.beats, my, opp, level.id);
      newStars[s]++;
      totalNew[s]++;
      const so = oldStars(o.beats, my);
      old[so]++;
      totalOld[so]++;
    }
    rows.push({
      id: level.id,
      trials: TRIALS,
      win: win / TRIALS * 100,
      double: double / TRIALS * 100,
      avgDiff: win ? diffSum / win : 0,
      new3: win ? newStars[3] / win * 100 : 0,
      new2: win ? newStars[2] / win * 100 : 0,
      new1: win ? newStars[1] / win * 100 : 0,
      old3: win ? old[3] / win * 100 : 0,
      old2: win ? old[2] / win * 100 : 0,
      old1: win ? old[1] / win * 100 : 0
    });
  }
  const wins = totalNew[3] + totalNew[2] + totalNew[1];
  const oldWins = totalOld[3] + totalOld[2] + totalOld[1];
  return {
    rows: rows,
    wins: wins,
    newDist: { 3: totalNew[3] / wins * 100, 2: totalNew[2] / wins * 100, 1: totalNew[1] / wins * 100 },
    oldDist: { 3: totalOld[3] / oldWins * 100, 2: totalOld[2] / oldWins * 100, 1: totalOld[1] / oldWins * 100 }
  };
}

/* ---------- 战役：尝试数、容错 build、双输路线、满星章 ---------- */

function runCampaigns(opts) {
  const campaigns = opts.campaigns;
  const build = opts.build;
  const buggy = !!opts.buggy;
  const replayBudget = opts.replayBudget || 0;
  const attempts = [];
  const outcomeCounts = {};
  const starCounts = { 3: 0, 2: 0, 1: 0 };
  let wins = 0;
  let totalFullChapters = 0;
  let totalChapters = 0;
  let chapters12 = 0;
  let chapters13 = 0;
  let campaignsWithFull = 0;
  let full60 = 0;
  let total48 = 0;
  let totalStarsSum = 0;
  const totalStarsValues = [];
  let totalStarBonus = 0;
  for (let c = 0; c < campaigns; c++) {
    const save = storage.defaultSave();
    let games = 0;
    for (let li = 0; li < levelsData.LEVELS.length; li++) {
      const level = levelsData.LEVELS[li];
      let doubleUsed = false;
      let attempt = 0;
      let cleared = false;
      while (!cleared) {
        attempt++;
        games++;
        if (attempt > 400) throw new Error('level stuck: ' + level.id + ' campaign=' + c);
        const seed = (SEED + c * 1000003 + li * 10007 + attempt * 7919) >>> 0;
        const m = playGame(level, save, seed, { buggyTalent: buggy });
        const o = m.outcome;
        const key = o.double ? o.detail : (o.kind === 'timeout' ? 'timeout' : 'single');
        outcomeCounts[key] = (outcomeCounts[key] || 0) + 1;
        if (o.winner === 'A') {
          const winStars = campaign.starsForWin(o.beats, m.players.A.fear, m.players.B.fear, level.id);
          starCounts[winStars]++;
          wins++;
          const rec = campaign.recordWin(save, level, {
            beats: o.beats,
            fear: m.players.A.fear,
            oppFear: m.players.B.fear
          });
          if (rec.totalStarBonus) totalStarBonus++;
          if (build === 'tolerance') spendTolerance(save);
          else if (build === 'strength') spendStrength(save);
          cleared = true;
          // 刷星：首次通关后重打，取最佳；budget=0 表示不刷。
          let bestStar = winStars;
          for (let r = 0; r < replayBudget && bestStar < 3; r++) {
            attempt++;
            games++;
            const rs = (SEED + c * 1000003 + li * 10007 + attempt * 7919) >>> 0;
            const rm = playGame(level, save, rs, { buggyTalent: buggy });
            const ro = rm.outcome;
            const rkey = ro.double ? ro.detail : (ro.kind === 'timeout' ? 'timeout' : 'single');
            outcomeCounts[rkey] = (outcomeCounts[rkey] || 0) + 1;
            if (ro.winner !== 'A') continue;
            const s = campaign.starsForWin(ro.beats, rm.players.A.fear, rm.players.B.fear, level.id);
            starCounts[s]++;
            wins++;
            if (s > bestStar) bestStar = s;
            const rrec = campaign.recordWin(save, level, {
              beats: ro.beats,
              fear: rm.players.A.fear,
              oppFear: rm.players.B.fear
            });
            if (rrec.totalStarBonus) totalStarBonus++;
            if (build === 'tolerance') spendTolerance(save);
            else if (build === 'strength') spendStrength(save);
          }
        } else if (o.double && !level.noRematch && !doubleUsed) {
          doubleUsed = true;
        } else {
          doubleUsed = false;
        }
      }
    }
    attempts.push(games);
    let fullHere = 0;
    for (let ch = 1; ch <= 4; ch++) {
      const ids = campaign.chapterLevelIds(ch);
      let stars = 0;
      for (let i = 0; i < ids.length; i++) stars += save.progress.stars[ids[i]] || 0;
      totalChapters++;
      if (stars === 15) { totalFullChapters++; fullHere++; }
      if (stars >= 12) chapters12++;
      if (stars >= 13) chapters13++;
    }
    if (fullHere > 0) campaignsWithFull++;
    const all = campaign.overall(save).stars;
    totalStarsSum += all;
    totalStarsValues.push(all);
    if (all >= 48) total48++;
    if (all === 60) full60++;
  }
  attempts.sort(function (a, b) { return a - b; });
  const pick = function (p) {
    const idx = Math.min(attempts.length - 1, Math.max(0, Math.ceil(attempts.length * p) - 1));
    return attempts[idx];
  };
  let sum = 0;
  for (let i = 0; i < attempts.length; i++) sum += attempts[i];
  const starAt = {};
  for (let t = 44; t <= 56; t++) {
    let n = 0;
    for (let i = 0; i < totalStarsValues.length; i++) if (totalStarsValues[i] >= t) n++;
    starAt[t] = n / campaigns * 100;
  }
  return {
    campaigns: campaigns,
    build: build,
    buggy: buggy,
    replayBudget: replayBudget,
    meanAttempts: sum / campaigns,
    p50: pick(0.5),
    p90: pick(0.9),
    p99: pick(0.99),
    maxAttempts: attempts[attempts.length - 1],
    outcomes: outcomeCounts,
    totalGames: Object.keys(outcomeCounts).reduce(function (s, k) { return s + outcomeCounts[k]; }, 0),
    starDist: {
      3: wins ? starCounts[3] / wins * 100 : 0,
      2: wins ? starCounts[2] / wins * 100 : 0,
      1: wins ? starCounts[1] / wins * 100 : 0
    },
    wins: wins,
    avgStars: totalStarsSum / campaigns,
    fullChapters: totalFullChapters,
    totalChapters: totalChapters,
    fullChapterRate: totalFullChapters / totalChapters * 100,
    chapter12Rate: chapters12 / totalChapters * 100,
    chapter13Rate: chapters13 / totalChapters * 100,
    campaignsWithFullRate: campaignsWithFull / campaigns * 100,
    full60Rate: full60 / campaigns * 100,
    total48Rate: total48 / campaigns * 100,
    starAt: starAt,
    totalStarBonusAwards: totalStarBonus
  };
}

/* ---------- 星级阈值扫参 ---------- */

function runStarSweep() {
  const samples = [];
  let totalWins = 0;
  for (let li = 0; li < levelsData.LEVELS.length; li++) {
    const level = levelsData.LEVELS[li];
    const arr = [];
    for (let i = 0; i < TRIALS; i++) {
      const seed = (SEED + li * 100003 + i * 7919) >>> 0;
      const m = playGame(level, null, seed, {});
      if (m.outcome.winner !== 'A') continue;
      arr.push({ beats: m.outcome.beats, diff: m.players.B.fear - m.players.A.fear });
      totalWins++;
    }
    samples.push({ id: level.id, wins: arr });
  }
  const combos = [];
  [12, 13, 14, 15].forEach(function (t3) {
    [7, 8].forEach(function (t2) {
      [12, 13, 14].forEach(function (b3) {
        const all = { 3: 0, 2: 0, 1: 0 };
        const first = { 3: 0, 2: 0, 1: 0 };
        let firstWins = 0;
        samples.forEach(function (level) {
          const t3eff = level.id === '1-1' ? Math.min(12, t3) : t3;
          level.wins.forEach(function (w) {
            let s;
            if (w.diff >= t3eff && w.beats <= b3) s = 3;
            else if (w.diff >= t2) s = 2;
            else s = 1;
            all[s]++;
            if (level.id === '1-1') {
              firstWins++;
              // 1-1 允许放宽到差 ≥12；拍数沿用当前上限。
              if (w.diff >= Math.min(12, t3) && w.beats <= b3) first[3]++;
            }
          });
        });
        const wins = all[3] + all[2] + all[1];
        const dist = {
          3: all[3] / wins * 100,
          2: all[2] / wins * 100,
          1: all[1] / wins * 100
        };
        const pass = dist[3] >= 20 && dist[3] <= 30 && dist[2] >= 45 && dist[2] <= 55 && dist[1] >= 20 && dist[1] <= 30;
        combos.push({
          t3: t3, t2: t2, b3: b3,
          dist: dist,
          pass: pass,
          first3: firstWins ? first[3] / firstWins * 100 : 0
        });
      });
    });
  });
  return { samples: totalWins, combos: combos };
}

/* ---------- 输出 ---------- */

const out = {};
if (MODE === 'all' || MODE === 'first') out.first = runFirst();
if (MODE === 'all' || MODE === 'stars') out.stars = runStars();
if (MODE === 'sweep') out.sweep = runStarSweep();
if (MODE === 'all' || MODE === 'talent') {
  out.talent = {
    probe: runTalentProbe(),
    baselineFixed: runCampaigns({ campaigns: CAMPAIGNS, build: 'baseline', buggy: false }),
    toleranceFixed: runCampaigns({ campaigns: CAMPAIGNS, build: 'tolerance', buggy: false }),
    strengthFixed: runCampaigns({ campaigns: CAMPAIGNS, build: 'strength', buggy: false }),
    baselineBuggy: runCampaigns({ campaigns: CAMPAIGNS, build: 'baseline', buggy: true }),
    toleranceBuggy: runCampaigns({ campaigns: CAMPAIGNS, build: 'tolerance', buggy: true })
  };
}
if (MODE === 'campaign') {
  out.campaign = runCampaigns({ campaigns: CAMPAIGNS, build: 'tolerance', buggy: BUGGY });
}
if (MODE === 'farm') {
  out.farm = [0, 1, 2, 3].map(function (b) {
    return runCampaigns({ campaigns: CAMPAIGNS, build: 'tolerance', replayBudget: b });
  });
}

if (AS_JSON) {
  console.log(JSON.stringify(out, null, 2));
} else {
  if (out.first) {
    const f = out.first;
    console.log('== 1-1 连续 ' + f.trials + ' 局（默认打法，无天赋）==');
    console.log('胜率 ' + pct(f.win) + '% · 负率 ' + pct(f.lose) + '% · 双输 ' + pct(f.double) + '% · 平局 ' + pct(f.draw) + '%');
    console.log('双输路线：接触 ' + f.contact + ' · 眼神 ' + f.eye + ' · 同拍双满 ' + f.fearDouble);
    console.log('最长连续非胜 ' + f.maxNonWinStreak + ' 局 · 最长连败 ' + f.maxLossStreak + ' 局');
    console.log('≥5 连续非胜：' + f.runs5 + ' 次/1000 局（' + pct(f.runs5 / f.trials * 100) + '%），涉及 ' + f.gamesIn5 + ' 局');
    console.log('≥5 纯连败：' + f.lossRuns5 + ' 次/1000 局（' + pct(f.lossRuns5 / f.trials * 100) + '%）');
    console.log('');
  }
  if (out.stars) {
    const s = out.stars;
    console.log('== 逐关星级（每关 ' + TRIALS + ' 局，仅胜利局计星）==');
    console.log('| 关卡 | 胜率 | 双输 | 平均差 | 3★新 | 2★新 | 1★新 | 3★旧 | 2★旧 | 1★旧 |');
    console.log('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
    s.rows.forEach(function (r) {
      console.log('| ' + r.id + ' | ' + pct(r.win) + '% | ' + pct(r.double) + '% | ' +
        r.avgDiff.toFixed(1) + ' | ' + pct(r.new3) + '% | ' + pct(r.new2) + '% | ' + pct(r.new1) + '% | ' +
        pct(r.old3) + '% | ' + pct(r.old2) + '% | ' + pct(r.old1) + '% |');
    });
    console.log('总体（按胜利局）：新 3★ ' + pct(s.newDist[3]) + '% / 2★ ' + pct(s.newDist[2]) +
      '% / 1★ ' + pct(s.newDist[1]) + '%；旧 3★ ' + pct(s.oldDist[3]) +
      '% / 2★ ' + pct(s.oldDist[2]) + '% / 1★ ' + pct(s.oldDist[1]) + '%');
    console.log('');
  }
  if (out.sweep) {
    const s = out.sweep;
    console.log('== 星级阈值扫参（' + s.samples + ' 个胜利样本）==');
    console.log('| 3★差 | 2★差 | 3★拍上限 | 3★ | 2★ | 1★ | 1-1 3★(放宽12) | 结果 |');
    console.log('|---:|---:|---:|---:|---:|---:|---:|---|');
    s.combos.forEach(function (c) {
      console.log('| ' + c.t3 + ' | ' + c.t2 + ' | ' + c.b3 + ' | ' + pct(c.dist[3]) + '% | ' +
        pct(c.dist[2]) + '% | ' + pct(c.dist[1]) + '% | ' + pct(c.first3) + '% | ' +
        (c.pass ? 'PASS' : '') + ' |');
    });
    const pass = s.combos.filter(function (c) { return c.pass; });
    if (pass.length) {
      const best = pass.slice().sort(function (a, b) {
        return Math.abs(a.dist[3] - 25) + Math.abs(a.dist[2] - 50) - (Math.abs(b.dist[3] - 25) + Math.abs(b.dist[2] - 50));
      })[0];
      console.log('推荐：3★差 ' + best.t3 + ' / 2★差 ' + best.t2 + ' / 3★拍上限 ' + best.b3 +
        ' → ' + pct(best.dist[3]) + ' / ' + pct(best.dist[2]) + ' / ' + pct(best.dist[1]) +
        '；1-1 3★ ' + pct(best.first3) + '%');
    } else {
      console.log('推荐：无组合同时满足 N3');
    }
    console.log('');
  }
  if (out.talent) {
    const t = out.talent;
    if (t.probe) {
      console.log('== 单次贴脸（未守脸）probe ==');
      console.log('无天赋 ' + t.probe.base + ' · 强度 5 级 ' + t.probe.strength + ' · 容错 5 级（防守方）' + t.probe.tolerance);
      console.log('');
    }
    console.log('== 全通尝试：基准 vs 容错 vs 强度 ==');
    console.log('| build | 符号 | 平均 | P50 | P90 | P99 | 满星章率 | 60星率 | 总星奖励 |');
    console.log('|---|---|---:|---:|---:|---:|---:|---:|---:|');
    [t.baselineBuggy, t.toleranceBuggy, t.baselineFixed, t.toleranceFixed, t.strengthFixed].forEach(function (r) {
      const sign = r.build === 'strength' ? '新(+10%攻)' : (r.buggy ? '旧(+10%)' : '新(-10%)');
      console.log('| ' + r.build + ' | ' + sign + ' | ' +
        r.meanAttempts.toFixed(1) + ' | ' + r.p50 + ' | ' + r.p90 + ' | ' + r.p99 + ' | ' +
        pct(r.fullChapterRate) + '% | ' + pct(r.full60Rate) + '% | ' + r.totalStarBonusAwards + ' |');
    });
    console.log('旧符号 容错−基准 = ' + (t.toleranceBuggy.meanAttempts - t.baselineBuggy.meanAttempts).toFixed(1) + ' 次');
    console.log('新符号 容错−基准 = ' + (t.toleranceFixed.meanAttempts - t.baselineFixed.meanAttempts).toFixed(1) + ' 次');
    console.log('新符号 强度−基准 = ' + (t.strengthFixed.meanAttempts - t.baselineFixed.meanAttempts).toFixed(1) + ' 次');
    [t.baselineBuggy, t.toleranceBuggy, t.baselineFixed, t.toleranceFixed, t.strengthFixed].forEach(function (r) {
      console.log((r.buggy ? '旧' : '新') + '·' + r.build + ' 胜利星级 3★ ' + pct(r.starDist[3]) +
        '% / 2★ ' + pct(r.starDist[2]) + '% / 1★ ' + pct(r.starDist[1]) + '%');
    });
    console.log('');
  }
  if (out.farm) {
    console.log('== 刷星口径（首次通关后重打 N 次，取最佳；容错 build）==');
    console.log('| 每关重打 | 平均星 | 总星48率 | 全15星章率 | 60星率 | 总对局 |');
    console.log('|---:|---:|---:|---:|---:|---:|');
    out.farm.forEach(function (r) {
      console.log('| ' + r.replayBudget + ' | ' + r.avgStars.toFixed(1) + ' | ' +
        pct(r.total48Rate) + '% | ' + pct(r.fullChapterRate) + '% | ' + pct(r.full60Rate) + '% | ' + r.totalGames + ' |');
      console.log('  总星阈值率：' + Object.keys(r.starAt).map(function (t) {
        return t + '=' + pct(r.starAt[t]) + '%';
      }).join(' · '));
    });
    console.log('');
  }
  if (out.campaign) {
    const c = out.campaign;
    console.log('== 战役（' + c.campaigns + ' 轮，' + c.build + ' build，' + (c.buggy ? '旧符号' : '新符号') + '）==');
    console.log('总对局 ' + c.totalGames + ' · 平均尝试 ' + c.meanAttempts.toFixed(1) +
      ' · P50 ' + c.p50 + ' / P90 ' + c.p90 + ' / P99 ' + c.p99 + ' / max ' + c.maxAttempts);
    console.log('结局：' + JSON.stringify(c.outcomes));
    console.log('胜利局星级：3★ ' + pct(c.starDist[3]) + '% / 2★ ' + pct(c.starDist[2]) +
      '% / 1★ ' + pct(c.starDist[1]) + '%（' + c.wins + ' 胜）');
    console.log('平均星 ' + c.avgStars.toFixed(1) + '/60 · 满星章 ' + c.fullChapters + '/' + c.totalChapters +
      '（' + pct(c.fullChapterRate) + '%）· ≥13 星章 ' + pct(c.chapter13Rate) +
      '% · ≥12 星章 ' + pct(c.chapter12Rate) + '%');
    console.log('至少一章满星 ' + pct(c.campaignsWithFullRate) + '% · 60 星 ' + pct(c.full60Rate) + '%');
  }
}
