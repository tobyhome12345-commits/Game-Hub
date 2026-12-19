// =============================================================
//  ROUTE TEST — a bot plays every stage with the REAL physics
// =============================================================
//  Each stage has a little plan in its own frame (a = along,
//  s = side, + = right). The bot steers at the next point and does
//  the move (jump / slide / wall jumps) when it gets there.
//  A stage passes when the bot touches the next checkpoint.
//  Then one full run from the start to the summit.
//  usage: node games/parkour-peak/tools/routetest.mjs [--verbose] [--only=<stage index>]
// =============================================================

import { COURSE } from '../js/core/course.js';
import { createPlayer, stepPlayer, respawn, TUNING } from '../js/core/player.js';

const args = process.argv.slice(2);
const VERBOSE = args.includes('--verbose');
const ONLY = args.find((a) => a.startsWith('--only='))?.split('=')[1];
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
const stagesToRun = ONLY ? [+ONLY] : C.stages.map((_, i) => i);
for (const i of stagesToRun) {
  const p = createPlayer();
  respawn(p, C, C.stages[i].cp);
  const r = runStage(i, p, 20, VERBOSE);
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${String(i + 1).padStart(2)}. ${C.stages[i].name.padEnd(12)} ${r.ok ? r.t.toFixed(1) + ' s' : r.why}`);
  if (!r.ok) fails++;
}
if (!ONLY) {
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
console.log(fails ? `ROUTES FAILED (${fails})` : 'ROUTES OK');
process.exit(fails ? 1 : 0);
