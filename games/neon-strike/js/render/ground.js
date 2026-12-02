// =============================================================
//  GROUND — what each piece of floor is made of
// =============================================================
//  Streets near buildings become sidewalks (pavers), the open
//  middle of a street becomes asphalt road, the plaza gets big
//  stone slabs, team bases a tech floor, rooftops tar.
//  (Purely looks: the floor is still flat for walking.)
// =============================================================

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
