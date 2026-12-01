// =============================================================
//  BIKE RUSH — main game file
// =============================================================
//  Game states:  menu → countdown → riding ⇄ crashed → finished
//  Physics runs at a fixed 120 steps/second; the picture is drawn
//  as often as your screen refreshes, blending between steps so it
//  always looks smooth.
// =============================================================

import { WebGLRenderer, PerspectiveCamera, Vector3, Matrix4 } from 'three';
import { createTrail } from './trail.js';
import { buildWorld } from './world.js';
import { createBike, placeBike, stepBike, wrap } from './bike.js';
import { createRider, WHEEL_R } from './rider.js';
import { createRagdoll } from './ragdoll.js';
import { createChaseCam } from './camera.js';
import { createInput } from './input.js';
import { createTricks } from './tricks.js';
import { createHud, formatTime, formatScore } from './hud.js';
import { createDust } from './particles.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const DT = 1 / 120;
const START_S = 4;

// ---------- saved bests (never crash if storage is blocked) ----------
const store = {
  get(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(key));
      return v ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* private mode — that's fine */
    }
  },
};

// ---------- renderer + camera ----------
const canvas = $('game');
const renderer = new WebGLRenderer({
  canvas,
  antialias: devicePixelRatio <= 1,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
const camera = new PerspectiveCamera(64, 1, 0.1, 340);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------- game objects ----------
const bike = createBike();
const rider = createRider();
const ragdoll = createRagdoll(rider);
const dust = createDust();
const tricks = createTricks();
const hud = createHud();
const audio = createAudio();
const input = createInput({ onPause: togglePause, onRespawn: manualRespawn, onMute: toggleMute });
let trail = null;
let world = null;
const cam = createChaseCam(camera, () => trail);

const game = {
  state: 'loading',
  paused: false,
  time: 0,
  crashes: 0,
  cp: -1, // last checkpoint reached (-1 = start)
  timer: 0, // multi-use countdown (crash, finish, countdown)
  respawning: false,
  slowmo: 1,
  seed: 0,
  menuSpin: 0,
};

// interpolation: where the bike was at the previous physics step
const prev = { pos: new Vector3(), heading: 0, pitch: 0, roll: 0 };
const vis = { pos: new Vector3(), heading: 0, pitch: 0, roll: 0, wheel: 0 };
function snapshot() {
  prev.pos.copy(bike.pos);
  prev.heading = bike.heading;
  prev.pitch = bike.pitch;
  prev.roll = bike.roll;
}

// ---------- building a trail ----------
function randomSeed() {
  return 10000 + Math.floor(Math.random() * 89999);
}

function disposeScene(scene) {
  scene.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      for (const m of [].concat(o.material)) {
        m.map?.dispose();
        m.dispose();
      }
    }
  });
}

function loadTrail(seed) {
  if (world) {
    ragdoll.stop();
    world.scene.remove(rider.root, rider.shadow, dust.points);
    disposeScene(world.scene);
  }
  trail = createTrail(seed);
  world = buildWorld(trail);
  world.scene.add(rider.root, rider.shadow, dust.points);
  game.seed = seed;
  hud.setupTrail(trail);
  try {
    history.replaceState(null, '', `${location.pathname}?seed=${seed}`);
  } catch {
    /* ignore */
  }
  resetRun();
  refreshMenu();
}

// show "Building your trail…" for a moment, then build
function newTrail(seed, then) {
  $('loading').hidden = false;
  setTimeout(() => {
    loadTrail(seed);
    $('loading').hidden = true;
    then?.();
  }, 40);
}

function resetRun() {
  ragdoll.stop();
  placeBike(bike, trail, START_S);
  snapshot();
  tricks.reset();
  dust.clear();
  hud.clearPopups();
  game.time = 0;
  game.crashes = 0;
  game.cp = -1;
  game.slowmo = 1;
  game.respawning = false;
  syncVisual(true);
  cam.snap(camState());
}

// ---------- menus ----------
const bests = () => store.get('bikeRush.bests', { score: 0, times: {} });

function refreshMenu() {
  const b = bests();
  $('trail-name').textContent = `Trail #${game.seed}`;
  const t = b.times[game.seed];
  $('best-time').textContent = t ? formatTime(t) : '—';
  $('best-score').textContent = b.score ? formatScore(b.score) : '—';
}

function showScreen(id) {
  for (const s of ['menu', 'pause', 'results']) $(s).hidden = s !== id;
}

function setTouchMode(on) {
  document.body.classList.toggle('touch-mode', on);
  $('touch').hidden = !(on && isRidingState());
}
input.onModeChange = setTouchMode;

const isRidingState = () => ['countdown', 'riding', 'crashed', 'finished'].includes(game.state);

function startRun() {
  audio.start();
  input.reset();
  showScreen(null);
  hud.show(true);
  document.body.classList.add('riding');
  game.state = 'countdown';
  setTouchMode(input.isTouch); // after the state change, so the controls show
  game.timer = 3;
  game.paused = false;
  showCountdown('3');
  audio.sfx.beep(false);
}

function showCountdown(text) {
  const el = $('countdown');
  el.textContent = text;
  el.classList.remove('tick');
  void el.offsetWidth; // restart the animation
  el.classList.add('tick');
}

function togglePause() {
  if (!isRidingState() || game.state === 'finished') return;
  game.paused = !game.paused;
  showScreen(game.paused ? 'pause' : null);
  $('sound-btn').textContent = audio.isMuted() ? '🔇 Sound: off' : '🔊 Sound: on';
  if (game.paused) audio.suspend();
  else {
    audio.resume();
    input.reset();
  }
}

function toggleMute() {
  const m = audio.toggleMute();
  $('sound-btn').textContent = m ? '🔇 Sound: off' : '🔊 Sound: on';
  if (game.state === 'riding') hud.message(m ? '🔇 Sound off' : '🔊 Sound on', 0.9);
}

function goToMenu() {
  game.state = 'menu';
  game.paused = false;
  hud.show(false);
  $('touch').hidden = true;
  document.body.classList.remove('riding');
  showScreen('menu');
  refreshMenu();
}

$('ride-btn').addEventListener('click', startRun);
$('newtrail-btn').addEventListener('click', () => newTrail(randomSeed()));
$('resume-btn').addEventListener('click', togglePause);
$('restart-btn').addEventListener('click', () => {
  resetRun();
  startRun();
});
$('pause-newtrail-btn').addEventListener('click', () => newTrail(randomSeed(), startRun));
$('sound-btn').addEventListener('click', toggleMute);
$('pause-btn').addEventListener('click', togglePause);
$('again-btn').addEventListener('click', () => {
  resetRun();
  startRun();
});
$('results-newtrail-btn').addEventListener('click', () => newTrail(randomSeed(), startRun));

// After clicking a button, let go of keyboard focus — otherwise pressing
// Space (jump!) would "click" that button again.
document.addEventListener('click', (e) => e.target.closest?.('button')?.blur());

document.addEventListener('visibilitychange', () => {
  if (document.hidden && !game.paused && ['riding', 'countdown', 'crashed'].includes(game.state)) togglePause();
});

// ---------- respawning ----------
function respawnAt(s, message) {
  ragdoll.stop();
  placeBike(bike, trail, s);
  snapshot();
  syncVisual(true);
  cam.snap(camState());
  input.reset();
  game.state = 'riding';
  game.slowmo = 1;
  if (message) hud.message(message, 1.2);
}

function checkpointS() {
  return game.cp >= 0 ? trail.checkpoints[game.cp] : START_S;
}

// fade to black, do something, fade back
function fadeThen(fn) {
  if (game.respawning) return;
  game.respawning = true;
  $('fade').classList.add('on');
  setTimeout(() => {
    fn();
    game.respawning = false;
    $('fade').classList.remove('on');
  }, 380);
}

function manualRespawn() {
  if (game.state !== 'riding' || game.paused) return;
  const lost = tricks.lose();
  if (lost) hud.popup('Combo lost', `-${formatScore(lost)}`, 'bad');
  fadeThen(() => respawnAt(checkpointS(), 'Back to checkpoint'));
}

function startCrash(reason) {
  game.state = 'crashed';
  game.crashes += 1;
  game.timer = 2.1;
  game.slowmo = 0.3;
  const lost = tricks.lose();
  hud.message(reason, 1.8);
  if (lost) hud.popup('Combo lost', `-${formatScore(lost)}`, 'bad');
  audio.sfx.crash();
  cam.addShake(0.3);
  dust.emit(bike.pos.x, bike.pos.y, bike.pos.z, bike.vel.x, 2, bike.vel.z, 26, bike.onTrail);
  ragdoll.start(world.scene, bike.vel);
}

// ---------- physics step ----------
const finishInput = { steer: 0, throttle: 0, brake: 0.7, jump: false };

function simulate(dt) {
  if (game.state === 'riding' || game.state === 'finished') {
    snapshot();
    const inp = game.state === 'finished' ? finishInput : input.read();
    stepBike(bike, inp, dt, trail, world.collidersNear);
    if (game.state === 'riding') game.time += dt;
    handleEvents();

    const banked = tricks.update(dt, bike.grounded);
    if (banked) {
      hud.popup(`+${formatScore(banked)}`, 'COMBO BANKED', 'good');
      audio.sfx.bank();
    }
    if (game.state === 'riding') checkProgress();
  } else if (game.state === 'crashed') {
    ragdoll.step(dt, trail);
    game.time += dt;
  }
}

function handleEvents() {
  for (const e of bike.events) {
    switch (e.type) {
      case 'land': {
        rider.bump(e.impact);
        cam.addShake(Math.min(0.2, e.impact * 0.012));
        audio.sfx.land(e.impact);
        if (e.impact > 3) dust.emit(bike.pos.x, bike.pos.y, bike.pos.z, bike.vel.x, 1, bike.vel.z, Math.min(18, e.impact * 1.6), bike.onTrail);
        const trick = tricks.land(e);
        if (trick) {
          hud.popup(trick.name, `+${formatScore(trick.points)}${trick.perfect ? ' · PERFECT LANDING' : ''}`);
          audio.sfx.trick(trick.rank);
        } else if (e.airTime > 0.6 && e.quality > 0.9) {
          hud.popup('Clean!', '', 'good');
        }
        break;
      }
      case 'bump':
        rider.bump(e.impact * 0.5);
        break;
      case 'hop':
        audio.sfx.hop();
        break;
      case 'pop':
        tricks.addBonus(50);
        hud.popup('Perfect Pop!', '+50', 'good');
        audio.sfx.pop();
        break;
      case 'crash':
        startCrash(e.reason);
        break;
      case 'oob':
        if (game.state === 'riding' && !game.respawning) {
          const s = Math.max(START_S, -bike.pos.z);
          fadeThen(() => respawnAt(s, 'Out of bounds!'));
        }
        break;
    }
    if (game.state === 'crashed') break;
  }
  bike.events.length = 0;
}

function checkProgress() {
  const s = -bike.pos.z;
  for (let i = game.cp + 1; i < trail.checkpoints.length; i++) {
    if (s >= trail.checkpoints[i]) {
      game.cp = i;
      const banked = tricks.bank();
      hud.message(`CHECKPOINT ${i + 1}/${trail.checkpoints.length}  ·  ${formatTime(game.time)}`, 1.8);
      if (banked) hud.popup(`+${formatScore(banked)}`, 'COMBO BANKED', 'good');
      audio.sfx.checkpoint();
    }
  }
  if (s >= trail.finish) finishRun();
}

function finishRun() {
  game.state = 'finished';
  game.timer = 2.2;
  const banked = tricks.bank();
  if (banked) hud.popup(`+${formatScore(banked)}`, 'COMBO BANKED', 'good');
  hud.message('🏁 FINISH!', 2);
  audio.sfx.finish();

  // save bests
  const b = bests();
  const score = Math.round(tricks.state.score);
  const prevTime = b.times[game.seed];
  const newTime = !prevTime || game.time < prevTime;
  const newScore = score > (b.score || 0);
  if (newTime) b.times[game.seed] = Math.round(game.time * 10) / 10;
  if (newScore) b.score = score;
  const seeds = Object.keys(b.times);
  if (seeds.length > 60) delete b.times[seeds[0]];
  store.set('bikeRush.bests', b);

  $('results-trail').textContent = `Trail #${game.seed}`;
  $('r-time').textContent = formatTime(game.time);
  $('r-score').textContent = formatScore(score);
  $('r-crashes').textContent = String(game.crashes);
  $('r-trick').textContent = tricks.state.best ? tricks.state.best.name : '—';
  $('r-time-new').hidden = !newTime;
  $('r-score-new').hidden = !newScore || score === 0;
}

// ---------- drawing ----------
const camS = { pos: new Vector3(), vel: bike.vel, heading: 0, grounded: true, speed: 0, rough: 0 };
function camState() {
  camS.pos.copy(vis.pos);
  camS.heading = vis.heading;
  camS.grounded = bike.grounded;
  camS.speed = bike.speed;
  camS.rough = 1 - bike.onTrail;
  return camS;
}

const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
function syncVisual(hard, alpha = 1, dt = 0) {
  vis.pos.lerpVectors(prev.pos, bike.pos, alpha);
  const heading = prev.heading + (bike.heading - prev.heading) * alpha;
  const pitch = prev.pitch + wrap(bike.pitch - prev.pitch) * alpha;
  const roll = prev.roll + (bike.roll - prev.roll) * alpha;
  if (hard) {
    vis.heading = heading;
    vis.pitch = pitch;
    vis.roll = roll;
  } else {
    // smooth out tiny terrain jitters (wrap so flips/spins never "unwind")
    vis.heading += wrap(heading - vis.heading) * ease(30, dt);
    vis.pitch += wrap(pitch - vis.pitch) * ease(bike.grounded ? 18 : 40, dt);
    vis.roll += (roll - vis.roll) * ease(20, dt);
  }
}

const shadowBasis = new Matrix4();
const sN = new Vector3();
const sF = new Vector3();
const sR = new Vector3();
function placeShadow(x, y, z, heading) {
  const g = trail.heightAt(x, z);
  trail.normalAt(x, z, sN);
  sF.set(-Math.sin(heading), 0, -Math.cos(heading));
  sF.addScaledVector(sN, -sF.dot(sN)).normalize();
  sR.crossVectors(sF, sN);
  shadowBasis.makeBasis(sR, sF, sN);
  rider.shadow.quaternion.setFromRotationMatrix(shadowBasis);
  rider.shadow.position.set(x, g + 0.03, z);
  const h = Math.max(0, y - g);
  const k = 1 + h * 0.08;
  rider.shadow.scale.set(0.95 * k, 1.9 * k, 1);
  rider.shadow.material.opacity = Math.max(0.2, 1 - h / 9);
}

let lastDust = 0;
function draw(dt, alpha) {
  const crashed = game.state === 'crashed';
  if (!crashed) {
    syncVisual(false, alpha, dt);
    rider.root.position.copy(vis.pos);
    rider.root.rotation.set(vis.pitch, vis.heading, -vis.roll, 'YXZ');
  }
  // wheels spin with forward speed; pedals turn when you pedal
  const fwdSpeed = bike.vel.x * -Math.sin(bike.heading) + bike.vel.z * -Math.cos(bike.heading);
  rider.update(
    {
      crouch: bike.crouch,
      steer: bike.grounded ? bike.steer : 0,
      lean: bike.roll,
      wheelSpeed: fwdSpeed / WHEEL_R,
      pedal: bike.grounded && bike.pedalling && game.state === 'riding' ? 1 : 0,
      air: !bike.grounded,
    },
    dt,
  );

  if (crashed) {
    const p = ragdoll.target;
    placeShadow(p.x, p.y, p.z, vis.heading);
    cam.watch(p, dt);
  } else {
    placeShadow(vis.pos.x, vis.pos.y, vis.pos.z, vis.heading);
    if (game.state === 'menu' || game.state === 'loading') {
      // slow orbit around the rider on the menu (rider framed on the right on wide screens)
      game.menuSpin += dt * 0.22;
      const a = game.menuSpin;
      camera.position.set(vis.pos.x + Math.sin(a) * 4.2, vis.pos.y + 1.5, vis.pos.z + Math.cos(a) * 4.2);
      camera.lookAt(vis.pos.x, vis.pos.y + 0.85, vis.pos.z);
      if (innerWidth > 1000) camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.2, 0, innerWidth, innerHeight);
      else camera.clearViewOffset();
    } else {
      if (camera.view?.enabled) camera.clearViewOffset();
      cam.update(camState(), dt);
    }
  }

  // dust from skids
  lastDust += dt;
  if (bike.grounded && bike.sliding > 0.25 && bike.speed > 3 && lastDust > 0.03 && !crashed) {
    lastDust = 0;
    dust.emit(bike.pos.x, bike.pos.y, bike.pos.z, bike.vel.x, 0.6, bike.vel.z, 2, bike.onTrail);
  }
  dust.update(dt);

  audio.update({
    active: game.state === 'riding' || game.state === 'finished',
    speed: bike.speed,
    grounded: bike.grounded && !crashed,
    onTrail: bike.onTrail,
    sliding: bike.sliding,
  });

  if (isRidingState()) {
    hud.frame(
      {
        time: game.time,
        speed: crashed ? 0 : bike.speed,
        score: tricks.state.score,
        progress: Math.max(0, -bike.pos.z) / trail.finish,
        checkpoint: game.cp,
        combo: tricks.state,
      },
      dt,
    );
  }

  world.skyGroup.position.copy(camera.position);
  renderer.render(world.scene, camera);
}

// ---------- the loop ----------
let last = performance.now();
let acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const realDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!world) return;

  if (!game.paused) {
    // slow-motion recovers smoothly after a crash
    game.slowmo += (1 - game.slowmo) * ease(game.state === 'crashed' ? 1.6 : 6, realDt);
    const dt = realDt * game.slowmo;

    if (game.state === 'countdown') {
      const before = Math.ceil(game.timer);
      game.timer -= realDt;
      const after = Math.ceil(game.timer);
      if (game.timer <= 0) {
        game.state = 'riding';
        showCountdown('GO!');
        audio.sfx.beep(true);
      } else if (after !== before) {
        showCountdown(String(after));
        audio.sfx.beep(false);
      }
    } else if (game.state === 'crashed') {
      game.timer -= realDt;
      if (game.timer <= 0 && !game.respawning) fadeThen(() => respawnAt(checkpointS(), 'Back on the bike!'));
    } else if (game.state === 'finished') {
      game.timer -= realDt;
      if (game.timer <= 0) {
        game.state = 'results';
        hud.show(false);
        $('touch').hidden = true;
        showScreen('results');
      }
    }

    acc += dt;
    let steps = 0;
    while (acc >= DT && steps < 24) {
      simulate(DT);
      acc -= DT;
      steps++;
    }
    if (steps >= 24) acc = 0;
    draw(dt, acc / DT);
  } else {
    draw(0, 1);
  }
}

// ---------- go! ----------
const params = new URLSearchParams(location.search);
const firstSeed = Number(params.get('seed')) || randomSeed();
loadTrail(firstSeed);
$('loading').hidden = true;
game.state = 'menu';
showScreen('menu');
setTouchMode(input.isTouch);
requestAnimationFrame(frame);

// Small hooks used by the automated screenshot tests
window.__br = {
  ready: true,
  game,
  bike,
  tricks: tricks.state,
  start: startRun,
  teleport(s, speed = 0) {
    placeBike(bike, trail, s);
    bike.vel.set(-Math.sin(bike.heading), 0, -Math.cos(bike.heading)).multiplyScalar(speed);
    snapshot();
    syncVisual(true);
    cam.snap(camState());
  },
  features: () => trail.features.map((f) => ({ type: f.type, s0: f.s0, s1: f.s1 })),
  drawStats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
};
