// =============================================================
//  CITY — builds Neon Bay's static world into chunked meshes
// =============================================================
//  The map is cut into CH × CH metre chunks; each chunk is ONE mesh
//  (one draw call) using the world shader. Far chunks are hidden.
//  While building, every light (street lamps, shop windows, signs,
//  vending machines…) is collected for the light map.
//  Trees, lamps, bins… are NOT here: they're instanced (props.js).
// =============================================================

import { lampColor } from './beams.js';
import { Group, Mesh, PlaneGeometry, BufferAttribute, IcosahedronGeometry } from 'three';
import { makeBuilder, O, ST, rgb } from './geo.js';
import { worldMaterial } from './worldMat.js';
import { vents } from './steam.js';
import { hSignUv, vSignUv, billboardUv, signColor } from './signs.js';
import { KERB, SIDEWALK, WALL, quayZ } from '../core/track.js';

export const CH = 320; // chunk size (m)
const NEONS = ['#22e5ff', '#ff3d9a', '#a35bff', '#ffd23f', '#3dff9a', '#ff8a2b'];
const SHOP_IN = ['#ffe6c0', '#ffc27a', '#ff6ab8', '#5ae8ff', '#a88aff', '#7dffb0', '#ffd84a', '#ff8a5a', '#fff4e0'];
const PAL = {
  glass: ['#5b7da8', '#6a5ea8', '#4f8fa0', '#7a6aa0', '#5a6a8a', '#8a6a9a'],
  apart: ['#8a7f88', '#7d8790', '#9a8270', '#6f7488', '#8f8a96', '#a08a8a'],
  office: ['#9aa0b0', '#8890a8', '#a09890', '#7f8a9a', '#8a8aa0', '#9a90a8'],
  ware: ['#5a6070', '#6a5a50', '#4f6a6a', '#706050', '#5a5a6a', '#6a6a5a'],
  box: ['#b0392b', '#2b6cb0', '#c78a2b', '#3a8a5a', '#7a3ab0', '#a8a8b0', '#2b9ab0', '#b05a2b'],
};
const STYLE_PAL = { 1: PAL.glass, 2: PAL.apart, 3: PAL.office, 5: PAL.ware };

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
const lin = (hex) => rgb(hex).map((v) => Math.pow(v / 255, 2.2));

export function buildCity(track, U) {
  const chunks = new Map();
  const lights = []; // { x, z, r, c: [r,g,b] linear, i }
  const lampHeads = []; // for far glow sprites
  const B = (x, z) => {
    const k = Math.floor(x / CH) * 1000 + Math.floor(z / CH);
    let c = chunks.get(k);
    if (!c) chunks.set(k, (c = { b: makeBuilder(8192), x: (Math.floor(x / CH) + 0.5) * CH, z: (Math.floor(z / CH) + 0.5) * CH }));
    return c.b;
  };
  // s / si = size + strength of the bright source spot (wet-road streaks)
  const light = (x, z, r, hex, i, s = 0, si = 0) => lights.push({ x, z, r, c: lin(hex), i, s, si });

  // ---------------- blocks: sidewalks, kerbs, parks, lots ----------------
  for (const b of track.blocks) {
    const g = B(b.cx, b.cz);
    const r = rng(b.seed + 5);
    const pave = O(ST.pavers, b.district === 'market' ? '#6e6670' : '#676a78');
    const kerb = O(ST.curb, '#8a8a96');
    const kerbTop = O(ST.curb, '#a4a4b0');
    const ring = b.type === 'yard' || b.type === 'quay' || b.type === 'parking' || b.type === 'tower';
    if (b.type === 'lot') {
      // the Drift Lot is open tarmac + painted grid
      continue;
    }
    // kerb walls round the block
    const { x0, x1, z0, z1 } = b;
    const y = b.type === 'plaza' ? 0.06 : KERB;
    g.quad([x0, 0, z0], [x1, 0, z0], [x1, y, z0], [x0, y, z0], kerb, [[x0, 0], [x1, 0], [x1, y], [x0, y]]);
    g.quad([x1, 0, z0], [x1, 0, z1], [x1, y, z1], [x1, y, z0], kerb, [[z0, 0], [z1, 0], [z1, y], [z0, y]]);
    g.quad([x1, 0, z1], [x0, 0, z1], [x0, y, z1], [x1, y, z1], kerb, [[x1, 0], [x0, 0], [x0, y], [x1, y]]);
    g.quad([x0, 0, z1], [x0, 0, z0], [x0, y, z0], [x0, y, z1], kerb, [[z1, 0], [z0, 0], [z0, y], [z1, y]]);
    // kerb stones on top (a lighter rim)
    const ky = y + 0.002;
    g.strip(x0, z0 + 0.15, x1, z0 + 0.15, 0.3, ky, kerbTop);
    g.strip(x1 - 0.15, z0, x1 - 0.15, z1, 0.3, ky, kerbTop);
    g.strip(x1, z1 - 0.15, x0, z1 - 0.15, 0.3, ky, kerbTop);
    g.strip(x0 + 0.15, z1, x0 + 0.15, z0, 0.3, ky, kerbTop);
    if (ring) {
      // sidewalk ring + flat concrete / tarmac inside at road level
      const s = SIDEWALK;
      g.quad([x0, y, z0 + s], [x1, y, z0 + s], [x1, y, z0], [x0, y, z0], pave);
      g.quad([x0, y, z1], [x1, y, z1], [x1, y, z1 - s], [x0, y, z1 - s], pave);
      g.quad([x0, y, z1 - s], [x0 + s, y, z1 - s], [x0 + s, y, z0 + s], [x0, y, z0 + s], pave);
      g.quad([x1 - s, y, z1 - s], [x1, y, z1 - s], [x1, y, z0 + s], [x1 - s, y, z0 + s], pave);
      // inner kerb walls
      const ix0 = x0 + s, ix1 = x1 - s, iz0 = z0 + s, iz1 = z1 - s;
      g.quad([ix1, 0, iz0], [ix0, 0, iz0], [ix0, y, iz0], [ix1, y, iz0], kerb);
      g.quad([ix1, 0, iz1], [ix1, 0, iz0], [ix1, y, iz0], [ix1, y, iz1], kerb);
      g.quad([ix0, 0, iz1], [ix1, 0, iz1], [ix1, y, iz1], [ix0, y, iz1], kerb);
      g.quad([ix0, 0, iz0], [ix0, 0, iz1], [ix0, y, iz1], [ix0, y, iz0], kerb);
      const floor = b.type === 'yard' || b.type === 'quay' ? O(ST.curb, '#55555f', { a: 0 }) : O(ST.asphalt, '#ffffff');
      g.quad([ix0, 0.004, iz1], [ix1, 0.004, iz1], [ix1, 0.004, iz0], [ix0, 0.004, iz0], floor);
      if (b.type === 'parking') {
        const paint = O(ST.paint, '#d8d8e0');
        for (let z = z0 + SIDEWALK + 6; z < z1 - SIDEWALK - 4; z += 16) {
          for (let x = x0 + SIDEWALK + 1.55; x < x1 - SIDEWALK - 1.4; x += 2.9) g.strip(x, z - 2.6, x, z + 2.6, 0.12, 0.01, paint);
        }
      }
      if (b.type === 'yard' || b.type === 'quay') {
        const paint = O(ST.paint, '#d8b040');
        for (let z = z0 + SIDEWALK + 3; z < z1 - SIDEWALK; z += 17.9) g.strip(ix0 + 2, z, ix1 - 2, z, 0.18, 0.01, { ...paint, pat: 1 });
      }
    } else if (b.type === 'park') {
      g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], O(ST.grass, '#ffffff'));
      // cross paths
      g.strip(b.cx, z0, b.cx, z1, 4.5, y + 0.004, pave);
      g.strip(x0, b.cz, x1, b.cz, 4.5, y + 0.004, pave);
      // sidewalk round the edge
      const s = 3.2;
      g.strip(x0, z0 + s / 2, x1, z0 + s / 2, s, y + 0.003, pave);
      g.strip(x0, z1 - s / 2, x1, z1 - s / 2, s, y + 0.003, pave);
      g.strip(x0 + s / 2, z0, x0 + s / 2, z1, s, y + 0.003, pave);
      g.strip(x1 - s / 2, z0, x1 - s / 2, z1, s, y + 0.003, pave);
      if (b.pond) {
        g.disc(b.pond.x, b.pond.z, b.pond.r, y + 0.01, O(ST.water, '#000000'), 28);
        g.ring(b.pond.x, b.pond.z, b.pond.r + 0.3, 0, y + 0.35, O(ST.curb, '#7a7a86'), 28);
        g.disc(b.pond.x, b.pond.z, b.pond.r + 0.6, y + 0.35, O(ST.curb, '#8a8a96'), 28, b.pond.r);
        light(b.pond.x, b.pond.z, b.pond.r + 6, '#3dffd0', 0.25);
      }
    } else if (b.type === 'plaza') {
      g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], O(ST.pavers, '#7a7486', { pat: 1 }));
    } else {
      g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], pave);
    }
  }

  // ---------------- buildings ----------------
  let signN = 0;
  let bbN = 0;
  let vN = 0;
  for (const s of track.shapes) {
    if (s.kind === 'bldg') building(s);
  }
  function building(s) {
    const g = B(s.x, s.z);
    const r = rng(s.seed);
    const pal = STYLE_PAL[s.style] || PAL.apart;
    const tint = pal[s.hue % pal.length];
    const seed = Math.floor(r() * 255);
    const st = s.style;
    const y0 = KERB;
    const H = s.h;
    const shopTop = s.shops ? 5.2 : y0;
    // which faces look onto a street (are near the block edge)? → shops + signs there
    const blk = track.blocks.find((b) => s.x > b.x0 && s.x < b.x1 && s.z > b.z0 && s.z < b.z1);
    const faceOut = (i) => {
      if (!blk) return true;
      const e = 1.5;
      if (i === 0) return s.z + s.hz > blk.z1 - SIDEWALK - e;
      if (i === 1) return s.x + s.hx > blk.x1 - SIDEWALK - e;
      if (i === 2) return s.z - s.hz < blk.z0 + SIDEWALK + e;
      return s.x - s.hx < blk.x0 + SIDEWALK + e;
    };
    // face geometry helpers: face i → start corner, along dir, outward normal, length
    const faces = [
      { ax: s.x - s.hx, az: s.z + s.hz, dx: 1, dz: 0, nx: 0, nz: 1, len: 2 * s.hx },
      { ax: s.x + s.hx, az: s.z + s.hz, dx: 0, dz: -1, nx: 1, nz: 0, len: 2 * s.hz },
      { ax: s.x + s.hx, az: s.z - s.hz, dx: -1, dz: 0, nx: 0, nz: -1, len: 2 * s.hx },
      { ax: s.x - s.hx, az: s.z - s.hz, dx: 0, dz: 1, nx: -1, nz: 0, len: 2 * s.hz },
    ];
    const main = O(st, tint, { seed });
    const top = s.podium ? s.podium.h : H;
    // 1. ground floor shops
    if (s.shops) {
      faces.forEach((f, i) => {
        if (!faceOut(i)) {
          // plain wall at street level on hidden sides
          const P = (t, y) => [f.ax + f.dx * t, y, f.az + f.dz * t];
          g.quad(P(0, y0), P(f.len, y0), P(f.len, shopTop), P(0, shopTop), O(ST.plain, '#2a2832'));
          return;
        }
        const nb = Math.max(1, Math.round(f.len / 6.5));
        const bw = f.len / nb;
        for (let k = 0; k < nb; k++) {
          const t0 = k * bw;
          const t1 = t0 + bw;
          const P = (t, y, out = 0) => [f.ax + f.dx * t + f.nx * out, y, f.az + f.dz * t + f.nz * out];
          const shutter = r() < (s.district === 'market' ? 0.12 : 0.25);
          const ic = SHOP_IN[Math.floor(r() * SHOP_IN.length)];
          const bright = 0.7 + r() * 0.6;
          g.quad(P(t0, y0), P(t1, y0), P(t1, shopTop), P(t0, shopTop), O(ST.shop, ic, { seed: Math.floor(r() * 255), pat: shutter ? 1 : 0, em: bright, a: Math.min(255, Math.round(bw * 16)) }), [[0, 0], [bw, 0], [bw, shopTop - y0], [0, shopTop - y0]]);
          const mx = f.ax + f.dx * (t0 + bw / 2);
          const mz = f.az + f.dz * (t0 + bw / 2);
          if (!shutter) light(mx + f.nx * 2.5, mz + f.nz * 2.5, 7.5, ic, 0.42 * bright, 2.5, 0.25 * bright);
          // a sign over the window, or an awning
          const signChance = s.district === 'market' ? 0.75 : 0.5;
          if (r() < signChance && bw > 3) {
            const sw = Math.min(bw - 0.8, 3.8);
            const c0 = t0 + (bw - sw) / 2;
            const idx = Math.floor(r() * 32);
            const [u0, v0, u1, v1] = hSignUv(idx);
            g.quad(P(c0, 3.62, 0.09), P(c0 + sw, 3.62, 0.09), P(c0 + sw, 4.52, 0.09), P(c0, 4.52, 0.09), O(ST.sign, '#ffffff', { em: 2.2, seed: Math.floor(r() * 255), pat: r() < 0.08 ? 1 : 0 }), [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
            light(mx + f.nx * 2, mz + f.nz * 2, 6, signColor(idx), 0.3, 2, 0.5);
            signN++;
          } else if (r() < 0.3) {
            const ac = NEONS[Math.floor(r() * NEONS.length)];
            g.quad(P(t0 + 0.3, 3.45, 0), P(t1 - 0.3, 3.45, 0), P(t1 - 0.3, 3.05, 1.4), P(t0 + 0.3, 3.05, 1.4), O(ST.awning, ac), [[0, 0], [bw, 0], [bw, 1], [0, 1]]);
            g.quad(P(t1 - 0.3, 3.45, 0), P(t0 + 0.3, 3.45, 0), P(t0 + 0.3, 3.05, 1.4), P(t1 - 0.3, 3.05, 1.4), O(ST.awning, ac), [[bw, 0], [0, 0], [0, 1], [bw, 1]]);
          }
        }
      });
    }
    // 1b. a neon trim line above the shop row: street-level colour (and its glow on the pavement)
    const trimChance = { market: 0.8, downtown: 0.65, midtown: 0.5 }[s.district] || 0;
    if (s.shops && r() < trimChance) {
      const tc = NEONS[Math.floor(r() * NEONS.length)];
      g.box(s.x, s.z, s.hx + 0.07, s.hz + 0.07, shopTop + 0.08, shopTop + 0.24, 0, (i) => (typeof i === 'number' && faceOut(i) ? O(ST.neon, tc, { em: 3.4 }) : null));
      faces.forEach((f, i) => {
        if (!faceOut(i)) return;
        for (let t = 5; t < f.len; t += 12) light(f.ax + f.dx * t + f.nx * 2.2, f.az + f.dz * t + f.nz * 2.2, 8, tc, 0.2, 1.6, 0.3);
      });
    }
    // 2. the main body (podium or whole building), roof with a parapet
    const body = (cx, cz, hx, hz, ya, yb, style) => {
      g.box(cx, cz, hx, hz, ya, yb, 0, (i) => (i === 'top' || i === 'bottom' ? null : O(style, tint, { seed })));
      const p = 0.9;
      g.quad([cx - hx, yb - p, cz + hz], [cx + hx, yb - p, cz + hz], [cx + hx, yb - p, cz - hz], [cx - hx, yb - p, cz - hz], O(ST.roof, '#6a6870'));
      // parapet inner faces
      const pin = O(ST.plain, '#24222c');
      g.quad([cx + hx, yb - p, cz + hz], [cx - hx, yb - p, cz + hz], [cx - hx, yb, cz + hz], [cx + hx, yb, cz + hz], pin);
      g.quad([cx - hx, yb - p, cz - hz], [cx + hx, yb - p, cz - hz], [cx + hx, yb, cz - hz], [cx - hx, yb, cz - hz], pin);
      g.quad([cx + hx, yb - p, cz - hz], [cx + hx, yb - p, cz + hz], [cx + hx, yb, cz + hz], [cx + hx, yb, cz - hz], pin);
      g.quad([cx - hx, yb - p, cz + hz], [cx - hx, yb - p, cz - hz], [cx - hx, yb, cz - hz], [cx - hx, yb, cz + hz], pin);
      g.box(cx, cz, hx + 0.05, hz + 0.05, yb, yb + 0.12, 0, (i) => (i === 'bottom' ? null : O(ST.curb, '#5a5866')));
    };
    body(s.x, s.z, s.hx, s.hz, shopTop, top, s.podium ? ST.office : st);
    if (st === ST.ware) {
      // a warm lamp over every loading door (the shader draws a door every 16 m of u, centred at 8)
      let u0 = 0;
      faces.forEach((f) => {
        for (let k = Math.ceil((u0 - 8) / 16); 16 * k + 8 - u0 < f.len; k++) {
          const t = 16 * k + 8 - u0;
          if (t < 1 || t > f.len - 1) continue;
          const P = (tt, y, out) => [f.ax + f.dx * tt + f.nx * out, y, f.az + f.dz * tt + f.nz * out];
          g.quad(P(t - 0.35, 5.35, 0.12), P(t + 0.35, 5.35, 0.12), P(t + 0.35, 5.6, 0.12), P(t - 0.35, 5.6, 0.12), O(ST.neon, '#ffb060', { em: 5 }));
          light(f.ax + f.dx * t + f.nx * 3, f.az + f.dz * t + f.nz * 3, 9, '#ffa050', 0.55, 1.2, 0.6);
        }
        u0 += f.len;
      });
      if (r() < 0.45) {
        const wc = NEONS[Math.floor(r() * NEONS.length)];
        g.box(s.x, s.z, s.hx + 0.06, s.hz + 0.06, H - 0.5, H - 0.25, 0, (i) => (typeof i === 'number' ? O(ST.neon, wc, { em: 3 }) : null));
      }
    }
    let tx = s.x, tz = s.z, thx = s.hx, thz = s.hz;
    if (s.podium) {
      thx = s.hx - s.podium.inset;
      thz = s.hz - s.podium.inset;
      body(tx, tz, thx, thz, top, H, st);
    }
    // 3. crown neon / corner strips
    const nc = NEONS[Math.floor(r() * NEONS.length)];
    if (H > 45 && r() < 0.55) {
      g.box(tx, tz, thx + 0.08, thz + 0.08, H - 0.55, H - 0.2, 0, (i) => (typeof i === 'number' ? O(ST.neon, nc, { em: 3.5 }) : null));
      if (r() < 0.4) g.box(tx, tz, thx + 0.08, thz + 0.08, H * 0.5, H * 0.5 + 0.3, 0, (i) => (typeof i === 'number' ? O(ST.neon, NEONS[Math.floor(r() * 6)], { em: 3 }) : null));
    } else if (r() < 0.35) {
      g.box(tx, tz, thx + 0.06, thz + 0.06, H - 0.4, H - 0.15, 0, (i) => (typeof i === 'number' ? O(ST.neon, nc, { em: 2.8 }) : null));
    }
    if (r() < ({ market: 0.35, downtown: 0.55, midtown: 0.2 }[s.district] || 0)) {
      const cc = NEONS[Math.floor(r() * NEONS.length)];
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.box(tx + sx * thx, tz + sz * thz, 0.14, 0.14, 5.4, H - 0.6, 0, (i) => (typeof i === 'number' ? O(ST.neon, cc, { em: 2.6 }) : null));
    }
    // 4. rooftop clutter
    const ry = H - 0.9;
    const nAc = 1 + Math.floor(r() * 3);
    for (let k = 0; k < nAc; k++) {
      const ax = tx + (r() - 0.5) * thx * 1.2;
      const az = tz + (r() - 0.5) * thz * 1.2;
      g.box(ax, az, 1.1, 0.8, ry, ry + 1.3, r() * 3, (i) => (i === 'bottom' ? null : O(ST.metal, '#8a8c96')));
    }
    if (st === 2 && r() < 0.45) {
      const wx = tx + (r() - 0.5) * thx;
      const wz = tz + (r() - 0.5) * thz;
      g.ring(wx, wz, 1.7, ry + 2.2, ry + 5, O(ST.metal, '#7a6050'), 12);
      g.disc(wx, wz, 1.75, ry + 5, O(ST.roof, '#5a4a40'), 12);
      for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.box(wx + lx * 1.1, wz + lz * 1.1, 0.08, 0.08, ry, ry + 2.2, 0, (i) => (i === 'bottom' ? null : O(ST.metal, '#4a4a50')));
    }
    if (H > 40) {
      // blinking red lights on the roof corners
      for (const [sx, sz] of [[-1, -1], [1, 1]]) g.box(tx + sx * (thx - 0.4), tz + sz * (thz - 0.4), 0.22, 0.22, H + 0.1, H + 0.5, 0, (i) => (i === 'bottom' ? null : O(ST.neon, '#ff2a3a', { em: 7, pat: 2, seed: Math.floor(r() * 255) })));
    }
    if (H > 80) {
      const ah = 8 + r() * 18;
      g.box(tx, tz, 0.2, 0.2, H, H + ah, 0, (i) => (i === 'bottom' ? null : O(ST.metal, '#9a9aa8')));
      g.box(tx, tz, 0.35, 0.35, H + ah, H + ah + 0.6, 0, (i) => (i === 'bottom' ? null : O(ST.neon, '#ff2a3a', { em: 6, pat: 2, seed: Math.floor(r() * 255) })));
    }
    // 5. billboards: on rooftops (mid-rise) or big on tall facades
    const outFaces = [0, 1, 2, 3].filter(faceOut);
    if (outFaces.length && H < 55 && H > 14 && s.district !== 'works' && s.district !== 'harbour' && r() < 0.22) {
      const fi = outFaces[Math.floor(r() * outFaces.length)];
      const f = faces[fi];
      const w = Math.min(f.len * 0.8, 14);
      const t0 = (f.len - w) / 2;
      const P = (t, y, out) => [f.ax + f.dx * t + f.nx * out, y, f.az + f.dz * t + f.nz * out];
      const by0 = H + 1.5;
      const by1 = by0 + w * 0.5;
      const k = bbN++ % 8;
      const [u0, v0, u1, v1] = billboardUv(k);
      g.quad(P(t0, by0, -1), P(t0 + w, by0, -1), P(t0 + w, by1, -1), P(t0, by1, -1), O(ST.sign, '#ffffff', { em: 1.8, pat: 3, seed: Math.floor(r() * 255) }), [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
      g.quad(P(t0 + w, by0, -1.2), P(t0, by0, -1.2), P(t0, by1, -1.2), P(t0 + w, by1, -1.2), O(ST.metal, '#303038'));
      for (const tt of [t0 + w * 0.2, t0 + w * 0.8]) {
        const [px, , pz] = P(tt, 0, -1.6);
        g.box(px, pz, 0.15, 0.15, ry, by0, 0, (i) => (i === 'bottom' ? null : O(ST.metal, '#3a3a44')));
      }
      g.strip(...[P(t0, 0, -0.6)[0], P(t0, 0, -0.6)[2], P(t0 + w, 0, -0.6)[0], P(t0 + w, 0, -0.6)[2]], 0.2, by0 - 0.15, O(ST.neon, '#ffffff', { em: 3 }));
    } else if (outFaces.length && H > 70 && r() < 0.3) {
      const fi = outFaces[Math.floor(r() * outFaces.length)];
      const f = s.podium
        ? { ...faces[fi], ax: faces[fi].ax - faces[fi].dx * -s.podium.inset + faces[fi].nx * -s.podium.inset, az: faces[fi].az - faces[fi].dz * -s.podium.inset + faces[fi].nz * -s.podium.inset, len: faces[fi].len - 2 * s.podium.inset }
        : faces[fi];
      if (f.len > 16) {
        const w = Math.min(f.len * 0.7, 30);
        const t0 = (f.len - w) / 2;
        const by0 = Math.max(top + 6, H * (0.45 + r() * 0.25));
        const by1 = Math.min(H - 3, by0 + w * 0.5);
        const P = (t, y, out) => [f.ax + f.dx * t + f.nx * out, y, f.az + f.dz * t + f.nz * out];
        const k = bbN++ % 8;
        const [u0, v0, u1, v1] = billboardUv(k);
        g.quad(P(t0, by0, 0.35), P(t0 + w, by0, 0.35), P(t0 + w, by1, 0.35), P(t0, by1, 0.35), O(ST.sign, '#ffffff', { em: 1.6, pat: 3, seed: Math.floor(r() * 255) }), [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
      }
    }
    // 6. vertical blade signs (market / downtown)
    const blades = (s.district === 'market' || (s.district === 'downtown' && r() < 0.75) || (s.district === 'midtown' && r() < 0.45)) && H > 12 && outFaces.length && r() < 0.85 ? (r() < 0.35 ? 2 : 1) : 0;
    let firstEnd = false;
    let firstFace = 0;
    for (let bl = 0; bl < blades; bl++) {
      const fi = bl ? firstFace : outFaces[Math.floor(r() * outFaces.length)];
      const f = faces[fi];
      const end = bl ? !firstEnd : r() < 0.5; // a second sign goes on the other end of the same face
      firstEnd = end;
      firstFace = fi;
      const t = end ? 0.9 : f.len - 0.9;
      const by0 = 6 + r() * 2;
      const hh = Math.min(H - by0 - 1, 7 + r() * 6);
      if (hh > 4) {
        const k = vN++ % 16;
        const [u0, v0, u1, v1] = vSignUv(k);
        const bx = f.ax + f.dx * t + f.nx * 1.0;
        const bz = f.az + f.dz * t + f.nz * 1.0;
        // a thin box sticking out of the wall: both big faces show the sign
        const hw = 0.9;
        const d = 0.18;
        const A = (a, b, y) => [bx + f.nx * a * hw + f.dx * b * d, y, bz + f.nz * a * hw + f.dz * b * d];
        const so = O(ST.sign, '#ffffff', { em: 2.4, seed: Math.floor(r() * 255), pat: r() < 0.1 ? 1 : 0 });
        g.quad(A(1, 1, by0), A(-1, 1, by0), A(-1, 1, by0 + hh), A(1, 1, by0 + hh), so, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
        g.quad(A(-1, -1, by0), A(1, -1, by0), A(1, -1, by0 + hh), A(-1, -1, by0 + hh), so, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
        const ec = O(ST.neon, signColor(k * 3 + 1), { em: 3 });
        g.quad(A(1, -1, by0), A(1, 1, by0), A(1, 1, by0 + hh), A(1, -1, by0 + hh), ec);
        g.quad(A(1, 1, by0 + hh), A(-1, 1, by0 + hh), A(-1, -1, by0 + hh), A(1, -1, by0 + hh), O(ST.metal, '#202028'));
        light(bx + f.nx * 2, bz + f.nz * 2, 9, signColor(k * 3 + 1), 0.22, 2.5, 0.6);
      }
    }
  }

  // ---------------- other solid things ----------------
  for (const s of track.shapes) {
    if (s.kind === 'container') {
      const g = B(s.x, s.z);
      const r = rng(s.seed);
      for (let k = 0; k < s.stack; k++) {
        const c = PAL.box[Math.floor(r() * PAL.box.length)];
        const seed = Math.floor(r() * 255);
        const sh = (r() - 0.5) * 0.25;
        g.box(s.x + sh, s.z, s.hx, s.hz, k * 2.6, k * 2.6 + 2.59, 0, (i) => (i === 'bottom' ? null : O(i === 'top' ? ST.plain : ST.box, c, { seed })));
      }
    } else if (s.kind === 'crane' && s.x < s.cx && s.z < s.cz) {
      // one crane per 4 legs: draw it from the first leg
      const g = B(s.cx, s.cz);
      const yel = O(ST.metal, '#d89a2a');
      for (const dx of [-6, 6]) for (const dz of [-8, 8]) g.box(s.cx + dx, s.cz + dz, 0.7, 0.7, 0, 32, 0, (i) => (i === 'bottom' ? null : yel));
      g.box(s.cx, s.cz, 7.5, 9, 32, 35, 0, (i) => (i === 'bottom' ? null : yel));
      g.box(s.cx, s.cz - 30, 1.4, 34, 34, 36.5, 0, (i) => (i === 'bottom' ? null : yel)); // boom out over the sea
      g.box(s.cx - 4, s.cz + 4, 2, 2, 35, 38, 0, (i) => (i === 'bottom' ? null : O(ST.office, '#c8c8d0', { seed: 7 })));
      for (const z of [s.cz - 62, s.cz + 9]) g.box(s.cx, z, 0.4, 0.4, 36.5, 37.2, 0, (i) => (i === 'bottom' ? null : O(ST.neon, '#ff2a3a', { em: 6, pat: 2 })));
      light(s.cx, s.cz, 14, '#ffd8a0', 0.25);
    } else if (s.kind === 'wall') {
      const g = B(s.x, s.z);
      g.box(s.x, s.z, s.hx, s.hz, 0, 4, s.rot, (i) => (i === 'bottom' ? null : O(ST.curb, '#5a5868')));
      g.box(s.x, s.z, s.hx + 0.06, s.hz + 0.06, 3.5, 3.75, s.rot, (i) => (typeof i === 'number' ? O(ST.neon, '#a35bff', { em: 2.5 }) : null));
    } else if (s.kind === 'sea') {
      const g = B(s.x, s.z);
      g.box(s.x, s.z, s.hx, s.hz, -2, 1.2, s.rot, (i) => (i === 'bottom' ? null : O(ST.curb, '#6a6878')));
      g.box(s.x, s.z, s.hx + 0.04, s.hz + 0.04, 0.95, 1.15, s.rot, (i) => (typeof i === 'number' ? O(ST.neon, '#22e5ff', { em: 2.2 }) : null));
    } else if (s.kind === 'barrier') {
      const g = B(s.x, s.z);
      g.box(s.x, s.z, s.hx, s.hz, 0, 1.0, s.rot, (i) => (i === 'bottom' ? null : O(ST.curb, s.works ? '#c8b070' : '#a8a8b4')));
      g.box(s.x, s.z, s.hx + 0.03, s.hz + 0.03, 0.55, 0.75, s.rot, (i) => (typeof i === 'number' ? O(ST.neon, s.works ? '#ff8a2b' : '#ffd23f', { em: 2.4, pat: s.works ? 2 : 0 }) : null));
      if (s.works) light(s.x, s.z, 8, '#ff8a2b', 0.35);
    } else if (s.kind === 'tower') {
      const g = B(s.x, s.z);
      g.ring(s.x, s.z, s.r, 0, 160, O(ST.glass, '#6a5ea8', { seed: 33 }), 48);
      g.disc(s.x, s.z, s.r, 160, O(ST.roof, '#4a4858'), 48);
      for (let y = 12; y < 160; y += 22) g.ring(s.x, s.z, s.r + 0.15, y, y + 0.7, O(ST.neon, y % 44 < 22 ? '#ff3d9a' : '#22e5ff', { em: 3.5 }), 48);
      g.ring(s.x, s.z, s.r + 0.2, 0.2, 0.6, O(ST.neon, '#ffd23f', { em: 3 }), 48);
      light(s.x, s.z, s.r + 18, '#ff6ad0', 0.6);
    } else if (s.kind === 'island') {
      const g = B(s.x, s.z);
      g.ring(s.x, s.z, s.r, 0, 0.7, O(ST.curb, '#7a7686'), 48);
      g.disc(s.x, s.z, s.r, 0.7, O(ST.grass, '#ffffff'), 48);
      g.ring(s.x, s.z, s.r + 0.05, 0.42, 0.62, O(ST.neon, '#22e5ff', { em: 3 }), 48);
      // fountain: a pool + glowing rings on a pillar
      g.ring(s.x, s.z, 11, 0.7, 1.3, O(ST.curb, '#8a8698'), 32);
      g.disc(s.x, s.z, 11, 1.2, O(ST.water, '#000000'), 32);
      g.ring(s.x, s.z, 1.6, 1.2, 16, O(ST.metal, '#b8b4d0'), 16);
      for (let k = 0; k < 4; k++) g.ring(s.x, s.z, 3.5 + k * 2.4, 4 + k * 2.6, 4.35 + k * 2.6, O(ST.neon, k % 2 ? '#ff3d9a' : '#a35bff', { em: 4 }), 32);
      light(s.x, s.z, 70, '#8a5aff', 0.9);
      // the glowing rings show up in the wet square (a ring of source spots)
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        light(s.x + Math.sin(a) * (s.r + 1), s.z + Math.cos(a) * (s.r + 1), 10, '#22e5ff', 0.3, 2.5, 0.7);
        if (k % 2 === 0) light(s.x + Math.sin(a) * 8, s.z + Math.cos(a) * 8, 4, k % 4 ? '#ff3d9a' : '#a35bff', 0.2, 3, 0.9);
      }
    } else if (s.kind === 'planter') {
      const g = B(s.x, s.z);
      g.ring(s.x, s.z, s.r, 0, 0.8, O(ST.curb, '#7a7686'), 20);
      g.disc(s.x, s.z, s.r, 0.8, O(ST.grass, '#ffffff'), 20);
      g.ring(s.x, s.z, s.r + 0.04, 0.5, 0.68, O(ST.neon, '#3dff9a', { em: 2.6 }), 20);
    }
  }

  // ---------------- road markings ----------------
  const { X, Z } = track;
  const lot = track.lotC;
  const inLot = (x, z) => lot && Math.abs(x - lot.x) < lot.hx + 2 && Math.abs(z - lot.z) < lot.hz + 2;
  const white = O(ST.paint, '#d8d8e2');
  const yellow = O(ST.paint, '#e0b030');
  function lineMarks(L, Lc, ns) {
    for (const l of L) {
      if (l.ring) continue;
      for (let j = 0; j < Lc.length - 1; j++) {
        const a = Lc[j].at + Lc[j].w / 2;
        const b = Lc[j + 1].at - Lc[j + 1].w / 2;
        const P = (t, off) => (ns ? [l.at + off, t] : [t, l.at + off]);
        const mid = (a + b) / 2;
        const [mx, mz] = P(mid, 0);
        if (inLot(mx, mz)) continue;
        const g = B(mx, mz);
        const seg = (t0, t1, off, w, o) => {
          const [x0, z0] = P(t0, off);
          const [x1, z1] = P(t1, off);
          g.strip(x0, z0, x1, z1, w, 0.012, o);
        };
        const cw = 3.6; // crosswalk depth
        const s0 = a + cw + 1.2;
        const s1 = b - cw - 1.2;
        if (l.avenue) {
          seg(s0, s1, -0.25, 0.5, { ...yellow, pat: 3 });
          for (const o of [-l.w / 4, l.w / 4]) seg(s0, s1, o, 0.15, { ...white, pat: 1 });
        } else seg(s0, s1, 0, 0.14, { ...white, pat: 1 });
        for (const o of [-(l.w / 2 - 0.6), l.w / 2 - 0.6]) seg(s0 - 1, s1 + 1, o, 0.14, white);
        // crosswalks (zebra across the street) + stop lines
        for (const [tc, sgn] of [[a + cw / 2 + 0.3, 1], [b - cw / 2 - 0.3, -1]]) {
          const [x0, z0] = P(tc, -l.w / 2 + 0.6);
          const [x1, z1] = P(tc, l.w / 2 - 0.6);
          g.strip(x0, z0, x1, z1, cw, 0.013, { ...white, pat: 2 });
          const st = tc + sgn * (cw / 2 + 0.9);
          const side = sgn > 0 ? 1 : -1;
          const [sx0, sz0] = P(st, 0.3 * side);
          const [sx1, sz1] = P(st, (l.w / 2 - 0.6) * side);
          g.strip(sx0, sz0, sx1, sz1, 0.45, 0.013, white);
        }
      }
    }
  }
  lineMarks(X, Z, true);
  lineMarks(Z, X, false);
  // the Drift Lot: a neon-ish painted grid + edge
  if (lot) {
    light(lot.x, lot.z, 150, '#c8c0ff', 0.3);
    const g = B(lot.x, lot.z);
    const vio = O(ST.paint, '#9a7ad8');
    for (let x = lot.x - lot.hx + 6; x <= lot.x + lot.hx - 6; x += 18) g.strip(x, lot.z - lot.hz + 4, x, lot.z + lot.hz - 4, 0.14, 0.011, vio);
    for (let z = lot.z - lot.hz + 6; z <= lot.z + lot.hz - 6; z += 18) g.strip(lot.x - lot.hx + 4, z, lot.x + lot.hx - 4, z, 0.14, 0.011, vio);
  }
  // Prism Plaza: two glowing rings in the paving
  if (track.plaza) {
    const p = track.plaza;
    const g = B(p.x, p.z);
    for (const [rr, c] of [[38, '#22e5ff'], [66, '#ff3d9a']]) {
      const n = 72;
      for (let k = 0; k < n; k += 2) {
        const a0 = (k / n) * Math.PI * 2;
        const a1 = ((k + 1) / n) * Math.PI * 2;
        g.strip(p.x + Math.sin(a0) * rr, p.z + Math.cos(a0) * rr, p.x + Math.sin(a1) * rr, p.z + Math.cos(a1) * rr, 0.35, 0.075, O(ST.neon, c, { em: 2.2 }));
      }
    }
  }

  // ---------------- manhole covers (some steam: render/steam.js) ----------------
  const pz = track.plaza;
  for (const v of vents(track)) {
    if (pz && Math.hypot(v.x - pz.x, v.z - pz.z) < pz.r + 4) continue;
    const g = B(v.x, v.z);
    g.disc(v.x, v.z, 0.42, 0.012, O(ST.metal, '#3a3a42'), 12);
  }

  // ---------------- props that give light (lamps etc.) → light map ----------------
  for (const p of track.props) {
    const ox = Math.sin(p.rot || 0);
    const oz = Math.cos(p.rot || 0);
    if (p.kind === 'lamp') {
      if (p.style === 'lantern') {
        light(p.x, p.z, 9, '#ffb070', 0.75, 1.5, 0.7);
        lampHeads.push(p.x, 3.3, p.z, 1, 0.7, 0.4);
      } else if (p.style === 'flood') {
        light(p.x + ox * 26, p.z + oz * 26, 62, '#e8f0ff', 1.5);
        light(p.x, p.z, 1, '#e8f0ff', 0, 3, 1);
        lampHeads.push(p.x, 15, p.z, 0.9, 0.95, 1);
      } else {
        // a bright pool under the head + a wide soft fill across the road
        const lc = lampColor(p); // some streets have warm sodium lamps
        light(p.x + ox * 2.2, p.z + oz * 2.2, 13, lc, 2.2, 2.2, 1);
        light(p.x + ox * 5, p.z + oz * 5, 24, lc, 0.14);
        lampHeads.push(p.x + ox * 2.2, 7.7, p.z + oz * 2.2, 0.95, 0.95, 1);
      }
    } else if (p.kind === 'vend') {
      light(p.x + ox * 1.2, p.z + oz * 1.2, 4.5, NEONS[(p.hue || 0) % 6], 0.45);
    }
  }

  // ---------------- meshes ----------------
  const group = new Group();
  const mat = worldMaterial(U);
  const list = [];
  let tris = 0;
  for (const c of chunks.values()) {
    const geo = c.b.geometry();
    tris += c.b.tris;
    const m = new Mesh(geo, mat);
    m.matrixAutoUpdate = false;
    group.add(m);
    list.push({ mesh: m, x: c.x, z: c.z });
  }
  // ground: one big asphalt plane + the sea
  const gb = makeBuilder(64);
  const E = WALL + 900;
  gb.quad([-E, 0, E], [E, 0, E], [E, 0, -1500], [-E, 0, -1500], O(ST.asphalt, '#ffffff'));
  gb.quad([-E - 1500, -1.4, -1440], [E + 1500, -1.4, -1440], [E + 1500, -1.4, -4200], [-E - 1500, -1.4, -4200], O(ST.water, '#000000'));
  const ground = new Mesh(gb.geometry(), mat);
  ground.frustumCulled = false;
  group.add(ground);
  // skyline outside the walls (can't be reached): one mesh, gentler fog
  const sk = makeBuilder(8192);
  const r = rng(91);
  for (let k = 0; k < 340; k++) {
    const a = r() * Math.PI * 2;
    const d = 1600 + r() * 900;
    const x = Math.cos(a) * d * 1.05;
    const z = Math.sin(a) * d;
    if (z < -1500 && z > -2600) continue; // the bay
    const hx = 15 + r() * 25;
    const hz = 15 + r() * 25;
    const h = 40 + Math.pow(r(), 1.3) * 260;
    const st = r() < 0.6 ? ST.glass : ST.office;
    const tint = (st === ST.glass ? PAL.glass : PAL.office)[Math.floor(r() * 6)];
    sk.box(x, z, hx, hz, -2, h, 0, (i) => (i === 'bottom' ? null : i === 'top' ? O(ST.roof, '#4a4858') : O(st, tint, { seed: Math.floor(r() * 255) })));
    if (r() < 0.5) sk.box(x, z, hx + 0.2, hz + 0.2, h - 1.2, h - 0.4, 0, (i) => (typeof i === 'number' ? O(ST.neon, NEONS[Math.floor(r() * 6)], { em: 4 }) : null));
    if (h > 180) sk.box(x, z, 0.6, 0.6, h, h + 1.2, 0, (i) => (i === 'bottom' ? null : O(ST.neon, '#ff2a3a', { em: 8, pat: 2, seed: Math.floor(r() * 255) })));
  }
  const skyline = new Mesh(sk.geometry(), worldMaterial(U, { farFog: true }));
  skyline.frustumCulled = false;
  group.add(skyline);
  tris += sk.tris;

  // hide chunks past the fog
  function update(cam, far) {
    const lim = far + CH * 0.75;
    for (const c of list) c.mesh.visible = Math.hypot(c.x - cam.x, c.z - cam.z) < lim;
  }
  void quayZ;
  void BufferAttribute;
  void PlaneGeometry;
  void IcosahedronGeometry;
  return { group, update, lights, lampHeads, chunks: list, tris, signs: signN, material: mat };
}
