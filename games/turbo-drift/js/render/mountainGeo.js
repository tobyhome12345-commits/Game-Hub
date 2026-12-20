// =============================================================
//  MOUNTAIN GEO — a mesh builder + every roadside thing, by code
// =============================================================
//  makeMB() collects vertices for ONE merged mesh (the mountain
//  material's layout: position, normal, aCol, aExt, aUv). Shapes are
//  placed in a "frame" (origin + turn round y), painted with a colour
//  + KIND (+ night glow). BUILD[kind](mb, item) draws one DECOR item
//  from core/mountain.js (houses, shops, the fuel stop, the shrine,
//  poles, lamps, signs, mirrors…), local +z facing the road.
// =============================================================

import { BufferGeometry, BufferAttribute } from 'three';
import { KIND } from './mountainMat.js';
import { ZONES } from '../core/mountain.js';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const cache = new Map();
export const C = (h) => {
  let c = cache.get(h);
  if (!c) cache.set(h, (c = hex(h)));
  return c;
};

export function makeMB(cap = 8192) {
  let pos = new Float32Array(cap * 3);
  let nor = new Float32Array(cap * 3);
  let col = new Uint8Array(cap * 4);
  let ext = new Uint8Array(cap * 4);
  let uv = new Float32Array(cap * 2);
  let idx = new Uint32Array(cap * 2);
  let n = 0;
  let ni = 0;
  // the frame: origin + yaw (three.js rotation.y)
  let ox = 0;
  let oy = 0;
  let oz = 0;
  let ca = 1;
  let sa = 0;
  // the paint
  let pc = [200, 200, 200];
  let pk = 0;
  let pg = 0;
  function grow(nv, nidx) {
    if (n + nv > cap) {
      while (n + nv > cap) cap *= 2;
      const p2 = new Float32Array(cap * 3);
      p2.set(pos);
      pos = p2;
      const n2 = new Float32Array(cap * 3);
      n2.set(nor);
      nor = n2;
      const c2 = new Uint8Array(cap * 4);
      c2.set(col);
      col = c2;
      const e2 = new Uint8Array(cap * 4);
      e2.set(ext);
      ext = e2;
      const u2 = new Float32Array(cap * 2);
      u2.set(uv);
      uv = u2;
    }
    if (ni + nidx > idx.length) {
      let c = idx.length;
      while (ni + nidx > c) c *= 2;
      const i2 = new Uint32Array(c);
      i2.set(idx);
      idx = i2;
    }
  }
  // a vertex in WORLD space
  function vw(x, y, z, nx, ny, nz, u = 0, v = 0) {
    grow(1, 0);
    pos[n * 3] = x;
    pos[n * 3 + 1] = y;
    pos[n * 3 + 2] = z;
    nor[n * 3] = nx;
    nor[n * 3 + 1] = ny;
    nor[n * 3 + 2] = nz;
    col[n * 4] = pc[0];
    col[n * 4 + 1] = pc[1];
    col[n * 4 + 2] = pc[2];
    col[n * 4 + 3] = pk;
    ext[n * 4 + 3] = pg;
    uv[n * 2] = u;
    uv[n * 2 + 1] = v;
    return n++;
  }
  // a vertex in the FRAME
  function vl(x, y, z, nx, ny, nz, u, v) {
    return vw(ox + x * ca + z * sa, oy + y, oz - x * sa + z * ca, nx * ca + nz * sa, ny, -nx * sa + nz * ca, u, v);
  }
  function tri(a, b, c) {
    grow(0, 3);
    idx[ni++] = a;
    idx[ni++] = b;
    idx[ni++] = c;
  }
  function quad(a, b, c, d) {
    tri(a, b, c);
    tri(a, c, d);
  }
  // a flat face from 4 frame points (counter-clockwise seen from the front)
  function face(p0, p1, p2, p3, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    const ax = p1[0] - p0[0];
    const ay = p1[1] - p0[1];
    const az = p1[2] - p0[2];
    const bx = p3[0] - p0[0];
    const by = p3[1] - p0[1];
    const bz = p3[2] - p0[2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const a = vl(...p0, nx, ny, nz, u0, v0);
    const b = vl(...p1, nx, ny, nz, u1, v0);
    const c = vl(...p2, nx, ny, nz, u1, v1);
    const d = vl(...p3, nx, ny, nz, u0, v1);
    quad(a, b, c, d);
  }
  function triFace(p0, p1, p2) {
    const ax = p1[0] - p0[0];
    const ay = p1[1] - p0[1];
    const az = p1[2] - p0[2];
    const bx = p2[0] - p0[0];
    const by = p2[1] - p0[1];
    const bz = p2[2] - p0[2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    tri(vl(...p0, nx / l, ny / l, nz / l, p0[0], p0[1]), vl(...p1, nx / l, ny / l, nz / l, p1[0], p1[1]), vl(...p2, nx / l, ny / l, nz / l, p2[0], p2[1]));
  }
  // an axis-aligned box in the frame: centre x/z, from y0 to y1
  function box(cx, y0, cz, w, y1, d, { bottom = false, top = true } = {}) {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    const h = y1 - y0;
    face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, w, h); // front (+z)
    face([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 0, 0, w, h); // back
    face([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], 0, 0, d, h); // +x
    face([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], 0, 0, d, h); // -x
    if (top) face([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 0, 0, w, d);
    if (bottom) face([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  }
  // an upright cylinder / cone (r0 at y0, r1 at y1)
  function cyl(cx, y0, cz, r0, y1, r1 = r0, seg = 8, { top = true } = {}) {
    const base = [];
    const sl = (r0 - r1) / Math.max(1e-3, y1 - y0);
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const l = Math.hypot(1, sl);
      base.push(vl(cx + c * r0, y0, cz + s * r0, c / l, sl / l, s / l, k / seg, 0), vl(cx + c * r1, y1, cz + s * r1, c / l, sl / l, s / l, k / seg, y1 - y0));
    }
    for (let k = 0; k < seg; k++) quad(base[k * 2], base[k * 2 + 2], base[k * 2 + 3], base[k * 2 + 1]);
    if (top && r1 > 0.01) {
      const c0 = vl(cx, y1, cz, 0, 1, 0);
      const ring = [];
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        ring.push(vl(cx + Math.cos(a) * r1, y1, cz + Math.sin(a) * r1, 0, 1, 0));
      }
      for (let k = 0; k < seg; k++) tri(c0, ring[k + 1], ring[k]);
    }
  }
  // a cylinder lying along the frame's x axis (logs, hay bales, water wheels)
  function cylX(cx, cy, cz, r, len, seg = 8) {
    const ring = [];
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      ring.push(vl(cx - len / 2, cy + s * r, cz + c * r, 0, s, c, 0, k / seg), vl(cx + len / 2, cy + s * r, cz + c * r, 0, s, c, len, k / seg));
    }
    for (let k = 0; k < seg; k++) quad(ring[k * 2], ring[k * 2 + 2], ring[k * 2 + 3], ring[k * 2 + 1]);
    for (const e of [-1, 1]) {
      const c0 = vl(cx + (e * len) / 2, cy, cz, e, 0, 0);
      const rr = [];
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        rr.push(vl(cx + (e * len) / 2, cy + Math.sin(a) * r, cz + Math.cos(a) * r, e, 0, 0));
      }
      for (let k = 0; k < seg; k++) (e > 0 ? tri(c0, rr[k], rr[k + 1]) : tri(c0, rr[k + 1], rr[k]));
    }
  }
  // a low-poly ball
  function ball(cx, cy, cz, rx, ry = rx, rz = rx, seg = 7) {
    const rows = Math.max(3, Math.round(seg / 2));
    const st = [];
    for (let j = 0; j <= rows; j++) {
      const t = (j / rows) * Math.PI;
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        const nx = Math.sin(t) * Math.cos(a);
        const ny = Math.cos(t);
        const nz = Math.sin(t) * Math.sin(a);
        st.push(vl(cx + nx * rx, cy + ny * ry, cz + nz * rz, nx, ny, nz));
      }
    }
    for (let j = 0; j < rows; j++)
      for (let k = 0; k < seg; k++) {
        const a = j * (seg + 1) + k;
        quad(a, a + 1, a + seg + 2, a + seg + 1);
      }
  }
  // a thin square beam between two FRAME points (wires, braces, rails)
  function beam(a, b, r) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const L = Math.hypot(dx, dy, dz) || 1;
    const fx = dx / L;
    const fy = dy / L;
    const fz = dz / L;
    // two side vectors
    let sx = -fz;
    let sy = 0;
    let sz = fx;
    let sl = Math.hypot(sx, sz);
    if (sl < 1e-3) {
      sx = 1;
      sz = 0;
      sl = 1;
    }
    sx /= sl;
    sz /= sl;
    const ux = fy * sz - fz * sy;
    const uy = fz * sx - fx * sz;
    const uz = fx * sy - fy * sx;
    const P = (p, i, j) => [p[0] + (sx * i + ux * j) * r, p[1] + (sy * i + uy * j) * r, p[2] + (sz * i + uz * j) * r];
    const cs = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    for (let k = 0; k < 4; k++) {
      const [i0, j0] = cs[k];
      const [i1, j1] = cs[(k + 1) % 4];
      face(P(a, i0, j0), P(a, i1, j1), P(b, i1, j1), P(b, i0, j0));
    }
  }
  return {
    get count() {
      return n;
    },
    frame(x, y, z, a = 0) {
      ox = x;
      oy = y;
      oz = z;
      ca = Math.cos(a);
      sa = Math.sin(a);
    },
    paint(c, k = 0, g = 0) {
      pc = typeof c === 'string' ? C(c) : c;
      pk = k;
      pg = Math.max(0, Math.min(255, Math.round(g * 16)));
    },
    vw,
    vl,
    tri,
    quad,
    face,
    triFace,
    box,
    cyl,
    cylX,
    ball,
    beam,
    // the raw arrays (for baking night light)
    raw: () => ({ pos, nor, ext, n }),
    geometry() {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(pos.slice(0, n * 3), 3));
      g.setAttribute('normal', new BufferAttribute(nor.slice(0, n * 3), 3));
      g.setAttribute('aCol', new BufferAttribute(col.slice(0, n * 4), 4, true));
      g.setAttribute('aExt', new BufferAttribute(ext.slice(0, n * 4), 4, true));
      g.setAttribute('aUv', new BufferAttribute(uv.slice(0, n * 2), 2));
      g.setIndex(new BufferAttribute(idx.slice(0, ni), 1));
      g.computeBoundingSphere();
      return g;
    },
  };
}

// ---------- the roadside things ----------
function rnd(seed) {
  let s = (seed * 9301 + 49297) % 233280 || 1;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}
const K = KIND;
const DARKWOOD = '#4a3426';
const WOOD = '#8a6440';
const CONC = '#9a9890';
const STEEL = '#8d949c';

// windows on one wall: face = 'front' (+z) / 'back' / 'left' (-x) / 'right' (+x)
function windows(mb, w, d, y0, fl, face, r, lit, gap = 2.6) {
  const along = face === 'front' || face === 'back' ? w : d;
  const cnt = Math.max(1, Math.floor((along - 1) / gap));
  for (let f = 0; f < fl; f++) {
    const y = y0 + f * 2.8 + 1.05;
    for (let k = 0; k < cnt; k++) {
      const t = (k + 0.5) / cnt - 0.5;
      const on = lit && r() < 0.55;
      mb.paint(on ? (r() < 0.3 ? '#ffe3b0' : '#ffc77a') : '#26303c', K.glass, on ? 1.2 + r() * 0.8 : 0);
      const hw = 0.55;
      const hh = 0.6;
      const e = 0.03;
      let p;
      if (face === 'front') p = [[t * along - hw, y - hh, d / 2 + e], [t * along + hw, y - hh, d / 2 + e], [t * along + hw, y + hh, d / 2 + e], [t * along - hw, y + hh, d / 2 + e]];
      else if (face === 'back') p = [[-t * along + hw, y - hh, -d / 2 - e], [-t * along - hw, y - hh, -d / 2 - e], [-t * along - hw, y + hh, -d / 2 - e], [-t * along + hw, y + hh, -d / 2 - e]];
      else if (face === 'right') p = [[w / 2 + e, y - hh, -t * along + hw], [w / 2 + e, y - hh, -t * along - hw], [w / 2 + e, y + hh, -t * along - hw], [w / 2 + e, y + hh, -t * along + hw]];
      else p = [[-w / 2 - e, y - hh, t * along - hw], [-w / 2 - e, y - hh, t * along + hw], [-w / 2 - e, y + hh, t * along + hw], [-w / 2 - e, y + hh, t * along - hw]];
      mb.face(...p);
      // a sill under it
      mb.paint('#d8d4cc');
      if (face === 'front') mb.box(t * along, y - hh - 0.08, d / 2 + 0.06, hw * 2 + 0.2, y - hh, 0.12);
      else if (face === 'back') mb.box(-t * along, y - hh - 0.08, -d / 2 - 0.06, hw * 2 + 0.2, y - hh, 0.12);
    }
  }
}
// a gable roof: ridge along x; eaves `oh` past the walls
function gable(mb, w, d, y, rh, color, oh = 0.6, wallC = null) {
  const x0 = -w / 2 - oh;
  const x1 = w / 2 + oh;
  const z0 = -d / 2 - oh;
  const z1 = d / 2 + oh;
  const drop = (oh / (d / 2)) * rh;
  mb.paint(color, K.roof);
  mb.face([x0, y - drop, z1], [x1, y - drop, z1], [x1, y + rh, 0], [x0, y + rh, 0], 0, 0, w, 3);
  mb.face([x1, y - drop, z0], [x0, y - drop, z0], [x0, y + rh, 0], [x1, y + rh, 0], 0, 0, w, 3);
  // undersides (seen from below the eaves)
  mb.paint('#3a332c');
  mb.face([x1, y - drop - 0.05, z1], [x0, y - drop - 0.05, z1], [x0, y + rh - 0.05, 0], [x1, y + rh - 0.05, 0]);
  mb.face([x0, y - drop - 0.05, z0], [x1, y - drop - 0.05, z0], [x1, y + rh - 0.05, 0], [x0, y + rh - 0.05, 0]);
  // gable ends
  if (wallC) {
    mb.paint(wallC);
    mb.triFace([w / 2, y, d / 2], [w / 2, y, -d / 2], [w / 2, y + rh, 0]);
    mb.triFace([-w / 2, y, -d / 2], [-w / 2, y, d / 2], [-w / 2, y + rh, 0]);
  }
  mb.paint('#2a2622', K.roof);
  mb.box(0, y + rh - 0.05, 0, w + oh * 2 + 0.1, y + rh + 0.18, 0.32);
}
// a hip roof (4 slopes)
function hip(mb, w, d, y, rh, color, oh = 0.6) {
  const x0 = -w / 2 - oh;
  const x1 = w / 2 + oh;
  const z0 = -d / 2 - oh;
  const z1 = d / 2 + oh;
  const r = Math.max(0, (w - d) / 2);
  const top = y + rh;
  mb.paint(color, K.roof);
  mb.face([x0, y, z1], [x1, y, z1], [r, top, 0], [-r, top, 0], 0, 0, w, 3);
  mb.face([x1, y, z0], [x0, y, z0], [-r, top, 0], [r, top, 0], 0, 0, w, 3);
  mb.triFace([x1, y, z1], [x1, y, z0], [r, top, 0]);
  mb.triFace([x0, y, z0], [x0, y, z1], [-r, top, 0]);
  mb.paint('#2a2622', K.roof);
  mb.box(0, top - 0.06, 0, r * 2 + 0.4, top + 0.14, 0.3);
}

function houseBody(mb, it, r) {
  const { w, d, fl } = it;
  const H = fl * 2.8;
  const wood = it.k === 'cabin';
  // stone plinth (deep: hides any gap to the slope)
  mb.paint('#6f6a62', K.stone);
  mb.box(0, -2.6, 0, w + 0.4, 0.4, d + 0.4);
  // walls
  mb.paint(it.wc, wood ? K.wood : 0);
  mb.box(0, 0.4, 0, w, 0.4 + H, d, { top: false });
  // corner posts + a floor band
  mb.paint(DARKWOOD, K.wood);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) mb.box((sx * w) / 2, 0.4, (sz * d) / 2, 0.22, 0.4 + H, 0.22);
  if (fl > 1) mb.box(0, 3.1, 0, w + 0.08, 3.28, d + 0.08, { top: false });
  return 0.4 + H;
}
function door(mb, it, x = 0) {
  const z = it.d / 2 + 0.03;
  mb.paint(it.k === 'shop' ? '#9fc8e8' : '#5a3d28', it.k === 'shop' ? K.glass : K.wood, it.k === 'shop' && it.lit ? 1.4 : 0);
  mb.face([x - 0.55, 0.4, z], [x + 0.55, 0.4, z], [x + 0.55, 2.5, z], [x - 0.55, 2.5, z], 0, 0, 1.1, 2.1);
  // a little canopy + porch light
  mb.paint('#4b4f5e', K.roof);
  mb.box(x, 2.75, z + 0.45, 1.8, 2.85, 0.9);
  mb.paint('#ffd28a', K.lamp, 1);
  mb.box(x + 0.8, 2.3, z + 0.05, 0.16, 2.5, 0.1);
}

export const BUILD = {
  house(mb, it) {
    const r = rnd(it.v || 1);
    const top = houseBody(mb, it, r);
    const { w, d, fl } = it;
    windows(mb, w, d, 0.4, fl, 'front', r, it.lit);
    windows(mb, w, d, 0.4, fl, 'back', r, it.lit);
    windows(mb, w, d, 0.4, fl, 'left', r, it.lit, 3.2);
    windows(mb, w, d, 0.4, fl, 'right', r, it.lit, 3.2);
    door(mb, it, (r() - 0.5) * (w - 3));
    if (it.roof === 1) hip(mb, w, d, top, d * 0.32 + 0.4, it.rc);
    else gable(mb, w, d, top, d * 0.36 + 0.5, it.rc, 0.6, it.wc);
    // an air conditioner + a gas bottle on the side, sometimes a balcony
    mb.paint('#d8d8d2', K.metal);
    mb.box(w / 2 + 0.35, 0.4, -d / 4, 0.6, 1.0, 0.9);
    if (fl > 1 && r() < 0.5) {
      mb.paint('#cfcac0', K.concrete);
      mb.box(0, 3.0, d / 2 + 0.6, w * 0.6, 3.15, 1.2);
      mb.paint(STEEL, K.metal);
      mb.box(0, 3.15, d / 2 + 1.15, w * 0.6, 4.05, 0.06, { top: true });
    }
    if (r() < 0.5) {
      mb.paint('#3a5a2c', K.leaf);
      mb.ball(w / 2 - 0.6, 0.9, d / 2 + 0.9, 0.55, 0.5, 0.55, 6);
      mb.paint('#7a4a32');
      mb.cyl(w / 2 - 0.6, 0.4, d / 2 + 0.9, 0.35, 0.8, 0.4, 7);
    }
  },
  shop(mb, it) {
    const r = rnd(it.v || 1);
    const { w, d, fl } = it;
    const H = fl * 3;
    mb.paint('#6f6a62', K.stone);
    mb.box(0, -2.6, 0, w + 0.4, 0.4, d + 0.4);
    mb.paint(it.wc);
    mb.box(0, 0.4, 0, w, 0.4 + H, d);
    // the shop front: glass all along, lit at night
    mb.paint('#a8d4f0', K.glass, it.lit ? 1.8 : 0.6);
    mb.face([-w / 2 + 0.3, 0.5, d / 2 + 0.03], [w / 2 - 0.3, 0.5, d / 2 + 0.03], [w / 2 - 0.3, 2.6, d / 2 + 0.03], [-w / 2 + 0.3, 2.6, d / 2 + 0.03], 0, 0, w, 2);
    if (fl > 1) windows(mb, w, d, 0.4 + 0.2, 1, 'front', r, it.lit);
    windows(mb, w, d, 0.4, fl, 'back', r, it.lit);
    // a sign board + an awning
    const sc = ['#e8443a', '#2a7fd4', '#f2b51c', '#2fa86a', '#e86a1c'][Math.floor(r() * 5)];
    mb.paint(sc, K.lamp, 0.9);
    mb.box(0, 2.9, d / 2 + 0.12, w * 0.8, 3.6, 0.18);
    mb.paint(sc, K.canvas);
    mb.face([-w / 2, 2.75, d / 2 + 1.3], [w / 2, 2.75, d / 2 + 1.3], [w / 2, 2.85, d / 2 + 0.05], [-w / 2, 2.85, d / 2 + 0.05]);
    // roof edge + rooftop tanks
    mb.paint('#cfcac0', K.concrete);
    mb.box(0, 0.4 + H, 0, w + 0.3, 0.75 + H, d + 0.3, { top: false });
    mb.paint('#55595e');
    mb.box(0, 0.4 + H - 0.02, 0, w, 0.45 + H, d);
    mb.paint('#d8d8d2', K.metal);
    mb.cyl(-w / 4, 0.45 + H, -d / 4, 0.6, 1.6 + H, 0.6, 8);
  },
  cabin(mb, it) {
    BUILD.house(mb, { ...it, roof: 0 });
    mb.paint('#6f6a62', K.stone);
    mb.box(it.w / 2 - 1, 2.6, -it.d / 4, 0.6, 2.6 + it.d * 0.4 + 1.6, 0.6);
  },
  boathouse(mb, it) {
    BUILD.house(mb, it);
  },
  mill(mb, it) {
    BUILD.house(mb, it);
    // the water wheel on the side
    mb.paint('#5a4030', K.wood);
    mb.cylX(it.w / 2 + 0.5, 2.0, 0, 2.0, 0.5, 14);
    mb.paint('#3a2a20', K.wood);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      mb.beam([it.w / 2 + 0.5, 2.0, 0], [it.w / 2 + 0.5, 2.0 + Math.sin(a) * 2.3, Math.cos(a) * 2.3], 0.08);
    }
  },
  barn(mb, it) {
    const { w, d } = it;
    mb.paint('#6f6a62', K.stone);
    mb.box(0, -2.6, 0, w + 0.3, 0.3, d + 0.3);
    mb.paint(it.wc, K.wood);
    mb.box(0, 0.3, 0, w, 4.2, d, { top: false });
    mb.paint('#3a2a20', K.wood);
    mb.face([-1.6, 0.3, d / 2 + 0.03], [1.6, 0.3, d / 2 + 0.03], [1.6, 3.2, d / 2 + 0.03], [-1.6, 3.2, d / 2 + 0.03], 0, 0, 3.2, 2.9);
    gable(mb, w, d, 4.2, d * 0.45, it.rc, 0.5, it.wc);
  },
  shed(mb, it) {
    const { w, d } = it;
    mb.paint('#6f6a62', K.stone);
    mb.box(0, -2.6, 0, w * 0.7 + 0.3, 0.25, d * 0.7 + 0.3);
    mb.paint(it.wc, K.wood);
    mb.box(0, 0.25, 0, w * 0.7, 2.6, d * 0.7, { top: false });
    gable(mb, w * 0.7, d * 0.7, 2.6, 1, it.rc, 0.4, it.wc);
  },
  gas(mb, it) {
    // forecourt
    mb.paint('#6c6c6a', K.concrete);
    mb.box(0, -0.6, 0, 26, 0.06, 20);
    // the canopy on 4 pillars (lit underneath)
    mb.paint('#e8e8e4', K.concrete);
    for (const [x, z] of [[-6, 3], [6, 3], [-6, -3], [6, -3]]) mb.box(x, 0, z, 0.5, 5.2, 0.5);
    mb.paint('#d22a2a', K.plain);
    mb.box(0, 5.2, 0, 17, 6.1, 10);
    mb.paint('#f4f6ff', K.lamp, 1.4);
    mb.face([-8, 5.18, 4.6], [8, 5.18, 4.6], [8, 5.18, -4.6], [-8, 5.18, -4.6]);
    // pump islands
    for (const x of [-3, 3]) {
      mb.paint('#cfcac0', K.concrete);
      mb.box(x, 0.06, 0, 1.2, 0.25, 5);
      mb.paint('#e8e8e4', K.metal);
      mb.box(x, 0.25, 0, 0.7, 1.9, 0.9);
      mb.paint('#40e0ff', K.lamp, 1);
      mb.box(x, 1.3, 0.46, 0.5, 1.7, 0.02);
    }
    // the kiosk behind
    mb.paint('#e8e4da');
    mb.box(0, 0, -7.5, 10, 3.6, 5);
    mb.paint('#bfe0f4', K.glass, 1.6);
    mb.face([-4.5, 0.3, -4.97], [4.5, 0.3, -4.97], [4.5, 2.7, -4.97], [-4.5, 2.7, -4.97]);
    mb.paint('#d22a2a');
    mb.box(0, 3.6, -7.5, 10.4, 4.0, 5.4);
    // the price sign on a tall pole
    mb.paint(STEEL, K.metal);
    mb.box(11, 0, 8, 0.4, 6, 0.4);
    mb.paint('#ffffff', K.lamp, 1.2);
    mb.box(11, 6, 8, 2.2, 8.6, 0.4);
    mb.paint('#d22a2a', K.lamp, 1.2);
    mb.box(11, 8.6, 8, 2.2, 9.4, 0.42);
  },
  shrine(mb, it) {
    // the hall: dark wood on a stone base, a big roof, steps up the front
    mb.paint('#77706a', K.stone);
    mb.box(0, -2.5, 0, 9, 0.9, 8);
    mb.box(0, -0.5, 4.6, 3, 0.3, 1.2);
    mb.box(0, -0.5, 4.2, 3, 0.6, 0.6);
    mb.paint('#6a2a1c', K.wood);
    mb.box(0, 0.9, 0, 6.5, 4.0, 5.5, { top: false });
    mb.paint('#c8402a', K.wood);
    for (const [x, z] of [[-3.3, 2.8], [3.3, 2.8], [-3.3, -2.8], [3.3, -2.8]]) mb.box(x, 0.9, z, 0.35, 4.0, 0.35);
    mb.paint('#e8dcc0', K.glass, 0.8);
    mb.face([-1.6, 1.1, 2.78], [1.6, 1.1, 2.78], [1.6, 3.3, 2.78], [-1.6, 3.3, 2.78]);
    hip(mb, 6.5, 5.5, 4.0, 2.6, '#2f3436', 1.5);
    // offering box + lanterns
    mb.paint('#5a3d28', K.wood);
    mb.box(0, 0.9, 3.4, 1.4, 1.6, 0.7);
    for (const x of [-3.6, 3.6]) stoneLantern(mb, x, 5.2);
    // a stone path toward the road
    mb.paint('#8a857c', K.stone);
    mb.box(0, -0.55, 8.5, 1.6, -0.45, 7);
  },
  torii(mb) {
    mb.paint('#c8402a');
    for (const x of [-1.9, 1.9]) mb.cyl(x, -0.6, 0, 0.2, 4.4, 0.18, 10);
    mb.paint('#c8402a');
    mb.box(0, 3.35, 0, 4.6, 3.6, 0.28);
    mb.box(0, 4.3, 0, 5.4, 4.6, 0.42);
    mb.paint('#1e1c1c');
    mb.box(0, 4.6, 0, 5.8, 4.85, 0.5);
    mb.paint('#2a2626');
    mb.box(0, 3.6, 0.0, 0.5, 4.3, 0.3);
  },
  lookout(mb, it) {
    // a concrete tower with a glass room on top + a deck
    mb.paint(CONC, K.concrete);
    mb.box(0, -3, 0, 12, 4, 9);
    mb.paint('#bfe0f4', K.glass, 1.2);
    mb.face([-5.5, 0.5, 4.52], [5.5, 0.5, 4.52], [5.5, 3.2, 4.52], [-5.5, 3.2, 4.52]);
    mb.paint(CONC, K.concrete);
    mb.box(0, 4, -1, 4, 16, 4);
    mb.box(0, 16, -1, 9, 16.4, 9);
    mb.paint('#9fd0ee', K.glass, 1.4);
    mb.box(0, 16.4, -1, 7, 19.4, 7, { top: false });
    mb.paint('#55595e');
    mb.box(0, 19.4, -1, 9.4, 19.9, 9.4);
    mb.paint(STEEL, K.metal);
    for (const [x, z, w, d] of [[0, 3.5, 9, 0.08], [0, -5.5, 9, 0.08], [4.5, -1, 0.08, 9], [-4.5, -1, 0.08, 9]]) mb.box(x, 16.4, z, w, 17.5, d);
    mb.paint('#ff2a20', K.blink);
    mb.box(0, 19.9, -1, 0.4, 20.3, 0.4);
    // flag pole
    mb.paint(STEEL, K.metal);
    mb.cyl(5.5, 0, 4, 0.06, 9, 0.05, 6);
    mb.paint('#ffffff', K.canvas);
    mb.face([5.5, 7.6, 4], [7.3, 7.6, 4], [7.3, 8.8, 4], [5.5, 8.8, 4]);
    mb.paint('#d22a2a', K.canvas);
    mb.face([6.2, 8.0, 4.02], [6.6, 8.0, 4.02], [6.6, 8.4, 4.02], [6.2, 8.4, 4.02]);
  },
  rest(mb, it) {
    mb.paint('#e2ddd2', K.concrete);
    mb.box(0, -2.5, 0, 14, 4, 8);
    mb.paint('#bfe0f4', K.glass, 1.6);
    mb.face([-6, 0.3, 4.02], [6, 0.3, 4.02], [6, 2.8, 4.02], [-6, 2.8, 4.02]);
    mb.paint('#3f4a5c', K.roof);
    mb.box(0, 4, 0, 15, 4.4, 9);
    // a row of vending machines along the front
    for (let k = 0; k < 4; k++) BUILD.vend(mb, { v: k }, -4.5 + k * 1.15, 5.2);
    mb.paint('#2a7fd4', K.lamp, 1);
    mb.box(0, 4.4, 4.3, 6, 5.4, 0.2);
  },
  parking(mb, it) {
    mb.paint('#3a3a3c', K.concrete);
    mb.box(0, -0.8, 0, 24, 0.05, 16);
    mb.paint('#d8d8d0');
    for (let k = -4; k <= 4; k++) mb.box(k * 2.8, 0.05, -3, 0.12, 0.07, 5);
    const r = rnd(it.x | 0);
    const cols = ['#d22a2a', '#e8e8e4', '#2a2c30', '#2a6fd4', '#c8c8c0', '#f2b51c'];
    for (let k = -3; k <= 3; k++) {
      if (r() < 0.4) continue;
      parkedCar(mb, k * 2.8 + 1.4, -3, cols[Math.floor(r() * cols.length)]);
    }
  },
  mast(mb) {
    const H = 42;
    mb.paint('#b8bcc0', K.metal);
    const leg = (s, t) => [(s[0] * (3 - 2.4 * t)) / 2, t * H, (s[1] * (3 - 2.4 * t)) / 2];
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const c of corners) mb.beam(leg(c, 0), leg(c, 1), 0.09);
    for (let k = 0; k < 7; k++) {
      const t0 = k / 7;
      const t1 = (k + 1) / 7;
      for (let q = 0; q < 4; q++) {
        const a = corners[q];
        const b = corners[(q + 1) % 4];
        mb.beam(leg(a, t0), leg(b, t1), 0.045);
        mb.beam(leg(a, t1), leg(b, t1), 0.045);
      }
    }
    mb.paint('#e8e8e4', K.metal);
    mb.cyl(0.8, 30, 0.6, 0.6, 30.4, 0.6, 10);
    mb.cyl(-0.6, 34, -0.4, 0.45, 34.3, 0.45, 10);
    mb.paint('#ff2a20', K.blink);
    mb.box(0, H, 0, 0.5, H + 0.5, 0.5);
    mb.box(0.7, H / 2, 0.7, 0.3, H / 2 + 0.3, 0.3);
    mb.paint(CONC, K.concrete);
    mb.box(0, -2, 0, 4, 0.2, 4);
    mb.paint('#cfcac0');
    mb.box(3.5, -2, 0, 2.5, 2.4, 2);
  },
  turbine(mb) {
    // tower + nacelle (the blades are drawn spinning by mountain.js)
    mb.paint('#f0f0ec', K.metal);
    mb.cyl(0, -2, 0, 1.6, 48, 0.9, 12);
    mb.box(0, 48, 0.6, 2.2, 50.2, 5.5);
    mb.paint(CONC, K.concrete);
    mb.cyl(0, -2.5, 0, 3.2, 0.2, 3.2, 12);
    mb.paint('#ff2a20', K.blink);
    mb.box(0, 50.2, 1.8, 0.3, 50.5, 0.3);
  },
  pier(mb, it) {
    const L = it.len;
    mb.paint('#7a5a3c', K.wood);
    mb.box(0, 0.5, L / 2, 2.6, 0.7, L);
    mb.paint('#4a3426', K.wood);
    for (let z = 1; z < L; z += 3) for (const x of [-1.2, 1.2]) mb.box(x, -2, z, 0.25, 0.55, 0.25);
    mb.paint(STEEL, K.metal);
    mb.cyl(1.1, 0.7, L - 0.6, 0.05, 2.8, 0.05, 6);
    mb.paint('#ffcc88', K.lamp, 1);
    mb.box(1.1, 2.8, L - 0.6, 0.35, 3.25, 0.35);
  },
  boat(mb, it) {
    const c = ['#e8e8e4', '#2a6fd4', '#d22a2a'][it.v % 3];
    mb.paint(c);
    mb.face([-0.8, 0.5, -2], [0.8, 0.5, -2], [0.6, -0.1, -1.6], [-0.6, -0.1, -1.6]);
    mb.box(0, -0.15, 0, 1.6, 0.5, 3.8, { top: false });
    mb.paint('#7a5a3c', K.wood);
    mb.box(0, 0.1, 0.4, 1.5, 0.2, 0.35);
    mb.box(0, 0, 0, 1.4, 0.1, 3.4);
  },
  paddy(mb, it) {
    const { w, d } = it;
    mb.paint('#86b04a', K.paddy);
    mb.face([-w / 2, 0.08, d / 2], [w / 2, 0.08, d / 2], [w / 2, 0.08, -d / 2], [-w / 2, 0.08, -d / 2], -w / 2, -d / 2, w / 2, d / 2);
    mb.paint('#6b5a3e', K.land);
    mb.box(0, -0.3, d / 2, w + 0.6, 0.3, 0.6);
    mb.box(0, -0.3, -d / 2, w + 0.6, 0.3, 0.6);
    mb.box(w / 2, -0.3, 0, 0.6, 0.3, d);
    mb.box(-w / 2, -0.3, 0, 0.6, 0.3, d);
  },
  tea(mb, it) {
    const { w, d } = it;
    const rows = Math.max(2, Math.floor(d / 1.7));
    mb.paint('#5a4a36', K.land);
    mb.box(0, -0.4, 0, w, 0.05, d);
    for (let k = 0; k < rows; k++) {
      const z = -d / 2 + ((k + 0.5) * d) / rows;
      mb.paint(k % 2 ? '#3f7a32' : '#4a8838', K.leaf);
      mb.cylX(0, 0.45, z, 0.6, w - 1, 7);
    }
  },
  hay(mb, it) {
    mb.paint('#c8a85a', K.canvas);
    mb.cyl(0, -0.2, 0, 1.1, 1.6, 0.2, 9);
  },
  scare(mb) {
    mb.paint(WOOD, K.wood);
    mb.box(0, -0.2, 0, 0.12, 2.2, 0.12);
    mb.box(0, 1.6, 0, 1.6, 1.72, 0.1);
    mb.paint('#c8402a', K.canvas);
    mb.box(0, 1.0, 0, 0.6, 1.75, 0.3);
    mb.paint('#e8d8b0');
    mb.ball(0, 2.0, 0, 0.22, 0.24, 0.22, 6);
    mb.paint('#c8a85a', K.canvas);
    mb.cyl(0, 2.15, 0, 0.5, 2.45, 0.05, 9);
  },
  pole(mb, it) {
    mb.paint('#8a8680', K.concrete);
    mb.cyl(0, -0.5, 0, 0.17, 9.6, 0.12, 7);
    mb.paint('#5a5a58');
    mb.box(0, 8.7, 0, 2.2, 8.85, 0.14);
    mb.paint('#cfd6dc', K.metal);
    for (const x of [-0.95, 0, 0.95]) mb.cyl(x, 8.85, 0, 0.06, 9.1, 0.05, 5);
    if (it.n % 6 === 3) {
      mb.paint('#7a7e84', K.metal);
      mb.cyl(0.3, 6.4, -0.3, 0.32, 7.6, 0.32, 8);
    }
    // a yellow-and-black guard sleeve at car height
    mb.paint('#f2c21c');
    mb.cyl(0, 0, 0, 0.19, 1.6, 0.19, 7, { top: false });
  },
  lamp(mb, it) {
    mb.paint('#6c7076', K.metal);
    mb.cyl(0, -0.4, 0, 0.11, 6.6, 0.08, 7);
    mb.beam([0, 6.5, 0], [0, 6.75, 1.9], 0.05);
    mb.paint('#fff0d0', K.lamp, 1.2);
    mb.box(0, 6.45, 2.0, 0.3, 6.7, 0.65);
  },
  vend(mb, it, x = 0, z = 0) {
    const body = ['#d22a2a', '#2a6fd4', '#e8e8e4', '#2fa86a'][it.v % 4];
    mb.paint(body, K.metal);
    mb.box(x, 0, z, 1.0, 1.85, 0.75);
    mb.paint('#f4fbff', K.lamp, 1.4);
    mb.box(x - 0.1, 0.9, z + 0.37, 0.7, 1.7, 0.02);
    mb.paint('#ffe08a', K.lamp, 1);
    mb.box(x - 0.1, 0.5, z + 0.37, 0.7, 0.75, 0.02);
  },
  pot(mb) {
    mb.paint('#7a4a32');
    mb.cyl(0, 0, 0, 0.32, 0.55, 0.4, 7);
    mb.paint('#3a6a2c', K.leaf);
    mb.ball(0, 0.85, 0, 0.5, 0.45, 0.5, 6);
  },
  mailbox(mb) {
    mb.paint('#d4231e', K.metal);
    mb.cyl(0, 0, 0, 0.26, 1.25, 0.26, 9);
    mb.ball(0, 1.25, 0, 0.26, 0.16, 0.26, 9);
    mb.paint('#202020');
    mb.box(0, 1.0, 0.25, 0.3, 1.06, 0.04);
  },
  tlant(mb) {
    stoneLantern(mb, 0, 0);
  },
  jizo(mb) {
    mb.paint('#8f8a80', K.stone);
    mb.cyl(0, 0, 0, 0.35, 0.3, 0.35, 8);
    mb.cyl(0, 0.3, 0, 0.24, 0.95, 0.2, 8);
    mb.ball(0, 1.12, 0, 0.18, 0.2, 0.18, 7);
    mb.paint('#d4231e', K.canvas);
    mb.cyl(0, 0.7, 0, 0.27, 0.92, 0.24, 8, { top: false });
  },
  logs(mb) {
    mb.paint('#7a5a3c', K.wood);
    for (let k = 0; k < 4; k++) mb.cylX(0, 0.25, -0.75 + k * 0.5, 0.25, 4, 7);
    for (let k = 0; k < 3; k++) mb.cylX(0, 0.68, -0.5 + k * 0.5, 0.25, 4, 7);
    mb.cylX(0, 1.1, 0, 0.25, 4, 7);
  },
  bench(mb) {
    mb.paint('#8a6440', K.wood);
    mb.box(0, 0.45, 0, 1.8, 0.52, 0.45);
    mb.box(0, 0.52, -0.22, 1.8, 0.95, 0.06);
    mb.paint('#3a3a3c', K.metal);
    for (const x of [-0.75, 0.75]) mb.box(x, 0, 0, 0.08, 0.45, 0.4);
  },
  km(mb, it) {
    mb.paint('#f0f0ec', K.concrete);
    mb.box(0, -0.3, 0, 0.18, 1.0, 0.18);
    mb.paint('#2a7a4a', K.reflector);
    mb.box(0, 0.6, 0.1, 0.32, 0.95, 0.03);
  },
  chev(mb, it) {
    mb.paint('#5a5a58', K.metal);
    mb.box(0, -0.3, 0, 0.08, 1.4, 0.08);
    mb.paint('#f2c21c', K.reflector);
    mb.box(0, 1.4, 0.05, 1.0, 2.1, 0.04);
    mb.paint('#1a1a1a');
    const s = it.dir || 1;
    for (const x of [-0.22, 0.2]) {
      const z = 0.08;
      mb.face([x - 0.12 * s, 1.5, z], [x + 0.06 * s, 1.75, z], [x + 0.06 * s + 0.12 * s, 1.75, z], [x, 1.5, z]);
      mb.face([x + 0.06 * s, 1.75, z], [x - 0.12 * s, 2.0, z], [x, 2.0, z], [x + 0.06 * s + 0.12 * s, 1.75, z]);
    }
  },
  mirror(mb) {
    mb.paint('#ff7a1c', K.metal);
    mb.cyl(0, -0.4, 0, 0.06, 2.9, 0.06, 6);
    mb.cyl(0, 2.55, 0.1, 0.52, 2.62, 0.52, 12);
    mb.paint('#e8f2ff', K.metal, 0.3);
    mb.face([-0.42, 2.3, 0.16], [0.42, 2.3, 0.16], [0.42, 3.1, 0.16], [-0.42, 3.1, 0.16]);
    mb.paint('#ff7a1c', K.metal);
    mb.box(0, 2.2, 0.1, 1.0, 2.3, 0.12);
    mb.box(0, 3.1, 0.1, 1.0, 3.2, 0.12);
  },
  board(mb, it) {
    const zc = ZONES[it.zone]?.color || '#ffffff';
    mb.paint(DARKWOOD, K.wood);
    for (const x of [-1.2, 1.2]) mb.box(x, -0.4, 0, 0.14, 2.2, 0.14);
    mb.paint('#efe8d8', K.wood);
    mb.box(0, 1.0, 0.08, 2.8, 2.1, 0.08);
    mb.paint(zc, K.reflector);
    mb.box(0, 1.75, 0.13, 2.6, 2.0, 0.02);
    mb.paint('#3a3a3a');
    for (let k = 0; k < 3; k++) mb.box(-0.6 + k * 0.6, 1.25, 0.13, 0.45, 1.55, 0.02);
  },
};
function stoneLantern(mb, x, z) {
  mb.paint('#8a857c', K.stone);
  mb.cyl(x, -0.4, z, 0.4, 0.2, 0.4, 6);
  mb.cyl(x, 0.2, z, 0.14, 1.0, 0.14, 6);
  mb.box(x, 1.0, z, 0.6, 1.12, 0.6);
  mb.paint('#ffcf88', K.lamp, 0.6);
  mb.box(x, 1.12, z, 0.38, 1.5, 0.38);
  mb.paint('#8a857c', K.stone);
  mb.cyl(x, 1.5, z, 0.55, 1.8, 0.05, 4);
}
function parkedCar(mb, x, z, color) {
  mb.paint(color, K.metal);
  mb.box(x, 0.3, z, 1.8, 0.95, 4.2);
  mb.box(x, 0.95, z - 0.2, 1.6, 1.4, 2.2);
  mb.paint('#202830', K.glass);
  mb.box(x, 1.0, z - 0.2, 1.62, 1.35, 1.9, { top: false });
  mb.paint('#151515');
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) mb.cylX(x + sx * 0.82, 0.32, z + sz * 1.35, 0.32, 0.25, 8);
}

// ---------- trees + rocks (one geometry per kind and detail level) ----------
//  0 cedar, 1 pine, 2 broadleaf, 3 cherry, 4 bamboo, 5 maple, 6 rock (TREE_KINDS)
export function treeGeometry(kind, low) {
  const mb = makeMB(1024);
  mb.frame(0, 0, 0, 0);
  const trunk = (h, r) => {
    mb.paint('#5a4030', K.trunk);
    mb.cyl(0, -0.4, 0, r, h, r * 0.6, low ? 4 : 6, { top: false });
  };
  if (kind === 0) {
    trunk(4, 0.28);
    const tiers = low ? 2 : 5;
    for (let k = 0; k < tiers; k++) {
      const t = k / tiers;
      mb.paint(k % 2 ? '#2f4a2a' : '#34522c', K.leaf);
      mb.cyl(0, 2 + t * 11, 0, 3.1 * (1 - t * 0.75), 2 + t * 11 + (low ? 7 : 4.2), 0.05, low ? 5 : 8, { top: false });
      if (!low) mb.cyl(0, 2 + t * 11, 0, 3.1 * (1 - t * 0.75), 2 + t * 11 - 0.4, 0.3, 8, { top: false });
    }
  } else if (kind === 1) {
    trunk(7, 0.25);
    mb.paint('#3d5a34', K.leaf);
    if (low) mb.ball(0, 8.2, 0, 3.2, 1.8, 3.2, 5);
    else {
      mb.ball(0, 8.3, 0, 2.8, 1.5, 2.8, 7);
      mb.paint('#46663a', K.leaf);
      mb.ball(1.8, 7.2, 0.6, 1.8, 1.0, 1.8, 6);
      mb.ball(-1.5, 7.6, -1.1, 1.7, 1.0, 1.7, 6);
    }
  } else if (kind === 2 || kind === 3 || kind === 5) {
    trunk(3.2, 0.24);
    const c = kind === 3 ? ['#f2b8cc', '#f7c8d8'] : kind === 5 ? ['#c8442a', '#e0702a'] : ['#4f7a34', '#5e8a3c'];
    mb.paint(c[0], K.leaf);
    if (low) mb.ball(0, 4.8, 0, 3, 2.4, 3, 5);
    else {
      mb.ball(0, 4.9, 0, 2.6, 2.1, 2.6, 7);
      mb.paint(c[1], K.leaf);
      mb.ball(1.5, 4.2, 0.8, 1.7, 1.4, 1.7, 6);
      mb.ball(-1.3, 4.5, -0.9, 1.8, 1.5, 1.8, 6);
      mb.ball(0.2, 6.0, -0.4, 1.5, 1.3, 1.5, 6);
    }
  } else if (kind === 4) {
    // bamboo: a clump of tall canes with leafy tops
    const canes = low ? 3 : 9;
    for (let k = 0; k < canes; k++) {
      const a = k * 2.4;
      const r = 0.3 + (k % 3) * 0.35;
      mb.paint('#7a9a3a', K.trunk);
      mb.cyl(Math.cos(a) * r, -0.3, Math.sin(a) * r, 0.07, 9 + (k % 4), 0.05, 4, { top: false });
    }
    mb.paint('#6a9a3a', K.leaf);
    mb.ball(0, 9, 0, 1.8, 2.6, 1.8, low ? 4 : 6);
  } else {
    // a rock: a squashed lumpy ball
    mb.paint('#77736b', K.stone);
    mb.ball(0, 0.4, 0, 1.3, 0.9, 1.1, low ? 5 : 7);
  }
  return mb.geometry();
}

// ---------- Brainrot Mode figures (they stand in for the trees: same instances, local +z = the face) ----------
// tung: a Tung Tung Sahur log guy with a bat (v 1: surprised face, bat in the other hand)
// huss: a giant jogger mid-stride, running toward +z (v 0 pink top, v 1 cyan)
// xmas: a big Christmas tree (snowy tiers, glowing baubles: v 0 red + gold, v 1 blue + silver, a star)
// hall: a dead twisted tree with a glowing-eyed hollow and a hanging jack-o'-lantern (v 1: a ghost too)
// About 6 m tall (Christmas trees ~11 m, dead trees ~8 m) × the tree's scale; low = the far version.
export function figureGeometry(theme, v, low) {
  const mb = makeMB(2048);
  mb.frame(0, 0, 0, 0);
  const seg = low ? 5 : 9;
  const P = K.plain;
  const limb = (a, b, r, col) => {
    mb.paint(col, P);
    mb.beam(a, b, r);
  };
  if (theme === 'xmas') return xmasGeometry(mb, v, low);
  if (theme === 'hall') return spookyGeometry(mb, v, low, limb);
  // the far version: a handful of shapes (as cheap as a far tree)
  if (low && theme === 'tung') {
    mb.paint('#b07a45', K.wood);
    mb.cyl(0, 2.0, 0, 0.85, 5.8, 0.85, 5);
    mb.paint('#d9a85a', K.wood);
    mb.beam([v ? -1.15 : 1.15, 3.1, 1.1], [v ? -1.28 : 1.28, 5.7, 0.35], 0.14);
    for (const sx of [-1, 1]) limb([sx * 0.22, 2.1, 0], [sx * 0.24, -0.3, 0.03], 0.11, '#a8703e');
    return mb.geometry();
  }
  if (low) {
    const skin = v ? '#c98a5e' : '#e8b088';
    limb([0.2, 3.0, 0], [0.16, -0.3, 0.1], 0.15, skin);
    limb([-0.2, 3.0, 0], [-0.2, 2.2, -1.5], 0.15, skin);
    limb([0.55, 4.45, 0.1], [0.6, 3.9, 0.9], 0.13, skin);
    limb([-0.55, 4.45, 0.1], [-0.65, 3.5, -0.4], 0.13, skin);
    mb.paint(v ? '#2ad8ff' : '#ff3d9a', P);
    mb.cyl(0, 2.7, 0.06, 0.45, 4.55, 0.47, 4);
    mb.paint(skin, P);
    mb.box(0, 4.7, 0.2, 0.8, 5.6, 0.8);
    return mb.geometry();
  }
  if (theme === 'tung') {
    const flip = v ? -1 : 1;
    const R = 0.85;
    mb.paint('#b07a45', K.wood);
    mb.cyl(0, 2.0, 0, R * 0.92, 2.3, R, seg, { top: false });
    mb.cyl(0, 2.3, 0, R, 5.6, R * 0.98, seg, { top: false });
    mb.paint('#e8c896', P);
    mb.cyl(0, 5.6, 0, R * 0.98, 5.82, R * 0.8, seg);
    if (!low) {
      mb.paint('#c49a64', P);
      mb.cyl(0, 5.82, 0, 0.45, 5.84, 0.45, seg);
      // the face: white eyes + pupils, angry (v 1: raised) brows, a mouth
      const ez = R + 0.02;
      for (const sx of [-1, 1]) {
        mb.paint('#f4f0e6', P);
        mb.box(sx * 0.3, 4.55, ez, 0.36, 4.95, 0.04);
        mb.paint('#121010', P);
        mb.box(sx * 0.27, 4.6, ez + 0.03, 0.17, 4.82, 0.04);
        mb.paint('#5a3a20', P);
        const by = v ? 5.12 : 5.04;
        mb.beam([sx * 0.12, by + (v ? 0.08 : -0.08), ez + 0.03], [sx * 0.5, by + (v ? -0.08 : 0.08), ez + 0.03], 0.05);
      }
      mb.paint('#3a1810', P);
      if (v) mb.box(0, 3.9, ez, 0.26, 4.2, 0.04);
      else mb.box(0, 4.0, ez, 0.5, 4.1, 0.04);
    }
    // arms: the bat arm comes up in front, the other hangs down
    const b = '#a8703e';
    limb([flip * 0.8, 3.8, 0], [flip * 1.3, 3.05, 0.5], 0.1, b);
    limb([flip * 1.3, 3.05, 0.5], [flip * 1.15, 3.4, 1.15], 0.09, b);
    limb([-flip * 0.8, 3.8, 0], [-flip * 1.25, 2.95, 0.12], 0.1, b);
    limb([-flip * 1.25, 2.95, 0.12], [-flip * 1.32, 2.2, 0.15], 0.09, b);
    // the bat over the shoulder
    mb.paint('#d9a85a', K.wood);
    const ba = [flip * 1.15, 3.1, 1.1];
    const bb = [flip * 1.28, 5.7, 0.35];
    mb.beam(ba, [(ba[0] + bb[0]) / 2, (ba[1] + bb[1]) / 2, (ba[2] + bb[2]) / 2], 0.07);
    mb.beam([(ba[0] + bb[0]) / 2, (ba[1] + bb[1]) / 2, (ba[2] + bb[2]) / 2], bb, 0.16);
    // stick legs + feet
    for (const sx of [-1, 1]) {
      limb([sx * 0.22, 2.1, 0], [sx * 0.24, 0.12, 0.03], 0.09, b);
      mb.paint('#5a3a20', P);
      mb.box(sx * 0.24, -0.3, 0.08, 0.24, 0.14, 0.38);
    }
  } else {
    const skin = v ? '#c98a5e' : '#e8b088';
    const shirt = v ? '#2ad8ff' : '#ff3d9a';
    // legs: hips 3 m up, the front foot planted, the back one kicked up behind
    limb([0.2, 3.0, 0], [0.18, 2.05, 0.35], 0.16, skin);
    limb([0.18, 2.05, 0.35], [0.16, 0.18, 0.0], 0.12, skin);
    limb([-0.2, 3.0, 0], [-0.2, 2.3, -0.65], 0.16, skin);
    limb([-0.2, 2.3, -0.65], [-0.18, 2.25, -1.55], 0.12, skin);
    mb.paint('#f4f4f8', P);
    mb.box(0.16, -0.3, 0.08, 0.28, 0.2, 0.5);
    mb.box(-0.18, 2.05, -1.7, 0.28, 2.45, 0.28);
    // shorts + tank top + bib
    mb.paint('#1c1e52', P);
    mb.box(0, 2.65, 0, 0.9, 3.25, 0.62);
    mb.paint(shirt, P);
    mb.cyl(0, 3.2, 0.06, 0.42, 4.55, 0.47, seg);
    if (!low) {
      mb.paint('#ffffff', P);
      mb.box(0, 3.65, 0.48, 0.42, 4.05, 0.03);
    }
    // arms pumping: one forward + up, one back
    limb([0.52, 4.45, 0.1], [0.68, 3.8, 0.6], 0.12, skin);
    limb([0.68, 3.8, 0.6], [0.55, 4.35, 1.05], 0.1, skin);
    limb([-0.52, 4.45, 0.1], [-0.68, 3.75, -0.45], 0.12, skin);
    limb([-0.68, 3.75, -0.45], [-0.6, 3.35, -0.05], 0.1, skin);
    // head: headband, hair, cheeks, an open "huss" mouth
    mb.paint(skin, P);
    mb.ball(0, 5.15, 0.2, 0.48, 0.5, 0.48, low ? 5 : 8);
    mb.paint('#ff2a3a', P);
    mb.cyl(0, 5.28, 0.2, 0.5, 5.42, 0.5, seg, { top: false });
    mb.paint('#2a1a10', P);
    mb.ball(0, 5.48, 0.12, 0.44, 0.24, 0.44, low ? 4 : 6);
    if (!low) {
      for (const sx of [-1, 1]) {
        mb.paint('#f08a6a', P);
        mb.ball(sx * 0.28, 5.02, 0.55, 0.16, 0.14, 0.12, 5);
        mb.paint('#1a0c06', P);
        mb.box(sx * 0.17, 5.2, 0.66, 0.16, 5.24, 0.03);
      }
      mb.paint('#3a0a08', P);
      mb.box(0, 4.85, 0.67, 0.2, 5.05, 0.03);
      // sweat drops flying off
      mb.paint('#9fe8ff', K.lamp);
      for (const [x, y, z, r] of [[0.45, 5.75, -0.35, 0.09], [-0.5, 5.6, -0.5, 0.08], [0.12, 5.95, -0.65, 0.07]]) mb.ball(x, y, z, r, r * 1.5, r, 4);
    }
  }
  return mb.geometry();
}

function xmasGeometry(mb, v, low) {
  const seg = low ? 5 : 10;
  mb.paint('#5a3a22', K.trunk);
  mb.cyl(0, -0.4, 0, 0.32, 2.4, 0.26, low ? 4 : 6, { top: false });
  const tiers = low ? [[3.4, 1.8, 7.5], [2.1, 5.8, 11.2]] : [[3.4, 1.8, 5.6], [2.8, 3.9, 7.4], [2.15, 5.8, 9.2], [1.45, 7.6, 11.2]];
  for (const [r, y0, y1] of tiers) {
    mb.paint('#1d5a32', K.leaf);
    mb.cyl(0, y0, 0, r, y1, 0.05, seg, { top: false });
    if (!low) {
      // snow on each tier's lower edge + the underside
      mb.paint('#e8eef8', K.plain);
      mb.cyl(0, y0 - 0.02, 0, r * 1.02, y0 + 0.4, r * 0.9, seg, { top: false });

    }
  }
  if (low) return mb.geometry();
  const cols = v ? ['#3a7bff', '#e8eef8', '#7ad7ff'] : ['#ff2a2a', '#ffcc3a', '#ff2a2a'];
  let k = 0;
  for (const [r, y0, y1] of tiers) {
    const n = Math.round(r * 1.8);
    for (let j = 0; j < n; j++, k++) {
      const a = (j / n) * Math.PI * 2 + k * 0.9;
      const t = 0.25 + ((k * 0.37) % 0.5);
      const rr = r * (1 - t) + 0.12;
      mb.paint(cols[k % 3], K.lamp);
      const by = y0 + t * (y1 - y0);
      mb.box(Math.sin(a) * rr, by - 0.2, Math.cos(a) * rr, 0.36, by + 0.2, 0.36);
    }
  }
  mb.paint('#ffd23f', K.lamp);
  mb.ball(0, 11.5, 0, 0.35, 0.6, 0.35, 4);
  return mb.geometry();
}
function spookyGeometry(mb, v, low, limb) {
  const bark = '#3a2e2a';
  const twig = '#2a201e';
  const flip = v ? -1 : 1;
  const t = [[0, -0.4, 0], [0.1, 2.4, 0], [-0.22, 4.3, 0.08], [0.14, 6.2, -0.1], [-0.08, 7.8, 0]];
  const tr = [0.42, 0.34, 0.26, 0.18, 0.08];
  for (let i = 0; i < t.length - 1; i++) {
    if (low && i === 2) break;
    limb(t[i], t[i + 1], tr[i], i < 2 ? bark : twig);
  }
  const br = [
    [[-0.15, 4.0, 0.06], [flip * 1.7, 5.0, 0.5], [flip * 2.9, 6.2, 0.9]],
    [[0, 4.8, 0], [-flip * 1.6, 5.6, -0.4], [-flip * 2.7, 5.4, -1.0]],
    [[0.08, 5.9, -0.08], [flip * 1.1, 7.0, -0.9], [flip * 1.5, 8.4, -1.6]],
    [[0.06, 6.3, -0.1], [-flip * 0.9, 7.4, 0.7], [-flip * 1.8, 8.5, 1.0]],
  ];
  for (const [a, b, c] of low ? br.slice(0, 2) : br) {
    limb(a, low ? c : b, 0.16, bark);
    if (low) continue;
    limb(b, c, 0.09, twig);
    if (!low) limb(b, [b[0] * 1.2, b[1] + 1.0, b[2] + 0.6], 0.05, twig);
  }
  // the jack-o'-lantern hanging off the first branch (glows)
  const hx = flip * 2.2;
  const hy = 5.5;
  const hz = 0.7;
  if (!low) limb([hx, hy + 0.4, hz], [hx, hy - 0.4, hz], 0.025, twig);
  mb.paint('#e06a14', K.lamp);
  if (low) {
    mb.box(hx, hy - 1.2, hz, 0.85, hy - 0.5, 0.85);
    return mb.geometry();
  }
  mb.ball(hx, hy - 0.85, hz, 0.48, 0.38, 0.48, 7);
  mb.paint('#4a3a18', K.plain);
  mb.box(hx, hy - 0.5, hz, 0.1, hy - 0.35, 0.1);
  // the hollow + glowing eyes
  mb.paint('#0a0606', K.plain);
  mb.box(-0.1, 3.4, 0.36, 0.36, 4.0, 0.04);
  mb.paint('#fff23a', K.lamp);
  for (const sx of [-1, 1]) mb.box(-0.1 + sx * 0.08, 3.72, 0.39, 0.06, 3.8, 0.02);
  if (v) {
    // a ghost hanging off the other branch
    const gx = -flip * 1.9;
    limb([gx, 5.8, -0.65], [gx, 5.4, -0.65], 0.025, twig);
    mb.paint('#e4ecff', K.lamp);
    mb.cyl(gx, 3.9, -0.65, 0.6, 5.1, 0.25, 8, { top: false });
    mb.ball(gx, 5.15, -0.65, 0.4, 0.4, 0.4, 6);
    mb.paint('#101014', K.plain);
    for (const sx of [-1, 1]) mb.box(gx + sx * 0.14, 5.12, -0.26, 0.09, 5.26, 0.03);
  }
  return mb.geometry();
}
