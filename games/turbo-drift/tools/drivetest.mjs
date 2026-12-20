// =============================================================
//  DRIVE TEST — bots check the car feels right and never glitches
// =============================================================
//  node games/turbo-drift/tools/drivetest.mjs [--only=accel,brake,grip,drift,power,sim,lap,walls,fuzz,tune,score,speed] [--car=aurora,titan,…] [--runs=N] [--verbose]
//  Every vehicle in CARS (js/core/cars.js) runs the driving checks with its own targets (TARGETS below).
//  (the smoothness of the drifting itself is checked by tools/feel.mjs)
//  Prints DRIVE OK when every check passes.
// =============================================================

import { createSim as makeSim, stepSim, resetCar, STEP } from '../js/core/sim.js';
import { wetness, ROAD } from '../js/core/surface.js';
import { placeCar } from '../js/core/car.js';
import { TRACK, makeTrack, blocked, inBounds } from '../js/core/track.js';
import { createDrift, stepDrift } from '../js/core/drift.js';
import { wallGap } from '../js/core/collide.js';
import { drifter } from './drifter.mjs';
import { OPTIONS, PICKS, makeHandling, matchPicks } from '../js/core/handling.js';
import { HANDLING } from '../js/core/car.js';
import { CARS, DEFAULT_CAR, carT, measureCar } from '../js/core/cars.js';
import { TUNE, TUNE_PRESETS, tuneT, tuneFor } from '../js/core/tune.js';

// per vehicle: 0–100 km/h (s), top speed (km/h), 100–0 braking (m)
// + what its drivetrain should do: power = flooring it in a turn kicks the tail out (rear-drive only),
//   simSpin = sim with hands off spins it (rear-drive only), sim = a skilled driver holds sim drifts
//   (else a handbrake flick must slide and catch cleanly; flick = how long to hold the handbrake, s)
const TARGETS = {
  pip: { t100: [6, 9], top: [165, 200], brake: [20, 32], power: false, simSpin: false, sim: false },
  aurora: { t100: [4.5, 7.5], top: [190, 235], brake: [20, 32], power: true, simSpin: true, sim: true },
  vandal: { t100: [3.6, 5], top: [260, 310], brake: [20, 32], power: true, simSpin: true, sim: true },
  cop: { t100: [3.6, 5], top: [260, 310], brake: [20, 32], power: true, simSpin: true, sim: true },
  zenith: { t100: [2.2, 3.2], top: [340, 400], brake: [18, 30], power: false, simSpin: false, sim: false },
  brute: { t100: [5.5, 8], top: [175, 215], brake: [22, 36], power: false, simSpin: false, sim: false },
  titan: { t100: [8, 17], top: [125, 155], brake: [22, 38], power: false, simSpin: false, sim: false, flick: 0.6 },
  kitsune: { t100: [4.8, 7], top: [200, 240], brake: [20, 32], power: true, simSpin: true, sim: true },
  riot: { t100: [4.4, 6.5], top: [250, 295], brake: [20, 32], power: true, simSpin: true, sim: true },
  ute: { t100: [5.5, 8], top: [200, 240], brake: [20, 34], power: true, simSpin: true, sim: true },
  tung: { t100: [4.8, 7.5], top: [170, 210], brake: [20, 32], power: true, simSpin: true, sim: true },
  jack: { t100: [5.5, 8], top: [200, 240], brake: [20, 34], power: true, simSpin: true, sim: true },
  huss: { t100: [4.8, 7.5], top: [170, 215], brake: [20, 32], power: true, simSpin: true, sim: true },
  bubble: { t100: [4.8, 8.5], top: [160, 205], brake: [20, 32], power: true, simSpin: true, sim: true },
  tempest: { t100: [3.4, 5], top: [220, 265], brake: [20, 32], power: false, simSpin: false, sim: false },
  stretch: { t100: [4.8, 8], top: [180, 230], brake: [22, 38], power: false, simSpin: false, sim: false, flick: 0.5 },
  volt: { t100: [3.5, 5.5], top: [220, 270], brake: [20, 32], power: true, simSpin: true, sim: true },
  ronin: { t100: [3.8, 5.6], top: [250, 305], brake: [20, 32], power: true, simSpin: false, sim: true }, // (planted widebody: it needs a driver to spin it)
  hornet: { t100: [2.2, 3.4], top: [380, 450], brake: [20, 32], power: false, simSpin: false, sim: false },
  comet: { t100: [2.5, 4], top: [440, 520], brake: [20, 32], power: false, simSpin: false, sim: false },
};

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  }),
);
const only = args.only ? String(args.only).split(',') : null;
const CAR_IDS = args.car ? String(args.car).split(',') : Object.keys(CARS);
for (const id of CAR_IDS) if (!CARS[id] || !TARGETS[id]) throw new Error(`no vehicle / targets for "${id}"`);
let CAR = DEFAULT_CAR; // the vehicle under test
// road surface: --wet = soaked rainy-night road only, --dry = sunny dry road only, default = both
//  --wood / --snow = a themed road only (Tung Tung Town's planks / Christmas Town's snow: slick like a road ROAD[kind] wet, no puddles)
const WOOD = args.wood ? 'wood' : args.snow ? 'snow' : args.leaves ? 'leaves' : '';
const SURFACES = WOOD ? [ROAD[WOOD]] : args.wet ? [1] : args.dry ? [0] : [0, 1];
let WET = 0; // how wet the road is for the run in progress (0 dry … 1 soaked)
const createSim = (track, opts = {}) => makeSim(track, { ...opts, wet: WOOD ? 0 : WET, road: WET > 0 ? WOOD : '' });
// wet targets: same top speed, but slower off the line (wheelspin) and longer stops
// (top speed a bit lower: water in the puddles drags at the tyres)
const r1 = (v) => Math.round(v * 10) / 10;
const wetT = (tg) => ({ ...tg, t100: [tg.t100[0], r1(tg.t100[1] * 1.4)], top: [Math.round(tg.top[0] * 0.8), tg.top[1]], brake: [tg.brake[0], r1(tg.brake[1] * 1.4)] });
const RUNS = Number(args.runs || 8);
const V = !!args.verbose;
const DEG = 180 / Math.PI;
let fails = 0;
const ok = (name, pass, msg) => {
  console.log(`${pass ? '  ok ' : ' FAIL'}  ${name.padEnd(12)} ${msg}`);
  if (!pass) fails++;
};
const inR = (v, [a, b]) => v >= a && v <= b;
const want = (n) => !only || only.includes(n);
const open = (handling = 'arcade') => createSim(makeTrack([], [], { spawn: { x: 0, z: 0, h: 0 } }), { handling, car: CAR });
const set = (S, speed, h = 0) => {
  placeCar(S.car, 0, 0, h);
  S.car.vx = Math.sin(h) * speed;
  S.car.vz = Math.cos(h) * speed;
  S.car.speed = S.car.u = speed;
  // a gear that fits the speed (like cruising in it), and a jet's turbine half spun up
  const T = S.car.T;
  const rpmIn = (g) => (speed / T.wheelR) * T.gears[g] * T.final * (60 / (2 * Math.PI));
  let g = 0;
  while (g < T.gears.length - 1 && rpmIn(g) > T.shiftUp * 0.8) g++;
  S.car.gear = g;
  S.car.spool = T.jet ? 0.4 : 0;
};
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// spun: the travel direction is more than 110° from the nose (car.beta folds back past 90°, so measure it here)
const spunOut = (c) => c.speed > 3 && Math.abs(Math.atan2(-c.vx * Math.cos(c.h) + c.vz * Math.sin(c.h), c.vx * Math.sin(c.h) + c.vz * Math.cos(c.h))) > 110 / DEG;

// a bot that holds a drift at `target` angle (rad, + = left drift)
function holdDrift(c, target) {
  const s = Math.sign(target);
  const err = Math.abs(target) - s * c.beta; // + = needs more angle
  return {
    throttle: Math.max(0, Math.min(1, 0.65 + err * 2.5)),
    steer: -s * Math.max(-1, Math.min(1, 0.35 + err * 2.5)),
  };
}

// ---------- 8. fuzz: random driving round the real city ----------
// one random drive; adds every problem it sees to `add`, returns the steps done
function fuzzDrive(S, r, secs, add) {
  const c = S.car;
  let inp = {};
  let last = { x: c.x, z: c.z, h: c.h };
  let i = 0;
  for (; i < 120 * secs; i++) {
    if (i % 30 === 0) {
      inp = {
        throttle: r() < 0.75 ? r() : 0,
        brake: r() < 0.15 ? r() : 0,
        steer: r() * 2 - 1,
        handbrake: r() < 0.2,
      };
      if (r() < 0.004) resetCar(S);
    }
    stepSim(S, inp, STEP);
    if (![c.x, c.z, c.h, c.vx, c.vz, c.w, c.rpm].every(Number.isFinite)) {
      add('nan');
      break;
    }
    if (S.left > 0.02) add('inside');
    if (blocked(TRACK, c.x, c.z)) add('tunnel');
    if (c.speed > c.T.maxSpeed + 2) add('speed');
    if (!inBounds(c.x, c.z, -0.5)) add('out');
    const jump = Math.hypot(c.x - last.x, c.z - last.z);
    if (jump > 1.2 && S.events.at(-1)?.type !== 'reset') add('jump');
    if (Math.abs(wrap(c.h - last.h)) > 0.2 && S.events.at(-1)?.type !== 'reset') add('spinpop');
    last = { x: c.x, z: c.z, h: c.h };
    S.events.length = 0;
  }
  return i;
}
for (const wet of SURFACES) {
WET = wet;
console.log(`\n=========== ${WOOD === 'wood' ? 'WOOD ROAD (Tung Tung Town)' : WOOD === 'leaves' ? 'LEAF ROAD (Pumpkin Hollow)' : WOOD ? 'SNOW ROAD (Christmas Town)' : wet ? 'WET ROAD (rainy neon night)' : 'DRY ROAD (sunny day)'} ===========`);
for (CAR of CAR_IDS) {
const TG = wet ? wetT(TARGETS[CAR]) : TARGETS[CAR];
const TT = CARS[CAR].T;
console.log(`\n— ${CARS[CAR].name} (${CAR}${wet ? ', wet' : ''}) —`);
// ---------- 1. acceleration + top speed ----------
if (want('accel')) {
  const S = open();
  let t = 0;
  let t100 = 0;
  let maxB = 0;
  while (t < 75) {
    // (wet: the puddles tug at the car, so a driver keeps it pointing straight with small corrections)
    stepSim(S, { throttle: 1, steer: WET ? Math.max(-0.3, Math.min(0.3, S.car.h * 3 + S.car.w * 0.6)) : 0 }, STEP);
    maxB = Math.max(maxB, Math.abs(S.car.beta));
    t += STEP;
    if (!t100 && S.car.speed > 100 / 3.6) t100 = t;
  }
  const top = S.car.speed * 3.6;
  ok('accel', inR(t100, TG.t100), `0–100 km/h in ${t100.toFixed(2)} s (want ${TG.t100.join('–')})`);
  ok('top speed', inR(top, TG.top), `${top.toFixed(0)} km/h (want ${TG.top.join('–')}), gear ${S.car.gear + 1}`);
  if (WET) ok('straight', maxB < 4 / DEG && Math.abs(S.car.h) < 0.05, `through the puddles at full gas: max slip ${(maxB * DEG).toFixed(1)}° (want < 4), heading ${(S.car.h * DEG).toFixed(1)}°`);
  else ok('straight', Math.abs(S.car.x) < 0.05 && Math.abs(S.car.h) < 0.01, `drift off line ${S.car.x.toFixed(3)} m`);
}

// ---------- 2. braking ----------
if (want('brake')) {
  const S = open();
  set(S, 100 / 3.6);
  let t = 0;
  while (S.car.speed > 0.2 && t < 10) {
    stepSim(S, { brake: 1 }, STEP);
    t += STEP;
  }
  const d = S.car.z;
  ok('brake', inR(d, TG.brake) && Math.abs(S.car.h) < 0.03, `100–0 in ${d.toFixed(1)} m / ${t.toFixed(2)} s (want ${TG.brake.join('–')}), turned ${(S.car.h * DEG).toFixed(1)}°`);
  // stops for real (no creeping / reverse when you just hold the brake briefly)
  let creep = 0;
  for (let i = 0; i < 20; i++) stepSim(S, { brake: 1 }, STEP), (creep = Math.max(creep, S.car.speed));
  for (let i = 0; i < 240; i++) stepSim(S, {}, STEP), (creep = Math.max(creep, S.car.speed));
  ok('stops', creep < 0.3, `max speed while parked ${creep.toFixed(2)} m/s`);
  // reverse: hold brake when stopped
  for (let i = 0; i < 360; i++) stepSim(S, { brake: 1 }, STEP);
  ok('reverse', S.car.rev && S.car.u < -2, `holding brake when stopped → u ${S.car.u.toFixed(1)} m/s`);
}

// ---------- 3. grip cornering: steady turns don't slide ----------
if (want('grip')) {
  let worst = 0;
  const rows = [];
  for (const [v, steer] of [[12, 1], [15, 0.6], [20, 0.4], [25, 0.3], [30, 0.25], [35, 0.2]]) {
    const S = open();
    set(S, v);
    let maxB = 0;
    let latG = 0;
    for (let i = 0; i < 6 * 120; i++) {
      const th = Math.max(0, Math.min(1, (v - S.car.speed) * 0.6 + 0.25));
      stepSim(S, { throttle: th, steer }, STEP);
      if (i > 240) {
        maxB = Math.max(maxB, Math.abs(S.car.beta));
        latG = Math.max(latG, (S.car.speed * Math.abs(S.car.w)) / 9.81);
      }
    }
    worst = Math.max(worst, maxB);
    rows.push(`${v}m/s:${(maxB * DEG).toFixed(1)}°/${latG.toFixed(2)}g`);
  }
  ok('grip', worst < 9 / DEG, `slip in steady turns ≤ ${(worst * DEG).toFixed(1)}° (want < 9) ${rows.join(' ')}`);
  // lane change at speed: no slide, comes back straight
  const S = open();
  set(S, 30);
  let maxB = 0;
  for (let i = 0; i < 4 * 120; i++) {
    const t = i / 120;
    const steer = t < 0.5 ? 0.5 : t < 1.1 ? -0.5 : t < 1.4 ? 0.25 : 0;
    stepSim(S, { throttle: 0.4, steer }, STEP);
    maxB = Math.max(maxB, Math.abs(S.car.beta));
  }
  ok('lane change', maxB < 15 / DEG && Math.abs(S.car.w) < 0.05, `max slip ${(maxB * DEG).toFixed(1)}°, settles (w ${S.car.w.toFixed(3)})`);
}

// ---------- 4. drift: handbrake entry, hold with countersteer, exit ----------
if (want('drift')) {
  let worst = '';
  let pass = 0;
  const cases = [];
  for (const v of [16, 22, 28]) for (const dir of [1, -1]) for (const target of [0.5, 0.7]) cases.push([v, dir, target]);
  for (const [v, dir, target] of cases) {
    const S = open();
    set(S, v);
    const c = S.car;
    let held = 0;
    let spun = false;
    let maxB = 0;
    let minV = 99;
    for (let i = 0; i < 6 * 120; i++) {
      const t = i / 120;
      let inp;
      if (t < 0.35) inp = { throttle: 0.4, steer: -dir, handbrake: true };
      else inp = holdDrift(c, dir * target);
      stepSim(S, inp, STEP);
      const b = dir * c.beta;
      maxB = Math.max(maxB, b);
      if (t > 1) minV = Math.min(minV, c.speed);
      if (b > 20 / DEG && b < 60 / DEG && c.speed > 6) held += STEP;
      if (spunOut(c)) spun = true;
    }
    // let go: straighten up
    let t = 0;
    while (Math.abs(c.beta) > 6 / DEG && t < 4) {
      stepSim(S, { throttle: 0.3 }, STEP);
      t += STEP;
      if (spunOut(c)) spun = true;
    }
    const good = held >= 3 && !spun && t < 2.5;
    if (good) pass++;
    const line = `${v}m/s dir ${dir} → ${(target * DEG).toFixed(0)}°: held ${held.toFixed(1)} s, max ${(maxB * DEG).toFixed(0)}°, min speed ${minV.toFixed(1)}, exit ${t.toFixed(2)} s${spun ? ' SPUN' : ''}`;
    if (!good) worst = line;
    if (V) console.log('      ' + line);
  }
  ok('drift', pass === cases.length, `${pass}/${cases.length} handbrake drifts held ≥ 3 s, no spins, straighten < 2.5 s ${worst}`);
}

// ---------- 5. power-over: flooring it in a turn kicks the tail out ----------
if (want('power') && TG.power) {
  let best = 0;
  for (const dir of [1, -1]) {
    const S = open();
    set(S, 14);
    let maxB = 0;
    let spun = false;
    for (let i = 0; i < 3 * 120; i++) {
      const t = i / 120;
      stepSim(S, t < 0.6 ? { throttle: 0.3, steer: -dir * 0.7 } : { throttle: 1, steer: -dir * 0.7 }, STEP);
      maxB = Math.max(maxB, dir * S.car.beta);
      if (spunOut(S.car)) spun = true;
    }
    best = dir === 1 ? maxB : Math.min(best, maxB);
    if (spun) best = -1;
  }
  ok('power', best > 18 / DEG, `full throttle in a turn → ${(best * DEG).toFixed(0)}° slide (want > 18, no spin)`);
}

// ---------- 5b. sim handling: no hidden help, but a skilled driver can hold it ----------
if (want('sim')) {
  const openSim = () => open('sim');
  let pass = 0;
  let n = 0;
  let worst = '';
  for (const v of [16, 22, 28]) {
    for (const dir of [1, -1]) {
      for (const target of [0.52, 0.7]) {
        const S = openSim();
        set(S, v);
        const c = S.car;
        const st = {};
        let held = 0;
        let spun = false;
        for (let i = 0; i < 6 * 120; i++) {
          const t = i / 120;
          stepSim(S, t < 0.35 ? { throttle: 0.4, steer: -dir, handbrake: true } : drifter(c, dir * target, st), STEP);
          const b = dir * c.beta;
          if (b > 20 / DEG && b < 60 / DEG && c.speed > 6) held += STEP;
          if (spunOut(c)) spun = true;
        }
        let t = 0;
        while (Math.abs(c.beta) > 6 / DEG && t < 4) {
          stepSim(S, { throttle: 0 }, STEP);
          t += STEP;
          if (spunOut(c)) spun = true;
        }
        n++;
        const good = held >= 3 && !spun && t < 2.5;
        if (good) pass++;
        else worst = `${v}m/s dir ${dir} → ${(target * DEG).toFixed(0)}°: held ${held.toFixed(1)} s, exit ${t.toFixed(2)} s${spun ? ' SPUN' : ''}`;
      }
    }
  }
  if (TG.sim) ok('sim drift', pass === n, `${pass}/${n} skilled-driver drifts held ≥ 3 s, no spins, lift → grips in < 2.5 s ${worst}`);
  // vehicles that can't power-drift for real (front / all-wheel / jet / heavy): a handbrake flick slides, and it catches cleanly
  if (!TG.sim) {
    let good = 0;
    let worstF = '';
    for (const dir of [1, -1]) for (const v of [20, 28]) {
      const S = openSim();
      set(S, v);
      const c = S.car;
      let peak = 0;
      let spun = false;
      let t = 0;
      for (; t < 7; t += STEP) {
        stepSim(S, t < (TG.flick || 0.4) ? { throttle: 0.4, steer: -dir, handbrake: true } : { throttle: 0.2 }, STEP);
        peak = Math.max(peak, dir * c.beta);
        if (spunOut(c)) spun = true;
        if (t > 0.6 && Math.abs(c.beta) < 6 / DEG) break;
      }
      const g = peak > 18 / DEG && !spun && t < (WET ? 5.5 : 4); // (wet: the slide takes longer to scrub off)
      if (g) good++;
      else worstF = `${v}m/s dir ${dir}: peak ${(peak * DEG).toFixed(0)}°, grip back after ${t.toFixed(1)} s${spun ? ' SPUN' : ''}`;
    }
    ok('sim flick', good === 4, `${good}/4 handbrake flicks slide > 18° and catch without spinning (this one can't power-drift for real) ${worstF}`);
  }
  // no hidden help: a handbrake flick, then full gas with hands off → it spins
  let spins = 0;
  if (TG.simSpin) {
  for (const dir of [1, -1]) {
    const S = openSim();
    set(S, 20);
    for (let i = 0; i < 4 * 120; i++) {
      const t = i / 120;
      stepSim(S, t < 0.35 ? { throttle: 1, steer: -dir, handbrake: true } : { throttle: 1 }, STEP);
      if (spunOut(S.car)) {
        spins++;
        break;
      }
    }
  }
  ok('sim spin', spins === 2, `full gas + hands off after a flick: ${spins}/2 spun (sim has no hidden help)`);
  }
}

// ---------- 6. lap bot round the city ----------
// follows a closed polyline (pure pursuit: aim at a point a little way ahead on the path)
// careful = drive like a real driver in a car with no help (sim): ease the gas while turning, lift when the tail steps out
function lapBot(S, corners, laps, maxT, careful = false) {
  const c = S.car;
  const P = []; // the path every 2 m
  for (let i = 0; i < corners.length; i++) {
    const [ax, az] = corners[i];
    const [bx, bz] = corners[(i + 1) % corners.length];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2));
    for (let k = 0; k < n; k++) P.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  const N = P.length;
  const dirAt = (i) => {
    const [ax, az] = P[i % N];
    const [bx, bz] = P[(i + 1) % N];
    return Math.atan2(bx - ax, bz - az);
  };
  let idx = 0;
  let best = Infinity;
  for (let i = 0; i < N; i++) {
    const d = Math.hypot(P[i][0] - c.x, P[i][1] - c.z);
    if (d < best) (best = d), (idx = i);
  }
  let t = 0;
  let hits = 0;
  let stuckT = 0;
  let maxStuck = 0;
  let travelled = 0; // path points passed
  while (t < maxT && travelled < laps * N) {
    // move the index forward to the nearest point (search a window ahead)
    let bi = idx;
    let bd = Infinity;
    for (let k = 0; k < 30; k++) {
      const i = (idx + k) % N;
      const d = Math.hypot(P[i][0] - c.x, P[i][1] - c.z);
      if (d < bd) (bd = d), (bi = k);
    }
    travelled += bi;
    idx = (idx + bi) % N;
    // (careful = a calm driver: looks further ahead and steers more gently at speed)
    const look = Math.round((careful ? 9 + c.speed * 0.6 : 7 + c.speed * 0.35) / 2);
    const [tx, tz] = P[(idx + look) % N];
    const want = Math.atan2(tx - c.x, tz - c.z);
    const travel = c.speed > 3 ? Math.atan2(c.vx, c.vz) : c.h;
    const err = wrap(want - travel);
    // corner speed: the sharpest turn within braking distance
    // (on a wet road the driver brakes earlier and takes corners slower, like anyone would)
    const span = Math.round((14 + (c.speed * c.speed) / (2 * 7 * (1 - 0.3 * WET))) / 2);
    const d0 = dirAt(idx);
    let turn = 0;
    for (let k = 1; k < span; k++) turn = Math.max(turn, Math.abs(wrap(dirAt(idx + k) - d0)));
    const vT = (11 + Math.max(0, 1 - turn / (Math.PI / 2)) * 45) * (1 - 0.15 * WET);
    // (careful on a wet road: also catches slides by steering into them, like a driver feeling the tail go)
    const steer = Math.max(-1, Math.min(1, careful ? -err * 2.4 * Math.min(1, 14 / Math.max(c.speed, 1)) + c.w * 0.3 + (WET ? c.beta * 1.5 : 0) : -err * 2.4 + c.w * 0.2));
    let throttle = c.speed < vT ? (Math.abs(c.beta) > 0.25 ? 0.35 : 1) : 0;
    if (careful && throttle > 0) throttle = Math.abs(c.beta) > 0.1 ? 0.1 : Math.min(throttle, 1 - 0.75 * Math.abs(steer));
    if (careful && WET && c.spin > 0.1) throttle = Math.min(throttle, 0.2); // (wet: feels the wheels spin up and backs off)
    else if (WET && throttle > 0) throttle = Math.min(throttle, 1 - 0.5 * Math.abs(steer)); // (wet: easy on the gas at full lock)
    const inp = { steer, throttle, brake: c.speed > vT + 2 ? 1 : 0 };
    stepSim(S, inp, STEP);
    t += STEP;
    if (c.impact > 3) {
      hits++;
      if (V) console.log(`      hit ${c.impact.toFixed(1)} m/s at ${c.x.toFixed(0)},${c.z.toFixed(0)} (speed ${c.speed.toFixed(1)}, slip ${(c.beta * DEG).toFixed(0)}°)`);
    }
    if (c.speed < 1) {
      stuckT += STEP;
      maxStuck = Math.max(maxStuck, stuckT);
      if (stuckT > 3) {
        if (V) console.log(`      stuck at ${c.x.toFixed(0)},${c.z.toFixed(0)} → reset`);
        resetCar(S);
        stuckT = 0;
      }
    } else stuckT = 0;
  }
  return { done: Math.floor(travelled / N), t, hits, maxStuck };
}
for (const handling of ['arcade', 'sim']) if (want('lap')) {
  const tag = handling === 'sim' ? ' (sim)' : '';
  const { X, Z } = TRACK;
  // big loop on the avenues round Downtown (≈ 3.8 km)
  const ring = [[X[8].at, Z[16].at], [X[8].at, Z[8].at], [X[16].at, Z[8].at], [X[16].at, Z[16].at]];
  const S = createSim(TRACK, { handling, car: CAR });
  placeCar(S.car, X[8].at, Z[16].at - 40, Math.PI);
  const r = lapBot(S, ring, 2, 500, handling === 'sim');
  ok('lap ring' + tag, r.done >= 2 && r.hits <= 2, `avenue loop: ${r.done}/2 laps in ${r.t.toFixed(1)} s, ${r.hits} wall hits, longest stop ${r.maxStuck.toFixed(1)} s`);
  // smaller loop east of the plaza
  const sq = [[X[12].at, Z[12].at], [X[16].at, Z[12].at], [X[16].at, Z[16].at], [X[12].at, Z[16].at]];
  const S2 = createSim(TRACK, { handling, car: CAR });
  placeCar(S2.car, X[12].at + 40, Z[12].at, Math.PI / 2);
  const r2 = lapBot(S2, sq, 2, 400, handling === 'sim');
  ok('lap inner' + tag, r2.done >= 2 && r2.hits <= 2, `inner loop: ${r2.done}/2 laps in ${r2.t.toFixed(1)} s, ${r2.hits} wall hits`);
}

// ---------- 7. walls: no tunnelling, never left inside ----------
if (want('walls')) {
  const shapes = [
    { type: 'box', x: 0, z: 30, hx: 10, hz: 0.5, rot: 0, kind: 'barrier' }, // thin barrier
    { type: 'box', x: 0, z: 30, hx: 0.25, hz: 0.25, rot: 0.6, kind: 'post' }, // tiny post (overlaps)
    { type: 'circle', x: 0, z: -30, r: 3, kind: 'planter' },
    { type: 'box', x: 30, z: 0, hx: 4, hz: 10, rot: 0.4, kind: 'block' },
  ];
  const T = makeTrack(shapes);
  let worstIn = 0;
  let through = 0;
  let n = 0;
  const targets = [
    [0, 30, 'z', 30],
    [0, -30, 'c'],
    [30, 0, 'b'],
  ];
  for (const [tx, tz, kind] of targets) {
    for (const speed of [3, 10, 25, 45, 70, 89, TT.maxSpeed - 1].filter((v) => v < TT.maxSpeed)) {
      for (let k = 0; k < 16; k++) {
        const S = createSim(T, { car: CAR });
        const ang = (k / 16) * Math.PI * 2;
        const sx = tx - Math.sin(ang) * (12 + TT.halfL);
        const sz = tz - Math.cos(ang) * (12 + TT.halfL);
        placeCar(S.car, sx, sz, ang + (k % 3 - 1) * 0.5);
        S.car.vx = Math.sin(ang) * speed;
        S.car.vz = Math.cos(ang) * speed;
        S.car.w = (k % 5 - 2) * 0.8;
        // (which side of the barrier it started on; 0 = in line with it, end-on: sliding off either side is fine)
        const side0 = kind === 'z' && Math.abs(sz - tz) > 1e-6 ? Math.sign(sz - tz) : 0;
        let went = false;
        for (let i = 0; i < 120; i++) {
          stepSim(S, { throttle: k % 2 }, STEP);
          worstIn = Math.max(worstIn, S.left);
          if (side0 && Math.abs(S.car.x) < 10 - TT.halfL && Math.sign(S.car.z - tz) !== side0 && Math.abs(S.car.z - tz) > 0.5) went = true;
        }
        if (went || blocked(T, S.car.x, S.car.z)) through++;
        n++;
      }
    }
  }
  ok('walls', through === 0 && worstIn < 0.02, `${n} crashes at up to ${(TT.maxSpeed - 1).toFixed(0)} m/s: ${through} went through, deepest left inside ${(worstIn * 100).toFixed(2)} cm`);
}

// scraping along a wall at a shallow angle: keeps going, no stick / bounce-fest
if (want('walls')) {
  const T = makeTrack([{ type: 'box', x: 0, z: 200, hx: 3, hz: 400, rot: 0, kind: 'wall' }]);
  let worst = 99;
  let pops = 0;
  for (const ang of [4, 8, 15]) {
    const S = createSim(T, { car: CAR });
    const h = (ang * Math.PI) / 180; // heading a little toward +x, where the wall's face is (x = -3)
    placeCar(S.car, -3.5 - TT.halfW - 2.5, 0, h);
    S.car.vx = Math.sin(h) * 30;
    S.car.vz = Math.cos(h) * 30;
    S.car.speed = 30;
    S.car.gear = Math.min(3, S.car.T.gears.length - 1); // (an electric car has one gear)
    let touched = 0;
    let lastH = S.car.h;
    for (let i = 0; i < 360; i++) {
      stepSim(S, { throttle: 0.6, steer: 0 }, STEP);
      if (Math.abs(wrap(S.car.h - lastH)) > 0.1) pops++;
      lastH = S.car.h;
      if (S.car.scrape > 0 || S.car.impact > 0) touched++;
    }
    if (!touched) pops += 100;
    worst = Math.min(worst, S.car.speed);
    if (V) console.log(`      ${ang}°: touching ${touched} steps, speed ${S.car.speed.toFixed(1)}, heading ${(S.car.h * DEG).toFixed(1)}°, x ${S.car.x.toFixed(2)}`);
  }
  ok('scrape', worst > 15 && pops === 0, `shallow wall hits at 30 m/s: slowest after 3 s ${worst.toFixed(1)} m/s, ${pops} heading pops`);
}

if (want('fuzz')) {
  const probs = {};
  const add = (k) => (probs[k] = (probs[k] || 0) + 1);
  let steps = 0;
  for (let run = 0; run < RUNS; run++) steps += fuzzDrive(createSim(TRACK, { handling: run % 2 ? 'sim' : 'arcade', car: CAR }), rng(1000 + run), 90, add);
  const total = Object.values(probs).reduce((a, b) => a + b, 0);
  ok('fuzz', total === 0, `${RUNS} × 90 s random driving, arcade + sim (${steps} steps): ${total ? JSON.stringify(probs) : '0 problems'}`);
}
} // (every vehicle)
} // (every surface)
WET = 0;
console.log('\n— handling options + scoring (Aurora GT) —');
CAR = DEFAULT_CAR;

// ---------- 8b. handling options: presets rebuilt from picks drive the same; any custom mix is safe ----------
if (want('tune')) {
  // (1) Arcade / Sim built through the options = the hand-written presets, to the last bit
  const diffs = [];
  for (const id of ['arcade', 'sim']) {
    const H = makeHandling(PICKS[id], true);
    for (const k of Object.keys(HANDLING[id])) if (H[k] !== HANDLING[id][k]) diffs.push(`${id}.${k}: ${H[k]} vs ${HANDLING[id][k]}`);
    if (H.score !== (HANDLING[id].score ?? 1)) diffs.push(`${id}.score`);
    if (matchPicks(PICKS[id]) !== id) diffs.push(`${id} picks not matched`);
    const a = createSim(TRACK, { handling: id });
    const b = createSim(TRACK, { handling: id });
    b.car.H = H;
    const ra = rng(77);
    const rb = rng(77);
    fuzzDrive(a, ra, 40, () => {});
    fuzzDrive(b, rb, 40, () => {});
    if (['x', 'z', 'h', 'vx', 'vz', 'w'].some((k) => a.car[k] !== b.car[k])) diffs.push(`${id}: the drive went differently`);
  }
  ok('tune same', diffs.length === 0, diffs.length ? diffs.join('; ') : 'Arcade + Sim rebuilt from their option picks drive exactly like the presets');
  // (2) random custom mixes: no glitches
  const probs = {};
  const add = (k) => (probs[k] = (probs[k] || 0) + 1);
  let steps = 0;
  const N = RUNS + 4;
  for (let run = 0; run < N; run++) {
    const r = rng(5000 + run);
    const picks = Object.fromEntries(OPTIONS.map((o) => [o.key, o.choices[Math.floor(r() * o.choices.length)][0]]));
    const S = createSim(TRACK, { handling: 'arcade' });
    S.car.H = makeHandling(picks);
    if (V) console.log('      ' + JSON.stringify(picks));
    steps += fuzzDrive(S, r, 60, add);
  }
  const total = Object.values(probs).reduce((a, b) => a + b, 0);
  ok('tune fuzz', total === 0, `${N} random custom setups × 60 s (${steps} steps): ${total ? JSON.stringify(probs) : '0 problems'}`);
}

// ---------- 8c. garage tuning: stock = the car itself; any tune drives safely and still drifts ----------
if (want('cartune')) {
  console.log('\n— garage tuning (every vehicle) —');
  const same = [];
  const probs = {};
  const add = (k) => (probs[k] = (probs[k] || 0) + 1);
  const drift = { pass: 0, n: 0, worst: '' };
  const quick = [];
  let steps = 0;
  const allAt = (T, side) => Object.fromEntries(tuneFor(T).map((o) => [o.id, side < 0 ? o.min : o.max]));
  for (const id of CAR_IDS) {
    const T = CARS[id].T;
    // (1) Stock picks hand back the very same numbers object (bit-for-bit the untuned car)
    if (carT(id, {}) !== T || carT(id, { lock: 0, rear: 0 }) !== T || tuneT(T, null) !== T) same.push(id);
    if (carT(id, { lock: 2 }) !== carT(id, { lock: 2 })) same.push(id + ' (not cached)');
    // (2) extremes + presets + random tunes: fuzz in arcade AND sim, dry AND wet
    const r = rng(9100 + id.length * 31);
    const sets = [allAt(T, -1), allAt(T, 1), ...Object.values(TUNE_PRESETS).map((p) => p.picks)];
    for (let k = 0; k < Math.max(2, RUNS >> 2); k++) sets.push(Object.fromEntries(TUNE.map((o) => [o.id, o.min + Math.floor(r() * (o.max - o.min + 1))])));
    sets.forEach((picks, k) => {
      for (const wet of SURFACES) {
        WET = wet;
        const handling = k % 2 ? 'sim' : 'arcade';
        const S = createSim(TRACK, { handling, car: id, T: carT(id, picks) });
        if (V) console.log(`      ${id} ${handling} ${wet ? 'wet' : 'dry'} ${JSON.stringify(picks)}`);
        steps += fuzzDrive(S, r, 30, add);
      }
    });
    // (3) a full drift setup still holds every arcade handbrake drift
    WET = 0;
    CAR = id;
    for (const v of [16, 22, 28])
      for (const dir of [1, -1])
        for (const target of [0.5, 0.7]) {
          const S = createSim(makeTrack([], [], { spawn: { x: 0, z: 0, h: 0 } }), { handling: 'arcade', car: id, T: carT(id, TUNE_PRESETS.pro.picks) });
          set(S, v);
          const c = S.car;
          let held = 0;
          let spun = false;
          for (let i = 0; i < 6 * 120; i++) {
            const t = i / 120;
            stepSim(S, t < 0.35 ? { throttle: 0.4, steer: -dir, handbrake: true } : holdDrift(c, dir * target), STEP);
            const b = dir * c.beta;
            if (b > 20 / DEG && b < 60 / DEG && c.speed > 6) held += STEP;
            if (spunOut(c)) spun = true;
          }
          let t = 0;
          while (Math.abs(c.beta) > 6 / DEG && t < 4) {
            stepSim(S, { throttle: 0.3 }, STEP);
            t += STEP;
            if (spunOut(c)) spun = true;
          }
          drift.n++;
          if (held >= 3 && !spun && t < 2.5) drift.pass++;
          else if (V || !drift.worst) console.log('      miss ' + (drift.worst = `${id} ${v}m/s ${dir} ${(target * DEG).toFixed(0)}°: held ${held.toFixed(1)} s, exit ${t.toFixed(2)} s${spun ? ' SPUN' : ''}`));
        }
    // (4) Stage 3 power really is quicker off the line, and nothing breaks the garage stats
    const a = measureCar(id, 0);
    const b = measureCar(id, 0, { power: 3 });
    const lo = measureCar(id, 0, allAt(T, -1));
    const hi = measureCar(id, 0, allAt(T, 1));
    if (!(b.t100 < a.t100) || ![lo, hi].every((m) => [m.t100, m.top, m.brake].every(Number.isFinite))) quick.push(`${id}: stock ${a.t100.toFixed(2)} s, stage 3 ${b.t100.toFixed(2)} s`);
    else if (V) console.log(`      ${id}: 0–100 ${a.t100.toFixed(2)} → ${b.t100.toFixed(2)} s (stage 3), top ${Math.round(a.top)} → ${Math.round(hi.top)} km/h (all max)`);
  }
  WET = 0;
  CAR = DEFAULT_CAR;
  ok('tune stock', same.length === 0, same.length ? same.join(', ') : 'Stock picks = the very same numbers for every vehicle (drives bit-for-bit as untuned)');
  const total = Object.values(probs).reduce((x, y) => x + y, 0);
  ok('tune cars', total === 0, `extreme + preset + random tunes × every vehicle, arcade + sim (${steps} steps): ${total ? JSON.stringify(probs) : '0 problems'}`);
  ok('tune drift', drift.pass === drift.n, `${drift.pass}/${drift.n} handbrake drifts held with the Pro drift tune ${drift.worst}`);
  ok('tune power', quick.length === 0, quick.length ? quick.join('; ') : 'Stage 3 is quicker 0–100 on every vehicle; extreme tunes measure fine');
}

// ---------- 9. drift score ----------
if (want('score')) {
  const run = (S, D, inputs, secs) => {
    const evs = [];
    for (let i = 0; i < secs * 120; i++) {
      stepSim(S, inputs(i / 120, S.car), STEP);
      stepDrift(D, S.car, STEP, S.car.drifting ? wallGap(S.car, S.track) : 9);
      evs.push(...D.events);
      D.events.length = 0;
    }
    return evs;
  };
  // grip driving never scores
  {
    const S = open();
    set(S, 20);
    const D = createDrift();
    run(S, D, () => ({ throttle: 0.5, steer: 0.4 }), 6);
    ok('score grip', D.chain === 0 && D.total === 0, `steady grip turn: chain ${D.chain.toFixed(0)}, total ${D.total}`);
  }
  // a held drift scores, then banks after straightening
  {
    const S = open();
    set(S, 22);
    const D = createDrift();
    const evs = run(S, D, (t, c) => (t < 0.35 ? { throttle: 0.4, steer: -1, handbrake: true } : t < 4 ? holdDrift(c, 0.6) : { throttle: 0.3 }), 7);
    const banked = evs.filter((e) => e.type === 'bank');
    ok('score bank', banked.length === 1 && D.total > 2000 && D.chain === 0, `held 3.6 s drift → banked ${D.total} pts (${banked.length} bank)`);
  }
  // crashing mid-drift loses the chain
  {
    const T = makeTrack([{ type: 'box', x: 0, z: 40, hx: 30, hz: 2, rot: 0, kind: 'wall' }]);
    const S = createSim(T);
    set(S, 22);
    const D = createDrift();
    const evs = run(S, D, (t, c) => (t < 0.35 ? { throttle: 0.4, steer: -1, handbrake: true } : holdDrift(c, 0.6)), 4);
    const fail = evs.find((e) => e.type === 'fail');
    ok('score crash', !!fail && D.total === 0, `drift into a wall → ${fail ? fail.why + ' (lost ' + Math.round(fail.pts) + ')' : 'no fail!'}, total ${D.total}`);
  }
  // linking left → right drifts grows the multiplier (+ transition bonus)
  {
    const S = open();
    set(S, 22);
    const D = createDrift();
    const evs = run(S, D, (t, c) => {
      if (t < 0.35) return { throttle: 0.4, steer: -1, handbrake: true };
      if (t < 2) return holdDrift(c, 0.55);
      if (t < 2.35) return { throttle: 0.5, steer: 1, handbrake: true };
      if (t < 4) return holdDrift(c, -0.55);
      return { throttle: 0.3 };
    }, 7);
    const tr = evs.filter((e) => e.type === 'transition').length;
    const bankEv = evs.find((e) => e.type === 'bank');
    ok('score combo', tr >= 1 && bankEv && bankEv.mult >= 2, `left→right flick: ${tr} transition(s), banked at ×${bankEv ? bankEv.mult : 0} = ${D.total} pts`);
  }
}

// ---------- 10. speed ----------
if (want('speed')) {
  const S = createSim(TRACK);
  const r = rng(7);
  const N = 120 * 120;
  let inp = {};
  const t0 = performance.now();
  for (let i = 0; i < N; i++) {
    if (i % 60 === 0) inp = { throttle: r(), steer: r() * 2 - 1, handbrake: r() < 0.2 };
    stepSim(S, inp, STEP);
  }
  const ms = (performance.now() - t0) / N;
  ok('speed', ms < 0.05, `stepSim ${(ms * 1000).toFixed(1)} µs (want < 50)`);
}

console.log(fails ? `\nDRIVE FAIL (${fails})` : '\nDRIVE OK');
process.exit(fails ? 1 : 0);
