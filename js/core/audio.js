// Fully procedural audio: every sound is synthesized with WebAudio, no files.
import { rand, clamp } from './util.js';

export class AudioSys {
  constructor() {
    this.ctx = null;
    this.vol = { master: 0.8, sfx: 0.9, music: 0.5 };
    this.listener = { x: 0, y: 0, z: 0 };
    this.lastPlay = new Map();
    this.ambience = null;
    this.musicNodes = null;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 5;
    comp.attack.value = 0.003; comp.release.value = 0.2;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.musicBus = ctx.createGain(); this.musicBus.connect(this.master);
    this.ambBus = ctx.createGain(); this.ambBus.connect(this.master);

    // Reverb (generated impulse) for a wet city feel.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.6, 2.4);
    this.revSend = ctx.createGain(); this.revSend.gain.value = 0.35;
    this.revSend.connect(this.reverb); this.reverb.connect(this.master);

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // Brown-ish noise for rumbles/rain.
    this.brown = ctx.createBuffer(1, len, ctx.sampleRate);
    const b = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }
    this.applyVolume();
  }

  _impulse(sec, decay) {
    const ctx = this.ctx, rate = ctx.sampleRate, len = rate * sec;
    const buf = ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  applyVolume() {
    if (!this.ctx) return;
    this.master.gain.value = this.vol.master;
    this.sfx.gain.value = this.vol.sfx;
    this.musicBus.gain.value = this.vol.music * 0.6;
    this.ambBus.gain.value = this.vol.sfx * 0.55;
  }

  setListener(pos, yaw) {
    this.listener.x = pos.x; this.listener.y = pos.y; this.listener.z = pos.z; this.listener.yaw = yaw;
  }

  // Creates an output node: panned + distance attenuated when a position is given.
  _out(pos, vol = 1, rev = 0.2) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    let gain = vol;
    if (pos) {
      const dx = pos.x - this.listener.x, dy = pos.y - this.listener.y, dz = pos.z - this.listener.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist > 90) return null;
      gain *= 1 / (1 + dist * 0.09);
      const yaw = this.listener.yaw || 0;
      // Right vector of a camera looking along -Z rotated by yaw.
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const pan = dist > 0.5 ? clamp((dx * rx + dz * rz) / dist, -1, 1) * 0.85 : 0;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p); p.connect(this.sfx);
      if (rev > 0) { const s = ctx.createGain(); s.gain.value = rev * Math.min(1, 0.4 + dist / 40); g.connect(s); s.connect(this.revSend); }
    } else {
      g.connect(this.sfx);
      if (rev > 0) { const s = ctx.createGain(); s.gain.value = rev; g.connect(s); s.connect(this.revSend); }
    }
    g.gain.value = gain;
    return g;
  }

  _noise(out, t, dur, { type = 'bandpass', f0 = 2000, f1 = f0, q = 0.8, a = 0.002, v = 1, buf = this.noise } = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(out);
    src.start(t, Math.random() * 1.5, dur + 0.05);
  }

  _tone(out, t, dur, { type = 'sine', f0 = 440, f1 = f0, a = 0.002, v = 0.5, curve = 'exp' } = {}) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (curve === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    else o.frequency.linearRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.05);
  }

  play(name, opts = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const key = name + (opts.id ?? '');
    const now = this.ctx.currentTime;
    const minGap = opts.gap ?? 0.025;
    if ((this.lastPlay.get(key) ?? -1) > now - minGap) return;
    this.lastPlay.set(key, now);
    const fn = SOUNDS[name];
    if (!fn) return;
    const out = this._out(opts.pos, opts.vol ?? 1, opts.rev ?? 0.18);
    if (!out) return;
    fn(this, out, now + 0.005, opts.pitch ?? 1);
  }

  startAmbience() {
    if (!this.ctx || this.ambience) return;
    const ctx = this.ctx;
    const rain = ctx.createBufferSource(); rain.buffer = this.noise; rain.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
    const rg = ctx.createGain(); rg.gain.value = 0.12;
    rain.connect(hp); hp.connect(lp); lp.connect(rg); rg.connect(this.ambBus);
    rain.start();
    const hum = ctx.createBufferSource(); hum.buffer = this.brown; hum.loop = true;
    const hl = ctx.createBiquadFilter(); hl.type = 'lowpass'; hl.frequency.value = 220;
    const hg = ctx.createGain(); hg.gain.value = 0.5;
    hum.connect(hl); hl.connect(hg); hg.connect(this.ambBus);
    hum.start();
    this.ambience = { rain, hum };
    this._sirenTimer = setInterval(() => {
      if (Math.random() < 0.35) this.play('siren', { pos: { x: rand(-150, 150), y: 20, z: rand(-150, 150) }, vol: 0.5, rev: 0.6 });
    }, 9000);
  }

  // Simple generative synth pad for the menus.
  startMusic() {
    if (!this.ctx || this.musicNodes) return;
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = 0;
    out.gain.linearRampToValueAtTime(0.5, ctx.currentTime + 3);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 0.4;
    out.connect(lp); lp.connect(this.musicBus);
    const send = ctx.createGain(); send.gain.value = 0.6; lp.connect(send); send.connect(this.revSend);
    const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 66]];
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    let step = 0;
    const playBar = () => {
      const t = ctx.currentTime + 0.05;
      const ch = chords[step % chords.length];
      ch.forEach((m, i) => {
        for (const det of [-6, 6]) {
          const o = ctx.createOscillator(); o.type = 'sawtooth';
          o.frequency.value = mtof(m - 12); o.detune.value = det;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.022, t + 1.2);
          g.gain.linearRampToValueAtTime(0.0001, t + 4.3);
          o.connect(g); g.connect(out); o.start(t); o.stop(t + 4.4);
        }
      });
      const bass = ctx.createOscillator(); bass.type = 'triangle'; bass.frequency.value = mtof(ch[0] - 24);
      const bg = ctx.createGain(); bg.gain.setValueAtTime(0.0001, t); bg.gain.linearRampToValueAtTime(0.12, t + 0.3); bg.gain.linearRampToValueAtTime(0.0001, t + 4.2);
      bass.connect(bg); bg.connect(out); bass.start(t); bass.stop(t + 4.3);
      // Arp
      for (let k = 0; k < 16; k++) {
        const m = ch[(k * 3 + step) % 4] + (k % 8 >= 4 ? 12 : 0);
        const tt = t + k * 0.25;
        const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = mtof(m);
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(0.018, tt + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.22);
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800 + 900 * Math.sin(step + k / 3);
        o.connect(f); f.connect(g); g.connect(out); o.start(tt); o.stop(tt + 0.25);
      }
      step++;
    };
    playBar();
    const timer = setInterval(playBar, 4000);
    this.musicNodes = { out, timer };
  }

  stopMusic() {
    if (!this.musicNodes) return;
    const { out, timer } = this.musicNodes;
    clearInterval(timer);
    out.gain.cancelScheduledValues(this.ctx.currentTime);
    out.gain.setValueAtTime(out.gain.value, this.ctx.currentTime);
    out.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 1.2);
    this.musicNodes = null;
  }
}

// ---- Sound recipes -----------------------------------------------------
const SOUNDS = {
  // Weapons
  smg(a, o, t, p) {
    a._noise(o, t, 0.09, { type: 'bandpass', f0: 3200 * p, f1: 900, q: 0.7, v: 0.55 });
    a._tone(o, t, 0.07, { type: 'square', f0: 900 * p, f1: 120, v: 0.12 });
    a._tone(o, t, 0.09, { f0: 160, f1: 50, v: 0.45 });
  },
  shotgun(a, o, t, p) {
    a._noise(o, t, 0.45, { type: 'lowpass', f0: 5000 * p, f1: 300, q: 0.5, v: 0.9 });
    a._tone(o, t, 0.22, { f0: 110, f1: 32, v: 0.9 });
    a._tone(o, t, 0.12, { type: 'sawtooth', f0: 600 * p, f1: 80, v: 0.12 });
    a._noise(o, t + 0.38, 0.06, { type: 'bandpass', f0: 2500, q: 3, v: 0.2 });
    a._noise(o, t + 0.5, 0.05, { type: 'bandpass', f0: 1800, q: 3, v: 0.2 });
  },
  marksman(a, o, t, p) {
    a._noise(o, t, 0.06, { type: 'highpass', f0: 2500 * p, f1: 1200, v: 0.8 });
    a._noise(o, t, 0.5, { type: 'lowpass', f0: 2600, f1: 200, q: 0.4, v: 0.6 });
    a._tone(o, t, 0.25, { f0: 140, f1: 38, v: 0.8 });
    a._tone(o, t, 0.18, { type: 'sawtooth', f0: 2400 * p, f1: 300, v: 0.1 });
  },
  burst(a, o, t, p) {
    a._noise(o, t, 0.11, { type: 'bandpass', f0: 2400 * p, f1: 700, q: 0.6, v: 0.6 });
    a._tone(o, t, 0.1, { f0: 150, f1: 45, v: 0.55 });
    a._tone(o, t, 0.07, { type: 'triangle', f0: 1400 * p, f1: 200, v: 0.14 });
  },
  carbine(a, o, t, p) {
    a._noise(o, t, 0.12, { type: 'bandpass', f0: 2000 * p, f1: 600, q: 0.6, v: 0.62 });
    a._tone(o, t, 0.11, { f0: 140, f1: 42, v: 0.6 });
  },
  lmg(a, o, t, p) {
    a._noise(o, t, 0.13, { type: 'bandpass', f0: 1600 * p, f1: 500, q: 0.6, v: 0.7 });
    a._tone(o, t, 0.13, { f0: 120, f1: 38, v: 0.7 });
    a._tone(o, t, 0.06, { type: 'square', f0: 500, f1: 90, v: 0.08 });
  },
  dry(a, o, t) { a._noise(o, t, 0.04, { type: 'highpass', f0: 3000, v: 0.3 }); },
  reload(a, o, t, p) {
    a._noise(o, t, 0.05, { type: 'bandpass', f0: 1800, q: 4, v: 0.35 });
    a._noise(o, t + 0.45 / p, 0.06, { type: 'bandpass', f0: 1200, q: 4, v: 0.4 });
    a._tone(o, t + 0.47 / p, 0.05, { type: 'square', f0: 900, f1: 600, v: 0.05 });
    a._noise(o, t + 0.9 / p, 0.05, { type: 'bandpass', f0: 2600, q: 5, v: 0.35 });
  },
  pump(a, o, t) {
    a._noise(o, t, 0.08, { type: 'bandpass', f0: 1400, q: 3, v: 0.35 });
    a._noise(o, t + 0.12, 0.08, { type: 'bandpass', f0: 2000, q: 3, v: 0.35 });
  },
  // Movement
  step(a, o, t, p) {
    a._noise(o, t, 0.07, { type: 'lowpass', f0: 900 * p, f1: 300, v: 0.3 });
    a._noise(o, t + 0.01, 0.06, { type: 'highpass', f0: 4000, v: 0.08 });
  },
  land(a, o, t) {
    a._noise(o, t, 0.16, { type: 'lowpass', f0: 700, f1: 120, v: 0.5 });
    a._noise(o, t, 0.12, { type: 'highpass', f0: 3000, v: 0.12 });
  },
  jump(a, o, t) { a._noise(o, t, 0.12, { type: 'bandpass', f0: 600, f1: 1400, v: 0.15 }); },
  slide(a, o, t) { a._noise(o, t, 0.6, { type: 'bandpass', f0: 1800, f1: 500, q: 0.5, a: 0.03, v: 0.35 }); },
  wallrun(a, o, t) { a._noise(o, t, 0.5, { type: 'bandpass', f0: 500, f1: 1500, q: 0.8, a: 0.05, v: 0.18 }); },
  // Feedback
  hit(a, o, t) { a._tone(o, t, 0.06, { type: 'triangle', f0: 2300, f1: 2100, v: 0.25 }); },
  headshot(a, o, t) {
    a._tone(o, t, 0.09, { type: 'triangle', f0: 3000, f1: 2900, v: 0.3 });
    a._tone(o, t + 0.05, 0.16, { type: 'sine', f0: 4100, f1: 4000, v: 0.2 });
  },
  kill(a, o, t) {
    a._tone(o, t, 0.12, { type: 'triangle', f0: 880, f1: 880, v: 0.25 });
    a._tone(o, t + 0.08, 0.3, { type: 'triangle', f0: 1320, f1: 1320, v: 0.25 });
  },
  hurt(a, o, t) {
    a._tone(o, t, 0.18, { f0: 160, f1: 60, v: 0.6 });
    a._noise(o, t, 0.1, { type: 'lowpass', f0: 1200, f1: 300, v: 0.3 });
  },
  impact(a, o, t, p) { a._noise(o, t, 0.05, { type: 'bandpass', f0: 3500 * p, q: 2, v: 0.22 }); },
  ricochet(a, o, t) { a._tone(o, t, 0.25, { type: 'sine', f0: 3800, f1: 1400, v: 0.06 }); },
  armor(a, o, t) { a._tone(o, t, 0.08, { type: 'square', f0: 1700, f1: 900, v: 0.08 }); a._noise(o, t, 0.06, { f0: 3000, q: 3, v: 0.2 }); },
  // Abilities
  grapple(a, o, t) {
    a._tone(o, t, 0.25, { type: 'sawtooth', f0: 200, f1: 1800, v: 0.12 });
    a._noise(o, t, 0.3, { type: 'bandpass', f0: 800, f1: 4000, q: 1, v: 0.3 });
  },
  zip(a, o, t) { a._noise(o, t, 0.7, { type: 'bandpass', f0: 600, f1: 2200, q: 2, a: 0.05, v: 0.3 }); },
  shield(a, o, t) {
    a._tone(o, t, 0.8, { type: 'sawtooth', f0: 110, f1: 220, a: 0.05, v: 0.12 });
    a._tone(o, t + 0.05, 0.9, { type: 'sine', f0: 440, f1: 660, a: 0.1, v: 0.18 });
    a._noise(o, t, 0.5, { type: 'bandpass', f0: 300, f1: 2400, q: 2, v: 0.25 });
  },
  shieldHit(a, o, t) { a._tone(o, t, 0.12, { type: 'sine', f0: 1200, f1: 700, v: 0.12 }); },
  shieldBreak(a, o, t) { a._noise(o, t, 0.6, { type: 'highpass', f0: 6000, f1: 800, v: 0.4 }); a._tone(o, t, 0.5, { type: 'sawtooth', f0: 600, f1: 60, v: 0.15 }); },
  phase(a, o, t) {
    a._noise(o, t, 0.35, { type: 'bandpass', f0: 4000, f1: 300, q: 1.5, v: 0.45 });
    a._tone(o, t, 0.3, { type: 'sine', f0: 1600, f1: 200, v: 0.2 });
  },
  pulse(a, o, t) {
    a._tone(o, t, 1.2, { type: 'sine', f0: 900, f1: 880, a: 0.005, v: 0.35 });
    a._tone(o, t, 0.6, { type: 'sine', f0: 1800, f1: 1760, a: 0.005, v: 0.12 });
  },
  heal(a, o, t) {
    [0, 0.08, 0.16].forEach((d, i) => a._tone(o, t + d, 0.5, { type: 'sine', f0: [660, 880, 1100][i], f1: [660, 880, 1100][i], v: 0.15 }));
  },
  throw(a, o, t) { a._noise(o, t, 0.2, { type: 'bandpass', f0: 500, f1: 1500, v: 0.2 }); },
  explode(a, o, t) {
    a._noise(o, t, 1.0, { type: 'lowpass', f0: 3000, f1: 80, q: 0.4, v: 1, buf: a.brown });
    a._noise(o, t, 0.5, { type: 'bandpass', f0: 2000, f1: 300, q: 0.6, v: 0.7 });
    a._tone(o, t, 0.5, { f0: 80, f1: 25, v: 0.9 });
    for (let i = 0; i < 6; i++) a._tone(o, t + 0.05 + i * 0.05, 0.06, { type: 'square', f0: rand(2000, 5000), f1: rand(300, 900), v: 0.05 });
  },
  // Round / UI
  roundStart(a, o, t) {
    a._tone(o, t, 0.35, { type: 'sawtooth', f0: 220, f1: 220, v: 0.08 });
    a._tone(o, t, 0.35, { type: 'sawtooth', f0: 330, f1: 330, v: 0.06 });
    a._tone(o, t + 0.35, 0.8, { type: 'sawtooth', f0: 440, f1: 440, v: 0.08 });
    a._tone(o, t + 0.35, 0.8, { type: 'sawtooth', f0: 660, f1: 660, v: 0.05 });
  },
  win(a, o, t) { [523, 659, 784, 1046].forEach((f, i) => a._tone(o, t + i * 0.1, 0.7, { type: 'triangle', f0: f, f1: f, v: 0.15 })); },
  lose(a, o, t) { [392, 349, 311, 262].forEach((f, i) => a._tone(o, t + i * 0.14, 0.7, { type: 'triangle', f0: f, f1: f, v: 0.15 })); },
  streak(a, o, t, p) { [659, 880, 1175, 1568].forEach((f, i) => a._tone(o, t + i * 0.055, 0.35, { type: 'triangle', f0: f * p, f1: f * p, v: 0.12 })); },
  beep(a, o, t, p) { a._tone(o, t, 0.08, { type: 'sine', f0: 1200 * p, f1: 1200 * p, v: 0.15 }); },
  alert(a, o, t) { a._tone(o, t, 0.15, { type: 'square', f0: 880, f1: 880, v: 0.06 }); a._tone(o, t + 0.18, 0.15, { type: 'square', f0: 1175, f1: 1175, v: 0.06 }); },
  hover(a, o, t) { a._tone(o, t, 0.04, { type: 'sine', f0: 1900, f1: 2100, v: 0.04 }); },
  click(a, o, t) { a._tone(o, t, 0.06, { type: 'triangle', f0: 1300, f1: 900, v: 0.12 }); },
  unlock(a, o, t) { [784, 988, 1175, 1568].forEach((f, i) => a._tone(o, t + i * 0.07, 0.5, { type: 'sine', f0: f, f1: f, v: 0.14 })); },
  siren(a, o, t) {
    const ctx = a.ctx; const osc = ctx.createOscillator(); osc.type = 'sine';
    for (let i = 0; i < 6; i++) { osc.frequency.setValueAtTime(700, t + i * 0.5); osc.frequency.linearRampToValueAtTime(980, t + i * 0.5 + 0.25); }
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05, t + 0.5); g.gain.linearRampToValueAtTime(0.0001, t + 3);
    osc.connect(g); g.connect(o); osc.start(t); osc.stop(t + 3.1);
  },
  train(a, o, t) {
    a._noise(o, t, 4.5, { type: 'lowpass', f0: 300, f1: 1400, a: 1.8, v: 0.6, buf: a.brown });
    a._noise(o, t + 1.5, 2.5, { type: 'bandpass', f0: 2400, f1: 900, q: 1.2, a: 0.6, v: 0.12 });
  },
};
