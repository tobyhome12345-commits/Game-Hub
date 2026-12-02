// =============================================================
//  GUN MODELS — rounded parts, metal + paint + glowing neon
// =============================================================
//  Each gun is ONE merged geometry with per-vertex colour, a
//  finish (metal / paint / rubber / glass) and a "glow" value.
//  Shared by the first-person view, the bots' hands and pickups.
//  Guns point toward -z with the grip at the origin.
//  The sight line (what you look through when aiming) is at
//  y = SIGHT_Y for every gun, so aiming lines up perfectly.
// =============================================================

import {
  BoxGeometry, CylinderGeometry, TorusGeometry, BufferAttribute, Color, Matrix4, Euler, Quaternion, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WEAPONS } from '../weapons.js';
import { FIN } from './materials.js';

export const SIGHT_Y = 0.165;

// a colour with a finish, e.g. fin('#556', 'metal') or fin('#556', [metalness, roughness])
export const fin = (c, f) => ({ c, f: FIN[f] || f });

// LOD.low = build the far-away version: plain boxes, fewer round segments
export const LOD = { low: false };
export const seg = (s) => (LOD.low ? Math.min(s, 6) : s);

// rounded box (radius is clamped so small parts stay valid)
export const rbox = (w, h, d, r = 0.03, s = 1) =>
  LOD.low ? new BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _v = new Vector3();
const _s = new Vector3(1, 1, 1);

// make a part: geometry + colour (or fin(colour, finish)) + glow, moved into place
export function part(geo, color, glow, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s);
  return partMatrix(geo, color, glow, _m);
}

export function partMatrix(geo, color, glow, matrix) {
  const finish = color && color.c ? color.f : glow > 0.5 ? FIN.glow : FIN.paint;
  if (color && color.c) color = color.c;
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(matrix);
  const n = g.attributes.position.count;
  const c = new Color(color);
  const col = new Float32Array(n * 3);
  const gl = new Float32Array(n);
  const pbr = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
    gl[i] = glow;
    pbr[i * 2] = finish[0];
    pbr[i * 2 + 1] = finish[1];
  }
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.setAttribute('glow', new BufferAttribute(gl, 1));
  g.setAttribute('pbr', new BufferAttribute(pbr, 2));
  g.deleteAttribute('uv');
  return g;
}

const box = (w, h, d) => new BoxGeometry(w, h, d);
const cyl = (r, l, s = 10, r2 = r) => new CylinderGeometry(r, r2, l, seg(s));
const ring = (r, t, s = 14) => new TorusGeometry(r, t, LOD.low ? 3 : 4, seg(s));
const Z = Math.PI / 2; // lay a cylinder along z: rotate x by Z

// shared finishes
const BODY = fin('#283457', [0.55, 0.36]); // painted metal
const DARKM = fin('#1b1f35', 'steel');
const METAL = fin('#7a83a6', 'metal');
const GRIPC = fin('#171a29', 'rubber');
const GLASS = fin('#0c1626', 'glass');

export function buildGun(id, low = false) {
  const was = LOD.low;
  LOD.low = low;
  try {
    return gunGeometry(id);
  } finally {
    LOD.low = was;
  }
}

function gunGeometry(id) {
  const neon = WEAPONS[id]?.color ?? '#ffffff';
  const accent = fin(new Color(neon).lerp(new Color('#2e3454'), 0.55), [0.4, 0.35]); // muted weapon colour paint
  const P = [];
  const add = (...a) => P.push(part(...a));
  const S = SIGHT_Y;
  // a holo sight sitting on the top rail at z (window centred on the sight line)
  const holo = (z, w = 0.05) => {
    add(rbox(w, 0.02, 0.07, 0.006), DARKM, 0, 0, S - 0.04, z);
    add(box(0.008, 0.055, 0.06), DARKM, 0, w / 2 - 0.004, S - 0.005, z);
    add(box(0.008, 0.055, 0.06), DARKM, 0, -w / 2 + 0.004, S - 0.005, z);
    add(rbox(w, 0.012, 0.065, 0.004), DARKM, 0, 0, S + 0.026, z);
    add(box(w - 0.016, 0.04, 0.003), GLASS, 0, 0, S, z - 0.025);
    add(box(0.005, 0.005, 0.002), neon, 1, 0, S, z - 0.027); // reticle dot
  };
  switch (id) {
    case 'rifle':
      add(rbox(0.07, 0.075, 0.42, 0.016), BODY, 0, 0, 0.075, -0.13); // upper receiver
      add(rbox(0.064, 0.05, 0.2, 0.012), BODY, 0, 0, 0.022, -0.08); // lower receiver
      add(rbox(0.078, 0.082, 0.3, 0.022), DARKM, 0, 0, 0.057, -0.47); // handguard
      for (const z of [-0.39, -0.47, -0.55]) add(box(0.081, 0.012, 0.05), neon, 1, 0, 0.065, z); // glowing vents
      add(cyl(0.016, 0.2), METAL, 0, 0, 0.065, -0.71, Z);
      add(cyl(0.027, 0.07, 8), DARKM, 0, 0, 0.065, -0.84, Z); // muzzle brake
      add(cyl(0.028, 0.012, 10), neon, 1, 0, 0.065, -0.8, Z);
      add(box(0.03, 0.012, 0.34), DARKM, 0, 0, 0.118, -0.25); // top rail
      holo(-0.12);
      add(rbox(0.046, 0.15, 0.075, 0.014), DARKM, 0, 0, -0.06, -0.2, 0.12); // magazine
      add(box(0.049, 0.04, 0.008), neon, 1, 0, -0.07, -0.17, 0.12); // ammo window
      add(rbox(0.045, 0.12, 0.06, 0.016), GRIPC, 0, 0, -0.045, 0.0, 0.25); // pistol grip
      add(box(0.012, 0.012, 0.09), DARKM, 0, 0, -0.01, -0.065); // trigger guard
      add(rbox(0.032, 0.085, 0.036, 0.012), GRIPC, 0, 0, -0.015, -0.36); // vertical foregrip
      add(cyl(0.014, 0.12, 8), METAL, 0, 0, 0.072, 0.11, Z); // stock tube
      add(rbox(0.055, 0.075, 0.19, 0.022), BODY, 0, 0, 0.05, 0.19); // stock
      add(rbox(0.06, 0.1, 0.03, 0.01), GRIPC, 0, 0, 0.04, 0.29); // butt pad
      add(box(0.073, 0.008, 0.3), neon, 1, 0, 0.1, -0.13); // side light line
      add(rbox(0.067, 0.03, 0.1, 0.01), accent, 0, 0, 0.032, -0.25); // painted magwell
      break;
    case 'smg':
      add(rbox(0.066, 0.085, 0.32, 0.02), BODY, 0, 0, 0.055, -0.1);
      add(rbox(0.06, 0.022, 0.28, 0.008), DARKM, 0, 0, 0.105, -0.11);
      add(cyl(0.026, 0.15, 10), DARKM, 0, 0, 0.06, -0.33, Z); // barrel shroud
      add(cyl(0.027, 0.012, 10), neon, 1, 0, 0.06, -0.29, Z);
      add(cyl(0.027, 0.012, 10), neon, 1, 0, 0.06, -0.37, Z);
      add(cyl(0.014, 0.07, 8), METAL, 0, 0, 0.06, -0.43, Z);
      add(rbox(0.042, 0.11, 0.055, 0.015), GRIPC, 0, 0, -0.045, 0.01, 0.2); // grip
      add(rbox(0.036, 0.19, 0.05, 0.012), DARKM, 0, 0, -0.075, -0.17, 0.05); // long mag
      add(box(0.039, 0.012, 0.03), neon, 1, 0, -0.1, -0.17, 0.05);
      add(box(0.039, 0.012, 0.03), neon, 1, 0, -0.05, -0.17, 0.05);
      add(rbox(0.03, 0.045, 0.03, 0.01), GRIPC, 0, 0, -0.005, -0.27); // hand stop
      add(cyl(0.008, 0.18, 6), METAL, 0, 0.024, 0.045, 0.14, Z); // folded stock rods
      add(cyl(0.008, 0.18, 6), METAL, 0, -0.024, 0.045, 0.14, Z);
      add(rbox(0.065, 0.065, 0.016, 0.008), GRIPC, 0, 0, 0.045, 0.235);
      holo(-0.06, 0.044);
      add(box(0.068, 0.01, 0.22), neon, 1, 0, 0.03, -0.1);
      add(rbox(0.069, 0.03, 0.1, 0.01), accent, 0, 0, 0.068, -0.2);
      break;
    case 'shotgun':
      add(rbox(0.076, 0.1, 0.34, 0.022), BODY, 0, 0, 0.052, -0.08);
      add(cyl(0.028, 0.5, 12), METAL, 0, 0, 0.085, -0.5, Z); // barrel
      add(cyl(0.022, 0.4, 10), DARKM, 0, 0, 0.03, -0.45, Z); // tube magazine
      add(rbox(0.072, 0.066, 0.15, 0.022), GRIPC, 0, 0, 0.03, -0.36); // pump
      for (const z of [-0.31, -0.35, -0.39]) add(box(0.075, 0.07, 0.01), DARKM, 0, 0, 0.03, z); // pump ribs
      add(cyl(0.034, 0.045, 12), DARKM, 0, 0, 0.085, -0.76, Z);
      add(cyl(0.035, 0.012, 12), neon, 1, 0, 0.085, -0.73, Z);
      add(rbox(0.03, 0.014, 0.36, 0.005), DARKM, 0, 0, 0.12, -0.47); // vent rib
      add(box(0.009, 0.05, 0.008), DARKM, 0, 0, S - 0.022, -0.68); // front sight post
      add(box(0.009, 0.01, 0.009), neon, 1, 0, S, -0.68);
      add(rbox(0.05, 0.05, 0.02, 0.006), DARKM, 0, 0, S - 0.01, -0.06); // ghost ring
      add(box(0.02, 0.022, 0.024), GLASS, 0, 0, S + 0.004, -0.06);
      add(rbox(0.05, 0.13, 0.065, 0.018), GRIPC, 0, 0, -0.05, 0.02, 0.3);
      add(rbox(0.06, 0.09, 0.24, 0.025), BODY, 0, 0, 0.02, 0.21);
      add(rbox(0.065, 0.11, 0.03, 0.01), GRIPC, 0, 0, 0.015, 0.33);
      for (let k = 0; k < 4; k++) add(cyl(0.012, 0.05, 8), neon, 1, -0.042, 0.06, -0.03 + k * 0.028, 0, 0, Z); // shells on the side
      add(rbox(0.012, 0.035, 0.12, 0.004), DARKM, 0, -0.04, 0.06, 0.012);
      add(rbox(0.079, 0.04, 0.12, 0.012), accent, 0, 0, 0.06, -0.17);
      break;
    case 'marksman':
      add(rbox(0.07, 0.09, 0.5, 0.02), BODY, 0, 0, 0.05, -0.15);
      add(rbox(0.066, 0.066, 0.28, 0.02), DARKM, 0, 0, 0.055, -0.52); // handguard
      add(box(0.069, 0.008, 0.24), neon, 1, 0, 0.065, -0.52);
      add(cyl(0.018, 0.34, 10), METAL, 0, 0, 0.06, -0.8, Z); // long barrel
      add(rbox(0.042, 0.036, 0.075, 0.01), DARKM, 0, 0, 0.06, -0.96); // muzzle brake
      add(box(0.044, 0.008, 0.045), neon, 1, 0, 0.06, -0.96);
      add(cyl(0.026, 0.3, 14), DARKM, 0, 0, S, -0.15, Z); // scope tube
      add(cyl(0.041, 0.09, 14, 0.026), DARKM, 0, 0, S, -0.34, Z); // objective bell
      add(cyl(0.037, 0.004, 14), neon, 1, 0, S, -0.386, Z); // lens glow
      add(cyl(0.034, 0.07, 14), DARKM, 0, 0, S, 0.03, Z); // eyepiece
      add(cyl(0.03, 0.004, 14), fin('#2a1d4d', 'glass'), 0, 0, S, 0.066, Z);
      add(cyl(0.012, 0.005, 10), '#a35bff', 1, 0, S, 0.067, Z); // faint glint
      add(cyl(0.015, 0.03, 8), METAL, 0, 0, S + 0.035, -0.15); // turrets
      add(cyl(0.015, 0.03, 8), METAL, 0, 0.035, S, -0.15, 0, 0, Z);
      add(box(0.022, 0.05, 0.022), DARKM, 0, 0, 0.12, -0.25); // scope rings
      add(box(0.022, 0.05, 0.022), DARKM, 0, 0, 0.12, -0.05);
      add(rbox(0.05, 0.1, 0.08, 0.014), DARKM, 0, 0, -0.03, -0.2); // magazine
      add(rbox(0.045, 0.13, 0.06, 0.016), GRIPC, 0, 0, -0.05, 0.0, 0.25);
      add(rbox(0.055, 0.12, 0.3, 0.03), BODY, 0, 0, 0.01, 0.24); // stock
      add(rbox(0.05, 0.03, 0.16, 0.012), DARKM, 0, 0, 0.085, 0.22); // cheek rest
      add(rbox(0.073, 0.035, 0.14, 0.012), accent, 0, 0, 0.04, -0.3);
      add(rbox(0.06, 0.14, 0.03, 0.01), GRIPC, 0, 0, 0.0, 0.39);
      add(cyl(0.006, 0.2, 5), METAL, 0, 0.018, 0.012, -0.55, Z); // folded bipod
      add(cyl(0.006, 0.2, 5), METAL, 0, -0.018, 0.012, -0.55, Z);
      add(box(0.072, 0.008, 0.36), neon, 1, 0, 0.02, -0.1);
      break;
    case 'pistol':
      add(rbox(0.042, 0.05, 0.22, 0.012), BODY, 0, 0, 0.075, -0.08); // slide
      add(rbox(0.038, 0.032, 0.18, 0.01), DARKM, 0, 0, 0.036, -0.07); // frame
      add(cyl(0.011, 0.03, 8), METAL, 0, 0, 0.075, -0.2, Z);
      add(rbox(0.036, 0.12, 0.05, 0.013), GRIPC, 0, 0, -0.03, 0.0, 0.2); // grip
      add(box(0.039, 0.07, 0.022), neon, 1, 0, -0.03, 0.0, 0.2); // energy cell in the grip
      for (const z of [-0.005, 0.01, 0.025]) add(box(0.044, 0.035, 0.005), DARKM, 0, 0, 0.078, z); // serrations
      add(box(0.044, 0.008, 0.15), neon, 1, 0, 0.088, -0.1);
      add(box(0.012, 0.012, 0.06), DARKM, 0, 0, 0.005, -0.06); // trigger guard
      add(box(0.03, 0.012, 0.01), DARKM, 0, 0, 0.106, 0.02); // rear sight
      add(box(0.006, 0.012, 0.008), neon, 1, 0, 0.106, -0.175); // front sight
      add(rbox(0.04, 0.02, 0.06, 0.008), accent, 0, 0, 0.03, -0.13);
      break;
    case 'rail':
      add(rbox(0.08, 0.11, 0.55, 0.028), BODY, 0, 0, 0.05, -0.2);
      for (const x of [0.035, -0.035]) {
        add(rbox(0.018, 0.036, 0.6, 0.008), DARKM, 0, x, 0.06, -0.72); // the two prongs
        add(box(0.006, 0.02, 0.56), neon, 1, x * 0.68, 0.06, -0.72); // glow on the inside
      }
      for (const z of [-0.55, -0.68, -0.81]) add(ring(0.055, 0.008, 14), neon, 1, 0, 0.06, z); // coils
      add(rbox(0.095, 0.05, 0.05, 0.015), DARKM, 0, 0, 0.06, -1.02); // emitter
      add(cyl(0.032, 0.16, 10), neon, 1, 0, 0.0, -0.12, Z); // energy cell
      add(rbox(0.07, 0.03, 0.2, 0.01), DARKM, 0, 0, -0.03, -0.12);
      add(rbox(0.03, 0.075, 0.036, 0.012), GRIPC, 0, 0, -0.035, -0.36); // front handle
      add(rbox(0.05, 0.13, 0.065, 0.018), GRIPC, 0, 0, -0.05, 0.02, 0.25);
      add(rbox(0.06, 0.1, 0.22, 0.025), BODY, 0, 0, 0.03, 0.2);
      add(rbox(0.065, 0.12, 0.03, 0.01), GRIPC, 0, 0, 0.025, 0.31);
      holo(-0.1);
      add(box(0.083, 0.01, 0.4), neon, 1, 0, 0.09, -0.22);
      add(rbox(0.083, 0.04, 0.16, 0.012), accent, 0, 0, 0.03, -0.32);
      break;
    case 'nova':
      add(cyl(0.085, 0.8, 16), BODY, 0, 0, 0.09, -0.3, Z); // tube
      for (const z of [-0.56, -0.44, -0.2, -0.08]) add(cyl(0.092, 0.025, 16), DARKM, 0, 0, 0.09, z, Z); // ribs
      add(cyl(0.088, 0.06, 16), neon, 1, 0, 0.09, -0.32, Z); // glowing band
      add(cyl(0.1, 0.08, 16), DARKM, 0, 0, 0.09, -0.71, Z); // muzzle
      add(ring(0.074, 0.012, 16), neon, 1, 0, 0.09, -0.752);
      add(cyl(0.095, 0.06, 16), DARKM, 0, 0, 0.09, 0.11, Z);
      add(ring(0.07, 0.01, 16), neon, 1, 0, 0.09, 0.142);
      add(rbox(0.045, 0.13, 0.06, 0.016), GRIPC, 0, 0, -0.03, -0.02, 0.2); // grip
      add(rbox(0.036, 0.1, 0.045, 0.014), GRIPC, 0, 0, -0.03, -0.35); // front handle
      add(rbox(0.045, 0.065, 0.13, 0.014), DARKM, 0, 0.1, 0.13, -0.25); // side sight
      add(box(0.004, 0.035, 0.035), neon, 1, 0.077, 0.13, -0.25);
      add(rbox(0.12, 0.03, 0.3, 0.012), accent, 0, 0, 0.17, -0.3); // top plate
      break;
    default:
      add(box(0.05, 0.08, 0.2), DARKM, 0);
  }
  return mergeGeometries(P);
}

// where the bullet/flash comes out (in gun space)
export const MUZZLE = {
  rifle: -0.88, smg: -0.47, shotgun: -0.79, marksman: -1.0, pistol: -0.22, rail: -1.05, nova: -0.76,
};
// where empty casings fly out (null = no casings)
export const EJECT = {
  rifle: [0.04, 0.08, -0.1], smg: [0.04, 0.07, -0.08], shotgun: [0.045, 0.06, -0.06],
  marksman: [0.04, 0.07, -0.12], pistol: [0.026, 0.08, -0.05], rail: null, nova: null,
};

// How bots hold each gun (all in metres):
//  hold — where the gun's grip sits, relative to the chest (body space, before aim pitch)
//  grip — right hand target, fore — left hand target, mag — left hand while reloading (gun space)
export const GRIPS = {
  rifle: { hold: [0.1, -0.15, -0.22], grip: [0, -0.06, 0.01], fore: [0, -0.04, -0.34], mag: [0, -0.13, -0.2] },
  smg: { hold: [0.08, -0.14, -0.24], grip: [0, -0.06, 0.01], fore: [0, -0.02, -0.27], mag: [0, -0.15, -0.17] },
  shotgun: { hold: [0.1, -0.15, -0.2], grip: [0, -0.07, 0.01], fore: [0, 0.0, -0.36], mag: [-0.04, 0.06, 0.0] },
  marksman: { hold: [0.1, -0.15, -0.2], grip: [0, -0.06, 0.01], fore: [0, 0.01, -0.4], mag: [0, -0.08, -0.2] },
  pistol: { hold: [0.03, -0.1, -0.38], grip: [0, -0.04, 0.01], fore: [-0.035, -0.05, 0.02], mag: [0, -0.1, 0.02] },
  rail: { hold: [0.1, -0.15, -0.2], grip: [0, -0.07, 0.02], fore: [0, -0.04, -0.36], mag: [0, -0.03, -0.12] },
  nova: { hold: [0.22, 0.19, -0.06], grip: [0, -0.06, -0.02], fore: [0, -0.06, -0.35], mag: [0, 0.09, 0.15] },
};

// ---------------------------------------------------------------
//  First-person hands: armoured gloves with fingers wrapped round
//  the grip (right) and the foregrip (left), plus forearms that
//  run off the bottom of the screen.
// ---------------------------------------------------------------
const GLOVE = fin('#232842', [0.15, 0.7]);
const KNUCKLE = fin('#3b4266', [0.5, 0.4]);
const PLATE = fin('#4b5578', [0.6, 0.32]);
const SLEEVE = fin('#151827', [0.1, 0.8]);
const _up = new Vector3(0, 1, 0);
const _roll = new Quaternion();
const _pos = new Vector3();
// a part stretched from `from` along `dir` (geometry is built along +y, centred)
function limb(P, geo, color, glow, from, dir, len) {
  const d = _v.set(dir[0], dir[1], dir[2]).normalize();
  _q.setFromUnitVectors(_up, d).multiply(_roll.identity());
  _m.compose(_pos.set(from[0] + (d.x * len) / 2, from[1] + (d.y * len) / 2, from[2] + (d.z * len) / 2), _q, _s);
  P.push(partMatrix(geo, color, glow, _m));
}

// glowing cuff -> armoured forearm -> sleeve, running from the wrist along dir
function arm(P, wrist, dir, accent) {
  const n = Math.hypot(dir[0], dir[1], dir[2]);
  const at = (t) => [wrist[0] + (dir[0] / n) * t, wrist[1] + (dir[1] / n) * t, wrist[2] + (dir[2] / n) * t];
  limb(P, rbox(0.072, 0.03, 0.072, 0.012), SLEEVE, 0, wrist, dir, 0.03);
  limb(P, rbox(0.075, 0.014, 0.075, 0.006), accent, 1, at(0.012), dir, 0.014); // thin glowing cuff
  limb(P, rbox(0.085, 0.21, 0.085, 0.03), PLATE, 0, at(0.03), dir, 0.21);
  limb(P, rbox(0.1, 0.5, 0.1, 0.04), SLEEVE, 0, at(0.23), dir, 0.5);
}

export function buildHands(id, accent = '#22e5ff') {
  const G = GRIPS[id] || GRIPS.rifle;
  const P = [];
  const add = (...a) => P.push(part(...a));
  // ---- right hand on the pistol grip ----
  const [gx, gy, gz] = G.grip;
  const tilt = id === 'pistol' || id === 'nova' ? 0.2 : 0.25;
  add(rbox(0.042, 0.095, 0.085, 0.02), GLOVE, 0, gx + 0.03, gy + 0.005, gz + 0.012, tilt); // palm (right side of grip)
  for (let k = 0; k < 3; k++) {
    // three fingers wrapped round the front of the grip
    add(rbox(0.07, 0.022, 0.03, 0.009), GLOVE, 0, gx - 0.002, gy - 0.008 - k * 0.026, gz - 0.035 + k * 0.007, tilt);
    add(rbox(0.014, 0.02, 0.026, 0.005), KNUCKLE, 0, gx - 0.036, gy - 0.008 - k * 0.026, gz - 0.03 + k * 0.007, tilt);
  }
  add(rbox(0.018, 0.018, 0.06, 0.007), GLOVE, 0, gx - 0.01, gy + 0.03, gz - 0.06); // trigger finger
  add(rbox(0.02, 0.024, 0.065, 0.009), GLOVE, 0, gx - 0.03, gy + 0.045, gz - 0.01, 0, 0.15); // thumb
  add(rbox(0.05, 0.05, 0.03, 0.012), KNUCKLE, 0, gx + 0.03, gy + 0.03, gz + 0.04); // back of hand plate
  const wristR = [gx + 0.04, gy - 0.03, gz + 0.07];
  const dirR = [0.3, -0.42, 0.86];
  arm(P, wristR, dirR, accent);

  // ---- left hand ----
  const [fx, fy, fz] = G.fore;
  if (id === 'pistol') {
    // cupping the right hand from the left side
    add(rbox(0.04, 0.09, 0.085, 0.02), GLOVE, 0, fx - 0.008, fy, fz + 0.01, 0.2);
    for (let k = 0; k < 3; k++) add(rbox(0.05, 0.02, 0.028, 0.008), GLOVE, 0, fx + 0.025, fy - 0.01 - k * 0.024, fz - 0.03, 0.2);
    add(rbox(0.018, 0.022, 0.06, 0.008), GLOVE, 0, fx + 0.01, fy + 0.05, fz - 0.03);
  } else {
    // palm under the foregrip, fingers curling up the left side
    add(rbox(0.07, 0.035, 0.085, 0.015), GLOVE, 0, fx - 0.005, fy - 0.045, fz);
    for (let k = 0; k < 4; k++) {
      add(rbox(0.022, 0.06, 0.02, 0.008), GLOVE, 0, fx - 0.042, fy - 0.012, fz - 0.03 + k * 0.021, 0, 0, -0.15);
      add(rbox(0.012, 0.018, 0.018, 0.005), KNUCKLE, 0, fx - 0.05, fy - 0.04, fz - 0.03 + k * 0.021);
    }
    add(rbox(0.02, 0.05, 0.022, 0.008), GLOVE, 0, fx + 0.04, fy - 0.015, fz + 0.01, 0, 0, 0.2); // thumb
  }
  const wristL = id === 'pistol' ? [fx - 0.03, fy - 0.035, fz + 0.06] : [fx - 0.02, fy - 0.06, fz + 0.05];
  const dirL = id === 'pistol' ? [-0.45, -0.4, 0.8] : [-0.42, -0.36, 0.83];
  arm(P, wristL, dirL, accent);
  return mergeGeometries(P);
}
