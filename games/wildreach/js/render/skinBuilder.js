// =============================================================
//  SKIN BUILDER — shape helpers for the code-built skinned creatures
// =============================================================
//  Every creature (gloom creatures, the fox) is ONE skinned mesh built
//  from simple shapes. add(geometry, colour, weights, glow) appends a
//  shape: colour can be a function of the vertex, weights a bone name or
//  a function returning [[bone, weight], ...]. done() gives the geometry
//  (position, normal, color, glow, skinIndex, skinWeight).
// =============================================================

import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, SphereGeometry, CylinderGeometry, ConeGeometry, Vector3, Quaternion, Color } from 'three';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// the shape helpers, for any skeleton (BI: bone name -> index)
export function makeBuilder(BI, mottle = 0.3) {
  const pos = [];
  const nor = [];
  const col = [];
  const glo = [];
  const si = [];
  const sw = [];
  const idx = [];
  const _c = new Color();
  // a few noisy blotches so the dark body isn't flat
  const blot = (x, y, z) => 1 - mottle / 2 + mottle * (0.5 + 0.5 * Math.sin(x * 23.1 + y * 17.3) * Math.sin(z * 19.7 - y * 11.1));
  function add(geo, color, weights, glow = 0) {
    const g = geo.index ? geo : geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    const base = pos.length / 3;
    const P = g.attributes.position;
    const N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i);
      const y = P.getY(i);
      const z = P.getZ(i);
      pos.push(x, y, z);
      nor.push(N.getX(i), N.getY(i), N.getZ(i));
      const c = typeof color === 'function' ? color(x, y, z, _c) : color;
      const k = blot(x, y, z) * (0.8 + 0.2 * (N.getY(i) * 0.5 + 0.5));
      col.push(c.r * k, c.g * k, c.b * k);
      glo.push(typeof glow === 'function' ? glow(x, y, z) : glow);
      let w = typeof weights === 'string' ? weights : weights(x, y, z);
      if (typeof w === 'string') w = [[w, 1]]; // (one bone by name)
      for (let j = 0; j < 4; j++) {
        si.push(w[j] ? BI[w[j][0]] : 0);
        sw.push(w[j] ? w[j][1] : 0);
      }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) idx.push(base + i);
  }
  const blend = (a, b, t) => (t <= 0.001 ? [[a, 1]] : t >= 0.999 ? [[b, 1]] : [[a, 1 - t], [b, t]]);
  // a cylinder from a to b (radius r0 at a, r1 at b)
  const _u = new Vector3(0, 1, 0);
  const _q = new Quaternion();
  function limb(a, b, r0, r1, seg = 8) {
    const A = new Vector3(...a);
    const B = new Vector3(...b);
    const d = B.clone().sub(A);
    const g = new CylinderGeometry(r1, r0, d.length(), seg, 3);
    _q.setFromUnitVectors(_u, d.clone().normalize());
    g.applyQuaternion(_q);
    g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    return g;
  }
  // a smooth tube from a to b whose radius follows `prof` (rings spread evenly), ends rounded
  function tube(a, b, prof, seg = 10) {
    const A = new Vector3(...a);
    const B = new Vector3(...b);
    const d = B.clone().sub(A);
    const L = d.length();
    const p = [];
    const ix = [];
    const n = prof.length;
    // rings: a rounded cap, the profile, a rounded cap
    const rings = [[-prof[0] * 0.55, prof[0] * 0.05], [-prof[0] * 0.35, prof[0] * 0.75]];
    for (let i = 0; i < n; i++) rings.push([(i / (n - 1)) * L, prof[i]]);
    rings.push([L + prof[n - 1] * 0.35, prof[n - 1] * 0.75], [L + prof[n - 1] * 0.55, prof[n - 1] * 0.05]);
    for (const [y, r] of rings) {
      for (let j = 0; j <= seg; j++) {
        const t = (j / seg) * Math.PI * 2;
        p.push(Math.cos(t) * r, y, Math.sin(t) * r);
      }
    }
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < seg; j++) {
        const q = i * (seg + 1) + j;
        const w = q + seg + 1;
        ix.push(q, w, q + 1, w, w + 1, q + 1);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(p, 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    _q.setFromUnitVectors(_u, d.normalize());
    g.applyQuaternion(_q);
    g.translate(A.x, A.y, A.z);
    return g;
  }
  function blob(c, rx, ry, rz, w = 10, h = 8) {
    return new SphereGeometry(1, w, h).scale(rx, ry, rz).translate(c[0], c[1], c[2]);
  }
  function spike(base, dir, len, r, seg = 5) {
    const D = new Vector3(...dir).normalize();
    const g = new ConeGeometry(r, len, seg, 1);
    g.translate(0, len / 2, 0);
    _q.setFromUnitVectors(_u, D);
    g.applyQuaternion(_q);
    g.translate(base[0], base[1], base[2]);
    return g;
  }
  // glow toward a spike's tip (in world terms: how far along base -> tip)
  const tipGlow = (base, dir, len, amt) => {
    const D = new Vector3(...dir).normalize();
    return (x, y, z) => amt * smooth(0.55, 1, ((x - base[0]) * D.x + (y - base[1]) * D.y + (z - base[2]) * D.z) / len);
  };
  const tipCol = (base, dir, len, from, to) => {
    const D = new Vector3(...dir).normalize();
    return (x, y, z, out) => out.copy(from).lerp(to, smooth(0.4, 1, ((x - base[0]) * D.x + (y - base[1]) * D.y + (z - base[2]) * D.z) / len));
  };
  function done() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    g.setAttribute('glow', new Float32BufferAttribute(glo, 1));
    g.setAttribute('skinIndex', new Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(sw, 4));
    g.setIndex(idx);
    return g;
  }
  return { add, blend, limb, tube, blob, spike, tipGlow, tipCol, done };
}

