// =============================================================
//  HUD — crosshair, hit markers, health/armor/ammo, radar,
//  kill feed, medals, name tags, scoreboard
// =============================================================
//  Only writes to the page when something changes (cheap!).
// =============================================================

import { Vector3 } from 'three';
import { WEAPONS, currentId, GRENADE } from './weapons.js';
import { eyeHeight, STYLES } from './movement.js';

const $ = (id) => document.getElementById(id);
const WEAPON_ICON = { rifle: 'RIFLE', smg: 'SMG', shotgun: 'SCATTER', marksman: 'LONGSHOT', pistol: 'PISTOL', rail: 'RAIL', nova: 'NOVA', grenade: 'GRENADE', melee: 'MELEE' };
export const fmtClock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function createHud(map) {
  const el = {
    hud: $('hud'), crosshair: $('crosshair'), hit: $('hitmarker'), arrows: $('dmg-arrows'), scope: $('scope'),
    vignette: $('vignette'), protect: $('protect'), score: $('score'), clock: $('clock'), feed: $('killfeed'),
    center: $('center-msg'), toasts: $('toasts'), hpFill: $('hp-fill'), hpNum: $('hp-num'), armorFill: $('armor-fill'),
    armorNum: $('armor-num'), dash: $('dash'), dashFill: $('dash-fill'), weapon: $('weapon-name'), mag: $('mag'),
    reserve: $('reserve'), slots: $('slots'), nades: $('nades'), reloadHint: $('reload-hint'), radar: $('radar'),
    tags: $('tags'), fps: $('fps'), board: $('scoreboard'), death: $('death'), deathBy: $('death-by'), deathTimer: $('death-timer'),
  };
  const last = {};
  const set = (k, node, v, prop = 'textContent') => {
    if (last[k] !== v) {
      last[k] = v;
      node[prop] = v;
    }
  };

  // ---------- radar background (drawn once from the height grid) ----------
  const mapImg = document.createElement('canvas');
  mapImg.width = map.W;
  mapImg.height = map.D;
  {
    const c = mapImg.getContext('2d');
    const img = c.createImageData(map.W, map.D);
    for (let j = 0; j < map.D; j++)
      for (let i = 0; i < map.W; i++) {
        const h = map.cellHeight(i, j, i + 0.5, j + 0.5);
        const k = (j * map.W + i) * 4;
        let v = h > 30 ? 0 : 40 + Math.min(150, h * 22);
        img.data[k] = v * 0.55;
        img.data[k + 1] = v * 0.6;
        img.data[k + 2] = v;
        img.data[k + 3] = h > 30 ? 0 : 255;
      }
    c.putImageData(img, 0, 0);
  }
  const rc = el.radar.getContext('2d');
  let radarT = 0;

  // ---------- name tags ----------
  const tagEls = new Map();
  const v3 = new Vector3();

  function frame(sim, me, camera, dt, info) {
    const ars = me.arsenal;
    const id = currentId(ars);
    const w = WEAPONS[id];
    const ammo = ars.ammo[id];

    // vitals
    set('hp', el.hpNum, String(Math.ceil(me.hp)));
    set('hpW', el.hpFill.style, `${Math.max(0, me.hp)}%`, 'width');
    el.hpFill.parentElement.classList.toggle('low', me.hp < 35);
    set('ar', el.armorNum, String(Math.ceil(me.armor)));
    set('arW', el.armorFill.style, `${me.armor}%`, 'width');
    const S = STYLES[sim.style];
    if (S.dash) {
      el.dash.hidden = false;
      set('dashW', el.dashFill.style, `${(1 - me.m.dashCd / S.dashCooldown) * 100}%`, 'width');
    } else el.dash.hidden = true;

    // ammo
    set('wname', el.weapon, w.name);
    set('mag', el.mag, String(ammo.mag));
    set('res', el.reserve, ammo.reserve === Infinity ? '/ ∞' : `/ ${ammo.reserve}`);
    el.mag.parentElement.classList.toggle('low', ammo.mag <= Math.ceil(w.mag * 0.25));
    const slotsKey = ars.slots.join(',') + ars.current;
    if (last.slots !== slotsKey) {
      last.slots = slotsKey;
      el.slots.innerHTML = '';
      ars.slots.forEach((s, i) => {
        if (!s) return;
        const d = document.createElement('div');
        d.textContent = `${i + 1} ${WEAPON_ICON[s]}`;
        if (i === ars.current) d.className = 'on';
        el.slots.append(d);
      });
    }
    set('nades', el.nades, `💣 ${ars.grenades}/${GRENADE.max}  ·  G`);
    el.reloadHint.hidden = !(ammo.mag === 0 && ammo.reserve > 0 && ars.reloading <= 0);
    if (ars.reloading > 0) set('rh', el.reloadHint, 'Reloading…');
    else set('rh', el.reloadHint, 'R to reload');
    if (ars.reloading > 0) el.reloadHint.hidden = false;

    // crosshair: gap grows with spread
    const scoped = info.scoped && me.alive;
    el.scope.hidden = !scoped;
    el.crosshair.hidden = scoped || !me.alive;
    if (!scoped) {
      const spread = info.spread;
      const px = (Math.tan(spread) / Math.tan(((camera.fov / 2) * Math.PI) / 180)) * (innerHeight / 2);
      el.crosshair.style.setProperty('--gap', `${Math.round(Math.max(4, Math.min(60, px)))}px`);
      el.crosshair.classList.toggle('on-enemy', info.onEnemy);
    }
    el.protect.hidden = !(me.protect > 0 && me.alive);
    el.vignette.style.opacity = String(Math.max(info.hurt, me.alive ? Math.max(0, (35 - me.hp) / 50) : 0));

    // score + clock
    set('clock', el.clock, fmtClock(sim.clock));
    let scoreKey;
    if (sim.rules.teams) scoreKey = `T${sim.score.A}-${sim.score.B}`;
    else {
      const top = Math.max(...sim.actors.map((a) => a.stats.kills));
      scoreKey = `F${me.stats.kills}-${top}`;
    }
    if (last.score !== scoreKey) {
      last.score = scoreKey;
      if (sim.rules.teams) {
        el.score.innerHTML = `<span class="team a">${sim.score.A}</span><small>/ ${sim.rules.limit}</small><span class="team b">${sim.score.B}</span>`;
      } else {
        const top = [...sim.actors].sort((a, b) => b.stats.kills - a.stats.kills)[0];
        el.score.innerHTML = `<span class="ffa">YOU ${me.stats.kills} · LEADER ${top === me ? 'YOU' : top.name} ${top.stats.kills} · TO WIN ${sim.rules.limit}</span>`;
      }
    }

    // radar (10x a second is plenty)
    radarT -= dt;
    if (radarT <= 0) {
      radarT = 0.1;
      drawRadar(sim, me);
    }

    // name tags
    drawTags(sim, me, camera, info);

    if (info.fps != null) {
      el.fps.hidden = false;
      set('fps', el.fps, `${info.fps} FPS`);
    } else el.fps.hidden = true;
  }

  function drawRadar(sim, me) {
    const R = 88;
    const scale = R / 42; // radar shows ~42 m around you
    rc.clearRect(0, 0, 176, 176);
    rc.save();
    rc.beginPath();
    rc.arc(R, R, R - 2, 0, Math.PI * 2);
    rc.clip();
    rc.translate(R, R);
    rc.rotate(me.m.yaw);
    rc.imageSmoothingEnabled = false;
    rc.globalAlpha = 0.85;
    rc.drawImage(mapImg, -me.m.pos.x * scale, -me.m.pos.z * scale, map.W * scale, map.D * scale);
    rc.globalAlpha = 1;
    // power weapons
    for (const p of sim.pickups) {
      if (!p.active || (p.type !== 'rail' && p.type !== 'nova')) continue;
      rc.fillStyle = p.type === 'rail' ? '#22e5ff' : '#ff8a2b';
      rc.fillRect((p.x - me.m.pos.x) * scale - 3, (p.z - me.m.pos.z) * scale - 3, 6, 6);
    }
    // people: teammates always, enemies when they're shooting or you can see them
    for (const a of sim.actors) {
      if (a === me || !a.alive) continue;
      const friend = !sim.enemies(me, a);
      const loud = sim.time - a.lastShotTime < 1.6;
      if (!friend && !loud && !a._seenByMe) continue;
      rc.fillStyle = friend ? '#22e5ff' : '#ff3d71';
      rc.beginPath();
      rc.arc((a.m.pos.x - me.m.pos.x) * scale, (a.m.pos.z - me.m.pos.z) * scale, friend ? 4 : 4.5, 0, Math.PI * 2);
      rc.fill();
    }
    rc.restore();
    // you (always pointing up)
    rc.fillStyle = '#ffffff';
    rc.beginPath();
    rc.moveTo(R, R - 8);
    rc.lineTo(R + 5.5, R + 6);
    rc.lineTo(R - 5.5, R + 6);
    rc.closePath();
    rc.fill();
  }

  function drawTags(sim, me, camera, info) {
    const W2 = innerWidth / 2;
    const H2 = innerHeight / 2;
    for (const a of sim.actors) {
      if (a === me) continue;
      let t = tagEls.get(a.id);
      if (!t) {
        t = document.createElement('div');
        t.className = 'tag';
        t.innerHTML = `<span></span><i><b></b></i>`;
        el.tags.append(t);
        tagEls.set(a.id, t);
        t.firstChild.textContent = a.name;
        t.style.color = a.color;
      }
      const vis = info.visual.get(a.id);
      const friend = !sim.enemies(me, a);
      let show = a.alive && vis && (friend || a._seenByMe);
      if (show) {
        v3.set(vis.x, vis.y + eyeHeight(a.m) + 0.55, vis.z).project(camera);
        if (v3.z > 1 || Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1.1) show = false;
        else {
          t.style.transform = `translate(${(v3.x * W2 + W2).toFixed(1)}px, ${(-v3.y * H2 + H2).toFixed(1)}px) translate(-50%, -100%)`;
          const bar = t.lastChild.firstChild;
          bar.style.width = `${Math.max(0, a.hp)}%`;
          t.lastChild.style.display = friend ? 'block' : 'none';
        }
      }
      t.style.display = show ? 'block' : 'none';
    }
  }

  // ---------- one-off effects ----------
  function hitmarker(kind) {
    el.hit.className = `hitmarker ${kind}`;
    void el.hit.offsetWidth;
    el.hit.classList.add('show');
  }

  function damageFrom(angle) {
    const d = document.createElement('div');
    d.className = 'dmg-arrow';
    d.style.transform = `rotate(${angle}rad)`;
    el.arrows.append(d);
    setTimeout(() => d.remove(), 1000);
  }

  function feed(html, mine) {
    const d = document.createElement('div');
    d.innerHTML = html;
    if (mine) d.className = 'me';
    el.feed.prepend(d);
    while (el.feed.children.length > 6) el.feed.lastChild.remove();
    setTimeout(() => d.remove(), 6000);
  }

  function medal(text, big = false) {
    const d = document.createElement('div');
    d.textContent = text;
    if (big) d.className = 'big';
    el.center.append(d);
    while (el.center.children.length > 3) el.center.firstChild.remove();
    setTimeout(() => d.remove(), 1800);
  }

  function toast(text, color) {
    const d = document.createElement('div');
    d.textContent = text;
    d.style.color = color;
    el.toasts.append(d);
    setTimeout(() => d.remove(), 1600);
  }

  function death(show, by, timer) {
    el.death.hidden = !show;
    if (show) {
      set('dby', el.deathBy, by);
      set('dt', el.deathTimer, timer);
    }
  }

  function scoreboard(sim, me, show) {
    el.board.hidden = !show;
    if (!show) return;
    const rows = (list) =>
      list
        .sort((a, b) => b.stats.kills - a.stats.kills || a.stats.deaths - b.stats.deaths)
        .map(
          (a) =>
            `<tr class="${a === me ? 'me' : ''}"><td><span class="swatch" style="background:${a.color}"></span>${a.name}${a.isBot ? '' : ' (you)'}</td><td class="num">${a.stats.kills}</td><td class="num">${a.stats.deaths}</td><td class="num">${a.stats.shots ? Math.round((a.stats.hits / a.stats.shots) * 100) : 0}%</td><td class="num">${Math.round(a.stats.damage)}</td></tr>`,
        )
        .join('');
    const head = '<tr><th>Player</th><th class="num">K</th><th class="num">D</th><th class="num">ACC</th><th class="num">DMG</th></tr>';
    let html = `<h3>${sim.rules.label.toUpperCase()} · ${fmtClock(sim.clock)}</h3>`;
    if (sim.rules.teams) {
      for (const t of ['A', 'B']) {
        html += `<div style="color:${t === 'A' ? '#22e5ff' : '#ff3d71'};font-weight:900;margin-top:8px">${t === 'A' ? 'CYAN' : 'PINK'} · ${sim.score[t]}</div>`;
        html += `<table>${head}${rows(sim.actors.filter((a) => a.team === t))}</table>`;
      }
    } else html += `<table>${head}${rows([...sim.actors])}</table>`;
    el.board.innerHTML = html;
  }

  function show(on) {
    el.hud.hidden = !on;
  }

  function reset() {
    for (const k in last) delete last[k];
    el.feed.innerHTML = '';
    el.center.innerHTML = '';
    el.toasts.innerHTML = '';
    el.arrows.innerHTML = '';
    el.tags.innerHTML = '';
    tagEls.clear();
  }

  return { frame, hitmarker, damageFrom, feed, medal, toast, death, scoreboard, show, reset };
}
