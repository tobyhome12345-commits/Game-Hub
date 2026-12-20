// =============================================================
//  CHASE TEST: Cop Chase works (no DOM)
// =============================================================
//  node games/turbo-drift/tools/chasetest.mjs [--car=id,id] [--runs=N] [--only=graph,bust,flee,stuck,fuzz,speed] [--wet] [--verbose]
//
//  graph   the street graph covers the city and is one connected piece
//  bust    a player who stops gets busted (every spawn spot), in < 40 s
//  flee    a bot that drives the streets away from the cops lasts > 30 s
//          (median), and some runs escape (ESCAPED + a higher heat)
//  stuck   cops don't get stuck: none stands still > 6 s far from you
//  fuzz    random driving (you) with 4 cops: 0 NaN / in-wall / pops
//  speed   stepChase with 4 cops (their physics + AI) < 0.6 ms
//  Prints CHASE OK when everything passes.
// =============================================================

import { createSim, stepSim, STEP } from '../js/core/sim.js';
import { placeCar } from '../js/core/car.js';
import { TRACK, safeSpot } from '../js/core/track.js';
import { wetness } from '../js/core/surface.js';
import { DEFAULTS } from '../js/ui/settings.js';
import { CHASE, copGraph, nearestNode, flowField, createChase, stepChase } from '../js/core/chase.js';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));
const V = !!args.verbose;
const only = args.only ? String(args.only).split(',') : null;
const want = (n) => !only || only.includes(n);
const carIds = args.car ? String(args.car).split(',') : ['aurora', 'pip', 'brute', 'kitsune', 'hornet'];
const RUNS = +args.runs || 6;
const WET = args.wet ? wetness(false, DEFAULTS.rain) : 0;
let fails = 0;
const ok = (name, pass, msg) => {
  console.log(`${pass ? '  ok ' : ' FAIL'}  ${name.padEnd(22)} ${msg}`);
  if (!pass) fails++;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const G = copGraph(TRACK);
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };

// a start spot on a random usable crossing
function startAt(sim, seed) {
  const okN = G.nodes.filter((n) => n.ok && n.edges.length);
  const n = okN[(seed * 7919) % okN.length];
  const e = G.nodes[n.edges[0][0]];
  const h = Math.atan2(e.x - n.x, e.z - n.z);
  const p = safeSpot(TRACK, n.x, n.z, h, 3.5);
  placeCar(sim.car, p.x, p.z, p.h);
}

// ---------- a getaway driver: crossing to crossing, always toward the street furthest from the cops ----------
let rs = 1;
const rnd = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
function makeRunner(seed = 1) {
  rs = seed * 48271 + 11;
  return { way: -1, prev: -1, field: null, fieldT: 0 };
}
function runnerInput(R, C) {
  const c = C.you.car;
  R.fieldT -= STEP;
  if (R.fieldT <= 0) {
    R.fieldT = 0.8;
    // distance along the streets from the nearest cop
    let best = null;
    let bd = Infinity;
    for (const cop of C.cops) {
      const d = Math.hypot(cop.sim.car.x - c.x, cop.sim.car.z - c.z);
      if (d < bd) (bd = d), (best = cop);
    }
    R.field = best ? flowField(G, nearestNode(G, best.sim.car.x, best.sim.car.z, TRACK)) : null;
  }
  const pick = (from) => {
    const n = G.nodes[from];
    let bk = -1;
    let bs = -Infinity;
    const fx = Math.sin(c.h);
    const fz = Math.cos(c.h);
    for (const [k] of n.edges) {
      if (k === R.prev) continue; // no U-turns
      const m = G.nodes[k];
      const L = Math.hypot(m.x - n.x, m.z - n.z) || 1;
      const straight = ((m.x - n.x) * fx + (m.z - n.z) * fz) / L; // going straight on is quicker
      const s = (R.field ? Math.min(R.field.dist[k], 600) : 0) + straight * 60 + rnd() * 40;
      if (s > bs) (bs = s), (bk = k);
    }
    return bk >= 0 ? bk : n.edges[0][0];
  };
  if (R.way < 0) {
    const k = nearestNode(G, c.x, c.z, TRACK);
    R.prev = -1;
    R.way = k;
  }
  let w = G.nodes[R.way];
  if (Math.hypot(w.x - c.x, w.z - c.z) < Math.max(6, w.r * 0.8)) {
    const nk = pick(R.way);
    R.prev = R.way;
    R.way = nk;
    w = G.nodes[nk];
  }
  // brake for the turn after this crossing
  let vMax = 80;
  const a1 = Math.atan2(w.x - c.x, w.z - c.z);
  const travel = c.speed > 3 ? Math.atan2(c.vx, c.vz) : c.h;
  const err = wrap(a1 - travel);
  const dw = Math.hypot(w.x - c.x, w.z - c.z);
  vMax = Math.min(vMax, Math.sqrt(15 * 15 + 2 * 7 * Math.max(0, dw - 10)));
  if (Math.abs(err) > 0.6) vMax = Math.min(vMax, 13);
  const T = { steer: clamp(-err * 2.4 * Math.min(1, 16 / Math.max(c.speed, 1)) + c.w * 0.25 + c.beta * 1.2, -1, 1), throttle: 1, brake: 0, handbrake: false };
  if (Math.abs(c.beta) > 0.35) T.throttle = 0.55;
  if (c.speed > vMax + 1.5) (T.throttle = 0), (T.brake = clamp((c.speed - vMax) / 4, 0, 1));
  R.stuck = c.speed < 1.2 ? (R.stuck || 0) + STEP : 0;
  if (R.back > 0) {
    R.back -= STEP;
    return { steer: -T.steer || 0.7, throttle: 0, brake: 1, handbrake: false };
  }
  if (R.stuck > 1) (R.stuck = 0), (R.back = 1.2), (R.way = -1);
  return T;
}

// one full chase; drive(C) → your inputs. Returns stats.
function runChase(car, seed, drive, maxT = 240, watch) {
  const you = createSim(TRACK, { car, wet: WET });
  startAt(you, seed);
  const C = createChase(TRACK, you, { seed, wet: WET });
  you.wet = WET;
  let t = 0;
  while (!C.done && t < maxT) {
    stepSim(you, drive(C), STEP);
    you.events.length = 0;
    stepChase(C, STEP);
    if (watch) watch(C, t);
    if (V) for (const e of C.events) if (e.type !== 'bump' && e.type !== 'spotted') console.log(`      ${car} #${seed} ${t.toFixed(1)}s ${e.type}${e.heat ? ' heat ' + e.heat : ''}`);
    C.events.length = 0;
    t += STEP;
  }
  return { C, t };
}

// ---------- graph ----------
if (want('graph')) {
  const okN = G.nodes.filter((n) => n.ok && n.edges.length);
  // one connected piece?
  const seen = new Set([G.nodes.indexOf(okN[0])]);
  const q = [...seen];
  while (q.length) for (const [v] of G.nodes[q.pop()].edges) if (!seen.has(v)) seen.add(v), q.push(v);
  ok('graph', okN.length > 500 && seen.size === okN.length, `${okN.length} crossings, ${seen.size} reachable from each other`);
}

// ---------- bust ----------
if (want('bust')) {
  const times = [];
  let all = true;
  for (let s = 1; s <= RUNS * 2; s++) {
    const { C, t } = runChase('aurora', s, () => idle, 60);
    if (!C.done) all = false;
    times.push(t);
  }
  times.sort((a, b) => a - b);
  ok('bust (stopped)', all && times[times.length - 1] < 40, `busted in ${times[0].toFixed(1)}–${times[times.length - 1].toFixed(1)} s`);
}

// ---------- flee + stuck ----------
if (want('flee') || want('stuck')) {
  let escAll = 0;
  for (const car of carIds) {
    const lasted = [];
    let esc = 0;
    let stuckMax = 0;
    let ptsRun = 0;
    for (let s = 1; s <= RUNS; s++) {
      const R = makeRunner(s);
      const still = new Map();
      const { C, t } = runChase(car, s, (C) => runnerInput(R, C), 240, (C) => {
        for (const cop of C.cops) {
          const c = cop.sim.car;
          const far = Math.hypot(c.x - C.you.car.x, c.z - C.you.car.z) > 25;
          const v = far && c.speed < 1 ? (still.get(cop) || 0) + STEP : 0;
          still.set(cop, v);
          stuckMax = Math.max(stuckMax, v);
        }
      });
      lasted.push(t);
      esc += C.escapes;
      ptsRun += C.pts;
    }
    lasted.sort((a, b) => a - b);
    const med = lasted[lasted.length >> 1];
    escAll += esc;
    if (want('flee')) ok(`flee ${car}`, med > 30, `lasted median ${med.toFixed(0)} s (${lasted.map((v) => v.toFixed(0)).join(' ')}), ${esc} escapes, ${Math.round(ptsRun / RUNS)} pts avg`);
    if (want('stuck')) ok(`stuck ${car}`, stuckMax < 6, `longest a cop stood still far from you: ${stuckMax.toFixed(1)} s`);
  }
  if (want('flee') && carIds.length > 2) ok('escapes', escAll >= 3, `${escAll} escapes in ${carIds.length * RUNS} getaway runs`);
}

// ---------- fuzz ----------
if (want('fuzz')) {
  let bad = 0;
  const why = {};
  for (let s = 1; s <= RUNS * 2; s++) {
    let inp = { ...idle };
    let nt = 0;
    let rnd = s * 99991;
    const r = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
    const last = new Map();
    runChase(carIds[s % carIds.length], s, (C) => {
      // a few cops straight away (heat 5), so there's lots of shoving
      if (C.heat < 5) (C.heat = 5), (C.maxHeat = 5);
      C.bust = 0;
      if ((nt -= STEP) <= 0) {
        nt = 0.3 + r() * 1.5;
        inp = { throttle: r() < 0.7 ? r() : 0, brake: r() < 0.25 ? r() : 0, steer: r() * 2 - 1, handbrake: r() < 0.15 };
      }
      return inp;
    }, 90, (C) => {
      for (const cop of C.cops) {
        const c = cop.sim.car;
        const p = last.get(cop);
        const f = (k) => ((why[k] = (why[k] || 0) + 1), bad++);
        if (![c.x, c.z, c.h, c.vx, c.vz, c.w].every(Number.isFinite)) f('nan');
        else if (cop.sim.left > 0.05) f('inside');
        else if (p && Math.hypot(c.x - p[0], c.z - p[1]) > 1.2) f('pop');
        last.set(cop, [c.x, c.z]);
      }
    });
  }
  ok('fuzz', bad === 0, bad ? JSON.stringify(why) : '0 problems');
}

// ---------- speed ----------
if (want('speed')) {
  const you = createSim(TRACK, { car: 'aurora' });
  startAt(you, 3);
  const C = createChase(TRACK, you, { seed: 3 });
  C.heat = 5;
  const R = makeRunner();
  for (let i = 0; i < 120 * 20; i++) {
    stepSim(you, runnerInput(R, C), STEP);
    stepChase(C, STEP);
    C.bust = 0;
  }
  const n = 120 * 20;
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    stepSim(you, runnerInput(R, C), STEP);
    stepChase(C, STEP);
    C.bust = 0;
    C.events.length = 0;
  }
  const ms = (performance.now() - t0) / n;
  ok('speed', ms < 0.6, `${(ms * 1000).toFixed(0)} µs per step with ${C.cops.length} cops`);
}

console.log(fails ? `\nCHASE FAIL (${fails})` : '\nCHASE OK');
process.exit(fails ? 1 : 0);
