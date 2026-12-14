// 批量跑批：枚举起始格差，跑足量对局，输出 JSON + Markdown。
'use strict';

const fs = require('fs');
const path = require('path');

const config = require('./config');
const rules = require('./lib/rules');
const { playGame } = require('./lib/engine');
const { createBot, createScript, STYLE_NAMES, SCRIPT_NAMES } = require('./lib/bot');

const STYLE_LABELS = { aggressive: '激进', conservative: '保守', bluff: '诈唬' };
const SCRIPT_LABELS = {
  always_advance: '全压线',
  always_retreat: '全后撤',
  only_roar: '只吴',
  only_gaze: '只眼神',
  only_spine: '只棘背',
  only_face: '只贴脸',
  face_loop: '贴脸-压线循环',
  turtle: '龟缩到超时'
};

function readArg(name, fallback) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

function pct(x) {
  return `${(x * 100).toFixed(1)}%`;
}

function median(list) {
  if (!list.length) return 0;
  const sorted = list.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function emptyAgg() {
  return {
    games: 0,
    winsA: 0,
    winsB: 0,
    timeoutWinsA: 0,
    timeoutWinsB: 0,
    double: 0,
    timeout: 0,
    outcomes: {},
    beats: [],
    actionCounts: {},
    gum: 0
  };
}

function addGame(agg, record) {
  agg.games += 1;
  agg.beats.push(record.outcome.beats);
  agg.gum += record.gumCount;
  for (const action of Object.keys(record.actionCounts)) {
    agg.actionCounts[action] = (agg.actionCounts[action] || 0) + record.actionCounts[action];
  }
  const detail = record.outcome.detail;
  agg.outcomes[detail] = (agg.outcomes[detail] || 0) + 1;
  if (detail === 'A_win') agg.winsA += 1;
  else if (detail === 'B_win') agg.winsB += 1;
  else if (detail.startsWith('double')) agg.double += 1;
  else {
    agg.timeout += 1;
    if (detail === 'timeout_A_win') agg.timeoutWinsA += 1;
    else if (detail === 'timeout_B_win') agg.timeoutWinsB += 1;
  }
}

function summarize(agg) {
  const totalActions = Object.values(agg.actionCounts).reduce((a, b) => a + b, 0);
  const actionFrequency = {};
  for (const action of rules.ACTION_NAMES) {
    const count = agg.actionCounts[action] || 0;
    actionFrequency[action] = {
      count,
      share: totalActions ? count / totalActions : 0
    };
  }
  const single = agg.winsA + agg.winsB;
  return {
    games: agg.games,
    outcomes: {
      single: { count: single, share: single / agg.games },
      double: { count: agg.double, share: agg.double / agg.games },
      timeout: { count: agg.timeout, share: agg.timeout / agg.games },
      details: agg.outcomes
    },
    avgBeats: agg.beats.reduce((a, b) => a + b, 0) / agg.games,
    medianBeats: median(agg.beats),
    actionFrequency,
    gumPerGame: agg.gum / agg.games
  };
}

function runGap(gap, gapIndex, options) {
  const cfg = options.cfg;
  const games = options.games;
  const fixedGames = options.fixedGames;
  const seedBase = options.seed + gapIndex * 1000000;
  const agg = emptyAgg();
  const matrix = {};
  for (const a of STYLE_NAMES) {
    matrix[a] = {};
    for (const b of STYLE_NAMES) matrix[a][b] = { wins: 0, games: 0 };
  }
  const matchupRecords = [];

  let matchupIndex = 0;
  for (const styleA of STYLE_NAMES) {
    for (const styleB of STYLE_NAMES) {
      const policyA = createBot(styleA, null, cfg);
      const policyB = createBot(styleB, null, cfg);
      const m = emptyAgg();
      for (let i = 0; i < games; i++) {
        const record = playGame({
          startGap: gap,
          seed: seedBase + matchupIndex * 10000 + i,
          policyA,
          policyB,
          styleA,
          styleB,
          cfg
        });
        addGame(m, record);
        addGame(agg, record);
      }
      matrix[styleA][styleB].wins += m.winsA + m.timeoutWinsA;
      matrix[styleA][styleB].games += games;
      matrix[styleB][styleA].wins += m.winsB + m.timeoutWinsB;
      matrix[styleB][styleA].games += games;
      matchupRecords.push({
        styleA,
        styleB,
        games,
        winsA: m.winsA,
        winsB: m.winsB,
        timeoutWinsA: m.timeoutWinsA,
        timeoutWinsB: m.timeoutWinsB,
        double: m.double,
        timeout: m.timeout,
        avgBeats: m.beats.reduce((a, b) => a + b, 0) / games
      });
      matchupIndex += 1;
    }
  }

  const styleMatrix = {};
  for (const a of STYLE_NAMES) {
    styleMatrix[a] = {};
    for (const b of STYLE_NAMES) {
      const cell = matrix[a][b];
      styleMatrix[a][b] = cell.games ? cell.wins / cell.games : 0;
    }
  }

  // 固定打法 vs 三类 bot：取反制方胜率最高的一组
  const fixedCounter = [];
  let fixedIndex = 0;
  for (const scriptName of SCRIPT_NAMES) {
    const script = createScript(scriptName);
    const trials = [];
    for (const style of STYLE_NAMES) {
      const bot = createBot(style, null, cfg);
      for (const seat of ['A', 'B']) {
        let counterWins = 0;
        let double = 0;
        let timeout = 0;
        let draw = 0;
        for (let i = 0; i < fixedGames; i++) {
          const seed = seedBase + 800000 + fixedIndex * 1000 + i;
          const record =
            seat === 'A'
              ? playGame({ startGap: gap, seed, policyA: bot, policyB: script, styleA: style, styleB: scriptName, cfg })
              : playGame({ startGap: gap, seed, policyA: script, policyB: bot, styleA: scriptName, styleB: style, cfg });
          const winner = record.outcome.winner;
          if (winner === seat) counterWins += 1;
          if (record.outcome.kind === 'double') double += 1;
          if (record.outcome.kind === 'timeout') timeout += 1;
          if (record.outcome.detail === 'timeout_draw') draw += 1;
        }
        trials.push({
          style,
          seat,
          games: fixedGames,
          counterWins,
          scriptWins: fixedGames - counterWins - double - draw,
          winRate: counterWins / fixedGames,
          double,
          timeout,
          draw
        });
        fixedIndex += 1;
      }
    }
    trials.sort((a, b) => b.winRate - a.winRate);
    fixedCounter.push({
      script: scriptName,
      bestCounter: trials[0],
      trials
    });
  }

  return {
    startGap: gap,
    summary: summarize(agg),
    styleMatrix,
    matchups: matchupRecords,
    fixedCounter
  };
}

function buildJson(results, options) {
  return {
    meta: {
      generatedAt: new Date().toISOString(),
      tool: 'wu-yiba-sim',
      version: 'v0.1',
      seed: options.seed,
      gamesPerMatchup: options.games,
      fixedScriptGames: options.fixedGames,
      maxBeats: options.cfg.rules.maxBeats,
      feasibleGaps: options.gaps,
      styleLabels: STYLE_LABELS,
      scriptLabels: SCRIPT_LABELS,
      notes: [
        '启发式 bot，非 CFR；只用于跑通流程与输出结构。',
        '对方恐惧在 bot 观测中只暴露外泄档位，不含精确值。',
        '超时按恐惧值高者判负；双输（接触/眼神/同拍满恐惧）不产生胜者。',
        '眼神标记固定为喉；护背与成长专精未实现。',
        '固定打法最优反制胜率 = 三类 bot × 两个座位中的最高反制方胜率。',
        '胜率分母包含双输与超时，因此矩阵每行不会加总为 100%。'
      ]
    },
    config: options.cfg,
    results
  };
}

function buildMarkdown(json) {
  const lines = [];
  lines.push('# 吴一把 sim 第一轮结果：起始格差');
  lines.push('');
  lines.push(`生成时间：${json.meta.generatedAt}`);
  lines.push('');
  lines.push('## 运行口径');
  lines.push('');
  lines.push(`- 种子：${json.meta.seed}`);
  lines.push(`- 每个风格对局数：${json.meta.gamesPerMatchup}；固定打法每组对局数：${json.meta.fixedScriptGames}`);
  lines.push(`- 单局拍数上限：${json.meta.maxBeats}`);
  lines.push(`- 起始格差：${json.meta.feasibleGaps.join(' / ')}`);
  lines.push('- bot 为启发式，非 CFR；对方恐惧只按外泄档位读取。');
  lines.push('- 超时按恐惧值高者判负；双输不产生胜者。');
  lines.push('');

  lines.push('## 总览');
  lines.push('');
  lines.push('| 起始格差 | 单输 | 双输 | 超时 | 平均拍数 | 中位拍数 |');
  lines.push('|---|---|---|---|---|---|');
  for (const r of json.results) {
    const s = r.summary;
    lines.push(
      `| g=${r.startGap} | ${pct(s.outcomes.single.share)} | ${pct(s.outcomes.double.share)} | ${pct(
        s.outcomes.timeout.share
      )} | ${s.avgBeats.toFixed(1)} | ${s.medianBeats.toFixed(0)} |`
    );
  }
  lines.push('');

  for (const r of json.results) {
    const s = r.summary;
    lines.push(`## 起始格差 g=${r.startGap}`);
    lines.push('');
    lines.push('### 结局分布');
    lines.push('');
    lines.push('| 结局 | 局数 | 占比 |');
    lines.push('|---|---|---|');
    lines.push(`| 单输（A/B 胜） | ${s.outcomes.single.count} | ${pct(s.outcomes.single.share)} |`);
    lines.push(`| 双输 | ${s.outcomes.double.count} | ${pct(s.outcomes.double.share)} |`);
    lines.push(`| 超时 | ${s.outcomes.timeout.count} | ${pct(s.outcomes.timeout.share)} |`);
    lines.push('');
    lines.push('明细：');
    lines.push('');
    for (const key of Object.keys(s.outcomes.details)) {
      const count = s.outcomes.details[key];
      lines.push(`- ${key}：${count}（${pct(count / s.games)}）`);
    }
    lines.push('');
    lines.push(`平均拍数 ${s.avgBeats.toFixed(2)}，中位拍数 ${s.medianBeats.toFixed(1)}。`);
    lines.push('');

    lines.push('### 动作使用频率');
    lines.push('');
    lines.push('| 动作 | 次数 | 占比 |');
    lines.push('|---|---|---|');
    for (const action of rules.ACTION_NAMES) {
      const f = s.actionFrequency[action];
      lines.push(`| ${action} | ${f.count} | ${pct(f.share)} |`);
    }
    lines.push(`| 嚼口香糖（每局） | ${s.gumPerGame.toFixed(2)} | — |`);
    lines.push('');

    lines.push('### 各风格互战胜率');
    lines.push('');
    lines.push('行方胜率 = 行风格在对应对局中的胜场 / 总局数（含双输与超时）。');
    lines.push('');
    lines.push(`| 行 \\ 列 | ${STYLE_NAMES.map((x) => STYLE_LABELS[x]).join(' | ')} |`);
    lines.push(`|---|${STYLE_NAMES.map(() => '---').join('|')}|`);
    for (const a of STYLE_NAMES) {
      lines.push(
        `| ${STYLE_LABELS[a]} | ${STYLE_NAMES.map((b) => pct(r.styleMatrix[a][b])).join(' | ')} |`
      );
    }
    lines.push('');

    lines.push('### 固定打法的最优反制');
    lines.push('');
    lines.push('| 固定打法 | 最优反制 | 反制方胜率 | 样本 | 触发双输 | 超时 |');
    lines.push('|---|---|---|---|---|---|');
    for (const f of r.fixedCounter) {
      const best = f.bestCounter;
      lines.push(
        `| ${SCRIPT_LABELS[f.script] || f.script} | ${STYLE_LABELS[best.style]}（${best.seat} 位） | ${pct(
          best.winRate
        )} | ${best.games} | ${best.double} | ${best.timeout} |`
      );
    }
    lines.push('');

    const over = r.fixedCounter.filter((f) => f.bestCounter.winRate > 0.6);
    if (over.length) {
      lines.push(
        `超过 60% 硬门槛的固定打法：${over
          .map((f) => `${SCRIPT_LABELS[f.script]}（${pct(f.bestCounter.winRate)}）`)
          .join('、')}。`
      );
    } else {
      lines.push('所有固定打法的最优反制胜率均未超过 60%。');
    }
    lines.push('');
  }

  lines.push('## 备注与已知简化');
  lines.push('');
  for (const note of json.meta.notes) lines.push(`- ${note}`);
  lines.push('');
  return lines.join('\n');
}

function main() {
  const smoke = process.argv.includes('--smoke');
  const options = {
    cfg: config,
    seed: Number(readArg('seed', config.sim.seed)),
    games: Number(readArg('games', smoke ? 5 : config.sim.gamesPerMatchup)),
    fixedGames: Number(readArg('fixed-games', smoke ? 3 : config.sim.fixedScriptGames)),
    outDir: readArg('out', config.sim.outDir)
  };

  const gapArg = readArg('gaps', null);
  const requested = gapArg ? gapArg.split(',').map(Number) : options.cfg.board.startGapCandidates;
  options.gaps = rules.feasibleStartGaps(requested);
  if (!options.gaps.length) {
    throw new Error('没有可行的起始格差，请检查 --gaps 或 config.board');
  }

  const results = [];
  options.gaps.forEach((gap, index) => {
    results.push(runGap(gap, index, options));
    process.stdout.write(`done g=${gap}\n`);
  });

  const json = buildJson(results, options);
  const markdown = buildMarkdown(json);

  const outDir = path.isAbsolute(options.outDir)
    ? options.outDir
    : path.resolve(__dirname, options.outDir);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'sim-results.json'), JSON.stringify(json, null, 2), 'utf8');
  fs.writeFileSync(path.join(outDir, 'sim-report.md'), markdown, 'utf8');

  console.log(`wrote ${path.join(outDir, 'sim-results.json')}`);
  console.log(`wrote ${path.join(outDir, 'sim-report.md')}`);
  for (const r of results) {
    const s = r.summary;
    console.log(
      `g=${r.startGap} single=${pct(s.outcomes.single.share)} double=${pct(
        s.outcomes.double.share
      )} timeout=${pct(s.outcomes.timeout.share)} avgBeats=${s.avgBeats.toFixed(1)}`
    );
  }
}

if (require.main === module) {
  main();
}

module.exports = { runGap, buildMarkdown };
