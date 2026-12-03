// =============================================================
//  PROPS — the Waystone's glowing runes, and the Sky Shards
// =============================================================
//  (The ruins themselves are built in ruins.js, the camp in camp.js.)
//  Shards are spinning golden crystals with a tall beam of light so
//  you can spot them from far away.
// =============================================================

import {
  BufferGeometry, Float32BufferAttribute, Mesh, Group, MeshBasicMaterial, OctahedronGeometry, CylinderGeometry,
  AdditiveBlending, Color, BoxGeometry, MeshStandardMaterial, DoubleSide,
} from 'three';
import { hash2 } from '../core/noise.js';

const toLin = (c) => Math.pow(c, 2.2);

// glowing rune bands on the Waystone pillar (brighter once it's been touched)
export function buildWaystoneGlow(world) {
  const b = world.waystone;
  const g = new Group();
  const m = new MeshBasicMaterial({ color: new Color('#7ff3e0'), transparent: true, opacity: 0.85 });
  for (let i = 0; i < 3; i++) {
    const band = new Mesh(new BoxGeometry(b.hx * 2 + 0.04, 0.07, b.hz * 2 + 0.04), m);
    band.position.set(b.x, b.y - b.hy + 1.0 + i * 0.75, b.z);
    band.rotation.y = b.yaw;
    const f = 1 - 0.2 * ((1.0 + i * 0.75) / (2 * b.hy)); // the pillar tapers
    band.scale.set(f, 1, f);
    g.add(band);
  }
  // a soft glow column above it
  const beam = new Mesh(
    new CylinderGeometry(0.5, 0.9, 6, 12, 1, true),
    new MeshBasicMaterial({ color: new Color('#5ee8d0'), transparent: true, opacity: 0.12, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }),
  );
  beam.position.set(b.x, b.y + b.hy + 3, b.z);
  g.add(beam);
  g.userData.material = m;
  g.userData.beam = beam;
  return g;
}

export function buildShards(world) {
  const group = new Group();
  const items = [];
  const crystalMat = new MeshStandardMaterial({ color: '#ffd36b', emissive: new Color('#ffb52e'), emissiveIntensity: 1.6, roughness: 0.25, metalness: 0.1 });
  const haloMat = new MeshBasicMaterial({ color: '#ffe9a8', transparent: true, opacity: 0.25, blending: AdditiveBlending, depthWrite: false });
  const beamMat = new MeshBasicMaterial({ color: '#ffb43c', transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false });
  const crystalGeo = new OctahedronGeometry(0.32, 0).scale(0.75, 1.5, 0.75);
  const haloGeo = new OctahedronGeometry(0.55, 1);
  const beamGeo = new CylinderGeometry(0.35, 0.35, 160, 10, 1, true).translate(0, 80, 0);
  for (const s of world.shards) {
    const g = new Group();
    g.position.set(s.x, s.y, s.z);
    const crystal = new Mesh(crystalGeo, crystalMat);
    crystal.castShadow = true;
    g.add(crystal);
    const halo = new Mesh(haloGeo, haloMat);
    g.add(halo);
    const beam = new Mesh(beamGeo, beamMat);
    beam.position.y = 0.3;
    g.add(beam);
    group.add(g);
    items.push({ shard: s, g, crystal, halo, beam, taken: false, t: 0 });
  }
  return {
    group,
    items,
    update(time, dt) {
      for (const it of items) {
        if (it.taken) {
          // fly up and fade
          it.t += dt;
          it.g.position.y += dt * 6;
          it.g.scale.setScalar(Math.max(0.001, 1 - it.t * 1.5));
          if (it.t > 0.7) it.g.visible = false;
          continue;
        }
        it.crystal.rotation.y = time * 1.4;
        it.g.position.y = it.shard.y + Math.sin(time * 2 + it.shard.x) * 0.12;
        it.halo.scale.setScalar(1 + Math.sin(time * 3 + it.shard.z) * 0.12);
      }
    },
    take(id) {
      const it = items.find((i) => i.shard.id === id);
      if (it) it.taken = true;
    },
    hideTaken(ids) {
      for (const it of items) if (ids.includes(it.shard.id)) it.g.visible = false;
    },
  };
}
