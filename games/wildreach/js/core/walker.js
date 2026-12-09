// =============================================================
//  WALKER — where an animal can stand and walk (no DOM)
// =============================================================
//  Shared by the gloom creatures, the fox and the wildlife:
//   - standable(): dry, not a cliff, not inside a block / rock / trunk
//   - stepOk(): one step on foot (no ledges, no water)
//   - steerTo() + walk(): head somewhere, round whatever is in the way,
//     pushed out of trunks, rocks and blocks (never through them)
//  Animals can't climb or swim: anything that needs that is out of reach.
// =============================================================

import { groundHeight, groundNormal } from './terrain.js';
import { waterDepth } from './player.js';
import { propPush } from './colliders.js';

const _n = { x: 0, y: 1, z: 0 };
const _o = { nx: 0, nz: 0 };

// a little seeded random (tests are repeatable)
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// is a body (radius r, standing at height y) inside block b? (its local overlap, or null)
export function boxOverlap(b, x, z, y, r) {
  if (b.y + b.hy < y + 0.35 || b.y - b.hy > y + 0.9) return null; // under its feet / over its head
  const dx = x - b.x;
  const dz = z - b.z;
  if (dx * dx + dz * dz > (b.r + r) ** 2) return null;
  const lx = dx * b.cos - dz * b.sin;
  const lz = dx * b.sin + dz * b.cos;
  const px = b.hx + r - Math.abs(lx);
  const pz = b.hz + r - Math.abs(lz);
  if (px <= 0 || pz <= 0) return null;
  return { lx, lz, px, pz };
}

// how steep an animal may go: the lowest ground normal y it stands on (0.62 ≈ 52°; goats go steeper)
export const MIN_NY = 0.62;
// (the most a step may climb per metre on that ground: a bit more than the slope itself)
const climbFor = (ny) => (ny >= MIN_NY ? 1.1 : Math.sqrt(1 - ny * ny) / ny + 0.15);

// can a body (radius r) stand at (x, z)? (dry, not a cliff, not inside anything; ny = steepest ground)
// (lv: how high up rocks / trunks are checked; a small bird stands low, where a rock is wide)
export function standable(world, x, z, r = 0.42, ny = MIN_NY, lv = 0.3) {
  if (waterDepth(x, z) > 0.35) return false;
  if (groundNormal(x, z, _n).y < ny) return false;
  const y = groundHeight(x, z);
  for (const b of world.boxes) if (boxOverlap(b, x, z, y, r)) return false;
  if (world.trunks) for (const t of world.trunks(x, z)) if (propPush(t, x, z, y + lv, r, _o) > 0.02) return false;
  return true;
}

// a step from (x0, z0) to (x1, z1) on foot: dry, not too steep, no ledge
export function stepOk(x0, z0, y0, x1, z1, ny = MIN_NY) {
  if (waterDepth(x1, z1) > 0.35) return false;
  if (groundNormal(x1, z1, _n).y < ny) return false;
  const d = Math.hypot(x1 - x0, z1 - z0);
  return Math.abs(groundHeight(x1, z1) - y0) < 0.35 + d * climbFor(ny);
}

// is the way ahead (heading h, `dist` metres) clear for a body of radius r? (a.ny: how steep it may go)
export function clearAhead(world, a, h, dist, r) {
  const ny = a.ny ?? MIN_NY;
  const fx = -Math.sin(h);
  const fz = -Math.cos(h);
  let x0 = a.x;
  let z0 = a.z;
  let y0 = a.y;
  for (let s = 0.6; s <= dist + 1e-6; s += 0.6) {
    const x = a.x + fx * s;
    const z = a.z + fz * s;
    if (!stepOk(x0, z0, y0, x, z, ny) || !standable(world, x, z, r, ny)) return false;
    x0 = x;
    z0 = z;
    y0 = groundHeight(x, z);
  }
  return true;
}

// pick a heading toward `want` that isn't blocked (keeps going round the same side: a.side = ±1).
// Sets a.steer; false if every way is blocked.
const OFFS = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.8, -1.8, 2.4, -2.4];
export function steerTo(world, a, want, r, look = 1.8) {
  for (const o of OFFS) {
    const h = want + o * a.side;
    if (clearAhead(world, a, h, look, r)) {
      a.steer = h;
      if (o) a.side = o > 0 ? a.side : -a.side;
      return true;
    }
  }
  a.steer = want;
  return false;
}

// how deep the middle of a body (radius r) at (x, z) is inside the worst trunk / rock there
function coreDepth(world, x, z, y, r) {
  let worst = 0;
  for (const t of world.trunks(x, z)) worst = Math.max(worst, propPush(t, x, z, y, r * 0.55, _o));
  return worst;
}

// move along a.steer at `speed` (accelerating at `accel`), on foot, pushed out of whatever is solid.
// a = { x, y, z, vx, vz, steer, (hy, ny, push, solid) }. Returns how far it really moved.
//   push:  most a rock / trunk pushes it out in one step (default 0.35; smaller = gentler, over a few steps)
//   solid: a step that leaves its middle deeper inside a rock or trunk (wedged between two) isn't taken
export function walk(world, a, dt, speed, accel, r) {
  const ny = a.ny ?? MIN_NY;
  const pmax = a.push ?? 0.35;
  const tx = -Math.sin(a.steer) * speed;
  const tz = -Math.cos(a.steer) * speed;
  const k = 1 - Math.exp(-dt * accel / Math.max(1, speed));
  a.vx += (tx - a.vx) * k;
  a.vz += (tz - a.vz) * k;
  let nx = a.x + a.vx * dt;
  let nz = a.z + a.vz * dt;
  if (!stepOk(a.x, a.z, a.y, nx, nz, ny)) {
    if (stepOk(a.x, a.z, a.y, nx, a.z, ny)) {
      nz = a.z;
      a.vz = 0;
    } else if (stepOk(a.x, a.z, a.y, a.x, nz, ny)) {
      nx = a.x;
      a.vx = 0;
    } else {
      nx = a.x;
      nz = a.z;
      a.vx = a.vz = 0;
    }
  }
  const y = groundHeight(nx, nz);
  if (world.trunks) {
    for (const t of world.trunks(nx, nz)) {
      const d = propPush(t, nx, nz, y + (a.hy ?? 0.3), r, _o); // (a.hy: how high up it's checked: low for a small animal)
      if (d > 0) {
        // (fast enough to beat a sprint into it, never a big jump)
        nx += _o.nx * Math.min(d, pmax);
        nz += _o.nz * Math.min(d, pmax);
      }
    }
  }
  for (const b of world.boxes) {
    const o = boxOverlap(b, nx, nz, y, r);
    if (!o) continue;
    let lx = o.lx;
    let lz = o.lz;
    if (o.px < o.pz) lx += Math.sign(lx || 1) * o.px;
    else lz += Math.sign(lz || 1) * o.pz;
    nx = b.x + lx * b.cos + lz * b.sin;
    nz = b.z - lx * b.sin + lz * b.cos;
  }
  // (the push-out mustn't land it in the water or on a cliff)
  if (!stepOk(a.x, a.z, a.y, nx, nz, ny)) {
    nx = a.x;
    nz = a.z;
  } else if (a.solid && world.trunks) {
    const lv = a.hy ?? 0.3;
    const now = coreDepth(world, nx, nz, groundHeight(nx, nz) + lv, r);
    if (now > 0.03 && now > coreDepth(world, a.x, a.z, a.y + lv, r) + 0.005) {
      nx = a.x;
      nz = a.z;
      a.vx *= 0.5;
      a.vz *= 0.5;
    }
  }
  const moved = Math.hypot(nx - a.x, nz - a.z);
  a.x = nx;
  a.z = nz;
  a.y = groundHeight(nx, nz);
  return moved;
}

// a standable spot near (x, z): tries rings outwards (r = body radius). null if none within `max` m
export function spotNear(world, x, z, r, max = 8, from = null, ny = MIN_NY) {
  if (standable(world, x, z, r, ny) && (!from || reachableStep(from, x, z))) return { x, z };
  for (let R = 1; R <= max; R += 1) {
    const n = Math.max(6, Math.round(R * 5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + R * 0.7;
      const px = x + Math.sin(a) * R;
      const pz = z + Math.cos(a) * R;
      if (standable(world, px, pz, r, ny) && (!from || reachableStep(from, px, pz))) return { x: px, z: pz };
    }
  }
  return null;
}
// (roughly the same height as `from`: not up on a ledge or down a drop)
const reachableStep = (from, x, z) => Math.abs(groundHeight(x, z) - from.y) < 2.5;
