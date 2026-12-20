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
varying float vInst;
void main(){
  vec4 p = vec4(position, 1.);
  vInst = 0.;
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
  vInst = 1.;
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
uniform float uTung;
uniform float uHuss;
uniform float uXmas;
uniform float uHall;
varying float vInst;
varying vec3 vW;
varying vec3 vN;
varying vec4 vCol;
varying vec4 vExt;
varying vec2 vUv;
${COMMON}
vec3 rainbow(float t){ return clamp(abs(fract(t + vec3(0., .667, .333)) * 6. - 3.) - 1., 0., 1.); }
// wooden planks: boards along p.x (3.2 m long, staggered), rows w m wide along p.y → .x = shade, .y = gap
vec2 planks(vec2 p, float w, vec2 fw){
  float row = floor(p.y / w);
  float u = p.x / 3.2 + h21(vec2(row, 7.));
  float board = floor(u);
  float gv = 1. - sbox(fract(p.y / w), .05, .95, fw.y / w * 2.);
  float gu = 1. - sbox(fract(u), .012, .988, fw.x / 3.2 * 2.);
  float grain = .82 + .18 * noise(vec2(p.x * .9, mod(p.y * 14. + row * 3., 256.))) + .1 * sin(p.y * 40. + noise(mod(p * vec2(.6, 4.), 256.)) * 6.);
  float tone = .78 + .4 * h21(vec2(board, mod(row, 512.)));
  return vec2(grain * tone, max(gv, gu));
}
// fallen autumn leaves scattered over a surface: rgb = leaf colour, a = how much leaf is here
vec4 leaves(vec2 p, float dens){
  p = mod(p, 512.);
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
// Brainrot / Holiday Mode: re-paint the built things (not the instanced figures / rocks)
// th 1 tung: timber + straw; 2 huss: party paint (hot pink, deep purple, teal, midnight);
// 3 xmas: festive paint (brick red, pine green, cream, gingerbread), snowy roofs;
// 4 hall: spooky paint (charcoal stone, deep purple, moss green, rotting timber), slate roofs
vec3 themeCol(vec3 c, float kind, int th){
  float l = dot(c, vec3(.2126, .7152, .0722));
  float h = fract(c.r * 13.1 + c.g * 7.7 + c.b * 3.3);
  float sh = .75 + .5 * clamp(l * 2., 0., 1.);
  bool wall = kind == 0. || kind == 12. || kind == 13. || kind == 14.;
  if (th == 3) {
    if (kind == 11.) return vec3(.5, .53, .6);
    if (kind == 8.) return h < .33 ? vec3(1., .14, .1) : h < .66 ? vec3(.2, 1., .35) : vec3(1., .78, .3);
    if (wall) return (h < .3 ? vec3(.46, .1, .08) : h < .5 ? vec3(.1, .26, .15) : h < .8 ? vec3(.74, .68, .56) : vec3(.48, .28, .15)) * (.8 + .4 * clamp(l * 2., 0., 1.));
    if (kind == 16.) return h < .5 ? vec3(.8, .1, .1) : vec3(.1, .45, .2);
    return c;
  }
  if (th == 4) {
    if (kind == 11.) return vec3(.08, .07, .1);
    if (kind == 8.) return h < .45 ? vec3(1., .5, .1) : h < .75 ? vec3(.62, .25, 1.) : vec3(.4, 1., .25);
    if (wall) return (h < .3 ? vec3(.17, .16, .17) : h < .55 ? vec3(.2, .1, .26) : h < .8 ? vec3(.11, .16, .1) : vec3(.24, .15, .09)) * (.8 + .4 * clamp(l * 2., 0., 1.));
    if (kind == 16.) return h < .5 ? vec3(.85, .38, .06) : vec3(.3, .1, .4);
    return c;
  }
  if (th == 1) {
    if (kind == 11.) return vec3(.52, .4, .2) * (.85 + .3 * l); // straw roofs
    if (kind == 8.) return mix(c, vec3(1., .55, .2), .65); // warm amber lanterns
    if (kind == 0. || kind == 12. || kind == 13. || kind == 14. || kind == 6.)
      return (h < .3 ? vec3(.56, .36, .19) : h < .55 ? vec3(.44, .24, .11) : h < .8 ? vec3(.24, .13, .07) : vec3(.72, .6, .44)) * sh;
    if (kind == 16.) return mix(vec3(.75, .2, .12), vec3(.9, .55, .15), h);
    return c;
  }
  if (kind == 11.) return vec3(.12, .1, .16);
  if (kind == 0. || kind == 12. || kind == 13. || kind == 14.)
    return (h < .3 ? vec3(.5, .08, .3) : h < .55 ? vec3(.2, .08, .38) : h < .8 ? vec3(.05, .28, .3) : vec3(.1, .09, .16)) * (.8 + .4 * clamp(l * 2., 0., 1.));
  if (kind == 16.) return h < .5 ? vec3(1., .25, .65) : vec3(.15, .9, 1.);
  return c;
}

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
  bool TT = uTung > .5;
  bool HU = uHuss > .5;
  bool XM = uXmas > .5;
  bool HW = uHall > .5;
  bool themed = TT || HU || XM || HW;
  if (themed && vInst < .5) alb = themeCol(alb, kind, TT ? 1 : HU ? 2 : XM ? 3 : 4);
  vec3 snow = vec3(.5, .53, .6); // (darker than it looks: open snow in full sun would blow out to white + bloom)
  float wetUp = day ? 0. : uWet * smoothstep(.55, .9, N.y); // (rain wets what faces the sky)
  float gloss = 0.; // 0 matte … 1 mirror-ish
  float glow = vExt.a * 16.;
  vec3 emit = vec3(0.);
  float aa = clamp(dist * .002, 0., 1.); // (fine detail fades with distance: no shimmer)

  if (kind == 1.) {
    // the land: mottled grass, rock strata on steep faces, darker in the folds
    float n1 = fbm(mod(P.xz * .45, 64.));
    float n2 = noise(mod(P.xz * 3.1, 256.));
    if (TT) alb = mix(alb, vec3(.3, .25, .1), .35) * vec3(1.08, 1., .8); // golden dawn meadows
    if (HU) alb = vec3(.06, .3, .09) * (.85 + .2 * step(.5, fract(P.x / 6.))); // striped sports turf
    if (XM) alb = snow * (.94 + .06 * n1); // snow fields
    if (HW) { vec4 lf = leaves(P.xz, .9); alb = mix(vec3(.13, .11, .05) * (.8 + .4 * n2), lf.rgb, lf.a); } // dead grass under a carpet of leaves
    alb *= .82 + .3 * n1 + (n2 - .5) * .14 * (1. - aa);
    float steep = 1. - N.y;
    float strata = sin(P.y * 2.3 + fbm(mod(P.xz * .12, 64.)) * 9.) * .5 + .5;
    vec3 rock = vec3(.31, .29, .26) * (.75 + .35 * strata) * (.85 + .3 * n1);
    if (XM) rock = mix(rock, snow, .35 * smoothstep(-.2, .6, strata)); // (snow caught in the rock ledges)
    alb = mix(alb, rock, smoothstep(.36, .7, steep));
    gloss = wetUp * .35;
  } else if (kind == 2.) {
    // the road: asphalt grain, worn wheel tracks, paint
    float u = vUv.x;
    float np = step(1e5, vUv.y); // (no passing: + 1e5 on the distance along)
    float v = vUv.y - np * 1e5;
    float g = mix(noise(mod(P.xz * 3.5, 256.)), .5, aa) * .45 + noise(mod(P.xz * 1.3, 256.)) * .55;
    alb = vec3(.075, .075, .08) * (.84 + .3 * g);
    float t1 = (abs(u) - 2.3) / .6;
    float t2 = (abs(u) - .9) / .5;
    float tracks = exp(-t1 * t1) + exp(-t2 * t2) * .6;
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
    if (TT) {
      // a plank road: boards across it, dark gaps, warm varnished tones; darker edge boards
      vec2 pk = planks(vec2(u + 5., mod(v, 480.)), .6, vec2(fw, max(fwidth(v), .01)));
      alb = vec3(.3, .17, .08) * pk.x * (1. - pk.y * .75) * (.88 + .24 * g);
      alb *= 1. - .35 * step(4.1, abs(u));
    }
    if (HU) {
      // a red rubber running track: white lane lines every 1.65 m + edge lines
      alb = vec3(.4, .075, .055) * (.82 + .3 * g);
      float lane = sbox(abs(fract((u + 4.95) / 1.65) - .5) * 1.65, .77, .83, fw);
      alb = mix(alb, vec3(.8), max(lane * step(abs(u), 4.), edge) * .9);
    }
    if (XM) {
      // packed snow, greyer slushy wheel tracks, the paint half-buried
      float slush = min(1., tracks * .7 + smoothstep(.45, .7, noise(mod(P.xz * .3, 256.))) * .3);
      vec3 sn = mix(vec3(.42, .44, .5), vec3(.2, .21, .25), slush) * (.9 + .15 * g);
      alb = mix(sn, alb, max(edge * .9, 0.) * .45);
    }
    if (HW) { vec4 lf = leaves(P.xz, .55); alb = mix(alb * .85, lf.rgb, lf.a); } // fallen leaves blown over the road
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
    if (XM) {
      // frozen over: pale ice, flatter, less mirror-like
      N = normalize(vec3(rn.x * .2, 1., rn.z * .2));
      alb = vec3(.5, .6, .72) * (.85 + .25 * noise(mod(P.xz * .7, 256.)));
      gloss = .45;
    }
  } else if (kind == 10.) {
    // a flooded rice paddy: water + rows of green shoots
    float rows = smoothstep(.35, .5, abs(fract(vUv.x * 1.6) - .5));
    float shoots = rows * step(.4, noise(mod(P.xz * 6., 256.))) * (1. - aa);
    alb = mix(vec3(.05, .08, .07), alb, shoots * .9 + .1);
    gloss = .85 * (1. - shoots);
    if (XM) { alb = snow * (.9 + .1 * rows); gloss = 0.; } // (paddies under snow)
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

  // Christmas: snow settles on everything facing the sky
  if (XM && kind != 2. && kind != 3. && kind != 8. && kind != 4. && kind != 15. && kind != 7.) alb = mix(alb, snow, smoothstep(.72, .9, N.y));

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
  } else emit += alb * glow * (kind == 8. ? .6 : themed && kind == 4. ? .5 : 0.); // (by day a lamp is just a pale bulb; themed: lit windows)
  if (kind == 8.) {
    vec3 lc = HU && vInst < .5 ? rainbow(uTime * .12 + (P.x + P.z) * .004) * 1.2 : alb; // Huss: disco lamps
    float seed = h21(floor(P.xz * .5));
    if (XM) lc *= .55 + .45 * sin(uTime * 2.6 + P.x * 2.1 + P.z * 1.7 + P.y * 3.); // fairy lights twinkle
    if (HW) lc *= .45 + .55 * step(.12, h21(vec2(floor(uTime * 8. + seed * 13.), seed))) * (.8 + .2 * sin(uTime * 11. + seed * 30.)); // lanterns gutter + flicker
    emit += lc * (day ? (themed ? (HW ? 1.5 : .9) : .25) : 1.6);
  }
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
  for (const k of ['uTime', 'uCar', 'uCarY', 'uHead', 'uBrake', 'uAmb', 'uFlash', 'uFogCol', 'uFog', 'uWet', 'uRain', 'uSkyTop', 'uSkyHor', 'uDay', 'uSunDir', 'uSunCol', 'uBounce', 'uShadow', 'uShadowMat', 'uShadowP', 'uTung', 'uHuss', 'uXmas', 'uHall']) uniforms[k] = U[k];
  const m = new ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: side ?? 0 });
  m.extensions = { derivatives: true };
  return m;
}
export const TWO_SIDED = DoubleSide;
