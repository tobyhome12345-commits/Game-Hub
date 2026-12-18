// =============================================================
//  SKY — an overcast night: low clouds lit pink/violet from below by
//  the city, drifting slowly; lightning flashes light them up.
// =============================================================

import { Mesh, SphereGeometry, ShaderMaterial, BackSide } from 'three';

export function makeSky(U) {
  const m = new ShaderMaterial({
    uniforms: { uSkyK: U.uSkyK, uTime: U.uTime, uFlash: U.uFlash, uTop: U.uSkyTop, uHor: U.uSkyHor, uFogCol: U.uFogCol, uRain: U.uRain },
    vertexShader: /* glsl */ `
      varying vec3 vD;
      void main(){
        vD = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlash;
      uniform vec3 uTop;
      uniform vec3 uHor;
      uniform vec3 uFogCol;
      uniform float uRain;
      uniform float uSkyK;
      varying vec3 vD;
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + 1.), f.x), f.y); }
      float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++){ s += a * noise(p); p = p * 2.02 + 9.7; a *= .5; } return s; }
      void main(){
        vec3 d = normalize(vD);
        float y = d.y;
        vec3 col = mix(uHor, uTop, pow(clamp(y, 0., 1.), .5));
        // clouds on a flat ceiling
        vec2 c = d.xz / max(y + .06, .02) * 1.4 + vec2(uTime * .012, uTime * .004);
        float n = fbm(c);
        float cl = smoothstep(.35, .8, n) * mix(.55, 1., uRain);
        // lit from below by the city: warmer + brighter near the horizon
        vec3 under = mix(vec3(.42, .13, .46), vec3(.07, .07, .22), clamp(y * 2.2, 0., 1.)) * .3;
        col = mix(col, under * (.6 + .6 * n), cl * smoothstep(-.02, .12, y));
        // lightning: the clouds flash
        col += uFlash * (.45 + .9 * n) * vec3(.6, .65, 1.) * smoothstep(-.05, .3, y);
        // stars only through gaps (barely, in rain)
        float st = step(.9985, h21(floor(d.xz / max(y, .05) * 300.))) * (1. - cl) * smoothstep(.15, .5, y) * (1. - uRain * .8);
        col += st * .6;
        // melt into the fog at the horizon
        col = mix(col, uFogCol, smoothstep(.16, -.02, y));
        col *= uSkyK;
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: BackSide,
    depthWrite: false,
  });
  const dome = new Mesh(new SphereGeometry(1000, 32, 16), m);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  return dome;
}
