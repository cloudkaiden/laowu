/* 关卡解锁、星级、首通与天赋点发放（设计单 §4.2/§4.3）。
 * 星级按「双方恐惧差」锚定，避免胜利时己方绝对恐惧必然偏高导致高星不可达。
 */
'use strict';

const levelsData = require('../data/levels.js');

const LEVELS = levelsData.LEVELS;
const STAR3_DIFF = 15;
const STAR3_DIFF_FIRST = 12;
const STAR3_MAX_BEATS = 13;
const STAR2_DIFF = 8;
const TOTAL_STAR_TARGET = 48;
const TOTAL_STAR_POINTS = 3;

function indexOfLevel(id) {
  for (let i = 0; i < LEVELS.length; i++) {
    if (LEVELS[i].id === id) return i;
  }
  return -1;
}

function levelById(id) {
  return levelsData.byId(id);
}

function isCleared(save, id) {
  return save.progress.cleared.indexOf(id) >= 0;
}

function isUnlocked(save, id) {
  const idx = indexOfLevel(id);
  if (idx <= 0) return idx === 0;
  const prev = LEVELS[idx - 1];
  return isCleared(save, prev.id);
}

function starsOf(save, id) {
  return save.progress.stars[id] || 0;
}

function bestBeatsOf(save, id) {
  return save.progress.bestBeats[id] || 0;
}

// 恐惧差锚：3★ 胜且对方恐惧−己方 ≥15 且 ≤13 拍；2★ 差 ≥8；1★ 其余胜利。
// 1-1 序章放宽到差 ≥12（设计允许），拍数上限不变。
function star3DiffFor(levelId) {
  return levelId === '1-1' ? STAR3_DIFF_FIRST : STAR3_DIFF;
}

function starsForWin(beats, myFear, oppFear, levelId) {
  const diff = oppFear - myFear;
  if (beats <= STAR3_MAX_BEATS && diff >= star3DiffFor(levelId)) return 3;
  if (diff >= STAR2_DIFF) return 2;
  return 1;
}

function chapterLevelIds(chapter) {
  return levelsData.chapterLevels(chapter).map(function (l) { return l.id; });
}

function chapterAllStars(save, chapter) {
  const ids = chapterLevelIds(chapter);
  return ids.every(function (id) { return starsOf(save, id) >= 3; });
}

function nextLevelId(id) {
  const idx = indexOfLevel(id);
  if (idx < 0 || idx >= LEVELS.length - 1) return null;
  return LEVELS[idx + 1].id;
}

function recordWin(save, level, info) {
  const out = { firstClear: false, stars: 0, points: 0, chapterEnd: false, chapterBonus: false, totalStarBonus: false };
  if (!level) return out;

  const winStars = starsForWin(info.beats, info.fear, info.oppFear, level.id);
  out.stars = winStars;
  if (!isCleared(save, level.id)) {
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
      out.chapterBonus = true;
      out.points += 2;
    }
  }
  // 总星奖励：全 4 章合计 ≥48/60，只发一次；代替旧「全章三星 +3」。
  // 旧存档若已拿过 :perfect，视为已领取，避免重复加点。
  const hasOldPerfect = save.progress.chapterReward.some(function (tag) {
    return /:perfect$/.test(tag);
  });
  if (level.index === 5 &&
    !hasOldPerfect &&
    save.progress.chapterReward.indexOf('all:star48') < 0 &&
    overall(save).stars >= TOTAL_STAR_TARGET) {
    save.progress.chapterReward.push('all:star48');
    out.totalStarBonus = true;
    out.points += TOTAL_STAR_POINTS;
  }
  save.talent.points += out.points;
  return out;
}

function recordHotseat(save, winnerIndex) {
  save.hotseat.games = (save.hotseat.games || 0) + 1;
  save.hotseat.lastWinner = winnerIndex;
}

function overall(save) {
  const cleared = save.progress.cleared.length;
  let stars = 0;
  for (const id in save.progress.stars) stars += save.progress.stars[id];
  return { cleared: cleared, stars: stars, total: LEVELS.length };
}

module.exports = {
  LEVELS: LEVELS,
  STAR3_DIFF: STAR3_DIFF,
  STAR3_DIFF_FIRST: STAR3_DIFF_FIRST,
  STAR3_MAX_BEATS: STAR3_MAX_BEATS,
  STAR2_DIFF: STAR2_DIFF,
  star3DiffFor: star3DiffFor,
  TOTAL_STAR_TARGET: TOTAL_STAR_TARGET,
  TOTAL_STAR_POINTS: TOTAL_STAR_POINTS,
  isCleared: isCleared,
  isUnlocked: isUnlocked,
  starsOf: starsOf,
  bestBeatsOf: bestBeatsOf,
  starsForWin: starsForWin,
  recordWin: recordWin,
  recordHotseat: recordHotseat,
  nextLevelId: nextLevelId,
  chapterAllStars: chapterAllStars,
  chapterLevelIds: chapterLevelIds,
  overall: overall
};
