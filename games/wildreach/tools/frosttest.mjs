// Frostpeak (Region 1) checks: the land, how fast it is, the plants, the player all over the map,
// and a bot that walks + climbs from Arrival Vale to the very top with BASE stamina.
// Run: node games/wildreach/tools/frosttest.mjs [--only=land,speed,plants,fuzz,summit,animals] [--runs=40] [--verbose]
//  animals: how many groups of each kind, every home fits its kind's rules, every animal starts on
//           dry standable ground (birds out in the open), one of each near Arrival Vale, and the
//           arctic fox's den: standable, ≥ 6 berry bushes within 60 m, walkable from where you arrive
import { setRegion, heightAt, groundHeight, groundNormal, smoothNormal, colorAt, WORLD, SEA } from '../js/core/terrain.js';
import { createWorld } from '../js/core/world.js';
import { attachTrunks, treesInTile, scatterInTile, grassInTile, SCATTER, BUSH_SOLID, TREE_TILE } from '../js/core/plants.js';
import { createPlayer, stepPlayer, placePlayer, TUNING } from '../js/core/player.js';
import { mulberry32 as rng } from '../js/core/noise.js';
import { SPOTS, LAKES, SUMMIT_H, TREE_LINE, iceAt } from '../js/core/regions/frostpeak/land.js';
import { FAUNA, homeFits } from '../js/core/regions/frostpeak/fauna.js';
import { createWildlife, WILD } from '../js/core/wildlife.js';
import { standable, stepOk } from '../js/core/walker.js';
import { waterDepth } from '../js/core/player.js';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));
const only = args.only ? String(args.only).split(',') : null;
const want = (n) => !only || only.includes(n);
const RUNS = +(args.runs || 40);
const VERBOSE = !!args.verbose;
let ok = true;
const fail = (msg) => {
  ok = false;
  console.log('  FAIL', msg);
};

// ---------- speed: Hearthmeadow first (the default region), then Frostpeak ----------
function timeHeight() {
  const R = rng(5);
  const pts = [];
  for (let i = 0; i < 200000; i++) pts.push([(R() - 0.5) * WORLD.size * 0.8, (R() - 0.5) * WORLD.size * 0.8]);
  let s = 0;
  const t0 = performance.now();
  for (const [x, z] of pts) s += heightAt(x, z);
  return ((performance.now() - t0) * 1000) / pts.length + (s > 1e300 ? 1 : 0);
}
// (like the terrain worker's buildTile: 35² heights + 33² colours)
function timeTile(x0, z0, size) {
  const t0 = performance.now();
  const c = [0, 0, 0];
  for (let j = 0; j < 35; j++) for (let i = 0; i < 35; i++) heightAt(x0 + ((i - 1) * size) / 32, z0 + ((j - 1) * size) / 32);
  for (let j = 0; j < 33; j++) for (let i = 0; i < 33; i++) colorAt(x0 + (i * size) / 32, z0 + (j * size) / 32, 50, 0.9, c);
  return performance.now() - t0;
}
const hearthUs = timeHeight();
setRegion('frostpeak');
const world = createWorld();
attachTrunks(world);

if (want('speed')) {
  console.log('-- speed');
  timeHeight();
  const frostUs = timeHeight();
  let tile = 0;
  for (let i = 0; i < 40; i++) tile += timeTile(-2000 + i * 97, -1000 + i * 31, 32);
  tile /= 40;
  console.log(`heightAt: Hearthmeadow ${hearthUs.toFixed(2)} µs, Frostpeak ${frostUs.toFixed(2)} µs (×${(frostUs / hearthUs).toFixed(2)}) · one tile ${tile.toFixed(2)} ms`);
  if (frostUs > hearthUs * 2) fail('heightAt is more than 2× slower than Hearthmeadow');
  if (tile > 12) fail('a tile takes too long to build');
}

// ---------- the land ----------
if (want('land')) {
  console.log('-- land');
  const half = WORLD.half;
  let nan = 0;
  let lo = Infinity;
  let hi = -Infinity;
  let hiAt = null;
  let landCells = 0;
  let cells = 0;
  let floes = 0;
  for (let z = -half; z < half; z += 64) {
    for (let x = -half; x < half; x += 64) {
      const h = heightAt(x + 13.7, z + 29.1);
      cells++;
      if (!Number.isFinite(h)) nan++;
      if (h < lo) lo = h;
      if (h > hi) {
        hi = h;
        hiAt = [x, z];
      }
      if (h > SEA) landCells++;
    }
  }
  // floes: flat ice just above the sea, off the coast
  const R = rng(9);
  for (let i = 0; i < 40000; i++) {
    const a = R() * Math.PI * 2;
    const r = 5600 + R() * 1800;
    const h = heightAt(Math.cos(a) * r, Math.sin(a) * r);
    if (Math.abs(h - 0.5) < 0.05) floes++;
  }
  // how wide is the land, west-east and north-south?
  const span = (dx, dz) => {
    let a = 0;
    let b = 0;
    for (let t = -half; t < half; t += 8) if (heightAt(dx * t, dz * t) > SEA) (a = Math.min(a, t)), (b = Math.max(b, t));
    return b - a;
  };
  const we = span(1, 0);
  const ns = span(0, 1);
  const area = (landCells / cells) * (WORLD.size / 1000) ** 2;
  console.log(`heights ${lo.toFixed(0)}..${hi.toFixed(0)} m (top near ${hiAt}), land ${area.toFixed(0)} km², ${we.toFixed(0)} m west-east, ${ns.toFixed(0)} m north-south, floe samples ${floes}`);
  if (nan) fail(`${nan} NaN heights`);
  if (hi < 1000 || hi > 1300) fail(`highest point ${hi.toFixed(0)} m (want 1000..1300)`);
  if (Math.hypot(hiAt[0] - SPOTS.summit.x, hiAt[1] - SPOTS.summit.z) > 250) fail('the highest point is not the Frostpeak');
  if (lo < -80) fail('sea too deep');
  if (we < 12000 || ns < 12000) fail('the land is less than 12 km across');
  if (floes < 50) fail('no ice floes');
  // frozen lakes: flat ice
  for (const L of LAKES) {
    let worst = 0;
    for (let i = 0; i < 300; i++) {
      const a = R() * Math.PI * 2;
      const r = Math.sqrt(R()) * (L.r - 8);
      worst = Math.max(worst, Math.abs(groundHeight(L.x + Math.cos(a) * r, L.z + Math.sin(a) * r) - L.level));
    }
    console.log(`  ${L.name.padEnd(12)} ice at ${L.level.toFixed(1)} m, flat to ${(worst * 100).toFixed(1)} cm`);
    if (worst > 0.2) fail(`${L.name} is not flat`);
    if (L.level < SEA + 2) fail(`${L.name} is at sea level`);
  }
  // the spawn: dry, flat and walkable all round
  const s = world.spawn;
  const sh = groundHeight(s.x, s.z);
  let steep = 0;
  for (let i = 0; i < 200; i++) {
    const a = R() * Math.PI * 2;
    const r = R() * 40;
    if (groundNormal(s.x + Math.cos(a) * r, s.z + Math.sin(a) * r).y < 0.9) steep++;
  }
  console.log(`spawn at ${sh.toFixed(1)} m, ${steep}/200 steep spots within 40 m`);
  if (sh < SEA + 3) fail('the spawn is too close to the sea');
  if (steep > 2) fail('the ground round the spawn is not flat');
  for (const p of world.places) if (heightAt(p.x, p.z) < SEA + 1) fail(`place ${p.name} is in the sea`);
  for (const b of world.boxes) if (!Number.isFinite(b.y)) fail('a block has no height');
}

// ---------- plants ----------
if (want('plants')) {
  console.log('-- plants');
  const tiles = [];
  const add = (x, z, r) => {
    const tx = Math.floor(x / TREE_TILE);
    const tz = Math.floor(z / TREE_TILE);
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) tiles.push([tx + a, tz + b]);
  };
  add(world.spawn.x, world.spawn.z, 3);
  add(SPOTS.woods.x, SPOTS.woods.z, 2);
  add(SPOTS.summit.x, SPOTS.summit.z, 2);
  add(SPOTS.teeth.x, SPOTS.teeth.z, 1);
  const R = rng(3);
  for (let i = 0; i < 60; i++) tiles.push([Math.floor(((R() - 0.5) * 12000) / TREE_TILE), Math.floor(((R() - 0.5) * 12000) / TREE_TILE)]);
  let trees = 0;
  let items = 0;
  let bad = 0;
  const kinds = {};
  const nrm = { x: 0, y: 1, z: 0 };
  let nearSpawn = { trees: 0, items: 0 };
  let tt = 0;
  for (const [tx, tz] of tiles) {
    const t0 = performance.now();
    const T = treesInTile(tx, tz);
    const Sc = scatterInTile(tx, tz);
    tt += performance.now() - t0;
    const near = Math.hypot((tx + 0.5) * TREE_TILE - world.spawn.x, (tz + 0.5) * TREE_TILE - world.spawn.z) < 230;
    for (let i = 0; i < T.length; i += 7) {
      trees++;
      if (near) nearSpawn.trees++;
      const [x, y, z] = [T[i], T[i + 1], T[i + 2]];
      const why = y > TREE_LINE + 46 ? 'above the tree line' : iceAt(x, z, y) > 0.05 ? 'on ice' : smoothNormal(x, z, 1.5, nrm).y < 0.84 ? 'too steep' : y < SEA + 2 ? 'in the sea' : '';
      if (why) {
        bad++;
        if (bad < 5) console.log(`  ! tree ${why} at ${x.toFixed(0)}, ${z.toFixed(0)}`);
      }
    }
    const solid = [];
    for (let i = 0; i < Sc.length; i += 7) {
      items++;
      if (near) nearSpawn.items++;
      const k = SCATTER[Sc[i + 5]];
      kinds[k] = (kinds[k] || 0) + 1;
      const [x, y, z] = [Sc[i], Sc[i + 1], Sc[i + 2]];
      if (iceAt(x, z, groundHeight(x, z)) > 0.05 || y < SEA) {
        bad++;
        if (bad < 5) console.log(`  ! ${k} on ice / in the sea at ${x.toFixed(0)}, ${z.toFixed(0)}`);
      }
      if (k === 'bush' && Sc[i + 3] >= BUSH_SOLID) solid.push([x, z, 0.68 * Sc[i + 3]]);
    }
    // big (solid) bushes always leave a walkable gap between them
    for (let a = 0; a < solid.length; a++) {
      for (let b = a + 1; b < solid.length; b++) {
        const g = Math.hypot(solid[a][0] - solid[b][0], solid[a][1] - solid[b][1]) - solid[a][2] - solid[b][2];
        if (g < 1.1) {
          bad++;
          console.log(`  ! big bushes only ${g.toFixed(2)} m apart at ${solid[a][0].toFixed(0)}, ${solid[a][1].toFixed(0)}`);
        }
      }
    }
  }
  let grass = 0;
  for (let i = 0; i < 300; i++) grass += grassInTile(Math.floor(((R() - 0.5) * 11000) / 16), Math.floor(((R() - 0.5) * 11000) / 16), 0.56).length / 7;
  console.log(`${tiles.length} tiles: ${trees} trees, ${items} scatter (${Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(', ')}), ${grass} grass tufts in 300 random grass tiles · ${(tt / tiles.length).toFixed(1)} ms per tile`);
  console.log(`round the spawn: ${nearSpawn.trees} trees, ${nearSpawn.items} scatter`);
  if (bad) fail(`${bad} plants in the wrong place`);
  if (nearSpawn.trees < 40 || nearSpawn.items < 200) fail('the vale looks empty');
  if (!kinds.rock || !kinds.log || !kinds.heather) fail('missing scatter kinds');
}

// ---------- the player, all over the map ----------
if (want('fuzz')) {
  console.log('-- fuzz');
  const DT = 1 / 60;
  const SECS = 30;
  const problems = {};
  const bump = (k, info) => {
    problems[k] = (problems[k] || 0) + 1;
    if (problems[k] <= 3) console.log('  !', k, JSON.stringify(info));
  };
  const stateTime = {};
  let steps = 0;
  const nrm = { x: 0, y: 1, z: 0 };
  for (let r = 0; r < RUNS; r++) {
    const R = rng(4000 + r);
    // anywhere on the land; every other run at the foot of something steep (cliffs, the horn, the Teeth)
    let x;
    let z;
    for (let tries = 0; tries < 400; tries++) {
      const near = r % 4 === 1 ? SPOTS.summit : r % 4 === 3 ? SPOTS.teeth : null;
      x = near ? near.x + (R() - 0.5) * 600 : (R() - 0.5) * 12000;
      z = near ? near.z + (R() - 0.5) * 600 : (R() - 0.5) * 12000;
      const h = heightAt(x, z);
      if (h < SEA + 2) continue;
      if (r % 2 === 1 && smoothNormal(x, z, 3, nrm).y > 0.7) continue;
      if (r % 2 === 1) {
        // step back off the steep bit onto walkable ground
        for (let k = 0; k < 30 && smoothNormal(x, z, 1, nrm).y < 0.75; k++) {
          x += nrm.x * 2;
          z += nrm.z * 2;
        }
      }
      break;
    }
    const p = createPlayer(world, x, z);
    placePlayer(world, p, x, z);
    let next = 0;
    let inp = {};
    let airT = 0;
    let stuckT = 0;
    let lastP = { ...p.pos };
    let mantleT = 0;
    for (let i = 0; i < SECS * 60; i++) {
      const t = i * DT;
      if (t >= next) {
        next = t + 0.4 + R() * 2.5;
        if (R() < 0.45) {
          // head uphill (into the rock) for a while
          smoothNormal(p.pos.x, p.pos.z, 4, nrm);
          inp = { ax: R() < 0.7 ? 0 : R() * 2 - 1, ay: R() < 0.85 ? 1 : -1, camYaw: Math.atan2(nrm.x, nrm.z) + (R() - 0.5) * 0.6, sprint: R() < 0.3 };
          next = t + 3 + R() * 6;
        } else inp = { ax: R() < 0.3 ? 0 : R() * 2 - 1, ay: R() < 0.25 ? 0 : R() * 2 - 0.6, camYaw: R() * Math.PI * 2, sprint: R() < 0.4 };
      }
      Object.assign(p.input, inp);
      p.input.jump = R() < (p.state === 'climb' ? 0.01 : 0.006);
      p.input.drop = R() < 0.004;
      stepPlayer(world, p, DT);
      steps++;
      stateTime[p.state] = (stateTime[p.state] || 0) + DT;
      const { x: px, y: py, z: pz } = p.pos;
      if (!Number.isFinite(px + py + pz) || !Number.isFinite(p.vel.x + p.vel.y + p.vel.z)) {
        bump('NaN', { r, t });
        break;
      }
      const g = groundHeight(px, pz);
      if (py < g - 0.05) bump('under ground', { r, t: +t.toFixed(2), st: p.state, by: +(g - py).toFixed(2) });
      if (Math.hypot(p.vel.x, p.vel.y, p.vel.z) > TUNING.maxFall + 15) bump('too fast', { r, t });
      if (p.state === 'climb' && p.climb.kind === 'terrain' && Math.abs(py - g) > 0.05) bump('off the rock while climbing', { r, t, d: py - g });
      if (p.state === 'air') {
        airT += DT;
        if (airT > 12) {
          bump('air 12s', { r, t: +t.toFixed(1), y: +py.toFixed(1), g: +g.toFixed(1) });
          airT = -1e9;
        }
      } else airT = 0;
      if (p.state === 'mantle') {
        mantleT += DT;
        if (mantleT > 1) bump('long mantle', { r, t });
      } else mantleT = 0;
      const moved = Math.hypot(px - lastP.x, py - lastP.y, pz - lastP.z);
      const pushing = Math.abs(inp.ax || 0) + Math.abs(inp.ay || 0) > 0.6 && !p.winded;
      if (pushing && moved < 0.002) stuckT += DT;
      else stuckT = 0;
      if (stuckT > 6) {
        bump('stuck 6s', { r, t: +t.toFixed(1), st: p.state, pos: [px.toFixed(1), py.toFixed(1), pz.toFixed(1)] });
        stuckT = -1e9;
      }
      lastP = { ...p.pos };
      if (p.state === 'down') placePlayer(world, p, world.spawn.x, world.spawn.z);
    }
  }
  console.log(`${RUNS} runs × ${SECS} s all over Frostpeak (${steps} steps) · ${Object.entries(stateTime).map(([k, v]) => `${k} ${((100 * v) / (steps * DT)).toFixed(1)}%`).join('  ')}`);
  console.log('problems', JSON.stringify(problems));
  if (Object.keys(problems).length) fail('fuzz found problems');
}

// ---------- to the top: plan a route on a 12 m grid, then walk + climb it for real ----------
if (want('summit')) {
  console.log('-- summit');
  const C = 6;
  const s = world.spawn;
  const top = SPOTS.summit;
  const x0 = Math.min(s.x, top.x) - 1800;
  const x1 = Math.max(s.x, top.x) + 1800;
  const z0 = top.z - 700;
  const z1 = s.z + 250;
  const NX = Math.ceil((x1 - x0) / C) + 1;
  const NZ = Math.ceil((z1 - z0) / C) + 1;
  const H = new Float32Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) H[j * NX + i] = heightAt(x0 + i * C, z0 + j * C);
  // A*: walking costs distance; steep bits cost a lot more (climbing uses stamina); no swimming
  const idx = (i, j) => j * NX + i;
  const start = idx(Math.round((s.x - x0) / C), Math.round((s.z - z0) / C));
  const goal = idx(Math.round((top.x - x0) / C), Math.round((top.z - z0) / C));
  const gx = goal % NX;
  const gz = Math.floor(goal / NX);
  const cost = new Float64Array(NX * NZ).fill(Infinity); // (64-bit: rounding must not re-open cells)
  const done = new Uint8Array(NX * NZ);
  const from = new Int32Array(NX * NZ).fill(-1);
  const heap = [];
  const push = (n, f) => {
    heap.push([f, n]);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p][0] <= heap[k][0]) break;
      [heap[p], heap[k]] = [heap[k], heap[p]];
      k = p;
    }
  };
  const pop = () => {
    const top0 = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const a = 2 * k + 1;
        const b = a + 1;
        let m = k;
        if (a < heap.length && heap[a][0] < heap[m][0]) m = a;
        if (b < heap.length && heap[b][0] < heap[m][0]) m = b;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]];
        k = m;
      }
    }
    return top0;
  };
  cost[start] = 0;
  push(start, 0);
  const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  // how steep is each cell (12 m slope), and if it's too steep to stand on, how tall is that cliff?
  // (march uphill and downhill until the ground is walkable again)
  const WALK = 0.95; // grade you can walk on (normal.y ≈ 0.72, a little margin)
  const MAX_CLIMB = 24; // a full stamina bar climbs about this much
  const grade = new Float32Array(NX * NZ);
  const gxs = new Float32Array(NX * NZ);
  const gzs = new Float32Array(NX * NZ);
  for (let j = 1; j < NZ - 1; j++) {
    for (let i = 1; i < NX - 1; i++) {
      const n = idx(i, j);
      gxs[n] = (H[n + 1] - H[n - 1]) / (2 * C);
      gzs[n] = (H[n + NX] - H[n - NX]) / (2 * C);
      grade[n] = Math.hypot(gxs[n], gzs[n]);
    }
  }
  const cliffH = new Float32Array(NX * NZ);
  for (let n = 0; n < NX * NZ; n++) {
    if (grade[n] < WALK) continue;
    let hi = H[n];
    let lo = H[n];
    for (const sgn of [1, -1]) {
      let x = n % NX;
      let z = Math.floor(n / NX);
      for (let k = 0; k < 40; k++) {
        const m = idx(Math.round(x), Math.round(z));
        if (grade[m] < WALK && k > 0) break;
        const g = grade[m] || 1;
        x += (sgn * gxs[m]) / g;
        z += (sgn * gzs[m]) / g;
        if (x < 1 || z < 1 || x >= NX - 1 || z >= NZ - 1) break;
        const h = H[idx(Math.round(x), Math.round(z))];
        hi = Math.max(hi, h);
        lo = Math.min(lo, h);
      }
    }
    cliffH[n] = hi - lo;
  }
  while (heap.length) {
    const [, n] = pop();
    if (done[n]) continue;
    done[n] = 1;
    if (n === goal) break;
    const i = n % NX;
    const j = Math.floor(n / NX);
    for (const [di, dj] of D8) {
      const a = i + di;
      const b = j + dj;
      if (a < 0 || b < 0 || a >= NX || b >= NZ) continue;
      const m = idx(a, b);
      const h1 = H[n];
      const h2 = H[m];
      if (h2 < SEA + 1) continue;
      const d = C * Math.hypot(di, dj);
      const dh = h2 - h1;
      let c;
      if (grade[m] < WALK) c = d * (1 + Math.abs(dh) / d);
      else if (cliffH[m] <= MAX_CLIMB && dh > -1) c = d * 4 + Math.max(0, dh) * 6; // a climb (short enough for one stamina bar)
      else continue;
      const nc = cost[n] + c;
      if (nc < cost[m]) {
        cost[m] = nc;
        from[m] = n;
        push(m, nc + C * Math.hypot(a - gx, b - gz));
      }
    }
  }
  if (from[goal] < 0) {
    // where does it get stuck? the highest place we could get to
    let bestN = start;
    for (let n = 0; n < NX * NZ; n++) if (cost[n] < Infinity && H[n] > H[bestN]) bestN = n;
    const bx = x0 + (bestN % NX) * C;
    const bz = z0 + Math.floor(bestN / NX) * C;
    fail(`no route to the summit (highest reachable: ${H[bestN].toFixed(0)} m at ${bx}, ${bz}, ${Math.hypot(bx - top.x, bz - top.z).toFixed(0)} m from the top)`);
  }
  else {
    const path = [];
    for (let n = goal; n !== start; n = from[n]) path.push(n);
    path.reverse();
    // waypoints: every few cells, and every steep step
    const wps = [];
    for (let k = 0; k < path.length; k++) {
      const n = path[k];
      const steep = grade[n] >= WALK;
      if (k % 8 === 7 || steep || k === path.length - 1) wps.push({ x: x0 + (n % NX) * C, z: z0 + Math.floor(n / NX) * C, steep });
    }
    console.log(`route: ${(path.length * C).toFixed(0)} m on the map, ${wps.length} waypoints, ${wps.filter((w) => w.steep).length} steep steps`);
    // walk it with the real player controller
    const DT = 1 / 60;
    const p = createPlayer(world, s.x, s.z);
    placePlayer(world, p, s.x, s.z);
    let w = 0;
    let t = 0;
    let best = 1e9;
    let stuckT = 0;
    let wiggle = 0;
    let resting = false;
    const stats = { climb: 0, glide: 0, swim: 0, minStam: 100, hurt: 0, kos: 0, rests: 0 };
    const R = rng(77);
    let got = false;
    while (t < 3600) {
      const W = wps[w];
      const dx = W.x - p.pos.x;
      const dz = W.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (Math.hypot(top.x - p.pos.x, top.z - p.pos.z) < 14 && p.pos.y > SUMMIT_H - 12 && p.state === 'ground') {
        got = true;
        break;
      }
      if (d < (W.steep ? 3 : 7) && w < wps.length - 1) {
        w++;
        best = 1e9;
        stuckT = 0;
        continue;
      }
      // rest on a ledge before a steep bit (or whenever we're tired)
      const steepAhead = wps.slice(w, w + 3).some((q) => q.steep);
      if (p.state === 'ground' && !p.winded && p.stamina < (steepAhead ? 92 : 30) && !resting) {
        resting = true;
        stats.rests++;
      }
      if (resting && (p.stamina >= p.staminaMax - 0.5 || p.state !== 'ground')) resting = false;
      if (resting || p.winded) {
        p.input.ax = 0;
        p.input.ay = 0;
      } else {
        Object.assign(p.input, { ax: 0, ay: 1, camYaw: Math.atan2(-dx, -dz) + wiggle, sprint: false });
        if (d < best - 0.3) {
          best = d;
          stuckT = 0;
        } else stuckT += DT;
        if (stuckT > 4 && p.state === 'ground') {
          wiggle = (R() - 0.5) * 2.6;
          stuckT = 2.5;
        } else if (stuckT < 1) wiggle *= 0.98;
        if (stuckT > 40) break;
      }
      // a quick wall-leap now and then when a climb is slow going
      p.input.jump = p.state === 'climb' && p.stamina > 40 && R() < 0.01;
      stepPlayer(world, p, DT);
      for (const e of p.events) {
        if (e.type === 'hurt') stats.hurt += e.amount;
        if (e.type === 'ko') stats.kos++;
      }
      p.events.length = 0;
      if (p.state === 'down') break;
      if (p.state === 'climb') stats.climb += DT;
      if (p.state === 'glide') stats.glide += DT;
      if (p.state === 'swim') stats.swim += DT;
      stats.minStam = Math.min(stats.minStam, p.stamina);
      t += DT;
      if (VERBOSE && Math.round(t * 60) % 1800 === 0) console.log(`  t ${t.toFixed(0)} s  wp ${w}/${wps.length}  ${p.state} (${p.pos.x.toFixed(0)}, ${p.pos.y.toFixed(0)}, ${p.pos.z.toFixed(0)})  stamina ${p.stamina.toFixed(0)}`);
    }
    console.log(`${got ? 'OK  ' : 'FAIL'} the summit in ${(t / 60).toFixed(1)} min · climbing ${stats.climb.toFixed(0)} s · ${stats.rests} rests · lowest stamina ${stats.minStam.toFixed(0)} · damage ${stats.hurt.toFixed(0)} · KOs ${stats.kos}` + (got ? '' : `  (stuck at waypoint ${w}/${wps.length}: ${p.state} ${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`));
    if (!got) fail('the bot could not reach the summit');
    if (TUNING.stamina.max !== 100) fail('not base stamina');
  }
}

// ---------- the animals ----------
if (want('animals')) {
  console.log('-- animals');
  const v = SPOTS.vale;
  const herds = world.herds;
  // (how many groups of each kind, and the nearest one to Arrival Vale)
  for (const kind of Object.keys(FAUNA)) {
    const k = herds.filter((h) => h.kind === kind);
    const near = Math.min(...k.map((h) => Math.hypot(h.x - v.x, h.z - v.z)));
    const bad = k.filter((h) => !homeFits(kind, h.x, h.z));
    console.log(`${kind.padEnd(9)} ${k.length} groups (${k.reduce((n, h) => n + h.n, 0)} animals), nearest ${near.toFixed(0)} m from the vale${bad.length ? `, ${bad.length} homes break the rules` : ''}`);
    if (k.length < FAUNA[kind].count * 0.75) fail(`too few ${kind} groups`);
    if (bad.length) fail(`${kind} homes that don't fit: ${bad.map((h) => `(${h.x}, ${h.z})`).join(' ')}`);
    if (FAUNA[kind].near && near > FAUNA[kind].near[1] + 5) fail(`no ${kind} group near the vale`);
  }
  // (every animal starts on dry ground it can stand on; birds not under a tree)
  const W = createWildlife(world, 1);
  let bad = 0;
  for (const m of W.list) {
    const K = WILD[m.kind];
    const why = [];
    if (!standable(world, m.x, m.z, K.r + 0.1, K.minNy, K.fly ? K.hy : 0.3)) why.push('not standable');
    if (waterDepth(m.x, m.z) > 0) why.push('wet');
    if (Math.hypot(m.x - m.herd.x, m.z - m.herd.z) > K.home + 2) why.push('far from home');
    if (K.fly) for (const t of world.trunks(m.x, m.z)) if (t.kind === 'tree' && Math.hypot(t.x - m.x, t.z - m.z) < t.br / 0.85 + 0.5) why.push('under a tree');
    if (why.length) {
      bad++;
      if (VERBOSE || bad < 4) console.log(`  ${m.id} (${m.x.toFixed(1)}, ${m.z.toFixed(1)}): ${why.join(', ')}`);
    }
  }
  console.log(`${W.list.length} animals start on dry standable ground: ${W.list.length - bad}/${W.list.length}`);
  if (bad) fail(`${bad} animals start somewhere they can't stand`);
  // (the fox den)
  const den = world.foxDen;
  let bushes = 0;
  for (let tz = Math.floor((den.z - 60) / TREE_TILE); tz <= Math.floor((den.z + 60) / TREE_TILE); tz++) {
    for (let tx = Math.floor((den.x - 60) / TREE_TILE); tx <= Math.floor((den.x + 60) / TREE_TILE); tx++) {
      const it = scatterInTile(tx, tz);
      for (let i = 0; i < it.length; i += 7) if (SCATTER[it[i + 5]] === 'bush' && Math.hypot(it[i] - den.x, it[i + 2] - den.z) < 60) bushes++;
    }
  }
  // walkable from where you arrive? (a 2 m grid flood fill over ground you can stand and walk on)
  const sp = world.spawn;
  const C = 2;
  const x0 = Math.min(sp.x, den.x) - 80;
  const z0 = Math.min(sp.z, den.z) - 80;
  const nx = Math.ceil((Math.max(sp.x, den.x) + 80 - x0) / C);
  const nz = Math.ceil((Math.max(sp.z, den.z) + 80 - z0) / C);
  const cell = (x, z) => Math.round((z - z0) / C) * nx + Math.round((x - x0) / C);
  const ok2 = new Int8Array(nx * nz); // 0 = unknown, 1 = walkable, -1 = not
  const walkable = (i) => {
    if (!ok2[i]) ok2[i] = standable(world, x0 + (i % nx) * C, z0 + Math.floor(i / nx) * C, 0.3) ? 1 : -1;
    return ok2[i] > 0;
  };
  const seen = new Uint8Array(nx * nz);
  const start = cell(sp.x, sp.z);
  const goal = cell(den.x, den.z);
  const q = [start];
  seen[start] = 1;
  let reached = false;
  while (q.length && !reached) {
    const i = q.shift();
    const ix = i % nx;
    const iz = Math.floor(i / nx);
    const x = x0 + ix * C;
    const z = z0 + iz * C;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const jx = ix + dx;
      const jz = iz + dz;
      if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
      const j = jz * nx + jx;
      if (seen[j]) continue;
      if (!walkable(j) || !stepOk(x, z, groundHeight(x, z), x + dx * C, z + dz * C)) continue;
      seen[j] = 1;
      if (Math.abs(jx - (goal % nx)) <= 1 && Math.abs(jz - Math.floor(goal / nx)) <= 1) reached = true;
      q.push(j);
    }
  }
  const denOk = standable(world, den.x, den.z, 0.3);
  console.log(`fox den (${den.x.toFixed(0)}, ${den.z.toFixed(0)}): ${denOk ? 'standable' : 'NOT standable'}, ${bushes} berry bushes within 60 m, ${reached ? 'walkable' : 'NOT walkable'} from where you arrive (${Math.hypot(den.x - sp.x, den.z - sp.z).toFixed(0)} m)`);
  if (!denOk) fail('the fox den is not standable');
  if (bushes < 6) fail('too few berry bushes by the fox den');
  if (!reached) fail('you cannot walk to the fox den');
}

console.log(ok ? 'FROSTPEAK OK' : 'FROSTPEAK FAILED');
process.exit(ok ? 0 : 1);
