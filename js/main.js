// VANTALINE — boot, main loop and app state (menu ↔ match).
import * as THREE from 'three';
import { Graphics } from './core/graphics.js';
import { Input } from './core/input.js';
import { AudioSys } from './core/audio.js';
import { CollisionWorld } from './game/physics.js';
import { buildRainline } from './world/rainline.js';
import { buildAtmosphere } from './world/atmosphere.js';
import { addPlanarReflection } from './world/materials.js';
import { NavGraph } from './game/nav.js';
import { Effects } from './game/effects.js';
import { HUD } from './ui/hud.js';
import { Menus } from './ui/menus.js';
import { Match } from './game/match.js';
import { BotBrain } from './game/bot.js';
import { renderPortraits } from './ui/portraits.js';
import { loadSave, writeSave } from './meta/save.js';
import { AGENT_ORDER } from './game/agents.js';
import { ROSTER, META_ENABLED } from './config.js';
import { params } from './core/util.js';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

class App {
  constructor() {
    const save = loadSave();
    this.settings = save.settings;
    this.profile = save.profile;
    this.state = 'loading';
    this.match = null;
    this.meta = null;
    this.timeScale = Number(params.get('timescale') || 1);
  }

  persist() { writeSave({ settings: this.settings, profile: this.profile }); }

  progress(p, text) {
    document.querySelector('#load-fill').style.width = `${Math.round(p * 100)}%`;
    document.querySelector('#load-text').textContent = text;
  }

  async boot() {
    document.querySelector('#screen-loading').classList.add('active');
    if (params.has('quality')) this.settings.quality = Number(params.get('quality'));
    this.progress(0.05, 'Initializing renderer');
    await document.fonts.ready.catch(() => {});
    await nextFrame();
    const gfx = (this.gfx = new Graphics(document.querySelector('#view'), this.settings.quality));
    gfx.dynamicRes = this.settings.dynamicRes && !params.has('shot');
    this.input = new Input(gfx.renderer.domElement);
    this.audio = new AudioSys();
    this.applyAudio();
    this.progress(0.15, 'Building Rainline district');
    await nextFrame();
    this.world = new CollisionWorld();
    this.map = buildRainline({ scene: gfx.scene, world: this.world, quality: this.settings.quality });
    gfx.setupLighting(this.map.lights);
    this.progress(0.4, 'Raising the skyline');
    await nextFrame();
    this.atmo = buildAtmosphere(gfx.scene, this.map, this.map.M, this.settings.quality);
    this.reflUniforms = [];
    for (const m of [this.map.M.asphalt, this.map.M.tiles]) addPlanarReflection(m, gfx.reflection);
    gfx.reflection.enabled = gfx.quality === 2;
    this.progress(0.55, 'Mapping routes');
    await nextFrame();
    this.map.setBarriers(false); // routes must ignore the temporary spawn barriers
    this.nav = new NavGraph(this.world, this.map.nav, this.map.links);
    this.effects = new Effects(gfx.scene, gfx.camera, gfx);
    this.progress(0.65, 'Capturing neon reflections');
    await nextFrame();
    gfx.camera.position.set(0, 5, 0);
    gfx.buildEnvironment();
    this.progress(0.75, 'Suiting up agents');
    await nextFrame();
    this.portraits = renderPortraits(gfx, AGENT_ORDER);
    this.hud = new HUD(this);
    this.hud.bakeMinimap(this.world, { minx: -31, maxx: 31, minz: -49, maxz: 49 });
    if (META_ENABLED) {
      const { Meta } = await import('./meta/progression.js');
      this.meta = new Meta(this);
    }
    this.menus = new Menus(this);
    this.progress(0.9, 'Compiling shaders');
    await nextFrame();
    this.menuCam = { t: 0 };
    this.updateMenuCamera(0);
    gfx.renderer.compile(gfx.scene, gfx.camera);
    gfx.render(0.016);
    this.progress(1, 'Ready');
    await nextFrame();
    this.input.onLockChange = (locked) => this.onLockChange(locked);
    gfx.renderer.domElement.addEventListener('click', () => {
      if (this.state === 'match' && !this.input.locked && this.menus.current === null) this.input.lock();
    });
    const unlockAudio = () => {
      this.audio.init(); this.audio.startAmbience();
      if (this.state === 'menu') this.audio.startMusic();
    };
    addEventListener('pointerdown', unlockAudio, { once: true });
    addEventListener('keydown', unlockAudio, { once: true });
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.state === 'match' && this.menus.current === 'settings') this.menus.show('pause');
    });
    this.state = 'menu';
    this.menus.show('main');
    this.last = performance.now();
    this.fpsEl = document.querySelector('#fps');
    requestAnimationFrame((t) => this.loop(t));
    this.applySettings();
    if (params.has('autostart')) this.startMatch(params.get('agent') || ROSTER[0], { autoplay: params.has('autoplay') });
    window.__app = this;
  }

  applyAudio() {
    this.audio.vol = { master: this.settings.master, sfx: this.settings.sfx, music: this.settings.music };
    this.audio.applyVolume();
  }

  applySettings(qualityChanged = false) {
    const s = this.settings;
    this.applyAudio();
    this.gfx.dynamicRes = s.dynamicRes;
    if (!s.dynamicRes && this.gfx.resScale !== 1) { this.gfx.resScale = 1; this.gfx.resize(); }
    if (qualityChanged) {
      this.gfx.setQuality(s.quality);
      this.gfx.reflection.enabled = s.quality === 2;
    }
    this.fpsEl.style.display = s.showFps ? 'block' : 'none';
    this.persist();
  }

  startMatch(agentId, extra = {}) {
    if (this.match) this.match.dispose();
    this.audio.init();
    this.audio.stopMusic();
    this.profile.lastAgent = agentId;
    this.persist();
    const opts = {
      playerAgent: agentId, playerName: this.profile.name, difficulty: this.settings.difficulty, roster: ROSTER,
      weaponSkin: this.meta ? this.meta.equippedWeaponSkin(agentId) : undefined,
      agentLook: this.meta ? this.meta.equippedAgentLook(agentId) : null,
      ...extra,
    };
    this.hud.show(true);
    this.match = new Match(this, opts);
    if (opts.autoplay) { this.match.player.bot = new BotBrain(this.match.player, this.match, 0.7); this.match.player.bot.onRoundStart(); }
    this.menus.hideAll();
    this.state = 'match';
    this.input.lock();
    const hint = document.querySelector('#hud-hint');
    hint.style.opacity = '1';
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => (hint.style.opacity = '0'), 12000);
  }

  onLockChange(locked) {
    const auto = params.has('autoplay') || this.match?.player.bot;
    if (!locked && this.state === 'match' && !auto && this.menus.current === null && !this.match.over) {
      this.menus.show('pause');
    }
    document.querySelector('#click-to-play').classList.toggle('hidden', locked || this.state !== 'match' || this.menus.current !== null || !!auto);
  }

  resume() {
    this.menus.hideAll();
    this.input.lock();
  }

  leaveMatch() {
    if (this.match) { this.match.dispose(); this.match = null; }
    this.hud.show(false);
    this.state = 'menu';
    this.input.unlock();
    this.audio.startMusic();
    this.menus.show('main');
  }

  onMatchOver(match) {
    this.lastMatch = match;
    this.lastResult = this.meta ? this.meta.recordMatch(match) : this.recordBasic(match);
    this.persist();
    setTimeout(() => {
      this.input.unlock();
      this.hud.show(false);
      this.state = 'menu';
      this.menus.show('results');
      this.audio.startMusic();
      match.dispose();
      if (this.match === match) this.match = null;
    }, 600);
  }

  recordBasic(m) {
    const p = this.profile, s = m.player.stats;
    const won = m.scores[0] > m.scores[1];
    p.matches++; if (won) p.wins++; else p.losses++;
    p.kills += s.kills; p.deaths += s.deaths; p.assists += s.assists; p.headshots += s.headshots;
    return { won };
  }

  // Debug/test helper: advance the match without rendering.
  fastForward(sec) {
    const h = 1 / 60;
    for (let t = 0; t < sec && this.match && !this.match.over; t += h) {
      this.match.update(h, true);
      this.map.update(h);
      this.effects.update(h, innerHeight);
    }
  }

  updateMenuCamera(dt) {
    const keys = this.map.cinematic;
    if (!this.menuCurve) {
      this.menuCurve = new THREE.CatmullRomCurve3(keys.map((k) => k.p), true, 'centripetal');
      this.menuLook = new THREE.CatmullRomCurve3(keys.map((k) => k.l), true, 'centripetal');
    }
    this.menuCam.t = (this.menuCam.t + dt * 0.012) % 1;
    const cam = this.gfx.camera;
    cam.position.copy(this.menuCurve.getPointAt(this.menuCam.t));
    cam.lookAt(this.menuLook.getPointAt(this.menuCam.t));
    const target = 62;
    if (cam.fov !== target) { cam.fov = target; cam.updateProjectionMatrix(); }
    this.audio.setListener(cam.position, 0);
  }

  loop(t) {
    requestAnimationFrame((tt) => this.loop(tt));
    let dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    if (params.has('shot')) dt = 1 / 60;
    dt *= this.timeScale;
    const gfx = this.gfx;
    if (this.state === 'match' && this.match) {
      const paused = this.menus.current === 'pause' || this.menus.current === 'settings';
      const simDt = paused ? 0 : dt;
      if (!paused) {
        // Fixed sub-steps keep movement stable at low frame rates.
        const steps = Math.ceil(simDt / (1 / 60));
        const h = simDt / Math.max(1, steps);
        for (let i = 0; i < steps; i++) this.match.update(h);
      }
      if (this.match) this.hud.update(this.match, dt);
      this.input.endFrame();
    } else {
      this.updateMenuCamera(dt);
      this.input.endFrame();
    }
    this.map.update(dt);
    if (this.map.train.justStarted) this.audio.play('train', { pos: new THREE.Vector3(24, 12, 0), vol: 0.9, rev: 0.3 });
    this.atmo.update(dt, gfx.camera.position, innerHeight * gfx.pixelRatio);
    this.effects.update(dt, innerHeight * gfx.pixelRatio);
    gfx.render(dt);
    if (this.settings.showFps) {
      this._fpsT = (this._fpsT || 0) + dt;
      if (this._fpsT > 0.5) { this._fpsT = 0; this.fpsEl.textContent = `${Math.round(gfx.fpsSmoothed)} FPS · ${Math.round(gfx.resScale * 100)}% · ${gfx.renderer.info.render.calls} calls`; }
    }
  }
}

const app = new App();
app.boot().catch((e) => {
  console.error(e);
  document.querySelector('#load-text').textContent = 'Failed to start: ' + e.message + ' — your browser may not support WebGL2.';
});
