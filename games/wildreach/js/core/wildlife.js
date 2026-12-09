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
//  Everything is plain data + numbers so Node bots can run it
//  (tools/wildtest.mjs). render/wildlife.js draws them.
//  Events (W.events): wildFlee {kind, x, z} (once per group scare).
// =============================================================

import { groundHeight, groundNormal, START } from './terrain.js';
import { rng, steerTo, walk, spotNear } from './walker.js';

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
      const s = spotNear(world, hx + Math.sin(a) * rr, hz + Math.cos(a) * rr, K.r + 0.1, 6, null, ny) || spotNear(world, hx, hz, K.r + 0.1, 12, null, ny) || { x: hx, z: hz };
      const m = {
        kind: h.kind, K, herd, id: `${h.kind}${W.list.length}`, stag: h.kind === 'deer' && i === 0, // (one stag with antlers per herd)
        x: s.x, y: groundHeight(s.x, s.z), z: s.z, px: s.x, py: 0, pz: s.z, yaw: W.rand() * TAU, pyaw: 0,
        vx: 0, vz: 0, steer: 0, side: W.rand() < 0.5 ? -1 : 1, steerT: 0, hy: K.hy, ny, push: K.push, solid: K.solid,
        state: 'graze', t: 0, until: 1 + W.rand() * 4, goal: null, from: null, zigT: 0, stuck: 0,
        anim: { speed: 0, graze: 1, alert: 0 },
      };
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
      if (far) {
        m.anim.speed = 0;
        continue;
      }
      stepOne(W, m, p, dt, fox);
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
