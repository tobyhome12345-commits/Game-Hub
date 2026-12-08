// Wildreach fox test (Node): can you befriend the fox fairly, and is it a good friend?
// Run: node games/wildreach/tools/foxtest.mjs [--verbose] [--only=befriend,careless,follow,sit,hide,seeds,growl,fuzz] [--runs=N] [--region=frostpeak]
//
//  --region=frostpeak  the arctic fox: its den by Arrival Vale, the run round the vale (befriend, careless,
//                      follow, sit, fuzz; there's no lake swim / cliff glide / gloom / Sun Seeds there)
//
//  befriend  pick berries, then creep up crouched and toss / hand them over: friends in 3 visits
//  careless  walking (upright) or running up to it: it bolts, every time, and never comes to you
//  follow    a run across the meadow, round ruins, up a wall and a glide off the cliff: it keeps up
//            (trots behind you, catches up, pops back near you out of sight when left far behind)
//  sit       stop: it sits by you, lies down after a while; pet it (E)
//  hide      a gloom fight near you: it runs off and hides, never near the creatures
//  seeds     stop near each Sun Seed: the fox sniffs it out and digs it up (every one of the 9)
//  growl     walk toward a gloom camp: the fox growls before anything there notices you
//  fuzz      random play with your fox: never NaN, floating / sinking, in water, inside things,
//            jumping about (except a pop), stuck far behind
import { createWorld } from '../js/core/world.js';
import { attachTrunks } from '../js/core/plants.js';
import { createPlayer, stepPlayer, placePlayer, waterDepth } from '../js/core/player.js';
import { createCombat, stepCombat } from '../js/core/combat.js';
import { createGloom, stepGloom, warmGloom } from '../js/core/creatures.js';
import { startUse, startToss } from '../js/core/actions.js';
import { createFox, stepFox, foxPrompt, foxUse, placeFox, berryBush, foxDen, FOX } from '../js/core/fox.js';
import { spotNear } from '../js/core/walker.js';
import { propPush } from '../js/core/colliders.js';
import { groundHeight, START, cliffZ, setRegion } from '../js/core/terrain.js';

const args = process.argv.slice(2);
const VERBOSE = args.includes('--verbose');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const RUNS = +((args.find((a) => a.startsWith('--runs=')) || '').slice(7) || 8);
const REGION = (args.find((a) => a.startsWith('--region=')) || '').slice(9) || 'hearthmeadow';
const HOME = REGION === 'hearthmeadow';
const DT = 1 / 60;
setRegion(REGION);
const world = createWorld();
attachTrunks(world);
const A = { startUse, startToss };
// (everything is placed round the meadow's START, or where you arrive in another region)
const ORIGIN = HOME ? START : world.spawn;
const L = (x, z) => ({ x: ORIGIN.x + x, z: ORIGIN.z + z });
const DEN = () => (HOME ? L(FOX.den.x, FOX.den.z) : foxDen(world));
const yawTo = (p, x, z) => Math.atan2(-(x - p.pos.x), -(z - p.pos.z));
let rs = 1;
const rnd = () => ((rs = (rs * 16807) % 2147483647) - 1) / 2147483646;
const BASE = { ax: 0, ay: 0, camPitch: 0.28, sprint: false, jump: false, drop: false, attack: false, charge: false, chargeHeld: false, roll: false, sneak: false, aim: false, aimHeld: false, use: false, useHeld: false };
const want = (name) => !ONLY.length || ONLY.includes(name);

const problems = { nan: 0, ground: 0, water: 0, inside: 0, jump: 0, stuck: 0 };
const firstProblem = {};
let stepMs = 0;
let stepMax = 0;
let stepN = 0;
function flag(kind, msg) {
  problems[kind]++;
  if (!firstProblem[kind]) firstProblem[kind] = msg;
  if (VERBOSE && problems[kind] < 4) console.log('  !', kind, msg);
}

function setup(seed, x, z, yaw, save = {}, gloom = false) {
  const F = createFox(world, save, seed);
  const p = createPlayer(world, x, z);
  p.yaw = yaw;
  p.staff = true;
  const cb = createCombat();
  let G = null;
  if (gloom) {
    G = createGloom(world, {}, seed);
    G.hasStaff = true;
    while (!warmGloom(world, G));
  }
  return { F, p, cb, G, t: 0, ev: [], pops: 0, far: 0 };
}

const _o = { nx: 0, nz: 0 };
function insideSomething(f) {
  const r = FOX.r * 0.55;
  for (const t of world.trunks(f.x, f.z)) if (propPush(t, f.x, f.z, f.y + 0.25, r, _o) > 0.08) return t.kind || t.shape;
  for (const b of world.boxes) {
    if (b.y + b.hy < f.y + 0.35 || b.y - b.hy > f.y + 0.9) continue;
    const dx = f.x - b.x;
    const dz = f.z - b.z;
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    if (Math.abs(lx) < b.hx + r - 0.08 && Math.abs(lz) < b.hz + r - 0.08) return 'block';
  }
  return null;
}

function step(S, inp) {
  const { F, p, cb, G } = S;
  Object.assign(p.input, BASE, inp);
  stepPlayer(world, p, DT);
  stepCombat(world, cb, p, DT);
  if (G) stepGloom(world, G, p, DT, cb);
  const t0 = performance.now();
  stepFox(F, p, DT, G);
  const ms = performance.now() - t0;
  stepMs += ms;
  stepMax = Math.max(stepMax, ms);
  stepN++;
  S.t += DT;
  p.events.length = 0;
  if (G) G.events.length = 0;
  let popped = false;
  for (const e of F.events) {
    S.ev.push({ ...e, t: S.t });
    if (e.type === 'foxPop') {
      S.pops++;
      popped = true;
    }
  }
  F.events.length = 0;
  // ---- checks ----
  const f = F.fox;
  const where = `${f.state} (${f.x.toFixed(1)}, ${f.y.toFixed(1)}, ${f.z.toFixed(1)}) t=${S.t.toFixed(1)}`;
  if (!Number.isFinite(f.x + f.y + f.z + f.yaw + f.vx + f.vz)) flag('nan', where);
  if (Math.abs(f.y - groundHeight(f.x, f.z)) > 0.02) flag('ground', where);
  if (waterDepth(f.x, f.z) > 0.45) flag('water', where);
  const ins = insideSomething(f);
  if (ins) flag('inside', `${where} in ${ins}`);
  if (!popped && Math.hypot(f.x - f.px, f.z - f.pz) > 0.4) flag('jump', `${where} moved ${Math.hypot(f.x - f.px, f.z - f.pz).toFixed(2)} m`);
}

// walk / run / sneak toward (x, z)
const toward = (S, x, z, extra = {}) => ({ camYaw: yawTo(S.p, x, z), ay: 1, ...extra });
// a toggle press (sneak) only when it needs to change
const sneakTo = (S, on) => (S.p.sneak !== on && S.p.state === 'ground' && !S.p.act ? { sneak: true } : {});

// the nearest unpicked berry bush to (x, z), searching outward (null if none within R m)
function findBush(F, x, z, R = 60) {
  for (let r = 4; r <= R; r += 4) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const b = berryBush(F, x + Math.sin(a) * r, z + Math.cos(a) * r);
      if (b) return b;
    }
  }
  // (bushes are sparser in the snow: then a closer look, every 3 m out to R)
  let best = null;
  let bd = Infinity;
  for (let i = -R; i <= R; i += 3) {
    for (let j = -R; j <= R; j += 3) {
      const b = i * i + j * j <= R * R && berryBush(F, x + i, z + j);
      const d = b ? Math.hypot(b.x - x, b.z - z) : Infinity;
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
  }
  return best;
}

// go and pick berries till we have n
function gather(S, n, limit = 120) {
  const { F, p } = S;
  const t0 = S.t;
  let bush = null;
  while (F.berries < n && S.t - t0 < limit) {
    if (!bush || F.picked.has(bush.key)) bush = findBush(F, p.pos.x, p.pos.z);
    if (!bush) return false;
    const pr = foxPrompt(F, p);
    if (pr && pr.kind === 'berry') {
      foxUse(F, p, pr, A);
      step(S, { camYaw: p.input.camYaw });
      continue;
    }
    if (p.act) step(S, { camYaw: p.input.camYaw });
    else step(S, toward(S, bush.x, bush.z, sneakTo(S, false)));
  }
  return F.berries >= n;
}

// ---------- befriend: berries, crouch, creep in, wait, toss; three visits ----------
function befriend(seed, quiet = false) {
  const den = DEN();
  const a0 = rnd() * Math.PI * 0.8 + Math.PI * 0.1; // (from the meadow side: east)
  const S = setup(seed, den.x + Math.sin(a0) * 45, den.z + Math.cos(a0) * 45 * 0.6, 0);
  const { F, p } = S;
  if (!gather(S, 4)) return { ok: false, why: 'no berries', t: S.t };
  const flees0 = S.ev.filter((e) => e.type === 'foxFlee').length;
  // walk over to ~25 m from the fox, then crouch and creep to ~15 m, then keep still
  let phase = 'walk';
  let tossAt = 0;
  while (S.t < 400 && !F.friend) {
    const f = F.fox;
    const d = Math.hypot(f.x - p.pos.x, f.z - p.pos.z);
    if (F.berries < 1 && !F.flying && !F.landed && f.state !== 'eat' && f.state !== 'nibble' && f.state !== 'fetch') {
      phase = 'walk';
      gather(S, 3);
      continue;
    }
    if (phase === 'walk') {
      if (d < 26) phase = 'creep';
      else step(S, toward(S, f.x, f.z, sneakTo(S, false)));
    } else if (phase === 'creep') {
      if (d < 15) phase = 'still';
      else step(S, toward(S, f.x, f.z, sneakTo(S, true)));
    } else {
      // keep still and crouched; toss / hand over the berry when it's sitting there waiting
      const pr = foxPrompt(F, p);
      if (pr && (pr.kind === 'toss' || pr.kind === 'feed') && S.t > tossAt) {
        foxUse(F, p, pr, A);
        tossAt = S.t + 1.5;
        step(S, { camYaw: yawTo(p, f.x, f.z) });
      } else if (f.state === 'wait' && F.trust < FOX.trust - 1 && d > FOX.visit[F.trust] + 2.5) {
        // (it's further off than a toss: creep a little nearer)
        step(S, toward(S, f.x, f.z, sneakTo(S, true)));
      } else if (f.state === 'wait' && F.trust >= FOX.trust - 1 && d > FOX.pet + 0.3) {
        step(S, toward(S, f.x, f.z, sneakTo(S, true)));
      } else if (f.state === 'roam' && d > 18) {
        // (it wandered off: follow at a creep)
        step(S, toward(S, f.x, f.z, sneakTo(S, true)));
      } else step(S, { camYaw: yawTo(p, f.x, f.z), ...sneakTo(S, true) });
    }
  }
  const flees = S.ev.filter((e) => e.type === 'foxFlee').length - flees0;
  return { ok: F.friend, t: S.t, flees, visits: S.ev.filter((e) => e.type === 'foxEat').length };
}

// ---------- careless: walk up upright / run at it with berries ----------
function careless(seed, run) {
  const den = DEN();
  const S = setup(seed, den.x + 40, den.z + (rnd() - 0.5) * 20, 0, { berries: 4 });
  const { F, p } = S;
  let came = 0;
  let fled = 0;
  while (S.t < 90) {
    const f = F.fox;
    step(S, toward(S, f.x, f.z, { sprint: run }));
    if (f.state === 'wait' || f.state === 'come') came++;
    if (f.state === 'flee') fled = 1;
    if (F.trust > 0) break;
  }
  return { ok: fled && !F.trust && came === 0, fled, trust: F.trust, came };
}

// ---------- follow: a run across the meadow with a friend fox ----------
const ROUTE = [
  { ...L(10, 20), mode: 'walk' },
  { ...L(40, 60), mode: 'run' },
  { ...L(70, 30), mode: 'sprint' },
  { ...L(60, -20), mode: 'walk' },
  { ...L(20, -60), mode: 'run' },
  { ...L(-30, -60), mode: 'sprint' },
  { ...L(-60, -10), mode: 'run' },
  { ...L(-30, 30), mode: 'walk' },
  { ...L(0, 5), mode: 'sprint' },
];
function follow(seed) {
  const st = L(0, 8);
  const S = setup(seed, st.x, st.z, 0, { friend: true, trust: 3 });
  const { F, p } = S;
  placeFox(F, st.x + 2, st.z + 2);
  const ds = [];
  let leg = 0;
  let farT = 0;
  let farMax = 0;
  const off = (rnd() - 0.5) * 10;
  while (S.t < 300 && leg < ROUTE.length) {
    const w = ROUTE[leg];
    const tx = w.x + off * 0.3;
    const tz = w.z + off * 0.3;
    if (Math.hypot(tx - p.pos.x, tz - p.pos.z) < 2) {
      leg++;
      continue;
    }
    step(S, toward(S, tx, tz, { sprint: w.mode === 'sprint', ay: w.mode === 'walk' ? 0.45 : 1 }));
    const f = F.fox;
    const d = Math.hypot(f.x - p.pos.x, f.z - p.pos.z);
    ds.push(d);
    if (d > 15) farT += DT;
    else {
      farMax = Math.max(farMax, farT);
      farT = 0;
    }
  }
  farMax = Math.max(farMax, farT);
  ds.sort((a, b) => a - b);
  const med = ds[Math.floor(ds.length / 2)];
  const p90 = ds[Math.floor(ds.length * 0.9)];
  // then climb the broken wall and glide off the cliff path: it waits, then catches up
  return { ok: leg >= ROUTE.length && med < 6 && p90 < 13 && farMax < 8, med, p90, farMax, pops: S.pops, t: S.t };
}

// climb + glide: the fox can't follow, so it waits / pops back to you after you land
// (the same climb as movetest: up Sunward Cliff at local x 112, then glide south off the top)
function climbGlide(seed) {
  const st = L(112 + (rnd() - 0.5) * 2, cliffZ(112).z1 + 6);
  const S = setup(seed, st.x, st.z, 0, { friend: true, trust: 3 });
  const { F, p } = S;
  placeFox(F, st.x + 2, st.z + 3);
  const run = (secs, inp, until) => {
    const t0 = S.t;
    while (S.t - t0 < secs) {
      step(S, { ...inp });
      if (until && until()) return true;
    }
    return false;
  };
  run(4, { ay: 1, camYaw: 0 }, () => p.state === 'climb');
  run(25, { ay: 1, camYaw: 0 }, () => p.state === 'ground' || p.state === 'air');
  run(8, {}, () => p.stamina >= p.staminaMax - 0.01 && !p.winded);
  run(10, { ay: 1, camYaw: 0 }, () => p.state === 'climb');
  run(30, { ay: 1, camYaw: 0 }, () => {
    if (p.state === 'climb' && p.climb.jumpT <= 0 && p.stamina > 40 && rnd() < 0.05) p.input.jump = true;
    return p.state !== 'climb' && p.state !== 'mantle';
  });
  const top = p.pos.y;
  run(0.4, { ay: 1, camYaw: Math.PI });
  run(6, { ay: 1, camYaw: Math.PI }, () => p.state === 'air');
  run(0.25, { ay: 1, camYaw: Math.PI });
  run(0.02, { ay: 1, camYaw: Math.PI, jump: true });
  const glided = run(40, { ay: 1, camYaw: Math.PI }, () => p.state !== 'glide');
  run(3, {}, () => p.state === 'ground' || p.state === 'swim');
  const t0 = S.t;
  const far = Math.hypot(F.fox.x - p.pos.x, F.fox.z - p.pos.z);
  const back = run(20, { camYaw: Math.PI }, () => Math.hypot(F.fox.x - p.pos.x, F.fox.z - p.pos.z) < 5);
  return { ok: back && top > groundHeight(st.x, st.z) + 15, climbed: (top - groundHeight(st.x, st.z)).toFixed(1), far: far.toFixed(0), catch: S.t - t0, pops: S.pops, state: F.fox.state };
}

// swim across Mirror Lake to the island: the fox can't swim, so it pops over to you (out of sight)
function lake(seed) {
  const st = { x: START.x + 115, z: START.z + 40 + (rnd() - 0.5) * 6 };
  const S = setup(seed, st.x, st.z, -Math.PI / 2, { friend: true, trust: 3 });
  const { F, p } = S;
  placeFox(F, st.x - 2, st.z + 2);
  let swam = 0;
  while (S.t < 90) {
    step(S, { camYaw: -Math.PI / 2, ay: 1 });
    if (p.state === 'swim') swam += DT;
    if (swam > 5 && p.state === 'ground' && p.pos.x > START.x + 240) break;
  }
  // (up onto dry land: the island's middle, or on along the far shore)
  const isle = { x: START.x + 255, z: START.z + 52 };
  const goIsle = Math.hypot(isle.x - p.pos.x, isle.z - p.pos.z) < 25;
  for (let i = 0; i < 150; i++) step(S, goIsle ? toward(S, isle.x + 3, isle.z - 4) : { camYaw: -Math.PI / 2, ay: 1 });
  const t0 = S.t;
  while (S.t - t0 < 15 && Math.hypot(F.fox.x - p.pos.x, F.fox.z - p.pos.z) > 8) step(S, { camYaw: -Math.PI / 2 });
  const d = Math.hypot(F.fox.x - p.pos.x, F.fox.z - p.pos.z);
  return { ok: swam > 5 && d < 8 && S.pops > 0, swam: swam.toFixed(0), back: (S.t - t0).toFixed(1), d: d.toFixed(1), pops: S.pops };
}

// ---------- sit / lie / pet ----------
function sit(seed) {
  const st = L(-10 + rnd() * 20, 10 + rnd() * 10);
  const S = setup(seed, st.x, st.z, 0, { friend: true, trust: 3 });
  const { F, p } = S;
  placeFox(F, st.x + 3, st.z + 3);
  // walk a bit, then stop
  while (S.t < 4) step(S, { camYaw: 0.5, ay: 0.6 });
  const stopAt = S.t;
  let satAt = -1;
  let satD = 9;
  let layAt = -1;
  while (S.t < stopAt + 25) {
    step(S, { camYaw: 0.5 });
    if (satAt < 0 && F.fox.state === 'sit') {
      satAt = S.t - stopAt;
      satD = Math.hypot(F.fox.x - p.pos.x, F.fox.z - p.pos.z);
    }
    if (layAt < 0 && F.fox.state === 'lie') layAt = S.t - stopAt;
  }
  // pet it
  let petted = false;
  for (let i = 0; i < 600 && !petted; i++) {
    const pr = foxPrompt(F, p);
    if (pr && pr.kind === 'pet') foxUse(F, p, pr, A);
    else if (!p.act) {
      const f = F.fox;
      step(S, toward(S, f.x, f.z, { ay: 0.4 }));
      continue;
    }
    step(S, { camYaw: p.input.camYaw });
    petted = S.ev.some((e) => e.type === 'foxPet');
  }
  // (it should sit within reach for a pat, without you walking over)
  return { ok: satAt > 0 && satAt < 4 && satD < FOX.pet && layAt > 10 && petted, satAt, satD, layAt, petted };
}

// ---------- hide: a fight near you ----------
function hide(seed) {
  // the lone Gloomling on the cliff path: walk up to it and fight, the fox should keep well away
  const S = setup(seed, 0, 0, 0, { friend: true, trust: 3 }, true);
  const { F, p, G } = S;
  const c = G.list.find((q) => q.camp.id === 'path');
  const st = { x: c.x + 14, z: c.z + 10 };
  placePlayer(world, p, st.x, st.z);
  placeFox(F, st.x + 2, st.z + 2);
  let near = 0;
  let hid = false;
  let fightT = 0;
  while (S.t < 60 && !c.dead) {
    const d = Math.hypot(c.x - p.pos.x, c.z - p.pos.z);
    const fight = d < 3.2;
    step(S, { camYaw: yawTo(p, c.x, c.z), ay: fight ? 0 : 1, attack: fight && S.t % 0.5 < DT, roll: c.state === 'windup' && c.t > 0.25 });
    if (FIGHT_STATES.has(c.state)) fightT += DT;
    if (F.fox.state === 'hide') hid = true;
    if (Math.hypot(c.x - F.fox.x, c.z - F.fox.z) < 4) near += DT;
  }
  return { ok: hid && near < 1 && fightT > 1, hid, near, fightT, beaten: c.dead };
}
const FIGHT_STATES = new Set(['chase', 'windup', 'lunge', 'recover']);

// ---------- Sun Seeds: stop 8 m from each one; the fox must find it and dig it up ----------
function seeds(seed) {
  const S = setup(seed, 0, 0, 0, { friend: true, trust: 3 });
  const { F, p } = S;
  const res = [];
  for (const s of world.seeds) {
    const a = rnd() * Math.PI * 2;
    const st = spotNear(world, s.x + Math.sin(a) * 8, s.z + Math.cos(a) * 8, 0.5, 6, s) || { x: s.x + 3, z: s.z };
    placePlayer(world, p, st.x, st.z);
    placeFox(F, st.x + 1.5, st.z + 1.5);
    const t0 = S.t;
    let dugAt = -1;
    let digD = 9;
    while (S.t - t0 < 25 && dugAt < 0) {
      step(S, { camYaw: yawTo(p, s.x, s.z) });
      if (F.fox.state === 'dig') digD = Math.min(digD, Math.hypot(F.fox.x - s.x, F.fox.z - s.z));
      if (S.ev.some((e) => e.type === 'seedDug' && e.id === s.id)) dugAt = S.t - t0;
    }
    res.push({ id: s.id, dugAt: +dugAt.toFixed(1), digD: +digD.toFixed(2) });
  }
  return res;
}

// ---------- growl: walk from the Waystone side toward a camp; the fox should growl before you're noticed ----------
function growl(seed, campId) {
  const S = setup(seed, 0, 0, 0, { friend: true, trust: 3 }, true);
  const { F, p, G } = S;
  const camp = G.camps.find((c) => c.id === campId);
  const guards = G.list.filter((c) => c.camp === camp);
  const ws = world.waystone;
  const dl = Math.hypot(ws.x - camp.x, ws.z - camp.z);
  const st = spotNear(world, camp.x + ((ws.x - camp.x) / dl) * 60, camp.z + ((ws.z - camp.z) / dl) * 60, 0.5, 10) || { x: camp.x + 60, z: camp.z };
  placePlayer(world, p, st.x, st.z);
  placeFox(F, st.x + 1.5, st.z + 1.5);
  let growlD = -1;
  let spotted = false;
  while (S.t < 45 && growlD < 0 && !spotted) {
    step(S, { camYaw: yawTo(p, camp.x, camp.z), ay: 1 });
    if (S.ev.some((e) => e.type === 'foxGrowl')) growlD = Math.min(...guards.map((c) => Math.hypot(c.x - p.pos.x, c.z - p.pos.z)));
    if (guards.some((c) => c.spot >= 1)) spotted = true;
  }
  return { camp: campId, ok: growlD > 0 && !spotted, growlD: +growlD.toFixed(1), spotted, t: +S.t.toFixed(1) };
}

// ---------- fuzz ----------
function fuzz(seed, secs) {
  const st = L((rnd() - 0.5) * 120, (rnd() - 0.5) * 120);
  const S = setup(seed, st.x, st.z, 0, { friend: true, trust: 3 });
  const { F, p } = S;
  placeFox(F, st.x + 2, st.z);
  let inp = {};
  let farT = 0;
  let worst = 0;
  while (S.t < secs) {
    if (S.t % 1.5 < DT) {
      inp = { camYaw: rnd() * Math.PI * 2, ay: rnd() < 0.8 ? 1 : 0, ax: rnd() < 0.2 ? rnd() * 2 - 1 : 0, sprint: rnd() < 0.4, jump: rnd() < 0.1, sneak: rnd() < 0.1, roll: rnd() < 0.05 };
      // (and stay round the meadow)
      if (Math.hypot(p.pos.x - ORIGIN.x, p.pos.z - ORIGIN.z) > 140) inp.camYaw = yawTo(p, ORIGIN.x, ORIGIN.z);
    }
    step(S, inp);
    inp.jump = inp.sneak = inp.roll = false;
    const f = F.fox;
    if (p.state === 'ground' && Math.hypot(f.x - p.pos.x, f.z - p.pos.z) > 45) farT += DT;
    else farT = 0;
    worst = Math.max(worst, farT);
  }
  if (worst > 8) flag('stuck', `fox left > 45 m behind for ${worst.toFixed(1)} s`);
  return { pops: S.pops };
}

// ---------- run it all ----------
const out = [];
let allOk = true;
const report = (name, line, ok) => {
  console.log(`${name.padEnd(9)} ${line}`);
  if (!ok) allOk = false;
};
if (want('befriend')) {
  rs = 11;
  const r = [];
  for (let i = 0; i < RUNS; i++) r.push(befriend(100 + i));
  const ok = r.filter((q) => q.ok);
  if (VERBOSE) for (const q of r) console.log('  ', JSON.stringify(q));
  report('befriend', `friends ${ok.length}/${RUNS}   avg ${(ok.reduce((s, q) => s + q.t, 0) / Math.max(1, ok.length)).toFixed(0)} s   flees ${r.reduce((s, q) => s + (q.flees || 0), 0)}`, ok.length === RUNS);
}
if (want('careless')) {
  rs = 12;
  for (const run of [false, true]) {
    const r = [];
    for (let i = 0; i < RUNS; i++) r.push(careless(200 + i, run));
    if (VERBOSE) for (const q of r) console.log('  ', JSON.stringify(q));
    report('careless', `${run ? 'running' : 'walking'} up to it: bolted and never came ${r.filter((q) => q.ok).length}/${RUNS}`, r.every((q) => q.ok));
  }
}
if (want('follow')) {
  rs = 13;
  const r = [];
  for (let i = 0; i < RUNS; i++) r.push(follow(300 + i));
  if (VERBOSE) for (const q of r) console.log('  ', JSON.stringify(q));
  const med = r.map((q) => q.med).sort((a, b) => a - b);
  report('follow', `kept up ${r.filter((q) => q.ok).length}/${RUNS}   distance median ${med[Math.floor(med.length / 2)].toFixed(1)} m  worst p90 ${Math.max(...r.map((q) => q.p90)).toFixed(1)} m  longest > 15 m ${Math.max(...r.map((q) => q.farMax)).toFixed(1)} s  pops ${r.reduce((s, q) => s + q.pops, 0)}`, r.every((q) => q.ok));
}
if (want('follow') && HOME) {
  const g = [];
  for (let i = 0; i < Math.min(RUNS, 4); i++) g.push(climbGlide(350 + i));
  if (VERBOSE) for (const q of g) console.log('  ', JSON.stringify(q));
  const w = [];
  for (let i = 0; i < Math.min(RUNS, 4); i++) w.push(lake(370 + i));
  if (VERBOSE) for (const q of w) console.log('  ', JSON.stringify(q));
  report('follow', `swim across Mirror Lake: it pops over to you ${w.filter((q) => q.ok).length}/${w.length}`, w.every((q) => q.ok));
  report('follow', `climb + glide off the cliff: back by your side ${g.filter((q) => q.ok).length}/${g.length}   avg ${(g.filter((q) => q.ok).reduce((s, q) => s + q.catch, 0) / Math.max(1, g.filter((q) => q.ok).length)).toFixed(1)} s after landing`, g.every((q) => q.ok));
}
if (want('sit')) {
  rs = 14;
  const r = [];
  for (let i = 0; i < RUNS; i++) r.push(sit(400 + i));
  if (VERBOSE) for (const q of r) console.log('  ', JSON.stringify(q));
  report('sit', `sat ${r.filter((q) => q.satAt > 0).length}/${RUNS} (avg ${(r.reduce((s, q) => s + q.satAt, 0) / RUNS).toFixed(1)} s, ${(r.reduce((s, q) => s + q.satD, 0) / RUNS).toFixed(2)} m away)  lay down ${r.filter((q) => q.layAt > 0).length}/${RUNS}  petted ${r.filter((q) => q.petted).length}/${RUNS}`, r.every((q) => q.ok));
}
if (want('hide') && HOME) {
  rs = 15;
  const r = [];
  for (let i = 0; i < Math.min(RUNS, 6); i++) r.push(hide(500 + i));
  if (VERBOSE) for (const q of r) console.log('  ', JSON.stringify(q));
  report('hide', `hid from the fight ${r.filter((q) => q.ok).length}/${r.length}   most time within 4 m of the creature ${Math.max(...r.map((q) => q.near)).toFixed(1)} s`, r.every((q) => q.ok));
}
if (want('seeds') && HOME) {
  rs = 17;
  const r = seeds(700);
  if (VERBOSE) for (const q of r) console.log('  ', JSON.stringify(q));
  const got = r.filter((q) => q.dugAt > 0);
  report('seeds', `dug up ${got.length}/${r.length}   avg ${(got.reduce((a, q) => a + q.dugAt, 0) / Math.max(1, got.length)).toFixed(1)} s after you stop 8 m away   digging at most ${Math.max(...r.map((q) => q.digD)).toFixed(2)} m from the spot`, r.every((q) => q.dugAt > 0 && q.dugAt < 15 && q.digD < 0.6));
}
if (want('growl') && HOME) {
  rs = 18;
  const r = [];
  for (const id of ['path', 'forest', 'ledge', 'needle', 'watch']) r.push(growl(800, id));
  if (VERBOSE) for (const q of r) console.log('  ', JSON.stringify(q));
  report('growl', `growled before being noticed ${r.filter((q) => q.ok).length}/${r.length}   at ${r.map((q) => `${q.camp} ${q.growlD} m`).join(', ')}`, r.every((q) => q.ok));
}
if (want('fuzz')) {
  rs = 16;
  let pops = 0;
  const n = Math.max(4, RUNS);
  for (let i = 0; i < n; i++) pops += fuzz(600 + i, 90).pops;
  report('fuzz', `${n} × 90 s of random play with your fox (${pops} pops)`, true);
}
console.log('problems', JSON.stringify(problems));
for (const [k, v] of Object.entries(firstProblem)) console.log('  first', k, v);
console.log(`stepFox ${(stepMs / Math.max(1, stepN)).toFixed(3)} ms avg, ${stepMax.toFixed(2)} ms max`);
const clean = Object.values(problems).every((v) => v === 0);
console.log(allOk && clean ? `FOX OK${HOME ? '' : ` (${REGION})`}` : 'FOX PROBLEMS');
process.exit(allOk && clean ? 0 : 1);
