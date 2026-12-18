// =============================================================
//  TURBO DRIFT — main game file
// =============================================================
//  States: loading → menu → drive (⇄ paused)
//  Physics runs at a fixed 120 steps a second (core/sim.js); the
//  picture is drawn as often as the screen refreshes, blending
//  between the last two steps so it always looks smooth.
// =============================================================

import {
  WebGLRenderer, PerspectiveCamera, Scene, Fog, HemisphereLight, DirectionalLight, ACESFilmicToneMapping,
} from 'three';
import { TRACK } from './core/track.js';
import { createSim, stepSim, resetCar, restart, STEP } from './core/sim.js';
import { HANDLING } from './core/car.js';
import { buildCity } from './render/city.js';
import { createCarView } from './render/car.js';
import { createChaseCam } from './camera.js';
import { createInput } from './input.js';
import { createHud } from './hud.js';
import { createNeonEnv } from '../../neon-strike/js/render/materials.js';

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
};

// ---------- renderer / scene ----------
const canvas = $('game');
const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new Scene();
scene.fog = new Fog('#1d1038', 160, 760);
const camera = new PerspectiveCamera(62, 1, 0.15, 1400);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

const QUALITY = {
  low: { ratio: Math.min(devicePixelRatio, 1) * 0.75 },
  medium: { ratio: Math.min(devicePixelRatio, 1.25) },
  high: { ratio: Math.min(devicePixelRatio, 1.5) },
};
function applyQuality() {
  const q = QUALITY[settings.quality] || QUALITY.medium;
  renderer.setPixelRatio(q.ratio);
  resize();
}
applyQuality();

const env = createNeonEnv(renderer);
scene.add(new HemisphereLight('#9a8cff', '#1a1030', 1.1));
const moon = new DirectionalLight('#d8dcff', 1.6);
moon.position.set(-0.4, 1, -0.6);
scene.add(moon);

const city = buildCity(TRACK);
scene.add(city.group, city.sky);

// ---------- game objects ----------
const sim = createSim(TRACK, { handling: settings.handling });
const car = sim.car;
const carView = createCarView(env);
scene.add(carView.root);
const cam = createChaseCam(camera, TRACK);
const hud = createHud();
const input = createInput({ onPause: togglePause, onReset: manualReset, onMute: toggleSound });

const game = { state: 'loading', paused: false, acc: 0, mode: 'free' };
const prev = { x: car.x, z: car.z, h: car.h };
const pose = { x: car.x, z: car.z, h: car.h };
let testInput = null;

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
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'mode on';
  b.innerHTML = '<b>🌃 Free Roam</b><small>Cruise and drift anywhere, no timer.</small>';
  box.appendChild(b);
}
renderModes();

$('drive-btn').addEventListener('click', () => startDrive());
$('resume-btn').addEventListener('click', () => togglePause());
$('reset-btn').addEventListener('click', () => {
  manualReset();
  togglePause();
});
$('menu-btn').addEventListener('click', () => toMenu());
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
  restart(sim);
  syncPose();
  cam.snap();
  input.reset();
  game.state = 'drive';
  game.paused = false;
  game.acc = 0;
  show(null);
  $('hud').hidden = false;
  updateTouch();
}
function toMenu() {
  game.state = 'menu';
  game.paused = false;
  show('menu');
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
  if (game.state !== 'drive') return;
  resetCar(sim);
  syncPose();
  cam.snap();
  toast('Back on the road');
}
function toggleSound() {
  settings.sound = !settings.sound;
  store.set('sound', settings.sound);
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
  sim.events.length = 0;
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!TEST || !game.testPaused) tick(dt);
  draw(dt);
  requestAnimationFrame(frame);
}
function tick(dt) {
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
function draw(dt) {
  const a = game.state === 'drive' ? Math.min(1, game.acc / STEP) : 1;
  pose.x = prev.x + (car.x - prev.x) * a;
  pose.z = prev.z + (car.z - prev.z) * a;
  pose.h = prev.h + wrap(car.h - prev.h) * a;
  carView.update(car, pose, dt);
  city.updateCones(sim.cones);
  if (game.state === 'menu' || game.state === 'loading') {
    // slow orbit round the car on the menu
    const t = performance.now() / 1000;
    camera.position.set(pose.x + Math.sin(t * 0.15) * 9, 3.2, pose.z + Math.cos(t * 0.15) * 9);
    camera.lookAt(pose.x, 0.8, pose.z);
  } else cam.update(car, pose, dt);
  city.sky.position.copy(camera.position);
  if (game.state === 'drive') hud.dash(car);
  renderer.render(scene, camera);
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
    quality(q) {
      settings.quality = q;
      applyQuality();
    },
    ready: () => game.state !== 'loading',
  };
}
