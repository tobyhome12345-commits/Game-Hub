// =============================================================
//  DECALS — liveries, race numbers, side text + sponsor stickers
// =============================================================
//  One canvas per car holds 5 flat "views" of the body, all at the
//  same metres-per-pixel so nothing gets stretched:
//    R side (x < 0) · L side (x > 0) · top · front · rear
//  The paint material's shader (patchPaint) projects each view back
//  onto the body from the car's own coordinates + normal, so the
//  same decals fit every vehicle's shape without UV maps.
//  Shapes are drawn in body metres (side view: u = z, v = y; top:
//  u = z, v = x; front / rear: u = x, v = y; v points up). Text goes
//  through textAt(), which knows which way a viewer reads each face,
//  so numbers never come out mirrored on the left side.
// =============================================================
import { CanvasTexture, SRGBColorSpace, LinearFilter, LinearMipmapLinearFilter } from 'three';
import { SPONSORS } from '../core/looks.js';

const SIZE = 1024;

// D = the body's size (from its paint): { x0, x1, y0, y1, z0, z1, b0, b1 (flank band), zf, zr (axles) }
function layout(D) {
  const xL = D.x1 - D.x0;
  const yL = D.y1 - D.y0;
  const zL = D.z1 - D.z0;
  const s = Math.min((SIZE - 8) / zL, (SIZE - 16) / (3 * yL + xL), (SIZE / 2 - 8) / xL); // px per metre
  const hS = Math.ceil(yL * s);
  const hT = Math.ceil(xL * s);
  const rows = [0, hS + 4, 2 * hS + 8, 2 * hS + hT + 12]; // R, L, top, front/rear (in px)
  const mk = (kind, col, row, h, u0, v0, map, read) => ({ kind, col, row, h, u0, v0, map, read });
  const P = [
    // read = [text right, text up] in car space for a viewer looking at that face
    mk('R', 0, rows[0], hS, D.z0, D.y0, (x, y, z) => [z, y], [[0, 0, 1], [0, 1, 0]]),
    mk('L', 0, rows[1], hS, D.z0, D.y0, (x, y, z) => [z, y], [[0, 0, -1], [0, 1, 0]]),
    mk('T', 0, rows[2], hT, D.z0, D.x0, (x, y, z) => [z, x], [[-1, 0, 0], [0, 0, 1]]), // (read from behind, like the chase cam)
    mk('F', 0, rows[3], hS, D.x0, D.y0, (x, y, z) => [x, y], [[1, 0, 0], [0, 1, 0]]),
    mk('B', Math.ceil(xL * s) + 4, rows[3], hS, D.x0, D.y0, (x, y, z) => [x, y], [[-1, 0, 0], [0, 1, 0]]),
  ];
  return { s, hS, hT, rows, P, w: Math.ceil(xL * s) };
}

// a tiny seeded random (the same pattern every time for the same look)
function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
}
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export function createDecals() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = SIZE;
  const ctx = cv.getContext('2d');
  const tex = new CanvasTexture(cv);
  tex.colorSpace = SRGBColorSpace;
  tex.premultiplyAlpha = true; // (no dark fringes round the shapes when the texture is filtered)
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.anisotropy = 4;
  const uniforms = {
    uDecal: { value: tex },
    uDOn: { value: 0 },
    uDMin: { value: [0, 0, 0] },
    uDS: { value: 1 },
    uDRows: { value: [0, 0, 0, 0] },
    uDH: { value: [0, 0] },
    uDBack: { value: 0 },
    uDGlow: { value: 0 },
  };
  let L = null;

  // panel transform: draw in body metres, v up
  function enter(p) {
    const s = L.s;
    ctx.setTransform(s, 0, 0, -s, p.col - p.u0 * s, p.row + p.h + p.v0 * s);
  }
  function clip(p) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(p.col, p.row, p.kind === 'F' || p.kind === 'B' ? L.w : SIZE, p.h);
    ctx.clip();
    enter(p);
  }
  // text that reads the right way on that face: c = centre [x, y, z] in car space, size = letter height (m)
  function textAt(p, c, size, str, fill, stroke, font = '900', maxW = 9) {
    const [r, up] = p.read;
    const o = p.map(...c);
    const a = p.map(c[0] + r[0], c[1] + r[1], c[2] + r[2]);
    const b = p.map(c[0] + up[0], c[1] + up[1], c[2] + up[2]);
    const s = L.s;
    const px = (u, v) => [p.col + (u - p.u0) * s, p.row + p.h - (v - p.v0) * s];
    const O = px(...o);
    const A = px(...a);
    const B = px(...b);
    const k = 0.01; // (draw in centimetres: canvas fonts dislike tiny sizes)
    ctx.save();
    ctx.setTransform((A[0] - O[0]) * k, (A[1] - O[1]) * k, -(B[0] - O[0]) * k, -(B[1] - O[1]) * k, O[0], O[1]);
    ctx.font = `${font} ${size * 100}px "Arial Black", Impact, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(str).width;
    if (w > maxW * 100) ctx.scale((maxW * 100) / w, 1);
    if (stroke) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = size * 16;
      ctx.strokeStyle = stroke;
      ctx.strokeText(str, 0, 0);
    }
    ctx.fillStyle = fill;
    ctx.fillText(str, 0, 0);
    ctx.restore();
  }
  const poly = (pts) => {
    ctx.beginPath();
    pts.forEach(([u, v], i) => (i ? ctx.lineTo(u, v) : ctx.moveTo(u, v)));
    ctx.closePath();
  };
  const star = (u, v, r, spin) => {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = spin + (i / 10) * Math.PI * 2;
      const rr = i % 2 ? r * 0.45 : r;
      pts.push([u + Math.sin(a) * rr, v + Math.cos(a) * rr]);
    }
    poly(pts);
  };
  const blob = (R, u, v, r) => {
    ctx.beginPath();
    const n = 9;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = r * (0.65 + R() * 0.6);
      pts.push([u + Math.cos(a) * rr * 1.5, v + Math.sin(a) * rr]);
    }
    // a smooth closed curve through the points
    for (let i = 0; i <= n; i++) {
      const p0 = pts[i % n];
      const p1 = pts[(i + 1) % n];
      const m = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
      if (i === 0) ctx.moveTo(m[0], m[1]);
      else ctx.quadraticCurveTo(p0[0], p0[1], m[0], m[1]);
    }
    ctx.closePath();
  };

  // ---- the liveries (one function per pattern; p = the panel, D = body size, c1 / c2 = colours) ----
  const LIV = {
    stripes(p, D, c1, c2) {
      const bands = (lo, hi, along0, along1, vert) => {
        for (const sx of [-1, 1]) {
          const a = sx > 0 ? lo : -hi;
          const b = sx > 0 ? hi : -lo;
          ctx.fillStyle = c2;
          if (vert) ctx.fillRect(a - 0.012, along0, b - a + 0.024, along1 - along0);
          else ctx.fillRect(along0, a - 0.012, along1 - along0, b - a + 0.024);
          ctx.fillStyle = c1;
          if (vert) ctx.fillRect(a, along0, b - a, along1 - along0);
          else ctx.fillRect(along0, a, along1 - along0, b - a);
        }
      };
      const w = Math.min(0.2, (D.x1 - D.x0) * 0.1);
      if (p.kind === 'T') bands(0.05, 0.05 + w, D.z0 - 1, D.z1 + 1, false);
      if (p.kind === 'F' || p.kind === 'B') bands(0.05, 0.05 + w, D.y0 - 1, D.y1 + 1, true);
    },
    side(p, D, c1, c2) {
      if (p.kind !== 'R' && p.kind !== 'L') return;
      const h = D.b1 - D.b0;
      const lo = D.b0 + h * 0.3;
      const hi = D.b0 + h * 0.62;
      const z0 = D.z0 + 0.15;
      const z1 = D.z1 - 0.25;
      ctx.fillStyle = c1;
      poly([[z0, lo], [z1 - 0.3, lo], [z1, hi], [z0, hi]]);
      ctx.fill();
      ctx.fillStyle = c2;
      poly([[z0, hi + 0.03], [z1 + 0.02, hi + 0.03], [z1 + 0.05, hi + 0.055], [z0, hi + 0.055]]);
      ctx.fill();
    },
    flames(p, D, c1, c2) {
      const R = rng(11);
      const tongues = (along0, len, lo, hi, n, rev) => {
        for (const [col, k] of [[c1, 1], [c2, 0.62]]) {
          ctx.fillStyle = col;
          for (let i = 0; i < n; i++) {
            const v = lo + ((i + 0.5) / n) * (hi - lo);
            const l = len * (0.55 + R() * 0.45) * k;
            const w = ((hi - lo) / n) * 1.25 * k;
            const d = rev ? 1 : -1; // flames lick back from the nose
            ctx.beginPath();
            ctx.moveTo(along0, v - w);
            ctx.bezierCurveTo(along0 + d * l * 0.35, v - w * 1.4, along0 + d * l * 0.6, v + w * 0.8, along0 + d * l, v + w * 0.2);
            ctx.bezierCurveTo(along0 + d * l * 0.62, v + w * 0.15, along0 + d * l * 0.4, v + w * 1.2, along0, v + w);
            ctx.closePath();
            ctx.fill();
          }
        }
      };
      const zl = D.z1 - D.z0;
      if (p.kind === 'R' || p.kind === 'L') tongues(D.z1 + 0.05, zl * 0.62, D.y0 + (D.b0 - D.y0) * 0.4, D.b1 + 0.05, 6, false);
      if (p.kind === 'T') tongues(D.z1 + 0.05, zl * 0.38, D.x0 * 0.7, D.x1 * 0.7, 5, false);
      if (p.kind === 'F') {
        ctx.fillStyle = c1;
        for (let i = 0; i < 7; i++) {
          const u = D.x0 + ((i + 0.5) / 7) * (D.x1 - D.x0);
          poly([[u - 0.09, D.y0], [u, D.y0 + (D.b1 - D.y0) * (0.45 + R() * 0.4)], [u + 0.09, D.y0]]);
          ctx.fill();
        }
      }
    },
    bolt(p, D, c1, c2) {
      const h = D.b1 - D.b0;
      const boltAt = (u0, u1, vm, a) => {
        const L2 = u1 - u0;
        const pts = [
          [u0, vm + a], [u0 + L2 * 0.42, vm + a * 0.15], [u0 + L2 * 0.36, vm + a * 0.55], [u1, vm - a],
          [u0 + L2 * 0.58, vm - a * 0.15], [u0 + L2 * 0.64, vm - a * 0.55],
        ];
        ctx.lineJoin = 'miter';
        ctx.lineWidth = 0.035;
        ctx.strokeStyle = c2;
        poly(pts);
        ctx.stroke();
        ctx.fillStyle = c1;
        ctx.fill();
      };
      if (p.kind === 'R' || p.kind === 'L') boltAt(D.z0 + 0.3, D.z1 - 0.3, D.b0 + h * 0.5, h * 0.42);
      if (p.kind === 'T') boltAt(D.z1 - (D.z1 - D.z0) * 0.42, D.z1 - 0.15, 0, (D.x1 - D.x0) * 0.2);
    },
    checker(p, D, c1, c2) {
      const q = 0.09;
      const flag = (u0, u1, v0, v1, fade) => {
        const R = rng(5);
        for (let u = u0; u < u1; u += q)
          for (let v = v0; v < v1; v += q) {
            const i = Math.round((u - u0) / q) + Math.round((v - v0) / q);
            const keep = !fade || R() < 1 - ((u - u0) / (u1 - u0)) ** 1.3;
            if (!keep) continue;
            ctx.fillStyle = i % 2 ? c1 : c2;
            ctx.fillRect(u, v, q, q);
          }
      };
      if (p.kind === 'R' || p.kind === 'L') flag(D.z0, D.z1, D.y0, D.b0 + (D.b1 - D.b0) * 0.35, false);
      if (p.kind === 'T') flag(D.z1 - (D.z1 - D.z0) * 0.3, D.z1 - (D.z1 - D.z0) * 0.3 + q * 4, D.x0, D.x1, false);
      if (p.kind === 'B' || p.kind === 'F') flag(D.x0, D.x1, D.y0, D.y0 + q * 3, false);
    },
    tiger(p, D, c1, c2) {
      const R = rng(23);
      ctx.fillStyle = c1;
      const wedge = (u, edge, inward, len, w, lean) => {
        poly([[u - w, edge], [u + lean * len + w * 0.2, edge + inward * len], [u + w, edge]]);
        ctx.fill();
      };
      if (p.kind === 'R' || p.kind === 'L') {
        for (let u = D.z0 + 0.1; u < D.z1; u += 0.22 + R() * 0.12) {
          wedge(u, D.y0, 1, (D.b1 - D.y0) * (0.4 + R() * 0.45), 0.07 + R() * 0.04, 0.5);
          wedge(u + 0.11, D.b1 + 0.05, -1, (D.b1 - D.b0) * (0.3 + R() * 0.4), 0.05 + R() * 0.03, 0.5);
        }
      }
      if (p.kind === 'T') {
        for (let u = D.z0 + 0.1; u < D.z1; u += 0.24 + R() * 0.12) {
          wedge(u, D.x0, 1, (D.x1 - D.x0) * (0.2 + R() * 0.2), 0.06, 0.4);
          wedge(u + 0.1, D.x1, -1, (D.x1 - D.x0) * (0.2 + R() * 0.2), 0.06, 0.4);
        }
      }
    },
    camo(p, D, c1, c2) {
      const R = rng(p.kind === 'L' ? 1 : p.kind.charCodeAt(0));
      const [u0, u1, v0, v1] = p.kind === 'T' ? [D.z0, D.z1, D.x0, D.x1] : p.kind === 'R' || p.kind === 'L' ? [D.z0, D.z1, D.y0, D.y1] : [D.x0, D.x1, D.y0, D.y1];
      const n = Math.round(((u1 - u0) * (v1 - v0)) / 0.09);
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = i % 3 === 0 ? c2 : c1;
        blob(R, u0 + R() * (u1 - u0), v0 + R() * (v1 - v0), 0.07 + R() * 0.1);
        ctx.fill();
      }
    },
    splat(p, D, c1, c2) {
      const R = rng(p.kind === 'L' ? 3 : 41 + p.kind.charCodeAt(0));
      const [u0, u1, v0, v1] = p.kind === 'T' ? [D.z0, D.z1, D.x0, D.x1] : p.kind === 'R' || p.kind === 'L' ? [D.z0, D.z1, D.y0, D.y1] : [D.x0, D.x1, D.y0, D.y1];
      const n = Math.max(2, Math.round(((u1 - u0) * (v1 - v0)) / 0.9));
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = i % 2 ? c2 : c1;
        const u = u0 + R() * (u1 - u0);
        const v = v0 + R() * (v1 - v0);
        const r = 0.12 + R() * 0.14;
        blob(R, u, v, r);
        ctx.fill();
        for (let k = 0; k < 7; k++) {
          const a = R() * Math.PI * 2;
          const d = r * (1.4 + R() * 1.2);
          ctx.beginPath();
          ctx.arc(u + Math.cos(a) * d, v + Math.sin(a) * d * 0.8, 0.012 + R() * 0.03, 0, Math.PI * 2);
          ctx.fill();
        }
        if (p.kind === 'R' || p.kind === 'L') ctx.fillRect(u - 0.02, v - r * 2.4, 0.035, r * 2); // a drip
      }
    },
    stars(p, D, c1, c2) {
      const R = rng(p.kind === 'L' ? 9 : 77 + p.kind.charCodeAt(0));
      const [u0, u1, v0, v1] = p.kind === 'T' ? [D.z0, D.z1, D.x0, D.x1] : p.kind === 'R' || p.kind === 'L' ? [D.z0, D.z1, D.y0, D.b1] : [D.x0, D.x1, D.y0, D.y1];
      const n = Math.round(((u1 - u0) * (v1 - v0)) / 0.18);
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = i % 4 === 0 ? c2 : c1;
        star(u0 + R() * (u1 - u0), v0 + R() * (v1 - v0), 0.04 + R() ** 2 * 0.12, R() * 3);
        ctx.fill();
      }
    },
    circuit(p, D, c1) {
      const R = rng(p.kind === 'L' ? 13 : 51 + p.kind.charCodeAt(0));
      const [u0, u1, v0, v1] = p.kind === 'T' ? [D.z0, D.z1, D.x0, D.x1] : p.kind === 'R' || p.kind === 'L' ? [D.z0, D.z1, D.y0, D.b1] : [D.x0, D.x1, D.y0, D.y1];
      ctx.strokeStyle = c1;
      ctx.fillStyle = c1;
      ctx.lineWidth = 0.014;
      ctx.lineCap = 'round';
      const g = 0.06;
      const n = Math.round(((u1 - u0) * (v1 - v0)) / 0.12);
      for (let i = 0; i < n; i++) {
        let u = u0 + Math.round((R() * (u1 - u0)) / g) * g;
        let v = v0 + Math.round((R() * (v1 - v0)) / g) * g;
        ctx.beginPath();
        ctx.moveTo(u, v);
        for (let k = 0; k < 4; k++) {
          const st = (1 + Math.floor(R() * 4)) * g;
          if (k % 2) v += R() < 0.5 ? st : -st;
          else u += R() < 0.5 ? st : -st;
          ctx.lineTo(u, v);
        }
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(u, v, 0.022, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    retro(p, D, c1, c2) {
      if (p.kind !== 'R' && p.kind !== 'L' && p.kind !== 'B') return;
      const h = D.b1 - D.b0;
      const bands = [[c1, 0.08], [c2, 0.05], [c1, 0.03]];
      let v = D.b0 + h * 0.2;
      for (const [col, w] of bands) {
        ctx.fillStyle = col;
        if (p.kind === 'B') ctx.fillRect(D.x0 - 1, v, D.x1 - D.x0 + 2, w);
        else {
          poly([[D.z0 - 0.1, v], [D.z1 - 0.6 - (v - D.b0) * 1.2, v], [D.z1 - 0.45 - (v - D.b0) * 1.2 + w * 1.4, v + w], [D.z0 - 0.1, v + w]]);
          ctx.fill();
        }
        v += w + 0.025;
      }
    },
    split(p, D, c1, c2) {
      if (p.kind === 'T') return;
      const cut = D.b0 + (D.b1 - D.b0) * 0.45;
      const [a, b] = p.kind === 'R' || p.kind === 'L' ? [D.z0 - 1, D.z1 + 1] : [D.x0 - 1, D.x1 + 1];
      ctx.fillStyle = c1;
      ctx.fillRect(a, D.y0 - 1, b - a, cut - D.y0 + 1);
      ctx.fillStyle = c2;
      ctx.fillRect(a, cut, b - a, 0.025);
    },
    sakura(p, D, c1, c2) {
      const R = rng(p.kind === 'L' ? 19 : 61 + p.kind.charCodeAt(0));
      const [u0, u1, v0, v1] = p.kind === 'T' ? [D.z0, D.z1, D.x0, D.x1] : p.kind === 'R' || p.kind === 'L' ? [D.z0, D.z1, D.y0, D.y1] : [D.x0, D.x1, D.y0, D.y1];
      const n = Math.round(((u1 - u0) * (v1 - v0)) / 0.07);
      for (let i = 0; i < n; i++) {
        // more petals toward the back (blown off the front)
        const t = R() ** (p.kind === 'R' || p.kind === 'L' || p.kind === 'T' ? 1.8 : 1);
        const u = u0 + t * (u1 - u0);
        const v = v0 + R() * (v1 - v0);
        const r = 0.025 + R() * 0.035;
        const a = R() * Math.PI;
        ctx.fillStyle = i % 3 ? c1 : c2;
        ctx.beginPath();
        ctx.ellipse(u, v, r * 1.6, r, a, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };

  // rounded label (sponsor sticker) centred on c, reading the right way
  function sticker(p, c, w, h, bg, fg, str) {
    const [r, up] = p.read;
    const pt = (a, b) => {
      const q = p.map(c[0] + r[0] * a + up[0] * b, c[1] + r[1] * a + up[1] * b, c[2] + r[2] * a + up[2] * b);
      return q;
    };
    ctx.fillStyle = bg;
    poly([pt(-w / 2, -h / 2), pt(w / 2, -h / 2), pt(w / 2, h / 2), pt(-w / 2, h / 2)]);
    ctx.fill();
    textAt(p, c, h * 0.62, str, fg, null, '900', w * 0.88);
  }

  // repaint for a look on a body of size D
  function paint(look, D) {
    L = layout(D);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);
    const c1 = look.color;
    const c2 = look.color2;
    const fn = LIV[look.livery];
    const sides = L.P.filter((p) => p.kind === 'R' || p.kind === 'L');
    for (const p of L.P) {
      clip(p);
      if (fn) fn(p, D, c1, c2);
      ctx.restore();
    }
    const zMid = (D.zf + D.zr) / 2;
    const h = D.b1 - D.b0;
    // race number: a white roundel on both doors + the bonnet
    if (look.number) {
      const r = Math.max(0.12, Math.min(0.24, h * 0.42));
      const vm = D.b0 + h * 0.5;
      for (const p of sides) {
        clip(p);
        ctx.fillStyle = '#f4f6fb';
        ctx.beginPath();
        ctx.arc(zMid, vm, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 0.02;
        ctx.strokeStyle = '#101116';
        ctx.stroke();
        ctx.restore();
        clip(p);
        textAt(p, [0, vm, zMid], r * 1.15, look.number, '#101116', null, '900', r * 1.6);
        ctx.restore();
      }
      const top = L.P[2];
      clip(top);
      const zh = D.zf + (D.z1 - D.zf) * 0.45;
      const rt = Math.min(0.26, (D.x1 - D.x0) * 0.16);
      ctx.fillStyle = '#f4f6fb';
      ctx.beginPath();
      ctx.arc(zh, 0, rt, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      clip(top);
      textAt(top, [0, 0, zh], rt * 1.15, look.number, '#101116', null, '900', rt * 1.6);
      ctx.restore();
    }
    // sponsor stickers: behind the front wheel + ahead of the rear one (the same pack each side)
    if (look.stickers) {
      const S = [
        ['#ffd21f', '#101116'],
        ['#101116', '#22e5ff'],
        ['#e8202e', '#f4f6fb'],
        ['#f4f6fb', '#e8202e'],
      ];
      const R = rng(hash(look.livery + look.number));
      const names = SPONSORS.slice().sort(() => R() - 0.5);
      for (const p of sides) {
        clip(p);
        const v = D.b0 + h * 0.18;
        sticker(p, [0, v, D.zf - 0.62], 0.42, 0.09, S[0][0], S[0][1], names[0]);
        sticker(p, [0, v + 0.11, D.zf - 0.62], 0.34, 0.08, S[1][0], S[1][1], names[1]);
        sticker(p, [0, v, D.zr + 0.62], 0.4, 0.09, S[2][0], S[2][1], names[2]);
        sticker(p, [0, v + 0.11, D.zr + 0.62], 0.3, 0.08, S[3][0], S[3][1], names[3]);
        ctx.restore();
      }
      const rear = L.P[4];
      clip(rear);
      sticker(rear, [0.3, D.b0 + h * 0.15, 0], 0.32, 0.07, S[0][0], S[0][1], names[4]);
      ctx.restore();
    }
    // your text: low along both sides + across the back
    if (look.text) {
      const big = Math.min(0.13, h * 0.24);
      for (const p of sides) {
        clip(p);
        textAt(p, [0, D.b0 + h * 0.82, (D.zr + D.zf) / 2 + 0.05], big, look.text, c1, c2, '900', (D.zf - D.zr) * 0.8);
        ctx.restore();
      }
      const rear = L.P[4];
      clip(rear);
      textAt(rear, [0, D.b1 - h * 0.12, 0], big * 0.85, look.text, c1, c2, '900', (D.x1 - D.x0) * 0.7);
      ctx.restore();
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    tex.needsUpdate = true;
    // hand the layout to the shader
    const u = uniforms;
    u.uDOn.value = look.livery !== 'none' || look.number || look.text || look.stickers ? 1 : 0;
    u.uDMin.value = [D.x0, D.y0, D.z0];
    u.uDS.value = L.s / SIZE;
    u.uDRows.value = L.rows.map((r) => r / SIZE);
    u.uDH.value = [L.hS / SIZE, L.hT / SIZE];
    u.uDBack.value = (L.w + 4) / SIZE;
    u.uDGlow.value = look.livery === 'circuit' ? 1 : 0;
  }
  return { tex, uniforms, paint, canvas: cv, dispose: () => tex.dispose() };
}

// patch a car's paint material so it shows the decal canvas (projected in the body's own space)
export function patchPaint(mat, uniforms) {
  mat.userData.decal = uniforms;
  mat.customProgramCacheKey = () => 'td-decal';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDP; varying vec3 vDN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDP = position; vDN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vDP; varying vec3 vDN;
        uniform sampler2D uDecal; uniform float uDOn; uniform vec3 uDMin; uniform float uDS;
        uniform vec4 uDRows; uniform vec2 uDH; uniform float uDBack; uniform float uDGlow;
        // one panel: col / row in texture units from the canvas top-left (row grows down)
        vec4 dTap(float col, float row, float r0, float h, float c0, float c1){
          col = clamp(col, c0 + .001, c1 - .001);
          row = clamp(row, r0 + .001, r0 + h - .001);
          return texture2D(uDecal, vec2(col, 1. - row));
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (uDOn > .5) {
          vec3 dn = normalize(vDN);
          vec3 q = (vDP - uDMin) * uDS; // body position in texture units from the min corner
          float wS = smoothstep(.3, .65, abs(dn.x));
          float wT = smoothstep(.25, .6, dn.y);
          float wF = smoothstep(.45, .8, abs(dn.z));
          vec4 s = dn.x < 0. ? dTap(q.z, uDRows.x + uDH.x - q.y, uDRows.x, uDH.x, 0., 1.) : dTap(q.z, uDRows.y + uDH.x - q.y, uDRows.y, uDH.x, 0., 1.);
          vec4 t = dTap(q.z, uDRows.z + uDH.y - q.x, uDRows.z, uDH.y, 0., 1.);
          float off = dn.z > 0. ? 0. : uDBack;
          vec4 f = dTap(off + q.x, uDRows.w + uDH.x - q.y, uDRows.w, uDH.x, off, off + uDBack - .004);
          float ws = wS + wT + wF + 1e-4;
          vec4 dc = (s * wS + t * wT + f * wF) / ws;
          diffuseColor.rgb = diffuseColor.rgb * (1. - dc.a) + dc.rgb;
          totalEmissiveRadiance += dc.rgb * uDGlow;
        }`
      );
  };
  mat.needsUpdate = true;
}
