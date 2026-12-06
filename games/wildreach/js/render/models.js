// =============================================================
//  MODELS — trees, bushes, rocks and other nature, built by code
// =============================================================
//  Every model is one BufferGeometry with vertex colours. Colours
//  include fake "ambient occlusion": the inside and underside of a
//  bush or tree crown is darker, the sunny top is lighter, which
//  makes simple shapes look much more solid and real.
//  `lod` = 0 (close, detailed) / 1 (middle) / 2 (far, very simple).
// =============================================================

import {
  BufferGeometry, Float32BufferAttribute, CylinderGeometry, IcosahedronGeometry, ConeGeometry, SphereGeometry, OctahedronGeometry, Color, Vector3, Matrix4,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { simplex2, hash2, n3 } from '../core/noise.js';

const C = (hex) => new Color(hex); // already linear
const tmp = new Color();

// make non-indexed + paint with fn(p, n, out) -> out (a Color)
function paint(geo, fn) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  const P = g.attributes.position;
  const N = g.attributes.normal;
  const col = new Float32Array(P.count * 3);
  const p = new Vector3();
  const n = new Vector3();
  for (let i = 0; i < P.count; i++) {
    p.fromBufferAttribute(P, i);
    n.fromBufferAttribute(N, i);
    fn(p, n, tmp, i);
    col[i * 3] = tmp.r;
    col[i * 3 + 1] = tmp.g;
    col[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  // leafy crowns: bend the normals so they point out from the crown's middle,
  // which lights it like one soft, round, fluffy shape instead of hard facets
  if (fn.puff) {
    const [cx, cy, cz, k] = fn.puff;
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i);
      n.fromBufferAttribute(N, i);
      p.set(p.x - cx, p.y - cy, p.z - cz).normalize();
      n.lerp(p, k).normalize();
      N.setXYZ(i, n.x, n.y, n.z);
    }
  }
  return g;
}
const solid = (hex, jitter = 0.08, seed = 1) => {
  const c = C(hex);
  return (p, n, out, i) => out.copy(c).multiplyScalar(1 + (hash2(i, seed, 3) - 0.5) * jitter * 2);
};

// a lumpy blob (bush, tree crown): an icosphere pushed in and out by noise
function blob(r, detail, lump, seed, sx = 1, sy = 1, sz = 1) {
  const g = new IcosahedronGeometry(1, detail);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i);
    const y = P.getY(i);
    const z = P.getZ(i);
    const k = r * (1 + lump * n3(x * 1.7, y * 1.7, z * 1.7, seed));
    P.setXYZ(i, x * k * sx, y * k * sy, z * k * sz);
  }
  return g;
}

// leaves: darker inside + underneath, lighter on the sunny top, a little speckle
function leafPaint(base, light, dark, cx, cy, cz, R, seed) {
  const b = C(base);
  const l = C(light);
  const d = C(dark);
  const fn = (p, n, out, i) => {
    const up = Math.max(0, Math.min(1, (p.y - cy) / R * 0.6 + 0.5 + n.y * 0.25));
    const rim = Math.min(1, Math.hypot(p.x - cx, p.y - cy, p.z - cz) / R);
    out.copy(d).lerp(b, Math.min(1, rim * 1.1)).lerp(l, up * up * 0.75);
    // smooth blotches of lighter / darker leaves (by position, so no triangle speckle)
    out.multiplyScalar(0.93 + 0.14 * n3(p.x * 1.6, p.y * 1.6, p.z * 1.6, seed));
  };
  fn.puff = [cx, cy - R * 0.25, cz, 0.7];
  return fn;
}

// a tree crown (or bush) made of several lumpy clumps. Shading treats the whole crown as one
// shape (darker inside and underneath) while each clump keeps its own soft round light.
function clumps(list, det, [base, light, dark], crown, seed, squash = 0.85) {
  const [cx, cy, cz, R] = crown;
  return list.map(([x, y, z, r], i) => {
    const g = blob(r, typeof det === 'function' ? det(i) : det, 0.2, seed + i * 7, 1, squash, 1).translate(x, y, z);
    const fn = leafPaint(base, light, dark, cx, cy, cz, R, seed + i);
    fn.puff = [x * 0.5 + cx * 0.5, y - r * 0.3, z * 0.5 + cz * 0.5, 0.86];
    return paint(g, fn);
  });
}
const OAK = ['#5c983d', '#93c55e', '#2b5420'];
const BIRCH = ['#8bbb4a', '#c2e27e', '#4b7629'];
const BUSH = ['#4f8a36', '#86bb56', '#22451b'];

function barkPaint(base, dark, seed) {
  const b = C(base);
  const d = C(dark);
  return (p, n, out, i) => {
    const streak = 0.5 + 0.5 * Math.sin(Math.atan2(p.x, p.z) * 7 + p.y * 1.3 + seed);
    out.copy(b).lerp(d, streak * 0.5 + (p.y < 0.4 ? 0.3 : 0));
    out.multiplyScalar(0.9 + 0.2 * hash2(i, seed, 2));
  };
}

// ---------------------------------------------------------------
//  TREES
// ---------------------------------------------------------------
// a trunk that tapers, with a flared root base
function trunk(r0, r1, h, seg, seed, flare = 1.5) {
  const g = new CylinderGeometry(r1, r0, h, seg, Math.max(1, Math.round(h / 1.5))).translate(0, h / 2, 0);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const y = P.getY(i);
    const k = 1 + (flare - 1) * Math.max(0, 1 - y / 0.6) + 0.06 * simplex2(P.getX(i) * 5, y * 2, seed);
    P.setX(i, P.getX(i) * k);
    P.setZ(i, P.getZ(i) * k);
  }
  return g;
}
// a branch: a tapered cylinder from point a to point b
function branch(a, b, r0, r1, seg = 5) {
  const dir = new Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new CylinderGeometry(r1, r0, len, seg, 1).translate(0, len / 2, 0);
  dir.normalize();
  const up = new Vector3(0, 1, 0);
  const axis = new Vector3().crossVectors(up, dir);
  if (axis.lengthSq() > 1e-6) {
    const ang = Math.acos(Math.max(-1, Math.min(1, up.dot(dir))));
    g.applyMatrix4(new Matrix4().makeRotationAxis(axis.normalize(), ang));
  }
  return g.translate(a.x, a.y, a.z);
}

// one pine tier: a star-shaped skirt of branches that droops at the tips
function pineTier(y, R, h, points, seed) {
  const pos = [];
  const apex = [0, y + h, 0];
  const inner = [0, y + h * 0.15, 0];
  const ring = [];
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2 + seed;
    const tip = i % 2 === 0;
    const rr = R * (tip ? 1 + 0.18 * (hash2(i, seed * 13, 7) - 0.5) : 0.66);
    ring.push([Math.sin(a) * rr, y + (tip ? -0.22 * R * 0.5 : 0.05), Math.cos(a) * rr]);
  }
  for (let i = 0; i < points; i++) {
    const p0 = ring[i];
    const p1 = ring[(i + 1) % points];
    pos.push(...apex, ...p0, ...p1); // top
    pos.push(...inner, ...p1, ...p0); // underside
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  return g;
}

export function pine(lod) {
  if (lod === 2) {
    return mergeGeometries([
      paint(new ConeGeometry(2.0, 6.8, 6).translate(0, 4.0, 0), leafPaint('#2f6b3f', '#4d8f55', '#1d4a2c', 0, 3.2, 0, 3, 40)),
      paint(new CylinderGeometry(0.15, 0.22, 1.2, 4).translate(0, 0.6, 0), solid('#5b4130')),
    ]);
  }
  const tiers = lod === 0 ? 6 : 4;
  const pts = lod === 0 ? 14 : 10;
  const parts = [paint(trunk(0.24, 0.06, 7.6, lod === 0 ? 7 : 5, 3, 1.45), barkPaint('#6a4a35', '#3e2a1e', 1))];
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1);
    const y = 1.5 + f * 5.2;
    const R = 2.35 * (1 - f * 0.78);
    const h = 1.5 + (1 - f) * 0.5;
    parts.push(paint(pineTier(y, R, h, pts, t + 1), leafPaint('#2f6d40', '#58975c', '#16402a', 0, y + h * 0.3, 0, R, 10 + t)));
  }
  parts.push(paint(new ConeGeometry(0.45, 1.4, 6).translate(0, 7.8, 0), leafPaint('#3a7d4a', '#64a463', '#22503a', 0, 7.4, 0, 1, 30)));
  return mergeGeometries(parts);
}

export function oak(lod) {
  if (lod === 2) {
    return mergeGeometries([
      ...clumps([[0, 4.7, 0, 2.2], [0.9, 4.2, 0.6, 1.5], [-0.9, 4.4, -0.5, 1.5]], 0, OAK, [0, 4.6, 0, 2.6], 50),
      paint(new CylinderGeometry(0.2, 0.3, 3.2, 4).translate(0, 1.6, 0), solid('#6a4a33')),
    ]);
  }
  const parts = [paint(trunk(0.34, 0.2, 3.6, lod === 0 ? 8 : 6, 4, 1.5), barkPaint('#6f5039', '#40291c', 2))];
  const V = (x, y, z) => new Vector3(x, y, z);
  if (lod === 0) {
    // big boughs reaching into the crown
    for (const [a, b, r] of [
      [V(0, 2.7, 0), V(1.4, 4.1, 0.5), 0.15], [V(0, 2.9, 0), V(-1.3, 4.3, -0.6), 0.15],
      [V(0, 3.1, 0), V(0.3, 4.4, -1.3), 0.13], [V(0, 3.0, 0), V(-0.4, 4.3, 1.3), 0.13],
    ]) parts.push(paint(branch(a, b, r, r * 0.45, 5), barkPaint('#6f5039', '#40291c', 3)));
  }
  const crown = [0, 4.9, 0, 2.7];
  const list = lod === 0
    ? [[0, 5.0, 0, 1.45], [1.35, 4.55, 0.45, 1.15], [-1.25, 4.7, -0.55, 1.2], [0.3, 4.45, -1.35, 1.05], [-0.45, 4.55, 1.3, 1.1],
      [0.45, 5.85, 0.25, 1.1], [-0.65, 5.65, -0.35, 1.0], [0.95, 5.45, -0.7, 0.95], [-1.1, 5.2, 0.75, 0.9]]
    : [[0, 5.0, 0, 1.65], [1.2, 4.5, 0.5, 1.25], [-1.15, 4.65, -0.55, 1.3], [0.2, 4.5, -1.2, 1.15], [-0.3, 4.6, 1.2, 1.15]];
  parts.push(...clumps(list, lod === 0 ? 1 : (i) => (i === 0 ? 1 : 0), OAK, crown, 60));
  return mergeGeometries(parts);
}

export function birch(lod) {
  if (lod === 2) {
    return mergeGeometries([
      paint(blob(1.35, 0, 0.12, 70, 1, 1.5, 1).translate(0, 5.3, 0), leafPaint('#8fbd4c', '#bde07a', '#4f7a2c', 0, 5.3, 0, 1.8, 71)),
      paint(new CylinderGeometry(0.1, 0.15, 3.8, 4).translate(0, 1.9, 0), solid('#e9e4d8')),
    ]);
  }
  const white = C('#ece7da');
  const mark = C('#2e2b2a');
  const bark = (p, n, out, i) => {
    const m = hash2(Math.round(p.y * 4), Math.round(Math.atan2(p.x, p.z) * 2), 21);
    out.copy(m < 0.22 ? mark : white).multiplyScalar(0.9 + 0.15 * hash2(i, 9, 2));
  };
  const parts = [paint(trunk(0.16, 0.05, 6.4, lod === 0 ? 7 : 5, 5, 1.3), bark)];
  const list = [[0, 5.6, 0, 1.15], [0.7, 4.7, 0.35, 0.95], [-0.6, 4.95, -0.3, 0.95], [0.15, 6.5, 0.1, 0.8], [-0.25, 4.0, 0.5, 0.7], [0.45, 5.9, -0.5, 0.7]];
  const use = list.slice(0, lod === 0 ? 6 : 3);
  if (lod === 0) {
    for (const [x, y, z] of use) if (y < 6) parts.push(paint(branch(new Vector3(0, y - 1.3, 0), new Vector3(x * 0.8, y - 0.15, z * 0.8), 0.06, 0.03, 4), bark));
  }
  parts.push(...clumps(use, lod === 0 ? 1 : (i) => (i === 0 ? 1 : 0), BIRCH, [0, 5.3, 0, 1.9], 72, 1.25));
  return mergeGeometries(parts);
}

// ---------------------------------------------------------------
//  SCATTER (same order as SCATTER in plants.js)
// ---------------------------------------------------------------
export function bush(lod) {
  const list = lod === 0
    ? [[0, 0.5, 0, 0.62], [0.55, 0.38, 0.22, 0.48], [-0.48, 0.36, -0.28, 0.46], [0.1, 0.36, -0.55, 0.42], [-0.2, 0.42, 0.5, 0.44], [0.25, 0.78, 0.05, 0.4]]
    : lod === 1
      ? [[0, 0.48, 0, 0.7], [0.5, 0.36, 0.2, 0.5], [-0.45, 0.36, -0.25, 0.5]]
      : [[0, 0.45, 0, 0.8]];
  const parts = clumps(list, lod === 0 ? 1 : (i) => (i === 0 && lod === 1 ? 1 : 0), BUSH, [0, 0.45, 0, 0.95], 80, 0.82);
  if (lod === 0) {
    // a few berries peeking out
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4;
      const y = 0.35 + 0.45 * hash2(i, 1, 86);
      const r = 0.68 * Math.sqrt(Math.max(0.05, 1 - ((y - 0.45) / 0.65) ** 2));
      parts.push(paint(new IcosahedronGeometry(0.045, 0).translate(Math.sin(a) * r, y, Math.cos(a) * r), solid('#c2334a', 0.1, i)));
    }
  }
  return mergeGeometries(parts);
}

// fern: fronds arching out from the middle (double-sided)
export function fern(lod) {
  const pos = [];
  const fronds = lod === 0 ? 9 : 6;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + 0.3 * hash2(f, 2, 90);
    const len = 0.75 + 0.3 * hash2(f, 3, 90);
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    const px = dz;
    const pz = -dx;
    const seg = lod === 0 ? 4 : 2;
    let prev = null;
    for (let s = 0; s <= seg; s++) {
      const t = s / seg;
      const along = len * t;
      const y = 0.55 * Math.sin(t * Math.PI * 0.75) * (1 - t * 0.2);
      const w = 0.16 * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.05));
      const cx = dx * along;
      const cz = dz * along;
      const L = [cx + px * w, y - w * 0.3, cz + pz * w];
      const R = [cx - px * w, y - w * 0.3, cz - pz * w];
      const M = [cx, y + 0.02, cz];
      if (prev) {
        pos.push(...prev.M, ...prev.L, ...L, ...prev.M, ...L, ...M);
        pos.push(...prev.M, ...M, ...R, ...prev.M, ...R, ...prev.R);
      }
      prev = { L, R, M };
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  const base = C('#2f6e2e');
  const tip = C('#7fb54a');
  return paint(g, (p, n, out, i) => out.copy(base).lerp(tip, Math.min(1, Math.hypot(p.x, p.z) / 0.9)).multiplyScalar(0.9 + 0.2 * hash2(i, 4, 91)));
}

// rock: a lumpy stone, flat underneath, mossy on top (1.2 m wide, 0.8 m tall at scale 1)
export function rock(lod) {
  const g = new IcosahedronGeometry(1, lod === 0 ? 2 : lod === 1 ? 1 : 0);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i);
    let y = P.getY(i);
    const z = P.getZ(i);
    const k = 1 + 0.18 * n3(x * 1.3, y * 1.3, z * 1.3, 100) + 0.06 * n3(x * 4, y * 4, z * 4, 101);
    y = Math.max(-0.35, y); // flat bottom (sits in the ground)
    // facets: flatten the top a little so it looks like split stone
    const yy = y > 0.55 ? 0.55 + (y - 0.55) * 0.5 : y;
    P.setXYZ(i, x * 0.6 * k, (yy + 0.35) * 0.62 * k, z * 0.55 * k);
  }
  const stone = C('#8a8680');
  const dark = C('#5c5852');
  const moss = C('#5d7f35');
  return paint(g, (p, n, out, i) => {
    out.copy(dark).lerp(stone, Math.min(1, p.y / 0.5 + 0.2));
    out.multiplyScalar(0.88 + 0.24 * hash2(i, 7, 102));
    const m = Math.max(0, n.y - 0.55) * 2.2 * (0.6 + 0.4 * simplex2(p.x * 3, p.z * 3, 103));
    if (m > 0) out.lerp(moss, Math.min(0.85, m));
  });
}

export function pebbles(lod) {
  const parts = [];
  const N = lod === 0 ? 7 : 4;
  for (let i = 0; i < N; i++) {
    const a = i * 2.39;
    const r = 0.15 + 0.35 * hash2(i, 1, 110);
    const s = 0.06 + 0.07 * hash2(i, 2, 110);
    const g = new IcosahedronGeometry(s, 0).scale(1, 0.6, 1.2).rotateY(a).translate(Math.sin(a) * r, s * 0.3, Math.cos(a) * r);
    parts.push(paint(g, solid(i % 3 ? '#9a958c' : '#7f7a72', 0.1, i)));
  }
  return mergeGeometries(parts);
}

// log: 4 m long along x, mossy bark, pale cut ends
export function log(lod) {
  const seg = lod === 0 ? 9 : 6;
  const g = new CylinderGeometry(0.3, 0.34, 4, seg, lod === 0 ? 4 : 1, false).rotateZ(Math.PI / 2).translate(0, 0.3, 0);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i);
    P.setY(i, P.getY(i) + 0.04 * simplex2(x * 0.8, P.getZ(i) * 3, 120));
  }
  const bark = C('#5e4532');
  const dark = C('#3a2a1e');
  const wood = C('#c9a77c');
  const moss = C('#56802f');
  const parts = [
    paint(g, (p, n, out, i) => {
      if (Math.abs(n.x) > 0.8) return out.copy(wood).multiplyScalar(Math.abs(p.y - 0.3) + Math.abs(p.z) < 0.12 ? 0.75 : 1);
      out.copy(dark).lerp(bark, 0.5 + 0.5 * Math.sin(Math.atan2(p.y - 0.3, p.z) * 9 + p.x));
      if (n.y > 0.4) out.lerp(moss, (n.y - 0.4) * 1.3 * (0.6 + 0.4 * simplex2(p.x * 1.5, p.z * 4, 121)));
      out.multiplyScalar(0.9 + 0.2 * hash2(i, 3, 122));
    }),
  ];
  if (lod === 0) parts.push(paint(branch(new Vector3(0.6, 0.5, 0), new Vector3(0.9, 0.95, 0.2), 0.08, 0.04, 5), solid('#5e4532')));
  return mergeGeometries(parts);
}

export function stump(lod) {
  const g = trunk(0.24, 0.2, 0.5, lod === 0 ? 9 : 6, 130, 1.6);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) if (P.getY(i) > 0.49) P.setY(i, 0.46 + 0.06 * hash2(i, 1, 131));
  const bark = C('#5e4532');
  const wood = C('#c4a072');
  return paint(g, (p, n, out, i) => {
    if (n.y > 0.7) {
      const r = Math.hypot(p.x, p.z);
      return out.copy(wood).multiplyScalar(0.82 + 0.18 * Math.sin(r * 90));
    }
    out.copy(bark).multiplyScalar(0.8 + 0.3 * hash2(i, 2, 132));
  });
}

export function mushrooms(lod) {
  const parts = [];
  const N = lod === 0 ? 4 : 2;
  for (let i = 0; i < N; i++) {
    const a = i * 2.2;
    const r = i === 0 ? 0 : 0.12 + 0.08 * i;
    const s = i === 0 ? 1 : 0.6 + 0.12 * i;
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    parts.push(paint(new CylinderGeometry(0.025 * s, 0.032 * s, 0.14 * s, 5, 1, true).translate(x, 0.07 * s, z), solid('#efe7d6', 0.05, i)));
    const cap = new SphereGeometry(0.075 * s, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.7, 1).translate(x, 0.13 * s, z);
    const red = C('#c8322c');
    const dot = C('#f6efe2');
    parts.push(paint(cap, (p, n, out, k) => out.copy(hash2(k, i, 140) < 0.18 && n.y < 0.95 ? dot : red)));
  }
  return mergeGeometries(parts);
}

// reeds: tall blades + a couple of cattails (double-sided)
export function reeds(lod) {
  const pos = [];
  const N = lod === 0 ? 10 : 6;
  for (let i = 0; i < N; i++) {
    const a = i * 2.4;
    const r = 0.05 + 0.2 * hash2(i, 1, 150);
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    const h = 0.9 + 0.6 * hash2(i, 2, 150);
    const lean = 0.15 * (hash2(i, 3, 150) - 0.5);
    const w = 0.025;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    pos.push(x - w * ca, 0, z + w * sa, x + w * ca, 0, z - w * sa, x + lean, h, z + lean * 0.5);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  const base = C('#4b6e2a');
  const tip = C('#a6b45e');
  const parts = [paint(g, (p, n, out) => out.copy(base).lerp(tip, Math.min(1, p.y / 1.3)))];
  for (let i = 0; i < (lod === 0 ? 2 : 1); i++) {
    const x = i ? 0.12 : -0.05;
    parts.push(paint(new CylinderGeometry(0.008, 0.008, 1.3, 3).translate(x, 0.65, 0.05), solid('#6f7d3a')));
    parts.push(paint(new CylinderGeometry(0.035, 0.035, 0.18, 6).translate(x, 1.2, 0.05), solid('#6b4428')));
  }
  return mergeGeometries(parts);
}

// heather: a low cushion of green with purple flowers on top
export function heather(lod) {
  // a low, dark-green cushion with little purple / pink flower spikes poking out of the top
  const list = lod === 0
    ? [[0, 0.2, 0, 0.36], [0.3, 0.15, 0.12, 0.28], [-0.28, 0.14, -0.1, 0.27], [0.05, 0.14, -0.3, 0.25], [-0.08, 0.15, 0.3, 0.26]]
    : [[0, 0.18, 0, 0.42], [0.28, 0.13, 0.1, 0.3], [-0.26, 0.13, -0.12, 0.3]];
  const parts = clumps(list, 0, ['#4d7633', '#729c45', '#304f24'], [0, 0.14, 0, 0.55], 160, 0.7);
  // flower spikes: soft, fat little purple/pink columns of tiny bells (not thorns!)
  const spikes = lod === 0 ? 24 : 9;
  for (let i = 0; i < spikes; i++) {
    const a = i * 2.4 + hash2(i, 1, 163);
    const r = 0.5 * Math.sqrt(hash2(i, 2, 163));
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    const base = 0.3 * Math.sqrt(Math.max(0, 1 - (r / 0.62) ** 2));
    const h = 0.09 + 0.06 * hash2(i, 3, 163);
    const tip = C(hash2(i, 4, 163) < 0.5 ? '#a160b0' : hash2(i, 5, 163) < 0.6 ? '#c77fb8' : '#dba0cf');
    const deep = tip.clone().multiplyScalar(0.6);
    const head = (lod === 0 ? new IcosahedronGeometry(1, 0) : new OctahedronGeometry(1, 0)).scale(0.045, h, 0.045).rotateY(a).translate(x, base + h * 0.6, z);
    parts.push(paint(head, (p, n, out, k) => {
      out.copy(deep).lerp(tip, Math.min(1, Math.max(0, (p.y - base) / (h * 1.4))));
      out.multiplyScalar(0.9 + 0.2 * hash2(i, k, 164));
    }));
  }
  return mergeGeometries(parts);
}

// wildflowers: a little patch of stems with star-shaped heads in mixed colours (double-sided)
const PETALS = ['#f4f1e6', '#f2c534', '#8a7be0', '#e77bb0', '#ef7a3a', '#f4f1e6', '#5fa3e6'];
export function flowers(lod) {
  const pos = [];
  const cols = [];
  const stemC = C('#4f8a32');
  const leafC = C('#3f7a2b');
  const mid = C('#f0b72a');
  const N = lod === 0 ? 12 : 7;
  const tri = (a, b, c, col) => {
    pos.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) cols.push(col.r, col.g, col.b);
  };
  for (let i = 0; i < N; i++) {
    const a = i * 2.4 + hash2(i, 1, 170);
    const r = 0.08 + 0.5 * Math.sqrt(hash2(i, 2, 170));
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    const h = 0.28 + 0.3 * hash2(i, 3, 170);
    const lean = 0.06 * (hash2(i, 4, 170) - 0.5);
    const top = [x + lean, h, z];
    // stem (a thin blade)
    tri([x - 0.016, 0, z], [x + 0.016, 0, z], top, stemC);
    // two little leaves
    if (lod === 0) {
      tri([x, 0.02, z], [x + 0.13 * Math.cos(a), 0.11, z + 0.13 * Math.sin(a)], [x, 0.13, z], leafC);
      tri([x, 0.03, z], [x - 0.12 * Math.cos(a), 0.13, z - 0.12 * Math.sin(a)], [x, 0.15, z], leafC);
    }
    // head: 5 petals around a centre, tilted toward the sun
    const pc = C(PETALS[Math.floor(hash2(i, 5, 170) * PETALS.length)]);
    const ps = 0.075 + 0.04 * hash2(i, 6, 170);
    const tilt = 0.35;
    const petals = lod === 0 ? 5 : 4;
    for (let k = 0; k < petals; k++) {
      const b0 = (k / petals) * Math.PI * 2 + a;
      const b1 = b0 + Math.PI / petals;
      const b2 = b0 + (2 * Math.PI) / petals;
      const P = (b, rr) => [top[0] + Math.sin(b) * rr, top[1] + Math.cos(b) * rr * tilt + 0.005, top[2] + Math.cos(b) * rr];
      tri(top, P(b0, ps * 0.35), P(b1, ps), pc);
      tri(top, P(b1, ps), P(b2, ps * 0.35), pc);
    }
    if (lod === 0) {
      const P = (b) => [top[0] + Math.sin(b) * ps * 0.3, top[1] + 0.012, top[2] + Math.cos(b) * ps * 0.3];
      tri(P(0), P(2.1), P(4.2), mid);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(cols, 3));
  g.computeVertexNormals();
  // flowers are lit like the ground below them (soft, from above)
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, n.getX(i) * 0.3, 1, n.getZ(i) * 0.3);
  n.array.forEach((_, i, arr) => {
    if (i % 3 === 0) {
      const l = Math.hypot(arr[i], arr[i + 1], arr[i + 2]);
      arr[i] /= l;
      arr[i + 1] /= l;
      arr[i + 2] /= l;
    }
  });
  return g;
}

export const SCATTER_MODELS = [bush, fern, rock, pebbles, log, stump, mushrooms, reeds, heather, flowers];
// which scatter kinds are thin leaves (drawn double-sided)
export const SCATTER_THIN = [false, true, false, false, false, false, false, true, false, true];
// how far away each kind is drawn (m), and where it switches to simpler models [lod1, lod2]
export const SCATTER_RANGE = [240, 85, 300, 55, 150, 110, 55, 110, 130, 75];
export const SCATTER_LOD = [[30, 110], [28, 999], [40, 130], [999, 999], [40, 999], [30, 999], [999, 999], [30, 999], [35, 999], [26, 999]];
// wind: [from height (m), strength]
export const SCATTER_SWAY = [[0.2, 0.03], [0.1, 0.09], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0.2, 0.08], [0.1, 0.025], [0.05, 0.12]];
// walking through: [how far (m) it leans away from the hero, model height that bends fully] (0 = solid, doesn't bend)
export const SCATTER_BEND = [[0.28, 1.0], [0.4, 0.55], [0, 1], [0, 1], [0, 1], [0, 1], [0, 1], [0.5, 1.2], [0.18, 0.35], [0.35, 0.5]];
// which kinds cast shadows near the hero
export const SCATTER_CAST = [true, false, true, false, true, true, false, false, false, false];
