// =============================================================
//  CAR REFLECTIONS — a small "city at night" environment map
// =============================================================
//  The glossy paint, glass and chrome reflect this. It's mostly a dark
//  sky with soft cool-white street light from above and the sides (so
//  a white car stays WHITE), plus a few small neon strips (cyan, pink,
//  violet, amber) that slide across the paint as you drive.
// =============================================================

import {
  Scene, Mesh, SphereGeometry, PlaneGeometry, MeshBasicMaterial, BufferAttribute, Color, BackSide, DoubleSide, PMREMGenerator,
} from 'three';

export function createCityEnv(renderer) {
  const scene = new Scene();
  const geo = new SphereGeometry(10, 32, 16);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const top = new Color('#1b1a30');
  const hor = new Color('#2c2a44');
  const bot = new Color('#07070c');
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / 10;
    if (t > 0) c.copy(hor).lerp(top, Math.min(1, t * 1.4));
    else c.copy(hor).lerp(bot, Math.min(1, -t * 3));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new BufferAttribute(col, 3));
  scene.add(new Mesh(geo, new MeshBasicMaterial({ vertexColors: true, side: BackSide })));
  const panel = (w, h, color, k, x, y, z) => {
    const p = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(k), side: DoubleSide }));
    p.position.set(x, y, z);
    p.lookAt(0, 0, 0);
    scene.add(p);
  };
  // street lights: long soft white strips overhead, both sides
  panel(14, 1.4, '#e6e9ff', 2.2, 0, 8.5, 0);
  panel(1.2, 12, '#f2e6d8', 1.4, -6, 6, 0);
  panel(1.2, 12, '#e3e8ff', 1.4, 6, 6, 0);
  // shop fronts low on the horizon: wide, dim, neutral
  panel(16, 1.6, '#c9c6e0', 0.9, 0, 0.8, -9);
  panel(16, 1.6, '#c9c6e0', 0.9, 0, 0.8, 9);
  // small neon accents
  panel(3, 0.4, '#22e5ff', 4, -8, 2, -3);
  panel(0.4, 3, '#ff3d9a', 4, 8, 2.5, 3);
  panel(2.5, 0.35, '#a35bff', 3, 4, 3.5, -8);
  panel(2, 0.3, '#ffb347', 4, -4, 1.6, 8);
  const pm = new PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, 0.03);
  pm.dispose();
  scene.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  return rt.texture;
}
