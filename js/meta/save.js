// Local save data (settings + profile) in localStorage.
const KEY = 'vantaline.save.v1';

export const DEFAULT_SETTINGS = {
  sensitivity: 1.0, fov: 100, quality: 1, master: 0.8, music: 0.5, sfx: 0.9, difficulty: 'normal',
  headBob: true, damageNumbers: true, toggleAds: false, autoSprint: false, invertY: false, dynamicRes: true, showFps: false,
};

export const DEFAULT_PROFILE = {
  name: 'Operative', level: 1, xp: 0, credits: 0, rp: 0, peakRp: 0,
  matches: 0, wins: 0, losses: 0, kills: 0, deaths: 0, assists: 0, headshots: 0, shots: 0, hits: 0, rounds: 0, roundsWon: 0, mvps: 0,
  owned: ['default'], equipped: { weapon: {}, agent: {} }, lastAgent: 'kestrel',
  daily: null, streak: 0, lastDaily: null, history: [], seenUnlocks: [],
};

export function loadSave() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { raw = null; }
  const data = raw || {};
  return {
    settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) },
    profile: { ...structuredClone(DEFAULT_PROFILE), ...(data.profile || {}) },
  };
}

export function writeSave(save) {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* storage full or blocked */ }
}
