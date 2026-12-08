// =============================================================
//  WALL PAINTER (runs in a Web Worker so the game never stutters)
// =============================================================
//  Paints square tiles of the Sheer, pixel by pixel, at full screen
//  resolution: soft bumpy rock lit from the top-left, rock layers,
//  pale polished slabs with water streaks, dark crack lines, green moss
//  and cracked-up loose rock. Not pixel art: every tile is painted at
//  the size it's shown.
//
//  It uses the SAME fields() as the game (core/wall.js), so what you
//  see is exactly what you can grab.
//
//  message in:  { id, x0, y0, size, res }   (metres, pixels per metre)
//  message out: { id, w, h, buf }           (RGBA, top row = highest y)
// =============================================================

import { fields, SLAB_T, CRACK_W, WET_T, rockColor, CLOUDSEA } from '../core/wall.js';
import { simplex2, fbm, hash2 } from '../core/noise.js';

const S = 9917;

// ---------- a tileable grain texture (256×256 gradient noise, 4 octaves) ----------
//  Gradient (Perlin) noise, not value noise: value noise shades into squares.
const GN = 256;
const grain = new Float32Array(GN * GN);
(function makeGrain() {
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const layer = (cells, amp, seed) => {
    const gx = new Float32Array(cells * cells);
    const gy = new Float32Array(cells * cells);
    for (let i = 0; i < gx.length; i++) {
      const a = hash2(i % cells, Math.floor(i / cells), seed) * Math.PI * 2;
      gx[i] = Math.cos(a);
      gy[i] = Math.sin(a);
    }
    const step = GN / cells;
    for (let y = 0; y < GN; y++) {
      const fy0 = y / step;
      const iy = Math.floor(fy0);
      const ty = fy0 - iy;
      const v = fade(ty);
      const r0 = (iy % cells) * cells;
      const r1 = ((iy + 1) % cells) * cells;
      for (let x = 0; x < GN; x++) {
        const fx0 = x / step;
        const ix = Math.floor(fx0);
        const tx = fx0 - ix;
        const u = fade(tx);
        const c0 = ix % cells;
        const c1 = (ix + 1) % cells;
        const n00 = gx[r0 + c0] * tx + gy[r0 + c0] * ty;
        const n10 = gx[r0 + c1] * (tx - 1) + gy[r0 + c1] * ty;
        const n01 = gx[r1 + c0] * tx + gy[r1 + c0] * (ty - 1);
        const n11 = gx[r1 + c1] * (tx - 1) + gy[r1 + c1] * (ty - 1);
        const a = n00 + (n10 - n00) * u;
        const b = n01 + (n11 - n01) * u;
        grain[y * GN + x] += (a + (b - a) * v) * amp * 1.6;
      }
    }
  };
  layer(8, 0.5, 3);
  layer(16, 0.28, 4);
  layer(32, 0.15, 5);
  layer(64, 0.08, 6);
})();

// sample rotated, so nothing lines up with the screen
const R1c = Math.cos(0.52);
const R1s = Math.sin(0.52);
const R2c = Math.cos(-0.87);
const R2s = Math.sin(-0.87);

function gs(u, v) {
  u -= Math.floor(u / GN) * GN;
  v -= Math.floor(v / GN) * GN;
  const x0 = u | 0;
  const y0 = v | 0;
  const fx = u - x0;
  const fy = v - y0;
  const x1 = (x0 + 1) & 255;
  const y1 = (y0 + 1) & 255;
  const r0 = y0 * GN;
  const r1 = y1 * GN;
  const a = grain[r0 + x0] + (grain[r0 + x1] - grain[r0 + x0]) * fx;
  const b = grain[r1 + x0] + (grain[r1 + x1] - grain[r1 + x0]) * fx;
  return a + (b - a) * fy;
}

// ---------- light ----------
const LX = -0.48;
const LY = 0.62;
const LZ = 0.62;
const LL = Math.hypot(LX, LY, LZ);
const lx = LX / LL;
const ly = LY / LL;
const lz = LZ / LL;
// 2D light direction (for slab rims and crack lips)
const l2x = -0.6;
const l2y = 0.8;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

const F = {};
function paint(x0, y0, size, res) {
  const G = Math.max(0.25, 1 / res);
  const n = Math.ceil(size / G) + 3;
  const N = n * n;
  const SV = new Float32Array(N);
  const CR = new Float32Array(N);
  const CM = new Float32Array(N);
  const WT = new Float32Array(N);
  const LO = new Float32Array(N);
  const HH = new Float32Array(N);
  const ST = new Float32Array(N);
  const HX = new Float32Array(N);
  const HY = new Float32Array(N);
  for (let gy = 0; gy < n; gy++) {
    const wy = y0 + (gy - 1) * G;
    for (let gx = 0; gx < n; gx++) {
      const wx = x0 + (gx - 1) * G;
      const i = gy * n + gx;
      fields(wx, wy, F);
      SV[i] = F.sv;
      CR[i] = F.cr;
      CM[i] = F.cm;
      WT[i] = F.wet;
      LO[i] = F.lo;
      HH[i] = fbm(wx / 2.6, wy / 2.6, S, 3) * 0.55 + simplex2(wx / 8, wy / 8, S + 1) * 0.45;
      ST[i] = wy * 0.62 + 1.8 * simplex2(wx / 36, wy / 30, S + 2) + 0.6 * simplex2(wx / 9, wy / 13, S + 3);
    }
  }

  // smooth relief slopes: central differences at the grid points, then interpolated
  for (let gy = 0; gy < n; gy++) {
    for (let gx = 0; gx < n; gx++) {
      const i = gy * n + gx;
      const xa = gx > 0 ? i - 1 : i;
      const xb = gx < n - 1 ? i + 1 : i;
      const ya = gy > 0 ? i - n : i;
      const yb = gy < n - 1 ? i + n : i;
      HX[i] = (HH[xb] - HH[xa]) / (G * (xb - xa));
      HY[i] = (HH[yb] - HH[ya]) / (G * ((yb - ya) / n));
    }
  }

  const w = Math.round(size * res);
  const h = w;
  const buf = new Uint8ClampedArray(w * h * 4);
  const col = [0, 0, 0];
  const deep = Math.min(1, Math.max(0, (-y0 - 200) / 220));

  // bilinear sample + partial derivatives (per metre) of a grid
  let fx = 0;
  let fy = 0;
  let i00 = 0;
  const bl = (A) => {
    const a = A[i00];
    const b = A[i00 + 1];
    const c = A[i00 + n];
    const d = A[i00 + n + 1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const dX = (A) => {
    const a = A[i00];
    const b = A[i00 + 1];
    const c = A[i00 + n];
    const d = A[i00 + n + 1];
    return (b - a + (a - b - c + d) * fy) / G;
  };
  const dY = (A) => {
    const a = A[i00];
    const b = A[i00 + 1];
    const c = A[i00 + n];
    const d = A[i00 + n + 1];
    return (c - a + (a - b - c + d) * fx) / G;
  };

  for (let py = 0; py < h; py++) {
    const y = y0 + size - (py + 0.5) / res;
    rockColor(y, col);
    const br = col[0];
    const bg = col[1];
    const bb = col[2];
    const gyf = (y - y0) / G + 1;
    const giy = Math.floor(gyf);
    fy = gyf - giy;
    const snowy = y > 160 ? clamp01((y - 160) / 320) : 0;
    const cloud = y < CLOUDSEA + 60 ? clamp01((CLOUDSEA + 60 - y) / 60) : 0;
    for (let px = 0; px < w; px++) {
      const x = x0 + (px + 0.5) / res;
      const gxf = (x - x0) / G + 1;
      const gix = Math.floor(gxf);
      fx = gxf - gix;
      i00 = giy * n + gix;

      // ---- the fields ----
      const sv = bl(SV);
      const cr = bl(CR);
      const cm = bl(CM);
      const wet = bl(WT);
      const lo = bl(LO);
      const st = bl(ST);

      // grain (two rotated scales so it never looks repeated)
      const u1 = (x * R1c - y * R1s) * 40;
      const v1 = (x * R1s + y * R1c) * 40;
      const g1 = gs(u1, v1);
      const g2 = gs((x * R2c - y * R2s) * 11 + 91, (x * R2s + y * R2c) * 11 + 17);
      const gr = g1 * 0.55 + g2 * 0.45;
      // slope of the fine grain (central differences, rotated back to world axes)
      const gu = (gs(u1 + 0.7, v1) - gs(u1 - 0.7, v1)) * (40 / 1.4);
      const gv = (gs(u1, v1 + 0.7) - gs(u1, v1 - 0.7)) * (40 / 1.4);
      // half of it as sharp ridges (|noise|) so the rock looks craggy, not smudgy
      const rs = g1 > 0 ? -1 : 1;
      const gx1 = gu * R1c + gv * R1s;
      const gy1 = -gu * R1s + gv * R1c;
      const u2 = (x * R2c - y * R2s) * 11 + 91;
      const v2 = (x * R2s + y * R2c) * 11 + 17;
      const gu2 = (gs(u2 + 0.7, v2) - gs(u2 - 0.7, v2)) * (11 / 1.4);
      const gv2 = (gs(u2, v2 + 0.7) - gs(u2, v2 - 0.7)) * (11 / 1.4);
      const rs2 = g2 > 0 ? -1 : 1;
      const gdx = gx1 * (0.45 + 0.55 * rs) + (gu2 * R2c + gv2 * R2s) * 1.5 * (0.4 + 0.6 * rs2);
      const gdy = gy1 * (0.45 + 0.55 * rs) + (-gu2 * R2s + gv2 * R2c) * 1.5 * (0.4 + 0.6 * rs2);

      // distance (metres) to the slab edge: + inside a slab
      let slabD = -9;
      let snx = 0;
      let sny = 0;
      if (sv > SLAB_T - 0.12) {
        const ddx = dX(SV);
        const ddy = dY(SV);
        const gl = Math.hypot(ddx, ddy) + 1e-6;
        slabD = (sv - SLAB_T) / gl;
        snx = -ddx / gl; // points out of the slab
        sny = -ddy / gl;
      }
      const slabA = clamp01(slabD * res + 0.5);

      // ---- base rock colour with layers ----
      const band = Math.sin(st);
      const band2 = Math.sin(st * 3.1 + gr * 0.8);
      let lum = 1 + band * 0.07 + band2 * 0.025;
      // big soft colour patches (some redder, some greyer)
      const hv = gs(x * 0.35 + 200, y * 0.35 + 100);
      let r = br * lum * (1 + band * 0.03 + hv * 0.07);
      let g = bg * lum * (1 + hv * 0.01);
      let b = bb * lum * (1 - band * 0.03 - hv * 0.05);
      // dark "varnish" streaks running down the cliff
      const vs = gs(x * 1.3 + 500, y * 0.055 + 30) * 0.7 + gs(x * 3.7 + 20, y * 0.12) * 0.3;
      if (vs > 0.08) {
        const v = Math.min(0.3, (vs - 0.08) * 0.75);
        r *= 1 - v;
        g *= 1 - v * 0.95;
        b *= 1 - v * 0.8;
      }

      // ---- relief shading ----
      const hdx = bl(HX);
      const hdy = bl(HY);
      const kG = 0.068 * (1 - slabA * 0.9);
      const kH = 0.55 * (1 - slabA * 0.7);
      let nx = -(hdx * kH + gdx * kG);
      let ny = -(hdy * kH + gdy * kG);
      const nl = Math.hypot(nx, ny, 1);
      const ndl = (nx * lx + ny * ly + lz) / nl;
      let shade = 1 + (ndl - lz) * 1.05 + gr * 0.06 * (1 - slabA);
      // pores and pits catch shadow
      if (gr < -0.25) shade -= (-0.25 - gr) * 0.5 * (1 - slabA);

      // ---- slabs: pale, smooth, streaky ----
      if (slabA > 0) {
        const streak = gs(x * 2.2 + 300, y * 0.16) * 0.7 + gs(x * 5.1, y * 0.4 + 40) * 0.3;
        const pale = 0.42;
        let sr = r + (232 - r) * pale;
        let sg = g + (222 - g) * pale;
        let sb = b + (206 - b) * pale;
        const sk = 1 - Math.max(0, streak) * 0.22 + gr * 0.025;
        sr *= sk;
        sg *= sk;
        sb *= sk * 1.01;
        // polished sheen (brighter toward the top-left of each slab)
        const sheen = 0.04 * (gs(x * 0.9 + 7, y * 0.9 - 3) + 1);
        sr += sheen * 60;
        sg += sheen * 60;
        sb += sheen * 64;
        r += (sr - r) * slabA;
        g += (sg - g) * slabA;
        b += (sb - b) * slabA;
        // raised rim: light edge toward the light, dark edge away
        if (slabD > 0 && slabD < 0.12) {
          const facing = snx * l2x + sny * l2y;
          shade += facing * 0.32 * (1 - slabD / 0.12);
        }
      }
      // shadow a slab throws on the rock beside it
      if (slabD < 0 && slabD > -0.3) {
        const away = -(snx * l2x + sny * l2y);
        if (away > 0) shade -= away * 0.3 * (1 + slabD / 0.3);
      }

      // ---- moss / wet ----
      if (wet > WET_T - 0.14 && slabA < 1) {
        const ddx = dX(WT);
        const ddy = dY(WT);
        const gl = Math.hypot(ddx, ddy) + 1e-6;
        const md = (wet - WET_T) / gl;
        let ma = clamp01(md * res + 0.5);
        const blot = gs(x * 4.2 + 50, y * 4.2) * 0.5 + 0.5;
        const damp = clamp01((wet - WET_T + 0.14) / 0.14) * 0.18;
        shade -= damp;
        if (lo > 0) ma = 0;
        ma *= 1 - slabA;
        if (ma > 0) {
          const mr = 70 + blot * 36 - deep * 14;
          const mg = 104 + blot * 40 - deep * 8;
          const mb = 46 + blot * 10 + deep * 10;
          r += (mr - r) * ma * 0.92;
          g += (mg - g) * ma * 0.92;
          b += (mb - b) * ma * 0.92;
          // tiny wet glints
          if (g1 > 0.62) shade += (g1 - 0.62) * 0.9 * ma;
        }
      }

      // ---- loose rock: cracked plates, a bit orange (freshly broken) ----
      if (lo > -0.05 && slabA < 1) {
        const ddx = dX(LO);
        const ddy = dY(LO);
        const gl = Math.hypot(ddx, ddy) + 1e-6;
        const la = clamp01(((lo / gl) * res + 0.5)) * (1 - slabA);
        if (la > 0) {
          // voronoi plates, 0.55 m cells
          const cx = x / 0.55;
          const cy = y / 0.55;
          const ix = Math.floor(cx);
          const iy = Math.floor(cy);
          let d1 = 9;
          let d2 = 9;
          let hb = 0;
          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              const hx = ix + ox;
              const hy = iy + oy;
              const fxp = hx + hash2(hx, hy, 61);
              const fyp = hy + hash2(hx, hy, 62);
              const d = (cx - fxp) * (cx - fxp) + (cy - fyp) * (cy - fyp);
              if (d < d1) {
                d2 = d1;
                d1 = d;
                hb = hash2(hx, hy, 63);
              } else if (d < d2) d2 = d;
            }
          }
          const edge = (Math.sqrt(d2) - Math.sqrt(d1)) * 0.55;
          const lr = r * (1.08 + hb * 0.12) + 10;
          const lg = g * (0.98 + hb * 0.08);
          const lb = b * (0.88 + hb * 0.06);
          r += (lr - r) * la;
          g += (lg - g) * la;
          b += (lb - b) * la;
          // plate tilt + dark fracture lines
          shade += (hb - 0.5) * 0.18 * la;
          if (edge < 0.045) shade -= (1 - edge / 0.045) * 0.55 * la;
          else if (edge < 0.07) shade += 0.12 * la;
        }
      }

      // ---- cracks: a thin dark fissure in a band of worn, chalky rock ----
      if (cm > 0 && Math.abs(cr) < CRACK_W + 0.14) {
        const ddx = dX(CR);
        const ddy = dY(CR);
        const gl = Math.hypot(ddx, ddy) + 1e-6;
        const jag = (g1 * 0.6 + g2 * 0.4) * 0.016;
        const ad = Math.abs(cr) + jag;
        const cd = (ad - CRACK_W) / gl; // metres outside the climbable band (negative = inside)
        const fade = clamp01(cm * 6);
        // worn band (what you can climb): smoother, paler, chalk dust
        const band = clamp01(-cd * res + 0.5) * fade;
        if (band > 0) {
          const chalk = clamp01((gs(x * 9 + 13, y * 3.1) - 0.15) * 2.4) * 0.5;
          r += (r * 1.1 + 18 - r) * band * (0.55 + chalk * 0.4);
          g += (g * 1.08 + 18 - g) * band * (0.55 + chalk * 0.4);
          b += (b * 1.06 + 20 - b) * band * (0.55 + chalk * 0.4);
          shade -= gr * 0.04 * band;
        }
        // the fissure itself
        const fw = 0.024 + (g2 + 0.5) * 0.02;
        const fd = ad / gl - fw;
        const core = clamp01(-fd * res + 0.5) * fade;
        if (core > 0) {
          const depth = clamp01(-fd / 0.03);
          const k = 0.52 - depth * 0.2;
          r += (r * k - r) * core;
          g += (g * k - g) * core;
          b += (b * k * 1.1 - b) * core;
        }
        // lit lip on one side of the fissure, shadowed on the other
        if (fd > 0 && fd < 0.04) {
          const sgn = cr > 0 ? 1 : -1;
          const facing = ((sgn * ddx) / gl) * l2x + ((sgn * ddy) / gl) * l2y;
          shade += facing * 0.22 * (1 - fd / 0.04) * fade;
        }
        // soft edge of the worn band
        if (cd > 0 && cd < 0.06) shade -= 0.06 * (1 - cd / 0.06) * fade;
      }

      // ---- frost up high ----
      if (snowy > 0) {
        const up = ny / nl;
        const s = clamp01((gr * 0.6 + up * 1.6 + snowy * 0.9 - 0.75) * 2.2) * snowy;
        if (s > 0) {
          r += (238 - r) * s;
          g += (242 - g) * s;
          b += (250 - b) * s;
        }
      }

      shade = shade < 0.25 ? 0.25 : shade > 1.45 ? 1.45 : shade;
      r *= shade;
      g *= shade;
      b *= shade;
      // fading into the Cloudsea
      if (cloud > 0) {
        r += (226 - r) * cloud * 0.85;
        g += (232 - g) * cloud * 0.85;
        b += (240 - b) * cloud * 0.85;
      }
      const o = (py * w + px) * 4;
      buf[o] = r;
      buf[o + 1] = g;
      buf[o + 2] = b;
      buf[o + 3] = 255;
    }
  }
  return { w, h, buf };
}

export { paint };

if (typeof self !== 'undefined' && typeof document === 'undefined') self.onmessage = (e) => {
  const { id, x0, y0, size, res } = e.data;
  const out = paint(x0, y0, size, res);
  self.postMessage({ id, w: out.w, h: out.h, buf: out.buf.buffer }, [out.buf.buffer]);
};
