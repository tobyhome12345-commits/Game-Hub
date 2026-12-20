// =============================================================
//  SPLASHES — raindrops hitting the road (ONE draw call)
// =============================================================
//  Little crowns of water that pop up and fall back, all around the
//  camera. Like the rain, each splash has a fixed spot in the WORLD
//  inside a box that wraps round the camera, and its own beat (when
//  it hits). Everything is worked out in the vertex shader; the
//  fragment shader draws the crown: a few droplets flying out + a
//  flat flash where the drop hit. Lit by the light map + headlights.
// =============================================================

import { Vector2, BufferGeometry, BufferAttribute, Mesh, ShaderMaterial, AdditiveBlending, Vector3 } from 'three';
import { LM_SCALE } from './worldMat.js';

export const SPLASH_MAX = 3000;

export function createSplashes(U) {
  const N = SPLASH_MAX;
  const seed = new Float32Array(N * 4 * 4);
  const corner = new Float32Array(N * 4 * 2);
  const idx = new Uint32Array(N * 6);
  for (let i = 0; i < N; i++) {
    const s = [Math.random(), Math.random(), Math.random(), Math.random()];
    for (let c = 0; c < 4; c++) {
      seed.set(s, (i * 4 + c) * 4);
      corner.set([c & 1 ? 1 : -1, c < 2 ? 0 : 1], (i * 4 + c) * 2);
    }
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(N * 4 * 3), 3));
  g.setAttribute('aSeed', new BufferAttribute(seed, 4));
  g.setAttribute('aCorner', new BufferAttribute(corner, 2));
  g.setIndex(new BufferAttribute(idx, 1));

  const uniforms = {
    uTime: U.uTime,
    uLm: U.uLm,
    uLmRect: U.uLmRect,
    uCar: U.uCar,
    uHead: U.uHead,
    uFlash: U.uFlash,
    uCenter: { value: new Vector3() },
    uGrade: { value: new Vector2() }, // (a hilly map: the road's slope round the centre)
    uDensity: { value: 0.5 },
  };
  const mat = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      attribute vec2 aCorner;
      uniform float uTime;
      uniform sampler2D uLm;
      uniform vec3 uLmRect;
      uniform vec4 uCar;
      uniform vec4 uHead;
      uniform float uFlash;
      uniform vec3 uCenter;
      uniform vec2 uGrade;
      uniform float uDensity;
      varying vec3 vC;
      varying vec2 vQ;
      varying float vLife;
      varying float vSeed;
      const float BOX = 34.;
      const float LIFE = .32; // seconds a splash lasts
      void main(){
        if (aSeed.w > uDensity) { gl_Position = vec4(0., 0., 2., 1.); return; }
        // its beat: every 'per' seconds, in a new spot each time
        float per = .55 + aSeed.x * .5;
        float t = uTime / per + aSeed.y * 7.;
        float n = floor(t);
        float life = fract(t) * per / LIFE;
        if (life > 1.) { gl_Position = vec4(0., 0., 2., 1.); return; }
        vec2 jit = fract(vec2(n * .618 + aSeed.z, n * .382 + aSeed.x) * 7.31) - .5;
        vec2 base = (aSeed.zx + jit * .37) * BOX;
        vec3 p = vec3(0., .015, 0.);
        p.xz = uCenter.xz + (fract((base - uCenter.xz) / BOX) - .5) * BOX;
        p.y += uCenter.y + dot(p.xz - uCenter.xz, uGrade);
        vec4 a = viewMatrix * vec4(p, 1.);
        float d = -a.z;
        float sz = (.14 + aSeed.w * .12) * (.6 + .6 * life) * (1. + d * .012);
        // a camera-facing quad standing on the road
        vec3 up = (viewMatrix * vec4(0., 1., 0., 0.)).xyz;
        vec3 side = normalize(cross(up, vec3(0., 0., 1.)) + vec3(1e-4, 0., 0.));
        vec4 q = a;
        q.xyz += side * aCorner.x * sz + up * aCorner.y * sz * 1.25;
        gl_Position = projectionMatrix * q;
        vQ = aCorner;
        vLife = life;
        vSeed = aSeed.y;
        vec4 lt = texture2D(uLm, (p.xz - uLmRect.xy) * uLmRect.z);
        vec3 lm = lt.rgb * lt.rgb * ${LM_SCALE.toFixed(1)};
        vec2 F = uCar.zw;
        vec2 rr = p.xz - (uCar.xy + F * 2.2);
        float fd = dot(rr, F);
        float lat = abs(dot(rr, vec2(F.y, -F.x)));
        float head = step(0., fd) * (1. - smoothstep(.3, .75, lat / max(fd, .1))) / (1. + fd * fd * .003) * uHead.w;
        vec3 c = vec3(.1, .11, .17) + lm * 1.1 + uHead.rgb * head * 3.5 + uFlash * vec3(.6, .65, 1.);
        float fade = smoothstep(.6, 2.5, d) * (1. - smoothstep(BOX * .3, BOX * .48, d));
        vC = c * fade;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      varying vec2 vQ;
      varying float vLife;
      varying float vSeed;
      void main(){
        float L = vLife;
        vec2 q = vec2(vQ.x, vQ.y * 1.25);
        float a = 0.;
        // droplets thrown out and up, falling back (a little arc each)
        for (int k = 0; k < 5; k++) {
          float fk = float(k);
          float dir = (fk - 2.) / 2. * (.75 + .2 * fract(vSeed * 13.1 + fk * .37));
          float h = .55 + .45 * fract(vSeed * 7.7 + fk * .61);
          vec2 c = vec2(dir * L * .9, h * 4. * L * (1. - L) * .95 + .06);
          vec2 e = q - c;
          a += exp(-dot(e, e) * 420.) * (1. - L * .6);
        }
        // the flat flash where it hit
        float ring = abs(length(vec2(q.x, (q.y - .04) * 4.)) - L * .8);
        a += exp(-ring * ring * 300.) * (1. - L) * .6 * step(q.y, .12);
        a *= 1. - L * L;
        if (a < .01) discard;
        gl_FragColor = vec4(vC * a * .9, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  const fwd = new Vector3();
  // gy / gx, gz: the ground's height + slope round the centre (0 in the flat city)
  function update(camera, gy = 0, gx = 0, gz = 0) {
    camera.getWorldDirection(fwd);
    const k = Math.hypot(fwd.x, fwd.z) || 1;
    uniforms.uCenter.value.set(camera.position.x + (fwd.x / k) * 10, gy, camera.position.z + (fwd.z / k) * 10);
    uniforms.uGrade.value.set(gx, gz);
  }
  function setAmount(k, count) {
    uniforms.uDensity.value = Math.min(1, (k * count) / N);
    mesh.visible = k > 0.01 && count > 0;
  }
  return { mesh, update, setAmount, uniforms };
}
