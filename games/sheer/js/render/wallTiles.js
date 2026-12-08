// =============================================================
//  WALL TILES — asks the painter workers for tiles and draws them
// =============================================================
//  The wall is cut into 8 m squares. Each one is painted once (in a
//  worker) at the sharpness the screen needs, kept in a cache and
//  drawn every frame. The closest missing tiles are painted first.
//  While a tile is still being painted we draw an older/blurrier copy,
//  or a plain rock colour, so there are never holes.
// =============================================================

import { rockColor } from '../core/wall.js';

export const TILE = 8;
const LEVELS = [8, 12, 16, 24, 32, 44, 56, 72];

export function createWallTiles({ maxRes = 72, maxTiles = 260 } = {}) {
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
  const nW = Math.max(1, Math.min(3, cores - 1));
  const workers = [];
  const cache = new Map();
  const best = new Map(); // "tx,ty" -> sharpest finished tile (any res)
  const queue = [];
  let frame = 0;
  let pending = 0;
  let painted = 0;
  const col = [0, 0, 0];

  for (let i = 0; i < nW; i++) {
    const w = new Worker(new URL('./wallWorker.js', import.meta.url), { type: 'module' });
    w.busy = 0;
    w.onmessage = (e) => {
      w.busy--;
      pending--;
      const { id, w: iw, h: ih, buf } = e.data;
      const t = cache.get(id);
      if (!t) return;
      const img = new ImageData(new Uint8ClampedArray(buf), iw, ih);
      createImageBitmap(img).then((bmp) => {
        if (!cache.has(id)) {
          bmp.close?.();
          return;
        }
        t.bmp = bmp;
        t.state = 'ready';
        painted++;
        const k = t.tx + ',' + t.ty;
        const b = best.get(k);
        if (!b || b.res <= t.res || b.state !== 'ready') best.set(k, t);
      });
    };
    workers.push(w);
  }

  function levelFor(pxPerM) {
    for (const l of LEVELS) if (l >= pxPerM * 0.9) return Math.min(l, maxRes);
    return maxRes;
  }

  let cx = 0;
  let cy = 0;
  function pump() {
    if (!queue.length) return;
    // closest first
    queue.sort((a, b) => (a.tx - cx) ** 2 + (a.ty - cy) ** 2 - ((b.tx - cx) ** 2 + (b.ty - cy) ** 2));
    for (const w of workers) {
      while (w.busy < 2 && queue.length) {
        const t = queue.shift();
        if (!cache.has(t.id) || t.used < frame - 2) {
          cache.delete(t.id);
          continue;
        }
        t.state = 'painting';
        w.busy++;
        pending++;
        w.postMessage({ id: t.id, x0: t.tx * TILE, y0: t.ty * TILE, size: TILE, res: t.res });
      }
    }
  }

  function evict(view) {
    if (cache.size <= maxTiles) return;
    const list = [...cache.values()].filter((t) => t.state === 'ready').sort((a, b) => a.used - b.used);
    for (const t of list) {
      if (cache.size <= maxTiles * 0.85) break;
      if (t.used >= frame - 1) continue;
      cache.delete(t.id);
      const k = t.tx + ',' + t.ty;
      if (best.get(k) === t) best.delete(k);
      t.bmp?.close?.();
    }
    void view;
  }

  // ask for every tile the view needs (+ a margin, more in the direction you're moving)
  function update(view, vx = 0, vy = 0) {
    frame++;
    const ppm = view.S * view.dpr;
    const fast = Math.hypot(vx, vy) > 11;
    const res = levelFor(fast ? ppm * 0.5 : ppm);
    const halfW = view.W / 2 / view.S;
    const halfH = view.H / 2 / view.S;
    const mx = 1 + (vx > 4 ? 1 : 0);
    const mnx = 1 + (vx < -4 ? 1 : 0);
    const my = 1 + (vy > 4 ? 1 : 0);
    const mny = 1 + (vy < -4 ? 2 : 0);
    const tx0 = Math.floor((view.x - halfW) / TILE) - mnx;
    const tx1 = Math.floor((view.x + halfW) / TILE) + mx;
    const ty0 = Math.floor((view.y - halfH) / TILE) - mny;
    const ty1 = Math.floor((view.y + halfH) / TILE) + my;
    cx = view.x / TILE;
    cy = view.y / TILE;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const id = res + ':' + tx + ':' + ty;
        let t = cache.get(id);
        if (!t) {
          t = { id, tx, ty, res, state: 'queued', bmp: null, used: frame };
          cache.set(id, t);
          queue.push(t);
        }
        t.used = frame;
        const b = best.get(tx + ',' + ty);
        if (b) b.used = frame;
      }
    }
    pump();
    evict(view);
    return res;
  }

  // draw the tiles in device pixels (rounded edges so there are no seams)
  function draw(ctx, view) {
    const { S, dpr, W, H } = view;
    const halfW = W / 2 / S;
    const halfH = H / 2 / S;
    const tx0 = Math.floor((view.x - halfW) / TILE);
    const tx1 = Math.floor((view.x + halfW) / TILE);
    const ty0 = Math.floor((view.y - halfH) / TILE);
    const ty1 = Math.floor((view.y + halfH) / TILE);
    const res = levelFor(S * dpr);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const X = (x) => Math.round(((x - view.x) * S + W / 2) * dpr);
    const Y = (y) => Math.round(((view.y - y) * S + H / 2) * dpr);
    for (let ty = ty0; ty <= ty1; ty++) {
      const y1 = Y(ty * TILE);
      const y0 = Y((ty + 1) * TILE);
      for (let tx = tx0; tx <= tx1; tx++) {
        const x0 = X(tx * TILE);
        const x1 = X((tx + 1) * TILE);
        let t = cache.get(res + ':' + tx + ':' + ty);
        if (!t || t.state !== 'ready') t = best.get(tx + ',' + ty);
        if (t && t.state === 'ready') ctx.drawImage(t.bmp, x0, y0, x1 - x0, y1 - y0);
        else {
          rockColor(ty * TILE + TILE / 2, col);
          ctx.fillStyle = `rgb(${col[0] * 0.95 | 0},${col[1] * 0.95 | 0},${col[2] * 0.95 | 0})`;
          ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
      }
    }
  }

  // are all the tiles on screen painted at full sharpness?
  function ready(view) {
    const res = levelFor(view.S * view.dpr);
    const halfW = view.W / 2 / view.S;
    const halfH = view.H / 2 / view.S;
    for (let ty = Math.floor((view.y - halfH) / TILE); ty <= Math.floor((view.y + halfH) / TILE); ty++) {
      for (let tx = Math.floor((view.x - halfW) / TILE); tx <= Math.floor((view.x + halfW) / TILE); tx++) {
        const t = cache.get(res + ':' + tx + ':' + ty);
        if (!t || t.state !== 'ready') return false;
      }
    }
    return true;
  }

  function progress(view) {
    const res = levelFor(view.S * view.dpr);
    let n = 0;
    let done = 0;
    const halfW = view.W / 2 / view.S;
    const halfH = view.H / 2 / view.S;
    for (let ty = Math.floor((view.y - halfH) / TILE); ty <= Math.floor((view.y + halfH) / TILE); ty++) {
      for (let tx = Math.floor((view.x - halfW) / TILE); tx <= Math.floor((view.x + halfW) / TILE); tx++) {
        n++;
        const t = cache.get(res + ':' + tx + ':' + ty);
        if (t && t.state === 'ready') done++;
      }
    }
    return n ? done / n : 1;
  }

  function clear() {
    for (const t of cache.values()) t.bmp?.close?.();
    cache.clear();
    best.clear();
    queue.length = 0;
  }

  return { update, draw, ready, progress, clear, stats: () => ({ tiles: cache.size, pending, painted, queue: queue.length }) };
}
