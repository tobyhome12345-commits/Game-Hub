// =============================================================
//  SETTINGS — graphics presets + every option, and the panel UI
// =============================================================
//  Graphics: pick a PRESET (Low / Medium / High / Ultra) or change
//  any single option (the preset then reads "Custom").
//  Display / camera / sound / weather options are separate: presets
//  never touch them.
//  Handling works the same way (its own tab): Arcade / Sim are presets
//  of the feel options in core/handling.js, any tweak = "Custom".
//  `buildPanel(box, s, onChange, sections)` draws the rows (segment
//  buttons, sliders, read-outs) into a container; `onChange(key, value)`
//  fires on every change.
// =============================================================

import { OPTIONS, OPTION_KEYS, PICKS, PRESET_NAMES, matchPicks, scoreFor } from '../core/handling.js';

export const PRESETS = {
  low: { res: 0.75, far: 420, mirror: 0, drops: 2000, beams: false, bloom: false, lens: false, particles: 'low', shadows: 1024 },
  medium: { res: 1.25, far: 650, mirror: 0.35, drops: 6000, beams: true, bloom: true, lens: false, particles: 'medium', shadows: 2048 },
  high: { res: 1.5, far: 850, mirror: 0.5, drops: 9000, beams: true, bloom: true, lens: true, particles: 'high', shadows: 2048 },
  ultra: { res: 2, far: 1100, mirror: 0.75, drops: 14000, beams: true, bloom: true, lens: true, particles: 'high', shadows: 4096 },
};
export const PRESET_LIST = [
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
  ['ultra', 'Ultra'],
];
const GFX_KEYS = Object.keys(PRESETS.low);
const GFX_VERSION = 3; // bump when PRESETS change so saved presets update

// the two looks of the city
export const TIMES = [
  ['night', 'Neon night'],
  ['day', 'Sunny day'],
];

// every option: key, label, hint, choices [value, label] (or a slider)
export const SECTIONS = [
  {
    title: 'Graphics',
    rows: [
      { key: 'preset', label: 'Preset', hint: 'Sets everything below at once', choices: [...PRESET_LIST, ['custom', 'Custom']] },
      { key: 'res', label: 'Resolution', hint: 'Pixels drawn (capped at your screen). Lower = faster', choices: [[0.5, '50%'], [0.75, '75%'], [1, '100%'], [1.25, '125%'], [1.5, '150%'], [2, '200%']] },
      { key: 'far', label: 'Draw distance', hint: 'How far the city goes before the haze', choices: [[420, 'Near'], [650, 'Medium'], [850, 'Far'], [1100, 'Max']] },
      { key: 'mirror', label: 'Reflections', hint: 'Neon + lamps shine in the wet streets (night). Off = cheap light streaks only', choices: [[0, 'Off'], [0.35, 'Low'], [0.5, 'High'], [0.75, 'Ultra']] },
      { key: 'shadows', label: 'Sun shadows', hint: 'Sunny day: shadows of buildings, trees and your car. Higher = sharper + further', choices: [[0, 'Off'], [1024, 'Low'], [2048, 'High'], [4096, 'Ultra']] },
      { key: 'drops', label: 'Rain detail', hint: 'Number of raindrops', choices: [[2000, 'Low'], [6000, 'Medium'], [9000, 'High'], [14000, 'Ultra']] },
      { key: 'particles', label: 'Smoke & spray', hint: 'Tyre smoke and road spray', choices: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] },
      { key: 'beams', label: 'Light beams', hint: 'Light cones under the street lamps', choices: [[false, 'Off'], [true, 'On']] },
      { key: 'bloom', label: 'Neon glow', hint: 'Bloom: bright lights glow', choices: [[false, 'Off'], [true, 'On']] },
      { key: 'lens', label: 'Lens effects', hint: 'Vignette, film grain, colour fringe', choices: [[false, 'Off'], [true, 'On']] },
    ],
  },
  {
    title: 'Time & weather',
    rows: [
      { key: 'time', label: 'Time of day', hint: 'Neon night (rain, neon, wet slippery streets) or a dry, grippy sunny day. N switches it while driving', choices: TIMES },
      { key: 'rain', label: 'Rain', hint: 'Night only. The streets stay wet either way: heavier rain = less grip and deeper puddles', choices: [[0, 'Off'], [0.45, 'Light'], [1, 'Heavy']] },
      { key: 'lightning', label: 'Lightning', hint: 'Night only. Flashes + thunder', choices: [[false, 'Off'], [true, 'On']] },
    ],
  },
  {
    title: 'Camera & display',
    rows: [
      { key: 'fov', label: 'Field of view', hint: 'Wider = see more, feels faster', slider: { min: 50, max: 85, step: 1, unit: '°' } },
      { key: 'shake', label: 'Camera shake', hint: 'Bumps on crashes', choices: [[false, 'Off'], [true, 'On']] },
      { key: 'units', label: 'Speed', choices: [['kmh', 'km/h'], ['mph', 'mph']] },
      { key: 'fps', label: 'Show FPS', choices: [[false, 'Off'], [true, 'On']] },
    ],
  },
  {
    title: 'Game',
    rows: [
      { key: 'sound', label: 'Sound', hint: 'M toggles it while driving', choices: [[false, 'Off'], [true, 'On']] },
    ],
  },
];

// the Handling tab: a preset row, what drifts are worth, then every feel option
export const HANDLING_SECTIONS = [
  {
    title: 'Handling',
    rows: [
      { key: 'handling', label: 'Preset', hint: 'Arcade: the car helps you hold and carve every drift. Sim: no hidden help — the gas sets the angle, you catch the slide', choices: [...PRESET_NAMES, ['custom', 'Custom']] },
      { key: 'hScore', label: 'Drift points', hint: 'Less help = harder = more points', readout: (s) => '×' + scoreFor(s).toFixed(2) },
    ],
  },
  {
    title: 'Feel',
    rows: OPTIONS.map((o) => ({ key: o.key, label: o.label, hint: o.hint, choices: o.choices.map(([v, label]) => [v, label]) })),
  },
];
const isHandling = (key) => key === 'handling' || OPTION_KEYS.includes(key);
export { isHandling };

export const DEFAULTS = { preset: 'medium', ...PRESETS.medium, time: 'night', rain: 1, lightning: true, fov: 62, shake: true, units: 'kmh', fps: false, handling: 'arcade', ...PICKS.arcade, sound: true };

// which preset matches the current graphics values ('custom' if none)
export function matchPreset(s) {
  for (const [id] of PRESET_LIST) if (GFX_KEYS.every((k) => PRESETS[id][k] === s[k])) return id;
  return 'custom';
}

// a settings object from storage (+ old saves that only had `quality`)
export function loadSettings(saved, legacyQuality, touch) {
  const base = { ...DEFAULTS, ...PRESETS[touch ? 'low' : 'medium'], preset: touch ? 'low' : 'medium' };
  if (!saved && legacyQuality && PRESETS[legacyQuality]) Object.assign(base, PRESETS[legacyQuality], { preset: legacyQuality });
  const s = { ...base, ...(saved || {}) };
  // a save from before the presets changed: a named preset gets its new values
  if (saved && saved.v !== GFX_VERSION && PRESETS[saved.preset]) Object.assign(s, PRESETS[saved.preset]);
  s.v = GFX_VERSION;
  s.preset = matchPreset(s);
  // a save from before the feel options: its preset gives the picks
  if (PICKS[s.handling] && !(saved && OPTION_KEYS.every((k) => k in saved))) Object.assign(s, PICKS[s.handling]);
  s.handling = matchPicks(s);
  return s;
}

// apply one change to the settings object; returns the keys that changed
export function change(s, key, value) {
  if (isHandling(key)) {
    if (key === 'handling') {
      if (!PICKS[value]) return [];
      Object.assign(s, PICKS[value]);
    } else s[key] = value;
    s.handling = matchPicks(s);
    return [key, 'handling'];
  }
  if (key === 'preset') {
    if (!PRESETS[value]) return [];
    Object.assign(s, PRESETS[value]);
    s.preset = value;
    return ['preset', ...GFX_KEYS];
  }
  s[key] = value;
  s.preset = matchPreset(s);
  return [key, 'preset'];
}

// ---------- the panel ----------
export function buildPanel(box, s, onChange, sections = SECTIONS) {
  box.innerHTML = '';
  const rows = {};
  for (const sec of sections) {
    const h = document.createElement('div');
    h.className = 'set-title';
    h.textContent = sec.title;
    box.appendChild(h);
    for (const r of sec.rows) {
      const row = document.createElement('div');
      row.className = 'set-row' + (r.choices && r.choices.length > 4 ? ' wide' : '');
      row.innerHTML = `<div class="set-label">${r.label}${r.hint ? `<small>${r.hint}</small>` : ''}</div>`;
      const ctl = document.createElement('div');
      ctl.className = 'set-ctl';
      if (r.readout) {
        ctl.innerHTML = '<output class="readout"></output>';
        const out = ctl.querySelector('output');
        rows[r.key] = () => (out.textContent = r.readout(s));
      } else if (r.slider) {
        const { min, max, step, unit } = r.slider;
        ctl.innerHTML = `<input type="range" min="${min}" max="${max}" step="${step}"><output></output>`;
        const inp = ctl.querySelector('input');
        const out = ctl.querySelector('output');
        inp.addEventListener('input', () => {
          out.textContent = inp.value + unit;
          onChange(r.key, +inp.value);
        });
        rows[r.key] = () => {
          inp.value = s[r.key];
          out.textContent = s[r.key] + unit;
        };
      } else {
        const seg = document.createElement('div');
        seg.className = 'seg';
        const btns = r.choices.map(([v, label, disabled]) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = label;
          b.disabled = !!disabled;
          // ("Custom" only lights up: you get there by changing an option)
          if (v === 'custom') b.classList.add('ghosty');
          b.addEventListener('click', () => {
            if (v === 'custom') return;
            onChange(r.key, v);
          });
          seg.appendChild(b);
          return [v, b];
        });
        ctl.appendChild(seg);
        rows[r.key] = () => {
          for (const [v, b] of btns) b.classList.toggle('on', v === s[r.key]);
        };
      }
      row.appendChild(ctl);
      box.appendChild(row);
    }
  }
  const refresh = () => {
    for (const k in rows) rows[k]();
  };
  refresh();
  return { refresh };
}
