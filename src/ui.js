/* 页面渲染与点击热区。
 * 页面：主界面 / 关卡选择 / 简报 / 对局 / 结算 / 设置 / 天赋 / 图鉴 / 热座。
 * 所有判定与状态转移都在 game.js 与 src/*；这里只读快照并调用 app.*。
 */
'use strict';

const R = require('./render.js');
const rules = require('./rules.js');
const strings = require('../data/strings.js');
const levelsData = require('../data/levels.js');
const campaign = require('./campaign.js');
const demos = require('./demo.js');
const talents = require('./talent.js');
const COL = R.COL;

const ACTION_ORDER = ['face', 'roar', 'gaze', 'spine', 'advance', 'retreat'];
const PART_ORDER = ['face', 'back', 'eye', 'throat'];
const CAT_SKINS = [
  { body: '#f4dfbe', accent: COL.cyan },
  { body: '#aeb9c9', accent: '#ffb054' },
  { body: '#e8c8a2', accent: '#b18cff' }
];

function hit(app, x, y, w, h, onTap) {
  app.hits.push({ x: x, y: y, w: w, h: h, onTap: onTap });
}

function btn(app, x, y, w, h, label, sub, color, opts) {
  const o = opts || {};
  const disabled = !!o.disabled;
  const primary = !!o.primary;
  const c = disabled ? COL.faint : (color || COL.cyan);
  R.fillRR(app.ctx, x, y, w, h, 10, disabled ? 'rgba(255,255,255,0.03)' : (primary ? 'rgba(90,215,255,0.12)' : 'rgba(255,255,255,0.05)'));
  R.strokeRR(app.ctx, x, y, w, h, 10, disabled ? 'rgba(255,255,255,0.08)' : c, primary ? 1.6 : 1);
  if (sub) {
    R.txt(app.ctx, label, x + w / 2, y + h / 2 - 6, 12.5, disabled ? COL.faint : (primary ? c : COL.text), 'center', '700');
    R.txt(app.ctx, sub, x + w / 2, y + h / 2 + 9, 8, disabled ? COL.faint : COL.dim, 'center', '400');
  } else {
    R.txt(app.ctx, label, x + w / 2, y + h / 2, 12.5, disabled ? COL.faint : (primary ? c : COL.text), 'center', '700');
  }
  if (!disabled && o.onTap) hit(app, x, y, w, h, o.onTap);
}

function chip(app, x, y, text, color, small) {
  const s = small ? 8 : 9;
  const w = R.measure(app.ctx, text, s, '600') + 12;
  R.fillRR(app.ctx, x, y, w, small ? 15 : 17, 8, 'rgba(255,255,255,0.05)');
  R.strokeRR(app.ctx, x, y, w, small ? 15 : 17, 8, color || COL.line, 0.9);
  R.txt(app.ctx, text, x + w / 2, y + (small ? 7.5 : 8.5), s, color || COL.dim, 'center', '600');
  return w;
}

function topBar(app, title, backLabel) {
  const ctx = app.ctx;
  ctx.fillStyle = 'rgba(9,13,21,0.86)';
  ctx.fillRect(0, 0, app.W, 44);
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.beginPath();
  ctx.moveTo(0, 43.5);
  ctx.lineTo(app.W, 43.5);
  ctx.stroke();
  R.txt(ctx, '‹ ' + (backLabel || '返回'), 12, 22, 11, COL.dim, 'left', '600');
  hit(app, 0, 0, 92, 44, app.goBack);
  R.txt(ctx, title, app.W / 2, 22, 12, COL.text, 'center', '700');
}

function drawToast(app) {
  const ctx = app.ctx;
  if (!app.toastText || app.scene === 'result') return;
  const left = app.toastUntil - Date.now();
  if (left <= 0) return;
  const alpha = left < 260 ? left / 260 : 1;
  const w = Math.min(app.W - 36, R.measure(ctx, app.toastText, 9.5, '500') + 30);
  const ty = app.H - (app.H < 560 ? 62 : 40);
  ctx.globalAlpha = alpha;
  R.fillRR(ctx, (app.W - w) / 2, ty, w, 24, 12, 'rgba(8,12,19,0.96)');
  R.strokeRR(ctx, (app.W - w) / 2, ty, w, 24, 12, 'rgba(255,255,255,0.12)', 1);
  R.txt(ctx, app.toastText, app.W / 2, ty + 12, 9.5, COL.text, 'center', '500');
  ctx.globalAlpha = 1;
}

/* ---------- 主界面 ---------- */

function drawTitle(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  const tiny = H < 520;
  const catY = tiny ? 162 : 218;
  const catScale = tiny ? 0.8 : 1;
  R.drawCat(ctx, { x: W / 2 - 82, y: catY, facing: 1, body: '#f4dfbe', accent: COL.cyan, fear: 0, idx: 0, highlight: true, scale: catScale });
  R.drawCat(ctx, { x: W / 2 + 82, y: catY, facing: -1, body: '#aeb9c9', accent: '#ffb054', fear: 0, idx: 1, scale: catScale });

  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(8,10,16,0.72)');
  g.addColorStop(0.42, 'rgba(8,10,16,0.18)');
  g.addColorStop(1, 'rgba(8,10,16,0.88)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  R.txt(ctx, '吴一把', W / 2, tiny ? 62 : 92, tiny ? 38 : 46, COL.text, 'center', '800');
  R.txt(ctx, '谁 先 绷 不 住', W / 2, tiny ? 92 : 128, 12, COL.dim, 'center', '500');
  R.txt(ctx, '单人 PvE · 4 章 20 关 · 热座副模式', W / 2, tiny ? 110 : 146, 9, COL.faint, 'center', '400');

  const save = app.save;
  const overall = app.overall();
  const hasProgress = save.progress.cleared.length > 0;
  const primaryLabel = hasProgress ? '继续' : '开始新局';
  const primarySub = hasProgress
    ? ('已通 ' + overall.cleared + '/' + overall.total + ' · ★' + overall.stars + ' · 天赋点 ' + save.talent.points)
    : '从 1-1 开始，五步教学';
  btn(app, 28, H - (tiny ? 250 : 286), W - 56, tiny ? 46 : 50, primaryLabel, primarySub, COL.cyan, {
    primary: true,
    onTap: function () { app.continueGame(); }
  });
  btn(app, 28, H - (tiny ? 196 : 228), W - 56, tiny ? 40 : 44, '同桌对战', '一台设备，两人轮流输入、同时揭示', COL.orange, {
    onTap: function () { app.openHotseat(); }
  });

  const smallW = (W - 56 - 16) / 3;
  const smallY = H - (tiny ? 146 : 172);
  btn(app, 28, smallY, smallW, 38, '天赋', '★' + save.talent.points, COL.purple, {
    onTap: function () { app.go('talent'); }
  });
  btn(app, 28 + smallW + 8, smallY, smallW, 38, '图鉴', '动作与相克', COL.green, {
    onTap: function () { app.go('codex'); }
  });
  btn(app, 28 + (smallW + 8) * 2, smallY, smallW, 38, '设置', '音效与教学', COL.dim, {
    onTap: function () { app.go('settings'); }
  });

  R.txt(ctx, 'v0.4.0 · PvE 可玩形态 · 18 拍 / 90 秒', W / 2, H - 40, 8.5, COL.faint, 'center', '400');
  if (app.saveError) R.txt(ctx, app.saveError, W / 2, H - 58, 8.5, COL.orange, 'center', '500');
}

/* ---------- 关卡选择 ---------- */

function drawLevelSelect(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  topBar(app, '章节 · 关卡', '主界面');
  R.txt(ctx, '天赋点 ' + app.save.talent.points, W - 14, 22, 10, COL.purple, 'right', '600');

  const tabs = levelsData.CHAPTERS;
  const tw = (W - 24 - 12) / 4;
  for (let i = 0; i < tabs.length; i++) {
    const x = 12 + i * (tw + 4);
    const on = app.chapter === tabs[i].id;
    R.fillRR(ctx, x, 52, tw, 34, 9, on ? 'rgba(90,215,255,0.14)' : 'rgba(255,255,255,0.04)');
    R.strokeRR(ctx, x, 52, tw, 34, 9, on ? COL.cyan : COL.line, on ? 1.5 : 1);
    R.txt(ctx, '第' + tabs[i].id + '章', x + tw / 2, 65, 10.5, on ? COL.cyan : COL.text, 'center', '700');
    R.txt(ctx, tabs[i].subtitle, x + tw / 2, 78, 7.5, on ? COL.dim : COL.faint, 'center', '400');
    (function (ch) {
      hit(app, x, 52, tw, 34, function () { app.chapter = ch; });
    })(tabs[i].id);
  }

  let y = 96;
  const levels = levelsData.chapterLevels(app.chapter);
  for (let i = 0; i < levels.length; i++) {
    const lv = levels[i];
    const unlocked = app.levelUnlocked(lv.id);
    const cleared = app.levelCleared(lv.id);
    const stars = app.levelStars(lv.id);
    const isNext = app.nextPlayableId() === lv.id;
    R.fillRR(ctx, 12, y, W - 24, 56, 11, cleared ? 'rgba(91,228,155,0.06)' : 'rgba(255,255,255,0.035)');
    R.strokeRR(ctx, 12, y, W - 24, 56, 11, isNext ? COL.cyan : (unlocked ? COL.line : 'rgba(255,255,255,0.05)'), isNext ? 1.6 : 1);
    R.fillRR(ctx, 20, y + 12, 44, 32, 8, unlocked ? 'rgba(90,215,255,0.10)' : 'rgba(255,255,255,0.03)');
    R.txt(ctx, lv.id, 42, y + 24, 12, unlocked ? COL.text : COL.faint, 'center', '700');
    R.txt(ctx, unlocked ? lv.title : '未解锁', 74, y + 20, 12, unlocked ? COL.text : COL.faint, 'left', '700');
    const prevId = i > 0
      ? levels[i - 1].id
      : (lv.chapter > 1 ? levelsData.chapterLevels(lv.chapter - 1).slice(-1)[0].id : '前置关卡');
    const sub = unlocked ? lv.teach : ('前置：' + prevId);
    const subLines = R.wrap(ctx, sub, W - 74 - 86, 8, '400');
    R.txt(ctx, subLines[0] || '', 74, y + 38, 8, unlocked ? COL.dim : COL.faint, 'left', '400');
    if (stars) R.txt(ctx, '★★★'.slice(0, stars) + '☆☆☆'.slice(0, 3 - stars), W - 22, y + 18, 12, COL.yellow, 'right', '700');
    else if (cleared) R.txt(ctx, '已通', W - 22, y + 18, 9, COL.green, 'right', '600');
    else if (unlocked) R.txt(ctx, isNext ? '下一关' : '可挑战', W - 22, y + 18, 8.5, isNext ? COL.cyan : COL.dim, 'right', '600');
    if (lv.challenge) R.txt(ctx, '挑战关 · 不计首通率', W - 22, y + 38, 8, COL.orange, 'right', '500');
    else if (cleared) R.txt(ctx, '最佳 ' + (app.levelBestBeats(lv.id) || '—') + ' 拍', W - 22, y + 38, 8, COL.faint, 'right', '400');
    if (unlocked) {
      (function (id) {
        hit(app, 12, y, W - 24, 56, function () { app.openBrief(id); });
      })(lv.id);
    } else {
      (function (lv2) {
        hit(app, 12, y, W - 24, 56, function () {
          const idx = levels.indexOf(lv2);
          let prev = idx > 0 ? levels[idx - 1] : null;
          if (!prev && lv2.chapter > 1) {
            const prevChapter = levelsData.chapterLevels(lv2.chapter - 1);
            prev = prevChapter[prevChapter.length - 1];
          }
          app.toast('未解锁：先通过 ' + (prev ? prev.id : '前置关卡'));
        });
      })(lv);
    }
    y += 62;
  }

  const overall = app.overall();
  R.txt(ctx, '总进度 ' + overall.cleared + '/' + overall.total + ' · ★' + overall.stars + '/60 · 总星 ≥' +
    campaign.TOTAL_STAR_TARGET + ' 得 +' + campaign.TOTAL_STAR_POINTS, W / 2, H - 34, 8.5, COL.faint, 'center', '400');
}

/* ---------- 关卡简报 ---------- */

function drawBrief(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  const lv = levelsData.byId(app.levelId);
  if (!lv) { app.go('levelSelect'); return; }
  const tiny = H < 520;
  const compact = H < 600;
  topBar(app, '关卡简报', '关卡选择');
  R.txt(ctx, lv.id + ' · ' + lv.title, 20, tiny ? 62 : 70, tiny ? 17 : 20, COL.text, 'left', '800');
  R.txt(ctx, '第 ' + lv.chapter + ' 章 · 第 ' + lv.index + ' 关', 20, tiny ? 82 : 92, 9.5, COL.dim, 'left', '500');

  const catY = tiny ? 130 : (compact ? 160 : 186);
  R.drawCat(ctx, { x: 86, y: catY, facing: 1, body: '#f4dfbe', accent: COL.cyan, fear: 0, idx: 0, scale: tiny ? 0.66 : 0.82 });
  R.drawCat(ctx, { x: W - 86, y: catY, facing: -1, body: '#aeb9c9', accent: '#ffb054', fear: 0, idx: 1, scale: tiny ? 0.66 : 0.82 });
  R.txt(ctx, '白爪', 86, catY + (tiny ? 46 : 60), 10, COL.cyan, 'center', '700');
  R.txt(ctx, '黑尾', W - 86, catY + (tiny ? 46 : 60), 10, COL.orange, 'center', '700');

  let cx = 20;
  const cy = tiny ? 192 : (compact ? 240 : 268);
  cx += chip(app, cx, cy, 'AI ' + lv.ai, COL.purple) + 6;
  cx += chip(app, cx, cy, strings.PERSONAS[lv.persona] + '型', COL.orange) + 6;
  cx += chip(app, cx, cy, '起始 ' + strings.BANDS[lv.startGap >= 4 ? 'far' : (lv.startGap === 3 ? 'mid' : (lv.startGap === 2 ? 'near' : 'line'))], COL.cyan) + 6;

  cx = 20;
  const cy2 = cy + 26;
  cx += chip(app, cx, cy2, '后退余量 ' + lv.retreat + ' 格', COL.dim) + 6;
  cx += chip(app, cx, cy2, lv.humans ? ('人类事件 ' + lv.humans + ' 次') : '无人类事件', lv.humans ? COL.red : COL.dim) + 6;
  chip(app, cx, cy2, lv.noRematch ? '双输直接判负' : '双输可重赛 1 次', lv.noRematch ? COL.red : COL.green);
  if (lv.challenge && !tiny) chip(app, 20, cy2 + 24, '挑战关：高风险，不计入首通率', COL.orange, true);

  const teachY = tiny ? 242 : (compact ? 292 : 330);
  const teachH = tiny ? 66 : 92;
  R.fillRR(ctx, 16, teachY, W - 32, teachH, 12, 'rgba(90,215,255,0.05)');
  R.strokeRR(ctx, 16, teachY, W - 32, teachH, 12, 'rgba(90,215,255,0.16)', 1);
  R.txt(ctx, app.save.settings.tutorial ? '本关只教一件事' : '教学提示已关闭', 28, teachY + 18, 9, app.save.settings.tutorial ? COL.cyan : COL.faint, 'left', '700');
  if (demos.hasDemo(lv.id)) {
    R.txt(ctx, '教学示范 ▸', W - 28, teachY + 18, 8.5, COL.orange, 'right', '700');
    hit(app, W - 100, teachY + 6, 72, 18, function () { app.openDemo(lv.id, 'brief'); });
  }
  const teachText = app.save.settings.tutorial ? lv.teach : '可在设置里重新开启教学提示；本关目标仍是「' + lv.title + '」。';
  const lines = R.wrap(ctx, teachText, W - 56, 9.6, '400');
  for (let i = 0; i < lines.length && i < (tiny ? 3 : 4); i++) {
    R.txt(ctx, lines[i], 28, teachY + 38 + i * 14, 9.6, COL.text, 'left', '400');
  }

  R.txt(ctx, '动作：' + lv.actions.map(function (a) { return strings.ACTIONS[a].label; }).join(' / '), 20, H - 166, 8.6, COL.dim, 'left', '400');
  R.txt(ctx, '守势：' + lv.guardParts.map(function (p) { return strings.PARTS[p].label; }).join(' / ') + (lv.gum ? ' · 口香糖可用' : ' · 本关无口香糖'), 20, H - 150, 8.6, COL.dim, 'left', '400');

  btn(app, 20, H - 128, W - 40, 48, '开始对局', '遭遇 → 每拍选招 → 同时揭示', COL.cyan, {
    primary: true, onTap: function () { app.startLevel(lv.id); }
  });
  btn(app, 20, H - 72, W - 40, 40, '返回关卡选择', '', COL.dim, { onTap: function () { app.go('levelSelect'); } });
}

/* ---------- 对局 ---------- */

function currentPlan(app) {
  return app.plan;
}

function drawMatch(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  const view = app.view;
  if (!view) return;
  const plan = currentPlan(app);
  const reveal = view.reveal && (view.phase === 'reveal' || view.phase === 'ended');

  // 顶部
  ctx.fillStyle = 'rgba(9,13,21,0.86)';
  ctx.fillRect(0, 0, W, 44);
  R.fillRR(ctx, 8, 10, 46, 24, 8, 'rgba(255,255,255,0.06)');
  R.txt(ctx, '菜单', 31, 22, 10, COL.dim, 'center', '600');
  hit(app, 8, 10, 46, 24, function () { app.togglePause(); });
  R.txt(ctx, '第 ' + view.beat + ' / ' + view.maxBeats + ' 拍', W / 2, 15, 11, COL.text, 'center', '700');
  R.txt(ctx, view.mode === 'hotseat' ? '同桌对战' : ('AI ' + (app.level ? app.level.ai : '')), W / 2, 32, 8.5, COL.dim, 'center', '500');

  if (view.phase === 'select' && (view.mode === 'pve' || app.save.settings.hotseatTimer)) {
    const secs = Math.max(0, app.timeLeftMs / 1000);
    const panic = app.timeLeftMs < 1200;
    R.txt(ctx, '选招 ' + secs.toFixed(1) + 's', W - 46, 15, 10, panic ? COL.red : COL.cyan, 'right', '700');
    R.fillRR(ctx, W - 46, 26, 42, 4, 2, 'rgba(255,255,255,0.08)');
    const frac = Math.max(0, Math.min(1, app.timeLeftMs / Math.max(1, app.beatLimitMs)));
    R.fillRR(ctx, W - 46, 26, 42 * frac, 4, 2, panic ? COL.red : COL.cyan);
  }

  // 恐惧条：当前操作方看精确值，另一方只有档位与档内强度
  const cA = view.cats.A;
  const cB = view.cats.B;
  const barX = 16;
  const barW = 138;
  if (view.side === 'A') {
    R.drawFearBarSelf(ctx, barX, 64, barW, cA.name, cA.fearDraw, strings.TIERS[cA.tier]);
    R.drawFearBarOpp(ctx, W - 16 - barW, 64, barW, cB.name, tierIndex(cB.tier), strings.TIERS[cB.tier], view.opp.inner);
  } else {
    R.drawFearBarOpp(ctx, barX, 64, barW, cA.name, tierIndex(cA.tier), strings.TIERS[cA.tier], view.opp.inner);
    R.drawFearBarSelf(ctx, W - 16 - barW, 64, barW, cB.name, cB.fearDraw, strings.TIERS[cB.tier]);
  }

  // 站位
  drawArena(app, view);

  // 状态条：左右各显示公开信息
  const statusY = H < 520 ? 176 : (H < 600 ? 218 : 254);
  drawCatStatus(app, cA, 16, statusY, 'left', COL.cyan);
  drawCatStatus(app, cB, W - 16, statusY, 'right', COL.orange);

  if (app.encounterUntil && Date.now() < app.encounterUntil) {
    drawEncounter(app);
    return;
  }
  if (view.phase === 'humanWarn') {
    drawHumanWarn(app);
    return;
  }
  if (reveal) drawRevealPanel(app, view);
  else drawSelectPanel(app, view);
  if (app.paused) drawPause(app);
  if (app.handover && app.handover.show) drawHandover(app);
}

function drawEncounter(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  ctx.fillStyle = 'rgba(3,5,9,0.72)';
  ctx.fillRect(0, 0, W, H);
  const left = Math.max(0, app.encounterUntil - Date.now());
  const p = 1 - left / 1200;
  R.txt(ctx, '遭遇', W / 2, H * 0.36, 26, COL.text, 'center', '800');
  R.txt(ctx, '两只猫在巷口对上眼。看清站位，准备第一拍。', W / 2, H * 0.36 + 30, 9.5, COL.dim, 'center', '400');
  R.fillRR(ctx, 60, H * 0.36 + 54, W - 120, 6, 3, 'rgba(255,255,255,0.08)');
  R.fillRR(ctx, 60, H * 0.36 + 54, (W - 120) * Math.max(0, Math.min(1, p)), 6, 3, COL.cyan);
  R.txt(ctx, '这一拍不可操作', W / 2, H * 0.36 + 78, 8, COL.faint, 'center', '400');
}

function tierIndex(tier) {
  return Math.max(0, ['steady', 'tense', 'shaky', 'panic', 'fled'].indexOf(tier));
}

function drawCatStatus(app, cat, x, y, align, color) {
  const items = [];
  if (cat.breakPart) items.push(['露 ' + strings.PARTS[cat.breakPart].label, COL.red]);
  for (let i = 0; i < cat.marks.length; i++) {
    const left = cat.markLeft && cat.markLeft[i] ? cat.markLeft[i] : 0;
    items.push(['标 ' + strings.PARTS[cat.marks[i]].label + (left ? left + '拍' : ''), COL.purple]);
  }
  if (cat.comboStage) {
    items.push(['连招 ' + (cat.comboStage === 1 ? '脸压' : '吼开') + (cat.comboLeft ? ' ' + cat.comboLeft + '拍' : ''), COL.yellow]);
  }
  const list = items.slice(0, 3);
  if (align === 'right') {
    let cx = x;
    for (let i = list.length - 1; i >= 0; i--) {
      const w = R.measure(app.ctx, list[i][0], 8, '600') + 12;
      cx -= w;
      chip(app, cx, y, list[i][0], list[i][1], true);
      cx -= 4;
    }
  } else {
    let cx = x;
    for (let i = 0; i < list.length; i++) {
      cx += chip(app, cx, y, list[i][0], list[i][1], true) + 4;
    }
  }
  if (!list.length) {
    R.txt(app.ctx, cat.name, align === 'right' ? x : x, y + 7, 8, color, align, '700');
  }
}

function drawArena(app, view) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  const band = view.band;
  const gapMap = { far: 4, mid: 3, near: 2, line: 1, contact: 0 };
  const gap = gapMap[band] === undefined ? 4 : gapMap[band];
  const tiny = H < 520;
  const compact = H < 600;
  const cy = tiny ? 112 : (compact ? 140 : 168);
  const off = (tiny ? 30 : (compact ? 36 : 42)) + gap * (tiny ? 18 : (compact ? 21 : 24));
  const lx = W / 2 - off;
  const rx = W / 2 + off;
  const scale = (tiny ? 0.72 : (compact ? 0.84 : 0.92)) - gap * 0.035;

  // 影子接触区
  ctx.fillStyle = 'rgba(90,215,255,0.05)';
  ctx.beginPath();
  ctx.ellipse(W / 2, cy + 44, off + 30, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  // 视线锥
  ctx.strokeStyle = 'rgba(90,215,255,0.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(lx + 22, cy - 22);
  ctx.lineTo(W / 2 + 18, cy + 20);
  ctx.moveTo(lx + 22, cy - 22);
  ctx.lineTo(W / 2 - 18, cy + 4);
  ctx.moveTo(rx - 22, cy - 22);
  ctx.lineTo(W / 2 - 18, cy + 20);
  ctx.moveTo(rx - 22, cy - 22);
  ctx.lineTo(W / 2 + 18, cy + 4);
  ctx.stroke();

  const skinA = app.isHotseat ? (CAT_SKINS[app.hotseat.cat1] || CAT_SKINS[0]) : CAT_SKINS[0];
  const skinB = app.isHotseat ? (CAT_SKINS[app.hotseat.cat2] || CAT_SKINS[1]) : CAT_SKINS[1];
  R.drawCat(ctx, { x: lx, y: cy, facing: 1, body: skinA.body, accent: skinA.accent, fear: view.cats.A.fearDraw, idx: 0, scale: scale, highlight: view.phase === 'select' });
  R.drawCat(ctx, { x: rx, y: cy, facing: -1, body: skinB.body, accent: skinB.accent, fear: view.cats.B.fearDraw, idx: 1, scale: scale });

  const bandColor = band === 'contact' ? COL.red : (band === 'line' ? COL.orange : (band === 'near' ? COL.yellow : COL.cyan));
  const labelY = cy + (tiny ? 52 : 58);
  R.fillRR(ctx, W / 2 - 44, labelY, 88, 18, 9, 'rgba(255,255,255,0.05)');
  R.txt(ctx, '站位 · ' + strings.BANDS[band], W / 2, labelY + 9, 9.5, bandColor, 'center', '700');
  if (band === 'line' || band === 'contact') {
    R.txt(ctx, band === 'contact' ? '接触区重叠' : '接触区相切 · 再上前即接触', W / 2, labelY - 12, 8, band === 'contact' ? COL.red : COL.orange, 'center', '500');
  }
}

function drawSelectPanel(app, view) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  const plan = app.plan;
  const tiny = H < 520;
  const compact = H < 600;
  const y0 = tiny ? 196 : (compact ? 232 : 268);
  R.fillRR(ctx, 0, y0, W, H - y0 + 2, 16, COL.panel);
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.beginPath();
  ctx.moveTo(0, y0);
  ctx.lineTo(W, y0);
  ctx.stroke();

  const sideName = view.mode === 'hotseat' ? (app.currentSide() === 'A' ? app.hotseat.p1 : app.hotseat.p2) : '你';
  R.txt(ctx, sideName + ' 出招', 14, y0 + 18, 12, COL.text, 'left', '700');
  R.txt(ctx, view.clampBeat ? '人类夹击拍：只能贴脸 / 棘背 / 后撤' : '1 动作 + 2 守势' + (app.level && app.level.gum ? ' + 口香糖' : ''), W - 14, y0 + 18, 8.5, view.clampBeat ? COL.red : COL.faint, 'right', '500');

  const avail = ACTION_ORDER.filter(function (a) {
    return app.level ? app.level.actions.indexOf(a) >= 0 : true;
  });
  const cols = avail.length <= 4 ? 2 : 3;
  const gap = tiny ? 4 : 6;
  const aw = (W - 24 - gap * (cols - 1)) / cols;
  const ah = tiny ? 34 : (H < 640 ? 42 : 46);
  const startY = y0 + (tiny ? 24 : 30);
  for (let i = 0; i < avail.length; i++) {
    const action = avail[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = 12 + col * (aw + gap);
    const y = startY + row * (ah + gap);
    const legal = app.legal.indexOf(action) >= 0;
    const selected = plan.action === action;
    const accent = selected ? COL.cyan : (legal ? COL.line : 'rgba(255,255,255,0.06)');
    R.fillRR(ctx, x, y, aw, ah, 9, selected ? 'rgba(90,215,255,0.14)' : (legal ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.02)'));
    R.strokeRR(ctx, x, y, aw, ah, 9, accent, selected ? 1.8 : 1);
    R.txt(ctx, strings.ACTIONS[action].label, x + aw / 2, y + (tiny ? 13 : 17), tiny ? 11 : 13, selected ? COL.cyan : (legal ? COL.text : COL.faint), 'center', '700');
    R.txt(ctx, legal ? strings.ACTIONS[action].tag : '当前不可用', x + aw / 2, y + (tiny ? 27 : 34), tiny ? 7 : 7.5, legal ? COL.dim : COL.faint, 'center', '400');
    if (legal) {
      (function (a) { hit(app, x, y, aw, ah, function () { app.pickAction(a); }); })(action);
    }
  }
  const rows = Math.ceil(avail.length / cols);
  let y = startY + rows * (ah + gap) + 2;

  // 目标选择
  if (plan.action === 'face' || plan.action === 'gaze') {
    R.txt(ctx, plan.action === 'face' ? '贴哪个部位？' : '盯哪里？指眼会触发眼神交汇', 14, y + 8, 8.8, plan.action === 'gaze' ? COL.orange : COL.dim, 'left', '600');
    const parts = plan.action === 'face' ? PART_ORDER : ['throat', 'eye'];
    const tw = (W - 24 - 6 * (parts.length - 1)) / parts.length;
    const th = tiny ? 26 : 30;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const x = 12 + i * (tw + 6);
      const sel = plan.faceTarget === part || plan.gazeTarget === part;
      const danger = plan.action === 'gaze' && part === 'eye';
      const color = danger ? COL.red : COL.cyan;
      R.fillRR(ctx, x, y + 18, tw, th, 8, sel ? (danger ? 'rgba(255,93,115,0.16)' : 'rgba(90,215,255,0.14)') : 'rgba(255,255,255,0.04)');
      R.strokeRR(ctx, x, y + 18, tw, th, 8, sel ? color : (danger ? 'rgba(255,93,115,0.3)' : COL.line), sel ? 1.6 : 1);
      R.txt(ctx, strings.PARTS[part].label + (app.save.settings.colorBlind ? ' ' + strings.PARTS[part].shape : '') + (danger ? ' 险' : ''), x + tw / 2, y + (tiny ? 34 : 33), tiny ? 9 : 10, sel ? color : COL.text, 'center', '600');
      (function (p) { hit(app, x, y + 18, tw, th, function () { app.pickTarget(p); }); })(part);
    }
    y += tiny ? 46 : 54;
  } else if (plan.action) {
    R.txt(ctx, strings.ACTIONS[plan.action].desc, 14, y + 8, 8.2, COL.faint, 'left', '400');
    R.txt(ctx, actionInfo(plan.action), 14, y + 21, 7.8, 'rgba(140,154,177,0.9)', 'left', '500');
    y += 32;
  }

  // 守势
  const guardParts = app.level ? app.level.guardParts : PART_ORDER;
  R.txt(ctx, '守势 ' + plan.guards.length + '/2' + (guardParts.length === 2 ? '（本关固定）' : ' · 护住减伤'), 14, y + 6, 8.8, COL.dim, 'left', '600');
  const gw = (W - 24 - 6 * (guardParts.length - 1)) / guardParts.length;
  const gh = tiny ? 24 : 28;
  for (let i = 0; i < guardParts.length; i++) {
    const part = guardParts[i];
    const x = 12 + i * (gw + 6);
    const sel = plan.guards.indexOf(part) >= 0;
    R.fillRR(ctx, x, y + 18, gw, gh, 8, sel ? 'rgba(91,228,155,0.13)' : 'rgba(255,255,255,0.04)');
    R.strokeRR(ctx, x, y + 18, gw, gh, 8, sel ? COL.green : COL.line, sel ? 1.5 : 1);
    R.txt(ctx, (sel ? '✓ ' : '') + strings.PARTS[part].label + (app.save.settings.colorBlind ? ' ' + strings.PARTS[part].shape : ''), x + gw / 2, y + (tiny ? 33 : 32), tiny ? 9 : 9.5, sel ? COL.green : COL.text, 'center', '600');
    if (guardParts.length > 2) {
      (function (p) { hit(app, x, y + 18, gw, gh, function () { app.toggleGuard(p); }); })(part);
    }
  }
  y += tiny ? 46 : 54;

  // 口香糖 + 锁定
  const gumW = Math.round((W - 24) * 0.46);
  const gumEnabled = !!(app.level && app.level.gum);
  const gumReady = view.me.gumReady && gumEnabled;
  const gumSel = plan.gum && gumReady;
  const bottomH = tiny ? 36 : 42;
  R.fillRR(ctx, 12, y, gumW, bottomH, 10, gumSel ? 'rgba(91,228,155,0.16)' : (gumReady ? 'rgba(91,228,155,0.07)' : 'rgba(255,255,255,0.03)'));
  R.strokeRR(ctx, 12, y, gumW, bottomH, 10, gumReady ? COL.green : 'rgba(255,255,255,0.08)', gumReady ? 1.3 : 1);
  R.txt(ctx, gumSel ? '已嚼：回恐惧 · 挡一次' : (gumEnabled ? (gumReady ? '嚼口香糖' : '口香糖 CD') : '本关未开放'), 12 + gumW / 2, y + (tiny ? 13 : 15), tiny ? 9 : 10, gumReady ? COL.green : COL.faint, 'center', '700');
  R.txt(ctx, gumEnabled ? (gumReady ? '不占动作 · CD 10 拍' : ('还剩 ' + view.me.gumLeft + ' 拍')) : '1-2 起开放', 12 + gumW / 2, y + (tiny ? 26 : 30), tiny ? 7 : 7.8, COL.dim, 'center', '400');
  if (gumReady) hit(app, 12, y, gumW, bottomH, function () { app.toggleGum(); });

  const lockX = 12 + gumW + 8;
  const lockW = W - 24 - gumW - 8;
  const issue = app.planIssue();
  const canLock = !issue && view.phase === 'select' && !app.handover.show;
  btn(app, lockX, y, lockW, bottomH, app.lockLabel(), issue || (app.sideLabel() + ' 锁定'), COL.cyan, {
    disabled: !canLock,
    primary: canLock,
    onTap: function () { app.lockPlan(); }
  });

  if (!issue) {
    R.txt(ctx, view.mode === 'hotseat' ? '锁定后交接；双方都锁定才同时揭示' : '锁定后同时揭示', W / 2, y + (tiny ? 44 : 54), tiny ? 7.5 : 8.2, COL.faint, 'center', '500');
  }

  drawReadCard(app, view, y + (tiny ? 54 : 66));
}

function counterAction(action) {
  const all = ['face', 'roar', 'gaze', 'spine'];
  for (let i = 0; i < all.length; i++) {
    if (rules.counterOf(all[i]) === action) return all[i];
  }
  return null;
}

function drawReadCard(app, view, y) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  if (H - 12 - y < 48) return;

  const lines = [];
  if (view.opp.lastAction) {
    const bp = view.opp.breakPart ? '（露' + strings.PARTS[view.opp.breakPart].label + '）' : '';
    const guard = view.opp.guard && view.opp.guard.length
      ? ' · 守 ' + view.opp.guard.map(function (p) { return strings.PARTS[p].label; }).join('/')
      : '';
    lines.push(['对方上一拍：' + strings.ACTIONS[view.opp.lastAction].label + bp + guard, COL.text]);
    const c = counterAction(view.opp.lastAction);
    if (c) {
      const usable = app.legal.indexOf(c) >= 0;
      lines.push(['相克可用：' + strings.ACTIONS[c].label + (usable ? '（本带可用）' : '（本带不可用）'), usable ? COL.green : COL.faint]);
    }
  } else {
    lines.push(['这是第一拍，没有上一拍可读。', COL.dim]);
  }
  const gumText = !app.level || !app.level.gum
    ? '本关未开放'
    : (view.me.gumReady ? '可用' : ('CD 剩 ' + view.me.gumLeft + ' 拍'));
  lines.push(['你的守势：' + (app.plan.guards || []).map(function (p) { return strings.PARTS[p].label; }).join('/') +
    ' · 口香糖：' + gumText, COL.dim]);
  if (view.cats && view.cats[view.side] && view.cats[view.side].comboStage) {
    lines.push(['你的连招窗口还开着：接吴继续。', COL.yellow]);
  } else if (view.cats && view.cats[view.side] && view.cats[view.side].marks.length) {
    lines.push(['你被标记：' + view.cats[view.side].marks.map(function (p) { return strings.PARTS[p].label; }).join('/') + '，先守或先打。', COL.purple]);
  }
  if (app.save.settings.tutorial && app.level && app.level.teach) {
    lines.push([app.level.teach, COL.faint]);
  }
  lines.push(['锁定后不可反悔；超时默认站定并沿用上一拍守势。', COL.faint]);

  const wrappedLines = lines.map(function (l) {
    return { parts: R.wrap(ctx, l[0], W - 48, 8.2, '400'), color: l[1] };
  });
  let total = 0;
  for (let i = 0; i < wrappedLines.length; i++) total += wrappedLines[i].parts.length;
  const h = Math.min(H - 12 - y, 30 + total * 11.5 + 14);

  R.fillRR(ctx, 12, y, W - 24, h, 10, 'rgba(255,255,255,0.025)');
  R.strokeRR(ctx, 12, y, W - 24, h, 10, 'rgba(255,255,255,0.06)', 1);
  R.txt(ctx, '读牌 · 公开信息', 24, y + 15, 8.5, COL.cyan, 'left', '700');
  const atk = ['face', 'roar', 'gaze', 'spine'].filter(function (a) { return app.legal.indexOf(a) >= 0; });
  R.txt(ctx, '本带攻击：' + (atk.length ? atk.map(function (a) { return strings.ACTIONS[a].label; }).join('/') : '无'), W - 24, y + 15, 7.8, COL.faint, 'right', '500');

  let ly = y + 32;
  for (let i = 0; i < wrappedLines.length; i++) {
    for (let j = 0; j < wrappedLines[i].parts.length && ly < y + h - 5; j++) {
      R.txt(ctx, wrappedLines[i].parts[j], 24, ly, 8.2, wrappedLines[i].color, 'left', '400');
      ly += 11.5;
    }
    ly += 2;
  }
}

function drawRevealPanel(app, view) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  const rev = view.reveal;
  const tiny = H < 520;
  const compact = H < 600;
  const y0 = tiny ? 190 : (compact ? 232 : 268);
  R.fillRR(ctx, 0, y0, W, H - y0 + 2, 16, COL.panel);
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.beginPath();
  ctx.moveTo(0, y0);
  ctx.lineTo(W, y0);
  ctx.stroke();

  R.txt(ctx, '第 ' + rev.beat + ' 拍 · 同时揭示', 14, y0 + 18, 12, COL.text, 'left', '700');
  R.txt(ctx, strings.BANDS[rev.bandBefore] + ' → ' + strings.BANDS[rev.bandAfter], W - 14, y0 + 18, 9, COL.dim, 'right', '500');

  const cardW = (W - 24 - 8) / 2;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 'A' : 'B';
    const a = rev.actions[side];
    const x = 12 + i * (cardW + 8);
    const cardH = tiny ? 42 : 48;
    R.fillRR(ctx, x, y0 + 26, cardW, cardH, 9, side === 'A' ? 'rgba(90,215,255,0.06)' : 'rgba(255,176,84,0.06)');
    R.strokeRR(ctx, x, y0 + 26, cardW, cardH, 9, side === 'A' ? 'rgba(90,215,255,0.3)' : 'rgba(255,176,84,0.3)', 1);
    const name = side === 'A' ? view.names.A : view.names.B;
    R.txt(ctx, name, x + 8, y0 + (tiny ? 36 : 40), tiny ? 8 : 8.5, side === 'A' ? COL.cyan : COL.orange, 'left', '700');
    R.txt(ctx, actionText(a), x + 8, y0 + (tiny ? 51 : 56), tiny ? 10 : 12, COL.text, 'left', '700');
    R.txt(ctx, '守 ' + a.guard.map(function (p) { return strings.PARTS[p].label; }).join('/') + (a.gum ? ' · 嚼' : ''), x + 8, y0 + (tiny ? 64 : 70), tiny ? 7 : 7.5, COL.dim, 'left', '400');
  }

  let y = y0 + (tiny ? 74 : 88);
  const btnH = tiny ? 38 : 44;
  const miniH = tiny ? 62 : 82;
  const miniY = H - btnH - 22 - miniH;
  const ledgerH = tiny ? 46 : 58;
  const ledgerY = miniY - ledgerH - 6;
  const maxY = ledgerY - 4;
  const lineH = 12.2;
  const lines = rev.lines || [];
  for (let i = 0; i < lines.length && y < maxY - 2; i++) {
    const color = lineColor(lines[i].c);
    const wrapped = R.wrap(ctx, lines[i].t, W - 40, 8.8, '400');
    for (let j = 0; j < wrapped.length && y < maxY - 2; j++) {
      if (j === 0) R.circle(ctx, 18, y - 1, 1.8, color);
      R.txt(ctx, wrapped[j], 26, y, 8.8, j === 0 ? color : 'rgba(220,228,240,0.72)', 'left', '400');
      y += lineH;
    }
  }
  if (y >= maxY - 2 && lines.length) R.txt(ctx, '…', W - 18, maxY, 9, COL.faint, 'right', '400');
  const jumped = rev.tierAfter.A !== rev.tierBefore.A || rev.tierAfter.B !== rev.tierBefore.B;
  R.txt(ctx, jumped ? '有猫跳档：下一拍的守势与压线要重新算。' : '双方都没跳档：优势还没拉开。', W / 2, Math.min(maxY - 8, y + 16), 8.5, jumped ? COL.yellow : COL.faint, 'center', '500');
  drawRevealLedger(app, rev, ledgerY, ledgerH);
  drawRevealTiers(app, view, rev, miniY, miniH);

  const label = rev.outcome ? '查看结算' : '下一拍';
  hit(app, 0, 0, W, H, function () { app.advanceFromReveal(); });
  btn(app, 12, H - btnH - 12, W - 24, btnH, label, rev.outcome ? reasonShort(rev.outcome) : '点这里或稍候自动继续', rev.outcome ? COL.red : COL.cyan, {
    primary: true,
    onTap: function () { app.advanceFromReveal(); }
  });
}

function drawRevealLedger(app, rev, y, h) {
  const ctx = app.ctx;
  const W = app.W;
  R.fillRR(ctx, 12, y, W - 24, h, 9, 'rgba(255,255,255,0.025)');
  R.strokeRR(ctx, 12, y, W - 24, h, 9, 'rgba(255,255,255,0.06)', 1);
  R.txt(ctx, '下一拍情报', 22, y + 12, 8, COL.cyan, 'left', '700');
  const guardText = function (side) {
    const guards = rev.actions[side].guard || [];
    return guards.map(function (p) { return strings.PARTS[p].label; }).join('/');
  };
  R.txt(ctx, '守势：' + app.view.names.A + ' ' + guardText('A') + ' · ' + app.view.names.B + ' ' + guardText('B'), 22, y + 28, 8, COL.dim, 'left', '500');
  const atk = rules.actionsForBand(rev.bandAfter).filter(function (a) {
    return rules.isAttack(a) && (!app.level || app.level.actions.indexOf(a) >= 0);
  }).map(function (a) { return strings.ACTIONS[a].label; }).join('/');
  R.txt(ctx, '站位 ' + strings.BANDS[rev.bandAfter] + ' · 攻击可用：' + (atk || '无'), 22, y + 44, 8, COL.faint, 'left', '500');
}

function drawRevealTiers(app, view, rev, y, h) {
  const ctx = app.ctx;
  const W = app.W;
  R.fillRR(ctx, 12, y, W - 24, h, 10, 'rgba(255,255,255,0.025)');
  R.strokeRR(ctx, 12, y, W - 24, h, 10, 'rgba(255,255,255,0.06)', 1);
  R.txt(ctx, '外泄档位（只给档，不给数字）', 22, y + 13, 8, COL.faint, 'left', '600');
  const rows = [
    { side: 'A', name: view.names.A, color: COL.cyan },
    { side: 'B', name: view.names.B, color: COL.orange }
  ];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const ry = y + 33 + i * 22;
    R.txt(ctx, r.name, 22, ry, 8.5, r.color, 'left', '700');
    const before = rev.tierBefore[r.side];
    const after = rev.tierAfter[r.side];
    const beforeIdx = tierIndex(before);
    const afterIdx = tierIndex(after);
    const segX = 96;
    for (let p = 0; p < 4; p++) {
      R.fillRR(ctx, segX + p * 22, ry - 4, 18, 8, 4, p < afterIdx ? R.tierColor(p + 1) : 'rgba(255,255,255,0.09)');
    }
    R.txt(ctx, strings.TIERS[before] + ' → ' + strings.TIERS[after], W - 22, ry, 8.5,
      beforeIdx === afterIdx ? COL.dim : COL.yellow, 'right', '600');
  }
}

function actionText(a) {
  if (!a || !a.action) return '—';
  let s = strings.ACTIONS[a.action].label;
  if (a.action === 'face') s += '→' + strings.PARTS[a.faceTarget].label;
  else if (a.action === 'gaze') s += a.gazeTarget === 'eye' ? '→眼(险)' : '→喉';
  return s;
}

function actionInfo(action) {
  const bands = {
    face: ['near', 'line'],
    roar: ['far', 'mid', 'near'],
    gaze: ['far', 'mid', 'near'],
    spine: ['mid', 'near', 'line'],
    advance: ['far', 'mid', 'near', 'line'],
    retreat: ['far', 'mid', 'near', 'line']
  }[action] || [];
  const bandText = bands.map(function (b) { return strings.BANDS[b].replace('带', ''); }).join('/');
  if (action === 'advance') return '可用 ' + bandText + ' · 接近押注 · 双输高风险';
  if (action === 'retreat') return '可用 ' + bandText + ' · 消耗后退余量';
  const bp = rules.breakPartOf(action);
  const counters = rules.counterOf(action);
  let counteredBy = '';
  ['face', 'roar', 'gaze', 'spine'].forEach(function (a) {
    if (rules.counterOf(a) === action) counteredBy = a;
  });
  return '可用 ' + bandText + ' · 露' + strings.PARTS[bp].label +
    (counters ? ' · 克' + strings.ACTIONS[counters].label : '') +
    (counteredBy ? ' · 被' + strings.ACTIONS[counteredBy].label + '克' : '');
}

function lineColor(c) {
  if (c === 'danger') return COL.red;
  if (c === 'heal') return COL.green;
  if (c === 'warn') return COL.yellow;
  if (c === 'purple') return COL.purple;
  if (c === 'dim') return COL.faint;
  return COL.text;
}

function reasonShort(outcome) {
  if (!outcome) return '';
  return strings.OUTCOME[outcome.kind + (outcome.kind === 'single' ? '' : '')] || outcome.reason || '本局结束';
}

function drawHumanWarn(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  const left = Math.max(0, app.match.humanWarnUntil - Date.now());
  const p = 1 - left / Math.max(1, app.match.cfg.humanWarnMs);
  ctx.fillStyle = 'rgba(255,93,115,' + (0.05 + 0.05 * Math.sin(Date.now() / 180)).toFixed(3) + ')';
  ctx.fillRect(0, 0, W, H);
  const x = 30;
  const w = W - 60;
  const y = H * 0.34;
  R.fillRR(ctx, x, y, w, 166, 16, 'rgba(20,12,18,0.96)');
  R.strokeRR(ctx, x, y, w, 166, 16, 'rgba(255,93,115,0.45)', 1);
  R.txt(ctx, '远处有人影…', x + 18, y + 30, 17, COL.red, 'left', '700');
  R.txt(ctx, '脚步、影子、衣角。0.8 秒后插手。', x + 18, y + 56, 9.5, COL.dim, 'left', '400');
  R.fillRR(ctx, x + 18, y + 74, w - 36, 8, 4, 'rgba(255,255,255,0.07)');
  R.fillRR(ctx, x + 18, y + 74, (w - 36) * Math.max(0, Math.min(1, p)), 8, 4, 'rgba(255,93,115,0.75)');
  R.txt(ctx, '双方一起涨恐惧，距离压到贴线。', x + 18, y + 98, 9, COL.faint, 'left', '400');
  btn(app, x + 18, y + 116, w - 36, 34, app.humanRetreatQueued ? '已预约后撤' : '后撤（预约）',
    app.humanRetreatQueued ? '事件后自动选后撤' : '事件后不用再找按钮', COL.green, {
      onTap: function () { app.queueHumanRetreat(); }
    });
}

function drawPause(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  ctx.fillStyle = 'rgba(3,5,9,0.78)';
  ctx.fillRect(0, 0, W, H);
  hit(app, 0, 0, W, H, function () {});
  const x = 28;
  const w = W - 56;
  const y = H * 0.3;
  R.fillRR(ctx, x, y, w, 210, 16, '#121a2a');
  R.strokeRR(ctx, x, y, w, 210, 16, 'rgba(90,215,255,0.22)', 1);
  R.txt(ctx, '暂停', x + 20, y + 30, 18, COL.text, 'left', '700');
  R.txt(ctx, '对局已停表；返回后继续这一拍。', x + 20, y + 54, 9.5, COL.dim, 'left', '400');
  btn(app, x + 20, y + 72, w - 40, 40, '继续对局', '', COL.cyan, { primary: true, onTap: function () { app.paused = false; } });
  btn(app, x + 20, y + 120, w - 40, 34, '设置', '', COL.dim, { onTap: function () { app.openSettingsFromMatch(); } });
  btn(app, x + 20, y + 162, w - 40, 34, '退出本关', '本局不记录', COL.orange, { onTap: function () { app.quitMatch(); } });
}

function drawHandover(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  // 交接必须完全遮住上一方的动作/守势/口香糖，只保留遮罩与按钮的点击。
  ctx.fillStyle = '#05070b';
  ctx.fillRect(0, 0, W, H);
  hit(app, 0, 0, W, H, function () {});
  const x = 24;
  const w = W - 48;
  const y = H / 2 - 150;
  R.fillRR(ctx, x, y, w, 300, 18, '#121a2a');
  R.strokeRR(ctx, x, y, w, 300, 18, 'rgba(255,176,84,0.26)', 1);
  R.txt(ctx, app.handover.canBack ? '上一方已锁定' : '下一拍交接', x + 20, y + 30, 11, COL.dim, 'left', '500');
  R.txt(ctx, '把设备交给 ' + (app.handover.nextSide === 'A' ? app.hotseat.p1 : app.hotseat.p2), x + 20, y + 64, 21, COL.text, 'left', '700');
  R.txt(ctx, '动作、部位、守势与口香糖全部隐藏。', x + 20, y + 96, 9.5, COL.dim, 'left', '400');
  R.txt(ctx, '确认周围没人偷看，再继续。', x + 20, y + 114, 9.5, COL.dim, 'left', '400');
  R.txt(ctx, app.handover.nextSide === 'A' ? '左猫' : '右猫', W / 2, y + 160, 16, COL.orange, 'center', '700');
  btn(app, x + 20, y + 194, w - 40, 46, '我准备好了', '进入这一拍选招', COL.orange, {
    primary: true,
    onTap: function () { app.handoverGo(); }
  });
  if (app.handover.canBack) {
    btn(app, x + 20, y + 248, w - 40, 34, '返回修改上一方', '', COL.dim, {
      onTap: function () { app.handoverBack(); }
    });
  }
}

/* ---------- 结算 ---------- */

function drawResult(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  const res = app.resultView;
  if (!res) { app.go('levelSelect'); return; }
  R.drawBackground(ctx, W, H);
  ctx.fillStyle = 'rgba(3,5,9,0.55)';
  ctx.fillRect(0, 0, W, H);

  const tiny = H < 520;
  const compact = H < 600;
  // tight：短屏再叠挑战提示或双输提示时，纵向间距再收一档，保证不压按钮。
  const tight = tiny || (compact && (res.challenge || !!res.doubleNotice));
  const x = 16;
  const w = W - 32;
  const y = tiny ? 14 : 34;
  const h = H - (tiny ? 28 : 68);
  R.fillRR(ctx, x, y, w, h, tiny ? 14 : 20, '#0f1522');
  R.strokeRR(ctx, x, y, w, h, tiny ? 14 : 20, res.win ? 'rgba(91,228,155,0.35)' : 'rgba(255,93,115,0.35)', 1.2);

  const accent = res.win ? COL.green : (res.draw ? COL.yellow : COL.red);
  R.txt(ctx, res.isHotseat ? '同桌对战 · 结算' : ('第 ' + res.levelId + ' 关 · 结算'), x + 22, y + (tiny ? 20 : 26), 9.5, COL.dim, 'left', '600');
  R.txt(ctx, res.title, x + 22, y + (tiny ? 46 : 58), tiny ? 20 : 24, accent, 'left', '800');
  const reasonLines = R.wrap(ctx, res.reason, w - 44, 9.5, '400');
  let ry = y + (tiny ? 66 : 84);
  const reasonStep = tiny ? 12 : (compact ? 13 : 14);
  const reasonCap = tight ? 2 : 3;
  for (let i = 0; i < reasonLines.length && i < reasonCap; i++) {
    R.txt(ctx, reasonLines[i], x + 22, ry, 9, COL.dim, 'left', '400');
    ry += reasonStep;
  }

  if (res.challenge) {
    R.txt(ctx, '挑战关：高风险短局，不计入首通率门槛。', x + 22, ry + (tiny ? 2 : 4), 8.5, COL.orange, 'left', '500');
    ry += tiny ? 14 : (compact ? 16 : 18);
  }

  if (res.doubleNotice) {
    const nb = tiny ? 24 : (compact ? 26 : 30);
    R.fillRR(ctx, x + 20, ry + (tiny ? 2 : 4), w - 40, nb, 8, 'rgba(255,209,102,0.1)');
    R.txt(ctx, res.doubleNotice, x + 30, ry + (tiny ? 14 : 18), 9, COL.yellow, 'left', '600');
    ry += nb + (tiny ? 6 : 8);
  }

  // 恐惧曲线
  const curveY = ry + (tiny ? 6 : 10);
  const curveH = tiny ? 56 : (tight ? 74 : (compact ? 84 : 100));
  const curveTitleY = tiny ? 10 : 13;
  const curvePad = tiny ? 30 : (tight ? 34 : 40);
  R.fillRR(ctx, x + 20, curveY, w - 40, curveH, 10, 'rgba(255,255,255,0.03)');
  R.txt(ctx, '恐惧曲线（结算页公开数值）', x + 30, curveY + curveTitleY, 8.5, COL.faint, 'left', '500');
  drawCurve(app, x + 32, curveY + (tiny ? 18 : 24), w - 64, curveH - curvePad, res.curve);
  R.txt(ctx, res.names.A + ' ' + fmtFear(res.fear.A) + ' : ' + fmtFear(res.fear.B) + ' ' + res.names.B, x + w / 2, curveY + curveH - (tiny ? 6 : 8), 8.5, COL.dim, 'center', '500');

  let sy = curveY + curveH + (tiny ? 8 : 12);
  if (res.stars) {
    R.txt(ctx, '★★★'.slice(0, res.stars) + '☆☆☆'.slice(0, 3 - res.stars), x + 22, sy + 8, tiny ? 15 : 18, COL.yellow, 'left', '700');
    R.txt(ctx, res.starsText, x + 100, sy + 8, 9, COL.dim, 'left', '500');
    if (res.gainedPoints) R.txt(ctx, '天赋点 +' + res.gainedPoints, x + w - 22, sy + 8, 9, COL.purple, 'right', '600');
    if (res.rewardNote) R.txt(ctx, res.rewardNote, x + 100, sy + 21, 8, COL.purple, 'left', '500');
    sy += res.rewardNote ? (tight ? 30 : 38) : (tight ? 22 : 26);
  }
  R.txt(ctx, res.statsLine, x + 22, sy + 6, 8.5, COL.faint, 'left', '500');
  sy += tight ? 16 : 20;

  R.txt(ctx, '复盘', x + 22, sy + 8, 8.5, COL.cyan, 'left', '700');
  const reviewLines = R.wrap(ctx, res.review, w - 44, 9, '400');
  const reviewCap = tight ? 1 : 2;
  for (let i = 0; i < reviewLines.length && i < reviewCap; i++) {
    R.txt(ctx, reviewLines[i], x + 22, sy + (tiny ? 20 : 24) + i * 13, 9, COL.text, 'left', '400');
  }
  sy += tight ? 32 : 50;

  // 本局数据块
  const tiles = [
    ['拍数', String(res.beats || 0)],
    ['口香糖', String(res.gumCount || 0) + ' 次'],
    ['人类事件', String(res.humanCount || 0) + ' 次']
  ];
  const tileW = (w - 52) / 3;
  const tileH = tiny ? 38 : (tight ? 40 : (compact ? 42 : 46));
  for (let i = 0; i < tiles.length; i++) {
    const tx = x + 20 + i * (tileW + 6);
    R.fillRR(ctx, tx, sy + 4, tileW, tileH, 9, 'rgba(255,255,255,0.035)');
    R.txt(ctx, tiles[i][0], tx + tileW / 2, sy + (tiny ? 15 : 18), 8, COL.faint, 'center', '500');
    R.txt(ctx, tiles[i][1], tx + tileW / 2, sy + (tiny ? 30 : 36), 13, COL.text, 'center', '700');
  }
  sy += tileH + (tight ? 8 : (compact ? 10 : 12));
  if (res.nextId) {
    R.txt(ctx, '下一关：' + res.nextId + ' · ' + res.nextTitle, x + 22, sy + 8, 8.8, COL.cyan, 'left', '600');
  } else if (res.isHotseat) {
    R.txt(ctx, '热座记录已保存：累计 ' + app.save.hotseat.games + ' 局', x + 22, sy + 8, 8.5, COL.faint, 'left', '500');
  }

  const btnY = y + h - (res.isHotseat ? (tiny ? 100 : 120) : (tiny ? 84 : (compact ? 96 : 104)));
  if (res.isHotseat) {
    btn(app, x + 20, btnY, w - 40, tiny ? 40 : 46, '再来一局', '保留双方名字', COL.cyan, { primary: true, onTap: function () { app.hotseatAgain(); } });
    btn(app, x + 20, btnY + (tiny ? 44 : 56), w - 40, tiny ? 28 : 34, '回大厅', '', COL.dim, { onTap: function () { app.openHotseat(); } });
    btn(app, x + 20, btnY + (tiny ? 76 : 98), w - 40, tiny ? 24 : 30, '回主界面', '', COL.faint, { onTap: function () { app.go('title'); } });
  } else {
    btn(app, x + 20, btnY, w - 40, tiny ? 40 : 46, res.primaryLabel, res.primarySub, res.win ? COL.cyan : COL.orange, {
      primary: true, disabled: !res.primaryAction, onTap: res.primaryAction || function () {}
    });
    btn(app, x + 20, btnY + (tiny ? 44 : 56), (w - 48) / 2, tiny ? 30 : 36, res.replayable ? '回关卡选择' : '重试', res.replayable ? '本局作废中' : '无消耗', COL.orange, {
      onTap: res.replayable ? function () { app.go('levelSelect'); } : function () { app.retryLevel(); }
    });
    btn(app, x + 20 + (w - 48) / 2 + 8, btnY + (tiny ? 44 : 56), (w - 48) / 2, tiny ? 30 : 36, '关卡选择', '', COL.dim, { onTap: function () { app.go('levelSelect'); } });
  }
}

function fmtFear(v) {
  const r = Math.round(v * 10) / 10;
  return (r % 1 === 0) ? String(Math.round(r)) : r.toFixed(1);
}

function drawCurve(app, x, y, w, h, curve) {
  const ctx = app.ctx;
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(x, y + (h * i) / 4);
    ctx.lineTo(x + w, y + (h * i) / 4);
    ctx.stroke();
  }
  if (!curve || !curve.length) return;
  const n = Math.max(1, curve.length - 1);
  const draw = function (key, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < curve.length; i++) {
      const px = x + (w * i) / n;
      const py = y + h - (h * Math.max(0, Math.min(100, curve[i][key]))) / 100;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  };
  draw('A', COL.cyan);
  draw('B', COL.orange);
}

/* ---------- 设置 ---------- */

function drawSettings(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  topBar(app, '设置', '返回');
  const rows = [
    ['sound', '音效', '无外部音频资源，开关仅记录'],
    ['vibrate', '震动', 'tt.vibrateShort'],
    ['tutorial', '教学提示', '简报与首拍提示'],
    ['colorBlind', '色盲模式', '部位加形状标识'],
    ['hotseatTimer', '热座倒计时', '默认关闭，开启后每拍 3 秒']
  ];
  let y = 68;
  for (let i = 0; i < rows.length; i++) {
    const key = rows[i][0];
    const on = !!app.save.settings[key];
    R.fillRR(ctx, 16, y, W - 32, 48, 10, 'rgba(255,255,255,0.035)');
    R.txt(ctx, rows[i][1], 30, y + 18, 11.5, COL.text, 'left', '600');
    R.txt(ctx, rows[i][2], 30, y + 34, 8, COL.faint, 'left', '400');
    R.fillRR(ctx, W - 72, y + 15, 40, 20, 10, on ? 'rgba(91,228,155,0.22)' : 'rgba(255,255,255,0.08)');
    R.circle(ctx, on ? W - 42 : W - 62, y + 25, 7, on ? COL.green : COL.faint);
    (function (k) {
      hit(app, 16, y, W - 32, 48, function () {
        app.save.settings[k] = !app.save.settings[k];
        app.persist();
      });
    })(key);
    y += 54;
  }

  R.fillRR(ctx, 16, y, W - 32, 48, 10, 'rgba(255,255,255,0.035)');
  R.txt(ctx, '文字大小', 30, y + 18, 11.5, COL.text, 'left', '600');
  R.txt(ctx, '当前 ×' + (app.save.settings.fontScale || 1).toFixed(1), 30, y + 34, 8, COL.faint, 'left', '400');
  R.txt(ctx, '点击切换', W - 30, y + 24, 9, COL.cyan, 'right', '600');
  hit(app, 16, y, W - 32, 48, function () {
    const cur = app.save.settings.fontScale || 1;
    const next = cur >= 1.2 ? 1 : Math.round((cur + 0.1) * 10) / 10;
    app.save.settings.fontScale = next;
    app.persist();
  });
  y += 58;

  R.fillRR(ctx, 16, y, W - 32, 48, 10, app.settingsConfirm ? 'rgba(255,93,115,0.14)' : 'rgba(255,93,115,0.05)');
  R.strokeRR(ctx, 16, y, W - 32, 48, 10, 'rgba(255,93,115,0.25)', 1);
  R.txt(ctx, app.settingsConfirm ? '再点一次确认清除存档' : '清除存档', 30, y + 18, 11.5, COL.red, 'left', '700');
  R.txt(ctx, app.settingsConfirm ? '不可撤销：进度、天赋、热座记录全部清零' : '二次确认', 30, y + 34, 8, COL.faint, 'left', '400');
  hit(app, 16, y, W - 32, 48, function () { app.clearSaveFlow(); });

  R.txt(ctx, '存档 wuyiba.save · schema v1', W / 2, H - 28, 8, COL.faint, 'center', '400');
}

/* ---------- 天赋 ---------- */

function drawTalent(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  const tiny = H < 520;
  topBar(app, '天赋', '返回');
  R.txt(ctx, '可用点数 ' + app.save.talent.points, 16, 62, 11, COL.purple, 'left', '700');
  R.txt(ctx, '占位：+2%/级 · 单项上限 5 级 · 专精未生效', W - 14, 62, 8, COL.faint, 'right', '400');

  const headGap = tiny ? 16 : 20;
  const rowH = tiny ? 22 : 28;
  const rowGap = tiny ? 2 : 4;
  let y = tiny ? 72 : 78;
  for (let g = 0; g < talents.GROUPS.length; g++) {
    const group = talents.GROUPS[g];
    const unlocked = talents.groupUnlocked(app.save, group.part);
    R.txt(ctx, group.label + '部', 18, y + 6, 10, unlocked ? COL.cyan : COL.faint, 'left', '700');
    R.txt(ctx, unlocked ? '' : ('首通 ' + group.openAfter + ' 解锁'), 74, y + 6, 8, COL.orange, 'left', '400');
    y += headGap;
    const nodes = talents.NODES.filter(function (n) { return n.part === group.part; });
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const lvl = talents.levelOf(app.save, node.id);
      const can = talents.canUp(app.save, node.id);
      R.fillRR(ctx, 16, y, W - 32, rowH, 8, 'rgba(255,255,255,0.035)');
      R.txt(ctx, node.label + (node.kind === 'special' ? '（专精·占位）' : ''), 26, y + rowH / 2, 9.5, unlocked ? COL.text : COL.faint, 'left', '600');
      for (let d = 0; d < talents.MAX_NODE_LEVEL; d++) {
        R.circle(ctx, W - 124 + d * 12, y + rowH / 2, 3.5, d < lvl ? COL.purple : 'rgba(255,255,255,0.12)');
      }
      const plusH = tiny ? 18 : 20;
      R.fillRR(ctx, W - 54, y + (rowH - plusH) / 2, 30, plusH, 6, can.ok ? 'rgba(177,140,255,0.18)' : 'rgba(255,255,255,0.04)');
      R.txt(ctx, '+', W - 39, y + rowH / 2, 12, can.ok ? COL.purple : COL.faint, 'center', '700');
      if (can.ok) {
        (function (id) { hit(app, W - 54, y + (rowH - plusH) / 2, 30, plusH, function () { app.talentUp(id); }); })(node.id);
      }
      y += rowH + rowGap;
    }
    y += tiny ? 2 : 4;
  }

  const resetH = tiny ? 34 : 36;
  R.fillRR(ctx, 16, y + 2, W - 32, resetH, 9, 'rgba(255,255,255,0.04)');
  R.txt(ctx, '免费重置（全额返还）', 30, y + 2 + resetH / 2, 9.5, COL.dim, 'left', '600');
  R.txt(ctx, '已投入 ' + talents.spentPoints(app.save), W - 30, y + 2 + resetH / 2, 9, COL.faint, 'right', '400');
  hit(app, 16, y + 2, W - 32, resetH, function () { app.talentReset(); });
}

/* ---------- 图鉴 ---------- */

function drawCodex(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  topBar(app, '图鉴 · 玩法', '返回');
  R.fillRR(ctx, 16, 56, W - 32, 46, 10, 'rgba(90,215,255,0.05)');
  R.strokeRR(ctx, 16, 56, W - 32, 46, 10, 'rgba(90,215,255,0.15)', 1);
  R.txt(ctx, '相克环：脸 → 背 → 眼 → 喉 → 脸', 28, 72, 10.5, COL.cyan, 'left', '700');
  R.txt(ctx, '贴脸克棘背 · 棘背克眼神 · 眼神克吴 · 吴克贴脸', 28, 90, 8.5, COL.dim, 'left', '400');

  const perPage = 5;
  const page = app.codexPage || 0;
  const totalPages = Math.ceil(strings.HELP.length / perPage);
  const start = page * perPage;
  let y = 118;
  if (page === 0) {
    const demoIds = demos.ids();
    const bw = (W - 32 - 8) / 2;
    for (let i = 0; i < demoIds.length; i++) {
      const id = demoIds[i];
      btn(app, 16 + i * (bw + 8), 108, bw, 30, '示范 ' + id + (id === '3-4' ? ' 接触' : ' 贴线'), '固定脚本 · 不计分', COL.orange, {
        onTap: function () { app.openDemo(id, 'codex'); }
      });
    }
    y = 148;
  }
  for (let i = start; i < Math.min(strings.HELP.length, start + perPage); i++) {
    R.txt(ctx, strings.HELP[i][0], 18, y, 9.5, COL.green, 'left', '700');
    y += 15;
    const lines = R.wrap(ctx, strings.HELP[i][1], W - 36, 8.8, '400');
    for (let j = 0; j < lines.length; j++) {
      R.txt(ctx, lines[j], 18, y, 8.8, 'rgba(220,228,240,0.8)', 'left', '400');
      y += 12.2;
    }
    y += 8;
  }

  const by = H - 62;
  btn(app, 16, by, 100, 38, page > 0 ? '上一页' : '·', '', COL.dim, {
    disabled: page <= 0, onTap: function () { app.codexPage = Math.max(0, page - 1); }
  });
  R.txt(ctx, (page + 1) + ' / ' + totalPages, W / 2, by + 19, 9, COL.faint, 'center', '500');
  btn(app, W - 116, by, 100, 38, page < totalPages - 1 ? '下一页' : '·', '', COL.dim, {
    disabled: page >= totalPages - 1, onTap: function () { app.codexPage = Math.min(totalPages - 1, page + 1); }
  });
}

/* ---------- 教学示范 ---------- */

function drawDemo(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  const demo = demos.getDemo(app.demoId);
  if (!demo) { app.go('codex'); return; }
  const tiny = H < 520;
  const stepIndex = Math.min(app.demoStep, demo.steps.length);
  const done = stepIndex >= demo.steps.length;
  const step = demo.steps[Math.min(stepIndex, demo.steps.length - 1)];
  const gap = done ? 0 : step.gap;

  topBar(app, '教学示范', '返回');
  R.txt(ctx, demo.title, 18, tiny ? 64 : 72, tiny ? 16 : 20, COL.text, 'left', '800');
  R.txt(ctx, demo.levelTitle, 18, tiny ? 84 : 96, 9, COL.dim, 'left', '500');
  R.txt(ctx, '不计分 · 不入统计', W - 14, tiny ? 64 : 72, 8.5, COL.faint, 'right', '600');

  // 站位示意：只画固定脚本里的 g，不接对局引擎
  const cy = tiny ? 132 : (H < 600 ? 160 : 188);
  const scale = tiny ? 0.74 : 0.88;
  const off = (tiny ? 30 : 38) + gap * (tiny ? 18 : 22);
  const lx = W / 2 - off;
  const rx = W / 2 + off;
  ctx.fillStyle = 'rgba(90,215,255,0.05)';
  ctx.beginPath();
  ctx.ellipse(W / 2, cy + 40, off + 26, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  R.drawCat(ctx, { x: lx, y: cy, facing: 1, body: '#f4dfbe', accent: COL.cyan, fear: 0, idx: 0, scale: scale });
  R.drawCat(ctx, { x: rx, y: cy, facing: -1, body: '#aeb9c9', accent: '#ffb054', fear: 0, idx: 1, scale: scale });
  const bandName = gap >= 4 ? '远带' : (gap === 3 ? '中带' : (gap === 2 ? '近带' : (gap === 1 ? '贴线' : '接触')));
  const bandColor = gap === 0 ? COL.red : (gap === 1 ? COL.orange : COL.cyan);
  R.fillRR(ctx, W / 2 - 52, cy + (tiny ? 44 : 52), 104, 18, 9, 'rgba(255,255,255,0.05)');
  R.txt(ctx, 'g=' + gap + ' · ' + bandName, W / 2, cy + (tiny ? 53 : 61), 9.5, bandColor, 'center', '700');

  // 本步双方动作
  const cardsY = cy + (tiny ? 74 : 88);
  const cardW = (W - 24 - 8) / 2;
  const cardH = tiny ? 38 : 44;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 'A' : 'B';
    const label = i === 0 ? step.a : step.b;
    const x = 12 + i * (cardW + 8);
    R.fillRR(ctx, x, cardsY, cardW, cardH, 9, side === 'A' ? 'rgba(90,215,255,0.06)' : 'rgba(255,176,84,0.06)');
    R.strokeRR(ctx, x, cardsY, cardW, cardH, 9, side === 'A' ? 'rgba(90,215,255,0.3)' : 'rgba(255,176,84,0.3)', 1);
    R.txt(ctx, side === 'A' ? '白爪' : '黑尾', x + 8, cardsY + (tiny ? 13 : 15), 8, side === 'A' ? COL.cyan : COL.orange, 'left', '700');
    R.txt(ctx, label, x + 8, cardsY + (tiny ? 28 : 33), tiny ? 10 : 11.5, COL.text, 'left', '700');
  }

  // 说明或双输结果
  const noteY = cardsY + (tiny ? 50 : 60);
  if (!done) {
    const lines = R.wrap(ctx, step.note, W - 40, 9, '400');
    for (let i = 0; i < lines.length && i < 3; i++) R.txt(ctx, lines[i], 20, noteY + i * 13, 9, COL.dim, 'left', '400');
    R.txt(ctx, '第 ' + (stepIndex + 1) + ' / ' + demo.steps.length + ' 步', W - 14, noteY, 8.5, COL.faint, 'right', '600');
  } else {
    R.fillRR(ctx, 16, noteY - 6, W - 32, 64, 10, 'rgba(255,93,115,0.08)');
    R.strokeRR(ctx, 16, noteY - 6, W - 32, 64, 10, 'rgba(255,93,115,0.3)', 1);
    R.txt(ctx, demo.result.title, 28, noteY + 14, 13, COL.red, 'left', '800');
    const lines = R.wrap(ctx, demo.result.reason, W - 56, 8.8, '400');
    for (let i = 0; i < lines.length && i < 2; i++) R.txt(ctx, lines[i], 28, noteY + 32 + i * 12, 8.8, COL.dim, 'left', '400');
    R.txt(ctx, '本局作废 · 不计分 · 不入统计', W - 28, noteY + 14, 8, COL.yellow, 'right', '600');
  }

  R.txt(ctx, '示范为固定脚本，不产生对局记录。', W / 2, H - (tiny ? 104 : 116), 8, COL.faint, 'center', '400');

  const mainY = H - (tiny ? 86 : 100);
  const mainLabel = done ? '重放' : (stepIndex >= demo.steps.length - 1 ? '看结果' : '下一步');
  btn(app, 16, mainY, W - 32, tiny ? 40 : 46, mainLabel, done ? '从第 1 步重看' : '逐步看固定脚本', COL.cyan, {
    primary: true,
    onTap: function () {
      if (done) app.demoReset();
      else app.demoNext();
    }
  });
  const rowY = mainY + (tiny ? 44 : 52);
  const bw = (W - 32 - 8) / 2;
  btn(app, 16, rowY, bw, tiny ? 30 : 34, '上一步', '', COL.dim, {
    disabled: app.demoStep <= 0,
    onTap: function () { app.demoPrev(); }
  });
  btn(app, 16 + bw + 8, rowY, bw, tiny ? 30 : 34, '返回', '', COL.dim, {
    onTap: function () { app.goBack(); }
  });
}

/* ---------- 热座 ---------- */

function drawHotseat(app) {
  const ctx = app.ctx;
  const W = app.W;
  const H = app.H;
  topBar(app, '同桌对战', '主界面');
  R.txt(ctx, '一台设备，两人轮流输入；同时揭示、同时结算。', 18, 66, 9.5, COL.dim, 'left', '400');
  R.txt(ctx, '没有轮流先手：只有输入顺序，揭示与结算仍同时。', 18, 82, 9.5, COL.faint, 'left', '400');

  const names = ['白爪', '黑尾', '花脸', '灰尾'];
  const rows = [
    { label: '左方', key: 'p1', catKey: 'cat1', y: 116, color: COL.cyan },
    { label: '右方', key: 'p2', catKey: 'cat2', y: 186, color: COL.orange }
  ];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    R.fillRR(ctx, 16, r.y, W - 32, 56, 12, 'rgba(255,255,255,0.035)');
    R.txt(ctx, r.label, 30, r.y + 18, 9, COL.faint, 'left', '600');
    R.txt(ctx, app.hotseat[r.key], 30, r.y + 38, 15, r.color, 'left', '700');
    R.txt(ctx, '点击换名', W - 74, r.y + 18, 8, COL.faint, 'right', '400');
    const skin = CAT_SKINS[app.hotseat[r.catKey] || 0];
    R.circle(ctx, W - 44, r.y + 38, 13, skin.body);
    ctx.strokeStyle = skin.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(W - 44, r.y + 38, 13, 0, Math.PI * 2);
    ctx.stroke();
    R.txt(ctx, '选猫', W - 44, r.y + 18, 8, COL.faint, 'center', '400');
    (function (key) {
      hit(app, 16, r.y, W - 32, 56, function () {
        const cur = names.indexOf(app.hotseat[key]);
        app.hotseat[key] = names[(cur + 1) % names.length];
      });
    })(r.key);
    (function (catKey) {
      hit(app, W - 62, r.y + 20, 36, 36, function () {
        app.hotseat[catKey] = ((app.hotseat[catKey] || 0) + 1) % CAT_SKINS.length;
      });
    })(r.catKey);
  }

  R.fillRR(ctx, 16, 258, W - 32, 116, 12, 'rgba(255,255,255,0.03)');
  R.txt(ctx, '热座规则', 30, 276, 9, COL.cyan, 'left', '700');
  const rules = R.wrap(ctx, '双方规则、起始格差与后退余量完全一致。每拍交接时遮盖上一方的动作、守势与口香糖；双方都锁定后同时亮招。不计进度、不给天赋点。', W - 60, 8.8, '400');
  for (let i = 0; i < rules.length && i < 4; i++) R.txt(ctx, rules[i], 30, 294 + i * 13, 8.8, COL.dim, 'left', '400');
  R.txt(ctx, '已打 ' + (app.save.hotseat.games || 0) + ' 局', 30, 360, 8.5, COL.faint, 'left', '400');

  btn(app, 20, H - 132, W - 40, 48, '开始热座', '双方各锁定一拍', COL.orange, {
    primary: true, onTap: function () { app.startHotseat(); }
  });
  btn(app, 20, H - 74, W - 40, 38, '回主界面', '', COL.dim, { onTap: function () { app.go('title'); } });
}

/* ---------- 入口 ---------- */

function render(app) {
  const ctx = app.ctx;
  if (!ctx) return;
  R.drawBackground(ctx, app.W, app.H);
  switch (app.scene) {
    case 'title': drawTitle(app); break;
    case 'levelSelect': drawLevelSelect(app); break;
    case 'brief': drawBrief(app); break;
    case 'match': drawMatch(app); break;
    case 'result': drawResult(app); break;
    case 'settings': drawSettings(app); break;
    case 'talent': drawTalent(app); break;
    case 'codex': drawCodex(app); break;
    case 'demo': drawDemo(app); break;
    case 'hotseatLobby': drawHotseat(app); break;
    default: drawTitle(app); break;
  }
  drawToast(app);
}

module.exports = {
  render: render
};
