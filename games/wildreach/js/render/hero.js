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
import { solveLimb, levelFoot, makeLimiter, orientHand } from './heroIK.js';
import { Spring, Motion, makeBlink, makeBreath, rng } from './heroAnim.js';
import { createGait } from './heroGait.js';

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
const ROLL = 0.6; // forward roll length (s)
const HAND = 0.5; // hand-down landing length (s)

const FACE_OFF = TUNING.radius + 0.01; // body centre distance from a block's face while climbing (as in player.js)

// world: the solid things the feet can stand on (blocks, rocks, logs…)
export function createHero(world) {
  const root = new Group();
  root.name = 'hero';
  const { mesh, B } = buildBody();
  root.add(mesh);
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
  // flat = how much the feet lie flat on the ground, chestX = upper-back hunch (+ forward)
  // hipYaw = pelvis twist, shift = hips sideways over the planted foot
  // headY = look left (+) / right, legZ = both legs swing sideways (dangling)
  const names = ['bob', 'lean', 'roll', 'twist', 'lx', 'rx', 'lk', 'rk', 'lax', 'rax', 'laz', 'raz', 'le', 're', 'headX', 'glide', 'scarf',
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
    { arm: false, side: -1, pair: 1, s: -0.19, v: 0.36, bone: legL },
    { arm: false, side: 1, pair: 0, s: 0.19, v: 0.22, bone: legR },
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
  }
  let ikArms = 0; // how much the planted-hands pose wins over the normal one
  let ikGlide = 0; // hands on the glider bar
  let wpLip = false; // (set by wallPoint)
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
        L.pole.set(0, 0, 0).addScaledVector(r, L.side * 0.6).addScaledVector(n, -0.3).addScaledVector(u, 0.35);
        L.alt.set(0, 0, 0).addScaledVector(n, -1).addScaledVector(u, 0.4);
      }
    }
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
      L.air = wallPoint(L.s + ds * LEAD, L.v + dv * LEAD, L.arm, _a);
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
    if (ikArms > 0.002) for (const L of LIMBS) if (L.arm) solveLimb(L.bone.sh, L.bone.el, 0.285, 0.3, L.cur, L.pole, 1, ikArms, L.alt);
    if (ikLegs > 0.002) for (const L of LIMBS) if (!L.arm) solveLimb(L.bone.hp, L.bone.kn, 0.445, 0.44, L.cur, L.pole, -1, ikLegs, L.alt);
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
        _a.set(L.side * 0.2, -0.035, 0.015).applyMatrix4(glider.matrixWorld);
        _b.set(L.side, -0.35, 0.55).transformDirection(root.matrixWorld); // elbows out and back
        _c.set(L.side, 0, 0).transformDirection(root.matrixWorld);
        solveLimb(L.bone.sh, L.bone.el, 0.285, 0.3, _a, _b, 1, gk, _c);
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
      T.chestX = 0.55 * tuck;
      T.headX = 0.6 * tuck;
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
      const armA = (0.3 + 0.42 * run + 0.22 * g.fast) * amp;
      T.lax = -armA * c;
      T.rax = armA * c;
      const elbow = 0.22 + (1.0 * run + 0.2 * g.fast) * amp;
      T.le = -elbow - 0.35 * Math.max(0, -c) * run * amp; // running: the forward arm bends more
      T.re = -elbow - 0.35 * Math.max(0, c) * run * amp;
      T.laz = 0.1 + 0.06 * run;
      T.raz = -0.1 - 0.06 * run;
      // hips twist toward the forward leg, drop on the stepping side and shift over the planted
      // foot; the shoulders twist the other way
      T.hipYaw = -(0.12 + 0.08 * run) * amp * c;
      T.twist = -T.hipYaw * 1.7;
      T.roll = (0.06 - 0.025 * run) * (g.liftL - g.liftR);
      T.shift = (0.022 - 0.014 * run) * (g.liftL - g.liftR);
      T.bob = g.hipY - 0.93 + g.bob;
      // lean into speed, into speeding up (back when braking), into turns, and up hills
      const cl = (v, m) => Math.max(-m, Math.min(m, v));
      T.lean = -(0.03 + 0.1 * run + 0.13 * g.fast) * amp - cl(acc.z * 0.012, 0.3) - slope * 0.35;
      T.roll += cl(-acc.x * 0.016, 0.28);
      T.chestX = 0.04 * run * amp;
      T.scarf = Math.min(1.2, sp / 6);
      // the normal-pose legs (only seen while the planted legs blend in / out)
      T.lx = 0.55 * g.fL;
      T.rx = 0.55 * g.fR;
      T.lk = 0.2 + 0.9 * g.liftL;
      T.rk = 0.2 + 0.9 * g.liftR;
      T.lf = T.rf = 0.45 + 0.35 * run * amp; // loose fists when running
      // breathing when standing still
      T.headX = 0.03 * Math.sin(time * 1.7) * (1 - amp);
      rate = 30;
      if (g.mode === 'slide') {
        // surfing down a too-steep slope: crouched, turned side-on, arms out for balance
        T.bob = -0.2;
        T.hipYaw = 0.5;
        T.twist = -0.3;
        T.lean = 0.12;
        T.chestX = 0.15;
        T.laz = 1.05;
        T.raz = -0.95;
        T.lax = 0.35;
        T.rax = -0.25;
        T.le = T.re = -0.35;
        T.lf = T.rf = 0.2;
        T.scarf = 1;
      } else if (p.winded && amp < 0.3) {
        // out of breath: bent over, hands on the knees
        T.lean -= 0.5;
        T.chestX += 0.22;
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
        T.chestX += land * 0.15;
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
        T.chestX += 0.45 * k;
        T.bob -= 0.5 * k;
        T.laz += 0.5 * k;
        T.lax -= 0.3 * k;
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
      T.roll = Math.max(-0.5, Math.min(0.5, -turn * 0.28));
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
      // hips parallel to the wall, a hand's width out from it
      _a.copy(wall.W).addScaledVector(wall.u, 0.93);
      if (wall.kind === 'terrain') onRock(_a, n);
      _a.addScaledVector(n, 0.25);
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
      pitch = -1.45;
      off.y = 0.12;
      T.lax = T.rax = -0.3;
      T.laz = 0.9;
      T.raz = -0.9;
      T.lk = T.rk = 0.2;
      T.lf = T.rf = 0.6;
      T.flat = 0;
      T.lt = T.rt = -0.3;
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
    hips.rotation.set(J.lean + J.pitch + rollPitch, J.hipYaw, J.roll);
    // the spine bends in two places: the twist is shared, the chest hunches and breathes
    torso.rotation.set(0, J.twist * 0.5, 0);
    chest.rotation.set(J.chestX - br.b * 0.022, J.twist * 0.5, 0);
    legL.hp.rotation.set(J.lx, 0, J.legZ);
    legR.hp.rotation.set(J.rx, 0, J.legZ);
    legL.kn.rotation.x = -J.lk; // knees bend backwards
    legR.kn.rotation.x = -J.rk;
    // positive laz / raz = arm swings OUT, away from the body
    armL.sh.rotation.set(J.lax, 0, -J.laz);
    armR.sh.rotation.set(J.rax, 0, J.raz);
    armL.el.rotation.x = -J.le; // elbows bend forwards
    armR.el.rotation.x = -J.re;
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
    neck.rotation.x = -br.b * 0.012;
    // blink (eyes squash up into the lash line), mouth drops open when puffing
    B.lids.scale.set(1, Math.max(0.06, 1 - shut * 0.94), 1 - shut * 0.4);
    const open = Math.max(0, br.pant * (0.55 + 0.45 * br.b));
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
    gait,
    // we were moved (teleport / respawn): don't ease from the old spot
    reset() {
      fresh = true;
    },
    // pos = smoothed position to draw at (physics position + its easing offset)
    update(p, pos, dt) {
      time += dt;
      phys.set(pos.x - p.smooth.x, pos.y - p.smooth.y, pos.z - p.smooth.z);
      const snap = fresh || last.distanceToSquared(pos) > 9; // teleported
      last.set(pos.x, pos.y, pos.z);
      fresh = false;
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
      if (rollT > 0) rollT = p.state === 'ground' && rollT + dt < ROLL ? rollT + dt : 0;
      if (handT > 0) handT = p.state === 'ground' && handT + dt < HAND ? handT + dt : 0;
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
      gait.plan(p, phys, vyaw, dt, snap, p.state === 'ground' && rollT <= 0, lastState !== 'ground', wade);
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
      // eyes, breath
      shut = blink(dt, p.state === 'down');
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
        const d = Math.atan2(Math.sin(p.yaw - vyaw), Math.cos(p.yaw - vyaw));
        vyaw += d * (1 - Math.exp(-dt * (p.state === 'climb' ? 14 : 20)));
      }
      root.position.set(pos.x + offE.x, pos.y + offE.y, pos.z + offE.z);
      if (p.state === 'swim') root.position.y = Math.max(root.position.y, SEA - 1.1 + offE.y);
      root.rotation.y = vyaw;
      root.updateMatrixWorld(true);
      limbs(p, dt, snap);
      // feet: lie flat on the ground (or point / flex in the air, on walls, swimming)...
      levelFoot(legL.hp, legL.kn, legL.ft, UP, J.flat, J.lt);
      levelFoot(legR.hp, legR.kn, legR.ft, UP, J.flat, J.rt);
      // ...and on the ground, bend the legs to the planted feet
      gait.solve(hips, dt, snap);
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
        armR.sh.updateMatrixWorld(true);
        _f.set(-Math.sin(vyaw), 0, -Math.cos(vyaw));
        orientHand(armR.wr, 1, _a.set(0, -1, 0), _f, handW * 0.9); // palm flat on the ground
      }
      if (snap) limbLimit.reset();
      if (dt > 1e-5) limbLimit.apply(26 * dt);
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
      lastState = p.state;
    },
    // for tests: where the hands and feet are, and how much they're planted
    debug() {
      root.updateMatrixWorld(true);
      return {
        ik: [ikArms, ikLegs],
        limbs: LIMBS.map((L) => {
          endPoint(L, _a);
          return { want: L.cur.toArray(), at: _a.toArray(), step: L.step, air: L.air };
        }),
      };
    },
  };
}
