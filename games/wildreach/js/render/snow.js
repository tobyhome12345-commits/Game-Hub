// =============================================================
//  SNOW — falling snowflakes round the camera (snowy regions)
// =============================================================
//  ONE Points: every flake drifts down and sideways in the vertex
//  shader, and wraps round a 64 × 32 × 64 m box that follows the camera,
//  so there is always snow in view and nothing to move in JS.
// =============================================================

import { BufferGeometry, Float32BufferAttribute, ShaderMaterial, Points } from 'three';
import { hash2 } from '../core/noise.js';

const BOX = 64;
const TALL = 32;
const MAX = 7000;

export function createSnow() {
  const pos = new Float32Array(MAX * 3);
  const seed = new Float32Array(MAX);
  for (let i = 0; i < MAX; i++) {
    pos[i * 3] = hash2(i, 1, 930) * BOX;
    pos[i * 3 + 1] = hash2(i, 2, 930) * TALL;
    pos[i * 3 + 2] = hash2(i, 3, 930) * BOX;
    seed[i] = hash2(i, 4, 930);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new Float32BufferAttribute(seed, 1));
  const uniforms = { time: { value: 0 }, focus: { value: [0, 0, 0] }, scale: { value: 600 }, wind: { value: [0.9, 0.35] } };
  const mat = new ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute float aSeed;
      uniform float time;
      uniform vec3 focus;
      uniform float scale;
      uniform vec2 wind;
      varying float vA;
      void main() {
        // fall (big flakes a bit faster), drift with the wind and flutter
        float fall = 0.9 + aSeed * 0.8;
        vec3 p = position + vec3(wind.x * time, -fall * time, wind.y * time);
        p.x += sin(time * (0.7 + aSeed) + aSeed * 40.0) * 0.6;
        p.z += cos(time * (0.6 + aSeed * 0.8) + aSeed * 23.0) * 0.6;
        vec3 rel = vec3(
          mod(p.x - focus.x, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)},
          mod(p.y - focus.y, ${TALL.toFixed(1)}) - ${(TALL / 2).toFixed(1)},
          mod(p.z - focus.z, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)});
        vec4 mv = modelViewMatrix * vec4(focus + rel, 1.0);
        float d = -mv.z;
        // fade at the edges of the box and right in front of the lens
        vA = (1.0 - smoothstep(${(BOX * 0.32).toFixed(1)}, ${(BOX * 0.5).toFixed(1)}, length(rel.xz))) * (1.0 - smoothstep(${(TALL * 0.35).toFixed(1)}, ${(TALL * 0.5).toFixed(1)}, abs(rel.y))) * smoothstep(0.4, 1.4, d);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((0.05 + 0.05 * aSeed) * scale / max(d, 0.1), 1.0, 9.0);
      }`,
    fragmentShader: `
      varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = (1.0 - smoothstep(0.35, 1.0, r)) * vA * 0.85;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(0.96, 0.98, 1.0), a);
      }`,
    transparent: true,
    depthWrite: false,
  });
  const points = new Points(g, mat);
  points.frustumCulled = false;
  points.renderOrder = 3;
  points.name = 'snow';
  return {
    points,
    update(time, cam, viewHeight) {
      uniforms.time.value = time;
      uniforms.focus.value = [cam.x, cam.y, cam.z];
      uniforms.scale.value = viewHeight * 0.9;
      // the wind swings round slowly
      uniforms.wind.value = [0.9 + 0.5 * Math.sin(time * 0.05), 0.35 + 0.4 * Math.sin(time * 0.037 + 1)];
    },
    setQuality(q) {
      g.setDrawRange(0, q.grass === 0 ? 1800 : q.grass === 2 ? MAX : 4200);
    },
  };
}
