// =============================================================
//  GROUND — what each piece of floor is made of, and what's on it
// =============================================================
//  Streets near buildings become sidewalks (pavers), the open
//  middle of a street becomes asphalt road, the plaza gets big
//  stone slabs, team bases a tech floor, rooftops tar.
//  On top (flat, just paint — nothing to trip over): curbs and
//  gutters, lane lines, zebra crossings, arrows, manholes, drains,
//  cracks, oil stains, puddles, team emblems and a glowing ring
//  pattern inlaid in the plaza.
// =============================================================

import {
  BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, CanvasTexture, SRGBColorSpace, AdditiveBlending, Color,
} from 'three';
import { K } from '../map.js';
import { L } from './surfaces.js';

const BUILDINGISH = new Set([K.BUILD, K.WALL, K.ROOF, K.DOCK, K.TOWER]);

// one texture layer per cell (only used for cells whose top is "floor")
export function floorLayers(map) {
  const { W, D } = map;
  const out = new Uint8Array(W * D);
  const kindAt = (i, j) => (map.inside(i, j) ? map.kind[map.idx(i, j)] : K.TOWER);
  const isTowerCell = (i, j) => !map.inside(i, j) || map.cellHeight(i, j, i + 0.5, j + 0.5) > 30;
  for (let j = 0; j < D; j++)
    for (let i = 0; i < W; i++) {
      const k = kindAt(i, j);
      let layer = L.CONCRETE;
      if (k === K.STREET) {
        // sidewalk if a building (or the tower ring) is within 2 cells
        let near = false;
        for (let dj = -2; dj <= 2 && !near; dj++)
          for (let di = -2; di <= 2 && !near; di++) {
            const nk = kindAt(i + di, j + dj);
            if (BUILDINGISH.has(nk) || isTowerCell(i + di, j + dj) || (nk === K.LOWWALL && map.cellHeight(i + di, j + dj, i + di + 0.5, j + dj + 0.5) > 2)) near = true;
          }
        layer = near ? L.SIDEWALK : L.ASPHALT;
      } else if (k === K.PLAZA) layer = L.PLAZA;
      else if (k === K.BASE) layer = L.BASEFLOOR;
      else if (k === K.ROOF || k === K.BUILD || k === K.KIOSK) layer = L.ROOFTAR;
      else if (k === K.DOCK) layer = L.DOCK;
      out[map.idx(i, j)] = layer;
    }
  return out;
}

// ---------------------------------------------------------------
//  Road markings for the NORTH half; the south half is the same
//  turned 180° (the map is mirrored). Paint only lands on asphalt.
// ---------------------------------------------------------------
const DASHES = [
  // [x0, z0, x1, z1, colour]
  [30.5, 9.5, 30.5, 17.5, 'yellow'],
  [6, 20, 34, 20, 'white'],
  [27.5, 22, 27.5, 52, 'yellow'],
  [70, 21, 70, 52, 'yellow'],
  [88.5, 21, 88.5, 31, 'white'],
  [88.5, 38, 88.5, 52, 'white'],
  [70, 18, 98, 18, 'white'],
];
const ZEBRAS = [
  // [x, z, road runs along 'x' or 'z', crossing length across the road]
  [69.5, 35, 'z', 4],
  [27.5, 45, 'z', 16],
  [33, 19.5, 'x', 4],
  [88.5, 34.5, 'z', 10],
];
const ARROWS = [
  // [x, z, angle] (0 = pointing +z)
  [29.5, 30, 0], [25.5, 40, Math.PI], [69, 42, Math.PI], [71, 27, 0], [90.5, 46, 0],
];
const STENCILS = [
  // [x, z, angle, cell]
  [25.5, 48.5, Math.PI, 10], [71, 31, 0, 10],
];

// a small atlas of decals (4 x 4 cells of 128 px)
const CELL = { MANHOLE: 0, DRAIN: 1, OIL: 2, CRACK: 3, PUDDLE: 4, ARROW: 5, PAINT: 6, CURB: 7, GUTTER: 8, EMBLEM: 9, SLOW: 10 };
function decalAtlas() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d');
  let seed = 31;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cell = (n, draw) => {
    x.save();
    x.translate((n % 4) * 128, Math.floor(n / 4) * 128);
    x.beginPath();
    x.rect(0, 0, 128, 128);
    x.clip();
    draw();
    x.restore();
  };
  const wear = (n, k = 40) => {
    cell(n, () => {
      x.globalCompositeOperation = 'destination-out';
      for (let q = 0; q < k; q++) {
        x.fillStyle = `rgba(0,0,0,${0.2 + rnd() * 0.6})`;
        x.beginPath();
        x.arc(rnd() * 128, rnd() * 128, 1 + rnd() * 5, 0, Math.PI * 2);
        x.fill();
      }
    });
  };
  cell(CELL.MANHOLE, () => {
    x.fillStyle = '#4a4c5e';
    x.beginPath();
    x.arc(64, 64, 58, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = '#2a2b38';
    x.lineWidth = 6;
    x.stroke();
    x.strokeStyle = 'rgba(30,30,45,0.8)';
    x.lineWidth = 3;
    for (let k = -4; k <= 4; k++) {
      x.beginPath();
      x.moveTo(64 + k * 11, 16);
      x.lineTo(64 + k * 11, 112);
      x.stroke();
    }
    x.fillStyle = '#6a6c80';
    x.font = '900 14px system-ui, sans-serif';
    x.textAlign = 'center';
    x.fillText('NX', 64, 69);
  });
  cell(CELL.DRAIN, () => {
    x.fillStyle = '#3a3c4e';
    x.fillRect(8, 34, 112, 60);
    x.fillStyle = '#0a0a12';
    for (let k = 0; k < 8; k++) x.fillRect(16 + k * 13, 42, 7, 44);
  });
  cell(CELL.OIL, () => {
    for (let k = 0; k < 7; k++) {
      const cx = 64 + (rnd() - 0.5) * 50;
      const cy = 64 + (rnd() - 0.5) * 50;
      const r = 18 + rnd() * 30;
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, 'rgba(10,8,20,0.55)');
      g.addColorStop(1, 'rgba(10,8,20,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, 128, 128);
    }
  });
  cell(CELL.CRACK, () => {
    x.strokeStyle = 'rgba(15,12,25,0.5)';
    for (let b = 0; b < 3; b++) {
      let px = 10 + rnd() * 20;
      let py = 20 + rnd() * 88;
      let dir = (rnd() - 0.5) * 0.8;
      x.lineWidth = 1.6 - b * 0.4;
      x.beginPath();
      x.moveTo(px, py);
      for (let k = 0; k < 16; k++) {
        dir += (rnd() - 0.5) * 0.9;
        px += Math.cos(dir) * 7;
        py += Math.sin(dir) * 7;
        x.lineTo(px, py);
      }
      x.stroke();
    }
  });
  cell(CELL.PUDDLE, () => {
    // an irregular wet blob: dark and glossy with a lighter rim
    x.beginPath();
    for (let k = 0; k <= 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const r = 44 + Math.sin(a * 3 + 1) * 9 + Math.sin(a * 5) * 5;
      x.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r * 0.75);
    }
    x.closePath();
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 60);
    g.addColorStop(0, 'rgba(6,10,28,0.7)');
    g.addColorStop(0.8, 'rgba(10,16,40,0.55)');
    g.addColorStop(1, 'rgba(120,140,200,0.35)');
    x.fillStyle = g;
    x.fill();
  });
  cell(CELL.ARROW, () => {
    x.fillStyle = '#ffffff';
    x.beginPath();
    x.moveTo(64, 6);
    x.lineTo(104, 52);
    x.lineTo(78, 52);
    x.lineTo(78, 122);
    x.lineTo(50, 122);
    x.lineTo(50, 52);
    x.lineTo(24, 52);
    x.closePath();
    x.fill();
  });
  wear(CELL.ARROW);
  cell(CELL.PAINT, () => {
    x.fillStyle = '#ffffff';
    x.fillRect(0, 0, 128, 128);
  });
  wear(CELL.PAINT, 70);
  cell(CELL.CURB, () => {
    for (let k = 0; k < 4; k++) {
      const v = 190 + rnd() * 50;
      x.fillStyle = `rgb(${v},${v},${v + 8})`;
      x.fillRect(k * 32 + 1, 0, 30, 128);
    }
  });
  cell(CELL.GUTTER, () => {
    const g = x.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(8,8,16,0.75)');
    g.addColorStop(1, 'rgba(8,8,16,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
  });
  cell(CELL.EMBLEM, () => {
    // team chevrons inside a ring
    x.strokeStyle = '#ffffff';
    x.lineWidth = 7;
    x.beginPath();
    x.arc(64, 64, 56, 0, Math.PI * 2);
    x.stroke();
    x.fillStyle = '#ffffff';
    for (const oy of [-18, 8]) {
      x.beginPath();
      x.moveTo(30, 54 + oy);
      x.lineTo(64, 30 + oy);
      x.lineTo(98, 54 + oy);
      x.lineTo(98, 70 + oy);
      x.lineTo(64, 46 + oy);
      x.lineTo(30, 70 + oy);
      x.closePath();
      x.fill();
    }
  });
  wear(CELL.EMBLEM, 60);
  cell(CELL.SLOW, () => {
    x.fillStyle = '#ffffff';
    x.font = '900 46px system-ui, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('SLOW', 64, 64);
  });
  wear(CELL.SLOW);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// =============================================================
export function buildGroundDetail(map, { extras, lightAt, NEON }) {
  const { W, D } = map;
  const floors = floorLayers(map);
  const layerAt = (x, z) => {
    const i = Math.floor(x);
    const j = Math.floor(z);
    return map.inside(i, j) ? floors[map.idx(i, j)] : -1;
  };
  const kindAt = (i, j) => (map.inside(i, j) ? map.kind[map.idx(i, j)] : K.TOWER);
  const flat = (i, j) => map.inside(i, j) && map.cellHeight(i, j, i + 0.5, j + 0.5) < 0.05 && !map.rx[map.idx(i, j)] && !map.rz[map.idx(i, j)];
  const hash = (i, j, k) => ((((i * 73856093) ^ (j * 19349663) ^ (k * 83492791)) >>> 0) % 10007) / 10007;
  const mirror = (x, z) => [W - x, D - z];

  // ---- painted decals (normal blending, coloured by the baked light) ----
  const pos = [];
  const col = [];
  const uv = [];
  const lt = [0, 0, 0];
  const c = new Color();
  // a flat quad centred at (x, z), size w (across) x l (along), turned by angle a, atlas cell n
  function decal(x, z, w, l, a, n, color, alpha = 1, y = 0.012) {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const cu = (n % 4) / 4;
    const cv = 1 - (Math.floor(n / 4) + 1) / 4;
    const P = (u, v) => {
      // u runs to the viewer's right when the decal's top points away (so text isn't mirrored)
      const px = x - u * ca * w * 0.5 + v * sa * l * 0.5;
      const pz = z + u * sa * w * 0.5 + v * ca * l * 0.5;
      return [px, map.heightAt(px, pz) + y, pz];
    };
    c.set(color);
    const corners = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
    const vs = corners.map(([u, v, tu, tv]) => {
      const p = P(u, v);
      lightAt(p[0], p[1], p[2], 0, 1, 0, lt);
      return { p, c: [c.r * lt[0] * alpha, c.g * lt[1] * alpha, c.b * lt[2] * alpha], t: [cu + (tu * 0.98 + 0.01) / 4, cv + (tv * 0.98 + 0.01) / 4] };
    });
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(...vs[k].p);
      col.push(...vs[k].c);
      uv.push(...vs[k].t);
    }
  }
  const PAINT = { white: '#e8e8f2', yellow: '#ffd23f' };
  const both = (fn) => {
    fn((x, z) => [x, z], 0);
    fn(mirror, Math.PI);
  };

  // lane lines: 1.6 m dashes every 3 m, only on asphalt
  both((tr, rot) => {
    for (const [x0, z0, x1, z1, color] of DASHES) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const ux = (x1 - x0) / len;
      const uz = (z1 - z0) / len;
      for (let s = 0; s + 1.6 <= len; s += 3) {
        const [ax, az] = tr(x0 + ux * s, z0 + uz * s);
        const [bx, bz] = tr(x0 + ux * (s + 1.6), z0 + uz * (s + 1.6));
        if (layerAt(ax, az) !== L.ASPHALT || layerAt(bx, bz) !== L.ASPHALT) continue;
        decal((ax + bx) / 2, (az + bz) / 2, 0.14, 1.6, Math.atan2(ux, uz) + rot, CELL.PAINT, PAINT[color], 0.9);
      }
    }
    // zebra crossings: stripes run along the road, laid side by side across it
    for (const [x, z, along, width] of ZEBRAS) {
      for (let s = -width / 2 + 0.25; s <= width / 2 - 0.25; s += 1) {
        const sx = along === 'z' ? x + s : x;
        const sz = along === 'z' ? z : z + s;
        const [px, pz] = tr(sx, sz);
        if (layerAt(px, pz) !== L.ASPHALT) continue;
        decal(px, pz, 0.5, 2.6, (along === 'z' ? 0 : Math.PI / 2) + rot, CELL.PAINT, PAINT.white, 0.85);
      }
    }
    for (const [x, z, a] of ARROWS) {
      const [px, pz] = tr(x, z);
      if (layerAt(px, pz) === L.ASPHALT) decal(px, pz, 0.9, 2.4, a + rot, CELL.ARROW, PAINT.white, 0.8);
    }
    for (const [x, z, a, n] of STENCILS) {
      const [px, pz] = tr(x, z);
      if (layerAt(px, pz) === L.ASPHALT) decal(px, pz, 2.4, 2.4, a + rot, n, PAINT.yellow, 0.8);
    }
  });

  // curbs (sidewalk side) + gutters (road side) along every sidewalk / road edge
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let j = 0; j < D; j++)
    for (let i = 0; i < W; i++) {
      if (floors[map.idx(i, j)] !== L.SIDEWALK || kindAt(i, j) !== K.STREET) continue;
      for (const [di, dj] of DIRS) {
        if (!map.inside(i + di, j + dj) || floors[map.idx(i + di, j + dj)] !== L.ASPHALT || kindAt(i + di, j + dj) !== K.STREET) continue;
        const ex = i + 0.5 + di * 0.5;
        const ez = j + 0.5 + dj * 0.5;
        const a = Math.atan2(di, dj); // "along" points out of the sidewalk
        decal(ex - di * 0.12, ez - dj * 0.12, 1.02, 0.24, a, CELL.CURB, '#a8aac8', 1, 0.014);
        decal(ex + di * 0.2, ez + dj * 0.2, 1.02, 0.4, a + Math.PI, CELL.GUTTER, '#ffffff', 1, 0.013);
        if (hash(i, j, 7) < 0.1) decal(ex + di * 0.25, ez + dj * 0.25, 0.7, 0.36, a, CELL.DRAIN, '#c0c0d0', 1, 0.015);
      }
    }

  // manholes, oil stains, cracks and puddles on open flat floor (deterministic)
  for (let j = 1; j < D - 1; j++)
    for (let i = 1; i < W - 1; i++) {
      if (!flat(i, j)) continue;
      const layer = floors[map.idx(i, j)];
      const k = kindAt(i, j);
      if (!(k === K.STREET || k === K.PLAZA || k === K.BASE)) continue;
      const open = DIRS.every(([di, dj]) => flat(i + di, j + dj));
      const x = i + 0.5;
      const z = j + 0.5;
      const h = hash(i, j, 1);
      const a = hash(j, i, 2) * Math.PI * 2;
      if (layer === L.ASPHALT && open && h < 0.012) decal(x, z, 0.85, 0.85, a, CELL.MANHOLE, '#b8b8c8', 1, 0.016);
      else if (layer === L.ASPHALT && h < 0.045) decal(x, z, 1.2 + hash(i, j, 3) * 1.2, 1.2 + hash(i, j, 4) * 1.2, a, CELL.OIL, '#ffffff');
      else if ((layer === L.SIDEWALK || layer === L.ASPHALT || layer === L.PLAZA) && h < 0.075) decal(x, z, 1.6, 1.6, a, CELL.CRACK, '#ffffff');
      else if (open && (layer === L.ASPHALT || layer === L.PLAZA || layer === L.SIDEWALK) && h < 0.1) {
        decal(x, z, 1.6 + hash(i, j, 5) * 1.8, 1.2 + hash(i, j, 6) * 1.2, a, CELL.PUDDLE, '#ffffff', 1, 0.013);
      }
    }

  // team emblems in the bases
  for (const [x, z, team] of [[52, 16.5, 'A'], [52, 87.5, 'B']]) {
    decal(x, z, 5, 5, team === 'A' ? 0 : Math.PI, CELL.EMBLEM, NEON[team], 0.9, 0.015);
  }

  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  const paint = new Mesh(
    g,
    new MeshBasicMaterial({ map: decalAtlas(), vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  extras.add(paint);

  // ---- the glowing ring pattern inlaid in the plaza ----
  const gpos = [];
  const gcol = [];
  const onPlaza = (x, z) => kindAt(Math.floor(x), Math.floor(z)) === K.PLAZA && flat(Math.floor(x), Math.floor(z));
  const line = (x0, z0, x1, z1, w, color, k) => {
    if (!onPlaza(x0, z0) || !onPlaza(x1, z1)) return;
    c.set(color).multiplyScalar(k);
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const nx = (-(z1 - z0) / len) * w * 0.5;
    const nz = ((x1 - x0) / len) * w * 0.5;
    const y = 0.017;
    const q = [[x0 - nx, z0 - nz], [x1 - nx, z1 - nz], [x1 + nx, z1 + nz], [x0 + nx, z0 + nz]];
    for (const v of [0, 2, 1, 0, 3, 2]) {
      gpos.push(q[v][0], y, q[v][1]);
      gcol.push(c.r, c.g, c.b);
    }
  };
  const CX = 52;
  const CZ = 52;
  for (const [r, color, w] of [[8.5, NEON.cyan, 0.08], [10.6, NEON.pink, 0.1], [12.4, NEON.cyan, 0.05]]) {
    const n = Math.round(r * 9);
    for (let s = 0; s < n; s++) {
      const a0 = (s / n) * Math.PI * 2;
      const a1 = ((s + 1) / n) * Math.PI * 2;
      line(CX + Math.cos(a0) * r, CZ + Math.sin(a0) * r, CX + Math.cos(a1) * r, CZ + Math.sin(a1) * r, w, color, 0.8);
    }
  }
  for (let s = 0; s < 16; s++) {
    const a = (s / 16) * Math.PI * 2 + 0.1;
    for (let r = 10.9; r < 16; r += 0.5) line(CX + Math.cos(a) * r, CZ + Math.sin(a) * r, CX + Math.cos(a) * (r + 0.5), CZ + Math.sin(a) * (r + 0.5), 0.05, s % 2 ? NEON.violet : NEON.cyan, 0.6);
  }
  const gg = new BufferGeometry();
  gg.setAttribute('position', new Float32BufferAttribute(gpos, 3));
  gg.setAttribute('color', new Float32BufferAttribute(gcol, 3));
  const inlay = new Mesh(
    gg,
    new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  );
  extras.add(inlay);
}
