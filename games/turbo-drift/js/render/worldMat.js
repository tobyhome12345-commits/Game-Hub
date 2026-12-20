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
//  SUNNY DAY (uDay = 1): the same city in the sun instead — sun +
//  sky light (+ light bounced off the street), real sun shadows from
//  the shadow pass (sun.js), daylight-dim rooms behind sky-reflecting
//  glass, neon / lamps / LED walls turned down, dry roads (only the sea
//  and canals still mirror the sky), haze instead of night fog.
// =============================================================

import { ShaderMaterial, Vector2, Vector3, Vector4, Color, Matrix4 } from 'three';

// where the sun is (a unit vector TOWARDS it): high in the south-west, so
// shadows fall diagonally across the street grid
export const SUN_DIR = new Vector3(-0.45, 0.8, 0.55).normalize();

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
    uFogCol: { value: new Color('#14132a') },
    uFog: { value: new Vector2(120, 800) },
    uWet: { value: 1 },
    uSkyTop: { value: new Color('#04040b') },
    uSkyHor: { value: new Color('#2a1a48') },
    uSigns: { value: null },
    uRefl: { value: null },
    uReflOn: { value: 0 },
    uReflMat: { value: new Matrix4() },
    uRes: { value: new Vector2(1, 1) },
    uRain: { value: 1 },
    uClip: { value: -1e9 }, // the mirror pass cuts away everything below the road
    uMirror: { value: 1 }, // how strong the mirror pass shows (vs. light-map streaks)
    uSkyK: { value: 1 }, // sky brightness (dimmer while drawing the mirror: the road shows neon, not clouds)
    // ---- sunny day ----
    uDay: { value: 0 }, // 0 = neon night, 1 = sunny day
    uTung: { value: 0 }, // 1 = Tung Tung Town (on top of uDay): wooden city, plank roads, dawn light
    uHuss: { value: 0 }, // 1 = Huss Valley (on top of uDay): a party town at dusk, running-track roads, disco lights
    uHall: { value: 0 }, // 1 = Pumpkin Hollow (on top of uDay): a Halloween town under the moon, leafy roads, flickering lanterns
    uXmas: { value: 0 }, // 1 = Christmas Town (on top of uDay): snow, festive paint, twinkling lights at dusk
    uSunDir: { value: SUN_DIR.clone() },
    uSunCol: { value: new Color(1, 0.93, 0.82).multiplyScalar(3) },
    uBounce: { value: new Color(0.3, 0.28, 0.25) }, // sunlight bounced up off the street
    uShadow: { value: null }, // the sun's depth map (sun.js), compared in hardware
    uShadowMat: { value: new Matrix4() },
    uShadowP: { value: new Vector4(0, 1 / 2048, 0.15, 0) }, // on, texel (uv), texel (m), spare
  };
}

export const COMMON = /* glsl */ `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + 1.), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++){ s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
// 1 inside [a, b] (b > a, both in 0..1), filtered by w
float sbox(float x, float a, float b, float w){ w = max(w, 1e-4); return clamp((x - a) / w + .5, 0., 1.) - clamp((x - b) / w + .5, 0., 1.); }
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
// standing water on the road: big irregular puddles (0 dry … 1 deep).
// THE SAME function as puddleAt() in core/surface.js (the physics: grip, drag, aquaplaning), so keep them in step.
// (its own hash with small multipliers, so the GPU's 32-bit floats give the same puddles as the CPU)
float ph(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float pn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(ph(i), ph(i + vec2(1., 0.)), f.x), mix(ph(i + vec2(0., 1.)), ph(i + 1.), f.x), f.y); }
float pfbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++){ s += a * pn(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
float puddleAt(vec2 p){
  float m = pfbm(p * .13 + 11.) + (pn(p * 1.1) - .5) * .06 + (pn(p * .03 + 4.) - .5) * .14;
  return smoothstep(.585, .615, m);
}
// interleaved gradient noise: a per-pixel jitter (turns stepped blur taps into a smooth streak)
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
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
uniform float uDay;
uniform float uTung;
uniform float uXmas;
uniform float uHuss;
uniform float uHall;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uBounce;
uniform sampler2DShadow uShadow;
uniform mat4 uShadowMat;
uniform vec4 uShadowP;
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
  vec4 t = texture2D(uLm, (xz - uLmRect.xy) * uLmRect.z, .7); // a slightly blurrier level: smooth streaks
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
  vec3 tail = vec3(1., .05, .08) * (.13 + uBrake * .8) * (1. - uDay * .85) * (1. - smoothstep(0., 4.5, td)) * smoothstep(1.4, .2, P.y);
  return head + tail * max(N.y, .3);
}

// ---- the sun's shadow: 1 = in the sun, 0 = in shadow ----
//  The lookup point is pushed out along the normal (more on faces turned
//  away from the sun) and a little toward the sun, so surfaces never
//  shadow themselves. 3×3 hardware-compared taps (each one bilinear) =
//  soft edges. Fades out at the edge of the shadow map.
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
// daytime colours: real materials, not neon-night tints (less saturated
// pavements, roofs and glass; teal trees turn a natural green)
vec3 dayCol(vec3 c, int st){
  float l = dot(c, vec3(.2126, .7152, .0722));
  bool wall = st == 0 || st == 2 || st == 3 || st == 5;
  float k = st == 7 || st == 15 ? .3 : st == 6 ? .4 : st == 1 ? .55 : wall ? .72 : st == 14 || st == 18 ? .85 : 1.;
  c = mix(vec3(l), c, k);
  // night palettes use very dark paint (neon does the work); in the sun
  // walls get everyday brick / plaster / concrete brightness instead
  if (wall) c *= max(l, .06 + .5 * l) / max(l, .002);
  if (st == 17 && c.g > c.r) { c.b = min(c.b, c.g * .32); c.r = max(c.r, c.g * .42); } // natural leaf green
  return c;
}

// Tung Tung Town: the whole city is carved from wood. Walls pick a timber
// (pale pine, honey teak, dark walnut, cream-washed planks) from their
// own colour, roofs are straw, pavements light boards, metal is bronze
vec3 tungCol(vec3 c, int st){
  float l = dot(c, vec3(.2126, .7152, .0722));
  float h = fract(c.r * 13.1 + c.g * 7.7 + c.b * 3.3);
  vec3 wood = h < .3 ? vec3(.56, .36, .19) : h < .55 ? vec3(.44, .24, .11) : h < .8 ? vec3(.24, .13, .07) : vec3(.72, .6, .44);
  bool wall = st == 0 || st == 2 || st == 3 || st == 5;
  if (wall || st == 14) return wood * (.75 + .5 * clamp(l * 2., 0., 1.));
  if (st == 6) return vec3(.52, .4, .2); // straw
  if (st == 7 || st == 15) return vec3(.6, .45, .28) * (.85 + .3 * l);
  if (st == 16) return mix(vec3(.75, .2, .12), vec3(.9, .55, .15), h); // red + saffron cloth
  if (st == 17) return mix(vec3(.85, .45, .12), vec3(.7, .22, .1), h); // autumn leaves
  if (st == 18) return vec3(.42, .27, .13); // bronze + oiled wood
  if (st == 10) return mix(c, vec3(1., .55, .2), .65); // lanterns: warm amber
  return c;
}
// Christmas Town: festive paint (brick red, pine green, cream, gingerbread),
// snowy roofs + pavements, red / green / gold lights, candy-stripe awnings
vec3 xmasCol(vec3 c, int st){
  float l = dot(c, vec3(.2126, .7152, .0722));
  float h = fract(c.r * 13.1 + c.g * 7.7 + c.b * 3.3);
  bool wall = st == 0 || st == 2 || st == 3 || st == 5;
  if (wall) return (h < .3 ? vec3(.46, .1, .08) : h < .5 ? vec3(.1, .26, .15) : h < .8 ? vec3(.74, .68, .56) : vec3(.48, .28, .15)) * (.8 + .4 * clamp(l * 2., 0., 1.));
  if (st == 6 || st == 7 || st == 15) return vec3(.86, .89, .96); // snow
  if (st == 16) return h < .5 ? vec3(.8, .1, .1) : vec3(.1, .45, .2);
  if (st == 17) return vec3(.07, .26, .13); // pine
  if (st == 10) return h < .33 ? vec3(1., .14, .1) : h < .66 ? vec3(.2, 1., .35) : vec3(1., .78, .3);
  return dayCol(c, st);
}
// Huss Valley: party paint (hot pink, deep purple, teal, midnight), blue track pavements, white kerbs
vec3 hussCol(vec3 c, int st){
  float l = dot(c, vec3(.2126, .7152, .0722));
  float h = fract(c.r * 13.1 + c.g * 7.7 + c.b * 3.3);
  bool wall = st == 0 || st == 2 || st == 3 || st == 5;
  if (wall || st == 14) return (h < .3 ? vec3(.5, .08, .3) : h < .55 ? vec3(.2, .08, .38) : h < .8 ? vec3(.05, .28, .3) : vec3(.1, .09, .16)) * (.8 + .4 * clamp(l * 2., 0., 1.));
  if (st == 6) return vec3(.12, .1, .16);
  if (st == 7) return vec3(.08, .17, .42); // blue running track
  if (st == 15) return vec3(.85, .85, .9);
  if (st == 16) return h < .5 ? vec3(1., .25, .65) : vec3(.15, .9, 1.);
  return dayCol(c, st);
}
// Pumpkin Hollow: spooky paint (charcoal stone, deep purple, moss green, rotting timber), slate roofs,
// cobbled pavements, orange / purple / poison-green lights
vec3 hallCol(vec3 c, int st){
  float l = dot(c, vec3(.2126, .7152, .0722));
  float h = fract(c.r * 13.1 + c.g * 7.7 + c.b * 3.3);
  bool wall = st == 0 || st == 2 || st == 3 || st == 5;
  if (wall || st == 14) return (h < .3 ? vec3(.17, .16, .17) : h < .55 ? vec3(.2, .1, .26) : h < .8 ? vec3(.11, .16, .1) : vec3(.24, .15, .09)) * (.8 + .4 * clamp(l * 2., 0., 1.));
  if (st == 6) return vec3(.08, .07, .1); // slate
  if (st == 7) return vec3(.2, .19, .19); // cobbles
  if (st == 15) return vec3(.28, .26, .26);
  if (st == 16) return h < .5 ? vec3(.85, .38, .06) : vec3(.3, .1, .4);
  if (st == 17) return vec3(.5, .2, .05);
  if (st == 10) return h < .45 ? vec3(1., .5, .1) : h < .75 ? vec3(.62, .25, 1.) : vec3(.4, 1., .25);
  return dayCol(c, st);
}
// fallen autumn leaves scattered over a surface: rgb = leaf colour, a = how much leaf is here
vec4 leaves(vec2 p, float dens){
  vec2 q = p * 2.4;
  vec2 id = floor(q);
  vec2 f = fract(q) - .5;
  float hh = h21(id);
  float a = hh * 6.2832;
  f = mat2(cos(a), -sin(a), sin(a), cos(a)) * f;
  float e = length(f * vec2(1., 2.1));
  float patchK = smoothstep(.3, .65, fbm(p * .07 + 11.));
  float on = step(1. - dens * (.35 + .65 * patchK), fract(hh * 7.3));
  float k = (1. - smoothstep(.27, .33, e)) * on;
  float c = h21(id + 3.7);
  vec3 col = c < .4 ? vec3(.5, .16, .03) : c < .7 ? vec3(.55, .34, .04) : c < .88 ? vec3(.34, .07, .03) : vec3(.24, .15, .07);
  return vec4(col * (.75 + .4 * h21(id + 9.1)), k);
}
vec3 rainbow(float t){ return clamp(abs(fract(t + vec3(0., .667, .333)) * 6. - 3.) - 1., 0., 1.); }
// wooden planks: boards along u (w m wide, about 3.2 m long, staggered)
// → .x = shade (grain + board-to-board tone), .y = gap (0..1)
vec2 planks(vec2 p, float w, vec2 fw){
  float row = floor(p.y / w);
  float u = p.x / 3.2 + h21(vec2(row, 7.)) ;
  float board = floor(u);
  float gv = 1. - sbox(fract(p.y / w), .05, .95, fw.y / w * 2.);
  float gu = 1. - sbox(fract(u), .012, .988, fw.x / 3.2 * 2.);
  float grain = .82 + .18 * noise(vec2(p.x * .9, p.y * 14. + row * 3.)) + .1 * sin(p.y * 40. + noise(p * vec2(.6, 4.)) * 6.);
  float tone = .78 + .4 * h21(vec2(board, row));
  return vec2(grain * tone, max(gv, gu));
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

// ---- interior mapping: a fake 3D room behind a window ----
//  f = spot on the room's front face (0..1), cs = room width / height (m),
//  D = depth (m), v = the view ray in (along the wall, up, into the building).
//  kind 0 = home, 1 = office, 2 = shop. Returns the room lit by its own lamps
//  (multiply by the light colour).
// shelves of goods: rows of small boxes / bottles with gaps, a board under each row
vec3 goods(vec2 q, float rnd){
  float row = floor(q.y / .46);
  float y = fract(q.y / .46);
  float x = q.x / (.16 + .1 * h21(vec2(row, rnd)));
  float item = floor(x);
  float ix = fract(x);
  float hgt = .45 + .45 * h21(vec2(item, row) + rnd);
  vec3 g = vec3(h21(vec2(item, row) + rnd + .3), h21(vec2(item, row) + rnd + 3.1), h21(vec2(item, row) + rnd + 7.7));
  g = mix(vec3(.75), g * g, .65);
  float body = step(.12, ix) * step(ix, .9) * step(.14, y) * step(y, .14 + hgt * .8);
  vec3 back = vec3(.32, .3, .3);
  vec3 c = mix(back, g, body);
  return mix(c, vec3(.85, .85, .82), step(y, .1)); // the shelf board
}
vec3 room(vec2 f, vec2 cs, float D, vec3 v, float rnd, int kind){
  vec3 p = vec3(f * cs, 0.);
  v.x = abs(v.x) < 1e-3 ? 1e-3 : v.x;
  v.y = abs(v.y) < 1e-3 ? 1e-3 : v.y;
  v.z = max(v.z, .05);
  float tx = ((v.x > 0. ? cs.x : 0.) - p.x) / v.x;
  float ty = ((v.y > 0. ? cs.y : 0.) - p.y) / v.y;
  float tz = D / v.z;
  float t = min(tx, min(ty, tz));
  vec3 h = p + v * t;
  float r1 = fract(rnd * 7.31), r2 = fract(rnd * 13.7), r3 = fract(rnd * 29.3);
  vec3 paint = kind == 1 ? vec3(.6, .64, .7) : mix(vec3(.8, .72, .6), mix(vec3(.5, .62, .75), vec3(.78, .55, .62), r2), step(.55, r1));
  vec3 c;
  if (t == tz) {
    // the back wall
    float xr = h.x / cs.x;
    c = paint;
    if (kind == 0) {
      float sofa = sbox(xr, .1 + .2 * r2, .6 + .3 * r3, .02) * step(h.y, .5 + .45 * r1);
      c = mix(c, mix(vec3(.22, .16, .3), vec3(.55, .22, .18), r3) * .7, sofa);
      float pic = sbox(xr, .32, .58, .01) * sbox(h.y, 1.45, 2.05, .02) * step(.4, r3);
      c = mix(c, mix(vec3(.15, .45, .95), vec3(1., .45, .25), r1), pic);
      float shelf = sbox(xr, .66, .92, .01) * sbox(h.y, .3, 2.1, .02) * step(.6, r2);
      c = mix(c, goods(h.xy * 1.3, rnd) * .6, shelf);
    } else if (kind == 1) {
      float cell = fract(h.x / 1.9 + r1);
      float desk = step(h.y, .76) * step(.5, cell);
      c *= 1. - desk * .75;
      float scr = sbox(cell, .58, .9, .03) * sbox(h.y, .8, 1.18, .02);
      c = mix(c, vec3(.35, .75, 1.) * 1.8, scr);
      c *= 1. - .4 * sbox(h.y, 1.25, 1.35, .02); // partition top
    } else {
      c = h.y < 1.95 ? goods(h.xy, rnd) : paint * (.8 + .4 * step(.5, fract(h.x * .3 + r1)));
    }
  } else if (t == ty) {
    if (v.y > 0.) {
      // the ceiling + its lamps
      if (kind == 1) c = paint * .45 + vec3(1.5) * step(.86, fract(h.z / 2.4)) * sbox(fract(h.x / 2.4), .15, .85, .05);
      else if (kind == 2) c = paint * .8 + vec3(2.8) * step(.78, fract(h.z / 1.5)) * sbox(fract(h.x / 2.), .1, .9, .05);
      else { vec2 q = h.xz - vec2(cs.x * .5, D * .42); c = paint * .7 + vec3(3.) * exp(-dot(q, q) * 5.); }
    } else {
      // the floor
      c = kind == 0 ? vec3(.42, .27, .16) * (.8 + .2 * step(.5, fract(h.x * 2.2 + floor(h.z * .8) * .5)))
                    : vec3(.55, .56, .6) * (.8 + .2 * step(.5, fract(floor(h.x) * .5 + floor(h.z) * .5)));
    }
  } else {
    // side walls
    c = kind == 2 && h.y < 1.95 ? goods(h.zy, rnd + 5.) * .85 : paint * .75;
  }
  // a room is brightest near its lamp, darker deep inside
  return c * (1.2 - .65 * clamp(h.z / D, 0., 1.));
}
// warm lamps mostly, some cool white, now and then a colourful one
// a district's window mood (pat on facades): 1 warm, 2 cool, 3 neon, 0 = keep the mixed colour c
vec3 moodLight(int m, float r, vec3 c){
  if (m == 1) return r < .5 ? vec3(1., .6, .28) : r < .85 ? vec3(1., .76, .46) : vec3(1., .48, .32);
  if (m == 2) return r < .55 ? vec3(.68, .84, 1.) : r < .85 ? vec3(.86, .94, 1.) : vec3(.42, .7, 1.);
  if (m == 3) return r < .3 ? vec3(1., .3, .7) : r < .55 ? vec3(.66, .4, 1.) : r < .78 ? vec3(.3, .85, 1.) : vec3(1., .72, .45);
  return c;
}
vec3 roomLight(float r){
  if (r < .42) return vec3(1., .6, .3);
  if (r < .66) return vec3(1., .82, .6);
  if (r < .8) return vec3(.72, .84, 1.);
  if (r < .88) return vec3(1., .32, .68);
  if (r < .94) return vec3(.28, .8, 1.);
  return vec3(.62, .38, 1.);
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
  // the view ray in a wall's own frame: (along the wall = +u, up, into the building)
  vec3 Tw = normalize(cross(vec3(0., 1., 0.), N) + vec3(1e-5, 0., 0.));
  vec3 vin = vec3(dot(-V, Tw), -V.y, dot(V, N));
  bool D = uDay > .5;
  bool TT = uTung > .5;
  bool XM = uXmas > .5;
  bool HU = uHuss > .5;
  bool HW = uHall > .5;
  vec3 vc = TT ? tungCol(vCol.rgb, st) : XM ? xmasCol(vCol.rgb, st) : HU ? hussCol(vCol.rgb, st) : HW ? hallCol(vCol.rgb, st) : D ? dayCol(vCol.rgb, st) : vCol.rgb;
  vec3 alb = vc;
  vec3 emis = vec3(0.);
  float glassK = 0.;   // sky / city reflection on glass
  float wetK = 0.;     // up-facing wet sheen
  float pud = 0.;      // standing water (mirror-flat)
  float rough = .5;    // how blurry its reflection is (0 mirror … 1 matte)
  vec2 uv = vUv;
  vec2 fw = fwidth(uv);

  if (st == 1) {
    // ---- glass tower: mullions + floor slabs; offices behind (3 panes = 1 room) ----
    vec2 cs = vec2(1.6, 3.8);
    vec2 c = floor(uv / cs);
    vec2 f = fract(uv / cs);
    vec2 w = fw / cs;
    float far = smoothstep(.18, .5, max(w.x, w.y));
    vec2 rc = vec2(4.8, 3.8);
    vec2 ri = floor(uv / rc);
    float fr = h21(vec2(ri.y, seed * 91.7));
    float chance = .18 + .66 * step(.48, fr);
    float rnd = h21(ri + seed * 17.3);
    float lit = step(rnd, chance);
    vec3 lc = mix(vec3(.72, .86, 1.), vec3(1., .82, .58), step(.66, h21(vec2(ri.y * 3.1, seed * 5.))));
    lc = mix(lc, roomLight(fract(rnd * 31.)), step(.86, fract(rnd * 53.)));
    lc = moodLight(pat, fract(rnd * 71.3), lc);
    float frame = 1. - sbox(f.x, .06, .97, w.x) * sbox(f.y, .14, .98, w.y);
    vec3 e = vec3(0.);
    if (far < .99) {
      vec3 rm = room(fract(uv / rc), rc, 9., vin, rnd, 1);
      // (by day: the offices are dim next to the sunny street)
      e = (D ? rm * vec3(.06, .065, .07) : mix(rm * vec3(.006, .008, .016), rm * lc * .55, lit)) * (1. - frame);
    }
    vec3 eAvg = D ? vec3(.025) : chance * lc * .38 * .85;
    emis = mix(e, eAvg, far);
    alb = mix(mix(vc * .05, vc * .3, frame), vc * .1, far);
    glassK = mix(1. - frame, .85, far) * (D ? 1. : 1. - mix(lit, chance, far) * .6);
  } else if (st == 2) {
    // ---- apartments: punched windows into little rooms, sills, grime, AC units ----
    vec2 cs = vec2(3.4, 3.2);
    vec2 c = floor(uv / cs);
    vec2 f = fract(uv / cs);
    vec2 w = fw / cs;
    float far = smoothstep(.18, .5, max(w.x, w.y));
    float win = sbox(f.x, .24, .72, w.x) * sbox(f.y, .3, .82, w.y);
    float r = h21(c + seed * 13.1);
    float r2 = h21(c * 1.7 + seed * 3.3);
    float lit = step(.5, r);
    vec3 lc = moodLight(pat, fract(r2 * 3.7), roomLight(r2));
    vec3 e = vec3(0.);
    if (far < .99 && win > 0. && D) {
      // daytime: rooms lit only by the window; some curtains drawn
      vec3 rm = room(f, cs, 4.2, vin, r + r2, 0);
      float cur = step(.72, fract(r2 * 7.7));
      float blinds = .55 + .45 * step(.45, fract(f.y * 11.));
      e = win * mix(rm * vec3(.07, .068, .066), mix(vec3(.6), vc, .35) * blinds * .14, cur * .85);
    } else if (far < .99 && win > 0.) {
      vec3 rm = room(f, cs, 4.2, vin, r + r2, 0);
      vec3 inside = rm * lc * .75;
      // curtains / blinds glowing in front of some rooms
      float cur = step(.72, fract(r2 * 7.7));
      float blinds = .55 + .45 * step(.45, fract(f.y * 11.));
      float side = max(sbox(f.x, .2, .34 + .1 * fract(r * 9.), w.x), sbox(f.x, .62 - .1 * fract(r * 5.), .76, w.x));
      inside = mix(inside, lc * mix(vec3(.5), vc * 1.2, .3) * blinds * .45, cur * .8);
      inside = mix(inside, lc * vec3(.6, .35, .3) * .35, side * (1. - cur) * step(.4, r2));
      vec3 dark = rm * vec3(.008, .01, .02);
      float tv = step(.84, fract(r * 11.3)) * (.55 + .45 * sin(uTime * (5. + r2 * 4.) + r * 30.) * sin(uTime * 2.3 + r2 * 9.));
      dark += tv * vec3(.1, .2, .55) * rm * 1.4;
      e = win * mix(dark, inside, lit);
    }
    float ac = (h21(c + 7.7 + seed) < .18) ? sbox(f.x, .76, .93, w.x) * sbox(f.y, .07, .24, w.y) : 0.;
    float sill = sbox(f.x, .21, .75, w.x) * sbox(f.y, .25, .3, w.y);
    float slab = 1. - sbox(f.y, .05, 1.1, w.y) * .35;
    // rain grime: streaks running down from the sills
    float grime = smoothstep(.3, .8, noise(vec2(uv.x * 2.2, uv.y * .12 + seed))) * sbox(f.x, .22, .74, w.x) * step(f.y, .3);
    vec3 wall = vc * .55 * slab * (1. - grime * .35) * (.9 + .2 * noise(uv * .7 + seed * 9.));
    vec3 a = mix(wall, vec3(.012, .014, .02), win);
    a = mix(a, vec3(.6), sill * .5);
    a = mix(a, vec3(.09), ac);
    emis = mix(e, D ? vec3(.02) : .5 * .25 * .55 * lc, far);
    alb = mix(a, vc * .4, far);
    glassK = D ? win * .55 * (1. - far) + far * .12 : win * (1. - lit) * .5 * (1. - far);
  } else if (st == 3) {
    // ---- office: ribbon windows + fins, open-plan floors behind ----
    vec2 cs = vec2(4., 3.6);
    vec2 c = floor(uv / cs);
    vec2 f = fract(uv / cs);
    vec2 w = fw / cs;
    float far = smoothstep(.18, .5, max(w.x, w.y));
    float win = sbox(f.y, .3, .88, w.y);
    float fin = 1. - sbox(f.x, .04, 1.1, w.x);
    vec2 rc = vec2(12., 3.6);
    vec2 ri = floor(uv / rc);
    float rnd = h21(ri + seed * 31.);
    float lit = step(.5, rnd);
    vec3 lc = mix(vec3(.62, .82, 1.), vec3(1., .78, .52), step(.5, h21(vec2(ri.y, seed))));
    lc = mix(lc, roomLight(fract(rnd * 31.)), step(.85, fract(rnd * 53.)));
    lc = moodLight(pat, fract(rnd * 71.3), lc);
    vec3 e = vec3(0.);
    if (far < .99 && win > 0.) {
      vec3 rm = room(fract(uv / rc), rc, 10., vin, rnd, 1);
      e = win * (1. - fin) * (D ? rm * vec3(.065, .068, .072) : mix(rm * vec3(.006, .008, .016), rm * lc * .5, lit));
    }
    emis = mix(e, D ? vec3(.022) : .5 * lc * .58 * .22, far);
    alb = mix(mix(vc * .5, vec3(.015, .02, .03), win * (1. - fin)), vc * .25, far);
    glassK = D ? win * (1. - fin) * .75 * (1. - far) + far * .14 : win * (1. - fin) * (1. - lit) * .7 * (1. - far);
  } else if (st == 4) {
    // ---- shop front (one bay; vCol = colour inside, pat 1 = shutter down) ----
    float w = fw.x * 2.;
    float pil = 1. - sbox(uv.x, .32, 99., w);
    float glassA = sbox(uv.y, .45, 3.15, fw.y * 2.) * (1. - pil);
    float strip = sbox(uv.y, 3.28, 3.42, fw.y * 2.) * (1. - pil);
    vec3 wall = D ? vec3(.2, .2, .21) : vec3(.05, .05, .06);
    if (pat == 1) {
      float rib = .55 + .45 * step(.5, fract(uv.y * 7.));
      alb = mix(wall, vec3(.18, .19, .22) * rib, glassA);
      emis = strip * vc * (D ? .06 : .4);
      if (D) alb = mix(alb, vc * .5, strip); // by day the sign band is just paint
    } else {
      // inside: a real-looking shop (shelves of colourful goods, ceiling lights)
      float bw = max(vCol.a * 255. / 16., 2.);
      vec3 inside = vec3(0.);
      if (glassA > 0.) {
        vec3 rm = room(vec2(uv.x / bw, (uv.y - .45) / 2.7), vec2(bw, 2.7), 6., vin, seed * 3.7 + floor(vW.x * .1 + vW.z * .1) * .13, 2);
        inside = rm * mix(vec3(1., .92, .8), vc, .55);
      }
      float person = step(h21(vec2(floor(uv.x / 1.3), seed)), .12) * sbox(fract(uv.x / 1.3), .4, .6, w) * sbox(uv.y, .45, 2.1, fw.y * 2.);
      inside *= 1. - person * .85;
      // window frame: a mullion in wide bays + the door frame
      float mul = bw > 5. ? sbox(uv.x, bw * .5 - .05, bw * .5 + .05, w) : 0.;
      float door = sbox(uv.x, .5, .58, w) + sbox(uv.x, 1.6, 1.68, w) + sbox(uv.y, 2.35, 2.42, fw.y * 2.) * sbox(uv.x, .5, 1.68, w);
      float fr = clamp(mul + door * step(uv.y, 2.42), 0., 1.) * glassA;
      emis = (glassA * (1. - fr) * inside * (D ? .4 : .7) + strip * vc * (D ? .3 : 2.4)) * em;
      alb = mix(mix(wall, vec3(.01), glassA), vec3(D ? .14 : .05), fr);
      if (D) alb = mix(alb, vc * .5, strip);
      glassK = glassA * (1. - fr) * (D ? .5 : .35);
    }
  } else if (st == 5) {
    // ---- warehouse: ribbed panels, roller doors, high windows ----
    float rib = .78 + .22 * sin(uv.x * 6.2832 * 2.2);
    float fd = fract(uv.x / 16.);
    float door = sbox(fd, .32, .68, fw.x / 16. * 2.) * sbox(uv.y, -1., 5., fw.y * 2.);
    float slat = .75 + .25 * step(.5, fract(uv.y * 4.));
    float hw = sbox(uv.y, 6.6, 7.4, fw.y * 2.) * sbox(fract(uv.x / 4.), .1, .9, fw.x / 4. * 2.);
    float lit = step(.6, h21(vec2(floor(uv.x / 4.), seed * 9.)));
    alb = vc * .5 * rib;
    alb = mix(alb, vec3(.16, .16, .17) * slat, door);
    alb = mix(alb, vec3(.01), hw);
    emis = D ? vec3(0.) : hw * lit * vec3(1., .85, .6) * .9;
  } else if (st == 6) {
    // ---- roof: gravel ----
    alb = vc * (.25 + .2 * noise(vW.xz * 1.7)) ;
  } else if (st == 7) {
    // ---- paving slabs (world xz); pat 1 = big plaza slabs ----
    float sz = pat == 1 ? 2.4 : 1.1;
    vec2 q = vW.xz / sz;
    vec2 f = fract(q);
    vec2 w = fwidth(q) * 1.5;
    float gap = 1. - sbox(f.x, .04, .96, w.x) * sbox(f.y, .04, .96, w.y);
    float t = .8 + .25 * h21(floor(q));
    alb = vc * t * (1. - gap * .45) * (.85 + .3 * noise(vW.xz * .6));
    if (TT) { vec2 pk = planks(vW.zx, .45, fwidth(vW.zx)); alb = vc * pk.x * (1. - pk.y * .6); }
    if (HU) alb = vc * (.85 + .3 * noise(vW.xz * 7.)) * (1. - gap * .15);
    if (HW) { vec4 lf = leaves(vW.xz, .7); alb = mix(alb, lf.rgb, lf.a); }
    pud = smoothstep(.6, .66, fbm(vW.xz * .09 + 5.)) * .9;
    rough = .42 - gap * .2;
    wetK = .6 + .3 * gap;
  } else if (st == 8) {
    // ---- asphalt ----
    float n1 = noise(vW.xz * 5.3);
    float n2 = fbm(vW.xz * .12);
    alb = D ? vec3(.068, .068, .07) * (.86 + .2 * n1) * (.82 + .36 * n2) // sunlit: fine, even grain
            : vec3(.07, .07, .085) * (.6 + .5 * n1) * (.75 + .5 * n2);
    float patch2 = smoothstep(.62, .66, fbm(vW.xz * .045 + 3.));
    alb = mix(alb, D ? vec3(.045, .045, .048) : vec3(.04, .04, .05), patch2);
    if (TT) {
      // a plank road: long boards, dark gaps, warm varnished tones
      vec2 pk = planks(vW.xz, .6, fwidth(vW.xz));
      alb = vec3(.3, .17, .08) * pk.x * (1. - pk.y * .75) * (.85 + .3 * n2);
    }
    if (HU) alb = vec3(.4, .075, .055) * (.82 + .3 * n1) * (.9 + .2 * n2); // red rubber running track
    if (HW) { vec4 lf = leaves(vW.xz, .55); alb = mix(alb * .8, lf.rgb, lf.a); } // fallen leaves blown over the road
    if (XM) {
      // packed snow, greyer slushy tracks where the traffic runs
      float slush = smoothstep(.42, .62, fbm(vW.xz * vec2(.08, .35))) * .6 + smoothstep(.5, .7, fbm(vW.xz * vec2(.35, .08))) * .6;
      alb = mix(vec3(.66, .69, .77), vec3(.33, .34, .39), min(slush, 1.)) * (.9 + .15 * n1);
    }
    pud = puddleAt(vW.xz);
    rough = .3 + .16 * n2 - .08 * patch2;
    wetK = .75 + .25 * pud;
  } else if (st == 9) {
    // ---- road paint: pat 0 solid, 1 dashed, 2 zebra, 3 double line ----
    float m = 1.;
    if (pat == 1) m = sbox(fract(uv.x / 9.), .0, .38, fw.x / 9. * 2.);
    if (pat == 2) m = sbox(fract(uv.x / 1.25), .0, .55, fw.x / 1.25 * 2.);
    if (pat == 3) { float v = uv.y; m = sbox(v, 0., .16, fw.y * 2.) + sbox(v, .34, .5, fw.y * 2.); }
    float worn = .65 + .35 * noise(vW.xz * 3.);
    if (m < .02) discard;
    alb = vc * .75 * worn * m;
    if (XM) alb = mix(vec3(.66, .69, .77), alb, .45); // half-buried in snow
    if (HU) alb = vec3(.8) * m; // crisp white track lines
    if (HW) { vec4 lf = leaves(vW.xz, .55); alb = mix(alb * .7, lf.rgb, lf.a); }
    pud = puddleAt(vW.xz);
    rough = .4;
    wetK = .7;
  } else if (st == 10) {
    // ---- neon tube / light (pat 1 = flicker) ----
    float fl = 1.;
    if (pat == 1) fl = step(.18, h21(vec2(floor(uTime * 9.), seed * 99.))) * .8 + .2;
    if (pat == 2) fl = .55 + .45 * sin(uTime * 3. + seed * 40.);
    if (XM) fl *= .55 + .45 * sin(uTime * 2.6 + vW.x * 2.1 + vW.z * 1.7 + vW.y * 3.); // fairy lights twinkle
    if (HW) fl *= .45 + .55 * step(.12, h21(vec2(floor(uTime * 8. + seed * 13.), seed))) * (.8 + .2 * sin(uTime * 11. + seed * 30.)); // lanterns gutter + flicker
    if (HU) vc = rainbow(uTime * .12 + (vW.x + vW.z) * .004 + seed * 3.) * 1.2; // disco: every light cycles the rainbow
    emis = vc * em * fl * (TT ? .32 : XM ? .8 : HU ? .9 : HW ? .85 : D ? .04 : 1.);
    alb = D ? mix(vec3(dot(vc, vec3(.3, .55, .15))), vc, .35) * .45 : vc * .1; // by day: a muted painted trim
  } else if (st == 11) {
    // ---- sign / billboard from the atlas (uv = atlas uv) ----
    vec4 t = texture2D(uSigns, uv);
    float fl = 1.;
    if (pat == 1) fl = step(.08, h21(vec2(floor(uTime * 12.), seed * 7.))) * .85 + .15;
    if (pat == 3) {
      // ---- LED billboard: the 4 ads of its atlas row take turns (a wipe every 7 s) ----
      float cyc = uTime / 7. + seed * 9.;
      float k = floor(cyc);
      float lx = fract(uv.x * 4.);
      float ly = fract(uv.y * 8.);
      float front = clamp(fract(cyc) / .09, 0., 1.);
      vec3 cur = texture2D(uSigns, vec2(fract(uv.x + .25 * k), uv.y)).rgb;
      vec3 prev = texture2D(uSigns, vec2(fract(uv.x + .25 * (k - 1.)), uv.y)).rgb;
      vec3 c = lx < front ? cur : prev;
      c = min(c, vec3(.6)) + max(c - .6, 0.) * .3; // soft knee: white headlines stay readable under bloom
      c += vec3(.8, .9, 1.) * exp(-abs(lx - front) * 90.) * step(front, .999);
      // a light sweep + a slow rolling scan line + LED dots up close
      c *= .8 + .3 * exp(-pow((lx - fract(uTime * .17 + seed)) * 5., 2.));
      c *= .9 + .1 * sin(ly * 40. - uTime * 5.);
      vec2 lp = vec2(lx * 200., ly * 100.);
      vec2 lw = fwidth(lp);
      float dots = sbox(fract(lp.x), .12, .88, lw.x) * sbox(fract(lp.y), .12, .88, lw.y);
      c *= mix(dots * 1.15, 1., smoothstep(.25, .7, max(lw.x, lw.y)));
      t.rgb = c;
    }
    emis = t.rgb * em * fl * vc;
    alb = vec3(.02);
    if (D && pat == 3) emis *= .5;
    else if (D) {
      alb = clamp(t.rgb * vc, 0., 1.) * .7 + .03;
      emis *= XM || HU || HW ? .4 : .06; // (Christmas Town / Huss Valley: lit signs at dusk)
    }
  } else if (st == 12) {
    // ---- grass ----
    alb = vec3(.05, .11, .06) * (.6 + .6 * fbm(vW.xz * .4)) * (.8 + .4 * noise(vW.xz * 6.)) * (D ? 1.25 : 1.);
    if (XM) alb = vec3(.86, .89, .96) * (.9 + .1 * noise(vW.xz * 3.)); // snow fields
    if (HW) { vec4 lf = leaves(vW.xz, .9); alb = mix(vec3(.13, .11, .05) * (.8 + .4 * noise(vW.xz * 5.)), lf.rgb, lf.a); } // dead grass under a carpet of leaves
    if (HU) alb = vec3(.06, .3, .09) * (.85 + .2 * step(.5, fract(vW.x / 4.))) * (.9 + .15 * noise(vW.xz * 8.)); // striped sports turf
    rough = .85;
    wetK = .25;
  } else if (st == 13) {
    // ---- sea (by day: blue-green, with slow darker swell patches) ----
    alb = D ? vec3(.012, .036, .056) * (.75 + .5 * noise(vW.xz * .05 + uTime * .03)) : vec3(.004, .01, .02);
    pud = 1.;
    rough = .1;
    wetK = 1.;
  } else if (st == 14) {
    // ---- shipping container: ribs, rust, door bars on the ends ----
    float rib = .72 + .28 * smoothstep(-.3, .3, sin(uv.x * 6.2832 * 3.));
    float rust = smoothstep(.55, .8, fbm(uv * vec2(.5, 1.2) + seed * 20.));
    alb = vc * .55 * rib;
    alb = mix(alb, vec3(.12, .06, .03), rust * .6);
    float band = 1. - sbox(fract(uv.y / 2.6), .03, .97, fw.y / 2.6 * 2.);
    alb *= 1. - band * .5;
  } else if (st == 15) {
    // ---- kerb / concrete ----
    alb = vc * (.75 + .25 * noise(vW.xz * 4. + vW.y * 3.));
    rough = .55;
    wetK = .45;
  } else if (st == 16) {
    // ---- awning: stripes along u ----
    float s2 = step(.5, fract(uv.x / 1.1));
    alb = mix(vc, vec3(.85), s2 * .7) * .7;
    emis = alb * (D ? 0. : .08);
  } else if (st == 17) {
    // ---- tree leaves (soft, lit from below by the street) ----
    alb = vc * (.65 + .5 * noise(vW.xz * 2. + vW.y * 2.));
  } else if (st == 18) {
    // ---- painted metal (poles, bins…) ----
    alb = vc * .6;
    rough = .5;
    wetK = .2;  } else if (st == 19) {
    // ---- carved, painted figures (the Tung Tung Tung Sahurs): wood grain running up ----
    alb = vc * (.86 + .14 * noise(vec2(atan(vW.x, vW.z) * 3., vW.y * 9.)) + .08 * sin(vW.y * 31. + noise(vW.xz * 4.) * 4.));
  }

  // Christmas Town: snow settles on everything that faces up
  if (XM && st != 8 && st != 9 && st != 10 && st != 11 && st != 13) alb = mix(alb, vec3(.88, .91, .98), smoothstep(.72, .9, N.y));
  // Tung Tung Town: walls are clad in horizontal boards
  if (TT && (st == 0 || st == 5 || st == 14 || ((st == 2 || st == 3) && glassK < .05))) {
    vec2 q = vec2(uv.x, uv.y) ;
    float bw = .34;
    float gap = 1. - sbox(fract(q.y / bw), .07, .93, fw.y / bw * 2.);
    float gr = .84 + .16 * noise(vec2(q.x * 1.3, q.y * 9.)) + .06 * sin(q.y * 50. + noise(q * vec2(.5, 3.)) * 5.);
    alb *= gr * (1. - gap * .45) * (.85 + .3 * h21(vec2(floor(q.y / bw), seed * 5.)));
  }

  // ---- lighting ----
  vec3 L;
  float sh = 1.;
  if (D) {
    // sun (+ shadows) + sky (less of it deep in a street) + light bounced off the street
    sh = sunShadow(vW, N);
    float ndl = st == 17 ? max(dot(N, uSunDir) * .6 + .4, 0.) : max(dot(N, uSunDir), 0.);
    float open = mix(.8, 1., smoothstep(0., 30., vW.y)) * (abs(N.y) < .5 ? mix(.72, 1., smoothstep(0., 2.5, vW.y)) : 1.);
    L = uSunCol * ndl * sh + uAmb * (.74 + .26 * N.y) * open + uBounce * (.5 - .5 * N.y) * open * 1.7;
    L += carLight(vW, N) * .15;
  } else {
    L = uAmb * (.45 + .55 * max(N.y, 0.)) * (st == 17 ? 1.4 : 1.);
    L += cityLight(vW, N);
    L += carLight(vW, N);
    L += uFlash * vec3(.55, .6, .95) * (.25 + .75 * max(N.y, 0.));
  }
  vec3 col = alb * L + emis;

  // ---- glass: sky + city glow reflection (fresnel) ----
  if (glassK > 0.) {
    vec3 R = reflect(-V, N);
    float fres = .06 + .94 * pow(1. - max(dot(N, V), 0.), 5.);
    vec3 sky = skyCol(R);
    if (D) {
      // the sky above, the sunny city below the horizon, and a hard sun glint
      vec3 below = mix(uSkyHor * .55, vec3(.16, .16, .17) * (uSunCol.g * .35 + .3), smoothstep(0., -.25, R.y));
      col += mix(sky, below, step(R.y, 0.)) * .55 * glassK * (.35 + fres);
      col += uSunCol * pow(max(dot(R, uSunDir), 0.), 900.) * 6. * glassK * sh;
    } else {
      vec3 street = lmAt(vW.xz + R.xz * 18.) * .12 * step(R.y, 0.);
      col += (sky * .6 + street) * glassK * (.35 + fres);
    }
  }

  // ---- wet ground: puddles + glossy streaky reflections ----
  //  The road is a dark mirror: what it reflects (the mirror pass, or —
  //  without it — the light map's light SOURCES) is smeared into long
  //  vertical streaks the rougher the surface is. Puddles are nearly
  //  sharp; rain rings and ripples wobble everything.
  float wetNow = st == 13 ? 1. : uWet;
  if (N.y > .7 && wetK > 0. && wetNow > .005) {
    float wk = wetK * wetNow;
    float pd = pud * min(1., wetNow * 1.4);
    float r = mix(rough, .06, pd);
    float ndv = max(dot(N, V), 0.);
    float F = .04 + .96 * pow(1. - ndv, 5.);
    col *= 1. - wk * .5 - pd * .3; // water fills the pores: darker
    // ripples: fine noise everywhere, rain rings close to the camera
    vec2 rip = vec2(noise(vW.xz * 2.3 + uTime * 1.7), noise(vW.xz * 2.3 - uTime * 1.3)) - .5;
    vec2 toCam = cameraPosition.xz - vW.xz;
    float dc = length(toCam);
    vec3 rings = vec3(0.);
    if (dc < 45. && uRain > .01) rings = rainRings(vW.xz, uTime) * (1. - smoothstep(20., 45., dc)) * uRain;
    rip *= (D && st == 13 ? .55 : max(uRain, .15)) * (1. - smoothstep(25., 90., dc)); // far away it melts into the gloss
    vec2 tilt = rip * (.3 + .7 * r) + rings.xy * (.45 + .55 * pd);
    // how strongly it mirrors (stylised: rainy-night photos look like this)
    float refK = wk * mix(.18 + .72 * F, .3 + .62 * F, pd);
    vec3 Nw = D && st == 13 ? normalize(N + vec3(rip.x, 0., rip.y) * .8) : N; // little waves by day
    vec3 refl = skyCol(reflect(-V, Nw)) * (D && st == 13 ? .55 : .3);
    // the light map's light sources, seen in the road (the cheap reflection)
    vec2 dir = toCam / max(dc, .01);
    vec3 streak = vec3(0.);
    for (int k = 0; k < 8; k++) {
      float t = dc * (.35 + float(k) * .44) + 1.;
      streak += srcAt(vW.xz - dir * t + tilt * (.2 + t * .006)) * (1. - float(k) * .1);
    }
    streak *= (.4 + .8 * F) * wk * (1. - uDay);
    if (uReflOn > .5) {
      vec4 rp = uReflMat * vec4(vW, 1.);
      vec2 ruv = rp.xy / rp.w + rip * (.002 + .006 * r) + rings.xy * (.006 + .02 * pd);
      // rough → longer streaks (more so at low angles) + softer. Bright
      // lights stretch furthest (part max, part average of the taps)
      float len = r * .07 / max(ndv, .18);
      // blur enough that the taps overlap (no "beads"), but not much more
      float gap = len / 3. * float(textureSize(uRefl, 0).y);
      float lod = max(r * 2.5, log2(max(gap, 1.)) - .6);
      vec3 m;
      if (len < .004) m = texture2D(uRefl, clamp(ruv, .001, .999), lod).rgb;
      else {
        vec3 sum = vec3(0.), mx = vec3(0.);
        float ws = 0.;
        float j = ign(gl_FragCoord.xy) - .5;
        for (int k = -3; k <= 3; k++) {
          float o = (float(k) + j) / 3.;
          float w = exp(-o * o * 1.6);
          vec3 c = texture2D(uRefl, clamp(ruv + vec2(0., o * len), .001, .999), lod).rgb;
          sum += c * w;
          mx = max(mx, c * (.35 + .65 * w));
          ws += w;
        }
        m = mix(sum / ws, mx, .45);
      }
      // neon and lamps punch through the reflection a little more
      float ml = dot(m, vec3(.2126, .7152, .0722));
      m *= 1. + .6 * smoothstep(.25, 1.5, ml);
      refl = mix(refl, m, uMirror);
      streak *= 1. - .85 * uMirror;
    }
    col += refl * refK + streak + rings.z * (skyCol(vec3(0., 1., 0.)) * .3 + lmAt(vW.xz) * .12) * wk * (.4 + .6 * pd);
    if (D) {
      // sunlight sparkling on the water
      vec3 Rw = reflect(-V, normalize(vec3(tilt.x * 5., 1., tilt.y * 5.)));
      col += uSunCol * pow(max(dot(Rw, uSunDir), 0.), 260.) * 2.4 * wk * sh;
    }
  }

  // ---- fog ----
  float d = length(vW - cameraPosition);
#ifdef FAR_FOG
  d *= .38;
#endif
  float fogK = smoothstep(uFog.x, uFog.y, d);
  fogK = (1. - (1. - fogK) * (1. - fogK)) * .94;
  vec3 fogC = D ? uFogCol : uFogCol + lmAt(vW.xz) * .045 + uFlash * vec3(.2, .22, .35);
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
