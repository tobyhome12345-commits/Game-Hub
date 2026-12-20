// =============================================================
//  RAIN — falling streaks around the camera (ONE draw call)
// =============================================================
//  Every drop is a thin quad. Its spot is fixed in the WORLD and
//  wraps round a box that follows the camera, so driving fast you
//  pass through the rain instead of dragging it along.
//  Each streak is as long as the drop moves (relative to the camera)
//  in a short "exposure" — straight down when still, slanting back
//  at speed. Drops are lit by the city's light map (they shine under
//  lamps and signs) and by the car's headlights.
//  The whole thing is maths in the vertex shader: nothing is updated
//  per drop on the CPU.
// =============================================================

import { BufferGeometry, BufferAttribute, Mesh, ShaderMaterial, AdditiveBlending, DoubleSide, Vector3 } from 'three';
import { LM_SCALE } from './worldMat.js';

export const RAIN_MAX = 12000;

export function createRain(U) {
  const N = RAIN_MAX;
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
  g.setAttribute('position', new BufferAttribute(new Float32Array(N * 4 * 3), 3)); // unused (shader builds it)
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
    uFog: U.uFog,
    uCenter: { value: new Vector3() },
    uCamVel: { value: new Vector3() },
    uWind: { value: new Vector3(1.6, 0, 0.8) },
    uDensity: { value: 0.5 }, // share of the drops shown (0–1)
    uBright: { value: 1 },
    uSnow: { value: 0 }, // 1 = Christmas Town: slow, fluttering snowflakes instead of rain streaks; 2 = Pumpkin Hollow: tumbling autumn leaves
  };
  const mat = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: DoubleSide, // a streak's facing flips with its slant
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
      uniform vec2 uFog;
      uniform vec3 uCenter;
      uniform vec3 uCamVel;
      uniform vec3 uWind;
      uniform float uDensity;
      uniform float uBright;
      uniform float uSnow;
      varying vec3 vC;
      varying vec2 vQ;
      const float BOX = 44.;   // metres across
      const float H = 26.;     // metres tall
      void main(){
        if (aSeed.w > uDensity) { gl_Position = vec4(0., 0., 2., 1.); return; }
        bool SN = uSnow > .5;
        bool LV = uSnow > 1.5;
        float fall = SN ? 1.3 + fract(aSeed.x * 91.7) * .9 : 10. + fract(aSeed.x * 91.7) * 3.;
        vec3 v = vec3(uWind.x, -fall, uWind.z);
        vec3 p;
        p.y = uCenter.y - 6. + mod(aSeed.y * H - uTime * fall, H);
        vec2 base = aSeed.xz * BOX + uWind.xz * uTime;
        p.xz = uCenter.xz + (fract((base - uCenter.xz) / BOX) - .5) * BOX;
        if (SN) p.xz += vec2(sin(uTime * 1.3 + aSeed.y * 40.), cos(uTime * 1.1 + aSeed.x * 37.)) * (LV ? 1.6 : .7); // flutter
        // the streak: where the drop was a moment ago, seen from the moving camera
        vec3 rel = v - uCamVel;
        float L = clamp(length(rel) * .028, .35, 2.6);
        vec3 tail = LV ? p + vec3(sin(uTime * 3. + aSeed.x * 50.), .5, cos(uTime * 2.6 + aSeed.y * 50.)) * .09 : SN ? p + vec3(0., .06, 0.) : p - normalize(rel) * L; // (a leaf tumbles)
        vec4 a = viewMatrix * vec4(p, 1.);
        vec4 b = viewMatrix * vec4(tail, 1.);
        vec3 ax = b.xyz - a.xyz;
        vec3 side = normalize(cross(ax, a.xyz + vec3(0., 0., 1e-3)));
        float d = -a.z;
        float w = LV ? .07 + d * .0012 : SN ? .03 + d * .0012 : .006 + d * .0009; // never thinner than ~a pixel
        vec4 q = mix(a, b, aCorner.y);
        q.xyz += side * aCorner.x * w;
        gl_Position = projectionMatrix * q;
        vQ = aCorner;
        // light: the city (light map), the headlights, the sky
        vec4 t = texture2D(uLm, (p.xz - uLmRect.xy) * uLmRect.z);
        vec3 lm = t.rgb * t.rgb * ${LM_SCALE.toFixed(1)} * exp(-max(p.y - 1., 0.) * .06);
        vec2 F = uCar.zw;
        vec2 rr = p.xz - (uCar.xy + F * 2.2);
        float fd = dot(rr, F);
        float lat = abs(dot(rr, vec2(F.y, -F.x)));
        float head = step(0., fd) * (1. - smoothstep(.3, .75, lat / max(fd, .1))) / (1. + fd * fd * .004) * step(p.y, 3.5) * uHead.w;
        float lh = fract(aSeed.z * 37.3);
        vec3 leaf = lh < .4 ? vec3(.55, .2, .04) : lh < .7 ? vec3(.6, .38, .05) : lh < .9 ? vec3(.4, .08, .03) : vec3(.3, .2, .1);
        vec3 c = (LV ? leaf : SN ? vec3(.5, .53, .62) : vec3(.13, .14, .22)) + lm * 1.15 + uHead.rgb * head * 3.4 + uFlash * vec3(.6, .65, 1.);
        float fade = smoothstep(.8, 3., d) * (1. - smoothstep(BOX * .3, BOX * .5, d));
        fade *= step(0., p.y); // nothing below the road
        fade *= 1. - smoothstep(uFog.x * 1.5, uFog.y, d);
        vC = c * fade * .5 * uBright;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      varying vec2 vQ;
      void main(){
        float across = 1. - vQ.x * vQ.x;
        float along = smoothstep(0., .35, vQ.y) * (1. - vQ.y * .5);
        vec3 c = vC * across * along;
        if (c.r + c.g + c.b < .0005) discard;
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;

  const fwd = new Vector3();
  const lastCam = new Vector3();
  let first = true;
  function update(camera, dt) {
    camera.getWorldDirection(fwd);
    // the box sits a bit ahead of the camera (that's where you look)
    uniforms.uCenter.value.set(camera.position.x + fwd.x * 12, camera.position.y, camera.position.z + fwd.z * 12);
    const v = uniforms.uCamVel.value;
    const jump = camera.position.distanceTo(lastCam);
    if (first || jump > 8) v.set(0, 0, 0); // a teleport / reset, not real motion
    else if (dt > 0) {
      const k = Math.min(1, dt * 10);
      v.x += ((camera.position.x - lastCam.x) / dt - v.x) * k;
      v.y += ((camera.position.y - lastCam.y) / dt - v.y) * k;
      v.z += ((camera.position.z - lastCam.z) / dt - v.z) * k;
      if (v.length() > 80) v.setLength(80);
    }
    first = false;
    lastCam.copy(camera.position);
  }
  // k = 0 (dry) … 1 (downpour); count caps how many drops the quality allows
  function setAmount(k, count) {
    uniforms.uDensity.value = (k * count) / N;
    mesh.visible = k > 0.01;
  }
  return { mesh, update, setAmount, uniforms };
}
