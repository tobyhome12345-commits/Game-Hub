// =============================================================
//  BATTLE TEST — tandem drift battles work with every car (no DOM)
// =============================================================
//  node games/turbo-drift/tools/battletest.mjs [--car=id,id] [--course=id,id] [--only=route,rival,ladder,single,battle,judge,bump,speed] [--verbose]
//
//  route   every course runs down real streets, both start spots are clear
//  rival   the rival bot drives every course in every car, dry AND wet:
//          finishes, ≤ 1 wall hit, sideways (≥ 25°) through every corner
//  battle  full battles (you = a second copy of the bot): both runs happen,
//          the chaser stays close (proximity marks), few contacts, a winner
//  judge   a grip-only driver, a far-back chaser and a rammer all score
//          lower than a clean drifter; a leader that stops loses the run
//          (and the rival waits behind it, no shoving)
//  bump    random shoving right next to the rival: no NaN, nobody pushed
//          into a wall, no pops
//  speed   stepBattle (rival physics + bot + judging) < 0.15 ms
//  Prints BATTLE OK when everything passes.
// =============================================================

import { createSim, stepSim, STEP } from '../js/core/sim.js';
import { placeCar } from '../js/core/car.js';
import { TRACK, blocked } from '../js/core/track.js';
import { CARS } from '../js/core/cars.js';
import { wetness } from '../js/core/surface.js';
import { DEFAULTS } from '../js/ui/settings.js';
import { BATTLES, JUDGE, RIVALS, battlePath, createPilot, pilotInput, createBattle, startRun, stepBattle, progress } from '../js/core/battle.js';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));
const V = !!args.verbose;
const only = args.only ? String(args.only).split(',') : null;
const want = (n) => !only || only.includes(n);
const carIds = args.car ? String(args.car).split(',') : Object.keys(CARS);
const courses = BATTLES.filter((b) => !args.course || String(args.course).split(',').includes(b.id));
const WET = wetness(false, DEFAULTS.rain);
const DEG = 180 / Math.PI;
let fails = 0;
const ok = (name, pass, msg) => {
  console.log(`${pass ? '  ok ' : ' FAIL'}  ${name.padEnd(22)} ${msg}`);
  if (!pass) fails++;
};
const pct = (v) => `${Math.round(v * 100)}%`;

// ---------- route ----------
if (want('route')) {
  for (const b of courses) {
    const path = battlePath(TRACK, b);
    let bad = null;
    for (let i = 0; i <= path.end && !bad; i++) if (blocked(TRACK, path.P[i][0], path.P[i][1], 2.5)) bad = `blocked at ${path.P[i].map((v) => v.toFixed(0))}`;
    const { x, z, h } = path.start;
    for (const m of [0, JUDGE.gap, JUDGE.gap + 4]) if (!bad && blocked(TRACK, x - Math.sin(h) * m, z - Math.cos(h) * m, 2.6)) bad = `start spot ${m} m back is blocked`;
    ok(`route ${b.id}`, !bad, bad || `${(path.length / 1000).toFixed(2)} km, ${path.corners.length} corners`);
  }
}

// ---------- rival ----------
function soloRun(id, course, wet, rival) {
  const path = battlePath(TRACK, course);
  const S = createSim(TRACK, { handling: 'arcade', car: id, wet });
  placeCar(S.car, path.start.x, path.start.z, path.start.h);
  const pl = createPilot(path, rival);
  const c = S.car;
  let t = 0;
  let hits = 0;
  let cool = 0;
  const maxB = path.corners.map(() => 0);
  while (pl.idx < path.end && t < 150) {
    stepSim(S, pilotInput(pl, c, { wet }), STEP);
    t += STEP;
    cool -= STEP;
    if (c.impact > 3 && cool <= 0) (hits++, (cool = 0.8));
    path.corners.forEach((cn, k) => {
      if (Math.abs(cn.i - pl.idx) * 2 < JUDGE.zone) maxB[k] = Math.max(maxB[k], Math.abs(c.beta));
    });
  }
  return { done: pl.idx >= path.end, t, hits, minB: Math.min(...maxB) };
}
if (want('rival')) {
  for (const wet of [0, WET]) {
    let pass = 0;
    let n = 0;
    let worst = '';
    let slow = 0;
    for (const b of courses)
      for (const id of carIds) {
        const r = soloRun(id, b, wet);
        n++;
        const good = r.done && r.hits <= 1 && r.minB > 25 / DEG;
        if (good) pass++;
        else worst = `${b.id} · ${id}: ${r.done ? 'done' : 'DNF'} ${r.t.toFixed(0)} s, ${r.hits} hits, weakest corner ${(r.minB * DEG).toFixed(0)}°`;
        slow = Math.max(slow, r.t);
        if (V) console.log(`      ${wet ? 'wet' : 'dry'} ${b.id} · ${id}: ${r.t.toFixed(1)} s, ${r.hits} hits, weakest corner ${(r.minB * DEG).toFixed(0)}°`);
      }
    ok(`rival ${wet ? 'wet' : 'dry'}`, pass === n, `${pass}/${n} clean runs (finish, ≤ 1 hit, ≥ 25° in every corner), longest ${slow.toFixed(0)} s ${worst}`);
  }
}

// ---------- the rival ladder: every rival drives its OWN car well, and they get tougher up the ladder ----------
if (want('ladder')) {
  let pass = 0;
  let n = 0;
  let worst = '';
  for (const rv of RIVALS)
    for (const wet of [0, WET])
      for (const b of courses) {
        const r = soloRun(rv.car, b, wet, rv);
        n++;
        const good = r.done && r.hits <= 1 && r.minB > 25 / DEG;
        if (good) pass++;
        else worst = `${rv.name} (${rv.car}) ${wet ? 'wet' : 'dry'} ${b.id}: ${r.done ? 'done' : 'DNF'} ${r.t.toFixed(0)} s, ${r.hits} hits, weakest corner ${(r.minB * DEG).toFixed(0)}°`;
      }
  ok('ladder solo', pass === n, `${pass}/${n} clean runs, every rival in its own car (dry + wet) ${worst}`);
  // battles vs a clean bot in the Aurora: they finish cleanly; the rivals' marks climb up the ladder
  let bp = 0;
  let bn = 0;
  let bw = '';
  const avg = [];
  for (const rv of RIVALS) {
    let sum = 0;
    let k = 0;
    for (const b of courses) {
      const o = battle('aurora', b, 0, 'clean', 1, rv);
      bn++;
      const good = !o.nan && o.B?.phase === 'done' && o.runs.length >= 2 && o.contacts <= 2 && o.inside === 0 && o.pops === 0;
      if (good) bp++;
      else bw = `${rv.name} ${b.id}: ${o.runs.length} runs, ${o.contacts} contacts, inside ${o.inside}, pops ${o.pops}`;
      for (const r of o.runs) (sum += r.rival.score), k++;
    }
    avg.push(sum / Math.max(1, k));
    if (V) console.log(`      ${rv.name}: avg marks ${avg.at(-1).toFixed(1)}`);
  }
  ok('ladder battles', bp === bn, `${bp}/${bn} battles vs every rival finish cleanly ${bw}`);
  ok('ladder climbs', avg[0] === Math.min(...avg) && avg[avg.length - 1] === Math.max(...avg), `rival marks ${RIVALS.map((r, i) => `${r.name} ${avg[i].toFixed(0)}`).join(' → ')} (the rookie lowest, the boss highest)`);
}

// ---------- battles: you = another bot ----------
// style: 'clean' = the same driving as the rival; 'grip' = no drifting; 'far' = chases 30 m back; 'ram' = chases into its bumper
function battle(id, course, wet, style = 'clean', seed = 1, rival = null, single = false) {
  const S = createSim(TRACK, { handling: 'arcade', car: id, wet });
  const R = createSim(TRACK, { handling: 'arcade', car: rival ? rival.car : id, wet });
  const B = createBattle(TRACK, course, R, { wet, rival: rival || undefined, single });
  const me0 = rival ? createPilot(B.path).rival : B.rival; // (vs a ladder rival you drive like KAZE)
  const me = { ...me0, follow: style === 'far' ? 34 : style === 'ram' ? -8 : me0.follow, angle: style === 'grip' ? 0 : me0.angle };
  let pl = null;
  const out = { runs: [], contacts: 0, nan: false, inside: 0, pops: 0, steps: 0, time: 0 };
  let last = null;
  let guard = 0;
  let r = seed;
  while (B.phase !== 'done' && guard++ < 12) {
    startRun(B, S.car, placeCar);
    pl = createPilot(B.path, me);
    last = { x: S.car.x, z: S.car.z, rx: R.car.x, rz: R.car.z };
    while (B.phase === 'run') {
      let inp = pilotInput(pl, S.car, { wet, lead: B.lead === 'rival' ? { idx: B.rIdx, speed: R.car.speed } : null });
      if (style === 'grip') inp = { ...inp, handbrake: false, throttle: Math.abs(S.car.beta) > 0.15 ? 0.2 : inp.throttle, steer: inp.steer };
      if (style === 'ram' && B.lead === 'rival' && Math.hypot(R.car.x - S.car.x, R.car.z - S.car.z) < 14) {
        // aim straight at the leader, foot down
        const want = Math.atan2(R.car.x - S.car.x, R.car.z - S.car.z);
        const err = Math.atan2(Math.sin(want - S.car.h), Math.cos(want - S.car.h));
        inp = { steer: Math.max(-1, Math.min(1, -err * 2)), throttle: 1, brake: 0, handbrake: false };
      }
      if (style === 'park' && B.lead === 'you') inp = { steer: 0, throttle: 0, brake: 0, handbrake: true }; // (holding the brake at a stop = reverse)
      if (style === 'shove') {
        r = (r * 16807) % 2147483647;
        if (r % 7 === 0) inp = { steer: ((r % 200) - 100) / 100, throttle: 1, brake: 0, handbrake: r % 3 === 0 };
      }
      stepSim(S, inp, STEP);
      const t0 = performance.now();
      stepBattle(B, S.car, STEP, (rs, ri, dt) => stepSim(rs, ri, dt));
      out.time += performance.now() - t0;
      out.steps++;
      for (const c of [S.car, R.car]) if (![c.x, c.z, c.h, c.vx, c.vz, c.w].every(Number.isFinite)) out.nan = true;
      if (out.nan) return out;
      if (S.left > 0.05 || R.left > 0.05 || blocked(TRACK, S.car.x, S.car.z) || blocked(TRACK, R.car.x, R.car.z)) out.inside++;
      if (Math.hypot(S.car.x - last.x, S.car.z - last.z) > 1.2 || Math.hypot(R.car.x - last.rx, R.car.z - last.rz) > 1.2) out.pops++;
      last = { x: S.car.x, z: S.car.z, rx: R.car.x, rz: R.car.z };
      for (const e of B.events) if (e.type === 'contact') out.contacts++;
      B.events.length = 0;
    }
  }
  out.B = B;
  out.runs = B.runs;
  return out;
}
// the game's format: ONE run, you lead and the rival chases (decided after that run, one-more-time reruns lead too)
if (want('single')) {
  let pass = 0;
  let n = 0;
  let bad = '';
  for (const wet of [0, WET])
    for (const b of courses)
      for (const rv of RIVALS) {
        const o = battle('aurora', b, wet, 'clean', 1, rv, true);
        n++;
        const good = !o.nan && o.B?.phase === 'done' && o.runs.length >= 1 && o.runs.length <= 1 + JUDGE.maxOmt && o.runs.every((r) => r.lead === 'you') && o.B.winner && o.inside === 0 && o.pops === 0;
        if (good) pass++;
        else bad = `${wet ? 'wet' : 'dry'} ${b.id} vs ${rv.name}: ${o.runs.length} runs, leads ${o.runs.map((r) => r.lead).join('/')}, phase ${o.B?.phase}`;
      }
  ok('single run', pass === n, `${pass}/${n} one-run battles: you lead every run and it's decided ${bad}`);
}
if (want('battle')) {
  const ids = args.car ? carIds : ['aurora', 'pip', 'kitsune', 'riot', 'titan', 'comet'];
  let pass = 0;
  let n = 0;
  let worst = '';
  const marks = [];
  for (const wet of [0, WET])
    for (const b of courses)
      for (const id of ids) {
        const o = battle(id, b, wet);
        n++;
        const chase = o.runs.map((r) => (r.lead === 'rival' ? r.you : r.rival));
        const prox = Math.min(...chase.map((s) => s.prox));
        const good = !o.nan && o.B?.phase === 'done' && o.runs.length >= 2 && o.contacts <= 2 && prox > 0.35 && o.inside === 0 && o.pops === 0;
        if (good) pass++;
        else worst = `${wet ? 'wet' : 'dry'} ${b.id} · ${id}: ${o.nan ? 'NaN ' : ''}${o.runs.length} runs, ${o.contacts} contacts, chase proximity ${pct(prox)}, inside ${o.inside}, pops ${o.pops}`;
        for (const r of o.runs) marks.push(r.you.score, r.rival.score);
        if (V) console.log(`      ${wet ? 'wet' : 'dry'} ${b.id} · ${id}: ` + o.runs.map((r) => `${r.lead === 'you' ? 'you lead' : 'you chase'} ${r.you.score} – ${r.rival.score}`).join(' | ') + ` → ${o.B?.winner}, ${o.contacts} contacts`);
      }
  const lo = Math.min(...marks);
  const hi = Math.max(...marks);
  ok('battle', pass === n, `${pass}/${n} battles finish cleanly (≤ 2 contacts, chaser close, nothing in a wall, no pops); marks ${lo}–${hi} ${worst}`);
}

// ---------- the judges: worse driving = lower marks ----------
if (want('judge')) {
  const id = carIds.includes('aurora') ? 'aurora' : carIds[0];
  const res = {};
  for (const style of ['clean', 'grip', 'far', 'ram']) {
    let lead = 0;
    let chase = 0;
    let contacts = 0;
    for (const b of courses) {
      const o = battle(id, b, 0, style);
      const two = o.runs.slice(0, 2);
      lead += two.find((r) => r.lead === 'you').you.score;
      chase += two.find((r) => r.lead === 'rival').you.score;
      contacts += o.contacts;
    }
    res[style] = { lead: lead / courses.length, chase: chase / courses.length, contacts };
    if (V) console.log(`      ${style}: lead ${res[style].lead.toFixed(1)}, chase ${res[style].chase.toFixed(1)}, ${contacts} contacts`);
  }
  const c = res.clean;
  ok('judge grip', res.grip.lead < c.lead - 25 && res.grip.chase < c.chase - 15, `no drifting: lead ${res.grip.lead.toFixed(0)} / chase ${res.grip.chase.toFixed(0)} vs clean ${c.lead.toFixed(0)} / ${c.chase.toFixed(0)}`);
  ok('judge far', res.far.chase < c.chase - 12, `chasing 30 m back: chase ${res.far.chase.toFixed(0)} vs ${c.chase.toFixed(0)}`);
  {
    // a leader that just stops: the rival waits behind (no shoving), the run ends as lost
    const o = battle(id, courses[0], 0, 'park');
    const r = o.runs.find((x) => x.lead === 'you');
    ok('judge parked', r && r.lost && r.you.score === 0 && o.contacts === 0, `stopped leader: run ${r?.lost ? 'ends as lost' : 'NOT lost'}, lead marks ${r?.you.score}, ${o.contacts} contacts`);
  }
  ok('judge ram', res.ram.contacts > c.contacts && res.ram.chase < c.chase, `driving into its bumper: ${res.ram.contacts} contacts, chase ${res.ram.chase.toFixed(0)} vs ${c.chase.toFixed(0)}`);
}

// ---------- bump fuzz ----------
if (want('bump')) {
  const probs = {};
  let steps = 0;
  const ids = args.car ? carIds : ['pip', 'aurora', 'titan', 'comet', 'riot'];
  let k = 0;
  for (const b of courses)
    for (const id of ids) {
      const o = battle(id, b, k % 2 ? WET : 0, 'shove', 7 + k++);
      steps += o.steps;
      if (o.nan) probs.nan = (probs.nan || 0) + 1;
      if (o.inside) probs.inside = (probs.inside || 0) + o.inside;
      if (o.pops) probs.pops = (probs.pops || 0) + o.pops;
    }
  const total = Object.values(probs).reduce((a, b) => a + b, 0);
  ok('bump fuzz', total === 0, `${k} battles with random shoves (${steps} steps): ${total ? JSON.stringify(probs) : '0 problems'}`);
}

// ---------- speed ----------
if (want('speed')) {
  const o = battle('aurora', courses[0], 0);
  const us = (o.time / o.steps) * 1000;
  ok('speed', us < 150, `stepBattle ${us.toFixed(1)} µs a step (rival physics + bot + judges + bumping)`);
}

console.log(fails ? `\n${fails} FAILED` : '\nBATTLE OK');
process.exit(fails ? 1 : 0);
