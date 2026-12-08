// =============================================================
//  HERO FIGHT — the Dawnstaff in the hero's hands (and on their back)
// =============================================================
//  Every move is a short list of keyframes in the CHEST's space
//  (x right, y up, z back): where the right hand holds the staff (h),
//  which way the staff's head points (s), where the right elbow pokes
//  out to (pole), whether the left hand holds on too (two), plus how the
//  body twists / leans. The staff itself goes exactly along the keyframes;
//  the hands are put on it with IK (solveLimb + gripHand).
//  Used by hero.js:
//    plan(p, dt)   pick this frame's keyframe values (before the pose)
//    pose(T)       add the body's twist / lean / crouch to the pose targets
//    arms(p, dt)   after the body is placed: put the staff and the hands
// =============================================================

import { Vector3, Quaternion, Matrix4, Group, Mesh, IcosahedronGeometry, MeshStandardMaterial, Color } from 'three';
import { solveLimb, gripHand, orientHand } from './heroIK.js';
import { buildStaff, STAFF } from './staff.js';
import { footing } from '../core/player.js';

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

const BODY = ['twist', 'hipYaw', 'lean', 'chestX', 'bob', 'headX', 'headY', 'roll'];
const POLE = [0.75, -0.5, 0.45]; // right elbow: out, down, back

// the staff held like a walking staff: upright in the right hand, the forearm forward
const HOLD = { h: [0.28, -0.15, -0.29], s: [0.05, 0.97, -0.24] };
const HOLD_RUN = { h: [0.29, -0.12, -0.3], s: [0.06, 0.84, -0.54] }; // ...tipped forward when running
const WIDE = [1, -0.3, 0.1]; // elbows out to the sides (both hands in front of the chest)
const COCK = [0.85, -0.45, 0.1]; // cocked back over the shoulder: the elbow out (not back into the pack)
const REST_L = [-0.25, -0.34, -0.08]; // the left hand lets go of the staff: down to the side by here

const key = (t, h, s, o = {}) => ({ t, h, s, pole: o.pole || POLE, two: o.two || 0, ...o });
const holdKey = (t, o) => key(t, HOLD.h, HOLD.s, o);

// the moves (t = share of the move's duration)
const MOVES = {
  // forehand: cocked back over the right shoulder, sweeps across the front to the left
  swing0: [
    key(0, [0.32, 0.12, 0.08], [0.6, 0.28, 0.75], { twist: -0.5, hipYaw: -0.15, headY: 0.1, pole: COCK }),
    key(0.25, [0.42, 0.22, 0.1], [0.82, 0.3, 0.48], { twist: -0.72, hipYaw: -0.26, headY: 0.15, bob: 0.01, pole: COCK }),
    key(0.37, [0.14, 0.04, -0.47], [-0.12, 0.12, -0.99], { twist: 0.08, hipYaw: 0.05, lean: -0.18, bob: -0.04 }),
    key(0.53, [-0.17, 0.02, -0.38], [-0.96, 0.06, -0.27], { twist: 0.6, hipYaw: 0.25, lean: -0.12, bob: -0.05, pole: [0.5, -0.8, 0.2] }),
    key(0.76, [-0.14, -0.04, -0.33], [-0.74, 0.12, 0.66], { twist: 0.55, hipYaw: 0.2, lean: -0.06, pole: [0.5, -0.8, 0.2] }),
    holdKey(1),
  ],
  // backhand: from the left, rising across to the right
  swing1: [
    key(0, [-0.14, -0.04, -0.33], [-0.74, 0.12, 0.66], { twist: 0.55, hipYaw: 0.2, pole: [0.5, -0.8, 0.2] }),
    key(0.22, [-0.2, 0.04, -0.27], [-0.86, 0.16, 0.48], { twist: 0.72, hipYaw: 0.3, pole: [0.5, -0.8, 0.2], bob: 0.01 }),
    key(0.37, [0.1, 0.1, -0.5], [0.16, 0.26, -0.95], { twist: 0.0, lean: -0.16, bob: -0.04 }),
    key(0.55, [0.42, 0.2, -0.3], [0.95, 0.3, -0.08], { twist: -0.56, hipYaw: -0.25, lean: -0.1, bob: -0.03 }),
    key(0.78, [0.38, 0.24, -0.06], [0.62, 0.6, 0.5], { twist: -0.45, hipYaw: -0.18 }),
    holdKey(1),
  ],
  // overhead slam with both hands: up behind the head, down to the ground in front
  swing2: [
    key(0, [0.38, 0.24, -0.06], [0.62, 0.6, 0.5], { twist: -0.45, hipYaw: -0.18 }),
    key(0.3, [0.2, 0.56, 0.06], [0.1, 0.5, 0.86], { two: 1, chestX: 0.22, lean: 0.08, headX: 0.12, bob: 0.03, pole: [0.8, 0.1, 0.3] }),
    key(0.38, [0.18, 0.54, -0.1], [0.08, 0.92, 0.38], { two: 1, chestX: 0.15, lean: 0.04, headX: 0.1, bob: 0.02, pole: [0.8, 0.0, 0.3] }),
    key(0.47, [0.06, -0.12, -0.6], [0.0, -0.5, -0.86], { two: 1, lean: -0.32, chestX: -0.12, bob: -0.18, headX: 0.15, pole: WIDE }),
    key(0.72, [0.06, -0.1, -0.58], [0.0, -0.46, -0.89], { two: 1, lean: -0.28, chestX: -0.1, bob: -0.16, headX: 0.15, pole: WIDE }),
    holdKey(1),
  ],
  // light burst: plant the staff's foot in the ground
  burst: [
    key(0, [0.06, 0.08, -0.38], [0.0, 1, -0.04], { two: 1, bob: -0.06, lean: -0.04, pole: WIDE }),
    key(0.2, [0.06, -0.28, -0.45], [0.0, 1, -0.02], { two: 1, bob: -0.16, lean: -0.12, chestX: -0.08, headX: 0.1, pole: WIDE }),
    key(0.6, [0.06, -0.27, -0.45], [0.0, 1, -0.02], { two: 1, bob: -0.14, lean: -0.1, chestX: -0.06, headX: 0.08, pole: WIDE }),
    holdKey(1),
  ],
  // letting go of a seal: both hands bring the staff down first, then the left lets go
  lower: [
    key(0, [0.06, 0.08, -0.38], [0.0, 1, -0.04], { two: 1, bob: -0.06, lean: -0.04, pole: WIDE }),
    key(0.45, [0.1, -0.17, -0.5], [0.02, 1, -0.04], { two: 1, bob: -0.04, lean: -0.02, pole: WIDE }),
    holdKey(1),
  ],
};
// drawing / putting away: the right hand reaches over the shoulder and takes the shaft GRAB m up
// from its grip, the staff slides RAISE m up out of the straps, then swings round (bulging out
// past the shoulder, CURVE in chest space) into the hand - and the same backwards to put it away
const GRAB = 0.45;
const RAISE = 0.3;
const CURVE = [0.55, 0.25, 0.0];
const REACH_POLE = [0.8, 0.2, -0.2];
const DRAW = 0.2; // s
const SHEATHE = 0.8; // s
// holding a charge: upright in front of the face, both hands
const CHARGE = key(0, [0.06, 0.08, -0.38], [0.0, 1, -0.04], { two: 1, bob: -0.06, lean: -0.04, pole: WIDE });

// the left hand throws a stone (chest space; the right hand keeps the staff if it's out)
const AIM_L = { h: [-0.36, 0.32, 0.18], pole: [-0.7, -0.6, 0.2] };
// a gentle underhand lob (a berry for a shy fox)
const TOSS_L = [
  { t: 0, h: [-0.26, -0.32, 0.12] },
  { t: 0.38, h: [-0.14, -0.22, -0.4] },
  { t: 0.7, h: [-0.1, 0.0, -0.48] },
  { t: 1, h: [-0.22, -0.22, -0.24] },
];
const THROW_L = [
  { t: 0, h: [-0.36, 0.32, 0.18] },
  { t: 0.38, h: [-0.12, 0.3, -0.5] },
  { t: 0.7, h: [0.02, -0.1, -0.42] },
  { t: 1, h: [-0.3, -0.18, -0.22] },
];

// sample a keyframe list at k (0..1) into `o`
function sample(keys, k, o) {
  let i = 0;
  while (i < keys.length - 2 && k > keys[i + 1].t) i++;
  const a = keys[i];
  const b = keys[i + 1] || a;
  const u = b === a ? 0 : smooth(0, 1, (k - a.t) / (b.t - a.t));
  for (let j = 0; j < 3; j++) {
    o.h[j] = lerp(a.h[j], b.h[j], u);
    o.s[j] = lerp(a.s[j], b.s[j], u);
    o.pole[j] = lerp(a.pole[j], b.pole[j], u);
  }
  o.two = lerp(a.two, b.two, u);
  for (const c of BODY) o.body[c] = lerp(a[c] || 0, b[c] || 0, u);
  return o;
}
function copyKey(src, o) {
  for (let j = 0; j < 3; j++) {
    o.h[j] = src.h[j];
    o.s[j] = src.s[j];
    o.pole[j] = (src.pole || POLE)[j];
  }
  o.two = src.two || 0;
  for (const c of BODY) o.body[c] = src[c] || 0;
  return o;
}

export function createFight({ B, root, armL, armR, holdArm, world, shape }) {
  const guard = ['hips', 'torso', 'chest', 'pack', 'neck', 'head', 'hpL', 'hpR'].map((n) => shape.parts[n]).filter(Boolean);
  const _n = new Vector3();
  // push a hand target (a ball of radius r) out of the body
  function clear(pt, r) {
    for (let it = 0; it < 3; it++) {
      let d = 0;
      for (const s of guard) {
        const k = shape.depth(s, pt, r, _n);
        if (k > d) {
          d = k;
          pt.addScaledVector(_n, k);
        }
      }
      if (d < 0.002) break;
    }
  }
  const chest = B.chest;
  const staff = buildStaff();
  root.add(staff.group);
  staff.group.visible = false;
  // a stone in the left hand while aiming
  const stone = new Mesh(new IcosahedronGeometry(0.045, 0), new MeshStandardMaterial({ color: new Color('#8b8a84'), roughness: 0.9, flatShading: true }));
  stone.position.set(0.01, -0.09, -0.01);
  stone.scale.set(1, 0.8, 0.9);
  stone.visible = false;
  armL.wr.add(stone);
  const berry = new Mesh(new IcosahedronGeometry(0.03, 1), new MeshStandardMaterial({ color: new Color('#c2334a'), roughness: 0.45 }));
  berry.position.set(0.01, -0.09, -0.01);
  berry.visible = false;
  armL.wr.add(berry);

  // the staff on the back: diagonal across the backpack (pack bone space), head up over the right shoulder
  const back = new Matrix4().compose(
    new Vector3(0.02, -0.17, 0.185),
    new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(0.62, 0.78, 0.06).normalize()),
    new Vector3(1, 1, 1),
  );

  const want = { h: [0, 0, 0], s: [0, 1, 0], pole: [...POLE], two: 0, body: {} };
  const cur = { h: new Vector3(...HOLD.h), s: new Vector3(...HOLD.s), pole: new Vector3(...POLE), two: 0 };
  const body = {};
  for (const c of BODY) body[c] = 0;
  let inHand = 0; // 0 on the back .. 0.5 slid up out of the straps .. 1 in the hand
  let handW = 0; // how much the right hand holds the staff (IK weight)
  let leftW = 0; // the left hand's IK weight (on the staff, or letting go of it)
  let sheatheT = -1; // putting it away (s), -1 = not
  let lastAct = null;
  let throwL = 0; // left hand: aiming / throwing (IK weight)
  let useW = 0; // reaching down to pick something up
  let flash = 0; // the crystal flashes after a burst
  let hitT = -1;
  let hitSide = 1;
  let crouch = 0;
  let active = 0; // fighting: the body pose comes from the move
  let fresh = true;
  const lh = { h: [0, 0, 0] };

  const _m = new Matrix4();
  const _p = new Vector3();
  const _q = new Quaternion();
  const _q2 = new Quaternion();
  const _s = new Vector3();
  const _a = new Vector3();
  const _b = new Vector3();
  const _c = new Vector3();
  const _d = new Vector3();
  const _e = new Vector3();
  const Y = new Vector3(0, 1, 0);
  const grip = new Vector3(); // world: where the right hand holds the staff
  const dir = new Vector3(); // world: which way the staff points
  const tip = new Vector3();

  return {
    staff,
    get crouch() {
      return crouch;
    },
    // knees out when the move dips low (bob < 0)
    get knees() {
      return Math.min(1, Math.max(0, -body.bob * active * 5));
    },
    get busy() {
      return inHand > 0.02 || throwL > 0.02 || useW > 0.02 || sheatheT >= 0;
    },
    // the crystal (for the swing trail) and the staff's grip, world space
    tip(out) {
      return out.copy(tip);
    },
    reset() {
      fresh = true;
    },
    plan(p, dt, time) {
      const a = p.act;
      const C = p.staffOut || inHand > 0.02 || sheatheT >= 0;
      // crouch (sneaking)
      crouch += ((p.sneak && p.state === 'ground' ? 1 : 0) - crouch) * (1 - Math.exp(-dt * 8));
      // drawing / putting away the staff
      const wantOut = p.staff && (p.staffOut || (a && (a.kind === 'swing' || a.kind === 'charge' || a.kind === 'burst' || a.kind === 'channel' || a.kind === 'lower')));
      // (climbing, swimming, gliding...: the hands are busy, it's simply on the back)
      const free = p.state === 'ground' || p.state === 'air';
      if (!free) {
        sheatheT = -1;
        inHand = handW = 0;
      } else if (wantOut) {
        sheatheT = -1;
        // (the hand gets to the shaft first, then pulls it)
        handW = fresh ? 1 : Math.min(1, handW + dt / 0.06);
        inHand = fresh ? 1 : Math.min(1, inHand + (handW > 0.6 ? dt / DRAW : 0));
      } else if (inHand > 0 && sheatheT < 0) sheatheT = 0;
      if (sheatheT >= 0) {
        sheatheT += dt;
        const k = sheatheT / SHEATHE;
        inHand = Math.min(inHand, k < 0.5 ? 1 - 0.5 * smooth(0, 0.5, k) : 0.5 - 0.5 * smooth(0.5, 0.78, k));
        handW = k < 0.8 ? Math.min(1, handW + dt / 0.06) : Math.min(handW, 1 - smooth(0.8, 1, k));
        if (k >= 1) {
          sheatheT = -1;
          inHand = handW = 0;
        }
      }
      // which keyframes
      if (a && a.kind === 'swing' && sheatheT < 0) sample(MOVES['swing' + a.n], a.t / a.dur, want);
      else if (a && a.kind === 'burst') sample(MOVES.burst, a.t / a.dur, want);
      else if (a && a.kind === 'lower') sample(MOVES.lower, a.t / a.dur, want);
      else if (a && (a.kind === 'charge' || a.kind === 'channel')) {
        // (unbinding a seal: the same two-handed pose, the staff pointed at it)
        copyKey(CHARGE, want);
        const lv = Math.min(1, a.t / 1.2);
        want.h[0] += Math.sin(time * 47) * 0.004 * lv; // the power makes the hands tremble
        want.h[1] += Math.sin(time * 39 + 1) * 0.004 * lv;
        want.body.bob -= 0.04 * lv;
      } else {
        const run = Math.min(1, Math.max(0, (Math.hypot(p.vel.x, p.vel.z) - 3) / 3));
        for (let j = 0; j < 3; j++) {
          want.h[j] = lerp(HOLD.h[j], HOLD_RUN.h[j], run);
          want.s[j] = lerp(HOLD.s[j], HOLD_RUN.s[j], run);
          want.pole[j] = POLE[j];
        }
        want.two = 0;
        for (const c of BODY) want.body[c] = 0;
      }
      const moving = a && (a.kind === 'swing' || a.kind === 'burst' || a.kind === 'charge' || a.kind === 'channel' || a.kind === 'lower');
      active += ((moving ? 1 : 0) - active) * (1 - Math.exp(-dt * 20));
      // ease toward the keyframes (fast: swings are quick, but nothing teleports)
      const k = fresh ? 1 : 1 - Math.exp(-dt * 32);
      cur.h.lerp(_a.fromArray(want.h), k);
      cur.s.lerp(_a.fromArray(want.s), k).normalize();
      cur.pole.lerp(_a.fromArray(want.pole), k);
      cur.two += (want.two - cur.two) * (1 - Math.exp(-dt * 24));
      for (const c of BODY) body[c] += (want.body[c] - body[c]) * (fresh ? 1 : 1 - Math.exp(-dt * 30));
      // the left hand: aiming / throwing a stone
      const throwing = a && (a.kind === 'aim' || a.kind === 'throw');
      throwL += ((throwing ? 1 : 0) - throwL) * (1 - Math.exp(-dt * (throwing ? 18 : 8)));
      if (a && a.kind === 'throw') {
        const tk = a.t / a.dur;
        const K = a.berry ? TOSS_L : THROW_L;
        let i = 0;
        while (i < K.length - 2 && tk > K[i + 1].t) i++;
        const u = smooth(0, 1, (tk - K[i].t) / (K[i + 1].t - K[i].t));
        for (let j = 0; j < 3; j++) lh.h[j] = lerp(K[i].h[j], K[i + 1].h[j], u);
      } else for (let j = 0; j < 3; j++) lh.h[j] = AIM_L.h[j];
      stone.visible = !!(a && (a.kind === 'aim' || (a.kind === 'throw' && !a.thrown && !a.berry)));
      berry.visible = !!(a && a.kind === 'throw' && a.berry && !a.thrown);
      // reaching down to pick something up
      useW += ((a && a.kind === 'use' ? Math.sin(Math.PI * Math.min(1, a.t / a.dur)) : 0) - useW) * (1 - Math.exp(-dt * 20));
      // flinching
      if (a && a.kind === 'hit' && a !== lastAct) {
        hitT = 0;
        hitSide = Math.random() < 0.5 ? -1 : 1;
      }
      if (hitT >= 0) hitT = hitT + dt < 0.45 ? hitT + dt : -1;
      if (a && a.kind === 'burst' && a !== lastAct) flash = 1;
      flash = Math.max(0, flash - dt * 3);
      lastAct = a;
      staff.glow(a && (a.kind === 'charge' || a.kind === 'channel') ? Math.min(1, a.t / 1.2) : 0, time, flash);
      void C;
    },

    // body pose targets (ground state): the move's twist / lean, crouching, flinching
    pose(T, p) {
      const w = active;
      if (w > 0.002) for (const c of BODY) T[c] += body[c] * w;
      if (crouch > 0.002) {
        const c = crouch;
        T.lean -= 0.28 * c;
        T.chestX -= 0.08 * c;
        T.headX += 0.3 * c; // eyes ahead, not on the ground
        T.lax += 0.25 * c;
        T.rax += 0.25 * c;
        T.le -= 0.55 * c;
        T.re -= 0.55 * c;
        T.laz += 0.12 * c;
        T.raz -= 0.12 * c;
        T.lf = T.rf = lerp(T.lf, 0.7, c);
      }
      if (hitT >= 0) {
        const e = smooth(0, 0.06, hitT) * (1 - smooth(0.12, 0.45, hitT));
        T.chestX += 0.32 * e;
        T.headX += 0.3 * e;
        T.lean += 0.14 * e;
        T.bob -= 0.06 * e;
        T.twist += 0.22 * hitSide * e;
        T.lax += 0.5 * e;
        T.laz += 0.3 * e;
        T.le -= 0.6 * e;
      }
      if (throwL > 0.01) {
        // aiming: turned side-on, the throwing shoulder back
        const a = p.act;
        const tk = a && a.kind === 'throw' ? a.t / a.dur : 0;
        const tw = (a && a.kind === 'throw' ? lerp(0.45, -0.3, smooth(0.15, 0.6, tk)) : 0.45) * (a && a.berry ? 0.35 : 1);
        T.twist += tw * throwL;
        T.hipYaw += tw * 0.4 * throwL;
        T.lean -= (a && a.kind === 'throw' ? 0.12 * smooth(0.2, 0.6, tk) : 0) * throwL;
      }
      if (useW > 0.01) {
        // (down low for a fox: feeding, petting)
        const low = p.act && (p.act.feed || p.act.pet) ? 0.14 : 0;
        T.bob -= (0.32 + low) * useW;
        T.lean -= 0.45 * useW;
        T.chestX -= 0.2 * useW;
        T.headX -= 0.2 * useW;
      }
      return w;
    },

    // after the body is posed and placed: the staff, then the hands on it
    arms(p, dt, pos, vyaw) {
      root.updateMatrixWorld(true);
      // where the staff wants to be in the hand (world)
      chest.updateMatrixWorld(true);
      _p.copy(cur.h).applyMatrix4(chest.matrixWorld);
      _s.copy(cur.s).transformDirection(chest.matrixWorld);
      _q.setFromUnitVectors(Y, _s);
      // ...and on the back
      _m.multiplyMatrices(B.pack.matrixWorld, back);
      _m.decompose(_a, _q2, _b);
      const u = inHand;
      shape.refresh();
      clear(_p, 0.065); // (never into the body)
      dir.copy(Y).applyQuaternion(_q2); // (the way it points on the back)
      let o = 0; // where along the shaft the right hand is (from the grip)
      if (u >= 0.999) {
        grip.copy(_p);
        _q2.copy(_q);
      } else if (u > 0.5) {
        // swinging round between the raised spot and the hand
        const v = smooth(0, 1, (u - 0.5) / 0.5);
        _b.copy(dir).multiplyScalar(RAISE).add(_a); // raised out of the straps
        _c.fromArray(CURVE).applyMatrix4(chest.matrixWorld);
        grip.copy(_b).multiplyScalar((1 - v) * (1 - v)).addScaledVector(_c, 2 * v * (1 - v)).addScaledVector(_p, v * v);
        _q2.slerp(_q, v);
        o = (GRAB - RAISE) * (1 - v);
      } else {
        // sliding up / down along itself in the straps (the hand stays put on the shaft)
        const v = u / 0.5;
        grip.copy(dir).multiplyScalar(RAISE * v).add(_a);
        o = GRAB - RAISE * v;
      }
      dir.copy(Y).applyQuaternion(_q2);
      // into the root's frame
      staff.group.visible = p.staff;
      staff.group.position.copy(grip);
      root.worldToLocal(staff.group.position);
      root.getWorldQuaternion(_q);
      staff.group.quaternion.copy(_q.invert().multiply(_q2));
      tip.copy(dir).multiplyScalar(STAFF.tip).add(grip);
      if (!p.staff) {
        fresh = false;
        return;
      }
      // right hand on the grip (or further up the shaft, over the shoulder, while drawing / putting away)
      if (handW > 0.002) {
        _p.copy(dir).multiplyScalar(o).add(grip);
        if (o > 0) clear(_p, 0.06);
        _c.copy(cur.pole).lerp(_e.fromArray(REACH_POLE), Math.min(1, o / (GRAB - RAISE))).transformDirection(chest.matrixWorld);
        _d.set(1, 0, 0).transformDirection(chest.matrixWorld);
        solveLimb(armR.sh, armR.el, 0.285, 0.31, _p, _c, 1, handW, _d);
        holdArm(1, handW);
        armR.sh.updateMatrixWorld(true);
        _e.setFromMatrixPosition(armR.wr.matrixWorld).sub(_b.setFromMatrixPosition(armR.el.matrixWorld)); // the forearm
        gripHand(armR.wr, 1, dir, _e, handW);
      }
      // left hand further down the staff (two-handed moves)
      // (letting go, it drops to the side first: straight back to the arm's own pose would cut through the hips)
      const two = cur.two * handW * smooth(0.75, 1, inHand); // (not while it's still coming off the back)
      leftW = Math.max(two, leftW - dt * 5);
      if (leftW > 0.002) {
        _a.copy(dir).multiplyScalar(STAFF.second).add(grip);
        if (two < leftW) {
          _a.lerp(_b.fromArray(REST_L).applyMatrix4(chest.matrixWorld), 1 - two / leftW);
          clear(_a, 0.06);
        }
        _c.set(-cur.pole.x, cur.pole.y, cur.pole.z).transformDirection(chest.matrixWorld); // (the right elbow's pole, mirrored)
        _d.set(-1, 0, 0).transformDirection(chest.matrixWorld);
        solveLimb(armL.sh, armL.el, 0.285, 0.31, _a, _c, 1, leftW, _d);
        holdArm(-1, leftW);
        armL.sh.updateMatrixWorld(true);
        _e.setFromMatrixPosition(armL.wr.matrixWorld).sub(_b.setFromMatrixPosition(armL.el.matrixWorld));
        if (two > 0.002) gripHand(armL.wr, -1, dir, _e, two);
      }
      // left hand: aiming / throwing a stone
      if (throwL > 0.002) {
        _a.fromArray(lh.h).applyMatrix4(chest.matrixWorld);
        clear(_a, 0.06);
        _c.fromArray(AIM_L.pole).transformDirection(chest.matrixWorld);
        _d.set(-1, 0, 0).transformDirection(chest.matrixWorld);
        solveLimb(armL.sh, armL.el, 0.285, 0.3, _a, _c, 1, throwL, _d);
        holdArm(-1, throwL);
        armL.sh.updateMatrixWorld(true);
        _b.set(-Math.sin(vyaw), 0.3, -Math.cos(vyaw)); // palm forward-ish, fingers up
        orientHand(armL.wr, -1, _b, Y, throwL * 0.8);
      }
      // reaching down: the free hand to the ground in front
      if (useW > 0.01) {
        const fx = -Math.sin(vyaw);
        const fz = -Math.cos(vyaw);
        const side = handW > 0.5 ? -1 : 1;
        const arm = side < 0 ? armL : armR;
        const ua = p.act && p.act.kind === 'use' ? p.act : null;
        if (ua && ua.at) {
          // a hand to a point: a bush's berries, a fox's back
          _a.set(ua.at.x, ua.at.y, ua.at.z);
          arm.sh.getWorldPosition(_b);
          const dl = _a.distanceTo(_b);
          if (dl > 0.57) _a.sub(_b).multiplyScalar(0.57 / dl).add(_b);
        } else if (ua && ua.feed) {
          // held out low in front, palm up (a berry for the fox)
          _a.set(pos.x + fx * 0.46 + Math.cos(vyaw) * 0.1 * side, pos.y + 0.36, pos.z + fz * 0.46 - Math.sin(vyaw) * 0.1 * side);
        } else {
          const hx = pos.x + fx * 0.42 + Math.cos(vyaw) * 0.14 * side;
          const hz = pos.z + fz * 0.42 - Math.sin(vyaw) * 0.14 * side;
          const gh = Math.max(pos.y - 0.4, Math.min(pos.y + 0.3, footing(world, hx, hz, pos.y + 0.05).h));
          _a.set(hx, gh + 0.06, hz);
        }
        _c.set(0.6 * side, -0.2, 1).transformDirection(chest.matrixWorld);
        _d.set(side, 0, 0.3).transformDirection(chest.matrixWorld);
        solveLimb(arm.sh, arm.el, 0.285, 0.3, _a, _c, 1, useW, _d);
        holdArm(side, useW);
        arm.sh.updateMatrixWorld(true);
        orientHand(arm.wr, side, _b.set(0, ua && ua.feed ? 1 : -1, 0), _e.set(fx, 0, fz), useW);
      }
      fresh = false;
    },
  };
}
