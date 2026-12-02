// =============================================================
//  SURFACES — every texture the city is painted with
// =============================================================
//  All textures are drawn with code (no image files) and packed
//  into ONE "array texture", so the whole city — floors, walls,
//  towers, skyline — is a single mesh = a single draw call.
//  Each vertex says which layer it uses and where it is on it.
//  Textures span several metres, so you never see the 1 m grid
//  the map is built on.
//  Alpha is a glow mask: where alpha < 1 the texture shines on its
//  own (lit shop windows, office windows, signs), even in the dark.
// =============================================================

import {
  DataArrayTexture, MeshBasicMaterial, SRGBColorSpace, RepeatWrapping, LinearMipmapLinearFilter, LinearFilter,
  BufferGeometry, Float32BufferAttribute,
} from 'three';

const S = 512; // every layer is 512 x 512

// layer ids
export const L = {
  ASPHALT: 0, SIDEWALK: 1, PLAZA: 2, BASEFLOOR: 3, ROOFTAR: 4, DOCK: 5, CONCRETE: 6, SHOPFRONT: 7,
  WINDOWS: 8, CONTAINER: 9, CONTAINER_DOOR: 10, CRATE: 11, STALL: 12, KIOSK: 13, TRUSS: 14,
  GRATING: 15, RAMP: 16, TOWER: 17, HAZARD: 18, PLAIN: 19, CURB: 20,
};
// how many metres one copy of each texture covers [u, v]
export const TILE = {
  [L.ASPHALT]: [6, 6], [L.SIDEWALK]: [3, 3], [L.PLAZA]: [6, 6], [L.BASEFLOOR]: [4, 4], [L.ROOFTAR]: [4, 4],
  [L.DOCK]: [2, 2], [L.CONCRETE]: [4, 3], [L.SHOPFRONT]: [6, 3.2], [L.WINDOWS]: [6, 3], [L.CONTAINER]: [4, 2.6],
  [L.CONTAINER_DOOR]: [2.4, 2.6], [L.CRATE]: [1, 1.2], [L.STALL]: [2, 1.4], [L.KIOSK]: [3, 2.4], [L.TRUSS]: [2, 1.6],
  [L.GRATING]: [1, 1], [L.RAMP]: [1, 1], [L.TOWER]: [24, 24], [L.HAZARD]: [1.2, 0.15], [L.PLAIN]: [1, 1],
  [L.CURB]: [2, 0.3],
};

// ---------------------------------------------------------------
//  painting helpers (seeded random so the city is the same every time)
// ---------------------------------------------------------------
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (a) => a[(rnd() * a.length) | 0];
const grey = (v, a = 1) => `rgba(${v | 0},${v | 0},${(v + 6) | 0},${a})`;

function speckle(x, n, lo, hi, size = 2) {
  for (let k = 0; k < n; k++) {
    const v = lo + rnd() * (hi - lo);
    x.fillStyle = grey(v, 0.35 + rnd() * 0.4);
    x.fillRect(rnd() * S, rnd() * S, size, size);
  }
}
// draw something 9 times so it wraps across the tile edges seamlessly
function wrap(fn) {
  for (const oy of [-S, 0, S]) for (const ox of [-S, 0, S]) fn(ox, oy);
}
function blot(x, cx, cy, r, color, a) {
  wrap((ox, oy) => {
    const g = x.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r);
    g.addColorStop(0, color.replace('A', a));
    g.addColorStop(1, color.replace('A', 0));
    x.fillStyle = g;
    x.fillRect(cx + ox - r, cy + oy - r, r * 2, r * 2);
  });
}
function crack(x, cx, cy, len, a = 0.45) {
  x.strokeStyle = `rgba(40,38,55,${a})`;
  x.lineWidth = 1.5;
  wrap((ox, oy) => {
    let px = cx + ox;
    let py = cy + oy;
    let dir = rnd() * Math.PI * 2;
    x.beginPath();
    x.moveTo(px, py);
    for (let k = 0; k < len; k++) {
      dir += (rnd() - 0.5) * 1.1;
      px += Math.cos(dir) * 7;
      py += Math.sin(dir) * 7;
      x.lineTo(px, py);
    }
    x.stroke();
  });
}
function stains(x, n, a = 0.14) {
  for (let k = 0; k < n; k++) blot(x, rnd() * S, rnd() * S, 12 + rnd() * 50, 'rgba(25,22,40,A)', a * (0.4 + rnd()));
}
function streaks(x, n, top = 0, len = 140, a = 0.16) {
  for (let k = 0; k < n; k++) {
    const sx = rnd() * S;
    const sy = top + rnd() * 30;
    const g = x.createLinearGradient(0, sy, 0, sy + len * (0.5 + rnd()));
    g.addColorStop(0, `rgba(30,26,45,${a})`);
    g.addColorStop(1, 'rgba(30,26,45,0)');
    x.fillStyle = g;
    x.fillRect(sx, sy, 2 + rnd() * 7, len * 1.5);
  }
}
// x/y helpers that think in metres: m(u) = pixels for u metres along the tile
const mx = (layer) => S / TILE[layer][0];
const my = (layer) => S / TILE[layer][1];

// ---------------------------------------------------------------
//  The painters: (x = colour canvas, g = glow canvas) -> draw
// ---------------------------------------------------------------
const PAINT = {
  [L.ASPHALT](x) {
    x.fillStyle = grey(150);
    x.fillRect(0, 0, S, S);
    speckle(x, 9000, 90, 210, 2);
    speckle(x, 1500, 60, 120, 3);
    // repaired patches (slightly different tone)
    for (let k = 0; k < 4; k++) {
      const w = 60 + rnd() * 140;
      const h = 40 + rnd() * 120;
      const px = rnd() * S;
      const py = rnd() * S;
      const v = rnd() < 0.5 ? 125 : 168;
      wrap((ox, oy) => {
        x.fillStyle = grey(v, 0.55);
        x.fillRect(px + ox, py + oy, w, h);
        x.strokeStyle = 'rgba(40,40,55,0.35)';
        x.strokeRect(px + ox, py + oy, w, h);
      });
    }
    // tyre-polished lanes
    for (const ly of [0.3, 0.7]) blot(x, S / 2, ly * S, S * 0.9, 'rgba(255,255,255,A)', 0.0);
    for (let k = 0; k < 6; k++) crack(x, rnd() * S, rnd() * S, 8 + rnd() * 14);
    stains(x, 10, 0.18);
  },
  [L.SIDEWALK](x) {
    // 0.6 x 0.3 m pavers in a running bond
    const px = mx(L.SIDEWALK);
    const pw = 0.6 * px;
    const ph = 0.3 * px;
    x.fillStyle = grey(120);
    x.fillRect(0, 0, S, S);
    for (let r = 0; r < Math.round(S / ph); r++) {
      const off = (r % 2) * pw * 0.5;
      for (let c = -1; c < S / pw + 1; c++) {
        const v = 200 + rnd() * 38;
        const bx = c * pw + off;
        const by = r * ph;
        x.fillStyle = grey(v);
        x.fillRect(bx + 2, by + 2, pw - 4, ph - 4);
        x.fillStyle = 'rgba(255,255,255,0.35)';
        x.fillRect(bx + 2, by + 2, pw - 4, 2);
        x.fillStyle = 'rgba(60,60,85,0.3)';
        x.fillRect(bx + 2, by + ph - 4, pw - 4, 2);
      }
    }
    speckle(x, 2500, 120, 230, 2);
    stains(x, 12, 0.16);
    for (let k = 0; k < 3; k++) crack(x, rnd() * S, rnd() * S, 5 + rnd() * 6, 0.3);
  },
  [L.PLAZA](x) {
    // big stone slabs, rows 1.5 m tall, random widths
    const px = mx(L.PLAZA);
    x.fillStyle = grey(140);
    x.fillRect(0, 0, S, S);
    const rowH = 1.5 * px;
    for (let r = 0; r < S / rowH; r++) {
      let u = rnd() * 40;
      const widths = [];
      while (u < S) {
        const w = (1 + rnd() * 1.6) * px;
        widths.push(Math.min(w, S - u + rnd() * 40));
        u += w;
      }
      let cx = -rnd() * 40;
      for (const w of widths) {
        const v = 196 + rnd() * 44;
        wrap((ox) => {
          x.fillStyle = grey(v);
          x.fillRect(cx + ox + 2, r * rowH + 2, w - 4, rowH - 4);
          // faint veins
          x.strokeStyle = 'rgba(150,150,180,0.25)';
          x.beginPath();
          x.moveTo(cx + ox + rnd() * w, r * rowH);
          x.quadraticCurveTo(cx + ox + rnd() * w, r * rowH + rowH / 2, cx + ox + rnd() * w, r * rowH + rowH);
          x.stroke();
          x.fillStyle = 'rgba(255,255,255,0.28)';
          x.fillRect(cx + ox + 2, r * rowH + 2, w - 4, 2);
        });
        cx += w;
      }
    }
    speckle(x, 2500, 150, 240, 2);
    stains(x, 8, 0.12);
  },
  [L.BASEFLOOR](x, g) {
    // 2 x 2 m tech panels with inset borders and bolts
    const px = mx(L.BASEFLOOR);
    x.fillStyle = grey(110);
    x.fillRect(0, 0, S, S);
    for (let r = 0; r < 2; r++)
      for (let c = 0; c < 2; c++) {
        const bx = c * 2 * px;
        const by = r * 2 * px;
        const w = 2 * px;
        x.fillStyle = grey(205 + rnd() * 25);
        x.fillRect(bx + 4, by + 4, w - 8, w - 8);
        x.strokeStyle = 'rgba(90,95,120,0.6)';
        x.lineWidth = 3;
        x.strokeRect(bx + 22, by + 22, w - 44, w - 44);
        x.fillStyle = 'rgba(80,85,110,0.6)';
        for (const [ox, oy] of [[12, 12], [w - 16, 12], [12, w - 16], [w - 16, w - 16]]) x.fillRect(bx + ox, by + oy, 5, 5);
        // a vent in some panels
        if (rnd() < 0.5) {
          x.fillStyle = 'rgba(40,42,60,0.55)';
          for (let s = 0; s < 6; s++) x.fillRect(bx + w * 0.3, by + w * 0.35 + s * 12, w * 0.4, 5);
        }
        // faint light line in the groove
        g.fillStyle = 'rgba(255,255,255,0.12)';
        g.fillRect(bx + 21, by + 21, w - 42, 2);
      }
    speckle(x, 1500, 140, 230, 2);
    stains(x, 6, 0.12);
  },
  [L.ROOFTAR](x) {
    x.fillStyle = grey(150);
    x.fillRect(0, 0, S, S);
    speckle(x, 8000, 100, 220, 2);
    // membrane strips with overlapping seams
    const px = mx(L.ROOFTAR);
    for (let r = 0; r < 4; r++) {
      const y = r * px + rnd() * 10;
      x.fillStyle = 'rgba(60,58,80,0.4)';
      x.fillRect(0, y, S, 3);
      x.fillStyle = 'rgba(255,255,255,0.18)';
      x.fillRect(0, y + 3, S, 2);
    }
    stains(x, 10, 0.2);
  },
  [L.DOCK](x) {
    // diamond steel plate
    x.fillStyle = grey(170);
    x.fillRect(0, 0, S, S);
    for (let r = 0; r < 32; r++)
      for (let c = 0; c < 32; c++) {
        x.save();
        x.translate(c * 16 + (r % 2) * 8, r * 16);
        x.rotate((r + c) % 2 ? 0.6 : -0.6);
        x.fillStyle = 'rgba(255,255,255,0.35)';
        x.fillRect(-5, -1.5, 10, 3);
        x.fillStyle = 'rgba(50,50,70,0.35)';
        x.fillRect(-5, 1.5, 10, 1.5);
        x.restore();
      }
    x.strokeStyle = 'rgba(60,60,80,0.5)';
    x.lineWidth = 3;
    x.strokeRect(1, 1, S - 2, S - 2);
    stains(x, 8, 0.2);
  },
  [L.CONCRETE](x) {
    // poured concrete: 4/3 m x 0.75 m formwork panels with tie holes and rain streaks
    const sx = mx(L.CONCRETE);
    const sy = my(L.CONCRETE);
    x.fillStyle = grey(196);
    x.fillRect(0, 0, S, S);
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 3; c++) {
        const bx = (c * 4 / 3) * sx;
        const by = r * 0.75 * sy;
        x.fillStyle = grey(188 + rnd() * 34);
        x.fillRect(bx + 1, by + 1, (4 / 3) * sx - 2, 0.75 * sy - 2);
        x.fillStyle = 'rgba(70,70,95,0.45)';
        for (const fx of [0.25, 0.75]) {
          x.beginPath();
          x.arc(bx + fx * (4 / 3) * sx, by + 0.375 * sy, 3.2, 0, Math.PI * 2);
          x.fill();
        }
      }
    speckle(x, 3500, 130, 235, 2);
    streaks(x, 30, 0, 160, 0.2);
    stains(x, 6, 0.1);
  },
  [L.SHOPFRONT](x, g) {
    // two 3 m shop units: sign band, glass with a lit inside, door, kick plate
    const sx = mx(L.SHOPFRONT);
    const sy = my(L.SHOPFRONT);
    const Y = (m) => S - m * sy; // metres from the bottom -> pixel y
    x.fillStyle = grey(70);
    x.fillRect(0, 0, S, S);
    const tints = ['#ffd2a0', '#a8f4ff', '#ffb0e0', '#d8c8ff', '#fff2c0'];
    for (let u = 0; u < 2; u++) {
      const ux = u * 3 * sx;
      // pilasters
      x.fillStyle = grey(150);
      x.fillRect(ux, 0, 0.22 * sx, S);
      // sign band
      x.fillStyle = grey(40);
      x.fillRect(ux + 0.22 * sx, Y(3.2), 2.78 * sx, 0.55 * sy);
      const sign = pick(['#ff3d9a', '#22e5ff', '#ffd23f', '#a35bff', '#3dff9a']);
      g.fillStyle = sign;
      g.globalAlpha = 0.75;
      g.fillRect(ux + 0.6 * sx, Y(3.0), (1 + rnd() * 1.2) * sx, 0.18 * sy);
      g.globalAlpha = 0.35;
      g.fillRect(ux + 0.6 * sx, Y(2.78), 1.6 * sx, 0.05 * sy);
      g.globalAlpha = 1;
      // kick plate
      x.fillStyle = grey(110);
      x.fillRect(ux + 0.22 * sx, Y(0.4), 2.78 * sx, 0.4 * sy);
      const shutter = u === 1 && rnd() < 0.8;
      // glass (1 or 2 windows + door)
      const panes = shutter ? [[0.35, 1.3]] : [[0.35, 1.25], [1.7, 0.9]];
      for (const [p0, pw] of panes) {
        const gx = ux + p0 * sx;
        const gw = pw * sx;
        x.fillStyle = grey(25);
        x.fillRect(gx, Y(2.6), gw, 2.2 * sy);
        const tint = pick(tints);
        const lg = g.createLinearGradient(0, Y(2.6), 0, Y(0.4));
        lg.addColorStop(0, tint);
        lg.addColorStop(1, 'rgba(40,30,60,1)');
        g.fillStyle = lg;
        g.globalAlpha = 0.35 + rnd() * 0.3;
        g.fillRect(gx + 3, Y(2.55), gw - 6, 2.1 * sy);
        // shelves / people-ish silhouettes inside
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(0,0,0,0.65)';
        for (let s = 0; s < 3; s++) g.fillRect(gx + 6, Y(1.0 + s * 0.5), gw - 12, 4);
        x.fillStyle = grey(150);
        x.fillRect(gx + gw / 2 - 2, Y(2.6), 4, 2.2 * sy); // mullion
      }
      if (shutter) {
        // rolled-down shutter on the other half
        x.fillStyle = grey(175);
        x.fillRect(ux + 1.8 * sx, Y(2.6), 1.1 * sx, 2.2 * sy);
        x.fillStyle = 'rgba(60,60,80,0.45)';
        for (let s = 0; s < 22; s++) x.fillRect(ux + 1.8 * sx, Y(2.6) + s * 0.1 * sy, 1.1 * sx, 2);
        streaks(x, 3, Y(2.6), 60, 0.3);
      } else {
        // door
        x.fillStyle = grey(40);
        x.fillRect(ux + 2.7 * sx, Y(2.4), 0.25 * sx, 2.0 * sy);
      }
    }
    streaks(x, 10, Y(3.2), 80, 0.2);
  },
  [L.WINDOWS](x, g) {
    // upper floors: two 3 m bays per tile, each with two windows
    const sx = mx(L.WINDOWS);
    const sy = my(L.WINDOWS);
    const Y = (m) => S - m * sy;
    x.fillStyle = grey(185);
    x.fillRect(0, 0, S, S);
    // floor slab line
    x.fillStyle = grey(120);
    x.fillRect(0, Y(0.2), S, 0.2 * sy);
    x.fillStyle = 'rgba(255,255,255,0.3)';
    x.fillRect(0, Y(0.2), S, 2);
    const tints = ['#ffd9a8', '#bff6ff', '#ffc2e6', '#e2d6ff'];
    for (let w = 0; w < 4; w++) {
      const wx = (w * 1.5 + 0.18) * sx;
      const ww = 1.14 * sx;
      // frame + sill
      x.fillStyle = grey(95);
      x.fillRect(wx - 5, Y(2.45) - 5, ww + 10, 1.55 * sy + 10);
      x.fillStyle = grey(225);
      x.fillRect(wx - 9, Y(0.9), ww + 18, 8);
      x.fillStyle = grey(22);
      x.fillRect(wx, Y(2.45), ww, 1.55 * sy);
      if (rnd() < 0.42) {
        const lg = g.createLinearGradient(0, Y(2.45), 0, Y(0.9));
        lg.addColorStop(0, pick(tints));
        lg.addColorStop(1, 'rgba(50,40,70,1)');
        g.fillStyle = lg;
        g.globalAlpha = 0.3 + rnd() * 0.4;
        g.fillRect(wx + 2, Y(2.43), ww - 4, 1.5 * sy);
        g.globalAlpha = 1;
        if (rnd() < 0.4) {
          g.fillStyle = 'rgba(0,0,0,0.55)';
          for (let b = 0; b < 8; b++) g.fillRect(wx, Y(2.4) + b * 0.18 * sy, ww, 4);
        }
      }
      x.fillStyle = grey(95);
      x.fillRect(wx + ww / 2 - 2, Y(2.45), 4, 1.55 * sy);
    }
    speckle(x, 2000, 140, 230, 2);
    streaks(x, 14, Y(0.9), 90, 0.18);
  },
  [L.CONTAINER](x) {
    // corrugated steel side: ridges every 0.3 m, top/bottom rails, a stencil
    const sx = mx(L.CONTAINER);
    const sy = my(L.CONTAINER);
    x.fillStyle = grey(190);
    x.fillRect(0, 0, S, S);
    const period = 0.3 * sx;
    for (let p = 0; p < S / period + 1; p++) {
      const gx = x.createLinearGradient(p * period, 0, (p + 1) * period, 0);
      gx.addColorStop(0, 'rgba(255,255,255,0.35)');
      gx.addColorStop(0.35, 'rgba(255,255,255,0.05)');
      gx.addColorStop(0.5, 'rgba(40,40,60,0.35)');
      gx.addColorStop(0.85, 'rgba(40,40,60,0.05)');
      gx.addColorStop(1, 'rgba(255,255,255,0.35)');
      x.fillStyle = gx;
      x.fillRect(p * period, 0, period, S);
    }
    x.fillStyle = grey(110);
    x.fillRect(0, 0, S, 0.12 * sy);
    x.fillRect(0, S - 0.12 * sy, S, 0.12 * sy);
    x.font = '900 28px system-ui, sans-serif';
    x.fillStyle = 'rgba(255,255,255,0.55)';
    x.fillText('NXCU 420' + ((rnd() * 9) | 0), 0.35 * sx, 0.5 * sy);
    streaks(x, 18, 0.12 * sy, 120, 0.28);
    stains(x, 6, 0.16);
  },
  [L.CONTAINER_DOOR](x) {
    const sx = mx(L.CONTAINER_DOOR);
    const sy = my(L.CONTAINER_DOOR);
    x.fillStyle = grey(185);
    x.fillRect(0, 0, S, S);
    x.fillStyle = grey(115);
    x.fillRect(0, 0, S, 0.15 * sy);
    x.fillRect(0, S - 0.15 * sy, S, 0.15 * sy);
    x.fillRect(0, 0, 0.1 * sx, S);
    x.fillRect(S - 0.1 * sx, 0, 0.1 * sx, S);
    x.fillStyle = grey(90);
    x.fillRect(S / 2 - 2, 0, 4, S);
    // ribs + lock bars
    for (let r = 0; r < 6; r++) {
      x.fillStyle = 'rgba(60,60,80,0.3)';
      x.fillRect(0.1 * sx, (0.3 + r * 0.38) * sy, S - 0.2 * sx, 6);
    }
    for (const fx of [0.3, 0.45, 0.55, 0.7]) {
      x.fillStyle = grey(235);
      x.fillRect(fx * S - 3, 0.15 * sy, 6, S - 0.3 * sy);
      x.fillStyle = grey(70);
      x.fillRect(fx * S - 9, S * 0.55, 18, 10);
    }
    x.font = '900 22px system-ui, sans-serif';
    x.fillStyle = 'rgba(255,255,255,0.55)';
    x.fillText('MAX GROSS 30480', 0.14 * sx, 0.45 * sy);
    streaks(x, 12, 0.15 * sy, 120, 0.28);
  },
  [L.CRATE](x) {
    const sx = mx(L.CRATE);
    x.fillStyle = grey(160);
    x.fillRect(0, 0, S, S);
    // planks
    for (let p = 0; p < 8; p++) {
      x.fillStyle = grey(196 + rnd() * 34);
      x.fillRect(0, p * 64 + 2, S, 60);
      x.fillStyle = 'rgba(80,70,90,0.2)';
      for (let k = 0; k < 5; k++) x.fillRect(rnd() * S, p * 64 + 6 + rnd() * 50, 30 + rnd() * 90, 2);
    }
    // frame + brace
    x.fillStyle = grey(140);
    x.fillRect(0, 0, S, 36);
    x.fillRect(0, S - 36, S, 36);
    x.fillRect(0, 0, 36, S);
    x.fillRect(S - 36, 0, 36, S);
    x.save();
    x.translate(S / 2, S / 2);
    x.rotate(Math.atan2(S, S));
    x.fillRect(-S * 0.7, -18, S * 1.4, 36);
    x.restore();
    x.fillStyle = 'rgba(60,60,90,0.55)';
    for (const [bx, by] of [[18, 18], [S - 18, 18], [18, S - 18], [S - 18, S - 18]]) x.fillRect(bx - 4, by - 4, 8, 8);
    x.font = `900 ${0.12 * sx}px system-ui, sans-serif`;
    x.textAlign = 'center';
    x.fillStyle = 'rgba(40,40,70,0.55)';
    x.fillText('NX-07', S * 0.5, S * 0.32);
    stains(x, 4, 0.12);
  },
  [L.STALL](x) {
    const sx = mx(L.STALL);
    const sy = my(L.STALL);
    x.fillStyle = grey(175);
    x.fillRect(0, 0, S, S);
    // vertical wooden slats
    for (let s = 0; s < 24; s++) {
      x.fillStyle = grey(190 + rnd() * 40);
      x.fillRect(s * (S / 24) + 1, 0, S / 24 - 2, S);
    }
    // painted band with fruit dots
    x.fillStyle = 'rgba(255,255,255,0.6)';
    x.fillRect(0, 0.55 * sy, S, 0.32 * sy);
    for (let k = 0; k < 9; k++) {
      x.fillStyle = pick(['rgba(255,80,90,0.8)', 'rgba(255,200,60,0.8)', 'rgba(90,220,120,0.8)']);
      x.beginPath();
      x.arc((k + 0.5) * (S / 9), 0.71 * sy, 0.1 * sx, 0, Math.PI * 2);
      x.fill();
    }
    x.fillStyle = grey(120);
    x.fillRect(0, 0, S, 0.1 * sy);
    x.fillRect(0, S - 0.12 * sy, S, 0.12 * sy);
    stains(x, 5, 0.14);
  },
  [L.KIOSK](x, g) {
    const sx = mx(L.KIOSK);
    const sy = my(L.KIOSK);
    const Y = (m) => S - m * sy;
    x.fillStyle = grey(175);
    x.fillRect(0, 0, S, S);
    // lower panels
    for (let p = 0; p < 4; p++) {
      x.strokeStyle = 'rgba(70,70,95,0.5)';
      x.lineWidth = 3;
      x.strokeRect(p * 0.75 * sx + 6, Y(1.0) + 6, 0.75 * sx - 12, 1.0 * sy - 12);
    }
    // service window with a glowing menu board
    x.fillStyle = grey(30);
    x.fillRect(0.15 * sx, Y(2.0), 2.7 * sx, 0.95 * sy);
    g.fillStyle = pick(['#ffb347', '#38e8ff', '#ff5fbf']);
    g.globalAlpha = 0.7;
    g.fillRect(0.2 * sx, Y(1.95), 2.6 * sx, 0.85 * sy);
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(0,0,0,0.6)';
    for (let r = 0; r < 4; r++) g.fillRect(0.4 * sx, Y(1.85) + r * 0.18 * sy, (0.8 + rnd() * 1.2) * sx, 6);
    // counter ledge + top band
    x.fillStyle = grey(225);
    x.fillRect(0, Y(1.05), S, 10);
    x.fillStyle = grey(100);
    x.fillRect(0, 0, S, Y(2.05));
    streaks(x, 6, Y(1.0), 50, 0.2);
  },
  [L.TRUSS](x) {
    const sx = mx(L.TRUSS);
    const sy = my(L.TRUSS);
    x.fillStyle = grey(95);
    x.fillRect(0, 0, S, S);
    x.strokeStyle = grey(175);
    x.lineWidth = 12;
    for (let b = 0; b < 2; b++) {
      const bx = b * S / 2;
      x.beginPath();
      x.moveTo(bx, 14);
      x.lineTo(bx + S / 2, S - 14);
      x.moveTo(bx + S / 2, 14);
      x.lineTo(bx, S - 14);
      x.stroke();
    }
    x.fillStyle = grey(185);
    x.fillRect(0, 0, S, 0.12 * sy);
    x.fillRect(0, S - 0.12 * sy, S, 0.12 * sy);
    for (let b = 0; b <= 2; b++) x.fillRect(b * (S / 2) - 8, 0, 16, S);
    x.fillStyle = 'rgba(40,40,60,0.6)';
    for (let k = 0; k < 16; k++) x.fillRect(k * 32 + 12, 0.05 * sy, 6, 6);
    streaks(x, 8, 0.12 * sy, 100, 0.25);
  },
  [L.GRATING](x) {
    x.fillStyle = grey(200);
    x.fillRect(0, 0, S, S);
    x.fillStyle = 'rgba(40,40,65,0.6)';
    for (let r = 0; r < 16; r++)
      for (let c = 0; c < 8; c++) x.fillRect(c * 64 + 8 + (r % 2) * 32 - 16, r * 32 + 10, 44, 12);
    x.strokeStyle = 'rgba(255,255,255,0.35)';
    x.lineWidth = 4;
    x.strokeRect(2, 2, S - 4, S - 4);
    stains(x, 4, 0.12);
  },
  [L.RAMP](x) {
    x.fillStyle = grey(185);
    x.fillRect(0, 0, S, S);
    for (let r = 0; r < 8; r++) {
      x.fillStyle = grey(235);
      x.fillRect(0, r * 64 + 20, S, 14);
      x.fillStyle = 'rgba(40,40,60,0.45)';
      x.fillRect(0, r * 64 + 34, S, 5);
    }
    stains(x, 4, 0.12);
  },
  [L.TOWER](x, g) {
    // skyscraper windows: 1.5 m windows, office floors lit together
    x.fillStyle = grey(30);
    x.fillRect(0, 0, S, S);
    const tints = ['#7ff3ff', '#ff7ac8', '#ffe08a', '#c9b5ff', '#e8f0ff', '#ffb27a'];
    for (let row = 0; row < 16; row++) {
      x.fillStyle = grey(45);
      x.fillRect(0, row * 32 + 28, S, 4);
      if (rnd() < 0.08) {
        g.fillStyle = rnd() < 0.5 ? '#7a3cff' : '#2ab8ff';
        g.globalAlpha = 0.5;
        g.fillRect(0, row * 32 + 29, S, 2);
        g.globalAlpha = 1;
      }
      const litFloor = rnd() < 0.35;
      for (let col = 0; col < 16; col++) {
        const lit = rnd() < (litFloor ? 0.7 : 0.18);
        const wx = col * 32 + 3;
        const wy = row * 32 + 4;
        x.fillStyle = grey(rnd() < 0.5 ? 18 : 24);
        x.fillRect(wx, wy, 26, 22);
        if (lit) {
          const lg = g.createLinearGradient(0, wy, 0, wy + 22);
          lg.addColorStop(0, pick(tints));
          lg.addColorStop(1, '#1a1830');
          g.fillStyle = lg;
          g.globalAlpha = 0.35 + rnd() * 0.5;
          g.fillRect(wx, wy, 26, 22);
          if (rnd() < 0.3) {
            g.globalAlpha = 1;
            g.fillStyle = 'rgba(0,0,0,0.5)';
            for (let b = 0; b < 4; b++) g.fillRect(wx, wy + 2 + b * 5, 26, 2);
          }
          g.globalAlpha = 1;
        }
        x.fillStyle = grey(30);
        x.fillRect(wx + 12, wy, 2, 22);
      }
    }
  },
  [L.HAZARD](x) {
    x.fillStyle = '#1c1c28';
    x.fillRect(0, 0, S, S);
    x.fillStyle = '#ffd23f';
    for (let k = -8; k < 16; k++) {
      x.beginPath();
      x.moveTo(k * 64, S);
      x.lineTo(k * 64 + 32, S);
      x.lineTo(k * 64 + 32 + S, 0);
      x.lineTo(k * 64 + S, 0);
      x.fill();
    }
  },
  [L.PLAIN](x) {
    x.fillStyle = '#ffffff';
    x.fillRect(0, 0, S, S);
  },
  [L.CURB](x) {
    // granite curb stones (seen from above / the side)
    x.fillStyle = grey(225);
    x.fillRect(0, 0, S, S);
    for (let k = 0; k < 4; k++) {
      x.fillStyle = grey(200 + rnd() * 40);
      x.fillRect(k * 128 + 2, 0, 124, S);
    }
    speckle(x, 3000, 140, 255, 2);
  },
};

// ---------------------------------------------------------------
//  Build the array texture once (shared by every world rebuild)
// ---------------------------------------------------------------
let shared = null;
function buildLayers() {
  seed = 7;
  const n = Object.keys(L).length;
  const data = new Uint8Array(S * S * 4 * n);
  const cv = document.createElement('canvas');
  const gv = document.createElement('canvas');
  cv.width = cv.height = gv.width = gv.height = S;
  const x = cv.getContext('2d', { willReadFrequently: true });
  const g = gv.getContext('2d', { willReadFrequently: true });
  for (let layer = 0; layer < n; layer++) {
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalAlpha = 1;
    x.textAlign = 'left';
    x.clearRect(0, 0, S, S);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = '#000';
    g.fillRect(0, 0, S, S);
    PAINT[layer](x, g);
    const c = x.getImageData(0, 0, S, S).data;
    const e = g.getImageData(0, 0, S, S).data;
    const off = layer * S * S * 4;
    for (let y = 0; y < S; y++) {
      // canvas rows go top -> bottom, texture rows bottom -> top: flip while copying
      const src = y * S * 4;
      const dst = off + (S - 1 - y) * S * 4;
      for (let q = 0; q < S * 4; q += 4) {
        const p = src + q;
        const o = dst + q;
        const glow = Math.max(e[p], e[p + 1], e[p + 2]);
        if (glow > 8) {
          // glowing pixels take the glow colour; alpha = 1 - glow strength
          data[o] = e[p];
          data[o + 1] = e[p + 1];
          data[o + 2] = e[p + 2];
          data[o + 3] = 255 - Math.min(250, glow);
        } else {
          data[o] = c[p];
          data[o + 1] = c[p + 1];
          data[o + 2] = c[p + 2];
          data[o + 3] = 255;
        }
      }
    }
  }
  const tex = new DataArrayTexture(data, S, S, n);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// MeshBasicMaterial (baked vertex colours) + a texture from the array per vertex
export function surfaceMaterial() {
  shared ??= buildLayers();
  const m = new MeshBasicMaterial({ vertexColors: true });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.surfLayers = { value: shared };
    shader.vertexShader = shader.vertexShader.replace(
      'void main() {',
      'attribute vec2 surfUv;\nattribute float layer;\nvarying vec2 vSurfUv;\nvarying float vLayer;\nvoid main() {\n  vSurfUv = surfUv;\n  vLayer = layer;',
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform highp sampler2DArray surfLayers;\nvarying vec2 vSurfUv;\nvarying float vLayer;\nvec4 surfTex;\nvoid main() {')
      .replace(
        '#include <map_fragment>',
        '#include <map_fragment>\n  surfTex = texture(surfLayers, vec3(vSurfUv, floor(vLayer + 0.5)));\n  diffuseColor.rgb *= surfTex.rgb;',
      )
      .replace(
        '#include <opaque_fragment>',
        '  outgoingLight += surfTex.rgb * (1.0 - surfTex.a) * 1.5;\n#include <opaque_fragment>',
      );
  };
  m.customProgramCacheKey = () => 'surfaces-v1';
  return m;
}

// ---------------------------------------------------------------
//  Geometry builder: triangles with position, colour, layer, uv
// ---------------------------------------------------------------
export function surfaceBuilder() {
  const pos = [];
  const col = [];
  const uv = [];
  const lay = [];
  const v = (p, c, u, l) => {
    pos.push(p[0], p[1], p[2]);
    col.push(c[0], c[1], c[2]);
    uv.push(u[0], u[1]);
    lay.push(l);
  };
  return {
    // quad a,b,c,d (counter-clockwise seen from the front)
    quad(a, b, c, d, ca, cb, cc, cd, ua, ub, uc, ud, l) {
      v(a, ca, ua, l); v(b, cb, ub, l); v(c, cc, uc, l);
      v(a, ca, ua, l); v(c, cc, uc, l); v(d, cd, ud, l);
    },
    tri(a, b, c, ca, cb, cc, ua, ub, uc, l) {
      v(a, ca, ua, l); v(b, cb, ub, l); v(c, cc, uc, l);
    },
    get count() {
      return pos.length / 3;
    },
    build() {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new Float32BufferAttribute(col, 3));
      g.setAttribute('surfUv', new Float32BufferAttribute(uv, 2));
      g.setAttribute('layer', new Float32BufferAttribute(lay, 1));
      g.computeBoundingSphere();
      return g;
    },
  };
}
