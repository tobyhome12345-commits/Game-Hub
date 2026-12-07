// =============================================================
//  HERO — the Wayfarer (our explorer) + the Windleaf glider
// =============================================================
//  Built from simple shapes, animated by code (no animation files):
//  every frame we work out a "pose" (how far each joint is bent) for
//  the current state — run, jump, glide, climb, swim — and ease the
//  joints toward it so changes are smooth.
// =============================================================

import { Group, Vector3 } from 'three';
import { SEA, groundHeight } from '../core/terrain.js';
import { TUNING, footing } from '../core/player.js';
import { buildBody, leafGlider } from './heroBody.js';
import { solveLimb, levelFoot, makeLimiter, orientHand, limitWrist } from './heroIK.js';
import { Spring, Motion, makeBlink, makeBreath, rng } from './heroAnim.js';
import { createGait } from './heroGait.js';
import { createShape } from './heroShape.js';
import { createFight } from './heroFight.js';

const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
// the elbow's carrying angle for an elbow value e (negative = bent): 0.15 rad straight, 0 past ~75°
const carry = (e) => 0.15 * Math.max(0, 1 + e / 1.3);
const ROLL = 0.6; // forward roll length (s)
const HAND = 0.5; // hand-down landing length (s)

// knocked out / getting up: whole-body poses (joint targets), blended one into the next.
// The body's height comes from the ground itself (see `lie` in update), not from these.
const KO_KEYS = ['lx', 'rx', 'lk', 'rk', 'lax', 'rax', 'laz', 'raz', 'lr', 'rr', 'le', 're', 'lt', 'rt', 'lf', 'rf', 'lw', 'rw', 'headX', 'headY', 'chestX', 'flat', 'bob', 'lean', 'twist', 'hipYaw', 'shift', 'roll', 'legZ'];
const KO_POSE = (o) => Object.fromEntries(KO_KEYS.map((k) => [k, o[k] ?? 0]));
// down on the knees (the legs gave way)
const KNEEL = KO_POSE({ lx: 0.12, rx: 0.12, lk: 1.75, rk: 1.75, lt: -0.5, rt: -0.5, lax: 0.45, rax: 0.35, laz: 0.2, raz: -0.2, le: -0.35, re: -0.35, lf: 0.5, rf: 0.5, headX: -0.5, chestX: -0.25 });
// face down, head turned to the side, one arm up by the head
const LIE = KO_POSE({ lx: 0.06, rx: 0.1, lk: 0.25, rk: 0.35, lt: -0.95, rt: -0.85, lax: 3.05, rax: 0.12, laz: 0.4, raz: -0.3, le: -0.1, re: -0.15, lf: 0.55, rf: 0.45, lw: 0.1, rw: 0.15, headY: 1.0 });
// hands and knees (toes tucked under, ready to push back)
const FOURS = KO_POSE({ lx: 1.55, rx: 1.55, lk: 1.95, rk: 1.95, lt: 0.2, rt: 0.2, lax: 1.7, rax: 1.7, laz: 0.1, raz: -0.1, le: -0.08, re: -0.08, lf: 0.12, rf: 0.12, headX: 0.7, chestX: -0.15 });
// crouched on the balls of the feet, hands on the knees
const SQUAT = KO_POSE({ lx: 1.75, rx: 1.75, lk: 2.25, rk: 2.25, lt: 0.5, rt: 0.5, lax: 0.75, rax: 0.75, laz: 0.2, raz: -0.2, le: -0.45, re: -0.45, lf: 0.55, rf: 0.55, headX: 0.35, chestX: -0.2 });
const P_KNEEL = -0.12;
const P_FOURS = -1.55;
const P_SQUAT = -0.55;
const P_LIE = -Math.PI / 2 + 0.04;
const GU_GAIT = 1.85; // getting up: the feet take over from here

const FACE_OFF = TUNING.radius + 0.01; // body centre distance from a block's face while climbing (as in player.js)

// world: the solid things the feet can stand on (blocks, rocks, logs…)
export function createHero(world) {
  const root = new Group();
  root.name = 'hero';
  const { mesh, B } = buildBody();
  root.add(mesh);
  const shape = createShape(mesh); // how thick each body part really is
  const hips = B.hips;
  const torso = B.torso;
  const chest = B.chest;
  const neck = B.neck;
  const head = B.head;
  const scarfTail = B.scarf1;
  const scarfTail2 = B.scarf2;
  const armL = { sh: B.shL, el: B.elL, wr: B.wrL, fg: B.fgL };
  const armR = { sh: B.shR, el: B.elR, wr: B.wrR, fg: B.fgR };
  const legL = { hp: B.hpL, kn: B.knL, ft: B.ftL };
  const legR = { hp: B.hpR, kn: B.knR, ft: B.ftR };
  const SH_Y = B.shL.position.y;
  const MOUTH_Y = B.mouth.position.y;
  const PACK_Y = B.pack.position.y;

  const glider = leafGlider();
  glider.position.set(0, 1.94, 0); // the bar sits just within reach of the raised hands
  glider.scale.setScalar(0.001);
  glider.visible = false;
  root.add(glider);

  // ---------- animation ----------
  const J = {}; // current joint values
  // lw / rw = wrist bend (palm-ward +), lf / rf = finger curl, lt / rt = toes up (+) / pointed (-),
  // flat = how much the feet lie flat on the ground, chestX = upper back tilt (+ back, - hunched forward); headX = + look up, - look down
  // hipYaw = pelvis twist, shift = hips sideways over the planted foot
  // headY = look left (+) / right, legZ = both legs swing sideways (dangling)
  // arms: lax / rax = swing forward (+); laz = left arm OUT (+), raz = right arm OUT (-) (mirror
  // values); lr / rr = upper arm turned in (+: a bent forearm points toward the middle)
  const names = ['bob', 'lean', 'roll', 'twist', 'lx', 'rx', 'lk', 'rk', 'lax', 'rax', 'laz', 'raz', 'lr', 'rr', 'le', 're', 'headX', 'glide', 'scarf',
    'lw', 'rw', 'lf', 'rf', 'lt', 'rt', 'flat', 'chestX', 'hipYaw', 'shift', 'headY', 'legZ'];
  const REST = { lf: 0.45, rf: 0.45, lw: 0.1, rw: 0.1, flat: 1 }; // relaxed hands, feet flat
  for (const n of names) J[n] = REST[n] || 0;
  J.pitch = 0;
  // ---- life: springs, blinking, breathing ----
  const rand = rng(7);
  const blink = makeBlink(rand);
  const breath = makeBreath();
  const chestMo = new Motion(16);
  const headMo = new Motion(16);
  const packX = new Spring(150, 9); // backpack swings forward / back
  const packZ = new Spring(150, 9); // ...side to side
  const packY = new Spring(260, 12); // ...and bounces
  const bunX = new Spring(260, 10);
  const bunZ = new Spring(260, 10);
  const _cw = new Vector3();
  let shut = 0; // eyes: 0 open .. 1 shut
  // ---- life: looking around, fidgets, little moments ----
  const look = { yaw: 0, pitch: 0.3, poi: null, set: false }; // where the camera looks / something interesting
  const poi = new Vector3();
  const FIDGETS = { shift: 2.2, strap: 1.5, stretch: 2.1, sky: 2.6, scarf: 1.4, around: 2.4 };
  const FIDGET_NAMES = Object.keys(FIDGETS);
  let idleT = 0; // how long we've stood still
  let idleWait = 4 + rand() * 2;
  let fidget = null; // the fidget playing now
  let fidgetT = 0;
  let lastFidget = '';
  let yawn = 0;
  let cheerT = 0; // holding a fresh Sky Shard up
  let cheerAll = false;
  let getUpT = 0; // getting up after waking at the Waystone
  const GETUP = 2.4;
  // lying on the ground: how much the ground decides the body's height (0..1), how far down we
  // moved the hips, the slope under us (rise along the facing) and the ground plane there
  let lieW = 0;
  let lieD = 0;
  let lieSlope = 0;
  const gp = { x: 0, z: 0, h: 0, gx: 0, gz: 0 };
  const gnd = (x, z) => gp.h + (x - gp.x) * gp.gx + (z - gp.z) * gp.gz;
  let downT = 0; // time since being knocked down
  const scarfX = new Spring(60, 5); // the scarf tails trail behind as we speed up / turn
  const scarfZ = new Spring(60, 5);
  const env = (k, a = 0.18, b = 0.82) => smooth(0, a, k) * (1 - smooth(b, 1, k)); // fade in, hold, fade out
  // ---- walking / running: feet that plant ----
  const gait = createGait(world, B);
  const bodyMo = new Motion(8); // how the whole body speeds up / turns (for leaning)
  let acc = new Vector3();
  let slope = 0; // ground rising (+) / falling ahead
  let wade = 0; // how deep we're wading (0..1)
  let airT = 0; // time in the air
  let jumpKind = 'fall'; // 'run' | 'stand' | 'fall' (walked off an edge)
  let jumpLead = -1; // which leg leads a running leap
  let rollT = 0; // forward roll (0 = not rolling)
  let rollPitch = 0;
  let handT = 0; // hand-down landing
  let windPose = false; // out of breath, bent over (this frame's pose)
  let windW = 0; // ...how much the hands rest on the knees
  let handW = 0;
  const handAt = new Vector3();
  // arms and legs never turn faster than ~26 rad/s (a sudden new target becomes a quick swing)
  const limbLimit = makeLimiter([B.shL, B.elL, B.wrL, B.shR, B.elR, B.wrR, B.hpL, B.knL, B.hpR, B.knR]);
  let br = { b: 0, effort: 0, pant: 0 };
  let phase = 0;
  let swimPhase = 0;
  let lastYaw = 0;
  let turn = 0;
  let time = 0;
  let vyaw = 0; // the yaw we draw: eases toward the real one so turns (and corners) never snap
  let fresh = true; // first frame, or just teleported: snap instead of easing
  let lastState = 'ground';
  let airVy = 0; // how fast we were falling just before landing
  let land = 0; // landing squash (0..1), fades out
  const last = new Vector3();
  const phys = new Vector3(); // the physics position (without the easing offset)
  const lastPhys = new Vector3();
  const off = new Vector3(); // where the body should sit, relative to the physics position
  const offE = new Vector3(); // ...eased, so switching states never pops the body
  const cv = { s: 0, v: 0 }; // climbing speed along the wall (right, up), smoothed

  // ---- climbing: the wall we're on and where each hand / foot holds on ----
  const wall = {
    kind: 'box', W: new Vector3(), n: new Vector3(), r: new Vector3(), u: new Vector3(),
    top: Infinity, bot: -Infinity, sMin: -Infinity, sMax: Infinity,
  };
  // s = across the wall (right +), v = up the wall from our feet: the relaxed hold for each limb
  const LIMBS = [
    { arm: true, side: -1, pair: 0, s: -0.28, v: 1.84, bone: armL },
    { arm: true, side: 1, pair: 1, s: 0.28, v: 1.74, bone: armR },
    { arm: false, side: -1, pair: 1, s: -0.17, v: 0.22, bone: legL },
    { arm: false, side: 1, pair: 0, s: 0.17, v: 0.2, bone: legR },
  ];
  for (const L of LIMBS) {
    L.cur = new Vector3(); // where the hand / foot is now (world)
    L.from = new Vector3(); // where its current step started
    L.pole = new Vector3(0, 0, 1); // which way the elbow / knee points (world)
    L.alt = new Vector3(1, 0, 0); // ...when the limb lines up with `pole`
    L.step = 0; // 0 = holding on; otherwise how far through a step (0..1)
    L.dur = 0.2;
    L.air = false; // nothing to hold (feet below a beam)
    L.lip = false; // a hand curled over the top edge
    L.kneePole = new Vector3(); // (legs) the knee's direction while climbing, from kneeOut()
  }
  let ikArms = 0; // how much the planted-hands pose wins over the normal one
  let ikGlide = 0; // hands on the glider bar
  const guardIn = [0, 0]; // (tests) how deep each arm was in the body before the keep-out
  const armIK = [0, 0]; // this frame: how much each hand (left, right) is held by IK (for the keep-out)
  const holdArm = (side, w) => {
    const i = side < 0 ? 0 : 1;
    armIK[i] = Math.max(armIK[i], w);
  };
  let wpLip = false; // (set by wallPoint)
  // the Dawnstaff: swings, charging, throwing, sneaking (heroFight.js)
  const fight = createFight({ B, root, armL, armR, holdArm, world, shape });
  let rollAct = null; // the dodge roll we're playing
  const dangle = new Spring(26, 2.6); // feet hanging under a beam swing like a pendulum
  const legSwing = new Spring(16, 2.4); // ...and under the glider
  const _c = new Vector3();
  const _f = new Vector3();
  let ikLegs = 0;
  let lastPair = 1;
  let wasLeap = false;
  let climbKind = 'box';
  const _a = new Vector3();
  const _b = new Vector3();
  const _d = new Vector3();
  const _e = new Vector3();
  const UP = new Vector3(0, 1, 0);

  // slide a point along the wall normal onto the real rock surface
  function onRock(pt, n) {
    const f = (t) => pt.y + n.y * t - groundHeight(pt.x + n.x * t, pt.z + n.z * t);
    let lo = -0.8;
    let hi = 0.8;
    if (!(f(lo) < 0 && f(hi) > 0)) return;
    for (let i = 0; i < 7; i++) {
      const m = (lo + hi) / 2;
      if (f(m) > 0) hi = m;
      else lo = m;
    }
    pt.addScaledVector(n, (lo + hi) / 2);
  }

  function setWall(p) {
    const c = p.climb;
    const n = wall.n.set(c.n.x, c.n.y, c.n.z).normalize();
    const hl = Math.hypot(n.x, n.z) || 1;
    wall.r.set(n.z / hl, 0, -n.x / hl);
    wall.u.set(-n.x * n.y, 1 - n.y * n.y, -n.z * n.y).normalize();
    wall.kind = c.kind;
    if (c.kind === 'box') {
      const b = c.box;
      wall.W.copy(phys).addScaledVector(n, -FACE_OFF);
      wall.top = b.y + b.hy - wall.W.y;
      wall.bot = b.y - b.hy - wall.W.y;
      // keep hands and feet on the face, not past its side edges
      const half = c.fx ? b.hz : b.hx;
      const lat = (wall.W.x - b.x) * wall.r.x + (wall.W.z - b.z) * wall.r.z;
      wall.sMin = -half + 0.07 - lat;
      wall.sMax = half - 0.07 - lat;
      if (wall.sMin > wall.sMax) wall.sMin = wall.sMax = (wall.sMin + wall.sMax) / 2;
    } else {
      wall.W.copy(phys);
      wall.top = Infinity;
      wall.bot = -Infinity;
      wall.sMin = -Infinity;
      wall.sMax = Infinity;
    }
  }

  // the hold at (s across, v up) on the wall: where a hand / foot rests. Returns true if
  // there's no wall there (the feet dangle under a beam)
  function wallPoint(s, v, arm, out) {
    let air = false;
    let lip = false;
    s = Math.min(wall.sMax, Math.max(wall.sMin, s));
    if (arm && v > wall.top - 0.05) {
      v = wall.top;
      lip = true; // fingers curled over the top edge
    }
    if (v < wall.bot + 0.05) {
      if (arm) v = wall.bot + 0.05;
      else air = true;
    }
    out.copy(wall.W).addScaledVector(wall.r, s).addScaledVector(wall.u, v);
    if (wall.kind === 'terrain') onRock(out, wall.n);
    wpLip = lip;
    if (lip) {
      out.addScaledVector(wall.n, -0.08);
      out.y += 0.035;
    } else out.addScaledVector(wall.n, air ? 0.3 : arm ? 0.045 : 0.11);
    return air;
  }

  // where a hand / foot is right now in the normal (animated) pose
  function endPoint(L, out) {
    const lower = L.arm ? L.bone.el : L.bone.kn;
    return out.set(0, L.arm ? -0.3 : -0.44, 0).applyMatrix4(lower.matrixWorld);
  }

  // elbows point down, out and away from the wall; knees out, up and in. `alt` takes over when
  // the limb lines up with the pole (a hand hanging straight down, a foot straight out sideways)
  function setPoles(n, r, u) {
    for (const L of LIMBS) {
      if (L.arm) {
        L.pole.set(0, 0, 0).addScaledVector(u, -0.9).addScaledVector(r, L.side * 0.45).addScaledVector(n, 0.35);
        L.alt.set(0, 0, 0).addScaledVector(r, L.side).addScaledVector(n, 0.6);
      } else {
        L.pole.set(0, 0, 0).addScaledVector(r, L.side * 0.25).addScaledVector(n, -0.5);
        L.alt.set(0, 0, 0).addScaledVector(n, -1).addScaledVector(u, 0.4);
      }
    }
  }

  // Climbing knees point at the wall, like a real climber's, and only swing out (turning the
  // thigh) as far as they must to stay clear of it - a high foot needs the knee well out, a low
  // one hardly at all. Works out the knee's circle around the hip -> foot line and picks the
  // smallest swing out that keeps the knee KNEE_GAP off the wall. Returns the pole to use.
  const KNEE_GAP = 0.05;
  function kneeOut(L, dt, snap) {
    if (L.arm || (lastState !== 'climb' && lastState !== 'mantle')) return L.pole;
    _d.setFromMatrixPosition(L.bone.hp.matrixWorld); // hip
    _e.copy(L.cur).sub(_d); // hip -> foot
    const dist = Math.min(0.88, Math.max(0.1, _e.length()));
    _e.normalize();
    const x = (0.445 * 0.445 - 0.44 * 0.44 + dist * dist) / (2 * dist);
    const rad = Math.sqrt(Math.max(0, 0.445 * 0.445 - x * x));
    // the knee's circle: centre _d + _e·x, radius rad, in the plane across _e
    const n = wall.n;
    _c.copy(wall.r).multiplyScalar(L.side * 0.2).addScaledVector(n, -1).addScaledVector(wall.u, 0.25); // at the wall (a touch out, a touch up)
    _c.addScaledVector(_e, -_c.dot(_e));
    if (_c.lengthSq() < 1e-4) return L.pole;
    _c.normalize();
    _f.crossVectors(_e, _c); // ...the other way round the circle: make it the outward one
    if (_f.dot(wall.r) * L.side < 0) _f.negate();
    const base = (_d.x - wall.W.x) * n.x + (_d.y - wall.W.y) * n.y + (_d.z - wall.W.z) * n.z + x * _e.dot(n);
    const A = rad * _c.dot(n);
    const Bn = rad * _f.dot(n);
    let th = 0;
    while (th < 1.5 && base + A * Math.cos(th) + Bn * Math.sin(th) < KNEE_GAP) th += 0.05;
    // (eased: out quickly when the wall is in the way, back in gently)
    L.kneeTh = snap || L.kneeTh === undefined ? th : L.kneeTh + (th - L.kneeTh) * (1 - Math.exp(-dt * (th > L.kneeTh ? 30 : 6)));
    return L.kneePole.copy(_c).multiplyScalar(Math.cos(L.kneeTh)).addScaledVector(_f, Math.sin(L.kneeTh));
  }

  function climbLimbs(p, dt, start) {
    const c = p.climb;
    setPoles(wall.n, wall.r, wall.u);
    if (start) {
      // reach out for the wall from wherever the hands and feet are now
      for (const L of LIMBS) {
        endPoint(L, L.from);
        L.cur.copy(L.from);
        L.step = 1e-3;
        L.dur = L.arm ? 0.22 : 0.26;
      }
      wasLeap = false;
    }
    // leaping up the wall: arms stretch up, feet push off
    if (c.jumpT > 0) {
      for (const L of LIMBS) {
        wallPoint(L.s * (L.arm ? 1.15 : 1), L.v + (L.arm ? 0.55 : -0.15), L.arm, _a);
        _a.addScaledVector(wall.n, L.arm ? 0.1 : 0.14);
        L.cur.lerp(_a, 1 - Math.exp(-dt * 22));
        L.step = 0;
      }
      wasLeap = true;
      return;
    }
    if (wasLeap) {
      // grab back on
      wasLeap = false;
      for (const L of LIMBS) {
        L.from.copy(L.cur);
        L.step = 1e-3;
        L.dur = L.arm ? 0.14 : 0.18;
      }
    }
    const sp = Math.hypot(cv.s, cv.v);
    const moving = sp > 0.3 && c.moving;
    const ds = moving ? cv.s / sp : 0;
    const dv = moving ? cv.v / sp : 0;
    const LEAD = 0.15; // a new hold is this far ahead of the relaxed spot
    const FEET_GAP = 0.2; // footholds stay at least this far apart, each on its own side
    // anyone stepping right now?
    let busy = -1;
    for (const L of LIMBS) if (L.step > 0 && !L.air) busy = L.pair;
    if (busy < 0) {
      // pick the pair of limbs (left hand + right foot, or right hand + left foot) that most needs a new hold
      const need = [0, 0];
      for (const L of LIMBS) {
        L.air = wallPoint(L.s, L.v, L.arm, _a);
        if (L.air) continue;
        _b.copy(L.cur).sub(_a);
        const err = _b.length();
        const behind = -(_b.dot(wall.r) * ds + _b.dot(wall.u) * dv);
        let want = 0;
        if (moving) want = behind > 0.1 || err > 0.4 ? err + 0.01 : 0;
        else want = err > 0.08 ? err : 0;
        need[L.pair] = Math.max(need[L.pair], want);
      }
      let pick = -1;
      if (moving) {
        const other = 1 - lastPair;
        if (need[other] > 0) pick = other;
        else if (need[lastPair] > 0) pick = lastPair;
      } else if (need[0] > 0 || need[1] > 0) pick = need[0] >= need[1] ? 0 : 1;
      if (pick >= 0) {
        lastPair = pick;
        const dur = moving ? Math.min(0.26, Math.max(0.15, 0.36 / sp)) : 0.22;
        for (const L of LIMBS) {
          if (L.pair !== pick || L.air) continue;
          if (!moving) {
            // standing still: only move the ones that are really out of place
            wallPoint(L.s, L.v, L.arm, _a);
            if (L.cur.distanceTo(_a) <= 0.08) continue;
          }
          L.from.copy(L.cur);
          L.step = 1e-3;
          L.dur = dur;
        }
      }
    }
    // move the stepping ones (and let dangling feet hang, swinging as we shuffle sideways)
    const sw = dangle.step(Math.max(-0.35, Math.min(0.35, -cv.s * 0.22)) + Math.sin(time * 2.3) * 0.03, dt);
    for (const L of LIMBS) {
      let hs = L.s + ds * LEAD;
      if (!L.arm) {
        // (a foot never steps past the other one: shuffling sideways the trailing foot comes in
        // next to the leading one, like a real traverse - no crossed shins)
        const O = LIMBS[L.side < 0 ? 3 : 2];
        const os = (O.cur.x - wall.W.x) * wall.r.x + (O.cur.y - wall.W.y) * wall.r.y + (O.cur.z - wall.W.z) * wall.r.z;
        if ((hs - os) * L.side < FEET_GAP) hs = os + L.side * FEET_GAP;
      }
      L.air = wallPoint(hs, L.v + dv * LEAD, L.arm, _a);
      L.lip = L.arm && wpLip;
      if (L.air) {
        L.step = 0;
        _a.addScaledVector(wall.r, sw).addScaledVector(wall.n, Math.abs(sw) * 0.3);
        L.cur.lerp(_a, 1 - Math.exp(-dt * 10));
        continue;
      }
      if (L.step <= 0) continue;
      L.step = Math.min(1, L.step + dt / L.dur);
      const e = L.step * L.step * (3 - 2 * L.step);
      L.cur.copy(L.from).lerp(_a, e).addScaledVector(wall.n, Math.sin(Math.PI * L.step) * (L.arm ? 0.1 : 0.08));
      if (L.step >= 1) L.step = 0;
    }
  }

  // pulling up over a ledge: hands press on the lip, one knee comes up onto the top
  // returns how much the hands / feet should follow their targets
  function mantleLimbs(p, dt, start) {
    const m = p.mantle;
    const e = m.edge;
    const t = Math.min(1, m.t);
    const nx = e.nx;
    const nz = e.nz;
    const rx = nz;
    const rz = -nx;
    _b.set(nx, 0, nz);
    _a.set(rx, 0, rz);
    setPoles(_b, _a, UP);
    // a low step (rock ledges): no hand plant, the normal pose does it
    const topY = (x, z) => (climbKind === 'box' ? e.y : Math.max(e.y, groundHeight(x, z)));
    if (topY(e.x, e.z) - m.from.y < 0.6) return { a: 0, l: 0 };
    if (start) for (const L of LIMBS) endPoint(L, L.cur);
    for (const L of LIMBS) {
      if (L.arm) {
        const x = e.x + rx * L.side * 0.22 - nx * 0.1;
        const z = e.z + rz * L.side * 0.22 - nz * 0.1;
        _a.set(x, topY(x, z) + 0.035, z);
        L.cur.lerp(_a, 1 - Math.exp(-dt * 30));
      } else {
        // feet scrabble up the wall, then the left one steps up onto the top and the right follows
        const t0 = L.side < 0 ? 0.28 : 0.48;
        const k = Math.min(1, Math.max(0, (t - t0) / 0.3));
        if (k <= 0) {
          const x = e.x + rx * L.side * 0.17 + nx * 0.11;
          const z = e.z + rz * L.side * 0.17 + nz * 0.11;
          _a.set(x, Math.min(e.y - 0.15, phys.y + (L.side < 0 ? 0.42 : 0.25)), z);
          L.cur.lerp(_a, 1 - Math.exp(-dt * 25));
          L.from.copy(L.cur);
          continue;
        }
        const x = e.x + rx * L.side * 0.14 - nx * 0.3;
        const z = e.z + rz * L.side * 0.14 - nz * 0.3;
        _a.set(x, topY(x, z) + 0.11, z);
        const s = k * k * (3 - 2 * k);
        L.cur.copy(L.from).lerp(_a, s);
        L.cur.y += Math.sin(Math.PI * k) * 0.25;
        L.cur.x += nx * Math.sin(Math.PI * k) * 0.1;
        L.cur.z += nz * Math.sin(Math.PI * k) * 0.1;
      }
    }
    return { a: t < 0.6 ? 1 : Math.max(0, 1 - (t - 0.6) / 0.3), l: t < 0.65 ? 1 : Math.max(0, 1 - (t - 0.65) / 0.3) };
  }

  // reach a hand to a point on the chest (chest coords: x right, y up, -z front)
  // the ground under a lying body: a plane through the ground at `c` (flat on a block / rock top).
  // Returns how steeply the ground rises along the facing (radians)
  function groundPlane(c, yaw) {
    gp.x = c.x;
    gp.z = c.z;
    const g0 = groundHeight(c.x, c.z);
    const top = footing(world, c.x, c.z, c.y + 0.3).h;
    if (top > g0 + 0.05) {
      gp.h = top;
      gp.gx = gp.gz = 0;
      return 0;
    }
    gp.h = g0;
    gp.gx = (groundHeight(c.x + 0.6, c.z) - groundHeight(c.x - 0.6, c.z)) / 1.2;
    gp.gz = (groundHeight(c.x, c.z + 0.6) - groundHeight(c.x, c.z - 0.6)) / 1.2;
    return Math.atan(-Math.sin(yaw) * gp.gx - Math.cos(yaw) * gp.gz);
  }

  function chestIK(arm, side, x, y, z, w) {
    if (w < 0.01) return;
    chest.updateMatrixWorld(true);
    _a.set(x, y, z).applyMatrix4(chest.matrixWorld);
    _b.set(side * 0.7, -1, 0.3).transformDirection(chest.matrixWorld);
    _c.set(side, 0, 0).transformDirection(chest.matrixWorld);
    solveLimb(arm.sh, arm.el, 0.285, 0.3, _a, _b, 1, w, _c);
    holdArm(side, w);
  }

  function limbs(p, dt, snap) {
    let wa = 0;
    let wl = 0;
    if (p.state === 'climb' && p.climb) {
      climbKind = p.climb.kind;
      climbLimbs(p, dt, lastState !== 'climb' || snap);
      wa = wl = 1;
    } else if (p.state === 'mantle' && p.mantle && p.mantle.edge) {
      const w = mantleLimbs(p, dt, lastState !== 'mantle' && lastState !== 'climb');
      wa = w.a;
      wl = w.l;
      for (const L of LIMBS) L.step = 0;
    }
    if (snap) {
      ikArms = wa;
      ikLegs = wl;
    } else {
      const k = 1 - Math.exp(-dt * 18);
      ikArms += (wa - ikArms) * k;
      ikLegs += (wl - ikLegs) * k;
    }
    if (ikArms > 0.002) for (const L of LIMBS) if (L.arm) {
      solveLimb(L.bone.sh, L.bone.el, 0.285, 0.3, L.cur, L.pole, 1, ikArms, L.alt);
      holdArm(L.side, ikArms);
    }
    if (ikLegs > 0.002) for (const L of LIMBS) if (!L.arm) solveLimb(L.bone.hp, L.bone.kn, 0.445, 0.44, L.cur, kneeOut(L, dt, snap), -1, ikLegs, L.alt);
    // palms flat on the wall, fingers up (or hooked over the top edge); worn-out arms tremble
    if (ikArms > 0.002 && p.state === 'climb') {
      const tired = p.staminaMax ? smooth(0.55, 1, 1 - p.stamina / p.staminaMax) : 0;
      for (const L of LIMBS) {
        if (!L.arm) continue;
        if (tired > 0 && L.step === 0) L.bone.el.rotation.x += Math.sin(time * 43 + L.side * 1.7) * 0.05 * tired;
        L.bone.sh.updateMatrixWorld(true);
        if (L.lip) orientHand(L.bone.wr, L.side, _a.set(0, -1, 0), _b.copy(wall.n).negate(), ikArms);
        else orientHand(L.bone.wr, L.side, _a.copy(wall.n).negate(), wall.u, ikArms * (L.step > 0 ? 0.6 : 1));
      }
    }
    // gliding: both hands on the bar (they reach up as the leaf unfolds)
    const gw = p.state === 'glide' ? 1 : 0;
    ikGlide = snap ? gw : ikGlide + (gw - ikGlide) * (1 - Math.exp(-dt * 10));
    const gk = ikGlide * Math.min(1, J.glide);
    if (gk > 0.002 && glider.visible) {
      glider.updateMatrixWorld(true);
      _f.set(0, 0, -1).transformDirection(root.matrixWorld); // forward
      for (const L of LIMBS) {
        if (!L.arm) continue;
        _a.set(L.side * 0.24, -0.035, 0.015).applyMatrix4(glider.matrixWorld); // (a grip a bit wider than the shoulders)
        _b.set(L.side, -0.15, 0.4).transformDirection(root.matrixWorld); // elbows out (clear of the head) and a little back
        _c.set(L.side, 0, 0).transformDirection(root.matrixWorld);
        solveLimb(L.bone.sh, L.bone.el, 0.285, 0.3, _a, _b, 1, gk, _c);
        holdArm(L.side, gk);
        L.bone.sh.updateMatrixWorld(true);
        orientHand(L.bone.wr, L.side, _f, UP, gk);
      }
    }
  }

  function pose(p, dt) {
    const T = {};
    for (const n of names) T[n] = REST[n] || 0;
    const sp = Math.hypot(p.vel.x, p.vel.z);
    const st = p.state;
    const dyaw = Math.atan2(Math.sin(p.yaw - lastYaw), Math.cos(p.yaw - lastYaw));
    lastYaw = p.yaw;
    turn += (dyaw / Math.max(dt, 1e-4) - turn) * Math.min(1, dt * 6);
    off.set(0, 0, 0);
    let pitch = 0;
    let rate = 16; // how fast the joints chase the pose
    T.scarf = Math.min(1.2, sp / 6);
    windPose = false;

    if (st === 'ground' && rollT > 0) {
      // forward roll out of a fast, high landing: tuck into a ball and roll over the shoulders
      const e = Math.min(1, rollT / ROLL);
      const tuck = Math.sin(Math.PI * Math.min(1, e * 1.15));
      T.lx = T.rx = 1.7 * tuck;
      T.lk = T.rk = 0.3 + 1.9 * tuck;
      T.lax = T.rax = 0.9 * tuck;
      T.laz = 0.35;
      T.raz = -0.35;
      T.le = T.re = -0.4 - 1.4 * tuck;
      T.chestX = -0.55 * tuck; // curled up, chin to the chest
      T.headX = -0.6 * tuck;
      T.bob = -0.45 * tuck;
      T.lf = T.rf = 1.1;
      T.flat = 1 - tuck;
      rate = 40;
    } else if (st === 'ground') {
      const g = gait.out;
      const run = g.run;
      const amp = g.amp;
      const c = Math.cos(2 * Math.PI * g.phi);
      // arms swing against the legs: the left arm comes forward as the right foot lands
      // (uL / uR = +1 when that arm is fully forward, -1 fully back)
      const uL = -c;
      const uR = c;
      // the swing comes from the shoulder, reaching further back than forward (runners drive the
      // elbows back; sprinting, the hands come up to the chin in front and pass the hip behind)
      const armA = (0.28 + 0.34 * run + 0.22 * g.fast) * amp;
      const armB = (0.06 + 0.1 * run) * amp;
      T.lax = armA * uL - armB;
      T.rax = armA * uR - armB;
      // elbows: soft when walking, about a right angle when running; the forward arm folds a bit
      // more, the arm behind opens a little
      const elbow = 0.2 + (1.15 * run + 0.15 * g.fast) * amp;
      const fold = (0.12 + 0.22 * run) * amp;
      const open = 0.2 * run * amp;
      T.le = -elbow - fold * Math.max(0, uL) + open * Math.max(0, -uL);
      T.re = -elbow - fold * Math.max(0, uR) + open * Math.max(0, -uR);
      // a little out from the sides (clear of the hips), a touch wider on the back swing so the
      // elbow clears the backpack and the hand passes outside the hip
      T.laz = 0.06 + (0.03 + 0.14 * Math.max(0, -uL)) * run * amp;
      T.raz = -0.06 - (0.03 + 0.14 * Math.max(0, -uR)) * run * amp;
      // running, the upper arms turn in on the forward swing: the forearms come slightly across
      // the body in front (toward the middle, never past it), and turn back out behind
      T.lr = (0.32 * Math.max(0, uL) - 0.1 * Math.max(0, -uL)) * run * amp;
      T.rr = (0.32 * Math.max(0, uR) - 0.1 * Math.max(0, -uR)) * run * amp;
      // hips twist toward the forward leg, drop on the stepping side and shift over the planted
      // foot; the shoulders twist the other way
      T.hipYaw = -(0.12 + 0.08 * run) * amp * c;
      T.twist = -T.hipYaw * 1.2;
      T.roll = (0.06 - 0.025 * run) * (g.liftL - g.liftR);
      T.shift = (0.022 - 0.014 * run) * (g.liftL - g.liftR);
      T.bob = g.hipY - 0.93 + g.bob;
      // lean into speed, into speeding up (back when braking), into turns, and up hills
      const cl = (v, m) => Math.max(-m, Math.min(m, v));
      T.lean = -(0.03 + 0.1 * run + 0.13 * g.fast) * amp - cl(acc.z * 0.012, 0.3) - slope * 0.35;
      T.roll += cl(-acc.x * 0.016, 0.28);
      T.chestX = -0.04 * run * amp;
      T.scarf = Math.min(1.2, sp / 6);
      // the normal-pose legs (only seen while the planted legs blend in / out)
      T.lx = 0.55 * g.fL;
      T.rx = 0.55 * g.fR;
      T.lk = 0.2 + 0.9 * g.liftL;
      T.rk = 0.2 + 0.9 * g.liftR;
      T.lf = T.rf = 0.45 + 0.6 * run * amp; // loose fists when running
      // breathing when standing still
      T.headX = 0.03 * Math.sin(time * 1.7) * (1 - amp);
      rate = 30;
      if (g.mode === 'slide') {
        // surfing down a too-steep slope: crouched, turned side-on, arms out for balance
        T.bob = -0.2;
        T.hipYaw = 0.5;
        T.twist = -0.3;
        T.lean = 0.12;
        T.chestX = -0.15;
        T.laz = 1.05;
        T.raz = -0.95;
        T.lax = 0.35;
        T.rax = -0.25;
        T.le = T.re = -0.35;
        T.lf = T.rf = 0.2;
        T.scarf = 1;
      } else if (p.winded && amp < 0.3 && fight.crouch < 0.4 && !p.act) {
        // (sneaking is already low: no hands-on-knees in a crouch)
        // out of breath: bent over, hands on the knees (placed there after the pose)
        windPose = true;
        T.lean -= 0.5;
        T.chestX -= 0.22;
        T.bob -= 0.11;
        T.lax = T.rax = 0.8;
        T.laz = 0.22;
        T.raz = -0.22;
        T.le = T.re = -0.25;
        T.lf = T.rf = 0.8;
        T.headX += 0.5;
      }
      if (wade > 0.01) {
        // wading: arms lift out of the water
        T.laz += 0.35 * wade;
        T.raz -= 0.35 * wade;
        T.le -= 0.4 * wade;
        T.re -= 0.4 * wade;
      }
      // landing: knees soak it up (the planted legs bend as the hips drop)
      if (land > 0.01) {
        T.bob -= land * 0.2;
        T.lean -= land * 0.3;
        T.chestX -= land * 0.15;
        T.le -= land * 0.3;
        T.re -= land * 0.3;
        T.lax += land * 0.4;
        T.rax += land * 0.25;
        T.laz += land * 0.3;
        T.raz -= land * 0.3;
        rate = 30;
      }
      if (handT > 0) {
        // a hard landing: one hand goes down to the ground
        const k = Math.sin(Math.PI * Math.min(1, handT / HAND));
        // (a deep crouch, bent forward, so the hand can reach)
        T.lean -= 0.9 * k;
        T.chestX -= 0.45 * k;
        T.bob -= 0.5 * k;
        T.laz += 0.5 * k;
        T.lax -= 0.3 * k;
      }
      // waking up at the Waystone: lie there a moment, push up onto hands and knees, rock back
      // onto the feet (hands on the knees), stand up and shake it off
      if (getUpT > 0) {
        const t = getUpT;
        const a = smooth(0.45, 0.95, t);
        const b = smooth(1.0, 1.4, t);
        const c = smooth(1.45, 1.95, t);
        for (const k of KO_KEYS) {
          const g = lerp(lerp(LIE[k], FOURS[k], a), SQUAT[k], b);
          T[k] = lerp(g, T[k], c);
        }
        pitch = lerp(lerp(lerp(P_LIE + lieSlope, P_FOURS, a), P_SQUAT, b), 0, c);
        const shake = smooth(1.95, 2.05, t) * (1 - smooth(2.25, GETUP, t));
        T.headY += Math.sin(t * 22) * 0.22 * shake;
        rate = 14;
      }
      // a new Sky Shard: hold it up high (both arms for the last one!)
      if (cheerT > 0) {
        const e = env(cheerT / 1.7, 0.12, 0.75);
        T.rax = lerp(T.rax, 3.0, e);
        T.raz = lerp(T.raz, -0.12, e);
        T.re = lerp(T.re, -0.15, e);
        T.rf = lerp(T.rf, 1.3, e);
        if (cheerAll) {
          T.lax = lerp(T.lax, 3.0, e);
          T.laz = lerp(T.laz, 0.12, e);
          T.le = lerp(T.le, -0.15, e);
          T.lf = lerp(T.lf, 1.3, e);
        }
        T.headX += 0.4 * e; // look up at it, chest out
        T.chestX += 0.12 * e;
        T.lean += 0.06 * e;
      }
      // standing around: a little fidget now and then
      yawn = 0;
      if (fidget) {
        const k = fidgetT / FIDGETS[fidget];
        const e = env(k);
        if (fidget === 'shift') {
          // weight onto one leg, then the other
          const sw = Math.sin(k * Math.PI * 2) * e;
          T.shift += 0.045 * sw;
          T.roll -= 0.04 * sw;
          T.hipYaw += 0.05 * sw;
        } else if (fidget === 'strap') {
          T.headX -= 0.2 * e;
          T.headY -= 0.25 * e;
        } else if (fidget === 'stretch') {
          T.lax = lerp(T.lax, 2.9, e);
          T.rax = lerp(T.rax, 2.9, e);
          T.laz = lerp(T.laz, 0.3, e);
          T.raz = lerp(T.raz, -0.3, e);
          T.le = lerp(T.le, -0.1, e);
          T.re = lerp(T.re, -0.1, e);
          T.lf = T.rf = lerp(0.45, 0.05, e);
          T.lean += 0.14 * e;
          T.chestX += 0.22 * e; // arch back, look up
          T.headX += 0.35 * e;
          yawn = env(k, 0.3, 0.7);
        } else if (fidget === 'sky') {
          T.headX += 0.6 * e;
          T.headY += Math.sin(k * Math.PI * 2) * 0.45 * e;
          T.chestX += 0.1 * e;
        } else if (fidget === 'scarf') {
          T.headX -= 0.12 * e;
        } else if (fidget === 'around') {
          T.headY += Math.sin(k * Math.PI * 2) * 0.95 * e;
          T.twist += Math.sin(k * Math.PI * 2) * 0.22 * e;
        }
      }
      // fighting / sneaking / flinching / throwing / picking up
      if (fight.pose(T, p) > 0.3) rate = 34;
      // look where the camera looks (or at a Sky Shard / the Waystone nearby), less when running
      if (look.set && !fidget && getUpT <= 0) {
        let ly;
        let lp;
        if (look.poi) {
          const dx = poi.x - phys.x;
          const dz = poi.z - phys.z;
          ly = Math.atan2(-dx, -dz) - vyaw;
          lp = Math.atan2(phys.y + 1.6 - poi.y, Math.hypot(dx, dz));
        } else {
          ly = look.yaw - vyaw;
          lp = (look.pitch - 0.3) * 0.6;
        }
        ly = Math.atan2(Math.sin(ly), Math.cos(ly));
        const reach = Math.abs(ly) < 2.0 ? 1 : 0; // (behind us: don't twist round)
        const wl = (1 - 0.7 * run) * reach;
        T.headY += Math.max(-1.0, Math.min(1.0, ly)) * 0.75 * wl;
        T.twist += Math.max(-1.0, Math.min(1.0, ly)) * 0.2 * wl;
        T.headX -= Math.max(-0.35, Math.min(0.5, lp)) * wl; // (lp > 0 = look down)
      }
    } else if (st === 'mantle') {
      // one knee comes up, the body tips forward over the edge, then stands up
      const t = p.mantle ? Math.min(1, p.mantle.t) : 1;
      const tuck = Math.min(1, t / 0.3) * (1 - Math.min(1, Math.max(0, (t - 0.55) / 0.45)));
      T.lx = 1.35 * tuck;
      T.lk = 0.15 + 1.9 * tuck;
      T.rx = 0.3 * tuck;
      T.rk = 0.15 + 0.6 * tuck;
      T.lax = T.rax = 0.9 * tuck;
      T.laz = 0.25;
      T.raz = -0.25;
      T.le = T.re = -0.5 * tuck - 0.25;
      T.lean = -0.42 * tuck - 0.08;
      T.headX = 0.25 * tuck;
      T.scarf = 0.5;
      T.lf = T.rf = 0.9;
      T.flat = 0.4;
      rate = 26;
    } else if (st === 'air') {
      const vy = p.vel.y;
      const t = airT;
      const above = phys.y - groundHeight(phys.x, phys.z);
      const tImp = vy < -0.5 ? above / -vy : 9; // seconds until we hit the ground
      const brace = 1 - smooth(0.12, 0.42, tImp); // get the legs under us just before impact
      const apex = 1 - Math.min(1, Math.abs(vy) / 4); // 1 at the top of the jump
      const long = smooth(0.7, 1.1, t) * smooth(2, 4, above); // a long fall: flail!
      T.lean = -0.08;
      T.scarf = 1;
      T.lf = T.rf = 0.25;
      T.lw = T.rw = -0.15;
      T.flat = 0;
      T.lt = T.rt = -0.3;
      T.laz = 0.35;
      T.raz = -0.35;
      T.le = T.re = -0.45;
      if (jumpKind === 'run') {
        // a running leap: the lead knee drives up, the back leg trails, arms opposite; the legs
        // come together as we come down
        const up = smooth(-2, 2, vy);
        const lead = jumpLead;
        const lx = lerp(0.45, 1.05, up);
        const tx = lerp(0.3, -0.45, up);
        T.lx = lead < 0 ? lx : tx;
        T.rx = lead < 0 ? tx : lx;
        T.lk = lead < 0 ? lerp(0.8, 1.3, up) : lerp(0.6, 0.45, up);
        T.rk = lead < 0 ? lerp(0.6, 0.45, up) : lerp(0.8, 1.3, up);
        T.lax = lead < 0 ? -0.6 * up : 0.9 * up;
        T.rax = lead < 0 ? 0.9 * up : -0.6 * up;
        T.le = T.re = -0.9;
        T.lean = -0.15;
      } else if (jumpKind === 'stand') {
        // a standing jump: arms swing up, knees tuck at the top
        const rise = smooth(0, 3, vy);
        T.lax = T.rax = 0.4 + 1.1 * rise;
        T.laz = 0.3;
        T.raz = -0.3;
        T.le = T.re = -0.3 - 0.4 * apex;
        T.lx = T.rx = 0.25 + 0.65 * apex;
        T.lk = T.rk = 0.35 + 1.0 * apex;
        T.lt = T.rt = -0.45 * rise;
      } else {
        // walked off an edge: legs a little bent, arms out for balance
        T.lx = 0.35;
        T.rx = 0.1;
        T.lk = 0.6;
        T.rk = 0.35;
        T.lax = 0.3;
        T.rax = 0.15;
        T.laz = 0.7;
        T.raz = -0.7;
      }
      if (long > 0.01) {
        // windmilling arms and cycling legs
        const w = time * 8.5;
        const k = long * (1 - brace);
        T.lax = lerp(T.lax, -0.5 + 1.4 * Math.sin(w), k);
        T.rax = lerp(T.rax, -0.5 + 1.4 * Math.sin(w + Math.PI), k);
        T.laz = lerp(T.laz, 0.9, k);
        T.raz = lerp(T.raz, -0.9, k);
        T.le = lerp(T.le, -0.3, k);
        T.re = lerp(T.re, -0.3, k);
        T.lx = lerp(T.lx, 0.5 + 0.5 * Math.sin(w * 0.8), k);
        T.rx = lerp(T.rx, 0.5 - 0.5 * Math.sin(w * 0.8), k);
        T.lk = lerp(T.lk, 0.9 + 0.6 * Math.cos(w * 0.8), k);
        T.rk = lerp(T.rk, 0.9 - 0.6 * Math.cos(w * 0.8), k);
        T.lf = T.rf = lerp(0.25, 0.05, k);
        T.headX = -0.2 * k;
      }
      if (brace > 0.01) {
        // about to land: feet under us, knees soft, arms out
        T.lx = lerp(T.lx, 0.3, brace);
        T.rx = lerp(T.rx, 0.12, brace);
        T.lk = lerp(T.lk, 0.4, brace);
        T.rk = lerp(T.rk, 0.3, brace);
        T.lax = lerp(T.lax, 0.45, brace);
        T.rax = lerp(T.rax, 0.35, brace);
        T.laz = lerp(T.laz, 0.6, brace);
        T.raz = lerp(T.raz, -0.6, brace);
        T.le = lerp(T.le, -0.5, brace);
        T.re = lerp(T.re, -0.5, brace);
        T.lt = lerp(T.lt, 0.1, brace);
        T.rt = lerp(T.rt, 0.1, brace);
        T.lean = lerp(T.lean, -0.12, brace);
      }
      rate = 18;
    } else if (st === 'glide') {
      // hanging from the bar (the hands are put on it after the pose): legs dangle and swing out
      // in turns, lag back when we speed up; the body banks into turns and tips with speed
      T.lax = T.rax = 2.95;
      T.laz = 0.16;
      T.raz = -0.16;
      T.le = T.re = -0.12;
      const lagBack = Math.max(-0.35, Math.min(0.35, -acc.z * 0.05));
      T.lx = 0.25 + Math.sin(time * 2.1) * 0.12 + lagBack;
      T.rx = -0.05 + Math.sin(time * 2.1 + 1.4) * 0.12 + lagBack;
      T.lk = 0.35 + Math.max(0, Math.sin(time * 2.1 + 0.6)) * 0.15;
      T.rk = 0.35 + Math.max(0, Math.sin(time * 2.1 + 2.0)) * 0.15;
      T.legZ = legSwing.step(Math.max(-0.45, Math.min(0.45, turn * 0.22)), dt);
      T.lean = -0.08 - 0.1 * smooth(6, 13, sp);
      T.headX = 0.15 + 0.1 * smooth(6, 13, sp); // look ahead, not at the ground
      T.headY = Math.max(-0.4, Math.min(0.4, turn * 0.25)); // ...and into the turn
      T.roll = Math.max(-0.4, Math.min(0.4, -turn * 0.28));
      // ...swinging under the bar like a pendulum: the shoulders stay between the hands (a roll
      // about the hips alone would swing the head out under one hand)
      T.shift = 0.4 * Math.sin(T.roll);
      T.glide = 1;
      T.scarf = 1.3;
      T.lf = T.rf = 1.35;
      T.lw = T.rw = -0.25;
      T.flat = 0;
      T.lt = T.rt = -0.45;
    } else if (st === 'climb' && p.climb) {
      const n = wall.n;
      // lie along the wall: upright on a cliff, flatter on a gentler slope
      pitch = Math.min(0, Math.acos(Math.min(1, Math.max(-1, n.y))) - Math.PI / 2);
      // hips parallel to the wall, out from it far enough for the knees to stay clear of it
      _a.copy(wall.W).addScaledVector(wall.u, 0.93);
      if (wall.kind === 'terrain') onRock(_a, n);
      _a.addScaledVector(n, 0.4);
      off.set(_a.x - phys.x, _a.y - 0.93 - phys.y, _a.z - phys.z);
      // the normal pose underneath (only seen while blending in / out)
      T.lax = T.rax = 2.3;
      T.laz = 0.38;
      T.raz = -0.38;
      T.le = T.re = -0.6;
      T.lx = T.rx = 0.55;
      T.lk = T.rk = 1.0;
      // look where we're going (at the hand that's reaching); sway towards the hand that's holding on
      T.headX = 0.25 + Math.max(-0.5, Math.min(0.3, cv.v * 0.14));
      let busy = -1;
      let reach = null;
      for (const L of LIMBS) {
        if (L.step > 0) busy = L.pair;
        if (L.arm && L.step > 0) reach = L;
      }
      if (reach) {
        T.headY = reach.side < 0 ? 0.32 : -0.32;
        T.headX += 0.12;
      }
      T.roll = busy < 0 ? 0 : busy === 0 ? 0.05 : -0.05;
      T.twist = -T.roll * 0.8;
      T.shift = busy < 0 ? 0 : busy === 0 ? 0.035 : -0.035;
      T.bob = 0.015 * Math.sin(time * 2.2);
      T.scarf = 0.2;
      T.chestX = -0.15; // hips out from the wall (room for the knees), chest leaning in
      // fingers: open while reaching, gripping a hold, hooked over a top edge
      const fing = (L) => (L.step > 0 ? 0.12 : L.lip ? 1.35 : 0.62);
      T.lf = fing(LIMBS[0]);
      T.rf = fing(LIMBS[1]);
      T.flat = 0;
      T.lt = T.rt = 0.15;
      // worn out: the body sags away from the wall, head drops
      const tired = p.staminaMax ? smooth(0.55, 1, 1 - p.stamina / p.staminaMax) : 0;
      T.bob -= 0.06 * tired;
      T.chestX += 0.15 * tired;
      T.headX -= 0.25 * tired;
    } else if (st === 'swim') {
      // still: tread water (upright, sculling arms, cycling legs). Moving: front crawl, rolling
      // with each stroke, head turning to breathe, flutter kick
      const mv = smooth(0.25, 1.2, sp);
      swimPhase += dt * lerp(3.2, (p.sprinting ? 7.5 : 4.5) * Math.min(1, 0.3 + sp / 2.7), mv);
      const a = swimPhase;
      const sL = Math.sin(a);
      const cL = Math.cos(a);
      const recL = Math.max(0, cL); // left arm coming forward over the water
      const recR = Math.max(0, -cL);
      pitch = lerp(-0.1, -1.25, mv);
      off.y = lerp(-0.3 + Math.sin(a * 2) * 0.035, 0.08 + Math.sin(a * 2) * 0.02, mv);
      // crawl
      const cr = {
        lax: 1.6 + sL * 1.5, rax: 1.6 - sL * 1.5,
        laz: 0.25 + 0.5 * recL, raz: -0.25 - 0.5 * recR,
        le: -0.3 - 1.0 * recL, re: -0.3 - 1.0 * recR,
        lx: Math.sin(a * 3) * 0.28, rx: -Math.sin(a * 3) * 0.28,
        lk: 0.2 + 0.2 * Math.max(0, Math.sin(a * 3)), rk: 0.2 + 0.2 * Math.max(0, -Math.sin(a * 3)),
      };
      // tread water
      const tr = {
        lax: 0.45 + Math.sin(a) * 0.2, rax: 0.45 + Math.sin(a) * 0.2,
        laz: 0.85 + Math.cos(a) * 0.25, raz: -0.85 - Math.cos(a) * 0.25,
        le: -0.9 - Math.sin(a) * 0.3, re: -0.9 - Math.sin(a) * 0.3,
        lx: 0.55 + Math.sin(a) * 0.4, rx: 0.55 - Math.sin(a) * 0.4,
        lk: 0.9 + Math.cos(a) * 0.45, rk: 0.9 - Math.cos(a) * 0.45,
      };
      for (const k of Object.keys(cr)) T[k] = lerp(tr[k], cr[k], mv);
      T.roll = 0.32 * sL * mv; // the body rolls with the stroke
      T.headX = lerp(0.05, 0.9, mv);
      T.headY = -0.8 * recR * recR * mv; // breathe to the right as that arm comes over
      T.scarf = 0.3;
      T.lf = T.rf = lerp(0.3, 0.12, mv);
      T.lw = T.rw = lerp(0.35 * Math.sin(a), 0.1, mv); // sculling hands
      T.flat = 0;
      T.lt = T.rt = lerp(-0.2, -0.6, mv);
    } else if (st === 'down') {
      // knocked out: the knees give way, we topple forward (arms out to break the fall) and lie still
      const kneel = smooth(0, 0.22, downT);
      const fall = smooth(0.25, 0.7, downT);
      for (const k of KO_KEYS) T[k] = lerp(lerp(T[k], KNEEL[k], kneel), LIE[k], fall);
      const brace = Math.sin(Math.PI * smooth(0.25, 0.75, downT)); // hands out as we go down
      T.lax += 0.9 * brace;
      T.rax += 1.1 * brace;
      T.le += 0.2 * brace;
      T.re += 0.2 * brace;
      pitch = lerp(P_KNEEL * kneel, P_LIE + lieSlope, fall);
      rate = 16;
    }
    // ease every joint toward its target
    // (and never faster than 22 rad/s, so big pose changes like landing from a fall never pop)
    const k = 1 - Math.exp(-dt * rate);
    const cap = 22 * dt;
    for (const nme of names) J[nme] += Math.max(-cap, Math.min(cap, (T[nme] - J[nme]) * k));
    J.pitch += (pitch - J.pitch) * (1 - Math.exp(-dt * 10));
  }

  function apply() {
    hips.position.set(J.shift, 0.93 + J.bob, 0);
    // (a deep forward lean - a hard-landing crouch - tips the pelvis only so far, ~30°; the
    // lower back bends the rest, so the thighs never fold further than a real hip goes)
    const pelvis = Math.max(-0.5, J.lean);
    hips.rotation.set(pelvis + J.pitch + rollPitch, J.hipYaw, J.roll);
    // the spine bends in two places: the twist is shared, the chest hunches and breathes
    torso.rotation.set(J.lean - pelvis, J.twist * 0.5, 0);
    chest.rotation.set(J.chestX - br.b * 0.022, J.twist * 0.5, 0);
    // (legs swinging sideways together - under the glider: the leading leg swings out, the
    // other one only follows a little, so it doesn't cross the body)
    legL.hp.rotation.set(J.lx, 0, J.legZ > 0 ? J.legZ * 0.35 : J.legZ);
    legR.hp.rotation.set(J.rx, 0, J.legZ < 0 ? J.legZ * 0.35 : J.legZ);
    legL.kn.rotation.x = -J.lk; // knees bend backwards
    legR.kn.rotation.x = -J.rk;
    // laz > 0 / raz < 0 = arm swings OUT, away from the body; lr / rr turn the upper arm in
    armL.sh.rotation.set(J.lax, -J.lr, -J.laz);
    armR.sh.rotation.set(J.rax, J.rr, -J.raz);
    // elbows bend forwards. A straight forearm angles out a little (the "carrying angle" real
    // arms have, which keeps the hands clear of the hips); it fades as the elbow bends
    armL.el.rotation.set(-J.le, 0, -carry(J.le));
    armR.el.rotation.set(-J.re, 0, carry(J.re));
    // shoulders rise a touch as we breathe in
    armL.sh.position.y = armR.sh.position.y = SH_Y + br.b * 0.006;
    // wrists bend palm-ward (+) and fingers curl toward the palm: the palm faces the body,
    // so for the left hand that's +z rotation, for the right -z
    armL.wr.rotation.set(0, 0, J.lw);
    armR.wr.rotation.set(0, 0, -J.rw);
    armL.fg.rotation.set(0, 0, J.lf);
    armR.fg.rotation.set(0, 0, -J.rf);
    head.rotation.x = J.headX - J.lean * 0.5 - J.chestX * 0.6;
    head.rotation.y = -(J.hipYaw + J.twist) * 0.8 + J.headY; // keep looking ahead while the body twists
    head.rotation.z = -J.roll * 0.6; // ...and keep the head fairly level when the body tips sideways
    neck.rotation.x = -br.b * 0.012;
    // blink (eyes squash up into the lash line), mouth drops open when puffing
    B.lids.scale.set(1, Math.max(0.06, 1 - shut * 0.94), 1 - shut * 0.4);
    const open = Math.max(0, br.pant * (0.55 + 0.45 * br.b), yawn * 1.6);
    B.mouth.position.y = MOUTH_Y - open * 0.01;
    B.mouth.scale.x = 1 - open * 0.25;
    // scarf: blown back by speed, fluttering
    scarfTail.rotation.x = 1.35 - J.scarf * 0.75 + Math.sin(time * 11) * 0.1 * J.scarf + Math.sin(time * 1.3) * 0.04;
    scarfTail2.rotation.x = 0.3 - J.scarf * 0.15 + Math.sin(time * 14 + 1) * 0.28 * J.scarf;
    scarfTail.rotation.z = Math.sin(time * 7) * 0.08 * J.scarf;
    // glider pops open / folds away
    const gs = J.glide;
    glider.visible = gs > 0.02;
    glider.scale.set(Math.max(0.001, gs), Math.max(0.001, gs * gs), Math.max(0.001, gs));
    glider.rotation.z = J.roll * 0.6;
  }

  return {
    root,
    bones: B, // for tests
    shape, // the body's real shape (tests)
    guardIn,
    gait,
    // we were moved (teleport / respawn): don't ease from the old spot
    reset() {
      fresh = true;
      fight.reset();
    },
    fight, // the Dawnstaff (staff.glow, tip())
    // pos = smoothed position to draw at (physics position + its easing offset)
    update(p, pos, dt) {
      time += dt;
      phys.set(pos.x - p.smooth.x, pos.y - p.smooth.y, pos.z - p.smooth.z);
      const snap = fresh || last.distanceToSquared(pos) > 9; // teleported
      last.set(pos.x, pos.y, pos.z);
      fresh = false;
      if (snap) vyaw = p.yaw; // (before the feet are planted, so they face the new way too)
      const sp = Math.hypot(p.vel.x, p.vel.z);
      // taking off: what kind of jump?
      if (p.state === 'air' && lastState !== 'air') {
        airT = 0;
        if (lastState === 'ground' && p.vel.y > 2.5) {
          jumpKind = sp > 2.5 ? 'run' : 'stand';
          jumpLead = gait.out.fL > gait.out.fR ? -1 : 1; // the leg swinging forward leads
        } else jumpKind = 'fall';
      }
      if (p.state === 'air') airT += dt;
      // landing: a knee dip, a deep crouch, a hand down, or (fast and high) a forward roll
      if (p.state === 'air' || p.state === 'glide') airVy = p.vel.y;
      if (p.state === 'ground' && (lastState === 'air' || lastState === 'glide') && !snap) {
        const imp = -airVy;
        land = Math.max(land, Math.min(1, Math.max(0, (imp - 2.5) / 11)));
        if (lastState === 'air' && imp > 10.5 && sp > 5) rollT = 1e-3;
        else if (imp > 9 && sp < 3.5) handT = 1e-3; // (running on, you just dip and keep going)
      }
      land *= Math.exp(-dt * 6);
      // a dodge roll: the same forward roll (the body turns the way we roll)
      if (p.act && p.act.kind === 'roll' && p.act !== rollAct && p.state === 'ground') rollT = 1e-3;
      rollAct = p.act && p.act.kind === 'roll' ? p.act : null;
      if (rollT > 0) rollT = p.state === 'ground' && rollT + dt < ROLL ? rollT + dt : 0;
      fight.plan(p, dt, time);
      if (handT > 0) handT = p.state === 'ground' && handT + dt < HAND ? handT + dt : 0;
      // little moments: cheering, getting up, being knocked down, idle fidgets
      if (cheerT > 0) cheerT = cheerT + dt < 1.7 ? cheerT + dt : 0;
      if (getUpT > 0) getUpT = p.state === 'ground' && getUpT + dt < GETUP ? getUpT + dt * (sp > 0.5 ? 4 : 1) : 0;
      downT = p.state === 'down' ? downT + dt : 0;
      const still = p.state === 'ground' && sp < 0.1 && rollT <= 0 && handT <= 0 && getUpT <= 0 && cheerT <= 0 && !p.winded && !fight.busy && !p.sneak && !p.act;
      if (!still) {
        idleT = 0;
        fidget = null;
      } else if (fidget) {
        fidgetT += dt;
        if (fidgetT >= FIDGETS[fidget]) {
          fidget = null;
          idleT = 0;
          idleWait = 3 + rand() * 4;
        }
      } else if ((idleT += dt) > idleWait) {
        // never the same one twice in a row
        let pick = lastFidget;
        while (pick === lastFidget) pick = FIDGET_NAMES[Math.floor(rand() * FIDGET_NAMES.length)];
        fidget = lastFidget = pick;
        fidgetT = 0;
      }
      const re = Math.min(1, rollT / ROLL);
      rollPitch = rollT > 0 ? -2 * Math.PI * re * re * re * (re * (re * 6 - 15) + 10) : 0;
      // how the body speeds up / turns (for leaning), the slope ahead, wading
      acc = bodyMo.update(phys, vyaw, dt);
      if (sp > 0.3) {
        const ux = p.vel.x / sp;
        const uz = p.vel.z / sp;
        slope = Math.max(-0.8, Math.min(0.8, (groundHeight(phys.x + ux * 0.6, phys.z + uz * 0.6) - groundHeight(phys.x - ux * 0.6, phys.z - uz * 0.6)) / 1.2));
      } else slope *= Math.exp(-dt * 4);
      wade = p.state === 'ground' ? smooth(0.15, 0.6, SEA - phys.y) : 0;
      // where the feet go
      gait.setCrouch(fight.crouch, fight.knees);
      gait.plan(p, phys, vyaw, dt, snap, p.state === 'ground' && rollT <= 0 && !(getUpT > 0 && getUpT < GU_GAIT), lastState !== 'ground', wade);
      // climbing speed along the wall
      if (p.state === 'climb' && p.climb) {
        setWall(p);
        if (dt > 1e-4 && !snap && lastState === 'climb') {
          _b.copy(phys).sub(lastPhys).divideScalar(dt);
          if (_b.length() > 3.5) _b.setLength(3.5); // corners / shifts aren't speed
          const k = 1 - Math.exp(-dt * 10);
          cv.s += (_b.dot(wall.r) - cv.s) * k;
          cv.v += (_b.dot(wall.u) - cv.v) * k;
        } else cv.s = cv.v = 0;
      }
      lastPhys.copy(phys);
      // lying on the ground (knocked out / getting up): the ground under us decides the body's height
      const lieWant = p.state === 'down' ? 1 : getUpT > 0 ? 1 - smooth(GU_GAIT - 0.05, GU_GAIT + 0.15, getUpT) : 0;
      lieW = snap ? lieWant : lieW + (lieWant - lieW) * (1 - Math.exp(-dt * 12));
      if (lieW > 0.001) lieSlope = groundPlane(phys, snap ? p.yaw : vyaw);
      else lieW = lieD = lieSlope = 0;
      // eyes, breath
      shut = blink(dt, p.state === 'down' || (getUpT > 0 && getUpT < 0.4));
      const tired = p.staminaMax ? 1 - p.stamina / p.staminaMax : 0;
      const exert = p.winded ? 1 : p.state === 'climb' ? 0.55 : p.state === 'swim' && sp > 2 ? 0.5 : p.sprinting && sp > 6 ? 0.75 : sp > 3 ? 0.3 : 0;
      br = breath(dt, Math.min(1, Math.max(tired * 1.1, exert)));
      pose(p, dt);
      apply();
      if (snap) {
        offE.copy(off);
        vyaw = p.yaw;
      } else {
        offE.lerp(off, 1 - Math.exp(-dt * 12));
        // (running off round to the side, the hips turn into the run at once - the way the legs
        // are already going - instead of trailing behind the facing while the legs cross under)
        let aim = p.yaw;
        const vsp = Math.hypot(p.vel.x, p.vel.z);
        if (p.state === 'ground' && !p.sliding && vsp > 1.5) {
          const lead = wrapA(Math.atan2(-p.vel.x, -p.vel.z) - p.yaw);
          aim += Math.max(-0.9, Math.min(0.9, lead)) * Math.min(1, (vsp - 1.5) / 2.5);
        }
        const d = wrapA(aim - vyaw);
        vyaw += d * (1 - Math.exp(-dt * (p.state === 'climb' ? 14 : 20)));
      }
      root.position.set(pos.x + offE.x, pos.y + offE.y, pos.z + offE.z);
      if (p.state === 'swim') root.position.y = Math.max(root.position.y, SEA - 1.1 + offE.y);
      root.rotation.y = vyaw;
      root.updateMatrixWorld(true);
      armIK[0] = armIK[1] = 0;
      limbs(p, dt, snap);
      // feet: lie flat on the ground (or point / flex in the air, on walls, swimming)...
      levelFoot(legL.hp, legL.kn, legL.ft, UP, J.flat, J.lt);
      levelFoot(legR.hp, legR.kn, legR.ft, UP, J.flat, J.rt);
      // ...and on the ground, bend the legs to the planted feet
      gait.solve(hips, dt, snap);
      // rolling: the curled-up body rolls over the ground, never through it
      if (rollT > 0) {
        groundPlane(phys, vyaw);
        const D = shape.lowest(gnd, null, false);
        if (D < 0) {
          hips.position.y -= D;
          root.updateMatrixWorld(true);
        }
      }
      // lying down / getting up: the body rests on the ground (its lowest point just touches it)
      if (lieW > 0) {
        // (once pushing up, the hands find the ground themselves: fade the arms out of it)
        const noArms = getUpT > 0 ? smooth(0.45, 0.75, getUpT) : 0;
        let D = noArms < 1 ? shape.lowest(gnd, null, false) : 0;
        if (noArms > 0) D += (shape.lowest(gnd, null, true) - D) * noArms;
        lieD = D;
        hips.position.y -= lieD * lieW;
        root.updateMatrixWorld(true);
      }
      // the staff and the hands that hold it (and a stone, and picking things up)
      fight.arms(p, dt, pos, vyaw);
      // hands that reach for something: a backpack strap, the scarf, the ground when getting up
      if (fidget === 'strap' || fidget === 'scarf') {
        const k = fidgetT / FIDGETS[fidget];
        const e = env(k, 0.25, 0.75);
        const tug = Math.sin(k * Math.PI * 6) * 0.02 * e;
        if (fidget === 'strap') chestIK(armR, 1, 0.1, 0.13 + tug, -0.16, e);
        else chestIK(armL, -1, -0.03, 0.3 + tug, -0.15, e);
      }
      if (getUpT > 0) {
        // getting up: palms flat on the ground as we push up, then hands on the knees
        const t = getUpT;
        const wP = smooth(0.5, 0.75, t) * (1 - smooth(1.0, 1.2, t));
        const wK = smooth(1.2, 1.4, t) * (1 - smooth(1.6, 1.85, t));
        if (wP > 0.01 || wK > 0.01) {
          const fx = -Math.sin(vyaw);
          const fz = -Math.cos(vyaw);
          for (const [arm, side, leg] of [[armL, -1, legL], [armR, 1, legR]]) {
            if (wP > wK) {
              _a.setFromMatrixPosition(arm.wr.matrixWorld);
              _a.y = gnd(_a.x, _a.z) + 0.05;
            } else {
              _a.setFromMatrixPosition(leg.kn.matrixWorld);
              _a.set(_a.x + fx * 0.06, _a.y + 0.085, _a.z + fz * 0.06);
            }
            const w = Math.max(wP, wK);
            _b.set(0.6 * side, -0.2, 1).transformDirection(chest.matrixWorld);
            _c.set(side, 0, 0.3).transformDirection(chest.matrixWorld);
            solveLimb(arm.sh, arm.el, 0.285, 0.3, _a, _b, 1, w, _c);
            holdArm(side, w);
            arm.sh.updateMatrixWorld(true);
            _f.set(fx, 0, fz);
            orientHand(arm.wr, side, _c.set(0, -1, 0), _f, w);
          }
        }
      }
      // out of breath: the hands rest on the thighs, just above the knees, elbows out
      windW = snap ? +windPose : windW + (+windPose - windW) * (1 - Math.exp(-dt * 6));
      if (windW > 0.01 && getUpT <= 0) {
        const fx = -Math.sin(vyaw);
        const fz = -Math.cos(vyaw);
        for (const [arm, side, leg] of [[armL, -1, legL], [armR, 1, legR]]) {
          // the front of the thigh, a hand's width above the knee: up the thigh, then out from it
          _a.setFromMatrixPosition(leg.kn.matrixWorld);
          _d.setFromMatrixPosition(leg.hp.matrixWorld).sub(_a).normalize(); // knee -> hip
          _e.set(fx, 1, fz);
          _e.addScaledVector(_d, -_e.dot(_d)).normalize(); // the thigh's front (or top, when squatting)
          _a.addScaledVector(_d, 0.1).addScaledVector(_e, 0.075);
          _b.set(0.6 * side, -0.2, 1).transformDirection(chest.matrixWorld);
          _c.set(side, 0, 0.3).transformDirection(chest.matrixWorld);
          solveLimb(arm.sh, arm.el, 0.285, 0.3, _a, _b, 1, windW, _c);
          holdArm(side, windW);
          arm.sh.updateMatrixWorld(true);
          _f.copy(_d).negate(); // palm on the thigh, fingers toward the knee
          orientHand(arm.wr, side, _c.copy(_e).negate(), _f, windW);
        }
      }
      // a hard landing: the right hand reaches down to the ground
      handW = handT > 0 ? Math.sin(Math.PI * Math.min(1, handT / HAND)) : 0;
      if (handW > 0.01) {
        // in front of the right foot, on whatever ground is there
        const fx = -Math.sin(vyaw);
        const fz = -Math.cos(vyaw);
        const hx = pos.x + fx * 0.5 + Math.cos(vyaw) * 0.2;
        const hz = pos.z + fz * 0.5 - Math.sin(vyaw) * 0.2;
        const gh = Math.max(pos.y - 0.4, Math.min(pos.y + 0.3, footing(world, hx, hz, pos.y + 0.05).h));
        handAt.set(hx, gh + 0.04, hz);
        _b.set(0.6, -0.2, 1).transformDirection(chest.matrixWorld);
        _a.set(1, 0, 0.3).transformDirection(chest.matrixWorld);
        solveLimb(armR.sh, armR.el, 0.285, 0.3, handAt, _b, 1, handW * 0.9, _a);
        holdArm(1, handW * 0.9);
        armR.sh.updateMatrixWorld(true);
        _f.set(-Math.sin(vyaw), 0, -Math.cos(vyaw));
        orientHand(armR.wr, 1, _a.set(0, -1, 0), _f, handW * 0.9); // palm flat on the ground
      }
      // arms never pass through the body (free arms turn out at the shoulder, held ones swing the elbow)
      shape.refresh();
      guardIn[0] = shape.guardArm(armL, armIK[0], -1);
      guardIn[1] = shape.guardArm(armR, armIK[1], 1);
      if (snap) limbLimit.reset();
      if (dt > 1e-5) limbLimit.apply(26 * dt);
      limitWrist(armL.wr.quaternion, -1); // (easing between two good wrist angles can stray a touch)
      limitWrist(armR.wr.quaternion, 1);
      // springy bits: the backpack and hair bun lag behind as the body speeds up and slows down
      if (snap) {
        chestMo.reset();
        headMo.reset();
      }
      const ca = chestMo.update(_cw.setFromMatrixPosition(chest.matrixWorld), vyaw, dt);
      const cl = (v, m) => Math.max(-m, Math.min(m, v));
      B.pack.rotation.x = packX.step(cl(-ca.z * 0.006, 0.25), dt);
      B.pack.rotation.z = packZ.step(cl(-ca.x * 0.006, 0.2), dt);
      B.pack.position.y = PACK_Y + packY.step(cl(-ca.y * 0.0011, 0.025), dt);
      const ha = headMo.update(_cw.setFromMatrixPosition(head.matrixWorld), vyaw, dt);
      B.bun.rotation.x = bunX.step(cl(ha.y * 0.004 - ha.z * 0.002, 0.3), dt);
      B.bun.rotation.z = bunZ.step(cl(-ha.x * 0.003, 0.3), dt);
      // scarf tails swing back as we speed up, out to the side in turns
      scarfTail.rotation.x += scarfX.step(cl(-ca.z * 0.012, 0.5), dt);
      scarfTail.rotation.z += scarfZ.step(cl(-ca.x * 0.012, 0.4), dt);
      lastState = p.state;
    },
    // where the camera looks (yaw, pitch) and something worth a glance nearby ({x, y, z} or null)
    look(yaw, pitch, at) {
      look.set = true;
      look.yaw = yaw;
      look.pitch = pitch;
      look.poi = at ? poi.set(at.x, at.y, at.z) : null;
    },
    // things that happen in the game: shard (all = the fifth), respawn, fidget (name)
    event(e) {
      if (e.type === 'shard') {
        cheerT = 1e-3;
        cheerAll = !!e.all;
      } else if (e.type === 'respawn') {
        getUpT = 1e-3;
        cheerT = 0;
      } else if (e.type === 'fidget' && FIDGETS[e.name]) {
        // (for tests / photos: do this fidget now)
        fidget = lastFidget = e.name;
        fidgetT = 0;
      }
    },
    // for tests: where the hands and feet are, and how much they're planted
    debug() {
      root.updateMatrixWorld(true);
      return {
        ik: [ikArms, ikLegs],
        wall: { n: wall.n.toArray(), W: wall.W.toArray(), kind: wall.kind, sMin: wall.sMin, sMax: wall.sMax },
        limbs: LIMBS.map((L) => {
          endPoint(L, _a);
          return { want: L.cur.toArray(), at: _a.toArray(), step: L.step, air: L.air };
        }),
      };
    },
  };
}
