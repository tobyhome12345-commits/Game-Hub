// =============================================================
//  LIGHT BEAMS — soft cones of light under nearby street lamps
// =============================================================
//  In rain you can SEE the light falling from each lamp. One
//  InstancedMesh of open cones (one draw call), re-picked from the
//  lamps near the camera a few times a second. Knocked-over lamps
//  lose their beam. Additive, brighter at the top, fading at the
//  edges and when you're right inside one.
// =============================================================

import { InstancedMesh, CylinderGeometry, ShaderMaterial, AdditiveBlending, DoubleSide, Matrix4, Vector3, Quaternion, Color, InstancedBufferAttribute, DynamicDrawUsage } from 'three';

// the same warm/cool rule as the light map (city.js)
export function lampColor(p) {
  if (p.tone) return p.tone; // the district's lamp colour (track.js)
  const warm = ((Math.floor(p.x / 140) * 7 + Math.floor(p.z / 140) * 13) & 3) === 0;
  return warm ? '#ffcf94' : '#eef0ff';
}

const CAP = 64;

export function createBeams(simProps, U) {
  // a cone with its tip (the lamp head) at y = 0, opening downward
  const geo = new CylinderGeometry(0.25, 1, 1, 20, 1, true);
  geo.translate(0, -0.5, 0);
  const mat = new ShaderMaterial({
    uniforms: { uFog: U.uFog, uRain: U.uRain, uBeams: { value: 1 } },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vW;
      varying vec3 vN;
      varying float vY;
      varying vec3 vC;
      void main(){
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.);
        vW = w.xyz;
        vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
        vY = -position.y; // 0 at the lamp → 1 at the ground
        vC = instanceColor;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec2 uFog;
      uniform float uRain;
      uniform float uBeams;
      varying vec3 vW;
      varying vec3 vN;
      varying float vY;
      varying vec3 vC;
      void main(){
        vec3 V = normalize(cameraPosition - vW);
        float face = abs(dot(normalize(vN), V));
        float body = pow(face, 2.2);             // the middle looks thicker than the rim
        float top = (1. - vY) * (1. - vY) * .8 + .2;
        float d = length(vW - cameraPosition);
        float near = smoothstep(2., 9., d);       // fade when you drive through one
        float far = 1. - smoothstep(uFog.x * 1.2, uFog.y * .5, d);
        float k = body * top * near * far * (.35 + .65 * uRain) * uBeams * .2;
        gl_FragColor = vec4(vC * k, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new InstancedMesh(geo, mat, CAP);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
  mesh.instanceColor.setUsage(DynamicDrawUsage);

  const lamps = simProps.items.filter((p) => p.kind === 'lamp' && p.src.style !== 'flood');
  // a 40 m grid of lamps, for "which lamps are near the car"
  const LG = 40;
  const lgrid = new Map();
  for (const p of lamps) {
    const k = Math.floor(p.x0 / LG) * 4096 + Math.floor(p.z0 / LG);
    if (!lgrid.has(k)) lgrid.set(k, []);
    lgrid.get(k).push(p);
  }
  const found = [];
  // up to n standing lamps nearest (x, z): [{ x, y, z, d, color, lantern }]
  function near(x, z, n) {
    found.length = 0;
    const i0 = Math.floor(x / LG);
    const j0 = Math.floor(z / LG);
    for (let i = i0 - 1; i <= i0 + 1; i++)
      for (let j = j0 - 1; j <= j0 + 1; j++) {
        const L = lgrid.get(i * 4096 + j);
        if (!L) continue;
        for (const p of L) {
          if (p.down) continue;
          const lantern = p.src.style === 'lantern';
          const reach = lantern ? 0 : 2.2;
          const hx = p.x + Math.sin(p.ang) * reach;
          const hz = p.z + Math.cos(p.ang) * reach;
          found.push({ x: hx, y: lantern ? 3.1 : 7.5, z: hz, d: Math.hypot(hx - x, hz - z), color: lantern ? '#ffb070' : lampColor(p.src), lantern });
        }
      }
    found.sort((a, b) => a.d - b.d);
    return found.slice(0, n);
  }
  const m4 = new Matrix4();
  const q = new Quaternion();
  const pos = new Vector3();
  const scl = new Vector3();
  const col = new Color();
  const pick = [];
  let timer = 0;
  function update(cam, dt) {
    timer -= dt;
    if (timer > 0) return;
    timer = 0.25;
    pick.length = 0;
    for (const p of lamps) {
      if (p.down) continue;
      const d = Math.hypot(p.x - cam.x, p.z - cam.z);
      if (d < 130) pick.push([d, p]);
    }
    pick.sort((a, b) => a[0] - b[0]);
    const n = Math.min(CAP, pick.length);
    for (let i = 0; i < n; i++) {
      const p = pick[i][1];
      const lantern = p.src.style === 'lantern';
      const ox = Math.sin(p.ang);
      const oz = Math.cos(p.ang);
      const reach = lantern ? 0 : 2.2;
      const hy = lantern ? 3.15 : 7.55;
      pos.set(p.x + ox * reach, hy, p.z + oz * reach);
      const r = lantern ? 1.6 : 4.2;
      scl.set(r, hy, r);
      m4.compose(pos, q, scl);
      mesh.setMatrixAt(i, m4);
      col.set(lantern ? '#ffb070' : lampColor(p.src));
      mesh.setColorAt(i, col);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  }
  return { mesh, update, material: mat, near };
}
