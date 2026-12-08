// Wildreach wildlife test (Node): do rabbits and deer act like shy animals, and never glitch?
// Run: node games/wildreach/tools/wildtest.mjs [--verbose] [--only=careless,sneak,fuzz] [--runs=N]
//
//  careless  sprint straight at every group: they all bolt before you get close
//  sneak     crouch and creep up: you get close (rabbits ~3 m, deer ~5.5 m) before they bolt
//  fuzz      random play round the groups (running at them, sneaking, standing): never NaN, floating /
//            sinking, in water, inside rocks / trees / blocks, jumping about, or far from home
import { createWorld } from '../js/core/world.js';
import { attachTrunks } from '../js/core/plants.js';
import { createPlayer, stepPlayer, placePlayer, waterDepth } from '../js/core/player.js';
import { createWildlife, stepWildlife, WILD } from '../js/core/wildlife.js';
import { propPush } from '../js/core/colliders.js';
import { groundHeight } from '../js/core/terrain.js';
import { spotNear } from '../js/core/walker.js';

const args = process.argv.slice(2);
const VERBOSE = args.includes('--verbose');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const RUNS = +((args.find((a) => a.startsWith('--runs=')) || '').slice(7) || 4);
const DT = 1 / 60;
const world = createWorld();
attachTrunks(world);
const yawTo = (p, x, z) => Math.atan2(-(x - p.pos.x), -(z - p.pos.z));
let rs = 1;
const rnd = () => ((rs = (rs * 16807) % 2147483647) - 1) / 2147483646;
const BASE = { ax: 0, ay: 0, camPitch: 0.28, sprint: false, jump: false, drop: false, attack: false, charge: false, chargeHeld: false, roll: false, sneak: false, aim: false, aimHeld: false, use: false, useHeld: false };
const want = (name) => !ONLY.length || ONLY.includes(name);

const problems = { nan: 0, ground: 0, water: 0, inside: 0, jump: 0, leash: 0 };
const firstProblem = {};
let stepMs = 0;
let stepMax = 0;
let stepN = 0;
let allOk = true;
function flag(kind, msg) {
  problems[kind]++;
  if (!firstProblem[kind]) firstProblem[kind] = msg;
  if (VERBOSE && problems[kind] < 4) console.log('  !', kind, msg);
}
function report(name, msg, ok) {
  console.log(`${name.padEnd(9)} ${msg}${ok ? '' : '   <-- FAIL'}`);
  if (!ok) allOk = false;
}

const _o = { nx: 0, nz: 0 };
function insideSomething(m) {
  const r = m.K.r * 0.55;
  for (const t of world.trunks(m.x, m.z)) if (propPush(t, m.x, m.z, m.y + m.K.hy, r, _o) > 0.06) return t.kind || t.shape;
  return null;
}

function setup(seed, x, z) {
  const W = createWildlife(world, seed);
  const p = createPlayer(world, x, z);
  return { W, p, t: 0, ev: [] };
}
function step(S, inp) {
  const { W, p } = S;
  Object.assign(p.input, BASE, inp);
  stepPlayer(world, p, DT);
  const t0 = performance.now();
  stepWildlife(W, p, DT, null);
  const ms = performance.now() - t0;
  stepMs += ms;
  stepMax = Math.max(stepMax, ms);
  stepN++;
  S.t += DT;
  p.events.length = 0;
  for (const e of W.events) S.ev.push({ ...e, t: S.t });
  W.events.length = 0;
  for (const m of W.list) {
    const where = `${m.id} ${m.state} (${m.x.toFixed(1)}, ${m.y.toFixed(1)}, ${m.z.toFixed(1)}) t=${S.t.toFixed(1)}`;
    if (!Number.isFinite(m.x + m.y + m.z + m.yaw + m.vx + m.vz)) flag('nan', where);
    if (Math.abs(m.y - groundHeight(m.x, m.z)) > 0.02) flag('ground', where);
    if (waterDepth(m.x, m.z) > 0.4) flag('water', where);
    const ins = insideSomething(m);
    if (ins) flag('inside', `${where} in ${ins}`);
    if (Math.hypot(m.x - m.px, m.z - m.pz) > 0.4) flag('jump', where);
    if (Math.hypot(m.x - m.herd.x, m.z - m.herd.z) > m.K.home * 4 + 15) flag('leash', where);
  }
}
// a start spot ~R m from a herd, on the Waystone side
function startNear(herd, R) {
  const ws = world.waystone;
  const dl = Math.hypot(ws.x - herd.x, ws.z - herd.z) || 1;
  const a = Math.atan2(ws.x - herd.x, ws.z - herd.z) + (rnd() - 0.5) * 1.2;
  void dl;
  return spotNear(world, herd.x + Math.sin(a) * R, herd.z + Math.cos(a) * R, 0.5, 10) || { x: herd.x + R, z: herd.z };
}
const nearest = (herd, p) => {
  let best = null;
  let bd = Infinity;
  for (const m of herd.members) {
    const d = Math.hypot(m.x - p.pos.x, m.z - p.pos.z);
    if (d < bd) {
      bd = d;
      best = m;
    }
  }
  return { m: best, d: bd };
};

// ---------- careless: sprint straight at a group ----------
function careless(seed, hi) {
  const S = setup(seed, 0, 0);
  const { W, p } = S;
  const herd = W.herds[hi];
  const st = startNear(herd, 55);
  placePlayer(world, p, st.x, st.z);
  // (let them settle down first)
  while (S.t < 3) step(S, {});
  // how far away you were when each of them first bolted, and how close you ever got
  const firstAt = new Map();
  let caught = Infinity;
  while (S.t < 25) {
    const { m, d } = nearest(herd, p);
    step(S, { camYaw: yawTo(p, m.x, m.z), ay: 1, sprint: true });
    caught = Math.min(caught, d);
    for (const q of herd.members) if (q.state === 'flee' && !firstAt.has(q)) firstAt.set(q, Math.hypot(q.x - p.pos.x, q.z - p.pos.z));
    if (firstAt.size === herd.members.length && S.t > 10) break;
  }
  const fledAll = firstAt.size === herd.members.length;
  const closest = Math.min(...firstAt.values());
  const K = WILD[herd.kind];
  // (they all bolt from well away, and you never catch one)
  return { kind: herd.kind, ok: fledAll && closest > K.scare.run * 0.6 && caught > 2, closest: +closest.toFixed(1), caught: +caught.toFixed(1) };
}

// ---------- sneak: crouch and creep up on the nearest one ----------
function sneak(seed, hi) {
  const S = setup(seed, 0, 0);
  const { W, p } = S;
  const herd = W.herds[hi];
  const K = WILD[herd.kind];
  const st = startNear(herd, 35);
  placePlayer(world, p, st.x, st.z);
  while (S.t < 2) step(S, {});
  // crouch
  step(S, { sneak: true });
  let closest = Infinity;
  let spooked = false;
  while (S.t < 70 && !spooked) {
    const { m, d } = nearest(herd, p);
    closest = Math.min(closest, d);
    if (d < K.scare.sneak + 0.6) break; // close enough: stop there
    // creep (slowly when close and it's looking up)
    const slow = m.state === 'alert' ? 0.45 : 0.8;
    step(S, { camYaw: yawTo(p, m.x, m.z), ay: d < K.scare.sneak * K.alert + 2 ? slow : 1 });
    if (herd.members.some((q) => q.state === 'flee')) spooked = true;
  }
  return { kind: herd.kind, ok: !spooked && closest < K.scare.sneak + 1, closest: +closest.toFixed(1), spooked, t: +S.t.toFixed(1) };
}

// ---------- fuzz ----------
function fuzz(seed, secs) {
  const S = setup(seed, 0, 0);
  const { W, p } = S;
  const herd = W.herds[Math.floor(rnd() * W.herds.length)];
  const st = startNear(herd, 20);
  placePlayer(world, p, st.x, st.z);
  let inp = {};
  let next = 0;
  while (S.t < secs) {
    if (S.t >= next) {
      next = S.t + 0.5 + rnd() * 2.5;
      const r = rnd();
      const target = herd.members[Math.floor(rnd() * herd.members.length)];
      if (r < 0.3) inp = { camYaw: yawTo(p, target.x, target.z), ay: 1, sprint: true };
      else if (r < 0.5) inp = { camYaw: yawTo(p, target.x, target.z), ay: 0.6, sneak: !p.sneak && rnd() < 0.5 };
      else if (r < 0.65) inp = {};
      else if (r < 0.8) inp = { camYaw: rnd() * Math.PI * 2, ay: 1, sprint: rnd() < 0.5, jump: rnd() < 0.3 };
      else inp = { camYaw: yawTo(p, herd.x, herd.z), ay: 1 };
      // (don't wander off for ever)
      if (Math.hypot(p.pos.x - herd.x, p.pos.z - herd.z) > 60) inp = { camYaw: yawTo(p, herd.x, herd.z), ay: 1, sprint: true };
    }
    step(S, inp);
    inp.sneak = false;
    inp.jump = false;
  }
  return S.ev.length;
}

// ---------- run ----------
if (want('careless')) {
  rs = 3;
  const r = [];
  for (let hi = 0; hi < 6; hi++) for (let i = 0; i < Math.max(1, Math.floor(RUNS / 2)); i++) r.push(careless(100 + i * 7 + hi, hi));
  if (VERBOSE) for (const q of r) console.log('  ', JSON.stringify(q));
  for (const kind of ['rabbit', 'deer']) {
    const k = r.filter((q) => q.kind === kind);
    report('careless', `${kind}s: all bolted before a sprinter got close ${k.filter((q) => q.ok).length}/${k.length}   nearest bolt ${Math.min(...k.map((q) => q.closest))} m, never caught (closest ${Math.min(...k.map((q) => q.caught))} m)`, k.every((q) => q.ok));
  }
}
if (want('sneak')) {
  rs = 5;
  const r = [];
  for (let hi = 0; hi < 6; hi++) for (let i = 0; i < Math.max(1, Math.floor(RUNS / 2)); i++) r.push(sneak(200 + i * 7 + hi, hi));
  if (VERBOSE) for (const q of r) console.log('  ', JSON.stringify(q));
  for (const kind of ['rabbit', 'deer']) {
    const k = r.filter((q) => q.kind === kind);
    const good = k.filter((q) => q.ok).length;
    report('sneak', `${kind}s: crept up close ${good}/${k.length}   median ${k.map((q) => q.closest).sort((a, b) => a - b)[Math.floor(k.length / 2)]} m`, good >= k.length * 0.75);
  }
}
if (want('fuzz')) {
  rs = 9;
  let scares = 0;
  for (let i = 0; i < RUNS * 2; i++) scares += fuzz(300 + i, 90);
  report('fuzz', `${RUNS * 2} × 90 s of random play round the animals (${scares} scares)`, true);
}
console.log('problems', JSON.stringify(problems));
for (const [k, v] of Object.entries(firstProblem)) console.log('  first', k, v);
console.log(`stepWildlife ${(stepMs / Math.max(1, stepN)).toFixed(3)} ms avg, ${stepMax.toFixed(2)} ms max`);
const clean = Object.values(problems).every((v) => v === 0);
console.log(allOk && clean ? 'WILDLIFE OK' : 'WILDLIFE PROBLEMS');
process.exit(allOk && clean ? 0 : 1);
