// =============================================================
//  HERO SHAPE — how thick the body really is, bone by bone
// =============================================================
//  Built once from the hero mesh (no hand-typed sizes, so it stays right if the model changes):
//  (each vertex counts for the bone that carries most of it)
//  - a "lathe" profile for each solid body part (hips, torso, chest, head, backpack, thighs,
//    shins): 2 cm slices along the bone, each with a centre and how far the surface reaches in
//    16 directions. depth() says how deep a point is inside the body (arms must stay out).
//  - a few hull points per bone: lowest() finds the body's lowest point (lying on the ground).
//  DOM-free, so the Node test tools use it too.
// =============================================================
import { Matrix4, Vector3 } from 'three';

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
    parts[name] = { bone, y0, n, cx, cz, R, inv: new Matrix4() };
  }
  const partList = Object.values(parts);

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
      for (const s of partList) s.inv.copy(s.bone.matrixWorld).invert();
    },
    // how deep a ball (centre wp, radius r) is inside part `s` (0 = outside). outN = the way out
    // (world). Call refresh() first.
    depth(s, wp, r, outN) {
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
