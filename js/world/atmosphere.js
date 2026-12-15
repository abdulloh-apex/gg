// Sky, distant skyline, rain, splashes, steam and flying traffic.
import * as THREE from 'three';
import * as TX from './textures.js';
import { mulberry32 } from '../core/util.js';
import { worldUV } from './builder.js';

export function buildAtmosphere(scene, map, M, quality) {
  const rng = mulberry32(99);
  const updaters = [];
  const uTime = { value: 0 };
  const uCam = { value: new THREE.Vector3() };
  const uScale = { value: 400 };

  // ---- Sky dome ----
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(600, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: { time: uTime },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `uniform float time; varying vec3 vDir;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }
        void main(){
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 zen = vec3(0.012,0.014,0.03);
          vec3 hor = vec3(0.16,0.07,0.17);
          vec3 col = mix(hor, zen, pow(h, 0.45));
          vec2 uv = vDir.xz / max(0.08, vDir.y) * 0.6;
          float c = fbm(uv + vec2(time*0.01, time*0.004));
          float cl = smoothstep(0.35, 0.85, c);
          vec3 cloudCol = mix(vec3(0.22,0.09,0.2), vec3(0.05,0.05,0.09), pow(h,0.5));
          col = mix(col, cloudCol, cl * smoothstep(0.0, 0.15, h) * 0.85);
          col += vec3(0.25,0.08,0.18) * exp(-h*9.0) * 0.6;
          gl_FragColor = vec4(col, 1.0);
        }`,
      side: THREE.BackSide, depthWrite: false, fog: false,
    }),
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);
  updaters.push((cam) => sky.position.copy(cam));

  // ---- Far skyline band ----
  const skyTex = TX.skyline();
  skyTex.repeat.set(5, 1);
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(420, 420, 170, 64, 1, true),
    new THREE.MeshBasicMaterial({ map: skyTex, transparent: true, side: THREE.BackSide, fog: false, color: new THREE.Color(0.55, 0.5, 0.75), depthWrite: false }),
  );
  band.position.y = 60;
  band.renderOrder = -9;
  scene.add(band);
  updaters.push((cam) => { band.position.x = cam.x; band.position.z = cam.z; });

  // ---- Mid-distance towers (instanced, fogged) ----
  const towerGroups = [];
  const variants = [[14, 60, 14], [20, 90, 16], [12, 120, 12], [24, 45, 20]];
  variants.forEach(([w, h, d], vi) => {
    const g = new THREE.BoxGeometry(w, h, d);
    worldUV(g, w, h, d, 16, 14, vi * 3.3, 0);
    g.translate(0, h / 2, 0);
    const count = quality >= 1 ? 18 : 10;
    const mesh = new THREE.InstancedMesh(g, M['facade' + (vi % 4)], count);
    const m4 = new THREE.Matrix4();
    let n = 0;
    while (n < count) {
      const a = rng() * Math.PI * 2, r = 75 + rng() * 140;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.abs(x) < 62 && Math.abs(z) < 75) continue;
      m4.makeRotationY(Math.floor(rng() * 4) * Math.PI / 2);
      m4.setPosition(x, -2 - rng() * 20, z);
      mesh.setMatrixAt(n++, m4);
    }
    mesh.castShadow = false; mesh.receiveShadow = false;
    scene.add(mesh);
    towerGroups.push(mesh);
  });
  // Red aviation beacons on a few far towers
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.3, 0.3), fog: false });
  const beacons = [];
  for (let i = 0; i < 14; i++) {
    const a = rng() * Math.PI * 2, r = 120 + rng() * 150;
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.6, 6, 4), beaconMat.clone());
    b.position.set(Math.cos(a) * r, 70 + rng() * 80, Math.sin(a) * r);
    b.userData.phase = rng() * 6;
    scene.add(b); beacons.push(b);
  }
  updaters.push((cam, t) => { for (const b of beacons) b.material.color.setRGB(Math.sin(t * 2 + b.userData.phase) > 0.6 ? 5 : 0.2, 0.2, 0.2); });

  // ---- Rain ----
  const rainCount = [2500, 5000, 8000][quality] ?? 5000;
  const BOX = new THREE.Vector3(44, 26, 44);
  {
    const pos = new Float32Array(rainCount * 2 * 3);
    const end = new Float32Array(rainCount * 2);
    for (let i = 0; i < rainCount; i++) {
      const x = rng(), y = rng(), z = rng();
      for (let k = 0; k < 2; k++) {
        pos.set([x, y, z], (i * 2 + k) * 3);
        end[i * 2 + k] = k;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { time: uTime, cam: uCam, box: { value: BOX } },
      vertexShader: `uniform float time; uniform vec3 cam; uniform vec3 box; attribute float aEnd; varying float vA;
        void main(){
          vec3 s = position;
          float speed = 22.0 + s.x * 8.0;
          vec3 p;
          p.y = mod(s.y * box.y - time * speed, box.y);
          p.x = s.x * box.x; p.z = s.z * box.z;
          vec3 origin = cam - box * 0.5;
          p.xz = origin.xz + mod(p.xz - origin.xz + p.y * vec2(0.12, 0.05), box.xz);
          p.y += origin.y + 4.0;
          vec3 vel = vec3(-0.12, -1.0, -0.05) * speed;
          p += vel * 0.03 * aEnd;
          vA = (1.0 - aEnd) * 0.5 + 0.08;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vA *= smoothstep(30.0, 4.0, -mv.z) * smoothstep(0.0, 1.5, p.y);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(0.62, 0.7, 0.9, vA * 0.55); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const rain = new THREE.LineSegments(g, mat);
    rain.frustumCulled = false;
    rain.renderOrder = 5;
    scene.add(rain);
  }

  // ---- Splashes on the ground ----
  const splashCount = quality >= 1 ? 900 : 400;
  {
    const pos = new Float32Array(splashCount * 3);
    for (let i = 0; i < splashCount; i++) pos.set([rng(), rng(), rng()], i * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.ShaderMaterial({
      uniforms: { time: uTime, cam: uCam, scale: uScale },
      vertexShader: `uniform float time; uniform vec3 cam; uniform float scale; varying float vA;
        void main(){
          vec3 s = position; float ph = fract(time * (1.2 + s.y) + s.y * 17.0);
          float cyc = floor(time * (1.2 + s.y) + s.y * 17.0);
          vec2 jitter = fract(vec2(sin(cyc*12.9+s.x*7.0), cos(cyc*7.3+s.z*5.0))*43758.5);
          vec2 xz = cam.xz - 18.0 + mod((s.xz + jitter) * 36.0 - (cam.xz - 18.0), 36.0);
          vec4 mv = modelViewMatrix * vec4(xz.x, 0.03, xz.y, 1.0);
          vA = (1.0 - ph) * smoothstep(26.0, 3.0, -mv.z);
          gl_PointSize = (0.08 + ph * 0.22) * scale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying float vA; void main(){ vec2 p = gl_PointCoord*2.0-1.0; p.y *= 2.2; float r = length(p);
        float ring = smoothstep(0.65,0.85,r)*smoothstep(1.0,0.85,r); gl_FragColor = vec4(0.7,0.8,1.0, ring*vA*0.6); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false;
    scene.add(pts);
  }

  // ---- Steam vents ----
  {
    const per = 26;
    const count = map.vents.length * per;
    const pos = new Float32Array(count * 3), seed = new Float32Array(count);
    map.vents.forEach((v, vi) => {
      for (let i = 0; i < per; i++) { pos.set([v.x, v.y, v.z], (vi * per + i) * 3); seed[vi * per + i] = rng(); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { time: uTime, scale: uScale, map: { value: TX.glow('rgba(255,255,255,1)', 64) } },
      vertexShader: `uniform float time; uniform float scale; attribute float aSeed; varying float vA;
        void main(){
          float ph = fract(time * 0.18 + aSeed);
          vec3 p = position;
          p.y += ph * 5.5;
          p.x += sin(aSeed * 40.0 + time * 0.7) * ph * 1.2 + ph * 1.0;
          p.z += cos(aSeed * 23.0 + time * 0.5) * ph * 1.0;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vA = sin(ph * 3.14159) * 0.16;
          gl_PointSize = (0.8 + ph * 3.5) * scale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform sampler2D map; varying float vA; void main(){ float a = texture2D(map, gl_PointCoord).a * vA; gl_FragColor = vec4(0.62,0.6,0.72, a); }`,
      transparent: true, depthWrite: false,
    });
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 4;
    scene.add(pts);
  }

  // ---- Flying traffic ----
  const flyCount = 46;
  const flyGeo = new THREE.BoxGeometry(1.6, 0.55, 3.6);
  const flyMat = new THREE.MeshStandardMaterial({ color: 0x1a1c22, metalness: 0.8, roughness: 0.3 });
  const flyers = new THREE.InstancedMesh(flyGeo, flyMat, flyCount);
  const headGeo = new THREE.BoxGeometry(1.2, 0.12, 0.1);
  headGeo.translate(0, 0, -1.85);
  const tailGeo = new THREE.BoxGeometry(1.4, 0.12, 0.1);
  tailGeo.translate(0, 0, 1.85);
  const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5, 4.4), fog: true }), flyCount);
  const tails = new THREE.InstancedMesh(tailGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.4, 0.6), fog: true }), flyCount);
  const lanes = [];
  for (let i = 0; i < flyCount; i++) {
    const lane = i % 3;
    lanes.push({
      r: [95, 140, 190][lane] + rng() * 20,
      y: [34, 52, 74][lane] + rng() * 8,
      speed: (rng() < 0.5 ? 1 : -1) * (0.05 + rng() * 0.05) * (1.4 - lane * 0.25),
      a: rng() * Math.PI * 2,
      wob: rng() * 6,
    });
  }
  for (const m of [flyers, heads, tails]) { m.frustumCulled = false; scene.add(m); }
  const dummy = new THREE.Object3D();
  updaters.push((cam, t, dt) => {
    for (let i = 0; i < flyCount; i++) {
      const L = lanes[i];
      L.a += L.speed * dt;
      dummy.position.set(Math.cos(L.a) * L.r, L.y + Math.sin(t * 0.5 + L.wob) * 1.5, Math.sin(L.a) * L.r);
      dummy.rotation.set(0, -L.a + (L.speed > 0 ? Math.PI : 0), 0);
      dummy.updateMatrix();
      flyers.setMatrixAt(i, dummy.matrix); heads.setMatrixAt(i, dummy.matrix); tails.setMatrixAt(i, dummy.matrix);
    }
    flyers.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = tails.instanceMatrix.needsUpdate = true;
  });

  let t = 0;
  return {
    update(dt, camPos, viewportH) {
      t += dt;
      uTime.value = t;
      uCam.value.copy(camPos);
      uScale.value = viewportH * 0.5;
      for (const u of updaters) u(camPos, t, dt);
    },
  };
}
