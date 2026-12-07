// =============================================================
//  SENSES — what a creature can see and where you can hide (no DOM)
// =============================================================
//  lineOfSight(): is anything solid between two points? The land itself,
//  ruin blocks, rocks, big bushes and tree trunks all block it (thin
//  leaves don't).
//  coverAt(): how well a body at (x, z) is hidden by plants. Meadow grass
//  only hides you crouched; ferns, reeds, heather and bushes hide more.
//  Paths and bare ground hide nothing.
// =============================================================

import { groundHeight, pathMask, forestDensity, groundNormal } from './terrain.js';
import { scatterCached, K, TREE_TILE } from './plants.js';
import { propTop } from './colliders.js';

// ---- line of sight ----
// a segment against a block (an upright box turned by its yaw)
function segHitsBox(b, ax, ay, az, bx, by, bz) {
  // quick skip: the segment's closest approach to the block's middle (flat)
  const sx = bx - ax;
  const sz = bz - az;
  const L2 = sx * sx + sz * sz;
  let t = L2 > 1e-9 ? ((b.x - ax) * sx + (b.z - az) * sz) / L2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  if ((ax + sx * t - b.x) ** 2 + (az + sz * t - b.z) ** 2 > (b.r + 0.05) ** 2) return false;
  // into the block's own frame, then the slab test
  const p0x = (ax - b.x) * b.cos - (az - b.z) * b.sin;
  const p0z = (ax - b.x) * b.sin + (az - b.z) * b.cos;
  const p1x = (bx - b.x) * b.cos - (bz - b.z) * b.sin;
  const p1z = (bx - b.x) * b.sin + (bz - b.z) * b.cos;
  const o = [p0x, ay - b.y, p0z];
  const d = [p1x - p0x, by - ay, p1z - p0z];
  const h = [b.hx, b.hy, b.hz];
  let t0 = 0;
  let t1 = 1;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-9) {
      if (o[k] < -h[k] || o[k] > h[k]) return false;
      continue;
    }
    let ta = (-h[k] - o[k]) / d[k];
    let tb = (h[k] - o[k]) / d[k];
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return false;
  }
  return true;
}

// a segment against one wild thing (tree trunk, rock, stump, log, big bush)
function segHitsProp(t, ax, ay, az, bx, by, bz) {
  const sx = bx - ax;
  const sz = bz - az;
  const L2 = sx * sx + sz * sz;
  let u = L2 > 1e-9 ? ((t.x - ax) * sx + (t.z - az) * sz) / L2 : 0;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const cx = ax + sx * u;
  const cz = az + sz * u;
  const cy = ay + (by - ay) * u;
  const d2 = (cx - t.x) ** 2 + (cz - t.z) ** 2;
  if (t.shape === 'cyl') {
    // (a soft bush top lets a little over it)
    const top = t.round ? t.top - t.round * 0.5 : t.top;
    return d2 < (t.r * 0.92) ** 2 && cy > t.y && cy < top;
  }
  if (d2 > t.br * t.br) return false;
  // rocks, logs: is the line under the stone's surface there?
  return cy < propTop(t, cx, cz, 0) - 0.05;
}

// can an eye at a see the point b?
export function lineOfSight(world, ax, ay, az, bx, by, bz) {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const L = Math.hypot(dx, dz);
  // the land
  const n = Math.max(2, Math.ceil(L / 0.7));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (groundHeight(ax + dx * t, az + dz * t) > ay + dy * t) return false;
  }
  // ruin blocks, the camp, the tower
  for (const b of world.boxes) if (segHitsBox(b, ax, ay, az, bx, by, bz)) return false;
  // trunks, rocks, bushes, logs (looked up every few metres along the line)
  if (world.trunks) {
    const m = Math.max(1, Math.ceil(L / 3));
    for (let i = 0; i <= m; i++) {
      const t = i / m;
      for (const p of world.trunks(ax + dx * t, az + dz * t)) if (segHitsProp(p, ax, ay, az, bx, by, bz)) return false;
    }
  }
  return true;
}

// ---- plants you can hide in ----
const COVER = { [K.fern]: 0.75, [K.reeds]: 0.8, [K.heather]: 0.5, [K.bush]: 0.85, [K.flowers]: 0.3 };
const REACH = { [K.fern]: 0.75, [K.reeds]: 0.7, [K.heather]: 0.6, [K.bush]: 1.0, [K.flowers]: 0.45 };
const tiles = new Map();
function scatterNear(x, z) {
  const tx = Math.floor(x / TREE_TILE);
  const tz = Math.floor(z / TREE_TILE);
  const k = tx * 100000 + tz;
  let t = tiles.get(k);
  if (!t) {
    if (tiles.size > 96) tiles.clear();
    const all = scatterCached(tx, tz);
    t = [];
    for (let i = 0; i < all.length; i += 7) if (COVER[all[i + 5]] !== undefined) t.push(all[i], all[i + 2], all[i + 3], all[i + 5]);
    tiles.set(k, t);
  }
  return t;
}
const _n = { x: 0, y: 1, z: 0 };
// 0 (out in the open) .. 1 (well hidden) for a CROUCHED body; standing, only big plants hide you a bit
export function coverAt(x, z, crouched) {
  let c = 0;
  // meadow grass: not on paths, thinner under trees, none on steep rock
  const pm = pathMask(x, z);
  if (pm < 0.35 && groundNormal(x, z, _n).y > 0.82) c = 0.5 * (1 - pm / 0.35) * (1 - 0.6 * forestDensity(x, z));
  // ferns, reeds, heather, bushes right here
  const list = scatterNear(x, z);
  for (let i = 0; i < list.length; i += 4) {
    const k = list[i + 3];
    const r = REACH[k] * list[i + 2];
    const d2 = (list[i] - x) ** 2 + (list[i + 1] - z) ** 2;
    if (d2 < r * r) c = Math.max(c, COVER[k] * (1 - 0.4 * Math.sqrt(d2) / r));
  }
  return crouched ? c : c * 0.25;
}
