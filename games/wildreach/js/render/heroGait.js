// =============================================================
//  HERO GAIT — walking and running with feet that really plant
// =============================================================
//  Each foot is either DOWN (stuck to one spot on the ground, so it
//  never skates) or STEPPING (flying in an arc to where it will land
//  next). A gait "phase" says when each foot lifts: slow walks keep a
//  foot down most of the time, runs have a moment with both feet in
//  the air. Feet roll heel → flat → toe, the hips dip so the legs can
//  reach, and standing still the feet shuffle to keep up when you
//  turn on the spot. Legs are then bent to the feet with IK.
// =============================================================

import { Vector3, Quaternion } from 'three';
import { groundNormal } from '../core/terrain.js';
import { footing } from '../core/player.js';
import { solveLimb, flatAnkle, FLAT } from './heroIK.js';

const THIGH = 0.445; // hip -> knee
const SHIN = 0.41; // knee -> ankle
const REACH = (THIGH + SHIN) * 0.985;
const ANKLE = 0.075; // ankle height above the sole
const HEEL = 0.07; // sole behind the ankle
const DORSI = 0.8; // how far the ankle bends toes-up before the heel has to lift
const TOE = 0.165; // sole in front of the ankle
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

// how we move at speed v (m/s)
export function gaitShape(v, o = {}) {
  o.run = smooth(2.6, 4.4, v); // 0 walk .. 1 run (both feet leave the ground)
  o.fast = smooth(5.6, 8.4, v); // sprint
  o.S = Math.min(4, Math.max(0.8, 0.7 + 0.36 * v)); // stride (two steps), m
  o.duty = lerp(lerp(0.62, 0.36, smooth(1.4, 4.4, v)), 0.27, o.fast); // share of a stride each foot is down
  o.lift = lerp(0.06 + 0.03 * smooth(0.5, 2, v), 0.2, o.run) + 0.1 * o.fast; // how high a stepping foot swings
  o.toesUp = lerp(0.3, 0.1, o.run); // heel strike
  o.heelOff = lerp(0.45, 0.8, o.run); // toe-off
  o.width = lerp(0.105, 0.06, o.run); // feet either side of the middle line
  o.hipY = lerp(0.915, 0.885, o.run) - 0.025 * o.fast; // hips height (knees bend more when running)
  return o;
}

export function createGait(world, B) {
  const UP = new Vector3(0, 1, 0);
  const G = gaitShape(0);
  const feet = [-1, 1].map((side) => ({
    side,
    hp: side < 0 ? B.hpL : B.hpR,
    kn: side < 0 ? B.knL : B.knR,
    ft: side < 0 ? B.ftL : B.ftR,
    down: true, // planted
    P: new Vector3(), // where it's planted: the ground under the ankle when the foot is flat
    N: new Vector3(0, 1, 0), // ground normal there
    yaw: 0, // which way the planted foot points
    theta: 0, // heel-toe roll: + toes up (rolling on the heel), - heel up (on the toe)
    s: 0, // step progress 0..1
    dur: 0.26, // step length in time (idle steps)
    from: new Vector3(), // ankle where the step started
    fromTheta: 0,
    T: new Vector3(), // where it will land
    TN: new Vector3(0, 1, 0),
    A: new Vector3(), // the ankle target this frame
    downT: 0, // how long it's been down
    lift: 0, // 0..1 arc of the step (for the hips / arms)
    ankle0: 0, // the ankle's bend when it lifted off
    Ts: new Vector3(), // the landing spot, smoothed (a sudden stop or turn moves it gently)
    q: [new Quaternion(), new Quaternion(), new Quaternion()], // hip, knee, ankle last frame
  }));
  let limitOk = false; // have last frame's leg rotations to compare with
  const _q = new Quaternion();
  const vs = new Vector3(0, 0, -1); // the way we're heading, smoothed (so sharp turns don't jerk the stepping foot)
  const out = { phi: 0, amp: 0, run: 0, fast: 0, bob: 0, liftL: 0, liftR: 0, fL: 0, fR: 0, mode: 'idle', drop: 0, hipY: 0.915 };
  let mode = 'idle';
  let w = 0; // how much the legs follow the planted feet (0 = the normal pose)
  let drop = 0; // hips lowered so both feet can be reached
  let lastStep = 0;
  let time = 0;
  const fwd = new Vector3();
  const right = new Vector3();
  const vh = new Vector3();
  const _a = new Vector3();
  const _c = new Vector3();
  const _b = new Vector3();
  const _n = { x: 0, y: 1, z: 0 };
  let yawNow = 0;
  let feetY = 0;

  // what's under (x, z): sets out.y and the normal
  function ground(x, z, outP, outN) {
    const s = footing(world, x, z, feetY + 0.05);
    const h = Math.max(feetY - 0.45, Math.min(feetY + 0.45, s.h));
    outP.set(x, h, z);
    if (!s.box && !s.prop) {
      groundNormal(x, z, _n);
      outN.set(_n.x, _n.y, _n.z);
    } else outN.copy(UP);
    return outP;
  }

  // the ankle for a foot planted at P (normal N, pointing yaw) rolled by theta
  function ankleAt(P, N, yaw, theta, o) {
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const d = fx * N.x + fz * N.z; // forward along the slope
    let sx = fx - N.x * d;
    let sy = -N.y * d;
    let sz = fz - N.z * d;
    const l = Math.hypot(sx, sy, sz) || 1;
    sx /= l;
    sy /= l;
    sz /= l;
    const pf = theta >= 0 ? -HEEL : TOE; // pivot: heel or toe
    const vf = -pf;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const f2 = pf + vf * c - ANKLE * s;
    const u2 = vf * s + ANKLE * c;
    return o.set(P.x + sx * f2 + N.x * u2, P.y + sy * f2 + N.y * u2, P.z + sz * f2 + N.z * u2);
  }

  // where a foot should stand when we're standing still
  function idleSpot(f, phys, o, on) {
    const x = phys.x + right.x * f.side * 0.105 + fwd.x * (f.side < 0 ? 0.035 : -0.03);
    const z = phys.z + right.z * f.side * 0.105 + fwd.z * (f.side < 0 ? 0.035 : -0.03);
    return ground(x, z, o, on);
  }

  function land(f, yaw) {
    f.down = true;
    f.P.copy(f.T);
    f.N.copy(f.TN);
    f.yaw = yaw;
    f.downT = 0;
    f.s = 0;
    f.lift = 0;
  }
  function liftOff(f, dur) {
    f.down = false;
    f.from.copy(f.A);
    f.fromTheta = f.theta;
    f.ankle0 = f.ft.rotation.x;
    f.s = 0;
    f.dur = dur;
    f.fresh = true;
    lastStep = time;
  }

  // put both feet where the legs are right now (landing, finishing a climb, teleports)
  function plantHere(phys, vyaw, snap) {
    for (const f of feet) {
      if (snap) idleSpot(f, phys, f.T, f.TN);
      else {
        _a.set(0, 0, 0).applyMatrix4(f.ft.matrixWorld);
        ground(_a.x, _a.z, f.T, f.TN);
      }
      land(f, vyaw + f.side * 0.08);
      f.theta = 0;
      ankleAt(f.P, f.N, f.yaw, 0, f.A);
    }
  }

  return {
    out,
    feet,
    get weight() {
      return w;
    },
    // work out where the feet go this frame. `on` = standing on the ground (gait active)
    // `fresh` = just landed / arrived on the ground; `wade` = 0..1 how deep in water (high steps)
    plan(p, phys, vyaw, dt, snap, on, fresh, wade = 0) {
      time += dt;
      feetY = phys.y;
      yawNow = vyaw;
      fwd.set(-Math.sin(vyaw), 0, -Math.cos(vyaw));
      right.set(Math.cos(vyaw), 0, -Math.sin(vyaw));
      const sp = Math.hypot(p.vel.x, p.vel.z);
      gaitShape(sp, G);
      G.lift += 0.16 * wade;
      // blend the planted legs in / out
      const wasOff = w < 0.02;
      w = snap ? (on ? 1 : 0) : Math.max(0, Math.min(1, w + (on ? 20 : -10) * dt));
      if (on && fresh) w = Math.max(w, 0.6); // just landed: the feet take the weight at once
      if (!on) {
        out.amp = 0;
        out.liftL = out.liftR = 0;
        return out;
      }
      if (snap || fresh || wasOff) {
        plantHere(phys, vyaw, snap);
        // pick up the stride where the feet are: the front foot has just landed
        if (sp > 0.5) {
          const ahead = (f) => (f.A.x - phys.x) * p.vel.x + (f.A.z - phys.z) * p.vel.z;
          const front = ahead(feet[0]) > ahead(feet[1]) ? feet[0] : feet[1];
          out.phi = (1.04 - (front.side < 0 ? 0 : 0.5)) % 1;
          mode = 'gait';
        }
      }
      // a foot hopelessly far away (we were moved): put it back under us
      for (const f of feet) {
        if (Math.hypot(f.A.x - phys.x, f.A.z - phys.z) > 1.6 || Math.abs(f.A.y - phys.y) > 1.2) {
          idleSpot(f, phys, f.T, f.TN);
          land(f, vyaw + f.side * 0.08);
          f.theta = 0;
          ankleAt(f.P, f.N, f.yaw, 0, f.A);
        }
      }
      if (sp > 0.05) vh.set(p.vel.x / sp, 0, p.vel.z / sp);
      else vh.copy(fwd);
      if (snap) vs.copy(vh);
      else vs.lerp(vh, 1 - Math.exp(-dt * 9)).normalize();
      // walking or standing?
      const was = mode;
      if (p.sliding) mode = 'slide';
      else if (mode !== 'gait' && sp > 0.5) mode = 'gait';
      else if (mode !== 'idle' && sp < 0.3) mode = 'idle';
      if (mode === 'gait' && was !== 'gait') {
        // start with the foot that's further behind
        let back = feet[0];
        let worst = Infinity;
        for (const f of feet) {
          const ahead = (f.A.x - phys.x) * vh.x + (f.A.z - phys.z) * vh.z;
          if (ahead < worst) {
            worst = ahead;
            back = f;
          }
        }
        out.phi = (G.duty - (back.side < 0 ? 0 : 0.5) + 1) % 1;
      }
      if (mode !== was) {
        for (const f of feet) {
          if (f.down) continue;
          f.from.copy(f.A);
          f.fromTheta = f.theta;
          f.ankle0 = f.ft.rotation.x;
          f.s = 0;
          f.dur = 0.2;
        }
      }
      out.mode = mode;
      out.run = G.run;
      out.fast = G.fast;
      out.amp = mode === 'gait' ? smooth(0.3, 1.4, sp) : 0;
      const T = G.S / Math.max(sp, 0.3); // seconds per stride
      if (mode === 'gait') out.phi = (out.phi + (sp * dt) / G.S) % 1;
      const D = G.duty * G.S; // how far the body goes while a foot is down

      for (const f of feet) {
        const q = (out.phi + (f.side < 0 ? 0 : 0.5)) % 1;
        if (mode === 'slide') {
          // surf stance: one foot ahead, one behind, riding along with the body
          const a = f.side < 0 ? 0.28 : -0.22;
          ground(phys.x + vh.x * a + right.x * f.side * 0.17, phys.z + vh.z * a + right.z * f.side * 0.17, f.P, f.N);
          f.down = true;
          f.yaw = vyaw + f.side * 0.5;
          f.theta *= Math.exp(-dt * 10);
        } else if (f.down) {
          f.downT += dt;
          if (mode === 'gait') {
            if (q >= G.duty) liftOff(f, (1 - G.duty) * T);
            else {
              const st = q / G.duty; // through the stance
              f.theta = G.toesUp * (1 - smooth(0, 0.2, st)) - G.heelOff * smooth(0.55, 1, st);
            }
          } else {
            f.theta *= Math.exp(-dt * 12); // settle flat
            // standing: step if this foot has been left behind (or the body turned away from it)
            const other = feet[f.side < 0 ? 1 : 0];
            if (other.down && time - lastStep > 0.12) {
              idleSpot(f, phys, _a, _b);
              const err = Math.hypot(_a.x - f.P.x, _a.z - f.P.z) + 0.22 * Math.abs(Math.atan2(Math.sin(vyaw - f.yaw), Math.cos(vyaw - f.yaw)));
              const oerr = (() => {
                idleSpot(other, phys, _b, _b);
                return Math.hypot(_b.x - other.P.x, _b.z - other.P.z) + 0.22 * Math.abs(Math.atan2(Math.sin(vyaw - other.yaw), Math.cos(vyaw - other.yaw)));
              })();
              if (err > 0.13 && err >= oerr) liftOff(f, 0.26);
            }
          }
          // a foot the leg can't reach any more has to step
          if (f.down && (f.over || _a.setFromMatrixPosition(f.hp.matrixWorld).distanceTo(f.A) > REACH * 1.12)) liftOff(f, 0.2);
          f.over = false;
        }
        if (!f.down) {
          // stepping: aim for where the body will be when we land
          if (mode === 'gait') {
            const sq = q >= G.duty ? (q - G.duty) / (1 - G.duty) : 1;
            f.s = q >= G.duty ? Math.max(f.s, sq) : f.s + dt / f.dur;
            const rem = Math.max(0, (1 - f.s) * (1 - G.duty) * T);
            for (const k of [1, 0.6, 0.3, 0]) {
              ground(
                phys.x + vs.x * (sp * rem + D * 0.5) * k + right.x * f.side * G.width,
                phys.z + vs.z * (sp * rem + D * 0.5) * k + right.z * f.side * G.width,
                f.T,
                f.TN,
              );
              if (f.T.y < feetY + 0.35) break;
            }
          } else {
            f.s += dt / f.dur;
            idleSpot(f, phys, f.T, f.TN);
          }
          // ease the landing spot toward the new aim
          if (f.fresh) f.Ts.copy(f.T);
          else f.Ts.lerp(f.T, 1 - Math.exp(-dt * 14));
          f.fresh = false;
          if (f.s >= 1) {
            f.T.copy(f.Ts);
            land(f, vyaw + f.side * 0.08);
            f.theta = mode === 'gait' ? G.toesUp : 0;
          } else {
            const s = f.s;
            const e = s * s * (3 - 2 * s);
            ankleAt(f.Ts, f.TN, vyaw + f.side * 0.08, mode === 'gait' ? G.toesUp : 0, _a);
            f.theta = lerp(f.fromTheta, mode === 'gait' ? G.toesUp : 0, smooth(0, 0.8, s)) + 0.18 * Math.sin(Math.PI * s);
            const lift = mode === 'gait' ? G.lift : 0.07 + 0.12 * wade;
            f.lift = Math.sin(Math.PI * Math.pow(s, 0.8));
            f.A.set(lerp(f.from.x, _a.x, e), lerp(f.from.y, _a.y, e) + lift * f.lift, lerp(f.from.z, _a.z, e));
            // never through the ground on the way
            const gy = footing(world, f.A.x, f.A.z, feetY + 0.05).h;
            const th = f.theta;
            const low = ANKLE * Math.cos(th) + Math.max(HEEL * Math.sin(th), -TOE * Math.sin(th)) + 0.01;
            if (gy < feetY + 0.45 && f.A.y < gy + low) f.A.y = gy + low;
          }
        }
        if (f.down) {
          f.lift = 0;
          ankleAt(f.P, f.N, f.yaw, f.theta, f.A);
        }
        // how far ahead of the hips this foot is (for the arms and hips)
        const ahead = ((f.A.x - phys.x) * fwd.x + (f.A.z - phys.z) * fwd.z) / (D * 0.5 + 0.15);
        if (f.side < 0) {
          out.fL = ahead;
          out.liftL = f.lift;
        } else {
          out.fR = ahead;
          out.liftR = f.lift;
        }
      }
      // hips bob: up over the planted foot when walking, down into it when running
      const psi = (out.phi * 2) % 1;
      out.bob = out.amp * lerp(0.022, -0.045, G.run) * Math.cos(2 * Math.PI * (psi - G.duty));
      out.hipY = G.hipY;
      return out;
    },

    // bend the legs to the planted feet (after the body pose is set). Lowers the hips if a foot
    // is too far away to reach.
    solve(hips, dt, snap) {
      if (w < 0.002) {
        // legs off (air, climbing...): remember their pose, so the speed limit below also
        // covers the first frame the feet take over again
        drop = 0;
        for (const f of feet) {
          f.q[0].copy(f.hp.quaternion);
          f.q[1].copy(f.kn.quaternion);
          f.q[2].copy(f.ft.quaternion);
        }
        limitOk = !snap;
        return;
      }
      hips.updateMatrixWorld(true);
      let need = 0;
      let cap = 0.4;
      for (const f of feet) {
        _a.set(0, 0, 0).applyMatrix4(f.hp.matrixWorld);
        const hd = Math.hypot(_a.x - f.A.x, _a.z - f.A.z);
        const dv = _a.y - f.A.y;
        const reach = Math.sqrt(Math.max(0, REACH * REACH - hd * hd));
        need = Math.max(need, dv - reach);
        // ...but never so low that a planted foot ends up folded closer than 0.29 m to its hip
        if (f.down) cap = Math.min(cap, dv - Math.sqrt(Math.max(0, 0.0841 - hd * hd)));
      }
      need = Math.min(Math.max(0, cap), Math.max(0, need));
      // a planted foot still out of reach (even with the hips down): it has to step next frame
      for (const f of feet) {
        if (!f.down) continue;
        _a.setFromMatrixPosition(f.hp.matrixWorld);
        _a.y -= need;
        if (_a.distanceTo(f.A) > REACH * 1.03) f.over = true;
      }
      drop = need > drop ? (snap ? need : Math.min(need, drop + 6 * dt)) : drop + (need - drop) * (1 - Math.exp(-dt * 10));
      drop = Math.min(drop, Math.max(0, cap));
      out.drop = drop;
      hips.position.y -= drop * w;
      hips.updateMatrixWorld(true);
      for (const f of feet) {
        // the knee points at right angles to the hip -> foot line, on the front side (forward-up
        // for a foot reaching ahead, forward-down for one behind, down for a heel kicked up).
        // Never along that line, so it can't flip.
        // (plus a nudge forward, so a foot out to the side - crossing over in a sharp turn - still
        // bends the knee forward). A foot can't come closer than 0.28 m to its hip (a fully folded
        // leg has no clear direction).
        // Worked out in the foot's own frame (the way it points), so a planted foot doesn't spin
        // round with the hips when we turn.
        _a.setFromMatrixPosition(f.hp.matrixWorld);
        const hd = Math.hypot(f.A.x - _a.x, f.A.z - _a.z);
        if (hd < 0.28) f.A.y = Math.min(f.A.y, _a.y - Math.sqrt(0.0784 - hd * hd));
        let yaw = f.yaw;
        if (!f.down) yaw += Math.atan2(Math.sin(yawNow + f.side * 0.08 - f.yaw), Math.cos(yawNow + f.side * 0.08 - f.yaw)) * f.s;
        const Fx = -Math.sin(yaw);
        const Fz = -Math.cos(yaw);
        _b.copy(f.A).sub(_a).normalize();
        const df = _b.x * Fx + _b.z * Fz;
        const k = 0.3 - _b.y;
        // knee = a little out to the side + up by how far the foot reaches forward + forward
        _b.set(-Fz * f.side * 0.12 + Fx * k, df, Fx * f.side * 0.12 + Fz * k);
        solveLimb(f.hp, f.kn, THIGH, SHIN, f.A, _b, -1, w);
        // planted: the sole lies flat on the ground... but a real ankle only bends so far (toes
        // towards the shin), so in a deep crouch the heel comes up and we stand on the toes
        let th = f.theta;
        if (f.down) {
          for (let it = 0; it < 2; it++) {
            const flat = flatAnkle(f.hp, f.kn, f.N, 2.5);
            if (flat + th <= DORSI + 0.01) break;
            th = Math.max(-1.1, DORSI - flat);
            ankleAt(f.P, f.N, f.yaw, th, _c);
            solveLimb(f.hp, f.kn, THIGH, SHIN, _c, _b, -1, w);
          }
        }
        const a = (f.down ? flatAnkle(f.hp, f.kn, f.N, 1.4) : flatAnkle(f.hp, f.kn, UP, 1.2) * FLAT.ok) + th;
        let want = a;
        if (!f.down && mode === 'gait') {
          const loose = lerp(f.ankle0, 0.05, smooth(0, 0.45, f.s)); // relaxed, following the shin
          want = lerp(loose, a, smooth(0.55, 1, f.s)); // ...then set for the heel strike
        }
        f.ft.rotation.x += (want - f.ft.rotation.x) * w;
        // safety net: no leg joint turns faster than a real one can (21 rad/s), so whatever is
        // left of a sudden change becomes a quick swing, never a pop
        const bones = [f.hp, f.kn, f.ft];
        for (let i = 0; i < 3; i++) {
          const q = bones[i].quaternion;
          if (limitOk && !snap && dt > 0) {
            const ang = f.q[i].angleTo(q);
            const max = (f.down ? 21 : 27) * dt;
            if (ang > max) {
              _q.copy(q);
              q.copy(f.q[i]).slerp(_q, max / ang);
            }
          }
          f.q[i].copy(q);
        }
      }
      limitOk = true;
    },
  };
}
