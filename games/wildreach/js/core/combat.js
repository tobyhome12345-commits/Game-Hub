// =============================================================
//  COMBAT — stones, staff hits, light bursts, gloom orbs (no DOM)
// =============================================================
//  The player's moves (actions.js) push "strikes" into p.strikes; this
//  module turns them into things in the world:
//   - stones fly in an arc, bounce, and make a NOISE where they land
//     (creatures go and look: a way to sneak past them)
//   - swings and bursts hit whatever creatures are in reach
//  Noises are { x, y, z, loud (metres it carries), kind, t } and only
//  last one step: the creature sim reads them right after this runs.
// =============================================================

import { groundHeight } from './terrain.js';
import { propTop } from './colliders.js';
import { TUNING } from './player.js';

const G = () => TUNING.combat.throw.gravity;

export function createCombat() {
  return {
    stones: [], // { x, y, z, ox, oz (where it was thrown from), vx, vy, vz, t, bounces, rest, id }
    noises: [], // this step's noises
    events: [], // for sound / effects: { type: 'clack', x, y, z }
    nextId: 1,
  };
}

// is (x, y, z) inside something solid? returns 'ground' | 'top' (landed on something) | 'side' | null
function solidAt(world, x, y, z, py) {
  if (y < groundHeight(x, z)) return 'ground';
  for (const b of world.boxes) {
    const dx = x - b.x;
    const dz = z - b.z;
    if (Math.abs(dx) > b.r + 0.1 || Math.abs(dz) > b.r + 0.1) continue;
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    if (Math.abs(lx) < b.hx && Math.abs(lz) < b.hz && Math.abs(y - b.y) < b.hy) return py >= b.y + b.hy - 0.02 ? 'top' : 'side';
  }
  if (world.trunks) {
    for (const t of world.trunks(x, z)) {
      if (y < t.y || y > t.top + 0.05) continue;
      if (t.stand) {
        const top = propTop(t, x, z, 0.04);
        if (y < top) return py >= top - 0.02 ? 'top' : 'side';
      } else if ((x - t.x) ** 2 + (z - t.z) ** 2 < (t.r + 0.04) ** 2) return 'side';
    }
  }
  return null;
}

// one small step of a flying stone; returns what it hit (or null)
function moveStone(world, s, dt) {
  const px = s.x;
  const py = s.y;
  const pz = s.z;
  s.vy -= G() * dt;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.z += s.vz * dt;
  const hit = solidAt(world, s.x, s.y, s.z, py);
  if (!hit) return null;
  // back to just before the hit, then bounce
  s.x = px;
  s.y = py;
  s.z = pz;
  if (hit === 'ground' || hit === 'top') {
    if (hit === 'ground') s.y = Math.max(s.y, groundHeight(s.x, s.z) + 0.03);
    s.vy = Math.abs(s.vy) * 0.28;
    s.vx *= 0.45;
    s.vz *= 0.45;
  } else {
    s.vx *= -0.3;
    s.vz *= -0.3;
    s.vy *= 0.5;
  }
  return hit;
}

// where a stone thrown like this lands: fills `out` with points along the way (x, y, z, ...)
// and returns the landing spot, or null if it flies out of range
const _s = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
export function predictStone(world, s0, out, maxT = 2.6) {
  Object.assign(_s, { x: s0.x, y: s0.y, z: s0.z, vx: s0.vx, vy: s0.vy, vz: s0.vz });
  out.length = 0;
  const dt = 1 / 60;
  for (let t = 0; t < maxT; t += dt) {
    if (out.length < 3 * 160) out.push(_s.x, _s.y, _s.z);
    for (let i = 0; i < 2; i++) {
      if (moveStone(world, _s, dt / 2)) {
        out.push(_s.x, _s.y, _s.z);
        return _s;
      }
    }
  }
  return null;
}

export function stepCombat(world, cb, p, dt) {
  cb.noises.length = 0;
  cb.events.length = 0;
  // new stones from the player's throws
  for (const k of p.strikes) {
    if (k.kind !== 'stone') continue;
    cb.stones.push({ x: k.x, y: k.y, z: k.z, ox: k.x, oz: k.z, vx: k.vx, vy: k.vy, vz: k.vz, t: 0, bounces: 0, rest: false, id: cb.nextId++ });
  }
  // flying stones (3 small steps each, so they can't skip through a thin trunk)
  for (const s of cb.stones) {
    s.t += dt;
    if (s.rest) continue;
    for (let i = 0; i < 3 && !s.rest; i++) {
      const hit = moveStone(world, s, dt / 3);
      if (!hit) continue;
      s.bounces++;
      // the first knock is the loud one: anything nearby hears it
      const loud = s.bounces === 1 ? 22 : 9;
      cb.noises.push({ x: s.x, y: s.y, z: s.z, loud, kind: 'stone', t: p.time });
      cb.events.push({ type: 'clack', x: s.x, y: s.y, z: s.z, first: s.bounces === 1 });
      if (s.bounces >= 3 || Math.hypot(s.vx, s.vy, s.vz) < 1.2) {
        s.rest = true;
        s.vx = s.vy = s.vz = 0;
      }
    }
    if (s.y < -50) s.rest = true;
  }
  // stones lie there a while, then sink away
  for (let i = cb.stones.length - 1; i >= 0; i--) if (cb.stones[i].t > 8) cb.stones.splice(i, 1);
}
