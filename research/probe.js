// 完整可玩形态研究：一次性指标探针。
// 只读 sim/lib 与 sim/config，不改 sim/ 与 game.js、不改 docs。
// 输出到 research/out/probe/。
'use strict';

const fs = require('fs');
const path = require('path');
const config = require('../sim/config');
const { STYLE_NAMES, SCRIPT_NAMES, createBot, createScript } = require('../sim/lib/bot');
const { playGame } = require('../sim/lib/engine');
const rules = require('../sim/lib/rules');

const GAMES = Number(process.env.GAMES || 500);
const SEED = Number(process.env.SEED || 20261214);
const GAPS = [1, 2, 3, 4];
const PAIRS = [];
for (const a of STYLE_NAMES) {
  for (const b of STYLE_NAMES) PAIRS.push([a, b]);
}

// 单轮结构灵敏度：只在本进程内改 config 的内存副本，不写文件、不做搜索迭代。
const VARIANT = (process.argv.find((a) => a.startsWith('--variant=')) || '--variant=baseline').split('=')[1];
if (VARIANT === 'noFaceNear') {
  config.bands.near = ['roar', 'gaze', 'spine'];
} else if (VARIANT === 'roarNearFull') {
  config.attacks.roar.nearBandMultiplier = 1.0;
} else if (VARIANT === 'both') {
  config.bands.near = ['roar', 'gaze', 'spine'];
  config.attacks.roar.nearBandMultiplier = 1.0;
} else if (VARIANT !== 'baseline') {
  throw new Error(`unknown variant: ${VARIANT}`);
}

const STYLE_CN = { aggressive: '激进', conservative: '保守', bluff: '诈唬' };
const SCRIPT_CN = {
  always_advance: '全压线',
  always_retreat: '全后撤',
  only_roar: '只吴',
  only_gaze: '只眼神',
  only_spine: '只棘背',
  only_face: '只贴脸',
  face_loop: '贴脸-压线循环',
  turtle: '龟缩到超时'
};

function pct(x, d = 1) {
  return `${(x * 100).toFixed(d)}%`;
}

function emptyCell() {
  return {
    games: 0,
    winA: 0,
    winB: 0,
    double: 0,
    timeout: 0,
    draw: 0,
    beats: 0,
    gum: 0,
    // 按风格的动作计数
    actA: {},
    actB: {},
    // 先上前
    firstA: 0,
    firstB: 0,
    firstSame: 0,
    firstNone: 0,
    firstWin: { A: 0, B: 0 },
    // 贴线
    lineBeats: 0,
    lineThenAdvance: 0,
    lineThenRetreat: 0,
    // 恐惧领先者
    lead8: { known: 0, leaderWin: 0 },
    lead12: { known: 0, leaderWin: 0 },
    gamble: { attempts: 0, contacts: 0, weak: 0 },
    gambleGames: 0,
    gambleWinGames: 0
  };
}

function bump(obj, key, n = 1) {
  obj[key] = (obj[key] || 0) + n;
}

function collect(cell, rec, styleA, styleB) {
  cell.games += 1;
  cell.beats += rec.outcome.beats;
  cell.gum += rec.gumCount;
  const w = rec.outcome.winner;
  if (w === 'A') cell.winA += 1;
  else if (w === 'B') cell.winB += 1;
  if (rec.outcome.kind === 'double') cell.double += 1;
  if (rec.outcome.kind === 'timeout') cell.timeout += 1;
  if (rec.outcome.detail === 'timeout_draw') cell.draw += 1;

  const tr = rec.trace || [];
  for (const b of tr) {
    bump(cell.actA, b.A.action);
    bump(cell.actB, b.B.action);
    if (b.gBefore === 1) cell.lineBeats += 1;
    if (b.gBefore === 1 && b.A.action === 'advance' && b.B.action !== 'advance') cell.lineThenAdvance += 1;
    if (b.gBefore === 1 && b.B.action === 'advance' && b.A.action !== 'advance') cell.lineThenAdvance += 1;
    if (b.gBefore === 1 && b.A.action === 'retreat') cell.lineThenRetreat += 1;
    if (b.gBefore === 1 && b.B.action === 'retreat') cell.lineThenRetreat += 1;
  }

  const advA = tr.find((b) => b.A.action === 'advance');
  const advB = tr.find((b) => b.B.action === 'advance');
  if (!advA && !advB) cell.firstNone += 1;
  else if (advA && !advB) {
    cell.firstA += 1;
    if (w === 'A') cell.firstWin.A += 1;
  } else if (advB && !advA) {
    cell.firstB += 1;
    if (w === 'B') cell.firstWin.B += 1;
  } else if (advA.beat === advB.beat) cell.firstSame += 1;
  else if (advA.beat < advB.beat) {
    cell.firstA += 1;
    if (w === 'A') cell.firstWin.A += 1;
  } else {
    cell.firstB += 1;
    if (w === 'B') cell.firstWin.B += 1;
  }

  for (const [snap, key] of [[8, 'lead8'], [12, 'lead12']]) {
    const b = tr.find((x) => x.beat === snap);
    if (!b || !rec.outcome.winner) continue;
    if (b.A.fear === b.B.fear) continue;
    const leader = b.A.fear < b.B.fear ? 'A' : 'B';
    cell[key].known += 1;
    if (leader === w) cell[key].leaderWin += 1;
  }

  cell.gamble.attempts += rec.gamble.attempts;
  cell.gamble.contacts += rec.gamble.contacts;
  cell.gamble.weak += rec.gamble.weakAttempts;
  if (rec.gamble.attempts > 0) {
    cell.gambleGames += 1;
    if (w === 'A') cell.gambleWinGames += 1;
  }
  void styleA;
  void styleB;
}

const cells = {};
for (const g of GAPS) {
  for (const [a, b] of PAIRS) cells[`${g}|${a}|${b}`] = emptyCell();
}

let seedCounter = SEED;
for (const g of GAPS) {
  for (const [a, b] of PAIRS) {
    const botA = createBot(a, null, config);
    const botB = createBot(b, null, config);
    const cell = cells[`${g}|${a}|${b}`];
    for (let i = 0; i < GAMES; i++) {
      const rec = playGame({
        startGap: g,
        seed: seedCounter++,
        policyA: botA,
        policyB: botB,
        styleA: a,
        styleB: b,
        cfg: config,
        trace: true
      });
      collect(cell, rec, a, b);
    }
  }
}

// 固定打法：脚本自身胜率（反制方 = 常规 bot）
const scriptRows = [];
for (const g of GAPS) {
  for (const name of SCRIPT_NAMES) {
    const script = createScript(name);
    let wins = 0;
    let games = 0;
    let double = 0;
    let timeout = 0;
    for (const style of STYLE_NAMES) {
      for (const seat of ['A', 'B']) {
        const bot = createBot(style, null, config);
        for (let i = 0; i < Math.round(GAMES / 2); i++) {
          const rec =
            seat === 'A'
              ? playGame({ startGap: g, seed: seedCounter++, policyA: bot, policyB: script, styleA: style, styleB: name, cfg: config })
              : playGame({ startGap: g, seed: seedCounter++, policyA: script, policyB: bot, styleA: name, styleB: style, cfg: config });
          games += 1;
          if (rec.outcome.winner === seat) wins += 1;
          if (rec.outcome.kind === 'double') double += 1;
          if (rec.outcome.kind === 'timeout') timeout += 1;
        }
      }
    }
    // 脚本胜 = 常规 bot 未胜且非双输；分母只取非双输对局
    const decisive = games - double;
    scriptRows.push({
      gap: g,
      script: name,
      games,
      botWins: wins,
      double,
      timeout,
      scriptWins: decisive - wins,
      scriptWinRate: decisive ? (decisive - wins) / decisive : 0,
      doubleRate: double / games
    });
  }
}

// ---------- 汇总 ----------
const summary = {};
for (const g of GAPS) {
  const rows = PAIRS.map(([a, b]) => cells[`${g}|${a}|${b}`]);
  const games = rows.reduce((s, r) => s + r.games, 0);
  const winA = rows.reduce((s, r) => s + r.winA, 0);
  const winB = rows.reduce((s, r) => s + r.winB, 0);
  const doubles = rows.reduce((s, r) => s + r.double, 0);
  const timeouts = rows.reduce((s, r) => s + r.timeout, 0);

  // 座位平衡的决胜胜率：每种风格作为 A 与作为 B 的两个方向合并
  const decisive = {};
  for (const a of STYLE_NAMES) {
    decisive[a] = {};
    for (const b of STYLE_NAMES) {
      const c1 = cells[`${g}|${a}|${b}`];
      const c2 = cells[`${g}|${b}|${a}`];
      const w = c1.winA + c2.winB;
      const l = c1.winB + c2.winA;
      decisive[a][b] = w + l ? w / (w + l) : 0.5;
    }
  }

  // 动作结构（按风格）
  const mix = {};
  for (const s of STYLE_NAMES) {
    const counts = {};
    for (const [a, b] of PAIRS) {
      const c = cells[`${g}|${a}|${b}`];
      if (a === s) for (const [k, v] of Object.entries(c.actA)) bump(counts, k, v);
      if (b === s) for (const [k, v] of Object.entries(c.actB)) bump(counts, k, v);
    }
    const total = Object.values(counts).reduce((x, y) => x + y, 0) || 1;
    mix[s] = {};
    for (const k of rules.ACTION_NAMES) mix[s][k] = (counts[k] || 0) / total;
  }

  const firstA = rows.reduce((s, r) => s + r.firstA, 0);
  const firstB = rows.reduce((s, r) => s + r.firstB, 0);
  const firstSame = rows.reduce((s, r) => s + r.firstSame, 0);
  const firstNone = rows.reduce((s, r) => s + r.firstNone, 0);
  const firstWinA = rows.reduce((s, r) => s + r.firstWin.A, 0);
  const firstWinB = rows.reduce((s, r) => s + r.firstWin.B, 0);

  // 镜像对（同风格同策略）：先上前是否占便宜，不受风格强弱混杂
  const mirror = STYLE_NAMES.map((s) => cells[`${g}|${s}|${s}`]);
  const mFirstA = mirror.reduce((s, r) => s + r.firstA, 0);
  const mFirstB = mirror.reduce((s, r) => s + r.firstB, 0);
  const mFirstWin = mirror.reduce((s, r) => s + r.firstWin.A + r.firstWin.B, 0);
  const mGames = mirror.reduce((s, r) => s + r.games, 0);

  // 风格极差：同格差下三种玩家风格对同一 AI 的决胜胜率最大差
  let spread = 0;
  for (const ai of STYLE_NAMES) {
    const vals = STYLE_NAMES.map((s) => cells[`${g}|${s}|${ai}`]);
    const rates = vals.map((c) => {
      const w = c.winA;
      const l = c.winB;
      return w + l ? w / (w + l) : 0.5;
    });
    spread = Math.max(spread, Math.max(...rates) - Math.min(...rates));
  }

  const lead8 = rows.reduce((s, r) => ({ known: s.known + r.lead8.known, leaderWin: s.leaderWin + r.lead8.leaderWin }), { known: 0, leaderWin: 0 });
  const lead12 = rows.reduce((s, r) => ({ known: s.known + r.lead12.known, leaderWin: s.leaderWin + r.lead12.leaderWin }), { known: 0, leaderWin: 0 });
  const lineBeats = rows.reduce((s, r) => s + r.lineBeats, 0);
  const lineThenAdvance = rows.reduce((s, r) => s + r.lineThenAdvance, 0);
  const lineThenRetreat = rows.reduce((s, r) => s + r.lineThenRetreat, 0);
  const gamble = rows.reduce(
    (s, r) => ({ attempts: s.attempts + r.gamble.attempts, contacts: s.contacts + r.gamble.contacts, weak: s.weak + r.gamble.weak }),
    { attempts: 0, contacts: 0, weak: 0 }
  );

  summary[g] = {
    games,
    seatBias: { winA: winA / games, winB: winB / games, diffPP: Math.abs(winA - winB) / games * 100 },
    outcome: {
      single: (winA + winB) / games,
      double: doubles / games,
      timeout: timeouts / games
    },
    avgBeats: rows.reduce((s, r) => s + r.beats, 0) / games,
    decisive,
    mix,
    first: {
      A: firstA,
      B: firstB,
      same: firstSame,
      none: firstNone,
      winRateFirstMover: (firstWinA + firstWinB) / Math.max(1, firstA + firstB)
    },
    mirrorFirst: {
      games: mGames,
      A: mFirstA,
      B: mFirstB,
      winRateFirstMover: mFirstWin / Math.max(1, mFirstA + mFirstB)
    },
    styleSpreadPP: spread * 100,
    fearLead: {
      beat8: lead8.known ? lead8.leaderWin / lead8.known : null,
      beat8n: lead8.known,
      beat12: lead12.known ? lead12.leaderWin / lead12.known : null,
      beat12n: lead12.known
    },
    line: {
      beatsPerGame: lineBeats / games,
      advanceShare: lineBeats ? lineThenAdvance / lineBeats : 0,
      retreatShare: lineBeats ? lineThenRetreat / lineBeats : 0
    },
    gamble: {
      attemptsPerGame: gamble.attempts / games,
      contactRate: gamble.attempts ? gamble.contacts / gamble.attempts : null,
      weakShare: gamble.attempts ? gamble.weak / gamble.attempts : null
    }
  };
}

// 单局/三局两胜换算（双输视为重赛、不计分）
function bo3(p) {
  return p * p * (3 - 2 * p);
}
const seriesTable = [];
for (const g of GAPS) {
  for (const player of STYLE_NAMES) {
    for (const ai of STYLE_NAMES) {
      const p = summary[g].decisive[player][ai];
      seriesTable.push({
        gap: g,
        player,
        ai,
        single: p,
        attempts: 1 / p,
        bo3: bo3(p)
      });
    }
  }
}

const outDir = path.join(__dirname, 'out', `probe-${VARIANT}`);
fs.mkdirSync(outDir, { recursive: true });
const json = {
  generatedAt: new Date().toISOString(),
  scope: '一次性指标探针：不改规则文件、不改 config 文件、不迭代搜索；用于完整可玩形态研究的证据。',
  variant: VARIANT,
  seed: SEED,
  gamesPerCell: GAMES,
  gaps: GAPS,
  summary,
  scriptRows,
  seriesTable
};
fs.writeFileSync(path.join(outDir, 'probe.json'), JSON.stringify(json, null, 2));

const f = (x) => (x === null ? 'N/A' : x.toFixed(1));
const md = [];
md.push('# 完整可玩形态研究 · 指标探针');
md.push('');
md.push(`版本：${VARIANT}。种子 ${SEED}，每个「格差 × 风格对」${GAMES} 局；固定打法每格每脚本 ${Math.round(GAMES / 2) * 6} 局。`);
md.push('只统计；结构变体只在本进程内改内存配置，不写文件、不做搜索迭代。');
md.push('');
md.push('## 座位偏置、结局与风格极差');
md.push('');
md.push('| g | A 胜 | B 胜 | 座位差 | 单输 | 双输 | 超时 | 平均拍数 | 风格极差 |');
md.push('|---|---|---|---|---|---|---|---|---|');
for (const g of GAPS) {
  const s = summary[g];
  md.push(
    `| ${g} | ${f(s.seatBias.winA * 100)}% | ${f(s.seatBias.winB * 100)}% | ${f(s.seatBias.diffPP)}pp | ${f(s.outcome.single * 100)}% | ${f(s.outcome.double * 100)}% | ${f(s.outcome.timeout * 100)}% | ${s.avgBeats.toFixed(1)} | ${f(s.styleSpreadPP)}pp |`
  );
}
md.push('');
md.push('## 座位平衡的决胜胜率矩阵（行=玩家风格，列=AI 风格）');
md.push('');
for (const g of GAPS) {
  md.push(`### g=${g}`);
  md.push('');
  md.push('| 玩家 \\ AI | 激进 | 保守 | 诈唬 | 极差 |');
  md.push('|---|---|---|---|---|');
  for (const a of STYLE_NAMES) {
    const row = STYLE_NAMES.map((b) => summary[g].decisive[a][b]);
    md.push(
      `| ${STYLE_CN[a]} | ${row.map((v) => f(v * 100) + '%').join(' | ')} | ${f((Math.max(...row) - Math.min(...row)) * 100)}pp |`
    );
  }
  md.push('');
}
md.push('## 动作结构（按风格，双方所有拍合并）');
md.push('');
for (const g of GAPS) {
  md.push(`### g=${g}`);
  md.push('');
  md.push(`| 风格 | 贴脸 | 吴 | 眼神 | 棘背 | 上前 | 后撤 | 站定 |`);
  md.push('|---|---|---|---|---|---|---|---|');
  for (const s of STYLE_NAMES) {
    const m = summary[g].mix[s];
    md.push(
      `| ${STYLE_CN[s]} | ${(m.face * 100).toFixed(1)}% | ${(m.roar * 100).toFixed(1)}% | ${(m.gaze * 100).toFixed(1)}% | ${(m.spine * 100).toFixed(1)}% | ${(m.advance * 100).toFixed(1)}% | ${(m.retreat * 100).toFixed(1)}% | ${(m.stand * 100).toFixed(1)}% |`
    );
  }
  md.push('');
}
md.push('## 先上前、贴线、恐惧领先');
md.push('');
md.push('| g | 先上前局数(A/B/同拍/无人) | 先上前者胜率 | 镜像对先上前者胜率 | 贴线拍/局 | 贴线拍里选择压线 | 贴线拍里后撤 | beat8 领先者胜率 | beat12 领先者胜率 |');
md.push('|---|---|---|---|---|---|---|---|---|');
for (const g of GAPS) {
  const s = summary[g];
  md.push(
    `| ${g} | ${s.first.A}/${s.first.B}/${s.first.same}/${s.first.none} | ${f(s.first.winRateFirstMover * 100)}% | ${f(s.mirrorFirst.winRateFirstMover * 100)}% | ${s.line.beatsPerGame.toFixed(2)} | ${f(s.line.advanceShare * 100)}% | ${f(s.line.retreatShare * 100)}% | ${f((s.fearLead.beat8 || 0) * 100)}% (n=${s.fearLead.beat8n}) | ${f((s.fearLead.beat12 || 0) * 100)}% (n=${s.fearLead.beat12n}) |`
  );
}
md.push('');
md.push('## 赌接触（压线/自爆）');
md.push('');
md.push('| g | 尝试/局 | 接触成功率 | 弱势方占比 |');
md.push('|---|---|---|---|');
for (const g of GAPS) {
  const s = summary[g];
  md.push(`| ${g} | ${s.gamble.attemptsPerGame.toFixed(2)} | ${f(s.gamble.contactRate * 100)}% | ${f(s.gamble.weakShare * 100)}% |`);
}
md.push('');
md.push('## 固定打法自身胜率（分母=非双输对局）');
md.push('');
md.push('| 脚本 | g=1 | g=2 | g=3 | g=4 |');
md.push('|---|---|---|---|---|');
for (const name of SCRIPT_NAMES) {
  const row = GAPS.map((g) => scriptRows.find((r) => r.gap === g && r.script === name));
  md.push(`| ${SCRIPT_CN[name]} | ${row.map((r) => f(r.scriptWinRate * 100) + '%').join(' | ')} |`);
}
md.push('');
md.push('## 单局 vs 三局两胜（双输视为重赛）');
md.push('');
md.push('| g | 玩家 | AI | 单局决胜胜率 | 期望尝试次数 | 三局两胜胜率 |');
md.push('|---|---|---|---|---|---|');
for (const r of seriesTable) {
  md.push(
    `| ${r.gap} | ${STYLE_CN[r.player]} | ${STYLE_CN[r.ai]} | ${f(r.single * 100)}% | ${r.attempts.toFixed(2)} | ${f(r.bo3 * 100)}% |`
  );
}
fs.writeFileSync(path.join(outDir, 'probe.md'), md.join('\n') + '\n');

console.log('wrote', path.join(outDir, 'probe.json'));
for (const g of GAPS) {
  const s = summary[g];
  console.log(
    `g=${g} seatDiff=${s.seatBias.diffPP.toFixed(1)}pp single=${(s.outcome.single * 100).toFixed(1)}% double=${(s.outcome.double * 100).toFixed(1)}% timeout=${(s.outcome.timeout * 100).toFixed(1)}%`
  );
  console.log(
    `  decisive 激进/保守/诈唬 x 激进/保守/诈唬: ` +
      STYLE_NAMES.map((a) => STYLE_NAMES.map((b) => (s.decisive[a][b] * 100).toFixed(1)).join(',')).join(' | ')
  );
  console.log(
    `  firstMoverWin=${(s.first.winRateFirstMover * 100).toFixed(1)}% gambleContacts=${(s.gamble.contactRate * 100).toFixed(1)}% lineBeats=${s.line.beatsPerGame.toFixed(2)} lead8=${((s.fearLead.beat8 || 0) * 100).toFixed(1)}%`
  );
}
console.log('script win rates');
for (const name of SCRIPT_NAMES) {
  console.log(' ', name, GAPS.map((g) => (scriptRows.find((r) => r.gap === g && r.script === name).scriptWinRate * 100).toFixed(1)).join(' / '));
}
