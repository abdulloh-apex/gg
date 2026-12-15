// Renders studio portraits of each agent (used by menus, HUD and scoreboard).
import * as THREE from 'three';
import { CharacterModel } from '../game/character.js';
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

export function renderPortraits(gfx, ids, size = [360, 460]) {
  const r = gfx.renderer;
  const prevSize = r.getSize(new THREE.Vector2());
  const prevPR = r.getPixelRatio();
  const prevTarget = r.getRenderTarget();
  r.setPixelRatio(1);
  r.setSize(size[0], size[1], false);
  const out = {};
  const scene = new THREE.Scene();
  scene.environment = gfx.scene.environment;
  scene.environmentIntensity = 0.7;
  const key = new THREE.DirectionalLight(0xfff4ea, 3.4); key.position.set(1.4, 2.2, 2.4); scene.add(key);
  const fill = new THREE.DirectionalLight(0x9fb4ff, 1.1); fill.position.set(-2, 0.8, 2); scene.add(fill);
  const rimA = new THREE.DirectionalLight(0x35d6ff, 5); rimA.position.set(-2.5, 1.6, -1.5); scene.add(rimA);
  const rimB = new THREE.DirectionalLight(0xff3dbb, 4); rimB.position.set(2.5, 1.2, -1.8); scene.add(rimB);
  scene.add(new THREE.HemisphereLight(0x7080b0, 0x181420, 1.3));
  const cam = new THREE.PerspectiveCamera(26, size[0] / size[1], 0.1, 20);
  cam.position.set(0.4, 1.4, 3.0);
  cam.lookAt(0, 1.24, 0);
  for (const id of ids) {
    const ag = AGENTS[id];
    scene.background = bgTexture(ag.color);
    const model = new CharacterModel(ag.design, ag.look, 0);
    const gun = buildGun(ag.weapon);
    model.attachGun(gun.group);
    model.group.rotation.y = Math.PI + 0.45;
    model.update(0.016, { speed: 0, fwd: 0, right: 0, onGround: true, crouch: false, sliding: false, wallSide: 0, pitch: -0.05, dead: false });
    scene.add(model.group);
    r.setRenderTarget(null);
    r.render(scene, cam);
    out[id] = r.domElement.toDataURL('image/jpeg', 0.9);
    scene.remove(model.group);
  }
  r.setPixelRatio(prevPR);
  r.setSize(prevSize.x, prevSize.y, false);
  r.setRenderTarget(prevTarget);
  return out;
}
