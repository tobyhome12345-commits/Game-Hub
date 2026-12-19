// =============================================================
//  COLLISIONS — the car (a box that turns) vs. walls, blocks, cones
// =============================================================
//  1. find out if the car's box overlaps a shape, and which way is the
//     shortest way out ("separating axis" test)
//  2. bounce: an impulse at the touching point (a bit of bounce, a bit
//     of friction) — hitting with a corner also spins the car
//  3. push the car out so it is never left inside
//  Cones are light circles: the car knocks them flying.
//  The car is moved in small sub-steps (sim.js) so it can never jump
//  through a thin barrier, even at top speed.
// =============================================================

import { PROPS } from './track.js';

export const BUMP = {
  bounce: 0.22, // restitution
  friction: 0.35, // wall friction (scraping slows you)
  slop: 0.005, // m allowed overlap before pushing
  coneR: 0.28,
  coneMass: 6,
  coneDrag: 2.2, // 1/s: cones slide to a stop
  coneSpin: 6,
};

// the current car's mass, inertia and half size (every vehicle is different: set by use(c))
let M = 1;
let I = 1;
let HL = 1;
let HW = 1;
function use(c) {
  M = c.T.mass;
  I = c.T.inertia;
  HL = c.T.halfL;
  HW = c.T.halfW;
}

// the car's 4 corners in world space (+ its axes)
function carFrame(c, out) {
  const sh = Math.sin(c.h);
  const ch = Math.cos(c.h);
  out.fx = sh; // forward
  out.fz = ch;
  out.lx = ch; // left
  out.lz = -sh;
  const k = out.k;
  let n = 0;
  for (const a of [1, -1]) for (const b of [1, -1]) {
    k[n][0] = c.x + out.fx * HL * a + out.lx * HW * b;
    k[n][1] = c.z + out.fz * HL * a + out.lz * HW * b;
    n++;
  }
  return out;
}
const F = { fx: 0, fz: 0, lx: 0, lz: 0, k: [[0, 0], [0, 0], [0, 0], [0, 0]] };

// car box vs. a box shape: → { nx, nz, depth, px, pz } (normal points from the shape to the car) or null
function boxVsBox(c, s, f) {
  const dx = c.x - s.x;
  const dz = c.z - s.z;
  const axes = [
    [f.fx, f.fz],
    [f.lx, f.lz],
    [s.ux, s.uz],
    [s.vx, s.vz],
  ];
  let best = Infinity;
  let bx = 0;
  let bz = 0;
  for (const [ax, az] of axes) {
    const rc = HL * Math.abs(f.fx * ax + f.fz * az) + HW * Math.abs(f.lx * ax + f.lz * az);
    const rs = s.hx * Math.abs(s.ux * ax + s.uz * az) + s.hz * Math.abs(s.vx * ax + s.vz * az);
    const d = dx * ax + dz * az;
    const o = rc + rs - Math.abs(d);
    if (o <= 0) return null;
    if (o < best) {
      best = o;
      const sg = d >= 0 ? 1 : -1;
      bx = ax * sg;
      bz = az * sg;
    }
  }
  // contact point: the deepest car corner inside the shape, else the deepest shape corner inside the car
  let px = 0;
  let pz = 0;
  let deep = -Infinity;
  for (const [kx, kz] of f.k) {
    const lx = (kx - s.x) * s.ux + (kz - s.z) * s.uz;
    const lz = (kx - s.x) * s.vx + (kz - s.z) * s.vz;
    if (Math.abs(lx) <= s.hx + 1e-4 && Math.abs(lz) <= s.hz + 1e-4) {
      const pen = -((kx - c.x) * bx + (kz - c.z) * bz);
      if (pen > deep) {
        deep = pen;
        px = kx;
        pz = kz;
      }
    }
  }
  if (deep === -Infinity) {
    for (const [kx, kz] of s.corners) {
      const a = (kx - c.x) * f.fx + (kz - c.z) * f.fz;
      const b = (kx - c.x) * f.lx + (kz - c.z) * f.lz;
      if (Math.abs(a) <= HL + 1e-4 && Math.abs(b) <= HW + 1e-4) {
        const pen = (kx - s.x) * bx + (kz - s.z) * bz;
        if (pen > deep) {
          deep = pen;
          px = kx;
          pz = kz;
        }
      }
    }
  }
  if (deep === -Infinity) {
    // edge-on-edge: use the point of the car's box nearest the shape centre
    const a = Math.max(-HL, Math.min(HL, -dx * f.fx - dz * f.fz));
    const b = Math.max(-HW, Math.min(HW, -dx * f.lx - dz * f.lz));
    px = c.x + f.fx * a + f.lx * b;
    pz = c.z + f.fz * a + f.lz * b;
  }
  return { nx: bx, nz: bz, depth: best, px, pz };
}

// car box vs. a circle
function boxVsCircle(c, cx, cz, r, f) {
  const dx = cx - c.x;
  const dz = cz - c.z;
  const a = dx * f.fx + dz * f.fz; // circle centre in car coords
  const b = dx * f.lx + dz * f.lz;
  const qa = Math.max(-HL, Math.min(HL, a));
  const qb = Math.max(-HW, Math.min(HW, b));
  const inside = qa === a && qb === b;
  let nx, nz, depth, px, pz;
  if (!inside) {
    const ex = a - qa;
    const eb = b - qb;
    const d = Math.hypot(ex, eb);
    if (d >= r) return null;
    // normal from the circle to the car (car coords → world)
    const na = -ex / d;
    const nb = -eb / d;
    nx = f.fx * na + f.lx * nb;
    nz = f.fz * na + f.lz * nb;
    depth = r - d;
    px = c.x + f.fx * qa + f.lx * qb;
    pz = c.z + f.fz * qa + f.lz * qb;
  } else {
    // centre inside the car: out along the closest side
    const oa = HL - Math.abs(a);
    const ob = HW - Math.abs(b);
    if (oa < ob) {
      nx = -f.fx * Math.sign(a || 1);
      nz = -f.fz * Math.sign(a || 1);
      depth = oa + r;
    } else {
      nx = -f.lx * Math.sign(b || 1);
      nz = -f.lz * Math.sign(b || 1);
      depth = ob + r;
    }
    px = cx;
    pz = cz;
  }
  return { nx, nz, depth, px, pz };
}

// bounce the car off something solid at a contact
function impulse(c, hit, bounce, fric) {
  const rx = hit.px - c.x;
  const rz = hit.pz - c.z;
  // velocity of the contact point (yaw w turns an offset (rx, rz) into w·(rz, -rx))
  const vpx = c.vx + c.w * rz;
  const vpz = c.vz - c.w * rx;
  const vn = vpx * hit.nx + vpz * hit.nz;
  if (vn >= 0) return 0;
  const rn = hit.nx * rz - hit.nz * rx;
  const j = (-(1 + bounce) * vn) / (1 / M + (rn * rn) / I);
  c.vx += (j * hit.nx) / M;
  c.vz += (j * hit.nz) / M;
  c.w += (j * rn) / I;
  // friction along the wall
  const tx = -hit.nz;
  const tz = hit.nx;
  const vpx2 = c.vx + c.w * rz;
  const vpz2 = c.vz - c.w * rx;
  const vt = vpx2 * tx + vpz2 * tz;
  const rt = tx * rz - tz * rx;
  let jt = -vt / (1 / M + (rt * rt) / I);
  const lim = fric * j;
  jt = Math.max(-lim, Math.min(lim, jt));
  c.vx += (jt * tx) / M;
  c.vz += (jt * tz) / M;
  c.w += (jt * rt) / I;
  return -vn;
}

// resolve the car against every solid shape near it. Returns the deepest leftover overlap.
export function collideCar(c, track, contact) {
  use(c);
  let left = 0;
  for (let it = 0; it < 3; it++) {
    carFrame(c, F);
    let any = false;
    for (const s of track.near(c.x, c.z, HL + 0.5)) {
      const hit = s.type === 'box' ? boxVsBox(c, s, F) : boxVsCircle(c, s.x, s.z, s.r, F);
      if (!hit) continue;
      any = true;
      const imp = impulse(c, hit, BUMP.bounce, BUMP.friction);
      if (imp > contact.impact) contact.impact = imp;
      // sliding speed along the wall = scrape
      const rx = hit.px - c.x;
      const rz = hit.pz - c.z;
      const vt = Math.abs((c.vx + c.w * rz) * -hit.nz + (c.vz - c.w * rx) * hit.nx);
      if (vt > contact.scrape) {
        contact.scrape = vt;
        contact.x = hit.px;
        contact.z = hit.pz;
        contact.nx = hit.nx;
        contact.nz = hit.nz;
      }
      if (imp > 0 && imp >= contact.impact) {
        contact.x = hit.px;
        contact.z = hit.pz;
        contact.nx = hit.nx;
        contact.nz = hit.nz;
      }
      // push out (the whole overlap; a tiny bit extra so it's really clear)
      const push = Math.max(0, hit.depth - BUMP.slop * 0.5) + (it === 2 ? BUMP.slop : 0);
      c.x += hit.nx * push;
      c.z += hit.nz * push;
      carFrame(c, F);
    }
    if (!any) break;
  }
  // measure what's left
  carFrame(c, F);
  for (const s of track.near(c.x, c.z, HL + 0.5)) {
    const hit = s.type === 'box' ? boxVsBox(c, s, F) : boxVsCircle(c, s.x, s.z, s.r, F);
    if (hit && hit.depth > left) left = hit.depth;
  }
  return left;
}

// ---- cones ----
// ---------- props: cones, bins, lamps… (knocked flying, then tidied away later) ----------
const PCELL = 10;
const pkey = (i, j) => i * 100003 + j;
export function makeProps(list) {
  const items = list.map((p, idx) => ({
    idx,
    kind: p.kind,
    def: PROPS[p.kind] || PROPS.cone,
    x: p.x,
    z: p.z,
    x0: p.x,
    z0: p.z,
    rot0: p.rot || 0,
    ang: p.rot || 0,
    vx: 0,
    vz: 0,
    spin: 0,
    down: false,
    hitT: -1,
    fall: 0, // 0 → 1: falling over (lamps, signs…)
    fx: 0, // fall direction
    fz: 0,
    src: p,
  }));
  const grid = new Map();
  for (const k of items) {
    const key = pkey(Math.floor(k.x / PCELL), Math.floor(k.z / PCELL));
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(k);
  }
  return { items, grid, awake: new Set(), version: 0, t: 0 };
}
// back-compat names (old cone API)
export const makeCones = makeProps;

const TOUCH = [];
export function stepProps(P, c, track, dt, events) {
  if (Array.isArray(P)) return; // old callers
  P.t += dt;
  use(c);
  carFrame(c, F);
  // 1. props near the car (by their home cell) + any that are moving / moved
  TOUCH.length = 0;
  const reach = HL + 1.2;
  for (let i = Math.floor((c.x - reach) / PCELL); i <= Math.floor((c.x + reach) / PCELL); i++)
    for (let j = Math.floor((c.z - reach) / PCELL); j <= Math.floor((c.z + reach) / PCELL); j++) {
      const list = P.grid.get(pkey(i, j));
      if (list) for (const k of list) if (!k.down) TOUCH.push(k);
    }
  for (const k of P.awake) TOUCH.push(k);
  for (const k of TOUCH) {
    if (Math.abs(k.x - c.x) > reach || Math.abs(k.z - c.z) > reach) continue;
    const r = k.def.r;
    const m = k.def.m;
    const hit = boxVsCircle(c, k.x, k.z, r, F);
    if (!hit) continue;
    const rx = hit.px - c.x;
    const rz = hit.pz - c.z;
    const vpx = c.vx + c.w * rz - k.vx;
    const vpz = c.vz - c.w * rx - k.vz;
    const vn = vpx * hit.nx + vpz * hit.nz;
    if (vn < 0) {
      const rn = hit.nx * rz - hit.nz * rx;
      const j = (-(1 + 0.4) * vn) / (1 / M + (rn * rn) / I + 1 / m);
      c.vx += (j * hit.nx) / M;
      c.vz += (j * hit.nz) / M;
      c.w += (j * rn) / I;
      k.vx -= (j * hit.nx) / m;
      k.vz -= (j * hit.nz) / m;
      k.spin = (Math.random() - 0.5) * 2 * BUMP.coneSpin * (k.kind === 'cone' || k.kind === 'bin' || k.kind === 'barrel' ? 1 : 0.3);
      if (!k.down) {
        events.push({ type: 'prop', kind: k.kind, x: k.x, z: k.z, speed: -vn });
        const sp = Math.hypot(k.vx, k.vz) || 1;
        k.fx = k.vx / sp;
        k.fz = k.vz / sp;
      }
      k.down = true;
      k.hitT = 0;
      P.awake.add(k);
      P.version++;
    }
    k.x -= hit.nx * hit.depth;
    k.z -= hit.nz * hit.depth;
  }
  // 2. move the awake ones (slide, spin, bounce off walls); tidy far-away knocked ones back home
  for (const k of P.awake) {
    const r = k.def.r;
    k.hitT += dt;
    if (k.fall < 1) k.fall = Math.min(1, k.fall + dt * (0.6 + k.fall * 4));
    if (k.vx || k.vz) {
      k.x += k.vx * dt;
      k.z += k.vz * dt;
      k.ang += k.spin * dt;
      const d = Math.exp(-k.def.drag * dt);
      k.vx *= d;
      k.vz *= d;
      k.spin *= d;
      if (Math.hypot(k.vx, k.vz) < 0.05) k.vx = k.vz = k.spin = 0;
      for (const s of track.near(k.x, k.z, r + 0.5)) {
        let nx = 0;
        let nz = 0;
        let depth = 0;
        if (s.type === 'circle') {
          const dx = k.x - s.x;
          const dz = k.z - s.z;
          const d2 = Math.hypot(dx, dz);
          if (d2 >= s.r + r || d2 < 1e-6) continue;
          nx = dx / d2;
          nz = dz / d2;
          depth = s.r + r - d2;
        } else {
          const dx = k.x - s.x;
          const dz = k.z - s.z;
          const a = dx * s.ux + dz * s.uz;
          const b = dx * s.vx + dz * s.vz;
          const qa = Math.max(-s.hx, Math.min(s.hx, a));
          const qb = Math.max(-s.hz, Math.min(s.hz, b));
          const ea = a - qa;
          const eb = b - qb;
          const d2 = Math.hypot(ea, eb);
          if (d2 >= r) continue;
          if (d2 > 1e-6) {
            nx = (s.ux * ea + s.vx * eb) / d2;
            nz = (s.uz * ea + s.vz * eb) / d2;
            depth = r - d2;
          } else {
            const oa = s.hx - Math.abs(a);
            const ob = s.hz - Math.abs(b);
            if (oa < ob) {
              nx = s.ux * Math.sign(a || 1);
              nz = s.uz * Math.sign(a || 1);
              depth = oa + r;
            } else {
              nx = s.vx * Math.sign(b || 1);
              nz = s.vz * Math.sign(b || 1);
              depth = ob + r;
            }
          }
        }
        k.x += nx * depth;
        k.z += nz * depth;
        const vn = k.vx * nx + k.vz * nz;
        if (vn < 0) {
          k.vx -= 1.4 * vn * nx;
          k.vz -= 1.4 * vn * nz;
        }
      }
      P.version++;
    } else if (k.hitT > 25 && Math.hypot(k.x - c.x, k.z - c.z) > 160) {
      resetProp(k);
      P.awake.delete(k);
      P.version++;
    }
  }
}
export const stepCones = stepProps;

function resetProp(k) {
  Object.assign(k, { x: k.x0, z: k.z0, vx: 0, vz: 0, spin: 0, ang: k.rot0, down: false, hitT: -1, fall: 0 });
}
export function resetProps(P) {
  if (Array.isArray(P)) return;
  for (const k of P.awake) resetProp(k);
  P.awake.clear();
  P.version++;
}
export const resetCones = resetProps;

const EP = Array.from({ length: 8 }, () => [0, 0]);
function edgePoints(c) {
  let n = 0;
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    EP[n][0] = c.x + F.fx * HL * a + F.lx * HW * b;
    EP[n][1] = c.z + F.fz * HL * a + F.lz * HW * b;
    n++;
  }
  return EP;
}

// how far is the nearest wall from the car's body (for "close to the wall" drift bonuses)
export function wallGap(c, track, reach = 4) {
  use(c);
  carFrame(c, F);
  let best = reach;
  for (const s of track.near(c.x, c.z, HL + reach)) {
    for (const [kx, kz] of edgePoints(c)) {
      let d;
      if (s.type === 'circle') d = Math.hypot(kx - s.x, kz - s.z) - s.r;
      else {
        const dx = kx - s.x;
        const dz = kz - s.z;
        const ea = Math.max(0, Math.abs(dx * s.ux + dz * s.uz) - s.hx);
        const eb = Math.max(0, Math.abs(dx * s.vx + dz * s.vz) - s.hz);
        d = Math.hypot(ea, eb);
      }
      if (d < best) best = d;
    }
  }
  return Math.max(0, best);
}
