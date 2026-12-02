// =============================================================
//  GUN MODELS — built from boxes, with glowing neon accents
// =============================================================
//  Each gun is ONE merged geometry with per-vertex colour and a
//  "glow" value (glowing parts ignore lighting). Shared by the
//  first-person view and the bots' hands. Guns point toward -z,
//  with the grip at the origin.
// =============================================================

import { BoxGeometry, CylinderGeometry, BufferAttribute, Color, Matrix4, Euler, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WEAPONS } from '../weapons.js';
import { FIN } from './materials.js';

const DARK = '#2c3150';
const MID = '#4a5176';
const LIGHT = '#8a91b8';

// a colour with a finish, e.g. fin('#556', 'metal')
export const fin = (c, f) => ({ c, f: FIN[f] || f });

// make a part: geometry + colour (or fin(colour, finish)) + glow, moved into place
export function part(geo, color, glow, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const finish = color && color.c ? color.f : glow > 0.5 ? FIN.glow : FIN.paint;
  if (color && color.c) color = color.c;
  const m = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(1, 1, 1));
  const g = geo.toNonIndexed();
  g.applyMatrix4(m);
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
const cyl = (r, l, s = 8) => new CylinderGeometry(r, r, l, s);

export function buildGun(id) {
  const neon = WEAPONS[id]?.color ?? '#ffffff';
  const P = [];
  const add = (...a) => P.push(part(...a));
  const R = Math.PI / 2;
  switch (id) {
    case 'rifle':
      add(box(0.07, 0.11, 0.5), DARK, 0, 0, 0.05, -0.16); // receiver
      add(box(0.05, 0.05, 0.36), MID, 0, 0, 0.07, -0.55); // barrel shroud
      add(cyl(0.018, 0.2), LIGHT, 0, 0, 0.07, -0.8, R); // muzzle
      add(box(0.05, 0.13, 0.06), MID, 0, 0, -0.06, -0.02, 0.25); // grip
      add(box(0.05, 0.14, 0.07), DARK, 0, 0, -0.04, -0.24, -0.15); // magazine
      add(box(0.06, 0.09, 0.2), MID, 0, 0, 0.02, 0.18); // stock
      add(box(0.075, 0.015, 0.42), neon, 1, 0, 0.1, -0.3); // neon rail
      add(box(0.03, 0.04, 0.08), DARK, 0, 0, 0.14, -0.12); // sight
      break;
    case 'smg':
      add(box(0.07, 0.1, 0.36), DARK, 0, 0, 0.04, -0.12);
      add(cyl(0.02, 0.18), LIGHT, 0, 0, 0.05, -0.38, R);
      add(box(0.05, 0.13, 0.06), MID, 0, 0, -0.06, -0.01, 0.2);
      add(box(0.04, 0.2, 0.05), DARK, 0, 0, -0.08, -0.2, -0.1);
      add(box(0.072, 0.02, 0.28), neon, 1, 0, 0.095, -0.13);
      add(box(0.072, 0.03, 0.03), neon, 1, 0, 0.0, -0.3);
      break;
    case 'shotgun':
      add(box(0.08, 0.12, 0.42), DARK, 0, 0, 0.04, -0.12);
      add(cyl(0.032, 0.5), MID, 0, 0, 0.07, -0.55, R);
      add(cyl(0.026, 0.42), DARK, 0, 0, 0.01, -0.5, R); // pump tube
      add(box(0.09, 0.07, 0.16), LIGHT, 0, 0, 0.0, -0.5); // pump
      add(box(0.06, 0.15, 0.07), MID, 0, 0, -0.07, 0.0, 0.3);
      add(box(0.07, 0.1, 0.24), MID, 0, 0, 0.0, 0.2);
      add(box(0.085, 0.02, 0.34), neon, 1, 0, 0.11, -0.2);
      break;
    case 'marksman':
      add(box(0.07, 0.11, 0.55), DARK, 0, 0, 0.04, -0.18);
      add(cyl(0.02, 0.5), MID, 0, 0, 0.06, -0.68, R);
      add(cyl(0.035, 0.32), LIGHT, 0, 0, 0.16, -0.2, R); // scope
      add(cyl(0.04, 0.02), neon, 1, 0, 0.16, -0.37, R); // scope lens glow
      add(box(0.05, 0.13, 0.06), MID, 0, 0, -0.06, -0.01, 0.25);
      add(box(0.05, 0.1, 0.07), DARK, 0, 0, -0.04, -0.22);
      add(box(0.06, 0.12, 0.26), MID, 0, 0, 0.0, 0.22);
      add(box(0.075, 0.015, 0.5), neon, 1, 0, -0.01, -0.3);
      break;
    case 'pistol':
      add(box(0.05, 0.08, 0.24), DARK, 0, 0, 0.05, -0.08);
      add(box(0.045, 0.13, 0.06), MID, 0, 0, -0.04, 0.0, 0.2);
      add(box(0.052, 0.015, 0.2), neon, 1, 0, 0.095, -0.08);
      add(cyl(0.014, 0.06), LIGHT, 0, 0, 0.05, -0.22, R);
      break;
    case 'rail':
      add(box(0.08, 0.12, 0.6), DARK, 0, 0, 0.05, -0.22);
      add(box(0.02, 0.04, 0.62), neon, 1, 0.05, 0.07, -0.62); // twin glowing rails
      add(box(0.02, 0.04, 0.62), neon, 1, -0.05, 0.07, -0.62);
      add(box(0.06, 0.06, 0.16), LIGHT, 0, 0, 0.07, -0.95);
      add(cyl(0.04, 0.24), neon, 1, 0, 0.0, -0.1, R); // energy cell
      add(box(0.05, 0.13, 0.06), MID, 0, 0, -0.07, 0.0, 0.25);
      add(box(0.06, 0.1, 0.22), MID, 0, 0, 0.0, 0.22);
      break;
    case 'nova':
      add(cyl(0.09, 0.85, 10), DARK, 0, 0, 0.09, -0.3, R); // tube
      add(cyl(0.1, 0.06, 10), neon, 1, 0, 0.09, -0.74, R); // glowing rim
      add(cyl(0.1, 0.06, 10), neon, 1, 0, 0.09, 0.12, R);
      add(box(0.05, 0.14, 0.06), MID, 0, 0, -0.04, -0.05, 0.2);
      add(box(0.05, 0.12, 0.06), MID, 0, 0, -0.03, -0.35);
      add(box(0.04, 0.05, 0.14), LIGHT, 0, 0.11, 0.12, -0.25);
      break;
    default:
      add(box(0.05, 0.08, 0.2), DARK, 0);
  }
  return mergeGeometries(P);
}

// where the bullet/flash comes out (in gun space)
export const MUZZLE = {
  rifle: -0.92, smg: -0.48, shotgun: -0.82, marksman: -0.94, pistol: -0.26, rail: -1.04, nova: -0.78,
};

// How bots hold each gun (all in metres):
//  hold — where the gun's grip sits, relative to the chest (body space, before aim pitch)
//  grip — right hand target, fore — left hand target, mag — left hand while reloading (gun space)
export const GRIPS = {
  rifle: { hold: [0.1, -0.15, -0.22], grip: [0, -0.06, 0.01], fore: [0, -0.02, -0.3], mag: [0, -0.13, -0.22] },
  smg: { hold: [0.08, -0.14, -0.24], grip: [0, -0.06, 0.01], fore: [0, -0.02, -0.24], mag: [0, -0.15, -0.2] },
  shotgun: { hold: [0.1, -0.15, -0.2], grip: [0, -0.07, 0.01], fore: [0, -0.01, -0.34], mag: [0, -0.04, -0.12] },
  marksman: { hold: [0.1, -0.15, -0.2], grip: [0, -0.06, 0.01], fore: [0, -0.02, -0.32], mag: [0, -0.12, -0.22] },
  pistol: { hold: [0.03, -0.1, -0.38], grip: [0, -0.05, 0.01], fore: [-0.04, -0.06, 0.03], mag: [0, -0.12, 0.02] },
  rail: { hold: [0.1, -0.15, -0.2], grip: [0, -0.07, 0.01], fore: [0, -0.02, -0.32], mag: [0, -0.04, -0.1] },
  nova: { hold: [0.22, 0.19, -0.06], grip: [0, -0.07, -0.02], fore: [0, -0.07, -0.35], mag: [0, 0.09, 0.15] },
};
