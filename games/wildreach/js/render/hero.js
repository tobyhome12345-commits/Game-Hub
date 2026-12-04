// =============================================================
//  HERO — the Wayfarer (our explorer) + the Windleaf glider
// =============================================================
//  Built from simple shapes, animated by code (no animation files):
//  every frame we work out a "pose" (how far each joint is bent) for
//  the current state — run, jump, glide, climb, swim — and ease the
//  joints toward it so changes are smooth.
// =============================================================

import {
  Group, Mesh, MeshStandardMaterial, SphereGeometry, CylinderGeometry, BoxGeometry, TorusGeometry, BufferGeometry,
  Float32BufferAttribute, Uint16BufferAttribute, DoubleSide, Color, Bone, Skeleton, SkinnedMesh, Vector3,
  Matrix4, Quaternion,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { SEA, groundHeight } from '../core/terrain.js';
import { TUNING } from '../core/player.js';

const FACE_OFF = TUNING.radius + 0.01; // body centre distance from a block's face while climbing (as in player.js)

const gliderMat = {
  wood: new MeshStandardMaterial({ color: '#6b4a2e', roughness: 0.65 }),
  cord: new MeshStandardMaterial({ color: '#1d1d24', roughness: 0.5 }),
};
function part(geo, material, x = 0, y = 0, z = 0) {
  const m = new Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

// the Windleaf: a big curved leaf held overhead
function leafGlider() {
  const g = new Group();
  const NX = 28;
  const NZ = 7;
  const span = 1.45;
  const pos = [];
  const col = [];
  const idx = [];
  const green = new Color('#6fcf6a');
  const edge = new Color('#3f9a55');
  const vein = new Color('#f3d983');
  const c = new Color();
  for (let i = 0; i <= NX; i++) {
    const u = (i / NX) * 2 - 1; // -1..1 across the span
    const x = u * span;
    const half = 0.62 * Math.pow(Math.max(0, 1 - u * u), 0.55); // leaf outline
    for (let j = 0; j <= NZ; j++) {
      const v = (j / NZ) * 2 - 1; // -1 (front) .. 1 (back)
      const z = v * half + 0.12 * u * u; // tips sweep back a little
      const y = 0.32 * (1 - u * u) - 0.06 * v * v; // arched canopy
      pos.push(x, y, z);
      // colour: midrib + angled veins in gold, darker edges
      const rib = Math.abs(v) < 0.09 ? 1 : 0;
      const vv = Math.abs(((Math.abs(u) * 3.2 + Math.abs(v) * 1.6) % 1) - 0.5) < 0.06 && Math.abs(v) < 0.85 ? 0.8 : 0;
      c.copy(green).lerp(edge, Math.pow(Math.abs(v), 3) * 0.9);
      c.lerp(vein, Math.max(rib, vv));
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < NX; i++) {
    for (let j = 0; j < NZ; j++) {
      const a = i * (NZ + 1) + j;
      const b = a + NZ + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const leaf = new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.65 }));
  leaf.castShadow = true;
  leaf.position.y = 0.55;
  g.add(leaf);
  // the handle bar + two cords up to the leaf
  const bar = part(new CylinderGeometry(0.02, 0.02, 0.62, 8).rotateZ(Math.PI / 2), gliderMat.wood);
  g.add(bar);
  for (const s of [-1, 1]) {
    const cord = part(new CylinderGeometry(0.008, 0.008, 0.72, 4), gliderMat.cord, s * 0.31, 0.32, 0);
    cord.rotation.z = s * -0.55;
    g.add(cord);
  }
  return g;
}

// ---------------------------------------------------------------
//  The body: ONE skinned mesh (one draw call). Every piece is
//  built in the "rest pose" (arms and legs hanging straight) and
//  glued to the bones; elbows and knees blend between two bones so
//  they bend smoothly with no gaps.
// ---------------------------------------------------------------
const C = (hex) => new Color(hex); // three.js turns '#hex' into linear colour for us
const COL = {
  skin: C('#e6b08a'),
  skinDark: C('#c98f6c'),
  lips: C('#b0665a'),
  eye: C('#2a1d17'),
  brow: C('#4a2f1e'),
  hair: C('#6a4329'),
  hairDark: C('#4a2d1a'),
  eyeWhite: C('#f1ece4'),
  tunic: C('#2f8f83'),
  tunicDark: C('#22685f'),
  shirt: C('#e4d8bb'),
  hood: C('#2f5f4b'),
  scarf: C('#ec8436'),
  scarfDark: C('#c8642a'),
  pants: C('#4a4559'),
  leather: C('#6b4a2e'),
  leatherDark: C('#4a311d'),
  sole: C('#2b231e'),
  pack: C('#8d6b43'),
  packDark: C('#6f5233'),
  roll: C('#b5473d'),
  metal: C('#c9a24a'),
  tin: C('#9aa3a8'),
};
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// a tube around the y axis: rings = [y, rx, rz, ox, oz], listed TOP to BOTTOM; seamless, optional caps
function tube(rings, seg = 14, capTop = false, capBot = false) {
  const pos = [];
  const idx = [];
  for (const [y, rx, rz, ox = 0, oz = 0] of rings) {
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      pos.push(ox + Math.sin(a) * rx, y, oz + Math.cos(a) * rz);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j;
      const b = i * seg + ((j + 1) % seg);
      const c = (i + 1) * seg + j;
      const d = (i + 1) * seg + ((j + 1) % seg);
      idx.push(a, c, b, b, c, d);
    }
  }
  const cap = (ri, up) => {
    const [y, , , ox = 0, oz = 0] = rings[ri];
    const ci = pos.length / 3;
    pos.push(ox, y + (up ? 0.004 : -0.004), oz);
    for (let j = 0; j < seg; j++) {
      const a = ri * seg + j;
      const b = ri * seg + ((j + 1) % seg);
      if (up) idx.push(ci, a, b);
      else idx.push(ci, b, a);
    }
  };
  if (capTop) cap(0, true);
  if (capBot) cap(rings.length - 1, false);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const ball = (rx, ry = rx, rz = rx, w = 12, h = 9) => new SphereGeometry(1, w, h).scale(rx, ry, rz);
const rbox = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2) * 0.99);

function buildBody() {
  // ---- bones (rest pose: no rotations) ----
  const B = {};
  const list = [];
  const bone = (name, parent, x, y, z) => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    if (parent) B[parent].add(b);
    B[name] = b;
    b.userData.i = list.length;
    list.push(b);
  };
  bone('base', null, 0, 0, 0);
  bone('hips', 'base', 0, 0.93, 0);
  bone('torso', 'hips', 0, 0, 0);
  bone('neck', 'torso', 0, 0.52, 0);
  bone('head', 'neck', 0, 0.02, 0);
  bone('shL', 'torso', -0.182, 0.45, 0);
  bone('elL', 'shL', 0, -0.285, 0);
  bone('shR', 'torso', 0.182, 0.45, 0);
  bone('elR', 'shR', 0, -0.285, 0);
  bone('hpL', 'hips', -0.092, 0, 0);
  bone('knL', 'hpL', 0, -0.445, 0);
  bone('hpR', 'hips', 0.092, 0, 0);
  bone('knR', 'hpR', 0, -0.445, 0);
  bone('scarf1', 'neck', 0.05, -0.025, 0.085);
  bone('scarf2', 'scarf1', 0, 0, 0.2);
  const I = (n) => B[n].userData.i;
  const origin = (n) => {
    const v = new Vector3();
    for (let b = B[n]; b; b = b.parent && b.parent.isBone ? b.parent : null) v.add(b.position);
    return v;
  };

  // ---- geometry soup ----
  const pos = [];
  const nor = [];
  const col = [];
  const si = [];
  const sw = [];
  const idx = [];
  const tmp = new Color();
  // add(geometry in the frame bone's space, frame bone, colour (Color or fn), weights fn(x,y,z) -> [[bone, w], ...])
  function add(geo, frame, color, weights) {
    const g = geo.index ? geo : geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    const o = origin(frame);
    const base = pos.length / 3;
    const P = g.attributes.position;
    const N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i);
      const y = P.getY(i);
      const z = P.getZ(i);
      pos.push(x + o.x, y + o.y, z + o.z);
      nor.push(N.getX(i), N.getY(i), N.getZ(i));
      const c = typeof color === 'function' ? color(x, y, z, tmp) : color;
      // a touch of shading: undersides a little darker (fake ambient occlusion)
      const ao = 0.86 + 0.14 * (N.getY(i) * 0.5 + 0.5);
      col.push(c.r * ao, c.g * ao, c.b * ao);
      const w = weights ? weights(x, y, z) : [[frame, 1]];
      for (let k = 0; k < 4; k++) {
        si.push(w[k] ? I(w[k][0]) : 0);
        sw.push(w[k] ? w[k][1] : 0);
      }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) idx.push(base + i);
  }
  const blend = (a, b, t) => (t <= 0.001 ? [[a, 1]] : t >= 0.999 ? [[b, 1]] : [[a, 1 - t], [b, t]]);

  // ---- torso: tunic from the hem up to the neck ----
  add(
    tube([
      [0.555, 0.05, 0.048, 0, 0.004],
      [0.53, 0.085, 0.07, 0, 0.006],
      [0.5, 0.145, 0.095, 0, 0.01],
      [0.455, 0.172, 0.11, 0, 0.01],
      [0.39, 0.178, 0.12, 0, 0.004],
      [0.3, 0.17, 0.12, 0, 0.004],
      [0.2, 0.158, 0.11, 0, 0.008],
      [0.12, 0.152, 0.105, 0, 0.01],
      [0.04, 0.16, 0.11, 0, 0.012],
      [-0.04, 0.172, 0.12, 0, 0.012],
      [-0.12, 0.186, 0.13, 0, 0.012],
      [-0.175, 0.198, 0.138, 0, 0.012],
      [-0.185, 0.18, 0.12, 0, 0.012],
    ], 18, false, true),
    'hips',
    (x, y, z) => {
      if (y < -0.15) return COL.tunicDark; // hem trim
      if (y > 0.46 && z < -0.04 && Math.abs(x) < 0.06 + (y - 0.46) * 0.4) return COL.shirt; // v-neck
      return COL.tunic;
    },
    (x, y) => blend('hips', 'torso', smooth(0.02, 0.16, y)),
  );
  // belt, buckle and a pouch
  add(tube([[0.072, 0.162, 0.114, 0, 0.012], [0.07, 0.166, 0.118, 0, 0.012], [0.025, 0.168, 0.12, 0, 0.012], [0.022, 0.163, 0.115, 0, 0.012]], 18), 'hips', COL.leather, () => [['hips', 1]]);
  add(rbox(0.05, 0.042, 0.014, 0.006).translate(0, 0.047, -0.108), 'hips', COL.metal, () => [['hips', 1]]);
  add(rbox(0.085, 0.095, 0.05, 0.018).translate(0.16, -0.0, -0.045), 'hips', COL.leatherDark, () => [['hips', 1]]);
  // hood resting on the shoulders, and the scarf
  {
    // the hood is down: a soft fold of cloth lying around the back and sides of the neck
    // (open at the front, so it doesn't look like a ring)
    const open = 0.55;
    const hood = new TorusGeometry(0.1, 0.03, 8, 16, Math.PI + open * 2).rotateZ(-open).rotateX(Math.PI / 2);
    const P = hood.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i);
      const y = P.getY(i);
      const z = P.getZ(i);
      // fuller and lower at the back, thinner toward the front tips
      const back = Math.max(0, z) / 0.13;
      const tip = Math.max(0, -z) / 0.06;
      P.setXYZ(i, x * (1 + back * 0.12), y * (0.75 + back * 0.35) * (1 - tip * 0.4) - back * 0.035, z);
    }
    hood.computeVertexNormals();
    add(hood.translate(0, 0.505, 0.012), 'torso', COL.hood, () => [['torso', 1]]);
    // a cosy scarf, wrapped snug around the neck twice, with a little knot at the side
    add(new TorusGeometry(0.053, 0.017, 8, 18).rotateX(Math.PI / 2 + 0.14).scale(1, 1.25, 1).translate(0, 0.552, 0.002), 'torso', COL.scarf, () => [['torso', 1]]);
    add(new TorusGeometry(0.051, 0.014, 8, 18).rotateX(Math.PI / 2 - 0.1).scale(1, 1.2, 1).translate(0, 0.578, 0.004), 'torso', COL.scarfDark, () => [['torso', 1]]);
    add(ball(0.02, 0.019, 0.017).translate(0.036, 0.545, -0.044), 'torso', COL.scarfDark, () => [['torso', 1]]);
  }
  // scarf tail (flaps in the wind: two bones)
  add(
    new BoxGeometry(0.075, 0.016, 0.4, 1, 1, 10).translate(0, 0, 0.2),
    'scarf1',
    (x, y, z) => (Math.floor(z * 10) % 3 === 2 ? COL.scarfDark : COL.scarf),
    (x, y, z) => blend('scarf1', 'scarf2', smooth(0.16, 0.24, z)),
  );

  // ---- backpack ----
  const T1 = () => [['torso', 1]];
  add(rbox(0.28, 0.33, 0.15, 0.045).translate(0, 0.27, 0.195), 'torso', COL.pack, T1);
  add(rbox(0.29, 0.12, 0.158, 0.035).translate(0, 0.39, 0.197), 'torso', COL.packDark, T1);
  for (const sx of [-1, 1]) add(rbox(0.055, 0.13, 0.09, 0.02).translate(sx * 0.16, 0.2, 0.2), 'torso', COL.packDark, T1);
  add(new CylinderGeometry(0.058, 0.058, 0.38, 14).rotateZ(Math.PI / 2).translate(0, 0.49, 0.175), 'torso', COL.roll, T1);
  for (const sx of [-1, 1]) add(new TorusGeometry(0.061, 0.008, 5, 14).rotateY(Math.PI / 2).translate(sx * 0.11, 0.49, 0.175), 'torso', COL.leatherDark, T1);
  add(new CylinderGeometry(0.03, 0.025, 0.05, 10).translate(0.13, 0.13, 0.285), 'torso', COL.tin, T1);
  // shoulder straps
  for (const sx of [-1, 1]) {
    add(rbox(0.036, 0.25, 0.012, 0.005).rotateZ(sx * 0.06).translate(sx * 0.095, 0.33, -0.108), 'torso', COL.leatherDark, T1);
    add(rbox(0.036, 0.012, 0.21, 0.005).translate(sx * 0.11, 0.497, 0.03), 'torso', COL.leatherDark, T1);
  }

  // ---- neck + head ----
  add(tube([[0.13, 0.046, 0.048, 0, 0.006], [0.06, 0.047, 0.05, 0, 0.006], [-0.03, 0.052, 0.054, 0, 0.004]], 12), 'neck', COL.skin, (x, y) =>
    blend('neck', 'head', smooth(0.02, 0.09, y)),
  );
  const H1 = () => [['head', 1]];
  {
    const skull = new SphereGeometry(1, 26, 20);
    const P = skull.attributes.position;
    for (let i = 0; i < P.count; i++) {
      let x = P.getX(i);
      let y = P.getY(i);
      let z = P.getZ(i);
      if (y < 0) x *= 1 - 0.3 * y * y; // narrower jaw
      if (y < -0.4 && z < 0) z *= 0.94; // chin
      if (z > 0) z *= 1.06; // back of the head
      P.setXYZ(i, x * 0.093, y * 0.122, z * 0.106);
    }
    skull.computeVertexNormals();
    add(skull.translate(0, 0.128, 0), 'head', COL.skin, H1);
  }
  for (const sx of [-1, 1]) {
    add(ball(0.013, 0.028, 0.02, 8, 6).translate(sx * 0.091, 0.125, 0.012), 'head', COL.skinDark, H1); // ears
    add(ball(0.0145, 0.0115, 0.007, 10, 6).translate(sx * 0.034, 0.142, -0.0955), 'head', COL.eyeWhite, H1); // eyes
    add(ball(0.0078, 0.0085, 0.004, 8, 6).translate(sx * 0.033, 0.1415, -0.1005), 'head', COL.eye, H1);
    add(ball(0.0024, 0.0024, 0.0015, 6, 4).translate(sx * 0.033 + 0.003, 0.145, -0.1043), 'head', COL.eyeWhite, H1); // sparkle
    add(rbox(0.028, 0.003, 0.006, 0.0014).rotateZ(sx * -0.12).translate(sx * 0.0345, 0.1555, -0.097), 'head', COL.eye, H1); // lash line
    add(rbox(0.032, 0.008, 0.01, 0.003).rotateZ(sx * -0.18).translate(sx * 0.036, 0.166, -0.098), 'head', COL.brow, H1); // brows
    add(ball(0.013, 0.008, 0.008, 8, 6).translate(sx * 0.05, 0.11, -0.088), 'head', COL.skinDark, H1); // cheeks
  }
  add(ball(0.014, 0.02, 0.014, 8, 6).rotateX(0.35).translate(0, 0.118, -0.104), 'head', COL.skin, H1); // nose
  add(rbox(0.032, 0.007, 0.008, 0.003).translate(0, 0.078, -0.097), 'head', COL.lips, H1); // mouth
  {
    // hair: a cap that comes down low at the back, to the ears at the sides, and a fringe at the front
    const hair = new SphereGeometry(1, 28, 20);
    const P = hair.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i);
      const y = P.getY(i);
      const z = P.getZ(i);
      const th = Math.atan2(x, -z); // 0 = front
      const f = Math.abs(th) / Math.PI; // 0 front .. 1 back
      // the fringe dips in little points
      const fringe = f < 0.3 ? 0.06 * Math.max(0, Math.cos(th * 18)) * (1 - f / 0.3) : 0;
      const lim = Math.PI * (0.38 + 0.4 * Math.pow(f, 1.1)) + fringe;
      let ph = Math.acos(Math.max(-1, Math.min(1, y)));
      ph = Math.min(ph, lim);
      const r = (1 + 0.035 * Math.sin(th * 7 + ph * 9)) * (1 + 0.07 * Math.max(0, Math.cos(ph)));
      P.setXYZ(i, Math.sin(ph) * Math.sin(th) * 0.104 * r, Math.cos(ph) * 0.132 * r, -Math.sin(ph) * Math.cos(th) * 0.118 * r);
    }
    hair.computeVertexNormals();
    // streaks so it reads as hair, not a helmet
    const hairCol = (x, y, z, out) => {
      const th = Math.atan2(x, -(z - 0.006));
      return out.copy(COL.hair).lerp(COL.hairDark, 0.5 + 0.5 * Math.sin(th * 23 + y * 40));
    };
    add(hair.translate(0, 0.134, 0.006), 'head', hairCol, H1);
    add(ball(0.045, 0.042, 0.04).translate(0, 0.17, 0.112), 'head', COL.hair, H1); // little bun
  }

  // ---- arms ----
  for (const [s, sh, el] of [[-1, 'shL', 'elL'], [1, 'shR', 'elR']]) {
    add(ball(0.054, 0.056, 0.054), sh, COL.tunic, () => [[sh, 1]]); // shoulder
    add(
      tube([
        [0.0, 0.053, 0.052],
        [-0.06, 0.052, 0.051],
        [-0.13, 0.048, 0.047],
        [-0.2, 0.045, 0.044],
        [-0.225, 0.05, 0.049],
        [-0.255, 0.051, 0.05],
        [-0.268, 0.043, 0.042],
        [-0.29, 0.041, 0.04],
        [-0.34, 0.043, 0.04, 0, -0.003],
        [-0.42, 0.038, 0.034],
        [-0.5, 0.03, 0.027],
        [-0.535, 0.029, 0.026],
      ], 12),
      sh,
      (x, y) => (y > -0.262 ? (y < -0.215 ? COL.tunicDark : COL.tunic) : COL.skin),
      (x, y) => blend(sh, el, smooth(-0.255, -0.315, y)),
    );
    // leather bracer + elbow
    add(tube([[-0.13, 0.044, 0.041], [-0.145, 0.045, 0.042], [-0.2, 0.039, 0.035], [-0.225, 0.033, 0.03], [-0.235, 0.031, 0.028]], 12), el, COL.leather, () => [[el, 1]]);
    add(ball(0.041, 0.041, 0.039, 10, 8), el, COL.skin, () => [[el, 1]]);
    // hand: palm, curled fingers and a thumb (palm faces the body)
    add(ball(0.024, 0.052, 0.045, 10, 8).translate(s * -0.002, -0.292, 0), el, COL.skin, () => [[el, 1]]);
    add(ball(0.021, 0.04, 0.042, 10, 8).rotateX(-0.25).translate(s * 0.002, -0.345, -0.006), el, COL.skin, () => [[el, 1]]);
    add(ball(0.014, 0.032, 0.014, 8, 6).rotateX(0.5).translate(s * -0.006, -0.285, -0.043), el, COL.skin, () => [[el, 1]]);
  }

  // ---- legs ----
  for (const [hp, kn] of [['hpL', 'knL'], ['hpR', 'knR']]) {
    add(ball(0.088, 0.088, 0.088), hp, COL.pants, () => [[hp, 1]]); // hip
    add(
      tube([
        [0.0, 0.09, 0.09],
        [-0.08, 0.091, 0.092],
        [-0.17, 0.085, 0.087],
        [-0.28, 0.071, 0.074],
        [-0.38, 0.06, 0.063, 0, -0.003],
        [-0.445, 0.055, 0.058],
        [-0.5, 0.056, 0.06, 0, 0.004],
        [-0.58, 0.058, 0.064, 0, 0.008],
        [-0.65, 0.052, 0.056, 0, 0.004],
      ], 14),
      hp,
      COL.pants,
      (x, y) => blend(hp, kn, smooth(-0.405, -0.485, y)),
    );
    add(ball(0.056, 0.056, 0.058), kn, COL.pants, () => [[kn, 1]]); // knee
    // boot: folded cuff, shaft, foot and sole
    add(
      tube([
        [-0.185, 0.062, 0.066, 0, 0.006],
        [-0.215, 0.064, 0.068, 0, 0.006],
        [-0.228, 0.056, 0.06, 0, 0.004],
        [-0.3, 0.051, 0.054],
        [-0.38, 0.049, 0.055, 0, -0.004],
        [-0.425, 0.054, 0.068, 0, -0.012],
      ], 14),
      kn,
      (x, y) => (y > -0.226 ? COL.leatherDark : COL.leather),
      () => [[kn, 1]],
    );
    add(rbox(0.105, 0.075, 0.245, 0.034).translate(0, -0.44, -0.048), kn, COL.leather, () => [[kn, 1]]);
    add(rbox(0.112, 0.022, 0.255, 0.01).translate(0, -0.474, -0.05), kn, COL.sole, () => [[kn, 1]]);
  }

  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  const mesh = new SkinnedMesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 }));
  mesh.add(B.base);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(list));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { mesh, B };
}

export function createHero() {
  const root = new Group();
  root.name = 'hero';
  const { mesh, B } = buildBody();
  root.add(mesh);
  const hips = B.hips;
  const torso = B.torso;
  const head = B.head;
  const scarfTail = B.scarf1;
  const scarfTail2 = B.scarf2;
  const armL = { sh: B.shL, el: B.elL };
  const armR = { sh: B.shR, el: B.elR };
  const legL = { hp: B.hpL, kn: B.knL };
  const legR = { hp: B.hpR, kn: B.knR };

  const glider = leafGlider();
  glider.position.set(0, 2.04, 0);
  glider.scale.setScalar(0.001);
  glider.visible = false;
  root.add(glider);

  // ---------- animation ----------
  const J = {}; // current joint values
  const names = ['bob', 'lean', 'roll', 'twist', 'lx', 'rx', 'lk', 'rk', 'lax', 'rax', 'laz', 'raz', 'le', 're', 'headX', 'glide', 'scarf'];
  for (const n of names) J[n] = 0;
  J.pitch = 0;
  let phase = 0;
  let swimPhase = 0;
  let lastYaw = 0;
  let turn = 0;
  let time = 0;
  let vyaw = 0; // the yaw we draw: eases toward the real one so turns (and corners) never snap
  let fresh = true; // first frame, or just teleported: snap instead of easing
  let lastState = 'ground';
  let airVy = 0; // how fast we were falling just before landing
  let land = 0; // landing squash (0..1), fades out
  const last = new Vector3();
  const phys = new Vector3(); // the physics position (without the easing offset)
  const lastPhys = new Vector3();
  const off = new Vector3(); // where the body should sit, relative to the physics position
  const offE = new Vector3(); // ...eased, so switching states never pops the body
  const cv = { s: 0, v: 0 }; // climbing speed along the wall (right, up), smoothed

  // ---- climbing: the wall we're on and where each hand / foot holds on ----
  const wall = {
    kind: 'box', W: new Vector3(), n: new Vector3(), r: new Vector3(), u: new Vector3(),
    top: Infinity, bot: -Infinity, sMin: -Infinity, sMax: Infinity,
  };
  // s = across the wall (right +), v = up the wall from our feet: the relaxed hold for each limb
  const LIMBS = [
    { arm: true, side: -1, pair: 0, s: -0.28, v: 1.84, bone: armL },
    { arm: true, side: 1, pair: 1, s: 0.28, v: 1.74, bone: armR },
    { arm: false, side: -1, pair: 1, s: -0.19, v: 0.36, bone: legL },
    { arm: false, side: 1, pair: 0, s: 0.19, v: 0.22, bone: legR },
  ];
  for (const L of LIMBS) {
    L.cur = new Vector3(); // where the hand / foot is now (world)
    L.from = new Vector3(); // where its current step started
    L.pole = new Vector3(0, 0, 1); // which way the elbow / knee points (world)
    L.step = 0; // 0 = holding on; otherwise how far through a step (0..1)
    L.dur = 0.2;
    L.air = false; // nothing to hold (feet below a beam)
  }
  let ikArms = 0; // how much the planted-hands pose wins over the normal one
  let ikLegs = 0;
  let lastPair = 1;
  let wasLeap = false;
  let climbKind = 'box';
  const _a = new Vector3();
  const _b = new Vector3();
  const UP = new Vector3(0, 1, 0);

  // slide a point along the wall normal onto the real rock surface
  function onRock(pt, n) {
    const f = (t) => pt.y + n.y * t - groundHeight(pt.x + n.x * t, pt.z + n.z * t);
    let lo = -0.8;
    let hi = 0.8;
    if (!(f(lo) < 0 && f(hi) > 0)) return;
    for (let i = 0; i < 7; i++) {
      const m = (lo + hi) / 2;
      if (f(m) > 0) hi = m;
      else lo = m;
    }
    pt.addScaledVector(n, (lo + hi) / 2);
  }

  function setWall(p) {
    const c = p.climb;
    const n = wall.n.set(c.n.x, c.n.y, c.n.z).normalize();
    const hl = Math.hypot(n.x, n.z) || 1;
    wall.r.set(n.z / hl, 0, -n.x / hl);
    wall.u.set(-n.x * n.y, 1 - n.y * n.y, -n.z * n.y).normalize();
    wall.kind = c.kind;
    if (c.kind === 'box') {
      const b = c.box;
      wall.W.copy(phys).addScaledVector(n, -FACE_OFF);
      wall.top = b.y + b.hy - wall.W.y;
      wall.bot = b.y - b.hy - wall.W.y;
      // keep hands and feet on the face, not past its side edges
      const half = c.fx ? b.hz : b.hx;
      const lat = (wall.W.x - b.x) * wall.r.x + (wall.W.z - b.z) * wall.r.z;
      wall.sMin = -half + 0.07 - lat;
      wall.sMax = half - 0.07 - lat;
      if (wall.sMin > wall.sMax) wall.sMin = wall.sMax = (wall.sMin + wall.sMax) / 2;
    } else {
      wall.W.copy(phys);
      wall.top = Infinity;
      wall.bot = -Infinity;
      wall.sMin = -Infinity;
      wall.sMax = Infinity;
    }
  }

  // the hold at (s across, v up) on the wall: where a hand / foot rests. Returns true if
  // there's no wall there (the feet dangle under a beam)
  function wallPoint(s, v, arm, out) {
    let air = false;
    let lip = false;
    s = Math.min(wall.sMax, Math.max(wall.sMin, s));
    if (arm && v > wall.top - 0.05) {
      v = wall.top;
      lip = true; // fingers curled over the top edge
    }
    if (v < wall.bot + 0.05) {
      if (arm) v = wall.bot + 0.05;
      else air = true;
    }
    out.copy(wall.W).addScaledVector(wall.r, s).addScaledVector(wall.u, v);
    if (wall.kind === 'terrain') onRock(out, wall.n);
    if (lip) {
      out.addScaledVector(wall.n, -0.08);
      out.y += 0.035;
    } else out.addScaledVector(wall.n, air ? 0.3 : arm ? 0.045 : 0.11);
    return air;
  }

  // where a hand / foot is right now in the normal (animated) pose
  function endPoint(L, out) {
    const lower = L.arm ? L.bone.el : L.bone.kn;
    return out.set(0, L.arm ? -0.3 : -0.44, 0).applyMatrix4(lower.matrixWorld);
  }

  function setPoles(n, r, u) {
    for (const L of LIMBS) {
      if (L.arm) L.pole.set(0, 0, 0).addScaledVector(u, -0.9).addScaledVector(r, L.side * 0.45).addScaledVector(n, 0.35);
      else L.pole.set(0, 0, 0).addScaledVector(r, L.side * 0.6).addScaledVector(n, -0.3).addScaledVector(u, 0.35);
    }
  }

  function climbLimbs(p, dt, start) {
    const c = p.climb;
    setPoles(wall.n, wall.r, wall.u);
    if (start) {
      // reach out for the wall from wherever the hands and feet are now
      for (const L of LIMBS) {
        endPoint(L, L.from);
        L.cur.copy(L.from);
        L.step = 1e-3;
        L.dur = L.arm ? 0.13 : 0.2;
      }
      wasLeap = false;
    }
    // leaping up the wall: arms stretch up, feet push off
    if (c.jumpT > 0) {
      for (const L of LIMBS) {
        wallPoint(L.s * (L.arm ? 1.15 : 1), L.v + (L.arm ? 0.55 : -0.15), L.arm, _a);
        _a.addScaledVector(wall.n, L.arm ? 0.1 : 0.14);
        L.cur.lerp(_a, 1 - Math.exp(-dt * 22));
        L.step = 0;
      }
      wasLeap = true;
      return;
    }
    if (wasLeap) {
      // grab back on
      wasLeap = false;
      for (const L of LIMBS) {
        L.from.copy(L.cur);
        L.step = 1e-3;
        L.dur = L.arm ? 0.1 : 0.15;
      }
    }
    const sp = Math.hypot(cv.s, cv.v);
    const moving = sp > 0.3 && c.moving;
    const ds = moving ? cv.s / sp : 0;
    const dv = moving ? cv.v / sp : 0;
    const LEAD = 0.15; // a new hold is this far ahead of the relaxed spot
    // anyone stepping right now?
    let busy = -1;
    for (const L of LIMBS) if (L.step > 0 && !L.air) busy = L.pair;
    if (busy < 0) {
      // pick the pair of limbs (left hand + right foot, or right hand + left foot) that most needs a new hold
      const need = [0, 0];
      for (const L of LIMBS) {
        L.air = wallPoint(L.s, L.v, L.arm, _a);
        if (L.air) continue;
        _b.copy(L.cur).sub(_a);
        const err = _b.length();
        const behind = -(_b.dot(wall.r) * ds + _b.dot(wall.u) * dv);
        let want = 0;
        if (moving) want = behind > 0.1 || err > 0.4 ? err + 0.01 : 0;
        else want = err > 0.08 ? err : 0;
        need[L.pair] = Math.max(need[L.pair], want);
      }
      let pick = -1;
      if (moving) {
        const other = 1 - lastPair;
        if (need[other] > 0) pick = other;
        else if (need[lastPair] > 0) pick = lastPair;
      } else if (need[0] > 0 || need[1] > 0) pick = need[0] >= need[1] ? 0 : 1;
      if (pick >= 0) {
        lastPair = pick;
        const dur = moving ? Math.min(0.22, Math.max(0.1, 0.3 / sp)) : 0.2;
        for (const L of LIMBS) {
          if (L.pair !== pick || L.air) continue;
          if (!moving) {
            // standing still: only move the ones that are really out of place
            wallPoint(L.s, L.v, L.arm, _a);
            if (L.cur.distanceTo(_a) <= 0.08) continue;
          }
          L.from.copy(L.cur);
          L.step = 1e-3;
          L.dur = dur;
        }
      }
    }
    // move the stepping ones (and let dangling feet hang)
    for (const L of LIMBS) {
      L.air = wallPoint(L.s + ds * LEAD, L.v + dv * LEAD, L.arm, _a);
      if (L.air) {
        L.step = 0;
        L.cur.lerp(_a, 1 - Math.exp(-dt * 10));
        continue;
      }
      if (L.step <= 0) continue;
      L.step = Math.min(1, L.step + dt / L.dur);
      const e = L.step * L.step * (3 - 2 * L.step);
      L.cur.copy(L.from).lerp(_a, e).addScaledVector(wall.n, Math.sin(Math.PI * L.step) * (L.arm ? 0.1 : 0.08));
      if (L.step >= 1) L.step = 0;
    }
  }

  // pulling up over a ledge: hands press on the lip, one knee comes up onto the top
  // returns how much the hands / feet should follow their targets
  function mantleLimbs(p, dt, start) {
    const m = p.mantle;
    const e = m.edge;
    const t = Math.min(1, m.t);
    const nx = e.nx;
    const nz = e.nz;
    const rx = nz;
    const rz = -nx;
    _b.set(nx, 0, nz);
    _a.set(rx, 0, rz);
    setPoles(_b, _a, UP);
    // a low step (rock ledges): no hand plant, the normal pose does it
    const topY = (x, z) => (climbKind === 'box' ? e.y : Math.max(e.y, groundHeight(x, z)));
    if (topY(e.x, e.z) - m.from.y < 0.6) return { a: 0, l: 0 };
    if (start) for (const L of LIMBS) endPoint(L, L.cur);
    for (const L of LIMBS) {
      if (L.arm) {
        const x = e.x + rx * L.side * 0.22 - nx * 0.1;
        const z = e.z + rz * L.side * 0.22 - nz * 0.1;
        _a.set(x, topY(x, z) + 0.035, z);
        L.cur.lerp(_a, 1 - Math.exp(-dt * 30));
      } else {
        // feet scrabble up the wall, then the left one steps up onto the top and the right follows
        const t0 = L.side < 0 ? 0.28 : 0.48;
        const k = Math.min(1, Math.max(0, (t - t0) / 0.3));
        if (k <= 0) {
          const x = e.x + rx * L.side * 0.17 + nx * 0.11;
          const z = e.z + rz * L.side * 0.17 + nz * 0.11;
          _a.set(x, Math.min(e.y - 0.15, phys.y + (L.side < 0 ? 0.42 : 0.25)), z);
          L.cur.lerp(_a, 1 - Math.exp(-dt * 25));
          L.from.copy(L.cur);
          continue;
        }
        const x = e.x + rx * L.side * 0.14 - nx * 0.3;
        const z = e.z + rz * L.side * 0.14 - nz * 0.3;
        _a.set(x, topY(x, z) + 0.11, z);
        const s = k * k * (3 - 2 * k);
        L.cur.copy(L.from).lerp(_a, s);
        L.cur.y += Math.sin(Math.PI * k) * 0.25;
        L.cur.x += nx * Math.sin(Math.PI * k) * 0.1;
        L.cur.z += nz * Math.sin(Math.PI * k) * 0.1;
      }
    }
    return { a: t < 0.6 ? 1 : Math.max(0, 1 - (t - 0.6) / 0.3), l: t < 0.65 ? 1 : Math.max(0, 1 - (t - 0.65) / 0.3) };
  }

  function limbs(p, dt, snap) {
    let wa = 0;
    let wl = 0;
    if (p.state === 'climb' && p.climb) {
      climbKind = p.climb.kind;
      climbLimbs(p, dt, lastState !== 'climb' || snap);
      wa = wl = 1;
    } else if (p.state === 'mantle' && p.mantle && p.mantle.edge) {
      const w = mantleLimbs(p, dt, lastState !== 'mantle' && lastState !== 'climb');
      wa = w.a;
      wl = w.l;
      for (const L of LIMBS) L.step = 0;
    }
    if (snap) {
      ikArms = wa;
      ikLegs = wl;
    } else {
      const k = 1 - Math.exp(-dt * 18);
      ikArms += (wa - ikArms) * k;
      ikLegs += (wl - ikLegs) * k;
    }
    if (ikArms > 0.002) for (const L of LIMBS) if (L.arm) solveLimb(L.bone.sh, L.bone.el, 0.285, 0.3, L.cur, L.pole, 1, ikArms);
    if (ikLegs > 0.002) for (const L of LIMBS) if (!L.arm) solveLimb(L.bone.hp, L.bone.kn, 0.445, 0.44, L.cur, L.pole, -1, ikLegs);
    groundFeet(p, dt, snap);
  }

  // on a slope, put each foot on the ground under it (the uphill knee bends, the hips sink a bit)
  let ikGround = 0;
  const footT = [new Vector3(), new Vector3()];
  const footDh = [0, 0];
  function groundFeet(p, dt, snap) {
    const g0 = groundHeight(phys.x, phys.z);
    const want = p.state === 'ground' && Math.abs(phys.y - g0) < 0.06 ? 1 : 0; // on bare ground (not a block or a log)
    ikGround = snap ? want : ikGround + (want - ikGround) * (1 - Math.exp(-dt * 10));
    if (ikGround < 0.01) return;
    let low = 0;
    for (let i = 0; i < 2; i++) {
      endPoint(LIMBS[2 + i], footT[i]);
      let dh = groundHeight(footT[i].x, footT[i].z) - g0;
      if (dh < -0.3) dh = 0; // over a drop: let it hang over the edge
      dh = Math.min(0.35, dh);
      footDh[i] = dh;
      low = Math.min(low, dh);
    }
    if (Math.abs(footDh[0]) + Math.abs(footDh[1]) < 0.01) return;
    hips.position.y += Math.max(-0.25, low) * ikGround;
    hips.updateMatrixWorld(true);
    const fx = -Math.sin(vyaw);
    const fz = -Math.cos(vyaw);
    for (let i = 0; i < 2; i++) {
      const L = LIMBS[2 + i];
      footT[i].y += footDh[i];
      _a.set(fx + Math.cos(vyaw) * L.side * 0.15, 0, fz - Math.sin(vyaw) * L.side * 0.15);
      solveLimb(L.bone.hp, L.bone.kn, 0.445, 0.44, footT[i], _a, -1, ikGround);
    }
  }

  function pose(p, dt) {
    const T = {};
    for (const n of names) T[n] = 0;
    const sp = Math.hypot(p.vel.x, p.vel.z);
    const st = p.state;
    const dyaw = Math.atan2(Math.sin(p.yaw - lastYaw), Math.cos(p.yaw - lastYaw));
    lastYaw = p.yaw;
    turn += (dyaw / Math.max(dt, 1e-4) - turn) * Math.min(1, dt * 6);
    off.set(0, 0, 0);
    let pitch = 0;
    let rate = 16; // how fast the joints chase the pose
    T.scarf = Math.min(1.2, sp / 6);

    if (st === 'ground') {
      const s = Math.min(1.5, sp / 5.4);
      phase += (sp * dt) / 1.3 * Math.PI;
      const sw = Math.sin(phase);
      T.lx = sw * 0.72 * s;
      T.rx = -sw * 0.72 * s;
      T.lk = 0.12 + Math.max(0, Math.sin(phase + 1.7)) * 1.15 * s;
      T.rk = 0.12 + Math.max(0, Math.sin(phase + 1.7 + Math.PI)) * 1.15 * s;
      T.lax = -sw * 0.65 * s;
      T.rax = sw * 0.65 * s;
      T.laz = 0.12;
      T.raz = -0.12;
      T.le = -(0.25 + 0.55 * s);
      T.re = -(0.25 + 0.55 * s);
      T.bob = Math.abs(Math.cos(phase)) * 0.055 * s - 0.03 * s;
      T.lean = -0.1 * s - (p.sprinting ? 0.12 : 0);
      T.twist = sw * 0.12 * s;
      T.roll = Math.max(-0.25, Math.min(0.25, -turn * 0.04 * s));
      // breathing when standing still
      T.headX = 0.03 * Math.sin(time * 1.7) * (1 - Math.min(1, s * 3));
      // landing: knees soak it up
      if (land > 0.01) {
        T.bob -= land * 0.17;
        T.lk += land * 0.95;
        T.rk += land * 0.95;
        T.lx += land * 0.5;
        T.rx += land * 0.5;
        T.lean -= land * 0.28;
        T.le -= land * 0.3;
        T.re -= land * 0.3;
        rate = 26;
      }
    } else if (st === 'mantle') {
      // one knee comes up, the body tips forward over the edge, then stands up
      const t = p.mantle ? Math.min(1, p.mantle.t) : 1;
      const tuck = Math.min(1, t / 0.3) * (1 - Math.min(1, Math.max(0, (t - 0.55) / 0.45)));
      T.lx = 1.35 * tuck;
      T.lk = 0.15 + 1.9 * tuck;
      T.rx = 0.3 * tuck;
      T.rk = 0.15 + 0.6 * tuck;
      T.lax = T.rax = 0.9 * tuck;
      T.laz = 0.25;
      T.raz = -0.25;
      T.le = T.re = -0.5 * tuck - 0.25;
      T.lean = -0.42 * tuck - 0.08;
      T.headX = 0.25 * tuck;
      T.scarf = 0.5;
      rate = 26;
    } else if (st === 'air') {
      const fall = Math.min(1, Math.max(0, -p.vel.y / 14));
      T.lx = 0.55 - fall * 0.3;
      T.rx = -0.35 + fall * 0.2;
      T.lk = 0.9 - fall * 0.5;
      T.rk = 0.3;
      T.lax = -0.5 - fall * 1.6 + Math.sin(time * 14) * fall * 0.4;
      T.rax = -0.5 - fall * 1.6 - Math.sin(time * 14) * fall * 0.4;
      T.laz = 0.5 + fall * 0.4;
      T.raz = -0.5 - fall * 0.4;
      T.le = T.re = -0.5;
      T.lean = -0.08;
      T.scarf = 1;
    } else if (st === 'glide') {
      T.lax = T.rax = 2.95;
      T.laz = 0.16;
      T.raz = -0.16;
      T.le = T.re = -0.12;
      T.lx = 0.25 + Math.sin(time * 2.1) * 0.12;
      T.rx = -0.05 + Math.sin(time * 2.1 + 1.4) * 0.12;
      T.lk = T.rk = 0.35;
      T.lean = -0.18;
      T.roll = Math.max(-0.5, Math.min(0.5, -turn * 0.28));
      T.glide = 1;
      T.scarf = 1.3;
    } else if (st === 'climb' && p.climb) {
      const n = wall.n;
      // lie along the wall: upright on a cliff, flatter on a gentler slope
      pitch = Math.min(0, Math.acos(Math.min(1, Math.max(-1, n.y))) - Math.PI / 2);
      // hips parallel to the wall, a hand's width out from it
      _a.copy(wall.W).addScaledVector(wall.u, 0.93);
      if (wall.kind === 'terrain') onRock(_a, n);
      _a.addScaledVector(n, 0.25);
      off.set(_a.x - phys.x, _a.y - 0.93 - phys.y, _a.z - phys.z);
      // the normal pose underneath (only seen while blending in / out)
      T.lax = T.rax = 2.3;
      T.laz = 0.38;
      T.raz = -0.38;
      T.le = T.re = -0.6;
      T.lx = T.rx = 0.55;
      T.lk = T.rk = 1.0;
      // look where we're going; sway towards the hand that's holding on
      T.headX = 0.25 + Math.max(-0.5, Math.min(0.3, cv.v * 0.14));
      let busy = -1;
      for (const L of LIMBS) if (L.step > 0) busy = L.pair;
      T.roll = busy < 0 ? 0 : busy === 0 ? 0.05 : -0.05;
      T.twist = -T.roll * 0.8;
      T.bob = 0.015 * Math.sin(time * 2.2);
      T.scarf = 0.2;
    } else if (st === 'swim') {
      swimPhase += dt * (p.sprinting ? 7.5 : 4.5) * Math.min(1, 0.3 + sp / 2.7);
      const s = Math.sin(swimPhase);
      pitch = -1.25;
      off.y = 0.08;
      T.lax = 1.6 + s * 1.5;
      T.rax = 1.6 - s * 1.5;
      T.laz = 0.25;
      T.raz = -0.25;
      T.le = T.re = -0.4;
      T.lx = Math.sin(swimPhase * 2) * 0.3;
      T.rx = -Math.sin(swimPhase * 2) * 0.3;
      T.lk = T.rk = 0.25;
      T.headX = 0.9;
      T.scarf = 0.3;
    } else if (st === 'down') {
      pitch = -1.45;
      off.y = 0.12;
      T.lax = T.rax = -0.3;
      T.laz = 0.9;
      T.raz = -0.9;
      T.lk = T.rk = 0.2;
    }
    // ease every joint toward its target
    const k = 1 - Math.exp(-dt * rate);
    for (const nme of names) J[nme] += (T[nme] - J[nme]) * k;
    J.pitch += (pitch - J.pitch) * (1 - Math.exp(-dt * 10));
  }

  function apply() {
    hips.position.y = 0.93 + J.bob;
    hips.rotation.set(J.lean + J.pitch, 0, J.roll);
    torso.rotation.y = J.twist;
    legL.hp.rotation.set(J.lx, 0, 0);
    legR.hp.rotation.set(J.rx, 0, 0);
    legL.kn.rotation.x = -J.lk; // knees bend backwards
    legR.kn.rotation.x = -J.rk;
    // positive laz / raz = arm swings OUT, away from the body
    armL.sh.rotation.set(J.lax, 0, -J.laz);
    armR.sh.rotation.set(J.rax, 0, J.raz);
    armL.el.rotation.x = -J.le; // elbows bend forwards
    armR.el.rotation.x = -J.re;
    head.rotation.x = J.headX - J.lean * 0.5;
    // scarf: blown back by speed, fluttering
    scarfTail.rotation.x = 1.35 - J.scarf * 0.75 + Math.sin(time * 11) * 0.1 * J.scarf + Math.sin(time * 1.3) * 0.04;
    scarfTail2.rotation.x = 0.3 - J.scarf * 0.15 + Math.sin(time * 14 + 1) * 0.28 * J.scarf;
    scarfTail.rotation.z = Math.sin(time * 7) * 0.08 * J.scarf;
    // glider pops open / folds away
    const gs = J.glide;
    glider.visible = gs > 0.02;
    glider.scale.set(Math.max(0.001, gs), Math.max(0.001, gs * gs), Math.max(0.001, gs));
    glider.rotation.z = J.roll * 0.6;
  }

  return {
    root,
    // pos = smoothed position to draw at (physics position + its easing offset)
    update(p, pos, dt) {
      time += dt;
      phys.set(pos.x - p.smooth.x, pos.y - p.smooth.y, pos.z - p.smooth.z);
      const snap = fresh || last.distanceToSquared(pos) > 9; // teleported
      last.set(pos.x, pos.y, pos.z);
      fresh = false;
      // landing squash
      if (p.state === 'air' || p.state === 'glide') airVy = p.vel.y;
      if (p.state === 'ground' && (lastState === 'air' || lastState === 'glide') && !snap) {
        land = Math.max(land, Math.min(1, Math.max(0, (-airVy - 2.5) / 11)));
      }
      land *= Math.exp(-dt * 6);
      // climbing speed along the wall
      if (p.state === 'climb' && p.climb) {
        setWall(p);
        if (dt > 1e-4 && !snap && lastState === 'climb') {
          _b.copy(phys).sub(lastPhys).divideScalar(dt);
          if (_b.length() > 3.5) _b.setLength(3.5); // corners / shifts aren't speed
          const k = 1 - Math.exp(-dt * 10);
          cv.s += (_b.dot(wall.r) - cv.s) * k;
          cv.v += (_b.dot(wall.u) - cv.v) * k;
        } else cv.s = cv.v = 0;
      }
      lastPhys.copy(phys);
      pose(p, dt);
      apply();
      if (snap) {
        offE.copy(off);
        vyaw = p.yaw;
      } else {
        offE.lerp(off, 1 - Math.exp(-dt * 12));
        const d = Math.atan2(Math.sin(p.yaw - vyaw), Math.cos(p.yaw - vyaw));
        vyaw += d * (1 - Math.exp(-dt * (p.state === 'climb' ? 14 : 20)));
      }
      root.position.set(pos.x + offE.x, pos.y + offE.y, pos.z + offE.z);
      if (p.state === 'swim') root.position.y = Math.max(root.position.y, SEA - 1.0);
      root.rotation.y = vyaw;
      root.updateMatrixWorld(true);
      limbs(p, dt, snap);
      lastState = p.state;
    },
    // for tests: where the hands and feet are, and how much they're planted
    debug() {
      root.updateMatrixWorld(true);
      return {
        ik: [ikArms, ikLegs],
        limbs: LIMBS.map((L) => {
          endPoint(L, _a);
          return { want: L.cur.toArray(), at: _a.toArray(), step: L.step, air: L.air };
        }),
      };
    },
  };
}

// ---------- two-bone IK ----------
const _inv = new Matrix4();
const _m = new Matrix4();
const _q = new Quaternion();
const _t = new Vector3();
const _d = new Vector3();
const _pp = new Vector3();
const _du = new Vector3();
const _df = new Vector3();
const _w = new Vector3();
const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();

// Turn `upper` (a bone that hangs straight down in the rest pose) and bend `lower` about its x axis
// so the point `b` below `lower` reaches `target` (world). `pole` = world direction the elbow /
// knee should poke out to; bend = +1 for elbows (forearm swings forward), -1 for knees.
// w blends from the current pose (0) to the IK pose (1).
function solveLimb(upper, lower, a, b, target, pole, bend, w) {
  _inv.copy(upper.parent.matrixWorld).invert();
  _t.copy(target).applyMatrix4(_inv).sub(upper.position); // shoulder / hip -> target, in the parent's frame
  const len = _t.length();
  if (len < 1e-5) return;
  _d.copy(_t).divideScalar(len);
  const L = Math.min((a + b) * 0.999, Math.max(Math.abs(a - b) + 0.02, len));
  _pp.copy(pole).transformDirection(_inv);
  _pp.addScaledVector(_d, -_pp.dot(_d));
  if (_pp.lengthSq() < 1e-8) _pp.set(0, 0, 1).addScaledVector(_d, -_d.z);
  _pp.normalize();
  const ca = Math.min(1, Math.max(-1, (a * a + L * L - b * b) / (2 * a * L)));
  _du.copy(_d).multiplyScalar(ca).addScaledVector(_pp, Math.sqrt(1 - ca * ca)); // upper bone direction
  _df.copy(_d).multiplyScalar(L).addScaledVector(_du, -a).normalize(); // lower bone direction
  const ang = Math.acos(Math.min(1, Math.max(-1, _df.dot(_du))));
  _w.copy(_df).addScaledVector(_du, -_df.dot(_du));
  if (_w.lengthSq() < 1e-10) _w.copy(_pp).negate();
  _w.normalize();
  _y.copy(_du).negate();
  if (bend > 0) _z.copy(_w).negate();
  else _z.copy(_w);
  _x.crossVectors(_y, _z);
  _m.makeBasis(_x, _y, _z);
  _q.setFromRotationMatrix(_m);
  upper.quaternion.slerp(_q, w);
  lower.rotation.x += (bend * ang - lower.rotation.x) * w;
}
