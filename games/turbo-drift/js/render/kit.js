// =============================================================
//  BODY KITS — bolt-on parts fitted to each car's real shape
// =============================================================
//  Every vehicle has its own body, so parts aren't hand-placed per car:
//  measureBody() reads the size + flank band from the paint, and probe()
//  casts rays at the built body to find where its surface is (the deck
//  under a wing, the bonnet under a scoop, the side under a skirt).
//  buildKit() then drops the parts on with the car view's own put().
//  Looks only: the physics never sees any of this.
// =============================================================
import { BoxGeometry, CylinderGeometry, TorusGeometry, SphereGeometry, BufferGeometry, Float32BufferAttribute } from 'three';
import { fin } from './carkit.js';

// size of the painted body: bbox + the band where the sides are widest (for stripes / numbers)
export function measureBody(meshes, CT) {
  let x1 = 0, y0 = 9, y1 = -9, z0 = 9, z1 = -9;
  const pts = [];
  for (const m of meshes) {
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      x1 = Math.max(x1, Math.abs(x));
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
      if (i % 2 === 0) pts.push(x, y, z);
    }
  }
  if (z1 < z0) return null;
  // the flank: points near full width in the middle of the car
  const zm0 = z0 + (z1 - z0) * 0.25;
  const zm1 = z1 - (z1 - z0) * 0.25;
  let b0 = 9, b1 = -9;
  for (let i = 0; i < pts.length; i += 3) {
    const z = pts[i + 2];
    if (z < zm0 || z > zm1 || Math.abs(pts[i]) < x1 * 0.88) continue;
    b0 = Math.min(b0, pts[i + 1]);
    b1 = Math.max(b1, pts[i + 1]);
  }
  if (b1 - b0 < 0.15) {
    b0 = y0 + (y1 - y0) * 0.15;
    b1 = y0 + (y1 - y0) * 0.55;
  }
  b0 = Math.max(b0, CT.wheelR * 0.75);
  return { x0: -x1, x1, y0, y1, z0, z1, b0, b1, zf: CT.a, zr: -CT.b };
}

// the built body's surface, found fast: every triangle is filed into a grid seen from above (for top)
// and from the side (for side), so a probe only tests the few triangles under that point
// top(x, z) = highest surface (null = nothing there), side(y, z) = outermost +x at that height
export function probe(meshes) {
  const G = 0.2;
  const up = new Map(); // "i,k" (x, z cells) → triangles
  const sd = new Map(); // "j,k" (y, z cells) → triangles
  const file = (map, a0, a1, b0, b1, t) => {
    for (let i = Math.floor(a0 / G); i <= Math.floor(a1 / G); i++)
      for (let k = Math.floor(b0 / G); k <= Math.floor(b1 / G); k++) {
        const key = i * 4096 + k;
        let l = map.get(key);
        if (!l) map.set(key, (l = []));
        l.push(t);
      }
  };
  for (const m of meshes) {
    const p = m.geometry.attributes.position;
    const ix = m.geometry.index;
    const n = ix ? ix.count : p.count;
    for (let i = 0; i < n; i += 3) {
      const t = new Float32Array(9);
      for (let k = 0; k < 3; k++) {
        const v = ix ? ix.getX(i + k) : i + k;
        t[k * 3] = p.getX(v);
        t[k * 3 + 1] = p.getY(v);
        t[k * 3 + 2] = p.getZ(v);
      }
      const xs = [t[0], t[3], t[6]], ys = [t[1], t[4], t[7]], zs = [t[2], t[5], t[8]];
      file(up, Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs), t);
      file(sd, Math.min(...ys), Math.max(...ys), Math.min(...zs), Math.max(...zs), t);
    }
  }
  // the value w of a triangle at (a, b) in its projection onto axes (A, B), or null if outside
  const at = (t, A, B, W, a, b) => {
    const a0 = t[A], b0 = t[B], a1 = t[3 + A], b1 = t[3 + B], a2 = t[6 + A], b2 = t[6 + B];
    const d = (b1 - b2) * (a0 - a2) + (a2 - a1) * (b0 - b2);
    if (Math.abs(d) < 1e-9) return null;
    const l0 = ((b1 - b2) * (a - a2) + (a2 - a1) * (b - b2)) / d;
    const l1 = ((b2 - b0) * (a - a2) + (a0 - a2) * (b - b2)) / d;
    const l2 = 1 - l0 - l1;
    if (l0 < -1e-6 || l1 < -1e-6 || l2 < -1e-6) return null;
    return l0 * t[W] + l1 * t[3 + W] + l2 * t[6 + W];
  };
  const best = (map, a, b, A, B, W) => {
    const l = map.get(Math.floor(a / G) * 4096 + Math.floor(b / G));
    let v = null;
    if (l) for (const t of l) {
      const w = at(t, A, B, W, a, b);
      if (w !== null && (v === null || w > v)) v = w;
    }
    return v;
  };
  return {
    top: (x, z) => best(up, x, z, 0, 2, 1),
    side: (y, z) => best(sd, y, z, 1, 2, 0),
  };
}

const CARBON = '#15151b';
const BLACK = '#08080b';
const ALU = '#9aa2b1';

// pick = { wing, front, ... } (core/looks.js), K = { put, paint, trim, chrome, lamp, D, P (paint probe), A (all-body probe), CT }
export function buildKit(pick, K) {
  const { put, paint, trim, chrome, lamp, D, P, A, CT } = K;
  const R = CT.wheelR;
  const hw = D.x1;
  const zl = D.z1 - D.z0;
  const box = (w, h, l) => new BoxGeometry(w, h, l);
  const topP = (x, z, d = D.b1) => P.top(x, z) ?? d;
  const topA = (x, z, d = D.b1) => A.top(x, z) ?? d;
  const sideA = (y, z, d = hw) => A.side(y, z) ?? d;
  const noseY = Math.max(0.07, D.y0 + 0.02);
  const parts = [];

  // ---- spoiler ----
  const w = pick.wing;
  if (w !== 'stock') {
    const zw = D.z0 + Math.min(0.32, zl * 0.08);
    const deck = topP(0, zw + 0.06);
    let clear = deck;
    for (const x of [-0.5, 0, 0.5]) clear = Math.max(clear, topA(x, zw));
    if (w === 'duck') {
      const y = topP(0, D.z0 + 0.16, deck);
      const ww = Math.max(0.6, Math.min(sideA(y - 0.04, D.z0 + 0.2) * 2 * 0.86, hw * 1.8));
      put(fin([[0, 0], [0.2, 0], [0.24, 0.08], [0.17, 0.07]], ww, 'side', 0.006).rotateY(Math.PI), paint, 0, y - 0.03, D.z0 + 0.22);
    } else {
      const big = w === 'mega';
      const span = Math.min(hw * 2 * (big ? 1.06 : 0.94), hw * 2 + 0.15);
      const chord = big ? 0.5 : 0.32;
      const lift = w === 'gt' ? 0.32 : w === 'swan' ? 0.42 : 0.62;
      const y = Math.max(deck + lift, clear + 0.09);
      const zc = zw - (big ? 0.12 : 0);
      put(box(span, 0.035, chord), trim, 0, y, zc, -0.1, 0, 0, CARBON);
      put(box(span * 0.98, 0.014, 0.05), trim, 0, y + 0.03, zc - chord * 0.45, -0.6, 0, 0, CARBON); // gurney lip
      if (big) put(box(span * 0.96, 0.025, chord * 0.45), trim, 0, y + 0.13, zc - chord * 0.32, -0.35, 0, 0, CARBON); // second element
      const ph = big ? 0.42 : 0.24;
      for (const sx of [-1, 1]) put(box(0.025, ph, chord * 1.15), trim, sx * span / 2, y + (big ? 0.05 : 0.02), zc, 0, 0, 0, CARBON); // end plates
      const postX = Math.min(0.42, span * 0.25);
      for (const sx of [-1, 1]) {
        const base = topP(sx * postX, zc, deck);
        if (w === 'swan') {
          // swan neck: the posts rise BEHIND and hook over the top of the wing
          const h = y + 0.07 - base;
          put(box(0.035, h, 0.07), trim, sx * postX, base + h / 2, zc - 0.04, 0, 0, 0, ALU);
          put(box(0.035, 0.03, 0.16), trim, sx * postX, y + 0.06, zc + 0.02, 0, 0, 0, ALU);
          put(box(0.035, 0.05, 0.03), trim, sx * postX, y + 0.035, zc + 0.09, 0, 0, 0, ALU);
        } else {
          const h = y - base;
          put(box(0.04, h, big ? 0.16 : 0.1), trim, sx * postX, base + h / 2, zc + 0.02, 0, 0, 0, CARBON);
        }
      }
    }
  }

  // ---- front: lip / splitter / canards ----
  const f = pick.front;
  if (f !== 'stock') {
    const zn = D.z1;
    const fw = Math.max(0.6, Math.min(sideA(noseY + 0.15, zn - 0.25) * 2, hw * 2) * (f === 'splitter' ? 0.98 : 0.88));
    if (f === 'lip' || f === 'canards') put(box(fw, 0.025, 0.14), trim, 0, noseY, zn - 0.05, 0, 0, 0, CARBON);
    if (f === 'splitter') {
      put(box(fw, 0.03, 0.34), trim, 0, noseY, zn - 0.08, 0, 0, 0, CARBON);
      for (const sx of [-1, 1]) put(box(0.02, 0.12, 0.02), trim, sx * fw * 0.3, noseY + 0.06, zn + 0.04, 0, 0, 0, ALU); // support rods
      for (const sx of [-1, 1]) put(box(0.02, 0.08, 0.3), trim, sx * fw / 2, noseY + 0.04, zn - 0.08, 0, 0, 0, CARBON); // end plates
    }
    if (f === 'canards') {
      for (const sx of [-1, 1])
        for (const [dy, ln] of [[0.12, 0.2], [0.24, 0.16]]) {
          const zc = zn - 0.18;
          const x = sideA(noseY + dy, zc, hw * 0.9);
          put(box(0.12, 0.012, ln), trim, sx * (x + 0.04), noseY + dy, zc, 0.15, sx * 0.35, sx * -0.2, CARBON);
        }
    }
  }

  // ---- side skirts / aero blades ----
  const s = pick.skirt;
  if (s !== 'stock') {
    const za = D.zr + R + 0.12;
    const zb = D.zf - R - 0.12;
    if (zb > za + 0.3) {
      const y = Math.max(0.09, D.y0 + 0.06);
      const x = sideA(y + 0.12, (za + zb) / 2, hw * 0.95);
      for (const sx of [-1, 1]) {
        put(box(0.07, 0.09, zb - za), paint, sx * (x - 0.01), y, (za + zb) / 2);
        put(box(0.08, 0.015, zb - za), trim, sx * (x + 0.005), y - 0.05, (za + zb) / 2, 0, 0, 0, CARBON);
        if (s === 'blades') {
          for (const z of [za, zb - 0.14]) put(fin([[0, 0], [0.14, 0], [0.06, 0.14]], 0.02, 'side'), trim, sx * (x + 0.04), y - 0.03, z, 0, 0, sx * 0.08, CARBON);
        }
      }
    }
  }

  // ---- arches: bolt-on flares (black, riveted) / widebody (painted) ----
  const a = pick.arch;
  if (a !== 'stock') {
    const wide = a === 'wide';
    const wx = CT.halfW - 0.16 * (R > 0.42 ? 1.45 : 1) + 0.13; // the outer face of the tyre
    const ring = new TorusGeometry(R + (wide ? 0.1 : 0.07), wide ? 0.075 : 0.05, 6, 22, Math.PI * 1.15);
    ring.rotateZ(-Math.PI * 0.075).rotateY(Math.PI / 2);
    ring.scale(wide ? 1.1 : 0.8, 1, 1);
    const rivet = new SphereGeometry(0.012, 5, 4);
    for (const az of [D.zf, D.zr])
      for (const sx of [-1, 1]) {
        const x = Math.max(wx, sideA(R + 0.12, az + (az > 0 ? -R : R) * 0.9, wx)) + (wide ? 0.015 : 0.0);
        put(ring, wide ? paint : trim, sx * x, R, az, 0, 0, 0, BLACK);
        if (!wide)
          for (let k = 0; k <= 6; k++) {
            const t = -0.08 * Math.PI + (k / 6) * Math.PI * 1.15;
            put(rivet, chrome, sx * (x + 0.045), R + Math.sin(t) * (R + 0.07), az + Math.cos(t) * (R + 0.07));
          }
      }
  }

  // ---- bonnet: scoop / vents / carbon ----
  const h = pick.hood;
  if (h !== 'stock') {
    const zh = Math.min(D.z1 - 0.35, (D.zf + D.z1) / 2 + 0.05);
    const zh2 = zh - 0.3;
    const y1 = topP(0, zh);
    const y2 = topP(0, zh2);
    const slope = Math.atan2(y2 - y1, 0.3); // the bonnet's tilt (up toward the windscreen)
    if (h === 'scoop') {
      // (tall, open end forward; built from its back edge, tilted down the bonnet)
      put(fin([[0, 0], [0.5, 0], [0.5, 0.1], [0.12, 0.06]], 0.42, 'side', 0.012), paint, 0, topP(0, zh - 0.4, y2) - 0.01, zh - 0.4, slope, 0, 0);
      put(box(0.36, 0.06, 0.012), trim, 0, y1 + 0.03, zh + 0.105, slope, 0, 0, BLACK); // the mouth
    }
    if (h === 'vents') {
      for (const sx of [-1, 1]) {
        const x = sx * Math.min(0.32, hw * 0.35);
        const y = topP(x, zh - 0.1);
        put(box(0.2, 0.01, 0.22), trim, x, y + 0.004, zh - 0.1, slope, 0, 0, BLACK);
        for (let k = 0; k < 4; k++) put(box(0.18, 0.016, 0.01), trim, x, y + 0.01, zh - 0.18 + k * 0.055, slope - 0.5, 0, 0, CARBON);
      }
    }
    if (h === 'carbon') {
      // a carbon panel draped over the bonnet's real surface (a probed grid)
      const nx = 8, nz = 8;
      const xs = Math.min(hw * 0.72, 0.75);
      const za = Math.max(D.zf - 0.2, D.z0 + zl * 0.55);
      const zb = D.z1 - 0.18;
      const g = [];
      const pt = [];
      for (let i = 0; i <= nx; i++)
        for (let j = 0; j <= nz; j++) {
          const x = -xs + (2 * xs * i) / nx;
          const z = za + ((zb - za) * j) / nz;
          pt.push([x, topP(x, z, null), z]);
        }
      const at = (i, j) => pt[i * (nz + 1) + j];
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < nz; j++) {
          const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
          if (q.some((p) => p[1] === null)) continue;
          // skip cells that hit the windscreen or a big step (not bonnet)
          const ys = q.map((p) => p[1]);
          if (Math.max(...ys) - Math.min(...ys) > 0.12) continue;
          for (const [a1, b1, c1] of [[0, 2, 1], [0, 3, 2]]) for (const p of [q[a1], q[b1], q[c1]]) g.push(p[0], p[1] + 0.006, p[2]);
        }
      if (g.length) {
        const geo = new BufferGeometry();
        geo.setAttribute('position', new Float32BufferAttribute(g, 3));
        geo.computeVertexNormals();
        put(geo, trim, 0, 0, 0, 0, 0, 0, CARBON);
      }
    }
  }

  // ---- roof: scoop / shark fin / light bar / rack ----
  const r = pick.roof;
  if (r !== 'stock') {
    // the roof = the highest point along the middle (glass counts: some cabins are all glass)
    let zr = 0, yr = -9;
    for (let k = 0; k <= 16; k++) {
      const z = D.z0 + (zl * k) / 16;
      const y = topA(0, z, -9);
      if (y > yr) (yr = y), (zr = z);
    }
    let zf = zr, zb = zr;
    while (zf < D.z1 && topA(0, zf + 0.05, -9) > yr - 0.06) zf += 0.05;
    while (zb > D.z0 && topA(0, zb - 0.05, -9) > yr - 0.06) zb -= 0.05;
    const rw = Math.min(sideA(yr - 0.04, (zf + zb) / 2, 0.5), hw * 0.9);
    const zm = (zf + zb) / 2;
    if (r === 'scoop') {
      put(fin([[0, 0], [0.36, 0], [0.36, 0.08], [0.1, 0.05]], 0.3, 'side', 0.01), paint, 0, topA(0, zf - 0.25, yr) - 0.01, zf - 0.42);
      put(box(0.24, 0.05, 0.01), trim, 0, topA(0, zf - 0.25, yr) + 0.035, zf - 0.055, 0, 0, 0, BLACK);
    }
    if (r === 'fin') put(fin([[0, 0], [0.22, 0], [0.02, 0.09]], 0.04, 'side', 0.01), paint, 0, topA(0, zb + 0.15, yr) - 0.005, zb + 0.05);
    if (r === 'bar') {
      const y = topA(0, zf - 0.06, yr) + 0.07;
      const bw = Math.min(1.15, rw * 1.7);
      put(box(bw, 0.07, 0.09), trim, 0, y, zf - 0.06, 0, 0, 0, BLACK);
      for (let k = 0; k < 4; k++) put(box(bw * 0.2, 0.05, 0.012), lamp, -bw * 0.36 + k * bw * 0.24, y, zf - 0.01, 0, 0, 0, '#f4f8ff');
      for (const sx of [-1, 1]) put(box(0.03, 0.08, 0.05), trim, sx * bw * 0.4, y - 0.06, zf - 0.08, 0, 0, 0, BLACK);
    }
    if (r === 'rack') {
      const y = yr + 0.07;
      const len = Math.max(0.6, zf - zb - 0.1);
      for (const sx of [-1, 1]) {
        put(box(0.03, 0.03, len), trim, sx * rw * 0.82, y, zm, 0, 0, 0, ALU);
        for (const z of [zm - len / 2 + 0.05, zm + len / 2 - 0.05]) put(box(0.03, 0.08, 0.03), trim, sx * rw * 0.82, y - 0.045, z, 0, 0, 0, BLACK);
      }
      for (let k = 0; k < 3; k++) put(box(rw * 1.7, 0.025, 0.03), trim, 0, y + 0.02, zm - len * 0.35 + k * len * 0.35, 0, 0, 0, ALU);
    }
  }

  // ---- exhaust: cannon / quad / side pipes ----
  const e = pick.exhaust;
  if (e !== 'stock') {
    const pipe = (rr, x, y, z, ry = 0) => {
      put(new CylinderGeometry(rr, rr * 0.92, 0.2, 16, 1, true).rotateX(Math.PI / 2), chrome, x, y, z, 0, ry, 0);
      put(new CylinderGeometry(rr * 0.85, rr * 0.85, 0.02, 14).rotateX(Math.PI / 2), trim, x + Math.sin(ry) * -0.08, y, z - Math.cos(ry) * 0.08, 0, ry, 0, '#020203');
    };
    const y = Math.max(0.2, D.y0 + 0.12);
    const zt = D.z0 + 0.02;
    if (e === 'cannon') pipe(0.085, 0, y, zt);
    if (e === 'quad') for (const x of [-0.32, -0.19, 0.19, 0.32]) pipe(0.05, x * Math.min(1, hw / 0.9), y, zt);
    if (e === 'side') {
      const z = D.zr + R + 0.3;
      for (const sx of [-1, 1]) pipe(0.05, sx * (sideA(0.25, z, hw) + 0.02), Math.max(0.16, D.y0 + 0.06), z, sx * -1.35);
    }
  }
  return parts;
}
