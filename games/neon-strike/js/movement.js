// =============================================================
//  MOVEMENT — one controller for the player AND the bots
// =============================================================
//  Two styles (picked on the menu, used by everyone in the match):
//   • Tactical: walk / sprint / crouch / jump
//   • Arena:    faster, + slide, double-jump, air-dash, jump pads
//
//  Anti-glitch rules:
//   • movement is split into ≤ 0.25 m sub-steps (no tunnelling)
//   • after every sub-step the character is pushed out of walls
//   • if somehow still inside something, we undo the move
// =============================================================

export const STYLES = {
  tactical: {
    walk: 4.4, sprint: 6.7, crouch: 2.4, accel: 42, airAccel: 8, friction: 11,
    gravity: 22, jumpV: 7.1, doubleJumpV: 0, dash: false, slide: false, pads: false,
  },
  arena: {
    walk: 7.0, sprint: 9.2, crouch: 3.3, accel: 62, airAccel: 16, friction: 9,
    gravity: 22, jumpV: 7.8, doubleJumpV: 7.4, dash: true, slide: true, pads: true,
    dashSpeed: 17, dashTime: 0.17, dashCooldown: 1.5,
    slideBoost: 3.2, slideTime: 0.85, slideFriction: 1.6, slideMinSpeed: 6.2,
  },
};

export const BODY = {
  radius: 0.38,
  stand: 1.8,
  crouch: 1.25,
  eyeStand: 1.62,
  eyeCrouch: 1.08,
};

const SUBSTEP = 0.25;

export function createMover() {
  return {
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    yaw: 0, // 0 = looking toward -z; turning right makes it smaller
    pitch: 0,
    onGround: true,
    crouching: false,
    crouchAmt: 0, // smooth 0..1 for camera/hitbox
    sprinting: false,
    sliding: 0, // seconds of slide left
    dashing: 0, // seconds of dash left
    dashCd: 0,
    jumpsLeft: 1,
    padFlight: false,
    padCd: 0,
    landed: 0, // impact speed of the last landing (for camera dip / sound)
    moved: 0, // distance moved this step (footsteps)
    speedMult: 1, // weapon/ADS speed modifier
  };
}

export function eyeHeight(m) {
  return BODY.eyeStand + (BODY.eyeCrouch - BODY.eyeStand) * m.crouchAmt;
}
export function bodyHeight(m) {
  return BODY.stand + (BODY.crouch - BODY.stand) * m.crouchAmt;
}

const p = { x: 0, z: 0 };

// input: { mx, mz (local move -1..1: mx right, mz forward), jump (pressed this step),
//          crouch (held), sprint (held), dash (pressed this step) }
export function stepMover(m, input, dt, map, styleName, events) {
  const S = STYLES[styleName];
  m.landed = 0;
  m.dashCd = Math.max(0, m.dashCd - dt);
  m.padCd = Math.max(0, m.padCd - dt);

  // ---- wish direction from input + where we're looking ----
  const sin = Math.sin(m.yaw);
  const cos = Math.cos(m.yaw);
  // forward = (-sin, -cos), right = (cos, -sin)
  let wx = -sin * input.mz + cos * input.mx;
  let wz = -cos * input.mz - sin * input.mx;
  const wl = Math.hypot(wx, wz);
  if (wl > 1) {
    wx /= wl;
    wz /= wl;
  }
  const hasWish = wl > 0.01;

  // ---- crouch / sprint ----
  const wantCrouch = !!input.crouch;
  m.sprinting = !!input.sprint && input.mz > 0.3 && !wantCrouch && m.sliding <= 0;
  const hSpeed = Math.hypot(m.vel.x, m.vel.z);
  if (S.slide && wantCrouch && !m.crouching && m.onGround && hSpeed > S.slideMinSpeed && m.sliding <= 0) {
    // start a slide: a burst of speed in the direction you're moving
    const k = Math.min(13, hSpeed + S.slideBoost) / hSpeed;
    m.vel.x *= k;
    m.vel.z *= k;
    m.sliding = S.slideTime;
    events?.push({ type: 'slide' });
  }
  m.crouching = wantCrouch || m.sliding > 0;
  m.crouchAmt += ((m.crouching ? 1 : 0) - m.crouchAmt) * Math.min(1, dt * 12);

  // ---- dash (Arena) ----
  if (S.dash && input.dash && m.dashCd <= 0) {
    const dx = hasWish ? wx : -sin;
    const dz = hasWish ? wz : -cos;
    const l = Math.hypot(dx, dz) || 1;
    m.vel.x = (dx / l) * S.dashSpeed;
    m.vel.z = (dz / l) * S.dashSpeed;
    m.vel.y = Math.max(0, m.vel.y * 0.3);
    m.dashing = S.dashTime;
    m.dashCd = S.dashCooldown;
    m.padFlight = false;
    events?.push({ type: 'dash' });
  }

  // ---- jumping ----
  if (input.jump) {
    if (m.onGround) {
      m.vel.y = S.jumpV;
      m.onGround = false;
      m.jumpsLeft = S.doubleJumpV ? 1 : 0;
      m.sliding = 0;
      events?.push({ type: 'jump' });
    } else if (m.jumpsLeft > 0 && S.doubleJumpV) {
      m.vel.y = S.doubleJumpV;
      m.jumpsLeft = 0;
      m.padFlight = false;
      events?.push({ type: 'jump2' });
    }
  }

  // ---- speeds ----
  let maxSpeed = m.crouching ? S.crouch : m.sprinting ? S.sprint : S.walk;
  maxSpeed *= m.speedMult;

  if (m.dashing > 0) {
    m.dashing -= dt;
    if (m.dashing <= 0) {
      // keep a bit of the dash momentum, but not all of it
      const s = Math.hypot(m.vel.x, m.vel.z);
      const cap = S.sprint * 1.15;
      if (s > cap) {
        m.vel.x *= cap / s;
        m.vel.z *= cap / s;
      }
    }
  } else if (m.onGround) {
    if (m.sliding > 0) {
      m.sliding -= dt;
      const s = Math.hypot(m.vel.x, m.vel.z);
      const ns = Math.max(0, s - S.slideFriction * dt * 4);
      if (s > 0) {
        m.vel.x *= ns / s;
        m.vel.z *= ns / s;
      }
      if (ns < 4) m.sliding = 0;
    } else {
      // ground friction
      const s = Math.hypot(m.vel.x, m.vel.z);
      if (s > 0) {
        const drop = Math.max(s, 2) * S.friction * dt * (hasWish ? 0.35 : 1);
        const ns = Math.max(0, s - drop);
        m.vel.x *= ns / s;
        m.vel.z *= ns / s;
      }
      accelerate(m, wx, wz, maxSpeed, S.accel, dt, hasWish);
    }
  } else if (!m.padFlight) {
    accelerate(m, wx, wz, maxSpeed, S.airAccel, dt, hasWish);
  }

  // ---- gravity ----
  if (!m.onGround && m.dashing <= 0) m.vel.y -= S.gravity * dt;

  // ---- move horizontally in small safe steps ----
  const startX = m.pos.x;
  const startZ = m.pos.z;
  const dxT = m.vel.x * dt;
  const dzT = m.vel.z * dt;
  const n = Math.max(1, Math.ceil(Math.hypot(dxT, dzT) / SUBSTEP));
  for (let k = 0; k < n; k++) {
    p.x = m.pos.x + dxT / n;
    p.z = m.pos.z + dzT / n;
    const wantX = p.x;
    const wantZ = p.z;
    map.collide(p, BODY.radius, m.pos.y);
    // slide along walls: remove the velocity that pushes into them
    const px = p.x - wantX;
    const pz = p.z - wantZ;
    const pl = Math.hypot(px, pz);
    if (pl > 1e-6) {
      const nx = px / pl;
      const nz = pz / pl;
      const into = m.vel.x * nx + m.vel.z * nz;
      if (into < 0) {
        m.vel.x -= into * nx;
        m.vel.z -= into * nz;
      }
    }
    m.pos.x = p.x;
    m.pos.z = p.z;
  }
  // never leave the map
  m.pos.x = Math.min(map.W - 1.5, Math.max(1.5, m.pos.x));
  m.pos.z = Math.min(map.D - 1.5, Math.max(1.5, m.pos.z));
  m.moved = Math.hypot(m.pos.x - startX, m.pos.z - startZ);

  // ---- vertical: ground, stairs, falling ----
  m.pos.y += m.vel.y * dt;
  const wasGround = m.onGround;
  // falling past a ledge? push out of it at the NEW height too
  p.x = m.pos.x;
  p.z = m.pos.z;
  map.collide(p, BODY.radius, m.pos.y);
  m.pos.x = p.x;
  m.pos.z = p.z;
  const ground = map.groundUnder(m.pos.x, m.pos.z, 0.3, m.pos.y);
  // rising past a ledge we can step onto: don't sink into its corner
  if (ground > m.pos.y && m.vel.y > 0) m.pos.y = ground;
  if (ground > -1 && m.vel.y <= 0 && (m.pos.y <= ground || (wasGround && m.pos.y - ground < 0.6))) {
    if (!wasGround) m.landed = -m.vel.y;
    m.pos.y = ground;
    m.vel.y = 0;
    m.onGround = true;
    m.jumpsLeft = S.doubleJumpV ? 1 : 0;
    m.padFlight = false;
  } else {
    m.onGround = false;
  }

  // ---- safety net: if we ended up inside something, undo ----
  if (map.overlaps(m.pos.x, m.pos.z, BODY.radius * 0.9, m.pos.y)) {
    m.pos.x = startX;
    m.pos.z = startZ;
    const g2 = map.groundUnder(startX, startZ, 0.3, m.pos.y + 1);
    if (g2 > m.pos.y) m.pos.y = g2;
  }

  // ---- jump pads (Arena) ----
  if (S.pads && m.onGround && m.padCd <= 0) {
    for (const pad of map.pads) {
      if (Math.hypot(m.pos.x - pad.x, m.pos.z - pad.z) < 0.85) {
        launchFromPad(m, pad, map, S.gravity);
        events?.push({ type: 'pad' });
        break;
      }
    }
  }
}

function accelerate(m, wx, wz, maxSpeed, accel, dt, hasWish) {
  if (!hasWish) return;
  const cur = m.vel.x * wx + m.vel.z * wz;
  const add = maxSpeed - cur;
  if (add <= 0) return;
  const a = Math.min(add, accel * dt * maxSpeed * 0.15);
  m.vel.x += wx * a;
  m.vel.z += wz * a;
  // cap horizontal speed while on the ground (no endless bunny-hop gains)
  if (m.onGround) {
    const s = Math.hypot(m.vel.x, m.vel.z);
    if (s > maxSpeed && m.sliding <= 0) {
      m.vel.x *= maxSpeed / s;
      m.vel.z *= maxSpeed / s;
    }
  }
}

// Fly from a pad to its target in a nice arc
export function launchFromPad(m, pad, map, gravity) {
  const ty = map.heightAt(pad.tx, pad.tz);
  const dx = pad.tx - m.pos.x;
  const dz = pad.tz - m.pos.z;
  const dist = Math.hypot(dx, dz);
  const T = Math.min(1.9, Math.max(0.9, dist / 14));
  m.vel.x = dx / T;
  m.vel.z = dz / T;
  m.vel.y = (ty - m.pos.y + 0.5 * gravity * T * T) / T;
  m.onGround = false;
  m.padFlight = true;
  m.padCd = 0.6;
  m.sliding = 0;
}
