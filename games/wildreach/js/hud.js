// =============================================================
//  HUD — compass, health, shard counter, stamina wheel, prompts
// =============================================================
//  Everything here is plain HTML on top of the 3D canvas. The
//  stamina bar floats next to the hero (we project their position
//  onto the screen) and only shows up when you're using stamina.
// =============================================================

import { Vector3 } from 'three';
import { TUNING } from './core/player.js';
import { groundHeight } from './core/terrain.js';

const $ = (id) => document.getElementById(id);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const SPAN = Math.PI * 0.55; // the compass shows ±99° around where you look

export function createHud({ world, camera, rig, player, taken, shardCount }) {
  const el = {
    strip: $('compass-strip'),
    health: $('health'),
    healthFill: $('health-fill'),
    shards: $('shards'),
    shardCount: $('shard-count'),
    stamina: $('stamina'),
    staminaFill: $('stamina-fill'),
    prompts: $('prompts'),
    banner: $('banner'),
    bannerBig: $('banner-big'),
    bannerSmall: $('banner-small'),
    toasts: $('toasts'),
    fade: $('fade'),
    sneak: $('sneak'),
    charge: $('charge'),
    chargeFill: $('charge-fill'),
  };

  // ---------- compass ----------
  // bearing: 0 = north (-z), π/2 = east (+x)
  const marks = [];
  const NAMES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  for (let i = 0; i < 24; i++) {
    const s = document.createElement('span');
    const b = (i / 24) * Math.PI * 2;
    if (i % 3 === 0) {
      s.textContent = NAMES[i / 3];
      if (i % 6 === 0) s.className = 'big';
    } else s.textContent = '·';
    el.strip.appendChild(s);
    marks.push({ s, bearing: () => b });
  }
  const targets = [];
  for (const sh of world.shards) {
    const s = document.createElement('span');
    s.className = 'mark';
    s.innerHTML = '<i style="color:#ffd36b;font-style:normal">◆</i><small></small>';
    el.strip.appendChild(s);
    const t = { s, small: s.querySelector('small'), x: sh.x, z: sh.z, id: sh.id, last: '' };
    targets.push(t);
    marks.push({ s, bearing: () => Math.atan2(sh.x - player.pos.x, -(sh.z - player.pos.z)), target: t });
  }
  {
    const w = world.waystone;
    const s = document.createElement('span');
    s.className = 'mark';
    s.innerHTML = '<i style="color:#7ff3e0;font-style:normal">✦</i><small style="color:#7ff3e0"></small>';
    el.strip.appendChild(s);
    const t = { s, small: s.querySelector('small'), x: w.x, z: w.z, id: 'waystone', last: '' };
    marks.push({ s, bearing: () => Math.atan2(w.x - player.pos.x, -(w.z - player.pos.z)), target: t });
  }

  // the Dawnstaff at the camp (until you have it)
  if (world.camp?.staff) {
    const cs = world.camp.staff;
    const s = document.createElement('span');
    s.className = 'mark';
    s.innerHTML = '<i style="color:#ffb066;font-style:normal">✶</i><small style="color:#ffb066"></small>';
    el.strip.appendChild(s);
    const t = { s, small: s.querySelector('small'), x: cs.x, z: cs.z, id: 'staff', last: '' };
    marks.push({ s, bearing: () => Math.atan2(cs.x - player.pos.x, -(cs.z - player.pos.z)), target: t });
  }

  function updateCompass() {
    const view = -rig.yaw; // the bearing straight ahead
    for (const m of marks) {
      if (m.target && ((m.target.id === 'staff' && player.staff) || (m.target.id !== 'waystone' && m.target.id !== 'staff' && taken?.(m.target.id)))) {
        m.s.style.display = 'none';
        continue;
      }
      const rel = wrap(m.bearing() - view);
      if (Math.abs(rel) > SPAN) {
        m.s.style.display = 'none';
        continue;
      }
      m.s.style.display = '';
      m.s.style.left = `${50 + (rel / SPAN) * 50}%`;
      // fade out at the ends of the strip
      m.s.style.opacity = String(Math.min(1, (SPAN - Math.abs(rel)) / 0.35));
      if (m.target) {
        // distances only near the middle, so the strip stays tidy
        m.target.small.style.visibility = Math.abs(rel) < 0.5 ? 'visible' : 'hidden';
        const d = Math.hypot(m.target.x - player.pos.x, m.target.z - player.pos.z);
        const txt = d < 1000 ? `${Math.round(d / 5) * 5} m` : `${(d / 1000).toFixed(1)} km`;
        if (txt !== m.target.last) {
          m.target.small.textContent = txt;
          m.target.last = txt;
        }
      }
    }
  }

  // ---------- stamina (floats next to the hero) ----------
  const v = new Vector3();
  let stamShow = 0;
  function updateStamina(dt, pos) {
    const p = player;
    const using = p.stamina < p.staminaMax - 0.5 || p.state === 'climb' || p.state === 'glide' || p.winded;
    stamShow = using ? 1.2 : Math.max(0, stamShow - dt);
    el.stamina.classList.toggle('show', stamShow > 0);
    if (stamShow <= 0) return;
    const frac = Math.max(0, p.stamina / p.staminaMax);
    el.staminaFill.style.height = `${frac * 100}%`;
    el.stamina.classList.toggle('low', frac < 0.3 && !p.winded);
    el.stamina.classList.toggle('winded', p.winded);
    // a bigger bar once you've grown your stamina
    const h = Math.round(64 * (p.staminaMax / TUNING.stamina.max));
    el.stamina.style.height = `${h}px`;
    v.set(pos.x, pos.y + 1.2, pos.z).project(camera);
    if (v.z > 1) return;
    const x = (v.x * 0.5 + 0.5) * innerWidth + Math.min(90, 46 + 20 / Math.max(0.3, rig.dist / 6));
    const y = (-v.y * 0.5 + 0.5) * innerHeight - h / 2;
    el.stamina.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  // ---------- the light burst's charge (floats over the hero's head) ----------
  function updateCharge(pos) {
    const a = player.act;
    const on = a && a.kind === 'charge';
    el.charge.classList.toggle('show', !!on);
    if (!on) return;
    const C = TUNING.combat.charge;
    el.chargeFill.style.width = `${Math.min(100, (a.t / C.full) * 100)}%`;
    el.charge.classList.toggle('ready', a.t >= C.min);
    el.charge.classList.toggle('full', a.t >= C.full);
    v.set(pos.x, pos.y + 2.15, pos.z).project(camera);
    if (v.z > 1) return;
    const x = (v.x * 0.5 + 0.5) * innerWidth - 40;
    const y = (-v.y * 0.5 + 0.5) * innerHeight - 30;
    el.charge.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  // ---------- contextual prompts ----------
  let hints = []; // set from outside: things you can do right here (pick up the staff...)
  let promptKey = '';
  function setPrompts(list) {
    const key = list.join('|');
    if (key === promptKey) return;
    promptKey = key;
    el.prompts.innerHTML = list.map((s) => `<div>${s}</div>`).join('');
  }
  function updatePrompts() {
    const p = player;
    const k = (key, text) => `<kbd${key.length > 1 ? ' class="wide"' : ''}>${key}</kbd>${text}`;
    if (p.state === 'climb') setPrompts([k('Space', 'Leap up'), k('X', 'Let go')]);
    else if (p.state === 'glide') setPrompts([k('Space', 'Close glider')]);
    else if (p.state === 'air' && p.pos.y - groundHeight(p.pos.x, p.pos.z) > TUNING.glideMinHeight + 0.6 && !p.winded) setPrompts([k('Space', 'Open glider')]);
    else if (p.state === 'swim') setPrompts([k('Shift', 'Swim faster')]);
    else if (p.act && p.act.kind === 'aim') setPrompts([k('R', 'Let go to throw')]);
    else if (p.act && p.act.kind === 'charge') setPrompts([k('Right-click', p.act.t >= TUNING.combat.charge.min ? 'Let go: light burst!' : 'Keep holding…')]);
    else if (p.state === 'ground') setPrompts(hints.map(([key, text]) => k(key, text)));
    else setPrompts([]);
  }

  // ---------- banner + toasts ----------
  let bannerT = 0;
  function banner(big, small, secs = 3.5) {
    el.bannerBig.textContent = big;
    el.bannerSmall.textContent = small || '';
    el.banner.classList.add('show');
    bannerT = secs;
  }
  function toast(msg) {
    const d = document.createElement('div');
    d.textContent = msg;
    el.toasts.appendChild(d);
    while (el.toasts.children.length > 3) el.toasts.firstChild.remove();
    setTimeout(() => {
      d.style.transition = 'opacity 0.5s';
      d.style.opacity = '0';
      setTimeout(() => d.remove(), 500);
    }, 3600);
  }
  function hurt() {
    el.health.classList.remove('hurt');
    void el.health.offsetWidth; // restart the shake
    el.health.classList.add('hurt');
  }
  function fade(on) {
    el.fade.classList.toggle('on', on);
  }

  let lastShards = -1;
  let lastHealth = -1;
  let lastMax = -1;
  let sneaking = false;
  return {
    banner,
    toast,
    hurt,
    fade,
    // [[key, text], ...]: what you can do right here (shown while standing on the ground)
    hint(list) {
      hints = list;
    },
    update(dt, pos = player.pos) {
      updateCompass();
      updateStamina(dt, pos);
      updateCharge(pos);
      updatePrompts();
      const hp = Math.round(player.health);
      if (hp !== lastHealth || player.healthMax !== lastMax) {
        el.healthFill.style.width = `${Math.max(0, (hp / player.healthMax) * 100)}%`;
        // (a longer bar once you've grown your health)
        if (player.healthMax !== lastMax) el.health.style.width = `${Math.round(190 * (player.healthMax / TUNING.health.max))}px`;
        lastHealth = hp;
        lastMax = player.healthMax;
      }
      if (player.sneak !== sneaking) {
        sneaking = player.sneak;
        el.sneak.classList.toggle('show', sneaking);
      }
      const n = shardCount ? shardCount() : 0;
      if (n !== lastShards) {
        el.shardCount.textContent = String(n);
        if (lastShards >= 0) {
          el.shards.classList.remove('pop');
          void el.shards.offsetWidth;
          el.shards.classList.add('pop');
        }
        lastShards = n;
      }
      if (bannerT > 0) {
        bannerT -= dt;
        if (bannerT <= 0) el.banner.classList.remove('show');
      }
    },
  };
}
