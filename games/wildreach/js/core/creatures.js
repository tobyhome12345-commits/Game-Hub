// =============================================================
//  CREATURES — the gloom that guards the Sky Shards (no DOM)
// =============================================================
//  Gloomlings are hunched shadow beasts. They live in CAMPS (one at each
//  shard, plus a lone one on the path out of the explorer camp). Each
//  camp's shard sits in a gloom SEAL: beat every guard and it shatters,
//  or sneak up and hold E for a few seconds without being noticed.
//
//  Fair play (the same rules as Neon Strike's bots):
//   - only SEEING you gives a creature your exact position. A notice meter
//     (`spot`, 0..1) fills while it can see you: slower far away, at the
//     edge of its view, when you're crouched, still or in tall plants;
//     faster when you run, jump or fight. Full = "!" (it knows where you are).
//   - hearing (footsteps, landings, fights, thrown stones) and being told
//     by a friend only give a GUESS (a spot a few metres off), which it goes
//     to check ("?").
//   - they can't climb or swim, and they never go further than `leash`
//     metres from home. Getting up high is a real escape.
//   - one at a time attacks (camp.tokens); the others circle. Every attack
//     has a wind-up you can see (and dodge-roll through).
//  The Gloom Spitter is a floating jelly (`fly`): it drifts round the Needle,
//  keeps its distance and spits slow orbs (they CAN hit you on a wall or in
//  the air). Bat an orb away with a swing, roll through it, and knock the
//  Spitter out of the air with stones (it sinks while it reels).
// =============================================================

import { groundHeight, groundNormal, START, SEA } from './terrain.js';
import { waterDepth, hurt, TUNING } from './player.js';
import { propPush } from './colliders.js';
import { lineOfSight, coverAt } from './senses.js';

export const GLOOM = {
  gloomling: {
    hp: 80,
    r: 0.42, // body radius (m)
    mid: 0.45, // the middle of its body, above its feet (what stones hit)
    eye: 0.72, // eye height
    stoneDmg: 4,
    walk: 1.5,
    run: 5.1, // m/s (you run 5.5, sprint faster)
    accel: 16,
    view: 32, // how far it sees (m)
    fov: 1.2, // half the width of its view (rad)
    attack: {
      range: 2.5, // starts a lunge from this close
      wind: 0.55, // the wind-up you can see coming (s)
      lock: 0.2, // ...the last part of it, the aim is locked (dodge sideways!)
      lunge: 0.24,
      speed: 8.5,
      reach: 0.95, // bites what's this close to its snout
      recover: 0.65,
      dmg: 14,
      push: 5.5,
      cool: 0.8, // before this one attacks again
    },
    stagger: 0.35,
  },
  spitter: {
    fly: true,
    hp: 45,
    r: 0.5,
    mid: 0.35,
    eye: 0.35,
    walk: 1.3, // drifting on patrol (m/s)
    run: 3.4, // after you
    accel: 5,
    climb: 2.6, // up / down (m/s)
    view: 34,
    fov: 1.4, // (a wide eye)
    hover: 2.4, // floats this high over you when it's after you (and ≥ 1.6 m over the ground)
    keep: [7, 12], // the distance it keeps from you (m)
    spit: {
      wind: 0.7, // it swells up (you can see it coming)
      lock: 0.25, // ...the aim is fixed for the last bit
      speed: 10, // the orb (m/s, straight, no gravity: step aside!)
      dmg: 12,
      r: 0.22, // the orb's radius
      range: 17,
      recover: 0.35,
      cool: 1.8, // between spits (+ a little random)
      life: 2.6,
    },
    stoneDmg: 15, // (it's soft: three stones and it pops)
    stagger: 1.7, // a hit knocks it reeling: it drops out of the air (the staff can reach it now)
    drop: 7, // how fast it drops while reeling (m/s)
  },
  // the Gloom Warden: a huge armoured Gloomling that sleeps at the foot of the Old Watch
  warden: {
    boss: true,
    sleeps: true, // starts asleep: blind, and only half hears (`hear`); noise, a hit or a friend's call wakes it
    hp: 520,
    r: 0.95,
    mid: 1.0,
    eye: 2.0,
    stoneDmg: 6,
    walk: 1.2,
    run: 3.6, // big and slow (you're faster)
    accel: 6,
    view: 30,
    fov: 1.1,
    hear: 0.5, // asleep, it hears noises this much of their usual reach
    armour: 0.5, // its stone plates: hits only do this much...
    exposed: 1.6, // ...but after a slam its back crystal is open: ×1.6 (from the full hit)
    getUp: 1.5, // s to get up after waking
    sweep: { range: 3.2, wind: 0.8, lock: 0.25, strike: 0.3, hit: [0.05, 0.2], reach: 3.6, arc: 2.4, dmg: 25, push: 9, recover: 0.75, cool: 0.8 },
    slam: {
      range: 8, // it slams when you're this close (and mostly when you keep your distance)
      wind: 1.1, // it rears up on its back legs
      lock: 0.3,
      strike: 0.25,
      fist: 2.1, // right under its fists (m from the impact, 1.4 m in front of it)
      fistDmg: 30,
      ring: { r0: 1.2, r1: 9.5, speed: 9, w: 0.45, dmg: 20, push: 6 }, // the shockwave: jump it or roll through
      open: 1.8, // exposed for this long (claws stuck in the ground)
      recover: 0.5,
      cool: 3.5,
    },
    summon: 0.5, // at half health it calls two Gloomlings (once)
    stagger: 0.4, // (only heavy hits make it flinch)
  },
  notice: {
    rate: 1.6, // per second, plain view at ~4 m
    decay: 0.2,
    suspect: 0.35, // "?" from here
    behind: 4, // behind it, only a standing body this close gets noticed
  },
  give: 8, // s waiting under someone it can't reach, before going home
  lost: 3, // s without seeing you before it goes searching
  callout: [0.4, 0.9], // s before friends hear the alarm
};

// a little seeded random (tests are repeatable)
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const _n = { x: 0, y: 1, z: 0 };
const _o = { nx: 0, nz: 0 };

// ---------------------------------------------------------------
//  Where a creature may stand / walk
// ---------------------------------------------------------------
function boxOverlap(b, x, z, y, r) {
  if (b.y + b.hy < y + 0.35 || b.y - b.hy > y + 0.9) return null; // under its feet / over its head
  const dx = x - b.x;
  const dz = z - b.z;
  if (dx * dx + dz * dz > (b.r + r) ** 2) return null;
  const lx = dx * b.cos - dz * b.sin;
  const lz = dx * b.sin + dz * b.cos;
  const px = b.hx + r - Math.abs(lx);
  const pz = b.hz + r - Math.abs(lz);
  if (px <= 0 || pz <= 0) return null;
  return { lx, lz, px, pz };
}

// can a creature (radius r) stand at (x, z)? (dry, not a cliff, not inside anything)
export function standable(world, x, z, r = 0.42) {
  if (waterDepth(x, z) > 0.35) return false;
  if (groundNormal(x, z, _n).y < 0.62) return false;
  const y = groundHeight(x, z);
  for (const b of world.boxes) if (boxOverlap(b, x, z, y, r)) return false;
  if (world.trunks) for (const t of world.trunks(x, z)) if (propPush(t, x, z, y + 0.3, r, _o) > 0.02) return false;
  return true;
}

// a step from (x0, z0) to (x1, z1) on foot: dry, not too steep, no ledge
function stepOk(x0, z0, y0, x1, z1) {
  if (waterDepth(x1, z1) > 0.35) return false;
  if (groundNormal(x1, z1, _n).y < 0.62) return false;
  const d = Math.hypot(x1 - x0, z1 - z0);
  return Math.abs(groundHeight(x1, z1) - y0) < 0.35 + d * 1.1;
}

// ---------------------------------------------------------------
//  Camps: where the guards live (built from the world, the same every time)
// ---------------------------------------------------------------
const L = (x, z) => ({ x: START.x + x, z: START.z + z });

// walkable spots on a ring round (cx, cz), radius R (every `step` radians)
function ringSpots(world, cx, cz, R, step, test) {
  const out = [];
  for (let a = 0; a < Math.PI * 2 - 1e-6; a += step) {
    const x = cx + Math.cos(a) * R;
    const z = cz + Math.sin(a) * R;
    if (standable(world, x, z, 0.6) && (!test || test(x, z))) out.push({ x, z, a });
  }
  return out;
}

// pick n patrol loops (k points each) spread round a ring
//  back: walk back along the arc (past the middle points) instead of cutting across (round a spire)
//  off: where the first loop starts (ring angle: x = cos, z = sin)
function patrols(world, cx, cz, R0, R1, n, k, test, span = 0.6, back = false, off = 0.4) {
  const spots = [];
  for (let R = R0; R <= R1 + 1e-6; R += 2) spots.push(...ringSpots(world, cx, cz, R, 0.26, test));
  spots.sort((a, b) => a.a - b.a);
  const out = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2 + off;
    // the spots nearest to angles a0, a0 + span, a0 + 2 span... (one loop per sector)
    const loop = [];
    for (let j = 0; j < k; j++) {
      const want = a0 + j * span;
      let best = null;
      let bd = Infinity;
      for (const s of spots) {
        const d = Math.abs(wrap(s.a - want)) + Math.abs(Math.hypot(s.x - cx, s.z - cz) - (R0 + R1) / 2) * 0.03;
        if (d < bd && !loop.includes(s)) {
          bd = d;
          best = s;
        }
      }
      if (best) loop.push(best);
    }
    if (!loop.length) continue;
    const pts = loop.map((s) => ({ x: s.x, z: s.z }));
    if (back) for (let j = loop.length - 2; j > 0; j--) pts.push({ x: loop[j].x, z: loop[j].z, pass: true });
    out.push(pts);
  }
  return out;
}

// every 1 m cell a creature could walk to from (x0, z0), out to R m (breadth first, so
// each cell knows how far it is on foot). solid = also keep out of trees, rocks and blocks
export function walkArea(world, x0, z0, R, r = 0.5, solid = true) {
  x0 = Math.round(x0);
  z0 = Math.round(z0);
  const n = 2 * R + 1;
  const dist = new Int16Array(n * n).fill(-1);
  const cells = [];
  const q = [[0, 0]];
  dist[R * n + R] = 0;
  for (let h = 0; h < q.length; h++) {
    const [i, j] = q[h];
    const x = x0 + i;
    const z = z0 + j;
    const d = dist[(i + R) * n + (j + R)];
    cells.push({ x, z, d });
    const y = groundHeight(x, z);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di;
      const nj = j + dj;
      if (ni * ni + nj * nj > R * R) continue;
      const k = (ni + R) * n + (nj + R);
      if (dist[k] >= 0) continue;
      dist[k] = 9999; // (looked at)
      if (!stepOk(x, z, y, x0 + ni, z0 + nj) || (solid && !standable(world, x0 + ni, z0 + nj, r))) continue;
      dist[k] = d + 1;
      q.push([ni, nj]);
    }
  }
  const has = (x, z) => {
    const i = Math.round(x) - x0;
    const j = Math.round(z) - z0;
    if (Math.abs(i) > R || Math.abs(j) > R) return false;
    const d = dist[(i + R) * n + (j + R)];
    return d >= 0 && d < 9999;
  };
  // the long way through it (for narrow strips like a ledge)
  let mx = 0;
  let mz = 0;
  for (const c of cells) {
    mx += c.x;
    mz += c.z;
  }
  mx /= cells.length;
  mz /= cells.length;
  let sxx = 0;
  let sxz = 0;
  let szz = 0;
  for (const c of cells) {
    sxx += (c.x - mx) ** 2;
    sxz += (c.x - mx) * (c.z - mz);
    szz += (c.z - mz) ** 2;
  }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  return { cells, has, x0, z0, axis: { x: Math.cos(ang), z: Math.sin(ang) } };
}

// a pacing route along a strip (a ledge): spots every `every` m (on foot) from d0 to d1 out on
// one side of the start, each the roomiest cell at that distance; there and back again
function stripPatrol(area, side, d0, d1, every = 5) {
  const { cells, has, axis, x0, z0 } = area;
  const room = (c) => {
    let n = 0;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (has(c.x + i, c.z + j)) n++;
    return n;
  };
  const pts = [];
  for (let d = d0; d <= d1; d += every) {
    let best = null;
    let bs = -1;
    for (const c of cells) {
      if (Math.abs(c.d - d) > 1 || ((c.x - x0) * axis.x + (c.z - z0) * axis.z) * side <= 0) continue;
      const sc = room(c);
      if (sc > bs) {
        bs = sc;
        best = c;
      }
    }
    if (best) pts.push({ x: best.x, z: best.z, pass: true });
  }
  if (pts.length < 2) return pts;
  // pause at the two ends
  Object.assign(pts[0], { pass: false, end: 'near' });
  Object.assign(pts[pts.length - 1], { pass: false, end: 'far' });
  return [...pts, ...pts.slice(1, -1).reverse()];
}

// a walk round a ring (all walkers on the same ring, evenly spaced, so they stay apart):
// every `every`-th spot is a lookout where it stops and faces OUT for `wait` s
function ringPatrol(world, cx, cz, R, n, test, every = 2, wait = 4, a0 = 0) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * Math.PI * 2;
    // (the nearest walkable spot along that line, a little in or out)
    let spot = null;
    for (const dr of [0, -0.6, 0.6, -1.2, 1.2, -1.8]) {
      const x = cx + Math.sin(a) * (R + dr);
      const z = cz + Math.cos(a) * (R + dr);
      if (standable(world, x, z, 0.6) && (!test || test(x, z))) {
        spot = { x, z };
        break;
      }
    }
    if (!spot) continue;
    // (yaw = the way the -z front points: facing outward along (sin a, cos a))
    pts.push(i % every === 0 ? { ...spot, face: Math.atan2(-Math.sin(a), -Math.cos(a)), wait } : { ...spot, pass: true });
  }
  return pts;
}

// the Spitter's round: a ring in the air (every `every`-th point a lookout facing out)
function flyRing(cx, cz, R, y, n, every, wait, a0 = 0) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * Math.PI * 2;
    const x = cx + Math.sin(a) * R;
    const z = cz + Math.cos(a) * R;
    pts.push(i % every === 0 ? { x, y, z, face: Math.atan2(-Math.sin(a), -Math.cos(a)), wait } : { x, y, z, pass: true });
  }
  return pts;
}

export function buildCamps(world) {
  const camps = [];
  // a lone Gloomling on the path toward Sunward Cliff (it comes out once you have the staff)
  {
    const c = L(64, -56);
    const loop = patrols(world, c.x, c.z, 4, 8, 1, 3, null, 2.1)[0] || [{ x: c.x, z: c.z }];
    camps.push({ id: 'path', name: 'the cliff path', shard: null, x: c.x, z: c.z, leash: 28, tokens: 1, needStaff: true, guards: [{ id: 'path-1', kind: 'gloomling', patrol: loop }] });
  }
  // Mossback Rock: two prowl round the foot of the rock, one paces the top (they can't climb down)
  {
    const s = world.shards.find((q) => q.id === 'forest');
    const top = groundHeight(s.x, s.z);
    const low = patrols(world, s.x, s.z, 11, 16, 2, 4, (x, z) => groundHeight(x, z) < top - 4, 0.55);
    const high = patrols(world, s.x, s.z, 2.5, 4.5, 1, 3, (x, z) => Math.abs(groundHeight(x, z) - top) < 1.2, 2.1);
    const guards = low.map((patrol, i) => ({ id: `forest-${i + 1}`, kind: 'gloomling', patrol }));
    if (high[0]) guards.push({ id: 'forest-top', kind: 'gloomling', patrol: high[0] });
    camps.push({ id: 'forest', name: 'Mossback Rock', shard: 'forest', x: s.x, z: s.z, leash: 45, tokens: 1, guards, seal: { x: s.x, y: s.y, z: s.z } });
  }
  // Cliffside Ledge: two pace the long narrow ledge, one each side of the shard
  {
    const s = world.shards.find((q) => q.id === 'ledge');
    const area = walkArea(world, s.x, s.z, 40, 0.5);
    // (they keep in step: meet near the shard, then walk apart together, again and again)
    const guards = [1, -1].map((side, i) => ({ id: `ledge-${i + 1}`, kind: 'gloomling', patrol: stripPatrol(area, side, 8, 30), sync: `ledge-${2 - i}` }));
    camps.push({ id: 'ledge', name: 'Cliffside Ledge', shard: 'ledge', x: s.x, z: s.z, leash: 42, tokens: 1, guards, seal: { x: s.x, y: s.y, z: s.z } });
  }
  // Mirror Lake Arch: three on the little island (they can't swim: the lake is yours)
  {
    const s = world.shards.find((q) => q.id === 'isle');
    // (they walk round the shore together and stop at 3 lookouts to watch the water: while they
    // stand there, the lake between the lookouts and the middle of the island are behind them.
    // One of those blind spots lines up with the arch: the way in for a quiet swimmer)
    const area = walkArea(world, s.x, s.z, 20, 0.5);
    const lintel = world.boxes.find((b) => b.kind === 'lintel');
    const open = lintel ? lintel.yaw : 0; // (the way through the arch)
    const ring = ringPatrol(world, s.x, s.z, 7, 12, (x, z) => area.has(x, z), 4, 10, open - Math.PI / 3);
    const guards = [0, 1, 2].map((i) => ({ id: `isle-${i + 1}`, kind: 'gloomling', patrol: [...ring.slice(i * 4), ...ring.slice(0, i * 4)] }));
    camps.push({ id: 'isle', name: 'Mirror Lake Arch', shard: 'isle', x: s.x, z: s.z, leash: 22, tokens: 1, guards, seal: { x: s.x, y: s.y, z: s.z } });
  }
  // The Needle: two prowl round the foot of the spire, in step: they meet at the east gap (where
  // the old climb goes up), walk away from it together round the north and south, meet at the west
  // gap and come back. A Spitter drifts round it half way up and stops to watch the land around
  // (its back to the rock: climb while it's round the far side)
  {
    const s = world.shards.find((q) => q.id === 'needle');
    const foot = groundHeight(s.x + 14, s.z);
    const GAP = 1.55; // the east gap's middle (atan2(x, z) round the spire)
    const span = 0.5;
    const edge = GAP - (Math.PI - span * 3) / 2;
    const [a1, a2] = patrols(world, s.x, s.z, 12, 17, 2, 4, (x, z) => groundHeight(x, z) < foot + 3, span, false, Math.PI / 2 - edge);
    a2.reverse(); // (both arcs from their east end to their west end)
    const pingPong = (arc) => [{ ...arc[0], end: 'near' }, ...arc.slice(1, -1), { ...arc[arc.length - 1], end: 'far' }, ...arc.slice(1, -1).reverse().map((q) => ({ ...q, pass: true }))];
    const guards = [
      { id: 'needle-1', kind: 'gloomling', patrol: pingPong(a1), sync: 'needle-2' },
      { id: 'needle-2', kind: 'gloomling', patrol: pingPong(a2), sync: 'needle-1' },
    ];
    guards.push({ id: 'needle-spitter', kind: 'spitter', patrol: flyRing(s.x, s.z, 12.5, foot + 18, 9, 3, 5, 0.3) });
    camps.push({ id: 'needle', name: 'the Needle', shard: 'needle', x: s.x, z: s.z, leash: 30, tokens: 1, guards, seal: { x: s.x, y: s.y, z: s.z } });
  }
  // The Old Watch: the Warden sleeps at the south foot of the tower (the side you come up the
  // cliff), two Gloomlings walk a ring round it and stop at 4 lookouts (S, E, N, W) to watch the
  // plateau. They're always on opposite sides: when both look out east and west, the south is clear
  {
    const s = world.shards.find((q) => q.id === 'watch');
    const tw = world.tower;
    // its bed: south of the tower, clear of the plinth and the fallen stones
    let bed = { x: tw.x, z: tw.z + 9 };
    for (const dz of [9, 10, 11, 8.5, 12]) {
      if (standable(world, tw.x, tw.z + dz, GLOOM.warden.r + 0.2)) {
        bed = { x: tw.x, z: tw.z + dz };
        break;
      }
    }
    const ring = ringPatrol(world, tw.x, tw.z, 15, 12, null, 3, 4, 0);
    const guards = [
      { id: 'watch-warden', kind: 'warden', patrol: [{ ...bed, face: Math.PI, wait: 1e9 }] },
      { id: 'watch-1', kind: 'gloomling', patrol: [...ring.slice(1), ring[0]] },
      { id: 'watch-2', kind: 'gloomling', patrol: [...ring.slice(7), ...ring.slice(0, 7)] },
    ];
    camps.push({ id: 'watch', name: 'the Old Watch', shard: 'watch', x: s.x, z: s.z, leash: 34, tokens: 1, guards, seal: { x: s.x, y: s.y, z: s.z }, boss: 'watch-warden' });
  }
  return camps;
}

// ---------------------------------------------------------------
//  The gloom: every camp + creature, created from the camps and a save
// ---------------------------------------------------------------
//  save = { camps: { [id]: { defeated: [guard ids], broken: bool, cleared: bool } } }
export function createGloom(world, save = {}, seed = 7) {
  const camps = buildCamps(world);
  const G = { world, camps, list: [], orbs: [], rings: [], events: [], noises: [], time: 0, rand: rng(seed), tension: 0, calls: [], hasStaff: false, nextOrb: 1 };
  for (const camp of camps) {
    const s = save.camps?.[camp.id] || {};
    camp.defeated = new Set(s.defeated || []);
    camp.cleared = !!s.cleared;
    camp.broken = !!s.broken || camp.cleared;
    camp.unbind = 0;
    camp.active = false;
    camp.inUse = 0; // attack tokens taken
    for (const g of camp.guards) {
      if (camp.cleared || camp.defeated.has(g.id)) continue;
      G.list.push(spawn(camp, g));
    }
  }
  return G;
}

// where a creature starts / goes home to (a flyer's points carry their own height)
const homeY = (pt) => pt.y ?? groundHeight(pt.x, pt.z);

function spawn(camp, g) {
  const K = GLOOM[g.kind];
  const p0 = g.patrol[0];
  return {
    id: g.id, kind: g.kind, camp, def: g, K,
    x: p0.x, y: homeY(p0), z: p0.z, yaw: p0.face ?? 0, yawWant: p0.face ?? 0, vx: 0, vy: 0, vz: 0, steer: 0, side: 1,
    px: p0.x, py: homeY(p0), pz: p0.z, pyaw: p0.face ?? 0, // (last step's: the renderer draws in between)
    hp: K.hp, state: K.sleeps ? 'sleep' : 'patrol', t: 0, pi: 0, wait: 0, waitAt: 0, leftEnd: null, leftAt: -1, look: 0,
    spot: 0, vis: 0, guess: null, seen: null, lostT: 0, senseT: 0,
    atkDir: 0, bit: false, coolUntil: 0, token: false, stuckT: 0, patStuck: 0, bestD: Infinity, waitT: 0,
    stagger: 0, dead: false, fade: 0, alive: true,
    // what the renderer reads: how far into the wind-up / lunge (0..1), the head's look
    anim: { wind: 0, lunge: 0, hurt: 0, speed: 0, headYaw: 0, alert: 0, spit: 0 },
    aim: null, // (a Spitter: where it's about to spit)
    drowse: 0, atk: null, summoned: false, // (the Warden: how close to waking, which attack, called for help yet)
  };
}

// the save for this camp state
export function gloomSave(G) {
  const out = {};
  for (const c of G.camps) out[c.id] = { defeated: [...c.defeated], broken: c.broken, cleared: c.cleared };
  return { camps: out };
}

// is this shard still sealed?
export function sealed(G, shardId) {
  const c = G.camps.find((q) => q.shard === shardId);
  return !!c && !c.broken;
}

// knocked out: every guard still standing heals and goes home
export function resetGloom(G) {
  for (const c of G.list) {
    if (c.dead) continue;
    if (c.def.add) {
      // (called up by the Warden: they melt away)
      c.dead = true;
      c.alive = false;
      continue;
    }
    const p0 = c.def.patrol[0];
    const y = homeY(p0);
    const face = p0.face ?? c.yaw;
    Object.assign(c, { x: p0.x, z: p0.z, y, px: p0.x, pz: p0.z, py: y, yaw: face, pyaw: face, vx: 0, vy: 0, vz: 0, hp: c.K.hp, state: c.K.sleeps ? 'sleep' : 'patrol', t: 0, pi: 0, spot: 0, guess: null, seen: null, stagger: 0, token: false, waitT: 0, aim: null, drowse: 0, atk: null, summoned: false });
  }
  for (let i = G.list.length - 1; i >= 0; i--) if (G.list[i].def.add) G.list.splice(i, 1);
  G.orbs.length = 0;
  G.rings.length = 0;
  for (const camp of G.camps) {
    camp.inUse = 0;
    camp.unbind = 0;
  }
  G.calls.length = 0;
}

// the shard was taken: the camp is cleared, whoever's left fades away
export function clearCamp(G, shardId) {
  const camp = G.camps.find((q) => q.shard === shardId);
  if (!camp || camp.cleared) return null;
  camp.cleared = camp.broken = true;
  for (const c of G.list) if (c.camp === camp && !c.dead) kill(G, c, false);
  return camp;
}

// ---------------------------------------------------------------
//  Senses
// ---------------------------------------------------------------
const PTS = [0.35, 1.0, 1.55]; // knees, chest, head: how much of you it can see
function canSee(world, c, p) {
  const ex = c.x - Math.sin(c.yaw) * 0.35;
  const ez = c.z - Math.cos(c.yaw) * 0.35;
  const ey = c.y + c.K.eye;
  let n = 0;
  const crouch = p.sneak ? 0.62 : 1;
  for (const h of PTS) {
    const y = p.pos.y + h * crouch;
    // (under the water you're hidden: a swimmer only shows their head)
    if (y > SEA + 0.05 && lineOfSight(world, ex, ey, ez, p.pos.x, y, p.pos.z)) n++;
  }
  return n / PTS.length;
}

function playerSpeed(p) {
  return Math.hypot(p.vel.x, p.vel.z);
}

// how fast the notice meter fills while it can see you
export function noticeRate(c, p, vis) {
  const N = GLOOM.notice;
  const K = c.K;
  const dx = p.pos.x - c.x;
  const dz = p.pos.z - c.z;
  const d = Math.hypot(dx, dz, p.pos.y + 1 - c.y - K.eye);
  if (d > K.view || vis <= 0) return 0;
  const ang = Math.abs(wrap(Math.atan2(-dx, -dz) - c.yaw));
  let rate = N.rate * vis;
  if (ang > K.fov) {
    // behind it: only someone standing right there
    if (d > N.behind || p.sneak) return 0;
    rate *= 0.8;
  } else rate *= 1 - 0.5 * smooth(K.fov * 0.5, K.fov, ang); // the edge of its view
  rate *= clamp(1 - (d - 4) / (K.view - 4), 0.07, 1) ** 1.3; // far away
  if (p.sneak) rate *= 0.4;
  rate *= 1 - 0.85 * coverAt(p.pos.x, p.pos.z, p.sneak);
  if (p.state === 'swim') rate *= 0.6; // (just a head among the ripples)
  const sp = playerSpeed(p);
  rate *= p.state === 'air' || p.state === 'glide' ? 1.6 : sp < 0.3 ? 0.55 : sp > 6.5 ? 2 : sp > 4 ? 1.5 : 1;
  const a = p.act;
  if (a && (a.kind === 'swing' || a.kind === 'charge' || a.kind === 'burst' || a.kind === 'throw')) rate *= 2.2; // the staff's light
  if (c.guess && Math.hypot(c.guess.x - p.pos.x, c.guess.z - p.pos.z) < 4) rate *= 1.6; // looking for you there
  return rate;
}

// a GUESS of where you are (never exact): heard something, got hit, a friend called
function rememberGuess(G, c, x, z, bump) {
  // (it only goes and looks as far as the edge of its patch)
  const camp = c.camp;
  const dx = x - camp.x;
  const dz = z - camp.z;
  const d = Math.hypot(dx, dz);
  const R = camp.leash - 2;
  if (d > R) {
    x = camp.x + (dx / d) * R;
    z = camp.z + (dz / d) * R;
  }
  c.guess = { x, z, t: G.time };
  c.spot = Math.min(0.9, Math.max(c.spot, GLOOM.notice.suspect) + bump);
  if (c.state === 'sleep' || c.state === 'wake') {
    if (c.state === 'sleep') wakeUp(G, c);
    return;
  }
  if (c.state === 'patrol' || c.state === 'return' || c.state === 'search') {
    c.state = 'suspect';
    c.t = 0;
    G.events.push({ type: 'gloomSuspect', id: c.id, x: c.x, y: c.y, z: c.z });
  } else if (c.state === 'investigate') c.t = Math.min(c.t, 6); // (a new noise: a bit longer, never for ever)
}

// SEEN: the one exact position
function remember(G, c, p) {
  c.seen = { x: p.pos.x, y: p.pos.y, z: p.pos.z, t: G.time };
  c.lostT = 0;
}

function alert(G, c, p) {
  const was = c.state;
  c.spot = 1;
  remember(G, c, p);
  if (was === 'chase' || was === 'windup' || was === 'lunge' || was === 'strike' || was === 'exposed' || was === 'recover' || was === 'wait' || was === 'hurt' || was === 'wake') return;
  if (was === 'sleep') wakeUp(G, c); // (it gets up first, then comes for you)
  else {
    c.state = 'chase';
    c.t = 0;
  }
  c.bestD = Infinity;
  c.stuckT = 0;
  G.events.push({ type: 'gloomAlert', id: c.id, x: c.x, y: c.y, z: c.z });
  callFriends(G, c, p);
}

// it howls: friends nearby come and look (late, and a few metres off)
function callFriends(G, c, p) {
  for (const o of G.list) {
    if (o === c || o.dead || o.camp !== c.camp || o.spot >= 1) continue;
    if (Math.hypot(o.x - c.x, o.z - c.z) > 28) continue;
    const a = G.rand() * Math.PI * 2;
    const r = 1 + G.rand() * 3;
    const [d0, d1] = GLOOM.callout;
    G.calls.push({ c: o, at: G.time + d0 + G.rand() * (d1 - d0), x: p.pos.x + Math.cos(a) * r, z: p.pos.z + Math.sin(a) * r });
  }
}

// the Warden wakes up (it gets up for `getUp` s, then looks for you)
function wakeUp(G, c) {
  c.state = 'wake';
  c.t = 0;
  c.drowse = 0;
  G.events.push({ type: 'wardenWake', id: c.id, x: c.x, y: c.y, z: c.z });
}

// at half health the Warden howls up two Gloomlings beside it (they come for where IT last saw you)
function summon(G, c) {
  c.summoned = true;
  c.anim.roar = G.time;
  G.events.push({ type: 'wardenSummon', id: c.id, x: c.x, y: c.y + 1.5, z: c.z });
  for (const s of [-1, 1]) {
    // (either side of it, on ground they can stand on; else right behind it)
    const fx = -Math.sin(c.yaw);
    const fz = -Math.cos(c.yaw);
    let x = c.x - fz * s * 2.2 - fx * 0.6;
    let z = c.z + fx * s * 2.2 - fz * 0.6;
    if (!G.world || !standable(G.world, x, z) || !stepOk(c.x, c.z, c.y, x, z)) {
      x = c.x - fx * (1.6 + 0.8 * (s + 1));
      z = c.z - fz * (1.6 + 0.8 * (s + 1));
      if (!G.world || !standable(G.world, x, z)) {
        x = c.x;
        z = c.z;
      }
    }
    const def = { id: `${c.id}-add${s > 0 ? 2 : 1}`, kind: 'gloomling', patrol: [{ x, z }], add: true };
    const a = spawn(c.camp, def);
    a.yaw = a.pyaw = c.yaw;
    a.state = 'chase';
    a.spot = 1;
    a.seen = c.seen ? { ...c.seen } : null;
    a.coolUntil = G.time + 0.8;
    a.anim.hurt = 0.4; // (it rises out of the ground: the renderer fades it in)
    a.born = G.time;
    G.list.push(a);
  }
}

// ---------------------------------------------------------------
//  Hits on the creatures (from the player's strikes)
// ---------------------------------------------------------------
function damage(G, c, p, dmg, push, dirx, dirz, kind, from) {
  if (c.dead) return;
  const K = c.K;
  if (K.boss) return bossDamage(G, c, p, dmg, push, dirx, dirz, kind, from);
  c.hp -= dmg;
  G.events.push({ type: 'gloomHit', id: c.id, x: c.x, y: c.y + 0.5, z: c.z, dmg, kind, dead: c.hp <= 0 });
  if (c.hp <= 0) {
    kill(G, c, true);
    return;
  }
  // mid wind-up it's braced: light swings and stones still hurt, but only a heavy hit
  // (the third swing, a light burst) knocks it out of it
  // (a Spitter is never braced: a stone always knocks it reeling)
  if (c.state === 'windup' && !c.K.fly && (kind === 'stone' || (kind === 'swing' && push < 7))) {
    c.anim.hurt = 0.6;
    return;
  }
  // knocked back + staggered
  if (c.token) {
    c.token = false;
    c.camp.inUse--;
  }
  c.vx = dirx * push;
  c.vz = dirz * push;
  c.stagger = c.K.fly ? c.K.stagger : kind === 'stone' ? 0.15 : c.K.stagger * (push > 7 ? 1.7 : 1);
  c.aim = null;
  c.state = 'hurt';
  c.t = 0;
  c.anim.hurt = 1;
  // it knows where that came from (you're right there)
  if (kind === 'stone') {
    // a stone: it knows roughly which way it came from (the thrower's spot, a few metres off)
    const err = 0.15 * Math.hypot(from.x - c.x, from.z - c.z) + 0.5;
    const a = G.rand() * Math.PI * 2;
    rememberGuess(G, c, from.x + Math.cos(a) * err, from.z + Math.sin(a) * err, 0.4);
  }
  else alert(G, c, p);
}

// the Warden: armoured (hits do less), except while its crystal is open after a slam (much more).
// It's never knocked about: only a heavy hit (the third swing, a burst) makes it flinch, and
// nothing stops a wind-up or a slam once it has started
function bossDamage(G, c, p, dmg, push, dirx, dirz, kind, from) {
  const K = c.K;
  const open = c.state === 'exposed';
  const n = Math.round(dmg * (open ? K.exposed : K.armour));
  c.hp -= n;
  G.events.push({ type: 'gloomHit', id: c.id, x: c.x, y: c.y + 1.4, z: c.z, dmg: n, kind, dead: c.hp <= 0, crit: open });
  if (c.hp <= 0) {
    kill(G, c, true);
    return;
  }
  c.anim.hurt = open ? 1 : 0.6;
  if (!c.summoned && c.hp <= K.hp * K.summon) summon(G, c);
  // asleep: that woke it up! (a swing: you're right there; a stone: it knows roughly where from)
  if (c.state === 'sleep' || c.state === 'wake') {
    if (kind === 'stone') {
      const err = 0.15 * Math.hypot(from.x - c.x, from.z - c.z) + 0.5;
      const a = G.rand() * Math.PI * 2;
      c.guess = { x: from.x + Math.cos(a) * err, z: from.z + Math.sin(a) * err, t: G.time };
      c.spot = Math.max(c.spot, 0.9);
      if (c.state === 'sleep') wakeUp(G, c);
    } else alert(G, c, p);
    return;
  }
  const busy = c.state === 'windup' || c.state === 'strike' || c.state === 'exposed';
  if (!busy && push >= 7) {
    if (c.token) {
      c.token = false;
      c.camp.inUse--;
    }
    c.vx = dirx * push * 0.15;
    c.vz = dirz * push * 0.15;
    c.stagger = K.stagger;
    c.state = 'hurt';
    c.t = 0;
  }
  if (kind === 'stone' && c.spot < 1) {
    const err = 0.15 * Math.hypot(from.x - c.x, from.z - c.z) + 0.5;
    const a = G.rand() * Math.PI * 2;
    rememberGuess(G, c, from.x + Math.cos(a) * err, from.z + Math.sin(a) * err, 0.4);
  } else if (kind !== 'stone') alert(G, c, p);
}

function kill(G, c, byPlayer) {
  c.dead = true;
  c.state = 'dead';
  c.t = 0;
  if (c.token) {
    c.token = false;
    c.camp.inUse--;
  }
  c.camp.defeated.add(c.id);
  G.events.push({ type: 'gloomDead', id: c.id, x: c.x, y: c.y + 0.4, z: c.z, byPlayer });
  // the last guard: the seal shatters
  const camp = c.camp;
  if (byPlayer && !camp.broken && camp.guards.every((g) => camp.defeated.has(g.id)) && !G.list.some((o) => o.camp === camp && !o.dead)) {
    camp.broken = true;
    G.events.push({ type: 'sealBroken', camp: camp.id, how: 'fight', ...(camp.seal || { x: c.x, y: c.y, z: c.z }) });
  }
}

function applyStrikes(G, p, cb) {
  for (const k of p.strikes) {
    if (k.kind === 'swing') {
      for (const c of G.list) {
        if (c.dead || !c.camp.active) continue;
        const dx = c.x - k.x;
        const dz = c.z - k.z;
        const d = Math.hypot(dx, dz);
        if (d - c.K.r > k.reach || Math.abs(c.y + c.K.mid - 0.05 - (k.y + 0.9)) > 1.6) continue;
        const ang = Math.abs(wrap(Math.atan2(-dx, -dz) - k.yaw));
        if (d > 0.6 && ang > k.arc / 2 + Math.atan2(c.K.r, d)) continue;
        damage(G, c, p, k.dmg, k.push, dx / (d || 1), dz / (d || 1), 'swing');
      }
    } else if (k.kind === 'burst') {
      for (const c of G.list) {
        if (c.dead || !c.camp.active) continue;
        const dx = c.x - k.x;
        const dz = c.z - k.z;
        const d = Math.hypot(dx, dz);
        if (d - c.K.r > k.r || Math.abs(c.y - k.y) > 2.5) continue;
        damage(G, c, p, Math.round(k.dmg * (1 - 0.35 * clamp(d / k.r, 0, 1))), k.push, dx / (d || 1), dz / (d || 1), 'burst');
      }
    }
  }
  // a swing bats an orb back at whoever spat it; a burst pops every orb round you
  for (const k of p.strikes) {
    if (k.kind !== 'swing' && k.kind !== 'burst') continue;
    for (const o of G.orbs) {
      if (o.gone) continue;
      const dx = o.x - k.x;
      const dz = o.z - k.z;
      const d = Math.hypot(dx, dz);
      if (k.kind === 'swing') {
        if (d > k.reach + 0.4 || Math.abs(o.y - (k.y + 1.1)) > 1.3) continue;
        if (d > 0.6 && Math.abs(wrap(Math.atan2(-dx, -dz) - k.yaw)) > k.arc / 2 + 0.3) continue;
      } else if (d > k.r || Math.abs(o.y - k.y - 1) > 2.5) continue;
      const by = k.kind === 'swing' && !o.back && G.list.find((c) => c.id === o.from && !c.dead);
      if (by) {
        // back the way it came, straight at its mouth (a little faster)
        const ax = by.x - o.x;
        const ay = by.y + by.K.mid - o.y;
        const az = by.z - o.z;
        const al = Math.hypot(ax, ay, az) || 1;
        const sp = GLOOM.spitter.spit.speed * 1.5;
        o.vx = (ax / al) * sp;
        o.vy = (ay / al) * sp;
        o.vz = (az / al) * sp;
        o.back = true;
        o.t = 0;
        G.events.push({ type: 'orbBat', x: o.x, y: o.y, z: o.z });
        continue;
      }
      o.gone = true;
      G.events.push({ type: 'orbPop', x: o.x, y: o.y, z: o.z, batted: true });
    }
  }
  // flying stones that hit a creature
  if (cb) {
    for (const s of cb.stones) {
      if (s.rest || s.hitGloom || s.t > 3) continue;
      for (const c of G.list) {
        if (c.dead || !c.camp.active) continue;
        if ((s.x - c.x) ** 2 + (s.y - c.y - c.K.mid) ** 2 + (s.z - c.z) ** 2 > (c.K.r + 0.1) ** 2) continue;
        s.hitGloom = true;
        const sp = Math.hypot(s.vx, s.vz) || 1;
        damage(G, c, p, c.K.stoneDmg, 2, s.vx / sp, s.vz / sp, 'stone', { x: s.ox, z: s.oz });
        s.vx *= -0.25;
        s.vz *= -0.25;
        break;
      }
    }
  }
}

// ---------------------------------------------------------------
//  Moving about
// ---------------------------------------------------------------
// is the way ahead (heading h, `dist` metres) clear?
function clearAhead(world, c, h, dist) {
  const fx = -Math.sin(h);
  const fz = -Math.cos(h);
  let x0 = c.x;
  let z0 = c.z;
  let y0 = c.y;
  for (let s = 0.6; s <= dist + 1e-6; s += 0.6) {
    const x = c.x + fx * s;
    const z = c.z + fz * s;
    if (!stepOk(x0, z0, y0, x, z) || !standable(world, x, z, c.K.r)) return false;
    x0 = x;
    z0 = z;
    y0 = groundHeight(x, z);
  }
  return true;
}

// pick a heading toward `want` that isn't blocked (tried at the sense ticks)
function steer(world, c, want) {
  const offs = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.8, -1.8];
  for (const o of offs) {
    const h = want + o * c.side;
    if (clearAhead(world, c, h, 1.8)) {
      c.steer = h;
      if (o) c.side = o > 0 ? c.side : -c.side; // keep going round the same side
      return true;
    }
  }
  c.steer = want;
  return false;
}

function move(world, G, c, p, dt, wantSpeed) {
  const K = c.K;
  // accelerate toward the steered heading
  const tx = -Math.sin(c.steer) * wantSpeed;
  const tz = -Math.cos(c.steer) * wantSpeed;
  const k = 1 - Math.exp(-dt * (c.state === 'hurt' ? 4 : K.accel / Math.max(1, wantSpeed)));
  if (c.state !== 'lunge') {
    c.vx += (tx - c.vx) * k;
    c.vz += (tz - c.vz) * k;
  }
  let nx = c.x + c.vx * dt;
  let nz = c.z + c.vz * dt;
  if (!stepOk(c.x, c.z, c.y, nx, nz)) {
    if (stepOk(c.x, c.z, c.y, nx, c.z)) {
      nz = c.z;
      c.vz = 0;
    } else if (stepOk(c.x, c.z, c.y, c.x, nz)) {
      nx = c.x;
      c.vx = 0;
    } else {
      nx = c.x;
      nz = c.z;
      c.vx = c.vz = 0;
    }
  }
  // push out of trunks, rocks, bushes, blocks
  const y = groundHeight(nx, nz);
  if (world.trunks) {
    for (const t of world.trunks(nx, nz)) {
      const d = propPush(t, nx, nz, y + 0.3, K.r, _o);
      if (d > 0) {
        nx += _o.nx * d;
        nz += _o.nz * d;
      }
    }
  }
  for (const b of world.boxes) {
    const o = boxOverlap(b, nx, nz, y, K.r);
    if (!o) continue;
    // out through the nearer side (block's frame back to the world)
    let lx = o.lx;
    let lz = o.lz;
    if (o.px < o.pz) lx += Math.sign(lx || 1) * o.px;
    else lz += Math.sign(lz || 1) * o.pz;
    nx = b.x + lx * b.cos + lz * b.sin;
    nz = b.z - lx * b.sin + lz * b.cos;
  }
  // (the push-out mustn't land it in the lake or on a cliff)
  if (!stepOk(c.x, c.z, c.y, nx, nz)) {
    nx = c.x;
    nz = c.z;
  }
  c.x = nx;
  c.z = nz;
  c.y = groundHeight(nx, nz);
  c.anim.speed = Math.hypot(c.vx, c.vz);
}

// keep apart from each other and from you
// a small shove (from bumping into each other / you): only onto ground it could walk to
function nudge(world, c, dx, dz) {
  // (a few cm per step at most: bumps push, they never teleport)
  const d = Math.hypot(dx, dz);
  if (d > 0.12) {
    dx *= 0.12 / d;
    dz *= 0.12 / d;
  }
  const x = c.x + dx;
  const z = c.z + dz;
  if (!stepOk(c.x, c.z, c.y, x, z) || !standable(world, x, z, c.K.r * 0.8)) return;
  c.x = x;
  c.z = z;
  c.y = groundHeight(x, z);
}
// the Warden shoves you out of its way (a few cm a step, only onto ground you could stand on)
function shove(world, p, dx, dz) {
  if (p.state !== 'ground') return false;
  const d = Math.hypot(dx, dz);
  if (d > 0.12) {
    dx *= 0.12 / d;
    dz *= 0.12 / d;
  }
  const x = p.pos.x + dx;
  const z = p.pos.z + dz;
  if (Math.abs(groundHeight(x, z) - p.pos.y) > 0.4 || !standable(world, x, z, 0.3)) return false;
  p.pos.x = x;
  p.pos.z = z;
  return true;
}
function separate(world, G, p) {
  const L2 = G.list;
  for (let i = 0; i < L2.length; i++) {
    const a = L2[i];
    if (a.dead || !a.camp.active || a.K.fly) continue; // (flyers float over it all)
    for (let j = i + 1; j < L2.length; j++) {
      const b = L2[j];
      if (b.dead || !b.camp.active || b.K.fly || Math.abs(a.y - b.y) > 1.5) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      const m = a.K.r + b.K.r + 0.15;
      if (d < m && d > 1e-6) {
        const k = (m - d) / 2 / d;
        nudge(world, a, -dx * k, -dz * k);
        nudge(world, b, dx * k, dz * k);
      }
    }
    const dx = a.x - p.pos.x;
    const dz = a.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    const m = a.K.r + 0.35;
    if (d < m && d > 1e-6 && Math.abs(p.pos.y - a.y) < 1.5) {
      if (a.K.boss && shove(world, p, (-dx / d) * (m - d), (-dz / d) * (m - d))) continue; // (it's too big to push about)
      nudge(world, a, (dx / d) * (m - d), (dz / d) * (m - d));
    }
  }
}

// can it get to where it last saw you on foot? (not up a wall, on a block, in the water or in the air)
function reachable(seen, c) {
  if (waterDepth(seen.x, seen.z) > 0.4) return false;
  // right above it on a ledge
  if (seen.y - c.y > 2.2 && Math.hypot(seen.x - c.x, seen.z - c.z) < 6) return false;
  return seen.y - groundHeight(seen.x, seen.z) < 1.1;
}

// ---------------------------------------------------------------
//  Flyers (the Gloom Spitter)
// ---------------------------------------------------------------
// float toward (tx, ty, tz) at up to `speed`: never into the ground (it rises over a slope; a wall
// ahead stops it), never out of its patch
function flyMove(world, c, dt, tx, ty, tz, speed) {
  const K = c.K;
  let wx = 0;
  let wz = 0;
  let wy = 0;
  if (tx !== null) {
    const dx = tx - c.x;
    const dz = tz - c.z;
    const d = Math.hypot(dx, dz);
    const s = Math.min(speed, d * 1.5); // (eases in as it arrives)
    if (d > 1e-4) {
      wx = (dx / d) * s;
      wz = (dz / d) * s;
    }
    wy = clamp((ty - c.y) * 1.5, c.state === 'hurt' ? -K.drop : -K.climb, K.climb);
  }
  const k = 1 - Math.exp(-dt * (c.state === 'hurt' ? 2.5 : c.state === 'windup' ? 9 : K.accel));
  c.vx += (wx - c.vx) * k;
  c.vz += (wz - c.vz) * k;
  c.vy += (wy - c.vy) * (c.state === 'hurt' ? 1 - Math.exp(-dt * 8) : k);
  let nx = c.x + c.vx * dt;
  let nz = c.z + c.vz * dt;
  let ny = c.y + c.vy * dt;
  const low = c.state === 'hurt' ? 0.7 : 1.1; // (how close to the ground it'll go)
  const g1 = groundHeight(nx, nz);
  if (ny < g1 + low) {
    // the ground rises ahead: a gentle slope it floats up; a wall (more than it can climb this step) stops it
    if (g1 + low - c.y > K.climb * dt * 2 + 0.02) {
      nx = c.x;
      nz = c.z;
      c.vx *= 0.5;
      c.vz *= 0.5;
    }
    ny = Math.max(ny, Math.min(groundHeight(nx, nz) + low, c.y + K.climb * dt * 2));
    c.vy = Math.max(c.vy, 0);
  }
  // trunks, tall rocks: pushed out sideways (at its own height; a bit at a time, never a jump)
  if (world.trunks) {
    for (const t of world.trunks(nx, nz)) {
      const d = Math.min(propPush(t, nx, nz, ny + K.mid, K.r, _o), 0.12);
      if (d <= 0) continue;
      // dropping onto a rock / stump from above: it settles on top
      if (c.y + K.mid >= t.top - 0.25) ny = Math.max(ny, t.top - K.mid);
      else {
        nx += _o.nx * d;
        nz += _o.nz * d;
      }
    }
  }
  // blocks: pushed out sideways (it never sits inside a ruin)
  for (const b of world.boxes) {
    if (ny + K.mid * 2 < b.y - b.hy || ny > b.y + b.hy) continue;
    const dx = nx - b.x;
    const dz = nz - b.z;
    if (dx * dx + dz * dz > (b.r + K.r) ** 2) continue;
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    const px = b.hx + K.r - Math.abs(lx);
    const pz = b.hz + K.r - Math.abs(lz);
    if (px <= 0 || pz <= 0) continue;
    // coming down onto its top: it settles there (no sideways jump)
    if (c.y >= b.y + b.hy - 0.3) {
      ny = b.y + b.hy + 0.02;
      continue;
    }
    let ox = lx;
    let oz = lz;
    if (px < pz) ox += Math.sign(lx || 1) * px;
    else oz += Math.sign(lz || 1) * pz;
    nx = b.x + ox * b.cos + oz * b.sin;
    nz = b.z - ox * b.sin + oz * b.cos;
  }
  // its patch
  const camp = c.camp;
  const hx = nx - camp.x;
  const hz = nz - camp.z;
  const hd = Math.hypot(hx, hz);
  if (hd > camp.leash + 2) {
    nx = camp.x + (hx / hd) * (camp.leash + 2);
    nz = camp.z + (hz / hd) * (camp.leash + 2);
  }
  c.x = nx;
  c.y = Math.max(ny, groundHeight(nx, nz) + 0.4);
  c.z = nz;
  c.anim.speed = Math.hypot(c.vx, c.vz);
}

// the highest thing to land on under (x, y, z): the ground, a block top, a rock / stump top
function floorUnder(world, x, z, y) {
  let h = groundHeight(x, z);
  for (const b of world.boxes) {
    const top = b.y + b.hy;
    if (top > y + 0.05 || top <= h) continue;
    const dx = x - b.x;
    const dz = z - b.z;
    if (Math.abs(dx * b.cos - dz * b.sin) < b.hx && Math.abs(dx * b.sin + dz * b.cos) < b.hz) h = top;
  }
  if (world.trunks) for (const t of world.trunks(x, z)) if (t.top <= y + 0.05 && t.top > h && propPush(t, x, z, t.top - 0.05, 0.05, _o) > 0) h = t.top;
  return h;
}

// one step of a Spitter's mind; returns how tense things are (0..1)
function stepFlyer(world, G, c, p, dt, dxp, dzp, dp, fromHome, youFromHome) {
  const K = c.K;
  const S = K.spit;
  const camp = c.camp;
  let tension = 0;
  let to = null; // where it's floating to { x, y, z }
  let speed = 0;
  let face = null;
  const hoverAt = (x, z, over) => Math.max(over, groundHeight(x, z) + 1.6);
  switch (c.state) {
    case 'patrol': {
      const pt = c.def.patrol[c.pi % c.def.patrol.length];
      const d = Math.hypot(pt.x - c.x, pt.z - c.z);
      if (pt.pass && d < 1.5) c.pi++;
      else if (d < 0.9) {
        c.wait += dt;
        c.look = Math.sin(c.wait * 1.1) * 0.7;
        if (pt.face !== undefined) face = pt.face;
        to = pt;
        speed = 0.3;
        if (c.wait > (pt.wait ?? 2)) {
          c.wait = 0;
          c.pi++;
        }
      } else {
        to = pt;
        speed = K.walk;
        c.look = 0;
      }
      if (c.spot > 0) c.spot = Math.max(0, c.spot - dt * 0.05);
      break;
    }
    case 'suspect':
      if (c.guess) face = Math.atan2(-(c.guess.x - c.x), -(c.guess.z - c.z));
      if (c.t > 0.9) {
        c.state = 'investigate';
        c.t = 0;
        c.stuckT = 0;
      }
      break;
    case 'investigate': {
      if (c.anim.speed < 0.3 && c.t > 1) c.stuckT += dt;
      else c.stuckT = 0;
      const g = c.guess;
      if (!g || Math.hypot(g.x - c.x, g.z - c.z) < 2 || c.t > 10 || c.stuckT > 2.5) {
        c.state = 'search';
        c.t = 0;
        c.stuckT = 0;
      } else {
        // (it looks from a little way off and up: it doesn't need to get close)
        to = { x: g.x, y: hoverAt(g.x, g.z, c.y), z: g.z };
        speed = K.walk * 1.6;
      }
      break;
    }
    case 'search':
      c.look = Math.sin(c.t * 1.8) * 1.2;
      if (c.t > 3) {
        c.state = 'return';
        c.t = 0;
        c.guess = null;
      }
      break;
    case 'return': {
      const pt = c.def.patrol[0];
      if (Math.hypot(pt.x - c.x, pt.z - c.z) < 1.5 && Math.abs(pt.y - c.y) < 1.5) {
        c.state = 'patrol';
        c.pi = 0;
        c.t = 0;
      } else {
        to = pt;
        speed = K.run * 0.6;
      }
      c.hp = Math.min(K.hp, c.hp + dt * 3);
      break;
    }
    case 'chase': {
      tension = 1 - clamp((dp - 10) / 30, 0, 1);
      if (c.vis > 0) c.lostT = 0;
      else c.lostT += dt;
      if (c.lostT > GLOOM.lost + 1) {
        c.state = c.seen ? 'investigate' : 'search';
        c.t = 0;
        c.spot = 0.6;
        c.guess = c.seen ? { x: c.seen.x, z: c.seen.z, t: c.seen.t } : null;
        break;
      }
      if (fromHome > camp.leash + 1 || youFromHome > camp.leash + 8) {
        c.state = 'return';
        c.t = 0;
        c.spot = 0.5;
        break;
      }
      const g = c.seen;
      if (!g) break;
      // keep its distance, drifting round you (lost sight of you? come round the other way)
      const dx = c.x - g.x;
      const dz = c.z - g.z;
      const d = Math.hypot(dx, dz) || 1;
      if (c.vis === 0 && c.lostT > 0.6 && c.t > 1.5) {
        c.side = -c.side;
        c.t = 0;
      }
      const want = clamp(d, K.keep[0] + 1, K.keep[1] - 1);
      let a = Math.atan2(dx, dz) + c.side * (d < K.keep[1] + 2 ? 0.35 : 0);
      let tx = 0;
      let tz = 0;
      let ty = 0;
      // (not up over a steep bank, high above you: further round, where the ground is low)
      for (let i = 0; i < 5; i++, a += c.side * 0.6) {
        tx = g.x + Math.sin(a) * want;
        tz = g.z + Math.cos(a) * want;
        ty = hoverAt(tx, tz, g.y + K.hover);
        if (ty < g.y + K.hover + 2.5) break;
      }
      to = { x: tx, y: ty, z: tz };
      speed = d < K.keep[0] ? K.run : d > K.keep[1] + 3 ? K.run : K.walk * 1.2;
      face = Math.atan2(-(g.x - c.x), -(g.z - c.z));
      // spit (when it can see you, and you're in range)
      const d3 = Math.hypot(dxp, p.pos.y + 1 - c.y - K.mid, dzp);
      if (c.vis > 0 && d3 < S.range && G.time > c.coolUntil && p.state !== 'down') {
        c.state = 'windup';
        c.t = 0;
        c.aim = { x: p.pos.x, y: p.pos.y + 1, z: p.pos.z };
        G.events.push({ type: 'spitWindup', id: c.id, x: c.x, y: c.y + K.mid, z: c.z });
      }
      break;
    }
    case 'windup': {
      tension = 1;
      // it swells up; tracks you (while it can see you) until the aim locks
      if (c.t < S.wind - S.lock && c.vis > 0) c.aim = { x: p.pos.x, y: p.pos.y + 1, z: p.pos.z };
      c.anim.wind = c.t / S.wind;
      if (c.aim) face = Math.atan2(-(c.aim.x - c.x), -(c.aim.z - c.z));
      to = { x: c.x, y: c.y, z: c.z };
      speed = 0;
      if (c.t >= S.wind) {
        // spit: from its mouth, straight at where it aimed
        const fx = -Math.sin(c.yaw);
        const fz = -Math.cos(c.yaw);
        const ox = c.x + fx * (K.r + 0.15);
        const oy = c.y + K.mid - 0.1;
        const oz = c.z + fz * (K.r + 0.15);
        const ax = c.aim.x - ox;
        const ay = c.aim.y - oy;
        const az = c.aim.z - oz;
        const al = Math.hypot(ax, ay, az) || 1;
        G.orbs.push({ x: ox, y: oy, z: oz, vx: (ax / al) * S.speed, vy: (ay / al) * S.speed, vz: (az / al) * S.speed, t: 0, id: G.nextOrb++, gone: false, from: c.id, back: false });
        G.events.push({ type: 'spit', id: c.id, x: ox, y: oy, z: oz });
        c.anim.wind = 0;
        c.anim.spit = 1;
        c.vx -= fx * 1.5; // (a little kick back)
        c.vz -= fz * 1.5;
        c.state = 'recover';
        c.t = 0;
        c.aim = null;
      }
      break;
    }
    case 'recover':
      if (c.t >= S.recover) {
        c.coolUntil = G.time + S.cool + G.rand() * 0.6;
        c.state = 'chase';
        c.t = 0;
      }
      break;
    case 'hurt':
      // reeling: it sinks (the staff can reach it now) and drifts with the knock
      c.anim.wind = 0;
      c.vx *= Math.exp(-dt * 2);
      c.vz *= Math.exp(-dt * 2);
      to = { x: c.x + c.vx * 0.3, y: groundHeight(c.x, c.z) + 0.7, z: c.z + c.vz * 0.3 };
      speed = Math.hypot(c.vx, c.vz);
      if (c.t >= c.stagger) {
        c.state = c.spot >= 1 ? 'chase' : 'suspect';
        c.t = 0;
        c.coolUntil = Math.max(c.coolUntil, G.time + 0.6);
      }
      break;
    default:
  }
  c.anim.spit = Math.max(0, c.anim.spit - dt * 3);
  c.anim.hurt = Math.max(0, c.anim.hurt - dt * 3);
  c.anim.alert += ((c.spot >= 1 ? 1 : 0) - c.anim.alert) * (1 - Math.exp(-dt * 6));
  // turning: toward where it looks, else where it floats
  if (face !== null) c.yawWant = face;
  else if (to && Math.hypot(to.x - c.x, to.z - c.z) > 0.5) c.yawWant = Math.atan2(-(to.x - c.x), -(to.z - c.z));
  const turn = c.state === 'windup' && c.t > S.wind - S.lock ? 0 : 4;
  if (turn) c.yaw += wrap(c.yawWant - c.yaw) * (1 - Math.exp(-dt * turn));
  c.anim.headYaw = c.look || 0;
  if (c.state === 'hurt') flyMove(world, c, dt, to.x, to.y, to.z, Math.max(speed, 0.5));
  else if (to) flyMove(world, c, dt, to.x, to.y, to.z, speed);
  else flyMove(world, c, dt, null, 0, 0, 0);
  return tension;
}

// the Spitter's orbs: straight on, through the air; they pop on the ground, a wall or you
function stepOrbs(world, G, p, dt) {
  const S = GLOOM.spitter.spit;
  for (const o of G.orbs) {
    if (o.gone) continue;
    o.t += dt;
    for (let i = 0; i < 3 && !o.gone; i++) {
      o.x += (o.vx * dt) / 3;
      o.y += (o.vy * dt) / 3;
      o.z += (o.vz * dt) / 3;
      // batted back: it hits a gloom creature instead
      if (o.back) {
        for (const c of G.list) {
          if (c.dead || (o.x - c.x) ** 2 + (o.y - c.y - c.K.mid) ** 2 + (o.z - c.z) ** 2 > (c.K.r + S.r + 0.1) ** 2) continue;
          o.gone = true;
          const sp = Math.hypot(o.vx, o.vz) || 1;
          damage(G, c, p, c.K.stoneDmg, 2, o.vx / sp, o.vz / sp, 'stone', { x: p.pos.x, z: p.pos.z });
          G.events.push({ type: 'orbPop', x: o.x, y: o.y, z: o.z, hitGloom: true });
          break;
        }
        if (o.gone) break;
      }
      // you (a capsule from your knees to your head) — a dodge roll goes right through it
      const cy = clamp(o.y, p.pos.y + 0.3, p.pos.y + 1.6);
      if (!o.back && p.state !== 'down' && p.time >= p.safeUntil && (o.x - p.pos.x) ** 2 + (o.y - cy) ** 2 + (o.z - p.pos.z) ** 2 < (0.36 + S.r) ** 2) {
        o.gone = true;
        if (hurt(p, S.dmg, 'gloom')) {
          const sp = Math.hypot(o.vx, o.vz) || 1;
          if (p.state === 'ground' || p.state === 'air') {
            p.vel.x += (o.vx / sp) * 2.5;
            p.vel.z += (o.vz / sp) * 2.5;
          }
          if (p.state === 'ground' && (!p.act || p.act.kind !== 'roll')) {
            if (p.act && p.act.kind === 'charge') p.events.push({ type: 'chargeStop' });
            p.act = { kind: 'hit', t: 0, dur: TUNING.combat.hit.dur, vx: 0, vz: 0, face: null, turn: 14 };
          }
          G.events.push({ type: 'orbHit', x: o.x, y: o.y, z: o.z });
        }
        break;
      }
      // the ground, a block
      let hit = o.y < groundHeight(o.x, o.z) + 0.05;
      if (!hit) {
        for (const b of world.boxes) {
          const dx = o.x - b.x;
          const dz = o.z - b.z;
          if (Math.abs(dx) > b.r || Math.abs(dz) > b.r || Math.abs(o.y - b.y) > b.hy) continue;
          if (Math.abs(dx * b.cos - dz * b.sin) < b.hx && Math.abs(dx * b.sin + dz * b.cos) < b.hz) {
            hit = true;
            break;
          }
        }
      }
      if (hit || o.t > S.life) {
        o.gone = true;
        G.events.push({ type: 'orbPop', x: o.x, y: o.y, z: o.z });
      }
    }
  }
  for (let i = G.orbs.length - 1; i >= 0; i--) if (G.orbs[i].gone) G.orbs.splice(i, 1);
}

// ---------------------------------------------------------------
//  One step for everything
// ---------------------------------------------------------------
//  noises: this step's noises (combat.js's stones etc.), each { x, y, z, loud, kind }
// a big hit sends you flying (and flinching, unless you're mid-roll)
function knock(p, fx, fz, push) {
  p.vel.x += fx * push;
  p.vel.z += fz * push;
  if (p.state === 'ground' && (!p.act || p.act.kind !== 'roll')) {
    if (p.act && p.act.kind === 'charge') p.events.push({ type: 'chargeStop' });
    p.act = { kind: 'hit', t: 0, dur: TUNING.combat.hit.dur, vx: 0, vz: 0, face: null, turn: 14 };
  }
}

// the Warden's shockwaves: a ring rolling out along the ground. Jump it (in the air over it,
// it misses), roll through it, or be up on a wall / a block
function stepRings(G, p, dt) {
  const R = GLOOM.warden.slam.ring;
  for (let i = G.rings.length - 1; i >= 0; i--) {
    const g = G.rings[i];
    g.prev = g.r;
    g.r += R.speed * dt;
    if (g.r >= R.r1) {
      G.rings.splice(i, 1);
      continue;
    }
    if (g.hit || p.state === 'down' || p.state === 'climb' || p.state === 'mantle' || p.state === 'glide' || p.state === 'swim') continue;
    const d = Math.hypot(p.pos.x - g.x, p.pos.z - g.z);
    if (d < g.prev - R.w || d > g.r + R.w) continue;
    if (p.pos.y - groundHeight(p.pos.x, p.pos.z) > 0.3 || Math.abs(p.pos.y - g.y) > 1.5) continue;
    g.hit = true;
    if (hurt(p, R.dmg, 'gloom')) {
      knock(p, (p.pos.x - g.x) / (d || 1), (p.pos.z - g.z) / (d || 1), R.push);
      G.events.push({ type: 'gloomBite', id: g.from, x: p.pos.x, y: p.pos.y + 1, z: p.pos.z, big: true });
    }
  }
}

export function stepGloom(world, G, p, dt, cb) {
  G.time += dt;
  G.events.length = 0;
  // which camps are near enough to bother with (and have woken up)
  for (const camp of G.camps) {
    const d = Math.hypot(p.pos.x - camp.x, p.pos.z - camp.z);
    camp.active = d < 150 && !camp.cleared && (!camp.needStaff || G.hasStaff);
  }
  // the player's noises this step (+ combat's)
  const noises = G.noises;
  noises.length = 0;
  if (cb) for (const n of cb.noises) noises.push(n);
  for (const e of p.events) {
    if (e.type === 'land' && e.impact > 3) noises.push({ x: p.pos.x, y: p.pos.y, z: p.pos.z, loud: 4 + e.impact * 0.6, kind: 'land' });
    else if (e.type === 'swing') noises.push({ x: p.pos.x, y: p.pos.y, z: p.pos.z, loud: 11, kind: 'fight' });
    else if (e.type === 'burst') noises.push({ x: p.pos.x, y: p.pos.y, z: p.pos.z, loud: 26, kind: 'fight' });
  }
  applyStrikes(G, p, cb);
  // friends calling out ("over there!")
  for (let i = G.calls.length - 1; i >= 0; i--) {
    const k = G.calls[i];
    if (G.time < k.at) continue;
    G.calls.splice(i, 1);
    if (!k.c.dead && k.c.spot < 1) rememberGuess(G, k.c, k.x, k.z, 0.15);
  }
  const sp = playerSpeed(p);
  // footsteps (swimming is quiet, but a fast crawl splashes)
  const steps = p.state === 'ground' ? (p.sneak ? 1.5 * Math.min(1, sp / 2.3) : sp > 6.5 ? 14 : sp > 4 ? 9 : sp > 0.6 ? 5 : 0) : p.state === 'swim' && sp > 3.2 ? 8 : 0;
  let tension = 0;
  let help = null;
  let helpD = 4.5;

  for (const c of G.list) {
    c.px = c.x;
    c.py = c.y;
    c.pz = c.z;
    c.pyaw = c.yaw;
    if (c.dead) {
      c.t += dt;
      c.fade = Math.min(1, c.t / 1.2);
      if (c.K.fly) c.y = Math.max(floorUnder(world, c.x, c.z, c.y) + 0.2, c.y - dt * (1 + c.t * 6)); // (a popped Spitter drops)
      c.alive = c.fade < 1;
      continue;
    }
    if (!c.camp.active) continue;
    const K = c.K;
    const camp = c.camp;
    c.t += dt;
    const dxp = p.pos.x - c.x;
    const dzp = p.pos.z - c.z;
    const dp = Math.hypot(dxp, dzp);
    const fromHome = Math.hypot(c.x - camp.x, c.z - camp.z);
    const youFromHome = Math.hypot(p.pos.x - camp.x, p.pos.z - camp.z);

    // ---- senses (10 times a second, spread out) ----
    c.senseT -= dt;
    if (c.senseT <= 0) {
      c.senseT += 0.1;
      const blind = c.state === 'sleep' || (c.state === 'wake' && c.t < K.getUp * 0.5); // (eyes shut / still opening)
      c.vis = p.state === 'down' || dp > K.view + 2 || blind ? 0 : canSee(world, c, p);
      if (c.vis > 0 && c.spot >= 1) remember(G, c, p);
      // footsteps: a guess (asleep, only close by, and it takes a few to wake it)
      if (c.state === 'sleep') {
        if (steps > 0 && dp < steps * K.hear) {
          c.drowse += 0.35;
          if (c.drowse >= 1) {
            const err = 0.15 * dp + 0.5;
            const a = G.rand() * Math.PI * 2;
            rememberGuess(G, c, p.pos.x + Math.cos(a) * err, p.pos.z + Math.sin(a) * err, 0.12);
          }
        }
      } else if (steps > 0 && dp < steps && c.spot < 1) {
        const err = 0.15 * dp + 0.5;
        const a = G.rand() * Math.PI * 2;
        rememberGuess(G, c, p.pos.x + Math.cos(a) * err, p.pos.z + Math.sin(a) * err, 0.12);
      }
      // where to go (steering is worked out here too)
      c.replan = true;
    }
    // noises: a guess at where the noise was
    for (const n of noises) {
      const d = Math.hypot(n.x - c.x, n.z - c.z);
      if (c.state === 'sleep') {
        // (half asleep: a loud bang wakes it, a stone's clack only stirs it)
        if (d > n.loud * K.hear) continue;
        c.drowse += n.kind === 'stone' ? 0.6 : 1;
        if (c.drowse < 1) continue;
      }
      if (d > n.loud || c.spot >= 1) continue;
      const err = (n.kind === 'stone' ? 0.06 : 0.15) * d + 0.4;
      const a = G.rand() * Math.PI * 2;
      rememberGuess(G, c, n.x + Math.cos(a) * err, n.z + Math.sin(a) * err, n.kind === 'stone' ? 0.1 : 0.2);
    }
    // the notice meter
    if (c.state !== 'hurt' && c.state !== 'sleep') {
      const rate = noticeRate(c, p, c.vis);
      if (c.spot < 1) {
        c.spot = clamp(c.spot + (rate - (rate > 0 ? GLOOM.notice.decay * 0.5 : GLOOM.notice.decay)) * dt, 0, 1);
        if (c.spot >= 1 && youFromHome < camp.leash + 4) alert(G, c, p);
        else if (c.spot >= 1) c.spot = 0.95; // (you're outside its patch: it just watches)
        else if (c.spot > GLOOM.notice.suspect && (c.state === 'patrol' || c.state === 'return') && c.vis > 0) {
          // something over there... (a guess at where it glimpsed you)
          rememberGuess(G, c, p.pos.x + (G.rand() - 0.5) * 3, p.pos.z + (G.rand() - 0.5) * 3, 0);
        }
      }
    }

    // a Spitter has a mind of its own (it flies)
    if (K.fly) {
      tension = Math.max(tension, stepFlyer(world, G, c, p, dt, dxp, dzp, dp, fromHome, youFromHome));
      continue;
    }

    // ---- what to do ----
    let speed = 0;
    let target = null;
    let face = null; // a way to look that isn't the way it's walking
    const A = K.attack;
    switch (c.state) {
      case 'patrol': {
        const pt = c.def.patrol[c.pi % c.def.patrol.length];
        if (pt.pass && Math.hypot(pt.x - c.x, pt.z - c.z) < 1.2) c.pi++; // (just a spot it walks past)
        else if (Math.hypot(pt.x - c.x, pt.z - c.z) < 0.8) {
          // a pause to look around, then the next point
          if (c.wait === 0) c.waitAt = G.time;
          c.wait += dt;
          if (K.sleeps && c.wait > 3 && c.spot < 0.3) {
            // (home, and all quiet: it lies back down)
            c.state = 'sleep';
            c.t = 0;
            c.wait = 0;
            c.drowse = 0;
            G.events.push({ type: 'wardenSleep', id: c.id, x: c.x, y: c.y, z: c.z });
            break;
          }
          c.look = Math.sin(c.wait * 1.3) * 0.9;
          if (pt.face !== undefined) {
            // a lookout: face that way, scanning a little
            face = pt.face;
            c.look *= 0.6;
          }
          // in step with a partner: both wait at the same end of their walks, then set off together
          // (if the partner already left this end while we stood here, we go straight away; never wait > 20 s)
          const mate = c.def.sync && G.list.find((o) => o.id === c.def.sync);
          const mateLeft = mate && pt.end && mate.leftEnd === pt.end && mate.leftAt >= c.waitAt;
          const mateReady = !mate || mate.dead || mate.state !== 'patrol' || !pt.end || (mate.wait > 0 && mate.def.patrol[mate.pi % mate.def.patrol.length].end === pt.end);
          if ((c.wait > (pt.wait ?? 2 + (c.pi % 3)) && mateReady) || mateLeft || c.wait > 20) {
            if (pt.end) {
              c.leftEnd = pt.end;
              c.leftAt = G.time;
            }
            c.wait = 0;
            c.pi++;
          }
        } else {
          target = pt;
          speed = K.walk;
          c.look = 0;
          // (blocked on the way? on to the next point)
          if (c.anim.speed < 0.3) c.patStuck += dt;
          else c.patStuck = 0;
          if (c.patStuck > 3) {
            c.patStuck = 0;
            c.pi++;
          }
        }
        if (c.spot > 0) c.spot = Math.max(0, c.spot - dt * 0.05);
        break;
      }
      case 'sleep': // (curled up at the foot of the tower, snoring)
        c.drowse = Math.max(0, c.drowse - dt * 0.12);
        c.spot = Math.max(0, c.spot - dt * 0.1);
        if (Math.floor(c.t / 3.2) !== Math.floor((c.t - dt) / 3.2)) G.events.push({ type: 'wardenSnore', id: c.id, x: c.x, y: c.y + 1, z: c.z });
        break;
      case 'wake': // getting up (it can't do anything yet)
        if (c.t >= K.getUp) {
          c.t = 0;
          if (c.spot >= 1) {
            c.state = 'chase';
            G.events.push({ type: 'wardenRoar', id: c.id, x: c.x, y: c.y + 1.6, z: c.z });
            c.anim.roar = G.time;
            G.events.push({ type: 'gloomAlert', id: c.id, x: c.x, y: c.y, z: c.z });
            callFriends(G, c, p);
          } else if (c.guess) {
            c.state = 'suspect';
            G.events.push({ type: 'gloomSuspect', id: c.id, x: c.x, y: c.y, z: c.z });
          } else c.state = 'patrol';
        }
        break;
      case 'suspect': // "?": stop and stare at where the noise / glimpse was
        if (c.guess) face = Math.atan2(-(c.guess.x - c.x), -(c.guess.z - c.z));
        if (c.t > 0.9) {
          c.state = 'investigate';
          c.t = 0;
        }
        break;
      case 'investigate':
        // (can't get any nearer, e.g. it's down a cliff: it has a good look, then gives up)
        if (c.anim.speed < 0.4 && c.t > 1) c.stuckT += dt;
        else c.stuckT = 0;
        if (!c.guess || Math.hypot(c.guess.x - c.x, c.guess.z - c.z) < 1.4 || c.t > 12 || fromHome > camp.leash || c.stuckT > 2.5) {
          c.stuckT = 0;
          c.state = 'search';
          c.t = 0;
        } else {
          target = c.guess;
          speed = K.walk * 1.5;
        }
        break;
      case 'search': // look around where it thought you were
        c.look = Math.sin(c.t * 2.2) * 1.1;
        if (c.t > 3) {
          c.state = 'return';
          c.t = 0;
          c.guess = null;
        }
        break;
      case 'return': {
        const pt = c.def.patrol[0];
        if (Math.hypot(pt.x - c.x, pt.z - c.z) < 1.2) {
          c.state = 'patrol';
          c.pi = 0;
          c.t = 0;
        } else {
          target = pt;
          speed = fromHome > 12 ? K.run * 0.7 : K.walk;
        }
        c.hp = Math.min(K.hp, c.hp + dt * 4);
        break;
      }
      case 'chase': {
        tension = Math.max(tension, 1 - clamp((dp - 10) / 30, 0, 1));
        // lost you?
        if (c.vis > 0) c.lostT = 0;
        else c.lostT += dt;
        if (c.lostT > GLOOM.lost) {
          c.state = 'search';
          c.t = 0;
          c.spot = 0.6;
          c.guess = c.seen ? { x: c.seen.x, z: c.seen.z, t: c.seen.t } : null;
          if (c.guess) c.state = 'investigate';
          break;
        }
        // too far from home: give up
        if (fromHome > camp.leash || youFromHome > camp.leash + 6) {
          c.state = 'return';
          c.t = 0;
          c.spot = 0.5;
          break;
        }
        const goal = c.seen;
        if (!goal) break;
        const dg = Math.hypot(goal.x - c.x, goal.z - c.z);
        // can't get to you (up a rock, in the water): pace below and growl, then go home
        const reach = reachable(goal, c);
        if (!reach || c.stuckT > 3) {
          c.waitT += dt;
          if (dg > 3.2) {
            target = goal;
            speed = K.run * 0.6;
          }
          if (c.waitT > GLOOM.give) {
            c.state = 'return';
            c.t = 0;
            c.spot = 0.6;
            c.waitT = 0;
            c.stuckT = 0;
          }
          if (reach && c.stuckT > 3 && c.waitT > 4) c.stuckT = 1.5; // (try another way for a moment)
          break;
        }
        // stuck? (it wants to run to you but hardly moves: there's no way through)
        if (c.anim.speed < 0.7 && dg > 2.2) c.stuckT += dt;
        else {
          c.stuckT = Math.max(0, c.stuckT - dt * 0.5);
          if (c.stuckT === 0) c.waitT = 0;
        }
        if (K.boss) {
          // the Warden: a claw sweep up close, a ground slam when you keep your distance
          // (and now and then up close too); one attack at a time per camp
          const W = K.sweep;
          const S = K.slam;
          const can = c.vis > 0 && Math.abs(p.pos.y - c.y) < 1.6 && (p.state === 'ground' || p.state === 'air') && G.time > c.coolUntil && (c.token || camp.inUse < camp.tokens);
          const slamReady = G.time > (c.slamAt || 0);
          let atk = null;
          if (can && dp < W.range) atk = c.nextAtk === 'slam' && slamReady ? 'slam' : 'sweep';
          else if (can && dp < S.range && slamReady) atk = 'slam';
          if (atk) {
            if (!c.token) {
              c.token = true;
              camp.inUse++;
            }
            c.state = 'windup';
            c.atk = atk;
            c.t = 0;
            c.atkDir = Math.atan2(-dxp, -dzp);
            G.events.push({ type: 'wardenWindup', id: c.id, atk, x: c.x, y: c.y, z: c.z });
            break;
          }
          if (!c.token && camp.inUse >= camp.tokens && dp < 6) {
            const a = Math.atan2(c.x - goal.x, c.z - goal.z) + c.side * 0.5;
            target = { x: goal.x + Math.sin(a) * 4.5, z: goal.z + Math.cos(a) * 4.5 };
            speed = K.walk * 1.4;
            face = Math.atan2(-(goal.x - c.x), -(goal.z - c.z));
          } else {
            target = dg > 2.4 ? goal : null;
            speed = K.run;
          }
          break;
        }
        // attack: one at a time per camp
        // (not while you hang on a wall or pull yourself up: it waits at the top for you)
        const close = dp < A.range && c.vis > 0 && Math.abs(p.pos.y - c.y) < 1.4 && (p.state === 'ground' || p.state === 'air');
        if (close && G.time > c.coolUntil && (c.token || camp.inUse < camp.tokens)) {
          if (!c.token) {
            c.token = true;
            camp.inUse++;
          }
          c.state = 'windup';
          c.t = 0;
          G.events.push({ type: 'gloomWindup', id: c.id, x: c.x, y: c.y, z: c.z });
          break;
        }
        if (!c.token && camp.inUse >= camp.tokens && dp < 5) {
          // someone else is attacking: circle round at a distance
          const a = Math.atan2(c.x - goal.x, c.z - goal.z) + c.side * 0.6;
          target = { x: goal.x + Math.sin(a) * 3.6, z: goal.z + Math.cos(a) * 3.6 };
          speed = K.walk * 1.4;
          face = Math.atan2(-(goal.x - c.x), -(goal.z - c.z));
        } else {
          target = dg > 1.6 ? goal : null;
          speed = K.run;
        }
        break;
      }
      case 'windup': {
        if (K.boss) {
          // the Warden: a claw drawn back (sweep), or rearing up with both fists high (slam)
          const W = K[c.atk];
          if (c.t < W.wind - W.lock && c.vis > 0) c.atkDir = Math.atan2(-dxp, -dzp);
          face = c.atkDir;
          c.anim.wind = c.t / W.wind;
          c.anim.atk = c.atk;
          if (c.t >= W.wind) {
            c.state = 'strike';
            c.t = 0;
            c.bit = false;
            G.events.push({ type: c.atk === 'slam' ? 'wardenSmash' : 'wardenSweep', id: c.id, x: c.x, y: c.y, z: c.z });
          }
          break;
        }
        // crouch back, eyes flare; the aim locks just before the lunge
        if (c.t < A.wind - A.lock && c.vis > 0) c.atkDir = Math.atan2(-dxp, -dzp); // (it tracks you while it can see you)
        face = c.atkDir;
        c.anim.wind = c.t / A.wind;
        if (c.t >= A.wind) {
          c.state = 'lunge';
          c.t = 0;
          c.bit = false;
          c.vx = -Math.sin(c.atkDir) * A.speed;
          c.vz = -Math.cos(c.atkDir) * A.speed;
          G.events.push({ type: 'gloomLunge', id: c.id, x: c.x, y: c.y, z: c.z });
        }
        break;
      }
      case 'strike': {
        // the Warden's blow lands
        const W = K[c.atk];
        face = c.atkDir;
        c.anim.wind = 0;
        c.anim.strike = c.t / W.strike;
        const fx = -Math.sin(c.atkDir);
        const fz = -Math.cos(c.atkDir);
        if (c.atk === 'sweep') {
          // a wide claw sweep: anything in the arc in front, within reach
          if (!c.bit && c.t >= W.hit[0] && c.t <= W.hit[1]) {
            const ang = Math.abs(wrap(Math.atan2(-dxp, -dzp) - c.atkDir));
            if (dp < W.reach && ang < W.arc / 2 && Math.abs(p.pos.y + 0.8 - c.y - 1) < 1.8) {
              c.bit = true;
              if (hurt(p, W.dmg, 'gloom')) {
                // (flung away from it and a little sideways, the way the claw went)
                const d = dp || 1;
                knock(p, (dxp / d) * 0.8 + fz * 0.35, (dzp / d) * 0.8 - fx * 0.35, W.push);
                G.events.push({ type: 'gloomBite', id: c.id, x: p.pos.x, y: p.pos.y + 1, z: p.pos.z, big: true });
              }
            }
          }
        } else if (!c.bit && c.t >= 0.1) {
          // the slam: both fists hit the ground and a shockwave rolls out
          c.bit = true;
          const ix = c.x + fx * 1.4;
          const iz = c.z + fz * 1.4;
          const ring = { x: ix, y: groundHeight(ix, iz), z: iz, r: K.slam.ring.r0, prev: K.slam.ring.r0, hit: false, from: c.id };
          G.rings.push(ring);
          G.events.push({ type: 'wardenSlam', id: c.id, x: ix, y: ring.y, z: iz });
          const d = Math.hypot(p.pos.x - ix, p.pos.z - iz);
          if (d < K.slam.fist && Math.abs(p.pos.y - ring.y) < 1.5 && p.state !== 'climb') {
            ring.hit = true; // (the fists got you: the wave doesn't too)
            if (hurt(p, K.slam.fistDmg, 'gloom')) {
              knock(p, (p.pos.x - ix) / (d || 1), (p.pos.z - iz) / (d || 1), K.slam.ring.push);
              G.events.push({ type: 'gloomBite', id: c.id, x: p.pos.x, y: p.pos.y + 1, z: p.pos.z, big: true });
            }
          }
        }
        if (c.t >= W.strike) {
          c.t = 0;
          if (c.atk === 'slam') {
            // stuck for a moment, claws in the ground: its back crystal opens (hit it!)
            c.state = 'exposed';
            c.slamAt = G.time + K.slam.cool;
            G.events.push({ type: 'wardenExposed', id: c.id, x: c.x, y: c.y + 1.6, z: c.z });
          } else c.state = 'recover';
        }
        break;
      }
      case 'exposed':
        face = c.atkDir;
        c.anim.strike = 0;
        if (c.t >= K.slam.open) {
          c.state = 'recover';
          c.t = 0;
        }
        break;
      case 'lunge': {
        c.anim.wind = 0;
        c.anim.lunge = c.t / A.lunge;
        face = c.atkDir;
        // the bite: anything just in front of the snout
        const mx = c.x - Math.sin(c.atkDir) * 0.55;
        const mz = c.z - Math.cos(c.atkDir) * 0.55;
        if (!c.bit && Math.hypot(p.pos.x - mx, p.pos.z - mz) < A.reach && Math.abs(p.pos.y + 0.8 - c.y - 0.5) < 1.2) {
          c.bit = true;
          if (hurt(p, A.dmg, 'gloom')) {
            const fx = -Math.sin(c.atkDir);
            const fz = -Math.cos(c.atkDir);
            p.vel.x += fx * A.push;
            p.vel.z += fz * A.push;
            if (p.state === 'ground' && (!p.act || p.act.kind !== 'roll')) {
              if (p.act && p.act.kind === 'charge') p.events.push({ type: 'chargeStop' });
              p.act = { kind: 'hit', t: 0, dur: TUNING.combat.hit.dur, vx: 0, vz: 0, face: null, turn: 14 };
            }
            G.events.push({ type: 'gloomBite', id: c.id, x: p.pos.x, y: p.pos.y + 1, z: p.pos.z });
          }
        }
        if (c.t >= A.lunge) {
          c.state = 'recover';
          c.t = 0;
        }
        break;
      }
      case 'recover':
        if (K.boss) {
          const W = K[c.atk] || K.sweep;
          c.anim.strike = 0;
          if (c.t >= W.recover) {
            if (c.token) {
              c.token = false;
              camp.inUse--;
            }
            c.coolUntil = G.time + W.cool + G.rand() * 0.5;
            c.nextAtk = G.rand() < 0.35 ? 'slam' : 'sweep'; // (up close, now and then a slam instead)
            c.state = 'chase';
            c.t = 0;
          }
          break;
        }
        c.anim.lunge = 0;
        c.vx *= Math.exp(-dt * 8);
        c.vz *= Math.exp(-dt * 8);
        if (c.t >= A.recover) {
          if (c.token) {
            c.token = false;
            camp.inUse--;
          }
          c.coolUntil = G.time + A.cool + G.rand() * 0.6;
          c.state = 'chase';
          c.t = 0;
        }
        break;
      case 'hurt':
        c.anim.wind = c.anim.lunge = 0;
        c.vx *= Math.exp(-dt * 6);
        c.vz *= Math.exp(-dt * 6);
        if (c.t >= c.stagger) {
          c.state = c.spot >= 1 ? 'chase' : 'suspect';
          c.t = 0;
        }
        break;
      default:
    }
    c.anim.hurt = Math.max(0, c.anim.hurt - dt * 3);
    c.anim.alert += ((c.spot >= 1 ? 1 : 0) - c.anim.alert) * (1 - Math.exp(-dt * 6));

    // ---- turning + moving ----
    if (target) {
      const want = Math.atan2(-(target.x - c.x), -(target.z - c.z));
      if (c.replan || Math.abs(wrap(want - c.steer)) > 1.9) steer(world, c, want);
    }
    if (face !== null) c.yawWant = face;
    else if (target) c.yawWant = c.steer;
    else if (c.state === 'chase' && c.seen) c.yawWant = Math.atan2(-(c.seen.x - c.x), -(c.seen.z - c.z));
    c.replan = false;
    const turn = K.boss
      ? c.state === 'windup'
        ? c.t < K[c.atk].wind - K[c.atk].lock ? 5 : 0
        : c.state === 'strike' || c.state === 'exposed' || c.state === 'sleep' || c.state === 'wake' ? 0 : 3.5 // (big: it turns slowly)
      : c.state === 'windup' ? (c.t < A.wind - A.lock ? 12 : 0) : c.state === 'lunge' ? 0 : 7;
    if (c.yawWant !== undefined && turn) c.yaw += wrap(c.yawWant - c.yaw) * (1 - Math.exp(-dt * turn));
    // (the head looks where it's listening / at you)
    c.anim.headYaw = c.spot >= 1 && c.vis > 0 ? clamp(wrap(Math.atan2(-dxp, -dzp) - c.yaw), -0.8, 0.8) : c.look || 0;
    move(world, G, c, p, dt, target ? speed : 0);

    // the staff's aim help: the nearest one roughly in reach
    if (dp < helpD) {
      helpD = dp;
      help = c;
    }
  }
  separate(world, G, p);
  stepOrbs(world, G, p, dt);
  stepRings(G, p, dt);
  G.tension = tension;
  p.aimHelp = help ? { x: help.x, z: help.z } : null;
  // dissolved ones are gone for good
  for (let i = G.list.length - 1; i >= 0; i--) if (G.list[i].dead && !G.list[i].alive) G.list.splice(i, 1);

  // ---- unbinding a seal (sneaking: hold E next to it without being noticed) ----
  for (const camp of G.camps) {
    if (!camp.seal || camp.broken || !camp.active) continue;
    const s = camp.seal;
    const near = Math.hypot(p.pos.x - s.x, p.pos.z - s.z) < 2.2 && Math.abs(p.pos.y + 1 - s.y) < 2 && p.state === 'ground';
    const seen = G.list.some((c) => c.camp === camp && !c.dead && c.spot >= 1);
    const was = camp.unbind;
    if (near && p.act && p.act.kind === 'channel' && !seen) {
      camp.unbind = Math.min(1, camp.unbind + dt / 3);
      if (was === 0) G.events.push({ type: 'unbindStart', camp: camp.id });
      if (camp.unbind >= 1) {
        camp.broken = true;
        G.events.push({ type: 'sealBroken', camp: camp.id, how: 'sneak', x: s.x, y: s.y, z: s.z });
      }
    } else if (camp.unbind > 0) {
      if (seen && was > 0.02) G.events.push({ type: 'unbindStop', camp: camp.id, seen: true });
      camp.unbind = seen ? 0 : Math.max(0, camp.unbind - dt);
    }
    camp.near = near;
    camp.seen = seen;
  }
}

// getting ready: builds the plant colliders + hiding spots round every camp still to do,
// ONE 64 m tile per call (call it once a frame from the start: no hitch later when
// a creature first looks across a new patch of ground). Returns true when done.
export function warmGloom(world, G) {
  if (!G.warm) {
    G.warm = [];
    const seen = new Set();
    for (const camp of G.camps) {
      if (camp.cleared) continue;
      const R = camp.leash + 30;
      for (let x = camp.x - R; x <= camp.x + R + 63; x += 64) {
        for (let z = camp.z - R; z <= camp.z + R + 63; z += 64) {
          const tx = Math.floor(x / 64);
          const tz = Math.floor(z / 64);
          if (seen.has(tx * 100000 + tz)) continue;
          seen.add(tx * 100000 + tz);
          G.warm.push([tx * 64 + 32, tz * 64 + 32]);
        }
      }
    }
  }
  const t = G.warm.pop();
  if (!t) return true;
  if (world.trunks) world.trunks(t[0], t[1]);
  coverAt(t[0], t[1], true);
  return false;
}

// the nearest seal you could unbind right now (for the HUD prompt and the pose)
export function sealHere(G, p) {
  for (const camp of G.camps) if (camp.seal && !camp.broken && camp.active && camp.near) return camp;
  return null;
}
