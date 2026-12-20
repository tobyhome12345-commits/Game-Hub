// =============================================================
//  GEO — a tiny mesh builder for the city (compact vertices)
// =============================================================
//  Every vertex carries:
//   position (float ×3), normal (int8 ×3), aCol (sRGB bytes rgb +
//   a = wetness/gloss), aUv (float ×2, usually metres along a wall /
//   up it), aS (bytes: style, seed, emissive ×16, pattern).
//  The world shader (worldMat.js) turns style + uv into windows,
//  shop fronts, paving, asphalt… so the geometry stays simple.
// =============================================================

import { BufferGeometry, BufferAttribute } from 'three';

export const ST = {
  plain: 0,
  glass: 1,
  apart: 2,
  office: 3,
  shop: 4,
  ware: 5,
  roof: 6,
  pavers: 7,
  asphalt: 8,
  paint: 9,
  neon: 10,
  sign: 11,
  grass: 12,
  water: 13,
  box: 14, // shipping container
  curb: 15,
  awning: 16,
  leaf: 17, // tree crowns (soft light)
  metal: 18,
  figure: 19, // carved + painted figures (Tung Tung Town): their own colours in every look
};

// '#rrggbb' | 0xrrggbb | [r, g, b] (0–255, sRGB) → [r, g, b] bytes
export function rgb(c) {
  if (Array.isArray(c)) return c;
  if (typeof c === 'number') return [(c >> 16) & 255, (c >> 8) & 255, c & 255];
  return rgb(parseInt(String(c).replace('#', ''), 16));
}

export function makeBuilder(cap = 4096) {
  let n = 0; // vertices
  let ni = 0; // indices
  let pos = new Float32Array(cap * 3);
  let nor = new Int8Array(cap * 3);
  let col = new Uint8Array(cap * 4);
  let uv = new Float32Array(cap * 2);
  let s = new Uint8Array(cap * 4);
  let idx = new Uint32Array(cap * 2);
  function grow(v, i) {
    if (n + v > pos.length / 3) {
      const c = Math.max(pos.length / 3 * 2, n + v);
      const g = (A, k) => {
        const B = new A.constructor(c * k);
        B.set(A);
        return B;
      };
      pos = g(pos, 3);
      nor = g(nor, 3);
      col = g(col, 4);
      uv = g(uv, 2);
      s = g(s, 4);
    }
    if (ni + i > idx.length) {
      const B = new Uint32Array(Math.max(idx.length * 2, ni + i));
      B.set(idx);
      idx = B;
    }
  }
  // one vertex
  function vert(x, y, z, nx, ny, nz, o, u, v) {
    const k = n++;
    pos[k * 3] = x;
    pos[k * 3 + 1] = y;
    pos[k * 3 + 2] = z;
    nor[k * 3] = Math.round(nx * 127);
    nor[k * 3 + 1] = Math.round(ny * 127);
    nor[k * 3 + 2] = Math.round(nz * 127);
    const c = o.c;
    col[k * 4] = c[0];
    col[k * 4 + 1] = c[1];
    col[k * 4 + 2] = c[2];
    col[k * 4 + 3] = o.a ?? 0;
    uv[k * 2] = u;
    uv[k * 2 + 1] = v;
    s[k * 4] = o.st || 0;
    s[k * 4 + 1] = o.seed ?? 0;
    s[k * 4 + 2] = Math.min(255, Math.round((o.em || 0) * 16));
    s[k * 4 + 3] = o.pat || 0;
    return k;
  }
  // a quad a → b → c → d (counter-clockwise seen from the front), uvs per corner
  function quad(a, b, c, d, o, uvs) {
    grow(4, 6);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const U = uvs || DEF_UV;
    const i0 = vert(a[0], a[1], a[2], nx, ny, nz, o, U[0][0], U[0][1]);
    vert(b[0], b[1], b[2], nx, ny, nz, o, U[1][0], U[1][1]);
    vert(c[0], c[1], c[2], nx, ny, nz, o, U[2][0], U[2][1]);
    vert(d[0], d[1], d[2], nx, ny, nz, o, U[3][0], U[3][1]);
    idx[ni++] = i0;
    idx[ni++] = i0 + 1;
    idx[ni++] = i0 + 2;
    idx[ni++] = i0;
    idx[ni++] = i0 + 2;
    idx[ni++] = i0 + 3;
  }
  // an upright box: centre (x, z), half sizes, y0 → y1, turned by rot (same sense as the track)
  // face(i) → options for side i (0 = +z face, 1 = +x, 2 = -z, 3 = -x) or 'top' / 'bottom'
  // side uvs: u = metres along the face (+ uOff), v = height y (metres)
  function box(x, z, hx, hz, y0, y1, rot, face, uOff = 0) {
    const ux = Math.cos(rot), uz = -Math.sin(rot);
    const vx = Math.sin(rot), vz = Math.cos(rot);
    const P = (a, b, y) => [x + ux * hx * a + vx * hz * b, y, z + uz * hx * a + vz * hz * b];
    const sides = [
      [[-1, 1], [1, 1], 2 * hx],
      [[1, 1], [1, -1], 2 * hz],
      [[1, -1], [-1, -1], 2 * hx],
      [[-1, -1], [-1, 1], 2 * hz],
    ];
    let u = uOff;
    sides.forEach(([[a0, b0], [a1, b1], len], i) => {
      const o = face(i);
      if (o) quad(P(a0, b0, y0), P(a1, b1, y0), P(a1, b1, y1), P(a0, b0, y1), o, [[u, y0], [u + len, y0], [u + len, y1], [u, y1]]);
      u += len;
    });
    const top = face('top');
    if (top) quad(P(-1, 1, y1), P(1, 1, y1), P(1, -1, y1), P(-1, -1, y1), top, [[x - hx, z + hz], [x + hx, z + hz], [x + hx, z - hz], [x - hx, z - hz]]);
    const bot = face('bottom');
    if (bot) quad(P(-1, -1, y0), P(1, -1, y0), P(1, 1, y0), P(-1, 1, y0), bot);
  }
  // a flat strip on the ground from (x0, z0) to (x1, z1), w wide (faces up); u = metres along, v = across (0–w)
  function strip(x0, z0, x1, z1, w, y, o) {
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const nx = (-(z1 - z0) / len) * (w / 2);
    const nz = ((x1 - x0) / len) * (w / 2);
    quad([x0 + nx, y, z0 + nz], [x1 + nx, y, z1 + nz], [x1 - nx, y, z1 - nz], [x0 - nx, y, z0 - nz], o, [[0, w], [len, w], [len, 0], [0, 0]]);
  }
  // upright cylinder wall (outward faces); u = metres round, v = y
  function ring(x, z, r, y0, y1, o, segs = 24, inward = false) {
    const C = 2 * Math.PI * r;
    for (let k = 0; k < segs; k++) {
      const a0 = (k / segs) * Math.PI * 2;
      const a1 = ((k + 1) / segs) * Math.PI * 2;
      const p0 = [x + Math.sin(a0) * r, z + Math.cos(a0) * r];
      const p1 = [x + Math.sin(a1) * r, z + Math.cos(a1) * r];
      const u0 = (k / segs) * C;
      const u1 = ((k + 1) / segs) * C;
      if (inward) quad([p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], o, [[u1, y0], [u0, y0], [u0, y1], [u1, y1]]);
      else quad([p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], o, [[u0, y0], [u1, y0], [u1, y1], [u0, y1]]);
    }
  }
  // flat disc (faces up), uvs = world xz
  function disc(x, z, r, y, o, segs = 24, r0 = 0) {
    for (let k = 0; k < segs; k++) {
      const a0 = (k / segs) * Math.PI * 2;
      const a1 = ((k + 1) / segs) * Math.PI * 2;
      const P = (a, rr) => [x + Math.sin(a) * rr, y, z + Math.cos(a) * rr];
      const A = P(a0, r0 || 0.0001), B = P(a1, r0 || 0.0001), C2 = P(a1, r), D = P(a0, r);
      quad(A, D, C2, B, o, [[A[0], A[2]], [D[0], D[2]], [C2[0], C2[2]], [B[0], B[2]]]);
    }
  }
  // add a three.js geometry (positions + normals), moved by fn(x, y, z) → [x, y, z] and coloured by o (or perVert(i, p) → o)
  function addGeometry(g, o, move = null, perVert = null) {
    const P = g.attributes.position;
    const Nn = g.attributes.normal;
    const I = g.index;
    const count = I ? I.count : P.count;
    grow(P.count, count);
    const base = n;
    for (let i = 0; i < P.count; i++) {
      let p = [P.getX(i), P.getY(i), P.getZ(i)];
      let nn = Nn ? [Nn.getX(i), Nn.getY(i), Nn.getZ(i)] : [0, 1, 0];
      if (move) {
        const q = move(p, nn);
        p = q[0];
        nn = q[1];
      }
      const oo = perVert ? perVert(i, p) : o;
      vert(p[0], p[1], p[2], nn[0], nn[1], nn[2], oo, p[0] + p[2], p[1]);
    }
    for (let k = 0; k < count; k++) idx[ni++] = base + (I ? I.getX(k) : k);
  }
  function geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos.slice(0, n * 3), 3));
    g.setAttribute('normal', new BufferAttribute(nor.slice(0, n * 3), 3, true));
    g.setAttribute('aCol', new BufferAttribute(col.slice(0, n * 4), 4, true));
    g.setAttribute('aUv', new BufferAttribute(uv.slice(0, n * 2), 2));
    g.setAttribute('aS', new BufferAttribute(s.slice(0, n * 4), 4, false));
    g.setIndex(new BufferAttribute(idx.slice(0, ni), 1));
    g.computeBoundingSphere();
    return g;
  }
  return {
    quad,
    box,
    strip,
    ring,
    disc,
    addGeometry,
    geometry,
    get count() {
      return n;
    },
    get tris() {
      return ni / 3;
    },
  };
}
const DEF_UV = [[0, 0], [1, 0], [1, 1], [0, 1]];

// options helper: o(style, colour, extra)
export function O(st, c, extra) {
  return { st, c: rgb(c), ...extra };
}
