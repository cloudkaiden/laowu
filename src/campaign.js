/* 关卡解锁、星级、首通与天赋点发放（设计单 §4.2/§4.3）。
 * 星级阈值是占位：只用「剩余恐惧档」与「拍数」两个维度，不引入隐藏分。
 */
'use strict';

const levelsData = require('../data/levels.js');

const LEVELS = levelsData.LEVELS;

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

// 占位星级：3★ 胜且恐惧 <25 且 ≤12 拍；2★ 胜且恐惧 <50；1★ 胜。
function starsForWin(beats, fear) {
  if (fear < 25 && beats <= 12) return 3;
  if (fear < 50) return 2;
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
  const out = { firstClear: false, stars: 0, points: 0, chapterEnd: false, perfect: false };
  if (!level) return out;

  const winStars = starsForWin(info.beats, info.fear);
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
