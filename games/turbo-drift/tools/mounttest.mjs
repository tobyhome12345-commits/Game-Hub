// =============================================================
//  MOUNTTEST — checks Mt. Hayate (the mountain map) in Node
// =============================================================
//  node games/turbo-drift/tools/mounttest.mjs [--car=aurora|all|id,id]
//       [--only=road,ground,decor,lap,fuzz,height,speed] [--wet] [--road=wood|track] [--verbose]
//   road    the loop: tight bends ≥ 15 m radius, legs never closer than
//           the carved corridors allow, slope ≤ MT.grade
//   ground  the land is under the asphalt everywhere (never pokes through)
//   decor   every house / pole / sign / tree stands outside the walls
//   lap     a bot drives the whole ~12 km loop (arcade + sim) with few hits
//   fuzz    random driving all over: no NaN, never inside a wall, never
//           out of the road corridor
//   height  the drawn height never jumps while you drive
//   speed   gravity lookup + a sim step stay cheap
// =============================================================

import { createSim, stepSim, resetCar, STEP } from '../js/core/sim.js';
import { placeCar } from '../js/core/car.js';
import { blocked, heightAt } from '../js/core/track.js';
import { CARS } from '../js/core/cars.js';
import { ROAD as SURF } from '../js/core/surface.js';
import { MT, ROAD, DECOR, TREES, buildMountain, groundAt, roadsNear, nearestRoad } from '../js/core/mountain.js';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? true];
}));
const V = !!args.verbose;
const SURF_ROAD = typeof args.road === 'string' ? args.road : ''; // Brainrot Mode: 'wood' (Tung Tung Peak) / 'track' (Huss Hill)
const WET = args.wet ? 1 : SURF_ROAD ? SURF[SURF_ROAD] || 0 : 0; // (the bots drive a slick themed road like a wet one)
const only = args.only ? String(args.only).split(',') : null;
const want = (n) => !only || only.includes(n);
const carArg = args.car || 'aurora';
const CAR_LIST = carArg === 'all' ? Object.keys(CARS) : String(carArg).split(',');
const TRACK = buildMountain();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
let fails = 0;
const ok = (name, pass, msg) => {
  console.log(`${pass ? '  ok ' : 'FAIL '} ${name.padEnd(22)} ${msg}`);
  if (!pass) fails++;
};
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
const n = ROAD.n;

// ---------- road ----------
if (want('road')) {
  let minR = Infinity;
  for (let i = 0; i < n; i++) minR = Math.min(minR, 1 / Math.max(1e-6, Math.abs(ROAD.curv[i])));
  let close = Infinity;
  for (let i = 0; i < n; i += 2)
    for (let j = i + 40; j < n; j += 2) {
      if (Math.min(j - i, n - (j - i)) * MT.step < 90) continue;
      close = Math.min(close, Math.hypot(ROAD.x[i] - ROAD.x[j], ROAD.z[i] - ROAD.z[j]));
    }
  let g = 0;
  for (let i = 0; i < n; i++) g = Math.max(g, Math.abs(ROAD.h[(i + 1) % n] - ROAD.h[i]) / MT.step);
  let hi = 0;
  for (let i = 0; i < n; i++) hi = Math.max(hi, ROAD.h[i]);
  ok('road shape', minR >= 15 && close >= 2 * MT.flat + 6 && g <= MT.grade + 1e-6, `${(ROAD.length / 1000).toFixed(1)} km loop, tightest bend r ${minR.toFixed(1)} m, legs ≥ ${close.toFixed(0)} m apart, steepest ${(g * 100).toFixed(1)} %, top ${hi.toFixed(0)} m`);
}

// ---------- ground under the asphalt ----------
if (want('ground')) {
  let worst = -Infinity;
  let at = '';
  for (let i = 0; i < n; i++) {
    for (let o = -MT.road - 0.4; o <= MT.road + 0.4; o += 0.8) {
      const x = ROAD.x[i] + o * ROAD.tz[i];
      const z = ROAD.z[i] - o * ROAD.tx[i];
      const q = nearestRoad(x, z, 12);
      const d = groundAt(x, z) - q.h;
      if (d > worst) {
        worst = d;
        at = `${x.toFixed(0)},${z.toFixed(0)}`;
      }
    }
  }
  ok('ground under road', worst < -0.05, `land is ≥ ${(-worst * 100).toFixed(0)} cm under the asphalt everywhere (worst at ${at})`);
}

// ---------- decor outside the walls ----------
if (want('decor')) {
  const BIG = new Set(['house', 'shop', 'gas', 'shrine', 'lookout', 'rest', 'mast', 'parking', 'turbine', 'boathouse', 'mill', 'barn', 'shed', 'cabin', 'paddy', 'tea']);
  let bad = 0;
  let worst = Infinity;
  for (const it of DECOR) {
    if (it.k === 'pier' || it.k === 'boat') continue; // (out on the lake)
    let d = Infinity;
    for (const q of roadsNear(it.x, it.z, 40)) d = Math.min(d, q.d);
    worst = Math.min(worst, d);
    const min = BIG.has(it.k) ? MT.flat : MT.wall + 0.45;
    if (d < min || blocked(TRACK, it.x, it.z, 0.1) || !Number.isFinite(it.y)) {
      bad++;
      if (V) console.log(`      ${it.k} at ${it.x.toFixed(0)},${it.z.toFixed(0)}: ${d.toFixed(2)} m from the road`);
    }
  }
  let tbad = 0;
  for (let i = 0; i < TREES.length; i += 6) {
    for (const q of roadsNear(TREES[i], TREES[i + 2], MT.flat)) if (q.d < MT.flat - 0.6) tbad++;
    if (!Number.isFinite(TREES[i + 1])) tbad++;
  }
  ok('decor outside', bad === 0 && tbad === 0, `${DECOR.length} things + ${TREES.length / 6} trees/rocks; ${bad + tbad} inside the road corridor (closest thing ${worst.toFixed(2)} m from a centre line)`);
}

// ---------- the lap bot ----------
//  Follows the centre line; corner speed from the tightest bend within braking
//  distance (lateral ≈ 0.75 g, less on a wet road).
function lapBot(S, maxT, careful) {
  const c = S.car;
  let idx = nearestRoad(c.x, c.z, 60).i;
  let travelled = 0;
  let t = 0;
  let hits = 0;
  let resets = 0;
  let stuck = 0;
  let maxH = 0;
  let lastY = heightAt(TRACK, c.x, c.z);
  while (t < maxT && travelled < n) {
    let bi = 0;
    let bd = Infinity;
    for (let k = 0; k < 30; k++) {
      const i = (idx + k) % n;
      const d = (ROAD.x[i] - c.x) ** 2 + (ROAD.z[i] - c.z) ** 2;
      if (d < bd) (bd = d), (bi = k);
    }
    travelled += bi;
    idx = (idx + bi) % n;
    const look = Math.round((careful ? 8 + c.speed * 0.55 : 6 + c.speed * 0.4) / MT.step);
    const ti = (idx + look) % n;
    const want = Math.atan2(ROAD.x[ti] - c.x, ROAD.z[ti] - c.z);
    const travel = c.speed > 3 ? Math.atan2(c.vx, c.vz) : c.h;
    const err = wrap(want - travel);
    // (a heavy truck or a jet car takes the bends slower)
    const lat = (careful ? 0.62 : 0.78) * (1 - 0.25 * WET) * 9.81 * Math.min(1, c.T.mu / 1.08) * (c.T.mass > 3000 ? 0.72 : 1) * (c.T.jet ? 0.85 : 1);
    const span = Math.round((20 + (c.speed * c.speed) / (2 * 6 * (1 - 0.3 * WET))) / MT.step);
    let vT = 42; // (≈ 150 km/h: a 12 m wide mountain road)
    for (let k = 0; k < span; k++) {
      const cv = Math.abs(ROAD.curv[(idx + k) % n]);
      vT = Math.min(vT, Math.sqrt(lat / Math.max(cv, 1e-4)) + k * MT.step * 0.12);
    }
    // (steers more gently the faster it goes: a 12 m wide road leaves no room for a wobble)
    const steer = Math.max(-1, Math.min(1, -err * 2.4 * Math.min(1, 14 / Math.max(c.speed, 1)) + c.w * 0.3 + (WET || careful ? c.beta * 1.5 : 0)));
    let throttle = c.speed < vT ? (Math.abs(c.beta) > 0.25 ? 0.35 : 1) : 0;
    if (careful && throttle > 0) throttle = Math.abs(c.beta) > 0.1 ? 0.1 : Math.min(throttle, 1 - 0.75 * Math.abs(steer));
    if (WET && throttle > 0) throttle = Math.min(throttle, 1 - 0.5 * Math.abs(steer));
    stepSim(S, { steer, throttle, brake: c.speed > vT + 1.5 ? 1 : 0 }, STEP);
    t += STEP;
    if (c.impact > 3) {
      hits++;
      if (V) console.log(`      hit ${c.impact.toFixed(1)} m/s at ${c.x.toFixed(0)},${c.z.toFixed(0)} (${(idx * MT.step / 1000).toFixed(2)} km, v ${c.speed.toFixed(1)}, vT ${vT.toFixed(1)})`);
    }
    const y = heightAt(TRACK, c.x, c.z);
    maxH = Math.max(maxH, Math.abs(y - lastY));
    lastY = y;
    if (c.speed < 1) {
      stuck += STEP;
      if (stuck > 4) {
        if (V) console.log(`      stuck at ${c.x.toFixed(0)},${c.z.toFixed(0)} → reset`);
        resetCar(S);
        resets++;
        stuck = 0;
      }
    } else stuck = 0;
  }
  return { done: travelled >= n, t, hits, resets, maxH };
}
if (want('lap')) {
  for (const id of CAR_LIST) {
    for (const handling of ['arcade', 'sim']) {
      const S = createSim(TRACK, { handling, car: id, wet: args.wet ? 1 : 0, road: SURF_ROAD });
      const r = lapBot(S, 1500, true); // (a careful driver: feels the tail and backs off)
      ok(`lap ${id}${handling === 'sim' ? ' (sim)' : ''}`, r.done && r.hits <= 6 && r.resets === 0, `${r.done ? 'full loop' : 'DID NOT FINISH'} in ${Math.floor(r.t / 60)}:${String(Math.floor(r.t % 60)).padStart(2, '0')}, ${r.hits} wall hits, ${r.resets} resets, biggest height step ${(r.maxH * 100).toFixed(0)} cm`);
    }
  }
}

// ---------- fuzz ----------
if (want('fuzz')) {
  const r = rng(99);
  let nan = 0;
  let inside = 0;
  let out = 0;
  let runs = 0;
  for (const id of CAR_LIST.slice(0, 4)) {
    for (let k = 0; k < 24; k++) {
      runs++;
      const S = createSim(TRACK, { handling: k % 2 ? 'sim' : 'arcade', car: id, wet: args.wet ? 1 : 0, road: SURF_ROAD });
      const i = Math.floor(r() * n);
      placeCar(S.car, ROAD.x[i], ROAD.z[i], Math.atan2(ROAD.tx[i], ROAD.tz[i]) + (r() < 0.5 ? 0 : Math.PI));
      S.car.vx = Math.sin(S.car.h) * r() * 40;
      S.car.vz = Math.cos(S.car.h) * Math.abs(S.car.vx) / Math.max(1e-3, Math.abs(Math.sin(S.car.h)) || 1);
      let inp = { steer: 0, throttle: 0, brake: 0, handbrake: false };
      for (let t = 0; t < 25; t += STEP) {
        if (r() < 0.02) inp = { steer: r() * 2 - 1, throttle: r() < 0.7 ? r() : 0, brake: r() < 0.2 ? r() : 0, handbrake: r() < 0.15 };
        stepSim(S, inp, STEP);
        const c = S.car;
        if (!Number.isFinite(c.x + c.z + c.vx + c.vz + c.h)) {
          nan++;
          break;
        }
        if (S.left > 0.02) inside++;
        const q = nearestRoad(c.x, c.z, 30);
        if (!q || q.d > MT.wall + 0.3) {
          out++;
          if (V) console.log(`      out of the corridor at ${c.x.toFixed(0)},${c.z.toFixed(0)} (${q ? q.d.toFixed(2) : '?'} m)`);
          break;
        }
      }
    }
  }
  ok('fuzz', nan === 0 && inside === 0 && out === 0, `${runs} runs × 25 s: ${nan} NaN, ${inside} steps > 2 cm inside a wall, ${out} out of the road`);
}

// ---------- height smoothness ----------
if (want('height')) {
  let worst = 0;
  for (let i = 0; i < n; i++)
    for (const o of [-4, 0, 4]) {
      const x = ROAD.x[i] + o * ROAD.tz[i];
      const z = ROAD.z[i] - o * ROAD.tx[i];
      const x2 = ROAD.x[(i + 1) % n] + o * ROAD.tz[(i + 1) % n];
      const z2 = ROAD.z[(i + 1) % n] - o * ROAD.tx[(i + 1) % n];
      worst = Math.max(worst, Math.abs(heightAt(TRACK, x, z) - heightAt(TRACK, x2, z2)));
    }
  ok('height steps', worst < MT.step * MT.grade * 1.6, `drawn road height changes ≤ ${(worst * 100).toFixed(1)} cm per 2 m`);
}

// ---------- speed ----------
if (want('speed')) {
  const S = createSim(TRACK, { car: 'aurora' });
  const i = 3000;
  placeCar(S.car, ROAD.x[i], ROAD.z[i], Math.atan2(ROAD.tx[i], ROAD.tz[i]));
  const N = 20000;
  const t0 = performance.now();
  for (let k = 0; k < N; k++) stepSim(S, { throttle: 0.6, steer: Math.sin(k / 200) * 0.3 }, STEP);
  const us = ((performance.now() - t0) / N) * 1000;
  ok('step speed', us < 60, `stepSim ${us.toFixed(1)} µs`);
}

console.log(fails ? `\n${fails} FAILED` : '\nMOUNTAIN OK');
process.exit(fails ? 1 : 0);
