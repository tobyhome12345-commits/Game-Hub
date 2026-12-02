// =============================================================
//  MATERIALS — shiny neon robots, guns and pickups
// =============================================================
//  neonMaterial(): a "real" metal/paint material (it reflects a
//  little neon city that we draw once at load time), plus:
//   • glow   — per-vertex: glowing parts ignore lighting
//   • pbr    — per-vertex metalness + roughness, so ONE mesh can
//              mix shiny metal, matte paint and rubber
//   • rim    — a coloured outline-light on the edges (cyan on one
//              side, pink on the other) so robots pop out of the dark
//  The world itself stays "baked" (cheap) — only the small things
//  you look at up close use this material.
// =============================================================

import {
  MeshStandardMaterial, MeshBasicMaterial, Color, Scene, Mesh, SphereGeometry, PlaneGeometry,
  BufferAttribute, BackSide, DoubleSide, PMREMGenerator,
} from 'three';

// finishes: [metalness, roughness]
export const FIN = {
  paint: [0.25, 0.5], // painted armor
  metal: [0.95, 0.28], // bare polished metal
  steel: [0.8, 0.45], // brushed metal
  rubber: [0.0, 0.85], // grips, soles, gloves
  glass: [0.6, 0.08], // visor, lenses
  glow: [0.0, 0.5], // glowing bits (lighting doesn't matter)
};

export function neonMaterial({ rimA = '#22e5ff', rimB = '#ff3d9a', rim = 0.5, glow = 1.15, env = 1, ...extra } = {}) {
  const m = new MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 1, ...extra });
  m.envMapIntensity = env;
  const u = {
    rimA: { value: new Color(rimA) },
    rimB: { value: new Color(rimB) },
    rimStrength: { value: rim },
    glowBoost: { value: glow },
  };
  m.userData.u = u;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader.replace(
      'void main() {',
      'attribute float glow;\nattribute vec2 pbr;\nvarying float vGlow;\nvarying vec2 vPbr;\nvoid main() {\n  vGlow = glow;\n  vPbr = pbr;',
    );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        'uniform vec3 rimA;\nuniform vec3 rimB;\nuniform float rimStrength;\nuniform float glowBoost;\nvarying float vGlow;\nvarying vec2 vPbr;\nvoid main() {',
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * vPbr.x;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = max(roughness * vPbr.y, 0.12);')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vGlow * glowBoost;',
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          float fr = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
          fr = fr * fr * fr * (1.0 - vGlow);
          outgoingLight += mix(rimB, rimA, normal.x * 0.5 + 0.5) * fr * rimStrength;
          // never output crazy-bright or broken (NaN) pixels: High's glow pass would smear them into boxes
          outgoingLight = clamp(outgoingLight, 0.0, 40.0);
          if (any(isnan(outgoingLight))) outgoingLight = vec3(0.0);
        }
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'neon-std-v2';
  return m;
}

// ---------------------------------------------------------------
//  A tiny neon "room" turned into reflections (built once, ~1 ms)
// ---------------------------------------------------------------
export function createNeonEnv(renderer) {
  const scene = new Scene();
  const geo = new SphereGeometry(10, 32, 16);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const top = new Color('#1a1440');
  const hor = new Color('#3a1d63');
  const bot = new Color('#0a0916');
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / 10;
    if (t > 0) c.copy(hor).lerp(top, Math.min(1, t * 1.4));
    else c.copy(hor).lerp(bot, Math.min(1, -t * 3));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new BufferAttribute(col, 3));
  scene.add(new Mesh(geo, new MeshBasicMaterial({ vertexColors: true, side: BackSide })));
  // glowing panels = the neon signs and windows that shiny things reflect
  const panel = (w, h, color, k, x, y, z) => {
    const p = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(k), side: DoubleSide }));
    p.position.set(x, y, z);
    p.lookAt(0, 0, 0);
    scene.add(p);
  };
  panel(6, 1.2, '#22e5ff', 6, -8, 1.5, -2); // cyan sign, left
  panel(1, 6, '#22e5ff', 4, -6, 0.5, 6);
  panel(6, 1.2, '#ff3d9a', 6, 8, 1, 2); // pink sign, right
  panel(1, 5, '#ff3d9a', 4, 5, 0, -7);
  panel(8, 3, '#a35bff', 2.5, 0, 8, 0); // violet sky glow
  panel(4, 0.6, '#ffd23f', 5, 2, 2.5, -8); // yellow strip
  panel(5, 2, '#dfe6ff', 3, -2, 7, 4); // soft white "moon" light
  const pm = new PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, 0.035);
  pm.dispose();
  scene.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  return rt.texture;
}
