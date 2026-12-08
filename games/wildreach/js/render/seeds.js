// =============================================================
//  SUN SEEDS — the glowing seeds your fox digs up
// =============================================================
//  A seed is hidden until the fox has dug it up (F.dug): then a little
//  mound of fresh earth shows, and a golden seed with a tiny sprout
//  hops out of it and floats there, glowing, until you pick it up
//  (taken(id), from main.js). The mound stays. While the fox digs,
//  dirt flies out behind its front paws (ONE Points for all of it).
// =============================================================

import { Group, Mesh, IcosahedronGeometry, ConeGeometry, SphereGeometry, MeshStandardMaterial, Sprite, SpriteMaterial, CanvasTexture, AdditiveBlending, Points, BufferGeometry, BufferAttribute, PointsMaterial } from 'three';

const DIRT = 48; // dirt bits in the air at once (most)
const SHOW = 140; // m: mounds and seeds further away aren't drawn

function haloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,240,190,1)');
  r.addColorStop(0.25, 'rgba(255,200,90,0.55)');
  r.addColorStop(1, 'rgba(255,170,40,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

export function createSeedsView(world, F, taken) {
  const group = new Group();
  group.name = 'seeds';
  // ---- shared shapes ----
  const seedGeo = new IcosahedronGeometry(0.075, 1);
  seedGeo.scale(1, 1.35, 1);
  const seedMat = new MeshStandardMaterial({ color: '#ffd04a', emissive: '#ffa823', emissiveIntensity: 1.5, roughness: 0.35 });
  const sproutGeo = new ConeGeometry(0.022, 0.1, 6);
  sproutGeo.translate(0, 0.14, 0);
  const sproutMat = new MeshStandardMaterial({ color: '#86dc5c', emissive: '#3f8f22', emissiveIntensity: 0.5, roughness: 0.6 });
  const moundGeo = new SphereGeometry(0.42, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  moundGeo.scale(1, 0.26, 1);
  const moundMat = new MeshStandardMaterial({ color: '#5b3d24', roughness: 1 });
  const haloMat = new SpriteMaterial({ map: haloTexture(), color: '#ffd889', blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 });

  const items = world.seeds.map((s, i) => {
    const g = new Group();
    g.position.set(s.x, s.y, s.z);
    g.visible = false;
    const mound = new Mesh(moundGeo, moundMat);
    mound.position.y = -0.03;
    mound.receiveShadow = true;
    g.add(mound);
    const seed = new Group();
    const body = new Mesh(seedGeo, seedMat);
    body.castShadow = true;
    seed.add(body, new Mesh(sproutGeo, sproutMat));
    const halo = new Sprite(haloMat);
    halo.scale.set(0.85, 0.85, 1);
    seed.add(halo);
    seed.visible = false;
    g.add(seed);
    group.add(g);
    return { s, i, g, seed, pop: F.dug.has(s.id) ? 1 : 0 };
  });

  // ---- dirt flicked out while digging ----
  const pos = new Float32Array(DIRT * 3);
  const vel = new Float32Array(DIRT * 3);
  const life = new Float32Array(DIRT);
  const geo = new BufferGeometry();
  const attr = new BufferAttribute(pos, 3); // (updated every frame: no copy)
  geo.setAttribute('position', attr);
  const dirt = new Points(geo, new PointsMaterial({ color: '#6a4a2c', size: 0.05, sizeAttenuation: true }));
  dirt.frustumCulled = false;
  dirt.visible = false;
  group.add(dirt);
  let next = 0;
  let spawnT = 0;

  return {
    group,
    update(dt, time, cam) {
      // seeds
      for (const it of items) {
        const dug = F.dug.has(it.s.id);
        const near = Math.hypot(it.s.x - cam.x, it.s.z - cam.z) < SHOW;
        it.g.visible = dug && near;
        if (!it.g.visible) continue;
        const left = !taken(it.s.id);
        it.seed.visible = left;
        if (!left) continue;
        it.pop = Math.min(1, it.pop + dt * 2.2);
        // (hops out of the hole, then floats and turns)
        const hop = it.pop < 1 ? Math.sin(it.pop * Math.PI) * 0.35 + it.pop * 0.24 : 0.24 + Math.sin(time * 2.2 + it.i) * 0.04;
        it.seed.position.y = hop;
        it.seed.rotation.y = time * 1.3 + it.i;
        it.seed.scale.setScalar(0.4 + 0.6 * Math.min(1, it.pop * 1.6));
      }
      haloMat.opacity = 0.7 + Math.sin(time * 3) * 0.15;
      // dirt: while the fox digs, a few bits a frame fly back past its hind legs
      const f = F.fox;
      let alive = false;
      if (f.state === 'dig' && dt > 0) {
        spawnT += dt * 40;
        const fx = -Math.sin(f.yaw);
        const fz = -Math.cos(f.yaw);
        while (spawnT >= 1) {
          spawnT -= 1;
          const k = next++ % DIRT;
          const side = (Math.random() - 0.5) * 0.16;
          pos[k * 3] = f.x + fx * 0.22 + fz * side;
          pos[k * 3 + 1] = f.y + 0.04;
          pos[k * 3 + 2] = f.z + fz * 0.22 - fx * side;
          const back = 1.2 + Math.random() * 1.4;
          vel[k * 3] = -fx * back + (Math.random() - 0.5) * 0.8;
          vel[k * 3 + 1] = 1.3 + Math.random() * 1.6;
          vel[k * 3 + 2] = -fz * back + (Math.random() - 0.5) * 0.8;
          life[k] = 0.55 + Math.random() * 0.3;
        }
      }
      for (let k = 0; k < DIRT; k++) {
        if (life[k] <= 0) {
          pos[k * 3 + 1] = -9999;
          continue;
        }
        life[k] -= dt;
        vel[k * 3 + 1] -= 9.8 * dt;
        pos[k * 3] += vel[k * 3] * dt;
        pos[k * 3 + 1] += vel[k * 3 + 1] * dt;
        pos[k * 3 + 2] += vel[k * 3 + 2] * dt;
        alive = true;
      }
      dirt.visible = alive;
      if (alive) attr.needsUpdate = true;
    },
  };
}
