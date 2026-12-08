// =============================================================
//  CAMERA — third-person, orbits with the mouse, never goes into rock
// =============================================================

import { groundHeight, SEA } from './core/terrain.js';
import { propTop } from './core/colliders.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createCameraRig(camera, world) {
  const rig = {
    yaw: 0,
    pitch: 0.28, // looking a little down
    dist: 6,
    wantDist: 6,
    fov: 60,
    target: { x: 0, y: 0, z: 0 },
    shown: 6, // distance actually used after collision (smoothed)
    sens: 1,
    invert: false,
    shake: 0, // a big thump nearby (metres of wobble, dies away)
  };

  // is this point inside a ruin block?
  function inBlock(x, y, z) {
    for (const b of world.boxes) {
      const dx = x - b.x;
      const dz = z - b.z;
      if (Math.abs(dx) > b.r + 0.3 || Math.abs(dz) > b.r + 0.3) continue;
      const lx = dx * b.cos - dz * b.sin;
      const lz = dx * b.sin + dz * b.cos;
      if (Math.abs(lx) < b.hx + 0.25 && Math.abs(lz) < b.hz + 0.25 && Math.abs(y - b.y) < b.hy + 0.25) return true;
    }
    return false;
  }

  // is this point inside a tree trunk, rock, log or stump? (leaves and bushes are fine: they dissolve)
  function inWild(x, y, z) {
    if (!world.trunks) return false;
    for (const t of world.trunks(x, z)) {
      if (t.kind === 'bush' || t.kind === 'fire') continue;
      if (t.stand) {
        if (y < t.top + 0.25 && y < propTop(t, x, z, 0.2) + 0.25) return true;
      } else if (y > t.y && y < t.top + 0.2 && (x - t.x) ** 2 + (z - t.z) ** 2 < (t.r + 0.25) ** 2) return true;
    }
    return false;
  }

  rig.look = (dx, dy) => {
    rig.yaw -= dx * 0.0024 * rig.sens;
    rig.pitch += dy * 0.0022 * rig.sens * (rig.invert ? -1 : 1);
    rig.pitch = clamp(rig.pitch, -0.95, 1.35);
  };
  rig.zoom = (w) => {
    rig.wantDist = clamp(rig.wantDist * (w > 0 ? 1.15 : 1 / 1.15), 2.6, 14);
  };

  rig.snap = (p) => {
    rig.target.x = p.x;
    rig.target.y = p.y + 1.55;
    rig.target.z = p.z;
    rig.shown = rig.dist;
  };

  // p = interpolated player position; state = player state
  rig.update = (p, state, dt) => {
    // follow smoothly (a bit looser vertically so jumps and steps don't jolt)
    const ty = p.y + (state === 'swim' ? 1.25 : state === 'climb' ? 1.2 : 1.55);
    const k = 1 - Math.exp(-dt * 14);
    const ky = 1 - Math.exp(-dt * (state === 'air' || state === 'glide' ? 6 : 10));
    rig.target.x += (p.x - rig.target.x) * k;
    rig.target.z += (p.z - rig.target.z) * k;
    rig.target.y += (ty - rig.target.y) * ky;
    const want = rig.wantDist + (state === 'glide' ? 2.5 : 0);
    rig.dist += (want - rig.dist) * (1 - Math.exp(-dt * 4));

    const cp = Math.cos(rig.pitch);
    const dirX = Math.sin(rig.yaw) * cp;
    const dirY = Math.sin(rig.pitch);
    const dirZ = Math.cos(rig.yaw) * cp;
    // walk out from the target until we'd hit ground or a block
    let d = rig.dist;
    const steps = 24;
    for (let i = 1; i <= steps; i++) {
      const t = (rig.dist * i) / steps;
      const x = rig.target.x + dirX * t;
      const y = rig.target.y + dirY * t;
      const z = rig.target.z + dirZ * t;
      if (y < groundHeight(x, z) + 0.45 || inBlock(x, y, z) || inWild(x, y, z)) {
        d = Math.max(0.8, t - rig.dist / steps);
        break;
      }
    }
    // pull in fast, ease back out slowly
    rig.shown = d < rig.shown ? d : rig.shown + (d - rig.shown) * (1 - Math.exp(-dt * 3));
    let cx = rig.target.x + dirX * rig.shown;
    let cy = rig.target.y + dirY * rig.shown;
    let cz = rig.target.z + dirZ * rig.shown;
    cy = Math.max(cy, groundHeight(cx, cz) + 0.35, SEA + 0.3);
    if (rig.shake > 0.002) {
      const k = rig.shake;
      cx += (Math.random() - 0.5) * k;
      cy += (Math.random() - 0.5) * k * 0.7;
      cz += (Math.random() - 0.5) * k;
      rig.shake *= Math.exp(-dt * 7);
    } else rig.shake = 0;
    camera.position.set(cx, cy, cz);
    camera.lookAt(rig.target.x, rig.target.y, rig.target.z);
    const wantFov = state === 'glide' ? 68 : 60;
    rig.fov += (wantFov - rig.fov) * (1 - Math.exp(-dt * 3));
    if (Math.abs(camera.fov - rig.fov) > 0.05) {
      camera.fov = rig.fov;
      camera.updateProjectionMatrix();
    }
  };
  return rig;
}
