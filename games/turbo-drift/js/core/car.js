// =============================================================
//  CAR PHYSICS — the heart of Turbo Drift (no DOM, runs in Node)
// =============================================================
//  A flat-ground car with a front and a rear axle ("bicycle model"):
//   • weight shifts to the front when you brake, to the back when you
//     accelerate (that's what makes a car "rotate" into a corner)
//   • each axle's tyres have a grip curve: grip rises with slip, peaks
//     (~7°), then falls off. Past the peak the tyres SLIDE: a drift.
//   • the rear tyres share their grip between pushing and turning
//     (a "friction circle"): flooring it in a corner breaks the rear
//     loose = power oversteer. The handbrake locks them = instant slide.
//   • an engine with a torque curve and an automatic gearbox (rpm also
//     drives the engine sound)
//  HANDLING presets: "arcade" adds invisible help on top (holds the angle,
//  carves the line, keeps the speed); "sim" is the same physics, help off.
//
//  Directions: x = east, z = south, y = up. The car's heading h: its nose
//  points along (sin h, cos h). A bigger h = turned LEFT.
//  "right" of the car = (-cos h, sin h).
//  Input: { throttle 0..1, brake 0..1, steer -1 (left) .. +1 (right), handbrake }
// =============================================================

import { ROAD } from './surface.js';

export const TUNING = {
  mass: 1250, // kg
  inertia: 1750, // kg·m² (how lazily it turns)
  a: 1.22, // m from the middle (centre of mass) to the front axle
  b: 1.38, // ...to the rear axle
  cgH: 0.48, // m: how high the centre of mass is (weight shift)
  halfL: 2.2, // the body: 4.4 m long
  halfW: 0.93, // ...1.86 m wide
  wheelR: 0.33,
  g: 9.81,
  // tyres
  mu: 1.08, // peak grip (× the load on the tyre)
  loadK: 0.2, // load sensitivity: grip per kilo × (load / normal load)^-loadK
  gripF: 0.94, // front tyres a little less grippy than the rear: the car is steady in normal turns
  gripR: 1.08, //   (drifts start from the handbrake, a lift or flooring it)
  peakSlip: 0.12, // rad (~7°): most grip here
  slideGrip: 0.8, // grip left when fully sliding (× peak)
  slideRamp: 0.45, // rad past the peak until it's all the way down to slideGrip
  // steering
  steerMax: 0.6, // rad (~34°) at low speed
  steerHigh: 0.1, // rad, at high speed (in grip)
  steerFade: 12, // m/s: the speed where the steering is halfway between the two
  steerRate: 3.4, // rad/s: how fast the front wheels turn
  lockMax: 0.95, // rad: the most the front wheels can ever turn (a drift car's angle kit goes further)
  slideLock: 0, // rad of extra lock while sliding, on top of the handling's driftSteer (drift cars)
  angle: 1, // × the extra angle the arcade hold gives for steering into a slide, and the most it allows (drift cars go deeper)
  // engine + gears
  idle: 950,
  redline: 7800,
  shiftUp: 7200,
  shiftDown: 3400,
  shiftTime: 0.18, // s with no drive while changing gear
  gears: [3.3, 2.25, 1.68, 1.3, 1.04, 0.84],
  final: 3.8,
  reverse: 3.1,
  eff: 0.86,
  torque: [[800, 250], [2500, 360], [4500, 430], [6200, 410], [7800, 330]], // [rpm, N·m]
  // brakes and resistance
  brake: 1.05, // × g at full brake
  brakeFront: 0.72, // share of the braking on the front
  abs: 0.95, // ABS: the front brakes up to this share of what its tyres can take (no lock-ups)...
  brakeCircle: 1, // how much braking eats the front's sideways grip (1 = a full friction circle)
  absRear: 0.62, // ...the rear only this much (brake balance: it keeps grip to stay straight, so braking in a turn pushes wide instead of spinning)
  handbrake: 0.6, // × the rear grip: how hard the locked rear wheels drag
  hbGrip: 0.38, // rear sideways grip while the handbrake is on
  drag: 0.64, // air: F = drag · v²
  roll: 16, // rolling: F = roll · v
  brakeBoost: 0.6, // × g of extra stopping on top of the tyres (game brakes: full stops come quickly, the tyres still decide grip)
  pull: 1, // top-end pull: on the gas above 40-60 % of the top speed, this share of the air drag is cancelled until close to it,
  //          so the last 50 km/h come quickly (the top speed itself stays the same: it fades out by 99 % of it)
  pullFloor: 0.3, // ...and in gear on full gas the car always gains at least this × g until then
  maxSpeed: 90, // m/s safety cap (never reached by driving)
  maxYaw: 5, // rad/s safety cap
  // drivetrain + extras (the other vehicles in js/core/cars.js set these)
  split: 0, // share of the engine's push sent to the FRONT wheels (0 = rear-wheel drive, 1 = front, ~0.4 = all-wheel)
  vector: 0, // active all-wheel drive: up to this much of the front's share moves to the rear while the fronts are turning hard (no plough)
  down: 0, // downforce: the wings press the car down by down · v² newtons (more grip the faster you go)
  downBal: 0.45, // ...this share of it on the front axle
  jet: 0, // N of jet thrust at full spool (0 = no jet engine)
  burner: 0, // N more from the afterburner (full throttle once the turbine is spooled up)
  spoolUp: 1.5, // 1/s: how fast the turbine spools up...
  spoolDown: 2.5, // ...and down
  creep: 0, // N: a jet car's small electric motor (for reversing and parking)
};

// how the car is helped — every number explained. "Arcade" doesn't have to be
// real, it has to FEEL real: weight, grip that bites, slides that carve round
// the corner, and nothing ever snaps. "Sim" is the plain physics.
export const HANDLING = {
  arcade: {
    // tyres
    slideGrip: 0.9, // grip left when fully sliding (× peak; TUNING.slideGrip is the plain value)
    frontBite: 1.18, // front tyres grip this much more while drifting: the nose pulls the car round
    powerSlide: 0.85, // how much throttle eats the rear's sideways grip (1 = real friction circle)
    // steering
    countersteer: 0.75, // the front wheels point this much along the slide by themselves (0 = none)
    selfAlign: false, // true = only when you let go of the steering (like a real car's caster)
    driftSteer: 0.5, // rad of extra steering lock while sliding (to hold big angles)
    counterCap: 0.2, // rad: the most your own countersteer adds on top of the automatic one
    slideSteerRate: 0.3, // the wheels turn this much faster while sliding (+30%)
    hbRelease: 3, // 1/s: how fast the rear wheels spin back up after the handbrake (smooth catch)
    flowFade: 1.6, // 1/s: how long a drift "remembers" itself through a side switch (~0.6 s)
    // safety
    maxAngle: 1.0, // rad (~57°): past this the car is gently turned back (no easy spin-outs)
    angleSpring: 26, // 1/s²: how hard (grows from 0.15 rad before maxAngle, plus damping)
    lowSpeedSpin: 0.5, // helps the car swing round in slow handbrake turns
    // drift hold: once sliding, the car steers its angle toward one picked by your pedals + steering
    //   angle = holdThrottle × throttle (past 20%) + holdSteer × steering into the turn (− = steering out)
    hold: 1, // strength (0 = off)
    holdThrottle: 0.62, // rad at full throttle
    holdSteer: 0.38, // rad from full steering into (or out of) the turn
    holdEase: 4, // 1/s: how quickly that angle follows your hands (keys are on/off; this makes them feel analog)
    holdKp: 7, // how hard it pulls toward that angle (1/s²)
    holdKd: 4.6, // ...and how much it calms the swing (1/s; ~critically damped = no wobble)
    holdKi: 6, // ...and a slow nudge so it settles ON the angle, not short of it
    // line: the slide CURVES round the corner, and steering bends it tighter / wider
    line: 1, // strength (0 = off)
    lineBase: 0.86, // g of turning the slide aims for with the wheel straight
    lineSteer: 0.3, // g more (steering into the turn) or less (steering out)
    lineMax: 0.32, // g: the most help it ever adds
    // speed: drifts keep their speed, but flooring it mid-slide doesn't launch you
    keep: 1, // strength (0 = off)
    keepLo: -0.8, // m/s²: a gas-on drift loses speed no faster than this...
    keepLift: 2.6, // ...plus this much more off the gas (lifting slows you down)
    keepHi: 1.2, // m/s²: ...and gains no faster than this at full gas
    keepPush: 4, // m/s²: the most push it adds to make up for tyre scrub
  },
  sim: {
    // the plain physics: no hidden hands. Throttle steers the angle, YOU catch the slide.
    slideGrip: 0.82,
    frontBite: 1,
    powerSlide: 1,
    countersteer: 0.75, // caster: let go of the wheel and it turns into the slide by itself...
    selfAlign: true, // ...but only when you let go (hold a key and the wheels go where you point them)
    driftSteer: 0.32, // a drift car's extra steering lock
    counterCap: null,
    slideSteerRate: 1, // quick hands when it's sliding
    hbRelease: 6,
    maxAngle: 9,
    angleSpring: 0,
    lowSpeedSpin: 0,
    hold: 0,
    line: 0,
    keep: 0,
    score: 1.25, // drift points × this (no help = harder = worth more)
  },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// T = the vehicle's tuning (TUNING = the Aurora GT; others come from CARS in cars.js)
export function createCar(handling = 'arcade', T = TUNING) {
  return {
    T,
    x: 0,
    z: 0,
    h: 0,
    vx: 0,
    vz: 0,
    w: 0, // yaw rate (rad/s, + = turning left)
    steer: 0, // front wheel angle (rad, + = left)
    gear: 0, // 0..5 forward gears
    rev: false, // in reverse
    revT: 0,
    rpm: T.idle,
    shiftT: 0,
    ax: 0, // filtered forward / sideways acceleration (m/s², for weight shift + body roll)
    ay: 0,
    // read-outs
    speed: 0, // m/s
    u: 0, // forward speed
    betaPrev: 0,
    beta: 0, // slip angle: how far the travel direction is from where the nose points (rad, + = sliding to the right)
    drifting: false,
    slipF: 0, // how fast the front / rear tyres slide sideways (m/s): smoke + screech
    slipR: 0,
    spin: 0, // 0..1 rear wheelspin
    lock: 0, // 0..1 rear lock (handbrake)
    throttle: 0,
    brake: 0,
    hb: false,
    wheelF: 0, // wheel spin angles (render)
    wheelR: 0,
    handling,
    H: HANDLING[handling] || HANDLING.arcade,
    thr: 0, // eased throttle (keys are on/off, a pedal isn't)
    hbK: 0, // eased handbrake (the rear wheels lock fast and spin back up a little slower)
    want: 0, // eased drift angle the arcade hold aims for
    holdI: 0,
    flow: 0, // 1 while drifting, fades after: carries a drift through a side switch
    dBeta: 0, // filtered rate of change of the slip angle
    spool: 0, // jet: 0..1 how spun-up the turbine is
    burn: 0, // jet: 0..1 afterburner
    // contacts this step (collide.js fills these)
    scrape: 0,
    impact: 0,
  };
}

function torqueAt(T, rpm) {
  const tq = T.torque;
  if (rpm <= tq[0][0]) return tq[0][1];
  for (let i = 1; i < tq.length; i++) {
    if (rpm <= tq[i][0]) {
      const k = (rpm - tq[i - 1][0]) / (tq[i][0] - tq[i - 1][0]);
      return tq[i - 1][1] + (tq[i][1] - tq[i - 1][1]) * k;
    }
  }
  return tq[tq.length - 1][1] * Math.max(0, 1 - (rpm - T.redline) / 600);
}

// tyre grip curve: 0..1 of the peak for a slip angle (signed result).
// Smooth everywhere (no corners): rises, rounds over the peak, eases down to `sg` when fully sliding.
function grip(T, alpha, sg) {
  const a = Math.abs(alpha);
  let s;
  if (a < T.peakSlip) {
    const k = a / T.peakSlip;
    s = k * (2 - k);
  } else {
    const x = Math.min(1, (a - T.peakSlip) / T.slideRamp);
    s = 1 - (1 - sg) * x * x * (3 - 2 * x);
  }
  return alpha < 0 ? -s : s;
}
const sstep = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

// one physics step (dt ≈ 1/120 s)
export function stepCar(c, inp, dt) {
  const H = c.H;
  const T = c.T;
  const L = T.a + T.b;
  const sh = Math.sin(c.h);
  const ch = Math.cos(c.h);
  // forward (fx, fz), right (rx, rz)
  const fx = sh;
  const fz = ch;
  const rx = -ch;
  const rz = sh;
  let u = c.vx * fx + c.vz * fz;
  let lat = c.vx * rx + c.vz * rz;
  const speed = Math.hypot(c.vx, c.vz);

  // ---- pedals (with reverse: hold brake when stopped) ----
  let throttle = clamp(inp.throttle || 0, 0, 1);
  let brake = clamp(inp.brake || 0, 0, 1);
  if (!c.rev && u < 0.6 && brake > 0.3 && throttle < 0.1) {
    c.revT += dt;
    if (c.revT > 0.25) c.rev = true;
  } else if (!c.rev) c.revT = 0;
  if (c.rev && (throttle > 0.1 || u > 1)) {
    if (u > -0.6) c.rev = false;
  }
  if (c.rev) {
    // in reverse the pedals swap: brake = backwards
    const t = throttle;
    throttle = brake;
    brake = t;
  }
  const hb = !!inp.handbrake;
  c.throttle = throttle;
  c.brake = brake;
  c.hb = hb;
  // pedals ease in (0 → 1 in ~0.2 s) and out a bit faster: a key press feels like a foot
  c.thr += clamp(throttle - c.thr, -dt * 8, dt * 5);
  throttle = c.thr;
  c.hbK += clamp((hb ? 1 : 0) - c.hbK, -dt * H.hbRelease, dt * 14);
  const hbk = c.hbK;

  // ---- slip angle of the whole car ----
  const beta = Math.abs(u) > 1 || Math.abs(lat) > 1 ? Math.atan2(lat, Math.abs(u) + 0.01) : 0;
  // drift weight 0..1: fades in smoothly with the slip angle and speed (no on/off steps anywhere)
  const D = sstep((Math.abs(beta) - 0.12) / 0.2) * clamp((u - 4) / 4, 0, 1);

  // ---- steering: speed-sensitive lock + (arcade) countersteer help ----
  const steerIn = clamp(inp.steer || 0, -1, 1);
  const fade = T.steerFade / (T.steerFade + Math.max(0, u));
  let lock = T.steerHigh + (T.steerMax - T.steerHigh) * fade;
  const slideK = clamp((Math.abs(beta) - 0.08) / 0.25, 0, 1) * (u > 2 ? 1 : 0);
  lock += (H.driftSteer + T.slideLock) * slideK;
  let target = -steerIn * Math.min(lock, T.lockMax);
  if (u > 2) {
    const auto = -beta * H.countersteer * slideK * (H.selfAlign ? 1 - Math.abs(steerIn) : 1);
    target += auto;
    // arcade: steering the same way as the auto-countersteer only adds a little on top of it
    // (a tap trims the angle instead of yanking the wheels to full lock)
    if (H.counterCap != null && auto * target > 0 && Math.abs(target) > Math.abs(auto) + H.counterCap) target = Math.sign(target) * (Math.abs(auto) + H.counterCap);
  }
  target = clamp(target, -T.lockMax, T.lockMax);
  const ds = T.steerRate * dt * (1 + slideK * H.slideSteerRate);
  c.steer += clamp(target - c.steer, -ds, ds);
  const d = c.steer;
  const cd = Math.cos(d);
  const sd = Math.sin(d);

  // ---- loads (weight shift front/back) ----
  const mg = T.mass * T.g;
  const shift = (T.cgH / L) * T.mass * c.ax;
  // (downforce: the wings press the tyres down harder the faster you go)
  const dn = T.down ? T.down * u * u : 0;
  const FzF = clamp((mg * T.b) / L - shift + dn * T.downBal, 0.25 * mg * 0.5, mg + dn);
  const FzR = clamp((mg * T.a) / L + shift + dn * (1 - T.downBal), 0.25 * mg * 0.5, mg + dn);
  // (load sensitivity: a tyre pressed down harder grips a little less per kilo, so the weight
  //  shift of braking never takes all the rear's grip away: the car pushes wide instead of spinning)
  let muF = T.mu * Math.pow(FzF / ((mg * T.b) / L), -T.loadK);
  let muR = T.mu * Math.pow(FzR / ((mg * T.a) / L), -T.loadK);
  // ---- the road: wet tarmac grips less, a puddle less again, and at speed the tyres float on it ----
  // (c.surf from sim.js: wetness 0..1 + how deep each wheel is in water; dry = nothing changes)
  const surf = c.surf;
  const wet = surf ? surf.wet : 0;
  let sgF = H.slideGrip ?? T.slideGrip;
  let sgR = sgF;
  let roadK = 1; // the road's grip (× dry) without puddles: the arcade line aims for what the tyres can do
  let kF = 1; // ...and with them, per axle
  let kR = 1;
  if (wet > 0) {
    const P = surf.pud;
    const aqua = sstep((Math.abs(u) - ROAD.aquaFrom) / (ROAD.aquaTo - ROAD.aquaFrom));
    const water = (p) => 1 - p * wet * (1 - ROAD.puddle * (1 - aqua * (1 - ROAD.aquaGrip)));
    roadK = 1 - (1 - ROAD.wetMu) * wet;
    // (each axle feels its own puddle, softened by the whole car's: a rear tyre clipping a puddle
    //  makes the tail light and twitchy, it doesn't snap it round)
    const all = (P[0] + P[1] + P[2] + P[3]) / 4;
    kF = roadK * water(0.6 * ((P[0] + P[1]) / 2) + 0.4 * all);
    kR = roadK * water(0.6 * ((P[2] + P[3]) / 2) + 0.4 * all);
    muF *= kF;
    muR *= kR;
    const sl = 1 - (1 - ROAD.wetSlide) * wet;
    sgF *= sl;
    sgR *= sl;
  }

  // ---- engine / gearbox ----
  const ratio = c.rev ? T.reverse : T.gears[c.gear];
  const wheelRpm = (Math.abs(u) / T.wheelR) * ratio * T.final * (60 / (2 * Math.PI));
  if (c.shiftT > 0) c.shiftT -= dt;
  else if (!c.rev) {
    // (sideways = hold the gear like a real drifter, unless it's on the rev limiter)
    const holdGear = Math.abs(beta) > 0.2 && u > 3 && wheelRpm < T.redline;
    if (wheelRpm > T.shiftUp && c.gear < T.gears.length - 1 && c.spin < 0.35 && !holdGear) {
      c.gear++;
      c.shiftT = T.shiftTime;
    } else if (wheelRpm < T.shiftDown && c.gear > 0) {
      c.gear--;
      c.shiftT = T.shiftTime * 0.6;
    }
  }
  const engRpm = Math.max(T.idle, wheelRpm);
  let drive;
  let thrust = 0;
  if (T.jet) {
    // jet: the turbine spools up and down (lag!), the afterburner lights at full throttle once it's spun up.
    // The thrust pushes the BODY along the nose, not through the tyres; only a small motor turns the wheels to reverse.
    c.spool += clamp((c.rev ? 0 : throttle) - c.spool, -dt * T.spoolDown, dt * T.spoolUp);
    c.burn += ((!c.rev && throttle > 0.9 && c.spool > 0.85 ? 1 : 0) - c.burn) * Math.min(1, dt * 5);
    thrust = T.jet * Math.pow(c.spool, 1.3) + T.burner * c.burn;
    drive = c.rev ? throttle * T.creep : 0;
  } else drive = c.shiftT > 0 ? 0 : throttle * torqueAt(T, Math.min(engRpm, T.redline + 300)) * ratio * T.final * T.eff / T.wheelR;
  // arcade in the wet: a soft traction control trims the push to what the wet tyres can take, so flooring
  // it down a rainy straight doesn't spin you (it lets go once you're drifting). Sim: no help, feather it yourself
  //  (mid-drift, and while a drift's memory carries a swing through straight, it lets go while you're
  //  really on the gas; easing off still straightens you up)
  const tc = roadK < 1 && H.hold ? H.hold * (1 - Math.max(D, c.flow) * clamp((throttle - 0.35) / 0.4, 0, 1)) : 0;
  const driveF = c.rev ? -drive : drive; // along the car's forward axis
  // front tyre frame (needed here: active AWD moves the push rearward while the fronts are cornering)
  const latF = lat - c.w * T.a;
  const uw = u * cd - latF * sd;
  const lw = u * sd + latF * cd;
  const alphaF = Math.atan2(lw, Math.max(Math.abs(uw), 1.2));
  const split = T.vector ? T.split * (1 - T.vector * clamp(Math.abs(alphaF) / T.peakSlip, 0, 1)) : T.split;

  // ---- rear axle: drive / handbrake + friction circle ----
  const capR = muR * T.gripR * FzR;
  let FxR = driveF * (1 - split) * (1 - (1 - kR) * tc);
  let spin = 0;
  if (Math.abs(FxR) > capR) {
    spin = clamp((Math.abs(FxR) - capR) / capR, 0, 1);
    FxR = Math.sign(FxR) * capR * 0.92; // spinning tyres push a bit less
  }
  // front axle: its share of the drive (front- / all-wheel drive), then the brakes, with ABS on each axle
  const brakeF = brake * T.brake * mg;
  const sgnU = Math.abs(u) > 0.05 ? Math.sign(u) : 0;
  const fcF = muF * T.gripF * FzF;
  let FxF = driveF * split * (1 - (1 - kF) * tc);
  if (Math.abs(FxF) > fcF) {
    spin = Math.max(spin, clamp((Math.abs(FxF) - fcF) / fcF, 0, 1));
    FxF = Math.sign(FxF) * fcF * 0.92;
  }
  FxF += -sgnU * Math.min(brakeF * T.brakeFront, fcF * T.abs);
  FxR += -sgnU * Math.min(brakeF * (1 - T.brakeFront), capR * T.absRear);
  if (hbk > 0) {
    // locked: drag only, no drive (blended so the wheels grab and let go smoothly)
    FxR = FxR * (1 - hbk) - sgnU * capR * T.handbrake * hbk;
    spin *= 1 - hbk;
  }
  c.spin += (spin - c.spin) * Math.min(1, dt * 10);
  c.lock = hbk > 0.5 && Math.abs(u) > 1 ? 1 : 0;

  // ---- sideways tyre forces ----
  // (braking hard uses some of the front's grip too: you can still steer, a bit less sharply)
  const usedF = Math.min(0.98, Math.abs(FxF) / Math.max(1, fcF));
  let FyF = -muF * T.gripF * FzF * grip(T, alphaF, sgF) * (1 + ((H.frontBite ?? 1) - 1) * D) * Math.sqrt(1 - T.brakeCircle * usedF * usedF); // along the WHEEL's right
  const latR = lat + c.w * T.b;
  const alphaR = Math.atan2(latR, Math.max(Math.abs(u), 1.2));
  let gR = muR * T.gripR * FzR * (1 - (1 - T.hbGrip) * hbk);
  // friction circle: what's left over after pushing / braking
  let used = Math.min(0.98, Math.abs(FxR) / Math.max(1, capR));
  // (drift assist: on a front-drive / all-wheel / jet car the gas still loosens the tail mid-drift, as it
  //  would on a rear-drive one, so every vehicle holds a slide on the gas. Sim: no assist, real physics)
  const notRear = T.jet ? 1 : split;
  //  (it follows the drift's memory, c.flow, so a lift or a countersteer tap doesn't end the slide at once)
  if (H.hold && notRear) {
    // (swinging through a side switch it stays loose, so the tail carries on into the new drift like a rear-drive car's)
    const swingNow = c.flow * sstep((Math.abs(c.w) - 0.25) / 0.5);
    used = Math.max(used, Math.min(0.98, H.hold * Math.max(D, c.flow * 0.85, swingNow) * clamp((throttle - 0.1) / 0.7, 0, 1)));
  }
  gR *= Math.sqrt(Math.max(0.04, 1 - H.powerSlide * used * used));
  let FyR = -gR * grip(T, alphaR, sgR);
  // (never more than what would stop the sideways slide this step: no jitter when slow)
  const mF = (T.mass * T.b) / L;
  const mR = (T.mass * T.a) / L;
  const capFy = (mF * Math.abs(lw)) / dt;
  const capRy = (mR * Math.abs(latR)) / dt;
  FyF = clamp(FyF, -capFy, capFy);
  FyR = clamp(FyR, -capRy, capRy);
  FxF = clamp(FxF, -fcF, fcF);

  // ---- total force (car frame) + turning ----
  // front wheel forces turned by the steering: wheel forward = (cd, -sd)·(f, right), wheel right = (sd, cd)
  let Fx = FxR + FxF * cd + FyF * sd;
  let Fy = FyR - FxF * sd + FyF * cd;
  let torque = -T.a * (FyF * cd - FxF * sd) + T.b * FyR;

  // resistance (never flips the direction of travel) + jet thrust
  const res = T.drag * u * Math.abs(u) + T.roll * u;
  Fx += thrust - res;
  // game brakes: extra stopping force along the car (fades in the last 2 m/s, so it stops softly)
  if (brake > 0 && T.brakeBoost) Fx -= sgnU * brake * T.brakeBoost * T.g * T.mass * clamp(Math.abs(u) / 2, 0, 1);
  // top-end pull: real air drag makes the last 50 km/h take ages; cancel it (and keep a minimum push)
  // on the gas until close to the car's own top speed, which stays where it was
  if (T.pull && throttle > 0.05 && u > 3 && !c.rev) {
    const vt = topSpeed(T);
    // (fades out over the last few km/h before 99 % of the top speed; all of it only above 40 % of it,
    //  so launches stay as they were)
    const f = clamp((0.99 * vt - u) / Math.min(0.04 * vt, 2.5), 0, 1) * clamp((u / vt - 0.4) / 0.2, 0, 1) * throttle * (1 - D) * (1 - hbk);
    if (f > 0) {
      let add = T.pull * T.drag * u * u * f;
      if (c.shiftT <= 0) add = Math.max(add, T.pullFloor * T.g * T.mass * f - Fx);
      Fx += add;
    }
  }
  // puddles: water drags at each wheel in it; more water on one side = the car pulls that way
  if (wet > 0) {
    const P = surf.pud;
    // (grows with speed until the tyre rides up on the water, then stays about the same)
    const k = ROAD.splash * wet * (T.mass / 4) * u * Math.min(Math.abs(u), ROAD.aquaTo);
    Fx -= k * (P[0] + P[1] + P[2] + P[3]);
    torque += k * (P[0] + P[2] - P[1] - P[3]) * (T.halfW - 0.16);
  }

  // ---- handling help (arcade; sim has it all switched off) ----
  // flow: a drift remembers itself for a moment, so a side-to-side swing passes THROUGH straight
  // (following the way the car is rotating) instead of catching grip in the middle
  c.flow = D > 0.6 ? 1 : Math.max(0, c.flow - dt * (H.flowFade || 9));
  const swing = c.flow * sstep((Math.abs(c.w) - 0.25) / 0.5) * clamp((u - 4) / 4, 0, 1);
  const Dh = Math.max(D, swing);
  const sgB = Math.abs(beta) > 0.1 || swing < 0.01 ? (beta < 0 ? -1 : 1) : c.w < 0 ? -1 : 1; // drift side: + = drifting left
  const into = clamp(-steerIn * sgB, -1, 1); // + = steering into the turn
  // steering hard against the drift = "swing me to the other side": the hold lets go
  const trans = H.flowFade ? sstep((-into - 0.6) / 0.35) * (c.w * sgB < 0.3 ? 1 : 0.5) : 0;
  c.dBeta += ((beta - c.betaPrev) / dt - c.dBeta) * Math.min(1, dt * 40);
  c.betaPrev = beta;
  const dBeta = clamp(c.dBeta, -4, 4);
  if (Dh > 0 && speed > 1) {
    // the travel direction (car frame) and the side of the path the corner is on
    const ef = u / speed;
    const er = lat / speed;
    const nf = sgB * er; // inside of the curve = left of the travel direction for a left drift
    const nr = -sgB * ef;
    // line: the slide carves round the corner; steering bends it tighter / wider
    if (H.line) {
      const aPath = (Fx * nf + Fy * nr) / T.mass;
      const aWant = T.g * (H.lineBase + H.lineSteer * into) * roadK; // (wet: a wider line)
      const help = clamp(aWant - aPath, -0.1 * T.g, H.lineMax * T.g) * Dh * H.line * (1 - 0.4 * hbk) * (1 - trans);
      Fx += help * T.mass * nf;
      Fy += help * T.mass * nr;
    }
    // keep: speed through a drift stays about the same (scrub made up, launches tamed)
    if (H.keep) {
      const aV = (Fx * ef + Fy * er) / T.mass;
      const lo = H.keepLo - H.keepLift * (1 - throttle);
      const hi = H.keepHi * throttle;
      // (making up for scrub carries through a side switch; the cap on gaining speed only while really sideways,
      //  so you still fire out of a drift when you straighten up)
      let fix = 0;
      if (aV < lo) fix = Math.min(lo - aV, H.keepPush * throttle) * Dh;
      else if (aV > hi) fix = (hi - aV) * D * sstep((Math.abs(beta) - 0.12) / 0.18);
      fix *= H.keep * (1 - hbk);
      Fx += fix * T.mass * ef;
      Fy += fix * T.mass * er;
    }
  }
  if (u > 1 && H.angleSpring) {
    // past maxAngle the car is eased back (soft: grows from 0.15 rad before it, damped)
    const o = Math.abs(beta) - (H.maxAngle * T.angle - 0.15);
    if (o > 0) torque -= sgB * T.inertia * (H.angleSpring * o + 4 * Math.max(0, sgB * dBeta)) * Math.min(1, o / 0.15);
  }
  // drift hold (arcade): pick an angle from the pedals + steering, steer the slide toward it
  if (H.hold) {
    const thrK = clamp((throttle - 0.2) / 0.8, 0, 1);
    // (steering alone only holds a gentle slide: the angle comes from your foot)
    // (a drift car's angle kit: steering into the slide goes deeper, × T.angle)
    const want = clamp(H.holdThrottle * thrK + H.holdSteer * into * (0.3 + 0.7 * thrK) * T.angle, 0, H.maxAngle * T.angle);
    // (front / all-wheel / jet: a lift lowers the angle more slowly, like a real car's lift-off oversteer;
    //  a rear-drive car gets its angle back from wheelspin when the gas comes back)
    c.want += (want - c.want) * Math.min(1, dt * H.holdEase * (notRear && want < c.want ? 0.3 : 1));
    const fadeIn = sstep((c.want - 0.08) / 0.17); // tiny targets: let the tyres straighten it naturally
    // (front / all-wheel / jet on the gas: the hold keeps working while the drift's memory lasts, so the slide
    //  builds up again after a swing through straight instead of the tyres gripping it away)
    const k = H.hold * (notRear ? Math.max(Dh, c.flow * thrK * clamp((u - 4) / 4, 0, 1)) : Dh) * fadeIn * (1 - hbk) * (1 - trans);
    // (front / all-wheel / jet: a fast swing through straight on the gas aims at the NEW side, so a flick
    //  carries on into the other drift; a rear-drive car does that by itself with wheelspin)
    const side = notRear && throttle > 0.5 && c.flow > 0.3 && Math.abs(beta) < 0.3 && dBeta * sgB < -1 ? -sgB : sgB;
    const err = side * c.want - beta;
    // a slow integral so it really reaches the angle (leaks away when the hold isn't working)
    c.holdI = clamp(c.holdI * (1 - dt * (k > 0 ? 0.4 : 4)) + err * k * dt, -0.25, 0.25);
    if (k > 0) torque += k * T.inertia * (H.holdKp * err + H.holdKi * c.holdI - H.holdKd * dBeta);
  }
  if (hbk > 0 && speed > 2 && H.lowSpeedSpin) torque += sgnU * hbk * (d / 0.6) * H.lowSpeedSpin * T.inertia * 2 * clamp(speed / 6, 0, 1) * clamp((16 - speed) / 4, 0, 1);

  // ---- integrate ----
  const axw = (Fx * fx + Fy * rx) / T.mass;
  const azw = (Fx * fz + Fy * rz) / T.mass;
  let nvx = c.vx + axw * dt;
  let nvz = c.vz + azw * dt;
  // (resistance / brakes alone must not push the car backwards through zero)
  const nu = nvx * fx + nvz * fz;
  if (throttle < 0.05 && Math.sign(nu) !== Math.sign(u) && Math.abs(u) < 2) {
    const nl = nvx * rx + nvz * rz;
    nvx = rx * nl;
    nvz = rz * nl;
  }
  c.vx = nvx;
  c.vz = nvz;
  c.w += (torque / T.inertia) * dt;
  // (stopped: no spinning on the spot)
  if (speed < 1.5) c.w *= Math.max(0, 1 - dt * (1.5 - speed) * 6);
  c.w = clamp(c.w, -T.maxYaw, T.maxYaw);
  const sp = Math.hypot(c.vx, c.vz);
  if (sp > T.maxSpeed) {
    c.vx *= T.maxSpeed / sp;
    c.vz *= T.maxSpeed / sp;
  }
  c.h += c.w * dt;
  if (c.h > Math.PI) c.h -= 2 * Math.PI;
  else if (c.h < -Math.PI) c.h += 2 * Math.PI;
  c.x += c.vx * dt;
  c.z += c.vz * dt;

  // ---- read-outs ----
  const kA = Math.min(1, dt * 8);
  c.ax += (Fx / T.mass - c.ax) * kA;
  c.ay += (Fy / T.mass - c.ay) * kA;
  u = c.vx * Math.sin(c.h) + c.vz * Math.cos(c.h);
  lat = c.vx * -Math.cos(c.h) + c.vz * Math.sin(c.h);
  c.u = u;
  c.speed = Math.hypot(c.vx, c.vz);
  c.beta = c.speed > 1 ? Math.atan2(lat, Math.abs(u) + 0.01) : 0;
  c.drifting = Math.abs(c.beta) > 0.18 && c.speed > 6 && u > 0;
  c.slipF = Math.abs(lw) * (Math.abs(alphaF) > T.peakSlip ? 1 : 0.2);
  c.slipR = Math.max(Math.abs(latR) * (Math.abs(alphaR) > T.peakSlip || hbk > 0.5 ? 1 : 0.2), c.spin * 8, c.lock * Math.abs(u));
  // engine rpm: follows the wheels, flares up when they spin
  // (a jet's "rpm" is the turbine: idle → redline with the spool)
  const wantRpm = T.jet
    ? T.idle + (T.redline - T.idle) * (c.spool * 0.92 + c.burn * 0.08)
    : clamp(Math.max(T.idle + throttle * 1200 * (sp < 1 ? 1 : 0), wheelRpm + c.spin * (T.redline - wheelRpm) * 0.8), T.idle, T.redline + 200);
  c.rpm += (wantRpm - c.rpm) * Math.min(1, dt * 14);
  c.wheelF += (u / T.wheelR) * dt;
  c.wheelR += (1 - hbk) * ((u + c.spin * 12) / T.wheelR) * dt;
}

// the car's natural top speed (full gas on a flat dry road, no top-end pull), worked out once per tuning
const tops = new WeakMap();
export function topSpeed(T) {
  let v = tops.get(T);
  if (v) return v;
  const c = createCar('arcade', { ...T, pull: 0, pullFloor: 0 });
  c.surf = { wet: 0, pud: [0, 0, 0, 0] };
  placeCar(c, 0, 0, 0);
  let last = 0;
  for (let i = 1; i <= 120 * 150; i++) {
    stepCar(c, { throttle: 1 }, 1 / 120);
    if (i % 240 === 0) {
      if (i > 720 && c.speed - last < 0.004) break;
      last = c.speed;
    }
  }
  v = Math.max(10, c.speed);
  tops.set(T, v);
  return v;
}

// put the car somewhere, stopped
export function placeCar(c, x, z, h) {
  Object.assign(c, { x, z, h, vx: 0, vz: 0, w: 0, steer: 0, gear: 0, rev: false, revT: 0, ax: 0, ay: 0, spin: 0, rpm: c.T.idle, thr: 0, hbK: 0, want: 0, holdI: 0, flow: 0, dBeta: 0, betaPrev: 0, spool: 0, burn: 0 });
}

// swap the vehicle under a car (same place + speed; the engine starts in a fitting gear)
export function fitCar(c, T) {
  c.T = T;
  c.gear = 0;
  c.shiftT = 0;
  c.rpm = T.idle;
  c.spool = 0;
  c.burn = 0;
}
