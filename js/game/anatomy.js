// Procedural anatomy toolkit: smooth lofted bodies with blended skin weights, sculpted heads,
// gloved hands with fingers, boots and gear helpers. Shared by third-person agents and
// first-person arms. Everything is built in the rest pose (arms down, facing -Z), in meters.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const gauss = (d2, s2) => Math.exp(-d2 / s2);
const cr = (p0, p1, p2, p3, t) => { const t2 = t * t, t3 = t2 * t; return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3); };
const spow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);

export const G = {
  rbox: (w, h, d, r = 0.01, s = 2) => new RoundedBoxGeometry(w, h, d, s, Math.max(0.0005, Math.min(r, w / 2.05, h / 2.05, d / 2.05))),
  box: (w, h, d) => new THREE.BoxGeometry(w, h, d),
  cap: (r, len, seg = 10) => new THREE.CapsuleGeometry(r, len, 4, seg),
  sph: (r, w = 16, h = 12, ts = 0, tl = Math.PI) => new THREE.SphereGeometry(r, w, h, 0, Math.PI * 2, ts, tl),
  cyl: (rt, rb, h, s = 14, open = false) => new THREE.CylinderGeometry(rt, rb, h, s, 1, open),
  tor: (r, t, rs = 8, ts = 24, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, rs, ts, arc),
};

// ---- Lofts ---------------------------------------------------------------------
// keys: rings from top to bottom: { y, r | rx/rz | rxO/rxI (outer/inner) | rzF/rzB (front/back), ox, oz, sq }
function normKey(k, side) {
  const rx = k.rx ?? k.r ?? 0.05, rz = k.rz ?? k.r ?? rx;
  const out = k.rxO ?? rx, inn = k.rxI ?? rx;
  return {
    y: k.y,
    rxR: side < 0 ? inn : out, rxL: side < 0 ? out : inn,
    rzF: k.rzF ?? rz, rzB: k.rzB ?? rz,
    ox: (k.ox ?? 0) * (side < 0 ? -1 : 1), oz: k.oz ?? 0, sq: k.sq ?? 2,
  };
}

export function loft(keys, { seg = 18, steps = 3, cx = 0, cz = 0, side = 1, capTop = true, capBottom = true, noise = 0, seed = 1, folds = null, scale = 1, add = 0 } = {}) {
  const K = keys.map((k) => normKey(k, side));
  const F = ['y', 'rxR', 'rxL', 'rzF', 'rzB', 'ox', 'oz', 'sq'];
  const rings = [];
  for (let i = 0; i < K.length - 1; i++) {
    const k0 = K[Math.max(0, i - 1)], k1 = K[i], k2 = K[i + 1], k3 = K[Math.min(K.length - 1, i + 2)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps, r = {};
      for (const f of F) r[f] = s === 0 ? k1[f] : cr(k0[f], k1[f], k2[f], k3[f], t);
      rings.push(r);
    }
  }
  rings.push({ ...K[K.length - 1] });
  const pos = [], uv = [], idx = [];
  const cols = seg + 1;
  let v = 0;
  for (let ri = 0; ri < rings.length; ri++) {
    const R = rings[ri];
    if (ri > 0) v += Math.hypot(rings[ri - 1].y - R.y, (rings[ri - 1].rxR - R.rxR) * 0.5);
    let u = 0, px = 0, pz = 0;
    for (let c = 0; c < cols; c++) {
      const a = Math.PI / 2 + (c / seg) * Math.PI * 2; // seam at the back (+Z)
      const ca = Math.cos(a), sa = Math.sin(a);
      const e = 2 / R.sq;
      let f = 1;
      if (noise) f += noise * (Math.sin(a * 3 + R.y * 23 + seed) * 0.5 + Math.sin(a * 5 - R.y * 41 + seed * 2.3) * 0.3 + Math.sin(a * 2 + R.y * 13 + seed * 0.7) * 0.2);
      if (folds) for (const fd of folds) {
        const d = Math.abs(R.y - fd.y);
        if (d < fd.w) f += fd.amp * (1 - d / fd.w) * (0.5 + 0.5 * Math.sin(R.y * fd.freq + 0.8 * Math.sin(a * 2 + seed)));
      }
      const rx = Math.max(0.002, (ca >= 0 ? R.rxR : R.rxL) * scale + add) * f;
      const rz = Math.max(0.002, (sa >= 0 ? R.rzB : R.rzF) * scale + add) * f;
      const x = cx + R.ox + rx * spow(ca, e), z = cz + R.oz + rz * spow(sa, e);
      if (c > 0) u += Math.hypot(x - px, z - pz);
      px = x; pz = z;
      pos.push(x, R.y, z); uv.push(u, v);
    }
  }
  for (let ri = 0; ri < rings.length - 1; ri++) for (let c = 0; c < seg; c++) {
    const a = ri * cols + c, b = a + cols;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const cap = (ri, top) => {
    const R = rings[ri];
    const center = pos.length / 3;
    pos.push(cx + R.ox, R.y + (top ? 0.004 : -0.004), cz + R.oz); uv.push(0, 0);
    for (let c = 0; c < seg; c++) {
      const a = ri * cols + c;
      if (top) idx.push(center, a + 1, a); else idx.push(center, a, a + 1);
    }
  };
  if (capTop) cap(0, true);
  if (capBottom) cap(rings.length - 1, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // weld normals across the UV seam
  const n = g.attributes.normal;
  for (let ri = 0; ri < rings.length; ri++) {
    const a = ri * cols, b = ri * cols + seg;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
  g.userData.meterUV = true;
  return g;
}

// Skin weights from joint heights along a vertical chain (rest pose).
// joints (top→bottom): [{ y, a: boneAbove, b: boneBelow, w: blend half-width }]
export function chainWeights(BI, joints) {
  return (x, y) => {
    for (const j of joints) {
      if (y > j.y + j.w) return [[BI[j.a], 1]];
      if (y >= j.y - j.w) { const t = smooth(j.y + j.w, j.y - j.w, y); return [[BI[j.a], 1 - t], [BI[j.b], t]]; }
    }
    return [[BI[joints[joints.length - 1].b], 1]];
  };
}

// ---- Part builder ----------------------------------------------------------------
const _v = new THREE.Vector3(), _n = new THREE.Vector3();
function boxUV(g) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (ax >= ay && ax >= az) { uv[i * 2] = z; uv[i * 2 + 1] = y; } else if (ay >= az) { uv[i * 2] = x; uv[i * 2 + 1] = z; } else { uv[i * 2] = x; uv[i * 2 + 1] = y; }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

export class PartBuilder {
  // BI: bone name → index; REST: bone index → rest world position. Pass nulls for unskinned use.
  constructor(BI = null, REST = null, offsets = {}) { this.BI = BI; this.REST = REST; this.offsets = offsets; this.body = []; this.glow = []; }

  // Rigid part in bone-local coordinates. o: x,y,z, rx,ry,rz, sx,sy,sz, color, rough, metal, detail,
  // glow (emissive strip, k = brightness), bend (wrap around the body), deform(v) (local vertex hook).
  add(bone, geo, o = {}) {
    let g = geo.index ? geo.clone() : geo.clone();
    if (o.deform || o.bend) {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        _v.fromBufferAttribute(p, i);
        if (o.bend) _v.z += o.bend * _v.x * _v.x;
        if (o.deform) o.deform(_v);
        p.setXYZ(i, _v.x, _v.y, _v.z);
      }
      g.computeVertexNormals();
    }
    const base = this.REST && bone ? this.REST[this.BI[bone]].clone() : new THREE.Vector3();
    if (bone && this.offsets[bone]) base.add(this.offsets[bone]);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(o.x || 0, o.y || 0, o.z || 0).add(base),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx || 0, o.ry || 0, o.rz || 0, o.order || 'XYZ')),
      new THREE.Vector3(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1),
    );
    g.applyMatrix4(m);
    const bi = this.BI && bone ? this.BI[bone] : 0;
    this.push(g, () => [[bi, 1]], o);
  }

  // Geometry already in model rest space with a weight function (x,y,z) → [[bone, w], ...].
  addSkinned(geo, weightFn, o = {}) { this.push(geo, weightFn, o); }

  push(g, weightFn, o) {
    for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(key)) g.deleteAttribute(key);
    if (!o.keepColor && g.attributes.color) g.deleteAttribute('color');
    if (!g.index) { const n = g.attributes.position.count; g.setIndex([...Array(n).keys()]); }
    if (!g.userData.meterUV || !g.attributes.uv) boxUV(g);
    const p = g.attributes.position, n = p.count;
    const c = new THREE.Color(o.color ?? 0x333333);
    if (!g.attributes.color) {
      const col = new Float32Array(n * 3);
      const k = o.k ?? 1;
      for (let i = 0; i < n; i++) {
        if (o.glow) col.set([k, k, k], i * 3);
        else if (o.colorFn) { _v.fromBufferAttribute(p, i); const cc = o.colorFn(_v, c); col.set([cc.r, cc.g, cc.b], i * 3); }
        else col.set([c.r, c.g, c.b], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    if (!o.glow) {
      const rmd = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) rmd.set([o.rough ?? 0.6, o.metal ?? 0.05, o.detail ?? 0.6], i * 3);
      g.setAttribute('rmd', new THREE.BufferAttribute(rmd, 3));
    }
    if (this.BI) {
      const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const w = weightFn(p.getX(i), p.getY(i), p.getZ(i));
        for (let j = 0; j < Math.min(4, w.length); j++) { si[i * 4 + j] = w[j][0]; sw[i * 4 + j] = w[j][1]; }
      }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    }
    (o.glow ? this.glow : this.body).push(g);
  }
}

// ---- Head ------------------------------------------------------------------------
// Sculpted head in head-bone space (origin at the top of the neck; center ~0.1 m above).
// opts: { w (width), jaw, nose, brow, lips (hex), stubble (0..1), stubbleColor, skin (hex), female }
const HEAD_C = new THREE.Vector3(0, 0.1, 0);
function headShape(dx, dy, dz, o) {
  const fz = -dz; // forward component
  const W = (o.w ?? 1) * 1.04, female = o.female ? 1 : 0;
  let x = dx * 0.072 * W, y = dy * 0.113, z = dz * (dz > 0 ? 0.1 : 0.093);
  // jaw and chin taper
  const jawT = smooth(-0.1, -0.95, dy);
  x *= 1 - (0.22 + 0.08 * female) * jawT * (o.jaw ?? 1) * (0.6 + 0.4 * smooth(0, 0.8, fz));
  if (dz > 0) z *= 1 - 0.5 * smooth(-0.2, -0.9, dy); // back of jaw meets the neck
  if (dy < -0.7) y *= 1 - 0.12 * smooth(-0.7, -1, dy) * smooth(0, 0.6, fz);
  // temples
  x *= 1 - 0.05 * gauss((dy - 0.3) ** 2, 0.05) * smooth(0, 0.7, fz);
  if (o.plain) return [x, y + HEAD_C.y, z];
  const F = smooth(0.45, 0.9, fz);
  // eye sockets
  for (const s of [-1, 1]) z += 0.011 * gauss((dx - s * 0.36) ** 2 + ((dy - 0.07) ** 2) * 1.6, 0.012) * F;
  // brow ridge
  z -= (0.006 + 0.002 * (o.brow ?? 1)) * gauss((dy - 0.21) ** 2, 0.004) * smooth(0.62, 0.15, Math.abs(dx)) * F;
  // nose: bridge, tip, wings
  const nose = o.nose ?? 1;
  const bridge = gauss(dx * dx, 0.0035) * smooth(0.2, 0.06, dy) * smooth(-0.34, -0.12, dy);
  z -= (0.01 + 0.014 * smooth(0.12, -0.26, dy)) * bridge * F * nose;
  z -= 0.009 * gauss(dx * dx + (dy + 0.27) ** 2, 0.006) * F * nose;
  z -= 0.004 * gauss((Math.abs(dx) - 0.11) ** 2 + (dy + 0.31) ** 2, 0.003) * F;
  // cheekbones
  const ck = gauss((Math.abs(dx) - 0.5) ** 2 + (dy + 0.04) ** 2, 0.02) * smooth(0.2, 0.6, fz);
  x *= 1 + 0.045 * ck; z -= 0.004 * ck;
  // lips and mouth line
  const mouthW = smooth(0.3, 0.08, Math.abs(dx));
  z -= 0.0045 * gauss((dy + 0.45) ** 2, 0.0015) * mouthW * F;
  z += 0.0032 * gauss((dy + 0.505) ** 2, 0.0005) * mouthW * F;
  z -= 0.004 * gauss((dy + 0.56) ** 2, 0.0015) * mouthW * F;
  // chin
  z -= (0.007 - 0.002 * female) * gauss(dx * dx * 1.5 + (dy + 0.82) ** 2, 0.02) * smooth(0.2, 0.7, fz);
  return [x, y + HEAD_C.y, z];
}

export function headGeometry(o = {}) {
  const g = new THREE.SphereGeometry(1, 44, 34);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const skin = new THREE.Color(o.skin ?? 0x9a7460);
  const lips = new THREE.Color(o.lips ?? 0x8a4a46);
  const blush = skin.clone().lerp(new THREE.Color(0xb05048), 0.22);
  const stub = new THREE.Color(o.stubbleColor ?? 0x2a2018);
  const tmp = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const dx = p.getX(i), dy = p.getY(i), dz = p.getZ(i);
    const [x, y, z] = headShape(dx, dy, dz, o);
    p.setXYZ(i, x, y, z);
    const fz = -dz;
    tmp.copy(skin);
    const F = smooth(0.4, 0.9, fz);
    tmp.lerp(blush, (gauss((Math.abs(dx) - 0.45) ** 2 + (dy + 0.15) ** 2, 0.03) * 0.8 + gauss(dx * dx + (dy + 0.27) ** 2, 0.01) * 0.5) * F);
    tmp.lerp(lips, gauss((dy + 0.5) ** 2, 0.004) * smooth(0.27, 0.12, Math.abs(dx)) * F);
    for (const s of [-1, 1]) tmp.multiplyScalar(1 - 0.18 * gauss((dx - s * 0.36) ** 2 + (dy - 0.07) ** 2, 0.015) * F);
    if (o.stubble) tmp.lerp(stub, o.stubble * smooth(-0.3, -0.6, dy) * smooth(-0.2, 0.3, fz) * (1 - gauss((dy + 0.5) ** 2, 0.003) * smooth(0.27, 0.1, Math.abs(dx))));
    tmp.multiplyScalar(0.92 + 0.08 * smooth(-1, 0.4, dy)); // a little darker under the jaw
    col.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// Hair cap / hood shells that follow the skull: the head sphere pushed out by `off`.
export function skullShell(o = {}, off = 0.006, { top = 1.3, tilt = 0.35, keep = null } = {}) {
  const g = new THREE.SphereGeometry(1, 36, 24, 0, Math.PI * 2, 0, top);
  g.rotateX(tilt);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    _n.fromBufferAttribute(p, i).normalize();
    const [x, y, z] = headShape(_n.x, _n.y, _n.z, o);
    _v.set(x, y - HEAD_C.y, z);
    const l = _v.length();
    _v.multiplyScalar((l + off) / l);
    p.setXYZ(i, _v.x, _v.y + HEAD_C.y, _v.z);
  }
  let out = g;
  if (keep) {
    // drop triangles whose direction fails keep(dir): used to cut a face opening for hoods
    const ng = g.toNonIndexed(), np = ng.attributes.position, keepPos = [];
    const a = new THREE.Vector3();
    for (let t = 0; t < np.count; t += 3) {
      a.set(0, 0, 0);
      for (let k = 0; k < 3; k++) a.add(_v.fromBufferAttribute(np, t + k));
      a.multiplyScalar(1 / 3).sub(HEAD_C).normalize();
      if (keep(a)) for (let k = 0; k < 3; k++) keepPos.push(np.getX(t + k), np.getY(t + k), np.getZ(t + k));
    }
    out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(keepPos, 3));
  }
  out.computeVertexNormals();
  return out;
}

// Face details: eyes (with iris/pupil), lids, brows, ears.
export function addFace(P, bone, o) {
  const iris = new THREE.Color(o.iris ?? 0x3a2a1a), sclera = new THREE.Color(0xd9d3c8), pupil = new THREE.Color(0x050505);
  const W = o.w ?? 1;
  for (const s of [-1, 1]) {
    const ex = s * 0.0265 * W, ey = 0.108, ez = -0.0715;
    const eye = G.sph(0.0118, 18, 14);
    const c = new Float32Array(eye.attributes.position.count * 3);
    const ep = eye.attributes.position;
    for (let i = 0; i < ep.count; i++) {
      const f = -ep.getZ(i) / 0.0118;
      const cc = f > 0.93 ? pupil : f > 0.8 ? iris : sclera;
      c.set([cc.r, cc.g, cc.b], i * 3);
    }
    eye.setAttribute('color', new THREE.BufferAttribute(c, 3));
    P.add(bone, eye, { x: ex, y: ey, z: ez, ry: s * 0.08, keepColor: true, rough: 0.12, metal: 0, detail: 0 });
    // upper lid
    P.add(bone, G.sph(0.0128, 16, 6, 0, 1.15), { x: ex, y: ey + 0.0006, z: ez, rx: -0.95, color: o.skin, rough: 0.55, detail: 0.05 });
    // lower lid
    P.add(bone, G.sph(0.0124, 16, 4, Math.PI - 0.8, 0.8), { x: ex, y: ey, z: ez - 0.0004, rx: 0.7, color: o.skin, rough: 0.55, detail: 0.05 });
    // brow
    if (o.brows !== false) P.add(bone, G.rbox(0.03, 0.0055, 0.008, 0.0025), { x: s * 0.03 * W, y: 0.131, z: -0.0855, rz: s * -0.12, ry: s * 0.22, color: o.hair ?? 0x1a1410, rough: 0.9, detail: 1 });
    // ear
    const ear = G.sph(0.03, 12, 10);
    P.add(bone, ear, { x: s * 0.071 * W, y: 0.097, z: 0.012, sx: 0.32, sy: 1, sz: 0.62, ry: s * 0.25, color: o.skin, rough: 0.55, detail: 0.05 });
  }
}

// ---- Hands -----------------------------------------------------------------------
// Gloved hand in hand-bone space: wrist at origin, fingers toward -Y, palm facing -X·side
// (toward the body). grip: 0 open .. 1 closed around a handle.
export function handParts(side = 1, grip = 1) {
  const parts = []; // { geo, glove|plate|skin }
  const S = side;
  const push = (geo, kind, m) => { geo.applyMatrix4(m); parts.push({ geo, kind }); };
  const M = (x, y, z, q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1)) => new THREE.Matrix4().compose(new THREE.Vector3(x * S, y, z), q, s);
  // palm (tapered rounded box)
  const palm = G.rbox(0.03, 0.088, 0.082, 0.012, 3);
  const pp = palm.attributes.position;
  for (let i = 0; i < pp.count; i++) { const y = pp.getY(i); pp.setZ(i, pp.getZ(i) * (1 - 0.12 * smooth(-0.044, 0.044, y))); }
  palm.computeVertexNormals();
  push(palm, 'glove', M(0.002, -0.05, 0));
  // knuckle plate and back-of-hand padding
  push(G.rbox(0.01, 0.024, 0.074, 0.004), 'plate', M(0.017, -0.082, 0));
  push(G.rbox(0.008, 0.04, 0.05, 0.004), 'plate', M(0.017, -0.045, 0.004));
  // fingers: index (front, -Z) to pinky
  const fingers = [
    { z: -0.029, len: [0.043, 0.027, 0.021], r: 0.0098 },
    { z: -0.0095, len: [0.046, 0.03, 0.022], r: 0.01 },
    { z: 0.0095, len: [0.043, 0.028, 0.021], r: 0.0096 },
    { z: 0.028, len: [0.034, 0.022, 0.018], r: 0.0086 },
  ];
  const curl = [0.25 + 1.15 * grip, 0.3 + 1.35 * grip, 0.2 + 0.8 * grip];
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (const f of fingers) {
    const p = new THREE.Vector3(-0.002 * S, -0.092, f.z);
    let phi = 0;
    for (let k = 0; k < 3; k++) {
      phi -= curl[k];
      const d = new THREE.Vector3(Math.sin(phi) * S, -Math.cos(phi), f.z * -0.08 * k);
      d.normalize();
      const L = f.len[k], r = f.r * (1 - k * 0.1);
      const geo = G.cap(r, Math.max(0.001, L - r), 8);
      const q = new THREE.Quaternion().setFromUnitVectors(yAxis, d);
      const mid = p.clone().addScaledVector(d, L / 2);
      geo.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
      parts.push({ geo, kind: k === 0 ? 'glove' : 'finger' });
      p.addScaledVector(d, L);
    }
  }
  // thumb
  {
    const p = new THREE.Vector3(-0.012 * S, -0.028, -0.036);
    const dirs = grip > 0.5
      ? [[-0.55, -0.45, -0.7], [-0.75, -0.35, -0.25], [-0.6, -0.55, 0.15]]
      : [[-0.4, -0.5, -0.75], [-0.35, -0.75, -0.5], [-0.25, -0.9, -0.3]];
    const lens = [0.036, 0.029, 0.023];
    for (let k = 0; k < 3; k++) {
      const d = new THREE.Vector3(dirs[k][0] * S, dirs[k][1], dirs[k][2]).normalize();
      const r = 0.0115 - k * 0.0012;
      const geo = G.cap(r, Math.max(0.001, lens[k] - r), 8);
      geo.applyMatrix4(new THREE.Matrix4().compose(p.clone().addScaledVector(d, lens[k] / 2), new THREE.Quaternion().setFromUnitVectors(yAxis, d), new THREE.Vector3(1, 1, 1)));
      parts.push({ geo, kind: k === 0 ? 'glove' : 'finger' });
      p.addScaledVector(d, lens[k]);
    }
  }
  // cuff
  push(G.cyl(0.034, 0.031, 0.04, 16), 'glove', M(0, 0.006, 0));
  return parts;
}

export function addHand(P, bone, side, look, grip = 1, { fingerless = false } = {}) {
  for (const { geo, kind } of handParts(side, grip)) {
    if (kind === 'plate') P.add(bone, geo, { color: look.armor, rough: 0.4, metal: 0.35, detail: 0.15 });
    else if (kind === 'finger' && fingerless) P.add(bone, geo, { color: look.skin, rough: 0.5, detail: 0.05 });
    else P.add(bone, geo, { color: look.glove ?? look.trim, rough: 0.62, metal: 0.05, detail: 0.45 });
  }
}

// ---- Boots -----------------------------------------------------------------------
// Foot-bone space: ankle at origin, sole at y ≈ -0.062, toes toward -Z.
export function addBoot(P, bone, look, { heavy = false } = {}) {
  const W = heavy ? 1.1 : 1;
  const upper = look.boot ?? look.trim;
  P.add(bone, G.rbox(0.1 * W, 0.09, 0.26, 0.035, 3), {
    y: -0.018, z: -0.05, color: upper, rough: 0.55, metal: 0.05, detail: 0.5,
    deform: (v) => { const t = smooth(-0.02, -0.13, v.z); v.y -= t * (v.y + 0.045) * 0.55; v.x *= 1 - 0.18 * t; },
  });
  P.add(bone, G.rbox(0.108 * W, 0.026, 0.278, 0.01, 2), { y: -0.05, z: -0.052, color: 0x141416, rough: 0.92, detail: 0.3 });
  P.add(bone, G.rbox(0.09 * W, 0.04, 0.07, 0.015), { y: -0.04, z: -0.165, color: look.armor, rough: 0.5, metal: 0.2, detail: 0.2, deform: (v) => { v.y -= smooth(0, -0.035, v.z) * 0.012; } });
  P.add(bone, G.rbox(0.1 * W, 0.03, 0.06, 0.012), { y: -0.04, z: 0.055, color: 0x141416, rough: 0.9, detail: 0.3 });
  // tongue + laces
  P.add(bone, G.rbox(0.05, 0.012, 0.11, 0.005), { y: 0.03, z: -0.06, rx: -0.5, color: upper, rough: 0.7, detail: 0.6 });
  for (let i = 0; i < 4; i++) P.add(bone, G.box(0.056, 0.004, 0.006), { y: 0.044 - i * 0.012, z: -0.035 - i * 0.021, rx: -0.5, color: 0x0c0c0e, rough: 0.9, detail: 0.8 });
  // shaft and strap
  P.add(bone, G.cyl(0.046 * W, 0.05 * W, 0.12, 16), { y: 0.045, z: 0.005, color: upper, rough: 0.6, detail: 0.5 });
  P.add(bone, G.cyl(0.052 * W, 0.052 * W, 0.018, 16), { y: 0.07, z: 0.005, color: look.trim, rough: 0.5, metal: 0.1, detail: 0.6 });
  P.add(bone, G.rbox(0.02, 0.022, 0.008, 0.002), { x: 0.045 * W, y: 0.07, z: -0.01, color: 0x8a8f99, rough: 0.3, metal: 0.9, detail: 0 });
}

// ---- First-person arms ---------------------------------------------------------------
// Returns { group, left, right, glowMat } like the old viewmodel arms. Geometry uses the
// Place an arm (wrist at origin, elbow along +Y) by elbow direction and back-of-hand direction.
function orientArm(obj, elbow, back, wrist) {
  const Y = new THREE.Vector3(...elbow).normalize();
  const X = new THREE.Vector3(...back); X.addScaledVector(Y, -X.dot(Y)).normalize();
  const Z = new THREE.Vector3().crossVectors(X, Y);
  obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  obj.position.set(...wrist);
}

// shared agent material (vertex colors + per-vertex roughness/metalness/detail).
export function buildFPArms(look, material) {
  const group = new THREE.Group();
  const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3ee0ff).multiplyScalar(1.6), vertexColors: true });
  const make = (side) => {
    const P = new PartBuilder();
    // Forearm sleeve, wrist at y = 0 and elbow at y = +0.29, in its own frame.
    const sleeve = loft([
      { y: 0.31, rxO: 0.05, rxI: 0.046, rz: 0.05 },
      { y: 0.24, rxO: 0.052, rxI: 0.045, rz: 0.047 },
      { y: 0.16, rxO: 0.047, rxI: 0.041, rz: 0.04 },
      { y: 0.09, rx: 0.04, rz: 0.034 },
      { y: 0.04, rx: 0.035, rz: 0.03 },
      { y: 0.0, rx: 0.032, rz: 0.028 },
    ], { seg: 22, steps: 4, side, noise: 0.025, seed: side * 3, folds: [{ y: 0.2, w: 0.1, amp: 0.035, freq: 90 }], capBottom: false });
    P.addSkinned(sleeve, null, { color: look.suit, rough: 0.82, detail: 1 });
    // glove gauntlet + armor bracer
    P.addSkinned(loft([{ y: 0.075, rx: 0.039, rz: 0.034 }, { y: 0.06, rx: 0.04, rz: 0.035 }, { y: -0.005, rx: 0.036, rz: 0.031 }, { y: -0.02, rx: 0.033, rz: 0.029 }], { seg: 20, steps: 2, side }), null, { color: look.glove ?? look.trim, rough: 0.6, detail: 0.45 });
    const bracer = loft([{ y: 0.22, rxO: 0.056, rxI: 0.05, rz: 0.051 }, { y: 0.2, rxO: 0.057, rxI: 0.051, rz: 0.052 }, { y: 0.12, rxO: 0.05, rxI: 0.046, rz: 0.045 }, { y: 0.1, rxO: 0.049, rxI: 0.045, rz: 0.044 }], { seg: 22, steps: 2, side });
    P.addSkinned(bracer, null, { color: look.armor, rough: 0.4, metal: 0.35, detail: 0.15 });
    // wrist device on the left arm, seam detail on the right
    if (side < 0) {
      P.add(null, G.rbox(0.045, 0.06, 0.02, 0.005), { x: -0.0, y: 0.05, z: -0.036, color: 0x111216, rough: 0.3, metal: 0.4, detail: 0 });
      P.add(null, G.box(0.034, 0.045, 0.002), { y: 0.05, z: -0.047, glow: true, k: 0.9 });
    } else {
      P.add(null, G.box(0.004, 0.08, 0.004), { x: 0.051, y: 0.16, z: 0, glow: true, k: 0.7 });
    }
    // hand (wrist at origin, fingers toward -Y)
    for (const { geo, kind } of handParts(side, 1)) {
      if (kind === 'plate') P.add(null, geo, { color: look.armor, rough: 0.4, metal: 0.35, detail: 0.15 });
      else P.add(null, geo, { color: look.glove ?? look.trim, rough: 0.62, detail: 0.45 });
    }
    return P;
  };
  const toMesh = (P) => {
    const geos = P.body;
    const merged = mergeAll(geos);
    const mesh = new THREE.Mesh(merged, material);
    const out = new THREE.Group(); out.add(mesh);
    if (P.glow.length) out.add(new THREE.Mesh(mergeAll(P.glow), glowMat));
    return out;
  };
  // Right hand wraps the pistol grip (grip axis ~ down and slightly back).
  const rightP = make(1);
  const right = new THREE.Group();
  const rArm = toMesh(rightP);
  // hand frame → gun frame: fingers forward, knuckle row down the grip, palm toward -X
  orientArm(rArm, [0.3, -0.35, 0.89], [1, 0.15, 0], [0.024, -0.03, 0.062]);
  right.add(rArm);
  // Left hand cradles the handguard from below, fingers wrapping up the right side.
  const leftP = make(-1);
  const left = new THREE.Group();
  const lArm = toMesh(leftP);
  orientArm(lArm, [-0.45, -0.6, 0.66], [-0.4, -0.9, -0.1], [-0.02, -0.075, 0.03]);
  left.add(lArm);
  left.position.set(0, 0.02, -0.3);
  group.add(right, left);
  return { group, left, right, glowMat, rArm, lArm };
}

export function mergeAll(geos) {
  // Normalize attribute sets so every part merges cleanly.
  const names = new Set();
  for (const g of geos) for (const k of Object.keys(g.attributes)) names.add(k);
  for (const g of geos) for (const k of names) if (!g.attributes[k]) {
    const ref = geos.find((x) => x.attributes[k]).attributes[k];
    g.setAttribute(k, new THREE.BufferAttribute(new ref.array.constructor(g.attributes.position.count * ref.itemSize), ref.itemSize));
  }
  const m = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  return m;
}
