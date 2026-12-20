// =============================================================
//  THE GARAGE — every vehicle's physics numbers (no DOM)
// =============================================================
//  Each vehicle = TUNING (the Aurora GT, in car.js) + its own changes:
//  weight, size, grip, engine + gears, brakes, drag, and its drivetrain:
//    split  share of the push on the FRONT wheels (0 rear, 1 front, ~0.4 all-wheel)
//    down   downforce (wings: more grip the faster you go)
//    jet    jet thrust (+ burner = afterburner) that pushes the body, not the tyres
//    lockMax / slideLock / angle   a drift car's angle kit: more steering lock (and more while
//           sliding), and the arcade hold aims for + allows deeper angles
//  The SAME physics runs every vehicle (and both handling presets on top),
//  so they handle differently only because their numbers are different.
//  Fields for the garage:
//    cls    class (small / truck / super / hyper / drift / jet / fun)
//    rate   1..5 star-style ratings the garage can't measure (drift = how easy to slide)
//    cam    chase-cam distance / height (big vehicles need the camera further back)
//    sound  engine voice (audio.js): cyl = bangs per turn ÷ 2, tone, turbo whistle, jet roar,
//           horn ('jingle' / 'tung'; default = a beep, or an air horn over 2 t)
//  Adding one: a new entry here + a model in render/carModels.js (+ a
//  line in tools/drivetest.mjs TARGETS).
// =============================================================

import { TUNING, stepCar, createCar, placeCar } from './car.js';
import { tuneT, tuneKey } from './tune.js';

export const CLASSES = {
  small: { name: 'Small', color: '#7dff3d' },
  truck: { name: 'Truck', color: '#ffaa2b' },
  super: { name: 'Supercar', color: '#22e5ff' },
  hyper: { name: 'Hypercar', color: '#ff3d9a' },
  drift: { name: 'Drift car', color: '#b46bff' },
  jet: { name: 'Jet car', color: '#ff6a1a' },
  fun: { name: 'Just for fun', color: '#ff4d4d' },
};

const car = (o) => ({ ...o, T: { ...TUNING, ...o.T } });

export const CARS = {
  pip: car({
    name: 'Pip',
    cls: 'small',
    drive: 'Front-wheel drive · 5-speed',
    blurb: 'A tiny turbo hatch. Light, quick to turn and easy to throw about. The front wheels pull, so it tucks in when you lift and slides with the handbrake.',
    rate: { grip: 3, drift: 4 },
    cam: { dist: 5.6, height: 2.05 },
    sound: { cyl: 1.5, tone: 1.15, turbo: 0.7 },
    T: {
      mass: 880,
      inertia: 1120,
      a: 0.98,
      b: 1.34, // engine in the nose: 58% of the weight on the front
      cgH: 0.5,
      halfL: 1.82,
      halfW: 0.84,
      wheelR: 0.29,
      mu: 1.04,
      gripF: 1.0,
      gripR: 1.14, // (front-drive hatches push wide before the tail lets go)
      steerMax: 0.62,
      steerRate: 3.9,
      idle: 900,
      redline: 7200,
      shiftUp: 6800,
      shiftDown: 3000,
      shiftTime: 0.15,
      gears: [3.4, 2.15, 1.55, 1.18, 0.94],
      final: 4.25,
      torque: [[800, 130], [2000, 185], [3500, 205], [5500, 190], [7200, 150]],
      brake: 1.0,
      drag: 0.48,
      roll: 13,
      split: 1,
      maxYaw: 6,
    },
  }),
  aurora: car({
    name: 'Aurora GT',
    cls: 'super',
    drive: 'Rear-wheel drive · 6-speed',
    blurb: 'The all-rounder: a front-engined coupe with a balanced chassis. Kick the tail out and it holds a slide all day.',
    rate: { grip: 4, drift: 5 },
    cam: { dist: 6.6, height: 2.35 },
    sound: { cyl: 2, tone: 1, turbo: 1 },
    T: {},
  }),
  vandal: car({
    name: 'Vandal V8',
    cls: 'super',
    drive: 'Rear-wheel drive · 7-speed',
    blurb: 'A mid-engined wedge with a twin-turbo V8 behind your head. Shorter and twitchier than the Aurora: it rotates FAST.',
    rate: { grip: 4, drift: 4 },
    cam: { dist: 6.7, height: 2.25 },
    sound: { cyl: 4, tone: 0.9, turbo: 1 },
    T: {
      mass: 1380,
      inertia: 1750,
      a: 1.42,
      b: 1.2, // engine in the middle: 54% on the rear
      cgH: 0.44,
      halfL: 2.25,
      halfW: 0.99,
      wheelR: 0.34,
      mu: 1.12,
      gripF: 0.96,
      gripR: 1.1,
      steerRate: 3.8,
      redline: 8500,
      shiftUp: 8000,
      shiftDown: 3800,
      gears: [3.1, 2.2, 1.65, 1.3, 1.05, 0.87, 0.72],
      final: 3.6,
      torque: [[1000, 380], [3000, 620], [5500, 680], [7500, 600], [8500, 520]],
      brake: 1.15,
      drag: 0.58,
      maxSpeed: 100,
    },
  }),
  zenith: car({
    name: 'Zenith X',
    cls: 'hyper',
    drive: 'All-wheel drive hybrid · 7-speed · wings',
    blurb: 'Electric motors up front, a V12 out back and wings that suck it to the road. Grips harder the faster you go; slides need commitment.',
    rate: { grip: 5, drift: 3 },
    cam: { dist: 7.0, height: 2.3 },
    sound: { cyl: 6, tone: 1.25, turbo: 0 },
    T: {
      mass: 1520,
      inertia: 2300,
      a: 1.36,
      b: 1.34,
      cgH: 0.4,
      halfL: 2.35,
      halfW: 1.03,
      wheelR: 0.35,
      mu: 1.15,
      gripF: 0.98,
      gripR: 1.16,
      steerRate: 3.6,
      idle: 1100,
      redline: 9500,
      shiftUp: 9000,
      shiftDown: 4200,
      shiftTime: 0.1,
      gears: [2.9, 2.1, 1.62, 1.3, 1.07, 0.9, 0.76],
      final: 3.3,
      torque: [[800, 900], [3000, 1080], [6500, 1100], [8500, 960], [9500, 820]],
      brake: 1.3,
      drag: 0.5,
      down: 0.85,
      downBal: 0.42,
      split: 0.38,
      vector: 0.6, // (its clever all-wheel drive sends the push rearward in corners)
      maxSpeed: 115,
    },
  }),
  brute: car({
    name: 'Brute 4x4',
    cls: 'truck',
    drive: 'Four-wheel drive · 6-speed · 2.6 t',
    blurb: 'A lifted pickup on mud tyres. Heavy and tall, with a big lazy V8: it leans, it wallows, and it slides like a boat.',
    rate: { grip: 2, drift: 3 },
    cam: { dist: 7.6, height: 2.9 },
    sound: { cyl: 4, tone: 0.7, turbo: 0 },
    T: {
      mass: 2600,
      inertia: 5000,
      a: 1.55,
      b: 1.75,
      cgH: 0.85,
      halfL: 2.85,
      halfW: 1.08,
      wheelR: 0.46,
      mu: 0.96,
      gripF: 0.95,
      gripR: 1.02,
      steerMax: 0.58,
      steerRate: 2.8,
      steerFade: 11,
      idle: 700,
      redline: 6000,
      shiftUp: 5500,
      shiftDown: 2400,
      shiftTime: 0.24,
      gears: [3.6, 2.3, 1.55, 1.15, 0.9, 0.72],
      final: 3.7,
      torque: [[700, 470], [2000, 640], [3500, 660], [5000, 580], [6000, 470]],
      brake: 0.92,
      drag: 0.95,
      roll: 26,
      split: 0.45,
      maxYaw: 4,
    },
  }),
  titan: car({
    name: 'Titan Hauler',
    cls: 'truck',
    drive: 'Rear-wheel drive · 8-speed · 7.8 t diesel',
    blurb: 'A semi truck with no trailer and a huge diesel. Slow to get going, slower to stop, and a drift takes the whole street.',
    rate: { grip: 2, drift: 2 },
    cam: { dist: 10.5, height: 4.2 },
    sound: { cyl: 3, tone: 0.5, turbo: 1.2, diesel: true },
    T: {
      mass: 7800,
      inertia: 26000,
      a: 2.35,
      b: 1.55, // (the middle of the two rear axles)
      cgH: 1.1,
      halfL: 3.6,
      halfW: 1.26,
      wheelR: 0.52,
      mu: 0.92,
      gripF: 0.92,
      gripR: 1.06,
      steerMax: 0.56,
      steerHigh: 0.09,
      steerRate: 2.2,
      steerFade: 10,
      idle: 600,
      redline: 2400,
      shiftUp: 2150,
      shiftDown: 1150,
      shiftTime: 0.3,
      gears: [8.0, 5.8, 4.2, 3.05, 2.2, 1.6, 1.15, 0.82],
      final: 3.9,
      torque: [[600, 1700], [1100, 2550], [1600, 2550], [2000, 2150], [2400, 1600]],
      brake: 0.78,
      drag: 2.9,
      roll: 110,
      maxYaw: 3,
    },
  }),
  kitsune: car({
    name: 'Kitsune',
    cls: 'drift',
    drive: 'Rear-wheel drive · 9,200 rpm four · 6-speed close-ratio',
    blurb: 'A featherweight drift coupe on a short wheelbase with an angle kit. Not much power, so keep the revs screaming and use momentum: it flicks side to side in a heartbeat.',
    rate: { grip: 3, drift: 5 },
    cam: { dist: 6.0, height: 2.2 },
    sound: { cyl: 2, tone: 1.35, turbo: 0 },
    T: {
      mass: 1060,
      inertia: 1220, // light and short: it changes direction instantly
      a: 1.17,
      b: 1.23, // 2.4 m wheelbase, 51 / 49
      cgH: 0.45,
      halfL: 2.08,
      halfW: 0.89,
      wheelR: 0.31,
      mu: 1.06,
      gripF: 0.95,
      gripR: 1.1, // (a looser rear than most: lift or flick it and the tail comes round)
      steerMax: 0.84, // angle kit: ~48° of lock in slow corners...
      steerRate: 5.4, // quick rack: fast hands
      steerFade: 7, // ...that fades quickly with speed (calm at speed in grip; the slide lock takes over)
      lockMax: 1.02,
      slideLock: 0.16,
      angle: 1.0,
      idle: 1050,
      redline: 9200,
      shiftUp: 8900,
      shiftDown: 5600, // (keeps it on the boil: peaky engine)
      shiftTime: 0.11,
      gears: [3.2, 2.3, 1.78, 1.43, 1.18, 1.0],
      final: 4.45,
      torque: [[1000, 150], [3000, 188], [5500, 240], [7800, 276], [9200, 240]],
      brake: 1.1,
      drag: 0.5,
      roll: 13,
      maxYaw: 6.5,
    },
  }),
  riot: car({
    name: 'Riot',
    cls: 'drift',
    drive: 'Rear-wheel drive · supercharged V8 · 5-speed',
    blurb: 'A long, wide muscle car built for huge smoky slides. Tons of low-down torque and a giant angle kit: it lights the rear tyres in any gear and holds crazy angles, but it is slow to swing from side to side.',
    rate: { grip: 3, drift: 5 },
    cam: { dist: 7.0, height: 2.35 },
    sound: { cyl: 4, tone: 0.72, turbo: 0.4 },
    T: {
      mass: 1540,
      inertia: 2450, // long and heavy: slides are lazy, steady and LONG
      a: 1.42,
      b: 1.48, // 2.9 m wheelbase, front-engined
      cgH: 0.5,
      halfL: 2.44,
      halfW: 1.0,
      wheelR: 0.35,
      mu: 1.1,
      gripF: 0.98,
      gripR: 1.18, // (fat rear tyres, but the V8 overpowers them anywhere)
      steerMax: 0.8,
      steerRate: 4.3,
      steerFade: 7,
      lockMax: 1.05, // a huge angle kit: ~60° of lock
      slideLock: 0.2,
      angle: 1.1,
      idle: 750,
      redline: 6800,
      shiftUp: 6300,
      shiftDown: 3000,
      shiftTime: 0.2,
      gears: [2.95, 1.95, 1.42, 1.12, 0.9],
      final: 3.55,
      torque: [[750, 470], [2000, 700], [3500, 780], [5000, 730], [6800, 580]],
      brake: 1.1,
      drag: 0.62,
      roll: 18,
      maxYaw: 4.5,
    },
  }),
  ute: car({
    name: 'Jingle Ute',
    cls: 'fun',
    drive: 'Rear-wheel drive · V8 · 6-speed · tree in the back',
    blurb: 'A V8 ute decked out for Christmas: fairy lights, a tree and presents in the tray, antlers on the doors and a glowing red nose. Long and soft with a light tail, so it swings into big lazy slides. Honk (H) for a jingle!',
    rate: { grip: 3, drift: 5 },
    cam: { dist: 7.2, height: 2.6 },
    sound: { cyl: 4, tone: 0.8, turbo: 0, horn: 'jingle' },
    T: {
      mass: 1780,
      inertia: 2600,
      a: 1.4,
      b: 1.6, // 3 m wheelbase; the engine up front and not much over the back wheels
      cgH: 0.56,
      halfL: 2.52,
      halfW: 0.96,
      wheelR: 0.34,
      mu: 1.04,
      gripF: 0.98,
      gripR: 1.1, // (a light tray = a lively tail)
      steerMax: 0.66,
      steerRate: 3.7,
      idle: 700,
      redline: 6200,
      shiftUp: 5800,
      shiftDown: 2600,
      shiftTime: 0.2,
      gears: [3.2, 2.1, 1.5, 1.15, 0.9, 0.72],
      final: 3.6,
      torque: [[700, 495], [2000, 640], [3800, 695], [5000, 640], [6200, 530]],
      brake: 1.0,
      drag: 0.7,
      roll: 20,
      maxYaw: 4.5,
    },
  }),
  tung: car({
    name: 'Tung Tung Sahur',
    cls: 'fun',
    drive: 'Rear-wheel drive · one-cylinder thumper · 5-speed · solid wood',
    blurb: 'A wooden log with a face and a baseball bat, riding backwards on a little plank cart so it can keep its eyes on you. Featherlight and tall: it leans hard, spins on the spot and bounces about. Honk (H) and it knocks: tung tung tung!',
    rate: { grip: 2, drift: 4 },
    cam: { dist: 6.6, height: 2.75 },
    sound: { cyl: 0.5, tone: 0.65, turbo: 0, horn: 'tung' },
    T: {
      mass: 860,
      inertia: 1080,
      a: 1.08,
      b: 1.12, // a short 2.2 m cart
      cgH: 0.5, // (a tall log on top: lots of lean)
      halfL: 1.85,
      halfW: 0.88,
      wheelR: 0.33,
      mu: 1.0,
      gripF: 0.95,
      gripR: 1.14,
      steerMax: 0.7,
      steerRate: 4.6,
      steerFade: 8,
      idle: 900,
      redline: 7000,
      shiftUp: 6600,
      shiftDown: 3400,
      shiftTime: 0.16,
      gears: [3.3, 2.2, 1.6, 1.22, 0.98],
      final: 4.0,
      torque: [[900, 200], [2500, 265], [4500, 325], [6000, 325], [7000, 265]],
      brake: 1.0,
      drag: 0.54,
      roll: 22,
      maxYaw: 6,
    },
  }),
  hornet: car({
    name: 'Hornet',
    cls: 'jet',
    drive: 'Twin turbojets · no gears',
    blurb: 'A light buggy with two jet engines strapped on. The jets push the body, not the wheels: no wheelspin, ever. Snappy spool, nimble chassis.',
    rate: { grip: 3, drift: 4 },
    cam: { dist: 6.8, height: 2.3 },
    sound: { jet: 1.3 },
    T: {
      mass: 1100,
      inertia: 1350,
      a: 1.2,
      b: 1.26,
      cgH: 0.45,
      halfL: 2.2,
      halfW: 1.0,
      wheelR: 0.34,
      mu: 1.1,
      gripF: 0.97,
      gripR: 1.1,
      steerHigh: 0.07,
      steerFade: 13,
      steerRate: 3.8,
      idle: 2000,
      redline: 9000,
      gears: [1],
      final: 1,
      reverse: 1,
      torque: [[0, 0]],
      jet: 8200,
      burner: 5200,
      spoolUp: 2.6,
      spoolDown: 3,
      creep: 3500,
      brake: 1.15,
      drag: 0.82,
      down: 0.45,
      maxSpeed: 130,
    },
  }),
  comet: car({
    name: 'Comet',
    cls: 'jet',
    drive: 'One huge turbojet + afterburner',
    blurb: 'A land-speed rocket for the street. The turbine takes a moment to wake up, then it just keeps pulling: well past 400 km/h.',
    rate: { grip: 3, drift: 2 },
    cam: { dist: 8.4, height: 2.6 },
    sound: { jet: 0.8 },
    T: {
      mass: 1650,
      inertia: 2900,
      a: 1.9,
      b: 1.7,
      cgH: 0.4,
      halfL: 3.1,
      halfW: 1.0,
      wheelR: 0.36,
      mu: 1.14,
      gripF: 0.96,
      gripR: 1.1,
      steerMax: 0.55,
      steerHigh: 0.05,
      steerFade: 14,
      steerRate: 3.2,
      idle: 2000,
      redline: 9000,
      gears: [1],
      final: 1,
      reverse: 1,
      torque: [[0, 0]],
      jet: 12000,
      burner: 7000,
      spoolUp: 1.4,
      spoolDown: 2,
      creep: 4500,
      brake: 1.15,
      drag: 0.9,
      down: 1.0,
      downBal: 0.45,
      maxSpeed: 145,
    },
  }),
};
// can this vehicle hold a drift on the throttle for real (no assists)? Rear-wheel drive with the power
// to spin its tyres: not a front / all-wheel drive, a jet (thrust doesn't spin the wheels) or a heavy truck
export const powerDrift = (T) => !T.jet && T.split < 0.2 && T.mass < 4000;
export const CAR_LIST = Object.entries(CARS).map(([id, c]) => ({ id, ...c }));
export const DEFAULT_CAR = 'aurora';
export const carSpec = (id) => CARS[id] || CARS[DEFAULT_CAR];
// a vehicle's physics numbers with your garage tune on top (tune.js; no tune = its own T)
export const carT = (id, picks) => tuneT(carSpec(id).T, picks);

// measured numbers for the garage: 0–100 km/h, top speed, 100–0 braking (straight line, open ground)
// wet = how wet the road is (0 dry … 1 soaked; no puddles in the way, so it's the road itself)
const measured = {};
export function measureCar(id, wet = 0, picks = null) {
  const key = `${id}:${wet}:${tuneKey(picks)}`;
  if (measured[key]) return measured[key];
  const T = carT(id, picks);
  const c = createCar('arcade', T);
  c.surf = { wet, pud: [0, 0, 0, 0] };
  placeCar(c, 0, 0, 0);
  const dt = 1 / 120;
  let t = 0;
  let t100 = 0;
  let last = 0;
  // full throttle until it stops gaining speed
  while (t < 90) {
    stepCar(c, { throttle: 1 }, dt);
    t += dt;
    if (!t100 && c.speed > 100 / 3.6) t100 = t;
    if (t % 2 < dt) {
      if (t > 6 && c.speed - last < 0.02) break;
      last = c.speed;
    }
  }
  const top = c.speed * 3.6;
  placeCar(c, 0, 0, 0);
  c.vz = c.speed = c.u = 100 / 3.6;
  while (c.speed > 0.2) stepCar(c, { brake: 1 }, dt);
  return (measured[key] = { t100, top, brake: c.z });
}
