// =============================================================
//  HUD — gauge (speed, gear, rev arc), objective panel, location,
//  drift box, pop-ups, FPS
// =============================================================
//  The gauge is an SVG: a 270° arc for the revs (cyan → pink, a red
//  zone near the redline), tick marks every 1000 rpm, the speed in
//  the middle and the gear in a little box.
// =============================================================

import { TUNING } from './core/car.js';
import { DISTRICTS } from './core/track.js';

const $ = (id) => document.getElementById(id);
const ARC = 75; // the arc's share of the circle (270°)

// the rev gauge for one vehicle (V = its tuning): the scale runs to the next 1,000 past its redline;
// a jet car's dial shows turbine thrust in % instead (the red zone = afterburner)
function buildGauge(box, V) {
  const jet = !!V.jet;
  const MAX_RPM = jet ? V.redline : Math.max(3000, Math.ceil((V.redline + 400) / 1000) * 1000);
  const STEP_R = jet ? V.redline / 10 : 1000;
  const redAt = jet ? V.idle + (V.redline - V.idle) * 0.92 : V.redline - 500;
  const ticks = [];
  for (let i = 0; i * STEP_R <= MAX_RPM + 1; i++) {
    const r = i * STEP_R;
    const a = ((135 + (r / MAX_RPM) * 270) * Math.PI) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const red = r >= redAt - 1;
    ticks.push(`<line x1="${100 + c * 72}" y1="${100 + s * 72}" x2="${100 + c * 79}" y2="${100 + s * 79}" class="tick${red ? ' red' : ''}"/>`);
    ticks.push(`<text x="${100 + c * 61}" y="${100 + s * 61}" class="tick-n${red ? ' red' : ''}">${jet ? (i % 2 ? '' : i * 10) : r / 1000}</text>`);
    if (r < MAX_RPM - 1) {
      const a2 = ((135 + ((r + STEP_R / 2) / MAX_RPM) * 270) * Math.PI) / 180;
      ticks.push(`<line x1="${100 + Math.cos(a2) * 75}" y1="${100 + Math.sin(a2) * 75}" x2="${100 + Math.cos(a2) * 79}" y2="${100 + Math.sin(a2) * 79}" class="tick small"/>`);
    }
  }
  const red0 = (redAt / MAX_RPM) * ARC;
  box.innerHTML = `
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <linearGradient id="g-grad" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stop-color="#22e5ff"/><stop offset="0.6" stop-color="#a35bff"/><stop offset="1" stop-color="#ff3d9a"/>
        </linearGradient>
      </defs>
      <circle class="g-back" cx="100" cy="100" r="86" pathLength="100" stroke-dasharray="${ARC} 100" transform="rotate(135 100 100)"/>
      <circle class="g-red" cx="100" cy="100" r="86" pathLength="100" stroke-dasharray="0 ${red0} ${ARC - red0} 100" transform="rotate(135 100 100)"/>
      <circle class="g-fill" id="g-fill" cx="100" cy="100" r="86" pathLength="100" stroke-dasharray="0 100" transform="rotate(135 100 100)"/>
      ${ticks.join('')}
    </svg>
    <div class="g-mid">
      <div class="g-speed" id="speed">0</div>
      <div class="g-unit" id="unit">KM/H</div>
    </div>
    <div class="g-gear"><small>${jet ? 'JET' : 'GEAR'}</small><b id="gear">1</b></div>`;
  return MAX_RPM;
}

export function createHud(V = TUNING) {
  let maxRpm = buildGauge($('gauge'), V);
  const el = {
    speed: $('speed'),
    unit: $('unit'),
    gear: $('gear'),
    rpm: $('g-fill'),
    gauge: $('gauge'),
    popups: $('popups'),
    drift: $('drift'),
    driftPts: $('drift-pts'),
    driftMult: $('drift-mult'),
    driftAngle: $('drift-angle'),
    driftBar: $('drift-bar-fill'),
    timer: $('timer'),
    total: $('total'),
    best: $('best'),
    bestLabel: $('best-label'),
    mode: $('mode-chip'),
    objText: $('obj-text'),
    wp: $('wp-stat'),
    wpDist: $('wp-dist'),
    whereD: $('where-d'),
    whereS: $('where-s'),
    where: $('where'),
    fps: $('fps'),
    road: $('road-chip'),
  };
  let lastSpeed = -1;
  let lastGear = '';
  let lastRpm = -1;
  let units = 'kmh';
  let veh = V;
  // a different vehicle: rebuild the dial for its rev range (or turbine)
  function setCar(T) {
    veh = T;
    maxRpm = buildGauge(el.gauge, T);
    el.speed = $('speed');
    el.unit = $('unit');
    el.gear = $('gear');
    el.rpm = $('g-fill');
    lastSpeed = -1;
    lastGear = '';
    lastRpm = -1;
    setUnits(units);
  }
  function setUnits(u) {
    units = u;
    el.unit.textContent = u === 'mph' ? 'MPH' : 'KM/H';
    lastSpeed = -1;
  }
  function dash(c) {
    const v = Math.round(c.speed * (units === 'mph' ? 2.23694 : 3.6));
    if (v !== lastSpeed) {
      el.speed.textContent = v;
      lastSpeed = v;
    }
    // (a jet car: J, AB with the afterburner lit)
    const g = c.rev ? 'R' : veh.jet ? (c.burn > 0.5 ? 'AB' : 'J') : String(c.gear + 1);
    if (g !== lastGear) {
      el.gear.textContent = g;
      lastGear = g;
    }
    const k = Math.min(1, Math.max(0, c.rpm / maxRpm));
    const q = Math.round(k * 400);
    if (q !== lastRpm) {
      lastRpm = q;
      el.rpm.setAttribute('stroke-dasharray', `${((q / 400) * ARC).toFixed(2)} 100`);
      el.gauge.classList.toggle('redline', veh.jet ? c.burn > 0.5 : c.rpm > veh.shiftUp - 200);
    }
  }
  // where am I (district colour + street)
  let lastWhere = '';
  let prefix = ''; // a themed town's district names ('TUNG ' / 'SNOWY ')
  const setTheme = (p) => {
    prefix = p || '';
    lastWhere = '';
  };
  function where(w) {
    const key = w.district + '|' + w.street;
    if (key === lastWhere) return;
    const newDistrict = !lastWhere.startsWith(w.district + '|');
    lastWhere = key;
    const d = DISTRICTS[w.district] || { name: w.name || '', color: w.color || '#fff' }; // (Mt. Hayate's zones bring their own name + colour)
    el.whereD.textContent = prefix + d.name.toUpperCase(); // (a themed town: 'TUNG DOWNTOWN', 'SNOWY DOWNTOWN')
    el.where.style.setProperty('--dc', d.color);
    el.whereS.textContent = w.street || '';
    if (newDistrict) {
      el.where.classList.remove('flash');
      void el.where.offsetWidth; // restart the animation
      el.where.classList.add('flash');
    }
  }
  function popup(text, color = '#fff') {
    const d = document.createElement('div');
    d.className = 'popup';
    d.textContent = text;
    d.style.color = color;
    d.style.textShadow = `0 0 14px ${color}`;
    el.popups.appendChild(d);
    setTimeout(() => d.remove(), 1300);
    while (el.popups.children.length > 4) el.popups.firstChild.remove();
  }
  // FPS (shown when the setting is on)
  let frames = 0;
  let acc = 0;
  function fps(dt) {
    if (el.fps.hidden) return;
    frames++;
    acc += dt;
    if (acc >= 0.5) {
      el.fps.textContent = `${Math.round(frames / acc)} FPS`;
      frames = 0;
      acc = 0;
    }
  }
  // the road under the tyres: wet (rainy night) or dry (sunny day)
  function setRoad(wet, road = '') {
    el.road.textContent = road === 'wood' ? ' · 🪵 WOOD' : road === 'snow' ? ' · ❄ SNOW' : road === 'track' ? ' · 🏃 TRACK' : road === 'leaves' ? ' · 🍂 LEAVES' : wet > 0 ? ' · 💧 WET' : ' · ☀ DRY';
    el.road.classList.toggle('wet', wet > 0 && !road);
  }
  return { el, dash, where, popup, fps, setUnits, setCar, setRoad, setTheme };
}

export const fmtPts = (n) => Math.round(n).toLocaleString('en-US');
export function fmtTime(s) {
  s = Math.max(0, s);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}
export function fmtDist(m, units) {
  if (units === 'mph') {
    const ft = m * 3.28084;
    return ft < 1000 ? `${Math.round(ft / 10) * 10} ft` : `${(m / 1609.34).toFixed(1)} mi`;
  }
  return m < 1000 ? `${Math.round(m / 5) * 5} m` : `${(m / 1000).toFixed(1)} km`;
}
