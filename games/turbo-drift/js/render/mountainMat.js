// =============================================================
//  MOUNTAIN MATERIAL — one shader for everything on Mt. Hayate
// =============================================================
//  The land, the road, rails, houses, poles, trees… all use this one
//  ShaderMaterial (so the static world can be merged into a few big
//  tiles). Every vertex carries:
//   aCol  (bytes) rgb = albedo (sRGB), a = KIND (what it is: below)
//   aExt  (bytes) rgb = baked night light (sqrt-encoded, × LIT_K),
//                 a   = glow × 16 (windows / lamps / signs at night)
//   aUv   (float) road: metres across / along; walls etc: free use
//  Light: by day the sun (+ the shared sun shadow map from sun.js),
//  sky and ground bounce; by night moonlight, the baked lamp light,
//  the car's headlights (the car's height = uCarY: it's hilly here)
//  and lightning; the wet road reflects the sky and shows the same
//  puddles the physics uses (puddleAt). Fog = the city's fog.
// =============================================================

import { ShaderMaterial, DoubleSide } from 'three';
import { COMMON } from './worldMat.js';

export const KIND = {
  plain: 0,
  land: 1,
  road: 2,
  water: 3,
  glass: 4, // windows: glow at night (aExt.a), sky by day
  leaf: 5, // tree crowns: soft light, sway in the wind
  metal: 6, // glossy (rails, mirrors, vending machines)
  reflector: 7, // delineators: light up in your headlights
  lamp: 8, // always glows (lamp heads, signs)
  trunk: 9,
  paddy: 10, // flooded rice field: water + rows of shoots
  roof: 11, // tiled roof: rows
  wood: 12, // planks
  stone: 13, // stone wall blocks
  concrete: 14,
  blink: 15, // a red warning light that blinks (masts)
  canvas: 16, // fabric (awnings, flags): soft, two-sided
};
export const LIT_K = 3; // baked light byte 255 = this much light

const VERT = /* glsl */ `
attribute vec4 aCol;
attribute vec4 aExt;
attribute vec2 aUv;
uniform float uTime;
varying vec3 vW;
varying vec3 vN;
varying vec4 vCol;
varying vec4 vExt;
varying vec2 vUv;
void main(){
  vec4 p = vec4(position, 1.);
  vec3 n = normal;
  float kind = floor(aCol.a * 255. + .5);
#ifdef USE_INSTANCING
  // trees sway: more at the top (local y), each tree on its own beat
  if (kind == 5.) {
    float ph = instanceMatrix[3].x * .13 + instanceMatrix[3].z * .17;
    float h = max(position.y, 0.);
    p.x += sin(uTime * 1.3 + ph) * .012 * h * h;
    p.z += cos(uTime * 1.1 + ph * 1.3) * .01 * h * h;
  }
  p = instanceMatrix * p;
  n = mat3(instanceMatrix) * n;
#endif
  vec4 w = modelMatrix * p;
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * n);
  vCol = vec4(pow(aCol.rgb, vec3(2.2)), kind);
#ifdef USE_INSTANCING_COLOR
  vCol.rgb *= instanceColor;
#endif
  vExt = aExt;
  vUv = aUv;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec4 uCar;
uniform float uCarY;
uniform vec4 uHead;
uniform float uBrake;
uniform vec3 uAmb;
uniform float uFlash;
uniform vec3 uFogCol;
uniform vec2 uFog;
uniform float uWet;
uniform float uRain;
uniform vec3 uSkyTop;
uniform vec3 uSkyHor;
uniform float uDay;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uBounce;
uniform sampler2DShadow uShadow;
uniform mat4 uShadowMat;
uniform vec4 uShadowP;
varying vec3 vW;
varying vec3 vN;
varying vec4 vCol;
varying vec4 vExt;
varying vec2 vUv;
${COMMON}

vec3 skyCol(vec3 d){
  float t = clamp(d.y, 0., 1.);
  return mix(uSkyHor, uSkyTop, pow(t, .45)) + uFlash * vec3(.5, .55, .9) * (1. - t * .5);
}
// the car's headlights (from the car's own height) + a red glow behind it
vec3 carLight(vec3 P, vec3 N){
  vec2 F = uCar.zw;
  vec2 R = vec2(F.y, -F.x);
  vec3 lp = vec3(uCar.x + F.x * 2.2, uCarY + .7, uCar.y + F.y * 2.2);
  vec3 v = P - lp;
  float fd = dot(v.xz, F);
  float lat = abs(dot(v.xz, R));
  float horiz = 1. - smoothstep(.32, .78, lat / max(fd, .1));
  float vert = 1. - smoothstep(.06, .2, abs(v.y + fd * .02) / max(fd, .1));
  float fall = 1. / (1. + fd * fd * .0016) * smoothstep(.2, 1.5, fd);
  float nd = max(dot(N, -normalize(v)), 0.);
  vec3 head = uHead.rgb * uHead.w * 5.5 * horiz * vert * fall * nd * step(0., fd);
  vec2 tp = vec2(uCar.x, uCar.y) - F * 2.5;
  float td = length(P.xz - tp);
  vec3 tail = vec3(1., .05, .08) * (.13 + uBrake * .8) * (1. - uDay) * (1. - smoothstep(0., 4.5, td)) * (1. - smoothstep(.2, 1.6, abs(P.y - uCarY)));
  return head + tail * max(N.y, .3);
}
float sunShadow(vec3 P, vec3 N){
  if (uShadowP.x < .5) return 1.;
  float ndl = dot(N, uSunDir);
  vec3 q = P + N * uShadowP.z * (1.2 + 2.2 * (1. - abs(ndl))) + uSunDir * .08;
  vec3 c = (uShadowMat * vec4(q, 1.)).xyz;
  vec2 e = min(c.xy, 1. - c.xy);
  float edge = smoothstep(0., .08, min(e.x, e.y));
  if (edge <= 0. || c.z >= 1.) return 1.;
  float t = uShadowP.y;
  float s = 0.;
  for (int i = -1; i <= 1; i++)
    for (int j = -1; j <= 1; j++) s += texture(uShadow, vec3(c.xy + vec2(float(i), float(j)) * t, c.z));
  return mix(1., s / 9., edge);
}

void main(){
  float kind = floor(vCol.a + .5); // (rounded: an interpolated 2.0 can arrive as 1.99999)
  vec3 P = vW;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 toCam = cameraPosition - P;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 1e-3);
  vec3 alb = vCol.rgb;
  bool day = uDay > .5;
  float wetUp = day ? 0. : uWet * smoothstep(.55, .9, N.y); // (rain wets what faces the sky)
  float gloss = 0.; // 0 matte … 1 mirror-ish
  float glow = vExt.a * 16.;
  vec3 emit = vec3(0.);
  float aa = clamp(dist * .002, 0., 1.); // (fine detail fades with distance: no shimmer)

  if (kind == 1.) {
    // the land: mottled grass, rock strata on steep faces, darker in the folds
    float n1 = fbm(mod(P.xz * .45, 64.));
    float n2 = noise(mod(P.xz * 3.1, 256.));
    alb *= .82 + .3 * n1 + (n2 - .5) * .14 * (1. - aa);
    float steep = 1. - N.y;
    float strata = sin(P.y * 2.3 + fbm(mod(P.xz * .12, 64.)) * 9.) * .5 + .5;
    vec3 rock = vec3(.31, .29, .26) * (.75 + .35 * strata) * (.85 + .3 * n1);
    alb = mix(alb, rock, smoothstep(.36, .7, steep));
    gloss = wetUp * .35;
  } else if (kind == 2.) {
    // the road: asphalt grain, worn wheel tracks, paint
    float u = vUv.x;
    float np = step(1e5, vUv.y); // (no passing: + 1e5 on the distance along)
    float v = vUv.y - np * 1e5;
    float g = mix(noise(mod(P.xz * 3.5, 256.)), .5, aa) * .45 + noise(mod(P.xz * 1.3, 256.)) * .55;
    alb = vec3(.075, .075, .08) * (.84 + .3 * g);
    float tracks = exp(-pow((abs(u) - 2.3) / .6, 2.)) + exp(-pow((abs(u) - .9) / .5, 2.)) * .6;
    alb *= 1. - .12 * tracks;
    float fw = max(fwidth(u), .01);
    // edge lines (white), centre line: dashed white, solid yellow where vUv says "no passing"
    float edge = sbox(abs(u), 4.05, 4.2, fw);
    float dash = step(fract(v / 8.), .45);
    vec3 paint = vec3(.78, .78, .74);
    alb = mix(alb, paint, edge * .9);
    alb = mix(alb, paint, sbox(abs(u), 0., .08, fw) * dash * .9 * (1. - np));
    alb = mix(alb, vec3(.85, .62, .12), sbox(abs(u), .07, .19, fw) * .9 * np);
    // drift marks on the bends: dark arcs in the outer half
    float rub = smoothstep(.55, .9, noise(vec2(u * 1.7, mod(v * .06, 256.)) + 3.)) * smoothstep(1., 3.5, abs(u)) * .35;
    alb *= 1. - rub;
    gloss = day ? .03 : uWet * .55;
    if (!day && uWet > 0.) {
      float pd = puddleAt(P.xz);
      gloss = mix(gloss, .92, pd * uWet);
      alb *= 1. - pd * .5;
    }
  } else if (kind == 3.) {
    // lake water: deep colour + sky reflection + ripples
    vec2 q = mod(P.xz * .25, 64.) + vec2(mod(uTime * .05, 64.), mod(uTime * .03, 64.));
    vec3 rn = normalize(vec3((noise(q * 2.) + noise(q * 5.1 + 3.) - 1.) * .045, 1., (noise(q * 2. + 7.) + noise(q * 4.7 + 9.) - 1.) * .045));
    N = rn;
    alb = day ? vec3(.04, .09, .1) : vec3(.01, .015, .02);
    gloss = .95;
  } else if (kind == 10.) {
    // a flooded rice paddy: water + rows of green shoots
    float rows = smoothstep(.35, .5, abs(fract(vUv.x * 1.6) - .5));
    float shoots = rows * step(.4, noise(mod(P.xz * 6., 256.))) * (1. - aa);
    alb = mix(vec3(.05, .08, .07), alb, shoots * .9 + .1);
    gloss = .85 * (1. - shoots);
  } else if (kind == 11.) {
    // roof tiles: rows down the slope
    alb *= .82 + .25 * smoothstep(.2, .45, abs(fract(vUv.y * 3.3) - .5)) * (1. - aa);
    gloss = wetUp * .4;
  } else if (kind == 12.) {
    alb *= .85 + .2 * noise(vec2(vUv.x * .7, vUv.y * 9.)) + .1 * step(.92, fract(vUv.y * 5.));
  } else if (kind == 13.) {
    // stone wall: offset blocks
    vec2 b = vUv * vec2(2.2, 3.4);
    b.x += step(1., mod(floor(b.y), 2.)) * .5;
    vec2 f = abs(fract(b) - .5);
    float mortar = smoothstep(.43, .48, max(f.x, f.y));
    alb *= (.8 + .3 * h21(floor(b))) * (1. - mortar * .45);
  } else if (kind == 14.) {
    alb *= .9 + .15 * noise(mod(P.xz * 2. + P.y * 3., 256.));
  } else if (kind == 6.) {
    gloss = .6;
  } else if (kind == 4.) {
    gloss = .7;
  }

  // ---- light ----
  vec3 L;
  if (day) {
    float ndl = max(dot(N, uSunDir), 0.);
    float sh = ndl > 0. ? sunShadow(P, N) : 0.;
    float soft = kind == 5. ? .55 : 1.; // (leaves: light wraps round)
    L = uSunCol * (kind == 5. ? (dot(N, uSunDir) * .5 + .5) * .8 : ndl) * sh * soft
      + uAmb * (.62 + .38 * N.y) + uBounce * clamp(.4 - N.y * .6, 0., 1.);
  } else {
    vec3 lit = vExt.rgb * vExt.rgb * ${LIT_K.toFixed(1)};
    L = uAmb * (.42 + .3 * N.y) + lit + carLight(P, N) + uFlash * vec3(.6, .65, 1.) * (.3 + .7 * max(N.y, 0.));
  }
  vec3 col = alb * L;

  // ---- glossy / wet: reflect the sky (and at night the lamps) ----
  if (gloss > 0.) {
    vec3 R = reflect(-V, N);
    float fres = .04 + .96 * pow(1. - max(dot(N, V), 0.), 5.);
    vec3 env = skyCol(R) * (day ? 1. : .6);
    if (!day) env += vExt.rgb * vExt.rgb * ${LIT_K.toFixed(1)} * .5 + carLight(P, N) * .15;
    col = mix(col, env, clamp(fres * gloss + gloss * .12, 0., 1.));
    if (day) col += uSunCol * pow(max(dot(R, uSunDir), 0.), 120. * gloss + 8.) * gloss * .8 * sunShadow(P, N);
  }

  // ---- glowing things ----
  if (!day) {
    if (kind == 4.) emit += alb * glow * 2.2; // lit windows
    else emit += alb * glow * 1.6;
  } else emit += alb * glow * (kind == 8. ? .6 : 0.); // (by day a lamp is just a pale bulb)
  if (kind == 8.) emit += alb * (day ? .25 : 1.6);
  if (kind == 15.) emit += alb * 6. * step(.5, fract(uTime * .7 + P.x * .01)) * (day ? .4 : 1.);
  if (kind == 7.) {
    // delineators shine back at your headlights (retro-reflectors)
    vec2 F = uCar.zw;
    vec3 lp = vec3(uCar.x + F.x * 2.2, uCarY + .7, uCar.y + F.y * 2.2);
    vec3 v = P - lp;
    float fd = dot(v.xz, F);
    float lat = abs(dot(v.xz, vec2(F.y, -F.x)));
    float inBeam = step(0., fd) * (1. - smoothstep(.35, .8, lat / max(fd, .1))) / (1. + fd * fd * .0004);
    emit += alb * (inBeam * uHead.w * 6. + (day ? 0. : .08));
  }
  col += emit;

  // ---- fog ----
  float fogK = smoothstep(uFog.x, uFog.y, dist);
  fogK = (1. - (1. - fogK) * (1. - fogK)) * .96;
  vec3 fogC = uFogCol + uFlash * vec3(.2, .22, .35);
  col = mix(col, fogC, fogK);
  gl_FragColor = vec4(max(col, 0.), 1.);
}
`;

export function mountainMaterial(U, { side } = {}) {
  const uniforms = {};
  for (const k of ['uTime', 'uCar', 'uCarY', 'uHead', 'uBrake', 'uAmb', 'uFlash', 'uFogCol', 'uFog', 'uWet', 'uRain', 'uSkyTop', 'uSkyHor', 'uDay', 'uSunDir', 'uSunCol', 'uBounce', 'uShadow', 'uShadowMat', 'uShadowP']) uniforms[k] = U[k];
  const m = new ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: side ?? 0 });
  m.extensions = { derivatives: true };
  return m;
}
export const TWO_SIDED = DoubleSide;
