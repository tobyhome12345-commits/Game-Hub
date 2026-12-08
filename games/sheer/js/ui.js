// =============================================================
//  UI — dialogue (with a drawn portrait), letters, shop, job board,
//  and the map. Each panel returns a Promise that resolves when it
//  closes, so main.js can simply `await` them.
// =============================================================

import { drawFolk } from './render/folk.js';
import { HERO_LOOK } from './render/hero.js';
import { npcById, PLACES, POST_LINES, CARVINGS, ZONES } from './core/places.js';
import { rockColor } from './core/wall.js';
import { KINDS, addressOf } from './core/mail.js';
import { SHOP, itemState } from './core/upgrades.js';

const $ = (id) => document.getElementById(id);

let advanceFn = null; // what Space / E / click does right now
export function uiAdvance() {
  if (advanceFn) advanceFn();
}

// ---------- portrait ----------
const pc = $('portrait');
const px = pc.getContext('2d');
function drawPortrait(look, t, talking) {
  const w = pc.width;
  px.setTransform(1, 0, 0, 1, 0, 0);
  const g = px.createLinearGradient(0, 0, 0, w);
  g.addColorStop(0, '#f6d7a8');
  g.addColorStop(1, '#c98a5a');
  px.fillStyle = g;
  px.fillRect(0, 0, w, w);
  const s = w / 1.25;
  px.setTransform(s, 0, 0, -s, w / 2, w * 1.08);
  const P = {
    x: 0, y: -0.06 + Math.sin(t * 2) * 0.006, lean: 0, facing: 0.35, view: 'front',
    hands: [{ x: -0.27, y: -0.12 }, { x: 0.27, y: -0.12 }],
    feet: [{ x: -0.12, y: -0.5 }, { x: 0.12, y: -0.5 }],
    blink: Math.sin(t * 1.3) > 0.97 ? 1 : 0, mouth: talking && Math.sin(t * 16) > 0 ? 'open' : 'smile',
    eyeX: 0.3, eyeY: 0, scale: 1, satchel: look === HERO_LOOK, scarf: [], cloak: 0, headX: 0, headY: 0,
  };
  drawFolk(px, P, look);
}

// ---------- dialogue ----------
//  lines: strings; choices: [{label, id}] -> resolves with the chosen id (or null)
export function dialog(npcId, lines, choices = []) {
  const n = npcById(npcId);
  const look = n ? n.look : HERO_LOOK;
  $('dlg-name').textContent = n ? n.name : 'You';
  $('dlg-role').textContent = n ? n.role : '';
  const box = $('dialog');
  const text = $('dlg-text');
  const ch = $('dlg-choices');
  const next = $('dlg-next');
  box.hidden = false;
  let i = 0;
  let shown = 0;
  let full = '';
  let raf = 0;
  const t0 = performance.now();
  return new Promise((resolve) => {
    const finish = (v) => {
      cancelAnimationFrame(raf);
      box.hidden = true;
      ch.innerHTML = '';
      advanceFn = null;
      resolve(v);
    };
    const showChoices = () => {
      ch.innerHTML = '';
      next.hidden = true;
      for (const c of [...choices, { label: 'Bye!', id: null }]) {
        const b = document.createElement('button');
        b.className = 'btn' + (c.id ? ' primary' : '');
        b.type = 'button';
        b.textContent = c.label;
        b.onclick = (e) => {
          e.stopPropagation();
          finish(c.id);
        };
        ch.appendChild(b);
      }
    };
    const setLine = () => {
      full = lines[i] || '';
      shown = 0;
      ch.innerHTML = '';
      next.hidden = false;
    };
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      if (shown < full.length) {
        shown = Math.min(full.length, shown + 1.6);
        text.textContent = full.slice(0, Math.floor(shown));
        if (shown >= full.length && i === lines.length - 1 && choices.length) showChoices();
      }
      drawPortrait(look, t, shown < full.length);
      raf = requestAnimationFrame(tick);
    };
    advanceFn = () => {
      if (shown < full.length) {
        shown = full.length;
        text.textContent = full;
        if (i === lines.length - 1 && choices.length) showChoices();
        return;
      }
      if (i < lines.length - 1) {
        i++;
        setLine();
      } else if (!choices.length) finish(null);
    };
    box.onclick = () => advanceFn && advanceFn();
    setLine();
    tick();
  });
}

// ---------- letters + carvings ----------
export function letter(o) {
  $('letter-kind').textContent = o.kind || '';
  $('letter-title').textContent = o.title || '';
  $('letter-body').textContent = o.body || '';
  $('letter-sign').textContent = o.sign || '';
  $('letter').classList.toggle('stone', !!o.stone);
  $('letter').hidden = false;
  return new Promise((resolve) => {
    const done = () => {
      $('letter').hidden = true;
      advanceFn = null;
      resolve();
    };
    $('letter-close').onclick = done;
    setTimeout(() => (advanceFn = done), 350);
  });
}

// ---------- shop ----------
//  st = { owned:Set, glints, step }, buy(id) -> bool
export function shop(seller, st, buy) {
  const panel = $('shop');
  $('shop-title').textContent = seller === 'mira' ? 'Mira’s Kite Silks' : 'Tally’s Outfitters';
  $('shop-sub').textContent = seller === 'mira' ? 'Silk, string and a little bit of sky.' : 'Gear for the vertical life.';
  const render = () => {
    $('shop-glints').textContent = st.glints();
    const box = $('shop-items');
    box.innerHTML = '';
    for (const item of SHOP.filter((s) => s.seller === seller)) {
      const state = itemState(item, st.owned, st.step);
      if (state === 'locked' && !st.owned.has(item.needs)) {
        // show only the next tier of a ladder
        const prev = SHOP.find((s) => s.id === item.needs);
        if (prev && prev.needs && !st.owned.has(prev.needs)) continue;
      }
      const el = document.createElement('div');
      el.className = 'item ' + state;
      const can = state === 'buy' && st.glints() >= item.cost;
      const label = state === 'owned' ? '✓ Owned' : state === 'locked' ? 'Buy the one before first' : state === 'later' ? 'Not in stock yet' : `<span class="cost"><span class="glint-icon"></span>${item.cost}</span>`;
      el.innerHTML = `<div class="top"><span class="icon">${item.icon}</span><b>${item.name}</b></div><p>${item.desc}</p>`;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn' + (can ? ' primary' : '');
      b.disabled = !can;
      b.innerHTML = label;
      b.onclick = () => {
        if (buy(item.id)) render();
      };
      el.appendChild(b);
      box.appendChild(el);
    }
  };
  render();
  panel.hidden = false;
  return new Promise((resolve) => {
    $('shop-close').onclick = () => {
      panel.hidden = true;
      advanceFn = null;
      resolve();
    };
    advanceFn = null;
  });
}

// ---------- job board ----------
//  jobs = parcels; room() = free slots; take(job) -> bool
export function board(jobs, room, take) {
  const panel = $('board');
  const render = () => {
    $('board-room').textContent = room.text();
    const box = $('jobs');
    box.innerHTML = '';
    if (!jobs.length) box.innerHTML = '<p class="panel-sub">No jobs right now. Check back after your next delivery!</p>';
    for (const j of jobs) {
      const k = KINDS[j.kind];
      const el = document.createElement('div');
      el.className = 'job';
      const extra = j.kind === 'urgent' ? ` · ⏱ ${j.time}s for +${j.bonus}` : j.kind === 'fragile' ? ' · breaks on hard landings' : j.kind === 'heavy' ? ' · drains grip faster' : '';
      el.innerHTML = `<div class="top"><span class="icon">${k.icon}</span><b>${j.title}</b></div><p>To <b>${addressOf(j)}</b><br><small>${k.name}${extra}</small></p>`;
      const b = document.createElement('button');
      b.type = 'button';
      const ok = room.free() > 0;
      b.className = 'btn' + (ok ? ' primary' : '');
      b.disabled = !ok;
      b.innerHTML = ok ? `Take it · <span class="cost"><span class="glint-icon"></span>${j.pay}</span>` : 'Satchel full';
      b.onclick = () => {
        if (take(j)) {
          jobs.splice(jobs.indexOf(j), 1);
          render();
        }
      };
      el.appendChild(b);
      box.appendChild(el);
    }
  };
  render();
  panel.hidden = false;
  return new Promise((resolve) => {
    $('board-close').onclick = () => {
      panel.hidden = true;
      resolve();
    };
  });
}

// ---------- the map ----------
const mc = $('map-canvas');
const mx = mc.getContext('2d');
const mapView = { x: 0, y: 0, s: 2.2 };
let mapData = null;
let dragging = null;

export function openMap(data) {
  mapData = data;
  mapView.x = data.you.x;
  mapView.y = data.you.y;
  $('map').hidden = false;
  drawMap();
  return new Promise((resolve) => {
    const close = () => {
      $('map').hidden = true;
      mapData = null;
      advanceFn = null;
      resolve();
    };
    $('map-close').onclick = close;
    advanceFn = null;
    mapClose = close;
  });
}
let mapClose = null;
export function closeMap() {
  if (mapClose && mapData) mapClose();
}
export const mapOpen = () => !!mapData;

$('map-in').onclick = () => {
  mapView.s = Math.min(9, mapView.s * 1.5);
  drawMap();
};
$('map-out').onclick = () => {
  mapView.s = Math.max(0.35, mapView.s / 1.5);
  drawMap();
};
mc.addEventListener('pointerdown', (e) => {
  dragging = { x: e.clientX, y: e.clientY, vx: mapView.x, vy: mapView.y };
  mc.setPointerCapture(e.pointerId);
});
mc.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  mapView.x = dragging.vx - (e.clientX - dragging.x) / mapView.s;
  mapView.y = dragging.vy + (e.clientY - dragging.y) / mapView.s;
  drawMap();
});
mc.addEventListener('pointerup', () => (dragging = null));
mc.addEventListener('wheel', (e) => {
  e.preventDefault();
  mapView.s = Math.max(0.35, Math.min(9, mapView.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
  drawMap();
}, { passive: false });
addEventListener('resize', () => mapData && drawMap());

const col = [0, 0, 0];
function drawMap() {
  if (!mapData) return;
  const d = mapData;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = innerWidth;
  const H = innerHeight;
  mc.width = W * dpr;
  mc.height = H * dpr;
  mx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const s = mapView.s;
  const sx = (x) => (x - mapView.x) * s + W / 2;
  const sy = (y) => (mapView.y - y) * s + H / 2;
  // rock colour by height
  for (let py = 0; py < H; py += 6) {
    const y = mapView.y - (py - H / 2) / s;
    rockColor(y, col);
    mx.fillStyle = `rgb(${col[0] * 0.75 | 0},${col[1] * 0.72 | 0},${col[2] * 0.7 | 0})`;
    mx.fillRect(0, py, W, 6);
  }
  // paper grain lines every 50 m
  mx.strokeStyle = 'rgba(255,255,255,0.07)';
  mx.lineWidth = 1;
  mx.font = '600 11px Outfit, system-ui';
  mx.fillStyle = 'rgba(255,255,255,0.35)';
  const step = s > 2 ? 25 : s > 0.8 ? 50 : 100;
  for (let y = Math.floor((mapView.y - H / 2 / s) / step) * step; y < mapView.y + H / 2 / s; y += step) {
    mx.beginPath();
    mx.moveTo(0, sy(y));
    mx.lineTo(W, sy(y));
    mx.stroke();
    mx.fillText(`${y} m`, 8, sy(y) - 3);
  }
  // smooth slabs
  for (const z of ZONES) {
    if (z.kind !== 'slab' && z.kind !== 'shed' && z.kind !== 'wind' && z.kind !== 'wet') continue;
    mx.fillStyle = z.kind === 'slab' ? 'rgba(235,225,210,0.35)' : z.kind === 'shed' ? 'rgba(200,90,60,0.18)' : z.kind === 'wind' ? 'rgba(170,210,255,0.15)' : 'rgba(90,160,90,0.2)';
    mx.fillRect(sx(z.x0), sy(z.y1), (z.x1 - z.x0) * s, (z.y1 - z.y0) * s);
  }
  // Post Lines
  for (const PL of POST_LINES) {
    for (let i = 0; i < PL.posts.length - 1; i++) {
      const [ax, ay] = PL.posts[i];
      const [bx, by] = PL.posts[i + 1];
      const broken = i === PL.broken && !d.fixed.has(PL.id);
      mx.strokeStyle = broken ? 'rgba(255,120,100,0.8)' : '#e9cf98';
      mx.setLineDash(broken ? [4, 5] : []);
      mx.lineWidth = 2.5;
      mx.beginPath();
      mx.moveTo(sx(ax), sy(ay));
      mx.lineTo(sx(bx), sy(by));
      mx.stroke();
    }
  }
  mx.setLineDash([]);
  // your ropes
  mx.strokeStyle = '#ff6a52';
  mx.lineWidth = 2;
  for (const L of d.lines) {
    if (L.owner !== 'me') continue;
    mx.beginPath();
    mx.moveTo(sx(L.ax), sy(L.ay));
    mx.lineTo(sx(L.bx), sy(L.by));
    mx.stroke();
  }
  // carvings found
  for (const c of CARVINGS) {
    if (!d.found.has(c.id)) continue;
    mx.fillStyle = '#cfe8ff';
    mx.font = '14px system-ui';
    mx.textAlign = 'center';
    mx.fillText('🗿', sx(c.x), sy(c.y) + 5);
  }
  // places
  mx.textAlign = 'center';
  for (const pl of PLACES) {
    const known = d.visited.has(pl.id);
    const x = sx(pl.x);
    const y = sy(pl.y);
    mx.fillStyle = known ? 'rgba(255,225,160,0.25)' : 'rgba(255,255,255,0.08)';
    mx.beginPath();
    mx.arc(x, y, Math.max(10, pl.r * s * 0.6), 0, Math.PI * 2);
    mx.fill();
    mx.font = `800 ${Math.round(13 + Math.min(6, s * 2))}px Outfit, system-ui`;
    mx.lineWidth = 4;
    mx.strokeStyle = 'rgba(20,14,24,0.75)';
    mx.strokeText(known ? pl.name : pl.name + ' ?', x, y + 5);
    mx.fillStyle = known ? '#fff3d6' : 'rgba(255,255,255,0.6)';
    mx.fillText(known ? pl.name : pl.name + ' ?', x, y + 5);
  }
  // camp
  if (d.camp) {
    mx.font = '18px system-ui';
    mx.fillText('⛺', sx(d.camp.x), sy(d.camp.y) + 6);
  }
  // mail recipients
  for (const m of d.mail) {
    mx.fillStyle = '#f2b84b';
    mx.font = '16px system-ui';
    mx.fillText('✉️', sx(m.x), sy(m.y) - 10);
  }
  // goal
  if (d.goal) {
    const x = sx(d.goal.x);
    const y = sy(d.goal.y);
    const pulse = 8 + Math.sin(performance.now() / 200) * 2;
    mx.strokeStyle = '#ffd36a';
    mx.lineWidth = 3;
    mx.beginPath();
    mx.arc(x, y, pulse, 0, Math.PI * 2);
    mx.stroke();
  }
  // you
  const ux = sx(d.you.x);
  const uy = sy(d.you.y);
  mx.fillStyle = '#2f8f9d';
  mx.strokeStyle = '#fff';
  mx.lineWidth = 3;
  mx.beginPath();
  mx.arc(ux, uy, 7, 0, Math.PI * 2);
  mx.fill();
  mx.stroke();
  $('map-sub').textContent = `· you are at ${Math.round(d.you.y)} m`;
}
