// In-match HUD (DOM overlay): scores, timer, health, ammo, ability, minimap, killfeed, crosshair.
import * as THREE from 'three';
import { fmtTime, clamp, escapeHtml as esc } from '../core/util.js';
import { RULES, TEAM_NAMES } from '../game/match.js';
import { AGENTS } from '../game/agents.js';

const $ = (s) => document.querySelector(s);
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

export const ABILITY_ICONS = {
  grapple: '<svg viewBox="0 0 48 48"><path d="M10 38 L30 18" stroke="currentColor" stroke-width="3" fill="none"/><path d="M28 10 L38 20 M30 18 l8 -8 M30 18 l-2 -8 M30 18 l8 2" stroke="currentColor" stroke-width="3" stroke-linecap="round" fill="none"/><circle cx="10" cy="38" r="4" fill="currentColor"/></svg>',
  bulwark: '<svg viewBox="0 0 48 48"><rect x="8" y="10" width="32" height="28" rx="2" fill="none" stroke="currentColor" stroke-width="3"/><path d="M8 20 H40 M8 29 H40 M18 10 V38 M30 10 V38" stroke="currentColor" stroke-width="1.6" opacity=".6"/><path d="M6 40 H42" stroke="currentColor" stroke-width="4"/></svg>',
  phase: '<svg viewBox="0 0 48 48"><circle cx="13" cy="24" r="6" fill="none" stroke="currentColor" stroke-width="2.5" stroke-dasharray="3 3"/><circle cx="35" cy="24" r="7" fill="currentColor"/><path d="M20 24 H27 M24 20 l4 4 -4 4" stroke="currentColor" stroke-width="3" fill="none"/></svg>',
  pulse: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="4" fill="currentColor"/><circle cx="24" cy="24" r="11" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="24" cy="24" r="18" fill="none" stroke="currentColor" stroke-width="2" opacity=".55"/></svg>',
  mend: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="17" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M24 14 V34 M14 24 H34" stroke="currentColor" stroke-width="5"/></svg>',
  arc: '<svg viewBox="0 0 48 48"><circle cx="24" cy="27" r="11" fill="none" stroke="currentColor" stroke-width="3"/><path d="M26 8 L20 24 H27 L22 38" stroke="currentColor" stroke-width="3" fill="none" stroke-linejoin="round"/></svg>',
};

export class HUD {
  constructor(app) {
    this.app = app;
    this.root = $('#hud');
    this.el = {
      scoreA: $('#score-a'), scoreB: $('#score-b'), timer: $('#round-timer'), roundNo: $('#round-no'),
      pipsA: $('#pips-a'), pipsB: $('#pips-b'), uplink: $('#uplink-status'), capFill: $('#cap-fill'), capLabel: $('#cap-label'),
      hp: $('#hp-num'), hpFill: $('#hp-fill'), hpGhost: $('#hp-ghost'), agentName: $('#hud-agent-name'), agentImg: $('#hud-agent-img'),
      ammo: $('#ammo-num'), mag: $('#ammo-mag'), weapon: $('#weapon-name'), reload: $('#reload-bar'),
      ability: $('#ability'), abilityIcon: $('#ability-icon'), abilityName: $('#ability-name'), abilityRing: $('#ability-ring'), abilityCd: $('#ability-cd'),
      cross: $('#crosshair'), hit: $('#hitmarker'), feed: $('#killfeed'), banner: $('#banner'), notify: $('#notify'),
      killBanner: $('#killbanner'), death: $('#death'), spectate: $('#spectate'), scope: $('#scope'), dmg: $('#dmg-ind'),
      scoreboard: $('#scoreboard'), flash: $('#screen-flash'), mini: $('#minimap'), numbers: $('#dmg-numbers'), speed: $('#speed-lines'),
      prep: $('#prep-count'), tags: $('#tags'), obj: $('#obj-marker'), objCard: $('#objective-card'),
      callout: $('#callout'), pops: $('#score-pops'), aliveA: $('#alive-a'), aliveB: $('#alive-b'),
    };
    this.objLabel = this.el.obj.querySelector('.om-label');
    this.objDist = this.el.obj.querySelector('.om-dist');
    this.miniCtx = this.el.mini.getContext('2d');
    this.hpShown = 100; this.ghost = 100;
    this.cache = {};
    this.hitT = 0; this.damageFx = 0; this.healFx = 0;
    this.indicators = [];
    this.numbers = [];
  }

  set(key, el, val) {
    if (this.cache[key] === val) return;
    this.cache[key] = val;
    el.textContent = val;
  }

  show(on) {
    this.root.classList.toggle('hidden', !on);
    this.reset();
  }

  // Clear everything transient so nothing leaks from one match into the next.
  reset() {
    this.cache = {};
    const e = this.el;
    for (const k of ['scope', 'death', 'spectate', 'banner', 'notify', 'killBanner', 'scoreboard', 'obj', 'objCard', 'callout']) e[k].classList.remove('show');
    e.feed.innerHTML = ''; e.dmg.innerHTML = ''; e.numbers.innerHTML = ''; e.tags.innerHTML = ''; e.pops.innerHTML = '';
    this.indicators = []; this.numbers = [];
    this.damageFx = 0; this.healFx = 0; this._spec = null;
    const gu = this.app.gfx.grade.uniforms;
    gu.damage.value = 0; gu.desat.value = 0; gu.heal.value = 0; gu.speed.value = 0; gu.flash.value.set(0, 0, 0);
  }

  bakeMinimap(world, bounds) {
    const S = 3.2; // px per meter
    const pad = 4;
    const w = (bounds.maxx - bounds.minx + pad * 2) * S, h = (bounds.maxz - bounds.minz + pad * 2) * S;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    x.fillStyle = 'rgba(16,20,32,0.92)'; x.fillRect(0, 0, w, h);
    const toX = (wx) => (wx - bounds.minx + pad) * S, toY = (wz) => (wz - bounds.minz + pad) * S;
    for (const b of world.boxes) {
      if (!b.move || b.max.y < 0.5 || b.tag === 'barrier') continue;
      if (b.max.x < bounds.minx - pad || b.min.x > bounds.maxx + pad || b.max.z < bounds.minz - pad || b.min.z > bounds.maxz + pad) continue;
      const tall = b.max.y > 6;
      x.fillStyle = tall ? 'rgba(70,82,110,1)' : b.min.y > 3 ? 'rgba(60,70,100,0.7)' : 'rgba(95,108,140,0.85)';
      x.fillRect(toX(b.min.x), toY(b.min.z), (b.max.x - b.min.x) * S, (b.max.z - b.min.z) * S);
    }
    // deck outline
    x.strokeStyle = 'rgba(150,170,255,0.5)'; x.lineWidth = 1.5;
    x.strokeRect(toX(20), toY(-28), 8 * S, 56 * S);
    this.mini = { canvas: c, S, toX, toY };
  }

  roundStart(m) {
    this.el.death.classList.remove('show');
    this.el.spectate.classList.remove('show');
    this.el.banner.classList.remove('show');
    this.app.input.mouse.leftPressed = false;
    const p = m.player;
    this.el.agentName.textContent = p.agent.name;
    this.el.agentImg.src = this.app.portraits[p.agent.id] || '';
    this.el.weapon.textContent = `${p.weapon.name} · ${p.weapon.type.toUpperCase()}`;
    this.el.abilityIcon.innerHTML = ABILITY_ICONS[p.agent.ability.id];
    this.el.abilityName.textContent = p.agent.ability.name;
    this.root.style.setProperty('--agent', p.agent.color);
    this.buildPips(m);
    this.buildTags(m);
    this.objectiveCard(m);
    this.hpShown = this.ghost = 100;
    this.el.feed.innerHTML = '';
  }

  buildPips(m) {
    for (const team of [0, 1]) {
      const el = team === 0 ? this.el.pipsA : this.el.pipsB;
      el.innerHTML = '';
      for (const a of m.actors.filter((x) => x.team === team)) {
        const d = document.createElement('div');
        d.className = 'pip';
        d.style.backgroundImage = `url(${this.app.portraits[a.agent.id] || ''})`;
        d.title = a.name;
        a._pip = d;
        el.appendChild(d);
      }
    }
  }

  update(m, dt) {
    const p = m.player, el = this.el;
    // Scores & timer
    this.set('sa', el.scoreA, m.scores[0]);
    this.set('sb', el.scoreB, m.scores[1]);
    this.set('rn', el.roundNo, `ROUND ${m.round}`);
    const t = m.phase === 'prep' ? m.timer : m.phase === 'live' ? m.timer : 0;
    this.set('tm', el.timer, fmtTime(t));
    el.timer.classList.toggle('low', m.phase === 'live' && m.timer < 10);
    if (this._cardCount) this.set('prep', this._cardCount, m.phase === 'prep' ? Math.max(1, Math.ceil(m.timer)) : 'GO');
    el.objCard.classList.toggle('show', m.phase === 'prep');
    for (const a of m.actors) if (a._pip) a._pip.classList.toggle('dead', !a.alive);
    this.set('aa', el.aliveA, m.alive(p.team));
    this.set('ab', el.aliveB, m.alive(1 - p.team));
    // Uplink
    if (m.phase === 'live' && !m.uplinkOnline) {
      this.set('up', el.uplink, `UPLINK UNLOCKS IN ${Math.max(1, Math.ceil(RULES.uplinkDelay - m.roundClock))}`);
      el.uplink.className = 'uplink-status';
    } else if (m.phase === 'live') {
      const lead = m.capture[0] >= m.capture[1] ? 0 : 1;
      const prog = m.capture[lead];
      if (m.contested) { this.set('up', el.uplink, 'UPLINK CONTESTED'); el.uplink.className = 'uplink-status contested'; }
      else if (prog > 0.01) { this.set('up', el.uplink, `${TEAM_NAMES[lead]} CAPTURING`); el.uplink.className = 'uplink-status ' + (lead === p.team ? 'ally' : 'enemy'); }
      else { this.set('up', el.uplink, 'UPLINK ONLINE'); el.uplink.className = 'uplink-status online'; }
      el.capFill.style.transform = `scaleX(${prog})`;
      el.capFill.className = 'cap-fill ' + (lead === p.team ? 'ally' : 'enemy');
    } else { this.set('up', el.uplink, m.phase === 'prep' ? 'PREPARE' : ''); el.capFill.style.transform = 'scaleX(0)'; }

    // Health
    const hp = Math.max(0, Math.ceil(p.hp));
    this.hpShown += (p.hp - this.hpShown) * Math.min(1, dt * 18);
    if (p.hp < this.ghost) this.ghost = Math.max(p.hp, this.ghost - dt * 40); else this.ghost = p.hp;
    this.set('hp', el.hp, hp);
    el.hpFill.style.transform = `scaleX(${clamp(this.hpShown / 100, 0, 1)})`;
    el.hpGhost.style.transform = `scaleX(${clamp(this.ghost / 100, 0, 1)})`;
    el.hpFill.classList.toggle('low', p.hp < 35);
    // Ammo
    this.set('am', el.ammo, p.ammo);
    this.set('mg', el.mag, '/ ' + p.weapon.mag);
    el.ammo.classList.toggle('low', p.ammo <= Math.ceil(p.weapon.mag * 0.25));
    if (p.reloading) { el.reload.style.transform = `scaleX(${1 - p.reloadT / p.weapon.reload})`; el.reload.parentElement.classList.add('show'); }
    else el.reload.parentElement.classList.remove('show');
    // Ability
    const cd = p.abilityCd, max = p.agent.ability.cooldown;
    el.ability.classList.toggle('ready', cd <= 0);
    el.abilityRing.style.strokeDashoffset = String(176 * (cd / max));
    this.set('cd', el.abilityCd, cd > 0 ? Math.ceil(cd) : '');
    // Crosshair spread
    const sp = p.currentSpread();
    const fovRad = THREE.MathUtils.degToRad(this.app.gfx.camera.fov);
    const px = Math.tan(THREE.MathUtils.degToRad(sp)) / Math.tan(fovRad / 2) * innerHeight / 2;
    const gap = clamp(px, 3, 90);
    el.cross.style.setProperty('--gap', gap.toFixed(1) + 'px');
    el.cross.classList.toggle('hide', p.adsT > 0.6 || p.sprinting || !p.alive || m.viewActor !== p);
    // Hit marker
    this.hitT = Math.max(0, this.hitT - dt);
    el.hit.style.opacity = this.hitT > 0 ? Math.min(1, this.hitT * 6) : 0;
    // Damage indicators
    for (let i = this.indicators.length - 1; i >= 0; i--) {
      const d = this.indicators[i];
      d.t -= dt;
      const ang = Math.atan2(d.dir.x, d.dir.z) - p.yaw;
      d.el.style.transform = `rotate(${(-ang * 180) / Math.PI + 180}deg)`;
      d.el.style.opacity = Math.min(1, d.t);
      if (d.t <= 0) { d.el.remove(); this.indicators.splice(i, 1); }
    }
    // Screen effects
    this.damageFx = Math.max(0, this.damageFx - dt * 1.6);
    const lowHp = p.alive && p.hp < 35 ? 0.25 + Math.sin(performance.now() * 0.006) * 0.08 : 0;
    const gu = this.app.gfx.grade.uniforms;
    gu.damage.value = p.alive ? Math.max(this.damageFx, lowHp) * 0.75 : 0;
    gu.heal.value = p.healGlow > 0 ? 1 : 0;
    gu.speed.value = p.alive ? clamp((p.speedH() - 8) / 5, 0, 1) : 0;
    gu.desat.value = p.alive ? 0 : 0.6;
    const f = gu.flash.value; f.multiplyScalar(Math.exp(-dt * 7));
    el.speed.style.opacity = gu.speed.value * 0.7;
    // Floating damage numbers
    const cam = this.app.gfx.camera;
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const n = this.numbers[i];
      n.t -= dt; n.pos.y += dt * 0.8;
      _v.copy(n.pos).project(cam);
      if (n.t <= 0 || _v.z > 1) { n.el.remove(); this.numbers.splice(i, 1); continue; }
      n.el.style.transform = `translate(${(_v.x * 0.5 + 0.5) * innerWidth}px, ${(-_v.y * 0.5 + 0.5) * innerHeight}px) translate(-50%,-50%)`;
      n.el.style.opacity = Math.min(1, n.t * 2);
    }
    this.updateTags(m, dt);
    this.updateObjective(m);
    this.drawMinimap(m);
    // Scoreboard
    const showSb = this.app.input.down('Tab');
    el.scoreboard.classList.toggle('show', showSb);
    if (showSb) this.renderScoreboard(m);
  }

  drawMinimap(m) {
    if (!this.mini) return;
    const ctx = this.miniCtx, W = this.el.mini.width, H = this.el.mini.height;
    const p = m.viewActor || m.player;
    const { canvas, S, toX, toY } = this.mini;
    const zoom = 1.0;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = 'rgba(8,10,18,0.85)'; ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    ctx.rotate(p.yaw);
    ctx.scale(zoom, zoom);
    ctx.translate(-toX(p.pos.x), -toY(p.pos.z));
    ctx.drawImage(canvas, 0, 0);
    // uplink
    const u = m.map.uplink;
    ctx.beginPath(); ctx.arc(toX(0), toY(0), u.radius * S, 0, Math.PI * 2);
    ctx.fillStyle = m.uplinkOnline ? 'rgba(220,240,255,0.25)' : 'rgba(220,240,255,0.08)'; ctx.fill();
    ctx.strokeStyle = 'rgba(220,240,255,0.8)'; ctx.lineWidth = 1.5; ctx.stroke();
    // shields
    for (const s of m.abilities.shields) {
      ctx.save(); ctx.translate(toX(s.pos.x), toY(s.pos.z)); ctx.rotate(-s.yaw);
      ctx.fillStyle = s.team === p.team ? '#35d6ff' : '#ff3d5a'; ctx.fillRect(-s.W / 2 * S, -1.5, s.W * S, 3); ctx.restore();
    }
    // actors
    for (const a of m.actors) {
      if (!a.alive) continue;
      const ally = a.team === m.player.team;
      const seen = ally || a.revealed > 0 || a.firedRecently > 0.1 || m.actors.some((b) => b.team === m.player.team && b.alive && b.bot && b.bot.target === a && b.bot.targetVisible);
      if (!seen) continue;
      ctx.save();
      ctx.translate(toX(a.pos.x), toY(a.pos.z));
      ctx.rotate(-a.yaw);
      if (a === p) {
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 40, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6); ctx.fill();
        ctx.fillStyle = '#ffffff';
      } else ctx.fillStyle = ally ? '#35d6ff' : '#ff3d5a';
      ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(5, 5); ctx.lineTo(0, 2.5); ctx.lineTo(-5, 5); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); ctx.stroke();
  }

  renderScoreboard(m) {
    const now = performance.now();
    if (this._sbT && now - this._sbT < 250) return;
    this._sbT = now;
    const rows = (team) => m.actors.filter((a) => a.team === team).sort((a, b) => b.stats.score - a.stats.score).map((a) => `
      <tr class="${a.isPlayer ? 'me' : ''} ${a.alive ? '' : 'dead'}"><td><img src="${this.app.portraits[a.agent.id] || ''}"/>${esc(a.name)}</td><td>${a.agent.name}</td>
      <td>${Math.round(a.stats.score)}</td><td>${a.stats.kills}</td><td>${a.stats.deaths}</td><td>${a.stats.assists}</td></tr>`).join('');
    this.el.scoreboard.innerHTML = `
      <div class="sb-head"><span class="ally">${TEAM_NAMES[0]} ${m.scores[0]}</span><span class="sb-mid">FIRST TO ${RULES.winRounds}</span><span class="enemy">${m.scores[1]} ${TEAM_NAMES[1]}</span></div>
      <table><thead><tr><th>PLAYER</th><th>AGENT</th><th>SCORE</th><th>K</th><th>D</th><th>A</th></tr></thead>
      <tbody class="ally">${rows(0)}</tbody><tbody class="spacer"><tr><td colspan="6"></td></tr></tbody><tbody class="enemy">${rows(1)}</tbody></table>`;
  }

  // ---------- world-space markers ----------
  // Name + health tags over every other agent. Allies are always tagged (through walls);
  // enemies only while the camera can actually see them (or they are revealed).
  buildTags(m) {
    const el = this.el.tags;
    el.innerHTML = '';
    for (const a of m.actors) {
      if (a.isPlayer) continue;
      const ally = a.team === m.player.team;
      const t = document.createElement('div');
      t.className = 'tag ' + (ally ? 'ally' : 'enemy');
      t.style.display = 'none';
      t.innerHTML = `<div class="tag-name">${esc(a.name)}</div><div class="tag-hp"><i></i></div>${ally ? '' : '<div class="tag-chev"></div>'}`;
      el.appendChild(t);
      a._tag = { el: t, hp: t.querySelector('.tag-hp i'), los: false, losT: Math.random() * 0.12, on: false, hpW: -1, op: -1 };
    }
  }

  updateTags(m, dt) {
    const cam = this.app.gfx.camera, W = innerWidth, H = innerHeight;
    const live = m.phase !== 'over';
    for (const a of m.actors) {
      const T = a._tag;
      if (!T) continue;
      let show = live && a.alive && a !== m.viewActor;
      let x = 0, y = 0, op = 1, scale = 1;
      if (show) {
        _v.set(a.pos.x, a.pos.y + a.mover.h + 0.32, a.pos.z);
        const dist = cam.position.distanceTo(_v);
        const ally = a.team === m.player.team;
        if (!ally) {
          T.losT -= dt;
          if (T.losT <= 0) {
            T.losT = 0.1;
            _w.set(a.pos.x, a.pos.y + a.mover.h * 0.7, a.pos.z);
            T.los = dist < 90 && m.losClear(cam.position, _w, m.player.team);
          }
          show = T.los || a.revealed > 0;
        } else { op = dist > 60 ? 0.55 : 1; if (dist < 4.5) show = false; }
        _v.project(cam);
        if (_v.z > 1 || Math.abs(_v.x) > 1.1 || Math.abs(_v.y) > 1.1) show = false;
        x = (_v.x * 0.5 + 0.5) * W; y = (-_v.y * 0.5 + 0.5) * H;
        scale = clamp(16 / Math.max(1, dist), 0.62, 1.05);
        T.el.classList.toggle('far', dist > 32);
        const hpW = Math.round(clamp(a.hp, 0, 100));
        if (hpW !== T.hpW) { T.hpW = hpW; T.hp.style.width = hpW + '%'; T.el.classList.toggle('hurt', hpW < 100); }
      }
      if (show !== T.on) { T.on = show; T.el.style.display = show ? '' : 'none'; }
      if (show) {
        T.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${scale.toFixed(3)})`;
        if (op !== T.op) { T.op = op; T.el.style.opacity = op; }
      }
    }
  }

  // Waypoint for the Uplink: always on screen (clamped to the edges) with state and distance.
  updateObjective(m) {
    const el = this.el.obj, p = m.player, u = m.map.uplink, cam = this.app.gfx.camera;
    const view = m.viewActor || p;
    const onIt = Math.hypot(view.pos.x - u.pos.x, view.pos.z - u.pos.z) < u.radius;
    const show = (m.phase === 'live' || m.phase === 'prep') && !onIt;
    el.classList.toggle('show', show);
    if (!show) return;
    let label, kind;
    const lead = m.capture[0] >= m.capture[1] ? 0 : 1;
    if (m.phase === 'prep' || !m.uplinkOnline) {
      label = m.phase === 'prep' ? 'UPLINK · LOCKED' : `UNLOCKS IN ${Math.max(1, Math.ceil(RULES.uplinkDelay - m.roundClock))}`; kind = 'locked';
    } else if (m.contested) { label = 'CONTESTED'; kind = 'contested'; }
    else if (m.capture[lead] > 0.01 && lead !== p.team) { label = `STOP THEM · ${Math.round(m.capture[lead] * 100)}%`; kind = 'enemy'; }
    else if (m.capture[lead] > 0.01) { label = `CAPTURING · ${Math.round(m.capture[lead] * 100)}%`; kind = 'ally'; }
    else { label = 'CAPTURE'; kind = 'open'; }
    this.set('oml', this.objLabel, label);
    if (this.cache.omk !== kind) { this.cache.omk = kind; el.className = 'show ' + kind; }
    _v.set(u.pos.x, 2.8, u.pos.z);
    const dist = Math.round(Math.hypot(view.pos.x - u.pos.x, view.pos.z - u.pos.z));
    this.set('omd', this.objDist, dist + ' m');
    _v.project(cam);
    const W = innerWidth, H = innerHeight;
    let x = _v.x, y = _v.y;
    if (_v.z > 1) { x = -x; y = -y; if (Math.abs(x) < 0.01 && Math.abs(y) < 0.01) y = -1; const k = 1 / Math.max(Math.abs(x), Math.abs(y)); x *= k; y *= k; }
    const mx = 1 - 70 / (W / 2), my = 1 - 90 / (H / 2);
    const k = Math.max(Math.abs(x) / mx, Math.abs(y) / my, 1);
    x /= k; y /= k;
    el.classList.toggle('edge', k > 1.001);
    el.style.transform = `translate(${((x * 0.5 + 0.5) * W).toFixed(1)}px, ${((-y * 0.5 + 0.5) * H).toFixed(1)}px) translate(-50%, -50%)`;
  }

  // Big "how to win" card shown during the countdown before each round.
  objectiveCard(m) {
    const el = this.el.objCard;
    const first = m.round <= 2;
    const mp = Math.max(...m.scores) >= RULES.winRounds - 1;
    el.className = first ? '' : 'compact';
    el.innerHTML = `
      <div class="oc-round">${mp ? 'MATCH POINT · ' : ''}ROUND ${m.round} <span>· FIRST TO ${RULES.winRounds} WINS</span></div>
      <div class="oc-title">WIN THE ROUND</div>
      <div class="oc-ways">
        <div class="oc-way"><div class="oc-ic enemy">✕</div><div><b>ELIMINATE</b><span>Take out all 5 enemies — they glow <em class="enemy">red</em></span></div></div>
        <div class="oc-or">OR</div>
        <div class="oc-way"><div class="oc-ic">◆</div><div><b>CAPTURE THE UPLINK</b><span>Stand on the center pad for ${RULES.captureTime}s once it unlocks</span></div></div>
      </div>
      <div class="oc-tip">${first ? 'Your team glows <em class="ally">blue</em> · Follow the ◆ marker · Slide &amp; wall-run kills give bonus points' : 'Follow the ◆ marker'}</div>
      <div class="oc-count"><span>STARTS IN</span><b></b></div>`;
    this._cardCount = el.querySelector('.oc-count b');
    this.cache.prep = null;
  }

  // Center-screen callout for multi-kills, streaks, clutches.
  callout(title, sub = '', kind = '') {
    const el = this.el.callout;
    el.className = kind;
    el.innerHTML = `<div class="co-title">${title}</div>${sub ? `<div class="co-sub">${sub}</div>` : ''}`;
    void el.offsetWidth; el.classList.add('show');
    clearTimeout(this._coT);
    this._coT = setTimeout(() => el.classList.remove('show'), 1700);
  }

  // Stacked score pop-ups under the crosshair: "+150 ELIMINATION".
  scorePop(points, label, kind = '') {
    const el = document.createElement('div');
    el.className = 'pop ' + kind;
    el.innerHTML = `<b>+${points}</b> ${label}`;
    this.el.pops.prepend(el);
    setTimeout(() => el.classList.add('fade'), 1700);
    setTimeout(() => el.remove(), 2200);
    while (this.el.pops.children.length > 5) this.el.pops.lastChild.remove();
  }

  // ---------- events ----------
  onFire() {}

  hitmarker(head, kill) {
    this.hitT = 0.22;
    this.el.hit.className = (head ? 'head ' : '') + (kill ? 'kill' : '');
  }

  damageNumber(victim, dmg, head) {
    if (!this.app.settings.damageNumbers) return;
    const el = document.createElement('div');
    el.className = 'dmg-num' + (head ? ' head' : '');
    el.textContent = Math.round(dmg);
    this.el.numbers.appendChild(el);
    this.numbers.push({ el, t: 0.7, pos: victim.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, victim.mover.h + 0.2, (Math.random() - 0.5) * 0.6)) });
    if (this.numbers.length > 14) { const n = this.numbers.shift(); n.el.remove(); }
  }

  hurt(dir, p, dmg) {
    this.damageFx = Math.min(1, this.damageFx + dmg / 60);
    if (!dir) return;
    const el = document.createElement('div');
    el.className = 'dmg-arc';
    this.el.dmg.appendChild(el);
    this.indicators.push({ el, t: 1.5, dir: dir.clone().negate() });
  }

  killfeed(killer, victim, headshot, weaponName) {
    const row = document.createElement('div');
    const kTeam = killer ? (killer.team === this.app.match.player.team ? 'ally' : 'enemy') : '';
    const vTeam = victim.team === this.app.match.player.team ? 'ally' : 'enemy';
    const me = (a) => (a && a.isPlayer ? ' me' : '');
    row.className = 'kf' + (killer?.isPlayer || victim.isPlayer ? ' involved' : '');
    row.innerHTML = `${killer && killer !== victim ? `<span class="${kTeam}${me(killer)}">${esc(killer.name)}</span>` : ''}
      <span class="kf-weapon">${weaponName || ''}${headshot ? ' <b>◎</b>' : ''}</span>
      <span class="${vTeam}${me(victim)}">${esc(victim.name)}</span>`;
    this.el.feed.prepend(row);
    setTimeout(() => row.classList.add('fade'), 5000);
    setTimeout(() => row.remove(), 5600);
    while (this.el.feed.children.length > 6) this.el.feed.lastChild.remove();
  }

  killBanner(victim, headshot, count) {
    const el = this.el.killBanner;
    el.innerHTML = `<div class="kb-icons">${'<i></i>'.repeat(Math.min(5, count))}</div><div class="kb-text">${headshot ? 'HEADSHOT' : 'ELIMINATED'} <b>${esc(victim.name)}</b></div>`;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(this._kbT);
    this._kbT = setTimeout(() => el.classList.remove('show'), 1800);
  }

  deathScreen(killer, headshot) {
    const el = this.el.death;
    if (killer && killer !== this.app.match.player) {
      el.innerHTML = `<div class="d-label">ELIMINATED BY</div><div class="d-row"><img src="${this.app.portraits[killer.agent.id] || ''}"/><div><div class="d-name">${esc(killer.name)}</div><div class="d-agent">${killer.agent.name} · ${killer.weapon.name}${headshot ? ' · HEADSHOT' : ''}</div><div class="d-hp">${Math.max(0, Math.ceil(killer.hp))} HP LEFT</div></div></div>`;
    } else el.innerHTML = '<div class="d-label">ELIMINATED</div>';
    el.classList.add('show');
  }

  spectate(target) {
    const el = this.el.spectate;
    if (!target) { el.classList.remove('show'); return; }
    if (this._spec !== target) { el.innerHTML = `SPECTATING <b>${esc(target.name)}</b> · ${target.agent.name}<span>CLICK TO SWITCH</span>`; this._spec = target; }
    el.classList.add('show');
  }

  banner(title, sub, kind = null, dur = 2, matchPoint = false) {
    const el = this.el.banner;
    el.className = 'banner ' + (kind || '');
    el.innerHTML = `<div class="b-title">${title}</div><div class="b-sub">${sub}${matchPoint ? '' : ''}</div>`;
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this._bT);
    this._bT = setTimeout(() => el.classList.remove('show'), dur * 1000);
  }

  notify(title, sub) {
    const el = this.el.notify;
    el.innerHTML = `<b>${title}</b><span>${sub}</span>`;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(this._nT);
    this._nT = setTimeout(() => el.classList.remove('show'), 3200);
  }

  abilityUsed() {
    this.el.ability.classList.remove('used'); void this.el.ability.offsetWidth; this.el.ability.classList.add('used');
  }

  setScope(on) {
    if (this.cache.scope === on) return;
    this.cache.scope = on;
    this.el.scope.classList.toggle('show', on);
  }

  flashScreen(color) {
    this.app.gfx.grade.uniforms.flash.value.set(color).multiplyScalar(0.35);
  }
}
