// =============================================================
//  COLLIDERS — the solid shapes of things in the wild (no DOM)
// =============================================================
//  Trees, bushes, rocks, logs and stumps each get a simple shape that
//  matches its 3D model (render/models.js):
//   - 'cyl'  an upright cylinder: tree trunks, bushes, stumps, the campfire
//   - 'dome' a rock: a height map baked from the SAME noise the rock model
//            uses, so you stand on the stone itself (no floating at the rim)
//   - 'log'  a fallen log: a lying cylinder with flat cut ends
//  `stand` = you can stand on it (rocks, logs, stumps). Bushes and trees
//  only block. Trees also have a leafy crown that gets in your way while
//  you fly (gliding, or falling onto a tree from above).
//  Every collider has x, z (centre), y (bottom), top, br (how far it
//  reaches sideways from x, z) and h (= top - y).
// =============================================================

import { n3 } from './noise.js';

// ---------------------------------------------------------------
//  The rock: height of the top surface of the rock model, scale 1,
//  unrotated, as a grid over its footprint
// ---------------------------------------------------------------
const RG = 41;
const RX = 0.95; // the grid covers local x, z in [-RX, RX]
const rockH = new Float32Array(RG * RG);
let ROCK_TOP = 0;
{
  // rebuild the exact faceted stone of models.js rock(0): an icosahedron (detail 2, like three.js
  // makes it), each corner pushed out by the same lumpy noise, flat-bottomed, flattened on top,
  // scaled (0.6, 0.62, 0.55). Then "rain down" on it: the highest triangle over each grid point.
  const t = (1 + Math.sqrt(5)) / 2;
  const B = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const F = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
    3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  const lerp3 = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  const shape = ([x0, y0, z0]) => {
    const l = Math.hypot(x0, y0, z0);
    const x = x0 / l;
    const y = y0 / l;
    const z = z0 / l;
    const k = 1 + 0.18 * n3(x * 1.3, y * 1.3, z * 1.3, 100) + 0.06 * n3(x * 4, y * 4, z * 4, 101);
    const yc = Math.max(-0.35, y);
    const yy = yc > 0.55 ? 0.55 + (yc - 0.55) * 0.5 : yc;
    return [x * 0.6 * k, (yy + 0.35) * 0.62 * k, z * 0.55 * k];
  };
  rockH.fill(-0.3); // off the stone
  const cell = (2 * RX) / (RG - 1);
  const raster = (A, Bv, C) => {
    const x0 = Math.min(A[0], Bv[0], C[0]);
    const x1 = Math.max(A[0], Bv[0], C[0]);
    const z0 = Math.min(A[2], Bv[2], C[2]);
    const z1 = Math.max(A[2], Bv[2], C[2]);
    const den = (Bv[2] - C[2]) * (A[0] - C[0]) + (C[0] - Bv[0]) * (A[2] - C[2]);
    if (Math.abs(den) < 1e-9) return;
    for (let j = Math.max(0, Math.ceil((z0 + RX) / cell)); j <= Math.min(RG - 1, Math.floor((z1 + RX) / cell)); j++) {
      for (let i = Math.max(0, Math.ceil((x0 + RX) / cell)); i <= Math.min(RG - 1, Math.floor((x1 + RX) / cell)); i++) {
        const X = -RX + i * cell;
        const Z = -RX + j * cell;
        const a = ((Bv[2] - C[2]) * (X - C[0]) + (C[0] - Bv[0]) * (Z - C[2])) / den;
        const b = ((C[2] - A[2]) * (X - C[0]) + (A[0] - C[0]) * (Z - C[2])) / den;
        const c = 1 - a - b;
        if (a < -1e-6 || b < -1e-6 || c < -1e-6) continue;
        const y = a * A[1] + b * Bv[1] + c * C[1];
        if (y > rockH[j * RG + i]) rockH[j * RG + i] = y;
      }
    }
  };
  const cols = 3; // detail 2
  for (let f = 0; f < F.length; f += 3) {
    const a = B[F[f]];
    const b = B[F[f + 1]];
    const c = B[F[f + 2]];
    const v = [];
    for (let i = 0; i <= cols; i++) {
      v[i] = [];
      const aj = lerp3(a, c, i / cols);
      const bj = lerp3(b, c, i / cols);
      const rows = cols - i;
      for (let j = 0; j <= rows; j++) v[i][j] = shape(j === 0 && i === cols ? aj : lerp3(aj, bj, j / rows));
    }
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < 2 * (cols - i) - 1; j++) {
        const k = Math.floor(j / 2);
        if (j % 2 === 0) raster(v[i][k + 1], v[i + 1][k], v[i][k]);
        else raster(v[i][k + 1], v[i + 1][k + 1], v[i + 1][k]);
      }
    }
  }
  for (const h of rockH) if (h > ROCK_TOP) ROCK_TOP = h;
}
function rockSample(lx, lz) {
  const u = ((lx + RX) / (2 * RX)) * (RG - 1);
  const v = ((lz + RX) / (2 * RX)) * (RG - 1);
  if (u < 0 || v < 0 || u > RG - 1 || v > RG - 1) return -9;
  const i = Math.min(RG - 2, Math.floor(u));
  const j = Math.min(RG - 2, Math.floor(v));
  const fu = u - i;
  const fv = v - j;
  const a = rockH[j * RG + i];
  const b = rockH[j * RG + i + 1];
  const c = rockH[(j + 1) * RG + i];
  const d = rockH[(j + 1) * RG + i + 1];
  return (a + (b - a) * fu) * (1 - fv) + (c + (d - c) * fu) * fv;
}
// height of a rock's surface at world (x, z) (well below the ground when off the stone)
export function domeHeight(t, x, z) {
  const dx = x - t.x;
  const dz = z - t.z;
  return t.y + t.s * rockSample((dx * t.c - dz * t.sn) / t.s, (dx * t.sn + dz * t.c) / t.s);
}
// how far out from the centre (world metres) the rock is still higher than `level`,
// along the world direction (ux, uz); -1 if it never is
function domeReach(t, ux, uz, level) {
  // below the stone's flat bottom, its outline is the bottom's outline
  const lam = Math.max(0.03, (level - t.y) / t.s);
  const lx = ux * t.c - uz * t.sn;
  const lz = ux * t.sn + uz * t.c;
  if (rockSample(0, 0) <= lam) return -1;
  let lo = 0;
  let hi = RX;
  for (let i = 0; i < 12; i++) {
    const m = (lo + hi) / 2;
    if (rockSample(lx * m, lz * m) > lam) lo = m;
    else hi = m;
  }
  return lo * t.s;
}

// ---------------------------------------------------------------
//  Makers (sizes match the models)
// ---------------------------------------------------------------
// rock(s) at (x, y = its sunk base, z), turned by `rot` (same as the instance's Y rotation)
export function rockCollider(x, y, z, s, rot) {
  return { kind: 'rock', shape: 'dome', x, y, z, s, c: Math.cos(rot), sn: Math.sin(rot), top: y + ROCK_TOP * s, h: ROCK_TOP * s, br: RX * s, stand: true };
}
// a fallen log: 4 m long along its own x (×s), radius ~0.32 s, axis 0.3 s above y
export function logCollider(x, y, z, s, rot) {
  const cr = 0.32 * s;
  const cy = y + 0.3 * s;
  return { kind: 'log', shape: 'log', x, y: y - 0.02 * s, z, ax: Math.cos(rot), az: -Math.sin(rot), half: 1.98 * s, cr, cy, top: cy + cr, h: cy + cr - y + 0.02 * s, br: 2 * s + cr, stand: true };
}
// round = how far down from the top it's rounded off like a dome (bushes: you slide off their top)
export function cylCollider(kind, x, y, z, r, h, stand, round = 0) {
  return { kind, shape: 'cyl', x, y, z, r, top: y + h, h, br: r, stand, round };
}
// trees: trunk height and crown (leaves) per type; local units, × scale
const TREE_SHAPE = [
  // pine: a cone of branch tiers from 1.2 m up to the tip
  { trunk: 7.6, y0: 1.2, y1: 8.3, R: (ly) => Math.min(2.35, 2.35 - (ly - 1.5) * 0.352) },
  // oak: a big round crown
  { trunk: 3.6, y0: 3.5, y1: 6.8, R: (ly) => 2.45 * Math.sqrt(Math.max(0, 1 - ((ly - 5.15) / 1.65) ** 2)) },
  // birch: a tall narrow crown
  { trunk: 6.4, y0: 3.1, y1: 7.5, R: (ly) => 1.6 * Math.sqrt(Math.max(0, 1 - ((ly - 5.3) / 2.2) ** 2)) },
];
const CROWN_SOFT = 0.85; // leaves give a little: the solid part is a bit smaller than the drawn crown
export function treeCollider(x, groundY, z, s, type, r) {
  const T = TREE_SHAPE[type];
  const y = groundY - 0.15; // trees are drawn sunk in a little
  return {
    kind: 'tree', shape: 'cyl', x, y, z, r, top: y + T.trunk * s, h: T.trunk * s, br: 2.45 * CROWN_SOFT * s, stand: false,
    s, type, crown0: y + T.y0 * s, crown1: y + T.y1 * s,
  };
}
// radius of a tree's crown at height `wy` (0 = no leaves there)
export function crownRadius(t, wy) {
  if (wy < t.crown0 || wy > t.crown1) return 0;
  return Math.max(0, TREE_SHAPE[t.type].R((wy - t.y) / t.s)) * CROWN_SOFT * t.s;
}

// ---------------------------------------------------------------
//  Queries
// ---------------------------------------------------------------
// the highest part of a standable thing under a disc of radius `pad` around (x, z)
// (= where your feet can rest); -Infinity if the disc isn't over it
export function propTop(t, x, z, pad) {
  const dx = x - t.x;
  const dz = z - t.z;
  if (t.shape === 'cyl') return dx * dx + dz * dz <= (t.r + pad) ** 2 ? t.top : -Infinity;
  if (t.shape === 'dome') {
    const d = Math.hypot(dx, dz);
    if (d > t.br + pad) return -Infinity;
    const m = d > 1e-6 ? Math.min(pad, d) / d : 0;
    const h = domeHeight(t, x - dx * m, z - dz * m);
    return h > t.y + 0.01 * t.s ? h : -Infinity; // below its flat bottom = not on the stone
  }
  // log
  const along = dx * t.ax + dz * t.az;
  const lat = Math.abs(-dx * t.az + dz * t.ax);
  if (Math.abs(along) > t.half + pad) return -Infinity;
  const e = Math.max(0, lat - pad);
  return e < t.cr ? t.cy + Math.sqrt(t.cr * t.cr - e * e) : -Infinity;
}

// the rounded top of a bush / the campfire (you land on it and slide off): height under a body of
// radius `body` at (x, z) — it reaches out as far as the body's edge touches it — or -Infinity
export function capTop(t, x, z, body) {
  const R = t.r + body;
  const d2 = (x - t.x) ** 2 + (z - t.z) ** 2;
  if (!t.round || d2 >= R * R) return -Infinity;
  return t.top - t.round + t.round * Math.sqrt(1 - d2 / (R * R));
}

// how deep a body disc (radius r) at (x, z) is in the part of `t` that's higher than `level`.
// > 0 = overlapping; `out` gets the way out (nx, nz)
export function propPush(t, x, z, level, r, out) {
  const dx = x - t.x;
  const dz = z - t.z;
  if (level >= t.top) return 0;
  if (t.shape === 'cyl' || t.shape === 'dome') {
    const d = Math.hypot(dx, dz);
    if (d >= t.br + r) return 0;
    const ux = d > 1e-6 ? dx / d : 1;
    const uz = d > 1e-6 ? dz / d : 0;
    let reach;
    if (t.shape === 'dome') reach = domeReach(t, ux, uz, level);
    // a soft round top: the same surface capTop() stands you on (so standing on it never pushes)
    else if (t.round && level > t.top - t.round) reach = (t.r + r) * Math.sqrt(Math.max(0, 1 - ((level - t.top + t.round) / t.round) ** 2)) - r;
    else reach = t.r;
    if (reach < 0) return 0;
    out.nx = ux;
    out.nz = uz;
    return reach + r - d;
  }
  // log: at this height it's a long thin box (length 2·half, width 2·w)
  const along = dx * t.ax + dz * t.az;
  const lat = -dx * t.az + dz * t.ax;
  const w = level <= t.cy ? t.cr : Math.sqrt(t.cr * t.cr - (level - t.cy) ** 2);
  const ca = Math.max(-t.half, Math.min(t.half, along));
  const cl = Math.max(-w, Math.min(w, lat));
  let oa = along - ca;
  let ol = lat - cl;
  const d = Math.hypot(oa, ol);
  let depth;
  if (d < 1e-6) {
    // centre inside: leave by the nearest side
    const pa = t.half - Math.abs(along);
    const pl = w - Math.abs(lat);
    if (pl < pa) {
      oa = 0;
      ol = Math.sign(lat) || 1;
      depth = r + pl;
    } else {
      oa = Math.sign(along) || 1;
      ol = 0;
      depth = r + pa;
    }
  } else {
    if (d >= r) return 0;
    oa /= d;
    ol /= d;
    depth = r - d;
  }
  out.nx = oa * t.ax - ol * t.az;
  out.nz = oa * t.az + ol * t.ax;
  return depth;
}
