// Studio renders used by menus, HUD and the armory: agent portraits and weapon skin previews.
import * as THREE from 'three';
import { CharacterModel, getBodyMaterial } from '../game/character.js';
import { buildGun } from '../game/weapons.js';
import { AGENTS } from '../game/agents.js';

function bgTexture(color) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#05060b'); g.addColorStop(0.55, color + '55'); g.addColorStop(1, '#0a0c14');
  x.fillStyle = g; x.fillRect(0, 0, 64, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function studio(gfx) {
  const scene = new THREE.Scene();
  scene.environment = gfx.scene.environment;
  scene.environmentIntensity = 0.7;
  const key = new THREE.DirectionalLight(0xfff4ea, 3.4); key.position.set(1.4, 2.2, 2.4); scene.add(key);
  const fill = new THREE.DirectionalLight(0x9fb4ff, 1.1); fill.position.set(-2, 0.8, 2); scene.add(fill);
  const rimA = new THREE.DirectionalLight(0x35d6ff, 5); rimA.position.set(-2.5, 1.6, -1.5); scene.add(rimA);
  const rimB = new THREE.DirectionalLight(0xff3dbb, 4); rimB.position.set(2.5, 1.2, -1.8); scene.add(rimB);
  scene.add(new THREE.HemisphereLight(0x7080b0, 0x181420, 1.3));
  return scene;
}

// Renders into the main canvas at the given size and reads it back as an image.
function withCanvas(gfx, size, fn) {
  const r = gfx.renderer;
  const prevSize = r.getSize(new THREE.Vector2());
  const prevPR = r.getPixelRatio();
  const prevTarget = r.getRenderTarget();
  r.setPixelRatio(1);
  r.setSize(size[0], size[1], false);
  r.setRenderTarget(null);
  try { return fn(r); } finally {
    r.setPixelRatio(prevPR);
    r.setSize(prevSize.x, prevSize.y, false);
    r.setRenderTarget(prevTarget);
  }
}

// looks: optional { agentId: look } overrides (equipped agent styles).
export function renderPortraits(gfx, ids, size = [360, 460], looks = {}) {
  const out = {};
  const scene = studio(gfx);
  const cam = new THREE.PerspectiveCamera(26, size[0] / size[1], 0.1, 20);
  cam.position.set(0.4, 1.4, 3.0);
  cam.lookAt(0, 1.24, 0);
  withCanvas(gfx, size, (r) => {
    for (const id of ids) {
      const ag = AGENTS[id];
      scene.background = bgTexture(ag.color);
      const model = new CharacterModel(ag.design, looks[id] || ag.look, 0);
      model.body.material = getBodyMaterial();
      const gun = buildGun(ag.weapon);
      model.attachGun(gun.group);
      model.group.rotation.y = Math.PI + 0.45;
      model.update(0.016, { speed: 0, fwd: 0, right: 0, onGround: true, crouch: false, sliding: false, wallSide: 0, pitch: -0.05, dead: false });
      scene.add(model.group);
      r.render(scene, cam);
      out[id] = r.domElement.toDataURL('image/jpeg', 0.9);
      scene.remove(model.group);
      scene.background.dispose();
    }
  });
  return out;
}

// Three-quarter render of a weapon wearing a skin.
export function renderGun(gfx, weaponId, skin, size = [320, 180]) {
  const scene = studio(gfx);
  scene.background = bgTexture('#6a7c9c');
  const gun = buildGun(weaponId, skin);
  const box = new THREE.Box3().setFromObject(gun.group);
  const c = box.getCenter(new THREE.Vector3());
  const len = box.getSize(new THREE.Vector3()).length();
  gun.group.position.sub(c);
  const pivot = new THREE.Group(); pivot.add(gun.group);
  pivot.rotation.set(0.12, -Math.PI / 2 + 0.35, 0);
  scene.add(pivot);
  const cam = new THREE.PerspectiveCamera(24, size[0] / size[1], 0.01, 20);
  cam.position.set(0, 0.04, len * 1.55);
  cam.lookAt(0, 0, 0);
  const url = withCanvas(gfx, size, (r) => { r.render(scene, cam); return r.domElement.toDataURL('image/jpeg', 0.88); });
  scene.background.dispose();
  for (const m of Object.values(gun.materials)) m.dispose();
  return url;
}
