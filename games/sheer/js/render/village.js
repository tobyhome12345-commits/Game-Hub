// =============================================================
//  VILLAGE — houses, lanterns, signs, nests, carvings, the lamp…
// =============================================================
//  Everything hand-placed in core/places.js gets drawn here with
//  smooth vector shapes. Things that glow at night add themselves to
//  the `lights` list (render/sky.js turns those into real light).
//  World units (metres), y up.
// =============================================================

import { HOUSES, PROPS, CAVES, WATERFALLS, LAMP, CARVINGS, POST_LINES, MAILBOXES } from '../core/places.js';
import { mulberry32, hash2 } from '../core/noise.js';
import { linePoint } from '../core/rope.js';
import { shade } from './folk.js';

const OUT = 'rgba(42,30,34,0.85)';
const TAU = Math.PI * 2;

export const HOUSE_OWNER = {
  postoffice: 'odette', bakery: 'brin', outfitters: 'tally', nibhut: 'nib', fenshack: 'fen',
  amaroost: 'ama', pellhut: 'pell', grummhut: 'grumm', twinshut: 'wick', solcottage: 'sol',
  kiteshop: 'mira', bramstall: 'bram', snackstall: 'juno', home: 'you',
};

const shadeCache = new Map();
const sh = (hex, k) => {
  const key = hex + k;
  let v = shadeCache.get(key);
  if (!v) shadeCache.set(key, (v = shade(hex, k)));
  return v;
};

// text that reads the right way up in the y-up world
export function worldText(ctx, str, x, y, size, color, weight = 800, align = 'center', font = 'Outfit') {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(0.01, -0.01);
  ctx.font = `${weight} ${size * 100}px ${font}, system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, 0, 0);
  ctx.restore();
}

const inView = (b, x0, y0, x1, y1) => b.x1 > x0 && b.x0 < x1 && b.y1 > y0 && b.y0 < y1;

// ---------- houses ----------
function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function windowAt(ctx, x, y, w, h, round, night, lights) {
  ctx.lineWidth = 0.05;
  ctx.strokeStyle = '#5a3a24';
  const glass = night > 0.35 ? `rgba(255,${200 + night * 20 | 0},${110 + night * 20 | 0},1)` : '#a9cfe0';
  ctx.fillStyle = glass;
  ctx.beginPath();
  if (round) ctx.arc(x, y, w / 2, 0, TAU);
  else ctx.rect(x - w / 2, y - h / 2, w, h);
  ctx.fill();
  if (night < 0.35) {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.moveTo(x - w * 0.3, y + h * 0.3);
    ctx.lineTo(x - w * 0.05, y + h * 0.3);
    ctx.lineTo(x - w * 0.3, y - h * 0.05);
    ctx.fill();
  }
  ctx.beginPath();
  if (round) ctx.arc(x, y, w / 2, 0, TAU);
  else ctx.rect(x - w / 2, y - h / 2, w, h);
  ctx.moveTo(x - w / 2, y);
  ctx.lineTo(x + w / 2, y);
  ctx.moveTo(x, y - h / 2);
  ctx.lineTo(x, y + h / 2);
  ctx.stroke();
  if (night > 0.2) lights.push({ x, y, r: 3.2, c: [255, 196, 110], i: 0.75 * night });
}

function gableRoof(ctx, x0, x1, y, peak, col) {
  ctx.beginPath();
  ctx.moveTo(x0 - 0.4, y - 0.05);
  ctx.lineTo((x0 + x1) / 2, y + peak);
  ctx.lineTo(x1 + 0.4, y - 0.05);
  ctx.closePath();
  ctx.fillStyle = col;
  ctx.fill();
  // shingle rows
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 0.035;
  for (let yy = y + 0.25; yy < y + peak; yy += 0.32) {
    ctx.beginPath();
    for (let xx = x0 - 0.4; xx < x1 + 0.4; xx += 0.36) ctx.arc(xx + 0.18, yy, 0.18, Math.PI, 0, true);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(x0 - 0.4, y + peak * 0.55, (x1 - x0) / 2 + 0.4, peak);
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(x0 - 0.4, y - 0.05);
  ctx.lineTo((x0 + x1) / 2, y + peak);
  ctx.lineTo(x1 + 0.4, y - 0.05);
  ctx.closePath();
  ctx.lineWidth = 0.05;
  ctx.strokeStyle = OUT;
  ctx.stroke();
}

function chimney(ctx, x, y, h, fx, t) {
  ctx.fillStyle = '#8c5a44';
  ctx.fillRect(x - 0.22, y, 0.44, h);
  ctx.fillStyle = '#5e3c2e';
  ctx.fillRect(x - 0.28, y + h - 0.12, 0.56, 0.14);
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 0.03;
  ctx.strokeRect(x - 0.22, y, 0.44, h);
  if (fx && Math.random() < 0.06) fx.smoke(x, y + h + 0.1);
  void t;
}

export function drawHouse(ctx, h, t, night, lights, fx) {
  const x0 = h.x - h.w / 2;
  const x1 = h.x + h.w / 2;
  const y0 = h.y + 0.15;
  const y1 = h.y + h.h;
  const style = h.style;
  // shadow on the wall behind
  ctx.fillStyle = 'rgba(25,15,25,0.28)';
  roundRectPath(ctx, x0 + 0.25, y0 - 0.25, h.w, h.h - 0.05, 0.3);
  ctx.fill();

  if (style === 'stall') return drawStall(ctx, h, t, night, lights);

  // walls
  const r = style === 'roost' || style === 'mushroom' ? 0.5 : 0.18;
  roundRectPath(ctx, x0, y0, h.w, y1 - y0, r);
  ctx.fillStyle = h.wall;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // planks / stones
  ctx.strokeStyle = 'rgba(80,50,30,0.16)';
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  if (style === 'cave' || style === 'cottage') {
    for (let yy = y0 + 0.35; yy < y1; yy += 0.42) {
      const off = (Math.round(yy * 10) % 2) * 0.35;
      ctx.moveTo(x0, yy);
      ctx.lineTo(x1, yy);
      for (let xx = x0 + off; xx < x1; xx += 0.7) {
        ctx.moveTo(xx, yy);
        ctx.lineTo(xx, yy + 0.42);
      }
    }
  } else {
    for (let yy = y0 + 0.3; yy < y1; yy += 0.3) {
      ctx.moveTo(x0, yy);
      ctx.lineTo(x1, yy);
    }
  }
  ctx.stroke();
  // light from the top-left
  const lg = ctx.createLinearGradient(x0, y1, x1, y0);
  lg.addColorStop(0, 'rgba(255,255,255,0.14)');
  lg.addColorStop(1, 'rgba(40,20,40,0.22)');
  ctx.fillStyle = lg;
  ctx.fillRect(x0, y0, h.w, y1 - y0);
  ctx.restore();
  roundRectPath(ctx, x0, y0, h.w, y1 - y0, r);
  ctx.lineWidth = 0.05;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  // corner beams
  if (style !== 'roost' && style !== 'mushroom' && style !== 'cave') {
    ctx.fillStyle = sh(h.roof, 0.6);
    ctx.fillRect(x0, y0, 0.16, y1 - y0);
    ctx.fillRect(x1 - 0.16, y0, 0.16, y1 - y0);
  }

  // door
  const dx = h.x + (h.door || 0);
  const dw = 0.78;
  const dh = Math.min(1.3, h.h - 0.9);
  ctx.beginPath();
  ctx.moveTo(dx - dw / 2, y0);
  ctx.lineTo(dx - dw / 2, y0 + dh - dw / 2);
  ctx.arc(dx, y0 + dh - dw / 2, dw / 2, Math.PI, 0, true);
  ctx.lineTo(dx + dw / 2, y0);
  ctx.closePath();
  ctx.fillStyle = sh(h.roof, 0.55);
  ctx.fill();
  ctx.lineWidth = 0.045;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 0.025;
  ctx.beginPath();
  ctx.moveTo(dx - 0.13, y0 + 0.08);
  ctx.lineTo(dx - 0.13, y0 + dh - 0.25);
  ctx.moveTo(dx + 0.13, y0 + 0.08);
  ctx.lineTo(dx + 0.13, y0 + dh - 0.25);
  ctx.stroke();
  ctx.fillStyle = '#f2c14e';
  ctx.beginPath();
  ctx.arc(dx + 0.24, y0 + dh * 0.45, 0.045, 0, TAU);
  ctx.fill();

  // windows (away from the door)
  const wy = y0 + Math.min(h.h * 0.55, 1.75);
  const side = (h.door || 0) >= 0 ? -1 : 1;
  const wx = h.x + side * h.w * 0.25;
  const round = style === 'home' || style === 'hut' || style === 'roost' || style === 'mushroom';
  windowAt(ctx, wx, wy, round ? 0.66 : 0.72, 0.62, round, night, lights);
  if (h.w > 5.5) windowAt(ctx, h.x + side * h.w * 0.25 + side * -1.0, wy, 0.62, 0.62, false, night, lights);

  // roof
  switch (style) {
    case 'roost': {
      ctx.beginPath();
      ctx.ellipse(h.x, y1 - 0.1, h.w / 2 + 0.45, h.w * 0.36, 0, 0, Math.PI);
      ctx.closePath();
      ctx.fillStyle = h.roof;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = 'rgba(120,80,20,0.4)';
      ctx.lineWidth = 0.03;
      for (let k = -h.w; k < h.w; k += 0.18) {
        ctx.beginPath();
        ctx.moveTo(h.x + k, y1 - 0.1);
        ctx.lineTo(h.x + k * 0.6, y1 + h.w * 0.36);
        ctx.stroke();
      }
      ctx.restore();
      ctx.lineWidth = 0.05;
      ctx.strokeStyle = OUT;
      ctx.beginPath();
      ctx.ellipse(h.x, y1 - 0.1, h.w / 2 + 0.45, h.w * 0.36, 0, 0, Math.PI);
      ctx.stroke();
      break;
    }
    case 'mushroom': {
      ctx.beginPath();
      ctx.ellipse(h.x, y1 - 0.2, h.w / 2 + 1.0, h.w * 0.42, 0, 0, Math.PI);
      ctx.closePath();
      ctx.fillStyle = h.roof;
      ctx.fill();
      ctx.lineWidth = 0.05;
      ctx.strokeStyle = OUT;
      ctx.stroke();
      ctx.fillStyle = '#fbefdc';
      const rr = mulberry32(7);
      for (let i = 0; i < 7; i++) {
        const a = 0.25 + rr() * 2.6;
        const d = 0.3 + rr() * 0.6;
        ctx.beginPath();
        ctx.arc(h.x + Math.cos(a) * (h.w / 2 + 0.8) * d, y1 - 0.2 + Math.sin(a) * h.w * 0.38 * d, 0.14 + rr() * 0.14, 0, TAU);
        ctx.fill();
      }
      break;
    }
    case 'cave':
      ctx.strokeStyle = '#6d6a62';
      ctx.lineWidth = 0.3;
      ctx.beginPath();
      ctx.arc(h.x, y1 - 0.6, h.w / 2 + 0.1, 0, Math.PI);
      ctx.stroke();
      ctx.fillStyle = '#5d7a4c';
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.ellipse(h.x - h.w / 2 + i * (h.w / 5), y1 - 0.25 + Math.sin(i * 2) * 0.2, 0.32, 0.14, 0, 0, TAU);
        ctx.fill();
      }
      break;
    case 'shack':
      ctx.beginPath();
      ctx.moveTo(x0 - 0.35, y1 + 0.1);
      ctx.lineTo(x1 + 0.35, y1 + 0.75);
      ctx.lineTo(x1 + 0.35, y1 + 0.5);
      ctx.lineTo(x0 - 0.35, y1 - 0.15);
      ctx.closePath();
      ctx.fillStyle = h.roof;
      ctx.fill();
      ctx.lineWidth = 0.05;
      ctx.strokeStyle = OUT;
      ctx.stroke();
      // wind chimes
      for (let i = 0; i < 4; i++) {
        const cx = x0 + 0.1 + i * 0.16;
        const sw = Math.sin(t * 2 + i) * 0.04;
        ctx.strokeStyle = '#c9c4b0';
        ctx.lineWidth = 0.02;
        ctx.beginPath();
        ctx.moveTo(cx, y1 - 0.05);
        ctx.lineTo(cx + sw, y1 - 0.4 - i * 0.07);
        ctx.stroke();
        ctx.fillStyle = '#9fb7c9';
        ctx.fillRect(cx + sw - 0.025, y1 - 0.62 - i * 0.07, 0.05, 0.22);
      }
      break;
    default: {
      const peak = Math.min(1.8, h.w * 0.3);
      gableRoof(ctx, x0, x1, y1 - 0.05, peak, h.roof);
      if (style === 'bakery' || style === 'home') chimney(ctx, x1 - 0.9, y1 + peak * 0.25, peak * 0.7, fx, t);
      if (style === 'hut' && h.id === 'nibhut') drawKiteShape(ctx, h.x + 0.6, y1 + peak + 0.7, 0.4, '#3f8fd2', '#f6d365', t, true);
    }
  }

  // signs + extras
  if (h.sign) {
    const sy = style === 'stall' ? y1 + 0.3 : y1 - 0.42;
    const sw = Math.max(1.6, h.sign.length * 0.2 + 0.5);
    ctx.fillStyle = '#6b4430';
    roundRectPath(ctx, h.x - sw / 2, sy - 0.22, sw, 0.44, 0.08);
    ctx.fill();
    ctx.lineWidth = 0.03;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    worldText(ctx, h.sign, h.x, sy, 0.27, '#f6e7c8', 800);
  }
  if (style === 'post') {
    // a big envelope on the gable + the Ledgepost flag
    const ex = h.x;
    const ey = y1 + 0.75;
    ctx.fillStyle = '#f6ecd4';
    ctx.fillRect(ex - 0.45, ey - 0.3, 0.9, 0.6);
    ctx.strokeStyle = '#b5523f';
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.moveTo(ex - 0.45, ey + 0.3);
    ctx.lineTo(ex, ey - 0.02);
    ctx.lineTo(ex + 0.45, ey + 0.3);
    ctx.stroke();
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 0.03;
    ctx.strokeRect(ex - 0.45, ey - 0.3, 0.9, 0.6);
    const fx0 = x0 + 0.3;
    ctx.strokeStyle = '#4a4a55';
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.moveTo(fx0, y1 + 0.2);
    ctx.lineTo(fx0, y1 + 2.4);
    ctx.stroke();
    flag(ctx, fx0, y1 + 2.35, 1.0, 0.6, t, '#c0463a');
  }
  if (style === 'shop') {
    ctx.strokeStyle = '#c9a26b';
    ctx.lineWidth = 0.07;
    for (let i = 0; i < 2; i++) {
      ctx.beginPath();
      ctx.ellipse(x1 - 0.7 - i * 0.6, y0 + 1.3, 0.22, 0.3, 0, 0, TAU);
      ctx.stroke();
    }
  }
  if (style === 'kiteshop') {
    drawKiteShape(ctx, x0 + 0.9, y0 + 2.2, 0.35, '#e0504e', '#f6d365', t, false);
    drawKiteShape(ctx, x1 - 0.9, y0 + 2.1, 0.32, '#46a37a', '#ffffff', t, false);
  }
  if (style === 'cottage') {
    ctx.fillStyle = '#8a5a35';
    ctx.fillRect(wx - 0.45, wy - 0.5, 0.9, 0.16);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = ['#e94f6f', '#f4d35e', '#e98fb8', '#f4d35e'][i];
      ctx.beginPath();
      ctx.arc(wx - 0.33 + i * 0.22, wy - 0.28, 0.07, 0, TAU);
      ctx.fill();
    }
  }
}

function drawStall(ctx, h, t, night, lights) {
  const x0 = h.x - h.w / 2;
  const x1 = h.x + h.w / 2;
  const y0 = h.y + 0.15;
  // counter
  ctx.fillStyle = h.wall;
  ctx.fillRect(x0 + 0.2, y0, h.w - 0.4, 1.0);
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 0.04;
  ctx.strokeRect(x0 + 0.2, y0, h.w - 0.4, 1.0);
  ctx.fillStyle = '#8a5a35';
  ctx.fillRect(x0 + 0.1, y0 + 1.0, h.w - 0.2, 0.12);
  // goods on the counter
  const r = mulberry32(h.id.length * 99);
  for (let i = 0; i < 9; i++) {
    const gx = x0 + 0.45 + i * ((h.w - 0.9) / 8);
    ctx.fillStyle = ['#e94f4f', '#f4d35e', '#7fb24a', '#e98fb8', '#f2a33b'][Math.floor(r() * 5)];
    ctx.beginPath();
    if (r() < 0.5) ctx.arc(gx, y0 + 1.22, 0.1, 0, TAU);
    else ctx.rect(gx - 0.08, y0 + 1.12, 0.16, 0.24);
    ctx.fill();
  }
  // poles + striped canopy
  ctx.strokeStyle = '#6b4430';
  ctx.lineWidth = 0.08;
  ctx.beginPath();
  ctx.moveTo(x0 + 0.25, y0);
  ctx.lineTo(x0 + 0.25, y0 + h.h);
  ctx.moveTo(x1 - 0.25, y0);
  ctx.lineTo(x1 - 0.25, y0 + h.h);
  ctx.stroke();
  const cy = y0 + h.h;
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = x0 - 0.2 + (i * (h.w + 0.4)) / n;
    const b = a + (h.w + 0.4) / n;
    ctx.fillStyle = i % 2 ? '#fff4e0' : h.roof;
    ctx.beginPath();
    ctx.moveTo(a, cy);
    ctx.lineTo(b, cy);
    ctx.lineTo(b, cy - 0.35);
    ctx.quadraticCurveTo((a + b) / 2, cy - 0.55, a, cy - 0.35);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = h.roof;
  ctx.beginPath();
  ctx.moveTo(x0 - 0.2, cy);
  ctx.lineTo(h.x, cy + 0.55);
  ctx.lineTo(x1 + 0.2, cy);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 0.04;
  ctx.stroke();
  if (h.sign) worldText(ctx, h.sign, h.x, cy + 0.2, 0.22, '#3a2416', 900);
  if (night > 0.2) lights.push({ x: h.x, y: y0 + 1.6, r: 3, c: [255, 190, 110], i: 0.5 * night });
}

function flag(ctx, x, y, w, h, t, col) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  const n = 8;
  for (let i = 1; i <= n; i++) {
    const k = i / n;
    ctx.lineTo(x + k * w, y + Math.sin(t * 5 - k * 4) * 0.08 * k);
  }
  for (let i = n; i >= 0; i--) {
    const k = i / n;
    ctx.lineTo(x + k * w, y - h + Math.sin(t * 5 - k * 4) * 0.08 * k);
  }
  ctx.closePath();
  ctx.fillStyle = col;
  ctx.fill();
  ctx.lineWidth = 0.025;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.fillStyle = '#f6ecd4';
  ctx.fillRect(x + w * 0.3, y - h * 0.68, w * 0.36, h * 0.36);
}

export function drawKiteShape(ctx, x, y, s, c1, c2, t, tail) {
  const bob = Math.sin(t * 1.6 + x) * 0.12;
  const tilt = Math.sin(t * 1.1 + y) * 0.15;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.rotate(tilt);
  ctx.beginPath();
  ctx.moveTo(0, s * 1.4);
  ctx.lineTo(s, 0);
  ctx.lineTo(0, -s * 1.8);
  ctx.lineTo(-s, 0);
  ctx.closePath();
  ctx.fillStyle = c1;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, s * 1.4);
  ctx.lineTo(s, 0);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fillStyle = c2;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, -s * 1.8);
  ctx.lineTo(-s, 0);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, s * 1.4);
  ctx.lineTo(s, 0);
  ctx.lineTo(0, -s * 1.8);
  ctx.lineTo(-s, 0);
  ctx.closePath();
  ctx.lineWidth = 0.03;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  if (tail) {
    ctx.strokeStyle = c1;
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.8);
    for (let i = 1; i <= 6; i++) ctx.lineTo(Math.sin(t * 4 + i) * 0.12, -s * 1.8 - i * 0.2);
    ctx.stroke();
    ctx.fillStyle = c2;
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(Math.sin(t * 4 + i * 2) * 0.12, -s * 1.8 - i * 0.4, 0.05, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ---------- small props ----------
function drawProp(ctx, q, t, night, lights, fx) {
  switch (q.kind) {
    case 'lantern': {
      // iron arm from the wall + a hanging lamp
      ctx.strokeStyle = '#3d3a44';
      ctx.lineWidth = 0.05;
      ctx.beginPath();
      ctx.moveTo(q.x - 0.35, q.y + 0.3);
      ctx.lineTo(q.x - 0.35, q.y + 0.55);
      ctx.lineTo(q.x, q.y + 0.55);
      ctx.lineTo(q.x, q.y + 0.38);
      ctx.stroke();
      const sw = Math.sin(t * 1.3 + q.x) * 0.03;
      ctx.save();
      ctx.translate(q.x + sw, q.y + 0.38);
      ctx.fillStyle = '#2f2c35';
      ctx.fillRect(-0.13, -0.06, 0.26, 0.06);
      ctx.fillRect(-0.13, -0.42, 0.26, 0.05);
      const on = night > 0.15;
      ctx.fillStyle = on ? '#ffe39a' : 'rgba(230,220,190,0.9)';
      ctx.fillRect(-0.1, -0.37, 0.2, 0.31);
      ctx.strokeStyle = '#2f2c35';
      ctx.lineWidth = 0.025;
      ctx.strokeRect(-0.1, -0.37, 0.2, 0.31);
      if (on) {
        ctx.fillStyle = '#ff9a3c';
        ctx.beginPath();
        ctx.ellipse(0, -0.24, 0.035, 0.07 + Math.sin(t * 13 + q.x) * 0.01, 0, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      if (on) lights.push({ x: q.x, y: q.y + 0.15, r: 5, c: [255, 190, 100], i: night });
      break;
    }
    case 'bunting': {
      const n = Math.max(4, Math.round(Math.hypot(q.x1 - q.x0, q.y1 - q.y0) / 0.55));
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const k = i / n;
        pts.push([q.x0 + (q.x1 - q.x0) * k, q.y0 + (q.y1 - q.y0) * k - 0.5 * 4 * k * (1 - k)]);
      }
      ctx.strokeStyle = '#5a4a40';
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      const cols = ['#e0504e', '#f4d35e', '#3f8fd2', '#7fb24a', '#e98fb8'];
      for (let i = 0; i < n; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[i + 1];
        const sw = Math.sin(t * 3 + i) * 0.04;
        ctx.fillStyle = cols[i % cols.length];
        ctx.beginPath();
        ctx.moveTo(ax + 0.04, ay);
        ctx.lineTo(bx - 0.04, by);
        ctx.lineTo((ax + bx) / 2 + sw, (ay + by) / 2 - 0.32);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'laundry': {
      ctx.strokeStyle = '#5a4a40';
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      ctx.moveTo(q.x0, q.y0);
      ctx.quadraticCurveTo((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2 - 0.25, q.x1, q.y1);
      ctx.stroke();
      const cols = ['#e9e4d8', '#3f8fd2', '#f4d35e', '#e0504e'];
      for (let i = 0; i < 4; i++) {
        const k = (i + 0.7) / 4.4;
        const x = q.x0 + (q.x1 - q.x0) * k;
        const y = q.y0 + (q.y1 - q.y0) * k - 0.25 * 4 * k * (1 - k);
        const sw = Math.sin(t * 2.3 + i) * 0.06;
        ctx.fillStyle = cols[i];
        ctx.beginPath();
        ctx.moveTo(x - 0.2, y);
        ctx.lineTo(x + 0.2, y);
        ctx.lineTo(x + 0.17 + sw, y - 0.5);
        ctx.lineTo(x - 0.17 + sw, y - 0.5);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'plant': {
      ctx.fillStyle = '#c0663e';
      ctx.beginPath();
      ctx.moveTo(q.x - 0.2, q.y + 0.4);
      ctx.lineTo(q.x + 0.2, q.y + 0.4);
      ctx.lineTo(q.x + 0.15, q.y + 0.1);
      ctx.lineTo(q.x - 0.15, q.y + 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = OUT;
      ctx.lineWidth = 0.025;
      ctx.stroke();
      const r = mulberry32(Math.round(q.x * 31 + q.y * 7) >>> 0);
      for (let i = 0; i < 6; i++) {
        const a = Math.PI * (0.15 + 0.7 * (i / 5)) + Math.sin(t * 1.5 + i) * 0.05;
        ctx.fillStyle = i % 2 ? '#5f9a44' : '#77b04f';
        ctx.beginPath();
        ctx.ellipse(q.x + Math.cos(a) * 0.22, q.y + 0.45 + Math.sin(a) * 0.22, 0.16, 0.07, a, 0, TAU);
        ctx.fill();
      }
      if (r() < 0.6) {
        ctx.fillStyle = r() < 0.5 ? '#e94f6f' : '#f4d35e';
        ctx.beginPath();
        ctx.arc(q.x, q.y + 0.72, 0.08, 0, TAU);
        ctx.fill();
      }
      break;
    }
    case 'sign': {
      ctx.fillStyle = '#6b4430';
      ctx.fillRect(q.x - 0.05, q.y, 0.1, 1.1);
      const w = Math.max(1.5, q.text.length * 0.2 + 0.4);
      roundRectPath(ctx, q.x - w / 2, q.y + 0.95, w, 0.6, 0.08);
      ctx.fillStyle = '#8a5a35';
      ctx.fill();
      ctx.lineWidth = 0.035;
      ctx.strokeStyle = OUT;
      ctx.stroke();
      worldText(ctx, q.text, q.x, q.y + 1.32, 0.24, '#fbeed2', 900);
      if (q.sub) worldText(ctx, q.sub, q.x, q.y + 1.09, 0.15, '#f2d7a8', 700);
      break;
    }
    case 'crate':
      ctx.fillStyle = '#a7743f';
      ctx.fillRect(q.x - 0.3, q.y + 0.12, 0.6, 0.55);
      ctx.strokeStyle = '#6b4430';
      ctx.lineWidth = 0.05;
      ctx.strokeRect(q.x - 0.3, q.y + 0.12, 0.6, 0.55);
      ctx.beginPath();
      ctx.moveTo(q.x - 0.3, q.y + 0.12);
      ctx.lineTo(q.x + 0.3, q.y + 0.67);
      ctx.stroke();
      break;
    case 'barrel':
      roundRectPath(ctx, q.x - 0.25, q.y + 0.12, 0.5, 0.7, 0.12);
      ctx.fillStyle = '#8a5a35';
      ctx.fill();
      ctx.strokeStyle = '#3d3a44';
      ctx.lineWidth = 0.04;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(q.x - 0.25, q.y + 0.3);
      ctx.lineTo(q.x + 0.25, q.y + 0.3);
      ctx.moveTo(q.x - 0.25, q.y + 0.64);
      ctx.lineTo(q.x + 0.25, q.y + 0.64);
      ctx.stroke();
      break;
    case 'hammock': {
      ctx.strokeStyle = '#5a4a40';
      ctx.lineWidth = 0.03;
      const sag = 0.5 + Math.sin(t * 0.9) * 0.03;
      ctx.beginPath();
      ctx.moveTo(q.x0, q.y);
      ctx.quadraticCurveTo((q.x0 + q.x1) / 2, q.y - sag * 2, q.x1, q.y);
      ctx.lineTo(q.x1, q.y - 0.05);
      ctx.quadraticCurveTo((q.x0 + q.x1) / 2, q.y - sag * 2 - 0.25, q.x0, q.y - 0.05);
      ctx.closePath();
      ctx.fillStyle = '#e3b65a';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#3d3a44';
      for (const x of [q.x0, q.x1]) {
        ctx.beginPath();
        ctx.arc(x, q.y + 0.05, 0.06, 0, TAU);
        ctx.fill();
      }
      break;
    }
    case 'nests': {
      const r = mulberry32(4242);
      for (let i = 0; i < q.n; i++) {
        const x = q.x0 + r() * (q.x1 - q.x0);
        const y = q.y0 + r() * (q.y1 - q.y0);
        if (Math.abs(y - 130) < 1.2 || (Math.abs(y - 139) < 1.2 && x > 16 && x < 30)) continue;
        drawNest(ctx, x, y, 0.8 + r() * 0.4, r() < 0.4, t, i);
      }
      break;
    }
    case 'shrooms': {
      const r = mulberry32(Math.round(q.x0 * 13) >>> 0);
      for (let i = 0; i < q.n; i++) {
        const x = q.x0 + r() * (q.x1 - q.x0);
        const s = 0.6 + r() * 0.8;
        const c = r() < 0.5 ? [90, 230, 210] : [190, 130, 255];
        ctx.fillStyle = '#e9dfc8';
        ctx.fillRect(x - 0.04 * s, q.y + 0.12, 0.08 * s, 0.28 * s);
        ctx.fillStyle = `rgb(${c[0] * 0.7 + night * 60 | 0},${c[1] * 0.7 + night * 25 | 0},${c[2] * 0.75 + night * 30 | 0})`;
        ctx.beginPath();
        ctx.ellipse(x, q.y + 0.12 + 0.28 * s, 0.17 * s, 0.11 * s, 0, 0, Math.PI);
        ctx.fill();
        if (i % 3 === 0) lights.push({ x, y: q.y + 0.5, r: 2.2 * s, c, i: 0.25 + 0.45 * night });
      }
      break;
    }
    case 'kite': {
      const bx = q.x + Math.sin(t * 0.7 + q.x) * 0.6;
      const by = q.y + Math.sin(t * 0.9 + q.y) * 0.4;
      ctx.strokeStyle = 'rgba(240,240,240,0.7)';
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      ctx.moveTo(bx, by - 0.5);
      ctx.quadraticCurveTo(bx + 1, (by + 8) / 2, q.x + 1.5, 8.9);
      ctx.stroke();
      drawKiteShape(ctx, bx, by, 0.55, q.c, q.c2, t, true);
      break;
    }
    default:
      break;
  }
  void fx;
}

function drawNest(ctx, x, y, s, bird, t, i) {
  ctx.fillStyle = '#7d5a3c';
  ctx.beginPath();
  ctx.ellipse(x, y, 0.32 * s, 0.24 * s, 0, Math.PI, TAU);
  ctx.fill();
  ctx.fillStyle = '#5c3f28';
  ctx.beginPath();
  ctx.ellipse(x, y, 0.32 * s, 0.07 * s, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,25,15,0.5)';
  ctx.lineWidth = 0.02;
  ctx.beginPath();
  ctx.ellipse(x, y - 0.06 * s, 0.26 * s, 0.13 * s, 0, Math.PI * 1.1, Math.PI * 1.9);
  ctx.stroke();
  if (bird) {
    const bob = Math.sin(t * 3 + i) * 0.02;
    ctx.fillStyle = '#26304a';
    ctx.beginPath();
    ctx.arc(x, y + 0.1 * s + bob, 0.1 * s, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#f4f1ea';
    ctx.beginPath();
    ctx.arc(x + 0.02, y + 0.06 * s + bob, 0.05 * s, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#e0504e';
    ctx.beginPath();
    ctx.arc(x + 0.06 * s, y + 0.13 * s + bob, 0.025 * s, 0, TAU);
    ctx.fill();
  }
}

// ---------- caves ----------
export function drawCaves(ctx) {
  for (const c of CAVES) {
    const g = ctx.createRadialGradient(c.x, c.y - c.ry * 0.2, 0.5, c.x, c.y, Math.max(c.rx, c.ry));
    g.addColorStop(0, 'rgba(14,16,20,0.95)');
    g.addColorStop(0.75, 'rgba(24,24,28,0.9)');
    g.addColorStop(1, 'rgba(40,36,36,0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, c.rx * 1.05, c.ry * 1.05, 0, 0, TAU);
    ctx.fill();
    // rim + stalactites
    ctx.strokeStyle = 'rgba(30,22,22,0.6)';
    ctx.lineWidth = 0.2;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, c.rx, c.ry, 0, Math.PI * 0.05, Math.PI * 0.95);
    ctx.stroke();
    ctx.fillStyle = 'rgba(70,62,58,0.95)';
    const r = mulberry32(55);
    for (let i = 0; i < 16; i++) {
      const a = Math.PI * (0.12 + 0.76 * (i / 15));
      const x = c.x + Math.cos(a) * c.rx * 0.96;
      const y = c.y + Math.sin(a) * c.ry * 0.96;
      const len = 0.5 + r() * 1.4;
      ctx.beginPath();
      ctx.moveTo(x - 0.25, y + 0.05);
      ctx.lineTo(x + 0.25, y + 0.05);
      ctx.lineTo(x + (r() - 0.5) * 0.1, y - len);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#4e7a3c';
    for (let i = 0; i < 12; i++) {
      const a = Math.PI * (0.08 + 0.84 * r());
      ctx.beginPath();
      ctx.ellipse(c.x + Math.cos(a) * c.rx, c.y + Math.sin(a) * c.ry + 0.1, 0.5 + r() * 0.4, 0.16, 0, 0, TAU);
      ctx.fill();
    }
  }
}

// ---------- waterfalls ----------
export function drawWaterfall(ctx, f, t, x0, x1, vy0, vy1) {
  if (f.x + f.w < x0 || f.x - f.w > x1 || f.y1 < vy0 || f.y0 > vy1) return;
  const a = Math.max(f.y0, vy0 - 2);
  const b = Math.min(f.y1, vy1 + 2);
  const g = ctx.createLinearGradient(f.x - f.w, 0, f.x + f.w, 0);
  g.addColorStop(0, 'rgba(190,225,240,0)');
  g.addColorStop(0.25, 'rgba(200,232,245,0.55)');
  g.addColorStop(0.5, 'rgba(225,244,252,0.7)');
  g.addColorStop(0.75, 'rgba(200,232,245,0.55)');
  g.addColorStop(1, 'rgba(190,225,240,0)');
  ctx.fillStyle = g;
  ctx.fillRect(f.x - f.w, a, f.w * 2, b - a);
  // falling streaks
  ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const sx = f.x - f.w * 0.7 + (i / 8) * f.w * 1.4;
    ctx.strokeStyle = `rgba(255,255,255,${0.25 + (i % 3) * 0.12})`;
    ctx.lineWidth = 0.05 + (i % 2) * 0.04;
    ctx.setLineDash([1.2 + (i % 3) * 0.6, 0.8 + (i % 4) * 0.5]);
    ctx.lineDashOffset = -(t * (9 + (i % 3) * 2)) - i * 1.7;
    ctx.beginPath();
    ctx.moveTo(sx, b);
    ctx.lineTo(sx + Math.sin(i) * 0.05, a);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // the dark crack it pours out of
  if (f.y1 < vy1 + 2 && f.y1 > vy0 - 2) {
    ctx.fillStyle = 'rgba(25,20,22,0.85)';
    ctx.beginPath();
    ctx.ellipse(f.x, f.y1, f.w * 0.75, 0.45, 0, 0, TAU);
    ctx.fill();
  }
  // mist where it fades out
  if (f.y0 > vy0 - 4) {
    const m = ctx.createRadialGradient(f.x, f.y0, 0.2, f.x, f.y0, f.w * 3);
    m.addColorStop(0, 'rgba(235,245,250,0.6)');
    m.addColorStop(1, 'rgba(235,245,250,0)');
    ctx.fillStyle = m;
    ctx.beginPath();
    ctx.arc(f.x, f.y0, f.w * 3, 0, TAU);
    ctx.fill();
  }
}

// ---------- the Lampwick lamp ----------
export function drawLamp(ctx, lit, t, night, lights) {
  const { x, y, top } = LAMP;
  // stone column under the gallery
  ctx.fillStyle = '#9a8f86';
  ctx.fillRect(x - 1.3, 40.1, 2.6, y - 40.1);
  ctx.strokeStyle = 'rgba(40,30,30,0.35)';
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  for (let yy = 40.6; yy < y; yy += 0.6) {
    ctx.moveTo(x - 1.3, yy);
    ctx.lineTo(x + 1.3, yy);
  }
  ctx.stroke();
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 0.05;
  ctx.strokeRect(x - 1.3, 40.1, 2.6, y - 40.1);
  // lamp house
  const gy0 = y + 0.2;
  const gy1 = top - 2.6;
  ctx.fillStyle = '#2f333e';
  ctx.fillRect(x - 1.7, gy0, 3.4, 0.35);
  const glow = lit ? 0.65 + 0.35 * Math.sin(t * 2.2) * 0.2 + 0.35 : 0;
  ctx.fillStyle = lit ? `rgba(255,${226 + glow * 20 | 0},140,1)` : 'rgba(120,140,150,0.75)';
  ctx.fillRect(x - 1.4, gy0 + 0.35, 2.8, gy1 - gy0 - 0.35);
  ctx.strokeStyle = '#2f333e';
  ctx.lineWidth = 0.08;
  ctx.beginPath();
  for (let i = 0; i <= 4; i++) {
    ctx.moveTo(x - 1.4 + i * 0.7, gy0 + 0.35);
    ctx.lineTo(x - 1.4 + i * 0.7, gy1);
  }
  ctx.stroke();
  if (lit) {
    ctx.fillStyle = '#fff6d0';
    ctx.beginPath();
    ctx.arc(x, (gy0 + gy1) / 2 + 0.2, 0.55, 0, TAU);
    ctx.fill();
    lights.push({ x, y: (gy0 + gy1) / 2, r: 22, c: [255, 220, 140], i: 0.5 + 0.7 * night });
    lights.push({ x, y: (gy0 + gy1) / 2, r: 6, c: [255, 240, 200], i: 1 });
  } else {
    ctx.strokeStyle = 'rgba(230,230,230,0.35)';
    ctx.lineWidth = 0.015;
    ctx.beginPath();
    ctx.moveTo(x - 1.4, gy1);
    ctx.lineTo(x - 0.8, gy1 - 0.6);
    ctx.moveTo(x - 1.4, gy1 - 0.3);
    ctx.lineTo(x - 1.0, gy1 - 0.6);
    ctx.stroke();
  }
  // roof cone + finial
  ctx.beginPath();
  ctx.moveTo(x - 2, gy1);
  ctx.lineTo(x, top - 0.4);
  ctx.lineTo(x + 2, gy1);
  ctx.closePath();
  ctx.fillStyle = '#3b5d8a';
  ctx.fill();
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 0.05;
  ctx.stroke();
  ctx.fillStyle = '#d6b35a';
  ctx.beginPath();
  ctx.arc(x, top - 0.2, 0.22, 0, TAU);
  ctx.fill();
  // the maker's mark
  ctx.strokeStyle = 'rgba(30,30,40,0.6)';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.arc(x + 0.9, 43, 0.3, 0, TAU);
  ctx.moveTo(x + 0.55, 42.65);
  ctx.lineTo(x + 1.25, 43.35);
  ctx.stroke();
}

// ---------- carvings ----------
function groove(ctx, draw, w = 0.09) {
  // carved look: a light edge, a dark edge, then the groove
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.translate(0.05, -0.05);
  ctx.strokeStyle = 'rgba(255,240,215,0.35)';
  ctx.lineWidth = w;
  draw();
  ctx.translate(-0.09, 0.09);
  ctx.strokeStyle = 'rgba(30,18,18,0.55)';
  draw();
  ctx.restore();
}

function stroke(ctx, f) {
  ctx.beginPath();
  f();
  ctx.stroke();
}

export function drawWatcher(ctx, t) {
  const cx = -2.5;
  const cy = 19.8;
  // face: a worn oval
  groove(ctx, () => stroke(ctx, () => ctx.ellipse(cx, cy, 4.1, 5.0, 0, 0, TAU)), 0.16);
  // brows
  groove(ctx, () =>
    stroke(ctx, () => {
      ctx.moveTo(cx - 3.0, cy + 1.6);
      ctx.quadraticCurveTo(cx - 1.8, cy + 2.6, cx - 0.5, cy + 1.7);
      ctx.moveTo(cx + 0.5, cy + 1.7);
      ctx.quadraticCurveTo(cx + 1.8, cy + 2.6, cx + 3.0, cy + 1.6);
    }), 0.14);
  // eyes (looking UP)
  for (const k of [-1, 1]) {
    const ex = cx + k * 1.6;
    const ey = cy + 0.8;
    groove(ctx, () =>
      stroke(ctx, () => {
        ctx.moveTo(ex - 1.0, ey);
        ctx.quadraticCurveTo(ex, ey + 0.85, ex + 1.0, ey);
        ctx.quadraticCurveTo(ex, ey - 0.6, ex - 1.0, ey);
      }), 0.1);
    ctx.fillStyle = 'rgba(30,20,20,0.35)';
    ctx.beginPath();
    ctx.arc(ex, ey + 0.28, 0.26, 0, TAU);
    ctx.fill();
  }
  // nose + mouth
  groove(ctx, () =>
    stroke(ctx, () => {
      ctx.moveTo(cx - 0.2, cy + 1.2);
      ctx.lineTo(cx - 0.45, cy - 0.9);
      ctx.quadraticCurveTo(cx, cy - 1.25, cx + 0.45, cy - 0.9);
      ctx.moveTo(cx - 1.6, cy - 2.2);
      ctx.quadraticCurveTo(cx, cy - 2.9, cx + 1.6, cy - 2.2);
    }), 0.12);
  // old cracks through it
  ctx.strokeStyle = 'rgba(30,18,18,0.4)';
  ctx.lineWidth = 0.05;
  stroke(ctx, () => {
    ctx.moveTo(cx + 2.6, cy + 4.0);
    ctx.lineTo(cx + 2.1, cy + 2.4);
    ctx.lineTo(cx + 2.5, cy + 1.2);
    ctx.lineTo(cx + 1.9, cy - 0.5);
  });
  // moss in the grooves
  ctx.fillStyle = 'rgba(95,130,60,0.55)';
  for (const [dx, dy, r] of [[-3.6, -1.8, 0.4], [3.2, -2.9, 0.5], [-0.4, -4.6, 0.45], [1.2, 4.4, 0.35]]) {
    ctx.beginPath();
    ctx.ellipse(cx + dx, cy + dy, r, r * 0.45, 0, 0, TAU);
    ctx.fill();
  }
  void t;
}

export function drawCarving(ctx, c, found, t, near) {
  if (c.id === 'watcher') {
    // the plaque under the face
    ctx.fillStyle = 'rgba(120,110,100,0.85)';
    roundRectPath(ctx, c.x - 0.6, c.y - 0.35, 1.2, 0.7, 0.1);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,20,20,0.6)';
    ctx.lineWidth = 0.03;
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      ctx.moveTo(c.x - 0.4, c.y + 0.15 - i * 0.15);
      ctx.lineTo(c.x + 0.4 - i * 0.1, c.y + 0.15 - i * 0.15);
    }
    ctx.stroke();
  } else if (c.id === 'rivet') {
    const g = ctx.createRadialGradient(c.x - 0.6, c.y + 0.6, 0.2, c.x, c.y, 2.2);
    g.addColorStop(0, '#a59a8f');
    g.addColorStop(0.7, '#6d5f58');
    g.addColorStop(1, '#4a3e3a');
    ctx.fillStyle = 'rgba(120,60,30,0.35)';
    ctx.fillRect(c.x - 1.2, c.y - 7, 2.4, 7);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c.x, c.y, 2.2, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 0.06;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(c.x, c.y, 1.7, 0, TAU);
    ctx.stroke();
  } else if (c.id === 'glyphs') {
    const glow = 0.5 + 0.3 * Math.sin(t * 1.5);
    ctx.strokeStyle = `rgba(120,255,170,${glow})`;
    ctx.lineWidth = 0.05;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(c.x - 1.8, c.y + 1.1);
    ctx.lineTo(c.x + 1.8, c.y - 1.1);
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const x = c.x - 1.5 + i * 0.6;
      const y = c.y + 0.92 - i * 0.37 - 0.25;
      ctx.beginPath();
      ctx.arc(x, y + 0.22, 0.07, 0, TAU);
      ctx.moveTo(x, y + 0.15);
      ctx.lineTo(x, y - 0.12);
      ctx.moveTo(x - 0.1, y - 0.3);
      ctx.lineTo(x, y - 0.12);
      ctx.lineTo(x + 0.1, y - 0.3);
      ctx.moveTo(x, y + 0.08);
      ctx.lineTo(x + 0.12, y + 0.2);
      ctx.stroke();
    }
  } else if (c.id === 'lampmark') {
    // drawn with the lamp
  } else {
    // Marrow's chalk scratches: an "M", a little arrow and tally marks
    ctx.strokeStyle = 'rgba(250,250,245,0.82)';
    ctx.lineWidth = 0.035;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(c.x - 0.3, c.y - 0.2);
    ctx.lineTo(c.x - 0.3, c.y + 0.2);
    ctx.lineTo(c.x - 0.15, c.y);
    ctx.lineTo(c.x, c.y + 0.2);
    ctx.lineTo(c.x, c.y - 0.2);
    for (let i = 0; i < 4; i++) {
      ctx.moveTo(c.x + 0.15 + i * 0.07, c.y - 0.18);
      ctx.lineTo(c.x + 0.15 + i * 0.07, c.y + 0.05);
    }
    ctx.moveTo(c.x + 0.12, c.y + 0.12);
    ctx.lineTo(c.x + 0.45, c.y + 0.12);
    ctx.moveTo(c.x + 0.36, c.y + 0.2);
    ctx.lineTo(c.x + 0.45, c.y + 0.12);
    ctx.lineTo(c.x + 0.36, c.y + 0.04);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(250,250,245,0.4)';
    ctx.beginPath();
    ctx.ellipse(c.x + 0.05, c.y, 0.6, 0.38, 0, 0, TAU);
    ctx.stroke();
  }
  // a shimmer until you've read it
  if (!found) {
    const a = (near ? 0.75 : 0.45) + 0.25 * Math.sin(t * 3);
    ctx.fillStyle = `rgba(255,235,170,${a})`;
    for (let i = 0; i < 3; i++) {
      const ang = t * 1.4 + (i * TAU) / 3;
      ctx.beginPath();
      ctx.arc(c.x + Math.cos(ang) * 0.7, c.y + 0.5 + Math.sin(ang) * 0.3, 0.05, 0, TAU);
      ctx.fill();
    }
  }
}

// ---------- Post Line posts + broken ends ----------
export function drawPosts(ctx, R, t, x0, y0, x1, y1) {
  for (const PL of POST_LINES) {
    PL.posts.forEach(([x, y], i) => {
      if (x < x0 || x > x1 || y < y0 || y > y1) return;
      ctx.fillStyle = '#3d4250';
      ctx.fillRect(x - 0.14, y - 0.22, 0.28, 0.44);
      ctx.strokeStyle = '#22252d';
      ctx.lineWidth = 0.03;
      ctx.strokeRect(x - 0.14, y - 0.22, 0.28, 0.44);
      ctx.strokeStyle = '#b8bcc8';
      ctx.lineWidth = 0.04;
      ctx.beginPath();
      ctx.arc(x, y + 0.02, 0.08, 0, TAU);
      ctx.stroke();
      // the stamped mark
      ctx.strokeStyle = 'rgba(200,200,210,0.6)';
      ctx.lineWidth = 0.015;
      ctx.beginPath();
      ctx.arc(x, y - 0.13, 0.05, 0, TAU);
      ctx.moveTo(x - 0.06, y - 0.19);
      ctx.lineTo(x + 0.06, y - 0.07);
      ctx.stroke();
      // a dangling broken end
      const broken = !R.fixed.has(PL.id) && (i === PL.broken || i === PL.broken + 1);
      if (broken) {
        const dir = i === PL.broken ? 1 : -1;
        ctx.strokeStyle = '#d8b884';
        ctx.lineWidth = 0.06;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
        const sw = Math.sin(t * 1.7 + x) * 0.15;
        ctx.quadraticCurveTo(x + dir * 0.4, y - 0.9, x + dir * 0.15 + sw, y - 1.8);
        ctx.stroke();
        ctx.strokeStyle = '#efe0c0';
        ctx.lineWidth = 0.02;
        ctx.beginPath();
        ctx.moveTo(x + dir * 0.15 + sw, y - 1.8);
        ctx.lineTo(x + dir * 0.15 + sw - 0.06, y - 1.95);
        ctx.moveTo(x + dir * 0.15 + sw, y - 1.8);
        ctx.lineTo(x + dir * 0.15 + sw + 0.06, y - 1.97);
        ctx.stroke();
      }
    });
  }
}

// ---------- mailboxes (flag up when you carry post for them) ----------
export function drawMailboxes(ctx, wanted, t, x0, x1) {
  for (const m of MAILBOXES) {
    if (m.x < x0 || m.x > x1) continue;
    const owner = HOUSE_OWNER[m.id];
    if (owner === 'you' && !wanted.has('you')) continue;
    const up = wanted.has(owner);
    ctx.fillStyle = '#5c3b24';
    ctx.fillRect(m.x - 0.04, m.y + 0.12, 0.08, 0.8);
    roundRectPath(ctx, m.x - 0.2, m.y + 0.86, 0.4, 0.3, 0.12);
    ctx.fillStyle = '#c0463a';
    ctx.fill();
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 0.025;
    ctx.stroke();
    ctx.strokeStyle = '#2f2c35';
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.moveTo(m.x + 0.2, m.y + 0.95);
    ctx.lineTo(m.x + 0.2, m.y + (up ? 1.4 : 1.05));
    ctx.stroke();
    ctx.fillStyle = up ? '#f2b84b' : '#8a8a8a';
    ctx.fillRect(m.x + 0.2, m.y + (up ? 1.24 : 0.98), up ? 0.18 : 0.12, up ? 0.14 : 0.08);
    if (up) {
      const a = 0.5 + 0.5 * Math.sin(t * 4);
      ctx.strokeStyle = `rgba(255,220,120,${a})`;
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.arc(m.x, m.y + 1.0, 0.45, 0, TAU);
      ctx.stroke();
    }
  }
}

// ---------- everything placed in the visible box ----------
export function drawVillage(ctx, box, t, night, lights, fx, G) {
  const { x0, y0, x1, y1 } = box;
  for (const q of PROPS) {
    if (q.kind === 'bunting' || q.kind === 'laundry' || q.kind === 'hammock' || q.kind === 'nests' || q.kind === 'shrooms') {
      const bx0 = Math.min(q.x0, q.x1 ?? q.x0);
      const bx1 = Math.max(q.x0, q.x1 ?? q.x0);
      const by0 = Math.min(q.y0 ?? q.y, q.y1 ?? q.y) - 1;
      const by1 = Math.max(q.y0 ?? q.y, q.y1 ?? q.y) + 1;
      if (!inView({ x0: bx0, x1: bx1, y0: by0, y1: by1 }, x0, y0, x1, y1)) continue;
    } else if (q.x < x0 - 3 || q.x > x1 + 3 || q.y < y0 - 3 || q.y > y1 + 3) continue;
    if (q.kind === 'kite' || q.kind === 'bunting' || q.kind === 'laundry') continue; // drawn in front later
    drawProp(ctx, q, t, night, lights, fx);
  }
  for (const h of HOUSES) {
    if (h.x + h.w < x0 - 2 || h.x - h.w > x1 + 2 || h.y + h.h + 3 < y0 || h.y > y1 + 1) continue;
    drawHouse(ctx, h, t, night, lights, fx);
  }
  void G;
}

// things that hang in front (bunting, washing, kites)
export function drawVillageFront(ctx, box, t, night, lights) {
  const { x0, y0, x1, y1 } = box;
  for (const q of PROPS) {
    if (q.kind !== 'kite' && q.kind !== 'bunting' && q.kind !== 'laundry') continue;
    const qx = q.x ?? q.x0;
    const qy = q.y ?? q.y0;
    if (qx < x0 - 20 || qx > x1 + 20 || qy < y0 - 6 || qy > y1 + 6) continue;
    drawProp(ctx, q, t, night, lights, null);
  }
}

export function carvingInView(c, x0, y0, x1, y1) {
  const r = c.id === 'watcher' ? 7 : 3;
  return c.x + r > x0 && c.x - r < x1 && c.y + r > y0 && c.y - r < y1;
}

export { CARVINGS, WATERFALLS, hash2 };
