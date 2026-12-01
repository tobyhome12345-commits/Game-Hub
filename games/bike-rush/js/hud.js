// =============================================================
//  HUD — timer, speed, score, progress bar, trick popups, combo
// =============================================================
//  Only touches the page when a value actually changes (fast!).
// =============================================================

import { COMBO_TIME } from './tricks.js';

const $ = (id) => document.getElementById(id);

export function formatTime(t) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}
export const formatScore = (n) => Math.round(n).toLocaleString('en-US');

export function createHud() {
  const el = {
    hud: $('hud'),
    time: $('time'),
    speed: $('speed'),
    score: $('score'),
    fill: $('progress-fill'),
    dot: $('progress-dot'),
    ticks: $('progress-ticks'),
    combo: $('combo'),
    comboMult: $('combo-mult'),
    comboPts: $('combo-pts'),
    comboBar: $('combo-bar-fill'),
    popups: $('popups'),
    message: $('message'),
  };
  const last = {};
  const set = (key, node, text) => {
    if (last[key] !== text) {
      last[key] = text;
      node.textContent = text;
    }
  };
  let msgTimer = 0;
  let tickEls = [];

  function setupTrail(trail) {
    el.ticks.innerHTML = '';
    tickEls = trail.checkpoints.map((s) => {
      const t = document.createElement('div');
      t.className = 'progress-tick';
      t.style.left = `${(s / trail.finish) * 100}%`;
      el.ticks.append(t);
      return t;
    });
    const fin = document.createElement('div');
    fin.className = 'progress-tick finish';
    fin.style.left = '100%';
    el.ticks.append(fin);
    for (const k in last) delete last[k];
  }

  function frame({ time, speed, score, progress, checkpoint, combo }, dt) {
    set('time', el.time, formatTime(time));
    set('speed', el.speed, String(Math.round(speed * 3.6)));
    set('score', el.score, formatScore(score));
    const pct = `${Math.max(0, Math.min(1, progress)) * 100}%`;
    if (last.pct !== pct) {
      last.pct = pct;
      el.fill.style.width = pct;
      el.dot.style.left = pct;
    }
    tickEls.forEach((t, i) => t.classList.toggle('done', i <= checkpoint));

    // combo meter
    if (combo.comboMult > 0) {
      el.combo.hidden = false;
      set('mult', el.comboMult, `×${combo.comboMult}`);
      set('cpts', el.comboPts, formatScore(combo.comboPts * combo.comboMult));
      el.comboBar.style.transform = `scaleX(${Math.max(0, combo.timer / COMBO_TIME)})`;
    } else if (!el.combo.hidden) {
      el.combo.hidden = true;
    }

    if (msgTimer > 0) {
      msgTimer -= dt;
      if (msgTimer <= 0) el.message.classList.remove('show');
    }
  }

  // Big trick text that pops and fades
  function popup(text, sub = '', cls = '') {
    const p = document.createElement('div');
    p.className = `popup ${cls}`;
    p.textContent = text;
    if (sub) {
      const s = document.createElement('small');
      s.textContent = sub;
      p.append(s);
    }
    el.popups.append(p);
    while (el.popups.children.length > 3) el.popups.firstElementChild.remove();
    p.addEventListener('animationend', () => p.remove());
  }

  function message(text, seconds = 1.6) {
    el.message.textContent = text;
    el.message.classList.add('show');
    msgTimer = seconds;
  }

  function clearPopups() {
    el.popups.innerHTML = '';
    el.message.classList.remove('show');
    msgTimer = 0;
  }

  function show(on) {
    el.hud.hidden = !on;
  }

  return { setupTrail, frame, popup, message, clearPopups, show };
}
