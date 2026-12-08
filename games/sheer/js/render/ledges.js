// =============================================================
//  LEDGES — rock shelves, wooden decks, stone and iron, ladders
// =============================================================
//  Drawn as vector shapes on top of the painted wall: a lit top
//  surface, a darker front face, a soft shadow on the rock below and
//  little tufts of grass / flowers / snow / moss on top.
//  World units (metres), y up.
// =============================================================

import { mulberry32 } from '../core/noise.js';
import { rockColor } from '../core/wall.js';

const col = [0, 0, 0];
const rgb = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const OUT = 'rgba(40,28,30,0.7)';

// cache the jagged outline of each rock ledge
const shapes = new Map();
function rockShape(L) {
  let s = shapes.get(L.id);
  if (s) return s;
  if (shapes.size > 600) shapes.clear();
  const r = mulberry32(L.seed || 1);
  const len = L.x1 - L.x0;
  const n = Math.max(3, Math.round(len / 0.45));
  const top = [];
  const bot = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = L.x0 + t * len;
    const mid = Math.sin(t * Math.PI);
    top.push([x, L.y + 0.12 + 0.04 * mid + (r() - 0.5) * 0.03]);
    bot.push([x, L.y - (0.12 + 0.3 * Math.pow(mid, 0.6)) - r() * 0.08 * mid]);
  }
  const deco = [];
  const nd = Math.floor(len / 1.1 + r() * 2);
  for (let i = 0; i < nd; i++) deco.push({ x: L.x0 + 0.2 + r() * (len - 0.4), k: r(), s: 0.6 + r() * 0.6 });
  s = { top, bot, deco };
  shapes.set(L.id, s);
  return s;
}

export function drawLedgeShadow(ctx, L) {
  const w = L.x1 - L.x0;
  const g = ctx.createLinearGradient(0, L.y, 0, L.y - 1.1);
  g.addColorStop(0, 'rgba(20,12,24,0.42)');
  g.addColorStop(1, 'rgba(20,12,24,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(L.x0 - 0.05, L.y);
  ctx.lineTo(L.x1 + 0.05, L.y);
  ctx.lineTo(L.x1 + 0.3, L.y - 1.1);
  ctx.lineTo(L.x0 + 0.1 + w * 0.05, L.y - 1.1);
  ctx.closePath();
  ctx.fill();
}

export function drawLedge(ctx, L, t, night) {
  if (L.kind === 'wood') return drawDeck(ctx, L);
  if (L.kind === 'iron') return drawIron(ctx, L);
  const S = rockShape(L);
  rockColor(L.y, col);
  const stone = L.kind === 'stone';
  // front face
  ctx.beginPath();
  ctx.moveTo(S.top[0][0], L.y);
  for (const [x, y] of S.bot) ctx.lineTo(x, y);
  ctx.lineTo(S.top[S.top.length - 1][0], L.y);
  ctx.closePath();
  const fg = ctx.createLinearGradient(0, L.y, 0, L.y - 0.45);
  fg.addColorStop(0, rgb(col[0] * 0.78, col[1] * 0.74, col[2] * 0.74));
  fg.addColorStop(1, rgb(col[0] * 0.5, col[1] * 0.46, col[2] * 0.5));
  ctx.fillStyle = fg;
  ctx.fill();
  ctx.lineWidth = 0.03;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  if (stone) {
    // cut-stone blocks
    ctx.strokeStyle = 'rgba(40,30,30,0.35)';
    ctx.lineWidth = 0.025;
    ctx.beginPath();
    for (let x = L.x0 + 0.6; x < L.x1 - 0.2; x += 0.9) {
      ctx.moveTo(x, L.y);
      ctx.lineTo(x, L.y - 0.3);
    }
    ctx.moveTo(L.x0 + 0.1, L.y - 0.16);
    ctx.lineTo(L.x1 - 0.1, L.y - 0.16);
    ctx.stroke();
  }
  // top surface
  ctx.beginPath();
  ctx.moveTo(S.top[0][0], L.y - 0.02);
  for (const [x, y] of S.top) ctx.lineTo(x, y);
  ctx.lineTo(S.top[S.top.length - 1][0], L.y - 0.02);
  ctx.closePath();
  const tg = ctx.createLinearGradient(0, L.y + 0.16, 0, L.y);
  const lift = L.y > 200 ? 1.25 : 1.12;
  tg.addColorStop(0, rgb(Math.min(255, col[0] * lift + 8), Math.min(255, col[1] * lift + 8), Math.min(255, col[2] * lift + 8)));
  tg.addColorStop(1, rgb(col[0] * 1.02, col[1] * 0.98, col[2] * 0.96));
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.lineWidth = 0.025;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  // front lip highlight
  ctx.strokeStyle = 'rgba(255,240,220,0.35)';
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  ctx.moveTo(L.x0 + 0.1, L.y - 0.015);
  ctx.lineTo(L.x1 - 0.1, L.y - 0.015);
  ctx.stroke();
  // tufts on top
  drawTufts(ctx, L, S, t);
}

function drawTufts(ctx, L, S, t) {
  const snowy = L.y > 240;
  const damp = L.y < -60;
  for (const d of S.deco) {
    const x = d.x;
    const y = L.y + 0.12;
    if (snowy) {
      ctx.fillStyle = 'rgba(245,248,255,0.95)';
      ctx.beginPath();
      ctx.ellipse(x, y, 0.35 * d.s, 0.07 * d.s, 0, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    if (d.k < 0.55) {
      // grass tuft
      const sway = Math.sin(t * 1.7 + x * 2) * 0.04;
      ctx.strokeStyle = damp ? '#5f8a4a' : d.k < 0.3 ? '#7fa24a' : '#93ad52';
      ctx.lineWidth = 0.035;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        ctx.moveTo(x + i * 0.04, y);
        ctx.quadraticCurveTo(x + i * 0.07, y + 0.12 * d.s, x + i * 0.1 + sway, y + (0.18 + (2 - Math.abs(i)) * 0.05) * d.s);
      }
      ctx.stroke();
    } else if (d.k < 0.75) {
      // little flowers
      ctx.strokeStyle = '#6f9a44';
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 0.02, y + 0.2 * d.s);
      ctx.moveTo(x + 0.12, y);
      ctx.lineTo(x + 0.1, y + 0.15 * d.s);
      ctx.stroke();
      ctx.fillStyle = d.k < 0.65 ? '#f4d35e' : '#e98fb8';
      for (const [dx, dy] of [[0.02, 0.2], [0.1, 0.15]]) {
        ctx.beginPath();
        ctx.arc(x + dx, y + dy * d.s, 0.04, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (d.k < 0.9) {
      // pebbles
      ctx.fillStyle = 'rgba(90,70,60,0.8)';
      ctx.beginPath();
      ctx.ellipse(x, y + 0.03, 0.07, 0.045, 0, 0, Math.PI * 2);
      ctx.ellipse(x + 0.12, y + 0.02, 0.05, 0.035, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // moss cushion
      ctx.fillStyle = damp ? '#4e7a3c' : '#6b8f3e';
      ctx.beginPath();
      ctx.ellipse(x, y, 0.26 * d.s, 0.08, 0, 0, Math.PI);
      ctx.fill();
    }
  }
}

function drawDeck(ctx, L) {
  const x0 = L.x0;
  const x1 = L.x1;
  const y = L.y;
  // brackets bolted into the wall
  ctx.strokeStyle = '#5c3b24';
  ctx.lineWidth = 0.09;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let x = x0 + 0.6; x < x1; x += 3.2) {
    ctx.moveTo(x, y - 0.2);
    ctx.lineTo(x + 0.55, y - 1.05);
  }
  ctx.moveTo(x1 - 0.6, y - 0.2);
  ctx.lineTo(x1 - 1.15, y - 1.05);
  ctx.stroke();
  ctx.fillStyle = '#4a4a55';
  for (let x = x0 + 0.6; x < x1; x += 3.2) {
    ctx.beginPath();
    ctx.arc(x + 0.55, y - 1.05, 0.06, 0, Math.PI * 2);
    ctx.fill();
  }
  // front beam
  ctx.fillStyle = '#8a5a35';
  ctx.fillRect(x0, y - 0.24, x1 - x0, 0.24);
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 0.03;
  ctx.strokeRect(x0, y - 0.24, x1 - x0, 0.24);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(x0, y - 0.24, x1 - x0, 0.07);
  // plank tops
  ctx.fillStyle = '#c99a62';
  ctx.fillRect(x0 - 0.05, y, x1 - x0 + 0.1, 0.15);
  ctx.strokeStyle = 'rgba(90,55,30,0.55)';
  ctx.lineWidth = 0.02;
  ctx.beginPath();
  for (let x = x0 + 0.38; x < x1; x += 0.38) {
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.05, y + 0.15);
  }
  ctx.stroke();
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 0.03;
  ctx.strokeRect(x0 - 0.05, y, x1 - x0 + 0.1, 0.15);
  ctx.strokeStyle = 'rgba(255,235,200,0.45)';
  ctx.beginPath();
  ctx.moveTo(x0, y + 0.012);
  ctx.lineTo(x1, y + 0.012);
  ctx.stroke();
  // nails
  ctx.fillStyle = '#4a3a30';
  for (let x = x0 + 0.2; x < x1; x += 0.76) {
    ctx.beginPath();
    ctx.arc(x, y - 0.12, 0.025, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawIron(ctx, L) {
  const { x0, x1, y } = L;
  ctx.fillStyle = '#3d4250';
  ctx.fillRect(x0, y - 0.16, x1 - x0, 0.16);
  ctx.fillStyle = '#596070';
  ctx.fillRect(x0, y, x1 - x0, 0.1);
  ctx.strokeStyle = '#262a33';
  ctx.lineWidth = 0.025;
  ctx.strokeRect(x0, y - 0.16, x1 - x0, 0.26);
  ctx.beginPath();
  for (let x = x0 + 0.2; x < x1; x += 0.2) {
    ctx.moveTo(x, y - 0.14);
    ctx.lineTo(x, y - 0.02);
  }
  ctx.stroke();
  // railing
  ctx.strokeStyle = '#2f333e';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(x0, y + 0.85);
  ctx.lineTo(x1, y + 0.85);
  for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / 6) {
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + 0.85);
  }
  ctx.stroke();
}

export function drawLadder(ctx, l) {
  const top = l.y1 + 0.95;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(30,20,20,0.35)';
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  ctx.moveTo(l.x - 0.25, l.y0 - 0.05);
  ctx.lineTo(l.x - 0.25, top - 0.05);
  ctx.moveTo(l.x + 0.33, l.y0 - 0.05);
  ctx.lineTo(l.x + 0.33, top - 0.05);
  ctx.stroke();
  ctx.strokeStyle = '#7a5332';
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  for (let y = l.y0 + 0.25; y < top - 0.05; y += 0.32) {
    ctx.moveTo(l.x - 0.28, y);
    ctx.lineTo(l.x + 0.28, y);
  }
  ctx.stroke();
  ctx.strokeStyle = '#a0703f';
  ctx.lineWidth = 0.09;
  ctx.beginPath();
  ctx.moveTo(l.x - 0.3, l.y0);
  ctx.lineTo(l.x - 0.3, top);
  ctx.moveTo(l.x + 0.3, l.y0);
  ctx.lineTo(l.x + 0.3, top);
  ctx.stroke();
}
