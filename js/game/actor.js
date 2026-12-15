// An agent in the match (player or bot): movement, weapon, health, hitboxes.
import * as THREE from 'three';
import { Mover } from './physics.js';
import { CharacterModel } from './character.js';
import { WEAPONS, buildGun, DEFAULT_SKIN } from './weapons.js';
import { AGENTS } from './agents.js';
import { clamp, damp, rand } from '../core/util.js';

export const MOVE = {
  gravity: 20, walk: 5.4, sprint: 8.1, crouch: 2.9, ads: 3.6, jump: 6.9,
  friction: 9, accel: 75, airAccel: 16, slideFriction: 1.25, wallrunTime: 1.6,
};

const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _w = new THREE.Vector3(), _t = new THREE.Vector3(), _o = new THREE.Vector3();

export class Actor {
  constructor(game, { name, team, agentId, isPlayer = false, weaponSkin = DEFAULT_SKIN, agentLook = null, bot = null }) {
    this.game = game;
    this.name = name;
    this.team = team;
    this.agent = AGENTS[agentId];
    this.weapon = WEAPONS[this.agent.weapon];
    this.weaponId = this.agent.weapon;
    this.isPlayer = isPlayer;
    this.weaponSkin = weaponSkin;
    this.mover = new Mover(game.world);
    this.yaw = 0; this.pitch = 0;
    this.eye = 1.62;
    this.hp = 100; this.maxHp = 100; this.alive = true;
    this.stats = { kills: 0, deaths: 0, assists: 0, damage: 0, headshots: 0, shots: 0, hits: 0, score: 0, captures: 0, abilityUses: 0, moveKills: 0 };
    this.look = agentLook || this.agent.look;
    this.model = new CharacterModel(this.agent.design, this.look, team);
    this.gun3p = buildGun(this.weaponId, weaponSkin, { shadows: true });
    this.model.attachGun(this.gun3p.group);
    game.gfx.scene.add(this.model.group);
    this.bot = bot;
    this.resetState();
  }

  resetState() {
    const w = this.weapon;
    this.ammo = w.mag; this.reloading = false; this.reloadT = 0; this.fireCd = 0;
    this.burstLeft = 0; this.burstT = 0; this.bloom = 0; this.adsT = 0; this.pumpT = 0;
    this.sprinting = false; this.crouching = false; this.sliding = false; this.slideT = 0; this.slideCd = 0;
    this.wallrun = null; this.wallrunCd = 0; this.lastWallN = null; this.coyote = 0; this.jumpBuf = 0;
    this.mantle = null; this.grapple = null; this.airTime = 0; this.stepDist = 0;
    this.abilityCd = 0; this.invuln = 0; this.revealed = 0; this.healGlow = 0;
    this.damageBy = new Map();
    this.lastHurtDir = null; this.lastHurtT = 0;
    this.recoilPitch = 0; this.recoilYaw = 0;
    this.firedRecently = 0;
  }

  spawn(pos, yaw) {
    this.resetState();
    this.hp = this.maxHp; this.alive = true;
    this.mover.pos.copy(pos); this.mover.vel.set(0, 0, 0); this.mover.h = 1.8;
    this.yaw = yaw; this.pitch = 0; this.eye = 1.62;
    this.model.anim.dead = 0;
    this.model.group.visible = !this.isFirstPerson;
    this.deadT = 0;
  }

  get pos() { return this.mover.pos; }
  get isFirstPerson() { return this.isPlayer && this.game.viewActor === this; }

  forward(out = new THREE.Vector3()) { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  aimDir(out = new THREE.Vector3()) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }
  eyePos(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + this.eye, this.pos.z); }
  speedH() { const v = this.mover.vel; return Math.hypot(v.x, v.z); }

  // ------------------------------------------------------------------
  update(dt, intent) {
    if (!this.alive) {
      this.deadT += dt;
      this.mover.vel.x *= 0.9; this.mover.vel.z *= 0.9;
      this.mover.vel.y -= MOVE.gravity * dt;
      this.mover.move(dt);
      this.updateModel(dt);
      return;
    }
    this.invuln = Math.max(0, this.invuln - dt);
    this.abilityCd = Math.max(0, this.abilityCd - dt);
    this.revealed = Math.max(0, this.revealed - dt);
    this.healGlow = Math.max(0, this.healGlow - dt);
    this.firedRecently = Math.max(0, this.firedRecently - dt);
    this.updateMovement(dt, intent);
    this.updateWeapon(dt, intent);
    if (intent.ability && this.abilityCd <= 0 && !this.mantle) this.game.abilities.use(this);
    if (this.pos.y < -15) this.takeDamage(999, null, 'body', null);
    this.updateModel(dt);
  }

  updateMovement(dt, I) {
    const m = this.mover, v = m.vel;
    const wasGround = m.onGround;
    this.slideCd = Math.max(0, this.slideCd - dt);
    this.wallrunCd = Math.max(0, this.wallrunCd - dt);
    this.jumpBuf = I.jumpPressed ? 0.15 : Math.max(0, this.jumpBuf - dt);
    if (wasGround) { this.coyote = 0.1; this.airTime = 0; this.lastWallN = null; }
    else { this.coyote = Math.max(0, this.coyote - dt); this.airTime += dt; }

    // --- Mantle animation (overrides everything) ---
    if (this.mantle) {
      const mt = this.mantle;
      mt.t += dt / mt.dur;
      const k = Math.min(1, mt.t);
      const up = Math.min(1, k * 1.8);
      m.pos.set(THREE.MathUtils.lerp(mt.from.x, mt.to.x, k * k), THREE.MathUtils.lerp(mt.from.y, mt.to.y, Math.sin(up * Math.PI / 2)), THREE.MathUtils.lerp(mt.from.z, mt.to.z, k * k));
      v.set(0, 0, 0);
      if (k >= 1) { this.mantle = null; this.forward(_f); v.copy(_f).multiplyScalar(3.5); m.onGround = true; }
      return;
    }

    // --- Grapple ---
    if (this.grapple) {
      const g = this.grapple;
      g.t += dt;
      _t.subVectors(g.point, m.pos); _t.y -= 1.0;
      const dist = _t.length();
      _t.normalize();
      const target = _t.multiplyScalar(26);
      v.lerp(target, 1 - Math.exp(-7 * dt));
      if (dist < 1.6 || g.t > 1.8 || I.jumpPressed || (m.blocked && g.t > 0.3 && this.speedH() < 2)) {
        this.grapple = null;
        v.y = Math.max(v.y, 4.5);
        if (I.jumpPressed) v.y = 7;
      }
      m.canStep = true;
      m.move(dt);
      return;
    }

    this.forward(_f); _r.set(-_f.z, 0, _f.x);
    _w.set(0, 0, 0).addScaledVector(_f, I.f).addScaledVector(_r, I.r);
    const wishLen = Math.min(1, _w.length());
    if (wishLen > 0) _w.normalize();

    // Crouch / slide
    const hspeed = this.speedH();
    if (I.crouch) {
      if (!this.sliding && m.onGround && hspeed > 6.2 && this.slideCd <= 0 && !this.crouching) {
        this.sliding = true; this.slideT = 0; this.slideCd = 0.9;
        const boost = clamp(hspeed + 2.6, 10, 12.5) / Math.max(hspeed, 0.01);
        v.x *= boost; v.z *= boost;
        this.game.sound('slide', this);
      } else if (!this.sliding) this.crouching = true;
      if (!m.onGround && this.wallrun) this.endWallrun();
    } else {
      if (this.sliding) this.sliding = false;
      if (this.crouching && m.freeAt(m.pos.x, m.pos.y, m.pos.z, 1.8)) this.crouching = false;
    }
    if (!I.crouch && this.sliding) this.sliding = false;
    const low = this.crouching || this.sliding;
    m.h = low ? 1.15 : 1.8;
    if (!low && !m.freeAt(m.pos.x, m.pos.y, m.pos.z, 1.8)) { m.h = 1.15; this.crouching = true; }

    // Sprint
    this.sprinting = I.sprint && I.f > 0.4 && !low && this.adsT < 0.5 && this.firedRecently <= 0 && !this.reloadingBlocksSprint();
    const ads = this.adsT > 0.5;
    let maxSpeed = (this.sprinting ? MOVE.sprint : this.crouching ? MOVE.crouch : ads ? MOVE.ads : MOVE.walk) * this.agent.speedMul * this.weapon.moveMul;
    if (this.slowT > 0) { this.slowT -= dt; maxSpeed *= 0.55; }

    // Wall-run
    if (this.wallrun) {
      const wr = this.wallrun;
      wr.t += dt;
      const still = m.wall && m.wall.nx === wr.nx && m.wall.nz === wr.nz;
      const lookingAway = _f.x * wr.nx + _f.z * wr.nz > 0.75;
      if (m.onGround || wr.t > MOVE.wallrunTime || !still || I.f <= 0.1 || lookingAway) {
        this.endWallrun();
      } else {
        wr.speed = damp(wr.speed, 8.4, 1.5, dt);
        // steer along the wall toward where we look
        const along = _t.set(-wr.nz, 0, wr.nx);
        if (along.dot(_f) < 0) along.negate();
        v.x = along.x * wr.speed - wr.nx * 0.6;
        v.z = along.z * wr.speed - wr.nz * 0.6;
        v.y = Math.max(v.y - 4.2 * dt, -1.8);
        if (wr.t < 0.25) v.y = Math.max(v.y, 0.6);
        if (I.jumpPressed) {
          v.x = along.x * wr.speed * 0.95 + wr.nx * 6.2;
          v.z = along.z * wr.speed * 0.95 + wr.nz * 6.2;
          v.y = 6.8;
          this.lastWallN = { nx: wr.nx, nz: wr.nz };
          this.wallrun = null; this.wallrunCd = 0.2; this.jumpBuf = 0;
          this.game.sound('jump', this);
        }
        this.stepDist += wr.speed * dt;
        if (this.stepDist > 2.2) { this.stepDist = 0; this.game.sound('step', this, 1.2); }
        m.canStep = false;
        m.move(dt);
        return;
      }
    }

    if (m.onGround) {
      if (this.sliding) {
        this.slideT += dt;
        const sp = this.speedH();
        const drop = sp * MOVE.slideFriction * dt;
        const k = sp > 0 ? Math.max(0, sp - drop) / sp : 0;
        v.x *= k; v.z *= k;
        // a little steering
        v.x += _w.x * 4 * dt; v.z += _w.z * 4 * dt;
        if (sp < 4 || this.slideT > 1.3) { this.sliding = false; this.crouching = true; }
      } else {
        const sp = this.speedH();
        if (sp > 0) {
          const drop = Math.max(sp, 2) * MOVE.friction * dt;
          const k = Math.max(0, sp - drop) / sp;
          v.x *= k; v.z *= k;
        }
        this.accelerate(_w, maxSpeed * wishLen, MOVE.accel, dt);
      }
      v.y = Math.min(v.y, 0) - 2 * dt;
    } else {
      this.accelerate(_w, maxSpeed * wishLen, MOVE.airAccel, dt);
      v.y -= MOVE.gravity * dt;
      // Start wall-run
      if (m.wall && !this.wallrun && this.wallrunCd <= 0 && I.f > 0.3 && this.airTime > 0.08 && this.speedH() > 3.8) {
        const w = m.wall;
        const same = this.lastWallN && this.lastWallN.nx === w.nx && this.lastWallN.nz === w.nz;
        const along = Math.abs(-w.nz * v.x + w.nx * v.z);
        if (!same && along > 2.5) {
          this.wallrun = { nx: w.nx, nz: w.nz, t: 0, speed: Math.max(this.speedH(), 8.2) };
          v.y = Math.max(v.y, 1.6);
          this.sliding = false;
          this.game.sound('wallrun', this);
        }
      }
      // Mantle onto ledges
      if (m.blocked && I.f > 0.4 && (I.jump || v.y > -3)) {
        const ledge = m.findLedge(_f.x, _f.z);
        if (ledge && ledge.y - m.pos.y > 0.5) {
          this.mantle = { from: m.pos.clone(), to: ledge, t: 0, dur: 0.18 + (ledge.y - m.pos.y) * 0.1 };
          this.game.sound('land', this, 0.7);
          return;
        }
      }
    }

    // Jump
    if (this.jumpBuf > 0 && (m.onGround || this.coyote > 0) && !low) {
      v.y = MOVE.jump; this.jumpBuf = 0; this.coyote = 0;
      m.onGround = false;
      this.game.sound('jump', this);
    } else if (this.jumpBuf > 0 && (m.onGround || this.coyote > 0) && this.sliding) {
      // slide jump keeps momentum
      v.y = MOVE.jump * 0.92; this.jumpBuf = 0; this.coyote = 0; this.sliding = false; this.crouching = false; m.h = 1.8;
      this.game.sound('jump', this);
    }

    m.canStep = true;
    const preGround = m.onGround;
    m.move(dt);
    if (m.onGround && !preGround && m.landedSpeed > 6) this.game.sound('land', this, clamp(m.landedSpeed / 12, 0.4, 1));
    if (m.onGround) {
      this.stepDist += this.speedH() * dt;
      const stride = this.sprinting ? 2.5 : 2.0;
      if (this.stepDist > stride && !this.sliding && this.speedH() > 2) { this.stepDist = 0; this.game.sound('step', this, this.sprinting ? 1.2 : 1); }
    }
    // Eye height
    const targetEye = this.sliding ? 0.78 : this.crouching ? 1.0 : 1.62;
    this.eye = damp(this.eye, targetEye, 14, dt);
  }

  reloadingBlocksSprint() { return false; }

  endWallrun() {
    if (!this.wallrun) return;
    this.lastWallN = { nx: this.wallrun.nx, nz: this.wallrun.nz };
    this.wallrun = null; this.wallrunCd = 0.3;
  }

  accelerate(dir, wishSpeed, accel, dt) {
    const v = this.mover.vel;
    const cur = v.x * dir.x + v.z * dir.z;
    const add = wishSpeed - cur;
    if (add <= 0) return;
    const a = Math.min(accel * dt * wishSpeed, add);
    v.x += dir.x * a; v.z += dir.z * a;
  }

  // ------------------------------------------------------------------
  updateWeapon(dt, I) {
    const w = this.weapon;
    this.fireCd -= dt;
    this.burstT -= dt;
    this.pumpT = Math.max(0, this.pumpT - dt);
    this.bloom = Math.max(0, this.bloom - dt * 6);
    const adsWanted = I.ads && !this.sprinting && !this.reloading && !this.mantle;
    this.adsT = clamp(this.adsT + (adsWanted ? dt : -dt) / w.adsTime, 0, 1);
    if (this.reloading) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) { this.reloading = false; this.ammo = w.mag; }
      return;
    }
    if ((I.reload && this.ammo < w.mag) || (this.ammo <= 0 && this.burstLeft <= 0)) { this.startReload(); return; }
    if (this.burstLeft > 0) {
      if (this.burstT <= 0 && this.ammo > 0) { this.shoot(); this.burstLeft--; this.burstT = 60 / w.burstRpm; }
      if (this.ammo <= 0) this.burstLeft = 0;
      return;
    }
    const wants = w.auto ? I.fire : I.firePressed;
    if (wants && this.fireCd <= 0 && this.ammo > 0 && !this.mantle) {
      if (this.sprinting) this.sprinting = false;
      this.fireCd = 60 / w.rpm;
      if (w.burst) { this.burstLeft = w.burst; this.burstT = 0; this.shoot(); this.burstLeft--; this.burstT = 60 / w.burstRpm; }
      else this.shoot();
      if (w.pump) { this.pumpT = 0.5; this.game.sound('pump', this, 1, 0.25); }
    } else if (I.firePressed && this.ammo <= 0) this.game.sound('dry', this);
  }

  startReload() {
    if (this.reloading || this.ammo >= this.weapon.mag) return;
    this.reloading = true; this.reloadT = this.weapon.reload; this.burstLeft = 0;
    this.adsT = 0;
    this.game.sound('reload', this, 1.7 / this.weapon.reload);
  }

  currentSpread() {
    const w = this.weapon, s = w.spread;
    let sp = THREE.MathUtils.lerp(s.hip, s.ads, this.adsT);
    const moving = clamp((this.speedH() - 1) / 5, 0, 1);
    sp += s.move * moving * (1 - this.adsT * 0.5);
    if (!this.mover.onGround && !this.wallrun) sp += s.air;
    if (this.crouching && this.mover.onGround) sp *= 0.8;
    if (this.sprinting) sp += 2;
    sp += this.bloom;
    return sp;
  }

  shoot() {
    const w = this.weapon;
    this.ammo--;
    this.firedRecently = 0.25;
    this.stats.shots++;
    const spread = this.currentSpread();
    const eye = this.eyePos(_o);
    const base = this.aimDir(new THREE.Vector3());
    if (this.bot) this.bot.applyAimError(base);
    const right = new THREE.Vector3(-base.z, 0, base.x).normalize();
    const up = new THREE.Vector3().crossVectors(right, base).normalize();
    const results = [];
    for (let i = 0; i < w.pellets; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * Math.tan(THREE.MathUtils.degToRad(spread));
      const d = base.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      results.push(this.game.fireRay(this, eye, d, w, i === 0));
    }
    this.bloom = Math.min(this.bloom + (w.auto ? 0.35 : 0.9), 4);
    // Recoil
    const rv = w.recoil.v * (1 - this.adsT * 0.35) * (this.crouching ? 0.8 : 1);
    const rh = (Math.random() - 0.5) * 2 * w.recoil.h;
    this.recoilPitch += THREE.MathUtils.degToRad(rv);
    this.recoilYaw += THREE.MathUtils.degToRad(rh);
    this.model.anim.recoil = 1;
    this.game.onShot(this, results);
    return results;
  }

  // ------------------------------------------------------------------
  hitTest(o, d, maxT) {
    if (!this.alive) return null;
    const H = this.mover.h, p = this.pos;
    const spheres = [
      ['head', 0.0, H - 0.17, 0.0, 0.18],
      ['body', 0, H * 0.7, 0, 0.3],
      ['body', 0, H * 0.52, 0, 0.27],
      ['leg', 0, H * 0.3, 0, 0.24],
      ['leg', 0, H * 0.12, 0, 0.2],
    ];
    // head leans forward slightly with pitch
    let best = null;
    for (const [part, ox, oy, oz, r] of spheres) {
      const cx = p.x + ox, cy = p.y + oy, cz = p.z + oz;
      const lx = o.x - cx, ly = o.y - cy, lz = o.z - cz;
      const b = lx * d.x + ly * d.y + lz * d.z;
      const c = lx * lx + ly * ly + lz * lz - r * r;
      const disc = b * b - c;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t < 0 || t > maxT) continue;
      if (!best || t < best.t || (part === 'head' && t - best.t < 0.05)) best = { t, part, actor: this };
    }
    return best;
  }

  takeDamage(amount, attacker, part, dir, weaponName = '') {
    if (!this.alive || this.invuln > 0) return 0;
    if (this.game.phase === 'prep') return 0;
    const dealt = Math.min(this.hp, amount);
    this.hp -= amount;
    if (attacker && attacker !== this) {
      this.damageBy.set(attacker, (this.damageBy.get(attacker) || 0) + dealt);
      attacker.stats.damage += dealt;
    }
    if (dir) { this.lastHurtDir = dir.clone(); this.lastHurtT = 1; }
    this.game.onDamage(this, attacker, dealt, part, dir);
    if (this.bot && attacker) this.bot.onHurt(attacker);
    if (this.hp <= 0) this.die(attacker, part, weaponName);
    return dealt;
  }

  heal(amount) {
    if (!this.alive) return;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    if (this.hp > before) this.healGlow = 0.3;
  }

  die(killer, part, weaponName) {
    this.alive = false;
    this.hp = 0;
    this.deadT = 0;
    this.grapple = null; this.wallrun = null; this.mantle = null;
    this.stats.deaths++;
    this.model.group.visible = !this.isFirstPerson;
    this.game.onKill(killer, this, part === 'head', weaponName);
  }

  updateModel(dt) {
    const m = this.model;
    m.group.position.copy(this.pos);
    m.group.rotation.y = this.yaw;
    m.setRevealed(this.revealed > 0 && this.alive);
    const v = this.mover.vel;
    const fwd = -(Math.sin(this.yaw) * v.x + Math.cos(this.yaw) * v.z);
    const right = Math.cos(this.yaw) * v.x - Math.sin(this.yaw) * v.z;
    m.update(dt, {
      speed: this.speedH(), fwd, right, onGround: this.mover.onGround, crouch: this.crouching, sliding: this.sliding,
      wallSide: this.wallrun ? (Math.cos(this.yaw) * this.wallrun.nx - Math.sin(this.yaw) * this.wallrun.nz > 0 ? -1 : 1) : 0,
      pitch: this.pitch, dead: !this.alive,
    });
  }

  muzzleWorld(out = new THREE.Vector3()) {
    this.model.group.updateMatrixWorld(true);
    return this.gun3p.muzzle.getWorldPosition(out);
  }

  dispose() {
    this.model.dispose();
  }
}
