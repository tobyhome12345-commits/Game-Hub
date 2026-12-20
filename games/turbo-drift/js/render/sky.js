// =============================================================
//  SKY — an overcast night: low clouds lit pink/violet from below by
//  the city, drifting slowly; lightning flashes light them up.
//  By day (uDay = 1): a clear blue sky, the sun (same direction as the
//  sun light + shadows: uSunDir), soft fair-weather clouds with grey
//  bellies and bright tops, and a pale haze at the horizon.
// =============================================================

import { Mesh, SphereGeometry, ShaderMaterial, BackSide } from 'three';

export function makeSky(U) {
  const m = new ShaderMaterial({
    uniforms: { uSkyK: U.uSkyK, uTime: U.uTime, uFlash: U.uFlash, uTop: U.uSkyTop, uHor: U.uSkyHor, uFogCol: U.uFogCol, uRain: U.uRain, uDay: U.uDay, uTung: U.uTung, uXmas: U.uXmas, uHuss: U.uHuss, uSunDir: U.uSunDir },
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
      uniform float uDay;
      uniform float uTung;
      uniform float uXmas;
      uniform float uHuss;
      uniform vec3 uSunDir;
      varying vec3 vD;
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + 1.), f.x), f.y); }
      float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++){ s += a * noise(p); p = p * 2.02 + 9.7; a *= .5; } return s; }
      vec3 daySky(vec3 d){
        float y = d.y;
        vec3 col = mix(uHor, uTop, pow(clamp(y, 0., 1.), .6));
        float sd = max(dot(d, uSunDir), 0.);
        col += vec3(1., .86, .66) * (pow(sd, 6.) * .2 + pow(sd, 48.) * .35);
        // fair-weather clouds on a high ceiling, drifting slowly
        vec2 c = d.xz / max(y + .08, .03) * .5 + vec2(uTime * .0035, uTime * .0012);
        float n = fbm(c);
        float n2 = fbm(c * 2.4 + 4.3);
        float cl = smoothstep(.5, .74, n) * smoothstep(0., .18, y);
        vec3 cc = mix(vec3(.62, .67, .76), vec3(1.12, 1.1, 1.05), smoothstep(.4, .8, n2 + (n - .5) * .6));
        cc += vec3(1., .9, .72) * pow(sd, 12.) * .7; // bright edges toward the sun
        cc *= mix(vec3(1.), vec3(1.2, .82, .78), uTung); // dawn: pink-gold clouds
        col = mix(col, cc, cl * .92);
        // the sun itself (dimmed when a cloud passes)
        col += mix(vec3(1., .96, .9), vec3(1., .62, .3), uTung) * smoothstep(.99955, .9999, sd) * 40. * (1. - cl * .85);
        col += vec3(1., .5, .25) * pow(sd, 4.) * .25 * uTung; // a big orange glow round the dawn sun
        // Christmas dusk: heavy snow clouds, stars peeking through the gaps
        col = mix(col, mix(cc * .45, col, .5), uXmas * .5);
        col += step(.9988, h21(floor(d.xz / max(y, .05) * 260.))) * smoothstep(.2, .5, y) * (1. - cl) * .9 * uXmas;
        // Huss Valley: party searchlights sweeping the dusk sky (everybody's out partying… except you)
        if (uHuss > .5) {
          float az = atan(d.x, d.z);
          for (int i = 0; i < 4; i++) {
            float fi = float(i);
            float bx = (az - sin(uTime * .3 + fi * 1.7) * 2.2 - fi * 1.4) * 14. / (1.2 - y); // (squared by hand: never pow() a negative)
            float beam = exp(-bx * bx) * smoothstep(-.02, .1, y) * (1. - smoothstep(.2, .8, y));
            col += vec3(1., .35 + .3 * sin(fi * 2.), .85) * beam * .35;
          }
          col += step(.9988, h21(floor(d.xz / max(y, .05) * 260.))) * smoothstep(.25, .55, y) * (1. - cl) * .6;
        }
        // haze at the horizon (= the fog colour, so the city melts into it)
        return mix(col, uFogCol, smoothstep(.12, -.02, y));
      }
      void main(){
        vec3 d = normalize(vD);
        if (uDay > .5) {
          gl_FragColor = vec4(daySky(d), 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return;
        }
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
