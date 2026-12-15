// Renderer, post-processing, planar reflections, environment lighting and quality scaling.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { setMaxAnisotropy } from '../world/textures.js';

export const QUALITY = [
  { name: 'Low', pr: 0.8, shadow: 1024, msaa: 0, refl: false, lights: 0, bloomRes: 0.35 },
  { name: 'Medium', pr: 1.0, shadow: 2048, msaa: 4, refl: false, lights: 1, bloomRes: 0.5 },
  { name: 'High', pr: 1.5, shadow: 2048, msaa: 4, refl: true, lights: 2, bloomRes: 0.5 },
];

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 }, damage: { value: 0 }, vignette: { value: 0.45 },
    ca: { value: 0.0012 }, res: { value: new THREE.Vector2(1, 1) }, flash: { value: new THREE.Color(0, 0, 0) },
    desat: { value: 0 }, speed: { value: 0 }, heal: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time; uniform float damage; uniform float vignette; uniform float ca; uniform vec2 res; uniform vec3 flash; uniform float desat; uniform float speed; uniform float heal;
    varying vec2 vUv;
    void main(){
      vec2 uv = vUv; vec2 c = uv - 0.5; float d = length(c);
      float caAmt = ca + speed * 0.004 + damage * 0.006;
      vec2 off = c * caAmt * (0.5 + d * 2.0);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + off).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - off).b;
      float l = dot(col, vec3(0.299,0.587,0.114));
      col = mix(col, col * vec3(0.9, 1.0, 1.1), (1.0 - l) * 0.35);
      col = mix(col, col * vec3(1.06, 1.0, 0.94), l * 0.25);
      col = mix(vec3(l), col, 1.0 - desat);
      col *= mix(1.0, smoothstep(0.95, 0.22, d), vignette);
      col = mix(col, vec3(0.55, 0.02, 0.06), clamp(damage,0.0,1.0) * smoothstep(0.2, 0.75, d));
      col = mix(col, vec3(0.1, 0.9, 0.6), heal * smoothstep(0.35, 0.8, d) * 0.35);
      float g = fract(sin(dot(uv * res + fract(time) * 91.0, vec2(12.9898, 78.233))) * 43758.5453);
      col += (g - 0.5) * 0.018;
      col += flash;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

class PlanarReflection {
  constructor() {
    this.rt = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType });
    this.texture = this.rt.texture;
    this.textureMatrix = new THREE.Matrix4();
    this.cam = new THREE.PerspectiveCamera();
    this.cam.layers.set(0);
    this.enabled = false;
    this._v = {
      n: new THREE.Vector3(0, 1, 0), view: new THREE.Vector3(), target: new THREE.Vector3(), look: new THREE.Vector3(),
      rot: new THREE.Matrix4(), plane: new THREE.Plane(), clip: new THREE.Vector4(), q: new THREE.Vector4(),
      camPos: new THREE.Vector3(), reflPos: new THREE.Vector3(0, 0, 0),
    };
  }
  setSize(w, h) { this.rt.setSize(Math.max(64, w), Math.max(64, h)); }
  render(renderer, scene, camera) {
    const v = this._v, vc = this.cam;
    v.camPos.setFromMatrixPosition(camera.matrixWorld);
    v.view.subVectors(v.reflPos, v.camPos);
    if (v.view.dot(v.n) > 0) return;
    v.view.reflect(v.n).negate().add(v.reflPos);
    v.rot.extractRotation(camera.matrixWorld);
    v.look.set(0, 0, -1).applyMatrix4(v.rot).add(v.camPos);
    v.target.subVectors(v.reflPos, v.look).reflect(v.n).negate().add(v.reflPos);
    vc.position.copy(v.view);
    vc.up.set(0, 1, 0).applyMatrix4(v.rot).reflect(v.n);
    vc.lookAt(v.target);
    vc.far = camera.far;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);
    this.textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.textureMatrix.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    v.plane.setFromNormalAndCoplanarPoint(v.n, v.reflPos).applyMatrix4(vc.matrixWorldInverse);
    v.clip.set(v.plane.normal.x, v.plane.normal.y, v.plane.normal.z, v.plane.constant);
    const p = vc.projectionMatrix.elements;
    v.q.x = (Math.sign(v.clip.x) + p[8]) / p[0];
    v.q.y = (Math.sign(v.clip.y) + p[9]) / p[5];
    v.q.z = -1;
    v.q.w = (1 + p[10]) / p[14];
    v.clip.multiplyScalar(2 / v.clip.dot(v.q));
    p[2] = v.clip.x; p[6] = v.clip.y; p[10] = v.clip.z + 1 - 0.003; p[14] = v.clip.w;
    const prevAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, vc);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = prevAuto;
  }
}

export class Graphics {
  constructor(container, qualityIndex = 1) {
    const renderer = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: false }));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    setMaxAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x0b0a18, 0.0085);
    this.scene.background = new THREE.Color(0x05050b);
    this.camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 900);
    this.camera.layers.enableAll();
    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(54, 16 / 9, 0.01, 10);

    this.reflection = new PlanarReflection();
    this.quality = qualityIndex;
    this.resScale = 1;
    this.dynamicRes = true;
    this._frameTimes = [];
    this._lastAdjust = 0;
    this.fpsSmoothed = 60;
    this._setupComposer();
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  _setupComposer() {
    const q = QUALITY[this.quality];
    const size = this.renderer.getSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x || 2, size.y || 2, { type: THREE.HalfFloatType, samples: q.msaa });
    if (this.composer) this.composer.dispose();
    this.composer = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.vmPass = new RenderPass(this.vmScene, this.vmCamera);
    this.vmPass.clear = false;
    this.vmPass.clearDepth = true;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.3, 1.0);
    this.output = new OutputPass();
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.vmPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
    this.composer.addPass(this.grade);
  }

  setQuality(i) {
    this.quality = i;
    const q = QUALITY[i];
    this.renderer.shadowMap.type = i === 0 ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    if (this.sun) {
      this.sun.shadow.mapSize.set(q.shadow, q.shadow);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
    this.reflection.enabled = q.refl;
    if (this.lights) for (const l of this.lights) l.visible = (l.userData.minQ ?? 0) <= q.lights;
    this._setupComposer();
    this.resize();
    this.scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => (m.needsUpdate = true)); } });
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    const q = QUALITY[this.quality];
    const pr = Math.min(devicePixelRatio, q.pr) * this.resScale;
    this.pixelRatio = pr;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w * pr * q.bloomRes, h * pr * q.bloomRes);
    this.bloom.setSize(w * pr * q.bloomRes, h * pr * q.bloomRes);
    this.camera.aspect = this.vmCamera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.vmCamera.updateProjectionMatrix();
    this.reflection.setSize(Math.floor(w * pr * 0.5), Math.floor(h * pr * 0.5));
    this.grade.uniforms.res.value.set(w * pr, h * pr);
  }

  setupLighting(mapLights) {
    const scene = this.scene;
    const hemi = new THREE.HemisphereLight(0x5a6aa8, 0x1a0f20, 0.55);
    scene.add(hemi);
    const sun = (this.sun = new THREE.DirectionalLight(0x9db4ff, 0.75));
    sun.position.set(-30, 60, 25);
    sun.target.position.set(0, 0, 0);
    sun.castShadow = true;
    const q = QUALITY[this.quality];
    sun.shadow.mapSize.set(q.shadow, q.shadow);
    const s = sun.shadow.camera;
    s.left = -58; s.right = 58; s.top = 62; s.bottom = -62; s.near = 10; s.far = 160;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    sun.shadow.radius = 3;
    scene.add(sun, sun.target);
    // Dynamic flash lights (muzzle flashes, explosions) — fixed count so shaders never recompile.
    this.flashLights = [];
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffaa66, 0, 10, 2);
      l.userData.minQ = 0;
      scene.add(l);
      this.flashLights.push({ light: l, t: 0, dur: 0.06, peak: 0 });
    }
    this.lights = [...mapLights, ...this.flashLights.map((f) => f.light)];
    for (const l of this.lights) l.visible = (l.userData.minQ ?? 0) <= q.lights;
    // Viewmodel scene lighting
    this.vmScene.add(new THREE.HemisphereLight(0x8a9cff, 0x2a1a30, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(0.5, 1, 0.6); this.vmScene.add(key);
    const rimA = new THREE.DirectionalLight(0xff3dbb, 0.9); rimA.position.set(-1, 0.3, -0.4); this.vmScene.add(rimA);
    const rimB = new THREE.DirectionalLight(0x3ee0ff, 1.0); rimB.position.set(1, 0.2, -0.6); this.vmScene.add(rimB);
    this.vmFlash = new THREE.PointLight(0xffb070, 0, 3, 2); this.vmFlash.position.set(0.1, -0.05, -0.6); this.vmScene.add(this.vmFlash);
    this.vmKey = key; this.vmRimA = rimA; this.vmRimB = rimB;
  }

  flash(pos, color = 0xffaa66, intensity = 30, dur = 0.06, distance = 10) {
    let best = this.flashLights[0];
    for (const f of this.flashLights) if (f.t <= 0) { best = f; break; }
    best.light.position.copy(pos);
    best.light.color.set(color);
    best.light.distance = distance;
    best.peak = intensity; best.dur = dur; best.t = dur;
    best.light.intensity = intensity;
  }

  buildEnvironment(hide = []) {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    hide.forEach((o) => (o.visible = false));
    this.scene.position.set(0, -6, 0);
    this.scene.updateMatrixWorld(true);
    const fog = this.scene.fog;
    this.scene.fog = new THREE.FogExp2(0x120c22, 0.006);
    const env = pmrem.fromScene(this.scene, 0.03, 0.1, 600);
    this.scene.fog = fog;
    this.scene.position.set(0, 0, 0);
    this.scene.updateMatrixWorld(true);
    hide.forEach((o) => (o.visible = true));
    this.scene.environment = env.texture;
    this.scene.environmentIntensity = 0.6;
    this.vmScene.environment = env.texture;
    pmrem.dispose();
  }

  render(dt) {
    for (const f of this.flashLights || []) {
      if (f.t > 0) { f.t -= dt; f.light.intensity = Math.max(0, f.peak * (f.t / f.dur)); }
      else f.light.intensity = 0;
    }
    this.grade.uniforms.time.value += dt;
    if (this.reflection.enabled) this.reflection.render(this.renderer, this.scene, this.camera);
    this.composer.render(dt);
    this._trackPerf(dt);
  }

  _trackPerf(dt) {
    this.fpsSmoothed += (1 / Math.max(dt, 0.001) - this.fpsSmoothed) * 0.05;
    if (!this.dynamicRes) return;
    const now = performance.now();
    this._frameTimes.push(dt);
    if (now - this._lastAdjust < 1500 || this._frameTimes.length < 30) return;
    const avg = this._frameTimes.reduce((a, b) => a + b, 0) / this._frameTimes.length;
    this._frameTimes.length = 0;
    this._lastAdjust = now;
    let next = this.resScale;
    if (avg > 1 / 50) next = Math.max(0.55, this.resScale - 0.1);
    else if (avg < 1 / 68 && this.resScale < 1) next = Math.min(1, this.resScale + 0.05);
    if (Math.abs(next - this.resScale) > 0.001) { this.resScale = next; this.resize(); }
  }
}
