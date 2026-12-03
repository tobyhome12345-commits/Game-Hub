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
    hurtAt: -99,
    time: 0,
    regrabT: 0,
    climb: null, // { kind: 'terrain' | 'box', n: {x,y,z}, box, u, jumpT, moving }
    mantle: null, // { from, to, t }
    airTime: 0,
    fallPeak: y,
    lastSafe: { x, y, z },
    events: [],
    input: { ax: 0, ay: 0, camYaw: 0, sprint: false, jump: false, drop: false },
  };
}

// ---------------------------------------------------------------
//  What's under your feet: terrain, or the top of a ruin block
// ---------------------------------------------------------------
const nTmp2 = { x: 0, y: 1, z: 0 };
const nTmp = { x: 0, y: 1, z: 0 };
function support(world, x, z, feetY) {
  let h = groundHeight(x, z);
  let box = null;
  for (const b of world.boxes) {
    if (Math.abs(x - b.x) > b.r + 0.5 || Math.abs(z - b.z) > b.r + 0.5) continue;
    const top = b.y + b.hy;
    if (top > feetY + T.step || top <= h) continue;
    const dx = x - b.x;
    const dz = z - b.z;
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    const pad = T.radius * 0.6;
    if (Math.abs(lx) <= b.hx + pad && Math.abs(lz) <= b.hz + pad) {
      h = top;
      box = b;
    }
  }
  // tops of rocks, stumps and fallen logs
  if (world.trunks) {
    for (const t of world.trunks(x, z)) {
      if (!t.stand || t.top > feetY + T.step || t.top <= h) continue;
      const dx = x - t.x;
      const dz = z - t.z;
      const rr = t.r + T.radius * 0.6; // your feet are wider than a point
      if (dx * dx + dz * dz <= rr * rr) h = t.top;
    }
  }
  return { h, box };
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

function hurt(p, amount, why) {
  if (amount <= 0 || p.state === 'down') return;
  p.health = Math.max(0, p.health - amount);
  p.hurtAt = p.time;
  p.events.push({ type: 'hurt', amount, why });
  if (p.health <= 0) {
    p.state = 'down';
    p.vel.x = p.vel.z = 0;
    p.events.push({ type: 'ko', why });
  }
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
    if (feet > top - T.step && p.state === 'ground') continue; // we'll step up onto it
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    const cx = clamp(lx, -b.hx, b.hx);
    const cz = clamp(lz, -b.hz, b.hz);
    let ox = lx - cx;
    let oz = lz - cz;
    let d = Math.hypot(ox, oz);
    if (d >= r) continue;
    let face;
    if (d < 1e-6) {
      // centre inside the block: leave by the nearest side
      const px = b.hx - Math.abs(lx);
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
    const push = r - d;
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
  // tree trunks (round, not climbable)
  if (world.trunks) {
    for (const t of world.trunks(p.pos.x, p.pos.z)) {
      if (feet > t.y + t.h || feet + T.height < t.y - 1) continue;
      // rocks / logs: on top of it, or low enough to step up
      if (t.stand && (feet >= t.top - 0.05 || (feet > t.top - T.step && p.state === 'ground'))) continue;
      const dx = p.pos.x - t.x;
      const dz = p.pos.z - t.z;
      const d = Math.hypot(dx, dz);
      const min = r + t.r;
      if (d >= min || d < 1e-6) continue;
      p.pos.x += (dx / d) * (min - d);
      p.pos.z += (dz / d) * (min - d);
      const vn = (p.vel.x * dx + p.vel.z * dz) / d;
      if (vn < 0) {
        p.vel.x -= (dx / d) * vn;
        p.vel.z -= (dz / d) * vn;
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
    const s = support(world, nx, nz, p.pos.y);
    const rise = s.h - p.pos.y;
    let blocked = false;
    let n = null;
    if (!s.box) {
      n = groundNormal(nx, nz, nTmp);
      // too steep to walk up? (a sharp little lip on an otherwise gentle slope is just a step)
      if (rise > T.step || (n.y < T.walkable && rise > 0.04 && !airborne && smoothNormal(nx, nz, 0.75, nTmp2).y < T.walkable)) blocked = true;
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
    wall = { kind: 'terrain', hx, hz, tx: nx, tz: nz, into: -(dx * hx + dz * hz) / (Math.hypot(dx, dz) || 1) };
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
  // put our feet ON the rock face, at our current height
  const at = findWall(p.pos.x, p.pos.z, wall.tx, wall.tz, p.pos.y + (p.state === 'ground' ? 0.25 : 0));
  p.pos.x = at.x;
  p.pos.z = at.z;
  p.pos.y = groundHeight(at.x, at.z);
  const n = smoothNormal(at.x, at.z, 0.75, { x: 0, y: 0, z: 0 });
  if (n.y >= T.walkable) return false; // not actually a wall here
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
  p.climb = { kind: 'box', box: b, fx, fz, n: { x: hit.nx, y: 0, z: hit.nz }, jumpT: 0, moving: false };
  snapToFace(p);
  enter(p, 'climb');
  p.vel.x = p.vel.y = p.vel.z = 0;
  p.yaw = Math.atan2(hit.nx, hit.nz);
  p.events.push({ type: 'grab' });
  return true;
}

// keep the body against the block face
function snapToFace(p) {
  const c = p.climb;
  const b = c.box;
  const dx = p.pos.x - b.x;
  const dz = p.pos.z - b.z;
  let lx = dx * b.cos - dz * b.sin;
  let lz = dx * b.sin + dz * b.cos;
  const off = T.radius + 0.01;
  if (c.fx) {
    lx = c.fx * (b.hx + off);
    lz = clamp(lz, -b.hz + 0.15, b.hz - 0.15);
  } else {
    lz = c.fz * (b.hz + off);
    lx = clamp(lx, -b.hx + 0.15, b.hx - 0.15);
  }
  p.pos.x = b.x + lx * b.cos + lz * b.sin;
  p.pos.z = b.z - lx * b.sin + lz * b.cos;
}

function enter(p, state) {
  if (p.state === state) return;
  const from = p.state;
  p.state = state;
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
    p.pos.x += (n.x / hl) * (T.radius + 0.05);
    p.pos.z += (n.z / hl) * (T.radius + 0.05);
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
  if (p.state !== 'down' && p.time - p.hurtAt > T.health.regenDelay) p.health = Math.min(T.health.max, p.health + T.health.regen * dt);
  inp.jump = false;
  inp.drop = false;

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

// ---------------- ground ----------------
function stepGround(world, p, dt, wx, wz, mag) {
  const inp = p.input;
  const sup = support(world, p.pos.x, p.pos.z, p.pos.y + 0.05);
  const n = sup.box ? { x: 0, y: 1, z: 0 } : groundNormal(p.pos.x, p.pos.z, { x: 0, y: 1, z: 0 });
  const steep = n.y < T.walkable;

  // deep water? start swimming
  if (waterDepth(p.pos.x, p.pos.z) > T.swimDepth) {
    startSwim(p);
    return;
  }

  let sprinting = inp.sprint && mag > 0.3 && canUse(p) && !steep;
  if (sprinting && !useStamina(p, T.stamina.sprint * dt)) sprinting = false;
  if (!sprinting) regen(p, dt);
  const speed = (sprinting ? T.sprint : T.run) * mag;
  p.sprinting = sprinting;

  // accelerate toward where we want to go
  let tx = wx * speed;
  let tz = wz * speed;
  if (steep) {
    // too steep to stand: slide downhill
    const hl = Math.hypot(n.x, n.z) || 1;
    tx = p.vel.x + (n.x / hl) * T.slide * dt * 4;
    tz = p.vel.z + (n.z / hl) * T.slide * dt * 4;
  }
  const dvx = tx - p.vel.x;
  const dvz = tz - p.vel.z;
  const dl = Math.hypot(dvx, dvz);
  const maxDv = (steep ? T.slide : T.accel) * dt;
  if (dl > maxDv) {
    p.vel.x += (dvx / dl) * maxDv;
    p.vel.z += (dvz / dl) * maxDv;
  } else {
    p.vel.x = tx;
    p.vel.z = tz;
  }
  if (mag > 0.05) faceToward(p, wx, wz, dt);

  const mvx = p.vel.x * dt;
  const mvz = p.vel.z * dt;
  const wall = moveFlat(world, p, mvx, mvz);
  const hit = collideObstacles(world, p, wx, wz);

  // walk into a wall + keep pushing = grab it
  if (mag > 0.3 && canGrab(p)) {
    if (hit && hit.into > 0.55 && grabBox(p, hit)) return;
    if (wall && wall.kind === 'terrain' && wall.into > 0.55) {
      const wn = smoothNormal(wall.tx, wall.tz, 0.75, { x: 0, y: 0, z: 0 });
      if (wn.y < T.walkable && grabTerrain(p, wall)) return;
    }
  }

  // jump
  if (inp.jump) {
    p.vel.y = T.jumpV;
    p.pos.y += 0.02;
    enter(p, 'air');
    p.events.push({ type: 'jump' });
    return;
  }

  // stick to the ground (walking downhill), or start falling off a ledge
  const s2 = support(world, p.pos.x, p.pos.z, p.pos.y + 0.05);
  const drop = p.pos.y - s2.h;
  if (drop > 0.7) {
    p.vel.y = 0;
    enter(p, 'air');
    return;
  }
  p.pos.y = s2.h;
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
  // open the glider
  if (inp.jump && canUse(p) && p.pos.y - groundHeight(p.pos.x, p.pos.z) > T.glideMinHeight && p.airTime > 0.12) {
    enter(p, 'glide');
    p.glideYaw = p.yaw;
    return;
  }

  const wall = moveFlat(world, p, p.vel.x * dt, p.vel.z * dt, true);
  const hit = collideObstacles(world, p, wx, wz);
  if (mag > 0.3 && canGrab(p) && p.vel.y < 3) {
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
  if (p.pos.y <= s.h) {
    const impact = -p.vel.y;
    p.pos.y = s.h;
    p.vel.y = 0;
    const wasGlide = p.state === 'glide';
    enter(p, 'ground');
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
  const dx = (ux * vu + rx * vs) * dt;
  const dz = (uz * vu + rz * vs) * dt;
  const nx = p.pos.x + dx;
  const nz = p.pos.z + dz;
  const ny = groundHeight(nx, nz);
  // don't climb down into the sea
  if (ny < SEA - 0.8 && vu < 0) {
    letGo(p, 0.3);
    return;
  }
  // block ruin walls on the cliff (rare): just stop
  p.pos.x = nx;
  p.pos.z = nz;
  p.pos.y = ny;
  smoothNormal(nx, nz, 0.75, n);
  c.moving = Math.abs(vs) + Math.abs(vu) > 0.05;
  p.yaw = Math.atan2(n.x, n.z);
  // reached gentle ground (the top, or the bottom)? stand up
  if (n.y >= T.walkable + 0.04) {
    const up = vu > 0;
    const hl2 = Math.hypot(n.x, n.z) || 1;
    // step a little further onto the ledge so we don't slide back off
    const to = { x: nx - (up ? (n.x / hl2) * 0.45 : 0), z: nz - (up ? (n.z / hl2) * 0.45 : 0) };
    to.y = support(world, to.x, to.z, 1e9).h;
    if (up) startMantle(p, to);
    else {
      p.climb = null;
      enter(p, 'ground');
    }
  }
}

function climbBox(world, p, dt, vs, vu) {
  const c = p.climb;
  const b = c.box;
  // along the face: "right" when facing the wall
  const n = c.n;
  const rx = n.z;
  const rz = -n.x;
  p.pos.x += rx * vs * dt;
  p.pos.z += rz * vs * dt;
  p.pos.y += vu * dt;
  snapToFace(p);
  c.moving = Math.abs(vs) + Math.abs(vu) > 0.05;
  const top = b.y + b.hy;
  // hands over the top edge: pull up
  if (p.pos.y + T.height * 0.55 > top && vu > 0) {
    const to = { x: p.pos.x - n.x * (T.radius + 0.45), z: p.pos.z - n.z * (T.radius + 0.45) };
    to.y = top;
    startMantle(p, to);
    return;
  }
  // feet back on the ground
  const g = support(world, p.pos.x + n.x * 0.05, p.pos.z + n.z * 0.05, p.pos.y);
  if (p.pos.y <= g.h + 0.02 && vu <= 0) {
    p.pos.y = g.h;
    p.climb = null;
    enter(p, 'ground');
  }
  if (p.pos.y < b.y - b.hy) letGo(p, 0.4);
}

function startMantle(p, to) {
  p.mantle = { from: { ...p.pos }, to, t: 0 };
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
    p.pos.y = support(world, p.pos.x, p.pos.z, p.pos.y + T.step).h;
    enter(p, 'ground');
  }
}

// ---------------- swim ----------------
function startSwim(p) {
  enter(p, 'swim');
  p.pos.y = SEA - 1.05;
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
  if (mag > 0.3 && canGrab(p)) {
    if (hit && hit.into > 0.55 && grabBox(p, hit)) return;
    if (wall && wall.into > 0.55) {
      const wn = smoothNormal(wall.tx, wall.tz, 0.75, { x: 0, y: 0, z: 0 });
      if (wn.y < T.walkable && grabTerrain(p, wall)) return;
    }
  }
  // shallow enough to stand?
  const g = support(world, p.pos.x, p.pos.z, SEA);
  if (SEA - g.h < T.swimDepth - 0.15) {
    p.pos.y = g.h;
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
  p.stamina = p.staminaMax;
  p.winded = false;
  p.health = T.health.max;
  p.lastSafe = { ...p.pos };
}
