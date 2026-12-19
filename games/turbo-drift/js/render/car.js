// =============================================================
//  CAR MODEL — a low sports coupe, built entirely from code
// =============================================================
//  Faces +z (rotation.y = the physics heading h); local +x = LEFT.
//  • BODY: "lofted" like a real car design — a rounded cross-section
//    (two superellipses: soft shoulders above, boxy sides below)
//    swept from nose to tail through key stations (width, floor,
//    shoulder, top, fender bulge), with the wheel arches cut out.
//  • CABIN: a second loft (tinted glass, body-colour roof + belt line)
//  • details: splitter, side skirts, diffuser + fins, twin exhausts,
//    a rear wing, mirrors, LED headlights, a full-width tail-light bar
//  • WHEELS: rounded tyres, 10-spoke rims with a chrome lip, brake
//    discs + calipers (calipers steer but don't spin)
//  • glossy clear-coat paint (reflects the neon env map)
//  • headlight beams you can see in the rain, glow sprites, a soft
//    contact shadow and the underglow
//  Front wheels steer, all wheels spin, the body rolls / pitches with
//  the weight shift, the tail bar flares when braking.
//  Every other vehicle (opts.car) gets a quick low-poly body from
//  vehicles.js on the same wheels / lights / glow / shadow; jet cars
//  add nozzle flames driven by the turbine spool + afterburner.
// =============================================================

import {
  Group, Mesh, BufferGeometry, BufferAttribute, CylinderGeometry, BoxGeometry, PlaneGeometry, LatheGeometry, TorusGeometry,
  MeshStandardMaterial, MeshPhysicalMaterial, MeshBasicMaterial, ShaderMaterial, CanvasTexture, AdditiveBlending, Color,
  SRGBColorSpace, Vector2, Vector3, Sprite, SpriteMaterial, DoubleSide, Matrix4, Quaternion, Euler,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TUNING } from '../core/car.js';
import { buildLowPoly, hasLowPoly } from './vehicles.js';

const T = TUNING;

export const GLOWS = [
  { id: 'cyan', name: 'Cyan', hex: '#22e5ff' },
  { id: 'pink', name: 'Pink', hex: '#ff3d9a' },
  { id: 'violet', name: 'Violet', hex: '#a35bff' },
  { id: 'lime', name: 'Lime', hex: '#7dff3d' },
  { id: 'amber', name: 'Amber', hex: '#ffaa2b' },
  { id: 'white', name: 'Ice', hex: '#dfe8ff' },
  { id: 'red', name: 'Red', hex: '#ff2840' },
  { id: 'off', name: 'Off', hex: null },
];

export const PAINTS = [
  { id: 'pearl', name: 'Pearl White', hex: '#e8ebf2' },
  { id: 'black', name: 'Midnight', hex: '#121318' },
  { id: 'pink', name: 'Neon Pink', hex: '#ff2d8a' },
  { id: 'cyan', name: 'Cyber Cyan', hex: '#19c8e6' },
  { id: 'red', name: 'Race Red', hex: '#d8121f' },
  { id: 'orange', name: 'Sunset', hex: '#ff6a1a' },
  { id: 'lime', name: 'Acid Lime', hex: '#9be21a' },
  { id: 'violet', name: 'Ultraviolet', hex: '#7b3cff' },
];

function glowTexture() {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.4)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  return t;
}

// ---------- smooth interpolation through key stations ----------
const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
function interp(keys, z) {
  let i = 0;
  while (i < keys.length - 2 && z > keys[i + 1][0]) i++;
  const k0 = keys[Math.max(0, i - 1)];
  const k1 = keys[i];
  const k2 = keys[i + 1];
  const k3 = keys[Math.min(keys.length - 1, i + 2)];
  const t = Math.max(0, Math.min(1, (z - k1[0]) / (k2[0] - k1[0])));
  return k1.map((_, j) => (j === 0 ? z : cr(k0[j], k1[j], k2[j], k3[j], t)));
}

// body stations, tail → nose: [z, half width, floor y, shoulder y, top-centre y, fender bulge]
const BODY = [
  [-2.28, 0.78, 0.34, 0.72, 0.78, 0],
  [-2.22, 0.86, 0.27, 0.76, 0.84, 0],
  [-2.1, 0.92, 0.22, 0.8, 0.87, 0.02],
  [-1.8, 0.955, 0.19, 0.82, 0.88, 0.04],
  [-1.38, 0.965, 0.17, 0.82, 0.86, 0.06],
  [-0.9, 0.955, 0.17, 0.79, 0.84, 0.06],
  [-0.4, 0.93, 0.16, 0.73, 0.8, 0.03],
  [0.3, 0.92, 0.16, 0.72, 0.78, 0.02],
  [0.8, 0.93, 0.16, 0.77, 0.81, 0.04],
  [1.22, 0.935, 0.16, 0.79, 0.81, 0.06],
  [1.7, 0.925, 0.16, 0.74, 0.78, 0.06],
  [2.0, 0.89, 0.17, 0.6, 0.66, 0.05],
  [2.18, 0.78, 0.21, 0.47, 0.55, 0.02],
  [2.27, 0.5, 0.3, 0.38, 0.45, 0],
];
const NT = 2.4; // top half: soft round shoulders
const NB = 6; // bottom half: near-vertical sides
const pw = (v, n) => Math.sign(v) * Math.pow(Math.abs(v), 2 / n);
const bump = (ax, w) => Math.exp(-(((ax / w - 0.8) / 0.18) ** 2));

// a point on the body ring at angle a (0 = right side, π/2 = top, -π/2 = bottom)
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
// height of the body's top surface at (x, z)
function bodyTop(z, x) {
  const st = interp(BODY, z);
  const [, w, , ys, yt, fb] = st;
  const c = Math.min(1, Math.abs(x) / w) ** (NT / 2);
  const s = Math.sqrt(Math.max(0, 1 - c * c));
  return ys + (yt - ys) * pw(s, NT) + fb * bump(Math.abs(x), w) * pw(s, NT);
}

const ARCH_R = 0.42;
const AXLES = [T.a, -T.b];
const inArch = (x, y, z) => Math.abs(x) > 0.55 && y < T.wheelR + ARCH_R + 0.02 && AXLES.some((az) => (z - az) ** 2 + (y - T.wheelR) ** 2 < ARCH_R * ARCH_R);

// generic grid → geometry (rows × cols, optional wrap across cols), keep(quad) / group(quad)
function gridGeometry(P, rows, cols, wrap, keep, group, groups = 1, flip = false) {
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

function buildBody() {
  const ROWS = 120;
  const COLS = 96;
  const z0 = BODY[0][0];
  const z1 = BODY[BODY.length - 1][0];
  const P = [];
  for (let r = 0; r < ROWS; r++) {
    const s = r / (ROWS - 1);
    const z = z0 + (z1 - z0) * (0.75 * s + 0.25 * (0.5 - 0.5 * Math.cos(Math.PI * s)));
    const st = interp(BODY, z);
    for (let c = 0; c < COLS; c++) {
      const a = -Math.PI / 2 + (c / COLS) * Math.PI * 2;
      const [x, y] = ringPt(st, a);
      P.push([x, y, z]);
    }
  }
  const g = gridGeometry(P, ROWS, COLS, true, (x, y, z) => !inArch(x, y, z));
  // end caps (tail + nose): fans to the middle
  const caps = [];
  for (const [r, flip] of [[0, true], [ROWS - 1, false]]) {
    const ring = P.slice(r * COLS, (r + 1) * COLS);
    const cy = ring.reduce((s, p) => s + p[1], 0) / COLS;
    for (let c = 0; c < COLS; c++) {
      const p = ring[c];
      const q = ring[(c + 1) % COLS];
      const m = [0, cy, p[2]];
      caps.push(...(flip ? [m, q, p] : [m, p, q]));
    }
  }
  const cg = new BufferGeometry();
  cg.setAttribute('position', new BufferAttribute(new Float32Array(caps.flat()), 3));
  cg.computeVertexNormals();
  return [g, cg];
}

// cabin stations: [z, half width at the base, half width at the roof edge, roof height]
const CABIN = [
  [-2.05, 0.78, 0.4, 0.885],
  [-1.8, 0.8, 0.45, 0.93],
  [-1.4, 0.82, 0.52, 1.02],
  [-1.0, 0.82, 0.58, 1.12],
  [-0.6, 0.81, 0.62, 1.18],
  [-0.2, 0.8, 0.63, 1.19],
  [0.2, 0.8, 0.62, 1.15],
  [0.5, 0.8, 0.6, 1.06],
  [0.8, 0.79, 0.58, 0.92],
  [1.02, 0.78, 0.6, 0.8],
];
function buildCabin() {
  const ROWS = 60;
  const SIDE = 10; // segments up each side
  const ROOF = 14;
  const COLS = SIDE * 2 + ROOF + 1;
  const P = [];
  const z0 = CABIN[0][0];
  const z1 = CABIN[CABIN.length - 1][0];
  for (let r = 0; r < ROWS; r++) {
    const z = z0 + ((z1 - z0) * r) / (ROWS - 1);
    const [, wb, wt, yr] = interp(CABIN, z);
    const yb = bodyTop(z, wb) - 0.012;
    const yt = Math.max(yr, yb + 0.004);
    const row = [];
    for (let k = 0; k <= SIDE; k++) {
      const t = k / SIDE;
      const bulge = Math.sin(t * Math.PI) * 0.03 * Math.min(1, (yt - yb) * 4);
      row.push([-(wb + (wt - wb) * t + bulge), yb + (yt - yb) * t, z]);
    }
    for (let k = 1; k < ROOF; k++) {
      const x = -wt + (2 * wt * k) / ROOF;
      row.push([x, yt + 0.035 * (1 - (x / wt) ** 2) * Math.min(1, (yt - yb) * 3), z]);
    }
    for (let k = SIDE; k >= 0; k--) {
      const t = k / SIDE;
      const bulge = Math.sin(t * Math.PI) * 0.03 * Math.min(1, (yt - yb) * 4);
      row.push([wb + (wt - wb) * t + bulge, yb + (yt - yb) * t, z]);
    }
    P.push(...row);
  }
  // material: 0 = glass, 1 = paint (roof panel + the strip under the windows)
  return gridGeometry(P, ROWS, COLS, false, null, (x, y, z, r, c) => {
    const side = c < SIDE || c >= SIDE + ROOF;
    const k = c < SIDE ? c : COLS - 2 - c; // 0 at the base
    if (side) return k < 2 ? 1 : 0;
    return z > -1.05 && z < 0.42 ? 1 : 0;
  }, 2, true);
}

// a dark wheel-well liner: an arch strip from x0 to x1 (inside the body)
function archLiner(az, x0, x1) {
  const pts = [];
  const N = 22;
  const R = ARCH_R - 0.01;
  for (let k = 0; k <= N; k++) {
    const a = -0.25 + (k / N) * (Math.PI + 0.5); // from front-low over the top to back-low
    const z = az + Math.cos(a) * R;
    const y = T.wheelR + Math.sin(a) * R;
    pts.push([x0, y, z], [x1, y, z]);
  }
  return gridGeometry(pts, N + 1, 2, false);
}

export function createCarView(env, opts = {}) {
  const U = opts.U || null;
  const id = opts.car || 'aurora';
  const CT = opts.T || TUNING; // this vehicle's size / wheels
  const low = id !== 'aurora' && hasLowPoly(id);
  const root = new Group(); // placed at the car's position + heading
  const body = new Group(); // rolls / pitches
  root.add(body);

  const paintMat = new MeshPhysicalMaterial({
    color: new Color(opts.paint || PAINTS[0].hex),
    metalness: 0.35,
    roughness: 0.32,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMap: env,
    envMapIntensity: 0.95,
  });
  const glassMat = new MeshPhysicalMaterial({ color: '#05060c', metalness: 0.2, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, envMap: env, envMapIntensity: 1.6 });
  const chromeMat = new MeshStandardMaterial({ color: '#d8dbe6', metalness: 1, roughness: 0.14, envMap: env, envMapIntensity: 1.3 });
  const tyreMat = new MeshStandardMaterial({ color: '#0e0e12', metalness: 0, roughness: 0.82, side: DoubleSide });
  const wellMat = new MeshBasicMaterial({ color: '#020203', side: DoubleSide });

  const trimMat = new MeshStandardMaterial({ vertexColors: true, metalness: 0.4, roughness: 0.5, envMap: env, envMapIntensity: 0.6 });
  const wheelMat = new MeshStandardMaterial({ vertexColors: true, metalness: 0.9, roughness: 0.24, envMap: env, envMapIntensity: 1.2 });
  const brakeMat = new MeshStandardMaterial({ vertexColors: true, metalness: 0.6, roughness: 0.42, envMap: env, envMapIntensity: 0.8 });
  const CARBON = '#121217';
  const PLASTIC = '#08080b';
  const CHROME = '#d8dbe6';

  // Every part is baked into a "bin" per material and merged into ONE
  // mesh per material (≈ 25 draw calls for the whole car, not 160).
  const _m = new Matrix4();
  const _q = new Quaternion();
  const _e = new Euler();
  const _p = new Vector3();
  const ONE = new Vector3(1, 1, 1);
  const newBins = () => new Map();
  let bins = newBins();
  const put = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, color = null) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), ONE);
    g.applyMatrix4(_m);
    if (mat.vertexColors) {
      const c = new Color(color || '#ffffff');
      const n = g.attributes.position.count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new BufferAttribute(a, 3));
    }
    if (!bins.has(mat)) bins.set(mat, []);
    bins.get(mat).push(g);
  };
  // merge the current bins into meshes under a parent
  const bake = (parent) => {
    const out = [];
    for (const [mat, list] of bins) {
      const m = new Mesh(mergeGeometries(list), mat);
      for (const g of list) g.dispose();
      parent.add(m);
      out.push(m);
    }
    bins = newBins();
    return out;
  };

  // lights (unlit + bright: bloom and the glow sprites make them shine)
  const lampMat = new MeshBasicMaterial({ vertexColors: true });
  const tailMat = new MeshBasicMaterial({ color: new Color('#ff1e3c') });
  const revMat = new MeshBasicMaterial({ color: new Color('#ffffff').multiplyScalar(0.15) });
  let heads = [];
  let tails = []; // [x, y, z] of each tail flare
  let nozzles = [];
  if (low) {
    const L = buildLowPoly(id, { put, paint: paintMat, glass: glassMat, chrome: chromeMat, trim: trimMat, lamp: lampMat });
    const HEADC = new Color('#eef6ff').multiplyScalar(2.4);
    for (const [x, y, z] of L.heads) {
      put(new BoxGeometry(0.3, 0.1, 0.03), lampMat, x, y, z, 0, 0, 0, HEADC);
      heads.push([x, y, z + 0.04]);
    }
    for (const [x, y, z, w] of L.tails) {
      put(new BoxGeometry(w, 0.06, 0.03), tailMat, x, y, z);
      tails.push([x, y, z - 0.06]);
    }
    for (const [x, y, z] of L.revs) put(new BoxGeometry(0.12, 0.04, 0.03), revMat, x, y, z);
    nozzles = L.nozzles || [];
    bake(body);
  } else {
  // ---- body + cabin ----
  const [bodyGeo, capGeo] = buildBody();
  put(bodyGeo, paintMat);
  put(capGeo, paintMat);
  body.add(new Mesh(buildCabin(), [glassMat, paintMat]));
  for (const az of AXLES) for (const sx of [-1, 1]) put(archLiner(az, sx * 0.4, sx * 0.97), wellMat);
  // arch lips (a thin rounded edge on each opening)
  const lip = new TorusGeometry(ARCH_R, 0.022, 6, 28, Math.PI + 0.5);
  for (const az of AXLES) for (const sx of [-1, 1]) put(lip, paintMat, sx * (interp(BODY, az)[1] - 0.012), T.wheelR, az, 0, Math.PI / 2, -0.25);

  // ---- aero + trim ----
  put(new BoxGeometry(1.42, 0.03, 0.26), trimMat, 0, 0.17, 2.08, 0, 0, 0, CARBON); // front splitter
  put(new BoxGeometry(0.95, 0.13, 0.05), trimMat, 0, 0.29, 2.24, 0, 0, 0, PLASTIC); // lower intake
  for (const sx of [-1, 1]) {
    put(new BoxGeometry(0.05, 0.06, 1.66), trimMat, sx * 0.925, 0.2, -0.08, 0, 0, 0, CARBON); // side skirts
    put(new BoxGeometry(0.02, 0.1, 0.34), trimMat, sx * 0.93, 0.5, -0.74, 0, sx * 0.08, 0, PLASTIC); // side intake
    // mirrors
    put(new BoxGeometry(0.05, 0.03, 0.05), trimMat, sx * 0.9, 0.86, 0.72, 0, 0, 0, CARBON);
    put(new BoxGeometry(0.16, 0.09, 0.1), paintMat, sx * 0.99, 0.9, 0.7, 0, sx * 0.15, 0);
    // hood vents
    put(new BoxGeometry(0.3, 0.012, 0.22), trimMat, sx * 0.3, bodyTop(1.55, 0.3) + 0.002, 1.55, -0.12, 0, 0, PLASTIC);
  }
  // rear diffuser + fins + twin exhausts
  put(new BoxGeometry(1.24, 0.05, 0.34), trimMat, 0, 0.2, -2.1, 0, 0, 0, CARBON);
  for (let k = -2; k <= 2; k++) put(new BoxGeometry(0.02, 0.11, 0.3), trimMat, k * 0.26, 0.25, -2.13, 0.2, 0, 0, CARBON);
  const pipe = new CylinderGeometry(0.055, 0.055, 0.16, 14, 1, true).rotateX(Math.PI / 2);
  for (const sx of [-0.14, 0.14]) {
    put(pipe, chromeMat, sx, 0.3, -2.27);
    put(new CylinderGeometry(0.045, 0.045, 0.02, 12).rotateX(Math.PI / 2), trimMat, sx, 0.3, -2.26, 0, 0, 0, '#020203');
  }
  // rear wing on two posts
  put(new BoxGeometry(1.72, 0.035, 0.3), trimMat, 0, 1.13, -1.98, -0.08, 0, 0, CARBON);
  for (const sx of [-1, 1]) {
    put(new BoxGeometry(0.03, 0.2, 0.32), trimMat, sx * 0.87, 1.1, -1.98, 0, 0, 0, CARBON); // end plates
    put(new BoxGeometry(0.04, 0.24, 0.12), trimMat, sx * 0.45, 1.0, -1.95, 0, 0, 0, CARBON); // posts
  }

  // ---- lights ----
  const HEAD = new Color('#eef6ff').multiplyScalar(2.4);
  const DRL = new Color('#cfe8ff').multiplyScalar(1.8);
  for (const sx of [-1, 1]) {
    const hx = sx * 0.6;
    const hz = 2.06;
    const hy = bodyTop(hz, 0.6) - 0.035;
    put(new BoxGeometry(0.42, 0.06, 0.16), trimMat, hx, hy, hz, -0.45, sx * 0.32, 0, PLASTIC);
    put(new BoxGeometry(0.36, 0.018, 0.02), lampMat, hx, hy + 0.012, hz + 0.075, -0.45, sx * 0.32, 0, HEAD);
    put(new BoxGeometry(0.3, 0.012, 0.012), lampMat, hx - sx * 0.02, hy - 0.022, hz + 0.08, -0.45, sx * 0.32, 0, DRL);
    heads.push([hx, hy, hz + 0.1]);
  }
  // full-width tail-light bar + reverse lights
  const tailZ = -2.285;
  put(new BoxGeometry(1.5, 0.035, 0.02), tailMat, 0, 0.74, tailZ);
  for (const sx of [-1, 1]) put(new BoxGeometry(0.02, 0.035, 0.12), tailMat, sx * 0.77, 0.74, -2.23, 0, sx * 0.5, 0);
  for (const sx of [-0.45, 0.45]) put(new BoxGeometry(0.12, 0.03, 0.02), revMat, sx, 0.4, -2.275);
  put(new BoxGeometry(0.36, 0.1, 0.012), trimMat, 0, 0.5, -2.29, 0, 0, 0, PLASTIC); // plate recess
  bake(body);
  tails = [-0.5, 0, 0.5].map((x) => [x, 0.74, tailZ - 0.06]);
  }

  // ---- wheels: 3 meshes each (tyre, rim, brake) ----
  const R = CT.wheelR;
  const wideK = R > 0.42 ? 1.45 : 1; // (truck tyres: wider)
  const tyrePts = [];
  for (let k = 0; k <= 12; k++) {
    const a = -Math.PI / 2 + (k / 12) * Math.PI;
    tyrePts.push(new Vector2(R - 0.05 + Math.cos(a) * 0.05 - 0.002, Math.sin(a) * 0.13));
  }
  tyrePts.unshift(new Vector2(R * 0.72, -0.13));
  tyrePts.push(new Vector2(R * 0.72, 0.13));
  const tyre = new LatheGeometry(tyrePts, 32).rotateZ(Math.PI / 2);
  const barrel = new CylinderGeometry(R * 0.72, R * 0.72, 0.24, 24, 1, true).rotateZ(Math.PI / 2);
  const lipG = new TorusGeometry(R * 0.71, 0.012, 6, 32).rotateY(Math.PI / 2);
  const face = new CylinderGeometry(R * 0.66, R * 0.66, 0.02, 24).rotateZ(Math.PI / 2);
  const spokeG = new BoxGeometry(0.03, R * 0.62, 0.038).translate(0, R * 0.34, 0);
  const hub = new CylinderGeometry(0.055, 0.06, 0.05, 12).rotateZ(Math.PI / 2);
  const disc = new CylinderGeometry(R * 0.6, R * 0.6, 0.025, 24).rotateZ(Math.PI / 2);
  const caliper = new BoxGeometry(0.07, 0.12, 0.2);
  // one spinning geometry set + one brake set per side (shared by front + rear)
  const wheelGeo = {};
  for (const sx of [-1, 1]) {
    const out = sx * 0.1; // the outer face of the rim
    put(tyre, tyreMat);
    put(barrel, tyreMat);
    put(face, tyreMat, -sx * 0.09); // dark backing, behind the brakes
    put(lipG, wheelMat, out + sx * 0.01, 0, 0, 0, 0, 0, CHROME);
    for (let k = 0; k < 10; k++) put(spokeG, wheelMat, out, 0, 0, (k / 10) * Math.PI * 2, 0, sx * 0.12, '#2b2e38');
    put(hub, wheelMat, out + sx * 0.01, 0, 0, 0, 0, 0, CHROME);
    const spinG = [...bins].map(([mat, list]) => [mat, mergeGeometries(list)]);
    bins = newBins();
    put(disc, brakeMat, -sx * 0.02, 0, 0, 0, 0, 0, '#6a6c74');
    put(caliper, brakeMat, sx * 0.012, 0.12, -0.12, 0.6, 0, 0, '#e0202c');
    const brakeG = mergeGeometries(bins.get(brakeMat));
    bins = newBins();
    wheelGeo[sx] = { spinG, brakeG };
  }
  const wheels = [];
  for (const [z, front] of [[CT.a, true], [-CT.b, false]]) {
    for (const sx of [-1, 1]) {
      const pivot = new Group(); // steers
      pivot.position.set(sx * (CT.halfW - 0.16 * wideK), R, z);
      pivot.scale.x = wideK;
      const spin = new Group(); // rolls
      for (const [mat, g] of wheelGeo[sx].spinG) spin.add(new Mesh(g, mat));
      pivot.add(new Mesh(wheelGeo[sx].brakeG, brakeMat));
      pivot.add(spin);
      root.add(pivot);
      wheels.push({ pivot, spin, front });
    }
  }

  // ---- ground: soft contact shadow + underglow ----
  const glowTex = glowTexture();
  const shadow = new Mesh(new PlaneGeometry(CT.halfW * 3.1, CT.halfL * 2.5), new MeshBasicMaterial({ map: glowTex, color: '#000000', transparent: true, opacity: 0.75, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.022;
  shadow.renderOrder = 1;
  root.add(shadow);
  const accent = new Color(opts.accent || '#22e5ff');
  const under = new Mesh(new PlaneGeometry(CT.halfW * 2.8, CT.halfL * 2.2), new MeshBasicMaterial({ map: glowTex, color: accent.clone().multiplyScalar(0.55), transparent: true, blending: AdditiveBlending, depthWrite: false }));
  under.rotation.x = -Math.PI / 2;
  under.position.y = 0.03;
  under.renderOrder = 2;
  root.add(under);

  // ---- glow sprites (lights look bright even without bloom) ----
  const flare = (hex, s) => {
    const sp = new Sprite(new SpriteMaterial({ map: glowTex, color: new Color(hex), blending: AdditiveBlending, depthWrite: false, transparent: true }));
    sp.scale.set(s, s, 1);
    sp.renderOrder = 6;
    body.add(sp);
    return sp;
  };
  const headFlares = heads.map(([x, y, z]) => {
    const f = flare('#dfeaff', 0.9);
    f.position.set(x, y, z + 0.05);
    return f;
  });
  const tailFlares = tails.map(([x, y, z]) => {
    const f = flare('#ff2040', 0.7);
    f.position.set(x, y, z);
    return f;
  });

  // ---- jet flames: an orange outer cone + a hot blue-white core per nozzle ----
  const flameMats = [];
  const flames = nozzles.map(([x, y, z, r]) => {
    const g = new Group();
    g.position.set(x, y, z);
    for (const [hex, rk] of [['#ff7a2a', 1], ['#bfe2ff', 0.55]]) {
      const geo = new CylinderGeometry(r * rk * 0.2, r * rk, 1, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5);
      const m = new MeshBasicMaterial({ color: new Color(hex), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
      flameMats.push(m);
      const mesh = new Mesh(geo, m);
      mesh.renderOrder = 5;
      g.add(mesh);
    }
    body.add(g);
    const f = flare('#ff9a50', r * 3);
    f.position.set(x, y, z - 0.1);
    return { g, f };
  });

  // ---- headlight beams (show up in rain / haze) ----
  const beamMat = new ShaderMaterial({
    uniforms: { uRain: U ? U.uRain : { value: 1 }, uOn: { value: 1 } },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vW; varying vec3 vN; varying float vT;
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.);
        vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vT = position.z / 16.;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uRain; uniform float uOn;
      varying vec3 vW; varying vec3 vN; varying float vT;
      void main(){
        vec3 V = normalize(cameraPosition - vW);
        float face = pow(abs(dot(normalize(vN), V)), 1.6);
        float along = pow(1. - clamp(vT, 0., 1.), 1.8) * smoothstep(0., .04, vT);
        float k = face * along * (.25 + .75 * uRain) * uOn * .07;
        gl_FragColor = vec4(vec3(.85, .9, 1.) * k, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const cone = new CylinderGeometry(2.6, 0.07, 16, 20, 1, true);
  cone.translate(0, 8, 0);
  cone.rotateX(Math.PI / 2); // the tip at the lamp, opening forward (+z)
  const beams = heads.map(([x, y, z]) => {
    const b = new Mesh(cone, beamMat);
    b.position.set(x, y, z);
    b.rotation.x = 0.07; // dipped
    b.renderOrder = 4;
    body.add(b);
    return b;
  });

  let pulse = 0;
  const leanK = Math.min(2.2, CT.cgH / TUNING.cgH);
  let dayK = 1; // 1 = night; by day the glows (underglow, flares) are much fainter
  // c = car state (physics), pose = { x, z, h } drawn position, dt = frame time
  function update(c, pose, dt) {
    root.position.x = pose.x;
    root.position.z = pose.z;
    root.rotation.y = pose.h;
    // body roll / pitch from the (filtered) accelerations
    // (a tall vehicle leans more: scaled by how high its centre of mass sits)
    const pitch = Math.max(-0.05, Math.min(0.05, -c.ax * 0.005 * leanK));
    const roll = Math.max(-0.06 * leanK, Math.min(0.06 * leanK, -c.ay * 0.0055 * leanK));
    body.rotation.set(pitch, 0, roll);
    body.position.y = Math.min(0.025, Math.abs(c.ay) * 0.0018);
    for (const w of wheels) {
      w.pivot.rotation.y = w.front ? c.steer : 0;
      w.spin.rotation.x = w.front ? c.wheelF : c.wheelR;
    }
    const braking = c.brake > 0.1 || c.hb;
    tailMat.color.set('#ff1e3c').multiplyScalar(braking ? 3.4 : 1.2);
    revMat.color.set('#ffffff').multiplyScalar(c.rev ? 2.5 : 0.15);
    for (const f of tailFlares) {
      f.material.opacity = (braking ? 1 : 0.45) * (dayK < 1 ? (braking ? 0.55 : 0.12) : 1);
      f.scale.setScalar(braking ? 1.05 : 0.6);
    }
    pulse += dt;
    // jet flames: grow with the turbine spool, roar long + blue with the afterburner
    for (let i = 0; i < flames.length; i++) {
      const sp = c.spool || 0;
      const bn = c.burn || 0;
      const flick = 0.9 + Math.sin(pulse * 61 + i * 2) * 0.06 + Math.sin(pulse * 37 + i) * 0.05;
      const len = (0.2 + sp * 0.7 + bn * 1.5) * flick;
      flames[i].g.scale.set(1 + bn * 0.15, 1 + bn * 0.15, len);
      flames[i].f.material.opacity = Math.min(0.55, 0.06 + sp * 0.2 + bn * 0.3) * (dayK < 1 ? 0.6 : 1);
      flames[i].f.scale.setScalar(nozzles[i][3] * (1.6 + sp * 0.8 + bn * 1.2));
    }
    // (outer cone, then core: kept dim — they're additive and bloom makes them glow)
    const sp = c.spool || 0;
    const bn = c.burn || 0;
    for (let i = 0; i < flameMats.length; i++) flameMats[i].opacity = i % 2 ? 0.12 + sp * 0.2 + bn * 0.25 : 0.05 + sp * 0.12 + bn * 0.18;
    under.material.opacity = (0.7 + Math.sin(pulse * 3) * 0.1 + Math.min(0.25, c.speed * 0.005)) * dayK;
  }
  function setPaint(hex) {
    paintMat.color.set(hex);
  }
  // underglow colour (null = off)
  function setGlow(hex) {
    under.visible = !!hex;
    if (hex) under.material.color.set(hex).multiplyScalar(0.55);
  }
  function setLights(on) {
    beamMat.uniforms.uOn.value = on ? 1 : 0;
    for (const b of beams) b.visible = on;
    for (const f of headFlares) f.visible = on;
  }

  // neon night ⇄ sunny day: swap what the paint / glass / chrome reflect, dim the glows
  const envMats = [paintMat, glassMat, chromeMat, trimMat, wheelMat, brakeMat];
  const envBase = envMats.map((m) => m.envMapIntensity);
  // k: 0 = in the sun … 1 = in a building's shade (the bright sky reflects less)
  function setShade(k) {
    envMats.forEach((m, i) => (m.envMapIntensity = envBase[i] * (1 - k * 0.45)));
  }
  function setDay(on, envTex) {
    dayK = on ? 0.3 : 1;
    for (const m of envMats) m.envMap = envTex;
    if (!on) setShade(0);
    shadow.material.opacity = on ? 0.55 : 0.75;
    setLights(!on);
  }
  // the parts that cast a sun shadow (no glow sprites, beams or ground decals)
  const casters = [];
  root.traverse((o) => {
    if (o.isMesh && o !== shadow && o !== under && !beams.includes(o) && !flameMats.includes(o.material)) casters.push(o);
  });
  // free everything (swapping vehicles in the garage)
  function dispose() {
    root.removeFromParent();
    const mats = new Set();
    root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) for (const m of [].concat(o.material)) mats.add(m);
    });
    for (const m of mats) m.dispose();
    glowTex.dispose();
  }

  const flameParts = flames.flatMap((f) => [f.f, ...f.g.children]);
  return { root, body, update, paintMat, setPaint, setGlow, setLights, setDay, setShade, casters, beams, flares: [...headFlares, ...tailFlares, ...flameParts], dispose };
}
