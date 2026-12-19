// =============================================================
//  CAMERA — third-person orbit around the runner
// =============================================================
//  yaw/pitch come from the mouse / right stick / drag. The camera
//  sits `dist` behind the look point and pulls in when a box is in
//  the way (ray vs every box, and the round wall of a tower level). On touch it slowly swings behind the
//  way you're running when you haven't looked around for a bit.
//  Forward on the run stick = the way the camera looks.
// =============================================================

export const CAM = {
  dist: 5.2,
  minDist: 1.1,
  height: 1.45, // look point above the feet
  pitch: 0.28, // starting pitch (looking down a little)
  pitchMin: -0.9,
  pitchMax: 1.2,
  fov: 66,
  fovFast: 76,
  follow: 1.6, // auto swing-behind rate (touch / gamepad)
  followDelay: 1.4, // seconds after you last looked
};

export function createCamera(camera, course) {
  const setCourse = (c) => (course = c);
  const st = {
    yaw: 0,
    pitch: CAM.pitch,
    dist: CAM.dist,
    tx: 0,
    ty: 0,
    tz: 0,
    roll: 0,
    fov: CAM.fov,
    idle: 9,
  };

  // the forward direction of the camera on the ground
  const forward = () => ({ x: Math.sin(st.yaw), z: Math.cos(st.yaw) });

  function look(dx, dy) {
    if (dx || dy) st.idle = 0;
    st.yaw -= dx;
    st.pitch = Math.max(CAM.pitchMin, Math.min(CAM.pitchMax, st.pitch + dy));
  }

  // first hit along a ray from (ox,oy,oz) in direction d (unit), up to max
  function rayHit(ox, oy, oz, dx, dy, dz, max) {
    let best = max;
    for (const b of course.boxes) {
      let t0 = 0;
      let t1 = best;
      const ax = [
        [ox, dx, b.x0 - 0.15, b.x1 + 0.15],
        [oy, dy, b.y0 - 0.15, b.y1 + 0.15],
        [oz, dz, b.z0 - 0.15, b.z1 + 0.15],
      ];
      let miss = false;
      for (const [o, d, lo, hi] of ax) {
        if (Math.abs(d) < 1e-9) {
          if (o < lo || o > hi) {
            miss = true;
            break;
          }
          continue;
        }
        let a = (lo - o) / d;
        let c = (hi - o) / d;
        if (a > c) [a, c] = [c, a];
        if (a > t0) t0 = a;
        if (c < t1) t1 = c;
        if (t0 > t1) {
          miss = true;
          break;
        }
      }
      if (!miss && t0 > 0 && t0 < best) best = t0;
    }
    // a tower level: the round wall around you (stay 0.35 m inside it)
    const cy = course.cyl;
    if (cy) {
      const px = ox - cy.x;
      const pz = oz - cy.z;
      const a = dx * dx + dz * dz;
      if (a > 1e-9) {
        const rr = cy.r - 0.35;
        const bb = px * dx + pz * dz;
        const cc = px * px + pz * pz - rr * rr;
        const t = (-bb + Math.sqrt(Math.max(0, bb * bb - a * cc))) / a;
        if (t > 0 && t < best) best = t;
      }
    }
    return best;
  }

  // p = drawn player {x, y, z, vx, vz, state, run}, dt = frame time
  function update(p, dt, auto) {
    st.idle += dt;
    // follow the runner (a touch of lag up/down so jumps feel big)
    const k = 1 - Math.exp(-18 * dt);
    const ky = 1 - Math.exp(-9 * dt);
    st.tx += (p.x - st.tx) * k;
    st.tz += (p.z - st.tz) * k;
    st.ty += (p.y + CAM.height - st.ty) * ky;

    // swing behind the running direction (touch / gamepad, after a pause)
    const hs = Math.hypot(p.vx, p.vz);
    if (auto && st.idle > CAM.followDelay && hs > 2 && p.state !== 'hang') {
      let d = Math.atan2(p.vx, p.vz) - st.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) < 2.6) st.yaw += d * Math.min(1, CAM.follow * dt * Math.min(1, hs / 6));
    }

    // tilt a little during wall runs
    let wantRoll = 0;
    if (p.state === 'wallrun' && p.run) {
      const fx = Math.sin(st.yaw);
      const fz = Math.cos(st.yaw);
      const side = -(p.run.nx * -fz + p.run.nz * fx); // wall on the right → +
      wantRoll = side * 0.09;
    }
    st.roll += (wantRoll - st.roll) * (1 - Math.exp(-6 * dt));

    // pull in when something's in the way, ease back out
    const cp = Math.cos(st.pitch);
    const dx = -Math.sin(st.yaw) * cp;
    const dz = -Math.cos(st.yaw) * cp;
    const dy = Math.sin(st.pitch);
    const free = rayHit(st.tx, st.ty, st.tz, dx, dy, dz, CAM.dist) - 0.2;
    const want = Math.max(CAM.minDist, free);
    st.dist = want < st.dist ? want : st.dist + (want - st.dist) * (1 - Math.exp(-3 * dt));

    camera.position.set(st.tx + dx * st.dist, st.ty + dy * st.dist, st.tz + dz * st.dist);
    camera.up.set(0, 1, 0);
    camera.lookAt(st.tx, st.ty, st.tz);
    camera.rotateZ(st.roll);

    // speed → wider view
    const fov = CAM.fov + (CAM.fovFast - CAM.fov) * Math.max(0, Math.min(1, (hs - 6) / 5));
    st.fov += (fov - st.fov) * (1 - Math.exp(-4 * dt));
    if (Math.abs(camera.fov - st.fov) > 0.01) {
      camera.fov = st.fov;
      camera.updateProjectionMatrix();
    }
  }

  function snap(p, yaw) {
    st.yaw = yaw;
    st.pitch = CAM.pitch;
    st.tx = p.x;
    st.ty = p.y + CAM.height;
    st.tz = p.z;
    st.dist = CAM.dist;
    st.idle = 9;
  }

  return { st, forward, look, update, snap, setCourse };
}
