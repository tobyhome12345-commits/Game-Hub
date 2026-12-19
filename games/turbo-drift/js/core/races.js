// =============================================================
//  RACES — time trials, Checkpoint Rush and Drift Zones (no DOM)
// =============================================================
//  Every race is a list of street-grid corners [i, j] = the crossing
//  of north–south street X[i] and east–west street Z[j] (track.js).
//  Two corners in a row share i or j, so the route always runs down a
//  real street. `loop` races come back to the first corner (laps);
//  sprints end at the last one. Each race is set on ONE road:
//  'wet' = the rainy neon night, 'dry' = the sunny day (main.js
//  switches the time of day for the race and back afterwards).
//
//  Gates: every corner is a gate, plus extra ones on long straights
//  (≤ GATE_GAP m apart). You pass a gate by driving within its radius
//  (half the street width + a bit, so cutting a corner still counts).
//  Gates must be passed in order.
//
//  PAR (par.js, written by tools/racetest.mjs --write) = how long a
//  clean bot takes in each vehicle; medals are multiples of it.
//
//  How to add a race: an entry in RACES (check the corners on the map
//  in track.js: no road works, not through Prism Plaza at X12/Z11),
//  then `node games/turbo-drift/tools/racetest.mjs --write`.
// =============================================================

export const GATE_GAP = 340; // m: longest stretch without a gate
export const MEDALS = [
  ['gold', 1.03, '🥇'],
  ['silver', 1.18, '🥈'],
  ['bronze', 1.38, '🥉'],
];

export const RACES = [
  // ---- wet: the rainy neon night ----
  { id: 'downtown', name: 'Downtown Rain Run', road: 'wet', area: 'Downtown · Goldline', loop: true, laps: 2, pts: [[10, 9], [14, 9], [14, 11], [13, 11], [13, 12], [10, 12]], blurb: 'Two laps round the towers. Puddles on every corner.' },
  { id: 'market', name: 'Neon Market Circuit', road: 'wet', area: 'Neon Market · Paintbox', loop: true, laps: 2, pts: [[5, 4], [8, 4], [8, 7], [6, 7], [6, 6], [5, 6]], blurb: 'Tight streets under the market signs. Brake early!' },
  { id: 'canal', name: 'Canal Sprint', road: 'wet', area: 'Canal Quarter · Frostline', loop: false, pts: [[4, 15], [4, 12], [1, 12], [1, 7], [4, 7], [4, 4], [8, 4]], blurb: 'A twisty dash north along the canals.' },
  { id: 'harbour', name: 'Harbour Dash', road: 'wet', area: 'Docks · Pier Seven · Ironyard', loop: false, pts: [[2, 4], [2, 1], [8, 1], [8, 0], [20, 0], [20, 2], [23, 2]], blurb: 'Flat out along the sea wall. Mind the spray.' },
  // ---- dry: the sunny day ----
  { id: 'sunset', name: 'Sunset Strip Sprint', road: 'dry', area: 'Sunset Strip · Motor Mile', loop: false, pts: [[16, 10], [20, 10], [20, 14], [24, 14], [24, 20], [20, 20]], blurb: 'Wide avenues and the east ring road. Pure speed.' },
  { id: 'chrome', name: 'Chrome Loop', road: 'dry', area: 'Chrome Heights', loop: true, laps: 2, pts: [[16, 16], [18, 16], [18, 18], [19, 18], [19, 19], [16, 19]], blurb: 'Two laps round the glass towers and the Tower Loop.' },
  { id: 'works', name: 'Works Run', road: 'dry', area: 'Silo Flats · The Works', loop: false, pts: [[12, 20], [20, 20], [20, 21], [24, 21], [24, 24], [14, 24]], blurb: 'Past the Drift Lot and home along the south ring.' },
  { id: 'park', name: 'Lantern Park Loop', road: 'dry', area: 'Lantern Park · Hillside Rows', loop: true, laps: 2, pts: [[2, 16], [4, 16], [4, 17], [6, 17], [6, 19], [2, 19]], blurb: 'Two laps of quick left-rights round the park.' },
];
export const RACE_BY_ID = Object.fromEntries(RACES.map((r) => [r.id, r]));

// ---------- route: gates, start, length ----------
export function raceRoute(track, race) {
  const { X, Z } = track;
  const P = race.pts.map(([i, j]) => ({ x: X[i].at, z: Z[j].at, r: Math.max(X[i].w, Z[j].w) / 2 + 4 }));
  const legs = race.loop ? P.length : P.length - 1;
  const lap = []; // the gates of one lap (or the whole sprint), in order
  let length = 0;
  for (let k = 0; k < legs; k++) {
    const a = P[k];
    const b = P[(k + 1) % P.length];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    length += d;
    const n = Math.ceil(d / GATE_GAP);
    // the road between two corners has the width of the street it runs along
    const along = a.x === b.x ? X[race.pts[k][0]].w : Z[race.pts[k][1]].w;
    for (let m = 1; m < n; m++) lap.push({ x: a.x + ((b.x - a.x) * m) / n, z: a.z + ((b.z - a.z) * m) / n, r: along / 2 + 4, mid: true });
    lap.push({ ...b });
  }
  const laps = race.loop ? race.laps || 1 : 1;
  const gates = [];
  for (let l = 0; l < laps; l++) for (const g of lap) gates.push({ ...g, lap: l });
  const h = Math.atan2(P[1].x - P[0].x, P[1].z - P[0].z);
  return { race, corners: P, gates, perLap: lap.length, laps, length: length * laps, start: { x: P[0].x, z: P[0].z, h } };
}

// how fast (m/s, corners included) a vehicle gets round town: from its par times
export function paceFor(track, par, carId) {
  let m = 0;
  let s = 0;
  for (const r of RACES) {
    const t = par[r.id]?.[carId];
    if (!t) continue;
    m += raceRoute(track, r).length;
    s += t;
  }
  return s ? m / s : 22;
}

// medal for a time (s) given the par time
export function medalFor(t, par) {
  if (!par || !t) return null;
  for (const [id, k, icon] of MEDALS) if (t <= par * k) return { id, icon, t: par * k };
  return null;
}

// ---------- a time trial run ----------
export function createRace(route) {
  return { route, next: 0, t: 0, lap: 0, done: false, splits: [], events: [] };
}
export function stepRace(R, car, dt) {
  if (R.done) return;
  R.t += dt;
  const g = R.route.gates[R.next];
  if (Math.hypot(car.x - g.x, car.z - g.z) < g.r) {
    R.splits.push(R.t);
    R.next++;
    const per = R.route.perLap;
    if (R.next >= R.route.gates.length) {
      R.done = true;
      R.events.push({ type: 'finish', t: R.t });
    } else if (R.next % per === 0) {
      R.lap = R.next / per;
      R.events.push({ type: 'lap', lap: R.lap, t: R.t });
    } else R.events.push({ type: 'gate', i: R.next, t: R.t });
  }
}

// ---------- Checkpoint Rush: reach the next one before the clock runs out ----------
//  pace = metres a second this vehicle covers through town (from PAR), so a
//  truck gets more time per checkpoint than a jet car.
//  Time for a checkpoint = base + its distance / pace × slack; the slack
//  shrinks as you go (it gets harder), never below slackMin.
export const RUSH = { start: 8, base: 4.5, slack: 1.4, slackMin: 1.08, tighten: 0.015, min: 260, max: 620 };
export function createRush(track, pace, seed = 1) {
  const R = { pace, seed: seed >>> 0 || 1, time: 0, t: 0, n: 0, gate: null, done: false, events: [] };
  return R;
}
function rand(R) {
  R.seed = (R.seed * 16807) % 2147483647;
  return R.seed / 2147483647;
}
// pick a street crossing a good distance away (not the plaza island)
export function nextRushGate(track, R, x, z) {
  const { X, Z } = track;
  for (let tries = 0; tries < 200; tries++) {
    const i = Math.floor(rand(R) * X.length);
    const j = Math.floor(rand(R) * Z.length);
    if (i === 12 && j === 11) continue; // Prism Plaza's island
    const gx = X[i].at;
    const gz = Z[j].at;
    const d = Math.abs(gx - x) + Math.abs(gz - z); // along the streets
    if (d < RUSH.min || d > RUSH.max) continue;
    return { x: gx, z: gz, r: Math.max(X[i].w, Z[j].w) / 2 + 4, d };
  }
  return { x: X[12].at, z: Z[16].at, r: 19, d: 500 };
}
export function stepRush(R, track, car, dt) {
  if (R.done) return;
  const slack = () => Math.max(RUSH.slackMin, RUSH.slack - R.n * RUSH.tighten);
  if (!R.gate) {
    R.gate = nextRushGate(track, R, car.x, car.z);
    R.time = RUSH.start + (R.gate.d / R.pace) * slack();
    R.events.push({ type: 'gate', gate: R.gate, add: 0 });
  }
  R.t += dt;
  R.time -= dt;
  const g = R.gate;
  if (Math.hypot(car.x - g.x, car.z - g.z) < g.r) {
    R.n++;
    R.gate = nextRushGate(track, R, car.x, car.z);
    const add = RUSH.base + (R.gate.d / R.pace) * slack();
    R.time += add;
    R.events.push({ type: 'gate', gate: R.gate, add, n: R.n });
  }
  if (R.time <= 0) {
    R.time = 0;
    R.done = true;
    R.events.push({ type: 'out', n: R.n });
  }
}

// ---------- Drift Zones: points only count inside the glowing zone ----------
//  The zone sits on a big avenue crossing (lots of room) and moves on
//  every ZONES.stay s to another one 1 avenue away.
export const ZONES = { time: 150, stay: 30, r: 42 };
export function zoneSpots(track) {
  const out = [];
  const { X, Z } = track;
  for (let i = 0; i < X.length; i += 4) for (let j = 0; j < Z.length; j += 4) out.push({ i, j, x: X[i].at, z: Z[j].at });
  return out;
}
export function createZones(track, seed = 1) {
  const spots = zoneSpots(track);
  return { spots, seed: seed >>> 0 || 1, zone: null, stay: 0, inside: false, n: 0, events: [] };
}
export function stepZones(Zs, car, dt) {
  if (!Zs.zone) {
    // the first zone: the avenue crossing nearest the car
    let best = null;
    let bd = Infinity;
    for (const s of Zs.spots) {
      const d = Math.hypot(s.x - car.x, s.z - car.z);
      if (d < bd) (bd = d), (best = s);
    }
    Zs.zone = { ...best, r: ZONES.r };
    Zs.stay = ZONES.stay;
    Zs.events.push({ type: 'zone', zone: Zs.zone, first: true });
  }
  Zs.stay -= dt;
  if (Zs.stay <= 0) {
    // move to a neighbouring avenue crossing (one avenue over, any direction)
    const z0 = Zs.zone;
    const near = Zs.spots.filter((s) => Math.abs(s.i - z0.i) + Math.abs(s.j - z0.j) === 4);
    const pick = near[Math.floor(rand(Zs) * near.length)] || z0;
    Zs.zone = { ...pick, r: ZONES.r };
    Zs.stay = ZONES.stay;
    Zs.n++;
    Zs.events.push({ type: 'zone', zone: Zs.zone });
  }
  const inside = Math.hypot(car.x - Zs.zone.x, car.z - Zs.zone.z) < Zs.zone.r;
  if (inside !== Zs.inside) Zs.events.push({ type: inside ? 'enter' : 'exit' });
  Zs.inside = inside;
}
