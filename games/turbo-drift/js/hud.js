// =============================================================
//  HUD — speedo, gear + rpm bar, drift box, pop-ups, timer
// =============================================================

import { TUNING } from './core/car.js';

const $ = (id) => document.getElementById(id);

export function createHud() {
  const el = {
    speed: $('speed'),
    gear: $('gear'),
    rpm: $('rpm-fill'),
    popups: $('popups'),
    drift: $('drift'),
    driftPts: $('drift-pts'),
    driftMult: $('drift-mult'),
    driftAngle: $('drift-angle'),
    driftBar: $('drift-bar-fill'),
    timer: $('timer'),
    total: $('total'),
    totalChip: $('total-chip'),
    mode: $('mode-chip'),
  };
  let lastSpeed = -1;
  let lastGear = '';
  function dash(c) {
    const kmh = Math.round(c.speed * 3.6);
    if (kmh !== lastSpeed) {
      el.speed.textContent = kmh;
      lastSpeed = kmh;
    }
    const g = c.rev ? 'R' : String(c.gear + 1);
    if (g !== lastGear) {
      el.gear.textContent = g;
      lastGear = g;
    }
    const k = Math.min(1, Math.max(0, (c.rpm - 800) / (TUNING.redline - 800)));
    el.rpm.style.width = `${(k * 100).toFixed(1)}%`;
    el.rpm.classList.toggle('red', c.rpm > TUNING.shiftUp - 200);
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
  return { el, dash, popup };
}

export const fmtPts = (n) => Math.round(n).toLocaleString('en-US');
export function fmtTime(s) {
  s = Math.max(0, s);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}
