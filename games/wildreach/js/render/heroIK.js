// =============================================================
//  HERO IK — bend an arm or leg so the hand / foot reaches a point
// =============================================================
import { Matrix4, Quaternion, Vector3 } from 'three';

const _inv = new Matrix4();
const _m = new Matrix4();
const _q = new Quaternion();
const _t = new Vector3();
const _d = new Vector3();
const _pp = new Vector3();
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
export function solveLimb(upper, lower, a, b, target, pole, bend, w) {
  _inv.copy(upper.parent.matrixWorld).invert();
  _t.copy(target).applyMatrix4(_inv).sub(upper.position); // shoulder / hip -> target, in the parent's frame
  const len = _t.length();
  if (len < 1e-5) return;
  _d.copy(_t).divideScalar(len);
  const L = Math.min((a + b) * 0.999, Math.max(Math.abs(a - b) + 0.02, len));
  _pp.copy(pole).transformDirection(_inv);
  _pp.addScaledVector(_d, -_pp.dot(_d));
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
  lower.rotation.x += (bend * ang - lower.rotation.x) * w;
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

// Turn the ankle: flat on the surface (blended by w), plus `extra` (toes up + / pointed -)
export function levelFoot(hp, kn, ft, n, w, extra) {
  const a = w > 0.001 ? flatAnkle(hp, kn, n) * FLAT.ok : 0;
  ft.rotation.set(a * w + extra, 0, 0);
}
