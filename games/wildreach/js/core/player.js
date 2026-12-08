// =============================================================
//  PLAYER — how the explorer moves (no DOM: Node tests + bots use it)
// =============================================================
//  States:
//   ground  walking / running / sprinting (slides down too-steep slopes)
//   air     jumping or falling
//   glide   the Windleaf glider is open: slow fall, fast forward
//   climb   stuck to a steep slope or a ruin wall
//   mantle  pulling yourself up over a ledge
//   swim    floating in deep water
//   down    knocked out (the game respawns you)
//
//  Input (set by the keyboard OR a bot):
//   ax, ay     -1..1  right / forward (on a wall: right / up)
//   camYaw     which way "forward" points (radians, 0 = -z)
//   sprint     held
//   jump       pressed THIS step (one-shot)
//   drop       pressed THIS step (let go of a wall)
//
//  All the feel numbers live in TUNING.
// =============================================================

import { groundHeight, groundNormal, smoothNormal, SEA } from './terrain.js';
import { propTop, propPush, crownRadius, capTop } from './colliders.js';
import { stepActions } from './actions.js';

export const TUNING = {
  radius: 0.35,
  height: 1.75,
  run: 5.4,
  sprint: 8.8,
  accel: 42, // m/s² on the ground
  airAccel: 10,
  turn: 11, // how fast you face where you walk
  jumpV: 7.3,
  gravity: 24,
  maxFall: 60,
  step: 0.55, // you can walk up a ledge this tall
  walkable: 0.66, // ground normal.y needed to stand (≈ 49° slope)
  slide: 16, // sliding down too-steep slopes
  slideMax: 6, // m/s, top sliding speed
  cliff: 0.42, // ground normal.y below this (≈ 65°) is a cliff: you fall off it instead of sliding

  climbUp: 2.3,
  climbSide: 2.0,
  climbJump: 2.8, // metres per wall-leap
  climbJumpTime: 0.3,
  regrab: 0.45, // after letting go you can't grab again for this long

  glideFall: 2.3, // m/s down
  glideSpeed: 10.5, // m/s forward
  glideTurn: 1.9, // rad/s
  glideMinHeight: 1.8, // need this much air under you to open the glider

  swimDepth: 1.3, // water deeper than this = swim
  swimSpeed: 2.7,
  swimSprint: 4.4,

  stamina: {
    max: 100,
    sprint: 14,
    climb: 7, // per second while moving on a wall
    hang: 1.5, // per second hanging still
    climbJump: 18,
    glide: 3.5,
    swimSprint: 14,
    regen: 40,
    regenDelay: 0.7,
    windedRegen: 24,
    windedUntil: 0.35, // once winded you must refill to 35% before using stamina again
  },
  fall: { safe: 22, perMps: 6 }, // landing faster than 22 m/s (≈10 m fall) hurts
  health: { max: 100, regen: 3, regenDelay: 6 },

  sneak: { speed: 2.3 }, // m/s, crouched (quiet, and harder to notice)
  // the Dawnstaff and friends (see actions.js)
  combat: {
    // the 3-hit combo: dur = whole swing, hit = when it lands, chain = when a queued press starts the
    // next one, reach / arc = how far / how wide it hits, lunge = a step into it (m/s)
    swings: [
      { dur: 0.46, hit: 0.17, chain: 0.25, reach: 2.4, arc: 2.0, dmg: 20, push: 4, lunge: 2.6 },
      { dur: 0.46, hit: 0.17, chain: 0.25, reach: 2.4, arc: 2.0, dmg: 20, push: 4, lunge: 2.6 },
      { dur: 0.74, hit: 0.35, chain: 9, reach: 2.7, arc: 1.4, dmg: 38, push: 8, lunge: 3.4 },
    ],
    comboGap: 0.4, // press again this soon after a swing ends and the combo carries on
    moveSlow: 0.3, // walking speed while swinging
    // hold the right button: min = shortest charge that bursts, full = full power
    charge: { min: 0.5, full: 1.2, cost: 30, r0: 3.4, r1: 5.6, dmg0: 30, dmg1: 60, push: 10, dur: 0.5, slow: 0.35 },
    // safe for this long after starting a roll
    roll: { dur: 0.6, speed: 9, cost: 18, safe1: 0.42, buffer: 0.35 },
    // elev = throwing angle at the usual camera pitch; gravity for stones
    throw: { dur: 0.42, release: 0.16, speed: 19, elev: 0.42, gravity: 18, cool: 0.5, slow: 0.45 },
    hit: { dur: 0.38 }, // flinching after being struck
    lower: 0.45, // bringing the staff down after unbinding a seal
    sheathe: 5, // the staff goes back on your back this long after the last fight move
  },
};

const T = TUNING;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createPlayer(world, x, z) {
  const y = support(world, x, z, 1e9).h;
  return {
    pos: { x, y, z },
    vel: { x: 0, y: 0, z: 0 },
    yaw: 0,
    state: 'ground',
    stamina: T.stamina.max,
    staminaMax: T.stamina.max,
    winded: false,
    staminaUsedAt: -9,
    health: T.health.max,
    healthMax: T.health.max,
    hurtAt: -99,
    safeUntil: -9, // can't be hurt until then (dodge roll)
    time: 0,
    regrabT: 0,
    climb: null, // { kind: 'terrain' | 'box', n: {x,y,z}, box, u, jumpT, moving }
    mantle: null, // { from, to, t }
    airTime: 0,
    onProp: null, // the rock / log / stump you stand on (you follow it down its side)
    under: null, // the block / rock / log under you last step (null = the land)
    lift: 0, // how high above the bare ground we stand (on a block or a rock)
    coyote: -9, // when we last walked off an edge
    jumpBuf: -9, // when jump was pressed just before landing
    smooth: { x: 0, y: 0, z: 0 }, // jumps in position the renderer should ease out (steps, corners, grabs)
    fallPeak: y,
    lastSafe: { x, y, z },
    events: [],
    sprinting: false,
    sliding: false, // sliding down a too-steep slope (for the animation)
    // the Dawnstaff, sneaking, rolling, throwing (actions.js)
    staff: false, // found it yet?
    staffOut: false, // in your hand (otherwise on your back)
    act: null, // what you're doing now
    sneak: false,
    moveMul: 1,
    comboN: 0,
    comboEnd: -9,
    fightAt: -99,
    thrownAt: -9,
    strikes: [], // swings / bursts / stones this step (for combat.js)
    aimHelp: null, // a nearby enemy to turn a swing toward ({x, z}, set by the creature sim)
    // one-shot presses: jump, drop, attack, roll, sneak (toggle), charge / aim (start), use (E); held: chargeHeld, aimHeld, useHeld
    input: { ax: 0, ay: 0, camYaw: 0, camPitch: 0.28, sprint: false, jump: false, drop: false, attack: false, charge: false, chargeHeld: false, roll: false, sneak: false, aim: false, aimHeld: false, use: false, useHeld: false },
  };
}

// ---------------------------------------------------------------
//  What's under your feet: terrain, or the top of a ruin block
// ---------------------------------------------------------------
const nTmp2 = { x: 0, y: 1, z: 0 };
const nTmp = { x: 0, y: 1, z: 0 };
const UP = { x: 0, y: 1, z: 0 };
const _gn = { x: 0, y: 1, z: 0 };
const PAD = 0.25; // how far past your centre your feet reach onto a rock / log / stump
const PO = { nx: 0, nz: 0 }; // scratch: the way out of a prop

// the tent is an A-frame: its height at local lx (across the ridge), its half-width at height y
const roofTop = (b, lx) => b.roof.y0 + b.roof.h * Math.max(0, 1 - Math.abs(lx) / b.roof.w);
const roofHalf = (b, y) => b.roof.w * (1 - (y - b.roof.y0) / b.roof.h);
function roofNormal(b, x, z) {
  const lx = (x - b.x) * b.cos - (z - b.z) * b.sin;
  const k = (Math.sign(lx) || 1) * (b.roof.h / b.roof.w);
  const l = Math.hypot(k, 1);
  return { x: (k * b.cos) / l, y: 1 / l, z: (-k * b.sin) / l };
}

// for the hero's feet: what you'd stand on at (x, z) near height feetY → { h, box, prop } (both null = bare ground)
export function footing(world, x, z, feetY) {
  return support(world, x, z, feetY);
}

// `on` = the rock / log you're standing on right now: you keep following it down its side
function support(world, x, z, feetY, on = null) {
  let h = groundHeight(x, z);
  let box = null;
  let prop = null;
  for (const b of world.boxes) {
    if (Math.abs(x - b.x) > b.r + 0.5 || Math.abs(z - b.z) > b.r + 0.5) continue;
    let top = b.y + b.hy;
    if (top <= h) continue;
    const dx = x - b.x;
    const dz = z - b.z;
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    if (b.roof) {
      // the tent's canvas: only right under your centre (it's steep, you'll slide off it)
      if (Math.abs(lz) > b.hz || Math.abs(lx) >= b.roof.w) continue;
      top = roofTop(b, lx);
      if (top > feetY + T.step || top <= h) continue;
      h = top;
      box = b;
      continue;
    }
    if (top > feetY + T.step) continue;
    const pad = T.radius * 0.85; // your feet reach about as far as your body
    if (Math.abs(lx) <= b.hx + pad && Math.abs(lz) <= b.hz + pad) {
      h = top;
      box = b;
    }
  }
  // tops of rocks (domes), logs and stumps: the highest bit right under your feet.
  // Bushes and the campfire have a soft round top: you can land on it, then you slide off
  if (world.trunks) {
    for (const t of world.trunks(x, z)) {
      if ((!t.stand && !t.round) || t.top <= h || (t !== on && t.top > feetY + T.step)) continue; // too tall to step onto from here
      const top = t.stand ? propTop(t, x, z, PAD) : capTop(t, x, z, T.radius);
      if (top > h && top <= feetY + T.step) {
        h = top;
        prop = t;
        box = null;
      }
    }
  }
  return { h, box, prop };
}

// a ruin block that a body (radius r, feet at y, `h` tall) at (x, z) would overlap (skip = ignore this one)
function blockAt(world, x, y, z, r, skip = null, h = T.height - 0.1) {
  for (const b of world.boxes) {
    if (b === skip) continue;
    const dx = x - b.x;
    const dz = z - b.z;
    if (Math.abs(dx) > b.r + r || Math.abs(dz) > b.r + r) continue;
    if (y + h <= b.y - b.hy || y >= b.y + b.hy - 0.03) continue;
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    let hx = b.hx;
    let rr = r;
    if (b.roof) {
      hx = roofHalf(b, y + 0.1); // the tent narrows toward its ridge
      if (hx <= 0) continue;
      if (y > b.roof.y0 + 0.15) rr = Math.min(r, 0.05);
    }
    const ox = Math.max(0, Math.abs(lx) - hx);
    const oz = Math.max(0, Math.abs(lz) - b.hz);
    if (ox * ox + oz * oz < rr * rr) return b;
  }
  return null;
}
// a tree trunk, bush (or the side of a rock / log) that a body (radius r, feet at y) would overlap
function trunkAt(world, x, y, z, r) {
  if (!world.trunks) return null;
  for (const t of world.trunks(x, z)) {
    if (t.stand) {
      if (y >= t.top - 0.05) continue;
      if (propPush(t, x, z, y + 0.05, r, PO) > 0) return t;
    } else {
      if (y > t.y + t.h || y + T.height < t.y) continue;
      if (propPush(t, x, z, y, r, PO) > 0) return t;
    }
  }
  return null;
}

export function waterDepth(x, z) {
  return SEA - groundHeight(x, z);
}

// ---------------------------------------------------------------
//  Stamina
// ---------------------------------------------------------------
function useStamina(p, amount) {
  if (amount <= 0) return true;
  if (p.winded) return false;
  p.stamina -= amount;
  p.staminaUsedAt = p.time;
  if (p.stamina <= 0) {
    p.stamina = 0;
    p.winded = true;
    p.events.push({ type: 'winded' });
    return false;
  }
  return true;
}
const canUse = (p) => !p.winded && p.stamina > 0;

function regen(p, dt) {
  if (p.time - p.staminaUsedAt < T.stamina.regenDelay) return;
  p.stamina = Math.min(p.staminaMax, p.stamina + (p.winded ? T.stamina.windedRegen : T.stamina.regen) * dt);
  if (p.winded && p.stamina >= p.staminaMax * T.stamina.windedUntil) p.winded = false;
}

export function hurt(p, amount, why) {
  if (amount <= 0 || p.state === 'down') return false;
  if (p.time < p.safeUntil && why !== 'fall') return false; // mid-roll: it missed
  p.health = Math.max(0, p.health - amount);
  p.hurtAt = p.time;
  p.events.push({ type: 'hurt', amount, why });
  if (p.health <= 0) {
    p.state = 'down';
    p.vel.x = p.vel.z = 0;
    p.events.push({ type: 'ko', why });
  }
  return true;
}

// ---------------------------------------------------------------
//  Walls: terrain that's too steep, and ruin blocks
// ---------------------------------------------------------------
// find the spot between (ax,az) [ground below y] and (bx,bz) [ground above y] where the ground = y
function findWall(ax, az, bx, bz, y) {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 14; i++) {
    const m = (lo + hi) / 2;
    if (groundHeight(ax + (bx - ax) * m, az + (bz - az) * m) < y) lo = m;
    else hi = m;
  }
  return { x: ax + (bx - ax) * lo, z: az + (bz - az) * lo };
}

// push the player's body out of ruin blocks, tree trunks, rocks and logs; returns the last wall touched
function collideObstacles(world, p, mvx, mvz) {
  let hit = null;
  const r = T.radius;
  const feet = p.pos.y;
  for (const b of world.boxes) {
    const dx = p.pos.x - b.x;
    const dz = p.pos.z - b.z;
    if (Math.abs(dx) > b.r + r || Math.abs(dz) > b.r + r) continue;
    const bot = b.y - b.hy;
    const top = b.y + b.hy;
    if (feet >= top - 0.05 || feet + T.height <= bot) continue;
    let hx = b.hx;
    let rb = r;
    if (b.roof) {
      // the tent: an A-frame that narrows toward the ridge. Up on the canvas only your feet count
      hx = roofHalf(b, feet + 0.1);
      if (hx <= 0) continue;
      if (feet > b.roof.y0 + 0.15) rb = 0.05;
    } else if (feet > top - T.step && p.state === 'ground') continue; // we'll step up onto it
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    const cx = clamp(lx, -hx, hx);
    const cz = clamp(lz, -b.hz, b.hz);
    let ox = lx - cx;
    let oz = lz - cz;
    let d = Math.hypot(ox, oz);
    if (d >= rb) continue;
    let face;
    if (d < 1e-6) {
      // centre inside the block: leave by the nearest side
      const px = hx - Math.abs(lx);
      const pz = b.hz - Math.abs(lz);
      if (px < pz) {
        ox = Math.sign(lx) || 1;
        oz = 0;
        d = -px;
      } else {
        ox = 0;
        oz = Math.sign(lz) || 1;
        d = -pz;
      }
      face = { ox, oz };
    } else {
      ox /= d;
      oz /= d;
      face = { ox, oz };
    }
    const push = rb - d;
    // back to world space
    const wx = face.ox * b.cos + face.oz * b.sin;
    const wz = -face.ox * b.sin + face.oz * b.cos;
    p.pos.x += wx * push;
    p.pos.z += wz * push;
    // stop moving into it
    const vn = p.vel.x * wx + p.vel.z * wz;
    if (vn < 0) {
      p.vel.x -= wx * vn;
      p.vel.z -= wz * vn;
    }
    const into = -(mvx * wx + mvz * wz);
    const flat = Math.abs(face.ox) < 1e-6 || Math.abs(face.oz) < 1e-6; // a side, not a corner
    if (!hit || into > hit.into) hit = { box: b, nx: wx, nz: wz, into, flat, lx: lx, lz: lz };
  }
  // things out in the wild (see colliders.js): tree trunks and big bushes block you; rocks, logs and
  // stumps block you too unless you can step up onto them. Tree crowns only matter while you fly.
  if (world.trunks) {
    const st = p.state;
    const flying = st === 'glide' || (st === 'air' && p.vel.y < 0);
    const near = world.trunks(p.pos.x, p.pos.z);
    // pass 0: leafy crowns (soft), pass 1: everything hard (so the hard things always win)
    for (let pass = flying ? 0 : 1; pass < 2; pass++) {
      for (const t of near) {
        let depth = 0;
        if (pass === 0) {
          if (t.crown0 === undefined || (st === 'air' && feet <= t.crown0 - 0.3)) continue;
          let R = 0;
          for (const k of [0.1, 0.9, 1.6]) R = Math.max(R, crownRadius(t, feet + k));
          const dx = p.pos.x - t.x;
          const dz = p.pos.z - t.z;
          const d = Math.hypot(dx, dz);
          if (R > 0 && d > 1e-6 && d < R + 0.25) {
            depth = R + 0.25 - d;
            PO.nx = dx / d;
            PO.nz = dz / d;
          }
        } else if (t.stand) {
          if (feet >= t.top - 0.05) continue; // on top of it
          const low = t.top <= feet + T.step; // low enough to step up onto
          if (low && st === 'ground') continue;
          // a low one only stops your feet (you'll land on it); a tall one stops your whole body
          depth = low ? propPush(t, p.pos.x, p.pos.z, feet + 0.05, PAD, PO) : propPush(t, p.pos.x, p.pos.z, feet - 0.1, r, PO);
        } else {
          if (feet > t.y + t.h || feet + T.height < t.y - 1) continue;
          // (a bush's round top pushes you up and off it: standing on it, you're right on its surface)
          depth = propPush(t, p.pos.x, p.pos.z, t.round ? feet + 0.02 : feet, r, PO);
        }
        if (depth <= 0) continue;
        // walking into something never gets you deeper than one step; a deep overlap only happens when
        // you drop in from above (into a tree crown), so slide out of that over a few steps
        const push = Math.min(depth, 0.16);
        p.pos.x += PO.nx * push;
        p.pos.z += PO.nz * push;
        const vn = p.vel.x * PO.nx + p.vel.z * PO.nz;
        if (vn < 0) {
          p.vel.x -= PO.nx * vn;
          p.vel.z -= PO.nz * vn;
        }
      }
    }
  }
  return hit;
}

// move sideways, sliding along terrain walls. Returns the terrain wall hit (or null).
function moveFlat(world, p, dx, dz, airborne = false) {
  let wall = null;
  for (let pass = 0; pass < 2; pass++) {
    if (Math.abs(dx) < 1e-7 && Math.abs(dz) < 1e-7) break;
    const nx = p.pos.x + dx;
    const nz = p.pos.z + dz;
    const s = support(world, nx, nz, p.pos.y, p.state === 'ground' ? p.onProp : null);
    const rise = s.h - p.pos.y;
    let blocked = false;
    let n = null;
    if (!s.box) {
      // too steep to walk up? We look at how fast the ground actually rises under this step, and
      // whether the area around is steep (a sharp little lip on a gentle slope is just a step, but
      // a flat little patch in a cliff doesn't let you run up the cliff)
      const len = Math.hypot(dx, dz) || 1;
      const steepRise = rise > len * 1.25 + 0.04;
      if (rise > T.step) blocked = true;
      else if (!airborne && steepRise) {
        // a lip ends quickly; a wall keeps going up just ahead
        const ahead = groundHeight(nx + (dx / len) * 0.6, nz + (dz / len) * 0.6) - p.pos.y;
        if (ahead > T.step + 0.5 || smoothNormal(nx, nz, 0.75, nTmp2).y < T.walkable) blocked = true;
      }
      if (airborne && rise > 0.02) blocked = true; // in the air: any ground above our feet is a wall
    } else if (rise > T.step) blocked = true;
    if (!blocked) {
      p.pos.x = nx;
      p.pos.z = nz;
      return wall;
    }
    // slide along it: remove the part of the move that goes into the slope
    const sn = smoothNormal(nx, nz, 0.75, { x: 0, y: 0, z: 0 });
    const hl = Math.hypot(sn.x, sn.z) || 1;
    const hx = sn.x / hl;
    const hz = sn.z / hl;
    // remember the wall we pushed into most directly (the first pass), not the one we slid along
    const w = { kind: 'terrain', hx, hz, tx: nx, tz: nz, into: -(dx * hx + dz * hz) / (Math.hypot(dx, dz) || 1) };
    if (!wall || w.into > wall.into) wall = w;
    const into = dx * hx + dz * hz;
    if (into < 0) {
      dx -= hx * into;
      dz -= hz * into;
      const vn = p.vel.x * hx + p.vel.z * hz;
      if (vn < 0) {
        p.vel.x -= hx * vn;
        p.vel.z -= hz * vn;
      }
    } else break;
  }
  return wall;
}

// ---------------------------------------------------------------
//  Grabbing walls
// ---------------------------------------------------------------
function canGrab(p) {
  return p.regrabT <= 0 && canUse(p);
}

function grabTerrain(p, wall) {
  const o = { ...p.pos };
  // put our feet ON the rock face, at our current height
  const at = findWall(p.pos.x, p.pos.z, wall.tx, wall.tz, p.pos.y + (p.state === 'ground' ? 0.25 : 0));
  p.pos.x = at.x;
  p.pos.z = at.z;
  p.pos.y = groundHeight(at.x, at.z);
  let n = smoothNormal(at.x, at.z, 0.75, { x: 0, y: 0, z: 0 });
  if (n.y >= T.walkable) {
    // right at the foot of a wall the smoothing takes in the flat ground too: look a little further in
    const dx = wall.tx - at.x;
    const dz = wall.tz - at.z;
    const dl = Math.hypot(dx, dz) || 1;
    const n2 = smoothNormal(at.x + (dx / dl) * 0.35, at.z + (dz / dl) * 0.35, 0.4, { x: 0, y: 0, z: 0 });
    if (n2.y >= T.walkable || groundHeight(at.x + (dx / dl) * 0.35, at.z + (dz / dl) * 0.35) < p.pos.y + 0.3) {
      Object.assign(p.pos, o);
      return false; // not actually a wall here
    }
    n = n2;
  }
  eased(p, o.x, o.y, o.z);
  p.climb = { kind: 'terrain', n, jumpT: 0, moving: false };
  enter(p, 'climb');
  p.vel.x = p.vel.y = p.vel.z = 0;
  p.yaw = Math.atan2(n.x, n.z); // face the wall
  p.events.push({ type: 'grab' });
  return true;
}

function grabBox(p, hit) {
  const b = hit.box;
  if (!b.climb || !hit.flat) return false;
  // which face, in the block's own frame
  const fx = Math.abs(hit.lx) > b.hx - 1e-3 ? Math.sign(hit.lx) : 0;
  const fz = fx ? 0 : Math.sign(hit.lz) || 1;
  if (p.pos.y >= b.y + b.hy - 0.4) return false; // just step / mantle instead
  p.climb = { kind: 'box', box: b, fx, fz, n: faceNormal(b, fx, fz), jumpT: 0, moving: false };
  const o = { ...p.pos };
  snapToFace(p);
  eased(p, o.x, o.y, o.z);
  enter(p, 'climb');
  p.vel.x = p.vel.y = p.vel.z = 0;
  p.yaw = Math.atan2(p.climb.n.x, p.climb.n.z);
  p.events.push({ type: 'grab' });
  return true;
}

// the outward normal (world) of face (fx, fz) of block b
function faceNormal(b, fx, fz) {
  return { x: fx * b.cos + fz * b.sin, y: 0, z: -fx * b.sin + fz * b.cos };
}
const FACE_OFF = T.radius + 0.01; // body centre distance from the face while climbing
const EDGE = 0.15; // how close to a face's side edge the body centre may get

// keep the body against the block face. Returns how far past the face's side edge
// the body tried to go (+ = to the climber's right, - = left, 0 = still on the face).
function snapToFace(p) {
  const c = p.climb;
  const b = c.box;
  const dx = p.pos.x - b.x;
  const dz = p.pos.z - b.z;
  let lx = dx * b.cos - dz * b.sin;
  let lz = dx * b.sin + dz * b.cos;
  let over = 0;
  if (c.fx) {
    lx = c.fx * (b.hx + FACE_OFF);
    const lim = Math.max(0, b.hz - EDGE);
    const cl = clamp(lz, -lim, lim);
    over = (lz - cl) * -c.fx; // "right" on an x face runs along -fx * z
    lz = cl;
  } else {
    lz = c.fz * (b.hz + FACE_OFF);
    const lim = Math.max(0, b.hx - EDGE);
    const cl = clamp(lx, -lim, lim);
    over = (lx - cl) * c.fz; // "right" on a z face runs along +fz * x
    lx = cl;
  }
  p.pos.x = b.x + lx * b.cos + lz * b.sin;
  p.pos.z = b.z - lx * b.sin + lz * b.cos;
  return over;
}

// put the climber on face (fx, fz) of block b, `lat` metres along it (+ = climber's right), at the current height
function setFace(p, b, fx, fz) {
  const c = p.climb;
  c.box = b;
  c.fx = fx;
  c.fz = fz;
  c.n = faceNormal(b, fx, fz);
  p.yaw = Math.atan2(c.n.x, c.n.z);
}

// climbing sideways past an outside corner: swing round onto the next face of the same block
function wrapCorner(world, p, dir) {
  const c = p.climb;
  const b = c.box;
  const save = { x: p.pos.x, z: p.pos.z, fx: c.fx, fz: c.fz, n: c.n, yaw: p.yaw };
  // right of face (fx, fz) is the face (fz, -fx); left is (-fz, fx)
  const nfx = dir > 0 ? c.fz : -c.fz;
  const nfz = dir > 0 ? -c.fx : c.fx;
  // stand at the corner end of the new face
  const lx = nfx ? nfx * (b.hx + FACE_OFF) : c.fx * Math.max(0, b.hx - EDGE);
  const lz = nfz ? nfz * (b.hz + FACE_OFF) : c.fz * Math.max(0, b.hz - EDGE);
  const x = b.x + lx * b.cos + lz * b.sin;
  const z = b.z - lx * b.sin + lz * b.cos;
  if (blockAt(world, x, p.pos.y + 0.05, z, 0.3, b) || trunkAt(world, x, p.pos.y + 0.05, z, 0.3)) return false;
  if (groundHeight(x, z) > p.pos.y + 0.3) return false; // the ground is in the way
  setFace(p, b, nfx, nfz);
  p.pos.x = x;
  p.pos.z = z;
  eased(p, save.x, p.pos.y, save.z);
  if (!Number.isFinite(p.pos.x)) Object.assign(p.pos, save);
  p.events.push({ type: 'corner' });
  return true;
}

// a face of block `other` that lines up with the one we're on (a beam resting on a pillar,
// battlements on a tower, the pillar under a beam): carry on climbing on it instead.
// back = how far the face may be set back behind ours (it sticks out up to 0.75 m)
function climbOnto(world, p, other, back = 0.2) {
  const c = p.climb;
  if (!other.climb || other === c.box) return false;
  for (const [fx, fz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const n = faceNormal(other, fx, fz);
    if (n.x * c.n.x + n.z * c.n.z < 0.94) continue;
    // where is that face, measured out from our body along the normal?
    const half = fx ? other.hx : other.hz;
    const fxw = other.x + n.x * half;
    const fzw = other.z + n.z * half;
    const gap = (p.pos.x - fxw) * n.x + (p.pos.z - fzw) * n.z; // our distance in front of that face
    if (gap < FACE_OFF - 0.75 || gap > FACE_OFF + back) continue;
    // are we within its width?
    const dx = p.pos.x - other.x;
    const dz = p.pos.z - other.z;
    const lx = dx * other.cos - dz * other.sin;
    const lz = dx * other.sin + dz * other.cos;
    const lat = fx ? Math.abs(lz) - other.hz : Math.abs(lx) - other.hx;
    if (lat > -0.05) continue;
    const save = { x: p.pos.x, z: p.pos.z, box: c.box, fx: c.fx, fz: c.fz, n: c.n, yaw: p.yaw };
    setFace(p, other, fx, fz);
    snapToFace(p);
    if (!blockAt(world, p.pos.x, p.pos.y + 0.05, p.pos.z, 0.3, other) && groundHeight(p.pos.x, p.pos.z) < p.pos.y + 0.3) {
      eased(p, save.x, p.pos.y, save.z);
      p.events.push({ type: 'shift' });
      return true;
    }
    Object.assign(p.pos, { x: save.x, z: save.z });
    Object.assign(c, { box: save.box, fx: save.fx, fz: save.fz, n: save.n });
    p.yaw = save.yaw;
  }
  return false;
}

// climbing down off the bottom of a raised block (a beam): find the block under it to climb onto
function climbDownOnto(world, p) {
  const c = p.climb;
  const y = p.pos.y + 0.1;
  for (const b of world.boxes) {
    if (b === c.box || !b.climb) continue;
    if (y > b.y + b.hy || y < b.y - b.hy) continue;
    if (Math.abs(p.pos.x - b.x) > b.r + 1.2 || Math.abs(p.pos.z - b.z) > b.r + 1.2) continue;
    if (climbOnto(world, p, b, 0.5)) return true;
  }
  return false;
}

// where to stand after pulling up onto block b (null if there's no room up there)
function boxLedgeSpot(world, p, b) {
  const c = p.climb;
  const n = c.n;
  const top = b.y + b.hy;
  const depth = (c.fx ? b.hx : b.hz) * 2; // how deep the top is, front to back
  const into = FACE_OFF + Math.min(0.55, depth / 2); // from our body to the standing spot
  const rx = n.z;
  const rz = -n.x;
  for (const side of [0, 0.4, -0.4, 0.8, -0.8]) {
    const x = p.pos.x - n.x * into + rx * side;
    const z = p.pos.z - n.z * into + rz * side;
    // still on this block's top?
    const dx = x - b.x;
    const dz = z - b.z;
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    if (Math.abs(lx) > b.hx + 0.05 || Math.abs(lz) > b.hz + 0.05) continue;
    if (blockAt(world, x, top + 0.02, z, 0.3, b) || trunkAt(world, x, top + 0.02, z, 0.3)) continue;
    if (groundHeight(x, z) > top + 0.3) continue;
    const s = support(world, x, z, top + 0.1);
    return { x, y: Math.max(top, s.h), z };
  }
  return null;
}

// the body jumped from (ox, oy, oz) to where it is now on purpose (a step up, swinging round a
// corner, grabbing a wall...): the renderer eases that jump out over a moment instead of popping
function eased(p, ox, oy, oz) {
  const s = p.smooth;
  s.x += ox - p.pos.x;
  s.y += oy - p.pos.y;
  s.z += oz - p.pos.z;
  if (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z) > 3) s.x = s.y = s.z = 0; // a real teleport: don't ease that
}

function enter(p, state) {
  if (p.state === state) return;
  const from = p.state;
  p.state = state;
  if (state === 'ground') p.lift = p.pos.y - groundHeight(p.pos.x, p.pos.z);
  else {
    p.onProp = null;
    p.sliding = false;
  }
  if (state === 'air') {
    p.airTime = 0;
    p.fallPeak = p.pos.y;
  }
  if (state === 'glide') p.events.push({ type: 'glideOpen' });
  if (from === 'glide') p.events.push({ type: 'glideClose' });
}

function letGo(p, push = 1.5) {
  const n = p.climb.n;
  const hl = Math.hypot(n.x, n.z) || 1;
  // step our body off the wall so we're not inside it
  if (p.climb.kind === 'terrain') {
    const ox = p.pos.x;
    const oz = p.pos.z;
    p.pos.x += (n.x / hl) * (T.radius + 0.05);
    p.pos.z += (n.z / hl) * (T.radius + 0.05);
    eased(p, ox, p.pos.y, oz);
  }
  p.vel.x = (n.x / hl) * push;
  p.vel.z = (n.z / hl) * push;
  p.vel.y = 0;
  p.climb = null;
  p.regrabT = T.regrab;
  enter(p, 'air');
}

// ---------------------------------------------------------------
//  The step
// ---------------------------------------------------------------
export function stepPlayer(world, p, dt) {
  p.time += dt;
  p.regrabT = Math.max(0, p.regrabT - dt);
  const inp = p.input;
  // which way the stick points in the world
  const fx = -Math.sin(inp.camYaw);
  const fz = -Math.cos(inp.camYaw);
  let wx = fx * inp.ay + Math.cos(inp.camYaw) * inp.ax;
  let wz = fz * inp.ay - Math.sin(inp.camYaw) * inp.ax;
  const wl = Math.hypot(wx, wz);
  if (wl > 1) {
    wx /= wl;
    wz /= wl;
  }
  const mag = Math.min(1, wl);
  stepActions(p, dt, wx, wz, mag, T, useStamina, canUse);

  switch (p.state) {
    case 'ground':
      stepGround(world, p, dt, wx, wz, mag);
      break;
    case 'air':
      stepAir(world, p, dt, wx, wz, mag);
      break;
    case 'glide':
      stepGlide(world, p, dt, wx, wz, mag);
      break;
    case 'climb':
      stepClimb(world, p, dt);
      break;
    case 'mantle':
      stepMantle(world, p, dt);
      break;
    case 'swim':
      stepSwim(world, p, dt, wx, wz, mag);
      break;
    default:
      break;
  }

  // health comes back slowly when you haven't been hurt for a while
  if (p.state !== 'down' && p.time - p.hurtAt > T.health.regenDelay) p.health = Math.min(p.healthMax, p.health + T.health.regen * dt);
  inp.jump = false;
  inp.drop = false;
  inp.attack = inp.charge = inp.roll = inp.sneak = inp.aim = inp.use = false;

  // safety net: never end up under the ground (or NaN)
  if (!Number.isFinite(p.pos.x + p.pos.y + p.pos.z)) {
    p.pos.x = p.lastSafe.x;
    p.pos.y = p.lastSafe.y;
    p.pos.z = p.lastSafe.z;
    p.vel.x = p.vel.y = p.vel.z = 0;
    enter(p, 'ground');
  }
  const g = groundHeight(p.pos.x, p.pos.z);
  if (p.pos.y < g - 0.02 && p.state !== 'swim') p.pos.y = g;
}

function faceToward(p, x, z, dt, rate = T.turn) {
  if (Math.abs(x) + Math.abs(z) < 1e-4) return;
  const want = Math.atan2(-x, -z);
  p.yaw += wrap(want - p.yaw) * Math.min(1, rate * dt);
}

// on a bush's soft top: a "too steep" slope that tips you off outward
function offTop(t, p) {
  let dx = p.pos.x - t.x;
  let dz = p.pos.z - t.z;
  let d = Math.hypot(dx, dz);
  if (d < 0.05) {
    dx = -Math.sin(p.yaw);
    dz = -Math.cos(p.yaw);
    d = 1;
  }
  return { x: (dx / d) * 0.8, y: 0.6, z: (dz / d) * 0.8 };
}

// ---------------- ground ----------------
function stepGround(world, p, dt, wx, wz, mag) {
  const inp = p.input;
  const sup = support(world, p.pos.x, p.pos.z, p.pos.y + 0.05, p.onProp);
  // on a block, rock or log: flat (the tent roof: steep); on the land: the slope
  const n = sup.box ? (sup.box.roof ? roofNormal(sup.box, p.pos.x, p.pos.z) : UP) : sup.prop ? (sup.prop.stand ? UP : offTop(sup.prop, p)) : groundNormal(p.pos.x, p.pos.z, { x: 0, y: 1, z: 0 });
  const steep = n.y < T.walkable;

  // deep water? start swimming
  if (waterDepth(p.pos.x, p.pos.z) > T.swimDepth) {
    startSwim(p);
    return;
  }

  const act = p.act;
  let sprinting = inp.sprint && mag > 0.3 && canUse(p) && !steep && !act && !p.sneak;
  if (sprinting && !useStamina(p, T.stamina.sprint * dt)) sprinting = false;
  if (!sprinting && !(act && act.kind === 'roll')) regen(p, dt);
  const speed = (p.sneak ? T.sneak.speed : sprinting ? T.sprint : T.run) * mag * p.moveMul;
  p.sprinting = sprinting;
  p.sliding = steep; // (the hero leans into a surf-stance slide)

  // accelerate toward where we want to go
  let tx = wx * speed;
  let tz = wz * speed;
  // a roll / a lunge into a swing
  if (act && !steep) {
    tx += act.vx;
    tz += act.vz;
  }
  if (steep) {
    // too steep to stand: slide downhill (not faster than a quick run)
    const hl = Math.hypot(n.x, n.z) || 1;
    tx = p.vel.x + (n.x / hl) * T.slide * dt * 4;
    tz = p.vel.z + (n.z / hl) * T.slide * dt * 4;
    const ts = Math.hypot(tx, tz);
    if (ts > T.slideMax) {
      tx *= T.slideMax / ts;
      tz *= T.slideMax / ts;
    }
  }
  const dvx = tx - p.vel.x;
  const dvz = tz - p.vel.z;
  const dl = Math.hypot(dvx, dvz);
  const maxDv = (steep ? T.slide : act && act.kind === 'roll' ? T.accel * 2.5 : T.accel) * dt;
  if (dl > maxDv) {
    p.vel.x += (dvx / dl) * maxDv;
    p.vel.z += (dvz / dl) * maxDv;
  } else {
    p.vel.x = tx;
    p.vel.z = tz;
  }
  if (act && act.face !== null && act.face !== undefined) faceToward(p, -Math.sin(act.face), -Math.cos(act.face), dt, act.turn);
  else if (mag > 0.05) faceToward(p, wx, wz, dt);

  const mvx = p.vel.x * dt;
  const mvz = p.vel.z * dt;
  const x0 = p.pos.x;
  const z0 = p.pos.z;
  const wall = moveFlat(world, p, mvx, mvz);
  const hit = collideObstacles(world, p, wx, wz);
  // wedged in a crease of rock (both ways blocked): any push into it counts
  const wedged = Math.hypot(p.pos.x - x0, p.pos.z - z0) < Math.hypot(mvx, mvz) * 0.2;
  if (wedged) {
    p.vel.x *= 0.5;
    p.vel.z *= 0.5;
  }

  // walk into a wall + keep pushing forward = grab it (not mid-swing / roll)
  if (mag > 0.3 && inp.ay > 0.3 && canGrab(p) && !act) {
    if (hit && hit.into > 0.55 && grabBox(p, hit)) return;
    if (wall && wall.kind === 'terrain' && wall.into > (wedged ? 0.15 : 0.55)) {
      const wn = smoothNormal(wall.tx, wall.tz, 0.75, { x: 0, y: 0, z: 0 });
      if (wn.y < T.walkable && grabTerrain(p, wall)) return;
    }
    // already on a too-steep slope and pushing up it: start climbing (instead of slipping back forever)
    if (steep) {
      const sn = smoothNormal(p.pos.x, p.pos.z, 0.75, { x: 0, y: 0, z: 0 });
      const hl = Math.hypot(sn.x, sn.z) || 1;
      const ux = -sn.x / hl;
      const uz = -sn.z / hl;
      const tx = p.pos.x + ux * 0.5;
      const tz = p.pos.z + uz * 0.5;
      if (sn.y < T.walkable && wx * ux + wz * uz > 0.55 && groundHeight(tx, tz) > p.pos.y + 0.3 && grabTerrain(p, { tx, tz })) return;
    }
  }

  // jump (or a jump pressed just before landing); not mid-swing / roll (aiming or charging: that stops)
  const busy = act && act.kind !== 'aim' && act.kind !== 'charge';
  if ((inp.jump || p.time - p.jumpBuf < 0.13) && !busy) {
    if (act) {
      if (act.kind === 'charge') p.events.push({ type: 'chargeStop' });
      p.act = null;
    }
    p.jumpBuf = -9;
    p.vel.y = T.jumpV;
    p.pos.y += 0.02;
    enter(p, 'air');
    p.events.push({ type: 'jump' });
    return;
  }

  // stick to the ground (walking downhill), or start falling off a ledge
  const s2 = support(world, p.pos.x, p.pos.z, p.pos.y + 0.05, p.onProp);
  p.onProp = s2.prop;
  const drop = p.pos.y - s2.h;
  // how far down we may "stick" this step: off a block / rock edge, a little hop down is fine;
  // on bare ground, only as steep as you can walk (run off anything steeper and you fly);
  // sliding down a slope sticks unless it's a near-vertical cliff (then you fall)
  const hmove = Math.hypot(p.pos.x - x0, p.pos.z - z0);
  const offLedge = p.lift > 0.05 || s2.box;
  // (sliding off a bush's soft top you slide down its side to the ground)
  const glue = p.under && p.under.round ? 1.6 : offLedge ? 0.7 : steep ? (smoothNormal(p.pos.x, p.pos.z, 0.75, nTmp2).y > T.cliff ? hmove * 2.4 + 0.06 : 0.06) : hmove * 1.8 + 0.08;
  if (drop > glue) {
    p.vel.y = 0;
    enter(p, 'air');
    p.coyote = p.time; // you can still jump for a moment after walking off an edge
    return;
  }
  // stepping up onto / down off a block or a rock is a sudden jump in height (the ground itself is
  // smooth): let the renderer ease just that jump
  // what's under us: the land, a block, or a rock / log. Stepping from one onto another is a jump
  // the renderer eases; on a block or rock, a drop steeper than a slope you could walk is eased too
  // (following the bare land is never eased: it's smooth already)
  const src = s2.box || s2.prop || null;
  const dy = s2.h - p.pos.y;
  let jump = 0;
  if (src !== p.under) jump = dy;
  else if (src) jump = dy - clamp(dy, -hmove * 1.2, hmove * 1.2);
  p.under = src;
  p.lift = s2.h - groundHeight(p.pos.x, p.pos.z);
  p.pos.y = s2.h;
  if (Math.abs(jump) > 0.06) eased(p, p.pos.x, p.pos.y - jump, p.pos.z);
  p.vel.y = 0;
  if (!steep && !s2.box && p.pos.y > SEA + 0.3) {
    p.lastSafe.x = p.pos.x;
    p.lastSafe.y = p.pos.y;
    p.lastSafe.z = p.pos.z;
  }
}

// ---------------- air ----------------
function stepAir(world, p, dt, wx, wz, mag) {
  const inp = p.input;
  p.airTime += dt;
  p.vel.y = Math.max(-T.maxFall, p.vel.y - T.gravity * dt);
  // a little steering in the air
  const hs = Math.max(T.run, Math.hypot(p.vel.x, p.vel.z));
  const tx = wx * hs * mag;
  const tz = wz * hs * mag;
  if (mag > 0.05) {
    const dvx = tx - p.vel.x;
    const dvz = tz - p.vel.z;
    const dl = Math.hypot(dvx, dvz);
    const maxDv = T.airAccel * dt;
    if (dl > maxDv) {
      p.vel.x += (dvx / dl) * maxDv;
      p.vel.z += (dvz / dl) * maxDv;
    } else {
      p.vel.x = tx;
      p.vel.z = tz;
    }
    faceToward(p, wx, wz, dt, 5);
  }
  if (inp.jump) {
    const above = p.pos.y - support(world, p.pos.x, p.pos.z, p.pos.y).h;
    if (p.time - p.coyote < 0.12 && p.vel.y <= 0) {
      // just walked off an edge: still counts as a jump from the ground
      p.coyote = -9;
      p.vel.y = T.jumpV;
      p.events.push({ type: 'jump' });
    } else if (canUse(p) && above > T.glideMinHeight && p.airTime > 0.12) {
      // open the glider
      enter(p, 'glide');
      p.glideYaw = p.yaw;
      return;
    } else if (above < 1.2 && p.vel.y < 0) p.jumpBuf = p.time; // about to land: jump as soon as we do
  }

  const wall = moveFlat(world, p, p.vel.x * dt, p.vel.z * dt, true);
  const hit = collideObstacles(world, p, wx, wz);
  if (mag > 0.3 && inp.ay > 0.3 && canGrab(p) && p.vel.y < 3) {
    if (hit && hit.into > 0.5 && grabBox(p, hit)) return;
    if (wall && wall.into > 0.5) {
      const wn = smoothNormal(wall.tx, wall.tz, 0.75, { x: 0, y: 0, z: 0 });
      if (wn.y < T.walkable && grabTerrain(p, wall)) return;
    }
  }
  verticalAndLand(world, p, dt);
}

// head bumps, landing, water
function verticalAndLand(world, p, dt) {
  const ny = p.pos.y + p.vel.y * dt;
  // bump your head on the underside of a block
  if (p.vel.y > 0) {
    for (const b of world.boxes) {
      const bot = b.y - b.hy;
      if (p.pos.y + T.height <= bot && ny + T.height > bot) {
        const dx = p.pos.x - b.x;
        const dz = p.pos.z - b.z;
        const lx = dx * b.cos - dz * b.sin;
        const lz = dx * b.sin + dz * b.cos;
        if (Math.abs(lx) < b.hx + T.radius * 0.5 && Math.abs(lz) < b.hz + T.radius * 0.5) {
          p.vel.y = 0;
          return;
        }
      }
    }
  }
  p.pos.y = ny;
  p.fallPeak = Math.max(p.fallPeak, p.pos.y);
  // splash down
  if (p.pos.y < SEA - 0.9 && waterDepth(p.pos.x, p.pos.z) > T.swimDepth) {
    p.events.push({ type: 'splash', speed: -p.vel.y });
    startSwim(p);
    return;
  }
  const s = support(world, p.pos.x, p.pos.z, p.pos.y + Math.max(0.05, -p.vel.y * dt + 0.05));
  // (a rock / log / bush top is only landed on from above, not while still jumping up past its edge)
  if (p.pos.y <= s.h && !(s.prop && p.vel.y > 0)) {
    // bare rock this steep is a cliff face, not a floor: scrape down it instead of "landing"
    if (s.h - groundHeight(p.pos.x, p.pos.z) < 0.01) {
      const sn = smoothNormal(p.pos.x, p.pos.z, 0.75, nTmp2);
      if (sn.y < T.cliff) {
        const hl = Math.hypot(sn.x, sn.z) || 1;
        const ox = sn.x / hl;
        const oz = sn.z / hl;
        // slide out along the rock to where it's as low as our feet, so we keep falling down its face
        if (groundHeight(p.pos.x + ox * 1.2, p.pos.z + oz * 1.2) < p.pos.y) {
          let lo = 0;
          let hi = 1.2;
          for (let i = 0; i < 10; i++) {
            const m = (lo + hi) / 2;
            if (groundHeight(p.pos.x + ox * m, p.pos.z + oz * m) < p.pos.y) hi = m;
            else lo = m;
          }
          p.pos.x += ox * hi;
          p.pos.z += oz * hi;
        } else p.pos.y = s.h;
        const vn = p.vel.x * ox + p.vel.z * oz;
        if (vn < 0) {
          p.vel.x -= ox * vn; // not into the rock
          p.vel.z -= oz * vn;
        }
        p.vel.y *= 1 - Math.min(1, 1.5 * dt); // rubbing on the rock slows the fall a little
        return;
      }
    }
    const impact = -p.vel.y;
    p.pos.y = s.h;
    p.vel.y = 0;
    const wasGlide = p.state === 'glide';
    enter(p, 'ground');
    p.onProp = s.prop;
    p.under = s.box || s.prop || null;
    p.events.push({ type: 'land', impact, glide: wasGlide });
    if (!wasGlide && impact > T.fall.safe) hurt(p, (impact - T.fall.safe) * T.fall.perMps, 'fall');
  }
}

// ---------------- glide ----------------
function stepGlide(world, p, dt, wx, wz, mag) {
  const inp = p.input;
  if (inp.jump || !useStamina(p, T.stamina.glide * dt)) {
    enter(p, 'air');
    return;
  }
  // turn toward where the stick points
  if (mag > 0.1) {
    const want = Math.atan2(-wx, -wz);
    const d = wrap(want - p.glideYaw);
    p.glideYaw += clamp(d, -T.glideTurn * dt, T.glideTurn * dt) * Math.min(1, mag * 1.4);
  }
  p.yaw = p.glideYaw;
  const hx = -Math.sin(p.glideYaw);
  const hz = -Math.cos(p.glideYaw);
  const k = Math.min(1, dt * 1.6);
  p.vel.x += (hx * T.glideSpeed - p.vel.x) * k;
  p.vel.z += (hz * T.glideSpeed - p.vel.z) * k;
  // the canopy catches the air: fall speed settles to glideFall
  if (p.vel.y < -T.glideFall) p.vel.y = Math.min(-T.glideFall, p.vel.y + 40 * dt);
  else p.vel.y = Math.max(-T.glideFall, p.vel.y - 6 * dt);

  const wall = moveFlat(world, p, p.vel.x * dt, p.vel.z * dt, true);
  const hit = collideObstacles(world, p, hx, hz);
  if (canGrab(p)) {
    if (hit && hit.into > 0.4 && grabBox(p, hit)) return;
    if (wall && wall.into > 0.4) {
      const wn = smoothNormal(wall.tx, wall.tz, 0.75, { x: 0, y: 0, z: 0 });
      if (wn.y < T.walkable && grabTerrain(p, wall)) return;
    }
  }
  verticalAndLand(world, p, dt);
}

// ---------------- climb ----------------
function stepClimb(world, p, dt) {
  const inp = p.input;
  const c = p.climb;
  if (inp.drop) {
    letGo(p);
    return;
  }
  // leap up the wall
  if (inp.jump && c.jumpT <= 0) {
    if (useStamina(p, T.stamina.climbJump)) {
      c.jumpT = T.climbJumpTime;
      c.jumpX = clamp(inp.ax, -1, 1) * 0.6;
      c.jumpY = inp.ay < -0.3 ? -1 : 1;
      p.events.push({ type: 'climbJump' });
    }
  }
  let ax = clamp(inp.ax, -1, 1);
  let ay = clamp(inp.ay, -1, 1);
  let speedUp = T.climbUp;
  let speedSide = T.climbSide;
  if (c.jumpT > 0) {
    c.jumpT -= dt;
    ax = c.jumpX;
    ay = c.jumpY;
    speedUp = speedSide = T.climbJump / T.climbJumpTime;
  } else {
    const moving = Math.abs(ax) + Math.abs(ay) > 0.1;
    c.moving = moving;
    if (!useStamina(p, (moving ? T.stamina.climb : T.stamina.hang) * dt)) {
      // out of stamina: you slip off
      letGo(p, 0.6);
      p.events.push({ type: 'slip' });
      return;
    }
  }

  if (c.kind === 'terrain') climbTerrain(world, p, dt, ax * speedSide, ay * speedUp);
  else climbBox(world, p, dt, ax * speedSide, ay * speedUp);
}

function climbTerrain(world, p, dt, vs, vu) {
  const c = p.climb;
  const n = c.n;
  // the wall's own "up" and "right"
  let ux = -n.x * n.y;
  let uy = 1 - n.y * n.y;
  let uz = -n.z * n.y;
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const hl = Math.hypot(n.x, n.z) || 1;
  const rx = n.z / hl; // cross(up, n) flattened
  const rz = -n.x / hl;
  let dx = (ux * vu + rx * vs) * dt;
  let dz = (uz * vu + rz * vs) * dt;
  // bumpy rock: scale the step so we cover the same distance over the rock's surface every step
  // (otherwise the climb speeds up and slows down with every little bump)
  const want = Math.hypot(vu, vs) * dt;
  for (let k = 0; k < 2 && want > 1e-5; k++) {
    const rise = groundHeight(p.pos.x + dx, p.pos.z + dz) - p.pos.y;
    const d3 = Math.hypot(dx, dz, rise);
    if (d3 < 1e-6) break;
    const sc = clamp(want / d3, 0.3, 3);
    dx *= sc;
    dz *= sc;
  }
  const nx = p.pos.x + dx;
  const nz = p.pos.z + dz;
  const ny = groundHeight(nx, nz);
  // don't climb down into the sea
  if (ny < SEA - 0.8 && vu < 0) {
    letGo(p, 0.3);
    return;
  }
  c.moving = Math.abs(vs) + Math.abs(vu) > 0.05;
  // a ruin block in the way: climb onto its face if it faces us, otherwise stop
  const blk = blockAt(world, nx, ny + 0.1, nz, 0.3, null, T.height - 0.15);
  if (blk) {
    if (vu > 0 && blk.climb && grabBoxFrom(world, p, blk)) return;
    c.moving = false;
    if (c.jumpT > 0) c.jumpT = 0;
    return;
  }
  // trees and rocks on the cliff: go round them (sideways, away from the middle of the trunk)
  let fx = nx;
  let fz = nz;
  let fy = ny;
  const tr = trunkAt(world, nx, ny + 0.1, nz, 0.25);
  if (tr) {
    const side = Math.sign((p.pos.x - tr.x) * rx + (p.pos.z - tr.z) * rz) || 1;
    const step = Math.max(want, 0.02);
    fx = p.pos.x + rx * side * step;
    fz = p.pos.z + rz * side * step;
    fy = groundHeight(fx, fz);
    if (trunkAt(world, fx, fy + 0.1, fz, 0.25) || blockAt(world, fx, fy + 0.1, fz, 0.3, null, T.height - 0.15)) {
      c.moving = false;
      if (c.jumpT > 0) c.jumpT = 0;
      return;
    }
  }
  p.pos.x = fx;
  p.pos.z = fz;
  p.pos.y = fy;
  smoothNormal(fx, fz, 0.75, n);
  p.yaw = Math.atan2(n.x, n.z);
  // reached gentle ground (the top, or the bottom)? stand up
  if (n.y >= T.walkable + 0.04) {
    const up = vu > 0;
    if (up) {
      // step a little further onto the ledge so we don't slide back off (round any tree / block there)
      const hl2 = Math.hypot(n.x, n.z) || 1;
      const rx2 = n.z / hl2;
      const rz2 = -n.x / hl2;
      for (const side of [0, 0.45, -0.45, 0.9, -0.9]) {
        const to = { x: fx - (n.x / hl2) * 0.45 + rx2 * side, z: fz - (n.z / hl2) * 0.45 + rz2 * side };
        to.y = support(world, to.x, to.z, fy + T.step).h;
        if (to.y > fy + T.step + 0.3 || blockAt(world, to.x, to.y + 0.02, to.z, 0.3) || trunkAt(world, to.x, to.y + 0.02, to.z, 0.3)) continue;
        // (not onto a bit of rock too steep to stand on: you'd just slide back off the edge)
        if (to.y < groundHeight(to.x, to.z) + 0.05 && groundNormal(to.x, to.z, _gn).y < T.walkable) continue;
        startMantle(p, to, { x: fx, y: fy, z: fz, nx: n.x / hl2, nz: n.z / hl2 });
        return;
      }
      // nowhere to stand yet: if the rock right under us is still too steep to stand on (a short
      // step at the very top), keep climbing up it; otherwise stand up where we are
      if (groundNormal(fx, fz, _gn).y < T.walkable) return;
    }
    p.climb = null;
    p.regrabT = 0.3;
    enter(p, 'ground');
  }
}

// while climbing rock, a block's face comes up in front of us: switch onto it
function grabBoxFrom(world, p, b) {
  const dx = p.pos.x - b.x;
  const dz = p.pos.z - b.z;
  const lx = dx * b.cos - dz * b.sin;
  const lz = dx * b.sin + dz * b.cos;
  // the face we're in front of
  const ox = Math.abs(lx) - b.hx;
  const oz = Math.abs(lz) - b.hz;
  if (ox < -0.05 && oz < -0.05) return false; // somehow inside it
  const fx = ox >= oz ? Math.sign(lx) || 1 : 0;
  const fz = fx ? 0 : Math.sign(lz) || 1;
  const n = faceNormal(b, fx, fz);
  if (n.x * p.climb.n.x + n.z * p.climb.n.z < 0.5) return false; // not facing us
  if (p.pos.y >= b.y + b.hy - 0.4) return false;
  const save = { ...p.pos };
  p.climb = { kind: 'box', box: b, fx, fz, n, jumpT: 0, moving: false };
  snapToFace(p);
  if (blockAt(world, p.pos.x, p.pos.y + 0.1, p.pos.z, 0.3, b) || groundHeight(p.pos.x, p.pos.z) > p.pos.y + 0.6) {
    Object.assign(p.pos, save);
    p.climb = { kind: 'terrain', n: smoothNormal(p.pos.x, p.pos.z, 0.75, { x: 0, y: 0, z: 0 }), jumpT: 0, moving: false };
    return false;
  }
  eased(p, save.x, save.y, save.z);
  p.yaw = Math.atan2(n.x, n.z);
  p.events.push({ type: 'grab' });
  return true;
}

function climbBox(world, p, dt, vs, vu) {
  const c = p.climb;
  const n = c.n;
  const ox = p.pos.x;
  const oy = p.pos.y;
  const oz = p.pos.z;
  // along the face: "right" when facing the wall
  p.pos.x += n.z * vs * dt;
  p.pos.z += -n.x * vs * dt;
  p.pos.y += vu * dt;
  const over = snapToFace(p);
  c.moving = Math.abs(vs) + Math.abs(vu) > 0.05;
  // past the side edge: round the corner (or just stop at the edge)
  if (over * vs > 0 && Math.abs(over) > 0.004 && c.jumpT <= 0 && wrapCorner(world, p, Math.sign(vs))) return;
  // bumping into another block (or a tree)?
  const other = blockAt(world, p.pos.x, p.pos.y + 0.1, p.pos.z, 0.3, c.box, T.height - 0.15);
  if (other || trunkAt(world, p.pos.x, p.pos.y + 0.1, p.pos.z, 0.25)) {
    if (!(other && vu > 0 && climbOnto(world, p, other))) {
      p.pos.x = ox;
      p.pos.y = oy;
      p.pos.z = oz;
      c.moving = false;
      if (c.jumpT > 0) c.jumpT = 0;
    }
  }
  const b = c.box;
  const top = b.y + b.hy;
  // hands over the top edge: pull up (if there's room to stand up there)
  if (p.pos.y + T.height * 0.55 > top && vu > 0) {
    const to = boxLedgeSpot(world, p, b);
    if (to) {
      startMantle(p, to, { x: p.pos.x - c.n.x * FACE_OFF, y: top, z: p.pos.z - c.n.z * FACE_OFF, nx: c.n.x, nz: c.n.z });
      return;
    }
    // no room up there: maybe another block sits on top, flush with ours (battlements) - climb on up it
    for (const o of world.boxes) {
      if (o === b || Math.abs(o.y - o.hy - top) > 0.3) continue;
      if (Math.abs(p.pos.x - o.x) > o.r + 1 || Math.abs(p.pos.z - o.z) > o.r + 1) continue;
      if (climbOnto(world, p, o, 0.35)) return;
    }
    // otherwise hang on just below the top
    p.pos.y = Math.min(p.pos.y, top - T.height * 0.55);
    c.moving = false;
  }
  // feet back on the ground (only when climbing down: hanging still at the bottom is fine)
  const g = support(world, p.pos.x + c.n.x * 0.05, p.pos.z + c.n.z * 0.05, p.pos.y);
  if (p.pos.y <= g.h + 0.02 && vu < 0) {
    p.pos.y = g.h;
    p.climb = null;
    p.regrabT = 0.3;
    enter(p, 'ground');
    return;
  }
  if (p.pos.y < g.h) p.pos.y = g.h;
  // feet below the bottom of a raised block (a beam): step down onto what holds it up,
  // or just hang from it until the hands reach its bottom edge
  const bot = b.y - b.hy;
  if (p.pos.y < bot - 0.05 && vu < 0 && climbDownOnto(world, p)) return;
  const lowest = bot - T.height;
  if (p.pos.y < lowest && vu < 0) {
    p.pos.y = lowest;
    c.moving = false;
  }
}

// edge = where the hands go: the lip of the ledge { x, y, z, nx, nz }
function startMantle(p, to, edge) {
  p.mantle = { from: { ...p.pos }, to, t: 0, edge };
  p.climb = null;
  enter(p, 'mantle');
  p.events.push({ type: 'mantle' });
}

function stepMantle(world, p, dt) {
  const m = p.mantle;
  m.t += dt / 0.38;
  const t = Math.min(1, m.t);
  // up first, then over the edge
  const up = Math.min(1, t * 1.7);
  const over = Math.max(0, (t - 0.35) / 0.65);
  p.pos.y = m.from.y + (m.to.y - m.from.y) * (1 - (1 - up) * (1 - up));
  p.pos.x = m.from.x + (m.to.x - m.from.x) * over;
  p.pos.z = m.from.z + (m.to.z - m.from.z) * over;
  if (m.t >= 1) {
    p.mantle = null;
    p.vel.x = p.vel.y = p.vel.z = 0;
    const oy = p.pos.y;
    p.pos.y = support(world, p.pos.x, p.pos.z, p.pos.y + T.step).h;
    eased(p, p.pos.x, oy, p.pos.z);
    enter(p, 'ground');
  }
}

// ---------------- swim ----------------
function startSwim(p) {
  enter(p, 'swim');
  const oy = p.pos.y;
  p.pos.y = SEA - 1.05;
  if (Math.abs(oy - p.pos.y) < 1) eased(p, p.pos.x, oy, p.pos.z);
  p.vel.y = 0;
  p.vel.x *= 0.4;
  p.vel.z *= 0.4;
}

function stepSwim(world, p, dt, wx, wz, mag) {
  const inp = p.input;
  let fast = inp.sprint && mag > 0.3 && canUse(p);
  if (fast && !useStamina(p, T.stamina.swimSprint * dt)) fast = false;
  if (!fast) regen(p, dt);
  const speed = (fast ? T.swimSprint : T.swimSpeed) * mag * (p.winded ? 0.6 : 1);
  const k = Math.min(1, dt * 4);
  p.vel.x += (wx * speed - p.vel.x) * k;
  p.vel.z += (wz * speed - p.vel.z) * k;
  if (mag > 0.05) faceToward(p, wx, wz, dt, 6);
  p.sprinting = fast;
  const wall = moveFlat(world, p, p.vel.x * dt, p.vel.z * dt);
  const hit = collideObstacles(world, p, wx, wz);
  p.pos.y = SEA - 1.05;
  // swim into a cliff = grab it
  if (mag > 0.3 && inp.ay > 0.3 && canGrab(p)) {
    if (hit && hit.into > 0.55 && grabBox(p, hit)) return;
    if (wall && wall.into > 0.55) {
      const wn = smoothNormal(wall.tx, wall.tz, 0.75, { x: 0, y: 0, z: 0 });
      if (wn.y < T.walkable && grabTerrain(p, wall)) return;
    }
  }
  // shallow enough to stand?
  const g = support(world, p.pos.x, p.pos.z, SEA);
  if (SEA - g.h < T.swimDepth - 0.15) {
    const oy = p.pos.y;
    p.pos.y = g.h;
    eased(p, p.pos.x, oy, p.pos.z);
    p.vel.y = 0;
    enter(p, 'ground');
  }
}

// teleport (respawn, tests)
export function placePlayer(world, p, x, z) {
  p.pos.x = x;
  p.pos.z = z;
  p.pos.y = support(world, x, z, 1e9).h;
  p.vel.x = p.vel.y = p.vel.z = 0;
  p.climb = null;
  p.mantle = null;
  p.state = 'ground';
  p.lift = p.pos.y - groundHeight(x, z);
  p.onProp = null;
  p.under = null;
  p.smooth.x = p.smooth.y = p.smooth.z = 0;
  p.stamina = p.staminaMax;
  p.winded = false;
  p.health = p.healthMax;
  p.act = null;
  p.sneak = false;
  p.lastSafe = { ...p.pos };
}
