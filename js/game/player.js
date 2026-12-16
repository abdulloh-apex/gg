// Local player: input → intent, first-person camera, weapon viewmodel and its animations.
import * as THREE from 'three';
import { buildGun, muzzleFlashTexture } from './weapons.js';
import { buildFPArms } from './anatomy.js';
import { getBodyMaterial } from './character.js';
import { clamp, damp, lerp } from '../core/util.js';

const _v = new THREE.Vector3();

export class PlayerController {
  constructor(game, actor, input, settings) {
    this.game = game; this.a = actor; this.input = input; this.settings = settings;
    this.intent = { f: 0, r: 0, jump: false, jumpPressed: false, crouch: false, sprint: false, fire: false, firePressed: false, ads: false, reload: false, ability: false };
    const gfx = game.gfx;
    this.gfx = gfx;
    this.cam = gfx.camera;
    this.vm = new THREE.Group();
    gfx.vmScene.add(this.vm);
    this.gun = buildGun(actor.weaponId, actor.weaponSkin);
    this.arms = buildFPArms(actor.look, getBodyMaterial());
    this.gunHolder = new THREE.Group();
    this.gunHolder.add(this.gun.group, this.arms.group);
    this.vm.add(this.gunHolder);
    const flashMat = new THREE.SpriteMaterial({ map: muzzleFlashTexture(), color: new THREE.Color(3, 2.4, 1.8), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.flash = new THREE.Sprite(flashMat);
    this.flash.scale.setScalar(0.22);
    this.flash.visible = false;
    this.gun.muzzle.add(this.flash);
    this.flashT = 0;
    this.sway = new THREE.Vector2(); this.swayVel = new THREE.Vector2();
    this.bobPhase = 0; this.bob = 0;
    this.kick = 0; this.kickRot = 0;
    this.stepSmooth = 0; this.landDip = 0; this.landVel = 0;
    this.roll = 0; this.fovKick = 0;
    this.shakeT = 0;
    this.recoilDebt = 0; this.recoilYawDebt = 0;
    this.equipT = 0;
    this.sprintPose = 0; this.reloadPose = 0; this.castPose = 0; this.slidePose = 0;
    this.adsToggled = false;
    this.lastAmmo = actor.ammo;
  }

  dispose() { this.vm.removeFromParent(); }

  readInput(dt) {
    const inp = this.input, I = this.intent, s = this.settings;
    const kb = (c) => inp.down(c);
    const locked = inp.locked && this.game.inputEnabled;
    if (this._frame === inp.frame) { I.jumpPressed = I.firePressed = I.reload = I.ability = false; return I; }
    this._frame = inp.frame;
    if (!locked) {
      Object.assign(I, { f: 0, r: 0, jump: false, jumpPressed: false, crouch: false, sprint: false, fire: false, firePressed: false, ads: false, reload: false, ability: false });
      return I;
    }
    I.f = (kb('KeyW') || kb('ArrowUp') ? 1 : 0) - (kb('KeyS') || kb('ArrowDown') ? 1 : 0);
    I.r = (kb('KeyD') || kb('ArrowRight') ? 1 : 0) - (kb('KeyA') || kb('ArrowLeft') ? 1 : 0);
    I.jump = kb('Space');
    I.jumpPressed = inp.hit('Space');
    I.crouch = kb('ControlLeft') || kb('KeyC') || kb('ControlRight');
    I.sprint = s.autoSprint ? !kb('ShiftLeft') : kb('ShiftLeft');
    I.fire = inp.mouse.left;
    I.firePressed = inp.mouse.leftPressed;
    if (s.toggleAds) { if (inp.mouse.rightPressed) this.adsToggled = !this.adsToggled; I.ads = this.adsToggled; }
    else I.ads = inp.mouse.right;
    I.reload = inp.hit('KeyR');
    I.ability = inp.hit('KeyQ') || inp.hit('KeyE');
    // Mouse look
    const a = this.a;
    const zoomSens = 1 - this.a.adsT * (1 - 1 / this.a.weapon.zoom) * 0.85;
    const k = 0.0022 * s.sensitivity * zoomSens;
    a.yaw -= inp.mouse.dx * k;
    a.pitch -= inp.mouse.dy * k * (s.invertY ? -1 : 1);
    this.swayVel.x += inp.mouse.dx * 0.00012; this.swayVel.y += inp.mouse.dy * 0.00012;
    a.pitch = clamp(a.pitch, -1.5, 1.5);
    return I;
  }

  // Apply weapon recoil to the view with partial recovery.
  applyRecoil(dt) {
    const a = this.a;
    if (a.recoilPitch || a.recoilYaw) {
      a.pitch = clamp(a.pitch + a.recoilPitch, -1.5, 1.5);
      a.yaw += a.recoilYaw;
      this.recoilDebt += a.recoilPitch; this.recoilYawDebt += a.recoilYaw;
      this.kick = 1;
      this.flashT = 0.05;
      this.flash.material.rotation = Math.random() * Math.PI;
      this.flash.scale.setScalar(0.16 + Math.random() * 0.1);
      a.recoilPitch = 0; a.recoilYaw = 0;
    }
    if (a.firedRecently < 0.12) {
      const rec = Math.min(this.recoilDebt, this.recoilDebt * dt * 7 + 0.0001);
      a.pitch -= rec * 0.75; this.recoilDebt -= rec;
      const ry = this.recoilYawDebt * Math.min(1, dt * 6);
      a.yaw -= ry * 0.6; this.recoilYawDebt -= ry;
    }
  }

  shake(amount) { this.shakeT = Math.min(1, this.shakeT + amount); }

  update(dt) {
    const a = this.a, cam = this.cam, m = a.mover;
    this.applyRecoil(dt);
    // --- Camera position ---
    this.stepSmooth += m.stepOffset; m.stepOffset = 0;
    this.stepSmooth = damp(this.stepSmooth, 0, 14, dt);
    if (m.onGround && m.landedSpeed > 3) { this.landVel -= Math.min(0.35, m.landedSpeed * 0.03) * 8; m.landedSpeed = 0; }
    this.landVel += (-this.landDip * 120 - this.landVel * 16) * dt;
    this.landDip += this.landVel * dt;
    const sp = a.speedH();
    const grounded = m.onGround && !a.sliding;
    if (grounded && sp > 1) this.bobPhase += dt * sp * 1.55;
    const bobAmt = grounded ? clamp(sp / 8, 0, 1) * (this.settings.headBob ? 1 : 0.3) : 0;
    this.bob = damp(this.bob, bobAmt, 8, dt);
    const by = Math.abs(Math.sin(this.bobPhase)) * 0.045 * this.bob - 0.02 * this.bob;
    const bx = Math.sin(this.bobPhase) * 0.025 * this.bob;
    a.eyePos(cam.position);
    cam.position.y += -this.stepSmooth + by + this.landDip;
    _v.set(Math.cos(a.yaw), 0, -Math.sin(a.yaw));
    cam.position.addScaledVector(_v, bx);
    // shake
    this.shakeT = Math.max(0, this.shakeT - dt * 1.8);
    const sh = this.shakeT * this.shakeT;
    const t = performance.now() * 0.001;
    // --- Rotation ---
    let rollTarget = 0;
    if (a.wallrun) rollTarget = (Math.cos(a.yaw) * a.wallrun.nx - Math.sin(a.yaw) * a.wallrun.nz) * 0.14;
    else if (a.sliding) rollTarget = 0.05;
    else rollTarget = -this.intent.r * 0.012;
    this.roll = damp(this.roll, rollTarget, 8, dt);
    cam.rotation.order = 'YXZ';
    cam.rotation.set(a.pitch + Math.sin(t * 47) * sh * 0.03, a.yaw + Math.sin(t * 39) * sh * 0.03, this.roll + Math.sin(t * 31) * sh * 0.02);
    // --- FOV ---
    const baseH = THREE.MathUtils.degToRad(this.settings.fov);
    const aspect = cam.aspect;
    let vfov = 2 * Math.atan(Math.tan(baseH / 2) / aspect);
    const zoom = lerp(1, a.weapon.zoom, a.adsT);
    let target = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(vfov / 2) / zoom));
    const fk = (a.sprinting ? 5 : 0) + (a.sliding ? 9 : 0) + (a.grapple ? 12 : 0) + (a.wallrun ? 4 : 0);
    this.fovKick = damp(this.fovKick, fk, 6, dt);
    target += this.fovKick * (1 - a.adsT);
    if (Math.abs(cam.fov - target) > 0.01) { cam.fov = damp(cam.fov, target, 18, dt); cam.updateProjectionMatrix(); }
    this.gfx.vmCamera.fov = lerp(54, 40, a.adsT);
    this.gfx.vmCamera.updateProjectionMatrix();
    this.updateViewmodel(dt, sp);
    this.game.audio.setListener(cam.position, a.yaw);
  }

  updateViewmodel(dt, sp) {
    const a = this.a, g = this.gun;
    this.equipT = Math.min(1, this.equipT + dt * 3);
    // sway spring
    this.swayVel.multiplyScalar(Math.exp(-dt * 10));
    this.sway.addScaledVector(this.swayVel, 1);
    this.sway.multiplyScalar(Math.exp(-dt * 9));
    this.sway.x = clamp(this.sway.x, -0.06, 0.06); this.sway.y = clamp(this.sway.y, -0.05, 0.05);
    this.kick = Math.max(0, this.kick - dt * 12);
    this.sprintPose = damp(this.sprintPose, a.sprinting && !a.firedRecently ? 1 : 0, 10, dt);
    this.reloadPose = damp(this.reloadPose, a.reloading ? 1 : 0, 10, dt);
    this.slidePose = damp(this.slidePose, a.sliding || a.wallrun ? 1 : 0, 8, dt);
    this.castPose = Math.max(0, this.castPose - dt * 2.5);
    const ads = a.adsT * (1 - this.reloadPose);
    const adsE = ads * ads * (3 - 2 * ads);
    // Hip and ADS positions (gun origin is the grip)
    const hip = _v.set(0.17, -0.19, -0.44);
    const adsPos = new THREE.Vector3(0, -g.sightY, -0.2 - (g.sightZ + 0.12));
    const pos = hip.clone().lerp(adsPos, adsE);
    const bobK = (1 - adsE * 0.85) * this.bob;
    pos.x += Math.sin(this.bobPhase) * 0.012 * bobK + this.sway.x * (1 - adsE * 0.8);
    pos.y += -Math.abs(Math.cos(this.bobPhase)) * 0.012 * bobK - this.sway.y * (1 - adsE * 0.8) + this.landDip * 0.3;
    pos.z += this.kick * (a.weapon.recoil.kick + 0.01) * (1 - adsE * 0.5);
    pos.y -= this.sprintPose * 0.05 + this.reloadPose * 0.06 + this.castPose * 0.12 + (1 - this.equipT) * 0.3;
    pos.x -= this.sprintPose * 0.04;
    const rot = new THREE.Euler(
      this.kick * 0.06 * (1 - adsE * 0.6) - this.sprintPose * 0.35 + this.reloadPose * 0.5 - this.castPose * 0.4 - this.sway.y * 1.5,
      this.sprintPose * 0.75 - this.reloadPose * 0.3 + this.sway.x * 1.5,
      this.slidePose * 0.25 * (1 - adsE) + this.reloadPose * 0.6 + this.sprintPose * 0.2,
    );
    this.gunHolder.position.copy(pos);
    this.gunHolder.rotation.copy(rot);
    // Pump action for the shotgun
    if (a.weapon.pump && a.pumpT > 0) g.mag.position.z = g.magRest.z + Math.sin((1 - a.pumpT / 0.5) * Math.PI) * 0.08;
    else if (a.reloading) {
      const k = 1 - a.reloadT / a.weapon.reload;
      const drop = k < 0.35 ? k / 0.35 : k < 0.6 ? 1 : 1 - (k - 0.6) / 0.25;
      g.mag.position.y = g.magRest.y - clamp(drop, 0, 1) * 0.22;
      g.mag.visible = !(k > 0.3 && k < 0.5);
      this.arms.left.position.y = 0.02 - clamp(drop, 0, 1) * 0.15;
    } else { g.mag.position.copy(g.magRest); g.mag.visible = true; this.arms.left.position.y = 0.02; }
    // Scope: hide the model when fully zoomed with the marksman rifle
    const scoped = a.weapon.scope && a.adsT > 0.92;
    this.vm.visible = !scoped && a.alive;
    this.game.hud.setScope(scoped);
    // Muzzle flash
    this.flashT -= dt;
    this.flash.visible = this.flashT > 0 && !scoped;
    this.gfx.vmFlash.intensity = this.flashT > 0 ? 4 : 0;
  }

  onAbilityCast() { this.castPose = 1; }
}
