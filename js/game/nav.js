// Waypoint navigation graph with automatic linking + A*.
import * as THREE from 'three';

export class NavGraph {
  constructor(world, nodes, explicitLinks) {
    this.world = world;
    this.nodes = nodes.map((n, i) => ({ ...n, id: i, p: new THREE.Vector3(n.x, n.y, n.z), links: [] }));
    const o = new THREE.Vector3(), d = new THREE.Vector3(), side = new THREE.Vector3();
    const clear = (a, b, h) => {
      d.subVectors(b, a); d.y = 0;
      const len = d.length(); d.normalize();
      side.set(-d.z, 0, d.x).multiplyScalar(0.32);
      for (const s of [-1, 0, 1]) {
        o.copy(a).addScaledVector(side, s); o.y = a.y + h;
        const e = b.clone().addScaledVector(side, s); e.y = b.y + h;
        const dir = e.clone().sub(o); const L = dir.length(); dir.normalize();
        if (world.raycast(o, dir, L, 'move')) return false;
      }
      return true;
    };
    for (let i = 0; i < this.nodes.length; i++) for (let j = i + 1; j < this.nodes.length; j++) {
      const A = this.nodes[i], B = this.nodes[j];
      if (Math.abs(A.p.y - B.p.y) > 0.6) continue;
      const dist = A.p.distanceTo(B.p);
      if (dist > 15) continue;
      if (!clear(A.p, B.p, 0.45) || !clear(A.p, B.p, 1.4)) continue;
      // Make sure there is ground all along (no walking off the deck)
      let ok = true;
      for (let k = 1; k < 8; k++) {
        const p = A.p.clone().lerp(B.p, k / 8);
        const g = world.groundBelow(p.x, p.z, p.y + 0.7, 0.1);
        if (g < p.y - 0.7) { ok = false; break; }
      }
      if (!ok) continue;
      this.link(i, j);
    }
    for (const [a, b] of explicitLinks) this.link(a, b);
  }

  link(a, b) {
    const A = this.nodes[a], B = this.nodes[b];
    const c = A.p.distanceTo(B.p);
    if (!A.links.find((l) => l.to === b)) A.links.push({ to: b, cost: c });
    if (!B.links.find((l) => l.to === a)) B.links.push({ to: a, cost: c });
  }

  nearest(p, maxDy = 2.5) {
    let best = -1, bd = Infinity;
    for (const n of this.nodes) {
      const dy = Math.abs(n.p.y - p.y);
      if (dy > maxDy) continue;
      const d = n.p.distanceToSquared(p) + dy * dy * 4;
      if (d < bd) { bd = d; best = n.id; }
    }
    return best;
  }

  nearestVisible(p) {
    const list = this.nodes.map((n) => ({ n, d: n.p.distanceToSquared(p) + Math.abs(n.p.y - p.y) * 30 })).sort((a, b) => a.d - b.d);
    const eye = p.clone(); eye.y += 0.8;
    for (let i = 0; i < Math.min(6, list.length); i++) {
      const t = list[i].n.p.clone(); t.y += 0.8;
      if (this.world.lineClear(eye, t, 'move')) return list[i].n.id;
    }
    return list[0].n.id;
  }

  byTag(tag) { return this.nodes.filter((n) => n.tag === tag).map((n) => n.id); }

  path(from, to, noise = 0) {
    if (from < 0 || to < 0) return [];
    if (from === to) return [to];
    const N = this.nodes.length;
    const g = new Float32Array(N).fill(Infinity), f = new Float32Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
    const open = new Set([from]), closed = new Uint8Array(N);
    g[from] = 0; f[from] = this.nodes[from].p.distanceTo(this.nodes[to].p);
    while (open.size) {
      let cur = -1, bf = Infinity;
      for (const i of open) if (f[i] < bf) { bf = f[i]; cur = i; }
      if (cur === to) break;
      open.delete(cur); closed[cur] = 1;
      for (const l of this.nodes[cur].links) {
        if (closed[l.to]) continue;
        const ng = g[cur] + l.cost * (1 + noise * Math.random());
        if (ng < g[l.to]) {
          g[l.to] = ng; prev[l.to] = cur;
          f[l.to] = ng + this.nodes[l.to].p.distanceTo(this.nodes[to].p);
          open.add(l.to);
        }
      }
    }
    if (prev[to] < 0) return [];
    const out = [];
    for (let c = to; c !== -1; c = prev[c]) out.push(c);
    return out.reverse();
  }
}
