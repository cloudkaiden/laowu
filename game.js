/* 《吴一把》v0.3.1 热座测试版
 * 一台设备、一人轮流操控两只猫；按拍秘密出招，双方锁定后同时揭晓。
 * 依据：玩法规则骨架.md（v0.3.1）。数值与取舍见游戏内「玩法速览」。
 */

var ttApi = (typeof tt !== 'undefined') ? tt : null;
var SYS = (ttApi && ttApi.getSystemInfoSync) ? ttApi.getSystemInfoSync() : { windowWidth: 375, windowHeight: 667, pixelRatio: 1 };
var WIN_W = Math.max(320, SYS.windowWidth || 375);
var WIN_H = Math.max(480, SYS.windowHeight || 667);
var DPR = SYS.pixelRatio || 1;
var W = 375;
var SCALE = WIN_W / W;
var H = WIN_H / SCALE;
var FONT = '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif';

var CANVAS = null;
var CTX = null;
if (ttApi && ttApi.createCanvas) {
  CANVAS = ttApi.createCanvas();
  CANVAS.width = Math.round(WIN_W * DPR);
  CANVAS.height = Math.round(WIN_H * DPR);
  CTX = CANVAS.getContext('2d');
}

var COL = {
  bg0: '#151d2e', bg1: '#080a10',
  panel: '#111827', panel2: '#182033', line: '#28344a',
  text: '#eef3fb', dim: '#8c9ab1', faint: '#5b687e',
  red: '#ff5d73', green: '#5be49b', purple: '#b18cff',
  yellow: '#ffd166', orange: '#ff9f43', cyan: '#5ad7ff',
  white: '#ffffff'
};

var PARTS = ['脸', '喉', '眼', '腹'];
var ACTION_LIST = ['贴脸', '吴', '眼神', '棘背', '退'];
var ACTION_TAG = { '贴脸': '近身', '吴': '远程', '眼神': '标记', '棘背': '护背', '退': '站位' };
var EXPOSURE = { '贴脸': '脸', '吴': '喉', '眼神': '眼', '棘背': '腹', '退': null };

function zeroMarks() {
  return { '脸': 0, '喉': 0, '眼': 0, '腹': 0 };
}
function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}
function nowMs() {
  return Date.now();
}
function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}
function clonePlan(p) {
  return { action: p.action, target: p.target, guards: p.guards.slice(), gum: !!p.gum };
}
function emptyPlan(guards) {
  return { action: null, target: null, guards: (guards || []).slice(), gum: false };
}
function catName(i) {
  return G.cats[i] ? G.cats[i].name : (i === 0 ? '白爪' : '黑尾');
}
function makeCat(name, short, body, accent) {
  return {
    name: name, short: short, body: body, accent: accent,
    fear: 0, fearShown: 0, gumCd: 0, gumUsed: 0,
    marks: zeroMarks(), exposed: null, faceBan: false,
    prevAction: null, lastGuards: [], hitFlashUntil: 0
  };
}

var G = {
  screen: 'title',
  helpReturn: 'title',
  beat: 1,
  maxBeat: 18,
  distance: 3,
  distShown: 3,
  cats: [],
  plans: [emptyPlan(), emptyPlan()],
  actor: 0,
  clampBeat: false,
  daze: 0,
  lastClashBeat: -99,
  humanBeats: [],
  humanWarnUntil: 0,
  humanAmount: 18,
  humanCount: 0,
  humanFatal: false,
  lastHumanAmount: 0,
  reveal: null,
  gameOver: null,
  biggest: null,
  log: [],
  msg: '',
  msgUntil: 0,
  gumShake: [0, 0],
  shakeUntil: 0,
  startTime: 0
};

var hitAreas = [];

/* ---------- 对局流程 ---------- */

function resetMatch() {
  G.cats = [
    makeCat('白爪', '左', '#f4dfbe', '#5ad7ff'),
    makeCat('黑尾', '右', '#aeb9c9', '#ffb054')
  ];
  G.beat = 1;
  G.distance = 3;
  G.distShown = 3;
  G.plans = [emptyPlan(), emptyPlan()];
  G.actor = 0;
  G.clampBeat = false;
  G.daze = 0;
  G.lastClashBeat = -99;
  G.humanBeats = [];
  G.humanWarnUntil = 0;
  G.humanCount = 0;
  G.humanFatal = false;
  G.lastHumanAmount = 0;
  G.reveal = null;
  G.gameOver = null;
  G.biggest = null;
  G.log = [];
  G.msg = '';
  G.msgUntil = 0;
  G.gumShake = [0, 0];
  G.shakeUntil = 0;
  G.startTime = nowMs();
  scheduleHumans();
}

function scheduleHumans() {
  var count = Math.random() < 0.5 ? 1 : 2;
  var first = randInt(5, 9);
  var beats = [first];
  if (count === 2) {
    var lo = first + 3;
    var hi = 15;
    if (lo <= hi) beats.push(randInt(lo, hi));
  }
  G.humanBeats = beats;
}

function startMatch() {
  resetMatch();
  G.screen = 'input';
  console.log('[WUYIBA] match.start humanBeats=' + G.humanBeats.join(','));
  beginBeat();
}

function beginBeat() {
  if (G.beat > G.maxBeat) {
    G.gameOver = { type: 'timeout', winner: null, title: '18 拍打完', reason: '硬上限到达，按恐惧值结算。' };
    G.screen = 'gameover';
    return;
  }
  var g0 = G.cats[0].lastGuards.length === 2 ? G.cats[0].lastGuards : [];
  var g1 = G.cats[1].lastGuards.length === 2 ? G.cats[1].lastGuards : [];
  G.plans = [emptyPlan(g0), emptyPlan(g1)];
  G.actor = 0;
  G.clampBeat = false;
  G.reveal = null;

  var hi = G.humanBeats.indexOf(G.beat);
  if (hi >= 0) {
    G.humanBeats.splice(hi, 1);
    if (G.cats[0].fear < 70 && G.cats[1].fear < 70) {
      G.humanAmount = randInt(15, 20);
      G.humanWarnUntil = nowMs() + 900;
      G.screen = 'humanWarn';
      console.log('[WUYIBA] human.warning beat=' + G.beat + ' amount=' + G.humanAmount);
      return;
    }
    console.log('[WUYIBA] human.skipped beat=' + G.beat + ' reason=maofeng');
  }
  G.screen = 'input';
  console.log('[WUYIBA] beat.start beat=' + G.beat + ' distance=' + G.distance + ' clamp=' + G.clampBeat);
}

function applyHumanEvent() {
  var amt = G.humanAmount;
  G.lastHumanAmount = amt;
  G.humanCount += 1;
  G.cats[0].fear = clamp(G.cats[0].fear + amt, 0, 100);
  G.cats[1].fear = clamp(G.cats[1].fear + amt, 0, 100);
  G.cats[0].hitFlashUntil = nowMs() + 450;
  G.cats[1].hitFlashUntil = nowMs() + 450;
  G.distance = 1;
  G.clampBeat = true;
  G.humanFatal = false;

  var aOut = G.cats[0].fear >= 100;
  var bOut = G.cats[1].fear >= 100;
  if (aOut && bOut) {
    G.humanFatal = true;
    G.gameOver = { type: 'double', winner: null, title: '同归于尽', reason: '人类插手把双方一起推过 100，两只猫同时转身逃跑。' };
  } else if (aOut) {
    G.humanFatal = true;
    G.gameOver = { type: 'flee', winner: 1, loser: 0, title: '白爪逃了', reason: '人类插手把白爪的恐惧推满 100，白爪转身逃跑。' };
  } else if (bOut) {
    G.humanFatal = true;
    G.gameOver = { type: 'flee', winner: 0, loser: 1, title: '黑尾逃了', reason: '人类插手把黑尾的恐惧推满 100，黑尾转身逃跑。' };
  }

  G.screen = 'humanInfo';
  G.log.push('人类插手：双方 +' + amt + ' 恐惧，距离压到 1。');
  console.log('[WUYIBA] human.apply beat=' + G.beat + ' amount=' + amt + ' fatal=' + G.humanFatal);
}

function actionIssue(cat, action) {
  if (G.clampBeat && (action === '吴' || action === '眼神')) return '夹击拍只能用贴身动作';
  if (action === '贴脸' && cat.faceBan) return '上一拍被吴打断，本拍不能贴脸';
  if (action === '吴' && G.distance === 0) return '贴身距离发不出吴';
  if (action === '眼神' && G.distance === 0) return '贴身距离无法对视';
  if (action === '棘背' && G.distance > 2) return '距离太远，棘背够不着';
  return '';
}

function currentPlan() {
  return G.plans[G.actor];
}

function selectAction(action) {
  if (G.screen !== 'input') return;
  var cat = G.cats[G.actor];
  var issue = actionIssue(cat, action);
  if (issue) {
    toast(issue);
    return;
  }
  var plan = currentPlan();
  if (plan.action === action) {
    plan.action = null;
    plan.target = null;
    return;
  }
  plan.action = action;
  if (action === '吴') plan.target = '眼';
  else if (action === '棘背') plan.target = '脸';
  else if (action === '退') plan.target = null;
  else if (action === '贴脸' || action === '眼神') {
    if (plan.target === '眼' && action === '贴脸') plan.target = null;
  }
}

function toggleTarget(part) {
  if (G.screen !== 'input') return;
  var plan = currentPlan();
  if (plan.action !== '贴脸' && plan.action !== '眼神') return;
  plan.target = (plan.target === part) ? null : part;
}

function toggleGuard(part) {
  if (G.screen !== 'input') return;
  var plan = currentPlan();
  var i = plan.guards.indexOf(part);
  if (i >= 0) {
    plan.guards.splice(i, 1);
  } else if (plan.guards.length < 2) {
    plan.guards.push(part);
  } else {
    plan.guards.shift();
    plan.guards.push(part);
  }
}

function toggleGum() {
  if (G.screen !== 'input') return;
  var cat = G.cats[G.actor];
  var plan = currentPlan();
  if (cat.gumCd > 0) {
    G.gumShake[G.actor] = nowMs() + 320;
    toast('口香糖 CD：还剩 ' + cat.gumCd + ' 拍');
    return;
  }
  plan.gum = !plan.gum;
}

function planIssue(plan) {
  if (!plan.action) return '先选一个动作';
  if ((plan.action === '贴脸' || plan.action === '眼神') && !plan.target) {
    return plan.action === '贴脸' ? '选一个贴脸部位' : '选一个视线目标';
  }
  if (plan.guards.length !== 2) return '守势需要恰好 2 个部位';
  return '';
}

function tryLock() {
  if (G.screen !== 'input') return;
  var plan = currentPlan();
  var issue = planIssue(plan);
  if (issue) {
    toast(issue);
    return;
  }
  G.cats[G.actor].lastGuards = plan.guards.slice();
  console.log('[WUYIBA] lock side=' + G.actor + ' action=' + plan.action + ' target=' + plan.target + ' guards=' + plan.guards.join('/') + ' gum=' + plan.gum);
  if (G.actor === 0) {
    G.screen = 'handover';
  } else {
    G.screen = 'revealReady';
  }
}

function goBackFromPass() {
  if (G.screen === 'handover') {
    G.screen = 'input';
    G.actor = 0;
  } else if (G.screen === 'revealReady') {
    G.screen = 'input';
    G.actor = 1;
  }
}

function advancePrimary() {
  if (G.screen === 'humanInfo') {
    if (G.humanFatal) {
      G.screen = 'gameover';
      console.log('[WUYIBA] gameover ' + JSON.stringify(G.gameOver));
    } else {
      G.screen = 'input';
    }
  } else if (G.screen === 'handover') {
    G.actor = 1;
    G.screen = 'input';
  } else if (G.screen === 'revealReady') {
    resolveBeat();
    G.screen = 'reveal';
  } else if (G.screen === 'reveal') {
    nextFromReveal();
  }
}

function nextFromReveal() {
  if (G.gameOver) {
    G.screen = 'gameover';
    console.log('[WUYIBA] gameover ' + JSON.stringify(G.gameOver));
    return;
  }
  G.beat += 1;
  beginBeat();
}

function openHelp() {
  if (G.screen === 'help') return;
  G.helpReturn = G.screen;
  G.screen = 'help';
}
function closeHelp() {
  G.screen = G.helpReturn || 'title';
}
function toast(text) {
  G.msg = text;
  G.msgUntil = nowMs() + 1600;
}

resetMatch();
G.screen = 'title';
console.log('[WUYIBA] boot v0.3.1 screen=title');

/* ---------- 一拍结算 ---------- */

function trackHit(att, def, kind, part, dmg, flags) {
  var entry = {
    beat: G.beat, dmg: dmg, att: catName(att), def: catName(def),
    kind: kind, part: part, flags: (flags || []).slice()
  };
  if (!G.biggest || dmg > G.biggest.dmg) G.biggest = entry;
  console.log('[WUYIBA] hit beat=' + G.beat + ' ' + entry.att + ' ' + kind + '->' + entry.def + '.' + part + ' dmg=' + dmg + ' flags=' + entry.flags.join('|'));
}

function tickMarks(cat) {
  for (var i = 0; i < PARTS.length; i++) {
    var p = PARTS[i];
    if (cat.marks[p] > 0) cat.marks[p] -= 1;
  }
}

function calcMods(defIdx, part, pre) {
  var plan = G.plans[defIdx];
  var guarded = plan.guards.indexOf(part) >= 0;
  var weak = ((defIdx === 0 ? pre.aExposed : pre.bExposed) === part);
  var marked = ((defIdx === 0 ? pre.aMarks : pre.bMarks)[part] || 0) > 0;
  var mult = 1;
  var flags = [];
  if (guarded) {
    mult *= 0.5;
    flags.push('守势-50%');
    if (weak) flags.push('破绽被守势抵消');
  } else if (weak) {
    mult *= 1.6;
    flags.push('破绽×1.6');
  }
  if (marked) {
    mult *= 1.5;
    flags.push('标记+50%');
  }
  if (mult > 2.4) {
    mult = 2.4;
    flags.push('上限×2.4');
  }
  return { mult: mult, flags: flags, guarded: guarded, weak: weak, marked: marked };
}

function resolveBeat() {
  var A = G.cats[0];
  var B = G.cats[1];
  var pa = G.plans[0];
  var pb = G.plans[1];
  var startDistance = G.distance;
  var fearBefore = [A.fear, B.fear];
  var pre = {
    aMarks: Object.assign({}, A.marks),
    bMarks: Object.assign({}, B.marks),
    aExposed: A.exposed,
    bExposed: B.exposed
  };
  var lines = [];
  var gumUsed = [false, false];
  var shield = [false, false];
  var faceBanNext = [false, false];
  var pendingMarks = [[], []];
  var hitHappened = false;

  /* 1. 嚼口香糖：先回血，再获得本拍护盾 */
  if (pa.gum) {
    if (A.gumCd === 0) {
      var beforeA = A.fear;
      A.fear = clamp(A.fear - 18, 0, 100);
      var healedA = Math.round(beforeA - A.fear);
      A.gumCd = 10;
      A.gumUsed += 1;
      gumUsed[0] = true;
      shield[0] = true;
      var healTextA = healedA > 0 ? ('恐惧 -' + healedA + (healedA < 18 ? '（溢出 ' + (18 - healedA) + '）' : '')) : '恐惧已见底，回血溢出 18';
      lines.push({ t: '白爪嚼口香糖：' + healTextA + '，本拍挡一次命中', c: 'heal' });
    } else {
      lines.push({ t: '白爪的口香糖还在 CD，没嚼成', c: 'dim' });
    }
  }
  if (pb.gum) {
    if (B.gumCd === 0) {
      var beforeB = B.fear;
      B.fear = clamp(B.fear - 18, 0, 100);
      var healedB = Math.round(beforeB - B.fear);
      B.gumCd = 10;
      B.gumUsed += 1;
      gumUsed[1] = true;
      shield[1] = true;
      var healTextB = healedB > 0 ? ('恐惧 -' + healedB + (healedB < 18 ? '（溢出 ' + (18 - healedB) + '）' : '')) : '恐惧已见底，回血溢出 18';
      lines.push({ t: '黑尾嚼口香糖：' + healTextB + '，本拍挡一次命中', c: 'heal' });
    } else {
      lines.push({ t: '黑尾的口香糖还在 CD，没嚼成', c: 'dim' });
    }
  }

  /* 2. 距离结算：贴脸逼近 1，退 +1，钳制 0-3 */
  var faceBanA = A.faceBan;
  var faceBanB = B.faceBan;
  var approachA = pa.action === '贴脸' && !faceBanA && startDistance > 0;
  var approachB = pb.action === '贴脸' && !faceBanB && startDistance > 0;
  var distance = startDistance
    + (pa.action === '退' ? 1 : 0)
    + (pb.action === '退' ? 1 : 0)
    - (approachA ? 1 : 0)
    - (approachB ? 1 : 0);
  distance = clamp(distance, 0, 3);
  if (distance !== startDistance) {
    lines.push({ t: '距离 ' + startDistance + ' → ' + distance, c: 'dim' });
  }

  /* 3. 王不见王检测 */
  var bothGaze = pa.action === '眼神' && pb.action === '眼神';
  var repeatStare = bothGaze && A.prevAction === '眼神' && B.prevAction === '眼神';
  var bothEye = bothGaze && pa.target === '眼' && pb.target === '眼';
  var clash = bothGaze && (bothEye || repeatStare);
  var eyePointA = !clash && pa.action === '眼神' && pa.target === '眼';
  var eyePointB = !clash && pb.action === '眼神' && pb.target === '眼';

  if (clash) {
    G.daze = clamp(G.daze + 1, 0, 3);
    G.lastClashBeat = G.beat;
    A.fear = clamp(A.fear + 6, 0, 100);
    B.fear = clamp(B.fear + 6, 0, 100);
    A.hitFlashUntil = nowMs() + 450;
    B.hitFlashUntil = nowMs() + 450;
    hitHappened = true;
    lines.push({ t: '王不见王：' + (bothEye ? '双方互指眼睛' : '连续对盯被缠上') + '，失神 ' + G.daze + ' 层，双方 +6 恐惧，眼神伤害归零', c: 'danger' });
  } else if (bothGaze) {
    lines.push({ t: '双方都在盯，但没有真正对上', c: 'dim' });
  }

  if (eyePointA) {
    B.fear = clamp(B.fear + 6, 0, 100);
    lines.push({ t: '白爪指眼压制：黑尾 +6 恐惧，本拍吴被封', c: 'purple' });
  }
  if (eyePointB) {
    A.fear = clamp(A.fear + 6, 0, 100);
    lines.push({ t: '黑尾指眼压制：白爪 +6 恐惧，本拍吴被封', c: 'purple' });
  }

  /* 4. 生成攻击效果（同一拍全部按结算后的距离判定） */
  var effects = [];

  function makeWu(att) {
    if (G.plans[att].action !== '吴') return;
    var def = 1 - att;
    if (distance === 0) {
      lines.push({ t: catName(att) + '的吴在贴身距离发不出，落空', c: 'dim' });
      return;
    }
    if ((att === 0 && eyePointB) || (att === 1 && eyePointA)) {
      lines.push({ t: catName(att) + '的吴被对方指眼压住，没发出来', c: 'dim' });
      return;
    }
    var selfMarks = att === 0 ? pre.aMarks : pre.bMarks;
    var base = distance === 1 ? 4 : 8;
    var flags = [];
    if (selfMarks['喉'] > 0) {
      base *= 0.5;
      flags.push('喉标记·吴-50%');
    }
    var mods = calcMods(def, '眼', pre);
    var dmg = Math.max(1, Math.round(base * mods.mult));
    effects.push({
      att: att, def: def, kind: '吴', part: '眼', base: dmg,
      flags: flags.concat(mods.flags), status: { faceBan: true }
    });
  }

  function makeFace(att) {
    var plan = G.plans[att];
    if (plan.action !== '贴脸') return;
    var def = 1 - att;
    var banned = att === 0 ? faceBanA : faceBanB;
    if (banned) {
      lines.push({ t: catName(att) + '上拍被吴打断，贴脸没能起手', c: 'dim' });
      return;
    }
    if (distance !== 0) {
      lines.push({ t: catName(att) + '的贴脸' + (startDistance === 0 ? '被退开，落空' : '只逼近，没有打中'), c: 'dim' });
      return;
    }
    if (!plan.target) {
      lines.push({ t: catName(att) + '的贴脸没有指定部位，落空', c: 'dim' });
      return;
    }
    var base = startDistance === 0 ? 14 : 10;
    var mods = calcMods(def, plan.target, pre);
    var dmg = Math.max(1, Math.round(base * mods.mult));
    effects.push({
      att: att, def: def, kind: '贴脸', part: plan.target, base: dmg,
      flags: mods.flags, status: {}
    });
  }

  function makeBack(att) {
    if (G.plans[att].action !== '棘背') return;
    var def = 1 - att;
    if (distance > 2) {
      lines.push({ t: catName(att) + '的棘背够不着，落空', c: 'dim' });
      return;
    }
    var mods = calcMods(def, '脸', pre);
    var dmg = Math.max(1, Math.round(11 * mods.mult));
    effects.push({
      att: att, def: def, kind: '棘背', part: '脸', base: dmg,
      flags: mods.flags, status: {}
    });
  }

  function makeGaze(att) {
    var plan = G.plans[att];
    if (plan.action !== '眼神' || clash) return;
    var def = 1 - att;
    var isEye = plan.target === '眼';
    var markPart = isEye ? null : plan.target;
    if (markPart && G.plans[def].action === '棘背') {
      markPart = null;
      lines.push({ t: catName(def) + '棘背拱背，' + catName(att) + '的眼神标记被抖掉', c: 'dim' });
    }
    effects.push({
      att: att, def: def, kind: '眼神', part: isEye ? '眼' : (markPart || '—'),
      base: 4, flags: isEye ? ['指眼'] : (markPart ? ['标记'] : []),
      status: { mark: markPart }, gaze: true
    });
  }

  makeWu(0); makeWu(1);
  makeFace(0); makeFace(1);
  makeBack(0); makeBack(1);
  makeGaze(0); makeGaze(1);

  /* 5. 口香糖护盾：每个防守方只挡最先到来的一次命中 */
  var blockedSide = [false, false];
  for (var i = 0; i < effects.length; i++) {
    var ef = effects[i];
    if (shield[ef.def] && !blockedSide[ef.def]) {
      ef.blocked = true;
      blockedSide[ef.def] = true;
      lines.push({ t: catName(ef.def) + '用口香糖挡下了' + ef.kind, c: 'green' });
    }
  }

  /* 6. 贴脸在接近中被吴命中：落空，额外 +6 */
  var interrupted = [false, false];
  for (var j = 0; j < effects.length; j++) {
    var wu = effects[j];
    if (wu.kind === '吴' && !wu.blocked) {
      var tdef = wu.def;
      var approaching = tdef === 0 ? approachA : approachB;
      if (G.plans[tdef].action === '贴脸' && approaching) interrupted[tdef] = true;
    }
  }
  if (interrupted[0] || interrupted[1]) {
    for (var k = 0; k < effects.length; k++) {
      if (effects[k].kind === '贴脸' && interrupted[effects[k].att] && !effects[k].blocked) {
        effects[k].canceled = true;
      }
    }
    if (interrupted[0]) {
      A.fear = clamp(A.fear + 6, 0, 100);
      lines.push({ t: '白爪的贴脸在接近中被吴打断，落空 +6 恐惧', c: 'danger' });
    }
    if (interrupted[1]) {
      B.fear = clamp(B.fear + 6, 0, 100);
      lines.push({ t: '黑尾的贴脸在接近中被吴打断，落空 +6 恐惧', c: 'danger' });
    }
  }

  /* 7. 结算命中 */
  for (var m = 0; m < effects.length; m++) {
    var e = effects[m];
    if (e.blocked || e.canceled) continue;
    var defender = G.cats[e.def];
    defender.fear = clamp(defender.fear + e.base, 0, 100);
    defender.hitFlashUntil = nowMs() + 450;
    hitHappened = true;
    var flagText = e.flags.length ? '（' + e.flags.join('，') + '）' : '';
    lines.push({ t: catName(e.att) + ' ' + e.kind + ' 命中 ' + catName(e.def) + '·' + e.part + flagText + ' → +' + e.base + ' 恐惧', c: 'danger' });
    trackHit(e.att, e.def, e.kind, e.part, e.base, e.flags);
    if (e.status.faceBan) faceBanNext[e.def] = true;
    if (e.status.mark) pendingMarks[e.def].push(e.status.mark);
  }

  /* 8. 暴露破绽（下一拍才兑现） */
  var expA = EXPOSURE[pa.action] || null;
  var expB = EXPOSURE[pb.action] || null;
  A.exposed = expA;
  B.exposed = expB;
  if (expA) lines.push({ t: '白爪 露出 ' + expA + '（下一拍被打 ×1.6）', c: 'warn' });
  if (expB) lines.push({ t: '黑尾 露出 ' + expB + '（下一拍被打 ×1.6）', c: 'warn' });

  /* 9. 标记计时：先减旧，再覆盖新标记 */
  tickMarks(A);
  tickMarks(B);
  pendingMarks[0].forEach(function (p) {
    A.marks[p] = 2;
    lines.push({ t: '黑尾的眼神标记了白爪·' + p + '（2 拍）', c: 'purple' });
  });
  pendingMarks[1].forEach(function (p) {
    B.marks[p] = 2;
    lines.push({ t: '白爪的眼神标记了黑尾·' + p + '（2 拍）', c: 'purple' });
  });

  /* 10. 失神自然消散 */
  if (!clash && G.daze > 0 && (G.beat - G.lastClashBeat) >= 2) {
    G.daze -= 1;
    G.lastClashBeat = G.beat;
    lines.push({ t: '失神散了一层（剩 ' + G.daze + '）', c: 'dim' });
  }

  /* 11. 吴的起手封锁 / 口香糖 CD */
  A.faceBan = faceBanNext[0];
  B.faceBan = faceBanNext[1];
  if (A.faceBan) lines.push({ t: '白爪下拍禁止贴脸', c: 'warn' });
  if (B.faceBan) lines.push({ t: '黑尾下拍禁止贴脸', c: 'warn' });

  if (A.gumCd > 0) A.gumCd -= 1;
  if (B.gumCd > 0) B.gumCd -= 1;

  A.prevAction = pa.action;
  B.prevAction = pb.action;
  G.distance = distance;

  if (hitHappened) G.shakeUntil = nowMs() + 260;

  /* 12. 胜负判定 */
  var result = null;
  var aOut = A.fear >= 100;
  var bOut = B.fear >= 100;
  if (G.daze >= 3) {
    result = { type: 'daze', winner: null, title: '王不见王', reason: '失神满 3 层，两只猫同时绷断，谁也没赢。' };
  } else if (aOut && bOut) {
    result = { type: 'double', winner: null, title: '同归于尽', reason: '同一拍双方恐惧都拉满，两只猫一起转身逃跑。' };
  } else if (aOut) {
    result = { type: 'flee', winner: 1, loser: 0, title: '白爪逃了', reason: '白爪恐惧拉满 100，转身逃跑；黑尾赢下这一局。' };
  } else if (bOut) {
    result = { type: 'flee', winner: 0, loser: 1, title: '黑尾逃了', reason: '黑尾恐惧拉满 100，转身逃跑；白爪赢下这一局。' };
  }

  if (!result && distance === 3) {
    var hA = Math.min(2, A.fear);
    var hB = Math.min(2, B.fear);
    A.fear = clamp(A.fear - hA, 0, 100);
    B.fear = clamp(B.fear - hB, 0, 100);
    if (hA > 0 || hB > 0) lines.push({ t: '距离 3：双方喘息 -' + Math.max(hA, hB) + ' 恐惧', c: 'heal' });
  }

  if (!result && G.beat >= G.maxBeat) {
    if (Math.abs(A.fear - B.fear) < 0.01) {
      result = { type: 'timeout', winner: null, title: '18 拍，谁也没能吓退谁', reason: '硬上限到达，双方恐惧同为 ' + Math.round(A.fear) + '。' };
    } else {
      var winner = A.fear < B.fear ? 0 : 1;
      var loser = 1 - winner;
      result = {
        type: 'timeout', winner: winner, loser: loser,
        title: catName(winner) + ' 撑住了',
        reason: '18 拍打完，恐惧 ' + Math.round(A.fear) + ' : ' + Math.round(B.fear) + '，' + catName(loser) + ' 更高。'
      };
    }
  }

  G.gameOver = result;

  G.reveal = {
    beat: G.beat,
    startDistance: startDistance,
    endDistance: distance,
    plans: [clonePlan(pa), clonePlan(pb)],
    guards: [pa.guards.slice(), pb.guards.slice()],
    gum: gumUsed,
    lines: lines,
    fearBefore: fearBefore,
    fearAfter: [A.fear, B.fear]
  };

  console.log('[WUYIBA] resolve ' + JSON.stringify({
    beat: G.beat, startDistance: startDistance, endDistance: distance,
    plans: G.reveal.plans, guards: G.reveal.guards,
    fear: [Math.round(A.fear), Math.round(B.fear)], daze: G.daze,
    gameOver: result ? result.type : null
  }));
}

/* ---------- 绘制基础 ---------- */

function pathRR(x, y, w, h, r) {
  var rr = Math.min(r, w / 2, h / 2);
  CTX.beginPath();
  CTX.moveTo(x + rr, y);
  CTX.lineTo(x + w - rr, y);
  CTX.quadraticCurveTo(x + w, y, x + w, y + rr);
  CTX.lineTo(x + w, y + h - rr);
  CTX.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  CTX.lineTo(x + rr, y + h);
  CTX.quadraticCurveTo(x, y + h, x, y + h - rr);
  CTX.lineTo(x, y + rr);
  CTX.quadraticCurveTo(x, y, x + rr, y);
  CTX.closePath();
}
function fillRR(x, y, w, h, r, color) {
  pathRR(x, y, w, h, r);
  CTX.fillStyle = color;
  CTX.fill();
}
function strokeRR(x, y, w, h, r, color, lw) {
  pathRR(x, y, w, h, r);
  CTX.strokeStyle = color;
  CTX.lineWidth = lw || 1;
  CTX.stroke();
}
function txt(text, x, y, size, color, align, weight) {
  CTX.font = (weight || '400') + ' ' + size + 'px ' + FONT;
  CTX.fillStyle = color || COL.text;
  CTX.textAlign = align || 'left';
  CTX.textBaseline = 'middle';
  CTX.fillText(text, x, y);
}
function measure(text, size, weight) {
  CTX.font = (weight || '400') + ' ' + size + 'px ' + FONT;
  return CTX.measureText(text).width;
}
function circle(x, y, r, color) {
  CTX.beginPath();
  CTX.arc(x, y, r, 0, Math.PI * 2);
  CTX.fillStyle = color;
  CTX.fill();
}
function wrapText(text, maxWidth, size, weight) {
  CTX.font = (weight || '400') + ' ' + size + 'px ' + FONT;
  var out = [];
  var line = '';
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (ch === '\n') {
      out.push(line);
      line = '';
      continue;
    }
    var test = line + ch;
    if (ctxMeasure(test) > maxWidth && line) {
      out.push(line);
      line = ch;
    } else {
      line = test;
    }
  }
  if (line) out.push(line);
  return out;
}
function ctxMeasure(text) {
  return CTX.measureText(text).width;
}
function fearColor(v) {
  if (v < 40) return COL.green;
  if (v < 70) return COL.yellow;
  return COL.red;
}

/* ---------- 场景 ---------- */

function drawBackground() {
  var g = CTX.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, COL.bg0);
  g.addColorStop(1, COL.bg1);
  CTX.fillStyle = g;
  CTX.fillRect(0, 0, W, H);

  var mg = CTX.createRadialGradient(300, 78, 4, 300, 78, 62);
  mg.addColorStop(0, 'rgba(255,240,205,0.18)');
  mg.addColorStop(1, 'rgba(255,240,205,0)');
  CTX.fillStyle = mg;
  CTX.beginPath();
  CTX.arc(300, 78, 62, 0, Math.PI * 2);
  CTX.fill();
  circle(300, 78, 22, 'rgba(255,240,205,0.10)');

  CTX.fillStyle = '#0b101b';
  CTX.fillRect(0, 104, 66, 128);
  CTX.fillRect(W - 58, 128, 58, 104);
  CTX.fillStyle = '#0f1624';
  CTX.fillRect(16, 142, 34, 90);
  CTX.fillRect(W - 42, 158, 26, 74);

  CTX.strokeStyle = 'rgba(255,255,255,0.035)';
  CTX.lineWidth = 1;
  for (var i = 0; i < 4; i++) {
    CTX.beginPath();
    CTX.moveTo(0, 112 + i * 28);
    CTX.lineTo(W, 112 + i * 28);
    CTX.stroke();
  }

  CTX.fillStyle = '#0a0e17';
  CTX.fillRect(0, 222, W, H - 222);
  CTX.strokeStyle = 'rgba(255,255,255,0.06)';
  CTX.beginPath();
  CTX.moveTo(0, 222);
  CTX.lineTo(W, 222);
  CTX.stroke();

  var vg = CTX.createRadialGradient(W / 2, 150, 80, W / 2, 150, 260);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.42)');
  CTX.fillStyle = vg;
  CTX.fillRect(0, 0, W, H);
}

function drawHeader() {
  CTX.fillStyle = 'rgba(9,13,21,0.86)';
  CTX.fillRect(0, 0, W, 44);
  CTX.strokeStyle = 'rgba(255,255,255,0.06)';
  CTX.beginPath();
  CTX.moveTo(0, 43.5);
  CTX.lineTo(W, 43.5);
  CTX.stroke();

  var beat = G.reveal ? G.reveal.beat : G.beat;
  txt('第 ' + beat + ' / ' + G.maxBeat + ' 拍', 12, 16, 12, COL.text, 'left', '600');
  txt('距离 ' + G.distance, 12, 32, 10, COL.dim, 'left', '400');

  var cx = W / 2;
  txt('失神', cx - 30, 22, 10, COL.dim, 'center', '400');
  for (var i = 0; i < 3; i++) {
    var on = i < G.daze;
    circle(cx + 2 + i * 15, 22, 4.5, on ? COL.purple : 'rgba(255,255,255,0.12)');
    if (on) {
      CTX.strokeStyle = 'rgba(177,140,255,0.55)';
      CTX.lineWidth = 1;
      CTX.beginPath();
      CTX.arc(cx + 2 + i * 15, 22, 7.5, 0, Math.PI * 2);
      CTX.stroke();
    }
  }

  var hot = G.cats[0].fear >= 70 || G.cats[1].fear >= 70;
  if (hot) {
    fillRR(W - 96, 8, 44, 15, 7, 'rgba(255,93,115,0.18)');
    txt('炸毛', W - 74, 15.5, 9, COL.red, 'center', '700');
  }

  var hb = { x: W - 28, y: 8, w: 20, h: 20 };
  fillRR(hb.x, hb.y, hb.w, hb.h, 10, 'rgba(255,255,255,0.06)');
  txt('?', hb.x + hb.w / 2, hb.y + hb.h / 2 + 0.5, 11, COL.dim, 'center', '700');
  hitAreas.push({ id: 'open-help', x: hb.x - 6, y: hb.y - 6, w: 32, h: 32, data: null });

  if (G.clampBeat) {
    fillRR(W / 2 - 46, 30, 92, 12, 6, 'rgba(255,93,115,0.16)');
    txt('夹击拍 · 只能贴身', W / 2, 36.2, 8.5, COL.red, 'center', '600');
  }
}

function drawFearBar(cat, idx) {
  var x = idx === 0 ? 16 : W - 16 - 132;
  var y = 56;
  var w = 132;
  txt(cat.name, x, 44, 10.5, cat.accent, 'left', '700');
  txt(Math.round(cat.fearShown) + ' / 100', x + w, 44, 9.5, COL.dim, 'right', '600');

  fillRR(x, y, w, 9, 4.5, 'rgba(255,255,255,0.07)');
  var fw = Math.max(0, Math.min(1, cat.fearShown / 100)) * w;
  if (fw > 0.5) {
    fillRR(x, y, fw, 9, 4.5, fearColor(cat.fearShown));
  }
  CTX.fillStyle = 'rgba(255,255,255,0.45)';
  CTX.fillRect(x + w * 0.7, y - 1.5, 1, 12);

  if (cat.fear >= 70) {
    var pulse = 0.35 + 0.25 * Math.sin(nowMs() / 220);
    CTX.strokeStyle = 'rgba(255,93,115,' + pulse.toFixed(2) + ')';
    CTX.lineWidth = 1.5;
    pathRR(x - 2, y - 2, w + 4, 13, 6);
    CTX.stroke();
  }
}

function drawCat(cat, idx, x, y, facing) {
  var daze = G.daze;
  var fear = cat.fear;
  var body = cat.body;
  var dark = 'rgba(6,8,13,0.55)';
  var t = nowMs();
  var breathe = Math.sin(t / 700 + idx * 1.7) * 1.4;

  CTX.save();
  CTX.translate(x, y + breathe * 0.3);
  CTX.scale(facing, 1);

  CTX.fillStyle = 'rgba(0,0,0,0.32)';
  CTX.beginPath();
  CTX.ellipse(0, 43, 38, 8, 0, 0, Math.PI * 2);
  CTX.fill();

  CTX.strokeStyle = body;
  CTX.lineWidth = 8;
  CTX.lineCap = 'round';
  CTX.beginPath();
  CTX.moveTo(-24, 20);
  CTX.quadraticCurveTo(-54, 16 + Math.sin(t / 480 + idx) * 8, -48, -12);
  CTX.stroke();
  CTX.strokeStyle = 'rgba(6,8,13,0.35)';
  CTX.lineWidth = 2;
  CTX.stroke();

  if (fear >= 70) {
    CTX.strokeStyle = 'rgba(255,93,115,0.55)';
    CTX.lineWidth = 2;
    for (var s = 0; s < 9; s++) {
      var ang = -2.5 + s * 0.28;
      var r1 = 30;
      var r2 = 37 + (s % 2 ? 4 : 0);
      CTX.beginPath();
      CTX.moveTo(Math.cos(ang) * r1, -16 + Math.sin(ang) * r1);
      CTX.lineTo(Math.cos(ang) * r2, -16 + Math.sin(ang) * r2);
      CTX.stroke();
    }
  }

  CTX.fillStyle = body;
  CTX.strokeStyle = dark;
  CTX.lineWidth = 2;
  CTX.beginPath();
  CTX.ellipse(0, 18, 33, 24, 0, 0, Math.PI * 2);
  CTX.fill();
  CTX.stroke();

  CTX.fillStyle = 'rgba(255,255,255,0.16)';
  CTX.beginPath();
  CTX.ellipse(7, 23, 19, 15, 0, 0, Math.PI * 2);
  CTX.fill();

  CTX.fillStyle = body;
  CTX.strokeStyle = dark;
  CTX.lineWidth = 2;
  CTX.beginPath();
  CTX.arc(0, -18, 30, 0, Math.PI * 2);
  CTX.fill();
  CTX.stroke();

  CTX.fillStyle = body;
  CTX.beginPath();
  CTX.moveTo(-25, -34);
  CTX.lineTo(-23, -58);
  CTX.lineTo(-4, -42);
  CTX.closePath();
  CTX.fill();
  CTX.stroke();
  CTX.beginPath();
  CTX.moveTo(10, -42);
  CTX.lineTo(24, -60);
  CTX.lineTo(27, -34);
  CTX.closePath();
  CTX.fill();
  CTX.stroke();

  CTX.fillStyle = 'rgba(255,140,160,0.35)';
  CTX.beginPath();
  CTX.moveTo(-21, -37);
  CTX.lineTo(-20, -52);
  CTX.lineTo(-9, -42);
  CTX.closePath();
  CTX.fill();
  CTX.beginPath();
  CTX.moveTo(13, -42);
  CTX.lineTo(22, -54);
  CTX.lineTo(23, -37);
  CTX.closePath();
  CTX.fill();

  if (daze > 0) {
    CTX.strokeStyle = COL.purple;
    CTX.lineWidth = 2;
    for (var e = 0; e < 2; e++) {
      var ex = e === 0 ? -10 : 10;
      CTX.beginPath();
      CTX.arc(ex, -22, 5, 0, Math.PI * 1.7);
      CTX.stroke();
    }
  } else if (fear >= 100) {
    CTX.strokeStyle = '#2b1a1e';
    CTX.lineWidth = 2.2;
    for (var x2 = 0; x2 < 2; x2++) {
      var ex2 = x2 === 0 ? -10 : 10;
      CTX.beginPath();
      CTX.moveTo(ex2 - 4, -26);
      CTX.lineTo(ex2 + 4, -18);
      CTX.moveTo(ex2 + 4, -26);
      CTX.lineTo(ex2 - 4, -18);
      CTX.stroke();
    }
  } else {
    for (var ei = 0; ei < 2; ei++) {
      var exi = ei === 0 ? -10 : 10;
      var er = fear >= 70 ? 7 : 5.5;
      circle(exi, -22, er, '#f7f3e8');
      circle(exi + 2.2, -22, fear >= 70 ? 2 : 2.8, '#17202e');
      if (fear >= 70) {
        CTX.strokeStyle = 'rgba(255,93,115,0.8)';
        CTX.lineWidth = 1.2;
        CTX.beginPath();
        CTX.arc(exi, -22, er + 1.5, 0, Math.PI * 2);
        CTX.stroke();
      }
    }
  }

  CTX.fillStyle = '#d98a8a';
  CTX.beginPath();
  CTX.moveTo(0, -11);
  CTX.lineTo(-4, -7);
  CTX.lineTo(4, -7);
  CTX.closePath();
  CTX.fill();

  CTX.strokeStyle = '#4a3b34';
  CTX.lineWidth = 1.4;
  CTX.beginPath();
  CTX.moveTo(0, -7);
  CTX.lineTo(0, -4);
  CTX.moveTo(0, -4);
  CTX.quadraticCurveTo(-5, 0, -8, -3);
  CTX.moveTo(0, -4);
  CTX.quadraticCurveTo(5, 0, 8, -3);
  CTX.stroke();

  CTX.strokeStyle = 'rgba(255,255,255,0.28)';
  CTX.lineWidth = 1;
  for (var wsi = 0; wsi < 3; wsi++) {
    CTX.beginPath();
    CTX.moveTo(-9, -9 + wsi * 3);
    CTX.lineTo(-31, -13 + wsi * 5);
    CTX.moveTo(9, -9 + wsi * 3);
    CTX.lineTo(31, -13 + wsi * 5);
    CTX.stroke();
  }

  CTX.strokeStyle = cat.accent;
  CTX.lineWidth = 3;
  CTX.beginPath();
  CTX.moveTo(-20, 7);
  CTX.quadraticCurveTo(0, 13, 20, 7);
  CTX.stroke();
  circle(0, 12, 3, cat.accent);

  if (fear >= 50 && fear < 100) {
    CTX.fillStyle = 'rgba(120,200,255,0.75)';
    CTX.beginPath();
    CTX.moveTo(21, -36);
    CTX.quadraticCurveTo(25, -29, 21, -26);
    CTX.quadraticCurveTo(17, -29, 21, -36);
    CTX.fill();
  }

  if (fear >= 70) {
    CTX.fillStyle = '#3a2024';
    CTX.beginPath();
    CTX.ellipse(0, 1, 4.5, 5.5, 0, 0, Math.PI * 2);
    CTX.fill();
  }

  if (nowMs() < cat.hitFlashUntil) {
    CTX.strokeStyle = 'rgba(255,93,115,0.75)';
    CTX.lineWidth = 2;
    CTX.beginPath();
    CTX.arc(0, -14, 43, 0, Math.PI * 2);
    CTX.stroke();
  }

  CTX.restore();

  if (cat.exposed) {
    var tw = measure('露 ' + cat.exposed, 8.5, '700') + 12;
    fillRR(x - tw / 2, 112, tw, 15, 7, 'rgba(255,93,115,0.14)');
    strokeRR(x - tw / 2, 112, tw, 15, 7, 'rgba(255,93,115,0.4)', 1);
    txt('露 ' + cat.exposed, x, 119.5, 8.5, COL.red, 'center', '700');
  }

  if (G.daze > 0) {
    for (var ds = 0; ds < G.daze; ds++) {
      var a = nowMs() / 900 + ds * 2.1;
      var sx = x + Math.cos(a) * 14;
      var sy = 103 + Math.sin(a) * 4;
      circle(sx, sy, 1.8, 'rgba(177,140,255,0.85)');
    }
  }
}

function drawDistanceDots() {
  var cy = 238;
  var startX = W / 2 - 27;
  txt('距离', W / 2, 227, 8.5, COL.faint, 'center', '500');
  for (var i = 0; i < 4; i++) {
    var on = i === G.distance;
    circle(startX + i * 18, cy, on ? 4.2 : 2.6, on ? COL.cyan : 'rgba(255,255,255,0.16)');
    if (on) {
      CTX.strokeStyle = 'rgba(90,215,255,0.4)';
      CTX.lineWidth = 1;
      CTX.beginPath();
      CTX.arc(startX + i * 18, cy, 7, 0, Math.PI * 2);
      CTX.stroke();
    }
  }
}

function drawArena() {
  var d = G.distShown;
  var lx = 96 + (3 - d) * 15;
  var rx = W - 96 - (3 - d) * 15;

  drawFearBar(G.cats[0], 0);
  drawFearBar(G.cats[1], 1);

  drawCat(G.cats[0], 0, lx, 176, 1);
  drawCat(G.cats[1], 1, rx, 176, -1);
  drawDistanceDots();
}

function drawStatus() {
  var y = 258;
  CTX.strokeStyle = 'rgba(255,255,255,0.045)';
  CTX.beginPath();
  CTX.moveTo(W / 2, 252);
  CTX.lineTo(W / 2, 292);
  CTX.stroke();

  for (var i = 0; i < 2; i++) {
    var cat = G.cats[i];
    var x = i === 0 ? 12 : W / 2 + 8;
    var maxX = i === 0 ? W / 2 - 8 : W - 10;
    txt(cat.name, x, y + 9, 9.5, cat.accent, 'left', '700');
    var cx = x + measure(cat.name, 9.5, '700') + 7;
    var chipList = [];
    if (cat.exposed) chipList.push(['露' + cat.exposed, COL.red]);
    for (var p = 0; p < PARTS.length; p++) {
      var part = PARTS[p];
      if (cat.marks[part] > 0) chipList.push(['标' + part + cat.marks[part], COL.purple]);
    }
    if (cat.faceBan) chipList.push(['禁贴', COL.orange]);
    if (cat.gumCd > 0) chipList.push(['糖CD' + cat.gumCd, COL.dim]);
    else chipList.push(['糖就绪', COL.green]);

    var marked = false;
    for (var q = 0; q < PARTS.length; q++) if (cat.marks[PARTS[q]] > 0) marked = true;
    if (!cat.exposed && !cat.faceBan && !marked) chipList.push(['无破绽', COL.faint]);

    for (var ci = 0; ci < chipList.length; ci++) {
      var cw = measure(chipList[ci][0], 9, '600') + 10;
      if (cx + cw > maxX) break;
      drawChip(chipList[ci][0], cx, y + 9, chipList[ci][1]);
      cx += cw + 4;
    }
  }
}

function drawChip(text, x, y, color) {
  var w = measure(text, 9, '600') + 10;
  fillRR(x, y - 8, w, 16, 8, 'rgba(255,255,255,0.05)');
  strokeRR(x, y - 8, w, 16, 8, color === COL.dim ? 'rgba(255,255,255,0.10)' : color, 0.8);
  txt(text, x + w / 2, y + 0.5, 9, color, 'center', '600');
  return x + w;
}

/* ---------- 出招面板 ---------- */

function button(id, x, y, w, h, label, sub, color, kind) {
  var primary = kind === 'primary';
  var disabled = kind === 'disabled';
  var c = disabled ? COL.faint : (color || COL.cyan);
  fillRR(x, y, w, h, 11, disabled ? 'rgba(255,255,255,0.035)' : (primary ? 'rgba(90,215,255,0.12)' : 'rgba(255,255,255,0.05)'));
  strokeRR(x, y, w, h, 11, disabled ? 'rgba(255,255,255,0.08)' : c, primary ? 1.6 : 1);
  if (sub) {
    txt(label, x + w / 2, y + h / 2 - 6, 12.5, disabled ? COL.faint : (primary ? c : COL.text), 'center', '700');
    txt(sub, x + w / 2, y + h / 2 + 9, 8, disabled ? COL.faint : COL.dim, 'center', '400');
  } else {
    txt(label, x + w / 2, y + h / 2, 12.5, disabled ? COL.faint : (primary ? c : COL.text), 'center', '700');
  }
  hitAreas.push({ id: id, x: x, y: y, w: w, h: h, data: null });
}

function drawInputPanel() {
  var y0 = 298;
  var cat = G.cats[G.actor];
  var plan = G.plans[G.actor];
  fillRR(0, y0, W, H - y0 + 2, 18, COL.panel);
  CTX.strokeStyle = 'rgba(255,255,255,0.05)';
  CTX.beginPath();
  CTX.moveTo(0, y0);
  CTX.lineTo(W, y0);
  CTX.stroke();

  circle(18, y0 + 18, 4, cat.accent);
  txt(cat.short + '猫 · ' + cat.name + ' 出招', 28, y0 + 18, 13, COL.text, 'left', '700');
  txt(G.actor === 0 ? '先手' : '后手', W - 12, y0 + 18, 9.5, COL.dim, 'right', '500');
  if (G.clampBeat) {
    fillRR(W - 92, y0 + 8, 80, 18, 9, 'rgba(255,93,115,0.14)');
    txt('夹击拍', W - 52, y0 + 17.5, 9, COL.red, 'center', '700');
  }

  var px = 12;
  var pw = W - 24;
  var ay = y0 + 34;
  var ah = 50;
  var cw = (pw - 4 * 6) / 5;

  for (var i = 0; i < ACTION_LIST.length; i++) {
    var action = ACTION_LIST[i];
    var ax = px + i * (cw + 6);
    var selected = plan.action === action;
    var issue = actionIssue(cat, action);
    var disabled = !!issue;
    var accent = cat.accent;
    var fill = selected ? 'rgba(90,215,255,0.14)' : (disabled ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.045)');
    fillRR(ax, ay, cw, ah, 10, fill);
    strokeRR(ax, ay, cw, ah, 10, selected ? accent : (disabled ? 'rgba(255,255,255,0.06)' : COL.line), selected ? 1.8 : 1);
    txt(action, ax + cw / 2, ay + 19, 14, disabled ? COL.faint : (selected ? accent : COL.text), 'center', '700');
    var tag = disabled ? '禁用' : ACTION_TAG[action];
    txt(tag, ax + cw / 2, ay + 36, 8, disabled ? COL.faint : COL.dim, 'center', '400');
    hitAreas.push({ id: 'action', x: ax, y: ay, w: cw, h: ah, data: action });
  }

  var needsTarget = plan.action === '贴脸' || plan.action === '眼神';
  if (needsTarget) {
    var tl = plan.action === '贴脸' ? '贴哪个部位？可打任意部位' : '盯住哪个部位？指眼 = 禁忌';
    txt(tl, px, ay + 66, 9.5, COL.dim, 'left', '500');
    var tw = (pw - 18) / 4;
    for (var p = 0; p < PARTS.length; p++) {
      var part = PARTS[p];
      var tx = px + p * (tw + 6);
      var ty = ay + 76;
      var tsel = plan.target === part;
      var danger = plan.action === '眼神' && part === '眼';
      var tcol = danger ? COL.red : cat.accent;
      fillRR(tx, ty, tw, 32, 9, tsel ? (danger ? 'rgba(255,93,115,0.16)' : 'rgba(90,215,255,0.14)') : 'rgba(255,255,255,0.04)');
      strokeRR(tx, ty, tw, 32, 9, tsel ? tcol : (danger ? 'rgba(255,93,115,0.25)' : COL.line), tsel ? 1.6 : 1);
      txt(part, tx + tw / 2, ty + 16, 12.5, tsel ? tcol : COL.text, 'center', '600');
      hitAreas.push({ id: 'target', x: tx, y: ty, w: tw, h: 32, data: part });
    }
  } else {
    var fixedText = '';
    if (!plan.action) fixedText = '选动作后显示打击部位';
    else if (plan.action === '吴') fixedText = '固定打击：眼 · 喉被标记时吴威力减半';
    else if (plan.action === '棘背') fixedText = '固定打击：脸 · 拱背可抖掉对方的眼神标记';
    else if (plan.action === '退') fixedText = '本拍不攻击 · 距离 +1 · 守势仍然生效';
    txt(fixedText, px, ay + 88, 9.5, COL.faint, 'left', '400');
  }

  var guardLabel = '守势 ' + plan.guards.length + '/2 · 护住的部位伤害减半';
  txt(guardLabel, px, ay + 120, 9.5, COL.dim, 'left', '500');
  var gw = (pw - 18) / 4;
  for (var gi = 0; gi < PARTS.length; gi++) {
    var gp = PARTS[gi];
    var gx = px + gi * (gw + 6);
    var gy = ay + 130;
    var gsel = plan.guards.indexOf(gp) >= 0;
    fillRR(gx, gy, gw, 34, 9, gsel ? 'rgba(91,228,155,0.13)' : 'rgba(255,255,255,0.04)');
    strokeRR(gx, gy, gw, 34, 9, gsel ? COL.green : COL.line, gsel ? 1.6 : 1);
    txt((gsel ? '✓ ' : '') + gp, gx + gw / 2, gy + 17, 12, gsel ? COL.green : COL.text, 'center', '600');
    hitAreas.push({ id: 'guard', x: gx, y: gy, w: gw, h: 34, data: gp });
  }

  var gy2 = ay + 176;
  var gumW = pw * 0.58;
  var gumReady = cat.gumCd === 0;
  var gumSel = plan.gum && gumReady;
  var shake = 0;
  if (nowMs() < G.gumShake[G.actor]) shake = Math.sin(nowMs() / 28) * 3;
  var gumColor = gumSel ? COL.green : (gumReady ? COL.green : COL.faint);
  fillRR(px + shake, gy2, gumW, 44, 11, gumSel ? 'rgba(91,228,155,0.16)' : (gumReady ? 'rgba(91,228,155,0.07)' : 'rgba(255,255,255,0.035)'));
  strokeRR(px + shake, gy2, gumW, 44, 11, gumReady ? COL.green : 'rgba(255,255,255,0.08)', gumReady ? 1.3 : 1);
  txt(gumSel ? '已嚼：+18 恐惧 · 挡一次' : (gumReady ? '嚼口香糖 +18 / 挡一次' : '口香糖 CD'), px + shake + gumW / 2, gy2 + 16, 11, gumReady ? COL.green : COL.faint, 'center', '700');
  txt(gumReady ? (gumSel ? '本拍生效 · 挡一次 · 不占动作' : '就绪 · 不占动作 · CD 10 拍') : ('还剩 ' + cat.gumCd + ' 拍'), px + shake + gumW / 2, gy2 + 31, 8, COL.dim, 'center', '400');
  hitAreas.push({ id: 'gum', x: px + shake, y: gy2, w: gumW, h: 44, data: null });

  var issue = planIssue(plan);
  var lockX = px + gumW + 8;
  var lockW = pw - gumW - 8;
  button('lock', lockX, gy2, lockW, 44, '锁定出招', G.actor === 0 ? '交给右猫' : '同时揭晓', cat.accent, issue ? 'disabled' : 'primary');

  var hint = issue ? issue : (G.actor === 0 ? '锁定后把设备交给黑尾，双方都锁定才揭晓' : '双方都锁定后同时亮招');
  txt(hint, W / 2, gy2 + 58, 9, issue ? COL.orange : COL.faint, 'center', '500');

  var descY = gy2 + 70;
  if (H - descY > 44) {
    var desc = '';
    if (!plan.action) desc = '四种攻击 + 退；嚼口香糖是独立保命按钮。';
    else if (plan.action === '贴脸') desc = '距离 0 打 14；从 1 到 0 打 10；更远只逼近。接近中被吴命中会落空 +6。';
    else if (plan.action === '吴') desc = '距离 2–3 打 8；距离 1 打 4；贴身无效。命中后对方下拍不能贴脸。';
    else if (plan.action === '眼神') desc = '伤害 4 并标记部位 2 拍（受击 +50%）。指眼会压制对方吴，但自己露眼。';
    else if (plan.action === '棘背') desc = '打脸 11；本拍不能退；拱背使对方本次眼神标记失效。';
    else if (plan.action === '退') desc = '距离 +1，本拍不攻击；守势照常押 2 个部位。';
    var dl = wrapText(desc, pw - 16, 9, '400');
    fillRR(px, descY, pw, Math.min(48, 12 + dl.length * 13), 9, 'rgba(255,255,255,0.025)');
    for (var li = 0; li < dl.length && li < 3; li++) {
      txt(dl[li], px + 8, descY + 12 + li * 13, 9, COL.faint, 'left', '400');
    }
  }

  var readY = descY + 58;
  if (H - readY > 64) {
    var opp = G.cats[1 - G.actor];
    var oppName = opp.name;
    fillRR(px, readY, pw, 64, 9, 'rgba(90,215,255,0.035)');
    strokeRR(px, readY, pw, 64, 9, 'rgba(90,215,255,0.13)', 1);
    txt('本拍读招', px + 8, readY + 12, 9, COL.cyan, 'left', '700');
    var l1 = opp.exposed ? (oppName + ' 露 ' + opp.exposed + '：这一拍打 ' + opp.exposed + ' ×1.6') : (oppName + ' 没有破绽');
    var markList = [];
    for (var mi = 0; mi < PARTS.length; mi++) {
      if (opp.marks[PARTS[mi]] > 0) markList.push(PARTS[mi] + opp.marks[PARTS[mi]]);
    }
    var l2 = markList.length ? (oppName + ' 标记：' + markList.join(' / ') + '（受击 +50%）') : (oppName + ' 无标记');
    var dd = G.distance;
    var wuText = dd === 0 ? '—' : (dd === 1 ? '4（半）' : '8');
    var gazeText = dd === 0 ? '—' : '可';
    var backText = dd <= 2 ? '可' : '太远';
    var l3 = '距离 ' + dd + '：吴 ' + wuText + ' · 眼神 ' + gazeText + ' · 棘背 ' + backText;
    txt(l1, px + 8, readY + 28, 8.6, opp.exposed ? COL.yellow : COL.dim, 'left', '500');
    txt(l2, px + 8, readY + 41, 8.6, markList.length ? COL.purple : COL.dim, 'left', '500');
    txt(l3, px + 8, readY + 54, 8.6, COL.faint, 'left', '400');
  }
}

/* ---------- 交接 / 揭晓准备 / 人类事件 ---------- */

function dimScreen(alpha) {
  CTX.fillStyle = 'rgba(3,5,9,' + alpha + ')';
  CTX.fillRect(0, 0, W, H);
}

function drawHandover() {
  dimScreen(0.72);
  var x = 24, w = W - 48, h = 300;
  var y = (H - h) / 2;
  fillRR(x, y, w, h, 18, '#121a2a');
  strokeRR(x, y, w, h, 18, 'rgba(90,215,255,0.22)', 1);
  txt('左猫已锁定', x + 20, y + 30, 12, COL.dim, 'left', '500');
  txt('把设备交给 黑尾', x + 20, y + 62, 22, COL.text, 'left', '700');
  txt('左猫这一拍的动作、部位与守势会暂时隐藏。', x + 20, y + 94, 10, COL.dim, 'left', '400');
  txt('确认周围没人偷看，再继续。', x + 20, y + 112, 10, COL.dim, 'left', '400');

  circle(x + w / 2 - 30, y + 154, 16, 'rgba(90,215,255,0.14)');
  txt('左', x + w / 2 - 30, y + 154, 12, COL.cyan, 'center', '700');
  txt('→', x + w / 2, y + 154, 18, COL.faint, 'center', '400');
  circle(x + w / 2 + 30, y + 154, 16, 'rgba(255,176,84,0.14)');
  txt('右', x + w / 2 + 30, y + 154, 12, COL.orange, 'center', '700');

  button('handover-go', x + 20, y + h - 106, w - 40, 48, '我是黑尾，继续', '接下来由右猫出招', COL.orange, 'primary');
  button('handover-back', x + 20, y + h - 48, w - 40, 34, '返回修改左猫出招', '', COL.dim, 'secondary');
}

function drawRevealReady() {
  dimScreen(0.72);
  var x = 24, w = W - 48, h = 290;
  var y = (H - h) / 2;
  fillRR(x, y, w, h, 18, '#121a2a');
  strokeRR(x, y, w, h, 18, 'rgba(255,176,84,0.24)', 1);
  txt('双方都已锁定', x + 20, y + 30, 12, COL.dim, 'left', '500');
  txt('同时亮招', x + 20, y + 62, 24, COL.text, 'left', '700');
  txt('这一拍的动作、打击部位、守势与口香糖会全部公开。', x + 20, y + 96, 10, COL.dim, 'left', '400');
  txt('深呼吸，看看上一拍谁露了破绽。', x + 20, y + 114, 10, COL.dim, 'left', '400');

  var pulse = 0.5 + 0.5 * Math.sin(nowMs() / 280);
  circle(W / 2, y + 170, 30 + pulse * 4, 'rgba(255,176,84,0.08)');
  circle(W / 2, y + 170, 22, 'rgba(255,176,84,0.16)');
  txt('亮', W / 2, y + 170, 18, COL.orange, 'center', '700');

  button('reveal-go', x + 20, y + h - 104, w - 40, 48, '揭晓这一拍', '同时结算', COL.orange, 'primary');
  button('reveal-back', x + 20, y + h - 46, w - 40, 32, '返回修改黑尾出招', '', COL.dim, 'secondary');
}

function drawHumanWarn() {
  var left = Math.max(0, G.humanWarnUntil - nowMs());
  var p = 1 - left / 900;
  CTX.fillStyle = 'rgba(255,93,115,' + (0.04 + 0.05 * Math.sin(nowMs() / 180)).toFixed(3) + ')';
  CTX.fillRect(0, 0, W, H);

  var hx = W - 58;
  var hy = 196;
  CTX.fillStyle = 'rgba(0,0,0,0.55)';
  circle(hx, hy - 52, 11, 'rgba(0,0,0,0.55)');
  fillRR(hx - 12, hy - 40, 24, 44, 8, 'rgba(0,0,0,0.55)');

  var x = 30, y = H * 0.36, w = W - 60, h = 128;
  fillRR(x, y, w, h, 16, 'rgba(20,12,18,0.94)');
  strokeRR(x, y, w, h, 16, 'rgba(255,93,115,0.4)', 1);
  txt('远处有人影…', x + 18, y + 32, 16, COL.red, 'left', '700');
  txt('脚步、影子、衣角。0.8 秒后插手。', x + 18, y + 58, 10, COL.dim, 'left', '400');
  fillRR(x + 18, y + 78, w - 36, 8, 4, 'rgba(255,255,255,0.07)');
  fillRR(x + 18, y + 78, (w - 36) * clamp(p, 0, 1), 8, 4, 'rgba(255,93,115,0.7)');
  txt('本拍会被强制压到距离 1，只能贴身。', x + 18, y + 104, 9.5, COL.faint, 'left', '400');
}

function drawHumanInfo() {
  dimScreen(0.7);
  var x = 24, w = W - 48, h = 280;
  var y = (H - h) / 2;
  fillRR(x, y, w, h, 18, '#1a1119');
  strokeRR(x, y, w, h, 18, 'rgba(255,93,115,0.45)', 1);
  txt('人类插手！', x + 20, y + 34, 22, COL.red, 'left', '700');
  txt('双方恐惧 +' + G.lastHumanAmount + ' · 距离强制压到 1', x + 20, y + 68, 11, COL.text, 'left', '600');
  txt('本拍只能：贴脸 / 棘背 / 退', x + 20, y + 92, 10, COL.orange, 'left', '500');
  txt('吴和眼神本拍禁用；口香糖仍然可以按。', x + 20, y + 112, 9.5, COL.dim, 'left', '400');

  if (G.humanFatal) {
    txt('有人恐惧已满，本局结束。', x + 20, y + 142, 10.5, COL.red, 'left', '600');
    button('human-go', x + 20, y + h - 66, w - 40, 46, '查看结局', '', COL.red, 'primary');
  } else {
    txt('领先就退，落后就赌他没守腹或没守脸。', x + 20, y + 142, 9.5, COL.faint, 'left', '400');
    button('human-go', x + 20, y + h - 66, w - 40, 46, '迎上去', '进入夹击拍', COL.red, 'primary');
  }
}

/* ---------- 结算 / 结局 / 标题 / 规则 ---------- */

function planText(i) {
  var p = G.reveal.plans[i];
  if (!p.action) return '—';
  var s = p.action;
  if (p.action === '贴脸' || p.action === '眼神' || p.action === '吴' || p.action === '棘背') {
    if (p.target) s += '→' + p.target;
  }
  return s;
}

function lineColor(c) {
  if (c === 'danger') return COL.red;
  if (c === 'heal') return COL.green;
  if (c === 'warn') return COL.yellow;
  if (c === 'purple') return COL.purple;
  if (c === 'dim') return COL.faint;
  return COL.text;
}

function drawReveal() {
  var y0 = 298;
  fillRR(0, y0, W, H - y0 + 2, 18, COL.panel);
  CTX.strokeStyle = 'rgba(255,255,255,0.05)';
  CTX.beginPath();
  CTX.moveTo(0, y0);
  CTX.lineTo(W, y0);
  CTX.stroke();

  txt('第 ' + G.reveal.beat + ' 拍 · 结算', 14, y0 + 20, 13, COL.text, 'left', '700');
  txt('距离 ' + G.reveal.startDistance + '→' + G.reveal.endDistance + ' · 失神 ' + G.daze, W - 14, y0 + 20, 9, COL.dim, 'right', '500');

  var ry = y0 + 38;
  for (var i = 0; i < 2; i++) {
    var cat = G.cats[i];
    var x = 12;
    var w = W - 24;
    fillRR(x, ry, w, 31, 9, i === 0 ? 'rgba(90,215,255,0.055)' : 'rgba(255,176,84,0.055)');
    fillRR(x, ry, 3, 31, 2, cat.accent);
    txt(cat.name, x + 12, ry + 15.5, 10, cat.accent, 'left', '700');
    var choice = planText(i);
    txt(choice, x + 64, ry + 15.5, 10.5, COL.text, 'left', '600');
    var guardText = G.reveal.guards[i].length ? G.reveal.guards[i].join('/') : '—';
    txt('守 ' + guardText, x + w - 96, ry + 15.5, 8.5, COL.dim, 'right', '400');
    if (G.reveal.gum[i]) {
      fillRR(x + w - 44, ry + 7, 34, 16, 8, 'rgba(91,228,155,0.14)');
      txt('嚼', x + w - 27, ry + 15.5, 8.5, COL.green, 'center', '700');
    }
    txt('恐惧 ' + Math.round(cat.fear), x + w - 50, ry + 15.5, 8, COL.dim, 'right', '400');
    ry += 35;
  }

  CTX.strokeStyle = 'rgba(255,255,255,0.05)';
  CTX.beginPath();
  CTX.moveTo(12, ry + 4);
  CTX.lineTo(W - 12, ry + 4);
  CTX.stroke();

  var lineY = ry + 16;
  var btnTop = H - 66;
  var readY = btnTop - 46;
  var maxY = readY - 8;
  var lineH = 12.6;
  var maxLines = Math.floor((maxY - lineY) / lineH);
  var used = 0;
  var list = G.reveal.lines;
  for (var li = 0; li < list.length && used < maxLines; li++) {
    var item = list[li];
    var color = lineColor(item.c);
    var wrapped = wrapText(item.t, W - 44, 9.1, '400');
    for (var wi = 0; wi < wrapped.length && used < maxLines; wi++) {
      if (wi === 0) {
        circle(18, lineY - 1, 2, color);
      }
      txt(wrapped[wi], 25, lineY, 9.1, wi === 0 ? color : 'rgba(220,228,240,0.72)', 'left', '400');
      lineY += lineH;
      used += 1;
    }
  }
  if (used >= maxLines && list.length) {
    txt('…', W - 18, maxY, 9, COL.faint, 'right', '400');
  }

  var exA = G.cats[0].exposed;
  var exB = G.cats[1].exposed;
  fillRR(12, readY, W - 24, 42, 8, 'rgba(255,255,255,0.03)');
  strokeRR(12, readY, W - 24, 42, 8, 'rgba(255,255,255,0.06)', 1);
  txt('下一拍读招', 20, readY + 11, 8.5, COL.cyan, 'left', '700');
  if (exA || exB) {
    if (exA) txt('黑尾 → 白爪·' + exA + ' ×1.6', 78, readY + 20, 8.5, COL.yellow, 'left', '600');
    if (exB) txt('白爪 → 黑尾·' + exB + ' ×1.6', 78, readY + 32, 8.5, COL.yellow, 'left', '600');
  } else {
    txt('双方都没有留下破绽', 78, readY + 22, 8.5, COL.faint, 'left', '400');
  }

  var label = G.gameOver ? '查看结局' : '下一拍';
  button('reveal-next', 12, btnTop, W - 24, 46, label, G.gameOver ? '本局结束' : '双方各就位', G.gameOver ? COL.red : COL.cyan, 'primary');
  if (G.gameOver) {
    fillRR(W - 88, y0 + 10, 74, 17, 8, 'rgba(255,93,115,0.14)');
    txt('本局结束', W - 51, y0 + 18.5, 8.5, COL.red, 'center', '700');
  }
}

function drawGameOver() {
  dimScreen(0.84);
  var x = 18, w = W - 36;
  var h = Math.min(H - 128, 540);
  var y = Math.max(48, (H - h) / 2);
  fillRR(x, y, w, h, 20, '#0f1522');
  strokeRR(x, y, w, h, 20, 'rgba(255,255,255,0.08)', 1);

  var res = G.gameOver || { title: '本局结束', reason: '', winner: null };
  var accent = (res.type === 'flee' && res.winner !== null) ? G.cats[res.winner].accent : COL.red;
  var topGlow = CTX.createLinearGradient(x, y, x, y + 180);
  topGlow.addColorStop(0, res.type === 'flee' ? 'rgba(90,215,255,0.08)' : 'rgba(255,93,115,0.10)');
  topGlow.addColorStop(1, 'rgba(0,0,0,0)');
  CTX.fillStyle = topGlow;
  CTX.fillRect(x, y, w, 180);

  txt('对局结束', x + 22, y + 28, 9.5, COL.dim, 'left', '600');
  txt(res.title || '本局结束', x + 22, y + 62, 25, accent, 'left', '700');

  var reasonLines = wrapText(res.reason || '', w - 44, 10, '400');
  var ry = y + 92;
  for (var i = 0; i < reasonLines.length && i < 4; i++) {
    txt(reasonLines[i], x + 22, ry, 10, COL.dim, 'left', '400');
    ry += 15;
  }

  var beat = G.reveal ? G.reveal.beat : G.beat;
  var statsY = y + 158;
  fillRR(x + 20, statsY, w - 40, 66, 10, 'rgba(255,255,255,0.035)');
  txt('第 ' + beat + ' 拍', x + 34, statsY + 18, 10, COL.text, 'left', '600');
  txt('恐惧 ' + Math.round(G.cats[0].fear) + ' : ' + Math.round(G.cats[1].fear), x + 34, statsY + 40, 9.5, COL.dim, 'left', '400');
  txt('失神 ' + G.daze + ' 层 · 人类 ' + G.humanCount + ' 次', x + w - 34, statsY + 18, 9.5, COL.dim, 'right', '400');
  txt('口香糖 ' + G.cats[0].gumUsed + ' / ' + G.cats[1].gumUsed + ' 次', x + w - 34, statsY + 40, 9.5, COL.dim, 'right', '400');

  var bigY = statsY + 92;
  if (G.biggest) {
    txt('最疼的一击', x + 22, bigY, 9.5, COL.dim, 'left', '600');
    var b = G.biggest;
    var btext = '第 ' + b.beat + ' 拍 ' + b.att + ' ' + b.kind + '→' + b.def + '·' + b.part + '，' + b.dmg + ' 恐惧';
    var bw = wrapText(btext, w - 44, 10, '500');
    for (var bi = 0; bi < bw.length && bi < 2; bi++) {
      txt(bw[bi], x + 22, bigY + 20 + bi * 14, 10, COL.yellow, 'left', '500');
    }
  } else {
    txt('这一局没有留下有效命中。', x + 22, bigY, 10, COL.faint, 'left', '400');
  }

  var takeY = bigY + 54;
  var take = '';
  if (G.biggest) {
    take = '复盘：第 ' + G.biggest.beat + ' 拍这一下最重。下一局先读上一拍露出的部位，再决定护哪两处。';
  } else if (G.gameOver && G.gameOver.type === 'daze') {
    take = '复盘：连续对盯会被判负，第二拍就该换招。';
  } else {
    take = '复盘：这一局没有有效命中；试着用吴逼对方贴脸，再用眼神标记喉。';
  }
  var takeLines = wrapText(take, w - 44, 9.2, '400');
  for (var ti = 0; ti < takeLines.length && ti < 3; ti++) {
    txt(takeLines[ti], x + 22, takeY + ti * 13, 9.2, COL.faint, 'left', '400');
  }

  var btnY = y + h - 116;
  button('over-again', x + 20, btnY, w - 40, 48, '再来一局', '重新热座', COL.cyan, 'primary');
  button('over-title', x + 20, btnY + 58, w - 40, 34, '回到标题', '', COL.dim, 'secondary');
}

function drawTitle() {
  drawCat(G.cats[0], 0, W / 2 - 88, 176, 1);
  drawCat(G.cats[1], 1, W / 2 + 88, 176, -1);
  drawDistanceDots();

  var g = CTX.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(8,10,16,0.78)');
  g.addColorStop(0.42, 'rgba(8,10,16,0.20)');
  g.addColorStop(1, 'rgba(8,10,16,0.84)');
  CTX.fillStyle = g;
  CTX.fillRect(0, 0, W, H);

  txt('吴一把', W / 2, 96, 50, COL.text, 'center', '800');
  txt('谁 先 绷 不 住', W / 2, 136, 13, COL.dim, 'center', '500');

  var stepsY = H * 0.54;
  txt('热座怎么打', W / 2, stepsY - 18, 9, COL.faint, 'center', '600');
  var stepW = (W - 48 - 16) / 3;
  var stepLabels = ['左猫出招', '交给右猫', '同时揭晓'];
  var stepSubs = ['秘密选招', '别偷看', '看清克制'];
  var stepCols = [COL.cyan, COL.orange, COL.green];
  for (var si = 0; si < 3; si++) {
    var sx = 24 + si * (stepW + 8);
    fillRR(sx, stepsY, stepW, 58, 12, 'rgba(255,255,255,0.035)');
    strokeRR(sx, stepsY, stepW, 58, 12, 'rgba(255,255,255,0.07)', 1);
    circle(sx + 18, stepsY + 17, 8, 'rgba(255,255,255,0.06)');
    txt(String(si + 1), sx + 18, stepsY + 17, 9, stepCols[si], 'center', '700');
    txt(stepLabels[si], sx + 32, stepsY + 17, 9.5, COL.text, 'left', '600');
    txt(stepSubs[si], sx + 10, stepsY + 42, 8, COL.dim, 'left', '400');
    if (si < 2) txt('→', sx + stepW + 4, stepsY + 29, 10, COL.faint, 'center', '400');
  }

  txt('一台设备 · 一人轮流操控两只猫', W / 2, H - 244, 10.5, COL.dim, 'center', '500');
  txt('先施压，再被施压', W / 2, H - 224, 10.5, COL.faint, 'center', '400');

  button('title-start', 36, H - 186, W - 72, 50, '开始对局', '先给左猫选招，再交给右猫', COL.cyan, 'primary');
  button('title-help', 36, H - 124, W - 72, 36, '玩法速览', '', COL.dim, 'secondary');

  txt('热座测试版 v0.3.1 · 18 拍上限 · 恐惧满 100 即逃', W / 2, H - 42, 8.5, COL.faint, 'center', '400');
}

function drawHelp() {
  dimScreen(0.82);
  var x = 12, w = W - 24, h = Math.min(H - 96, 500);
  var y = Math.max(40, (H - h) / 2);
  fillRR(x, y, w, h, 18, '#101724');
  strokeRR(x, y, w, h, 18, 'rgba(255,255,255,0.09)', 1);

  txt('玩法速览', x + 20, y + 28, 16, COL.text, 'left', '700');

  var sections = [
    ['热座', '左猫先锁招 → 把设备交给右猫 → 双方都锁定后同时揭晓。双方面板始终可见，只有本拍选择暂时隐藏。'],
    ['每拍', '选 1 个动作 + 2 点守势（脸/喉/眼/腹里选 2 个，不能重复）+ 可选「退」。嚼口香糖是独立按钮，不占动作。'],
    ['四攻', '贴脸逼近并打任意部位；吴远程打断贴脸；眼神标记部位 2 拍；棘背打脸并抖掉眼神标记。「退」距离 +1、本拍不攻击。'],
    ['破绽与守势', '你用的动作会在自己身上留一个部位，下一拍被打 ×1.6。守势把 ×1.6 抵消并减伤 50%，但标记 +50% 仍生效，总上限 ×2.4。'],
    ['王不见王', '眼神指眼会压制对方吴；双方互指眼、或连续两拍双方都用眼神 → 失神 +1、各 +6 恐惧；满 3 层双输；每 2 拍没再对上散 1 层。'],
    ['保命与胜负', '嚼口香糖 -18 恐惧、本拍挡一次命中，CD 10 拍；恐惧满 100 逃跑即输；18 拍上限按恐惧高者判负；人类插手 1–2 次，双方 +15~20、距离压到 1，这一拍只能贴身。']
  ];

  var cy = y + 56;
  var bottom = y + h - 56;
  for (var i = 0; i < sections.length; i++) {
    if (cy > bottom - 24) break;
    txt(sections[i][0], x + 20, cy, 10, COL.cyan, 'left', '700');
    cy += 15;
    var lines = wrapText(sections[i][1], w - 40, 9.2, '400');
    for (var li = 0; li < lines.length; li++) {
      if (cy > bottom - 8) break;
      txt(lines[li], x + 20, cy, 9.2, 'rgba(220,228,240,0.78)', 'left', '400');
      cy += 12.6;
    }
    cy += 5;
  }

  if (cy < bottom - 34) {
    CTX.strokeStyle = 'rgba(255,255,255,0.06)';
    CTX.beginPath();
    CTX.moveTo(x + 20, cy + 2);
    CTX.lineTo(x + w - 20, cy + 2);
    CTX.stroke();
    var foot = wrapText('测试版取舍：距离 1 吴减半、眼神可用；贴脸从 1 到 0 打 10；同拍不结算破绽，只在下拍兑现；90 秒改为 18 拍。', w - 40, 8.2, '400');
    var fy = cy + 12;
    for (var fi = 0; fi < foot.length && fi < 3; fi++) {
      if (fy > bottom - 8) break;
      txt(foot[fi], x + 20, fy, 8.2, COL.faint, 'left', '400');
      fy += 11;
    }
  }

  button('help-close', x + 20, y + h - 46, w - 40, 34, '明白了', '', COL.cyan, 'primary');
}

/* ---------- 渲染 / 输入 / 主循环 ---------- */

function drawToast() {
  if (!G.msg) return;
  var left = G.msgUntil - nowMs();
  if (left <= 0) return;
  var alpha = left < 260 ? left / 260 : 1;
  var tw = Math.min(W - 36, measure(G.msg, 9.5, '500') + 30);
  CTX.globalAlpha = alpha;
  fillRR((W - tw) / 2, H - 38, tw, 24, 12, 'rgba(8,12,19,0.95)');
  strokeRR((W - tw) / 2, H - 38, tw, 24, 12, 'rgba(255,255,255,0.12)', 1);
  txt(G.msg, W / 2, H - 26, 9.5, COL.text, 'center', '500');
  CTX.globalAlpha = 1;
}

function render() {
  hitAreas = [];
  if (!CTX) return;
  CTX.setTransform(DPR * SCALE, 0, 0, DPR * SCALE, 0, 0);
  CTX.clearRect(0, 0, W, H);

  drawBackground();

  var base = G.screen === 'help' ? G.helpReturn : G.screen;
  if (base === 'title') {
    drawTitle();
  } else {
    drawHeader();
    drawArena();
    drawStatus();

    if (base === 'input') drawInputPanel();
    else if (base === 'handover') drawHandover();
    else if (base === 'revealReady') drawRevealReady();
    else if (base === 'humanWarn') drawHumanWarn();
    else if (base === 'humanInfo') drawHumanInfo();
    else if (base === 'reveal') drawReveal();
    else if (base === 'gameover') drawGameOver();
  }

  if (G.screen === 'help') drawHelp();
  drawToast();
}

function update() {
  var t = nowMs();
  if (G.screen === 'humanWarn' && t >= G.humanWarnUntil) {
    applyHumanEvent();
  }
  for (var i = 0; i < G.cats.length; i++) {
    var cat = G.cats[i];
    var d = cat.fear - cat.fearShown;
    if (Math.abs(d) < 0.08) cat.fearShown = cat.fear;
    else cat.fearShown += d * 0.18;
  }
  var dd = G.distance - G.distShown;
  if (Math.abs(dd) < 0.02) G.distShown = G.distance;
  else G.distShown += dd * 0.16;
  if (G.msg && t > G.msgUntil) G.msg = '';
}

function inside(a, x, y) {
  return x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h;
}

function handleTap(x, y) {
  if (G.screen === 'help') {
    for (var i = hitAreas.length - 1; i >= 0; i--) {
      var ha = hitAreas[i];
      if (ha.id.indexOf('help-') === 0 && inside(ha, x, y)) {
        onButton(ha);
        return;
      }
    }
    return;
  }
  for (var j = hitAreas.length - 1; j >= 0; j--) {
    var a = hitAreas[j];
    if (inside(a, x, y)) {
      onButton(a);
      return;
    }
  }
}

function onButton(a) {
  var d = a.data;
  if (a.id === 'open-help' || a.id === 'title-help') {
    openHelp();
  } else if (a.id === 'help-close') {
    closeHelp();
  } else if (a.id === 'action') {
    selectAction(d);
  } else if (a.id === 'target') {
    toggleTarget(d);
  } else if (a.id === 'guard') {
    toggleGuard(d);
  } else if (a.id === 'gum') {
    toggleGum();
  } else if (a.id === 'lock') {
    tryLock();
  } else if (a.id === 'handover-go') {
    advancePrimary();
  } else if (a.id === 'handover-back') {
    goBackFromPass();
  } else if (a.id === 'reveal-go') {
    advancePrimary();
  } else if (a.id === 'reveal-back') {
    goBackFromPass();
  } else if (a.id === 'human-go') {
    advancePrimary();
  } else if (a.id === 'reveal-next') {
    advancePrimary();
  } else if (a.id === 'over-again') {
    startMatch();
  } else if (a.id === 'over-title') {
    resetMatch();
    G.screen = 'title';
    console.log('[WUYIBA] screen=title');
  } else if (a.id === 'title-start') {
    startMatch();
  }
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
    var tn = nowMs();
    if (tn - lastTouchAt < 220 && Math.abs(cx - lastTouchX) < 6 && Math.abs(cy - lastTouchY) < 6) {
      return;
    }
    lastTouchAt = tn;
    lastTouchX = cx;
    lastTouchY = cy;
    handleTap(cx / SCALE, cy / SCALE);
  });
}

function snapshotState() {
  return {
    screen: G.screen,
    beat: G.beat,
    distance: G.distance,
    actor: G.actor,
    clampBeat: G.clampBeat,
    daze: G.daze,
    humanCount: G.humanCount,
    humanFatal: G.humanFatal,
    gameOver: G.gameOver,
    biggest: G.biggest,
    msg: G.msg,
    cats: G.cats.map(function (c) {
      return {
        name: c.name, fear: Math.round(c.fear * 10) / 10,
        marks: Object.assign({}, c.marks), exposed: c.exposed,
        faceBan: c.faceBan, gumCd: c.gumCd, gumUsed: c.gumUsed
      };
    }),
    plans: G.plans.map(function (p) {
      return { action: p.action, target: p.target, guards: p.guards.slice(), gum: p.gum };
    }),
    reveal: G.reveal ? {
      beat: G.reveal.beat,
      startDistance: G.reveal.startDistance,
      endDistance: G.reveal.endDistance,
      fearAfter: G.reveal.fearAfter,
      lines: G.reveal.lines.map(function (l) { return l.t; })
    } : null
  };
}

var automationApi = {
  getState: function () { return snapshotState(); },
  tap: function (x, y) { handleTap(x, y); return snapshotState(); },
  start: function () { startMatch(); return snapshotState(); },
  plan: function (side, action, target, guards, gum) {
    if (G.screen !== 'input') return { ok: false, reason: 'screen=' + G.screen, state: snapshotState() };
    var p = G.plans[side];
    p.action = action || null;
    p.target = target || null;
    p.guards = (guards || []).slice(0, 2);
    p.gum = !!gum;
    if (action === '吴') p.target = '眼';
    if (action === '棘背') p.target = '脸';
    if (action === '退') p.target = null;
    return { ok: true, state: snapshotState() };
  },
  lock: function () { if (G.screen === 'input') tryLock(); return snapshotState(); },
  advance: function () { advancePrimary(); return snapshotState(); }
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
  render();
  rafFn(frame);
}
frame();





