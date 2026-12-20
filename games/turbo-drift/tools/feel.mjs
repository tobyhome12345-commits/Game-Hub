// =============================================================
//  FEEL LAB — how smooth and "real" does a drift FEEL?
// =============================================================
//  node games/turbo-drift/tools/feel.mjs [--handling=arcade|sim|both] [--car=aurora|all|id,id] [--only=hold,into,counter,feather,flick,exit,power] [--wet] [--trace=<name>] [--verbose]
//  --wet = the rainy neon night's soaked road (puddles and all; the slides carve a little less hard there)
//  Every vehicle runs the arcade moves. Sim moves (a skilled driver holding power drifts) only run for the
//  vehicles that can really do that (rear-wheel drive, not a jet / heavy truck: powerDrift() in cars.js).
//
//  A bot drives like a keyboard player (steering eases in like input.js,
//  pedals are on/off) through the moves a drifter does all the time, and
//  measures what your hands and eyes notice:
//    snap   = the biggest yaw "kick" (rad/s², how hard the car is flung round)
//    jerk   = how jumpy the drift angle is (RMS of its 2nd derivative)
//    wobble = drift-angle swings > 3° once it should have settled
//    over   = overshoot past where the angle settles (°)
//    keep   = speed kept through the drift (end / start)
//    carve  = how hard the slide actually CURVES (g sideways on the path):
//             a real drift bends round the corner; ~0 = skating on ice
//  Lower snap / jerk / wobble / over = smoother. Prints FEEL OK when every
//  move stays inside the targets for that handling (TARGETS below).
//  Sim has no hidden help, so a keyboard "hold the gas" isn't how you drive
//  it: there the same moves are driven by tools/drifter.mjs (a skilled
//  driver working the throttle + countersteer). `handsoff` (sim) just reports
//  how long full gas with no steering lasts before it spins (it SHOULD spin).
// =============================================================

import { createSim, stepSim, STEP } from '../js/core/sim.js';
import { placeCar, HANDLING } from '../js/core/car.js';
import { makeTrack } from '../js/core/track.js';
import { drifter } from './drifter.mjs';
import { CARS, powerDrift } from '../js/core/cars.js';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  }),
);
const only = args.only ? String(args.only).split(',') : null;
const HS = args.handling === 'both' || !args.handling ? Object.keys(HANDLING) : String(args.handling).split(',');
const V = !!args.verbose;
const WOOD = args.wood ? 'wood' : args.snow ? 'snow' : args.leaves ? 'leaves' : ''; // --wood / --snow = a themed road (judged like the wet road)
const WET = args.wet || WOOD ? 1 : 0;
const CAR_IDS = !args.car ? ['aurora'] : args.car === 'all' ? Object.keys(CARS) : String(args.car).split(',');
let CAR = 'aurora';
const DEG = 180 / Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// targets per handling (sim is allowed to be wilder: it has no help)
const TARGETS = {
  arcade: { snap: 9, jerk: 4.5, wobble: 1, over: 15, keep: 0.75, carve: 0.75 }, // over: a small swing past the settle angle feels natural
  sim: { snap: 14, jerk: 9, wobble: 3, over: 22, keep: 0.6, carve: 0.6 },
};

// keyboard steering, eased exactly like input.js
function keyboard() {
  let k = 0;
  return (want, dt) => {
    const rate = want === 0 || Math.sign(want) !== Math.sign(k) ? 7 : 4.5;
    k += clamp(want - k, -rate * dt, rate * dt);
    return k;
  };
}

// each move: (t, car, dir) → { steer: -1/0/1 key, gas, brake, hb }; dir +1 = drifting left
// the entry: turn in, flick the handbrake, then drive the slide
const ENTRY = 0.6;
function entry(t, dir) {
  if (t < 0.3) return { steer: -dir, gas: 1 };
  if (t < ENTRY) return { steer: -dir, gas: 1, hb: true };
  return null;
}
// sim: a skilled driver holding `a` rad (an analog stick + pedal)
const bot = (t, c, dir, st, a) => {
  const k = drifter(c, dir * a, st);
  return { analog: true, steer: k.steer, gas: k.throttle };
};
const MOVES = {
  // hold the gas, let go of the steering: arcade should hold a steady slide by itself
  hold: { v: [20, 26], len: 4.5, drive: (t, c, dir) => entry(t, dir) || { steer: 0, gas: 1 }, sim: (t, c, dir, st) => entry(t, dir) || bot(t, c, dir, st, 0.6) },
  // keep steering into the turn: a deeper angle, tighter line
  into: { v: [20, 26], len: 4.5, drive: (t, c, dir) => entry(t, dir) || { steer: -dir, gas: 1 }, sim: (t, c, dir, st) => entry(t, dir) || bot(t, c, dir, st, 0.8) },
  // countersteer (keyboard players tap it): a shallower angle
  counter: { v: [20, 26], len: 4.5, drive: (t, c, dir) => entry(t, dir) || { steer: (t - ENTRY) % 0.6 < 0.15 ? dir : 0, gas: 1 }, sim: (t, c, dir, st) => entry(t, dir) || bot(t, c, dir, st, 0.4) },
  // feather the gas: the angle should breathe with the pedal, never snap
  feather: {
    v: [22],
    len: 5,
    drive: (t, c, dir) => entry(t, dir) || { steer: 0, gas: (t - ENTRY) % 0.8 < 0.45 ? 1 : 0 },
    sim: (t, c, dir, st) => entry(t, dir) || bot(t, c, dir, st, (t - ENTRY) % 1.6 < 0.8 ? 0.75 : 0.45),
  },
  // switch sides: steer the other way for a moment → swings into the other drift
  flick: {
    v: [22, 26],
    len: 5,
    flip: 2.0,
    // (a car swings over from a quick tap; a truck or a jet car needs a committed flick:
    //  steer into the new side for ~1 s, as you would for real (also COMMITTED cars). On a wet road the swing is lazier: a longer tap)
    drive: (t, c, dir) => entry(t, dir) || (t < 2.0 ? { steer: 0, gas: 1 } : t < (c.T.jet || c.T.mass > 2000 || COMMITTED[CAR] ? 3.2 : WET ? 2.8 : 2.55) ? { steer: dir, gas: 1 } : { steer: 0, gas: 1 }),
    sim: (t, c, dir, st) => entry(t, dir) || bot(t, c, t < 2.0 ? dir : -dir, st, 0.6),
  },
  // straighten out: gas off, wheel straight → grips up without fishtailing
  exit: {
    v: [20, 26],
    len: 4.5,
    stop: 2.0,
    drive: (t, c, dir) => entry(t, dir) || (t < 2.0 ? { steer: 0, gas: 1 } : { steer: 0, gas: 0 }),
    sim: (t, c, dir, st) => entry(t, dir) || (t < 2.0 ? bot(t, c, dir, st, 0.6) : { steer: 0, gas: 0 }),
  },
  // power-over: no handbrake, just floor it mid-corner
  power: {
    v: [14, 18],
    len: 4,
    drive: (t, c, dir) => (t < 0.7 ? { steer: -dir, gas: 0.3 } : t < 1.6 ? { steer: -dir, gas: 1 } : { steer: 0, gas: 1 }),
    sim: (t, c, dir, st) => (t < 0.7 ? { steer: -dir, gas: 0.3 } : t < 1.3 ? { steer: -dir, gas: 1 } : bot(t, c, dir, st, 0.6)),
  },
  // (sim only, a report) full gas, hands off: how long until it spins?
  handsoff: { v: [20, 26], len: 6, only: 'sim', info: true, drive: (t, c, dir) => entry(t, dir) || { steer: 0, gas: 1 } },
};

function run(handling, name, v, dir, trace) {
  const m = MOVES[name];
  const S = createSim(makeTrack([], [], { spawn: { x: 0, z: 0, h: 0 } }), { handling, car: CAR, wet: WOOD ? 0 : WET, road: WOOD });
  const c = S.car;
  placeCar(c, 0, 0, 0);
  c.vz = c.speed = c.u = v;
  // the gear you'd be cruising in (the Aurora: exactly as before), a jet half spun up
  const T = c.T;
  if (CAR === 'aurora') c.gear = v > 30 ? 3 : v > 20 ? 2 : v > 12 ? 1 : 0;
  else {
    const rpmIn = (g) => (v / T.wheelR) * T.gears[g] * T.final * (60 / (2 * Math.PI));
    let g = 0;
    while (g < T.gears.length - 1 && rpmIn(g) > T.shiftUp * 0.8) g++;
    c.gear = g;
  }
  c.spool = T.jet ? 0.4 : 0;
  const key = keyboard();
  const drive = (handling === 'sim' && m.sim) || m.drive;
  const st = {};
  let spinT = -1;
  const n = Math.round(m.len / STEP);
  const B = new Float64Array(n);
  const W = new Float64Array(n);
  const SP = new Float64Array(n);
  const TA = new Float64Array(n); // travel direction
  let spun = false;
  for (let i = 0; i < n; i++) {
    const t = i * STEP;
    const k = drive(t, c, dir, st);
    stepSim(S, { steer: k.analog ? k.steer : key(k.steer, STEP), throttle: k.gas || 0, brake: k.brake || 0, handbrake: !!k.hb }, STEP);
    B[i] = c.beta;
    W[i] = c.w;
    SP[i] = c.speed;
    TA[i] = Math.atan2(c.vx, c.vz);
    // spun: travel more than 110° from the nose (car.beta folds back past 90°, so measure it here)
    if (c.speed > 3 && Math.abs(Math.atan2(-c.vx * Math.cos(c.h) + c.vz * Math.sin(c.h), c.vx * Math.sin(c.h) + c.vz * Math.cos(c.h))) > 110 / DEG) {
      if (!spun) spinT = t;
      spun = true;
    }
    if (trace && i % 6 === 0) console.log(`  t ${t.toFixed(2)}  β ${(c.beta * DEG).toFixed(1).padStart(6)}°  w ${c.w.toFixed(2).padStart(6)}  v ${(c.speed * 3.6).toFixed(0).padStart(4)} km/h  steer ${(c.steer * DEG).toFixed(0).padStart(4)}°  ${k.hb ? 'HB' : ''}${k.gas ? ' gas' : ''}`);
  }
  // smoothed derivatives (5-sample window = 1/24 s)
  const sm = (A, i) => {
    let s = 0;
    let k = 0;
    for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) (s += A[j]), k++;
    return s / k;
  };
  const Bs = Float64Array.from(B, (_, i) => sm(B, i));
  const Ws = Float64Array.from(W, (_, i) => sm(W, i));
  const from = Math.round(0.05 / STEP);
  let snap = 0;
  let snapT = 0;
  let j2 = 0;
  let jn = 0;
  for (let i = from + 1; i < n - 1; i++) {
    const sn = Math.abs(Ws[i + 1] - Ws[i - 1]) / (2 * STEP);
    if (sn > snap) (snap = sn), (snapT = i * STEP);
    const d2 = (Bs[i + 1] - 2 * Bs[i] + Bs[i - 1]) / (STEP * STEP);
    j2 += d2 * d2;
    jn++;
  }
  const jerk = Math.sqrt(j2 / jn);
  // the settle window: from 1.2 s after the last input change in the move, to the end (or the exit)
  const settleFrom = Math.round((name === 'flick' ? 3.6 : name === 'power' ? 2.6 : ENTRY + 1.2) / STEP);
  const settleTo = Math.round((m.stop || m.len) / STEP);
  // wobble: swings (peak→trough) > 3° inside the settle window
  let wob = 0;
  let last = Bs[settleFrom];
  let dirUp = 0;
  let ext = last;
  for (let i = settleFrom + 1; i < settleTo; i++) {
    const d = Bs[i] - last;
    last = Bs[i];
    const s = Math.sign(d);
    if (s && dirUp && s !== dirUp) {
      if (Math.abs(Bs[i] - ext) > 3 / DEG) wob++;
      ext = Bs[i];
    }
    if (s) dirUp = s;
  }
  // overshoot: highest angle (on the drift side) vs where it ends up
  const side = name === 'flick' ? -dir : dir;
  const endFrom = Math.round(((m.stop || m.len) - 0.8) / STEP);
  let mean = 0;
  for (let i = endFrom; i < settleTo; i++) mean += side * Bs[i];
  mean /= settleTo - endFrom;
  let peak = 0;
  const pFrom = Math.round((name === 'flick' ? 2.0 : ENTRY) / STEP);
  for (let i = pFrom; i < settleTo; i++) peak = Math.max(peak, side * Bs[i]);
  const over = Math.max(0, peak - mean) * DEG;
  const keep = SP[settleTo - 1] / SP[Math.round(ENTRY / STEP)];
  // carve: sideways g of the PATH (speed × how fast the travel direction turns), toward the drift
  let cg = 0;
  let cn = 0;
  for (let i = settleFrom + 1; i < settleTo; i++) {
    const dta = Math.atan2(Math.sin(TA[i] - TA[i - 1]), Math.cos(TA[i] - TA[i - 1])) / STEP;
    cg += side * dta * SP[i];
    cn++;
  }
  const carve = cn ? cg / cn / 9.81 : 0;
  let minSide = 9;
  for (let i = settleFrom; i < settleTo; i++) minSide = Math.min(minSide, side * Bs[i]);
  const r = { snap, snapT, jerk, wob, over, keep, carve, minSide: minSide * DEG, angle: mean * DEG, spun, spinT };
  // exit: time to grip (< 5°) and the fishtail (angle on the other side)
  if (name === 'exit') {
    let tg = -1;
    let tail = 0;
    for (let i = settleTo; i < n; i++) {
      if (tg < 0 && Math.abs(B[i]) < 5 / DEG) tg = (i - settleTo) * STEP;
      tail = Math.max(tail, -dir * B[i]);
    }
    r.grip = tg < 0 ? 99 : tg;
    r.tail = tail * DEG;
  }
  if (name === 'flick') {
    // how long from the flick until the new drift is past 15°
    let ts = -1;
    for (let i = Math.round(2.0 / STEP); i < n; i++) if (ts < 0 && -dir * B[i] > 15 / DEG) ts = i * STEP - 2.0;
    r.swap = ts < 0 ? 99 : ts;
  }
  return r;
}

// vehicles that swing sides with a committed ~1 s flick instead of a tap (like the trucks and jets), and why
const COMMITTED = {
  stretch: 'a 6.4 m stretch limo: drifts are slow and grand, so you commit to the flick',
  riot: 'a long, heavy-tailed muscle drift car: slow to swing, so you commit to the flick',
};
// moves a vehicle is excused from, and why (its character, not a bug)
const EXCUSED = {
  titan: { feather: 'an 8-tonne hauler: lift off mid-drift and the slide is over (keep your foot in)' },
  bubble: { feather: 'a 660 cc kei car: lift mid-drift and the tiny engine can\'t keep the slide alive (keep your foot in)' },
};

let fails = 0;
for (CAR of CAR_IDS) for (const handling of HS) {
  // (wet: the puddles tug at a held slide, so the angle may breathe once more; with no help (sim) a power-over
  //  on a wet road kicks out further before the driver catches it)
  const T0 = TARGETS[handling] || TARGETS.sim;
  const T = WET ? { ...T0, wobble: T0.wobble + 1, over: handling === 'sim' ? T0.over * 2 : T0.over } : T0;
  const real = powerDrift(CARS[CAR].T);
  if (handling === 'sim' && !real) {
    console.log(`\n== ${CARS[CAR].name} · sim == (skipped: can't hold a power drift for real — handbrake slides only)`);
    continue;
  }
  console.log(`\n== ${CARS[CAR].name} · ${handling}${WET ? ' · wet' : ''} ==`);
  for (const name of Object.keys(MOVES)) {
    if (only && !only.includes(name)) continue;
    if (name === 'power' && !real) continue; // (flooring it can't kick the tail out of a front / all-wheel / jet car)
    if (EXCUSED[CAR]?.[name]) {
      console.log(`  --   ${name.padEnd(8)} (excused: ${EXCUSED[CAR][name]})`);
      continue;
    }
    if (MOVES[name].only && MOVES[name].only !== handling) continue;
    if (MOVES[name].info) {
      const rows = [];
      for (const v of MOVES[name].v) for (const dir of [1, -1]) rows.push(run(handling, name, v, dir, false));
      console.log(`  --   ${name.padEnd(8)} (report) ${rows.map((r) => (r.spun ? `spins after ${(r.spinT - ENTRY).toFixed(1)} s` : `no spin, ${r.angle.toFixed(0)}°`)).join(' / ')}`);
      continue;
    }
    const rows = [];
    for (const v of MOVES[name].v) for (const dir of [1, -1]) rows.push({ v, dir, ...run(handling, name, v, dir, args.trace === name && dir === 1 && v === MOVES[name].v[0]) });
    const worst = (k, f = Math.max) => rows.reduce((a, r) => f(a, r[k]), f === Math.max ? -Infinity : Infinity);
    const res = {
      snap: worst('snap'),
      jerk: worst('jerk'),
      wob: worst('wob'),
      over: worst('over'),
      keep: worst('keep', Math.min),
      carve: worst('carve', Math.min),
      carves: rows.map((r) => r.carve.toFixed(2)).join('/'),
      spun: rows.some((r) => r.spun),
      angle: rows.map((r) => r.angle.toFixed(0)).join('/'),
    };
    // feathering the gas / tapping countersteer SHOULD make the angle breathe: there we check it
    // never loses the drift (stays > 8° on the same side) instead of wobble / overshoot
    const breathe = name === 'feather' || name === 'counter';
    const minSide = worst('minSide', Math.min);
    let pass = res.snap <= T.snap && res.jerk <= T.jerk && res.keep >= T.keep && !res.spun && (breathe ? minSide > 8 : res.wob <= T.wobble && res.over <= T.over);
    if (breathe) res.angle += ` (low ${minSide.toFixed(0)}°)`;
    let extra = '';
    // the slides that should bend round the corner
    if (['hold', 'into', 'feather', 'flick'].includes(name) && res.carve < T.carve * (WET ? 0.84 : 1)) pass = false;
    if (name === 'exit') {
      const g = worst('grip');
      const tail = worst('tail');
      extra = ` grip in ${g.toFixed(2)} s, fishtail ${tail.toFixed(0)}°`;
      if (g > 2.5 || tail > 12) pass = false;
    }
    if (name === 'flick') {
      const s = worst('swap');
      extra = ` swap ${s.toFixed(2)} s`;
      if (s > 1.4) pass = false;
    }
    if (name === 'power') {
      // power-over must actually slide (the settled angle)
      if (rows.some((r) => r.angle < 12)) pass = false;
    }
    if (!pass) fails++;
    console.log(
      `${pass ? '  ok ' : ' FAIL'}  ${name.padEnd(8)} snap ${res.snap.toFixed(1).padStart(5)}  jerk ${res.jerk.toFixed(2).padStart(5)}  wobble ${res.wob}  over ${res.over.toFixed(1).padStart(4)}°  keep ${res.keep.toFixed(2)}  carve ${res.carves} g  angle ${res.angle}°${res.spun ? ' SPUN' : ''}${extra}`,
    );
    if (V) for (const r of rows) console.log(`          v ${r.v} dir ${r.dir}: snap ${r.snap.toFixed(1)} @${r.snapT.toFixed(2)}s jerk ${r.jerk.toFixed(2)} wob ${r.wob} over ${r.over.toFixed(1)} keep ${r.keep.toFixed(2)} carve ${r.carve.toFixed(2)} angle ${r.angle.toFixed(0)}${r.grip != null ? ` grip ${r.grip.toFixed(2)} tail ${r.tail.toFixed(0)}` : ''}${r.swap != null ? ` swap ${r.swap.toFixed(2)}` : ''}${r.spun ? ' SPUN' : ''}`);
  }
}
console.log(fails ? `\n${fails} move(s) outside the targets` : '\nFEEL OK');
process.exitCode = fails ? 1 : 0;
