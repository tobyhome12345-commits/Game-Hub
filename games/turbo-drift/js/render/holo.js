// =============================================================
//  HOLOGRAMS — giant glowing koi swimming through the air
// =============================================================
//  ONE instanced mesh: every fish shares the same body (built by code:
//  a tapered body, tail fin, back fin, two side fins). Where each fish
//  swims, how its body waves and how it flickers is all worked out in
//  the vertex shader from the time, so the CPU does nothing per frame.
//  Look: see-through light with a bright rim, scan lines running up,
//  koi patches, and now and then a glitch (a sideways jump + flicker).
//  They are drawn into the wet-road mirror too.
// =============================================================

import { BufferGeometry, BufferAttribute, InstancedBufferAttribute, InstancedMesh, ShaderMaterial, AdditiveBlending, DoubleSide, Matrix4 } from 'three';

// the fish body, 1 m long, head at +z; aT = 0 at the tail tip … 1 at the nose
function fishGeometry() {
  const pos = [];
  const nor = [];
  const at = [];
  const idx = [];
  const L = 18; // rings along the body
  const A = 12; // points round each ring
  const z0 = -0.5;
  const radius = (t) => 0.13 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(t, 0.75) * 1.02)), 0.8) + 0.004;
  for (let i = 0; i <= L; i++) {
    const t = i / L;
    const z = z0 + t * 0.82; // the body (the tail fin takes the rest)
    const r = radius(t);
    for (let k = 0; k <= A; k++) {
      const a = (k / A) * Math.PI * 2;
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      pos.push(cx * r * 0.78, cy * r, z + 0.18);
      nor.push(cx, cy, 0);
      at.push(t * 0.82 + 0.18);
    }
  }
  for (let i = 0; i < L; i++)
    for (let k = 0; k < A; k++) {
      const a = i * (A + 1) + k;
      const b = a + A + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  // flat fins: a fan of triangles (normal = side)
  const fin = (pts, n, ts) => {
    const base = pos.length / 3;
    pts.forEach((p, i) => {
      pos.push(...p);
      nor.push(...n);
      at.push(ts[i]);
    });
    for (let i = 1; i < pts.length - 1; i++) idx.push(base, base + i, base + i + 1);
  };
  // tail fin: a forked fan behind the body
  fin([[0, 0, -0.32], [0, 0.17, -0.55], [0, 0.04, -0.47], [0, 0, -0.43], [0, -0.04, -0.47], [0, -0.17, -0.55]], [1, 0, 0], [0.18, 0, 0.04, 0.06, 0.04, 0]);
  // back fin
  fin([[0, 0.1, 0.12], [0, 0.17, 0.02], [0, 0.13, -0.16], [0, 0.07, -0.2]], [1, 0, 0], [0.62, 0.5, 0.35, 0.3]);
  // side fins (both sides)
  for (const s of [1, -1]) fin([[s * 0.08, -0.06, 0.2], [s * 0.24, -0.12, 0.08], [s * 0.2, -0.1, 0.0], [s * 0.07, -0.07, 0.1]], [0, 1, 0], [0.72, 0.62, 0.6, 0.66]);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('aT', new BufferAttribute(new Float32Array(at), 1));
  g.setIndex(idx);
  return g;
}

// where the fish swim: [centre x, height, centre z, circle radius, count]
function schools(track) {
  const out = [];
  const p = track.plaza;
  if (p) out.push([p.x, 15, p.z, 21, 4, 2.3]);
  // over a few market crossings
  const X = track.X;
  const Z = track.Z;
  if (X && Z)
    for (const [i, j] of [[5, 6], [7, 10], [4, 12], [8, 4]]) {
      if (!X[i] || !Z[j]) continue;
      out.push([X[i].at, 12, Z[j].at, 9, 2, 1.35]);
    }
  return out;
}

const HUES = [
  [0.2, 0.9, 1.0], // cyan
  [1.0, 0.3, 0.75], // pink
  [1.0, 0.62, 0.2], // gold koi
  [0.55, 0.4, 1.0], // violet
];

export function createHolograms(track, U) {
  const list = [];
  for (const [x, y, z, R, n, size] of schools(track)) for (let k = 0; k < n; k++) list.push({ x, y: y + (k % 2) * 3 * size, z, R: R * (0.75 + 0.25 * ((k * 7) % 3)), k, n, size });
  const N = list.length;
  const g = fishGeometry();
  const aI = new Float32Array(N * 4); // path centre x, height, centre z, radius
  const aJ = new Float32Array(N * 4); // speed (rad/s, sign = way round), phase, length (m), colour
  list.forEach((f, i) => {
    aI.set([f.x, f.y, f.z, f.R], i * 4);
    const dir = f.k % 2 ? -1 : 1;
    aJ.set([dir * (0.16 + 0.05 * (f.k % 3)), (f.k / f.n) * Math.PI * 2 + i, (4.5 + (i % 3) * 1.2) * f.size, (i * 5 + f.k) % HUES.length], i * 4);
  });
  g.setAttribute('aI', new InstancedBufferAttribute(aI, 4));
  g.setAttribute('aJ', new InstancedBufferAttribute(aJ, 4));
  const mat = new ShaderMaterial({
    uniforms: { uTime: U.uTime, uFog: U.uFog, uHues: { value: HUES.flat() } },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aT;
      attribute vec4 aI;
      attribute vec4 aJ;
      uniform float uTime;
      uniform float uHues[12];
      varying vec3 vN;
      varying vec3 vW;
      varying vec3 vCol;
      varying float vT;
      varying float vGlitch;
      varying vec2 vSkin;
      float h11(float x){ return fract(sin(x * 91.3458) * 47453.5453); }
      void main(){
        float a = uTime * aJ.x + aJ.y;
        float R = aI.w;
        // the path: a circle with a slow up-and-down
        vec3 c = vec3(aI.x + cos(a) * R, aI.y + sin(a * 1.7 + aJ.y) * 1.3, aI.z + sin(a) * R);
        vec3 f = normalize(vec3(-sin(a) * R, cos(a * 1.7 + aJ.y) * 1.3 * 1.7, cos(a) * R) * sign(aJ.x));
        vec3 r = normalize(vec3(f.z, 0., -f.x));
        vec3 u = cross(f, r);
        // swimming: a wave runs down the body, the tail swings most
        vec3 p = position;
        float sw = 1. - aT;
        float wave = sin(p.z * 7. - uTime * 4.5 + aJ.y * 3.) * .085 * (sw * sw * 1.4 + .08);
        p.x += wave;
        // a turn bends the whole body a little
        p.x += sign(aJ.x) * p.z * p.z * .25;
        // glitches: now and then the fish jumps sideways for a moment
        float gs = floor(uTime * 6. + aJ.y * 13.);
        float gl = step(.965, h11(gs + aJ.w * 7.));
        vGlitch = gl;
        p.x += gl * (h11(gs * 1.7 + floor(p.y * 14.)) - .5) * .25;
        vec3 w = c + (r * p.x + u * p.y + f * p.z) * aJ.z;
        vW = w;
        vN = normalize(r * normal.x + u * normal.y + f * normal.z);
        int hi = int(aJ.w + .5);
        vCol = vec3(uHues[hi * 3], uHues[hi * 3 + 1], uHues[hi * 3 + 2]);
        vT = aT;
        vSkin = vec2(aT * 6., atan(normal.y, normal.x));
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uFog;
      varying vec3 vN;
      varying vec3 vW;
      varying vec3 vCol;
      varying float vT;
      varying float vGlitch;
      varying vec2 vSkin;
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + 1.), f.x), f.y); }
      void main(){
        vec3 V = normalize(cameraPosition - vW);
        float ndv = abs(dot(normalize(vN), V));
        float rim = pow(1. - ndv, 2.2);
        // scan lines running up through the fish
        float scan = .55 + .45 * smoothstep(.3, .7, fract(vW.y * 3.2 - uTime * 1.6));
        // koi patches (lighter / richer)
        float patchK = smoothstep(.45, .6, noise(vSkin * vec2(1., 1.3) + 4.));
        vec3 col = mix(vCol, mix(vCol, vec3(1.), .55), patchK);
        // fins and tail glow fainter at their tips
        float a = (.12 + .9 * rim) * scan;
        a *= .85 + .15 * sin(uTime * 23. + vW.y * 40.); // shimmer
        a *= 1. + vGlitch * 1.5;
        // fade into the haze like everything else
        float d = length(vW - cameraPosition);
        a *= 1. - smoothstep(uFog.x * 2., uFog.y, d);
        gl_FragColor = vec4(col * a * 1.6, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new InstancedMesh(g, mat, N);
  const I = new Matrix4();
  for (let i = 0; i < N; i++) mesh.setMatrixAt(i, I); // the shader places them
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return { mesh, count: N };
}
