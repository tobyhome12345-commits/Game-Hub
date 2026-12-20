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
//  Every other vehicle (opts.car) gets its own detailed body from
//  vehicles.js (same kit: carkit.js) on the shared wheels / lights /
//  glow / shadow (rim style + extra axles from the model); jet cars
//  add nozzle flames driven by the turbine spool + afterburner.
// =============================================================

import {
  Group, Mesh, BufferGeometry, BufferAttribute, CylinderGeometry, BoxGeometry, PlaneGeometry, LatheGeometry, TorusGeometry,
  MeshStandardMaterial, MeshPhysicalMaterial, MeshBasicMaterial, ShaderMaterial, CanvasTexture, AdditiveBlending, Color,
  SRGBColorSpace, Vector2, Vector3, Sprite, SpriteMaterial, DoubleSide, Matrix4, Quaternion, Euler,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TUNING } from '../core/car.js';
import { buildModel, hasModel } from './vehicles.js';
import { makeShell, archLiner } from './carkit.js';
import { createDecals, patchPaint } from './decals.js';
import { buildKit, measureBody, probe } from './kit.js';
import { cleanLook, kitKey, decalKey } from '../core/looks.js';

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
const ARCH_R = 0.42;
const AXLES = [T.a, -T.b];
// the Aurora's shell (the shared loft tools live in carkit.js)
const AURORA = makeShell({ keys: BODY, NT: 2.4, NB: 6, arches: { axles: AXLES, y: T.wheelR, r: ARCH_R, x: 0.55 } });
const bodyTop = (z, x) => AURORA.top(z, x);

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
// material: 0 = glass, 1 = paint (roof panel + the strip under the windows)
const buildCabin = () => AURORA.cabin(CABIN, { paint: (z, k, side) => (side ? k < 2 : z > -1.05 && z < 0.42) });

export function createCarView(env, opts = {}) {
  const U = opts.U || null;
  const id = opts.car || 'aurora';
  const CT = opts.T || TUNING; // this vehicle's size / wheels
  const model = id !== 'aurora' && hasModel(id);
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
  // police light bar (only the Interceptor uses these): flashed by update() while setSiren(true)
  const sirenR = new MeshBasicMaterial({ color: new Color('#ff1e3c').multiplyScalar(0.25) });
  const sirenB = new MeshBasicMaterial({ color: new Color('#1e5aff').multiplyScalar(0.25) });
  let siren = false;
  let heads = [];
  let tails = []; // [x, y, z] of each tail flare
  let nozzles = [];
  let extraAxles = [];
  let wheelLook = {};
  if (model) {
    const M = buildModel(id, { put, T: CT, paint: paintMat, glass: glassMat, chrome: chromeMat, trim: trimMat, lamp: lampMat, tail: tailMat, rev: revMat, well: wellMat, sirenR, sirenB });
    heads = M.heads;
    tails = M.tails;
    nozzles = M.nozzles || [];
    extraAxles = M.axles || [];
    wheelLook = M.wheel || {};
    bake(body);
  } else {
  // ---- body + cabin ----
  const [bodyGeo, capGeo] = AURORA.geometry();
  put(bodyGeo, paintMat);
  put(capGeo, paintMat);
  body.add(new Mesh(buildCabin(), [glassMat, paintMat]));
  for (const az of AXLES) for (const sx of [-1, 1]) put(archLiner(az, T.wheelR, ARCH_R - 0.01, sx * 0.4, sx * 0.97), wellMat);
  // arch lips (a thin rounded edge on each opening)
  const lip = new TorusGeometry(ARCH_R, 0.022, 6, 28, Math.PI + 0.5);
  for (const az of AXLES) for (const sx of [-1, 1]) put(lip, paintMat, sx * (AURORA.at(az)[1] - 0.012), T.wheelR, az, 0, Math.PI / 2, -0.25);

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

  // the built body (before the wheels): what the body shop measures + probes
  const shell = body.children.filter((o) => o.isMesh);
  const isPaint = (m) => [].concat(m.material).includes(paintMat);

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
  // rim looks (a model's `wheel`): style 'spoke' (default) / 'disc' (chrome truck face) / 'beadlock',
  // spokes, spoke / lip / caliper colours, twin (paired spokes), tread (mud-tyre blocks round the tyre)
  const W = wheelLook;
  const style = W.style || 'spoke';
  const spokes = W.spokes || 10;
  const wheelGeo = {};
  for (const sx of [-1, 1]) {
    const out = sx * 0.1; // the outer face of the rim
    put(tyre, tyreMat);
    put(barrel, tyreMat);
    put(face, tyreMat, -sx * 0.09); // dark backing, behind the brakes
    put(lipG, wheelMat, out + sx * 0.01, 0, 0, 0, 0, 0, W.lip || CHROME);
    if (style === 'spoke') {
      for (let k = 0; k < spokes; k++) {
        const a = (k / spokes) * Math.PI * 2;
        if (W.twin) for (const d of [-0.07, 0.07]) put(spokeG, wheelMat, out, 0, 0, a + d, 0, sx * 0.12, W.spoke || '#2b2e38');
        else put(spokeG, wheelMat, out, 0, 0, a, 0, sx * 0.12, W.spoke || '#2b2e38');
      }
    } else {
      // a solid face: chrome dish (disc) or dark rim (beadlock), with lug nuts / bolts round it
      put(new CylinderGeometry(R * 0.68, R * 0.68, 0.03, 28).rotateZ(Math.PI / 2), wheelMat, out - sx * 0.01, 0, 0, 0, 0, 0, W.spoke || CHROME);
      const n = style === 'disc' ? 8 : 6;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        put(new CylinderGeometry(R * 0.09, R * 0.09, 0.034, 10).rotateZ(Math.PI / 2), wheelMat, out, Math.cos(a) * R * 0.44, Math.sin(a) * R * 0.44, 0, 0, 0, '#08080b'); // holes
      }
      const bolts = style === 'disc' ? 10 : 18;
      const br = style === 'disc' ? R * 0.2 : R * 0.64;
      for (let k = 0; k < bolts; k++) {
        const a = (k / bolts) * Math.PI * 2;
        put(new CylinderGeometry(0.014, 0.014, 0.03, 6).rotateZ(Math.PI / 2), wheelMat, out + sx * 0.012, Math.cos(a) * br, Math.sin(a) * br, 0, 0, 0, CHROME);
      }
      if (style === 'beadlock') put(new TorusGeometry(R * 0.64, 0.016, 5, 32).rotateY(Math.PI / 2), wheelMat, out + sx * 0.008, 0, 0, 0, 0, 0, '#3a3d46');
    }
    if (W.tread) {
      const blk = new BoxGeometry(0.11, 0.04, R * 0.2);
      for (let k = 0; k < W.tread; k++) {
        const a = (k / W.tread) * Math.PI * 2;
        for (const side of [-1, 1]) {
          const aa = a + (side > 0 ? Math.PI / W.tread : 0);
          put(blk, tyreMat, side * 0.065, Math.cos(aa) * (R - 0.008), Math.sin(aa) * (R - 0.008), -aa + Math.PI / 2, 0, 0);
        }
      }
    }
    put(hub, wheelMat, out + sx * 0.01, 0, 0, 0, 0, 0, CHROME);
    const spinG = [...bins].map(([mat, list]) => [mat, mergeGeometries(list)]);
    bins = newBins();
    put(disc, brakeMat, -sx * 0.02, 0, 0, 0, 0, 0, '#6a6c74');
    put(caliper, brakeMat, sx * 0.012, 0.12, -0.12, 0.6, 0, 0, W.caliper || '#e0202c');
    const brakeG = mergeGeometries(bins.get(brakeMat));
    bins = newBins();
    wheelGeo[sx] = { spinG, brakeG };
  }
  const wheels = [];
  for (const [z, front] of [[CT.a, true], [-CT.b, false], ...extraAxles.map((az) => [az, false])]) {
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
    if (siren) {
      // wig-wag: red, red, blue, blue (a double flash each), ~2.5 cycles a second
      const ph = (pulse * 2.5) % 1;
      const fl = (a) => (ph > a && ph < a + 0.09) || (ph > a + 0.16 && ph < a + 0.25);
      const lit = dayK < 1 ? 4 : 6;
      sirenR.color.set('#ff1e3c').multiplyScalar(fl(0) ? lit : 0.25);
      sirenB.color.set('#1e5aff').multiplyScalar(fl(0.5) ? lit : 0.25);
    }
  }
  function setSiren(on) {
    siren = on;
    if (!on) {
      sirenR.color.set('#ff1e3c').multiplyScalar(0.25);
      sirenB.color.set('#1e5aff').multiplyScalar(0.25);
    }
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
  // body shop: decals on the paint + bolt-on kit parts (looks only; core/looks.js)
  const kitGroup = new Group();
  body.add(kitGroup);
  let dims = null;
  let probes = null;
  let decals = null;
  let kitMeshes = [];
  let kitK = 'stock|stock|stock|stock|stock|stock|stock';
  let decK = '';
  function setLook(look) {
    look = cleanLook(look);
    if (!dims) dims = measureBody(shell.filter(isPaint), CT);
    if (!dims) return;
    const dk = decalKey(look);
    if (dk !== decK) {
      decK = dk;
      const on = look.livery !== 'none' || look.number || look.text || look.stickers;
      if (on && !decals) {
        decals = createDecals();
        patchPaint(paintMat, decals.uniforms);
      }
      if (decals) decals.paint(look, dims);
    }
    const kk = kitKey(look);
    if (kk !== kitK) {
      kitK = kk;
      for (const m of kitMeshes) {
        m.geometry.dispose();
        kitGroup.remove(m);
        const i = casters.indexOf(m);
        if (i >= 0) casters.splice(i, 1);
      }
      if (!probes) probes = { P: probe(shell.filter(isPaint)), A: probe(shell) };
      buildKit(look.kit, { put, paint: paintMat, trim: trimMat, chrome: chromeMat, lamp: lampMat, D: dims, ...probes, CT });
      kitMeshes = bake(kitGroup);
      casters.push(...kitMeshes);
    }
  }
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
    decals?.dispose();
  }

  const flameParts = flames.flatMap((f) => [f.f, ...f.g.children]);
  return { root, body, update, paintMat, setPaint, setGlow, setLook, setSiren, setLights, setDay, setShade, casters, beams, flares: [...headFlares, ...tailFlares, ...flameParts], dispose };
}
