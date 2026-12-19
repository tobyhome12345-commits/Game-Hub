// =============================================================
//  DRIFT TUNING — per-car setup options for the garage (no DOM)
// =============================================================
//  Every option is a few clicks (steps) left or right of Stock (0).
//  Each step changes some of the car's own physics numbers (its T,
//  see TUNING in car.js), so a tuned car drives through the SAME
//  physics as every other car — just with different numbers:
//    lock    steering angle kit: more lock in slow corners + while sliding
//    rack    how fast the front wheels turn
//    rear    rear tyre grip (loose tail ⇄ planted)
//    front   front tyre grip (front bite in a slide)
//    power   engine (or jet) power
//    gears   final drive: short = punchy, long = higher top speed (not on jets)
//    weight  weight reduction (lighter + turns in quicker)
//    hb      handbrake: how hard the rear locks + how loose it gets
//    ride    ride height: lower = less body lean and weight shift
//  tuneT(T, picks) returns T itself when every pick is Stock (so an untuned
//  car drives bit-for-bit as before), otherwise a new T — the same object
//  every time for the same picks, so caches (topSpeed) keep working.
//  A new option = a new entry in TUNE (min / max / labels / apply).
// =============================================================

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const scaleTq = (tq, k) => tq.map(([r, n]) => [r, n * k]);

export const TUNE = [
  {
    id: 'lock',
    name: 'Steering angle',
    help: 'An angle kit: more front-wheel lock for tight corners and big slides',
    min: 0,
    max: 3,
    labels: ['Stock', '+5°', '+10°', '+15°'],
    apply(T, n) {
      T.lockMax = T.lockMax + 0.087 * n;
      T.steerMax = Math.min(T.lockMax, T.steerMax + 0.07 * n);
      T.slideLock = T.slideLock + 0.05 * n;
    },
  },
  {
    id: 'rack',
    name: 'Steering speed',
    help: 'How fast the wheels turn when you steer (quick hands for transitions)',
    min: -1,
    max: 2,
    labels: ['Slow', 'Stock', 'Quick', 'Very quick'],
    apply(T, n) {
      T.steerRate *= 1 + 0.15 * n;
    },
  },
  {
    id: 'rear',
    name: 'Rear tyres',
    help: 'Less grip = the tail slides out easier. More = planted and stable',
    min: -2,
    max: 2,
    labels: ['Very loose', 'Loose', 'Stock', 'Grippy', 'Very grippy'],
    apply(T, n) {
      T.gripR *= 1 + 0.035 * n;
    },
  },
  {
    id: 'front',
    name: 'Front grip',
    help: 'More front bite pulls the nose round in a drift (camber + tyres)',
    min: -1,
    max: 2,
    labels: ['Soft', 'Stock', 'Bite', 'Max bite'],
    apply(T, n) {
      T.gripF *= 1 + 0.03 * n;
    },
  },
  {
    id: 'power',
    name: 'Engine power',
    help: 'Tuning stages: more power spins the rear tyres easier and pulls harder',
    min: 0,
    max: 3,
    labels: ['Stock', 'Stage 1', 'Stage 2', 'Stage 3'],
    apply(T, n) {
      const k = 1 + 0.1 * n;
      T.torque = scaleTq(T.torque, k);
      if (T.jet) {
        T.jet *= k;
        T.burner *= k;
      }
    },
  },
  {
    id: 'gears',
    name: 'Gearing',
    help: 'Short gears = punchy and easy to keep sideways. Long = higher top speed',
    min: -2,
    max: 2,
    labels: ['Very short', 'Short', 'Stock', 'Long', 'Very long'],
    for: (T) => !T.jet, // (a jet has no gears)
    apply(T, n) {
      T.final *= 1 - 0.06 * n;
    },
  },
  {
    id: 'weight',
    name: 'Weight reduction',
    help: 'Strip it out: lighter, quicker and it changes direction faster',
    min: 0,
    max: 3,
    labels: ['Stock', '−3%', '−6%', '−9%'],
    apply(T, n) {
      T.mass *= 1 - 0.03 * n;
      T.inertia *= 1 - 0.04 * n;
    },
  },
  {
    id: 'hb',
    name: 'Handbrake',
    help: 'A hydro handbrake locks the rear harder and kicks the tail out further',
    min: -1,
    max: 2,
    labels: ['Soft', 'Stock', 'Hydro', 'Hydro+'],
    apply(T, n) {
      T.handbrake *= 1 + 0.2 * n;
      T.hbGrip *= 1 - 0.12 * n;
    },
  },
  {
    id: 'ride',
    name: 'Ride height',
    help: 'Slammed = less body lean and weight shift. Higher = softer, more weight transfer',
    min: -2,
    max: 1,
    labels: ['Slammed', 'Low', 'Stock', 'High'],
    apply(T, n) {
      T.cgH *= 1 + 0.08 * n;
    },
  },
];
export const TUNE_BY_ID = Object.fromEntries(TUNE.map((o) => [o.id, o]));

// the options a vehicle can use (a jet has no gearbox to tune)
export const tuneFor = (T) => TUNE.filter((o) => !o.for || o.for(T));
// a pick, kept inside its option's range (unknown options / bad numbers = Stock)
export function pickOf(picks, id) {
  const o = TUNE_BY_ID[id];
  const v = Math.round(Number(picks?.[id]) || 0);
  return o ? clamp(v, o.min, o.max) : 0;
}
// a short key for a set of picks ('' = all Stock)
export function tuneKey(picks) {
  return TUNE.map((o) => pickOf(picks, o.id)).join(',').replace(/^(0,)*0$/, '');
}
export const isStock = (picks) => tuneKey(picks) === '';
// how many steps away from Stock (for the garage's "Tuned · n" badge)
export const tuneSteps = (picks) => TUNE.reduce((a, o) => a + Math.abs(pickOf(picks, o.id)), 0);

const made = new WeakMap(); // base T → Map(key → tuned T)
export function tuneT(T, picks) {
  const key = tuneKey(picks);
  if (!key) return T;
  let m = made.get(T);
  if (!m) made.set(T, (m = new Map()));
  let t = m.get(key);
  if (t) return t;
  t = { ...T };
  for (const o of tuneFor(T)) {
    const n = pickOf(picks, o.id);
    if (n) o.apply(t, n);
  }
  m.set(key, t);
  return t;
}

// ready-made setups (a starting point; any change after one is just your own tune)
export const TUNE_PRESETS = {
  stock: { name: 'Stock', picks: {} },
  street: { name: 'Street drift', picks: { lock: 1, rack: 1, rear: -1, hb: 1, ride: -1 } },
  pro: { name: 'Pro drift', picks: { lock: 3, rack: 2, rear: -1, front: 1, power: 1, weight: 2, hb: 2, ride: -2 } },
  grip: { name: 'Grip', picks: { rear: 2, front: 2, power: 1, weight: 2, ride: -2, hb: -1 } },
};
