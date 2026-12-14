/* 存档：schema v1（设计单 §6.3）。
 * 抖音用 tt.setStorageSync；Node 自测用内存回退。
 */
'use strict';

const KEY = 'wuyiba.save';
const VERSION = 1;

let memoryStore = null;

function ttApi() {
  return (typeof tt !== 'undefined') ? tt : null;
}

function defaultNodes() {
  return {
    face_press: 0, face_skin: 0, face_line: 0,
    back_arch: 0, back_muscle: 0, back_guard: 0,
    eye_gaze: 0, eye_shield: 0, eye_view: 0,
    throat_roar: 0, throat_guard: 0, throat_break: 0
  };
}

function defaultSave() {
  return {
    version: VERSION,
    progress: {
      cleared: [],
      stars: {},
      bestBeats: {},
      chapterReward: []
    },
    talent: {
      points: 3,
      nodes: defaultNodes()
    },
    settings: {
      sound: true,
      vibrate: true,
      tutorial: true,
      colorBlind: false,
      fontScale: 1,
      hotseatTimer: false
    },
    hotseat: {
      games: 0,
      lastWinner: 0
    }
  };
}

function mergeDefaults(raw) {
  const d = defaultSave();
  if (!raw || typeof raw !== 'object') return d;
  const out = d;
  out.version = VERSION;
  if (raw.progress && typeof raw.progress === 'object') {
    out.progress.cleared = Array.isArray(raw.progress.cleared) ? raw.progress.cleared.slice() : [];
    out.progress.stars = raw.progress.stars && typeof raw.progress.stars === 'object' ? raw.progress.stars : {};
    out.progress.bestBeats = raw.progress.bestBeats && typeof raw.progress.bestBeats === 'object' ? raw.progress.bestBeats : {};
    out.progress.chapterReward = Array.isArray(raw.progress.chapterReward) ? raw.progress.chapterReward.slice() : [];
  }
  if (raw.talent && typeof raw.talent === 'object') {
    out.talent.points = typeof raw.talent.points === 'number' ? raw.talent.points : 3;
    const nodes = defaultNodes();
    if (raw.talent.nodes && typeof raw.talent.nodes === 'object') {
      for (const k in nodes) {
        if (typeof raw.talent.nodes[k] === 'number') nodes[k] = raw.talent.nodes[k];
      }
    }
    out.talent.nodes = nodes;
  }
  if (raw.settings && typeof raw.settings === 'object') {
    for (const k in out.settings) {
      if (raw.settings[k] !== undefined) out.settings[k] = raw.settings[k];
    }
  }
  if (raw.hotseat && typeof raw.hotseat === 'object') {
    out.hotseat.games = typeof raw.hotseat.games === 'number' ? raw.hotseat.games : 0;
    out.hotseat.lastWinner = typeof raw.hotseat.lastWinner === 'number' ? raw.hotseat.lastWinner : 0;
  }
  return out;
}

function load() {
  const api = ttApi();
  let raw = null;
  if (api && api.getStorageSync) {
    try {
      raw = api.getStorageSync(KEY);
    } catch (e) {
      return { save: defaultSave(), error: '读档失败，已使用默认存档' };
    }
  } else {
    raw = memoryStore;
  }
  if (!raw) return { save: defaultSave(), error: '' };
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return { save: mergeDefaults(parsed), error: '' };
  } catch (e) {
    return { save: defaultSave(), error: '存档损坏，已重置为默认值' };
  }
}

function persist(save) {
  const api = ttApi();
  if (api && api.setStorageSync) {
    try {
      api.setStorageSync(KEY, JSON.stringify(save));
    } catch (e) {
      return false;
    }
  } else {
    memoryStore = JSON.parse(JSON.stringify(save));
  }
  return true;
}

function clear() {
  const api = ttApi();
  if (api && api.removeStorageSync) {
    try { api.removeStorageSync(KEY); } catch (e) { /* noop */ }
  }
  memoryStore = null;
}

module.exports = {
  KEY: KEY,
  VERSION: VERSION,
  defaultSave: defaultSave,
  defaultNodes: defaultNodes,
  load: load,
  persist: persist,
  clear: clear
};
