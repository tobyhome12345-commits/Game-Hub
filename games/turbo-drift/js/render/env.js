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

// =============================================================
//  …and the same for the SUNNY DAY: blue sky over a pale hazy
//  horizon, a ring of sunlit / shaded buildings, grey street below,
//  and the sun itself (where SUN_DIR points), so the paint shows a
//  bright highlight and the skyline slides across the body.
// =============================================================
export function createDayEnv(renderer, sunDir) {
  const scene = new Scene();
  const geo = new SphereGeometry(10, 48, 24);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const top = new Color('#2f6fd6');
  const hor = new Color('#c4d8ec');
  const bot = new Color('#5a5c60');
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / 10;
    if (t > 0) c.copy(hor).lerp(top, Math.min(1, Math.pow(t, 0.7)));
    else c.copy(hor).lerp(bot, Math.min(1, -t * 5));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new BufferAttribute(col, 3));
  scene.add(new Mesh(geo, new MeshBasicMaterial({ vertexColors: true, side: BackSide })));
  // the skyline: blocks round the horizon, lit on the sun's side
  const sx = sunDir.x;
  const sz = sunDir.z;
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + Math.sin(i * 7.1) * 0.08;
    const w = 1.6 + ((i * 37) % 5) * 0.45;
    const h = 1.2 + ((i * 53) % 7) * 0.5;
    const x = Math.sin(a) * 9.2;
    const z = Math.cos(a) * 9.2;
    const lit = Math.max(0, -(Math.sin(a) * sx + Math.cos(a) * sz)) * 0.9 + 0.35; // faces toward the sun are bright
    const shade = ['#8a8f99', '#a39a8c', '#7d8794', '#b0aaa0', '#6f7784'][i % 5];
    const p = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(shade).multiplyScalar(lit), side: DoubleSide }));
    p.position.set(x, h / 2 - 0.2, z);
    p.lookAt(0, h / 2 - 0.2, 0);
    scene.add(p);
  }
  // only a soft bright patch where the sun is: the sharp sun highlight comes
  // from the real sun light, so it goes away when the car drives into shade
  const halo = new Mesh(new SphereGeometry(1.4, 16, 8), new MeshBasicMaterial({ color: new Color('#ffe8c8').multiplyScalar(3) }));
  halo.position.set(sunDir.x * 9.2, sunDir.y * 9.2, sunDir.z * 9.2);
  scene.add(halo);
  const pm = new PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, 0.02);
  pm.dispose();
  scene.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  return rt.texture;
}
