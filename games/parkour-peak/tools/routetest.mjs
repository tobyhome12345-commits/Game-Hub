// =============================================================
//  ROUTE TEST — a bot plays every stage with the REAL physics
// =============================================================
//  Each stage has a little plan in its own frame (a = along,
//  s = side, + = right). The bot steers at the next point and does
//  the move (jump / slide / wall jumps) when it gets there.
//  A stage passes when the bot touches the next checkpoint.
//  Then one full run from the start to the summit.
//  Level 1 (The Spire): a "smart" bot follows the tower's legs
//  (every platform centre + what to do there) and must climb the
//  WHOLE tower without a single fall (a fall = back to the bottom).
//  It aims its landings (in the air it steers to come down on the
//  platform's middle), brakes at an edge it's not lined up with,
//  and jumps when pinned against a block.
//  usage: node games/parkour-peak/tools/routetest.mjs [--verbose] [--only=<stage index>] [--level=tutorial|spire|all] [--seed=N]
//  (--seed builds a different Spire: a quick check that the generator,
//  not just the one tower in the game, makes climbable towers)
// =============================================================

import { COURSE } from '../js/core/course.js';
import { getLevel } from '../js/core/levels.js';
import { buildSpire } from '../js/core/spire.js';
import { createPlayer, stepPlayer, respawn, freeAt, TUNING } from '../js/core/player.js';

const args = process.argv.slice(2);
const VERBOSE = args.includes('--verbose');
const ONLY = args.find((a) => a.startsWith('--only='))?.split('=')[1];
const LEVEL = args.find((a) => a.startsWith('--level='))?.split('=')[1] || 'all';
const C = COURSE;
const DT = TUNING.dt;

// ---------- plans (one per stage) ----------
// leg: { a, s, act?, tol? }  — act fires when the bot's `a` passes leg.a
// act: 'jump' | 'slide' | 'stand' | fn(p, L, inp) → true when done
const PLANS = [
  // 1. The Steps
  [
    { a: 6, s: 0, act: 'jump' },
    { a: 11.3, s: 0, act: 'jump' },
    { a: 17.3, s: 0, act: 'jump' },
    { a: 23.8, s: 0, act: 'jump' },
    { a: 31, s: 0 },
    { a: 33, s: 0 },
  ],
  // 2. Hurdles (run straight in = vault)
  [{ a: 19, s: 0 }],
  // 3. Low Gap
  [
    { a: 4.2, s: 0, act: 'slide' },
    { a: 11, s: 0, act: 'stand' },
    { a: 21.7, s: 0, act: 'jump' },
    { a: 29, s: 0 },
  ],
  // 4. First Ledge
  [
    { a: 5.6, s: 0, act: 'jump' },
    { a: 11, s: 0 },
  ],
  // 5. Wall Climb
  [
    { a: 5.8, s: 0, act: 'jump' },
    { a: 11, s: 0 },
  ],
  // 6. Wall Run
  [
    { a: 5.4, s: 1.0, act: 'jump' },
    { a: 13, s: 3.5 },
    { a: 18, s: 0 },
  ],
  // 7. Chimney
  [{ a: 3.5, s: 0 }, { a: 4.6, s: 0.6, act: 'jump' }, { fn: chimney }, { a: 12, s: 0 }],
  // 8. Switchback
  [
    { a: 5.4, s: 1.0, act: 'jump' },
    { a: 12.8, s: 3.5, act: 'jump' },
    { a: 22, s: -3.5 },
    { a: 28, s: 0 },
  ],
  // 9. The Peak
  [
    { a: 6.5, s: 0 },
    { a: 12, s: 0 },
  ],
];

// chimney: bounce between the side walls, leaning forward into the back wall
function chimney(p, L, inp, st) {
  const top = st.frame.y + 6.5;
  if (p.state === 'hang' || p.state === 'mantle' || p.y >= top - 0.01) return true;
  const f = st.frame;
  const sideWall = p.wall && Math.abs(p.wall.nx * f.dx + p.wall.nz * f.dz) < 0.3;
  const onWall = (p.state === 'air' && sideWall && p.wall.t === 0 && p.wall.key !== p.lastJumpKey) || p.state === 'wallrun' || p.state === 'ground';
  if (onWall && !st.pressed) {
    inp.jumpP = true;
    st.pressed = 6;
    st.side = L.s > 0 ? -1 : 1;
  }
  if (st.pressed) st.pressed--;
  if (!st.side) st.side = L.s > 0 ? 1 : -1;
  st.aim = { a: 8.9, s: st.side * 1.4 };
  return false;
}

function local(st, x, z) {
  const f = st.frame;
  const X = x - f.x;
  const Z = z - f.z;
  return { a: f.dx * X + f.dz * Z, s: -f.dz * X + f.dx * Z };
}
function world(st, a, s) {
  const f = st.frame;
  return { x: f.x + f.dx * a - f.dz * s, z: f.z + f.dz * a + f.dx * s };
}

function runStage(i, p, maxT = 20, log = false) {
  const st = { frame: C.stages[i].frame };
  const plan = PLANS[i];
  let leg = 0;
  let crouch = false;
  let jumpHold = 0;
  const startCp = p.cp;
  const target = i + 1 < C.checkpoints.length ? i + 1 : null;
  let lastState = '';
  for (let t = 0; t < maxT; t += DT) {
    const inp = { mx: 0, mz: 0, jump: false, jumpP: false, crouch, crouchP: false };
    const L = local(st, p.x, p.z);
    let aim = null;
    const g = plan[Math.min(leg, plan.length - 1)];
    if (g.fn) {
      if (g.fn(p, L, inp, st)) leg++;
      aim = st.aim;
    } else {
      aim = g;
      if (leg < plan.length && L.a >= g.a - (g.tol ?? 0)) {
        if (g.act === 'jump') {
          inp.jumpP = true;
          jumpHold = 0.4;
        } else if (g.act === 'slide') {
          crouch = inp.crouch = inp.crouchP = true;
        } else if (g.act === 'stand') crouch = inp.crouch = false;
        leg++;
        if (leg < plan.length && !plan[leg].fn) aim = plan[leg];
      }
    }
    // plan done: walk to the next checkpoint
    if (leg >= plan.length && target !== null) {
      const c = C.checkpoints[target];
      aim = local(st, c.x, c.z);
    }
    if (aim) {
      const w = world(st, aim.a, aim.s);
      const dx = w.x - p.x;
      const dz = w.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.05) {
        inp.mx = dx / d;
        inp.mz = dz / d;
      }
    }
    if (jumpHold > 0) {
      inp.jump = true;
      jumpHold -= DT;
    }
    p.events.length = 0;
    stepPlayer(p, C, inp);
    if (log && (p.state !== lastState || p.events.length)) {
      const L2 = local(st, p.x, p.z);
      console.log(
        `  t=${t.toFixed(2)} ${p.state.padEnd(7)} a=${L2.a.toFixed(2)} s=${L2.s.toFixed(2)} y=${(p.y - st.frame.y).toFixed(2)} v=(${Math.hypot(p.vx, p.vz).toFixed(1)}, ${p.vy.toFixed(1)}) ${p.events.map((e) => e.type).join(',')}`,
      );
      lastState = p.state;
    }
    if (p.events.some((e) => e.type === 'respawn')) return { ok: false, why: 'fell', t };
    if (target !== null && p.cp >= target) return { ok: true, t };
  }
  return { ok: false, why: 'timeout', t: maxT };
}

let fails = 0;
const stagesToRun = LEVEL === 'spire' ? [] : ONLY ? [+ONLY] : C.stages.map((_, i) => i);
if (stagesToRun.length) console.log('— Level 0: The First Climb —');
for (const i of stagesToRun) {
  const p = createPlayer();
  respawn(p, C, C.stages[i].cp);
  const r = runStage(i, p, 20, VERBOSE);
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${String(i + 1).padStart(2)}. ${C.stages[i].name.padEnd(12)} ${r.ok ? r.t.toFixed(1) + ' s' : r.why}`);
  if (!r.ok) fails++;
}
if (!ONLY && LEVEL !== 'spire') {
  const p = createPlayer();
  respawn(p, C, 0);
  let total = 0;
  let ok = true;
  for (let i = 0; i < C.stages.length; i++) {
    const r = runStage(i, p);
    total += r.t;
    if (!r.ok) {
      ok = false;
      console.log(`full run: FAIL at ${C.stages[i].name} (${r.why})`);
      break;
    }
  }
  if (ok) console.log(`full run: summit in ${total.toFixed(1)} s`);
  else fails++;
}
// ---------- Level 1: The Spire ----------
// is there floor under a point (top within [y - down, y + 0.05])?
function floorAt(L, x, z, y, down = 0.6) {
  const R = 0.2;
  for (const b of L.boxes) if (b.y1 <= y + 0.05 && b.y1 >= y - down && b.x0 < x + R && b.x1 > x - R && b.z0 < z + R && b.z1 > z - R) return true;
  return false;
}
function climbSpire(L, log = false) {
  const p = createPlayer();
  respawn(p, L, 0);
  let leg = 0;
  let crouch = false;
  let jumpHold = 0;
  let falls = 0;
  let maxY = 0;
  let stuck = 0;
  let lastLeg = -1;
  const T = TUNING;
  const legOf = new Map(L.legs.map((l, i) => [l.box, i]));
  for (let t = 0; t < 1800; t += DT) {
    const g = L.legs[Math.min(leg, L.legs.length - 1)];
    const inp = { mx: 0, mz: 0, jump: false, jumpP: false, crouch, crouchP: false };
    const onG = p.state === 'ground' || p.state === 'slide' || p.state === 'roll';
    // standing on a platform of the route? → aim at the one after it
    if (onG) {
      let k = -1;
      for (const b of L.boxes) {
        if (Math.abs(b.y1 - p.y) < 0.02 && b.x0 < p.x + 0.33 && b.x1 > p.x - 0.33 && b.z0 < p.z + 0.33 && b.z1 > p.z - 0.33) {
          const i = legOf.get(b.id);
          if (i !== undefined) k = Math.max(k, i);
        }
      }
      if (k >= 0) leg = k + 1;
      else if (p.y < 0.05) leg = 0;
    }
    // standing right over a platform's middle (e.g. on a vault block on it) → it's done
    if (onG && leg < L.legs.length - 1 && Math.hypot(L.legs[leg].x - p.x, L.legs[leg].z - p.z) < 0.8 && p.y >= L.legs[leg].y - 0.05) leg++;
    if (leg >= L.legs.length) break;
    const G = L.legs[leg];
    const dist = Math.hypot(G.x - p.x, G.z - p.z);
    // aim at the platform; once close, already lean toward the one after
    let ax = G.x - p.x;
    let az = G.z - p.z;
    const d = Math.hypot(ax, az) || 1;
    ax /= d;
    az /= d;
    // wall run: hug the tower wall on the way (outward push for the magnet)
    if (G.act === 'wallrun' && p.state !== 'ground') {
      const r = Math.hypot(p.x, p.z) || 1;
      ax += (p.x / r) * 0.5;
      az += (p.z / r) * 0.5;
    }
    inp.mx = ax;
    inp.mz = az;
    // in the air: steer so we come down on the platform's middle (brake if too fast)
    if (p.state === 'air' && G.act !== 'wallrun') {
      const h = p.y - G.y;
      const disc = p.vy * p.vy + 2 * T.gravity * h;
      if (disc > 0) {
        const tl = Math.max(0.08, (p.vy + Math.sqrt(disc)) / T.gravity);
        const wx = (G.x - p.x) / tl - p.vx;
        const wz = (G.z - p.z) / tl - p.vz;
        const m = Math.hypot(wx, wz);
        if (m > 0.3) {
          inp.mx = wx / m;
          inp.mz = wz / m;
        }
      }
    }
    // slide under roofs
    if (G.act === 'slide' && onG && Math.hypot(p.vx, p.vz) > 5) crouch = inp.crouch = true;
    if (G.act === 'stand' || G.act === null) crouch = inp.crouch = false;
    // jump at the edge of a gap, or at a wall that's too tall to vault
    // (never while the target is the platform we're already on)
    const under = L.boxes.find(
      (b) =>
        Math.abs(b.y1 - p.y) < 0.02 &&
        b.x0 < p.x + 0.33 &&
        b.x1 > p.x - 0.33 &&
        b.z0 < p.z + 0.33 &&
        b.z1 > p.z - 0.33 &&
        b.x0 <= G.x &&
        b.x1 >= G.x &&
        b.z0 <= G.z &&
        b.z1 >= G.z,
    );
    if (onG && !crouch && !under) {
      const sp = Math.hypot(p.vx, p.vz);
      const fx = ax;
      const fz = az;
      const lined = sp > 1 && (p.vx * ax + p.vz * az) / sp > 0.85;
      const lx = p.x + fx * 0.55;
      const lz = p.z + fz * 0.55;
      const gapAhead = !floorAt(L, lx, lz, p.y) && G.y > p.y - 1.0;
      const wallAhead = !freeAt(L, p.x + fx * 0.5, p.y + T.vaultMax + 0.1, p.z + fz * 0.5, 0.5) && G.y - p.y > T.vaultMax;
      const higher = G.y - p.y > 0.45 && dist < (G.size / 2) * 1.5 + 1.6 && sp > 3;
      const blocked = sp < 1.5 && !freeAt(L, p.x + fx * 0.15, p.y + 0.5, p.z + fz * 0.15, 0.5);
      if (((gapAhead || wallAhead || (higher && !floorAt(L, lx, lz, p.y, 0.05))) && sp > 4 && lined) || blocked) {
        inp.jumpP = true;
        jumpHold = 0.45;
      } else if (gapAhead && !lined && sp > 1) {
        // at the edge but heading the wrong way: brake and turn first
        inp.mx = ax - p.vx / sp;
        inp.mz = az - p.vz / sp;
      }
    }
    if (jumpHold > 0) {
      inp.jump = true;
      jumpHold -= DT;
    }
    p.events.length = 0;
    stepPlayer(p, L, inp);
    maxY = Math.max(maxY, p.y);
    if (p.events.some((e) => e.type === 'pad') && L.legs[leg]?.act === 'pad') leg++;
    if (log && p.events.length)
      console.log(`  t=${t.toFixed(1)} leg ${leg}/${L.legs.length} ${G.act || ''} y=${p.y.toFixed(1)} ${p.state} ${p.events.map((e) => e.type).join(',')}`);
    if (p.events.some((e) => e.type === 'fallreset')) {
      falls++;
      const s = L.sections.findLast((q) => q.from <= leg);
      console.log(`   fell at leg ${leg} (${s?.name}, y ${g.y.toFixed(1)} m)`);
      return { ok: false, falls, maxY, t, leg };
    }
    if (p.events.some((e) => e.type === 'finish')) return { ok: true, falls, maxY, t, leg };
    if (leg === lastLeg) {
      if (++stuck > 8 / DT) {
        const s = L.sections.findLast((q) => q.from <= leg);
        console.log(`   stuck at leg ${leg} (${s?.name}) y=${p.y.toFixed(1)} ${p.state}`);
        return { ok: false, falls, maxY, t, leg };
      }
    } else {
      stuck = 0;
      lastLeg = leg;
    }
  }
  return { ok: false, falls, maxY, t: 1800, leg };
}
if (LEVEL === 'spire' || (LEVEL === 'all' && !ONLY)) {
  const SEED = args.find((a) => a.startsWith('--seed='))?.split('=')[1];
  const L = SEED ? { ...buildSpire(+SEED), id: 'spire' } : getLevel('spire');
  console.log(`— Level 1: The Spire (${L.top.toFixed(0)} m, ${L.sections.length} sections, ${L.legs.length} platforms) —`);
  const r = climbSpire(L, VERBOSE);
  if (r.ok) console.log(`PASS  climbed the whole Spire with no falls in ${(r.t / 60).toFixed(1)} min`);
  else {
    console.log(`FAIL  got to ${r.maxY.toFixed(0)} m (platform ${r.leg}/${L.legs.length})`);
    fails++;
  }
}
console.log(fails ? `ROUTES FAILED (${fails})` : 'ROUTES OK');
process.exit(fails ? 1 : 0);
