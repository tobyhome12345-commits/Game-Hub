// =============================================================
//  DUST — little puffs from the tyres when you skid or land
// =============================================================
//  One pool of 160 particles, drawn in a single draw call.
// =============================================================

import { BufferGeometry, BufferAttribute, Points, PointsMaterial, CanvasTexture, Color } from 'three';

const MAX = 160;

export function createDust() {
  const pos = new Float32Array(MAX * 3);
  const col = new Float32Array(MAX * 3);
  const vel = new Float32Array(MAX * 3);
  const life = new Float32Array(MAX);
  const maxLife = new Float32Array(MAX);
  let next = 0;

  const alpha = new Float32Array(MAX);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.setAttribute('alpha', new BufferAttribute(alpha, 1));

  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);

  const material = new PointsMaterial({
    size: 0.9,
    map: new CanvasTexture(c),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    opacity: 0.75,
  });
  // tiny shader tweak: each puff fades out on its own
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute float alpha;\nvarying float vAlpha;\nvoid main() {\n  vAlpha = alpha;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying float vAlpha;\nvoid main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.a *= vAlpha;');
  };
  const points = new Points(geo, material);
  points.frustumCulled = false;
  for (let i = 0; i < MAX; i++) pos[i * 3 + 1] = -1e5; // hide unused

  const dirt = new Color('#b48a62');
  const grass = new Color('#8fae6a');

  function emit(x, y, z, vx, vy, vz, count, onTrail = 1) {
    for (let n = 0; n < count; n++) {
      const i = next;
      next = (next + 1) % MAX;
      pos[i * 3] = x + (Math.random() - 0.5) * 0.3;
      pos[i * 3 + 1] = y + 0.05;
      pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.3;
      vel[i * 3] = vx * 0.3 + (Math.random() - 0.5) * 2;
      vel[i * 3 + 1] = vy + Math.random() * 1.6;
      vel[i * 3 + 2] = vz * 0.3 + (Math.random() - 0.5) * 2;
      maxLife[i] = life[i] = 0.6 + Math.random() * 0.6;
      const tint = onTrail > 0.5 ? dirt : grass;
      const shade = 0.9 + Math.random() * 0.2;
      col[i * 3] = tint.r * shade;
      col[i * 3 + 1] = tint.g * shade;
      col[i * 3 + 2] = tint.b * shade;
    }
  }

  function update(dt) {
    let any = false;
    for (let i = 0; i < MAX; i++) {
      if (life[i] <= 0) continue;
      any = true;
      life[i] -= dt;
      if (life[i] <= 0) {
        pos[i * 3 + 1] = -1e5;
        alpha[i] = 0;
        continue;
      }
      const f = life[i] / maxLife[i];
      alpha[i] = Math.min(1, f * 2.5) * (1 - f * 0.3);
      vel[i * 3 + 1] -= 1.5 * dt; // dust floats, mostly
      const drag = Math.exp(-2.5 * dt);
      vel[i * 3] *= drag;
      vel[i * 3 + 2] *= drag;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
    }
    if (any) {
      geo.attributes.position.needsUpdate = true;
      geo.attributes.alpha.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    }
  }

  function clear() {
    life.fill(0);
    for (let i = 0; i < MAX; i++) pos[i * 3 + 1] = -1e5;
    geo.attributes.position.needsUpdate = true;
  }

  return { points, emit, update, clear };
}
