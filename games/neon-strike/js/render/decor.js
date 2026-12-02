// =============================================================
//  DECOR — the details that make the Neon District feel alive
// =============================================================
//  • wet-street reflections: soft neon streaks on the ground under
//    every strip and sign that stretch toward your eyes (a shader
//    trick — no real mirror needed)
//  • AC units, pipes, vents and cables on buildings (always above
//    head height or flat against walls, so nothing to walk through)
//  • rooftop antennas with blinking lights, water tanks, dishes
//  • neon crowns along the tops of the tall towers
//  • animated holo billboards, light shafts under signs, steam vents
//  • sky: far skyline, glowing smog, drones, sweeping searchlights
//  Everything is merged or instanced: about a dozen draw calls.
//  Things in `extras` are hidden on Low graphics.
// =============================================================

import {
  BufferGeometry, BufferAttribute, Float32BufferAttribute, Mesh, Points, ShaderMaterial, MeshBasicMaterial,
  BoxGeometry, CylinderGeometry, SphereGeometry, PlaneGeometry, InstancedMesh, Object3D, Color, Matrix4, Vector3,
  Quaternion, Euler, CanvasTexture, SRGBColorSpace, RepeatWrapping, AdditiveBlending, DoubleSide, BackSide, Group,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { K } from '../map.js';

const FOG_DENSITY = 0.0105;

// small deterministic random numbers (same city every time)
let seed = 4242;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const hash = (i, j, k = 0) => ((((i * 73856093) ^ (j * 19349663) ^ (k * 83492791)) >>> 0) % 10007) / 10007;

// ---------------------------------------------------------------
//  Soft round dots (lights) — blink and/or circle around (drones)
// ---------------------------------------------------------------
function lightsMaterial() {
  return new ShaderMaterial({
    uniforms: { time: { value: 0 }, scale: { value: 500 } },
    vertexShader: `
      uniform float time; uniform float scale;
      attribute vec2 orbit; attribute float phase; attribute float blink; attribute vec3 color; attribute float size;
      varying vec3 vColor;
      void main() {
        vec3 p = position;
        float a = time * orbit.y + phase;
        p.x += cos(a) * orbit.x;
        p.z += sin(a) * orbit.x;
        p.y += sin(a * 2.3) * orbit.x * 0.04;
        float on = 1.0;
        if (blink > 0.0) on = 0.12 + 0.88 * smoothstep(0.55, 0.62, fract(time * blink + phase * 0.159));
        vColor = color * on;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(size * scale / -mv.z, 2.0, 18.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = 1.0 - smoothstep(0.0, 0.5, d); // (edges low -> high: the other way round is undefined on some GPUs)
        gl_FragColor = vec4(vColor * a * a * 1.6, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending,
  });
}
function lightsMesh(list) {
  // list: {x, y, z, color, size, blink, phase, orbit: [r, speed]}
  const n = list.length;
  const pos = new Float32Array(n * 3);
  const orbit = new Float32Array(n * 2);
  const phase = new Float32Array(n);
  const blink = new Float32Array(n);
  const color = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const c = new Color();
  list.forEach((L, i) => {
    pos.set([L.x, L.y, L.z], i * 3);
    orbit.set(L.orbit || [0, 0], i * 2);
    phase[i] = L.phase ?? rnd() * 6.28;
    blink[i] = L.blink ?? 0;
    c.set(L.color);
    color.set([c.r, c.g, c.b], i * 3);
    size[i] = L.size ?? 0.5;
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('orbit', new BufferAttribute(orbit, 2));
  g.setAttribute('phase', new BufferAttribute(phase, 1));
  g.setAttribute('blink', new BufferAttribute(blink, 1));
  g.setAttribute('color', new BufferAttribute(color, 3));
  g.setAttribute('size', new BufferAttribute(size, 1));
  const p = new Points(g, lightsMaterial());
  p.frustumCulled = false;
  return p;
}

// ---------------------------------------------------------------
//  Wet-street reflection streaks
// ---------------------------------------------------------------
function streakMaterial() {
  return new ShaderMaterial({
    uniforms: { time: { value: 0 }, strength: { value: 1 } },
    vertexShader: `
      attribute vec3 foot; attribute vec2 corner; attribute vec2 dims; attribute vec3 color;
      varying vec3 vColor; varying vec2 vUv; varying float vFog; varying vec3 vWorld;
      void main() {
        vec2 toCam = cameraPosition.xz - foot.xz;
        float dist = length(toCam);
        vec2 dir = toCam / max(dist, 0.001);
        vec2 side = vec2(-dir.y, dir.x);
        float len = min(dims.y, dist * 0.55);
        vec3 p = foot + vec3(side * corner.x * dims.x + dir * corner.y * len, 0.0).xzy;
        p.y = foot.y + 0.015;
        vUv = corner;
        vColor = color;
        vWorld = p;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float fd = ${FOG_DENSITY} * length(mv.xyz);
        vFog = exp(-fd * fd);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float time; uniform float strength;
      varying vec3 vColor; varying vec2 vUv; varying float vFog; varying vec3 vWorld;
      void main() {
        float across = max(0.0, 1.0 - vUv.x * vUv.x);
        // clamp before pow(): a tiny negative number would give NaN (black boxes once bloom spreads it)
        float along = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.6) * smoothstep(0.0, 0.08, vUv.y + 0.03);
        float ripple = 0.72 + 0.28 * sin(vWorld.x * 6.0 + vWorld.z * 4.0 + time * 1.7) * sin(vWorld.z * 7.0 - time * 1.3);
        gl_FragColor = vec4(vColor * across * along * ripple * vFog * strength, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}

// ---------------------------------------------------------------
//  Textures
// ---------------------------------------------------------------
function tex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}
const softDot = () =>
  tex(64, 64, (x) => {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
  });
const fadeDown = () =>
  tex(8, 64, (x) => {
    const g = x.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 8, 64);
  });
const shaftTex = () =>
  tex(64, 64, (x) => {
    const g = x.createLinearGradient(0, 64, 0, 0);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    // soft left/right edges
    x.globalCompositeOperation = 'destination-in';
    const s = x.createLinearGradient(0, 0, 64, 0);
    s.addColorStop(0, 'rgba(0,0,0,0)');
    s.addColorStop(0.3, 'rgba(0,0,0,1)');
    s.addColorStop(0.7, 'rgba(0,0,0,1)');
    s.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = s;
    x.fillRect(0, 0, 64, 64);
  });
function smogTexture() {
  return tex(512, 64, (x, w, h) => {
    for (let k = 0; k < 70; k++) {
      const cx = rnd() * w;
      const cy = 34 + rnd() * 24;
      const r = 14 + rnd() * 40;
      for (const ox of [-w, 0, w]) {
        const g = x.createRadialGradient(cx + ox, cy, 0, cx + ox, cy, r);
        g.addColorStop(0, `rgba(255,255,255,${0.12 + rnd() * 0.12})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g;
        x.fillRect(cx + ox - r, cy - r, r * 2, r * 2);
      }
    }
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.globalCompositeOperation = 'destination-out';
    x.fillStyle = g;
    x.fillRect(0, 0, w, h * 0.6);
  }, true);
}
function grateTexture() {
  return tex(64, 64, (x) => {
    x.fillStyle = '#1b1c2c';
    x.fillRect(0, 0, 64, 64);
    x.fillStyle = '#05050b';
    for (let k = 0; k < 7; k++) x.fillRect(6, 5 + k * 8, 52, 4);
    x.strokeStyle = '#3a3d5a';
    x.lineWidth = 3;
    x.strokeRect(2, 2, 60, 60);
  });
}
// six original holo ads in one texture (2 x 3)
const ADS = [
  { t: 'NEON COLA', s: 'ICE COLD VOLTAGE', a: '#ff3d9a', b: '#2a0b3a' },
  { t: 'BYTE BURGER', s: 'NOW WITH 2X PIXELS', a: '#ffd23f', b: '#3a1a08' },
  { t: 'SYNTH.FM', s: '99.7 · ALL NIGHT', a: '#22e5ff', b: '#071c33' },
  { t: 'ZERO-G', s: 'SNEAKERS THAT FLOAT', a: '#3dff9a', b: '#08281a' },
  { t: 'HOLO PETS', s: 'NO FUR · ALL FUN', a: '#a35bff', b: '#1d0b3a' },
  { t: 'VOLT ENERGY', s: 'CHARGE UP', a: '#ff8a2b', b: '#331300' },
];
function adsTexture() {
  return tex(1024, 864, (x) => {
    ADS.forEach((ad, n) => {
      const ox = (n % 2) * 512;
      const oy = Math.floor(n / 2) * 288;
      const g = x.createLinearGradient(ox, oy, ox + 512, oy + 288);
      g.addColorStop(0, ad.b);
      g.addColorStop(1, '#05040c');
      x.fillStyle = g;
      x.fillRect(ox, oy, 512, 288);
      // big shape behind the text
      x.globalAlpha = 0.35;
      x.fillStyle = ad.a;
      x.beginPath();
      x.arc(ox + 400, oy + 150, 110, 0, Math.PI * 2);
      x.fill();
      x.globalAlpha = 1;
      x.strokeStyle = ad.a;
      x.lineWidth = 8;
      x.strokeRect(ox + 10, oy + 10, 492, 268);
      x.shadowColor = ad.a;
      x.shadowBlur = 18;
      x.fillStyle = '#ffffff';
      x.font = '900 74px system-ui, sans-serif';
      x.textAlign = 'left';
      x.fillText(ad.t, ox + 36, oy + 150);
      x.shadowBlur = 6;
      x.fillStyle = ad.a;
      x.font = '700 32px system-ui, sans-serif';
      x.fillText(ad.s, ox + 40, oy + 210);
      x.shadowBlur = 0;
    });
  });
}
function adsMaterial(map) {
  return new ShaderMaterial({
    uniforms: { map: { value: map }, time: { value: 0 } },
    vertexShader: `
      attribute vec2 cell; attribute float phase;
      varying vec2 vUv; varying vec2 vCell; varying float vPhase; varying float vFog;
      void main() {
        vUv = uv; vCell = cell; vPhase = phase;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float fd = ${FOG_DENSITY} * 0.6 * length(mv.xyz);
        vFog = exp(-fd * fd);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D map; uniform float time;
      varying vec2 vUv; varying vec2 vCell; varying float vPhase; varying float vFog;
      void main() {
        // every few seconds the billboard flips to the next ad
        float slot = floor(time * 0.18 + vPhase);
        float n = mod(vCell.x + slot, 6.0);
        vec2 c = vec2(mod(n, 2.0), floor(n / 2.0));
        vec2 uv = vec2((c.x + vUv.x) / 2.0, 1.0 - (c.y + 1.0 - vUv.y) / 3.0);
        vec3 col = texture2D(map, uv).rgb;
        float scan = 0.82 + 0.18 * sin(vUv.y * 160.0 - time * 6.0);
        float flick = 0.9 + 0.1 * step(0.97, fract(sin(floor(time * 12.0 + vPhase * 7.0)) * 43758.5));
        float band = 1.0 + 0.5 * (1.0 - smoothstep(0.0, 0.03, abs(fract(vUv.y - time * 0.25) - 0.5)));
        gl_FragColor = vec4(col * scan * flick * band * 1.25 * vFog, 1.0);
      }`,
    side: DoubleSide,
  });
}

// =============================================================
export function buildDecor(map, { scene, extras, sky, lightAt, NEON, towerTop, isTower }) {
  seed = 4242;
  // sky extras follow the camera like the sky; hidden on Low with the other extras
  const skyExtras = new Group();
  sky.add(skyExtras);
  const { W, D } = map;
  const kindAt = (i, j) => (map.inside(i, j) ? map.kind[map.idx(i, j)] : K.TOWER);
  const hAt = (i, j) => map.cellHeight(i, j, i + 0.5, j + 0.5);
  const lights = []; // blinking / moving dots
  const updaters = [];
  const mats = []; // shader materials with a time uniform

  // ---- baked props: geometry parts coloured by the same baked light as the city ----
  const props = [];
  const _m = new Matrix4();
  const _q = new Quaternion();
  const _e = new Euler();
  const _v = new Vector3();
  const _s = new Vector3();
  const lt = [0, 0, 0];
  const alb = new Color();
  function prop(geo, albedo, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, glow = 0) {
    _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(0, ry, 0)), _s.set(sx, sy, sz));
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(_m);
    g.deleteAttribute('uv');
    const p = g.attributes.position;
    const nrm = g.attributes.normal;
    const col = new Float32Array(p.count * 3);
    alb.set(albedo);
    for (let i = 0; i < p.count; i++) {
      if (glow) {
        col.set([alb.r * glow, alb.g * glow, alb.b * glow], i * 3);
        continue;
      }
      lightAt(p.getX(i), p.getY(i), p.getZ(i), nrm.getX(i), nrm.getY(i), nrm.getZ(i), lt);
      col.set([alb.r * lt[0], alb.g * lt[1], alb.b * lt[2]], i * 3);
    }
    g.setAttribute('color', new BufferAttribute(col, 3));
    props.push(g);
  }
  const BOX = new BoxGeometry(1, 1, 1);
  const CYL = new CylinderGeometry(0.5, 0.5, 1, 10);
  const CYL6 = new CylinderGeometry(0.5, 0.5, 1, 6);

  // ---------------------------------------------------------------
  //  Walls of buildings: AC units, pipes, vents (face = cell side)
  // ---------------------------------------------------------------
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const walkFloor = (k) => k !== K.BUILD && k !== K.TOWER;
  const cablesFrom = [];
  for (let j = 0; j < D; j++)
    for (let i = 0; i < W; i++) {
      const k = kindAt(i, j);
      if (k !== K.BUILD && k !== K.WALL) continue;
      const top = hAt(i, j);
      DIRS.forEach(([di, dj], dn) => {
        const nk = kindAt(i + di, j + dj);
        if (!walkFloor(nk)) return;
        const floor = Math.max(hAt(i + di, j + dj), 0);
        const ry = Math.atan2(di, dj); // face the open side
        // wall surface point (middle of this 1 m face)
        const wx = i + 0.5 + di * 0.5;
        const wz = j + 0.5 + dj * 0.5;
        const h = hash(i, j, dn);
        const minY = floor + 2.9; // never at head height
        if (k === K.BUILD && h < 0.13 && top - minY > 1.2) {
          // AC unit with a fan grille and a little drip pipe
          const y = minY + 0.3 + hash(j, i, dn) * Math.min(2.5, top - minY - 1.2);
          prop(BOX, '#7c82a3', wx + di * 0.24, y, wz + dj * 0.24, ry, 0.86, 0.56, 0.46);
          prop(CYL, '#1c1d2e', wx + di * 0.48, y, wz + dj * 0.48, ry, 0.42, 0.42, 0.02);
          prop(BOX, '#35384f', wx + di * 0.24, y - 0.33, wz + dj * 0.24, ry, 0.9, 0.05, 0.5);
          lights.push({ x: wx + di * 0.48 + dj * 0.32, y: y + 0.18, z: wz + dj * 0.48 - di * 0.32, color: '#3dff9a', size: 0.1, blink: 0.4 });
        } else if (h < 0.2) {
          // vertical pipe hugging the wall, with brackets
          const px = wx + di * 0.07;
          const pz = wz + dj * 0.07;
          const len = top - floor;
          prop(CYL6, '#4d5272', px, floor + len / 2, pz, 0, 0.1, len, 0.1);
          for (let b = 1.5; b < len; b += 2.2) prop(BOX, '#2a2d45', px, floor + b, pz, ry, 0.16, 0.05, 0.12);
        } else if (h < 0.3 && top - minY > 0.8) {
          // vent box with slats
          const y = minY + hash(i + 3, j, dn) * Math.min(2, top - minY - 0.8);
          prop(BOX, '#3d4160', wx + di * 0.06, y, wz + dj * 0.06, ry, 0.7, 0.45, 0.12);
          for (let s = 0; s < 4; s++) prop(BOX, '#171826', wx + di * 0.125, y - 0.15 + s * 0.1, wz + dj * 0.125, ry, 0.6, 0.03, 0.02);
        } else if (h < 0.34 && k === K.BUILD) cablesFrom.push([wx, wz, di, dj, top]);
      });
    }

  // ---- power cables across streets (sagging) ----
  let cables = 0;
  for (const [wx, wz, di, dj, top] of cablesFrom) {
    if (cables >= 10) break;
    // look straight out for the next building face 5..16 m away
    for (let d = 5; d <= 16; d++) {
      const ci = Math.floor(wx + di * (d + 0.5) - (di < 0 ? 0 : 0));
      const cj = Math.floor(wz + dj * (d + 0.5));
      const ck = kindAt(ci, cj);
      if (ck === K.BUILD || ck === K.TOWER) {
        const y0 = Math.min(top, ck === K.TOWER ? 30 : hAt(ci, cj)) - 1.2;
        if (y0 < 5.5) break;
        const x1 = wx + di * d;
        const z1 = wz + dj * d;
        const seg = 10;
        let px = wx;
        let pz = wz;
        let py = y0;
        for (let s = 1; s <= seg; s++) {
          const t = s / seg;
          const nx = wx + (x1 - wx) * t;
          const nz = wz + (z1 - wz) * t;
          const ny = y0 - Math.sin(t * Math.PI) * d * 0.06;
          const mx = (px + nx) / 2;
          const my = (py + ny) / 2;
          const mz = (pz + nz) / 2;
          const len = Math.hypot(nx - px, ny - py, nz - pz);
          _m.compose(_v.set(mx, my, mz), _q.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(nx - px, ny - py, nz - pz).normalize()), _s.set(0.035, len, 0.035));
          const g = CYL6.clone().applyMatrix4(_m);
          g.deleteAttribute('uv');
          const col = new Float32Array(g.attributes.position.count * 3).fill(0.05);
          g.setAttribute('color', new BufferAttribute(col, 3));
          props.push(g.index ? g.toNonIndexed() : g);
          px = nx;
          py = ny;
          pz = nz;
        }
        cables++;
        break;
      }
    }
  }

  // ---- string lights strung across streets between tall buildings (4-5.5 m up) ----
  {
    const tallAt = (i, j) => (isTower(i, j) ? 30 : kindAt(i, j) === K.BUILD ? hAt(i, j) : 0);
    const strings = [];
    const bulbCols = ['#ffcf7a', '#ff5ab0', '#5fe8ff', '#ffe9b0'];
    for (let j = 1; j < D - 1 && strings.length < 14; j++)
      for (let i = 1; i < W - 1 && strings.length < 14; i++) {
        if (tallAt(i, j) < 6.5 || hash(i, j, 55) > 0.09) continue;
        for (const [di, dj] of DIRS) {
          const ni = i + di;
          const nj = j + dj;
          if (!map.inside(ni, nj) || tallAt(ni, nj) > 0 || hAt(ni, nj) > 0.6) continue;
          // look across the street for the facing wall
          let end = 0;
          for (let d = 2; d <= 18; d++) {
            const ci = i + di * d;
            const cj = j + dj * d;
            if (tallAt(ci, cj) >= 6.5) {
              end = d;
              break;
            }
            if (!map.inside(ci, cj) || hAt(ci, cj) > 3.2) break;
          }
          if (end < 7) continue;
          const x0 = i + 0.5 + di * 0.5;
          const z0 = j + 0.5 + dj * 0.5;
          const x1 = i + 0.5 + di * (end - 0.5);
          const z1 = j + 0.5 + dj * (end - 0.5);
          if (strings.some((s) => Math.hypot(s[0] - (x0 + x1) / 2, s[1] - (z0 + z1) / 2) < 7)) continue;
          strings.push([(x0 + x1) / 2, (z0 + z1) / 2]);
          const y0 = 5.4;
          const sag = 0.5 + (end - 1) * 0.035;
          const segs = Math.max(8, Math.round(end * 1.4));
          let prev = [x0, y0, z0];
          const off = (rnd() * 4) | 0;
          for (let s = 1; s <= segs; s++) {
            const t = s / segs;
            const p = [x0 + (x1 - x0) * t, y0 - Math.sin(t * Math.PI) * sag, z0 + (z1 - z0) * t];
            const len = Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
            _m.compose(
              _v.set((p[0] + prev[0]) / 2, (p[1] + prev[1]) / 2, (p[2] + prev[2]) / 2),
              _q.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]).normalize()),
              _s.set(0.025, len, 0.025),
            );
            const g = CYL6.clone().applyMatrix4(_m);
            g.deleteAttribute('uv');
            g.setAttribute('color', new BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.06), 3));
            props.push(g.index ? g.toNonIndexed() : g);
            if (s < segs) lights.push({ x: p[0], y: p[1] - 0.09, z: p[2], color: bulbCols[(s + off) % bulbCols.length], size: 0.3, blink: 0 });
            prev = p;
          }
          break;
        }
      }
  }

  // ---------------------------------------------------------------
  //  Rooftops of the 7-9 m buildings (nobody can get up there)
  // ---------------------------------------------------------------
  const solidRoof = (i, j, r) => {
    const t = hAt(i, j);
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (kindAt(i + di, j + dj) !== K.BUILD || Math.abs(hAt(i + di, j + dj) - t) > 0.01) return false;
    return true;
  };
  for (let j = 1; j < D - 1; j++)
    for (let i = 1; i < W - 1; i++) {
      if (kindAt(i, j) !== K.BUILD) continue;
      const h = hash(i * 7, j * 3, 9);
      if (h > 0.075 || !solidRoof(i, j, 1)) continue;
      const y = hAt(i, j);
      const x = i + 0.5;
      const z = j + 0.5;
      const pick = hash(j, i, 5);
      if (pick < 0.3) {
        // antenna mast with a blinking light on top
        const tall = 2.5 + pick * 8;
        prop(CYL6, '#5b607f', x, y + tall / 2, z, 0, 0.07, tall, 0.07);
        prop(BOX, '#2f3250', x, y + 0.1, z, 0, 0.5, 0.2, 0.5);
        for (let b = 1; b < tall - 0.5; b += 1.2) prop(BOX, '#5b607f', x, y + b, z, hash(i, j, b * 10), 0.6, 0.03, 0.03);
        lights.push({ x, y: y + tall + 0.1, z, color: '#ff3355', size: 0.35, blink: 0.6 });
      } else if (pick < 0.55) {
        // water tank on legs
        prop(CYL, '#353a54', x, y + 1.7, z, 0, 1.4, 1.4, 1.4);
        prop(new CylinderGeometry(0.06, 0.74, 0.4, 10), '#2a2d45', x, y + 2.6, z);
        prop(CYL, '#2a2d45', x, y + 1.25, z, 0, 1.44, 0.06, 1.44); // band
        for (const [lx, lz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) prop(BOX, '#2a2d45', x + lx, y + 0.5, z + lz, 0, 0.08, 1, 0.08);
      } else if (pick < 0.8) {
        // big rooftop AC box
        prop(BOX, '#6d7393', x, y + 0.45, z, hash(i, j, 3) * 3, 1.6, 0.9, 1.1);
        prop(CYL, '#1c1d2e', x, y + 0.92, z, 0, 0.7, 0.05, 0.7);
      } else {
        // satellite dish
        prop(BOX, '#2f3250', x, y + 0.4, z, 0, 0.15, 0.8, 0.15);
        const dish = new SphereGeometry(0.7, 12, 6, 0, Math.PI * 2, 0, Math.PI / 3);
        dish.rotateX(-1.1);
        prop(dish, '#8a90b0', x, y + 0.9, z, hash(i, j, 4) * 6.28);
      }
    }

  // ---------------------------------------------------------------
  //  The tall towers around the arena: neon crowns + roof masts
  // ---------------------------------------------------------------
  const crownB = [];
  const crownCols = [NEON.cyan, NEON.pink, NEON.violet, NEON.yellow];
  const towerFaces = []; // for billboards
  for (let j = 0; j < D; j++)
    for (let i = 0; i < W; i++) {
      if (!isTower(i, j)) continue;
      DIRS.forEach(([di, dj]) => {
        const ni = i + di;
        const nj = j + dj;
        if (!map.inside(ni, nj) || isTower(ni, nj)) return;
        const top = towerTop(i, j);
        const wx = i + 0.5 + di * 0.5;
        const wz = j + 0.5 + dj * 0.5;
        const block = Math.floor(i / 7) * 31 + Math.floor(j / 7);
        const color = crownCols[block % crownCols.length];
        // a glowing band one metre under the roof line, slightly out from the wall
        crownB.push({ x: wx + di * 0.08, z: wz + dj * 0.08, y: top - 1, di, dj, color });
        if (block % 3 === 0) crownB.push({ x: wx + di * 0.08, z: wz + dj * 0.08, y: top - 3.5, di, dj, color });
        towerFaces.push({ i, j, di, dj, wx, wz, top });
        if (hash(i, j, 77) < 0.05) {
          const tall = 4 + hash(j, i, 78) * 8;
          const mx = i + 0.5 - di * 1.5;
          const mz = j + 0.5 - dj * 1.5;
          prop(CYL6, '#3b3f5c', mx, top + tall / 2, mz, 0, 0.18, tall, 0.18);
          lights.push({ x: mx, y: top + tall + 0.2, z: mz, color: '#ff2244', size: 1.1, blink: 0.45 });
        }
      });
    }
  // crown bands as one glowing mesh
  {
    const pos = [];
    const col = [];
    const c = new Color();
    for (const b of crownB) {
      c.set(b.color);
      const ax = b.x - b.dj * 0.5;
      const az = b.z - b.di * 0.5;
      const bx = b.x + b.dj * 0.5;
      const bz = b.z + b.di * 0.5;
      const y0 = b.y - 0.12;
      const y1 = b.y + 0.12;
      for (const [x, y, z] of [[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y0, az], [bx, y1, bz], [ax, y1, az]]) {
        pos.push(x, y, z);
        col.push(c.r * 1.5, c.g * 1.5, c.b * 1.5);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    const crowns = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, toneMapped: false, fog: false }));
    extras.add(crowns);
  }

  // ---------------------------------------------------------------
  //  Holo billboards on the towers facing the arena
  // ---------------------------------------------------------------
  {
    // find straight runs of tower wall at least 9 m long
    const runs = new Map();
    for (const f of towerFaces) {
      const key = `${f.di},${f.dj},${f.di ? f.wx : f.wz}`;
      if (!runs.has(key)) runs.set(key, []);
      runs.get(key).push(f);
    }
    const spots = [];
    for (const list of runs.values()) {
      list.sort((a, b) => (a.di ? a.wz - b.wz : a.wx - b.wx));
      let start = 0;
      for (let n = 1; n <= list.length; n++) {
        const prev = list[n - 1];
        const cur = list[n];
        const gap = cur && (prev.di ? cur.wz - prev.wz : cur.wx - prev.wx) > 1.01;
        if (!cur || gap) {
          const len = n - start;
          if (len >= 10) {
            // one billboard per 26 m of wall
            for (let o = 5; o + 5 <= len; o += 26) spots.push({ f: list[start + o], len });
          }
          start = n;
        }
      }
    }
    const pos = [];
    const uv = [];
    const cell = [];
    const phase = [];
    spots.slice(0, 8).forEach((s, n) => {
      const { di, dj } = s.f;
      const cx = s.f.wx + (di ? 0 : 0) + di * 0.35;
      const cz = s.f.wz + dj * 0.35;
      const w = 8;
      const h = 4.5;
      const y = 13 + hash(n, 3, 1) * 8;
      // right vector along the wall (so the picture isn't mirrored)
      const rx = -dj;
      const rz = di;
      const P = (u, v) => [cx + rx * (u - 0.5) * w, y + (v - 0.5) * h, cz + rz * (u - 0.5) * w];
      const quad = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
      for (const [u, v] of quad) {
        pos.push(...P(u, v));
        uv.push(1 - u, v);
        cell.push(n % 6, 0);
        phase.push(n * 1.7);
      }
      // frame + glow lights at the corners
      prop(BOX, '#1a1b2c', cx - di * 0.12, y, cz - dj * 0.12, Math.atan2(di, dj), w + 0.4, h + 0.4, 0.2);
      lights.push({ x: cx + rx * (w / 2 + 0.1), y: y + h / 2 + 0.1, z: cz + rz * (w / 2 + 0.1), color: '#ffffff', size: 0.5, blink: 1.2 });
    });
    if (pos.length) {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
      g.setAttribute('cell', new Float32BufferAttribute(cell, 2));
      g.setAttribute('phase', new Float32BufferAttribute(phase, 1));
      const m = adsMaterial(adsTexture());
      mats.push(m);
      const ads = new Mesh(g, m);
      extras.add(ads);
    }
  }

  // ---------------------------------------------------------------
  //  All the baked props in one mesh
  // ---------------------------------------------------------------
  if (props.length) {
    const g = mergeGeometries(props.map((p) => (p.index ? p.toNonIndexed() : p)));
    extras.add(new Mesh(g, new MeshBasicMaterial({ vertexColors: true })));
  }

  // ---------------------------------------------------------------
  //  Wet-street reflections under strips and signs
  // ---------------------------------------------------------------
  {
    const items = []; // [fx, fy, fz, width, length, r, g, b]
    const c = new Color();
    const OPEN = new Set([K.STREET, K.PLAZA, K.BASE, K.DOCK, K.ROOF]);
    // the open floor(s) next to the wall a light hangs on (a strip on top of a wall lights both sides)
    const groundSides = (x, y, z, offs) => {
      const out = [];
      for (const [ox, oz] of offs) {
        const gx = x + ox;
        const gz = z + oz;
        const i = Math.floor(gx);
        const j = Math.floor(gz);
        if (!map.inside(i, j) || !OPEN.has(map.kind[map.idx(i, j)])) continue;
        const gy = map.heightAt(gx, gz);
        if (y - gy >= 0.6) out.push([gx, gy, gz]);
      }
      return out;
    };
    const AXES = [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]];
    for (const s of map.strips) {
      const y1 = s.y1 ?? s.y;
      if (Math.abs(y1 - s.y) > 0.1 || s.y > 12) continue; // horizontal strips only
      c.set(NEON[s.c]);
      const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
      const n = Math.max(1, Math.round(len / 0.9));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const x = s.x0 + (s.x1 - s.x0) * t;
        const z = s.z0 + (s.z1 - s.z0) * t;
        for (const f of groundSides(x, s.y, z, AXES)) {
          const hgt = s.y - f[1];
          items.push([f[0], f[1], f[2], 0.5, Math.min(7, 1.2 + hgt * 1.3), c.r * 0.5, c.g * 0.5, c.b * 0.5]);
        }
      }
    }
    for (const s of map.signs) {
      c.set(NEON[s.c]);
      const fx = -Math.sin(s.yaw);
      const fz = -Math.cos(s.yaw);
      const n = Math.max(2, Math.round(s.w / 1.2));
      for (let k = 0; k < n; k++) {
        const u = (k / (n - 1) - 0.5) * s.w * 0.85;
        const x = s.x - fz * u + fx * 0.6;
        const z = s.z + fx * u + fz * 0.6;
        const f = groundSides(x, s.y - s.h / 2, z, [[0, 0]])[0];
        if (!f) continue;
        items.push([f[0], f[1], f[2], 0.65, Math.min(8, 2 + (s.y - f[1]) * 1.3), c.r * 0.55, c.g * 0.55, c.b * 0.55]);
      }
    }
    const nq = items.length;
    const foot = new Float32Array(nq * 18);
    const corner = new Float32Array(nq * 12);
    const dims = new Float32Array(nq * 12);
    const color = new Float32Array(nq * 18);
    const CORN = [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]];
    items.forEach((it, q) => {
      CORN.forEach(([cx, cy], v) => {
        const o = q * 6 + v;
        foot.set([it[0], it[1], it[2]], o * 3);
        corner.set([cx, cy], o * 2);
        dims.set([it[3], it[4]], o * 2);
        color.set([it[5], it[6], it[7]], o * 3);
      });
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(foot.slice(), 3)); // real positions come from the shader
    g.setAttribute('foot', new BufferAttribute(foot, 3));
    g.setAttribute('corner', new BufferAttribute(corner, 2));
    g.setAttribute('dims', new BufferAttribute(dims, 2));
    g.setAttribute('color', new BufferAttribute(color, 3));
    const m = streakMaterial();
    mats.push(m);
    const wet = new Mesh(g, m);
    wet.name = 'wet';
    wet.frustumCulled = false;
    wet.renderOrder = 1;
    extras.add(wet);
  }

  // ---------------------------------------------------------------
  //  Light shafts under the signs
  // ---------------------------------------------------------------
  {
    const pos = [];
    const uv = [];
    const col = [];
    const c = new Color();
    for (const s of map.signs) {
      c.set(NEON[s.c]);
      const fx = -Math.sin(s.yaw);
      const fz = -Math.cos(s.yaw);
      const rx = -fz;
      const rz = fx;
      const hw = s.w * 0.55;
      const yTop = s.y - s.h / 2;
      const drop = Math.min(3.2, yTop - 0.2);
      const out = 1.4;
      const P = (u, v) => {
        const spread = 1 + v * 0.25;
        return [s.x + rx * u * hw * spread + fx * (0.05 + v * out), yTop - v * drop, s.z + rz * u * hw * spread + fz * (0.05 + v * out)];
      };
      for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) {
        pos.push(...P(u, v));
        uv.push((u + 1) / 2, 1 - v);
        col.push(c.r * 0.12, c.g * 0.12, c.b * 0.12);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    extras.add(new Mesh(g, new MeshBasicMaterial({ map: shaftTex(), vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide })));
  }

  // ---------------------------------------------------------------
  //  Steam vents in the streets
  // ---------------------------------------------------------------
  const vents = [];
  for (let j = 2; j < D - 2 && vents.length < 7; j += 1)
    for (let i = 2; i < W - 2 && vents.length < 7; i += 1) {
      if (kindAt(i, j) !== K.STREET || hash(i, j, 31) > 0.012) continue;
      // next to a building wall, away from other vents
      if (!DIRS.some(([di, dj]) => kindAt(i + di, j + dj) === K.BUILD)) continue;
      if (vents.some((v) => Math.hypot(v.x - i, v.z - j) < 14)) continue;
      vents.push({ x: i + 0.5, y: hAt(i, j), z: j + 0.5 });
    }
  const PUFFS = 7;
  let steam = null;
  if (vents.length) {
    const grate = [];
    for (const v of vents) {
      const g = new PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2).translate(v.x, v.y + 0.012, v.z);
      grate.push(g);
    }
    extras.add(new Mesh(mergeGeometries(grate), new MeshBasicMaterial({ map: grateTexture(), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
    steam = new InstancedMesh(
      new PlaneGeometry(1, 1),
      new MeshBasicMaterial({ map: softDot(), transparent: true, depthWrite: false, blending: AdditiveBlending, color: '#c9b8ff' }),
      vents.length * PUFFS,
    );
    steam.frustumCulled = false;
    for (let i = 0; i < vents.length * PUFFS; i++) steam.setColorAt(i, new Color(0, 0, 0));
    extras.add(steam);
  }

  // ---------------------------------------------------------------
  //  Sky: far skyline silhouettes, glowing smog, searchlights, drones
  // ---------------------------------------------------------------
  {
    // far silhouettes (no fog: they're tinted like distant haze instead)
    const pos = [];
    const col = [];
    const ring = (count, r0, r1, h0, h1, shade) => {
      for (let k = 0; k < count; k++) {
        const a = (k / count) * Math.PI * 2 + rnd() * 0.04;
        const r = r0 + rnd() * (r1 - r0);
        const w = 14 + rnd() * 22;
        const h = h0 + rnd() * (h1 - h0);
        const cx = 52 + Math.cos(a) * r;
        const cz = 52 + Math.sin(a) * r;
        // face toward the centre
        const tx = -Math.sin(a);
        const tz = Math.cos(a);
        const P = (u, y) => [cx + tx * u * w * 0.5, y, cz + tz * u * w * 0.5];
        const top = [shade[0] * 1.6, shade[1] * 1.6, shade[2] * 1.9];
        for (const [u, y, c] of [[-1, -5, shade], [1, -5, shade], [1, h, top], [-1, -5, shade], [1, h, top], [-1, h, top]]) {
          pos.push(...P(u, y));
          col.push(...c);
        }
        if (rnd() < 0.5) lights.push({ x: cx, y: h + 2, z: cz, color: '#ff2244', size: 2.2, blink: 0.3 + rnd() * 0.3 });
      }
    };
    ring(70, 230, 280, 50, 170, [0.07, 0.05, 0.14]);
    ring(50, 180, 220, 30, 110, [0.09, 0.07, 0.17]);
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    const far = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, fog: false, side: DoubleSide }));
    far.renderOrder = -1;
    extras.add(far);
  }
  // glowing smog bands around the horizon (follow the camera, like the sky)
  const smogTex = smogTexture();
  smogTex.repeat.set(3, 1);
  const smogParts = [];
  for (const [r, h, y, color, flip] of [[200, 60, 8, '#ff4fa8', 0], [150, 40, -2, '#3a7bff', 1]]) {
    const g = new CylinderGeometry(r, r, h, 48, 1, true).translate(0, y + h / 2, 0);
    if (flip) g.rotateY(Math.PI); // so the two layers don't line up
    const c = new Color(color).multiplyScalar(0.5);
    g.setAttribute('color', new Float32BufferAttribute(new Array(g.attributes.position.count).fill(0).flatMap(() => [c.r, c.g, c.b]), 3));
    smogParts.push(g);
  }
  const smogMesh = new Mesh(
    mergeGeometries(smogParts),
    new MeshBasicMaterial({ map: smogTex, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, side: BackSide, fog: false }),
  );
  smogMesh.renderOrder = -1;
  skyExtras.add(smogMesh);
  // searchlights sweeping the clouds
  const beams = [0, 1, 2].map((n) => ({ a: n * 2.1 + 0.6, speed: 0.15 + n * 0.05 }));
  const beamMesh = new InstancedMesh(
    new CylinderGeometry(6, 0.6, 240, 12, 1, true).translate(0, 120, 0),
    new MeshBasicMaterial({ map: fadeDown(), color: '#4a5a9f', transparent: true, opacity: 0.55, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false }),
    beams.length,
  );
  beamMesh.frustumCulled = false;
  skyExtras.add(beamMesh);
  // drones circling high above the arena
  for (let n = 0; n < 6; n++) {
    const cx = 30 + rnd() * 44;
    const cz = 30 + rnd() * 44;
    const r = 12 + rnd() * 18;
    const y = 24 + rnd() * 14;
    const sp = (0.08 + rnd() * 0.08) * (rnd() < 0.5 ? -1 : 1);
    const ph = rnd() * 6.28;
    lights.push({ x: cx, y, z: cz, orbit: [r, sp], phase: ph, color: '#ffffff', size: 0.45 });
    lights.push({ x: cx, y: y - 0.3, z: cz, orbit: [r, sp], phase: ph + 0.03, color: n % 2 ? '#ff3d9a' : '#22e5ff', size: 0.6, blink: 1.5 });
  }

  const lightPts = lightsMesh(lights);
  mats.push(lightPts.material);
  scene.add(lightPts);

  // ---------------------------------------------------------------
  const tmp = new Object3D();
  const col = new Color();
  function update(dt, time, camera) {
    for (const m of mats) m.uniforms.time.value = time;
    if (camera) lightPts.material.uniforms.scale.value = (innerHeight * 0.5) / Math.tan(((camera.fov || 70) * Math.PI) / 360);
    smogTex.offset.x = time * 0.004;
    beams.forEach((b, n) => {
      tmp.position.set(Math.cos(b.a) * 170, -20, Math.sin(b.a) * 170);
      tmp.rotation.set(0.35 + Math.sin(time * b.speed + b.a) * 0.3, 0, Math.cos(time * b.speed * 0.8 + b.a) * 0.35);
      tmp.scale.setScalar(1);
      tmp.updateMatrix();
      beamMesh.setMatrixAt(n, tmp.matrix);
    });
    beamMesh.instanceMatrix.needsUpdate = true;
    if (steam && camera && extras.visible) {
      vents.forEach((v, n) => {
        for (let p = 0; p < PUFFS; p++) {
          const t = (time * 0.32 + p / PUFFS + n * 0.13) % 1;
          tmp.position.set(v.x + Math.sin(t * 5 + p) * 0.25 * t, v.y + 0.1 + t * 3.2, v.z + Math.cos(t * 4 + p) * 0.25 * t);
          tmp.quaternion.copy(camera.quaternion);
          tmp.scale.setScalar(0.5 + t * 1.9);
          tmp.updateMatrix();
          steam.setMatrixAt(n * PUFFS + p, tmp.matrix);
          const f = Math.sin(t * Math.PI) * 0.3;
          steam.setColorAt(n * PUFFS + p, col.setRGB(f, f, f));
        }
      });
      steam.instanceMatrix.needsUpdate = true;
      steam.instanceColor.needsUpdate = true;
    }
  }
  return { update, vents, skyExtras };
}
