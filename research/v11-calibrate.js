/* V11 关卡胜率标定（游戏侧，不读 sim/out，不改规则/数值骨架）
 *
 * 口径：
 * - 每关独立单次尝试，双输按“本局作废”计为非胜，不模拟第二次重赛；
 * - 玩家使用同一套固定“默认打法”，不随 AI 档位自适应；恐惧≥70 时 25% 概率嚼口香糖；
 * - 每关 trial 使用固定种子：seed + levelIndex*100003 + trial*7919；
 * - 只调用 src/match + src/ai + data/levels，天赋为空（isolate 关卡/AI）。
 *
 * 用法：
 *   node research/v11-calibrate.js
 *   node research/v11-calibrate.js --trials=1000 --seed=20261214
 *   node research/v11-calibrate.js --trials=1000 --seed=20261214 --before
 *   node research/v11-calibrate.js --json
 *
 * --before 会忽略关卡 aiMercy，并把 1-2/1-3 还原为调整前的 A1，用于同策略对照。
 */

'use strict';

const matchApi = require('../src/match.js');
const aiApi = require('../src/ai.js');
const levelsData = require('../data/levels.js');

function arg(name, fallback) {
  const hit = process.argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0];
  return hit ? hit.split('=')[1] : fallback;
}

const TRIALS = Math.max(20, parseInt(arg('trials', '500'), 10) || 500);
const SEED = parseInt(arg('seed', '20261214'), 10) || 20261214;
const AS_JSON = process.argv.indexOf('--json') >= 0;
const BEFORE = process.argv.indexOf('--before') >= 0;

function playerDecision(obs, rng, level) {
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
    // 固定默认打法：恐惧 ≥70 时只有 25% 概率嚼口香糖（模拟未背熟 CD 的玩家）。
    gum: !!(level.gum && obs.gumReady && obs.myFear >= 70 && rng() < 0.25),
    faceTarget: obs.myBreak && obs.myBreak !== 'back' ? obs.myBreak : 'throat',
    gazeTarget: 'throat'
  };
}

function runLevel(level, levelIndex) {
  const levelForRun = BEFORE ? Object.assign({}, level, { aiMercy: 0 }) : level;
  if (BEFORE && (level.id === '1-2' || level.id === '1-3')) levelForRun.ai = 'A1';
  const mercy = levelForRun.aiMercy || 0;
  let win = 0;
  let lose = 0;
  let draw = 0;
  let double = 0;
  let timeout = 0;
  let beats = 0;
  let fear = 0;
  let failed = 0;

  for (let i = 0; i < TRIALS; i++) {
    const seed = (SEED + levelIndex * 100003 + i * 7919) >>> 0;
    let m;
    try {
      m = matchApi.makeMatch({
        level: levelForRun,
        mode: 'pve',
        playerName: '白爪',
        oppName: '黑尾',
        ai: aiApi.createAI(levelForRun.ai, levelForRun.persona, { mercy: mercy }),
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
          matchApi.submit(m, 'A', playerDecision(obs, rng, level));
          if (m.outcome) break;
          if (m.phase === 'reveal') matchApi.nextBeat(m);
        } else if (m.phase === 'reveal') {
          matchApi.nextBeat(m);
        } else {
          break;
        }
      }
      if (!m.outcome) throw new Error('no outcome');
    } catch (e) {
      failed++;
      continue;
    }
    if (m.outcome.double) double++;
    if (m.outcome.kind === 'timeout') timeout++;
    if (m.outcome.winner === 'A') win++;
    else if (m.outcome.winner === 'B') lose++;
    else draw++;
    beats += m.outcome.beats;
    fear += m.players.A.fear;
  }

  const n = TRIALS;
  return {
    id: level.id,
    chapter: level.chapter,
    ai: levelForRun.ai,
    persona: levelForRun.persona,
    startGap: levelForRun.startGap,
    retreat: levelForRun.retreat,
    humans: levelForRun.humans,
    challenge: !!levelForRun.challenge,
    noRematch: !!levelForRun.noRematch,
    aiMercy: mercy,
    trials: n,
    win: win / n * 100,
    lose: lose / n * 100,
    draw: draw / n * 100,
    double: double / n * 100,
    timeout: timeout / n * 100,
    avgBeats: beats / n,
    avgFear: fear / n,
    failed: failed
  };
}

function pct(v) { return v.toFixed(1); }

const rows = levelsData.LEVELS.map(function (lv, i) { return runLevel(lv, i); });

const checks = [];
function check(name, ok, detail) { checks.push({ name: name, ok: !!ok, detail: detail }); }
const first = rows[0];
const last = rows[rows.length - 1];
check('1-1 胜率 65–75%', first.win >= 65 && first.win <= 75, pct(first.win) + '%');
check('4-5 胜率 45–55%', last.win >= 45 && last.win <= 55, pct(last.win) + '%');
let maxJump = 0;
let maxJumpPair = '';
for (let i = 1; i < rows.length; i++) {
  const d = Math.abs(rows[i].win - rows[i - 1].win);
  if (d > maxJump) { maxJump = d; maxJumpPair = rows[i - 1].id + '→' + rows[i].id; }
}
check('相邻关卡落差 ≤12pp', maxJump <= 12, pct(maxJump) + 'pp @ ' + maxJumpPair);
const dTargets = { 1: 70, 2: 65, 3: 60, 4: 55, 5: 50 };
rows.forEach(function (r) {
  const target = dTargets[parseInt(String(r.ai).replace('A', ''), 10)];
  if (r.challenge) return;
  check(r.id + ' 档位目标 ' + r.ai + ' ±8pp', Math.abs(r.win - target) <= 8, pct(r.win) + '% vs ' + target + '%');
});

if (AS_JSON) {
  console.log(JSON.stringify({ trials: TRIALS, seed: SEED, before: BEFORE, rows: rows, checks: checks }, null, 2));
} else {
  console.log('V11 关卡胜率（' + (BEFORE ? '调整前' : '调整后') + '，trials=' + TRIALS + ', seed=' + SEED + '，单次尝试，双输不计胜）');
  console.log('');
  console.log('| 关卡 | AI | 人格 | 犹豫 | 起始g | 后退 | 人类 | 胜率 | 负率 | 双输 | 超时 | 平均拍 |');
  console.log('|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  rows.forEach(function (r) {
    console.log('| ' + r.id +
      ' | ' + r.ai +
      ' | ' + r.persona +
      ' | ' + r.aiMercy.toFixed(2) +
      ' | ' + r.startGap +
      ' | ' + r.retreat +
      ' | ' + r.humans +
      ' | ' + pct(r.win) + '%' +
      ' | ' + pct(r.lose) + '%' +
      ' | ' + pct(r.double) + '%' +
      ' | ' + pct(r.timeout) + '%' +
      ' | ' + r.avgBeats.toFixed(1) + ' |');
  });
  console.log('');
  console.log('| 检查 | 结果 | 实测 |');
  console.log('|---|---|---|');
  checks.forEach(function (c) {
    console.log('| ' + c.name + ' | ' + (c.ok ? '通过' : '不通过') + ' | ' + c.detail + ' |');
  });
  if (rows.some(function (r) { return r.failed; })) {
    console.log('');
    console.log('失败局：' + rows.filter(function (r) { return r.failed; }).map(function (r) { return r.id + '=' + r.failed; }).join(', '));
  }
}
