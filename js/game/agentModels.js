// Detailed agent models: anatomical bodies, faces, hair and layered tactical gear.
// Everything is built in the rest pose and merged into one skinned mesh per agent
// (+ one small emissive mesh for team-colored lights).
import * as THREE from 'three';
import { BI, REST } from './skeleton.js';
import { G, loft, chainWeights, PartBuilder, headGeometry, skullShell, addFace, addHand, addBoot, mergeAll } from './anatomy.js';

const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

const TORSO_W = chainWeights(BI, [{ y: 1.575, a: 'neck', b: 'chest', w: 0.02 }, { y: 1.3, a: 'chest', b: 'spine', w: 0.08 }, { y: 1.08, a: 'spine', b: 'hips', w: 0.06 }]);
const NECK_W = chainWeights(BI, [{ y: 1.655, a: 'head', b: 'neck', w: 0.02 }, { y: 1.575, a: 'neck', b: 'chest', w: 0.025 }]);
const ARM_W = (S) => chainWeights(BI, [{ y: 1.5, a: 'chest', b: 'arm' + S, w: 0.045 }, { y: 1.21, a: 'arm' + S, b: 'fore' + S, w: 0.035 }, { y: 0.952, a: 'fore' + S, b: 'hand' + S, w: 0.012 }]);
const LEG_W = (S) => chainWeights(BI, [{ y: 0.945, a: 'hips', b: 'thigh' + S, w: 0.055 }, { y: 0.5, a: 'thigh' + S, b: 'shin' + S, w: 0.04 }, { y: 0.06, a: 'shin' + S, b: 'foot' + S, w: 0.02 }]);
const BONE_Y = { hips: 0.98, spine: 1.08, chest: 1.3, neck: 1.57, head: 1.65 };

// ---- Body shapes -------------------------------------------------------------------
function torsoKeys(B) {
  const d = 0.55 + 0.45 * B.ch;
  const t = (y, rx, rzF, rzB, sq = 2.3) => ({ y, rx, rzF: rzF * d, rzB: rzB * d, sq });
  return [
    t(1.595, 0.05, 0.05, 0.05, 2),
    t(1.575, 0.078, 0.058, 0.062, 2),
    t(1.545, Math.min(0.165, 0.15 * B.sh), 0.074, 0.077),
    t(1.505, Math.min(0.198, 0.186 * B.sh), 0.092, 0.092),
    t(1.45, Math.min(0.2, 0.186 * B.sh), 0.108 + 0.012 * B.bust, 0.1),
    t(1.38, 0.176 * B.ch, 0.118 + 0.024 * B.bust, 0.1),
    t(1.3, 0.166 * B.ch, 0.114 + 0.01 * B.bust, 0.097),
    t(1.21, 0.152 * B.wa, 0.102, 0.09),
    t(1.13, 0.143 * B.wa, 0.097, 0.085),
    t(1.06, 0.152 * B.hi, 0.098, 0.09),
    t(0.99, 0.165 * B.hi, 0.1, 0.105),
    t(0.93, 0.16 * B.hi, 0.094, 0.112),
    t(0.885, 0.126 * B.hi, 0.083, 0.094),
    t(0.855, 0.06, 0.05, 0.05, 2),
  ];
}
function torsoAt(keys, y) {
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (y <= a.y && y >= b.y) {
      const t = (a.y - y) / (a.y - b.y);
      return { rx: a.rx + (b.rx - a.rx) * t, rzF: a.rzF + (b.rzF - a.rzF) * t, rzB: a.rzB + (b.rzB - a.rzB) * t };
    }
  }
  return keys[keys.length - 1];
}
const armKeys = (g) => [
  { y: 1.55, r: 0.028 },
  { y: 1.535, rxO: 0.046 * g, rxI: 0.04, rz: 0.048 * g },
  { y: 1.5, rxO: 0.054 * g, rxI: 0.047, rzF: 0.056 * g, rzB: 0.053 * g },
  { y: 1.46, rxO: 0.055 * g, rxI: 0.047, rzF: 0.055 * g, rzB: 0.05 * g },
  { y: 1.39, rxO: 0.048 * g, rxI: 0.045, rzF: 0.053 * g, rzB: 0.047 * g },
  { y: 1.31, rxO: 0.044 * g, rxI: 0.042, rzF: 0.046 * g, rzB: 0.045 * g },
  { y: 1.245, rx: 0.041 * g, rz: 0.042 * g },
  { y: 1.21, rx: 0.04 * g, rzF: 0.038 * g, rzB: 0.044 * g },
  { y: 1.17, rxO: 0.044 * g, rxI: 0.04 * g, rz: 0.042 * g },
  { y: 1.115, rxO: 0.045 * g, rxI: 0.039 * g, rz: 0.04 * g },
  { y: 1.05, rx: 0.037 * g, rz: 0.033 * g },
  { y: 0.99, rx: 0.031, rz: 0.027 },
  { y: 0.958, rx: 0.029, rz: 0.025 },
  { y: 0.945, rx: 0.02, rz: 0.018 },
];
const legKeys = (g, h) => [
  { y: 1.0, rx: 0.05, rz: 0.06 },
  { y: 0.975, rxO: 0.078 * h, rxI: 0.066, rzF: 0.08, rzB: 0.088 },
  { y: 0.91, rxO: 0.086 * g, rxI: 0.077, rzF: 0.086 * g, rzB: 0.09 * g },
  { y: 0.8, rxO: 0.079 * g, rxI: 0.072, rzF: 0.082 * g, rzB: 0.078 * g },
  { y: 0.68, rxO: 0.068 * g, rxI: 0.064, rzF: 0.07 * g, rzB: 0.066 * g },
  { y: 0.575, rx: 0.057 * g, rzF: 0.059 * g, rzB: 0.054 * g },
  { y: 0.51, rx: 0.053 * g, rzF: 0.058 * g, rzB: 0.05 * g },
  { y: 0.45, rx: 0.051 * g, rzF: 0.05 * g, rzB: 0.057 * g },
  { y: 0.37, rxO: 0.055 * g, rxI: 0.053 * g, rzF: 0.047 * g, rzB: 0.066 * g },
  { y: 0.27, rx: 0.045 * g, rzF: 0.042 * g, rzB: 0.05 * g },
  { y: 0.17, rx: 0.038, rz: 0.038 },
  { y: 0.1, rx: 0.036, rz: 0.038 },
  { y: 0.07, r: 0.03 },
];
const NECK_KEYS = [
  { y: 1.67, r: 0.045, oz: 0.01 }, { y: 1.64, rx: 0.05, rzF: 0.047, rzB: 0.052, oz: 0.01 },
  { y: 1.6, rx: 0.054, rzF: 0.05, rzB: 0.056, oz: 0.008 }, { y: 1.565, r: 0.06, oz: 0.006 }, { y: 1.545, rx: 0.066, rz: 0.062 },
];

// ---- Body + shared gear --------------------------------------------------------------
function base(P, look, B, o = {}) {
  const keys = torsoKeys(B);
  const pants = look.pants ?? mix(look.suit, 0x59606c, 0.2);
  P.addSkinned(loft(keys, { seg: 32, steps: 3, noise: 0.008, seed: 2, folds: [{ y: 1.12, w: 0.06, amp: 0.02, freq: 140 }] }), TORSO_W, { color: look.suit, rough: 0.86, detail: 1 });
  P.addSkinned(loft(NECK_KEYS, { seg: 18, steps: 2 }), NECK_W, { color: o.neck ?? look.skin, rough: 0.5, detail: 0.06 });
  for (const s of [1, -1]) {
    const S = s > 0 ? 'R' : 'L';
    P.addSkinned(loft(armKeys(B.g), { seg: 20, steps: 3, cx: s * 0.21, side: s, noise: 0.012, seed: 4 + s, folds: [{ y: 1.21, w: 0.07, amp: 0.035, freq: 115 }] }), ARM_W(S), { color: o.sleeve ?? look.suit, rough: 0.86, detail: 1, colorFn: o.armColor });
    P.addSkinned(loft(legKeys(B.g, B.hi), { seg: 22, steps: 3, cx: s * 0.096, side: s, noise: 0.012, seed: 7 + s, folds: [{ y: 0.5, w: 0.08, amp: 0.035, freq: 120 }, { y: 0.21, w: 0.06, amp: 0.03, freq: 150 }] }), LEG_W(S), { color: pants, rough: 0.88, detail: 1 });
    addHand(P, 'hand' + S, s, look, 1, { fingerless: o.fingerless });
    addBoot(P, 'foot' + S, look, { heavy: B.g > 1.1 });
    // Team armband: a lit band on both upper arms so teams read at a glance.
    P.add('arm' + S, G.cyl(0.054 * B.g, 0.052 * B.g, 0.05, 20, true), { y: -0.1, color: look.trim, rough: 0.7, detail: 0.9 });
    P.add('arm' + S, G.tor(0.054 * B.g, 0.0045, 6, 28), { y: -0.1, rx: Math.PI / 2, glow: true, k: 1.3 });
  }
  return { keys, pants };
}

function head(P, look, H, { face = true } = {}) {
  const HO = { ...H, skin: look.skin };
  P.add('head', headGeometry(HO), { keepColor: true, rough: 0.5, detail: 0 });
  if (face) addFace(P, 'head', HO);
  return HO;
}
const plain = (HO) => ({ ...HO, plain: true });

function vest(P, look, B, keys, o = {}) {
  const shell = o.shell ?? look.armor, plate = o.plate ?? look.armor, thick = o.thick ?? 0.016;
  const top = o.top ?? 1.47, bottom = o.bottom ?? 1.1;
  const sub = keys.filter((k) => k.y <= top + 0.001 && k.y >= bottom - 0.001);
  P.addSkinned(loft(sub, { seg: 30, steps: 3, add: thick, noise: 0.006, seed: 9 }), TORSO_W, { color: shell, rough: 0.72, metal: 0.05, detail: 0.85 });
  const at = (y) => torsoAt(keys, y);
  const cy = BONE_Y.chest, sy = BONE_Y.spine;
  const pw = (o.plateW ?? 0.27) * Math.min(1.1, B.sh);
  if (o.plates !== false) {
    const f = at(1.36);
    P.add('chest', G.rbox(pw, 0.24, 0.026, 0.012, 3), { y: 1.36 - cy, z: -(f.rzF + thick + 0.012), bend: 1.7, color: plate, rough: 0.45, metal: 0.25, detail: 0.15 });
    // webbing rows
    for (let i = 0; i < 3; i++) P.add('chest', G.box(pw * 0.86, 0.011, 0.005), { y: 1.31 - cy + i * 0.035, z: -(f.rzF + thick + 0.027), bend: 1.7, color: look.trim, rough: 0.9, detail: 1 });
    if (o.back !== false) P.add('chest', G.rbox(pw, 0.26, 0.024, 0.012, 3), { y: 1.35 - cy, z: at(1.35).rzB + thick + 0.011, bend: -1.6, color: plate, rough: 0.45, metal: 0.25, detail: 0.15 });
  }
  // magazine / utility pouches
  const n = o.pouches ?? 3;
  const fy = 1.205, ff = at(fy);
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 0.064;
    const z = -(ff.rzF + thick + 0.02) + Math.abs(x) * 0.12;
    P.add('spine', G.rbox(0.058, 0.09, 0.036, 0.008, 2), { x, y: fy - sy, z, color: o.pouch ?? shell, rough: 0.78, detail: 0.9 });
    P.add('spine', G.rbox(0.061, 0.028, 0.04, 0.006, 2), { x, y: fy - sy + 0.035, z: z - 0.002, color: mix(o.pouch ?? shell, 0x000000, 0.2), rough: 0.8, detail: 0.9 });
    P.add('spine', G.box(0.014, 0.012, 0.004), { x, y: fy - sy + 0.03, z: z - 0.023, color: 0x16171a, rough: 0.5, metal: 0.4, detail: 0 });
  }
  // shoulder straps arching over the trapezius
  for (const s of [-1, 1]) P.add('chest', G.rbox(0.055, 0.014, 0.24, 0.005), { x: s * 0.105 * Math.min(1.05, B.sh), y: 0.268, color: shell, rough: 0.75, detail: 0.9, deform: (v) => { v.y -= 2.8 * v.z * v.z; } });
  // team light on the strap and back
  const st = at(1.5);
  P.add('chest', G.box(0.03, 0.012, 0.004), { x: -0.1, y: 1.495 - cy, z: -(st.rzF + thick + 0.012), glow: true, k: 1.4 });
  P.add('chest', G.box(0.06, 0.01, 0.004), { y: 1.46 - cy, z: at(1.46).rzB + thick + 0.025, glow: true, k: 1.2 });
  // side radio
  P.add('chest', G.rbox(0.032, 0.1, 0.055, 0.008), { x: -(at(1.27).rx + thick + 0.014), y: 1.25 - cy, color: 0x1b1d22, rough: 0.5, metal: 0.3, detail: 0.2 });
  P.add('chest', G.cyl(0.003, 0.003, 0.12, 6), { x: -(at(1.27).rx + thick + 0.01), y: 1.36 - cy, z: 0.015, color: 0x111111, rough: 0.5, detail: 0 });
}

function belt(P, look, keys, o = {}) {
  const a = torsoAt(keys, 1.045), b = torsoAt(keys, 0.995);
  const k = (y, t) => ({ y, rx: t.rx + 0.011, rzF: t.rzF + 0.011, rzB: t.rzB + 0.011, sq: 2.3 });
  P.addSkinned(loft([k(1.047, a), k(0.993, b)], { seg: 32, steps: 1, capTop: false, capBottom: false }), TORSO_W, { color: o.color ?? look.trim, rough: 0.7, detail: 0.95 });
  const hy = BONE_Y.hips, m = torsoAt(keys, 1.02);
  P.add('hips', G.rbox(0.052, 0.04, 0.012, 0.004), { y: 1.02 - hy, z: -(m.rzF + 0.017), color: 0x8a8f99, rough: 0.3, metal: 0.9, detail: 0 });
  for (const s of [-1, 1]) {
    P.add('hips', G.rbox(0.04, 0.075, 0.075, 0.01), { x: s * (m.rx + 0.022), y: 0.99 - hy, z: -0.01, color: o.pouch ?? look.armor, rough: 0.75, detail: 0.9 });
    P.add('hips', G.rbox(0.044, 0.022, 0.079, 0.006), { x: s * (m.rx + 0.023), y: 1.02 - hy, z: -0.01, color: mix(o.pouch ?? look.armor, 0, 0.2), rough: 0.8, detail: 0.9 });
  }
  P.add('hips', G.rbox(0.11, 0.06, 0.034, 0.01), { y: 0.99 - hy, z: m.rzB + 0.026, color: o.pouch ?? look.armor, rough: 0.75, detail: 0.9 });
}

function kneePads(P, look, g = 1, color = look.armor) {
  for (const S of ['R', 'L']) {
    P.add('shin' + S, G.rbox(0.082 * g, 0.1, 0.03, 0.012, 3), { y: -0.005, z: -(0.058 * g + 0.012), bend: 3.4, color, rough: 0.45, metal: 0.15, detail: 0.2 });
    P.add('shin' + S, G.tor(0.056 * g, 0.006, 6, 24), { y: -0.05, rx: Math.PI / 2, sz: 1.05, color: look.trim, rough: 0.8, detail: 1 });
  }
}

function thighRig(P, look, side = 1, pants) {
  const S = side > 0 ? 'R' : 'L';
  P.add('thigh' + S, G.rbox(0.026, 0.17, 0.095, 0.008), { x: side * 0.088, y: -0.2, color: look.trim, rough: 0.7, detail: 0.9 });
  P.add('thigh' + S, G.rbox(0.032, 0.085, 0.05, 0.008), { x: side * 0.105, y: -0.13, z: -0.01, color: 0x17181c, rough: 0.45, metal: 0.4, detail: 0.1 });
  for (const y of [-0.12, -0.27]) P.add('thigh' + S, G.tor(y > -0.2 ? 0.08 : 0.07, 0.006, 6, 24), { y, rx: Math.PI / 2, color: look.trim, rough: 0.8, detail: 1 });
  // cargo pocket on the other leg
  const o = -side, O = o > 0 ? 'R' : 'L';
  P.add('thigh' + O, G.rbox(0.024, 0.11, 0.085, 0.01), { x: o * 0.079, y: -0.25, color: mix(pants, 0, 0.12), rough: 0.88, detail: 1 });
  P.add('thigh' + O, G.rbox(0.027, 0.03, 0.088, 0.008), { x: o * 0.08, y: -0.2, color: mix(pants, 0, 0.2), rough: 0.88, detail: 1 });
}

function elbowPads(P, look, g = 1) {
  for (const S of ['R', 'L']) P.add('fore' + S, G.rbox(0.062 * g, 0.07, 0.024, 0.01, 3), { y: -0.01, z: 0.044 * g, bend: -4, color: look.armor, rough: 0.45, metal: 0.15, detail: 0.2 });
}

function backpack(P, look, keys, w = 0.22, h = 0.28, d = 0.1, y = 1.32) {
  const z = torsoAt(keys, y).rzB + 0.04 + d / 2;
  P.add('chest', G.rbox(w, h, d, 0.025, 3), { y: y - BONE_Y.chest, z, color: look.trim, rough: 0.6, metal: 0.2, detail: 0.6 });
  return z + d / 2;
}

// ---- Designs -----------------------------------------------------------------------
const DESIGNS = {
  // Kestrel: rooftop runner. Hooded, respirator and goggles, light chest rig, grapple launcher.
  kestrel(P, look) {
    const B = { sh: 0.93, ch: 0.9, wa: 0.85, hi: 1.02, g: 0.9, bust: 1 };
    const { keys, pants } = base(P, look, B, { fingerless: true });
    const HO = head(P, look, { female: true, w: 0.95, jaw: 1.1, nose: 0.85, brow: 0.6, iris: 0x3a4a3a, hair: 0x14100c, lips: 0x8a5048 });
    P.add('head', skullShell(HO, 0.026, { top: 2.6, tilt: 0.2, keep: (d) => !(d.z < -0.2 && d.y > -0.85 && d.y < 0.56 && Math.abs(d.x) < 0.8) }), { color: look.suit, rough: 0.92, detail: 1 });
    P.add('head', skullShell(plain(HO), 0.01, { top: Math.PI, tilt: 0, keep: (d) => d.z < -0.12 && d.y < -0.16 }), { color: look.trim, rough: 0.45, metal: 0.3, detail: 0.2 });
    for (const s of [-1, 1]) {
      P.add('head', G.cyl(0.017, 0.019, 0.026, 14), { x: s * 0.05, y: 0.045, z: -0.075, rx: Math.PI / 2, ry: s * 0.7, order: 'YXZ', color: 0x2a2d33, rough: 0.6, metal: 0.4, detail: 0.3 });
      P.add('head', G.sph(0.019, 16, 12), { x: s * 0.03, y: 0.108, z: -0.088, sz: 0.45, color: 0x0b0d12, rough: 0.05, metal: 0.9, detail: 0 });
      P.add('head', G.tor(0.019, 0.0042, 8, 20), { x: s * 0.03, y: 0.108, z: -0.09, color: look.trim, rough: 0.4, metal: 0.5, detail: 0.1 });
    }
    P.add('head', G.box(0.012, 0.004, 0.004), { x: 0.052, y: 0.108, z: -0.088, glow: true, k: 1.4 });
    // scarf around the neck
    P.addSkinned(loft([{ y: 1.63, rx: 0.068, rzF: 0.064, rzB: 0.072, oz: 0.006 }, { y: 1.58, rx: 0.09, rzF: 0.08, rzB: 0.085 }, { y: 1.535, rx: 0.13, rzF: 0.095, rzB: 0.095 }], { seg: 24, steps: 3, noise: 0.05, seed: 3 }), NECK_W, { color: look.accent, rough: 0.95, detail: 1 });
    vest(P, look, B, keys, { top: 1.44, bottom: 1.17, thick: 0.01, plates: false, pouches: 3, shell: look.trim, pouch: look.armor });
    P.add('chest', G.box(0.006, 0.26, 0.006), { x: 0.02, y: 0.02, z: -(torsoAt(keys, 1.32).rzF + 0.002), color: 0x8a8f99, rough: 0.3, metal: 0.9, detail: 0 });
    belt(P, look, keys);
    thighRig(P, look, 1, pants);
    kneePads(P, look, B.g);
    // grapple launcher on the left forearm
    P.add('foreL', G.rbox(0.05, 0.15, 0.07, 0.012, 3), { x: -0.045, y: -0.13, color: look.armor, rough: 0.4, metal: 0.45, detail: 0.15 });
    P.add('foreL', G.cyl(0.016, 0.016, 0.12, 12), { x: -0.06, y: -0.22, z: -0.02, color: 0x16171b, rough: 0.3, metal: 0.9, detail: 0 });
    P.add('foreL', G.cyl(0.03, 0.03, 0.03, 18), { x: -0.075, y: -0.1, rz: Math.PI / 2, color: 0x2a2e36, rough: 0.35, metal: 0.8, detail: 0 });
    P.add('foreL', G.box(0.004, 0.11, 0.004), { x: -0.071, y: -0.14, z: -0.02, glow: true, k: 1.4 });
  },

  // Halden: riot-unit veteran. Full helmet with T visor, heavy plates, shield projector.
  halden(P, look) {
    const B = { sh: 1.1, ch: 1.12, wa: 1.1, hi: 1.05, g: 1.15, bust: 0 };
    const { keys } = base(P, look, B, {});
    const HO = head(P, look, { w: 1.06, jaw: 0.8, nose: 1.1, brow: 1.4 }, { face: false });
    P.add('head', skullShell(plain(HO), 0.026, { top: 2.35, tilt: 0.12 }), { color: look.armor, rough: 0.38, metal: 0.45, detail: 0.12 });
    P.add('head', skullShell(plain(HO), 0.034, { top: Math.PI, tilt: 0, keep: (d) => d.z < -0.33 && d.y < 0.42 && d.y > -0.96 }), { color: mix(look.armor, 0x000000, 0.35), rough: 0.42, metal: 0.4, detail: 0.15 });
    P.add('head', G.box(0.1, 0.013, 0.01), { y: 0.128, z: -0.13, bend: 4, glow: true, k: 1.6 });
    P.add('head', G.box(0.013, 0.055, 0.01), { y: 0.095, z: -0.132, glow: true, k: 1.6 });
    P.add('head', G.rbox(0.03, 0.03, 0.2, 0.01), { y: 0.225, z: 0.01, color: look.accent, rough: 0.5, metal: 0.4, detail: 0.2, deform: (v) => { v.y -= 1.6 * v.z * v.z; } });
    for (const s of [-1, 1]) P.add('head', G.cyl(0.036, 0.036, 0.03, 18), { x: s * 0.1, y: 0.1, rz: Math.PI / 2, color: look.trim, rough: 0.5, metal: 0.4, detail: 0.2 });
    // gorget
    P.addSkinned(loft([{ y: 1.64, r: 0.07, oz: 0.01 }, { y: 1.58, rx: 0.095, rz: 0.085 }, { y: 1.53, rx: 0.14, rz: 0.1 }], { seg: 24, steps: 2 }), NECK_W, { color: mix(look.armor, 0, 0.2), rough: 0.4, metal: 0.45, detail: 0.15 });
    vest(P, look, B, keys, { thick: 0.024, pouches: 4, plateW: 0.3, shell: mix(look.suit, look.armor, 0.3) });
    P.add('chest', G.rbox(0.4, 0.09, 0.09, 0.025), { y: -0.17, z: -(torsoAt(keys, 1.13).rzF + 0.03), color: look.accent, rough: 0.5, metal: 0.35, detail: 0.2, bend: 1.2 });
    belt(P, look, keys, { pouch: look.trim });
    kneePads(P, look, B.g);
    elbowPads(P, look, B.g);
    for (const s of [-1, 1]) {
      const S = s > 0 ? 'R' : 'L';
      // layered pauldrons
      P.add('arm' + S, G.sph(0.1, 22, 10, 0, 1.25), { x: s * 0.012, y: 0.025, sy: 0.75, sz: 1.08, rz: s * -0.28, color: look.armor, rough: 0.38, metal: 0.45, detail: 0.12 });
      P.add('arm' + S, G.sph(0.088, 22, 8, 0.9, 0.6), { x: s * 0.02, y: 0.0, sy: 0.9, rz: s * -0.28, color: mix(look.armor, 0, 0.25), rough: 0.4, metal: 0.45, detail: 0.12 });
      P.add('arm' + S, G.box(0.1, 0.008, 0.004), { x: s * 0.03, y: 0.05, z: -0.1, rz: s * -0.28, glow: true, k: 1 });
      P.add('fore' + S, G.cyl(0.056, 0.05, 0.15, 18), { y: -0.13, color: look.armor, rough: 0.4, metal: 0.4, detail: 0.15 });
      P.add('thigh' + S, G.rbox(0.11, 0.18, 0.03, 0.012, 3), { y: -0.17, z: -0.092, bend: 3, color: look.armor, rough: 0.42, metal: 0.4, detail: 0.15 });
      P.add('shin' + S, G.rbox(0.08, 0.22, 0.03, 0.012, 3), { y: -0.21, z: -0.06, bend: 4, color: look.armor, rough: 0.42, metal: 0.4, detail: 0.15 });
    }
    // shield projector on the back
    const bz = torsoAt(keys, 1.38).rzB + 0.06;
    P.add('chest', G.cyl(0.075, 0.075, 0.38, 18), { y: 0.1, z: bz + 0.04, rz: Math.PI / 2, color: look.trim, rough: 0.3, metal: 0.8, detail: 0.05 });
    P.add('chest', G.cyl(0.08, 0.08, 0.05, 18), { y: 0.1, z: bz + 0.04, rz: Math.PI / 2, glow: true, k: 1.6 });
    for (const s of [-1, 1]) P.add('chest', G.cyl(0.085, 0.085, 0.03, 18), { x: s * 0.17, y: 0.1, z: bz + 0.04, rz: Math.PI / 2, color: look.accent, rough: 0.5, metal: 0.4, detail: 0.1 });
  },

  // Vesna: phase-tech infiltrator. Sleek mirrored helmet, long coat, glowing seams.
  vesna(P, look) {
    const B = { sh: 0.9, ch: 0.88, wa: 0.83, hi: 1.0, g: 0.87, bust: 1 };
    const { keys } = base(P, look, B, { sleeve: look.suit });
    const HO = head(P, look, { female: true, w: 0.95 }, { face: false });
    P.add('head', skullShell(plain(HO), 0.02, { top: Math.PI, tilt: 0, keep: (d) => d.y > -0.8 || d.z > 0.1 }), { color: look.armor, rough: 0.22, metal: 0.55, detail: 0.05 });
    P.add('head', skullShell(plain(HO), 0.025, { top: Math.PI, tilt: 0, keep: (d) => d.z < -0.3 && d.y > -0.45 && d.y < 0.4 && Math.abs(d.x) < 0.86 }), { color: 0x06070b, rough: 0.04, metal: 0.95, detail: 0 });
    P.add('head', G.box(0.008, 0.1, 0.004), { y: 0.11, z: -0.122, glow: true, k: 1.6 });
    // high collar
    P.addSkinned(loft([{ y: 1.68, rx: 0.07, rzF: 0.066, rzB: 0.075, oz: 0.008 }, { y: 1.6, rx: 0.08, rz: 0.08 }, { y: 1.53, rx: 0.13, rz: 0.1 }], { seg: 24, steps: 2 }), NECK_W, { color: look.accent, rough: 0.8, detail: 1 });
    // long coat over the torso + tails
    const coat = keys.filter((k) => k.y <= 1.52 && k.y >= 0.96);
    P.addSkinned(loft(coat, { seg: 30, steps: 3, add: 0.014, noise: 0.008, seed: 5 }), TORSO_W, { color: look.accent, rough: 0.85, detail: 1 });
    const hz = torsoAt(keys, 0.97);
    for (const s of [-1, 1]) {
      P.add('hips', G.rbox(0.15, 0.5, 0.012, 0.005), { x: s * 0.085, y: -0.26, z: hz.rzB + 0.02, rx: 0.12, ry: s * 0.2, color: look.accent, rough: 0.85, detail: 1, deform: (v) => { v.z += 0.6 * v.x * v.x; } });
      P.add(s > 0 ? 'thighR' : 'thighL', G.rbox(0.11, 0.44, 0.012, 0.005), { x: s * 0.03, y: -0.2, z: -0.1, rx: -0.06, ry: s * -0.3, color: look.accent, rough: 0.85, detail: 1 });
    }
    belt(P, look, keys, { color: 0x101014, pouch: look.trim });
    P.add('hips', G.box(0.03, 0.03, 0.004), { y: 0.04, z: -(torsoAt(keys, 1.02).rzF + 0.02), glow: true, k: 1.5 });
    for (const S of ['R', 'L']) {
      const s = S === 'R' ? 1 : -1;
      P.add('arm' + S, G.sph(0.07, 18, 8, 0, 1.2), { x: s * 0.01, y: 0.03, sy: 0.7, rz: s * -0.3, color: look.armor, rough: 0.25, metal: 0.55, detail: 0.05 });
      P.add('fore' + S, G.box(0.004, 0.2, 0.004), { x: s * 0.043, y: -0.13, glow: true, k: 1.1 });
      P.add('shin' + S, G.box(0.004, 0.3, 0.004), { x: s * 0.05, y: -0.18, glow: true, k: 1 });
    }
    kneePads(P, look, B.g, look.armor);
  },

  // Orrin: signal hacker. Visible face, headset with tri-lens monocular, recon pack with antenna.
  orrin(P, look) {
    const B = { sh: 1.0, ch: 1.0, wa: 0.98, hi: 1.0, g: 1.0, bust: 0 };
    const { keys, pants } = base(P, look, B, {});
    const HO = head(P, look, { w: 1.02, jaw: 0.85, nose: 1.15, brow: 1.2, stubble: 0.55, stubbleColor: 0x1d1610, iris: 0x3a2614, hair: 0x15110d, lips: 0x7a4a40 });
    P.add('head', skullShell(HO, 0.007, { top: 1.3, tilt: 0.45 }), { color: 0x15110d, rough: 0.95, detail: 1 });
    P.add('head', G.tor(0.09, 0.006, 6, 24, Math.PI), { y: 0.11, z: 0.008, sy: 1.15, color: 0x15161a, rough: 0.5, metal: 0.3, detail: 0.1 });
    for (const s of [-1, 1]) P.add('head', G.cyl(0.033, 0.033, 0.026, 18), { x: s * 0.08, y: 0.1, z: 0.008, rz: Math.PI / 2, color: look.trim, rough: 0.5, metal: 0.3, detail: 0.2 });
    P.add('head', G.cyl(0.003, 0.003, 0.09, 6), { x: -0.075, y: 0.065, z: -0.05, rx: 1.0, ry: 0.35, color: 0x111111, rough: 0.5, detail: 0 });
    P.add('head', G.sph(0.007, 8, 6), { x: -0.045, y: 0.04, z: -0.092, color: 0x111111, rough: 0.6, detail: 0 });
    // tri-lens monocular over the right eye
    P.add('head', G.rbox(0.012, 0.012, 0.07, 0.004), { x: 0.075, y: 0.115, z: -0.04, color: look.trim, rough: 0.4, metal: 0.5, detail: 0.1 });
    P.add('head', G.cyl(0.024, 0.024, 0.03, 18), { x: 0.03, y: 0.11, z: -0.098, rx: Math.PI / 2, color: look.armor, rough: 0.35, metal: 0.5, detail: 0.1 });
    for (const [x, y] of [[0.022, 0.117], [0.038, 0.117], [0.03, 0.102]]) P.add('head', G.cyl(0.006, 0.006, 0.004, 10), { x, y, z: -0.114, rx: Math.PI / 2, glow: true, k: 1.8 });
    // hood down + hoodie
    P.addSkinned(loft([{ y: 1.6, rx: 0.08, rzF: 0.062, rzB: 0.11, oz: 0.03 }, { y: 1.545, rx: 0.13, rzF: 0.085, rzB: 0.13, oz: 0.02 }, { y: 1.5, rx: 0.16, rzF: 0.09, rzB: 0.12 }], { seg: 24, steps: 3, noise: 0.03, seed: 8 }), NECK_W, { color: look.suit, rough: 0.92, detail: 1 });
    vest(P, look, B, keys, { thick: 0.014, pouches: 2, shell: look.armor, plate: mix(look.armor, 0, 0.2) });
    belt(P, look, keys);
    thighRig(P, look, -1, pants);
    kneePads(P, look, 1, look.trim);
    const bz = backpack(P, look, keys, 0.24, 0.3, 0.1);
    P.add('chest', G.cyl(0.006, 0.006, 0.5, 6), { x: 0.09, y: 0.36, z: bz - 0.03, color: look.trim, rough: 0.4, metal: 0.8, detail: 0 });
    P.add('chest', G.sph(0.014, 10, 8), { x: 0.09, y: 0.61, z: bz - 0.03, glow: true, k: 2 });
    P.add('chest', G.cyl(0.12, 0.04, 0.04, 20), { x: -0.06, y: 0.16, z: bz + 0.02, rx: Math.PI / 2 - 0.3, color: look.accent, rough: 0.4, metal: 0.6, detail: 0.1 });
  },

  // Wren: trauma surgeon. Visible face, hair bun, tinted visor glasses, medic vest, drone rig.
  wren(P, look) {
    const B = { sh: 0.9, ch: 0.9, wa: 0.85, hi: 1.02, g: 0.9, bust: 1 };
    const skin = new THREE.Color(look.skin);
    const { keys, pants } = base(P, look, B, { fingerless: true, armColor: (v, c) => (v.y < 1.13 ? skin : v.y < 1.165 ? new THREE.Color(look.suit).multiplyScalar(0.8) : c) });
    const hair = mix(look.accent, 0x1a0c14, 0.45);
    const HO = head(P, look, { female: true, w: 0.94, jaw: 1.15, nose: 0.8, brow: 0.5, iris: 0x3a5a3a, hair, lips: 0x9a5a58 });
    P.add('head', skullShell(HO, 0.008, { top: 1.5, tilt: 0.55 }), { color: hair, rough: 0.85, detail: 1 });
    P.add('head', G.sph(0.042, 14, 12), { y: 0.16, z: 0.1, color: hair, rough: 0.85, detail: 1 });
    P.add('head', G.cap(0.02, 0.1, 10), { y: 0.08, z: 0.13, rx: 0.35, color: hair, rough: 0.85, detail: 1 });
    P.add('head', skullShell(plain(HO), 0.016, { top: Math.PI, tilt: 0, keep: (d) => d.z < -0.5 && Math.abs(d.y - 0.08) < 0.1 && Math.abs(d.x) < 0.7 }), { color: 0x101a22, rough: 0.05, metal: 0.85, detail: 0 });
    P.add('head', G.box(0.09, 0.004, 0.004), { y: 0.122, z: -0.104, bend: 5, glow: true, k: 1.2 });
    P.add('head', G.cyl(0.012, 0.012, 0.012, 12), { x: 0.074, y: 0.1, rz: Math.PI / 2, color: 0x1a1a1e, rough: 0.4, metal: 0.4, detail: 0 });
    vest(P, look, B, keys, { thick: 0.012, pouches: 2, shell: look.armor, plate: mix(look.armor, 0xffffff, 0.2), pouch: look.accent });
    const f = torsoAt(keys, 1.38);
    P.add('chest', G.box(0.06, 0.016, 0.004), { y: 0.08, z: -(f.rzF + 0.058), glow: true, k: 1.6 });
    P.add('chest', G.box(0.016, 0.06, 0.004), { y: 0.08, z: -(f.rzF + 0.058), glow: true, k: 1.6 });
    belt(P, look, keys, { pouch: look.accent });
    thighRig(P, look, 1, pants);
    kneePads(P, look, B.g, look.armor);
    const bz = backpack(P, look, keys, 0.22, 0.14, 0.09, 1.45);
    for (const s of [-1, 1]) {
      P.add('chest', G.cyl(0.05, 0.05, 0.014, 18), { x: s * 0.19, y: 0.19, z: bz - 0.04, color: look.trim, rough: 0.4, metal: 0.5, detail: 0 });
      P.add('chest', G.tor(0.05, 0.004, 6, 24), { x: s * 0.19, y: 0.19, z: bz - 0.04, rx: Math.PI / 2, glow: true, k: 1.3 });
    }
  },

  // Torq: grid engineer. Gas-mask helmet with round lenses, hazard apron, capacitor packs, exhausts.
  torq(P, look) {
    const B = { sh: 1.12, ch: 1.15, wa: 1.15, hi: 1.06, g: 1.18, bust: 0 };
    const { keys } = base(P, look, B, {});
    const HO = head(P, look, { w: 1.06 }, { face: false });
    P.add('head', skullShell(plain(HO), 0.022, { top: 2.25, tilt: 0.15 }), { color: look.trim, rough: 0.5, metal: 0.4, detail: 0.2 });
    P.add('head', skullShell(plain(HO), 0.03, { top: Math.PI, tilt: 0, keep: (d) => d.z < -0.15 && d.y < 0.42 && d.y > -1 }), { color: 0x1d1d20, rough: 0.7, metal: 0.05, detail: 0.45 });
    for (const s of [-1, 1]) {
      P.add('head', G.cyl(0.024, 0.024, 0.02, 20), { x: s * 0.034, y: 0.112, z: -0.122, rx: Math.PI / 2, color: 0x0a0b0e, rough: 0.05, metal: 0.9, detail: 0 });
      P.add('head', G.tor(0.024, 0.0035, 6, 24), { x: s * 0.034, y: 0.112, z: -0.133, glow: true, k: 1.3 });
      P.add('head', G.tor(0.07, 0.008, 6, 16, Math.PI * 0.8), { x: s * 0.06, y: 0.02, z: -0.02, ry: Math.PI / 2, rz: s * 0.4, color: 0x222226, rough: 0.7, detail: 0.6 });
    }
    P.add('head', G.cyl(0.03, 0.026, 0.05, 18), { y: 0.03, z: -0.13, rx: Math.PI / 2 - 0.4, color: look.accent, rough: 0.5, metal: 0.3, detail: 0.3 });
    P.add('head', G.cyl(0.031, 0.031, 0.008, 18), { y: 0.022, z: -0.152, rx: Math.PI / 2 - 0.4, color: 0x18181a, rough: 0.6, metal: 0.4, detail: 0 });
    vest(P, look, B, keys, { thick: 0.022, pouches: 0, plateW: 0.32, shell: mix(look.suit, look.armor, 0.5), plate: look.armor });
    // hazard apron
    P.add('spine', G.rbox(0.3, 0.2, 0.014, 0.006), { y: 0.06, z: -(torsoAt(keys, 1.14).rzF + 0.03), bend: 1.4, color: look.accent, rough: 0.65, detail: 0.7 });
    const f = torsoAt(keys, 1.3);
    for (let i = 0; i < 3; i++) {
      P.add('chest', G.cyl(0.026, 0.026, 0.11, 14), { x: -0.08 + i * 0.08, y: 0.0, z: -(f.rzF + 0.08), color: look.accent, rough: 0.4, metal: 0.6, detail: 0.1 });
      P.add('chest', G.cyl(0.027, 0.027, 0.016, 14), { x: -0.08 + i * 0.08, y: 0.045, z: -(f.rzF + 0.08), glow: true, k: 1.5 });
    }
    belt(P, look, keys, { pouch: look.trim });
    kneePads(P, look, B.g);
    elbowPads(P, look, B.g);
    for (const S of ['R', 'L']) {
      const s = S === 'R' ? 1 : -1;
      P.add('arm' + S, G.sph(0.095, 20, 8, 0, 1.2), { x: s * 0.012, y: 0.025, sy: 0.75, rz: s * -0.3, color: look.armor, rough: 0.45, metal: 0.4, detail: 0.15 });
      P.add('fore' + S, G.rbox(0.11, 0.15, 0.11, 0.03, 3), { y: -0.13, color: look.trim, rough: 0.5, metal: 0.4, detail: 0.2 });
    }
    const bz = backpack(P, look, keys, 0.3, 0.32, 0.12);
    for (const s of [-1, 1]) {
      P.add('chest', G.cyl(0.032, 0.042, 0.3, 14), { x: s * 0.1, y: 0.28, z: bz - 0.05, color: 0x26262a, rough: 0.5, metal: 0.7, detail: 0.1 });
      P.add('chest', G.cyl(0.03, 0.03, 0.01, 14), { x: s * 0.1, y: 0.43, z: bz - 0.05, glow: true, k: 1.2 });
    }
  },
};

const geoCache = new Map();
export function buildGeometries(design, look) {
  const key = design + JSON.stringify(look);
  if (geoCache.has(key)) return geoCache.get(key);
  // The head sits a little lower on the neck pivot than the raw bone height suggests.
  const P = new PartBuilder(BI, REST, { head: new THREE.Vector3(0, -0.05, 0.004) });
  (DESIGNS[design] || DESIGNS.kestrel)(P, look);
  const res = { body: mergeAll(P.body), glow: mergeAll(P.glow) };
  geoCache.set(key, res);
  return res;
}
