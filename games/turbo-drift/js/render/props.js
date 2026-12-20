// =============================================================
//  PROPS — lamps, signals, trees, bins, benches, cones, parked cars
// =============================================================
//  One InstancedMesh per kind, holding only the props within range of
//  the camera (re-picked every ~0.3 s or when the camera moves).
//  Knocked props (sim.props.awake) are re-posed every frame: they
//  slide, spin and topple over; lamps go dark when they fall.
//  All share the world shader (instanced), so the light map,
//  headlights and fog work on them too.
// =============================================================

import { InstancedMesh, InstancedBufferAttribute, Matrix4, Quaternion, Vector3, Color, IcosahedronGeometry, CircleGeometry, OctahedronGeometry, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Points, BufferGeometry, BufferAttribute, ShaderMaterial, AdditiveBlending } from 'three';
import { makeBuilder, O, ST } from './geo.js';
import { worldMaterial } from './worldMat.js';
import { heightAt, blocked } from '../core/track.js';

// ---------- the models (local: y up from the ground, +z = towards the street) ----------
function boxP(g, x, y0, z, hx, hz, y1, o, rot = 0) {
  g.box(x, z, hx, hz, y0, y1, rot, (i) => (i === 'bottom' ? null : typeof o === 'function' ? o(i) : o));
}
// a tube from a to b (radius ra → rb), for arms, legs + the bat
function limb(g, a, b, ra, rb, o, segs = 7) {
  const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  const cyl = new CylinderGeometry(rb, ra, len, segs, 1, true);
  cyl.translate(0, len / 2, 0);
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize());
  const m = new Matrix4().makeRotationFromQuaternion(q).setPosition(a[0], a[1], a[2]);
  cyl.applyMatrix4(m);
  g.addGeometry(cyl, o);
}
function tungFigure(v) {
  const g = makeBuilder(1024);
  const F = ST.figure;
  const bark = O(F, '#b07a45');
  const dark = O(F, '#5a3a20');
  const flip = v ? -1 : 1;
  // the log body: rounded top + bottom, a pale cut ring on top
  const prof = [];
  const R = 0.62;
  for (let k = 0; k <= 3; k++) {
    const a = (k / 3) * (Math.PI / 2);
    prof.push([R * Math.sin(a) * 0.98 + 0.01, 1.5 + 0.2 * (1 - Math.cos(a))]);
  }
  prof.push([R, 2.4], [R * 1.01, 3.4]);
  for (let k = 0; k <= 2; k++) {
    const a = (k / 2) * (Math.PI / 2);
    prof.push([R * Math.cos(a) * 0.98 + 0.02, 4.25 + 0.16 * Math.sin(a)]);
  }
  for (let i = 0; i < prof.length - 1; i++) {
    const [r0, y0] = prof[i];
    const [r1, y1] = prof[i + 1];
    const top = y0 >= 4.2;
    const cone = new CylinderGeometry(r1, r0, y1 - y0, 11, 1, true);
    cone.translate(0, (y0 + y1) / 2, 0);
    g.addGeometry(cone, top ? O(F, '#e8c896') : bark);
  }
  g.disc(0, 0, 0.6, 4.41, O(F, '#e8c896'), 11);
  g.disc(0, 0, 0.36, 4.415, O(F, '#c49a64'), 8);
  // the face (front = +z): white eyes with big black pupils, angry brows (v 1: raised = surprised), a mouth
  const ez = R + 0.01;
  for (const sx of [-1, 1]) {
    g.addGeometry(new CircleGeometry(0.16, 10), O(F, '#f4f0e6'), (p, n) => [[sx * 0.22 + p[0], 3.55 + p[1], ez + 0.01], n]);
    g.addGeometry(new CircleGeometry(0.08, 8), O(F, '#121010'), (p, n) => [[sx * 0.2 + p[0], 3.53 + p[1], ez + 0.025], n]);
    const tilt = v ? -0.25 : 0.35;
    boxP(g, sx * 0.22, 3.76 + (v ? 0.06 : 0), ez - 0.02, 0.17, 0.035, 3.83 + (v ? 0.06 : 0), dark, sx * tilt);
  }
  if (v) {
    g.addGeometry(new CircleGeometry(0.11, 10), O(F, '#3a1810'), (p, n) => [[p[0], 3.12 + p[1] * 1.2, ez + 0.01], n]);
  } else boxP(g, 0, 3.12, ez - 0.02, 0.2, 0.05, 3.2, O(F, '#3a1810'));
  // arms: shoulder → elbow → hand; the bat hand comes up in front, the other hangs down
  const sh = 2.85;
  const batSide = flip;
  limb(g, [batSide * 0.58, sh, 0], [batSide * 0.95, 2.3, 0.35], 0.07, 0.06, bark);
  limb(g, [batSide * 0.95, 2.3, 0.35], [batSide * 0.85, 2.55, 0.85], 0.06, 0.055, bark);
  limb(g, [-batSide * 0.58, sh, 0], [-batSide * 0.92, 2.2, 0.1], 0.07, 0.06, bark);
  limb(g, [-batSide * 0.92, 2.2, 0.1], [-batSide * 0.98, 1.65, 0.12], 0.06, 0.055, bark);
  const hand = new IcosahedronGeometry(0.1, 0);
  g.addGeometry(hand, bark, (p, n) => [[batSide * 0.85 + p[0], 2.55 + p[1], 0.85 + p[2]], n]);
  g.addGeometry(hand, bark, (p, n) => [[-batSide * 0.98 + p[0], 1.6 + p[1], 0.12 + p[2]], n]);
  // the bat: a fat tapered club held up over the shoulder
  limb(g, [batSide * 0.85, 2.3, 0.8], [batSide * 0.95, 4.2, 0.25], 0.045, 0.14, O(F, '#d9a85a'), 8);
  // legs: two thin sticks (inside the hitbox), little feet
  for (const sx of [-1, 1]) {
    limb(g, [sx * 0.16, 1.62, 0], [sx * 0.17, 0.08, 0.02], 0.065, 0.06, bark);
    boxP(g, sx * 0.17, 0, 0.05, 0.08, 0.13, 0.1, dark);
  }
  return g.geometry();
}
// a Christmas tree: trunk, 4 snowy-tipped tiers, glowing baubles (v 0 red + gold, v 1 blue + silver) and a star
function xmasTree(v) {
  const g = makeBuilder(1024);
  const F = ST.figure;
  boxP(g, 0, 0, 0, 0.14, 0.14, 1.7, O(F, '#5a3a22'));
  const tiers = [[1.75, 1.5, 3.0], [1.4, 2.4, 3.8], [1.05, 3.25, 4.6], [0.68, 4.1, 5.3]];
  const pine = O(F, '#1d5a32');
  const snow = O(F, '#e8eef8');
  for (const [r, y0, y1] of tiers) {
    const cone = new ConeGeometry(r, y1 - y0, 10, 3, true);
    cone.translate(0, (y0 + y1) / 2, 0);
    // snow on the tips of each tier's lower edge, pine green above
    g.addGeometry(cone, null, null, (i, p) => ((p[1] - y0) / (y1 - y0) < 0.05 ? snow : pine));
    g.disc(0, 0, r, y0, O(F, '#123a20'), 10);
  }
  const cols = v ? ['#3a7bff', '#e8eef8', '#7ad7ff'] : ['#ff2a2a', '#ffcc3a', '#ff2a2a'];
  const ball = new OctahedronGeometry(0.15, 0);
  let k = 0;
  for (const [r, y0, y1] of tiers) {
    const n = Math.round(r * 3);
    for (let j = 0; j < n; j++, k++) {
      const a = (j / n) * Math.PI * 2 + k * 0.9;
      const t = 0.25 + ((k * 0.37) % 0.5);
      const rr = r * (1 - t) + 0.05;
      const y = y0 + t * (y1 - y0);
      g.addGeometry(ball, O(ST.neon, cols[k % 3], { em: 2.2 }), (p, nn) => [[Math.sin(a) * rr + p[0], y + p[1], Math.cos(a) * rr + p[2]], nn]);
    }
  }
  // the star on top
  const star = new OctahedronGeometry(0.3, 0);
  g.addGeometry(star, O(ST.neon, '#ffd23f', { em: 5 }), (p, nn) => [[p[0] * 0.5, 5.5 + p[1] * 1.1, p[2] * 1.1], nn]);
  return g.geometry();
}
// a giant runner (Huss Valley): mid-stride, arms pumping, headband, puffed cheeks, an open mouth, sweat flying.
// Runs toward +z. v 0 = pink tank top, v 1 = cyan. Below 1.45 m only the shins + shoes, inside r 0.33.
function husser(v) {
  const g = makeBuilder(1024);
  const F = ST.figure;
  const skin = O(F, v ? '#c98a5e' : '#e8b088');
  const shirt = O(F, v ? '#2ad8ff' : '#ff3d9a');
  const shorts = O(F, '#1c1e52');
  const shoe = O(F, '#f4f4f8');
  // legs: hips 2.3 m up; the front foot planted under the body, the back one kicked up behind
  limb(g, [0.14, 2.3, 0], [0.13, 1.6, 0.25], 0.12, 0.09, skin);
  limb(g, [0.13, 1.6, 0.25], [0.12, 0.12, 0.0], 0.09, 0.07, skin);
  limb(g, [-0.14, 2.3, 0], [-0.14, 1.75, -0.5], 0.12, 0.09, skin);
  limb(g, [-0.14, 1.75, -0.5], [-0.13, 1.72, -1.2], 0.09, 0.07, skin);
  boxP(g, 0.12, 0, 0.05, 0.1, 0.18, 0.16, shoe);
  boxP(g, -0.13, 1.6, -1.3, 0.1, 0.2, 1.8, shoe, 0);
  // shorts + tank top (leaning into the run), number bib
  boxP(g, 0, 2.05, 0, 0.34, 0.24, 2.5, shorts);
  const torso = new CylinderGeometry(0.34, 0.3, 1.05, 10);
  torso.rotateX(0.18);
  g.addGeometry(torso, shirt, (p, n) => [[p[0], 3.05 + p[1], 0.08 + p[2]], n]);
  g.addGeometry(new CircleGeometry(0.15, 4), O(F, '#ffffff'), (p, n) => [[p[0] * 1.2, 3.0 + p[1], 0.42], n]);
  // arms: one forward + up, one back (elbows bent)
  limb(g, [0.38, 3.45, 0.1], [0.5, 2.95, 0.45], 0.09, 0.08, skin);
  limb(g, [0.5, 2.95, 0.45], [0.4, 3.35, 0.8], 0.08, 0.07, skin);
  limb(g, [-0.38, 3.45, 0.1], [-0.5, 2.9, -0.35], 0.09, 0.08, skin);
  limb(g, [-0.5, 2.9, -0.35], [-0.45, 2.6, -0.05], 0.08, 0.07, skin);
  // head: headband, hair, squinting eyes, puffed cheeks, an open "huss" mouth
  const head = new IcosahedronGeometry(0.36, 1);
  g.addGeometry(head, skin, (p, n) => [[p[0], 4.0 + p[1], 0.18 + p[2]], n]);
  const band = new CylinderGeometry(0.37, 0.37, 0.1, 12, 1, true);
  g.addGeometry(band, O(F, '#ff2a3a'), (p, n) => [[p[0], 4.15 + p[1], 0.18 + p[2]], n]);
  const hair = new IcosahedronGeometry(0.33, 0);
  g.addGeometry(hair, O(F, '#2a1a10'), (p, n) => [[p[0], 4.25 + p[1] * 0.6, 0.12 + p[2]], n]);
  for (const sx of [-1, 1]) {
    const cheek = new IcosahedronGeometry(0.13, 0);
    g.addGeometry(cheek, O(F, '#f08a6a'), (p, n) => [[sx * 0.21 + p[0], 3.9 + p[1], 0.42 + p[2]], n]);
    boxP(g, sx * 0.13, 4.05, 0.53, 0.09, 0.02, 4.08, O(F, '#1a0c06'), sx * 0.3);
  }
  g.addGeometry(new CircleGeometry(0.1, 8), O(F, '#3a0a08'), (p, n) => [[p[0], 3.82 + p[1] * 1.3, 0.545], n]);
  // sweat drops flying off the back of the head
  for (const [x, y, z, r] of [[0.35, 4.45, -0.25, 0.07], [-0.4, 4.3, -0.4, 0.06], [0.1, 4.6, -0.5, 0.05]]) {
    const drop = new OctahedronGeometry(r, 0);
    g.addGeometry(drop, O(ST.neon, '#9fe8ff', { em: 0.8 }), (p, n) => [[x + p[0], y + p[1] * 1.5, z + p[2]], n]);
  }
  return g.geometry();
}
// a spooky dead tree (Pumpkin Hollow): a crooked trunk, bare twisted branches, glowing eyes in a hollow, and
// things hanging off the branches (v 0: two jack-o'-lanterns, v 1: a ghost + a lantern). Faces the road (+z).
// Below 1.45 m only the trunk (r ≤ 0.22, inside the hitbox); everything hanging stays above 1.6 m.
function spookyTree(v) {
  const g = makeBuilder(1024);
  const F = ST.figure;
  const bark = O(F, '#3a2e2a');
  const twig = O(F, '#2a201e');
  const t = [[0, 0, 0], [0.06, 1.3, 0], [-0.12, 2.3, 0.05], [0.08, 3.4, -0.06], [-0.05, 4.2, 0]];
  const tr = [0.22, 0.18, 0.14, 0.1, 0.05];
  for (let i = 0; i < t.length - 1; i++) limb(g, t[i], t[i + 1], tr[i], tr[i + 1], bark, 7);
  // roots flaring into the ground (low + inside the hitbox)
  for (let k = 0; k < 4; k++) {
    const a = k * 1.57 + 0.4;
    limb(g, [Math.sin(a) * 0.08, 0.35, Math.cos(a) * 0.08], [Math.sin(a) * 0.3, 0.0, Math.cos(a) * 0.3], 0.09, 0.03, twig, 5);
  }
  // branches: [start on the trunk, elbow, tip]; tips hook up / droop like claws
  const flip = v ? -1 : 1;
  const br = [
    [[-0.1, 2.2, 0.04], [flip * 0.9, 2.7, 0.3], [flip * 1.55, 3.3, 0.5]],
    [[0.0, 2.6, 0.0], [-flip * 0.85, 3.0, -0.2], [-flip * 1.45, 2.9, -0.55]],
    [[0.05, 3.2, -0.05], [flip * 0.6, 3.8, -0.5], [flip * 0.8, 4.5, -0.9]],
    [[0.04, 3.4, -0.06], [-flip * 0.5, 4.0, 0.4], [-flip * 0.95, 4.6, 0.55]],
  ];
  for (const [a, b, c] of br) {
    limb(g, a, b, 0.09, 0.06, bark, 6);
    limb(g, b, c, 0.06, 0.025, twig, 5);
    // a couple of twigs off each elbow
    limb(g, b, [b[0] * 1.2, b[1] + 0.55, b[2] + 0.35], 0.03, 0.01, twig, 4);
    limb(g, [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2, (b[2] + c[2]) / 2], [c[0] * 0.9, c[1] - 0.35, c[2] * 1.3 + 0.2], 0.025, 0.01, twig, 4);
  }
  // a hollow with two glowing eyes peeking out
  g.addGeometry(new CircleGeometry(0.11, 10), O(F, '#0a0606'), (p, n) => [[p[0] - 0.06, 1.95 + p[1] * 1.4, 0.18], n]);
  for (const sx of [-1, 1]) g.addGeometry(new CircleGeometry(0.022, 6), O(ST.neon, '#fff23a', { em: 3 }), (p, n) => [[-0.06 + sx * 0.04 + p[0], 1.97 + p[1], 0.19], n]);
  // hanging things: a rope from a branch, then a jack-o'-lantern (or a ghost)
  const lantern = (x, y, z) => {
    limb(g, [x, y, z], [x, y - 0.45, z], 0.012, 0.012, twig, 4);
    const body = new IcosahedronGeometry(0.24, 1);
    g.addGeometry(body, O(F, '#e06a14'), (p, n) => [[x + p[0] * (1 + 0.06 * Math.cos(Math.atan2(p[0], p[2]) * 8)), y - 0.66 + p[1] * 0.8, z + p[2]], n]);
    limb(g, [x, y - 0.47, z], [x + 0.02, y - 0.4, z], 0.035, 0.03, O(F, '#4a3a18'), 5);
    const glow = O(ST.neon, '#ff8a1a', { em: 2.6 });
    for (const sx of [-1, 1]) g.addGeometry(new CircleGeometry(0.06, 3), glow, (p, n) => [[x + sx * 0.08 + p[0], y - 0.6 + p[1], z + 0.235], n]);
    g.addGeometry(new CircleGeometry(0.1, 6), glow, (p, n) => [[x + p[0], y - 0.74 + p[1] * 0.35, z + 0.225], n]);
  };
  const ghost = (x, y, z) => {
    limb(g, [x, y, z], [x, y - 0.3, z], 0.012, 0.012, twig, 4);
    const sheet = new ConeGeometry(0.34, 0.75, 10, 1, true);
    const white = O(ST.neon, '#e4ecff', { em: 0.35 });
    g.addGeometry(sheet, white, (p, n) => [[x + p[0], y - 0.78 + p[1], z + p[2]], n]);
    g.addGeometry(new IcosahedronGeometry(0.22, 1), white, (p, n) => [[x + p[0], y - 0.48 + p[1], z + p[2]], n]);
    for (const sx of [-1, 1]) g.addGeometry(new CircleGeometry(0.045, 8), O(F, '#101014'), (p, n) => [[x + sx * 0.08 + p[0], y - 0.47 + p[1] * 1.3, z + 0.215], n]);
    g.addGeometry(new CircleGeometry(0.05, 8), O(F, '#101014'), (p, n) => [[x + p[0], y - 0.6 + p[1] * 1.4, z + 0.2], n]);
  };
  lantern(flip * 1.2, 3.0, 0.42);
  if (v) ghost(flip * 1.2, 2.75, -0.42);
  else lantern(-flip * 1.15, 2.95, -0.4);
  return g.geometry();
}
function models() {
  const M = {};
  const pole = O(ST.metal, '#3a3c48');
  // street lamp: pole, arm over the road, a glowing head
  let g = makeBuilder(256);
  boxP(g, 0, 0, 0, 0.16, 0.16, 0.5, pole);
  boxP(g, 0, 0.5, 0, 0.09, 0.09, 7.9, pole);
  boxP(g, 0, 7.75, 1.2, 0.06, 1.25, 7.85, pole);
  boxP(g, 0, 7.55, 2.25, 0.22, 0.45, 7.78, O(ST.metal, '#2a2a32'));
  g.quad([-0.2, 7.54, 2.65], [0.2, 7.54, 2.65], [0.2, 7.54, 1.85], [-0.2, 7.54, 1.85], O(ST.neon, '#f4f2ff', { em: 9 }));
  M.lamp = g.geometry();
  // park lantern
  g = makeBuilder(128);
  boxP(g, 0, 0, 0, 0.08, 0.08, 3.0, O(ST.metal, '#2a2a30'));
  boxP(g, 0, 3.0, 0, 0.2, 0.2, 3.55, O(ST.neon, '#ffb070', { em: 5 }));
  boxP(g, 0, 3.55, 0, 0.26, 0.26, 3.65, O(ST.metal, '#2a2a30'));
  M.lantern = g.geometry();
  // flood light tower
  g = makeBuilder(128);
  boxP(g, 0, 0, 0, 0.3, 0.3, 14, pole);
  boxP(g, 0, 14, 0.3, 1.3, 0.25, 15.2, O(ST.metal, '#2a2a32'));
  g.quad([-1.2, 14.0, 0.58], [1.2, 14.0, 0.58], [1.2, 15.1, 0.58], [-1.2, 15.1, 0.58], O(ST.neon, '#eef4ff', { em: 8 }));
  M.flood = g.geometry();
  // traffic signal: pole + arm + light box
  g = makeBuilder(256);
  boxP(g, 0, 0, 0, 0.12, 0.12, 6, pole);
  boxP(g, 0, 5.6, 2.2, 0.07, 2.2, 5.75, pole);
  boxP(g, 0, 4.6, 3.8, 0.22, 0.2, 5.6, O(ST.metal, '#18181e'));
  for (const [y, c, e] of [[5.35, '#ff2a2a', 0.6], [5.1, '#ffb020', 0.4], [4.85, '#20ff80', 5]]) g.quad([-0.12, y - 0.1, 4.01], [0.12, y - 0.1, 4.01], [0.12, y + 0.1, 4.01], [-0.12, y + 0.1, 4.01], O(ST.neon, c, { em: e }));
  boxP(g, 0, 2.2, 0.13, 0.15, 0.04, 2.8, O(ST.metal, '#18181e'));
  M.signal = g.geometry();
  // street name sign
  g = makeBuilder(128);
  boxP(g, 0, 0, 0, 0.05, 0.05, 2.9, pole);
  boxP(g, 0.45, 2.55, 0, 0.45, 0.02, 2.8, O(ST.plain, '#1f6a4a'));
  boxP(g, 0, 2.9, 0.45, 0.02, 0.45, 3.15, O(ST.plain, '#1f6a4a'));
  M.sign = g.geometry();
  // bin
  g = makeBuilder(64);
  boxP(g, 0, 0, 0, 0.28, 0.28, 0.9, O(ST.metal, '#3a4a46'));
  boxP(g, 0, 0.9, 0, 0.31, 0.31, 0.98, O(ST.metal, '#22282a'));
  M.bin = g.geometry();
  // bench
  g = makeBuilder(64);
  boxP(g, -0.75, 0, 0, 0.05, 0.22, 0.45, pole);
  boxP(g, 0.75, 0, 0, 0.05, 0.22, 0.45, pole);
  boxP(g, 0, 0.42, 0, 0.9, 0.24, 0.5, O(ST.plain, '#6a4a36'));
  boxP(g, 0, 0.5, -0.24, 0.9, 0.04, 0.95, O(ST.plain, '#6a4a36'));
  M.bench = g.geometry();
  // hydrant
  g = makeBuilder(64);
  boxP(g, 0, 0, 0, 0.14, 0.14, 0.7, O(ST.metal, '#c02a2a'));
  boxP(g, 0, 0.7, 0, 0.1, 0.1, 0.82, O(ST.metal, '#a02020'));
  boxP(g, 0, 0.42, 0, 0.22, 0.05, 0.5, O(ST.metal, '#c02a2a'));
  M.hydrant = g.geometry();
  // vending machine (front glows; tinted per instance)
  g = makeBuilder(64);
  boxP(g, 0, 0, 0, 0.5, 0.38, 1.9, O(ST.metal, '#dadae6'));
  g.quad([-0.42, 0.25, 0.385], [0.42, 0.25, 0.385], [0.42, 1.8, 0.385], [-0.42, 1.8, 0.385], O(ST.neon, '#ffffff', { em: 2.2 }));
  M.vend = g.geometry();
  // traffic cone
  const cone = new ConeGeometry(0.26, 0.72, 10, 1, true);
  cone.translate(0, 0.4, 0);
  g = makeBuilder(128);
  g.addGeometry(cone, null, null, (i, p) => O(p[1] > 0.38 && p[1] < 0.52 ? ST.neon : ST.plain, p[1] > 0.38 && p[1] < 0.52 ? '#ffffff' : '#ff6a1a', { em: 0.6 }));
  boxP(g, 0, 0, 0, 0.32, 0.32, 0.05, O(ST.plain, '#d04a10'));
  M.cone = g.geometry();
  // trees: trunk + puffy crown (variant 0 green-teal, 1 blossom pink)
  for (const v of [0, 1]) {
    g = makeBuilder(512);
    boxP(g, 0, 0, 0, 0.13, 0.13, 3.0, O(ST.plain, '#3a2a24'));
    g.quad([-0.7, 0.02, 0.7], [0.7, 0.02, 0.7], [0.7, 0.02, -0.7], [-0.7, 0.02, -0.7], O(ST.metal, '#1a1a1e'));
    const blobs = v ? [[0, 4.2, 0, 2.2], [1.1, 3.8, 0.4, 1.5], [-1, 3.9, -0.5, 1.6], [0.3, 5.2, -0.3, 1.4]] : [[0, 4.5, 0, 2.0], [0.8, 3.9, 0.6, 1.4], [-0.9, 4.1, -0.4, 1.5], [0, 5.6, 0, 1.3]];
    const leaf = v ? '#ff7ab8' : '#2e7a5a';
    for (const [bx, by, bz, br] of blobs) {
      const ico = new IcosahedronGeometry(br, 1);
      g.addGeometry(ico, O(ST.leaf, leaf), (p, n) => {
        const k = 1 + Math.sin(p[0] * 3.1 + p[1] * 2.3) * 0.12;
        return [[bx + p[0] * k, by + p[1] * k * 0.85, bz + p[2] * k], n];
      });
    }
    M['tree' + v] = g.geometry();
  }
  // Tung Tung Town: every tree is a Tung Tung Tung Sahur — a big wooden log with a face, stick arms + legs
  // and a bat (variant 0 bat in the right hand, 1 in the left + a surprised face). Below car height (≤ 1.45 m
  // local, the smallest scale) everything stays inside the tree's hitbox (r 0.33 local), like the trunk did.
  for (const v of [0, 1]) M['tung' + v] = tungFigure(v);
  // Christmas Town: every tree is a decorated Christmas tree (same hitbox rule: only the trunk below 1.45 m)
  for (const v of [0, 1]) M['xmas' + v] = xmasTree(v);
  // Huss Valley: every tree is a giant runner mid-stride, panting "huss huss huss" (only shins + shoes below 1.45 m)
  for (const v of [0, 1]) M['huss' + v] = husser(v);
  // Pumpkin Hollow: every tree is a dead, twisted tree with jack-o'-lanterns / a ghost hanging off it (trunk only below 1.45 m)
  for (const v of [0, 1]) M['hall' + v] = spookyTree(v);
  // parked car: body, cabin, glass, lights, wheels (tinted per instance)
  g = makeBuilder(512);
  boxP(g, 0, 0.28, 0, 0.92, 2.2, 0.92, O(ST.metal, '#ffffff'));
  boxP(g, 0, 0.92, -0.2, 0.8, 1.15, 1.42, O(ST.metal, '#ffffff'));
  for (const [a, b, c, d] of [
    [[-0.79, 0.95, 0.96], [0.79, 0.95, 0.96], [0.72, 1.4, 0.75], [-0.72, 1.4, 0.75]],
    [[0.79, 0.95, -1.36], [-0.79, 0.95, -1.36], [-0.72, 1.4, -1.15], [0.72, 1.4, -1.15]],
  ])
    g.quad(a, b, c, d, O(ST.plain, '#0a0c14'));
  g.quad([0.81, 0.98, -1.25], [0.81, 0.98, 0.85], [0.81, 1.35, 0.75], [0.81, 1.35, -1.15], O(ST.plain, '#0a0c14'));
  g.quad([-0.81, 0.98, 0.85], [-0.81, 0.98, -1.25], [-0.81, 1.35, -1.15], [-0.81, 1.35, 0.75], O(ST.plain, '#0a0c14'));
  g.quad([0.85, 0.65, -2.21], [-0.85, 0.65, -2.21], [-0.85, 0.78, -2.21], [0.85, 0.78, -2.21], O(ST.neon, '#ff2030', { em: 0.6 }));
  for (const [x, z] of [[-0.85, 1.4], [0.85, 1.4], [-0.85, -1.4], [0.85, -1.4]]) {
    const w = new CylinderGeometry(0.33, 0.33, 0.24, 8); // (8 sides: parked cars come by the hundred)
    w.rotateZ(Math.PI / 2);
    g.addGeometry(w, O(ST.plain, '#0c0c10'), (p, n) => [[p[0] + x, p[1] + 0.33, p[2] + z], n]);
  }
  M.parked = g.geometry();
  return M;
}

const RANGE = { lamp: 420, lantern: 260, flood: 600, signal: 360, sign: 200, bin: 200, bench: 200, hydrant: 160, vend: 260, cone: 300, tree0: 380, tree1: 380, parked: 260 };
const CAP = { lamp: 1400, lantern: 700, flood: 8, signal: 600, sign: 300, bin: 300, bench: 260, hydrant: 160, vend: 220, cone: 120, tree0: 1200, tree1: 1200, parked: 1800 };
const CARS = ['#c8ccd8', '#1a1c24', '#8a1c24', '#2a4a8a', '#e0e0e6', '#4a4a52', '#c8a040', '#2a6a5a', '#6a2a8a', '#d06a20'];
const VEND = ['#22e5ff', '#ff3d9a', '#a35bff', '#ffd23f', '#3dff9a', '#ff8a2b'];

export function createProps(track, simProps, U) {
  const geos = models();
  const meshes = {};
  const group = [];
  const mat = worldMaterial(U); // ONE material (+ instanceColor everywhere: white = no tint)
  for (const kind of Object.keys(CAP)) {
    const m = new InstancedMesh(geos[kind], mat, CAP[kind]);
    m.count = 0;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    const ap = new InstancedBufferAttribute(new Float32Array(CAP[kind] * 4), 4);
    ap.setUsage(DynamicDrawUsage);
    m.geometry.setAttribute('aProp', ap);
    m.instanceColor = new InstancedBufferAttribute(new Float32Array(CAP[kind] * 3).fill(1), 3);
    m.instanceColor.setUsage(DynamicDrawUsage);
    meshes[kind] = m;
    group.push(m);
  }

  // ---- what can be shown: live props (from the sim) + static solids (trees, parked cars) ----
  const items = []; // { kind, ref (sim prop) | null, x, z, rot, s, color }
  const kindOf = (p) => (p.kind === 'lamp' ? (p.src.style === 'lantern' ? 'lantern' : p.src.style === 'flood' ? 'flood' : 'lamp') : p.kind);
  for (const p of simProps.items) items.push({ kind: kindOf(p), ref: p, x: p.x0, z: p.z0 });
  for (const s of track.shapes) {
    if (s.kind === 'tree') items.push({ kind: 'tree' + (s.variant || 0), x: s.x, z: s.z, rot: (s.x * 7.3 + s.z) % 6.28, s: s.s || 1, color: s.tint ? new Color().setRGB(...s.tint) : null });
    else if (s.kind === 'parked') items.push({ kind: 'parked', x: s.x, z: s.z, rot: s.flip ? Math.PI : 0, color: new Color(CARS[s.seed % CARS.length]) });
  }
  // grid for picking (64 m cells)
  const GC = 64;
  const grid = new Map();
  for (const it of items) {
    const k = Math.floor(it.x / GC) * 1000 + Math.floor(it.z / GC);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(it);
  }

  const m4 = new Matrix4();
  const q = new Quaternion();
  const qy = new Quaternion();
  const ax = new Vector3();
  const up = new Vector3(0, 1, 0);
  const pos = new Vector3();
  const scl = new Vector3(1, 1, 1);
  const tmpC = new Color();
  const slot = new Map(); // sim prop → [mesh, index]
  let theme = ''; // a themed town's trees: '' | 'tung' | 'huss' | 'xmas' | 'hall' (setTheme)
  let tung = false; // (Tung Tung Tung Sahurs face the road)
  // a Tung Tung Tung Sahur faces the road (down off the kerb) or else the most open way, give or take a little
  function faceOf(it) {
    if (it.face != null) return it.face;
    let best = 0;
    let bestD = -1;
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      let d = 1;
      while (d <= 12 && !blocked(track, it.x + Math.sin(a) * d, it.z + Math.cos(a) * d, 0.3)) d++;
      if (heightAt(track, it.x + Math.sin(a) * 3, it.z + Math.cos(a) * 3) < heightAt(track, it.x, it.z) - 0.05) d += 20; // (down off the kerb = the road)
      if (d > bestD) (bestD = d), (best = a);
    }
    return (it.face = best + Math.sin(it.x * 3.7 + it.z * 1.3) * 0.35);
  }
  function pose(it, mesh, i) {
    const p = it.ref;
    let x = it.x;
    let z = it.z;
    let rot = it.rot || 0;
    if (tung && !p && it.kind.startsWith('tree')) rot = faceOf(it) + (theme === 'huss' ? (it.x * 3.1 + it.z > 0 ? 1 : -1) * Math.PI / 2 : 0); // (runners jog along the pavement)
    let tilt = 0;
    let lit = 1;
    if (p) {
      x = p.x;
      z = p.z;
      rot = p.ang;
      if (p.down) {
        const isCone = p.kind === 'cone' || p.kind === 'bin' || p.kind === 'barrel';
        tilt = isCone ? Math.PI / 2 : p.fall * (Math.PI / 2 - 0.08);
        lit = p.fall > 0.15 ? 0 : 1;
        ax.set(p.fz || 0, 0, -(p.fx || 1)).normalize();
      }
    }
    const y = heightAt(track, x, z) + (p && p.down && (p.kind === 'cone' || p.kind === 'bin') ? 0.26 : 0);
    qy.setFromAxisAngle(up, rot);
    if (tilt) {
      q.setFromAxisAngle(ax, tilt);
      q.multiply(qy);
    } else q.copy(qy);
    pos.set(x, y, z);
    const s = it.s || 1;
    scl.set(s, s, s);
    m4.compose(pos, q, scl);
    mesh.setMatrixAt(i, m4);
    const ap = mesh.geometry.attributes.aProp;
    ap.array[i * 4] = lit;
    ap.array[i * 4 + 1] = ((it.x * 13.1 + it.z * 7.7) % 1 + 1) % 1;
    if (mesh.instanceColor) {
      if (it.color && !(theme && it.kind.startsWith('tree'))) tmpC.copy(it.color);
      else if (it.kind === 'vend') tmpC.set(VEND[(p?.src.hue || 0) % 6]);
      else tmpC.setRGB(1, 1, 1);
      mesh.setColorAt(i, tmpC);
    }
  }

  let lastX = 1e9;
  let lastZ = 1e9;
  let timer = 0;
  let lastVersion = -1;
  function refresh(cx, cz) {
    for (const m of group) m.count = 0;
    slot.clear();
    const maxR = 600;
    const i0 = Math.floor((cx - maxR) / GC);
    const i1 = Math.floor((cx + maxR) / GC);
    const j0 = Math.floor((cz - maxR) / GC);
    const j1 = Math.floor((cz + maxR) / GC);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const list = grid.get(i * 1000 + j);
        if (!list) continue;
        for (const it of list) {
          const x = it.ref ? it.ref.x : it.x;
          const z = it.ref ? it.ref.z : it.z;
          const d = Math.hypot(x - cx, z - cz);
          if (d > RANGE[it.kind]) continue;
          const m = meshes[it.kind];
          if (m.count >= CAP[it.kind]) continue;
          const k = m.count++;
          pose(it, m, k);
          if (it.ref) slot.set(it.ref, [m, k, it]);
        }
      }
    // knocked props far from home
    for (const p of simProps.awake) {
      if (slot.has(p)) continue;
      const it = items[p.idx];
      const m = meshes[it.kind];
      if (m.count >= CAP[it.kind]) continue;
      const k = m.count++;
      pose(it, m, k);
      slot.set(p, [m, k, it]);
    }
    for (const m of group) {
      m.instanceMatrix.needsUpdate = true;
      m.geometry.attributes.aProp.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
  function update(cam, dt) {
    timer -= dt;
    if (timer <= 0 || Math.hypot(cam.x - lastX, cam.z - lastZ) > 25) {
      timer = 0.35;
      lastX = cam.x;
      lastZ = cam.z;
      refresh(cam.x, cam.z);
      lastVersion = simProps.version;
      return;
    }
    if (simProps.version !== lastVersion) {
      lastVersion = simProps.version;
      const touched = new Set();
      for (const p of simProps.awake) {
        let s = slot.get(p);
        if (!s) {
          const it = items[p.idx];
          const m = meshes[it.kind];
          if (m.count >= CAP[it.kind]) continue;
          s = [m, m.count++, it];
          slot.set(p, s);
        }
        pose(s[2], s[0], s[1]);
        touched.add(s[0]);
      }
      // props tidied back home: re-pose everything once
      for (const [p, s] of slot) if (!p.down && p.hitT < 0 && s[2].ref && (p.x !== s[2].ref.x0 || p.z !== s[2].ref.z0)) pose(s[2], s[0], s[1]);
      for (const m of touched) {
        m.instanceMatrix.needsUpdate = true;
        m.geometry.attributes.aProp.needsUpdate = true;
      }
    }
  }
  function force() {
    timer = 0;
  }
  // Tung Tung Town: the trees turn into Tung Tung Tung Sahurs (same instances, hitboxes + shadows; untinted)
  // (Christmas Town: they turn into decorated Christmas trees instead)
  for (const v of [0, 1]) for (const th of ['tung', 'xmas', 'huss', 'hall']) geos[th + v].setAttribute('aProp', meshes['tree' + v].geometry.attributes.aProp);
  function setTheme(th = '') {
    th ||= '';
    if (theme === th) return;
    theme = th;
    tung = th === 'tung' || th === 'huss' || th === 'hall';
    for (const v of [0, 1]) meshes['tree' + v].geometry = geos[(th || 'tree') + v];
    force();
  }
  return { meshes: group, byKind: meshes, update, force, setTheme, get theme() { return theme; } };
}

// ---------- far-away lamp heads: soft glowing dots (one draw call) ----------
export function createLampGlow(heads, U) {
  const n = heads.length / 6;
  const g = new BufferGeometry();
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos.set(heads.slice(i * 6, i * 6 + 3), i * 3);
    col.set(heads.slice(i * 6 + 3, i * 6 + 6), i * 3);
  }
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('color', new BufferAttribute(col, 3));
  const m = new ShaderMaterial({
    uniforms: { uFog: U.uFog, uScale: { value: 400 }, uFlash: U.uFlash },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      uniform float uScale;
      varying vec3 vC;
      varying float vF;
      uniform vec2 uFog;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        float d = -mv.z;
        vC = color;
        vF = (1. - smoothstep(uFog.x, uFog.y * 1.05, d)) * smoothstep(8., 40., d);
        gl_PointSize = clamp(uScale * 1.6 / d, 1.5, 48.);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      varying float vF;
      void main(){
        vec2 p = gl_PointCoord - .5;
        float r = length(p) * 2.;
        float a = exp(-r * r * 5.) + exp(-r * 18.) * .8;
        gl_FragColor = vec4(vC * a * vF * 1.6, 1.);
      }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const pts = new Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = 2;
  return pts;
}
