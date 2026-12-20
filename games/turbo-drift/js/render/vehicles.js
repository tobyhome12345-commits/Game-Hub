// =============================================================
//  VEHICLE MODELS — a detailed body for every car but the Aurora
//  (whose model lives in car.js), built with the same tools
// =============================================================
//  Faces +z, local +x = LEFT, y = up. Each builder:
//   • lofts its body with makeShell() (carkit.js): its own stations,
//     roundness (NT / NB) and wheel arches cut where ITS wheels are
//   • adds a cabin loft (glass + painted pillars / roof) or panels
//   • adds the details: lights, grilles, intakes, vents, seams,
//     handles, mirrors, wings, bars, stacks, jet pods, fins…
//  Parts go through k.put(geo, mat, x, y, z, rx, ry, rz, colour)
//  (car.js merges them into one mesh per material).
//  k = { put, T, paint, glass, chrome, trim, lamp, tail, rev, well }
//  A builder returns where the lights go + wheel looks:
//    heads   [[x, y, z]]     headlights (beams + flares)
//    tails   [[x, y, z]]     tail-light flares
//    nozzles [[x, y, z, r]]  jet nozzles (flames, jets only)
//    axles   [z…]            extra (dummy) rear axles, e.g. a tandem
//    wheel   { … }           rim style for car.js (see WHEEL there)
//  A new vehicle = a new entry in BUILDERS (one per CARS id).
// =============================================================

import { BoxGeometry, CylinderGeometry, ConeGeometry, SphereGeometry, TorusGeometry, OctahedronGeometry, BufferGeometry, Color, Vector3, Quaternion } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeShell, framed, archLiner, rod, tube, latheZ, fin } from './carkit.js';

const box = (w, h, d) => new BoxGeometry(w, h, d);
// a soft-edged box (r = corner radius)
const rb = (w, h, d, r = 0.03, s = 2) => new RoundedBoxGeometry(w, h, d, s, Math.max(0.001, Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002)));
const cylZ = (r0, r1, len, seg = 16, open = false) => new CylinderGeometry(r1, r0, len, seg, 1, open).rotateX(Math.PI / 2); // r0 at the back, r1 at the front
const cylX = (r, len, seg = 16) => new CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
const disc = (r, seg = 20) => new CylinderGeometry(r, r, 0.012, seg).rotateX(Math.PI / 2);

// colours
const DARK = '#08080b';
const PLASTIC = '#101015';
const CARBON = '#141419';
const GAP = '#020203';
const CHROME = '#d8dbe6';
const STEEL = '#5a5e68';
const PLATE = '#e9e9e2';
const HEAD = new Color('#eef6ff').multiplyScalar(2.4);
const DRL = new Color('#cfe8ff').multiplyScalar(1.8);
const AMBER = new Color('#ffa52a').multiplyScalar(1.5);
const EBLUE = new Color('#38c8ff').multiplyScalar(1.8);
const WARM = new Color('#fff1d2').multiplyScalar(2.2);

// ---------- shared pieces ----------
// a cabin geometry (2 groups: 0 glass, 1 paint) split into the two bins
function cabinPut(k, geo) {
  const idx = geo.index.array;
  geo.groups.forEach((gr, i) => {
    if (!gr.count) return;
    const g = new BufferGeometry();
    g.setAttribute('position', geo.attributes.position);
    g.setAttribute('normal', geo.attributes.normal);
    g.setIndex(Array.from(idx.subarray(gr.start, gr.start + gr.count)));
    k.put(g, i ? k.paint : k.glass);
  });
}
// the lofted body + dark wheel wells + arch lips (paint) or flares (plastic)
function shellPut(k, sh, o = {}) {
  const [g, cap] = sh.geometry(o.rows, o.cols);
  k.put(g, k.paint);
  k.put(cap, k.paint);
  const A = o.arches;
  if (!A) return;
  for (const az of A.axles)
    for (const sx of [-1, 1]) {
      k.put(archLiner(az, A.y, A.r - 0.01, sx * (A.x - 0.15), sx * (A.out ?? sh.at(az)[1] + 0.04)), k.well);
      const lipX = sx * (sh.at(az)[1] - 0.012 + (o.flare ? 0.03 : 0));
      if (o.flare) k.put(new TorusGeometry(A.r + 0.02, o.flare, 6, 30, Math.PI + 0.5), k.trim, lipX, A.y, az, 0, Math.PI / 2, -0.25, PLASTIC);
      else k.put(new TorusGeometry(A.r, 0.022, 6, 28, Math.PI + 0.5), k.paint, lipX, A.y, az, 0, Math.PI / 2, -0.25);
    }
}
// a panel gap running up the side at z, from y0 to y1 (both sides)
function seam(k, sh, z, y0, y1, n = 6, lean = 0) {
  for (const sx of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const y = y0 + ((y1 - y0) * i) / n;
      const zz = z + lean * (y - y0);
      pts.push([sx * (sh.side(zz, y) + 0.002), y, zz]);
    }
    for (let i = 0; i < n; i++) k.put(rod(pts[i], pts[i + 1], 0.0045, 5, true), k.trim, 0, 0, 0, 0, 0, 0, GAP);
  }
}
// a thin strip hugging the side at height y from z0 to z1 (both sides): accent lines, LED sills, creases
function strip(k, sh, z0, z1, y, mat, col, r = 0.006, n = 16, out = 0.003) {
  for (const sx of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const z = z0 + ((z1 - z0) * i) / n;
      pts.push([sx * (sh.side(z, y) + out), y, z]);
    }
    for (let i = 0; i < n; i++) k.put(rod(pts[i], pts[i + 1], r, 5, true), mat, 0, 0, 0, 0, 0, 0, col);
  }
}
// a door handle (both sides)
function handles(k, sh, z, y, col = CHROME) {
  for (const sx of [-1, 1]) {
    const x = sh.side(z, y);
    k.put(rb(0.03, 0.035, 0.15, 0.012), k.trim, sx * (x + 0.006), y, z, 0, 0, 0, col);
  }
}
// wing mirrors on a short stalk (both sides)
function mirrors(k, x, y, z, s = 1, stalk = 0.07) {
  for (const sx of [-1, 1]) {
    k.put(rb(0.05 * s, 0.03 * s, 0.06 * s, 0.01), k.trim, sx * (x - stalk * 0.5), y - 0.02 * s, z, 0, 0, 0, CARBON);
    k.put(rb(0.17 * s, 0.1 * s, 0.11 * s, 0.035 * s), k.paint, sx * (x + 0.03 * s), y + 0.02 * s, z, 0, sx * 0.12, 0);
    k.put(box(0.13 * s, 0.07 * s, 0.01), k.trim, sx * (x + 0.035 * s), y + 0.02 * s, z - 0.058 * s, 0, sx * 0.12, 0, '#9aa4b8');
  }
}
// a number plate with a dark recess (front: dir 1, rear: dir -1)
function plate(k, y, z, dir, w = 0.42, h = 0.1) {
  k.put(box(w + 0.04, h + 0.04, 0.012), k.trim, 0, y, z, 0, 0, 0, DARK);
  k.put(box(w, h, 0.01), k.trim, 0, y, z + dir * 0.006, 0, 0, 0, PLATE);
}
// a grille: a frame + slats across it
function grille(k, x, y, z, w, h, slats, o = {}) {
  const frame = o.frame ?? CHROME;
  const t = o.t ?? 0.03;
  k.put(box(w, h, 0.03), k.trim, x, y, z - 0.01, o.rx || 0, 0, 0, DARK);
  if (frame) {
    k.put(rb(w + t * 2, t, 0.05, t * 0.4), k.trim, x, y + h / 2 + t / 2, z, o.rx || 0, 0, 0, frame);
    k.put(rb(w + t * 2, t, 0.05, t * 0.4), k.trim, x, y - h / 2 - t / 2, z, o.rx || 0, 0, 0, frame);
    for (const sx of [-1, 1]) k.put(rb(t, h, 0.05, t * 0.4), k.trim, x + sx * (w / 2 + t / 2), y, z, o.rx || 0, 0, 0, frame);
  }
  for (let i = 1; i <= slats; i++) {
    const yy = y - h / 2 + (h * i) / (slats + 1);
    k.put(box(w, o.slatH ?? 0.012, 0.025), k.trim, x, yy, z, o.rx || 0, 0, 0, o.slat ?? STEEL);
  }
}
// louvres: n thin dark slats across a top surface following sh.top
function louvres(k, sh, z0, z1, n, w, x = 0, col = DARK) {
  for (let i = 0; i < n; i++) {
    const z = z0 + ((z1 - z0) * (i + 0.5)) / n;
    k.put(box(w, 0.012, ((z1 - z0) / n) * 0.55), k.trim, x, sh.top(z, Math.abs(x) + w / 2) + 0.004, z, -0.18, 0, 0, col);
  }
}
// a round lamp: housing + chrome ring + glowing face, facing +z (rx tilts it)
function roundLamp(k, x, y, z, r, face, rx = 0, ry = 0, dir = 1, ring = CHROME) {
  k.put(cylZ(r, r, 0.08, 18), k.trim, x, y, z - dir * 0.02, rx, ry, 0, DARK);
  k.put(new TorusGeometry(r, 0.012, 6, 22), k.trim, x, y, z + dir * 0.02, rx, ry, 0, ring);
  k.put(disc(r * 0.82, 18), face === 'tail' ? k.tail : k.lamp, x, y, z + dir * 0.022, rx, ry, 0, face === 'tail' ? null : face);
}

// rivets round a wheel arch (bolt-on overfenders), both sides
function rivets(k, sh, az, y, r, n = 9, col = CHROME) {
  for (const sx of [-1, 1])
    for (let i = 0; i < n; i++) {
      const a = -0.15 + ((Math.PI + 0.3) * i) / (n - 1);
      const z = az + Math.cos(a) * r;
      const yy = y + Math.sin(a) * r;
      k.put(new SphereGeometry(0.014, 6, 4), k.trim, sx * (sh.side(z, Math.max(0.2, yy)) + 0.05), yy, z, 0, 0, 0, col);
    }
}
// a stripe lying on the top surface (hood / deck), from z0 to z1 at x (both sides of the middle when x > 0)
function topStripe(k, sh, z0, z1, x, w, col, n = 14) {
  for (const sx of x ? [-1, 1] : [1])
    for (let i = 0; i < n; i++) {
      const za = z0 + ((z1 - z0) * i) / n;
      const zb = z0 + ((z1 - z0) * (i + 1)) / n;
      const ya = sh.top(za, Math.abs(x) + w / 2) + 0.003;
      const yb = sh.top(zb, Math.abs(x) + w / 2) + 0.003;
      const L = Math.hypot(zb - za, yb - ya);
      k.put(box(w, 0.006, L + 0.004), k.trim, sx * x, (ya + yb) / 2, (za + zb) / 2, -Math.atan2(yb - ya, zb - za), 0, 0, col);
    }
}

// ======================================================================
const BUILDERS = {
  // ---- Interceptor: a black-and-white police muscle sedan (light bar, push bar, spotlight) ----
  cop(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const AR = R + 0.09;
    const A = { axles: [T.a, -T.b], y: R, r: AR, x: T.halfW - 0.4 };
    const sh = makeShell({
      smooth: 'mono', NT: 3.2, NB: 6, arches: A,
      keys: [
        [-2.25, 0.8, 0.3, 0.74, 0.8, 0],
        [-2.16, 0.9, 0.22, 0.8, 0.86, 0],
        [-1.7, 0.95, 0.2, 0.82, 0.88, 0.05],
        [-1.2, 0.96, 0.19, 0.8, 0.87, 0.06],
        [-0.5, 0.95, 0.19, 0.77, 0.84, 0.03],
        [0.4, 0.95, 0.19, 0.76, 0.82, 0.02],
        [1.3, 0.96, 0.19, 0.77, 0.8, 0.06],
        [1.75, 0.94, 0.2, 0.74, 0.76, 0.03],
        [2.08, 0.88, 0.22, 0.64, 0.66, 0],
        [2.25, 0.76, 0.27, 0.52, 0.54, 0],
      ],
    });
    shellPut(k, sh, { arches: A, flare: 0.03 });
    cabinPut(k, sh.cabin([
      [-1.7, 0.82, 0.6, 0.88],
      [-1.3, 0.84, 0.66, 1.2],
      [-0.75, 0.85, 0.68, 1.4],
      [-0.1, 0.85, 0.69, 1.44],
      [0.4, 0.86, 0.68, 1.4],
      [0.95, 0.88, 0.66, 1.06],
      [1.25, 0.89, 0.64, 0.8],
    ], { smooth: 'mono', tumble: 0.03, paint: framed({ roof: [-1.1, 0.45], pillars: [[-1.7, -1.2], [-0.36, -0.22]] }) }));
    // livery: white doors + roof (the paint), black fenders, bonnet, boot and sills
    const BLACK = '#0b0c10';
    const panel = (z0, z1, y0, y1, col, n = 10) => {
      for (const sx of [-1, 1])
        for (let i = 0; i < n; i++)
          for (let r = 0; r < 3; r++) {
            const za = z0 + ((z1 - z0) * i) / n;
            const zb = z0 + ((z1 - z0) * (i + 1)) / n;
            const ya = y0 + ((y1 - y0) * r) / 3;
            const yb = y0 + ((y1 - y0) * (r + 1)) / 3;
            const zm = (za + zb) / 2;
            const ym = (ya + yb) / 2;
            const ok = A.axles.every((az) => Math.hypot(zm - az, ym - R) > AR + 0.05);
            if (ok) put(box(0.006, yb - ya + 0.004, zb - za + 0.004), trim, sx * (sh.side(zm, ym) + 0.004), ym, zm, 0, 0, 0, col);
          }
    };
    panel(1.22, 2.18, 0.26, 0.74, BLACK, 12);
    panel(-2.16, -1.24, 0.26, 0.76, BLACK, 12);
    topStripe(k, sh, 1.3, 2.18, 0, 1.5, BLACK, 12);
    topStripe(k, sh, -2.14, -1.78, 0, 1.5, BLACK, 5);
    strip(k, sh, -1.2, 1.2, 0.27, trim, BLACK, 0.035, 20, 0.004);
    // a gold star badge on each front door + a blue stripe under the windows
    for (const sx of [-1, 1]) {
      const x = sh.side(0.45, 0.52) + 0.008;
      put(cylX(0.15, 0.008, 5), trim, sx * x, 0.53, 0.45, 0, 0, 0, '#e8b83a');
      put(cylX(0.08, 0.01, 16), trim, sx * (x + 0.002), 0.53, 0.45, 0, 0, 0, '#1b3a8a');
    }
    strip(k, sh, -1.22, 1.22, 0.64, trim, '#1b3a8a', 0.014, 20, 0.005);
    seam(k, sh, 0.92, 0.24, 0.78, 6, -0.12);
    seam(k, sh, -0.25, 0.24, 0.8, 6);
    seam(k, sh, -1.22, 0.24, 0.8, 6, 0.1);
    handles(k, sh, 0.62, 0.72, DARK);
    handles(k, sh, -0.5, 0.74, DARK);
    mirrors(k, 0.92, 0.94, 0.98, 0.9, 0.08);
    // the light bar: a dark base, red on one side, blue on the other, white takedown lamps in the middle
    put(rb(1.3, 0.07, 0.3, 0.025), trim, 0, 1.47, -0.12, 0, 0, 0, '#16161c');
    for (const sx of [-1, 1]) {
      put(rb(0.52, 0.09, 0.24, 0.03), sx > 0 ? k.sirenR : k.sirenB, sx * 0.34, 1.54, -0.12);
      put(box(0.02, 0.1, 0.25), trim, sx * 0.075, 1.54, -0.12, 0, 0, 0, '#16161c');
      put(rod([sx * 0.6, 1.44, -0.12], [sx * 0.62, 1.42, -0.12], 0.012, 5), trim, 0, 0, 0, 0, 0, 0, DARK);
    }
    put(box(0.13, 0.06, 0.2), lamp, 0, 1.53, -0.12, 0, 0, 0, HEAD);
    // spotlight on the driver's A-pillar + antennas
    put(cylZ(0.06, 0.06, 0.14, 12, false), chrome, 0.86, 1.08, 0.9);
    put(disc(0.05, 12), lamp, 0.86, 1.08, 0.975, 0, 0, 0, HEAD);
    put(rod([0.3, 1.43, -0.9], [0.32, 1.85, -1.0], 0.005, 5), trim, 0, 0, 0, 0, 0, 0, DARK);
    put(rod([-0.3, 1.2, -1.75], [-0.32, 1.62, -1.85], 0.005, 5), trim, 0, 0, 0, 0, 0, 0, DARK);
    // front: lamps, a black grille, the push bar (bull bar) with two red/blue flashers
    const heads = [];
    for (const sx of [-1, 1]) {
      const z = 2.1;
      const y = sh.top(z, 0.6) + 0.004;
      put(rb(0.4, 0.06, 0.16, 0.015), trim, sx * 0.6, y - 0.025, z, -0.45, sx * 0.12, 0, DARK);
      put(box(0.3, 0.035, 0.1), lamp, sx * 0.62, y - 0.01, z + 0.02, -0.45, sx * 0.12, 0, HEAD);
      heads.push([sx * 0.6, y - 0.02, z + 0.16]);
    }
    grille(k, 0, 0.42, 2.26, 0.9, 0.16, 4, { frame: DARK, slat: '#22222a' });
    for (const sx of [-1, 1]) {
      put(rod([sx * 0.42, 0.2, 2.24], [sx * 0.42, 0.66, 2.36], 0.025, 8), trim, 0, 0, 0, 0, 0, 0, BLACK);
      put(box(0.14, 0.05, 0.03), sx > 0 ? k.sirenR : k.sirenB, sx * 0.24, 0.56, 2.36);
    }
    put(rod([-0.46, 0.62, 2.35], [0.46, 0.62, 2.35], 0.025, 8), trim, 0, 0, 0, 0, 0, 0, BLACK);
    put(rod([-0.46, 0.3, 2.28], [0.46, 0.3, 2.28], 0.025, 8), trim, 0, 0, 0, 0, 0, 0, BLACK);
    put(box(1.7, 0.04, 0.2), trim, 0, 0.2, 2.2, 0, 0, 0, '#1a1a20');
    plate(k, 0.3, 2.29, 1, 0.34, 0.08);
    // rear: lamps, boot spoiler lip, twin exhausts
    const tails = [];
    for (const sx of [-1, 1]) {
      put(rb(0.42, 0.13, 0.04, 0.02), trim, sx * 0.58, 0.7, -2.22, 0, 0, 0, '#22050a');
      put(box(0.36, 0.09, 0.02), tail, sx * 0.58, 0.7, -2.24);
      put(box(0.08, 0.04, 0.02), rev, sx * 0.3, 0.7, -2.24);
      tails.push([sx * 0.58, 0.7, -2.3]);
      put(cylZ(0.055, 0.055, 0.2, 14, true), chrome, sx * 0.5, 0.25, -2.22);
      put(disc(0.045, 12), trim, sx * 0.5, 0.25, -2.31, 0, 0, 0, GAP);
    }
    put(rb(1.5, 0.03, 0.1, 0.012), trim, 0, sh.top(-2.05, 0.3) + 0.02, -2.05, 0, 0, 0, BLACK);
    plate(k, 0.48, -2.25, -1, 0.34, 0.08);
    put(box(1.5, 0.04, 0.24), trim, 0, 0.21, -2.12, 0.15, 0, 0, '#1a1a20');
    return { heads, tails, wheel: { spokes: 6, spoke: '#2a2c34', lip: '#16161c', caliper: '#c8c8d0' } };
  },
  // ---- Pip: a tiny tall hot hatch (round lamps, flared arches, big rear spoiler) ----
  pip(k) {
    const { put, T, paint, glass, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const AR = R + 0.08;
    const A = { axles: [T.a, -T.b], y: R, r: AR, x: T.halfW - 0.38 };
    const sh = makeShell({
      smooth: 'mono', NT: 3.2, NB: 7, arches: A,
      keys: [
        [-1.86, 0.74, 0.32, 0.74, 0.8, 0],
        [-1.82, 0.8, 0.24, 0.8, 0.86, 0],
        [-1.7, 0.835, 0.2, 0.83, 0.89, 0.02],
        [-1.34, 0.85, 0.19, 0.83, 0.9, 0.05],
        [-0.9, 0.84, 0.19, 0.82, 0.88, 0.03],
        [-0.2, 0.83, 0.19, 0.8, 0.86, 0.01],
        [0.5, 0.835, 0.19, 0.78, 0.84, 0.02],
        [0.98, 0.85, 0.19, 0.76, 0.83, 0.05],
        [1.35, 0.835, 0.2, 0.7, 0.78, 0.04],
        [1.62, 0.8, 0.22, 0.6, 0.69, 0.02],
        [1.78, 0.72, 0.26, 0.5, 0.58, 0],
        [1.86, 0.52, 0.32, 0.44, 0.5, 0],
      ],
    });
    shellPut(k, sh, { arches: A, flare: 0.045 });
    cabinPut(k, sh.cabin([
      [-1.8, 0.72, 0.6, 0.87],
      [-1.7, 0.74, 0.6, 1.12],
      [-1.5, 0.76, 0.6, 1.3],
      [-1.2, 0.77, 0.61, 1.36],
      [-0.2, 0.77, 0.61, 1.37],
      [0.25, 0.78, 0.6, 1.3],
      [0.62, 0.79, 0.62, 1.1],
      [1.0, 0.8, 0.66, 0.9],
      [1.18, 0.8, 0.7, 0.82],
    ], { smooth: 'mono', tumble: 0.025, paint: framed({ roof: [-1.48, 0.2], pillars: [[-1.8, -1.32], [-0.44, -0.32]] }) }));
    // doors + handles + side skirts
    seam(k, sh, 0.6, 0.24, 0.8, 6, -0.08);
    seam(k, sh, -0.62, 0.24, 0.81, 6);
    handles(k, sh, -0.5, 0.74);
    for (const sx of [-1, 1]) {
      put(rb(0.06, 0.08, 1.2, 0.025), trim, sx * 0.83, 0.24, -0.02, 0, 0, 0, PLASTIC); // skirt
      put(rb(0.012, 0.03, 0.07, 0.01), lamp, sx * (sh.side(0.75, 0.62) + 0.006), 0.62, 0.75, 0, 0, 0, AMBER); // side repeater
      put(cylX(0.045, 0.012), trim, sx * (sh.side(-1.0, 0.7) + 0.004), 0.7, -1.0, 0, 0, 0, STEEL); // fuel cap
    }
    mirrors(k, 0.82, 0.92, 0.8, 0.85);
    // front: round headlamps, grille, bumper with fog lamps, hood scoop
    const heads = [];
    for (const sx of [-1, 1]) {
      roundLamp(k, sx * 0.52, 0.56, 1.765, 0.115, HEAD, -0.42);
      put(new TorusGeometry(0.075, 0.008, 5, 18), lamp, sx * 0.52, 0.56, 1.79, -0.42, 0, 0, DRL); // LED halo
      heads.push([sx * 0.52, 0.56, 1.83]);
      roundLamp(k, sx * 0.58, 0.3, 1.9, 0.045, WARM, 0);
    }
    grille(k, 0, 0.5, 1.84, 0.52, 0.1, 2, { frame: CHROME, rx: -0.3, t: 0.018 });
    put(rb(1.58, 0.2, 0.16, 0.06), trim, 0, 0.3, 1.82, 0, 0, 0, PLASTIC); // bumper
    put(box(0.86, 0.07, 0.04), trim, 0, 0.27, 1.9, 0, 0, 0, DARK); // lower intake
    for (let i = -3; i <= 3; i++) put(box(0.012, 0.06, 0.03), trim, i * 0.12, 0.27, 1.91, 0, 0, 0, STEEL);
    put(box(1.2, 0.025, 0.12), trim, 0, 0.2, 1.84, 0, 0, 0, CARBON); // lip
    plate(k, 0.4, 1.905, 1, 0.34, 0.08);
    put(rb(0.4, 0.05, 0.36, 0.02), paint, 0, sh.top(1.28, 0) + 0.015, 1.28, -0.06, 0, 0); // hood scoop
    put(box(0.3, 0.03, 0.02), trim, 0, sh.top(1.28, 0) + 0.025, 1.47, 0, 0, 0, DARK);
    for (const sx of [-1, 1]) put(rod([sx * 0.04, 0.88, 1.0], [sx * 0.42, 0.88, 0.96], 0.008, 5), trim, 0, 0, 0, 0, 0, 0, DARK); // wipers
    // roof: spoiler + shark-fin antenna
    put(rb(1.24, 0.045, 0.34, 0.02), paint, 0, 1.38, -1.6, 0.1, 0, 0);
    for (const sx of [-1, 1]) put(fin([[-1.78, 1.3], [-1.44, 1.35], [-1.44, 1.39], [-1.78, 1.42]], 0.025), paint, sx * 0.62, 0, 0);
    put(rb(0.04, 0.08, 0.18, 0.02), trim, 0, 1.4, -1.08, 0, 0, 0, DARK);
    // rear: corner tail lamps, high brake light, bumper, diffuser, centre exhaust, wiper
    for (const sx of [-1, 1]) {
      put(rb(0.22, 0.24, 0.06, 0.03), trim, sx * 0.62, 0.66, -1.84, 0, 0, 0, DARK);
      put(box(0.16, 0.035, 0.02), tail, sx * 0.62, 0.74, -1.875);
      put(box(0.16, 0.035, 0.02), tail, sx * 0.62, 0.66, -1.875);
      put(box(0.035, 0.18, 0.02), tail, sx * 0.71, 0.68, -1.875);
      put(box(0.1, 0.03, 0.02), rev, sx * 0.6, 0.58, -1.875);
    }
    put(box(0.5, 0.025, 0.02), tail, 0, 1.34, -1.78);
    put(rb(1.6, 0.2, 0.16, 0.06), trim, 0, 0.32, -1.82, 0, 0, 0, PLASTIC);
    put(box(1.0, 0.05, 0.2), trim, 0, 0.21, -1.84, 0.25, 0, 0, CARBON);
    for (let i = -2; i <= 2; i++) if (i) put(box(0.015, 0.08, 0.16), trim, i * 0.16, 0.24, -1.88, 0.25, 0, 0, CARBON);
    put(cylZ(0.075, 0.075, 0.16, 16, true), chrome, 0, 0.26, -1.9);
    put(disc(0.06, 14), trim, 0, 0.26, -1.885, 0, 0, 0, GAP);
    plate(k, 0.5, -1.86, -1, 0.34, 0.08);
    put(rod([0, 1.0, -1.74], [0.28, 1.14, -1.64], 0.008, 5), trim, 0, 0, 0, 0, 0, 0, DARK);
    return { heads, tails: [[0.62, 0.7, -1.95], [-0.62, 0.7, -1.95]], wheel: { spokes: 6, spoke: '#c9ccd6', caliper: '#ffd21e' } };
  },

  // ---- Vandal V8: a sharp mid-engined wedge (louvred deck, quad tail lamps, wing) ----
  vandal(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const AR = R + 0.09;
    const A = { axles: [T.a, -T.b], y: R, r: AR, x: T.halfW - 0.38 };
    const sh = makeShell({
      smooth: 'mono', NT: 3.4, NB: 7, arches: A,
      keys: [
        [-2.26, 0.9, 0.3, 0.8, 0.86, 0],
        [-2.2, 0.97, 0.21, 0.85, 0.91, 0],
        [-1.9, 0.99, 0.18, 0.87, 0.92, 0.05],
        [-1.2, 1.0, 0.17, 0.86, 0.92, 0.09],
        [-0.6, 0.97, 0.17, 0.8, 0.89, 0.05],
        [0.0, 0.95, 0.17, 0.74, 0.82, 0.02],
        [0.6, 0.95, 0.17, 0.68, 0.74, 0.03],
        [1.42, 0.97, 0.17, 0.6, 0.66, 0.07],
        [1.9, 0.95, 0.17, 0.49, 0.54, 0.04],
        [2.15, 0.87, 0.18, 0.39, 0.44, 0.01],
        [2.26, 0.68, 0.22, 0.31, 0.35, 0],
      ],
    });
    shellPut(k, sh, { arches: A });
    cabinPut(k, sh.cabin([
      [-1.02, 0.78, 0.55, 0.92],
      [-0.78, 0.8, 0.58, 1.08],
      [-0.42, 0.82, 0.6, 1.16],
      [0.08, 0.82, 0.6, 1.16],
      [0.45, 0.83, 0.62, 1.03],
      [0.85, 0.86, 0.66, 0.83],
      [1.06, 0.87, 0.7, 0.73],
    ], { smooth: 'mono', tumble: 0.02, paint: framed({ roof: [-0.74, 0.3], pillars: [[-1.02, -0.6]] }) }));
    seam(k, sh, 0.95, 0.24, 0.72, 6, -0.12);
    seam(k, sh, -0.58, 0.24, 0.82, 6);
    for (const sx of [-1, 1]) {
      // NACA-style side intake ahead of the rear wheel + its strakes
      const z = -0.72;
      const x = sh.side(z, 0.58);
      put(rb(0.05, 0.2, 0.42, 0.04), trim, sx * (x - 0.012), 0.58, z, 0, sx * 0.1, 0, GAP);
      for (let i = 0; i < 3; i++) put(box(0.02, 0.012, 0.38), trim, sx * (x - 0.002), 0.52 + i * 0.06, z, 0, sx * 0.1, 0, CARBON);
      put(rb(0.06, 0.07, 1.6, 0.025), trim, sx * 0.97, 0.22, 0.1, 0, 0, 0, CARBON); // skirt
    }
    mirrors(k, 0.92, 0.88, 0.62, 0.9, 0.09);
    // engine deck: louvres over the V8 + twin turbo glow slots
    louvres(k, sh, -2.05, -1.1, 9, 0.9);
    for (const sx of [-1, 1]) put(rb(0.14, 0.04, 0.5, 0.015), trim, sx * 0.62, sh.top(-1.55, 0.62) + 0.01, -1.55, 0, 0, 0, CARBON);
    // front: slim light pods, lower grille, splitter, hood vents
    const heads = [];
    for (const sx of [-1, 1]) {
      const z = 2.02;
      const y = sh.top(z, 0.6) + 0.004;
      put(rb(0.46, 0.05, 0.2, 0.02), trim, sx * 0.6, y, z, -0.3, sx * 0.18, 0, DARK);
      put(box(0.4, 0.016, 0.02), lamp, sx * 0.6, y + 0.012, z + 0.09, -0.3, sx * 0.18, 0, HEAD);
      put(box(0.4, 0.01, 0.01), lamp, sx * 0.6, y - 0.012, z + 0.096, -0.3, sx * 0.18, 0, DRL);
      put(box(0.12, 0.02, 0.02), lamp, sx * 0.86, 0.3, 2.06, 0, sx * 0.5, 0, AMBER);
      heads.push([sx * 0.6, y, z + 0.12]);
      put(box(0.22, 0.01, 0.18), trim, sx * 0.3, sh.top(1.62, 0.3) + 0.004, 1.62, -0.2, 0, 0, DARK); // hood vents
    }
    grille(k, 0, 0.27, 2.2, 1.1, 0.1, 3, { frame: null, slat: CARBON });
    put(box(1.7, 0.03, 0.3), trim, 0, 0.18, 2.12, 0, 0, 0, CARBON);
    plate(k, 0.33, 2.25, 1, 0.34, 0.08);
    // rear: louvred tail panel, quad lamps, quad pipes, diffuser, wing
    put(box(1.7, 0.36, 0.03), trim, 0, 0.62, -2.255, 0, 0, 0, DARK);
    for (let i = 0; i < 5; i++) put(box(1.7, 0.01, 0.02), trim, 0, 0.47 + i * 0.07, -2.27, 0, 0, 0, CARBON);
    const tails = [];
    for (const sx of [-1, 1])
      for (const ox of [0.5, 0.75]) {
        put(rb(0.2, 0.11, 0.04, 0.015), trim, sx * ox, 0.66, -2.265, 0, 0, 0, '#2a0508');
        put(box(0.17, 0.08, 0.02), tail, sx * ox, 0.66, -2.285);
        tails.push([sx * ox, 0.66, -2.35]);
      }
    for (const sx of [-1, 1]) put(box(0.12, 0.04, 0.02), rev, sx * 0.25, 0.66, -2.285);
    plate(k, 0.44, -2.29, -1, 0.34, 0.08);
    put(box(1.4, 0.05, 0.36), trim, 0, 0.22, -2.1, 0, 0, 0, CARBON);
    for (let i = -3; i <= 3; i++) put(box(0.018, 0.12, 0.3), trim, i * 0.2, 0.27, -2.14, 0.22, 0, 0, CARBON);
    for (const sx of [-1, 1])
      for (const ox of [0.1, 0.24]) {
        put(cylZ(0.05, 0.05, 0.16, 14, true), chrome, sx * ox, 0.34, -2.28);
        put(disc(0.04, 12), trim, sx * ox, 0.34, -2.265, 0, 0, 0, GAP);
      }
    put(fin([[0.9, -2.0], [-0.9, -2.0], [-0.92, -2.34], [0.92, -2.34]], 0.04, 'flat'), trim, 0, 1.18, 0, 0, 0, 0, CARBON);
    for (const sx of [-1, 1]) {
      put(fin([[-1.9, 1.06], [-2.38, 1.08], [-2.4, 1.3], [-2.0, 1.28]], 0.03), trim, sx * 0.93, 0, 0, 0, 0, 0, CARBON);
      put(fin([[-1.8, 0.88], [-2.0, 0.88], [-2.22, 1.17], [-2.08, 1.17]], 0.035), paint, sx * 0.42, 0, 0);
    }
    return { heads, tails, wheel: { spokes: 5, spoke: '#16171c', lip: '#3a3d46', caliper: '#ff7a1a', twin: true } };
  },

  // ---- Zenith X: a hypercar with fender pods, a teardrop canopy, spine fin + swan-neck wing ----
  zenith(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const AR = R + 0.09;
    const A = { axles: [T.a, -T.b], y: R, r: AR, x: T.halfW - 0.38 };
    const sh = makeShell({
      NT: 2.3, NB: 5, arches: A,
      keys: [
        [-2.36, 0.86, 0.3, 0.7, 0.74, 0],
        [-2.3, 0.98, 0.22, 0.8, 0.82, 0],
        [-2.0, 1.03, 0.17, 0.84, 0.8, 0.1],
        [-1.34, 1.04, 0.15, 0.84, 0.76, 0.13],
        [-0.7, 1.0, 0.15, 0.76, 0.74, 0.06],
        [0.0, 0.97, 0.15, 0.66, 0.7, 0.02],
        [0.7, 1.0, 0.15, 0.62, 0.6, 0.08],
        [1.36, 1.03, 0.15, 0.62, 0.56, 0.13],
        [1.9, 1.0, 0.15, 0.52, 0.46, 0.09],
        [2.2, 0.9, 0.16, 0.36, 0.34, 0.03],
        [2.36, 0.6, 0.2, 0.26, 0.27, 0],
      ],
    });
    shellPut(k, sh, { arches: A });
    cabinPut(k, sh.cabin([
      [-1.55, 0.5, 0.2, 0.78],
      [-1.2, 0.6, 0.32, 0.98],
      [-0.6, 0.68, 0.42, 1.1],
      [0.0, 0.7, 0.45, 1.12],
      [0.5, 0.7, 0.44, 1.04],
      [0.95, 0.68, 0.42, 0.84],
      [1.25, 0.64, 0.4, 0.64],
    ], { tumble: 0.04, crown: 0.05, paint: framed({ roof: [-1.25, 0.2], belt: 1 }) }));
    // dihedral door line + deep side scoops behind the doors
    seam(k, sh, 0.98, 0.22, 0.6, 6, -0.25);
    seam(k, sh, -0.52, 0.22, 0.72, 6, 0.1);
    for (const sx of [-1, 1]) {
      const z = -0.86;
      const x = sh.side(z, 0.48);
      put(rb(0.08, 0.3, 0.5, 0.06), trim, sx * (x - 0.03), 0.48, z, 0, sx * 0.16, 0, GAP);
      for (let i = 0; i < 4; i++) put(box(0.02, 0.012, 0.46), trim, sx * (x - 0.006), 0.37 + i * 0.07, z, 0, sx * 0.16, 0, CARBON);
      put(rb(0.05, 0.06, 1.7, 0.02), trim, sx * 0.98, 0.18, 0.02, 0, 0, 0, CARBON);
    }
    strip(k, sh, -0.7, 0.8, 0.24, lamp, EBLUE, 0.007); // electric-blue sill light
    mirrors(k, 0.74, 0.8, 0.62, 0.85, 0.14);
    // spine fin from the roof to the tail
    put(fin([[-1.3, 0.96], [-2.3, 0.8], [-2.34, 0.86], [-1.3, 1.06]], 0.035), paint, 0, 0, 0);
    // front: boomerang LED strips, big intakes, splitter + canards, hood channel vents
    const heads = [];
    for (const sx of [-1, 1]) {
      const z = 2.06;
      const x = 0.7;
      const y = sh.top(z, x) - 0.02;
      put(rb(0.3, 0.05, 0.14, 0.02), trim, sx * x, y, z, -0.3, sx * 0.4, 0, DARK);
      put(box(0.26, 0.014, 0.02), lamp, sx * x, y + 0.008, z + 0.06, -0.3, sx * 0.4, 0, HEAD);
      put(box(0.2, 0.01, 0.012), lamp, sx * (x - 0.1), y - 0.04, z + 0.12, 0, sx * 0.4, sx * 0.5, DRL);
      put(box(0.2, 0.01, 0.012), lamp, sx * (x + 0.02), y - 0.05, z + 0.06, 0, sx * 0.4, -sx * 0.4, EBLUE);
      heads.push([sx * x, y, z + 0.1]);
      put(rb(0.36, 0.14, 0.06, 0.04), trim, sx * 0.55, 0.26, 2.27, 0, sx * 0.25, 0, GAP); // intakes
      put(fin([[sx * 0.82, 2.08], [sx * 1.02, 2.0], [sx * 1.02, 2.18], [sx * 0.82, 2.26]], 0.018, 'flat'), trim, 0, 0.3, 0, 0, 0, 0, CARBON); // canards
      put(box(0.16, 0.01, 0.3), trim, sx * 0.24, sh.top(1.5, 0.24) + 0.004, 1.5, -0.12, 0, 0, DARK);
    }
    put(box(2.0, 0.03, 0.42), trim, 0, 0.16, 2.2, 0, 0, 0, CARBON);
    put(box(1.4, 0.012, 0.012), lamp, 0, 0.16, 2.415, 0, 0, 0, EBLUE);
    // rear: lattice tail, LED X lamps, hex exhaust, giant diffuser, swan-neck wing
    put(box(1.6, 0.34, 0.03), trim, 0, 0.5, -2.33, 0, 0, 0, DARK);
    for (let i = -5; i <= 5; i++) put(box(0.012, 0.34, 0.02), trim, i * 0.14, 0.5, -2.345, 0, 0, 0, CARBON);
    const tails = [];
    for (const sx of [-1, 1]) {
      put(box(0.42, 0.022, 0.02), tail, sx * 0.62, 0.66, -2.335, 0, 0, sx * 0.2);
      put(box(0.42, 0.022, 0.02), tail, sx * 0.62, 0.66, -2.335, 0, 0, -sx * 0.2);
      tails.push([sx * 0.62, 0.66, -2.4]);
      put(box(0.1, 0.03, 0.02), rev, sx * 0.25, 0.4, -2.35);
    }
    put(box(0.9, 0.015, 0.02), tail, 0, 0.71, -2.335);
    put(new CylinderGeometry(0.1, 0.1, 0.18, 6, 1, true).rotateX(Math.PI / 2), chrome, 0, 0.64, -2.34);
    put(new CylinderGeometry(0.08, 0.08, 0.02, 6).rotateX(Math.PI / 2), trim, 0, 0.64, -2.33, 0, 0, 0, GAP);
    put(box(1.7, 0.05, 0.42), trim, 0, 0.2, -2.16, 0, 0, 0, CARBON);
    for (let i = -4; i <= 4; i++) put(box(0.018, 0.1, 0.36), trim, i * 0.2, 0.26, -2.17, 0.2, 0, 0, CARBON);
    put(fin([[1.02, -1.98], [-1.02, -1.98], [-1.0, -2.4], [1.0, -2.4]], 0.045, 'flat'), trim, 0, 1.22, 0, 0, 0, 0, CARBON);
    for (const sx of [-1, 1]) {
      put(fin([[-1.92, 1.1], [-2.46, 1.12], [-2.46, 1.36], [-1.98, 1.32]], 0.03), trim, sx * 1.02, 0, 0, 0, 0, 0, CARBON);
      put(box(0.012, 0.18, 0.012), lamp, sx * 1.035, 1.24, -2.44, 0, 0, 0, EBLUE);
      // swan neck: rises behind the wing and hooks over it
      put(fin([[-1.95, 0.8], [-2.1, 0.8], [-2.32, 1.24], [-2.2, 1.27], [-2.12, 1.2]], 0.04), paint, sx * 0.48, 0, 0);
    }
    return { heads, tails, wheel: { spokes: 7, spoke: '#202228', lip: '#22e5ff', caliper: '#22e5ff', twist: 0.35 } };
  },

  // ---- Brute 4x4: a lifted pickup (bull bar, light bar, snorkel, roll bar, spare in the bed) ----
  brute(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev, well } = k;
    const R = T.wheelR;
    const AR = R + 0.1;
    const A = { axles: [T.a, -T.b], y: R, r: AR, x: T.halfW - 0.38 * 1.45 };
    const sh = makeShell({
      smooth: 'mono', NT: 6, NB: 8, arches: A,
      keys: [
        [-2.86, 1.0, 0.68, 1.08, 1.1, 0],
        [-2.8, 1.06, 0.62, 1.1, 1.12, 0],
        [-0.8, 1.06, 0.62, 1.1, 1.12, 0],
        [-0.74, 1.06, 0.62, 1.42, 1.46, 0],
        [1.0, 1.06, 0.62, 1.42, 1.46, 0],
        [2.55, 1.05, 0.64, 1.36, 1.42, 0],
        [2.8, 1.0, 0.68, 1.3, 1.34, 0],
        [2.88, 0.9, 0.74, 1.2, 1.24, 0],
      ],
    });
    shellPut(k, sh, { arches: A, flare: 0.1, rows: 150 });
    strip(k, sh, -2.75, 2.7, 1.07, trim, PLASTIC, 0.012, 30, 0.0);
    cabinPut(k, sh.cabin([
      [-0.75, 0.98, 0.9, 1.48],
      [-0.71, 0.98, 0.9, 2.02],
      [0.66, 0.98, 0.9, 2.05],
      [1.22, 1.0, 0.92, 1.48],
    ], { smooth: 'mono', tumble: 0, crown: 0.03, paint: framed({ belt: 1, roof: [-0.71, 0.62], pillars: [[-0.75, -0.58], [0.06, 0.2]] }) }));
    // doors (crew cab), handles, steps, mirrors
    seam(k, sh, 1.08, 0.66, 1.44, 6);
    seam(k, sh, 0.13, 0.66, 1.44, 6);
    seam(k, sh, -0.72, 0.66, 1.44, 6);
    handles(k, sh, 0.86, 1.3, DARK);
    handles(k, sh, -0.1, 1.3, DARK);
    for (const sx of [-1, 1]) {
      for (const p of tube([[sx * 1.08, 0.56, -1.0], [sx * 1.12, 0.52, -0.9], [sx * 1.12, 0.52, 0.85], [sx * 1.08, 0.56, 0.95]], 0.035, 8)) put(p, trim, 0, 0, 0, 0, 0, 0, '#22232a');
      put(rb(0.24, 0.03, 1.6, 0.012), trim, sx * 1.05, 0.56, -0.02, 0, 0, 0, STEEL); // step plate
      put(rb(0.012, 0.03, 0.08, 0.01), lamp, sx * 1.07, 1.3, 1.9, 0, 0, 0, AMBER);
    }
    mirrors(k, 1.06, 1.62, 1.12, 1.4, 0.12);
    // snorkel up the right A-pillar
    for (const p of tube([[-1.07, 1.1, 1.5], [-1.1, 1.4, 1.3], [-1.04, 2.02, 1.05], [-1.0, 2.14, 1.08]], 0.055, 10)) put(p, trim, 0, 0, 0, 0, 0, 0, '#1a1b20');
    put(rb(0.16, 0.12, 0.16, 0.05), trim, -1.0, 2.18, 1.12, 0, 0, 0, '#1a1b20');
    // front: big grille, square lamps, steel bumper, bull bar, winch, tow hooks, skid plate
    const heads = [];
    grille(k, 0, 1.08, 2.86, 0.86, 0.36, 3, { frame: CHROME, t: 0.05, slat: CHROME, slatH: 0.04 });
    put(rb(0.16, 0.06, 0.02, 0.02), trim, 0, 1.08, 2.9, 0, 0, 0, CHROME);
    for (const sx of [-1, 1]) {
      put(rb(0.32, 0.2, 0.08, 0.02), trim, sx * 0.7, 1.12, 2.82, 0, 0, 0, DARK);
      put(box(0.22, 0.12, 0.02), lamp, sx * 0.66, 1.13, 2.865, 0, 0, 0, HEAD);
      put(box(0.03, 0.16, 0.02), lamp, sx * 0.83, 1.12, 2.865, 0, 0, 0, DRL);
      put(box(0.26, 0.025, 0.02), lamp, sx * 0.7, 0.99, 2.85, 0, 0, 0, AMBER);
      heads.push([sx * 0.66, 1.13, 2.92]);
      put(new TorusGeometry(0.045, 0.016, 6, 12), trim, sx * 0.62, 0.66, 3.06, 0, Math.PI / 2, 0, '#e0202c'); // tow hooks
    }
    put(rb(2.08, 0.26, 0.24, 0.04), trim, 0, 0.78, 2.92, 0, 0, 0, '#1a1b20');
    put(cylX(0.09, 0.6), trim, 0, 0.78, 3.06, 0, 0, 0, STEEL); // winch drum
    put(rb(0.7, 0.16, 0.12, 0.03), trim, 0, 0.78, 3.07, 0, 0, 0, '#1a1b20');
    for (const p of tube([[0.62, 0.9, 3.04], [0.6, 1.28, 3.06], [0.32, 1.38, 3.09], [-0.32, 1.38, 3.09], [-0.6, 1.28, 3.06], [-0.62, 0.9, 3.04]], 0.04, 10)) put(p, chrome, 0, 0, 0);
    for (const sx of [-1, 1]) put(rod([sx * 0.22, 0.92, 3.08], [sx * 0.22, 1.36, 3.09], 0.03, 8), chrome, 0, 0, 0);
    put(rb(1.2, 0.04, 0.8, 0.02), trim, 0, 0.6, 2.5, 0.1, 0, 0, STEEL); // skid plate
    plate(k, 0.82, 3.05, 1, 0.42, 0.1);
    put(rb(0.9, 0.025, 0.5, 0.012), trim, 0, 1.47, 2.0, 0, 0, 0, DARK); // hood bulge vent
    // roof light bar
    put(rb(1.5, 0.1, 0.12, 0.03), trim, 0, 2.15, 0.6, 0, 0, 0, DARK);
    for (const sx of [-1, 1]) put(rb(0.05, 0.12, 0.06, 0.015), trim, sx * 0.72, 2.08, 0.58, 0, 0, 0, DARK);
    for (let i = -3; i <= 3; i++) put(box(0.16, 0.06, 0.012), lamp, i * 0.2, 2.15, 0.665, 0, 0, 0, WARM);
    // bed: floor + ribs, walls, tailgate, roll bar with lamps, spare tyre
    put(box(1.96, 0.02, 1.98), trim, 0, 1.125, -1.79, 0, 0, 0, '#141417');
    for (let i = -4; i <= 4; i++) put(box(0.04, 0.025, 1.96), trim, i * 0.21, 1.14, -1.79, 0, 0, 0, '#1f2026');
    for (const sx of [-1, 1]) {
      put(rb(0.08, 0.42, 2.06, 0.03), paint, sx * 1.02, 1.32, -1.79);
      put(rb(0.12, 0.03, 2.06, 0.012), trim, sx * 1.02, 1.54, -1.79, 0, 0, 0, PLASTIC);
    }
    put(rb(2.12, 0.44, 0.08, 0.03), paint, 0, 1.32, -2.82);
    put(rb(0.3, 0.05, 0.02, 0.015), trim, 0, 1.44, -2.865, 0, 0, 0, DARK);
    for (const p of tube([[0.96, 1.55, -0.95], [0.9, 2.02, -0.95], [-0.9, 2.02, -0.95], [-0.96, 1.55, -0.95]], 0.04, 10)) put(p, trim, 0, 0, 0, 0, 0, 0, '#1a1b20');
    for (const sx of [-1, 1]) put(rod([sx * 0.9, 2.0, -0.95], [sx * 0.96, 1.55, -1.5], 0.032, 8), trim, 0, 0, 0, 0, 0, 0, '#1a1b20');
    for (const sx of [-1, 1]) {
      put(cylZ(0.1, 0.1, 0.1, 14), trim, sx * 0.45, 2.1, -0.93, 0, 0, 0, DARK);
      put(disc(0.085, 14), lamp, sx * 0.45, 2.1, -0.875, 0, 0, 0, WARM);
    }
    put(new TorusGeometry(0.36, 0.13, 10, 24).rotateX(Math.PI / 2), trim, 0, 1.27, -1.75, 0, 0, 0, '#0e0e12');
    put(new CylinderGeometry(0.25, 0.25, 0.1, 18), trim, 0, 1.29, -1.75, 0, 0, 0, '#2b2e38');
    // rear: tall tail lamps, bumper with step + hitch, mud flaps, exhaust
    const tails = [];
    for (const sx of [-1, 1]) {
      put(rb(0.08, 0.36, 0.05, 0.02), trim, sx * 0.99, 1.3, -2.84, 0, 0, 0, '#2a0508');
      put(box(0.06, 0.24, 0.02), tail, sx * 0.99, 1.36, -2.87);
      put(box(0.06, 0.08, 0.02), rev, sx * 0.99, 1.18, -2.87);
      tails.push([sx * 0.99, 1.36, -2.93]);
      put(box(0.34, 0.36, 0.02), trim, sx * 0.86, 0.58, -2.24, 0, 0, 0, '#111114'); // mud flaps
    }
    put(rb(2.08, 0.22, 0.22, 0.04), trim, 0, 0.78, -2.9, 0, 0, 0, '#1a1b20');
    put(rb(0.6, 0.04, 0.16, 0.012), trim, 0, 0.9, -2.96, 0, 0, 0, STEEL);
    put(rb(0.08, 0.08, 0.3, 0.02), trim, 0, 0.7, -3.05, 0, 0, 0, STEEL);
    put(new SphereGeometry(0.04, 10, 6), chrome, 0, 0.78, -3.16);
    plate(k, 1.0, -2.865, -1, 0.42, 0.1);
    put(cylZ(0.05, 0.05, 0.2, 12, true), chrome, 0.6, 0.62, -2.88);
    return {
      heads,
      tails,
      wheel: { style: 'beadlock', spoke: '#15161b', lip: '#3a3d46', caliper: '#e0202c', tread: 26 },
    };
  },

  // ---- Titan Hauler: a long-nose semi tractor (chrome grille, sleeper, stacks, tandem axle) ----
  titan(k) {
    const { put, T, paint, glass, trim, chrome, lamp, tail, rev, well } = k;
    const R = T.wheelR;
    const WX = T.halfW - 0.16 * 1.45; // wheel centre x
    // the hood + cab (one loft: a narrow hood, then the wide cab behind a cowl)
    const sh = makeShell({
      smooth: 'mono', NT: 5, NB: 8,
      keys: [
        [-0.32, 1.18, 0.95, 1.98, 2.04, 0],
        [1.28, 1.18, 0.95, 1.98, 2.04, 0],
        [1.42, 0.72, 1.0, 1.9, 1.98, 0],
        [2.4, 0.7, 1.0, 1.82, 1.92, 0],
        [3.3, 0.68, 1.02, 1.68, 1.8, 0],
        [3.5, 0.64, 1.06, 1.6, 1.7, 0],
      ],
    });
    shellPut(k, sh, { rows: 140 });
    cabinPut(k, sh.cabin([
      [-0.3, 1.12, 1.06, 2.06],
      [-0.27, 1.12, 1.07, 2.92],
      [0.98, 1.12, 1.07, 2.94],
      [1.27, 1.13, 1.08, 2.04],
    ], {
      smooth: 'mono', tumble: 0, crown: 0.04, side: 8, roof: 16,
      paint: (z, kk, side, ri, SIDE, ROOF) => (side ? kk < 1 || kk >= SIDE - 1 || z < 0.3 || z > 1.0 : ri === 0 || ri === ROOF - 1 || ri === ROOF / 2 - 1 || ri === ROOF / 2 || z < 0.97),
    }));
    seam(k, sh, 1.26, 1.0, 1.96, 6);
    seam(k, sh, 0.25, 1.0, 1.96, 6);
    handles(k, sh, 0.4, 1.7);
    // sleeper + roof fairing
    put(rb(2.36, 2.08, 1.2, 0.08, 3), paint, 0, 1.97, -0.9);
    for (const sx of [-1, 1]) {
      put(rb(0.012, 0.46, 0.56, 0.01), trim, sx * 1.181, 1.55, -0.9, 0, 0, 0, '#8a8e98'); // side lockers
      put(rb(0.016, 0.03, 0.12, 0.008), trim, sx * 1.186, 1.68, -0.9, 0, 0, 0, CHROME);
    }
    const fair = makeShell({ smooth: 'mono', NT: 4, NB: 4, keys: [[-1.5, 1.16, 2.94, 3.3, 3.36, 0], [-0.3, 1.16, 2.94, 3.3, 3.34, 0], [0.6, 1.1, 2.93, 3.06, 3.1, 0], [0.98, 1.0, 2.92, 2.95, 2.98, 0]] });
    shellPut(k, fair, { rows: 40, cols: 48 });
    put(rb(2.2, 0.06, 0.3, 0.02), trim, 0, 2.97, 1.12, 0.3, 0, 0, DARK); // sun visor
    for (let i = -2; i <= 2; i++) put(box(0.1, 0.035, 0.02), lamp, i * 0.36, 3.02, 1.0, 0, 0, 0, AMBER); // cab markers
    for (const sx of [-1, 1]) put(cylZ(0.03, 0.08, 0.5, 12, true), chrome, sx * 0.5, 3.15, 0.3); // air horns
    // front: chrome grille, bumper, fenders, headlight pods, air cleaners, mirrors
    grille(k, 0, 1.38, 3.52, 1.04, 0.62, 7, { frame: CHROME, t: 0.07, slat: CHROME, slatH: 0.022 });
    put(rb(0.3, 0.07, 0.03, 0.02), trim, 0, 1.78, 3.53, 0, 0, 0, CHROME); // emblem
    put(rb(2.54, 0.38, 0.28, 0.08), chrome, 0, 0.86, 3.44);
    put(box(1.1, 0.06, 0.04), trim, 0, 0.82, 3.59, 0, 0, 0, DARK);
    plate(k, 0.9, 3.59, 1, 0.44, 0.11);
    const heads = [];
    for (const sx of [-1, 1]) {
      // front fender over the wheel: a curved sheet + a dark liner
      const fA = Math.PI * 1.05;
      put(new CylinderGeometry(R + 0.13, R + 0.13, 0.52, 28, 1, true, Math.PI / 2 - fA / 2, fA).rotateZ(Math.PI / 2).rotateX(Math.PI * 0.03), paint, sx * WX, R, T.a);
      put(new CylinderGeometry(R + 0.1, R + 0.1, 0.5, 24, 1, true, Math.PI / 2 - fA / 2, fA).rotateZ(Math.PI / 2), well, sx * WX, R, T.a);
      put(rb(0.5, 0.06, 0.9, 0.03), paint, sx * WX, 0.98, 1.65); // step / fender skirt to the cab
      put(rb(0.34, 0.2, 0.2, 0.05), trim, sx * 0.95, 1.18, 3.12, 0, 0, 0, CHROME);
      put(box(0.26, 0.13, 0.02), lamp, sx * 0.95, 1.18, 3.225, 0, 0, 0, HEAD);
      put(box(0.26, 0.025, 0.02), lamp, sx * 0.95, 1.07, 3.225, 0, 0, 0, AMBER);
      heads.push([sx * 0.95, 1.18, 3.28]);
      put(new CylinderGeometry(0.17, 0.17, 0.62, 16), chrome, sx * 0.86, 1.62, 1.6); // air cleaners
      put(new CylinderGeometry(0.175, 0.175, 0.04, 16), trim, sx * 0.86, 1.94, 1.6, 0, 0, 0, DARK);
      put(rod([sx * 1.12, 2.2, 1.25], [sx * 1.36, 2.3, 1.36], 0.018, 6), chrome, 0, 0, 0);
      put(rod([sx * 1.12, 1.95, 1.25], [sx * 1.36, 2.0, 1.36], 0.018, 6), chrome, 0, 0, 0);
      put(rb(0.08, 0.5, 0.2, 0.03), chrome, sx * 1.38, 2.15, 1.38);
      put(box(0.01, 0.44, 0.15), trim, sx * 1.38, 2.15, 1.27, 0, 0, 0, '#9aa4b8');
    }
    // chassis: rails, fuel tanks, battery box, fifth wheel, deck plate
    for (const sx of [-1, 1]) put(rb(0.18, 0.3, 6.9, 0.03), trim, sx * 0.5, 0.86, -0.2, 0, 0, 0, '#121216');
    for (const sx of [-1, 1]) {
      put(cylZ(0.3, 0.3, 1.36, 20), chrome, sx * 0.94, 0.74, 0.62);
      for (const z of [0.15, 1.1]) put(new TorusGeometry(0.305, 0.018, 5, 22), trim, sx * 0.94, 0.74, z, 0, 0, 0, DARK);
      put(new CylinderGeometry(0.06, 0.06, 0.04, 10).rotateZ(Math.PI / 2), chrome, sx * 0.94, 1.02, 0.95);
      put(rb(0.42, 0.42, 0.5, 0.03), trim, sx * 0.94, 0.74, -0.45, 0, 0, 0, '#1b1c22');
      for (let i = 0; i < 2; i++) put(rb(0.36, 0.03, 0.3, 0.01), trim, sx * 1.0, 0.62 + i * 0.3, 1.45, 0, 0, 0, STEEL); // steps
    }
    put(rb(1.9, 0.1, 2.0, 0.03), trim, 0, 1.06, -2.45, 0, 0, 0, '#2a2c33');
    put(new CylinderGeometry(0.6, 0.6, 0.12, 24), trim, 0, 1.17, -2.25, 0, 0, 0, '#1a1b20');
    put(box(0.18, 0.02, 0.6), trim, 0, 1.235, -2.55, 0, 0, 0, GAP);
    // exhaust stacks behind the sleeper (chrome with dark heat shields)
    for (const sx of [-1, 1]) {
      put(new CylinderGeometry(0.09, 0.09, 2.7, 14), chrome, sx * 1.1, 2.15, -1.62);
      put(new CylinderGeometry(0.105, 0.105, 0.9, 14), trim, sx * 1.1, 1.65, -1.62, 0, 0, 0, '#2a2c33');
      put(new CylinderGeometry(0.09, 0.09, 0.2, 14, 1, true), chrome, sx * 1.1, 3.55, -1.66, -0.4, 0, 0);
    }
    // rear fenders (quarter fenders over both rear axles), mud flaps, light bar
    const AX2 = -T.b - 1.32;
    for (const az of [-T.b, AX2])
      for (const sx of [-1, 1])
        put(new CylinderGeometry(R + 0.1, R + 0.1, 0.5, 20, 1, true, Math.PI * 0.2, Math.PI * 0.6).rotateZ(Math.PI / 2), trim, sx * WX, R, az, 0, 0, 0, '#1a1b20');
    const tails = [];
    put(rb(2.4, 0.18, 0.12, 0.03), trim, 0, 0.88, -3.52, 0, 0, 0, '#121216');
    for (const sx of [-1, 1]) {
      put(box(0.5, 0.62, 0.02), trim, sx * 0.95, 0.5, -3.42, 0, 0, 0, '#0e0e12');
      for (let i = 0; i < 3; i++) put(box(0.13, 0.09, 0.02), tail, sx * (0.66 + i * 0.17), 0.9, -3.585);
      put(box(0.1, 0.08, 0.02), rev, sx * 0.4, 0.9, -3.585);
      tails.push([sx * 0.83, 0.9, -3.65]);
    }
    plate(k, 0.72, -3.58, -1, 0.44, 0.11);
    return {
      heads,
      tails,
      axles: [AX2],
      wheel: { style: 'disc', spoke: CHROME, lip: CHROME, caliper: '#2a2c33' },
    };
  },

  // ---- Jingle Ute: a V8 ute dressed for Christmas (fairy lights, a tree + presents in the tray, antlers, red nose, wreath) ----
  ute(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const AR = R + 0.09;
    const A = { axles: [T.a, -T.b], y: R, r: AR, x: T.halfW - 0.4 };
    const sh = makeShell({
      smooth: 'mono', NT: 4, NB: 8, arches: A,
      keys: [
        [-2.52, 0.9, 0.3, 0.7, 0.74, 0],
        [-2.46, 0.95, 0.24, 0.75, 0.78, 0],
        [-1.6, 0.96, 0.22, 0.75, 0.78, 0.05],
        [-0.48, 0.96, 0.22, 0.75, 0.78, 0.03],
        [-0.44, 0.96, 0.22, 0.8, 0.84, 0.03],
        [0.6, 0.96, 0.22, 0.8, 0.85, 0.02],
        [1.4, 0.96, 0.22, 0.79, 0.86, 0.05],
        [2.05, 0.94, 0.24, 0.75, 0.82, 0.02],
        [2.4, 0.88, 0.28, 0.66, 0.72, 0],
        [2.52, 0.8, 0.32, 0.58, 0.62, 0],
      ],
    });
    shellPut(k, sh, { arches: A, flare: 0.05 });
    cabinPut(k, sh.cabin([
      [-0.44, 0.92, 0.9, 0.84],
      [-0.4, 0.92, 0.8, 1.42],
      [0.42, 0.93, 0.8, 1.45],
      [0.8, 0.93, 0.84, 1.2],
      [1.25, 0.94, 0.9, 0.86],
    ], { smooth: 'mono', tumble: 0.03, paint: framed({ roof: [-0.4, 0.42], pillars: [[-0.44, -0.28]] }) }));
    // doors, handles, mirrors, side skirts
    seam(k, sh, 1.2, 0.24, 0.82, 6, -0.06);
    seam(k, sh, -0.36, 0.24, 0.82, 6);
    handles(k, sh, -0.18, 0.74);
    for (const sx of [-1, 1]) put(rb(0.06, 0.08, 1.5, 0.025), trim, sx * 0.95, 0.24, 0.4, 0, 0, 0, PLASTIC);
    mirrors(k, 0.94, 0.98, 1.0, 1.0, 0.08);
    // front: grille, lamps, bumper, plate + Rudolph's glowing red nose
    const heads = [];
    grille(k, 0, 0.5, 2.5, 0.86, 0.16, 3, { frame: CHROME, t: 0.025 });
    for (const sx of [-1, 1]) {
      put(rb(0.32, 0.12, 0.06, 0.03), trim, sx * 0.66, 0.56, 2.44, 0, 0, 0, DARK);
      put(box(0.26, 0.08, 0.02), lamp, sx * 0.66, 0.56, 2.475, 0, 0, 0, HEAD);
      put(box(0.28, 0.02, 0.02), lamp, sx * 0.66, 0.49, 2.47, 0, 0, 0, AMBER);
      heads.push([sx * 0.66, 0.56, 2.53]);
    }
    put(rb(1.9, 0.16, 0.14, 0.05), trim, 0, 0.32, 2.5, 0, 0, 0, PLASTIC);
    plate(k, 0.33, 2.575, 1, 0.4, 0.09);
    put(new SphereGeometry(0.1, 16, 12), lamp, 0, 0.5, 2.6, 0, 0, 0, new Color('#ff1a2a').multiplyScalar(2.2));
    // clip-on reindeer antlers on both doors
    for (const sx of [-1, 1]) {
      const b0 = [sx * 0.87, 1.34, 0.2];
      const b1 = [sx * 0.95, 1.6, 0.12];
      const b2 = [sx * 0.99, 1.84, -0.02];
      put(rb(0.04, 0.06, 0.05, 0.012), trim, b0[0], b0[1], b0[2], 0, 0, 0, DARK);
      put(rod(b0, b1, 0.022, 6), trim, 0, 0, 0, 0, 0, 0, '#6b3d1e');
      put(rod(b1, b2, 0.018, 6), trim, 0, 0, 0, 0, 0, 0, '#6b3d1e');
      put(rod(b1, [sx * 1.04, 1.74, 0.27], 0.015, 6), trim, 0, 0, 0, 0, 0, 0, '#6b3d1e');
      put(rod([sx * 0.97, 1.72, 0.05], [sx * 0.9, 1.92, 0.1], 0.013, 6), trim, 0, 0, 0, 0, 0, 0, '#6b3d1e');
    }
    // the tray: floor + ribs, walls with chrome rails, tailgate, headboard with a window guard
    const tz0 = -2.44;
    const tz1 = -0.5;
    const tzc = (tz0 + tz1) / 2;
    const tl = tz1 - tz0;
    put(box(1.8, 0.02, tl), trim, 0, 0.79, tzc, 0, 0, 0, '#141417');
    for (let i = -4; i <= 4; i++) put(box(0.03, 0.02, tl - 0.04), trim, i * 0.19, 0.805, tzc, 0, 0, 0, '#22232a');
    for (const sx of [-1, 1]) {
      put(rb(0.07, 0.26, tl + 0.08, 0.025), paint, sx * 0.925, 0.9, tzc);
      put(rod([sx * 0.925, 1.045, tz0], [sx * 0.925, 1.045, tz1], 0.018, 8), chrome, 0, 0, 0);
    }
    put(rb(1.92, 0.26, 0.07, 0.025), paint, 0, 0.9, -2.47);
    put(rb(1.92, 0.26, 0.06, 0.025), paint, 0, 0.9, -0.47);
    for (const p of tube([[0.86, 1.03, -0.5], [0.84, 1.48, -0.52], [-0.84, 1.48, -0.52], [-0.86, 1.03, -0.5]], 0.024, 8)) put(p, chrome, 0, 0, 0);
    for (const x of [-0.42, 0, 0.42]) put(rod([x, 1.03, -0.51], [x, 1.47, -0.52], 0.014, 6), chrome, 0, 0, 0);
    // a Christmas tree in a red bucket: three tiers, baubles, little lights and a glowing star
    const TZ = -1.5;
    put(cylZ(0.17, 0.17, 0.22, 16).rotateX(Math.PI / 2), trim, 0, 0.9, TZ, 0, 0, 0, '#c8202e');
    put(new CylinderGeometry(0.05, 0.06, 0.2, 10), trim, 0, 1.0, TZ, 0, 0, 0, '#5a3418');
    const XMAS = ['#ff2a3a', '#2aff5a', '#ffc23a', '#3a8cff'].map((c) => new Color(c).multiplyScalar(1.8));
    const BAUBLE = ['#d8202e', '#f2c230', '#e8e8f0', '#2d5bd8'];
    const tiers = [[0.46, 0.42, 0.96], [0.36, 0.38, 1.23], [0.25, 0.34, 1.48]];
    tiers.forEach(([r, h, y0], t) => {
      put(new CylinderGeometry(0, r, h, 16), trim, 0, y0 + h / 2, TZ, 0, 0, 0, t === 1 ? '#1d6b30' : '#1a5e2b');
      const n = 7 - t * 2;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + t;
        put(new SphereGeometry(0.04, 8, 6), trim, Math.cos(a) * r * 0.9, y0 + h * 0.1, TZ + Math.sin(a) * r * 0.9, 0, 0, 0, BAUBLE[(i + t) % 4]);
        const b = a + Math.PI / n;
        put(new SphereGeometry(0.022, 6, 4), lamp, Math.cos(b) * r * 0.58, y0 + h * 0.42, TZ + Math.sin(b) * r * 0.58, 0, 0, 0, XMAS[(i + t) % 4]);
      }
    });
    const GOLD = new Color('#ffd34a').multiplyScalar(2.2);
    put(new OctahedronGeometry(0.1).scale(1, 1.2, 0.45), lamp, 0, 1.9, TZ, 0, 0, 0, GOLD);
    put(new OctahedronGeometry(0.075).scale(1, 1.2, 0.45), lamp, 0, 1.9, TZ, 0, 0, Math.PI / 4, GOLD);
    // presents round the tree (wrapping + ribbon + bow)
    const gifts = [
      [-0.56, -2.12, 0.36, 0.28, 0.34, '#1f8f3a', '#f5d142'],
      [0.55, -2.1, 0.3, 0.36, 0.3, '#c8202e', '#f2f2f2'],
      [0.58, -0.86, 0.34, 0.24, 0.4, '#2d5bd8', '#f5d142'],
      [-0.58, -0.9, 0.3, 0.3, 0.3, '#f2f2f2', '#c8202e'],
      [-0.05, -2.24, 0.26, 0.2, 0.26, '#b02cc8', '#f2f2f2'],
    ];
    for (const [x, z, w, h, d, col, rib] of gifts) {
      const y = 0.8 + h / 2;
      put(rb(w, h, d, 0.012), trim, x, y, z, 0, 0, 0, col);
      put(box(w + 0.006, h + 0.006, 0.05), trim, x, y, z, 0, 0, 0, rib);
      put(box(0.05, h + 0.006, d + 0.006), trim, x, y, z, 0, 0, 0, rib);
      for (const s of [-1, 1]) put(new TorusGeometry(0.04, 0.013, 5, 10), trim, x + s * 0.035, y + h / 2 + 0.03, z, 0, 0, s * 0.5, rib);
    }
    // fairy lights along the tray rails and round the roof
    const fairy = (a, b, n, sag) => {
      for (let i = 0; i <= n; i++) {
        const f = i / n;
        const dip = Math.sin(((f * n) % 3) / 3 * Math.PI) * sag;
        put(new SphereGeometry(0.026, 6, 4), lamp, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f - dip, a[2] + (b[2] - a[2]) * f, 0, 0, 0, XMAS[i % 4]);
      }
    };
    for (const sx of [-1, 1]) {
      fairy([sx * 0.965, 1.02, tz0 + 0.04], [sx * 0.965, 1.02, tz1 - 0.04], 12, 0.035);
      fairy([sx * 0.8, 1.455, -0.36], [sx * 0.8, 1.455, 0.4], 5, 0);
    }
    fairy([0.9, 1.02, -2.515], [-0.9, 1.02, -2.515], 10, 0.03);
    // rear: tail lamps on the tailgate, a wreath with a bow, bumper, tow bar, plate, exhaust
    const tails = [];
    for (const sx of [-1, 1]) {
      put(rb(0.12, 0.2, 0.04, 0.015), trim, sx * 0.84, 0.88, -2.515, 0, 0, 0, '#2a0508');
      put(box(0.09, 0.12, 0.02), tail, sx * 0.84, 0.91, -2.535);
      put(box(0.09, 0.04, 0.02), rev, sx * 0.84, 0.82, -2.535);
      tails.push([sx * 0.84, 0.91, -2.6]);
    }
    put(new TorusGeometry(0.13, 0.045, 8, 20), trim, 0, 0.9, -2.53, 0, 0, 0, '#1a6b2e');
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      put(new SphereGeometry(0.022, 6, 4), trim, Math.cos(a) * 0.13, 0.9 + Math.sin(a) * 0.13, -2.575, 0, 0, 0, '#d8202e');
    }
    for (const s of [-1, 1]) put(new TorusGeometry(0.04, 0.014, 5, 10), trim, s * 0.04, 0.78, -2.58, 0, 0, s * 0.5, '#d8202e');
    put(rb(1.9, 0.14, 0.14, 0.05), trim, 0, 0.34, -2.52, 0, 0, 0, PLASTIC);
    put(rb(0.08, 0.08, 0.26, 0.02), trim, 0, 0.3, -2.66, 0, 0, 0, STEEL);
    put(new SphereGeometry(0.04, 10, 6), chrome, 0, 0.36, -2.76);
    plate(k, 0.55, -2.535, -1, 0.4, 0.09);
    put(cylZ(0.045, 0.045, 0.18, 12, true), chrome, 0.6, 0.27, -2.52);
    return { heads, tails, wheel: { spokes: 6, spoke: '#d8dbe6', lip: '#c8202e', caliper: '#1f8f3a' } };
  },

  // ---- Tung Tung Sahur: a wooden log with a face and a baseball bat, riding a plank cart (it faces BACK: it's watching you) ----
  tung(k) {
    const { put, T, trim, lamp, tail, rev } = k;
    const LOG = '#b87a45';
    const BARK = '#7a4a26';
    const END = '#e2b27a';
    const RING = '#a8703e';
    const PLANK = '#9c6435';
    const DARKW = '#5c3518';
    // the cart: a plank deck, side boards with nails, a log bumper, axles
    put(rb(1.0, 0.08, 3.3, 0.02), trim, 0, 0.36, 0, 0, 0, 0, PLANK);
    for (const x of [-0.25, 0, 0.25]) put(box(0.012, 0.01, 3.26), trim, x, 0.402, 0, 0, 0, 0, DARKW);
    for (const sx of [-1, 1]) {
      put(rb(0.06, 0.26, 2.9, 0.015), trim, sx * 0.5, 0.53, 0, 0, 0, 0, PLANK);
      put(box(0.064, 0.008, 2.86), trim, sx * 0.5, 0.53, 0, 0, 0, 0, DARKW);
      for (let i = 0; i < 6; i++) put(new SphereGeometry(0.012, 5, 4), trim, sx * 0.532, 0.6, -1.25 + i * 0.5, 0, 0, 0, '#3a3d46');
    }
    for (const z of [1.47, -1.47]) put(rb(1.06, 0.26, 0.06, 0.015), trim, 0, 0.53, z, 0, 0, 0, PLANK);
    put(cylX(0.12, 1.12, 14), trim, 0, 0.42, 1.66, 0, 0, 0, BARK);
    for (const sx of [-1, 1]) put(cylX(0.112, 0.012, 14), trim, sx * 0.562, 0.42, 1.66, 0, 0, 0, END);
    put(cylX(0.1, 1.1, 14), trim, 0, 0.42, -1.64, 0, 0, 0, BARK);
    for (const sx of [-1, 1]) put(cylX(0.092, 0.012, 14), trim, sx * 0.552, 0.42, -1.64, 0, 0, 0, END);
    for (const z of [T.a, -T.b]) put(cylX(0.04, 1.44, 10), trim, 0, T.wheelR, z, 0, 0, 0, DARKW);
    // lamps: two round headlamps on the front board, small tail lamps on the back one
    const heads = [];
    const tails = [];
    for (const sx of [-1, 1]) {
      roundLamp(k, sx * 0.3, 0.56, 1.51, 0.07, HEAD, 0, 0, 1, '#3a3d46');
      heads.push([sx * 0.3, 0.56, 1.58]);
      put(rb(0.12, 0.08, 0.03, 0.012), trim, sx * 0.34, 0.56, -1.505, 0, 0, 0, '#2a0508');
      put(box(0.09, 0.05, 0.02), tail, sx * 0.34, 0.565, -1.52);
      put(box(0.04, 0.03, 0.02), rev, sx * 0.2, 0.565, -1.505);
      tails.push([sx * 0.34, 0.56, -1.58]);
    }
    // the log: bark strips, a cut top with growth rings
    const cz = -0.15;
    const top = 1.75;
    put(new CylinderGeometry(0.34, 0.37, top - 0.4, 22), trim, 0, (top + 0.4) / 2, cz, 0, 0, 0, LOG);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.2;
      if (Math.abs(Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2))) < 0.75) continue; // (keep the face clear)
      const len = 0.5 + ((i * 37) % 7) / 10;
      put(box(0.035, len, 0.025), trim, Math.cos(a) * 0.36, 0.5 + len / 2 + ((i * 13) % 5) / 20, cz + Math.sin(a) * 0.36, 0, -a + Math.PI / 2, 0, BARK);
    }
    put(new CylinderGeometry(0.335, 0.335, 0.012, 22), trim, 0, top + 0.004, cz, 0, 0, 0, END);
    for (const r of [0.08, 0.16, 0.24, 0.3]) put(new TorusGeometry(r, 0.008, 4, 22).rotateX(Math.PI / 2), trim, 0, top + 0.011, cz, 0, 0, 0, RING);
    // the face (on the back, looking at the chase cam): big round eyes, brows, a wide open mouth
    const fz = cz - 0.36;
    for (const sx of [-1, 1]) {
      put(new SphereGeometry(0.095, 14, 10).scale(1, 1.1, 0.45), trim, sx * 0.13, 1.42, fz, 0, 0, 0, '#f4f1ea');
      put(new SphereGeometry(0.038, 10, 8).scale(1, 1, 0.5), trim, sx * 0.12, 1.41, fz - 0.04, 0, 0, 0, '#0a0a0c');
      put(rb(0.15, 0.035, 0.03, 0.01), trim, sx * 0.13, 1.57, fz - 0.005, 0, 0, sx * -0.25, DARKW);
    }
    put(new SphereGeometry(0.045, 10, 8), trim, 0, 1.3, fz - 0.02, 0, 0, 0, LOG);
    put(rb(0.3, 0.11, 0.05, 0.03), trim, 0, 1.17, fz + 0.01, 0, 0, 0, '#1a0c06');
    put(rb(0.18, 0.03, 0.02, 0.01), trim, 0, 1.135, fz - 0.012, 0, 0, 0, '#c0444a');
    // stick arms: the right one holds a baseball bat up over its shoulder, the left one grips the side board
    const stick = (pts, r = 0.032) => {
      for (let i = 0; i < pts.length - 1; i++) put(rod(pts[i], pts[i + 1], r, 7), trim, 0, 0, 0, 0, 0, 0, BARK);
      const h = pts[pts.length - 1];
      put(new SphereGeometry(0.05, 8, 6), trim, h[0], h[1], h[2], 0, 0, 0, LOG);
    };
    const hand = [-0.5, 1.36, cz - 0.12];
    stick([[-0.33, 1.25, cz], [-0.54, 1.08, cz - 0.05], hand]);
    stick([[0.33, 1.25, cz], [0.52, 0.98, cz + 0.05], [0.5, 0.7, cz + 0.2]]);
    const tip = new Vector3(-0.36, 2.06, cz + 0.28);
    const h0 = new Vector3(...hand).add(new Vector3(0, -0.08, 0.02));
    const dir = tip.clone().sub(h0);
    const L = dir.length();
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
    const mid = h0.clone().add(tip).multiplyScalar(0.5);
    put(new CylinderGeometry(0.07, 0.028, L, 14).applyQuaternion(q), trim, mid.x, mid.y, mid.z, 0, 0, 0, '#e8c48a');
    put(new CylinderGeometry(0.031, 0.031, 0.16, 10).applyQuaternion(q), trim, h0.x + dir.x * 0.1, h0.y + dir.y * 0.1, h0.z + dir.z * 0.1, 0, 0, 0, '#202024');
    put(new SphereGeometry(0.042, 10, 8), trim, h0.x, h0.y, h0.z, 0, 0, 0, '#e8c48a');
    return { heads, tails, wheel: { style: 'disc', spoke: '#a8703e', lip: '#5c3518', caliper: '#1a1b20' } };
  },

  // ---- Huss Runner (Brainrot Mode): a treadmill on wheels + a runner mid-stride (shirt = the paint colour) ----
  // ---- Jack-O-Rod (Pumpkin Hollow): a hot-rod frame, a blown V8 out front, a giant glowing jack-o'-lantern body
  //      and a skeleton in a witch hat at the wheel. The pumpkin stays orange; the paint goes on the fenders + hat band ----
  jack(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const ORANGE = '#e8701a';
    const BONE = '#ece6d6';
    const GLOWO = new Color('#ff8c1a').multiplyScalar(2.6);
    const GHOST = new Color('#7dff6a').multiplyScalar(2.2);
    // the frame: two rails, axle beams, a crossbar at each end
    for (const sx of [-1, 1]) put(rb(0.1, 0.12, 4.1, 0.02), trim, sx * 0.36, 0.34, -0.15, 0, 0, 0, '#141418');
    for (const z of [T.a, -T.b]) put(cylX(0.045, 1.5, 10), chrome, 0, R, z, 0, 0, 0);
    for (const z of [1.95, -2.15]) put(rb(0.9, 0.08, 0.1, 0.02), trim, 0, 0.36, z, 0, 0, 0, '#141418');
    // cycle fenders over all four wheels (paint)
    for (const sx of [-1, 1])
      for (const [z, w] of [[T.a, 0.05], [-T.b, 0.07]]) put(new TorusGeometry(R + 0.09, w, 6, 22, Math.PI * 0.95), paint, sx * (T.halfW - 0.13), R, z, 0, Math.PI / 2, 0.08);
    // the engine: block, chrome blower + bug-catcher scoop, rocker covers, headers into side pipes
    put(rb(0.5, 0.36, 0.72, 0.04), trim, 0, 0.62, 1.12, 0, 0, 0, '#2a2a30');
    for (const sx of [-1, 1]) put(rb(0.1, 0.08, 0.66, 0.03), chrome, sx * 0.2, 0.84, 1.12, 0, 0, sx * -0.4);
    put(rb(0.34, 0.2, 0.5, 0.05), chrome, 0, 0.98, 1.1);
    for (let i = 0; i < 6; i++) put(box(0.35, 0.012, 0.02), trim, 0, 0.98 + (i - 2.5) * 0.028, 1.36, 0, 0, 0, '#8a8e98');
    put(rb(0.28, 0.2, 0.3, 0.04), chrome, 0, 1.18, 1.18, -0.1, 0, 0);
    put(box(0.22, 0.12, 0.01), trim, 0, 1.19, 1.335, -0.1, 0, 0, GAP);
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const z = 0.86 + i * 0.17;
        put(rod([sx * 0.26, 0.6, z], [sx * 0.44, 0.42, z - 0.1], 0.024, 6), chrome, 0, 0, 0, 0, 0, 0);
      }
      put(rod([sx * 0.46, 0.4, 1.4], [sx * 0.5, 0.32, -2.05], 0.045, 10), chrome, 0, 0, 0, 0, 0, 0);
      put(cylZ(0.055, 0.06, 0.12, 12, true), chrome, sx * 0.5, 0.32, -2.1);
    }
    // the classic rod grille shell up front + headlamps on stalks
    grille(k, 0, 0.66, 1.72, 0.4, 0.46, 8, { frame: CHROME, t: 0.045 });
    const heads = [];
    for (const sx of [-1, 1]) {
      put(rod([sx * 0.25, 0.66, 1.66], [sx * 0.5, 0.8, 1.66], 0.02, 6), chrome, 0, 0, 0, 0, 0, 0);
      put(new SphereGeometry(0.12, 14, 10).scale(1, 1, 0.8), chrome, sx * 0.52, 0.8, 1.62);
      roundLamp(k, sx * 0.52, 0.8, 1.7, 0.095, HEAD, 0, 0, 1);
      heads.push([sx * 0.52, 0.8, 1.76]);
    }
    // the giant jack-o'-lantern body: a ribbed pumpkin sitting on the frame
    const PZ = -0.42;
    const PY = 1.0;
    const PR = 0.82;
    const PH = 0.64;
    const pg = new SphereGeometry(1, 30, 18);
    const pp = pg.attributes.position;
    for (let i = 0; i < pp.count; i++) {
      const x = pp.getX(i);
      const y = pp.getY(i);
      const z = pp.getZ(i);
      const rib = 1 + 0.05 * Math.cos(10 * Math.atan2(x, z)) * (1 - y * y);
      const dimple = 1 - 0.18 * Math.max(0, Math.abs(y) - 0.75) / 0.25;
      pp.setXYZ(i, x * PR * rib, y * PH * dimple, z * PR * rib);
    }
    pg.computeVertexNormals();
    put(pg, trim, 0, PY, PZ, 0, 0, 0, ORANGE);
    // the carved face, glowing from inside: triangle eyes + nose, a jagged grin
    const front = (x, y) => PZ + PR * Math.sqrt(Math.max(0, 1 - (x / PR) ** 2 - ((y - PY) / PH) ** 2));
    for (const sx of [-1, 1]) {
      const x = sx * 0.26;
      put(cylZ(0.13, 0.13, 0.1, 3), lamp, x, 1.2, front(x, 1.2), 0, sx * 0.32, Math.PI, GLOWO);
    }
    put(cylZ(0.07, 0.07, 0.1, 3), lamp, 0, 1.03, front(0, 1.03), 0, 0, Math.PI, GLOWO);
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.085;
      const y = 0.86 + 0.13 * (x / 0.3) ** 2;
      const h = i % 2 ? 0.07 : 0.12;
      put(box(0.08, h, 0.1), lamp, x, y, front(x, y), 0, Math.atan2(x, 0.8), 0, GLOWO);
    }
    // the top is cut open (dark inside, a lighter rim); the lid with its stem lies on the back
    put(new CylinderGeometry(0.4, 0.4, 0.02, 22), trim, 0, PY + PH * 0.9, PZ, 0, 0, 0, '#2a0e02');
    put(new TorusGeometry(0.4, 0.025, 6, 22), trim, 0, PY + PH * 0.9, PZ, Math.PI / 2, 0, 0, '#f2a050');
    put(new SphereGeometry(0.4, 16, 6, 0, Math.PI * 2, 0, 0.9).scale(1, 0.45, 1), trim, 0.05, 1.25, -1.28, -1.1, 0, 0.2, ORANGE);
    put(rod([0.05, 1.42, -1.42], [0.1, 1.55, -1.5], 0.04, 7), trim, 0, 0, 0, 0, 0, 0, '#5a4a20');
    // the skeleton driver: ribcage, spine, skull with glowing green eyes, bony arms on the wheel
    put(rb(0.34, 0.34, 0.2, 0.08), trim, 0, 1.82, -0.5, 0.1, 0, 0, BONE);
    for (let i = 0; i < 3; i++) put(box(0.35, 0.025, 0.21), trim, 0, 1.73 + i * 0.08, -0.5, 0.1, 0, 0, '#1a1410');
    put(rod([0, 1.6, -0.6], [0, 2.0, -0.56], 0.03, 6), trim, 0, 0, 0, 0, 0, 0, BONE);
    put(new SphereGeometry(0.15, 16, 12).scale(1, 1.05, 1.05), trim, 0, 2.14, -0.47, 0, 0, 0, BONE);
    put(rb(0.18, 0.07, 0.14, 0.03), trim, 0, 2.0, -0.42, 0, 0, 0, BONE);
    for (const sx of [-1, 1]) {
      put(new SphereGeometry(0.045, 10, 8), trim, sx * 0.058, 2.15, -0.34, 0, 0, 0, '#100c08');
      put(new SphereGeometry(0.018, 8, 6), lamp, sx * 0.058, 2.15, -0.31, 0, 0, 0, GHOST);
      const sh = [sx * 0.2, 1.95, -0.52];
      const el = [sx * 0.28, 1.72, -0.3];
      const ha = [sx * 0.15, 1.82, -0.06];
      put(rod(sh, el, 0.024, 6), trim, 0, 0, 0, 0, 0, 0, BONE);
      put(rod(el, ha, 0.02, 6), trim, 0, 0, 0, 0, 0, 0, BONE);
      put(new SphereGeometry(0.035, 8, 6), trim, ...el, 0, 0, 0, BONE);
      put(new SphereGeometry(0.04, 8, 6), trim, ...ha, 0, 0, 0, BONE);
    }
    put(new SphereGeometry(0.02, 6, 4).scale(1, 1.4, 1), trim, 0, 2.08, -0.33, 0, 0, 0, '#100c08');
    for (let i = -2; i <= 2; i++) put(box(0.022, 0.03, 0.01), trim, i * 0.03, 2.03, -0.35, 0, 0, 0, '#f8f4ea');
    // the steering wheel + column
    put(new TorusGeometry(0.15, 0.018, 6, 20), trim, 0, 1.82, -0.04, -0.5, 0, 0, '#1a1a1e');
    put(rod([0, 1.82, -0.04], [0, 1.3, 0.38], 0.022, 6), chrome, 0, 0, 0, 0, 0, 0);
    // a witch hat (brim + bent cone), its band in the paint colour
    put(new CylinderGeometry(0.3, 0.3, 0.02, 22), trim, 0, 2.28, -0.48, -0.12, 0, 0, '#22102e');
    put(new CylinderGeometry(0.155, 0.16, 0.06, 18), paint, 0, 2.32, -0.49, -0.12, 0, 0);
    put(new ConeGeometry(0.15, 0.38, 16), trim, 0, 2.53, -0.52, -0.12, 0, 0, '#22102e');
    put(new ConeGeometry(0.06, 0.18, 10), trim, 0, 2.76, -0.62, -0.6, 0, 0, '#22102e');
    // rear: round tail lamps on the crossbar, reverse lamps, the plate
    const tails = [];
    for (const sx of [-1, 1]) {
      roundLamp(k, sx * 0.34, 0.48, -2.18, 0.07, 'tail', 0, 0, -1);
      put(box(0.06, 0.04, 0.02), rev, sx * 0.16, 0.44, -2.2);
      tails.push([sx * 0.34, 0.48, -2.25]);
    }
    plate(k, 0.5, -2.21, -1, 0.26, 0.08);
    return { heads, tails, wheel: { spokes: 5, spoke: '#ff7a1a', lip: '#15151a', caliper: '#7dff3d' } };
  },

  huss(k) {
    const { put, T, paint, trim, chrome, tail, rev } = k;
    const BASE = '#2a2c34';
    const BELT = '#111216';
    const RAIL = '#b8bcc8';
    const SKIN = '#e0a878';
    // the running machine: base, belt with slats, end rollers, side rails, axles
    put(rb(1.12, 0.18, 3.3, 0.04), trim, 0, 0.42, 0, 0, 0, 0, BASE);
    put(box(0.94, 0.03, 2.9), trim, 0, 0.525, -0.05, 0, 0, 0, BELT);
    for (let i = 0; i < 14; i++) put(box(0.92, 0.006, 0.02), trim, 0, 0.542, -1.4 + i * 0.2, 0, 0, 0, '#3a3c44');
    for (const z of [1.42, -1.5]) put(cylX(0.075, 0.96, 12), chrome, 0, 0.5, z, 0, 0, 0);
    for (const sx of [-1, 1]) {
      put(rb(0.09, 0.1, 3.05, 0.02), trim, sx * 0.53, 0.55, -0.05, 0, 0, 0, RAIL);
      put(box(0.094, 0.02, 2.9), trim, sx * 0.53, 0.56, -0.05, 0, 0, 0, '#ff3d9a');
    }
    for (const z of [T.a, -T.b]) put(cylX(0.04, 1.4, 10), trim, 0, T.wheelR, z, 0, 0, 0, '#202228');
    // the console: two uprights, side handrails, a screen counting the "huss"es
    for (const sx of [-1, 1]) {
      put(rod([sx * 0.5, 0.56, 1.35], [sx * 0.44, 1.45, 1.2], 0.035, 8), trim, 0, 0, 0, 0, 0, 0, RAIL);
      put(rod([sx * 0.46, 1.12, 1.28], [sx * 0.46, 1.12, 0.55], 0.03, 8), trim, 0, 0, 0, 0, 0, 0, '#2a2c34');
    }
    put(rb(1.0, 0.3, 0.14, 0.04), trim, 0, 1.52, 1.2, -0.5, 0, 0, BASE);
    put(box(0.6, 0.16, 0.01), trim, 0, 1.53, 1.13, -0.5, 0, 0, '#3dffb0');
    // lamps: round headlamps in the front of the base, tail lamps at the back
    const heads = [];
    const tails = [];
    for (const sx of [-1, 1]) {
      roundLamp(k, sx * 0.35, 0.44, 1.66, 0.065, HEAD, 0, 0, 1, '#3a3d46');
      heads.push([sx * 0.35, 0.44, 1.72]);
      put(box(0.14, 0.06, 0.02), tail, sx * 0.36, 0.44, -1.66);
      put(box(0.05, 0.04, 0.02), rev, sx * 0.18, 0.44, -1.66);
      tails.push([sx * 0.36, 0.44, -1.72]);
    }
    // the runner, mid-stride, facing forward (+z): shoes, legs, shorts, tank top (paint), arms pumping
    const limb = (pts, r, col) => {
      for (let i = 0; i < pts.length - 1; i++) put(rod(pts[i], pts[i + 1], r, 8), trim, 0, 0, 0, 0, 0, 0, col);
      for (let i = 1; i < pts.length - 1; i++) put(new SphereGeometry(r, 8, 6), trim, pts[i][0], pts[i][1], pts[i][2], 0, 0, 0, col);
    };
    limb([[0.11, 1.34, -0.1], [0.11, 0.98, 0.22], [0.11, 0.6, 0.08]], 0.055, SKIN); // front leg (planted)
    limb([[-0.11, 1.34, -0.1], [-0.11, 0.96, -0.36], [-0.11, 0.82, -0.68]], 0.055, SKIN); // back leg (kicked up)
    put(rb(0.13, 0.1, 0.26, 0.04), trim, 0.11, 0.6, 0.14, 0, 0, 0, '#f2f2f6');
    put(rb(0.13, 0.1, 0.26, 0.04), trim, -0.11, 0.84, -0.74, -0.8, 0, 0, '#f2f2f6');
    put(rb(0.4, 0.22, 0.28, 0.06), trim, 0, 1.36, -0.1, 0, 0, 0, '#1a1c4a');
    put(rb(0.42, 0.5, 0.26, 0.08), paint, 0, 1.7, -0.06, 0.15, 0, 0);
    limb([[0.25, 1.88, -0.04], [0.31, 1.64, 0.16], [0.24, 1.82, 0.34]], 0.045, SKIN); // arm forward
    limb([[-0.25, 1.88, -0.04], [-0.31, 1.62, -0.28], [-0.27, 1.46, -0.14]], 0.045, SKIN); // arm back
    // the head: headband, squinting eyes, puffed cheeks, an open "huss" mouth, sweat flying off
    put(new SphereGeometry(0.17, 14, 10), trim, 0, 2.12, 0.0, 0, 0, 0, SKIN);
    put(new CylinderGeometry(0.175, 0.175, 0.05, 16), trim, 0, 2.2, 0.0, 0, 0, 0, '#ff2a3a');
    put(new SphereGeometry(0.15, 12, 8).scale(1, 0.6, 1), trim, 0, 2.27, -0.02, 0, 0, 0, '#2a1a10');
    for (const sx of [-1, 1]) {
      put(new SphereGeometry(0.065, 10, 8), trim, sx * 0.11, 2.05, 0.1, 0, 0, 0, '#f0a07a');
      put(box(0.06, 0.014, 0.01), trim, sx * 0.065, 2.14, 0.165, 0, 0, sx * 0.3, '#1a0c06');
    }
    put(new SphereGeometry(0.045, 10, 8).scale(1, 1.2, 0.6), trim, 0, 2.03, 0.16, 0, 0, 0, '#3a0a08');
    for (const [x, y, z, r] of [[0.2, 2.3, -0.22, 0.03], [-0.22, 2.2, -0.32, 0.026], [0.05, 2.4, -0.38, 0.024], [0.26, 2.15, -0.42, 0.02]]) put(new SphereGeometry(r, 8, 6).scale(0.8, 1.3, 0.8), trim, x, y, z, 0, 0, 0, '#9fe8ff');
    return { heads, tails, wheel: { style: 'disc', spoke: '#ff3d9a', lip: '#2a2c34', caliper: '#1a1b20' } };
  },

  // ---- Bubble (MOCHI): a tall kei box car (big round "eyes", a smile, roof rack, engine vents at the back) ----
  bubble(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const AR = R + 0.07;
    const A = { axles: [T.a, -T.b], y: R, r: AR, x: T.halfW - 0.32 };
    const sh = makeShell({
      smooth: 'mono', NT: 4.5, NB: 8, arches: A,
      keys: [
        [-1.7, 0.64, 0.28, 0.72, 0.8, 0],
        [-1.64, 0.71, 0.22, 0.8, 0.86, 0],
        [-1.2, 0.74, 0.2, 0.82, 0.88, 0.02],
        [0.0, 0.74, 0.2, 0.8, 0.86, 0.01],
        [1.0, 0.74, 0.2, 0.8, 0.86, 0.02],
        [1.36, 0.73, 0.21, 0.76, 0.84, 0],
        [1.58, 0.7, 0.24, 0.68, 0.74, 0],
        [1.7, 0.6, 0.28, 0.56, 0.62, 0],
      ],
    });
    shellPut(k, sh, { arches: A });
    cabinPut(k, sh.cabin([
      [-1.66, 0.69, 0.62, 0.86],
      [-1.6, 0.7, 0.64, 1.54],
      [-1.0, 0.71, 0.65, 1.62],
      [0.3, 0.71, 0.65, 1.62],
      [0.72, 0.72, 0.64, 1.55],
      [1.22, 0.73, 0.62, 0.9],
    ], { smooth: 'mono', tumble: 0.02, crown: 0.03, paint: framed({ roof: [-1.45, 0.55], pillars: [[-1.66, -1.3], [-0.28, -0.14]] }) }));
    seam(k, sh, 0.55, 0.24, 0.84, 6, -0.05);
    seam(k, sh, -0.2, 0.24, 0.84, 6);
    seam(k, sh, -1.0, 0.24, 0.84, 6);
    handles(k, sh, 0.35, 0.74, '#f2f2ee');
    handles(k, sh, -0.4, 0.74, '#f2f2ee');
    strip(k, sh, -1.6, 1.55, 0.52, trim, '#f2f2ee', 0.018, 24, 0.004); // a cream belt stripe
    strip(k, sh, -1.6, 1.55, 0.47, trim, '#7dff3d', 0.006, 24, 0.004);
    for (const sx of [-1, 1]) {
      put(rb(0.06, 0.06, 1.2, 0.025), trim, sx * 0.73, 0.23, -0.04, 0, 0, 0, PLASTIC); // sill
      for (let i = 0; i < 4; i++) put(box(0.012, 0.03, 0.2), trim, sx * (sh.side(-1.35, 0.72 - i * 0.05) + 0.004), 0.72 - i * 0.05, -1.35, 0, 0, 0, DARK); // engine vents
      put(rb(0.012, 0.025, 0.06, 0.008), lamp, sx * (sh.side(1.2, 0.66) + 0.006), 0.66, 1.2, 0, 0, 0, AMBER);
    }
    mirrors(k, 0.72, 0.98, 0.95, 0.85, 0.08);
    // roof rack (rails + cross bars + a little crate)
    for (const sx of [-1, 1]) for (const p of tube([[sx * 0.56, 1.64, 0.4], [sx * 0.56, 1.7, 0.3], [sx * 0.56, 1.7, -1.2], [sx * 0.56, 1.64, -1.3]], 0.016, 6)) put(p, trim, 0, 0, 0, 0, 0, 0, '#c9ccd6');
    for (const z of [0.1, -0.5, -1.0]) put(rod([-0.56, 1.7, z], [0.56, 1.7, z], 0.014, 6), trim, 0, 0, 0, 0, 0, 0, '#c9ccd6');
    put(rb(0.62, 0.22, 0.5, 0.03), trim, 0, 1.82, -0.5, 0, 0.1, 0, '#c88a4a');
    put(box(0.64, 0.02, 0.06), trim, 0, 1.86, -0.5, 0, 0.1, 0, '#7a4f25');
    // front: big round eyes, a smile, little bumper
    const heads = [];
    for (const sx of [-1, 1]) {
      roundLamp(k, sx * 0.44, 0.64, 1.66, 0.1, HEAD, -0.12);
      put(disc(0.035, 12), trim, sx * 0.44, 0.66, 1.69, -0.12, 0, 0, DARK);
      put(new SphereGeometry(0.012, 6, 4), lamp, sx * 0.425, 0.69, 1.7, 0, 0, 0, WARM);
      heads.push([sx * 0.44, 0.64, 1.75]);
    }
    put(new TorusGeometry(0.17, 0.02, 6, 20, Math.PI), trim, 0, 0.56, 1.69, -0.1, 0, Math.PI, DARK); // the smile
    put(rb(1.36, 0.12, 0.12, 0.05), trim, 0, 0.3, 1.66, 0, 0, 0, '#e9e9e2');
    plate(k, 0.38, 1.73, 1, 0.3, 0.07);
    for (const sx of [-1, 1]) put(rod([sx * 0.04, 0.9, 1.25], [sx * 0.4, 0.9, 1.2], 0.008, 5), trim, 0, 0, 0, 0, 0, 0, DARK);
    // rear: round tail lamps, hatch handle, a tiny exhaust, a sticker
    const tails = [];
    for (const sx of [-1, 1]) {
      roundLamp(k, sx * 0.52, 0.66, -1.69, 0.065, 'tail', 0, 0, -1);
      put(box(0.07, 0.03, 0.02), rev, sx * 0.52, 0.55, -1.7);
      tails.push([sx * 0.52, 0.66, -1.76]);
    }
    put(rb(1.36, 0.12, 0.12, 0.05), trim, 0, 0.3, -1.66, 0, 0, 0, '#e9e9e2');
    plate(k, 0.46, -1.71, -1, 0.3, 0.07);
    put(rb(0.18, 0.03, 0.03, 0.01), trim, 0, 0.62, -1.72, 0, 0, 0, CHROME);
    put(cylZ(0.035, 0.035, 0.14, 12, true), chrome, 0.4, 0.2, -1.7);
    put(disc(0.07, 16), trim, -0.3, 0.98, -1.68, 0, 0, 0, '#7dff3d'); // round sticker on the back glass
    return { heads, tails, wheel: { spokes: 4, spoke: '#f2f2ee', lip: '#e9e9e2', caliper: '#7dff3d' } };
  },

  // ---- Tempest RS (KAZE): a rally sedan (hood scoop, lamp pod, big wing, mud flaps, roof vent, door roundels) ----
  tempest(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const AR = R + 0.09;
    const A = { axles: [T.a, -T.b], y: R, r: AR, x: T.halfW - 0.38 };
    const sh = makeShell({
      smooth: 'mono', NT: 3.0, NB: 6, arches: A,
      keys: [
        [-2.28, 0.78, 0.3, 0.72, 0.8, 0],
        [-2.2, 0.86, 0.22, 0.8, 0.88, 0],
        [-1.8, 0.91, 0.2, 0.82, 0.9, 0.06],
        [-1.3, 0.92, 0.19, 0.8, 0.88, 0.08],
        [-0.6, 0.9, 0.19, 0.76, 0.84, 0.03],
        [0.4, 0.89, 0.19, 0.74, 0.82, 0.01],
        [1.28, 0.92, 0.19, 0.76, 0.8, 0.08],
        [1.7, 0.9, 0.2, 0.72, 0.74, 0.04],
        [2.05, 0.84, 0.22, 0.6, 0.62, 0],
        [2.28, 0.7, 0.26, 0.48, 0.5, 0],
      ],
    });
    shellPut(k, sh, { arches: A, flare: 0.04 });
    cabinPut(k, sh.cabin([
      [-1.82, 0.8, 0.6, 0.9],
      [-1.4, 0.82, 0.66, 1.18],
      [-0.8, 0.83, 0.68, 1.38],
      [-0.1, 0.83, 0.69, 1.42],
      [0.4, 0.84, 0.68, 1.38],
      [0.95, 0.86, 0.66, 1.05],
      [1.25, 0.87, 0.64, 0.8],
    ], { smooth: 'mono', tumble: 0.03, paint: framed({ roof: [-1.1, 0.4], pillars: [[-1.82, -1.25], [-0.36, -0.22]] }) }));
    seam(k, sh, 0.85, 0.24, 0.76, 6, -0.12);
    seam(k, sh, -0.3, 0.24, 0.8, 6);
    seam(k, sh, -1.25, 0.24, 0.8, 6, 0.1);
    handles(k, sh, 0.6, 0.72, DARK);
    handles(k, sh, -0.55, 0.74, DARK);
    // livery: two hood/roof stripes, a white door roundel with a number plate-dark ring, sill stripe
    topStripe(k, sh, -2.1, 2.15, 0.14, 0.1, '#f2f2f6', 22);
    strip(k, sh, -2.0, 2.0, 0.34, trim, '#f2f2f6', 0.03, 30, 0.004);
    for (const sx of [-1, 1]) {
      put(cylX(0.2, 0.01, 24), trim, sx * (sh.side(0.15, 0.52) + 0.006), 0.52, 0.15, 0, 0, 0, '#f2f2f6');
      put(cylX(0.13, 0.012, 20), trim, sx * (sh.side(0.15, 0.52) + 0.008), 0.52, 0.15, 0, 0, 0, '#16161c');
      put(rb(0.06, 0.06, 1.7, 0.025), trim, sx * 0.9, 0.22, -0.02, 0, 0, 0, PLASTIC);
      // mud flaps behind each wheel
      for (const az of A.axles) put(box(0.3, 0.26, 0.012), trim, sx * (T.halfW - 0.2), 0.16, az - AR - 0.05, 0, 0, 0, '#1a1a20');
      put(rb(0.012, 0.025, 0.06, 0.008), lamp, sx * (sh.side(1.05, 0.62) + 0.006), 0.62, 1.05, 0, 0, 0, AMBER);
    }
    mirrors(k, 0.88, 0.92, 0.98, 0.9, 0.08);
    // roof vent + antenna, hood scoop + vents
    put(rb(0.3, 0.06, 0.32, 0.02), paint, 0, 1.46, 0.0, 0.05, 0, 0);
    put(box(0.24, 0.035, 0.02), trim, 0, 1.47, 0.16, 0, 0, 0, DARK);
    put(rod([0.2, 1.42, -0.9], [0.22, 1.78, -1.0], 0.006, 5), trim, 0, 0, 0, 0, 0, 0, DARK);
    put(rb(0.5, 0.09, 0.42, 0.03), paint, 0, sh.top(1.55, 0.25) + 0.035, 1.55, -0.06, 0, 0);
    put(box(0.4, 0.05, 0.02), trim, 0, sh.top(1.55, 0.25) + 0.05, 1.77, 0, 0, 0, DARK);
    for (const sx of [-1, 1]) louvres(k, sh, 1.6, 1.9, 4, 0.18, sx * 0.48);
    // front: lamps, mesh grille, a 4-lamp pod, splitter, tow hook
    const heads = [];
    for (const sx of [-1, 1]) {
      const z = 2.1;
      const y = sh.top(z, 0.58) + 0.004;
      put(rb(0.36, 0.05, 0.16, 0.015), trim, sx * 0.58, y - 0.02, z, -0.45, sx * 0.12, 0, DARK);
      put(box(0.26, 0.03, 0.1), lamp, sx * 0.6, y - 0.005, z + 0.02, -0.45, sx * 0.12, 0, HEAD);
      heads.push([sx * 0.58, y - 0.02, z + 0.16]);
    }
    grille(k, 0, 0.36, 2.25, 0.7, 0.14, 3, { frame: DARK, slat: '#2a2a32' });
    put(rb(1.2, 0.05, 0.08, 0.02), trim, 0, 0.62, 2.24, 0, 0, 0, '#1a1a20'); // lamp pod bar
    for (const x of [-0.45, -0.15, 0.15, 0.45]) roundLamp(k, x, 0.62, 2.3, 0.075, HEAD, 0, 0, 1, DARK);
    put(box(1.6, 0.03, 0.22), trim, 0, 0.2, 2.2, 0, 0, 0, '#1a1a20');
    put(rb(0.05, 0.1, 0.12, 0.012), trim, 0.4, 0.24, 2.3, 0, 0, 0, '#ff3d9a');
    plate(k, 0.24, 2.29, 1, 0.34, 0.08);
    for (const sx of [-1, 1]) put(rod([sx * 0.04, 0.86, 1.18], [sx * 0.42, 0.86, 1.12], 0.008, 5), trim, 0, 0, 0, 0, 0, 0, DARK);
    // rear: big wing on uprights with end plates, lamps, diffuser, fat exhaust
    put(fin([[0.86, -1.82], [-0.86, -1.82], [-0.88, -2.12], [0.88, -2.12]], 0.04, 'flat'), trim, 0, 1.12, 0, 0, 0, 0, CARBON);
    for (const sx of [-1, 1]) {
      put(fin([[-1.76, 1.04], [-2.16, 1.06], [-2.18, 1.24], [-1.8, 1.22]], 0.022), trim, sx * 0.885, 0, 0, 0, 0, 0, CARBON);
      put(fin([[-1.86, 0.84], [-2.0, 0.84], [-2.06, 1.12], [-1.94, 1.12]], 0.03), trim, sx * 0.45, 0, 0, 0, 0, 0, CARBON);
    }
    const tails = [];
    for (const sx of [-1, 1]) {
      put(rb(0.36, 0.12, 0.04, 0.02), trim, sx * 0.6, 0.68, -2.24, 0, 0, 0, '#22050a');
      put(box(0.3, 0.08, 0.02), tail, sx * 0.6, 0.68, -2.26);
      put(box(0.08, 0.04, 0.02), rev, sx * 0.36, 0.68, -2.26);
      tails.push([sx * 0.6, 0.68, -2.32]);
    }
    plate(k, 0.5, -2.27, -1, 0.34, 0.08);
    put(box(1.4, 0.04, 0.3), trim, 0, 0.21, -2.14, 0.18, 0, 0, CARBON);
    for (let i = -3; i <= 3; i++) put(box(0.014, 0.08, 0.26), trim, i * 0.18, 0.24, -2.16, 0.18, 0, 0, CARBON);
    put(cylZ(0.07, 0.07, 0.22, 16, true), chrome, 0.5, 0.25, -2.24);
    put(disc(0.06, 14), trim, 0.5, 0.25, -2.33, 0, 0, 0, GAP);
    return { heads, tails, wheel: { spokes: 5, twin: true, spoke: '#e8c04a', lip: '#e8c04a', caliper: '#ff3d9a' } };
  },

  // ---- Stretch (TANK): a stretch limo (chrome grille + ornament, long windows, sunroof, party lights, flags) ----
  stretch(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const AR = R + 0.08;
    const A = { axles: [T.a, -T.b], y: R, r: AR, x: T.halfW - 0.4 };
    const sh = makeShell({
      smooth: 'mono', NT: 3.4, NB: 7, arches: A,
      keys: [
        [-3.2, 0.88, 0.3, 0.7, 0.78, 0],
        [-3.1, 0.96, 0.24, 0.78, 0.86, 0],
        [-2.6, 1.0, 0.22, 0.8, 0.88, 0.03],
        [-2.1, 1.0, 0.22, 0.8, 0.88, 0.04],
        [0.0, 0.99, 0.22, 0.78, 0.86, 0],
        [2.0, 1.0, 0.22, 0.78, 0.84, 0.04],
        [2.6, 0.98, 0.23, 0.76, 0.8, 0.01],
        [3.0, 0.92, 0.25, 0.66, 0.72, 0],
        [3.2, 0.8, 0.28, 0.56, 0.6, 0],
      ],
    });
    shellPut(k, sh, { arches: A, rows: 120 });
    cabinPut(k, sh.cabin([
      [-2.55, 0.88, 0.7, 0.88],
      [-2.1, 0.9, 0.76, 1.3],
      [-1.6, 0.9, 0.78, 1.42],
      [1.0, 0.9, 0.78, 1.44],
      [1.35, 0.91, 0.76, 1.36],
      [1.85, 0.93, 0.72, 0.9],
    ], { smooth: 'mono', rows: 110, tumble: 0.025, paint: framed({ roof: [-1.9, 1.15], pillars: [[-2.55, -1.95], [-1.0, -0.85], [0.1, 0.25], [1.0, 1.12]] }) }));
    for (const z of [1.15, 0.12, -0.95, -2.0]) seam(k, sh, z, 0.26, 0.8, 6);
    for (const z of [0.9, -0.15, -1.25]) handles(k, sh, z, 0.74, CHROME);
    strip(k, sh, -3.05, 3.05, 0.58, trim, CHROME, 0.012, 50, 0.004);
    strip(k, sh, -3.0, 3.0, 0.3, trim, CHROME, 0.016, 50, 0.004);
    // party lights: a glowing strip in rainbow dots under the windows + a sunroof with a disco glow
    const PARTY = ['#ff3d9a', '#ffe14d', '#4dffd2', '#b46bff', '#ff7a2b', '#3db4ff'];
    for (const sx of [-1, 1])
      for (let i = 0; i < 26; i++) {
        const z = -1.85 + i * 0.12;
        put(new SphereGeometry(0.018, 6, 4), lamp, sx * (sh.side(z, 0.84) + 0.012), 0.84, z, 0, 0, 0, new Color(PARTY[i % PARTY.length]).multiplyScalar(2.2));
      }
    put(rb(0.9, 0.03, 1.1, 0.02), trim, 0, 1.47, -0.4, 0, 0, 0, '#050508');
    put(box(0.8, 0.01, 1.0), lamp, 0, 1.475, -0.4, 0, 0, 0, new Color('#b46bff').multiplyScalar(0.8));
    put(new SphereGeometry(0.11, 12, 8), chrome, 0, 1.58, -0.4); // the disco ball pokes out of the sunroof
    put(rod([0, 1.48, -0.4], [0, 1.6, -0.4], 0.008, 5), trim, 0, 0, 0, 0, 0, 0, STEEL);
    mirrors(k, 0.96, 0.94, 1.6, 1.0, 0.08);
    // front: big chrome grille, quad round lamps, ornament, chrome bumper, flags
    const heads = [];
    grille(k, 0, 0.52, 3.17, 0.66, 0.24, 6, { frame: CHROME, slat: CHROME, t: 0.035 });
    for (const sx of [-1, 1]) {
      for (const dx of [0.52, 0.72]) roundLamp(k, sx * dx, 0.56, 3.12, 0.07, HEAD);
      heads.push([sx * 0.62, 0.56, 3.22]);
      put(rod([sx * 0.88, 0.8, 2.75], [sx * 0.88, 1.12, 2.75], 0.008, 5), chrome, 0, 0, 0);
      put(fin([[2.75, 1.12], [2.55, 1.1], [2.55, 0.98], [2.75, 1.0]], 0.008), trim, sx * 0.88, 0, 0, 0, 0, 0, '#ffaa2b');
      put(rb(0.012, 0.025, 0.06, 0.008), lamp, sx * (sh.side(2.5, 0.6) + 0.006), 0.6, 2.5, 0, 0, 0, AMBER);
    }
    put(rb(1.9, 0.1, 0.1, 0.04), chrome, 0, 0.3, 3.18);
    put(fin([[3.06, 0.8], [2.96, 0.8], [3.0, 0.94]], 0.02), chrome, 0, 0, 0); // bonnet ornament
    plate(k, 0.3, 3.24, 1, 0.36, 0.09);
    for (const sx of [-1, 1]) put(rod([sx * 0.04, 0.9, 2.05], [sx * 0.46, 0.9, 2.0], 0.008, 5), trim, 0, 0, 0, 0, 0, 0, DARK);
    // rear: tall tail lamps, chrome bumper + trim, twin pipes
    const tails = [];
    for (const sx of [-1, 1]) {
      put(rb(0.16, 0.3, 0.04, 0.02), trim, sx * 0.78, 0.6, -3.15, 0, 0, 0, '#22050a');
      put(box(0.12, 0.26, 0.02), tail, sx * 0.78, 0.6, -3.17);
      put(box(0.1, 0.04, 0.02), rev, sx * 0.55, 0.62, -3.18);
      tails.push([sx * 0.78, 0.62, -3.24]);
      put(cylZ(0.04, 0.04, 0.16, 12, true), chrome, sx * 0.6, 0.2, -3.16);
    }
    put(rb(1.9, 0.1, 0.1, 0.04), chrome, 0, 0.3, -3.18);
    put(box(1.0, 0.03, 0.02), trim, 0, 0.7, -3.18, 0, 0, 0, CHROME);
    plate(k, 0.48, -3.19, -1, 0.36, 0.09);
    return { heads, tails, wheel: { style: 'disc', spoke: CHROME, lip: '#f4f4f0', caliper: '#ffaa2b' } };
  },

  // ---- Volt (VIXEN): a sleek electric fastback (no grille, light bars front + back, glass roof, lightning decals) ----
  volt(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const AR = R + 0.08;
    const A = { axles: [T.a, -T.b], y: R, r: AR, x: T.halfW - 0.38 };
    const sh = makeShell({
      smooth: 'cr', NT: 2.6, NB: 5.5, arches: A,
      keys: [
        [-2.3, 0.78, 0.32, 0.66, 0.74, 0],
        [-2.2, 0.9, 0.24, 0.76, 0.84, 0],
        [-1.7, 0.95, 0.2, 0.8, 0.86, 0.05],
        [-1.3, 0.96, 0.19, 0.78, 0.85, 0.06],
        [-0.4, 0.94, 0.19, 0.74, 0.82, 0.02],
        [0.6, 0.93, 0.19, 0.72, 0.78, 0.01],
        [1.32, 0.95, 0.19, 0.7, 0.72, 0.06],
        [1.8, 0.92, 0.2, 0.62, 0.62, 0.02],
        [2.15, 0.84, 0.22, 0.5, 0.5, 0],
        [2.3, 0.68, 0.26, 0.4, 0.42, 0],
      ],
    });
    shellPut(k, sh, { arches: A });
    cabinPut(k, sh.cabin([
      [-2.05, 0.8, 0.6, 0.84],
      [-1.4, 0.83, 0.66, 1.12],
      [-0.7, 0.84, 0.68, 1.3],
      [0.0, 0.84, 0.68, 1.34],
      [0.5, 0.86, 0.66, 1.26],
      [1.1, 0.88, 0.62, 0.86],
      [1.38, 0.89, 0.6, 0.72],
    ], { smooth: 'mono', tumble: 0.03, paint: framed({ pillars: [[-2.05, -1.55]] }) }));
    seam(k, sh, 0.95, 0.24, 0.7, 6, -0.12);
    seam(k, sh, -0.2, 0.24, 0.76, 6);
    seam(k, sh, -1.3, 0.26, 0.74, 6, 0.1);
    for (const z of [0.7, -0.45]) for (const sx of [-1, 1]) put(box(0.008, 0.02, 0.14), trim, sx * (sh.side(z, 0.7) + 0.003), 0.7, z, 0, 0, 0, '#c9ccd6'); // flush handles
    strip(k, sh, -2.0, 2.0, 0.28, lamp, EBLUE, 0.008, 30, 0.004); // glowing sill line
    for (const sx of [-1, 1]) {
      put(rb(0.06, 0.06, 1.9, 0.025), trim, sx * 0.94, 0.22, -0.02, 0, 0, 0, '#16161c');
      // lightning bolt decal on each door
      const x = sx * (sh.side(0.3, 0.5) + 0.006);
      put(fin([[0.75, 0.62], [0.25, 0.5], [0.35, 0.49], [-0.2, 0.36], [0.15, 0.48], [0.05, 0.49], [0.5, 0.63]], 0.006), lamp, x, 0, 0, 0, 0, 0, new Color('#b46bff').multiplyScalar(1.6));
    }
    put(rb(0.16, 0.06, 0.04, 0.02), trim, -0.93, 0.66, -1.5, 0, Math.PI / 2, 0, '#2a2a32'); // charge-port flap
    for (const sx of [-1, 1]) {
      put(rb(0.05, 0.035, 0.09, 0.012), trim, sx * 0.9, 0.86, 1.02, 0, 0, 0, CARBON); // camera stalks
      put(disc(0.012, 8), lamp, sx * 0.9, 0.86, 1.07, 0, 0, 0, EBLUE);
    }
    // front: no grille, a full-width light bar, slim heads, a low dark intake, splitter
    const heads = [];
    const fz = 2.22;
    put(box(1.3, 0.02, 0.02), lamp, 0, sh.top(fz, 0.1) - 0.02, fz + 0.02, -0.5, 0, 0, DRL);
    for (const sx of [-1, 1]) {
      const y = sh.top(2.12, 0.62) + 0.002;
      put(rb(0.34, 0.03, 0.12, 0.012), trim, sx * 0.62, y, 2.12, -0.5, sx * 0.14, 0, DARK);
      put(box(0.26, 0.012, 0.08), lamp, sx * 0.63, y + 0.012, 2.13, -0.5, sx * 0.14, 0, HEAD);
      heads.push([sx * 0.62, y, 2.26]);
    }
    put(rb(0.9, 0.09, 0.05, 0.03), trim, 0, 0.3, 2.27, 0, 0, 0, '#16161c');
    put(box(1.6, 0.025, 0.2), trim, 0, 0.21, 2.2, 0, 0, 0, '#16161c');
    plate(k, 0.44, 2.3, 1, 0.32, 0.075);
    // rear: a full-width tail bar, a small lip spoiler, diffuser (no exhaust!)
    put(fin([[-1.95, 0.87], [-2.18, 0.82], [-2.2, 0.85], [-1.95, 0.9]], 1.6), paint, 0, 0, 0);
    put(box(1.6, 0.06, 0.03), trim, 0, 0.74, -2.22, 0, 0, 0, '#22050a');
    put(box(1.54, 0.025, 0.02), tail, 0, 0.745, -2.235);
    const tails = [];
    for (const sx of [-1, 1]) {
      put(box(0.1, 0.03, 0.02), rev, sx * 0.3, 0.7, -2.24);
      tails.push([sx * 0.66, 0.74, -2.3]);
    }
    plate(k, 0.5, -2.27, -1, 0.32, 0.075);
    put(box(1.3, 0.04, 0.28), trim, 0, 0.21, -2.12, 0.18, 0, 0, '#16161c');
    for (let i = -2; i <= 2; i++) put(box(0.014, 0.08, 0.24), trim, i * 0.22, 0.24, -2.14, 0.18, 0, 0, '#16161c');
    return { heads, tails, wheel: { spokes: 5, spoke: '#1c1d24', lip: '#c9ccd6', caliper: '#b46bff' } };
  },

  // ---- Ronin (OKAMI): a rotary widebody (riveted overfenders, slim lamps, swan-neck wing, side-exit pipe, red glow) ----
  ronin(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const AR = R + 0.09;
    const A = { axles: [T.a, -T.b], y: R, r: AR, x: T.halfW - 0.42 };
    const RED = new Color('#ff2a2a').multiplyScalar(1.8);
    const sh = makeShell({
      smooth: 'mono', NT: 3.0, NB: 6.5, arches: A,
      keys: [
        [-2.25, 0.8, 0.3, 0.66, 0.72, 0],
        [-2.17, 0.92, 0.22, 0.74, 0.8, 0],
        [-1.8, 0.98, 0.18, 0.76, 0.82, 0.08],
        [-1.25, 1.02, 0.17, 0.75, 0.81, 0.12],
        [-0.6, 0.92, 0.17, 0.7, 0.78, 0.03],
        [0.4, 0.91, 0.17, 0.68, 0.74, 0.01],
        [1.25, 1.0, 0.17, 0.7, 0.7, 0.12],
        [1.7, 0.96, 0.18, 0.64, 0.62, 0.05],
        [2.05, 0.86, 0.2, 0.5, 0.5, 0],
        [2.25, 0.7, 0.23, 0.4, 0.42, 0],
      ],
    });
    shellPut(k, sh, { arches: A, flare: 0.07 });
    for (const az of A.axles) rivets(k, sh, az, R, AR + 0.06, 11, '#8a8e98');
    cabinPut(k, sh.cabin([
      [-1.6, 0.74, 0.54, 0.79],
      [-1.1, 0.78, 0.6, 1.0],
      [-0.55, 0.79, 0.62, 1.15],
      [0.0, 0.79, 0.62, 1.18],
      [0.4, 0.8, 0.61, 1.12],
      [0.85, 0.82, 0.58, 0.82],
      [1.05, 0.83, 0.56, 0.71],
    ], { smooth: 'mono', tumble: 0.022, paint: framed({ roof: [-0.85, 0.3], pillars: [[-1.6, -1.0]] }) }));
    seam(k, sh, 0.7, 0.22, 0.68, 6, -0.1);
    seam(k, sh, -0.6, 0.22, 0.72, 6);
    handles(k, sh, -0.45, 0.66, DARK);
    strip(k, sh, -2.0, 2.0, 0.42, lamp, RED, 0.007, 30, 0.004); // red glow line
    for (const sx of [-1, 1]) {
      put(rb(0.1, 0.07, 1.6, 0.025), trim, sx * 0.92, 0.2, -0.02, 0, 0, 0, CARBON); // skirts
      // side-exit exhaust just ahead of the rear wheel, with a hot tip
      put(cylX(0.05, 0.1, 12), chrome, sx * 0.94, 0.24, -0.72);
      put(new TorusGeometry(0.05, 0.008, 5, 14).rotateY(Math.PI / 2), lamp, sx * 0.99, 0.24, -0.72, 0, 0, 0, new Color('#ff6a2a').multiplyScalar(1.4));
    }
    mirrors(k, 0.8, 0.82, 0.62, 0.8, 0.1);
    // roof scoop + shark fin, hood vents, rotary triangle badge, hood pins
    put(rb(0.32, 0.05, 0.24, 0.02), paint, 0, 1.2, -0.25, 0.04, 0, 0);
    put(box(0.24, 0.03, 0.02), trim, 0, 1.21, -0.14, 0, 0, 0, DARK);
    for (const sx of [-1, 1]) louvres(k, sh, 1.15, 1.6, 6, 0.24, sx * 0.34);
    put(fin([[0, 1.92], [-0.07, 1.8], [0.07, 1.8]], 0.008, 'flat'), lamp, 0, sh.top(1.85, 0.05) + 0.01, 0, 0, 0, 0, RED);
    for (const sx of [-1, 1]) put(cylZ(0.016, 0.016, 0.03, 8), chrome, sx * 0.52, sh.top(1.8, 0.52) + 0.01, 1.8, -1.2);
    // front: slim lamp slots, big mouth with mesh, splitter + canards, tow hook
    const heads = [];
    for (const sx of [-1, 1]) {
      const z = 2.0;
      const y = sh.top(z, 0.6) + 0.003;
      put(rb(0.42, 0.026, 0.14, 0.01), trim, sx * 0.6, y, z, -0.32, sx * 0.14, 0, DARK);
      put(box(0.34, 0.01, 0.02), lamp, sx * 0.6, y + 0.012, z + 0.06, -0.32, sx * 0.14, 0, HEAD);
      put(box(0.3, 0.008, 0.01), lamp, sx * 0.6, y + 0.012, z - 0.04, -0.32, sx * 0.14, 0, RED);
      heads.push([sx * 0.6, y, z + 0.15]);
      put(fin([[sx * 0.66, 2.12], [sx * 0.96, 2.02], [sx * 0.96, 2.14], [sx * 0.7, 2.22]], 0.016, 'flat'), trim, 0, 0.36, 0, 0, 0, 0, CARBON);
    }
    grille(k, 0, 0.3, 2.22, 1.0, 0.14, 0, { frame: null });
    for (let i = -5; i <= 5; i++) put(box(0.01, 0.12, 0.02), trim, i * 0.09, 0.3, 2.23, 0, 0, 0, CARBON);
    put(box(1.8, 0.03, 0.28), trim, 0, 0.18, 2.16, 0, 0, 0, CARBON);
    put(rb(0.05, 0.1, 0.12, 0.012), trim, 0.38, 0.23, 2.26, 0, 0, 0, '#ff2a2a');
    plate(k, 0.44, 2.24, 1, 0.3, 0.07);
    for (const sx of [-1, 1]) put(rod([sx * 0.04, 0.78, 1.0], [sx * 0.42, 0.78, 0.96], 0.008, 5), trim, 0, 0, 0, 0, 0, 0, DARK);
    // rear: swan-neck wing (mounts from above), round quad tails, diffuser, ducktail
    put(fin([[0.96, -1.72], [-0.96, -1.72], [-0.98, -2.08], [0.98, -2.08]], 0.035, 'flat'), trim, 0, 1.1, 0, 0, 0, 0, CARBON);
    for (const sx of [-1, 1]) {
      put(fin([[-1.66, 1.02], [-2.12, 1.04], [-2.14, 1.24], [-1.72, 1.22]], 0.022), trim, sx * 0.985, 0, 0, 0, 0, 0, CARBON);
      for (const p of tube([[sx * 0.42, 0.76, -1.92], [sx * 0.42, 1.2, -1.86], [sx * 0.42, 1.14, -1.78]], 0.018, 6)) put(p, trim, 0, 0, 0, 0, 0, 0, CARBON);
    }
    put(fin([[-1.98, 0.75], [-2.22, 0.69], [-2.24, 0.72], [-1.98, 0.78]], 1.6), paint, 0, 0, 0);
    put(box(1.5, 0.1, 0.03), trim, 0, 0.6, -2.22, 0, 0, 0, '#22050a');
    const tails = [];
    for (const sx of [-1, 1]) {
      roundLamp(k, sx * 0.62, 0.6, -2.24, 0.055, 'tail', 0, 0, -1);
      roundLamp(k, sx * 0.44, 0.6, -2.24, 0.05, 'tail', 0, 0, -1);
      put(box(0.08, 0.03, 0.02), rev, sx * 0.24, 0.6, -2.245);
      tails.push([sx * 0.55, 0.6, -2.3]);
    }
    plate(k, 0.42, -2.25, -1, 0.3, 0.07);
    put(box(1.5, 0.04, 0.32), trim, 0, 0.2, -2.1, 0.18, 0, 0, CARBON);
    for (let i = -3; i <= 3; i++) put(box(0.014, 0.09, 0.28), trim, i * 0.2, 0.23, -2.12, 0.18, 0, 0, CARBON);
    return { heads, tails, wheel: { spokes: 6, twin: true, spoke: '#1a1a1f', lip: '#ff2a2a', caliper: '#ff2a2a' } };
  },

  // ---- Hornet: an open-wheel buggy with a bubble canopy and two jet pods ----
  hornet(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const WX = T.halfW - 0.16;
    const sh = makeShell({
      NT: 2.2, NB: 3.5,
      keys: [
        [-1.72, 0.36, 0.32, 0.58, 0.64, 0],
        [-1.45, 0.5, 0.25, 0.65, 0.72, 0],
        [-0.6, 0.55, 0.22, 0.66, 0.73, 0],
        [0.4, 0.5, 0.22, 0.6, 0.66, 0],
        [1.2, 0.38, 0.24, 0.5, 0.54, 0],
        [1.9, 0.22, 0.27, 0.4, 0.42, 0],
        [2.2, 0.07, 0.31, 0.34, 0.35, 0],
      ],
    });
    shellPut(k, sh, { rows: 90, cols: 64 });
    cabinPut(k, sh.cabin([
      [-1.0, 0.42, 0.2, 0.7],
      [-0.6, 0.46, 0.3, 1.0],
      [0.0, 0.46, 0.32, 1.07],
      [0.5, 0.44, 0.28, 0.97],
      [0.95, 0.38, 0.22, 0.64],
    ], { tumble: 0.05, crown: 0.05, paint: (z, kk, side) => side && kk < 1 }));
    // roll hoop + brace, side pods
    for (const p of tube([[0.44, 0.66, -0.82], [0.38, 1.12, -0.86], [-0.38, 1.12, -0.86], [-0.44, 0.66, -0.82]], 0.035, 10)) put(p, trim, 0, 0, 0, 0, 0, 0, CARBON);
    put(rod([0, 1.13, -0.86], [0, 0.72, -1.5], 0.03, 8), trim, 0, 0, 0, 0, 0, 0, CARBON);
    // suspension: wishbones + coilovers to every wheel hub
    for (const az of [T.a, -T.b])
      for (const sx of [-1, 1]) {
        const hub = [sx * (WX - 0.12), R, az];
        for (const [dy, dz] of [[0.06, 0.18], [0.06, -0.18], [-0.08, 0.16], [-0.08, -0.16]]) put(rod([sx * 0.4, R + dy, az + dz], [hub[0], R + dy * 0.6, az], 0.016, 6), trim, 0, 0, 0, 0, 0, 0, '#1d1e24');
        put(rod([sx * 0.42, R + 0.34, az - 0.05], [sx * (WX - 0.18), R + 0.05, az], 0.024, 8), chrome, 0, 0, 0);
        const at = (t) => [sx * (0.42 + (WX - 0.6) * t), R + 0.34 - 0.29 * t, az - 0.05];
        put(rod(at(0.18), at(0.72), 0.042, 10), trim, 0, 0, 0, 0, 0, 0, '#ff6a1a'); // spring
      }
    // nerf bars between the wheels
    for (const sx of [-1, 1]) for (const p of tube([[sx * 0.5, 0.34, -0.82], [sx * 0.86, 0.36, -0.7], [sx * 0.86, 0.36, 0.7], [sx * 0.44, 0.34, 0.82]], 0.03, 8)) put(p, trim, 0, 0, 0, 0, 0, 0, CARBON);
    // jet pods on pylons: intake lip + spinner at the front, nozzle petals at the back
    const nozzles = [];
    const PX = 0.62;
    const PY = 0.98;
    const PZ = -1.3;
    const nacelle = latheZ([[0.14, -0.86], [0.2, -0.82], [0.235, -0.6], [0.25, -0.2], [0.25, 0.32], [0.24, 0.66], [0.225, 0.8], [0.2, 0.82]], 20);
    for (const sx of [-1, 1]) {
      const x = sx * PX;
      put(nacelle, paint, x, PY, PZ);
      put(new TorusGeometry(0.205, 0.025, 8, 22), chrome, x, PY, PZ + 0.82);
      put(disc(0.19, 20), trim, x, PY, PZ + 0.78, 0, 0, 0, '#0c0c10');
      for (let i = 0; i < 12; i++) put(box(0.012, 0.17, 0.02), trim, x, PY, PZ + 0.785, 0, 0, (i / 12) * Math.PI * 2 + 0.3, '#3a3d46'); // fan blades
      put(new CylinderGeometry(0.0, 0.06, 0.12, 14).rotateX(Math.PI / 2), chrome, x, PY, PZ + 0.82);
      put(cylZ(0.17, 0.14, 0.14, 18, true), trim, x, PY, PZ - 0.92, 0, 0, 0, '#2a2c33'); // petals
      put(disc(0.13, 16), trim, x, PY, PZ - 0.86, 0, 0, 0, '#ff5a1a');
      put(new TorusGeometry(0.172, 0.012, 5, 20), chrome, x, PY, PZ - 0.99);
      put(fin([[PZ + 0.4, 0.68], [PZ - 0.5, 0.66], [PZ - 0.6, 0.9], [PZ + 0.3, 0.9]], 0.05), trim, sx * 0.5, 0, 0, 0, 0, 0, CARBON); // pylon
      put(fin([[PZ - 0.35, PY + 0.2], [PZ - 0.9, PY + 0.22], [PZ - 0.95, PY + 0.52], [PZ - 0.7, PY + 0.52]], 0.03), paint, x, 0, 0); // fin
      put(box(0.012, 0.012, 1.0), lamp, sx * (PX + 0.25), PY, PZ, 0, 0, 0, AMBER);
      nozzles.push([x, PY, PZ - 0.95, 0.15]);
    }
    // nose: front wing with end plates, round lamps, number disc
    put(fin([[0.75, 1.85], [-0.75, 1.85], [-0.7, 2.12], [0.7, 2.12]], 0.03, 'flat'), trim, 0, 0.3, 0, 0, 0, 0, CARBON);
    const heads = [];
    for (const sx of [-1, 1]) {
      put(fin([[1.82, 0.26], [2.16, 0.26], [2.12, 0.42], [1.86, 0.42]], 0.02), trim, sx * 0.76, 0, 0, 0, 0, 0, CARBON);
      roundLamp(k, sx * 0.19, 0.45, 1.76, 0.06, HEAD, -0.3, sx * 0.25);
      heads.push([sx * 0.19, 0.45, 1.84]);
    }
    for (const sx of [-1, 1]) put(cylX(0.1, 0.01), trim, sx * (sh.side(-0.2, 0.48) + 0.006), 0.48, -0.2, 0, 0, 0, PLATE); // number discs
    // tail: light bar + reverse lamp, tow loop
    put(box(0.5, 0.05, 0.02), tail, 0, 0.56, -1.725);
    put(box(0.12, 0.035, 0.02), rev, 0, 0.47, -1.725);
    put(new TorusGeometry(0.05, 0.012, 5, 12), trim, 0, 0.38, -1.75, 0, Math.PI / 2, 0, '#e0202c');
    return { heads, tails: [[0, 0.56, -1.8]], nozzles, wheel: { spokes: 6, spoke: '#ff6a1a', lip: '#1d1e24', caliper: '#1d1e24' } };
  },

  // ---- Kitsune: a featherweight drift coupe (riveted overfenders, big wing, cage, tow straps) ----
  kitsune(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const AR = R + 0.085;
    const A = { axles: [T.a, -T.b], y: R, r: AR, x: T.halfW - 0.38 };
    const sh = makeShell({
      smooth: 'mono', NT: 3.0, NB: 6.5, arches: A,
      keys: [
        [-2.09, 0.74, 0.3, 0.7, 0.74, 0],
        [-2.03, 0.84, 0.22, 0.77, 0.81, 0],
        [-1.82, 0.88, 0.19, 0.8, 0.84, 0.05],
        [-1.23, 0.89, 0.18, 0.79, 0.83, 0.08],
        [-0.6, 0.87, 0.18, 0.75, 0.8, 0.03],
        [0.2, 0.86, 0.18, 0.72, 0.77, 0.01],
        [0.8, 0.87, 0.18, 0.73, 0.76, 0.03],
        [1.17, 0.88, 0.18, 0.76, 0.75, 0.07],
        [1.5, 0.87, 0.19, 0.72, 0.69, 0.04],
        [1.8, 0.83, 0.2, 0.6, 0.6, 0.01],
        [1.97, 0.76, 0.22, 0.5, 0.52, 0],
        [2.09, 0.6, 0.25, 0.42, 0.44, 0],
      ],
    });
    shellPut(k, sh, { arches: A, flare: 0.055 });
    for (const az of A.axles) rivets(k, sh, az, R, AR + 0.05, 9);
    cabinPut(k, sh.cabin([
      [-1.62, 0.72, 0.5, 0.84],
      [-1.15, 0.76, 0.58, 1.06],
      [-0.62, 0.77, 0.62, 1.2],
      [-0.1, 0.77, 0.63, 1.23],
      [0.32, 0.78, 0.62, 1.18],
      [0.72, 0.8, 0.6, 1.0],
      [1.0, 0.82, 0.6, 0.78],
    ], { smooth: 'mono', tumble: 0.022, paint: framed({ roof: [-0.95, 0.38], pillars: [[-1.62, -1.08]] }) }));
    // doors, handles, carbon skirts, stripe, side repeaters, quick-release fuel cap
    seam(k, sh, 0.64, 0.24, 0.72, 6, -0.1);
    seam(k, sh, -0.56, 0.24, 0.78, 6);
    handles(k, sh, -0.42, 0.7, DARK);
    strip(k, sh, -1.95, 1.95, 0.5, trim, '#b46bff', 0.014, 30, 0.004);
    strip(k, sh, -1.95, 1.95, 0.46, trim, '#f2f2f6', 0.006, 30, 0.004);
    for (const sx of [-1, 1]) {
      put(rb(0.08, 0.07, 1.5, 0.025), trim, sx * 0.88, 0.22, -0.02, 0, 0, 0, CARBON); // skirt
      put(rb(0.012, 0.025, 0.06, 0.008), lamp, sx * (sh.side(0.85, 0.58) + 0.006), 0.58, 0.85, 0, 0, 0, AMBER);
      put(cylX(0.05, 0.016), trim, sx * (sh.side(-1.35, 0.72) + 0.006), 0.72, -1.35, 0, 0, 0, '#c9ccd6');
    }
    mirrors(k, 0.82, 0.86, 0.68, 0.8, 0.1);
    // roll cage inside the cabin: main hoop, halo, rear struts, door bars, cross brace
    const CAGE = '#d8dbe6';
    const hoop = [[0.6, 0.42, -0.42], [0.55, 1.1, -0.42], [-0.55, 1.1, -0.42], [-0.6, 0.42, -0.42]];
    for (const p of tube(hoop, 0.022, 8)) put(p, trim, 0, 0, 0, 0, 0, 0, CAGE);
    for (const sx of [-1, 1]) {
      for (const p of tube([[sx * 0.55, 1.1, -0.42], [sx * 0.55, 1.12, 0.2], [sx * 0.66, 0.74, 0.72], [sx * 0.66, 0.42, 0.76]], 0.02, 8)) put(p, trim, 0, 0, 0, 0, 0, 0, CAGE);
      put(rod([sx * 0.55, 1.08, -0.42], [sx * 0.5, 0.5, -1.35], 0.02, 8), trim, 0, 0, 0, 0, 0, 0, CAGE);
      put(rod([sx * 0.62, 0.48, -0.42], [sx * 0.66, 0.72, 0.6], 0.018, 8), trim, 0, 0, 0, 0, 0, 0, CAGE);
    }
    put(rod([0.55, 1.1, -0.42], [-0.6, 0.45, -0.42], 0.018, 8), trim, 0, 0, 0, 0, 0, 0, CAGE);
    for (const sx of [-1, 1]) put(rb(0.36, 0.5, 0.12, 0.05), trim, sx * 0.3, 0.55, -0.3, -0.12, 0, 0, '#1a1018'); // bucket seats
    // windscreen banner + roof vent
    put(box(1.0, 0.004, 0.13), trim, 0, 1.165, 0.36, -0.42, 0, 0, '#111116');
    put(box(0.6, 0.004, 0.08), lamp, 0, 1.168, 0.38, -0.42, 0, 0, new Color('#b46bff').multiplyScalar(0.9));
    put(rb(0.34, 0.05, 0.26, 0.02), paint, 0, 1.235, -0.05, 0.04, 0, 0);
    put(box(0.26, 0.03, 0.02), trim, 0, 1.245, 0.08, 0, 0, 0, DARK);
    // front: slim lamps, fog rounds, big mouth, splitter + canards, hood louvres + pins, tow strap
    const heads = [];
    for (const sx of [-1, 1]) {
      const z = 1.86;
      const y = sh.top(z, 0.56) + 0.004;
      put(rb(0.4, 0.03, 0.17, 0.012), trim, sx * 0.56, y, z, -0.3, sx * 0.14, 0, DARK);
      put(box(0.3, 0.012, 0.11), lamp, sx * 0.58, y + 0.012, z + 0.01, -0.3, sx * 0.14, 0, HEAD);
      put(box(0.34, 0.008, 0.012), lamp, sx * 0.56, y + 0.012, z + 0.08, -0.3, sx * 0.14, 0, DRL);
      heads.push([sx * 0.56, y, z + 0.14]);
      roundLamp(k, sx * 0.64, 0.3, 2.06, 0.04, WARM);
      put(fin([[sx * 0.66, 1.98], [sx * 0.88, 1.9], [sx * 0.88, 2.02], [sx * 0.68, 2.1]], 0.016, 'flat'), trim, 0, 0.38, 0, 0, 0, 0, CARBON); // canards
      put(cylZ(0.016, 0.016, 0.03, 8), chrome, sx * 0.48, sh.top(1.72, 0.48) + 0.01, 1.72, -1.2); // hood pins
    }
    grille(k, 0, 0.3, 2.06, 0.84, 0.14, 0, { frame: null });
    for (let i = -4; i <= 4; i++) put(box(0.01, 0.12, 0.02), trim, i * 0.09, 0.3, 2.07, 0, 0, 0, CARBON);
    put(box(1.66, 0.03, 0.26), trim, 0, 0.19, 2.02, 0, 0, 0, CARBON);
    put(rb(0.05, 0.1, 0.12, 0.012), trim, -0.36, 0.24, 2.1, 0, 0, 0, '#e0202c'); // tow strap
    plate(k, 0.43, 2.08, 1, 0.32, 0.075);
    louvres(k, sh, 1.15, 1.55, 6, 0.5);
    for (const sx of [-1, 1]) put(rod([sx * 0.04, 0.83, 0.92], [sx * 0.4, 0.83, 0.88], 0.008, 5), trim, 0, 0, 0, 0, 0, 0, DARK); // wipers
    // rear: GT wing on uprights, ducktail lip, full-width light bar + round inner lamps, canon exhaust, diffuser
    put(fin([[0.86, -1.72], [-0.86, -1.72], [-0.88, -2.02], [0.88, -2.02]], 0.035, 'flat'), trim, 0, 1.12, 0, 0, 0, 0, CARBON);
    for (const sx of [-1, 1]) {
      put(fin([[-1.66, 1.04], [-2.06, 1.06], [-2.08, 1.24], [-1.72, 1.22]], 0.022), trim, sx * 0.885, 0, 0, 0, 0, 0, CARBON);
      put(fin([[-1.72, 0.82], [-1.86, 0.82], [-1.96, 1.12], [-1.84, 1.12]], 0.028), trim, sx * 0.4, 0, 0, 0, 0, 0, CARBON);
    }
    put(fin([[-1.9, 0.83], [-2.09, 0.76], [-2.12, 0.79], [-1.9, 0.86]], 1.5), paint, 0, 0, 0); // ducktail
    put(box(1.5, 0.11, 0.03), trim, 0, 0.66, -2.075, 0, 0, 0, '#22050a');
    put(box(1.42, 0.02, 0.02), tail, 0, 0.69, -2.09);
    const tails = [];
    for (const sx of [-1, 1]) {
      roundLamp(k, sx * 0.6, 0.64, -2.09, 0.05, 'tail', 0, 0, -1);
      roundLamp(k, sx * 0.44, 0.64, -2.09, 0.045, 'tail', 0, 0, -1);
      put(box(0.08, 0.03, 0.02), rev, sx * 0.25, 0.64, -2.095);
      tails.push([sx * 0.55, 0.65, -2.16]);
    }
    plate(k, 0.46, -2.1, -1, 0.32, 0.075);
    put(box(1.3, 0.04, 0.3), trim, 0, 0.21, -1.96, 0.18, 0, 0, CARBON);
    for (let i = -3; i <= 3; i++) put(box(0.014, 0.08, 0.26), trim, i * 0.18, 0.24, -1.98, 0.18, 0, 0, CARBON);
    put(cylZ(0.085, 0.085, 0.22, 18, true), chrome, -0.48, 0.25, -2.08); // one big drift canon
    put(new TorusGeometry(0.085, 0.01, 6, 18), chrome, -0.48, 0.25, -2.19);
    put(disc(0.072, 16), trim, -0.48, 0.25, -2.17, 0, 0, 0, GAP);
    put(rb(0.05, 0.1, 0.12, 0.012), trim, 0.36, 0.24, -2.1, 0, 0, 0, '#e0202c');
    return { heads, tails, wheel: { spokes: 6, spoke: '#ecedf2', lip: '#d8dbe6', caliper: '#b46bff' } };
  },

  // ---- Riot: a widebody muscle drift car (blower through the hood, quad lamps, side pipes, ducktail) ----
  riot(k) {
    const { put, T, paint, trim, chrome, lamp, tail, rev } = k;
    const R = T.wheelR;
    const AR = R + 0.09;
    const A = { axles: [T.a, -T.b], y: R, r: AR, x: T.halfW - 0.4 };
    const sh = makeShell({
      smooth: 'mono', NT: 4.2, NB: 8, arches: A,
      keys: [
        [-2.46, 0.9, 0.3, 0.72, 0.76, 0],
        [-2.4, 0.97, 0.23, 0.8, 0.84, 0],
        [-2.1, 1.0, 0.2, 0.83, 0.86, 0.06],
        [-1.48, 1.01, 0.19, 0.82, 0.85, 0.11],
        [-0.8, 0.98, 0.19, 0.8, 0.83, 0.04],
        [0.0, 0.96, 0.19, 0.79, 0.82, 0.02],
        [0.7, 0.97, 0.19, 0.8, 0.84, 0.03],
        [1.42, 0.99, 0.19, 0.8, 0.86, 0.09],
        [2.0, 0.97, 0.2, 0.77, 0.83, 0.04],
        [2.34, 0.93, 0.24, 0.74, 0.78, 0],
        [2.46, 0.86, 0.3, 0.7, 0.72, 0],
      ],
    });
    shellPut(k, sh, { arches: A, flare: 0.075 });
    for (const az of A.axles) rivets(k, sh, az, R, AR + 0.07, 11, '#8a8e98');
    cabinPut(k, sh.cabin([
      [-1.72, 0.84, 0.56, 0.87],
      [-1.2, 0.85, 0.63, 1.1],
      [-0.55, 0.86, 0.67, 1.28],
      [0.1, 0.86, 0.68, 1.3],
      [0.45, 0.87, 0.67, 1.23],
      [0.85, 0.89, 0.65, 1.0],
      [1.06, 0.9, 0.65, 0.86],
    ], { smooth: 'mono', tumble: 0.03, paint: framed({ roof: [-1.0, 0.4], pillars: [[-1.72, -1.02]] }) }));
    // rear-window louvres over the fastback
    for (let i = 0; i < 7; i++) {
      const z = -1.62 + i * 0.075;
      const y = 0.87 + ((z + 1.72) / 0.52) * 0.23 + 0.018;
      put(box(0.98, 0.012, 0.05), trim, 0, y, z, -0.45, 0, 0, DARK);
    }
    // long doors, chrome handles, side-exit pipes, fuel cap, skirts
    seam(k, sh, 0.86, 0.24, 0.78, 6, -0.08);
    seam(k, sh, -0.62, 0.24, 0.8, 6);
    handles(k, sh, -0.45, 0.72);
    for (const sx of [-1, 1]) {
      put(rb(0.08, 0.08, 1.7, 0.03), trim, sx * 0.98, 0.23, 0.0, 0, 0, 0, PLASTIC);
      for (const dz of [0, 0.13]) {
        put(cylX(0.045, 0.12, 14), chrome, sx * 1.0, 0.25, -0.85 - dz);
        put(cylX(0.035, 0.125, 12), trim, sx * 1.0, 0.25, -0.85 - dz, 0, 0, 0, GAP);
      }
      put(cylX(0.055, 0.016), trim, sx * (sh.side(-1.38, 0.76) + 0.006), 0.76, -1.38, 0, 0, 0, CHROME);
      put(rb(0.012, 0.025, 0.07, 0.008), lamp, sx * (sh.side(1.95, 0.6) + 0.006), 0.6, 1.95, 0, 0, 0, AMBER);
    }
    mirrors(k, 0.92, 0.9, 0.75, 0.95, 0.08);
    // hood: supercharger blower poking through, scoop with butterflies, belt drive, pins, stripes
    const hy = sh.top(1.35, 0) ;
    put(rb(0.62, 0.04, 0.78, 0.015), trim, 0, hy + 0.01, 1.35, 0, 0, 0, DARK); // hood cutout
    put(rb(0.5, 0.1, 0.64, 0.03), chrome, 0, hy + 0.07, 1.35); // intake manifold
    put(rb(0.4, 0.2, 0.52, 0.06), chrome, 0, hy + 0.22, 1.35); // blower case
    for (let i = -3; i <= 3; i++) put(box(0.42, 0.012, 0.02), trim, 0, hy + 0.22 + 0.06, 1.35 + i * 0.07, 0, 0, 0, '#9aa0ac');
    put(rb(0.46, 0.14, 0.3, 0.04), trim, 0, hy + 0.39, 1.38, 0, 0, 0, '#141418'); // scoop
    put(box(0.38, 0.09, 0.02), trim, 0, hy + 0.39, 1.535, 0, 0, 0, GAP);
    for (let i = 0; i < 3; i++) put(box(0.36, 0.01, 0.05), chrome, 0, hy + 0.36 + i * 0.03, 1.53, 0.5, 0, 0); // butterflies
    put(cylX(0.07, 0.06, 18), chrome, 0.14, hy + 0.14, 1.68); // pulleys + belt
    put(cylX(0.05, 0.06, 18), chrome, -0.1, hy + 0.06, 1.7);
    put(rb(0.06, 0.24, 0.05, 0.02), trim, 0.02, hy + 0.1, 1.71, 0, 0, 0.8, '#1a1b20');
    for (const sx of [-1, 1]) put(cylZ(0.016, 0.016, 0.03, 8), chrome, sx * 0.62, sh.top(2.05, 0.62) + 0.01, 2.05, -1.2);
    topStripe(k, sh, 1.75, 2.44, 0.16, 0.1, '#f2f2f6');
    topStripe(k, sh, -2.42, -1.74, 0.16, 0.1, '#f2f2f6');
    topStripe(k, sh, 0.95, 1.0, 0.16, 0.1, '#f2f2f6', 2);
    // front: chrome-framed grille with quad round lamps, chin spoiler, tow hook
    const heads = [];
    grille(k, 0, 0.56, 2.455, 1.6, 0.24, 0, { frame: CHROME, t: 0.025 });
    for (let i = -6; i <= 6; i++) put(box(0.012, 0.22, 0.02), trim, i * 0.08, 0.56, 2.46, 0, 0, 0, STEEL);
    put(rb(0.2, 0.06, 0.02, 0.02), trim, 0, 0.56, 2.47, 0, 0, 0, '#b46bff'); // badge
    for (const sx of [-1, 1])
      for (const ox of [0.56, 0.74]) {
        roundLamp(k, sx * ox, 0.56, 2.46, 0.075, HEAD);
        heads.push([sx * ox, 0.56, 2.53]);
      }
    put(rb(2.0, 0.1, 0.12, 0.04), chrome, 0, 0.38, 2.47); // slim chrome bumper
    put(box(1.84, 0.12, 0.06), trim, 0, 0.26, 2.43, 0, 0, 0, GAP);
    put(box(2.0, 0.035, 0.3), trim, 0, 0.18, 2.36, 0, 0, 0, CARBON); // chin spoiler
    put(new TorusGeometry(0.04, 0.013, 6, 12), trim, -0.66, 0.26, 2.5, 0, Math.PI / 2, 0, '#e0202c');
    plate(k, 0.25, 2.465, 1, 0.42, 0.09);
    for (const sx of [-1, 1]) put(rod([sx * 0.05, 0.9, 1.12], [sx * 0.46, 0.9, 1.08], 0.009, 5), trim, 0, 0, 0, 0, 0, 0, DARK);
    // rear: ducktail spoiler, wide sequential tail panel, chrome bumper, diffuser, quad tips in the middle
    put(fin([[-2.0, 0.86], [-2.46, 0.82], [-2.5, 0.88], [-2.0, 0.9]], 1.9), paint, 0, 0, 0);
    put(box(1.84, 0.16, 0.03), trim, 0, 0.66, -2.455, 0, 0, 0, '#1a0306');
    const tails = [];
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 3; i++) put(box(0.22, 0.09, 0.02), tail, sx * (0.38 + i * 0.25), 0.66, -2.47);
      tails.push([sx * 0.62, 0.66, -2.54]);
      put(box(0.1, 0.05, 0.02), rev, sx * 0.14, 0.66, -2.47);
    }
    put(rb(0.18, 0.05, 0.02, 0.02), trim, 0, 0.66, -2.475, 0, 0, 0, '#b46bff');
    put(rb(2.0, 0.1, 0.12, 0.04), chrome, 0, 0.4, -2.47);
    plate(k, 0.52, -2.47, -1, 0.42, 0.09);
    put(box(1.5, 0.04, 0.3), trim, 0, 0.22, -2.34, 0.15, 0, 0, CARBON);
    for (let i = -3; i <= 3; i++) put(box(0.016, 0.1, 0.26), trim, i * 0.2, 0.25, -2.36, 0.15, 0, 0, CARBON);
    for (const sx of [-1, 1])
      for (const ox of [0.09, 0.22]) {
        put(cylZ(0.05, 0.05, 0.14, 14, true), chrome, sx * ox, 0.27, -2.5);
        put(disc(0.04, 12), trim, sx * ox, 0.27, -2.49, 0, 0, 0, GAP);
      }
    return { heads, tails, wheel: { spokes: 5, spoke: '#1a1b20', lip: '#d8dbe6', caliper: '#e0202c', twin: true } };
  },

  // ---- Comet: a land-speed rocket (needle nose, T-tail, side intakes, wheel covers on struts) ----
  comet(k) {
    const { put, T, paint, trim, chrome, lamp, tail, well } = k;
    const R = T.wheelR;
    const WX = T.halfW - 0.16;
    const sh = makeShell({
      NT: 2, NB: 2.6,
      keys: [
        [-3.15, 0.46, 0.34, 0.78, 1.2, 0],
        [-2.6, 0.55, 0.25, 0.78, 1.3, 0],
        [-1.4, 0.59, 0.22, 0.76, 1.26, 0],
        [-0.2, 0.56, 0.22, 0.7, 1.08, 0],
        [1.0, 0.46, 0.24, 0.6, 0.86, 0],
        [2.0, 0.32, 0.27, 0.49, 0.64, 0],
        [2.7, 0.18, 0.31, 0.41, 0.48, 0],
        [3.15, 0.04, 0.37, 0.38, 0.39, 0],
      ],
    });
    shellPut(k, sh, { rows: 140, cols: 72 });
    cabinPut(k, sh.cabin([
      [-0.12, 0.3, 0.12, 1.05],
      [0.3, 0.36, 0.2, 1.2],
      [0.8, 0.34, 0.18, 1.15],
      [1.3, 0.26, 0.12, 0.93],
      [1.6, 0.2, 0.1, 0.78],
    ], { tumble: 0.05, crown: 0.06, paint: (z, kk, side, ri, SIDE, ROOF) => (side ? kk < 1 : ri === ROOF / 2 - 1 && z > 0.6) }));
    // side intakes feeding the turbojet
    for (const sx of [-1, 1]) {
      const x = sx * 0.5;
      put(latheZ([[0.2, -0.6], [0.21, -0.2], [0.2, 0.3], [0.19, 0.4]], 16), paint, x, 0.86, -0.75);
      put(new TorusGeometry(0.19, 0.02, 6, 18), chrome, x, 0.86, -0.35);
      put(disc(0.175, 18), trim, x, 0.86, -0.37, 0, 0, 0, '#050507');
      put(fin([[-1.5, 0.66], [-0.4, 0.66], [-0.6, 0.72], [-1.5, 0.72]], 0.04), trim, sx * 0.55, 0, 0, 0, 0, 0, CARBON);
    }
    // T-tail: fin + stabiliser, parachute pod
    put(fin([[-2.15, 1.22], [-3.0, 1.18], [-3.3, 2.32], [-2.95, 2.34]], 0.07), paint, 0, 0, 0);
    put(fin([[0.62, -2.98], [-0.62, -2.98], [-0.66, -3.36], [0.66, -3.36]], 0.05, 'flat'), paint, 0, 2.34, 0);
    put(box(1.2, 0.012, 0.03), trim, 0, 2.34, -3.36, 0, 0, 0, CARBON);
    put(latheZ([[0.1, -0.35], [0.14, -0.3], [0.14, 0.25], [0.04, 0.38]], 14), trim, 0, 1.34, -2.6, 0, 0, 0, '#1a1b20');
    put(rb(0.012, 0.32, 0.5, 0.005), trim, 0.036, 1.7, -2.8, 0, 0, 0, PLATE); // roundel panel
    put(rb(0.012, 0.32, 0.5, 0.005), trim, -0.036, 1.7, -2.8, 0, 0, 0, PLATE);
    // the big nozzle: outer petals, dark throat, turbine face
    put(latheZ([[0.44, -0.2], [0.47, 0.0], [0.46, 0.1]], 24), chrome, 0, 0.78, -3.18);
    put(cylZ(0.41, 0.4, 0.28, 24, true), trim, 0, 0.78, -3.2, 0, 0, 0, '#2a2c33');
    put(disc(0.38, 24), trim, 0, 0.78, -3.08, 0, 0, 0, '#0b0b0e');
    for (let i = 0; i < 16; i++) put(box(0.02, 0.33, 0.02), trim, 0, 0.78, -3.085, 0, 0, (i / 16) * Math.PI * 2, '#4a4d56');
    put(disc(0.08, 14), trim, 0, 0.78, -3.09, 0, 0, 0, '#ff6a1a');
    // wheel covers on swept struts (front + rear)
    for (const az of [T.a, -T.b])
      for (const sx of [-1, 1]) {
        const fA = Math.PI * 1.15;
        put(new CylinderGeometry(R + 0.07, R + 0.07, 0.34, 26, 1, true, Math.PI / 2 - fA / 2, fA).rotateZ(Math.PI / 2), paint, sx * WX, R, az);
        put(new CylinderGeometry(R + 0.06, R + 0.06, 0.33, 22, 1, true, Math.PI / 2 - fA / 2, fA).rotateZ(Math.PI / 2), well, sx * WX, R, az);
        put(fin([[sx * 0.4, az + 0.32], [sx * (WX - 0.16), az + 0.16], [sx * (WX - 0.16), az - 0.18], [sx * 0.4, az - 0.2]], 0.045, 'flat'), trim, 0, 0.6, 0, 0, 0, 0, CARBON);
      }
    // canards + nose pitot + nose LEDs
    for (const sx of [-1, 1]) put(fin([[sx * 0.18, 2.3], [sx * 0.56, 2.08], [sx * 0.56, 2.22], [sx * 0.18, 2.6]], 0.02, 'flat'), trim, 0, 0.36, 0, 0, 0, 0, CARBON);
    put(rod([0, 0.38, 3.12], [0, 0.38, 3.42], 0.012, 6), chrome, 0, 0, 0);
    const heads = [];
    for (const sx of [-1, 1]) {
      const z = 2.55;
      const x = sh.side(z, 0.4);
      put(box(0.012, 0.03, 0.4), lamp, sx * (x + 0.004), 0.4, z, 0, -sx * 0.22, 0, HEAD);
      heads.push([sx * x * 0.7, 0.4, z + 0.3]);
    }
    // stripes + tail lamps on the fin's trailing edge
    strip(k, sh, -2.9, 1.6, 0.98, lamp, new Color('#ff6a1a').multiplyScalar(0.9), 0.012, 24);
    strip(k, sh, -2.9, 2.4, 0.5, trim, CARBON, 0.01, 24);
    const tails = [];
    for (const sx of [-1, 1]) {
      put(box(0.025, 0.42, 0.03), tail, sx * 0.045, 1.72, -3.14, -0.26, 0, 0);
      tails.push([sx * 0.07, 1.72, -3.22]);
    }
    return { heads, tails, nozzles: [[0, 0.78, -3.32, 0.4]], wheel: { style: 'disc', spoke: '#d8dbe6', lip: '#ff6a1a', caliper: '#1a1b20' } };
  },
};

export const hasModel = (id) => !!BUILDERS[id];
export function buildModel(id, k) {
  return BUILDERS[id](k);
}
