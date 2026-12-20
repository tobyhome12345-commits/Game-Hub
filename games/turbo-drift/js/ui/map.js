// =============================================================
//  MAPS — the round minimap (HUD) and the full city map (Tab)
// =============================================================
//  The whole city is drawn ONCE into an offscreen canvas (`paper`):
//  sea, streets, blocks tinted by district, buildings, the plaza,
//  the Drift Lot, the park. The minimap then just copies a rotated,
//  zoomed piece of it every frame (cheap), with your car in the
//  middle pointing up. The full map shows it all, with district
//  labels, landmarks and street names when zoomed in.
//  Click / tap the full map to drop a WAYPOINT (click it again to
//  clear it): it shows on the minimap, as a light beam in the city
//  and as a distance in the objective panel.
//  Map coordinates: x → right, z → down (north = -z = up).
// =============================================================

import { DISTRICTS, WALL, quayZ } from '../core/track.js';

let E = 1560; // half the mapped area (m) (Mt. Hayate: bigger, see createMaps)
let S = 0.6; // paper pixels per metre
let SIZE = Math.round(E * 2 * S);

const px = (x) => (x + E) * S;

const LANDMARKS = [
  { id: 'plaza', name: 'Prism Plaza', icon: '◆' },
  { id: 'lot', name: 'The Drift Lot', icon: '◎' },
  { id: 'tower', name: 'Tower Loop', icon: '▲' },
  { id: 'chicane', name: 'The Chicane', icon: '≈' },
];

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

// ---------- Mt. Hayate's paper map: land shaded by height, the lake, the road coloured by zone ----------
function drawMountainPaper(track) {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d');
  const img = g.createImageData(SIZE, SIZE);
  const STEP = 6; // paper px per height sample
  const n = Math.ceil(SIZE / STEP) + 1;
  const H = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) H[j * n + i] = track.groundFn(i * STEP / S - E, j * STEP / S - E);
  const hAt = (i, j) => H[Math.min(n - 1, j) * n + Math.min(n - 1, i)];
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const i = Math.floor(x / STEP);
      const j = Math.floor(y / STEP);
      const h = hAt(i, j);
      const shade = Math.max(-1, Math.min(1, (hAt(i, j) - hAt(i + 1, j + 1)) / (STEP / S) * 1.6)); // light from the north-west
      const k = 4 * (y * SIZE + x);
      let r;
      let gg;
      let b;
      if (h < track.water - 0.2) [r, gg, b] = [8, 34, 52];
      else {
        const t = Math.min(1, Math.max(0, h / 600));
        r = 14 + t * 34;
        gg = 26 + t * 26;
        b = 22 + t * 34;
        const l = 1 + shade * 0.7;
        r *= l;
        gg *= l;
        b *= l;
        // contour lines every 50 m
        if (Math.abs(((h + 25) % 50) - 25) < 0.9) [r, gg, b] = [r + 14, gg + 14, b + 18];
      }
      img.data[k] = r;
      img.data[k + 1] = gg;
      img.data[k + 2] = b;
      img.data[k + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  // the road: a dark casing, then each stretch in its zone's colour
  const R = track.road;
  const line = (w, col, from = 0, to = R.n) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.lineJoin = g.lineCap = 'round';
    g.beginPath();
    for (let i = from; i <= to; i++) g.lineTo(px(R.x[i % R.n]), px(R.z[i % R.n]));
    g.stroke();
  };
  line(7, '#05040b');
  line(4, '#d8d4f0');
  let from = 0;
  for (let i = 1; i <= R.n; i++) {
    if (i < R.n && R.zone[i] === R.zone[from]) continue;
    line(2, hexA(track.zones[R.zone[from]].color, 0.9), from, i);
    from = i;
  }
  return c;
}

// ---------- the paper map (drawn once) ----------
function drawPaper(track) {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d');
  g.fillStyle = '#05040b';
  g.fillRect(0, 0, SIZE, SIZE);
  // land (streets colour) inside the walls
  g.fillStyle = '#2b2843';
  g.fillRect(px(-WALL), px(-E), (WALL * 2) * S, px(WALL) - px(-E));
  // the sea north of the quay
  g.beginPath();
  g.moveTo(0, 0);
  for (let x = -E; x <= E; x += 10) g.lineTo(px(x), px(quayZ(x)));
  g.lineTo(SIZE, 0);
  g.closePath();
  g.fillStyle = '#061a28';
  g.fill();
  g.strokeStyle = 'rgba(34,229,255,0.5)';
  g.lineWidth = 2;
  g.beginPath();
  for (let x = -E; x <= E; x += 10) g.lineTo(px(x), px(quayZ(x)));
  g.stroke();
  g.strokeStyle = 'rgba(80,170,220,0.12)';
  g.lineWidth = 1;
  for (let k = 1; k < 9; k++) {
    g.beginPath();
    for (let x = -E; x <= E; x += 20) g.lineTo(px(x), px(quayZ(x) - k * 9 - 3 * Math.sin(x / 60 + k)));
    g.stroke();
  }
  // avenue centre lines (faint) so the big roads read
  g.strokeStyle = 'rgba(255,255,255,0.07)';
  g.lineWidth = 2;
  for (const L of track.X) if (L.avenue) g.strokeRect(px(L.at), px(quayZ(L.at)), 0.01, px(WALL) - px(quayZ(L.at)));
  for (const L of track.Z) if (L.avenue) g.strokeRect(px(-WALL), px(L.at), WALL * 2 * S, 0.01);
  // blocks
  for (const b of track.blocks) {
    const col = DISTRICTS[b.district]?.color || '#888888';
    let fill = '#121022';
    if (b.type === 'park') fill = '#0d2a1c';
    else if (b.type === 'plaza' || b.type === 'square' || b.type === 'arena') fill = '#191038';
    else if (b.type === 'lot') fill = '#22160c';
    else if (b.type === 'court') fill = '#0e2030';
    else if (b.type === 'stalls') fill = '#22122a';
    else if (b.type === 'quay' || b.type === 'yard' || b.type === 'parking' || b.type === 'site' || b.type === 'station' || b.type === 'silos') fill = '#141726';
    g.fillStyle = fill;
    g.fillRect(px(b.x0), px(b.z0), (b.x1 - b.x0) * S, (b.z1 - b.z0) * S);
    g.fillStyle = hexA(col, b.type === 'park' ? 0.1 : 0.09);
    g.fillRect(px(b.x0), px(b.z0), (b.x1 - b.x0) * S, (b.z1 - b.z0) * S);
  }
  // buildings
  for (const s of track.shapes) {
    if (s.type !== 'box' || s.kind !== 'bldg' || !s.corners) continue;
    const col = DISTRICTS[s.district]?.color || '#9a94c8';
    g.fillStyle = hexA(col, 0.09 + Math.min(0.13, (s.h || 10) / 500));
    g.beginPath();
    for (const [x, z] of s.corners) g.lineTo(px(x), px(z));
    g.closePath();
    g.fill();
  }
  // everything else that's solid: water basins, stalls, sites, silos, the arena…
  const dAt = (x, z) => track.blocks.find((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1);
  for (const s of track.shapes) {
    if (s.kind === 'basin') {
      g.fillStyle = '#082436';
      g.fillRect(px(s.x - s.hx), px(s.z - s.hz), s.hx * 2 * S, s.hz * 2 * S);
      g.strokeStyle = 'rgba(34,229,255,0.45)';
      g.lineWidth = 1;
      g.strokeRect(px(s.x - s.hx), px(s.z - s.hz), s.hx * 2 * S, s.hz * 2 * S);
      continue;
    }
    const solid = s.kind === 'site' || s.kind === 'stall' || s.kind === 'pump' || s.kind === 'silo' || s.kind === 'arena' || s.kind === 'statue';
    if (!solid) continue;
    const col = DISTRICTS[dAt(s.x, s.z)?.district]?.color || '#9a94c8';
    g.fillStyle = hexA(col, s.kind === 'statue' ? 0.5 : 0.2);
    if (s.type === 'circle') {
      g.beginPath();
      g.arc(px(s.x), px(s.z), Math.max(1.5, s.r * S), 0, Math.PI * 2);
      g.fill();
    } else if (s.corners) {
      g.beginPath();
      for (const [x, z] of s.corners) g.lineTo(px(x), px(z));
      g.closePath();
      g.fill();
    }
  }
  // special places
  const lot = track.lotC;
  if (lot) {
    g.strokeStyle = '#ff8a2b';
    g.lineWidth = 2;
    g.strokeRect(px(lot.x - lot.hx), px(lot.z - lot.hz), lot.hx * 2 * S, lot.hz * 2 * S);
  }
  if (track.plaza) {
    g.strokeStyle = '#22e5ff';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(px(track.plaza.x), px(track.plaza.z), track.plaza.r * S * 2.2, 0, Math.PI * 2);
    g.stroke();
  }
  // city walls
  g.strokeStyle = 'rgba(163,91,255,0.55)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(px(-WALL), px(quayZ(-WALL)));
  g.lineTo(px(-WALL), px(WALL));
  g.lineTo(px(WALL), px(WALL));
  g.lineTo(px(WALL), px(quayZ(WALL)));
  g.stroke();
  return c;
}

// where each district / landmark sits (for labels)
function places(track) {
  if (track.mountain) {
    // a label at the middle of each zone's longest stretch of road
    const R = track.road;
    const runs = {};
    let from = 0;
    for (let i = 1; i <= R.n; i++) {
      if (i < R.n && R.zone[i] === R.zone[from]) continue;
      const z = R.zone[from];
      if (!runs[z] || i - from > runs[z].len) runs[z] = { len: i - from, mid: (from + i) >> 1 };
      from = i;
    }
    const districts = Object.entries(runs).map(([id, r]) => ({ id, name: track.zones[id].name, color: track.zones[id].color, x: R.x[r.mid], z: R.z[r.mid] - 60 }));
    const marks = (track.marks || []).map((m) => ({ ...m }));
    return { districts, marks };
  }
  const acc = {};
  for (const b of track.blocks) {
    const a = (acc[b.district] ||= { x: 0, z: 0, n: 0 });
    a.x += b.cx;
    a.z += b.cz;
    a.n++;
  }
  const districts = Object.entries(acc).map(([id, a]) => ({ id, name: DISTRICTS[id].name, color: DISTRICTS[id].color, x: a.x / a.n, z: a.z / a.n }));
  const marks = [];
  const tb = track.blocks.find((b) => b.type === 'tower');
  const at = {
    plaza: track.plaza && { x: track.plaza.x, z: track.plaza.z },
    lot: track.lotC && { x: track.lotC.x, z: track.lotC.z },
    tower: tb && { x: tb.cx, z: tb.cz },
    chicane: track.chicane && { x: (track.chicane.x0 + track.chicane.x1) / 2, z: track.chicane.z },
  };
  for (const L of LANDMARKS) if (at[L.id]) marks.push({ ...L, ...at[L.id] });
  // a district label that would sit on a landmark's name (drawn ~80 m below its spot
  // on the full map) moves to whichever side of it is closer
  for (const d of districts) for (const m of marks) {
    const tz = m.z + 80;
    if (Math.abs(d.x - m.x) < 230 && Math.abs(d.z - tz) < 90) d.z = d.z > tz ? tz + 95 : m.z - 40;
  }
  return { districts, marks };
}

export function createMaps(track) {
  if (track.mountain) {
    E = 2250;
    S = 0.5;
  } else {
    E = 1560;
    S = 0.6;
  }
  SIZE = Math.round(E * 2 * S);
  const paper = track.mountain ? drawMountainPaper(track) : drawPaper(track);
  const info = places(track);
  // route = the gates still to drive (time trial), target = the next gate / zone { x, z, color }
  const state = { waypoint: null, onWaypoint: null, route: null, target: null, cops: null }; // cops: [{ x, z, sees }] (Cop Chase)

  // ===== minimap =====
  const mini = document.getElementById('minimap');
  const mg = mini.getContext('2d');
  const north = document.getElementById('mini-north');
  let miniPx = 0;
  let range = 170; // metres from the centre to the edge
  function sizeMini() {
    const css = mini.clientWidth || 180;
    const dpr = Math.min(2, devicePixelRatio || 1);
    miniPx = Math.round(css * dpr);
    if (mini.width !== miniPx) mini.width = mini.height = miniPx;
  }
  addEventListener('resize', sizeMini);

  function drawMini(pose, speed, dt) {
    if (!miniPx || mini.clientWidth * Math.min(2, devicePixelRatio || 1) !== miniPx) sizeMini();
    const want = 150 + Math.min(1, speed / 50) * 130;
    range += (want - range) * Math.min(1, dt * 2);
    const R = miniPx / 2;
    const k = R / (range * S); // screen px per paper px
    const rot = pose.h + Math.PI; // turn the map so the heading points up
    mg.save();
    mg.clearRect(0, 0, miniPx, miniPx);
    mg.beginPath();
    mg.arc(R, R, R, 0, Math.PI * 2);
    mg.clip();
    mg.fillStyle = '#05040b';
    mg.fillRect(0, 0, miniPx, miniPx);
    mg.translate(R, R);
    mg.rotate(rot);
    mg.scale(k, k);
    mg.drawImage(paper, -px(pose.x), -px(pose.z));
    mg.restore();
    // race route (next few gates) + the target
    const toMini = (x, z) => {
      const dx = (x - pose.x) * S * k;
      const dz = (z - pose.z) * S * k;
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      return [R + dx * c - dz * s, R + dx * s + dz * c];
    };
    if (state.route && state.route.length) {
      mg.save();
      mg.beginPath();
      mg.arc(R, R, R, 0, Math.PI * 2);
      mg.clip();
      mg.strokeStyle = 'rgba(34, 229, 255, 0.85)';
      mg.lineWidth = 4 * (miniPx / 180);
      mg.lineJoin = 'round';
      mg.beginPath();
      mg.moveTo(R, R);
      for (const g of state.route) mg.lineTo(...toMini(g.x, g.z));
      mg.stroke();
      mg.restore();
    }
    // police (Cop Chase): flashing red / blue dots, an arrow on the rim when out of range
    if (state.cops && state.cops.length) {
      const fl = (performance.now() / 250) % 2 < 1;
      const u = miniPx / 180;
      const edge = R - 10 * u;
      state.cops.forEach((cp, i) => {
        let [sx, sy] = toMini(cp.x, cp.z);
        sx -= R;
        sy -= R;
        const d = Math.hypot(sx, sy);
        const col = (fl ? i % 2 : 1 - (i % 2)) ? '#ff2e4d' : '#3a7bff';
        mg.save();
        mg.translate(R, R);
        if (d > edge) {
          mg.translate((sx * edge) / d, (sy * edge) / d);
          mg.rotate(Math.atan2(sy, sx) + Math.PI / 2);
          tri(mg, 8 * u, col);
        } else {
          mg.translate(sx, sy);
          mg.fillStyle = col;
          mg.shadowColor = col;
          mg.shadowBlur = 8 * u;
          mg.beginPath();
          mg.arc(0, 0, (cp.sees ? 6 : 4.5) * u, 0, Math.PI * 2);
          mg.fill();
        }
        mg.restore();
      });
    }
    const tg = state.target;
    if (tg) {
      let [sx, sy] = toMini(tg.x, tg.z);
      sx -= R;
      sy -= R;
      const d = Math.hypot(sx, sy);
      const edge = R - 12 * (miniPx / 180);
      mg.save();
      mg.translate(R, R);
      if (d > edge) {
        mg.translate((sx * edge) / d, (sy * edge) / d);
        mg.rotate(Math.atan2(sy, sx) + Math.PI / 2);
        tri(mg, 10 * (miniPx / 180), tg.color);
      } else {
        mg.translate(sx, sy);
        if (tg.r > 10) {
          mg.strokeStyle = tg.color;
          mg.lineWidth = 3 * (miniPx / 180);
          mg.beginPath();
          mg.arc(0, 0, tg.r * S * k, 0, Math.PI * 2);
          mg.stroke();
        } else diamond(mg, 8 * (miniPx / 180), tg.color);
      }
      mg.restore();
    }
    // waypoint
    const w = state.waypoint;
    if (w) {
      const dx = (w.x - pose.x) * S * k;
      const dz = (w.z - pose.z) * S * k;
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      let sx = dx * c - dz * s;
      let sy = dx * s + dz * c;
      const d = Math.hypot(sx, sy);
      const edge = R - 12 * (miniPx / 180);
      mg.save();
      mg.translate(R, R);
      if (d > edge) {
        sx *= edge / d;
        sy *= edge / d;
        mg.translate(sx, sy);
        mg.rotate(Math.atan2(sy, sx) + Math.PI / 2);
        tri(mg, 9 * (miniPx / 180), '#ffd23f');
      } else {
        mg.translate(sx, sy);
        diamond(mg, 7 * (miniPx / 180), '#ffd23f');
      }
      mg.restore();
    }
    // the car (always in the middle, pointing up)
    mg.save();
    mg.translate(R, R);
    arrow(mg, 10 * (miniPx / 180), '#ffffff', '#22e5ff');
    mg.restore();
    // N marker on the ring
    if (north) {
      const a = rot; // world north (0,-1) rotated
      const nx = Math.sin(a) * 0.5;
      const ny = -Math.cos(a) * 0.5;
      north.style.left = `${50 + nx * 100 * 0.86}%`;
      north.style.top = `${50 + ny * 100 * 0.86}%`;
    }
  }

  // ===== full map =====
  const box = document.getElementById('bigmap');
  const big = document.getElementById('bigmap-canvas');
  const bg = big.getContext('2d');
  const view = { zoom: 1, cx: 0, cz: 0 }; // zoom 1 = whole city fits
  let carPose = { x: 0, z: 0, h: 0 };
  let fit = 1;
  function sizeBig() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    big.width = Math.round(big.clientWidth * dpr);
    big.height = Math.round(big.clientHeight * dpr);
    fit = Math.min(big.width, big.height) / (2 * (E + 30));
  }
  const scale = () => fit * view.zoom; // canvas px per metre
  const toScreen = (x, z) => [big.width / 2 + (x - view.cx) * scale(), big.height / 2 + (z - view.cz) * scale()];
  const toWorld = (sx, sy) => [view.cx + (sx - big.width / 2) / scale(), view.cz + (sy - big.height / 2) / scale()];
  function clampView() {
    const lim = (E + 30) - (E + 30) / view.zoom;
    view.cx = Math.max(-lim, Math.min(lim, view.cx));
    view.cz = Math.max(-lim, Math.min(lim, view.cz));
  }
  function drawBig() {
    if (box.hidden) return;
    const W = big.width;
    const H = big.height;
    const dpr = W / Math.max(1, big.clientWidth);
    bg.fillStyle = '#05040b';
    bg.fillRect(0, 0, W, H);
    const sc = scale();
    const [ox, oy] = toScreen(-E, -E);
    bg.imageSmoothingEnabled = true;
    bg.drawImage(paper, ox, oy, SIZE * (sc / S), SIZE * (sc / S));
    // street names when zoomed in
    if (view.zoom >= 2.2 && track.X) {
      bg.font = `600 ${11 * dpr}px Outfit, sans-serif`;
      bg.fillStyle = 'rgba(220,216,255,0.75)';
      bg.textAlign = 'center';
      bg.textBaseline = 'middle';
      const all = view.zoom >= 3.6;
      for (const L of track.X) {
        if (!all && !L.avenue) continue;
        const [sx] = toScreen(L.at, 0);
        if (sx < -20 || sx > W + 20) continue;
        for (let z = -1400; z <= 1400; z += all ? 280 : 420) {
          const [, sy] = toScreen(0, z + (L.at % 140));
          if (sy < 0 || sy > H) continue;
          bg.save();
          bg.translate(sx, sy);
          bg.rotate(-Math.PI / 2);
          bg.fillText(L.name.toUpperCase(), 0, 0);
          bg.restore();
        }
      }
      for (const L of track.Z) {
        if (!all && !L.avenue) continue;
        const [, sy] = toScreen(0, L.at);
        if (sy < -20 || sy > H + 20) continue;
        for (let x = -1400; x <= 1400; x += all ? 280 : 420) {
          const [sx] = toScreen(x + (L.at % 140), 0);
          if (sx < 0 || sx > W) continue;
          bg.fillText(L.name.toUpperCase(), sx, sy);
        }
      }
    }
    // district labels
    bg.textAlign = 'center';
    bg.textBaseline = 'middle';
    // (34 districts: the labels scale with the zoom; long names go on two lines when small)
    const fs = Math.max(9 * dpr, Math.min(20 * dpr, sc * 30));
    bg.font = `700 ${Math.round(fs)}px Outfit, sans-serif`;
    bg.letterSpacing = `${Math.round(fs * 0.14)}px`;
    for (const d of info.districts) {
      const [sx, sy] = toScreen(d.x, d.z);
      if (sx < -200 || sx > W + 200 || sy < -40 || sy > H + 40) continue;
      bg.shadowColor = d.color;
      bg.shadowBlur = 10 * dpr;
      bg.fillStyle = d.color;
      const name = d.name.toUpperCase();
      const words = name.split(' ');
      if (fs < 15 * dpr && name.length > 9 && words.length > 1) {
        const half = Math.ceil(words.length / 2);
        bg.fillText(words.slice(0, half).join(' '), sx, sy - fs * 0.55);
        bg.fillText(words.slice(half).join(' '), sx, sy + fs * 0.55);
      } else bg.fillText(name, sx, sy);
      bg.shadowBlur = 0;
    }
    bg.letterSpacing = '0px';
    // landmarks
    for (const m of info.marks) {
      const [sx, sy] = toScreen(m.x, m.z);
      bg.font = `700 ${12 * dpr}px Outfit, sans-serif`;
      bg.fillStyle = '#ffffff';
      bg.fillText(`${m.icon}  ${m.name}`, sx, sy + 20 * dpr);
    }
    // waypoint
    if (state.waypoint) {
      const [sx, sy] = toScreen(state.waypoint.x, state.waypoint.z);
      bg.save();
      bg.translate(sx, sy);
      diamond(bg, 9 * dpr, '#ffd23f');
      bg.restore();
    }
    // the car
    const [cx, cy] = toScreen(carPose.x, carPose.z);
    bg.save();
    bg.translate(cx, cy);
    bg.rotate(-carPose.h + Math.PI); // forward (sin h, cos h) → screen
    arrow(bg, 12 * dpr, '#ffffff', '#ff3d9a');
    bg.restore();
  }
  function open(pose) {
    carPose = { ...pose };
    box.hidden = false;
    sizeBig();
    view.zoom = 1;
    view.cx = 0;
    view.cz = 0;
    drawBig();
  }
  function close() {
    box.hidden = true;
  }
  // drag to pan, wheel / buttons to zoom, click to set a waypoint
  let drag = null;
  big.addEventListener('pointerdown', (e) => {
    big.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, cx: view.cx, cz: view.cz, moved: 0 };
  });
  big.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dpr = big.width / Math.max(1, big.clientWidth);
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
    if (drag.moved > 6) {
      view.cx = drag.cx - (dx * dpr) / scale();
      view.cz = drag.cz - (dy * dpr) / scale();
      clampView();
      drawBig();
    }
  });
  big.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const tap = drag.moved <= 6;
    drag = null;
    if (!tap) return;
    const r = big.getBoundingClientRect();
    const dpr = big.width / r.width;
    const [x, z] = toWorld((e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr);
    const w = state.waypoint;
    if (w && Math.hypot(w.x - x, w.z - z) * scale() < 22 * dpr) setWaypoint(null);
    else if (track.mountain ? Math.abs(x) < E && Math.abs(z) < E : Math.abs(x) < WALL && z < WALL && z > quayZ(x)) setWaypoint({ x, z });
    drawBig();
  });
  const zoomBy = (f, sx, sy) => {
    const before = sx == null ? null : toWorld(sx, sy);
    view.zoom = Math.max(1, Math.min(6, view.zoom * f));
    if (before) {
      const after = toWorld(sx, sy);
      view.cx += before[0] - after[0];
      view.cz += before[1] - after[1];
    }
    clampView();
    drawBig();
  };
  big.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const r = big.getBoundingClientRect();
      const dpr = big.width / r.width;
      zoomBy(e.deltaY < 0 ? 1.25 : 0.8, (e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr);
    },
    { passive: false },
  );
  document.getElementById('map-zoom-in')?.addEventListener('click', () => zoomBy(1.6));
  document.getElementById('map-zoom-out')?.addEventListener('click', () => zoomBy(1 / 1.6));
  document.getElementById('map-center')?.addEventListener('click', () => {
    view.zoom = Math.max(view.zoom, 2.5);
    view.cx = carPose.x;
    view.cz = carPose.z;
    clampView();
    drawBig();
  });
  addEventListener('resize', () => {
    if (!box.hidden) {
      sizeBig();
      drawBig();
    }
  });

  function setWaypoint(w) {
    state.waypoint = w;
    state.onWaypoint?.(w);
  }

  return {
    drawMini,
    open,
    close,
    get isOpen() {
      return !box.hidden;
    },
    state,
    setWaypoint,
    info,
    paper,
  };
}

// ---------- little shapes ----------
function arrow(g, s, fill, glow) {
  g.shadowColor = glow;
  g.shadowBlur = s * 1.4;
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(0, -s);
  g.lineTo(s * 0.72, s * 0.8);
  g.lineTo(0, s * 0.42);
  g.lineTo(-s * 0.72, s * 0.8);
  g.closePath();
  g.fill();
  g.shadowBlur = 0;
}
function diamond(g, s, color) {
  g.shadowColor = color;
  g.shadowBlur = s * 1.6;
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, -s);
  g.lineTo(s * 0.7, 0);
  g.lineTo(0, s);
  g.lineTo(-s * 0.7, 0);
  g.closePath();
  g.fill();
  g.shadowBlur = 0;
}
function tri(g, s, color) {
  g.shadowColor = color;
  g.shadowBlur = s;
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, -s);
  g.lineTo(s * 0.8, s * 0.6);
  g.lineTo(-s * 0.8, s * 0.6);
  g.closePath();
  g.fill();
  g.shadowBlur = 0;
}
