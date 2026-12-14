/* V11 固定默认打法：不随 AI 档位自适应，不读隐藏守势与本拍选择。
 * 供 v11-calibrate 与核心结案 QA 共用，保证“同一套玩家策略”。
 */
'use strict';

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
    // 恐惧 ≥70 时只有 25% 概率嚼口香糖（模拟未背熟 CD 的玩家）。
    gum: !!(level.gum && obs.gumReady && obs.myFear >= 70 && rng() < 0.25),
    faceTarget: obs.myBreak && obs.myBreak !== 'back' ? obs.myBreak : 'throat',
    gazeTarget: 'throat'
  };
}

module.exports = { playerDecision: playerDecision };
