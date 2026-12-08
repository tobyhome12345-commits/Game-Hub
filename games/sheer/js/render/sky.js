// =============================================================
//  SKY — day & night, lights, drifting mist, birds, the Cloudsea
// =============================================================
//  You never see the sky itself (the wall fills everything), but you
//  feel it: the light changes colour through the day, lanterns and
//  windows glow at night, mist banks drift past IN FRONT of you
//  (faster than the wall, so they feel close), swallows dart by and
//  the Cloudsea glows white far below.
// =============================================================

import { hash2 } from '../core/noise.js';
import { CLOUDSEA } from '../core/wall.js';

// [time of day 0..1, r, g, b]   (0 = midnight, 0.5 = noon)
const KEYS = [
  [0.0, 0.2, 0.24, 0.42],
  [0.2, 0.25, 0.27, 0.46],
  [0.255, 0.92, 0.62, 0.52],
  [0.31, 1.0, 0.9, 0.8],
  [0.4, 1.0, 0.98, 0.95],
  [0.5, 1.0, 1.0, 1.0],
  [0.66, 1.0, 0.95, 0.88],
  [0.74, 1.0, 0.64, 0.5],
  [0.79, 0.62, 0.45, 0.64],
  [0.85, 0.24, 0.26, 0.45],
  [1.0, 0.2, 0.24, 0.42],
];

export function skyAt(tod, out = { r: 1, g: 1, b: 1, night: 0, icon: '☀' }) {
  let a = KEYS[0];
  let b = KEYS[KEYS.length - 1];
  for (let i = 0; i < KEYS.length - 1; i++) {
    if (tod >= KEYS[i][0] && tod <= KEYS[i + 1][0]) {
      a = KEYS[i];
      b = KEYS[i + 1];
      break;
    }
  }
  const t = (tod - a[0]) / Math.max(1e-6, b[0] - a[0]);
  out.r = a[1] + (b[1] - a[1]) * t;
  out.g = a[2] + (b[2] - a[2]) * t;
  out.b = a[3] + (b[3] - a[3]) * t;
  const luma = out.r * 0.3 + out.g * 0.55 + out.b * 0.15;
  out.night = Math.max(0, Math.min(1, (0.85 - luma) / 0.55));
  out.icon = tod < 0.22 || tod > 0.84 ? '🌙' : tod < 0.3 ? '🌅' : tod > 0.72 ? '🌇' : '☀';
  return out;
}

export function clockText(tod) {
  const h = Math.floor(tod * 24);
  const m = Math.floor((tod * 24 - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// ---------- the light map ----------
let lc = null;
let lx = null;
export function applyLighting(ctx, view, sky, lights, quality) {
  const { r, g, b } = sky;
  const dark = r * g * b < 0.97 || lights.length;
  if (!dark) return;
  const scale = quality === 'low' ? 0.25 : 0.4;
  const w = Math.max(2, Math.round(view.W * view.dpr * scale));
  const h = Math.max(2, Math.round(view.H * view.dpr * scale));
  if (!lc) {
    lc = document.createElement('canvas');
    lx = lc.getContext('2d');
  }
  if (lc.width !== w || lc.height !== h) {
    lc.width = w;
    lc.height = h;
  }
  lx.globalCompositeOperation = 'source-over';
  lx.fillStyle = `rgb(${r * 255 | 0},${g * 255 | 0},${b * 255 | 0})`;
  lx.fillRect(0, 0, w, h);
  lx.globalCompositeOperation = 'lighter';
  const k = (view.S * view.dpr * scale);
  for (const L of lights) {
    const sx = ((L.x - view.x) * view.S + view.W / 2) * view.dpr * scale;
    const sy = ((view.y - L.y) * view.S + view.H / 2) * view.dpr * scale;
    const rad = L.r * k;
    if (sx < -rad || sx > w + rad || sy < -rad || sy > h + rad) continue;
    const gr = lx.createRadialGradient(sx, sy, 0, sx, sy, rad);
    const c = L.c;
    const i = Math.min(1.5, L.i);
    gr.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${0.85 * i})`);
    gr.addColorStop(0.35, `rgba(${c[0]},${c[1]},${c[2]},${0.35 * i})`);
    gr.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`);
    lx.fillStyle = gr;
    lx.fillRect(sx - rad, sy - rad, rad * 2, rad * 2);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(lc, 0, 0, view.W * view.dpr, view.H * view.dpr);
  // a soft glow on top for the brightest lights at night
  if (sky.night > 0.3) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.22 * sky.night;
    ctx.drawImage(lc, 0, 0, view.W * view.dpr, view.H * view.dpr);
  }
  ctx.restore();
}

// ---------- mist banks drifting in front ----------
const PAR = 1.35; // they move 35% faster than the wall: they're closer to you
export function drawMist(ctx, view, t, sky, quality) {
  const n = quality === 'low' ? 0 : 1;
  if (!n) return;
  const S = view.S * PAR;
  const cx = view.x * PAR + t * 0.7;
  const cy = view.y * PAR;
  const halfW = view.W / 2 / S;
  const halfH = view.H / 2 / S;
  const CW = 26;
  const CH = 16;
  const tint = `${sky.r * 245 | 0},${sky.g * 245 | 0},${sky.b * 250 | 0}`;
  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  for (let i = Math.floor((cx - halfW - 14) / CW); i <= Math.floor((cx + halfW + 14) / CW); i++) {
    for (let j = Math.floor((cy - halfH - 10) / CH); j <= Math.floor((cy + halfH + 10) / CH); j++) {
      const alt = (j * CH) / PAR;
      const lowMist = Math.max(0, Math.min(1, (-alt - 60) / 260));
      const highMist = Math.max(0, Math.min(1, (alt - 220) / 300));
      const chance = 0.16 + lowMist * 0.5 + highMist * 0.4;
      const h = hash2(i, j, 77);
      if (h > chance) continue;
      const mx = i * CW + hash2(i, j, 78) * CW;
      const my = j * CH + hash2(i, j, 79) * CH;
      const rw = 9 + hash2(i, j, 80) * 12;
      const rh = rw * (0.35 + hash2(i, j, 81) * 0.2);
      const sx = (mx - cx) * S + view.W / 2;
      const sy = (cy - my) * S + view.H / 2;
      const a = 0.16 + lowMist * 0.22 + highMist * 0.15;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(1, rh / rw);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rw * S);
      g.addColorStop(0, `rgba(${tint},${a})`);
      g.addColorStop(0.6, `rgba(${tint},${a * 0.5})`);
      g.addColorStop(1, `rgba(${tint},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(-rw * S, -rw * S, rw * S * 2, rw * S * 2);
      ctx.restore();
    }
  }
  ctx.restore();
}

// ---------- the Cloudsea far below + thin cold air far above ----------
export function drawDepthHaze(ctx, view, sky) {
  const bottom = view.y - view.H / 2 / view.S;
  const top = view.y + view.H / 2 / view.S;
  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  const near = CLOUDSEA + 120;
  if (bottom < near) {
    const k = Math.min(1, (near - bottom) / 120);
    const g = ctx.createLinearGradient(0, view.H, 0, view.H * 0.3);
    g.addColorStop(0, `rgba(${240 * sky.r | 0},${244 * sky.g | 0},${250 * sky.b | 0},${0.85 * k})`);
    g.addColorStop(1, `rgba(${240 * sky.r | 0},${244 * sky.g | 0},${250 * sky.b | 0},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, view.W, view.H);
  }
  if (top > 260) {
    const k = Math.min(0.45, (top - 260) / 600);
    ctx.fillStyle = `rgba(${200 * sky.r | 0},${215 * sky.g | 0},${240 * sky.b | 0},${k})`;
    ctx.fillRect(0, 0, view.W, view.H);
  }
  // soft vignette: makes the wall feel huge
  const v = ctx.createRadialGradient(view.W / 2, view.H / 2, Math.min(view.W, view.H) * 0.45, view.W / 2, view.H / 2, Math.max(view.W, view.H) * 0.75);
  v.addColorStop(0, 'rgba(10,8,20,0)');
  v.addColorStop(1, `rgba(10,8,20,${0.28 + sky.night * 0.2})`);
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, view.W, view.H);
  ctx.restore();
}

// ---------- swallows darting past ----------
export function createBirds() {
  return { flocks: [], timer: 3 };
}

export function updateBirds(B, dt, view, rng = Math.random) {
  B.timer -= dt;
  if (B.timer <= 0) {
    B.timer = 6 + rng() * 14;
    const dir = rng() < 0.5 ? -1 : 1;
    const halfW = view.W / 2 / view.S;
    const n = 3 + Math.floor(rng() * 6);
    const par = 1.08 + rng() * 0.3;
    const f = { dir, par, birds: [], life: 0 };
    const y0 = view.y + (rng() - 0.3) * (view.H / view.S) * 0.6;
    const x0 = view.x - dir * (halfW * par + 6);
    for (let i = 0; i < n; i++) f.birds.push({ x: x0 - dir * i * (0.8 + rng()), y: y0 + (rng() - 0.5) * 3, ph: rng() * 6, v: 9 + rng() * 3 });
    B.flocks.push(f);
  }
  for (let i = B.flocks.length - 1; i >= 0; i--) {
    const f = B.flocks[i];
    f.life += dt;
    for (const b of f.birds) {
      b.x += f.dir * b.v * dt;
      b.y += Math.sin(f.life * 2 + b.ph) * 0.8 * dt;
      b.ph += dt * 14;
    }
    if (f.life > 12) B.flocks.splice(i, 1);
  }
}

export function drawBirds(ctx, B, view, sky) {
  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.strokeStyle = `rgba(${40 * sky.r | 0},${40 * sky.g | 0},${60 * sky.b | 0},0.85)`;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const f of B.flocks) {
    const S = view.S * f.par;
    for (const b of f.birds) {
      const sx = (b.x - view.x * f.par) * S + view.W / 2 + view.x * (f.par - 1) * S * 0;
      const sy = (view.y * f.par - b.y * f.par) * S / f.par + view.H / 2;
      const s = 0.22 * S;
      const flap = Math.sin(b.ph) * 0.6;
      ctx.lineWidth = Math.max(1.2, s * 0.25);
      ctx.beginPath();
      ctx.moveTo(sx - s, sy - s * flap);
      ctx.quadraticCurveTo(sx - s * 0.4, sy - s * 0.2, sx, sy);
      ctx.quadraticCurveTo(sx + s * 0.4, sy - s * 0.2, sx + s, sy - s * flap);
      ctx.stroke();
    }
  }
  ctx.restore();
}
