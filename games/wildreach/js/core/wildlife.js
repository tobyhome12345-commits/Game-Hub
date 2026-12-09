// =============================================================
//  WILDLIFE — rabbits and deer in the meadow (no DOM)
// =============================================================
//  Small groups live round a home spot (`HERDS`). They graze, wander
//  a little, and keep an eye out. How close you can get depends on how
//  you move (`scare`): running feet send them off from far away,
//  walking from closer, and sneaking (crouched, slow) lets you creep
//  right up. First they look up (alert); come closer and they bolt
//  away from you (rabbits zig-zag), warning the others nearby. Once
//  you're far enough away they calm down and drift back home. Rabbits
//  also hop away from your fox.
//
//  Frostpeak has reindeer, mountain goats (they flee uphill, onto
//  ground too steep for you) and ptarmigan: snow birds that peck about,
//  freeze when you come near, and then the whole flock bursts up and
//  flies low over the snow to land somewhere else (stepBird).
//
//  Everything is plain data + numbers so Node bots can run it
//  (tools/wildtest.mjs). render/wildlife.js draws them.
//  Events (W.events): wildFlee {kind, x, z} (once per group scare).
// =============================================================

import { groundHeight, groundNormal, START } from './terrain.js';
import { rng, steerTo, walk, spotNear, standable } from './walker.js';
import { waterDepth } from './player.js';

const TAU = Math.PI * 2;
const _gn = { x: 0, y: 1, z: 0 };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const WILD = {
  rabbit: {
    r: 0.12, hy: 0.06, // body radius, rock-check height (m)
    home: 14, // m they potter about round home
    speed: { hop: 1.3, run: 11 }, // (faster than you can sprint, even zig-zagging)
    accel: 30, turn: 12,
    // how close you can get (m) before they bolt: running / walking / standing / sneaking
    scare: { run: 17, walk: 9, still: 5, sneak: 3 },
    alert: 1.7, // × scare: they look up at you
    safe: 24, // m away from you before they calm down
    alarm: 6, // m: one bolting startles these neighbours
    fox: 4.5, // m: too close to your fox
    zig: 0.45, // rad: zig-zag while fleeing
  },
  deer: {
    r: 0.34, hy: 0.3,
    home: 22,
    speed: { hop: 1.1, run: 10.5 },
    accel: 12, turn: 5,
    scare: { run: 30, walk: 16, still: 9, sneak: 5.5 },
    alert: 1.6,
    safe: 45,
    alarm: 18,
    fox: 0,
    zig: 0.15,
  },
  // ---- Frostpeak ----
  reindeer: {
    r: 0.4, hy: 0.35,
    home: 30,
    speed: { hop: 1.2, run: 10 }, // (a stampede: still faster than your sprint)
    accel: 10, turn: 4.5,
    scare: { run: 32, walk: 17, still: 10, sneak: 6 },
    alert: 1.6,
    safe: 50,
    alarm: 30, // (the whole herd goes together)
    fox: 0,
    zig: 0.1,
    push: 0.2, solid: true, // rocks push it out gently, and it never squeezes between two
  },
  goat: {
    r: 0.3, hy: 0.3,
    home: 26,
    speed: { hop: 0.9, run: 9.5 },
    accel: 16, turn: 6,
    scare: { run: 26, walk: 14, still: 8, sneak: 5 },
    alert: 1.6,
    safe: 40,
    alarm: 16,
    fox: 0,
    zig: 0.1,
    minNy: 0.55, // steepest ground it stands on (ground normal y ≈ 57°): steeper than you can walk (0.66 ≈ 49°)
    uphill: 1.2, // when it flees, how hard it heads uphill (onto ground you'd have to climb)
    push: 0.2, solid: true, // (rocky slopes: see reindeer)
  },
  ptarmigan: {
    r: 0.1, hy: 0.05,
    home: 16,
    speed: { hop: 0.45, run: 0.45 }, // (it only potters about on foot: to get away it flies)
    accel: 14, turn: 8,
    scare: { run: 12, walk: 7, still: 3.5, sneak: 2.2 }, // (white on white: they trust their camouflage)
    alert: 1.8, // × scare: they freeze, crouched low
    safe: 20,
    alarm: 30, // m: one going up sets off the whole flock
    fox: 4.5, // m: your fox flushes them too
    zig: 0,
    fly: {
      speed: [9, 11], // m/s cruising
      height: [2, 4.5], // m over the ground (and over the tree tops)
      dist: [35, 70], // m: how far one flight goes
      climb: 6, // m/s: fastest it climbs (it comes down at 0.8×)
      rise: 0.8, // taking off, it's at most this many m up per m flown (+ 0.6)
      glide: 0.42, // coming in to land: m down per m forward
      delay: 0.4, // s: the flock goes up one after another, within this
      leash: 60, // m from home it may land
    },
  },
};
// homes (local coords) and how many live there
export const HERDS = [
  { kind: 'rabbit', at: [45, 62], n: 4 },
  { kind: 'rabbit', at: [-30, 95], n: 4 },
  { kind: 'rabbit', at: [-85, -55], n: 4 },
  { kind: 'rabbit', at: [200, -60], n: 4 },
  { kind: 'deer', at: [60, 130], n: 3 },
  { kind: 'deer', at: [170, 110], n: 3 },
];
const ACTIVE = 170; // m: further away from you, a group just stands still (nothing to work out)

// the homes: a region lists its own (world.herds: { kind, x, z, n }, absolute); Hearthmeadow's are HERDS
export function herdList(world) {
  if (world.region && world.region !== 'hearthmeadow') return world.herds || [];
  return HERDS.map((h) => ({ kind: h.kind, x: START.x + h.at[0], z: START.z + h.at[1], n: h.n }));
}

export function createWildlife(world, seed = 11) {
  const W = { world, rand: rng(seed), time: 0, events: [], list: [], herds: [] };
  for (const h of herdList(world)) {
    const hx = h.x;
    const hz = h.z;
    const K = WILD[h.kind];
    if (!K) continue; // (a kind this sim doesn't know)
    const herd = { kind: h.kind, x: hx, z: hz, members: [], fledAt: -99 };
    const ny = K.minNy; // (undefined = the walker's usual limit)
    for (let i = 0; i < h.n; i++) {
      const a = W.rand() * TAU;
      const rr = 1.5 + W.rand() * K.home * 0.5;
      const s = K.fly
        ? birdSpot(world, hx + Math.sin(a) * rr, hz + Math.cos(a) * rr, K, 6) || birdSpot(world, hx, hz, K, 12) || { x: hx, z: hz }
        : spotNear(world, hx + Math.sin(a) * rr, hz + Math.cos(a) * rr, K.r + 0.1, 6, null, ny) || spotNear(world, hx, hz, K.r + 0.1, 12, null, ny) || { x: hx, z: hz };
      const m = {
        kind: h.kind, K, herd, id: `${h.kind}${W.list.length}`, stag: h.kind === 'deer' && i === 0, // (one stag with antlers per herd)
        x: s.x, y: groundHeight(s.x, s.z), z: s.z, px: s.x, py: 0, pz: s.z, yaw: W.rand() * TAU, pyaw: 0,
        vx: 0, vz: 0, steer: 0, side: W.rand() < 0.5 ? -1 : 1, steerT: 0, hy: K.hy, ny, push: K.push, solid: K.solid,
        state: 'graze', t: 0, until: 1 + W.rand() * 4, goal: null, from: null, zigT: 0, stuck: 0,
        anim: { speed: 0, graze: 1, alert: 0 },
      };
      if (K.fly) {
        // (birds: height above the ground, last step's, the flight plan; wings / landing channels)
        Object.assign(m, { air: 0, pair: 0, fl: null, noFly: -9 });
        Object.assign(m.anim, { fly: 0, flap: 0, land: 0, bank: 0 });
      }
      m.py = m.y;
      m.pyaw = m.yaw;
      herd.members.push(m);
      W.list.push(m);
    }
    W.herds.push(herd);
  }
  return W;
}

function set(m, state, until = 0) {
  m.state = state;
  m.t = 0;
  m.until = until;
  m.goal = null;
  m.stuck = 0;
}

// how close the player can come before this animal bolts (m)
function scareDist(K, p) {
  const sp = Math.hypot(p.vel.x, p.vel.z);
  if (p.state === 'swim') return K.scare.still;
  if (p.state === 'air' || p.state === 'glide') return K.scare.run; // (landing next to them!)
  if (p.sneak && sp < 3) return K.scare.sneak;
  if (sp > 5) return K.scare.run;
  if (sp > 0.6) return K.scare.walk;
  return K.scare.still;
}

function flee(W, m, x, z) {
  if (m.state === 'flee') {
    m.from = { x, z };
    return;
  }
  set(m, 'flee', 2.5);
  m.from = { x, z };
  // startle the neighbours
  const h = m.herd;
  if (W.time - h.fledAt > 3) {
    h.fledAt = W.time;
    W.events.push({ type: 'wildFlee', kind: m.kind, x: m.x, z: m.z });
  }
  for (const o of h.members) {
    if (o !== m && o.state !== 'flee' && Math.hypot(o.x - m.x, o.z - m.z) < m.K.alarm) {
      set(o, 'flee', 2.5);
      o.from = { x, z };
    }
  }
}

// head toward m.goal at `speed`, stopping within `stop` m
function move(W, m, dt, speed) {
  const K = m.K;
  if (speed > 0 && m.goal) {
    const gx = m.goal.x - m.x;
    const gz = m.goal.z - m.z;
    const gd = Math.hypot(gx, gz);
    speed = Math.min(speed, 0.5 + gd * 2);
    m.steerT -= dt;
    if (m.steerT <= 0) {
      m.steerT = 0.2;
      steerTo(W.world, m, Math.atan2(-gx, -gz), K.r, Math.min(2.5, gd));
    }
  } else speed = 0;
  let moved = 0;
  if (speed > 0 || Math.hypot(m.vx, m.vz) > 0.02) moved = walk(W.world, m, dt, speed, speed === 0 ? 10 : K.accel, K.r);
  if (speed > 0.8 && moved < speed * dt * 0.25) m.stuck += dt;
  else m.stuck = Math.max(0, m.stuck - dt * 2);
  const sp = Math.hypot(m.vx, m.vz);
  if (sp > 0.2) {
    const want = Math.atan2(-m.vx, -m.vz);
    const mx = K.turn * dt;
    m.yaw = wrap(m.yaw + Math.max(-mx, Math.min(mx, wrap(want - m.yaw))));
  }
  return sp;
}

function face(m, dt, x, z) {
  const want = Math.atan2(-(x - m.x), -(z - m.z));
  const mx = m.K.turn * 0.5 * dt;
  m.yaw = wrap(m.yaw + Math.max(-mx, Math.min(mx, wrap(want - m.yaw))));
}

// one fixed step (60 Hz). fox = the friend fox (or null)
export function stepWildlife(W, p, dt, fox = null) {
  W.time += dt;
  for (const h of W.herds) {
    const far = Math.hypot(h.x - p.pos.x, h.z - p.pos.z) > ACTIVE;
    for (const m of h.members) {
      m.px = m.x;
      m.py = m.y;
      m.pz = m.z;
      m.pyaw = m.yaw;
      if (m.K.fly) m.pair = m.air;
      // (a bird already in the air finishes its flight)
      if (far && !(m.air > 0 || m.state === 'fly')) {
        m.anim.speed = 0;
        continue;
      }
      if (m.K.fly) stepBird(W, m, p, dt, fox);
      else stepOne(W, m, p, dt, fox);
    }
  }
}

function stepOne(W, m, p, dt, fox) {
  const K = m.K;
  const an = m.anim;
  m.t += dt;
  const d = Math.hypot(p.pos.x - m.x, p.pos.z - m.z);
  const sc = scareDist(K, p);
  const dh = Math.hypot(m.herd.x - m.x, m.herd.z - m.z);
  // too close to the fox (rabbits)
  const fd = fox && K.fox ? Math.hypot(fox.x - m.x, fox.z - m.z) : 99;
  if (m.state !== 'flee') {
    if (d < sc) flee(W, m, p.pos.x, p.pos.z);
    else if (fd < K.fox) flee(W, m, fox.x, fox.z);
  }
  const ease = (k) => 1 - Math.exp(-dt * k);
  switch (m.state) {
    case 'flee': {
      // away from the threat (zig-zag), curving back toward home when far out
      an.graze += (0 - an.graze) * ease(12);
      an.alert += (1 - an.alert) * ease(8);
      // keep running from you while you're close
      if (d < K.safe) m.from = { x: p.pos.x, z: p.pos.z };
      // away from the threat, blended (smoothly: no flip-flopping) with the way home once it's far out
      const fx = m.x - m.from.x;
      const fz = m.z - m.from.z;
      const fl = Math.hypot(fx, fz) || 1;
      let ax = fx / fl;
      let az = fz / fl;
      // (goats: up the slope, where you can't follow on foot; never back toward you)
      if (K.uphill) {
        const n = groundNormal(m.x, m.z, _gn);
        const ul = Math.hypot(n.x, n.z);
        if (ul > 0.05) {
          const k = K.uphill * Math.min(1, ul * 3);
          let ux = -n.x / ul;
          let uz = -n.z / ul;
          if (ux * ax + uz * az < -0.2) {
            // (uphill is behind it, toward you: go across the slope instead, on the side away from you)
            const sx = uz * (az * ux - ax * uz > 0 ? -1 : 1);
            const sz = -ux * (az * ux - ax * uz > 0 ? -1 : 1);
            ux = sx;
            uz = sz;
          }
          const bx = ax + ux * k;
          const bz = az + uz * k;
          const bl = Math.hypot(bx, bz) || 1;
          ax = bx / bl;
          az = bz / bl;
        }
      }
      const pull = Math.max(0, Math.min(1, (dh - K.home * 1.5) / (K.home * 2))) * 1.3;
      if (pull > 0) {
        const hx = (m.herd.x - m.x) / dh;
        const hz = (m.herd.z - m.z) / dh;
        let bx = ax + hx * pull;
        let bz = az + hz * pull;
        // (home is behind the threat: don't run at it, swerve round it on the side it's already going)
        if (bx * ax + bz * az < 0.15 && d < K.safe * 0.7) {
          const sd = m.vx * az - m.vz * ax >= 0 ? 1 : -1; // (which side of (az, -ax) it's moving)
          bx = az * sd + ax * 0.15;
          bz = -ax * sd + az * 0.15;
        }
        const bl = Math.hypot(bx, bz) || 1;
        ax = bx / bl;
        az = bz / bl;
      }
      let yaw = Math.atan2(-ax, -az); // (front is -z)
      m.zigT -= dt;
      if (m.zigT <= 0) {
        m.zigT = 0.35 + W.rand() * 0.4;
        m.side = -m.side;
      }
      yaw += m.side * K.zig;
      m.goal = { x: m.x - Math.sin(yaw) * 6, z: m.z - Math.cos(yaw) * 6 };
      move(W, m, dt, K.speed.run);
      const td = Math.hypot(m.x - m.from.x, m.z - m.from.z);
      if (m.t > m.until && td > K.safe && d > K.safe) set(m, 'alert', 1.5 + W.rand() * 2);
      else if (m.stuck > 1.2) {
        // cornered: try another way
        m.side = -m.side;
        m.stuck = 0;
        m.zigT = 0.6;
      }
      break;
    }
    case 'alert': {
      // head up, watching you; it calms down if you keep away
      an.graze += (0 - an.graze) * ease(8);
      an.alert += (1 - an.alert) * ease(6);
      move(W, m, dt, 0);
      face(m, dt, p.pos.x, p.pos.z);
      if (d < sc * K.alert) m.t = Math.min(m.t, 0.5);
      if (m.t > m.until) set(m, dh > K.home ? 'wander' : 'graze', 2 + W.rand() * 5);
      break;
    }
    case 'wander': {
      an.graze += (0 - an.graze) * ease(8);
      an.alert += (0 - an.alert) * ease(3);
      if (!m.goal) {
        // a spot near home (straight home if it's wandered off)
        const a = W.rand() * TAU;
        const rr = dh > K.home ? K.home * 0.4 : W.rand() * K.home;
        m.goal = spotNear(W.world, m.herd.x + Math.sin(a) * rr, m.herd.z + Math.cos(a) * rr, K.r + 0.1, 3, null, m.ny) || { x: m.herd.x, z: m.herd.z };
      }
      const gd = Math.hypot(m.goal.x - m.x, m.goal.z - m.z);
      move(W, m, dt, K.speed.hop);
      if (d < sc * K.alert) set(m, 'alert', 1.5 + W.rand() * 2);
      else if (gd < 0.4 || m.t > 14 || m.stuck > 2) set(m, 'graze', 2 + W.rand() * 6);
      break;
    }
    case 'graze':
    default: {
      an.graze += (1 - an.graze) * ease(4);
      an.alert += (0 - an.alert) * ease(3);
      move(W, m, dt, 0);
      if (d < sc * K.alert) set(m, 'alert', 1.5 + W.rand() * 2);
      else if (m.t > m.until) set(m, W.rand() < 0.6 ? 'wander' : 'graze', 2 + W.rand() * 6);
      break;
    }
  }
  an.speed = Math.hypot(m.vx, m.vz);
}

// =============================================================
//  BIRDS (ptarmigan): peck → freeze → the flock bursts up → a low
//  flight over the snow → glide down and land → freeze, then peck
// =============================================================
const easeK = (k, dt) => 1 - Math.exp(-dt * k);

// the flock goes up: this one now (or after `delay`), the rest one after another
function flush(W, m, x, z) {
  if (W.time < m.noFly) return;
  set(m, 'flush', 0.05);
  m.from = { x, z };
  const h = m.herd;
  if (W.time - h.fledAt > 3) {
    h.fledAt = W.time;
    W.events.push({ type: 'wildFlee', kind: m.kind, x: m.x, z: m.z });
  }
  spread(W, m, x, z);
}
// the ones near a bird going up go up too (a chain reaction: a straggler further along the flock follows them)
function spread(W, m, x, z) {
  for (const o of m.herd.members) {
    if (o === m || o.state === 'flush' || o.state === 'fly' || W.time < o.noFly) continue;
    if (Math.hypot(o.x - m.x, o.z - m.z) < m.K.alarm) {
      set(o, 'flush', 0.08 + W.rand() * m.K.fly.delay);
      o.from = { x, z };
    }
  }
}

// is (x, z) under a tree crown (within pad m of it)? returns the crown top (or -Infinity)
function treeTop(world, x, z, pad) {
  let top = -Infinity;
  if (!world.trunks) return top;
  for (const t of world.trunks(x, z)) {
    if (t.kind !== 'tree') continue;
    if (Math.hypot(t.x - x, t.z - z) < t.br / 0.85 + pad) top = Math.max(top, t.crown1);
  }
  return top;
}
// the highest thing a bird flying over (x, z) must clear: tree crowns, rocks, logs, stumps, bushes (or -Infinity)
function overTop(world, x, z, pad) {
  let top = -Infinity;
  if (!world.trunks) return top;
  for (const t of world.trunks(x, z)) {
    const d = Math.hypot(t.x - x, t.z - z);
    if (t.kind === 'tree') {
      if (d < t.br / 0.85 + pad) top = Math.max(top, t.crown1);
    } else if (t.top !== undefined && d < t.br + pad) top = Math.max(top, t.top);
  }
  return top;
}

// a quadratic curve from the bird to the landing spot; arc-length table so it flies at an even speed
function curve(fl, u, out) {
  const a = (1 - u) * (1 - u);
  const b = 2 * u * (1 - u);
  const c = u * u;
  out.x = fl.x0 * a + fl.cx * b + fl.x1 * c;
  out.z = fl.z0 * a + fl.cz * b + fl.z1 * c;
  // (the direction)
  out.dx = 2 * (1 - u) * (fl.cx - fl.x0) + 2 * u * (fl.x1 - fl.cx);
  out.dz = 2 * (1 - u) * (fl.cz - fl.z0) + 2 * u * (fl.z1 - fl.cz);
  return out;
}
const _c = { x: 0, z: 0, dx: 0, dz: 0 };
const ARC = 24;
function uAt(fl, s) {
  const T = fl.arc;
  for (let i = 1; i <= ARC; i++) {
    if (T[i] >= s) {
      const k = (s - T[i - 1]) / Math.max(1e-6, T[i] - T[i - 1]);
      return (i - 1 + k) / ARC;
    }
  }
  return 1;
}

// plan a flight to (x1, z1): null if it can't get there smoothly (a ridge or a tree in the way)
function flightPlan(W, m, x1, z1) {
  const K = m.K;
  const F = K.fly;
  const fl = { x0: m.x, z0: m.z, x1, z1, cx: 0, cz: 0, arc: [0], L: 0, s: 0, v: 0.3, y: m.y, yf: m.y, vy: 0, g0: m.y, gL: groundHeight(x1, z1), need: m.y, needT: 0, flapT: 0, flapOn: true };
  const dx = x1 - m.x;
  const dz = z1 - m.z;
  const D = Math.hypot(dx, dz);
  if (D < 8) return null;
  // (a gentle curve to one side)
  const bend = (W.rand() - 0.5) * 0.3 * D;
  fl.cx = (m.x + x1) / 2 + (dz / D) * bend;
  fl.cz = (m.z + z1) / 2 - (dx / D) * bend;
  let px = m.x;
  let pz = m.z;
  for (let i = 1; i <= ARC; i++) {
    curve(fl, i / ARC, _c);
    fl.L += Math.hypot(_c.x - px, _c.z - pz);
    fl.arc.push(fl.L);
    px = _c.x;
    pz = _c.z;
  }
  fl.cruise = F.speed[0] + W.rand() * (F.speed[1] - F.speed[0]);
  fl.h = F.height[0] + W.rand() * (F.height[1] - F.height[0]);
  // can it fly it? the ground and trees must stay under the most it can be up (climbing out, gliding in)
  for (let s = 1; s < fl.L - 1.5; s += 2.5) {
    curve(fl, uAt(fl, s), _c);
    const g = groundHeight(_c.x, _c.z);
    const need = Math.max(g + 0.8, overTop(W.world, _c.x, _c.z, 0.8) + 0.8);
    const cap = Math.min(fl.g0 + 0.6 + s * F.rise, fl.gL + (fl.L - s) * F.glide);
    if (need > cap) return null;
  }
  return fl;
}

// where to fly: away from the threat (fanned out a little), landing on dry open ground not too far from home
function planFlight(W, m) {
  const K = m.K;
  const F = K.fly;
  const h = m.herd;
  const ax = m.x - m.from.x;
  const az = m.z - m.from.z;
  const away = Math.atan2(ax, az);
  const fan = (W.rand() - 0.5) * 0.6;
  const D0 = F.dist[0] + W.rand() * (F.dist[1] - F.dist[0]);
  const tries = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.2, -2.2];
  for (const off of tries) {
    for (const k of [1, 0.75, 0.55]) {
      const a = away + fan + off;
      const tx = m.x + Math.sin(a) * D0 * k;
      const tz = m.z + Math.cos(a) * D0 * k;
      if (Math.hypot(tx - h.x, tz - h.z) > F.leash) continue;
      const fl = flightTo(W, m, tx, tz);
      if (fl) return fl;
    }
  }
  // (every way off is blocked: any flight round it, as far from the threat as it can get)
  let best = null;
  let bd = -1;
  for (let i = 0; i < 16; i++) {
    for (const R of [30, 18]) {
      const a = (i / 16) * TAU;
      const tx = m.x + Math.sin(a) * R;
      const tz = m.z + Math.cos(a) * R;
      const d = Math.hypot(tx - m.from.x, tz - m.from.z);
      if (d <= bd || Math.hypot(tx - h.x, tz - h.z) > F.leash) continue;
      const fl = flightTo(W, m, tx, tz);
      if (fl) {
        best = fl;
        bd = d;
        break;
      }
    }
  }
  return best;
}
// a spot near (x, z) where a bird can stand: dry, flat enough, clear of rocks down at its own height,
// and out in the open (never under a tree crown: it couldn't take off from there)
function birdSpot(world, x, z, K, max) {
  for (let R = 0; R <= max; R++) {
    const n = R ? Math.max(6, Math.round(R * 5)) : 1;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + R * 0.7;
      const px = x + Math.sin(a) * R;
      const pz = z + Math.cos(a) * R;
      if (standable(world, px, pz, K.r + 0.1, undefined, K.hy) && treeTop(world, px, pz, 0.6) === -Infinity) return { x: px, z: pz };
    }
  }
  return null;
}
// a flight to a dry standing spot near (x, z), or null
function flightTo(W, m, x, z) {
  const s = birdSpot(W.world, x, z, m.K, 4);
  if (!s || waterDepth(s.x, s.z) > 0) return null;
  return flightPlan(W, m, s.x, s.z);
}

function flyStep(W, m, dt) {
  const F = m.K.fly;
  const fl = m.fl;
  const an = m.anim;
  const rem = fl.L - fl.s;
  // speed: bursts off, cruises, slows right down to land
  const vmax = Math.min(fl.cruise, 0.35 + rem * 1.3);
  fl.v += (vmax - fl.v) * easeK(fl.s < 5 ? 5 : 3, dt);
  fl.v = Math.min(fl.v, vmax); // (coming in, it always slows in time: a soft touchdown)
  fl.s = Math.min(fl.L, fl.s + fl.v * dt);
  curve(fl, uAt(fl, fl.s), _c);
  const g = groundHeight(_c.x, _c.z);
  // how high: cruise height over the ground (and the trees) just ahead, never above what the climb / glide allow
  fl.needT -= dt;
  if (fl.needT <= 0) {
    fl.needT = 0.1;
    let need = -Infinity;
    for (let k = 0; k <= 12; k += 3) {
      curve(fl, uAt(fl, Math.min(fl.L, fl.s + k)), _c2);
      need = Math.max(need, groundHeight(_c2.x, _c2.z) + fl.h, overTop(W.world, _c2.x, _c2.z, 1) + 1);
    }
    fl.need = need;
  }
  // yf = where it would fly (climbing / sinking eased in and out); what it really does is kept under
  // the climb-out and glide-in lines, blended smoothly onto them (no kinks)
  const want = clamp((fl.need - fl.yf) * 4, -F.climb * 0.8, F.climb);
  fl.vy += (want - fl.vy) * easeK(10, dt);
  fl.yf += fl.vy * dt;
  const was = fl.y;
  fl.y = Math.max(g, smin(smin(fl.yf, fl.g0 + 0.6 + fl.s * F.rise, 0.6), fl.gL + rem * F.glide, 1));
  // (it turns into the flight line quickly, not in one jump)
  const turn = clamp(wrap(Math.atan2(-_c.dx, -_c.dz) - m.yaw), -9 * dt, 9 * dt);
  m.yaw = wrap(m.yaw + turn);
  const yaw = m.yaw;
  m.x = _c.x;
  m.z = _c.z;
  m.y = g;
  m.air = Math.max(0, fl.y - g);
  m.vx = -Math.sin(yaw) * fl.v;
  m.vz = -Math.cos(yaw) * fl.v;
  // wings: hard flapping taking off and climbing; at cruise, bursts of flaps between glides
  fl.flapT -= dt;
  if (fl.flapT <= 0) {
    fl.flapOn = !fl.flapOn;
    fl.flapT = fl.flapOn ? 0.5 + W.rand() * 0.4 : 0.6 + W.rand() * 0.6;
  }
  const climbing = (fl.y - was) / dt > 1 || fl.s < 6;
  const landing = smooth01(1 - rem / 5);
  an.fly += (1 - an.fly) * easeK(8, dt);
  an.flap += ((climbing || fl.flapOn ? 1 : 0) * (1 - landing) + landing * 0.6 - an.flap) * easeK(8, dt);
  an.land = landing;
  an.bank += (clamp(turn / dt * 0.12, -0.6, 0.6) - an.bank) * easeK(4, dt);
  an.graze = 0;
  an.alert = 0;
  if (rem <= 0.01) {
    // down: crouch and keep still for a bit
    m.air = 0;
    m.fl = null;
    m.vx = m.vz = 0;
    set(m, 'alert', 2 + W.rand() * 2.5);
  }
}
const _c2 = { x: 0, z: 0, dx: 0, dz: 0 };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
// a smooth minimum (blends over k: never above either)
const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

function stepBird(W, m, p, dt, fox) {
  const K = m.K;
  const an = m.anim;
  m.t += dt;
  const ease = (k) => easeK(k, dt);
  const d = Math.hypot(p.pos.x - m.x, p.pos.z - m.z);
  const sc = scareDist(K, p);
  const dh = Math.hypot(m.herd.x - m.x, m.herd.z - m.z);
  const up = m.state === 'flush' || m.state === 'fly';
  if (!up) {
    const fd = fox && K.fox ? Math.hypot(fox.x - m.x, fox.z - m.z) : 99;
    if (d < sc) flush(W, m, p.pos.x, p.pos.z);
    else if (fd < K.fox) flush(W, m, fox.x, fox.z);
  }
  if (m.state !== 'fly') {
    an.fly += (0 - an.fly) * ease(10);
    an.flap += (0 - an.flap) * ease(10);
    an.land += (0 - an.land) * ease(4);
    an.bank += (0 - an.bank) * ease(6);
  }
  switch (m.state) {
    case 'flush': {
      // crouched for a split second, then up
      an.graze += (0 - an.graze) * ease(14);
      an.alert += (1 - an.alert) * ease(14);
      move(W, m, dt, 0);
      if (m.t >= m.until) {
        const fl = planFlight(W, m);
        if (fl) {
          m.fl = fl;
          m.state = 'fly';
          m.t = 0;
          spread(W, m, m.from.x, m.from.z);
        } else {
          // (nowhere to go: sit tight, and don't keep trying every step)
          m.noFly = W.time + 2;
          set(m, 'alert', 2);
        }
      }
      break;
    }
    case 'fly':
      flyStep(W, m, dt);
      break;
    case 'alert': {
      // frozen, crouched low (white on white)
      an.graze += (0 - an.graze) * ease(8);
      an.alert += (1 - an.alert) * ease(6);
      move(W, m, dt, 0);
      if (d < sc * K.alert) m.t = Math.min(m.t, 0.5);
      if (m.t > m.until) set(m, dh > K.home ? 'wander' : 'graze', 2 + W.rand() * 5);
      break;
    }
    case 'wander': {
      // pottering along, pecking now and then
      an.graze += ((Math.sin(m.t * 2.1 + m.side) > 0.6 ? 1 : 0) - an.graze) * ease(8);
      an.alert += (0 - an.alert) * ease(3);
      if (!m.goal) {
        const a = W.rand() * TAU;
        const rr = dh > K.home ? K.home * 0.4 : W.rand() * K.home;
        m.goal = birdSpot(W.world, m.herd.x + Math.sin(a) * rr, m.herd.z + Math.cos(a) * rr, K, 3) || { x: m.x, z: m.z };
      }
      const gd = Math.hypot(m.goal.x - m.x, m.goal.z - m.z);
      // (it keeps out in the open: never pottering in under a tree, where it couldn't take off)
      const ax = m.x + ((m.goal.x - m.x) / Math.max(gd, 1e-3)) * 0.5;
      const az = m.z + ((m.goal.z - m.z) / Math.max(gd, 1e-3)) * 0.5;
      if (gd > 0.3 && treeTop(W.world, ax, az, 0.4) > -Infinity && treeTop(W.world, m.x, m.z, 0.4) === -Infinity) {
        m.goal = null;
        set(m, 'graze', 1 + W.rand() * 3);
        break;
      }
      move(W, m, dt, an.graze > 0.5 ? 0 : K.speed.hop);
      if (d < sc * K.alert) set(m, 'alert', 1.5 + W.rand() * 2);
      else if (gd < 0.3 || m.t > (dh > K.home ? 200 : 20) || m.stuck > 2) set(m, 'graze', 2 + W.rand() * 5);
      break;
    }
    case 'graze':
    default: {
      an.graze += (1 - an.graze) * ease(5);
      an.alert += (0 - an.alert) * ease(3);
      move(W, m, dt, 0);
      if (d < sc * K.alert) set(m, 'alert', 1.5 + W.rand() * 2);
      else if (m.t > m.until) set(m, W.rand() < 0.55 || dh > K.home ? 'wander' : 'graze', 2 + W.rand() * 5);
      break;
    }
  }
  an.speed = Math.hypot(m.vx, m.vz);
}
