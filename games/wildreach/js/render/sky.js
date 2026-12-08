// =============================================================
//  SKY + WATER + LIGHT — one sunny morning over Wildreach
// =============================================================
//  The sky is a big ball around the camera, painted by a shader:
//  blue on top, soft haze at the horizon (the SAME colour as the fog,
//  so distant land melts into the sky), a sun with a glow, and drifting
//  clouds. The sea is one flat sheet at height 0 that follows the camera.
// =============================================================

import {
  SphereGeometry, ShaderMaterial, Mesh, BackSide, Color, Vector3, PlaneGeometry, UniformsLib, UniformsUtils,
  DirectionalLight, HemisphereLight, FogExp2, SRGBColorSpace,
} from 'three';
import { SEA } from '../core/terrain.js';

export const SKY = {
  zenith: new Color('#3d7fd6'),
  horizon: new Color('#bfd8ea'),
  ground: new Color('#8aa3b0'),
  sun: new Color('#fff1d6'),
  // the sun is low-ish in the east-south-east: long soft shadows
  sunDir: new Vector3(0.55, 0.52, 0.42).normalize(),
  deep: new Color('#1d5a73'), // deep water
  hemiSky: new Color('#bcd8ff'),
  hemiGround: new Color('#6b7a4a'),
  fog: 1, // × fog density
  exposure: 0.9,
};

// a region's own palette (regions/index.js `sky`): call before creating the sky, water and lights
export function applySky(p) {
  if (!p) return;
  for (const k of ['zenith', 'horizon', 'ground', 'sun', 'deep', 'hemiSky', 'hemiGround']) if (p[k]) SKY[k] = new Color(p[k]);
  if (p.sunDir) SKY.sunDir.set(...p.sunDir).normalize();
  if (p.fog) SKY.fog = p.fog;
  if (p.exposure) SKY.exposure = p.exposure;
}

const NOISE_GLSL = `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm3(vec2 p) { return 0.55 * vnoise(p) + 0.28 * vnoise(p * 2.1 + 3.1) + 0.17 * vnoise(p * 4.3 - 1.7); }
`;

export function createSky() {
  const uniforms = {
    zenith: { value: SKY.zenith.clone() },
    horizon: { value: SKY.horizon.clone() },
    ground: { value: SKY.ground.clone() },
    sunDir: { value: SKY.sunDir.clone() },
    sunCol: { value: SKY.sun.clone() },
    time: { value: 0 },
    // the fog colour as it lands on screen: three.js adds fog AFTER tone mapping, so far-away
    // land is exactly this colour. The sky melts into it at the horizon (no seam at the world's edge).
    haze: { value: SKY.horizon.getRGB(new Color(), SRGBColorSpace) },
  };
  const mat = new ShaderMaterial({
    uniforms,
    side: BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 haze; uniform float time;
      varying vec3 vDir;
      ${NOISE_GLSL}
      void main() {
        vec3 d = normalize(vDir);
        float up = max(d.y, 0.0);
        vec3 col = mix(horizon, zenith, pow(up, 0.5));
        float s = max(dot(d, sunDir), 0.0);
        // clouds on a flat "ceiling" seen from below
        if (d.y > 0.0) {
          vec2 p = d.xz / (d.y + 0.08) * 1.6 + vec2(time * 0.006, time * 0.002);
          float c = fbm3(p);
          float cover = smoothstep(0.5, 0.78, c) * smoothstep(0.0, 0.22, d.y);
          vec3 cc = mix(vec3(0.78, 0.82, 0.9), vec3(1.0, 0.98, 0.95), smoothstep(0.5, 0.9, c)) + sunCol * pow(s, 6.0) * 0.25;
          col = mix(col, cc, cover * 0.9);
        }
        col += sunCol * (pow(s, 1200.0) * 6.0 + pow(s, 60.0) * 0.25 + pow(s, 6.0) * 0.12);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // below the horizon (high up you look DOWN past the world's edge) it's all haze
        gl_FragColor.rgb = mix(gl_FragColor.rgb, haze, 1.0 - smoothstep(0.0, 0.08, d.y));
      }`,
  });
  const mesh = new Mesh(new SphereGeometry(1, 48, 24), mat);
  mesh.scale.setScalar(5000);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.name = 'sky';
  return { mesh, uniforms };
}

export function createWater(detailMap) {
  const uniforms = UniformsUtils.merge([
    UniformsLib.fog,
    {
      time: { value: 0 },
      sunDir: { value: SKY.sunDir.clone() },
      sunCol: { value: SKY.sun.clone() },
      zenith: { value: SKY.zenith.clone() },
      horizon: { value: SKY.horizon.clone() },
      deep: { value: SKY.deep.clone() },
      detailMap: { value: null },
    },
  ]);
  uniforms.detailMap.value = detailMap;
  const mat = new ShaderMaterial({
    uniforms,
    transparent: true,
    fog: true,
    depthWrite: false,
    vertexShader: `varying vec3 vWPos;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float time; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 zenith; uniform vec3 horizon; uniform vec3 deep;
      uniform sampler2D detailMap;
      varying vec3 vWPos;
      #include <fog_pars_fragment>
      void main() {
        vec2 p = vWPos.xz;
        float t = time;
        // ripples: a few moving waves + two scrolling noise layers
        vec2 g = vec2(
          0.05 * cos(p.x * 0.21 + t * 1.1) + 0.035 * cos(p.x * 0.13 - p.y * 0.17 + t * 0.8) + 0.02 * cos((p.x + p.y) * 0.53 + t * 1.9),
          0.05 * cos(p.y * 0.19 - t * 0.9) + 0.035 * cos(p.y * 0.11 + p.x * 0.07 + t * 0.7) + 0.02 * cos((p.x - p.y) * 0.47 + t * 1.6));
        g += (texture2D(detailMap, p * 0.035 + vec2(t * 0.012, t * 0.007)).rg - 0.5) * 0.22;
        g += (texture2D(detailMap, p * 0.11 - vec2(t * 0.02, -t * 0.015)).rg - 0.5) * 0.12;
        vec3 n = normalize(vec3(g.x, 1.0, g.y));
        vec3 toCam = cameraPosition - vWPos;
        float dist = length(toCam);
        vec3 V = toCam / dist;
        // far away the ripples blur together (stops sparkly noise on the horizon)
        n = normalize(mix(n, vec3(0.0, 1.0, 0.0), smoothstep(150.0, 900.0, dist)));
        float ndv = max(dot(n, V), 0.0);
        float fres = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);
        vec3 R = reflect(-V, n);
        vec3 sky = mix(horizon, zenith, pow(clamp(R.y, 0.0, 1.0), 0.5));
        vec3 col = mix(deep, sky, fres);
        float spec = pow(max(dot(R, sunDir), 0.0), 220.0);
        col += sunCol * spec * 3.0;
        float alpha = mix(0.62, 0.97, fres) + spec;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(1, 1, 1, 1).rotateX(-Math.PI / 2), mat);
  mesh.position.y = SEA;
  mesh.renderOrder = 2;
  mesh.name = 'water';
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

export function createLights() {
  const sun = new DirectionalLight(SKY.sun, 2.5);
  sun.position.copy(SKY.sunDir).multiplyScalar(200);
  // sky light from every direction: strong enough that shady cliffs aren't pitch black
  const hemi = new HemisphereLight(SKY.hemiSky.clone(), SKY.hemiGround.clone(), 1.9);
  // soft light bounced back from the sky on the side facing away from the sun (no shadows)
  const fill = new DirectionalLight(new Color('#a9c4e8'), 0.7);
  fill.position.set(-SKY.sunDir.x, 0.35, -SKY.sunDir.z).multiplyScalar(200);
  return { sun, hemi, fill };
}

export function createFog() {
  return new FogExp2(SKY.horizon.clone(), 0.0008);
}
