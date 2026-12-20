// =============================================================
//  RACE TEST — every time trial can be driven cleanly, in every car
// =============================================================
//  node games/turbo-drift/tools/racetest.mjs [--car=id,id] [--race=id,id] [--write] [--verbose]
//
//  1. every route runs down real streets: the centre line between two
//     corners is clear of solids (with room for a car)
//  2. a racing bot (pure pursuit, brakes for the corners ahead) drives
//     each race in each vehicle on its own road (wet = rainy night,
//     dry = sunny day): it must pass every gate in order, hit walls
//     at most twice and never get stuck
//  3. Checkpoint Rush: every gate it picks is on a street; Drift Zones:
//     every zone sits on open road
//  --write saves the bot's times as js/core/par.js (the medal times)
//  Prints RACES OK when everything passes.
// =============================================================

import { writeFileSync } from 'node:fs';
import { createSim, stepSim, resetCar, STEP } from '../js/core/sim.js';
import { placeCar } from '../js/core/car.js';
import { TRACK, blocked } from '../js/core/track.js';
import { wetness } from '../js/core/surface.js';
import { CARS } from '../js/core/cars.js';
import { RACES, raceRoute, createRace, stepRace, createRush, nextRushGate, zoneSpots } from '../js/core/races.js';
import { DEFAULTS } from '../js/ui/settings.js';
import { PAR } from '../js/core/par.js';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));
const V = !!args.verbose;
const carIds = args.car ? String(args.car).split(',') : Object.keys(CARS);
const raceIds = args.race ? String(args.race).split(',') : RACES.map((r) => r.id);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
let fails = 0;
const ok = (name, pass, msg) => {
  console.log(`${pass ? '  ok ' : ' FAIL'}  ${name.padEnd(28)} ${msg}`);
  if (!pass) fails++;
};
export const roadWet = (race) => (race.road === 'wet' ? wetness(false, DEFAULTS.rain) : 0);

// ---------- 1. streets are clear ----------
for (const race of RACES.filter((r) => raceIds.includes(r.id))) {
  const R = raceRoute(TRACK, race);
  const P = R.corners;
  let bad = null;
  const legs = race.loop ? P.length : P.length - 1;
  for (let k = 0; k < legs && !bad; k++) {
    const [ai, aj] = race.pts[k];
    const [bi, bj] = race.pts[(k + 1) % P.length];
    if (ai !== bi && aj !== bj) bad = `corners ${k}→${k + 1} not on one street`;
    const a = P[k];
    const b = P[(k + 1) % P.length];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2);
    for (let m = 0; m <= n && !bad; m++) {
      const x = a.x + ((b.x - a.x) * m) / n;
      const z = a.z + ((b.z - a.z) * m) / n;
      if (blocked(TRACK, x, z, 2.5)) bad = `blocked at ${x.toFixed(0)},${z.toFixed(0)}`;
    }
  }
  ok(`route ${race.id}`, !bad, bad || `${(R.length / 1000).toFixed(2)} km, ${R.gates.length} gates, ${race.road}`);
}

// ---------- 2. the racing bot ----------
function raceBot(S, route, maxT) {
  const c = S.car;
  // the path: start → every gate in order (corners make the bends)
  const pts = [[route.start.x, route.start.z], ...route.gates.map((g) => [g.x, g.z])];
  const P = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2));
    for (let k = 0; k < n; k++) P.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  P.push(pts[pts.length - 1]);
  // run on past the finish so the pursuit point never runs out
  const [lx, lz] = pts[pts.length - 1];
  const [px, pz] = pts[pts.length - 2];
  const L = Math.hypot(lx - px, lz - pz);
  for (let k = 1; k < 60; k++) P.push([lx + ((lx - px) / L) * k * 2, lz + ((lz - pz) / L) * k * 2]);
  const N = P.length;
  const dirAt = (i) => {
    const [ax, az] = P[Math.min(N - 2, i)];
    const [bx, bz] = P[Math.min(N - 1, i + 1)];
    return Math.atan2(bx - ax, bz - az);
  };
  const R = createRace(route);
  let idx = 0;
  let hits = 0;
  let stuckT = 0;
  let resets = 0;
  const wet = S.wet;
  while (!R.done && R.t < maxT) {
    let bi = 0;
    let bd = Infinity;
    for (let k = 0; k < 30; k++) {
      const i = Math.min(N - 1, idx + k);
      const d = Math.hypot(P[i][0] - c.x, P[i][1] - c.z);
      if (d < bd) (bd = d), (bi = k);
    }
    idx = Math.min(N - 1, idx + bi);
    const look = Math.round((8 + c.speed * 0.4) / 2);
    const [tx, tz] = P[Math.min(N - 1, idx + look)];
    const want = Math.atan2(tx - c.x, tz - c.z);
    const travel = c.speed > 3 ? Math.atan2(c.vx, c.vz) : c.h;
    const err = wrap(want - travel);
    // brake for the sharpest bend within stopping distance (this car's brakes, the road's grip)
    const dec = 7 * (1 - 0.3 * wet);
    const span = Math.round((16 + (c.speed * c.speed) / (2 * dec)) / 2);
    const d0 = dirAt(idx);
    let turn = 0;
    for (let k = 1; k < span; k++) turn = Math.max(turn, Math.abs(wrap(dirAt(idx + k) - d0)));
    const corner = turn > 0.3;
    const vT = corner ? (9.5 + Math.max(0, 1 - turn / (Math.PI / 2)) * 30) * (1 - 0.15 * wet) : 200;
    const steer = Math.max(-1, Math.min(1, -err * 2.4 * Math.min(1, 16 / Math.max(c.speed, 1)) + c.w * 0.25 + c.beta * 1.2));
    let throttle = c.speed < vT ? (Math.abs(c.beta) > 0.25 ? 0.35 : 1) : 0;
    if (throttle > 0) throttle = Math.min(throttle, 1 - (wet ? 0.5 : 0.4) * Math.abs(steer)); // easy on the gas at full lock
    stepSim(S, { steer, throttle, brake: c.speed > vT + 2 ? 1 : 0 }, STEP);
    stepRace(R, c, STEP);
    R.events.length = 0;
    if (c.impact > 3) {
      hits++;
      if (V) console.log(`      hit ${c.impact.toFixed(1)} m/s at ${c.x.toFixed(0)},${c.z.toFixed(0)} (speed ${c.speed.toFixed(1)})`);
    }
    if (c.speed < 1 && R.t > 3) {
      stuckT += STEP;
      if (stuckT > 3) {
        if (V) console.log(`      stuck at ${c.x.toFixed(0)},${c.z.toFixed(0)} → reset`);
        resetCar(S);
        resets++;
        stuckT = 0;
      }
    } else stuckT = 0;
  }
  return { done: R.done, t: R.t, gates: R.next, of: route.gates.length, hits, resets };
}

// (start from the saved times, so --write with --car / --race only replaces what it ran)
const par = JSON.parse(JSON.stringify(PAR));
for (const race of RACES.filter((r) => raceIds.includes(r.id))) {
  const route = raceRoute(TRACK, race);
  par[race.id] ||= {};
  const line = [];
  for (const id of carIds) {
    const S = createSim(TRACK, { handling: 'arcade', car: id, wet: roadWet(race) });
    S.wet = roadWet(race);
    placeCar(S.car, route.start.x, route.start.z, route.start.h);
    const r = raceBot(S, route, 900);
    par[race.id][id] = Math.round(r.t * 10) / 10;
    const pass = r.done && r.hits <= 2 && r.resets === 0;
    if (!pass || V) ok(`race ${race.id} · ${id}`, pass, `${r.done ? 'finished' : `stopped at gate ${r.gates}/${r.of}`} in ${r.t.toFixed(1)} s, ${r.hits} hits, ${r.resets} resets`);
    else fails += 0;
    line.push(`${id} ${r.t.toFixed(0)}s${r.hits ? ` (${r.hits} hit)` : ''}`);
  }
  console.log(`  ·    ${race.name.padEnd(24)} ${line.join(' · ')}`);
}

// ---------- 3. rush gates + zones are on open road ----------
{
  const R = createRush(TRACK, 30, 7);
  let bad = 0;
  let x = TRACK.spawn.x;
  let z = TRACK.spawn.z;
  for (let k = 0; k < 400; k++) {
    const g = nextRushGate(TRACK, R, x, z);
    if (blocked(TRACK, g.x, g.z, 2.5)) bad++;
    x = g.x;
    z = g.z;
  }
  ok('rush gates', bad === 0, `400 picks, ${bad} on a solid`);
  const spots = zoneSpots(TRACK);
  const badZ = spots.filter((s) => blocked(TRACK, s.x, s.z, 4)).length;
  ok('drift zones', badZ === 0, `${spots.length} avenue crossings, ${badZ} blocked`);
}

if (args.write) {
  const body = JSON.stringify(par, null, 0).replace(/\},/g, '},\n  ');
  writeFileSync(new URL('../js/core/par.js', import.meta.url), `// written by tools/racetest.mjs --write: a clean bot's time (s) per race per vehicle\n// (the medal times are multiples of these, see MEDALS in races.js)\nexport const PAR = ${body};\n`);
  console.log('  wrote js/core/par.js');
}
console.log(fails ? `\n${fails} FAILED` : '\nRACES OK');
process.exit(fails ? 1 : 0);
