// =============================================================
//  TURBO DRIFT — main game file
// =============================================================
//  States: loading → menu → drive (⇄ paused)
//  Physics runs at a fixed 120 steps a second (core/sim.js); the
//  picture is drawn as often as the screen refreshes, blending
//  between the last two steps so it always looks smooth.
// =============================================================

import {
  WebGLRenderer, PerspectiveCamera, Scene, Fog, HemisphereLight, DirectionalLight, PointLight, Color, ACESFilmicToneMapping, Vector2,
} from 'three';
import { createFx } from './render/fx.js';
import { createAudio } from './audio.js';
import { TRACK, heightAt } from './core/track.js';
import { createSim, stepSim, resetCar, restart, STEP } from './core/sim.js';
import { HANDLING } from './core/car.js';
import { createWorld } from './render/world.js';
import { createReflection } from './render/reflect.js';
import { createCarView, PAINTS } from './render/car.js';
import { createChaseCam } from './camera.js';
import { createInput } from './input.js';
import { createHud } from './hud.js';
import { createCityEnv } from './render/env.js';
import { createDrift, stepDrift, resetDrift, bank, bankProgress } from './core/drift.js';
import { MODES, MODE_LIST } from './core/modes.js';
import { wallGap } from './core/collide.js';
import { fmtPts, fmtTime } from './hud.js';

const $ = (id) => document.getElementById(id);
const TEST = new URLSearchParams(location.search).has('test');

// ---------- saved settings (never crash if storage is blocked) ----------
const store = {
  get(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem('turbo-drift:' + key));
      return v ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    if (TEST) return;
    try {
      localStorage.setItem('turbo-drift:' + key, JSON.stringify(value));
    } catch {
      /* private mode — fine */
    }
  },
};
const settings = {
  quality: store.get('quality', matchMedia('(pointer: coarse)').matches ? 'low' : 'medium'),
  handling: store.get('handling', 'arcade'),
  sound: store.get('sound', true),
  paint: store.get('paint', PAINTS[0].hex),
};

// ---------- renderer / scene ----------
const canvas = $('game');
const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new Scene();
scene.fog = new Fog('#241a3e', 80, 700);
const camera = new PerspectiveCamera(62, 1, 0.15, 2200);
let composer = null;
let fx = null;
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  composer?.setSize(innerWidth, innerHeight);
  fx?.setScale(innerHeight * renderer.getPixelRatio());
}
addEventListener('resize', resize);

const QUALITY = {
  // drops = rain streaks, beams = lamp light cones, mirror = wet-road reflection resolution (0 = off)
  low: { ratio: Math.min(devicePixelRatio, 1) * 0.75, far: 420, drops: 2000, beams: false, mirror: 0 },
  medium: { ratio: Math.min(devicePixelRatio, 1.25), far: 650, drops: 5000, beams: true, mirror: 0 },
  high: { ratio: Math.min(devicePixelRatio, 1.5), far: 850, drops: 9000, beams: true, mirror: 0.5 },
};
let bloomLoading = false;
let world = null;
let refl = null;
let lensPass = null;
async function applyQuality() {
  const q = QUALITY[settings.quality] || QUALITY.medium;
  renderer.setPixelRatio(q.ratio);
  resize();
  world.setFar(q.far);
  world.setEffects({ drops: q.drops, beams: q.beams });
  refl.setOn(q.mirror > 0, q.mirror);
  // the car + particles use three's fog: keep it matched to the city's
  scene.fog.near = world.fogNear;
  scene.fog.far = world.fogFar;
  // High: neon glow (bloom), loaded only when picked
  if (settings.quality === 'high' && !composer && !bloomLoading) {
    bloomLoading = true;
    const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }, { ShaderPass }, { LensShader }] = await Promise.all([
      import('three/addons/postprocessing/EffectComposer.js'),
      import('three/addons/postprocessing/RenderPass.js'),
      import('three/addons/postprocessing/UnrealBloomPass.js'),
      import('three/addons/postprocessing/OutputPass.js'),
      import('three/addons/postprocessing/ShaderPass.js'),
      import('./render/post.js'),
    ]);
    bloomLoading = false;
    if (settings.quality !== 'high') return;
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new Vector2(innerWidth / 2, innerHeight / 2), 0.6, 0.5, 0.82));
    lensPass = new ShaderPass(LensShader);
    composer.addPass(lensPass);
    composer.addPass(new OutputPass());
    composer.setPixelRatio(q.ratio);
    composer.setSize(innerWidth, innerHeight);
  } else if (settings.quality !== 'high' && composer) {
    composer.dispose();
    composer = null;
    lensPass = null;
  }
}
const env = createCityEnv(renderer);
const hemi = new HemisphereLight('#bdbbe6', '#1a1030', 1.1);
scene.add(hemi);
const moon = new DirectionalLight('#d8dcff', 1.6);
moon.position.set(-0.4, 1, -0.6);
scene.add(moon);

// ---------- game objects ----------
const sim = createSim(TRACK, { handling: settings.handling });
const car = sim.car;
world = createWorld(scene, TRACK, sim.props);
refl = createReflection(renderer, world.U);
refl.skip(world.rain.mesh, world.beams.mesh);
applyQuality();
const carView = createCarView(env, { U: world.U, paint: settings.paint });
scene.add(carView.root);
refl.skip(...carView.beams);
// the car is lit by the 2 nearest street lamps (2 pooled lights, always in the scene → no shader rebuilds)
const lampLights = [0, 1].map(() => {
  const L = new PointLight('#ffffff', 0, 0, 2);
  scene.add(L);
  return L;
});
const skyBase = new Color('#bdbbe6');
const tint = new Color();
const cam = createChaseCam(camera, TRACK);
fx = createFx(scene, settings.quality);
if (TEST) window.__fx = fx;
fx.setScale(innerHeight * renderer.getPixelRatio());
const audio = createAudio();
audio.setOn(settings.sound);
world.storm.thunder = (delay) => audio.thunder(delay);
const hud = createHud();
const input = createInput({ onPause: togglePause, onReset: manualReset, onMute: toggleSound });

const game = { state: 'loading', paused: false, acc: 0, mode: MODES[store.get('mode', 'free')] ? store.get('mode', 'free') : 'free', count: 0, timeLeft: 0, flash: 0, flashKind: '' };
const D = createDrift();
const bests = store.get('bests', {}); // { free: n, score: n }
const prev = { x: car.x, z: car.z, h: car.h };
const pose = { x: car.x, z: car.z, h: car.h };
let testInput = null;
const frameHit = { scrape: 0, impact: 0, x: 0, z: 0, nx: 0, nz: 0 };

// ---------- menus ----------
const screens = ['menu', 'pause', 'results'];
function show(id) {
  for (const s of screens) $(s).hidden = s !== id;
  $('hud').hidden = id !== null && id !== 'pause' ? true : game.state !== 'drive';
  updateTouch();
}
function updateTouch() {
  document.body.classList.toggle('touch-mode', input.isTouch);
  $('touch').hidden = !(input.isTouch && game.state === 'drive' && !game.paused);
}
input.onModeChange = updateTouch;

function seg(id, options, current, onPick) {
  const box = $(id);
  box.innerHTML = '';
  for (const o of options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = o.label;
    b.disabled = !!o.disabled;
    if (o.title) b.title = o.title;
    b.classList.toggle('on', o.id === current());
    b.addEventListener('click', () => {
      onPick(o.id);
      for (const c of box.children) c.classList.toggle('on', c === b);
    });
    box.appendChild(b);
  }
}
seg('quality-seg', [{ id: 'low', label: 'Low' }, { id: 'medium', label: 'Medium' }, { id: 'high', label: 'High' }], () => settings.quality, (q) => {
  settings.quality = q;
  store.set('quality', q);
  applyQuality();
});
seg('handling-seg', [{ id: 'arcade', label: 'Arcade' }, { id: 'sim', label: 'Sim (soon)', disabled: true, title: 'Coming in a later update' }], () => settings.handling, (h) => {
  if (!HANDLING[h]) return;
  settings.handling = h;
  store.set('handling', h);
  car.handling = h;
  car.H = HANDLING[h];
});

function renderModes() {
  const box = $('modes');
  box.innerHTML = '';
  for (const m of MODE_LIST) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mode' + (m.id === game.mode ? ' on' : '');
    b.innerHTML = `<b>${m.icon} ${m.name}</b><small>${m.blurb}</small>`;
    b.addEventListener('click', () => {
      game.mode = m.id;
      store.set('mode', m.id);
      renderModes();
    });
    box.appendChild(b);
  }
  const m = MODES[game.mode];
  const best = bests[m.id];
  $('bests').innerHTML = `<div><small>${m.bestLabel}</small><strong>${best ? fmtPts(best) : '—'}</strong></div>`;
}
renderModes();

$('drive-btn').addEventListener('click', () => {
  audio.start();
  startDrive();
});
addEventListener('pointerdown', () => audio.start(), { once: true });
addEventListener('keydown', () => audio.start(), { once: true });
$('resume-btn').addEventListener('click', () => togglePause());
$('reset-btn').addEventListener('click', () => {
  manualReset();
  togglePause();
});
$('menu-btn').addEventListener('click', () => toMenu());
$('again-btn').addEventListener('click', () => startDrive());
$('results-menu-btn').addEventListener('click', () => toMenu());
$('pause-btn').addEventListener('click', () => togglePause());
$('sound-btn').addEventListener('click', () => toggleSound());
function soundLabel() {
  $('sound-btn').textContent = settings.sound ? '🔊 Sound: on' : '🔇 Sound: off';
}
soundLabel();

let toastT = 0;
function toast(text, secs = 2) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), secs * 1000);
}

function startDrive() {
  const m = MODES[game.mode];
  restart(sim);
  resetDrift(D);
  fx.clear();
  syncPose();
  cam.snap();
  input.reset();
  game.state = 'drive';
  game.paused = false;
  game.acc = 0;
  game.count = m.count ? 3.4 : 0;
  game.timeLeft = m.time;
  game.flash = 0;
  hud.el.mode.textContent = m.name.toUpperCase();
  hud.el.timer.hidden = !m.time;
  hud.el.totalChip.hidden = false;
  show(null);
  $('hud').hidden = false;
  updateTouch();
}
function toMenu() {
  game.state = 'menu';
  game.paused = false;
  renderModes();
  show('menu');
}
function finish() {
  bank(D);
  handleDrift();
  game.state = 'results';
  const m = MODES[game.mode];
  const score = D[m.best];
  const isNew = score > (bests[m.id] || 0);
  if (isNew) {
    bests[m.id] = score;
    store.set('bests', bests);
  }
  const best = (k) => (k === m.best && isNew ? '<em class="new">NEW BEST!</em>' : '');
  $('r-stats').innerHTML = `
    <div><small>Score</small><strong>${fmtPts(D.total)}</strong>${best('total')}</div>
    <div><small>Best drift</small><strong>${fmtPts(D.best)}</strong>${best('best')}</div>
    <div><small>Longest slide</small><strong>${D.longest.toFixed(1)} s</strong></div>
    <div><small>Top combo</small><strong>×${D.maxMult}</strong></div>`;
  show('results');
}
function togglePause() {
  if (game.state !== 'drive') return;
  game.paused = !game.paused;
  input.reset();
  show(game.paused ? 'pause' : null);
  $('hud').hidden = false;
  updateTouch();
}
function manualReset() {
  if (game.state !== 'drive' || game.count > 0) return;
  if (D.chain > 0) {
    D.events.push({ type: 'fail', why: 'RESET', pts: D.chain });
    D.chain = 0;
    D.mult = 1;
    D.on = false;
    handleDrift();
  }
  resetCar(sim);
  syncPose();
  cam.snap();
  toast('Back on the road');
}
function toggleSound() {
  settings.sound = !settings.sound;
  store.set('sound', settings.sound);
  audio.setOn(settings.sound);
  soundLabel();
}
function syncPose() {
  prev.x = pose.x = car.x;
  prev.z = pose.z = car.z;
  prev.h = pose.h = car.h;
}

// ---------- the loop ----------
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function step(dt) {
  const inp = testInput || input.read(dt);
  prev.x = car.x;
  prev.z = car.z;
  prev.h = car.h;
  stepSim(sim, inp, STEP);
  // keep the biggest wall contact since the last frame (sparks / scrape sound)
  const ct = sim.contact;
  if (ct.impact > frameHit.impact || ct.scrape > frameHit.scrape) Object.assign(frameHit, ct);
  for (const e of sim.events) {
    if (e.type === 'impact') {
      audio.sfx.impact(e.speed);
      cam.bump(Math.min(0.4, e.speed * 0.015));
    } else if (e.type === 'cone' || e.type === 'prop') audio.sfx.cone();
  }
  sim.events.length = 0;
  stepDrift(D, car, STEP, car.drifting ? wallGap(car, TRACK) : 9);
  handleDrift();
  if (game.timeLeft > 0) {
    game.timeLeft -= STEP;
    if (game.timeLeft <= 0) {
      game.timeLeft = 0;
      finish();
    }
  }
}

// drift events → pop-ups (sound comes later)
function handleDrift() {
  for (const e of D.events) {
    if (e.type === 'bank') {
      hud.popup(`+${fmtPts(e.pts)}`, '#22e5ff');
      audio.sfx.bank(e.pts);
      game.flash = 1.3;
      game.flashKind = 'banked';
      game.flashPts = e.pts;
      if (game.mode === 'free' && e.pts > (bests.free || 0)) {
        bests.free = e.pts;
        store.set('bests', bests);
        hud.popup('NEW BEST DRIFT!', '#ffd23f');
      }
    } else if (e.type === 'fail') {
      hud.popup(e.why, '#ff5a6e');
      audio.sfx.fail();
      game.flash = 1.3;
      game.flashKind = 'failed';
      game.flashPts = e.pts;
    } else if (e.type === 'link') {
      hud.popup(`COMBO ×${e.mult}`, '#ffd23f');
      audio.sfx.link(e.mult);
    } else if (e.type === 'transition') {
      hud.popup('TRANSITION!', '#a35bff');
      audio.sfx.transition();
    } else if (e.type === 'close') {
      hud.popup('CLOSE!', '#3dff9a');
      audio.sfx.close();
    }
    else if (e.type === 'long') hud.popup('LONG DRIFT!', '#ff8a2b');
  }
  D.events.length = 0;
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!TEST || !game.testPaused) tick(dt);
  draw(TEST && game.testPaused ? 0 : dt); // frozen frames for test screenshots
  requestAnimationFrame(frame);
}
function tick(dt) {
  if (game.state === 'drive' && !game.paused && game.count > 0) {
    game.count -= dt;
    return;
  }
  if (game.state === 'drive' && !game.paused) {
    game.acc += dt;
    let n = 0;
    while (game.acc >= STEP && n < 24) {
      step(STEP);
      game.acc -= STEP;
      n++;
    }
    if (n >= 24) game.acc = 0;
  }
}
const carLight = [0, 0, 0];
function draw(dt) {
  const a = game.state === 'drive' ? Math.min(1, game.acc / STEP) : 1;
  pose.x = prev.x + (car.x - prev.x) * a;
  pose.z = prev.z + (car.z - prev.z) * a;
  pose.h = prev.h + wrap(car.h - prev.h) * a;
  carView.update(car, pose, dt);
  const driving = game.state === 'drive' && !game.paused;
  fx.update(car, pose, driving ? dt : 0, frameHit);
  if (driving) audio.update(car, dt, frameHit.scrape);
  else audio.quiet();
  frameHit.scrape = frameHit.impact = 0;
  if (game.state === 'menu' || game.state === 'loading') {
    // slow orbit round the car on the menu
    const t = performance.now() / 1000;
    camera.position.set(pose.x + Math.sin(t * 0.15) * 9, 3.2, pose.z + Math.cos(t * 0.15) * 9);
    camera.lookAt(pose.x, 0.8, pose.z);
  } else cam.update(car, pose, dt);
  if (TEST && game.view) {
    // test hook: look at the car from any angle
    const [yaw, dist, hgt] = game.view;
    const a = pose.h + yaw;
    camera.position.set(pose.x + Math.sin(a) * dist, hgt, pose.z + Math.cos(a) * dist);
    camera.lookAt(pose.x, 0.6, pose.z);
  }
  carView.root.position.y = heightAt(TRACK, pose.x, pose.z);
  camera.userData.pxScale = innerHeight * renderer.getPixelRatio() * 0.5 / Math.tan((camera.fov * Math.PI) / 360);
  world.update(game.paused ? 0 : dt, camera, car, pose);
  // the car is lit by the street around it (the city's baked light map)
  world.lightAt(pose.x, pose.z, carLight);
  const lsum = carLight[0] + carLight[1] + carLight[2];
  hemi.intensity = 0.45 + Math.min(1.4, lsum * 0.3) + world.U.uFlash.value * 2;
  // take on the colour of the street light around (neon shops tint the car)
  if (lsum > 0.02) hemi.color.copy(skyBase).lerp(tint.setRGB(carLight[0], carLight[1], carLight[2]).multiplyScalar(1 / Math.max(carLight[0], carLight[1], carLight[2])), 0.55);
  const near = world.beams.near(pose.x, pose.z, 2);
  for (let i = 0; i < 2; i++) {
    const L = lampLights[i];
    const l = near[i];
    if (l && l.d < 30) {
      L.position.set(l.x, l.y, l.z);
      L.color.set(l.color);
      L.intensity = (l.lantern ? 18 : 80) * (1 - Math.min(1, l.d / 30) ** 2);
    } else L.intensity = 0;
  }
  moon.intensity = 0.8 + world.U.uFlash.value * 6;
  fx.setLight(carLight, world.U.uWet.value);
  if (game.state === 'drive') drawHud(dt);
  refl.render(scene, camera);
  if (lensPass) lensPass.uniforms.uTime.value = world.U.uTime.value;
  if (composer) composer.render();
  else renderer.render(scene, camera);
}

function drawHud(dt) {
  hud.dash(car);
  const el = hud.el;
  // countdown
  const cd = $('countdown');
  const n = Math.ceil(game.count - 0.4);
  const txt = game.count > 0.4 ? String(n) : game.count > -0.6 && MODES[game.mode].count ? 'GO!' : '';
  if (game.count > -0.6 && game.count <= 0) game.count -= dt; // let "GO!" fade
  if (cd.textContent !== txt) {
    if (txt) audio.sfx.count(txt === 'GO!');
    cd.textContent = txt;
  }
  // timer + total
  if (game.timeLeft > 0 || MODES[game.mode].time) {
    const t = fmtTime(Math.ceil(game.timeLeft));
    if (el.timer.textContent !== t) el.timer.textContent = t;
    el.timer.classList.toggle('low', game.timeLeft < 10);
  }
  el.total.textContent = fmtPts(D.total);
  // live drift box
  game.flash = Math.max(0, game.flash - dt);
  const live = D.chain > 0;
  el.drift.hidden = !live && game.flash <= 0;
  if (live) {
    el.drift.className = 'drift';
    el.driftPts.textContent = fmtPts(D.chain);
    el.driftMult.textContent = `×${D.mult}`;
    el.driftAngle.textContent = `${Math.round(D.angle)}°`;
    el.driftBar.style.width = `${(bankProgress(D) * 100).toFixed(0)}%`;
  } else if (game.flash > 0) {
    el.drift.className = 'drift ' + game.flashKind;
    el.driftPts.textContent = fmtPts(game.flashPts);
    el.driftBar.style.width = game.flashKind === 'banked' ? '100%' : '0%';
  }
}

// ---------- go ----------
syncPose();
requestAnimationFrame((t) => {
  last = t;
  draw(0);
  $('loading').hidden = true;
  game.state = 'menu';
  show('menu');
  requestAnimationFrame(frame);
});

// ---------- test hooks (?test=1) ----------
if (TEST) {
  window.__td = {
    world,
    get sim() {
      return sim;
    },
    get car() {
      return car;
    },
    game,
    start: () => startDrive(),
    tp(x, z, h = 0) {
      Object.assign(car, { x, z, h, vx: 0, vz: 0, w: 0 });
      syncPose();
      cam.snap();
    },
    input: (i) => (testInput = i ? { throttle: 0, brake: 0, steer: 0, handbrake: false, ...i } : null),
    pause: (on = true) => (game.testPaused = on),
    advance(sec) {
      const n = Math.round(sec / STEP);
      for (let i = 0; i < n; i++) step(STEP);
      game.acc = 0;
      draw(sec);
    },
    draw: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles }),
    view(yaw, dist = 6, h = 1.6) {
      game.view = yaw == null ? null : [yaw, dist, h];
    },
    paint(hex) {
      carView.setPaint(hex);
    },
    quality(q) {
      settings.quality = q;
      applyQuality();
    },
    ready: () => game.state !== 'loading',
    drift: D,
    mode: (m) => {
      game.mode = m;
      renderModes();
    },
    finish: () => finish(),
  };
}
