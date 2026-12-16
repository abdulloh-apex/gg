// Menu screens: main, agent select, roster, settings, pause, results.
import { AGENTS, AGENT_ORDER } from '../game/agents.js';
import { WEAPONS } from '../game/weapons.js';
import { ABILITY_ICONS } from './hud.js';
import { QUALITY } from '../core/graphics.js';
import { TEAM_NAMES, RULES } from '../game/match.js';
import { ROSTER } from '../config.js';
import { escapeHtml } from '../core/util.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

export class Menus {
  constructor(app) {
    this.app = app;
    this.current = null;
    this.history = [];
    this.selected = app.profile.lastAgent && ROSTER.includes(app.profile.lastAgent) ? app.profile.lastAgent : ROSTER[0];
    document.addEventListener('click', (e) => {
      const go = e.target.closest('[data-go]');
      if (go) { this.app.audio.play('click'); this.go(go.dataset.go); }
    });
    document.addEventListener('mouseover', (e) => {
      if (e.target.closest('button, .agent-card')) this.app.audio.play('hover', { gap: 0.05 });
    });
    $$('#difficulty button').forEach((b) => b.addEventListener('click', () => {
      this.app.settings.difficulty = b.dataset.diff; this.app.persist(); this.renderDifficulty(); this.app.audio.play('click');
    }));
    $('#lock-in').addEventListener('click', () => { this.app.audio.play('unlock'); this.app.startMatch(this.selected); });
    $('#resume').addEventListener('click', () => this.app.resume());
    $('#leave').addEventListener('click', () => this.app.leaveMatch());
    this.renderDifficulty();
  }

  go(name) {
    if (name === 'back') { this.show(this.history.pop() || 'main', false); return; }
    this.show(name);
  }

  show(name, push = true) {
    if (push && this.current && this.current !== name) this.history.push(this.current);
    if (this.history.length > 10) this.history.shift();
    this.current = name;
    $$('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + name));
    const r = this['render_' + name];
    if (r) r.call(this);
  }

  hideAll() { this.current = null; $$('.screen').forEach((s) => s.classList.remove('active')); }

  renderDifficulty() {
    $$('#difficulty button').forEach((b) => b.classList.toggle('on', b.dataset.diff === this.app.settings.difficulty));
  }

  render_main() {
    const p = this.app.profile;
    const meta = this.app.meta;
    $$('.needs-meta').forEach((b) => b.classList.toggle('hidden', !meta));
    let html = '';
    if (meta) html += meta.mainCards();
    else {
      const kd = p.deaths ? (p.kills / p.deaths).toFixed(2) : p.kills.toFixed(2);
      html += `<div class="card"><div class="card-label"><span>OPERATIVE</span><span>LV ${p.level}</span></div>
        <div class="profile"><div><div class="pname">${escapeHtml(p.name)}</div><div class="lvl">${p.wins} WINS · ${p.matches} MATCHES · K/D ${kd}</div></div></div></div>`;
    }
    html += `<div class="card"><div class="card-label"><span>HOW TO PLAY</span><span>RAINLINE</span></div>
      <div class="small" style="line-height:1.6">Win a round by <b style="color:#ff6b80">eliminating all 5 enemies</b> (they glow red) <i>or</i> by standing on the <b style="color:#fff">Uplink</b> pad in the center for ${RULES.captureTime} s once it unlocks — follow the ◆ marker. First to <b style="color:#fff">${RULES.winRounds} rounds</b> wins.</div>
      <div class="small" style="line-height:1.6;margin-top:8px">Bonus points for slide, wall-run and airborne kills, headshots, multi-kills and clutches.</div>
      <div class="small" style="line-height:1.7;margin-top:8px">WASD move · SHIFT sprint · CTRL slide · SPACE jump<br>Jump along a wall to <b style="color:#fff">wall-run</b> · Q ability · R reload · TAB scores</div></div>`;
    $('#main-right').innerHTML = html;
  }

  render_agents() {
    const grid = $('#agent-grid');
    grid.innerHTML = AGENT_ORDER.map((id) => {
      const a = AGENTS[id];
      const locked = !ROSTER.includes(id);
      return `<div class="agent-card ${locked ? 'locked' : ''} ${id === this.selected ? 'sel' : ''}" data-agent="${id}" style="--c:${a.color}">
        <img src="${this.app.portraits[id] || ''}" alt=""/><div class="ac-name">${a.name}<span class="ac-role">${a.role.toUpperCase()}</span></div></div>`;
    }).join('');
    grid.querySelectorAll('.agent-card').forEach((c) => c.addEventListener('click', () => {
      if (c.classList.contains('locked')) return;
      this.selected = c.dataset.agent;
      this.app.audio.play('click');
      this.render_agents();
    }));
    const a = AGENTS[this.selected], w = WEAPONS[a.weapon];
    const hero = $('#agent-hero');
    hero.style.setProperty('--agent', a.color);
    hero.innerHTML = `<div class="portrait" style="background-image:url(${this.app.portraits[a.id]})"></div>
      <div class="info"><div class="role">${a.role.toUpperCase()}</div><div class="name">${a.name}</div><div class="bio">${a.bio}</div>
      <div class="kit"><div class="card"><div class="tag">ABILITY · Q</div><h4>${ABILITY_ICONS[a.ability.id]}${a.ability.name}</h4><p>${a.ability.desc}</p></div>
      <div class="card"><div class="tag">WEAPON · ${w.type.toUpperCase()}</div><h4>${w.name}</h4><p>${weaponBlurb(w)}</p></div></div></div>`;
  }

  render_roster() {
    $('#roster').innerHTML = AGENT_ORDER.map((id) => {
      const a = AGENTS[id], w = WEAPONS[a.weapon];
      const locked = !ROSTER.includes(id);
      return `<div class="card" style="${locked ? 'opacity:.45' : ''}"><img src="${this.app.portraits[id] || ''}"/><div>
        <div class="r-role" style="color:${a.color}">${a.role.toUpperCase()}${locked ? ' · COMING SOON' : ''}</div><h3>${a.name}</h3>
        <p>${a.bio}</p><p><b style="color:#fff">${a.ability.name}</b> — ${a.ability.desc}</p><p><b style="color:#fff">${w.name}</b> (${w.type}) — ${weaponBlurb(w)}</p></div></div>`;
    }).join('');
  }

  render_settings() {
    const s = this.app.settings;
    const slider = (key, label, min, max, step, fmt = (v) => v) => `<div class="set-row"><label>${label}</label><div class="ctl"><input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${s[key]}"/><output>${fmt(s[key])}</output></div></div>`;
    const toggle = (key, label) => `<div class="set-row"><label>${label}</label><div class="ctl"><button class="toggle ${s[key] ? 'on' : ''}" data-toggle="${key}"></button></div></div>`;
    const seg = (key, label, opts) => `<div class="set-row"><label>${label}</label><div class="ctl seg">${opts.map(([v, t]) => `<button data-seg="${key}" data-val="${v}" class="${String(s[key]) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div></div>`;
    $('#settings').innerHTML = `
      <div class="set-group"><h3>PROFILE</h3><div class="set-row"><label>Player name</label><div class="ctl"><input type="text" id="pname" maxlength="16" value="${escapeHtml(this.app.profile.name)}"/></div></div></div>
      <div class="set-group"><h3>CONTROLS</h3>
        ${slider('sensitivity', 'Mouse sensitivity', 0.1, 3, 0.05, (v) => Number(v).toFixed(2))}
        ${slider('fov', 'Field of view (horizontal)', 80, 120, 1)}
        ${toggle('toggleAds', 'Toggle aim (instead of hold)')}
        ${toggle('autoSprint', 'Always sprint (hold SHIFT to walk)')}
        ${toggle('invertY', 'Invert mouse Y')}
      </div>
      <div class="set-group"><h3>GRAPHICS</h3>
        ${seg('quality', 'Quality preset', QUALITY.map((q, i) => [i, q.name.toUpperCase()]))}
        ${toggle('dynamicRes', 'Dynamic resolution (keeps FPS smooth)')}
        ${toggle('headBob', 'Camera bob')}
        ${toggle('damageNumbers', 'Damage numbers')}
        ${toggle('showFps', 'Show FPS')}
      </div>
      <div class="set-group"><h3>AUDIO</h3>
        ${slider('master', 'Master volume', 0, 1, 0.05, (v) => Math.round(v * 100))}
        ${slider('sfx', 'Effects', 0, 1, 0.05, (v) => Math.round(v * 100))}
        ${slider('music', 'Menu music', 0, 1, 0.05, (v) => Math.round(v * 100))}
      </div>`;
    const root = $('#settings');
    root.querySelectorAll('input[type=range]').forEach((inp) => inp.addEventListener('input', () => {
      const k = inp.dataset.key; s[k] = Number(inp.value);
      inp.nextElementSibling.textContent = k === 'sensitivity' ? s[k].toFixed(2) : ['master', 'sfx', 'music'].includes(k) ? Math.round(s[k] * 100) : s[k];
      this.app.applySettings();
    }));
    root.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.toggle; s[k] = !s[k]; b.classList.toggle('on', s[k]); this.app.applySettings(); this.app.audio.play('click');
    }));
    root.querySelectorAll('[data-seg]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.seg; s[k] = isNaN(Number(b.dataset.val)) ? b.dataset.val : Number(b.dataset.val);
      root.querySelectorAll(`[data-seg="${k}"]`).forEach((x) => x.classList.toggle('on', x === b));
      this.app.applySettings(k === 'quality'); this.app.audio.play('click');
    }));
    $('#pname').addEventListener('change', (e) => { this.app.profile.name = e.target.value.trim().slice(0, 16) || 'Operative'; this.app.persist(); });
  }

  render_armory() { this.app.meta?.renderArmory(); }

  render_career() { this.app.meta?.renderCareer(); }

  render_results() {
    const m = this.app.lastMatch, res = this.app.lastResult;
    const won = m.scores[0] > m.scores[1];
    const row = (a) => `<tr class="${a.isPlayer ? 'me' : ''}"><td><img src="${this.app.portraits[a.agent.id] || ''}"/>${escapeHtml(a.name)}</td><td>${Math.round(a.stats.score)}</td><td>${a.stats.kills}</td><td>${a.stats.deaths}</td><td>${a.stats.assists}</td></tr>`;
    const team = (t) => m.actors.filter((a) => a.team === t).sort((a, b) => b.stats.score - a.stats.score).map(row).join('');
    const p = m.player.stats;
    const acc = p.shots ? Math.round((p.hits / p.shots) * 100) : 0;
    const hs = p.hits ? Math.round((p.headshots / p.hits) * 100) : 0;
    const side = this.app.meta ? this.app.meta.resultsPanel(res) : `<div class="card"><div class="card-label"><span>YOUR MATCH</span></div><div class="stat-big"><div><b>${p.kills}</b><span>KILLS</span></div><div><b>${acc}%</b><span>ACCURACY</span></div><div><b>${hs}%</b><span>HEADSHOT</span></div></div></div>`;
    $('#results').innerHTML = `<div class="res-title ${won ? 'win' : 'lose'}">${won ? 'VICTORY' : 'DEFEAT'}</div>
      <div class="res-score"><span style="color:var(--ally)">${TEAM_NAMES[0]} ${m.scores[0]}</span> — <span style="color:var(--enemy)">${m.scores[1]} ${TEAM_NAMES[1]}</span></div>
      <div class="res-grid"><div class="card"><table class="res-table"><thead><tr><th>${TEAM_NAMES[0]}</th><th>SCORE</th><th>K</th><th>D</th><th>A</th></tr></thead><tbody>${team(0)}</tbody></table>
      <table class="res-table" style="margin-top:14px"><thead><tr><th>${TEAM_NAMES[1]}</th><th>SCORE</th><th>K</th><th>D</th><th>A</th></tr></thead><tbody>${team(1)}</tbody></table></div>
      <div>${side}</div></div>
      <div class="res-actions"><button class="cta" data-go="agents">PLAY AGAIN</button><button class="ghost" data-go="main">MAIN MENU</button></div>`;
  }
}

function weaponBlurb(w) {
  const mode = w.burst ? `${w.burst}-round burst` : w.auto ? `full-auto, ${w.rpm} rpm` : w.pellets > 1 ? `${w.pellets} pellets per shot` : 'semi-auto';
  return `${mode}. ${w.mag} rounds. ${Math.round(w.dmg * w.pellets)} body / ${Math.round(w.dmg * w.head)} head${w.pellets > 1 ? ' per pellet' : ''}.`;
}

