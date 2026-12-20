// =============================================================
//  CHASE CAM — follows behind the car, swings out in drifts
// =============================================================
//  • it trails behind the way the car is TRAVELLING (blended with
//    where the nose points), so a drift shows the car sideways
//  • a smooth spring (lags a little when you turn, eases in and out)
//  • wider view (FOV) the faster you go, plus a tiny shake on hits
//  • pulls in when a building would block the view
// =============================================================

import { Vector3 } from 'three';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const CAM = {
  dist: 6.6, // m behind
  height: 2.35,
  lookAhead: 2.5, // look at a point this far in front of the car
  lookUp: 0.9,
  yawLag: 7, // how quickly the camera swings round (1/s; a critically damped spring: eases in AND out)
  travelBlend: 0.55, // 0 = behind the nose, 1 = behind the travel direction
  fov: 62,
  fovFast: 80, // at top speed
  fovSpeed: 60, // m/s for full fovFast
  shake: 1, // 0 = no camera shake (setting)
};

export function createChaseCam(camera, track) {
  let yaw = 0;
  let yawV = 0; // how fast the camera is swinging round (rad/s)
  let dist = CAM.dist;
  let shake = 0;
  let fov = CAM.fov;
  const pos = new Vector3();
  const look = new Vector3();
  let first = true;
  // this vehicle's camera (setCar): a truck sits further back and higher, a jet car's view widens later
  const fit = { dist: CAM.dist, height: CAM.height, lookUp: CAM.lookUp, fovSpeed: CAM.fovSpeed };
  const BLOCKS = new Set(['bldg', 'block', 'tower', 'wall', 'container', 'crane', 'site', 'mast', 'silo', 'arena', 'stall']);

  // how far along the ray from the car (x, z) toward the camera is clear (2D, buildings only)
  function clearDist(x, z, dx, dz, max) {
    let best = max;
    for (const s of track.near(x, z, max + 2)) {
      if (!BLOCKS.has(s.kind)) continue;
      if (Math.abs(s.x - x) > s.br + max + 2 || Math.abs(s.z - z) > s.br + max + 2) continue;
      let t;
      if (s.type === 'circle') {
        const ox = x - s.x;
        const oz = z - s.z;
        const b = ox * dx + oz * dz;
        const cc = ox * ox + oz * oz - (s.r + 0.4) ** 2;
        const disc = b * b - cc;
        if (disc < 0) continue;
        t = -b - Math.sqrt(disc);
      } else {
        // ray vs box (slab test in the box's frame), grown 0.4 m
        const ox = x - s.x;
        const oz = z - s.z;
        const pa = ox * s.ux + oz * s.uz;
        const pb = ox * s.vx + oz * s.vz;
        const da = dx * s.ux + dz * s.uz;
        const db = dx * s.vx + dz * s.vz;
        let t0 = -Infinity;
        let t1 = Infinity;
        for (const [p, d, h] of [[pa, da, s.hx + 0.4], [pb, db, s.hz + 0.4]]) {
          if (Math.abs(d) < 1e-9) {
            if (Math.abs(p) > h) t0 = Infinity;
          } else {
            let a = (-h - p) / d;
            let b2 = (h - p) / d;
            if (a > b2) [a, b2] = [b2, a];
            t0 = Math.max(t0, a);
            t1 = Math.min(t1, b2);
          }
        }
        if (t0 > t1) continue;
        t = t0;
      }
      if (t >= 0 && t < best) best = t;
    }
    return best;
  }

  function update(c, pose, dt) {
    const travel = c.speed > 2 ? Math.atan2(c.vx, c.vz) : pose.h;
    const back = c.u < -1 ? pose.h : pose.h + wrap(travel - pose.h) * CAM.travelBlend * clamp(c.speed / 8, 0, 1);
    if (first) {
      yaw = back;
      yawV = 0;
      first = false;
    }
    // a spring with no bounce: the swing speeds up and slows down smoothly, never jerks into motion
    const k = CAM.yawLag;
    const h = Math.min(dt, 0.05);
    yawV += (k * k * wrap(back - yaw) - 2 * k * yawV) * h;
    yaw += yawV * h;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const sp = clamp(c.speed / fit.fovSpeed, 0, 1);
    const want = fit.dist + sp * 1.4;
    const clear = clearDist(pose.x, pose.z, -fx, -fz, want + 0.5) - 0.5;
    const target = clamp(clear, 2.2, want);
    dist += (target - dist) * Math.min(1, (target < dist ? 14 : 3) * dt);
    // (the mountain: everything rides on the road's height, and the camera never dips into the hillside)
    const gy = track.heightFn ? track.heightFn(pose.x, pose.z) : 0;
    pos.set(pose.x - fx * dist, gy + fit.height + sp * 0.3 + (want - dist) * 0.15, pose.z - fz * dist);
    if (track.groundFn) pos.y = Math.max(pos.y, track.groundFn(pos.x, pos.z) + 0.9);
    if (c.impact > 3) shake = Math.min(0.5, shake + c.impact * 0.02);
    shake *= Math.exp(-dt * 7);
    if (shake > 0.002 && CAM.shake) pos.add(new Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake * 0.6, (Math.random() - 0.5) * shake));
    camera.position.copy(pos);
    look.set(pose.x + Math.sin(pose.h) * CAM.lookAhead * 0.5 + fx * CAM.lookAhead * 0.5, gy + fit.lookUp, pose.z + Math.cos(pose.h) * CAM.lookAhead * 0.5 + fz * CAM.lookAhead * 0.5);
    camera.lookAt(look);
    const wantFov = CAM.fov + (CAM.fovFast - CAM.fov) * sp * sp + (c.drifting ? 3 : 0);
    fov += (wantFov - fov) * Math.min(1, dt * 3);
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
  // spec = CARS[id] (cam: { dist, height }), V = its tuning (maxSpeed)
  function setCar(spec, V) {
    fit.dist = spec.cam?.dist ?? CAM.dist;
    fit.height = spec.cam?.height ?? CAM.height;
    fit.lookUp = CAM.lookUp * Math.max(1, fit.height / CAM.height);
    fit.fovSpeed = Math.max(CAM.fovSpeed, (V?.maxSpeed || 0) * 0.55);
    dist = fit.dist;
  }
  return { update, setCar, snap: () => (first = true), bump: (k) => (shake = Math.min(0.6, shake + k)) };
}
