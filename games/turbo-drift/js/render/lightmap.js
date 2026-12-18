// =============================================================
//  LIGHT MAP — every street lamp, shop window and sign, baked once
// =============================================================
//  A 2.5 m-per-texel texture over the whole city. Each light adds a
//  soft round pool ((1 - d²/r²)²). The world shader reads it for the
//  light on the ground / walls and for wet-road reflections.
//  Stored as sqrt(light / LM_SCALE) in bytes (more detail in the darks).
//  Alpha = where the light SOURCES are (lamp heads, signs) — the wet
//  road shader stretches these into long reflection streaks.
// =============================================================

import { DataTexture, RGBAFormat, UnsignedByteType, LinearFilter, LinearMipmapLinearFilter, ClampToEdgeWrapping } from 'three';
import { LM_SCALE } from './worldMat.js';

export const LM = { x0: -1600, z0: -1600, size: 3200, res: 1280 };

export function makeLightMap(lights) {
  const N = LM.res;
  const k = N / LM.size; // texels per metre
  const acc = new Float32Array(N * N * 3);
  const src = new Float32Array(N * N); // alpha: just the light SOURCES (small bright spots) for wet-road streaks
  for (const L of lights) {
    const cx = (L.x - LM.x0) * k;
    const cz = (L.z - LM.z0) * k;
    const rr = L.r * k;
    const i0 = Math.max(0, Math.floor(cx - rr));
    const i1 = Math.min(N - 1, Math.ceil(cx + rr));
    const j0 = Math.max(0, Math.floor(cz - rr));
    const j1 = Math.min(N - 1, Math.ceil(cz + rr));
    const inv = 1 / (rr * rr);
    for (let j = j0; j <= j1; j++) {
      const dz = j + 0.5 - cz;
      for (let i = i0; i <= i1; i++) {
        const dx = i + 0.5 - cx;
        const q = 1 - (dx * dx + dz * dz) * inv;
        if (q <= 0) continue;
        const f = q * q * L.i;
        const o = (j * N + i) * 3;
        acc[o] += L.c[0] * f;
        acc[o + 1] += L.c[1] * f;
        acc[o + 2] += L.c[2] * f;
      }
    }
    if (!L.s) continue;
    const sr = Math.max(1.2, L.s * k);
    const sinv = 1 / (sr * sr);
    for (let j = Math.max(0, Math.floor(cz - sr)); j <= Math.min(N - 1, Math.ceil(cz + sr)); j++)
      for (let i = Math.max(0, Math.floor(cx - sr)); i <= Math.min(N - 1, Math.ceil(cx + sr)); i++) {
        const q = 1 - ((i + 0.5 - cx) ** 2 + (j + 0.5 - cz) ** 2) * sinv;
        if (q > 0) src[j * N + i] += q * L.si;
      }
  }
  const data = new Uint8Array(N * N * 4);
  for (let p = 0, o = 0; p < N * N; p++, o += 3) {
    // soft knee so crowded spots don't clip
    for (let c = 0; c < 3; c++) {
      const v = acc[o + c];
      const s = v / (1 + v * 0.15);
      data[p * 4 + c] = Math.min(255, Math.round(Math.sqrt(s / LM_SCALE) * 255));
    }
    data[p * 4 + 3] = Math.min(255, Math.round(Math.sqrt(Math.min(1, src[p])) * 255));
  }
  const t = new DataTexture(data, N, N, RGBAFormat, UnsignedByteType);
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

// read the light at a point (CPU side: tints the car)
export function lightAtFactory(tex) {
  const N = LM.res;
  const d = tex.image.data;
  const k = N / LM.size;
  return (x, z, out) => {
    const i = Math.max(0, Math.min(N - 1, Math.floor((x - LM.x0) * k)));
    const j = Math.max(0, Math.min(N - 1, Math.floor((z - LM.z0) * k)));
    const o = (j * N + i) * 4;
    for (let c = 0; c < 3; c++) {
      const v = d[o + c] / 255;
      out[c] = v * v * LM_SCALE;
    }
    return out;
  };
}
