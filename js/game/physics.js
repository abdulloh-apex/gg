// Axis-aligned collision world + character mover (sprint/slide/wall-run aware).
import * as THREE from 'three';

const EPS = 0.001;
export const STEP_HEIGHT = 0.55;

export class CollisionWorld {
  constructor() {
    this.boxes = [];
    this.cell = 6;
    this.grid = new Map();
    this.stamp = 1;
    this.bounds = { minx: -60, maxx: 60, minz: -60, maxz: 60 };
  }

  add(minx, miny, minz, maxx, maxy, maxz, opts = {}) {
    const b = {
      id: this.boxes.length,
      min: new THREE.Vector3(Math.min(minx, maxx), Math.min(miny, maxy), Math.min(minz, maxz)),
      max: new THREE.Vector3(Math.max(minx, maxx), Math.max(miny, maxy), Math.max(minz, maxz)),
      move: opts.move !== false,
      bullet: opts.bullet !== false,
      wallrun: opts.wallrun !== false,
      surface: opts.surface || 'concrete',
      enabled: true,
      tag: opts.tag || null,
      _s: 0,
    };
    this.boxes.push(b);
    const c = this.cell;
    for (let i = Math.floor(b.min.x / c); i <= Math.floor(b.max.x / c); i++)
      for (let j = Math.floor(b.min.z / c); j <= Math.floor(b.max.z / c); j++) {
        const k = i * 4096 + j;
        let arr = this.grid.get(k);
        if (!arr) this.grid.set(k, (arr = []));
        arr.push(b);
      }
    return b;
  }

  // Add a box by center & size.
  addC(x, y, z, w, h, d, opts) { return this.add(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2, opts); }

  query(minx, minz, maxx, maxz, out = []) {
    out.length = 0;
    const s = ++this.stamp, c = this.cell;
    for (let i = Math.floor(minx / c); i <= Math.floor(maxx / c); i++)
      for (let j = Math.floor(minz / c); j <= Math.floor(maxz / c); j++) {
        const arr = this.grid.get(i * 4096 + j);
        if (!arr) continue;
        for (const b of arr) if (b._s !== s) { b._s = s; out.push(b); }
      }
    return out;
  }

  overlap(minx, miny, minz, maxx, maxy, maxz, ignoreMoveFlag = false) {
    const list = this.query(minx, minz, maxx, maxz, _tmpList);
    for (const b of list) {
      if (!b.enabled || (!b.move && !ignoreMoveFlag)) continue;
      if (minx < b.max.x && maxx > b.min.x && miny < b.max.y && maxy > b.min.y && minz < b.max.z && maxz > b.min.z) return b;
    }
    return null;
  }

  // Ray vs world. dir must be normalized. Returns hit object or null.
  raycast(o, dir, maxDist, kind = 'bullet', out = {}) {
    let best = maxDist, hitBox = null, hitAxis = 0, hitSign = 0;
    const ix = 1 / (dir.x || 1e-9), iy = 1 / (dir.y || 1e-9), iz = 1 / (dir.z || 1e-9);
    // Broadphase: boxes in cells overlapping the ray's xz bounding rectangle.
    const ex = o.x + dir.x * maxDist, ez = o.z + dir.z * maxDist;
    let list;
    const area = Math.abs(ex - o.x) * Math.abs(ez - o.z);
    if (area < 1600) list = this.query(Math.min(o.x, ex), Math.min(o.z, ez), Math.max(o.x, ex), Math.max(o.z, ez), _tmpList2);
    else list = this.boxes;
    for (let n = 0; n < list.length; n++) {
      const b = list[n];
      if (!b.enabled || !b[kind === 'move' ? 'move' : 'bullet']) continue;
      let t1 = (b.min.x - o.x) * ix, t2 = (b.max.x - o.x) * ix;
      let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2), axis = 0;
      t1 = (b.min.y - o.y) * iy; t2 = (b.max.y - o.y) * iy;
      let a = Math.min(t1, t2);
      if (a > tmin) { tmin = a; axis = 1; }
      tmax = Math.min(tmax, Math.max(t1, t2));
      t1 = (b.min.z - o.z) * iz; t2 = (b.max.z - o.z) * iz;
      a = Math.min(t1, t2);
      if (a > tmin) { tmin = a; axis = 2; }
      tmax = Math.min(tmax, Math.max(t1, t2));
      if (tmax < 0 || tmin > tmax || tmin > best) continue;
      if (tmin < 0) continue; // origin inside box: ignore
      best = tmin; hitBox = b; hitAxis = axis;
      hitSign = axis === 0 ? -Math.sign(dir.x) : axis === 1 ? -Math.sign(dir.y) : -Math.sign(dir.z);
    }
    if (!hitBox) return null;
    out.t = best;
    out.box = hitBox;
    out.point = (out.point || new THREE.Vector3()).copy(o).addScaledVector(dir, best);
    out.normal = (out.normal || new THREE.Vector3()).set(hitAxis === 0 ? hitSign : 0, hitAxis === 1 ? hitSign : 0, hitAxis === 2 ? hitSign : 0);
    return out;
  }

  lineClear(a, b, kind = 'bullet') {
    _d.subVectors(b, a);
    const len = _d.length();
    if (len < 1e-4) return true;
    _d.multiplyScalar(1 / len);
    return !this.raycast(a, _d, len, kind, _hitTmp);
  }

  // Highest surface top at (x,z) that is at or below y (within a radius footprint).
  groundBelow(x, z, y, r = 0.3) {
    const list = this.query(x - r, z - r, x + r, z + r, _tmpList);
    let best = -Infinity;
    for (const b of list) {
      if (!b.enabled || !b.move) continue;
      if (x + r <= b.min.x || x - r >= b.max.x || z + r <= b.min.z || z - r >= b.max.z) continue;
      if (b.max.y <= y + 0.01 && b.max.y > best) best = b.max.y;
    }
    return best;
  }
}

const _tmpList = [], _tmpList2 = [], _d = new THREE.Vector3(), _hitTmp = {};

export class Mover {
  constructor(world) {
    this.world = world;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.r = 0.34;
    this.h = 1.8;
    this.onGround = false;
    this.landedSpeed = 0;
    this.stepOffset = 0; // camera smoothing for steps
    this.blocked = null; // last horizontal block {axis, sign, box}
    this.wall = null; // wall contact {nx, nz, box}
    this.hitCeiling = false;
    this._wasGround = false;
    this.canStep = true;
  }

  intersects(b, x, y, z, h = this.h) {
    const r = this.r;
    return x - r < b.max.x && x + r > b.min.x && y < b.max.y && y + h > b.min.y && z - r < b.max.z && z + r > b.min.z;
  }

  freeAt(x, y, z, h = this.h) {
    return !this.world.overlap(x - this.r, y, z - this.r, x + this.r, y + h, z + this.r);
  }

  move(dt) {
    const v = this.vel;
    const dist = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) * dt;
    const steps = Math.min(8, Math.max(1, Math.ceil(dist / 0.25)));
    const sdt = dt / steps;
    this._wasGround = this.onGround;
    this.onGround = false;
    this.blocked = null;
    this.hitCeiling = false;
    const preVy = v.y;
    for (let i = 0; i < steps; i++) {
      this._axis(0, v.x * sdt);
      this._axis(2, v.z * sdt);
      this._axis(1, v.y * sdt);
    }
    if (this.onGround && !this._wasGround) this.landedSpeed = -preVy;
    // Snap down stairs / small drops while walking.
    if (!this.onGround && this._wasGround && v.y <= 0.01) {
      const g = this.world.groundBelow(this.pos.x, this.pos.z, this.pos.y + 0.01, this.r * 0.9);
      const drop = this.pos.y - g;
      if (drop >= 0 && drop < STEP_HEIGHT + 0.05) {
        this.pos.y = g + EPS;
        this.stepOffset -= drop;
        this.onGround = true;
        v.y = 0;
      }
    }
    this._probeWall();
  }

  _axis(axis, d) {
    if (d === 0) return;
    const p = this.pos, r = this.r, h = this.h;
    if (axis === 0) p.x += d; else if (axis === 1) p.y += d; else p.z += d;
    const ext = Math.abs(d) + 0.2;
    const list = this.world.query(p.x - r - ext, p.z - r - ext, p.x + r + ext, p.z + r + ext, _moveList);
    for (let iter = 0; iter < 3; iter++) {
      let any = false;
      for (const b of list) {
        if (!b.enabled || !b.move) continue;
        if (!this.intersects(b, p.x, p.y, p.z)) continue;
        any = true;
        if (axis === 1) {
          if (d > 0) { p.y = b.min.y - h - EPS; if (this.vel.y > 0) this.vel.y = 0; this.hitCeiling = true; }
          else { p.y = b.max.y + EPS; if (this.vel.y < 0) this.vel.y = 0; this.onGround = true; }
        } else {
          const rise = b.max.y - p.y;
          if (this.canStep && (this._wasGround || this.onGround) && rise > 0 && rise <= STEP_HEIGHT && this.freeAt(p.x, b.max.y + EPS, p.z)) {
            p.y = b.max.y + EPS;
            this.stepOffset += rise;
            continue;
          }
          if (axis === 0) { p.x = d > 0 ? b.min.x - r - EPS : b.max.x + r + EPS; }
          else { p.z = d > 0 ? b.min.z - r - EPS : b.max.z + r + EPS; }
          this.blocked = { axis, sign: Math.sign(d), box: b, speed: axis === 0 ? this.vel.x : this.vel.z };
          if (axis === 0) this.vel.x = 0; else this.vel.z = 0;
        }
      }
      if (!any) break;
    }
  }

  _probeWall() {
    const p = this.pos, r = this.r, reach = 0.18;
    this.wall = null;
    const y0 = p.y + 0.3, y1 = p.y + this.h - 0.2;
    const tests = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let best = null, bestScore = -Infinity;
    const list = this.world.query(p.x - r - reach, p.z - r - reach, p.x + r + reach, p.z + r + reach, _moveList);
    for (const [dx, dz] of tests) {
      const minx = p.x - r + (dx > 0 ? 0 : dx * reach), maxx = p.x + r + (dx > 0 ? dx * reach : 0);
      const minz = p.z - r + (dz > 0 ? 0 : dz * reach), maxz = p.z + r + (dz > 0 ? dz * reach : 0);
      for (const b of list) {
        if (!b.enabled || !b.move || !b.wallrun) continue;
        if (minx < b.max.x && maxx > b.min.x && y0 < b.max.y && y1 > b.min.y && minz < b.max.z && maxz > b.min.z) {
          if (b.max.y - p.y < 1.4) continue; // too short to run on
          // Prefer the wall we're moving along most.
          const score = -(dx * this.vel.x + dz * this.vel.z) * 0.1 + 1;
          if (score > bestScore) { bestScore = score; best = { nx: -dx, nz: -dz, box: b }; }
        }
      }
    }
    this.wall = best;
  }

  // Check whether we can mantle onto a ledge in direction (dx,dz).
  findLedge(dx, dz) {
    const p = this.pos;
    const fx = p.x + dx * (this.r + 0.35), fz = p.z + dz * (this.r + 0.35);
    const top = this.world.groundBelow(fx, fz, p.y + 2.05, 0.12);
    if (top === -Infinity) return null;
    const rise = top - p.y;
    if (rise < 0.45 || rise > 2.0) return null;
    // Room to stand on top?
    const tx = p.x + dx * (this.r + 0.5), tz = p.z + dz * (this.r + 0.5);
    if (!this.freeAt(tx, top + 0.02, tz)) return null;
    if (!this.freeAt(p.x, top + 0.02, p.z, 0.4)) return null; // head clearance above
    return new THREE.Vector3(tx, top + 0.02, tz);
  }
}
const _moveList = [];
