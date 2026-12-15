// Map: RAINLINE — a rain-soaked night-market district under an elevated maglev line.
// Mirror-symmetric about z = 0. Team 0 (Azure) spawns south (+z), team 1 (Crimson) north (-z).
import * as THREE from 'three';
import { Builder } from './builder.js';
import * as TX from './textures.js';
import { makeCityMaterials, holoMaterial, COLORS, TEAM_COLORS } from './materials.js';
import { mulberry32 } from '../core/util.js';

const FACE_ROT = { '+x': Math.PI / 2, '-x': -Math.PI / 2, '+z': 0, '-z': Math.PI };

export function buildRainline({ scene, world, quality }) {
  const M = makeCityMaterials();
  const B = new Builder(world);
  const rng = mulberry32(2077);
  const animated = []; // {update(t,dt)}
  const flickers = [];
  const lights = [];
  const glowTex = TX.glow('rgba(255,255,255,1)', 128);

  B.material('asphalt', M.asphalt, { uv: 10, shadow: false });
  B.material('tiles', M.tiles, { uv: 4, shadow: false });
  B.material('concrete', M.concrete, { uv: 6 });
  B.material('base', M.base, { uv: 6 });
  B.material('metal', M.metal, { uv: 3 });
  B.material('crateOrange', M.crateOrange, { uv: 1.4 });
  B.material('crateTeal', M.crateTeal, { uv: 1.4 });
  B.material('dark', M.dark, { uv: 2 });
  B.material('trim', M.trim, { uv: 2 });
  B.material('glass', M.glass, { uv: 4 });
  B.material('hazard', M.hazard, { uv: 1.2 });
  B.material('fabricRed', M.fabricRed, { uv: 2 });
  B.material('fabricBlue', M.fabricBlue, { uv: 2 });
  B.material('plant', M.plant, { uv: 2 });
  B.material('paint', M.paint, { uv: 2 });
  B.material('carWhite', M.carWhite, { uv: 2 });
  B.material('carRed', M.carRed, { uv: 2 });
  for (let i = 0; i < 4; i++) B.material('facade' + i, M['facade' + i], { uv: 16, uvV: 14, shadow: true });
  for (const k of Object.keys(COLORS)) B.material('neon_' + k, M['neon_' + k], { shadow: false, receive: false });
  B.material('lampWhite', M.lampWhite, { shadow: false, receive: false });
  B.material('warm', M.warm, { shadow: false, receive: false });
  B.material('redLight', M.redLight, { shadow: false, receive: false });

  const mirror = (fn) => { fn(1); fn(-1); };

  // ---------------- Ground ----------------
  world.add(-60, -2, -70, 60, 0, 70, { surface: 'asphalt', wallrun: false });
  const floor = (x0, z0, x1, z1, y, key) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
    g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv, pos = g.attributes.position;
    const m = B.meta.get(key);
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + (x0 + x1) / 2) / m.su, (pos.getZ(i) + (z0 + z1) / 2) / m.su);
    g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
    B.add(key, g);
  };
  // Asphalt everywhere outside the plaza
  floor(-44, 10, 44, 60, 0, 'asphalt');
  floor(-44, -60, 44, -10, 0, 'asphalt');
  floor(-44, -10, -30, 10, 0, 'asphalt');
  floor(30, -10, 44, 10, 0, 'asphalt');
  floor(-30, -10, 30, 10, 0, 'tiles');
  // Sidewalks along the main street (small curb, step-up)
  mirror((s) => {
    for (const sx of [-1, 1]) {
      const x = sx * 11.25;
      const z0 = s > 0 ? 10 : -34, z1 = s > 0 ? 34 : -10;
      B.box(x, 0, (z0 + z1) / 2, 1.5, 0.14, z1 - z0, 'tiles', { wallrun: false });
      B.box(x - sx * 0.78, 0, (z0 + z1) / 2, 0.08, 0.16, z1 - z0, 'concrete', { collide: false });
    }
  });
  // Road markings
  const marks = new THREE.Mesh(new THREE.PlaneGeometry(16, 96), new THREE.MeshStandardMaterial({ map: TX.roadMarks(), transparent: true, roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
  marks.material.map.repeat.set(1, 1.5);
  marks.rotation.x = -Math.PI / 2; marks.position.set(0, 0.012, 0); marks.receiveShadow = true;
  scene.add(marks);
  // Plaza marking ring
  const ringTex = new THREE.Mesh(new THREE.RingGeometry(5.6, 5.9, 64), new THREE.MeshStandardMaterial({ color: 0xc9b04a, roughness: 0.6, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
  ringTex.rotation.x = -Math.PI / 2; ringTex.position.y = 0.012; scene.add(ringTex);

  // ---------------- Buildings ----------------
  const signs = [];
  const storeHues = [190, 320, 35, 150, 270, 10, 200, 50];
  let storeIdx = 0;

  // Storefront on a wall. face: direction the wall faces. (u = coordinate along wall)
  function storefront(face, wallPos, u, width, opts = {}) {
    const rot = FACE_ROT[face];
    const n = face[1] === 'x' ? new THREE.Vector3(face[0] === '+' ? 1 : -1, 0, 0) : new THREE.Vector3(0, 0, face[0] === '+' ? 1 : -1);
    const at = (along, out, y) => face[1] === 'x' ? new THREE.Vector3(wallPos + n.x * out, y, along) : new THREE.Vector3(along, y, wallPos + n.z * out);
    const hue = storeHues[storeIdx++ % storeHues.length];
    const tex = TX.storefront(storeIdx * 13, hue);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.6, 2.9), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.4, 1.4, 1.4), fog: true }));
    glass.position.copy(at(u, 0.03, 1.75)); glass.rotation.y = rot; scene.add(glass);
    // window frame / pillars
    const fw = face[1] === 'x';
    for (const e of [-1, 1]) {
      const p = at(u + e * (width / 2 - 0.15), 0.12, 0);
      B.box(p.x, 0, p.z, fw ? 0.24 : 0.3, 3.4, fw ? 0.3 : 0.24, 'dark', { collide: false });
    }
    const top = at(u, 0.15, 3.25);
    B.box(top.x, 3.2, top.z, fw ? 0.3 : width, 0.35, fw ? width : 0.3, 'dark', { collide: false });
    // mullion
    const mid = at(u, 0.06, 0);
    B.box(mid.x, 0.3, mid.z, fw ? 0.08 : 0.08, 2.9, fw ? 0.08 : 0.08, 'dark', { collide: false });
    // Awning
    if (opts.awning !== false) {
      const aw = at(u, 0.85, 3.65);
      const key = rng() < 0.5 ? 'fabricRed' : 'fabricBlue';
      B.box(aw.x, aw.y, aw.z, fw ? 1.6 : width, 0.06, fw ? width : 1.6, key, { collide: false, rotX: fw ? 0 : -0.28 * n.z, rotZ: fw ? 0.28 * n.x : 0 });
      const strip = at(u, 1.62, 3.4);
      B.box(strip.x, 3.4, strip.z, fw ? 0.04 : width, 0.05, fw ? width : 0.04, 'warm', { collide: false });
    }
    // Light spilling onto the street
    const c = new THREE.Color().setHSL(hue / 360, 0.8, 0.6);
    const gp = at(u, 1.6, 0.02);
    B.pool(gp.x, 0.02, gp.z, fw ? 2.2 : width * 0.6, fw ? width * 0.6 : 2.2, c, 0.55);
    if (opts.sign) {
      const sp = at(u, 0.2, 4.6);
      signs.push(sign(opts.sign[0], opts.sign[1], sp, 1.05, face, { housing: true }));
    }
  }

  // Wall-mounted or blade neon sign.
  function sign(text, colorKey, pos, height, face, opts = {}) {
    const col = '#' + new THREE.Color(COLORS[colorKey]).getHexString();
    const t = TX.neonSign(text, col, { vertical: !!opts.vertical, sub: opts.sub || null, bg: opts.bg ?? 'rgba(6,6,12,0.9)' });
    const aspect = t.userData.aspect;
    const w = height * aspect;
    const intensity = opts.bright ?? 2.4;
    const mat = new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(intensity, intensity, intensity), fog: true, side: opts.blade ? THREE.DoubleSide : THREE.FrontSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, height), mat);
    mesh.position.copy(pos);
    mesh.rotation.y = opts.blade ? FACE_ROT[face] + Math.PI / 2 : FACE_ROT[face];
    scene.add(mesh);
    if (opts.housing !== false) {
      const fw = face[1] === 'x';
      const thick = 0.12;
      if (opts.blade) {
        B.box(pos.x, pos.y - height / 2 - 0.05, pos.z, fw ? w + 0.1 : thick, height + 0.1, fw ? thick : w + 0.1, 'dark', { collide: false, rotY: 0 });
      } else {
        const off = face[0] === '+' ? -0.07 : 0.07;
        B.box(pos.x + (fw ? off : 0), pos.y - height / 2 - 0.06, pos.z + (fw ? 0 : off), fw ? thick : w + 0.12, height + 0.12, fw ? w + 0.12 : thick, 'dark', { collide: false });
      }
    }
    // Colored wash on the wall + ground
    const c = new THREE.Color(COLORS[colorKey]);
    if (!opts.blade) B.pool(pos.x + (face === '+x' ? 0.05 : face === '-x' ? -0.05 : 0), pos.y, pos.z + (face === '+z' ? 0.05 : face === '-z' ? -0.05 : 0), w * 0.9, height * 1.6, c, 0.35, face[1] === 'x' ? '+x' : '+z');
    if (pos.y < 12) B.pool(pos.x, 0.025, pos.z, 3 + w * 0.3, 3 + w * 0.3, c, 0.3);
    if (!opts.steady && rng() < 0.35) flickers.push({ mat, base: intensity, phase: rng() * 100, rate: 0.5 + rng() * 2 });
    return mesh;
  }

  // Generic city building: base floor + facade tower + ledge + roof details.
  function building(x0, z0, x1, z1, H, variant, faces = []) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    B.box(cx, 0, cz, w, 5, d, 'base', { surface: 'concrete' });
    B.box(cx, 5, cz, w, H - 5, d, 'facade' + variant, { surface: 'concrete' });
    B.box(cx, 4.9, cz, w + 0.5, 0.3, d + 0.5, 'trim', { collide: false });
    B.box(cx, H, cz, w + 0.3, 0.5, d + 0.3, 'trim', { collide: false });
    // rooftop clutter (silhouettes)
    if (rng() < 0.8) B.box(cx + (rng() - 0.5) * w * 0.5, H + 0.5, cz + (rng() - 0.5) * d * 0.5, 2 + rng() * 3, 1.5 + rng() * 2, 2 + rng() * 3, 'metal', { collide: false });
    if (rng() < 0.6) {
      const ax = cx + (rng() - 0.5) * w * 0.6, az = cz + (rng() - 0.5) * d * 0.6, ah = 4 + rng() * 8;
      B.cyl(ax, H + 0.5, az, 0.08, 0.12, ah, 'dark', 6);
      B.box(ax, H + 0.5 + ah, az, 0.25, 0.25, 0.25, 'redLight', { collide: false });
    }
    world.add(x0, 0, z0, x1, 200, z1, { move: true, bullet: true, wallrun: true }); // tall collision so nobody escapes
    return { cx, cz, w, d };
  }

  // Outer ring of buildings -------------------------------------------------
  const ring = [
    // west (faces +x toward play area)
    { x0: -46, x1: -30, z0: 34, z1: 48, H: 34, v: 0, face: '+x' },
    { x0: -46, x1: -30, z0: 10, z1: 34, H: 24, v: 1, face: '+x' },
    { x0: -46, x1: -30, z0: -10, z1: 10, H: 44, v: 2, face: '+x' },
    { x0: -46, x1: -30, z0: -34, z1: -10, H: 27, v: 3, face: '+x' },
    { x0: -46, x1: -30, z0: -48, z1: -34, H: 31, v: 1, face: '+x' },
    // east (faces -x)
    { x0: 30, x1: 46, z0: 34, z1: 48, H: 29, v: 3, face: '-x' },
    { x0: 30, x1: 46, z0: 10, z1: 34, H: 36, v: 0, face: '-x' },
    { x0: 30, x1: 46, z0: -10, z1: 10, H: 22, v: 1, face: '-x' },
    { x0: 30, x1: 46, z0: -34, z1: -10, H: 33, v: 2, face: '-x' },
    { x0: 30, x1: 46, z0: -48, z1: -34, H: 26, v: 0, face: '-x' },
    // south (faces -z)
    { x0: -46, x1: -10, z0: 48, z1: 62, H: 30, v: 2, face: '-z' },
    { x0: -10, x1: 10, z0: 48, z1: 62, H: 58, v: 3, face: '-z' },
    { x0: 10, x1: 46, z0: 48, z1: 62, H: 26, v: 1, face: '-z' },
    // north (faces +z)
    { x0: -46, x1: -10, z0: -62, z1: -48, H: 27, v: 0, face: '+z' },
    { x0: -10, x1: 10, z0: -62, z1: -48, H: 52, v: 2, face: '+z' },
    { x0: 10, x1: 46, z0: -62, z1: -48, H: 32, v: 3, face: '+z' },
  ];
  for (const b of ring) building(b.x0, b.z0, b.x1, b.z1, b.H, b.v);

  // Inner blocks with a covered passage through each.
  const inner = [];
  mirror((s) => {
    // west block x[-18,-12], passage z in [20,23]*s
    const pz0 = 20 * s, pz1 = 23 * s;
    const a0 = Math.min(10 * s, pz0), a1 = Math.max(10 * s, pz0);
    const b0 = Math.min(pz1, 34 * s), b1 = Math.max(pz1, 34 * s);
    building(-18, a0, -12, a1, 15, s > 0 ? 1 : 2);
    building(-18, b0, -12, b1, 17, s > 0 ? 3 : 0);
    // bridge over passage
    const pc = (pz0 + pz1) / 2;
    B.box(-15, 4, pc, 6, 11, 3, 'facade2', {});
    world.add(-18, 4, Math.min(pz0, pz1), -12, 200, Math.max(pz0, pz1));
    B.box(-15, 3.7, pc, 6.2, 0.3, 3.2, 'dark', { collide: false });
    B.box(-15, 3.62, pc, 5.6, 0.08, 0.12, 'neon_' + (s > 0 ? 'cyan' : 'magenta'), { collide: false });
    inner.push({ x0: -18, x1: -12, z0: Math.min(10 * s, 34 * s), z1: Math.max(10 * s, 34 * s) });
    // east block x[12,18], passage z in [24,27]*s
    const qz0 = 24 * s, qz1 = 27 * s;
    const c0 = Math.min(10 * s, qz0), c1 = Math.max(10 * s, qz0);
    const d0 = Math.min(qz1, 34 * s), d1 = Math.max(qz1, 34 * s);
    building(12, c0, 18, c1, 13, s > 0 ? 0 : 3);
    building(12, d0, 18, d1, 14, s > 0 ? 2 : 1);
    const qc = (qz0 + qz1) / 2;
    B.box(15, 4, qc, 6, 9, 3, 'facade1', {});
    world.add(12, 4, Math.min(qz0, qz1), 18, 200, Math.max(qz0, qz1));
    B.box(15, 3.7, qc, 6.2, 0.3, 3.2, 'dark', { collide: false });
    B.box(15, 3.62, qc, 5.6, 0.08, 0.12, 'neon_amber', { collide: false });
  });

  // ---------------- Storefronts & signs ----------------
  const alleySigns = [['NOODLE 24', 'amber'], ['KAIZEN TEA', 'cyan'], ['PAWN & FIX', 'green'], ['SYNTH CLINIC', 'pink'], ['KARAOKE', 'purple'], ['RAMEN', 'red'], ['DUMPLINGS', 'amber'], ['IMPLANTS', 'teal']];
  const midSigns = [['NEXA BANK', 'blue'], ['CYBERWARE', 'cyan'], ['LUMA', 'pink'], ['ARCADE', 'purple'], ['24H MART', 'green'], ['OKAMI BAR', 'magenta'], ['GLITCH CAFE', 'teal'], ['VOLTAIC', 'amber']];
  let ai = 0, mi = 0;
  mirror((s) => {
    // Alley, west outer wall (x=-30, facing +x)
    for (const z of [14, 22, 29]) storefront('+x', -30, z * s, 4.2, { sign: alleySigns[ai++ % alleySigns.length] });
    // Alley, west inner block (x=-18, facing -x)
    for (const z of [13, 28]) storefront('-x', -18, z * s, 4, { sign: alleySigns[ai++ % alleySigns.length] });
    // Main street faces
    for (const z of [14, 29]) storefront('+x', -12, z * s, 4.4, { sign: midSigns[mi++ % midSigns.length] });
    for (const z of [17, 31]) storefront('-x', 12, z * s, 4.4, { sign: midSigns[mi++ % midSigns.length] });
    // East outer wall (under the deck)
    for (const z of [16, 30]) storefront('-x', 30, z * s, 4, { awning: false });
    // East inner block, rail side
    storefront('+x', 18, 15 * s, 4, { awning: false, sign: alleySigns[ai++ % alleySigns.length] });
  });

  // Big vertical blade signs that read down the lanes
  sign('HOTEL', 'magenta', new THREE.Vector3(-29.2, 10, 18), 1.2, '+x', { vertical: true, blade: true });
  sign('BAR', 'cyan', new THREE.Vector3(-29.2, 9, -22), 1.1, '+x', { vertical: true, blade: true });
  sign('ORBIT', 'cyan', new THREE.Vector3(29.2, 13, -18), 1.3, '-x', { vertical: true, blade: true });
  sign('NOVA', 'amber', new THREE.Vector3(29.2, 12, 20), 1.2, '-x', { vertical: true, blade: true });
  sign('LIVE', 'red', new THREE.Vector3(-12.8, 9, 26), 0.9, '+x', { vertical: true, blade: true });
  sign('TECH', 'green', new THREE.Vector3(12.8, 8.5, -26), 0.9, '-x', { vertical: true, blade: true });
  sign('MEDS', 'teal', new THREE.Vector3(-17.2, 8, -16), 0.9, '-x', { vertical: true, blade: true });
  sign('SUSHI', 'pink', new THREE.Vector3(-17.2, 8.5, 16), 0.9, '-x', { vertical: true, blade: true });
  // Large wall signs high up
  sign('KINETIK', 'blue', new THREE.Vector3(-29.9, 16, 0), 2.6, '+x', { sub: 'MOVE BEYOND', steady: true });
  sign('SHOGUN DATA', 'magenta', new THREE.Vector3(29.9, 14, 0), 2.0, '-x', { steady: true });
  sign('AZURE DEPOT', 'cyan', new THREE.Vector3(0, 8, 47.9), 1.8, '-z', { steady: true });
  sign('CRIMSON YARD', 'red', new THREE.Vector3(0, 8, -47.9), 1.8, '+z', { steady: true });
  sign('LOWER RAINLINE', 'amber', new THREE.Vector3(-15, 6.2, 34.05), 0.9, '+z', {});
  sign('LOWER RAINLINE', 'amber', new THREE.Vector3(15, 6.2, -34.05), 0.9, '-z', {});

  // Holographic billboards on the skyline
  const holos = [];
  const holo = (title, sub, c1, c2, pos, w, h, rotY, tint) => {
    const mat = holoMaterial(TX.holoAd(title, sub, c1, c2), tint, 0.8, 0.85);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.copy(pos); m.rotation.y = rotY; scene.add(m);
    holos.push(mat);
    // frame
    B.box(pos.x, pos.y - h / 2 - 0.6, pos.z, Math.abs(Math.sin(rotY)) > 0.5 ? 0.4 : w * 0.3, 0.6, Math.abs(Math.sin(rotY)) > 0.5 ? w * 0.3 : 0.4, 'dark', { collide: false });
  };
  holo('VANTALINE', 'SEASON 01 — RAINLINE', '#1b6cff', '#ff2fb4', new THREE.Vector3(0, 66, 49.5), 26, 13, Math.PI, 0xffffff);
  holo('ASCEND', 'NEURAL UPLINK — NOW 40% FASTER', '#00c2ff', '#7a2bff', new THREE.Vector3(0, 60, -49.5), 24, 12, 0, 0xffffff);
  holo('KOI//NET', 'STREAM EVERYTHING', '#ff5a3d', '#ffcc00', new THREE.Vector3(-30.5, 30, 0), 14, 7, Math.PI / 2, 0xffffff);
  holo('HALO FOODS', 'SYNTH-RAMEN. REAL TASTE.', '#ff2d7a', '#ff9a3d', new THREE.Vector3(30.5, 27, 20), 12, 6, -Math.PI / 2, 0xffffff);

  // ---------------- Rail deck (east lane) ----------------
  const DECK_Y = 4.5;
  B.box(24, 4.0, 0, 8, 0.5, 56, 'metal', { surface: 'metal', wallrun: false });
  B.box(24, 3.85, 0, 8.4, 0.15, 56.4, 'dark', { collide: false });
  // under-deck light strips
  for (const x of [21, 27]) B.box(x, 3.78, 0, 0.12, 0.06, 54, 'neon_purple', { collide: false });
  // railings: glass panels that stop movement but not bullets
  const rail = (x, z0, z1) => {
    const len = z1 - z0, cz = (z0 + z1) / 2;
    world.add(x - 0.08, DECK_Y, z0, x + 0.08, DECK_Y + 1.1, z1, { bullet: false, wallrun: false });
    B.box(x, DECK_Y, cz, 0.05, 1.0, len, 'glass', { collide: false });
    B.box(x, DECK_Y + 1.0, cz, 0.1, 0.08, len, 'dark', { collide: false });
    B.box(x, DECK_Y + 0.02, cz, 0.06, 0.05, len, 'neon_cyan', { collide: false });
  };
  rail(27.9, -28, 28);
  rail(20.1, -28, -1.6);
  rail(20.1, 1.6, 28);
  // support pillars
  for (const z of [-24, -12, 12, 24]) for (const x of [21, 27]) B.box(x, 0, z, 0.8, 4.0, 0.8, 'concrete', { surface: 'concrete', wallrun: false });
  for (const x of [21, 27]) B.box(x, 0, 0, 0.8, 4.0, 0.8, 'concrete', { wallrun: false });
  // stairs from deck ends down to the spawns
  mirror((s) => {
    B.stairs(24, 37 * s, 24, 28 * s, 0, DECK_Y, 6, 'metal', { surface: 'metal' });
    for (const x of [20.9, 27.1]) B.box(x, 0, 32.5 * s, 0.1, 1.1, 9, 'dark', { collide: false });
  });
  // stairs from deck down into the plaza (solid wedge = cover)
  B.stairs(20, 0, 11, 0, DECK_Y, 0, 3, 'metal', { surface: 'metal' });
  B.box(15.5, 0, 1.55, 9, 0.9, 0.1, 'dark', { collide: false });
  B.box(15.5, 0, -1.55, 9, 0.9, 0.1, 'dark', { collide: false });

  // Maglev track above the deck
  B.box(24, 10.4, 0, 4, 0.9, 140, 'trim', { collide: false });
  B.box(24, 11.3, 0, 0.6, 0.35, 140, 'dark', { collide: false });
  for (const x of [22.1, 25.9]) B.box(x, 10.35, 0, 0.08, 0.08, 140, 'neon_cyan', { collide: false });
  for (const z of [-36, -12, 12, 36]) {
    B.box(28, 10.4, z, 6, 0.8, 1.2, 'trim', { collide: false });
    B.box(26.5, 8.6, z, 0.6, 1.8, 0.6, 'trim', { collide: false, rotZ: 0.6 });
  }

  // ---------------- Props ----------------
  function crate(x, z, key = 'crateOrange', size = 1.3, y = 0) {
    B.box(x, y, z, size, size, size, key, { surface: 'metal', wallrun: false });
    B.box(x, y + size * 0.72, z + size / 2 + 0.01, size * 0.8, 0.05, 0.02, rng() < 0.5 ? 'neon_cyan' : 'neon_amber', { collide: false });
  }
  function barrier(x, z, w = 2.8, alongX = true) {
    B.box(x, 0, z, alongX ? w : 0.7, 0.85, alongX ? 0.7 : w, 'concrete', { surface: 'concrete', wallrun: false });
    B.box(x, 0.85, z, alongX ? w : 0.45, 0.2, alongX ? 0.45 : w, 'hazard', { surface: 'concrete', wallrun: false });
  }
  function lamp(x, z, armDir) {
    B.box(x, 0, z, 0.22, 0.4, 0.22, 'dark', { surface: 'metal', wallrun: false });
    B.cyl(x, 0.4, z, 0.07, 0.09, 6.2, 'dark', 8);
    world.add(x - 0.12, 0, z - 0.12, x + 0.12, 6.6, z + 0.12, { wallrun: false });
    B.box(x + armDir * 0.9, 6.4, z, 1.9, 0.12, 0.16, 'dark', { collide: false });
    B.box(x + armDir * 1.6, 6.25, z, 0.8, 0.12, 0.3, 'lampWhite', { collide: false });
    B.pool(x + armDir * 1.6, 0.03, z, 3.4, 3.4, 0xbfd8ff, 0.5);
    cones.push(new THREE.Vector3(x + armDir * 1.6, 6.2, z));
  }
  const cones = [];
  function hoverCar(x, z, key = 'carWhite', flip = false) {
    const y = 0.42;
    B.box(x, y, z, 2.0, 0.55, 4.4, key, { collide: false });
    B.box(x, y + 0.55, z + (flip ? 0.35 : -0.35), 1.7, 0.55, 2.4, 'glass', { collide: false });
    B.box(x, y - 0.1, z, 1.6, 0.12, 3.8, 'dark', { collide: false });
    const tail = flip ? -1 : 1;
    B.box(x, y + 0.3, z + tail * 2.21, 1.7, 0.08, 0.03, 'redLight', { collide: false });
    B.box(x, y + 0.3, z - tail * 2.21, 1.5, 0.06, 0.03, 'lampWhite', { collide: false });
    for (const sx of [-1, 1]) B.box(x + sx * 1.01, y + 0.1, z, 0.03, 0.05, 3.6, 'neon_cyan', { collide: false });
    B.pool(x, 0.03, z, 1.8, 3, COLORS.cyan, 0.6);
    world.add(x - 1.05, 0, z - 2.25, x + 1.05, 1.55, z + 2.25, { surface: 'metal', wallrun: false });
  }
  function van(x, z, text, colorKey) {
    B.box(x, 0.4, z, 2.4, 2.2, 5.6, 'carWhite', { collide: false });
    B.box(x, 1.5, z - 2.81, 2.0, 0.8, 0.03, 'glass', { collide: false });
    B.box(x, 0.25, z, 2.0, 0.15, 5.0, 'dark', { collide: false });
    for (const sx of [-1, 1]) {
      B.box(x + sx * 1.21, 0.6, z, 0.02, 0.08, 5.4, 'neon_' + colorKey, { collide: false });
      const sg = sign(text, colorKey, new THREE.Vector3(x + sx * 1.22, 1.75, z + 0.3), 0.55, sx > 0 ? '+x' : '-x', { housing: false, bg: null, steady: true, bright: 1.8 });
      sg.renderOrder = 1;
    }
    B.box(x, 0.85, z + 2.81, 2.0, 0.08, 0.02, 'redLight', { collide: false });
    B.pool(x, 0.03, z, 2.2, 3.4, COLORS[colorKey], 0.5);
    world.add(x - 1.2, 0, z - 2.8, x + 1.2, 2.6, z + 2.8, { surface: 'metal', wallrun: true });
  }
  function planter(x, z, w = 2.8, d = 1.3) {
    B.box(x, 0, z, w, 0.95, d, 'concrete', { surface: 'concrete', wallrun: false });
    B.box(x, 0.95, z, w - 0.2, 0.05, d - 0.2, 'dark', { collide: false });
    for (let i = 0; i < 5; i++) {
      const g = new THREE.IcosahedronGeometry(0.35 + rng() * 0.25, 0);
      g.scale(1, 0.8 + rng() * 0.8, 1);
      g.translate(x + (rng() - 0.5) * (w - 0.7), 1.25, z + (rng() - 0.5) * (d - 0.6));
      B.add('plant', g);
    }
    B.box(x, 0.3, z + d / 2 + 0.005, w * 0.9, 0.04, 0.01, 'neon_teal', { collide: false });
    B.box(x, 0.3, z - d / 2 - 0.005, w * 0.9, 0.04, 0.01, 'neon_teal', { collide: false });
  }
  function vending(x, z, face, colorKey) {
    const fw = face[1] === 'x';
    B.box(x, 0, z, fw ? 0.8 : 1.0, 2.0, fw ? 1.0 : 0.8, 'paint', { surface: 'metal', wallrun: false });
    const sgn = face[0] === '+' ? 1 : -1;
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.5), new THREE.MeshBasicMaterial({ map: TX.storefront(500 + Math.floor(x * 7 + z), new THREE.Color(COLORS[colorKey]).getHSL({}).h * 360), color: new THREE.Color(1.6, 1.6, 1.6), fog: true }));
    f.position.set(x + (fw ? sgn * 0.41 : 0), 1.1, z + (fw ? 0 : sgn * 0.41)); f.rotation.y = FACE_ROT[face];
    scene.add(f);
    B.pool(x + (fw ? sgn * 1.2 : 0), 0.03, z + (fw ? 0 : sgn * 1.2), 1.3, 1.3, COLORS[colorKey], 0.6);
  }
  function stall(x, z, key) {
    // table + posts + canopy + lanterns, facing +x (alley along west wall)
    B.box(x, 0, z, 1.2, 0.95, 2.8, 'trim', { surface: 'metal', wallrun: false });
    for (const dz of [-1.35, 1.35]) for (const dx of [-0.55, 0.55]) B.box(x + dx, 0.95, z + dz, 0.06, 1.7, 0.06, 'dark', { collide: false });
    B.box(x + 0.2, 2.75, z, 1.9, 0.05, 3.2, key, { collide: false, rotZ: 0.18 });
    for (let i = 0; i < 4; i++) {
      const g = new THREE.SphereGeometry(0.13, 10, 8); g.scale(1, 1.3, 1);
      g.translate(x + 0.95, 2.35, z - 1.2 + i * 0.8);
      B.add('warm', g);
    }
    for (let i = 0; i < 6; i++) B.box(x + (rng() - 0.5) * 0.8, 0.95, z + (rng() - 0.5) * 2.4, 0.25, 0.18, 0.25, rng() < 0.5 ? 'crateOrange' : 'neon_amber', { collide: false });
    B.pool(x + 1.2, 0.03, z, 2.2, 2.6, 0xffa040, 0.6);
  }

  // Main street
  mirror((s) => {
    hoverCar(-6.5, 19 * s, s > 0 ? 'carWhite' : 'carRed', s < 0);
    van(6.5, 25 * s, s > 0 ? 'ORBITAL FREIGHT' : 'KAZE COURIER', s > 0 ? 'cyan' : 'magenta');
    barrier(0, 31 * s, 3.2);
    barrier(-3, 13 * s, 2.6);
    barrier(8.6, 13.5 * s, 2.2, false);
    lamp(-10.4, 15 * s, 1); lamp(10.4, 22 * s, -1); lamp(-10.4, 30 * s, 1);
    vending(11.2, 12.5 * s, '-x', 'cyan');
    vending(-11.2, 23 * s, '+x', 'pink');
  });
  // Alley (market)
  mirror((s) => {
    stall(-28.6, 26 * s, 'fabricRed');
    stall(-28.6, 17 * s, 'fabricBlue');
    crate(-20.2, 29.5 * s, 'crateTeal'); crate(-20.2, 28.2 * s, 'crateOrange'); crate(-20.2, 28.85 * s, 'crateTeal', 1.0, 1.3);
    crate(-21.0, 13 * s, 'crateOrange'); crate(-19.6, 13 * s, 'crateOrange', 1.2);
    // dumpster
    B.box(-19.2, 0, 19 * s, 1.4, 1.3, 2.4, 'crateTeal', { surface: 'metal', wallrun: false });
    B.box(-19.2, 1.3, 19 * s, 1.5, 0.1, 2.5, 'dark', { collide: false });
  });
  // Under deck ground: crates + vending
  mirror((s) => {
    crate(28.8, 20 * s, 'crateTeal'); crate(28.8, 18.6 * s, 'crateOrange', 1.2);
    crate(19, 31 * s, 'crateOrange', 1.1);
    vending(29.5, 8 * s, '-x', 'green');
  });
  // Plaza
  mirror((s) => {
    planter(-6.5, 6 * s); planter(6.5, 6 * s);
    planter(-24, 7.5 * s, 1.3, 2.8);
    crate(25.5, 6.5 * s, 'crateTeal', 1.3);
  });
  // Info kiosk west of center
  B.box(-20, 0, 0, 1.8, 2.8, 3.4, 'paint', { surface: 'metal' });
  for (const sx of [-1, 1]) {
    const k = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.6), holoMaterial(TX.holoAd('INFO', 'RAINLINE DISTRICT MAP', '#0a4fd8', '#00c2ff'), 0xffffff, 1.3, 1));
    k.position.set(-20 + sx * 0.91, 1.7, 0); k.rotation.y = sx * Math.PI / 2; scene.add(k); holos.push(k.material);
  }
  B.box(-20, 2.8, 0, 2.0, 0.1, 3.6, 'neon_cyan', { collide: false });

  // Spawn zones: depot detail and energy barriers.
  const barriers = [];
  mirror((s) => {
    const team = s > 0 ? 0 : 1;
    const col = team === 0 ? 'cyan' : 'red';
    // back garage doors
    for (const x of [-20, 20]) {
      const doorZ = 47.95 * s;
      const door = new THREE.Mesh(new THREE.PlaneGeometry(6, 4), new THREE.MeshStandardMaterial({ map: TX.metalPanels(41).map, roughness: 0.6, metalness: 0.6, color: 0x8890a0 }));
      door.position.set(x, 2, doorZ); door.rotation.y = s > 0 ? Math.PI : 0; door.receiveShadow = true; scene.add(door);
      B.box(x, 4.05, 47.9 * s, 6.4, 0.12, 0.2, 'neon_' + col, { collide: false });
      B.pool(x, 0.03, 45.5 * s, 3.4, 2.5, TEAM_COLORS[team], 0.5);
    }
    crate(-27, 44 * s, 'crateTeal'); crate(27.5, 44 * s, 'crateOrange');
    // barrier collider (enabled during the prep phase)
    const bx = world.add(-30, 0, 38.4 * s - 0.15, 30, 8, 38.4 * s + 0.15, { wallrun: false, tag: 'barrier' });
    barriers.push(bx);
  });
  const barrierMat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, colA: { value: TEAM_COLORS[0].clone().multiplyScalar(1.5) }, colB: { value: TEAM_COLORS[1].clone().multiplyScalar(1.5) }, fade: { value: 1 }, hex: { value: TX.hexGrid('#ffffff') } },
    vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv=uv; vec4 w = modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float time; uniform vec3 colA; uniform vec3 colB; uniform float fade; uniform sampler2D hex; varying vec2 vUv; varying vec3 vW;
      void main(){ vec3 c = vW.z > 0.0 ? colA : colB; float h = texture2D(hex, vec2(vW.x, vW.y)*0.5 + vec2(0.0, time*0.05)).r;
      float band = smoothstep(0.0, 0.15, vUv.y) * (1.0 - vUv.y);
      float scan = 0.5 + 0.5*sin(vW.y*6.0 - time*4.0);
      float a = (0.035 + h*0.14 + scan*0.035) * band * fade;
      gl_FragColor = vec4(c * (0.5 + h * 0.7), a); }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const barrierMeshes = [];
  mirror((s) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(60, 8), barrierMat);
    m.position.set(0, 4, 38.4 * s); scene.add(m); barrierMeshes.push(m);
  });

  // ---------------- Uplink (objective) ----------------
  const uplink = buildUplink(scene, B, world);

  // ---------------- Steam vents & cables ----------------
  const vents = [new THREE.Vector3(-24.5, 0, 22), new THREE.Vector3(-24.5, 0, -22), new THREE.Vector3(3, 0, 20), new THREE.Vector3(-3, 0, -20), new THREE.Vector3(24, 0, 30.5), new THREE.Vector3(24, 0, -30.5), new THREE.Vector3(12.5, 0, 8.5)];
  for (const v of vents) {
    const g = new THREE.CircleGeometry(0.55, 16); g.rotateX(-Math.PI / 2); g.translate(v.x, 0.015, v.z);
    B.add('dark', g);
  }
  // Hanging cables across the alley with lanterns
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.6 });
  const lanternPts = [];
  mirror((s) => {
    for (const z of [8, 16, 25, 33]) {
      const a = new THREE.Vector3(-29.8, 7.5 + rng() * 1.5, z * s), b = new THREE.Vector3(-18.2, 6.8 + rng() * 2, (z + (rng() - 0.5) * 3) * s);
      const mid = a.clone().lerp(b, 0.5); mid.y -= 1.4;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.025, 4), cableMat);
      scene.add(tube);
      for (let i = 1; i < 6; i++) lanternPts.push(curve.getPoint(i / 6).add(new THREE.Vector3(0, -0.3, 0)));
    }
    // over main street
    for (const z of [20, 28]) {
      const a = new THREE.Vector3(-12, 9, z * s), b = new THREE.Vector3(12, 8.5, (z + 2) * s);
      const mid = a.clone().lerp(b, 0.5); mid.y -= 2;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.03, 4), cableMat));
      for (let i = 1; i < 10; i++) lanternPts.push(curve.getPoint(i / 10).add(new THREE.Vector3(0, -0.25, 0)));
    }
  });
  const lanternColors = [0xff4060, 0xffa030, 0xff60c0, 0x40d0ff];
  for (const p of lanternPts) {
    const g = new THREE.SphereGeometry(0.16, 10, 8); g.scale(1, 1.35, 1); g.translate(p.x, p.y, p.z);
    B.add(rng() < 0.5 ? 'warm' : 'neon_red', g);
  }
  // Pipes and AC units on the alley walls
  mirror((s) => {
    for (const z of [11, 20, 31]) {
      B.box(-29.6, 6 + rng() * 4, z * s, 0.8, 0.7, 1.1, 'metal', { collide: false });
      B.box(-17.6, 6 + rng() * 4, (z + 2) * s, 0.8, 0.7, 1.1, 'metal', { collide: false });
    }
    B.cyl(-29.75, 0, 9.5 * s, 0.12, 0.12, 14, 'trim', 8);
    B.cyl(-17.75, 0, 33 * s, 0.1, 0.1, 15, 'trim', 8);
  });

  // ---------------- Lights ----------------
  const L = (color, intensity, pos, distance = 22, minQ = 0) => {
    const l = new THREE.PointLight(color, intensity, distance, 2);
    l.position.copy(pos);
    l.userData.minQ = minQ;
    l.userData.base = intensity;
    scene.add(l);
    lights.push(l);
    return l;
  };
  L(0xff8a3a, 55, new THREE.Vector3(-24, 4.5, 22), 20);
  L(0xff4fb8, 55, new THREE.Vector3(-24, 4.5, -22), 20);
  L(0x7fb4ff, 60, new THREE.Vector3(9, 6, 22), 22);
  L(0x4fe0ff, 60, new THREE.Vector3(-9, 6, -22), 22);
  L(0x9a5bff, 45, new THREE.Vector3(24, 3.2, 14), 18, 1);
  L(0xff3dbb, 45, new THREE.Vector3(24, 3.2, -14), 18, 1);
  L(0x35d6ff, 70, new THREE.Vector3(0, 6, 43), 24, 1);
  L(0xff3d5a, 70, new THREE.Vector3(0, 6, -43), 24, 1);
  L(0xffb070, 40, new THREE.Vector3(-14, 5, 9), 18, 2);
  L(0xff40a0, 40, new THREE.Vector3(14, 5, -9), 18, 2);
  uplink.light = L(0xbfe8ff, 50, new THREE.Vector3(0, 5, 0), 22);

  // Light cones under street lamps
  const coneMat = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(0xbfd8ff) } },
    vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 color; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(abs(dot(vN, vV)), 1.5); gl_FragColor = vec4(color, 0.09 * vY * vY * f); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const coneGeo = new THREE.CylinderGeometry(0.25, 2.4, 6.2, 20, 1, true); coneGeo.translate(0, -3.1, 0);
  for (const c of cones) { const m = new THREE.Mesh(coneGeo, coneMat); m.position.copy(c); scene.add(m); }

  const meshes = B.build(scene, glowTex);

  // ---------------- Train ----------------
  const train = buildTrain(scene);

  // ---------------- Navigation nodes ----------------
  const nav = [];
  const N = (x, z, y = 0, tag = null) => { nav.push({ x, y, z, tag }); return nav.length - 1; };
  const links = [];
  const mirrorNodes = (list) => { for (const [x, z, y, tag] of list) { N(x, z, y, tag ? tag + 'A' : null); N(x, -z, y, tag ? tag + 'B' : null); } };
  mirrorNodes([
    [-22, 43, 0, 'spawn'], [-8, 43, 0, 'spawn'], [0, 43, 0, 'spawn'], [8, 43, 0, 'spawn'], [22, 43, 0, 'spawn'],
    [-24.5, 36], [-4, 35], [4, 35], [19.5, 36], [28.6, 36],
    [-24.5, 31], [-24.5, 27, 0, 'laneL'], [-23, 21.5], [-24.5, 15], [-24, 9.5],
    [-15, 21.5], [-9, 21.5],
    [0, 26, 0, 'laneM'], [-3.5, 17], [3.5, 17], [-8.5, 26], [8.8, 18], [9, 25.5], [3, 9.5],
    [15, 25.5], [19.5, 25.5], [19.5, 18, 0, 'laneR'], [19.5, 8], [24, 18], [24, 8], [28.4, 12],
    [-14, 4], [-26, 3.5], [14, 4.5], [24, 4], [-9, 3], [9, 3], [0, 4],
  ]);
  // Deck (y = 4.5)
  const deckIdsA = [N(24, 26, DECK_Y), N(24, 15, DECK_Y, 'deckA'), N(24, 6, DECK_Y)];
  const deckIdsB = [N(24, -26, DECK_Y), N(24, -15, DECK_Y, 'deckB'), N(24, -6, DECK_Y)];
  const deckMid = N(24, 0, DECK_Y);
  const deckEdge = N(21.2, 0, DECK_Y);
  const stairBotA = N(24, 37.6, 0), stairBotB = N(24, -37.6, 0);
  const plazaStairBot = N(10.2, 0, 0);
  // Uplink: nodes ring the central pylon (its collider fills the very center).
  for (const [x, z] of [[0, 1.9], [0, -1.9], [1.9, 0], [-1.9, 0]]) N(x, z, 0.25, 'uplink');
  links.push([deckIdsA[0], stairBotA], [deckIdsB[0], stairBotB], [deckEdge, plazaStairBot], [deckEdge, deckMid]);

  // Spawn points
  const spawns = [[], []];
  for (const [x] of [[-22], [-8], [0], [8], [22]]) {
    spawns[0].push(new THREE.Vector3(x, 0.01, 43 + (Math.abs(x) > 10 ? 0 : 1.5)));
    spawns[1].push(new THREE.Vector3(x, 0.01, -43 - (Math.abs(x) > 10 ? 0 : 1.5)));
  }

  // Menu fly-through camera path
  const cinematic = [
    { p: new THREE.Vector3(-24, 2.2, 34), l: new THREE.Vector3(-24, 3, 10) },
    { p: new THREE.Vector3(-22, 3.5, 12), l: new THREE.Vector3(0, 2, 0) },
    { p: new THREE.Vector3(-6, 3, -8), l: new THREE.Vector3(10, 4, -2) },
    { p: new THREE.Vector3(14, 6.5, -6), l: new THREE.Vector3(24, 5, 20) },
    { p: new THREE.Vector3(24, 6.2, 20), l: new THREE.Vector3(0, 3, 30) },
    { p: new THREE.Vector3(6, 2.4, 36), l: new THREE.Vector3(-4, 3, 10) },
  ];

  let t = 0;
  function update(dt) {
    t += dt;
    for (const h of holos) h.uniforms.time.value = t;
    barrierMat.uniforms.time.value = t;
    for (const f of flickers) {
      const k = Math.sin(t * f.rate + f.phase) > 0.97 ? (Math.random() < 0.5 ? 0.15 : 1) : 1;
      f.mat.color.setScalar(f.base * k);
    }
    uplink.update(dt, t);
    train.update(dt, t);
  }

  function setBarriers(on) {
    for (const b of barriers) b.enabled = on;
    barrierMat.uniforms.fade.value = on ? 1 : 0;
    for (const m of barrierMeshes) m.visible = on;
  }

  return {
    name: 'RAINLINE', M, meshes, lights, spawns, nav, links, uplink, vents, update, setBarriers, cinematic, barriers,
    spawnYaw: [0, Math.PI], groundMat: M.asphalt, bounds: { minx: -30, maxx: 30, minz: -48, maxz: 48 }, train,
  };
}

function buildUplink(scene, B, world) {
  const group = new THREE.Group();
  scene.add(group);
  // dais
  B.cyl(0, 0, 0, 3.3, 3.45, 0.25, 'dark', 48);
  world.add(-2.9, 0, -2.9, 2.9, 0.25, 2.9, { surface: 'metal', wallrun: false });
  B.cyl(0, 0.25, 0, 0.55, 0.7, 1.0, 'trim', 16);
  world.add(-0.5, 0, -0.5, 0.5, 1.25, 0.5, { surface: 'metal', wallrun: false });
  // emissive ring on dais
  const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xbfe8ff).multiplyScalar(3), fog: true });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3.3, 0.05, 6, 96), ringMat);
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.26; group.add(ring);
  // progress ring on the ground
  const progMat = new THREE.ShaderMaterial({
    uniforms: { progress: { value: 0 }, color: { value: new THREE.Color(1, 1, 1) }, time: { value: 0 }, contested: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform float progress; uniform vec3 color; uniform float time; uniform float contested; varying vec2 vUv;
      void main(){ vec2 p = vUv*2.0-1.0; float r = length(p); float a = atan(p.x, -p.y)/6.28318+0.5;
        float ring = smoothstep(0.86,0.88,r)*smoothstep(1.0,0.98,r);
        float seg = step(0.15, fract(a*48.0));
        float fill = step(a, progress);
        vec3 c = mix(vec3(0.5,0.6,0.7), color, fill);
        float pulse = contested > 0.5 ? 0.5+0.5*sin(time*14.0) : 1.0;
        float alpha = ring*seg*(0.25+0.75*fill)*pulse;
        float inner = smoothstep(0.84,0.0,r)*0.06*(0.6+0.4*sin(r*30.0-time*3.0));
        gl_FragColor = vec4(c*2.5, alpha + inner); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const prog = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 6.6), progMat);
  prog.rotation.x = -Math.PI / 2; prog.position.y = 0.27; group.add(prog);
  // floating core
  const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xbfe8ff).multiplyScalar(2.5), wireframe: true, fog: true });
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), coreMat);
  core.position.y = 2.2; group.add(core);
  const innerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xbfe8ff).multiplyScalar(5), fog: true });
  const inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), innerMat);
  inner.position.y = 2.2; group.add(inner);
  // light beam to the sky
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(0xbfe8ff) }, time: { value: 0 }, on: { value: 0.3 } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 color; uniform float time; uniform float on; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ float f = pow(abs(dot(vN,vV)), 2.0); float fade = (1.0 - vUv.y); float n = 0.7+0.3*sin(vUv.y*80.0 - time*6.0);
        gl_FragColor = vec4(color*1.6, f*fade*n*0.35*on); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 80, 16, 1, true), beamMat);
  beam.position.y = 41.2; group.add(beam);

  const state = { team: -1, progress: 0, contested: false, online: false, color: new THREE.Color(0xbfe8ff) };
  const neutral = new THREE.Color(0xbfe8ff);
  const api = {
    pos: new THREE.Vector3(0, 0, 0), radius: 3.3, light: null,
    set(team, progress, contested, online, teamColors) {
      state.team = team; state.progress = progress; state.contested = contested; state.online = online;
      const target = team >= 0 ? teamColors[team] : neutral;
      state.color.copy(target);
    },
    update(dt, t) {
      core.rotation.y += dt * (state.online ? 1.6 : 0.4);
      core.rotation.x += dt * 0.5;
      inner.rotation.y -= dt * 2.5;
      core.position.y = inner.position.y = 2.2 + Math.sin(t * 1.5) * 0.12;
      coreMat.color.copy(state.color).multiplyScalar(state.online ? 1.5 : 0.6);
      innerMat.color.copy(state.color).multiplyScalar(state.online ? 2.4 : 0.9);
      ringMat.color.copy(state.color).multiplyScalar(state.online ? 3 : 0.8);
      progMat.uniforms.progress.value = state.progress;
      progMat.uniforms.color.value.copy(state.color);
      progMat.uniforms.time.value = t;
      progMat.uniforms.contested.value = state.contested ? 1 : 0;
      beamMat.uniforms.color.value.copy(state.color);
      beamMat.uniforms.time.value = t;
      beamMat.uniforms.on.value = state.online ? 1 : 0.15;
      if (api.light) { api.light.color.copy(state.color); api.light.intensity = api.light.userData.base * (state.online ? 1 : 0.4); }
    },
  };
  return api;
}

function buildTrain(scene) {
  const group = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: 0xd8dde6, roughness: 0.25, metalness: 0.7, envMapIntensity: 1.5 });
  const win = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.85, 0.6).multiplyScalar(2.2), fog: true });
  const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3ee0ff).multiplyScalar(4), fog: true });
  for (let i = 0; i < 4; i++) {
    const car = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.6, 15), body);
    car.position.set(0, 0, i * 15.6);
    car.castShadow = true;
    group.add(car);
    for (const sx of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(13, 0.8), win);
      w.position.set(sx * 1.61, 0.4, i * 15.6); w.rotation.y = sx * Math.PI / 2; group.add(w);
      const s = new THREE.Mesh(new THREE.PlaneGeometry(14.6, 0.12), strip);
      s.position.set(sx * 1.61, -0.6, i * 15.6); s.rotation.y = sx * Math.PI / 2; group.add(s);
    }
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), body);
  nose.scale.set(1, 0.8, 2.2); nose.rotation.x = -Math.PI / 2; nose.position.set(0, 0, -7.5); group.add(nose);
  group.position.set(24, 12.9, -400);
  group.visible = false;
  scene.add(group);
  let timer = 12, running = false, dir = 1;
  const api = {
    group, justStarted: false,
    update(dt) {
      api.justStarted = false;
      if (!running) {
        timer -= dt;
        if (timer <= 0) { running = true; dir = Math.random() < 0.5 ? 1 : -1; group.position.z = -170 * dir; group.rotation.y = dir > 0 ? Math.PI : 0; group.visible = true; api.justStarted = true; }
        return;
      }
      group.position.z += dir * 55 * dt;
      if (Math.abs(group.position.z) > 180) { running = false; group.visible = false; timer = 30 + Math.random() * 20; }
    },
  };
  return api;
}
