// Agent abilities: Grapple Line, Bulwark, Phase Step, Echo Pulse, Mend Field, Arc Charge.
import * as THREE from 'three';
import { TEAM_COLORS } from '../world/materials.js';
import { hexGrid } from '../world/textures.js';

const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _o = new THREE.Vector3();

function shieldMaterial(team) {
  return new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, color: { value: TEAM_COLORS[team].clone().multiplyScalar(1.4) }, hit: { value: 0 }, grow: { value: 0 }, hp: { value: 1 }, hex: { value: hexGrid('#ffffff') } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float time; uniform vec3 color; uniform float hit; uniform float grow; uniform float hp; uniform sampler2D hex; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){
        if (vUv.y > grow) discard;
        float h = texture2D(hex, vUv * vec2(3.0, 2.0) + vec2(0.0, time*0.04)).r;
        float fres = pow(1.0 - abs(dot(vN, vV)), 2.0);
        float edge = smoothstep(0.04, 0.0, min(min(vUv.x, 1.0-vUv.x), min(vUv.y, 1.0-vUv.y)));
        float top = smoothstep(0.03, 0.0, abs(vUv.y - grow)) * step(grow, 0.999);
        float scan = 0.5 + 0.5*sin(vUv.y*40.0 - time*6.0);
        float flick = hp < 0.3 ? 0.6 + 0.4*step(0.5, fract(time*9.0)) : 1.0;
        float a = (0.12 + h*0.28 + fres*0.35 + edge*0.9 + top + scan*0.05 + hit*0.5) * flick;
        gl_FragColor = vec4(color * (1.0 + hit*2.0 + edge), clamp(a, 0.0, 1.0));
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
}

export class Abilities {
  constructor(game) {
    this.game = game;
    this.scene = game.gfx.scene;
    this.shields = [];
    this.fields = [];
    this.grenades = [];
    this.pulses = [];
    // Grapple cables (one per actor, reused)
    this.cableGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 6, 1, true);
    this.cableGeo.translate(0, 0.5, 0);
    this.cableGeo.rotateX(Math.PI / 2);
    this.cableMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3ee0ff).multiplyScalar(3) });
  }

  use(actor) {
    const id = actor.agent.ability.id;
    const ok = this[id] ? this[id](actor) : false;
    if (ok) {
      actor.abilityCd = actor.agent.ability.cooldown;
      actor.stats.abilityUses++;
      actor.model.anim.cast = 1;
      this.game.onAbility(actor, id);
    }
    return ok;
  }

  // ---------- Kestrel ----------
  grapple(a) {
    const eye = a.eyePos(_o), dir = a.aimDir(_d);
    const hit = this.game.world.raycast(eye, dir, 34, 'move');
    if (!hit || hit.t < 2.5) { this.game.sound('dry', a); return false; }
    a.grapple = { point: hit.point.clone().addScaledVector(hit.normal, 0.4), t: 0, normal: hit.normal.clone() };
    a.wallrun = null; a.sliding = false; a.crouching = false;
    a.mover.vel.y = Math.max(a.mover.vel.y, 3);
    if (!a.cable) {
      a.cable = new THREE.Mesh(this.cableGeo, this.cableMat);
      a.cable.layers.set(1);
      a.cable.frustumCulled = false;
      this.scene.add(a.cable);
      a.hook = new THREE.Mesh(new THREE.OctahedronGeometry(0.08), this.cableMat);
      a.hook.layers.set(1);
      this.scene.add(a.hook);
    }
    a.cable.visible = a.hook.visible = true;
    a.hook.position.copy(hit.point);
    this.game.effects.impact(hit.point, hit.normal, 0x3ee0ff, false);
    this.game.sound('grapple', a);
    this.game.sound('zip', a, 1, 0.4);
    return true;
  }

  // ---------- Halden ----------
  bulwark(a) {
    const f = a.forward(_d);
    const pos = a.pos.clone().addScaledVector(f, 2.4);
    // Don't place inside walls: pull back if blocked
    const eye = a.eyePos(_o);
    const hit = this.game.world.raycast(eye, f, 2.4, 'move');
    if (hit) pos.copy(a.pos).addScaledVector(f, Math.max(0.6, hit.t - 0.4));
    const ground = this.game.world.groundBelow(pos.x, pos.z, a.pos.y + 1.0, 0.1);
    pos.y = ground > -Infinity ? ground : a.pos.y;
    const W = 4.4, H = 2.7;
    const mat = shieldMaterial(a.team);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
    mesh.position.set(pos.x, pos.y + H / 2, pos.z);
    mesh.rotation.y = a.yaw;
    mesh.layers.set(1);
    this.scene.add(mesh);
    // emitter base
    const base = new THREE.Mesh(new THREE.BoxGeometry(W, 0.12, 0.25), new THREE.MeshStandardMaterial({ color: 0x22252c, metalness: 0.8, roughness: 0.3 }));
    base.position.set(0, -H / 2 + 0.06, 0); mesh.add(base);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.96, 0.03, 0.26), new THREE.MeshBasicMaterial({ color: TEAM_COLORS[a.team].clone().multiplyScalar(4) }));
    strip.position.set(0, -H / 2 + 0.12, 0); mesh.add(strip);
    const s = { team: a.team, owner: a, hp: 380, maxHp: 380, life: 9, pos, yaw: a.yaw, W, H, mesh, mat, hit: 0, grow: 0 };
    this.shields.push(s);
    this.game.sound('shield', a);
    this.game.gfx.flash(mesh.position, TEAM_COLORS[a.team], 30, 0.4, 8);
    return true;
  }

  // ---------- Vesna ----------
  phase(a) {
    const m = a.mover;
    const dir = a.aimDir(_d);
    dir.y = Math.max(-0.2, Math.min(0.35, dir.y));
    dir.normalize();
    const start = m.pos.clone();
    let last = start.clone();
    for (let s = 0.25; s <= 9; s += 0.25) {
      const p = start.clone().addScaledVector(dir, s);
      if (!m.freeAt(p.x, p.y, p.z, m.h)) {
        // try a little higher (step over low cover)
        if (m.freeAt(p.x, p.y + 0.6, p.z, m.h)) p.y += 0.6; else break;
      }
      last = p;
    }
    if (last.distanceTo(start) < 1.2) { this.game.sound('dry', a); return false; }
    const col = 0xc48bff;
    this.game.effects.burst(start.clone().setY(start.y + 1), col, 40, 3, 0.09, 0.6);
    m.pos.copy(last);
    m.vel.multiplyScalar(0.6).addScaledVector(dir, 3);
    a.invuln = 0.2;
    a.wallrun = null;
    this.game.effects.burst(last.clone().setY(last.y + 1), col, 40, 5, 0.09, 0.5);
    this.game.gfx.flash(last.clone().setY(last.y + 1), col, 25, 0.25, 8);
    this.game.sound('phase', a);
    if (a.isPlayer) this.game.onPhase?.();
    return true;
  }

  // ---------- Orrin ----------
  pulse(a) {
    const center = a.pos.clone().setY(a.pos.y + 1.2);
    let n = 0;
    for (const e of this.game.actors) {
      if (e.team === a.team || !e.alive) continue;
      if (e.pos.distanceTo(a.pos) <= 36) { e.revealed = 4; n++; }
    }
    const mat = new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(0x5dff9e).multiplyScalar(1.6) }, a: { value: 1 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform vec3 color; uniform float a; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0-abs(dot(vN,vV)), 3.0); gl_FragColor = vec4(color, f*a); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat);
    mesh.position.copy(center); mesh.layers.set(1);
    this.scene.add(mesh);
    this.pulses.push({ mesh, mat, t: 0 });
    this.game.sound('pulse', a);
    this.game.onReveal?.(a, n);
    return true;
  }

  // ---------- Wren ----------
  mend(a) {
    const eye = a.eyePos(_o), dir = a.aimDir(_d);
    const hit = this.game.world.raycast(eye, dir, 11, 'move');
    let p;
    if (hit && hit.normal.y > 0.6) p = hit.point.clone();
    else {
      p = a.pos.clone().addScaledVector(a.forward(_v), hit ? Math.min(hit.t - 0.5, 4) : 4);
      p.y = this.game.world.groundBelow(p.x, p.z, a.pos.y + 1, 0.1);
      if (!isFinite(p.y)) p.y = a.pos.y;
    }
    const mat = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, color: { value: new THREE.Color(0x5dffb8).multiplyScalar(1.8) }, life: { value: 1 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform float time; uniform vec3 color; uniform float life; varying vec2 vUv;
        void main(){ vec2 p = vUv*2.0-1.0; float r = length(p); if (r > 1.0) discard;
          float ring = smoothstep(0.9,0.97,r)*smoothstep(1.0,0.97,r);
          float waves = 0.5+0.5*sin(r*18.0 - time*5.0);
          float cross = (step(abs(p.x),0.05)*step(abs(p.y),0.22) + step(abs(p.y),0.05)*step(abs(p.x),0.22));
          float a = (ring*1.2 + waves*0.12*(1.0-r) + cross*0.6) * min(1.0, life*3.0);
          gl_FragColor = vec4(color, a); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const R = 4.2;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, R * 2), mat);
    mesh.rotation.x = -Math.PI / 2; mesh.position.copy(p).setY(p.y + 0.04); mesh.layers.set(1);
    this.scene.add(mesh);
    this.fields.push({ team: a.team, owner: a, pos: p, R, life: 5, mesh, mat, t: 0 });
    this.game.sound('heal', a);
    this.game.gfx.flash(p.clone().setY(p.y + 1), 0x5dffb8, 25, 0.5, 9);
    return true;
  }

  // ---------- Torq ----------
  arc(a) {
    const eye = a.eyePos(_o), dir = a.aimDir(_d);
    const pos = eye.clone().addScaledVector(dir, 0.6);
    const vel = dir.clone().multiplyScalar(17).add(new THREE.Vector3(0, 3.5, 0)).add(a.mover.vel.clone().multiplyScalar(0.5));
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff6a3d).multiplyScalar(4) }));
    mesh.position.copy(pos); mesh.layers.set(1);
    this.scene.add(mesh);
    this.grenades.push({ owner: a, team: a.team, pos, vel, t: 0, fuse: 1.2, mesh });
    this.game.sound('throw', a);
    return true;
  }

  // Ray test against hard-light walls (enemy bullets stop, ally bullets pass).
  rayShields(o, d, maxT, team) {
    let best = null;
    for (const s of this.shields) {
      if (s.team === team || s.hp <= 0) continue;
      const nx = -Math.sin(s.yaw), nz = -Math.cos(s.yaw);
      const denom = d.x * nx + d.z * nz;
      if (Math.abs(denom) < 1e-4) continue;
      const t = ((s.pos.x - o.x) * nx + (s.pos.z - o.z) * nz) / denom;
      if (t < 0 || t > maxT || (best && t > best.t)) continue;
      const px = o.x + d.x * t, py = o.y + d.y * t, pz = o.z + d.z * t;
      const ax = Math.cos(s.yaw), az = -Math.sin(s.yaw);
      const u = (px - s.pos.x) * ax + (pz - s.pos.z) * az;
      if (Math.abs(u) > s.W / 2 || py < s.pos.y || py > s.pos.y + s.H * s.grow) continue;
      best = { t, shield: s, point: new THREE.Vector3(px, py, pz) };
    }
    return best;
  }

  damageShield(s, dmg) {
    s.hp -= dmg; s.hit = 1;
    this.game.sound('shieldHit', null, 1, 0.05, s.mesh.position);
    if (s.hp <= 0) {
      this.game.sound('shieldBreak', null, 1, 0, s.mesh.position);
      this.game.effects.burst(s.mesh.position, TEAM_COLORS[s.team], 60, 5, 0.08, 0.8, 3);
    }
  }

  update(dt) {
    const G = this.game;
    for (let i = this.shields.length - 1; i >= 0; i--) {
      const s = this.shields[i];
      s.life -= dt;
      s.grow = Math.min(1, s.grow + dt * 3);
      s.hit = Math.max(0, s.hit - dt * 6);
      s.mat.uniforms.time.value += dt;
      s.mat.uniforms.hit.value = s.hit;
      s.mat.uniforms.grow.value = s.grow;
      s.mat.uniforms.hp.value = s.hp / s.maxHp;
      if (s.life <= 0 || s.hp <= 0) {
        s.mesh.removeFromParent();
        s.mesh.geometry.dispose(); s.mat.dispose();
        this.shields.splice(i, 1);
      }
    }
    for (let i = this.fields.length - 1; i >= 0; i--) {
      const f = this.fields[i];
      f.life -= dt; f.t += dt;
      f.mat.uniforms.time.value = f.t;
      f.mat.uniforms.life.value = f.life;
      for (const a of G.actors) {
        if (!a.alive || a.team !== f.team) continue;
        if (a.pos.distanceTo(f.pos) < f.R && Math.abs(a.pos.y - f.pos.y) < 2.5) {
          const before = a.hp;
          a.heal(22 * dt);
          if (a !== f.owner && a.hp > before) f.owner.stats.score += (a.hp - before) * 0.5;
        }
      }
      if (Math.random() < dt * 30) {
        const ang = Math.random() * 6.28, r = Math.random() * f.R;
        G.effects.spawn(f.pos.x + Math.cos(ang) * r, f.pos.y + 0.1, f.pos.z + Math.sin(ang) * r, 0, 1.2 + Math.random(), 0, 0.6, 2.4, 1.4, 0.08, 1.2);
      }
      if (f.life <= 0) { f.mesh.removeFromParent(); f.mesh.geometry.dispose(); f.mat.dispose(); this.fields.splice(i, 1); }
    }
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.t += dt;
      g.vel.y -= 18 * dt;
      const step = g.vel.length() * dt;
      if (step > 0) {
        _d.copy(g.vel).normalize();
        const hit = G.world.raycast(g.pos, _d, step + 0.1, 'move');
        if (hit) {
          g.pos.copy(hit.point).addScaledVector(hit.normal, 0.11);
          const vn = g.vel.dot(hit.normal);
          g.vel.addScaledVector(hit.normal, -1.6 * vn).multiplyScalar(0.5);
          if (Math.abs(vn) > 2) G.sound('impact', null, 0.6, 0.05, g.pos);
        } else g.pos.addScaledVector(g.vel, dt);
      }
      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += dt * 10;
      if (Math.random() < dt * 40) G.effects.spawn(g.pos.x, g.pos.y, g.pos.z, (Math.random() - 0.5), Math.random(), (Math.random() - 0.5), 3, 1.4, 0.6, 0.05, 0.3);
      if (g.t >= g.fuse) {
        this.explode(g);
        g.mesh.removeFromParent();
        this.grenades.splice(i, 1);
      }
    }
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.t += dt;
      const r = 1 + p.t * 50;
      p.mesh.scale.setScalar(Math.min(r, 36));
      p.mat.uniforms.a.value = Math.max(0, 1 - p.t / 0.9);
      if (p.t > 0.9) { p.mesh.removeFromParent(); p.mesh.geometry.dispose(); p.mat.dispose(); this.pulses.splice(i, 1); }
    }
    // Grapple cables
    for (const a of G.actors) {
      if (!a.cable) continue;
      if (a.grapple && a.alive) {
        const start = a.eyePos(_o); start.y -= 0.35;
        if (a.isFirstPerson) { a.forward(_v); start.addScaledVector(_v, 0.4); start.x += _v.z * 0.25; start.z -= _v.x * 0.25; }
        a.cable.position.copy(start);
        a.cable.lookAt(a.grapple.point);
        a.cable.scale.set(1, 1, start.distanceTo(a.grapple.point));
        a.cable.visible = a.hook.visible = true;
      } else a.cable.visible = a.hook.visible = false;
    }
  }

  explode(g) {
    const G = this.game;
    const p = g.pos.clone().setY(g.pos.y + 0.2);
    G.effects.explosion(p, 0xff7a3d);
    G.sound('explode', null, 1.4, 0, p);
    G.shake(p, 0.7);
    for (const a of G.actors) {
      if (!a.alive) continue;
      if (a.team === g.team && a !== g.owner) continue;
      const c = a.pos.clone().setY(a.pos.y + 1);
      const d = c.distanceTo(p);
      if (d > 5.5) continue;
      if (!G.world.lineClear(p, c)) continue;
      let dmg = 85 * Math.pow(1 - d / 5.5, 0.7);
      if (a === g.owner) dmg *= 0.35;
      a.slowT = 2;
      _d.subVectors(c, p).normalize();
      a.mover.vel.addScaledVector(_d, 6 * (1 - d / 5.5));
      a.takeDamage(dmg, g.owner, 'body', _d, 'ARC CHARGE');
    }
    for (const s of this.shields) if (s.team !== g.team && s.mesh.position.distanceTo(p) < 5) this.damageShield(s, 120);
  }

  clear() {
    for (const s of this.shields) s.mesh.removeFromParent();
    for (const f of this.fields) f.mesh.removeFromParent();
    for (const g of this.grenades) g.mesh.removeFromParent();
    for (const p of this.pulses) p.mesh.removeFromParent();
    this.shields.length = this.fields.length = this.grenades.length = this.pulses.length = 0;
    for (const a of this.game.actors) if (a.cable) a.cable.visible = a.hook.visible = false;
  }
}
