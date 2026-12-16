// Progression: competitive rank (RP), levels & credits, weapon / agent skins, daily challenge with streaks.
import { AGENTS, AGENT_ORDER } from '../game/agents.js';
import { WEAPONS, DEFAULT_SKIN } from '../game/weapons.js';
import { ROSTER } from '../config.js';
import { escapeHtml, hashStr, mulberry32, todayKey } from '../core/util.js';
import { renderPortraits, renderGun } from '../ui/portraits.js';

const $ = (s) => document.querySelector(s);

// ---- Ranks ------------------------------------------------------------------
export const TIERS = [
  { id: 'rookie', name: 'Rookie', color: '#8f98ab' },
  { id: 'operative', name: 'Operative', color: '#6fc3d9' },
  { id: 'specialist', name: 'Specialist', color: '#5dff9e' },
  { id: 'vanguard', name: 'Vanguard', color: '#ffc35a' },
  { id: 'elite', name: 'Elite', color: '#ff7a45' },
  { id: 'paragon', name: 'Paragon', color: '#c48bff' },
  { id: 'zenith', name: 'Zenith', color: '#35d6ff' },
];
const DIV_RP = 100;
const TIER_RP = DIV_RP * 3;
const ZENITH_RP = TIER_RP * (TIERS.length - 1);
const ROMAN = ['', 'I', 'II', 'III'];

export function rankOf(rp) {
  if (rp >= ZENITH_RP) {
    const t = TIERS.length - 1;
    return { tier: t, div: 0, name: 'Zenith', color: TIERS[t].color, progress: 1, into: rp - ZENITH_RP, need: 0 };
  }
  const tier = Math.floor(rp / TIER_RP);
  const step = Math.floor((rp % TIER_RP) / DIV_RP); // 0..2
  const div = 3 - step; // III -> I
  const into = rp % DIV_RP;
  return { tier, div, name: `${TIERS[tier].name} ${ROMAN[div]}`, color: TIERS[tier].color, progress: into / DIV_RP, into, need: DIV_RP };
}

const rankKey = (r) => r.tier * 4 + (3 - r.div);

export function rankBadge(rp, size = 64) {
  const r = rankOf(rp);
  const c = r.color;
  const bars = r.tier === TIERS.length - 1 ? 0 : 4 - r.div;
  let inner = '';
  if (bars === 0) {
    inner = `<path d="M32 17 L35.5 27.5 L46.5 27.6 L37.6 34 L41 44.6 L32 38.2 L23 44.6 L26.4 34 L17.5 27.6 L28.5 27.5 Z" fill="${c}"/>`;
  } else {
    for (let i = 0; i < bars; i++) {
      const y = 38 - i * 7 + (bars - 1) * 3.5;
      inner += `<path d="M21 ${y} L32 ${y - 7} L43 ${y} L43 ${y + 3.5} L32 ${y - 3.5} L21 ${y + 3.5} Z" fill="${c}"/>`;
    }
  }
  const pips = Array.from({ length: Math.min(r.tier, 6) }, (_, i) => `<rect x="${32 - (Math.min(r.tier, 6) * 5) / 2 + i * 5 + 1}" y="53" width="3" height="3" fill="${c}" opacity="0.8"/>`).join('');
  return `<svg class="rank-badge" viewBox="0 0 64 64" width="${size}" height="${size}">
    <defs><linearGradient id="rb${r.tier}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="0.28"/><stop offset="1" stop-color="${c}" stop-opacity="0.04"/></linearGradient></defs>
    <path d="M32 3 L57 17 L57 47 L32 61 L7 47 L7 17 Z" fill="url(#rb${r.tier})" stroke="${c}" stroke-width="2"/>
    <path d="M32 9 L52 20.5 L52 43.5 L32 55 L12 43.5 L12 20.5 Z" fill="none" stroke="${c}" stroke-opacity="0.35" stroke-width="1"/>
    ${inner}${pips}</svg>`;
}

// ---- Levels -------------------------------------------------------------------
const xpNeed = (level) => 1000 + (level - 1) * 120;

// ---- Cosmetics ----------------------------------------------------------------
// Weapon skins work on every weapon. `req` gates a skin behind a rank tier or the daily streak.
export const WEAPON_SKINS = [
  { ...DEFAULT_SKIN, price: 0 },
  { id: 'graphite', name: 'Graphite Weave', body: 0xffffff, accent: 0x101216, glow: 0x3ee0ff, metal: 0.45, rough: 0.42, pattern: { kind: 'carbon', a: '#1a1d24', b: '#2c313c' }, price: 400 },
  { id: 'ember', name: 'Ember', body: 0x3a1a12, accent: 0x140c0a, glow: 0xff6a3d, metal: 0.55, rough: 0.35, price: 400 },
  { id: 'arctic', name: 'Arctic Drift', body: 0xffffff, accent: 0x5a6576, glow: 0x7fd8ff, metal: 0.2, rough: 0.6, pattern: { kind: 'camo', a: '#c9d1dc', b: '#7e8a9c' }, price: 600 },
  { id: 'tidal', name: 'Tidal', body: 0xffffff, accent: 0x08182a, glow: 0x35d6ff, metal: 0.35, rough: 0.4, pattern: { kind: 'waves', a: '#0b2440', b: '#1f7fbf' }, price: 600 },
  { id: 'synth', name: 'Synthwave', body: 0xffffff, accent: 0x1a0a24, glow: 0xff7ad1, metal: 0.4, rough: 0.35, pattern: { kind: 'gradient', a: '#ff2fb4', b: '#3b1bff' }, price: 800 },
  { id: 'circuit', name: 'Live Circuit', body: 0xffffff, accent: 0x08100c, glow: 0x5dff9e, metal: 0.5, rough: 0.4, pattern: { kind: 'circuit', a: '#0c1418', b: '#1fe0a0' }, reticle: 0x5dff9e, price: 800 },
  { id: 'marble', name: 'Noir Marble', body: 0xffffff, accent: 0x0c0c0e, glow: 0xffffff, metal: 0.3, rough: 0.22, pattern: { kind: 'marble', a: '#16161a', b: '#d8d8e0' }, price: 1000 },
  { id: 'oilslick', name: 'Oil Slick', body: 0x202226, accent: 0x0d0e10, glow: 0xc48bff, metal: 0.9, rough: 0.18, iridescent: true, price: 1500 },
  { id: 'vanguard', name: 'Vanguard Gilt', body: 0xc9a24a, accent: 0x1a1610, glow: 0xffc35a, metal: 0.95, rough: 0.24, reticle: 0xffc35a, req: { tier: 3 } },
  { id: 'paragon', name: 'Paragon Prism', body: 0xffffff, accent: 0x140e20, glow: 0xc48bff, metal: 0.85, rough: 0.2, iridescent: true, pattern: { kind: 'gradient', a: '#6a3cff', b: '#ff4fd8' }, reticle: 0xc48bff, req: { tier: 5 } },
  { id: 'daybreak', name: 'Daybreak', body: 0xffffff, accent: 0x2a1408, glow: 0xffb43a, metal: 0.6, rough: 0.3, pattern: { kind: 'gradient', a: '#ff6a3d', b: '#ffd27a' }, reticle: 0xffb43a, req: { streak: 7 } },
];

// Alternate styles per agent (palette swaps of the same design).
export const AGENT_STYLES = {
  kestrel: [
    { id: 'ghostwire', name: 'Ghostwire', price: 900, look: { suit: 0xc9cdd6, armor: 0x7d8798, accent: 0x35d6ff, skin: 0x8a6650, trim: 0x2a2e36 } },
    { id: 'redline', name: 'Redline', price: 1200, look: { suit: 0x1a1012, armor: 0x5a1a22, accent: 0xff3d5a, skin: 0x8a6650, trim: 0x0f0a0b } },
  ],
  halden: [
    { id: 'ironclad', name: 'Ironclad', price: 900, look: { suit: 0x202428, armor: 0x4a525c, accent: 0x9fb4c8, skin: 0x5a4030, trim: 0x111316 } },
    { id: 'sunforge', name: 'Sunforge', price: 1200, look: { suit: 0x2a2018, armor: 0xb08a3a, accent: 0xffd27a, skin: 0x5a4030, trim: 0x1a140e } },
  ],
  vesna: [
    { id: 'whiteout', name: 'Whiteout', price: 900, look: { suit: 0xd8d5e0, armor: 0x8f89a6, accent: 0xc48bff, skin: 0x9a7560, trim: 0x2a2632 } },
    { id: 'viper', name: 'Viper', price: 1200, look: { suit: 0x0e1a12, armor: 0x1e3a24, accent: 0x5dff9e, skin: 0x9a7560, trim: 0x0a120c } },
  ],
  orrin: [
    { id: 'static', name: 'Static', price: 900, look: { suit: 0x1a1a1e, armor: 0x5a5a66, accent: 0xffc35a, skin: 0x6e5040, trim: 0x101012 } },
    { id: 'deepsea', name: 'Deep Sea', price: 1200, look: { suit: 0x0c1624, armor: 0x1e3a5a, accent: 0x35d6ff, skin: 0x6e5040, trim: 0x08101a } },
  ],
  wren: [
    { id: 'fieldmedic', name: 'Field Medic', price: 900, look: { suit: 0x1c201a, armor: 0x4a5a46, accent: 0xd43c3c, skin: 0xb08068, trim: 0x121410 } },
    { id: 'nightshift', name: 'Nightshift', price: 1200, look: { suit: 0x10141c, armor: 0x2a3448, accent: 0x35d6ff, skin: 0xb08068, trim: 0x0a0d12 } },
  ],
  torq: [
    { id: 'hazard', name: 'Hazard', price: 900, look: { suit: 0x222222, armor: 0xd0a81e, accent: 0x1a1a1a, skin: 0x4a3428, trim: 0x141414 } },
    { id: 'cinder', name: 'Cinder', price: 1200, look: { suit: 0x1a1a1c, armor: 0x2a2a2e, accent: 0xff3d00, skin: 0x4a3428, trim: 0x0e0e10 } },
  ],
};

// ---- Daily challenge ------------------------------------------------------------
const CHALLENGES = [
  { id: 'wins', goal: 2, text: () => 'Win 2 matches', count: (m, ctx) => (ctx.won ? 1 : 0) },
  { id: 'kills', goal: 25, text: () => 'Get 25 eliminations', count: (m) => m.player.stats.kills },
  { id: 'heads', goal: 8, text: () => 'Land 8 headshot eliminations', count: (m) => m.events.kills.filter((k) => k.killer === m.player.name && k.headshot).length },
  { id: 'uplink', goal: 3, text: () => 'Win 3 rounds by capturing the Uplink', count: (m) => m.events.rounds.filter((r) => r.winner === 0 && r.reason === 'UPLINK CAPTURED').length },
  { id: 'agent', goal: 8, agent: true, text: (d) => `Win 8 rounds as ${AGENTS[d.agent].name[0] + AGENTS[d.agent].name.slice(1).toLowerCase()}`, count: (m, ctx, d) => (m.player.agent.id === d.agent ? m.scores[0] : 0) },
  { id: 'damage', goal: 4000, text: () => 'Deal 4,000 damage', count: (m) => Math.round(m.player.stats.damage) },
  { id: 'move', goal: 5, text: () => 'Get 5 eliminations while sliding, wall-running or in the air', count: (m) => m.player.stats.moveKills },
  { id: 'ability', goal: 12, text: () => 'Use your ability 12 times', count: (m) => m.player.stats.abilityUses },
];
const DAILY_REWARD = { credits: 300, xp: 500 };

function dayKeyOffset(days) { const d = new Date(); d.setDate(d.getDate() + days); return todayKey(d); }

export class Meta {
  constructor(app) {
    this.app = app;
    this.p = app.profile;
    this.tab = 'weapon';
    this.armoryAgent = ROSTER.includes(this.p.lastAgent) ? this.p.lastAgent : ROSTER[0];
    this.previews = {};
    this.lookPortraits = {};
    this.ensureDaily();
    this.grantRankRewards();
    this.bindArmory();
    // Show the player's equipped agent styles in their own portraits.
    const looks = {};
    for (const id of AGENT_ORDER) { const l = this.equippedAgentLook(id); if (l) looks[id] = l; }
    if (Object.keys(looks).length) Object.assign(app.portraits, renderPortraits(app.gfx, Object.keys(looks), undefined, looks));
  }

  // -- profile helpers
  owns(key) { return this.p.owned.includes(key); }
  rank() { return rankOf(this.p.rp); }

  ensureDaily() {
    const key = todayKey();
    if (this.p.daily && this.p.daily.key === key) return this.p.daily;
    const rng = mulberry32(hashStr('vantaline-daily-' + key));
    const ch = CHALLENGES[Math.floor(rng() * CHALLENGES.length)];
    this.p.daily = { key, id: ch.id, progress: 0, done: false, agent: ch.agent ? ROSTER[Math.floor(rng() * ROSTER.length)] : null };
    // A missed day breaks the streak.
    if (this.p.lastDaily && this.p.lastDaily !== dayKeyOffset(-1) && this.p.lastDaily !== key) this.p.streak = 0;
    this.app.persist();
    return this.p.daily;
  }

  dailyInfo() {
    const d = this.ensureDaily();
    const ch = CHALLENGES.find((c) => c.id === d.id);
    return { d, ch, text: ch.text(d), goal: ch.goal };
  }

  grantRankRewards() {
    const unlocked = [];
    const r = this.rank();
    for (const s of WEAPON_SKINS) {
      const key = 'w:' + s.id;
      if (this.owns(key) || !s.req) continue;
      if ((s.req.tier != null && r.tier >= s.req.tier) || (s.req.streak && this.p.streak >= s.req.streak)) { this.p.owned.push(key); unlocked.push(s.name + ' weapon skin'); }
    }
    return unlocked;
  }

  equippedWeaponSkin(agentId) {
    const id = this.p.equipped.weapon[agentId];
    const s = id && WEAPON_SKINS.find((w) => w.id === id);
    return s && this.owns('w:' + s.id) ? s : DEFAULT_SKIN;
  }

  equippedAgentLook(agentId) {
    const id = this.p.equipped.agent[agentId];
    const s = id && (AGENT_STYLES[agentId] || []).find((x) => x.id === id);
    return s && this.owns(`a:${agentId}:${s.id}`) ? s.look : null;
  }

  // -- match result --------------------------------------------------------------
  recordMatch(m) {
    const p = this.p, s = m.player.stats;
    const won = m.scores[0] > m.scores[1];
    const diff = m.opts.difficulty || 'normal';
    const team = m.actors.filter((a) => a.team === 0).sort((a, b) => b.stats.score - a.stats.score);
    const place = team.indexOf(m.player);
    const mvp = [...m.actors].sort((a, b) => b.stats.score - a.stats.score)[0] === m.player;
    const margin = Math.abs(m.scores[0] - m.scores[1]);

    // Rating
    const rankBefore = rankOf(p.rp);
    const perf = [8, 5, 3, 1, 0][place] ?? 0;
    let rp;
    if (won) rp = Math.round((18 + perf + Math.min(4, margin)) * ({ easy: 0.6, normal: 1, hard: 1.25 }[diff] ?? 1));
    else {
      rp = -Math.round(Math.max(6, 17 - perf - (margin <= 2 ? 4 : 0)) * ({ easy: 1.2, normal: 1, hard: 0.8 }[diff] ?? 1));
      if (rankBefore.tier === 0) rp = Math.round(rp / 2);
    }
    const rpBefore = p.rp;
    p.rp = Math.max(0, p.rp + rp);
    p.peakRp = Math.max(p.peakRp, p.rp);
    const rankAfter = rankOf(p.rp);

    // XP & credits
    const xp = [['Match complete', 200], ['Rounds won', m.scores[0] * 30], ['Eliminations', s.kills * 25], ['Assists', s.assists * 10]];
    if (won) xp.push(['Victory', 250]);
    if (mvp) xp.push(['MVP', 100]);
    let credits = 60 + m.scores[0] * 12 + (won ? 120 : 0);

    // Daily challenge
    const { d, ch, text } = this.dailyInfo();
    const dailyBefore = d.progress;
    let dailyDone = false;
    if (!d.done) {
      d.progress = Math.min(ch.goal, d.progress + ch.count(m, { won }, d));
      if (d.progress >= ch.goal) {
        d.done = true; dailyDone = true;
        p.streak = p.lastDaily === dayKeyOffset(-1) ? p.streak + 1 : 1;
        p.lastDaily = d.key;
        xp.push(['Daily challenge', DAILY_REWARD.xp]);
        credits += DAILY_REWARD.credits;
        if (p.streak % 3 === 0) credits += 300;
      }
    }

    const xpGain = xp.reduce((t, [, v]) => t + v, 0);
    const levelBefore = p.level;
    p.xp += xpGain;
    while (p.xp >= xpNeed(p.level)) { p.xp -= xpNeed(p.level); p.level++; credits += 250; }
    p.credits += credits;

    // Lifetime stats
    p.matches++; if (won) p.wins++; else p.losses++;
    p.kills += s.kills; p.deaths += s.deaths; p.assists += s.assists; p.headshots += s.headshots;
    p.shots += s.shots; p.hits += s.hits; p.rounds += m.scores[0] + m.scores[1]; p.roundsWon += m.scores[0];
    if (mvp) p.mvps++;
    p.history.unshift({ t: Date.now(), won, agent: m.player.agent.id, score: `${m.scores[0]}-${m.scores[1]}`, k: s.kills, d: s.deaths, a: s.assists, rp, diff });
    p.history = p.history.slice(0, 12);

    const unlocks = this.grantRankRewards();
    return {
      won, rp, rpBefore, rpAfter: p.rp, rankBefore, rankAfter, mvp,
      promoted: rankKey(rankAfter) > rankKey(rankBefore), demoted: rankKey(rankAfter) < rankKey(rankBefore),
      xp, xpGain, levelBefore, levelAfter: p.level, credits,
      daily: { text, goal: ch.goal, before: dailyBefore, after: d.progress, done: d.done, justDone: dailyDone, streak: p.streak },
      unlocks,
    };
  }

  // -- UI: main menu ------------------------------------------------------------
  mainCards() {
    const p = this.p, r = this.rank();
    const kd = p.deaths ? (p.kills / p.deaths).toFixed(2) : p.kills.toFixed(2);
    const { d, text, goal } = this.dailyInfo();
    const now = new Date(), mid = new Date(now); mid.setHours(24, 0, 0, 0);
    const hrs = Math.floor((mid - now) / 3.6e6), mins = Math.floor(((mid - now) % 3.6e6) / 6e4);
    return `<div class="card"><div class="card-label"><span>OPERATIVE</span><span>LV ${p.level}</span></div>
      <div class="profile">${rankBadge(p.rp, 64)}<div style="flex:1"><div class="pname">${escapeHtml(p.name)}</div>
      <div class="rank-name" style="color:${r.color}">${r.name}</div>
      <div class="bar" style="--c:${r.color}"><div style="width:${(r.div ? r.progress : 1) * 100}%"></div></div>
      <div class="small" style="margin-top:6px">${r.div ? `${r.into} / ${r.need} RP` : `${r.into} RP above Zenith`} · ${p.wins} wins · K/D ${kd}</div></div></div>
      <div class="bar gold"><div style="width:${(p.xp / xpNeed(p.level)) * 100}%"></div></div>
      <div class="small" style="margin-top:6px;display:flex;justify-content:space-between"><span>${p.xp} / ${xpNeed(p.level)} XP</span><span style="color:var(--gold)">◆ ${p.credits} CR</span></div></div>
      <div class="card daily"><div class="card-label"><span>DAILY CHALLENGE</span><span>${d.done ? 'COMPLETE' : `RESETS ${hrs}H ${mins}M`}</span></div>
      <div class="d-title">${text}</div>
      <div class="bar ${d.done ? 'ok' : ''}"><div style="width:${(d.progress / goal) * 100}%"></div></div>
      <div class="small" style="margin-top:8px;display:flex;justify-content:space-between"><span>${d.progress} / ${goal}</span><span>+${DAILY_REWARD.credits} CR · +${DAILY_REWARD.xp} XP</span></div>
      <div class="streak">${Array.from({ length: 7 }, (_, i) => `<i class="${i < (p.streak % 7 || (p.streak ? 7 : 0)) ? 'on' : ''}"></i>`).join('')}<span>${p.streak} DAY STREAK${p.streak >= 7 || this.owns('w:daybreak') ? '' : ' · 7 DAYS UNLOCKS DAYBREAK'}</span></div></div>`;
  }

  // -- UI: results ----------------------------------------------------------------
  resultsPanel(res) {
    if (!res || res.rp === undefined) return '';
    const r = res.rankAfter;
    const sign = res.rp >= 0 ? '+' : '';
    const xpRows = res.xp.filter(([, v]) => v > 0).map(([k, v]) => `<div class="xp-row"><span>${k}</span><b>+${v}</b></div>`).join('');
    const promo = res.promoted ? `<div class="chip gold" style="margin-top:10px">PROMOTED</div>` : res.demoted ? `<div class="chip" style="margin-top:10px">DEMOTED</div>` : '';
    const lvl = res.levelAfter > res.levelBefore ? `<div class="chip gold">LEVEL ${res.levelAfter}</div>` : '';
    const dl = res.daily;
    const unlocks = res.unlocks.map((u) => `<div class="chip ok" style="margin:6px 6px 0 0">UNLOCKED · ${escapeHtml(u)}</div>`).join('');
    return `<div class="card"><div class="card-label"><span>RANK</span><span>${res.mvp ? '<b style="color:var(--gold)">MVP</b>' : ''}</span></div>
      <div class="profile">${rankBadge(res.rpAfter, 72)}<div style="flex:1"><div class="rank-name big" style="color:${r.color}">${r.name}</div>
      <div class="rp-delta ${res.rp >= 0 ? 'up' : 'down'}">${sign}${res.rp} RP</div>
      <div class="bar" style="--c:${r.color}"><div style="width:${(r.div ? r.progress : 1) * 100}%"></div></div>${promo}</div></div></div>
      <div class="card" style="margin-top:14px"><div class="card-label"><span>REWARDS</span><span>${lvl}</span></div>${xpRows}
      <div class="xp-row total"><span>Total XP</span><b>+${res.xpGain}</b></div><div class="xp-row total"><span>Credits</span><b style="color:var(--gold)">+${res.credits} CR</b></div>${unlocks}</div>
      <div class="card" style="margin-top:14px"><div class="card-label"><span>DAILY CHALLENGE</span><span>${dl.done ? (dl.justDone ? 'COMPLETED!' : 'DONE') : `${dl.after} / ${dl.goal}`}</span></div>
      <div class="small">${dl.text}</div><div class="bar ${dl.done ? 'ok' : ''}"><div style="width:${(dl.after / dl.goal) * 100}%"></div></div>
      ${dl.justDone ? `<div class="small" style="margin-top:8px;color:#5dff9e">Streak: ${dl.streak} day${dl.streak > 1 ? 's' : ''}</div>` : ''}</div>`;
  }

  // -- UI: career ----------------------------------------------------------------
  renderCareer() {
    const p = this.p, r = this.rank();
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
    const kd = p.deaths ? (p.kills / p.deaths).toFixed(2) : p.kills.toFixed(2);
    const stats = [['Matches', p.matches], ['Win rate', pct(p.wins, p.matches) + '%'], ['K/D', kd], ['Eliminations', p.kills], ['Headshot %', pct(p.headshots, p.hits) + '%'], ['Accuracy', pct(p.hits, p.shots) + '%'], ['Rounds won', p.roundsWon], ['MVPs', p.mvps]];
    const ladder = TIERS.map((t, i) => {
      const rp = i * TIER_RP;
      const reward = WEAPON_SKINS.find((s) => s.req && s.req.tier === i);
      const reached = p.peakRp >= rp;
      return `<div class="ladder-step ${r.tier === i ? 'cur' : ''} ${reached ? 'reached' : ''}">${rankBadge(rp + (i < TIERS.length - 1 ? 2 * DIV_RP : 0), 44)}
        <div><div style="color:${t.color};font-family:var(--display);letter-spacing:.14em;font-weight:600">${t.name.toUpperCase()}</div>
        <div class="small">${rp} RP${reward ? ` · Unlocks <b style="color:#fff">${reward.name}</b>` : ''}</div></div></div>`;
    }).join('');
    const hist = p.history.length ? p.history.map((h) => `<tr><td><span class="${h.won ? 'w' : 'l'}">${h.won ? 'WIN' : 'LOSS'}</span></td><td><img src="${this.app.portraits[h.agent] || ''}"/>${AGENTS[h.agent]?.name || ''}</td><td>${h.score}</td><td>${h.k} / ${h.d} / ${h.a}</td><td class="${h.rp >= 0 ? 'w' : 'l'}">${h.rp >= 0 ? '+' : ''}${h.rp}</td></tr>`).join('')
      : '<tr><td colspan="5" class="small" style="padding:14px 8px">No matches yet. Lock in and play!</td></tr>';
    $('#career').innerHTML = `
      <div class="career-col">
        <div class="card career-rank">${rankBadge(p.rp, 120)}<div><div class="small">CURRENT RANK</div><div class="rank-name huge" style="color:${r.color}">${r.name}</div>
          <div class="bar" style="--c:${r.color};width:260px"><div style="width:${(r.div ? r.progress : 1) * 100}%"></div></div>
          <div class="small" style="margin-top:8px">${r.div ? `${r.need - r.into} RP to next division` : 'Top of the ladder'} · Peak ${rankOf(p.peakRp).name}</div></div></div>
        <div class="card"><div class="card-label"><span>LIFETIME</span><span>LV ${p.level}</span></div><div class="stat-grid">${stats.map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`).join('')}</div></div>
        <div class="card"><div class="card-label"><span>RECENT MATCHES</span></div><table class="hist">${hist}</table></div>
      </div>
      <div class="card ladder"><div class="card-label"><span>RANK LADDER</span><span>WIN TO CLIMB</span></div>${ladder}
        <div class="small" style="margin-top:12px;line-height:1.6">Wins earn 18–30 RP (more for top scores and on Hard). Losses cost less when you played well or the score was close.</div></div>`;
  }

  // -- UI: armory ----------------------------------------------------------------
  bindArmory() {
    $('#armory').addEventListener('click', (e) => {
      const t = e.target.closest('[data-act]');
      if (!t) return;
      const { act, id } = t.dataset;
      if (act === 'tab') { this.tab = id; }
      else if (act === 'agent') { this.armoryAgent = id; }
      else if (act === 'buy') this.buy(id);
      else if (act === 'equip') this.equip(id);
      this.app.audio.play('click');
      this.renderArmory();
    });
  }

  buy(key) {
    const item = this.itemFor(key);
    if (!item || this.owns(key) || this.p.credits < item.price) { this.app.audio.play('dry'); return; }
    this.p.credits -= item.price;
    this.p.owned.push(key);
    this.app.audio.play('unlock');
    this.equip(key);
  }

  equip(key) {
    if (!this.owns(key) && key !== 'w:default' && key !== 'a:default') return;
    const ag = this.armoryAgent;
    if (key.startsWith('w:')) this.p.equipped.weapon[ag] = key.slice(2);
    else {
      const id = key === 'a:default' ? null : key.split(':')[2];
      this.p.equipped.agent[ag] = id;
      const look = this.equippedAgentLook(ag);
      Object.assign(this.app.portraits, renderPortraits(this.app.gfx, [ag], undefined, look ? { [ag]: look } : {}));
    }
    this.app.persist();
  }

  itemFor(key) {
    if (key.startsWith('w:')) return WEAPON_SKINS.find((s) => s.id === key.slice(2));
    const [, ag, id] = key.split(':');
    return (AGENT_STYLES[ag] || []).find((s) => s.id === id);
  }

  gunPreview(weaponId, skin) {
    const k = weaponId + ':' + skin.id;
    if (!this.previews[k]) this.previews[k] = renderGun(this.app.gfx, weaponId, skin);
    return this.previews[k];
  }

  lookPreview(agentId, style) {
    const k = agentId + ':' + (style ? style.id : 'default');
    if (!this.lookPortraits[k]) this.lookPortraits[k] = renderPortraits(this.app.gfx, [agentId], [300, 380], style ? { [agentId]: style.look } : {})[agentId];
    return this.lookPortraits[k];
  }

  renderArmory() {
    const p = this.p, ag = AGENTS[this.armoryAgent], r = this.rank();
    $('#armory-credits').innerHTML = `<span>◆</span> ${p.credits} CR`;
    const agents = ROSTER.map((id) => `<button class="arm-agent ${id === this.armoryAgent ? 'on' : ''}" data-act="agent" data-id="${id}" style="--c:${AGENTS[id].color}"><img src="${this.app.portraits[id]}"/><span>${AGENTS[id].name}</span></button>`).join('');
    const card = (key, name, img, price, state, sub) => {
      let btn;
      if (state === 'equipped') btn = '<div class="chip ok">EQUIPPED</div>';
      else if (state === 'owned') btn = `<button class="arm-btn" data-act="equip" data-id="${key}">EQUIP</button>`;
      else if (state === 'locked') btn = `<div class="chip">${sub}</div>`;
      else btn = `<button class="arm-btn buy ${p.credits < price ? 'poor' : ''}" data-act="buy" data-id="${key}">◆ ${price}</button>`;
      return `<div class="arm-card ${state}"><img src="${img}"/><div class="arm-meta"><div class="arm-name">${name}</div>${btn}</div></div>`;
    };
    let items = '';
    if (this.tab === 'weapon') {
      const cur = this.equippedWeaponSkin(this.armoryAgent).id;
      items = WEAPON_SKINS.map((s) => {
        const key = 'w:' + s.id;
        const owned = s.id === 'default' || this.owns(key);
        let state = owned ? (cur === s.id ? 'equipped' : 'owned') : s.req ? 'locked' : 'buy';
        const sub = s.req ? (s.req.tier != null ? `REACH ${TIERS[s.req.tier].name.toUpperCase()}` : `${s.req.streak}-DAY STREAK`) : '';
        return card(key, s.name, this.gunPreview(ag.weapon, s), s.price, state, sub);
      }).join('');
    } else {
      const curId = p.equipped.agent[this.armoryAgent] || null;
      const styles = [{ id: null, name: 'Standard', price: 0 }, ...(AGENT_STYLES[this.armoryAgent] || [])];
      items = styles.map((s) => {
        const key = s.id ? `a:${this.armoryAgent}:${s.id}` : 'a:default';
        const owned = !s.id || this.owns(key);
        const state = owned ? ((curId || null) === s.id && (!s.id || this.owns(key)) ? 'equipped' : 'owned') : 'buy';
        return card(key, s.name, this.lookPreview(this.armoryAgent, s.id ? s : null), s.price, state, '');
      }).join('');
    }
    $('#armory').innerHTML = `
      <div class="arm-side"><div class="card-label"><span>AGENT</span></div>${agents}</div>
      <div class="arm-main">
        <div class="arm-tabs"><button class="${this.tab === 'weapon' ? 'on' : ''}" data-act="tab" data-id="weapon">WEAPON SKINS <small>${WEAPONS[ag.weapon].name}</small></button>
        <button class="${this.tab === 'agent' ? 'on' : ''}" data-act="tab" data-id="agent">AGENT STYLES <small>${ag.name}</small></button>
        <div class="arm-hint small">Earn credits every match · rank ${r.name}</div></div>
        <div class="arm-grid ${this.tab}">${items}</div>
      </div>`;
  }
}
