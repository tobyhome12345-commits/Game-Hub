// =============================================================
//  THE HOLD — the level map (DOM-free, so Node test bots run it)
// =============================================================
//  Deep Hold is a giant round shaft dug down into the ground. The
//  Coil (one huge spiral stair) winds up the middle round a solid
//  column; every level has a landing with a bridge out to a door in
//  the shaft wall.
//
//  Units: metres, y = up. Level 88 (Kit's home) is y = 0.
//  k = 88 - level  (k 0 = Level 88, k 1 = Level 87, k 2 = Level 86 …).
//  Angle θ = atan2(z, x). Going UP the Coil = θ getting bigger.
//  The stair turns 1.25 times per level, so each landing (and its
//  bridge) points a quarter turn further round: +x, +z, -x, -z, …
//
//  Collision shapes (used by physics.js AND by the Keeper's eyes):
//    boxes – {x0,x1,y0,y1,z0,z1}: walls, floors, furniture. A box whose
//            top is below your knees is a floor you step onto.
//            see: true = see-through (railings)   off: true = gone (open door)
//    segs  – thin walls at any angle (the two stair gates)
//    + the column, the stair itself (helixY) and its outer railing.
//  `look` on a box tells render/build.js how to draw it, so what you
//  see and what you bump into always match.
// =============================================================

export const TAU = Math.PI * 2;

export const HOLD = {
  P: 6, // height of one level
  A: 2.5 * Math.PI, // how far round the stair turns per level
  LW: 0.9, // landing width (radians)
  STEPS: 26, // steps between two landings
  R_IN: 1.5, // the central column
  R_OUT: 4.6, // outer edge of the stair
  R_WALL: 13, // the shaft wall
  BW: 2.4, // bridge width
  DOOR: 0.64, // half the width of a door gap
  K_LO: -2, // lowest level in the model (Level 90, the machine floor)
  K_HI: 10, // highest (Level 78) — above that it's all fog
};

const { P, A, LW, STEPS, R_IN, R_OUT, R_WALL, BW, DOOR, K_LO, K_HI } = HOLD;
export const FLOOR_Y = K_LO * P; // the machine floor, bottom of the shaft
export const T_LO = K_LO * A - LW / 2; // the stair exists between these angles
export const T_HI = K_HI * A + LW / 2;
export const levelName = (k) => 88 - k;

// which way a level's bridge points (always along an axis)
export function axisOf(k) {
  const a = k * A;
  return { a, ax: Math.round(Math.cos(a)), az: Math.round(Math.sin(a)) };
}

// ---------- the stair ----------
// Walking height of the stair at unwrapped angle t (a smooth ramp)
export function helixY(t) {
  t = Math.max(T_LO, Math.min(T_HI, t));
  const k = Math.floor((t + LW / 2) / A);
  const t0 = k * A + LW / 2;
  if (t <= t0) return k * P; // on a landing
  return k * P + ((t - t0) / (A - LW)) * P;
}

// Height of the step tread you SEE at t (the ramp runs through the treads)
export function stepY(t) {
  t = Math.max(T_LO, Math.min(T_HI, t));
  const k = Math.floor((t + LW / 2) / A);
  const t0 = k * A + LW / 2;
  if (t <= t0) return k * P;
  const j = Math.min(STEPS - 1, Math.floor(((t - t0) / (A - LW)) * STEPS));
  return k * P + ((j + 1) / (STEPS + 1)) * P;
}

// The unwrapped angles of the stair turns passing (x, z) near height y
export function helixTs(x, z, y) {
  const th = Math.atan2(z, x);
  const m0 = Math.round(((y / P) * A - th) / TAU);
  const out = [];
  for (let m = m0 - 1; m <= m0 + 1; m++) {
    const t = th + m * TAU;
    if (t >= T_LO && t <= T_HI) out.push(t);
  }
  return out;
}

// Highest stair surface under (x, z) that is no higher than y + up
export function helixUnder(x, z, y, up = 0) {
  const r = Math.hypot(x, z);
  if (r < R_IN - 0.05 || r > R_OUT) return -Infinity;
  let best = -Infinity;
  for (const t of helixTs(x, z, y)) {
    const h = helixY(t);
    if (h <= y + up && h > best) best = h;
  }
  return best;
}

// A point on the stair at angle t, radius r (y = walking height)
export function helixPoint(t, r = 3.05) {
  return { x: Math.cos(t) * r, y: helixY(t), z: Math.sin(t) * r };
}

// ---------- building the map ----------
export function createHold() {
  const L = {
    boxes: [],
    segs: [],
    bridges: [],
    rooms: [], // inside these the shaft wall doesn't block sight (rooms have their own walls)
    lamps: [],
    things: [], // things you can look at / use with E
    patrol: null,
    spawn: { x: 20.7, y: 0, z: -2.3, yaw: Math.PI / 2 },
    outside: { x: 11.6, y: 0, z: 0, yaw: Math.PI / 2 }, // checkpoint: just outside the flat
    endAt: null,
  };
  const box = (x0, x1, y0, y1, z0, z1, look, extra) => {
    const b = { x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0, y1, z0: Math.min(z0, z1), z1: Math.max(z0, z1), look, ...extra };
    L.boxes.push(b);
    return b;
  };
  // a box in a level's own frame: s = metres out along its bridge, w = sideways
  const abox = (k, s0, s1, w0, w1, y0, y1, look, extra) => {
    const { ax, az } = axisOf(k);
    const xs = [s0 * ax - w0 * az, s1 * ax - w1 * az];
    const zs = [s0 * az + w0 * ax, s1 * az + w1 * ax];
    return box(xs[0], xs[1], y0, y1, zs[0], zs[1], look, extra);
  };
  const thing = (id, x, y, z, label, extra) => L.things.push({ id, x, y, z, label, reach: 2.1, ...extra });
  const lamp = (x, y, z, r, i, color, extra) => L.lamps.push({ x, y, z, r, i, color, ...extra });

  // --- every level: a bridge from the stair out to a door in the wall ---
  for (let k = K_LO + 1; k <= K_HI; k++) {
    const y = k * P;
    const { a, ax, az } = axisOf(k);
    L.bridges.push({ k, y, a, ax, az, walk: k >= 0 && k <= 2 });
    abox(k, R_OUT - 0.35, R_WALL + 0.1, -BW / 2, BW / 2, y - 0.25, y, 'bridge');
    // railings (taller than they look, so you can't hop over)
    abox(k, R_OUT - 0.1, R_WALL - 0.05, -BW / 2 - 0.05, -BW / 2 + 0.05, y, y + 1.4, 'rail', { see: true });
    abox(k, R_OUT - 0.1, R_WALL - 0.05, BW / 2 - 0.05, BW / 2 + 0.05, y, y + 1.4, 'rail', { see: true });
    // the wall either side of the door gap (the round wall itself is drawn as a cylinder)
    abox(k, R_WALL, R_WALL + 0.3, -BW / 2 - 0.4, -DOOR, y - 0.3, y + 3, null);
    abox(k, R_WALL, R_WALL + 0.3, DOOR, BW / 2 + 0.4, y - 0.3, y + 3, null);
    // every door is shut except Kit's (k 0, opens with E) and the stores (k 1, open)
    if (k !== 1) {
      const door = abox(k, R_WALL - 0.02, R_WALL + 0.1, -DOOR, DOOR, y, y + 2.2, k === 0 ? 'flatDoor' : 'door');
      if (k === 0) L.flatDoor = door;
    }
  }

  // --- Kit's flat, Level 88 (behind the +x door) ---
  L.rooms.push({ x0: 12.6, x1: 22.4, z0: -4.4, z1: 4.4, y0: -0.5, y1: 3.2 });
  box(12.9, 22.25, -0.3, 0, -4.25, 4.25, 'floorFlat');
  box(12.9, 22.25, 2.7, 2.95, -4.25, 4.25, 'ceil');
  box(13.05, 13.3, 0, 2.7, -4.25, -DOOR, 'wall');
  box(13.05, 13.3, 0, 2.7, DOOR, 4.25, 'wall');
  box(13.05, 13.3, 2.2, 2.7, -DOOR, DOOR, 'wall');
  box(22, 22.25, 0, 2.7, -4.25, 4.25, 'wall');
  box(13.05, 22.25, 0, 2.7, -4.25, -4, 'wall');
  box(13.05, 22.25, 0, 2.7, 4, 4.25, 'wall');
  // inner walls: main room | Kit's room / Dad's room
  box(18.4, 18.6, 0, 2.7, -4, -2.7, 'wall');
  box(18.4, 18.6, 0, 2.7, -1.6, 1.6, 'wall');
  box(18.4, 18.6, 0, 2.7, 2.7, 4, 'wall');
  box(18.4, 18.6, 2.15, 2.7, -2.7, -1.6, 'wall');
  box(18.4, 18.6, 2.15, 2.7, 1.6, 2.7, 'wall');
  box(18.6, 22, 0, 2.7, -0.1, 0.1, 'wall');
  // main room
  box(14.2, 17.6, 0, 0.92, -4, -3.4, 'counter');
  box(14.2, 16.0, 1.55, 2.25, -4, -3.65, 'cupboard');
  box(15.2, 16.6, 0, 0.78, 0.4, 1.6, 'table');
  box(14.55, 15.0, 0, 0.47, 0.75, 1.25, 'chair');
  box(16.75, 17.55, 0, 0.42, 1.9, 2.35, 'chairDown');
  box(14.0, 16.0, 0, 1.9, 3.62, 4, 'shelf');
  box(13.55, 14.45, 0, 0.9, 2.55, 3.55, 'armchair');
  // Kit's room
  box(20.0, 22, 0, 0.5, -4, -3.0, 'bed');
  box(18.6, 19.6, 0, 0.76, -1.0, -0.1, 'desk');
  // Dad's room
  box(20.0, 22, 0, 0.5, 3.0, 4, 'bedDad');
  box(18.7, 19.4, 0, 2.0, 3.4, 4, 'locker');
  lamp(15.8, 2.45, 0, 6, 1, '#ffc98a', { room: 0 });
  lamp(19.15, 1.15, -0.5, 3.2, 0.65, '#ffb46b', { room: 0 });

  thing('pillow', 21.55, 0.62, -3.5, 'Look under your pillow');
  thing('clock', 17.95, 1.85, -3.97, 'Look at the old clock');
  thing('drawing', 19.1, 0.8, -0.55, "Look at Kit's drawing");
  thing('poster', 13.32, 1.55, -2.35, 'Read the poster');
  thing('radio', 14.5, 2.05, 3.8, 'Turn on the radio');
  thing('frame', 15.5, 2.0, 3.8, 'Look at the photo frame');
  thing('lockerDad', 19.05, 1.1, 3.4, "Look in Dad's locker");
  thing('flatDoor', 13.1, 1.1, 0, 'Open the door', { reach: 2.4 });

  // --- Stores 87 (behind the +z door, Level 87) ---
  L.rooms.push({ x0: -4.4, x1: 4.4, z0: 12.6, z1: 20, y0: 5.5, y1: 9.2 });
  box(-4.25, 4.25, 5.7, 6, 12.9, 19.75, 'floorStore');
  box(-4.25, 4.25, 8.7, 8.95, 12.9, 19.75, 'ceil');
  box(-4.25, -DOOR, 6, 8.7, 13.05, 13.3, 'wall');
  box(DOOR, 4.25, 6, 8.7, 13.05, 13.3, 'wall');
  box(-DOOR, DOOR, 8.2, 8.7, 13.05, 13.3, 'wall');
  box(-4.25, 4.25, 6, 8.7, 19.5, 19.75, 'wall');
  box(-4.25, -4, 6, 8.7, 13.05, 19.75, 'wall');
  box(4, 4.25, 6, 8.7, 13.05, 19.75, 'wall');
  box(-4, -3.35, 6, 8.2, 14.2, 19.2, 'shelf');
  box(3.35, 4, 6, 8.2, 14.2, 19.2, 'shelf');
  box(-2.9, -1.9, 6, 7.0, 17.6, 18.6, 'crate');
  box(-2.8, -2.0, 7.0, 7.8, 17.7, 18.5, 'crate');
  box(1.8, 2.9, 6, 7.0, 15.0, 16.1, 'crate');
  box(-2.8, -2.0, 6, 6.8, 14.0, 14.8, 'crate');
  box(-1.4, 1.4, 6, 6.95, 18.9, 19.5, 'bench');
  lamp(0, 8.5, 16.4, 6, 1, '#ffd9a0', { room: 1 });
  thing('schedule', 1.5, 7.45, 13.32, 'Read the paper on the wall');
  thing('crates', 2.35, 7.1, 15.55, 'Look in the crate');

  // --- lamps out in the shaft ---
  lamp(1.62, 2.4, 0, 5, 0.55, '#ffb36b'); // on the column at landing 88
  lamp(12.55, 2.75, 0, 6.5, 1, '#ffbe78'); // over Kit's door
  lamp(0, 8.4, 1.62, 5.5, 0.9, '#ffb36b'); // on the column at landing 87
  lamp(0, 8.75, 12.55, 6.5, 1, '#ffbe78'); // over the stores door
  lamp(-12.55, 14.75, 0, 6.5, 1, '#ffbe78'); // over the pump room door (86)
  lamp(0, FLOOR_Y + 4, 0, 34, 1, '#ff7a2a', { glow: true }); // the machine floor, far below (drawn only)

  // --- Level 86: the pump room door is locked ---
  thing('door86', -12.85, 13.2, 0, 'Try the door', { reach: 2.4 });

  // --- the two gates across the stair ---
  const gate = (id, t, y0, y1) => {
    const c = Math.cos(t), s = Math.sin(t);
    const g = { id, t, x0: c * R_IN, z0: s * R_IN, x1: c * R_OUT, z1: s * R_OUT, y0, y1, r: 0.07 };
    L.segs.push(g);
    return g;
  };
  L.gateDown = gate('gateDown', -(LW / 2 + 0.07), -2, 3.2);
  L.gateUp = gate('gateUp', 2 * A + LW / 2 + 0.07, 2 * P - 1, 2 * P + 3.2);
  {
    const g = L.gateDown;
    thing('gateDown', (g.x0 + g.x1) / 2, 1.2, (g.z0 + g.z1) / 2, 'Read the sign on the gate', { reach: 2.6 });
    const u = L.gateUp;
    L.endAt = { x: (u.x0 + u.x1) / 2, y: 2 * P, z: (u.z0 + u.z1) / 2, r: 2.3 };
    lamp(Math.cos(u.t - 0.1) * 3.05, 2 * P + 2.95, Math.sin(u.t - 0.1) * 3.05, 4, 0.5, '#ff3a2a', { red: true });
  }

  L.patrol = makePatrol();
  return L;
}

// ---------- the Keeper's beat ----------
// Gate (Level 86) → down the Coil → landing 87 (a look down the stair)
// → along the bridge into the stores → and back, over and over.
function makePatrol() {
  const pts = [];
  const tGate = 2 * A + 0.2;
  for (let t = tGate; t > A; t -= 0.06) pts.push(helixPoint(t));
  pts.push(helixPoint(A));
  const landing = pts.length - 1;
  pts.push({ x: 0, y: P, z: 5.6 }, { x: 0, y: P, z: 12.4 }, { x: 0, y: P, z: 14.3 }, { x: 0.35, y: P, z: 16.5 });
  // distance along the path
  let s = 0;
  pts[0].s = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    s += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    b.s = s;
  }
  const below = helixPoint(A - 1.3);
  const stops = [
    // at the gate: stare down the stair
    { i: 0, wait: 6, look: helixPoint(tGate - 1.1), sweep: 0.35, lift: 0.6 },
    // on landing 87: shine the light down the Coil toward 88
    { i: landing, wait: 1.8, look: below, sweep: 0.25, lift: 0.4 },
    // in the stores: look round the shelves
    { i: pts.length - 1, wait: 6, look: { x: 0.35, y: P, z: 19 }, sweep: 1.15, lift: 0.9 },
  ];
  // ping-pong: gate → landing → stores → landing → gate …
  const order = [0, 1, 2, 1];
  return { pts, length: s, stops, order };
}

export function patrolAt(path, s) {
  const pts = path.pts;
  s = Math.max(0, Math.min(path.length, s));
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = pts[lo], b = pts[hi];
  const u = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u, dx: b.x - a.x, dy: b.y - a.y, dz: b.z - a.z };
}

// ---------- what's solid (for eyes and lamps) ----------
function inRoom(L, x, y, z) {
  for (const r of L.rooms) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1 && y > r.y0 && y < r.y1) return true;
  return false;
}

export function solidAt(L, x, y, z) {
  if (y < FLOOR_Y) return true;
  for (const b of L.boxes) {
    if (b.off || b.see) continue;
    if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && z > b.z0 && z < b.z1) return true;
  }
  const r = Math.hypot(x, z);
  if (r < R_IN) return true;
  if (r < R_OUT) {
    for (const t of helixTs(x, z, y)) {
      const h = helixY(t);
      if (y < h - 0.04 && y > h - 0.42) return true;
    }
  }
  if (r > R_WALL + 0.05 && !inRoom(L, x, y, z)) return true;
  for (const g of L.segs) {
    if (y < g.y0 || y > g.y1) continue;
    if (segDist(x, z, g) < g.r) return true;
  }
  return false;
}

export function segDist(x, z, g) {
  const dx = g.x1 - g.x0, dz = g.z1 - g.z0;
  const u = Math.max(0, Math.min(1, ((x - g.x0) * dx + (z - g.z0) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - (g.x0 + dx * u), z - (g.z0 + dz * u));
}

// Can you see from a to b? (skips a little at both ends: eyes and bodies)
export function lineOfSight(L, ax, ay, az, bx, by, bz, skipEnd = 0.35) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const d = Math.hypot(dx, dy, dz);
  const n = Math.ceil(d / 0.18);
  for (let i = 1; i < n; i++) {
    const s = (i / n) * d;
    if (s < 0.25 || s > d - skipEnd) continue;
    const u = s / d;
    if (solidAt(L, ax + dx * u, ay + dy * u, az + dz * u)) return false;
  }
  return true;
}

// How lit a spot is by the lamps (0 dark … 1 right under a lamp)
export function lightAt(L, x, y, z) {
  let best = 0;
  for (const l of L.lamps) {
    if (l.glow || l.off) continue;
    const d = Math.hypot(x - l.x, y - l.y, z - l.z);
    if (d >= l.r) continue;
    const v = l.i * Math.pow(1 - d / l.r, 1.3);
    if (v <= best) continue;
    if (lineOfSight(L, l.x, l.y, l.z, x, y, z, 0.05)) best = v;
  }
  return best;
}
