// =============================================================
//  PLAYER — the parkour movement controller (DOM-free)
// =============================================================
//  Fixed 60 Hz: call stepPlayer(p, course, input) once per step.
//
//  input = {
//    mx, mz   – where you want to go, in WORLD space (length ≤ 1)
//    jump     – jump button held
//    jumpP    – jump pressed since the last step
//    crouch   – crouch / slide held
//    crouchP  – crouch pressed since the last step
//  }
//
//  p.x/y/z = the middle of the FEET. The body is a box R wide each
//  way and p.h tall (1.8 standing, 0.9 sliding / crouched).
//
//  States:
//    ground  – running / walking / crouching
//    slide   – low, slippery, keeps your speed
//    air     – jumping or falling
//    wallrun – running along a wall, light gravity
//    climb   – running UP a wall you jumped at
//    hang    – holding a ledge (shimmy left / right)
//    mantle  – pulling up onto a ledge or vaulting a low wall
//    roll    – landing roll (keeps your speed after a big drop)
//    stun    – hard landing without a roll
//
//  A level can also have a round tower wall (C.cyl = { x, z, r, y0, y1 }):
//  you're INSIDE it, it pushes you in, and you can wall-run, wall-jump
//  and climb on it like any wall (its normal follows the curve).
//  C.fallReset = drop this far below the last ground you stood on and
//  you go back to the very start (Tower mode).
//
//  Every feel number lives in TUNING.
//  Any deliberate snap (step-up, grab, mantle end) adds to p.smooth
//  so what you SEE never pops; main.js decays it.
// =============================================================

export const TUNING = {
  dt: 1 / 60,
  R: 0.35, // half body width
  height: 1.8,
  low: 0.9, // slide / crouch height

  // running
  run: 8.2, // top run speed (m/s)
  crouchSpeed: 3.2,
  accel: 60, // speeding up / turning on the ground
  stop: 45, // slowing down when you let go
  step: 0.42, // walk straight up anything this high

  // air
  gravity: 25,
  fallMax: 34,
  airAccel: 16,
  jumpV: 8.8, // ≈ 1.55 m hop
  jumpCut: 0.5, // let go of jump early → vertical speed × this
  coyote: 0.12, // jump still works this long after running off an edge
  buffer: 0.14, // a jump pressed this early before landing / touching a wall still fires

  // slide
  slideMin: 5, // need this much speed to start a slide
  slideBoost: 1.6,
  slideMax: 11.5,
  slideFric: 3.2, // m/s lost per second
  slideEnd: 3,
  slideTurn: 1.6, // rad/s of steering while sliding
  slideJumpV: 8.0,
  slideJumpBoost: 1.0, // long jump: extra speed

  // walls
  wallGrace: 0.14, // wall jump still works this long after leaving a wall
  wallJumpOut: 6.8,
  wallJumpUp: 8.0,
  wallJumpAlong: 1.0, // × the speed you had along the wall
  wallLock: 0.22, // air steering is weak this long after a wall jump
  wallSlide: 3.5, // fastest fall while pressing into a wall

  runMinSpeed: 4.5, // need this much speed to start a wall run
  runTime: 1.35,
  runGrav: 0.28,
  runUp: 2.8, // a wall run starts with at least this upward speed
  runUpMax: 4.2, // ...and at most this (no rocketing up a wall mid-jump)
  runSpeed: 7.5, // speed held along the wall (at least)
  runAhead: 1.5, // need this much open wall ahead to start a wall run
  runMagnet: 0.55, // a wall this close counts for starting a wall run (you get pulled onto it)

  climbV: 6.6,
  climbTime: 0.5,
  climbGrav: 0.35,

  // ledges
  hangY: 1.95, // hands reach: ledge top is this far above your feet while hanging
  grabLow: 1.15, // grab ledges whose top is between these heights above your feet
  grabHigh: 2.3,
  grabReach: 0.4,
  regrab: 0.35,
  shimmy: 2.2,
  mantleTime: 0.36,
  vaultMax: 1.3, // run into a wall up to this tall → vault onto it
  vaultMinSpeed: 2.5,
  vaultTime: 0.26,

  // landings
  rollImpact: 12, // landing this hard can roll (crouch just before)
  rollWindow: 0.3,
  rollTime: 0.5,
  hardImpact: 18, // landing this hard without a roll = stumble
  stunTime: 0.45,

  padV: 16, // launch pad
};

const T = TUNING;
const EPS = 1e-5;

export function createPlayer(x = 0, y = 0, z = 0, yaw = 0) {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    h: T.height,
    state: 'ground',
    t: 0, // time in this state
    coyoteT: 0,
    bufferT: 0,
    crouchT: 9, // time since crouch was pressed
    canCut: false,
    lockT: 0,
    regrabT: 0,
    // walls
    wall: null, // last wall touched: { nx, nz, key, t }
    lastJumpKey: null, // can't wall-jump off the same wall face twice in a row
    runKey: null, // wall faces already wall-run since the last landing
    runUsed: new Set(),
    climbUsed: false,
    run: null, // { nx, nz, key, tx, tz }
    ledge: null, // { nx, nz, top, key }
    mantle: null, // { x0..z1, t, T, carry }
    smooth: { x: 0, y: 0, z: 0 },
    fallFrom: 0,
    groundY: y, // the last ground you stood on (tower falls are measured from it)
    cp: 0,
    events: [],
  };
}

export function placePlayer(p, x, y, z, yaw = p.yaw) {
  p.x = x;
  p.y = y;
  p.z = z;
  p.vx = p.vy = p.vz = 0;
  p.yaw = yaw;
  p.h = T.height;
  p.state = 'ground';
  p.t = 0;
  p.run = p.ledge = p.mantle = p.wall = null;
  p.lastJumpKey = null;
  p.runUsed.clear();
  p.climbUsed = false;
  p.smooth.x = p.smooth.y = p.smooth.z = 0;
  p.bufferT = p.coyoteT = 0;
  p.fallFrom = y;
  p.groundY = y;
}

// ---------- box helpers ----------
function overlaps(b, x0, y0, z0, x1, y1, z1) {
  return b.x0 < x1 - EPS && b.x1 > x0 + EPS && b.y0 < y1 - EPS && b.y1 > y0 + EPS && b.z0 < z1 - EPS && b.z1 > z0 + EPS;
}
// is a body-sized box at (x, y, z) with height h free of solids?
export function freeAt(C, x, y, z, h, R = T.R) {
  for (const b of C.boxes) if (overlaps(b, x - R, y, z - R, x + R, y + h, z + R)) return false;
  const c = C.cyl;
  if (c && y < c.y1 && y + h > c.y0 && Math.hypot(x - c.x, z - c.z) > c.r - R + 1e-4) return false;
  return true;
}
// the tower wall as a "box" for wall contacts (one face, key CYL_KEY)
const CYL_KEY = -7;
const CYL_BOX = { id: -1, kind: 'run', cyl: true };
// push the body back inside the tower wall
function cylPush(p, C, hit) {
  const c = C.cyl;
  if (!c || p.y >= c.y1 || p.y + p.h <= c.y0) return;
  const dx = p.x - c.x;
  const dz = p.z - c.z;
  const d = Math.hypot(dx, dz);
  const lim = c.r - T.R;
  if (d <= lim) return;
  const nx = dx / d;
  const nz = dz / d;
  p.x = c.x + nx * lim;
  p.z = c.z + nz * lim;
  const out = p.vx * nx + p.vz * nz;
  if (out > 0) {
    p.vx -= nx * out;
    p.vz -= nz * out;
  }
  hit.wall = CYL_BOX;
}
function setState(p, s) {
  if (p.state !== s) {
    p.state = s;
    p.t = 0;
  }
}
const ev = (p, type, extra) => p.events.push(extra ? { type, ...extra } : { type });

// ---------- collision: move along one axis, push out of boxes ----------
function moveAxis(p, C, axis, d, hit) {
  if (d === 0) return;
  p[axis] += d;
  const R = T.R;
  for (const b of C.boxes) {
    if (!overlaps(b, p.x - R, p.y, p.z - R, p.x + R, p.y + p.h, p.z + R)) continue;
    if (axis === 'y') {
      if (d < 0) {
        p.y = b.y1;
        hit.ground = b;
      } else {
        p.y = b.y0 - p.h;
        hit.ceil = b;
      }
    } else {
      // step up onto low things while on the ground
      if (hit.canStep && b.y1 - p.y <= T.step && b.y1 > p.y && freeAt(C, p.x, b.y1, p.z, p.h)) {
        p.smooth.y -= b.y1 - p.y;
        p.y = b.y1;
        continue;
      }
      if (axis === 'x') {
        p.x = d > 0 ? b.x0 - R : b.x1 + R;
        p.vx = 0;
      } else {
        p.z = d > 0 ? b.z0 - R : b.z1 + R;
        p.vz = 0;
      }
      hit.wall = b;
    }
  }
}

function move(p, C, hit) {
  const dt = T.dt;
  const dist = Math.max(Math.abs(p.vx), Math.abs(p.vy), Math.abs(p.vz)) * dt;
  const n = Math.max(1, Math.ceil(dist / 0.2));
  hit.canStep = p.state === 'ground' || p.state === 'slide' || p.state === 'roll';
  for (let i = 0; i < n; i++) {
    moveAxis(p, C, 'x', (p.vx * dt) / n, hit);
    moveAxis(p, C, 'z', (p.vz * dt) / n, hit);
    cylPush(p, C, hit);
    moveAxis(p, C, 'y', (p.vy * dt) / n, hit);
  }
  if (hit.ground && p.vy < 0) p.vy = 0;
  if (hit.ceil && p.vy > 0) p.vy = 0;
}

// solid ground just under the feet?
function groundBelow(C, p, depth = 0.06) {
  const R = T.R - 0.02;
  let best = null;
  for (const b of C.boxes) {
    if (b.y1 > p.y + EPS * 10 || b.y1 < p.y - depth) continue;
    if (b.x0 < p.x + R && b.x1 > p.x - R && b.z0 < p.z + R && b.z1 > p.z - R) {
      if (!best || b.y1 > best.y1) best = b;
    }
  }
  return best;
}

// walls touching the body on each side (chest band). Returns the list.
const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
function wallsAround(C, p, gap = 0.08) {
  const R = T.R;
  const out = [];
  const y0 = p.y + 0.35;
  const y1 = p.y + Math.max(0.8, p.h - 0.25);
  for (const [sx, sz] of SIDES) {
    const ax = p.x + sx * gap;
    const az = p.z + sz * gap;
    for (const b of C.boxes) {
      if (b.kind === 'pad') continue;
      // a real wall covers you from knee to shoulder (a platform's edge doesn't count)
      if (b.y0 > p.y + 0.5 || b.y1 < p.y + Math.min(1.3, p.h - 0.1)) continue;
      if (!overlaps(b, ax - R, y0, az - R, ax + R, y1, az + R)) continue;
      // wall normal points back at us
      out.push({ nx: -sx, nz: -sz, b, key: b.id * 4 + SIDES.findIndex((s) => s[0] === sx && s[1] === sz) });
      break;
    }
  }
  const c = C.cyl;
  if (c && y1 > c.y0 && y0 < c.y1) {
    const dx = p.x - c.x;
    const dz = p.z - c.z;
    const d = Math.hypot(dx, dz);
    if (d > c.r - T.R - gap) out.push({ nx: -dx / d, nz: -dz / d, b: CYL_BOX, key: CYL_KEY, cyl: true });
  }
  return out;
}
// the tower wall's normal + tangent where we are (keeps a wall run on the curve)
function cylFrame(C, p, run) {
  const c = C.cyl;
  const dx = p.x - c.x;
  const dz = p.z - c.z;
  const d = Math.hypot(dx, dz) || 1;
  run.nx = -dx / d;
  run.nz = -dz / d;
  if (run.sgn !== undefined) {
    run.tx = -run.nz * run.sgn;
    run.tz = run.nx * run.sgn;
  }
}

// room to wall-run: open space ahead AND the same wall still beside it
function runRoom(C, p, w, tx, tz) {
  const d = T.runAhead;
  if (w.cyl) {
    // walk the same distance round the curve: room there, and the wall still that tall
    const c = C.cyl;
    const rr = Math.hypot(p.x - c.x, p.z - c.z) || 1;
    const phi = Math.atan2(p.z - c.z, p.x - c.x);
    const sgn = Math.sign(tx * -Math.sin(phi) + tz * Math.cos(phi)) || 1;
    const a = phi + (sgn * d) / rr;
    const ax = c.x + Math.cos(a) * (rr - 0.02);
    const az = c.z + Math.sin(a) * (rr - 0.02);
    return freeAt(C, ax, p.y, az, p.h) && p.y + 1.2 < c.y1 && p.y + 0.35 > c.y0;
  }
  const ax = p.x + tx * d;
  const az = p.z + tz * d;
  if (!freeAt(C, ax, p.y, az, p.h)) return false;
  const R = T.R;
  const bx = ax - w.nx * 0.1;
  const bz = az - w.nz * 0.1;
  return overlaps(w.b, bx - R, p.y + 0.35, bz - R, bx + R, p.y + 1.2, bz + R);
}

// ---------- ledges ----------
// A ledge in direction (fx, fz): a box face right in front of us whose
// top is within hand reach, with room to stand on top.
export function findLedge(C, p, fx, fz, opts = {}) {
  const R = T.R;
  const reach = opts.reach ?? T.grabReach;
  const low = opts.low ?? T.grabLow;
  const high = opts.high ?? T.grabHigh;
  let best = null;
  for (const b of C.boxes) {
    if (b.kind === 'pad' || b.kind === 'run') continue; // run walls are for running only
    const rel = b.y1 - p.y;
    if (rel < low || rel > high) continue;
    // the 4 faces: gap from the body to the face, and how much we face it
    const faces = [
      { nx: -1, nz: 0, gap: b.x0 - (p.x + R), inA: p.z > b.z0 + 0.05 && p.z < b.z1 - 0.05 },
      { nx: 1, nz: 0, gap: p.x - R - b.x1, inA: p.z > b.z0 + 0.05 && p.z < b.z1 - 0.05 },
      { nx: 0, nz: -1, gap: b.z0 - (p.z + R), inA: p.x > b.x0 + 0.05 && p.x < b.x1 - 0.05 },
      { nx: 0, nz: 1, gap: p.z - R - b.z1, inA: p.x > b.x0 + 0.05 && p.x < b.x1 - 0.05 },
    ];
    for (const f of faces) {
      if (!f.inA || f.gap < -0.05 || f.gap > reach) continue;
      const facing = -(fx * f.nx + fz * f.nz);
      if (facing < 0.5) continue;
      // standing room on top, just past the edge
      const sx = p.x - f.nx * (f.gap + R + 0.2);
      const sz = p.z - f.nz * (f.gap + R + 0.2);
      if (!freeAt(C, sx, b.y1, sz, T.low)) continue;
      // hanging room where we are (no roof over the hang spot)
      if (!opts.vault) {
        const hx = p.x + f.nx * Math.max(0, -f.gap);
        const hz = p.z + f.nz * Math.max(0, -f.gap);
        if (!freeAt(C, hx + f.nx * 0.02, b.y1 - T.hangY, hz + f.nz * 0.02, T.hangY + 0.25)) continue;
      }
      // another box sitting right on the edge? then it's not a ledge
      const ex = p.x - f.nx * (f.gap + 0.05);
      const ez = p.z - f.nz * (f.gap + 0.05);
      if (!freeAt(C, ex, b.y1, ez, 0.4, 0.05)) continue;
      if (!best || rel < best.top - p.y) best = { nx: f.nx, nz: f.nz, top: b.y1, gap: f.gap, b, key: b.id };
    }
  }
  return best;
}

function startHang(p, C, L) {
  const ox = p.x;
  const oy = p.y;
  const oz = p.z;
  // body against the face, hands on the edge
  p.x += -L.nx * L.gap;
  p.z += -L.nz * L.gap;
  p.y = L.top - T.hangY;
  if (!freeAt(C, p.x, p.y, p.z, p.h)) {
    p.x = ox;
    p.y = oy;
    p.z = oz;
    return false;
  }
  p.smooth.x += ox - p.x;
  p.smooth.y += oy - p.y;
  p.smooth.z += oz - p.z;
  p.vx = p.vy = p.vz = 0;
  p.ledge = L;
  p.run = null;
  p.groundY = Math.max(p.groundY, L.top - T.hangY);
  p.yaw = Math.atan2(-L.nx, -L.nz);
  setState(p, 'hang');
  ev(p, 'grab');
  return true;
}

function startMantle(p, C, nx, nz, top, time, carry, gapAhead = 0) {
  // stand spot: past the edge
  const tx = p.x - nx * (gapAhead + T.R + 0.25);
  const tz = p.z - nz * (gapAhead + T.R + 0.25);
  const h = freeAt(C, tx, top, tz, T.height) ? T.height : T.low;
  if (!freeAt(C, tx, top, tz, h)) return false;
  p.mantle = { x0: p.x, y0: p.y, z0: p.z, x1: tx, y1: top, z1: tz, t: 0, T: time, carry, h };
  p.vx = p.vy = p.vz = 0;
  p.ledge = null;
  setState(p, 'mantle');
  return true;
}

function wallJump(p, w) {
  // keep the speed along the wall, kick out + up
  const along = p.vx * -w.nz + p.vz * w.nx;
  const tx = -w.nz;
  const tz = w.nx;
  p.vx = w.nx * T.wallJumpOut + tx * along * T.wallJumpAlong;
  p.vz = w.nz * T.wallJumpOut + tz * along * T.wallJumpAlong;
  p.vy = T.wallJumpUp;
  p.lastJumpKey = w.key;
  p.lockT = T.wallLock;
  p.bufferT = 0;
  p.canCut = false;
  p.run = null;
  p.wall = null;
  p.climbUsed = false; // a fresh wall can be climbed again
  setState(p, 'air');
  ev(p, 'walljump');
}

function land(p, C, hit) {
  const impact = -p.preVy;
  p.runUsed.clear();
  p.lastJumpKey = null;
  p.climbUsed = false;
  p.run = null;
  if (hit.ground?.kind === 'pad') {
    p.vy = T.padV;
    p.canCut = false;
    setState(p, 'air');
    ev(p, 'pad');
    return;
  }
  const speed = Math.hypot(p.vx, p.vz);
  if (impact > T.rollImpact && (p.crouchT < T.rollWindow || p.crouchHeld)) {
    // roll: carry on in the way we were going (or facing)
    const s = Math.max(speed, 5);
    const yaw = speed > 1 ? Math.atan2(p.vx, p.vz) : p.yaw;
    p.vx = Math.sin(yaw) * s;
    p.vz = Math.cos(yaw) * s;
    p.yaw = yaw;
    setState(p, 'roll');
    ev(p, 'roll', { impact });
  } else if (impact > T.hardImpact) {
    p.vx *= 0.15;
    p.vz *= 0.15;
    setState(p, 'stun');
    ev(p, 'stun', { impact });
  } else {
    setState(p, p.crouchHeld && speed > T.slideMin ? 'slide' : 'ground');
    ev(p, 'land', { impact });
  }
}

// ---------- the step ----------
export function stepPlayer(p, C, inp) {
  const dt = T.dt;
  p.t += dt;
  p.crouchHeld = !!inp.crouch;
  p.bufferT = inp.jumpP ? T.buffer : Math.max(0, p.bufferT - dt);
  p.crouchT = inp.crouchP ? 0 : p.crouchT + dt;
  p.coyoteT = Math.max(0, p.coyoteT - dt);
  p.lockT = Math.max(0, p.lockT - dt);
  p.regrabT = Math.max(0, p.regrabT - dt);
  if (p.wall) p.wall.t += dt;

  let mx = inp.mx || 0;
  let mz = inp.mz || 0;
  const ml = Math.hypot(mx, mz);
  if (ml > 1) {
    mx /= ml;
    mz /= ml;
  }
  const mag = Math.min(1, ml);
  const fx = ml > 0.01 ? mx / ml : Math.sin(p.yaw);
  const fz = ml > 0.01 ? mz / ml : Math.cos(p.yaw);

  // short hop: let go of jump early
  if (!inp.jump && p.canCut && p.vy > 0 && p.state === 'air') {
    p.vy *= T.jumpCut;
    p.canCut = false;
  }

  // ----- mantle: scripted pull-up -----
  if (p.state === 'mantle') {
    const m = p.mantle;
    m.t += dt;
    const k = Math.min(1, m.t / m.T);
    // up first, then over (a little arc)
    const up = 1 - (1 - Math.min(1, k * 1.6)) ** 2;
    const over = k < 0.35 ? 0 : (k - 0.35) / 0.65;
    p.x = m.x0 + (m.x1 - m.x0) * over;
    p.z = m.z0 + (m.z1 - m.z0) * over;
    p.y = m.y0 + (m.y1 - m.y0) * up;
    p.h = m.h;
    if (k >= 1) {
      p.mantle = null;
      const dl = Math.hypot(m.x1 - m.x0, m.z1 - m.z0) || 1;
      p.vx = ((m.x1 - m.x0) / dl) * m.carry;
      p.vz = ((m.z1 - m.z0) / dl) * m.carry;
      p.vy = 0;
      p.runUsed.clear();
      p.lastJumpKey = null;
      p.climbUsed = false;
      setState(p, 'ground');
      ev(p, 'mantle');
    }
    return finish(p, C);
  }

  // ----- hanging on a ledge -----
  if (p.state === 'hang') {
    const L = p.ledge;
    const tx = -L.nz;
    const tz = L.nx;
    const into = -(mx * L.nx + mz * L.nz);
    const side = mx * tx + mz * tz;
    if (inp.crouchP || (into < -0.6 && !p.bufferT)) {
      // let go
      p.regrabT = T.regrab;
      p.ledge = null;
      p.vx = L.nx * 1.5;
      p.vz = L.nz * 1.5;
      setState(p, 'air');
      ev(p, 'drop');
      return finish(p, C);
    }
    if (p.bufferT > 0 && into < -0.3) {
      // jump away from the wall
      wallJump(p, { nx: L.nx, nz: L.nz, key: L.key * 4 + 9 });
      p.ledge = null;
      return finish(p, C);
    }
    if ((p.bufferT > 0 || (into > 0.5 && p.t > 0.12)) && startMantle(p, C, L.nx, L.nz, L.top, T.mantleTime, 2)) {
      ev(p, 'climbup');
      return finish(p, C);
    }
    // shimmy along the edge
    if (Math.abs(side) > 0.3) {
      const d = Math.sign(side) * T.shimmy * dt;
      const ox = p.x;
      const oz = p.z;
      p.x += tx * d;
      p.z += tz * d;
      const L2 = freeAt(C, p.x, p.y, p.z, p.h) && findLedge(C, p, -L.nx, -L.nz, { reach: 0.1 });
      if (L2 && Math.abs(L2.top - L.top) < 0.05) p.ledge = L2;
      else {
        p.x = ox;
        p.z = oz;
      }
    }
    p.vx = p.vy = p.vz = 0;
    return finish(p, C);
  }

  // ----- stun / roll: locked for a moment -----
  if (p.state === 'stun') {
    p.vx *= Math.exp(-8 * dt);
    p.vz *= Math.exp(-8 * dt);
    if (p.t > T.stunTime) setState(p, 'ground');
  } else if (p.state === 'roll') {
    if (p.t > T.rollTime) setState(p, p.crouchHeld && Math.hypot(p.vx, p.vz) > T.slideMin ? 'slide' : 'ground');
  }

  const onGround = () => p.state === 'ground' || p.state === 'slide' || p.state === 'roll' || p.state === 'stun';
  const grounded = onGround();

  // ----- horizontal control -----
  if (p.state === 'ground') {
    const speed = Math.hypot(p.vx, p.vz);
    if (inp.crouch && speed > T.slideMin && (inp.crouchP || p.crouchT < 0.2)) {
      // start a slide
      const s = Math.min(T.slideMax, speed + T.slideBoost);
      p.vx = (p.vx / speed) * s;
      p.vz = (p.vz / speed) * s;
      setState(p, 'slide');
      ev(p, 'slide');
    } else {
      const low = inp.crouch || !freeAt(C, p.x, p.y, p.z, T.height);
      const top = (low ? T.crouchSpeed : T.run) * mag;
      const tvx = mx * (mag > 0 ? top / mag : 0);
      const tvz = mz * (mag > 0 ? top / mag : 0);
      const dvx = tvx - p.vx;
      const dvz = tvz - p.vz;
      const dl = Math.hypot(dvx, dvz);
      const a = (mag > 0.05 ? T.accel : T.stop) * dt;
      if (dl > a) {
        p.vx += (dvx / dl) * a;
        p.vz += (dvz / dl) * a;
      } else {
        p.vx = tvx;
        p.vz = tvz;
      }
    }
  }
  if (p.state === 'slide') {
    let speed = Math.hypot(p.vx, p.vz);
    speed = Math.max(0, speed - T.slideFric * dt);
    let yaw = Math.atan2(p.vx, p.vz);
    if (mag > 0.2) {
      let want = Math.atan2(mx, mz) - yaw;
      want = Math.atan2(Math.sin(want), Math.cos(want));
      if (Math.abs(want) < 2.2) yaw += Math.max(-T.slideTurn * dt, Math.min(T.slideTurn * dt, want));
    }
    p.vx = Math.sin(yaw) * speed;
    p.vz = Math.cos(yaw) * speed;
    const roomy = freeAt(C, p.x, p.y, p.z, T.height);
    if (speed < T.slideEnd || (!inp.crouch && roomy && p.t > 0.25)) setState(p, 'ground');
  }
  if (p.state === 'air') {
    const k = p.lockT > 0 ? 0.2 : 1;
    const cur = p.vx * fx + p.vz * fz;
    const add = Math.max(0, Math.min(T.run * mag - cur, T.airAccel * k * dt));
    p.vx += fx * add * (mag > 0.05 ? 1 : 0);
    p.vz += fz * add * (mag > 0.05 ? 1 : 0);
  }

  // ----- jumping off the ground -----
  if ((grounded || p.coyoteT > 0) && p.bufferT > 0 && p.state !== 'stun') {
    const fromSlide = p.state === 'slide' || p.state === 'roll';
    if (fromSlide) {
      const s = Math.hypot(p.vx, p.vz);
      const ns = Math.min(T.slideMax, s + T.slideJumpBoost);
      if (s > 0.1) {
        p.vx *= ns / s;
        p.vz *= ns / s;
      }
    }
    p.vy = fromSlide ? T.slideJumpV : T.jumpV;
    p.bufferT = 0;
    p.coyoteT = 0;
    p.canCut = true;
    p.fallFrom = p.y;
    setState(p, 'air');
    ev(p, fromSlide ? 'longjump' : 'jump');
  }

  // ----- wall run -----
  if (p.state === 'wallrun') {
    const r = p.run;
    if (r.cyl) cylFrame(C, p, r); // the curve turns the wall under you
    const along = p.vx * r.tx + p.vz * r.tz;
    const s = Math.max(T.runSpeed, along);
    p.vx = r.tx * s - r.nx * 0.6; // hug the wall
    p.vz = r.tz * s - r.nz * 0.6;
    p.vy -= T.gravity * T.runGrav * dt;
    if (p.bufferT > 0) wallJump(p, { nx: r.nx, nz: r.nz, key: r.key });
    else {
      const pull = mx * r.nx + mz * r.nz;
      if (p.t > T.runTime || pull > 0.55 || mag < 0.2) {
        p.runUsed.add(r.key);
        p.run = null;
        p.vx += r.nx * 1.2;
        p.vz += r.nz * 1.2;
        setState(p, 'air');
        ev(p, 'runend');
      }
    }
  }

  // ----- wall climb -----
  if (p.state === 'climb') {
    const w = p.run;
    if (w.cyl) cylFrame(C, p, w);
    p.vx = -w.nx * 1.0;
    p.vz = -w.nz * 1.0;
    p.vy -= T.gravity * T.climbGrav * dt;
    if (p.bufferT > 0) wallJump(p, w);
    else if (p.t > T.climbTime || mag < 0.2) {
      p.run = null;
      setState(p, 'air');
    }
  }

  // ----- gravity -----
  if (p.state === 'air') {
    p.vy -= T.gravity * dt;
    if (p.vy < -T.fallMax) p.vy = -T.fallMax;
  }
  if (onGround()) p.vy = Math.min(p.vy, 0) - T.gravity * dt;

  // ----- height (low while sliding / crouching / rolling) -----
  const wantLow = p.state === 'slide' || p.state === 'roll' || (p.state === 'ground' && inp.crouch) || (p.state === 'air' && p.h < T.height && p.t < 0.15);
  if (wantLow) p.h = T.low;
  else if (p.h < T.height && freeAt(C, p.x, p.y, p.z, T.height)) p.h = T.height;

  // ----- move -----
  p.preVy = p.vy;
  const before = { x: p.x, z: p.z, vx: p.vx, vz: p.vz };
  const hit = {};
  move(p, C, hit);

  // ----- vault: running into a low wall -----
  if (p.state === 'ground' && hit.wall && mag > 0.5) {
    const sp = Math.hypot(before.vx, before.vz);
    const L = sp > T.vaultMinSpeed && findLedge(C, p, fx, fz, { low: T.step, high: T.vaultMax, reach: 0.12, vault: true });
    if (L && startMantle(p, C, L.nx, L.nz, L.top, T.vaultTime, Math.max(sp, 5), L.gap)) {
      ev(p, 'vault');
      return finish(p, C);
    }
  }

  // ----- ground / air transitions -----
  if (onGround()) {
    const g = groundBelow(C, p);
    if (g && g.kind === 'pad' && p.state !== 'stun') {
      p.y = g.y1;
      land(p, C, { ground: g }); // stepping onto a pad fires it too
    } else if (g) {
      p.smooth.y += p.y - g.y1;
      p.y = g.y1;
      p.vy = 0;
      p.fallFrom = p.y;
      p.groundY = p.y;
    } else {
      // ran off an edge
      if (p.state !== 'stun') p.coyoteT = T.coyote;
      p.vy = 0;
      p.fallFrom = p.y;
      setState(p, 'air');
    }
  } else if (hit.ground && p.vy <= 0) {
    land(p, C, hit);
  }
  if (p.state === 'air' && p.y > p.fallFrom) p.fallFrom = p.y;

  // ----- walls (air, wall run, climb) -----
  const airish = p.state === 'air' || p.state === 'wallrun' || p.state === 'climb';
  if (airish) {
    const walls = wallsAround(C, p);
    if (walls.length) {
      // the wall we're pushing into most (or the one we're running on)
      let w = walls[0];
      let bestScore = -9;
      for (const c of walls) {
        const sc = -(fx * c.nx + fz * c.nz) * mag - (p.vx * c.nx + p.vz * c.nz) * 0.1 + (p.run && p.run.key === c.key ? 5 : 0);
        if (sc > bestScore) {
          bestScore = sc;
          w = c;
        }
      }
      p.wall = { nx: w.nx, nz: w.nz, key: w.key, t: 0, cyl: w.cyl };
    } else if (p.state === 'wallrun' || p.state === 'climb') {
      // the wall ended
      if (p.state === 'wallrun') p.runUsed.add(p.run.key);
      p.run = null;
      setState(p, 'air');
    }

    if (p.state === 'wallrun' && p.run && !walls.some((c) => c.key === p.run.key)) {
      p.runUsed.add(p.run.key);
      p.run = null;
      setState(p, 'air');
    }

    // ledge grab (not while still flying up fast)
    if ((p.state === 'air' || p.state === 'climb' || p.state === 'wallrun') && p.regrabT <= 0 && p.vy < 3.5 && mag > 0.2) {
      const L = findLedge(C, p, fx, fz) || (p.state === 'climb' && findLedge(C, p, -p.run.nx, -p.run.nz));
      if (L && startHang(p, C, L)) return finish(p, C);
    }

    if (p.state === 'air' && p.wall && p.wall.t <= T.wallGrace) {
      const w = p.wall;
      const into = -(fx * w.nx + fz * w.nz) * mag; // pushing into the wall
      const hs = Math.hypot(p.vx, p.vz);
      const velAlong = Math.abs(p.vx * -w.nz + p.vz * w.nx);
      const wishAlong = Math.abs(fx * -w.nz + fz * w.nx) * mag;
      const touching = w.t === 0;
      if (p.bufferT > 0 && w.key !== p.lastJumpKey) {
        wallJump(p, w);
      } else if (touching && !p.climbUsed && into > 0.7 && p.vy > -3 && hs < 7 && velAlong < 3.2 && walls.length) {
        // run up the wall in front
        p.climbUsed = true;
        p.run = { nx: w.nx, nz: w.nz, key: w.key, cyl: w.cyl };
        p.vy = Math.max(p.vy, T.climbV);
        setState(p, 'climb');
        ev(p, 'climb');
      } else if (
        touching &&
        !p.runUsed.has(w.key) &&
        velAlong > T.runMinSpeed &&
        wishAlong > 0.35 &&
        p.vy > -7 &&
        runRoom(
          C,
          p,
          walls.find((c) => c.key === w.key),
          -w.nz * (Math.sign(p.vx * -w.nz + p.vz * w.nx) || 1),
          w.nx * (Math.sign(p.vx * -w.nz + p.vz * w.nx) || 1),
        )
      ) {
        // run along the wall
        const sgn = Math.sign(p.vx * -w.nz + p.vz * w.nx) || 1;
        p.run = { nx: w.nx, nz: w.nz, key: w.key, tx: -w.nz * sgn, tz: w.nx * sgn, cyl: w.cyl, sgn };
        p.vy = Math.min(Math.max(p.vy, T.runUp), T.runUpMax);
        p.canCut = false;
        setState(p, 'wallrun');
        ev(p, 'wallrun', { side: sgn });
      } else if (touching && into > 0.3 && p.vy < -T.wallSlide) {
        p.vy = -T.wallSlide; // slide down the wall
      }
    }
  }

  // ----- wall-run magnet: flying along a wall that's close → snap onto it -----
  if (p.state === 'air' && mag > 0.2 && p.vy > -7) {
    for (const w of wallsAround(C, p, T.runMagnet)) {
      if (p.runUsed.has(w.key)) continue;
      const tx = -w.nz;
      const tz = w.nx;
      const velAlong = p.vx * tx + p.vz * tz;
      const wishAlong = Math.abs(fx * tx + fz * tz) * mag;
      const away = p.vx * w.nx + p.vz * w.nz;
      if (Math.abs(velAlong) < T.runMinSpeed || wishAlong < 0.35 || away > 0.5) continue;
      if (!runRoom(C, p, w, tx * Math.sign(velAlong), tz * Math.sign(velAlong))) continue;
      // slide sideways onto the face (if the body fits there)
      const ox = p.x;
      const oz = p.z;
      if (w.cyl) {
        const c = C.cyl;
        p.x = c.x - w.nx * (c.r - T.R - 0.001);
        p.z = c.z - w.nz * (c.r - T.R - 0.001);
      } else if (w.nx) p.x = w.nx < 0 ? w.b.x0 - T.R : w.b.x1 + T.R;
      else p.z = w.nz < 0 ? w.b.z0 - T.R : w.b.z1 + T.R;
      if (!freeAt(C, p.x, p.y, p.z, p.h)) {
        p.x = ox;
        p.z = oz;
        continue;
      }
      p.smooth.x += ox - p.x;
      p.smooth.z += oz - p.z;
      const sgn = Math.sign(velAlong);
      p.run = { nx: w.nx, nz: w.nz, key: w.key, tx: tx * sgn, tz: tz * sgn, cyl: w.cyl, sgn };
      p.wall = { nx: w.nx, nz: w.nz, key: w.key, t: 0, cyl: w.cyl };
      p.vy = Math.min(Math.max(p.vy, T.runUp), T.runUpMax);
      p.canCut = false;
      setState(p, 'wallrun');
      ev(p, 'wallrun', { side: sgn });
      break;
    }
  }

  // ----- facing -----
  let want = null;
  if (p.state === 'wallrun') want = Math.atan2(p.run.tx, p.run.tz);
  else if (p.state === 'climb') want = Math.atan2(-p.run.nx, -p.run.nz);
  else {
    const hs = Math.hypot(p.vx, p.vz);
    if (hs > 0.6) want = Math.atan2(p.vx, p.vz);
    else if (mag > 0.2 && onGround()) want = Math.atan2(mx, mz);
  }
  if (want !== null) {
    let d = want - p.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const rate = p.state === 'air' ? 6 : 16;
    p.yaw += d * Math.min(1, rate * dt);
  }

  return finish(p, C);
}

function finish(p, C) {
  // checkpoints: touch the flag
  const cps = C.checkpoints;
  for (let i = p.cp + 1; i < cps.length; i++) {
    const c = cps[i];
    if (Math.abs(p.x - c.x) < 2.2 && Math.abs(p.z - c.z) < 2.2 && p.y > c.y - 0.5 && p.y < c.y + 3) {
      p.cp = i;
      ev(p, c.finish ? 'finish' : 'checkpoint', { i });
    }
  }
  // tower mode: a real fall (well below where you last stood) = back to the start
  if (C.fallReset && p.y < p.groundY - C.fallReset && p.state !== 'hang' && p.state !== 'mantle') {
    respawn(p, C, 0);
    ev(p, 'fallreset');
  } else if (p.y < C.killY) {
    respawn(p, C);
    ev(p, 'respawn');
  }
  return p;
}

export function respawn(p, C, i = p.cp) {
  const c = C.checkpoints[i];
  placePlayer(p, c.x, c.y, c.z, c.yaw);
  p.cp = i;
}
