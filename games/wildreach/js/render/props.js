// =============================================================
//  PROPS — ruins, the Waystone's glowing runes, and the Sky Shards
// =============================================================
//  All ruin blocks are merged into ONE mesh (one draw call) using the
//  terrain's material, so stone gets the same streaky rock detail.
//  Shards are spinning golden crystals with a tall beam of light so
//  you can spot them from far away.
// =============================================================

import {
  BufferGeometry, Float32BufferAttribute, Mesh, Group, MeshBasicMaterial, OctahedronGeometry, CylinderGeometry,
  AdditiveBlending, Color, BoxGeometry, MeshStandardMaterial, DoubleSide,
} from 'three';
import { hash2 } from '../core/noise.js';

const toLin = (c) => Math.pow(c, 2.2);

export function buildRuins(world, material) {
  const pos = [];
  const nor = [];
  const col = [];
  const c = new Color();
  for (const b of world.boxes) {
    // stone colour varies block to block; tops get a little moss
    const r = hash2(b.id, 7, 3);
    const base = b.kind === 'waystone' ? [0.36, 0.38, 0.44] : b.kind === 'standing' ? [0.55, 0.55, 0.52] : [0.62 + r * 0.08, 0.59 + r * 0.06, 0.52 + r * 0.04];
    const moss = [0.36, 0.5, 0.25];
    const faces = [
      // [normal, u axis, v axis] in the block's frame
      [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
      [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
      [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
      [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
      [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
      [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    ];
    const ext = [b.hx, b.hy, b.hz];
    for (const [n, u, v] of faces) {
      // 4 corners of this face (local), split into a 1×N strip so moss can fade down the sides
      const corner = (su, sv) => [0, 1, 2].map((k) => n[k] * ext[k] + u[k] * su * ext[k] + v[k] * sv * ext[k]);
      const quad = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      // standing stones + the Waystone get thinner at the top and a slanted, weathered top
      // (only ever INSIDE the collision box, never sticking out)
      const stone = b.kind === 'standing' || b.kind === 'waystone';
      const slant = stone ? 0.12 + 0.25 * r : 0;
      const shaped = quad.map(([lx, ly, lz]) => {
        if (!stone || ly <= 0) return [lx, ly, lz];
        return [lx * 0.8, ly - slant * (1 + lx / b.hx) * (b.kind === 'waystone' ? 0.4 : 1), lz * 0.8];
      });
      const out = shaped.map(([lx, ly, lz]) => [b.x + lx * b.cos + lz * b.sin, b.y + ly, b.z - lx * b.sin + lz * b.cos]);
      const wn = [n[0] * b.cos + n[2] * b.sin, n[1], -n[0] * b.sin + n[2] * b.cos];
      const shade = (p) => {
        const top = n[1] > 0.5 ? 1 : n[1] < -0.5 ? 0 : Math.max(0, (p[1] - (b.y + b.hy - 0.6)) / 0.6) * 0.7;
        const mm = top * (0.55 + 0.45 * hash2(Math.round(p[0] * 3), Math.round(p[2] * 3), 11));
        c.setRGB(base[0] + (moss[0] - base[0]) * mm, base[1] + (moss[1] - base[1]) * mm, base[2] + (moss[2] - base[2]) * mm);
        // a little darker near the ground
        const g = Math.min(1, Math.max(0.72, (p[1] - (b.y - b.hy)) / 1.2 + 0.72));
        return [toLin(c.r * g), toLin(c.g * g), toLin(c.b * g)];
      };
      for (const i of [0, 1, 2, 0, 2, 3]) {
        pos.push(...out[i]);
        nor.push(...wn);
        col.push(...shade(out[i]));
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  const mesh = new Mesh(g, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'ruins';
  return mesh;
}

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
