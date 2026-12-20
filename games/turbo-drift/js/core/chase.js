// =============================================================
//  COP CHASE — the police come after you (no DOM)
// =============================================================
//  You're on the run. Cops (bots with the SAME car physics, in their
//  own sims) hunt you through the street grid:
//   • far away / out of sight: they drive the streets toward you along
//     the shortest way (Dijkstra over the street crossings, `copGraph`),
//     braking for each turn;
//   • when one can SEE you (close + a clear line): it goes straight for
//     you, aiming where you're about to be, and rams.
//  Heat (1–5): rises every CHASE.heatEvery s of chase and every time you
//  escape. More heat = more cops, faster cops.
//  BUSTED: slow (< bust.slow m/s) with a cop within bust.near m fills the
//  bust meter; driving away drains it. Full = game over.
//  ESCAPED: no cop within escape.far m and none can see you, for
//  escape.time s → bonus points, the cops give up, a short calm, then the
//  next wave at a higher heat.
//  Cops never go faster than your own car's top speed × CHASE.pace[heat],
//  so any car can get away with good driving; they lose time in corners
//  (they brake to vTurn), which drifting through doesn't.
//  Cops too far behind give up and a new one turns up ahead of you.
//  Score = CHASE.pts.second × heat per second chased + escape bonuses
//  (the game adds your banked drift points on top).
// =============================================================

import { createSim, stepSim } from './sim.js';
import { placeCar, topSpeed } from './car.js';
import { blocked, safeSpot } from './track.js';
import { collideCars } from './battle.js';

export const COP_CAR = 'cop';
export const CHASE = {
  heatEvery: 45, // s of chase per heat level
  maxHeat: 5,
  cops: [0, 1, 2, 2, 3, 4], // cops after you at each heat
  pace: [0, 0.9, 0.94, 0.98, 1.02, 1.06], // × YOUR car's top speed: the most a cop drives
  vTurn: [0, 12, 13, 14, 15, 16], // m/s: how fast a cop takes a street corner
  spawnMin: 180, // m along the streets from you
  spawnMax: 320,
  spawnGap: 2.5, // s between two cops joining in
  giveUp: 430, // m: a cop this far away (and not seeing you) gives up
  sight: 70, // m: a cop this close with a clear line sees you
  bust: { near: 9, slow: 5, fill: 0.42, drain: 0.5, hit: 0.012 }, // fill / drain per s; hit = per m/s of a cop's ram while you're slow
  escape: { far: 160, time: 6, calm: 10 }, // m, s, s
  pts: { second: 10, escape: 2500 }, // × heat
  route: 0.8, // s between route updates
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------- the street grid as a graph: crossings + the clear streets between them ----------
const graphs = new WeakMap();
export function copGraph(track) {
  if (graphs.has(track)) return graphs.get(track);
  const { X, Z } = track;
  const nI = X.length;
  const nJ = Z.length;
  const id = (i, j) => j * nI + i;
  const nodes = [];
  for (let j = 0; j < nJ; j++)
    for (let i = 0; i < nI; i++) {
      const x = X[i].at;
      const z = Z[j].at;
      nodes.push({ i, j, x, z, r: Math.max(X[i].w, Z[j].w) / 2, ok: !blocked(track, x, z, 2), edges: [] });
    }
  // a street between two crossings is usable when its centre line is clear (a car's width + a bit)
  const clear = (a, b) => {
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(2, Math.ceil(L / 4));
    for (let k = 0; k <= n; k++) if (blocked(track, a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n, 1.6)) return false;
    return true;
  };
  for (let j = 0; j < nJ; j++)
    for (let i = 0; i < nI; i++) {
      const a = nodes[id(i, j)];
      if (!a.ok) continue;
      for (const [di, dj] of [[1, 0], [0, 1]]) {
        if (i + di >= nI || j + dj >= nJ) continue;
        const b = nodes[id(i + di, j + dj)];
        if (!b.ok || !clear(a, b)) continue;
        const L = Math.hypot(b.x - a.x, b.z - a.z);
        a.edges.push([id(i + di, j + dj), L]);
        b.edges.push([id(i, j), L]);
      }
    }
  const G = { nodes, nI, nJ, id };
  graphs.set(track, G);
  return G;
}
// the usable crossing nearest to (x, z)
export function nearestNode(G, x, z, track) {
  let best = -1;
  let bd = Infinity;
  const { X, Z } = track;
  // the few crossings round the point (the grid is regular enough)
  let i0 = 0;
  let j0 = 0;
  for (let i = 0; i < X.length; i++) if (Math.abs(X[i].at - x) < Math.abs(X[i0].at - x)) i0 = i;
  for (let j = 0; j < Z.length; j++) if (Math.abs(Z[j].at - z) < Math.abs(Z[j0].at - z)) j0 = j;
  for (let dj = -2; dj <= 2; dj++)
    for (let di = -2; di <= 2; di++) {
      const i = i0 + di;
      const j = j0 + dj;
      if (i < 0 || j < 0 || i >= G.nI || j >= G.nJ) continue;
      const n = G.nodes[G.id(i, j)];
      if (!n.ok || !n.edges.length) continue;
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bd) (bd = d), (best = G.id(i, j));
    }
  return best;
}
// shortest street distances from one crossing to every other (+ the next crossing toward it)
export function flowField(G, from) {
  const N = G.nodes.length;
  const dist = new Float64Array(N).fill(Infinity);
  const next = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  dist[from] = 0;
  next[from] = from;
  // (625 nodes: a plain O(N²) Dijkstra is quick enough a couple of times a second)
  for (;;) {
    let u = -1;
    let ud = Infinity;
    for (let k = 0; k < N; k++) if (!done[k] && dist[k] < ud) (ud = dist[k]), (u = k);
    if (u < 0) break;
    done[u] = 1;
    for (const [v, L] of G.nodes[u].edges) {
      const d = ud + L;
      if (d < dist[v]) {
        dist[v] = d;
        next[v] = u; // from v, go to u to get closer to `from`
      }
    }
  }
  return { from, dist, next };
}

// is the straight line between two points clear of buildings?
export function lineClear(track, ax, az, bx, bz) {
  const L = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(L / 3));
  for (let k = 1; k < n; k++) if (blocked(track, ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, 0.6)) return false;
  return true;
}

// ---------- the chase ----------
// you = your sim (its car is chased). opt: { seed, wet }
export function createChase(track, you, opt = {}) {
  const C = {
    track,
    G: copGraph(track),
    you,
    top: topSpeed(you.car.T),
    cops: [],
    heat: 1,
    heatT: 0,
    t: 0, // s chased (cops after you)
    time: 0, // s since the start
    pts: 0,
    bust: 0,
    lost: 0, // escape meter 0..1
    escapes: 0,
    maxHeat: 1,
    calm: 0,
    spawnT: 0,
    first: true,
    routeT: 0,
    field: null,
    seed: (opt.seed >>> 0) || 1,
    wet: opt.wet || 0,
    done: false,
    seenBy: 0, // how many cops see you right now
    nearest: Infinity,
    events: [],
    nextId: 1,
  };
  return C;
}
function rand(C) {
  C.seed = (C.seed * 16807) % 2147483647;
  return C.seed / 2147483647;
}

function makeCop(C, x, z, h) {
  const sim = createSim(C.track, { handling: 'arcade', car: COP_CAR, wet: C.wet });
  placeCar(sim.car, x, z, h);
  return { id: C.nextId++, sim, way: -1, sees: false, seeT: 0, stuck: 0, back: 0, wrong: 0, hit: 0, born: C.time };
}

// a new cop turns up: somewhere along the streets 150–320 m away, ahead of you if it can
function spawnCop(C) {
  const { G, track } = C;
  const c = C.you.car;
  const f = C.field;
  if (!f) return null;
  const vx = c.speed > 3 ? c.vx / c.speed : Math.sin(c.h);
  const vz = c.speed > 3 ? c.vz / c.speed : Math.cos(c.h);
  const lo = C.first ? 45 : CHASE.spawnMin;
  const hi = C.first ? 120 : CHASE.spawnMax;
  const cand = [];
  for (let k = 0; k < G.nodes.length; k++) {
    const d = f.dist[k];
    if (!(d >= lo && d <= hi)) continue;
    const n = G.nodes[k];
    const dx = n.x - c.x;
    const dz = n.z - c.z;
    const L = Math.hypot(dx, dz) || 1;
    const ahead = (dx * vx + dz * vz) / L;
    if (C.cops.some((o) => Math.hypot(o.sim.car.x - n.x, o.sim.car.z - n.z) < 25)) continue;
    // the first cop shows up behind you (you hear it coming); later ones mostly ahead
    const score = (C.first ? -ahead : ahead) + rand(C) * 0.8;
    cand.push([score, k]);
  }
  if (!cand.length) return null;
  cand.sort((a, b) => b[0] - a[0]);
  const k = cand[0][1];
  const n = G.nodes[k];
  const nx = G.nodes[f.next[k]] || n;
  const h = Math.atan2(nx.x - n.x, nx.z - n.z) || 0; // facing your way along the street
  const p = safeSpot(track, n.x, n.z, h, 3.4);
  const cop = makeCop(C, p.x, p.z, h);
  C.cops.push(cop);
  C.first = false;
  C.events.push({ type: 'spawn', cop });
  return cop;
}

// one step of a cop's inputs
export function copInput(C, cop, dt) {
  const c = cop.sim.car;
  const y = C.you.car;
  const { G, track } = C;
  const dx = y.x - c.x;
  const dz = y.z - c.z;
  const d = Math.hypot(dx, dz);
  cop.seeT -= dt;
  if (cop.seeT <= 0) {
    cop.seeT = 0.12;
    cop.sees = d < CHASE.sight && lineClear(track, c.x, c.z, y.x, y.z);
  }
  const heat = C.heat;
  let tx;
  let tz;
  let vMax = C.top * CHASE.pace[heat];
  const dec = 7 * (1 - 0.3 * C.wet);
  if (cop.sees) {
    // go straight for you, aiming where you'll be (rams)
    const lead = clamp(d / 28, 0, 1.1);
    tx = y.x + y.vx * lead;
    tz = y.z + y.vz * lead;
    cop.way = -1;
    // closing in: arrive only a bit faster than you're going (a nudge that boxes you in, not a
    // full-speed ram that shoves a stopped car down the street)
    vMax = Math.min(vMax, y.speed + 3 + Math.sqrt(2 * dec * Math.max(0, d - 6)));
    // right on you while you're slow: pull up and pin you (pushing you would set you free)
    if (d < 8 && y.speed < CHASE.bust.slow * 2) vMax = Math.min(vMax, Math.max(0, d - 5.5) * 1.2);
  } else {
    // drive the streets: next crossing toward you, braking for the turn there
    const f = C.field;
    if (cop.way < 0 || !f) cop.way = pickStart(C, cop);
    let w = G.nodes[cop.way];
    if (w && Math.hypot(w.x - c.x, w.z - c.z) < Math.max(w.r * 0.8, 5 + c.speed * 0.25)) {
      const nk = f ? f.next[cop.way] : -1;
      if (nk >= 0 && nk !== cop.way) cop.way = nk;
      w = G.nodes[cop.way];
    }
    if (!w || (f && cop.way === f.from)) {
      // at your crossing: head for you
      tx = y.x;
      tz = y.z;
    } else {
      tx = w.x;
      tz = w.z;
      const nk = f ? f.next[cop.way] : -1;
      const n2 = nk >= 0 ? G.nodes[nk] : null;
      if (n2 && nk !== cop.way) {
        const a1 = Math.atan2(w.x - c.x, w.z - c.z);
        const a2 = Math.atan2(n2.x - w.x, n2.z - w.z);
        const turn = Math.abs(wrap(a2 - a1));
        if (turn > 0.5) {
          const vT = CHASE.vTurn[heat] * (1 - 0.15 * C.wet);
          const dw = Math.hypot(w.x - c.x, w.z - c.z);
          vMax = Math.min(vMax, Math.sqrt(vT * vT + 2 * dec * Math.max(0, dw - 8)));
        }
      }
    }
  }
  const travel = c.speed > 3 ? Math.atan2(c.vx, c.vz) : c.h;
  const err = wrap(Math.atan2(tx - c.x, tz - c.z) - travel);
  const T = { steer: 0, throttle: 1, brake: 0, handbrake: false };
  T.steer = clamp(-err * 2.4 * Math.min(1, 16 / Math.max(c.speed, 1)) + c.w * 0.25 + c.beta * 1.2, -1, 1);
  if (Math.abs(c.beta) > 0.35) T.throttle = 0.55;
  // pointing the wrong way: slow down and turn round (a handbrake flick when it's really backwards)
  if (Math.abs(err) > 1.3) {
    vMax = Math.min(vMax, 8);
    if (Math.abs(err) > 2.2 && c.speed > 5 && c.speed < 14) T.handbrake = true;
  }
  if (c.speed > vMax + 1.5) {
    T.throttle = 0;
    T.brake = clamp((c.speed - vMax) / 4, 0, 1);
  } else if (c.speed > vMax) T.throttle = Math.min(T.throttle, 0.25);
  // stuck against something: back out (holding the brake = reverse), steering the other way
  if (cop.back > 0) {
    cop.back -= dt;
    return { steer: -T.steer || 0.7, throttle: 0, brake: 1, handbrake: false };
  }
  cop.stuck = c.speed < 1.2 && T.throttle > 0.3 ? cop.stuck + dt : 0;
  if (cop.stuck > 1.1) {
    cop.stuck = 0;
    cop.back = 1.2;
    cop.way = -1;
  }
  return T;
}
// which crossing a cop heads for first: the one round it that's quickest to you (not behind it, if it's moving)
function pickStart(C, cop) {
  const { G, track } = C;
  const c = cop.sim.car;
  const f = C.field;
  if (!f) return -1;
  const near = nearestNode(G, c.x, c.z, track);
  if (near < 0) return -1;
  let best = near;
  let bs = Infinity;
  const cand = [near, ...G.nodes[near].edges.map((e) => e[0])];
  const fx = Math.sin(c.h);
  const fz = Math.cos(c.h);
  for (const k of cand) {
    const n = G.nodes[k];
    const dx = n.x - c.x;
    const dz = n.z - c.z;
    const L = Math.hypot(dx, dz);
    const behind = L > 6 && (dx * fx + dz * fz) / L < -0.3 && c.speed > 4 ? 80 : 0;
    // (and only if it's a straight shot: no driving through a block to get there)
    if (k !== near && !lineClear(track, c.x, c.z, n.x, n.z)) continue;
    const s = L + f.dist[k] + behind;
    if (s < bs) (bs = s), (best = k);
  }
  return best;
}

// one fixed step of the whole chase (after your own sim step)
export function stepChase(C, dt) {
  if (C.done) return;
  const y = C.you.car;
  C.time += dt;
  // the street route toward you, refreshed a couple of times a second
  C.routeT -= dt;
  if (C.routeT <= 0 || !C.field) {
    C.routeT = CHASE.route;
    const k = nearestNode(C.G, y.x, y.z, C.track);
    if (k >= 0 && (!C.field || C.field.from !== k)) C.field = flowField(C.G, k);
  }
  // waves: after an escape it's calm for a bit; then cops join in up to the heat's number
  if (C.calm > 0) C.calm -= dt;
  else {
    C.spawnT -= dt;
    // (no new cops while you're slipping away: they've lost track of where you are)
    if (C.cops.length < CHASE.cops[C.heat] && C.spawnT <= 0 && C.lost < 0.15) {
      if (spawnCop(C)) C.spawnT = CHASE.spawnGap;
      else C.spawnT = 0.5;
    }
  }
  // drive every cop
  for (const cop of C.cops) {
    cop.sim.wet = C.wet;
    stepSim(cop.sim, copInput(C, cop, dt), dt);
    cop.sim.events.length = 0;
  }
  // bumps: you vs each cop, cop vs cop
  for (const cop of C.cops) {
    const hit = collideCars(y, cop.sim.car);
    if (hit > 1.5) {
      C.events.push({ type: 'bump', speed: hit, x: (y.x + cop.sim.car.x) / 2, z: (y.z + cop.sim.car.z) / 2 });
      if (y.speed < CHASE.bust.slow * 1.6) C.bust = Math.min(1, C.bust + hit * CHASE.bust.hit);
    }
  }
  for (let a = 0; a < C.cops.length; a++) for (let b = a + 1; b < C.cops.length; b++) collideCars(C.cops[a].sim.car, C.cops[b].sim.car);
  // who's close, who can see you
  let near = Infinity;
  let close = 0;
  let sees = 0;
  for (const cop of C.cops) {
    const d = Math.hypot(cop.sim.car.x - y.x, cop.sim.car.z - y.z);
    near = Math.min(near, d);
    if (d < CHASE.bust.near) close++;
    if (cop.sees) sees++;
  }
  if (sees && !C.seenBy) C.events.push({ type: 'spotted' });
  C.seenBy = sees;
  C.nearest = near;
  // cops left far behind give up (a fresh one turns up ahead)
  for (let i = C.cops.length - 1; i >= 0; i--) {
    const cop = C.cops[i];
    const d = Math.hypot(cop.sim.car.x - y.x, cop.sim.car.z - y.z);
    if (d > CHASE.giveUp && !cop.sees && C.cops.length > 0) {
      C.cops.splice(i, 1);
      C.events.push({ type: 'despawn', cop });
    }
  }
  if (C.cops.length) {
    // the chase is on: points, heat
    C.t += dt;
    C.pts += CHASE.pts.second * C.heat * dt;
    C.heatT += dt;
    if (C.heatT >= CHASE.heatEvery && C.heat < CHASE.maxHeat) {
      C.heatT = 0;
      C.heat++;
      C.maxHeat = Math.max(C.maxHeat, C.heat);
      C.events.push({ type: 'heat', heat: C.heat });
    }
    // busted: slow with a cop right next to you
    if (close && y.speed < CHASE.bust.slow) C.bust = Math.min(1, C.bust + CHASE.bust.fill * dt * (1 + 0.3 * (close - 1)));
    else C.bust = Math.max(0, C.bust - CHASE.bust.drain * dt);
    // escaping: far from all of them and out of sight
    if (near > CHASE.escape.far && !sees) C.lost += dt / CHASE.escape.time;
    else C.lost = Math.max(0, C.lost - (sees ? 1.5 : 0.4) * dt / CHASE.escape.time);
    if (C.lost >= 1) {
      const pts = CHASE.pts.escape * C.heat;
      C.pts += pts;
      C.escapes++;
      C.lost = 0;
      C.bust = 0;
      for (const cop of C.cops) C.events.push({ type: 'despawn', cop });
      C.cops.length = 0;
      C.calm = CHASE.escape.calm;
      C.events.push({ type: 'escape', pts, heat: C.heat, n: C.escapes });
      if (C.heat < CHASE.maxHeat) {
        C.heat++;
        C.heatT = 0;
        C.maxHeat = Math.max(C.maxHeat, C.heat);
      }
    }
  } else C.bust = Math.max(0, C.bust - CHASE.bust.drain * dt);
  if (C.bust >= 1) {
    C.done = true;
    C.events.push({ type: 'busted' });
  }
}

// drop every cop (end of the chase)
export function endChase(C) {
  for (const cop of C.cops) C.events.push({ type: 'despawn', cop });
  C.cops.length = 0;
  C.done = true;
}
