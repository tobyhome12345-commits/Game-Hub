// =============================================================
//  MESHER — builds big merged meshes out of boxes, quads and tubes
// =============================================================
//  Everything in the Hold is made by code. A Mesher collects
//  triangles (position, normal, vertex colour, world-planar UVs) and
//  turns them into ONE BufferGeometry, so a whole level of stuff
//  costs one draw call. Faces always wind the right way: you pass the
//  way a face should point and it sorts itself out.
// =============================================================

import { BufferGeometry, Float32BufferAttribute, Color } from 'three';

const tmp = new Color();

// '#hex' → linear [r, g, b] (Color converts sRGB → linear for us)
export function rgb(hex) {
  tmp.set(hex);
  return [tmp.r, tmp.g, tmp.b];
}

export const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
export const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

export class Mesher {
  constructor(uvScale = 2, seed = 1) {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.uv = [];
    this.s = 1 / uvScale;
    this.seed = seed;
  }

  rand() {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }

  // a colour with a little random dirt per face
  grime(c, amt = 0.12) {
    const k = 1 - amt / 2 + this.rand() * amt;
    return shade(c, k);
  }

  tri(a, b, c, n, col, smooth) {
    // make sure the triangle faces along n
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * n[0] + cy * n[1] + cz * n[2] < 0) {
      const t = b;
      b = c;
      c = t;
      if (smooth) {
        const s = smooth[1];
        smooth = [smooth[0], smooth[2], s];
      }
    }
    const ns = smooth || [n, n, n];
    const an = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
    for (let i = 0; i < 3; i++) {
      const p = i === 0 ? a : i === 1 ? b : c;
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(ns[i][0], ns[i][1], ns[i][2]);
      this.col.push(col[0], col[1], col[2]);
      // world-planar UVs: pick the plane the face mostly lies in
      if (ay >= an && ay >= az) this.uv.push(p[0] * this.s, p[2] * this.s);
      else if (an >= az) this.uv.push(p[2] * this.s, p[1] * this.s);
      else this.uv.push(p[0] * this.s, p[1] * this.s);
    }
  }

  // a, b, c, d go round the edge; n = the way the face looks
  quad(a, b, c, d, n, col) {
    if (!n) {
      const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2];
      const vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2];
      n = norm([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]);
    }
    this.tri(a, b, c, n, col);
    this.tri(a, c, d, n, col);
  }

  // a quad with its own normal per corner (curved surfaces)
  quadSmooth(a, b, c, d, na, nb, nc, nd, col) {
    const n = norm([na[0] + nb[0] + nc[0] + nd[0], na[1] + nb[1] + nc[1] + nd[1], na[2] + nb[2] + nc[2] + nd[2]]);
    this.tri(a, b, c, n, col, [na, nb, nc]);
    this.tri(a, c, d, n, col, [na, nc, nd]);
  }

  // axis-aligned box. skip = { top, bottom, px, nx, pz, nz } to leave faces out
  box(x0, x1, y0, y1, z0, z1, col, skip = {}, amt = 0.1) {
    const c = () => (amt ? this.grime(col, amt) : col);
    if (!skip.top) this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], c());
    if (!skip.bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], c());
    if (!skip.px) this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0], c());
    if (!skip.nx) this.quad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [-1, 0, 0], c());
    if (!skip.pz) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], c());
    if (!skip.nz) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], c());
  }

  // a box turned round the y axis: centre (cx, cz), along angle `ang`
  // hl = half length along (cos ang, sin ang), hw = half width across
  ybox(cx, cz, y0, y1, ang, hl, hw, col, amt = 0.1) {
    const ux = Math.cos(ang), uz = Math.sin(ang);
    const vx = -uz, vz = ux;
    const P = (a, b, y) => [cx + ux * a + vx * b, y, cz + uz * a + vz * b];
    const c = () => (amt ? this.grime(col, amt) : col);
    const A = [-hl, -hw], B = [hl, -hw], C = [hl, hw], D = [-hl, hw];
    this.quad(P(...A, y1), P(...B, y1), P(...C, y1), P(...D, y1), [0, 1, 0], c());
    this.quad(P(...A, y0), P(...B, y0), P(...C, y0), P(...D, y0), [0, -1, 0], c());
    this.quad(P(...B, y0), P(...C, y0), P(...C, y1), P(...B, y1), [ux, 0, uz], c());
    this.quad(P(...A, y0), P(...D, y0), P(...D, y1), P(...A, y1), [-ux, 0, -uz], c());
    this.quad(P(...C, y0), P(...D, y0), P(...D, y1), P(...C, y1), [vx, 0, vz], c());
    this.quad(P(...A, y0), P(...B, y0), P(...B, y1), P(...A, y1), [-vx, 0, -vz], c());
  }

  // vertical cylinder (inside = faces point in, for the shaft wall)
  cyl(x, z, y0, y1, r, seg, col, { inside = false, caps = true, a0 = 0, a1 = Math.PI * 2 } = {}) {
    const full = a1 - a0 >= Math.PI * 2 - 1e-6;
    for (let i = 0; i < seg; i++) {
      const t0 = a0 + ((a1 - a0) * i) / seg, t1 = a0 + ((a1 - a0) * (i + 1)) / seg;
      const c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
      const sg = inside ? -1 : 1;
      const n0 = [c0 * sg, 0, s0 * sg], n1 = [c1 * sg, 0, s1 * sg];
      this.quadSmooth([x + c0 * r, y0, z + s0 * r], [x + c1 * r, y0, z + s1 * r], [x + c1 * r, y1, z + s1 * r], [x + c0 * r, y1, z + s0 * r], n0, n1, n1, n0, col);
      if (caps && !inside) {
        this.tri([x, y1, z], [x + c0 * r, y1, z + s0 * r], [x + c1 * r, y1, z + s1 * r], [0, 1, 0], col);
        this.tri([x, y0, z], [x + c0 * r, y0, z + s0 * r], [x + c1 * r, y0, z + s1 * r], [0, -1, 0], col);
      }
    }
    void full;
  }

  // a round tube along a list of points
  tube(pts, r, seg, col) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const d = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      // two directions across the tube
      let u = Math.abs(d[1]) < 0.9 ? cross(d, [0, 1, 0]) : cross(d, [1, 0, 0]);
      u = norm(u);
      const v = cross(u, d);
      for (let j = 0; j < seg; j++) {
        const t0 = (j / seg) * Math.PI * 2, t1 = ((j + 1) / seg) * Math.PI * 2;
        const n0 = add(scale(u, Math.cos(t0)), scale(v, Math.sin(t0)));
        const n1 = add(scale(u, Math.cos(t1)), scale(v, Math.sin(t1)));
        this.quadSmooth(add(a, scale(n0, r)), add(a, scale(n1, r)), add(b, scale(n1, r)), add(b, scale(n0, r)), n0, n1, n1, n0, col);
      }
    }
  }

  // a flat disc facing up (or down)
  disc(x, y, z, r, seg, col, up = true) {
    for (let i = 0; i < seg; i++) {
      const t0 = (i / seg) * Math.PI * 2, t1 = ((i + 1) / seg) * Math.PI * 2;
      this.tri([x, y, z], [x + Math.cos(t0) * r, y, z + Math.sin(t0) * r], [x + Math.cos(t1) * r, y, z + Math.sin(t1) * r], [0, up ? 1 : -1, 0], col);
    }
  }

  get empty() {
    return this.pos.length === 0;
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

export function norm(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
