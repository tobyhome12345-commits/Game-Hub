// =============================================================
//  TEXTURES — painted by code on canvases (no image files)
// =============================================================
//  plate()    – worn diamond-plate metal (stairs, bridges)
//  concrete() – stained concrete (walls)
//  atlas()    – packs lots of little pictures (signs, numbers,
//               posters, the clock…) into ONE texture
// =============================================================

import { CanvasTexture, RepeatWrapping, SRGBColorSpace, LinearMipmapLinearFilter } from 'three';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function rng(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function finish(c, repeat = true) {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  t.minFilter = LinearMipmapLinearFilter;
  return t;
}

// blotchy noise, drawn as lots of soft circles
function blotches(ctx, w, h, r, n, alpha, light, R) {
  for (let i = 0; i < n; i++) {
    const x = R() * w, y = R() * h, s = (0.3 + R()) * r;
    const g = ctx.createRadialGradient(x, y, 0, x, y, s);
    const v = light ? 255 : 0;
    g.addColorStop(0, `rgba(${v},${v},${v},${alpha * R()})`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.fillStyle = g;
    // draw wrapped so the texture tiles
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.fillRect(x - s, y - s, s * 2, s * 2);
      ctx.restore();
    }
  }
}

export function plate() {
  const S = 256;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  const R = rng(11);
  ctx.fillStyle = '#c9c4bc';
  ctx.fillRect(0, 0, S, S);
  blotches(ctx, S, S, 60, 30, 0.25, false, R);
  // the raised diamonds
  const step = 32;
  for (let y = 0; y < S; y += step / 2) {
    for (let x = (y / (step / 2)) % 2 ? step / 2 : 0; x < S + step; x += step) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(-9, -2, 18, 4);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(-9, 2, 18, 1.6);
      ctx.restore();
    }
  }
  // scuffs and rust
  for (let i = 0; i < 70; i++) {
    ctx.strokeStyle = `rgba(255,255,255,${0.05 + R() * 0.12})`;
    ctx.lineWidth = 0.6 + R();
    ctx.beginPath();
    const x = R() * S, y = R() * S, a = R() * Math.PI, l = 6 + R() * 30;
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'multiply';
  for (let i = 0; i < 16; i++) {
    const x = R() * S, y = R() * S, s = 8 + R() * 30;
    const g = ctx.createRadialGradient(x, y, 0, x, y, s);
    g.addColorStop(0, 'rgba(150,80,40,0.55)');
    g.addColorStop(1, 'rgba(150,80,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - s, y - s, s * 2, s * 2);
  }
  return finish(c);
}

export function concrete() {
  const S = 512;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  const R = rng(5);
  ctx.fillStyle = '#d2cdc4';
  ctx.fillRect(0, 0, S, S);
  blotches(ctx, S, S, 90, 40, 0.22, false, R);
  blotches(ctx, S, S, 60, 30, 0.18, true, R);
  // speckles
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = R() < 0.5 ? `rgba(0,0,0,${R() * 0.18})` : `rgba(255,255,255,${R() * 0.12})`;
    ctx.fillRect(R() * S, R() * S, 1 + R() * 2, 1 + R() * 2);
  }
  // form-work lines and drips
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(0, S / 2 - 2, S, 3);
  ctx.fillRect(0, 0, S, 2);
  for (let i = 0; i < 26; i++) {
    const x = R() * S, y = R() * S, l = 30 + R() * 160;
    const g = ctx.createLinearGradient(0, y, 0, y + l);
    g.addColorStop(0, 'rgba(40,30,20,0.28)');
    g.addColorStop(1, 'rgba(40,30,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 2 + R() * 5, l);
  }
  return finish(c);
}

// soft round glow (for the faraway light and the floor glow)
export function glowDisc(inner = 'rgba(255,255,255,1)') {
  const S = 128;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.35)'));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return finish(c, false);
}

// Pack drawings into one texture. items: [{ id, w, h, draw(ctx, w, h) }]
export function atlas(items, W = 2048) {
  // shelf packing, tallest first
  const sorted = [...items].sort((a, b) => b.h - a.h);
  let x = 0, y = 0, shelf = 0;
  const pad = 4;
  for (const it of sorted) {
    if (x + it.w + pad > W) {
      x = 0;
      y += shelf + pad;
      shelf = 0;
    }
    it.x = x;
    it.y = y;
    x += it.w + pad;
    shelf = Math.max(shelf, it.h);
  }
  let H = 64;
  while (H < y + shelf) H *= 2;
  const c = canvas(W, H);
  const ctx = c.getContext('2d');
  for (const it of sorted) {
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.beginPath();
    ctx.rect(0, 0, it.w, it.h);
    ctx.clip();
    it.draw(ctx, it.w, it.h);
    ctx.restore();
  }
  const tex = finish(c, false);
  const rects = {};
  for (const it of sorted) {
    rects[it.id] = { u0: it.x / W, u1: (it.x + it.w) / W, v0: 1 - (it.y + it.h) / H, v1: 1 - it.y / H, aspect: it.w / it.h };
  }
  return { tex, rects, canvas: c };
}
