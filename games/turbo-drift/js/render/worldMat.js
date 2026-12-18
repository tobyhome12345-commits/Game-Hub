// =============================================================
//  WORLD MATERIAL — one shader draws the whole city
// =============================================================
//  Geometry is simple boxes and quads; this shader paints them:
//   • facades: glass towers, apartments, office ribbons, shop
//     fronts, warehouses, containers — windows lit at random by a
//     hash of (window, floor, building seed), so no two buildings
//     look the same. Far away the pattern melts into its average
//     colour (no shimmering).
//   • ground: asphalt with puddles, paving, kerbs, painted lines
//     (dashes / zebras / double lines are patterns, not geometry)
//   • neon + signs: emissive (bloom picks them up)
//  Lighting (no real lights = fast):
//   • a baked LIGHT MAP over the whole city (street lamps, shop
//     windows, signs) — sampled at the surface (+ along the normal)
//   • the car's HEADLIGHTS + tail glow, worked out per pixel
//   • wet ground: the light map sampled towards the camera gives
//     the classic long streaks of light on a rainy street, plus
//     the mirror image from the reflection pass (High quality)
//   • fog + lightning flashes
// =============================================================

import { ShaderMaterial, Vector2, Vector3, Vector4, Color, Matrix4 } from 'three';

export const LM_SCALE = 6; // light-map texel 1.0 = this much light (stored as sqrt)

export function sharedUniforms() {
  return {
    uTime: { value: 0 },
    uLm: { value: null },
    uLmRect: { value: new Vector3(-1600, -1600, 1 / 3200) },
    uCar: { value: new Vector4(0, 0, 0, 1) }, // x, z, forward x, forward z
    uHead: { value: new Vector4(1, 0.96, 0.9, 1) }, // colour, on
    uBrake: { value: 0 },
    uAmb: { value: new Color('#2c2a4a') },
    uFlash: { value: 0 },
    uFogCol: { value: new Color('#241a3e') },
    uFog: { value: new Vector2(120, 800) },
    uWet: { value: 1 },
    uSkyTop: { value: new Color('#07061a') },
    uSkyHor: { value: new Color('#5a2a6e') },
    uSigns: { value: null },
    uRefl: { value: null },
    uReflOn: { value: 0 },
    uReflMat: { value: new Matrix4() },
    uRes: { value: new Vector2(1, 1) },
    uRain: { value: 1 },
    uClip: { value: -1e9 }, // the mirror pass cuts away everything below the road
    uMirror: { value: 1 }, // how strong the mirror pass shows (vs. light-map streaks)
  };
}

const COMMON = /* glsl */ `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + 1.), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++){ s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
// 1 inside [a, b] (b > a, both in 0..1), filtered by w
float sbox(float x, float a, float b, float w){ w = max(w, 1e-4); return clamp((x - a) / w + .5, 0., 1.) - clamp((x - b) / w + .5, 0., 1.); }
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
`;

const VERT = /* glsl */ `
attribute vec4 aCol;
attribute vec2 aUv;
attribute vec4 aS;
varying vec3 vW;
varying vec3 vN;
varying vec4 vCol;
varying vec2 vUv;
varying vec4 vS;
#ifdef USE_INSTANCING
attribute vec4 aProp; // per instance: lit (1/0), seed, spare, spare
#endif
void main(){
  vec4 p = vec4(position, 1.);
  vec3 n = normal;
#ifdef USE_INSTANCING
  p = instanceMatrix * p;
  n = mat3(instanceMatrix) * n;
#endif
  vec4 w = modelMatrix * p;
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * n);
  vCol = vec4(pow(aCol.rgb, vec3(2.2)), aCol.a);
#ifdef USE_INSTANCING_COLOR
  vCol.rgb *= instanceColor;
#endif
  vUv = aUv;
  vS = aS;
#ifdef USE_INSTANCING
  vS.z *= aProp.x; // knocked-over lamps go dark
  vS.y = mod(vS.y + aProp.y * 255., 256.);
#endif
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform sampler2D uLm;
uniform vec3 uLmRect;
uniform vec4 uCar;
uniform vec4 uHead;
uniform float uBrake;
uniform vec3 uAmb;
uniform float uFlash;
uniform vec3 uFogCol;
uniform vec2 uFog;
uniform float uWet;
uniform vec3 uSkyTop;
uniform vec3 uSkyHor;
uniform sampler2D uSigns;
uniform sampler2D uRefl;
uniform float uReflOn;
uniform mat4 uReflMat;
uniform float uRain;
uniform float uClip;
uniform float uMirror;
varying vec3 vW;
varying vec3 vN;
varying vec4 vCol;
varying vec2 vUv;
varying vec4 vS;
${COMMON}

vec3 lmAt(vec2 xz){
  vec3 c = texture2D(uLm, (xz - uLmRect.xy) * uLmRect.z).rgb;
  return c * c * ${LM_SCALE.toFixed(1)};
}
// a light-source spot (alpha), tinted by the light colour there
vec3 srcAt(vec2 xz){
  vec4 t = texture2D(uLm, (xz - uLmRect.xy) * uLmRect.z, 1.6); // a blurrier level: smooth streaks
  vec3 c = t.rgb * t.rgb;
  return c / max(max(c.r, max(c.g, c.b)), .02) * t.a * t.a;
}
vec3 skyCol(vec3 d){
  float t = clamp(d.y, 0., 1.);
  return mix(uSkyHor, uSkyTop, pow(t, .45)) + uFlash * vec3(.5, .55, .9) * (1. - t * .5);
}

// ---- the car's lights ----
vec3 carLight(vec3 P, vec3 N){
  vec2 F = uCar.zw;
  vec2 R = vec2(F.y, -F.x);
  vec3 lp = vec3(uCar.x + F.x * 2.2, .7, uCar.y + F.y * 2.2);
  vec3 v = P - lp;
  float fd = dot(v.xz, F);
  float lat = abs(dot(v.xz, R));
  float horiz = 1. - smoothstep(.32, .78, lat / max(fd, .1));
  float vert = 1. - smoothstep(.015, .13, v.y / max(fd, .1));
  float fall = 1. / (1. + fd * fd * .0016) * smoothstep(.2, 1.5, fd);
  float nd = max(dot(N, -normalize(v)), 0.);
  vec3 head = uHead.rgb * uHead.w * 5.5 * horiz * vert * fall * nd * step(0., fd);
  // tail lights: a red glow behind the car
  vec2 tp = vec2(uCar.x, uCar.y) - F * 2.5;
  float td = length(P.xz - tp);
  vec3 tail = vec3(1., .05, .08) * (.25 + uBrake * .9) * (1. - smoothstep(0., 6., td)) * smoothstep(1.4, .2, P.y) ;
  return head + tail * max(N.y, .3);
}

vec3 cityLight(vec3 P, vec3 N){
  vec3 lm = lmAt(P.xz + N.xz * 1.6);
  float hf = exp(-max(P.y - .2, 0.) * .09);
  return lm * hf * mix(.55, 1., max(N.y, 0.));
}

// rain landing in puddles: little rings that spread and fade.
// Returns a tilt for the surface (pushes reflections around) + .z = ring brightness
vec3 rainRings(vec2 p, float t){
  vec3 g = vec3(0.);
  for (int L = 0; L < 2; L++){
    float sc = L == 0 ? 1.6 : 2.5;
    vec2 q = p * sc + float(L) * 7.31;
    vec2 c = floor(q);
    vec2 f = fract(q) - .5;
    float h = h21(c + float(L) * 3.1);
    vec2 o = (vec2(h21(c + 1.7), h21(c + 4.1)) - .5) * .36;
    float ph = fract(t * (.9 + h * .7) + h);
    vec2 d = f - o;
    float r = length(d);
    float x = (r - ph * .4) * 26.;
    float e = exp(-x * x) * (1. - ph) * (1. - ph);
    g.xy += d / max(r, 1e-3) * (-x) * e;
    g.z += e;
  }
  return g;
}

void main(){
  if (vW.y < uClip) discard;
  int st = int(vS.x + .5);
  float seed = floor(vS.y + .5) / 255.;
  float em = floor(vS.z + .5) / 16.;
  int pat = int(vS.w + .5);
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vW);
  vec3 alb = vCol.rgb;
  vec3 emis = vec3(0.);
  float glassK = 0.;   // sky / city reflection on glass
  float wetK = 0.;     // up-facing wet sheen
  vec2 uv = vUv;
  vec2 fw = fwidth(uv);

  if (st == 1) {
    // ---- glass tower: mullions + floor slabs, office lights by floor ----
    vec2 cs = vec2(1.6, 3.8);
    vec2 c = floor(uv / cs);
    vec2 f = fract(uv / cs);
    vec2 w = fw / cs;
    float far = smoothstep(.18, .5, max(w.x, w.y));
    float fr = h21(vec2(c.y, seed * 91.7));
    float chance = .1 + .72 * step(.62, fr);
    float lit = step(h21(c + seed * 17.3), chance);
    vec3 lc = mix(vec3(.72, .86, 1.), vec3(1., .8, .55), step(.68, h21(vec2(c.y * 3.1, seed * 5.))));
    float frame = 1. - sbox(f.x, .07, .97, w.x) * sbox(f.y, .14, .98, w.y);
    vec3 e = lit * lc * (.45 + .7 * f.y) * (1. - frame);
    vec3 eAvg = chance * lc * .6 * .88;
    emis = mix(e, eAvg, far) * .8;
    alb = mix(mix(vCol.rgb * .06, vCol.rgb * .3, frame), vCol.rgb * .1, far);
    glassK = mix(1. - frame, .85, far) * (1. - mix(lit, chance, far) * .7);
  } else if (st == 2) {
    // ---- apartments: punched windows, warm lights, blinds, AC units ----
    vec2 cs = vec2(3.4, 3.2);
    vec2 c = floor(uv / cs);
    vec2 f = fract(uv / cs);
    vec2 w = fw / cs;
    float far = smoothstep(.18, .5, max(w.x, w.y));
    float win = sbox(f.x, .24, .72, w.x) * sbox(f.y, .3, .82, w.y);
    float r = h21(c + seed * 13.1);
    float r2 = h21(c * 1.7 + seed * 3.3);
    float lit = step(.6, r);
    vec3 lc = r2 < .1 ? vec3(.35, .55, 1.) : r2 < .18 ? vec3(1., .4, .75) : mix(vec3(1., .66, .36), vec3(1., .84, .62), r2);
    float blinds = (r2 > .7) ? .55 + .45 * step(.5, fract(f.y * 9.)) : 1.;
    vec3 e = win * lit * lc * blinds * (.6 + .5 * f.y);
    float ac = (h21(c + 7.7 + seed) < .18) ? sbox(f.x, .76, .93, w.x) * sbox(f.y, .07, .24, w.y) : 0.;
    float slab = 1. - sbox(f.y, .05, 1.1, w.y) * .35;
    vec3 wall = vCol.rgb * .55 * slab;
    vec3 a = mix(wall, vec3(.012, .014, .02), win);
    a = mix(a, vec3(.09), ac);
    emis = mix(e, .4 * .55 * lc * .25, far) * .7;
    alb = mix(a, vCol.rgb * .4, far);
    glassK = win * (1. - lit) * .5 * (1. - far);
  } else if (st == 3) {
    // ---- office: ribbon windows + fins ----
    vec2 cs = vec2(4., 3.6);
    vec2 c = floor(uv / cs);
    vec2 f = fract(uv / cs);
    vec2 w = fw / cs;
    float far = smoothstep(.18, .5, max(w.x, w.y));
    float win = sbox(f.y, .3, .88, w.y);
    float fin = 1. - sbox(f.x, .04, 1.1, w.x);
    float seg = floor(uv.x / 12.);
    float lit = step(.55, h21(vec2(seg, c.y) + seed * 31.));
    vec3 lc = mix(vec3(.75, .9, 1.), vec3(1., .9, .7), h21(vec2(c.y, seed)));
    float pane = .55 + .45 * h21(vec2(floor(uv.x / 1.5), c.y) + seed * 7.);
    emis = mix(win * (1. - fin) * lit * lc * pane * .9, .45 * lc * .45, far) * .62;
    alb = mix(mix(vCol.rgb * .5, vec3(.015, .02, .03), win * (1. - fin)), vCol.rgb * .25, far);
    glassK = win * (1. - fin) * (1. - lit) * .7 * (1. - far);
  } else if (st == 4) {
    // ---- shop front (one bay; vCol = colour inside, pat 1 = shutter down) ----
    float w = fw.x * 2.;
    float pil = 1. - sbox(uv.x, .32, 99., w);
    float glassA = sbox(uv.y, .45, 3.15, fw.y * 2.) * (1. - pil);
    float strip = sbox(uv.y, 3.28, 3.42, fw.y * 2.) * (1. - pil);
    vec3 wall = vec3(.05, .05, .06);
    if (pat == 1) {
      float rib = .55 + .45 * step(.5, fract(uv.y * 7.));
      alb = mix(wall, vec3(.18, .19, .22) * rib, glassA);
      emis = strip * vCol.rgb * .4;
    } else {
      // inside: shelves, a bright ceiling, the odd silhouette
      float shelf = 1. - .5 * step(.8, fract(uv.y * 2.1)) * step(uv.y, 2.4);
      float dots = .7 + .3 * noise(uv * vec2(6., 3.) + seed * 40.);
      float grad = .55 + .45 * smoothstep(.4, 3.1, uv.y);
      vec3 inside = vCol.rgb * shelf * dots * grad;
      float person = step(h21(vec2(floor(uv.x / 1.3), seed)), .12) * sbox(fract(uv.x / 1.3), .4, .6, w) * sbox(uv.y, .45, 2.1, fw.y * 2.);
      inside *= 1. - person * .85;
      emis = (glassA * inside * .8 + strip * vCol.rgb * 2.) * em;
      alb = mix(wall, vec3(.01), glassA);
      glassK = glassA * .35;
    }
  } else if (st == 5) {
    // ---- warehouse: ribbed panels, roller doors, high windows ----
    float rib = .78 + .22 * sin(uv.x * 6.2832 * 2.2);
    float fd = fract(uv.x / 16.);
    float door = sbox(fd, .32, .68, fw.x / 16. * 2.) * sbox(uv.y, -1., 5., fw.y * 2.);
    float slat = .75 + .25 * step(.5, fract(uv.y * 4.));
    float hw = sbox(uv.y, 6.6, 7.4, fw.y * 2.) * sbox(fract(uv.x / 4.), .1, .9, fw.x / 4. * 2.);
    float lit = step(.6, h21(vec2(floor(uv.x / 4.), seed * 9.)));
    alb = vCol.rgb * .5 * rib;
    alb = mix(alb, vec3(.16, .16, .17) * slat, door);
    alb = mix(alb, vec3(.01), hw);
    emis = hw * lit * vec3(1., .85, .6) * .9;
  } else if (st == 6) {
    // ---- roof: gravel ----
    alb = vCol.rgb * (.25 + .2 * noise(vW.xz * 1.7)) ;
  } else if (st == 7) {
    // ---- paving slabs (world xz); pat 1 = big plaza slabs ----
    float sz = pat == 1 ? 2.4 : 1.1;
    vec2 q = vW.xz / sz;
    vec2 f = fract(q);
    vec2 w = fwidth(q) * 1.5;
    float gap = 1. - sbox(f.x, .04, .96, w.x) * sbox(f.y, .04, .96, w.y);
    float t = .8 + .25 * h21(floor(q));
    alb = vCol.rgb * t * (1. - gap * .45) * (.85 + .3 * noise(vW.xz * .6));
    wetK = .55 + .3 * gap;
  } else if (st == 8) {
    // ---- asphalt ----
    float n1 = noise(vW.xz * 5.3);
    float n2 = fbm(vW.xz * .12);
    alb = vec3(.07, .07, .085) * (.6 + .5 * n1) * (.75 + .5 * n2);
    float patch2 = smoothstep(.62, .66, fbm(vW.xz * .045 + 3.));
    alb = mix(alb, vec3(.04, .04, .05), patch2);
    float puddle = smoothstep(.56, .64, fbm(vW.xz * .06 + 11.));
    wetK = .55 + .45 * puddle;
    alb *= 1. - puddle * .35;
  } else if (st == 9) {
    // ---- road paint: pat 0 solid, 1 dashed, 2 zebra, 3 double line ----
    float m = 1.;
    if (pat == 1) m = sbox(fract(uv.x / 9.), .0, .38, fw.x / 9. * 2.);
    if (pat == 2) m = sbox(fract(uv.x / 1.25), .0, .55, fw.x / 1.25 * 2.);
    if (pat == 3) { float v = uv.y; m = sbox(v, 0., .16, fw.y * 2.) + sbox(v, .34, .5, fw.y * 2.); }
    float worn = .65 + .35 * noise(vW.xz * 3.);
    if (m < .02) discard;
    alb = vCol.rgb * worn * m;
    wetK = .6;
  } else if (st == 10) {
    // ---- neon tube / light (pat 1 = flicker) ----
    float fl = 1.;
    if (pat == 1) fl = step(.18, h21(vec2(floor(uTime * 9.), seed * 99.))) * .8 + .2;
    if (pat == 2) fl = .55 + .45 * sin(uTime * 3. + seed * 40.);
    emis = vCol.rgb * em * fl;
    alb = vCol.rgb * .1;
  } else if (st == 11) {
    // ---- sign / billboard from the atlas (uv = atlas uv) ----
    vec4 t = texture2D(uSigns, uv);
    float fl = 1.;
    if (pat == 1) fl = step(.08, h21(vec2(floor(uTime * 12.), seed * 7.))) * .85 + .15;
    emis = t.rgb * em * fl * vCol.rgb;
    alb = vec3(.02);
  } else if (st == 12) {
    // ---- grass ----
    alb = vec3(.05, .11, .06) * (.6 + .6 * fbm(vW.xz * .4)) * (.8 + .4 * noise(vW.xz * 6.));
    wetK = .25;
  } else if (st == 13) {
    // ---- sea ----
    alb = vec3(.004, .01, .02);
    wetK = 1.;
  } else if (st == 14) {
    // ---- shipping container: ribs, rust, door bars on the ends ----
    float rib = .72 + .28 * smoothstep(-.3, .3, sin(uv.x * 6.2832 * 3.));
    float rust = smoothstep(.55, .8, fbm(uv * vec2(.5, 1.2) + seed * 20.));
    alb = vCol.rgb * .55 * rib;
    alb = mix(alb, vec3(.12, .06, .03), rust * .6);
    float band = 1. - sbox(fract(uv.y / 2.6), .03, .97, fw.y / 2.6 * 2.);
    alb *= 1. - band * .5;
  } else if (st == 15) {
    // ---- kerb / concrete ----
    alb = vCol.rgb * (.75 + .25 * noise(vW.xz * 4. + vW.y * 3.));
    wetK = .4;
  } else if (st == 16) {
    // ---- awning: stripes along u ----
    float s2 = step(.5, fract(uv.x / 1.1));
    alb = mix(vCol.rgb, vec3(.85), s2 * .7) * .7;
    emis = alb * .08;
  } else if (st == 17) {
    // ---- tree leaves (soft, lit from below by the street) ----
    alb = vCol.rgb * (.65 + .5 * noise(vW.xz * 2. + vW.y * 2.));
  } else if (st == 18) {
    // ---- painted metal (poles, bins…) ----
    alb = vCol.rgb * .6;
    wetK = .2;
  }

  // ---- lighting ----
  vec3 L = uAmb * (.45 + .55 * max(N.y, 0.)) * (st == 17 ? 1.4 : 1.);
  L += cityLight(vW, N);
  L += carLight(vW, N);
  L += uFlash * vec3(.55, .6, .95) * (.25 + .75 * max(N.y, 0.));
  vec3 col = alb * L + emis;

  // ---- glass: sky + city glow reflection (fresnel) ----
  if (glassK > 0.) {
    vec3 R = reflect(-V, N);
    float fres = .06 + .94 * pow(1. - max(dot(N, V), 0.), 5.);
    vec3 sky = skyCol(R);
    vec3 street = lmAt(vW.xz + R.xz * 18.) * .12 * step(R.y, 0.);
    col += (sky * .6 + street) * glassK * (.35 + fres);
  }

  // ---- wet ground: sky sheen + long light streaks towards the camera + mirror pass ----
  if (N.y > .7 && wetK > 0.) {
    float wk = wetK * uWet;
    float ndv = max(dot(N, V), 0.);
    float fres = .04 + .96 * pow(1. - ndv, 5.);
    col *= 1. - wk * .45;
    // rain ripples wobble everything that reflects
    vec2 rip = vec2(noise(vW.xz * 2.3 + uTime * 1.7), noise(vW.xz * 2.3 - uTime * 1.3)) - .5;
    vec2 toCam = cameraPosition.xz - vW.xz;
    float dc = length(toCam);
    vec3 rings = vec3(0.);
    if (dc < 40. && uRain > .01) rings = rainRings(vW.xz, uTime) * (1. - smoothstep(18., 40., dc)) * uRain;
    rip = (rip * .6 + rings.xy * .5) * uRain;
    vec2 dir = toCam / max(dc, .01);
    vec3 streak = vec3(0.);
    // a lamp's mirror image lands on the road BETWEEN you and the lamp: this
    // spot reflects what stands ~1–4× its distance further away (camera
    // height vs lamp height); a rough wet road smears that into a streak
    for (int k = 0; k < 8; k++) {
      float t = dc * (.35 + float(k) * .44) + 1.;
      streak += srcAt(vW.xz - dir * t + rip * (.4 + t * .012)) * (1. - float(k) * .1);
    }
    streak *= .75 * (.3 + fres) * wk;
    vec3 refl = skyCol(reflect(-V, N)) * .16 * fres;
    if (uReflOn > .5) {
      vec4 rp = uReflMat * vec4(vW, 1.);
      vec2 ruv = clamp(rp.xy / rp.w + rip * .03 * wk, .001, .999);
      vec3 m = texture2D(uRefl, ruv, 1.2 - wk).rgb; // dry-ish ground = blurrier
      refl = mix(refl, m * (.12 + fres * .62), uMirror);
      streak *= 1. - .45 * uMirror;
    }
    col += refl * wk + streak + rings.z * (skyCol(vec3(0., 1., 0.)) * .25 + lmAt(vW.xz) * .06) * wk;
  }

  // ---- fog ----
  float d = length(vW - cameraPosition);
#ifdef FAR_FOG
  d *= .38;
#endif
  float fogK = smoothstep(uFog.x, uFog.y, d);
  fogK = 1. - (1. - fogK) * (1. - fogK);
  vec3 fogC = uFogCol + lmAt(vW.xz) * .02 + uFlash * vec3(.2, .22, .35);
  col = mix(col, fogC, fogK);
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function worldMaterial(U, opts = {}) {
  const m = new ShaderMaterial({
    uniforms: U,
    vertexShader: VERT,
    fragmentShader: FRAG,
    defines: opts.farFog ? { FAR_FOG: 1 } : {},
  });
  m.extensions = { derivatives: true };
  return m;
}
