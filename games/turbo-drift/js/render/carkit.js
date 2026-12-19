// =============================================================
//  CAR KIT — the shape tools every vehicle model is built with
// =============================================================
//  Faces +z, local +x = LEFT, y = up (same as car.js).
//  • makeShell(spec): a "lofted" body like a real car design: a
//    rounded cross-section (two superellipses: NT = how round the
//    top half is, NB = how boxy the sides are; 2 = an ellipse,
//    8 = a soft-cornered box) swept through key stations
//      [z, half width, floor y, shoulder y, top-centre y, fender bulge]
//    with the wheel arches cut out (`arches`).
//    smooth 'cr' = Catmull-Rom (the Aurora), 'mono' = monotone
//    cubic (never overshoots: crisp steps for hatch backs / cabs).
//  • shell.cabin(keys, opts): a glass + paint greenhouse sitting on
//    the shell, stations [z, base half width, roof half width, roof y].
//    opts.paint(z, k, side, c) picks paint (1) or glass (0) per quad.
//  • archLiner / gridGeometry / rod / tubes / lathe helpers.
//  Everything here is plain geometry (no materials, no DOM).
// =============================================================

import { BufferGeometry, BufferAttribute, CylinderGeometry, SphereGeometry, LatheGeometry, Shape, ExtrudeGeometry, Vector2, Vector3, Quaternion } from 'three';

// ---------- smooth interpolation through key stations ----------
const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
export function interp(keys, z) {
  let i = 0;
  while (i < keys.length - 2 && z > keys[i + 1][0]) i++;
  const k0 = keys[Math.max(0, i - 1)];
  const k1 = keys[i];
  const k2 = keys[i + 1];
  const k3 = keys[Math.min(keys.length - 1, i + 2)];
  const t = Math.max(0, Math.min(1, (z - k1[0]) / (k2[0] - k1[0])));
  return k1.map((_, j) => (j === 0 ? z : cr(k0[j], k1[j], k2[j], k3[j], t)));
}
// monotone cubic (Fritsch–Carlson): smooth, but never bulges past its stations
export function mono(keys, z) {
  const n = keys.length;
  let i = 0;
  while (i < n - 2 && z > keys[i + 1][0]) i++;
  const x0 = keys[i][0];
  const x1 = keys[i + 1][0];
  const h = x1 - x0;
  const t = Math.max(0, Math.min(1, (z - x0) / h));
  const slope = (k, j) => (keys[k + 1][j] - keys[k][j]) / (keys[k + 1][0] - keys[k][0]);
  const tan = (k, j) => {
    if (k === 0) return slope(0, j);
    if (k === n - 1) return slope(n - 2, j);
    const d0 = slope(k - 1, j);
    const d1 = slope(k, j);
    if (d0 * d1 <= 0) return 0;
    const h0 = keys[k][0] - keys[k - 1][0];
    const h1 = keys[k + 1][0] - keys[k][0];
    const w1 = 2 * h1 + h0;
    const w2 = h1 + 2 * h0;
    return (w1 + w2) / (w1 / d0 + w2 / d1);
  };
  const t2 = t * t;
  const t3 = t2 * t;
  return keys[i].map((_, j) => {
    if (j === 0) return z;
    const y0 = keys[i][j];
    const y1 = keys[i + 1][j];
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * tan(i, j) + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * tan(i + 1, j);
  });
}

export const pw = (v, n) => Math.sign(v) * Math.pow(Math.abs(v), 2 / n);
const bump = (ax, w) => Math.exp(-(((ax / w - 0.8) / 0.18) ** 2));

// generic grid → geometry (rows × cols, optional wrap across cols), keep(quad) / group(quad)
export function gridGeometry(P, rows, cols, wrap, keep, group, groups = 1, flip = false) {
  const pos = new Float32Array(P.length * 3);
  P.forEach((p, i) => pos.set(p, i * 3));
  const lists = Array.from({ length: groups }, () => []);
  const C = wrap ? cols : cols - 1;
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < C; c++) {
      const a = r * cols + c;
      const b = r * cols + ((c + 1) % cols);
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + ((c + 1) % cols);
      const m = [P[a], P[b], P[d], P[e]];
      const cx = (m[0][0] + m[1][0] + m[2][0] + m[3][0]) / 4;
      const cy = (m[0][1] + m[1][1] + m[2][1] + m[3][1]) / 4;
      const cz = (m[0][2] + m[1][2] + m[2][2] + m[3][2]) / 4;
      if (keep && !keep(cx, cy, cz)) continue;
      const gi = group ? group(cx, cy, cz, r, c) : 0;
      if (flip) lists[gi].push(a, d, b, b, d, e);
      else lists[gi].push(a, b, d, b, e, d); // outward for rings that go bottom → right → top
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  const idx = [];
  lists.forEach((l, i) => {
    g.addGroup(idx.length, l.length, i);
    idx.push(...l);
  });
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// wheel-arch cut-outs: { axles: [z…], y: wheel centre height, r: arch radius, x: only cut beyond |x| > x }
export function archCut({ axles, y, r, x }) {
  return (px, py, pz) => Math.abs(px) > x && py < y + r + 0.02 && axles.some((az) => (pz - az) ** 2 + (py - y) ** 2 < r * r);
}

// ---------- the lofted shell ----------
export function makeShell(spec) {
  const keys = spec.keys;
  const NT = spec.NT ?? 2.4;
  const NB = spec.NB ?? 6;
  const at = spec.smooth === 'mono' ? (z) => mono(keys, z) : (z) => interp(keys, z);
  const cut = spec.arches ? archCut(spec.arches) : null;
  const z0 = keys[0][0];
  const z1 = keys[keys.length - 1][0];

  // a point on the ring at angle a (0 = right side, π/2 = top, -π/2 = bottom)
  function ringPt(st, a) {
    const [, w, y0, ys, yt, fb] = st;
    const c = Math.cos(a);
    const s = Math.sin(a);
    if (s >= 0) {
      const x = w * pw(c, NT);
      return [x, ys + (yt - ys) * pw(s, NT) + fb * bump(Math.abs(x), w) * pw(s, NT)];
    }
    return [w * pw(c, NB), ys + (ys - y0) * pw(s, NB)];
  }
  // height of the top surface at (x, z)
  function top(z, x) {
    const st = at(z);
    const [, w, , ys, yt, fb] = st;
    const c = Math.min(1, Math.abs(x) / w) ** (NT / 2);
    const s = Math.sqrt(Math.max(0, 1 - c * c));
    return ys + (yt - ys) * pw(s, NT) + fb * bump(Math.abs(x), w) * pw(s, NT);
  }
  // how far out the side is at height y (searching the ring's right half)
  function side(z, y) {
    const st = at(z);
    let lo = -Math.PI / 2;
    let hi = Math.PI / 2;
    for (let k = 0; k < 30; k++) {
      const m = (lo + hi) / 2;
      if (ringPt(st, m)[1] < y) lo = m;
      else hi = m;
    }
    return ringPt(st, (lo + hi) / 2)[0];
  }
  function geometry(rows = spec.rows ?? 120, cols = spec.cols ?? 96) {
    const P = [];
    for (let r = 0; r < rows; r++) {
      const s = r / (rows - 1);
      const z = z0 + (z1 - z0) * (0.75 * s + 0.25 * (0.5 - 0.5 * Math.cos(Math.PI * s)));
      const st = at(z);
      for (let c = 0; c < cols; c++) {
        const a = -Math.PI / 2 + (c / cols) * Math.PI * 2;
        const [x, y] = ringPt(st, a);
        P.push([x, y, z]);
      }
    }
    const g = gridGeometry(P, rows, cols, true, cut ? (x, y, z) => !cut(x, y, z) : null);
    // end caps (tail + nose): fans to the middle
    const caps = [];
    for (const [r, flip] of [[0, true], [rows - 1, false]]) {
      const ring = P.slice(r * cols, (r + 1) * cols);
      const cy = ring.reduce((s2, p) => s2 + p[1], 0) / cols;
      for (let c = 0; c < cols; c++) {
        const p = ring[c];
        const q = ring[(c + 1) % cols];
        const m = [0, cy, p[2]];
        caps.push(...(flip ? [m, q, p] : [m, p, q]));
      }
    }
    const cg = new BufferGeometry();
    cg.setAttribute('position', new BufferAttribute(new Float32Array(caps.flat()), 3));
    cg.computeVertexNormals();
    return [g, cg];
  }

  // the greenhouse: material 0 = glass, 1 = paint
  function cabin(ck, o = {}) {
    const ROWS = o.rows ?? 60;
    const SIDE = o.side ?? 10; // segments up each side
    const ROOF = o.roof ?? 14;
    const COLS = SIDE * 2 + ROOF + 1;
    const cat = o.smooth === 'mono' ? (z) => mono(ck, z) : (z) => interp(ck, z);
    const crown = o.crown ?? 0.035;
    const tumble = o.tumble ?? 0.03;
    const P = [];
    const c0 = ck[0][0];
    const c1 = ck[ck.length - 1][0];
    for (let r = 0; r < ROWS; r++) {
      const z = c0 + ((c1 - c0) * r) / (ROWS - 1);
      const [, wb, wt, yr] = cat(z);
      const yb = top(z, wb) - 0.012;
      const yt = Math.max(yr, yb + 0.004);
      const row = [];
      for (let k = 0; k <= SIDE; k++) {
        const t = k / SIDE;
        const bulge = Math.sin(t * Math.PI) * tumble * Math.min(1, (yt - yb) * 4);
        row.push([-(wb + (wt - wb) * t + bulge), yb + (yt - yb) * t, z]);
      }
      for (let k = 1; k < ROOF; k++) {
        const x = -wt + (2 * wt * k) / ROOF;
        row.push([x, yt + crown * (1 - (x / wt) ** 2) * Math.min(1, (yt - yb) * 3), z]);
      }
      for (let k = SIDE; k >= 0; k--) {
        const t = k / SIDE;
        const bulge = Math.sin(t * Math.PI) * tumble * Math.min(1, (yt - yb) * 4);
        row.push([wb + (wt - wb) * t + bulge, yb + (yt - yb) * t, z]);
      }
      P.push(...row);
    }
    const paint = o.paint || ((z, k, sideQ) => (sideQ ? (k < 2 ? 1 : 0) : 0));
    return gridGeometry(P, ROWS, COLS, false, null, (x, y, z, r, c) => {
      const sideQ = c < SIDE || c >= SIDE + ROOF;
      const k = c < SIDE ? c : COLS - 2 - c; // 0 at the base … SIDE-1 at the roof edge
      return paint(z, k, sideQ, c - SIDE, SIDE, ROOF) ? 1 : 0;
    }, 2, true);
  }

  return { keys, NT, NB, at, ringPt, top, side, geometry, cabin, z0, z1 };
}

// a common paint rule for cabins: belt strip, roof panel (z range), window frames + pillars
export function framed({ belt = 2, roof = null, pillars = [], rail = true } = {}) {
  return (z, k, sideQ, ri, SIDE, ROOF) => {
    if (sideQ) {
      if (k < belt) return true;
      if (rail && k >= SIDE - 1) return true;
      return pillars.some(([a, b]) => z > a && z < b);
    }
    if (rail && (ri === 0 || ri === ROOF - 1)) return true;
    return roof ? z > roof[0] && z < roof[1] : false;
  };
}

// a dark wheel-well liner: an arch strip from x0 to x1 (inside the body)
export function archLiner(az, y, R, x0, x1) {
  const pts = [];
  const N = 22;
  for (let k = 0; k <= N; k++) {
    const a = -0.25 + (k / N) * (Math.PI + 0.5); // from front-low over the top to back-low
    pts.push([x0, y + Math.sin(a) * R, az + Math.cos(a) * R], [x1, y + Math.sin(a) * R, az + Math.cos(a) * R]);
  }
  return gridGeometry(pts, N + 1, 2, false);
}

// ---------- tubes ----------
const _up = new Vector3(0, 1, 0);
const _d = new Vector3();
const _q = new Quaternion();
// a straight round bar from a to b ([x, y, z])
export function rod(a, b, r, seg = 8, open = false) {
  _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const L = _d.length();
  const g = new CylinderGeometry(r, r, L, seg, 1, open);
  _q.setFromUnitVectors(_up, _d.normalize());
  g.applyQuaternion(_q);
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g;
}
// a bent tube through points (rods + ball joints), as a list of geometries
export function tube(pts, r, seg = 8) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) out.push(rod(pts[i], pts[i + 1], r, seg, true));
  for (const p of pts) out.push(new SphereGeometry(r, seg, Math.max(4, seg / 2)).translate(p[0], p[1], p[2]));
  return out;
}
// a turned part along z: profile [[r, z]…] (back → front), centred on (0, 0, 0)
export function latheZ(profile, seg = 20) {
  return new LatheGeometry(profile.map(([r, z]) => new Vector2(r, z)), seg).rotateX(Math.PI / 2);
}

// a flat fin / wing from an outline, `thick` thick (a soft bevel on the edges)
//   plane 'side': outline [[z, y]…], thickness along x (tail fins, end plates)
//   plane 'flat': outline [[x, z]…], thickness along y (wings, canards)
export function fin(outline, thick, plane = 'side', bevel = 0.008) {
  const s = new Shape();
  outline.forEach(([u, v], i) => (i ? s.lineTo(u, v) : s.moveTo(u, v)));
  s.closePath();
  const b = Math.min(bevel, thick * 0.4);
  const g = new ExtrudeGeometry(s, { depth: thick - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -(thick - 2 * b) / 2);
  if (plane === 'side') g.rotateY(-Math.PI / 2);
  else g.rotateX(Math.PI / 2);
  return g;
}
