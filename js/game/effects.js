// Visual effects: tracers, sparks, smoke, decals, explosions.
import * as THREE from 'three';
import { glow } from '../world/textures.js';
import { rand } from '../core/util.js';

const MAX_P = 2400;
const MAX_TRACERS = 80;
const MAX_DECALS = 96;

export class Effects {
  constructor(scene, camera, gfx) {
    this.scene = scene; this.camera = camera; this.gfx = gfx;
    // ---- Particles ----
    this.p = {
      pos: new Float32Array(MAX_P * 3), vel: new Float32Array(MAX_P * 3), col: new Float32Array(MAX_P * 3),
      size: new Float32Array(MAX_P), life: new Float32Array(MAX_P), max: new Float32Array(MAX_P), grav: new Float32Array(MAX_P),
      drag: new Float32Array(MAX_P), grow: new Float32Array(MAX_P), alpha: new Float32Array(MAX_P), kind: new Float32Array(MAX_P),
      next: 0,
    };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.p.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.p.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.p.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.pGeo = g;
    this.scaleU = { value: 500 };
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: glow('rgba(255,255,255,1)', 64) }, scale: this.scaleU },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vC; varying float vA; uniform float scale;
        void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = size * scale / max(0.1,-mv.z); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec3 vC; varying float vA; void main(){ float a = texture2D(map, gl_PointCoord).a * vA; if (a < 0.003) discard; gl_FragColor = vec4(vC * a, a); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.points.layers.set(1);
    scene.add(this.points);
    // Smoke uses normal blending
    this.s = { pos: new Float32Array(400 * 3), size: new Float32Array(400), alpha: new Float32Array(400), col: new Float32Array(400 * 3), vel: new Float32Array(400 * 3), life: new Float32Array(400), max: new Float32Array(400), next: 0 };
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.s.pos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('color', new THREE.BufferAttribute(this.s.col, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('size', new THREE.BufferAttribute(this.s.size, 1).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('alpha', new THREE.BufferAttribute(this.s.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const smat = mat.clone();
    smat.uniforms = { map: mat.uniforms.map, scale: this.scaleU };
    smat.blending = THREE.NormalBlending;
    smat.fragmentShader = `uniform sampler2D map; varying vec3 vC; varying float vA; void main(){ float a = texture2D(map, gl_PointCoord).a * vA; if (a < 0.003) discard; gl_FragColor = vec4(vC, a); }`;
    this.smoke = new THREE.Points(sg, smat);
    this.smoke.frustumCulled = false;
    this.smoke.renderOrder = 5;
    this.smoke.layers.set(1);
    this.sGeo = sg;
    scene.add(this.smoke);

    // ---- Tracers (camera-facing ribbons, one draw call) ----
    this.tr = [];
    const tg = new THREE.BufferGeometry();
    this.trPos = new Float32Array(MAX_TRACERS * 4 * 3);
    this.trCol = new Float32Array(MAX_TRACERS * 4 * 3);
    const idx = [];
    for (let i = 0; i < MAX_TRACERS; i++) { const v = i * 4; idx.push(v, v + 1, v + 2, v, v + 2, v + 3); }
    tg.setIndex(idx);
    tg.setAttribute('position', new THREE.BufferAttribute(this.trPos, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('color', new THREE.BufferAttribute(this.trCol, 3).setUsage(THREE.DynamicDrawUsage));
    const uvs = new Float32Array(MAX_TRACERS * 8);
    for (let i = 0; i < MAX_TRACERS; i++) uvs.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
    tg.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.trGeo = tg;
    const trMat = new THREE.ShaderMaterial({
      vertexShader: `attribute vec3 color; varying vec3 vC; varying vec2 vUv; void main(){ vC = color; vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vC; varying vec2 vUv; void main(){ float w = 1.0 - abs(vUv.y*2.0-1.0); w = w*w; float l = smoothstep(0.0, 0.7, vUv.x); gl_FragColor = vec4(vC * w * l, 1.0); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.tracerMesh = new THREE.Mesh(tg, trMat);
    this.tracerMesh.frustumCulled = false;
    this.tracerMesh.renderOrder = 7;
    this.tracerMesh.layers.set(1);
    scene.add(this.tracerMesh);

    // ---- Decals (bullet scorch marks) ----
    const dc = document.createElement('canvas'); dc.width = dc.height = 64;
    const dx = dc.getContext('2d');
    const gr = dx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.25, 'rgba(10,10,12,0.95)'); gr.addColorStop(0.55, 'rgba(20,20,24,0.4)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    dx.fillStyle = gr; dx.fillRect(0, 0, 64, 64);
    const dtex = new THREE.CanvasTexture(dc);
    this.decals = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: dtex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, opacity: 0.85 }), MAX_DECALS);
    this.decals.count = 0;
    this.decals.frustumCulled = false;
    this.decals.layers.set(1);
    this.decalNext = 0;
    scene.add(this.decals);
    // hot embers on fresh decals
    this._q = new THREE.Quaternion(); this._m = new THREE.Matrix4(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._camR = new THREE.Vector3(); this._tmp = new THREE.Vector3(); this._tmp2 = new THREE.Vector3();
  }

  spawn(x, y, z, vx, vy, vz, r, g, b, size, life, { grav = 0, drag = 0, grow = 0 } = {}) {
    const P = this.p;
    const i = P.next; P.next = (P.next + 1) % MAX_P;
    P.pos.set([x, y, z], i * 3); P.vel.set([vx, vy, vz], i * 3); P.col.set([r, g, b], i * 3);
    P.size[i] = size; P.life[i] = life; P.max[i] = life; P.grav[i] = grav; P.drag[i] = drag; P.grow[i] = grow;
  }

  spawnSmoke(x, y, z, vx, vy, vz, size, life, shade = 0.25) {
    const S = this.s;
    const i = S.next; S.next = (S.next + 1) % 400;
    S.pos.set([x, y, z], i * 3); S.vel.set([vx, vy, vz], i * 3); S.col.set([shade, shade * 0.95, shade * 1.1], i * 3);
    S.size[i] = size; S.life[i] = life; S.max[i] = life;
  }

  tracer(from, to, color = 0xffc070, width = 0.025, speed = 260) {
    const len = from.distanceTo(to);
    if (len < 0.5) return;
    const c = new THREE.Color(color).multiplyScalar(2.2);
    if (this.tr.length >= MAX_TRACERS) this.tr.shift();
    this.tr.push({ a: from.clone(), b: to.clone(), len, d: 0, speed, c, width, seg: Math.min(len, 5 + Math.random() * 3) });
  }

  impact(point, normal, color = 0xffb060, decal = true) {
    const c = new THREE.Color(color);
    for (let i = 0; i < 9; i++) {
      const v = this._v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(2.5).addScaledVector(normal, rand(2, 6));
      this.spawn(point.x, point.y, point.z, v.x, v.y, v.z, c.r * 3, c.g * 2.4, c.b * 1.6, rand(0.03, 0.06), rand(0.15, 0.4), { grav: 12, drag: 1 });
    }
    this.spawn(point.x, point.y, point.z, 0, 0, 0, 2.2, 1.6, 1.0, 0.35, 0.07);
    for (let i = 0; i < 2; i++) this.spawnSmoke(point.x + normal.x * 0.1, point.y + normal.y * 0.1, point.z + normal.z * 0.1, normal.x * 0.6 + rand(-0.2, 0.2), normal.y * 0.6 + rand(0.1, 0.4), normal.z * 0.6 + rand(-0.2, 0.2), rand(0.25, 0.45), rand(0.6, 1.1), 0.32);
    if (decal) this.addDecal(point, normal, rand(0.08, 0.13));
  }

  hitSpark(point, color) {
    const c = new THREE.Color(color);
    for (let i = 0; i < 12; i++) {
      this.spawn(point.x, point.y, point.z, rand(-3, 3), rand(-1, 4), rand(-3, 3), c.r * 3, c.g * 3, c.b * 3, rand(0.03, 0.07), rand(0.15, 0.35), { grav: 6, drag: 2 });
    }
    this.spawn(point.x, point.y, point.z, 0, 0, 0, c.r * 2, c.g * 2, c.b * 2, 0.5, 0.08);
  }

  burst(pos, color, count = 30, speed = 4, size = 0.08, life = 0.7, grav = 0) {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const v = this._v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.3, 1));
      this.spawn(pos.x, pos.y, pos.z, v.x, v.y, v.z, c.r * 2.5, c.g * 2.5, c.b * 2.5, size * rand(0.6, 1.4), life * rand(0.6, 1.2), { grav, drag: 1.5 });
    }
  }

  explosion(pos, color = 0x66ccff) {
    const c = new THREE.Color(color);
    this.burst(pos, color, 70, 9, 0.1, 0.8, 4);
    for (let i = 0; i < 26; i++) {
      const v = this._v.set(rand(-1, 1), rand(-0.2, 1), rand(-1, 1)).normalize().multiplyScalar(rand(4, 12));
      this.spawn(pos.x, pos.y, pos.z, v.x, v.y, v.z, 3, 2.2, 1.4, rand(0.04, 0.08), rand(0.4, 0.9), { grav: 14, drag: 0.6 });
    }
    this.spawn(pos.x, pos.y, pos.z, 0, 0, 0, c.r * 4, c.g * 4, c.b * 4, 4.5, 0.18, { grow: 6 });
    for (let i = 0; i < 14; i++) this.spawnSmoke(pos.x + rand(-1, 1), pos.y + rand(0, 1), pos.z + rand(-1, 1), rand(-1, 1), rand(0.5, 2), rand(-1, 1), rand(1.2, 2.4), rand(1.5, 2.8), 0.2);
    this.gfx.flash(pos, color, 160, 0.35, 18);
  }

  addDecal(point, normal, size) {
    const i = this.decalNext; this.decalNext = (this.decalNext + 1) % MAX_DECALS;
    this._q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    this._q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.random() * 6.28));
    this._v.copy(point).addScaledVector(normal, 0.005);
    this._m.compose(this._v, this._q, this._s.set(size, size, size));
    this.decals.setMatrixAt(i, this._m);
    this.decals.count = Math.max(this.decals.count, i + 1);
    this.decals.instanceMatrix.needsUpdate = true;
  }

  clearDecals() { this.decals.count = 0; this.decalNext = 0; }

  update(dt, viewportH) {
    this.scaleU.value = viewportH * 0.5;
    // particles
    const P = this.p;
    for (let i = 0; i < MAX_P; i++) {
      if (P.life[i] <= 0) { P.alpha[i] = 0; continue; }
      P.life[i] -= dt;
      const k = i * 3;
      const drag = Math.exp(-P.drag[i] * dt);
      P.vel[k] *= drag; P.vel[k + 1] = P.vel[k + 1] * drag - P.grav[i] * dt; P.vel[k + 2] *= drag;
      P.pos[k] += P.vel[k] * dt; P.pos[k + 1] += P.vel[k + 1] * dt; P.pos[k + 2] += P.vel[k + 2] * dt;
      if (P.pos[k + 1] < 0.02 && P.vel[k + 1] < 0) { P.pos[k + 1] = 0.02; P.vel[k + 1] *= -0.3; P.vel[k] *= 0.6; P.vel[k + 2] *= 0.6; }
      P.size[i] += P.grow[i] * dt;
      P.alpha[i] = Math.max(0, P.life[i] / P.max[i]);
    }
    this.pGeo.attributes.position.needsUpdate = true;
    this.pGeo.attributes.alpha.needsUpdate = true;
    this.pGeo.attributes.size.needsUpdate = true;
    this.pGeo.attributes.color.needsUpdate = true;
    const S = this.s;
    for (let i = 0; i < 400; i++) {
      if (S.life[i] <= 0) { S.alpha[i] = 0; continue; }
      S.life[i] -= dt;
      const k = i * 3;
      S.pos[k] += S.vel[k] * dt; S.pos[k + 1] += S.vel[k + 1] * dt; S.pos[k + 2] += S.vel[k + 2] * dt;
      S.vel[k] *= 0.97; S.vel[k + 1] *= 0.97; S.vel[k + 2] *= 0.97;
      S.size[i] += dt * 0.6;
      const t = S.life[i] / S.max[i];
      S.alpha[i] = Math.sin(t * Math.PI) * 0.35;
    }
    this.sGeo.attributes.position.needsUpdate = true;
    this.sGeo.attributes.alpha.needsUpdate = true;
    this.sGeo.attributes.size.needsUpdate = true;
    this.sGeo.attributes.color.needsUpdate = true;

    // tracers
    const camPos = this.camera.position;
    let n = 0;
    for (let i = this.tr.length - 1; i >= 0; i--) {
      const t = this.tr[i];
      t.d += t.speed * dt;
      if (t.d - t.seg > t.len) { this.tr.splice(i, 1); continue; }
    }
    for (const t of this.tr) {
      const head = Math.min(t.d, t.len), tail = Math.max(0, t.d - t.seg);
      const dir = this._tmp.subVectors(t.b, t.a).normalize();
      const p0 = this._v.copy(t.a).addScaledVector(dir, tail);
      const p1 = this._tmp2.copy(t.a).addScaledVector(dir, head);
      const mid = this._s.addVectors(p0, p1).multiplyScalar(0.5);
      const toCam = this._camR.subVectors(camPos, mid);
      const side = toCam.cross(dir).normalize().multiplyScalar(t.width);
      const v = n * 12;
      this.trPos.set([p0.x - side.x, p0.y - side.y, p0.z - side.z, p1.x - side.x, p1.y - side.y, p1.z - side.z, p1.x + side.x, p1.y + side.y, p1.z + side.z, p0.x + side.x, p0.y + side.y, p0.z + side.z], v);
      for (let k = 0; k < 4; k++) this.trCol.set([t.c.r, t.c.g, t.c.b], v + k * 3);
      n++;
    }
    for (let i = n; i < MAX_TRACERS; i++) this.trPos.fill(0, i * 12, i * 12 + 12);
    this.trGeo.attributes.position.needsUpdate = true;
    this.trGeo.attributes.color.needsUpdate = true;
    this.trGeo.setDrawRange(0, n * 6);
  }
}
