// Procedural canvas textures. Everything in the game is generated, no image files.
import * as THREE from 'three';
import { mulberry32 } from '../core/util.js';

let maxAniso = 4;
export function setMaxAnisotropy(n) { maxAniso = n; }

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function tex(c, { srgb = true, repeat = true, aniso = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso ? maxAniso : 1;
  t.needsUpdate = true;
  return t;
}

function noiseFill(ctx, w, h, rng, base, amp, size = 1) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y += size) {
    for (let x = 0; x < w; x += size) {
      const n = (rng() - 0.5) * amp;
      for (let yy = 0; yy < size; yy++) for (let xx = 0; xx < size; xx++) {
        const i = ((y + yy) * w + (x + xx)) * 4;
        d[i] = base[0] + n; d[i + 1] = base[1] + n; d[i + 2] = base[2] + n; d[i + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

function blotches(ctx, w, h, rng, count, color, rMin, rMax, alpha) {
  for (let i = 0; i < count; i++) {
    const x = rng() * w, y = rng() * h, r = rMin + rng() * (rMax - rMin);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color.replace('A', alpha * (0.5 + rng() * 0.5)));
    g.addColorStop(1, color.replace('A', 0));
    ctx.fillStyle = g;
    // draw wrapped so the texture tiles
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
      if (x + ox + r < 0 || x + ox - r > w || y + oy + r < 0 || y + oy - r > h) continue;
      ctx.save(); ctx.translate(ox, oy); ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.restore();
    }
  }
}

const cache = new Map();
function cached(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}

// Concrete with stains & streaks. Returns { map, rough }.
export function concrete(seed = 1, tint = [92, 96, 106]) {
  return cached('concrete' + seed + tint, () => {
    const rng = mulberry32(seed);
    const S = 512;
    const [c, x] = canvas(S);
    noiseFill(x, S, S, rng, tint, 22, 2);
    blotches(x, S, S, rng, 40, 'rgba(20,22,28,A)', 20, 90, 0.35);
    blotches(x, S, S, rng, 25, 'rgba(160,165,175,A)', 10, 60, 0.12);
    // rain streaks
    for (let i = 0; i < 90; i++) {
      const sx = rng() * S, len = 40 + rng() * 200;
      const g = x.createLinearGradient(0, 0, 0, len);
      g.addColorStop(0, 'rgba(10,12,16,0.35)'); g.addColorStop(1, 'rgba(10,12,16,0)');
      x.fillStyle = g; x.save(); x.translate(sx, rng() * S); x.fillRect(0, 0, 1 + rng() * 3, len); x.restore();
    }
    // panel seams
    x.strokeStyle = 'rgba(15,16,20,0.6)'; x.lineWidth = 2;
    for (let i = 0; i <= 2; i++) { x.beginPath(); x.moveTo(0, i * 256); x.lineTo(S, i * 256); x.stroke(); }
    x.beginPath(); x.moveTo(256, 0); x.lineTo(256, S); x.stroke();
    const map = tex(c);
    const [r, rx] = canvas(256);
    noiseFill(rx, 256, 256, rng, [200, 200, 200], 60, 2);
    blotches(rx, 256, 256, rng, 20, 'rgba(90,90,90,A)', 10, 40, 0.7);
    return { map, rough: tex(r, { srgb: false }) };
  });
}

// Wet asphalt with puddles. Roughness map has smooth puddles which reflect neon.
export function asphalt(seed = 7) {
  return cached('asphalt' + seed, () => {
    const rng = mulberry32(seed);
    const S = 1024;
    const [c, x] = canvas(S);
    noiseFill(x, S, S, rng, [34, 35, 40], 20, 2);
    blotches(x, S, S, rng, 80, 'rgba(10,10,14,A)', 15, 70, 0.5);
    blotches(x, S, S, rng, 30, 'rgba(70,72,80,A)', 5, 30, 0.25);
    // aggregate specks
    for (let i = 0; i < 9000; i++) {
      const v = 50 + rng() * 60;
      x.fillStyle = `rgba(${v},${v},${v + 6},${0.3 + rng() * 0.4})`;
      x.fillRect(rng() * S, rng() * S, 1.5, 1.5);
    }
    // cracks
    x.strokeStyle = 'rgba(8,8,10,0.8)';
    for (let i = 0; i < 26; i++) {
      x.lineWidth = 0.6 + rng() * 1.4;
      let px = rng() * S, py = rng() * S;
      x.beginPath(); x.moveTo(px, py);
      for (let k = 0; k < 10; k++) { px += (rng() - 0.5) * 50; py += (rng() - 0.5) * 50; x.lineTo(px, py); }
      x.stroke();
    }
    const map = tex(c);
    // Roughness: puddles are dark (smooth).
    const R = 512;
    const [r, rx] = canvas(R);
    noiseFill(rx, R, R, rng, [175, 175, 175], 50, 2);
    for (let i = 0; i < 26; i++) {
      const px = rng() * R, py = rng() * R;
      const n = 3 + Math.floor(rng() * 5);
      for (let k = 0; k < n; k++) {
        const ox = px + (rng() - 0.5) * 60, oy = py + (rng() - 0.5) * 30, rad = 18 + rng() * 45;
        const g = rx.createRadialGradient(ox, oy, 0, ox, oy, rad);
        g.addColorStop(0, 'rgba(8,8,8,1)'); g.addColorStop(0.7, 'rgba(15,15,15,0.95)'); g.addColorStop(1, 'rgba(15,15,15,0)');
        rx.fillStyle = g;
        for (const dx of [-R, 0, R]) for (const dy of [-R, 0, R]) {
          rx.save(); rx.translate(dx, dy); rx.beginPath(); rx.ellipse(ox, oy, rad * 1.4, rad * 0.8, rng() * 3, 0, Math.PI * 2); rx.fill(); rx.restore();
        }
      }
    }
    return { map, rough: tex(r, { srgb: false }) };
  });
}

export function tiles(seed = 3) {
  return cached('tiles' + seed, () => {
    const rng = mulberry32(seed);
    const S = 512;
    const [c, x] = canvas(S);
    x.fillStyle = '#2a2c33'; x.fillRect(0, 0, S, S);
    const n = 8, ts = S / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const v = 58 + rng() * 22;
      x.fillStyle = `rgb(${v},${v + 1},${v + 6})`;
      x.fillRect(i * ts + 2, j * ts + 2, ts - 4, ts - 4);
      for (let k = 0; k < 60; k++) {
        const w = 30 + rng() * 40;
        x.fillStyle = `rgba(${w},${w},${w},0.25)`;
        x.fillRect(i * ts + 2 + rng() * (ts - 6), j * ts + 2 + rng() * (ts - 6), 2, 2);
      }
    }
    blotches(x, S, S, rng, 30, 'rgba(10,10,14,A)', 10, 50, 0.4);
    const map = tex(c);
    const [r, rx] = canvas(256);
    rx.fillStyle = '#e0e0e0'; rx.fillRect(0, 0, 256, 256);
    const ts2 = 256 / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const v = 70 + rng() * 120;
      rx.fillStyle = `rgb(${v},${v},${v})`; rx.fillRect(i * ts2 + 1, j * ts2 + 1, ts2 - 2, ts2 - 2);
    }
    blotches(rx, 256, 256, rng, 14, 'rgba(10,10,10,A)', 10, 35, 0.9);
    return { map, rough: tex(r, { srgb: false }) };
  });
}

// Industrial metal panels.
export function metalPanels(seed = 11, base = [70, 76, 88]) {
  return cached('metal' + seed + base, () => {
    const rng = mulberry32(seed);
    const S = 512;
    const [c, x] = canvas(S);
    noiseFill(x, S, S, rng, base, 10, 2);
    // brushed streaks
    for (let i = 0; i < 400; i++) {
      x.fillStyle = `rgba(255,255,255,${rng() * 0.04})`;
      x.fillRect(0, rng() * S, S, 1);
    }
    const cols = 2, rows = 4;
    x.strokeStyle = 'rgba(10,12,16,0.85)'; x.lineWidth = 3;
    for (let i = 0; i <= cols; i++) { x.beginPath(); x.moveTo(i * S / cols, 0); x.lineTo(i * S / cols, S); x.stroke(); }
    for (let j = 0; j <= rows; j++) { x.beginPath(); x.moveTo(0, j * S / rows); x.lineTo(S, j * S / rows); x.stroke(); }
    x.fillStyle = 'rgba(200,210,220,0.35)';
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      for (const [bx, by] of [[10, 10], [S / cols - 10, 10], [10, S / rows - 10], [S / cols - 10, S / rows - 10]]) {
        x.beginPath(); x.arc(i * S / cols + bx, j * S / rows + by, 3, 0, 7); x.fill();
      }
    }
    blotches(x, S, S, rng, 25, 'rgba(15,10,8,A)', 10, 60, 0.35);
    const map = tex(c);
    const [r, rx] = canvas(256);
    noiseFill(rx, 256, 256, rng, [110, 110, 110], 50, 2);
    blotches(rx, 256, 256, rng, 20, 'rgba(220,220,220,A)', 10, 40, 0.6);
    return { map, rough: tex(r, { srgb: false }) };
  });
}

// Building facade with lit windows. Returns { map, emissive, rough }.
export function facade(variant = 0) {
  return cached('facade' + variant, () => {
    const rng = mulberry32(100 + variant * 31);
    const S = 512;
    const [c, x] = canvas(S);
    const [e, ex] = canvas(S);
    const [r, rx] = canvas(S);
    const styles = [
      { wall: [40, 43, 52], cols: 6, rows: 5, ww: 0.62, wh: 0.55, lit: 0.42 },
      { wall: [52, 48, 50], cols: 8, rows: 6, ww: 0.7, wh: 0.5, lit: 0.35 },
      { wall: [30, 34, 42], cols: 4, rows: 8, ww: 0.8, wh: 0.72, lit: 0.5 },
      { wall: [58, 60, 66], cols: 5, rows: 4, ww: 0.55, wh: 0.6, lit: 0.3 },
    ];
    const st = styles[variant % styles.length];
    noiseFill(x, S, S, rng, st.wall, 14, 2);
    blotches(x, S, S, rng, 30, 'rgba(10,10,14,A)', 15, 70, 0.4);
    ex.fillStyle = '#000'; ex.fillRect(0, 0, S, S);
    rx.fillStyle = '#d0d0d0'; rx.fillRect(0, 0, S, S);
    const cw = S / st.cols, ch = S / st.rows;
    const palette = ['#ffcf8a', '#ffe2b8', '#9fd6ff', '#c7e6ff', '#ff9ad5', '#ffb36b', '#b5fff0'];
    for (let j = 0; j < st.rows; j++) {
      // floor slab line
      x.fillStyle = 'rgba(20,22,28,0.9)'; x.fillRect(0, j * ch, S, 4);
      for (let i = 0; i < st.cols; i++) {
        const w = cw * st.ww, h = ch * st.wh;
        const wx = i * cw + (cw - w) / 2, wy = j * ch + (ch - h) / 2 + 4;
        // dark glass
        const gg = x.createLinearGradient(wx, wy, wx + w, wy + h);
        gg.addColorStop(0, '#0d1220'); gg.addColorStop(1, '#1a2030');
        x.fillStyle = gg; x.fillRect(wx, wy, w, h);
        rx.fillStyle = '#1e1e1e'; rx.fillRect(wx, wy, w, h);
        if (rng() < st.lit) {
          const col = palette[Math.floor(rng() * palette.length)];
          const k = 0.35 + rng() * 0.65;
          const g = ex.createLinearGradient(wx, wy, wx, wy + h);
          g.addColorStop(0, col); g.addColorStop(1, shade(col, 0.5));
          ex.globalAlpha = k; ex.fillStyle = g; ex.fillRect(wx, wy, w, h);
          // blinds / silhouettes
          ex.globalAlpha = 0.5 * k;
          ex.fillStyle = '#000';
          if (rng() < 0.5) for (let b = 0; b < h; b += 5) ex.fillRect(wx, wy + b, w, 2);
          else if (rng() < 0.5) ex.fillRect(wx + w * rng() * 0.6, wy + h * 0.4, w * 0.25, h * 0.6);
          ex.globalAlpha = 1;
          x.globalAlpha = 0.6 * k; x.fillStyle = col; x.fillRect(wx, wy, w, h); x.globalAlpha = 1;
        }
        // frame
        x.strokeStyle = 'rgba(90,95,110,0.6)'; x.lineWidth = 2; x.strokeRect(wx, wy, w, h);
        x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(wx, wy + h, w, 3);
      }
    }
    return { map: tex(c), emissive: tex(e), rough: tex(r, { srgb: false }) };
  });
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) * k, g = ((n >> 8) & 255) * k, b = (n & 255) * k;
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

// Glowing shop interior seen through glass.
export function storefront(seed, hue) {
  return cached('store' + seed + hue, () => {
    const rng = mulberry32(seed);
    const [c, x] = canvas(256, 128);
    const g = x.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, `hsl(${hue},80%,70%)`); g.addColorStop(1, `hsl(${hue},60%,25%)`);
    x.fillStyle = g; x.fillRect(0, 0, 256, 128);
    // shelves & silhouettes
    x.fillStyle = 'rgba(0,0,0,0.55)';
    for (let i = 0; i < 4; i++) x.fillRect(0, 30 + i * 22, 256, 4);
    for (let i = 0; i < 40; i++) {
      x.fillStyle = `hsla(${(hue + rng() * 80) % 360},70%,${30 + rng() * 40}%,0.8)`;
      x.fillRect(rng() * 256, 12 + Math.floor(rng() * 4) * 22, 6 + rng() * 10, 16);
    }
    x.fillStyle = 'rgba(0,0,0,0.75)';
    for (let i = 0; i < 2; i++) {
      const px = 30 + rng() * 190;
      x.beginPath(); x.arc(px, 70, 9, 0, 7); x.fill(); x.fillRect(px - 12, 78, 24, 50);
    }
    // ceiling light strip
    x.fillStyle = 'rgba(255,255,255,0.9)'; x.fillRect(10, 2, 236, 4);
    return tex(c, { repeat: false });
  });
}

// Neon sign: text with tube glow. Returns texture + aspect.
export function neonSign(text, color = '#ff3dbb', { font = '700 92px "Chakra Petch", sans-serif', bg = 'rgba(6,6,10,0.85)', border = true, vertical = false, sub = null } = {}) {
  return cached('sign' + text + color + vertical + sub, () => {
    const meas = canvas(8)[1];
    meas.font = font;
    let w, h;
    const pad = 40;
    if (vertical) {
      w = 150; h = text.length * 96 + pad * 2;
    } else {
      w = Math.ceil(meas.measureText(text).width) + pad * 2;
      h = sub ? 190 : 150;
    }
    const [c, x] = canvas(w, h);
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
    if (border) {
      x.strokeStyle = color; x.lineWidth = 5; x.shadowColor = color; x.shadowBlur = 18;
      x.strokeRect(10, 10, w - 20, h - 20);
    }
    x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
    const drawText = (t, tx, ty) => {
      x.shadowColor = color; x.shadowBlur = 30; x.fillStyle = color; x.fillText(t, tx, ty);
      x.shadowBlur = 10; x.fillText(t, tx, ty);
      x.shadowBlur = 0; x.fillStyle = 'rgba(255,255,255,0.85)'; x.fillText(t, tx, ty);
    };
    if (vertical) {
      for (let i = 0; i < text.length; i++) drawText(text[i], w / 2, pad + 48 + i * 96);
    } else {
      drawText(text, w / 2, sub ? h / 2 - 18 : h / 2 + 4);
      if (sub) {
        x.font = '500 36px "Chakra Petch", sans-serif';
        x.shadowBlur = 0; x.fillStyle = color; x.fillText(sub, w / 2, h / 2 + 52);
      }
    }
    const t = tex(c, { repeat: false });
    t.userData = { aspect: w / h };
    return t;
  });
}

// Radial glow used for sprites, light pools and flares.
export function glow(inner = 'rgba(255,255,255,1)', size = 128) {
  return cached('glow' + inner + size, () => {
    const [c, x] = canvas(size);
    const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, inner); g.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.55)'));
    g.addColorStop(0.6, inner.replace(/[\d.]+\)$/, '0.12)')); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, size, size);
    return tex(c, { repeat: false });
  });
}

// Distant city silhouette band for the horizon.
export function skyline() {
  return cached('skyline', () => {
    const rng = mulberry32(77);
    const W = 2048, H = 512;
    const [c, x] = canvas(W, H);
    x.clearRect(0, 0, W, H);
    for (let layer = 0; layer < 3; layer++) {
      const base = 30 + layer * 18;
      let px = 0;
      while (px < W) {
        const bw = 20 + rng() * 70, bh = 120 + rng() * (300 - layer * 70);
        x.fillStyle = `rgb(${base * 0.5},${base * 0.55},${base * 0.8})`;
        x.fillRect(px, H - bh, bw, bh);
        if (rng() < 0.2) x.fillRect(px + bw / 2 - 1, H - bh - 30, 2, 30);
        for (let k = 0; k < bw * bh / 120; k++) {
          if (rng() < 0.6) continue;
          const hue = rng() < 0.7 ? 40 : rng() < 0.5 ? 190 : 310;
          x.fillStyle = `hsla(${hue},90%,${60 + rng() * 25}%,${0.3 + rng() * 0.7})`;
          x.fillRect(px + 2 + Math.floor(rng() * (bw - 4) / 4) * 4, H - bh + 4 + Math.floor(rng() * (bh - 8) / 6) * 6, 2, 3);
        }
        if (rng() < 0.15) { x.fillStyle = '#ff2050'; x.fillRect(px + bw / 2 - 2, H - bh - 32, 4, 4); }
        px += bw + rng() * 6;
      }
    }
    const t = tex(c, { repeat: true });
    t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

// Animated-looking holographic advert (static texture; shader adds motion).
export function holoAd(title, sub, c1, c2) {
  return cached('holo' + title + sub, () => {
    const W = 1024, H = 512;
    const [c, x] = canvas(W, H);
    const g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, c1); g.addColorStop(1, c2);
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.globalAlpha = 0.25;
    for (let i = 0; i < 14; i++) { x.fillStyle = i % 2 ? '#fff' : '#000'; x.beginPath(); x.arc(W * 0.78, H * 0.5, 300 - i * 20, 0, 7); x.fill(); }
    x.globalAlpha = 1;
    x.font = '700 150px "Chakra Petch", sans-serif'; x.fillStyle = '#fff'; x.textBaseline = 'middle';
    x.shadowColor = 'rgba(255,255,255,0.8)'; x.shadowBlur = 25;
    x.fillText(title, 60, H * 0.42);
    x.shadowBlur = 0;
    x.font = '500 46px "Chakra Petch", sans-serif'; x.fillStyle = 'rgba(255,255,255,0.85)';
    x.fillText(sub, 66, H * 0.72);
    x.fillStyle = 'rgba(255,255,255,0.9)'; x.fillRect(66, H * 0.58, 180, 6);
    return tex(c, { repeat: false });
  });
}

export function stripes(colA = '#f2c200', colB = '#14161c') {
  return cached('stripes' + colA, () => {
    const [c, x] = canvas(128);
    x.fillStyle = colB; x.fillRect(0, 0, 128, 128);
    x.fillStyle = colA;
    for (let i = -128; i < 256; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 16, 0); x.lineTo(i + 16 + 128, 128); x.lineTo(i + 128, 128); x.fill(); }
    return tex(c);
  });
}

// Road markings drawn onto a transparent canvas (decal plane).
export function roadMarks() {
  return cached('roadmarks', () => {
    const [c, x] = canvas(256, 1024);
    x.clearRect(0, 0, 256, 1024);
    x.fillStyle = 'rgba(230,230,220,0.55)';
    for (let y = 0; y < 1024; y += 128) x.fillRect(122, y + 20, 12, 70);
    x.fillStyle = 'rgba(240,190,40,0.6)';
    x.fillRect(8, 0, 8, 1024); x.fillRect(240, 0, 8, 1024);
    return tex(c);
  });
}

export function hexGrid(color = '#3ee0ff') {
  return cached('hex' + color, () => {
    const S = 256;
    const [c, x] = canvas(S);
    x.clearRect(0, 0, S, S);
    x.strokeStyle = color; x.lineWidth = 2.5;
    const r = 22, h = Math.sqrt(3) * r;
    for (let row = -1; row < S / h + 1; row++) for (let col = -1; col < S / (r * 1.5) + 1; col++) {
      const cx = col * r * 1.5, cy = row * h + (col % 2 ? h / 2 : 0);
      x.beginPath();
      for (let k = 0; k <= 6; k++) { const a = Math.PI / 3 * k; x.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
      x.stroke();
    }
    return tex(c, { srgb: true });
  });
}

// Weapon skin patterns.
export function skinPattern(kind, a, b) {
  return cached('skin' + kind + a + b, () => {
    const S = 256;
    const rng = mulberry32(kind.length * 97 + a.length);
    const [c, x] = canvas(S);
    x.fillStyle = a; x.fillRect(0, 0, S, S);
    if (kind === 'carbon') {
      for (let i = 0; i < S; i += 8) for (let j = 0; j < S; j += 8) {
        x.fillStyle = ((i + j) / 8) % 2 ? b : a; x.fillRect(i, j, 8, 4); x.fillStyle = ((i + j) / 8) % 2 ? a : b; x.fillRect(i, j + 4, 8, 4);
      }
    } else if (kind === 'camo') {
      for (let i = 0; i < 70; i++) { x.fillStyle = i % 2 ? b : shade(b.startsWith('#') ? b : '#444444', 0.6); x.beginPath(); x.ellipse(rng() * S, rng() * S, 10 + rng() * 30, 6 + rng() * 18, rng() * 3, 0, 7); x.fill(); }
    } else if (kind === 'waves') {
      x.strokeStyle = b; x.lineWidth = 6;
      for (let j = -20; j < S + 20; j += 22) { x.beginPath(); for (let i = 0; i <= S; i += 4) x.lineTo(i, j + Math.sin(i / 16) * 8); x.stroke(); }
    } else if (kind === 'circuit') {
      x.strokeStyle = b; x.lineWidth = 2; x.fillStyle = b;
      for (let i = 0; i < 40; i++) {
        let px = Math.floor(rng() * 16) * 16, py = Math.floor(rng() * 16) * 16;
        x.beginPath(); x.moveTo(px, py);
        for (let k = 0; k < 4; k++) { if (rng() < 0.5) px += 32 * (rng() < 0.5 ? -1 : 1); else py += 32 * (rng() < 0.5 ? -1 : 1); x.lineTo(px, py); }
        x.stroke(); x.beginPath(); x.arc(px, py, 3, 0, 7); x.fill();
      }
    } else if (kind === 'gradient') {
      const g = x.createLinearGradient(0, 0, S, S); g.addColorStop(0, a); g.addColorStop(1, b); x.fillStyle = g; x.fillRect(0, 0, S, S);
    } else if (kind === 'marble') {
      for (let i = 0; i < 30; i++) { x.strokeStyle = b; x.globalAlpha = 0.3 + rng() * 0.5; x.lineWidth = 0.5 + rng() * 2; x.beginPath(); let px = rng() * S, py = rng() * S; x.moveTo(px, py); for (let k = 0; k < 20; k++) { px += (rng() - 0.3) * 20; py += (rng() - 0.5) * 20; x.lineTo(px, py); } x.stroke(); }
      x.globalAlpha = 1;
    }
    return tex(c);
  });
}

// Tileable fabric/skin detail normal map (linear). Woven twill + soft creases + fine grain.
export function fabricNormal() {
  return cached('fabricNormal', () => {
    const S = 256;
    const rng = mulberry32(77);
    // tileable value noise
    const grid = (n) => { const g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = rng(); return g; };
    const g1 = grid(8), g2 = grid(32);
    const vnoise = (g, n, x, y) => {
      const fx = (x / S) * n, fy = (y / S) * n;
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const at = (i, j) => g[((j % n + n) % n) * n + ((i % n + n) % n)];
      const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };
    const H = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const twill = Math.sin(((x + y) / 16) * Math.PI * 2) * 0.5 + 0.5;
      const cross = Math.sin((x / 8) * Math.PI * 2) * Math.sin((y / 8) * Math.PI * 2) * 0.25;
      const crease = vnoise(g1, 8, x, y);
      const grain = vnoise(g2, 32, x, y);
      H[y * S + x] = twill * 0.35 + cross * 0.25 + crease * 1.6 + grain * 0.35 + (rng() - 0.5) * 0.08;
    }
    const [c, ctx] = canvas(S);
    const img = ctx.createImageData(S, S);
    const at = (x, y) => H[((y + S) % S) * S + ((x + S) % S)];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 1.6, dy = (at(x, y + 1) - at(x, y - 1)) * 1.6;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const t = tex(c, { srgb: false });
    t.repeat.set(22, 22); // UVs are in meters: one tile every ~7 cm
    return t;
  });
}
