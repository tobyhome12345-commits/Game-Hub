// =============================================================
//  PARKOUR PEAK — main game file
// =============================================================
//  States: loading → menu → play (⇄ paused) → done (summit)
//  Physics runs at a fixed 60 steps a second (core/player.js);
//  the picture is drawn as often as the screen refreshes, blending
//  between the last two steps so it always looks smooth.
//
//  Levels (core/levels.js): 0 = the tutorial (stages + checkpoints),
//  1 = The Spire (a tower: one long climb, a real fall = back to the
//  bottom). Each level keeps its own save (best time, best height…).
//
//  A "climb" starts at the bottom with the timer running (best time
//  saved at the summit). "Practise a stage" (tutorial only) drops you
//  at any checkpoint you've already reached (timer in yellow, no best).
// =============================================================

import { WebGLRenderer, PerspectiveCamera, Scene, Fog, PCFSoftShadowMap, SRGBColorSpace } from 'three';
import { LEVELS, getLevel } from './core/levels.js';
import { createPlayer, stepPlayer, respawn, placePlayer, TUNING } from './core/player.js';
import { createWorld } from './render/world.js';
import { createRunner } from './render/runner.js';
import { createCamera } from './camera.js';
import { createInput } from './input.js';
import { createHud, fmtTime } from './hud.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const TEST = new URLSearchParams(location.search).has('test');
let C = null; // the level being played (a course object)
const DT = TUNING.dt;

// ---------- save (never crash if storage is blocked) ----------
const SAVE_KEY = 'parkour-peak:save';
const save = (() => {
  let s = {};
  try {
    s = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {};
  } catch {
    /* blocked or broken — start fresh */
  }
  s = { level: 'tutorial', sound: true, levels: {}, ...s };
  // older saves had one course: that's the tutorial now
  if (s.best !== undefined || s.reached !== undefined) {
    s.levels.tutorial = { best: s.best ?? null, reached: s.reached || 0, cp: s.cp || 0 };
    delete s.best;
    delete s.reached;
    delete s.cp;
  }
  return s;
})();
// this level's save slot
const lv = (id = C.id) => (save.levels[id] ||= { best: null, reached: 0, cp: 0, bestH: 0 });
function writeSave() {
  if (TEST) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    /* private mode — fine */
  }
}

// ---------- renderer / scene ----------
const canvas = $('game');
const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
const scene = new Scene();
scene.fog = new Fog('#f0a0a8', 90, 420);
const camera = new PerspectiveCamera(66, 1, 0.1, 2000);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const world = createWorld(scene);
const runner = createRunner();
scene.add(runner.root);
const cam = createCamera(camera, null);
const hud = createHud();
const audio = createAudio();
audio.setOn(save.sound);

// ---------- game state ----------
const p = createPlayer();
const prev = { x: 0, y: 0, z: 0 };
const G = {
  mode: 'menu', // menu | play | paused | done
  practice: false,
  time: 0,
  started: false,
  falls: 0,
  maxH: 0,
  acc: 0,
  clock: 0,
  stepAcc: 0,
  frozen: false, // test: pause the simulation
  forced: null, // test: forced input
};

const input = createInput({
  canvas,
  onPause: () => (G.mode === 'play' ? pause() : G.mode === 'paused' ? resume() : null),
  onRespawn: () => {
    if (G.mode !== 'play') return;
    if (C.cyl) toast('No checkpoints in the Spire — keep climbing!');
    else backToCheckpoint();
  },
  onMute: () => toggleSound(),
});
input.onModeChange = (touch) => {
  document.body.classList.toggle('touch-mode', touch);
  $('touch').hidden = !(touch && G.mode === 'play');
  updateLockHint();
};
document.body.classList.toggle('touch-mode', input.isTouch);
input.onLockChange = (locked) => {
  updateLockHint();
  if (!locked && G.mode === 'play' && !input.isTouch && !TEST) pause();
};
function updateLockHint() {
  $('lock-hint').hidden = !(G.mode === 'play' && !input.isTouch && !document.pointerLockElement);
}

function show(id, on) {
  $(id).hidden = !on;
}
function setMode(m) {
  G.mode = m;
  show('menu', m === 'menu');
  show('pause', m === 'paused');
  show('results', m === 'done');
  show('hud', m === 'play' || m === 'paused' || m === 'done');
  $('touch').hidden = !(input.isTouch && m === 'play');
  input.enabled = m === 'play';
  if (m !== 'play' && document.pointerLockElement) document.exitPointerLock?.();
  updateLockHint();
}

// ---------- levels ----------
function setLevel(id) {
  C = getLevel(id);
  save.level = C.id;
  world.setCourse(C);
  cam.setCourse(C);
  hud.setCourse(C);
  hud.setBest(lv().best);
  hud.setBestHeight(lv().bestH);
  show('cp-btn', !C.cyl);
  G.finished = false;
  spawnAt(0);
}
const nextLevel = () => LEVELS[LEVELS.findIndex((l) => l.id === C.id) + 1];

// ---------- starting / respawning ----------
function spawnAt(i) {
  respawn(p, C, i);
  prev.x = p.x;
  prev.y = p.y;
  prev.z = p.z;
  cam.snap(p, C.checkpoints[i].yaw);
  world.setFlags(p.cp, p.cp + 1);
  hud.setStage(p.cp);
}
function startRun(fromCp = 0, practice = fromCp > 0) {
  G.practice = practice;
  G.time = 0;
  G.started = false;
  G.falls = 0;
  G.maxH = 0;
  G.acc = 0;
  G.finished = false;
  spawnAt(fromCp);
  hud.showBanner(fromCp);
  setMode('play');
  if (!input.isTouch && !TEST) canvas.requestPointerLock?.()?.catch?.(() => {});
}
function backToCheckpoint() {
  spawnAt(p.cp);
  G.falls++;
  audio.play('respawn');
}
function pause() {
  writeSave();
  setMode('paused');
}
function resume() {
  setMode('play');
  if (!input.isTouch && !TEST) canvas.requestPointerLock?.()?.catch?.(() => {});
}
function toggleSound() {
  save.sound = !save.sound;
  audio.setOn(save.sound);
  writeSave();
  $('sound-btn').textContent = `🔊 Sound: ${save.sound ? 'on' : 'off'}`;
  toast(save.sound ? '🔊 Sound on' : '🔇 Sound off');
}
let toastT = 0;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), 1600);
}

// ---------- menu ----------
function buildMenu() {
  const S = lv();
  $('menu-best').textContent = fmtTime(S.best);
  hud.setBest(S.best);
  show('menu-height-box', !!C.cyl);
  $('menu-height').textContent = S.bestH ? `${Math.floor(S.bestH)} m` : '—';
  $('level-blurb').textContent = C.def.blurb;
  const lg = $('level-grid');
  lg.innerHTML = '';
  for (const L of LEVELS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = L.id === C.id ? 'on' : '';
    const best = save.levels[L.id]?.best;
    b.innerHTML = `<small>LEVEL ${L.n} · ${L.tag.toUpperCase()}</small>${L.name}<em>${best != null ? `Best ${fmtTime(best)}` : 'Not climbed yet'}</em>${best != null ? '<span class="tick">⭐</span>' : ''}`;
    b.onclick = () => {
      if (L.id === C.id) return;
      setLevel(L.id);
      writeSave();
      buildMenu();
    };
    lg.append(b);
  }
  show('practice-box', C.stages.length > 0);
  const grid = $('stage-grid');
  grid.innerHTML = '';
  C.stages.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `<small>STAGE ${i + 1}</small>${s.name}`;
    b.disabled = i > S.reached;
    b.title = b.disabled ? 'Reach this stage in a climb first' : C.checkpoints[s.cp].tip;
    b.onclick = () => startRun(s.cp, true);
    grid.append(b);
  });
  const cont = $('continue-btn');
  cont.hidden = !(!C.cyl && S.cp > 0 && S.cp < C.checkpoints.length - 1);
  cont.textContent = `↻ Continue from stage ${S.cp + 1}`;
  $('sound-btn').textContent = `🔊 Sound: ${save.sound ? 'on' : 'off'}`;
}
$('play-btn').onclick = () => startRun(0, false);
$('continue-btn').onclick = () => startRun(lv().cp, true);
$('pause-btn').onclick = () => pause();
$('resume-btn').onclick = () => resume();
$('cp-btn').onclick = () => {
  resume();
  backToCheckpoint();
};
$('restart-btn').onclick = () => startRun(0, false);
$('sound-btn').onclick = () => toggleSound();
$('menu-btn').onclick = () => {
  buildMenu();
  setMode('menu');
};
$('again-btn').onclick = () => startRun(0, false);
$('next-btn').onclick = () => {
  const n = nextLevel();
  if (!n) return;
  setLevel(n.id);
  writeSave();
  startRun(0, false);
};
$('stay-btn').onclick = () => {
  setMode('play');
  if (!input.isTouch) canvas.requestPointerLock?.()?.catch?.(() => {});
};
$('results-menu-btn').onclick = () => {
  buildMenu();
  setMode('menu');
};

function finishRun() {
  const t = G.time;
  const S = lv();
  let sub = G.practice ? 'PRACTICE RUN' : 'SUMMIT TIME';
  if (!G.practice && (S.best == null || t < S.best)) {
    sub = S.best == null ? 'FIRST CLIMB!' : 'NEW BEST!';
    S.best = t;
  }
  S.cp = 0;
  writeSave();
  hud.setBest(S.best);
  show('next-btn', !!nextLevel());
  $('r-time').textContent = fmtTime(t);
  $('r-sub').textContent = sub;
  $('r-stats').innerHTML =
    `<div><small>BEST</small><b>${fmtTime(S.best)}</b></div><div><small>FALLS</small><b>${G.falls}</b></div><div><small>HEIGHT</small><b>${Math.round(C.checkpoints.at(-1).y - C.checkpoints[0].y)} m</b></div>`;
  setMode('done');
}

// ---------- events from the physics ----------
function handleEvents() {
  for (const e of p.events) {
    hud.onEvent(e, p);
    switch (e.type) {
      case 'checkpoint':
        audio.play('checkpoint');
        hud.showBanner(e.i);
        hud.setStage(e.i);
        world.setFlags(e.i, e.i + 1);
        lv().reached = Math.max(lv().reached, Math.min(e.i, C.stages.length - 1));
        lv().cp = e.i;
        writeSave();
        break;
      case 'finish':
        audio.play('finish');
        hud.setStage(e.i);
        world.setFlags(e.i, -1);
        hud.showBanner(e.i);
        if (G.mode === 'play' && G.started) setTimeout(finishRun, 900);
        G.started = false;
        G.finished = true;
        break;
      case 'respawn':
        G.falls++;
        audio.play('respawn');
        cam.snap(p, C.checkpoints[p.cp].yaw);
        prev.x = p.x;
        prev.y = p.y;
        prev.z = p.z;
        break;
      case 'fallreset': {
        // a tower level: a real fall = back to the bottom
        G.falls++;
        audio.play('respawn');
        const got = Math.floor(G.maxH);
        G.maxH = 0;
        hud.flash('WHOOPS!', 'Back to the bottom', `You got to ${got} m · best ${Math.floor(lv().bestH)} m`, 'fell');
        hud.setBestHeight(lv().bestH);
        writeSave();
        cam.snap(p, C.checkpoints[0].yaw);
        prev.x = p.x;
        prev.y = p.y;
        prev.z = p.z;
        break;
      }
      case 'land':
        audio.play('land', Math.min(1, e.impact / 14));
        break;
      default:
        audio.play(e.type);
    }
  }
  p.events.length = 0;
}

// ---------- one physics step ----------
const wish = { mx: 0, mz: 0, jump: false, jumpP: false, crouch: false, crouchP: false };
function physicsStep() {
  const ip = G.forced || input.read(DT);
  // stick → world direction, relative to the camera
  const f = cam.forward();
  const rx = -f.z;
  const rz = f.x;
  wish.mx = f.x * ip.y + rx * ip.x;
  wish.mz = f.z * ip.y + rz * ip.x;
  wish.jump = ip.jump;
  wish.crouch = ip.crouch;
  wish.jumpP = ip.jumpP;
  wish.crouchP = ip.crouchP;
  if (!G.forced) input.clearPresses();
  else G.forced.jumpP = G.forced.crouchP = false;
  // the clock starts on your first move
  if (!G.started && !G.finished && (Math.hypot(ip.x, ip.y) > 0.1 || ip.jumpP)) G.started = true;
  prev.x = p.x + p.smooth.x;
  prev.y = p.y + p.smooth.y;
  prev.z = p.z + p.smooth.z;
  stepPlayer(p, C, wish);
  // decay the "no pop" offset
  const k = Math.exp(-12 * DT);
  p.smooth.x *= k;
  p.smooth.y *= k;
  p.smooth.z *= k;
  if (G.started) G.time += DT;
  // tower: highest you've stood this climb (and ever)
  if (C.cyl && (p.state === 'ground' || p.state === 'slide' || p.state === 'roll')) {
    const h = p.y - C.checkpoints[0].y;
    if (h > G.maxH) G.maxH = h;
    if (!G.practice && h > (lv().bestH || 0)) {
      lv().bestH = h;
      if (Math.floor(h) % 10 === 0) hud.setBestHeight(h);
    }
  }
  handleEvents();
}

// ---------- drawing ----------
const drawn = { x: 0, y: 0, z: 0, vx: 0, vz: 0, state: 'ground', run: null };
function draw(dt) {
  const a = G.acc / DT;
  drawn.x = prev.x + (p.x + p.smooth.x - prev.x) * a;
  drawn.y = prev.y + (p.y + p.smooth.y - prev.y) * a;
  drawn.z = prev.z + (p.z + p.smooth.z - prev.z) * a;
  drawn.vx = p.vx;
  drawn.vz = p.vz;
  drawn.state = p.state;
  drawn.run = p.run;
  runner.root.position.set(drawn.x, drawn.y, drawn.z);
  runner.root.rotation.y = p.yaw;
  runner.pose(p, dt, G.clock);
  if (G.mode === 'play' || G.mode === 'paused') {
    const lk = input.takeLook();
    cam.look(lk.dx, lk.dy);
  }
  const auto = input.isTouch || performance.now() - input.lastPad < 3000;
  cam.update(drawn, dt, auto && G.mode === 'play');
  world.update(dt, G.clock, drawn, camera.position);
  hud.update(dt, p, G.time, G.practice);
  renderer.render(scene, camera);
}

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  G.clock += dt;
  if (G.mode === 'play' && !G.frozen) {
    G.acc += dt;
    while (G.acc >= DT) {
      physicsStep();
      G.acc -= DT;
    }
    // feet + wind sounds
    const hs = Math.hypot(p.vx, p.vz);
    if (p.state === 'ground' && hs > 1) {
      G.stepAcc += hs * dt;
      if (G.stepAcc > 1.6) {
        G.stepAcc = 0;
        audio.play('step');
      }
    }
    audio.setWind(Math.max(0, Math.min(1, (Math.hypot(hs, p.vy) - 7) / 14)));
  } else audio.setWind(0);
  if (G.mode === 'menu') {
    // slow orbit round the start for the menu backdrop
    cam.st.yaw += dt * 0.08;
  }
  draw(dt);
}

// ---------- go ----------
setLevel(save.level);
cam.st.yaw = 2.4;
cam.st.pitch = 0.18;
buildMenu();
setMode('menu');
requestAnimationFrame((t) => {
  last = t;
  frame(t);
  setTimeout(() => $('loading').classList.add('gone'), 150);
});

// ---------- test hooks (?test=1) ----------
if (TEST) {
  window.__pp = {
    ready: () => true,
    get course() {
      return C;
    },
    p,
    G,
    // start(cp, level): level = 'tutorial' | 'spire' (default: the current one)
    start: (cp = 0, level) => {
      if (level && level !== C.id) setLevel(level);
      startRun(cp, cp > 0);
    },
    level: (id) => (setLevel(id), buildMenu()),
    tp: (x, y, z, yaw = p.yaw) => {
      placePlayer(p, x, y, z, yaw);
      prev.x = x;
      prev.y = y;
      prev.z = z;
      cam.snap(p, yaw);
    },
    input: (o) => (G.forced = o ? { x: 0, y: 0, jump: false, crouch: false, jumpP: false, crouchP: false, ...o } : null),
    pause: (on) => (G.frozen = on),
    // step the game while paused (frame-by-frame shots)
    advance: (sec) => {
      for (let i = 0; i < Math.round(sec / DT); i++) physicsStep();
      G.acc = 0;
      draw(DT);
    },
    cam: (yaw, pitch) => {
      if (yaw != null) cam.st.yaw = yaw;
      if (pitch != null) cam.st.pitch = pitch;
      cam.st.idle = 0;
    },
    state: () => ({ state: p.state, x: p.x, y: p.y, z: p.z, cp: p.cp, mode: G.mode, time: G.time, level: C.id, falls: G.falls, maxH: G.maxH }),
    draw: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles }),
  };
}
