// Weapon stats + procedural gun models (shared by first-person viewmodel and third-person).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { skinPattern } from '../world/textures.js';

export const WEAPONS = {
  wasp: {
    name: 'WASP', type: 'SMG', sound: 'smg', auto: true, rpm: 880, dmg: 19, head: 2.0, leg: 0.8, mag: 30, reload: 1.7,
    spread: { hip: 2.2, ads: 0.75, move: 1.4, air: 3.5 }, recoil: { v: 0.42, h: 0.28, kick: 0.012 }, range: [14, 32], minDmg: 0.6,
    zoom: 1.2, adsTime: 0.11, moveMul: 1.0, pellets: 1, tracer: 0xffc070,
  },
  breaker: {
    name: 'BREAKER', type: 'Shotgun', sound: 'shotgun', auto: false, rpm: 78, dmg: 13, head: 1.5, leg: 0.8, mag: 6, reload: 2.3,
    spread: { hip: 5.2, ads: 3.6, move: 0.8, air: 1.5 }, recoil: { v: 3.6, h: 0.9, kick: 0.06 }, range: [7, 20], minDmg: 0.3,
    zoom: 1.1, adsTime: 0.14, moveMul: 1.0, pellets: 9, tracer: 0xffa050, pump: true,
  },
  lancer: {
    name: 'LANCER', type: 'Marksman', sound: 'marksman', auto: false, rpm: 210, dmg: 62, head: 2.4, leg: 0.85, mag: 8, reload: 2.2,
    spread: { hip: 3.8, ads: 0.0, move: 2.5, air: 6 }, recoil: { v: 2.4, h: 0.4, kick: 0.05 }, range: [40, 80], minDmg: 0.8,
    zoom: 2.8, adsTime: 0.2, moveMul: 0.95, pellets: 1, tracer: 0x9fe8ff, scope: true,
  },
  arbiter: {
    name: 'ARBITER', type: 'Burst Rifle', sound: 'burst', auto: false, burst: 3, burstRpm: 1000, rpm: 190, dmg: 29, head: 2.1, leg: 0.8, mag: 24, reload: 2.0,
    spread: { hip: 2.0, ads: 0.3, move: 1.6, air: 4 }, recoil: { v: 0.7, h: 0.2, kick: 0.018 }, range: [25, 50], minDmg: 0.7,
    zoom: 1.5, adsTime: 0.14, moveMul: 0.98, pellets: 1, tracer: 0xbfa0ff,
  },
  corsair: {
    name: 'CORSAIR', type: 'Carbine', sound: 'carbine', auto: true, rpm: 620, dmg: 25, head: 2.0, leg: 0.8, mag: 26, reload: 2.0,
    spread: { hip: 2.0, ads: 0.35, move: 1.5, air: 4 }, recoil: { v: 0.55, h: 0.3, kick: 0.014 }, range: [22, 45], minDmg: 0.7,
    zoom: 1.4, adsTime: 0.13, moveMul: 1.0, pellets: 1, tracer: 0x9effd0,
  },
  hammer: {
    name: 'HAMMER', type: 'LMG', sound: 'lmg', auto: true, rpm: 700, dmg: 23, head: 1.8, leg: 0.8, mag: 60, reload: 3.1,
    spread: { hip: 2.9, ads: 0.6, move: 2.0, air: 5 }, recoil: { v: 0.48, h: 0.42, kick: 0.016 }, range: [24, 45], minDmg: 0.65,
    zoom: 1.35, adsTime: 0.18, moveMul: 0.9, pellets: 1, tracer: 0xff9a60,
  },
};

export const DEFAULT_SKIN = { id: 'default', name: 'Factory', body: 0x2b2f38, accent: 0x14161b, glow: 0x3ee0ff, metal: 0.65, rough: 0.38 };

export function makeGunMaterials(skin = DEFAULT_SKIN) {
  const body = new THREE.MeshStandardMaterial({ color: skin.body, metalness: skin.metal ?? 0.6, roughness: skin.rough ?? 0.4, envMapIntensity: 1.4 });
  if (skin.pattern) { body.map = skinPattern(skin.pattern.kind, skin.pattern.a, skin.pattern.b); body.color.set(0xffffff); }
  if (skin.iridescent) { body.iridescence = 1; body.iridescenceIOR = 1.6; body.iridescenceThicknessRange = [200, 800]; }
  const accent = new THREE.MeshStandardMaterial({ color: skin.accent, metalness: 0.3, roughness: 0.55, envMapIntensity: 1 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x3a3d44, metalness: 0.95, roughness: 0.28, envMapIntensity: 1.6 });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(skin.glow).multiplyScalar(2.0), fog: true });
  const lens = new THREE.MeshStandardMaterial({ color: 0x0a1220, metalness: 0.9, roughness: 0.05, envMapIntensity: 2.5, transparent: true, opacity: 0.85 });
  const reticle = new THREE.MeshBasicMaterial({ color: new THREE.Color(skin.reticle ?? 0xff3355).multiplyScalar(4), transparent: true, depthWrite: false });
  return { body, accent, metal, glow, lens, reticle };
}

const rb = (w, h, d, r = 0.01) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.05, h / 2.05, d / 2.05));
const cyl = (rt, rb_, h, s = 14) => { const g = new THREE.CylinderGeometry(rt, rb_, h, s); g.rotateX(Math.PI / 2); return g; };

function mesh(group, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  group.add(m);
  return m;
}

// Every model: origin at the grip, barrel along -Z. Returns { group, muzzle, mag, sightY, sightZ }.
const MODELS = {
  wasp(g, M) {
    mesh(g, rb(0.06, 0.1, 0.34, 0.015), M.body, 0, 0.06, -0.1);
    mesh(g, rb(0.055, 0.04, 0.2, 0.01), M.accent, 0, 0.125, -0.12);
    mesh(g, cyl(0.022, 0.022, 0.16), M.metal, 0, 0.065, -0.33);
    mesh(g, cyl(0.03, 0.03, 0.1, 6), M.accent, 0, 0.065, -0.3);
    mesh(g, cyl(0.016, 0.016, 0.05), M.metal, 0, 0.065, -0.43);
    mesh(g, rb(0.04, 0.11, 0.05, 0.012), M.accent, 0, -0.03, 0.0, 0.25);
    const mag = mesh(g, rb(0.035, 0.2, 0.05, 0.008), M.metal, 0, -0.06, -0.14, -0.08);
    mesh(g, rb(0.03, 0.04, 0.22, 0.008), M.accent, 0, 0.06, 0.15);
    mesh(g, rb(0.035, 0.09, 0.03, 0.008), M.accent, 0, 0.03, 0.26);
    // holo sight
    mesh(g, rb(0.045, 0.012, 0.06, 0.004), M.metal, 0, 0.152, -0.06);
    mesh(g, rb(0.006, 0.05, 0.05, 0.002), M.metal, 0.022, 0.18, -0.06);
    mesh(g, rb(0.006, 0.05, 0.05, 0.002), M.metal, -0.022, 0.18, -0.06);
    mesh(g, new THREE.PlaneGeometry(0.036, 0.036), M.lens, 0, 0.18, -0.08);
    mesh(g, new THREE.CircleGeometry(0.0035, 12), M.reticle, 0, 0.18, -0.081);
    for (const s of [-1, 1]) mesh(g, new THREE.BoxGeometry(0.002, 0.008, 0.18), M.glow, s * 0.031, 0.08, -0.12);
    return { mag, sightY: 0.18, sightZ: -0.06, muzzleZ: -0.47, muzzleY: 0.065 };
  },
  breaker(g, M) {
    mesh(g, rb(0.07, 0.11, 0.42, 0.02), M.body, 0, 0.06, -0.15);
    mesh(g, cyl(0.026, 0.026, 0.42), M.metal, 0, 0.09, -0.52);
    mesh(g, cyl(0.02, 0.02, 0.36), M.metal, 0, 0.035, -0.48);
    const mag = mesh(g, rb(0.075, 0.07, 0.16, 0.015), M.accent, 0, 0.035, -0.46);
    mesh(g, cyl(0.032, 0.032, 0.035), M.metal, 0, 0.09, -0.74);
    mesh(g, rb(0.045, 0.12, 0.055, 0.012), M.accent, 0, -0.035, 0.0, 0.3);
    mesh(g, rb(0.05, 0.1, 0.3, 0.02), M.accent, 0, 0.04, 0.2, -0.06);
    mesh(g, rb(0.055, 0.13, 0.03, 0.01), M.metal, 0, 0.02, 0.36);
    mesh(g, rb(0.01, 0.02, 0.01, 0.002), M.glow, 0, 0.13, -0.74);
    mesh(g, rb(0.03, 0.025, 0.04, 0.005), M.metal, 0, 0.125, -0.02);
    mesh(g, rb(0.004, 0.012, 0.004, 0.001), M.glow, 0, 0.14, -0.02);
    for (const s of [-1, 1]) mesh(g, new THREE.BoxGeometry(0.002, 0.012, 0.3), M.glow, s * 0.036, 0.07, -0.15);
    return { mag, sightY: 0.135, sightZ: -0.02, muzzleZ: -0.76, muzzleY: 0.09 };
  },
  lancer(g, M) {
    mesh(g, rb(0.06, 0.1, 0.46, 0.015), M.body, 0, 0.06, -0.12);
    mesh(g, cyl(0.018, 0.022, 0.5), M.metal, 0, 0.075, -0.6);
    mesh(g, cyl(0.03, 0.03, 0.08, 8), M.metal, 0, 0.075, -0.86);
    mesh(g, rb(0.05, 0.06, 0.28, 0.015), M.accent, 0, 0.045, -0.42);
    const mag = mesh(g, rb(0.04, 0.12, 0.07, 0.008), M.metal, 0, -0.03, -0.12);
    mesh(g, rb(0.04, 0.12, 0.05, 0.012), M.accent, 0, -0.035, 0.04, 0.25);
    mesh(g, rb(0.045, 0.12, 0.3, 0.02), M.body, 0, 0.04, 0.26);
    mesh(g, rb(0.05, 0.05, 0.12, 0.01), M.accent, 0, 0.11, 0.22);
    // scope
    mesh(g, cyl(0.03, 0.03, 0.26), M.accent, 0, 0.16, -0.08);
    mesh(g, cyl(0.04, 0.03, 0.06), M.accent, 0, 0.16, -0.24);
    mesh(g, cyl(0.035, 0.03, 0.05), M.accent, 0, 0.16, 0.06);
    mesh(g, new THREE.CircleGeometry(0.034, 20), M.lens, 0, 0.16, -0.272).rotation.y = Math.PI;
    mesh(g, new THREE.CircleGeometry(0.03, 20), M.lens, 0, 0.16, 0.087);
    mesh(g, rb(0.02, 0.04, 0.03, 0.005), M.metal, 0, 0.12, -0.15);
    mesh(g, rb(0.02, 0.04, 0.03, 0.005), M.metal, 0, 0.12, 0.0);
    mesh(g, new THREE.TorusGeometry(0.03, 0.003, 6, 24), M.glow, 0, 0.16, -0.24);
    return { mag, sightY: 0.16, sightZ: 0.06, muzzleZ: -0.9, muzzleY: 0.075 };
  },
  arbiter(g, M) {
    mesh(g, rb(0.065, 0.13, 0.5, 0.025), M.body, 0, 0.06, -0.06);
    mesh(g, rb(0.06, 0.05, 0.3, 0.015), M.accent, 0, 0.11, -0.2);
    mesh(g, cyl(0.02, 0.02, 0.2), M.metal, 0, 0.06, -0.4);
    mesh(g, cyl(0.03, 0.03, 0.05, 8), M.metal, 0, 0.06, -0.5);
    const mag = mesh(g, rb(0.04, 0.18, 0.07, 0.01), M.metal, 0, -0.04, 0.1, 0.12);
    mesh(g, rb(0.04, 0.11, 0.05, 0.012), M.accent, 0, -0.03, -0.06, 0.25);
    mesh(g, rb(0.035, 0.09, 0.04, 0.01), M.accent, 0, -0.02, -0.26);
    mesh(g, rb(0.04, 0.03, 0.08, 0.006), M.metal, 0, 0.15, -0.08);
    mesh(g, cyl(0.022, 0.022, 0.08), M.accent, 0, 0.175, -0.08);
    mesh(g, new THREE.CircleGeometry(0.02, 16), M.lens, 0, 0.175, -0.04);
    mesh(g, new THREE.RingGeometry(0.004, 0.006, 16), M.reticle, 0, 0.175, -0.039);
    for (let i = 0; i < 3; i++) mesh(g, new THREE.BoxGeometry(0.012, 0.012, 0.004), M.glow, 0.034, 0.08 - i * 0.02, 0.05);
    return { mag, sightY: 0.175, sightZ: -0.04, muzzleZ: -0.53, muzzleY: 0.06 };
  },
  corsair(g, M) {
    mesh(g, rb(0.06, 0.11, 0.38, 0.02), M.body, 0, 0.06, -0.1);
    mesh(g, rb(0.065, 0.07, 0.26, 0.015), M.accent, 0, 0.065, -0.38);
    mesh(g, cyl(0.018, 0.018, 0.14), M.metal, 0, 0.07, -0.56);
    mesh(g, cyl(0.026, 0.026, 0.06, 6), M.metal, 0, 0.07, -0.63);
    const mag = mesh(g, rb(0.035, 0.19, 0.06, 0.008), M.metal, 0, -0.06, -0.14, -0.22);
    mesh(g, rb(0.04, 0.11, 0.05, 0.012), M.accent, 0, -0.03, 0.0, 0.25);
    mesh(g, rb(0.04, 0.08, 0.26, 0.015), M.accent, 0, 0.05, 0.2);
    mesh(g, rb(0.05, 0.12, 0.03, 0.01), M.metal, 0, 0.03, 0.33);
    mesh(g, rb(0.035, 0.012, 0.3, 0.004), M.metal, 0, 0.124, -0.15);
    mesh(g, rb(0.045, 0.045, 0.07, 0.01), M.accent, 0, 0.155, -0.06);
    mesh(g, new THREE.CircleGeometry(0.018, 16), M.lens, 0, 0.16, -0.024);
    mesh(g, new THREE.CircleGeometry(0.003, 10), M.reticle, 0, 0.16, -0.023);
    for (const s of [-1, 1]) mesh(g, new THREE.BoxGeometry(0.002, 0.01, 0.2), M.glow, s * 0.034, 0.07, -0.38);
    return { mag, sightY: 0.16, sightZ: -0.024, muzzleZ: -0.66, muzzleY: 0.07 };
  },
  hammer(g, M) {
    mesh(g, rb(0.09, 0.14, 0.5, 0.025), M.body, 0, 0.07, -0.12);
    mesh(g, cyl(0.03, 0.03, 0.32), M.accent, 0, 0.08, -0.52);
    for (let i = 0; i < 5; i++) mesh(g, cyl(0.034, 0.034, 0.012, 10), M.metal, 0, 0.08, -0.4 - i * 0.05);
    mesh(g, cyl(0.04, 0.034, 0.07, 8), M.metal, 0, 0.08, -0.72);
    const mag = mesh(g, rb(0.12, 0.13, 0.14, 0.03), M.accent, 0.02, -0.02, -0.14);
    mesh(g, rb(0.045, 0.12, 0.05, 0.012), M.accent, 0, -0.035, 0.02, 0.25);
    mesh(g, rb(0.06, 0.12, 0.3, 0.02), M.body, 0, 0.05, 0.25);
    mesh(g, rb(0.03, 0.06, 0.16, 0.01), M.metal, 0, 0.17, -0.15);
    mesh(g, rb(0.035, 0.035, 0.06, 0.008), M.accent, 0, 0.165, 0.0);
    mesh(g, new THREE.CircleGeometry(0.014, 14), M.lens, 0, 0.165, 0.031);
    mesh(g, new THREE.CircleGeometry(0.003, 10), M.reticle, 0, 0.165, 0.032);
    mesh(g, new THREE.BoxGeometry(0.122, 0.01, 0.002), M.glow, 0.02, 0.0, -0.071);
    for (const s of [-1, 1]) mesh(g, new THREE.BoxGeometry(0.002, 0.014, 0.36), M.glow, s * 0.046, 0.09, -0.12);
    return { mag, sightY: 0.165, sightZ: 0.031, muzzleZ: -0.76, muzzleY: 0.08 };
  },
};

export function buildGun(id, skin = DEFAULT_SKIN, { shadows = false } = {}) {
  const group = new THREE.Group();
  const M = makeGunMaterials(skin);
  const info = MODELS[id](group, M);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, info.muzzleY, info.muzzleZ);
  group.add(muzzle);
  group.userData.muzzleZ = info.muzzleZ;
  group.traverse((o) => { if (o.isMesh) { o.castShadow = shadows; o.receiveShadow = false; } });
  return { group, muzzle, mag: info.mag, magRest: info.mag.position.clone(), sightY: info.sightY, sightZ: info.sightZ, materials: M };
}

// First-person arms (gloves + sleeves) that hold the gun.
export function buildArms(look) {
  const g = new THREE.Group();
  const sleeve = new THREE.MeshStandardMaterial({ color: look.suit, roughness: 0.85, metalness: 0.05 });
  const armor = new THREE.MeshStandardMaterial({ color: look.armor, roughness: 0.45, metalness: 0.4, envMapIntensity: 1.3 });
  const glove = new THREE.MeshStandardMaterial({ color: look.trim, roughness: 0.65, metalness: 0.25 });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3ee0ff).multiplyScalar(1.8) });
  // Right arm: hand on grip, forearm going back-down-right.
  const r = new THREE.Group();
  r.position.set(0.0, -0.03, 0.02);
  mesh(r, rb(0.07, 0.09, 0.1, 0.025), glove, 0, 0, 0);
  const rf = new THREE.Group(); rf.position.set(0.03, -0.04, 0.05); rf.rotation.set(-1.05, 0.25, 0.2); r.add(rf);
  mesh(rf, new THREE.CapsuleGeometry(0.045, 0.26, 4, 10), sleeve, 0, -0.18, 0);
  mesh(rf, rb(0.1, 0.2, 0.1, 0.025), armor, 0, -0.16, 0);
  mesh(rf, new THREE.BoxGeometry(0.004, 0.12, 0.012), glow, 0.052, -0.16, 0);
  g.add(r);
  // Left arm: hand on handguard.
  const l = new THREE.Group();
  l.position.set(-0.01, 0.02, -0.3);
  mesh(l, rb(0.075, 0.08, 0.11, 0.025), glove, -0.02, 0, 0);
  const lf = new THREE.Group(); lf.position.set(-0.04, -0.03, 0.05); lf.rotation.set(-1.2, -0.5, -0.5); l.add(lf);
  mesh(lf, new THREE.CapsuleGeometry(0.045, 0.3, 4, 10), sleeve, 0, -0.2, 0);
  mesh(lf, rb(0.1, 0.2, 0.1, 0.025), armor, 0, -0.17, 0);
  g.add(l);
  return { group: g, left: l, right: r, glowMat: glow };
}

// Shared muzzle-flash sprite material.
let flashTex = null;
export function muzzleFlashTexture() {
  if (flashTex) return flashTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(0.2, 'rgba(255,210,120,0.9)'); g.addColorStop(0.5, 'rgba(255,120,40,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  x.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 6; i++) {
    x.save(); x.translate(64, 64); x.rotate(i * Math.PI / 3 + 0.3);
    const gg = x.createLinearGradient(0, 0, 60, 0); gg.addColorStop(0, 'rgba(255,230,160,0.9)'); gg.addColorStop(1, 'rgba(255,150,50,0)');
    x.fillStyle = gg; x.beginPath(); x.moveTo(0, -5); x.lineTo(62, 0); x.lineTo(0, 5); x.fill(); x.restore();
  }
  flashTex = new THREE.CanvasTexture(c);
  flashTex.colorSpace = THREE.SRGBColorSpace;
  return flashTex;
}
