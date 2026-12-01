// =============================================================
//  BIKE PHYSICS — the heart of Bike Rush
// =============================================================
//  Runs at a fixed 120 steps per second, so it behaves the same on
//  every computer. Nothing here draws anything: it just moves numbers
//  around (which also lets the test bot run it super fast).
//
//  Directions: the bike's "heading" is a yaw angle. Heading 0 points
//  down the hill (-z). Turning RIGHT makes the heading go DOWN.
// =============================================================

import { Vector3 } from 'three';
import { clamp, lerp } from './rng.js';
import { OUT_OF_BOUNDS } from './trail.js';

// Every feel-related number lives here, so tuning is easy.
export const TUNING = {
  gravity: 10.5,
  pedalForce: 5.2, // m/s² when pedalling from a stop
  pedalMaxSpeed: 11, // pedalling stops helping above this (m/s)
  brakeDecel: 8.5,
  rollTrail: 0.12, // rolling resistance on dirt (m/s²)
  rollGrass: 0.6, // ...and in the grass
  drag: 0.007, // air drag: a = drag * v²  (sets top speed)
  gripTrail: 1.05, // tyre grip (friction) on dirt
  gripGrass: 0.72,
  steerRate: 2.4, // how fast you can turn at low speed (rad/s)
  steerFalloff: 10, // turning gets gentler as speed goes up
  stick: 1.7, // >1 = tyres stay planted over small crests
  launchVel: 0.5, // moving away from the ground faster than this = airborne
  hopMin: 2.3, // jump speed with a quick tap (m/s)
  hopMax: 4.6, // ...with a full crouch
  crouchTime: 0.28,
  coyote: 0.15, // seconds after leaving a lip you can still pop
  popBoost: 1.25, // lip pops are stronger than flat-ground hops
  airSpinAccel: 26,
  airSpinMax: 6.8, // ~1 full spin per second
  airFlipAccel: 24,
  airFlipMax: 6.2,
  airDamp: 7, // how quickly spins/flips stop when you let go
  landPitchMax: (50 * Math.PI) / 180,
  landYawMax: (65 * Math.PI) / 180,
  landImpactMax: 16,
  faceImpactMax: 8.5, // slamming into the front of a jump
  obstacleCrashSpeed: 5,
  maxSpeed: 38,
};
const T = TUNING;
const TAU = Math.PI * 2;
const wrap = (a) => a - TAU * Math.round(a / TAU); // -> [-π, π]
const ASSIST_RANGE = (55 * Math.PI) / 180; // landing help only kicks in this close

export function createBike() {
  return {
    pos: new Vector3(),
    vel: new Vector3(),
    normal: new Vector3(0, 1, 0),
    heading: 0,
    pitch: 0, // + = nose up
    roll: 0, // + = leaning right (visual)
    grounded: true,
    steer: 0, // smoothed steering
    crouch: 0, // 0..1 how far you're crouched for a jump
    jumpWasHeld: false,
    sinceTakeoff: 0,
    airTime: 0,
    popped: false,
    takeoffNormal: new Vector3(0, 1, 0),
    spinVel: 0,
    flipVel: 0,
    yawAccum: 0,
    pitchAccum: 0,
    sliding: 0, // 0..1
    speed: 0,
    onTrail: 1,
    pedalling: 0,
    crashed: false,
    events: [], // filled every step; the game reads + clears them
  };
}

// Put the bike on the trail at distance s, standing still, facing downhill
export function placeBike(b, trail, s) {
  const x = trail.centerX(s);
  b.pos.set(x, trail.heightAt(x, -s), -s);
  b.vel.set(0, 0, 0);
  b.heading = trail.headingAt(s);
  b.pitch = 0;
  b.roll = 0;
  b.grounded = true;
  b.steer = 0;
  b.crouch = 0;
  b.jumpWasHeld = false;
  b.spinVel = b.flipVel = 0;
  b.yawAccum = b.pitchAccum = 0;
  b.sliding = 0;
  b.crashed = false;
  b.events.length = 0;
  trail.normalAt(b.pos.x, b.pos.z, b.normal);
  b.pitch = groundPitch(b);
}

// ---------- scratch vectors (no garbage = no stutters) ----------
const n2 = new Vector3();
const fwd = new Vector3();
const right = new Vector3();
const tmp = new Vector3();
const tmp2 = new Vector3();
const tmp3 = new Vector3();

function forwardOnGround(b, n, out) {
  out.set(-Math.sin(b.heading), 0, -Math.cos(b.heading));
  out.addScaledVector(n, -out.dot(n)).normalize();
  return out;
}

// Slope (pitch angle) of the ground in the direction the bike points
function groundPitch(b) {
  forwardOnGround(b, b.normal, tmp);
  return Math.asin(clamp(tmp.y, -1, 1));
}

// input = { steer: -1..1 (right +), throttle: 0..1, brake: 0..1, jump: bool }
export function stepBike(b, input, dt, trail, collidersNear) {
  if (b.crashed) return;

  // ---- jump button: hold to crouch, let go to pop ----
  let released = false;
  if (input.jump) {
    b.crouch = Math.min(1, b.crouch + dt / T.crouchTime);
  } else if (b.jumpWasHeld) {
    released = true;
  }
  b.jumpWasHeld = input.jump;

  if (b.grounded) groundStep(b, input, dt, trail, released);
  else airStep(b, input, dt, trail, released);

  if (!input.jump) b.crouch = Math.max(0, b.crouch - dt * 6);

  // ---- trees and rocks ----
  if (collidersNear && !b.crashed) hitObstacles(b, trail, collidersNear);

  // ---- way off the trail? ----
  if (Math.abs(b.pos.x - trail.centerX(-b.pos.z)) > OUT_OF_BOUNDS) b.events.push({ type: 'oob' });

  const sp = b.vel.length();
  if (sp > T.maxSpeed) b.vel.multiplyScalar(T.maxSpeed / sp);
  b.speed = Math.min(sp, T.maxSpeed);
}

// =============================================================
function groundStep(b, input, dt, trail, released) {
  const n = trail.normalAt(b.pos.x, b.pos.z, b.normal);
  b.onTrail = trail.onTrailAt(b.pos.x, b.pos.z);
  const speed = b.vel.length();

  // ---- steering (smoothed so it never feels twitchy) ----
  b.steer += (input.steer - b.steer) * Math.min(1, dt * 9);
  const yawRate = (T.steerRate / (1 + speed / T.steerFalloff)) * Math.min(1, 0.35 + speed / 2);
  b.heading -= b.steer * yawRate * dt;

  forwardOnGround(b, n, fwd);
  right.crossVectors(fwd, n);

  // ---- forces ----
  // gravity, but only the part that pulls along the slope
  tmp.set(0, -T.gravity, 0);
  tmp.addScaledVector(n, -tmp.dot(n));
  b.vel.addScaledVector(tmp, dt);

  // pedalling (only helps at lower speeds, like real life)
  const vf = b.vel.dot(fwd);
  const pedal = input.throttle * clamp(1 - vf / T.pedalMaxSpeed, 0, 1);
  b.vel.addScaledVector(fwd, T.pedalForce * pedal * dt);
  b.pedalling = input.throttle > 0 && vf < T.pedalMaxSpeed + 2 ? 1 : 0;

  // brakes + rolling resistance + air drag (never pushes you backwards)
  let sp = b.vel.length();
  if (sp > 1e-4) {
    const roll = lerp(T.rollGrass, T.rollTrail, b.onTrail);
    const decel = roll + input.brake * T.brakeDecel + T.drag * sp * sp;
    b.vel.multiplyScalar(Math.max(0, sp - decel * dt) / sp);
  }

  // ---- tyre grip: velocity swings toward where the bike points ----
  const vn = b.vel.dot(n);
  b.vel.addScaledVector(n, -vn); // stay on the surface
  sp = b.vel.length();
  b.sliding = 0;
  if (sp > 0.4) {
    tmp.copy(b.vel).divideScalar(sp); // direction of travel
    const backwards = tmp.dot(fwd) < 0;
    tmp2.copy(fwd);
    if (backwards) tmp2.negate();
    const sin = tmp3.crossVectors(tmp2, tmp).dot(n); // angle from travel to bike direction
    const angle = -Math.atan2(sin, tmp.dot(tmp2));
    const mu = lerp(T.gripGrass, T.gripTrail, b.onTrail);
    const maxTurn = ((mu * T.gravity * Math.max(0.3, n.y)) / Math.max(sp, 2)) * dt;
    const turn = clamp(angle, -maxTurn, maxTurn);
    // rotate velocity around the ground normal
    tmp.copy(b.vel);
    tmp2.crossVectors(n, b.vel);
    b.vel.multiplyScalar(Math.cos(turn)).addScaledVector(tmp2, Math.sin(turn));
    const slip = Math.abs(angle - turn);
    if (slip > 0.02) {
      // skidding scrubs off speed
      b.sliding = clamp(slip / 0.35, 0, 1);
      const scrub = mu * T.gravity * 0.55 * b.sliding * dt;
      const s2 = b.vel.length();
      b.vel.multiplyScalar(Math.max(0, s2 - scrub) / s2);
    }
  } else if (sp > 0) {
    b.vel.copy(fwd).multiplyScalar(b.vel.dot(fwd));
  }

  // ---- lean into turns (visual) ----
  const omega = b.steer * yawRate;
  const leanTarget = clamp(Math.atan((sp * omega) / T.gravity), -0.75, 0.75);
  b.roll += (leanTarget - b.roll) * Math.min(1, dt * 7);

  // ---- move ----
  const speedBefore = b.vel.length();
  b.pos.addScaledVector(b.vel, dt);
  const groundY = trail.heightAt(b.pos.x, b.pos.z);
  trail.normalAt(b.pos.x, b.pos.z, n2);

  const gap = b.pos.y - groundY;
  const gN = T.gravity * n2.y;
  const away = b.vel.dot(n2);
  if ((gap > 0.5 * gN * dt * dt * T.stick && gap > 0.002) || (away > T.launchVel && gap > -0.05)) {
    // the ground dropped away faster than gravity can pull us down: AIRBORNE!
    if (b.pos.y < groundY) b.pos.y = groundY;
    takeOff(b);
  } else {
    b.pos.y = groundY;
    const into = b.vel.dot(n2);
    if (into < 0) {
      // ground came up to meet us (ramp, landing, wall)
      if (-into > T.faceImpactMax) return crash(b, 'Cased it!');
      if (-into > 0.6) b.events.push({ type: 'bump', impact: -into });
    }
    b.vel.addScaledVector(n2, -into);
    // going over a crest shouldn't cost speed
    const s3 = b.vel.length();
    if (into > 0 && s3 > 1e-4) b.vel.multiplyScalar(speedBefore / s3);
    b.normal.copy(n2);
    b.pitch = groundPitch(b);
  }

  // ---- jump! ----
  if (released && b.grounded) {
    const hop = lerp(T.hopMin, T.hopMax, b.crouch);
    b.vel.addScaledVector(b.normal, hop);
    b.pos.addScaledVector(b.normal, 0.02);
    b.crouch = 0;
    takeOff(b);
    b.popped = true;
    b.events.push({ type: 'hop' });
  }
}

function takeOff(b) {
  b.grounded = false;
  b.sinceTakeoff = 0;
  b.airTime = 0;
  b.popped = false;
  b.takeoffNormal.copy(b.normal);
  b.yawAccum = 0;
  b.pitchAccum = 0;
  b.spinVel = 0;
  b.flipVel = 0;
  b.sliding = 0;
  b.events.push({ type: 'takeoff' });
}

// =============================================================
function airStep(b, input, dt, trail, released) {
  b.sinceTakeoff += dt;
  b.airTime += dt;

  // ---- "perfect pop": let go of jump just after leaving a lip ----
  if (released && !b.popped && b.sinceTakeoff < T.coyote && b.crouch > 0.25) {
    const pop = lerp(T.hopMin, T.hopMax, b.crouch) * T.popBoost;
    b.vel.addScaledVector(b.takeoffNormal, pop);
    b.popped = true;
    b.crouch = 0;
    b.events.push({ type: 'pop' });
  }

  // ---- flight ----
  b.vel.y -= T.gravity * dt;
  const sp = b.vel.length();
  b.vel.multiplyScalar(1 - T.drag * 0.6 * sp * dt);

  // ---- spins (left/right) ----
  const spinIn = -input.steer;
  if (Math.abs(spinIn) > 0.1) b.spinVel += spinIn * T.airSpinAccel * dt;
  else b.spinVel *= Math.exp(-T.airDamp * dt);
  b.spinVel = clamp(b.spinVel, -T.airSpinMax, T.airSpinMax);

  // ---- flips (W = front flip, S = backflip) ----
  const flipIn = input.brake - input.throttle;
  if (Math.abs(flipIn) > 0.1) b.flipVel += flipIn * T.airFlipAccel * dt;
  else b.flipVel *= Math.exp(-T.airDamp * dt);
  b.flipVel = clamp(b.flipVel, -T.airFlipMax, T.airFlipMax);

  let dYaw = b.spinVel * dt;
  let dPitch = b.flipVel * dt;

  // ---- gentle landing assist when you let go of the controls ----
  const hs = Math.hypot(b.vel.x, b.vel.z);
  if (Math.abs(spinIn) <= 0.1 && hs > 1.5) {
    const velYaw = Math.atan2(-b.vel.x, -b.vel.z);
    const err = wrap(velYaw - (b.heading + dYaw));
    // only fixes SMALL mistakes — it won't finish a spin for you
    if (Math.abs(err) < ASSIST_RANGE) dYaw += err * Math.min(1, dt * 2.4);
  }
  if (Math.abs(flipIn) <= 0.1) {
    // line the bike up with the ground we're about to land on
    const ax = b.pos.x + b.vel.x * 0.3;
    const az = b.pos.z + b.vel.z * 0.3;
    const height = b.pos.y - trail.heightAt(ax, az);
    trail.normalAt(ax, az, n2);
    forwardOnGround(b, n2, tmp);
    const landing = Math.asin(clamp(tmp.y, -1, 1));
    const traj = Math.atan2(b.vel.y, Math.max(hs, 0.1)) * 0.75;
    const target = lerp(landing, traj, clamp((height - 2) / 6, 0, 1));
    const err = wrap(target - (b.pitch + dPitch));
    if (Math.abs(err) < ASSIST_RANGE) dPitch += err * Math.min(1, dt * 3);
  }
  b.heading += dYaw;
  b.yawAccum += dYaw;
  b.pitch += dPitch;
  b.pitchAccum += dPitch;
  b.roll *= Math.exp(-dt * 5);

  b.pos.addScaledVector(b.vel, dt);

  // ---- touchdown? ----
  const groundY = trail.heightAt(b.pos.x, b.pos.z);
  if (b.pos.y <= groundY) land(b, trail, groundY);
}

function land(b, trail, groundY) {
  const n = trail.normalAt(b.pos.x, b.pos.z, b.normal);
  b.pos.y = groundY;

  const gp = groundPitch(b);
  const pitchErr = wrap(b.pitch - gp);
  const hs = Math.hypot(b.vel.x, b.vel.z);
  const velYaw = Math.atan2(-b.vel.x, -b.vel.z);
  const yawErr = hs > 2 ? wrap(b.heading - velYaw) : 0;
  const impact = Math.max(0, -b.vel.dot(n));

  const info = {
    airTime: b.airTime,
    yawAccum: b.yawAccum,
    pitchAccum: b.pitchAccum,
    impact,
    pitchErr,
    yawErr,
  };

  // A tiny touch right after leaving the ground (e.g. brushing a lip)
  // can't be a crash — just keep rolling.
  const brush = b.airTime < 0.15 && impact < 6;

  if (brush) {
    // skip the crash checks
  } else if (Math.abs(pitchErr) > T.landPitchMax) {
    return crash(b, pitchErr > 0 ? 'Looped out!' : 'Went over the bars!', info);
  } else if (Math.abs(yawErr) > T.landYawMax) {
    return crash(b, 'Landed sideways!', info);
  } else if (impact > T.landImpactMax) {
    return crash(b, 'Too hard!', info);
  }

  // clean enough — ride away!
  const quality = brush ? 1 : 1 - Math.max(Math.abs(pitchErr) / T.landPitchMax, Math.abs(yawErr) / T.landYawMax);
  b.vel.addScaledVector(n, -b.vel.dot(n));
  const keep = lerp(0.72, 1, quality) * (1 - clamp((impact - 4) / 40, 0, 0.2));
  b.vel.multiplyScalar(keep);
  b.grounded = true;
  b.pitch = gp;
  b.spinVel = b.flipVel = 0;
  b.events.push({ type: 'land', quality, ...info });
}

function hitObstacles(b, trail, collidersNear) {
  const groundY = trail.heightAt(b.pos.x, b.pos.z);
  if (b.pos.y - groundY > 4.5) return; // flying over it
  for (const list of collidersNear(b.pos.z)) {
    if (!list) continue;
    for (const c of list) {
      const dx = b.pos.x - c.x;
      const dz = b.pos.z - c.z;
      const min = c.r + 0.35;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2) || 0.001;
      const nx = dx / d;
      const nz = dz / d;
      const into = -(b.vel.x * nx + b.vel.z * nz);
      if (into > T.obstacleCrashSpeed) return crash(b, c.type === 'rock' ? 'Hit a rock!' : 'Hit a tree!');
      // slow bump: push out and bounce off softly
      b.pos.x = c.x + nx * min;
      b.pos.z = c.z + nz * min;
      if (into > 0) {
        b.vel.x += nx * into * 1.3;
        b.vel.z += nz * into * 1.3;
      }
    }
  }
}

function crash(b, reason, info = {}) {
  b.crashed = true;
  b.events.push({ type: 'crash', reason, ...info });
}

// Helpers the renderer uses
export { wrap, groundPitch };
