// =============================================================
//  SNEAK TEST — bots play the level in Node (no browser needed)
// =============================================================
//  node games/nobody-goes-outside/tools/sneaktest.mjs [--runs=N] [--only=route,careless,runner,sneak,fuzz] [--verbose]
//
//  route    – a bot walks from Kit's bed to the Shift Gate with the real
//             physics (no Keeper): it must get there, never fall.
//  careless – walks straight up as soon as it leaves the flat: should
//             mostly get CAUGHT.
//  runner   – sprints straight up: should get caught even more.
//  sneak    – waits at the flat door until the Keeper heads into the
//             stores, then walks up: should mostly MAKE IT.
//  fuzz     – random keys for a long time: 0 problems (NaN, falling out,
//             inside walls, through the railing, through the column).
//  Prints NOBODY GOES OUTSIDE OK when everything passes.
// =============================================================

import { createHold, helixY, helixPoint, HOLD, T_LO, T_HI } from '../js/core/hold.js';
import { createPlayer, stepPlayer, place, TUNING, bodyHeight } from '../js/core/physics.js';
import { createKeeper, stepKeeper } from '../js/core/keeper.js';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  }),
);
const RUNS = +(args.runs || 12);
const ONLY = args.only ? String(args.only).split(',') : null;
const VERBOSE = !!args.verbose;
const DT = 1 / 60;
const want = (n) => !ONLY || ONLY.includes(n);

function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The way up: bed → door → bridge → round and round the Coil → gate
function routeFrom(L, fromFlat) {
  const w = [];
  if (fromFlat) w.push({ x: 18.9, z: -2.15 }, { x: 17.5, z: -1.2 }, { x: 14.2, z: -0.2 }, { x: 12.4, z: 0 });
  w.push({ x: 8, z: 0 }, { x: 3.6, z: 0 });
  const tEnd = L.gateUp.t - 0.25;
  for (let t = 0.35; t < tEnd; t += 0.3) w.push(helixPoint(t, 3.2));
  w.push(helixPoint(tEnd, 3.1));
  return w;
}

function steer(p, w, run, crouch) {
  const dx = w.x - p.x, dz = w.z - p.z;
  p.yaw = Math.atan2(-dx, -dz);
  p.input.mz = 1;
  p.input.mx = 0;
  p.input.run = !!run;
  p.crouch = !!crouch;
  return Math.hypot(dx, dz);
}

const atEnd = (L, p) => Math.hypot(p.x - L.endAt.x, p.z - L.endAt.z) < L.endAt.r && Math.abs(p.y - L.endAt.y) < 1.5;

// ---------- problems a body must never have ----------
function problems(L, p) {
  const out = [];
  if (![p.x, p.y, p.z, p.vx, p.vy, p.vz].every(Number.isFinite)) out.push('nan');
  if (p.y < HOLD.P * HOLD.K_LO - 1 || p.y < -1.5) out.push('fell');
  const r = Math.hypot(p.x, p.z);
  if (r < HOLD.R_IN + TUNING.radius - 0.06) out.push('column');
  const head = p.y + bodyHeight(p);
  for (const b of L.boxes) {
    if (b.off) continue;
    if (b.y1 <= p.y + TUNING.stepUp + 0.02 || b.y0 >= head) continue;
    const e = TUNING.radius - 0.08;
    if (p.x > b.x0 - e && p.x < b.x1 + e && p.z > b.z0 - e && p.z < b.z1 + e) {
      // corners are round: measure properly
      const cx = Math.max(b.x0, Math.min(b.x1, p.x)), cz = Math.max(b.z0, Math.min(b.z1, p.z));
      if (Math.hypot(p.x - cx, p.z - cz) < e) out.push('inside:' + (b.look || 'wall'));
    }
  }
  // outside the stair railing but not on a bridge or in a room
  if (r > HOLD.R_OUT + 0.08 && r < HOLD.R_WALL - 0.5) {
    let onBridge = false;
    for (const br of L.bridges) {
      const s = p.x * br.ax + p.z * br.az, w = -p.x * br.az + p.z * br.ax;
      if (s > 0 && Math.abs(w) < HOLD.BW / 2 && Math.abs(p.y - br.y) < 1.2) onBridge = true;
    }
    if (!onBridge) out.push('railing');
  }
  return out;
}

const results = [];
const report = (name, ok, msg) => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(9)} ${msg}`);
};

// ---------- route ----------
if (want('route')) {
  const L = createHold();
  L.flatDoor.off = true;
  const p = createPlayer(L.spawn.x, L.spawn.y, L.spawn.z, L.spawn.yaw);
  const route = routeFrom(L, true);
  let i = 0, t = 0, bad = [], stuck = 0, last = { x: p.x, z: p.z };
  while (t < 120 && !atEnd(L, p)) {
    if (i < route.length && steer(p, route[i], false) < 0.6) i++;
    if (i >= route.length) steer(p, L.endAt, false);
    stepPlayer(p, L, DT);
    t += DT;
    bad.push(...problems(L, p));
    if (Math.floor(t * 60) % 60 === 0) {
      if (Math.hypot(p.x - last.x, p.z - last.z) < 0.3) stuck++;
      last = { x: p.x, z: p.z };
    }
  }
  bad = [...new Set(bad)];
  report('route', atEnd(L, p) && !bad.length, `${atEnd(L, p) ? 'reached the gate' : 'did NOT reach the gate'} in ${t.toFixed(1)} s · y ${p.y.toFixed(2)} · stuck ${stuck} s · ${bad.length ? 'problems: ' + bad.join(', ') : 'no problems'}`);
}

// ---------- the Keeper runs ----------
function sneakRun(seed, mode) {
  const L = createHold();
  L.flatDoor.off = true;
  const rng = mulberry32(seed);
  const K = createKeeper(L, rng);
  // the Keeper's beat starts somewhere random
  const pre = rng() * 60;
  for (let t = 0; t < pre; t += DT) stepKeeper(K, null, L, DT);
  const p = createPlayer(L.outside.x, 0, 0, Math.PI / 2);
  const route = routeFrom(L, false);
  let i = 0, t = 0, go = mode !== 'sneak', caught = false, huh = 0, waited = 0;
  while (t < 180) {
    if (!go) {
      // a patient player watches the lamp: go when it heads into the stores
      p.input.mz = 0;
      p.crouch = true;
      waited += DT;
      const st = K.path.order[K.leg];
      if (K.state === 'walk' && st === 2 && K.z > 9) go = true;
    } else {
      if (i < route.length && steer(p, route[i], mode === 'runner', false) < 0.6) i++;
      if (i >= route.length) steer(p, L.endAt, mode === 'runner');
    }
    stepPlayer(p, L, DT);
    stepKeeper(K, p, L, DT);
    t += DT;
    for (const e of K.events) {
      if (e.type === 'caught') caught = true;
      if (e.type === 'huh' || e.type === 'heard') huh++;
    }
    if (caught || atEnd(L, p)) break;
  }
  if (VERBOSE) console.log(`   ${mode} seed ${seed}: ${caught ? 'CAUGHT' : atEnd(L, p) ? 'made it' : 'timeout'} t=${t.toFixed(1)} waited=${waited.toFixed(1)} huh=${huh} keeper=${K.state} s=${K.s.toFixed(1)}`);
  return { caught, made: !caught && atEnd(L, p), huh };
}

for (const [mode, rule] of [
  ['careless', (made) => made <= 0.5],
  ['runner', (made) => made <= 0.35],
  ['sneak', (made) => made >= 0.75],
]) {
  if (!want(mode)) continue;
  let made = 0, caught = 0, huh = 0;
  for (let r = 0; r < RUNS; r++) {
    const res = sneakRun(1000 + r * 77, mode);
    made += res.made;
    caught += res.caught;
    huh += res.huh;
  }
  const share = made / RUNS;
  report(mode, rule(share), `made it ${made}/${RUNS} · caught ${caught} · "?" moments ${huh}`);
}

// ---------- fuzz ----------
if (want('fuzz')) {
  const L = createHold();
  L.flatDoor.off = true;
  const rng = mulberry32(7);
  const counts = {};
  let steps = 0;
  const starts = [L.spawn, L.outside, { ...helixPoint(2.5), yaw: 0 }, { ...helixPoint(HOLD.A + 0.1), yaw: 1 }, { x: 0, y: HOLD.P, z: 16, yaw: 0 }, { ...helixPoint(2 * HOLD.A), yaw: 2 }];
  for (let r = 0; r < RUNS * 2; r++) {
    const s0 = starts[r % starts.length];
    const p = createPlayer(s0.x, s0.y, s0.z, s0.yaw);
    place(p, s0.x, s0.y, s0.z, s0.yaw);
    for (let t = 0; t < 60; t += DT) {
      if (rng() < 0.04) {
        p.input.mx = Math.round(rng() * 2 - 1);
        p.input.mz = rng() < 0.75 ? 1 : Math.round(rng() * 2 - 1);
        p.input.run = rng() < 0.4;
        p.crouch = rng() < 0.2;
      }
      if (rng() < 0.02) p.input.jump = true;
      p.yaw += (rng() - 0.5) * 0.3;
      stepPlayer(p, L, DT);
      steps++;
      for (const b of problems(L, p)) counts[b] = (counts[b] || 0) + 1;
      if (p.events.some((e) => e.type === 'fell')) counts.fellEvent = (counts.fellEvent || 0) + 1;
    }
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  report('fuzz', total === 0, `${steps} steps · ${total ? JSON.stringify(counts) : '0 problems'}`);
}

void helixY;
void T_LO;
void T_HI;
const ok = results.every((r) => r.ok);
console.log(ok ? '\nNOBODY GOES OUTSIDE OK' : '\nSOMETHING IS WRONG');
process.exit(ok ? 0 : 1);
