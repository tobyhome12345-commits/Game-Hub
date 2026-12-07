// =============================================================
//  HERO IK — bend an arm or leg so the hand / foot reaches a point
// =============================================================
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const _inv = new Matrix4();
const _m = new Matrix4();
const _q = new Quaternion();
const _t = new Vector3();
const _d = new Vector3();
const _pp = new Vector3();
const _pa = new Vector3();
const _du = new Vector3();
const _df = new Vector3();
const _w = new Vector3();
const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();

// Turn `upper` (a bone that hangs straight down in the rest pose) and bend `lower` about its x axis
// so the point `b` below `lower` reaches `target` (world). `pole` = world direction the elbow /
// knee should poke out to; bend = +1 for elbows (forearm swings forward), -1 for knees.
// w blends from the current pose (0) to the IK pose (1).
// `alt` (optional) = a second pole used when the limb points almost straight along `pole`
// (then `pole` says nothing about which way to bend, and the elbow / knee would flip).
export function solveLimb(upper, lower, a, b, target, pole, bend, w, alt) {
  _inv.copy(upper.parent.matrixWorld).invert();
  _t.copy(target).applyMatrix4(_inv).sub(upper.position); // shoulder / hip -> target, in the parent's frame
  const len = _t.length();
  if (len < 1e-5) return;
  _d.copy(_t).divideScalar(len);
  const L = Math.min((a + b) * 0.999, Math.max(Math.abs(a - b) + 0.02, len));
  _pp.copy(pole).transformDirection(_inv);
  _pp.addScaledVector(_d, -_pp.dot(_d));
  const pl = _pp.length();
  if (alt && pl < 0.45) {
    _pa.copy(alt).transformDirection(_inv);
    _pa.addScaledVector(_d, -_pa.dot(_d));
    const al = _pa.length();
    if (al > 1e-4) {
      const k = Math.min(1, Math.max(0, (0.45 - pl) / 0.3));
      _pp.addScaledVector(_pa, (k * k * (3 - 2 * k) * 0.45) / al);
    }
  }
  if (_pp.lengthSq() < 1e-8) _pp.set(0, 0, 1).addScaledVector(_d, -_d.z);
  _pp.normalize();
  const ca = Math.min(1, Math.max(-1, (a * a + L * L - b * b) / (2 * a * L)));
  _du.copy(_d).multiplyScalar(ca).addScaledVector(_pp, Math.sqrt(1 - ca * ca)); // upper bone direction
  _df.copy(_d).multiplyScalar(L).addScaledVector(_du, -a).normalize(); // lower bone direction
  const ang = Math.acos(Math.min(1, Math.max(-1, _df.dot(_du))));
  // the bend direction, at right angles to the upper bone in the (target, pole) plane. Worked out
  // from the pole (not from the nearly-zero gap between the bones), so a straight-ish limb can't flip
  const sa = Math.sqrt(1 - ca * ca);
  _w.copy(_d).multiplyScalar(sa).addScaledVector(_pp, -ca).normalize();
  _y.copy(_du).negate();
  if (bend > 0) _z.copy(_w).negate();
  else _z.copy(_w);
  _x.crossVectors(_y, _z);
  _m.makeBasis(_x, _y, _z);
  _q.setFromRotationMatrix(_m);
  upper.quaternion.slerp(_q, w);
  // (a pure hinge: any sideways tilt, like an elbow's carrying angle, fades out)
  lower.rotation.set(lower.rotation.x + (bend * ang - lower.rotation.x) * w, lower.rotation.y * (1 - w), lower.rotation.z * (1 - w));
}

// Joints can only turn so fast: each bone's rotation may change by at most `max` radians per
// call; whatever is left of a sudden jump becomes a quick swing instead of a pop.
export function makeLimiter(bones) {
  const prev = bones.map(() => new Quaternion());
  let ok = false;
  return {
    apply(max) {
      for (let i = 0; i < bones.length; i++) {
        const q = bones[i].quaternion;
        if (ok) {
          const ang = prev[i].angleTo(q);
          if (ang > max) {
            _q.copy(q);
            q.copy(prev[i]).slerp(_q, max / ang);
          }
        }
        prev[i].copy(q);
      }
      ok = true;
    },
    reset() {
      ok = false;
    },
  };
}

// ---------- feet ----------
const _kq = new Quaternion();
const _ks = new Vector3();
const _kp = new Vector3();
const _n = new Vector3();

// The ankle angle that lays the sole flat on a surface with normal `n` (world), for the leg as it
// is posed right now. FLAT.ok = how much to trust it (0 when the shin is far from upright, e.g. a
// running leg swinging high behind). Call after any leg IK.
export const FLAT = { ok: 1 };
export function flatAnkle(hp, kn, n, max = 0.9) {
  hp.updateMatrixWorld(true);
  kn.matrixWorld.decompose(_kp, _kq, _ks);
  _n.copy(n).applyQuaternion(_kq.invert()); // the surface's "up" seen from the shin
  const up = Math.min(1, Math.max(0, (_n.y - 0.15) / 0.45));
  FLAT.ok = up * up * (3 - 2 * up);
  return Math.max(-max, Math.min(max, Math.atan2(_n.z, _n.y)));
}

// how far a real ankle bends: toes up (toward the shin) / pointed (radians)
export const ANKLE_UP = 0.5;
export const ANKLE_DOWN = 0.95;

// Turn the ankle: flat on the surface (blended by w), plus `extra` (toes up + / pointed -)
export function levelFoot(hp, kn, ft, n, w, extra) {
  const a = w > 0.001 ? flatAnkle(hp, kn, n) * FLAT.ok : 0;
  ft.rotation.set(Math.max(-ANKLE_DOWN, Math.min(ANKLE_UP, a * w + extra)), 0, 0);
}

// ---------- hands ----------
const _hx = new Vector3();
const _hy = new Vector3();
const _hz = new Vector3();
const _hm = new Matrix4();
const _hq = new Quaternion();
const _pq = new Quaternion();
const _he = new Euler(0, 0, 0, 'YXZ');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// How far a real wrist goes (radians): bend palm-ward / back, tilt toward the thumb / the little
// finger, and the forearm's twist (our elbow is a plain hinge, so the wrist carries the twist)
export const WRIST = { flex: 1.2, ext: 1.25, thumb: 0.3, pinkie: 0.5, twist: 1.3 };

// Keep a wrist rotation (quaternion, in the forearm's frame) within the WRIST limits, in place.
// Each way the wrist turns has its own limit: twist (y), then tilt toward the thumb (+x) / little
// finger, then bend (z: palm-ward is +z for the left hand (side -1), -z for the right)
export function limitWrist(q, side) {
  _he.setFromQuaternion(q, 'YXZ');
  const flex = clamp(-side * _he.z, -WRIST.ext, WRIST.flex);
  _he.set(clamp(_he.x, -WRIST.pinkie, WRIST.thumb), clamp(_he.y, -WRIST.twist, WRIST.twist), -side * flex, 'YXZ');
  return q.setFromEuler(_he);
}

// Turn a wrist so the palm faces `into` (world) with the fingers pointing along `fingers`
// (world), blended by w, within the WRIST limits. side = -1 left hand, +1 right (the palm faces
// the body in the rest pose: +x for the left hand, -x for the right; the thumb is at -z).
// The arm's matrices must be up to date (call shoulder.updateMatrixWorld(true) after arm IK).
export function orientHand(wr, side, into, fingers, w) {
  if (w < 0.002) return;
  _hx.copy(into).multiplyScalar(-side).normalize();
  _hy.copy(fingers).addScaledVector(_hx, -fingers.dot(_hx));
  if (_hy.lengthSq() < 1e-6) return;
  _hy.normalize().negate(); // the fingers point down the bone (-y)
  _hz.crossVectors(_hx, _hy);
  _hm.makeBasis(_hx, _hy, _hz);
  _hq.setFromRotationMatrix(_hm);
  wr.parent.matrixWorld.decompose(_kp, _pq, _ks);
  _hq.premultiply(_pq.invert()); // world -> the forearm's frame
  wr.quaternion.slerp(limitWrist(_hq, side), w);
}

// A fist around a stick: turn the wrist so the stick (which comes out of the fist on the thumb side,
// along the hand's -z) points along `stick` (world), with the hand's long axis as close to `fingers`
// (world: usually the forearm's direction, for the least wrist bend) as fits. Within the WRIST limits.
export function gripHand(wr, side, stick, fingers, w) {
  if (w < 0.002) return;
  _hz.copy(stick).normalize().negate(); // the thumb is at -z
  _hy.copy(fingers).addScaledVector(_hz, -fingers.dot(_hz));
  if (_hy.lengthSq() < 1e-6) return;
  _hy.normalize().negate(); // the fingers point down the bone (-y)
  _hx.crossVectors(_hy, _hz);
  _hm.makeBasis(_hx, _hy, _hz);
  _hq.setFromRotationMatrix(_hm);
  wr.parent.matrixWorld.decompose(_kp, _pq, _ks);
  _hq.premultiply(_pq.invert());
  wr.quaternion.slerp(limitWrist(_hq, side), w);
}
