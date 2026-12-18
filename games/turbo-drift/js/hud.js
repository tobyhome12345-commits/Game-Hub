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
const MAX_RPM = 9000;

function buildGauge(box) {
  const ticks = [];
  for (let r = 0; r <= MAX_RPM; r += 1000) {
    const a = ((135 + (r / MAX_RPM) * 270) * Math.PI) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const red = r >= TUNING.redline - 500;
    ticks.push(`<line x1="${100 + c * 72}" y1="${100 + s * 72}" x2="${100 + c * 79}" y2="${100 + s * 79}" class="tick${red ? ' red' : ''}"/>`);
    ticks.push(`<text x="${100 + c * 61}" y="${100 + s * 61}" class="tick-n${red ? ' red' : ''}">${r / 1000}</text>`);
    if (r < MAX_RPM) {
      const a2 = ((135 + ((r + 500) / MAX_RPM) * 270) * Math.PI) / 180;
      ticks.push(`<line x1="${100 + Math.cos(a2) * 75}" y1="${100 + Math.sin(a2) * 75}" x2="${100 + Math.cos(a2) * 79}" y2="${100 + Math.sin(a2) * 79}" class="tick small"/>`);
    }
  }
  const red0 = ((TUNING.redline - 500) / MAX_RPM) * ARC;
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
    <div class="g-gear"><small>GEAR</small><b id="gear">1</b></div>`;
}

export function createHud() {
  buildGauge($('gauge'));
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
  };
  let lastSpeed = -1;
  let lastGear = '';
  let lastRpm = -1;
  let units = 'kmh';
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
    const g = c.rev ? 'R' : String(c.gear + 1);
    if (g !== lastGear) {
      el.gear.textContent = g;
      lastGear = g;
    }
    const k = Math.min(1, Math.max(0, c.rpm / MAX_RPM));
    const q = Math.round(k * 400);
    if (q !== lastRpm) {
      lastRpm = q;
      el.rpm.setAttribute('stroke-dasharray', `${((q / 400) * ARC).toFixed(2)} 100`);
      el.gauge.classList.toggle('redline', c.rpm > TUNING.shiftUp - 200);
    }
  }
  // where am I (district colour + street)
  let lastWhere = '';
  function where(w) {
    const key = w.district + '|' + w.street;
    if (key === lastWhere) return;
    const newDistrict = !lastWhere.startsWith(w.district + '|');
    lastWhere = key;
    const d = DISTRICTS[w.district] || { name: '', color: '#fff' };
    el.whereD.textContent = d.name.toUpperCase();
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
  return { el, dash, where, popup, fps, setUnits };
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
