// Procedural agent models: rigid parts merged into one skinned mesh (2 draw calls per agent),
// animated procedurally (run cycle, crouch, slide, wall-run, aim, death).
import * as THREE from 'three';
import { clamp, damp } from '../core/util.js';
import { TEAM_COLORS } from '../world/materials.js';
import { fabricNormal } from '../world/textures.js';
import { BONES, BI } from './skeleton.js';
import { buildGeometries } from './agentModels.js';

// One shared material for every agent: color comes from vertex colors; roughness, metalness and
// fabric-detail strength from the per-vertex "rmd" attribute. A tiling normal map adds weave/grain.
// Team variants add a fresnel rim in the team color so enemies (red) and allies (blue) read at a
// glance in the dark; the neutral variant (team undefined) is used for menus and first-person arms.
const bodyMaterials = {};
const emissiveMats = [];
const RIM = { 0: [TEAM_COLORS[0], 0.5], 1: [TEAM_COLORS[1], 1.5] };
export function getBodyMaterial(team) {
  const key = team === 0 || team === 1 ? team : 'n';
  if (bodyMaterials[key]) return bodyMaterials[key];
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, envMapIntensity: 1.1, normalMap: fabricNormal(), normalScale: new THREE.Vector2(0.55, 0.55) });
  const rim = RIM[key];
  m.userData.rim = { value: rim ? rim[0].clone().multiplyScalar(rim[1]) : new THREE.Color(0) };
  m.onBeforeCompile = (s) => {
    s.uniforms.rimColor = m.userData.rim;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 rmd;\nvarying vec3 vRMD;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRMD = rmd;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRMD;\nuniform vec3 rimColor;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRMD.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRMD.y;')
      .replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * vRMD.z;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat rimF = 1.0 - clamp(dot(normalize(vViewPosition), nonPerturbedNormal), 0.0, 1.0);\ntotalEmissiveRadiance += rimColor * (rimF * rimF * rimF * 0.85 + 0.035);');
  };
  m.customProgramCacheKey = () => 'agentBody3';
  bodyMaterials[key] = m;
  return m;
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
const Q_HAND_R = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 + 0.25, 0, 0));
const Q_HAND_L = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.15, 0, Math.PI / 2 - 0.2));
function armPose(muzzleZ) {
  const key = muzzleZ.toFixed(2);
  if (armPoseCache.has(key)) return armPoseCache.get(key);
  const right = solveArm(SHOULDER_R, GUN_MOUNT.clone().add(new THREE.Vector3(0.012, 0.03, 0.07)), new THREE.Vector3(0.7, -1, 0.35));
  // Support hand on the handguard, as far forward as the arm can comfortably reach.
  let t = Math.abs(muzzleZ) * 0.55;
  const tgt = new THREE.Vector3();
  for (; t > 0.05; t -= 0.01) {
    tgt.set(GUN_MOUNT.x - 0.07, GUN_MOUNT.y - 0.045, GUN_MOUNT.z - t + 0.05);
    if (tgt.distanceTo(SHOULDER_L) < 0.53) break;
  }
  const left = solveArm(SHOULDER_L, tgt, new THREE.Vector3(-0.45, -1, 0.1));
  // Hands are oriented explicitly in chest space (the IK leaves forearm twist arbitrary):
  // right hand wraps the pistol grip, left hand cradles the handguard from below.
  const handLocal = (qArm, qFore, qWant) => qArm.clone().multiply(qFore).invert().multiply(qWant);
  const res = {
    armR: right[0], foreR: right[1], armL: left[0], foreL: left[1],
    handR: handLocal(right[0], right[1], Q_HAND_R), handL: handLocal(left[0], left[1], Q_HAND_L),
  };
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
    this.body = new THREE.SkinnedMesh(body, getBodyMaterial(team));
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
    b.handR.quaternion.copy(P.handR);
    b.handL.quaternion.copy(P.handL).slerp(_qr.identity(), a.cast);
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
