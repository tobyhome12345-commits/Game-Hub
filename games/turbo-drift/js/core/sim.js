// =============================================================
//  SIM — one fixed step of the whole driving world (no DOM)
// =============================================================
//  createSim(track) → S;  stepSim(S, input, dt) moves the car (in small
//  sub-steps when it's fast so it never skips through a wall), bumps
//  it off things, knocks cones about and collects events for the
//  HUD / sound / score.
// =============================================================

import { createCar, stepCar, placeCar } from './car.js';
import { collideCar, makeCones, stepCones, resetCones } from './collide.js';
import { safeSpot } from './track.js';

export const STEP = 1 / 120; // physics rate
const SUB = 0.25; // m: never move further than this in one sub-step

export function createSim(track, opts = {}) {
  const car = createCar(opts.handling || 'arcade');
  const S = {
    track,
    car,
    cones: makeCones(track.cones || []),
    t: 0,
    events: [],
    contact: { scrape: 0, impact: 0, x: 0, z: 0, nx: 0, nz: 0 },
    left: 0, // deepest overlap after the last step (tests)
  };
  const sp = track.spawn || { x: 0, z: 0, h: 0 };
  placeCar(car, sp.x, sp.z, sp.h);
  return S;
}

export function stepSim(S, inp, dt = STEP) {
  const c = S.car;
  const ct = S.contact;
  ct.scrape = 0;
  ct.impact = 0;
  const n = Math.max(1, Math.min(8, Math.ceil((c.speed * dt) / SUB)));
  const h = dt / n;
  let left = 0;
  for (let i = 0; i < n; i++) {
    stepCar(c, inp, h);
    left = Math.max(left, collideCar(c, S.track, ct));
  }
  c.scrape = ct.scrape;
  c.impact = ct.impact;
  if (ct.impact > 2.5) S.events.push({ type: 'impact', speed: ct.impact, x: ct.x, z: ct.z, nx: ct.nx, nz: ct.nz });
  stepCones(S.cones, c, S.track, dt, S.events);
  S.left = left;
  S.t += dt;
}

// R: back onto the nearest street, stopped
export function resetCar(S) {
  const c = S.car;
  const p = safeSpot(S.track, c.x, c.z, c.h);
  placeCar(c, p.x, p.z, p.h);
  S.events.push({ type: 'reset' });
}

export function restart(S) {
  const sp = S.track.spawn;
  placeCar(S.car, sp.x, sp.z, sp.h);
  resetCones(S.cones);
}
