// =============================================================
//  THE DAWNSTAFF — a pale ash-wood staff with a glowing dawnstone
// =============================================================
//  Built by code: a tapered shaft with brass bands and a leather grip,
//  three curling wooden tines at the top cradling a warm glowing
//  crystal. Its origin is the GRIP (where the right hand holds it), and
//  the head points along +y.
//  glow(k) brightens the crystal (0 = resting, 1 = fully charged).
// =============================================================

import {
  BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, AdditiveBlending,
  CylinderGeometry, OctahedronGeometry, TorusGeometry, TubeGeometry, CatmullRomCurve3, Vector3, Color, SphereGeometry,
  Sprite, SpriteMaterial, DataTexture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const STAFF = {
  below: 0.74, // grip -> butt (m)
  above: 0.7, // grip -> top of the shaft (the head sits on it)
  second: -0.32, // where a second hand holds on (along the staff, from the grip)
  tip: 0.86, // grip -> the crystal's middle
};

function paint(geo, hex) {
  const c = new Color(hex);
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  if (geo.index) geo = geo.toNonIndexed();
  return geo;
}

// a soft round glow (bright middle fading to nothing), shared by every staff
let glowTex = null;
function softGlow() {
  if (glowTex) return glowTex;
  const R = 64;
  const d = new Uint8Array(R * R * 4);
  for (let y = 0; y < R; y++) {
    for (let x = 0; x < R; x++) {
      const r = Math.min(1, Math.hypot(x + 0.5 - R / 2, y + 0.5 - R / 2) / (R / 2));
      const o = (y * R + x) * 4;
      d[o] = d[o + 1] = d[o + 2] = 255;
      d[o + 3] = Math.round(255 * (1 - r) ** 2.2);
    }
  }
  glowTex = new DataTexture(d, R, R);
  glowTex.needsUpdate = true;
  return glowTex;
}

export function buildStaff() {
  const g = new Group();
  g.name = 'dawnstaff';
  const parts = [];
  const S = STAFF;
  // the shaft: pale ash, a little thicker toward the head
  const shaft = new CylinderGeometry(0.019, 0.015, S.below + S.above, 10, 1);
  shaft.translate(0, (S.above - S.below) / 2, 0);
  parts.push(paint(shaft, '#d9c39a'));
  // leather grip wrap (a spiral of ridges) where the hand holds it
  for (let i = 0; i < 7; i++) {
    const r = new TorusGeometry(0.0205, 0.0045, 5, 12);
    r.rotateX(Math.PI / 2);
    r.rotateZ(0.18);
    r.translate(0, -0.1 + i * 0.033, 0);
    parts.push(paint(r, i % 2 ? '#6b4428' : '#7c5030'));
  }
  // brass bands
  for (const y of [-S.below + 0.03, -0.15, 0.16, S.above - 0.04]) {
    const b = new CylinderGeometry(0.023, 0.023, 0.022, 12, 1);
    b.translate(0, y, 0);
    parts.push(paint(b, '#d8a84a'));
  }
  // a rounded butt cap
  const cap = new SphereGeometry(0.02, 8, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  cap.translate(0, -S.below, 0);
  parts.push(paint(cap, '#b88a3c'));
  // the head: three tines curl up and in around the crystal
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const pts = [
      [0.012, S.above - 0.02],
      [0.045, S.above + 0.04],
      [0.07, S.above + 0.11],
      [0.058, S.above + 0.19],
      [0.022, S.above + 0.235],
    ].map(([r, y]) => new Vector3(ca * r, y, sa * r));
    const tube = new TubeGeometry(new CatmullRomCurve3(pts), 10, 0.0095, 5, false);
    parts.push(paint(tube, '#c9ad80'));
  }
  const wood = new Mesh(mergeGeometries(parts), new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08 }));
  wood.castShadow = true;
  g.add(wood);
  // the dawnstone
  const crystalMat = new MeshStandardMaterial({ color: new Color('#ffd9a8'), emissive: new Color('#ff9a4a'), emissiveIntensity: 1.6, roughness: 0.25, metalness: 0.1 });
  const crystal = new Mesh(new OctahedronGeometry(0.055, 0), crystalMat);
  crystal.scale.set(0.8, 1.35, 0.8);
  crystal.position.y = S.tip;
  g.add(crystal);
  // a soft glow (bigger + brighter while charging)
  const haloMat = new SpriteMaterial({ map: softGlow(), color: new Color('#ffa64d'), transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false });
  const halo = new Sprite(haloMat);
  halo.position.y = S.tip;
  halo.scale.setScalar(0.32);
  g.add(halo);

  let glowK = 0;
  return {
    group: g,
    crystal,
    // 0 resting .. 1 fully charged; `flash` = a short bright pop (a burst)
    glow(k, time, flash = 0) {
      glowK = k;
      const pulse = 0.5 + 0.5 * Math.sin(time * (3 + 10 * k));
      crystalMat.emissiveIntensity = 1.4 + 2.5 * k + 0.4 * pulse * k + 4 * flash;
      crystal.rotation.y = time * (0.8 + 5 * k);
      halo.scale.setScalar(0.32 * (1 + 1.2 * k + 0.2 * pulse * k + 2.5 * flash));
      haloMat.opacity = 0.45 + 0.35 * k + 0.2 * flash;
    },
    get level() {
      return glowK;
    },
  };
}

// a flat ring of light on the ground (the burst): scale it out and fade it
export function buildBurstRing() {
  const pos = [];
  const N = 48;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2;
    const a1 = ((i + 1) / N) * Math.PI * 2;
    for (const [a, b] of [[a0, a1]]) {
      // a band from radius 0.82 to 1 (the ring's edge) as two triangles
      const p = (r, t) => [Math.cos(t) * r, 0, Math.sin(t) * r];
      pos.push(...p(0.82, a), ...p(1, b), ...p(1, a), ...p(0.82, a), ...p(0.82, b), ...p(1, b));
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  const mat = new MeshBasicMaterial({ color: new Color('#ffc277'), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: 2 });
  const ring = new Mesh(geo, mat);
  ring.visible = false;
  ring.frustumCulled = false;
  return ring;
}
