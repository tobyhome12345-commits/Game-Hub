// =============================================================
//  LOW-POLY VEHICLES — quick faceted bodies for every car but
//  the Aurora (which has its own detailed model in car.js)
// =============================================================
//  Each body is "lofted": a list of cross-sections along the car
//  (z = forward, x = LEFT, y = up), each a 6-sided outline
//      { z, w: half width at the belt, y0: bottom, y1: top,
//        tw: half width of the top, belt: height of the widest point }
//  joined into one flat-shaded shell. Cabins (glass), wings, bars,
//  bumpers and nozzles are added on top with boxes / cylinders.
//
//  buildLowPoly(id, T, k) puts every part through k.put (car.js
//  merges them per material) and returns where the lights go:
//    heads   [[x, y, z]]        headlights (beams + flares)
//    tails   [[x, y, z, w]]     red tail-light bars
//    revs    [[x, y, z]]        reverse lights
//    nozzles [[x, y, z, r]]     jet nozzles (flames, jets only)
//  A new vehicle = a new entry in BUILDERS (one per CARS id).
// =============================================================

import { BufferGeometry, Float32BufferAttribute, BoxGeometry, CylinderGeometry, Vector3 } from 'three';

// a closed, flat-shaded shell through the cross-sections (front to back order doesn't matter)
export function loft(S) {
  const ring = (s) => {
    const belt = s.belt ?? s.y0 + (s.y1 - s.y0) * 0.35;
    const bw = s.bw ?? s.w * 0.9;
    return [
      [bw, s.y0],
      [s.w, belt],
      [s.tw, s.y1],
      [-s.tw, s.y1],
      [-s.w, belt],
      [-bw, s.y0],
    ].map(([x, y]) => new Vector3(x, y, s.z));
  };
  // (sorted back → front; each ring runs counter-clockwise seen from the front, so these windings face out)
  const R = [...S].sort((p, q) => p.z - q.z).map(ring);
  const pos = [];
  const tri = (...v) => {
    for (const p of v) pos.push(p.x, p.y, p.z);
  };
  for (let i = 0; i < R.length - 1; i++) {
    const a = R[i];
    const b = R[i + 1];
    for (let j = 0; j < 6; j++) {
      const j2 = (j + 1) % 6;
      tri(a[j], b[j2], b[j]);
      tri(a[j], a[j2], b[j2]);
    }
  }
  // end caps (fans): the front one faces forward, the back one backward
  const F = R[R.length - 1];
  const B = R[0];
  for (let j = 1; j < 5; j++) {
    tri(F[0], F[j], F[j + 1]);
    tri(B[0], B[j + 1], B[j]);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals(); // (non-indexed → flat facets: the low-poly look)
  return g;
}

const box = (w, h, d) => new BoxGeometry(w, h, d);
const DARK = '#0b0b10';
const CARBON = '#141419';
const CHROME = '#d8dbe6';

// one builder per vehicle: k = { put, paint, glass, chrome, trim, lamp } (put(geo, mat, x, y, z, rx, ry, rz, colour))
const BUILDERS = {
  // ---- Pip: a tall little hatchback ----
  pip(k) {
    const { put, paint, glass, trim } = k;
    put(loft([
      { z: -1.82, w: 0.78, y0: 0.22, y1: 0.8, tw: 0.7 },
      { z: -1.62, w: 0.84, y0: 0.17, y1: 0.86, tw: 0.76 },
      { z: 1.25, w: 0.84, y0: 0.17, y1: 0.8, tw: 0.76 },
      { z: 1.68, w: 0.8, y0: 0.2, y1: 0.64, tw: 0.7 },
      { z: 1.82, w: 0.72, y0: 0.26, y1: 0.5, tw: 0.6 },
    ]), paint);
    put(loft([
      { z: -1.6, w: 0.74, y0: 0.84, y1: 1.4, tw: 0.62, belt: 0.86 },
      { z: 0.42, w: 0.76, y0: 0.82, y1: 1.4, tw: 0.62, belt: 0.84 },
      { z: 1.18, w: 0.78, y0: 0.78, y1: 0.84, tw: 0.74, belt: 0.8 },
    ]), glass);
    put(box(1.26, 0.06, 2.0), paint, 0, 1.42, -0.58); // roof
    put(box(1.5, 0.12, 0.12), trim, 0, 0.3, 1.86, 0, 0, 0, DARK); // bumpers
    put(box(1.5, 0.12, 0.12), trim, 0, 0.3, -1.86, 0, 0, 0, DARK);
    put(box(0.9, 0.04, 0.2), trim, 0, 1.38, -1.72, 0.2, 0, 0, CARBON); // roof spoiler
    for (const sx of [-1, 1]) put(box(0.12, 0.08, 0.08), paint, sx * 0.86, 0.92, 0.95); // mirrors
    return { heads: [[0.52, 0.6, 1.8], [-0.52, 0.6, 1.8]], tails: [[0.6, 0.78, -1.84, 0.26], [-0.6, 0.78, -1.84, 0.26]], revs: [[0.32, 0.4, -1.92], [-0.32, 0.4, -1.92]] };
  },

  // ---- Vandal: a long-nosed V8 muscle supercar ----
  vandal(k) {
    const { put, paint, glass, trim, chrome } = k;
    put(loft([
      { z: -2.25, w: 0.9, y0: 0.26, y1: 0.8, tw: 0.84 },
      { z: -2.02, w: 0.99, y0: 0.2, y1: 0.86, tw: 0.9 },
      { z: 1.7, w: 0.99, y0: 0.2, y1: 0.76, tw: 0.9 },
      { z: 2.12, w: 0.92, y0: 0.22, y1: 0.64, tw: 0.84 },
      { z: 2.25, w: 0.84, y0: 0.28, y1: 0.54, tw: 0.76 },
    ]), paint);
    put(loft([
      { z: -1.62, w: 0.84, y0: 0.84, y1: 0.9, tw: 0.76, belt: 0.86 },
      { z: -0.95, w: 0.86, y0: 0.84, y1: 1.22, tw: 0.66, belt: 0.86 },
      { z: 0.12, w: 0.86, y0: 0.8, y1: 1.22, tw: 0.66, belt: 0.82 },
      { z: 0.9, w: 0.9, y0: 0.76, y1: 0.8, tw: 0.86, belt: 0.78 },
    ]), glass);
    put(box(1.3, 0.05, 1.02), paint, 0, 1.235, -0.42); // roof
    put(box(0.56, 0.1, 0.7), trim, 0, 0.82, 1.15, 0, 0, 0, CARBON); // hood scoop
    put(box(1.74, 0.07, 0.24), trim, 0, 0.9, -2.13, 0.2, 0, 0, CARBON); // ducktail
    put(box(1.6, 0.06, 0.3), trim, 0, 0.2, 2.18, 0, 0, 0, CARBON); // splitter
    for (const sx of [-1, 1]) {
      put(box(0.06, 0.1, 2.6), trim, sx * 1.0, 0.3, -0.2, 0, 0, 0, CARBON); // skirts
      put(box(0.14, 0.08, 0.09), paint, sx * 0.95, 0.92, 0.7);
      for (const ox of [0.36, 0.5]) put(new CylinderGeometry(0.05, 0.05, 0.14, 10).rotateX(Math.PI / 2), chrome, sx * ox, 0.3, -2.28);
    }
    return { heads: [[0.66, 0.64, 2.22], [-0.66, 0.64, 2.22]], tails: [[0, 0.74, -2.27, 1.6]], revs: [[0.2, 0.42, -2.27], [-0.2, 0.42, -2.27]] };
  },

  // ---- Zenith X: a low wedge hypercar with a bubble canopy ----
  zenith(k) {
    const { put, paint, glass, trim } = k;
    put(loft([
      { z: -2.35, w: 0.96, y0: 0.24, y1: 0.78, tw: 0.9 },
      { z: -1.8, w: 1.03, y0: 0.16, y1: 0.84, tw: 0.96 },
      { z: 0.5, w: 1.03, y0: 0.16, y1: 0.72, tw: 0.9 },
      { z: 1.9, w: 0.98, y0: 0.16, y1: 0.5, tw: 0.86 },
      { z: 2.35, w: 0.84, y0: 0.16, y1: 0.3, tw: 0.7, belt: 0.22 },
    ]), paint);
    put(loft([
      { z: -1.15, w: 0.6, y0: 0.82, y1: 0.86, tw: 0.5, belt: 0.84 },
      { z: -0.45, w: 0.7, y0: 0.76, y1: 1.12, tw: 0.5, belt: 0.82 },
      { z: 0.45, w: 0.72, y0: 0.7, y1: 1.1, tw: 0.5, belt: 0.76 },
      { z: 1.25, w: 0.74, y0: 0.6, y1: 0.64, tw: 0.66, belt: 0.62 },
    ]), glass);
    put(box(2.04, 0.04, 0.38), trim, 0, 1.18, -2.06, -0.1, 0, 0, CARBON); // wing
    for (const sx of [-1, 1]) {
      put(box(0.04, 0.24, 0.4), trim, sx * 1.02, 1.1, -2.06, 0, 0, 0, CARBON); // end plates
      put(box(0.05, 0.36, 0.12), trim, sx * 0.5, 0.98, -2.0, 0, 0, 0, CARBON); // posts
      put(box(0.1, 0.22, 0.9), trim, sx * 1.0, 0.52, -0.6, 0, 0, 0, DARK); // side intakes
    }
    put(box(1.9, 0.04, 0.4), trim, 0, 0.17, 2.2, 0, 0, 0, CARBON); // splitter
    put(box(1.6, 0.1, 0.3), trim, 0, 0.26, -2.3, 0.25, 0, 0, CARBON); // diffuser
    return { heads: [[0.7, 0.42, 2.25], [-0.7, 0.42, 2.25]], tails: [[0, 0.72, -2.37, 1.7]], revs: [[0, 0.4, -2.37]] };
  },

  // ---- Brute 4x4: a lifted pickup ----
  brute(k) {
    const { put, paint, glass, trim, chrome, lamp } = k;
    put(loft([
      { z: -2.85, w: 1.0, y0: 0.64, y1: 1.2, tw: 0.98 },
      { z: 2.55, w: 1.06, y0: 0.6, y1: 1.22, tw: 1.02 },
      { z: 2.85, w: 1.0, y0: 0.64, y1: 1.08, tw: 0.96 },
    ]), paint);
    put(loft([
      { z: -0.62, w: 0.98, y0: 1.2, y1: 1.96, tw: 0.9, belt: 1.22 },
      { z: 0.9, w: 0.98, y0: 1.2, y1: 1.96, tw: 0.9, belt: 1.22 },
      { z: 1.5, w: 1.0, y0: 1.2, y1: 1.26, tw: 0.98, belt: 1.22 },
    ]), glass);
    put(box(1.84, 0.07, 1.56), paint, 0, 1.98, 0.14); // roof
    // the bed: side walls + tailgate on top of the body
    for (const sx of [-1, 1]) put(box(0.08, 0.3, 2.2), paint, sx * 0.96, 1.36, -1.72);
    put(box(1.98, 0.3, 0.08), paint, 0, 1.36, -2.8);
    put(box(1.84, 0.02, 2.1), trim, 0, 1.215, -1.72, 0, 0, 0, DARK); // bed floor
    // bull bar, roof light bar, fender flares, side steps
    put(box(1.7, 0.08, 0.08), chrome, 0, 0.82, 2.98);
    put(box(1.5, 0.08, 0.08), chrome, 0, 1.06, 3.0);
    for (const sx of [-1, 1]) put(box(0.08, 0.36, 0.08), chrome, sx * 0.6, 0.9, 2.96);
    put(box(1.4, 0.08, 0.12), trim, 0, 2.06, 0.75, 0, 0, 0, DARK);
    for (let i = -2; i <= 2; i++) put(box(0.18, 0.05, 0.02), lamp, i * 0.26, 2.06, 0.82, 0, 0, 0, '#fff4d8');
    for (const z of [1.55, -1.75]) for (const sx of [-1, 1]) put(box(0.16, 0.12, 1.2), trim, sx * 1.06, 1.12, z, 0, 0, 0, CARBON);
    for (const sx of [-1, 1]) put(box(0.22, 0.05, 1.4), trim, sx * 1.1, 0.58, -0.1, 0, 0, 0, CARBON);
    return { heads: [[0.72, 1.02, 2.86], [-0.72, 1.02, 2.86]], tails: [[0.86, 1.05, -2.87, 0.22], [-0.86, 1.05, -2.87, 0.22]], revs: [[0.5, 0.86, -2.87], [-0.5, 0.86, -2.87]] };
  },

  // ---- Titan Hauler: a cab-over truck with a box body ----
  titan(k) {
    const { put, paint, glass, trim, chrome } = k;
    // cab
    put(loft([
      { z: 1.45, w: 1.22, y0: 0.72, y1: 3.0, tw: 1.12, belt: 1.4 },
      { z: 3.42, w: 1.24, y0: 0.72, y1: 3.0, tw: 1.12, belt: 1.4 },
      { z: 3.6, w: 1.18, y0: 0.82, y1: 2.6, tw: 1.06, belt: 1.4 },
    ]), paint);
    put(box(2.0, 0.92, 0.04), glass, 0, 2.28, 3.53, -0.12, 0, 0); // windscreen
    for (const sx of [-1, 1]) put(box(0.04, 0.7, 1.0), glass, sx * 1.235, 2.3, 2.85); // side windows
    put(box(2.2, 0.3, 0.6), paint, 0, 3.15, 2.6, -0.2, 0, 0); // roof fairing
    // the box body (silver) with a paint stripe
    put(box(2.52, 2.25, 4.8), trim, 0, 2.2, -1.2, 0, 0, 0, '#bfc3cf');
    for (const sx of [-1, 1]) put(box(0.02, 0.3, 4.7), paint, sx * 1.265, 1.7, -1.2);
    // chassis + bumpers + steps + mud flaps + stacks
    put(box(1.6, 0.4, 7.0), trim, 0, 0.82, -0.1, 0, 0, 0, DARK);
    put(box(2.5, 0.36, 0.2), chrome, 0, 0.82, 3.62);
    put(box(2.4, 0.22, 0.14), trim, 0, 0.8, -3.62, 0, 0, 0, DARK);
    for (const sx of [-1, 1]) {
      put(box(0.3, 0.12, 0.8), chrome, sx * 1.12, 0.62, 2.0);
      put(box(0.04, 0.5, 0.4), trim, sx * 1.12, 0.5, -2.35, 0, 0, 0, DARK);
      put(new CylinderGeometry(0.08, 0.08, 2.1, 10), chrome, sx * 1.12, 2.1, 1.25);
      put(new CylinderGeometry(0.13, 0.13, 0.6, 10), chrome, sx * 1.12, 1.15, 1.6);
    }
    return { heads: [[0.92, 1.1, 3.63], [-0.92, 1.1, 3.63]], tails: [[0.95, 1.0, -3.7, 0.36], [-0.95, 1.0, -3.7, 0.36]], revs: [[0.5, 1.0, -3.7], [-0.5, 1.0, -3.7]] };
  },

  // ---- Hornet: a light buggy with two jet pods ----
  hornet(k) {
    const { put, paint, glass, trim, chrome } = k;
    put(loft([
      { z: -1.95, w: 0.56, y0: 0.3, y1: 0.7, tw: 0.46 },
      { z: -1.2, w: 0.66, y0: 0.24, y1: 0.78, tw: 0.52 },
      { z: 0.8, w: 0.62, y0: 0.24, y1: 0.66, tw: 0.48 },
      { z: 2.2, w: 0.2, y0: 0.28, y1: 0.38, tw: 0.14, belt: 0.32 },
    ]), paint);
    put(loft([
      { z: -0.9, w: 0.44, y0: 0.74, y1: 0.8, tw: 0.36, belt: 0.76 },
      { z: -0.3, w: 0.48, y0: 0.72, y1: 1.12, tw: 0.32, belt: 0.78 },
      { z: 0.45, w: 0.46, y0: 0.66, y1: 1.06, tw: 0.3, belt: 0.72 },
      { z: 1.1, w: 0.4, y0: 0.56, y1: 0.6, tw: 0.34, belt: 0.58 },
    ]), glass);
    // the two jet pods on short pylons
    const pod = new CylinderGeometry(0.24, 0.27, 1.6, 12).rotateX(Math.PI / 2);
    const nozzles = [];
    for (const sx of [-1, 1]) {
      put(pod, paint, sx * 0.7, 0.72, -1.3);
      put(new CylinderGeometry(0.27, 0.22, 0.25, 12, 1, true).rotateX(Math.PI / 2), chrome, sx * 0.7, 0.72, -2.2);
      put(new CylinderGeometry(0.2, 0.2, 0.04, 12).rotateX(Math.PI / 2), trim, sx * 0.7, 0.72, -0.48, 0, 0, 0, DARK); // intake
      put(box(0.3, 0.06, 0.5), trim, sx * 0.48, 0.66, -1.3, 0, 0, 0, CARBON); // pylon
      put(box(0.04, 0.4, 0.4), trim, sx * 0.7, 1.08, -1.85, 0, 0, 0, CARBON); // fin
      put(box(0.06, 0.06, 2.6), trim, sx * 0.9, 0.36, 0, 0, 0, 0, CARBON); // side bars
      nozzles.push([sx * 0.7, 0.72, -2.33, 0.2]);
    }
    put(box(1.8, 0.05, 0.12), trim, 0, 0.36, 1.25, 0, 0, 0, CARBON); // front axle bar
    put(box(1.8, 0.05, 0.12), trim, 0, 0.36, -1.26, 0, 0, 0, CARBON);
    return { heads: [[0.3, 0.42, 1.75], [-0.3, 0.42, 1.75]], tails: [[0, 0.62, -1.97, 0.8]], revs: [[0, 0.42, -1.97]], nozzles };
  },

  // ---- Comet: a long land-speed dart with one big turbojet ----
  comet(k) {
    const { put, paint, glass, trim, chrome } = k;
    put(loft([
      { z: -3.1, w: 0.62, y0: 0.3, y1: 1.06, tw: 0.56, belt: 0.68 },
      { z: -2.0, w: 0.78, y0: 0.22, y1: 1.0, tw: 0.62, belt: 0.6 },
      { z: 0.6, w: 0.72, y0: 0.2, y1: 0.8, tw: 0.5 },
      { z: 2.4, w: 0.42, y0: 0.22, y1: 0.48, tw: 0.26 },
      { z: 3.1, w: 0.1, y0: 0.26, y1: 0.32, tw: 0.06, belt: 0.28 },
    ]), paint);
    put(loft([
      { z: 0.0, w: 0.4, y0: 0.82, y1: 0.86, tw: 0.32, belt: 0.84 },
      { z: 0.6, w: 0.44, y0: 0.78, y1: 1.08, tw: 0.28, belt: 0.82 },
      { z: 1.3, w: 0.4, y0: 0.7, y1: 0.98, tw: 0.26, belt: 0.74 },
      { z: 1.9, w: 0.34, y0: 0.58, y1: 0.62, tw: 0.28, belt: 0.6 },
    ]), glass);
    // tall tail fin + canards + wheel spats + side intakes + the nozzle ring
    put(box(0.06, 1.0, 1.1), paint, 0, 1.45, -2.55, 0, 0, 0);
    put(box(0.06, 0.1, 1.0), trim, 0, 1.95, -2.75, 0, 0, 0, CARBON);
    for (const sx of [-1, 1]) {
      put(box(0.5, 0.04, 0.4), trim, sx * 0.55, 0.36, 2.25, 0, sx * 0.3, 0, CARBON);
      put(box(0.3, 0.3, 0.9), trim, sx * 0.8, 0.6, -0.9, 0, 0, 0, DARK);
      put(box(0.06, 0.24, 0.9), trim, sx * 1.0, 0.36, 1.9, 0, 0, 0, CARBON);
      put(box(0.06, 0.24, 0.9), trim, sx * 1.0, 0.36, -1.7, 0, 0, 0, CARBON);
    }
    put(new CylinderGeometry(0.5, 0.44, 0.4, 16, 1, true).rotateX(Math.PI / 2), chrome, 0, 0.7, -3.2);
    put(box(1.9, 0.05, 0.14), trim, 0, 0.36, 1.9, 0, 0, 0, CARBON); // axle bars
    put(box(1.9, 0.05, 0.14), trim, 0, 0.36, -1.7, 0, 0, 0, CARBON);
    return { heads: [[0.22, 0.36, 2.9], [-0.22, 0.36, 2.9]], tails: [[0.5, 0.95, -3.12, 0.22], [-0.5, 0.95, -3.12, 0.22]], revs: [], nozzles: [[0, 0.7, -3.4, 0.4]] };
  },
};

export const hasLowPoly = (id) => !!BUILDERS[id];
export function buildLowPoly(id, k) {
  return BUILDERS[id](k);
}
