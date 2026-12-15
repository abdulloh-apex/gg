// Collects static geometry per material and merges it into few draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const FACE_DIMS = (w, h, d) => [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];

// World-scaled UVs so textures tile at a consistent size on any box.
export function worldUV(geo, w, h, d, su, sv = su, offU = 0, offV = 0) {
  const uv = geo.attributes.uv;
  const dims = FACE_DIMS(w, h, d);
  for (let f = 0; f < 6; f++) {
    const [U, V] = dims[f];
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, (uv.getX(i) * U + offU) / su, (uv.getY(i) * V + offV) / sv);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

function clean(geo) {
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
  if (!geo.index) {
    const n = geo.attributes.position.count;
    const idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i;
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
  return geo;
}

export class Builder {
  constructor(world) {
    this.world = world;
    this.parts = new Map();
    this.mats = new Map();
    this.meta = new Map();
    this.pools = []; // additive light pools (vertex colored)
  }

  material(key, mat, { uv = 4, uvV = null, shadow = true, receive = true } = {}) {
    this.mats.set(key, mat);
    this.meta.set(key, { su: uv, sv: uvV ?? uv, shadow, receive });
    return mat;
  }

  add(key, geo) {
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(clean(geo));
  }

  // Box with its bottom at y. Axis-aligned boxes also become colliders.
  box(x, y, z, w, h, d, key, opts = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    const m = this.meta.get(key) || { su: 4, sv: 4 };
    worldUV(g, w, h, d, m.su, m.sv, opts.uOff ?? (x + z) * 0.37, opts.vOff ?? y);
    if (opts.rotY) g.rotateY(opts.rotY);
    if (opts.rotX) g.rotateX(opts.rotX);
    if (opts.rotZ) g.rotateZ(opts.rotZ);
    g.translate(x, y + h / 2, z);
    this.add(key, g);
    if (opts.collide !== false && !opts.rotY && !opts.rotX && !opts.rotZ) {
      return this.world.add(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2, opts);
    }
    return null;
  }

  cyl(x, y, z, rt, rb, h, key, seg = 16, opts = {}) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, !!opts.open);
    if (opts.uvScale) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * opts.uvScale[0], uv.getY(i) * opts.uvScale[1]); }
    if (opts.rotZ) g.rotateZ(opts.rotZ);
    if (opts.rotX) g.rotateX(opts.rotX);
    g.translate(x, y + (opts.rotZ || opts.rotX ? 0 : h / 2), z);
    this.add(key, g);
    if (opts.collide) {
      const r = Math.max(rt, rb) * 0.85;
      this.world.add(x - r, y, z - r, x + r, y + h, z + r, opts);
    }
  }

  // Stairs climbing from (x0,z0,y0) to (x1,z1,y1) along x or z. Solid underneath.
  stairs(x0, z0, x1, z1, y0, y1, width, key, opts = {}) {
    if (y0 > y1) { [x0, x1] = [x1, x0]; [z0, z1] = [z1, z0]; [y0, y1] = [y1, y0]; }
    const rise = 0.25;
    const n = Math.ceil((y1 - y0) / rise);
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const len = alongX ? x1 - x0 : z1 - z0;
    const run = len / n;
    for (let i = 0; i < n; i++) {
      const top = y0 + (i + 1) * ((y1 - y0) / n);
      const c = (alongX ? x0 : z0) + run * (i + 0.5);
      if (alongX) this.box(c, opts.base ?? 0, z0, Math.abs(run) + 0.001, top - (opts.base ?? 0), width, key, { wallrun: false, ...opts });
      else this.box(x0, opts.base ?? 0, c, width, top - (opts.base ?? 0), Math.abs(run) + 0.001, key, { wallrun: false, ...opts });
    }
  }

  // A soft additive glow on a surface. normal: 'up' | '+x' | '-x' | '+z' | '-z'
  pool(x, y, z, sx, sy, color, intensity = 1, normal = 'up') {
    this.pools.push({ x, y, z, sx, sy, color: new THREE.Color(color).multiplyScalar(intensity), normal });
  }

  build(scene, glowTex) {
    const meshes = [];
    for (const [key, list] of this.parts) {
      const geo = mergeGeometries(list, false);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, this.mats.get(key));
      const m = this.meta.get(key) || {};
      mesh.castShadow = m.shadow !== false;
      mesh.receiveShadow = m.receive !== false;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.name = key;
      scene.add(mesh);
      meshes.push(mesh);
      list.forEach((g) => g.dispose());
    }
    if (this.pools.length) {
      const pos = [], col = [], uv = [], idx = [];
      let v = 0;
      for (const p of this.pools) {
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        for (const [a, b] of corners) {
          let px = p.x, py = p.y, pz = p.z;
          if (p.normal === 'up') { px += a * p.sx; pz += b * p.sy; }
          else if (p.normal === '+x' || p.normal === '-x') { pz += a * p.sx; py += b * p.sy; }
          else { px += a * p.sx; py += b * p.sy; }
          pos.push(px, py, pz); col.push(p.color.r, p.color.g, p.color.b); uv.push((a + 1) / 2, (b + 1) / 2);
        }
        idx.push(v, v + 1, v + 2, v, v + 2, v + 3, v, v + 2, v + 1, v, v + 3, v + 2);
        v += 4;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      const mat = new THREE.MeshBasicMaterial({ map: glowTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const mesh = new THREE.Mesh(g, mat);
      mesh.renderOrder = 2;
      mesh.name = 'pools';
      scene.add(mesh);
      meshes.push(mesh);
    }
    return meshes;
  }
}
