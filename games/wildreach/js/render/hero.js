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
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { SEA } from '../core/terrain.js';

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
  let phase = 0;
  let climbPhase = 0;
  let swimPhase = 0;
  let lastYaw = 0;
  let turn = 0;
  let time = 0;
  const off = { x: 0, y: 0, z: 0 };

  function pose(p, dt) {
    const T = {};
    for (const n of names) T[n] = 0;
    const sp = Math.hypot(p.vel.x, p.vel.z);
    const st = p.state;
    const dyaw = Math.atan2(Math.sin(p.yaw - lastYaw), Math.cos(p.yaw - lastYaw));
    lastYaw = p.yaw;
    turn += (dyaw / Math.max(dt, 1e-4) - turn) * Math.min(1, dt * 6);
    off.x = off.y = off.z = 0;
    let pitch = 0;
    T.scarf = Math.min(1.2, sp / 6);

    if (st === 'ground' || st === 'mantle') {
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
      if (st === 'mantle') {
        T.lx = T.rx = -1.3;
        T.lk = T.rk = 1.6;
        T.lax = T.rax = -0.7;
        T.le = T.re = -1.2;
        T.lean = -0.4;
      }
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
    } else if (st === 'climb') {
      const c = p.climb;
      const n = c ? c.n : { x: 0, y: 0, z: 1 };
      // lean into the slope: upright on a cliff, lying flatter on a gentler one
      pitch = Math.acos(Math.min(1, Math.max(-1, n.y))) - Math.PI / 2;
      pitch = Math.min(0, pitch);
      const hl = Math.hypot(n.x, n.z) || 1;
      off.x = (n.x / hl) * 0.3;
      off.z = (n.z / hl) * 0.3;
      if (c && c.moving) climbPhase += dt * (c.jumpT > 0 ? 0 : 6.5);
      const cs = Math.sin(climbPhase);
      const reach = c && c.jumpT > 0 ? 1 : 0;
      T.lax = 2.35 + cs * 0.45 + reach * 0.6;
      T.rax = 2.35 - cs * 0.45 + reach * 0.6;
      T.laz = 0.38;
      T.raz = -0.38;
      T.le = -(0.5 - cs * 0.3) * (1 - reach);
      T.re = -(0.5 + cs * 0.3) * (1 - reach);
      T.lx = 0.55 - cs * 0.45;
      T.rx = 0.55 + cs * 0.45;
      T.lk = 1.0 - cs * 0.3;
      T.rk = 1.0 + cs * 0.3;
      T.headX = -0.25;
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
    const k = 1 - Math.exp(-dt * 16);
    for (const nme of names) J[nme] += (T[nme] - J[nme]) * k;
    J.pitch = (J.pitch ?? 0) + (pitch - (J.pitch ?? 0)) * (1 - Math.exp(-dt * 10));
  }

  function apply() {
    hips.position.y = 0.93 + J.bob;
    hips.rotation.set(J.lean + J.pitch, 0, J.roll);
    torso.rotation.y = J.twist;
    legL.hp.rotation.x = J.lx;
    legR.hp.rotation.x = J.rx;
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
    // pos = smoothed position to draw at
    update(p, pos, dt) {
      time += dt;
      pose(p, dt);
      apply();
      root.position.set(pos.x + off.x, pos.y + off.y + (p.state === 'swim' ? 0 : 0), pos.z + off.z);
      if (p.state === 'swim') root.position.y = Math.max(root.position.y, SEA - 1.0);
      root.rotation.y = p.yaw;
    },
  };
}
