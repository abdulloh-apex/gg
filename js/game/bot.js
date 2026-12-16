// Bot brain: perception, aiming with human-like error, lane routing, objective play, ability use.
import * as THREE from 'three';
import { clamp, rand, pick, angleDiff } from '../core/util.js';

const _v = new THREE.Vector3(), _e = new THREE.Vector3(), _t = new THREE.Vector3();

const PREF_RANGE = { wasp: 9, breaker: 5, lancer: 26, arbiter: 18, corsair: 15, hammer: 16 };

export class BotBrain {
  constructor(actor, game, skill = 0.55) {
    this.a = actor; this.g = game; this.skill = clamp(skill, 0.1, 0.95);
    this.intent = { f: 0, r: 0, jump: false, jumpPressed: false, crouch: false, sprint: false, fire: false, firePressed: false, ads: false, reload: false, ability: false };
    this.reset();
  }

  reset() {
    this.path = []; this.pi = 0; this.goals = []; this.target = null; this.engageT = 0; this.reactT = 0;
    this.lastKnown = null; this.lastKnownT = -99; this.perceiveT = Math.random() * 0.1; this.strafe = Math.random() < 0.5 ? 1 : -1; this.strafeT = 0;
    this.burstT = 0; this.pauseT = 0; this.crouchT = 0; this.stuckT = 0; this.lastPos = new THREE.Vector3(); this.progressT = 0;
    this.hold = null; this.holdT = 0; this.lookYaw = null; this.abilityT = rand(2, 5); this.semiT = 0;
    this.aimErr = new THREE.Vector3(); this.aimErrT = 0; this.waitT = 0; this.scanT = 0;
    this.time = 0;
  }

  onRoundStart(laneOptions) {
    this.reset();
    const side = this.a.team === 0 ? 'A' : 'B';
    const lanes = laneOptions || ['laneL', 'laneM', 'laneR', 'deck'];
    this.lane = pick(lanes);
    const nav = this.g.nav;
    const laneNodes = nav.byTag(this.lane + side);
    // Approach the uplink from our own side of the pylon.
    const ups = nav.byTag('uplink').sort((i, j) => (nav.nodes[j].p.z - nav.nodes[i].p.z) * (this.a.team === 0 ? 1 : -1));
    this.goals = [laneNodes[0], ups[0]];
    this.waitT = rand(0, 1);
    this.lastPos.copy(this.a.pos);
  }

  onHurt(attacker) {
    if (!attacker || attacker.team === this.a.team) return;
    if (!this.target || !this.targetVisible) {
      this.lastKnown = attacker.pos.clone(); this.lastKnownT = this.time;
      this.lookYaw = Math.atan2(-(attacker.pos.x - this.a.pos.x), -(attacker.pos.z - this.a.pos.z));
      this.reactT = Math.min(this.reactT, 0.25);
    }
  }

  applyAimError(dir) {
    // Small angular error that shrinks as the bot stays on target.
    const t = this.target;
    const dist = t ? t.pos.distanceTo(this.a.pos) : 20;
    const tv = t ? Math.min(1, t.speedH() / 8) : 0;
    const settle = clamp(this.engageT / (1.4 - this.skill * 0.6), 0, 1);
    const base = (0.055 - this.skill * 0.04) * (1 - settle * 0.65) + tv * 0.012 + (this.a.speedH() > 3 ? 0.008 : 0);
    const err = base * (1 + Math.max(0, 12 - dist) * 0.01);
    dir.x += (Math.random() - 0.5) * 2 * err + this.aimErr.x;
    dir.y += (Math.random() - 0.5) * 2 * err * 0.7 + this.aimErr.y;
    dir.z += (Math.random() - 0.5) * 2 * err + this.aimErr.z;
    dir.normalize();
  }

  perceive() {
    const a = this.a, g = this.g;
    const eye = a.eyePos(new THREE.Vector3());
    const fwd = a.aimDir(new THREE.Vector3());
    let best = null, bestScore = Infinity;
    for (const e of g.actors) {
      if (e.team === a.team || !e.alive) continue;
      _v.subVectors(e.pos, a.pos);
      const dist = _v.length();
      if (dist > 75) continue;
      _v.normalize();
      const inFov = fwd.x * _v.x + fwd.z * _v.z > 0.35 || dist < 7 || e.revealed > 0 || e.firedRecently > 0 && dist < 30;
      if (!inFov) continue;
      let visible = false;
      for (const h of [e.mover.h - 0.2, e.mover.h * 0.6]) {
        _t.set(e.pos.x, e.pos.y + h, e.pos.z);
        if (g.losClear(eye, _t, a.team)) { visible = true; break; }
      }
      if (!visible) continue;
      const score = dist * (e === this.target ? 0.6 : 1) + (e.hp / 100) * 4;
      if (score < bestScore) { bestScore = score; best = e; }
    }
    if (best && best !== this.target) {
      this.reactT = (0.6 - this.skill * 0.42) + Math.random() * 0.12;
      if (this.target && this.targetVisible) this.reactT *= 0.5;
      this.engageT = 0;
      this.aimErr.set(rand(-1, 1), rand(-0.5, 0.5), rand(-1, 1)).multiplyScalar(0.05 * (1 - this.skill));
    }
    this.target = best || this.target;
    this.targetVisible = !!best;
    if (best) { this.lastKnown = best.pos.clone(); this.lastKnownT = this.time; }
    if (this.target && !this.target.alive) { this.target = null; this.targetVisible = false; }
  }

  update(dt) {
    const I = this.intent, a = this.a, g = this.g;
    this.time += dt;
    I.jumpPressed = false; I.firePressed = false; I.ability = false; I.reload = false; I.fire = false; I.ads = false; I.crouch = false;
    I.f = 0; I.r = 0; I.sprint = false;
    if (!a.alive) return I;
    this.aimErr.multiplyScalar(Math.exp(-dt * 2.5));
    this.perceiveT -= dt;
    if (this.perceiveT <= 0) { this.perceiveT = 0.1 + (1 - this.skill) * 0.08; this.perceive(); }
    if (g.phase === 'prep') {
      this.lookAlongPath(dt);
      return I;
    }
    this.abilityT -= dt;

    if (this.target && this.targetVisible) this.combat(dt);
    else this.navigate(dt);

    // Reload when safe
    if (!this.targetVisible && a.ammo < a.weapon.mag * 0.5 && !a.reloading && this.time - this.lastKnownT > 1.5) I.reload = true;
    this.unstick(dt);
    return I;
  }

  aimAt(point, dt, rate) {
    const a = this.a;
    const eye = a.eyePos(_e);
    _v.subVectors(point, eye);
    const yaw = Math.atan2(-_v.x, -_v.z);
    const pitch = Math.atan2(_v.y, Math.hypot(_v.x, _v.z));
    const dy = angleDiff(a.yaw, yaw), dp = pitch - a.pitch;
    const max = rate * dt;
    const k = 1 - Math.exp(-dt * (8 + this.skill * 10));
    a.yaw += clamp(dy * k * 1.6, -max, max);
    a.pitch += clamp(dp * k * 1.6, -max, max);
    return Math.hypot(angleDiff(a.yaw, yaw), pitch - a.pitch);
  }

  combat(dt) {
    const I = this.intent, a = this.a, t = this.target, g = this.g;
    this.engageT += dt;
    this.reactT -= dt;
    const dist = t.pos.distanceTo(a.pos);
    // Aim point: chest, sometimes head, with lead
    const headBias = this.skill > 0.6 && dist < 30 ? 0.85 : 0.6;
    const aimH = t.mover.h * (Math.random() < 0.02 ? 0.9 : headBias);
    _t.set(t.pos.x, t.pos.y + aimH, t.pos.z).addScaledVector(t.mover.vel, 0.08 * this.skill);
    const turnRate = THREE.MathUtils.degToRad(260 + this.skill * 520);
    const err = this.aimAt(_t, dt, turnRate);
    const w = a.weapon;
    const inRange = !(a.weaponId === 'breaker' && dist > 20);
    const tol = 0.05 + Math.atan2(0.35, dist);
    const canShoot = this.reactT <= 0 && err < tol && inRange;
    I.ads = (a.weaponId === 'lancer' && dist > 10) || (dist > 18 && this.skill > 0.4 && a.weaponId !== 'breaker');
    if (canShoot) {
      if (w.auto) {
        if (this.pauseT > 0) this.pauseT -= dt;
        else {
          I.fire = true; this.burstT += dt;
          const maxBurst = dist > 25 ? 0.35 : dist > 12 ? 0.7 : 1.6;
          if (this.burstT > maxBurst) { this.burstT = 0; this.pauseT = rand(0.12, 0.3); }
        }
      } else {
        this.semiT -= dt;
        if (this.semiT <= 0 && a.fireCd <= 0) { I.firePressed = true; this.semiT = w.burst ? rand(0.05, 0.15) : rand(0.04, 0.2) + (1 - this.skill) * 0.15; }
      }
    }
    // Movement: keep preferred range, strafe
    const pref = PREF_RANGE[a.weaponId] || 14;
    this.strafeT -= dt;
    if (this.strafeT <= 0) { this.strafe = Math.random() < 0.5 ? -1 : 1; this.strafeT = rand(0.35, 1.1); if (Math.random() < 0.15 * this.skill && a.mover.onGround) I.jumpPressed = true; }
    I.r = this.strafe * (0.6 + this.skill * 0.4);
    I.f = dist > pref + 4 ? 1 : dist < pref - 4 ? -0.7 : 0;
    this.crouchT -= dt;
    if (this.crouchT <= 0) { this.crouching = Math.random() < 0.25 * this.skill && dist > 12; this.crouchT = rand(0.8, 2); }
    if (this.crouching && !I.f) { I.crouch = true; I.r *= 0.5; }
    if (a.weaponId === 'breaker' && dist > 6 && dist < 18) { I.f = 1; I.sprint = dist > 12; }
    // Avoid walking off a ledge or into walls while strafing: handled by unstick
    if (a.ammo === 0 && !a.reloading) I.reload = true;
    this.useCombatAbility(dist, dt);
  }

  useCombatAbility(dist) {
    const a = this.a, I = this.intent;
    if (a.abilityCd > 0 || this.abilityT > 0) return;
    const id = a.agent.ability.id;
    if (id === 'bulwark' && dist > 6 && (a.hp < 85 || this.engageT < 0.6)) { I.ability = true; this.abilityT = 3; }
    else if (id === 'phase' && a.hp < 50 && dist < 25) {
      a.yaw += Math.PI * (Math.random() < 0.5 ? 0.6 : -0.6);
      I.ability = true; this.abilityT = 3;
    } else if (id === 'phase' && dist > 12 && dist < 22 && a.hp > 70 && Math.random() < 0.3) { I.ability = true; this.abilityT = 4; }
    else if (id === 'arc' && dist > 7 && dist < 22) {
      a.pitch += 0.1 + dist * 0.008;
      I.ability = true; this.abilityT = 3;
    } else if (id === 'mend' && a.hp < 65) { a.pitch = -1.2; I.ability = true; this.abilityT = 3; }
    else if (id === 'pulse' && this.engageT > 2) { I.ability = true; this.abilityT = 4; }
    else if (id === 'grapple' && a.hp < 40 && Math.random() < 0.4) { a.pitch = 0.6; a.yaw += Math.PI * 0.7; I.ability = true; this.abilityT = 4; }
    else this.abilityT = 0.5;
  }

  currentGoalNode() {
    const g = this.g;
    // Before the uplink opens, hold at the lane node; after, head to the uplink.
    if (this.lastKnown && this.time - this.lastKnownT < 4) return { point: this.lastKnown };
    if (!g.uplinkOnline && this.goals.length) return { node: this.goals[0] };
    return { node: this.goals[this.goals.length - 1] };
  }

  navigate(dt) {
    const I = this.intent, a = this.a, g = this.g;
    this.engageT = 0;
    if (this.waitT > 0) { this.waitT -= dt; this.lookAlongPath(dt); return; }
    const goal = this.currentGoalNode();
    const nav = g.nav;
    const goalNode = goal.node ?? nav.nearest(goal.point);
    const onUplink = a.pos.distanceTo(g.map.uplink.pos) < g.map.uplink.radius - 0.4;
    // Reached the objective: hold & scan
    if (nav.nodes[goalNode]?.tag === 'uplink' && onUplink && !goal.point) {
      this.holdUplink(dt);
      return;
    }
    if (!this.path.length || this.pathGoal !== goalNode || this.pi >= this.path.length) {
      const start = nav.nearestVisible(a.pos);
      this.path = nav.path(start, goalNode, 0.35);
      this.pi = 0; this.pathGoal = goalNode;
      if (!this.path.length) return;
    }
    let node = nav.nodes[this.path[this.pi]];
    _v.subVectors(node.p, a.pos); _v.y = 0;
    const d = _v.length();
    if (d < 1.1 || (this.pi < this.path.length - 1 && d < 2.2)) {
      this.pi++;
      if (this.pi >= this.path.length) {
        // At goal node. If waiting for uplink, hold an angle.
        if (!g.uplinkOnline) { this.waitT = rand(0.5, 1.5); this.path = []; }
        else if (goal.point) { this.lastKnown = null; this.path = []; }
        return;
      }
      node = nav.nodes[this.path[this.pi]];
      _v.subVectors(node.p, a.pos); _v.y = 0;
    }
    _v.normalize();
    // Look roughly where we're going (or at last known enemy)
    let look = Math.atan2(-_v.x, -_v.z);
    if (this.lastKnown && this.time - this.lastKnownT < 4) {
      _e.subVectors(this.lastKnown, a.pos);
      look = Math.atan2(-_e.x, -_e.z);
    } else if (this.lookYaw !== null) { look = this.lookYaw; this.lookYaw = null; }
    a.yaw += angleDiff(a.yaw, look) * (1 - Math.exp(-dt * 6));
    a.pitch *= 1 - Math.min(1, dt * 4);
    this.moveToward(_v);
    I.sprint = !this.lastKnown || this.time - this.lastKnownT > 4;
    // Kestrel: grapple along long routes
    if (a.agent.ability.id === 'grapple' && a.abilityCd <= 0 && this.abilityT <= 0 && this.pi + 1 < this.path.length) {
      const far = nav.nodes[this.path[Math.min(this.path.length - 1, this.pi + 1)]];
      const dist = far.p.distanceTo(a.pos);
      if (dist > 9 && dist < 30) {
        const eye = a.eyePos(_e);
        _t.copy(far.p); _t.y += 0.3;
        if (g.world.lineClear(eye, _t, 'move') && Math.random() < 0.5) {
          _t.sub(eye);
          a.yaw = Math.atan2(-_t.x, -_t.z);
          a.pitch = Math.atan2(_t.y, Math.hypot(_t.x, _t.z)) - 0.02;
          I.ability = true;
        }
        this.abilityT = rand(3, 6);
      }
    }
    // Recon / support abilities outside combat
    if (this.abilityT <= 0 && a.abilityCd <= 0) {
      const id = a.agent.ability.id;
      if (id === 'pulse' && g.uplinkOnline && Math.abs(a.pos.z) < 26) { I.ability = true; this.abilityT = 6; }
      else if (id === 'mend' && a.hp < 70) { a.pitch = -1.2; I.ability = true; this.abilityT = 4; }
      else this.abilityT = 1;
    }
    // Slide occasionally when sprinting (looks lively)
    if (a.sprinting && Math.random() < dt * 0.25 * this.skill) I.crouch = true;
    if (a.sliding && a.speedH() > 5) I.crouch = true;
  }

  moveToward(dirWorld) {
    const a = this.a, I = this.intent;
    const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw);
    I.f = dirWorld.x * fx + dirWorld.z * fz;
    I.r = dirWorld.x * -fz + dirWorld.z * fx;
  }

  holdUplink(dt) {
    const a = this.a, g = this.g;
    this.holdT -= dt;
    if (!this.hold || this.holdT <= 0) {
      const ang = Math.random() * Math.PI * 2, r = Math.random() * 2.2;
      this.hold = new THREE.Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r);
      this.holdT = rand(1.5, 3.5);
      // look toward the enemy side, scanning
      this.scanYaw = (a.team === 0 ? 0 : Math.PI) + rand(-1.2, 1.2);
    }
    _v.subVectors(this.hold, a.pos); _v.y = 0;
    if (_v.length() > 0.4) { _v.normalize(); this.moveToward(_v); this.intent.f *= 0.5; this.intent.r *= 0.5; }
    a.yaw += angleDiff(a.yaw, this.scanYaw) * (1 - Math.exp(-dt * 3));
    a.pitch *= 0.95;
    if (Math.random() < dt * 0.3) this.intent.crouch = true;
  }

  lookAlongPath(dt) {
    const a = this.a;
    const want = a.team === 0 ? 0 : Math.PI;
    a.yaw += angleDiff(a.yaw, want) * (1 - Math.exp(-dt * 3));
  }

  unstick(dt) {
    const a = this.a, I = this.intent;
    const moving = Math.abs(I.f) + Math.abs(I.r) > 0.3;
    this.progressT += dt;
    if (this.progressT > 0.8) {
      const moved = a.pos.distanceTo(this.lastPos);
      this.lastPos.copy(a.pos);
      this.progressT = 0;
      if (moving && moved < 0.5) {
        this.stuckT += 0.8;
        I.jumpPressed = true;
        this.strafe *= -1;
        if (this.stuckT > 1.6) { this.path = []; this.stuckT = 0; }
      } else this.stuckT = 0;
    }
  }
}
