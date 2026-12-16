// Match rules: 5v5 rounds, first to 7. Win a round by eliminating the enemy team or capturing the Uplink.
import * as THREE from 'three';
import { Actor } from './actor.js';
import { BotBrain } from './bot.js';
import { PlayerController } from './player.js';
import { Abilities } from './abilities.js';
import { AGENTS, BOT_NAMES } from './agents.js';
import { TEAM_COLORS } from '../world/materials.js';
import { shuffle, rand } from '../core/util.js';

export const RULES = { winRounds: 7, prepTime: 4, roundTime: 50, uplinkDelay: 6, captureTime: 6, endTime: 3.4 };
export const TEAM_NAMES = ['AZURE', 'CRIMSON'];

const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _hit = {};

export class Match {
  constructor(app, opts) {
    this.app = app;
    this.gfx = app.gfx; this.world = app.world; this.map = app.map; this.nav = app.nav;
    this.effects = app.effects; this.audio = app.audio; this.hud = app.hud; this.input = app.input;
    this.opts = opts;
    this.actors = [];
    this.abilities = new Abilities(this);
    this.scores = [0, 0];
    this.round = 0;
    this.phase = 'prep';
    this.timer = RULES.prepTime + 1;
    this.capture = [0, 0];
    this.uplinkOnline = false;
    this.inputEnabled = true;
    this.over = false;
    this.events = { kills: [], rounds: [] };
    this.roundStats = [];
    this.createTeams();
    this.startRound();
  }

  createTeams() {
    const o = this.opts;
    const names = shuffle([...BOT_NAMES]);
    const roster = o.roster;
    const skill = { easy: 0.3, normal: 0.55, hard: 0.8 }[o.difficulty] ?? 0.55;
    for (let team = 0; team < 2; team++) {
      const pool = shuffle(roster.filter((id) => !(team === 0 && id === o.playerAgent)));
      for (let i = 0; i < 5; i++) {
        const isPlayer = team === 0 && i === 0;
        const agentId = isPlayer ? o.playerAgent : pool[i % pool.length];
        const actor = new Actor(this, {
          name: isPlayer ? o.playerName : names.pop(), team, agentId, isPlayer,
          weaponSkin: isPlayer ? o.weaponSkin : undefined, agentLook: isPlayer ? o.agentLook : null,
        });
        if (!isPlayer) actor.bot = new BotBrain(actor, this, skill + rand(-0.1, 0.1) - (team === 0 ? 0.05 : 0));
        this.actors.push(actor);
        if (isPlayer) this.player = actor;
      }
    }
    this.viewActor = this.player;
    this.pc = new PlayerController(this, this.player, this.input, this.app.settings);
  }

  startRound() {
    this.round++;
    this.phase = 'prep';
    this.timer = this.round === 1 ? RULES.prepTime + 1 : RULES.prepTime;
    this.roundClock = 0;
    this.capture = [0, 0];
    this.uplinkOnline = false;
    this.roundWinner = -1;
    this.abilities.clear();
    this.effects.clearDecals();
    this.map.setBarriers(true);
    const spawns = this.map.spawns;
    for (const team of [0, 1]) {
      const list = this.actors.filter((a) => a.team === team);
      const pts = shuffle([...spawns[team]]);
      list.forEach((a, i) => {
        const p = pts[i % pts.length].clone();
        if (a.isPlayer) p.copy(spawns[team][2]);
        a.spawn(p, this.map.spawnYaw[team]);
        a.bot && a.bot.onRoundStart();
      });
    }
    this.viewActor = this.player;
    this.player.model.group.visible = false;
    this.pc.equipT = 0;
    this.spectateIdx = 0;
    this.roundKills = { player: 0, any: 0 };
    this.clutch = 0;
    this.hud.roundStart(this);
  }

  // ------------------------------------------------------------------
  update(dt) {
    if (this.over) return;
    this.timer -= dt;
    if (this.phase === 'prep') {
      if (this.timer <= 0) {
        this.phase = 'live';
        this.timer = RULES.roundTime;
        this.map.setBarriers(false);
        this.sound('roundStart');
        this.hud.banner('ROUND ' + this.round, 'FIGHT', null, 1.2);
      }
    } else if (this.phase === 'live') {
      this.roundClock += dt;
      if (!this.uplinkOnline && this.roundClock >= RULES.uplinkDelay) {
        this.uplinkOnline = true;
        this.sound('alert');
        this.hud.notify('UPLINK UNLOCKED', 'Follow the ◆ marker — hold the center pad to win');
      }
      if (this.uplinkOnline) this.updateCapture(dt);
      this.checkRoundEnd();
    } else if (this.phase === 'end') {
      if (this.timer <= 0) {
        if (this.scores[0] >= RULES.winRounds || this.scores[1] >= RULES.winRounds) this.finish();
        else this.startRound();
        return;
      }
    }
    // Player input + actors
    const pIntent = this.pc.readInput(dt);
    for (const a of this.actors) {
      const intent = a.bot ? a.bot.update(dt) : pIntent;
      if (this.phase === 'end' && !a.isPlayer) { intent.fire = intent.firePressed = intent.ability = false; }
      a.update(dt, intent);
    }
    this.abilities.update(dt);
    if (this.phase === 'live' && this.player.alive && !this.clutch && this.alive(this.player.team) === 1) {
      const n = this.alive(1 - this.player.team);
      if (n >= 2) { this.clutch = n; this.hud.notify('LAST ONE STANDING', `1 vs ${n} — win it for your team`); }
    }
    // camera
    if (this.player.alive) {
      this.viewActor = this.player;
      this.pc.update(dt);
    } else this.updateSpectate(dt);
    const u = this.map.uplink;
    const leading = this.capture[0] > this.capture[1] ? 0 : this.capture[1] > this.capture[0] ? 1 : -1;
    u.set(leading, leading >= 0 ? this.capture[leading] : 0, this.contested, this.uplinkOnline, TEAM_COLORS);
  }

  updateCapture(dt) {
    const u = this.map.uplink;
    const on = [0, 0];
    for (const a of this.actors) {
      if (!a.alive) continue;
      if (Math.hypot(a.pos.x - u.pos.x, a.pos.z - u.pos.z) < u.radius && a.pos.y < 1.5) { on[a.team]++; a._onUplink = true; } else a._onUplink = false;
    }
    this.contested = on[0] > 0 && on[1] > 0;
    for (const t of [0, 1]) {
      const o = 1 - t;
      if (on[t] > 0 && on[o] === 0) {
        const before = this.capture[t];
        this.capture[t] = Math.min(1, this.capture[t] + dt / RULES.captureTime * (1 + 0.15 * (on[t] - 1)));
        this.capture[o] = Math.max(0, this.capture[o] - dt * 0.2);
        for (const a of this.actors) if (a._onUplink && a.team === t) a.stats.score += dt * 12;
        if (Math.floor(before * 10) !== Math.floor(this.capture[t] * 10)) this.sound('beep', null, t === 0 ? 1 : 0.8, 0.5);
      } else if (on[t] === 0 && on[o] === 0) {
        this.capture[t] = Math.max(0, this.capture[t] - dt * 0.06);
      }
    }
  }

  checkRoundEnd() {
    const alive = [0, 0];
    for (const a of this.actors) if (a.alive) alive[a.team]++;
    let winner = -1, reason = '';
    if (alive[1] === 0) { winner = 0; reason = 'ELIMINATION'; }
    else if (alive[0] === 0) { winner = 1; reason = 'ELIMINATION'; }
    else if (this.capture[0] >= 1) { winner = 0; reason = 'UPLINK CAPTURED'; }
    else if (this.capture[1] >= 1) { winner = 1; reason = 'UPLINK CAPTURED'; }
    else if (this.timer <= 0) {
      reason = 'TIME';
      if (alive[0] !== alive[1]) winner = alive[0] > alive[1] ? 0 : 1;
      else {
        const hp = [0, 0];
        for (const a of this.actors) if (a.alive) hp[a.team] += a.hp;
        winner = this.capture[0] !== this.capture[1] ? (this.capture[0] > this.capture[1] ? 0 : 1) : hp[0] >= hp[1] ? 0 : 1;
      }
    }
    if (winner < 0) return;
    if (reason === 'UPLINK CAPTURED') for (const a of this.actors) if (a.alive && a.team === winner && a._onUplink) a.stats.captures++;
    const P = this.player;
    if (winner === P.team) {
      this.hud.scorePop(30, 'ROUND WON', 'gold');
      if (reason === 'UPLINK CAPTURED' && P.alive && P._onUplink) { P.stats.score += 100; this.hud.scorePop(100, 'UPLINK CAPTURED', 'gold'); }
      if (this.clutch >= 2 && P.alive) {
        P.stats.score += 100;
        setTimeout(() => { if (!this.over) { this.hud.callout('CLUTCH', `1 vs ${this.clutch}`, 'gold'); this.sound('streak', null, 1.2, 0); } }, 400);
      }
    }
    this.scores[winner]++;
    this.roundWinner = winner;
    this.phase = 'end';
    this.timer = RULES.endTime;
    this.events.rounds.push({ winner, reason, playerAlive: this.player.alive });
    const won = winner === this.player.team;
    this.sound(won ? 'win' : 'lose');
    const matchPoint = this.scores[winner] >= RULES.winRounds;
    this.hud.banner(won ? 'ROUND WON' : 'ROUND LOST', reason, won ? 'win' : 'lose', RULES.endTime - 0.4, matchPoint);
    for (const a of this.actors) if (a.team === winner) a.stats.score += 30;
  }

  finish() {
    this.over = true;
    this.phase = 'over';
    this.app.onMatchOver(this);
  }

  // ------------------------------------------------------------------
  updateSpectate(dt) {
    const allies = this.actors.filter((a) => a.team === this.player.team && a.alive && a !== this.player);
    let target = allies.length ? allies[this.spectateIdx % allies.length] : null;
    if (this.input.mouse.leftPressed && allies.length) { this.spectateIdx++; target = allies[this.spectateIdx % allies.length]; }
    const cam = this.gfx.camera;
    this.pc.vm.visible = false;
    if (this.player.deadT < 2.2 || !target) {
      // Death cam: drift up and look at the body
      const p = this.player.pos;
      _p.set(p.x, p.y + 1.2 + Math.min(this.player.deadT, 2) * 1.2, p.z);
      cam.position.lerp(_p, 1 - Math.exp(-dt * 3));
      const killer = this.lastKiller && this.lastKiller.alive ? this.lastKiller.pos : p;
      _d.set(killer.x, killer.y + 1.2, killer.z);
      const m = new THREE.Matrix4().lookAt(cam.position, _d, new THREE.Vector3(0, 1, 0));
      const q = new THREE.Quaternion().setFromRotationMatrix(m);
      cam.quaternion.slerp(q, 1 - Math.exp(-dt * 4));
      this.hud.spectate(null);
      this.player.model.group.visible = true;
    } else {
      this.viewActor = target;
      const back = target.forward(new THREE.Vector3()).multiplyScalar(-2.8);
      _p.copy(target.pos).add(back); _p.y += 2.1;
      const right = new THREE.Vector3(-back.z, 0, back.x).normalize().multiplyScalar(-0.7);
      _p.add(right);
      // keep camera out of walls
      const head = target.eyePos(new THREE.Vector3());
      _d.subVectors(_p, head); const L = _d.length(); _d.normalize();
      const hit = this.world.raycast(head, _d, L, 'move', _hit);
      if (hit) _p.copy(head).addScaledVector(_d, Math.max(0.3, hit.t - 0.3));
      cam.position.lerp(_p, 1 - Math.exp(-dt * 10));
      const look = head.clone().addScaledVector(target.aimDir(new THREE.Vector3()), 6);
      cam.lookAt(look);
      this.hud.spectate(target);
    }
    this.audio.setListener(cam.position, Math.atan2(-(_d.x), -(_d.z)) || 0);
  }

  // ------------------------------------------------------------------
  losClear(a, b, team) {
    _d.subVectors(b, a);
    const L = _d.length(); _d.normalize();
    if (this.world.raycast(a, _d, L, 'bullet', _hit)) return false;
    if (this.abilities.rayShields(a, _d, L, team)) return false;
    return true;
  }

  fireRay(shooter, origin, dir, w, primary) {
    const maxD = 150;
    const wh = this.world.raycast(origin, dir, maxD, 'bullet', {});
    let best = wh ? wh.t : maxD;
    const sh = this.abilities.rayShields(origin, dir, best, shooter.team);
    if (sh) best = sh.t;
    let ah = null;
    for (const a of this.actors) {
      if (a === shooter || a.team === shooter.team || !a.alive) continue;
      const h = a.hitTest(origin, dir, best);
      if (h && (!ah || h.t < ah.t)) ah = h;
    }
    const res = { point: new THREE.Vector3(), actor: null, part: null, dmg: 0 };
    if (ah) {
      res.point.copy(origin).addScaledVector(dir, ah.t);
      const falloff = ah.t <= w.range[0] ? 1 : ah.t >= w.range[1] ? w.minDmg : 1 - (1 - w.minDmg) * (ah.t - w.range[0]) / (w.range[1] - w.range[0]);
      const mult = ah.part === 'head' ? w.head : ah.part === 'leg' ? w.leg : 1;
      const dmg = w.dmg * mult * falloff;
      res.actor = ah.actor; res.part = ah.part;
      res.dmg = ah.actor.takeDamage(dmg, shooter, ah.part, dir, w.name);
      shooter.stats.hits++;
      if (ah.part === 'head') shooter.stats.headshots++;
      this.effects.hitSpark(res.point, ah.part === 'head' ? 0xffffff : TEAM_COLORS[ah.actor.team]);
    } else if (sh) {
      res.point.copy(sh.point);
      this.abilities.damageShield(sh.shield, w.dmg);
      this.effects.hitSpark(res.point, TEAM_COLORS[sh.shield.team]);
    } else if (wh) {
      res.point.copy(wh.point);
      this.effects.impact(wh.point, wh.normal, w.tracer, primary || Math.random() < 0.4);
      if (primary && Math.random() < 0.5) this.sound('impact', null, 0.8 + Math.random() * 0.4, 0.04, wh.point);
    } else res.point.copy(origin).addScaledVector(dir, maxD);
    // tracer
    const from = shooter.isFirstPerson ? this.fpMuzzle() : shooter.muzzleWorld(_p);
    if (primary || Math.random() < 0.5) this.effects.tracer(from, res.point, w.tracer, shooter.isFirstPerson ? 0.018 : 0.025);
    return res;
  }

  fpMuzzle() {
    const cam = this.gfx.camera;
    const p = new THREE.Vector3(0.16, -0.12, -0.7).applyQuaternion(cam.quaternion).add(cam.position);
    return p;
  }

  onShot(actor, results) {
    const w = actor.weapon;
    this.sound(w.sound, actor, 0.95 + Math.random() * 0.1, 0.02);
    const mp = actor.isFirstPerson ? this.fpMuzzle() : actor.muzzleWorld(_p);
    this.gfx.flash(mp, 0xffb070, actor.isFirstPerson ? 6 : 12, 0.05, 6);
    if (!actor.isFirstPerson && actor.model.group.visible) this.effects.spawn(mp.x, mp.y, mp.z, 0, 0, 0, 3, 2.2, 1.2, 0.35, 0.05);
    if (actor === this.player) this.hud.onFire(actor);
  }

  onDamage(victim, attacker, dmg, part, dir) {
    if (attacker === this.player && victim !== this.player) {
      this.hud.hitmarker(part === 'head', victim.hp <= 0);
      this.sound(part === 'head' ? 'headshot' : 'hit', null, 1, 0.03);
      this.hud.damageNumber(victim, dmg, part === 'head');
    }
    if (victim === this.player) {
      this.hud.hurt(dir, this.player, dmg);
      this.sound('hurt', null, 1, 0.08);
      this.pc.shake(Math.min(0.35, dmg / 100));
    } else if (victim.bot && attacker && victim.team !== attacker.team) {
      this.sound('armor', victim, 1, 0.05);
    }
  }

  onKill(killer, victim, headshot, weaponName) {
    if (killer && killer !== victim && killer.team !== victim.team) {
      killer.stats.kills++;
      killer.stats.score += 150 + (headshot ? 30 : 0);
      if (killer.sliding || killer.wallrun || killer.grapple || !killer.mover.onGround) killer.stats.moveKills++;
      for (const [a, d] of victim.damageBy) if (a !== killer && a.team !== victim.team && d >= 30) { a.stats.assists++; a.stats.score += 50; }
    }
    this.events.kills.push({ killer: killer?.name, victim: victim.name, headshot });
    this.hud.killfeed(killer, victim, headshot, weaponName);
    const firstBlood = this.roundKills.any === 0 && killer && killer.team !== victim.team;
    if (killer && killer.team !== victim.team) this.roundKills.any++;
    if (killer && killer !== victim) killer.streak = (killer.streak || 0) + 1;
    victim.streak = 0;
    if (killer === this.player && victim !== this.player) this.rewardPlayerKill(victim, headshot, firstBlood);
    else if (victim !== this.player) {
      for (const [a, d] of victim.damageBy) if (a === this.player && killer !== this.player && d >= 30) this.hud.scorePop(50, 'ASSIST');
    }
    if (victim === this.player) {
      this.lastKiller = killer;
      this.hud.deathScreen(killer, headshot);
      this.pc.vm.visible = false;
    }
    this.sound('land', victim, 0.8);
  }

  rewardPlayerKill(victim, headshot, firstBlood) {
    const P = this.player, H = this.hud;
    const n = ++this.roundKills.player;
    this.sound('kill', null, 1 + Math.min(4, n - 1) * 0.08, 0);
    H.killBanner(victim, headshot, n);
    H.scorePop(150, 'ELIMINATION');
    if (headshot) H.scorePop(30, 'HEADSHOT', 'gold');
    const moving = P.sliding || P.wallrun || P.grapple || !P.mover.onGround;
    if (moving) { P.stats.score += 25; H.scorePop(25, P.wallrun ? 'WALL-RUN KILL' : P.sliding ? 'SLIDE KILL' : 'AIRBORNE KILL', 'move'); }
    const dist = P.pos.distanceTo(victim.pos);
    if (dist > 35) { P.stats.score += 20; H.scorePop(20, `LONG SHOT · ${Math.round(dist)}m`); }
    if (firstBlood) { P.stats.score += 50; H.scorePop(50, 'FIRST BLOOD', 'gold'); }
    if (P.hp < 25) { P.stats.score += 25; H.scorePop(25, 'CLOSE CALL'); }
    // Callouts: multi-kill this round beats streak beats first blood.
    const enemiesLeft = this.alive(1 - P.team);
    const MULTI = [null, null, 'DOUBLE KILL', 'TRIPLE KILL', 'QUAD KILL', 'ACE'];
    const STREAK = { 3: 'ON FIRE', 5: 'UNSTOPPABLE', 8: 'GODLIKE', 12: 'LEGENDARY' };
    if (n >= 2) {
      const ace = n >= 5;
      H.callout(MULTI[Math.min(5, n)], ace ? 'You wiped the whole team' : `${enemiesLeft} enemies left`, ace ? 'gold' : 'hot');
      this.sound('streak', null, 0.9 + n * 0.08, 0);
      if (ace) { P.stats.score += 200; H.scorePop(200, 'ACE', 'gold'); }
    } else if (STREAK[P.streak]) {
      H.callout(STREAK[P.streak], `${P.streak} kills without dying`, 'hot');
      this.sound('streak', null, 1, 0);
    } else if (firstBlood) H.callout('FIRST BLOOD', '', 'red');
  }

  onAbility(actor, id) {
    if (actor === this.player) { this.pc.onAbilityCast(); this.hud.abilityUsed(); }
  }

  onPhase() { this.hud.flashScreen(0xc48bff); }

  sound(name, actor = null, pitch = 1, gap = 0.02, pos = null) {
    const isMe = actor && actor === this.viewActor && actor.isPlayer;
    const p = pos || (actor && !isMe ? actor.pos : null);
    this.audio.play(name, { pos: p, pitch, gap, id: actor ? actor.name : '', vol: isMe ? 0.75 : 1 });
  }

  shake(pos, amount) {
    const d = this.gfx.camera.position.distanceTo(pos);
    if (d < 25) this.pc.shake(amount * (1 - d / 25));
  }

  alive(team) { return this.actors.filter((a) => a.team === team && a.alive).length; }

  dispose() {
    this.abilities.clear();
    for (const a of this.actors) { a.dispose(); if (a.cable) { a.cable.removeFromParent(); a.hook.removeFromParent(); } }
    this.pc.dispose();
    this.map.setBarriers(true);
    this.effects.clearDecals();
  }
}
