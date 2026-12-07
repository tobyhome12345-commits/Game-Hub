// =============================================================
//  HERO SHAPE — how thick the body really is, bone by bone
// =============================================================
//  Built once from the hero mesh (no hand-typed sizes, so it stays right if the model changes):
//  (each vertex counts for the bone that carries most of it)
//  - a "lathe" profile for each solid body part (hips, torso, chest, head, backpack, thighs,
//    shins): 2 cm slices along the bone, each with a centre and how far the surface reaches in
//    16 directions. depth() says how deep a point is inside the body (arms must stay out).
//  - a few hull points per bone: lowest() finds the body's lowest point (lying on the ground).
//  - guardArm(): the arm keep-out. Balls along the elbow, forearm and hand must stay outside the
//    body: a free arm turns at the shoulder just enough to clear it; an arm whose hand holds
//    something (IK) swings its elbow round the shoulder-hand line instead (the hand stays put).
//  DOM-free, so the Node test tools use it too.
// =============================================================
import { Matrix4, Quaternion, Vector3 } from 'three';
import { limitWrist } from './heroIK.js';

const SLICE = 0.02;
const SECT = 16;
const TAU = Math.PI * 2;

// the parts other limbs must not pass through
export const BODY = ['hips', 'torso', 'chest', 'neck', 'head', 'pack', 'hpL', 'hpR', 'knL', 'knR'];
// bones that never touch anything (inside the head / floppy cloth)
const NO_HULL = new Set(['base', 'lids', 'mouth', 'scarf1', 'scarf2']);

const _p = new Vector3();
const _a = new Vector3();
const _b = new Vector3();
const _q = new Vector3();
const _n = new Vector3();
const _wp = new Vector3();
const _wn = new Vector3();
const _s = new Vector3();
const _u = new Vector3();
const _r = new Vector3();
const _t = new Vector3();
const _m = new Matrix4();
const _pq = new Quaternion();
const _qa = new Quaternion();
const _qb = new Quaternion();
const _wq = new Quaternion();
const _one = new Quaternion();

// balls along an arm: [bone, distance down the bone, radius] (from the sleeve / hand sizes in
// heroBody.js). The upper arm always touches the chest at the armpit, so it only counts when it's
// really inside (tiny radius)
export const ARM_PTS = [['sh', -0.2, 0.012], ['el', 0, 0.042], ['el', -0.08, 0.04], ['el', -0.16, 0.035], ['el', -0.24, 0.03], ['wr', -0.045, 0.026], ['fg', -0.03, 0.02]];
// what the arms must stay out of
export const GUARD = ['hips', 'torso', 'chest', 'pack', 'neck', 'head', 'hpL', 'hpR'];
// the elbow swings tried for a held arm (radians, smallest first; both ways)
const SWIVEL = [0.12, -0.12, 0.3, -0.3, 0.55, -0.55];
const P = ARM_PTS.map(() => new Vector3()); // (the arm's sample points this frame)
const PR = ARM_PTS.map(() => 0);

// 26 directions: the 6 axes, 12 edges and 8 corners of a cube
const DIRS = [];
for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) DIRS.push(new Vector3(x, y, z).normalize());

export function createShape(mesh) {
  const g = mesh.geometry;
  const pos = g.attributes.position;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const bones = mesh.skeleton.bones;
  const inv = mesh.skeleton.boneInverses;
  // each vertex belongs to the bone that carries most of it
  const main = new Int16Array(pos.count).fill(-1);
  const verts = bones.map(() => []); // per bone: its vertices in the bone's own space
  for (let i = 0; i < pos.count; i++) {
    let bi = -1;
    let bw = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w > bw) {
        bw = w;
        bi = si.getComponent(i, k);
      }
    }
    main[i] = bi;
    _a.fromBufferAttribute(pos, i).applyMatrix4(inv[bi]);
    verts[bi].push(_a.x, _a.y, _a.z);
  }
  // the solid parts: sample their surface densely (every triangle edge, every 2 cm). An edge
  // between two bones (the waist, say) gives its first half to one and its second to the other
  const solid = new Set(BODY.map((n) => bones.findIndex((b) => b.name === n)));
  const pts = bones.map(() => []);
  const idx = g.index.array;
  for (let t = 0; t < idx.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const ia = idx[t + e];
      const ib = idx[t + ((e + 1) % 3)];
      if (!solid.has(main[ia]) && !solid.has(main[ib])) continue;
      _a.fromBufferAttribute(pos, ia);
      _b.fromBufferAttribute(pos, ib);
      const n = Math.max(1, Math.ceil(_a.distanceTo(_b) / 0.02));
      for (let k = 0; k < n; k++) {
        const m = k / n < 0.5 ? main[ia] : main[ib];
        if (!solid.has(m)) continue;
        _q.lerpVectors(_a, _b, k / n).applyMatrix4(inv[m]);
        pts[m].push(_q.x, _q.y, _q.z);
      }
    }
  }

  // ---- lathe profiles for the solid parts ----
  const parts = {};
  for (const name of BODY) {
    const bone = bones.find((b) => b.name === name);
    const P = bone ? pts[bones.indexOf(bone)] : null;
    if (!P || !P.length) continue;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let i = 1; i < P.length; i += 3) {
      y0 = Math.min(y0, P[i]);
      y1 = Math.max(y1, P[i]);
    }
    const n = Math.max(2, Math.ceil((y1 - y0) / SLICE) + 1);
    const box = new Float32Array(n * 4).fill(NaN); // min x, max x, min z, max z per slice
    for (let i = 0; i < P.length; i += 3) {
      const s = Math.round((P[i + 1] - y0) / SLICE) * 4;
      if (!(box[s] <= P[i])) box[s] = P[i];
      if (!(box[s + 1] >= P[i])) box[s + 1] = P[i];
      if (!(box[s + 2] <= P[i + 2])) box[s + 2] = P[i + 2];
      if (!(box[s + 3] >= P[i + 2])) box[s + 3] = P[i + 2];
    }
    const cx = new Float32Array(n).fill(NaN);
    const cz = new Float32Array(n).fill(NaN);
    for (let s = 0; s < n; s++) {
      if (Number.isNaN(box[s * 4])) continue;
      cx[s] = (box[s * 4] + box[s * 4 + 1]) / 2;
      cz[s] = (box[s * 4 + 2] + box[s * 4 + 3]) / 2;
    }
    const R = new Float32Array(n * SECT).fill(NaN);
    for (let i = 0; i < P.length; i += 3) {
      const s = Math.round((P[i + 1] - y0) / SLICE);
      const dx = P[i] - cx[s];
      const dz = P[i + 2] - cz[s];
      const j = Math.round(((Math.atan2(dz, dx) / TAU) * SECT + SECT) % SECT) % SECT;
      const r = Math.hypot(dx, dz);
      if (!(R[s * SECT + j] >= r)) R[s * SECT + j] = r;
    }
    // a slice with only a thin strip in it (a strap, a buckle) says nothing about the body
    // there: forget it and take its neighbours above / below instead
    for (let s = 0; s < n; s++) {
      let seen = 0;
      for (let j = 0; j < SECT; j++) if (!Number.isNaN(R[s * SECT + j])) seen++;
      if (seen < 9) for (let j = 0; j < SECT; j++) R[s * SECT + j] = NaN;
      if (seen < 9) cx[s] = cz[s] = NaN;
    }
    fillGaps(cx, n, 1);
    fillGaps(cz, n, 1);
    // directions with no samples: from the slices above / below, then round the slice
    for (let j = 0; j < SECT; j++) fillGaps(R, n, SECT, j);
    for (let s = 0; s < n; s++) fillRing(R, s * SECT);
    for (let i = 0; i < R.length; i++) if (Number.isNaN(R[i])) R[i] = 0;
    // a ball round the whole part (a quick "nowhere near" test)
    const mid = y0 + ((n - 1) * SLICE) / 2;
    let rad = 0;
    for (let s = 0; s < n; s++) for (let j = 0; j < SECT; j++) rad = Math.max(rad, Math.hypot(Math.abs(cx[s]) + R[s * SECT + j], Math.abs(cz[s]) + R[s * SECT + j], y0 + s * SLICE - mid));
    parts[name] = { bone, y0, n, cx, cz, R, inv: new Matrix4(), mid, rad, c: new Vector3(), stale: true };
  }
  const partList = Object.values(parts);
  const guard = GUARD.map((n) => parts[n]).filter(Boolean);

  // ---- hull points: the extreme points of each bone in 26 directions ----
  const hulls = [];
  bones.forEach((bone, bi) => {
    const P = verts[bi];
    if (NO_HULL.has(bone.name) || P.length < 9) return;
    const chosen = new Set();
    for (const d of DIRS) {
      let best = -Infinity;
      let at = 0;
      for (let i = 0; i < P.length; i += 3) {
        const v = P[i] * d.x + P[i + 1] * d.y + P[i + 2] * d.z;
        if (v > best) {
          best = v;
          at = i;
        }
      }
      chosen.add(at);
    }
    hulls.push({ bone, arm: /^(sh|el|wr|fg)[LR]$/.test(bone.name), pts: [...chosen].map((i) => new Vector3(P[i], P[i + 1], P[i + 2])) });
  });

  return {
    parts,
    hulls,
    // call once per frame after the skeleton moved (depth() works in each part's own space)
    refresh() {
      for (const s of partList) {
        s.c.set(0, s.mid, 0).applyMatrix4(s.bone.matrixWorld);
        s.stale = true; // (its inverse is worked out when first needed)
      }
    },
    // how deep a ball (centre wp, radius r) is inside part `s` (0 = outside). outN = the way out
    // (world). Call refresh() first.
    depth(s, wp, r, outN) {
      const q = s.rad + r;
      if (wp.distanceToSquared(s.c) > q * q) return 0;
      if (s.stale) {
        s.inv.copy(s.bone.matrixWorld).invert();
        s.stale = false;
      }
      _p.copy(wp).applyMatrix4(s.inv);
      const fy = (_p.y - s.y0) / SLICE;
      if (fy < -0.5 || fy > s.n - 0.5) return 0;
      const i0 = Math.max(0, Math.min(s.n - 1, Math.floor(fy)));
      const i1 = Math.min(s.n - 1, i0 + 1);
      const f = Math.max(0, Math.min(1, fy - i0));
      const dx = _p.x - (s.cx[i0] + (s.cx[i1] - s.cx[i0]) * f);
      const dz = _p.z - (s.cz[i0] + (s.cz[i1] - s.cz[i0]) * f);
      const rho = Math.hypot(dx, dz);
      const a = ((Math.atan2(dz, dx) / TAU) * SECT + SECT) % SECT;
      const j0 = Math.floor(a) % SECT;
      const j1 = (j0 + 1) % SECT;
      const fa = a - Math.floor(a);
      const R = s.R;
      const r0 = R[i0 * SECT + j0] + (R[i0 * SECT + j1] - R[i0 * SECT + j0]) * fa;
      const r1 = R[i1 * SECT + j0] + (R[i1 * SECT + j1] - R[i1 * SECT + j0]) * fa;
      const d = r0 + (r1 - r0) * f + r - rho;
      if (d <= 0) return 0;
      if (outN) {
        if (rho > 1e-4) outN.set(dx / rho, 0, dz / rho);
        else outN.set(0, 0, -1);
        outN.transformDirection(s.bone.matrixWorld);
      }
      return d;
    },
    // Keep an arm ({ sh, el, wr, fg } bones; side -1 left, +1 right) out of the body. ik = how much its hand is held by IK
    // (0 = free: turn at the shoulder; 1 = held: swing the elbow round, the hand keeps its place
    // and its angle). Call refresh() first (the body's pose must be final). Returns how deep the
    // arm was in before the fix (m).
    guardArm(arm, ik = 0, side = 1) {
      let worst = 0;
      let was = 0;
      for (let it = 0; it < 3; it++) {
        arm.sh.updateMatrixWorld(true);
        worst = 0;
        let np = 0;
        for (const [k, y, r] of ARM_PTS) {
          if (ik > 0.5 && (k === 'wr' || k === 'fg')) continue; // (a held hand can't move)
          _a.set(0, y, 0).applyMatrix4(arm[k].matrixWorld);
          P[np].copy(_a);
          PR[np++] = r;
          for (const s of guard) {
            const d = this.depth(s, _a, r, _n);
            if (d > worst) {
              worst = d;
              _wp.copy(_a);
              _wn.copy(_n);
            }
          }
        }
        if (it === 0) was = worst;
        if (worst < 0.002) break;
        const push = worst + 0.004;
        _s.setFromMatrixPosition(arm.sh.matrixWorld);
        _a.copy(_wp).sub(_s); // shoulder -> the deepest point
        _qa.copy(_one);
        _qb.copy(_one);
        if (ik < 0.999) {
          // free: turn the whole arm at the shoulder, moving that point straight out
          _t.crossVectors(_a, _wn);
          const l = _t.length();
          if (l > 1e-4) _qa.setFromAxisAngle(_t.divideScalar(l), Math.min(0.4, push / Math.max(l, 0.05)));
          if (ik > 0.001) _qa.slerp(_one, ik);
        }
        if (ik > 0.001) {
          // held: swing the elbow round the shoulder -> wrist line. Try a few swings and keep the
          // smallest one that clears the body (or the best one); the way it swung last time
          // first, so it doesn't wobble between the two
          _u.setFromMatrixPosition(arm.wr.matrixWorld).sub(_s).normalize();
          const dir = arm.swing || 1;
          let best = worst;
          let bestA = 0;
          for (const a of SWIVEL) {
            _qb.setFromAxisAngle(_u, a * dir);
            let wv = 0;
            for (let k = 0; k < np && wv < best; k++) {
              _r.copy(P[k]).sub(_s).applyQuaternion(_qb).add(_s);
              for (const s of guard) wv = Math.max(wv, this.depth(s, _r, PR[k]));
            }
            if (wv < best - 1e-4) {
              best = wv;
              bestA = a * dir;
              if (wv < 0.002) break;
            }
          }
          if (bestA) arm.swing = Math.sign(bestA);
          _qb.setFromAxisAngle(_u, bestA * ik);
          _m.extractRotation(arm.wr.matrixWorld);
          _wq.setFromRotationMatrix(_m); // the hand's angle now
        }
        // a world turn about the shoulder -> the shoulder's own frame
        _qa.multiply(_qb);
        _m.extractRotation(arm.sh.parent.matrixWorld);
        _pq.setFromRotationMatrix(_m);
        _qb.copy(_pq).invert();
        arm.sh.quaternion.premultiply(_qa.premultiply(_qb).multiply(_pq));
        if (ik > 0.001) {
          // keep the held hand at its angle
          arm.sh.updateMatrixWorld(true);
          _m.extractRotation(arm.el.matrixWorld);
          _pq.setFromRotationMatrix(_m).invert();
          arm.wr.quaternion.slerp(limitWrist(_pq.multiply(_wq), side), ik);
        }
      }
      return was;
    },
    // the body's lowest point: smallest (height - ground(x, z)) over every hull point (world).
    // `out` (optional) gets that point; noArms = leave the arms out (hands placed by IK later)
    lowest(ground, out, noArms = false) {
      let best = Infinity;
      for (const h of hulls) {
        if (noArms && h.arm) continue;
        const m = h.bone.matrixWorld;
        for (const v of h.pts) {
          _p.copy(v).applyMatrix4(m);
          const c = _p.y - ground(_p.x, _p.z);
          if (c < best) {
            best = c;
            if (out) out.copy(_p);
          }
        }
      }
      return best;
    },
  };
}

// fill NaN gaps in a[off + k*stride] (k = 0..n-1) by straight lines between the known values
function fillGaps(a, n, stride, off = 0) {
  let last = -1;
  for (let k = 0; k < n; k++) {
    if (Number.isNaN(a[off + k * stride])) continue;
    if (last < 0) for (let m = 0; m < k; m++) a[off + m * stride] = a[off + k * stride];
    else for (let m = last + 1; m < k; m++) a[off + m * stride] = a[off + last * stride] + ((a[off + k * stride] - a[off + last * stride]) * (m - last)) / (k - last);
    last = k;
  }
  if (last >= 0) for (let m = last + 1; m < n; m++) a[off + m * stride] = a[off + last * stride];
}

// fill NaN gaps round one ring of SECT directions (it wraps round)
function fillRing(R, base) {
  let first = -1;
  for (let j = 0; j < SECT; j++) if (!Number.isNaN(R[base + j])) {
    first = j;
    break;
  }
  if (first < 0) return;
  let last = first;
  for (let step = 1; step <= SECT; step++) {
    const j = (first + step) % SECT;
    if (Number.isNaN(R[base + j])) continue;
    const gap = (j - last + SECT) % SECT || SECT;
    for (let m = 1; m < gap; m++) R[base + ((last + m) % SECT)] = R[base + last] + ((R[base + j] - R[base + last]) * m) / gap;
    last = j;
  }
}
