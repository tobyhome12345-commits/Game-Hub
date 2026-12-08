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
    unbind: $('unbind'),
    unbindFill: $('unbind-fill'),
    boss: $('boss'),
    bossFill: $('boss-fill'),
    berries: $('berries'),
    berryCount: $('berry-count'),
    seeds: $('seeds'),
    seedCount: $('seed-count'),
    growl: $('growl'),
    growlArrow: $('growl-arrow'),
    growlText: $('growl-text'),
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

  // any other place to point at (the fox's den): hidden() says when it's not needed
  function addMark(x, z, icon, color, hidden) {
    const s = document.createElement('span');
    s.className = 'mark';
    s.innerHTML = `<i style="color:${color};font-style:normal">${icon}</i><small style="color:${color}"></small>`;
    el.strip.appendChild(s);
    const t = { s, small: s.querySelector('small'), x, z, id: 'extra', last: '' };
    marks.push({ s, bearing: () => Math.atan2(x - player.pos.x, -(z - player.pos.z)), target: t, hidden });
  }

  function updateCompass() {
    const view = -rig.yaw; // the bearing straight ahead
    for (const m of marks) {
      if (m.hidden && m.hidden()) {
        m.s.style.display = 'none';
        continue;
      }
      if (m.target && ((m.target.id === 'staff' && player.staff) || (m.target.id !== 'waystone' && m.target.id !== 'staff' && m.target.id !== 'extra' && taken?.(m.target.id)))) {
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
    else if (p.act && p.act.kind === 'channel') setPrompts([k('E', 'Keep holding…')]);
    else if (p.act && p.act.kind === 'charge') setPrompts([k('Right-click', p.act.t >= TUNING.combat.charge.min ? 'Let go: light burst!' : 'Keep holding…')]);
    else if (p.state === 'ground') setPrompts(hints.map(([key, text]) => k(key, text)));
    else setPrompts([]);
  }

  // ---------- the gloom: "?" / "!" over creatures that are onto you ----------
  //  On screen: a ring that fills as one notices you ("?"), then "!" when it
  //  knows where you are. Off screen (behind you): an arrow at the edge.
  const gm = [];
  const GM = 8;
  const CIRC = 2 * Math.PI * 15;
  for (let i = 0; i < GM; i++) {
    const d = document.createElement('div');
    d.className = 'gmark';
    d.innerHTML = `<svg viewBox="0 0 34 34"><circle class="bg" cx="17" cy="17" r="15"/><circle class="ring" cx="17" cy="17" r="15" stroke-dasharray="${CIRC.toFixed(2)}" stroke-dashoffset="${CIRC.toFixed(2)}"/></svg><span class="arrow"></span><b>?</b><div class="hp"><i></i></div>`;
    $('gmarks').appendChild(d);
    gm.push({ d, ring: d.querySelector('.ring'), b: d.querySelector('b'), hp: d.querySelector('.hp i'), arrow: d.querySelector('.arrow'), cls: '', glyph: '?', off: -1, w: -1 });
  }
  const shown = [];
  function updateGloom(G, alpha) {
    shown.length = 0;
    if (G) {
      for (const c of G.list) {
        if (c.dead || !c.camp.active) continue;
        const d = Math.hypot(c.x - player.pos.x, c.z - player.pos.z);
        const hurtLately = c.hp < c.K.hp && d < 30;
        if ((c.spot > 0.04 && d < 60) || hurtLately) shown.push({ c, d });
      }
      shown.sort((a, b) => a.d - b.d);
    }
    const W = innerWidth;
    const H = innerHeight;
    for (let i = 0; i < GM; i++) {
      const m = gm[i];
      const it = shown[i];
      if (!it) {
        if (m.cls !== '') {
          m.d.className = 'gmark';
          m.cls = '';
        }
        continue;
      }
      const c = it.c;
      const x = c.px + (c.x - c.px) * alpha;
      const z = c.pz + (c.z - c.pz) * alpha;
      v.set(x, c.y + (c.K.boss ? 2.9 : c.K.fly ? 1.0 : 1.4), z).project(camera);
      const behind = v.z > 1;
      const onScreen = !behind && Math.abs(v.x) < 0.94 && Math.abs(v.y) < 0.9;
      const alert = c.spot >= 1;
      const glyph = alert ? '!' : '?';
      const hurtBar = c.hp < c.K.hp;
      let cls = 'gmark show' + (alert ? ' alert' : '') + (hurtBar ? ' hurt' : '') + (c.spot <= 0.04 ? ' only-hp' : '');
      let px;
      let py;
      if (onScreen) {
        px = (v.x * 0.5 + 0.5) * W;
        py = (-v.y * 0.5 + 0.5) * H;
      } else if (c.spot >= 0.35) {
        // an arrow round the edge of the screen pointing its way
        let sx = behind ? -v.x : v.x;
        let sy = behind ? -v.y : v.y;
        if (behind && Math.abs(sx) < 0.05 && Math.abs(sy) < 0.05) sy = -1; // (right behind: point down)
        const ang = Math.atan2(sx, sy);
        px = W / 2 + Math.sin(ang) * (W / 2 - 46);
        py = H / 2 - Math.cos(ang) * (H / 2 - 46);
        cls += ' edge';
        m.arrow.style.transform = `rotate(${ang.toFixed(3)}rad)`;
        sx = sy = 0;
      } else {
        cls = 'gmark';
      }
      if (cls !== m.cls) {
        m.d.className = cls;
        m.cls = cls;
      }
      if (cls === 'gmark') continue;
      m.d.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
      if (glyph !== m.glyph) {
        m.b.textContent = glyph;
        m.glyph = glyph;
      }
      const off = Math.round(CIRC * (1 - Math.min(1, c.spot)) * 10) / 10;
      if (off !== m.off) {
        m.ring.style.strokeDashoffset = off;
        m.off = off;
      }
      const w = Math.round((Math.max(0, c.hp) / c.K.hp) * 100);
      if (w !== m.w) {
        m.hp.style.width = `${w}%`;
        m.w = w;
      }
    }
  }
  // the Warden's health (once it's awake and you're near)
  let bossOn = false;
  let bossW = -1;
  let bossOpen = false;
  function updateBoss(G) {
    const c = G && G.list.find((q) => q.K.boss && !q.dead && q.camp.active && q.state !== 'sleep');
    const on = !!c && Math.hypot(c.x - player.pos.x, c.z - player.pos.z) < c.camp.leash + 12;
    if (on !== bossOn) {
      el.boss.classList.toggle('show', on);
      bossOn = on;
    }
    if (!on) return;
    const w = Math.round((Math.max(0, c.hp) / c.K.hp) * 100);
    if (w !== bossW) {
      el.bossFill.style.width = `${w}%`;
      bossW = w;
    }
    const open = c.state === 'exposed';
    if (open !== bossOpen) {
      el.boss.classList.toggle('open', open);
      bossOpen = open;
    }
  }
  // the seal you're unbinding
  let unbindOn = false;
  let unbindW = -1;
  function updateUnbind(camp) {
    const on = !!camp && camp.unbind > 0 && !camp.broken;
    if (on !== unbindOn) {
      el.unbind.classList.toggle('show', on);
      unbindOn = on;
    }
    if (!on) return;
    const w = Math.round(camp.unbind * 100);
    if (w !== unbindW) {
      el.unbindFill.style.width = `${w}%`;
      unbindW = w;
    }
    el.unbind.classList.toggle('lost', !!camp.seen);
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
  let berryN = -1;
  let berryShow = false;
  let seedN = -1;
  let seedShow = false;
  let growlT = 0;
  let growlAt = null;
  return {
    banner,
    toast,
    hurt,
    fade,
    addMark,
    // Sun Seeds picked up
    seeds(n, show) {
      if (show !== seedShow) {
        seedShow = show;
        el.seeds.classList.toggle('show', show);
      }
      if (n === seedN) return;
      el.seedCount.textContent = String(n);
      if (n > seedN && seedN >= 0) {
        el.seeds.classList.remove('pop');
        void el.seeds.offsetWidth;
        el.seeds.classList.add('pop');
      }
      seedN = n;
    },
    // the fox growls: a warning with an arrow toward the danger for a few seconds
    growl(text, x, z, secs = 3.5) {
      el.growlText.textContent = text;
      growlAt = { x, z };
      growlT = secs;
      el.growl.classList.remove('show');
      void el.growl.offsetWidth;
      el.growl.classList.add('show');
    },
    // the berries you carry (for the fox)
    berries(n, show) {
      if (show !== berryShow) {
        berryShow = show;
        el.berries.classList.toggle('show', show);
      }
      if (n === berryN) return;
      el.berryCount.textContent = String(n);
      if (n > berryN && berryN >= 0) {
        el.berries.classList.remove('pop');
        void el.berries.offsetWidth;
        el.berries.classList.add('pop');
      }
      berryN = n;
    },
    // [[key, text], ...]: what you can do right here (shown while standing on the ground)
    hint(list) {
      hints = list;
    },
    // the creatures' "?" / "!" marks + the seal being unbound
    gloom(G, alpha, camp) {
      updateGloom(G, alpha);
      updateUnbind(camp);
      updateBoss(G);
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
      if (growlT > 0) {
        growlT -= dt;
        // the arrow: straight up = straight ahead of the camera
        const rel = wrap(Math.atan2(growlAt.x - player.pos.x, -(growlAt.z - player.pos.z)) + rig.yaw);
        el.growlArrow.style.transform = `rotate(${rel}rad)`;
        if (growlT <= 0) el.growl.classList.remove('show');
      }
    },
  };
}
