// =============================================================
//  PHYSICS — first-person walking, crouching, jumping (DOM-free)
// =============================================================
//  Fixed 60 Hz steps. You're a round body (TUNING.radius) that
//  slides along walls. The ground under you is the highest floor
//  that's no higher than your knees (TUNING.stepUp): boxes, the
//  stair ramp, landings. Going down the stair you stay stuck to it.
//
//  Every footstep makes a noise (p.noise = how far it carries, in
//  metres) that the Keeper can hear: running is LOUD, crouching is
//  silent.
// =============================================================

import { HOLD, helixTs, helixY, helixUnder, segDist } from './hold.js';

export const TUNING = {
  walk: 3.1,
  run: 5.3,
  crouch: 1.55,
  accel: 12, // how fast you reach your speed (per second, exponential)
  airAccel: 2.5,
  jump: 4.5,
  gravity: 17,
  radius: 0.3,
  height: 1.75,
  crouchHeight: 1.15,
  eye: 1.62,
  crouchEye: 1.02,
  stepUp: 0.45,
  snapDown: 0.6,
  // footsteps: stride length and how far the sound carries
  stride: { walk: 0.78, run: 1.05, crouch: 0.62 },
  noise: { walk: 2.4, run: 9, crouch: 0, land: 6 },
};

export function createPlayer(x, y, z, yaw = 0) {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0,
    yaw, pitch: 0,
    ground: true,
    crouch: false,
    crouchK: 0, // 0 standing … 1 crouched (eased)
    stride: 0,
    noise: 0,
    lastGround: y,
    floor: 'room', // what you stand on: 'metal' | 'room'
    events: [],
    input: { mx: 0, mz: 0, run: false, jump: false },
  };
}

export function place(p, x, y, z, yaw) {
  p.x = x; p.y = y; p.z = z;
  p.vx = p.vy = p.vz = 0;
  if (yaw !== undefined) p.yaw = yaw;
  p.pitch = 0;
  p.ground = true;
  p.lastGround = y;
  p.noise = 0;
}

export const bodyHeight = (p) => TUNING.height + (TUNING.crouchHeight - TUNING.height) * p.crouchK;
export const eyeHeight = (p) => TUNING.eye + (TUNING.crouchEye - TUNING.eye) * p.crouchK;

// Highest floor under (x, z) no higher than y + up
export function floorAt(L, x, z, y, up = TUNING.stepUp) {
  let g = -Infinity;
  let kind = 'room';
  for (const b of L.boxes) {
    if (b.off || b.see) continue;
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
    // a top you can stand on: low enough to step onto, with room for your head above it
    if (b.y1 <= y + up && b.y1 > g && ceilingAt(L, x, z, b.y1 + 0.05) - b.y1 >= TUNING.height + 0.02) {
      g = b.y1;
      kind = b.look === 'bridge' ? 'metal' : 'room';
    }
  }
  const h = helixUnder(x, z, y, up);
  if (h > g) {
    g = h;
    kind = 'metal';
  }
  return { y: g, kind };
}

// Lowest thing overhead (anything whose bottom is above `y`)
export function ceilingAt(L, x, z, y) {
  let c = Infinity;
  const r = TUNING.radius - 0.05;
  for (const b of L.boxes) {
    if (b.off || b.see || b.y0 < y) continue;
    if (x < b.x0 - r || x > b.x1 + r || z < b.z0 - r || z > b.z1 + r) continue;
    if (b.y0 < c) c = b.y0;
  }
  return c;
}

// Is the player standing in the gap where a bridge meets the stair?
function onBridgeGap(L, x, z, y) {
  for (const b of L.bridges) {
    if (Math.abs(y - b.y) > 1.0) continue;
    const s = x * b.ax + z * b.az;
    const w = -x * b.az + z * b.ax;
    if (s > 0 && Math.abs(w) < HOLD.BW / 2) return true;
  }
  return false;
}

// Push the body out of everything solid
export function collide(p, L) {
  const r = TUNING.radius;
  const feet = p.y;
  const head = p.y + bodyHeight(p);
  for (let pass = 0; pass < 2; pass++) {
    for (const b of L.boxes) {
      if (b.off) continue;
      if (b.y1 <= feet + TUNING.stepUp || b.y0 >= head) continue; // a floor you can step on, or above you
      // overhead (ceilings, lintels): straight above you it's a ceiling (stepPlayer stops your head)
      if (b.y0 > feet + 1.0 && p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1) continue;
      const cx = Math.max(b.x0, Math.min(b.x1, p.x));
      const cz = Math.max(b.z0, Math.min(b.z1, p.z));
      const dx = p.x - cx, dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2);
        p.x += (dx / d) * (r - d);
        p.z += (dz / d) * (r - d);
      } else {
        // centre inside the box: leave by the nearest side
        const opts = [
          [b.x0 - r - p.x, 0],
          [b.x1 + r - p.x, 0],
          [0, b.z0 - r - p.z],
          [0, b.z1 + r - p.z],
        ];
        opts.sort((a, c) => Math.abs(a[0] + a[1]) - Math.abs(c[0] + c[1]));
        p.x += opts[0][0];
        p.z += opts[0][1];
      }
    }
    for (const g of L.segs) {
      if (g.y1 <= feet + 0.05 || g.y0 >= head) continue;
      const dx = g.x1 - g.x0, dz = g.z1 - g.z0;
      const u = Math.max(0, Math.min(1, ((p.x - g.x0) * dx + (p.z - g.z0) * dz) / (dx * dx + dz * dz)));
      const qx = p.x - (g.x0 + dx * u), qz = p.z - (g.z0 + dz * u);
      const d = Math.hypot(qx, qz);
      const min = r + g.r;
      if (d < min && d > 1e-6) {
        p.x += (qx / d) * (min - d);
        p.z += (qz / d) * (min - d);
      }
    }
    // the central column
    let rr = Math.hypot(p.x, p.z);
    const minR = HOLD.R_IN + r;
    if (rr < minR) {
      const nx = rr > 1e-6 ? p.x / rr : 1, nz = rr > 1e-6 ? p.z / rr : 0;
      p.x = nx * minR;
      p.z = nz * minR;
      rr = minR;
    }
    // the stair's outer railing (open only where a bridge joins a landing)
    const maxR = HOLD.R_OUT - r;
    if (rr > maxR && rr < HOLD.R_OUT + 0.5) {
      let rail = false;
      for (const t of helixTs(p.x, p.z, feet)) {
        const h = helixY(t);
        if (feet > h - 1.5 && feet < h + 1.6) rail = true;
      }
      if (rail && !onBridgeGap(L, p.x, p.z, feet)) {
        p.x *= maxR / rr;
        p.z *= maxR / rr;
      }
    }
  }
}

export function stepPlayer(p, L, dt) {
  const T = TUNING;
  const inp = p.input;
  p.events.length = 0;
  p.noise = 0;

  // crouch eases in / out
  p.crouchK += ((p.crouch ? 1 : 0) - p.crouchK) * Math.min(1, dt * 10);

  // where you want to go
  let mx = inp.mx, mz = inp.mz;
  const m = Math.hypot(mx, mz);
  if (m > 1) { mx /= m; mz /= m; }
  const running = inp.run && !p.crouch && mz > 0.1;
  const top = p.crouch ? T.crouch : running ? T.run : T.walk;
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  // forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw)
  const wx = (-s * mz + c * mx) * top;
  const wz = (-c * mz - s * mx) * top;
  const k = 1 - Math.exp(-(p.ground ? T.accel : T.airAccel) * dt);
  p.vx += (wx - p.vx) * k;
  p.vz += (wz - p.vz) * k;

  // jump
  if (inp.jump && p.ground && !p.crouch) {
    p.vy = T.jump;
    p.ground = false;
    p.events.push({ type: 'jump' });
  }
  inp.jump = false;

  // move sideways in small pieces so you never pass through a thin wall
  const ox = p.x, oz = p.z;
  const dist = Math.hypot(p.vx, p.vz) * dt;
  const n = Math.max(1, Math.ceil(dist / 0.1));
  for (let i = 0; i < n; i++) {
    p.x += (p.vx * dt) / n;
    p.z += (p.vz * dt) / n;
    collide(p, L);
  }
  // walls take away the speed you pushed into them
  if (dt > 0) {
    const ax = (p.x - ox) / dt, az = (p.z - oz) / dt;
    if (Math.hypot(ax, az) < Math.hypot(p.vx, p.vz) - 0.01) {
      p.vx = ax;
      p.vz = az;
    }
  }

  // up and down
  const wasGround = p.ground;
  p.vy -= T.gravity * dt;
  let ny = p.y + p.vy * dt;
  const f = floorAt(L, p.x, p.z, p.y);
  if (ny <= f.y) {
    if (!wasGround && p.vy < -5) {
      p.events.push({ type: 'land', hard: p.vy < -9 });
      p.noise = Math.max(p.noise, T.noise.land);
    }
    ny = f.y;
    p.vy = 0;
    p.ground = true;
  } else if (wasGround && p.vy <= 0 && p.y - f.y <= T.snapDown) {
    ny = f.y; // stay on the stair when walking down it
    p.vy = 0;
    p.ground = true;
  } else {
    p.ground = false;
  }
  // bump your head on ceilings
  const ceil = ceilingAt(L, p.x, p.z, Math.min(p.y, ny) + 1.0);
  if (ny + bodyHeight(p) > ceil) {
    ny = Math.max(f.y, ceil - bodyHeight(p));
    if (p.vy > 0) p.vy = 0;
    // still too tall (standing up under something low)? stay crouched
    if (ny + bodyHeight(p) > ceil) {
      const room = ceil - ny;
      p.crouchK = Math.min(1, Math.max(p.crouchK, (TUNING.height - room) / (TUNING.height - TUNING.crouchHeight)));
    }
  }
  p.y = ny;
  collide(p, L); // sinking beside furniture can't leave you inside it
  if (p.ground) {
    p.lastGround = p.y;
    p.floor = f.kind;
  }

  // footsteps
  const speed = Math.hypot(p.vx, p.vz);
  p.speed = speed;
  if (p.ground && speed > 0.4) {
    p.stride += speed * dt;
    const gait = p.crouch ? 'crouch' : speed > T.walk + 0.6 ? 'run' : 'walk';
    if (p.stride >= T.stride[gait]) {
      p.stride = 0;
      p.events.push({ type: 'step', gait, floor: p.floor });
      p.noise = Math.max(p.noise, T.noise[gait]);
    }
  }
  // fell out of the world? (shouldn't happen: there are railings everywhere)
  if (p.y < p.lastGround - 6 || !Number.isFinite(p.y)) p.events.push({ type: 'fell' });
}
