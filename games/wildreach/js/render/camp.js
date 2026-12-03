// =============================================================
//  CAMP — the explorer camp near the Waystone
// =============================================================
//  A canvas tent, log benches, crates, a barrel and a signpost (all
//  sitting INSIDE their collision boxes from core/world.js), plus a
//  crackling campfire: flickering flames (a tiny shader), warm light
//  that dances on everything nearby, and smoke drifting up.
// =============================================================

import {
  BufferGeometry, Float32BufferAttribute, Mesh, Group, Points, Color, Vector3, Matrix4, Euler, Quaternion,
  CylinderGeometry, BoxGeometry, IcosahedronGeometry, TorusGeometry, LatheGeometry, Vector2,
  MeshLambertMaterial, ShaderMaterial, AdditiveBlending, NormalBlending, DoubleSide, CanvasTexture, PointLight,
  SRGBColorSpace,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash2 } from '../core/noise.js';
import { START, SPOTS } from '../core/terrain.js';

const C = (hex) => new Color(hex); // already linear
const PAL = {
  canvas: C('#dccba3'),
  canvasIn: C('#8a7c62'),
  stripe: C('#b5473d'),
  sheet: C('#3e5a3a'),
  pole: C('#6b4a2e'),
  bark: C('#5e4532'),
  barkDark: C('#3e2c1f'),
  wood: C('#c9a27a'),
  plank: C('#a87b4f'),
  beam: C('#714d30'),
  stave: C('#8a5a35'),
  hoop: C('#3b3632'),
  stone: C('#8a8780'),
  soot: C('#2c2926'),
  ash: C('#4a4743'),
  char: C('#231b16'),
};

// paint a geometry one colour (optionally a function of local position), convert to world via the box frame
function prep(geo, color, b, extra) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv) g.deleteAttribute('uv');
  g.computeVertexNormals();
  const P = g.attributes.position;
  const col = new Float32Array(P.count * 3);
  const N = g.attributes.normal;
  const c = new Color();
  for (let i = 0; i < P.count; i++) {
    if (typeof color === 'function') color(P.getX(i), P.getY(i), P.getZ(i), c, i, N.getY(i));
    else c.copy(color).multiplyScalar(0.92 + 0.12 * hash2(i, 3, 9));
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  if (extra) g.applyMatrix4(extra); // colours were worked out in the part's own frame
  if (b) {
    const m = new Matrix4().compose(new Vector3(b.x, b.y, b.z), new Quaternion().setFromEuler(new Euler(0, b.yaw, 0)), new Vector3(1, 1, 1));
    g.applyMatrix4(m);
  }
  return g;
}
const M = (x, y, z, rx = 0, ry = 0, rz = 0) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(1, 1, 1));

// a flat-shaded triangle list from raw points
function tris(list) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(list.flat(), 3));
  return g;
}

// ---------- the tent: an A-frame with the door flaps tied open ----------
function tent(b) {
  const y0 = -b.hy + 0.05; // the ground
  const top = y0 + 1.55; // ridge
  const W = 1.05;
  const Lz = 1.35;
  const parts = [];
  const outside = (x, y, z, c) => {
    c.copy(PAL.canvas);
    if (y < y0 + 0.16) c.copy(PAL.stripe); // a red stripe along the bottom
    c.multiplyScalar(0.92 + 0.08 * Math.sin(z * 9)); // canvas seams
  };
  // roof (outside) — both slopes
  parts.push(prep(tris([
    [-W, y0, Lz], [0, top, Lz], [0, top, -Lz], [-W, y0, Lz], [0, top, -Lz], [-W, y0, -Lz],
    [W, y0, -Lz], [0, top, -Lz], [0, top, Lz], [W, y0, -Lz], [0, top, Lz], [W, y0, Lz],
  ]), outside, b));
  // roof (inside, darker)
  parts.push(prep(tris([
    [-W + 0.01, y0, Lz], [0, top - 0.02, -Lz], [0, top - 0.02, Lz], [-W + 0.01, y0, Lz], [-W + 0.01, y0, -Lz], [0, top - 0.02, -Lz],
    [W - 0.01, y0, -Lz], [0, top - 0.02, Lz], [0, top - 0.02, -Lz], [W - 0.01, y0, -Lz], [W - 0.01, y0, Lz], [0, top - 0.02, Lz],
  ]), PAL.canvasIn, b));
  // back wall (both sides)
  parts.push(prep(tris([[W, y0, -Lz], [-W, y0, -Lz], [0, top, -Lz]]), outside, b));
  parts.push(prep(tris([[-W, y0, -Lz + 0.01], [W, y0, -Lz + 0.01], [0, top, -Lz + 0.01]]), PAL.canvasIn, b));
  // front: two flaps tied back to the sides, a dark doorway between
  for (const s of [-1, 1]) {
    const f = [[s * W, y0, Lz], [s * 0.42, y0, Lz + 0.0], [0, top, Lz]];
    if (s < 0) f.reverse();
    parts.push(prep(tris([f[0], f[1], f[2], [...f[0]], [...f[2]], [...f[1]]]), outside, b));
    // the rolled-up flap: a little roll of canvas
    const roll = new CylinderGeometry(0.06, 0.06, 0.9, 8);
    parts.push(prep(roll, PAL.canvas, b, M(s * 0.5, y0 + 0.75, Lz - 0.05, 0, 0, s * 0.6)));
  }
  // ground sheet + poles
  parts.push(prep(new BoxGeometry(2 * W - 0.1, 0.02, 2 * Lz - 0.05), PAL.sheet, b, M(0, y0 + 0.01, 0)));
  for (const z of [-Lz - 0.012, Lz + 0.012]) parts.push(prep(new CylinderGeometry(0.028, 0.032, top - y0 + 0.04, 6), PAL.pole, b, M(0, (top + y0) / 2 + 0.02, z)));
  parts.push(prep(new CylinderGeometry(0.025, 0.025, 2 * Lz + 0.08, 6), PAL.pole, b, M(0, top + 0.02, 0, Math.PI / 2)));
  return parts;
}

// ---------- a log bench ----------
function bench(b) {
  const r = 0.185;
  const y = -b.hy + 0.05 + r - 0.02;
  const log = new CylinderGeometry(r, r * 1.05, b.hx * 2 - 0.05, 10, 1);
  return [prep(log, (x, yy, z, c, i, ny) => {
    if (Math.abs(ny) > 0.7) c.copy(PAL.wood).multiplyScalar(Math.hypot(x, z) < r * 0.5 ? 0.85 : 1); // cut ends
    else c.copy(PAL.barkDark).lerp(PAL.bark, 0.5 + 0.5 * Math.sin(Math.atan2(z, x) * 7 + yy * 3)).multiplyScalar(0.9 + 0.2 * hash2(i, 1, 4));
  }, b, M(0, y, 0, 0, 0, Math.PI / 2))];
}

// ---------- a wooden crate: plank sides inside a frame of beams ----------
function crate(b) {
  const h = b.hx;
  const t = 0.065;
  const parts = [prep(new BoxGeometry(h * 2 - 0.07, h * 2 - 0.07, h * 2 - 0.07), PAL.plank, b)];
  const e = h - t / 2;
  for (const [ax, ay, az] of [[0, 1, 1], [0, 1, -1], [0, -1, 1], [0, -1, -1]]) {
    void ax;
    parts.push(prep(new BoxGeometry(h * 2, t, t), PAL.beam, b, M(0, ay * e, az * e)));
    parts.push(prep(new BoxGeometry(t, h * 2, t), PAL.beam, b, M(ay * e, 0, az * e)));
    parts.push(prep(new BoxGeometry(t, t, h * 2), PAL.beam, b, M(ay * e, az * e, 0)));
  }
  return parts;
}

// ---------- a barrel ----------
function barrel(b) {
  const H = b.hy * 2 - 0.05;
  const y0 = -b.hy + 0.03;
  const pts = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    pts.push(new Vector2(0.27 + 0.055 * Math.sin(t * Math.PI), y0 + t * H));
  }
  const body = new LatheGeometry(pts, 16);
  const parts = [prep(body, (x, y, z, c) => {
    const a = Math.atan2(z, x);
    c.copy(PAL.stave).multiplyScalar(0.82 + 0.2 * (Math.floor(((a + Math.PI) / (Math.PI * 2)) * 16) % 2));
  }, b)];
  for (const t of [0.12, 0.38, 0.62, 0.88]) {
    const r = 0.27 + 0.055 * Math.sin(t * Math.PI) + 0.004;
    parts.push(prep(new TorusGeometry(r, 0.012, 4, 18), PAL.hoop, b, M(0, y0 + t * H, 0, Math.PI / 2)));
  }
  parts.push(prep(new CylinderGeometry(0.27, 0.27, 0.02, 16), PAL.beam, b, M(0, y0 + H - 0.03, 0)));
  return parts;
}

// ---------- the signpost: a pole with arrow boards pointing at places ----------
const SIGNS = [
  { name: 'The Old Watch', spot: 'watch' },
  { name: 'Mirror Lake', spot: 'lake' },
  { name: 'The Needle', spot: 'needle' },
];
function signTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 384;
  const g = cv.getContext('2d');
  SIGNS.forEach((s, i) => {
    const y = i * 128;
    g.fillStyle = '#b08458';
    g.fillRect(0, y, 512, 128);
    // wood grain
    for (let k = 0; k < 18; k++) {
      g.strokeStyle = `rgba(80, 50, 25, ${0.12 + 0.1 * Math.random()})`;
      g.lineWidth = 1 + Math.random() * 2;
      g.beginPath();
      const yy = y + 8 + Math.random() * 112;
      g.moveTo(0, yy);
      g.bezierCurveTo(170, yy + (Math.random() - 0.5) * 10, 340, yy + (Math.random() - 0.5) * 10, 512, yy);
      g.stroke();
    }
    g.fillStyle = '#3a2414';
    g.font = '700 62px "Trebuchet MS", Verdana, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(s.name, 256, y + 66, 470);
  });
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  return t;
}
function signpost(b) {
  const ground = -b.hy + 0.3;
  const pole = prep(new CylinderGeometry(0.065, 0.075, b.hy * 2, 7), PAL.pole, b);
  // boards (textured) + their arrow tips (plain wood)
  const boards = [];
  const tips = [];
  SIGNS.forEach((s, i) => {
    const t = { x: START.x + SPOTS[s.spot].x, z: START.z + SPOTS[s.spot].z };
    const dx = t.x - b.x;
    const dz = t.z - b.z;
    const ang = Math.atan2(-dz, dx); // board's +x points at the place
    const y = b.y + ground + 2.18 - i * 0.27;
    const m = new Matrix4().compose(new Vector3(b.x, y, b.z), new Quaternion().setFromEuler(new Euler(0, ang, 0)), new Vector3(1, 1, 1));
    const board = new BoxGeometry(0.82, 0.21, 0.035).translate(0.47, 0, 0);
    const uv = board.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setY(k, (2 - i + uv.getY(k)) / 3);
    board.applyMatrix4(m);
    boards.push(board);
    const tip = tris([[0.88, 0.105, 0.017], [0.88, -0.105, 0.017], [1.0, 0, 0.017], [0.88, -0.105, -0.017], [0.88, 0.105, -0.017], [1.0, 0, -0.017],
      [0.88, 0.105, 0.017], [1.0, 0, 0.017], [1.0, 0, -0.017], [0.88, 0.105, 0.017], [1.0, 0, -0.017], [0.88, 0.105, -0.017],
      [0.88, -0.105, 0.017], [1.0, 0, -0.017], [1.0, 0, 0.017], [0.88, -0.105, 0.017], [0.88, -0.105, -0.017], [1.0, 0, -0.017]]);
    tips.push(prep(tip, C('#9c7349'), null, m));
  });
  return { parts: [pole, ...tips], boards: mergeGeometries(boards) };
}

// ---------- the campfire ----------
function fireplace(f) {
  const parts = [];
  const at = (x, y, z, rx = 0, ry = 0, rz = 0) => M(f.x + x, f.y + y, f.z + z, rx, ry, rz);
  // a ring of stones, sooty on the inside
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2;
    const s = 0.11 + 0.05 * hash2(i, 1, 20);
    const g = new IcosahedronGeometry(1, 0).scale(s * 1.2, s * 0.8, s);
    parts.push(prep(g, (x, y, z, c, k) => {
      c.copy(PAL.stone).multiplyScalar(0.8 + 0.3 * hash2(k, i, 21));
      if (x < 0) c.lerp(PAL.soot, 0.55); // inner side (faces the fire)
    }, null, at(Math.cos(a) * 0.62, s * 0.35, Math.sin(a) * 0.62, 0, -a, 0)));
  }
  // ash bed
  parts.push(prep(new CylinderGeometry(0.5, 0.55, 0.04, 14), PAL.ash, null, at(0, 0.01, 0)));
  // logs leaning together like a little tent
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    const g = new CylinderGeometry(0.045, 0.055, 0.72, 6);
    parts.push(prep(g, (x, y, z, c) => c.copy(y > 0.1 ? PAL.char : PAL.bark).lerp(PAL.char, 0.4), null,
      at(Math.cos(a) * 0.2, 0.25, Math.sin(a) * 0.2, 0, -a, 0).multiply(new Matrix4().makeRotationZ(0.62))));
  }
  return parts;
}

// flames: crossed quads shaped into tongues of fire by a tiny shader
function flames(f, u) {
  const pos = [];
  const uv = [];
  const seed = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI;
    const r = i < 3 ? 0.05 : 0.18;
    const ox = Math.cos(i * 2.1) * r;
    const oz = Math.sin(i * 2.1) * r;
    const w = i < 3 ? 0.32 : 0.22;
    const h = i < 3 ? 0.95 : 0.6;
    for (const rot of [a, a + Math.PI / 2]) {
      const cx = Math.cos(rot) * w;
      const cz = Math.sin(rot) * w;
      const q = [[-cx, 0, -cz, 0, 0], [cx, 0, cz, 1, 0], [cx, h, cz, 1, 1], [-cx, h, -cz, 0, 1]];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        pos.push(f.x + ox + q[k][0], f.y + 0.06 + q[k][1], f.z + oz + q[k][2]);
        uv.push(q[k][3], q[k][4]);
        seed.push(i);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('aSeed', new Float32BufferAttribute(seed, 1));
  const m = new ShaderMaterial({
    uniforms: { time: u.time, base: { value: new Vector3(f.x, f.y, f.z) } },
    vertexShader: `
      attribute float aSeed;
      uniform float time;
      uniform vec3 base;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vUv = uv;
        vSeed = aSeed;
        vec3 p = position;
        float h = p.y - base.y;
        float flick = 0.8 + 0.22 * sin(time * 9.0 + aSeed * 7.0) + 0.12 * sin(time * 23.0 + aSeed * 3.0);
        p.y = base.y + h * flick;
        p.x += sin(time * 5.0 + aSeed * 2.0) * 0.06 * h;
        p.z += cos(time * 4.3 + aSeed) * 0.05 * h;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float time;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        float v = vUv.y;
        float d = abs(vUv.x - 0.5) * 2.0;
        // a tongue of flame: wide at the bottom, licking up to a point
        float wob = 0.12 * sin(v * 9.0 - time * 12.0 + vSeed * 4.0);
        float width = (1.0 - v) * smoothstep(0.0, 0.18, v) * 1.05 + wob * (1.0 - v);
        float a = smoothstep(width, width * 0.35, d) * smoothstep(1.0, 0.55, v);
        vec3 hot = vec3(1.0, 0.85, 0.45);
        vec3 warm = vec3(1.0, 0.42, 0.08);
        vec3 col = mix(hot, warm, smoothstep(0.1, 0.75, v + d * 0.5));
        gl_FragColor = vec4(col * a * 1.6, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.name = 'flames';
  return mesh;
}

// a warm glow on the ground around the fire
function glow(f, u) {
  const g = new BufferGeometry();
  const R = 2.4;
  const pos = [];
  const uv = [];
  const q = [[-R, -R], [R, -R], [R, R], [-R, R]];
  for (const k of [0, 2, 1, 0, 3, 2]) {
    pos.push(f.x + q[k][0], f.y + 0.06, f.z + q[k][1]);
    uv.push(q[k][0] / R, q[k][1] / R);
  }
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  const m = new ShaderMaterial({
    uniforms: { time: u.time },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform float time;
      varying vec2 vUv;
      void main() {
        float r = length(vUv);
        float k = (1.0 - smoothstep(0.0, 1.0, r)) * (0.85 + 0.15 * sin(time * 11.0) * sin(time * 7.3));
        gl_FragColor = vec4(vec3(1.0, 0.45, 0.12) * k * k * 0.35, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const mesh = new Mesh(g, m);
  mesh.renderOrder = 1;
  return mesh;
}

// smoke: soft grey puffs rising, growing and fading, drifting with the wind
function smoke(f, u) {
  const N = 28;
  const pos = new Float32Array(N * 3);
  const sd = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = f.x;
    pos[i * 3 + 1] = f.y;
    pos[i * 3 + 2] = f.z;
    sd[i] = i / N;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new Float32BufferAttribute(sd, 1));
  const m = new ShaderMaterial({
    uniforms: { time: u.time, scale: u.pointScale },
    vertexShader: `
      attribute float aSeed;
      uniform float time;
      uniform float scale;
      varying float vA;
      void main() {
        float life = fract(time * 0.11 + aSeed);
        vec3 p = position;
        p.y += 0.7 + life * 7.5;
        p.x += sin(aSeed * 40.0) * 0.25 * life + life * life * 2.6;
        p.z += cos(aSeed * 31.0) * 0.25 * life + life * life * 1.2;
        vA = smoothstep(0.0, 0.08, life) * (1.0 - life) * 0.32;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (0.5 + life * 2.6) * scale / -mv.z;
      }`,
    fragmentShader: `
      varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = (1.0 - smoothstep(0.2, 1.0, r)) * vA;
        gl_FragColor = vec4(vec3(0.72, 0.72, 0.74), a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
  });
  const pts = new Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = 2;
  return pts;
}

export function buildCamp(world) {
  const group = new Group();
  group.name = 'camp';
  const u = { time: { value: 0 }, pointScale: { value: 600 } };
  const parts = [];
  let signBoards = null;
  for (const b of world.boxes) {
    if (b.kind === 'tent') parts.push(...tent(b));
    else if (b.kind === 'bench') parts.push(...bench(b));
    else if (b.kind === 'crate') parts.push(...crate(b));
    else if (b.kind === 'barrel') parts.push(...barrel(b));
    else if (b.kind === 'sign') {
      const s = signpost(b);
      parts.push(...s.parts);
      signBoards = s.boards;
    }
  }
  const f = world.camp.fire;
  parts.push(...fireplace(f));
  const mat = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  const props = new Mesh(mergeGeometries(parts), mat);
  props.castShadow = true;
  props.receiveShadow = true;
  group.add(props);
  if (signBoards) {
    const boards = new Mesh(signBoards, new MeshLambertMaterial({ map: signTexture() }));
    boards.castShadow = true;
    group.add(boards);
  }
  group.add(glow(f, u), flames(f, u), smoke(f, u));
  // warm firelight that flickers on the tent, the benches and you
  const light = new PointLight(new Color('#ff9a45'), 7, 11, 2);
  light.position.set(f.x, f.y + 0.7, f.z);
  group.add(light);
  return {
    group,
    fire: f,
    update(time, viewHeight) {
      u.time.value = time;
      u.pointScale.value = viewHeight * 0.9;
      light.intensity = 6 + 1.4 * Math.sin(time * 11.3) * Math.sin(time * 7.1) + 0.6 * Math.sin(time * 23);
    },
  };
}
