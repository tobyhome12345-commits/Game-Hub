// Wildreach glitch hunt: scripted climbs on every ruin face + the cliffs, log/rock walks,
// and a random fuzz, all watched by glitch detectors.
// Run: node games/wildreach/tools/glitch.mjs [fuzzRuns] [fuzzSecs] [--verbose]
//
// Detectors (per 1/60 s step):
//   pop        feet jump up/down > 0.3 m in one step while on the ground / a wall / swimming
//   teleport   body jumps sideways > 0.35 m in one step
//   spin       facing snaps > 0.8 rad in one step
//   flicker    a state that lasts < 0.1 s and goes straight back (e.g. climb → ground → climb)
//   inside     body centre inside a ruin block / a tree trunk / a rock or log
//   stuck      pushing for 4 s without moving (not winded, not hanging on purpose)
//   floatClimb climbing a rock face but feet not on it
// Scripted climbs also report how each attempt ended (top / no grab / slipped / …).
import { createWorld } from '../js/core/world.js';
import { attachTrunks } from '../js/core/plants.js';
import { createPlayer, stepPlayer, placePlayer, TUNING } from '../js/core/player.js';
import { groundHeight, smoothNormal, START, SEA, cliffZ } from '../js/core/terrain.js';
import { mulberry32 as rng } from '../js/core/noise.js';
import { propPush, capTop } from '../js/core/colliders.js';

const PO = { nx: 0, nz: 0 };
// how deep a body at p is inside a wild thing (tree trunk, bush, rock, log, stump, campfire)
function depthIn(t, p) {
  if (t.stand) return p.pos.y < t.top - 0.1 ? propPush(t, p.pos.x, p.pos.z, p.pos.y + 0.15, TUNING.radius, PO) : 0;
  if (t.round && p.pos.y > t.top - t.round) return capTop(t, p.pos.x, p.pos.z, TUNING.radius) - p.pos.y; // feet in its soft top
  return p.pos.y < t.y + t.h && p.pos.y + TUNING.height > t.y ? propPush(t, p.pos.x, p.pos.z, p.pos.y, TUNING.radius, PO) : 0;
}

const world = createWorld();
attachTrunks(world);
const DT = 1 / 60;
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const VERBOSE = process.argv.includes('--verbose');
const FUZZ_RUNS = Number(args[0] ?? 40);
const FUZZ_SECS = Number(args[1] ?? 30);

const problems = {};
const examples = {};
const patterns = {};
function flag(kind, info) {
  problems[kind] = (problems[kind] || 0) + 1;
  // the same glitch with the numbers taken out, to see which kinds are common
  const pat = `${kind}: ${info.replace(/t=[\d.]+/, '').replace(/[-\d.,]+/g, '#')}`;
  patterns[pat] = (patterns[pat] || 0) + 1;
  (examples[kind] ||= []);
  if (examples[kind].length < (VERBOSE ? 12 : 4)) examples[kind].push(info);
}
const r2 = (v) => Math.round(v * 100) / 100;

// ---------- the watcher: steps the player and checks every step ----------
function watcher(p, tag) {
  let last = { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, state: p.state };
  const hist = []; // [state, steps]
  let stuckT = 0;
  return function step(input) {
    Object.assign(p.input, input);
    // what you SEE = the body + the jumps the renderer is still easing out (decays like main.js does)
    const vis = () => ({ x: p.pos.x + p.smooth.x, y: p.pos.y + p.smooth.y, z: p.pos.z + p.smooth.z });
    const before = { ...vis(), yaw: p.yaw, state: p.state };
    p.events.length = 0;
    const k = Math.exp(-DT * 12);
    p.smooth.x *= k;
    p.smooth.y *= k;
    p.smooth.z *= k;
    const b0 = vis();
    before.x = b0.x;
    before.y = b0.y;
    before.z = b0.z;
    stepPlayer(world, p, DT);
    const now = vis();
    // grabbing a wall / swinging round a corner turns you on purpose: the renderer eases the turn
    const swing = p.events.some((e) => e.type === 'corner' || e.type === 'shift' || e.type === 'grab');
    const t = r2(p.time);
    const where = `${tag} t=${t}`;
    const dx = now.x - before.x;
    const dz = now.z - before.z;
    const dy = now.y - before.y;
    const calm = ['ground', 'climb', 'swim'];
    if (calm.includes(before.state) && calm.includes(p.state) && Math.abs(dy) > 0.3 && p.time > 0.1) flag('pop', `${where} ${before.state}->${p.state} dy=${r2(dy)}`);
    if (Math.hypot(dx, dz) > 0.35 && p.time > 0.05) flag('teleport', `${where} ${before.state}->${p.state} d=${r2(Math.hypot(dx, dz))}`);
    const dyaw = Math.abs(Math.atan2(Math.sin(p.yaw - before.yaw), Math.cos(p.yaw - before.yaw)));
    if (dyaw > 0.8 && !swing) flag('spin', `${where} ${before.state}->${p.state} dyaw=${r2(dyaw)}`);
    // flicker: A -> B (short) -> A
    if (p.state !== before.state) {
      hist.push([p.state, 0]);
      if (hist.length > 3) hist.shift();
      const hop = p.events.some((e) => e.type === 'jump'); // a jump straight after landing is fine
      if (hist.length === 3 && hist[2][0] === hist[0][0] && hist[1][1] < 6 && hist[1][0] !== 'mantle' && !hop) {
        flag('flicker', `${where} ${hist[0][0]}->${hist[1][0]}(${hist[1][1]} steps)->${hist[2][0]}`);
      }
    } else if (hist.length) hist[hist.length - 1][1]++;
    // inside things
    for (const b of world.boxes) {
      const ddx = p.pos.x - b.x;
      const ddz = p.pos.z - b.z;
      if (Math.abs(ddx) > b.r + 1 || Math.abs(ddz) > b.r + 1) continue;
      const lx = ddx * b.cos - ddz * b.sin;
      const lz = ddx * b.sin + ddz * b.cos;
      const hx = b.roof ? b.roof.w * (1 - (p.pos.y + 0.1 - b.roof.y0) / b.roof.h) : b.hx; // the tent narrows
      const inX = hx - Math.abs(lx);
      const inZ = b.hz - Math.abs(lz);
      if (inX > 0.05 && inZ > 0.05 && p.pos.y > b.y - b.hy + 0.05 && p.pos.y < b.y + b.hy - 0.1) {
        flag('inside', `${where} ${p.state} in ${b.kind}#${b.id} by ${r2(Math.min(inX, inZ))}`);
        break;
      }
    }
    for (const tr of world.trunks(p.pos.x, p.pos.z)) {
      const pen = depthIn(tr, p);
      if (pen > 0.12 && p.state !== 'swim' && p.time > 0.1) {
        flag('inside', `${where} ${p.state} in ${tr.kind} by ${r2(pen)}` + (VERBOSE ? ` @${r2(tr.x)},${r2(tr.z)} me ${r2(p.pos.x)},${r2(p.pos.y)},${r2(p.pos.z)} top ${r2(tr.top)} ground ${r2(groundHeight(p.pos.x, p.pos.z))}` : ''));
        break;
      }
    }
    if (p.state === 'climb' && p.climb.kind === 'terrain' && Math.abs(p.pos.y - groundHeight(p.pos.x, p.pos.z)) > 0.05) flag('floatClimb', where);
    // stuck
    const moved = Math.hypot(p.pos.x - last.x, p.pos.y - last.y, p.pos.z - last.z);
    // (walking / climbing straight into another ruin wall isn't "stuck")
    const atWall = (p.state === 'ground' || p.state === 'climb') && world.boxes.some((b) => {
      if (p.climb && p.climb.box === b) return false;
      const ddx = p.pos.x - b.x;
      const ddz = p.pos.z - b.z;
      if (Math.abs(ddx) > b.r + 1 || Math.abs(ddz) > b.r + 1 || p.pos.y > b.y + b.hy - 0.05 || p.pos.y + TUNING.height < b.y - b.hy) return false;
      const lx = Math.max(0, Math.abs(ddx * b.cos - ddz * b.sin) - b.hx);
      const lz = Math.max(0, Math.abs(ddx * b.sin + ddz * b.cos) - b.hz);
      return Math.hypot(lx, lz) < TUNING.radius + 0.05;
    });
    const pushing = Math.abs(input.ax || 0) + Math.abs(input.ay || 0) > 0.6 && !p.winded && p.state !== 'down' && !atWall;
    stuckT = pushing && moved < 0.003 ? stuckT + DT : 0;
    if (stuckT > 4) {
      flag('stuck', `${where} ${p.state} at ${r2(p.pos.x)},${r2(p.pos.y)},${r2(p.pos.z)}`);
      stuckT = -1e9;
    }
    last = { ...p.pos };
    if (!Number.isFinite(p.pos.x + p.pos.y + p.pos.z)) flag('NaN', where);
  };
}

function fresh(x, z, yaw = 0) {
  const p = createPlayer(world, x, z);
  placePlayer(world, p, x, z);
  p.yaw = yaw;
  return p;
}

// ---------- 1. every face of every climbable block ----------
const outcomes = {};
const tally = (k, info) => {
  outcomes[k] = (outcomes[k] || 0) + 1;
  if (k !== 'top' && k !== 'skip') flag(`climb:${k}`, info);
};
let faceRuns = 0;
for (const b of world.boxes) {
  if (!b.climb || b.hy * 2 < 0.9) continue;
  if (b.y - b.hy > groundHeight(b.x, b.z) + 0.5) continue; // a raised beam: can't walk up to it
  for (const [fx, fz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const half = fx ? b.hz : b.hx;
    for (const along of [-0.7, 0, 0.7]) {
      const a = along * Math.max(0, half - 0.25);
      const lx = fx ? fx * (b.hx + 2.2) : a;
      const lz = fx ? a : fz * (b.hz + 2.2);
      const x = b.x + lx * b.cos + lz * b.sin;
      const z = b.z - lx * b.sin + lz * b.cos;
      const nx = fx * b.cos + fz * b.sin;
      const nz = -fx * b.sin + fz * b.cos;
      const yaw = Math.atan2(nx, nz); // facing the face
      const tag = `${b.kind}#${b.id} face(${fx},${fz}) at ${along}`;
      const g = groundHeight(x, z);
      if (g < SEA + 0.2 || g > b.y + b.hy - 1.0) {
        tally('skip');
        continue;
      }
      const p = fresh(x, z, yaw);
      if (Math.abs(p.pos.y - g) > 0.3) {
        tally('skip'); // starting spot is on another block
        continue;
      }
      faceRuns++;
      const step = watcher(p, tag);
      let grabbed = false;
      let mantled = false;
      let end = 'timeout';
      for (let i = 0; i < 60 * 14; i++) {
        step({ ax: 0, ay: 1, camYaw: yaw, sprint: false, jump: false, drop: false });
        if (p.state === 'climb') grabbed = true;
        if (p.state === 'mantle') mantled = true;
        if (mantled && p.state === 'ground') {
          // pulled up onto a lower block in front of it (the tower's plinth): keep going
          if (p.pos.y < b.y + b.hy - 0.05 && p.pos.y > b.y - b.hy - 0.3) {
            mantled = false;
            grabbed = false;
            continue;
          }
          end = 'top';
          break;
        }
        if (grabbed && p.state === 'air') {
          end = p.winded ? 'slipped (winded)' : 'fell';
          break;
        }
      }
      if (end === 'top') {
        // standing on top of THIS block (or one stacked on it)?
        const top = b.y + b.hy;
        if (p.pos.y < top - 0.05) end = 'mantled but not on top';
        // run a little more: do we fall straight off?
        for (let i = 0; i < 20; i++) step({ ax: 0, ay: 0, camYaw: yaw });
        if (p.state !== 'ground') end = `fell after mantle (${p.state})`;
      } else if (!grabbed) end = 'no grab';
      tally(end, `${tag} ${end} pos ${r2(p.pos.x)},${r2(p.pos.y)},${r2(p.pos.z)} st ${p.state}`);
    }
  }
}

// ---------- 2. sideways along faces to the corners, and back down ----------
let cornerRuns = 0;
for (const b of world.boxes) {
  if (!b.climb || b.hy * 2 < 2) continue;
  for (const [fx, fz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    for (const side of [-1, 1]) {
      const lx = fx ? fx * (b.hx + 1.5) : 0;
      const lz = fx ? 0 : fz * (b.hz + 1.5);
      const x = b.x + lx * b.cos + lz * b.sin;
      const z = b.z - lx * b.sin + lz * b.cos;
      const nx = fx * b.cos + fz * b.sin;
      const nz = -fx * b.sin + fz * b.cos;
      const yaw = Math.atan2(nx, nz);
      const g = groundHeight(x, z);
      if (g < SEA + 0.2) continue;
      const p = fresh(x, z, yaw);
      if (Math.abs(p.pos.y - g) > 0.3) continue;
      cornerRuns++;
      const step = watcher(p, `${b.kind}#${b.id} corner face(${fx},${fz}) side ${side}`);
      for (let i = 0; i < 60 * 3 && p.state !== 'climb'; i++) step({ ax: 0, ay: 1, camYaw: yaw });
      if (p.state !== 'climb') continue;
      for (let i = 0; i < 30; i++) step({ ax: 0, ay: 1, camYaw: yaw }); // up a little
      for (let i = 0; i < 60 * 5; i++) step({ ax: side, ay: 0, camYaw: yaw });
      for (let i = 0; i < 60 * 4; i++) step({ ax: 0, ay: -1, camYaw: yaw });
    }
  }
}

// ---------- 3. cliffs: Sunward Cliff from below at many spots, and down again ----------
let cliffRuns = 0;
const cliffEnds = {};
for (let lx = -160; lx <= 200; lx += 12) {
  const cz = cliffZ(lx);
  if (!cz) continue;
  const x = START.x + lx;
  const z = START.z + cz.z1 + 5;
  if (groundHeight(x, z) < SEA + 0.3) continue;
  const p = fresh(x, z, 0);
  cliffRuns++;
  const step = watcher(p, `cliff lx=${lx}`);
  let end = 'timeout';
  let grabbed = false;
  for (let i = 0; i < 60 * 40; i++) {
    step({ ax: 0, ay: 1, camYaw: 0 });
    if (p.state === 'climb') grabbed = true;
    if (grabbed && p.state === 'ground' && groundHeight(p.pos.x, p.pos.z) > 0 && p.pos.z < z - 8) {
      end = 'top';
      break;
    }
    if (grabbed && p.state === 'air') {
      end = p.winded ? 'slipped' : 'fell';
      break;
    }
  }
  if (!grabbed) end = 'no grab';
  cliffEnds[end] = (cliffEnds[end] || 0) + 1;
  // climb back down from wherever we are
  for (let i = 0; i < 60 * 6; i++) step({ ax: 0, ay: -1, camYaw: 0 });
}

// ---------- 4. walking into / over every kind of wild thing: logs, rocks, stumps, bushes, trees, the campfire ----------
let propRuns = 0;
const propKinds = {};
{
  const seen = new Set();
  const spots = [[world.camp.fire.x, world.camp.fire.z]];
  for (let gx = -420; gx <= 420; gx += 15) for (let gz = -420; gz <= 420; gz += 15) spots.push([START.x + gx, START.z + gz]);
  for (const [sx, sz] of spots) {
    {
      for (const t of [...world.trunks(sx, sz)]) {
        const key = `${Math.round(t.x * 10)},${Math.round(t.z * 10)}`;
        if (seen.has(key) || (propKinds[t.kind] || 0) >= (t.kind === 'tree' ? 50 : 90)) continue;
        seen.add(key);
        propKinds[t.kind] = (propKinds[t.kind] || 0) + 1;
        for (let a = 0; a < 8; a++) {
          const ang = (a / 8) * Math.PI * 2 + 0.2;
          const dist = t.br + 1.6;
          const x = t.x + Math.sin(ang) * dist;
          const z = t.z + Math.cos(ang) * dist;
          if (groundHeight(x, z) < SEA + 0.2) continue;
          // start on walkable ground with no cliff between us and it (this part tests the props)
          if (smoothNormal(x, z, 0.75).y < 0.75 || Math.abs(groundHeight(x, z) - groundHeight(t.x, t.z)) > 1.6) continue;
          const yaw = Math.atan2(x - t.x, z - t.z); // facing the prop
          const p = fresh(x, z, yaw);
          propRuns++;
          const step = watcher(p, `${t.kind} ${r2(t.x)},${r2(t.z)} size ${r2(t.br)} top+${r2(t.top - t.y)} from ${r2(ang)}`);
          for (let i = 0; i < 60 * 2.5; i++) step({ ax: 0, ay: 1, camYaw: yaw, sprint: i % 2 === 0 });
          for (let i = 0; i < 60 * 1; i++) step({ ax: 0, ay: 1, camYaw: yaw, jump: i === 5 });
        }
      }
    }
  }
}

// ---------- 5. fuzz ----------
let fuzzSteps = 0;
for (let r = 0; r < FUZZ_RUNS; r++) {
  const R = rng(5000 + r);
  let x;
  let z;
  if (r % 2) {
    const b = world.boxes[(R() * world.boxes.length) | 0];
    x = b.x + (R() - 0.5) * 12;
    z = b.z + (R() - 0.5) * 12;
  } else {
    x = START.x + (R() - 0.5) * 500;
    z = START.z + (R() - 0.5) * 500;
  }
  const p = fresh(x, z, R() * 6);
  const step = watcher(p, `fuzz#${r}`);
  let next = 0;
  let inp = {};
  for (let i = 0; i < FUZZ_SECS * 60; i++) {
    const t = i * DT;
    if (t >= next) {
      next = t + 0.3 + R() * 2;
      if (R() < 0.45) {
        const b = world.boxes[(R() * world.boxes.length) | 0];
        const tx = R() < 0.5 ? b.x : START.x + (R() - 0.5) * 400;
        const tz = R() < 0.5 ? b.z : START.z - 150;
        inp = { ax: R() < 0.6 ? 0 : R() * 2 - 1, ay: R() < 0.8 ? 1 : -1, camYaw: Math.atan2(-(tx - p.pos.x), -(tz - p.pos.z)), sprint: R() < 0.3 };
        next = t + 2 + R() * 5;
      } else inp = { ax: R() < 0.3 ? 0 : R() * 2 - 1, ay: R() < 0.25 ? 0 : R() * 2 - 0.6, camYaw: R() * Math.PI * 2, sprint: R() < 0.4 };
    }
    step({ ...inp, jump: R() < (p.state === 'climb' ? 0.01 : 0.006), drop: R() < 0.003 });
    fuzzSteps++;
    if (p.state === 'down') placePlayer(world, p, world.spawn.x, world.spawn.z);
  }
}

console.log(`face climbs ${faceRuns}  corner runs ${cornerRuns}  cliff climbs ${cliffRuns}  prop walks ${propRuns} ${JSON.stringify(propKinds)}  fuzz ${FUZZ_RUNS}×${FUZZ_SECS}s`);
console.log('face climb endings:', JSON.stringify(outcomes));
console.log('cliff climb endings:', JSON.stringify(cliffEnds));
console.log('PROBLEMS', JSON.stringify(problems));
for (const [k, list] of Object.entries(examples)) for (const e of list) console.log('  !', k.padEnd(12), e);
if (VERBOSE) {
  console.log('most common patterns:');
  for (const [k, n] of Object.entries(patterns).sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(String(n).padStart(6), k);
}
