// =============================================================
//  SIM — one fixed step of the whole driving world (no DOM)
// =============================================================
//  createSim(track) → S;  stepSim(S, input, dt) moves the car (in small
//  sub-steps when it's fast so it never skips through a wall), bumps
//  it off things, knocks cones about and collects events for the
//  HUD / sound / score. S.wet = how wet the road is (each sub-step
//  looks up which wheels are in a puddle).
// =============================================================

import { createCar, stepCar, placeCar, fitCar } from './car.js';
import { carSpec, DEFAULT_CAR } from './cars.js';
import { collideCar, makeProps, stepProps, resetProps } from './collide.js';
import { safeSpot } from './track.js';
import { sampleSurface } from './surface.js';

export const STEP = 1 / 120; // physics rate
const G = 9.81;
const SUB = 0.25; // m: never move further than this in one sub-step

export function createSim(track, opts = {}) {
  const carId = opts.car || DEFAULT_CAR;
  const car = createCar(opts.handling || 'arcade', opts.T || carSpec(carId).T); // (opts.T: a garage-tuned copy)
  const S = {
    track,
    car,
    carId,
    props: makeProps(track.props || []),
    t: 0,
    events: [],
    contact: { scrape: 0, impact: 0, x: 0, z: 0, nx: 0, nz: 0 },
    left: 0, // deepest overlap after the last step (tests)
    road: opts.road || '', // a themed road: 'wood' (Tung Tung Town) / 'snow' (Christmas Town), see surface.js ROAD; slick, never puddled
    wet: opts.wet || 0, // the road: 0 = dry (sunny day) … 1 = soaked (rainy night); see surface.js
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
  // a hilly map (the mountain): gravity pulls the car down the road's slope
  // (not while it's held still on the brakes / handbrake)
  const gf = S.track.gradeFn;
  const held = c.speed < 1 && (inp.brake > 0.3 || inp.handbrake);
  for (let i = 0; i < n; i++) {
    sampleSurface(c, S.wet, S.road);
    stepCar(c, inp, h);
    if (gf && !held) {
      const g = gf(c.x, c.z);
      c.vx -= g[0] * G * h;
      c.vz -= g[1] * G * h;
    }
    left = Math.max(left, collideCar(c, S.track, ct));
  }
  c.scrape = ct.scrape;
  c.impact = ct.impact;
  if (ct.impact > 2.5) S.events.push({ type: 'impact', speed: ct.impact, x: ct.x, z: ct.z, nx: ct.nx, nz: ct.nz });
  stepProps(S.props, c, S.track, dt, S.events);
  S.left = left;
  S.t += dt;
}

// swap the vehicle (garage): same spot, stopped, new physics numbers
export function setVehicle(S, id, T = carSpec(id).T) {
  S.carId = id;
  fitCar(S.car, T);
  const p = safeSpot(S.track, S.car.x, S.car.z, S.car.h, room(S.car));
  placeCar(S.car, p.x, p.z, p.h);
}
// how much clear space a reset spot needs for this vehicle (m round its middle)
const room = (c) => Math.max(3.5, Math.hypot(c.T.halfL, c.T.halfW) + 0.3);

// R: back onto the nearest street, stopped
export function resetCar(S) {
  const c = S.car;
  const p = safeSpot(S.track, c.x, c.z, c.h, room(c));
  placeCar(c, p.x, p.z, p.h);
  S.events.push({ type: 'reset' });
}

export function restart(S) {
  const sp = S.track.spawn;
  placeCar(S.car, sp.x, sp.z, sp.h);
  resetProps(S.props);
}
