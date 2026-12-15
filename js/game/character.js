// Procedural agent models: rigid parts merged into one skinned mesh (2 draw calls per agent),
// animated procedurally (run cycle, crouch, slide, wall-run, aim, death).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, damp } from '../core/util.js';
import { TEAM_COLORS } from '../world/materials.js';

const BONES = [
  ['root', -1, [0, 0, 0]],
  ['hips', 0, [0, 0.98, 0]],
  ['spine', 1, [0, 0.1, 0]],
  ['chest', 2, [0, 0.22, 0]],
  ['neck', 3, [0, 0.27, 0]],
  ['head', 4, [0, 0.08, 0]],
  ['armR', 3, [0.21, 0.2, 0]],
  ['foreR', 6, [0, -0.29, 0]],
  ['handR', 7, [0, -0.26, 0]],
  ['armL', 3, [-0.21, 0.2, 0]],
  ['foreL', 9, [0, -0.29, 0]],
  ['handL', 10, [0, -0.26, 0]],
  ['thighR', 1, [0.1, -0.04, 0]],
  ['shinR', 12, [0, -0.44, 0]],
  ['footR', 13, [0, -0.44, 0]],
  ['thighL', 1, [-0.1, -0.04, 0]],
  ['shinL', 15, [0, -0.44, 0]],
  ['footL', 16, [0, -0.44, 0]],
];
const BI = Object.fromEntries(BONES.map((b, i) => [b[0], i]));
const REST = BONES.map(() => new THREE.Vector3());
BONES.forEach(([, p, o], i) => REST[i].set(...o).add(p >= 0 ? REST[p] : new THREE.Vector3()));

// One shared material for every agent: color/roughness/metalness come from vertex attributes.
let bodyMaterial = null;
const emissiveMats = [];
export function getBodyMaterial() {
  if (bodyMaterial) return bodyMaterial;
  bodyMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, envMapIntensity: 1.2 });
  bodyMaterial.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 rm;\nvarying vec2 vRM;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRM = rm;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRM;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRM.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRM.y;');
  };
  bodyMaterial.customProgramCacheKey = () => 'agentBody';
  return bodyMaterial;
}
export function getEmissiveMaterial(team) {
  if (!emissiveMats[team]) {
    emissiveMats[team] = new THREE.MeshBasicMaterial({ vertexColors: true, color: TEAM_COLORS[team].clone().multiplyScalar(3.2), fog: true });
  }
  return emissiveMats[team];
}
const revealMats = [];
export function getRevealMaterial(team) {
  if (!revealMats[team]) {
    revealMats[team] = new THREE.MeshBasicMaterial({ color: TEAM_COLORS[team].clone().multiplyScalar(1.6), transparent: true, opacity: 0.55, depthTest: false, depthWrite: false, fog: false });
  }
  return revealMats[team];
}

class PartBuilder {
  constructor() { this.body = []; this.glow = []; }
  add(bone, geo, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, color = 0x333333, rough = 0.6, metal = 0.2, glow = false, k = 1 } = {}) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z).add(REST[BI[bone]]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(sx, sy, sz),
    );
    const g = geo.clone().applyMatrix4(m);
    for (const key of Object.keys(g.attributes)) if (!['position', 'normal'].includes(key)) g.deleteAttribute(key);
    if (!g.index) { const n = g.attributes.position.count; g.setIndex([...Array(n).keys()]); }
    const n = g.attributes.position.count;
    const c = new THREE.Color(color);
    const col = new Float32Array(n * 3), rm = new Float32Array(n * 2), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      if (glow) col.set([k, k, k], i * 3); else col.set([c.r, c.g, c.b], i * 3);
      rm.set([rough, metal], i * 2);
      si[i * 4] = BI[bone]; sw[i * 4] = 1;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (!glow) g.setAttribute('rm', new THREE.BufferAttribute(rm, 2));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    (glow ? this.glow : this.body).push(g);
  }
}

const G = {
  rbox: (w, h, d, r = 0.02, s = 2) => new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2.01, h / 2.01, d / 2.01)),
  cap: (r, len, seg = 10) => new THREE.CapsuleGeometry(r, len, 4, seg),
  sph: (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h),
  cyl: (rt, rb, h, s = 12) => new THREE.CylinderGeometry(rt, rb, h, s),
  box: (w, h, d) => new THREE.BoxGeometry(w, h, d),
};

// ---- Agent visual designs -------------------------------------------------
// Each design adds parts with its palette. `look` = { suit, armor, accent, skin, trim }.
function buildHumanoid(P, look, opt) {
  const W = opt.heavy ? 1.18 : opt.slim ? 0.92 : 1;
  const { suit, armor, accent, skin, trim } = look;
  // Pelvis & belt
  P.add('hips', G.rbox(0.34 * W, 0.17, 0.22, 0.05), { y: -0.02, color: suit, rough: 0.85, metal: 0.05 });
  P.add('hips', G.rbox(0.37 * W, 0.06, 0.25, 0.02), { y: 0.05, color: trim, rough: 0.5, metal: 0.6 });
  for (const sx of [-1, 1]) P.add('hips', G.rbox(0.08, 0.09, 0.06, 0.015), { x: sx * 0.15 * W, y: 0.0, z: -0.1, color: armor, rough: 0.6, metal: 0.2 });
  P.add('hips', G.rbox(0.04, 0.03, 0.01), { y: 0.05, z: -0.126, glow: true, k: 1.2 });
  // Abdomen
  P.add('spine', G.cap(0.13 * W, 0.12, 12), { y: 0.1, sz: 0.8, color: suit, rough: 0.85, metal: 0.05 });
  // Torso
  P.add('chest', G.rbox(0.4 * W, 0.34, 0.24, 0.07, 3), { y: 0.1, color: suit, rough: 0.8, metal: 0.05 });
  // Chest armor
  P.add('chest', G.rbox(0.38 * W, 0.26, 0.08, 0.04, 3), { y: 0.12, z: -0.11, rx: 0.08, color: armor, rough: 0.45, metal: 0.35 });
  P.add('chest', G.rbox(0.36 * W, 0.22, 0.07, 0.03, 2), { y: 0.12, z: 0.11, color: armor, rough: 0.5, metal: 0.3 });
  P.add('chest', G.box(0.2 * W, 0.012, 0.01), { y: 0.17, z: -0.157, glow: true, k: 1 });
  P.add('chest', G.box(0.012, 0.09, 0.01), { x: 0.08 * W, y: 0.07, z: -0.155, glow: true, k: 0.8 });
  // Collar
  P.add('chest', G.cyl(0.11, 0.13, 0.08, 12), { y: 0.28, color: trim, rough: 0.5, metal: 0.5 });
  // Back unit
  P.add('chest', G.rbox(0.26 * W, 0.3, 0.12, 0.03), { y: 0.1, z: 0.17, color: trim, rough: 0.5, metal: 0.6 });
  P.add('chest', G.box(0.03, 0.22, 0.01), { x: -0.06, y: 0.1, z: 0.232, glow: true, k: 1.4 });
  P.add('chest', G.box(0.03, 0.22, 0.01), { x: 0.06, y: 0.1, z: 0.232, glow: true, k: 1.4 });
  // Neck & head
  P.add('neck', G.cyl(0.05, 0.06, 0.1, 10), { y: 0.03, color: suit, rough: 0.8, metal: 0.05 });
  P.add('head', G.sph(0.105, 16, 12), { y: 0.1, sy: 1.12, color: skin, rough: 0.6, metal: 0.0 });
  // Limbs
  for (const s of ['R', 'L']) {
    const sx = s === 'R' ? 1 : -1;
    P.add('arm' + s, G.cap(0.058 * W, 0.18), { y: -0.14, color: suit, rough: 0.85, metal: 0.05 });
    P.add('arm' + s, G.rbox(0.15 * W, 0.12, 0.16, 0.04, 3), { x: sx * 0.02, y: -0.01, rz: sx * -0.2, color: armor, rough: 0.45, metal: 0.35 });
    P.add('fore' + s, G.cap(0.05 * W, 0.17), { y: -0.13, color: suit, rough: 0.85, metal: 0.05 });
    P.add('fore' + s, G.rbox(0.1 * W, 0.16, 0.11, 0.025), { y: -0.14, color: armor, rough: 0.45, metal: 0.35 });
    P.add('fore' + s, G.box(0.012, 0.1, 0.01), { x: sx * 0.051 * W, y: -0.14, glow: true, k: 0.9 });
    P.add('hand' + s, G.rbox(0.075, 0.1, 0.05, 0.02), { y: -0.05, color: trim, rough: 0.7, metal: 0.2 });
    P.add('thigh' + s, G.cap(0.078 * W, 0.28), { y: -0.22, color: suit, rough: 0.85, metal: 0.05 });
    P.add('thigh' + s, G.rbox(0.13 * W, 0.2, 0.07, 0.025), { y: -0.2, z: -0.06, color: armor, rough: 0.45, metal: 0.3 });
    P.add('thigh' + s, G.rbox(0.07, 0.1, 0.09, 0.02), { x: sx * 0.08 * W, y: -0.12, color: trim, rough: 0.6, metal: 0.3 });
    P.add('shin' + s, G.cap(0.06 * W, 0.28), { y: -0.21, color: suit, rough: 0.85, metal: 0.05 });
    P.add('shin' + s, G.rbox(0.11 * W, 0.11, 0.09, 0.03), { y: -0.02, z: -0.05, color: armor, rough: 0.45, metal: 0.35 });
    P.add('shin' + s, G.rbox(0.1 * W, 0.22, 0.06, 0.02), { y: -0.25, z: -0.045, color: armor, rough: 0.5, metal: 0.3 });
    P.add('foot' + s, G.rbox(0.11 * W, 0.09, 0.27, 0.03), { y: 0.0, z: -0.05, color: trim, rough: 0.7, metal: 0.15 });
    P.add('foot' + s, G.box(0.112 * W, 0.012, 0.2), { y: -0.035, z: -0.05, glow: true, k: 0.5 });
  }
}

const DESIGNS = {
  kestrel(P, look) {
    buildHumanoid(P, look, { slim: true });
    // Hood + face mask with a horizontal visor slit
    P.add('head', G.sph(0.135, 16, 12), { y: 0.12, z: 0.015, sy: 1.08, color: look.suit, rough: 0.9, metal: 0.0 });
    P.add('head', G.rbox(0.19, 0.12, 0.08, 0.04), { y: 0.06, z: -0.085, color: look.trim, rough: 0.4, metal: 0.5 });
    P.add('head', G.box(0.16, 0.022, 0.02), { y: 0.13, z: -0.1, glow: true, k: 1.6 });
    // Scarf
    P.add('neck', G.cyl(0.1, 0.13, 0.1, 12), { y: 0.0, color: look.accent, rough: 0.9, metal: 0 });
    P.add('chest', G.rbox(0.1, 0.32, 0.03, 0.01), { x: -0.06, y: 0.12, z: 0.2, rz: 0.15, color: look.accent, rough: 0.9, metal: 0 });
    // Grapple launcher on left forearm
    P.add('foreL', G.rbox(0.09, 0.2, 0.12, 0.02), { x: -0.05, y: -0.12, color: look.trim, rough: 0.35, metal: 0.8 });
    P.add('foreL', G.cyl(0.025, 0.025, 0.12, 8), { x: -0.05, y: -0.24, color: 0x111111, rough: 0.3, metal: 0.9 });
    P.add('foreL', G.box(0.012, 0.15, 0.012), { x: -0.1, y: -0.12, glow: true, k: 1.5 });
  },
  halden(P, look) {
    buildHumanoid(P, look, { heavy: true });
    // Full helmet with T visor
    P.add('head', G.rbox(0.25, 0.27, 0.27, 0.08, 3), { y: 0.11, color: look.armor, rough: 0.4, metal: 0.45 });
    P.add('head', G.box(0.18, 0.03, 0.02), { y: 0.14, z: -0.137, glow: true, k: 1.7 });
    P.add('head', G.box(0.03, 0.1, 0.02), { y: 0.08, z: -0.137, glow: true, k: 1.7 });
    P.add('head', G.rbox(0.05, 0.12, 0.18, 0.02), { y: 0.26, color: look.accent, rough: 0.5, metal: 0.4 });
    // Massive shoulder plates
    for (const s of ['R', 'L']) {
      const sx = s === 'R' ? 1 : -1;
      P.add('arm' + s, G.rbox(0.24, 0.1, 0.26, 0.04, 3), { x: sx * 0.04, y: 0.04, rz: sx * -0.3, color: look.armor, rough: 0.4, metal: 0.45 });
      P.add('arm' + s, G.box(0.18, 0.012, 0.01), { x: sx * 0.04, y: 0.06, z: -0.13, rz: sx * -0.3, glow: true, k: 1 });
    }
    // Shield emitter on back
    P.add('chest', G.cyl(0.08, 0.08, 0.36, 12), { y: 0.12, z: 0.26, rz: Math.PI / 2, color: look.trim, rough: 0.3, metal: 0.8 });
    P.add('chest', G.cyl(0.085, 0.085, 0.05, 12), { y: 0.12, z: 0.26, rz: Math.PI / 2, glow: true, k: 1.8 });
    P.add('chest', G.rbox(0.44, 0.1, 0.1, 0.03), { y: -0.04, z: -0.12, color: look.accent, rough: 0.5, metal: 0.4 });
  },
  vesna(P, look) {
    buildHumanoid(P, look, { slim: true });
    P.add('head', G.sph(0.118, 16, 12), { y: 0.11, sy: 1.12, color: look.armor, rough: 0.25, metal: 0.6 });
    P.add('head', G.sph(0.112, 16, 12, 0, Math.PI), { y: 0.11, z: -0.012, sy: 1.05, sx: 0.95, color: 0x05060a, rough: 0.05, metal: 0.9 });
    P.add('head', G.box(0.012, 0.12, 0.01), { x: 0.0, y: 0.12, z: -0.123, glow: true, k: 1.8 });
    // Flowing coat tails
    for (const sx of [-1, 1]) P.add('hips', G.rbox(0.15, 0.46, 0.02, 0.01), { x: sx * 0.1, y: -0.24, z: 0.12, rx: 0.12, color: look.accent, rough: 0.9, metal: 0 });
    P.add('chest', G.rbox(0.44, 0.06, 0.28, 0.02), { y: 0.26, color: look.accent, rough: 0.9, metal: 0 });
  },
  orrin(P, look) {
    buildHumanoid(P, look, {});
    P.add('head', G.rbox(0.23, 0.2, 0.24, 0.07, 3), { y: 0.13, color: look.armor, rough: 0.45, metal: 0.4 });
    // Tri-lens sensor array
    for (const [x, y] of [[-0.05, 0.12], [0.05, 0.12], [0, 0.06]]) P.add('head', G.cyl(0.025, 0.03, 0.04, 10), { x, y, z: -0.125, rx: Math.PI / 2, glow: true, k: 1.8 });
    // Antenna & sonar dish
    P.add('chest', G.cyl(0.008, 0.008, 0.5, 6), { x: 0.1, y: 0.45, z: 0.18, color: look.trim, rough: 0.4, metal: 0.8 });
    P.add('chest', G.sph(0.018, 8, 6), { x: 0.1, y: 0.7, z: 0.18, glow: true, k: 2 });
    P.add('chest', G.cyl(0.13, 0.04, 0.05, 16), { x: -0.08, y: 0.2, z: 0.26, rx: Math.PI / 2, color: look.accent, rough: 0.4, metal: 0.6 });
  },
  wren(P, look) {
    buildHumanoid(P, look, { slim: true });
    P.add('head', G.sph(0.12, 16, 12), { y: 0.13, sy: 0.9, color: look.accent, rough: 0.8, metal: 0 }); // hair cap
    P.add('head', G.rbox(0.17, 0.05, 0.05, 0.02), { y: 0.11, z: -0.1, color: 0x0b0f14, rough: 0.1, metal: 0.8 });
    P.add('head', G.box(0.15, 0.01, 0.01), { y: 0.11, z: -0.126, glow: true, k: 1.5 });
    // Medical cross & drone rig
    P.add('chest', G.box(0.07, 0.02, 0.01), { y: 0.2, z: -0.158, glow: true, k: 2 });
    P.add('chest', G.box(0.02, 0.07, 0.01), { y: 0.2, z: -0.158, glow: true, k: 2 });
    P.add('chest', G.rbox(0.3, 0.12, 0.12, 0.04), { y: 0.32, z: 0.16, color: look.armor, rough: 0.4, metal: 0.4 });
    for (const sx of [-1, 1]) P.add('chest', G.cyl(0.05, 0.05, 0.015, 14), { x: sx * 0.19, y: 0.36, z: 0.16, glow: true, k: 1.2 });
  },
  torq(P, look) {
    buildHumanoid(P, look, { heavy: true });
    P.add('head', G.rbox(0.24, 0.22, 0.25, 0.06, 3), { y: 0.12, color: look.trim, rough: 0.5, metal: 0.5 });
    P.add('head', G.rbox(0.2, 0.1, 0.06, 0.02), { y: 0.06, z: -0.12, color: look.armor, rough: 0.4, metal: 0.5 });
    for (const sx of [-1, 1]) P.add('head', G.cyl(0.03, 0.03, 0.02, 10), { x: sx * 0.05, y: 0.14, z: -0.127, rx: Math.PI / 2, glow: true, k: 2 });
    // Arc charge canisters on chest
    for (let i = 0; i < 3; i++) P.add('chest', G.cyl(0.03, 0.03, 0.12, 8), { x: -0.12 + i * 0.06, y: 0.0, z: -0.15, color: look.accent, rough: 0.4, metal: 0.6 });
    for (let i = 0; i < 3; i++) P.add('chest', G.box(0.032, 0.02, 0.032), { x: -0.12 + i * 0.06, y: 0.05, z: -0.15, glow: true, k: 1.6 });
    // Exhaust stacks
    for (const sx of [-1, 1]) P.add('chest', G.cyl(0.035, 0.045, 0.3, 10), { x: sx * 0.1, y: 0.25, z: 0.22, color: 0x222222, rough: 0.5, metal: 0.7 });
  },
};

const geoCache = new Map();
function buildGeometries(design, look) {
  const key = design + JSON.stringify(look);
  if (geoCache.has(key)) return geoCache.get(key);
  const P = new PartBuilder();
  (DESIGNS[design] || DESIGNS.kestrel)(P, look);
  const body = mergeGeometries(P.body, false);
  const glow = mergeGeometries(P.glow, false);
  P.body.forEach((g) => g.dispose()); P.glow.forEach((g) => g.dispose());
  const res = { body, glow };
  geoCache.set(key, res);
  return res;
}

function makeSkeleton() {
  const bones = BONES.map(([name]) => { const b = new THREE.Bone(); b.name = name; return b; });
  BONES.forEach(([, p, o], i) => { bones[i].position.set(...o); if (p >= 0) bones[p].add(bones[i]); });
  bones[0].updateMatrixWorld(true); // bind pose must be current before inverses are computed
  return { bones, skeleton: new THREE.Skeleton(bones) };
}

// Two-bone IK in chest space. Arms and gun are both children of the chest, so a pose solved
// once per weapon stays valid whatever the torso does.
const DOWN = new THREE.Vector3(0, -1, 0);
const L_UP = 0.29, L_FORE = 0.26;
function solveArm(shoulder, target, pole) {
  const d = target.clone().sub(shoulder);
  const dist = Math.min(d.length(), (L_UP + L_FORE) * 0.995);
  const dir = d.normalize();
  const a = (L_UP * L_UP - L_FORE * L_FORE + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, L_UP * L_UP - a * a));
  const p = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  const elbow = shoulder.clone().addScaledVector(dir, a).addScaledVector(p, h);
  const hand = shoulder.clone().addScaledVector(dir, dist);
  const qUp = new THREE.Quaternion().setFromUnitVectors(DOWN, elbow.clone().sub(shoulder).normalize());
  const foreDir = hand.sub(elbow).normalize().applyQuaternion(qUp.clone().invert());
  const qFore = new THREE.Quaternion().setFromUnitVectors(DOWN, foreDir);
  return [qUp, qFore];
}
const SHOULDER_R = new THREE.Vector3(...BONES[BI.armR][2]);
const SHOULDER_L = new THREE.Vector3(...BONES[BI.armL][2]);
const GUN_MOUNT = new THREE.Vector3(0.11, 0.1, -0.24);
const armPoseCache = new Map();
function armPose(muzzleZ) {
  const key = muzzleZ.toFixed(2);
  if (armPoseCache.has(key)) return armPoseCache.get(key);
  const right = solveArm(SHOULDER_R, GUN_MOUNT.clone().add(new THREE.Vector3(0, 0.035, 0.03)), new THREE.Vector3(0.7, -1, 0.35));
  // Support hand on the handguard, as far forward as the arm can comfortably reach.
  let t = Math.abs(muzzleZ) * 0.55;
  const tgt = new THREE.Vector3();
  for (; t > 0.05; t -= 0.01) {
    tgt.set(GUN_MOUNT.x - 0.01, GUN_MOUNT.y - 0.015, GUN_MOUNT.z - t);
    if (tgt.distanceTo(SHOULDER_L) < 0.53) break;
  }
  const left = solveArm(SHOULDER_L, tgt, new THREE.Vector3(-0.45, -1, 0.1));
  const res = { armR: right[0], foreR: right[1], armL: left[0], foreL: left[1] };
  armPoseCache.set(key, res);
  return res;
}
const Q_CAST_ARM = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.75, 0, 0.25));
const Q_CAST_FORE = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0, 0));
const Q_DEAD_ARM_R = new THREE.Quaternion().setFromEuler(new THREE.Euler(2.6, 0, -0.3));
const Q_DEAD_ARM_L = new THREE.Quaternion().setFromEuler(new THREE.Euler(2.4, 0, 0.9));
const Q_DEAD_FORE = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 0, 0));
const _qr = new THREE.Quaternion();
const _xAxis = new THREE.Vector3(1, 0, 0);

export class CharacterModel {
  constructor(design, look, team) {
    this.group = new THREE.Group();
    const { bones, skeleton } = makeSkeleton();
    this.bones = Object.fromEntries(bones.map((b) => [b.name, b]));
    this.group.add(bones[0]);
    const { body, glow } = buildGeometries(design, look);
    this.body = new THREE.SkinnedMesh(body, getBodyMaterial());
    this.glow = new THREE.SkinnedMesh(glow, getEmissiveMaterial(team));
    this.reveal = new THREE.SkinnedMesh(body, getRevealMaterial(1 - team === 0 ? 0 : 1));
    for (const m of [this.body, this.glow, this.reveal]) {
      m.bind(skeleton);
      m.frustumCulled = false;
      this.group.add(m);
    }
    this.reveal.material = getRevealMaterial(team === 0 ? 1 : 0);
    this.reveal.visible = false;
    this.reveal.renderOrder = 10;
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.glow.castShadow = false;
    this.gunMount = new THREE.Group();
    this.gunMount.position.copy(GUN_MOUNT);
    this.pose = armPose(-0.6);
    this.bones.chest.add(this.gunMount);
    this.phase = Math.random() * 6;
    this.anim = { crouch: 0, slide: 0, air: 0, lean: 0, legsYaw: 0, dead: 0, recoil: 0, cast: 0 };
  }

  setRevealed(on) { this.reveal.visible = on; }

  attachGun(mesh) {
    this.gunMount.clear();
    if (mesh) this.gunMount.add(mesh);
    this.pose = armPose(mesh?.userData.muzzleZ ?? -0.6);
  }

  // s: { speed, fwd, right, onGround, crouch, sliding, wallSide, pitch, dead, firing, dt }
  update(dt, s) {
    const b = this.bones, a = this.anim;
    a.crouch = damp(a.crouch, s.crouch ? 1 : 0, 12, dt);
    a.slide = damp(a.slide, s.sliding ? 1 : 0, 14, dt);
    a.air = damp(a.air, !s.onGround && !s.wallSide ? 1 : 0, 10, dt);
    a.lean = damp(a.lean, s.wallSide ? -s.wallSide * 0.35 : 0, 10, dt);
    a.recoil = Math.max(0, a.recoil - dt * 8);
    a.cast = Math.max(0, a.cast - dt * 2.5);
    if (s.dead) a.dead = Math.min(1, a.dead + dt * 2.2); else a.dead = 0;

    const speed = s.speed;
    const moving = clamp(speed / 6.5, 0, 1);
    // Legs face movement direction, torso faces aim.
    let legYaw = 0;
    if (speed > 0.5 && !s.sliding) {
      legYaw = Math.atan2(-s.right, s.fwd);
      if (Math.abs(legYaw) > Math.PI / 2) legYaw = legYaw - Math.sign(legYaw) * Math.PI;
      legYaw = clamp(legYaw, -1.1, 1.1);
    }
    a.legsYaw = damp(a.legsYaw, legYaw, 10, dt);
    const backwards = s.fwd < -0.3 ? -1 : 1;
    this.phase += dt * (2.0 + speed * 1.35) * backwards * (speed > 0.3 ? 1 : 0);
    const ph = this.phase;
    const amp = moving * (s.onGround || s.wallSide ? 1 : 0.2) * (1 - a.slide);
    const runK = clamp((speed - 5) / 3, 0, 1);

    b.root.rotation.set(0, 0, a.lean);
    b.root.position.set(0, 0, 0);
    b.hips.position.y = 0.98 - a.crouch * 0.36 - a.slide * 0.52 + Math.abs(Math.sin(ph)) * 0.035 * amp;
    b.hips.rotation.set(0, a.legsYaw, 0);
    b.spine.rotation.set(0.05 * moving + a.slide * 0.35 - a.crouch * 0.1, -a.legsYaw * 0.6, 0);
    const pitch = s.pitch || 0;
    b.chest.rotation.set(pitch * 0.55 + 0.08 * runK + a.slide * 0.1, -a.legsYaw * 0.4, 0);
    b.neck.rotation.set(pitch * 0.3, 0, 0);
    b.head.rotation.set(pitch * 0.15, 0, 0);

    // Legs
    const sw = Math.sin(ph) * (0.55 + 0.25 * runK) * amp;
    const crouchT = a.crouch * (1 - a.slide);
    b.thighR.rotation.set(sw + crouchT * 1.15 + a.air * 0.6 + a.slide * 1.35, 0, 0.03);
    b.thighL.rotation.set(-sw + crouchT * 1.15 + a.air * 0.2 + a.slide * 0.55, 0, -0.03);
    b.shinR.rotation.set(-Math.max(0, Math.sin(ph + 1.4)) * 1.1 * amp - crouchT * 1.6 - a.air * 1.0 - a.slide * 0.1, 0, 0);
    b.shinL.rotation.set(-Math.max(0, Math.sin(ph + 1.4 + Math.PI)) * 1.1 * amp - crouchT * 1.6 - a.air * 0.6 - a.slide * 1.9, 0, 0);
    b.footR.rotation.set(crouchT * 0.45 + Math.sin(ph + 0.4) * 0.2 * amp, 0, 0);
    b.footL.rotation.set(crouchT * 0.45 - Math.sin(ph + 0.4) * 0.2 * amp, 0, 0);

    // Arms hold the weapon (IK pose solved per weapon, in chest space).
    const P = this.pose;
    b.armR.quaternion.copy(P.armR).multiply(_qr.setFromAxisAngle(_xAxis, a.recoil * 0.12));
    b.foreR.quaternion.copy(P.foreR);
    b.armL.quaternion.copy(P.armL).slerp(Q_CAST_ARM, a.cast);
    b.foreL.quaternion.copy(P.foreL).slerp(Q_CAST_FORE, a.cast);
    b.handR.rotation.set(-0.35, 0, 0);
    b.handL.rotation.set(-0.15, 0, 0);
    this.gunMount.position.z = GUN_MOUNT.z + a.recoil * 0.05;
    this.gunMount.position.y = GUN_MOUNT.y - a.cast * 0.06;
    this.gunMount.rotation.x = a.recoil * 0.1;

    if (a.dead > 0) {
      const d = 1 - Math.pow(1 - a.dead, 3);
      b.root.rotation.x = -1.45 * d;
      b.root.position.y = 0.12 * d;
      b.root.position.z = 0.25 * d;
      b.armR.quaternion.slerp(Q_DEAD_ARM_R, d);
      b.armL.quaternion.slerp(Q_DEAD_ARM_L, d);
      b.foreR.quaternion.slerp(Q_DEAD_FORE, d);
      b.foreL.quaternion.slerp(Q_DEAD_FORE, d);
      b.thighR.rotation.x = THREE.MathUtils.lerp(b.thighR.rotation.x, 0.3, d);
      b.thighL.rotation.x = THREE.MathUtils.lerp(b.thighL.rotation.x, -0.1, d);
      b.shinR.rotation.x = THREE.MathUtils.lerp(b.shinR.rotation.x, -0.5, d);
      b.hips.position.y = THREE.MathUtils.lerp(b.hips.position.y, 0.98, d);
    }
  }

  dispose() {
    this.group.removeFromParent();
  }
}

export { BONES };
