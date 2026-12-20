// =============================================================
//  DRIFT BATTLE — tandem drift battles against a rival (no DOM)
// =============================================================
//  A battle = 2 runs down a short corner-heavy course (BATTLES):
//    run 1: the rival LEADS, you CHASE;  run 2: you lead, it chases.
//  Each run, the judges score both drivers out of 100 (judge()):
//    LEAD  = commitment (how much of every corner you were sideways)
//            + angle + speed while sliding
//    CHASE = the same, plus proximity: how close you stay behind the
//            leader while you're BOTH sliding
//    minus penalties: contact (from behind = the chaser's fault),
//    wall hits, spin-outs, and a chaser who overtakes.
//  Higher total after both runs wins. Within OMT points = "One more
//  time!": both runs again (at most MAX_OMT times).
//
//  The rival is a bot with the SAME physics + handling as you
//  (pilotInput: handbrake entry, holds the slide round the corner with
//  throttle + steering, catches it on exit; as the chaser it keeps a
//  gap behind the leader). Its skill numbers are in RIVALS: a ladder of
//  5 rivals, each in its own car (won when you beat them).
//
//  Cars bump each other (collideCars): two circles per car, pushed
//  apart by mass, with an impulse along the hit.
//
//  How to add a course: an entry in BATTLES (street-grid corners like
//  races.js, ≤ ~8 corners, no road works), then run
//  `node games/turbo-drift/tools/battletest.mjs`.
// =============================================================

import { raceRoute } from './races.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const BATTLES = [
  { id: 'park', name: 'Lantern Park Touge', area: 'Lantern Park · Hillside Rows', pts: [[2, 16], [4, 16], [4, 17], [6, 17], [6, 19], [2, 19], [2, 17]], blurb: 'Quick left-rights round the park. Link them all!' },
  { id: 'market', name: 'Market Mayhem', area: 'Neon Market · Paintbox', pts: [[5, 4], [8, 4], [8, 7], [6, 7], [6, 6], [5, 6], [5, 5]], blurb: 'Tight streets under the market signs.' },
  { id: 'chrome', name: 'Chrome Tandem', area: 'Chrome Heights', pts: [[16, 16], [18, 16], [18, 18], [19, 18], [19, 19], [16, 19], [16, 17]], blurb: 'Glass towers and the Tower Loop. Stay on its door!' },
  { id: 'downtown', name: 'Downtown Showdown', area: 'Downtown · Goldline', pts: [[10, 9], [14, 9], [14, 11], [13, 11], [13, 12], [10, 12], [10, 10]], blurb: 'Big corners between the towers.' },
];
export const BATTLE_BY_ID = Object.fromEntries(BATTLES.map((b) => [b.id, b]));

// the rival LADDER, in order: beat one to unlock the next AND win its car (a CARS id that is locked in the
// garage until then). name, title, colour, car, skill (entry speed ×, angle wanted, how tight it follows)
export const RIVALS = [
  { id: 'mochi', name: 'MOCHI', title: 'The Rookie', car: 'bubble', paint: '#7dff3d', glow: '#7dff3d', pace: 0.88, angle: 0.5, follow: 15, blurb: 'Drifts a tiny kei car for fun. Brakes early, keeps it gentle.' },
  { id: 'tank', name: 'TANK', title: 'The Wall', car: 'stretch', paint: '#ffaa2b', glow: '#ffaa2b', pace: 1.02, angle: 0.7, follow: 9, blurb: 'Drifts a stretch limo. Big, slow slides that fill the whole street.' },
  { id: 'kaze', name: 'KAZE', title: 'The Wind', car: 'tempest', paint: '#ff3d9a', glow: '#ff3d9a', pace: 1, angle: 0.62, follow: 9, blurb: 'Rally kid. Fast, smooth, and always right on your door.' },
  { id: 'vixen', name: 'VIXEN', title: 'The Spark', car: 'volt', paint: '#b46bff', glow: '#b46bff', pace: 1.04, angle: 0.7, follow: 7.5, blurb: 'Silent and electric. Huge angle and she sticks to your bumper.' },
  { id: 'okami', name: 'OKAMI', title: 'Boss · The Wolf', car: 'ronin', paint: '#16161c', glow: '#ff2a2a', pace: 1.08, angle: 0.78, follow: 7, blurb: 'Nobody has beaten the wolf. Fastest entries, wildest angle, tightest chase.' },
];
export const RIVAL_BY_ID = Object.fromEntries(RIVALS.map((r) => [r.id, r]));
// (KAZE's skill is the default for a pilot / battle made without a rival: the tools' yardstick)
const DEFAULT_RIVAL = RIVAL_BY_ID.kaze;
// can you race rival i yet? (the first one is open; each one after needs the one before beaten)
export const rivalOpen = (ladder, i) => i === 0 || !!ladder[RIVALS[i - 1].id]?.won;

export const JUDGE = {
  zone: 38, // m round a corner where commitment is judged
  slide: 0.21, // rad (12°): sliding enough to count
  fullAngle: 0.7, // rad (40°): full angle marks
  near: 5, // m: full proximity marks closer than this
  far: 26, // m: no proximity marks further than this
  contact: 8, // points off per contact (chaser from behind)
  wall: 6, // points off per wall hit
  spin: 15, // points off for a spin-out
  pass: 20, // points off for overtaking the leader
  omt: 3, // points apart or less = one more time
  maxOmt: 2,
  gap: 13, // m: the chaser starts this far behind
  stall: 15, // s: a leader that gets < 10 m further along the course in this long has lost it
  rivalK: 1, // the rival's marks × this (1 = judged the same as you)
};

// ---------- the course as a dense line (2 m apart) with its corners ----------
export function battlePath(track, course) {
  const route = raceRoute(track, { ...course, loop: false });
  const pts = [[route.start.x, route.start.z], ...route.gates.map((g) => [g.x, g.z])];
  const P = [];
  // a bit of road behind the start line, so the car waiting behind it is on the course too
  const h0 = route.start.h;
  for (let k = 20; k > 0; k--) P.push([pts[0][0] - Math.sin(h0) * k * 2, pts[0][1] - Math.cos(h0) * k * 2]);
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2));
    for (let k = 0; k < n; k++) P.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  const end = P.length;
  P.push(pts[pts.length - 1]);
  // run on past the end so pursuit points never run out
  const [lx, lz] = pts[pts.length - 1];
  const [px, pz] = pts[pts.length - 2];
  const L = Math.hypot(lx - px, lz - pz);
  for (let k = 1; k < 80; k++) P.push([lx + ((lx - px) / L) * k * 2, lz + ((lz - pz) / L) * k * 2]);
  const dir = P.map((_, i) => {
    const a = P[Math.min(P.length - 2, i)];
    const b = P[Math.min(P.length - 1, i + 1)];
    return Math.atan2(b[0] - a[0], b[1] - a[1]);
  });
  // corners: where the direction changes (index + which way: +1 left)
  const corners = [];
  for (let i = 21; i < end; i++) {
    const d = wrap(dir[i] - dir[i - 1]);
    if (Math.abs(d) > 0.3) corners.push({ i, x: P[i][0], z: P[i][1], turn: Math.sign(d), ang: Math.abs(d) });
  }
  return { course, route, P, dir, end, corners, length: (end - 20) * 2, start: route.start, first: 20 };
}

// nearest path index to (x, z), searching forward from `from`
export function progress(path, from, x, z, ahead = 30) {
  let bi = from;
  let bd = Infinity;
  for (let k = -4; k < ahead; k++) {
    const i = clamp(from + k, 0, path.P.length - 1);
    const d = (path.P[i][0] - x) ** 2 + (path.P[i][1] - z) ** 2;
    if (d < bd) (bd = d), (bi = i);
  }
  return bi;
}

// ---------- the rival's driving ----------
export function createPilot(path, rival = DEFAULT_RIVAL) {
  return { path, rival, idx: 10, hb: 0, ci: 0, entered: -1, stuck: 0, back: 0 };
}
// one step of inputs. opt: { wet, lead: { idx, speed } } (lead = chase the leader)
export function pilotInput(pl, c, opt = {}) {
  const { P, dir, corners } = pl.path;
  const N = P.length;
  pl.idx = progress(pl.path, pl.idx, c.x, c.z);
  // lost (spun far off the line)? look along the whole course
  if ((P[pl.idx][0] - c.x) ** 2 + (P[pl.idx][1] - c.z) ** 2 > 30 * 30) pl.idx = progress(pl.path, Math.max(0, pl.idx - 60), c.x, c.z, 200);
  const idx = pl.idx;
  const dt = opt.dt || 1 / 120;
  const wet = opt.wet || 0;
  while (pl.ci < corners.length && corners[pl.ci].i < idx - 6) pl.ci++;
  const cn = corners[pl.ci];
  const travel = c.speed > 3 ? Math.atan2(c.vx, c.vz) : c.h;
  const look = Math.round((7 + c.speed * 0.45) / 2);
  const [tx, tz] = P[Math.min(N - 1, idx + look)];
  const err = wrap(Math.atan2(tx - c.x, tz - c.z) - travel);
  const vEntry = (15.5 - 2.5 * wet) * pl.rival.pace * Math.sqrt(clamp(c.T.mu || 1, 0.7, 1.3));
  const dec = 7 * (1 - 0.3 * wet);
  const T = { steer: 0, throttle: 0, brake: 0, handbrake: false };
  const dc = cn ? (cn.i - idx) * 2 : 999;
  // speed allowed now: brake down to the entry speed by the corner
  let vMax = cn ? Math.sqrt(vEntry * vEntry + 2 * dec * Math.max(0, dc - (10 + vEntry * 0.55))) : 99;
  // chasing: keep the gap to the leader (along the course)
  if (opt.lead) {
    const gap = (opt.lead.idx - idx) * 2;
    const want = pl.rival.follow + Math.max(0, c.T.halfL * 2 - 4.4) * 1.5; // (a long truck keeps more room)
    vMax = Math.min(vMax, Math.max(opt.lead.speed > 2 || gap > want + 3 ? 3 : 0, opt.lead.speed + (gap - want) * 0.6)); // (it waits behind a stopped leader)
  }
  const inCorner = cn && dc < 10 + c.speed * 0.55 && dc > -12;
  const want = pl.rival.angle;
  const side = cn ? -cn.turn : 0; // beta sign of a slide round this corner (left turn → slide right? see below)
  if (inCorner) {
    if (pl.entered !== pl.ci) {
      pl.entered = pl.ci;
      if (!c.drifting) pl.hb = 0.28;
    }
    // drift round: the slide angle the right way, the travel direction along the path
    const b = c.beta * cn.turn; // + = sliding the right way for this corner
    const aErr = want - b;
    T.steer = clamp(-cn.turn * (0.35 + aErr * 1.6) - err * 1.2, -1, 1);
    T.throttle = clamp(0.62 + aErr * 2.2, 0.15, 1);
  } else {
    // grip / exit: pure pursuit, catch any slide
    T.steer = clamp(-err * 2.4 * Math.min(1, 16 / Math.max(c.speed, 1)) + c.w * 0.25 + c.beta * 1.2, -1, 1);
    T.throttle = Math.abs(c.beta) > 0.3 ? 0.55 : 1;
  }
  // facing the wrong way (spun): slow right down and turn round
  if (Math.abs(err) > 1.3 && !pl.hb) vMax = Math.min(vMax, 7);
  if (pl.hb > 0) {
    pl.hb -= dt;
    T.handbrake = true;
    T.throttle = 0.45;
    T.steer = -cn.turn;
  }
  if (c.speed > vMax + 1.5) {
    T.throttle = 0;
    if (!inCorner || c.speed > vMax + 5) T.brake = clamp((c.speed - vMax) / 4, 0, 1);
  } else if (c.speed > vMax) T.throttle = vMax < 1 ? 0 : Math.min(T.throttle, 0.2);
  void side;
  // stuck against something: back out (holding the brake = reverse), steering the other way
  if (pl.back > 0) {
    pl.back -= dt;
    return { steer: -T.steer || 0.6, throttle: 0, brake: 1, handbrake: false };
  }
  pl.stuck = c.speed < 1.2 && T.throttle > 0.3 ? (pl.stuck || 0) + dt : 0;
  if (pl.stuck > 1.2) {
    pl.stuck = 0;
    pl.back = 1.3;
  }
  return T;
}

// ---------- car-to-car contact ----------
// each car = 2 circles (front + rear) of its half width; pushed apart by mass, with a soft
// bounce along the hit + a little friction, which also turns the cars (yaw). Returns the hit speed.
const BUMP = { bounce: 0.25, friction: 0.15, slop: 0.01 };
function circles(c) {
  const T = c.T;
  const r = T.halfW * 1.02;
  const off = Math.max(0, T.halfL - r);
  const fx = Math.sin(c.h);
  const fz = Math.cos(c.h);
  return [
    [c.x + fx * off, c.z + fz * off, r, off],
    [c.x - fx * off, c.z - fz * off, r, -off],
  ];
}
export function collideCars(a, b) {
  let hit = 0;
  for (const [ax, az, ar] of circles(a))
    for (const [bx, bz, br] of circles(b)) {
      const dx = bx - ax;
      const dz = bz - az;
      const d = Math.hypot(dx, dz);
      const depth = ar + br - d;
      if (depth <= 0 || d < 1e-6) continue;
      const nx = dx / d;
      const nz = dz / d;
      const ia = 1 / a.T.mass;
      const ib = 1 / b.T.mass;
      // push apart (heavier car moves less), capped so nothing jumps
      const push = Math.min(0.3, Math.max(0, depth - BUMP.slop));
      a.x -= nx * push * (ia / (ia + ib));
      a.z -= nz * push * (ia / (ia + ib));
      b.x += nx * push * (ib / (ia + ib));
      b.z += nz * push * (ib / (ia + ib));
      // contact point (between the circles) and the velocity of each car there
      const px = ax + nx * ar;
      const pz = az + nz * ar;
      const rax = px - a.x;
      const raz = pz - a.z;
      const rbx = px - b.x;
      const rbz = pz - b.z;
      const vax = a.vx + a.w * raz;
      const vaz = a.vz - a.w * rax;
      const vbx = b.vx + b.w * rbz;
      const vbz = b.vz - b.w * rbx;
      const rvx = vbx - vax;
      const rvz = vbz - vaz;
      const vn = rvx * nx + rvz * nz;
      if (vn >= 0) continue; // already moving apart
      const Ia = a.T.inertia;
      const Ib = b.T.inertia;
      const ca = raz * nx - rax * nz;
      const cb = rbz * nx - rbx * nz;
      const k = ia + ib + (ca * ca) / Ia + (cb * cb) / Ib;
      const j = (-(1 + BUMP.bounce) * vn) / k;
      // friction along the contact (the cars rub, so a tap turns the other car)
      const tx = -nz;
      const tz = nx;
      const vt = rvx * tx + rvz * tz;
      const jt = clamp(-vt / k, -BUMP.friction * j, BUMP.friction * j);
      const Jx = nx * j + tx * jt;
      const Jz = nz * j + tz * jt;
      a.vx -= Jx * ia;
      a.vz -= Jz * ia;
      a.w -= (raz * Jx - rax * Jz) / Ia;
      b.vx += Jx * ib;
      b.vz += Jz * ib;
      b.w += (rbz * Jx - rbx * Jz) / Ib;
      hit = Math.max(hit, -vn);
    }
  return hit;
}

// ---------- judging one driver's run ----------
export function createJudge() {
  return { zt: 0, zs: 0, ang: 0, spd: 0, prox: 0, contact: 0, walls: 0, spins: 0, pass: 0, cool: { wall: 0, spin: 0, contact: 0 } };
}
// role 'lead' | 'chase'; other = the other car; idx / oIdx = how far along the course each is
export function stepJudge(J, c, other, role, idx, oIdx, path, dt, wet) {
  for (const k in J.cool) J.cool[k] -= dt;
  const inZone = path.corners.some((cn) => Math.abs(cn.i - idx) * 2 < JUDGE.zone);
  const sliding = Math.abs(c.beta) > JUDGE.slide && c.speed > 6;
  if (inZone && idx < path.end) {
    J.zt += dt;
    if (sliding) {
      J.zs += dt;
      J.ang += dt * clamp(Math.abs(c.beta) / JUDGE.fullAngle, 0, 1);
      J.spd += dt * clamp(c.speed / (15.5 - 2.5 * wet), 0, 1);
    }
    if (role === 'chase' && sliding && oIdx >= idx) {
      // close behind while you slide; full marks when the leader is sideways too
      const gap = Math.hypot(other.x - c.x, other.z - c.z) - Math.max(0, c.T.halfL + other.T.halfL - 4.4); // (bumper to bumper)
      const both = Math.abs(other.beta) > JUDGE.slide ? 1 : 0.6;
      J.prox += dt * both * clamp((JUDGE.far - gap) / (JUDGE.far - JUDGE.near), 0, 1);
    }
  }
  if (c.impact > 3 && J.cool.wall <= 0) {
    J.walls++;
    J.cool.wall = 0.8;
  }
  const back = Math.abs(Math.atan2(-c.vx * Math.cos(c.h) + c.vz * Math.sin(c.h), c.vx * Math.sin(c.h) + c.vz * Math.cos(c.h)));
  if (c.speed > 3 && back > 1.95 && J.cool.spin <= 0) {
    J.spins++;
    J.cool.spin = 3;
  }
}
// marks out of 100 (+ the parts, for the results screen)
export function judgeScore(J, role) {
  const z = Math.max(0.5, J.zt);
  const s = Math.max(0.3, J.zs);
  const commit = clamp(J.zs / z, 0, 1);
  const angle = clamp(J.ang / s, 0, 1) * clamp(J.zs / 0.5, 0, 1);
  const speed = clamp(J.spd / s, 0, 1) * clamp(J.zs / 0.5, 0, 1);
  const prox = clamp(J.prox / s, 0, 1) * clamp(J.zs / 0.5, 0, 1);
  const pen = J.contact * JUDGE.contact + J.walls * JUDGE.wall + J.spins * JUDGE.spin + J.pass * JUDGE.pass;
  const raw = role === 'lead' ? 50 * commit + 30 * angle + 20 * speed : 30 * commit + 20 * angle + 10 * speed + 40 * prox;
  return { score: Math.round(clamp(raw - pen, 0, 100) * 10) / 10, commit, angle, speed, prox, pen };
}

// the rival's marks: the same judging, scaled down by JUDGE.rivalK
export function rivalScore(J, role) {
  const r = judgeScore(J, role);
  r.score = Math.round(r.score * JUDGE.rivalK * 10) / 10;
  return r;
}

// ---------- the battle ----------
//  B.phase: 'grid' (cars placed, waiting for GO) → 'run' → 'gap' (between runs) → … → 'done'
//  main.js / the tests: startRun(B, you) places both cars, then stepBattle(B, you, dt) each step
//  AFTER the player's own stepSim. Events: run (a run started), contact, pass, end (a run's
//  scores), omt, done.
export function createBattle(track, course, rivalSim, opt = {}) {
  const path = battlePath(track, course);
  return {
    path,
    course,
    track,
    rival: opt.rival || DEFAULT_RIVAL,
    rs: rivalSim, // the rival's own sim (same track + road)
    wet: opt.wet || 0,
    single: !!opt.single, // one run only: YOU lead, the rival chases (the game; the tools also test the 2-run format)
    run: 0, // 0, 1 (then 2, 3 after a one more time)
    omt: 0,
    phase: 'grid',
    t: 0,
    lead: 'rival', // who leads this run
    runs: [], // { lead, you: {score…}, rival: {score…} }
    you: null,
    them: null,
    yIdx: 0,
    rIdx: 0,
    pilot: null,
    events: [],
    total: { you: 0, rival: 0 },
    winner: null,
  };
}
const back = (path, m) => {
  const { x, z, h } = path.start;
  return { x: x - Math.sin(h) * m, z: z - Math.cos(h) * m, h };
};
// place both cars for the next run: the leader on the line, the chaser JUDGE.gap behind
export function startRun(B, you, place) {
  B.lead = B.single || B.run % 2 === 1 ? 'you' : 'rival';
  const L = back(B.path, 0);
  const C = back(B.path, JUDGE.gap);
  const r = B.rs.car;
  const [py, pr] = B.lead === 'you' ? [L, C] : [C, L];
  place(you, py.x, py.z, py.h);
  place(r, pr.x, pr.z, pr.h);
  B.pilot = createPilot(B.path, B.rival);
  B.you = createJudge();
  B.them = createJudge();
  B.yIdx = B.rIdx = 10;
  B.t = 0;
  B.phase = 'run';
  B.maxT = B.path.length / 7 + 25; // s: a lost leader ends the run
  B.best = 0;
  B.stallT = 0;
  B.events.push({ type: 'run', run: B.run, lead: B.lead });
}
export function stepBattle(B, you, dt, stepRival) {
  if (B.phase !== 'run') return;
  const r = B.rs.car;
  B.t += dt;
  B.yIdx = progress(B.path, B.yIdx, you.x, you.z, 40);
  if ((B.path.P[B.yIdx][0] - you.x) ** 2 + (B.path.P[B.yIdx][1] - you.z) ** 2 > 40 * 40) {
    // lost (off the course): only snap to a part of the course you're really on, never far ahead
    const j = progress(B.path, Math.max(0, B.yIdx - 60), you.x, you.z, 120);
    if ((B.path.P[j][0] - you.x) ** 2 + (B.path.P[j][1] - you.z) ** 2 < 15 * 15) B.yIdx = Math.max(B.yIdx, j);
  }
  const lead = B.lead === 'you' ? { idx: B.yIdx, speed: you.speed } : null;
  const inp = pilotInput(B.pilot, r, { wet: B.wet, lead, dt });
  stepRival(B.rs, inp, dt);
  B.rIdx = B.pilot.idx;
  // bumping
  const hit = collideCars(you, r);
  if (hit > 1.5) {
    const chaser = B.lead === 'you' ? B.them : B.you;
    const leader = B.lead === 'you' ? B.you : B.them;
    // a leader that spun is in the way: its fault, not the chaser's
    const blame = leader.cool.spin > 0 ? leader : chaser;
    if (blame.cool.contact <= 0) {
      blame.contact++;
      blame.cool.contact = 1;
      B.events.push({ type: 'contact', who: blame === B.you ? 'you' : 'rival', speed: hit });
    }
  }
  const yRole = B.lead === 'you' ? 'lead' : 'chase';
  const rRole = B.lead === 'you' ? 'chase' : 'lead';
  stepJudge(B.you, you, r, yRole, B.yIdx, B.rIdx, B.path, dt, B.wet);
  stepJudge(B.them, r, you, rRole, B.rIdx, B.yIdx, B.path, dt, B.wet);
  // the chaser overtaking (not past a spun leader) = a penalty, once a run
  const cJ = B.lead === 'you' ? B.them : B.you;
  const lJ = B.lead === 'you' ? B.you : B.them;
  const cIdx = B.lead === 'you' ? B.rIdx : B.yIdx;
  const lIdx = B.lead === 'you' ? B.yIdx : B.rIdx;
  if (!cJ.pass && cIdx > lIdx + 4 && lJ.cool.spin <= 0 && B.t > 2 && Math.hypot(you.x - r.x, you.z - r.z) < 20) {
    cJ.pass = 1;
    B.events.push({ type: 'pass', who: B.lead === 'you' ? 'rival' : 'you' });
  }
  // the run ends when the leader crosses the line (or gets lost: no progress for JUDGE.stall s)
  if (lIdx > B.best + 5) (B.best = lIdx), (B.stallT = 0); // (10 m of real progress: creeping along doesn't count)
  else B.stallT += dt;
  if (lIdx >= B.path.end || B.t > B.maxT || B.stallT > JUDGE.stall) endRun(B, lIdx < B.path.end);
}
function endRun(B, lost) {
  const yRole = B.lead === 'you' ? 'lead' : 'chase';
  const rRole = B.lead === 'you' ? 'chase' : 'lead';
  const you = judgeScore(B.you, yRole);
  const rival = rivalScore(B.them, rRole);
  if (lost) (B.lead === 'you' ? you : rival).score = 0; // never finished the course
  B.runs.push({ lead: B.lead, you, rival, lost });
  B.total.you += you.score;
  B.total.rival += rival.score;
  B.run++;
  B.phase = 'gap';
  B.events.push({ type: 'end', run: B.run - 1, lead: B.lead, you, rival, lost });
  if (B.single || B.run % 2 === 0) {
    // both drivers have led once (single: you led, it chased): decide
    const pair = B.runs.slice(B.single ? -1 : -2);
    const y = pair.reduce((n, r) => n + r.you.score, 0);
    const t = pair.reduce((n, r) => n + r.rival.score, 0);
    if (Math.abs(y - t) <= JUDGE.omt && B.omt < JUDGE.maxOmt) {
      B.omt++;
      B.events.push({ type: 'omt', n: B.omt, you: y, rival: t });
    } else {
      // (still level after the last one more time: the better chase run wins)
      const win = y !== t ? y > t : B.single || pair.find((p) => p.lead === 'rival').you.score >= pair.find((p) => p.lead === 'you').rival.score;
      B.winner = win ? 'you' : 'rival';
      B.phase = 'done';
      B.final = { you: y, rival: t };
      B.events.push({ type: 'done', winner: B.winner, you: y, rival: t });
    }
  }
}
