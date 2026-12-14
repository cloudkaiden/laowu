/* 《吴一把》v0.4.0 单人 PvE 可玩形态（保留热座副模式）
 * 一台设备；单人局对 AI，热座局两人依次输入、同时揭示。
 * 权威：2026-12-14 可玩形态设计单 + BESTSHA18 balance-fix-report。
 * 规则判定在 src/rules.js，单局流程在 src/match.js，AI 在 src/ai.js；
 * 本文件只做入口、页面路由、存档与主循环。
 */

var ttApi = (typeof tt !== 'undefined') ? tt : null;
var SYS = (ttApi && ttApi.getSystemInfoSync)
  ? ttApi.getSystemInfoSync()
  : { windowWidth: 375, windowHeight: 667, pixelRatio: 1 };
var WIN_W = Math.max(320, SYS.windowWidth || 375);
var WIN_H = Math.max(480, SYS.windowHeight || 667);
var DPR = SYS.pixelRatio || 1;
var W = 375;
var SCALE = WIN_W / W;
var H = WIN_H / SCALE;

var CANVAS = null;
var CTX = null;
if (ttApi && ttApi.createCanvas) {
  CANVAS = ttApi.createCanvas();
  CANVAS.width = Math.round(WIN_W * DPR);
  CANVAS.height = Math.round(WIN_H * DPR);
  CTX = CANVAS.getContext('2d');
}

var storage = require('./src/storage.js');
var campaign = require('./src/campaign.js');
var talent = require('./src/talent.js');
var matchApi = require('./src/match.js');
var aiApi = require('./src/ai.js');
var demoApi = require('./src/demo.js');
var levelsData = require('./data/levels.js');
var strings = require('./data/strings.js');
var render = require('./src/render.js');
var ui = require('./src/ui.js');
var COL = render.COL;

var loaded = storage.load();
var saveError = loaded.error;

var app = {
  ctx: CTX,
  W: W,
  H: H,
  hitScale: SCALE,
  hits: [],
  scene: 'title',
  save: loaded.save,
  saveError: saveError,
  overall: function () { return campaign.overall(app.save); },
  chapter: 1,
  levelId: null,
  level: null,
  match: null,
  view: null,
  legal: [],
  plan: { action: null, faceTarget: null, gazeTarget: null, guards: [], gum: false },
  savedPlanA: null,
  hotseat: { p1: '白爪', p2: '黑尾', cat1: 0, cat2: 1, games: 0 },
  hotseatActor: 'A',
  handover: { show: false, nextSide: 'B', canBack: false },
  encounterUntil: 0,
  revealAt: 0,
  humanRetreatQueued: false,
  paused: false,
  pauseAt: 0,
  timeLeftMs: 0,
  beatLimitMs: 3000,
  toastText: '',
  toastUntil: 0,
  codexPage: 0,
  demoId: null,
  demoStep: 0,
  demoReturn: 'codex',
  settingsReturn: 'title',
  settingsConfirm: false,
  resultView: null,
  resultRecorded: false,
  doubleUsed: false,
  isHotseat: false
};

/* ---------- 基础 ---------- */

app.toast = function (text) {
  app.toastText = text;
  app.toastUntil = Date.now() + 1800;
};

app.persist = function () {
  storage.persist(app.save);
};

app.buzz = function (ms) {
  if (!app.save.settings.vibrate || !ttApi || !ttApi.vibrateShort) return;
  try { ttApi.vibrateShort({ type: ms > 20 ? 'heavy' : 'light' }); } catch (e) { /* noop */ }
};

app.go = function (scene) {
  app.scene = scene;
  app.settingsConfirm = false;
  if (scene === 'match') app.paused = false;
  if (scene !== 'match' && scene !== 'result' && app.resultRecorded) {
    app.match = null;
    app.view = null;
    app.handover.show = false;
  }
};

app.goBack = function () {
  if (app.scene === 'match') return;
  if (app.scene === 'brief') { app.go('levelSelect'); return; }
  if (app.scene === 'demo') {
    app.go(app.demoReturn === 'brief' && app.level ? 'brief' : 'codex');
    return;
  }
  if (app.scene === 'settings' && app.settingsReturn === 'match' && app.match) {
    app.settingsReturn = 'title';
    app.scene = 'match';
    return;
  }
  if (app.scene === 'result' && app.isHotseat) { app.openHotseat(); return; }
  app.go('title');
};

// 教学示范：只读 src/demo.js 的固定脚本，不创建对局、不写存档、不计分。
app.openDemo = function (id, returnScene) {
  if (!demoApi.getDemo(id)) return;
  app.demoId = id;
  app.demoStep = 0;
  app.demoReturn = returnScene || (app.scene === 'brief' ? 'brief' : 'codex');
  app.go('demo');
};

app.demoNext = function () {
  var demo = demoApi.getDemo(app.demoId);
  if (!demo) return;
  if (app.demoStep < demo.steps.length) app.demoStep += 1;
};

app.demoPrev = function () {
  if (app.demoStep > 0) app.demoStep -= 1;
};

app.demoReset = function () {
  app.demoStep = 0;
};

app.togglePause = function () {
  if (app.scene !== 'match') return;
  app.paused = !app.paused;
};

app.currentSide = function () {
  if (app.isHotseat) return app.hotseatActor;
  return 'A';
};

app.sideLabel = function () {
  if (!app.isHotseat) return '你';
  return app.hotseatActor === 'A' ? app.hotseat.p1 : app.hotseat.p2;
};

app.lockLabel = function () {
  if (!app.isHotseat) return '锁定出招';
  return app.hotseatActor === 'A' ? '锁定，交给对方' : '锁定，同时揭示';
};

app.levelUnlocked = function (id) { return campaign.isUnlocked(app.save, id); };
app.levelCleared = function (id) { return campaign.isCleared(app.save, id); };
app.levelStars = function (id) { return campaign.starsOf(app.save, id); };
app.levelBestBeats = function (id) { return campaign.bestBeatsOf(app.save, id); };
app.nextPlayableId = function () {
  for (var i = 0; i < levelsData.LEVELS.length; i++) {
    var lv = levelsData.LEVELS[i];
    if (!campaign.isCleared(app.save, lv.id) && campaign.isUnlocked(app.save, lv.id)) return lv.id;
  }
  return null;
};

app.continueGame = function () {
  if (!app.save.progress.cleared.length) {
    app.startLevel('1-1');
    return;
  }
  var last = app.save.progress.cleared[app.save.progress.cleared.length - 1];
  var lv = levelsData.byId(last);
  app.chapter = lv ? lv.chapter : 1;
  app.go('levelSelect');
};

app.openBrief = function (id) {
  if (!campaign.isUnlocked(app.save, id)) {
    app.toast('未解锁：先通过前置关卡');
    return;
  }
  app.levelId = id;
  app.go('brief');
};

app.openHotseat = function () {
  app.isHotseat = false;
  app.go('hotseatLobby');
};

/* ---------- 对局启动 ---------- */

function makeLevelForHotseat() {
  return {
    id: 'hotseat',
    chapter: 0,
    index: 0,
    title: '同桌对战',
    teach: '',
    ai: '',
    persona: '',
    startGap: 4,
    retreat: 2,
    humans: 0,
    noRematch: false,
    challenge: false,
    actions: levelsData.ALL_ACTIONS.slice(),
    guardParts: levelsData.ALL_GUARDS.slice(),
    gum: true
  };
}

app.startLevel = function (id) {
  var lv = levelsData.byId(id);
  if (!lv) return;
  app.isHotseat = false;
  app.levelId = id;
  app.level = lv;
  app.doubleUsed = false;
  app.resultView = null;
  app.resultRecorded = false;
  app.hotseatActor = 'A';
  app.humanRetreatQueued = false;
  app.match = matchApi.makeMatch({
    level: lv,
    mode: 'pve',
    playerName: '白爪',
    oppName: '黑尾',
    ai: aiApi.createAI(lv.ai, lv.persona, { mercy: lv.aiMercy || 0, combo: !!lv.combo }),
    talent: talent.createForPlayer(app.save),
    seed: Date.now()
  });
  matchApi.startBeat(app.match);
  app.encounterUntil = Date.now() + 1200;
  app.match.beatStartedAt = app.encounterUntil;
  app.dropPlan();
  app.scene = 'match';
  app.paused = false;
  app.handover.show = false;
  app.refresh();
  console.log('[WUYIBA] level.start ' + id + ' ai=' + lv.ai + ' human=' + lv.humans);
};

app.startHotseat = function () {
  app.isHotseat = true;
  app.levelId = 'hotseat';
  app.level = makeLevelForHotseat();
  app.resultView = null;
  app.resultRecorded = false;
  app.doubleUsed = false;
  app.match = matchApi.makeMatch({
    level: app.level,
    mode: 'hotseat',
    playerName: app.hotseat.p1,
    oppName: app.hotseat.p2,
    seed: Date.now()
  });
  app.match.deadlineAt = Infinity;
  matchApi.startBeat(app.match);
  app.hotseatActor = 'A';
  app.encounterUntil = 0;
  app.humanRetreatQueued = false;
  app.dropPlan();
  app.handover = { show: true, nextSide: 'A', canBack: false };
  app.scene = 'match';
  app.paused = false;
  app.refresh();
  app.view = app.match ? matchApi.snapshot(app.match, 'A') : null;
  console.log('[WUYIBA] hotseat.start');
};

app.retryLevel = function () {
  if (app.isHotseat) { app.startHotseat(); return; }
  app.doubleUsed = false;
  app.startLevel(app.levelId);
};

app.rematchDouble = function () {
  app.startLevel(app.levelId);
  app.doubleUsed = true;
};

app.nextLevel = function () {
  var next = campaign.nextLevelId(app.levelId);
  if (!next) { app.go('levelSelect'); return; }
  app.openBrief(next);
};

app.quitMatch = function () {
  app.match = null;
  app.view = null;
  app.paused = false;
  app.humanRetreatQueued = false;
  app.handover.show = false;
  app.scene = 'levelSelect';
};

app.hotseatAgain = function () {
  app.startHotseat();
};

/* ---------- 选招 ---------- */

app.dropPlan = function () {
  var side = app.currentSide();
  var guardParts = app.level ? app.level.guardParts : levelsData.ALL_GUARDS;
  var guards = [];
  if (app.match && app.match.players[side]) {
    guards = (app.match.players[side].guard || []).filter(function (p) {
      return guardParts.indexOf(p) >= 0;
    });
  }
  for (var i = 0; i < guardParts.length && guards.length < 2; i++) {
    if (guards.indexOf(guardParts[i]) < 0) guards.push(guardParts[i]);
  }
  app.plan = { action: null, faceTarget: null, gazeTarget: null, guards: guards.slice(0, 2), gum: false };
};

function canOperate() {
  if (app.scene !== 'match' || !app.match) return false;
  if (app.paused) return false;
  if (app.handover && app.handover.show) return false;
  if (app.encounterUntil && Date.now() < app.encounterUntil) return false;
  return app.match.phase === 'select';
}

app.queueHumanRetreat = function () {
  if (app.scene !== 'match' || !app.match || app.paused) return;
  if (app.match.phase !== 'humanWarn') return;
  app.humanRetreatQueued = !app.humanRetreatQueued;
};

app.pickAction = function (action) {
  if (!canOperate()) return;
  if (app.legal.indexOf(action) < 0) { app.toast('当前带位或本关未开放这个动作'); return; }
  var plan = app.plan;
  if (plan.action === action) {
    plan.action = null;
    plan.faceTarget = null;
    plan.gazeTarget = null;
    return;
  }
  plan.action = action;
  plan.faceTarget = null;
  plan.gazeTarget = null;
};

app.pickTarget = function (part) {
  if (!canOperate()) return;
  var plan = app.plan;
  if (plan.action === 'face') {
    plan.faceTarget = plan.faceTarget === part ? null : part;
  } else if (plan.action === 'gaze') {
    plan.gazeTarget = plan.gazeTarget === part ? null : part;
  }
};

app.toggleGuard = function (part) {
  if (!canOperate()) return;
  var guardParts = app.level ? app.level.guardParts : levelsData.ALL_GUARDS;
  if (guardParts.length <= 2) return;
  if (guardParts.indexOf(part) < 0) return;
  var plan = app.plan;
  var i = plan.guards.indexOf(part);
  if (i >= 0) {
    plan.guards.splice(i, 1);
  } else if (plan.guards.length < 2) {
    plan.guards.push(part);
  } else {
    plan.guards.shift();
    plan.guards.push(part);
  }
};

app.toggleGum = function () {
  if (!canOperate()) return;
  if (!app.level || !app.level.gum) { app.toast('本关还没有开放口香糖'); return; }
  var view = app.view;
  if (!view || !view.me.gumReady) {
    app.toast('口香糖还在 CD：剩 ' + (view ? view.me.gumLeft : 0) + ' 拍');
    return;
  }
  app.plan.gum = !app.plan.gum;
};

app.planIssue = function () {
  var plan = app.plan;
  if (!plan.action) return '先选一个动作';
  if (plan.action === 'face' && !plan.faceTarget) return '选一个贴脸部位';
  if (plan.action === 'gaze' && !plan.gazeTarget) return '选一个注视点';
  if (plan.guards.length !== 2) return '守势要选满 2 个部位';
  if (app.match && !app.legal.length) return '这一拍没有可用动作';
  return '';
};

app.lockPlan = function () {
  if (!canOperate()) return;
  var issue = app.planIssue();
  if (issue) { app.toast(issue); return; }
  var plan = app.plan;
  var decision = {
    action: plan.action,
    guard: plan.guards.slice(),
    gum: plan.gum,
    faceTarget: plan.faceTarget || 'face',
    gazeTarget: plan.gazeTarget || 'throat'
  };
  var side = app.currentSide();
  var res = matchApi.submit(app.match, side, decision);
  if (!res.ok) { app.toast('现在不能锁定'); return; }

  if (app.isHotseat && side === 'A' && !app.match.outcome) {
    app.savedPlanA = decision;
    app.handover = { show: true, nextSide: 'B', canBack: true };
    app.refresh();
    app.view = matchApi.snapshot(app.match, 'A');
    return;
  }
  app.afterResolve();
};

app.handoverGo = function () {
  var next = app.handover.nextSide;
  app.handover.show = false;
  if (app.isHotseat) app.hotseatActor = next;
  app.dropPlan();
  app.refresh();
  if (app.match && app.match.phase === 'select') app.match.beatStartedAt = Date.now();
};

app.handoverBack = function () {
  if (!app.handover.canBack) return;
  app.match.pending.A = null;
  app.hotseatActor = 'A';
  app.plan = {
    action: app.savedPlanA ? app.savedPlanA.action : null,
    faceTarget: app.savedPlanA ? app.savedPlanA.faceTarget : null,
    gazeTarget: app.savedPlanA ? app.savedPlanA.gazeTarget : null,
    guards: app.savedPlanA ? app.savedPlanA.guard.slice() : [],
    gum: !!(app.savedPlanA && app.savedPlanA.gum)
  };
  app.savedPlanA = null;
  app.handover.show = false;
  app.refresh();
};

app.afterResolve = function () {
  app.handover.show = false;
  app.refresh();
  app.view = app.match ? matchApi.snapshot(app.match, app.currentSide()) : null;
  app.revealAt = Date.now();
  if (app.match && app.match.outcome) app.buzz(30);
};

app.advanceFromReveal = function () {
  if (app.scene !== 'match' || !app.match) return;
  if (app.match.outcome) { app.showResult(); return; }
  matchApi.nextBeat(app.match);
  if (app.match.outcome) { app.showResult(); return; }
  app.revealAt = 0;
  app.humanRetreatQueued = false;
  if (app.isHotseat) {
    app.hotseatActor = 'A';
    app.dropPlan();
    app.handover = { show: true, nextSide: 'A', canBack: false };
  } else {
    app.dropPlan();
  }
  app.refresh();
};

app.refresh = function () {
  if (!app.match) { app.view = null; app.legal = []; return; }
  app.view = matchApi.snapshot(app.match, app.currentSide());
  app.legal = matchApi.legalActionsFor(app.match, app.currentSide());
  app.beatLimitMs = app.match.beatLimitMs || 3000;
};

/* ---------- 结算 ---------- */

function buildCurve(m) {
  var curve = (m.history || []).map(function (h) {
    return { A: h.fear.A, B: h.fear.B };
  });
  var last = curve[curve.length - 1];
  var fa = m.players.A.fear;
  var fb = m.players.B.fear;
  if (!last || last.A !== fa || last.B !== fb) curve.push({ A: fa, B: fb });
  return curve;
}

function buildReview(m) {
  var hits = m.receivedHits.A || [];
  if (!hits.length) {
    return '你这局没被有效命中。下一局试着用相克接住对方上一拍的动作。';
  }
  var count = {};
  for (var i = 0; i < hits.length; i++) {
    count[hits[i].action] = (count[hits[i].action] || 0) + 1;
  }
  var top = null;
  var topN = 0;
  for (var k in count) {
    if (count[k] > topN) { top = k; topN = count[k]; }
  }
  var text = '你这局主要被' + strings.ACTIONS[top].label + '打中（' + topN + ' 次）。';
  var lastHit = hits[hits.length - 1];
  text += '最后一次是第 ' + (lastHit.beat + 1) + ' 拍打在你的' + strings.PARTS[lastHit.part].label + '。';
  if (m.players.A.breakPart) {
    text += '你最后一拍露了' + strings.PARTS[m.players.A.breakPart].label + '。';
  }
  return text;
}

app.showResult = function () {
  if (app.resultRecorded) return;
  app.resultRecorded = true;
  var m = app.match;
  var lv = app.level;
  var outcome = m.outcome || matchApi.matchTimeout(m, 'seconds');
  var isHotseat = app.isHotseat;
  var win = !isHotseat && outcome.winner === 'A';
  var draw = !outcome.winner;
  var double = !!outcome.double;
  var replayable = !isHotseat && double && !lv.noRematch && !app.doubleUsed;
  if (replayable) app.doubleUsed = true;
  if (double && !replayable) win = false;

  var title = '本局结束';
  if (isHotseat) {
    var hotseatBy = outcome.timeoutBy === 'beats' ? '18 拍' : '90 秒';
    title = outcome.kind === 'timeout'
      ? (!outcome.winner ? hotseatBy + '到 · 平局'
        : (outcome.winner === 'A' ? app.hotseat.p1 : app.hotseat.p2) + ' 撑住了')
      : (outcome.winner === 'A' ? (app.hotseat.p1 + ' 赢了')
        : outcome.winner === 'B' ? (app.hotseat.p2 + ' 赢了')
          : '双输 / 平局');
  } else if (outcome.kind === 'double_contact') {
    title = '双输 · 接触';
  } else if (outcome.kind === 'double_eye') {
    title = '双输 · 眼神交汇';
  } else if (outcome.kind === 'double_fear') {
    title = '双输 · 同拍满恐惧';
  } else if (outcome.kind === 'timeout') {
    var timeoutBy = outcome.timeoutBy === 'beats' ? '18 拍' : '90 秒';
    title = !outcome.winner ? timeoutBy + '到 · 平局'
      : (outcome.winner === 'A' ? timeoutBy + '到 · 你撑住了' : timeoutBy + '到 · 黑尾撑住了');
  } else if (win) {
    title = '你把黑尾逼退了';
  } else {
    title = '白爪先逃了';
  }

  var stars = 0;
  var gained = 0;
  var starsText = '';
  var rewardNote = '';
  var rec = null;
  if (!isHotseat) {
    if (win) {
      var starsRes = campaign.starsForWin(outcome.beats, m.players.A.fear, m.players.B.fear, lv.id);
      stars = starsRes;
      rec = campaign.recordWin(app.save, lv, {
        beats: outcome.beats,
        fear: m.players.A.fear,
        oppFear: m.players.B.fear
      });
      gained = rec.points;
      var star3Diff = campaign.star3DiffFor(lv.id);
      starsText = starsRes === 3
        ? '恐惧差 ≥' + star3Diff + ' · ≤' + campaign.STAR3_MAX_BEATS + ' 拍' + (lv.id === '1-1' ? '（序章放宽）' : '')
        : starsRes === 2
          ? '恐惧差 ≥' + campaign.STAR2_DIFF
          : '险胜 · 恐惧差 <' + campaign.STAR2_DIFF;
      var rewardParts = [];
      if (rec.firstClear) rewardParts.push('首通 +1');
      if (rec.chapterBonus) rewardParts.push('章末 +2');
      if (rec.totalStarBonus) rewardParts.push('总星 ' + campaign.TOTAL_STAR_TARGET + '/60 +' + campaign.TOTAL_STAR_POINTS);
      rewardNote = rewardParts.join(' · ');
      app.persist();
      if (rewardParts.length) app.toast(rewardParts.join(' · ') + '（天赋点 +' + rec.points + '）');
    }
  } else {
    var winnerIndex = outcome.winner === 'A' ? 0 : (outcome.winner === 'B' ? 1 : -1);
    campaign.recordHotseat(app.save, winnerIndex);
    app.persist();
  }

  var reason = outcome.reason || '';
  var doubleNotice = '';
  if (replayable) {
    doubleNotice = '本局作废：可重赛 1 次；第二次双输判负。';
  } else if (isHotseat && double) {
    doubleNotice = '双方双输，不计胜者。';
  } else if (!isHotseat && double) {
    doubleNotice = lv.noRematch ? '本关双输直接判负，没有重赛。' : '第二次双输：判负。';
  }

  var primaryLabel = '回关卡选择';
  var primarySub = '';
  var primaryAction = function () { app.go('levelSelect'); };
  if (isHotseat) {
    primaryLabel = '再来一局';
    primarySub = '保留双方名字';
    primaryAction = function () { app.hotseatAgain(); };
  } else if (replayable) {
    primaryLabel = '重赛（1 次）';
    primarySub = '本局作废，不扣进度';
    primaryAction = function () { app.rematchDouble(); };
  } else if (win) {
    var next = campaign.nextLevelId(lv.id);
    if (next) {
      primaryLabel = '下一关';
      primarySub = next;
      primaryAction = function () { app.openBrief(next); };
    } else {
      primaryLabel = '全部通关';
      primarySub = '回关卡选择';
      primaryAction = function () { app.go('levelSelect'); };
    }
  } else {
    primaryLabel = '重试';
    primarySub = '立即重试，无消耗';
    primaryAction = function () { app.retryLevel(); };
  }

  app.resultView = {
    isHotseat: isHotseat,
    levelId: lv ? lv.id : 'hotseat',
    challenge: !!(lv && lv.challenge),
    title: title,
    reason: reason,
    win: win,
    draw: draw,
    double: double,
    replayable: replayable,
    doubleNotice: doubleNotice,
    curve: buildCurve(m),
    fear: { A: m.players.A.fear, B: m.players.B.fear },
    names: { A: m.players.A.name, B: m.players.B.name },
    stars: stars,
    starsText: starsText,
    rewardNote: rewardNote,
    gainedPoints: gained,
    statsLine: '拍数 ' + outcome.beats + ' · 口香糖 ' + (m.players.A.gumUsed + m.players.B.gumUsed) + ' 次 · 人类 ' + m.humanCount + ' 次' +
      (isHotseat ? '' : (campaign.bestBeatsOf(app.save, lv.id) > 0 ? ' · 最佳 ' + campaign.bestBeatsOf(app.save, lv.id) + ' 拍' : '')),
    beats: outcome.beats,
    gumCount: m.players.A.gumUsed + m.players.B.gumUsed,
    humanCount: m.humanCount,
    nextId: (!isHotseat && win) ? campaign.nextLevelId(lv.id) : null,
    nextTitle: (!isHotseat && win && campaign.nextLevelId(lv.id)) ? levelsData.byId(campaign.nextLevelId(lv.id)).title : '',
    review: isHotseat ? '热座复盘：最后一拍站位是「' + strings.BANDS[matchApi.bandOf(m)] + '」。' : buildReview(m),
    primaryLabel: primaryLabel,
    primarySub: primarySub,
    primaryAction: primaryAction
  };
  app.scene = 'result';
  app.buzz(win ? 20 : 40);
  console.log('[WUYIBA] result ' + outcome.kind + ' winner=' + outcome.winner + ' beats=' + outcome.beats);
};

/* ---------- 设置 / 天赋 ---------- */

app.clearSaveFlow = function () {
  if (!app.settingsConfirm) {
    app.settingsConfirm = true;
    app.toast('再点一次确认清除存档');
    return;
  }
  storage.clear();
  var fresh = storage.load();
  app.save = fresh.save;
  app.settingsConfirm = false;
  app.persist();
  app.toast('存档已清除');
};

app.talentUp = function (id) {
  var r = talent.up(app.save, id);
  if (!r.ok) { app.toast(r.reason); return; }
  app.persist();
};

app.talentReset = function () {
  var n = talent.reset(app.save);
  app.persist();
  app.toast('已重置，返还 ' + n + ' 点');
};

app.openSettingsFromMatch = function () {
  app.settingsReturn = 'match';
  app.go('settings');
};

/* ---------- 更新 ---------- */

function shiftTime(delta) {
  if (!app.match || delta <= 0) return;
  if (app.match.beatStartedAt) app.match.beatStartedAt += delta;
  if (app.match.deadlineAt && app.match.deadlineAt !== Infinity) app.match.deadlineAt += delta;
  if (app.encounterUntil) app.encounterUntil += delta;
  if (app.revealAt) app.revealAt += delta;
  if (app.match.humanWarnUntil) app.match.humanWarnUntil += delta;
}

function update() {
  var now = Date.now();
  if (app.paused && !app.pauseAt) app.pauseAt = now;
  if (!app.paused && app.pauseAt) {
    shiftTime(now - app.pauseAt);
    app.pauseAt = 0;
  }

  if (app.scene !== 'match' || !app.match) {
    app.refresh();
    return;
  }
  var m = app.match;

  if (!app.paused && m.phase === 'humanWarn' && now >= m.humanWarnUntil) {
    var queuedRetreat = app.humanRetreatQueued;
    app.humanRetreatQueued = false;
    matchApi.applyHumanEvent(m);
    app.toast('人类插手：双方 +' + m.humanLastAmount);
    app.dropPlan();
    app.refresh();
    if (queuedRetreat && !m.outcome && app.legal.indexOf('retreat') >= 0) {
      app.plan.action = 'retreat';
      app.toast('人类插手：已按预约选后撤（仍需锁定）');
    }
    if (m.outcome) { app.showResult(); return; }
  }

  if (!app.paused && app.encounterUntil && now >= app.encounterUntil) {
    app.encounterUntil = 0;
    m.beatStartedAt = now;
    app.refresh();
  }

  if (!app.paused && app.handover && app.handover.show) {
    app.refresh();
    return;
  }

  if (!app.paused && m.phase === 'select') {
    if (m.mode === 'pve' && m.deadlineAt && now > m.deadlineAt) {
      matchApi.matchTimeout(m, 'seconds');
      app.refresh();
      app.showResult();
      return;
    }
    const timerOn = m.mode === 'pve' || app.save.settings.hotseatTimer;
    if (timerOn && now > m.beatStartedAt + m.beatLimitMs) {
      const side = app.currentSide();
      matchApi.timeoutBeat(m, side);
      if (app.isHotseat && side === 'A' && !m.outcome) {
        app.handover = { show: true, nextSide: 'B', canBack: false };
        app.savedPlanA = null;
        app.refresh();
        return;
      }
      app.afterResolve();
      return;
    }
  }

  if (!app.paused && m.phase === 'reveal' && !m.outcome && app.revealAt) {
    var rev = m.reveal;
    var lineCount = rev && rev.lines ? rev.lines.length : 0;
    var wait = Math.min(3600, 1400 + lineCount * 130);
    if (now - app.revealAt > wait) {
      app.advanceFromReveal();
      return;
    }
  }

  app.refresh();
  app.timeLeftMs = Math.max(0, Math.min(m.beatLimitMs, m.beatStartedAt + m.beatLimitMs - now));
}

/* ---------- 渲染 / 输入 ---------- */

function renderFrame() {
  if (!CTX) return;
  CTX.setTransform(DPR * SCALE, 0, 0, DPR * SCALE, 0, 0);
  CTX.clearRect(0, 0, W, H);
  render.setFontScale(app.save.settings.fontScale);
  app.hits = [];
  ui.render(app);
}

function inside(a, x, y) {
  return x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h;
}

function handleTap(x, y) {
  for (var i = app.hits.length - 1; i >= 0; i--) {
    if (inside(app.hits[i], x, y)) {
      app.hits[i].onTap();
      return true;
    }
  }
  return false;
}

var lastTouchAt = 0;
var lastTouchX = -999;
var lastTouchY = -999;

function bindTouch() {
  if (!ttApi || !ttApi.onTouchStart) return;
  ttApi.onTouchStart(function (e) {
    var t = null;
    if (e.changedTouches && e.changedTouches.length) t = e.changedTouches[0];
    else if (e.touches && e.touches.length) t = e.touches[0];
    if (!t) return;
    var cx = (t.clientX !== undefined) ? t.clientX : ((t.pageX !== undefined) ? t.pageX : t.x);
    var cy = (t.clientY !== undefined) ? t.clientY : ((t.pageY !== undefined) ? t.pageY : t.y);
    if (cx === undefined || cy === undefined) return;
    var tn = Date.now();
    if (tn - lastTouchAt < 220 && Math.abs(cx - lastTouchX) < 6 && Math.abs(cy - lastTouchY) < 6) return;
    lastTouchAt = tn;
    lastTouchX = cx;
    lastTouchY = cy;
    handleTap(cx / SCALE, cy / SCALE);
  });
}

/* ---------- 自动化（无头自测用） ---------- */

var automationApi = {
  getState: function () {
    update();
    return {
      scene: app.scene,
      view: app.view,
      legal: app.legal,
      plan: app.plan,
      result: app.resultView,
      save: app.save,
      pause: app.paused,
      handover: app.handover,
      timeLeftMs: app.timeLeftMs
    };
  },
  tap: function (x, y) { handleTap(x, y); update(); return automationApi.getState(); },
  startLevel: function (id) { app.startLevel(id); update(); return automationApi.getState(); },
  startHotseat: function () { app.startHotseat(); update(); return automationApi.getState(); },
  plan: function (action, target, guards, gum) {
    app.pickAction(action);
    if (target) app.pickTarget(target);
    app.plan.guards = (guards || app.plan.guards).slice(0, 2);
    app.plan.gum = !!gum;
    return automationApi.getState();
  },
  lock: function () { app.lockPlan(); update(); return automationApi.getState(); },
  advance: function () { app.advanceFromReveal(); update(); return automationApi.getState(); },
  handoverGo: function () { app.handoverGo(); update(); return automationApi.getState(); }
};

if (typeof globalThis !== 'undefined') globalThis.__gameAutomation__ = automationApi;
if (typeof GameGlobal !== 'undefined') GameGlobal.__gameAutomation__ = automationApi;
if (ttApi) ttApi.__gameAutomation__ = automationApi;

bindTouch();

var rafFn = (typeof requestAnimationFrame === 'function')
  ? requestAnimationFrame
  : function (cb) { return setTimeout(cb, 16); };

function frame() {
  update();
  renderFrame();
  rafFn(frame);
}

if (CTX) {
  console.log('[WUYIBA] boot v0.4.0-PvE save=' + (app.save.progress.cleared.length) + ' cleared');
  frame();
}

module.exports = { app: app, automation: automationApi };
