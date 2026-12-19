// =============================================================
//  STEAM — manhole covers along the streets, some of them steaming
// =============================================================
//  vents(track) picks the spots (pure maths, the city draws the covers
//  from the same list). The steam is ONE Points: every steaming vent
//  has a few puffs that rise, swell, drift with the wind and fade, on
//  their own beat. All in the vertex shader; lit by the light map
//  (so steam glows pink under a pink sign) and the headlights.
// =============================================================

import { BufferGeometry, BufferAttribute, Points, ShaderMaterial, AdditiveBlending } from 'three';
import { LM_SCALE } from './worldMat.js';

const PUFFS = 20;

function hash(a, b) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// every manhole: { x, z, steam (0 = just a cover, else how strong) }
export function vents(track) {
  const out = [];
  const add = (lines, along, other) => {
    lines.forEach((L, li) => {
      if (L.ring) return;
      const lo = other[0].at;
      const hi = other[other.length - 1].at;
      for (let t = lo + 30 + hash(li, along) * 40; t < hi - 30; t += 58 + hash(li, Math.floor(t)) * 46) {
        const side = hash(Math.floor(t), li + along) < 0.5 ? -1 : 1;
        const off = L.at + side * L.w * (0.2 + 0.1 * hash(li, Math.floor(t * 3)));
        const s = hash(Math.floor(t * 7), li * 13 + along) < 0.24 ? 0.6 + 0.4 * hash(li, Math.floor(t * 11)) : 0;
        out.push(along ? { x: t, z: off, steam: s } : { x: off, z: t, steam: s });
      }
    });
  };
  add(track.X, 0, track.Z); // north–south streets: x = line, z runs
  add(track.Z, 1, track.X); // east–west streets
  return out;
}

export function createSteam(track, U) {
  const list = vents(track).filter((v) => v.steam > 0);
  const N = list.length * PUFFS;
  const pos = new Float32Array(N * 3);
  const aP = new Float32Array(N * 4);
  list.forEach((v, i) => {
    for (let k = 0; k < PUFFS; k++) {
      const o = i * PUFFS + k;
      pos.set([v.x, 0.05, v.z], o * 3);
      aP.set([k / PUFFS + hash(i, k) * 0.05, hash(i * 3 + 1, k), hash(i * 7 + 2, k), v.steam], o * 4);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aP', new BufferAttribute(aP, 4));
  const uniforms = {
    uTime: U.uTime,
    uLm: U.uLm,
    uLmRect: U.uLmRect,
    uCar: U.uCar,
    uHead: U.uHead,
    uFog: U.uFog,
    uDay: U.uDay,
    uScale: { value: 400 },
    uWind: { value: [1.1, 0.5] },
  };
  const mat = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aP;
      uniform float uTime;
      uniform sampler2D uLm;
      uniform vec3 uLmRect;
      uniform vec4 uCar;
      uniform vec4 uHead;
      uniform vec2 uFog;
      uniform float uDay;
      uniform float uScale;
      uniform vec2 uWind;
      varying vec3 vC;
      varying float vA;
      void main(){
        float life = fract(uTime * .15 + aP.x);
        vec3 p = position;
        float sp = (aP.y - .5) * 2.4;
        p.y += (.2 + life * (4.2 + aP.z * 2.5)) * aP.w;
        p.x += uWind.x * life * 2.2 + sp * life;
        p.z += uWind.y * life * 2.2 + (aP.z - .5) * 2.4 * life;
        vec4 mv = viewMatrix * vec4(p, 1.);
        float d = -mv.z;
        float size = (1.1 + life * 4.6) * (.7 + .5 * aP.w);
        gl_PointSize = clamp(size * uScale / max(d, .5), 1., 260.);
        gl_Position = projectionMatrix * mv;
        // fade in fast, out slowly; hide far away (and very close: it would fill the screen)
        vA = smoothstep(0., .1, life) * pow(1. - life, 1.4) * aP.w;
        vA *= (1. - smoothstep(60., 140., d)) * smoothstep(1., 4., d);
        vA *= 1. - smoothstep(uFog.x, uFog.y, d);
        vec4 t = texture2D(uLm, (p.xz - uLmRect.xy) * uLmRect.z);
        vec3 lm = t.rgb * t.rgb * ${LM_SCALE.toFixed(1)};
        vec2 F = uCar.zw;
        vec2 rr = p.xz - (uCar.xy + F * 2.2);
        float fd = dot(rr, F);
        float lat = abs(dot(rr, vec2(F.y, -F.x)));
        float head = step(0., fd) * (1. - smoothstep(.3, .8, lat / max(fd, .1))) / (1. + fd * fd * .004) * uHead.w * step(p.y, 3.);
        vC = uDay > .5 ? vec3(.32, .33, .35) : vec3(.07, .075, .1) + lm * .55 + uHead.rgb * head * .45; // (in daylight: plain white steam)
        if (vA < .002) gl_Position = vec4(0., 0., 2., 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      varying float vA;
      void main(){
        vec2 q = gl_PointCoord - .5;
        float r = dot(q, q) * 4.;
        float a = exp(-r * 2.6) * (1. - r);
        if (a <= .002) discard;
        gl_FragColor = vec4(vC * a * vA * .14, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const pts = new Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 3;
  return { pts, uniforms, vents: list.length };
}
