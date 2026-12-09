// =============================================================
//  NOBODY GOES OUTSIDE — main: the loop, the story, the camera
// =============================================================
//  Fixed 60 Hz simulation (core/ is DOM-free so tools/sneaktest.mjs
//  can run it in Node), drawn with interpolation.
//  Modes: loading → title → scene (cutscene) / play / reader / photo
//         / pause / caught / end
//  ?test=1 gives window.__ngo for Playwright (no mouse capture needed).
// =============================================================

import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, FogExp2, ACESFilmicToneMapping, SRGBColorSpace, PCFShadowMap, Vector3,
} from 'three';
import { createHold, lineOfSight, lightAt, HOLD, patrolAt, helixPoint } from './core/hold.js';
import { createPlayer, stepPlayer, place, eyeHeight } from './core/physics.js';
import { createKeeper, stepKeeper, lookDir, KEEPER } from './core/keeper.js';
import { WHO, GOALS, INTRO, NOTES, LOOKS, PHOTO, ANNOUNCE, CLIMB, CAUGHT, TIPS, ENDING } from './core/story.js';
import { buildWorld } from './render/build.js';
import { createKeeperView, createDadView } from './render/people.js';
import { drawPhoto, drawPhotoBack } from './render/photo.js';
import { createInput } from './input.js';
import { initAudio, sfx, step as stepSound, babble, setAmbience, setTension, setSound, audioPrefs } from './audio.js';

const TEST = new URLSearchParams(location.search).has('test');
const SAVE_KEY = 'ngo.save.v1';
const STEP = 1 / 60;
const $ = (id) => document.getElementById(id);

// ---------- saving (tiny) ----------
const save = { introSeen: false, done: false, sens: 1, quality: 'high' };
try {
  Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'));
} catch {
  // keep defaults
}
function writeSave() {
  if (TEST) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    // ignore
  }
}

// ---------- renderer ----------
const canvas = $('game');
const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
const scene = new Scene();
scene.background = new Color('#07070a');
scene.fog = new FogExp2('#0c0b0e', 0.034);
const camera = new PerspectiveCamera(72, 1, 0.05, 260);
camera.rotation.order = 'YXZ';

function resize() {
  const ratio = save.quality === 'low' ? 1 : Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------- game state ----------
const L = createHold();
const p = createPlayer(L.spawn.x, L.spawn.y, L.spawn.z, L.spawn.yaw);
p.px = p.x;
p.py = p.y;
p.pz = p.z;
let K = null; // the Keeper (made when the climb starts)
let world = null, keeperView = null, dadView = null;
let fakeK = null; // a Keeper moved by hand in cutscenes
const G = {
  mode: 'loading',
  step: 'intro',
  flags: { note: false, photo: false, door: false },
  clock: 0, // game time (stops while paused)
  skip: false,
  night: 0,
  cam: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }, // cutscene camera
  camY: null,
  bob: 0,
  bobAmt: 0,
  dip: 0,
  shake: 0,
  timers: [],
  anims: [],
  target: null,
  caughtT: 0,
  caughts: 0,
  keeperStride: 0,
  demo: true, // the title screen shows the Keeper walking its beat
  lids: 0,
};
const input = createInput(canvas, {
  onUnlock: () => {
    if (TEST) return;
    if (G.mode === 'play' || G.mode === 'scene') openPause();
  },
});

// ---------- tiny promise helpers (run on game time) ----------
function wait(sec) {
  if (G.skip) return Promise.resolve();
  return new Promise((res) => G.timers.push({ t: G.clock + sec, res }));
}
function anim(update) {
  return new Promise((res) => G.anims.push({ update, res }));
}
function tween(sec, fn) {
  let t = 0;
  return anim((dt) => {
    t += dt;
    const k = G.skip ? 1 : Math.min(1, t / sec);
    fn(k * k * (3 - 2 * k));
    return k >= 1;
  });
}

// ---------- subtitles ----------
const talkQ = [];
let talkNow = null;
function talk(lines, prio = 1, opts = {}) {
  return new Promise((res) => {
    if (!talkNow || prio >= talkNow.prio) {
      // interrupt what's being said
      for (const l of talkQ) l.res?.();
      talkQ.length = 0;
      if (talkNow) talkNow.res?.();
      talkNow = null;
    }
    lines.forEach(([who, text], i) => talkQ.push({ who, text, prio, muffled: opts.muffled, res: i === lines.length - 1 ? res : null }));
    if (!lines.length) res();
  });
}
const say = (who, text, opts = {}) => talk([[who, text]], 3, opts);

function updateTalk() {
  if (talkNow && (G.skip || G.clock >= talkNow.end)) {
    talkNow.res?.();
    talkNow = null;
    $('subs').hidden = true;
  }
  if (!talkNow && talkQ.length) {
    talkNow = talkQ.shift();
    const w = WHO[talkNow.who] || WHO.kit;
    $('sub-who').textContent = w.name;
    $('sub-who').style.color = w.color;
    $('sub-text').textContent = talkNow.text;
    const subs = $('subs');
    subs.hidden = false;
    subs.className = 'subs' + (talkNow.who === 'kit' && G.mode === 'play' ? ' thought' : '') + (talkNow.muffled ? ' muffled' : '');
    babble(talkNow.who, talkNow.text, { muffled: talkNow.muffled });
    talkNow.end = G.clock + Math.max(1.9, 0.9 + talkNow.text.length * 0.058);
    if (G.skip) talkNow.end = G.clock;
  }
}

// ---------- screen helpers ----------
function fade(to, sec = 1) {
  const f = $('fade');
  f.style.transition = `opacity ${G.skip ? 0 : sec}s`;
  f.style.opacity = to;
  return wait(sec);
}
async function card(lines, sec = 3.2) {
  const c = $('card');
  c.innerHTML = lines.map((l, i) => `<div class="${i === 0 ? 'big' : 'small'}">${l}</div>`).join('');
  c.classList.add('on');
  await wait(sec);
  c.classList.remove('on');
  await wait(0.9);
}
function cine(on) {
  document.body.classList.toggle('cine', on);
  $('skip-hint').hidden = !on;
}
function setLids(k) {
  G.lids = k;
  for (const d of $('lids').children) d.style.height = `${k * 50}vh`;
}
let toastTimer = 0;
function toast(text, sec = 6) {
  const box = $('toasts');
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = text;
  box.append(t);
  setTimeout(() => {
    t.style.opacity = 0;
    setTimeout(() => t.remove(), 600);
  }, sec * 1000);
  void toastTimer;
}
function setGoal(text) {
  $('goal').hidden = !text;
  $('goal-text').textContent = text || '';
  // replay the pop animation
  const g = $('goal');
  g.style.animation = 'none';
  void g.offsetWidth;
  g.style.animation = '';
}

// ---------- the reader (notes) and the photo ----------
let uiDone = null;
function openReader(note, typed = false) {
  $('reader-kind').textContent = note.kind;
  $('reader-title').textContent = note.title;
  $('reader-body').innerHTML = '';
  for (const line of note.body) {
    const para = document.createElement('p');
    para.textContent = line;
    $('reader-body').append(para);
  }
  $('reader-sign').textContent = note.sign;
  document.querySelector('.paper').classList.toggle('typed', typed);
  $('reader').hidden = false;
  G.mode = 'reader';
  clearEdges();
  sfx('paper');
  return new Promise((res) => (uiDone = res));
}
function clearEdges() {
  for (const e of ['use', 'jump', 'confirm', 'click', 'crouch']) input.take(e);
}
function closeReader() {
  $('reader').hidden = true;
  clearEdges();
  G.mode = 'play';
  sfx('paper');
  uiDone?.();
  uiDone = null;
}

let photoFace = 0;
function openPhoto() {
  if (!$('photo-front').firstChild) {
    $('photo-front').append(drawPhoto());
    $('photo-back').append(drawPhotoBack());
  }
  photoFace = 0;
  $('photo-card').classList.remove('flipped');
  $('photo-hint').innerHTML = '<kbd>E</kbd> or click to turn it over';
  $('photo').hidden = false;
  G.mode = 'photo';
  clearEdges();
  sfx('paper');
  sfx('wonder');
  return new Promise((res) => (uiDone = res));
}
function photoNext() {
  photoFace++;
  if (photoFace === 1) {
    $('photo-card').classList.add('flipped');
    $('photo-hint').innerHTML = '<kbd>E</kbd> or click to put it in your pocket';
    sfx('paper');
  } else {
    $('photo').hidden = true;
    G.mode = 'play';
    clearEdges();
    sfx('pickup');
    uiDone?.();
    uiDone = null;
  }
}
for (const id of ['reader', 'photo']) {
  $(id).addEventListener('click', () => {
    if (G.mode === 'reader') closeReader();
    else if (G.mode === 'photo') photoNext();
  });
}

// ---------- using things ----------
const thing = (id) => L.things.find((t) => t.id === id);
function labelFor(t) {
  if (t.id === 'pillow' && G.flags.note) return "Read Dad's note again";
  return t.label;
}

function pickThing() {
  const ex = camera.position.x, ey = camera.position.y, ez = camera.position.z;
  const f = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  let best = null, bestA = 0.4;
  for (const t of L.things) {
    if (t.hidden) continue;
    const dx = t.x - ex, dy = t.y - ey, dz = t.z - ez;
    const d = Math.hypot(dx, dy, dz);
    if (d > t.reach) continue;
    const a = Math.acos(Math.max(-1, Math.min(1, (dx * f.x + dy * f.y + dz * f.z) / d)));
    const allow = Math.max(0.2, Math.atan(0.32 / d));
    if (a < allow && a < bestA && lineOfSight(L, ex, ey, ez, t.x, t.y, t.z, 0.3)) {
      best = t;
      bestA = a;
    }
  }
  return best;
}

async function use(t) {
  switch (t.id) {
    case 'pillow': {
      await openReader(NOTES.pillow);
      if (!G.flags.note) {
        G.flags.note = true;
        if (!G.flags.photo) {
          G.step = 'clock';
          setGoal(GOALS.clock);
        }
      }
      break;
    }
    case 'clock': {
      if (!G.flags.note) await talk(LOOKS.clockEarly, 2);
      thing('clock').hidden = true;
      await openPhoto();
      G.flags.photo = true;
      G.step = 'leave';
      setGoal(GOALS.leave);
      $('items').hidden = false;
      talk(PHOTO.after, 2);
      break;
    }
    case 'flatDoor': {
      if (!G.flags.photo) {
        talk(LOOKS.doorNotYet, 1);
        sfx('locked');
        break;
      }
      openFlatDoor();
      break;
    }
    case 'poster':
      openReader(NOTES.poster, true);
      break;
    case 'schedule':
      openReader(NOTES.schedule, true);
      break;
    case 'radio':
      sfx('static');
      talk(LOOKS.radio, 1);
      break;
    case 'gateDown':
    case 'door86':
      sfx('locked');
      talk(LOOKS[t.id], 1);
      break;
    default:
      if (LOOKS[t.id]) talk(LOOKS[t.id], 1);
  }
}

function openFlatDoor() {
  G.flags.door = true;
  L.flatDoor.off = true;
  thing('flatDoor').hidden = true;
  sfx('creak');
  tween(1.1, (k) => (world.flatDoor.rotation.y = k * 1.65));
}

// ---------- the Keeper ----------
function rngFrom(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}
function newKeeper(firstWait) {
  K = createKeeper(L, rngFrom(1234 + G.caughts * 31));
  K.t = firstWait;
  keeperView.setVisible(true);
}

function keeperEvents() {
  for (const e of K.events) {
    if (e.type === 'huh') {
      sfx('huh');
      talk([['keeper', 'Hm? …Who’s there?']], 1);
    } else if (e.type === 'heard') {
      sfx('heard');
      talk([['keeper', 'What was that?']], 1);
    } else if (e.type === 'calm') {
      sfx('calm');
      talk([['keeper', '…Rats. Always rats.']], 1);
    } else if (e.type === 'caught') {
      caught();
    }
  }
  // its boots on the metal
  if (K.moving) {
    G.keeperStride += K.speed * STEP;
    if (G.keeperStride > 0.72) {
      G.keeperStride = 0;
      const dx = K.x - p.x, dy = K.y - p.y, dz = K.z - p.z;
      const d = Math.hypot(dx, dy, dz);
      const vol = 1.4 / (1 + (d * d) / 30);
      const rel = Math.atan2(-dx, -dz) - p.yaw;
      stepSound(K.y > 5.5 || Math.hypot(K.x, K.z) < HOLD.R_WALL ? 'metal' : 'room', 'walk', vol, -Math.sin(rel) * 0.8, 0.35);
    }
  }
}

function caught() {
  G.mode = 'caught';
  G.caughtT = 0;
  G.caughts++;
  sfx('alert');
  $('caught-line').textContent = `“${CAUGHT[(G.caughts - 1) % CAUGHT.length]}”`;
  $('caught-tip').textContent = `Tip: ${TIPS[(G.caughts - 1) % TIPS.length]}`;
  $('caught').hidden = false;
  talk([], 9);
}

async function respawn() {
  await fade(1, 0.6);
  $('caught').hidden = true;
  place(p, L.outside.x, L.outside.y, L.outside.z, L.outside.yaw);
  p.px = p.x;
  p.py = p.y;
  p.pz = p.z;
  p.crouch = false;
  G.camY = null;
  newKeeper(3);
  G.mode = 'play';
  await fade(0, 0.8);
}

// ---------- the story scenes ----------
function lyingCam(x, y, z, yaw, pitch, roll) {
  Object.assign(G.cam, { x, y, z, yaw, pitch, roll });
}
function walkView(v, pts, speed) {
  // walk a person (dad or the fake Keeper) along points
  let i = 0;
  return anim((dt) => {
    if (G.skip) {
      const last = pts[pts.length - 1];
      v.x = last[0];
      v.z = last[1];
      v.speed = 0;
      v.moving = false;
      return true;
    }
    const [tx, tz] = pts[i];
    const dx = tx - v.x, dz = tz - v.z;
    const d = Math.hypot(dx, dz);
    const stepLen = speed * dt;
    if (d <= stepLen) {
      v.x = tx;
      v.z = tz;
      i++;
      if (i >= pts.length) {
        v.speed = 0;
        v.moving = false;
        return true;
      }
    } else {
      v.x += (dx / d) * stepLen;
      v.z += (dz / d) * stepLen;
    }
    v.yaw = turnTo(v.yaw, Math.atan2(-dx, -dz), dt * 6);
    v.speed = speed;
    v.moving = true;
    return false;
  });
}
function turnTo(a, b, max) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + Math.max(-max, Math.min(max, d));
}

async function introScene() {
  G.mode = 'scene';
  G.step = 'intro';
  G.demo = false;
  cine(true);
  setAmbience(0.35, true);
  $('fade').style.transition = 'none';
  $('fade').style.opacity = 1;
  G.night = 1;
  keeperView.setVisible(false);
  // Kit, lying in bed, looking up at Dad
  lyingCam(21.5, 0.74, -3.42, 2.32, 0.42, -0.22);
  Object.assign(dadView.v, { x: 20.62, y: 0, z: -2.5, yaw: -0.8, speed: 0, bend: 0.3, lookYaw: 0, lookPitch: -0.3 });
  dadView.setVisible(true);
  await card(INTRO.title, 3.4);
  await fade(0, 2.2);
  for (const [who, text] of INTRO.talk) await say(who, text);
  // BANG BANG BANG
  await wait(0.4);
  sfx('bang');
  G.shake = 0.6;
  world.lights.forEach((l) => l.lamp.room === 0 && (l.lamp.flick = 1));
  await wait(1.0);
  await say('keeper', INTRO.bang[0][1], { muffled: true });
  dadView.v.bend = 0;
  dadView.v.lookPitch = 0;
  // dad turns to the door… then back to Kit
  tween(1.6, (k) => {
    G.cam.yaw = 2.32 + (2.0 - 2.32) * k;
    G.cam.pitch = 0.42 + (0.22 - 0.42) * k;
  });
  await walkView(dadView.v, [[19.3, -2.2]], 1.3);
  await tween(0.5, (k) => (dadView.v.yaw = turnTo(dadView.v.yaw, -1.2, k)));
  await say('dad', INTRO.bang[1][1]);
  await say('dad', INTRO.bang[2][1]);
  walkView(dadView.v, [[18.0, -2.1], [16.4, -0.8], [14.2, 0]], 1.5);
  await wait(2.6);
  dadView.setVisible(false);
  sfx('creak');
  await wait(0.8);
  for (let i = 0; i < 4; i++) {
    stepSound('room', 'walk', 0.8);
    await wait(0.38);
  }
  await say('keeper', INTRO.taken[0][1], { muffled: true });
  await say('dad', INTRO.taken[1][1], { muffled: true });
  sfx('scuffle');
  await wait(1.2);
  // a Keeper's lamp looks into Kit's room. Pretend to sleep!
  fakeK = { x: 14.6, y: 0, z: -0.2, yaw: -1.5, pitch: -0.15, moving: false, speed: 0 };
  keeperView.setVisible(true);
  tween(1.2, (k) => setLids(0.62 * k));
  await walkView(fakeK, [[16.4, -1.0], [17.6, -2.05]], 1.3);
  await tween(0.6, (k) => {
    fakeK.yaw = turnTo(fakeK.yaw, -1.2, k);
    fakeK.pitch = -0.15 + (-0.27 + 0.15) * k;
  });
  await say('keeper', INTRO.look[0][1]);
  await say('keeper2', INTRO.look[1][1], { muffled: true });
  await walkView(fakeK, [[16.4, -1.0], [14.2, 0]], 1.5);
  keeperView.setVisible(false);
  fakeK = null;
  sfx('slam');
  G.shake = 0.3;
  await wait(1.2);
  await fade(1, 1.6);
  setLids(0);
  await card([INTRO.later], 2.2);
  save.introSeen = true;
  writeSave();
  await wakeUp(true);
}

async function wakeUp(fromBed) {
  G.mode = 'scene';
  G.night = 0;
  G.step = 'pillow';
  cine(true);
  keeperView.setVisible(false);
  dadView.setVisible(false);
  place(p, L.spawn.x, L.spawn.y, L.spawn.z, L.spawn.yaw);
  p.px = p.x;
  p.py = p.y;
  p.pz = p.z;
  setAmbience(0.6, true);
  if (fromBed) {
    lyingCam(21.5, 0.74, -3.42, 2.0, 0.2, -0.22);
    await fade(0, 1.4);
    // sit up, swing out of bed, stand
    await tween(2.0, (k) => {
      lyingCam(21.5 + (L.spawn.x - 21.5) * k, 0.74 + (1.62 - 0.74) * k, -3.42 + (L.spawn.z + 3.42) * k, 2.0 + (L.spawn.yaw - 2.0) * k, 0.2 * (1 - k), -0.22 * (1 - k));
    });
  } else {
    lyingCam(L.spawn.x, 1.62, L.spawn.z, L.spawn.yaw, 0, 0);
    await fade(0, 1);
  }
  G.skip = false;
  cine(false);
  G.mode = 'play';
  G.camY = null;
  p.yaw = L.spawn.yaw;
  p.pitch = 0;
  setGoal(GOALS.pillow);
  $('hud').hidden = false;
  talk(INTRO.wake, 2);
  toast('Look around with the mouse. Walk with W A S D. Press E to look at things.', 7);
}

async function climbStart() {
  G.step = 'climb';
  setAmbience(1, false);
  newKeeper(24);
  await wait(0.8);
  sfx('chime');
  await wait(1.6);
  await talk(ANNOUNCE, 2);
  await wait(0.5);
  await talk(CLIMB, 2);
  setGoal(GOALS.climb);
  toast('C = crouch: quiet and hard to see.  Shift = run: LOUD.', 8);
}

async function endScene() {
  G.step = 'end';
  G.mode = 'scene';
  cine(true);
  setTension(0);
  // step onto the middle of landing 86 and look at the gate
  // (from a fixed spot, so it frames well however you got here)
  const g = L.endAt;
  const y0 = p.yaw, pt0 = p.pitch;
  const x0 = p.x, e0 = p.y + eyeHeight(p), z0 = p.z;
  const at = helixPoint(2 * HOLD.A - 0.2);
  const e1 = at.y + 1.6;
  const want = Math.atan2(-(g.x - at.x), -(g.z - at.z));
  const lookPitch = Math.atan2(g.y + 1.5 - e1, Math.hypot(g.x - at.x, g.z - at.z));
  const turn = turnTo(0, want - y0, 9); // the shortest way round
  lyingCam(x0, e0, z0, y0, pt0, 0);
  await tween(1.4, (k) => {
    const s = k * k * (3 - 2 * k);
    lyingCam(x0 + (at.x - x0) * s, e0 + (e1 - e0) * s, z0 + (at.z - z0) * s, y0 + turn * s, pt0 + (lookPitch - pt0) * s, 0);
  });
  sfx('locked');
  for (const [who, text] of ENDING.talk) await say(who, text);
  sfx('drone');
  await fade(1, 2);
  keeperView.setVisible(false);
  save.done = true;
  writeSave();
  G.mode = 'end';
  cine(false);
  $('hud').hidden = true;
  $('end').hidden = false;
  input.unlock();
  await fade(0, 0.8);
}

// ---------- pause ----------
function openPause() {
  G.prevMode = G.mode;
  G.mode = 'pause';
  $('pause').hidden = false;
  $('pause-goal').textContent = $('goal-text').textContent ? `Goal: ${$('goal-text').textContent}` : '';
  refreshPauseButtons();
}
function closePause() {
  $('pause').hidden = true;
  G.mode = G.prevMode || 'play';
  if (!TEST) input.lock();
}
const SENS = [
  ['Slow', 0.6],
  ['Normal', 1],
  ['Fast', 1.5],
];
function refreshPauseButtons() {
  $('sound-btn').textContent = `🔊 Sound: ${audioPrefs.sound ? 'on' : 'off'}`;
  $('quality-btn').textContent = `✨ Graphics: ${save.quality === 'low' ? 'Low (faster)' : 'High'}`;
  $('sens-btn').textContent = `🖱 Mouse speed: ${(SENS.find((s) => s[1] === save.sens) || SENS[1])[0]}`;
}
$('resume-btn').onclick = closePause;
$('sound-btn').onclick = () => {
  setSound(!audioPrefs.sound);
  refreshPauseButtons();
};
$('quality-btn').onclick = () => {
  setQuality(save.quality === 'low' ? 'high' : 'low');
  refreshPauseButtons();
};
$('sens-btn').onclick = () => {
  const i = SENS.findIndex((s) => s[1] === save.sens);
  save.sens = SENS[(i + 1) % SENS.length][1];
  writeSave();
  refreshPauseButtons();
};
$('restart-btn').onclick = () => location.reload();
$('again-btn').onclick = () => location.reload();
$('click').addEventListener('click', () => {
  $('click').hidden = true;
  input.lock();
});

function setQuality(q) {
  save.quality = q;
  writeSave();
  const on = q !== 'low';
  renderer.shadowMap.enabled = on;
  keeperView?.setShadows(on);
  scene.traverse((o) => {
    if (o.material) o.material.needsUpdate = true;
  });
  resize();
}

// ---------- starting ----------
async function begin(skipIntro) {
  initAudio();
  $('title').hidden = true;
  if (!TEST) input.lock();
  input.enabled = true;
  input.clear();
  K = null;
  keeperView.setVisible(false);
  if (skipIntro) {
    $('fade').style.transition = 'none';
    $('fade').style.opacity = 1;
    await wakeUp(false);
  } else await introScene();
}
$('play-btn').onclick = () => begin(false);
$('skip-btn').onclick = () => begin(true);

// ---------- one fixed step ----------
function tick(dt) {
  if (G.mode === 'scene' || G.mode === 'play' || G.mode === 'title' || G.mode === 'caught' || G.mode === 'end') G.clock += dt;
  // timers + little animations
  for (let i = G.timers.length - 1; i >= 0; i--) {
    if (G.skip || G.clock >= G.timers[i].t) {
      const t = G.timers[i];
      G.timers.splice(i, 1);
      t.res();
    }
  }
  if (G.mode !== 'pause') {
    for (let i = G.anims.length - 1; i >= 0; i--) {
      if (G.anims[i].update(dt)) {
        const a = G.anims[i];
        G.anims.splice(i, 1);
        a.res();
      }
    }
  }
  updateTalk();

  // title screen: the Keeper walks its beat in the background
  if (G.mode === 'title' && K) stepKeeper(K, null, L, dt);

  if (G.mode === 'caught') {
    G.caughtT += dt;
    if (G.caughtT > 2.6 && G.caughtT - dt <= 2.6) respawn();
  }

  if (G.mode !== 'play') return;

  // --- the player ---
  const mv = input.move();
  p.input.mx = mv.mx;
  p.input.mz = mv.mz;
  p.input.run = mv.run;
  if (input.take('crouch')) p.crouch = !p.crouch;
  if (input.take('jump')) p.input.jump = true;
  p.px = p.x;
  p.py = p.y;
  p.pz = p.z;
  stepPlayer(p, L, dt);
  for (const e of p.events) {
    if (e.type === 'step') stepSound(e.floor, e.gait, 1, 0, e.floor === 'metal' ? 0.25 : 0.05);
    if (e.type === 'land') {
      stepSound(p.floor, 'run', 1.2);
      G.dip = e.hard ? 0.18 : 0.1;
    }
    if (e.type === 'fell') {
      place(p, L.outside.x, L.outside.y, L.outside.z, L.outside.yaw);
      p.px = p.x;
      p.py = p.y;
      p.pz = p.z;
    }
  }

  // --- the Keeper ---
  if (K) {
    stepKeeper(K, p, L, dt);
    keeperEvents();
  }

  // --- the story ---
  const inFlat = p.x > 12.95 && p.y < 3 && Math.abs(p.z) < 4.5;
  if (G.step === 'leave' && !inFlat && G.flags.door) climbStart();
  if (G.step === 'climb' && G.mode === 'play') {
    const e = L.endAt;
    if (Math.hypot(p.x - e.x, p.z - e.z) < e.r && Math.abs(p.y - e.y) < 1.5) endScene();
  }
  setAmbience(G.step === 'climb' ? 1 : 0.6, inFlat);

  // --- using things ---
  G.target = pickThing();
  if (input.take('use') && G.target) use(G.target);
}

// ---------- drawing ----------
const tmp = new Vector3();
let lastT = performance.now(), acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  if (G.mode !== 'loading') {
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 8) {
      tick(STEP);
      acc -= STEP;
      n++;
    }
    if (n >= 8) acc = 0;
  }
  draw(dt, acc / STEP);
}

function draw(dt, alpha) {
  if (!world) return;
  // reader / photo: E, Space, Enter or click moves on
  if (G.mode === 'reader' && (input.take('use') || input.take('confirm') || input.take('click'))) closeReader();
  if (G.mode === 'photo' && (input.take('use') || input.take('confirm') || input.take('click'))) photoNext();

  if (G.mode === 'play') {
    const l = input.look();
    const s = 0.0022 * save.sens;
    p.yaw -= l.x * s;
    p.pitch = Math.max(-1.45, Math.min(1.45, p.pitch - l.y * s));
  } else input.look();

  // --- camera ---
  if (G.mode === 'title') {
    const t = G.clock * 0.05;
    const r = 9.4;
    camera.position.set(Math.cos(t) * r, 2.2 + Math.sin(t * 0.7) * 0.8, Math.sin(t) * r);
    camera.lookAt(0, 9, 0);
  } else if (G.mode === 'scene' || G.mode === 'end' || (G.mode === 'pause' && G.prevMode === 'scene')) {
    camera.position.set(G.cam.x, G.cam.y, G.cam.z);
    camera.rotation.set(G.cam.pitch, G.cam.yaw, G.cam.roll);
  } else {
    const x = p.px + (p.x - p.px) * alpha;
    const y = p.py + (p.y - p.py) * alpha;
    const z = p.pz + (p.z - p.pz) * alpha;
    const target = y + eyeHeight(p);
    if (G.camY === null || Math.abs(G.camY - target) > 0.7) G.camY = target;
    G.camY += (target - G.camY) * (1 - Math.exp(-dt * 18));
    // head bob while walking
    const sp = p.ground ? Math.hypot(p.vx, p.vz) : 0;
    G.bobAmt += (Math.min(1, sp / 5) - G.bobAmt) * Math.min(1, dt * 8);
    G.bob += dt * sp * 2.1;
    G.dip *= Math.exp(-dt * 7);
    const by = Math.sin(G.bob * 2) * 0.03 * G.bobAmt - G.dip;
    const bx = Math.cos(G.bob) * 0.018 * G.bobAmt;
    camera.position.set(x + Math.cos(p.yaw) * bx, G.camY + by, z - Math.sin(p.yaw) * bx);
    camera.rotation.set(p.pitch, p.yaw, Math.cos(G.bob) * 0.004 * G.bobAmt);
  }
  if (G.shake > 0) {
    G.shake = Math.max(0, G.shake - dt);
    camera.position.x += (Math.random() - 0.5) * G.shake * 0.05;
    camera.position.y += (Math.random() - 0.5) * G.shake * 0.05;
  }

  // --- people ---
  if (fakeK) keeperView.update(fakeK, dt);
  else if (K) keeperView.update(K, G.mode === 'pause' || G.mode === 'caught' ? 0.0001 : dt);
  if (K) keeperView.setAlarm(Math.min(1, K.spot * 1.2));
  if (dadView.P.root.visible) dadView.update(dt);

  // --- world ---
  for (const it of world.lights) {
    if (it.lamp.flick) {
      it.lamp.flick = Math.max(0, it.lamp.flick - dt * 1.4);
      it.lamp.off = Math.random() < it.lamp.flick * 0.7;
    } else it.lamp.off = false;
  }
  world.update(G.clock, G.night);
  world.dust.update(camera.position, G.clock);

  updateHud();
  renderer.render(scene, camera);
}

function updateHud() {
  $('click').hidden = !(G.mode === 'play' && !input.locked && !TEST);
  if (G.mode !== 'play' && G.mode !== 'caught') {
    $('prompt').hidden = true;
    $('eye').classList.remove('on');
    return;
  }
  // prompt + crosshair
  const t = G.mode === 'play' ? G.target : null;
  $('prompt').hidden = !t;
  if (t) $('prompt-text').textContent = labelFor(t);
  $('crosshair').classList.toggle('on', !!t);
  // how lit am I?
  const lit = Math.max(lightAt(L, p.x, p.y + 1.2, p.z), K && K.beamOn ? 1 : 0);
  const gem = $('gem');
  const c = Math.round(40 + lit * 215);
  gem.style.background = `rgb(${c}, ${Math.round(36 + lit * 150)}, ${Math.round(40 + lit * 50)})`;
  gem.style.boxShadow = lit > 0.25 ? `0 0 ${Math.round(lit * 22)}px rgba(255,190,90,${lit * 0.8})` : 'none';
  $('light-text').textContent = K && K.beamOn ? 'IN THE LAMP!' : lit < 0.15 ? 'HIDDEN' : lit < 0.5 ? 'DIM' : 'IN THE LIGHT';
  $('crouch-tag').hidden = !p.crouch;
  // the Keeper's eye
  const eye = $('eye');
  if (K && K.spot > 0.02) {
    eye.classList.add('on');
    eye.classList.toggle('alert', K.state === 'look' || K.state === 'check' || K.spot > 0.7);
    $('eye-fill').style.height = `${Math.round(K.spot * 100)}%`;
    $('eye-mark').textContent = K.spot >= 0.99 ? '!' : K.spot >= 0.4 ? '?' : '';
    const dx = K.x - p.x, dz = K.z - p.z;
    const rel = Math.atan2(-dx, -dz) - p.yaw;
    $('eye-arrow').style.transform = `rotate(${-rel}rad)`;
  } else eye.classList.remove('on');
  setTension(K ? K.spot : 0);
}

addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && G.mode === 'scene') G.skip = G.step !== 'end';
});

// ---------- loading ----------
async function load() {
  const bar = $('load-fill');
  bar.style.width = '15%';
  // wait (a little) for the fonts so the signs use them
  await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1500))]);
  bar.style.width = '40%';
  $('load-text').textContent = 'Building the Coil…';
  await new Promise((r) => setTimeout(r, 30));
  world = buildWorld(L);
  scene.add(world.group);
  keeperView = createKeeperView(scene, { shadows: save.quality !== 'low' });
  dadView = createDadView(scene);
  dadView.setVisible(false);
  bar.style.width = '80%';
  $('load-text').textContent = 'Lighting the lamps…';
  await new Promise((r) => setTimeout(r, 30));
  if (save.quality === 'low') setQuality('low');
  // the title screen: the Keeper on its beat
  K = createKeeper(L, rngFrom(7));
  keeperView.update(K, 0);
  renderer.compile(scene, camera);
  bar.style.width = '100%';
  await new Promise((r) => setTimeout(r, 200));
  $('loading').hidden = true;
  $('title').hidden = false;
  $('skip-btn').hidden = !save.introSeen;
  G.mode = 'title';
}

requestAnimationFrame(frame);
load();

// ---------- test hooks ----------
if (TEST) {
  input.enabled = true;
  window.__ngo = {
    ready: () => G.mode !== 'loading',
    state: () => ({ mode: G.mode, step: G.step, flags: { ...G.flags }, p: { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, crouch: p.crouch }, K: K && { x: K.x, y: K.y, z: K.z, state: K.state, spot: K.spot, s: K.s }, target: G.target?.id }),
    begin: (skip) => begin(skip),
    skip: () => (G.skip = true),
    // jump straight to a point in the story
    jump(step) {
      G.skip = false;
      G.mode = 'play';
      G.night = 0;
      cine(false);
      $('title').hidden = true;
      $('hud').hidden = false;
      $('fade').style.opacity = 0;
      dadView.setVisible(false);
      if (step === 'climb' || step === 'leave') {
        G.flags = { note: true, photo: true, door: true };
        L.flatDoor.off = true;
        thing('flatDoor').hidden = true;
        thing('clock').hidden = true;
        world.flatDoor.rotation.y = 1.65;
        $('items').hidden = false;
      }
      G.step = step;
      if (step === 'climb') {
        newKeeper(2);
        setGoal(GOALS.climb);
        setAmbience(1, false);
      } else {
        K = null;
        keeperView.setVisible(false);
        setGoal(GOALS[step]);
      }
    },
    tp(x, y, z, yaw = p.yaw, pitch = 0) {
      place(p, x, y, z, yaw);
      p.pitch = pitch;
      p.px = x;
      p.py = y;
      p.pz = z;
      G.camY = null;
    },
    keeperTo(s, state = 'wait', yaw) {
      if (!K) newKeeper(2);
      K.s = s;
      const at = patrolAt(K.path, s);
      // aim at the nearest stop, so a waiting Keeper looks where that stop looks
      const { stops, order, pts } = K.path;
      let leg = 0;
      order.forEach((o, i) => {
        if (Math.abs(pts[stops[o].i].s - s) < Math.abs(pts[stops[order[leg]].i].s - s)) leg = i;
      });
      Object.assign(K, { x: at.x, y: at.y, z: at.z, state, t: 99, leg, stopT: 0 });
      if (yaw !== undefined) K.yaw = yaw;
    },
    // freeze the Keeper's lamp on one direction (tests / screenshots)
    keeperLook(yaw, pitch) {
      K.yaw = yaw;
      K.pitch = pitch;
      K.state = 'wait';
      K.t = 99;
      const d = lookDir(K);
      const eyeY = K.y + KEEPER.eye;
      K.path = { ...K.path, stops: K.path.stops.map((st) => ({ ...st, sweep: 0, lift: 0, look: { x: K.x + d.x * 10, y: eyeY + d.y * 10, z: K.z + d.z * 10 } })) };
    },
    use: () => G.target && use(G.target),
    advance(sec) {
      for (let t = 0; t < sec; t += STEP) tick(STEP);
    },
    hud: (on) => ($('hud').hidden = !on),
    quality: setQuality,
    photo: () => openPhoto(),
    flip: () => photoNext(),
    closeUi: () => (G.mode === 'reader' ? closeReader() : G.mode === 'photo' ? photoNext() : null),
    sceneCam: (x, y, z, yaw, pitch, roll = 0) => {
      G.mode = 'scene';
      lyingCam(x, y, z, yaw, pitch, roll);
    },
    dad: (v) => {
      Object.assign(dadView.v, v);
      dadView.setVisible(true);
    },
    night: (k) => (G.night = k),
    world: () => world,
    L,
  };
}
